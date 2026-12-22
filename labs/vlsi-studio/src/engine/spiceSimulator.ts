import {
  ExtractedMosfet,
  ExtractedNet,
  SpiceModelCard,
  TechFile,
} from '../types/vlsi';

export type MosfetRegion = 'CUTOFF' | 'SUBTHRESHOLD' | 'LINEAR' | 'SATURATION';

export interface MosfetOpPoint {
  id: string;
  type: 'nmos' | 'pmos';
  region: MosfetRegion;
  vgs: number;
  vds: number;
  vsb: number;
  vth: number;
  idUa: number; // Drain current in microamperes (uA)
  gmUs: number; // Transconductance in microsiemens (uS)
  cGateFf: number;
  cDrainFf: number;
  cSourceFf: number;
  /** Optional BSIM4 / Pro Analog small-signal parameters (populated by ngspice-46 or enriched OP) */
  gdsUs?: number;
  roKOhm?: number;
  intrinsicGain?: number; // gm * ro (V/V)
  vdsat?: number;
  vov?: number; // |Vgs| - |Vth| (V)
  gmOverId?: number; // gm / Id (V^-1)
  fTGHz?: number; // gm / (2 * pi * Cgg) (GHz)
  cgdFf?: number;
  cgsFf?: number;
}

export interface DcOpResult {
  nodeVoltages: Record<string, number>;
  nodeCapsFf: Record<string, number>;
  mosfetOps: Record<string, MosfetOpPoint>;
  iddUa: number;
  staticPowerUw: number;
  engineLabel?: string;
  deckLabel?: string;
  warningEn?: string;
  warningTr?: string;
  solveMs?: number;
  netlist?: string;
  log?: string;
}

export interface DcSweepPoint {
  vIn: number;
  nodeVoltages: Record<string, number>;
  gain: number; // dVout / dVin
  iddUa: number; // Supply current in uA
  mosfetRegions: Record<string, MosfetRegion>;
}

export interface DcSweepMetrics {
  vm: number; // Switching threshold Vout = Vin
  vil: number; // Input Low voltage at slope = -1
  vih: number; // Input High voltage at slope = -1
  vol: number;
  voh: number;
  nml: number; // Noise Margin Low = VIL - VOL
  nmh: number; // Noise Margin High = VOH - VIH
  maxGain: number; // Peak |dVout/dVin|
  peakIddUa: number; // Peak crowbar supply current in uA
}

export interface DcSweepResult {
  sweepInput: string;
  primaryOutput: string;
  points: DcSweepPoint[];
  metrics: DcSweepMetrics;
}

export interface TranTimePoint {
  timeNs: number;
  nodeVoltages: Record<string, number>;
  iddUa: number;
  powerUw: number;
  /** Exact SPICE BSIM4 per-MOSFET drain current magnitudes |I_D(t)| in µA (from ngspice @m[id]) */
  mosfetCurrentsUa?: Record<string, number>;
  /** Exact SPICE signed per-passive branch currents I_A->B(t) in µA (from ngspice @r[i] / @c[i]) */
  passiveCurrentsUa?: Record<string, number>;
}

export interface AnalogPassive {
  id: string;
  kind: 'res' | 'cap';
  nodeA: string;
  nodeB: string;
  /** Resistance in Ohms for 'res', Capacitance in Farads for 'cap' */
  value: number;
}

export interface AnalogCurrentSource {
  /** Node into which DC current is injected from VDD or sunk to GND (e.g. 'IREF', 'TAIL') */
  node: string;
  /** Positive current magnitude in Amps */
  currentAmps: number;
  /** 'from_vdd' (default: injects current from VDD into node) or 'to_gnd' (sinks current from node to GND) */
  direction?: 'from_vdd' | 'to_gnd';
}

export interface AnalogVddLoad {
  /** Node tied to external VDD supply via a load resistor (e.g. Current Mirror IOUT) */
  node: string;
  /** Load resistance in Ohms */
  resOhm: number;
}

export interface AnalogMnaOptions {
  passives?: AnalogPassive[];
  currentSources?: AnalogCurrentSource[];
  externalVddLoads?: AnalogVddLoad[];
  /** Optional unity-gain negative feedback wire connecting outNode <-> fbInNode */
  feedbackPair?: { outNode: string; fbInNode: string } | null;
  /** Optional layout-extracted inter-net coupling capacitors (C_c) injected into Post-Layout PEX netlists */
  couplingCaps?: Array<{ netA: string; netB: string; capFf: number }>;
}

export type StimulusKind =
  | 'none'
  | 'clock'
  | 'invert_clock'
  | 'unit_step'
  | 'fall_step'
  | 'high'
  | 'low'
  | 'dc'
  | 'sine'
  | 'pwl'
  | 'idc';

export type TranIntegrationMethod = 'trapezoidal' | 'backward_euler';

export interface TranProgressInfo {
  pct: number;
  timeNs: number;
  durationNs: number;
  step: number;
  totalSteps: number;
}

export interface PinStimulusConfig {
  kind: StimulusKind;
  /** DC voltage or Sine DC offset (VO) in Volts */
  dcV?: number;
  /** Sine peak amplitude (VA) in mV */
  ampMv?: number;
  /** Sine frequency (FREQ) in MHz */
  freqMHz?: number;
  /** Sine phase offset (PHI) in degrees (0 or 180 for differential) */
  phaseDeg?: number;
  /** Sine exponential damping factor (THETA) in 1/us */
  dampingPerUs?: number;
  /** Constant DC current in uA (for 'idc') */
  currentUa?: number;
  /** Direction for 'idc': 'from_vdd' (inject VDD -> pin, default) or 'to_gnd' (sink pin -> GND) */
  idcDirection?: 'from_vdd' | 'to_gnd';
  /** Step trigger delay (TD) in ns (for 'unit_step' and 'fall_step') */
  stepDelayNs?: number;
  /** Low / initial voltage level V1 in Volts (for PULSE / STEP) */
  vLowV?: number;
  /** High / pulsed voltage level V2 in Volts (for PULSE / STEP) */
  vHighV?: number;
  /** Initial delay TD in ns (for PULSE / SIN) */
  delayNs?: number;
  /** Independent rise time TR in ps (for PULSE / UNIT_STEP) */
  risePs?: number;
  /** Independent fall time TF in ps (for PULSE / FALL_STEP) */
  fallPs?: number;
  /** Independent pulse width PW in ns (for PULSE / INV_PULSE) */
  pulseWidthNs?: number;
  /** Independent period PER in ns (for PULSE / INV_PULSE) */
  periodNs?: number;
  /** Piecewise-Linear time-voltage pairs, e.g. "0n 0, 1n 0, 1.05n 1.8, 3n 1.8, 3.05n 0" */
  pwlSpec?: string;
}

export interface DcSweepRangeOptions {
  vStartV?: number;
  vStopV?: number;
  vStepV?: number;
}

export interface FreqSweepRangeOptions {
  fStartHz?: number;
  fStopHz?: number;
  ptsPerDec?: number;
}

export type AnalogCircuitKind =
  | 'miller_opamp'
  | 'ota_5t'
  | 'current_mirror'
  | 'digital';

export interface AnalogTestbenchPreset {
  kind: AnalogCircuitKind;
  titleEn: string;
  titleTr: string;
  primaryIn: string;
  primaryOut: string;
  /** Non-inverting input & inverting feedback input for OTA / Op-Amp unity-gain feedback */
  nonInvInput?: string;
  invFeedbackInput?: string;
  defaultDurationNs: number;
  defaultStimuli: Record<string, PinStimulusConfig>;
  defaultPassives: AnalogPassive[];
  defaultVddLoads: AnalogVddLoad[];
  /** Suggested default probe pins for clean uncluttered waveform view */
  defaultProbes: string[];
}

export interface TranMetrics {
  tpHLPs: number | null; // Propagation delay High-to-Low in ps
  tpLHPs: number | null; // Propagation delay Low-to-High in ps
  tpdPs: number | null; // Average propagation delay in ps
  trPs: number | null; // 10%-90% Rise time in ps
  tfPs: number | null; // 90%-10% Fall time in ps
  avgPowerUw: number;
  peakCurrentUa: number;
  energyPerCycleFj: number;
  // Analog small-signal / large-signal transient readouts
  voutMinV?: number;
  voutMaxV?: number;
  voutP2pMv?: number;
  vinP2pMv?: number;
  tranVoltageGain?: number | null;
  slewRateVPerUs?: number;
  /** Miller gate-drain capacitive feedthrough overshoot above VDD (mV) */
  overshootMv?: number;
  /** Miller gate-drain capacitive feedthrough undershoot below 0V (mV) */
  undershootMv?: number;
  integrationMethod?: TranIntegrationMethod;
  actualStepPs?: number;
  totalSteps?: number;
}

export interface TranSimConfig {
  durationNs: number;
  /** Optional start time T_start in ns (solves from t=0, records output from tStartNs..durationNs) */
  tStartNs?: number;
  stepPs: number;
  basePeriodNs: number;
  riseTimePs: number;
  loadCapFf: number;
  supplyVdd: number;
  /** Integration method: 2nd-order Trapezoidal (SPICE default) or 1st-order Backward Euler */
  integrationMethod?: TranIntegrationMethod;
  /** Legacy simple stimulus mode per input */
  inputModes?: Record<string, 'clock' | 'high' | 'low' | 'invert_clock'>;
  /** Full analog/digital per-pin stimulus configurations (UNIT_STEP, FALL_STEP, SIN, DC, IDC, PULSE, HIGH, LOW) */
  pinStimuli?: Record<string, PinStimulusConfig>;
  /** Full-MNA analog options: floating R/C passives (e.g. Miller RZ/CC), IDC sources, feedback */
  mnaOpts?: AnalogMnaOptions;
  /** Optional override for which output net to compute analog/digital metrics on */
  primaryOutputOverride?: string;
  /** Optional override for which input net to compute gain/delay against */
  primaryInputOverride?: string;
}

export interface TranSimResult {
  points: TranTimePoint[];
  inputNets: string[];
  outputNets: string[];
  internalNets: string[];
  nodeCapsFf: Record<string, number>;
  metrics: TranMetrics;
  /** True when points carry exact per-device SPICE branch currents (@m[id], @r[i], @c[i]) */
  hasExactBranchCurrents?: boolean;
}

export interface TruthTableRow {
  inputs: Record<string, 0 | 1>;
  outputs: Record<string, { voltage: number; logic: '0' | '1' | 'X' | 'Z' }>;
}

/**
 * Parses a SPICE engineering number string such as "4.1n", "270u", "9.5e-4"
 */
export function parseSpiceParam(
  raw: string | number | undefined,
  fallback: number
): number {
  if (typeof raw === 'number') return raw;
  if (!raw) return fallback;
  const s = String(raw).trim().toLowerCase();
  const match = s.match(/^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)$/);
  if (!match) {
    const n = parseFloat(s);
    return Number.isNaN(n) ? fallback : n;
  }
  const val = parseFloat(match[1]);
  const unit = match[2];
  const multMap: Record<string, number> = {
    a: 1e-18,
    f: 1e-15,
    p: 1e-12,
    n: 1e-9,
    u: 1e-6,
    m: 1e-3,
    k: 1e3,
    meg: 1e6,
    g: 1e9,
  };
  return val * (multMap[unit] ?? 1);
}

export interface ParsedMosModel {
  vto: number; // V
  kp: number; // A/V^2
  gamma: number; // V^0.5
  phi: number; // V
  lambda: number; // 1/V
  tox: number; // m
  cj: number; // F/m^2
  cjsw: number; // F/m
  cgso: number; // F/m
  cgdo: number; // F/m
}

export function parseModelCard(card: SpiceModelCard, isPmos: boolean): ParsedMosModel {
  return {
    vto: card.vto ?? (isPmos ? -0.45 : 0.45),
    kp: parseSpiceParam(card.kp, isPmos ? 65e-6 : 240e-6),
    gamma: card.gamma ?? 0.4,
    phi: Math.max(0.2, card.phi ?? 0.7),
    lambda: Math.max(0.01, card.lambda ?? 0.06),
    tox: parseSpiceParam(card.tox, 4.1e-9),
    cj: parseSpiceParam(card.cj, 9.5e-4),
    cjsw: parseSpiceParam(card.cjsw, 2.5e-10),
    cgso: parseSpiceParam(card.cgso, 2.5e-10),
    cgdo: parseSpiceParam(card.cgdo, 2.5e-10),
  };
}

/**
 * Classifies extracted nets into input ports, output ports, internal nodes, supply, and ground
 */
export function classifyCircuitNets(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[]
): {
  inputNets: string[];
  outputNets: string[];
  internalNets: string[];
  supplyNets: string[];
  groundNets: string[];
} {
  const supplyNets: string[] = [];
  const groundNets: string[] = [];
  const gateConnected = new Set<string>();
  const sdConnected = new Set<string>();

  for (const m of mosfets) {
    gateConnected.add(m.gateNet);
    sdConnected.add(m.drainNet);
    sdConnected.add(m.sourceNet);
  }

  for (const n of nets) {
    const up = n.name.toUpperCase();
    if (
      n.isGround ||
      up === '0' ||
      up === 'GND' ||
      up === 'VSS' ||
      up === 'AGND' ||
      up === 'AVSS' ||
      up === 'DVSS'
    ) {
      groundNets.push(n.name);
    } else if (
      n.isSupply ||
      up === 'VDD' ||
      up === 'AVDD' ||
      up === 'DVDD' ||
      up === 'VCC' ||
      up === 'VCCA'
    ) {
      supplyNets.push(n.name);
    }
  }

  const inputNets: string[] = [];
  const outputNets: string[] = [];
  const internalNets: string[] = [];

  const knownOutNames = new Set([
    'OUT',
    'VOUT',
    'OUTP',
    'OUTN',
    'VOUTP',
    'VOUTN',
    'IOUT',
    'Y',
    'Y0',
    'Y1',
    'Y2',
    'Y3',
    'Z',
    'Q',
    'QN',
    'QB',
    'QBAR',
    'SUM',
    'COUT',
    'ZERO',
    'CLK_OUT',
    'PAD_OUT',
    'CORE_OUT',
  ]);
  const knownInNames = new Set([
    'IN',
    'VIP',
    'VIN',
    'INP',
    'INM',
    'INN',
    'VP',
    'VN',
    'VPLUS',
    'VMINUS',
    'VBIAS',
    'VB',
    'IBIAS',
    'IREF',
    'VCM',
    'VREF',
    'A',
    'B',
    'C',
    'D',
    'A0',
    'A1',
    'A2',
    'A3',
    'B0',
    'B1',
    'B2',
    'B3',
    'OP0',
    'OP1',
    'CIN',
    'SEL',
    'CLK',
    'CLK_IN',
    'EN',
    'RST',
    'WL',
    'BL',
    'BLB',
    'PAD_IN_A',
    'PAD_IN_B',
  ]);
  const knownInternalAnalogNames = new Set(['TAIL', 'V1', 'VMID', 'VG', 'VTAIL', 'NTAIL']);

  const stripPortPrefix = (raw: string): string =>
    raw.trim().toUpperCase().replace(/#\d+$/, '').replace(/^.*[.:]/, '');

  const labeledUnknowns: string[] = [];

  for (const n of nets) {
    const upper = n.name.toUpperCase();
    const base = stripPortPrefix(upper);
    if (
      n.isGround ||
      upper === '0' ||
      upper === 'GND' ||
      upper === 'VSS' ||
      upper === 'AGND' ||
      upper === 'AVSS' ||
      upper === 'DVSS' ||
      n.isSupply ||
      upper === 'VDD' ||
      upper === 'AVDD' ||
      upper === 'DVDD' ||
      upper === 'VCC' ||
      upper === 'VCCA'
    ) {
      continue;
    }
    if (
      knownOutNames.has(upper) ||
      knownOutNames.has(base) ||
      upper.startsWith('OUT') ||
      upper.startsWith('VOUT') ||
      base.startsWith('OUT') ||
      base.startsWith('VOUT') ||
      base.endsWith('_OUT')
    ) {
      outputNets.push(n.name);
    } else if (
      knownInternalAnalogNames.has(upper) ||
      knownInternalAnalogNames.has(base) ||
      /^N_(?:Y|INT|W)\d+$/i.test(base)
    ) {
      internalNets.push(n.name);
    } else if (
      knownInNames.has(upper) ||
      knownInNames.has(base) ||
      upper.startsWith('IN') ||
      base.startsWith('IN') ||
      base.endsWith('_IN') ||
      (n.isLabeled && gateConnected.has(n.name) && !sdConnected.has(n.name))
    ) {
      inputNets.push(n.name);
    } else if (n.isLabeled && sdConnected.has(n.name)) {
      outputNets.push(n.name);
    } else if (n.isLabeled) {
      // Do NOT blindly drive every unknown labeled passive node (e.g. R1:MID, C1:A, NODE1) as a voltage source!
      // Keep them un-driven in internalNets (user can probe freely or explicitly add a source via "+ Drive Pin").
      labeledUnknowns.push(n.name);
      internalNets.push(n.name);
    } else {
      internalNets.push(n.name);
    }
  }

  // Friendly fallback ONLY if a passive/custom circuit has ZERO recognized inputs (e.g. custom pins P1 & P2):
  // promote at most ONE labeled non-output node as the default stimulus pin so we never collide multiple sources.
  if (inputNets.length === 0 && labeledUnknowns.length > 0 && mosfets.length === 0) {
    const firstUnknown = labeledUnknowns[0];
    inputNets.push(firstUnknown);
    const rmIdx = internalNets.indexOf(firstUnknown);
    if (rmIdx >= 0) internalNets.splice(rmIdx, 1);
  }

  // Prioritize VOUT / OUT / R1:OUT / IOUT at index 0 of outputNets for cleanest default display
  outputNets.sort((a, b) => {
    const score = (s: string) => {
      const u = s.toUpperCase();
      const base = stripPortPrefix(u);
      if (u === 'VOUT' || u === 'OUT') return 0;
      if (base === 'VOUT' || base === 'OUT') return 1;
      if (u === 'IOUT' || u === 'Y' || u === 'Y0' || u === 'Q' || base === 'Y' || base === 'Q') return 2;
      return 3;
    };
    return score(a) - score(b);
  });

  // Fallback if user has no explicit output label yet: pick the first non-driven drain/source node
  if (outputNets.length === 0 && internalNets.length > 0) {
    outputNets.push(internalNets[0]);
    internalNets.shift();
  }

  return {
    inputNets,
    outputNets,
    internalNets,
    supplyNets,
    groundNets,
  };
}

/**
 * Automatically detects analog circuit topologies (2-Stage Miller Op-Amp, 5T Diff-Pair OTA,
 * Current Mirror) from extracted MOSFETs & nets and synthesizes ready-to-run analog testbench
 * stimuli (SIN, DC VBIAS/VCM, IDC, on-chip RZ/CC passives, and exact negative-feedback polarity).
 */
export function detectAnalogTestbenchPreset(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  vdd = 1.8
): AnalogTestbenchPreset {
  const { inputNets, outputNets } = classifyCircuitNets(mosfets, nets);
  const netByUpper = new Map<string, string>();
  for (const n of nets) netByUpper.set(n.name.toUpperCase(), n.name);

  const vip =
    netByUpper.get('VIP') ||
    netByUpper.get('INP') ||
    netByUpper.get('VP') ||
    netByUpper.get('VPLUS');
  const vin =
    netByUpper.get('VIN') ||
    netByUpper.get('INM') ||
    netByUpper.get('INN') ||
    netByUpper.get('VN') ||
    netByUpper.get('VMINUS');
  const vbias =
    netByUpper.get('VBIAS') ||
    netByUpper.get('VB') ||
    netByUpper.get('VBIAS_N') ||
    netByUpper.get('VBN');
  const vout =
    netByUpper.get('VOUT') ||
    netByUpper.get('OUT') ||
    netByUpper.get('VOUTP') ||
    netByUpper.get('OUTP');
  const v1 = netByUpper.get('V1');
  const vmid = netByUpper.get('VMID');
  const tail = netByUpper.get('TAIL') || netByUpper.get('VTAIL') || netByUpper.get('NTAIL');
  const iref = netByUpper.get('IREF') || netByUpper.get('IBIAS');
  const iout = netByUpper.get('IOUT');

  const nVto = Math.abs(tech.models.nmos.vto ?? 0.45);
  // Pick a textbook saturation bias VBIAS ≈ Vth + 0.28V (clamped neatly inside VDD)
  const biasV = Number(Math.min(vdd * 0.55, Math.max(0.5, nVto + 0.28)).toFixed(2));
  const vcmV = Number((vdd * 0.52).toFixed(2));

  // Helper: determine true inverting vs non-inverting differential input via small-signal DC check
  const detectDiffPolarity = (
    inA: string,
    inB: string,
    outNet: string,
    extraBias: Record<string, number>,
    passives: AnalogPassive[]
  ): { nonInv: string; invFb: string } => {
    const baseFixed: Record<string, number> = { ...extraBias, [inA]: vcmV, [inB]: vcmV };
    const opA = solveAnalogDcOp(
      mosfets,
      nets,
      tech,
      { ...baseFixed, [inA]: vcmV + 0.005 },
      vdd,
      10,
      undefined,
      { passives }
    );
    const op0 = solveAnalogDcOp(
      mosfets,
      nets,
      tech,
      baseFixed,
      vdd,
      10,
      opA.nodeVoltages,
      { passives }
    );
    const dOut = (opA.nodeVoltages[outNet] ?? vcmV) - (op0.nodeVoltages[outNet] ?? vcmV);
    // If raising inA raises VOUT, inA is non-inverting (+) and inB is inverting (-) for feedback!
    return dOut >= 0 ? { nonInv: inA, invFb: inB } : { nonInv: inB, invFb: inA };
  };

  // 1. Two-Stage Miller-Compensated CMOS Op-Amp
  if (vip && vin && vbias && vout && v1) {
    const millerPassives: AnalogPassive[] = vmid
      ? [
          { id: 'RZ', kind: 'res', nodeA: v1, nodeB: vmid, value: 2000 },
          { id: 'CC', kind: 'cap', nodeA: vmid, nodeB: vout, value: 200e-15 },
        ]
      : [{ id: 'CC', kind: 'cap', nodeA: v1, nodeB: vout, value: 200e-15 }];

    const pol = detectDiffPolarity(vip, vin, vout, { [vbias]: biasV }, millerPassives);
    // Find exact unity-gain DC equilibrium (canceling systematic ~1.6mV offset so Open-Loop AC & TRAN sit dead-center in saturation!)
    const ugEq = solveAnalogDcOp(
      mosfets,
      nets,
      tech,
      { [pol.nonInv]: vcmV, [vbias]: biasV },
      vdd,
      50,
      undefined,
      {
        passives: millerPassives,
        feedbackPair: { outNode: vout, fbInNode: pol.invFb },
      }
    );
    const eqFbV = Number((ugEq.nodeVoltages[pol.invFb] ?? vcmV).toFixed(5));
    const defaultStimuli: Record<string, PinStimulusConfig> = {
      [pol.nonInv]: { kind: 'sine', dcV: vcmV, ampMv: 5, freqMHz: 10, phaseDeg: 0 },
      [pol.invFb]: { kind: 'dc', dcV: eqFbV },
      [vbias]: { kind: 'dc', dcV: biasV },
    };
    return {
      kind: 'miller_opamp',
      titleEn: 'Analog 2-Stage Miller Op-Amp Testbench',
      titleTr: 'Analog 2-Katlı Miller Op-Amp Test Düzeneği',
      primaryIn: pol.nonInv,
      primaryOut: vout,
      nonInvInput: pol.nonInv,
      invFeedbackInput: pol.invFb,
      defaultDurationNs: 200,
      defaultStimuli,
      defaultPassives: millerPassives,
      defaultVddLoads: [],
      defaultProbes: [pol.nonInv, v1, vout].filter(Boolean),
    };
  }

  // 2. 5-Transistor Differential Pair OTA
  if (vip && vin && vbias && vout) {
    const pol = detectDiffPolarity(vip, vin, vout, { [vbias]: biasV }, []);
    const ugEq = solveAnalogDcOp(
      mosfets,
      nets,
      tech,
      { [pol.nonInv]: vcmV, [vbias]: biasV },
      vdd,
      50,
      undefined,
      { feedbackPair: { outNode: vout, fbInNode: pol.invFb } }
    );
    const eqFbV = Number((ugEq.nodeVoltages[pol.invFb] ?? vcmV).toFixed(5));
    const defaultStimuli: Record<string, PinStimulusConfig> = {
      [pol.nonInv]: { kind: 'sine', dcV: vcmV, ampMv: 15, freqMHz: 25, phaseDeg: 0 },
      [pol.invFb]: { kind: 'dc', dcV: eqFbV },
      [vbias]: { kind: 'dc', dcV: biasV },
    };
    return {
      kind: 'ota_5t',
      titleEn: 'Analog 5T Differential Pair OTA Testbench',
      titleTr: 'Analog 5T Diferansiyel OTA Test Düzeneği',
      primaryIn: pol.nonInv,
      primaryOut: vout,
      nonInvInput: pol.nonInv,
      invFeedbackInput: pol.invFb,
      defaultDurationNs: 80,
      defaultStimuli,
      defaultPassives: [],
      defaultVddLoads: [],
      defaultProbes: [pol.nonInv, vout, ...(tail ? [tail] : [])],
    };
  }

  // 3. Matched Current Mirror (1:2 / 1:N)
  if (iref && iout) {
    return {
      kind: 'current_mirror',
      titleEn: 'Analog Current Mirror Testbench (IDC → IOUT)',
      titleTr: 'Analog Akım Aynası Test Düzeneği (IDC → IOUT)',
      primaryIn: iref,
      primaryOut: iout,
      defaultDurationNs: 40,
      defaultStimuli: {
        [iref]: { kind: 'idc', currentUa: 40 },
      },
      defaultPassives: [],
      defaultVddLoads: [{ node: iout, resOhm: 8000 }],
      defaultProbes: [iref, iout],
    };
  }

  // 4. Default Digital / Mixed-Signal Circuit (including autonomous circuits like Ring Oscillators)
  const defaultStimuli: Record<string, PinStimulusConfig> = {};
  inputNets.forEach((n) => {
    defaultStimuli[n] = { kind: 'clock' };
  });
  const nonRailNets = nets.filter((n) => !n.isGround && !n.isSupply && n.name !== '0');
  const defaultProbes = [
    ...inputNets.slice(0, 3),
    ...outputNets.slice(0, 4),
  ];
  const resolvedOut = outputNets[0] || nonRailNets[0]?.name || 'OUT';
  const resolvedIn =
    inputNets[0] ||
    outputNets.find((n) => n !== resolvedOut) ||
    nonRailNets.find((n) => n.name !== resolvedOut)?.name ||
    nonRailNets[0]?.name ||
    'IN';
  return {
    kind: 'digital',
    titleEn: 'CMOS Digital / Mixed-Signal Testbench',
    titleTr: 'CMOS Dijital / Karma Sinyal Test Düzeneği',
    primaryIn: resolvedIn,
    primaryOut: resolvedOut,
    defaultDurationNs: 5,
    defaultStimuli,
    defaultPassives: [],
    defaultVddLoads: [],
    defaultProbes:
      defaultProbes.length > 0
        ? defaultProbes
        : nonRailNets.slice(0, 4).map((n) => n.name),
  };
}

/**
 * Computes total capacitance (fF) at each electrical node combining:
 * 1) Layout interconnect & area/perimeter parasitic capacitance (net.totalCapFf)
 * 2) MOSFET gate oxide capacitance (Cox * W * L + (Cgso + Cgdo) * W)
 * 3) MOSFET drain/source PN junction capacitance (Cj * Area + Cjsw * Perimeter)
 * 4) External load capacitance C_load on primary output ports
 */
export function computeTotalNodeCapacitancesFf(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  loadCapFf = 10,
  outputNetNames: string[] = []
): {
  nodeCapsFf: Record<string, number>;
  mosfetCaps: Record<
    string,
    { cGateFf: number; cDrainFf: number; cSourceFf: number }
  >;
} {
  const eps0 = 8.8541878e-12;
  const epsOx = 3.9 * eps0;

  const nModel = parseModelCard(tech.models.nmos, false);
  const pModel = parseModelCard(tech.models.pmos, true);

  const nodeCapsFf: Record<string, number> = {};
  for (const n of nets) {
    // Minimum 0.8 fF floor to guarantee physical numerical stability
    nodeCapsFf[n.name] = Math.max(0.8, Number.isFinite(n.totalCapFf) ? n.totalCapFf : 0.8);
  }

  for (const outName of outputNetNames) {
    if (outName in nodeCapsFf) {
      nodeCapsFf[outName] += Math.max(0, loadCapFf);
    }
  }

  const mosfetCaps: Record<
    string,
    { cGateFf: number; cDrainFf: number; cSourceFf: number }
  > = {};

  for (const m of mosfets) {
    const mdl = m.type === 'nmos' ? nModel : pModel;
    const coxFPerM2 = epsOx / Math.max(1e-9, mdl.tox);
    const wM = m.wUm * 1e-6;
    const lM = m.lUm * 1e-6;

    // Gate capacitance in fF
    const cOxFf = coxFPerM2 * wM * lM * 1e15;
    const cOvFf = (mdl.cgso + mdl.cgdo) * wM * 1e15;
    const cGateFf = cOxFf + cOvFf;

    // Drain & Source junction capacitances in fF
    const cDrainFf =
      (mdl.cj * (m.adUm2 * 1e-12) + mdl.cjsw * (m.pdUm * 1e-6)) * 1e15 +
      0.5 * cOvFf;
    const cSourceFf =
      (mdl.cj * (m.asUm2 * 1e-12) + mdl.cjsw * (m.psUm * 1e-6)) * 1e15 +
      0.5 * cOvFf;

    mosfetCaps[m.id] = {
      cGateFf: Number(cGateFf.toFixed(3)),
      cDrainFf: Number(cDrainFf.toFixed(3)),
      cSourceFf: Number(cSourceFf.toFixed(3)),
    };

    nodeCapsFf[m.gateNet] = (nodeCapsFf[m.gateNet] ?? 0.8) + cGateFf;
    nodeCapsFf[m.drainNet] = (nodeCapsFf[m.drainNet] ?? 0.8) + cDrainFf + 0.25 * cOxFf;
    nodeCapsFf[m.sourceNet] =
      (nodeCapsFf[m.sourceNet] ?? 0.8) + cSourceFf + 0.25 * cOxFf;
  }

  return { nodeCapsFf, mosfetCaps };
}

export interface MosEvalResult {
  /** Current flowing from effective Drain node into effective Source node (Amperes) */
  idAmps: number;
  drainNode: string;
  sourceNode: string;
  region: MosfetRegion;
  vgs: number;
  vds: number;
  vsb: number;
  vth: number;
  gm: number; // dId / dVgs (S)
  gds: number; // dId / dVds (S)
}

/**
 * Evaluates a single MOSFET using a C1-continuous short-channel compact model
 * (Sodini–Ko–Moll velocity saturation + vertical-field mobility degradation + smooth
 * subthreshold + body effect + channel-length modulation) so Fast TS tracks BSIM4.8
 * cleanly across short-channel (45nm/130nm/180nm) and long-channel (350nm/500nm) nodes.
 * Automatically handles bidirectional Source/Drain terminal swap.
 */
export function evaluateMosfetDevice(
  m: ExtractedMosfet,
  voltages: Record<string, number>,
  nModel: ParsedMosModel,
  pModel: ParsedMosModel,
  vdd: number
): MosEvalResult {
  const vg = voltages[m.gateNet] ?? 0;
  const vdRaw = voltages[m.drainNet] ?? 0;
  const vsRaw = voltages[m.sourceNet] ?? 0;
  const vb =
    voltages[m.bulkNet] ?? (m.type === 'nmos' ? 0 : vdd);

  const lEffUm = Math.max(0.045, m.lUm);
  const wOverL = Math.max(0.25, m.wUm / lEffUm);
  const vtThermal = 0.02585; // kT/q at 300K

  // Helper: C1-continuous short-channel velocity saturation + vertical-field mobility degradation
  const evalChannel = (
    vgsMag: number,
    vdsMag: number,
    vth: number,
    kp: number,
    lambdaClm: number,
    toxM: number,
    ecVPerUm: number,
    nSub: number
  ): { idAmps: number; gm: number; gds: number; region: MosfetRegion } => {
    const beta = kp * wOverL;
    const vov = vgsMag - vth;
    const vSubSlope = nSub * vtThermal;
    // Textbook short-channel CLM + DIBL scaling: lambda(L) = lambda0 * max(1, 0.5um / Leff)
    // Preserves classic Level-1 lambda0 for L >= 0.5um while matching BSIM4 gm*ro on 45nm-180nm!
    const lambdaEff = Math.min(0.45, lambdaClm * Math.max(1, 0.5 / Math.max(0.05, lEffUm)));

    if (vov <= 0) {
      const i0 = 0.5 * beta * vSubSlope * vSubSlope;
      const expGate = Math.exp(Math.max(-30, vov / vSubSlope));
      const oneMinusExpVds = 1 - Math.exp(-vdsMag / vtThermal);
      const idAmps = i0 * expGate * oneMinusExpVds * (1 + lambdaEff * vdsMag);
      const gm = idAmps / vSubSlope + 1e-11;
      const gds =
        (i0 * expGate * Math.exp(-vdsMag / vtThermal)) / vtThermal +
        idAmps * lambdaEff +
        1e-11;
      const region: MosfetRegion =
        idAmps > 1e-11 && vgsMag > 0.05 ? 'SUBTHRESHOLD' : 'CUTOFF';
      return { idAmps, gm, gds, region };
    }

    // Vertical-field mobility degradation theta ~ 1.45nm / tox (smoothly vanishes for thick-oxide nodes)
    const theta = Math.min(0.65, 1.45e-9 / Math.max(1.2e-9, toxM));
    const denomMob = 1 + theta * vov;
    const betaEff = beta / denomMob;
    const dBetaEffDvov = (-beta * theta) / (denomMob * denomMob);

    // Velocity-saturation critical voltage Vc = Ec * Leff (small for 45nm/130nm, large for >=500nm!)
    const vc = Math.max(0.25, ecVPerUm * lEffUm);
    const rootTerm = Math.sqrt(1 + (2 * vov) / vc);
    const vdsat = vc * (rootTerm - 1);
    const clm = 1 + lambdaEff * vdsMag;

    if (vdsMag < vdsat) {
      // C1-continuous Linear (Triode) with velocity saturation denominator (1 + Vds/Vc)
      const velDenom = 1 + vdsMag / vc;
      const num = vov * vdsMag - 0.5 * vdsMag * vdsMag;
      const iCore = (betaEff * num) / velDenom;
      const idAmps = iCore * clm;
      const gm = ((dBetaEffDvov * num + betaEff * vdsMag) / velDenom) * clm;
      const diCoreDvds =
        (betaEff * ((vov - vdsMag) * velDenom - num / vc)) / (velDenom * velDenom);
      const gds = Math.max(1e-11, diCoreDvds * clm + iCore * lambdaEff);
      return { idAmps, gm: Math.max(1e-11, gm), gds, region: 'LINEAR' };
    }

    // C1-continuous Saturation: Id = 0.5 * betaEff * Vdsat^2 * (1 + lambdaEff * Vds)
    const halfVdsat2 = 0.5 * vdsat * vdsat;
    const iCore = betaEff * halfVdsat2;
    const idAmps = iCore * clm;
    const dHalfVdsat2Dvov = vdsat / rootTerm;
    const gm = (dBetaEffDvov * halfVdsat2 + betaEff * dHalfVdsat2Dvov) * clm;
    const gds = iCore * lambdaEff;
    return {
      idAmps,
      gm: Math.max(1e-11, gm),
      gds: Math.max(1e-11, gds),
      region: 'SATURATION',
    };
  };

  if (m.type === 'nmos') {
    const swapped = vdRaw < vsRaw;
    const vs = swapped ? vdRaw : vsRaw;
    const vd = swapped ? vsRaw : vdRaw;
    const drainNode = swapped ? m.sourceNet : m.drainNet;
    const sourceNode = swapped ? m.drainNet : m.sourceNet;

    const vgs = vg - vs;
    const vds = Math.max(0, vd - vs);
    const vsb = Math.max(0, vs - vb);

    const vth0 = Math.abs(nModel.vto);
    const vth =
      vth0 +
      nModel.gamma *
        (Math.sqrt(Math.max(0.1, nModel.phi + vsb)) - Math.sqrt(nModel.phi));

    const ch = evalChannel(vgs, vds, vth, nModel.kp, nModel.lambda, nModel.tox, 4.8, 1.35);

    return {
      idAmps: ch.idAmps,
      drainNode,
      sourceNode,
      region: ch.region,
      vgs,
      vds,
      vsb,
      vth,
      gm: ch.gm,
      gds: ch.gds,
    };
  } else {
    const swapped = vdRaw > vsRaw;
    const vs = swapped ? vdRaw : vsRaw;
    const vd = swapped ? vsRaw : vdRaw;
    const drainNode = swapped ? m.sourceNet : m.drainNet;
    const sourceNode = swapped ? m.drainNet : m.sourceNet;

    const vsg = vs - vg;
    const vsd = Math.max(0, vs - vd);
    const vbs = Math.max(0, vb - vs);

    const vth0 = Math.abs(pModel.vto);
    const vth =
      vth0 +
      pModel.gamma *
        (Math.sqrt(Math.max(0.1, pModel.phi + vbs)) - Math.sqrt(pModel.phi));

    const ch = evalChannel(vsg, vsd, vth, pModel.kp, pModel.lambda, pModel.tox, 6.2, 1.4);

    // Convention: idAmps > 0 flows from effective Source (higher V) into effective Drain (lower V)
    return {
      idAmps: ch.idAmps,
      drainNode,
      sourceNode,
      region: ch.region,
      vgs: -vsg,
      vds: -vsd,
      vsb: -vbs,
      vth: -vth,
      gm: ch.gm,
      gds: ch.gds,
    };
  }
}

/**
 * Dense real Gaussian elimination with partial pivoting solving A * x = b
 * for Modified Nodal Analysis (MNA) Newton-Raphson updates J * dV = -F.
 */
function solveRealLinearSystem(
  n: number,
  aIn: Float64Array,
  bIn: Float64Array
): Float64Array {
  const x = new Float64Array(n);
  if (n === 0) return x;
  const A = new Float64Array(aIn);
  const b = new Float64Array(bIn);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(A[col * n + col]);
    for (let row = col + 1; row < n; row++) {
      const v = Math.abs(A[row * n + col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-24) continue;

    if (pivotRow !== col) {
      for (let k = col; k < n; k++) {
        const i1 = col * n + k;
        const i2 = pivotRow * n + k;
        const tmp = A[i1];
        A[i1] = A[i2];
        A[i2] = tmp;
      }
      const tb = b[col];
      b[col] = b[pivotRow];
      b[pivotRow] = tb;
    }

    const diag = A[col * n + col];
    for (let row = col + 1; row < n; row++) {
      const factor = A[row * n + col] / diag;
      if (factor === 0) continue;
      for (let k = col + 1; k < n; k++) {
        A[row * n + k] -= factor * A[col * n + k];
      }
      b[row] -= factor * b[col];
    }
  }

  for (let row = n - 1; row >= 0; row--) {
    let s = b[row];
    for (let k = row + 1; k < n; k++) {
      s -= A[row * n + k] * x[k];
    }
    const diag = A[row * n + row];
    x[row] = Math.abs(diag) > 1e-24 ? s / diag : 0;
  }
  return x;
}

/**
 * Solves for the analog DC steady-state node voltages given fixed voltage sources,
 * current sources (IDC), floating resistors, external VDD loads, and optional feedback.
 * Uses EXACT Full-Matrix MNA Newton-Raphson (J * dV = -F) for <= 48 free nodes,
 * and fast O(N) damped nodal relaxation for large digital chips (> 48 free nodes).
 */
export function solveAnalogDcOp(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  fixedVoltages: Record<string, number>,
  vdd = 1.8,
  loadCapFf = 10,
  initialGuess?: Record<string, number>,
  mnaOpts?: AnalogMnaOptions
): DcOpResult {
  const nModel = parseModelCard(tech.models.nmos, false);
  const pModel = parseModelCard(tech.models.pmos, true);
  const { outputNets } = classifyCircuitNets(mosfets, nets);
  const { nodeCapsFf, mosfetCaps } = computeTotalNodeCapacitancesFf(
    mosfets,
    nets,
    tech,
    loadCapFf,
    outputNets
  );

  const passives = mnaOpts?.passives ?? [];
  const currentSources = mnaOpts?.currentSources ?? [];
  const externalVddLoads = mnaOpts?.externalVddLoads ?? [];
  const feedbackPair = mnaOpts?.feedbackPair ?? null;

  const voltages: Record<string, number> = {};
  const drivenSet = new Set<string>();
  const supplySet = new Set<string>();

  for (const n of nets) {
    if (n.isGround || n.name === '0') {
      voltages[n.name] = 0;
      drivenSet.add(n.name);
    } else if (n.isSupply || n.name.toUpperCase() === 'VDD') {
      voltages[n.name] = vdd;
      drivenSet.add(n.name);
      supplySet.add(n.name);
    } else if (
      n.name in fixedVoltages &&
      !(feedbackPair && n.name === feedbackPair.fbInNode)
    ) {
      voltages[n.name] = fixedVoltages[n.name];
      drivenSet.add(n.name);
    } else if (initialGuess && n.name in initialGuess) {
      voltages[n.name] = initialGuess[n.name];
    } else {
      voltages[n.name] = vdd * 0.5;
    }
  }

  const freeNodes = nets
    .map((n) => n.name)
    .filter((name) => !drivenSet.has(name));

  const useFullMna = freeNodes.length > 0 && freeNodes.length <= 48;

  if (useFullMna) {
    const N = freeNodes.length;
    const nodeIdx = new Map<string, number>();
    freeNodes.forEach((nm, i) => nodeIdx.set(nm, i));

    const J = new Float64Array(N * N);
    const rhs = new Float64Array(N); // rhs = -F(V), where F(V) = sum(currents leaving node)

    const stampRes = (nA: string, nB: string, g: number) => {
      const va = voltages[nA] ?? 0;
      const vb = voltages[nB] ?? 0;
      const iA = nodeIdx.get(nA);
      const iB = nodeIdx.get(nB);
      const iFlow = g * (va - vb);
      if (iA !== undefined) {
        rhs[iA] -= iFlow;
        J[iA * N + iA] += g;
        if (iB !== undefined) J[iA * N + iB] -= g;
      }
      if (iB !== undefined) {
        rhs[iB] += iFlow;
        J[iB * N + iB] += g;
        if (iA !== undefined) J[iB * N + iA] -= g;
      }
    };

    for (let iter = 0; iter < 90; iter++) {
      J.fill(0);
      rhs.fill(0);
      // Gmin continuation: gently relax from 1e-8 -> 1e-11 for bulletproof convergence
      const gmin = iter < 10 ? 1e-8 : iter < 25 ? 1e-9 : 1e-11;

      for (let i = 0; i < N; i++) {
        const fn = freeNodes[i];
        rhs[i] -= gmin * (voltages[fn] - vdd * 0.5);
        J[i * N + i] += gmin;
      }

      // Stamp all MOSFETs with full 4-term Jacobian (D, G, S)
      for (const m of mosfets) {
        const ev = evaluateMosfetDevice(m, voltages, nModel, pModel, vdd);
        const iD = nodeIdx.get(ev.drainNode);
        const iS = nodeIdx.get(ev.sourceNode);
        const iG = nodeIdx.get(m.gateNet);

        if (m.type === 'nmos') {
          // Id leaves drainNode, enters sourceNode
          if (iD !== undefined) {
            rhs[iD] -= ev.idAmps;
            J[iD * N + iD] += ev.gds;
            if (iG !== undefined) J[iD * N + iG] += ev.gm;
            if (iS !== undefined) J[iD * N + iS] -= ev.gm + ev.gds;
          }
          if (iS !== undefined) {
            rhs[iS] += ev.idAmps;
            if (iD !== undefined) J[iS * N + iD] -= ev.gds;
            if (iG !== undefined) J[iS * N + iG] -= ev.gm;
            J[iS * N + iS] += ev.gm + ev.gds;
          }
        } else {
          // PMOS: Id leaves effective sourceNode (higher V), enters drainNode (lower V)
          if (iS !== undefined) {
            rhs[iS] -= ev.idAmps;
            J[iS * N + iS] += ev.gm + ev.gds;
            if (iG !== undefined) J[iS * N + iG] -= ev.gm;
            if (iD !== undefined) J[iS * N + iD] -= ev.gds;
          }
          if (iD !== undefined) {
            rhs[iD] += ev.idAmps;
            if (iS !== undefined) J[iD * N + iS] -= ev.gm + ev.gds;
            if (iG !== undefined) J[iD * N + iG] += ev.gm;
            J[iD * N + iD] += ev.gds;
          }
        }
      }

      // Stamp floating resistors (capacitors are DC open circuits)
      for (const p of passives) {
        if (p.kind === 'res' && p.value > 0) {
          stampRes(p.nodeA, p.nodeB, 1 / p.value);
        }
      }

      // Stamp external VDD load resistors (e.g. Current Mirror IOUT -> VDD)
      for (const ld of externalVddLoads) {
        const iN = nodeIdx.get(ld.node);
        if (iN !== undefined && ld.resOhm > 0) {
          const g = 1 / ld.resOhm;
          rhs[iN] -= g * (voltages[ld.node] - vdd);
          J[iN * N + iN] += g;
        }
      }

      // Stamp unity-gain negative feedback link (R_fb = 1 Ohm)
      if (feedbackPair) {
        stampRes(feedbackPair.outNode, feedbackPair.fbInNode, 1.0);
      }

      // Stamp constant DC current sources (from_vdd injects +I into node; to_gnd sinks -I to GND)
      for (const cs of currentSources) {
        const iN = nodeIdx.get(cs.node);
        if (iN !== undefined) {
          rhs[iN] += cs.direction === 'to_gnd' ? -cs.currentAmps : cs.currentAmps;
        }
      }

      const dV = solveRealLinearSystem(N, J, rhs);
      let maxRawStep = 0;
      for (let i = 0; i < N; i++) {
        if (!Number.isFinite(dV[i])) dV[i] = 0;
        maxRawStep = Math.max(maxRawStep, Math.abs(dV[i]));
      }
      // Uniform step-size limiting preserves exact Newton direction!
      const maxAllowed = iter < 12 ? 0.18 : 0.25;
      const scale = maxRawStep > maxAllowed ? maxAllowed / maxRawStep : 1.0;

      let maxDelta = 0;
      for (let i = 0; i < N; i++) {
        const fn = freeNodes[i];
        const nextV = Math.max(-0.08, Math.min(vdd + 0.08, voltages[fn] + dV[i] * scale));
        maxDelta = Math.max(maxDelta, Math.abs(nextV - voltages[fn]));
        voltages[fn] = nextV;
      }
      if (maxDelta < 1e-6 && iter >= 12) break;
    }
  } else {
    // Fast O(N) Damped Nodal Relaxation for large digital chips (> 48 free nodes)
    const gmin = 1e-10;
    for (let iter = 0; iter < 85; iter++) {
      let maxDelta = 0;
      const netI: Record<string, number> = {};
      const netG: Record<string, number> = {};

      for (const fn of freeNodes) {
        const vCur = voltages[fn];
        netI[fn] = -gmin * (vCur - vdd * 0.5);
        netG[fn] = gmin;
      }

      for (const m of mosfets) {
        const ev = evaluateMosfetDevice(m, voltages, nModel, pModel, vdd);
        if (m.type === 'nmos') {
          if (!drivenSet.has(ev.drainNode)) {
            netI[ev.drainNode] -= ev.idAmps;
            netG[ev.drainNode] += ev.gds;
          }
          if (!drivenSet.has(ev.sourceNode)) {
            netI[ev.sourceNode] += ev.idAmps;
            netG[ev.sourceNode] += ev.gds + ev.gm;
          }
        } else {
          if (!drivenSet.has(ev.sourceNode)) {
            netI[ev.sourceNode] -= ev.idAmps;
            netG[ev.sourceNode] += ev.gds + ev.gm;
          }
          if (!drivenSet.has(ev.drainNode)) {
            netI[ev.drainNode] += ev.idAmps;
            netG[ev.drainNode] += ev.gds;
          }
        }
      }

      const damping = iter < 15 ? 0.45 : iter < 40 ? 0.65 : 0.85;
      for (const fn of freeNodes) {
        const g = Math.max(1e-11, netG[fn]);
        let dv = (netI[fn] / g) * damping;
        if (dv > 0.25) dv = 0.25;
        if (dv < -0.25) dv = -0.25;

        const nextV = Math.max(-0.05, Math.min(vdd + 0.05, voltages[fn] + dv));
        maxDelta = Math.max(maxDelta, Math.abs(nextV - voltages[fn]));
        voltages[fn] = nextV;
      }

      if (maxDelta < 1e-5 && iter > 6) break;
    }
  }

  // Clamp and finalize operating points
  for (const fn of freeNodes) {
    voltages[fn] = Number(
      Math.max(0, Math.min(vdd, voltages[fn])).toFixed(5)
    );
  }

  const mosfetOps: Record<string, MosfetOpPoint> = {};
  let totalIddAmps = 0;

  for (const m of mosfets) {
    const ev = evaluateMosfetDevice(m, voltages, nModel, pModel, vdd);
    const mc = mosfetCaps[m.id] ?? { cGateFf: 1, cDrainFf: 1, cSourceFf: 1 };
    mosfetOps[m.id] = {
      id: m.id,
      type: m.type,
      region: ev.region,
      vgs: Number(ev.vgs.toFixed(3)),
      vds: Number(ev.vds.toFixed(3)),
      vsb: Number(ev.vsb.toFixed(3)),
      vth: Number(ev.vth.toFixed(3)),
      idUa: Number((ev.idAmps * 1e6).toFixed(3)),
      gmUs: Number((ev.gm * 1e6).toFixed(2)),
      cGateFf: mc.cGateFf,
      cDrainFf: mc.cDrainFf,
      cSourceFf: mc.cSourceFf,
    };

    // Accumulate current drawn from VDD supply rails
    if (m.type === 'pmos' && supplySet.has(ev.sourceNode)) {
      totalIddAmps += ev.idAmps;
    } else if (m.type === 'nmos' && supplySet.has(ev.drainNode)) {
      totalIddAmps += ev.idAmps;
    }
  }
  // Include current delivered by external VDD loads & from_vdd IDC current sources
  for (const cs of currentSources) {
    if (cs.direction !== 'to_gnd') totalIddAmps += Math.max(0, cs.currentAmps);
  }
  for (const ld of externalVddLoads) {
    if (ld.resOhm > 0) {
      totalIddAmps += Math.max(0, (vdd - (voltages[ld.node] ?? 0)) / ld.resOhm);
    }
  }

  const iddUa = Number((totalIddAmps * 1e6).toFixed(3));
  const staticPowerUw = Number((iddUa * vdd).toFixed(3));

  return {
    nodeVoltages: voltages,
    nodeCapsFf,
    mosfetOps,
    iddUa,
    staticPowerUw,
  };
}

/**
 * Performs a SPICE .DC sweep on a selected input port from 0V to VDD
 * and extracts VTC metrics (VM, VIL, VIH, VOL, VOH, NML, NMH, max gain, peak crowbar Idd).
 */
export function runSpiceDcSweep(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  sweepInput: string,
  otherInputStates: Record<string, boolean>,
  vdd = 1.8,
  numSteps = 90,
  customFixedBias?: Record<string, number>,
  targetOutputNet?: string,
  mnaOpts?: AnalogMnaOptions,
  sweepRange?: DcSweepRangeOptions
): DcSweepResult {
  const { outputNets, inputNets } = classifyCircuitNets(mosfets, nets);
  const actualSweepInput =
    sweepInput || inputNets[0] || nets[0]?.name || 'IN';
  const primaryOutput =
    (targetOutputNet && nets.some((n) => n.name === targetOutputNet)
      ? targetOutputNet
      : undefined) ||
    outputNets[0] ||
    nets.find(
      (n) =>
        !n.isGround &&
        !n.isSupply &&
        n.name !== actualSweepInput
    )?.name ||
    actualSweepInput;

  const sweepVStart = Number.isFinite(sweepRange?.vStartV) ? sweepRange!.vStartV! : 0;
  const sweepVStopRaw = Number.isFinite(sweepRange?.vStopV) ? sweepRange!.vStopV! : vdd;
  const sweepVStop =
    Math.abs(sweepVStopRaw - sweepVStart) < 1e-4
      ? sweepVStart + Math.max(0.1, vdd)
      : sweepVStopRaw;
  const spanV = sweepVStop - sweepVStart;
  const effectiveSteps =
    sweepRange?.vStepV && sweepRange.vStepV > 1e-5
      ? Math.max(2, Math.min(2000, Math.round(Math.abs(spanV) / sweepRange.vStepV)))
      : Math.max(10, Math.min(400, numSteps));

  const points: DcSweepPoint[] = [];
  let prevVoltages: Record<string, number> | undefined;

  for (let i = 0; i <= effectiveSteps; i++) {
    const vIn = Number((sweepVStart + (spanV * i) / effectiveSteps).toFixed(4));
    const fixed: Record<string, number> = {};
    for (const inName of inputNets) {
      if (inName === actualSweepInput) {
        fixed[inName] = vIn;
      } else if (customFixedBias && inName in customFixedBias) {
        fixed[inName] = customFixedBias[inName];
      } else {
        fixed[inName] = otherInputStates[inName] ? vdd : 0;
      }
    }
    if (customFixedBias) {
      for (const [k, val] of Object.entries(customFixedBias)) {
        if (k !== actualSweepInput) fixed[k] = val;
      }
    }
    fixed[actualSweepInput] = vIn;

    const op = solveAnalogDcOp(
      mosfets,
      nets,
      tech,
      fixed,
      vdd,
      10,
      prevVoltages,
      mnaOpts
    );
    prevVoltages = { ...op.nodeVoltages };

    const mosfetRegions: Record<string, MosfetRegion> = {};
    for (const [id, mop] of Object.entries(op.mosfetOps)) {
      mosfetRegions[id] = mop.region;
    }

    points.push({
      vIn,
      nodeVoltages: op.nodeVoltages,
      gain: 0,
      iddUa: op.iddUa,
      mosfetRegions,
    });
  }

  // Compute numerical derivative dVout / dVin (small-signal voltage gain)
  let maxGain = 0;
  let peakIddUa = 0;
  for (let i = 0; i < points.length; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(points.length - 1, i + 1);
    const dvOut =
      (points[i1].nodeVoltages[primaryOutput] ?? 0) -
      (points[i0].nodeVoltages[primaryOutput] ?? 0);
    const dvIn = Math.max(1e-6, points[i1].vIn - points[i0].vIn);
    const g = Number((dvOut / dvIn).toFixed(2));
    points[i].gain = g;
    maxGain = Math.max(maxGain, Math.abs(g));
    peakIddUa = Math.max(peakIddUa, points[i].iddUa);
  }

  // Extract Switching Threshold VM (where Vout == Vin)
  let vm = vdd * 0.5;
  let minDiff = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const d0 = (p0.nodeVoltages[primaryOutput] ?? 0) - p0.vIn;
    const d1 = (p1.nodeVoltages[primaryOutput] ?? 0) - p1.vIn;
    if (d0 * d1 <= 0 && Math.abs(d0 - d1) > 1e-6) {
      const frac = Math.abs(d0) / Math.abs(d0 - d1);
      vm = p0.vIn + frac * (p1.vIn - p0.vIn);
      minDiff = 0;
      break;
    }
    if (Math.abs(d0) < minDiff) {
      minDiff = Math.abs(d0);
      vm = p0.vIn;
    }
  }

  // Extract VIL, VIH where |gain| crosses 1 around VM
  const vStart = points[0]?.nodeVoltages[primaryOutput] ?? vdd;
  const vEnd = points[points.length - 1]?.nodeVoltages[primaryOutput] ?? 0;
  const voh = Math.max(vStart, vEnd);
  const vol = Math.min(vStart, vEnd);

  let vil = vm * 0.85;
  let vih = Math.min(vdd, vm * 1.15);

  const highGainIndices = points
    .map((p, idx) => ({ idx, absG: Math.abs(p.gain) }))
    .filter((x) => x.absG >= 1.0);

  if (highGainIndices.length >= 2) {
    const firstIdx = highGainIndices[0].idx;
    const lastIdx = highGainIndices[highGainIndices.length - 1].idx;
    vil = points[firstIdx].vIn;
    vih = points[lastIdx].vIn;
  }

  const nml = Math.max(0, Number((vil - vol).toFixed(3)));
  const nmh = Math.max(0, Number((voh - vih).toFixed(3)));

  return {
    sweepInput: actualSweepInput,
    primaryOutput,
    points,
    metrics: {
      vm: Number(vm.toFixed(3)),
      vil: Number(vil.toFixed(3)),
      vih: Number(vih.toFixed(3)),
      vol: Number(vol.toFixed(3)),
      voh: Number(voh.toFixed(3)),
      nml,
      nmh,
      maxGain: Number(maxGain.toFixed(2)),
      peakIddUa: Number(peakIddUa.toFixed(2)),
    },
  };
}

/**
 * Parses a SPICE PWL time-voltage string into sorted { tNs, v } pairs.
 * Accepts flexible delimiters (spaces, commas, parentheses) and standard SPICE suffixes:
 *   Time: f/p/ps/n/ns/u/us/m/ms/s (bare numbers default to ns)
 *   Volt: mV/m/V (bare numbers default to V)
 */
export function parsePwlSpec(
  spec: string | undefined,
  fallbackVdd = 1.8
): Array<{ tNs: number; v: number }> {
  const fallback = [
    { tNs: 0, v: 0 },
    { tNs: 0.4, v: 0 },
    { tNs: 0.42, v: fallbackVdd },
    { tNs: 1.4, v: fallbackVdd },
    { tNs: 1.42, v: 0 },
  ];
  if (!spec || !spec.trim()) return fallback;
  const cleaned = spec.replace(/[()]/g, ' ').replace(/,/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return fallback;

  const parseTimeNs = (tok: string): number => {
    const m = /^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)(fs|f|ps|p|ns|n|us|u|ms|m|s)?$/i.exec(tok);
    if (!m) return NaN;
    const val = parseFloat(m[1]);
    const u = (m[2] || 'n').toLowerCase();
    if (u === 'fs' || u === 'f') return val * 1e-6;
    if (u === 'ps' || u === 'p') return val * 1e-3;
    if (u === 'ns' || u === 'n') return val;
    if (u === 'us' || u === 'u') return val * 1e3;
    if (u === 'ms' || u === 'm') return val * 1e6;
    if (u === 's') return val * 1e9;
    return val;
  };

  const parseVolt = (tok: string): number => {
    const m = /^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)(mv|m|v)?$/i.exec(tok);
    if (!m) return NaN;
    const val = parseFloat(m[1]);
    const u = (m[2] || 'v').toLowerCase();
    if (u === 'mv' || u === 'm') return val * 1e-3;
    return val;
  };

  const pairs: Array<{ tNs: number; v: number }> = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const tNs = parseTimeNs(tokens[i]);
    const v = parseVolt(tokens[i + 1]);
    if (Number.isFinite(tNs) && Number.isFinite(v)) {
      pairs.push({ tNs: Math.max(0, tNs), v });
    }
  }
  if (pairs.length === 0) return fallback;
  pairs.sort((a, b) => a.tNs - b.tNs);
  return pairs;
}

/**
 * Formats a human-readable & ngspice-valid SPICE source card for a given PinStimulusConfig
 * so UI badges, Fast TS, and native ngspice-46 stay 100% synchronized!
 */
export function resolvePulseParams(
  cfg: PinStimulusConfig,
  inputIdx: number,
  vdd: number,
  basePeriodNs: number,
  defaultRiseNs: number
) {
  const isInv = cfg.kind === 'invert_clock';
  const vLow = cfg.vLowV ?? 0;
  const vHigh = cfg.vHighV ?? vdd;
  const v1 = isInv ? vHigh : vLow;
  const v2 = isInv ? vLow : vHigh;
  const safePow = Math.min(12, Math.max(0, inputIdx));
  const perNs = Math.max(0.05, cfg.periodNs ?? basePeriodNs * Math.pow(2, safePow));
  const trNs = Math.max(1e-4, cfg.risePs !== undefined ? cfg.risePs * 1e-3 : defaultRiseNs);
  const tfNs = Math.max(1e-4, cfg.fallPs !== undefined ? cfg.fallPs * 1e-3 : trNs);
  const defaultDelay = Number((perNs * 0.2).toFixed(4));
  const tdNs = Math.max(0, cfg.delayNs ?? defaultDelay);
  const defaultPw = Math.max(0.01, perNs * 0.5 - trNs);
  const pwNs = Math.max(0.005, Math.min(perNs - trNs - tfNs * 0.5, cfg.pulseWidthNs ?? defaultPw));
  return { v1, v2, vLow, vHigh, tdNs, trNs, tfNs, pwNs, perNs };
}

/**
 * Evaluates analog or digital pin voltage at time tNs from a full PinStimulusConfig
 * supporting full SPICE PULSE(V1 V2 TD TR TF PW PER), SIN(VO VA FREQ TD THETA PHI),
 * UNIT_STEP / FALL_STEP (V1 V2 TD TR/TF), PWL, DC, HIGH, and LOW.
 */
export function evalPinStimulusVoltage(
  tNs: number,
  inputIdx: number,
  vdd: number,
  basePeriodNs: number,
  riseTimeNs: number,
  cfg: PinStimulusConfig,
  durationNs = 4.0
): number {
  if (cfg.kind === 'dc') {
    return cfg.dcV ?? vdd * 0.5;
  }
  if (cfg.kind === 'high') return cfg.vHighV ?? vdd;
  if (cfg.kind === 'low') return cfg.vLowV ?? 0;
  if (cfg.kind === 'pwl') {
    const pts = parsePwlSpec(cfg.pwlSpec, vdd);
    if (tNs <= pts[0].tNs) return pts[0].v;
    const last = pts[pts.length - 1];
    if (tNs >= last.tNs) return last.v;
    for (let i = 1; i < pts.length; i++) {
      if (tNs <= pts[i].tNs) {
        const dt = pts[i].tNs - pts[i - 1].tNs;
        if (dt <= 1e-9) return pts[i].v;
        const frac = (tNs - pts[i - 1].tNs) / dt;
        return pts[i - 1].v + frac * (pts[i].v - pts[i - 1].v);
      }
    }
    return last.v;
  }
  if (cfg.kind === 'sine') {
    const dcV = cfg.dcV ?? vdd * 0.5;
    const ampV = (cfg.ampMv ?? 20) * 1e-3;
    const freqMHz = Math.max(1e-4, cfg.freqMHz ?? 10);
    const tdNs = Math.max(0, cfg.delayNs ?? 0);
    const thetaPerUs = Math.max(0, cfg.dampingPerUs ?? 0);
    const phaseRad = ((cfg.phaseDeg ?? 0) * Math.PI) / 180;
    if (tNs < tdNs) {
      return dcV + ampV * Math.sin(phaseRad);
    }
    const dtNs = tNs - tdNs;
    const damp = thetaPerUs > 0 ? Math.exp(-thetaPerUs * (dtNs * 1e-3)) : 1;
    return dcV + ampV * damp * Math.sin(2 * Math.PI * freqMHz * 1e-3 * dtNs + phaseRad);
  }
  if (cfg.kind === 'unit_step' || cfg.kind === 'fall_step') {
    const vLow = cfg.vLowV ?? 0;
    const vHigh = cfg.vHighV ?? vdd;
    const td =
      cfg.stepDelayNs ??
      cfg.delayNs ??
      Math.max(0.05, Math.min(durationNs * 0.18, 0.35)) +
        inputIdx * Math.min(0.3, durationNs * 0.15);
    const edgeNs = Math.max(
      1e-4,
      cfg.kind === 'unit_step'
        ? cfg.risePs !== undefined
          ? cfg.risePs * 1e-3
          : riseTimeNs
        : cfg.fallPs !== undefined
        ? cfg.fallPs * 1e-3
        : cfg.risePs !== undefined
        ? cfg.risePs * 1e-3
        : riseTimeNs
    );
    let frac = 0;
    if (tNs <= td) frac = 0;
    else if (tNs >= td + edgeNs) frac = 1;
    else frac = (tNs - td) / edgeNs;
    return cfg.kind === 'unit_step'
      ? vLow + (vHigh - vLow) * frac
      : vHigh - (vHigh - vLow) * frac;
  }

  // Standard SPICE PULSE(V1 V2 TD TR TF PW PER) — exact piecewise trapezoidal waveform!
  const p = resolvePulseParams(cfg, inputIdx, vdd, basePeriodNs, riseTimeNs);
  if (tNs < p.tdNs) return p.v1;
  const localT = (tNs - p.tdNs) % p.perNs;
  if (localT < p.trNs) {
    return p.v1 + (p.v2 - p.v1) * (localT / p.trNs);
  }
  if (localT < p.trNs + p.pwNs) {
    return p.v2;
  }
  if (localT < p.trNs + p.pwNs + p.tfNs) {
    return p.v2 + (p.v1 - p.v2) * ((localT - p.trNs - p.pwNs) / p.tfNs);
  }
  return p.v1;
}

interface FloatingCouplingCap {
  nodeA: string;
  nodeB: string;
  cFarads: number;
}

interface TransientRunner {
  totalSteps: number;
  durationNs: number;
  advanceSteps: (maxCount: number) => { done: boolean; step: number; timeNs: number };
  finalize: () => TranSimResult;
}

function createTransientRunner(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  config: TranSimConfig
): TransientRunner {
  const {
    durationNs,
    stepPs,
    basePeriodNs,
    riseTimePs,
    loadCapFf,
    supplyVdd: vdd,
    integrationMethod = 'trapezoidal',
    inputModes = {},
    pinStimuli = {},
    mnaOpts,
    primaryOutputOverride,
    primaryInputOverride,
  } = config;

  const nModel = parseModelCard(tech.models.nmos, false);
  const pModel = parseModelCard(tech.models.pmos, true);
  const epsOx = 3.9 * 8.8541878e-12;

  const { inputNets, outputNets, internalNets, supplyNets, groundNets } =
    classifyCircuitNets(mosfets, nets);

  const { nodeCapsFf } = computeTotalNodeCapacitancesFf(
    mosfets,
    nets,
    tech,
    loadCapFf,
    outputNets
  );

  // Build true floating Miller Gate-Drain (Cgd) & Gate-Source (Cgs) coupling caps per MOSFET
  // while subtracting those exact amounts from grounded nodeCapsFf to strictly conserve total capacitance!
  const groundedCapsFf: Record<string, number> = { ...nodeCapsFf };
  const floatingCaps: FloatingCouplingCap[] = [];

  const passives = mnaOpts?.passives ?? [];
  for (const p of passives) {
    if (p.kind === 'cap' && p.value > 0) {
      floatingCaps.push({ nodeA: p.nodeA, nodeB: p.nodeB, cFarads: p.value });
    }
  }

  for (const m of mosfets) {
    const mdl = m.type === 'nmos' ? nModel : pModel;
    const coxFPerM2 = epsOx / Math.max(1e-9, mdl.tox);
    const wM = m.wUm * 1e-6;
    const lM = m.lUm * 1e-6;
    const cOxF = coxFPerM2 * wM * lM;
    // Authentic Gate-Drain Miller overlap + channel partition capacitance (produces true Miller overshoot/undershoot!)
    const cGdF = Math.max(0.15e-15, mdl.cgdo * wM + 0.18 * cOxF);
    const cGsF = Math.max(0.15e-15, mdl.cgso * wM + 0.32 * cOxF);

    if (m.gateNet !== m.drainNet) {
      floatingCaps.push({ nodeA: m.gateNet, nodeB: m.drainNet, cFarads: cGdF });
      const cGdFf = cGdF * 1e15;
      groundedCapsFf[m.gateNet] = Math.max(0.5, (groundedCapsFf[m.gateNet] ?? 0.8) - cGdFf);
      groundedCapsFf[m.drainNet] = Math.max(0.5, (groundedCapsFf[m.drainNet] ?? 0.8) - cGdFf);
    }
    if (m.gateNet !== m.sourceNet) {
      floatingCaps.push({ nodeA: m.gateNet, nodeB: m.sourceNet, cFarads: cGsF });
      const cGsFf = cGsF * 1e15;
      groundedCapsFf[m.gateNet] = Math.max(0.5, (groundedCapsFf[m.gateNet] ?? 0.8) - cGsFf);
      groundedCapsFf[m.sourceNet] = Math.max(0.5, (groundedCapsFf[m.sourceNet] ?? 0.8) - cGsFf);
    }
  }

  const externalVddLoads = mnaOpts?.externalVddLoads ?? [];
  const feedbackPair = mnaOpts?.feedbackPair ?? null;

  // Resolve effective per-pin stimulus config (explicit pinStimuli overrides legacy inputModes)
  const resolvedStimuli: Record<string, PinStimulusConfig> = {};
  const voltageDrivenInputs: string[] = [];
  const currentSources: AnalogCurrentSource[] = [...(mnaOpts?.currentSources ?? [])];

  const stimulusPinList = Array.from(
    new Set([...inputNets, ...Object.keys(pinStimuli)])
  ).filter((nm) => nets.some((n) => n.name === nm));

  stimulusPinList.forEach((inName) => {
    if (feedbackPair && inName === feedbackPair.fbInNode) return;
    const explicit = pinStimuli[inName];
    const cfg: PinStimulusConfig = explicit
      ? explicit
      : { kind: inputModes[inName] ?? 'clock' };
    if (cfg.kind === 'none') return;
    resolvedStimuli[inName] = cfg;
    if (cfg.kind === 'idc') {
      currentSources.push({
        node: inName,
        currentAmps: Math.max(0, cfg.currentUa ?? 40) * 1e-6,
        direction: cfg.idcDirection ?? 'from_vdd',
      });
    } else {
      voltageDrivenInputs.push(inName);
    }
  });

  // Determine initial input voltages at t = 0
  const initFixed: Record<string, number> = {};
  const riseTimeNs = Math.max(0.002, riseTimePs * 1e-3);

  voltageDrivenInputs.forEach((inName, idx) => {
    initFixed[inName] = evalPinStimulusVoltage(
      0,
      idx,
      vdd,
      basePeriodNs,
      riseTimeNs,
      resolvedStimuli[inName],
      durationNs
    );
  });

  // Solve exact Full-MNA DC operating point at t = 0
  const dc0 = solveAnalogDcOp(
    mosfets,
    nets,
    tech,
    initFixed,
    vdd,
    loadCapFf,
    undefined,
    {
      passives,
      currentSources,
      externalVddLoads,
      feedbackPair,
    }
  );

  const voltages: Record<string, number> = { ...dc0.nodeVoltages };
  const drivenSet = new Set<string>([
    ...groundNets,
    ...supplyNets,
    ...voltageDrivenInputs,
  ]);
  const supplySet = new Set<string>(supplyNets);
  const freeNodes = nets
    .map((n) => n.name)
    .filter((name) => !drivenSet.has(name));

  const tStartNs = Math.max(0, Math.min(durationNs * 0.9, config.tStartNs ?? 0));
  const totalSteps = Math.min(
    3000,
    Math.max(2, Math.round((durationNs * 1000) / Math.max(0.2, stepPs)))
  );
  const dtSec = Math.max(1e-13, (durationNs * 1e-9) / totalSteps);
  const actualStepPs = Number(((dtSec * 1e12)).toFixed(2));

  const useFullMna = freeNodes.length > 0 && freeNodes.length <= 48;
  const N = freeNodes.length;
  const nodeIdx = new Map<string, number>();
  freeNodes.forEach((nm, i) => nodeIdx.set(nm, i));
  const J = useFullMna ? new Float64Array(N * N) : null;
  const rhs = useFullMna ? new Float64Array(N) : null;

  // Trapezoidal integration history currents (per grounded free node & per floating capacitor)
  const prevGndCapI = new Float64Array(N);
  const prevFloatCapI = new Float64Array(floatingCaps.length);

  // Safety rail bounds wide enough to let true Miller overshoot (>VDD) & undershoot (<0V) resolve cleanly!
  const vMinRail = -0.35 * vdd;
  const vMaxRail = 1.35 * vdd;

  const points: TranTimePoint[] = [];
  let sumPowerUw = 0;
  let peakCurrentUa = 0;
  let curStep = 0;

  const runSingleStep = (step: number): number => {
    const tNs = Number(((step * durationNs) / totalSteps).toFixed(4));
    const prevV: Record<string, number> = { ...voltages };

    // Update time-varying voltage input sources
    voltageDrivenInputs.forEach((inName, idx) => {
      voltages[inName] = evalPinStimulusVoltage(
        tNs,
        idx,
        vdd,
        basePeriodNs,
        riseTimeNs,
        resolvedStimuli[inName],
        durationNs
      );
    });
    for (const g of groundNets) voltages[g] = 0;
    for (const s of supplyNets) voltages[s] = vdd;

    // Standard SPICE: use Backward Euler on step 1 to bootstrap, then 2nd-order Trapezoidal if selected!
    const useTrap = integrationMethod === 'trapezoidal' && step >= 2;
    const capFactor = useTrap ? 2.0 : 1.0;

    if (step > 0 && useFullMna && J && rhs) {
      const stampRes = (nA: string, nB: string, g: number) => {
        const va = voltages[nA] ?? 0;
        const vb = voltages[nB] ?? 0;
        const iA = nodeIdx.get(nA);
        const iB = nodeIdx.get(nB);
        const iFlow = g * (va - vb);
        if (iA !== undefined) {
          rhs[iA] -= iFlow;
          J[iA * N + iA] += g;
          if (iB !== undefined) J[iA * N + iB] -= g;
        }
        if (iB !== undefined) {
          rhs[iB] += iFlow;
          J[iB * N + iB] += g;
          if (iA !== undefined) J[iB * N + iA] -= g;
        }
      };

      const stampFloatCap = (capIdx: number, nA: string, nB: string, cFarads: number) => {
        const gC = (capFactor * cFarads) / dtSec;
        const dvNow = (voltages[nA] ?? 0) - (voltages[nB] ?? 0);
        const dvPrev = (prevV[nA] ?? 0) - (prevV[nB] ?? 0);
        const iHist = useTrap ? prevFloatCapI[capIdx] : 0;
        const iFlow = gC * (dvNow - dvPrev) - iHist;
        const iA = nodeIdx.get(nA);
        const iB = nodeIdx.get(nB);
        if (iA !== undefined) {
          rhs[iA] -= iFlow;
          J[iA * N + iA] += gC;
          if (iB !== undefined) J[iA * N + iB] -= gC;
        }
        if (iB !== undefined) {
          rhs[iB] += iFlow;
          J[iB * N + iB] += gC;
          if (iA !== undefined) J[iB * N + iA] -= gC;
        }
      };

      for (let nr = 0; nr < 18; nr++) {
        J.fill(0);
        rhs.fill(0);

        // Grounded node capacitances + weak gmin
        for (let i = 0; i < N; i++) {
          const fn = freeNodes[i];
          const cFarads = Math.max(0.5e-15, (groundedCapsFf[fn] ?? 1.5) * 1e-15);
          const gCap = (capFactor * cFarads) / dtSec;
          const iHist = useTrap ? prevGndCapI[i] : 0;
          rhs[i] -= gCap * (voltages[fn] - prevV[fn]) - iHist;
          J[i * N + i] += gCap + 1e-11;
        }

        // MOSFET full 4-term DC Jacobian stamps
        for (const m of mosfets) {
          const ev = evaluateMosfetDevice(m, voltages, nModel, pModel, vdd);
          const iD = nodeIdx.get(ev.drainNode);
          const iS = nodeIdx.get(ev.sourceNode);
          const iG = nodeIdx.get(m.gateNet);
          if (m.type === 'nmos') {
            if (iD !== undefined) {
              rhs[iD] -= ev.idAmps;
              J[iD * N + iD] += ev.gds;
              if (iG !== undefined) J[iD * N + iG] += ev.gm;
              if (iS !== undefined) J[iD * N + iS] -= ev.gm + ev.gds;
            }
            if (iS !== undefined) {
              rhs[iS] += ev.idAmps;
              if (iD !== undefined) J[iS * N + iD] -= ev.gds;
              if (iG !== undefined) J[iS * N + iG] -= ev.gm;
              J[iS * N + iS] += ev.gm + ev.gds;
            }
          } else {
            if (iS !== undefined) {
              rhs[iS] -= ev.idAmps;
              J[iS * N + iS] += ev.gm + ev.gds;
              if (iG !== undefined) J[iS * N + iG] -= ev.gm;
              if (iD !== undefined) J[iS * N + iD] -= ev.gds;
            }
            if (iD !== undefined) {
              rhs[iD] += ev.idAmps;
              if (iS !== undefined) J[iD * N + iS] -= ev.gm + ev.gds;
              if (iG !== undefined) J[iD * N + iG] += ev.gm;
              J[iD * N + iD] += ev.gds;
            }
          }
        }

        // Floating resistors
        for (const p of passives) {
          if (p.kind === 'res' && p.value > 0) {
            stampRes(p.nodeA, p.nodeB, 1 / p.value);
          }
        }

        // Floating capacitors (explicit Miller CC + physical MOSFET Cgd/Cgs overlap & channel coupling!)
        for (let k = 0; k < floatingCaps.length; k++) {
          const fc = floatingCaps[k];
          stampFloatCap(k, fc.nodeA, fc.nodeB, fc.cFarads);
        }

        // External VDD load resistors
        for (const ld of externalVddLoads) {
          const iN = nodeIdx.get(ld.node);
          if (iN !== undefined && ld.resOhm > 0) {
            const g = 1 / ld.resOhm;
            rhs[iN] -= g * (voltages[ld.node] - vdd);
            J[iN * N + iN] += g;
          }
        }

        // Unity-gain feedback wire (R_fb = 1 Ohm)
        if (feedbackPair) {
          stampRes(feedbackPair.outNode, feedbackPair.fbInNode, 1.0);
        }

        // Constant DC current sources (IDC: from_vdd injects +I, to_gnd sinks -I)
        for (const cs of currentSources) {
          const iN = nodeIdx.get(cs.node);
          if (iN !== undefined) {
            rhs[iN] += cs.direction === 'to_gnd' ? -cs.currentAmps : cs.currentAmps;
          }
        }

        const dV = solveRealLinearSystem(N, J, rhs);
        let maxRawStep = 0;
        for (let i = 0; i < N; i++) {
          if (!Number.isFinite(dV[i])) dV[i] = 0;
          maxRawStep = Math.max(maxRawStep, Math.abs(dV[i]));
        }
        const scale = maxRawStep > 0.35 ? 0.35 / maxRawStep : 1.0;

        let maxDelta = 0;
        for (let i = 0; i < N; i++) {
          const fn = freeNodes[i];
          const nextV = Math.max(vMinRail, Math.min(vMaxRail, voltages[fn] + dV[i] * scale));
          maxDelta = Math.max(maxDelta, Math.abs(nextV - voltages[fn]));
          voltages[fn] = nextV;
        }
        if (maxDelta < 1e-5) break;
      }

      // Update capacitor companion history currents after Newton convergence (exact Trapezoidal state update)
      for (let i = 0; i < N; i++) {
        const fn = freeNodes[i];
        const cFarads = Math.max(0.5e-15, (groundedCapsFf[fn] ?? 1.5) * 1e-15);
        const gCap = (capFactor * cFarads) / dtSec;
        prevGndCapI[i] = gCap * (voltages[fn] - prevV[fn]) - (useTrap ? prevGndCapI[i] : 0);
      }
      for (let k = 0; k < floatingCaps.length; k++) {
        const fc = floatingCaps[k];
        const gC = (capFactor * fc.cFarads) / dtSec;
        const dvNow = (voltages[fc.nodeA] ?? 0) - (voltages[fc.nodeB] ?? 0);
        const dvPrev = (prevV[fc.nodeA] ?? 0) - (prevV[fc.nodeB] ?? 0);
        prevFloatCapI[k] = gC * (dvNow - dvPrev) - (useTrap ? prevFloatCapI[k] : 0);
      }
    } else if (step > 0) {
      // Fast O(N) Nodal Relaxation for large digital chips (> 48 free nodes) with Miller input feedthrough!
      for (let nr = 0; nr < 14; nr++) {
        let maxDelta = 0;
        const netI: Record<string, number> = {};
        const netG: Record<string, number> = {};

        for (const fn of freeNodes) {
          netI[fn] = 0;
          netG[fn] = 1e-10;
        }

        for (const m of mosfets) {
          const ev = evaluateMosfetDevice(m, voltages, nModel, pModel, vdd);
          if (m.type === 'nmos') {
            if (!drivenSet.has(ev.drainNode)) {
              netI[ev.drainNode] -= ev.idAmps;
              netG[ev.drainNode] += ev.gds;
            }
            if (!drivenSet.has(ev.sourceNode)) {
              netI[ev.sourceNode] += ev.idAmps;
              netG[ev.sourceNode] += ev.gds + ev.gm;
            }
          } else {
            if (!drivenSet.has(ev.sourceNode)) {
              netI[ev.sourceNode] -= ev.idAmps;
              netG[ev.sourceNode] += ev.gds + ev.gm;
            }
            if (!drivenSet.has(ev.drainNode)) {
              netI[ev.drainNode] += ev.idAmps;
              netG[ev.drainNode] += ev.gds;
            }
          }
        }

        // Stamp floating Miller Cgd/Cgs coupling currents into free nodes
        for (let k = 0; k < floatingCaps.length; k++) {
          const fc = floatingCaps[k];
          const gC = (capFactor * fc.cFarads) / dtSec;
          const dvNow = (voltages[fc.nodeA] ?? 0) - (voltages[fc.nodeB] ?? 0);
          const dvPrev = (prevV[fc.nodeA] ?? 0) - (prevV[fc.nodeB] ?? 0);
          const iFlow = gC * (dvNow - dvPrev) - (useTrap ? prevFloatCapI[k] : 0);
          if (!drivenSet.has(fc.nodeA)) {
            netI[fc.nodeA] -= iFlow;
            netG[fc.nodeA] += gC;
          }
          if (!drivenSet.has(fc.nodeB)) {
            netI[fc.nodeB] += iFlow;
            netG[fc.nodeB] += gC;
          }
        }

        for (let i = 0; i < N; i++) {
          const fn = freeNodes[i];
          const cFarads = Math.max(0.5e-15, (groundedCapsFf[fn] ?? 1.5) * 1e-15);
          const gCap = (capFactor * cFarads) / dtSec;
          const iHist = useTrap ? prevGndCapI[i] : 0;
          const residual = netI[fn] - (gCap * (voltages[fn] - prevV[fn]) - iHist);
          const jacobian = gCap + netG[fn];
          let dv = residual / jacobian;
          if (dv > 0.3) dv = 0.3;
          if (dv < -0.3) dv = -0.3;

          const nextV = Math.max(vMinRail, Math.min(vMaxRail, voltages[fn] + dv));
          maxDelta = Math.max(maxDelta, Math.abs(nextV - voltages[fn]));
          voltages[fn] = nextV;
        }

        if (maxDelta < 1e-4) break;
      }

      for (let i = 0; i < N; i++) {
        const fn = freeNodes[i];
        const cFarads = Math.max(0.5e-15, (groundedCapsFf[fn] ?? 1.5) * 1e-15);
        const gCap = (capFactor * cFarads) / dtSec;
        prevGndCapI[i] = gCap * (voltages[fn] - prevV[fn]) - (useTrap ? prevGndCapI[i] : 0);
      }
      for (let k = 0; k < floatingCaps.length; k++) {
        const fc = floatingCaps[k];
        const gC = (capFactor * fc.cFarads) / dtSec;
        const dvNow = (voltages[fc.nodeA] ?? 0) - (voltages[fc.nodeB] ?? 0);
        const dvPrev = (prevV[fc.nodeA] ?? 0) - (prevV[fc.nodeB] ?? 0);
        prevFloatCapI[k] = gC * (dvNow - dvPrev) - (useTrap ? prevFloatCapI[k] : 0);
      }
    }

    // Calculate total instantaneous supply current I_DD(t)
    let iddAmps = 0;
    for (const m of mosfets) {
      const ev = evaluateMosfetDevice(m, voltages, nModel, pModel, vdd);
      if (m.type === 'pmos' && supplySet.has(ev.sourceNode)) {
        iddAmps += ev.idAmps;
      } else if (m.type === 'nmos' && supplySet.has(ev.drainNode)) {
        iddAmps += ev.idAmps;
      }
    }
    for (const cs of currentSources) {
      if (cs.direction !== 'to_gnd') iddAmps += Math.max(0, cs.currentAmps);
    }
    for (const ld of externalVddLoads) {
      if (ld.resOhm > 0) {
        iddAmps += Math.max(0, (vdd - (voltages[ld.node] ?? 0)) / ld.resOhm);
      }
    }

    const iddUa = Number(Math.max(0, iddAmps * 1e6).toFixed(2));
    const powerUw = Number((iddUa * vdd).toFixed(2));
    if (tNs + 1e-6 >= tStartNs) {
      sumPowerUw += powerUw;
      peakCurrentUa = Math.max(peakCurrentUa, iddUa);

      const snapV: Record<string, number> = {};
      for (const [k, val] of Object.entries(voltages)) {
        snapV[k] = Number(val.toFixed(5));
      }

      points.push({
        timeNs: tNs,
        nodeVoltages: snapV,
        iddUa,
        powerUw,
      });
    }
    return tNs;
  };

  return {
    totalSteps,
    durationNs,
    advanceSteps: (maxCount: number) => {
      let lastT = 0;
      const target = Math.min(totalSteps, curStep + Math.max(1, maxCount) - 1);
      while (curStep <= target) {
        lastT = runSingleStep(curStep);
        curStep++;
      }
      return {
        done: curStep > totalSteps,
        step: Math.min(curStep, totalSteps),
        timeNs: lastT,
      };
    },
    finalize: () => {
      // Extract digital propagation delays (tpHL, tpLH, tr, tf), Miller overshoot/undershoot, AND analog swing/gain/slew!
      const primaryIn =
        primaryInputOverride ||
        voltageDrivenInputs.find((n) => resolvedStimuli[n]?.kind === 'sine') ||
        voltageDrivenInputs[0] ||
        inputNets[0];
      const primaryOut = primaryOutputOverride || outputNets[0];
      const v50 = vdd * 0.5;
      const v10 = vdd * 0.1;
      const v90 = vdd * 0.9;

      let tpHLPs: number | null = null;
      let tpLHPs: number | null = null;
      let trPs: number | null = null;
      let tfPs: number | null = null;

      let voutMinV = Infinity;
      let voutMaxV = -Infinity;
      let fullVoutMin = Infinity;
      let fullVoutMax = -Infinity;
      let vinMinV = Infinity;
      let vinMaxV = -Infinity;
      let maxSlewVPerUs = 0;

      if (primaryOut && points.length > 4) {
        for (let i = 0; i < points.length; i++) {
          const vo = points[i].nodeVoltages[primaryOut] ?? 0;
          if (vo < fullVoutMin) fullVoutMin = vo;
          if (vo > fullVoutMax) fullVoutMax = vo;
        }

        const steadyStart = Math.floor(points.length * 0.1);
        for (let i = steadyStart; i < points.length; i++) {
          const vo = points[i].nodeVoltages[primaryOut] ?? 0;
          voutMinV = Math.min(voutMinV, vo);
          voutMaxV = Math.max(voutMaxV, vo);
          if (primaryIn) {
            const vi = points[i].nodeVoltages[primaryIn] ?? 0;
            vinMinV = Math.min(vinMinV, vi);
            vinMaxV = Math.max(vinMaxV, vi);
          }
          if (i > steadyStart) {
            const dtUs = Math.max(1e-9, (points[i].timeNs - points[i - 1].timeNs) * 1e-3);
            const dv = Math.abs(vo - (points[i - 1].nodeVoltages[primaryOut] ?? vo));
            maxSlewVPerUs = Math.max(maxSlewVPerUs, dv / dtUs);
          }
        }

        const inCrossings: Array<{ tNs: number; dir: 'rise' | 'fall' }> = [];
        const outCrossings: Array<{ tNs: number; dir: 'rise' | 'fall' }> = [];

        let tOut10Rise: number | null = null;
        let tOut90Fall: number | null = null;

        for (let i = 0; i < points.length - 1; i++) {
          const t0 = points[i].timeNs;
          const t1 = points[i + 1].timeNs;

          if (primaryIn) {
            const vin0 = points[i].nodeVoltages[primaryIn] ?? 0;
            const vin1 = points[i + 1].nodeVoltages[primaryIn] ?? 0;
            if (vin0 < v50 && vin1 >= v50) {
              const frac = (v50 - vin0) / Math.max(1e-6, vin1 - vin0);
              inCrossings.push({ tNs: t0 + frac * (t1 - t0), dir: 'rise' });
            } else if (vin0 > v50 && vin1 <= v50) {
              const frac = (vin0 - v50) / Math.max(1e-6, vin0 - vin1);
              inCrossings.push({ tNs: t0 + frac * (t1 - t0), dir: 'fall' });
            }
          }

          const vo0 = points[i].nodeVoltages[primaryOut] ?? 0;
          const vo1 = points[i + 1].nodeVoltages[primaryOut] ?? 0;

          if (vo0 < v50 && vo1 >= v50) {
            const frac = (v50 - vo0) / Math.max(1e-6, vo1 - vo0);
            outCrossings.push({ tNs: t0 + frac * (t1 - t0), dir: 'rise' });
          } else if (vo0 > v50 && vo1 <= v50) {
            const frac = (vo0 - v50) / Math.max(1e-6, vo0 - vo1);
            outCrossings.push({ tNs: t0 + frac * (t1 - t0), dir: 'fall' });
          }

          if (vo0 < v10 && vo1 >= v10) {
            const frac = (v10 - vo0) / Math.max(1e-6, vo1 - vo0);
            tOut10Rise = t0 + frac * (t1 - t0);
          }
          if (tOut10Rise !== null && vo0 < v90 && vo1 >= v90 && trPs === null) {
            const frac = (v90 - vo0) / Math.max(1e-6, vo1 - vo0);
            const t90 = t0 + frac * (t1 - t0);
            if (t90 > tOut10Rise) {
              trPs = Math.round((t90 - tOut10Rise) * 1000);
            }
          }

          if (vo0 > v90 && vo1 <= v90) {
            const frac = (vo0 - v90) / Math.max(1e-6, vo0 - vo1);
            tOut90Fall = t0 + frac * (t1 - t0);
          }
          if (tOut90Fall !== null && vo0 > v10 && vo1 <= v10 && tfPs === null) {
            const frac = (vo0 - v10) / Math.max(1e-6, vo0 - vo1);
            const t10 = t0 + frac * (t1 - t0);
            if (t10 > tOut90Fall) {
              tfPs = Math.round((t10 - tOut90Fall) * 1000);
            }
          }
        }

        const maxDelayWindowNs = Math.max(basePeriodNs * 0.45, durationNs * 0.55);
        for (const oc of outCrossings) {
          const prevIn = [...inCrossings]
            .reverse()
            .find((ic) => ic.tNs <= oc.tNs && oc.tNs - ic.tNs < maxDelayWindowNs);
          if (prevIn) {
            const delayPs = Math.max(1, Math.round((oc.tNs - prevIn.tNs) * 1000));
            if (oc.dir === 'fall' && tpHLPs === null) tpHLPs = delayPs;
            if (oc.dir === 'rise' && tpLHPs === null) tpLHPs = delayPs;
          }
        }
      }

      const tpdPs =
        tpHLPs !== null && tpLHPs !== null
          ? Math.round((tpHLPs + tpLHPs) / 2)
          : tpHLPs ?? tpLHPs;

      const avgPowerUw = Number((sumPowerUw / Math.max(1, points.length)).toFixed(2));
      const energyPerCycleFj = Number((avgPowerUw * durationNs).toFixed(2));
      const voutP2pMv =
        Number.isFinite(voutMinV) && Number.isFinite(voutMaxV)
          ? Number(((voutMaxV - voutMinV) * 1000).toFixed(1))
          : undefined;
      const vinP2pMv =
        Number.isFinite(vinMinV) && Number.isFinite(vinMaxV)
          ? Number(((vinMaxV - vinMinV) * 1000).toFixed(1))
          : undefined;
      const tranVoltageGain =
        voutP2pMv !== undefined && vinP2pMv !== undefined && vinP2pMv > 0.2
          ? Number((voutP2pMv / vinP2pMv).toFixed(2))
          : null;
      const overshootMv = Number.isFinite(fullVoutMax)
        ? Math.max(0, Math.round((fullVoutMax - vdd) * 1000))
        : 0;
      const undershootMv = Number.isFinite(fullVoutMin)
        ? Math.max(0, Math.round((0 - fullVoutMin) * 1000))
        : 0;

      return {
        points,
        inputNets,
        outputNets,
        internalNets,
        nodeCapsFf,
        metrics: {
          tpHLPs,
          tpLHPs,
          tpdPs,
          trPs,
          tfPs,
          avgPowerUw,
          peakCurrentUa: Number(peakCurrentUa.toFixed(2)),
          energyPerCycleFj,
          voutMinV: Number.isFinite(voutMinV) ? Number(voutMinV.toFixed(3)) : undefined,
          voutMaxV: Number.isFinite(voutMaxV) ? Number(voutMaxV.toFixed(3)) : undefined,
          voutP2pMv,
          vinP2pMv,
          tranVoltageGain,
          slewRateVPerUs: Number(maxSlewVPerUs.toFixed(1)),
          overshootMv,
          undershootMv,
          integrationMethod,
          actualStepPs,
          totalSteps,
        },
      };
    },
  };
}

/**
 * Runs a physical Time-Domain Transient (.TRAN) SPICE simulation using Full-Matrix MNA
 * 2nd-order Trapezoidal (default) or Backward-Euler implicit integration with true MOSFET
 * Gate-Drain (Cgd) & Gate-Source (Cgs) Miller coupling capacitances.
 */
export function runSpiceTransient(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  config: TranSimConfig
): TranSimResult {
  const runner = createTransientRunner(mosfets, nets, tech, config);
  runner.advanceSteps(runner.totalSteps + 2);
  return runner.finalize();
}

/**
 * Non-blocking chunked Time-Domain Transient (.TRAN) runner with live time-progress callbacks
 * (0%..100%, t / T_stop) so fine 1–2 ps sweeps animate smoothly without freezing the browser!
 */
export function runSpiceTransientAsync(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  config: TranSimConfig,
  onProgress?: (p: TranProgressInfo) => void,
  signal?: { cancelled: boolean }
): Promise<TranSimResult> {
  return new Promise((resolve) => {
    const runner = createTransientRunner(mosfets, nets, tech, config);
    // Keep chunk size smooth (~8-12ms per frame) so progress bar visibly ticks cleanly on fine sweeps
    const chunkSize = Math.max(40, Math.min(180, Math.ceil(runner.totalSteps / 14)));

    const stepChunk = () => {
      if (signal?.cancelled) return;
      const { done, step, timeNs } = runner.advanceSteps(chunkSize);
      const pct = Math.min(100, Math.round((step / Math.max(1, runner.totalSteps)) * 100));
      onProgress?.({
        pct,
        timeNs,
        durationNs: runner.durationNs,
        step,
        totalSteps: runner.totalSteps,
      });
      if (done) {
        resolve(runner.finalize());
      } else {
        window.setTimeout(stepChunk, 0);
      }
    };

    stepChunk();
  });
}

/**
 * Automatically sweeps all 2^N digital input combinations (for up to 4 inputs)
 * using the analog SPICE DC solver to build an exact Truth Table.
 */
export function generateSpiceTruthTable(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  vdd = 1.8
): {
  inputNets: string[];
  outputNets: string[];
  rows: TruthTableRow[];
} {
  const { inputNets, outputNets } = classifyCircuitNets(mosfets, nets);
  const activeInputs = inputNets.slice(0, 4);
  const numRows = 1 << activeInputs.length;
  const rows: TruthTableRow[] = [];

  if (activeInputs.length === 0) {
    return { inputNets: activeInputs, outputNets, rows: [] };
  }

  for (let mask = 0; mask < numRows; mask++) {
    const fixed: Record<string, number> = {};
    const rowInputs: Record<string, 0 | 1> = {};

    activeInputs.forEach((inName, idx) => {
      const bit = ((mask >> (activeInputs.length - 1 - idx)) & 1) as 0 | 1;
      rowInputs[inName] = bit;
      fixed[inName] = bit === 1 ? vdd : 0;
    });

    const op = solveAnalogDcOp(mosfets, nets, tech, fixed, vdd);
    const rowOutputs: Record<
      string,
      { voltage: number; logic: '0' | '1' | 'X' | 'Z' }
    > = {};

    for (const outName of outputNets) {
      const v = op.nodeVoltages[outName] ?? vdd * 0.5;
      const logic: '0' | '1' | 'X' =
        v >= vdd * 0.7 ? '1' : v <= vdd * 0.3 ? '0' : 'X';
      rowOutputs[outName] = {
        voltage: Number(v.toFixed(2)),
        logic,
      };
    }

    rows.push({ inputs: rowInputs, outputs: rowOutputs });
  }

  return { inputNets: activeInputs, outputNets, rows };
}

// ============================================================================
// .AC SMALL-SIGNAL BODE FREQUENCY RESPONSE (PRE-LAYOUT vs POST-LAYOUT R+C PEX)
// ============================================================================

export interface AcBodePoint {
  freqHz: number;
  freqMHz: number;
  postMagDb: number;
  postPhaseDeg: number;
  preMagDb: number;
  prePhaseDeg: number;
}

export interface AcBodeMetrics {
  dcGainDb: number;
  postBw3dBMHz: number | null;
  preBw3dBMHz: number | null;
  postUgbwMHz: number | null;
  preUgbwMHz: number | null;
  postPhaseMarginDeg: number | null;
  prePhaseMarginDeg: number | null;
  biasVinV: number;
  outputRwireOhm: number;
  outputCparFf: number;
}

export interface AcBodeResult {
  acInput: string;
  acOutput: string;
  points: AcBodePoint[];
  metrics: AcBodeMetrics;
}

/** Complex Gaussian elimination with partial pivoting solving (Re + j Im) * x = (bRe + j bIm) */
export function solveComplexLinearSystem(
  n: number,
  aRe: Float64Array,
  aIm: Float64Array,
  bRe: Float64Array,
  bIm: Float64Array
): { xRe: Float64Array; xIm: Float64Array } {
  const xRe = new Float64Array(n);
  const xIm = new Float64Array(n);
  if (n === 0) return { xRe, xIm };

  // Copy arrays so caller buffers remain intact
  const mRe = new Float64Array(aRe);
  const mIm = new Float64Array(aIm);
  const rRe = new Float64Array(bRe);
  const rIm = new Float64Array(bIm);

  for (let col = 0; col < n; col++) {
    // Partial pivot
    let pivotRow = col;
    let maxMag2 = 0;
    for (let row = col; row < n; row++) {
      const idx = row * n + col;
      const mag2 = mRe[idx] * mRe[idx] + mIm[idx] * mIm[idx];
      if (mag2 > maxMag2) {
        maxMag2 = mag2;
        pivotRow = row;
      }
    }
    if (maxMag2 < 1e-36) continue;

    if (pivotRow !== col) {
      for (let k = col; k < n; k++) {
        const i1 = col * n + k;
        const i2 = pivotRow * n + k;
        let tmp = mRe[i1]; mRe[i1] = mRe[i2]; mRe[i2] = tmp;
        tmp = mIm[i1]; mIm[i1] = mIm[i2]; mIm[i2] = tmp;
      }
      let tmp = rRe[col]; rRe[col] = rRe[pivotRow]; rRe[pivotRow] = tmp;
      tmp = rIm[col]; rIm[col] = rIm[pivotRow]; rIm[pivotRow] = tmp;
    }

    const pIdx = col * n + col;
    const pRe = mRe[pIdx];
    const pIm = mIm[pIdx];
    const pDen = pRe * pRe + pIm * pIm;

    for (let row = col + 1; row < n; row++) {
      const eIdx = row * n + col;
      const eRe = mRe[eIdx];
      const eIm = mIm[eIdx];
      if (eRe === 0 && eIm === 0) continue;
      // factor = e / pivot
      const fRe = (eRe * pRe + eIm * pIm) / pDen;
      const fIm = (eIm * pRe - eRe * pIm) / pDen;

      for (let k = col + 1; k < n; k++) {
        const cIdx = col * n + k;
        const tIdx = row * n + k;
        mRe[tIdx] -= fRe * mRe[cIdx] - fIm * mIm[cIdx];
        mIm[tIdx] -= fRe * mIm[cIdx] + fIm * mRe[cIdx];
      }
      rRe[row] -= fRe * rRe[col] - fIm * rIm[col];
      rIm[row] -= fRe * rIm[col] + fIm * rRe[col];
    }
  }

  for (let row = n - 1; row >= 0; row--) {
    let sRe = rRe[row];
    let sIm = rIm[row];
    for (let k = row + 1; k < n; k++) {
      const idx = row * n + k;
      sRe -= mRe[idx] * xRe[k] - mIm[idx] * xIm[k];
      sIm -= mRe[idx] * xIm[k] + mIm[idx] * xRe[k];
    }
    const dIdx = row * n + row;
    const dRe = mRe[dIdx];
    const dIm = mIm[dIdx];
    const dDen = dRe * dRe + dIm * dIm;
    if (dDen > 1e-36) {
      xRe[row] = (sRe * dRe + sIm * dIm) / dDen;
      xIm[row] = (sIm * dRe - sRe * dIm) / dDen;
    }
  }

  return { xRe, xIm };
}

export function estimateNetWireResistanceOhm(net: ExtractedNet | undefined, tech: TechFile): number {
  if (!net || !net.layerBreakdown) return 0;
  let rTotal = 0;
  for (const [lid, info] of Object.entries(net.layerBreakdown)) {
    if (!info || info.areaLambda2 <= 0) continue;
    const rSh = tech.layers[lid as keyof TechFile['layers']]?.sheetResOhmPerSq ?? 0.1;
    // Approximate effective squares of a Manhattan route: (P / 4)^2 / A clamped cleanly
    const estSquares = Math.max(
      0.5,
      Math.min(120, (info.perimLambda * info.perimLambda) / (16 * info.areaLambda2))
    );
    rTotal += estSquares * rSh;
  }
  return Number(rTotal.toFixed(2));
}

/**
 * Runs a true Small-Signal .AC Frequency Sweep (Bode Magnitude in dB & Phase in degrees)
 * by linearizing all MOSFETs at the maximum-gain DC bias point and solving (G + j*w*C) V = I
 * for BOTH Pre-Layout (intrinsic only) and Post-Layout (extracted interconnect R+C PEX).
 */
export function runSpiceAcBodeAnalysis(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  acInput: string,
  otherInputStates: Record<string, boolean>,
  vdd = 1.8,
  loadCapFf = 10,
  numPoints = 72,
  customFixedBias?: Record<string, number>,
  targetOutputNet?: string,
  mnaOpts?: AnalogMnaOptions,
  invInputNet?: string,
  freqRange?: FreqSweepRangeOptions
): AcBodeResult {
  const { inputNets, outputNets } = classifyCircuitNets(mosfets, nets);
  const actualIn = acInput || inputNets[0] || nets[0]?.name || 'IN';
  const actualOut =
    (targetOutputNet && nets.some((n) => n.name === targetOutputNet)
      ? targetOutputNet
      : undefined) ||
    outputNets[0] ||
    nets.find((n) => !n.isGround && !n.isSupply && n.name !== actualIn)?.name ||
    actualIn;

  const passives = mnaOpts?.passives ?? [];
  const externalVddLoads = mnaOpts?.externalVddLoads ?? [];
  const feedbackPair = mnaOpts?.feedbackPair ?? null;
  const actualInvIn =
    invInputNet &&
    invInputNet !== actualIn &&
    !(feedbackPair && invInputNet === feedbackPair.fbInNode) &&
    nets.some((n) => n.name === invInputNet)
      ? invInputNet
      : null;
  const posAcAmp = actualInvIn ? 0.5 : 1.0;
  const negAcAmp = actualInvIn ? -0.5 : 0.0;

  // 1. Locate optimal DC operating point:
  //    If caller provided explicit analog bias (e.g. VCM/VBIAS), evaluate peak-gain sweep around it or use it directly!
  let biasVin = customFixedBias && actualIn in customFixedBias ? customFixedBias[actualIn] : vdd * 0.5;
  if (!(customFixedBias && actualIn in customFixedBias) && !actualInvIn) {
    const dcQuick = runSpiceDcSweep(
      mosfets,
      nets,
      tech,
      actualIn,
      otherInputStates,
      vdd,
      48,
      customFixedBias,
      actualOut,
      mnaOpts
    );
    biasVin = dcQuick.metrics.vm || vdd * 0.5;
  }

  const fixedBias: Record<string, number> = {};
  for (const inName of inputNets) {
    if (inName === actualIn) {
      fixedBias[inName] = biasVin;
    } else if (customFixedBias && inName in customFixedBias) {
      fixedBias[inName] = customFixedBias[inName];
    } else {
      fixedBias[inName] = otherInputStates[inName] ? vdd : 0;
    }
  }
  if (customFixedBias) {
    for (const [k, v] of Object.entries(customFixedBias)) {
      if (k !== actualIn) fixedBias[k] = v;
    }
  }
  fixedBias[actualIn] = biasVin;
  if (actualInvIn && !(actualInvIn in fixedBias)) {
    fixedBias[actualInvIn] = biasVin;
  }

  const op = solveAnalogDcOp(mosfets, nets, tech, fixedBias, vdd, loadCapFf, undefined, mnaOpts);
  const nModel = parseModelCard(tech.models.nmos, false);
  const pModel = parseModelCard(tech.models.pmos, true);
  const epsOx = 3.9 * 8.8541878e-12;

  // Identify AC-grounded nodes (VDD, GND, and all fixed DC inputs EXCEPT actualIn, actualInvIn, and unity-feedback node!)
  const acGroundSet = new Set<string>();
  for (const n of nets) {
    if (n.isGround || n.name === '0' || n.isSupply || n.name.toUpperCase() === 'VDD') {
      acGroundSet.add(n.name);
    }
  }
  for (const inName of Object.keys(fixedBias)) {
    if (
      inName !== actualIn &&
      inName !== actualInvIn &&
      !(feedbackPair && inName === feedbackPair.fbInNode)
    ) {
      acGroundSet.add(inName);
    }
  }

  const freeNodes = nets
    .map((n) => n.name)
    .filter((name) => !acGroundSet.has(name) && name !== actualIn && name !== actualInvIn);
  const nodeIndex = new Map<string, number>();
  freeNodes.forEach((name, idx) => nodeIndex.set(name, idx));
  const outIdx = nodeIndex.get(actualOut) ?? -1;

  // Precompute small-signal MOSFET parameters at DC operating point
  const ssDevices = mosfets.map((m) => {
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
    return {
      gate: m.gateNet,
      drain: ev.drainNode,
      source: ev.sourceNode,
      gm: ev.gm,
      gds: ev.gds,
      cgs,
      cgd,
      cdb,
      csb,
    };
  });

  const netObjMap = new Map(nets.map((n) => [n.name, n]));
  const outNetObj = netObjMap.get(actualOut);
  const outputRwireOhm = estimateNetWireResistanceOhm(outNetObj, tech);
  const outputCparFf = Number((outNetObj?.totalCapFf ?? 0).toFixed(3));

  const evalTransferAtFreq = (
    freqHz: number,
    includeLayoutPex: boolean
  ): { magDb: number; phaseDeg: number } => {
    if (outIdx < 0 || freeNodes.length === 0) return { magDb: -60, phaseDeg: 0 };
    const n = freeNodes.length;
    const omega = 2 * Math.PI * freqHz;
    const aRe = new Float64Array(n * n);
    const aIm = new Float64Array(n * n);
    const bRe = new Float64Array(n);
    const bIm = new Float64Array(n);

    // Helper: small-signal excitation voltage at driven input nodes (single-ended 1V, or differential +0.5V / -0.5V)
    const acAmpOf = (node: string): number =>
      node === actualIn ? posAcAmp : actualInvIn && node === actualInvIn ? negAcAmp : 0;

    // Helper: stamp conductance g between nodeA and nodeB (handling single-ended or differential AC sources)
    const stampY = (
      nodeA: string,
      nodeB: string,
      gRe: number,
      gIm: number
    ) => {
      const iA = nodeIndex.get(nodeA);
      const iB = nodeIndex.get(nodeB);
      const vA = acAmpOf(nodeA);
      const vB = acAmpOf(nodeB);

      if (iA !== undefined) {
        aRe[iA * n + iA] += gRe;
        aIm[iA * n + iA] += gIm;
        if (iB !== undefined) {
          aRe[iA * n + iB] -= gRe;
          aIm[iA * n + iB] -= gIm;
        } else if (vB !== 0) {
          bRe[iA] += gRe * vB;
          bIm[iA] += gIm * vB;
        }
      }
      if (iB !== undefined) {
        aRe[iB * n + iB] += gRe;
        aIm[iB * n + iB] += gIm;
        if (iA !== undefined) {
          aRe[iB * n + iA] -= gRe;
          aIm[iB * n + iA] -= gIm;
        } else if (vA !== 0) {
          bRe[iB] += gRe * vA;
          bIm[iB] += gIm * vA;
        }
      }
    };

    // Helper: stamp VCCS gm * (V_ctrlP - V_ctrlN) flowing from nodeOutP into nodeOutN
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
      const vCP = acAmpOf(ctrlP);
      const vCN = acAmpOf(ctrlN);

      if (iOP !== undefined) {
        if (iCP !== undefined) aRe[iOP * n + iCP] += gm;
        else if (vCP !== 0) bRe[iOP] -= gm * vCP;
        if (iCN !== undefined) aRe[iOP * n + iCN] -= gm;
        else if (vCN !== 0) bRe[iOP] += gm * vCN;
      }
      if (iON !== undefined) {
        if (iCP !== undefined) aRe[iON * n + iCP] -= gm;
        else if (vCP !== 0) bRe[iON] += gm * vCP;
        if (iCN !== undefined) aRe[iON * n + iCN] += gm;
        else if (vCN !== 0) bRe[iON] -= gm * vCN;
      }
    };

    // Weak gmin for numerical stability
    for (let i = 0; i < n; i++) {
      aRe[i * n + i] += 1e-11;
    }

    // Load capacitance on primary output + optional layout PEX parasitic caps on all free nodes
    for (let i = 0; i < n; i++) {
      const name = freeNodes[i];
      let cShunt = name === actualOut ? Math.max(0.5, loadCapFf) * 1e-15 : 0.2e-15;
      if (includeLayoutPex) {
        const netObj = netObjMap.get(name);
        if (netObj) cShunt += netObj.totalCapFf * 1e-15;
      }
      aIm[i * n + i] += omega * cShunt;
    }

    // Stamp all linearized MOSFET small-signal elements
    for (const d of ssDevices) {
      stampY(d.drain, d.source, d.gds, 0);
      stampVccs(d.drain, d.source, d.gate, d.source, d.gm);
      stampY(d.gate, d.drain, 0, omega * d.cgd);
      stampY(d.gate, d.source, 0, omega * d.cgs);
      const iD = nodeIndex.get(d.drain);
      if (iD !== undefined) aIm[iD * n + iD] += omega * d.cdb;
      const iS = nodeIndex.get(d.source);
      if (iS !== undefined) aIm[iS * n + iS] += omega * d.csb;
    }

    // Stamp floating analog passives (Miller RZ resistor & CC capacitor!), external VDD loads & feedback!
    for (const p of passives) {
      if (p.kind === 'res' && p.value > 0) {
        stampY(p.nodeA, p.nodeB, 1 / p.value, 0);
      } else if (p.kind === 'cap' && p.value > 0) {
        stampY(p.nodeA, p.nodeB, 0, omega * p.value);
      }
    }
    for (const ld of externalVddLoads) {
      const iN = nodeIndex.get(ld.node);
      if (iN !== undefined && ld.resOhm > 0) aRe[iN * n + iN] += 1 / ld.resOhm;
    }
    if (feedbackPair) {
      stampY(feedbackPair.outNode, feedbackPair.fbInNode, 1.0, 0);
    }

    const { xRe, xIm } = solveComplexLinearSystem(n, aRe, aIm, bRe, bIm);
    let hRe = xRe[outIdx];
    let hIm = xIm[outIdx];

    // Apply post-layout distributed Elmore interconnect RC pole: 1 / (1 + j * w * R_wire * C_par)
    if (includeLayoutPex && outputRwireOhm > 0 && outputCparFf > 0) {
      const rcTau = outputRwireOhm * (outputCparFf + loadCapFf) * 1e-15;
      const wTau = omega * rcTau;
      const denom = 1 + wTau * wTau;
      const nRe = (hRe + hIm * wTau) / denom;
      const nIm = (hIm - hRe * wTau) / denom;
      hRe = nRe;
      hIm = nIm;
    }

    const mag = Math.max(1e-6, Math.hypot(hRe, hIm));
    const magDb = Number((20 * Math.log10(mag)).toFixed(2));
    // Phase in degrees wrapped into [-180, 180]
    const phaseDeg = Number(((Math.atan2(hIm, hRe) * 180) / Math.PI).toFixed(1));
    return { magDb, phaseDeg };
  };

  // Sweep frequency range (default 10 Hz -> 10 GHz, or custom Pro fStartHz..fStopHz & ptsPerDec!)
  const fStartHz = Math.max(0.1, freqRange?.fStartHz ?? 10);
  const fStopHz = Math.max(fStartHz * 10, freqRange?.fStopHz ?? 1e10);
  const fMinExp = Math.log10(fStartHz);
  const fMaxExp = Math.log10(fStopHz);
  const decades = Math.max(0.5, fMaxExp - fMinExp);
  const effectivePts = freqRange?.ptsPerDec
    ? Math.max(16, Math.min(320, Math.round(decades * freqRange.ptsPerDec) + 1))
    : numPoints;
  const points: AcBodePoint[] = [];

  for (let i = 0; i < effectivePts; i++) {
    const exp = fMinExp + ((fMaxExp - fMinExp) * i) / Math.max(1, effectivePts - 1);
    const freqHz = Math.pow(10, exp);
    const post = evalTransferAtFreq(freqHz, true);
    const pre = evalTransferAtFreq(freqHz, false);
    points.push({
      freqHz,
      freqMHz: freqHz / 1e6,
      postMagDb: post.magDb,
      postPhaseDeg: post.phaseDeg,
      preMagDb: pre.magDb,
      prePhaseDeg: pre.phaseDeg,
    });
  }

  // Unwrap phase sequences continuously so ±180° wrap never corrupts Phase Margin interpolation!
  const unwrapPhases = (raw: number[]): number[] => {
    if (raw.length === 0) return [];
    const out = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      let d = raw[i] - raw[i - 1];
      while (d > 180) d -= 360;
      while (d < -180) d += 360;
      out.push(out[i - 1] + d);
    }
    return out;
  };
  const postPhUnwrapped = unwrapPhases(points.map((p) => p.postPhaseDeg));
  const prePhUnwrapped = unwrapPhases(points.map((p) => p.prePhaseDeg));

  const dcGainDb = points[0]?.postMagDb ?? 0;

  const findCrossing = (
    getter: (p: AcBodePoint) => number,
    unwrappedPh: number[],
    thresholdDb: number
  ): { freqMHz: number; unwrappedPhaseDeg: number } | null => {
    for (let i = 1; i < points.length; i++) {
      const y0 = getter(points[i - 1]);
      const y1 = getter(points[i]);
      if (y0 >= thresholdDb && y1 < thresholdDb) {
        const frac = (y0 - thresholdDb) / Math.max(1e-6, y0 - y1);
        const fLog =
          Math.log10(points[i - 1].freqMHz) +
          frac * (Math.log10(points[i].freqMHz) - Math.log10(points[i - 1].freqMHz));
        const pPhase =
          unwrappedPh[i - 1] + frac * (unwrappedPh[i] - unwrappedPh[i - 1]);
        return {
          freqMHz: Number(Math.pow(10, fLog).toFixed(3)),
          unwrappedPhaseDeg: pPhase,
        };
      }
    }
    return null;
  };

  const post3dB = findCrossing((p) => p.postMagDb, postPhUnwrapped, dcGainDb - 3);
  const pre3dB = findCrossing((p) => p.preMagDb, prePhUnwrapped, (points[0]?.preMagDb ?? dcGainDb) - 3);
  const postUgbw = dcGainDb > 0 ? findCrossing((p) => p.postMagDb, postPhUnwrapped, 0) : null;
  const preUgbw = (points[0]?.preMagDb ?? 0) > 0 ? findCrossing((p) => p.preMagDb, prePhUnwrapped, 0) : null;

  // True Phase Margin = 180° - (DC_phase - UGBW_phase) using continuously unwrapped phase!
  const computePm = (
    ugbwHit: { unwrappedPhaseDeg: number } | null,
    dcPhase: number
  ): number | null => {
    if (!ugbwHit) return null;
    const phaseLag = Math.max(0, dcPhase - ugbwHit.unwrappedPhaseDeg);
    return Number(Math.max(0, Math.min(180, 180 - phaseLag)).toFixed(1));
  };

  return {
    acInput: actualIn,
    acOutput: actualOut,
    points,
    metrics: {
      dcGainDb,
      postBw3dBMHz: post3dB?.freqMHz ?? null,
      preBw3dBMHz: pre3dB?.freqMHz ?? null,
      postUgbwMHz: postUgbw?.freqMHz ?? null,
      preUgbwMHz: preUgbw?.freqMHz ?? null,
      postPhaseMarginDeg: computePm(postUgbw, postPhUnwrapped[0] ?? 0),
      prePhaseMarginDeg: computePm(preUgbw, prePhUnwrapped[0] ?? 0),
      biasVinV: Number(biasVin.toFixed(3)),
      outputRwireOhm,
      outputCparFf,
    },
  };
}

// ============================================================================
// PVT PROCESS / VOLTAGE / TEMPERATURE CORNER MATRIX (TT / FF / SS / SF / FS)
// ============================================================================

export type PvtCornerId = 'TT' | 'FF' | 'SS' | 'SF' | 'FS';

export interface PvtCornerResult {
  corner: PvtCornerId;
  label: string;
  color: string;
  tempC: number;
  vddV: number;
  vmV: number;
  nmlV: number;
  nmhV: number;
  maxGain: number;
  tpdPs: number | null;
  avgPowerUw: number;
  vtcPoints: Array<{ vIn: number; vOut: number }>;
}

function buildCornerTech(
  baseTech: TechFile,
  corner: PvtCornerId,
  tempC: number
): TechFile {
  const nKpMult = corner === 'FF' || corner === 'FS' ? 1.22 : corner === 'SS' || corner === 'SF' ? 0.78 : 1.0;
  const pKpMult = corner === 'FF' || corner === 'SF' ? 1.22 : corner === 'SS' || corner === 'FS' ? 0.78 : 1.0;
  const nVthShift = corner === 'FF' || corner === 'FS' ? -0.055 : corner === 'SS' || corner === 'SF' ? 0.055 : 0;
  const pVthShift = corner === 'FF' || corner === 'SF' ? 0.055 : corner === 'SS' || corner === 'FS' ? -0.055 : 0;

  // Physics-based temperature scaling: mobility ~ (T/300)^-1.5, |Vth| decreases ~1.4mV/C
  const tempRatio = (tempC + 273.15) / 300.15;
  const tempMobFactor = Math.pow(tempRatio, -1.45);
  const tempVthMagShift = -0.0014 * (tempC - 27);

  const baseN = parseModelCard(baseTech.models.nmos, false);
  const baseP = parseModelCard(baseTech.models.pmos, true);

  return {
    ...baseTech,
    models: {
      nmos: {
        ...baseTech.models.nmos,
        kp: String(baseN.kp * nKpMult * tempMobFactor),
        vto: Math.max(0.15, baseN.vto + nVthShift + tempVthMagShift),
      },
      pmos: {
        ...baseTech.models.pmos,
        kp: String(baseP.kp * pKpMult * tempMobFactor),
        vto: Math.min(-0.15, baseP.vto + pVthShift - tempVthMagShift),
      },
    },
  };
}

/**
 * Runs a 5-Corner PVT Sign-Off Sweep (TT, FF, SS, SF, FS) with Temperature & Voltage scaling,
 * returning VTC curves, noise margins, switching thresholds, propagation delays & power per corner.
 */
export function runPvtCornerAnalysis(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  sweepInput: string,
  otherInputStates: Record<string, boolean>,
  nominalVdd = 1.8,
  loadCapFf = 10,
  tempC = 27,
  voltageMarginPct = 10,
  targetOutputNet?: string,
  customFixedBias?: Record<string, number>,
  mnaOpts?: AnalogMnaOptions
): PvtCornerResult[] {
  const specs: Array<{
    id: PvtCornerId;
    label: string;
    color: string;
    vScale: number;
    tOverride: number;
  }> = [
    { id: 'TT', label: 'TT (Nominal)', color: '#38bdf8', vScale: 1.0, tOverride: tempC },
    { id: 'FF', label: 'FF (Fast-Fast)', color: '#34d399', vScale: 1 + voltageMarginPct / 100, tOverride: Math.min(tempC, 0) },
    { id: 'SS', label: 'SS (Slow-Slow)', color: '#f87171', vScale: 1 - voltageMarginPct / 100, tOverride: Math.max(tempC, 125) },
    { id: 'SF', label: 'SF (Slow N / Fast P)', color: '#fbbf24', vScale: 1.0, tOverride: tempC },
    { id: 'FS', label: 'FS (Fast N / Slow P)', color: '#c084fc', vScale: 1.0, tOverride: tempC },
  ];

  return specs.map((sp) => {
    const cVdd = Number((nominalVdd * sp.vScale).toFixed(2));
    const cTech = buildCornerTech(tech, sp.id, sp.tOverride);
    const scaledBias = customFixedBias
      ? Object.fromEntries(
          Object.entries(customFixedBias).map(([k, v]) => [
            k,
            Number(((v / Math.max(0.1, nominalVdd)) * cVdd).toFixed(4)),
          ])
        )
      : undefined;
    const dc = runSpiceDcSweep(
      mosfets,
      nets,
      cTech,
      sweepInput,
      otherInputStates,
      cVdd,
      42,
      scaledBias,
      targetOutputNet,
      mnaOpts
    );
    const pvtStimuli: Record<string, PinStimulusConfig> = {};
    if (sweepInput) pvtStimuli[sweepInput] = { kind: 'clock' };
    if (scaledBias) {
      for (const [k, v] of Object.entries(scaledBias)) {
        if (k !== sweepInput) pvtStimuli[k] = { kind: 'dc', dcV: v };
      }
    }
    const tr = runSpiceTransient(mosfets, nets, cTech, {
      durationNs: 3.0,
      stepPs: 20,
      basePeriodNs: 2.0,
      riseTimePs: 60,
      loadCapFf,
      supplyVdd: cVdd,
      pinStimuli: pvtStimuli,
      mnaOpts,
      primaryInputOverride: sweepInput,
      primaryOutputOverride: targetOutputNet || dc.primaryOutput,
    });

    return {
      corner: sp.id,
      label: sp.label,
      color: sp.color,
      tempC: sp.tOverride,
      vddV: cVdd,
      vmV: dc.metrics.vm,
      nmlV: dc.metrics.nml,
      nmhV: dc.metrics.nmh,
      maxGain: dc.metrics.maxGain,
      tpdPs: tr.metrics.tpdPs,
      avgPowerUw: tr.metrics.avgPowerUw,
      vtcPoints: dc.points.map((pt) => ({
        vIn: pt.vIn,
        vOut: pt.nodeVoltages[dc.primaryOutput] ?? 0,
      })),
    };
  });
}

// ============================================================================
// COUPLED LATERAL & INTER-LAYER PARASITIC RC EXTRACTION (PEX)
// ============================================================================

export interface CouplingCapPair {
  netA: string;
  netB: string;
  layer: string;
  capFf: number;
  kind: 'lateral' | 'overlap';
}

export interface NetPexMetric {
  netName: string;
  groundCapFf: number;
  couplingCapFf: number;
  totalCapFf: number;
  wireResOhm: number;
  rcDelayPs: number;
}

export interface CoupledPexReport {
  pairs: CouplingCapPair[];
  netMetrics: NetPexMetric[];
  totalCouplingCapFf: number;
  worstRcNet: NetPexMetric | null;
}

/**
 * Extracts wire-to-wire lateral sidewall coupling capacitance (C_cc) and interlayer
 * overlap capacitance between distinct electrical nets, plus per-net lumped wire R & RC delay.
 */
export function extractCoupledPexReport(
  nets: ExtractedNet[],
  tech: TechFile
): CoupledPexReport {
  const epsOxFfPerUm = 0.0345; // 3.9 * eps0 = 34.5 aF/um = 0.0345 fF/um
  const lambdaUm = tech.lambdaUm;
  const routingLayers: Array<'poly' | 'metal1' | 'metal2' | 'metal3' | 'metal4' | 'metal5' | 'metal6'> = [
    'poly',
    'metal1',
    'metal2',
    'metal3',
    'metal4',
    'metal5',
    'metal6',
  ];
  const layerThicknessUm: Record<string, number> = {
    poly: 0.18,
    metal1: 0.36,
    metal2: 0.42,
    metal3: 0.55,
    metal4: 0.65,
    metal5: 0.85,
    metal6: 1.25,
  };
  const imdThicknessUm = 0.55;

  interface TaggedTile {
    netName: string;
    layer: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }

  const byLayer = new Map<string, TaggedTile[]>();
  for (const n of nets) {
    for (const t of n.tiles) {
      if (!routingLayers.includes(t.layer as typeof routingLayers[number])) continue;
      const arr = byLayer.get(t.layer) || [];
      arr.push({ netName: n.name, layer: t.layer, x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2 });
      byLayer.set(t.layer, arr);
    }
  }

  const pairMap = new Map<string, CouplingCapPair>();
  const addPairCap = (
    netA: string,
    netB: string,
    layer: string,
    capFf: number,
    kind: 'lateral' | 'overlap'
  ) => {
    if (capFf < 0.005 || netA === netB) return;
    const [a, b] = netA < netB ? [netA, netB] : [netB, netA];
    const key = `${a}|${b}|${layer}|${kind}`;
    const existing = pairMap.get(key);
    if (existing) {
      existing.capFf += capFf;
    } else {
      pairMap.set(key, { netA: a, netB: b, layer, capFf, kind });
    }
  };

  // 1. Same-layer lateral sidewall coupling (within 12λ gap)
  for (const [layer, tiles] of byLayer.entries()) {
    const tUm = layerThicknessUm[layer] ?? 0.4;
    const capLimit = Math.min(tiles.length, 320);
    for (let i = 0; i < capLimit; i++) {
      const a = tiles[i];
      for (let j = i + 1; j < capLimit; j++) {
        const b = tiles[j];
        if (a.netName === b.netName) continue;
        // Horizontal parallel run (vertical gap)
        const ovX = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
        const gapY = Math.max(a.y1 - b.y2, b.y1 - a.y2);
        if (ovX > 0 && gapY > 0 && gapY <= 12) {
          const cap = epsOxFfPerUm * ((tUm * (ovX * lambdaUm)) / (gapY * lambdaUm)) * 1.35; // +35% fringe
          addPairCap(a.netName, b.netName, layer, cap, 'lateral');
        }
        // Vertical parallel run (horizontal gap)
        const ovY = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
        const gapX = Math.max(a.x1 - b.x2, b.x1 - a.x2);
        if (ovY > 0 && gapX > 0 && gapX <= 12) {
          const cap = epsOxFfPerUm * ((tUm * (ovY * lambdaUm)) / (gapX * lambdaUm)) * 1.35;
          addPairCap(a.netName, b.netName, layer, cap, 'lateral');
        }
      }
    }
  }

  // 2. Adjacent-layer vertical overlap coupling (poly-M1, M1-M2, M2-M3, ...)
  for (let li = 0; li < routingLayers.length - 1; li++) {
    const lLo = routingLayers[li];
    const lHi = routingLayers[li + 1];
    const tilesLo = byLayer.get(lLo) || [];
    const tilesHi = byLayer.get(lHi) || [];
    if (tilesLo.length === 0 || tilesHi.length === 0) continue;
    const capLo = Math.min(tilesLo.length, 260);
    const capHi = Math.min(tilesHi.length, 260);
    for (let i = 0; i < capLo; i++) {
      const a = tilesLo[i];
      for (let j = 0; j < capHi; j++) {
        const b = tilesHi[j];
        if (a.netName === b.netName) continue;
        const ovX = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
        const ovY = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
        if (ovX > 0 && ovY > 0) {
          const areaUm2 = ovX * ovY * lambdaUm * lambdaUm;
          const cap = epsOxFfPerUm * (areaUm2 / imdThicknessUm);
          addPairCap(a.netName, b.netName, `${lLo}/${lHi}`, cap, 'overlap');
        }
      }
    }
  }

  const pairs = Array.from(pairMap.values()).sort((a, b) => b.capFf - a.capFf);
  const couplingByNet = new Map<string, number>();
  let totalCouplingCapFf = 0;
  for (const p of pairs) {
    totalCouplingCapFf += p.capFf;
    couplingByNet.set(p.netA, (couplingByNet.get(p.netA) || 0) + p.capFf);
    couplingByNet.set(p.netB, (couplingByNet.get(p.netB) || 0) + p.capFf);
  }

  const netMetrics: NetPexMetric[] = nets
    .filter((n) => !n.isGround && !n.isSupply)
    .map((n) => {
      const gCap = n.totalCapFf;
      const cCap = couplingByNet.get(n.name) || 0;
      const totCap = gCap + cCap;
      // Estimate lumped wire resistance across routing layers
      let rWire = 0;
      for (const [lid, bd] of Object.entries(n.layerBreakdown)) {
        if (!bd || bd.areaLambda2 <= 0) continue;
        const rs = tech.layers[lid as keyof typeof tech.layers]?.sheetResOhmPerSq ?? 0;
        if (rs <= 0) continue;
        // Effective squares ≈ (perim/2)^2 / (4 * area) for strip-like interconnects
        const estSq = Math.max(0.5, (bd.perimLambda * bd.perimLambda) / Math.max(4, 16 * bd.areaLambda2));
        rWire += estSq * rs;
      }
      // Elmore 0.69 * R * C delay in ps (Ohm * fF = 1e-15 s = 0.001 ps)
      const rcDelayPs = 0.69 * rWire * totCap * 0.001;
      return {
        netName: n.name,
        groundCapFf: gCap,
        couplingCapFf: cCap,
        totalCapFf: totCap,
        wireResOhm: rWire,
        rcDelayPs,
      };
    })
    .sort((a, b) => b.totalCapFf - a.totalCapFf);

  return {
    pairs: pairs.slice(0, 24),
    netMetrics,
    totalCouplingCapFf,
    worstRcNet: netMetrics[0] ?? null,
  };
}

// ============================================================================
// PELGROM MONTE CARLO MISMATCH ENGINE (WITH COMMON-CENTROID GRADIENT BONUS!)
// ============================================================================

export interface MonteCarloBin {
  xMin: number;
  xMax: number;
  count: number;
}

export interface MonteCarloReport {
  numRuns: number;
  mode: 'diff_offset' | 'switching_vm';
  metricUnit: 'mV';
  mean: number;
  sigma: number;
  threeSigma: number;
  min: number;
  max: number;
  pelgromAvtMvUm: number;
  localPelgromSigmaMv: number;
  gradientSigmaMv: number;
  centroidDistUm: number;
  isCommonCentroid: boolean;
  pairSummary: string;
  samples: number[];
  bins: MonteCarloBin[];
}

/**
 * Runs a 100-trial Pelgrom Monte Carlo statistical mismatch analysis:
 *   sigma(dVth) = A_VT / sqrt(W * L)  +  spatial oxide/doping gradient S_VT * |r_A - r_B|
 * Automatically detects Common-Centroid symmetry (ABBA / 2D Quad) where matched groups
 * share nearly identical physical centroids (< 0.25um apart), dramatically slashing offset!
 */
export function runMonteCarloMismatch(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  sweepInput: string,
  otherInputStates: Record<string, boolean>,
  vdd = 1.8,
  numRuns = 100,
  targetOutputNet?: string,
  diffPairOverride?: { posNet: string; negNet: string } | 'single',
  customFixedBias?: Record<string, number>,
  mnaOpts?: AnalogMnaOptions
): MonteCarloReport {
  // Deterministic PRNG (Mulberry32) + Box-Muller Gaussian so sweeps are reproducible & flicker-free
  let seed = 0x51a7c0de ^ (mosfets.length * 2654435761);
  const randUniform = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randNormal = () => {
    const u1 = Math.max(1e-9, randUniform());
    const u2 = randUniform();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  // Authentic process-node Pelgrom A_VT (mV*um) and gradient S_VT (mV/um)
  const id = (tech.id || '').toLowerCase();
  const avtMvUm = id.includes('45')
    ? 3.0
    : id.includes('130') || id.includes('ihp')
    ? 4.5
    : id.includes('180')
    ? 5.2
    : 6.5;
  const sVtMvPerUm = 1.6; // linear wafer/litho gradient sensitivity

  // Group transistors by (type, gateNet) to detect folded / common-centroid matched pairs (diff pairs & mirrors)
  interface MosGroup {
    key: string;
    type: 'nmos' | 'pmos';
    gateNet: string;
    totalAreaUm2: number;
    cxUm: number;
    cyUm: number;
    members: ExtractedMosfet[];
  }
  const groupMap = new Map<string, MosGroup>();
  for (const m of mosfets) {
    const key = `${m.type}:${m.gateNet}`;
    const cx = ((m.channelBbox.x1 + m.channelBbox.x2) / 2) * tech.lambdaUm;
    const cy = ((m.channelBbox.y1 + m.channelBbox.y2) / 2) * tech.lambdaUm;
    const area = Math.max(0.01, m.wUm * m.lUm);
    const existing = groupMap.get(key);
    if (existing) {
      const totA = existing.totalAreaUm2 + area;
      existing.cxUm = (existing.cxUm * existing.totalAreaUm2 + cx * area) / totA;
      existing.cyUm = (existing.cyUm * existing.totalAreaUm2 + cy * area) / totA;
      existing.totalAreaUm2 = totA;
      existing.members.push(m);
    } else {
      groupMap.set(key, {
        key,
        type: m.type,
        gateNet: m.gateNet,
        totalAreaUm2: area,
        cxUm: cx,
        cyUm: cy,
        members: [m],
      });
    }
  }
  const groups = Array.from(groupMap.values());

  // Check for a Differential Pair (honor explicit user selection first, else auto-detect same-type pair sharing tail)
  let matchedDiffPair: [MosGroup, MosGroup] | null = null;
  if (diffPairOverride && diffPairOverride !== 'single') {
    const gPos = groups.find((g) => g.gateNet === diffPairOverride.posNet);
    const gNeg = groups.find((g) => g.gateNet === diffPairOverride.negNet);
    if (gPos && gNeg && gPos.gateNet !== gNeg.gateNet) {
      matchedDiffPair = [gPos, gNeg];
    }
  } else if (diffPairOverride !== 'single') {
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const gA = groups[i];
        const gB = groups[j];
        if (gA.type !== gB.type || gA.gateNet === gB.gateNet) continue;
        const srcA = new Set(gA.members.flatMap((m) => [m.sourceNet, m.drainNet]));
        const sharesTail = gB.members.some(
          (m) =>
            (srcA.has(m.sourceNet) && m.sourceNet !== '0' && m.sourceNet !== 'VDD') ||
            (srcA.has(m.drainNet) && m.drainNet !== '0' && m.drainNet !== 'VDD')
        );
        if (sharesTail || (gA.members.length >= 2 && gB.members.length >= 2)) {
          matchedDiffPair = [gA, gB];
          break;
        }
      }
      if (matchedDiffPair) break;
    }
  }

  const samples: number[] = [];
  let mode: 'diff_offset' | 'switching_vm' = 'switching_vm';
  let localPelgromSigmaMv = 0;
  let gradientSigmaMv = 0;
  let centroidDistUm = 0;
  let isCommonCentroid = false;
  let pairSummary = '';

  if (matchedDiffPair) {
    mode = 'diff_offset';
    const [gA, gB] = matchedDiffPair;
    const effArea = Math.min(gA.totalAreaUm2, gB.totalAreaUm2);
    localPelgromSigmaMv = avtMvUm / Math.sqrt(Math.max(0.02, effArea));
    centroidDistUm = Math.hypot(gA.cxUm - gB.cxUm, gA.cyUm - gB.cyUm);
    isCommonCentroid = centroidDistUm <= tech.lambdaUm * 2.5;
    gradientSigmaMv = isCommonCentroid
      ? sVtMvPerUm * centroidDistUm * 0.25
      : sVtMvPerUm * centroidDistUm;

    // Input-referred offset V_OS = dVth + (Vov/2) * (dBeta/Beta)
    const vovMv = Math.max(150, vdd * 1000 * 0.18);
    const betaSigmaRatio = 0.018 / Math.sqrt(Math.max(0.02, effArea));
    const betaTermMv = (vovMv / 2) * betaSigmaRatio;
    const totalSigma = Math.hypot(localPelgromSigmaMv, gradientSigmaMv, betaTermMv);

    pairSummary = `${gA.type.toUpperCase()} Pair (${gA.gateNet} vs ${gB.gateNet}, ${gA.members.length}+${gB.members.length} segs)`;

    for (let k = 0; k < numRuns; k++) {
      samples.push(randNormal() * totalSigma);
    }
  } else {
    // Switching Threshold V_M Monte Carlo for CMOS gates / inverters!
    mode = 'switching_vm';
    const nomDc = runSpiceDcSweep(
      mosfets,
      nets,
      tech,
      sweepInput,
      otherInputStates,
      vdd,
      36,
      customFixedBias,
      targetOutputNet,
      mnaOpts
    );
    const nomVmMv = nomDc.metrics.vm * 1000;

    const nmosMos = mosfets.filter((m) => m.type === 'nmos');
    const pmosMos = mosfets.filter((m) => m.type === 'pmos');
    const areaN = Math.max(0.02, nmosMos.reduce((acc, m) => acc + m.wUm * m.lUm, 0));
    const areaP = Math.max(0.02, pmosMos.reduce((acc, m) => acc + m.wUm * m.lUm, 0));
    const sigN = avtMvUm / Math.sqrt(areaN);
    const sigP = (avtMvUm * 1.15) / Math.sqrt(areaP);
    localPelgromSigmaMv = Math.hypot(sigN, sigP) * 0.58;

    const cN =
      nmosMos.length > 0
        ? {
            x:
              (nmosMos.reduce((s, m) => s + (m.channelBbox.x1 + m.channelBbox.x2) / 2, 0) /
                nmosMos.length) *
              tech.lambdaUm,
            y:
              (nmosMos.reduce((s, m) => s + (m.channelBbox.y1 + m.channelBbox.y2) / 2, 0) /
                nmosMos.length) *
              tech.lambdaUm,
          }
        : { x: 0, y: 0 };
    const cP =
      pmosMos.length > 0
        ? {
            x:
              (pmosMos.reduce((s, m) => s + (m.channelBbox.x1 + m.channelBbox.x2) / 2, 0) /
                pmosMos.length) *
              tech.lambdaUm,
            y:
              (pmosMos.reduce((s, m) => s + (m.channelBbox.y1 + m.channelBbox.y2) / 2, 0) /
                pmosMos.length) *
              tech.lambdaUm,
          }
        : cN;

    centroidDistUm = Math.hypot(cN.x - cP.x, cN.y - cP.y);
    isCommonCentroid = centroidDistUm <= tech.lambdaUm * 2.5;
    gradientSigmaMv = sVtMvPerUm * centroidDistUm * 0.35;
    const totalSigma = Math.hypot(localPelgromSigmaMv, gradientSigmaMv);
    pairSummary = `CMOS Switching Threshold VM (${nmosMos.length}N / ${pmosMos.length}P)`;

    for (let k = 0; k < numRuns; k++) {
      samples.push(nomVmMv + randNormal() * totalSigma);
    }
  }

  const mean = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
  const variance =
    samples.reduce((acc, x) => acc + (x - mean) * (x - mean), 0) /
    Math.max(1, samples.length - 1);
  const sigma = Math.sqrt(variance);
  const min = Math.min(...samples);
  const max = Math.max(...samples);

  // Build 12 clean histogram bins
  const binCount = 12;
  const span = Math.max(1e-3, max - min);
  const step = span / binCount;
  const bins: MonteCarloBin[] = Array.from({ length: binCount }, (_, i) => ({
    xMin: min + i * step,
    xMax: min + (i + 1) * step,
    count: 0,
  }));
  for (const s of samples) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((s - min) / step)));
    bins[idx].count++;
  }

  return {
    numRuns,
    mode,
    metricUnit: 'mV',
    mean,
    sigma,
    threeSigma: 3 * sigma,
    min,
    max,
    pelgromAvtMvUm: avtMvUm,
    localPelgromSigmaMv,
    gradientSigmaMv,
    centroidDistUm,
    isCommonCentroid,
    pairSummary,
    samples,
    bins,
  };
}

