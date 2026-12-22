import {
  ExtractionResult,
  Language,
  LayerId,
  LayoutBox,
  Rect,
  TechFile,
} from '../types/vlsi';
import { normalizeBoxCoords } from './layoutEditUtils';

export interface SignoffIssue {
  id: string;
  category: 'latchup' | 'density' | 'antenna' | 'erc';
  severity: 'error' | 'warning';
  ruleCode: string;
  title: string;
  message: string;
  fixHint: string;
  bbox: Rect;
  netName?: string;
}

function rectsOverlapOrTouch(a: Rect, b: Rect): boolean {
  return a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;
}

function rectsStrictlyOverlap(a: Rect, b: Rect): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function isGroundNetName(raw: string): boolean {
  const leaf = raw.trim().split(':').pop()!.split('#')[0].replace(/!+$/, '').toUpperCase();
  if (!leaf) return false;
  if (
    leaf === '0' ||
    leaf === 'GND' ||
    leaf === 'VSS' ||
    leaf === 'AVSS' ||
    leaf === 'DVSS' ||
    leaf === 'VSSA' ||
    leaf === 'VSSD' ||
    leaf === 'AGND' ||
    leaf === 'DGND' ||
    leaf === 'VGND' ||
    leaf === 'PGND' ||
    leaf === 'GNDA' ||
    leaf === 'GNDD'
  ) {
    return true;
  }
  return (
    /(?:^|_)(?:GND|VSS|AVSS|DVSS|AGND|DGND|VGND)(?:\d*)$/.test(leaf) ||
    /^(?:GND|VSS)_(?:SUB|CORE|IO|DIG|ANA|PAD|ESD|IN|OUT|A|D|0|1|2)\d*$/.test(leaf)
  );
}

function isVddNetName(raw: string): boolean {
  const leaf = raw.trim().split(':').pop()!.split('#')[0].replace(/!+$/, '').toUpperCase();
  if (!leaf) return false;
  if (
    leaf === 'VDD' ||
    leaf === 'VCC' ||
    leaf === 'AVDD' ||
    leaf === 'DVDD' ||
    leaf === 'VDDA' ||
    leaf === 'VDDD' ||
    leaf === 'VPWR' ||
    leaf === 'VDDIO' ||
    leaf === 'VCCA' ||
    leaf === 'VCCD'
  ) {
    return true;
  }
  return (
    /(?:^|_)(?:VDD|VCC|AVDD|DVDD|VDDA|VDDD|VPWR)(?:\d*)$/.test(leaf) ||
    /^(?:VDD|VCC)_(?:CORE|IO|DIG|ANA|PAD|ESD|IN|OUT|18|33|12|25|50|A|D|1|2)\d*$/.test(leaf)
  );
}

export interface LatchupMosMetric {
  mosId: string;
  mosType: 'nmos' | 'pmos';
  requiredTap: 'ptap' | 'ntap';
  distanceUm: number;
  limitUm: number;
  status: 'pass' | 'warn' | 'fail';
  bbox: Rect;
  nearestTapPt: { x: number; y: number } | null;
}

export interface DensityTile {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  layer: LayerId;
  densityPct: number;
  status: 'ok' | 'low' | 'high';
}

export interface LayerDensitySummary {
  layer: LayerId;
  globalDensityPct: number;
  minTilePct: number;
  maxTilePct: number;
  lowTiles: number;
  highTiles: number;
}

export interface AntennaNetMetric {
  netName: string;
  gateAreaUm2: number;
  maxLayer: LayerId;
  metalAreaUm2: number;
  ratio: number;
  limitRatio: number;
  status: 'pass' | 'warn' | 'fail';
  bbox: Rect;
}

export interface SignoffReport {
  status: 'pass' | 'warn' | 'fail';
  maxTapDistanceLimitUm: number;
  maxObservedTapDistUm: number;
  latchupMetrics: LatchupMosMetric[];
  densitySummaries: LayerDensitySummary[];
  densityTiles: DensityTile[];
  antennaLimitRatio: number;
  maxObservedAntennaRatio: number;
  antennaMetrics: AntennaNetMetric[];
  issues: SignoffIssue[];
}

export function getPdkSignoffLimits(tech: TechFile): {
  maxTapDistanceUm: number;
  antennaMaxRatio: number;
  minMetalDensityPct: number;
  maxMetalDensityPct: number;
} {
  const id = (tech.id || '').toLowerCase();
  if (id.includes('freepdk45')) {
    return { maxTapDistanceUm: 10, antennaMaxRatio: 300, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
  }
  if (id.includes('sky130') || id.includes('ihp')) {
    return { maxTapDistanceUm: 15, antennaMaxRatio: 400, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
  }
  if (id.includes('gf180')) {
    return { maxTapDistanceUm: 20, antennaMaxRatio: 400, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
  }
  return { maxTapDistanceUm: 20, antennaMaxRatio: 400, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
}

/** Exact union area of a set of axis-aligned rectangles clamped to a window (no double-counting!). */
function computeUnionAreaInWindow(rects: Rect[], win: Rect): number {
  const clipped: Rect[] = [];
  for (const r of rects) {
    const x1 = Math.max(win.x1, r.x1);
    const y1 = Math.max(win.y1, r.y1);
    const x2 = Math.min(win.x2, r.x2);
    const y2 = Math.min(win.y2, r.y2);
    if (x2 > x1 && y2 > y1) {
      clipped.push({ x1, y1, x2, y2 });
    }
  }
  if (clipped.length === 0) return 0;

  // Sweep-line along unique Y coordinates with active-list early break (fast on 1,000+ dummy tiles!)
  clipped.sort((a, b) => a.y1 - b.y1);
  const ySet = new Set<number>();
  for (let i = 0; i < clipped.length; i++) {
    ySet.add(clipped[i].y1);
    ySet.add(clipped[i].y2);
  }
  const ys = Array.from(ySet).sort((a, b) => a - b);

  let area = 0;
  let active: Rect[] = [];
  let ptr = 0;
  for (let i = 0; i < ys.length - 1; i++) {
    const yLo = ys[i];
    const yHi = ys[i + 1];
    const dy = yHi - yLo;
    if (dy <= 0) continue;

    // Expire rectangles that ended at or before yLo and admit rectangles starting at or before yLo
    if (active.length > 0) {
      let write = 0;
      for (let k = 0; k < active.length; k++) {
        if (active[k].y2 > yLo) active[write++] = active[k];
      }
      active.length = write;
    }
    while (ptr < clipped.length && clipped[ptr].y1 <= yLo) {
      if (clipped[ptr].y2 >= yHi) active.push(clipped[ptr]);
      ptr++;
    }
    if (active.length === 0) continue;

    const xIntervals: Array<[number, number]> = [];
    for (let k = 0; k < active.length; k++) {
      const r = active[k];
      if (r.y2 >= yHi) {
        xIntervals.push([r.x1, r.x2]);
      }
    }
    if (xIntervals.length === 0) continue;
    xIntervals.sort((a, b) => a[0] - b[0]);

    let coveredX = 0;
    let curStart = xIntervals[0][0];
    let curEnd = xIntervals[0][1];
    for (let k = 1; k < xIntervals.length; k++) {
      const [s, e] = xIntervals[k];
      if (s <= curEnd) {
        if (e > curEnd) curEnd = e;
      } else {
        coveredX += curEnd - curStart;
        curStart = s;
        curEnd = e;
      }
    }
    coveredX += curEnd - curStart;
    area += coveredX * dy;
  }

  return area;
}

/**
 * Runs Foundry-Grade Physical Sign-Off Checks:
 * 1) Latch-Up Well/Substrate Tap-Distance Rule (N-Tap for PMOS, P-Tap for NMOS)
 * 2) CMP Metal Density Window Coverage (M1–M6, 20%–80% foundry spec)
 * 3) Process Antenna Ratio (Metal Area / Gate Oxide Area per net)
 */
export function runSignoffSuite(
  boxes: LayoutBox[],
  extraction: ExtractionResult,
  tech: TechFile,
  lang: Language = 'en'
): SignoffReport {
  const limits = getPdkSignoffLimits(tech);
  const issues: SignoffIssue[] = [];
  let issueIdx = 1;

  // =========================================================================
  // 1. LATCH-UP WELL / SUBSTRATE TAP-DISTANCE RULE (SAME-WELL + CONTACTED TAP!)
  // =========================================================================
  // Real foundry physics (Sky130A LU.2/LU.3, GF180MCU DF.8):
  // - PMOS MUST have a contacted N-Tap inside the SAME electrically connected N-Well island!
  //   (An N-Tap in a different disconnected N-Well cannot bias a floating isolated N-Well.)
  // - NMOS in a Deep N-Well (Triple-Well) MUST have a contacted P-Tap inside that same DNW;
  //   standard bulk NMOS MUST have a contacted P-Tap outside any DNW within maxTapDistanceUm.
  const nwellBoxes = boxes.filter((b) => b.layer === 'nwell').map(normalizeBoxCoords);
  const dnwellBoxes = boxes.filter((b) => b.layer === 'dnwell').map(normalizeBoxCoords);
  const contactBoxes = boxes.filter((b) => b.layer === 'contact').map(normalizeBoxCoords);
  const rawNtapBoxes = boxes.filter((b) => b.layer === 'ntap').map(normalizeBoxCoords);
  const rawPtapBoxes = boxes.filter((b) => b.layer === 'ptap').map(normalizeBoxCoords);

  const contactedNtapBoxes = rawNtapBoxes.filter((tb) =>
    contactBoxes.some((cb) => rectsStrictlyOverlap(tb, cb))
  );
  const contactedPtapBoxes = rawPtapBoxes.filter((tb) =>
    contactBoxes.some((cb) => rectsStrictlyOverlap(tb, cb))
  );

  // Connected components for N-Well islands (sweep-line sorted by x1: O(N log N) instead of O(N^2)!)
  nwellBoxes.sort((a, b) => a.x1 - b.x1);
  const nwParent = nwellBoxes.map((_, i) => i);
  const findNw = (i: number): number => (nwParent[i] === i ? i : (nwParent[i] = findNw(nwParent[i])));
  for (let i = 0; i < nwellBoxes.length; i++) {
    const a = nwellBoxes[i];
    for (let j = i + 1; j < nwellBoxes.length; j++) {
      if (nwellBoxes[j].x1 > a.x2) break;
      if (a.y1 <= nwellBoxes[j].y2 && a.y2 >= nwellBoxes[j].y1) {
        nwParent[findNw(i)] = findNw(j);
      }
    }
  }
  const nwellIslandsByRoot = new Map<number, Rect[]>();
  for (let i = 0; i < nwellBoxes.length; i++) {
    const r = findNw(i);
    const arr = nwellIslandsByRoot.get(r) || [];
    arr.push(nwellBoxes[i]);
    nwellIslandsByRoot.set(r, arr);
  }

  // Connected components for Deep N-Well (isolated P-Well) islands (sweep-line O(N log N))
  dnwellBoxes.sort((a, b) => a.x1 - b.x1);
  const dnwParent = dnwellBoxes.map((_, i) => i);
  const findDnw = (i: number): number =>
    dnwParent[i] === i ? i : (dnwParent[i] = findDnw(dnwParent[i]));
  for (let i = 0; i < dnwellBoxes.length; i++) {
    const a = dnwellBoxes[i];
    for (let j = i + 1; j < dnwellBoxes.length; j++) {
      if (dnwellBoxes[j].x1 > a.x2) break;
      if (a.y1 <= dnwellBoxes[j].y2 && a.y2 >= dnwellBoxes[j].y1) {
        dnwParent[findDnw(i)] = findDnw(j);
      }
    }
  }
  const dnwIslandsByRoot = new Map<number, Rect[]>();
  for (let i = 0; i < dnwellBoxes.length; i++) {
    const r = findDnw(i);
    const arr = dnwIslandsByRoot.get(r) || [];
    arr.push(dnwellBoxes[i]);
    dnwIslandsByRoot.set(r, arr);
  }

  const latchupMetrics: LatchupMosMetric[] = [];
  let maxObservedTapDistUm = 0;

  for (const m of extraction.mosfets) {
    const requiredTap: 'ntap' | 'ptap' = m.type === 'pmos' ? 'ntap' : 'ptap';
    const mcx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
    const mcy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;

    let eligibleTaps: Rect[] = [];
    let uncontactedTapPresent = false;
    let isolatedFloatingWell = false;

    if (m.type === 'pmos') {
      // Find the N-Well island containing this PMOS channel
      const wellIdx = nwellBoxes.findIndex((w) => rectsOverlapOrTouch(w, m.channelBbox));
      if (wellIdx >= 0) {
        const wellRects = nwellIslandsByRoot.get(findNw(wellIdx)) || [];
        eligibleTaps = contactedNtapBoxes.filter((tb) =>
          wellRects.some((wr) => rectsStrictlyOverlap(wr, tb))
        );
        if (eligibleTaps.length === 0) {
          uncontactedTapPresent = rawNtapBoxes.some((tb) =>
            wellRects.some((wr) => rectsStrictlyOverlap(wr, tb))
          );
          if (!uncontactedTapPresent && contactedNtapBoxes.length > 0) {
            isolatedFloatingWell = true;
          }
        }
      }
    } else {
      // NMOS: check if inside an isolated Deep N-Well island
      const dnwIdx = dnwellBoxes.findIndex((w) => rectsOverlapOrTouch(w, m.channelBbox));
      if (dnwIdx >= 0) {
        const dnwRects = dnwIslandsByRoot.get(findDnw(dnwIdx)) || [];
        eligibleTaps = contactedPtapBoxes.filter((tb) =>
          dnwRects.some((wr) => rectsStrictlyOverlap(wr, tb))
        );
        if (eligibleTaps.length === 0) {
          uncontactedTapPresent = rawPtapBoxes.some((tb) =>
            dnwRects.some((wr) => rectsStrictlyOverlap(wr, tb))
          );
          if (!uncontactedTapPresent && contactedPtapBoxes.length > 0) {
            isolatedFloatingWell = true;
          }
        }
      } else {
        // Bulk P-substrate: use contacted P-Taps outside any Deep N-Well
        eligibleTaps = contactedPtapBoxes.filter(
          (tb) => !dnwellBoxes.some((dw) => rectsStrictlyOverlap(dw, tb))
        );
        if (eligibleTaps.length === 0) {
          uncontactedTapPresent = rawPtapBoxes.some(
            (tb) => !dnwellBoxes.some((dw) => rectsStrictlyOverlap(dw, tb))
          );
        }
      }
    }

    let bestDistLambda = Infinity;
    let nearestTapPt: { x: number; y: number } | null = null;

    for (const tb of eligibleTaps) {
      const dx = Math.max(0, tb.x1 - mcx, mcx - tb.x2);
      const dy = Math.max(0, tb.y1 - mcy, mcy - tb.y2);
      const d = Math.hypot(dx, dy);
      if (d < bestDistLambda) {
        bestDistLambda = d;
        nearestTapPt = {
          x: (tb.x1 + tb.x2) / 2,
          y: (tb.y1 + tb.y2) / 2,
        };
      }
    }

    const distUm = Number.isFinite(bestDistLambda)
      ? bestDistLambda * tech.lambdaUm
      : Infinity;

    if (Number.isFinite(distUm) && distUm > maxObservedTapDistUm) {
      maxObservedTapDistUm = distUm;
    }

    let status: 'pass' | 'warn' | 'fail' = 'pass';
    if (!Number.isFinite(distUm) || distUm > limits.maxTapDistanceUm) {
      status = 'fail';
      const titleEn = !Number.isFinite(distUm)
        ? isolatedFloatingWell
          ? `Floating ${m.type === 'pmos' ? 'N-Well' : 'Triple-Well'} (${m.id} — No Same-Well ${requiredTap.toUpperCase()})`
          : uncontactedTapPresent
          ? `Uncontacted ${requiredTap.toUpperCase()} for ${m.id}`
          : `Missing ${requiredTap.toUpperCase()} Tie for ${m.id}`
        : `Latch-Up Tap Distance Exceeded (${m.id})`;
      const titleTr = !Number.isFinite(distUm)
        ? isolatedFloatingWell
          ? `Yüzen ${m.type === 'pmos' ? 'N-Kuyu' : 'Üçlü Kuyu'} (${m.id} — Aynı Kuyuda ${requiredTap.toUpperCase()} Yok)`
          : uncontactedTapPresent
          ? `${m.id} İçin Kontaksız ${requiredTap.toUpperCase()}`
          : `${m.id} İçin ${requiredTap.toUpperCase()} Bağlantısı Eksik`
        : `Latch-Up Tap Mesafesi Aşıldı (${m.id})`;
      const msgEn = !Number.isFinite(distUm)
        ? isolatedFloatingWell
          ? `${m.id} (${m.type.toUpperCase()}) sits inside an isolated ${m.type === 'pmos' ? 'N-Well' : 'Deep N-Well'} with NO contacted ${requiredTap.toUpperCase()} inside that well (foundry LU rule: max ${limits.maxTapDistanceUm}µm).`
          : uncontactedTapPresent
          ? `${m.id} (${m.type.toUpperCase()}) has a ${requiredTap.toUpperCase()} shape but NO Contact cut tying it to Metal1.`
          : `${m.id} (${m.type.toUpperCase()}) has no contacted ${requiredTap.toUpperCase()} well/substrate tie anywhere on the die (foundry max: ${limits.maxTapDistanceUm}µm).`
        : `${m.id} is ${distUm.toFixed(2)}µm away from nearest ${m.type === 'pmos' ? 'same-well ' : ''}contacted ${requiredTap.toUpperCase()} (max allowed: ${limits.maxTapDistanceUm}µm).`;
      const msgTr = !Number.isFinite(distUm)
        ? isolatedFloatingWell
          ? `${m.id} (${m.type.toUpperCase()}) kendi izole ${m.type === 'pmos' ? 'N-Kuyusu' : 'Derin N-Kuyusu'} içinde ve bu kuyuda kontaklı ${requiredTap.toUpperCase()} yok (sınır: ${limits.maxTapDistanceUm}µm).`
          : uncontactedTapPresent
          ? `${m.id} (${m.type.toUpperCase()}) için ${requiredTap.toUpperCase()} çizilmiş ancak Metal1’e bağlayan Contact kesimi yok.`
          : `${m.id} (${m.type.toUpperCase()}) için çip üzerinde kontaklı ${requiredTap.toUpperCase()} kuyu/alttaş bağlantısı yok (sınır: ${limits.maxTapDistanceUm}µm).`
        : `${m.id} en yakın kontaklı ${requiredTap.toUpperCase()} kontağına ${distUm.toFixed(2)}µm uzaklıkta (izin verilen maks: ${limits.maxTapDistanceUm}µm).`;

      issues.push({
        id: `SO-${issueIdx++}`,
        category: 'latchup',
        severity: 'error',
        ruleCode: requiredTap === 'ntap' ? 'LATCHUP.NTAP' : 'LATCHUP.PTAP',
        title: lang === 'en' ? titleEn : titleTr,
        message: lang === 'en' ? msgEn : msgTr,
        fixHint:
          lang === 'en'
            ? `Place a contacted ${requiredTap.toUpperCase()} tied to ${requiredTap === 'ntap' ? 'VDD inside this N-Well' : 'GND'} within ${limits.maxTapDistanceUm}µm of ${m.id}, or turn ON Guard Ring in Edit PCell.`
            : `${m.id} yakınında (${limits.maxTapDistanceUm}µm içinde) ${requiredTap === 'ntap' ? 'bu N-Kuyusu içinde VDD’ye' : 'GND’ye'} bağlı kontaklı ${requiredTap.toUpperCase()} yerleştirin veya Edit PCell’de Koruma Halkasını (Guard Ring) açın.`,
        bbox: m.channelBbox,
      });
    } else if (distUm > limits.maxTapDistanceUm * 0.7) {
      status = 'warn';
    }

    latchupMetrics.push({
      mosId: m.id,
      mosType: m.type,
      requiredTap,
      distanceUm: distUm,
      limitUm: limits.maxTapDistanceUm,
      status,
      bbox: m.channelBbox,
      nearestTapPt,
    });
  }

  // =========================================================================
  // 2. CMP METAL DENSITY MAP (TILE-BY-TILE EXACT UNION AREA)
  // =========================================================================
  const metalLayers: LayerId[] = ['metal1', 'metal2', 'metal3', 'metal4', 'metal5', 'metal6'];
  const densitySummaries: LayerDensitySummary[] = [];
  const densityTiles: DensityTile[] = [];

  if (boxes.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
      const nb = normalizeBoxCoords(b);
      if (nb.x1 < minX) minX = nb.x1;
      if (nb.y1 < minY) minY = nb.y1;
      if (nb.x2 > maxX) maxX = nb.x2;
      if (nb.y2 > maxY) maxY = nb.y2;
    }

    const spanW = Math.max(12, maxX - minX);
    const spanH = Math.max(12, maxY - minY);
    // Keep CMP density window grid bounded to <= 8x8 tiles even on 1.5 mm+ full-chip dies!
    // (Previously clamping tileW <= 40 created 504x504 = 254,016 tiles/layer = 1.5M sweep-lines!)
    const cols = Math.max(2, Math.min(8, Math.round(spanW / 24)));
    const rows = Math.max(2, Math.min(8, Math.round(spanH / 24)));
    const tileW = Math.max(16, Math.ceil(spanW / cols));
    const tileH = Math.max(16, Math.ceil(spanH / rows));
    const dieWin: Rect = { x1: minX, y1: minY, x2: maxX, y2: maxY };
    const dieArea = Math.max(1, (maxX - minX) * (maxY - minY));

    for (const ml of metalLayers) {
      const layerRects = boxes.filter((b) => b.layer === ml).map(normalizeBoxCoords);
      if (layerRects.length === 0) continue;

      const globalArea = computeUnionAreaInWindow(layerRects, dieWin);
      const globalDensityPct = (globalArea / dieArea) * 100;

      let minTilePct = 100;
      let maxTilePct = 0;
      let lowTiles = 0;
      let highTiles = 0;

      for (let ty = minY; ty < maxY; ty += tileH) {
        const y2 = Math.min(maxY, ty + tileH);
        if (y2 - ty < 4) continue;
        for (let tx = minX; tx < maxX; tx += tileW) {
          const x2 = Math.min(maxX, tx + tileW);
          if (x2 - tx < 4) continue;
          const win: Rect = { x1: tx, y1: ty, x2, y2 };
          const wArea = (x2 - tx) * (y2 - ty);
          const cov = (computeUnionAreaInWindow(layerRects, win) / wArea) * 100;
          if (cov < minTilePct) minTilePct = cov;
          if (cov > maxTilePct) maxTilePct = cov;
          let st: 'ok' | 'low' | 'high' = 'ok';
          if (cov < limits.minMetalDensityPct) {
            st = 'low';
            lowTiles++;
          } else if (cov > limits.maxMetalDensityPct) {
            st = 'high';
            highTiles++;
          }
          densityTiles.push({ x1: tx, y1: ty, x2, y2, layer: ml, densityPct: cov, status: st });
        }
      }

      densitySummaries.push({
        layer: ml,
        globalDensityPct,
        minTilePct,
        maxTilePct,
        lowTiles,
        highTiles,
      });

      if (globalDensityPct < limits.minMetalDensityPct) {
        issues.push({
          id: `SO-${issueIdx++}`,
          category: 'density',
          severity: 'warning',
          ruleCode: `DENSITY.MIN.${ml.toUpperCase()}`,
          title:
            lang === 'en'
              ? `Low CMP Density on ${ml.toUpperCase()} (${globalDensityPct.toFixed(1)}%)`
              : `${ml.toUpperCase()} Düşük CMP Yoğunluğu (${globalDensityPct.toFixed(1)}%)`,
          message:
            lang === 'en'
              ? `${ml.toUpperCase()} coverage is ${globalDensityPct.toFixed(1)}% (< ${limits.minMetalDensityPct}% foundry target), risking oxide dishing during CMP planarization.`
              : `${ml.toUpperCase()} doluluk oranı %${globalDensityPct.toFixed(1)} (< %${limits.minMetalDensityPct} dökümhane hedefi); CMP parlatmada çökme riski oluşturur.`,
          fixHint:
            lang === 'en'
              ? `Click "Generate Dummy Fill" to insert DRC-clean floating ${ml.toUpperCase()} fill tiles.`
              : `DRC hatasız boşluk doldurma karoları için "Dummy Fill Üret" butonuna tıklayın.`,
          bbox: dieWin,
        });
      } else if (globalDensityPct > limits.maxMetalDensityPct) {
        issues.push({
          id: `SO-${issueIdx++}`,
          category: 'density',
          severity: 'warning',
          ruleCode: `DENSITY.MAX.${ml.toUpperCase()}`,
          title:
            lang === 'en'
              ? `High CMP Density on ${ml.toUpperCase()} (${globalDensityPct.toFixed(1)}%)`
              : `${ml.toUpperCase()} Yüksek CMP Yoğunluğu (${globalDensityPct.toFixed(1)}%)`,
          message:
            lang === 'en'
              ? `${ml.toUpperCase()} coverage is ${globalDensityPct.toFixed(1)}% (> ${limits.maxMetalDensityPct}% max), risking metal slotting/erosion.`
              : `${ml.toUpperCase()} doluluk oranı %${globalDensityPct.toFixed(1)} (> %${limits.maxMetalDensityPct} sınır).`,
          fixHint:
            lang === 'en'
              ? `Add cheese slots in wide ${ml.toUpperCase()} buses to reduce local metal density.`
              : `Geniş ${ml.toUpperCase()} baralarına boşaltma yarıkları (slot) ekleyin.`,
          bbox: dieWin,
        });
      }
    }
  }

  // =========================================================================
  // 3. PROCESS ANTENNA RATIO (PAR) CHECK
  // =========================================================================
  // Compute connected Gate Oxide Area per net
  const gateAreaByNet = new Map<string, number>();
  const gateBboxByNet = new Map<string, Rect>();
  for (const m of extraction.mosfets) {
    const gArea = Math.max(1e-6, m.wUm * m.lUm);
    gateAreaByNet.set(m.gateNet, (gateAreaByNet.get(m.gateNet) || 0) + gArea);
    if (!gateBboxByNet.has(m.gateNet)) {
      gateBboxByNet.set(m.gateNet, m.channelBbox);
    }
  }

  const antennaMetrics: AntennaNetMetric[] = [];
  let maxObservedAntennaRatio = 0;

  for (const net of extraction.nets) {
    const gateArea = gateAreaByNet.get(net.name);
    if (!gateArea || gateArea <= 0) continue;

    let worstLayer: LayerId = 'metal1';
    let worstMetalArea = 0;
    let worstRatio = 0;

    for (const ml of metalLayers) {
      const bd = net.layerBreakdown[ml];
      if (!bd || bd.areaLambda2 <= 0) continue;
      const areaUm2 = bd.areaLambda2 * tech.lambdaUm * tech.lambdaUm;
      const ratio = areaUm2 / gateArea;
      if (ratio > worstRatio) {
        worstRatio = ratio;
        worstMetalArea = areaUm2;
        worstLayer = ml;
      }
    }

    if (worstRatio <= 0) continue;
    if (worstRatio > maxObservedAntennaRatio) maxObservedAntennaRatio = worstRatio;

    // Real CMOS wafer plasma-discharge physics: an active S/D diffusion junction (ndiff/pdiff
    // driver output or reverse-biased antenna diode) already fabricated at M1 shunts upper-metal
    // plasma charge safely into the well/substrate, raising the allowable PAR dramatically.
    const diffAreaL2 =
      (net.layerBreakdown.ndiff?.areaLambda2 ?? 0) +
      (net.layerBreakdown.pdiff?.areaLambda2 ?? 0);
    const diffAreaUm2 = diffAreaL2 * tech.lambdaUm * tech.lambdaUm;
    const effectiveAntennaLimit =
      diffAreaUm2 > 0
        ? limits.antennaMaxRatio +
          Math.round(4000 * diffAreaUm2 + 200 * (diffAreaUm2 / gateArea))
        : limits.antennaMaxRatio;

    const status: 'pass' | 'warn' | 'fail' =
      worstRatio > effectiveAntennaLimit
        ? 'fail'
        : worstRatio > effectiveAntennaLimit * 0.65
        ? 'warn'
        : 'pass';

    const bbox = gateBboxByNet.get(net.name) || (net.tiles[0] ?? { x1: 0, y1: 0, x2: 10, y2: 10 });
    antennaMetrics.push({
      netName: net.name,
      gateAreaUm2: gateArea,
      maxLayer: worstLayer,
      metalAreaUm2: worstMetalArea,
      ratio: worstRatio,
      limitRatio: effectiveAntennaLimit,
      status,
      bbox,
    });

    if (status === 'fail') {
      issues.push({
        id: `SO-${issueIdx++}`,
        category: 'antenna',
        severity: 'error',
        ruleCode: `ANTENNA.${worstLayer.toUpperCase()}`,
        title:
          lang === 'en'
            ? `Process Antenna Violation on "${net.name}" (${Math.round(worstRatio)}:1)`
            : `"${net.name}" Düğümünde Anten İhlali (${Math.round(worstRatio)}:1)`,
        message:
          lang === 'en'
            ? `Net "${net.name}" has ${worstLayer.toUpperCase()} area ${worstMetalArea.toFixed(2)}µm² driving only ${gateArea.toFixed(4)}µm² of gate oxide (Ratio ${worstRatio.toFixed(0)}:1 > ${effectiveAntennaLimit}:1).`
            : `"${net.name}" düğümündeki ${worstLayer.toUpperCase()} alanı (${worstMetalArea.toFixed(2)}µm²) / kapı oksit alanı (${gateArea.toFixed(4)}µm²) oranı ${worstRatio.toFixed(0)}:1 (> ${effectiveAntennaLimit}:1).`,
        fixHint:
          lang === 'en'
            ? `Break the long ${worstLayer.toUpperCase()} run near the gate with an upper-layer Metal Jumper (via up & back down) or add a reverse-biased N+/P-Sub Antenna Diode.`
            : `Kapıya yakın noktada bir üst metal katmanına köprü (Metal Jumper) atın veya N+/P-Sub Anten Diyodu bağlayın.`,
        bbox,
        netName: net.name,
      });
    }
  }

  antennaMetrics.sort((a, b) => b.ratio - a.ratio);

  // =========================================================================
  // 4. LAYOUT ELECTRICAL RULE CHECK (ERC): FLOATING ISLANDS & UNTIED TAPS
  // =========================================================================
  // 4A. Floating / Unpowered Circuit Island Check:
  // Any connected MOSFET/passive cluster that has ZERO electrical path to VDD or GND/0
  // (e.g., a freshly dropped Current Mirror or Diff Pair whose pins have not been wired yet!)
  const activeMos = extraction.mosfets.filter((m) => {
    // Skip inert off-state lithography dummy fingers (gate tied to OFF supply rail & D===S)
    const gIsOff =
      (m.type === 'pmos' && isVddNetName(m.gateNet)) ||
      (m.type === 'nmos' && isGroundNetName(m.gateNet));
    return !(gIsOff && m.drainNet === m.sourceNet);
  });
  const passives = extraction.passives ?? [];
  const totalDevs = activeMos.length + passives.length;
  if (activeMos.length > 0) {
    const devParent = Array.from({ length: totalDevs }, (_, i) => i);
    const findDev = (i: number): number =>
      devParent[i] === i ? i : (devParent[i] = findDev(devParent[i]));
    const netToFirstDev = new Map<string, number>();
    const linkNet = (raw: string, dIdx: number) => {
      const k = raw.trim().toUpperCase();
      if (!k || k === 'NC') return;
      const prev = netToFirstDev.get(k);
      if (prev === undefined) {
        netToFirstDev.set(k, dIdx);
      } else {
        devParent[findDev(prev)] = findDev(dIdx);
      }
    };
    activeMos.forEach((m, i) => {
      linkNet(m.gateNet, i);
      linkNet(m.drainNet, i);
      linkNet(m.sourceNet, i);
    });
    passives.forEach((p, idx) => {
      const dIdx = activeMos.length + idx;
      linkNet(p.netA, dIdx);
      linkNet(p.netB, dIdx);
    });

    interface DevCluster {
      mosIds: string[];
      nets: Set<string>;
      hasSupplyOrGnd: boolean;
      bbox: Rect;
    }
    const clusters = new Map<number, DevCluster>();
    activeMos.forEach((m, i) => {
      const root = findDev(i);
      const c = clusters.get(root) || {
        mosIds: [],
        nets: new Set<string>(),
        hasSupplyOrGnd: false,
        bbox: { ...m.channelBbox },
      };
      c.mosIds.push(m.id);
      for (const n of [m.gateNet, m.drainNet, m.sourceNet]) {
        if (n) {
          c.nets.add(n);
          if (isVddNetName(n) || isGroundNetName(n)) c.hasSupplyOrGnd = true;
        }
      }
      c.bbox.x1 = Math.min(c.bbox.x1, m.channelBbox.x1);
      c.bbox.y1 = Math.min(c.bbox.y1, m.channelBbox.y1);
      c.bbox.x2 = Math.max(c.bbox.x2, m.channelBbox.x2);
      c.bbox.y2 = Math.max(c.bbox.y2, m.channelBbox.y2);
      clusters.set(root, c);
    });
    passives.forEach((p, idx) => {
      const root = findDev(activeMos.length + idx);
      const c = clusters.get(root);
      if (!c) return;
      for (const n of [p.netA, p.netB]) {
        if (n) {
          c.nets.add(n);
          if (isVddNetName(n) || isGroundNetName(n)) c.hasSupplyOrGnd = true;
        }
      }
    });

    for (const c of clusters.values()) {
      if (c.hasSupplyOrGnd || c.mosIds.length === 0) continue;
      const sampleNets = Array.from(c.nets).slice(0, 4).join(', ');
      issues.push({
        id: `SO-${issueIdx++}`,
        category: 'erc',
        severity: 'warning',
        ruleCode: 'ERC.FLOATING_ISLAND',
        title:
          lang === 'en'
            ? `Unconnected Circuit Block (${c.mosIds.length} MOS)`
            : `Bağlantısız Devre Adası (${c.mosIds.length} MOS)`,
        message:
          lang === 'en'
            ? `${c.mosIds.slice(0, 4).join(', ')}${c.mosIds.length > 4 ? ` (+${c.mosIds.length - 4})` : ''} has NO electrical path to VDD or GND (nets: ${sampleNets}).`
            : `${c.mosIds.slice(0, 4).join(', ')}${c.mosIds.length > 4 ? ` (+${c.mosIds.length - 4})` : ''} için VDD veya GND besleme yolu yok (düğümler: ${sampleNets}).`,
        fixHint:
          lang === 'en'
            ? `Wire this block's supply/source rail (e.g. SRC) and signal pins to your main circuit rails (VDD / GND / signals).`
            : `Bu bloğun besleme/kaynak hattını (örn. SRC) ve sinyal pinlerini ana devre hatlarına (VDD / GND / sinyaller) bağlayın.`,
        bbox: c.bbox,
      });
    }
  }

  // 4B. Untied Contacted Well/Substrate Tap Check (e.g. Guard Ring or Tap Cell not wired to VDD/GND yet!)
  const reportedUntiedTapNets = new Set<string>();
  const findNetForTap = (tb: Rect, layer: 'ntap' | 'ptap') => {
    for (const net of extraction.nets) {
      for (const t of net.tiles) {
        if (t.layer === layer && rectsStrictlyOverlap(tb, t)) {
          return net.name;
        }
      }
    }
    return null;
  };
  for (const tb of contactedNtapBoxes) {
    const netName = findNetForTap(tb, 'ntap');
    if (netName && !isVddNetName(netName)) {
      const key = `ntap:${netName}`;
      if (!reportedUntiedTapNets.has(key)) {
        reportedUntiedTapNets.add(key);
        const baseTapNet = netName.split(':').pop()!.split('#')[0];
        const isReverseShort = isGroundNetName(netName) || isGroundNetName(baseTapNet);
        issues.push({
          id: `SO-${issueIdx++}`,
          category: 'erc',
          severity: isReverseShort ? 'error' : 'warning',
          ruleCode: isReverseShort ? 'ERC.WELL_GND_SHORT' : 'ERC.NTAP_NOT_TIED',
          title: isReverseShort
            ? lang === 'en'
              ? `N-Well Tap Shorted to GND (${netName}) — Latch-Up Risk!`
              : `N-Kuyu Tap GND’ye Kısa Devre (${netName}) — Latch-Up Riski!`
            : lang === 'en'
              ? `N-Well Tap Not Tied to VDD (${netName})`
              : `N-Kuyu Tap VDD’ye Bağlı Değil (${netName})`,
          message: isReverseShort
            ? lang === 'en'
              ? `Contacted N-Tap / N-Well guard ring on "${netName}" is tied to Ground instead of VDD, forward-biasing p+/N-Well diodes and causing a VDD–GND latch-up short in silicon.`
              : `"${netName}" hattındaki kontaklı N-Tap / N-Kuyu koruma halkası VDD yerine GND’ye bağlı; silisyumda ileri yönlü p+/N-Well diyodu ve VDD–GND kısa devresi oluşturur.`
            : lang === 'en'
              ? `Contacted N-Tap / Guard Ring on net "${netName}" is not electrically connected to VDD.`
              : `"${netName}" düğümündeki kontaklı N-Tap / Koruma Halkası elektriksel olarak VDD’ye bağlı değil.`,
          fixHint: isReverseShort
            ? lang === 'en'
              ? `Use P-Tap (outside N-Well) for GND guard rings, or re-route this N-Tap to VDD.`
              : `GND koruma halkası için N-Well dışında P-Tap kullanın veya bu N-Tap’i VDD’ye bağlayın.`
            : lang === 'en'
              ? `Route Metal1 from this N-Tap / Guard Ring to the VDD supply rail.`
              : `Bu N-Tap / Koruma Halkasından Metal1 ile VDD besleme hattına yol çekin.`,
          bbox: tb,
          netName,
        });
      }
    }
  }
  for (const tb of contactedPtapBoxes) {
    const netName = findNetForTap(tb, 'ptap');
    if (netName && !isGroundNetName(netName)) {
      const key = `ptap:${netName}`;
      if (!reportedUntiedTapNets.has(key)) {
        reportedUntiedTapNets.add(key);
        const baseTapNet = netName.split(':').pop()!.split('#')[0];
        const isVddSubShort = isVddNetName(netName) || isVddNetName(baseTapNet);
        issues.push({
          id: `SO-${issueIdx++}`,
          category: 'erc',
          severity: isVddSubShort ? 'error' : 'warning',
          ruleCode: isVddSubShort ? 'ERC.SUBSTRATE_VDD_SHORT' : 'ERC.PTAP_NOT_TIED',
          title: isVddSubShort
            ? lang === 'en'
              ? `P-Substrate Short: P-Tap Tied to VDD (${netName})!`
              : `P-Substrat Kısa Devresi: P-Tap VDD’ye Bağlı (${netName})!`
            : lang === 'en'
              ? `Substrate P-Tap Not Tied to GND (${netName})`
              : `Alttaş P-Tap GND’ye Bağlı Değil (${netName})`,
          message: isVddSubShort
            ? lang === 'en'
              ? `Contacted P-Tap / Guard Ring on "${netName}" ties VDD straight into the conductive P-Substrate, shorting VDD to GND across the wafer even if classic RC post-layout SPICE misses it!`
              : `"${netName}" hattındaki kontaklı P-Tap / Koruma Halkası VDD’yi doğrudan iletken P-Substrat’a bağlıyor — klasik RC post-layout SPICE kaçırsa bile çip fabrikadan VDD–GND kısa devre gelir!`
            : lang === 'en'
              ? `Contacted P-Tap / Guard Ring on net "${netName}" is not electrically connected to GND (0).`
              : `"${netName}" düğümündeki kontaklı P-Tap / Koruma Halkası elektriksel olarak GND (0) hattına bağlı değil.`,
          fixHint: isVddSubShort
            ? lang === 'en'
              ? `Replace this P-Tap with an N-Tap inside an N-Well for a VDD guard ring, or wire P-Tap to GND.`
              : `VDD koruma halkası için P-Tap yerine N-Well içinde N-Tap kullanın veya bu P-Tap’i GND’ye bağlayın.`
            : lang === 'en'
              ? `Route Metal1 from this P-Tap / Guard Ring to the GND (0) supply rail.`
              : `Bu P-Tap / Koruma Halkasından Metal1 ile GND (0) hattına yol çekin.`,
          bbox: tb,
          netName,
        });
      }
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');

  return {
    status: hasError ? 'fail' : hasWarn ? 'warn' : 'pass',
    maxTapDistanceLimitUm: limits.maxTapDistanceUm,
    maxObservedTapDistUm,
    latchupMetrics,
    densitySummaries,
    densityTiles,
    antennaLimitRatio: limits.antennaMaxRatio,
    maxObservedAntennaRatio,
    antennaMetrics,
    issues,
  };
}

/**
 * Generates DRC-clean floating checkerboard Dummy Metal Fill tiles in empty regions
 * of the die to satisfy foundry CMP metal density (20%–80%) without shorting any net!
 */
export function generateDummyMetalFill(
  existingBoxes: LayoutBox[],
  tech: TechFile,
  targetLayer: LayerId = 'metal1'
): LayoutBox[] {
  if (existingBoxes.length === 0) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of existingBoxes) {
    const nb = normalizeBoxCoords(b);
    if (nb.x1 < minX) minX = nb.x1;
    if (nb.y1 < minY) minY = nb.y1;
    if (nb.x2 > maxX) maxX = nb.x2;
    if (nb.y2 > maxY) maxY = nb.y2;
  }

  const lDef = tech.layers[targetLayer];
  const minW = Math.max(3, lDef?.minWidthLambda ?? 3);
  const minSp = Math.max(3, lDef?.minSpacingLambda ?? 3);
  // Size tiles comfortably above minWidth so checkerboard coverage reliably clears the 20% CMP target
  // while staying well below the 80% max ceiling and strictly DRC-clean (> minSpacing from all active shapes)!
  const tileSize = Math.max(6, minW + 2);
  const pitch = tileSize + minSp + 1;
  const keepout = minSp + 1;

  // Keep out from existing shapes on targetLayer PLUS adjacent contacts/vias so fill never breaks enclosure rules!
  const adjacentVias: Record<string, LayerId[]> = {
    metal1: ['metal1', 'contact', 'via1'],
    metal2: ['metal2', 'via1', 'via2'],
    metal3: ['metal3', 'via2', 'via3'],
    metal4: ['metal4', 'via3', 'via4'],
    metal5: ['metal5', 'via4', 'via5'],
    metal6: ['metal6', 'via5'],
  };
  const avoidSet = new Set<LayerId>(adjacentVias[targetLayer] ?? [targetLayer]);
  const avoidBoxes = existingBoxes
    .filter((b) => avoidSet.has(b.layer))
    .map(normalizeBoxCoords);

  // Spatial hash index over avoidBoxes so fill generation stays O(N) even on 2,000+ shape chips!
  const spCell = Math.max(16, pitch * 2);
  const avoidGrid = new Map<string, Rect[]>();
  const globalAvoid: Rect[] = [];
  for (let i = 0; i < avoidBoxes.length; i++) {
    const ab = avoidBoxes[i];
    const gx1 = Math.floor((ab.x1 - keepout) / spCell);
    const gx2 = Math.floor((ab.x2 + keepout) / spCell);
    const gy1 = Math.floor((ab.y1 - keepout) / spCell);
    const gy2 = Math.floor((ab.y2 + keepout) / spCell);
    if ((gx2 - gx1 + 1) * (gy2 - gy1 + 1) > 200) {
      globalAvoid.push(ab);
      continue;
    }
    for (let gx = gx1; gx <= gx2; gx++) {
      for (let gy = gy1; gy <= gy2; gy++) {
        const k = `${gx},${gy}`;
        let list = avoidGrid.get(k);
        if (!list) {
          list = [];
          avoidGrid.set(k, list);
        }
        list.push(ab);
      }
    }
  }

  const isTileBlocked = (fx1: number, fy1: number, fx2: number, fy2: number): boolean => {
    for (let i = 0; i < globalAvoid.length; i++) {
      const ab = globalAvoid[i];
      if (
        !(
          fx2 + keepout <= ab.x1 ||
          fx1 - keepout >= ab.x2 ||
          fy2 + keepout <= ab.y1 ||
          fy1 - keepout >= ab.y2
        )
      ) {
        return true;
      }
    }
    const gx1 = Math.floor(fx1 / spCell);
    const gx2 = Math.floor(fx2 / spCell);
    const gy1 = Math.floor(fy1 / spCell);
    const gy2 = Math.floor(fy2 / spCell);
    for (let gx = gx1; gx <= gx2; gx++) {
      for (let gy = gy1; gy <= gy2; gy++) {
        const list = avoidGrid.get(`${gx},${gy}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const ab = list[i];
          if (
            !(
              fx2 + keepout <= ab.x1 ||
              fx1 - keepout >= ab.x2 ||
              fy2 + keepout <= ab.y1 ||
              fy1 - keepout >= ab.y2
            )
          ) {
            return true;
          }
        }
      }
    }
    return false;
  };

  const fillBoxes: LayoutBox[] = [];
  const gid = `dummy-fill-${targetLayer}-${Date.now().toString(36)}`;
  let idx = 0;

  for (let y = Math.ceil(minY) + 1; y + tileSize <= Math.floor(maxY) - 1; y += pitch) {
    for (let x = Math.ceil(minX) + 1; x + tileSize <= Math.floor(maxX) - 1; x += pitch) {
      const fx1 = x;
      const fy1 = y;
      const fx2 = x + tileSize;
      const fy2 = y + tileSize;

      if (!isTileBlocked(fx1, fy1, fx2, fy2)) {
        fillBoxes.push({
          id: `${gid}-${idx++}`,
          layer: targetLayer,
          x1: fx1,
          y1: fy1,
          x2: fx2,
          y2: fy2,
          groupId: gid,
          groupName: `DUMMY_${targetLayer.toUpperCase()}`,
        });
      }
      if (fillBoxes.length >= 900) return fillBoxes;
    }
  }

  return fillBoxes;
}
