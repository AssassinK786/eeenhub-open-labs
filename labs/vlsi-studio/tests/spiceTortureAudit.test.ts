/**
 * Adversarial SPICE Physics, Cross-Mode Consistency & Torture Audit Suite
 *
 * Designed to catch REAL subtle engineering bugs that happy-path unit tests miss:
 *   Suite 1: Analytical Closed-Form Physics Benchmarks (R-Divider, RC LPF, Thermal 4kTR Noise, CS Amp)
 *   Suite 2: Cross-Mode Self-Consistency Laws (.OP == .DC, .OP == .TRAN(t=0), dVout/dVin == Av_AC, KCL)
 *   Suite 3: Universal MOSFET Operating Region Physics Laws across EVERY cell & truth-table state
 *   Suite 4: Floating Layout Junk Immunity (Poly/M1/M2/Diff/NWell) across ALL 9 SPICE modes
 *   Suite 5: Physical Monotonicity & Symmetry Laws (C_load, PVT corners, Temp, W-scaling, Diff phase flip)
 *   Suite 6: Exhaustive Sweep of ALL Built-In Digital & Analog Cells x ALL 9 SPICE Modes
 *   Suite 7: Adversarial Broken / Half-Drawn Beginner Circuits (floating gate, open drain, shorts, weird names)
 *
 * Run via: npm run verify:spice-torture
 */

import ngspiceFactory from '@o.z/ngspice-wasm';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { BUILTIN_SUBCIRCUITS } from '../src/data/standardCellLibrary';
import { TEXTBOOK_SHOWCASE_CELLS } from '../src/data/showcaseLayouts';
import { TECH_PRESETS } from '../src/data/defaultTech';
import { extractLayout } from '../src/engine/extractor';
import { flattenHierarchy } from '../src/engine/hierarchyEngine';
import {
  classifyCircuitNets,
  detectAnalogTestbenchPreset,
  runMonteCarloMismatch,
  runPvtCornerAnalysis,
  runSpiceAcBodeAnalysis,
  runSpiceDcSweep,
  runSpiceTransient,
  solveAnalogDcOp,
} from '../src/engine/spiceSimulator';
import {
  runSpiceNoiseAnalysis,
  runSpiceRfNetworkAnalysis,
} from '../src/engine/rfNoiseEngine';
import {
  NgspiceFactory,
  runNgspiceAcBode,
  runNgspiceDcOp,
  runNgspiceDcSweep,
  runNgspiceMonteCarlo,
  runNgspiceNoise,
  runNgspicePvtCorners,
  runNgspiceRfNetwork,
  runNgspiceTransient,
} from '../src/engine/ngspiceCore';
import { ExtractedMosfet, ExtractedNet, ExtractedPassive, LayoutBox, LayoutLabel } from '../src/types/vlsi';

const factory = ngspiceFactory as unknown as NgspiceFactory;
const sky130 = TECH_PRESETS.find((t) => t.id === 'sky130') || TECH_PRESETS[0];

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(cond: boolean, name: string, detail?: string) {
  if (cond) {
    passed++;
  } else {
    failed++;
    const msg = `FAIL: ${name}${detail ? ` — ${detail}` : ''}`;
    failures.push(msg);
    console.error(`  [X] ${msg}`);
  }
}

function hasNoNaN(obj: unknown, path = 'root', depth = 0): string | null {
  if (depth > 8 || obj === null || obj === undefined) return null;
  if (typeof obj === 'number') {
    return Number.isNaN(obj) || !Number.isFinite(obj) ? `${path}=${obj}` : null;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < Math.min(obj.length, 400); i++) {
      const bad = hasNoNaN(obj[i], `${path}[${i}]`, depth + 1);
      if (bad) return bad;
    }
    return null;
  }
  if (typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (k === 'netlist' || k === 'log' || k === 'tiles') continue;
      const bad = hasNoNaN(v, `${path}.${k}`, depth + 1);
      if (bad) return bad;
    }
  }
  return null;
}

function mkNet(name: string, opts: { isGround?: boolean; isSupply?: boolean; capFf?: number } = {}): ExtractedNet {
  return {
    id: `n_${name}`,
    name,
    isGround: Boolean(opts.isGround),
    isSupply: Boolean(opts.isSupply),
    totalCapFf: opts.capFf ?? 0,
    tiles: [],
    layerBreakdown: {},
    connectedTerminals: [],
  };
}

function mkPassive(id: string, kind: 'res' | 'cap', netA: string, netB: string, valueSi: number): ExtractedPassive {
  return {
    id,
    kind,
    subKind: kind === 'res' ? 'poly_res' : 'mim_cap',
    netA,
    netB,
    valueSi,
    displayValue: kind === 'res' ? `${valueSi} Ω` : `${(valueSi * 1e15).toFixed(1)} fF`,
    bbox: { x1: 0, y1: 0, x2: 10, y2: 10 },
  };
}

function assertMosRegionPhysics(
  label: string,
  mosfets: ExtractedMosfet[],
  op: { mosfetOps: Record<string, { region: string; vgs: number; vds: number; vth: number; vdsat?: number; vov?: number; idUa: number }> }
) {
  for (const m of mosfets) {
    const mop = op.mosfetOps[m.id];
    if (!mop) {
      check(false, `${label}: missing OP entry for ${m.id}`);
      continue;
    }
    // Signed gate-drive in turn-on direction (+Vgs for NMOS, -Vgs = Vsg for PMOS)
    const vgsOn = m.type === 'nmos' ? mop.vgs : -mop.vgs;
    const absVds = Math.abs(mop.vds);
    const absVth = Math.abs(mop.vth);
    const vdsat = Math.abs(mop.vdsat ?? Math.max(0.03, Math.max(0, vgsOn - absVth)));

    // Law A: Strong inversion (vgsOn >= |Vth| + 50mV) MUST NEVER be CUTOFF!
    if (vgsOn >= absVth + 0.05) {
      check(
        mop.region !== 'CUTOFF',
        `${label} ${m.id}: strong inversion (vgsOn=${vgsOn.toFixed(2)} >= |Vth|=${absVth.toFixed(2)}) is NOT CUTOFF`,
        `region=${mop.region}, Vds=${absVds.toFixed(3)}V, Id=${mop.idUa}uA`
      );
      if (absVds < 0.01) {
        check(
          mop.region === 'LINEAR',
          `${label} ${m.id}: strong inversion + Vds≈0 MUST be LINEAR (deep triode)`,
          `region=${mop.region}, Vgs=${mop.vgs}V, Vds=${mop.vds}V`
        );
      } else if (absVds > Math.max(0.08, vdsat * 1.25)) {
        check(
          mop.region === 'SATURATION',
          `${label} ${m.id}: strong inversion + Vds>Vdsat MUST be SATURATION`,
          `region=${mop.region}, Vds=${absVds.toFixed(3)}V, Vdsat=${vdsat.toFixed(3)}V`
        );
      }
    }

    // Law B: Reverse-biased or zero gate drive (vgsOn < 0.05V) MUST ALWAYS be CUTOFF (and Vov < 0)!
    if (vgsOn < 0.05) {
      check(
        mop.region === 'CUTOFF' && (mop.vov === undefined || mop.vov < 0),
        `${label} ${m.id}: vgsOn<0.05V (${vgsOn.toFixed(3)}V) MUST be CUTOFF with Vov<0`,
        `region=${mop.region}, Vgs=${mop.vgs}V, Vov=${mop.vov}V`
      );
    }
  }
}

async function main() {
  console.log('=== ADVERSARIAL SPICE PHYSICS, INVARIANT & TORTURE AUDIT ===\n');

  // =========================================================================
  // SUITE 1: ANALYTICAL CLOSED-FORM PHYSICS BENCHMARKS
  // =========================================================================
  console.log('--- Suite 1: Analytical Closed-Form Benchmarks (R-Divider, RC LPF, 4kTR Noise, CS Amp) ---');

  // 1A. Pure Voltage Divider: R1=10k (IN->OUT), R2=20k (OUT->0) => Vout = (2/3)*Vin
  {
    const nets = [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('IN'), mkNet('OUT')];
    const passives = [mkPassive('R1', 'res', 'IN', 'OUT', 10_000), mkPassive('R2', 'res', 'OUT', '0', 20_000)];
    const mnaPassives = passives.map((p) => ({ id: p.id, kind: p.kind, nodeA: p.netA, nodeB: p.netB, value: p.valueSi }));

    const ngOp = await runNgspiceDcOp(factory, {
      mosfets: [],
      nets,
      passives,
      tech: sky130,
      fixedInputs: { IN: 1.8 },
      vddVoltage: 1.8,
      loadCapFf: 0,
      primaryOutNet: 'OUT',
    });
    check(
      Math.abs((ngOp.nodeVoltages['OUT'] ?? 0) - 1.2) < 0.002,
      '1A BSIM4 Voltage Divider .OP exact 1.200V',
      `V(OUT)=${ngOp.nodeVoltages['OUT']}V`
    );

    const ngDc = await runNgspiceDcSweep(factory, {
      mosfets: [],
      nets,
      passives,
      tech: sky130,
      sweepInput: 'IN',
      primaryOutput: 'OUT',
      fixedInputs: {},
      vddVoltage: 1.8,
      steps: 36,
    });
    const midPt = ngDc.points[Math.floor(ngDc.points.length / 2)];
    check(
      Math.abs(midPt.gain - 2 / 3) < 0.015,
      '1A BSIM4 Voltage Divider .DC slope == 0.667',
      `gain=${midPt.gain}`
    );

    const fastOp = solveAnalogDcOp([], nets, sky130, { IN: 1.8 }, 1.8, 0, undefined, { passives: mnaPassives });
    check(
      Math.abs((fastOp.nodeVoltages['OUT'] ?? 0) - 1.2) < 0.005,
      '1A Quick Preview Voltage Divider .OP exact 1.200V',
      `V(OUT)=${fastOp.nodeVoltages['OUT']}V`
    );
  }

  // 1B. Pure RC Low-Pass Filter: R=10k, C=1.59155pF => f_c = 10.00 MHz, tau = 15.9155 ns
  {
    const R = 10_000;
    const C = 1 / (2 * Math.PI * 10e6 * R); // 1.591549e-12 F
    const tauNs = R * C * 1e9; // 15.9155 ns
    const nets = [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('IN'), mkNet('OUT')];
    const passives = [mkPassive('R1', 'res', 'IN', 'OUT', R), mkPassive('C1', 'cap', 'OUT', '0', C)];
    const mnaPassives = passives.map((p) => ({ id: p.id, kind: p.kind, nodeA: p.netA, nodeB: p.netB, value: p.valueSi }));

    const ngAc = await runNgspiceAcBode(factory, {
      mosfets: [],
      nets,
      passives,
      tech: sky130,
      acInput: 'IN',
      acOutput: 'OUT',
      fixedInputs: { IN: 0 },
      vddVoltage: 1.8,
      loadCapFf: 0,
    });
    check(
      Math.abs(ngAc.metrics.dcGainDb) < 0.05 &&
        ngAc.metrics.postBw3dBMHz !== null &&
        Math.abs(ngAc.metrics.postBw3dBMHz - 10.0) < 0.35,
      '1B BSIM4 RC LPF .AC f_-3dB == 10.00 MHz (±3.5%)',
      `Av0=${ngAc.metrics.dcGainDb}dB, fc=${ngAc.metrics.postBw3dBMHz}MHz`
    );

    // Check -45 deg phase at 10 MHz and -20 dB/dec roll-off slope between 100 MHz and 1 GHz
    const pt10M = ngAc.points.reduce((best, p) =>
      Math.abs(p.freqMHz - 10) < Math.abs(best.freqMHz - 10) ? p : best
    );
    const pt100M = ngAc.points.reduce((best, p) =>
      Math.abs(p.freqMHz - 100) < Math.abs(best.freqMHz - 100) ? p : best
    );
    const pt1G = ngAc.points.reduce((best, p) =>
      Math.abs(p.freqMHz - 1000) < Math.abs(best.freqMHz - 1000) ? p : best
    );
    const slope = (pt1G.postMagDb - pt100M.postMagDb) / Math.log10(pt1G.freqHz / pt100M.freqHz);
    check(
      Math.abs(pt10M.postPhaseDeg - -45) < 5 && Math.abs(slope - -20) < 0.8,
      '1B BSIM4 RC LPF phase at fc ≈ -45° & roll-off ≈ -20 dB/dec',
      `ph(${pt10M.freqMHz.toFixed(2)}MHz)=${pt10M.postPhaseDeg}°, slope=${slope.toFixed(2)} dB/dec`
    );

    // Step response at t = td + tau should be 1.8 * (1 - e^-1) = 1.1378V
    const tdNs = 1.0;
    const ngTr = await runNgspiceTransient(factory, {
      mosfets: [],
      nets,
      passives,
      tech: sky130,
      config: {
        durationNs: 60,
        stepPs: 100,
        basePeriodNs: 40,
        riseTimePs: 20,
        loadCapFf: 0,
        supplyVdd: 1.8,
        pinStimuli: { IN: { kind: 'unit_step', stepDelayNs: tdNs } },
        primaryInputOverride: 'IN',
        primaryOutputOverride: 'OUT',
      },
    });
    const ptTau = ngTr.points.reduce((best, p) =>
      Math.abs(p.timeNs - (tdNs + tauNs)) < Math.abs(best.timeNs - (tdNs + tauNs)) ? p : best
    );
    const expectedV = 1.8 * (1 - Math.exp(-1));
    check(
      Math.abs((ngTr.points[0]?.nodeVoltages['OUT'] ?? 9) - 0) < 0.01 &&
        Math.abs((ptTau.nodeVoltages['OUT'] ?? 0) - expectedV) < 0.04,
      '1B BSIM4 RC LPF .TRAN step response hits 63.2% at t = td + RC',
      `V(0)=${ngTr.points[0]?.nodeVoltages['OUT']}V, V(td+τ)=${ptTau.nodeVoltages['OUT']}V (exact ${expectedV.toFixed(4)}V)`
    );

    const fastAc = runSpiceAcBodeAnalysis([], nets, sky130, 'IN', {}, 1.8, 0, 84, { IN: 0 }, 'OUT', { passives: mnaPassives });
    check(
      fastAc.metrics.postBw3dBMHz !== null && Math.abs(fastAc.metrics.postBw3dBMHz - 10.0) < 0.6,
      '1B Quick Preview RC LPF .AC f_-3dB == 10.00 MHz (±6%)',
      `fc=${fastAc.metrics.postBw3dBMHz}MHz`
    );
  }

  // 1C. Johnson-Nyquist Thermal Noise of R = 10 kOhm @ 27°C => sqrt(4*k*T*R) = 12.874 nV/rtHz
  {
    const nets = [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('IN'), mkNet('OUT')];
    const passives = [mkPassive('R1', 'res', 'IN', 'OUT', 10_000)];
    const noiseRes = await runNgspiceNoise(factory, {
      mosfets: [],
      nets,
      passives,
      tech: sky130,
      port1: 'IN',
      port2: 'OUT',
      fixedInputs: { IN: 0 },
      vddVoltage: 1.8,
      sourceResOhm: 0,
      tempC: 27,
      loadCapFf: 0,
    });
    const exactNv = Math.sqrt(4 * 1.380649e-23 * 300.15 * 10_000) * 1e9; // 12.874 nV/rtHz
    const midNoise = noiseRes.points[Math.floor(noiseRes.points.length / 2)]?.vOutTotalNvRtHz ?? 0;
    check(
      Math.abs(midNoise - exactNv) / exactNv < 0.03,
      '1C BSIM4 .NOISE Johnson-Nyquist sqrt(4kTR) exact within 3%',
      `measured=${midNoise.toFixed(3)} nV/√Hz vs exact=${exactNv.toFixed(3)} nV/√Hz`
    );
  }

  // 1D. Hybrid Common-Source NMOS Amp with Poly Resistor Load R_D = 10k: Av_AC == gm * (R_D || ro)
  {
    const nets = [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('IN'), mkNet('OUT')];
    const mosfets: ExtractedMosfet[] = [
      {
        id: 'M1',
        type: 'nmos',
        modelName: 'NMOS',
        gateNet: 'IN',
        drainNet: 'OUT',
        sourceNet: '0',
        bulkNet: '0',
        wUm: 1.5,
        lUm: 0.3,
        adUm2: 0.45,
        asUm2: 0.45,
        pdUm: 3.6,
        psUm: 3.6,
        channelBbox: { x1: 10, y1: 10, x2: 14, y2: 30 },
      },
    ];
    const passives = [mkPassive('RD', 'res', 'VDD', 'OUT', 10_000)];
    const op = await runNgspiceDcOp(factory, {
      mosfets,
      nets,
      passives,
      tech: sky130,
      fixedInputs: { IN: 0.65 },
      vddVoltage: 1.8,
      loadCapFf: 10,
      primaryOutNet: 'OUT',
    });
    const ac = await runNgspiceAcBode(factory, {
      mosfets,
      nets,
      passives,
      tech: sky130,
      acInput: 'IN',
      acOutput: 'OUT',
      fixedInputs: { IN: 0.65 },
      vddVoltage: 1.8,
      loadCapFf: 10,
    });
    const m1 = op.mosfetOps['M1'];
    const gmS = (m1?.gmUs ?? 0) * 1e-6;
    const gdsS = (m1?.gdsUs ?? 0) * 1e-6;
    const rEff = 1 / (1 / 10_000 + gdsS);
    const avTheory = gmS * rEff;
    const avMeas = Math.pow(10, ac.metrics.dcGainDb / 20);
    const relErr = Math.abs(avMeas - avTheory) / Math.max(0.01, avTheory);
    check(
      m1?.region === 'SATURATION' && relErr < 0.05,
      '1D Hybrid CS Amp (MOSFET + R_D): BSIM4 .AC gain matches .OP gm*(RD||ro) within 5%',
      `region=${m1?.region}, theory=${avTheory.toFixed(3)}V/V vs AC=${avMeas.toFixed(3)}V/V (err=${(relErr * 100).toFixed(2)}%)`
    );
  }

  // =========================================================================
  // SUITE 2: CROSS-MODE SELF-CONSISTENCY LAWS (.OP == .DC == .TRAN(t=0), dV/dV == Av, KCL)
  // =========================================================================
  console.log('--- Suite 2: Cross-Mode Consistency (.OP ↔ .DC ↔ .AC ↔ .TRAN + KCL) ---');

  const invCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter')!;
  const invEx = extractLayout(invCell.boxes, invCell.labels, sky130);
  const nandCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_nand2')!;
  const nandEx = extractLayout(nandCell.boxes, nandCell.labels, sky130);
  const norCell = BUILTIN_SUBCIRCUITS.find((c) => c.id === 'std-nor2')!;
  const norEx = extractLayout(norCell.boxes, norCell.labels, sky130);
  const opAmpCell = TEXTBOOK_SHOWCASE_CELLS.find((c) => c.id === 'miller_opamp_2stg')!;
  const opAmpEx = extractLayout(opAmpCell.boxes, opAmpCell.labels, sky130);
  const opAmpPreset = detectAnalogTestbenchPreset(opAmpEx.mosfets, opAmpEx.nets, sky130, 1.8);
  const opAmpBias: Record<string, number> = {};
  for (const [k, s] of Object.entries(opAmpPreset.defaultStimuli)) {
    if (s.kind === 'dc' || s.kind === 'sine') opAmpBias[k] = s.dcV ?? 0.9;
  }

  // 2A. .OP == .DC across 5 bias points + KCL on CMOS Inverter
  {
    const dcInv = await runNgspiceDcSweep(factory, {
      mosfets: invEx.mosfets,
      nets: invEx.nets,
      tech: sky130,
      sweepInput: 'IN',
      primaryOutput: 'OUT',
      fixedInputs: {},
      vddVoltage: 1.8,
      steps: 90,
    });
    for (const vTest of [0, 0.4, 0.8, 1.2, 1.8]) {
      const opPt = await runNgspiceDcOp(factory, {
        mosfets: invEx.mosfets,
        nets: invEx.nets,
        tech: sky130,
        fixedInputs: { IN: vTest },
        vddVoltage: 1.8,
        loadCapFf: 10,
        primaryOutNet: 'OUT',
      });
      const dcNear = dcInv.points.reduce((best, p) =>
        Math.abs(p.vIn - vTest) < Math.abs(best.vIn - vTest) ? p : best
      );
      const diffV = Math.abs((opPt.nodeVoltages['OUT'] ?? 0) - (dcNear.nodeVoltages['OUT'] ?? 0));
      check(
        diffV < 0.015,
        `2A Inv .OP == .DC at Vin=${vTest}V`,
        `OP=${opPt.nodeVoltages['OUT']}V vs DC(${dcNear.vIn}V)=${dcNear.nodeVoltages['OUT']}V`
      );
      // KCL: |Id_NMOS - Id_PMOS| <= max(0.5uA, 2% of Id)
      const nId = opPt.mosfetOps[invEx.mosfets.find((m) => m.type === 'nmos')!.id]?.idUa ?? 0;
      const pId = opPt.mosfetOps[invEx.mosfets.find((m) => m.type === 'pmos')!.id]?.idUa ?? 0;
      check(
        Math.abs(nId - pId) <= Math.max(0.5, 0.02 * Math.max(nId, pId)),
        `2A Inv KCL Id(NMOS) == Id(PMOS) at Vin=${vTest}V`,
        `Id_N=${nId}uA, Id_P=${pId}uA`
      );
    }

    // 2B. .OP == .TRAN(t=0) (no fake uic startup!) on Inverter AND Miller Op-Amp
    const invOp0 = await runNgspiceDcOp(factory, {
      mosfets: invEx.mosfets,
      nets: invEx.nets,
      tech: sky130,
      fixedInputs: { IN: 0 },
      vddVoltage: 1.8,
      loadCapFf: 10,
      primaryOutNet: 'OUT',
    });
    const invTr = await runNgspiceTransient(factory, {
      mosfets: invEx.mosfets,
      nets: invEx.nets,
      tech: sky130,
      config: {
        durationNs: 2.5,
        stepPs: 5,
        basePeriodNs: 2.0,
        riseTimePs: 20,
        loadCapFf: 10,
        supplyVdd: 1.8,
      },
    });
    check(
      Math.abs((invTr.points[0]?.nodeVoltages['OUT'] ?? 0) - (invOp0.nodeVoltages['OUT'] ?? 1.8)) < 0.005 &&
        (invTr.points[0]?.iddUa ?? 999) < 10,
      '2B Inv .TRAN(t=0) matches .OP exactly (no uic 0V Dirac spike)',
      `Vout(0)=${invTr.points[0]?.nodeVoltages['OUT']}V vs OP=${invOp0.nodeVoltages['OUT']}V, Idd(0)=${invTr.points[0]?.iddUa}uA`
    );

    const opAmpOp = await runNgspiceDcOp(factory, {
      mosfets: opAmpEx.mosfets,
      nets: opAmpEx.nets,
      passives: opAmpEx.passives,
      tech: sky130,
      fixedInputs: opAmpBias,
      vddVoltage: 1.8,
      loadCapFf: 50,
      primaryOutNet: 'VOUT',
      mnaOpts: { passives: opAmpPreset.defaultPassives },
    });
    const opAmpTr = await runNgspiceTransient(factory, {
      mosfets: opAmpEx.mosfets,
      nets: opAmpEx.nets,
      passives: opAmpEx.passives,
      tech: sky130,
      config: {
        durationNs: 100,
        stepPs: 250,
        basePeriodNs: 100,
        riseTimePs: 50,
        loadCapFf: 50,
        supplyVdd: 1.8,
        pinStimuli: opAmpPreset.defaultStimuli,
        mnaOpts: { passives: opAmpPreset.defaultPassives },
        primaryInputOverride: opAmpPreset.primaryIn,
        primaryOutputOverride: opAmpPreset.primaryOut,
      },
    });
    check(
      Math.abs((opAmpTr.points[0]?.nodeVoltages['VOUT'] ?? 0) - (opAmpOp.nodeVoltages['VOUT'] ?? 0)) < 0.015,
      '2B Miller Op-Amp .TRAN(t=0) matches .OP VOUT within 15 mV',
      `TRAN(0)=${opAmpTr.points[0]?.nodeVoltages['VOUT']}V vs OP=${opAmpOp.nodeVoltages['VOUT']}V`
    );

    // 2C. .DC peak slope == .AC DC gain on Inverter at Vm
    const invAc = await runNgspiceAcBode(factory, {
      mosfets: invEx.mosfets,
      nets: invEx.nets,
      tech: sky130,
      acInput: 'IN',
      acOutput: 'OUT',
      fixedInputs: { IN: dcInv.metrics.vm },
      vddVoltage: 1.8,
      loadCapFf: 10,
    });
    const acGainLin = Math.pow(10, invAc.metrics.dcGainDb / 20);
    const dcMaxGain = dcInv.metrics.maxGain;
    const gainRelDiff = Math.abs(acGainLin - dcMaxGain) / Math.max(1, acGainLin);
    check(
      gainRelDiff < 0.15,
      '2C Inv .DC max |dVout/dVin| matches .AC DC Gain within 15%',
      `DC_max=${dcMaxGain} V/V vs AC_Av0=${acGainLin.toFixed(2)} V/V (${invAc.metrics.dcGainDb} dB)`
    );
  }

  // =========================================================================
  // SUITE 3: UNIVERSAL MOSFET REGION PHYSICS & TRUTH-TABLE LAWS
  // =========================================================================
  console.log('--- Suite 3: Universal MOSFET Operating Region & Truth-Table Laws ---');

  // 3A. CMOS NAND2 all 4 truth states (BSIM4 + Quick Preview)
  const nandTruth: Array<[number, number, number]> = [
    [0, 0, 1],
    [0, 1, 1],
    [1, 0, 1],
    [1, 1, 0],
  ];
  for (const [a, b, expY] of nandTruth) {
    const fixed = { A: a * 1.8, B: b * 1.8 };
    const ngOp = await runNgspiceDcOp(factory, {
      mosfets: nandEx.mosfets,
      nets: nandEx.nets,
      tech: sky130,
      fixedInputs: fixed,
      vddVoltage: 1.8,
      loadCapFf: 10,
      primaryOutNet: 'Y',
    });
    const yV = ngOp.nodeVoltages['Y'] ?? -1;
    check(
      expY === 1 ? yV > 1.7 : yV < 0.1,
      `3A NAND2 BSIM4 truth (${a},${b}) -> Y=${expY}`,
      `V(Y)=${yV.toFixed(4)}V`
    );
    assertMosRegionPhysics(`3A NAND2(${a},${b}) BSIM4`, nandEx.mosfets, ngOp);

    const fOp = solveAnalogDcOp(nandEx.mosfets, nandEx.nets, sky130, fixed, 1.8, 10);
    const fyV = fOp.nodeVoltages['Y'] ?? -1;
    check(
      expY === 1 ? fyV > 1.7 : fyV < 0.1,
      `3A NAND2 Quick Preview truth (${a},${b}) -> Y=${expY}`,
      `V(Y)=${fyV.toFixed(4)}V`
    );
    assertMosRegionPhysics(`3A NAND2(${a},${b}) Quick`, nandEx.mosfets, fOp);
  }

  // 3B. CMOS NOR2 all 4 truth states (BSIM4 + Quick Preview)
  const norTruth: Array<[number, number, number]> = [
    [0, 0, 1],
    [0, 1, 0],
    [1, 0, 0],
    [1, 1, 0],
  ];
  for (const [a, b, expY] of norTruth) {
    const fixed = { A: a * 1.8, B: b * 1.8 };
    const ngOp = await runNgspiceDcOp(factory, {
      mosfets: norEx.mosfets,
      nets: norEx.nets,
      tech: sky130,
      fixedInputs: fixed,
      vddVoltage: 1.8,
      loadCapFf: 10,
      primaryOutNet: 'Y',
    });
    const yV = ngOp.nodeVoltages['Y'] ?? -1;
    check(
      expY === 1 ? yV > 1.7 : yV < 0.1,
      `3B NOR2 BSIM4 truth (${a},${b}) -> Y=${expY}`,
      `V(Y)=${yV.toFixed(4)}V`
    );
    assertMosRegionPhysics(`3B NOR2(${a},${b}) BSIM4`, norEx.mosfets, ngOp);
  }

  // 3C. Analog Current Mirror 1:2 ratio & saturation check
  {
    const cmCell = TEXTBOOK_SHOWCASE_CELLS.find((c) => c.id === 'current_mirror_1to2')!;
    const cmEx = extractLayout(cmCell.boxes, cmCell.labels, sky130);
    const cmPreset = detectAnalogTestbenchPreset(cmEx.mosfets, cmEx.nets, sky130, 1.8);
    const cmOp = await runNgspiceDcOp(factory, {
      mosfets: cmEx.mosfets,
      nets: cmEx.nets,
      tech: sky130,
      fixedInputs: {},
      vddVoltage: 1.8,
      loadCapFf: 10,
      primaryOutNet: cmPreset.primaryOut,
      mnaOpts: {
        currentSources: [{ node: cmPreset.primaryIn, currentAmps: 40e-6 }],
        externalVddLoads: cmPreset.defaultVddLoads,
      },
    });
    assertMosRegionPhysics('3C Current Mirror BSIM4', cmEx.mosfets, cmOp);
    const refMos = cmEx.mosfets.filter((m) => m.drainNet === cmPreset.primaryIn || m.sourceNet === cmPreset.primaryIn);
    const outMos = cmEx.mosfets.filter((m) => m.drainNet === cmPreset.primaryOut || m.sourceNet === cmPreset.primaryOut);
    const iRef = refMos.reduce((s, m) => s + (cmOp.mosfetOps[m.id]?.idUa ?? 0), 0);
    const iOut = outMos.reduce((s, m) => s + (cmOp.mosfetOps[m.id]?.idUa ?? 0), 0);
    const ratio = iRef > 1 ? iOut / iRef : 0;
    check(
      ratio >= 1.5 && ratio <= 2.5,
      '3C Current Mirror 1:2 BSIM4 mirrors ~2x current',
      `I_REF=${iRef.toFixed(1)}uA, I_OUT=${iOut.toFixed(1)}uA, ratio=${ratio.toFixed(2)}x`
    );
  }

  // 3D. Miller Op-Amp & 5T OTA region laws
  {
    const otaCell = TEXTBOOK_SHOWCASE_CELLS.find((c) => c.id === 'ota_5t_diff')!;
    const otaEx = extractLayout(otaCell.boxes, otaCell.labels, sky130);
    const otaPreset = detectAnalogTestbenchPreset(otaEx.mosfets, otaEx.nets, sky130, 1.8);
    const otaBias: Record<string, number> = {};
    for (const [k, s] of Object.entries(otaPreset.defaultStimuli)) {
      if (s.kind === 'dc' || s.kind === 'sine') otaBias[k] = s.dcV ?? 0.9;
    }
    const otaOp = await runNgspiceDcOp(factory, {
      mosfets: otaEx.mosfets,
      nets: otaEx.nets,
      tech: sky130,
      fixedInputs: otaBias,
      vddVoltage: 1.8,
      loadCapFf: 50,
      primaryOutNet: otaPreset.primaryOut,
    });
    assertMosRegionPhysics('3D 5T OTA BSIM4', otaEx.mosfets, otaOp);
  }

  // 3E. CMOS Transmission Gate: reverse-biased OFF (NMOS Vgs=-0.6V, PMOS Vgs=+0.6V) & deep-triode ON
  {
    const tgCell = BUILTIN_SUBCIRCUITS.find((c) => c.id === 'std-tgate')!;
    const tgEx = extractLayout(tgCell.boxes, tgCell.labels, sky130);
    // Reverse-biased OFF state: EN=0, ENB=1.8, IN=1.2V, OUT=0.6V -> BOTH NMOS (Vgs=-0.6V) & PMOS (Vgs=+0.6V) MUST be CUTOFF!
    const tgOffNg = await runNgspiceDcOp(factory, {
      mosfets: tgEx.mosfets,
      nets: tgEx.nets,
      tech: sky130,
      fixedInputs: { EN: 0, ENB: 1.8, IN: 1.2, OUT: 0.6 },
      vddVoltage: 1.8,
      loadCapFf: 10,
      primaryOutNet: 'OUT',
    });
    assertMosRegionPhysics('3E TGATE Reverse-Biased OFF BSIM4', tgEx.mosfets, tgOffNg);
    for (const m of tgEx.mosfets) {
      check(
        tgOffNg.mosfetOps[m.id]?.region === 'CUTOFF',
        `3E TGATE OFF BSIM4 ${m.id} (${m.type}) strictly CUTOFF`,
        `region=${tgOffNg.mosfetOps[m.id]?.region}, Vgs=${tgOffNg.mosfetOps[m.id]?.vgs}V, Vov=${tgOffNg.mosfetOps[m.id]?.vov}V`
      );
    }

    const tgOffFast = solveAnalogDcOp(tgEx.mosfets, tgEx.nets, sky130, { EN: 0, ENB: 1.8, IN: 1.2, OUT: 0.6 }, 1.8, 10);
    assertMosRegionPhysics('3E TGATE Reverse-Biased OFF Quick', tgEx.mosfets, tgOffFast);

    // Conducting ON state: EN=1.8, ENB=0, IN=0.9V -> OUT≈0.9V, BOTH devices deep LINEAR!
    const tgOnNg = await runNgspiceDcOp(factory, {
      mosfets: tgEx.mosfets,
      nets: tgEx.nets,
      tech: sky130,
      fixedInputs: { EN: 1.8, ENB: 0, IN: 0.9 },
      vddVoltage: 1.8,
      loadCapFf: 10,
      primaryOutNet: 'OUT',
    });
    check(
      Math.abs((tgOnNg.nodeVoltages['OUT'] ?? 0) - 0.9) < 0.02,
      '3E TGATE ON BSIM4 passes IN=0.9V to OUT=0.9V',
      `V(OUT)=${tgOnNg.nodeVoltages['OUT']}V`
    );
    assertMosRegionPhysics('3E TGATE ON BSIM4', tgEx.mosfets, tgOnNg);
  }

  // =========================================================================
  // SUITE 4: FLOATING LAYOUT JUNK IMMUNITY ACROSS ALL 9 CIRCUIT SPICE MODES
  // =========================================================================
  console.log('--- Suite 4: Floating Junk Immunity (Poly/M1/M2/Diff/NWell) x ALL 9 Modes ---');
  {
    const junkBoxes: LayoutBox[] = [
      ...invCell.boxes,
      { id: 'junk-poly', layer: 'poly', x1: 90, y1: 5, x2: 120, y2: 45 },
      { id: 'junk-m1', layer: 'metal1', x1: 135, y1: 5, x2: 165, y2: 35 },
      { id: 'junk-m2', layer: 'metal2', x1: 175, y1: 5, x2: 205, y2: 35 },
      { id: 'junk-ndiff', layer: 'ndiff', x1: 90, y1: 60, x2: 120, y2: 80 },
      { id: 'junk-nw', layer: 'nwell', x1: 135, y1: 55, x2: 175, y2: 85 },
    ];
    const junkEx = extractLayout(junkBoxes, invCell.labels, sky130);
    check(
      junkEx.nets.length >= invEx.nets.length + 3 && junkEx.mosfets.length === invEx.mosfets.length,
      '4 Setup: floating junk created >=3 disconnected nets without altering MOSFET count',
      `nets: ${invEx.nets.length} -> ${junkEx.nets.length}`
    );

    const [opA, opB] = await Promise.all([
      runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, fixedInputs: { IN: 0 }, vddVoltage: 1.8, loadCapFf: 10, primaryOutNet: 'OUT' }),
      runNgspiceDcOp(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, fixedInputs: { IN: 0 }, vddVoltage: 1.8, loadCapFf: 10, primaryOutNet: 'OUT' }),
    ]);
    check(
      Math.abs((opA.nodeVoltages['OUT'] ?? 0) - (opB.nodeVoltages['OUT'] ?? 0)) < 1e-4,
      '4.1 Floating junk immunity: .OP identical'
    );

    const [dcA, dcB] = await Promise.all([
      runNgspiceDcSweep(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, steps: 45 }),
      runNgspiceDcSweep(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, steps: 45 }),
    ]);
    check(Math.abs(dcA.metrics.vm - dcB.metrics.vm) < 0.002, '4.2 Floating junk immunity: .DC VM identical');

    const [acA, acB] = await Promise.all([
      runNgspiceAcBode(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, acInput: 'IN', acOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, loadCapFf: 10 }),
      runNgspiceAcBode(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, acInput: 'IN', acOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, loadCapFf: 10 }),
    ]);
    check(
      Math.abs(acA.metrics.dcGainDb - acB.metrics.dcGainDb) < 0.02,
      '4.3 Floating junk immunity: .AC Av0 identical'
    );

    const [trA, trB] = await Promise.all([
      runNgspiceTransient(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, config: { durationNs: 2.5, stepPs: 5, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 10, supplyVdd: 1.8 } }),
      runNgspiceTransient(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, config: { durationNs: 2.5, stepPs: 5, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 10, supplyVdd: 1.8 } }),
    ]);
    check(
      Math.abs(trA.metrics.avgPowerUw - trB.metrics.avgPowerUw) < 0.05 &&
        Math.abs(trA.metrics.peakCurrentUa - trB.metrics.peakCurrentUa) < 1.0 &&
        trA.metrics.tpHLPs === trB.metrics.tpHLPs,
      '4.4 Floating junk immunity: .TRAN power, peak Idd & tpd identical',
      `Pavg: ${trA.metrics.avgPowerUw} vs ${trB.metrics.avgPowerUw}uW | Ipk: ${trA.metrics.peakCurrentUa} vs ${trB.metrics.peakCurrentUa}uA`
    );

    const [noA, noB] = await Promise.all([
      runNgspiceNoise(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, port1: 'IN', port2: 'OUT', fixedInputs: {}, vddVoltage: 1.8, sourceResOhm: 50, tempC: 27, loadCapFf: 10 }),
      runNgspiceNoise(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, port1: 'IN', port2: 'OUT', fixedInputs: {}, vddVoltage: 1.8, sourceResOhm: 50, tempC: 27, loadCapFf: 10 }),
    ]);
    check(
      Math.abs(noA.metrics.spotNfDb - noB.metrics.spotNfDb) < 0.05 &&
        Math.abs(noA.metrics.spotOutNoiseNvRtHz - noB.metrics.spotOutNoiseNvRtHz) < 0.05,
      '4.5 Floating junk immunity: .NOISE NF & spot output noise identical',
      `NF: ${noA.metrics.spotNfDb} vs ${noB.metrics.spotNfDb} dB | Out: ${noA.metrics.spotOutNoiseNvRtHz} vs ${noB.metrics.spotOutNoiseNvRtHz} nV/√Hz`
    );

    const [rfA, rfB] = await Promise.all([
      runNgspiceRfNetwork(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, port1: 'IN', port2: 'OUT', fixedInputs: {}, vddVoltage: 1.8, z0Ohm: 50, loadCapFf: 10, includeLoadCap: false }),
      runNgspiceRfNetwork(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, port1: 'IN', port2: 'OUT', fixedInputs: {}, vddVoltage: 1.8, z0Ohm: 50, loadCapFf: 10, includeLoadCap: false }),
    ]);
    check(
      Math.abs(rfA.metrics.s21LowFreqDb - rfB.metrics.s21LowFreqDb) < 0.05,
      '4.6 Floating junk immunity: S-Param/Z-Param identical'
    );

    const [pvtA, pvtB] = await Promise.all([
      runNgspicePvtCorners(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, nominalVdd: 1.8, loadCapFf: 10, tempC: 27, voltageMarginPct: 10 }),
      runNgspicePvtCorners(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, nominalVdd: 1.8, loadCapFf: 10, tempC: 27, voltageMarginPct: 10 }),
    ]);
    check(
      pvtA.corners[0].tpdPs === pvtB.corners[0].tpdPs && Math.abs(pvtA.corners[0].vmV - pvtB.corners[0].vmV) < 0.002,
      '4.7 Floating junk immunity: PVT corners identical'
    );

    const [mcA, mcB] = await Promise.all([
      runNgspiceMonteCarlo(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, numRuns: 30 }),
      runNgspiceMonteCarlo(factory, { mosfets: junkEx.mosfets, nets: junkEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, numRuns: 30 }),
    ]);
    check(
      Math.abs(mcA.mean - mcB.mean) < 0.1 && Math.abs(mcA.sigma - mcB.sigma) < 0.1,
      '4.8 Floating junk immunity: .MC μ & σ identical'
    );
  }

  // =========================================================================
  // SUITE 5: PHYSICAL MONOTONICITY & SYMMETRY LAWS
  // =========================================================================
  console.log('--- Suite 5: Physical Monotonicity & Symmetry Laws ---');

  // 5A. C_load monotonicity: 5fF < 50fF < 150fF delay; 5fF > 50fF > 150fF bandwidth
  {
    const tr5 = await runNgspiceTransient(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, config: { durationNs: 3.0, stepPs: 5, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 5, supplyVdd: 1.8 } });
    const tr50 = await runNgspiceTransient(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, config: { durationNs: 3.0, stepPs: 5, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 50, supplyVdd: 1.8 } });
    const tr150 = await runNgspiceTransient(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, config: { durationNs: 4.0, stepPs: 5, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 150, supplyVdd: 1.8 } });
    check(
      (tr5.metrics.tpdPs ?? 0) < (tr50.metrics.tpdPs ?? 0) && (tr50.metrics.tpdPs ?? 0) < (tr150.metrics.tpdPs ?? 0),
      '5A C_load monotonicity (.TRAN): tpd(5fF) < tpd(50fF) < tpd(150fF)',
      `${tr5.metrics.tpdPs} < ${tr50.metrics.tpdPs} < ${tr150.metrics.tpdPs} ps`
    );

    const ac5 = await runNgspiceAcBode(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, acInput: 'IN', acOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, loadCapFf: 5 });
    const ac50 = await runNgspiceAcBode(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, acInput: 'IN', acOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, loadCapFf: 50 });
    const ac150 = await runNgspiceAcBode(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, acInput: 'IN', acOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, loadCapFf: 150 });
    check(
      (ac5.metrics.postBw3dBMHz ?? 0) > (ac50.metrics.postBw3dBMHz ?? 0) &&
        (ac50.metrics.postBw3dBMHz ?? 0) > (ac150.metrics.postBw3dBMHz ?? 0),
      '5A C_load monotonicity (.AC): BW(5fF) > BW(50fF) > BW(150fF)',
      `${ac5.metrics.postBw3dBMHz} > ${ac50.metrics.postBw3dBMHz} > ${ac150.metrics.postBw3dBMHz} MHz`
    );
  }

  // 5B. Temperature monotonicity: |Vth(-40°C)| > |Vth(27°C)| > |Vth(125°C)|
  {
    const nmosId = invEx.mosfets.find((m) => m.type === 'nmos')!.id;
    const opM40 = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 10, tempC: -40 });
    const op27 = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 10, tempC: 27 });
    const op125 = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 10, tempC: 125 });
    const vM40 = Math.abs(opM40.mosfetOps[nmosId]?.vth ?? 0);
    const v27 = Math.abs(op27.mosfetOps[nmosId]?.vth ?? 0);
    const v125 = Math.abs(op125.mosfetOps[nmosId]?.vth ?? 0);
    check(
      vM40 > v27 && v27 > v125,
      '5B Temperature physics: |Vth(-40°C)| > |Vth(27°C)| > |Vth(125°C)|',
      `${vM40.toFixed(4)}V > ${v27.toFixed(4)}V > ${v125.toFixed(4)}V`
    );
  }

  // 5C. Width scaling law (2x wider inverter => ~2x crowbar Idd & strictly faster tpd)
  {
    const wideMos = invEx.mosfets.map((m) => ({ ...m, wUm: m.wUm * 2 }));
    const dc1x = await runNgspiceDcSweep(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, steps: 60 });
    const dc2x = await runNgspiceDcSweep(factory, { mosfets: wideMos, nets: invEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, steps: 60 });
    const ratioI = dc2x.metrics.peakIddUa / Math.max(0.1, dc1x.metrics.peakIddUa);
    check(
      ratioI >= 1.75 && ratioI <= 2.35,
      '5C 2x Width scaling: peak crowbar Idd scales ~2x',
      `1x=${dc1x.metrics.peakIddUa}uA, 2x=${dc2x.metrics.peakIddUa}uA (ratio=${ratioI.toFixed(2)}x)`
    );

    const tr1x = await runNgspiceTransient(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, config: { durationNs: 2.5, stepPs: 5, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 30, supplyVdd: 1.8 } });
    const tr2x = await runNgspiceTransient(factory, { mosfets: wideMos, nets: invEx.nets, tech: sky130, config: { durationNs: 2.5, stepPs: 5, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 30, supplyVdd: 1.8 } });
    check(
      (tr2x.metrics.tpdPs ?? 999) < (tr1x.metrics.tpdPs ?? 0),
      '5C 2x Width scaling: wider inverter drives 30fF load faster',
      `1x=${tr1x.metrics.tpdPs}ps vs 2x=${tr2x.metrics.tpdPs}ps`
    );
  }

  // 5D. Differential .AC polarity swap (In+ <-> In-) flips DC phase by ~180° while keeping |Av0| identical
  {
    const acNorm = await runNgspiceAcBode(factory, {
      mosfets: opAmpEx.mosfets,
      nets: opAmpEx.nets,
      passives: opAmpEx.passives,
      tech: sky130,
      acInput: opAmpPreset.nonInvInput || 'VIN',
      acOutput: 'VOUT',
      invInputNet: opAmpPreset.invFeedbackInput || 'VIP',
      isDifferential: true,
      fixedInputs: opAmpBias,
      vddVoltage: 1.8,
      loadCapFf: 50,
      mnaOpts: { passives: opAmpPreset.defaultPassives },
    });
    const acSwap = await runNgspiceAcBode(factory, {
      mosfets: opAmpEx.mosfets,
      nets: opAmpEx.nets,
      passives: opAmpEx.passives,
      tech: sky130,
      acInput: opAmpPreset.invFeedbackInput || 'VIP',
      acOutput: 'VOUT',
      invInputNet: opAmpPreset.nonInvInput || 'VIN',
      isDifferential: true,
      fixedInputs: opAmpBias,
      vddVoltage: 1.8,
      loadCapFf: 50,
      mnaOpts: { passives: opAmpPreset.defaultPassives },
    });
    const phSep = Math.abs((((acSwap.points[0].postPhaseDeg - acNorm.points[0].postPhaseDeg) % 360) + 360) % 360);
    const phFlipErr = Math.abs(phSep - 180);
    check(
      Math.abs(acNorm.metrics.dcGainDb - acSwap.metrics.dcGainDb) < 0.1 && phFlipErr < 2.0,
      '5D Diff .AC polarity swap keeps exact |Av0| and flips DC phase by 180°',
      `Av0: ${acNorm.metrics.dcGainDb} vs ${acSwap.metrics.dcGainDb} dB, ph0: ${acNorm.points[0].postPhaseDeg}° vs ${acSwap.points[0].postPhaseDeg}°`
    );
  }

  // =========================================================================
  // SUITE 6: EXHAUSTIVE SWEEP OF ALL BUILT-IN CELLS x ALL 9 SPICE MODES
  // =========================================================================
  console.log('--- Suite 6: All Built-In Digital & Analog Cells x ALL 9 SPICE Modes ---');

  const allCells: Array<{ name: string; boxes: LayoutBox[]; labels: LayoutLabel[]; instances?: typeof EXAMPLE_CELLS[number]['instances']; cellLibrary?: typeof EXAMPLE_CELLS[number]['cellLibrary'] }> = [
    ...EXAMPLE_CELLS.filter((c) => c.id !== 'empty_cell'),
    ...BUILTIN_SUBCIRCUITS.filter((c) => ['std-nor2', 'std-tgate'].includes(c.id)),
  ];

  for (const cell of allCells) {
    const flat = flattenHierarchy(
      cell.boxes,
      cell.labels,
      cell.instances || [],
      cell.cellLibrary || {}
    );
    const ex = extractLayout(flat.boxes, flat.labels, sky130);
    check(
      ex.mosfets.length > 0,
      `6 Setup: ${cell.name} extracted >0 MOSFETs`,
      `mosfets=${ex.mosfets.length}`
    );
    const cls = classifyCircuitNets(ex.mosfets, ex.nets);
    const preset = detectAnalogTestbenchPreset(ex.mosfets, ex.nets, sky130, 1.8);
    const nonRail = ex.nets.filter((n) => !n.isGround && !n.isSupply && n.name !== '0');
    const inPin = preset.primaryIn || cls.inputNets[0] || nonRail[0]?.name || 'IN';
    const outPin = preset.primaryOut || cls.outputNets[0] || nonRail[nonRail.length - 1]?.name || 'OUT';
    const fixed: Record<string, number> = {};
    for (const [k, s] of Object.entries(preset.defaultStimuli)) {
      if (s.kind === 'dc' || s.kind === 'sine') fixed[k] = s.dcV ?? 0.9;
      else if (s.kind === 'high') fixed[k] = 1.8;
      else if (s.kind === 'low') fixed[k] = 0;
    }
    const mnaOpts = {
      passives: preset.defaultPassives,
      externalVddLoads: preset.defaultVddLoads,
      currentSources: Object.entries(preset.defaultStimuli)
        .filter(([, s]) => s.kind === 'idc')
        .map(([node, s]) => ({ node, currentAmps: (s.currentUa ?? 40) * 1e-6 })),
    };

    try {
      const op = await runNgspiceDcOp(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, fixedInputs: fixed, vddVoltage: 1.8, loadCapFf: 15, primaryOutNet: outPin, mnaOpts });
      const dc = await runNgspiceDcSweep(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, sweepInput: inPin, primaryOutput: outPin, fixedInputs: fixed, vddVoltage: 1.8, steps: 25, mnaOpts });
      const ac = await runNgspiceAcBode(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, acInput: inPin, acOutput: outPin, fixedInputs: fixed, vddVoltage: 1.8, loadCapFf: 15, mnaOpts });
      const tr = await runNgspiceTransient(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, config: { durationNs: Math.min(40, preset.defaultDurationNs), stepPs: Math.max(5, Math.round((Math.min(40, preset.defaultDurationNs) * 1000) / 200)), basePeriodNs: 2, riseTimePs: 20, loadCapFf: 15, supplyVdd: 1.8, pinStimuli: preset.defaultStimuli, mnaOpts, primaryInputOverride: inPin, primaryOutputOverride: outPin } });
      const rf = await runNgspiceRfNetwork(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, port1: inPin, port2: outPin, fixedInputs: fixed, vddVoltage: 1.8, z0Ohm: 50, loadCapFf: 15, includeLoadCap: false, mnaOpts });
      const ns = await runNgspiceNoise(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, port1: inPin, port2: outPin, fixedInputs: fixed, vddVoltage: 1.8, sourceResOhm: 50, tempC: 27, loadCapFf: 15, mnaOpts });
      const pvt = await runNgspicePvtCorners(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, sweepInput: inPin, primaryOutput: outPin, fixedInputs: fixed, nominalVdd: 1.8, loadCapFf: 15, tempC: 27, voltageMarginPct: 10, mnaOpts });
      const mc = await runNgspiceMonteCarlo(factory, { mosfets: ex.mosfets, nets: ex.nets, passives: ex.passives, tech: sky130, sweepInput: inPin, primaryOutput: outPin, fixedInputs: fixed, vddVoltage: 1.8, numRuns: 20, nonInvInput: preset.nonInvInput, invFeedbackInput: preset.invFeedbackInput, mnaOpts });

      const nanIssue =
        hasNoNaN(op, 'op') ||
        hasNoNaN(dc, 'dc') ||
        hasNoNaN(ac, 'ac') ||
        hasNoNaN(tr, 'tr') ||
        hasNoNaN(rf, 'rf') ||
        hasNoNaN(ns, 'noise') ||
        hasNoNaN(pvt, 'pvt') ||
        hasNoNaN(mc, 'mc');
      check(
        nanIssue === null && tr.points.length >= 10 && ac.points.length >= 20 && dc.points.length >= 10 && pvt.corners.length === 5 && mc.numRuns >= 10,
        `6 All 9 BSIM4 modes clean on ${cell.name} (${ex.mosfets.length} MOS)`,
        nanIssue || `pts: tr=${tr.points.length}, ac=${ac.points.length}, dc=${dc.points.length}, rf=${rf.points.length}, ns=${ns.points.length}`
      );

      // Quick Preview sanity on same cell (zero crashes, zero NaN)
      const qOp = solveAnalogDcOp(ex.mosfets, ex.nets, sky130, fixed, 1.8, 15, undefined, mnaOpts);
      const qDc = runSpiceDcSweep(ex.mosfets, ex.nets, sky130, inPin, {}, 1.8, 25, fixed, outPin, mnaOpts);
      const qAc = runSpiceAcBodeAnalysis(ex.mosfets, ex.nets, sky130, inPin, {}, 1.8, 15, 36, fixed, outPin, mnaOpts);
      const qTr = runSpiceTransient(ex.mosfets, ex.nets, sky130, { durationNs: 4, stepPs: 20, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 15, supplyVdd: 1.8, pinStimuli: preset.defaultStimuli, mnaOpts });
      const qRf = runSpiceRfNetworkAnalysis(ex.mosfets, ex.nets, sky130, inPin, outPin, {}, 1.8, 50, 15, false, 24, fixed, mnaOpts);
      const qNs = runSpiceNoiseAnalysis(ex.mosfets, ex.nets, sky130, inPin, outPin, {}, 1.8, 50, 27, 15, 24, fixed, mnaOpts);
      const qPvt = runPvtCornerAnalysis(ex.mosfets, ex.nets, sky130, inPin, {}, 1.8, 15, 27, 10, outPin, fixed, mnaOpts);
      const qMc = runMonteCarloMismatch(ex.mosfets, ex.nets, sky130, inPin, {}, 1.8, 25, outPin, undefined, fixed, mnaOpts);
      const qNan =
        hasNoNaN(qOp, 'qOp') || hasNoNaN(qDc, 'qDc') || hasNoNaN(qAc, 'qAc') || hasNoNaN(qTr, 'qTr') ||
        hasNoNaN(qRf, 'qRf') || hasNoNaN(qNs, 'qNs') || hasNoNaN(qPvt, 'qPvt') || hasNoNaN(qMc, 'qMc');
      check(qNan === null, `6 All 9 Quick Preview modes clean on ${cell.name}`, qNan || undefined);
    } catch (err) {
      check(false, `6 Cell ${cell.name} threw exception`, err instanceof Error ? err.message : String(err));
    }
  }

  // =========================================================================
  // SUITE 7: ADVERSARIAL BROKEN / HALF-DRAWN USER CIRCUITS TORTURE
  // =========================================================================
  console.log('--- Suite 7: Adversarial Broken / Half-Drawn User Circuit Torture ---');

  const brokenCases: Array<{
    name: string;
    mosfets: ExtractedMosfet[];
    nets: ExtractedNet[];
    passives?: ExtractedPassive[];
    inPin: string;
    outPin: string;
  }> = [
    {
      name: 'Floating gate MOSFET (undriven gate)',
      mosfets: [{ id: 'M1', type: 'nmos', modelName: 'NMOS', gateNet: 'G_FLT', drainNet: 'OUT', sourceNet: '0', bulkNet: '0', wUm: 1, lUm: 0.15, adUm2: 0.3, asUm2: 0.3, pdUm: 2.6, psUm: 2.6, channelBbox: { x1: 0, y1: 0, x2: 2, y2: 10 } }],
      nets: [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('G_FLT', { capFf: 2 }), mkNet('OUT', { capFf: 5 })],
      passives: [mkPassive('R1', 'res', 'VDD', 'OUT', 5000)],
      inPin: 'G_FLT',
      outPin: 'OUT',
    },
    {
      name: 'Open-drain lone MOSFET (disconnected drain)',
      mosfets: [{ id: 'M1', type: 'nmos', modelName: 'NMOS', gateNet: 'IN', drainNet: 'D_OPEN', sourceNet: '0', bulkNet: '0', wUm: 1, lUm: 0.15, adUm2: 0.3, asUm2: 0.3, pdUm: 2.6, psUm: 2.6, channelBbox: { x1: 0, y1: 0, x2: 2, y2: 10 } }],
      nets: [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('IN', { capFf: 1 }), mkNet('D_OPEN', { capFf: 3 })],
      inPin: 'IN',
      outPin: 'D_OPEN',
    },
    {
      name: 'Shorted IN == OUT inverter (self-biased latch)',
      mosfets: invEx.mosfets.map((m) => ({
        ...m,
        gateNet: m.gateNet === 'IN' ? 'OUT' : m.gateNet,
      })),
      nets: invEx.nets.filter((n) => n.name !== 'IN'),
      inPin: 'OUT',
      outPin: 'OUT',
    },
    {
      name: 'Pure floating series capacitor (zero DC path)',
      mosfets: [],
      nets: [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('IN'), mkNet('MID', { capFf: 1 }), mkNet('OUT', { capFf: 2 })],
      passives: [mkPassive('C1', 'cap', 'IN', 'MID', 50e-15), mkPassive('C2', 'cap', 'MID', 'OUT', 50e-15)],
      inPin: 'IN',
      outPin: 'OUT',
    },
    {
      name: 'Weird user net names (IN#2, A/B, 007, sig-1)',
      mosfets: invEx.mosfets.map((m) => ({
        ...m,
        gateNet: m.gateNet === 'IN' ? 'IN#2' : m.gateNet,
        drainNet: m.drainNet === 'OUT' ? '007-out/a' : m.drainNet,
      })),
      nets: invEx.nets.map((n) =>
        n.name === 'IN' ? { ...n, name: 'IN#2' } : n.name === 'OUT' ? { ...n, name: '007-out/a' } : n
      ),
      inPin: 'IN#2',
      outPin: '007-out/a',
    },
    {
      name: 'Missing VDD label (only unlabeled power rail NET_99)',
      mosfets: invEx.mosfets.map((m) => ({
        ...m,
        sourceNet: m.sourceNet === 'VDD' ? 'NET_99' : m.sourceNet,
        bulkNet: m.bulkNet === 'VDD' ? 'NET_99' : m.bulkNet,
      })),
      nets: invEx.nets.map((n) =>
        n.name === 'VDD' ? { ...n, name: 'NET_99', isSupply: false } : n
      ),
      inPin: 'IN',
      outPin: 'OUT',
    },
    {
      name: 'Pure passive single resistor only',
      mosfets: [],
      nets: [mkNet('VDD', { isSupply: true }), mkNet('0', { isGround: true }), mkNet('IN'), mkNet('OUT')],
      passives: [mkPassive('R1', 'res', 'IN', 'OUT', 1000)],
      inPin: 'IN',
      outPin: 'OUT',
    },
    {
      name: 'Direct VDD sweep / AC PSRR (must not collide with V_SUP_VDD)',
      mosfets: invEx.mosfets,
      nets: invEx.nets,
      inPin: 'VDD',
      outPin: 'OUT',
    },
  ];

  for (const bc of brokenCases) {
    try {
      const ngOp = await runNgspiceDcOp(factory, { mosfets: bc.mosfets, nets: bc.nets, passives: bc.passives, tech: sky130, fixedInputs: { [bc.inPin]: 0.9 }, vddVoltage: 1.8, loadCapFf: 10, primaryOutNet: bc.outPin });
      const ngDc = await runNgspiceDcSweep(factory, { mosfets: bc.mosfets, nets: bc.nets, passives: bc.passives, tech: sky130, sweepInput: bc.inPin, primaryOutput: bc.outPin, fixedInputs: {}, vddVoltage: 1.8, steps: 20 });
      const ngAc = await runNgspiceAcBode(factory, { mosfets: bc.mosfets, nets: bc.nets, passives: bc.passives, tech: sky130, acInput: bc.inPin, acOutput: bc.outPin, fixedInputs: { [bc.inPin]: 0.9 }, vddVoltage: 1.8, loadCapFf: 10 });
      const ngTr = await runNgspiceTransient(factory, { mosfets: bc.mosfets, nets: bc.nets, passives: bc.passives, tech: sky130, config: { durationNs: 2, stepPs: 10, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 10, supplyVdd: 1.8, primaryInputOverride: bc.inPin, primaryOutputOverride: bc.outPin } });

      const bad = hasNoNaN(ngOp, 'op') || hasNoNaN(ngDc, 'dc') || hasNoNaN(ngAc, 'ac') || hasNoNaN(ngTr, 'tr');
      check(bad === null, `7 BSIM4 survived broken circuit: ${bc.name}`, bad || undefined);

      const mnaPassives = (bc.passives || []).map((p) => ({ id: p.id, kind: p.kind, nodeA: p.netA, nodeB: p.netB, value: p.valueSi }));
      const fOp = solveAnalogDcOp(bc.mosfets, bc.nets, sky130, { [bc.inPin]: 0.9 }, 1.8, 10, undefined, { passives: mnaPassives });
      const fDc = runSpiceDcSweep(bc.mosfets, bc.nets, sky130, bc.inPin, {}, 1.8, 20, undefined, bc.outPin, { passives: mnaPassives });
      const fAc = runSpiceAcBodeAnalysis(bc.mosfets, bc.nets, sky130, bc.inPin, {}, 1.8, 10, 30, undefined, bc.outPin, { passives: mnaPassives });
      const fTr = runSpiceTransient(bc.mosfets, bc.nets, sky130, { durationNs: 2, stepPs: 20, basePeriodNs: 2, riseTimePs: 20, loadCapFf: 10, supplyVdd: 1.8, mnaOpts: { passives: mnaPassives } });
      const fBad = hasNoNaN(fOp, 'fOp') || hasNoNaN(fDc, 'fDc') || hasNoNaN(fAc, 'fAc') || hasNoNaN(fTr, 'fTr');
      check(fBad === null, `7 Quick Preview survived broken circuit: ${bc.name}`, fBad || undefined);
    } catch (err) {
      check(false, `7 Broken circuit threw exception: ${bc.name}`, err instanceof Error ? err.message : String(err));
    }
  }

  // =========================================================================
  // SUITE 8: 20-SEED DETERMINISTIC STOCHASTIC SPICE CIRCUIT MUTATION FUZZER
  // =========================================================================
  console.log('--- Suite 8: 20-Seed Stochastic SPICE Circuit Mutation Fuzzer (BSIM4 + Quick Preview) ---');
  {
    let rngState = 0x51a7c3e9;
    const rand = () => {
      rngState = (rngState * 1664525 + 1013904223) >>> 0;
      return rngState / 0x100000000;
    };
    const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
    const fuzzTemplates = [invCell, nandCell, norCell, opAmpCell];
    const junkLayers: LayoutBox['layer'][] = ['poly', 'metal1', 'metal2', 'ndiff', 'pdiff', 'nwell'];
    const corners: Array<'TT' | 'FF' | 'SS' | 'SF' | 'FS'> = ['TT', 'FF', 'SS', 'SF', 'FS'];

    for (let seed = 1; seed <= 20; seed++) {
      const tmpl = fuzzTemplates[(seed - 1) % fuzzTemplates.length];
      let boxes = tmpl.boxes.map((b) => ({ ...b }));
      const labels = tmpl.labels.map((l) => ({ ...l }));

      // Mutation A: Drop 1..3 random floating junk polygons outside or near the layout
      const nJunk = 1 + Math.floor(rand() * 3);
      for (let j = 0; j < nJunk; j++) {
        const jx = 80 + Math.floor(rand() * 120);
        const jy = Math.floor(rand() * 100);
        boxes.push({
          id: `fuzz-${seed}-j${j}`,
          layer: pick(junkLayers),
          x1: jx,
          y1: jy,
          x2: jx + 6 + Math.floor(rand() * 25),
          y2: jy + 6 + Math.floor(rand() * 25),
        });
      }

      // Mutation B: Every 3rd seed, delete a random non-rail box (simulating half-erased wire/contact!)
      if (seed % 3 === 0 && boxes.length > 6) {
        const delIdx = Math.floor(rand() * (boxes.length - nJunk));
        boxes = boxes.filter((_, i) => i !== delIdx);
      }

      const ex = extractLayout(boxes, labels, sky130);
      // Mutation C: Randomly scale MOSFET W/L within realistic range [0.6x .. 2.2x]
      const mutatedMos = ex.mosfets.map((m) => ({
        ...m,
        wUm: Number((m.wUm * (0.6 + rand() * 1.6)).toFixed(3)),
        lUm: Number(Math.max(0.13, m.lUm * (0.85 + rand() * 0.8)).toFixed(3)),
      }));

      const vdd = pick([1.2, 1.5, 1.8, 2.5]);
      const tempC = pick([-40, 0, 27, 85, 125]);
      const corner = pick(corners);
      const loadCapFf = pick([0, 5, 25, 100, 300]);
      const cls = classifyCircuitNets(mutatedMos, ex.nets);
      const preset = detectAnalogTestbenchPreset(mutatedMos, ex.nets, sky130, vdd);
      const nonRail = ex.nets.filter((n) => !n.isGround && !n.isSupply && n.name !== '0');
      const inPin = preset.primaryIn || cls.inputNets[0] || nonRail[0]?.name || 'IN';
      const outPin = preset.primaryOut || cls.outputNets[0] || nonRail[nonRail.length - 1]?.name || 'OUT';

      const fixed: Record<string, number> = {};
      for (const pin of cls.inputNets) {
        fixed[pin] = Number((rand() * vdd).toFixed(2));
      }
      if (Object.keys(fixed).length === 0 && inPin) fixed[inPin] = vdd * 0.5;

      try {
        const op = await runNgspiceDcOp(factory, {
          mosfets: mutatedMos,
          nets: ex.nets,
          passives: ex.passives,
          tech: sky130,
          fixedInputs: fixed,
          vddVoltage: vdd,
          loadCapFf,
          tempC,
          corner,
          primaryOutNet: outPin,
        });
        const ac = await runNgspiceAcBode(factory, {
          mosfets: mutatedMos,
          nets: ex.nets,
          passives: ex.passives,
          tech: sky130,
          acInput: inPin,
          acOutput: outPin,
          fixedInputs: fixed,
          vddVoltage: vdd,
          loadCapFf,
          tempC,
          corner,
        });
        const tr = await runNgspiceTransient(factory, {
          mosfets: mutatedMos,
          nets: ex.nets,
          passives: ex.passives,
          tech: sky130,
          config: {
            durationNs: 3.0,
            stepPs: 15,
            basePeriodNs: 2.0,
            riseTimePs: 20,
            loadCapFf,
            supplyVdd: vdd,
            tempC,
            corner,
            primaryInputOverride: inPin,
            primaryOutputOverride: outPin,
          },
        });

        const fOp = solveAnalogDcOp(mutatedMos, ex.nets, sky130, fixed, vdd, loadCapFf);
        const bad = hasNoNaN(op, 'op') || hasNoNaN(ac, 'ac') || hasNoNaN(tr, 'tr') || hasNoNaN(fOp, 'fOp');
        const outOfBounds = Object.entries(op.nodeVoltages).find(
          ([, v]) => v < -0.6 || v > vdd + 0.6
        );
        check(
          bad === null && !outOfBounds,
          `8 Fuzz seed #${seed} (${tmpl.name}, ${corner}, ${vdd}V, ${tempC}°C, ${mutatedMos.length} MOS) clean & bounded`,
          bad || (outOfBounds ? `unbounded V(${outOfBounds[0]})=${outOfBounds[1]}V` : undefined)
        );
        assertMosRegionPhysics(`8 Fuzz #${seed} BSIM4`, mutatedMos, op);
        assertMosRegionPhysics(`8 Fuzz #${seed} Quick`, mutatedMos, fOp);
      } catch (err) {
        check(false, `8 Fuzz seed #${seed} (${tmpl.name}) threw`, err instanceof Error ? err.message : String(err));
      }
    }
  }

  console.log(`\nADVERSARIAL SPICE TORTURE AUDIT: ${passed} PASSED, ${failed} FAILED`);
  if (failed > 0) {
    console.error('\nFAILURES SUMMARY:');
    failures.forEach((f) => console.error(`  - ${f}`));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
