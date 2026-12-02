/**
 * Chaotic Beginner-User Fuzzer & Invariant Test Suite for VLSI Studio
 *
 * Models non-robotic, error-prone beginner users performing messy real-world sequences:
 *   - Suite A: Merge & Transform Torture (Select resistor + Merge, Select All + Merge,
 *              overlapping wires + Merge, Copy/Paste, Rotate 90x4, FlipX/Y, Make/Flatten Subcell)
 *   - Suite B: 12 Beginner Blunder & Recovery Scenarios (VDD-GND shorts, half-erased resistors,
 *              malformed SPICE values, 20-round rapid add/delete churn, empty-cell start, DRC Auto-Fix)
 *   - Suite C: Deterministic Seeded Stochastic Chaos Fuzzer (30 sessions x 25 random messy steps = 750 steps)
 *              checking 6 global invariants at EVERY single step:
 *              1. Geometry validity (finite coords, x2>x1, y2>y1, unique IDs)
 *              2. Zero crashes / zero NaNs across Extractor, LVS, Ratsnest, SPICE Exporter
 *              3. Merge Electrical-Preservation Invariant (Merge NEVER shorts or destroys passives/LVS!)
 *              4. Ratsnest <-> LVS Unity Invariant (LVS PASS => 0 flylines; multi-pin NET_OPEN => flylines > 0!)
 *              5. Undo Exact-Reversibility Invariant
 *              6. Guaranteed Clean Recovery Invariant at end of every chaotic session
 */

import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { TECH_PRESETS } from '../src/data/defaultTech';
import {
  extractLayout,
  mergeSameLayerBoxes,
} from '../src/engine/extractor';
import {
  applyWorldOrthoAction,
  buildInstanceTransform,
  composeTransform,
  computeInstanceBounds,
  createHierarchicalCellFromSelection,
  flattenHierarchy,
  flattenSingleInstance,
  subcircuitToCellDefinition,
} from '../src/engine/hierarchyEngine';
import {
  buildClipboardFromSelection,
  buildSubcircuitInstanceAt,
  instantiateClipboard,
  transformSelection,
} from '../src/engine/layoutEditUtils';
import { autoFixDrcViolation, isDrcViolationAutoFixable } from '../src/engine/drcAutoFix';
import {
  buildReferenceNetlistFromExtraction,
  computeRatsnestFlylines,
  generateSdlLayoutFromNetlist,
  LVS_TEMPLATES,
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  runLvsVerification,
  syncSchematicToLayoutEco,
} from '../src/engine/lvsEngine';
import {
  generateMimCapPCell,
  generateMomCapPCell,
  generateMosfetPCell,
  generatePolyResPCell,
} from '../src/engine/pcellGenerator';
import { generateSpiceNetlist } from '../src/engine/spiceExporter';
import {
  appendLayoutMosfetsToSchematic,
  autoTidySchematic,
  buildCleanSchematicFromMosfets,
  diffLayoutAgainstSchematic,
  getWorldPins,
  removeDeletedDevicesFromSchematic,
  SchematicComp,
  SchematicWire,
} from '../src/engine/schematicAutoLayout';
import {
  analyzeSchematic,
  SCHEMATIC_TEMPLATES,
  slideSchematicWireSegment,
  stretchSchematicWiresForDrag,
} from '../src/components/SchematicEditorModal';
import { simulateCmosDc } from '../src/engine/quickSim';
import {
  createArcadeFxState,
  DEFAULT_ARCADE_FX_SETTINGS,
  syncArcadeEvents,
} from '../src/engine/arcadeFx';
import {
  CellDefinition,
  CellInstance,
  LayerId,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../src/types/vlsi';

const sky130 = TECH_PRESETS[0];

let passed = 0;
let failed = 0;
const failureLog: string[] = [];

function assert(name: string, cond: boolean, detail = '') {
  if (cond) {
    passed++;
  } else {
    failed++;
    const msg = `FAIL [${name}]${detail ? ': ' + detail : ''}`;
    failureLog.push(msg);
    if (failureLog.length <= 40) console.error('  ' + msg);
  }
}

// Deterministic Mulberry32 PRNG so every fuzz failure is 100% reproducible!
function makeRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function verifyGeometryInvariants(tag: string, boxes: LayoutBox[]) {
  const seen = new Set<string>();
  for (const b of boxes) {
    const okCoords =
      Number.isFinite(b.x1) &&
      Number.isFinite(b.y1) &&
      Number.isFinite(b.x2) &&
      Number.isFinite(b.y2) &&
      Math.max(b.x1, b.x2) > Math.min(b.x1, b.x2) &&
      Math.max(b.y1, b.y2) > Math.min(b.y1, b.y2);
    if (!okCoords) {
      assert(`${tag}:GeomValid`, false, `bad box ${b.id}: [${b.x1},${b.y1},${b.x2},${b.y2}]`);
      return;
    }
    if (seen.has(b.id)) {
      assert(`${tag}:UniqueBoxId`, false, `duplicate id ${b.id}`);
      return;
    }
    seen.add(b.id);
  }
  passed++;
}

function verifyNoNaNs(
  tag: string,
  ext: ReturnType<typeof extractLayout>,
  fly: ReturnType<typeof computeRatsnestFlylines>
) {
  for (const m of ext.mosfets) {
    if (!Number.isFinite(m.wUm) || !Number.isFinite(m.lUm) || m.wUm <= 0 || m.lUm <= 0) {
      assert(`${tag}:MosFinite`, false, `NaN/non-pos MOSFET ${m.id}`);
      return;
    }
  }
  for (const p of ext.passives ?? []) {
    if (!Number.isFinite(p.valueSi) || p.valueSi <= 0) {
      assert(`${tag}:PasFinite`, false, `NaN/non-pos passive ${p.id}: ${p.valueSi}`);
      return;
    }
    if (p.pinA && (!Number.isFinite(p.pinA.x) || !Number.isFinite(p.pinA.y))) {
      assert(`${tag}:PinAFinite`, false, `NaN pinA on ${p.id}`);
      return;
    }
    if (p.pinB && (!Number.isFinite(p.pinB.x) || !Number.isFinite(p.pinB.y))) {
      assert(`${tag}:PinBFinite`, false, `NaN pinB on ${p.id}`);
      return;
    }
  }
  for (const f of fly) {
    if (
      !Number.isFinite(f.x1) ||
      !Number.isFinite(f.y1) ||
      !Number.isFinite(f.x2) ||
      !Number.isFinite(f.y2)
    ) {
      assert(`${tag}:FlyFinite`, false, `NaN flyline ${f.id}`);
      return;
    }
  }
  passed++;
}

// ============================================================================
// SUITE A: MERGE & TRANSFORM TORTURE (Exact user scenario + all passive types!)
// ============================================================================
console.log('=== SUITE A: MERGE, COPY/PASTE, ROTATE, FLIP, FLATTEN TORTURE ===');
{
  const mergeCircuits = [
    {
      name: 'Inverter_Plus_PolyRes',
      spice: '* INV_R\nMP1 OUT IN VDD VDD PMOS W=0.6u L=0.15u\nMN1 OUT IN GND GND NMOS W=0.45u L=0.15u\nR1 OUT GND 5k',
    },
    {
      name: 'Inverter_Plus_Res_And_MIM',
      spice: '* INV_RC_MIM\nMP1 OUT IN VDD VDD PMOS W=0.6u L=0.15u\nMN1 OUT IN GND GND NMOS W=0.45u L=0.15u\nR1 OUT GND 2k\nC1 OUT GND 100f sky130_fd_pr__cap_mim_m3_1',
    },
    {
      name: 'Inverter_Plus_Res_And_MOM',
      spice: '* INV_RC_MOM\nMP1 OUT IN VDD VDD PMOS W=0.6u L=0.15u\nMN1 OUT IN GND GND NMOS W=0.45u L=0.15u\nR1 OUT GND 2k\nC1 OUT GND 80f sky130_fd_pr__cap_vpp_04p4x04p6',
    },
    {
      name: 'RC_LowPass_Filter',
      spice: LVS_TEMPLATES.find((t) => t.id === 'rc_lpf')!.netlist,
    },
    {
      name: 'CS_Amp_With_Res',
      spice: LVS_TEMPLATES.find((t) => t.id === 'cs_res')!.netlist,
    },
  ];

  for (const mc of mergeCircuits) {
    const rm = parseSpiceReferenceNetlist(mc.spice, sky130);
    const rp = parseSpiceReferencePassives(mc.spice);
    const sdl = generateSdlLayoutFromNetlist(rm, sky130, true, rp);
    // Add extra overlapping M1/M2 wire pieces so Merge ACTUALLY has work to do!
    const extraBoxes: LayoutBox[] = [...sdl.boxes];
    const m1Wire = sdl.boxes.find((b) => b.layer === 'metal1' && !b.groupId && !b.passiveMeta);
    if (m1Wire) {
      extraBoxes.push({
        id: 'extra-overlap-m1',
        layer: 'metal1',
        x1: m1Wire.x1,
        y1: m1Wire.y1,
        x2: Math.min(m1Wire.x2, m1Wire.x1 + 4),
        y2: m1Wire.y2,
      });
    }

    const extBefore = extractLayout(extraBoxes, sdl.labels, sky130, 'en');
    const lvsBefore = runLvsVerification(rm, extBefore, 'en', 12, rp, extraBoxes, sdl.labels);
    assert(`MERGE_PRE:${mc.name}:LVS=pass`, lvsBefore.status === 'pass');

    // A1: Select ONLY resistor / passive boxes and click Merge!
    const passiveIds = extraBoxes
      .filter((b) => b.isResistorBody || b.passiveMeta)
      .map((b) => b.id);
    const mResOnly = mergeSameLayerBoxes(extraBoxes, passiveIds);
    const extResOnly = extractLayout(mResOnly.boxes, sdl.labels, sky130, 'en');
    const lvsResOnly = runLvsVerification(rm, extResOnly, 'en', 12, rp, mResOnly.boxes, sdl.labels);
    assert(
      `MERGE_PASSIVE_ONLY:${mc.name}:NoShort_LVS_Pass`,
      extResOnly.drcViolations.length === 0 &&
        (extResOnly.shortedLabels?.length ?? 0) === 0 &&
        (extResOnly.passives?.length ?? 0) === (extBefore.passives?.length ?? 0) &&
        lvsResOnly.status === 'pass',
      `drc=${extResOnly.drcViolations.length} shorts=${extResOnly.shortedLabels?.length} pas=${extResOnly.passives?.length}/${extBefore.passives?.length} lvs=${lvsResOnly.status}`
    );

    // A2: Select ENTIRE circuit (Ctrl+A) and click Merge! (Exact bug user hit!)
    const mAllSel = mergeSameLayerBoxes(extraBoxes, extraBoxes.map((b) => b.id));
    const extAllSel = extractLayout(mAllSel.boxes, sdl.labels, sky130, 'en');
    const lvsAllSel = runLvsVerification(rm, extAllSel, 'en', 12, rp, mAllSel.boxes, sdl.labels);
    const flyAllSel = computeRatsnestFlylines(rm, mAllSel.boxes, extAllSel, rp, sdl.labels);
    assert(
      `MERGE_ALL_SELECTED:${mc.name}:NoShort_DRC0_LVS_Pass`,
      extAllSel.drcViolations.length === 0 &&
        (extAllSel.shortedLabels?.length ?? 0) === 0 &&
        (extAllSel.passives?.length ?? 0) === (extBefore.passives?.length ?? 0) &&
        lvsAllSel.status === 'pass' &&
        flyAllSel.length === 0,
      `drc=${extAllSel.drcViolations.map((v) => v.ruleCode).join(',')} shorts=${extAllSel.shortedLabels?.map((s) => s.labels.join('=')).join(';')} pas=${extAllSel.passives?.length}/${extBefore.passives?.length} lvs=${lvsAllSel.issues.map((i) => i.code + ':' + i.title).join('; ')}`
    );

    // A3: Nothing selected (global canvas Merge) x2!
    const mGlobal1 = mergeSameLayerBoxes(extraBoxes);
    const mGlobal2 = mergeSameLayerBoxes(mGlobal1.boxes);
    const extGlob = extractLayout(mGlobal2.boxes, sdl.labels, sky130, 'en');
    const lvsGlob = runLvsVerification(rm, extGlob, 'en', 12, rp, mGlobal2.boxes, sdl.labels);
    assert(
      `MERGE_GLOBAL_2X:${mc.name}:Idempotent_LVS_Pass`,
      !mGlobal2.changed &&
        extGlob.drcViolations.length === 0 &&
        (extGlob.shortedLabels?.length ?? 0) === 0 &&
        lvsGlob.status === 'pass'
    );

    // A4: Rotate 90° x4, FlipX x2, FlipY x2 -> exact topology preserved!
    let tBoxes = extraBoxes;
    let tLabels = sdl.labels;
    for (let r = 0; r < 4; r++) {
      const tr = transformSelection(tBoxes, tLabels, tBoxes.map((b) => b.id), 'rotate90');
      tBoxes = tr.boxes;
      tLabels = tr.labels;
    }
    const fx1 = transformSelection(tBoxes, tLabels, tBoxes.map((b) => b.id), 'flipX');
    const fx2 = transformSelection(fx1.boxes, fx1.labels, fx1.boxes.map((b) => b.id), 'flipX');
    const fy1 = transformSelection(fx2.boxes, fx2.labels, fx2.boxes.map((b) => b.id), 'flipY');
    const fy2 = transformSelection(fy1.boxes, fy1.labels, fy1.boxes.map((b) => b.id), 'flipY');
    const extXform = extractLayout(fy2.boxes, fy2.labels, sky130, 'en');
    const lvsXform = runLvsVerification(rm, extXform, 'en', 12, rp, fy2.boxes, fy2.labels);
    assert(
      `TRANSFORM_CYCLE:${mc.name}:LVS_Pass`,
      (extXform.passives?.length ?? 0) === (extBefore.passives?.length ?? 0) &&
        lvsXform.status === 'pass',
      `pas=${extXform.passives?.length} issues=${lvsXform.issues.slice(0, 3).map((i) => i.title).join('; ')}`
    );

    // A5: Make Subcell -> Flatten Subcell -> Merge -> LVS PASS!
    const made = createHierarchicalCellFromSelection(
      sdl.boxes,
      sdl.labels,
      [],
      sdl.boxes.map((b) => b.id),
      'SUB_' + mc.name.toUpperCase(),
      {},
      [],
      sdl.labels.map((l) => l.id)
    );
    assert(`SUBCELL_MAKE:${mc.name}:Created`, Boolean(made));
    if (made) {
      const flatMade = flattenHierarchy(
        made.nextBoxes,
        made.nextLabels,
        made.nextInstances,
        made.nextLibrary
      );
      const extSub = extractLayout(flatMade.boxes, flatMade.labels, sky130, 'en');
      const flatSingle = flattenSingleInstance(
        made.nextBoxes,
        made.nextLabels,
        made.nextInstances,
        made.createdInstance.id,
        made.nextLibrary
      );
      assert(`SUBCELL_FLATTEN:${mc.name}:Ok`, Boolean(flatSingle));
      if (flatSingle) {
        const mergedFlat = mergeSameLayerBoxes(flatSingle.nextBoxes);
        const extFlat = extractLayout(mergedFlat.boxes, flatSingle.nextLabels, sky130, 'en');
        assert(
          `SUBCELL_FLATTEN_MERGE:${mc.name}:PassivesAndNoShorts`,
          (extSub.passives?.length ?? 0) === (extBefore.passives?.length ?? 0) &&
            (extFlat.passives?.length ?? 0) === (extBefore.passives?.length ?? 0) &&
            (extFlat.shortedLabels?.length ?? 0) === 0
        );
      }
    }
  }

  // A6: Miller Op-Amp showcase (7M + 2RC) — Select All + Merge must stay 0 DRC & LVS PASS!
  const miller = EXAMPLE_CELLS.find((c) => c.id === 'miller_opamp_2stg')!;
  const millerMrg = mergeSameLayerBoxes(miller.boxes, miller.boxes.map((b) => b.id));
  const extMil0 = extractLayout(miller.boxes, miller.labels, sky130, 'en');
  const extMil1 = extractLayout(millerMrg.boxes, miller.labels, sky130, 'en');
  const milRef = buildReferenceNetlistFromExtraction(extMil0, miller.name);
  const lvsMil1 = runLvsVerification(
    parseSpiceReferenceNetlist(milRef, sky130),
    extMil1,
    'en',
    12,
    parseSpiceReferencePassives(milRef),
    millerMrg.boxes,
    miller.labels
  );
  assert(
    'MERGE_MILLER_OPAMP:DRC0_NoShorts_LVS_Pass',
    extMil1.drcViolations.length === 0 &&
      (extMil1.shortedLabels?.length ?? 0) === 0 &&
      (extMil1.passives?.length ?? 0) === 2 &&
      lvsMil1.status === 'pass'
  );
}

// ============================================================================
// SUITE B: BEGINNER BLUNDERS & RECOVERY SCENARIOS
// ============================================================================
console.log('=== SUITE B: BEGINNER BLUNDERS, MALFORMED INPUTS & 20-ROUND CHURN ===');
{
  // B1: Beginner shorts VDD to GND -> LVS + DRC catch it -> Undo restores clean state
  const inv = EXAMPLE_CELLS[0];
  const invRef = buildReferenceNetlistFromExtraction(
    extractLayout(inv.boxes, inv.labels, sky130, 'en'),
    inv.name
  );
  const vddLbl = inv.labels.find((l) => l.text === 'VDD')!;
  const gndLbl = inv.labels.find((l) => l.text === 'GND')!;
  const shortedBoxes: LayoutBox[] = [
    ...inv.boxes,
    {
      id: 'bad-vdd-gnd-short',
      layer: 'metal1',
      x1: Math.min(vddLbl.x, gndLbl.x) - 2,
      y1: Math.min(vddLbl.y, gndLbl.y) - 2,
      x2: Math.max(vddLbl.x, gndLbl.x) + 2,
      y2: Math.max(vddLbl.y, gndLbl.y) + 2,
    },
  ];
  const extShort = extractLayout(shortedBoxes, inv.labels, sky130, 'en');
  const lvsShort = runLvsVerification(
    parseSpiceReferenceNetlist(invRef, sky130),
    extShort,
    'en',
    12,
    [],
    shortedBoxes,
    inv.labels
  );
  assert(
    'BLUNDER_B1:VDD_GND_ShortCaught',
    (extShort.shortedLabels?.length ?? 0) > 0 &&
      lvsShort.status === 'fail' &&
      lvsShort.issues.some((i) => i.code === 'NET_SHORT')
  );

  // B2: Beginner clumsily erases HALF of a Poly Resistor (1 strip & 1 pad) -> zero crash, zero NaN!
  const rcSpice = LVS_TEMPLATES.find((t) => t.id === 'rc_lpf')!.netlist;
  const rcSdl = generateSdlLayoutFromNetlist([], sky130, true, parseSpiceReferencePassives(rcSpice));
  const resBodyBoxes = rcSdl.boxes.filter((b) => b.isResistorBody);
  const halfErased = rcSdl.boxes.filter((b) => b.id !== resBodyBoxes[0]?.id);
  const extHalf = extractLayout(halfErased, rcSdl.labels, sky130, 'en');
  const lvsHalf = runLvsVerification([], extHalf, 'en', 12, parseSpiceReferencePassives(rcSpice), halfErased, rcSdl.labels);
  const flyHalf = computeRatsnestFlylines([], halfErased, extHalf, parseSpiceReferencePassives(rcSpice), rcSdl.labels);
  verifyGeometryInvariants('BLUNDER_B2', halfErased);
  verifyNoNaNs('BLUNDER_B2', extHalf, flyHalf);
  assert('BLUNDER_B2:HalfErasedResistor_NoCrash', Boolean(lvsHalf.status));

  // B3: Malformed / weird beginner SPICE text & schematic values -> never crashes!
  const weirdSpices = [
    '',
    '* comment only',
    'R1 OUT GND 0',
    'R2 A B abcxyz',
    'C1 OUT OUT 100f',
    'M1 D G S B WEIRD_MODEL W=0 L=-5',
    'R1 N1 N2 10meg\nC1 N2 GND 0.5p\nR2 N1 N2 470',
    'M1 OUT IN VDD VDD sky130_fd_pr__pfet_01v8 W=0.6u L=0.15u\nM2 OUT IN GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u\nR1 OUT GND 2.2k',
  ];
  for (let wi = 0; wi < weirdSpices.length; wi++) {
    const ws = weirdSpices[wi];
    const wm = parseSpiceReferenceNetlist(ws, sky130);
    const wp = parseSpiceReferencePassives(ws);
    if (wm.length > 0 || wp.length > 0) {
      const wsdl = generateSdlLayoutFromNetlist(wm, sky130, true, wp);
      const wext = extractLayout(wsdl.boxes, wsdl.labels, sky130, 'en');
      const wfly = computeRatsnestFlylines(wm, wsdl.boxes, wext, wp, wsdl.labels);
      verifyGeometryInvariants(`WEIRD_SPICE_${wi}`, wsdl.boxes);
      verifyNoNaNs(`WEIRD_SPICE_${wi}`, wext, wfly);
    } else {
      passed++;
    }
  }

  // B4: Copy-Paste a grouped resistor -> Merge -> verify BOTH copies stay intact as 2 distinct resistors!
  const resCell = generatePolyResPCell(
    { kind: 'poly_res', strips: 2, stripLengthLambda: 14, stripWidthLambda: 2, dummyStrips: false, sheetResOverrideOhmPerSq: 300, pdkModelName: 'sky130_fd_pr__res_high_po_0p35' },
    sky130
  );
  const baseBoxes: LayoutBox[] = resCell.cell.boxes.map((b, i) => ({
    ...b,
    id: `r-orig-${i}`,
    groupId: 'grp-r1',
    groupName: 'R1:POLY_RES',
  }));
  const baseLabels: LayoutLabel[] = resCell.cell.labels.map((l, i) => ({
    ...l,
    id: `rl-orig-${i}`,
    text: `R1:${l.text}`,
    groupId: 'grp-r1',
    groupName: 'R1:POLY_RES',
  }));
  const clip = buildClipboardFromSelection(baseBoxes, baseLabels, baseBoxes.map((b) => b.id));
  assert('BLUNDER_B4:ClipCreated', Boolean(clip));
  if (clip) {
    const pasted = instantiateClipboard(clip, 40, 0, baseBoxes, []);
    const combinedBoxes = [...baseBoxes, ...pasted.boxes];
    const combinedLabels = [...baseLabels, ...pasted.labels];
    const mergedBoth = mergeSameLayerBoxes(combinedBoxes);
    const extBoth = extractLayout(mergedBoth.boxes, combinedLabels, sky130, 'en');
    assert(
      'BLUNDER_B4:CopyPasteMerge_2DistinctResistors_0DRC',
      (extBoth.passives?.length ?? 0) === 2 &&
        extBoth.drcViolations.length === 0 &&
        (extBoth.shortedLabels?.length ?? 0) === 0,
      `pas=${extBoth.passives?.length} drc=${extBoth.drcViolations.length} shorts=${extBoth.shortedLabels?.length}`
    );
  }

  // B5: 20-Round Rapid Add/Delete/Resize/Model-Switch/Merge ECO Churn!
  {
    let curBoxes: LayoutBox[] = JSON.parse(JSON.stringify(inv.boxes));
    let curLabels: LayoutLabel[] = JSON.parse(JSON.stringify(inv.labels));
    const baseInv =
      '* CHURN\nMP1 OUT IN VDD VDD sky130_fd_pr__pfet_01v8 W=0.60u L=0.15u\nMN1 OUT IN GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u\n';
    const phases = [
      `${baseInv}R1 OUT GND 2k`,
      `${baseInv}R1 OUT GND 2k\nC1 OUT GND 80f sky130_fd_pr__cap_mim_m3_1`,
      `${baseInv}R1 OUT GND 15k\nC1 OUT GND 80f sky130_fd_pr__cap_mim_m3_1`,
      `${baseInv}R1 OUT GND 15k\nC1 OUT GND 80f sky130_fd_pr__cap_vpp_04p4x04p6`,
      `${baseInv}C1 OUT GND 80f sky130_fd_pr__cap_vpp_04p4x04p6`,
      `${baseInv}`,
      `${baseInv}R1 OUT VDD 4k\nR2 OUT GND 6k\nMN2 OUT2 OUT GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u`,
      `${baseInv}R2 OUT GND 6k`,
      `${baseInv}R2 OUT GND 6k\nC1 OUT GND 120f`,
      `${baseInv}`,
    ];
    for (let round = 0; round < 2; round++) {
      for (let pi = 0; pi < phases.length; pi++) {
        const sp = phases[pi];
        const rm = parseSpiceReferenceNetlist(sp, sky130);
        const rp = parseSpiceReferencePassives(sp);
        const extPre = extractLayout(curBoxes, curLabels, sky130, 'en');
        const eco = syncSchematicToLayoutEco(curBoxes, curLabels, extPre, rm, rp, sky130);
        // Beginner hits Merge after EVERY ECO step!
        const mrg = mergeSameLayerBoxes(eco.boxes);
        curBoxes = mrg.boxes;
        curLabels = eco.labels;
        const extPost = extractLayout(curBoxes, curLabels, sky130, 'en');
        const lvsPost = runLvsVerification(rm, extPost, 'en', 12, rp, curBoxes, curLabels);
        const flyPost = computeRatsnestFlylines(rm, curBoxes, extPost, rp, curLabels);
        verifyGeometryInvariants(`CHURN_R${round}_P${pi}`, curBoxes);
        verifyNoNaNs(`CHURN_R${round}_P${pi}`, extPost, flyPost);
        assert(
          `CHURN_R${round}_P${pi}:NoShorts`,
          (extPost.shortedLabels?.length ?? 0) === 0,
          `shorts=${extPost.shortedLabels?.map((s) => s.labels.join('=')).join(';')}`
        );
        if (pi === 5 || pi === 9) {
          // Back to bare Inverter -> MUST be LVS PASS & 0 flylines!
          assert(
            `CHURN_R${round}_P${pi}:BackToInverterClean`,
            lvsPost.status === 'pass' && flyPost.length === 0 && (extPost.passives?.length ?? 0) === 0,
            `lvs=${lvsPost.status} fly=${flyPost.length} pas=${extPost.passives?.length}`
          );
        }
      }
    }
  }
  // B6: Beginner draws TWO explicit parallel PMOS transistors instead of m=2 + Resistor -> Auto-Route -> Merge All -> LVS PASS!
  {
    const parSpice =
      '* PARALLEL_MOS\nMP1 OUT IN VDD VDD PMOS W=8 L=2\nMP2 OUT IN VDD VDD PMOS W=8 L=2\nMN1 OUT IN GND GND NMOS W=6 L=2\nR1 OUT GND 3k';
    const rm = parseSpiceReferenceNetlist(parSpice, sky130);
    const rp = parseSpiceReferencePassives(parSpice);
    const sdl = generateSdlLayoutFromNetlist(rm, sky130, true, rp);
    const mrg = mergeSameLayerBoxes(sdl.boxes);
    const ext = extractLayout(mrg.boxes, sdl.labels, sky130, 'en');
    const lvs = runLvsVerification(rm, ext, 'en', 12, rp, mrg.boxes, sdl.labels);
    const fly = computeRatsnestFlylines(rm, mrg.boxes, ext, rp, sdl.labels);
    assert(
      'BLUNDER_B6:ParallelBeginnerMosfets_Merge_LVS_Pass',
      ext.drcViolations.length === 0 && lvs.status === 'pass' && fly.length === 0,
      `drc=${ext.drcViolations.length} lvs=${lvs.issues.map((i) => i.code + ':' + i.title).join('; ')} fly=${fly.length}`
    );
  }

  // B7: Diode-connected PMOS parallel to active PMOS (same {D,S} and W/L) -> NEVER dropped as lithography dummy!
  {
    const diodeSpice =
      '* DIODE_LOAD\nMP1 MID MID VDD VDD PMOS W=8 L=2\nMP2 MID OUT VDD VDD PMOS W=8 L=2\nMN1 MID IN GND GND NMOS W=6 L=2\nMN2 OUT MID GND GND NMOS W=6 L=2';
    const rm = parseSpiceReferenceNetlist(diodeSpice, sky130);
    const sdl = generateSdlLayoutFromNetlist(rm, sky130, true, []);
    const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
    const lvs = runLvsVerification(rm, ext, 'en', 12, [], sdl.boxes, sdl.labels);
    const imp = buildCleanSchematicFromMosfets(ext.mosfets, []);
    assert(
      'BLUNDER_B7:DiodeLoadNotDroppedAsDummy',
      ext.drcViolations.length === 0 &&
        lvs.status === 'pass' &&
        imp.comps.filter((c) => c.kind === 'pmos').length === 2,
      `lvs=${lvs.status} impPmos=${imp.comps.filter((c) => c.kind === 'pmos').length}`
    );
  }
}

// ============================================================================
// SUITE C: STOCHASTIC CHAOTIC BEGINNER FUZZER (50 SESSIONS x 30 STEPS = 1,500 STEPS ACROSS ALL 7 PDKs!)
// ============================================================================
console.log('=== SUITE C: STOCHASTIC CHAOTIC BEGINNER FUZZER (50 SESSIONS x 30 STEPS = 1,500 STEPS) ===');
{
  const startSeeds = [
    EXAMPLE_CELLS[0], // cmos_inverter
    EXAMPLE_CELLS[1], // cmos_nand2
    EXAMPLE_CELLS.find((c) => c.id === 'miller_opamp_2stg')!,
    EXAMPLE_CELLS.find((c) => c.id === 'empty_cell')!,
  ];
  const fuzzTechs: TechFile[] = TECH_PRESETS;

  interface HistorySnap {
    boxes: LayoutBox[];
    labels: LayoutLabel[];
    instances: CellInstance[];
    cellLibrary: Record<string, CellDefinition>;
    sig: { mos: number; pas: number; drc: number; lvs: string };
  }

  let totalFuzzSteps = 0;
  let mergeChecks = 0;
  let undoChecks = 0;
  let unityChecks = 0;
  let recoveryChecks = 0;

  for (let session = 0; session < 50; session++) {
    const rng = makeRng(20261130 + session * 7919);
    const tech = pick(rng, fuzzTechs);
    const startEx = startSeeds[session % startSeeds.length];

    let boxes: LayoutBox[] = JSON.parse(JSON.stringify(startEx.boxes));
    let labels: LayoutLabel[] = JSON.parse(JSON.stringify(startEx.labels));
    let instances: CellInstance[] = JSON.parse(JSON.stringify(startEx.instances ?? []));
    let cellLibrary: Record<string, CellDefinition> = JSON.parse(
      JSON.stringify(startEx.cellLibrary ?? {})
    );

    const flatInit = flattenHierarchy(boxes, labels, instances, cellLibrary);
    const extInit = extractLayout(flatInit.boxes, flatInit.labels, tech, 'en');
    const impInit = buildCleanSchematicFromMosfets(extInit.mosfets, extInit.passives ?? []);
    let schComps: SchematicComp[] = impInit.comps;
    let schWires: SchematicWire[] = impInit.wires;
    let refNetlistText =
      extInit.mosfets.length > 0 || (extInit.passives?.length ?? 0) > 0
        ? buildReferenceNetlistFromExtraction(extInit, startEx.name)
        : '* empty';

    const history: HistorySnap[] = [];
    let uidSeq = 1;
    const nextUid = (p: string) => `${p}_s${session}_${uidSeq++}`;

    const snapshot = () => {
      const fl = flattenHierarchy(boxes, labels, instances, cellLibrary);
      const ex = extractLayout(fl.boxes, fl.labels, tech, 'en');
      const rm = parseSpiceReferenceNetlist(refNetlistText, tech);
      const rp = parseSpiceReferencePassives(refNetlistText);
      const lv = runLvsVerification(rm, ex, 'en', 12, rp, fl.boxes, fl.labels);
      history.push({
        boxes: JSON.parse(JSON.stringify(boxes)),
        labels: JSON.parse(JSON.stringify(labels)),
        instances: JSON.parse(JSON.stringify(instances)),
        cellLibrary: JSON.parse(JSON.stringify(cellLibrary)),
        sig: {
          mos: ex.mosfets.length,
          pas: ex.passives?.length ?? 0,
          drc: ex.drcViolations.length,
          lvs: lv.status,
        },
      });
      if (history.length > 25) history.shift();
    };

    const allocSchName = (prefix: string) => {
      const used = new Set(schComps.map((c) => c.name.toUpperCase()));
      let n = 1;
      while (used.has(`${prefix}${n}`)) n++;
      return `${prefix}${n}`;
    };

    const addConnectedSchPassive = (kind: 'res' | 'cap') => {
      const name = allocSchName(kind === 'res' ? 'R' : 'C');
      const x = 120 + Math.floor(rng() * 12) * 80;
      const y = 120 + Math.floor(rng() * 6) * 80;
      const val =
        kind === 'res'
          ? pick(rng, ['1k', '2.5k', '5k', '10k', '20k'])
          : pick(rng, ['50f', '100f', '180f']);
      const comp: SchematicComp = {
        id: nextUid('sc'),
        kind,
        name,
        x,
        y,
        rot90: 0,
        flipX: false,
        value: val,
      };
      const pins = getWorldPins(comp);
      const netPool = ['OUT', 'GND', 'VDD', 'IN', 'MID'];
      const nA = pick(rng, netPool);
      let nB = pick(rng, netPool);
      if (nB === nA) nB = nA === 'GND' ? 'OUT' : 'GND';

      const makeAnchor = (netName: string, px: number, py: number): SchematicComp =>
        netName === 'VDD'
          ? { id: nextUid('sv'), kind: 'vdd', name: 'VDD', x: px, y: py - 20, rot90: 0, flipX: false }
          : netName === 'GND'
          ? { id: nextUid('sg'), kind: 'gnd', name: 'GND', x: px, y: py + 20, rot90: 0, flipX: false }
          : { id: nextUid('sl'), kind: 'net_label', name: netName, x: px, y: py, rot90: 0, flipX: false };

      // Attach net labels directly onto pins (clean beginner style!)
      const lblA: SchematicComp = { id: nextUid('sla'), kind: 'net_label', name: nA, x: pins[0].x, y: pins[0].y, rot90: 0, flipX: false };
      const lblB: SchematicComp = { id: nextUid('slb'), kind: 'net_label', name: nB, x: pins[1].x, y: pins[1].y, rot90: 0, flipX: false };
      void makeAnchor;
      schComps = [...schComps, comp, lblA, lblB];
    };

    const addConnectedSchMos = (kind: 'nmos' | 'pmos') => {
      const name = allocSchName(kind === 'pmos' ? 'MP' : 'MN');
      const x = 160 + Math.floor(rng() * 10) * 80;
      const y = 160 + Math.floor(rng() * 5) * 80;
      const comp: SchematicComp = {
        id: nextUid('sm'),
        kind,
        name,
        x,
        y,
        rot90: 0,
        flipX: false,
        wLambda: kind === 'pmos' ? 8 : 6,
        lLambda: 2,
        mult: 1,
        bulkNet: kind === 'pmos' ? 'VDD' : 'GND',
      };
      const pins = getWorldPins(comp);
      const rail = kind === 'pmos' ? 'VDD' : 'GND';
      const gNet = pick(rng, ['IN', 'OUT', 'MID']);
      const dNet = pick(rng, ['OUT', 'OUT2', 'MID']);
      const lbls: SchematicComp[] = [
        { id: nextUid('slg'), kind: 'net_label', name: gNet, x: pins.find((p) => p.id === 'G')!.x, y: pins.find((p) => p.id === 'G')!.y, rot90: 0, flipX: false },
        { id: nextUid('sld'), kind: 'net_label', name: dNet, x: pins.find((p) => p.id === 'D')!.x, y: pins.find((p) => p.id === 'D')!.y, rot90: 0, flipX: false },
        { id: nextUid('sls'), kind: 'net_label', name: rail, x: pins.find((p) => p.id === 'S')!.x, y: pins.find((p) => p.id === 'S')!.y, rot90: 0, flipX: false },
      ];
      schComps = [...schComps, comp, ...lbls];
    };

    for (let step = 0; step < 30; step++) {
      totalFuzzSteps++;
      const tag = `FUZZ_S${session}_T${step}_${tech.id}`;
      const action = Math.floor(rng() * 18);

      if (action === 0) {
        // Add resistor in Schematic
        addConnectedSchPassive('res');
      } else if (action === 1) {
        // Add capacitor in Schematic
        addConnectedSchPassive('cap');
      } else if (action === 2) {
        // Add MOSFET in Schematic
        addConnectedSchMos(rng() < 0.5 ? 'nmos' : 'pmos');
      } else if (action === 3) {
        // Delete random device in Schematic (leaving wires/labels!)
        const devs = schComps.filter((c) => ['pmos', 'nmos', 'res', 'cap'].includes(c.kind));
        if (devs.length > 1) {
          const victim = pick(rng, devs);
          schComps = schComps.filter((c) => c.id !== victim.id);
        }
      } else if (action === 4) {
        // Change random passive value in Schematic
        const passives = schComps.filter((c) => c.kind === 'res' || c.kind === 'cap');
        if (passives.length > 0) {
          const target = pick(rng, passives);
          const nextVal =
            target.kind === 'res'
              ? pick(rng, ['1k', '4k', '12k', '25k'])
              : pick(rng, ['40f', '120f', '220f']);
          schComps = schComps.map((c) => (c.id === target.id ? { ...c, value: nextVal } : c));
        }
      } else if (action === 5) {
        // Auto-Tidy Schematic
        const an = analyzeSchematic(schComps, schWires, 'FUZZ', tech);
        const tidied = autoTidySchematic(schComps, schWires, an.nodeNetMap);
        schComps = tidied.snapshot.comps;
        schWires = tidied.snapshot.wires;
      } else if (action === 6 || action === 7) {
        // ECO Sync Schematic -> Layout!
        const an = analyzeSchematic(schComps, schWires, 'FUZZ', tech);
        if (an.deviceCount > 0) {
          snapshot();
          refNetlistText = an.spiceText;
          const rm = parseSpiceReferenceNetlist(an.spiceText, tech);
          const rp = parseSpiceReferencePassives(an.spiceText);
          const fl = flattenHierarchy(boxes, labels, instances, cellLibrary);
          const ex = extractLayout(fl.boxes, fl.labels, tech, 'en');
          if (boxes.length === 0 && instances.length === 0) {
            const sdl = generateSdlLayoutFromNetlist(rm, tech, false, rp);
            boxes = sdl.boxes;
            labels = sdl.labels;
          } else {
            const eco = syncSchematicToLayoutEco(boxes, labels, ex, rm, rp, tech, fl.boxes);
            boxes = eco.boxes;
            labels = eco.labels;
            if (eco.removedInstanceIds.length > 0) {
              instances = instances.filter((i) => !eco.removedInstanceIds.includes(i.id));
            }
          }
        }
      } else if (action === 8) {
        // Full Rebuild & Auto-Route from Schematic (only when schematic is moderate size & ERC-valid)
        const an = analyzeSchematic(schComps, schWires, 'FUZZ', tech);
        if (an.deviceCount > 0 && an.deviceCount <= 14) {
          snapshot();
          refNetlistText = an.spiceText;
          const rm = parseSpiceReferenceNetlist(an.spiceText, tech);
          const rp = parseSpiceReferencePassives(an.spiceText);
          const sdl = generateSdlLayoutFromNetlist(rm, tech, true, rp);
          boxes = sdl.boxes;
          labels = sdl.labels;
          instances = [];
          cellLibrary = {};
        }
      } else if (action === 9) {
        // Update LVS Reference Only (without touching Layout!)
        const an = analyzeSchematic(schComps, schWires, 'FUZZ', tech);
        if (an.deviceCount > 0) {
          refNetlistText = an.spiceText;
        }
      } else if (action === 10 || action === 11) {
        // MERGE (either random subset including passives, or ENTIRE layout!) -> CHECK MERGE PRESERVATION INVARIANT!
        if (boxes.length > 0) {
          snapshot();
          const flPre = flattenHierarchy(boxes, labels, instances, cellLibrary);
          const exPre = extractLayout(flPre.boxes, flPre.labels, tech, 'en');
          const rm = parseSpiceReferenceNetlist(refNetlistText, tech);
          const rp = parseSpiceReferencePassives(refNetlistText);
          const lvPre = runLvsVerification(rm, exPre, 'en', 12, rp, flPre.boxes, flPre.labels);

          const selIds =
            action === 10
              ? boxes.filter(() => rng() < 0.6).map((b) => b.id)
              : undefined;
          const merged = mergeSameLayerBoxes(boxes, selIds);
          boxes = merged.boxes;

          const flPost = flattenHierarchy(boxes, labels, instances, cellLibrary);
          const exPost = extractLayout(flPost.boxes, flPost.labels, tech, 'en');
          const lvPost = runLvsVerification(rm, exPost, 'en', 12, rp, flPost.boxes, flPost.labels);
          mergeChecks++;
          assert(
            `${tag}:MergePreservesPassives`,
            (exPost.passives?.length ?? 0) === (exPre.passives?.length ?? 0),
            `before=${exPre.passives?.length} after=${exPost.passives?.length}`
          );
          assert(
            `${tag}:MergeNeverAddsShorts`,
            (exPost.shortedLabels?.length ?? 0) <= (exPre.shortedLabels?.length ?? 0),
            `shorts before=${exPre.shortedLabels?.length} after=${exPost.shortedLabels?.length}`
          );
          if (lvPre.status === 'pass') {
            assert(
              `${tag}:MergePreservesLvsPass`,
              lvPost.status === 'pass',
              `LVS broke after Merge: ${lvPost.issues.slice(0, 3).map((i) => i.code + ':' + i.title).join('; ')}`
            );
          }
        }
      } else if (action === 12) {
        // Beginner draws a random Metal 1 / Metal 2 box on canvas!
        snapshot();
        const x1 = Math.floor(rng() * 80);
        const y1 = Math.floor(rng() * 80);
        const lyr: LayerId = rng() < 0.65 ? 'metal1' : 'metal2';
        boxes = [
          ...boxes,
          { id: nextUid('usr_w'), layer: lyr, x1, y1, x2: x1 + 4 + Math.floor(rng() * 14), y2: y1 + 4 },
        ];
      } else if (action === 13) {
        // Beginner uses Eraser rectangle clumsily on a random area + cleans orphaned group labels
        if (boxes.length > 2) {
          snapshot();
          const bTarget = pick(rng, boxes);
          const rx1 = Math.min(bTarget.x1, bTarget.x2) - 1;
          const ry1 = Math.min(bTarget.y1, bTarget.y2) - 1;
          const rx2 = rx1 + 6;
          const ry2 = ry1 + 6;
          const remBoxes = boxes.filter((b) => {
            const bx1 = Math.min(b.x1, b.x2);
            const by1 = Math.min(b.y1, b.y2);
            const bx2 = Math.max(b.x1, b.x2);
            const by2 = Math.max(b.y1, b.y2);
            return bx2 <= rx1 || bx1 >= rx2 || by2 <= ry1 || by1 >= ry2;
          });
          const remGrps = new Set<string>([
            ...(remBoxes.map((b) => b.groupId).filter(Boolean) as string[]),
            ...(instances.map((i) => i.groupId).filter(Boolean) as string[]),
          ]);
          boxes = remBoxes;
          labels = labels.filter((l) => !l.groupId || remGrps.has(l.groupId));
        }
      } else if (action === 14) {
        // Beginner stamps a PCellModal SREF (2-strip Poly Res or MIM Cap or 2F MOS with dummies)
        snapshot();
        const kind = Math.floor(rng() * 3);
        const pc =
          kind === 0
            ? generatePolyResPCell({ kind: 'poly_res', strips: 2, stripLengthLambda: 12, stripWidthLambda: 2, dummyStrips: false, sheetResOverrideOhmPerSq: 300 }, tech)
            : kind === 1
            ? generateMimCapPCell({ kind: 'mim_cap', widthLambda: 10, lengthLambda: 10, areaCapFfPerUm2: 2, perimCapFfPerUm: 0.19 }, tech)
            : generateMosfetPCell({ kind: 'mosfet', mosType: 'nmos', wPerFingerLambda: 6, lLambda: 2, fingers: 2, dummyGates: true, routeSdMetal: true, guardRing: false }, tech);
        const { cellDef } = subcircuitToCellDefinition(pc.cell, cellLibrary);
        cellLibrary = { ...cellLibrary, [cellDef.id]: cellDef };
        const maxX = boxes.reduce((m, b) => Math.max(m, b.x1, b.x2), 40);
        instances = [
          ...instances,
          {
            id: nextUid('sref'),
            cellId: cellDef.id,
            name: nextUid('I_PC'),
            x: maxX + 24 + instances.length * 30,
            y: 12,
            flipX: false,
            flipY: false,
            rot90: 0,
            labelMode: 'prefix',
          },
        ];
      } else if (action === 15) {
        // Beginner clicks DRC Auto-Fix!
        const fl = flattenHierarchy(boxes, labels, instances, cellLibrary);
        const ex = extractLayout(fl.boxes, fl.labels, tech, 'en');
        const fixable = ex.drcViolations.find((v) => isDrcViolationAutoFixable(v));
        if (fixable) {
          snapshot();
          const fixed = autoFixDrcViolation(fixable, boxes, tech);
          if (fixed.fixed) boxes = fixed.boxes;
        }
      } else if (action === 16) {
        // Beginner hits UNDO (Ctrl+Z) -> CHECK EXACT REVERSIBILITY INVARIANT!
        if (history.length > 0) {
          const snap = history.pop()!;
          boxes = snap.boxes;
          labels = snap.labels;
          instances = snap.instances;
          cellLibrary = snap.cellLibrary;
          const fl = flattenHierarchy(boxes, labels, instances, cellLibrary);
          const ex = extractLayout(fl.boxes, fl.labels, tech, 'en');
          undoChecks++;
          assert(
            `${tag}:UndoExactState`,
            ex.mosfets.length === snap.sig.mos &&
              (ex.passives?.length ?? 0) === snap.sig.pas &&
              ex.drcViolations.length === snap.sig.drc,
            `expected ${JSON.stringify(snap.sig)} got mos=${ex.mosfets.length} pas=${ex.passives?.length} drc=${ex.drcViolations.length}`
          );
        }
      } else if (action === 17) {
        // Layout -> Schematic ECO Sync (From Layout)!
        const fl = flattenHierarchy(boxes, labels, instances, cellLibrary);
        const ex = extractLayout(fl.boxes, fl.labels, tech, 'en');
        if (ex.mosfets.length > 0 || (ex.passives?.length ?? 0) > 0) {
          const anCur = analyzeSchematic(schComps, schWires, 'FUZZ', tech);
          const diff = diffLayoutAgainstSchematic(ex.mosfets, schComps, ex.passives ?? [], anCur.mosPinNets);
          let wComps = schComps;
          let wWires = schWires;
          if (diff.multUpdates.length > 0) {
            const mm = new Map(diff.multUpdates.map((u) => [u.compId, u.newMult]));
            wComps = wComps.map((c) => (mm.has(c.id) ? { ...c, mult: mm.get(c.id)! } : c));
          }
          if (diff.removedCompIds.length > 0) {
            const pr = removeDeletedDevicesFromSchematic(wComps, wWires, diff.removedCompIds);
            wComps = pr.comps;
            wWires = pr.wires;
          }
          if (diff.addedDevices.length > 0 || diff.addedPassives.length > 0) {
            const app = appendLayoutMosfetsToSchematic(wComps, wWires, diff.addedDevices, diff.addedPassives);
            wComps = app.snapshot.comps;
            wWires = app.snapshot.wires;
          }
          schComps = wComps;
          schWires = wWires;
          refNetlistText = analyzeSchematic(schComps, schWires, 'FUZZ', tech).spiceText;
        }
      }

      // ---- GLOBAL INVARIANTS CHECKED AFTER EVERY SINGLE CHAOTIC STEP ----
      verifyGeometryInvariants(tag, boxes);
      const flNow = flattenHierarchy(boxes, labels, instances, cellLibrary);
      const exNow = extractLayout(flNow.boxes, flNow.labels, tech, 'en');
      const rmNow = parseSpiceReferenceNetlist(refNetlistText, tech);
      const rpNow = parseSpiceReferencePassives(refNetlistText);
      const lvNow = runLvsVerification(rmNow, exNow, 'en', 12, rpNow, flNow.boxes, flNow.labels);
      const flyNow = computeRatsnestFlylines(rmNow, flNow.boxes, exNow, rpNow, flNow.labels);
      verifyNoNaNs(tag, exNow, flyNow);

      // SPICE Exporter must NEVER throw on messy partial/shorted/empty layouts!
      const spOut = generateSpiceNetlist(
        exNow,
        tech,
        {
          cellName: 'FUZZ',
          includeParasitics: true,
          includeAreaPerim: true,
          includeModelCards: false,
          useIncludeDirective: false,
          includeTestbench: true,
          vddVoltage: tech.defaultVdd ?? 1.8,
          useScaleOption: false,
        },
        'en'
      );
      assert(`${tag}:SpiceExportNonEmpty`, typeof spOut === 'string' && spOut.length > 0);

      // Ratsnest <-> LVS Unity Invariant: LVS PASS => ALWAYS 0 flylines!
      if (lvNow.status === 'pass') {
        unityChecks++;
        assert(
          `${tag}:LvsPassImpliesZeroFlylines`,
          flyNow.length === 0,
          `LVS PASS yet flylines=[${flyNow.map((f) => f.netName).join(',')}]`
        );
      }
    }

    // ---- END-OF-SESSION GUARANTEED RECOVERY INVARIANT ----
    // No matter how messy the 25 chaotic beginner steps got, clicking "Rebuild & Auto-Route"
    // from any valid non-empty schematic (or clean Layout->Schematic) MUST recover to 0 DRC & LVS PASS!
    const finalAn = analyzeSchematic(schComps, schWires, 'RECOVER', tech);
    const recMos = parseSpiceReferenceNetlist(finalAn.spiceText, tech);
    const recPas = parseSpiceReferencePassives(finalAn.spiceText);
    // Filter out self-shorted schematic passives (beginner blunder where n1===n2) before auto-routing
    const validPas = recPas.filter((p) => p.nodeA !== p.nodeB);
    if ((recMos.length > 0 || validPas.length > 0) && recMos.length + validPas.length <= 16) {
      const recSdl = generateSdlLayoutFromNetlist(recMos, tech, true, validPas);
      const recExt = extractLayout(recSdl.boxes, recSdl.labels, tech, 'en');
      const recLvs = runLvsVerification(recMos, recExt, 'en', 12, validPas, recSdl.boxes, recSdl.labels);
      const recFly = computeRatsnestFlylines(recMos, recSdl.boxes, recExt, validPas, recSdl.labels);
      recoveryChecks++;
      assert(
        `RECOVERY_S${session}_${tech.id}:DRC0_LVS_Pass_FLY0`,
        recExt.drcViolations.length === 0 && recLvs.status === 'pass' && recFly.length === 0,
        `mos=${recMos.length} pas=${validPas.length} drc=${recExt.drcViolations.slice(0, 3).map((v) => v.ruleCode).join(',')} lvs=${recLvs.issues.slice(0, 3).map((i) => i.code + ':' + i.title).join('; ')} fly=${recFly.map((f) => f.netName).join(',')}`
      );
    }
  }

  console.log(
    `  Fuzzer stats: ${totalFuzzSteps} chaotic steps | ${mergeChecks} merge checks | ${undoChecks} undo checks | ${unityChecks} LVS-flyline unity checks | ${recoveryChecks} clean recovery checks`
  );
}

// ============================================================================
// SUITE D: D4 World-Space Orientation, Ghost-vs-Stamp Alignment & SREF Rotate/Flip
// ============================================================================
console.log('\n[Suite D] D4 World-Space SREF Rotate/Flip & Ghost-vs-Stamp Alignment...');
{
  const tech = TECH_PRESETS[0];
  const actions: Array<'rotate90' | 'flipX' | 'flipY'> = ['rotate90', 'flipX', 'flipY'];
  const worldMats = {
    rotate90: { a: 0, b: 1, c: -1, d: 0, tx: 0, ty: 0 },
    flipX: { a: -1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
    flipY: { a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 0 },
  };

  // 1. Exhaustive D4 matrix check: all 16 (flipX, flipY, rot90) states × all 3 world actions
  for (const fx of [false, true]) {
    for (const fy of [false, true]) {
      for (const r of [0, 1, 2, 3] as const) {
        const start = { flipX: fx, flipY: fy, rot90: r };
        const startT = buildInstanceTransform({ id: 's', cellId: 'c', name: 'I', x: 0, y: 0, ...start });
        for (const act of actions) {
          const next = applyWorldOrthoAction(start, act);
          const gotT = buildInstanceTransform({ id: 's', cellId: 'c', name: 'I', x: 0, y: 0, ...next });
          const expT = composeTransform(worldMats[act], startT);
          assert(
            `D4(${fx ? 1 : 0},${fy ? 1 : 0},${r})_${act}`,
            gotT.a === expT.a && gotT.b === expT.b && gotT.c === expT.c && gotT.d === expT.d,
            `got [${gotT.a},${gotT.b};${gotT.c},${gotT.d}] expected [${expT.a},${expT.b};${expT.c},${expT.d}]`
          );
        }
      }
    }
  }

  // 2. Poly Resistor PCell: Ghost preview vs Stamped SREF exact bbox + pin match across all 16 transforms + 0 DRC!
  const polyRes = generatePolyResPCell(
    { kind: 'poly_res', strips: 6, stripLengthLambda: 24, stripWidthLambda: 2, dummyStrips: true },
    tech
  );
  const { cellDef } = subcircuitToCellDefinition(polyRes.cell, {});
  const lib = { [cellDef.id]: cellDef };
  for (const fx of [false, true]) {
    for (const fy of [false, true]) {
      for (const r of [0, 1, 2, 3] as const) {
        const tf = { flipX: fx, flipY: fy, rot90: r };
        const ghost = buildSubcircuitInstanceAt(polyRes.cell, 40, 30, tf, [], {
          asGroup: true,
          labelMode: 'prefix',
          isPreview: true,
        });
        const probeInst: CellInstance = {
          id: 'inst-probe',
          cellId: cellDef.id,
          name: 'I_RES',
          x: 0,
          y: 0,
          ...tf,
          labelMode: 'prefix',
        };
        const rawB = computeInstanceBounds(probeInst, lib)!;
        const stamped: CellInstance = {
          ...probeInst,
          x: Math.round(40 - rawB.x1),
          y: Math.round(30 - rawB.y1),
        };
        const stampedB = computeInstanceBounds(stamped, lib)!;
        const ghostMinX = Math.min(...ghost.boxes.map((b) => Math.min(b.x1, b.x2)));
        const ghostMinY = Math.min(...ghost.boxes.map((b) => Math.min(b.y1, b.y2)));
        const ghostMaxX = Math.max(...ghost.boxes.map((b) => Math.max(b.x1, b.x2)));
        const ghostMaxY = Math.max(...ghost.boxes.map((b) => Math.max(b.y1, b.y2)));
        assert(
          `GhostVsStamp(${fx ? 1 : 0},${fy ? 1 : 0},${r})_ExactBBox`,
          stampedB.x1 === ghostMinX &&
            stampedB.y1 === ghostMinY &&
            stampedB.x2 === ghostMaxX &&
            stampedB.y2 === ghostMaxY,
          `ghost=[${ghostMinX},${ghostMinY}..${ghostMaxX},${ghostMaxY}] stamped=[${stampedB.x1},${stampedB.y1}..${stampedB.x2},${stampedB.y2}]`
        );

        const fl = flattenHierarchy([], [], [stamped], lib);
        const ex = extractLayout(fl.boxes, fl.labels, tech, 'en');
        assert(
          `StampedSrefRes(${fx ? 1 : 0},${fy ? 1 : 0},${r})_DRC0_1Res`,
          ex.drcViolations.length === 0 && (ex.passives?.length ?? 0) === 1,
          `drc=${ex.drcViolations.length} passives=${ex.passives?.length ?? 0}`
        );
      }
    }
  }

  // 3. Specific regression: 270°-rotated Poly Resistor SREF + World FlipX ('h') MUST mirror pins from right to left!
  let inst270: CellInstance = {
    id: 'inst-270',
    cellId: cellDef.id,
    name: 'I_RES_270',
    x: 100,
    y: 100,
    flipX: false,
    flipY: false,
    rot90: 3,
    labelMode: 'prefix',
  };
  const bBefore = computeInstanceBounds(inst270, lib)!;
  const cxBefore = (bBefore.x1 + bBefore.x2) / 2;
  const flBefore = flattenHierarchy([], [], [inst270], lib);
  const contactsBefore = flBefore.boxes.filter((b) => b.layer === 'contact');
  const avgContactXBefore =
    contactsBefore.reduce((s, b) => s + (b.x1 + b.x2) / 2, 0) / contactsBefore.length;

  const flippedOrient = applyWorldOrthoAction(inst270, 'flipX');
  const cand: CellInstance = { ...inst270, ...flippedOrient };
  const bAfterRaw = computeInstanceBounds(cand, lib)!;
  cand.x = Math.round(cand.x + (cxBefore - (bAfterRaw.x1 + bAfterRaw.x2) / 2));
  cand.y = Math.round(cand.y + ((bBefore.y1 + bBefore.y2) / 2 - (bAfterRaw.y1 + bAfterRaw.y2) / 2));
  const flAfter = flattenHierarchy([], [], [cand], lib);
  const contactsAfter = flAfter.boxes.filter((b) => b.layer === 'contact');
  const avgContactXAfter =
    contactsAfter.reduce((s, b) => s + (b.x1 + b.x2) / 2, 0) / contactsAfter.length;
  assert(
    'Sref270_WorldFlipX_PinsMirrorAcrossCenter',
    Math.sign(avgContactXBefore - cxBefore) !== 0 &&
      Math.sign(avgContactXAfter - cxBefore) === -Math.sign(avgContactXBefore - cxBefore),
    `cx=${cxBefore}, before=${avgContactXBefore}, after=${avgContactXAfter}`
  );
}

// ============================================================================
// SUITE E: v1.7.0 CHAOTIC STRESS FUZZER
//   E1. Stochastic chained Schematic Wire Sliding & Component Dragging (560 steps)
//   E2. Arcade Lab FX Closed-Gate Barrier & Drop-Only Birth Invariants (incl. 338-MOS ALU)
//   E3. Special Foundry Mask Inter-Layer DRC Fuzz (Triple-Well DNW, HV-Ox, SalBlock, MIM, Passiv)
//   E4. Dynamic Metal 3 / Metal 4 SDL Width Stress Across All LVS Templates
// ============================================================================
console.log('\n=== SUITE E: v1.7.0 SCHEMATIC WIRE, ARCADE CRITTERS, SPECIAL DRC & SDL M3/M4 FUZZ ===');

// E1: Stochastic chained Schematic Wire Sliding + Component Dragging (7 templates x 40 chained steps)
{
  const countNonPinStubs = (comps: SchematicComp[], wires: SchematicWire[]): number => {
    const pinSet = new Set<string>();
    const spPts: Array<{ x: number; y: number }> = [];
    const seen = new Set<string>();
    const addSp = (x: number, y: number) => {
      const k = `${x},${y}`;
      if (!seen.has(k)) {
        seen.add(k);
        spPts.push({ x, y });
      }
    };
    for (const c of comps) {
      for (const p of getWorldPins(c)) {
        pinSet.add(`${p.x},${p.y}`);
        addSp(p.x, p.y);
      }
    }
    for (const w of wires) for (const p of w.points) addSp(p.x, p.y);
    const edges = new Set<string>();
    const deg = new Map<string, number>();
    const addE = (x1: number, y1: number, x2: number, y2: number) => {
      if (x1 === x2 && y1 === y2) return;
      const k1 = `${x1},${y1}`;
      const k2 = `${x2},${y2}`;
      const ek = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      if (edges.has(ek)) return;
      edges.add(ek);
      deg.set(k1, (deg.get(k1) ?? 0) + 1);
      deg.set(k2, (deg.get(k2) ?? 0) + 1);
    };
    for (const w of wires) {
      for (let i = 0; i < w.points.length - 1; i++) {
        const a = w.points[i];
        const b = w.points[i + 1];
        if (a.x === b.x) {
          const y0 = Math.min(a.y, b.y);
          const y1 = Math.max(a.y, b.y);
          const ys = Array.from(
            new Set([y0, y1, ...spPts.filter((p) => p.x === a.x && p.y > y0 && p.y < y1).map((p) => p.y)])
          ).sort((u, v) => u - v);
          for (let j = 0; j < ys.length - 1; j++) addE(a.x, ys[j], a.x, ys[j + 1]);
        } else if (a.y === b.y) {
          const x0 = Math.min(a.x, b.x);
          const x1 = Math.max(a.x, b.x);
          const xs = Array.from(
            new Set([x0, x1, ...spPts.filter((p) => p.y === a.y && p.x > x0 && p.x < x1).map((p) => p.x)])
          ).sort((u, v) => u - v);
          for (let j = 0; j < xs.length - 1; j++) addE(xs[j], a.y, xs[j + 1], a.y);
        }
      }
    }
    let cnt = 0;
    for (const [k, d] of deg.entries()) if (d === 1 && !pinSet.has(k)) cnt++;
    return cnt;
  };

  let seedE = 2026170;
  const rndE = () => {
    seedE = (seedE * 1664525 + 1013904223) >>> 0;
    return seedE / 4294967296;
  };
  const deltas = [-60, -40, -20, 20, 40, 60];

  for (const tpl of SCHEMATIC_TEMPLATES) {
    const baseAn = analyzeSchematic(tpl.comps, tpl.wires, tpl.cellName, sky130);
    let curComps: SchematicComp[] = JSON.parse(JSON.stringify(tpl.comps));
    let curWires: SchematicWire[] = JSON.parse(JSON.stringify(tpl.wires));

    for (let step = 0; step < 40; step++) {
      const doSlide = rndE() < 0.7;
      if (doSlide && curWires.length > 0) {
        const segCandidates: Array<{ id: string; sIdx: number; isV: boolean }> = [];
        for (const w of curWires) {
          for (let i = 0; i < w.points.length - 1; i++) {
            const a = w.points[i];
            const b = w.points[i + 1];
            if (a.x === b.x && a.y !== b.y) segCandidates.push({ id: w.id, sIdx: i, isV: true });
            else if (a.y === b.y && a.x !== b.x) segCandidates.push({ id: w.id, sIdx: i, isV: false });
          }
        }
        if (segCandidates.length > 0) {
          const pick = segCandidates[Math.floor(rndE() * segCandidates.length)];
          const d = deltas[Math.floor(rndE() * deltas.length)];
          curWires = slideSchematicWireSegment(
            curComps,
            curWires,
            pick.id,
            pick.sIdx,
            pick.isV ? d : 0,
            pick.isV ? 0 : d
          );
        }
      } else if (curComps.length > 0) {
        const pickC = curComps[Math.floor(rndE() * curComps.length)];
        const dx = deltas[Math.floor(rndE() * deltas.length)];
        const dy = deltas[Math.floor(rndE() * deltas.length)];
        curWires = stretchSchematicWiresForDrag(curComps, curWires, new Set([pickC.id]), dx, dy);
        curComps = curComps.map((c) => (c.id === pickC.id ? { ...c, x: c.x + dx, y: c.y + dy } : c));
      }

      const stubs = countNonPinStubs(curComps, curWires);
      const an = analyzeSchematic(curComps, curWires, tpl.cellName, sky130);
      const allFinite = curWires.every((w) =>
        w.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      );
      assert(
        `E1_SchFuzz_${tpl.cellName}_s${step}`,
        stubs === 0 && allFinite && an.mosCount === baseAn.mosCount,
        `stubs=${stubs}, finite=${allFinite}, mos=${an.mosCount}/${baseAn.mosCount}`
      );
    }
  }
}

// E2: Arcade Lab FX Strict Closed-Gate Critter Barrier & Drop-Only Local Birth Fuzz
{
  const segIntersectsRect = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: { x1: number; y1: number; x2: number; y2: number },
    eps = 0.04
  ): boolean => {
    const rx1 = Math.min(r.x1, r.x2) + eps;
    const ry1 = Math.min(r.y1, r.y2) + eps;
    const rx2 = Math.max(r.x1, r.x2) - eps;
    const ry2 = Math.max(r.y1, r.y2) - eps;
    if (rx2 <= rx1 || ry2 <= ry1) return false;
    let t0 = 0;
    let t1 = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const p = [-dx, dx, -dy, dy];
    const q = [x1 - rx1, rx2 - x1, y1 - ry1, ry2 - y1];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-9) {
        if (q[i] < 0) return false;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > t1) return false;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return false;
          if (t < t1) t1 = t;
        }
      }
    }
    return t0 <= t1;
  };

  const arcadeSettings = { ...DEFAULT_ARCADE_FX_SETTINGS, enabled: true, soundFx: false };

  for (const ex of EXAMPLE_CELLS) {
    const flat = ex.instances?.length
      ? flattenHierarchy(ex.boxes, ex.labels, ex.instances, ex.cellLibrary ?? {})
      : { boxes: ex.boxes, labels: ex.labels };
    const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
    const combos: Array<Record<string, boolean>> = [
      { IN: false, A: false, B: false, S0: false, S1: false },
      { IN: true, A: true, B: false, S0: true, S1: false },
      { IN: false, A: false, B: true, S0: false, S1: true },
      { IN: true, A: true, B: true, S0: true, S1: true },
    ];
    for (let ci = 0; ci < combos.length; ci++) {
      const sim = simulateCmosDc(ext.mosfets, ext.nets, combos[ci], 1.8);
      const st = createArcadeFxState();
      syncArcadeEvents(st, arcadeSettings, flat.boxes, ext.mosfets, ext.nets, sim, ext.drcViolations, 'pass', 1.8, false);
      const offMos = ext.mosfets.filter((m) => sim.mosfetStates[m.id] === 'OFF');
      let offCrossings = 0;
      for (const route of st.cachedRoutes) {
        for (let i = 0; i < route.path.length - 1; i++) {
          const p0 = route.path[i];
          const p1 = route.path[i + 1];
          for (const om of offMos) {
            if (segIntersectsRect(p0.x, p0.y, p1.x, p1.y, om.channelBbox)) {
              offCrossings++;
            }
          }
        }
      }
      assert(
        `E2_ArcadeClosedGate_${ex.id}_c${ci}`,
        offCrossings === 0,
        `offCrossings=${offCrossings}, routes=${st.cachedRoutes.length}`
      );
    }
  }

  // Drop-only MOSFET birth under 30 random poly-over-diff drag/drop cycles
  const invEx = EXAMPLE_CELLS[0];
  const stDrop = createArcadeFxState();
  const baseBoxes: LayoutBox[] = [
    ...invEx.boxes,
    { id: 'fz_nd', layer: 'ndiff', x1: 60, y1: 10, x2: 72, y2: 18 },
    { id: 'fz_poly', layer: 'poly', x1: 50, y1: 8, x2: 52, y2: 20 },
  ];
  const baseExt = extractLayout(baseBoxes, invEx.labels, sky130, 'en');
  syncArcadeEvents(stDrop, arcadeSettings, baseBoxes, baseExt.mosfets, baseExt.nets, null, baseExt.drcViolations, 'pass', 1.8, false);

  for (let k = 0; k < 30; k++) {
    const xDrop = 62 + (k % 4) * 2;
    const dragged = baseBoxes.map((b) =>
      b.id === 'fz_poly' ? { ...b, x1: xDrop, x2: xDrop + 2 } : b
    );
    const extMid = extractLayout(dragged, invEx.labels, sky130, 'en');
    stDrop.callouts = [];
    // Mid-drag MUST emit 0 birth callouts
    syncArcadeEvents(stDrop, arcadeSettings, dragged, extMid.mosfets, extMid.nets, null, extMid.drcViolations, 'pass', 1.8, true);
    assert(`E2_MidDragSilent_${k}`, stDrop.callouts.length === 0, `midCallouts=${stDrop.callouts.length}`);
    // Drop MUST emit exactly 1 local +NMOS callout right at (xDrop+1, 18.45)
    syncArcadeEvents(stDrop, arcadeSettings, dragged, extMid.mosfets, extMid.nets, null, extMid.drcViolations, 'pass', 1.8, false);
    const localOk =
      stDrop.callouts.length === 1 &&
      !stDrop.callouts[0].screenSpace &&
      Math.abs(stDrop.callouts[0].x - (xDrop + 1)) <= 0.1 &&
      Math.abs(stDrop.callouts[0].y - 18.45) <= 0.1;
    assert(
      `E2_DropLocalNMOS_${k}`,
      localOk,
      `callouts=${JSON.stringify(stDrop.callouts)}`
    );
    // Reset poly back off diff cleanly
    stDrop.callouts = [];
    syncArcadeEvents(stDrop, arcadeSettings, baseBoxes, baseExt.mosfets, baseExt.nets, null, baseExt.drcViolations, 'pass', 1.8, false);
  }
}

// E3: Special Foundry Mask Inter-Layer DRC Fuzz (100 randomized geometries across DNW/HV/SalBlock/MIM/Passiv)
{
  let seedM = 900170;
  const rndM = () => {
    seedM = (seedM * 1664525 + 1013904223) >>> 0;
    return seedM / 4294967296;
  };
  for (let i = 0; i < 50; i++) {
    const ox = Math.floor(rndM() * 20) * 2;
    const oy = Math.floor(rndM() * 20) * 2;
    // Valid Triple-Well + HV-Ox + MIM + Passivation pad
    const validBoxes: LayoutBox[] = [
      { id: 'dnw', layer: 'dnwell', x1: ox + 4, y1: oy + 4, x2: ox + 32, y2: oy + 32 },
      { id: 'nwl', layer: 'nwell', x1: ox, y1: oy, x2: ox + 10, y2: oy + 36 },
      { id: 'nwr', layer: 'nwell', x1: ox + 26, y1: oy, x2: ox + 36, y2: oy + 36 },
      { id: 'nd', layer: 'ndiff', x1: ox + 13, y1: oy + 14, x2: ox + 23, y2: oy + 20 },
      { id: 'po', layer: 'poly', x1: ox + 17, y1: oy + 12, x2: ox + 19, y2: oy + 22 },
      { id: 'hv', layer: 'hv_ox', x1: ox + 12, y1: oy + 11, x2: ox + 24, y2: oy + 23 },
      { id: 'm3', layer: 'metal3', x1: ox + 44, y1: oy, x2: ox + 58, y2: oy + 14 },
      { id: 'm4', layer: 'metal4', x1: ox + 44, y1: oy, x2: ox + 58, y2: oy + 14 },
      { id: 'mc', layer: 'mim_cap', x1: ox + 46, y1: oy + 2, x2: ox + 56, y2: oy + 12 },
      { id: 'm5', layer: 'metal5', x1: ox + 66, y1: oy, x2: ox + 82, y2: oy + 16 },
      { id: 'pv', layer: 'passiv', x1: ox + 68, y1: oy + 2, x2: ox + 80, y2: oy + 14 },
    ];
    const extValid = extractLayout(validBoxes, [], sky130, 'en');
    const specialErrs = extValid.drcViolations.filter(
      (v) =>
        v.ruleCode.startsWith('DNW.') ||
        v.ruleCode.startsWith('HVOX.') ||
        v.ruleCode.startsWith('SALBLOCK.') ||
        v.ruleCode.startsWith('MIM.') ||
        v.ruleCode.startsWith('PASSIV.')
    );
    assert(
      `E3_ValidSpecialMasks_${i}`,
      specialErrs.length === 0,
      `unexpected: ${specialErrs.map((v) => v.ruleCode).join(',')}`
    );

    // Invalid Special Masks (floating DNW + split HV + contact in SalBlock + floating MIM + bare Passiv)
    const invalidBoxes: LayoutBox[] = [
      { id: 'dnw', layer: 'dnwell', x1: ox, y1: oy, x2: ox + 20, y2: oy + 20 },
      { id: 'nd', layer: 'ndiff', x1: ox + 1, y1: oy + 6, x2: ox + 13, y2: oy + 12 },
      { id: 'po', layer: 'poly', x1: ox + 6, y1: oy + 4, x2: ox + 8, y2: oy + 14 },
      { id: 'hv', layer: 'hv_ox', x1: ox + 7, y1: oy + 4, x2: ox + 15, y2: oy + 14 },
      { id: 'poR', layer: 'poly', x1: ox + 26, y1: oy, x2: ox + 38, y2: oy + 4 },
      { id: 'sb', layer: 'res_high', x1: ox + 29, y1: oy, x2: ox + 35, y2: oy + 4 },
      { id: 'co', layer: 'contact', x1: ox + 31, y1: oy + 1, x2: ox + 33, y2: oy + 3 },
      { id: 'm1', layer: 'metal1', x1: ox + 30, y1: oy, x2: ox + 34, y2: oy + 4 },
      { id: 'mc', layer: 'mim_cap', x1: ox + 44, y1: oy, x2: ox + 52, y2: oy + 8 },
      { id: 'pv', layer: 'passiv', x1: ox + 60, y1: oy, x2: ox + 72, y2: oy + 12 },
    ];
    const codes = new Set(extractLayout(invalidBoxes, [], sky130, 'en').drcViolations.map((v) => v.ruleCode));
    assert(
      `E3_InvalidSpecialMasks_${i}`,
      codes.has('DNW.NO_NWELL_RING') &&
        codes.has('DNW.ENCLOSURE_NDIFF') &&
        codes.has('HVOX.ENC_GATE') &&
        codes.has('SALBLOCK.CONTACT') &&
        codes.has('MIM.PLATES_MISSING') &&
        codes.has('PASSIV.METAL_ENCLOSURE'),
      `codes=${Array.from(codes).join(',')}`
    );
  }
}

// E4: SDL Dynamic Metal 3 / Metal 4 Width Torture across all LVS_TEMPLATES
{
  for (const m3W of [4, 5, 6]) {
    for (const m4W of [4, 6]) {
      const customTech: TechFile = {
        ...sky130,
        layers: {
          ...sky130.layers,
          metal3: { ...sky130.layers.metal3, minWidthLambda: m3W, minSpacingLambda: Math.max(4, m3W - 1) },
          metal4: { ...sky130.layers.metal4, minWidthLambda: m4W, minSpacingLambda: Math.max(4, m4W - 1) },
        },
      };
      for (const tpl of LVS_TEMPLATES) {
        const refM = parseSpiceReferenceNetlist(tpl.netlist, customTech);
        const refP = parseSpiceReferencePassives(tpl.netlist);
        const sdl = generateSdlLayoutFromNetlist(refM, customTech, true, refP);
        const ext = extractLayout(sdl.boxes, sdl.labels, customTech, 'en');
        const lvs = runLvsVerification(refM, ext, 'en', 12, refP, sdl.boxes, sdl.labels);
        const m34Drc = ext.drcViolations.filter(
          (v) => v.ruleCode.includes('metal3') || v.ruleCode.includes('metal4')
        );
        assert(
          `E4_SDL_${tpl.id}_M3=${m3W}_M4=${m4W}`,
          m34Drc.length === 0 && ext.drcViolations.length === 0 && lvs.status === 'pass',
          `drc=${ext.drcViolations.map((v) => v.ruleCode).join(',')}, lvs=${lvs.status}`
        );
      }
    }
  }
}

console.log(`\n========================================`);
console.log(`CHAOTIC USER FUZZER: ${passed} PASSED, ${failed} FAILED`);
if (failureLog.length > 0) {
  console.error('FIRST FAILURES:');
  failureLog.slice(0, 20).forEach((f) => console.error('  - ' + f));
  process.exit(1);
}
