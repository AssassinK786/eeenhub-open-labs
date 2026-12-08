/**
 * EEENHUB VLSI Studio — Professional 2-Port S-Parameter, Z-Parameter & Adjoint-MNA .NOISE Engine
 *
 * Implements genuine small-signal frequency-domain Modified Nodal Analysis (MNA) linearized
 * around the exact nonlinear DC operating point (.OP):
 *
 *   1. Exact 2-Port S-Parameters (S11, S21, S12, S22) solved directly with Z0 port terminations
 *      (zero catastrophic cancellation even for open-circuit capacitive MOSFET gates!)
 *   2. Exact 2-Port Open-Circuit Impedance Matrix Z(jw) (Z11, Z21, Z12, Z22)
 *   3. Exact RF Stability & Gain Metrics: Rollett K, |Delta|, Edwards-Sinsky mu, MSG/MAG,
 *      short-circuit current gain |H21| (f_T), Mason unilateral gain (f_max), & Touchstone .s2p export
 *   4. Exact Adjoint-MNA SPICE .NOISE Analysis solving Y(jw)^T * z_out = e_out for:
 *      - MOSFET Channel Thermal Noise: S_i,th = 4 k_B T (gamma * g_m + g_ds)
 *      - MOSFET 1/f Flicker Noise:     S_i,1/f = K_F * g_m^2 / (C_ox * W * L * f)
 *      - Polysilicon Gate Resistance:  S_i,Rg = 4 k_B T / R_g
 *      - Resistors & Extracted Wires:  S_i,R  = 4 k_B T / R
 *      - IEEE Noise Figure NF(f), Output/Input-Referred PSD (nV/rtHz), Integrated RMS Noise (uVrms),
 *        1/f Flicker Corner f_c, and Ranked Per-Device % Noise Breakdown
 */

import { ExtractedMosfet, ExtractedNet, TechFile } from '../types/vlsi';
import {
  AnalogMnaOptions,
  FreqSweepRangeOptions,
  classifyCircuitNets,
  estimateNetWireResistanceOhm,
  evaluateMosfetDevice,
  parseModelCard,
  runSpiceDcSweep,
  solveAnalogDcOp,
  solveComplexLinearSystem,
} from './spiceSimulator';

export const K_BOLTZMANN = 1.380649e-23; // J/K
export const T0_IEEE_KELVIN = 290.0; // Standard IEEE Noise Figure reference temperature (K)

// Realistic 180nm/130nm CMOS foundry flicker noise coefficients (V^2 * F, Razavi Table 7.1)
// Surface-channel NMOS exhibits ~5x higher oxide-trap 1/f noise than PMOS -> f_c ~ 0.5-3 MHz
export const KF_NMOS_DEFAULT = 1.5e-25;
export const KF_PMOS_DEFAULT = 3.0e-26;

export interface ComplexVal {
  re: number;
  im: number;
}

export interface RfComplexEntry {
  re: number;
  im: number;
  mag: number;
  magDb: number;
  phaseDeg: number;
}

export interface RfNetworkPoint {
  freqHz: number;
  freqMHz: number;
  // Exact 2-port S-parameters (referenced to Z0)
  s11: RfComplexEntry;
  s21: RfComplexEntry;
  s12: RfComplexEntry;
  s22: RfComplexEntry;
  // Exact 2-port Open-Circuit Z-parameters (Ohms)
  z11: RfComplexEntry;
  z21: RfComplexEntry;
  z12: RfComplexEntry;
  z22: RfComplexEntry;
  // Derived RF stability & gain figures
  deltaMag: number;
  rollettK: number;
  muStability: number;
  msgMagDb: number;
  isMag: boolean; // true = MAG (K >= 1), false = MSG (K < 1)
  h21Db: number; // Short-circuit current gain |H21| in dB
}

export interface RfNetworkMetrics {
  z0Ohm: number;
  biasVinV: number;
  rWireP1Ohm: number;
  rWireP2Ohm: number;
  s21LowFreqDb: number;
  s21PeakDb: number;
  s21PeakFreqMHz: number;
  s11MinDb: number;
  s11MinFreqMHz: number;
  s22LowFreqDb: number;
  s12MaxDb: number;
  minRollettK: number;
  minMu: number;
  maxDeltaMag: number;
  unconditionallyStable: boolean;
  ftGHz: number | null;
  fmaxGHz: number | null;
  // Reference frequency Z-parameter snapshot (nearest to 100 MHz)
  refFreqMHz: number;
  z11Ref: RfComplexEntry;
  z22Ref: RfComplexEntry;
  z21Ref: RfComplexEntry;
  z12Ref: RfComplexEntry;
}

export interface RfNetworkResult {
  port1: string;
  port2: string;
  z0Ohm: number;
  includeLoadCap: boolean;
  loadCapFf: number;
  /** Post-Layout PEX 2-port sweep */
  points: RfNetworkPoint[];
  /** Pre-Layout intrinsic 2-port sweep (no layout interconnect R/C PEX) */
  prePoints: RfNetworkPoint[];
  metrics: RfNetworkMetrics;
  preMetrics: RfNetworkMetrics;
}

export interface NoisePoint {
  freqHz: number;
  gainMag: number;
  gainDb: number;
  /** Total output noise spectral density sqrt(Sv,out,total) [nV/rtHz] */
  vOutTotalNvRtHz: number;
  /** Circuit-only output noise (excluding Rs) [nV/rtHz] */
  vOutCircuitNvRtHz: number;
  /** Thermal-only output noise [nV/rtHz] */
  vOutThermalNvRtHz: number;
  /** 1/f flicker-only output noise [nV/rtHz] */
  vOutFlickerNvRtHz: number;
  /** Total input-referred noise sqrt(Sv,out,total)/|H| [nV/rtHz] */
  vInTotalNvRtHz: number;
  /** Circuit-only input-referred noise sqrt(Sv,out,ckt)/|H| [nV/rtHz] */
  vInCircuitNvRtHz: number;
  /** Source resistor Rs thermal floor sqrt(4 k_B T R_s) [nV/rtHz] */
  vInRsFloorNvRtHz: number;
  /** IEEE Noise Figure NF(f) = 10 log10(1 + Sv,ckt / Sv,Rs,290K) [dB] */
  noiseFigureDb: number;
  /** Raw V^2/Hz values for exact analytical integration */
  svOutTotalV2Hz: number;
  svOutCircuitV2Hz: number;
  svOutThermalCktV2Hz: number;
  svOutFlickerCktV2Hz: number;
}

export interface DeviceNoiseContribution {
  id: string;
  label: string;
  kind: 'nmos' | 'pmos' | 'source_res' | 'passive_res' | 'wire_res';
  /** Percentage of total integrated output noise power (0..100%) */
  totalPct: number;
  /** Percentage of total integrated output noise power from thermal noise */
  thermalPct: number;
  /** Percentage of total integrated output noise power from 1/f flicker noise */
  flickerPct: number;
  /** Integrated output RMS noise from this source [uV_rms] */
  integratedOutUvRms: number;
  /** Spot output noise at spot frequency [nV/rtHz] */
  spotOutNvRtHz: number;
  /** Spot input-referred noise at spot frequency [nV/rtHz] */
  spotInNvRtHz: number;
  /** Physical parameters for inspection */
  detail: string;
}

export interface NoiseAnalysisMetrics {
  biasVinV: number;
  tempC: number;
  sourceResOhm: number;
  midbandGainDb: number;
  noiseBandwidthHz: number;
  integratedOutNoiseUvRms: number;
  integratedInNoiseUvRms: number;
  spotFreqHz: number;
  spotOutNoiseNvRtHz: number;
  spotInNoiseNvRtHz: number;
  spotInCircuitNvRtHz: number;
  spotNfDb: number;
  minNfDb: number;
  minNfFreqHz: number;
  flickerCornerHz: number | null;
  rsThermalFloorNvRtHz: number;
  preIntegratedOutNoiseUvRms: number;
}

export interface NoiseAnalysisResult {
  port1: string;
  port2: string;
  points: NoisePoint[];
  prePoints: NoisePoint[];
  metrics: NoiseAnalysisMetrics;
  deviceContributions: DeviceNoiseContribution[];
}

// ============================================================================
// COMPLEX MATH HELPERS
// ============================================================================

function cAdd(a: ComplexVal, b: ComplexVal): ComplexVal {
  return { re: a.re + b.re, im: a.im + b.im };
}

function cSub(a: ComplexVal, b: ComplexVal): ComplexVal {
  return { re: a.re - b.re, im: a.im - b.im };
}

function cMul(a: ComplexVal, b: ComplexVal): ComplexVal {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}

function cDiv(a: ComplexVal, b: ComplexVal): ComplexVal {
  const den = b.re * b.re + b.im * b.im;
  if (den < 1e-36) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / den,
    im: (a.im * b.re - a.re * b.im) / den,
  };
}

function cConj(a: ComplexVal): ComplexVal {
  return { re: a.re, im: -a.im };
}

function cAbs(a: ComplexVal): number {
  return Math.hypot(a.re, a.im);
}

function toRfEntry(c: ComplexVal, floorMag = 1e-8): RfComplexEntry {
  const mag = Math.hypot(c.re, c.im);
  const magDb = 20 * Math.log10(Math.max(floorMag, mag));
  const phaseDeg = (Math.atan2(c.im, c.re) * 180) / Math.PI;
  return {
    re: c.re,
    im: c.im,
    mag,
    magDb: Number(magDb.toFixed(2)),
    phaseDeg: Number(phaseDeg.toFixed(1)),
  };
}

// ============================================================================
// SHARED SMALL-SIGNAL LINEARIZED MNA BUILDER
// ============================================================================

interface LinearizedMos {
  id: string;
  type: 'nmos' | 'pmos';
  wUm: number;
  lUm: number;
  gateExt: string;
  gateInt: string;
  drain: string;
  source: string;
  gm: number;
  gds: number;
  cgs: number;
  cgd: number;
  cdb: number;
  csb: number;
  cox: number; // F/m^2
  rgOhm: number;
  gammaSat: number; // Excess channel thermal noise factor (2/3 long-channel, up to 1.15 short-channel)
  kf: number; // Flicker noise parameter (V^2 * F)
  region: string;
  idUa: number;
}

interface LinearizedNetwork {
  port1: string;
  port2: string;
  biasVin: number;
  acGroundSet: Set<string>;
  mosDevices: LinearizedMos[];
  netObjMap: Map<string, ExtractedNet>;
  rWireP1Ohm: number;
  rWireP2Ohm: number;
  passives: NonNullable<AnalogMnaOptions['passives']>;
  externalVddLoads: NonNullable<AnalogMnaOptions['externalVddLoads']>;
  feedbackPair: AnalogMnaOptions['feedbackPair'];
}

function buildLinearizedNetwork(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  port1Input: string,
  port2Output: string,
  otherInputStates: Record<string, boolean>,
  vdd: number,
  loadCapFf: number,
  customFixedBias?: Record<string, number>,
  mnaOpts?: AnalogMnaOptions,
  includePolyGateR = true
): LinearizedNetwork {
  const { inputNets, outputNets } = classifyCircuitNets(mosfets, nets);
  const port1 =
    (port1Input && nets.some((n) => n.name === port1Input) ? port1Input : undefined) ||
    inputNets[0] ||
    nets.find((n) => !n.isGround && !n.isSupply)?.name ||
    'IN';
  const port2 =
    (port2Output && nets.some((n) => n.name === port2Output) ? port2Output : undefined) ||
    outputNets.find((n) => n !== port1) ||
    nets.find((n) => !n.isGround && !n.isSupply && n.name !== port1)?.name ||
    port1;

  const passives = mnaOpts?.passives ?? [];
  const externalVddLoads = mnaOpts?.externalVddLoads ?? [];
  const feedbackPair = mnaOpts?.feedbackPair ?? null;

  // Locate optimal DC bias point (same logic as runSpiceAcBodeAnalysis)
  let biasVin =
    customFixedBias && port1 in customFixedBias ? customFixedBias[port1] : vdd * 0.5;

  if (mosfets.length > 0 && !(customFixedBias && port1 in customFixedBias)) {
    const dcQuick = runSpiceDcSweep(
      mosfets,
      nets,
      tech,
      port1,
      otherInputStates,
      vdd,
      48,
      customFixedBias,
      port2,
      mnaOpts
    );
    biasVin = dcQuick.metrics.vm || vdd * 0.5;
  }

  const fixedBias: Record<string, number> = {};
  for (const inName of inputNets) {
    if (inName === port1) {
      fixedBias[inName] = biasVin;
    } else if (customFixedBias && inName in customFixedBias) {
      fixedBias[inName] = customFixedBias[inName];
    } else {
      fixedBias[inName] = otherInputStates[inName] ? vdd : 0;
    }
  }
  if (customFixedBias) {
    for (const [k, v] of Object.entries(customFixedBias)) {
      if (k !== port1) fixedBias[k] = v;
    }
  }
  fixedBias[port1] = biasVin;

  const op =
    mosfets.length > 0
      ? solveAnalogDcOp(mosfets, nets, tech, fixedBias, vdd, loadCapFf, undefined, mnaOpts)
      : { nodeVoltages: {} as Record<string, number> };

  const nModel = parseModelCard(tech.models.nmos, false);
  const pModel = parseModelCard(tech.models.pmos, true);
  const epsOx = 3.9 * 8.8541878e-12;
  const polyRsh = tech.layers.poly?.sheetResOhmPerSq ?? 8.0;

  // AC-grounded nodes: VDD, GND, and fixed DC bias pins (EXCEPT port1, port2, and feedback pin)
  const acGroundSet = new Set<string>(['0', 'GND', 'VSS', 'VDD']);
  for (const n of nets) {
    if (n.isGround || n.name === '0' || n.isSupply || n.name.toUpperCase() === 'VDD') {
      acGroundSet.add(n.name);
    }
  }
  for (const inName of Object.keys(fixedBias)) {
    if (
      inName !== port1 &&
      inName !== port2 &&
      !(feedbackPair && inName === feedbackPair.fbInNode)
    ) {
      acGroundSet.add(inName);
    }
  }

  const mosDevices: LinearizedMos[] = mosfets.map((m, idx) => {
    const ev = evaluateMosfetDevice(m, op.nodeVoltages, nModel, pModel, vdd);
    const mdl = m.type === 'nmos' ? nModel : pModel;
    const cox = epsOx / Math.max(1e-9, mdl.tox);
    const wM = m.wUm * 1e-6;
    const lM = m.lUm * 1e-6;
    const cOxTotal = cox * wM * lM;
    const cOvGso = mdl.cgso * wM;
    const cOvGdo = mdl.cgdo * wM;
    const cgs = (ev.region === 'SATURATION' ? (2 / 3) * cOxTotal : 0.5 * cOxTotal) + cOvGso;
    const cgd = (ev.region === 'LINEAR' ? 0.5 * cOxTotal : 0.05 * cOxTotal) + cOvGdo;
    const cdb = mdl.cj * (m.adUm2 * 1e-12) + mdl.cjsw * (m.pdUm * 1e-6);
    const csb = mdl.cj * (m.asUm2 * 1e-12) + mdl.cjsw * (m.psUm * 1e-6);

    // Distributed polysilicon gate finger resistance: Rg = (1/3) * R_sq,poly * (W / L)
    const rgOhm = includePolyGateR
      ? Math.max(1.0, Math.min(250.0, (polyRsh / 3.0) * (m.wUm / Math.max(0.05, m.lUm))))
      : 0;

    // Short-channel excess thermal noise factor gamma (2/3 for L >= 0.5um, smoothly rises to ~1.15 for 180nm)
    const lClamped = Math.max(0.18, Math.min(0.6, m.lUm));
    const shortChFrac = (0.6 - lClamped) / (0.6 - 0.18);
    const gammaSat = 2 / 3 + shortChFrac * (1.15 - 2 / 3);

    return {
      id: m.id,
      type: m.type,
      wUm: m.wUm,
      lUm: m.lUm,
      gateExt: m.gateNet,
      gateInt: includePolyGateR ? `__gint_${idx}_${m.id}` : m.gateNet,
      drain: ev.drainNode,
      source: ev.sourceNode,
      gm: ev.gm,
      gds: ev.gds,
      cgs,
      cgd,
      cdb,
      csb,
      cox,
      rgOhm,
      gammaSat,
      kf: m.type === 'nmos' ? KF_NMOS_DEFAULT : KF_PMOS_DEFAULT,
      region: ev.region,
      idUa: ev.idAmps * 1e6,
    };
  });

  const netObjMap = new Map(nets.map((n) => [n.name, n]));
  const rWireP1Ohm = estimateNetWireResistanceOhm(netObjMap.get(port1), tech);
  const rWireP2Ohm = estimateNetWireResistanceOhm(netObjMap.get(port2), tech);

  return {
    port1,
    port2,
    biasVin,
    acGroundSet,
    mosDevices,
    netObjMap,
    rWireP1Ohm,
    rWireP2Ohm,
    passives,
    externalVddLoads,
    feedbackPair,
  };
}

interface AssembledMna {
  n: number;
  nodeIndex: Map<string, number>;
  p1Node: string;
  p2Node: string;
  p1Idx: number;
  p2Idx: number;
  aRe: Float64Array;
  aIm: Float64Array;
  rWireP1Used: number;
  rWireP2Used: number;
}

/**
 * Builds the full complex nodal admittance matrix Y(jw) including BOTH Port 1 and Port 2 as free nodes!
 * In Post-Layout PEX mode, inserts extracted interconnect shunt caps AND port series wire resistances.
 */
function assembleTwoPortYMatrix(
  net: LinearizedNetwork,
  freqHz: number,
  includeLayoutPex: boolean,
  loadCapFf: number,
  includeLoadCap: boolean,
  gmin = 1e-11
): AssembledMna {
  const freeSet = new Set<string>();
  const addIfFree = (name: string) => {
    if (name && !net.acGroundSet.has(name)) freeSet.add(name);
  };

  addIfFree(net.port1);
  addIfFree(net.port2);
  for (const name of net.netObjMap.keys()) addIfFree(name);
  for (const m of net.mosDevices) {
    addIfFree(m.gateExt);
    if (m.rgOhm > 0) freeSet.add(m.gateInt);
    addIfFree(m.drain);
    addIfFree(m.source);
  }
  for (const p of net.passives) {
    addIfFree(p.nodeA);
    addIfFree(p.nodeB);
  }
  for (const ld of net.externalVddLoads) addIfFree(ld.node);
  if (net.feedbackPair) {
    addIfFree(net.feedbackPair.outNode);
    addIfFree(net.feedbackPair.fbInNode);
  }

  const rWireP1Used = includeLayoutPex && net.rWireP1Ohm >= 0.05 ? net.rWireP1Ohm : 0;
  const rWireP2Used =
    includeLayoutPex && net.port2 !== net.port1 && net.rWireP2Ohm >= 0.05 ? net.rWireP2Ohm : 0;

  const p1Node = rWireP1Used > 0 ? '__PORT1_EXT' : net.port1;
  const p2Node = rWireP2Used > 0 ? '__PORT2_EXT' : net.port2;
  if (rWireP1Used > 0) freeSet.add(p1Node);
  if (rWireP2Used > 0) freeSet.add(p2Node);

  const freeNodes = Array.from(freeSet);
  const n = freeNodes.length;
  const nodeIndex = new Map<string, number>();
  freeNodes.forEach((name, idx) => nodeIndex.set(name, idx));

  const aRe = new Float64Array(n * n);
  const aIm = new Float64Array(n * n);
  const omega = 2 * Math.PI * freqHz;

  const stampY = (nodeA: string, nodeB: string, gRe: number, gIm: number) => {
    const iA = nodeIndex.get(nodeA);
    const iB = nodeIndex.get(nodeB);
    if (iA !== undefined) {
      aRe[iA * n + iA] += gRe;
      aIm[iA * n + iA] += gIm;
      if (iB !== undefined) {
        aRe[iA * n + iB] -= gRe;
        aIm[iA * n + iB] -= gIm;
      }
    }
    if (iB !== undefined) {
      aRe[iB * n + iB] += gRe;
      aIm[iB * n + iB] += gIm;
      if (iA !== undefined) {
        aRe[iB * n + iA] -= gRe;
        aIm[iB * n + iA] -= gIm;
      }
    }
  };

  const stampVccs = (
    outP: string,
    outN: string,
    ctrlP: string,
    ctrlN: string,
    gm: number
  ) => {
    const iOP = nodeIndex.get(outP);
    const iON = nodeIndex.get(outN);
    const iCP = nodeIndex.get(ctrlP);
    const iCN = nodeIndex.get(ctrlN);
    if (iOP !== undefined) {
      if (iCP !== undefined) aRe[iOP * n + iCP] += gm;
      if (iCN !== undefined) aRe[iOP * n + iCN] -= gm;
    }
    if (iON !== undefined) {
      if (iCP !== undefined) aRe[iON * n + iCP] -= gm;
      if (iCN !== undefined) aRe[iON * n + iCN] += gm;
    }
  };

  // Weak gmin to ensure strict nonsingularity at DC/low-f open-circuit Z extraction
  for (let i = 0; i < n; i++) {
    aRe[i * n + i] += gmin;
  }

  // Layout PEX shunt capacitances + optional Port 2 external load capacitance
  for (const [name, idx] of nodeIndex.entries()) {
    if (name.startsWith('__')) continue;
    let cShunt = 0;
    if (includeLayoutPex) {
      const nObj = net.netObjMap.get(name);
      if (nObj && nObj.totalCapFf > 0) cShunt += nObj.totalCapFf * 1e-15;
    }
    if (includeLoadCap && name === net.port2 && loadCapFf > 0) {
      cShunt += loadCapFf * 1e-15;
    }
    if (cShunt > 0) {
      aIm[idx * n + idx] += omega * cShunt;
    }
  }

  // Post-Layout interconnect series wire resistance at ports
  if (rWireP1Used > 0) {
    stampY(p1Node, net.port1, 1 / rWireP1Used, 0);
  }
  if (rWireP2Used > 0) {
    stampY(p2Node, net.port2, 1 / rWireP2Used, 0);
  }

  // Stamp linearized MOSFETs (with distributed poly gate resistance Rg)
  for (const d of net.mosDevices) {
    if (d.rgOhm > 0 && d.gateInt !== d.gateExt) {
      stampY(d.gateExt, d.gateInt, 1 / d.rgOhm, 0);
    }
    stampY(d.drain, d.source, d.gds, 0);
    stampVccs(d.drain, d.source, d.gateInt, d.source, d.gm);
    stampY(d.gateInt, d.drain, 0, omega * d.cgd);
    stampY(d.gateInt, d.source, 0, omega * d.cgs);
    const iD = nodeIndex.get(d.drain);
    if (iD !== undefined) aIm[iD * n + iD] += omega * d.cdb;
    const iS = nodeIndex.get(d.source);
    if (iS !== undefined) aIm[iS * n + iS] += omega * d.csb;
  }

  // Stamp floating analog passives (e.g. Miller RZ / CC, or user passive test networks)
  for (const p of net.passives) {
    if (p.kind === 'res' && p.value > 0) {
      stampY(p.nodeA, p.nodeB, 1 / p.value, 0);
    } else if (p.kind === 'cap' && p.value > 0) {
      stampY(p.nodeA, p.nodeB, 0, omega * p.value);
    }
  }

  // External VDD pull-up loads (connected to AC ground)
  for (const ld of net.externalVddLoads) {
    const iN = nodeIndex.get(ld.node);
    if (iN !== undefined && ld.resOhm > 0) {
      aRe[iN * n + iN] += 1 / ld.resOhm;
    }
  }

  // Unity-gain feedback link if enabled
  if (net.feedbackPair) {
    stampY(net.feedbackPair.outNode, net.feedbackPair.fbInNode, 1.0, 0);
  }

  return {
    n,
    nodeIndex,
    p1Node,
    p2Node,
    p1Idx: nodeIndex.get(p1Node) ?? -1,
    p2Idx: nodeIndex.get(p2Node) ?? -1,
    aRe,
    aIm,
    rWireP1Used,
    rWireP2Used,
  };
}

// ============================================================================
// 1. EXACT 2-PORT S-PARAMETER & Z-PARAMETER ENGINE
// ============================================================================

export function computeRfMetrics(
  points: RfNetworkPoint[],
  z0Ohm: number,
  biasVinV: number,
  rWireP1Ohm: number,
  rWireP2Ohm: number
): RfNetworkMetrics {
  const zeroEntry = toRfEntry({ re: 0, im: 0 });
  if (points.length === 0) {
    return {
      z0Ohm,
      biasVinV,
      rWireP1Ohm,
      rWireP2Ohm,
      s21LowFreqDb: -60,
      s21PeakDb: -60,
      s21PeakFreqMHz: 1,
      s11MinDb: 0,
      s11MinFreqMHz: 1,
      s22LowFreqDb: 0,
      s12MaxDb: -60,
      minRollettK: 1,
      minMu: 1,
      maxDeltaMag: 0,
      unconditionallyStable: true,
      ftGHz: null,
      fmaxGHz: null,
      refFreqMHz: 100,
      z11Ref: zeroEntry,
      z22Ref: zeroEntry,
      z21Ref: zeroEntry,
      z12Ref: zeroEntry,
    };
  }

  let s21PeakDb = -Infinity;
  let s21PeakFreqMHz = points[0].freqMHz;
  let s11MinDb = Infinity;
  let s11MinFreqMHz = points[0].freqMHz;
  let s12MaxDb = -Infinity;
  let minRollettK = Infinity;
  let minMu = Infinity;
  let maxDeltaMag = 0;

  for (const pt of points) {
    if (pt.s21.magDb > s21PeakDb) {
      s21PeakDb = pt.s21.magDb;
      s21PeakFreqMHz = pt.freqMHz;
    }
    if (pt.s11.magDb < s11MinDb) {
      s11MinDb = pt.s11.magDb;
      s11MinFreqMHz = pt.freqMHz;
    }
    if (pt.s12.magDb > s12MaxDb) s12MaxDb = pt.s12.magDb;
    if (Number.isFinite(pt.rollettK) && pt.rollettK < minRollettK) minRollettK = pt.rollettK;
    if (Number.isFinite(pt.muStability) && pt.muStability < minMu) minMu = pt.muStability;
    if (pt.deltaMag > maxDeltaMag) maxDeltaMag = pt.deltaMag;
  }

  if (!Number.isFinite(minRollettK)) minRollettK = 10;
  if (!Number.isFinite(minMu)) minMu = 10;

  // Log-interpolated 0 dB crossing helper (for f_T via H21 and f_max via MSG/MAG)
  const findZeroDbCrossingGHz = (getter: (p: RfNetworkPoint) => number): number | null => {
    for (let i = 1; i < points.length; i++) {
      const y0 = getter(points[i - 1]);
      const y1 = getter(points[i]);
      if (y0 >= 0 && y1 < 0) {
        const frac = y0 / Math.max(1e-6, y0 - y1);
        const logF =
          Math.log10(points[i - 1].freqHz) +
          frac * (Math.log10(points[i].freqHz) - Math.log10(points[i - 1].freqHz));
        return Number((Math.pow(10, logF) / 1e9).toFixed(3));
      }
    }
    return null;
  };

  const ftGHz = findZeroDbCrossingGHz((p) => p.h21Db);
  const fmaxGHz = findZeroDbCrossingGHz((p) => p.msgMagDb);

  // Pick snapshot nearest to 100 MHz
  let refPt = points[0];
  let bestDist = Infinity;
  for (const pt of points) {
    const dist = Math.abs(Math.log10(pt.freqMHz) - Math.log10(100));
    if (dist < bestDist) {
      bestDist = dist;
      refPt = pt;
    }
  }

  return {
    z0Ohm,
    biasVinV: Number(biasVinV.toFixed(3)),
    rWireP1Ohm: Number(rWireP1Ohm.toFixed(2)),
    rWireP2Ohm: Number(rWireP2Ohm.toFixed(2)),
    s21LowFreqDb: points[0].s21.magDb,
    s21PeakDb: Number(s21PeakDb.toFixed(2)),
    s21PeakFreqMHz: Number(s21PeakFreqMHz.toFixed(2)),
    s11MinDb: Number(s11MinDb.toFixed(2)),
    s11MinFreqMHz: Number(s11MinFreqMHz.toFixed(2)),
    s22LowFreqDb: points[0].s22.magDb,
    s12MaxDb: Number(s12MaxDb.toFixed(2)),
    minRollettK: Number(Math.min(99.99, minRollettK).toFixed(2)),
    minMu: Number(Math.min(99.99, minMu).toFixed(2)),
    maxDeltaMag: Number(maxDeltaMag.toFixed(3)),
    unconditionallyStable: minMu >= 1.0 || (minRollettK >= 1.0 && maxDeltaMag < 1.0),
    ftGHz,
    fmaxGHz,
    refFreqMHz: Number(refPt.freqMHz.toFixed(2)),
    z11Ref: refPt.z11,
    z22Ref: refPt.z22,
    z21Ref: refPt.z21,
    z12Ref: refPt.z12,
  };
}

/**
 * Converts exact 2-port complex S-parameters into a full RfNetworkPoint
 * (exact Z = Z0*(I+S)*(I-S)^-1, Rollett K, |Delta|, Edwards-Sinsky mu, MSG/MAG, H21).
 */
export function buildRfNetworkPointFromS(
  freqHz: number,
  s11C: ComplexVal,
  s21C: ComplexVal,
  s12C: ComplexVal,
  s22C: ComplexVal,
  z0Ohm: number
): RfNetworkPoint {
  const oneMinusS11: ComplexVal = { re: 1 - s11C.re, im: -s11C.im };
  const onePlusS11: ComplexVal = { re: 1 + s11C.re, im: s11C.im };
  const oneMinusS22: ComplexVal = { re: 1 - s22C.re, im: -s22C.im };
  const onePlusS22: ComplexVal = { re: 1 + s22C.re, im: s22C.im };
  const s12s21 = cMul(s12C, s21C);
  const det = cSub(cMul(oneMinusS11, oneMinusS22), s12s21);
  const detSafe: ComplexVal =
    cAbs(det) > 1e-18 ? det : { re: 1e-18, im: 0 };

  const scaleZ = (c: ComplexVal): ComplexVal => ({ re: c.re * z0Ohm, im: c.im * z0Ohm });
  const z11C = scaleZ(cDiv(cAdd(cMul(onePlusS11, oneMinusS22), s12s21), detSafe));
  const z22C = scaleZ(cDiv(cAdd(cMul(oneMinusS11, onePlusS22), s12s21), detSafe));
  const z21C = scaleZ(cDiv({ re: 2 * s21C.re, im: 2 * s21C.im }, detSafe));
  const z12C = scaleZ(cDiv({ re: 2 * s12C.re, im: 2 * s12C.im }, detSafe));

  const s11Mag = cAbs(s11C);
  const s22Mag = cAbs(s22C);
  const s21Mag = cAbs(s21C);
  const s12Mag = cAbs(s12C);

  const deltaC = cSub(cMul(s11C, s22C), s12s21);
  const deltaMag = cAbs(deltaC);
  const prod1221 = s12Mag * s21Mag;

  const kNum = 1 - s11Mag * s11Mag - s22Mag * s22Mag + deltaMag * deltaMag;
  const rollettK = prod1221 > 1e-12 ? kNum / (2 * prod1221) : 100.0;

  const muDen = cAbs(cSub(s22C, cMul(deltaC, cConj(s11C)))) + prod1221;
  const muStability = muDen > 1e-12 ? (1 - s11Mag * s11Mag) / muDen : 100.0;

  let msgMagDb = -60;
  let isMag = false;
  if (s12Mag > 1e-10 && s21Mag > 1e-10) {
    const ratio = s21Mag / s12Mag;
    if (rollettK >= 1.0) {
      isMag = true;
      const magFactor =
        ratio * Math.max(1e-12, rollettK - Math.sqrt(Math.max(0, rollettK * rollettK - 1)));
      msgMagDb = 10 * Math.log10(Math.max(1e-8, magFactor));
    } else {
      isMag = false;
      msgMagDb = 10 * Math.log10(Math.max(1e-8, ratio));
    }
  } else if (s21Mag > 1e-10) {
    isMag = true;
    const denom = Math.max(1e-4, (1 - s11Mag * s11Mag) * (1 - s22Mag * s22Mag));
    msgMagDb = 10 * Math.log10(Math.max(1e-8, (s21Mag * s21Mag) / denom));
  }

  const h21Den = cAdd(cMul(oneMinusS11, onePlusS22), s12s21);
  const h21C = cDiv({ re: -2 * s21C.re, im: -2 * s21C.im }, h21Den);
  const h21Db = 20 * Math.log10(Math.max(1e-6, cAbs(h21C)));

  return {
    freqHz,
    freqMHz: freqHz / 1e6,
    s11: toRfEntry(s11C),
    s21: toRfEntry(s21C),
    s12: toRfEntry(s12C),
    s22: toRfEntry(s22C),
    z11: toRfEntry(z11C, 1e-4),
    z21: toRfEntry(z21C, 1e-4),
    z12: toRfEntry(z12C, 1e-4),
    z22: toRfEntry(z22C, 1e-4),
    deltaMag: Number(deltaMag.toFixed(4)),
    rollettK: Number(Math.max(-50, Math.min(100, rollettK)).toFixed(3)),
    muStability: Number(Math.max(-50, Math.min(100, muStability)).toFixed(3)),
    msgMagDb: Number(Math.max(-60, Math.min(80, msgMagDb)).toFixed(2)),
    isMag,
    h21Db: Number(Math.max(-60, Math.min(80, h21Db)).toFixed(2)),
  };
}

/**
 * Runs a complete 2-Port S-Parameter & Z-Parameter Network Analysis across frequency
 * for both Post-Layout PEX and Pre-Layout Intrinsic circuits.
 */
export function runSpiceRfNetworkAnalysis(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  port1Input: string,
  port2Output: string,
  otherInputStates: Record<string, boolean>,
  vdd = 1.8,
  z0Ohm = 50,
  loadCapFf = 10,
  includeLoadCap = false,
  numPoints = 72,
  customFixedBias?: Record<string, number>,
  mnaOpts?: AnalogMnaOptions,
  freqRange?: FreqSweepRangeOptions
): RfNetworkResult {
  const net = buildLinearizedNetwork(
    mosfets,
    nets,
    tech,
    port1Input,
    port2Output,
    otherInputStates,
    vdd,
    loadCapFf,
    customFixedBias,
    mnaOpts,
    true
  );

  const safeZ0 = Math.max(1, z0Ohm);
  const g0 = 1 / safeZ0;

  const hasCompCap = net.passives.some((p) => p.kind === 'cap' && p.value >= 20e-15);
  const fStartHz = Math.max(10, freqRange?.fStartHz ?? (hasCompCap ? 1e5 : 1e6));
  const fStopHz = Math.max(fStartHz * 10, freqRange?.fStopHz ?? 1e11);
  const fMinExp = Math.log10(fStartHz);
  const fMaxExp = Math.log10(fStopHz);
  const effectivePts = freqRange?.ptsPerDec
    ? Math.max(16, Math.min(260, Math.round(Math.max(0.5, fMaxExp - fMinExp) * freqRange.ptsPerDec) + 1))
    : numPoints;

  const evalSweep = (includeLayoutPex: boolean): RfNetworkPoint[] => {
    const pts: RfNetworkPoint[] = [];

    for (let i = 0; i < effectivePts; i++) {
      const exp = fMinExp + ((fMaxExp - fMinExp) * i) / Math.max(1, effectivePts - 1);
      const freqHz = Math.pow(10, exp);
      const mna = assembleTwoPortYMatrix(
        net,
        freqHz,
        includeLayoutPex,
        loadCapFf,
        includeLoadCap,
        1e-11
      );

      const { n, p1Idx, p2Idx, aRe, aIm } = mna;
      const zeroC: ComplexVal = { re: 0, im: 0 };

      if (n === 0 || p1Idx < 0 || p2Idx < 0) {
        pts.push({
          freqHz,
          freqMHz: freqHz / 1e6,
          s11: toRfEntry({ re: 1, im: 0 }),
          s21: toRfEntry(zeroC),
          s12: toRfEntry(zeroC),
          s22: toRfEntry({ re: 1, im: 0 }),
          z11: toRfEntry({ re: 1e9, im: 0 }),
          z21: toRfEntry(zeroC),
          z12: toRfEntry(zeroC),
          z22: toRfEntry({ re: 1e9, im: 0 }),
          deltaMag: 1,
          rollettK: 1,
          muStability: 1,
          msgMagDb: -60,
          isMag: true,
          h21Db: -60,
        });
        continue;
      }

      // ------------------------------------------------------------------
      // A. Exact Open-Circuit Impedance Matrix Z(jw): Y * v = e_port
      // ------------------------------------------------------------------
      const b1Re = new Float64Array(n);
      const b1Im = new Float64Array(n);
      b1Re[p1Idx] = 1.0;
      const vz1 = solveComplexLinearSystem(n, aRe, aIm, b1Re, b1Im);
      const z11C: ComplexVal = { re: vz1.xRe[p1Idx], im: vz1.xIm[p1Idx] };
      const z21C: ComplexVal = { re: vz1.xRe[p2Idx], im: vz1.xIm[p2Idx] };

      let z12C: ComplexVal = z21C;
      let z22C: ComplexVal = z11C;
      if (p2Idx !== p1Idx) {
        const b2Re = new Float64Array(n);
        const b2Im = new Float64Array(n);
        b2Re[p2Idx] = 1.0;
        const vz2 = solveComplexLinearSystem(n, aRe, aIm, b2Re, b2Im);
        z12C = { re: vz2.xRe[p1Idx], im: vz2.xIm[p1Idx] };
        z22C = { re: vz2.xRe[p2Idx], im: vz2.xIm[p2Idx] };
      }

      // ------------------------------------------------------------------
      // B. Exact Z0-Terminated S-Parameters:
      //    Y_term = Y + (1/Z0)*(e1*e1^T + e2*e2^T)
      //    Solve Y_term * v^(1) = (2/Z0) * e1  =>  S11 = v^(1)[p1] - 1, S21 = v^(1)[p2]
      //    Solve Y_term * v^(2) = (2/Z0) * e2  =>  S12 = v^(2)[p1],     S22 = v^(2)[p2] - 1
      //    Condition-number-free even when |Z11| -> infinity!
      // ------------------------------------------------------------------
      const tRe = new Float64Array(aRe);
      tRe[p1Idx * n + p1Idx] += g0;
      if (p2Idx !== p1Idx) {
        tRe[p2Idx * n + p2Idx] += g0;
      }

      const bs1Re = new Float64Array(n);
      const bs1Im = new Float64Array(n);
      bs1Re[p1Idx] = 2 * g0;
      const vs1 = solveComplexLinearSystem(n, tRe, aIm, bs1Re, bs1Im);

      const s11C: ComplexVal = { re: vs1.xRe[p1Idx] - 1.0, im: vs1.xIm[p1Idx] };
      const s21C: ComplexVal =
        p2Idx !== p1Idx ? { re: vs1.xRe[p2Idx], im: vs1.xIm[p2Idx] } : { re: 0, im: 0 };

      let s12C: ComplexVal = { re: 0, im: 0 };
      let s22C: ComplexVal = s11C;
      if (p2Idx !== p1Idx) {
        const bs2Re = new Float64Array(n);
        const bs2Im = new Float64Array(n);
        bs2Re[p2Idx] = 2 * g0;
        const vs2 = solveComplexLinearSystem(n, tRe, aIm, bs2Re, bs2Im);
        s12C = { re: vs2.xRe[p1Idx], im: vs2.xIm[p1Idx] };
        s22C = { re: vs2.xRe[p2Idx] - 1.0, im: vs2.xIm[p2Idx] };
      }

      // ------------------------------------------------------------------
      // C. Exact 2-Port Stability (Rollett K, |Delta|, Edwards-Sinsky mu),
      //    MSG/MAG, and Short-Circuit Current Gain H21
      // ------------------------------------------------------------------
      const s11Mag = cAbs(s11C);
      const s22Mag = cAbs(s22C);
      const s21Mag = cAbs(s21C);
      const s12Mag = cAbs(s12C);

      const deltaC = cSub(cMul(s11C, s22C), cMul(s12C, s21C));
      const deltaMag = cAbs(deltaC);
      const prod1221 = s12Mag * s21Mag;

      const kNum = 1 - s11Mag * s11Mag - s22Mag * s22Mag + deltaMag * deltaMag;
      const rollettK = prod1221 > 1e-12 ? kNum / (2 * prod1221) : 100.0;

      const muDen = cAbs(cSub(s22C, cMul(deltaC, cConj(s11C)))) + prod1221;
      const muStability = muDen > 1e-12 ? (1 - s11Mag * s11Mag) / muDen : 100.0;

      // MSG / MAG
      let msgMagDb = -60;
      let isMag = false;
      if (s12Mag > 1e-10 && s21Mag > 1e-10) {
        const ratio = s21Mag / s12Mag;
        if (rollettK >= 1.0) {
          isMag = true;
          const magFactor = ratio * Math.max(1e-12, rollettK - Math.sqrt(Math.max(0, rollettK * rollettK - 1)));
          msgMagDb = 10 * Math.log10(Math.max(1e-8, magFactor));
        } else {
          isMag = false;
          msgMagDb = 10 * Math.log10(Math.max(1e-8, ratio));
        }
      } else if (s21Mag > 1e-10) {
        // Unilateral limit: G_T,max = |S21|^2 / ((1 - |S11|^2)(1 - |S22|^2))
        isMag = true;
        const denom = Math.max(1e-4, (1 - s11Mag * s11Mag) * (1 - s22Mag * s22Mag));
        msgMagDb = 10 * Math.log10(Math.max(1e-8, (s21Mag * s21Mag) / denom));
      }

      // Short-circuit forward current gain: H21 = -2*S21 / ((1 - S11)*(1 + S22) + S12*S21)
      const oneMinusS11: ComplexVal = { re: 1 - s11C.re, im: -s11C.im };
      const onePlusS22: ComplexVal = { re: 1 + s22C.re, im: s22C.im };
      const h21Den = cAdd(cMul(oneMinusS11, onePlusS22), cMul(s12C, s21C));
      const h21C = cDiv({ re: -2 * s21C.re, im: -2 * s21C.im }, h21Den);
      const h21Db = 20 * Math.log10(Math.max(1e-6, cAbs(h21C)));

      pts.push({
        freqHz,
        freqMHz: freqHz / 1e6,
        s11: toRfEntry(s11C),
        s21: toRfEntry(s21C),
        s12: toRfEntry(s12C),
        s22: toRfEntry(s22C),
        z11: toRfEntry(z11C, 1e-3),
        z21: toRfEntry(z21C, 1e-3),
        z12: toRfEntry(z12C, 1e-3),
        z22: toRfEntry(z22C, 1e-3),
        deltaMag: Number(deltaMag.toFixed(4)),
        rollettK: Number(Math.max(-99, Math.min(99.99, rollettK)).toFixed(3)),
        muStability: Number(Math.max(-99, Math.min(99.99, muStability)).toFixed(3)),
        msgMagDb: Number(Math.max(-60, Math.min(80, msgMagDb)).toFixed(2)),
        isMag,
        h21Db: Number(Math.max(-60, Math.min(80, h21Db)).toFixed(2)),
      });
    }

    return pts;
  };

  const points = evalSweep(true);
  const prePoints = evalSweep(false);

  return {
    port1: net.port1,
    port2: net.port2,
    z0Ohm: safeZ0,
    includeLoadCap,
    loadCapFf,
    points,
    prePoints,
    metrics: computeRfMetrics(points, safeZ0, net.biasVin, net.rWireP1Ohm, net.rWireP2Ohm),
    preMetrics: computeRfMetrics(prePoints, safeZ0, net.biasVin, 0, 0),
  };
}

/**
 * Generates an industry-standard Touchstone v1.1 (.s2p) 2-port S-parameter file
 * compatible with scikit-rf, QucsStudio, and standard Touchstone v1.1 RF tools.
 */
export function generateVlsiTouchstoneS2p(
  res: RfNetworkResult,
  cellName: string
): string {
  const lines: string[] = [
    `! EEENHUB VLSI Studio — 2-Port Small-Signal MNA S-Parameter Export`,
    `! Cell: ${cellName}`,
    `! Port 1: ${res.port1}   Port 2: ${res.port2}   Z0: ${res.z0Ohm} Ohm`,
    `! DC Operating Bias: V(${res.port1}) = ${res.metrics.biasVinV} V`,
    `! Peak S21: ${res.metrics.s21PeakDb} dB @ ${res.metrics.s21PeakFreqMHz} MHz | Min Rollett K: ${res.metrics.minRollettK} | fT: ${res.metrics.ftGHz !== null ? `${res.metrics.ftGHz} GHz` : 'N/A'}`,
    `# MHZ S DB R ${res.z0Ohm}`,
    `! Freq(MHz)   S11(dB)  S11(deg)   S21(dB)  S21(deg)   S12(dB)  S12(deg)   S22(dB)  S22(deg)`,
  ];
  for (const p of res.points) {
    lines.push(
      [
        p.freqMHz.toExponential(5),
        p.s11.magDb.toFixed(3),
        p.s11.phaseDeg.toFixed(2),
        p.s21.magDb.toFixed(3),
        p.s21.phaseDeg.toFixed(2),
        p.s12.magDb.toFixed(3),
        p.s12.phaseDeg.toFixed(2),
        p.s22.magDb.toFixed(3),
        p.s22.phaseDeg.toFixed(2),
      ].join('\t')
    );
  }
  return lines.join('\n') + '\n';
}

// ============================================================================
// 2. EXACT ADJOINT-MNA SPICE .NOISE ENGINE (THERMAL + 1/f + GATE + WIRE)
// ============================================================================

/** Exact analytical integral of a power-law segment S(f) = S0 * (f/f0)^alpha across [f0, f1] */
function integratePowerLawSegment(f0: number, s0: number, f1: number, s1: number): number {
  if (f1 <= f0) return 0;
  if (s0 <= 0 && s1 <= 0) return 0;
  if (s0 <= 0 || s1 <= 0) {
    return 0.5 * (Math.max(0, s0) + Math.max(0, s1)) * (f1 - f0);
  }
  const logF = Math.log(f1 / f0);
  if (Math.abs(logF) < 1e-12) return 0;
  const alpha = Math.log(s1 / s0) / logF;
  if (Math.abs(alpha + 1) < 1e-3) {
    // Exact 1/f integral: S0 * f0 * ln(f1 / f0)
    return s0 * f0 * logF;
  }
  const val = (s1 * f1 - s0 * f0) / (alpha + 1);
  return Number.isFinite(val) && val > 0 ? val : 0.5 * (s0 + s1) * (f1 - f0);
}

interface NoiseSourceRecord {
  id: string;
  label: string;
  kind: DeviceNoiseContribution['kind'];
  detail: string;
  thermalSvPerFreq: number[];
  flickerSvPerFreq: number[];
}

/**
 * Runs a genuine SPICE .NOISE frequency sweep using the Adjoint Matrix Method:
 *   Forward:  Y(jw)   * v     = (1/Rs) * e_p1   -> Voltage Gain H(jw) = v[p2]
 *   Adjoint:  Y(jw)^T * z_out = e_p2            -> Transfer Impedance Z_T,k(jw) = z_out[a] - z_out[b]
 *
 * Every MOSFET channel thermal noise, 1/f flicker noise, poly gate resistance, passive resistor,
 * and post-layout wire resistance is rigorously propagated to the output and referred to the input.
 */
export function runSpiceNoiseAnalysis(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  port1Input: string,
  port2Output: string,
  otherInputStates: Record<string, boolean>,
  vdd = 1.8,
  sourceResOhm = 50,
  tempC = 27,
  loadCapFf = 20,
  numPoints = 72,
  customFixedBias?: Record<string, number>,
  mnaOpts?: AnalogMnaOptions,
  freqRange?: FreqSweepRangeOptions
): NoiseAnalysisResult {
  const net = buildLinearizedNetwork(
    mosfets,
    nets,
    tech,
    port1Input,
    port2Output,
    otherInputStates,
    vdd,
    loadCapFf,
    customFixedBias,
    mnaOpts,
    true
  );

  const safeRs = Math.max(1, sourceResOhm);
  const gSource = 1 / safeRs;
  const tempK = Math.max(77, tempC + 273.15);
  const fourKt = 4 * K_BOLTZMANN * tempK;
  const fourKt0 = 4 * K_BOLTZMANN * T0_IEEE_KELVIN;

  // Sweep frequency range (default 10 Hz -> 10 GHz, or custom Pro fStartHz..fStopHz & ptsPerDec!)
  const fStartHz = Math.max(0.1, freqRange?.fStartHz ?? 10);
  const fStopHz = Math.max(fStartHz * 10, freqRange?.fStopHz ?? 1e10);
  const fMinExp = Math.log10(fStartHz);
  const fMaxExp = Math.log10(fStopHz);
  const effectivePts = freqRange?.ptsPerDec
    ? Math.max(16, Math.min(260, Math.round(Math.max(0.5, fMaxExp - fMinExp) * freqRange.ptsPerDec) + 1))
    : numPoints;
  const freqs: number[] = [];
  for (let i = 0; i < effectivePts; i++) {
    const exp = fMinExp + ((fMaxExp - fMinExp) * i) / Math.max(1, effectivePts - 1);
    freqs.push(Math.pow(10, exp));
  }

  const evalNoiseSweep = (
    includeLayoutPex: boolean,
    trackDevices: boolean
  ): { points: NoisePoint[]; sources: Map<string, NoiseSourceRecord> } => {
    const points: NoisePoint[] = [];
    const sources = new Map<string, NoiseSourceRecord>();

    const ensureSource = (
      id: string,
      label: string,
      kind: DeviceNoiseContribution['kind'],
      detail: string
    ): NoiseSourceRecord => {
      let rec = sources.get(id);
      if (!rec) {
        rec = {
          id,
          label,
          kind,
          detail,
          thermalSvPerFreq: new Array<number>(numPoints).fill(0),
          flickerSvPerFreq: new Array<number>(numPoints).fill(0),
        };
        sources.set(id, rec);
      }
      return rec;
    };

    for (let fi = 0; fi < numPoints; fi++) {
      const freqHz = freqs[fi];
      const mna = assembleTwoPortYMatrix(
        net,
        freqHz,
        includeLayoutPex,
        loadCapFf,
        true,
        1e-12
      );
      const { n, nodeIndex, p1Idx, p2Idx, aRe, aIm, p1Node, p2Node, rWireP1Used, rWireP2Used } = mna;

      if (n === 0 || p1Idx < 0 || p2Idx < 0) {
        points.push({
          freqHz,
          gainMag: 1,
          gainDb: 0,
          vOutTotalNvRtHz: 0,
          vOutCircuitNvRtHz: 0,
          vOutThermalNvRtHz: 0,
          vOutFlickerNvRtHz: 0,
          vInTotalNvRtHz: 0,
          vInCircuitNvRtHz: 0,
          vInRsFloorNvRtHz: Math.sqrt(fourKt * safeRs) * 1e9,
          noiseFigureDb: 0,
          svOutTotalV2Hz: 0,
          svOutCircuitV2Hz: 0,
          svOutThermalCktV2Hz: 0,
          svOutFlickerCktV2Hz: 0,
        });
        continue;
      }

      // Stamp source conductance G_s = 1/R_s at Port 1
      aRe[p1Idx * n + p1Idx] += gSource;

      // 1. Forward solve: Y * v = G_s * e_p1 -> H(jw) = v[p2]
      const bFwdRe = new Float64Array(n);
      const bFwdIm = new Float64Array(n);
      bFwdRe[p1Idx] = gSource;
      const vFwd = solveComplexLinearSystem(n, aRe, aIm, bFwdRe, bFwdIm);
      const gainMag = Math.hypot(vFwd.xRe[p2Idx], vFwd.xIm[p2Idx]);
      const gainDb = 20 * Math.log10(Math.max(1e-7, gainMag));

      // 2. Adjoint solve: Y(jw)^T * z_out = e_p2 (EXACT algebraic transpose, NOT conjugate!)
      const aTRe = new Float64Array(n * n);
      const aTIm = new Float64Array(n * n);
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          aTRe[c * n + r] = aRe[r * n + c];
          aTIm[c * n + r] = aIm[r * n + c];
        }
      }
      const bAdjRe = new Float64Array(n);
      const bAdjIm = new Float64Array(n);
      bAdjRe[p2Idx] = 1.0;
      const zAdj = solveComplexLinearSystem(n, aTRe, aTIm, bAdjRe, bAdjIm);

      // Helper: |z_out[nodeA] - z_out[nodeB]|^2
      const transferMag2 = (nodeA: string, nodeB: string | null): number => {
        const iA = nodeIndex.get(nodeA);
        const iB = nodeB ? nodeIndex.get(nodeB) : undefined;
        const reA = iA !== undefined ? zAdj.xRe[iA] : 0;
        const imA = iA !== undefined ? zAdj.xIm[iA] : 0;
        const reB = iB !== undefined ? zAdj.xRe[iB] : 0;
        const imB = iB !== undefined ? zAdj.xIm[iB] : 0;
        const dRe = reA - reB;
        const dIm = imA - imB;
        return dRe * dRe + dIm * dIm;
      };

      // A. Source resistor Rs thermal noise (between p1Node and AC ground)
      const ztRs2 = transferMag2(p1Node, null);
      const svRs = ztRs2 * (fourKt * gSource);
      const svRs290 = ztRs2 * (fourKt0 * gSource);
      if (trackDevices) {
        const rec = ensureSource(
          '__RS',
          `R_s (${safeRs} Ω)`,
          'source_res',
          `Source impedance @ ${tempC}°C`
        );
        rec.thermalSvPerFreq[fi] += svRs;
      }

      let svThermalCkt = 0;
      let svFlickerCkt = 0;

      // B. Every MOSFET: Channel thermal + 1/f flicker + Poly gate thermal
      for (const d of net.mosDevices) {
        const ztDS2 = transferMag2(d.drain, d.source);
        // Channel thermal noise: exact in saturation (4kT*gamma*gm) AND triode/linear (4kT*gds)
        const siThermal = fourKt * (d.gammaSat * d.gm + d.gds);
        const svChanTh = ztDS2 * siThermal;

        // Flicker (1/f) noise: S_i = K_F * g_m^2 / (C_ox * W * L * f)
        const areaM2 = Math.max(1e-16, d.wUm * 1e-6 * d.lUm * 1e-6);
        const siFlicker =
          d.gm > 1e-12 ? (d.kf * d.gm * d.gm) / (d.cox * areaM2 * freqHz) : 0;
        const svChan1f = ztDS2 * siFlicker;

        // Poly gate thermal noise across Rg (between gateExt and gateInt)
        let svGateTh = 0;
        if (d.rgOhm > 0 && d.gateInt !== d.gateExt) {
          const ztGate2 = transferMag2(d.gateExt, d.gateInt);
          svGateTh = ztGate2 * (fourKt / d.rgOhm);
        }

        svThermalCkt += svChanTh + svGateTh;
        svFlickerCkt += svChan1f;

        if (trackDevices) {
          const rec = ensureSource(
            d.id,
            `${d.id} (${d.type.toUpperCase()})`,
            d.type,
            `W/L=${d.wUm.toFixed(2)}/${d.lUm.toFixed(2)}µm · gm=${(d.gm * 1e6).toFixed(0)}µS · Rg=${d.rgOhm.toFixed(0)}Ω`
          );
          rec.thermalSvPerFreq[fi] += svChanTh + svGateTh;
          rec.flickerSvPerFreq[fi] += svChan1f;
        }
      }

      // C. Floating passive resistors (e.g. Miller R_Z or passive testbench)
      for (const p of net.passives) {
        if (p.kind === 'res' && p.value > 0) {
          const zt2 = transferMag2(p.nodeA, p.nodeB);
          const svR = zt2 * (fourKt / p.value);
          svThermalCkt += svR;
          if (trackDevices) {
            const rec = ensureSource(
              `__PASS_${p.id}`,
              `${p.id} (${p.value >= 1000 ? `${(p.value / 1000).toFixed(1)}kΩ` : `${p.value.toFixed(0)}Ω`})`,
              'passive_res',
              `${p.nodeA} ↔ ${p.nodeB}`
            );
            rec.thermalSvPerFreq[fi] += svR;
          }
        }
      }

      // D. External VDD load resistors (e.g. Current Mirror R_L)
      for (let li = 0; li < net.externalVddLoads.length; li++) {
        const ld = net.externalVddLoads[li];
        if (ld.resOhm > 0) {
          const zt2 = transferMag2(ld.node, null);
          const svR = zt2 * (fourKt / ld.resOhm);
          svThermalCkt += svR;
          if (trackDevices) {
            const rec = ensureSource(
              `__LOAD_${li}_${ld.node}`,
              `R_L (${(ld.resOhm / 1000).toFixed(1)}kΩ)`,
              'passive_res',
              `${ld.node} → VDD`
            );
            rec.thermalSvPerFreq[fi] += svR;
          }
        }
      }

      // E. Post-Layout extracted port interconnect wire resistance noise
      if (rWireP1Used > 0) {
        const zt2 = transferMag2(p1Node, net.port1);
        const svW = zt2 * (fourKt / rWireP1Used);
        svThermalCkt += svW;
        if (trackDevices) {
          const rec = ensureSource(
            '__RWIRE_P1',
            `R_wire(${net.port1})`,
            'wire_res',
            `${rWireP1Used.toFixed(1)} Ω PEX interconnect`
          );
          rec.thermalSvPerFreq[fi] += svW;
        }
      }
      if (rWireP2Used > 0) {
        const zt2 = transferMag2(p2Node, net.port2);
        const svW = zt2 * (fourKt / rWireP2Used);
        svThermalCkt += svW;
        if (trackDevices) {
          const rec = ensureSource(
            '__RWIRE_P2',
            `R_wire(${net.port2})`,
            'wire_res',
            `${rWireP2Used.toFixed(1)} Ω PEX interconnect`
          );
          rec.thermalSvPerFreq[fi] += svW;
        }
      }

      const svCkt = svThermalCkt + svFlickerCkt;
      const svTotal = svRs + svCkt;
      const svThermalTotal = svRs + svThermalCkt;

      const vOutTotalNv = Math.sqrt(Math.max(0, svTotal)) * 1e9;
      const vOutCktNv = Math.sqrt(Math.max(0, svCkt)) * 1e9;
      const vOutThNv = Math.sqrt(Math.max(0, svThermalTotal)) * 1e9;
      const vOut1fNv = Math.sqrt(Math.max(0, svFlickerCkt)) * 1e9;

      const effGain = Math.max(1e-6, gainMag);
      const vInTotalNv = vOutTotalNv / effGain;
      const vInCktNv = vOutCktNv / effGain;
      const vInRsFloorNv = Math.sqrt(fourKt * safeRs) * 1e9;

      // Exact IEEE Noise Figure (referenced to T0 = 290 K)
      const noiseFactor = svRs290 > 1e-36 ? 1.0 + svCkt / svRs290 : 1.0;
      const noiseFigureDb = 10 * Math.log10(Math.max(1.0, noiseFactor));

      points.push({
        freqHz,
        gainMag,
        gainDb: Number(gainDb.toFixed(2)),
        vOutTotalNvRtHz: Number(vOutTotalNv.toPrecision(4)),
        vOutCircuitNvRtHz: Number(vOutCktNv.toPrecision(4)),
        vOutThermalNvRtHz: Number(vOutThNv.toPrecision(4)),
        vOutFlickerNvRtHz: Number(vOut1fNv.toPrecision(4)),
        vInTotalNvRtHz: Number(vInTotalNv.toPrecision(4)),
        vInCircuitNvRtHz: Number(vInCktNv.toPrecision(4)),
        vInRsFloorNvRtHz: Number(vInRsFloorNv.toPrecision(4)),
        noiseFigureDb: Number(Math.min(99.9, noiseFigureDb).toFixed(2)),
        svOutTotalV2Hz: svTotal,
        svOutCircuitV2Hz: svCkt,
        svOutThermalCktV2Hz: svThermalCkt,
        svOutFlickerCktV2Hz: svFlickerCkt,
      });
    }

    return { points, sources };
  };

  const postRun = evalNoiseSweep(true, true);
  const preRun = evalNoiseSweep(false, false);
  const pts = postRun.points;

  // Exact analytical log-power-law integration for total RMS output noise
  let varTotalPost = 0;
  let varTotalPre = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    varTotalPost += integratePowerLawSegment(
      pts[i].freqHz,
      pts[i].svOutTotalV2Hz,
      pts[i + 1].freqHz,
      pts[i + 1].svOutTotalV2Hz
    );
    varTotalPre += integratePowerLawSegment(
      preRun.points[i].freqHz,
      preRun.points[i].svOutTotalV2Hz,
      preRun.points[i + 1].freqHz,
      preRun.points[i + 1].svOutTotalV2Hz
    );
  }
  const integratedOutNoiseUvRms = Math.sqrt(Math.max(0, varTotalPost)) * 1e6;
  const preIntegratedOutNoiseUvRms = Math.sqrt(Math.max(0, varTotalPre)) * 1e6;

  // Midband gain (nearest to 10 kHz — well inside passband for both Miller Op-Amp & digital/RF)
  let midPt = pts[0];
  let bestMidDist = Infinity;
  for (const p of pts) {
    const d = Math.abs(Math.log10(p.freqHz) - 4); // 10 kHz
    if (d < bestMidDist) {
      bestMidDist = d;
      midPt = p;
    }
  }
  const midbandGainMag = Math.max(1e-6, midPt?.gainMag ?? 1);
  const integratedInNoiseUvRms = integratedOutNoiseUvRms / midbandGainMag;

  // Equivalent Noise Bandwidth (ENBW): integral(Sv,out df) / Sv,out(midband)
  const noiseBandwidthHz =
    midPt && midPt.svOutThermalCktV2Hz > 1e-36
      ? varTotalPost / Math.max(1e-36, midPt.svOutTotalV2Hz)
      : 0;

  // Spot frequency snapshot nearest to 1 MHz (or 100 kHz if gain rolled off)
  const targetSpotExp = midPt && midPt.gainDb > 25 ? 5 : 6; // 100 kHz for high-gain op-amp, 1 MHz otherwise
  let spotIdx = 0;
  let bestSpotDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.abs(Math.log10(pts[i].freqHz) - targetSpotExp);
    if (d < bestSpotDist) {
      bestSpotDist = d;
      spotIdx = i;
    }
  }
  const spotPt = pts[spotIdx];

  // Minimum Noise Figure across the band (within active gain region where |H| >= 0.1 * midbandGain)
  let minNfDb = Infinity;
  let minNfFreqHz = spotPt?.freqHz ?? 1e6;
  for (const p of pts) {
    if (p.gainMag >= 0.1 * midbandGainMag && p.noiseFigureDb < minNfDb) {
      minNfDb = p.noiseFigureDb;
      minNfFreqHz = p.freqHz;
    }
  }
  if (!Number.isFinite(minNfDb)) {
    minNfDb = spotPt?.noiseFigureDb ?? 0;
  }

  // Exact Flicker Corner Frequency f_c: where circuit 1/f PSD crosses circuit thermal PSD
  let flickerCornerHz: number | null = null;
  for (let i = 1; i < pts.length; i++) {
    const d0 = pts[i - 1].svOutFlickerCktV2Hz - pts[i - 1].svOutThermalCktV2Hz;
    const d1 = pts[i].svOutFlickerCktV2Hz - pts[i].svOutThermalCktV2Hz;
    if (d0 >= 0 && d1 < 0) {
      // Both flicker (~1/f) and thermal (~const) are linear in log-log space -> exact log intersection
      const r0 = Math.log10(
        Math.max(1e-36, pts[i - 1].svOutFlickerCktV2Hz) /
          Math.max(1e-36, pts[i - 1].svOutThermalCktV2Hz)
      );
      const r1 = Math.log10(
        Math.max(1e-36, pts[i].svOutFlickerCktV2Hz) /
          Math.max(1e-36, pts[i].svOutThermalCktV2Hz)
      );
      const frac = r0 / Math.max(1e-9, r0 - r1);
      const logFc =
        Math.log10(pts[i - 1].freqHz) +
        frac * (Math.log10(pts[i].freqHz) - Math.log10(pts[i - 1].freqHz));
      flickerCornerHz = Math.pow(10, logFc);
      break;
    }
  }

  // Ranked Per-Device Noise Contribution Breakdown (integrated variance %)
  const denomVar = Math.max(1e-36, varTotalPost);
  const spotGain = Math.max(1e-6, spotPt?.gainMag ?? 1);
  const deviceContributions: DeviceNoiseContribution[] = [];

  for (const rec of postRun.sources.values()) {
    let varTh = 0;
    let var1f = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      varTh += integratePowerLawSegment(
        pts[i].freqHz,
        rec.thermalSvPerFreq[i],
        pts[i + 1].freqHz,
        rec.thermalSvPerFreq[i + 1]
      );
      var1f += integratePowerLawSegment(
        pts[i].freqHz,
        rec.flickerSvPerFreq[i],
        pts[i + 1].freqHz,
        rec.flickerSvPerFreq[i + 1]
      );
    }
    const varSum = varTh + var1f;
    const totalPct = (varSum / denomVar) * 100;
    const thermalPct = (varTh / denomVar) * 100;
    const flickerPct = (var1f / denomVar) * 100;
    const spotSv = (rec.thermalSvPerFreq[spotIdx] ?? 0) + (rec.flickerSvPerFreq[spotIdx] ?? 0);
    const spotOutNv = Math.sqrt(Math.max(0, spotSv)) * 1e9;

    deviceContributions.push({
      id: rec.id,
      label: rec.label,
      kind: rec.kind,
      totalPct: Number(totalPct.toFixed(1)),
      thermalPct: Number(thermalPct.toFixed(1)),
      flickerPct: Number(flickerPct.toFixed(1)),
      integratedOutUvRms: Number((Math.sqrt(Math.max(0, varSum)) * 1e6).toFixed(2)),
      spotOutNvRtHz: Number(spotOutNv.toPrecision(3)),
      spotInNvRtHz: Number((spotOutNv / spotGain).toPrecision(3)),
      detail: rec.detail,
    });
  }
  deviceContributions.sort((a, b) => b.totalPct - a.totalPct);

  return {
    port1: net.port1,
    port2: net.port2,
    points: pts,
    prePoints: preRun.points,
    metrics: {
      biasVinV: Number(net.biasVin.toFixed(3)),
      tempC,
      sourceResOhm: safeRs,
      midbandGainDb: midPt?.gainDb ?? 0,
      noiseBandwidthHz,
      integratedOutNoiseUvRms: Number(integratedOutNoiseUvRms.toFixed(2)),
      integratedInNoiseUvRms: Number(integratedInNoiseUvRms.toFixed(2)),
      spotFreqHz: spotPt?.freqHz ?? 1e6,
      spotOutNoiseNvRtHz: spotPt?.vOutTotalNvRtHz ?? 0,
      spotInNoiseNvRtHz: spotPt?.vInTotalNvRtHz ?? 0,
      spotInCircuitNvRtHz: spotPt?.vInCircuitNvRtHz ?? 0,
      spotNfDb: spotPt?.noiseFigureDb ?? 0,
      minNfDb: Number(minNfDb.toFixed(2)),
      minNfFreqHz,
      flickerCornerHz,
      rsThermalFloorNvRtHz: Number((Math.sqrt(fourKt * safeRs) * 1e9).toFixed(2)),
      preIntegratedOutNoiseUvRms: Number(preIntegratedOutNoiseUvRms.toFixed(2)),
    },
    deviceContributions,
  };
}
