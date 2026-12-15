/**
 * ============================================================================
 * REPLAY SPICE ON SILICON — REAL-TIME TRANSIENT PHYSICS ENGINE
 * ============================================================================
 * Maps any real SPICE .TRAN simulation result (ngspice-46 BSIM4.8.2 or
 * 2nd-order Trapezoidal MNA) directly onto physical silicon geometry:
 *   - Sub-sample linear interpolation of V_net(t), dV/dt(t), I_DD(t), P(t)
 *   - Per-MOSFET real-time channel conduction (OFF / SUBTH / LIN / SAT),
 *     drain current I_D(t), instantaneous crowbar/switching power P_D(t),
 *     and physical current flow direction (Source -> Drain)
 *   - Continuous scientific voltage colormap (0V Sapphire -> VDD/2 Magenta
 *     -> VDD Radiant Gold) + Miller overshoot/undershoot detection
 *   - Small-signal analog ΔV contrast boost for Op-Amp / Diff-Pair ripples
 * ============================================================================
 */

import { ExtractedMosfet, SpiceModelCard, TechFile } from '../types/vlsi';
import { parseModelCard, TranSimResult } from './spiceSimulator';

export type ReplayMosfetRegion = 'OFF' | 'SUBTH' | 'LIN' | 'SAT';

export interface ReplayMosfetState {
  id: string;
  type: 'nmos' | 'pmos';
  vg: number;
  vd: number;
  vs: number;
  vgs: number;
  vds: number;
  vov: number;
  region: ReplayMosfetRegion;
  /** Instantaneous drain current magnitude in µA */
  idUa: number;
  /** Instantaneous MOSFET channel dissipation |I_D * V_DS| in µW */
  powerUw: number;
  /** 0..1 normalized conduction glow */
  conductionIntensity: number;
  /** 0..1 normalized switching/thermal flash */
  powerIntensity: number;
  /** +1 if conventional current flows drainNet -> sourceNet, -1 if reversed, 0 if OFF */
  currentSign: -1 | 0 | 1;
}

export interface NetSwingStats {
  minV: number;
  maxV: number;
  midV: number;
  spanV: number;
}

export interface SpiceReplaySummary {
  durationNs: number;
  tStartNs: number;
  peakIddUa: number;
  peakPowerUw: number;
  netSwings: Record<string, NetSwingStats>;
  /** Normalized 0..1 fractions where peak supply current switching spikes occur */
  spikeFracs: number[];
  /** Downsampled 0..1 I_DD(t) sparkline samples for the transport scrubber */
  iddSparkline: number[];
  /** True when the largest non-supply signal swing is small (< 35% VDD — e.g. analog sine wave) */
  isSmallSignalAnalog: boolean;
  /** Time-averaged DC Q-point signed MOSFET currents (drainNet -> sourceNet in µA) for AC ΔI mode */
  meanMosfetSignedUa: Record<string, number>;
  /** Time-averaged DC Q-point signed Passive currents (netA -> netB in µA) for AC ΔI mode */
  meanPassiveUa: Record<string, number>;
  /** Peak small-signal AC current excursion |I(t) - I_DC| in µA across all devices */
  peakAcCurrentUa: number;
  /** True when circuit has steady DC bias + AC modulation (e.g. Op-Amp / Diff Pair) */
  hasDcBiasAcSignal: boolean;
}

export interface SpiceReplayFrame {
  frac: number;
  timeNs: number;
  timePs: number;
  durationNs: number;
  tStartNs: number;
  vdd: number;
  nodeVoltages: Record<string, number>;
  /** Instantaneous slew rate dV/dt in Volts per nanosecond (V/ns) */
  nodeDvDt: Record<string, number>;
  iddUa: number;
  powerUw: number;
  peakIddUa: number;
  peakPowerUw: number;
  mosfetStates: Record<string, ReplayMosfetState>;
  /** Exact SPICE signed passive branch currents (I_A->B in µA) when available from ngspice @r[i]/@c[i] */
  passiveCurrentsUa?: Record<string, number>;
  /** True when MOSFET/passive currents came directly from ngspice-46 BSIM4 (@m[id], @r[i], @c[i]) rather than Level-1 fallback */
  isExactSpiceCurrent: boolean;
  /** Total active conducting transistor count at this instant */
  activeMosCount: number;
  /** Highest instantaneously dissipating MOSFET ID at this instant (if any) */
  hottestMosId: string | null;
}

export interface VoltageSiliconPalette {
  fill: string;
  stroke: string;
  glow: string;
  text: string;
  badgeBg: string;
  /** Normalized voltage u in [0..1] (may exceed 0..1 on Miller overshoot/undershoot) */
  u: number;
  isOvershoot: boolean;
  isUndershoot: boolean;
}

function isVddName(name: string): boolean {
  const up = name.toUpperCase();
  return up === 'VDD' || up === 'VCC' || up === 'VDDA' || up === 'VDDD' || up === 'AVDD' || up === 'DVDD';
}

function isGndName(name: string): boolean {
  const up = name.toUpperCase();
  return up === 'GND' || up === 'VSS' || up === 'VSSA' || up === 'VSSD' || up === 'AGND' || up === 'DGND' || up === '0';
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const modelCardCache = new WeakMap<
  SpiceModelCard,
  { n?: ReturnType<typeof parseModelCard>; p?: ReturnType<typeof parseModelCard> }
>();
function getCachedModelCard(
  card: SpiceModelCard,
  isPmos: boolean
): ReturnType<typeof parseModelCard> {
  let entry = modelCardCache.get(card);
  if (!entry) {
    entry = {};
    modelCardCache.set(card, entry);
  }
  if (isPmos) {
    if (!entry.p) entry.p = parseModelCard(card, true);
    return entry.p;
  }
  if (!entry.n) entry.n = parseModelCard(card, false);
  return entry.n;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Resolves a net's live voltage at a given frame, handling case variations & supply rails.
 */
export function lookupReplayVoltage(
  nodeVoltages: Record<string, number>,
  netName: string,
  vdd: number
): number | undefined {
  if (netName in nodeVoltages) return nodeVoltages[netName];
  const up = netName.toUpperCase();
  if (up in nodeVoltages) return nodeVoltages[up];
  if (isVddName(netName)) return vdd;
  if (isGndName(netName)) return 0;
  return undefined;
}

/**
 * Precomputes per-net voltage min/max swings, I_DD(t) sparkline, and switching spike markers
 * once per .TRAN run (cached in useMemo for zero per-frame overhead!).
 */
export function buildSpiceReplaySummary(
  tran: TranSimResult,
  vdd: number,
  mosfets?: ExtractedMosfet[]
): SpiceReplaySummary {
  const pts = tran.points;
  if (!pts || pts.length === 0) {
    return {
      durationNs: 0,
      tStartNs: 0,
      peakIddUa: 1,
      peakPowerUw: 1,
      netSwings: {},
      spikeFracs: [],
      iddSparkline: [],
      isSmallSignalAnalog: false,
      meanMosfetSignedUa: {},
      meanPassiveUa: {},
      peakAcCurrentUa: 1,
      hasDcBiasAcSignal: false,
    };
  }

  const tStartNs = pts[0].timeNs;
  const tEndNs = pts[pts.length - 1].timeNs;
  const durationNs = Math.max(1e-6, tEndNs - tStartNs);

  let peakIddUa = 1;
  let peakPowerUw = 1;
  const netSwings: Record<string, NetSwingStats> = {};

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.iddUa > peakIddUa) peakIddUa = p.iddUa;
    if (p.powerUw > peakPowerUw) peakPowerUw = p.powerUw;
    for (const [name, v] of Object.entries(p.nodeVoltages)) {
      if (!Number.isFinite(v)) continue;
      let st = netSwings[name];
      if (!st) {
        st = { minV: v, maxV: v, midV: v, spanV: 0 };
        netSwings[name] = st;
      } else {
        if (v < st.minV) st.minV = v;
        if (v > st.maxV) st.maxV = v;
      }
    }
  }

  let maxSignalSpan = 0;
  for (const [name, st] of Object.entries(netSwings)) {
    st.spanV = Math.max(0, st.maxV - st.minV);
    st.midV = (st.minV + st.maxV) * 0.5;
    if (!isVddName(name) && !isGndName(name) && st.spanV > maxSignalSpan) {
      maxSignalSpan = st.spanV;
    }
  }

  // Downsample I_DD(t) into 96 clean sparkline bins for the transport bar
  const bins = 96;
  const iddSparkline: number[] = [];
  for (let b = 0; b < bins; b++) {
    const i0 = Math.floor((b / bins) * pts.length);
    const i1 = Math.max(i0 + 1, Math.floor(((b + 1) / bins) * pts.length));
    let localMax = 0;
    for (let k = i0; k < Math.min(pts.length, i1); k++) {
      if (pts[k].iddUa > localMax) localMax = pts[k].iddUa;
    }
    iddSparkline.push(clamp01(localMax / peakIddUa));
  }

  // Detect local switching-current spikes (> 55% of peakIddUa) OR rapid voltage switching edges
  // (so even a falling-output Unit Step u(t) discharging to GND gets crisp clickable spike markers!)
  const spikeFracs: number[] = [];
  if (pts.length >= 3) {
    // Compute combined switching activity curve = normalized I_DD(t) + normalized max |dV/dt|
    const activity: number[] = new Array(pts.length).fill(0);
    let peakAct = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const dtLoc = Math.max(1e-6, pts[i + 1].timeNs - pts[i - 1].timeNs);
      let maxSlew = 0;
      for (const name of Object.keys(pts[i].nodeVoltages)) {
        if (isVddName(name) || isGndName(name)) continue;
        const dv = Math.abs((pts[i + 1].nodeVoltages[name] ?? 0) - (pts[i - 1].nodeVoltages[name] ?? 0));
        const slew = dv / dtLoc;
        if (slew > maxSlew) maxSlew = slew;
      }
      const normI = peakIddUa > 0.5 ? pts[i].iddUa / peakIddUa : 0;
      const act = normI + Math.min(1.2, maxSlew / Math.max(1.5, vdd * 2.5));
      activity[i] = act;
      if (act > peakAct) peakAct = act;
    }

    if (peakAct > 0.35) {
      let lastFrac = -1;
      for (let i = 1; i < pts.length - 1; i++) {
        const cur = activity[i];
        if (cur >= peakAct * 0.55 && cur >= activity[i - 1] && cur >= activity[i + 1]) {
          const f = clamp01((pts[i].timeNs - tStartNs) / durationNs);
          if (f - lastFrac >= 0.05) {
            spikeFracs.push(f);
            lastFrac = f;
            if (spikeFracs.length >= 10) break;
          }
        }
      }
    }
  }

  const isSmallSignalAnalog = maxSignalSpan > 0.002 && maxSignalSpan < Math.max(0.2, vdd * 0.35);

  // Exact Small-Signal DC Q-Point Baseline (ΔI(t) = I(t) - I_Q):
  // Standard ngspice .TRAN (without uic) solves the EXACT SPICE .OP DC equilibrium at t = 0 (pts[0]),
  // which satisfies Kirchhoff's Current Law to machine precision (1e-15 A) at EVERY node — even on
  // non-integer sine periods, clipping Class-AB stages, or mixed-signal chips (analog Q-point != 0, digital Q-point == 0)!
  const meanMosfetSignedUa: Record<string, number> = {};
  const meanPassiveUa: Record<string, number> = {};
  let peakAcCurrentUa = 0.5;
  let sumIddSteady = 0;
  let minIddSteady = Infinity;
  let maxIddSteady = 0;

  const startIdx = pts.length > 10 ? Math.floor(pts.length * 0.15) : 0;
  const steadyCount = Math.max(1, pts.length - startIdx);

  const mosById = new Map<string, ExtractedMosfet>();
  if (mosfets) {
    for (const m of mosfets) mosById.set(m.id, m);
  }

  const signedMosAt = (p: (typeof pts)[number], mosId: string, idMag: number): number => {
    const m = mosById.get(mosId);
    if (!m) return idMag;
    const vd = lookupReplayVoltage(p.nodeVoltages, m.drainNet, vdd) ?? 0;
    const vs = lookupReplayVoltage(p.nodeVoltages, m.sourceNet, vdd) ?? 0;
    const sgn = idMag >= 0.02 && Math.abs(vd - vs) > 1e-4 ? (vd > vs ? 1 : -1) : 0;
    return idMag * sgn;
  };

  for (let i = startIdx; i < pts.length; i++) {
    const p = pts[i];
    sumIddSteady += p.iddUa;
    if (p.iddUa < minIddSteady) minIddSteady = p.iddUa;
    if (p.iddUa > maxIddSteady) maxIddSteady = p.iddUa;
  }

  const avgIddSteady = sumIddSteady / steadyCount;
  const p0 = pts[0];
  const p1 = pts[Math.min(1, pts.length - 1)];
  // Verify p0 is a genuine KCL-balanced SPICE .OP equilibrium (not an artificial uic startup kick!)
  const p0SmoothToP1 =
    p0.iddUa > 0.5 &&
    Math.abs(p1.iddUa - p0.iddUa) <= Math.max(8, p0.iddUa * 0.45);
  const useExactOpBaseline =
    Boolean(p0.mosfetCurrentsUa) &&
    Math.abs(p0.timeNs) < 1e-6 &&
    p0SmoothToP1 &&
    minIddSteady > 0.5;

  if (useExactOpBaseline && p0.mosfetCurrentsUa) {
    // 100% exact SPICE .OP Q-point per device (KCL-exact to machine precision on every node!)
    for (const [mosId, idMag] of Object.entries(p0.mosfetCurrentsUa)) {
      meanMosfetSignedUa[mosId] = signedMosAt(p0, mosId, idMag);
    }
    if (p0.passiveCurrentsUa) {
      for (const [pasId, val] of Object.entries(p0.passiveCurrentsUa)) {
        // Capacitors carry 0 DC current at true .OP; resistors carry exact DC bias current
        meanPassiveUa[pasId] = Number.isFinite(val) ? val : 0;
      }
    }
  } else {
    // Fallback when tStartNs > 0 or uic startup was used: only subtract DC mean on continuously
    // biased same-polarity devices (digital switched devices strictly keep I_Q = 0!).
    const mosSums: Record<string, number> = {};
    const mosMinSigned: Record<string, number> = {};
    const mosMaxSigned: Record<string, number> = {};
    const pasSums: Record<string, number> = {};
    const pasMinSigned: Record<string, number> = {};
    const pasMaxSigned: Record<string, number> = {};

    for (let i = startIdx; i < pts.length; i++) {
      const p = pts[i];
      if (p.mosfetCurrentsUa) {
        for (const [mosId, idMag] of Object.entries(p.mosfetCurrentsUa)) {
          const signed = signedMosAt(p, mosId, idMag);
          mosSums[mosId] = (mosSums[mosId] ?? 0) + signed;
          mosMinSigned[mosId] = mosId in mosMinSigned ? Math.min(mosMinSigned[mosId], signed) : signed;
          mosMaxSigned[mosId] = mosId in mosMaxSigned ? Math.max(mosMaxSigned[mosId], signed) : signed;
        }
      }
      if (p.passiveCurrentsUa) {
        for (const [pasId, val] of Object.entries(p.passiveCurrentsUa)) {
          pasSums[pasId] = (pasSums[pasId] ?? 0) + val;
          pasMinSigned[pasId] = pasId in pasMinSigned ? Math.min(pasMinSigned[pasId], val) : val;
          pasMaxSigned[pasId] = pasId in pasMaxSigned ? Math.max(pasMaxSigned[pasId], val) : val;
        }
      }
    }

    for (const [mosId, s] of Object.entries(mosSums)) {
      const mn = mosMinSigned[mosId] ?? 0;
      const mx = mosMaxSigned[mosId] ?? 0;
      const samePolarityBiased = (mn > 0.25 && mx > 0.25) || (mn < -0.25 && mx < -0.25);
      meanMosfetSignedUa[mosId] = samePolarityBiased ? s / steadyCount : 0;
    }
    for (const [pasId, s] of Object.entries(pasSums)) {
      const mn = pasMinSigned[pasId] ?? 0;
      const mx = pasMaxSigned[pasId] ?? 0;
      const samePolarityBiased = (mn > 0.25 && mx > 0.25) || (mn < -0.25 && mx < -0.25);
      meanPassiveUa[pasId] = samePolarityBiased ? s / steadyCount : 0;
    }
  }

  // Compute exact peak small-signal excursion |I(t) - I_Q| so AC oscillation speed scales naturally!
  for (let i = startIdx; i < pts.length; i++) {
    const p = pts[i];
    if (p.mosfetCurrentsUa) {
      for (const [mosId, idMag] of Object.entries(p.mosfetCurrentsUa)) {
        const signed = signedMosAt(p, mosId, idMag);
        const delta = Math.abs(signed - (meanMosfetSignedUa[mosId] ?? 0));
        if (delta > peakAcCurrentUa) peakAcCurrentUa = delta;
      }
    }
    if (p.passiveCurrentsUa) {
      for (const [pasId, val] of Object.entries(p.passiveCurrentsUa)) {
        const delta = Math.abs(val - (meanPassiveUa[pasId] ?? 0));
        if (delta > peakAcCurrentUa) peakAcCurrentUa = delta;
      }
    }
  }

  // DC-biased analog circuit: continuous nonzero bias floor + real AC modulation!
  const hasDcBiasAcSignal =
    avgIddSteady > 2 && minIddSteady > 0.5 && peakAcCurrentUa > 0.12;

  return {
    durationNs,
    tStartNs,
    peakIddUa,
    peakPowerUw,
    netSwings,
    spikeFracs,
    iddSparkline,
    isSmallSignalAnalog,
    meanMosfetSignedUa,
    meanPassiveUa,
    peakAcCurrentUa,
    hasDcBiasAcSignal,
  };
}

/**
 * Samples a glass-smooth interpolated SPICE transient frame at normalized fraction `frac` in [0, 1],
 * computing live voltages, slew rates (dV/dt), and every MOSFET's instantaneous I_D(t) & power P_D(t).
 */
export function sampleSpiceReplayFrame(
  tran: TranSimResult,
  mosfets: ExtractedMosfet[],
  tech: TechFile,
  vdd: number,
  frac: number,
  summary?: SpiceReplaySummary
): SpiceReplayFrame | null {
  const pts = tran.points;
  if (!pts || pts.length === 0) return null;

  const f = clamp01(frac);
  const sum = summary ?? buildSpiceReplaySummary(tran, vdd);
  const targetTimeNs = sum.tStartNs + f * sum.durationNs;

  // Binary search bracket [lo, hi] around targetTimeNs for O(log N) 60-FPS performance
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].timeNs <= targetTimeNs) lo = mid;
    else hi = mid;
  }
  const p0 = pts[lo];
  const p1 = pts[hi];
  const dtSeg = Math.max(1e-9, p1.timeNs - p0.timeNs);
  const alpha = hi === lo ? 0 : clamp01((targetTimeNs - p0.timeNs) / dtSeg);

  // Wider finite-difference window for smooth dV/dt slew highlight without numerical jitter
  const prevIdx = Math.max(0, lo - 1);
  const nextIdx = Math.min(pts.length - 1, hi + 1);
  const dtGrad = Math.max(1e-6, pts[nextIdx].timeNs - pts[prevIdx].timeNs);

  const nodeVoltages: Record<string, number> = {};
  const nodeDvDt: Record<string, number> = {};

  for (const name of Object.keys(p0.nodeVoltages)) {
    const v0 = p0.nodeVoltages[name];
    const v1 = p1.nodeVoltages[name] ?? v0;
    nodeVoltages[name] = lerp(v0, v1, alpha);

    const vp = pts[prevIdx].nodeVoltages[name] ?? v0;
    const vn = pts[nextIdx].nodeVoltages[name] ?? v1;
    nodeDvDt[name] = (vn - vp) / dtGrad; // Volts / ns
  }

  // Ensure standard supply rails always resolve cleanly
  if (!('VDD' in nodeVoltages)) nodeVoltages.VDD = vdd;
  if (!('GND' in nodeVoltages)) nodeVoltages.GND = 0;

  const iddUa = Math.max(0, lerp(p0.iddUa, p1.iddUa, alpha));
  const powerUw = Math.max(0, lerp(p0.powerUw, p1.powerUw, alpha));

  // Interpolate exact SPICE passive branch currents (@r[i], @c[i]) if exported by ngspice-46
  let passiveCurrentsUa: Record<string, number> | undefined;
  if (p0.passiveCurrentsUa) {
    passiveCurrentsUa = {};
    for (const [pid, i0] of Object.entries(p0.passiveCurrentsUa)) {
      const i1 = p1.passiveCurrentsUa?.[pid] ?? i0;
      passiveCurrentsUa[pid] = lerp(i0, i1, alpha);
    }
  }

  const hasExactMosMap = Boolean(p0.mosfetCurrentsUa && Object.keys(p0.mosfetCurrentsUa).length > 0);
  let exactMatchedCount = 0;

  // Compute real-time MOSFET operating region, channel current I_D(t) & switching power P_D(t)
  // Uses 100% EXACT ngspice-46 BSIM4.8.2 @m[id](t) whenever available, with Level-1 fallback for Fast TS mode!
  const nMod = getCachedModelCard(tech.models.nmos, false);
  const pMod = getCachedModelCard(tech.models.pmos, true);
  const vthN = Math.max(0.15, Math.abs(nMod.vto));
  const vthP = Math.max(0.15, Math.abs(pMod.vto));
  const kpN = Math.max(20e-6, nMod.kp); // A/V^2
  const kpP = Math.max(10e-6, pMod.kp); // A/V^2
  const lambdaModN = Math.max(0.02, nMod.lambda);
  const lambdaModP = Math.max(0.02, pMod.lambda);
  const vtSub = 0.036; // subthreshold slope factor ~n*Vt

  const mosfetStates: Record<string, ReplayMosfetState> = {};
  let activeMosCount = 0;
  let hottestMosId: string | null = null;
  let hottestPowerUw = 0;

  // Normalization reference scales nicely with circuit peak current/power
  const refIdUa = Math.max(25, sum.peakIddUa * 0.85);
  const refPowUw = Math.max(15, sum.peakPowerUw * 0.7);

  for (const m of mosfets) {
    const vg = lookupReplayVoltage(nodeVoltages, m.gateNet, vdd) ?? 0;
    const vdRaw = lookupReplayVoltage(nodeVoltages, m.drainNet, vdd) ?? 0;
    const vsRaw = lookupReplayVoltage(nodeVoltages, m.sourceNet, vdd) ?? 0;
    const wOverL = Math.max(0.25, m.wUm / Math.max(0.01, m.lUm));

    const exactI0 = hasExactMosMap ? p0.mosfetCurrentsUa?.[m.id] : undefined;
    const exactIdUa =
      exactI0 !== undefined
        ? Math.max(0, lerp(exactI0, p1.mosfetCurrentsUa?.[m.id] ?? exactI0, alpha))
        : undefined;

    let vgs = 0;
    let vds = 0;
    let vov = 0;
    let idUa = 0;
    let region: ReplayMosfetRegion = 'OFF';
    let currentSign: -1 | 0 | 1 = 0;

    if (m.type === 'nmos') {
      // Lower terminal acts as physical Source for NMOS
      const reversed = vdRaw < vsRaw;
      const vsEff = reversed ? vdRaw : vsRaw;
      const vdEff = reversed ? vsRaw : vdRaw;
      vgs = vg - vsEff;
      vds = Math.max(0, vdEff - vsEff);
      vov = vgs - vthN;

      if (exactIdUa !== undefined) {
        exactMatchedCount++;
        idUa = exactIdUa;
        // Exact conventional current flows from higher potential S/D terminal to lower potential S/D terminal
        if (idUa >= 0.02 && Math.abs(vdRaw - vsRaw) > 1e-4) {
          currentSign = vdRaw > vsRaw ? 1 : -1;
        }
        if (idUa < 0.02 && vov <= 0.015) region = 'OFF';
        else if (vov <= 0.015) region = idUa >= 0.05 ? 'SUBTH' : 'OFF';
        else region = vds < vov ? 'LIN' : 'SAT';
      } else {
        const beta = kpN * wOverL;
        let idA = 0;
        if (vov > 0.015) {
          if (vds < vov) {
            region = 'LIN';
            idA = beta * (vov * vds - 0.5 * vds * vds) * (1 + lambdaModN * vds);
          } else {
            region = 'SAT';
            idA = 0.5 * beta * vov * vov * (1 + lambdaModN * vds);
          }
          idA = idA / (1 + 0.45 * vov);
          if (vds > 0.004) currentSign = reversed ? -1 : 1;
        } else if (vov > -0.14 && vds > 0.01) {
          region = 'SUBTH';
          const iSub0 = beta * vtSub * vtSub * 0.5;
          idA = iSub0 * Math.exp(vov / vtSub) * (1 - Math.exp(-vds / 0.026));
          currentSign = reversed ? -1 : 1;
        } else {
          region = 'OFF';
          idA = 0;
        }
        idUa = Math.max(0, idA * 1e6);
      }
    } else {
      // Higher terminal acts as physical Source for PMOS
      const reversed = vdRaw > vsRaw;
      const vsEff = reversed ? vdRaw : vsRaw;
      const vdEff = reversed ? vsRaw : vdRaw;
      const vsg = vsEff - vg;
      const vsd = Math.max(0, vsEff - vdEff);
      vgs = -vsg;
      vds = -vsd;
      vov = vsg - vthP;

      if (exactIdUa !== undefined) {
        exactMatchedCount++;
        idUa = exactIdUa;
        if (idUa >= 0.02 && Math.abs(vdRaw - vsRaw) > 1e-4) {
          currentSign = vdRaw > vsRaw ? 1 : -1;
        }
        if (idUa < 0.02 && vov <= 0.015) region = 'OFF';
        else if (vov <= 0.015) region = idUa >= 0.05 ? 'SUBTH' : 'OFF';
        else region = vsd < vov ? 'LIN' : 'SAT';
      } else {
        const beta = kpP * wOverL;
        let idA = 0;
        if (vov > 0.015) {
          if (vsd < vov) {
            region = 'LIN';
            idA = beta * (vov * vsd - 0.5 * vsd * vsd) * (1 + lambdaModP * vsd);
          } else {
            region = 'SAT';
            idA = 0.5 * beta * vov * vov * (1 + lambdaModP * vsd);
          }
          idA = idA / (1 + 0.45 * vov);
          if (vsd > 0.004) currentSign = reversed ? 1 : -1;
        } else if (vov > -0.14 && vsd > 0.01) {
          region = 'SUBTH';
          const iSub0 = beta * vtSub * vtSub * 0.5;
          idA = iSub0 * Math.exp(vov / vtSub) * (1 - Math.exp(-vsd / 0.026));
          currentSign = reversed ? 1 : -1;
        } else {
          region = 'OFF';
          idA = 0;
        }
        idUa = Math.max(0, idA * 1e6);
      }
    }

    const powerMosUw = idUa * Math.abs(vds);
    const conductionIntensity =
      region === 'OFF'
        ? 0
        : region === 'SUBTH'
        ? Math.min(0.28, Math.sqrt(idUa / refIdUa) * 0.45)
        : clamp01(0.22 + 0.78 * Math.pow(clamp01(idUa / refIdUa), 0.52));
    const powerIntensity =
      powerMosUw < 0.2 ? 0 : clamp01(Math.pow(clamp01(powerMosUw / refPowUw), 0.55));

    if (region === 'LIN' || region === 'SAT') {
      activeMosCount++;
    }
    if (powerMosUw > hottestPowerUw && powerMosUw > 0.5) {
      hottestPowerUw = powerMosUw;
      hottestMosId = m.id;
    }

    mosfetStates[m.id] = {
      id: m.id,
      type: m.type,
      vg,
      vd: vdRaw,
      vs: vsRaw,
      vgs,
      vds,
      vov,
      region,
      idUa,
      powerUw: powerMosUw,
      conductionIntensity,
      powerIntensity,
      currentSign,
    };
  }

  return {
    frac: f,
    timeNs: targetTimeNs,
    timePs: targetTimeNs * 1000,
    durationNs: sum.durationNs,
    tStartNs: sum.tStartNs,
    vdd,
    nodeVoltages,
    nodeDvDt,
    iddUa,
    powerUw,
    peakIddUa: sum.peakIddUa,
    peakPowerUw: sum.peakPowerUw,
    mosfetStates,
    ...(passiveCurrentsUa ? { passiveCurrentsUa } : {}),
    isExactSpiceCurrent: exactMatchedCount > 0 || Boolean(tran.hasExactBranchCurrents),
    activeMosCount,
    hottestMosId,
  };
}

/**
 * Continuous scientific voltage colormap for silicon wires & gates:
 *   0.00 * VDD -> Deep Electric Sapphire (#0284c7 / #38bdf8)
 *   0.35 * VDD -> Indigo Pulse (#6366f1)
 *   0.50 * VDD -> Vivid Magenta Transition (#d946ef)
 *   0.78 * VDD -> Warm Sunset Coral (#f97316)
 *   1.00 * VDD -> Radiant Amber-Gold (#fbbf24 / #fde047)
 * Optional `swingStats` + `boostAnalogContrast` maps small-signal AC swings across full colormap!
 */
export function voltageToSiliconColor(
  v: number,
  vdd: number,
  options?: {
    isPoly?: boolean;
    isLightPaper?: boolean;
    boostAnalogContrast?: boolean;
    swingStats?: NetSwingStats;
    slewBoost?: number; // 0..1 extra luminosity while switching edge passes
  }
): VoltageSiliconPalette {
  const safeVdd = Math.max(0.2, vdd);
  const isOvershoot = v > safeVdd + Math.max(0.035, safeVdd * 0.025);
  const isUndershoot = v < -Math.max(0.035, safeVdd * 0.025);

  let u = v / safeVdd;
  if (
    options?.boostAnalogContrast &&
    options.swingStats &&
    options.swingStats.spanV > 0.002 &&
    options.swingStats.spanV < safeVdd * 0.55
  ) {
    // Expand small-signal analog wave cleanly around its DC midpoint to [0.08..0.92]
    const normAc = (v - options.swingStats.minV) / Math.max(1e-6, options.swingStats.spanV);
    u = 0.08 + clamp01(normAc) * 0.84;
  }

  const uc = clamp01(u);

  // 5-stop vivid scientific gradient [r, g, b]
  const stops: Array<{ t: number; rgb: [number, number, number] }> = options?.isPoly
    ? [
        { t: 0.0, rgb: [56, 130, 246] },   // Cool Royal Blue Poly LOW
        { t: 0.35, rgb: [129, 108, 248] }, // Indigo-Violet
        { t: 0.52, rgb: [232, 72, 224] },  // Electric Magenta Transition
        { t: 0.78, rgb: [251, 113, 72] },  // Hot Coral Poly
        { t: 1.0, rgb: [251, 176, 48] },   // Radiant Amber-Orange Poly HIGH
      ]
    : [
        { t: 0.0, rgb: [14, 165, 233] },   // Electric Sky-Sapphire LOW
        { t: 0.35, rgb: [99, 102, 241] },  // Indigo
        { t: 0.50, rgb: [217, 70, 239] },  // Vivid Magenta Midpoint (V_M)
        { t: 0.78, rgb: [249, 115, 22] },  // Warm Orange
        { t: 1.0, rgb: [250, 204, 21] },   // Radiant Gold HIGH
      ];

  let r = stops[0].rgb[0];
  let g = stops[0].rgb[1];
  let b = stops[0].rgb[2];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const c = stops[i + 1];
    if (uc >= a.t && uc <= c.t) {
      const k = (uc - a.t) / Math.max(1e-6, c.t - a.t);
      r = lerp(a.rgb[0], c.rgb[0], k);
      g = lerp(a.rgb[1], c.rgb[1], k);
      b = lerp(a.rgb[2], c.rgb[2], k);
      break;
    }
  }

  // Miller overshoot/undershoot visual pop
  if (isOvershoot) {
    r = lerp(r, 255, 0.55);
    g = lerp(g, 250, 0.55);
    b = lerp(b, 175, 0.55);
  } else if (isUndershoot) {
    r = lerp(r, 125, 0.45);
    g = lerp(g, 235, 0.45);
    b = lerp(b, 255, 0.45);
  }

  // Keep wire fills completely steady and monotonically tied to V(t) (zero strobing/flashing!).
  const R = Math.round(r);
  const G = Math.round(g);
  const B = Math.round(b);
  const isLight = Boolean(options?.isLightPaper);
  const fillAlpha = isLight ? 0.34 : 0.38;

  // Slightly darken stroke on paper-light background for razor readability
  const sR = isLight ? Math.round(R * 0.78) : R;
  const sG = isLight ? Math.round(G * 0.78) : G;
  const sB = isLight ? Math.round(B * 0.78) : B;

  return {
    fill: `rgba(${R}, ${G}, ${B}, ${fillAlpha.toFixed(3)})`,
    stroke: `rgb(${sR}, ${sG}, ${sB})`,
    glow: `rgba(${R}, ${G}, ${B}, 0.65)`,
    text: isLight ? `rgb(${Math.round(R * 0.58)}, ${Math.round(G * 0.58)}, ${Math.round(B * 0.58)})` : `rgb(${Math.min(255, R + 35)}, ${Math.min(255, G + 35)}, ${Math.min(255, B + 35)})`,
    badgeBg: isLight ? 'rgba(255, 252, 245, 0.94)' : 'rgba(6, 11, 22, 0.90)',
    u,
    isOvershoot,
    isUndershoot,
  };
}

/** Formats time cleanly in ps (< 1 ns) or ns (>= 1 ns) */
export function formatReplayTime(timeNs: number): string {
  if (!Number.isFinite(timeNs)) return '0 ps';
  const absNs = Math.abs(timeNs);
  if (absNs < 1.0) return `${(timeNs * 1000).toFixed(1)} ps`;
  if (absNs < 100) return `${timeNs.toFixed(3)} ns`;
  if (absNs < 1000) return `${timeNs.toFixed(1)} ns`;
  return `${(timeNs / 1000).toFixed(3)} µs`;
}
