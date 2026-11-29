/* ============================================================================
   EEENHUB EM Studio — Scientific PCB Coupled-Microstrip Crosstalk Analyzer
   - Hammerstad–Jensen (1980) single-microstrip Z0 & epsEff
   - Kirschning–Jansen (1984, IEEE Trans. MTT-32) closed-form coupled microstrip
     even/odd mode impedances (Z0e, Z0o) & effective permittivities (epsE, epsO)
   - Time-domain saturated/unsaturated NEXT & inhomogeneous-dielectric FEXT
   - Frequency-domain coupled-line |S31(f0)| (NEXT) & |S41(f0)| (FEXT)
   - Automated Gerber trace-pair Hotspot Scanner (collinear segment merging,
     horizontal/vertical/45-deg parallel run detection, 3W spacing rule audit)
   ============================================================================ */

const C0_MM_PER_NS = 299.792458; // mm/ns
const ETA0 = 376.730313668; // free-space impedance (Ohms)

export interface ParsedTraceSegment {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  widthMm: number;
  lengthMm: number;
}

export interface CoupledMicrostripMetrics {
  z0Ohm: number;
  z0eOhm: number;
  z0oOhm: number;
  epsEff: number;
  epsEffEven: number;
  epsEffOdd: number;
  tpdPsPerMm: number;
  couplingK: number; // (Z0e - Z0o) / (Z0e + Z0o)
  kbNextSat: number; // Saturated NEXT ratio (k/2)
  kfPsPerMm: number; // FEXT modal skew coefficient (ps/mm)
  lSatMm: number; // Saturation length for given riseTimeNs
  nextTdRatio: number; // Time-domain NEXT amplitude ratio (0..0.5)
  nextTdPct: number;
  nextTdDb: number;
  fextTdRatio: number; // Time-domain FEXT amplitude ratio (0..0.5)
  fextTdPct: number;
  fextTdDb: number;
  nextFreqDb: number; // |S_NEXT(f0)| in dB
  fextFreqDb: number; // |S_FEXT(f0)| in dB
}

export interface PcbRoiRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CrosstalkHotspot {
  id: string;
  rank: number;
  orientation: 'H' | 'V' | 'D';
  segA: ParsedTraceSegment;
  segB: ParsedTraceSegment;
  wAvgMm: number;
  gapMm: number; // Edge-to-edge spacing S (mm)
  pitchMm: number; // Center-to-center pitch D = S + W (mm)
  ratioDW: number; // D / W (3W rule threshold = 3.0)
  violates3W: boolean;
  coupledLenMm: number; // Parallel overlap length Lc (mm)
  centerX: number;
  centerY: number;
  /** Aggressor start/end coordinates along the coupled span */
  aggStart: { x: number; y: number };
  aggEnd: { x: number; y: number };
  /** Victim near-end (same side as aggStart -> NEXT) and far-end (-> FEXT) */
  vicNear: { x: number; y: number };
  vicFar: { x: number; y: number };
  /** Recommended tight ROI crop box around this hotspot (board-local mm) */
  suggestedRoi: PcbRoiRect;
  metrics: CoupledMicrostripMetrics;
  severity: 'critical' | 'warning' | 'ok';
}

function hjA(u: number): number {
  const u4 = Math.pow(u, 4);
  return (
    1 +
    (1 / 49) * Math.log((u4 + Math.pow(u / 52, 2)) / (u4 + 0.432)) +
    (1 / 18.7) * Math.log(1 + Math.pow(u / 18.1, 3))
  );
}

function hjB(epsR: number): number {
  return 0.564 * Math.pow((epsR - 0.9) / (epsR + 3.0), 0.053);
}

/** Hammerstad–Jensen single microstrip static epsEff and Z0 */
export function calcMicrostripSingle(
  wMm: number,
  hMm: number,
  epsR: number
): { epsEff: number; z0Ohm: number } {
  const u = Math.max(0.04, Math.min(20, wMm / Math.max(0.05, hMm)));
  const er = Math.max(1.001, epsR);
  const epsEff =
    (er + 1) * 0.5 +
    (er - 1) * 0.5 * Math.pow(1 + 10 / u, -hjA(u) * hjB(er));
  const f = 6 + (2 * Math.PI - 6) * Math.exp(-Math.pow(30.666 / u, 0.7528));
  const z0Air = (ETA0 / (2 * Math.PI)) * Math.log(f / u + Math.sqrt(1 + (2 / u) * (2 / u)));
  return { epsEff, z0Ohm: z0Air / Math.sqrt(epsEff) };
}

function ratioToDb(r: number): number {
  return Number((20 * Math.log10(Math.max(1e-4, Math.min(0.999, r)))).toFixed(1));
}

/**
 * Kirschning–Jansen (1984) coupled microstrip solver + time/frequency-domain NEXT & FEXT.
 */
export function calcCoupledMicrostrip(params: {
  wMm: number;
  sMm: number;
  hMm: number;
  epsR: number;
  coupledLenMm: number;
  riseTimeNs: number;
  freqGHz: number;
}): CoupledMicrostripMetrics {
  const h = Math.max(0.05, params.hMm);
  const u = Math.max(0.05, Math.min(10, params.wMm / h));
  const g = Math.max(0.05, Math.min(10, params.sMm / h));
  const er = Math.max(1.01, params.epsR);
  const lc = Math.max(0.1, params.coupledLenMm);
  const trNs = Math.max(0.02, params.riseTimeNs);
  const fGHz = Math.max(0.05, params.freqGHz);

  const { epsEff, z0Ohm } = calcMicrostripSingle(u * h, h, er);

  // Even-mode static effective permittivity (Kirschning–Jansen)
  const v = (u * (20 + g * g)) / (10 + g * g) + g * Math.exp(-g);
  const epsEffEven =
    (er + 1) * 0.5 +
    (er - 1) * 0.5 * Math.pow(1 + 10 / v, -hjA(v) * hjB(er));

  // Odd-mode static effective permittivity (Kirschning–Jansen)
  const ao = 0.7287 * (epsEff - (er + 1) * 0.5) * (1 - Math.exp(-0.179 * u));
  const bo = (0.747 * er) / (0.15 + er);
  const co = bo - (bo - 0.207) * Math.exp(-0.414 * u);
  const doVal = 0.593 + 0.694 * Math.exp(-0.562 * u);
  const epsEffOdd = Math.max(
    1.01,
    Math.min(
      epsEffEven - 1e-4,
      ((er + 1) * 0.5 + ao - epsEff) * Math.exp(-co * Math.pow(g, doVal)) + epsEff
    )
  );

  // Even- & Odd-mode characteristic impedances Z0e, Z0o (Kirschning–Jansen)
  const q1 = 0.8695 * Math.pow(u, 0.194);
  const q2 = 1 + 0.7519 * g + 0.189 * Math.pow(g, 2.31);
  const g10 = Math.pow(g, 10);
  const q3 =
    0.1975 +
    Math.pow(16.6 + Math.pow(8.4 / g, 6), -0.387) +
    (1 / 241) * Math.log(g10 / (1 + Math.pow(g / 3.4, 10)));
  const expNegG = Math.exp(-g);
  const q4 = (2 * q1) / (q2 * (expNegG * Math.pow(u, q3) + (2 - expNegG) * Math.pow(u, -q3)));

  const zFactor = (z0Ohm / ETA0) * Math.sqrt(epsEff);
  const denomE = Math.max(0.22, 1 - zFactor * q4);
  const z0eRaw = z0Ohm * (Math.sqrt(epsEff / epsEffEven) / denomE);

  const q5 = 1.794 + 1.14 * Math.log(1 + 0.638 / (g + 0.517 * Math.pow(g, 2.43)));
  const q6 =
    0.2305 +
    (1 / 281.3) * Math.log(g10 / (1 + Math.pow(g / 5.8, 10))) +
    (1 / 5.1) * Math.log(1 + 0.598 * Math.pow(g, 1.154));
  const q7 = (10 + 190 * g * g) / (1 + 82.3 * g * g * g);
  const q8 = Math.exp(-6.5 - 0.95 * Math.log(g) - Math.pow(Math.min(20, g / 0.15), 5));
  const q9 = Math.log(Math.max(1.001, q7)) * (q8 + 1 / 16.5);
  const q10 =
    (q2 * q4 - q5 * Math.exp(Math.log(u) * q6 * Math.pow(u, -q9))) / q2;

  const denomO = Math.max(0.22, 1 - zFactor * q10);
  const z0oRaw = z0Ohm * (Math.sqrt(epsEff / epsEffOdd) / denomO);

  const z0eOhm = Math.max(z0Ohm * 1.001, z0eRaw);
  const z0oOhm = Math.max(5, Math.min(z0Ohm * 0.999, z0oRaw));

  const couplingK = Math.max(0, Math.min(0.92, (z0eOhm - z0oOhm) / (z0eOhm + z0oOhm)));
  const kbNextSat = couplingK * 0.5;

  const vpMmPerNs = C0_MM_PER_NS / Math.sqrt(epsEff);
  const tpdPsPerMm = 1000 / vpMmPerNs;
  const lSatMm = (trNs * vpMmPerNs) * 0.5;

  // Time-domain Near-End Crosstalk (NEXT)
  const nextTdRatio = Math.min(0.49, kbNextSat * Math.min(1.0, lc / Math.max(0.1, lSatMm)));

  // Time-domain Far-End Crosstalk (FEXT) from inhomogeneous microstrip modal dispersion
  const kfNsPerMm =
    (Math.sqrt(epsEffEven) - Math.sqrt(epsEffOdd)) / (2 * C0_MM_PER_NS);
  const kfPsPerMm = kfNsPerMm * 1000;
  const fextTdRatio = Math.min(0.49, (Math.abs(kfNsPerMm) * lc) / trNs);

  // Frequency-domain coupled-line NEXT |S31(f0)| & FEXT |S41(f0)|
  const theta = (2 * Math.PI * fGHz * lc) / vpMmPerNs;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const sNextMag =
    (couplingK * Math.abs(sinT)) /
    Math.max(1e-6, Math.sqrt((1 - couplingK * couplingK) * cosT * cosT + sinT * sinT));

  const dTheta =
    (2 * Math.PI * fGHz * lc * (Math.sqrt(epsEffEven) - Math.sqrt(epsEffOdd))) /
    C0_MM_PER_NS;
  const sFextMag = Math.min(0.95, Math.abs(Math.sin(dTheta * 0.5)));

  return {
    z0Ohm: Number(z0Ohm.toFixed(1)),
    z0eOhm: Number(z0eOhm.toFixed(1)),
    z0oOhm: Number(z0oOhm.toFixed(1)),
    epsEff: Number(epsEff.toFixed(2)),
    epsEffEven: Number(epsEffEven.toFixed(2)),
    epsEffOdd: Number(epsEffOdd.toFixed(2)),
    tpdPsPerMm: Number(tpdPsPerMm.toFixed(2)),
    couplingK: Number(couplingK.toFixed(3)),
    kbNextSat: Number(kbNextSat.toFixed(4)),
    kfPsPerMm: Number(kfPsPerMm.toFixed(3)),
    lSatMm: Number(lSatMm.toFixed(1)),
    nextTdRatio,
    nextTdPct: Number((nextTdRatio * 100).toFixed(2)),
    nextTdDb: ratioToDb(nextTdRatio),
    fextTdRatio,
    fextTdPct: Number((fextTdRatio * 100).toFixed(2)),
    fextTdDb: ratioToDb(fextTdRatio),
    nextFreqDb: ratioToDb(sNextMag),
    fextFreqDb: ratioToDb(sFextMag),
  };
}

/** Merge collinear touching segments of identical width into continuous runs for accurate Lc */
function mergeCollinearSegments(rawSegs: ParsedTraceSegment[]): ParsedTraceSegment[] {
  const horiz: ParsedTraceSegment[] = [];
  const vert: ParsedTraceSegment[] = [];
  const diag: ParsedTraceSegment[] = [];

  for (const s of rawSegs) {
    if (s.lengthMm < 0.15) continue;
    if (Math.abs(s.y2 - s.y1) < 0.03) {
      horiz.push({
        ...s,
        x1: Math.min(s.x1, s.x2),
        x2: Math.max(s.x1, s.x2),
        y1: (s.y1 + s.y2) * 0.5,
        y2: (s.y1 + s.y2) * 0.5,
      });
    } else if (Math.abs(s.x2 - s.x1) < 0.03) {
      vert.push({
        ...s,
        x1: (s.x1 + s.x2) * 0.5,
        x2: (s.x1 + s.x2) * 0.5,
        y1: Math.min(s.y1, s.y2),
        y2: Math.max(s.y1, s.y2),
      });
    } else {
      diag.push(s);
    }
  }

  const mergeAxis = (list: ParsedTraceSegment[], isHoriz: boolean): ParsedTraceSegment[] => {
    list.sort((a, b) => {
      const kA = isHoriz ? a.y1 : a.x1;
      const kB = isHoriz ? b.y1 : b.x1;
      if (Math.abs(kA - kB) > 0.04) return kA - kB;
      if (Math.abs(a.widthMm - b.widthMm) > 0.03) return a.widthMm - b.widthMm;
      return isHoriz ? a.x1 - b.x1 : a.y1 - b.y1;
    });
    const out: ParsedTraceSegment[] = [];
    for (const s of list) {
      const prev = out[out.length - 1];
      if (prev) {
        const sameLine = isHoriz
          ? Math.abs(prev.y1 - s.y1) <= 0.04
          : Math.abs(prev.x1 - s.x1) <= 0.04;
        const sameW = Math.abs(prev.widthMm - s.widthMm) <= 0.04;
        const touches = isHoriz ? s.x1 <= prev.x2 + 0.08 : s.y1 <= prev.y2 + 0.08;
        if (sameLine && sameW && touches) {
          if (isHoriz) {
            prev.x2 = Math.max(prev.x2, s.x2);
            prev.lengthMm = prev.x2 - prev.x1;
          } else {
            prev.y2 = Math.max(prev.y2, s.y2);
            prev.lengthMm = prev.y2 - prev.y1;
          }
          continue;
        }
      }
      out.push({ ...s });
    }
    return out;
  };

  return [...mergeAxis(horiz, true), ...mergeAxis(vert, false), ...diag];
}

/**
 * Automatically scans all copper trace segments on a parsed Gerber PCB layer
 * to find & rank the top parallel coupled Aggressor/Victim Crosstalk Hotspots!
 */
export function scanPcbCrosstalkHotspots(params: {
  segments: ParsedTraceSegment[];
  boardWidthMm: number;
  boardHeightMm: number;
  hMm: number;
  epsR: number;
  riseTimeNs: number;
  freqGHz: number;
  maxResults?: number;
}): CrosstalkHotspot[] {
  const { segments, boardWidthMm, boardHeightMm, hMm, epsR, riseTimeNs, freqGHz, maxResults = 8 } = params;
  if (segments.length < 2) return [];

  const merged = mergeCollinearSegments(segments).filter((s) => s.lengthMm >= 1.2);
  const maxGapSearch = Math.max(2.5, Math.min(6.0, hMm * 2.5));

  interface RawCandidate {
    orientation: 'H' | 'V' | 'D';
    segA: ParsedTraceSegment;
    segB: ParsedTraceSegment;
    wAvgMm: number;
    gapMm: number;
    pitchMm: number;
    coupledLenMm: number;
    centerX: number;
    centerY: number;
    aggStart: { x: number; y: number };
    aggEnd: { x: number; y: number };
    vicNear: { x: number; y: number };
    vicFar: { x: number; y: number };
    metrics: CoupledMicrostripMetrics;
    score: number;
  }

  const cands: RawCandidate[] = [];

  for (let i = 0; i < merged.length; i++) {
    const a = merged[i];
    const ax = a.x2 - a.x1;
    const ay = a.y2 - a.y1;
    const aLen = Math.hypot(ax, ay);
    if (aLen < 1.2) continue;
    const uax = ax / aLen;
    const uay = ay / aLen;

    for (let j = i + 1; j < merged.length; j++) {
      const b = merged[j];
      const bx = b.x2 - b.x1;
      const by = b.y2 - b.y1;
      const bLen = Math.hypot(bx, by);
      if (bLen < 1.2) continue;
      const ubx = bx / bLen;
      const uby = by / bLen;

      // Parallel check: |dot| > 0.996 (< ~5 deg)
      const dot = uax * ubx + uay * uby;
      if (Math.abs(dot) < 0.996) continue;

      // Perpendicular center-to-center distance (pitch D)
      const dx0 = b.x1 - a.x1;
      const dy0 = b.y1 - a.y1;
      const pitchMm = Math.abs(dx0 * (-uay) + dy0 * uax);
      const wAvgMm = (a.widthMm + b.widthMm) * 0.5;
      const gapMm = pitchMm - wAvgMm;
      if (gapMm < 0.04 || gapMm > maxGapSearch) continue;

      // Project both segments onto unit vector u_a to find parallel overlap length Lc
      const tA1 = 0;
      const tA2 = aLen;
      const tB1 = dx0 * uax + dy0 * uay;
      const tB2 = (b.x2 - a.x1) * uax + (b.y2 - a.y1) * uay;
      const bLo = Math.min(tB1, tB2);
      const bHi = Math.max(tB1, tB2);
      const ovLo = Math.max(tA1, bLo);
      const ovHi = Math.min(tA2, bHi);
      const coupledLenMm = ovHi - ovLo;
      if (coupledLenMm < 1.2) continue;

      // Compute exact coupled span endpoints on Trace A and Trace B
      const perpSign = dx0 * (-uay) + dy0 * uax >= 0 ? 1 : -1;
      const nx = -uay * perpSign;
      const ny = uax * perpSign;

      const aggStart = { x: a.x1 + uax * ovLo, y: a.y1 + uay * ovLo };
      const aggEnd = { x: a.x1 + uax * ovHi, y: a.y1 + uay * ovHi };
      const vicNear = { x: aggStart.x + nx * pitchMm, y: aggStart.y + ny * pitchMm };
      const vicFar = { x: aggEnd.x + nx * pitchMm, y: aggEnd.y + ny * pitchMm };
      const centerX = (aggStart.x + aggEnd.x + vicNear.x + vicFar.x) * 0.25;
      const centerY = (aggStart.y + aggEnd.y + vicNear.y + vicFar.y) * 0.25;

      const metrics = calcCoupledMicrostrip({
        wMm: wAvgMm,
        sMm: gapMm,
        hMm,
        epsR,
        coupledLenMm,
        riseTimeNs,
        freqGHz,
      });

      const orientation: 'H' | 'V' | 'D' =
        Math.abs(uay) < 0.05 ? 'H' : Math.abs(uax) < 0.05 ? 'V' : 'D';

      // Rank purely by worst-case physical crosstalk ratio + modest tie-breaker on coupling factor k
      const peakRatio = Math.max(metrics.nextTdRatio, metrics.fextTdRatio);
      const score = peakRatio + 0.015 * metrics.couplingK;

      cands.push({
        orientation,
        segA: a,
        segB: b,
        wAvgMm: Number(wAvgMm.toFixed(3)),
        gapMm: Number(gapMm.toFixed(3)),
        pitchMm: Number(pitchMm.toFixed(3)),
        coupledLenMm: Number(coupledLenMm.toFixed(2)),
        centerX: Number(centerX.toFixed(2)),
        centerY: Number(centerY.toFixed(2)),
        aggStart,
        aggEnd,
        vicNear,
        vicFar,
        metrics,
        score,
      });
    }
  }

  cands.sort((a, b) => b.score - a.score);

  // Deduplicate hotspots whose centers fall within 2.5 mm of a higher-ranked hotspot
  const selected: CrosstalkHotspot[] = [];
  for (const c of cands) {
    if (selected.length >= maxResults) break;
    const tooClose = selected.some(
      (s) => Math.hypot(s.centerX - c.centerX, s.centerY - c.centerY) < 2.5
    );
    if (tooClose) continue;

    // Build a tight, high-resolution ROI box around the coupled pair (~12–28 mm)
    const spanX = Math.abs(c.aggEnd.x - c.aggStart.x) + c.pitchMm;
    const spanY = Math.abs(c.aggEnd.y - c.aggStart.y) + c.pitchMm;
    const roiW = Math.min(boardWidthMm, Math.max(12, Math.min(30, spanX + 10)));
    const roiH = Math.min(boardHeightMm, Math.max(12, Math.min(30, spanY + 10)));
    const rx = Math.max(0, Math.min(boardWidthMm - roiW, c.centerX - roiW * 0.5));
    const ry = Math.max(0, Math.min(boardHeightMm - roiH, c.centerY - roiH * 0.5));

    const ratioDW = Number((c.pitchMm / Math.max(0.05, c.wAvgMm)).toFixed(2));
    const peakPct = Math.max(c.metrics.nextTdPct, c.metrics.fextTdPct);
    const severity: CrosstalkHotspot['severity'] =
      peakPct >= 8 || ratioDW < 2.2
        ? 'critical'
        : peakPct >= 3 || ratioDW < 3.0
        ? 'warning'
        : 'ok';

    selected.push({
      id: `xt-hs-${selected.length + 1}`,
      rank: selected.length + 1,
      orientation: c.orientation,
      segA: c.segA,
      segB: c.segB,
      wAvgMm: c.wAvgMm,
      gapMm: c.gapMm,
      pitchMm: c.pitchMm,
      ratioDW,
      violates3W: ratioDW < 3.0,
      coupledLenMm: c.coupledLenMm,
      centerX: c.centerX,
      centerY: c.centerY,
      aggStart: c.aggStart,
      aggEnd: c.aggEnd,
      vicNear: c.vicNear,
      vicFar: c.vicFar,
      suggestedRoi: {
        x: Number(rx.toFixed(2)),
        y: Number(ry.toFixed(2)),
        w: Number(roiW.toFixed(2)),
        h: Number(roiH.toFixed(2)),
      },
      metrics: c.metrics,
      severity,
    });
  }

  return selected;
}

/** Compact PCB crosstalk metadata attached to imported PCB scenes for live VNA comparison */
export interface PcbCrosstalkSceneMeta {
  fileName: string;
  boardWidthMm: number;
  boardHeightMm: number;
  roi: PcbRoiRect | null;
  dxMm: number;
  cellsPerTrace: number;
  isCrosstalkResolved: boolean;
  thicknessMm: number;
  epsR: number;
  riseTimeNs: number;
  hotspot: CrosstalkHotspot | null;
}
