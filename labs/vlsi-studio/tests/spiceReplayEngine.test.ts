/**
 * Replay SPICE on Silicon — Physics, Interpolation, Conduction & Colormap Test Suite
 */
import assert from 'node:assert/strict';
import createNgspice from '@o.z/ngspice-wasm';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { TECH_PRESETS } from '../src/data/defaultTech';
import { extractLayout } from '../src/engine/extractor';
import { runSpiceTransient } from '../src/engine/spiceSimulator';
import { runNgspiceTransient } from '../src/engine/ngspiceCore';
import {
  buildSpiceReplaySummary,
  formatReplayTime,
  lookupReplayVoltage,
  sampleSpiceReplayFrame,
  voltageToSiliconColor,
} from '../src/engine/spiceReplayEngine';
import {
  buildSiliconFlowNetwork,
  solveSiliconFlowCurrents,
} from '../src/engine/siliconCurrentFlow';
import {
  buildMosfetChannel3DGeos,
  computeLiveNetCurrentMap,
  layerToReplayStyleBucket,
  packLiveSlot,
  packReplayTexturePixels,
  REPLAY_STYLE_BUCKETS,
  REPLAY_TEX_MAX_NETS,
} from '../src/engine/siliconWalkReplay';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
}

const sky130 = TECH_PRESETS[0];
const invCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter')!;
const invExt = extractLayout(invCell.boxes, invCell.labels, sky130);
const invTran = runSpiceTransient(invExt.mosfets, invExt.nets, sky130, {
  durationNs: 2.0,
  stepPs: 10,
  basePeriodNs: 1.0,
  riseTimePs: 40,
  loadCapFf: 15,
  supplyVdd: 1.8,
  pinStimuli: {
    IN: { kind: 'unit_step', stepDelayNs: 0.3, risePs: 50, vLowV: 0, vHighV: 1.8 },
  },
});

const invTranClock = runSpiceTransient(invExt.mosfets, invExt.nets, sky130, {
  durationNs: 2.0,
  stepPs: 10,
  basePeriodNs: 1.0,
  riseTimePs: 40,
  loadCapFf: 15,
  supplyVdd: 1.8,
  pinStimuli: {
    IN: { kind: 'clock' },
  },
});

check('Summary extracts valid duration, I_DD sparkline & switching spike markers on CMOS Inverter (Step & Clock)', () => {
  assert.ok(invTran.points.length > 50, 'Expected rich .TRAN waveform points');
  const sum = buildSpiceReplaySummary(invTran, 1.8);
  assert.ok(sum.durationNs > 1.9, `Expected ~2ns duration, got ${sum.durationNs}`);
  assert.equal(sum.iddSparkline.length, 96);
  assert.ok(sum.peakIddUa > 0.5, `Expected nonzero crowbar I_DD on falling output step, got ${sum.peakIddUa}`);
  assert.ok(sum.spikeFracs.length >= 1, 'Expected switching spike marker even on falling-output Unit Step');
  assert.equal(sum.isSmallSignalAnalog, false, 'Full-rail digital step should NOT flag small-signal analog');

  const sumClk = buildSpiceReplaySummary(invTranClock, 1.8);
  assert.ok(sumClk.peakIddUa > 30, `Expected strong VDD charging spike on clock pulse, got ${sumClk.peakIddUa}`);
  assert.ok(sumClk.spikeFracs.length >= 2, `Expected multiple switching spike markers on clock, got ${sumClk.spikeFracs.length}`);
});

check('CMOS Inverter Replay: before step (IN=0 -> OUT=VDD), at switching edge (live MOSFET discharge power!), after step (IN=VDD -> OUT=0)', () => {
  const sum = buildSpiceReplaySummary(invTran, 1.8);
  const pmos = invExt.mosfets.find((m) => m.type === 'pmos')!;
  const nmos = invExt.mosfets.find((m) => m.type === 'nmos')!;

  // t ~ 0.1 ns (before rising edge at 0.3ns): IN=0V, OUT~1.8V -> PMOS ON/LIN, NMOS OFF
  const fPre = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.05, sum)!;
  assert.ok(fPre.nodeVoltages.IN < 0.1, `Expected IN~0V before step, got ${fPre.nodeVoltages.IN}`);
  assert.ok(fPre.nodeVoltages.OUT > 1.65, `Expected OUT~1.8V before step, got ${fPre.nodeVoltages.OUT}`);
  assert.equal(fPre.mosfetStates[nmos.id].region, 'OFF');

  // At switching spike marker: live conducting MOSFET & nonzero dynamic channel power!
  const spikeFrac = sum.spikeFracs[0];
  const fSpike = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, spikeFrac, sum)!;
  assert.ok(fSpike.activeMosCount >= 1, 'At least 1 MOSFET must conduct during switching spike');
  const totalMosPower = Object.values(fSpike.mosfetStates).reduce((s, m) => s + m.powerUw, 0);
  assert.ok(totalMosPower > 1, `Expected live MOSFET channel dissipation at switching edge, got ${totalMosPower}`);

  // t ~ 1.6 ns (well after step): IN=1.8V, OUT~0V -> NMOS ON, PMOS OFF
  const fPost = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.85, sum)!;
  assert.ok(fPost.nodeVoltages.IN > 1.7, `Expected IN~1.8V after step, got ${fPost.nodeVoltages.IN}`);
  assert.ok(fPost.nodeVoltages.OUT < 0.1, `Expected OUT~0V after step, got ${fPost.nodeVoltages.OUT}`);
  assert.equal(fPost.mosfetStates[pmos.id].region, 'OFF');
});

check('Sub-sample linear interpolation smoothly bridges fractional time between SPICE points', () => {
  const sum = buildSpiceReplaySummary(invTran, 1.8);
  const fA = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.15, sum)!;
  const fMid = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.155, sum)!;
  const fB = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.16, sum)!;
  assert.ok(fMid.timeNs > fA.timeNs && fMid.timeNs < fB.timeNs);
  assert.ok(Number.isFinite(fMid.nodeDvDt.IN));
});

check('Continuous voltage colormap handles 0V, VDD/2, VDD, Miller overshoot/undershoot & analog ΔV contrast', () => {
  const cLow = voltageToSiliconColor(0, 1.8);
  const cMid = voltageToSiliconColor(0.9, 1.8);
  const cHigh = voltageToSiliconColor(1.8, 1.8);
  const cOver = voltageToSiliconColor(1.95, 1.8);
  const cUnder = voltageToSiliconColor(-0.15, 1.8);
  assert.notEqual(cLow.stroke, cMid.stroke);
  assert.notEqual(cMid.stroke, cHigh.stroke);
  assert.equal(cOver.isOvershoot, true);
  assert.equal(cUnder.isUndershoot, true);

  // Small-signal AC boost expands 0.88V..0.92V around 0.90V across full colormap!
  const stats = { minV: 0.88, maxV: 0.92, midV: 0.9, spanV: 0.04 };
  const cAcLow = voltageToSiliconColor(0.88, 1.8, { boostAnalogContrast: true, swingStats: stats });
  const cAcHigh = voltageToSiliconColor(0.92, 1.8, { boostAnalogContrast: true, swingStats: stats });
  assert.ok(cAcHigh.u - cAcLow.u > 0.75, `Expected expanded ΔV range, got ${cAcLow.u} -> ${cAcHigh.u}`);
});

check('Supply lookup & time formatting helpers handle ps, ns, µs & rail aliases cleanly', () => {
  assert.equal(lookupReplayVoltage({}, 'VDD', 1.8), 1.8);
  assert.equal(lookupReplayVoltage({}, 'VSS', 1.8), 0);
  assert.equal(formatReplayTime(0.4125), '412.5 ps');
  assert.equal(formatReplayTime(1.5), '1.500 ns');
});

check('Falstad Kirchhoff Silicon Flow Network solves exact wire & channel currents on CMOS Inverter & Miller Op-Amp', () => {
  // 1. CMOS Inverter at switching edge
  const invNet = buildSiliconFlowNetwork(
    invExt.nets,
    invExt.mosfets,
    invExt.passives ?? [],
    invCell.labels,
    sky130
  );
  assert.ok(invNet.segments.length >= 6, `Expected >=6 flow segments on Inverter, got ${invNet.segments.length}`);
  assert.equal(invNet.channelSegByMosId.size, invExt.mosfets.length);

  const sumClk = buildSpiceReplaySummary(invTranClock, 1.8);
  const fSpike = sampleSpiceReplayFrame(invTranClock, invExt.mosfets, sky130, 1.8, sumClk.spikeFracs[0], sumClk)!;
  const invCur = solveSiliconFlowCurrents(invNet, fSpike);
  const activeWireCount = invNet.segments.filter(
    (s) => s.kind === 'wire' && Math.abs(invCur.get(s.id) ?? 0) > 0.5
  ).length;
  const activeChannelCount = invNet.segments.filter(
    (s) => s.kind === 'channel' && Math.abs(invCur.get(s.id) ?? 0) > 0.5
  ).length;
  assert.ok(activeWireCount >= 2, `Expected live moving wire segments on Inverter, got ${activeWireCount}`);
  assert.ok(activeChannelCount >= 1, `Expected live conducting channel segments on Inverter, got ${activeChannelCount}`);

  // Gate net IN must carry zero DC wire current
  const gateWireCur = invNet.segments
    .filter((s) => s.netName === 'IN')
    .reduce((mx, s) => Math.max(mx, Math.abs(invCur.get(s.id) ?? 0)), 0);
  assert.equal(gateWireCur, 0, 'Poly gate input IN should carry zero DC wire current');

  // 2. Two-Stage Miller CMOS Op-Amp (7 MOSFETs + Poly Rz + MIM Cc)
  const opampCell = EXAMPLE_CELLS.find((c) => c.id.toLowerCase().includes('miller'))!;
  const opExt = extractLayout(opampCell.boxes, opampCell.labels, sky130);
  const opNet = buildSiliconFlowNetwork(
    opExt.nets,
    opExt.mosfets,
    opExt.passives ?? [],
    opampCell.labels,
    sky130
  );
  assert.equal(opNet.channelSegByMosId.size, opExt.mosfets.length);
  assert.ok(opNet.segments.length >= 20, `Expected rich Op-Amp wire skeleton, got ${opNet.segments.length}`);

  // Evaluate synthetic biased Op-Amp frame (VDD=1.8, VBIAS=0.72, VIN=0.9, VIP=0.9, TAIL=0.26, V1=0.96, VOUT=0.9)
  const opFrame = sampleSpiceReplayFrame(
    {
      points: [
        {
          timeNs: 0,
          nodeVoltages: { VDD: 1.8, GND: 0, VBIAS: 0.72, VIN: 0.9, VIP: 0.9, TAIL: 0.26, V1: 0.96, VMID: 0.96, VOUT: 0.9, n1: 1.04 },
          iddUa: 80,
          powerUw: 144,
        },
        {
          timeNs: 1,
          nodeVoltages: { VDD: 1.8, GND: 0, VBIAS: 0.72, VIN: 0.92, VIP: 0.9, TAIL: 0.27, V1: 0.94, VMID: 0.95, VOUT: 0.85, n1: 1.03 },
          iddUa: 82,
          powerUw: 147,
        },
      ],
      inputNets: ['VIN', 'VIP'],
      outputNets: ['VOUT'],
      internalNets: ['TAIL', 'V1', 'VMID'],
      nodeCapsFf: {},
      metrics: invTran.metrics,
    },
    opExt.mosfets,
    sky130,
    1.8,
    0.5
  )!;
  const opCur = solveSiliconFlowCurrents(opNet, opFrame);
  const opActiveWires = opNet.segments.filter(
    (s) => s.kind === 'wire' && Math.abs(opCur.get(s.id) ?? 0) > 0.5
  ).length;
  const opActiveChannels = opNet.segments.filter(
    (s) => s.kind === 'channel' && Math.abs(opCur.get(s.id) ?? 0) > 0.5
  ).length;
  assert.ok(opActiveWires >= 8, `Expected >=8 live current-carrying wires on Miller Op-Amp, got ${opActiveWires}`);
  assert.ok(opActiveChannels >= 5, `Expected >=5 conducting MOSFET channels on Miller Op-Amp, got ${opActiveChannels}`);
});

console.log(`✅ Replay SPICE on Silicon Physics Test Suite (Fast TS): ${passed}/${passed} checks PASSED!`);

// 7. REAL ngspice-46 BSIM4.8.2 Exact Per-MOSFET (@m[id]) & Passive (@r[i]/@c[i]) Branch-Current Parity Test!
async function runRealBsim4BranchTests() {
  const opampCell = EXAMPLE_CELLS.find((c) => c.id.toLowerCase().includes('miller'))!;
  const opExt = extractLayout(opampCell.boxes, opampCell.labels, sky130);
  const ngOpTran = await runNgspiceTransient(createNgspice, {
    mosfets: opExt.mosfets,
    nets: opExt.nets,
    passives: opExt.passives,
    tech: sky130,
    config: {
      durationNs: 20,
      stepPs: 200,
      basePeriodNs: 20,
      riseTimePs: 100,
      loadCapFf: 50,
      supplyVdd: 1.8,
      pinStimuli: {
        VBIAS: { kind: 'dc', dcV: 0.72 },
        VIP: { kind: 'dc', dcV: 0.9 },
        VIN: { kind: 'sine', dcV: 0.9, ampMv: 10, freqMHz: 50 },
      },
    },
  });

  assert.equal(ngOpTran.hasExactBranchCurrents, true, 'ngspice-46 .TRAN MUST export exact BSIM4 branch currents!');
  assert.ok(ngOpTran.points.length >= 20, `Expected >=20 BSIM4 points, got ${ngOpTran.points.length}`);

  const midPt = ngOpTran.points[Math.floor(ngOpTran.points.length / 2)];
  assert.ok(midPt.mosfetCurrentsUa, 'Expected mosfetCurrentsUa on BSIM4 TranTimePoint');
  assert.equal(
    Object.keys(midPt.mosfetCurrentsUa!).length,
    opExt.mosfets.length,
    'Every single MOSFET in Miller Op-Amp must have exact BSIM4 @m[id]'
  );

  // KCL Conservation Check: Sum of exact BSIM4 currents of VDD-sourced PMOS devices must match real i(v_sup_vdd)!
  const vddPmosIds = opExt.mosfets
    .filter((m) => m.type === 'pmos' && (m.sourceNet === 'VDD' || m.drainNet === 'VDD'))
    .map((m) => m.id);
  const sumVddPmosUa = vddPmosIds.reduce((s, id) => s + (midPt.mosfetCurrentsUa![id] ?? 0), 0);
  const relErr = Math.abs(sumVddPmosUa - midPt.iddUa) / Math.max(1, midPt.iddUa);
  assert.ok(
    relErr < 0.08,
    `BSIM4 KCL mismatch on VDD rail: sum(PMOS)=${sumVddPmosUa.toFixed(2)}µA vs i(v_sup_vdd)=${midPt.iddUa.toFixed(2)}µA (err ${(relErr * 100).toFixed(1)}%)`
  );

  // Passives (Poly Rz + MIM Cc) must also have exact SPICE @r[i] / @c[i] branch currents!
  assert.ok(midPt.passiveCurrentsUa, 'Expected exact passiveCurrentsUa on Miller Op-Amp');
  assert.equal(
    Object.keys(midPt.passiveCurrentsUa!).length,
    (opExt.passives ?? []).length,
    'Every physical passive (Rz, Cc) must have exact @r[i]/@c[i] current'
  );

  // Replay frame must flag isExactSpiceCurrent = true and match exact BSIM4 values!
  const frame = sampleSpiceReplayFrame(ngOpTran, opExt.mosfets, sky130, 1.8, 0.5)!;
  assert.equal(frame.isExactSpiceCurrent, true);
  assert.ok(frame.activeMosCount >= 6, `Expected >=6 active BSIM4 MOSFETs in Miller Op-Amp, got ${frame.activeMosCount}`);

  // Solve full Kirchhoff silicon wire flow driven by exact BSIM4 currents!
  const opNet = buildSiliconFlowNetwork(opExt.nets, opExt.mosfets, opExt.passives ?? [], opampCell.labels, sky130);
  const opCur = solveSiliconFlowCurrents(opNet, frame);

  // Strict 100% Manhattan zero-diagonal invariant across ALL wires, channels, and passives!
  const diagSegs = opNet.segments.filter(
    (s) => Math.abs(s.x1 - s.x2) > 1e-3 && Math.abs(s.y1 - s.y2) > 1e-3
  );
  assert.equal(diagSegs.length, 0, `Expected 0 diagonal flow segments on Miller Op-Amp, found ${diagSegs.length}`);

  // Compact merged-rect graph (no 1x1λ Hanan fragmentation!)
  const maxNodesPerNet = opNet.netModels.reduce((mx, m) => Math.max(mx, m.nodeCount), 0);
  assert.ok(maxNodesPerNet <= 35, `Expected compact <=35 nodes/net, got ${maxNodesPerNet}`);

  // GND ('0') rail must carry full return current from both M2 and M4 into + GND!
  const gndActiveChains = opNet.chains.filter(
    (c) => c.netName === '0' && Math.abs((opCur.get(c.refSegId) ?? 0) * c.refSign) > 10
  );
  assert.ok(
    gndActiveChains.length >= 2,
    `Expected >=2 high-current return chains on GND ('0') rail (M2 & M4), got ${gndActiveChains.length}`
  );
  const gndReturnSumUa = gndActiveChains.reduce(
    (sum, c) => sum + Math.abs((opCur.get(c.refSegId) ?? 0) * c.refSign),
    0
  );
  assert.ok(
    gndReturnSumUa > midPt.iddUa * 0.75,
    `Expected GND rail return current (~${midPt.iddUa.toFixed(1)}µA), got ${gndReturnSumUa.toFixed(1)}µA`
  );

  // Dead-end M7 gate stub on V1 (x > 70) must carry 0 current (pruned/zero!)
  const v1GateStubChains = opNet.chains.filter(
    (c) =>
      c.netName === 'V1' &&
      c.points.some((p) => p.x > 72) &&
      Math.abs((opCur.get(c.refSegId) ?? 0) * c.refSign) > 0.05
  );
  assert.equal(v1GateStubChains.length, 0, 'Dead-end V1 -> M7 gate wire stub must carry zero DC/AC current');

  const activeWires = opNet.segments.filter((s) => s.kind === 'wire' && Math.abs(opCur.get(s.id) ?? 0) > 0.5).length;
  assert.ok(activeWires >= 8, `Expected >=8 live BSIM4 wire segments on Miller Op-Amp, got ${activeWires}`);

  // Silicon-native features: resting metal sea + Maxwell MIM cap dielectric + AC ΔI small-signal Q-point subtraction!
  assert.ok(opNet.restingWireChains.length >= 4, `Expected resting metal traces for standing electrons, got ${opNet.restingWireChains.length}`);
  assert.equal(opNet.capacitors.length, 1, 'Expected 1 Maxwell MIM capacitor dielectric field (CC) on Miller Op-Amp');

  const opSummary = buildSpiceReplaySummary(ngOpTran, 1.8, opExt.mosfets);
  assert.equal(opSummary.hasDcBiasAcSignal, true, 'Miller Op-Amp with DC bias + AC sine must flag hasDcBiasAcSignal');
  assert.ok(opSummary.peakAcCurrentUa > 0.5, `Expected clear small-signal AC current excursion, got ${opSummary.peakAcCurrentUa}`);

  // Sample peak sine excursion (frac ~ 0.25) in AC ΔI mode: M1 & M3 must swing in OPPOSITE phases while TAIL M2 stays near 0 (virtual AC ground!)
  const fPeakAc = sampleSpiceReplayFrame(ngOpTran, opExt.mosfets, sky130, 1.8, 0.25, opSummary)!;
  const acCur = solveSiliconFlowCurrents(opNet, fPeakAc, { acSmallSignalOnly: true, summary: opSummary });
  const dM1 = Math.abs(acCur.get('ch_M1') ?? 0);
  const dM3 = Math.abs(acCur.get('ch_M3') ?? 0);
  const dM2 = Math.abs(acCur.get('ch_M2') ?? 0);
  assert.ok(dM1 > 0.35 && dM3 > 0.35, `Expected clear BSIM4 AC differential swing (gm*vid/2 ~ 0.5µA) in M1 (${dM1.toFixed(2)}µA) & M3 (${dM3.toFixed(2)}µA)`);
  assert.ok(dM2 < Math.max(dM1, dM3) * 0.45, `Expected virtual AC ground cancellation in tail M2 (${dM2.toFixed(2)}µA vs M1=${dM1.toFixed(2)}µA)`);

  console.log(
    `✅ REAL ngspice-46 BSIM4.8.2 Exact Branch-Current Parity + Silicon Physics PASS! ` +
      `(Miller Op-Amp: sum(VDD PMOS)=${sumVddPmosUa.toFixed(2)}µA vs I_DD=${midPt.iddUa.toFixed(2)}µA, ` +
      `GND return=${gndReturnSumUa.toFixed(2)}µA, AC ΔI diff=${dM1.toFixed(2)}/${dM3.toFixed(2)}µA vs virtual-GND M2=${dM2.toFixed(2)}µA, ` +
      `0 diagonals, ${opNet.restingWireChains.length} resting traces, ${opNet.capacitors.length} cap E-field, KCL err=${(relErr * 100).toFixed(2)}%)`
  );

  // Digital CMOS NAND2 Guard: switched MOSFETs (min |I| = 0) MUST have I_Q = 0 (zero phantom offset in AC ΔI mode!)
  const nandCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_nand2')!;
  const nandExt = extractLayout(nandCell.boxes, nandCell.labels, sky130);
  const ngNandTran = await runNgspiceTransient(createNgspice, {
    mosfets: nandExt.mosfets,
    nets: nandExt.nets,
    passives: nandExt.passives,
    tech: sky130,
    config: {
      durationNs: 2.5,
      stepPs: 10,
      basePeriodNs: 1.0,
      riseTimePs: 40,
      loadCapFf: 10,
      supplyVdd: 1.8,
      pinStimuli: { A: { kind: 'clock' }, B: { kind: 'clock' } },
    },
  });
  const nandSum = buildSpiceReplaySummary(ngNandTran, 1.8, nandExt.mosfets);
  assert.equal(nandSum.hasDcBiasAcSignal, false, 'Digital CMOS NAND2 must NOT flag DC-biased analog AC mode');
  for (const m of nandExt.mosfets) {
    assert.equal(
      nandSum.meanMosfetSignedUa[m.id] ?? 0,
      0,
      `Switched digital MOSFET ${m.id} must have I_Q = 0 (no phantom negative spike-average current!)`
    );
  }
  console.log('✅ Digital CMOS NAND2 Zero-Phantom-Current Guard PASS! (All switched MOSFETs I_Q = 0.00 µA)');

  // 3D Silicon Explorer Live SPICE Replay GPU Palette & 3D Channel/Net Current Tests
  const invSum = buildSpiceReplaySummary(invTran, 1.8, invExt.mosfets);
  const fLow = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.05, invSum)!;
  const fSwitch = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.165, invSum)!;
  const fHigh = sampleSpiceReplayFrame(invTran, invExt.mosfets, sky130, 1.8, 0.85, invSum)!;

  assert.equal(layerToReplayStyleBucket('metal1', false), 0);
  assert.equal(layerToReplayStyleBucket('metal2', false), 1);
  assert.equal(layerToReplayStyleBucket('poly', false), 4);
  assert.equal(layerToReplayStyleBucket('via1', true), 7);
  assert.equal(packLiveSlot(12, 4), 12 * REPLAY_STYLE_BUCKETS + 4);
  assert.equal(packLiveSlot(REPLAY_TEX_MAX_NETS, 0), -1, 'Out-of-range net index must return -1');

  const netOrder = ['VDD', 'GND', 'IN', 'OUT'];
  const texLow = packReplayTexturePixels({
    netNames: netOrder,
    nodeVoltages: fLow.nodeVoltages,
    vdd: 1.8,
    colorMode: 'voltage',
    summary: invSum,
  });
  const texHigh = packReplayTexturePixels({
    netNames: netOrder,
    nodeVoltages: fHigh.nodeVoltages,
    vdd: 1.8,
    colorMode: 'voltage',
    summary: invSum,
  });
  assert.equal(texLow.width, 4);
  assert.equal(texLow.height, REPLAY_STYLE_BUCKETS);
  // Metal1 row (y=0), OUT column (x=3): transitions from HIGH (~1.8V radiant gold) to LOW (~0V cool sky-blue)!
  const outOff = (0 * 4 + 3) * 4;
  assert.ok(
    texLow.data[outOff] > texHigh.data[outOff] + 80,
    `Expected OUT M1 red channel to drop sharply from HIGH (${texLow.data[outOff]}) to LOW (${texHigh.data[outOff]})`
  );
  assert.ok(
    texLow.data[outOff + 3] > texHigh.data[outOff + 3] + 60,
    `Expected OUT M1 emissive alpha to drop sharply from HIGH (${texLow.data[outOff + 3]}) to LOW (${texHigh.data[outOff + 3]})`
  );

  // MOSFET 3D channel orientation & live switching net current map
  const geos = buildMosfetChannel3DGeos(invExt.mosfets, invCell.boxes, 0, 0);
  assert.equal(geos.length, invExt.mosfets.length, 'Every extracted MOSFET must yield a valid 3D channel box');
  const netCurSwitch = computeLiveNetCurrentMap(invExt.mosfets, fSwitch);
  assert.ok(
    (netCurSwitch['OUT'] ?? 0) > 1.0,
    `Expected non-zero live current/switching activity on OUT during edge, got ${netCurSwitch['OUT']}`
  );
  console.log('✅ 3D Silicon Explorer Live SPICE Replay GPU Palette & Current Streams PASS!');
}

await runRealBsim4BranchTests();
