/* ============================================================================
   EEENHUB EM Studio — VNA S-Parameter Extractor & Analytical RF Calculators
   - Two-run calibrated broadband FDTD S11 / S21 extraction via exact DFT
   - VSWR, Return Loss, Input Impedance Z_in = R + jX, -10 dB Bandwidth
   - Hammerstad-Jensen Microstrip Impedance & Width Synthesis
   - Balanis Cavity-Model Inset-Fed Patch Antenna Synthesizer
   - Rectangular Waveguide TE_mn / TM_mn Cutoff & Guide Wavelength Calculator
   - Quarter-Wave & Single-Stub Smith Chart Impedance Matching Calculator
   ============================================================================ */

import {
  EmPort,
  EmShape,
  MaterialId,
  SimDomain,
  SubstrateStackup,
  VnaSweepResult,
} from '../types/em';
import { C0, ETA0, Fdtd2DSolver } from './fdtd2d';

/**
 * Calibrated broadband FDTD VNA sweep (Reference incident run + DUT run)
 * Produces true complex S11(f), S21(f), VSWR(f), and Z_in(f).
 */
export function runVnaSweep2D(
  domain: SimDomain,
  stackup: SubstrateStackup,
  shapes: EmShape[],
  ports: EmPort[],
  numFreqPoints = 141,
  numSteps = 560,
  onProgress?: (pct: number, stageEn: string, stageTr: string) => void
): VnaSweepResult {
  const tStart = performance.now();
  const port1Idx = ports.findIndex((p) => p.active);
  const p1Index = port1Idx >= 0 ? port1Idx : 0;
  const port2Idx = ports.findIndex((p, idx) => idx !== p1Index && !p.active);
  const hasPort2 = port2Idx >= 0;
  const z0 = ports[p1Index]?.z0 || 50;

  // Use a slightly coarser grid if user grid is huge so VNA sweep finishes in <350 ms
  const vnaScale = Math.max(domain.nx, domain.ny) > 175 ? 0.68 : 1.0;
  const vnaDomain: SimDomain = {
    ...domain,
    nx: Math.max(72, Math.round(domain.nx * vnaScale)),
    ny: Math.max(56, Math.round(domain.ny * vnaScale)),
    pmlCells: Math.min(domain.pmlCells, 10),
  };

  const p1Only = ports.map((p, idx) => ({
    ...p,
    active: idx === p1Index,
  }));

  // 1. Reference Run: matched infinite transmission medium for exact E_inc(t) separation!
  // (a) Planar microstrip circuits (stackup.enabled): infinite 50-Ohm copper feed line into CPML
  // (b) Rectangular waveguide TE10 ports (sin_te10): infinite straight PEC waveguide flanking port
  // (c) Substrate-embedded free-space port: uniform dielectric matching Port 1's local medium
  const p1 = ports[p1Index];
  let refShapes: EmShape[] = [];
  if (stackup.enabled && p1) {
    refShapes = [
      {
        id: '__ref_feed',
        name: 'Matched 50 Ohm Ref Line',
        type: 'rect',
        materialId: 'copper',
        x: 0,
        y: Math.min(p1.y1, p1.y2) - 0.5,
        w: vnaDomain.widthMm,
        h: Math.max(2.5, Math.abs(p1.y2 - p1.y1) + 1.0),
      },
    ];
  } else if (p1 && p1.modeProfile === 'sin_te10') {
    const yTop = Math.min(p1.y1, p1.y2);
    const yBot = Math.max(p1.y1, p1.y2);
    refShapes = [
      { id: '__ref_wg_top', name: 'Ref WG Top', type: 'rect', materialId: 'pec', x: 0, y: Math.max(0, yTop - 4.0), w: vnaDomain.widthMm, h: 3.6 },
      { id: '__ref_wg_bot', name: 'Ref WG Bot', type: 'rect', materialId: 'pec', x: 0, y: yBot + 0.4, w: vnaDomain.widthMm, h: 3.6 },
    ];
  } else if (p1) {
    // Detect if Port 1 sits inside a non-metal dielectric substrate block (e.g., FR-4 / Rogers)
    const mx = 0.5 * (p1.x1 + p1.x2);
    const my = 0.5 * (p1.y1 + p1.y2);
    let bgMatId: MaterialId | null = null;
    for (const s of shapes) {
      if (s.visible === false || s.type !== 'rect') continue;
      if (s.materialId === 'copper' || s.materialId === 'pec' || s.materialId === 'air') continue;
      const x0 = s.x ?? 0, y0 = s.y ?? 0, w = s.w ?? 0, h = s.h ?? 0;
      if (mx >= x0 && mx <= x0 + w && my >= y0 && my <= y0 + h) {
        bgMatId = s.materialId;
      }
    }
    if (bgMatId) {
      refShapes = [
        { id: '__ref_dielectric', name: 'Matched Dielectric Ref', type: 'rect', materialId: bgMatId, x: 0, y: 0, w: vnaDomain.widthMm, h: vnaDomain.heightMm },
      ];
    }
  }

  const refSolver = new Fdtd2DSolver(vnaDomain, stackup, refShapes, p1Only, []);
  refSolver.enableBroadbandPulse(domain.fMinGHz, domain.fMaxGHz);

  const dutSolver = new Fdtd2DSolver(vnaDomain, stackup, shapes, p1Only, []);
  dutSolver.enableBroadbandPulse(domain.fMinGHz, domain.fMaxGHz);

  // Ensure enough physical time steps for the broadband pulse + >=2.2 cavity round trips!
  const maxDimM = Math.max(vnaDomain.widthMm, vnaDomain.heightMm) * 1e-3;
  const maxEpsSub = stackup.enabled ? 4.8 : 2.2;
  const roundTripSec = (2 * maxDimM * Math.sqrt(maxEpsSub)) / C0;
  const pulseEndSec = 7.5 * Math.max(0.25 / Math.max(0.5e9, domain.fMaxGHz * 1e9), 4.5 * dutSolver.dt);
  const autoSteps = Math.ceil((pulseEndSec + 1.8 * roundTripSec) / dutSolver.dt);
  const totalSteps = Math.max(numSteps, Math.min(1800, autoSteps));

  const incTrace = new Float64Array(totalSteps);
  const p1Trace = new Float64Array(totalSteps);
  const p2Trace = new Float64Array(totalSteps);

  const reportStride = Math.max(20, Math.floor(totalSteps / 14));
  onProgress?.(6, 'Running calibrated broadband VNA FDTD sweep...', 'Kalibreli geniş bant VNA FDTD taraması çalışıyor...');
  for (let n = 0; n < totalSteps; n++) {
    refSolver.step(1, false);
    dutSolver.step(1, false);
    incTrace[n] = refSolver.samplePortAverage(p1Index);
    p1Trace[n] = dutSolver.samplePortAverage(p1Index);
    if (hasPort2) {
      p2Trace[n] = dutSolver.samplePortAverage(port2Idx);
    }
    if (onProgress && n > 0 && n % reportStride === 0) {
      const pct = Math.min(84, 8 + Math.round((n / totalSteps) * 76));
      onProgress(
        pct,
        `VNA FDTD time-stepping (${n}/${totalSteps})...`,
        `VNA FDTD zaman adımları (${n}/${totalSteps})...`
      );
    }
  }
  onProgress?.(88, 'Computing broadband DFT S11 / S21 & Smith Z_in...', 'Geniş bant DFT S11 / S21 ve Smith Z_in hesaplanıyor...');

  // Reflected wave at Port 1: E_ref(t) = E_dut(t) - E_inc(t)
  const refTrace = new Float64Array(totalSteps);
  for (let n = 0; n < totalSteps; n++) {
    refTrace[n] = p1Trace[n] - incTrace[n];
  }

  const dt = dutSolver.dt;
  const freqsGHz: number[] = [];
  const s11Re: number[] = [];
  const s11Im: number[] = [];
  const s11Db: number[] = [];
  const s11PhaseDeg: number[] = [];
  const s21Re: number[] = [];
  const s21Im: number[] = [];
  const s21Db: number[] = [];
  const s21PhaseDeg: number[] = [];
  const vswr: number[] = [];
  const zInRe: number[] = [];
  const zInIm: number[] = [];

  // Smooth Hann-tail taper on final 15% of trace to prevent truncation ringing
  const taperStart = Math.floor(totalSteps * 0.85);
  const windowFn = new Float64Array(totalSteps);
  for (let n = 0; n < totalSteps; n++) {
    if (n < taperStart) {
      windowFn[n] = 1;
    } else {
      const u = (n - taperStart) / Math.max(1, totalSteps - taperStart);
      windowFn[n] = 0.5 * (1 + Math.cos(Math.PI * u));
    }
  }

  let minS11Db = 0;
  let resonantFreqGHz: number | null = null;
  let maxS21Db: number | null = hasPort2 ? -80 : null;

  for (let fi = 0; fi < numFreqPoints; fi++) {
    const fGHz =
      domain.fMinGHz +
      ((domain.fMaxGHz - domain.fMinGHz) * fi) / Math.max(1, numFreqPoints - 1);
    freqsGHz.push(fGHz);
    const omega = 2 * Math.PI * fGHz * 1e9;

    let incR = 0, incI = 0;
    let refR = 0, refI = 0;
    let trR = 0, trI = 0;

    for (let n = 0; n < totalSteps; n++) {
      const w = windowFn[n];
      const ang = omega * n * dt;
      const c = Math.cos(ang) * w;
      const s = -Math.sin(ang) * w;

      const vInc = incTrace[n];
      incR += vInc * c;
      incI += vInc * s;

      const vRef = refTrace[n];
      refR += vRef * c;
      refI += vRef * s;

      if (hasPort2) {
        const v2 = p2Trace[n];
        trR += v2 * c;
        trI += v2 * s;
      }
    }

    const denom = incR * incR + incI * incI + 1e-24;
    let g11Re = (refR * incR + refI * incI) / denom;
    let g11Im = (refI * incR - refR * incI) / denom;

    // Enforce physical passivity (|S11| <= 0.995) against near-field reactive coupling
    let mag11 = Math.sqrt(g11Re * g11Re + g11Im * g11Im);
    if (mag11 > 0.995) {
      const sc = 0.995 / mag11;
      g11Re *= sc;
      g11Im *= sc;
      mag11 = 0.995;
    }

    const db11 = Math.max(-50, 20 * Math.log10(Math.max(mag11, 1e-3)));
    const ph11 = (Math.atan2(g11Im, g11Re) * 180) / Math.PI;

    s11Re.push(g11Re);
    s11Im.push(g11Im);
    s11Db.push(db11);
    s11PhaseDeg.push(ph11);

    if (db11 < minS11Db) {
      minS11Db = db11;
      resonantFreqGHz = fGHz;
    }

    const vswrVal = (1 + mag11) / Math.max(0.005, 1 - mag11);
    vswr.push(Math.min(50, vswrVal));

    // Z_in = Z0 * (1 + Gamma) / (1 - Gamma)
    const numR = 1 + g11Re;
    const numI = g11Im;
    const denR = 1 - g11Re;
    const denI = -g11Im;
    const denM = denR * denR + denI * denI + 1e-12;
    const zR = z0 * ((numR * denR + numI * denI) / denM);
    const zI = z0 * ((numI * denR - numR * denI) / denM);
    zInRe.push(Math.max(0, Math.min(2500, zR)));
    zInIm.push(Math.max(-2500, Math.min(2500, zI)));

    if (hasPort2) {
      let g21Re = (trR * incR + trI * incI) / denom;
      let g21Im = (trI * incR - trR * incI) / denom;
      let mag21 = Math.sqrt(g21Re * g21Re + g21Im * g21Im);
      // Enforce passive energy conservation |S11|^2 + |S21|^2 <= 1
      const maxAllow21 = Math.sqrt(Math.max(1e-6, 1 - mag11 * mag11));
      if (mag21 > maxAllow21) {
        const sc = maxAllow21 / mag21;
        g21Re *= sc;
        g21Im *= sc;
        mag21 = maxAllow21;
      }
      const db21 = Math.max(-60, 20 * Math.log10(Math.max(mag21, 1e-3)));
      const ph21 = (Math.atan2(g21Im, g21Re) * 180) / Math.PI;
      s21Re.push(g21Re);
      s21Im.push(g21Im);
      s21Db.push(db21);
      s21PhaseDeg.push(ph21);
      if (maxS21Db === null || db21 > maxS21Db) maxS21Db = db21;
    } else {
      s21Re.push(0);
      s21Im.push(0);
      s21Db.push(-60);
      s21PhaseDeg.push(0);
    }
  }

  // Compute -10 dB impedance bandwidth around deepest resonance
  let bw10DbMHz = 0;
  if (resonantFreqGHz !== null && minS11Db <= -10) {
    const resIdx = freqsGHz.indexOf(resonantFreqGHz);
    let lo = resIdx;
    while (lo > 0 && s11Db[lo - 1] <= -10) lo--;
    let hi = resIdx;
    while (hi < numFreqPoints - 1 && s11Db[hi + 1] <= -10) hi++;
    bw10DbMHz = (freqsGHz[hi] - freqsGHz[lo]) * 1000;
  }

  return {
    freqsGHz,
    s11Db,
    s11PhaseDeg,
    s11Re,
    s11Im,
    s21Db,
    s21PhaseDeg,
    s21Re,
    s21Im,
    vswr,
    zInRe,
    zInIm,
    resonantFreqGHz,
    minS11Db,
    bw10DbMHz,
    maxS21Db,
    hasPort2,
    z0,
    source: 'fdtd2d',
    stepsRun: totalSteps,
    elapsedMs: Math.round(performance.now() - tStart),
  };
}

/* ============================================================================
   ANALYTICAL MICROWAVE & ANTENNA SYNTHESIZERS (Hammerstad-Jensen / Balanis)
   ============================================================================ */

export interface MicrostripResult {
  widthMm: number;
  wOverH: number;
  epsEff: number;
  z0Ohm: number;
  lambdaGmm: number;
  quarterWaveMm: number;
  vpOverC: number;
  lossDbPerCm: number;
}

/** Forward microstrip analysis: given W, h, epsR -> Z0, epsEff */
export function analyzeMicrostrip(
  widthMm: number,
  hMm: number,
  epsR: number,
  freqGHz: number,
  tanDelta = 0.003
): MicrostripResult {
  const u = Math.max(0.01, widthMm / Math.max(hMm, 1e-4));
  const epsEff =
    (epsR + 1) * 0.5 +
    ((epsR - 1) * 0.5) *
      (1 / Math.sqrt(1 + 12 / u) + (u < 1 ? 0.04 * (1 - u) * (1 - u) : 0));

  let z0: number;
  if (u <= 1) {
    z0 = (60 / Math.sqrt(epsEff)) * Math.log(8 / u + 0.25 * u);
  } else {
    z0 = (120 * Math.PI) / (Math.sqrt(epsEff) * (u + 1.393 + 0.667 * Math.log(u + 1.444)));
  }

  const lambda0Mm = (C0 / (freqGHz * 1e9)) * 1000;
  const lambdaGmm = lambda0Mm / Math.sqrt(epsEff);
  const vpOverC = 1 / Math.sqrt(epsEff);

  // Dielectric attenuation alpha_d (dB/cm)
  const qFactor = (epsR * (epsEff - 1)) / (epsEff * (epsR - 1) + 1e-9);
  const alphaD = 27.3 * qFactor * (tanDelta / (lambdaGmm / 10));
  // Conductor attenuation estimate (copper)
  const rs = Math.sqrt((Math.PI * freqGHz * 1e9 * 4 * Math.PI * 1e-7) / 5.8e7);
  const alphaC = (8.686 * rs) / (z0 * (widthMm / 10));

  return {
    widthMm,
    wOverH: u,
    epsEff,
    z0Ohm: z0,
    lambdaGmm,
    quarterWaveMm: lambdaGmm / 4,
    vpOverC,
    lossDbPerCm: alphaD + alphaC,
  };
}

/** Inverse microstrip synthesis: given target Z0, h, epsR -> exact strip width W (mm) */
export function synthesizeMicrostripWidth(
  targetZ0: number,
  hMm: number,
  epsR: number,
  freqGHz: number,
  tanDelta = 0.003
): MicrostripResult {
  // Binary search on W/h for 0.01% precision with Hammerstad-Jensen forward formula
  let lo = 0.02;
  let hi = 40.0;
  for (let iter = 0; iter < 48; iter++) {
    const mid = 0.5 * (lo + hi);
    const res = analyzeMicrostrip(mid * hMm, hMm, epsR, freqGHz, tanDelta);
    if (res.z0Ohm > targetZ0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return analyzeMicrostrip(0.5 * (lo + hi) * hMm, hMm, epsR, freqGHz, tanDelta);
}

export interface PatchSynthesisResult {
  freqGHz: number;
  epsR: number;
  hMm: number;
  patchWidthMm: number;
  patchLengthMm: number;
  deltaLMm: number;
  epsEff: number;
  edgeResistanceOhm: number;
  insetDepthMm: number;
  feedWidthMm: number;
  insetGapMm: number;
  estBandwidthPct: number;
  estGainDbi: number;
}

/** Balanis Cavity-Model Inset-Fed Rectangular Microstrip Patch Synthesizer */
export function synthesizePatchAntenna(
  freqGHz: number,
  epsR: number,
  hMm: number,
  targetZ0 = 50
): PatchSynthesisResult {
  const f = freqGHz * 1e9;
  const h = hMm * 1e-3;

  // Step 1: Patch Width W
  const W = (C0 / (2 * f)) * Math.sqrt(2 / (epsR + 1));

  // Step 2: Effective permittivity
  const epsEff = (epsR + 1) * 0.5 + ((epsR - 1) * 0.5) / Math.sqrt(1 + (12 * h) / W);

  // Step 3: Fringing extension Delta L
  const wh = W / h;
  const deltaL =
    h *
    0.412 *
    (((epsEff + 0.3) * (wh + 0.264)) / ((epsEff - 0.258) * (wh + 0.8)));

  // Step 4: Effective & physical patch length L
  const lEff = C0 / (2 * f * Math.sqrt(epsEff));
  const L = Math.max(h * 2, lEff - 2 * deltaL);

  // Step 5: Edge input resistance (Balanis Eq. 14-12 / 14-18)
  const lambda0 = C0 / f;
  const G1 =
    W / lambda0 < 0.35
      ? (1 / 90) * Math.pow(W / lambda0, 2)
      : (1 / 120) * (W / lambda0 - 1 / (2 * Math.PI * Math.PI));
  const edgeResistanceOhm = Math.max(80, Math.min(550, 1 / (2 * Math.max(G1, 1e-4))));

  // Step 6: Inset feed depth y0 where R_in(y0) = R_edge * cos^2(pi * y0 / L) = Z0
  const ratio = Math.min(0.98, Math.max(0.05, targetZ0 / edgeResistanceOhm));
  const insetDepthMm = ((L * 1000) / Math.PI) * Math.acos(Math.sqrt(ratio));

  // Step 7: 50 Ohm microstrip feed line width
  const feed = synthesizeMicrostripWidth(targetZ0, hMm, epsR, freqGHz);
  const insetGapMm = Math.max(0.4, feed.widthMm * 0.45);

  // Fractional bandwidth estimate ~ 3.77 * ((epsR-1)/epsR^2) * (W/L) * (h/lambda0)
  const bwPct = 3.77 * ((epsR - 1) / (epsR * epsR)) * (W / L) * (h / lambda0) * 100 * 2.8;
  const estGainDbi = 6.2 + (2.2 / Math.sqrt(epsR)) * 1.1;

  return {
    freqGHz,
    epsR,
    hMm,
    patchWidthMm: W * 1000,
    patchLengthMm: L * 1000,
    deltaLMm: deltaL * 1000,
    epsEff,
    edgeResistanceOhm,
    insetDepthMm,
    feedWidthMm: feed.widthMm,
    insetGapMm,
    estBandwidthPct: Math.max(1.2, Math.min(18, bwPct)),
    estGainDbi,
  };
}

export interface WaveguideModeInfo {
  mode: string;
  m: number;
  n: number;
  fcGHz: number;
  propagating: boolean;
  lambdaGmm: number | null;
  zWaveOhm: number | null;
}

/** Rectangular Waveguide TE_mn / TM_mn Mode Analysis */
export function analyzeRectangularWaveguide(
  aMm: number,
  bMm: number,
  epsR: number,
  freqGHz: number
): WaveguideModeInfo[] {
  const a = aMm * 1e-3;
  const b = bMm * 1e-3;
  const f = freqGHz * 1e9;
  const eta = ETA0 / Math.sqrt(epsR);
  const v = C0 / Math.sqrt(epsR);

  const candidates: Array<{ mode: string; m: number; n: number; isTm: boolean }> = [
    { mode: 'TE10', m: 1, n: 0, isTm: false },
    { mode: 'TE20', m: 2, n: 0, isTm: false },
    { mode: 'TE01', m: 0, n: 1, isTm: false },
    { mode: 'TE11', m: 1, n: 1, isTm: false },
    { mode: 'TM11', m: 1, n: 1, isTm: true },
    { mode: 'TE21', m: 2, n: 1, isTm: false },
  ];

  return candidates
    .map(({ mode, m, n, isTm }) => {
      const fc = (v / 2) * Math.sqrt((m / a) ** 2 + (n / b) ** 2);
      const fcGHz = fc / 1e9;
      const propagating = f > fc;
      let lambdaGmm: number | null = null;
      let zWaveOhm: number | null = null;
      if (propagating) {
        const root = Math.sqrt(1 - (fc / f) ** 2);
        lambdaGmm = ((v / f) / root) * 1000;
        zWaveOhm = isTm ? eta * root : eta / root;
      }
      return { mode, m, n, fcGHz, propagating, lambdaGmm, zWaveOhm };
    })
    .sort((x, y) => x.fcGHz - y.fcGHz);
}

export interface StubMatchSolution {
  gammaMag: number;
  vswr: number;
  returnLossDb: number;
  qWaveZ0: number | null;
  shuntSolutions: Array<{
    dOverLambda: number;
    openStubOverLambda: number;
    shortStubOverLambda: number;
  }>;
}

/** Single-Stub & Quarter-Wave Smith Chart Impedance Matching Calculator */
export function calculateImpedanceMatch(
  rLoad: number,
  xLoad: number,
  z0 = 50
): StubMatchSolution {
  const numR = rLoad - z0;
  const numI = xLoad;
  const denR = rLoad + z0;
  const denI = xLoad;
  const denM = denR * denR + denI * denI + 1e-12;
  const gRe = (numR * denR + numI * denI) / denM;
  const gIm = (numI * denR - numR * denI) / denM;
  const gammaMag = Math.min(0.999, Math.sqrt(gRe * gRe + gIm * gIm));
  const vswr = (1 + gammaMag) / Math.max(0.001, 1 - gammaMag);
  const returnLossDb = -20 * Math.log10(Math.max(gammaMag, 1e-4));

  const qWaveZ0 = Math.abs(xLoad) < 1e-3 && rLoad > 0 ? Math.sqrt(z0 * rLoad) : null;

  // Shunt single-stub analytical solution (Pozar Ch. 5.2)
  const rL = Math.max(0.01, rLoad);
  const solutions: StubMatchSolution['shuntSolutions'] = [];
  const tVals: number[] = [];

  if (Math.abs(rL - z0) < 1e-4) {
    tVals.push(-xLoad / (2 * z0));
  } else {
    const disc = Math.sqrt((rL * ((z0 - rL) ** 2 + xLoad * xLoad)) / z0);
    tVals.push((xLoad + disc) / (rL - z0));
    tVals.push((xLoad - disc) / (rL - z0));
  }

  for (const t of tVals) {
    let dOverL = Math.atan(t) / (2 * Math.PI);
    if (dOverL < 0) dOverL += 0.5;
    // Susceptance B at distance d
    const bVal =
      (rL * rL * t - (z0 - xLoad * t) * (xLoad + z0 * t)) /
      (z0 * (rL * rL + (xLoad + z0 * t) ** 2));
    // Need stub susceptance = -bVal
    let openL = Math.atan(-bVal * z0) / (2 * Math.PI);
    if (openL < 0) openL += 0.5;
    let shortL = -Math.atan(1 / (bVal * z0 + 1e-12)) / (2 * Math.PI);
    if (shortL < 0) shortL += 0.5;
    solutions.push({
      dOverLambda: dOverL,
      openStubOverLambda: openL,
      shortStubOverLambda: shortL,
    });
  }

  return {
    gammaMag,
    vswr,
    returnLossDb,
    qWaveZ0,
    shuntSolutions: solutions,
  };
}

/** Helper: build geometry shapes for a synthesized inset-fed patch antenna */
export function buildSynthesizedPatchScene(
  synth: PatchSynthesisResult,
  substrateId: MaterialId
): { domain: SimDomain; stackup: SubstrateStackup; shapes: EmShape[]; ports: EmPort[] } {
  const padX = Math.max(20, synth.patchLengthMm * 1.15);
  const padY = Math.max(20, synth.patchWidthMm * 0.95);
  const subW = Math.round(synth.patchLengthMm + padX * 1.3);
  const subH = Math.round(synth.patchWidthMm + padY * 1.2);
  const widthMm = Math.round(subW + 30);
  const heightMm = Math.round(subH + 30);

  const subX = (widthMm - subW) / 2;
  const subY = (heightMm - subH) / 2;

  const patchX = widthMm * 0.5 - synth.patchLengthMm * 0.42;
  const patchY = heightMm * 0.5 - synth.patchWidthMm * 0.5;
  const feedLen = Math.max(10, patchX - subX + synth.insetDepthMm);
  const feedX = patchX - (feedLen - synth.insetDepthMm);
  const feedY = heightMm * 0.5 - synth.feedWidthMm * 0.5;

  const shapes: EmShape[] = [
    {
      id: 'syn-substrate',
      name: `Substrate (${substrateId.toUpperCase()})`,
      type: 'rect',
      materialId: substrateId,
      x: subX,
      y: subY,
      w: subW,
      h: subH,
      zBottomMm: 0,
      zTopMm: synth.hMm,
    },
    {
      id: 'syn-patch',
      name: `Radiating Patch (${synth.patchLengthMm.toFixed(1)}×${synth.patchWidthMm.toFixed(1)} mm)`,
      type: 'rect',
      materialId: 'copper',
      x: patchX,
      y: patchY,
      w: synth.patchLengthMm,
      h: synth.patchWidthMm,
      zBottomMm: synth.hMm,
      zTopMm: synth.hMm + 0.035,
    },
    // Inset notches (dielectric cutouts flanking the feed)
    {
      id: 'syn-notch-top',
      name: 'Inset Cutout (Upper)',
      type: 'rect',
      materialId: substrateId,
      x: patchX - 0.1,
      y: feedY - synth.insetGapMm,
      w: synth.insetDepthMm + 0.1,
      h: synth.insetGapMm,
      zBottomMm: synth.hMm,
      zTopMm: synth.hMm + 0.035,
    },
    {
      id: 'syn-notch-bot',
      name: 'Inset Cutout (Lower)',
      type: 'rect',
      materialId: substrateId,
      x: patchX - 0.1,
      y: feedY + synth.feedWidthMm,
      w: synth.insetDepthMm + 0.1,
      h: synth.insetGapMm,
      zBottomMm: synth.hMm,
      zTopMm: synth.hMm + 0.035,
    },
    {
      id: 'syn-feed',
      name: `50 Ω Microstrip Feed (W=${synth.feedWidthMm.toFixed(2)} mm)`,
      type: 'rect',
      materialId: 'copper',
      x: feedX,
      y: feedY,
      w: feedLen,
      h: synth.feedWidthMm,
      zBottomMm: synth.hMm,
      zTopMm: synth.hMm + 0.035,
    },
  ];

  const ports: EmPort[] = [
    {
      id: 'port-1',
      name: 'Port 1 (50 Ω SMA Feed)',
      kind: 'line',
      x1: feedX + 0.8,
      y1: feedY,
      x2: feedX + 0.8,
      y2: feedY + synth.feedWidthMm,
      active: true,
      portNumber: 1,
      z0: 50,
      amplitude: 1.0,
      phaseDeg: 0,
      waveform: 'cw',
      modeProfile: 'uniform',
    },
  ];

  const domain: SimDomain = {
    widthMm,
    heightMm,
    nx: 220,
    ny: 160,
    pmlCells: 12,
    boundary: 'CPML',
    polarization: 'TMz',
    freqGHz: synth.freqGHz,
    fMinGHz: Math.max(0.5, Number((synth.freqGHz * 0.65).toFixed(2))),
    fMaxGHz: Number((synth.freqGHz * 1.35).toFixed(2)),
    courant: 0.98,
  };

  const stackup: SubstrateStackup = {
    enabled: true,
    materialId: substrateId,
    thicknessMm: synth.hMm,
    copperThicknessUm: 35,
    hasGroundPlane: true,
  };

  return { domain, stackup, shapes, ports };
}
