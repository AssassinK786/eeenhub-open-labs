/**
 * EEENHUB VLSI Studio — Automated ngspice-46 + KLU + BSIM4.8.2 Physics Verification Suite
 *
 * Exercises the exact isomorphic ngspiceCore engine used inside the browser Web Worker
 * on real extracted CMOS layouts (CMOS Inverter & Two-Stage Miller Op-Amp) and across
 * open-source PDKs (Sky130A, GF180MCU, IHP SG13G2, FreePDK45).
 */
import createNgspiceModule from '@o.z/ngspice-wasm';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { TECH_PRESETS } from '../src/data/defaultTech';
import { extractLayout } from '../src/engine/extractor';
import { flattenHierarchy } from '../src/engine/hierarchyEngine';
import {
  NgspiceFactory,
  runNgspiceAcBode,
  runNgspiceDcOp,
  runNgspiceDcSweep,
  runNgspiceGmIdSweep,
  runNgspiceMonteCarlo,
  runNgspiceNoise,
  runNgspicePvtCorners,
  runNgspiceRfNetwork,
  runNgspiceTransient,
  solveGmIdSizing,
} from '../src/engine/ngspiceCore';
import {
  classifyCircuitNets,
  detectAnalogTestbenchPreset,
  evalPinStimulusVoltage,
  parsePwlSpec,
  runSpiceAcBodeAnalysis,
  runSpiceDcSweep,
  runSpiceTransient,
  solveAnalogDcOp,
} from '../src/engine/spiceSimulator';
import {
  runSpiceNoiseAnalysis,
  runSpiceRfNetworkAnalysis,
} from '../src/engine/rfNoiseEngine';
import { ExtractedNet, ExtractedPassive } from '../src/types/vlsi';

const factory = createNgspiceModule as unknown as NgspiceFactory;

let passed = 0;
let failed = 0;

function check(cond: boolean, label: string, detail = ''): void {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  const sky130 = TECH_PRESETS.find((t) => t.id === 'sky130_pdk')!;
  const gf180 = TECH_PRESETS.find((t) => t.id === 'gf180mcu_pdk')!;
  const ihp130 = TECH_PRESETS.find((t) => t.id === 'ihp_sg13g2')!;
  const pdk45 = TECH_PRESETS.find((t) => t.id === 'freepdk45')!;

  const invCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter')!;
  const opampCell = EXAMPLE_CELLS.find((c) => c.name === 'CMOS_MILLER_OPAMP_2STG')!;

  console.log('=== NGSPICE-46 + KLU + BSIM4.8.2 PHYSICS SUITE ===');

  // 1. CMOS Inverter: .OP, .DC, .AC, .TRAN, .NOISE
  const invEx = extractLayout(invCell.boxes, invCell.labels, sky130);
  check(invEx.mosfets.length === 2, 'Inverter extracted 2 MOSFETs');

  const invOp = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    fixedInputs: { IN: 0.78 }, // near Vm so both NMOS & PMOS operate in Saturation
    vddVoltage: 1.8,
    loadCapFf: 15,
    primaryOutNet: 'OUT',
  });
  check(invOp.log?.includes('Using KLU as Direct Linear Solver') ?? false, 'Inverter .OP used KLU Direct Linear Solver');
  const m1Op = invOp.mosfetOps[invEx.mosfets[0].id];
  const m2Op = invOp.mosfetOps[invEx.mosfets[1].id];
  check(Boolean(m1Op && m2Op), 'Inverter .OP populated both MOSFETs');
  check((m1Op?.idUa ?? 0) > 1 && (m1Op?.gmUs ?? 0) > 10, 'Inverter .OP M1 Id & gm physical', `Id=${m1Op?.idUa}uA gm=${m1Op?.gmUs}uS`);
  check((m1Op?.roKOhm ?? 0) > 5 && (m1Op?.intrinsicGain ?? 0) > 5, 'Inverter .OP M1 ro & gm*ro in saturation', `ro=${m1Op?.roKOhm}k gmRo=${m1Op?.intrinsicGain} reg=${m1Op?.region}`);
  check((m1Op?.gmOverId ?? 0) > 1 && (m1Op?.gmOverId ?? 0) < 38, 'Inverter .OP M1 gm/Id physical', `gm/Id=${m1Op?.gmOverId}`);
  check((m1Op?.fTGHz ?? 0) > 1, 'Inverter .OP M1 fT physical', `fT=${m1Op?.fTGHz}GHz`);

  // Check Subthreshold conduction in BSIM4 (V_IN = 0.25V < Vth ~ 0.43V -> M1 in SUBTHRESHOLD with finite exponential leakage!)
  const invOpSubth = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    fixedInputs: { IN: 0.25 },
    vddVoltage: 1.8,
    loadCapFf: 15,
    primaryOutNet: 'OUT',
  });
  const nmosInv = invEx.mosfets.find((m) => m.type === 'nmos')!;
  const nmosSub = invOpSubth.mosfetOps[nmosInv.id];
  check((invOpSubth.nodeVoltages['OUT'] ?? 0) > 1.75, 'Inverter .OP V(IN)=0.25V -> V(OUT) ~ VDD', `Vout=${invOpSubth.nodeVoltages['OUT']}`);
  check((nmosSub?.gmOverId ?? 0) > 18, 'BSIM4 true subthreshold exponential gm/Id > 18 V^-1', `gm/Id=${nmosSub?.gmOverId}`);

  // .DC Sweep on CMOS Inverter
  const invDc = await runNgspiceDcSweep(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    sweepInput: 'IN',
    primaryOutput: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    steps: 60,
  });
  check(invDc.points.length >= 50, 'Inverter .DC returned >=50 points', `pts=${invDc.points.length}`);
  check(invDc.metrics.vm > 0.55 && invDc.metrics.vm < 1.25, 'Inverter .DC Vm near mid-rail', `Vm=${invDc.metrics.vm}V`);
  check(invDc.metrics.maxGain > 5, 'Inverter .DC high inverting gain > 5 V/V', `gain=${invDc.metrics.maxGain}`);
  check(invDc.metrics.nml > 0.3 && invDc.metrics.nmh > 0.3, 'Inverter .DC healthy noise margins', `NML=${invDc.metrics.nml} NMH=${invDc.metrics.nmh}`);

  // .AC Bode on CMOS Inverter (Pre vs Post)
  const invAc = await runNgspiceAcBode(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    acInput: 'IN',
    acOutput: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    loadCapFf: 15,
  });
  check(invAc.points.length >= 40, 'Inverter .AC returned >=40 frequency points', `pts=${invAc.points.length}`);
  check(invAc.metrics.dcGainDb > 12, 'Inverter .AC mid-rail gain > 12 dB', `Av0=${invAc.metrics.dcGainDb}dB`);
  check((invAc.metrics.postUgbwMHz ?? 0) > 100, 'Inverter .AC UGBW > 100 MHz', `UGBW=${invAc.metrics.postUgbwMHz}MHz`);

  // .TRAN on CMOS Inverter
  const invTran = await runNgspiceTransient(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    config: {
      durationNs: 2.0,
      stepPs: 5,
      basePeriodNs: 1.0,
      riseTimePs: 20,
      loadCapFf: 15,
      supplyVdd: 1.8,
      integrationMethod: 'trapezoidal',
      pinStimuli: { IN: { kind: 'clock' } },
      primaryInputOverride: 'IN',
      primaryOutputOverride: 'OUT',
    },
  });
  check(invTran.points.length >= 60, 'Inverter .TRAN returned >=60 time points', `pts=${invTran.points.length}`);
  const outVs = invTran.points.map((p) => p.nodeVoltages['OUT'] ?? 0);
  check(Math.max(...outVs) > 1.7 && Math.min(...outVs) < 0.1, 'Inverter .TRAN full rail-to-rail swing', `min=${Math.min(...outVs).toFixed(2)} max=${Math.max(...outVs).toFixed(2)}`);
  check((invTran.metrics.tpdPs ?? 0) > 1 && (invTran.metrics.tpdPs ?? 9999) < 500, 'Inverter .TRAN physical propagation delay', `tpd=${invTran.metrics.tpdPs}ps`);

  // .NOISE on CMOS Inverter (SPARSE 1.3 + BSIM4 1/f + thermal)
  const invNoise = await runNgspiceNoise(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    port1: 'IN',
    port2: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    sourceResOhm: 50,
    tempC: 27,
    loadCapFf: 15,
  });
  check(invNoise.points.length >= 40, 'Inverter .NOISE returned >=40 frequency points', `pts=${invNoise.points.length}`);
  check(invNoise.metrics.integratedOutNoiseUvRms > 1, 'Inverter .NOISE non-zero RMS output noise', `Vout_rms=${invNoise.metrics.integratedOutNoiseUvRms}uVrms`);
  check(invNoise.points[0].vInTotalNvRtHz > invNoise.points[invNoise.points.length - 1].vInTotalNvRtHz, 'BSIM4 1/f flicker slope at low frequency > high-freq white floor', `10Hz=${invNoise.points[0].vInTotalNvRtHz} vs hi=${invNoise.points[invNoise.points.length - 1].vInTotalNvRtHz}`);

  // 2. Two-Stage Miller CMOS Op-Amp: .OP, Differential .AC Pre vs Post + Spec Card, .TRAN
  const opEx = extractLayout(opampCell.boxes, opampCell.labels, sky130);
  const opPreset = detectAnalogTestbenchPreset(opEx.mosfets, opEx.nets, sky130, 1.8);
  check(opEx.mosfets.length === 7, 'Miller Op-Amp extracted 7 MOSFETs', `n=${opEx.mosfets.length}`);
  check(opPreset.kind === 'miller_opamp', 'Miller Op-Amp auto-detected analog testbench');

  const opBias: Record<string, number> = {};
  for (const [pin, cfg] of Object.entries(opPreset.defaultStimuli)) {
    if (cfg.kind === 'dc' || cfg.kind === 'sine') opBias[pin] = cfg.dcV ?? 0.9;
  }
  const opAc = await runNgspiceAcBode(factory, {
    mosfets: opEx.mosfets,
    nets: opEx.nets,
    passives: opEx.passives,
    tech: sky130,
    acInput: opPreset.nonInvInput || 'VIP',
    acOutput: opPreset.primaryOut || 'VOUT',
    invInputNet: opPreset.invFeedbackInput || 'VIN',
    isDifferential: true,
    fixedInputs: opBias,
    vddVoltage: 1.8,
    loadCapFf: 50,
    mnaOpts: {
      passives: [
        { id: 'RZ', kind: 'res', nodeA: 'V1', nodeB: 'VMID', value: 2000 },
        { id: 'CC', kind: 'cap', nodeA: 'VMID', nodeB: 'VOUT', value: 200e-15 },
      ],
    },
  });
  check(opAc.points.length >= 60, 'Miller Op-Amp .AC returned >=60 frequency points', `pts=${opAc.points.length}`);
  check(opAc.specCard.dcGainDb > 20, 'Miller Op-Amp differential BSIM4 DC gain > 20 dB', `Av0=${opAc.specCard.dcGainDb}dB`);
  check(opAc.specCard.iddUa > 1, 'Miller Op-Amp BSIM4 supply bias current > 1 uA', `Idd=${opAc.specCard.iddUa}uA`);
  check(opAc.specCard.satCount >= 4, 'Miller Op-Amp bias has majority MOSFETs in saturation', `sat=${opAc.specCard.satCount}/${opAc.specCard.totalMos}`);
  console.log(
    `  [INFO] Sky130 Miller Op-Amp BSIM4: Av0=${opAc.specCard.dcGainDb} dB | UGBW=${opAc.specCard.postUgbwMHz} MHz | PM=${opAc.specCard.postPhaseMarginDeg}° | Idd=${opAc.specCard.iddUa} µA | SAT=${opAc.specCard.satCount}/${opAc.specCard.totalMos} (${opAc.solveMs} ms)`
  );

  // 3. BSIM4 gm/Id Analog Sizing Characterization across 4 Open PDKs
  for (const [label, pdk, lUm] of [
    ['Sky130A', sky130, 0.15],
    ['GF180MCU', gf180, 0.28],
    ['IHP SG13G2', ihp130, 0.13],
    ['FreePDK45', pdk45, 0.05],
  ] as const) {
    const gmid = await runNgspiceGmIdSweep(factory, { tech: pdk, lUm });
    check(gmid.nmos.length >= 50 && gmid.pmos.length >= 50, `${label} gm/Id sweep >=50 points (NMOS & PMOS)`, `N=${gmid.nmos.length} P=${gmid.pmos.length}`);
    const nWeak = gmid.nmos[2];
    const nStrong = gmid.nmos[gmid.nmos.length - 2];
    check(nWeak.gmOverId > 20 && nStrong.gmOverId < 12, `${label} NMOS spans weak (>20) to strong (<12) inversion`, `weak=${nWeak.gmOverId} strong=${nStrong.gmOverId}`);
    check(nStrong.idPerW_uA_um > nWeak.idPerW_uA_um * 1000, `${label} NMOS Id/W dynamic range > 1000x`);

    const solN = solveGmIdSizing(gmid.nmos, 'nmos', 15, 25, lUm, pdk.lambdaUm);
    const solP = solveGmIdSizing(gmid.pmos, 'pmos', 15, 25, lUm, pdk.lambdaUm);
    check(Boolean(solN && solN.requiredWUm > 0.1 && solN.gmUs > 250 && solN.fTGHz > 1), `${label} NMOS gm/Id=15, Id=25uA sizing valid`, `W=${solN?.requiredWUm}um gm=${solN?.gmUs}uS gmRo=${solN?.gmRo} fT=${solN?.fTGHz}GHz`);
    check(Boolean(solP && solP.requiredWUm > solN!.requiredWUm), `${label} PMOS requires larger W than NMOS for same Id & gm/Id`, `Wp=${solP?.requiredWUm}um > Wn=${solN?.requiredWUm}um`);
    console.log(
      `  [INFO] ${label} (L=${lUm}µm @ gm/Id=15 V⁻¹, Id=25µA): NMOS W=${solN?.requiredWUm}µm (gm·ro=${solN?.gmRo}, fT=${solN?.fTGHz}GHz) | PMOS W=${solP?.requiredWUm}µm (${gmid.solveMs}ms)`
    );
  }

  // 4. Fast TS vs. BSIM4 Parity + Full Built-In Topology Coverage (Ring Osc, Mirror, 5T OTA, 338-MOS ALU, 172-MOS SoC)
  console.log('\n=== 4. FULL TOPOLOGY & FAST-TS vs BSIM4 PARITY SUITE ===');

  // 4A. Inverter Vm parity within 40mV
  const invFastDc = runSpiceDcSweep(invEx.mosfets, invEx.nets, sky130, 'IN', {}, 1.8, 60);
  check(
    Math.abs(invFastDc.metrics.vm - invDc.metrics.vm) < 0.04,
    'Inverter Fast TS vs BSIM4 DC Vm parity < 40 mV',
    `TS=${invFastDc.metrics.vm}V vs NG=${invDc.metrics.vm}V`
  );

  // 4B. 3-Stage Ring Oscillator: .TRAN auto-kick (.ic + uic) MUST oscillate cleanly!
  const ringCell = EXAMPLE_CELLS.find((c) => c.id === 'hier_ring_osc3')!;
  const ringFlat = flattenHierarchy(ringCell.boxes, ringCell.labels, ringCell.instances || [], EXAMPLE_CELLS);
  const ringEx = extractLayout(ringFlat.boxes, ringFlat.labels, sky130);
  const ringTran = await runNgspiceTransient(factory, {
    mosfets: ringEx.mosfets,
    nets: ringEx.nets,
    passives: ringEx.passives,
    tech: sky130,
    config: {
      durationNs: 2.0,
      stepPs: 5,
      basePeriodNs: 1.0,
      riseTimePs: 20,
      loadCapFf: 10,
      supplyVdd: 1.8,
      integrationMethod: 'trapezoidal',
    },
  });
  const ringOutName = ringEx.nets.find((n) => !n.isGround && !n.isSupply)?.name || 'OSC_N1';
  const ringVs = ringTran.points.map((pt) => pt.nodeVoltages[ringOutName] ?? 0);
  const ringSwing = ringVs.length > 0 ? Math.max(...ringVs) - Math.min(...ringVs) : 0;
  let ringCrossings = 0;
  for (let i = 1; i < ringVs.length; i++) {
    if ((ringVs[i - 1] < 0.9 && ringVs[i] >= 0.9) || (ringVs[i - 1] > 0.9 && ringVs[i] <= 0.9)) {
      ringCrossings++;
    }
  }
  check(ringSwing > 1.3 && ringCrossings >= 4, '3-Stage Ring Oscillator genuinely oscillates in .TRAN via .ic + uic', `node=${ringOutName} swing=${ringSwing.toFixed(2)}V crossings=${ringCrossings}`);

  // 4C. Current Mirror 1:2: Fast TS vs BSIM4 parity within 5%!
  const cmCell = EXAMPLE_CELLS.find((c) => c.id === 'current_mirror_1to2')!;
  const cmEx = extractLayout(cmCell.boxes, cmCell.labels, sky130);
  const cmPreset = detectAnalogTestbenchPreset(cmEx.mosfets, cmEx.nets, sky130, 1.8);
  const cmMna = {
    externalVddLoads: cmPreset.defaultVddLoads,
    currentSources: Object.entries(cmPreset.defaultStimuli)
      .filter(([, cfg]) => cfg.kind === 'idc')
      .map(([node, cfg]) => ({ node, currentAmps: (cfg.currentUa ?? 40) * 1e-6 })),
  };
  const cmFast = solveAnalogDcOp(cmEx.mosfets, cmEx.nets, sky130, {}, 1.8, 10, undefined, cmMna);
  const cmNg = await runNgspiceDcOp(factory, {
    mosfets: cmEx.mosfets,
    nets: cmEx.nets,
    tech: sky130,
    fixedInputs: {},
    vddVoltage: 1.8,
    loadCapFf: 10,
    mnaOpts: cmMna,
  });
  check(
    Math.abs((cmFast.nodeVoltages['IOUT'] ?? 0) - (cmNg.nodeVoltages['IOUT'] ?? 0)) < 0.08,
    'Current Mirror 1:2 V(IOUT) Fast TS vs BSIM4 parity < 80 mV',
    `TS=${cmFast.nodeVoltages['IOUT']}V NG=${cmNg.nodeVoltages['IOUT']}V`
  );
  check(
    Math.abs(cmFast.iddUa - cmNg.iddUa) / Math.max(1, cmNg.iddUa) < 0.08,
    'Current Mirror 1:2 Idd Fast TS vs BSIM4 parity < 8%',
    `TS=${cmFast.iddUa}uA NG=${cmNg.iddUa}uA`
  );

  // 4D. 5T Diff-Pair OTA: 5/5 SAT + Fast TS vs BSIM4 parity!
  const otaCell = EXAMPLE_CELLS.find((c) => c.id === 'ota_5t_diff')!;
  const otaEx = extractLayout(otaCell.boxes, otaCell.labels, sky130);
  const otaPreset = detectAnalogTestbenchPreset(otaEx.mosfets, otaEx.nets, sky130, 1.8);
  const otaBias: Record<string, number> = {};
  for (const [k, v] of Object.entries(otaPreset.defaultStimuli)) {
    if (v.kind === 'dc' || v.kind === 'sine') otaBias[k] = v.dcV ?? 0.9;
  }
  const otaFast = solveAnalogDcOp(otaEx.mosfets, otaEx.nets, sky130, otaBias, 1.8, 50);
  const otaNgAc = await runNgspiceAcBode(factory, {
    mosfets: otaEx.mosfets,
    nets: otaEx.nets,
    tech: sky130,
    acInput: otaPreset.nonInvInput!,
    acOutput: otaPreset.primaryOut,
    invInputNet: otaPreset.invFeedbackInput,
    isDifferential: true,
    fixedInputs: otaBias,
    vddVoltage: 1.8,
    loadCapFf: 50,
  });
  check(otaNgAc.specCard.satCount === 5, '5T OTA all 5/5 MOSFETs in SATURATION', `sat=${otaNgAc.specCard.satCount}/5`);
  check(otaNgAc.specCard.dcGainDb > 18, '5T OTA BSIM4 DC gain > 18 dB', `Av0=${otaNgAc.specCard.dcGainDb}dB`);
  check(
    otaFast.iddUa / Math.max(1, otaNgAc.specCard.iddUa) < 1.6 &&
      otaFast.iddUa / Math.max(1, otaNgAc.specCard.iddUa) > 0.6,
    '5T OTA Idd Fast TS vs BSIM4 within 1.6x',
    `TS=${otaFast.iddUa}uA NG=${otaNgAc.specCard.iddUa}uA`
  );

  // 4E. Miller Op-Amp Fast TS vs BSIM4 parity (no more 58x divergence!)
  const opFastOp = solveAnalogDcOp(opEx.mosfets, opEx.nets, sky130, opBias, 1.8, 50, undefined, {
    passives: opPreset.defaultPassives,
  });
  const opFastAc = runSpiceAcBodeAnalysis(
    opEx.mosfets,
    opEx.nets,
    sky130,
    opPreset.nonInvInput!,
    {},
    1.8,
    50,
    60,
    opBias,
    opPreset.primaryOut,
    { passives: opPreset.defaultPassives }
  );
  check(opAc.specCard.satCount === 7, 'Miller Op-Amp all 7/7 MOSFETs in SATURATION', `sat=${opAc.specCard.satCount}/7`);
  check(
    opFastOp.iddUa / Math.max(1, opAc.specCard.iddUa) < 1.6 &&
      opFastOp.iddUa / Math.max(1, opAc.specCard.iddUa) > 0.6,
    'Miller Op-Amp Idd Fast TS vs BSIM4 within 1.6x',
    `TS=${opFastOp.iddUa}uA NG=${opAc.specCard.iddUa}uA`
  );
  check(
    Math.abs(opFastAc.metrics.dcGainDb - opAc.specCard.dcGainDb) < 16,
    'Miller Op-Amp Av0 Fast TS vs BSIM4 within 16 dB',
    `TS=${opFastAc.metrics.dcGainDb}dB NG=${opAc.specCard.dcGainDb}dB`
  );

  // 4F. Large Hierarchical Chips (338-MOSFET RISC ALU & 172-MOSFET SoC Pad-Ring)
  for (const bigId of ['alu4_risc_core', 'soc_pad_ring_chip']) {
    const cell = EXAMPLE_CELLS.find((c) => c.id === bigId)!;
    const flat = flattenHierarchy(cell.boxes, cell.labels, cell.instances || [], EXAMPLE_CELLS);
    const ex = extractLayout(flat.boxes, flat.labels, sky130);
    const cl = classifyCircuitNets(ex.mosfets, ex.nets);
    const fixed: Record<string, number> = {};
    for (const inp of cl.inputNets) fixed[inp] = 0;
    const opBig = await runNgspiceDcOp(factory, {
      mosfets: ex.mosfets,
      nets: ex.nets,
      tech: sky130,
      fixedInputs: fixed,
      vddVoltage: 1.8,
      loadCapFf: 10,
    });
    check(
      Object.keys(opBig.mosfetOps).length === ex.mosfets.length && opBig.solveMs! < 5000,
      `${bigId} (${ex.mosfets.length} MOSFETs) .OP solved cleanly`,
      `ops=${Object.keys(opBig.mosfetOps).length} ms=${opBig.solveMs}`
    );
  }

  // 5. Real User-Uploaded PDK Deck Compatibility Matrix
  console.log('\n=== 5. USER-UPLOADED PDK DECK COMPATIBILITY SUITE ===');

  // 5A. Flat BSIM3v3 (LEVEL=49) user deck
  const bsim3Deck = `
* Academic BSIM3v3 180nm Model Deck
.model nch_180 nmos (level=49 version=3.3 tox=4.1e-9 vth0=0.45 k1=0.55 u0=350 ua=1e-9 ub=1.5e-18 vsat=1.1e5)
.model pch_180 pmos (level=49 version=3.3 tox=4.2e-9 vth0=-0.48 k1=0.55 u0=120 ua=1.2e-9 ub=1.8e-18 vsat=9e4)
`;
  const bsim3Tech = { ...sky130, isCustom: true, prmFileName: 'univ_180_bsim3.lib', rawSpiceModels: bsim3Deck };
  const opBsim3 = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets, nets: invEx.nets, tech: bsim3Tech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15,
  });
  check(opBsim3.deckLabel?.includes('univ_180_bsim3.lib') ?? false, 'BSIM3v3 user deck mounted & labeled', opBsim3.deckLabel);
  check(!opBsim3.warningEn, 'BSIM3v3 user deck zero fallback warnings', opBsim3.warningEn || '');
  const bsim3N = opBsim3.mosfetOps[nmosInv.id];
  check((bsim3N?.idUa ?? 0) > 1 && (bsim3N?.vth ?? 0) > 0.3 && (bsim3N?.vth ?? 0) < 0.75, 'BSIM3v3 isolated [vth] & [id] parsed cleanly', `Id=${bsim3N?.idUa}uA Vth=${bsim3N?.vth}V Cgg=${bsim3N?.cGateFf}fF`);

  // 5B. Classic Level-1 MOSFET user deck ([von] fallback + gm/Id sweep)
  const lvl1Deck = `
* Textbook Level-1 CMOS Deck
.model cmosn nmos (level=1 vto=0.70 kp=120u lambda=0.05 gamma=0.4 phi=0.7 tox=15e-9 cgso=2e-10 cgdo=2e-10)
.model cmosp pmos (level=1 vto=-0.72 kp=50u lambda=0.06 gamma=0.4 phi=0.7 tox=15e-9 cgso=2e-10 cgdo=2e-10)
`;
  const lvl1Tech = { ...sky130, isCustom: true, prmFileName: 'textbook_lvl1.mod', rawSpiceModels: lvl1Deck };
  const opLvl1 = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets, nets: invEx.nets, tech: lvl1Tech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15,
  });
  const lvl1N = opLvl1.mosfetOps[nmosInv.id];
  check(opLvl1.deckLabel?.includes('textbook_lvl1.mod') ?? false, 'Level-1 user deck mounted', opLvl1.deckLabel);
  check(Math.abs((lvl1N?.vth ?? 0) - 0.7) < 0.05 && (lvl1N?.idUa ?? 0) > 0.5, 'Level-1 [von] & [id] probed cleanly without abort', `Vth=${lvl1N?.vth}V Id=${lvl1N?.idUa}uA gm=${lvl1N?.gmUs}uS`);
  const gmidLvl1 = await runNgspiceGmIdSweep(factory, { tech: lvl1Tech, lUm: 0.5, vddV: 3.3 });
  check(gmidLvl1.nmos.length >= 40 && gmidLvl1.pmos.length >= 40, 'Level-1 user deck gm/Id sweep works cleanly', `N=${gmidLvl1.nmos.length} P=${gmidLvl1.pmos.length}`);

  // 5C. .subckt-wrapped Sky130-style BSIM4 deck with unresolved *_slope brace parameter!
  const subcktDeck = `
.param my_nfet__vth0_slope_sw = 0.0
.subckt custom_nfet_1v8 d g s b
.param l=1u w=1u ad=0 as=0 pd=0 ps=0 mult=1
m_inner_n d g s b custom_nfet_mod w={w} l={l} ad={ad} as={as} pd={pd} ps={ps}
.model custom_nfet_mod nmos (level=54 version=4.8.2 toxe=4.2e-9 toxp=3.6e-9 vth0={0.46+my_nfet__vth0_slope_sw*(my_nfet__vth0_slope/sqrt(l*w*mult))} lpe0=1e-8 dvt0=0.3 k1=0.5 k2=0.01 k3=2.0 w0=0 u0=0.032 vsat=1e5)
.ends custom_nfet_1v8
.subckt custom_pfet_1v8 d g s b
.param l=1u w=1u ad=0 as=0 pd=0 ps=0 mult=1
m_inner_p d g s b custom_pfet_mod w={w} l={l} ad={ad} as={as} pd={pd} ps={ps}
.model custom_pfet_mod pmos (level=54 version=4.8.2 toxe=4.3e-9 toxp=3.7e-9 vth0=-0.48 lpe0=1e-8 dvt0=0.3 k1=0.5 k2=0.01 k3=2.0 w0=0 u0=0.013 vsat=8.5e4)
.ends custom_pfet_1v8
`;
  const subcktTech = { ...sky130, isCustom: true, prmFileName: 'foundry_subckt.spice', rawSpiceModels: subcktDeck };
  const opSub = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets, nets: invEx.nets, tech: subcktTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15,
  });
  const subN = opSub.mosfetOps[nmosInv.id];
  check(opSub.deckLabel?.includes('foundry_subckt.spice') && !opSub.warningEn, '.subckt foundry deck auto-pre-healed missing slope param in 1 pass', `${opSub.deckLabel} warn=${opSub.warningEn}`);
  check((subN?.idUa ?? 0) > 10 && (subN?.gmUs ?? 0) > 50, '.subckt inner MOSFET @m.xm1.m_inner_n[id/gm] probed accurately', `Id=${subN?.idUa}uA gm=${subN?.gmUs}uS Vth=${subN?.vth}V`);
  const gmidSub = await runNgspiceGmIdSweep(factory, { tech: subcktTech, lUm: 0.15, vddV: 1.8 });
  check(gmidSub.nmos.length >= 40 && gmidSub.deckLabel?.includes('foundry_subckt.spice'), '.subckt foundry deck drives gm/Id Lab directly', `N=${gmidSub.nmos.length} deck=${gmidSub.deckLabel}`);

  // 5D. .LIB corner-section deck (typical / ff / ss) with self-referential .lib + missing fnoicor!
  const cornerLibDeck = `
.LIB typical
.lib 'foundry_corners.ngspice' core_models
.param dv_n=0 dv_p=0
.ENDL
.LIB ff
.lib 'foundry_corners.ngspice' core_models
.param dv_n=-0.08 dv_p=0.08
.ENDL
.LIB ss
.lib 'foundry_corners.ngspice' core_models
.param dv_n=0.08 dv_p=-0.08
.ENDL
.LIB core_models
.model f_nmos nmos (level=54 version=4.8.2 toxe=5e-9 toxp=4.4e-9 vth0={0.48+dv_n+0*fnoicor_extra} lpe0=1e-8 dvt0=0.3 k1=0.5 k2=0.01 k3=2.0 w0=0 u0=0.035 vsat=1e5)
.model f_pmos pmos (level=54 version=4.8.2 toxe=5e-9 toxp=4.4e-9 vth0={-0.50+dv_p} lpe0=1e-8 dvt0=0.3 k1=0.5 k2=0.01 k3=2.0 w0=0 u0=0.014 vsat=8.5e4)
.ENDL
`;
  const cornerTech = { ...sky130, isCustom: true, prmFileName: 'foundry_corners.ngspice', rawSpiceModels: cornerLibDeck };
  const opTT = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: cornerTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15, corner: 'TT' });
  const opFF = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: cornerTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15, corner: 'FF' });
  const opSS = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: cornerTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15, corner: 'SS' });
  check(opFF.deckLabel?.includes('[ff]') && opSS.deckLabel?.includes('[ss]'), '.LIB corner deck selected [ff] and [ss] sections', `FF=${opFF.deckLabel} SS=${opSS.deckLabel}`);
  check(opFF.iddUa > opTT.iddUa && opTT.iddUa > opSS.iddUa, '.LIB corner monotonicity Id(FF) > Id(TT) > Id(SS)', `FF=${opFF.iddUa}uA > TT=${opTT.iddUa}uA > SS=${opSS.iddUa}uA`);

  // 5E. Graceful Non-Crashing Fallback on OSDI/PSP103, Encrypted, and Broken-Syntax User Decks
  const pspTech = { ...sky130, isCustom: true, prmFileName: 'ihp_psp103.lib', rawSpiceModels: '.model sg13_lv_nmos psp103n (level=103)' };
  const encTech = { ...sky130, isCustom: true, prmFileName: 'nda_locked.lib', rawSpiceModels: '.prot\n$ENCRYPTED_PAYLOAD\n.unprot' };
  const badTech = { ...sky130, isCustom: true, prmFileName: 'corrupt_syntax.spice', rawSpiceModels: '.model broken_n nmos (level=54 vth0={1/0 + ???})\n.model broken_p pmos (level=54)' };
  for (const [label, badT] of [['OSDI/PSP103', pspTech], ['Encrypted', encTech], ['Broken Syntax', badTech]] as const) {
    const res = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: badT, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15 });
    check(Boolean(res.warningEn && res.warningTr), `${label} deck emitted bilingual warning`, res.warningEn || '');
    check((res.mosfetOps[nmosInv.id]?.idUa ?? 0) > 1, `${label} deck gracefully fell back to calibrated BSIM4.8.2`, `Id=${res.mosfetOps[nmosInv.id]?.idUa}uA`);
  }

  // 5F. Multi-File Nested .LIB + LEVEL=49 BSIM3v3 + Single-Quoted Math + Explicit Core vs I/O Device Selection
  const multiTopLib = `
.lib tt_mm
.param dvth_n=0.01 dvth_p=-0.01
.lib "models/mos_devices.l" dev_tt
.endl tt_mm
.lib ff_mm
.param dvth_n=-0.06 dvth_p=0.06
.lib "models/mos_devices.l" dev_tt
.endl ff_mm
`;
  const multiLeafMos = `
.lib dev_tt
.model nch_core.1 nmos level=49 version=3.24 vth0='0.40+dvth_n' tox=4.1e-9 u0=420 lmin=0.12u lmax=10u wmin=0.20u wmax=100u
.model nch_io.1 nmos level=49 version=3.24 vth0='0.68+dvth_n' tox=7.0e-9 u0=380 lmin=0.12u lmax=10u wmin=0.20u wmax=100u
.model pch_core.1 pmos level=49 version=3.24 vth0='-0.42+dvth_p' tox=4.1e-9 u0=125 lmin=0.12u lmax=10u wmin=0.20u wmax=100u
.model pch_io.1 pmos level=49 version=3.24 vth0='-0.70+dvth_p' tox=7.0e-9 u0=115 lmin=0.12u lmax=10u wmin=0.20u wmax=100u
.endl dev_tt
`;
  const multiCoreTech = {
    ...sky130,
    isCustom: true,
    prmFileName: 'toplevel.lib',
    rawSpiceModels: multiTopLib,
    spiceDeckFiles: [
      { path: 'toplevel.lib', content: multiTopLib },
      { path: 'models/mos_devices.l', content: multiLeafMos },
    ],
    selectedSpiceCornerSection: 'tt_mm',
    selectedNmosModel: 'nch_core',
    selectedPmosModel: 'pch_core',
  };
  const multiIoTech = {
    ...multiCoreTech,
    selectedNmosModel: 'nch_io',
    selectedPmosModel: 'pch_io',
  };
  const multiFfTech = {
    ...multiCoreTech,
    selectedSpiceCornerSection: 'ff_mm',
  };
  const opMultiCore = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: multiCoreTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15 });
  const opMultiIo = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: multiIoTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15 });
  const opMultiFf = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: multiFfTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15 });
  check(
    !opMultiCore.warningEn &&
      (opMultiCore.deckLabel?.includes('toplevel.lib (+1)') ?? false) &&
      (opMultiCore.mosfetOps[nmosInv.id]?.idUa ?? 0) > (opMultiIo.mosfetOps[nmosInv.id]?.idUa ?? 9999),
    'Multi-file nested .lib BSIM3v3 + Core vs I/O model picker produces distinct physical Id',
    `CoreId=${opMultiCore.mosfetOps[nmosInv.id]?.idUa}uA > IoId=${opMultiIo.mosfetOps[nmosInv.id]?.idUa}uA`
  );
  check(
    opMultiFf.iddUa > opMultiCore.iddUa,
    'Multi-file explicit corner selector [ff_mm] increases Idd vs [tt_mm]',
    `FF=${opMultiFf.iddUa}uA > TT=${opMultiCore.iddUa}uA`
  );

  // 5G. Multi-File Spectre (.scs) Transpiled Binned BSIM4 Deck Running End-to-End on Real ngspice-46 (.OP + .TRAN)
  const scsTop = `
simulator lang=spectre
library generic_scs_pdk
section tt
  parameters dv_s=0.01
  include "bsim4_bins.scs" section=mos_tt
endsection tt
endlibrary generic_scs_pdk
`;
  const scsLeaf = `
simulator lang=spectre
section mos_tt
  model nch_scs bsim4 {
    type=n
    toxe=3.0e-9
    1: { lmin=0.06u lmax=0.25u vth0=0.38+dv_s u0=0.042 }
    2: { lmin=0.25u lmax=10u vth0=0.35+dv_s u0=0.045 }
  }
  model pch_scs bsim4 {
    type=p
    toxe=3.1e-9
    vth0=-0.40-dv_s
    u0=0.012
  }
endsection mos_tt
`;
  const scsTech = {
    ...sky130,
    isCustom: true,
    prmFileName: 'top.scs',
    rawSpiceModels: scsTop,
    spiceDeckFiles: [
      { path: 'top.scs', content: scsTop },
      { path: 'bsim4_bins.scs', content: scsLeaf },
    ],
  };
  const opScs = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: scsTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15 });
  const tranScs = await runNgspiceTransient(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: scsTech,
    config: { durationNs: 1.0, stepPs: 10, basePeriodNs: 0.8, riseTimePs: 20, loadCapFf: 15, supplyVdd: 1.8, pinStimuli: { IN: { kind: 'unit_step' } } },
  });
  check(
    !opScs.warningEn && (opScs.deckLabel?.includes('(.scs)') ?? false) && (opScs.mosfetOps[nmosInv.id]?.idUa ?? 0) > 5,
    'Multi-file Spectre (.scs) binned BSIM4 deck transpiles & solves .OP in ngspice-46',
    `Id=${opScs.mosfetOps[nmosInv.id]?.idUa}uA Vout=${opScs.nodeVoltages['OUT']}V`
  );
  check(
    tranScs.points.length >= 30 && (tranScs.metrics.tpHLPs ?? 9999) < 500,
    'Multi-file Spectre (.scs) deck drives full BSIM4 .TRAN cleanly',
    `pts=${tranScs.points.length} tpHL=${tranScs.metrics.tpHLPs}ps`
  );

  // 5H. Legacy `.option scale=1e-6` + LEVEL=54 Binned Deck Neutralization Guard
  const scaleDeck = `
.lib tt
.option scale=1e-6
.model nch_sc.1 nmos level=54 version=4.5 vth0=0.38 toxe=2.8e-9 u0=0.042 lmin=0.06 lmax=10 wmin=0.12 wmax=100
.model pch_sc.1 pmos level=54 version=4.5 vth0=-0.40 toxe=2.8e-9 u0=0.012 lmin=0.06 lmax=10 wmin=0.12 wmax=100
.endl tt
`;
  const scaleTech = { ...sky130, isCustom: true, prmFileName: 'scale_guard.l', rawSpiceModels: scaleDeck };
  const opScale = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: scaleTech, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 15 });
  check(
    !opScale.warningEn && (opScale.mosfetOps[nmosInv.id]?.idUa ?? 0) > 5,
    '`.option scale=1e-6` + LEVEL=54 binned deck safely neutralized & solved with SI W/L',
    `Id=${opScale.mosfetOps[nmosInv.id]?.idUa}uA Vout=${opScale.nodeVoltages['OUT']}V`
  );

  // 6. Pure Passive RC Filter (0 MOSFETs), Custom Pin Names, & Floating Gate Edge Cases
  console.log('\n=== 6. PASSIVE RC, CUSTOM PIN NAMES & EDGE-CASE SUITE ===');
  const rcNets: ExtractedNet[] = [
    { id: 'net-in', name: 'IN', isLabeled: true, isSupply: false, isGround: false, tiles: [], totalAreaUm2: 0, totalPerimeterUm: 0, totalCapFf: 0, connectedTerminals: [] },
    { id: 'net-out', name: 'OUT', isLabeled: true, isSupply: false, isGround: false, tiles: [], totalAreaUm2: 0, totalPerimeterUm: 0, totalCapFf: 0, connectedTerminals: [] },
    { id: 'net-gnd', name: 'GND', isLabeled: true, isSupply: false, isGround: true, tiles: [], totalAreaUm2: 0, totalPerimeterUm: 0, totalCapFf: 0, connectedTerminals: [] },
  ];
  const rcPassives: ExtractedPassive[] = [
    { id: 'R1', kind: 'res', subtype: 'poly_res', netA: 'IN', netB: 'OUT', valueSi: 1000, displayValue: '1.0 kΩ', wUm: 1, lUm: 10, x: 0, y: 0, w: 10, h: 2 },
    { id: 'C1', kind: 'cap', subtype: 'mim_cap', netA: 'OUT', netB: 'GND', valueSi: 1e-12, displayValue: '1.0 pF', wUm: 10, lUm: 10, x: 12, y: 0, w: 10, h: 10 },
  ];
  const rcAc = await runNgspiceAcBode(factory, {
    mosfets: [],
    nets: rcNets,
    passives: rcPassives,
    tech: sky130,
    acInput: 'IN',
    acOutput: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    loadCapFf: 0,
  });
  const expectedFcMHz = 1e-6 / (2 * Math.PI * 1000 * 1e-12); // 159.155 MHz
  const fcErrPct = rcAc.metrics.postBw3dBMHz ? Math.abs(rcAc.metrics.postBw3dBMHz - expectedFcMHz) / expectedFcMHz * 100 : 100;
  check(Math.abs(rcAc.metrics.dcGainDb) < 0.05 && fcErrPct < 2.0, 'Pure Passive RC Filter (0 MOSFETs) matches analytical f_-3dB = 1/(2*pi*R*C) within 2%', `Av0=${rcAc.metrics.dcGainDb}dB fc=${rcAc.metrics.postBw3dBMHz}MHz vs ${expectedFcMHz.toFixed(2)}MHz (err=${fcErrPct.toFixed(2)}%)`);

  // Custom user pin names (INP, INM, AVDD, AVSS, VB, OUTP)
  const customPinNets: ExtractedNet[] = [
    { id: 'n1', name: 'AVDD', isLabeled: true, isSupply: false, isGround: false, tiles: [], totalAreaUm2: 0, totalPerimeterUm: 0, totalCapFf: 0, connectedTerminals: [] },
    { id: 'n2', name: 'AVSS', isLabeled: true, isSupply: false, isGround: false, tiles: [], totalAreaUm2: 0, totalPerimeterUm: 0, totalCapFf: 0, connectedTerminals: [] },
    { id: 'n3', name: 'INP', isLabeled: true, isSupply: false, isGround: false, tiles: [], totalAreaUm2: 0, totalPerimeterUm: 0, totalCapFf: 0, connectedTerminals: [] },
    { id: 'n4', name: 'OUTP', isLabeled: true, isSupply: false, isGround: false, tiles: [], totalAreaUm2: 0, totalPerimeterUm: 0, totalCapFf: 0, connectedTerminals: [] },
  ];
  const customPinMos = invEx.mosfets.map((m) => ({
    ...m,
    gateNet: 'INP',
    drainNet: 'OUTP',
    sourceNet: m.type === 'pmos' ? 'AVDD' : 'AVSS',
    bulkNet: m.type === 'pmos' ? 'AVDD' : 'AVSS',
  }));
  const customCl = classifyCircuitNets(customPinMos, customPinNets);
  check(customCl.supplyNets.includes('AVDD') && customCl.groundNets.includes('AVSS') && customCl.inputNets.includes('INP') && customCl.outputNets.includes('OUTP'), 'Universal net classifier recognizes AVDD/AVSS/INP/OUTP');
  const customOp = await runNgspiceDcOp(factory, {
    mosfets: customPinMos, nets: customPinNets, tech: sky130, fixedInputs: { INP: 1.8 }, vddVoltage: 1.8, loadCapFf: 10,
  });
  check((customOp.nodeVoltages['OUTP'] ?? 9) < 0.05 && Math.abs((customOp.nodeVoltages['AVDD'] ?? 0) - 1.8) < 0.01, 'Custom pin-name inverter solves cleanly in ngspice-46', `V(OUTP)=${customOp.nodeVoltages['OUTP']}V V(AVDD)=${customOp.nodeVoltages['AVDD']}V`);

  // Floating gate node (no stimulus on gate — must NOT crash with singular matrix!)
  const floatOp = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, fixedInputs: {}, vddVoltage: 1.8, loadCapFf: 10,
  });
  check(Number.isFinite(floatOp.nodeVoltages['OUT']), 'Floating-gate inverter survives without singular-matrix crash', `V(OUT)=${floatOp.nodeVoltages['OUT']}V`);

  // 7. 50-Run Consecutive ngspice-46 WASM Stability & Memory Endurance Torture
  console.log('\n=== 7. 50-RUN CONSECUTIVE NGSPICE-46 WASM ENDURANCE TEST ===');
  const tStart50 = Date.now();
  let okRuns = 0;
  for (let i = 0; i < 50; i++) {
    const mode = i % 5;
    if (mode === 0) {
      const r = await runNgspiceDcOp(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, fixedInputs: { IN: (i % 9) * 0.2 }, vddVoltage: 1.8, loadCapFf: 10 });
      if (Number.isFinite(r.nodeVoltages['OUT'])) okRuns++;
    } else if (mode === 1) {
      const r = await runNgspiceDcSweep(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, sweepInput: 'IN', primaryOutput: 'OUT', fixedInputs: {}, vddVoltage: 1.8, steps: 25 });
      if (r.points.length >= 20) okRuns++;
    } else if (mode === 2) {
      const r = await runNgspiceAcBode(factory, { mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, acInput: 'IN', acOutput: 'OUT', fixedInputs: { IN: 0.79 }, vddVoltage: 1.8, loadCapFf: 15 });
      if (r.points.length >= 40) okRuns++;
    } else if (mode === 3) {
      const r = await runNgspiceTransient(factory, {
        mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130,
        config: { durationNs: 1.0, stepPs: 10, basePeriodNs: 0.8, riseTimePs: 20, loadCapFf: 15, supplyVdd: 1.8, pinStimuli: { IN: { kind: 'unit_step' } } },
      });
      if (r.points.length >= 30) okRuns++;
    } else {
      const r = await runNgspiceGmIdSweep(factory, { tech: sky130, lUm: 0.15 });
      if (r.nmos.length >= 50) okRuns++;
    }
  }
  const elapsed50 = Date.now() - tStart50;
  check(okRuns === 50, '50/50 consecutive mixed ngspice-46 WASM runs completed with zero crashes', `${okRuns}/50 in ${elapsed50}ms (${(elapsed50 / 50).toFixed(1)}ms/run)`);
  console.log(`  [INFO] 50-run WASM endurance: ${okRuns}/50 PASS in ${elapsed50} ms (avg ${(elapsed50 / 50).toFixed(1)} ms/run)`);

  // 8. True ngspice-46 BSIM4.8.2 PVT (5-Corner), Monte Carlo (.MC), and 2-Port RF (S-Param & Z-Param)
  console.log('\n=== 8. NGSPICE-46 BSIM4 PVT, MONTE CARLO & 2-PORT RF S/Z SUITE ===');

  // 8A. 5-Corner BSIM4 PVT (TT / FF / SS / SF / FS)
  const pvtRes = await runNgspicePvtCorners(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    sweepInput: 'IN',
    primaryOutput: 'OUT',
    fixedInputs: {},
    nominalVdd: 1.8,
    loadCapFf: 15,
    tempC: 27,
    voltageMarginPct: 10,
  });
  check(pvtRes.corners.length === 5, 'BSIM4 PVT returned all 5 corners (TT/FF/SS/SF/FS)');
  const cFF = pvtRes.corners.find((c) => c.corner === 'FF')!;
  const cTT = pvtRes.corners.find((c) => c.corner === 'TT')!;
  const cSS = pvtRes.corners.find((c) => c.corner === 'SS')!;
  const cSF = pvtRes.corners.find((c) => c.corner === 'SF')!;
  const cFS = pvtRes.corners.find((c) => c.corner === 'FS')!;
  check(
    (cFF.tpdPs ?? 999) < (cTT.tpdPs ?? 0) && (cTT.tpdPs ?? 999) < (cSS.tpdPs ?? 0),
    'BSIM4 PVT delay ordering tpd(FF) < tpd(TT) < tpd(SS)',
    `FF=${cFF.tpdPs}ps < TT=${cTT.tpdPs}ps < SS=${cSS.tpdPs}ps`
  );
  check(
    cSF.vmV > cTT.vmV && cTT.vmV > cFS.vmV,
    'BSIM4 PVT skew ordering VM(SF) > VM(TT) > VM(FS)',
    `SF=${cSF.vmV}V > TT=${cTT.vmV}V > FS=${cFS.vmV}V`
  );
  console.log(
    `  [INFO] Sky130 BSIM4 PVT 5-Corner: tpd FF=${cFF.tpdPs}ps / TT=${cTT.tpdPs}ps / SS=${cSS.tpdPs}ps | VM SF=${cSF.vmV}V / FS=${cFS.vmV}V (${pvtRes.solveMs}ms)`
  );

  // 8B. Real BSIM4 Pelgrom Monte Carlo (.MC) — Digital VM & Analog Op-Amp V_OS!
  const mcInv = await runNgspiceMonteCarlo(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    sweepInput: 'IN',
    primaryOutput: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    numRuns: 100,
  });
  check(mcInv.mode === 'switching_vm' && mcInv.numRuns === 100, 'BSIM4 Inverter .MC ran 100 real solves', `N=${mcInv.numRuns}`);
  check(
    Math.abs(mcInv.mean - invDc.metrics.vm * 1000) < 35 && mcInv.sigma > 2 && mcInv.sigma < 80,
    'BSIM4 Inverter .MC mean matches Vm & physical Pelgrom sigma',
    `μ=${mcInv.mean}mV vs Vm=${(invDc.metrics.vm * 1000).toFixed(1)}mV, σ=±${mcInv.sigma}mV (${mcInv.solveMs}ms)`
  );

  const mcOpAmp = await runNgspiceMonteCarlo(factory, {
    mosfets: opEx.mosfets,
    nets: opEx.nets,
    tech: sky130,
    sweepInput: opPreset.nonInvInput || 'VIP',
    primaryOutput: opPreset.primaryOut || 'VOUT',
    fixedInputs: opBias,
    vddVoltage: 1.8,
    numRuns: 100,
    nonInvInput: opPreset.nonInvInput,
    invFeedbackInput: opPreset.invFeedbackInput,
    mnaOpts: { passives: opPreset.defaultPassives },
  });
  check(mcOpAmp.mode === 'diff_offset' && mcOpAmp.numRuns === 100, 'BSIM4 Miller Op-Amp .MC ran 100 real unity-gain V_OS solves', `N=${mcOpAmp.numRuns}`);
  check(
    Math.abs(mcOpAmp.mean) < 120 && mcOpAmp.sigma > 2 && mcOpAmp.sigma < 100,
    'BSIM4 Miller Op-Amp .MC physical input-referred offset V_OS distribution',
    `μ=${mcOpAmp.mean}mV, σ=±${mcOpAmp.sigma}mV, 3σ=±${mcOpAmp.threeSigma}mV (${mcOpAmp.solveMs}ms)`
  );
  console.log(
    `  [INFO] BSIM4 .MC (100 trials): Inv VM=${mcInv.mean}±${mcInv.sigma}mV (${mcInv.solveMs}ms) | Miller Op-Amp V_OS=${mcOpAmp.mean}±${mcOpAmp.sigma}mV (${mcOpAmp.solveMs}ms)`
  );

  // 8C. Real BSIM4 2-Port RF S-Parameter & Z-Parameter Network Analyzer (Post vs Pre PEX)
  const rfRes = await runNgspiceRfNetwork(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    passives: invEx.passives,
    tech: sky130,
    port1: 'IN',
    port2: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    z0Ohm: 50,
    loadCapFf: 15,
    includeLoadCap: false,
  });
  check(rfRes.points.length >= 60 && rfRes.prePoints.length >= 60, 'BSIM4 2-Port RF returned >=60 frequency points (Post & Pre)', `post=${rfRes.points.length} pre=${rfRes.prePoints.length}`);
  check(
    rfRes.points[0].s11.mag > 0.95 && rfRes.points[0].s11.mag <= 1.01,
    'BSIM4 2-Port RF low-freq |S11| ~ 1 (high-Z capacitive MOSFET gate)',
    `|S11(1MHz)|=${rfRes.points[0].s11.mag.toFixed(4)}`
  );
  check(
    rfRes.points[0].s21.mag > 0.01 && rfRes.points[0].z11.mag > 1e5,
    'BSIM4 2-Port RF physical forward S21 & high capacitive |Z11|',
    `S21=${rfRes.points[0].s21.magDb}dB |Z11|=${(rfRes.points[0].z11.mag / 1e6).toFixed(2)}MΩ fT=${rfRes.metrics.ftGHz}GHz (${rfRes.solveMs}ms)`
  );
  console.log(
    `  [INFO] Sky130 BSIM4 2-Port RF (50Ω): S21=${rfRes.metrics.s21LowFreqDb}dB | S11_min=${rfRes.metrics.s11MinDb}dB | K_min=${rfRes.metrics.minRollettK} | fT=${rfRes.metrics.ftGHz ?? '—'}GHz | fmax=${rfRes.metrics.fmaxGHz ?? '—'}GHz (${rfRes.solveMs}ms)`
  );

  // 8D. Universal Non-Hardcoded Port Selection Verification (Single-Ended 10Hz .AC, Fast TS Diff .AC, Custom Driven Pin, MC Single-Ended Override)
  const seInvAc = await runNgspiceAcBode(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    acInput: 'IN',
    acOutput: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    loadCapFf: 15,
    isDifferential: false,
  });
  check(
    seInvAc.points.length >= 60 && seInvAc.points[0].freqHz <= 15,
    'Single-ended BSIM4 .AC starts at 10 Hz (never truncated at 1 kHz)',
    `f0=${seInvAc.points[0]?.freqHz}Hz, pts=${seInvAc.points.length}`
  );

  const fastDiffAc = runSpiceAcBodeAnalysis(
    opEx.mosfets,
    opEx.nets,
    sky130,
    opPreset.nonInvInput || 'VIP',
    {},
    1.8,
    50,
    84,
    opBias,
    opPreset.primaryOut || 'VOUT',
    { passives: opPreset.defaultPassives },
    opPreset.invFeedbackInput || 'VIN'
  );
  check(
    fastDiffAc.points.length >= 60 && fastDiffAc.points[0].freqHz <= 15 && fastDiffAc.metrics.dcGainDb > 20,
    'Fast TS Differential .AC honors explicit In(+) / In(-) ports from 10 Hz',
    `Av0=${fastDiffAc.metrics.dcGainDb}dB, f0=${fastDiffAc.points[0]?.freqHz}Hz`
  );

  // Custom user-driven pin (e.g. driving an internal/output node explicitly in pinStimuli!)
  const customPinTran = await runNgspiceTransient(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    config: {
      durationNs: 1.0,
      stepPs: 10,
      basePeriodNs: 1.0,
      riseTimePs: 20,
      loadCapFf: 10,
      supplyVdd: 1.8,
      pinStimuli: {
        IN: { kind: 'low' },
        OUT: { kind: 'dc', dcV: 0.77 },
      },
      primaryInputOverride: 'OUT',
      primaryOutputOverride: 'OUT',
    },
  });
  const lastOutV = customPinTran.points[customPinTran.points.length - 1]?.nodeVoltages['OUT'] ?? 0;
  check(
    Math.abs(lastOutV - 0.77) < 0.02,
    'BSIM4 .TRAN drives ANY custom user-selected pin in pinStimuli (not restricted to auto-classified inputs)',
    `V(OUT)=${lastOutV.toFixed(3)}V (target 0.770V)`
  );

  const mcForceSingle = await runNgspiceMonteCarlo(factory, {
    mosfets: opEx.mosfets,
    nets: opEx.nets,
    tech: sky130,
    sweepInput: opPreset.nonInvInput || 'VIP',
    primaryOutput: opPreset.primaryOut || 'VOUT',
    fixedInputs: opBias,
    vddVoltage: 1.8,
    numRuns: 30,
    forceSingleEnded: true,
    mnaOpts: { passives: opPreset.defaultPassives },
  });
  check(
    mcForceSingle.mode === 'switching_vm' && mcForceSingle.numRuns === 30,
    'BSIM4 .MC honors explicit Single-Ended mode override even on differential topologies',
    `mode=${mcForceSingle.mode}, N=${mcForceSingle.numRuns}`
  );

  // 8E. Floating Unconnected Polygon Immunity Test (Drawing empty-space Poly/Metal MUST NOT perturb .TRAN DC OP or I_DD!)
  const invBaseTran = await runNgspiceTransient(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    config: {
      durationNs: 2.5,
      stepPs: 2,
      basePeriodNs: 2.0,
      riseTimePs: 20,
      loadCapFf: 10,
      supplyVdd: 1.8,
      integrationMethod: 'trapezoidal',
    },
  });
  const netsWithFloatingPoly = [
    ...invEx.nets,
    {
      id: 'net_floating_poly',
      name: 'NET_5',
      isGround: false,
      isSupply: false,
      totalCapFf: 14.25,
      tiles: [{ id: 't_flt', layer: 'poly' as const, x1: 80, y1: 10, x2: 120, y2: 70 }],
      layerBreakdown: { poly: { areaLambda2: 2400, perimLambda: 200 } },
      connectedTerminals: [],
    },
  ];
  const invFloatTran = await runNgspiceTransient(factory, {
    mosfets: invEx.mosfets,
    nets: netsWithFloatingPoly as typeof invEx.nets,
    tech: sky130,
    config: {
      durationNs: 2.5,
      stepPs: 2,
      basePeriodNs: 2.0,
      riseTimePs: 20,
      loadCapFf: 10,
      supplyVdd: 1.8,
      integrationMethod: 'trapezoidal',
    },
  });
  const vOutT0Base = invBaseTran.points[0]?.nodeVoltages['OUT'] ?? 0;
  const vOutT0Float = invFloatTran.points[0]?.nodeVoltages['OUT'] ?? 0;
  check(
    vOutT0Float > 1.75 && Math.abs(vOutT0Float - vOutT0Base) < 0.005,
    'Floating unconnected Poly island does NOT trigger uic 0V startup artifact',
    `Vout(t=0): base=${vOutT0Base.toFixed(4)}V vs float=${vOutT0Float.toFixed(4)}V`
  );
  check(
    Math.abs(invFloatTran.metrics.avgPowerUw - invBaseTran.metrics.avgPowerUw) < 0.05 &&
      Math.abs(invFloatTran.metrics.peakCurrentUa - invBaseTran.metrics.peakCurrentUa) < 1.0 &&
      invFloatTran.metrics.tpHLPs === invBaseTran.metrics.tpHLPs &&
      invFloatTran.metrics.tpLHPs === invBaseTran.metrics.tpLHPs,
    'Floating unconnected Poly island yields IDENTICAL BSIM4 .TRAN power, peak Idd & delays',
    `Pavg: ${invBaseTran.metrics.avgPowerUw} vs ${invFloatTran.metrics.avgPowerUw}µW | Ipk: ${invBaseTran.metrics.peakCurrentUa} vs ${invFloatTran.metrics.peakCurrentUa}µA | tpd: ${invBaseTran.metrics.tpHLPs}/${invBaseTran.metrics.tpLHPs} vs ${invFloatTran.metrics.tpHLPs}/${invFloatTran.metrics.tpLHPs}ps`
  );

  // 8F. Static CMOS .OP Region Classification (Deep Triode Vds=0V MUST be LINEAR, NOT CUTOFF!)
  const opIn0 = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    fixedInputs: { IN: 0 },
    vddVoltage: 1.8,
    loadCapFf: 10,
    primaryOutNet: 'OUT',
  });
  const opIn1 = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    fixedInputs: { IN: 1.8 },
    vddVoltage: 1.8,
    loadCapFf: 10,
    primaryOutNet: 'OUT',
  });
  const opInMid = await runNgspiceDcOp(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    fixedInputs: { IN: invDc.metrics.vm },
    vddVoltage: 1.8,
    loadCapFf: 10,
    primaryOutNet: 'OUT',
  });
  const nmosId = invEx.mosfets.find((m) => m.type === 'nmos')!.id;
  const pmosId = invEx.mosfets.find((m) => m.type === 'pmos')!.id;
  check(
    opIn0.mosfetOps[nmosId]?.region === 'CUTOFF' && opIn0.mosfetOps[pmosId]?.region === 'LINEAR',
    'Inverter .OP @ IN=0V: NMOS=CUTOFF, PMOS=LINEAR (deep triode Vds=0V)',
    `NMOS=${opIn0.mosfetOps[nmosId]?.region}, PMOS=${opIn0.mosfetOps[pmosId]?.region}`
  );
  check(
    opIn1.mosfetOps[nmosId]?.region === 'LINEAR' && opIn1.mosfetOps[pmosId]?.region === 'CUTOFF',
    'Inverter .OP @ IN=1.8V: NMOS=LINEAR (deep triode Vds=0V), PMOS=CUTOFF',
    `NMOS=${opIn1.mosfetOps[nmosId]?.region}, PMOS=${opIn1.mosfetOps[pmosId]?.region}`
  );
  check(
    opInMid.mosfetOps[nmosId]?.region === 'SATURATION' && opInMid.mosfetOps[pmosId]?.region === 'SATURATION',
    'Inverter .OP @ IN=VM: BOTH NMOS & PMOS=SATURATION',
    `NMOS=${opInMid.mosfetOps[nmosId]?.region}, PMOS=${opInMid.mosfetOps[pmosId]?.region}`
  );

  // 9. Pro SPICE Full Signal (PULSE 7-param, SIN 6-param, PWL, T_start) & Custom Sweep Bounds
  console.log('\n=== 9. PRO SPICE SIGNAL & SWEEP PARAMETER SUITE ===');

  // 9A. Asymmetric 7-param PULSE(V1=0.2 V2=1.6 TD=0.5n TR=50p TF=100p PW=0.75n PER=3.0n)
  const customPulse = {
    kind: 'clock' as const,
    vLowV: 0.2,
    vHighV: 1.6,
    delayNs: 0.5,
    risePs: 50,
    fallPs: 100,
    pulseWidthNs: 0.75,
    periodNs: 3.0,
  };
  check(
    Math.abs(evalPinStimulusVoltage(0.2, 0, 1.8, 2.0, 0.02, customPulse) - 0.2) < 1e-4 &&
      Math.abs(evalPinStimulusVoltage(0.525, 0, 1.8, 2.0, 0.02, customPulse) - 0.9) < 1e-3 &&
      Math.abs(evalPinStimulusVoltage(0.9, 0, 1.8, 2.0, 0.02, customPulse) - 1.6) < 1e-4 &&
      Math.abs(evalPinStimulusVoltage(1.35, 0, 1.8, 2.0, 0.02, customPulse) - 0.9) < 1e-3 &&
      Math.abs(evalPinStimulusVoltage(2.0, 0, 1.8, 2.0, 0.02, customPulse) - 0.2) < 1e-4 &&
      Math.abs(evalPinStimulusVoltage(3.9, 0, 1.8, 2.0, 0.02, customPulse) - 1.6) < 1e-4,
    '7-param PULSE(V1 V2 TD TR TF PW PER) evaluates exact rise, asymmetric PW, fall & repeat period'
  );

  // 9B. Full 6-param SIN(VO=0.9 VA=200mV FREQ=500MHz TD=0.5n THETA=0.5/us PHI=90deg)
  const customSin = {
    kind: 'sine' as const,
    dcV: 0.9,
    ampMv: 200,
    freqMHz: 500,
    delayNs: 0.5,
    dampingPerUs: 0.5,
    phaseDeg: 90,
  };
  const vSinPreTd = evalPinStimulusVoltage(0.2, 0, 1.8, 2.0, 0.02, customSin);
  const vSinPostDamp = evalPinStimulusVoltage(2.5, 0, 1.8, 2.0, 0.02, customSin); // dt=2ns -> 1 full cycle, damp=exp(-0.001)
  check(
    Math.abs(vSinPreTd - 1.1) < 1e-3 && Math.abs(vSinPostDamp - (0.9 + 0.2 * Math.exp(-0.001))) < 1e-3,
    '6-param SIN(VO VA FREQ TD THETA PHI) honors delay TD, phase PHI & damping THETA',
    `preTD=${vSinPreTd.toFixed(4)}V post=${vSinPostDamp.toFixed(4)}V`
  );

  // 9C. PWL parser & evaluator + native ngspice-46 PWL & T_start execution
  const pwlSpec = '0n 0, 0.4n 0, 0.5n 1.8, 1.5n 1.8, 1.6n 0.9, 2.4n 0';
  const parsedPwl = parsePwlSpec(pwlSpec, 1.8);
  check(
    parsedPwl.length === 6 &&
      Math.abs(evalPinStimulusVoltage(0.45, 0, 1.8, 2.0, 0.02, { kind: 'pwl', pwlSpec }) - 0.9) < 1e-3 &&
      Math.abs(evalPinStimulusVoltage(1.6, 0, 1.8, 2.0, 0.02, { kind: 'pwl', pwlSpec }) - 0.9) < 1e-3,
    'PWL parser & linear interpolator evaluate exact custom waveforms'
  );
  const ngPwlTran = await runNgspiceTransient(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    config: {
      durationNs: 2.5,
      tStartNs: 0.3,
      stepPs: 10,
      basePeriodNs: 2.0,
      riseTimePs: 20,
      loadCapFf: 10,
      supplyVdd: 1.8,
      pinStimuli: { IN: { kind: 'pwl', pwlSpec } },
    },
  });
  check(
    ngPwlTran.netlist.includes('PWL(') &&
      ngPwlTran.netlist.includes('0.3000n') &&
      ngPwlTran.points.length > 20 &&
      ngPwlTran.points[0].timeNs >= 0.29,
    'ngspice-46 emits & solves PWL + T_start (.tran tstep tstop tstart)',
    `pts=${ngPwlTran.points.length} t0=${ngPwlTran.points[0]?.timeNs}ns`
  );
  const fastTStartTran = runSpiceTransient(invEx.mosfets, invEx.nets, sky130, {
    durationNs: 3.0,
    tStartNs: 0.5,
    stepPs: 10,
    basePeriodNs: 2.0,
    riseTimePs: 20,
    loadCapFf: 10,
    supplyVdd: 1.8,
    pinStimuli: { IN: customPulse },
  });
  check(
    fastTStartTran.points.length > 20 && fastTStartTran.points[0].timeNs >= 0.499,
    'Fast TS .TRAN honors T_start window recording & 7-param PULSE',
    `pts=${fastTStartTran.points.length} t0=${fastTStartTran.points[0]?.timeNs}ns`
  );

  // 9D. Custom .DC sweep range (V_start=0.5V, V_stop=1.3V, V_step=20mV) in BOTH engines
  const fastDcZoom = runSpiceDcSweep(invEx.mosfets, invEx.nets, sky130, 'IN', {}, 1.8, 80, undefined, 'OUT', undefined, {
    vStartV: 0.5,
    vStopV: 1.3,
    vStepV: 0.02,
  });
  const ngDcZoom = await runNgspiceDcSweep(factory, {
    mosfets: invEx.mosfets,
    nets: invEx.nets,
    tech: sky130,
    sweepInput: 'IN',
    primaryOutput: 'OUT',
    fixedInputs: {},
    vddVoltage: 1.8,
    vStartV: 0.5,
    vStopV: 1.3,
    vStepV: 0.02,
  });
  check(
    Math.abs(fastDcZoom.points[0].vIn - 0.5) < 0.01 &&
      Math.abs(fastDcZoom.points[fastDcZoom.points.length - 1].vIn - 1.3) < 0.01 &&
      Math.abs(ngDcZoom.points[0].vIn - 0.5) < 0.01 &&
      Math.abs(ngDcZoom.points[ngDcZoom.points.length - 1].vIn - 1.3) < 0.01,
    '.DC custom sweep range (0.5V -> 1.3V @ 20mV) works identically in Fast TS & ngspice-46',
    `TS=[${fastDcZoom.points[0].vIn}..${fastDcZoom.points[fastDcZoom.points.length - 1].vIn}] NG=[${ngDcZoom.points[0].vIn}..${ngDcZoom.points[ngDcZoom.points.length - 1].vIn}]`
  );

  // 9E. Custom .AC, S-Param & .NOISE frequency range (fStartHz, fStopHz, ptsPerDec)
  const fastAcBand = runSpiceAcBodeAnalysis(
    invEx.mosfets, invEx.nets, sky130, 'IN', {}, 1.8, 15, 60, undefined, 'OUT', undefined, undefined,
    { fStartHz: 1e3, fStopHz: 1e8, ptsPerDec: 12 }
  );
  const ngAcBand = await runNgspiceAcBode(factory, {
    mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, acInput: 'IN', acOutput: 'OUT',
    fixedInputs: {}, vddVoltage: 1.8, loadCapFf: 15, fStartHz: 1e3, fStopHz: 1e8, ptsPerDec: 12,
  });
  const fastRfBand = runSpiceRfNetworkAnalysis(
    invEx.mosfets, invEx.nets, sky130, 'IN', 'OUT', {}, 1.8, 75, 10, false, 60, undefined, undefined,
    { fStartHz: 1e7, fStopHz: 1e10, ptsPerDec: 10 }
  );
  const ngNoiseBand = await runNgspiceNoise(factory, {
    mosfets: invEx.mosfets, nets: invEx.nets, tech: sky130, port1: 'IN', port2: 'OUT',
    fixedInputs: {}, vddVoltage: 1.8, sourceResOhm: 200, tempC: 27, loadCapFf: 10,
    fStartHz: 1e2, fStopHz: 1e7, ptsPerDec: 8,
  });
  const fastNoiseBand = runSpiceNoiseAnalysis(
    invEx.mosfets, invEx.nets, sky130, 'IN', 'OUT', {}, 1.8, 200, 27, 10, 60, undefined, undefined,
    { fStartHz: 1e2, fStopHz: 1e7, ptsPerDec: 8 }
  );
  check(
    Math.abs(fastAcBand.points[0].freqHz - 1e3) < 5 &&
      Math.abs(ngAcBand.points[0].freqHz - 1e3) < 5 &&
      Math.abs(fastRfBand.points[0].freqHz - 1e7) < 5e4 &&
      fastRfBand.z0Ohm === 75 &&
      Math.abs(ngNoiseBand.points[0].freqHz - 1e2) < 2 &&
      Math.abs(fastNoiseBand.points[0].freqHz - 1e2) < 2,
    'Custom .AC / S-Param (Z0=75Ω) / .NOISE frequency bounds & pts/dec work in BOTH Fast TS & ngspice-46'
  );

  console.log(`\nNGSPICE BSIM4 PHYSICS SUITE: ${passed} PASSED, ${failed} FAILED`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
