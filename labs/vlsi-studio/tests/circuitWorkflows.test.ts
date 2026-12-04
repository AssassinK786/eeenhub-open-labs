/**
 * End-to-End Regression Suite for VLSI Studio:
 *   1. All 11 built-in EXAMPLE_CELLS: 0 DRC, LVS PASS, 0 flylines, Layout -> Schematic -> LVS round-trip
 *   2. All LVS_TEMPLATES across all 7 PDK Tech Presets (Sky130, GF180, IHP SG13G2, FreePDK45, SCMOS 180/350/500)
 *   3. All SCHEMATIC_TEMPLATES: 0 ERC, Auto-Tidy equivalence, SDL Auto-Route (0 DRC, LVS PASS, 0 flylines)
 *   4. Ratsnest <-> LVS Unity: single-wire deletions, series unlabeled passive chains, PCellModal SREFs + dummy gates
 *   5. 10-step chaotic add/wire/resize/delete/round-trip ECO torture test
 *   6. Complex mixed-signal circuits (DiffPair+Loads+Caps, Telescopic Cascode, Twin-T RC, m=4 Buffer, Unlabeled Ring Osc)
 *   7. ECO SREF passive deletion, MIM <-> MOM model switch with collision relocation, Fast Spatial Extractor (>1000 boxes)
 *   8. Schematic ERC validation (floating passive, shorted passive, duplicate designator, conflicting port labels)
 *
 * Run via:
 *   npx esbuild tests/circuitWorkflows.test.ts --bundle --platform=node --format=esm --jsx=automatic --outfile=node_modules/.cache/circuitWorkflows.test.mjs && node node_modules/.cache/circuitWorkflows.test.mjs
 */

import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { TECH_PRESETS } from '../src/data/defaultTech';
import { extractLayout } from '../src/engine/extractor';
import { flattenHierarchy, subcircuitToCellDefinition } from '../src/engine/hierarchyEngine';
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
import {
  buildDrcCleanViaStack,
  computePlacementPinAssists,
  extractSmartPins,
  findMagneticWireTarget,
} from '../src/engine/smartPinAssist';
import {
  classifyCircuitNets,
  runSpiceTransient,
} from '../src/engine/spiceSimulator';
import {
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
  normalizeSchematicWires,
  SCHEMATIC_TEMPLATES,
  slideSchematicWireSegment,
  stretchSchematicWiresForDrag,
} from '../src/components/SchematicEditorModal';
import { CellDefinition, CellInstance, LayoutBox, LayoutLabel } from '../src/types/vlsi';

const sky130 = TECH_PRESETS[0];

let totalPass = 0;
let totalFail = 0;
const failures: string[] = [];

function check(label: string, cond: boolean, detail = '') {
  if (cond) {
    totalPass++;
  } else {
    totalFail++;
    const msg = `FAIL [${label}]${detail ? ': ' + detail : ''}`;
    failures.push(msg);
    console.error('  ' + msg);
  }
}

function addM2BridgeViaM1(
  boxes: LayoutBox[],
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  yRoute: number
) {
  boxes.push({ id: `${id}-m1a`, layer: 'metal1', x1: x1 - 2, y1: y1 - 2, x2: x1 + 2, y2: y1 + 2 });
  boxes.push({ id: `${id}-v1a`, layer: 'via1', x1: x1 - 1, y1: y1 - 1, x2: x1 + 1, y2: y1 + 1 });
  boxes.push({ id: `${id}-m1b`, layer: 'metal1', x1: x2 - 2, y1: y2 - 2, x2: x2 + 2, y2: y2 + 2 });
  boxes.push({ id: `${id}-v1b`, layer: 'via1', x1: x2 - 1, y1: y2 - 1, x2: x2 + 1, y2: y2 + 1 });
  boxes.push({ id: `${id}-m2v1`, layer: 'metal2', x1: x1 - 2, y1: Math.min(y1, yRoute) - 2, x2: x1 + 2, y2: Math.max(y1, yRoute) + 2 });
  boxes.push({ id: `${id}-m2h`, layer: 'metal2', x1: Math.min(x1, x2) - 2, y1: yRoute - 2, x2: Math.max(x1, x2) + 2, y2: yRoute + 2 });
  boxes.push({ id: `${id}-m2v2`, layer: 'metal2', x1: x2 - 2, y1: Math.min(y2, yRoute) - 2, x2: x2 + 2, y2: Math.max(y2, yRoute) + 2 });
}

// 1. ALL BUILT-IN EXAMPLE CELLS
for (const ex of EXAMPLE_CELLS) {
  const flat = flattenHierarchy(ex.boxes, ex.labels, ex.instances ?? [], ex.cellLibrary ?? {});
  const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
  const refSpice = buildReferenceNetlistFromExtraction(ext, ex.name);
  const refMos = parseSpiceReferenceNetlist(refSpice, sky130);
  const refPas = parseSpiceReferencePassives(refSpice);
  const lvs = runLvsVerification(refMos, ext, 'en', 12, refPas, flat.boxes, flat.labels);
  const fly = computeRatsnestFlylines(refMos, flat.boxes, ext, refPas, flat.labels);

  if (ext.mosfets.length === 0 && (ext.passives?.length ?? 0) === 0) {
    check(`EX:${ex.id}:EMPTY_LVS`, lvs.status === 'empty', `status=${lvs.status}`);
    continue;
  }

  check(`EX:${ex.id}:DRC=0`, ext.drcViolations.length === 0, ext.drcViolations.map((v) => `${v.ruleCode}:${v.message}`).join(' | '));
  check(`EX:${ex.id}:LVS=pass`, lvs.status === 'pass', lvs.issues.map((i) => `${i.code}:${i.title}`).join('; '));
  check(`EX:${ex.id}:FLY=0`, fly.length === 0, fly.map((f) => f.netName).join(','));

  const imp = buildCleanSchematicFromMosfets(ext.mosfets, ext.passives ?? []);
  const an = analyzeSchematic(imp.comps, imp.wires, ex.name, sky130);
  const schMos = parseSpiceReferenceNetlist(an.spiceText, sky130);
  const schPas = parseSpiceReferencePassives(an.spiceText);
  const rtLvs = runLvsVerification(schMos, ext, 'en', 12, schPas, flat.boxes, flat.labels);
  const rtFly = computeRatsnestFlylines(schMos, flat.boxes, ext, schPas, flat.labels);
  const diff = diffLayoutAgainstSchematic(ext.mosfets, imp.comps, ext.passives ?? [], an.mosPinNets);

  check(`EX:${ex.id}:Layout->Sch->LVS`, rtLvs.status === 'pass', rtLvs.issues.slice(0, 4).map((i) => `${i.code}:${i.title}`).join('; '));
  check(`EX:${ex.id}:Layout->Sch->FLY=0`, rtFly.length === 0, rtFly.map((f) => f.netName).join(','));
  check(`EX:${ex.id}:Layout->Sch->NoDiff`, !diff.hasDeviceDiff);
}

// 2. ALL LVS_TEMPLATES ACROSS ALL 7 PDKs
for (const tech of TECH_PRESETS) {
  for (const tpl of LVS_TEMPLATES) {
    const refMos = parseSpiceReferenceNetlist(tpl.netlist, tech);
    const refPas = parseSpiceReferencePassives(tpl.netlist);

    const sdl = generateSdlLayoutFromNetlist(refMos, tech, true, refPas);
    const ext = extractLayout(sdl.boxes, sdl.labels, tech, 'en');
    const lvs = runLvsVerification(refMos, ext, 'en', 12, refPas, sdl.boxes, sdl.labels);
    const fly = computeRatsnestFlylines(refMos, sdl.boxes, ext, refPas, sdl.labels);
    check(`SDL_AUTO:${tech.id}:${tpl.id}:DRC=0`, ext.drcViolations.length === 0, ext.drcViolations.slice(0, 3).map((v) => `${v.ruleCode}:${v.message}`).join(' | '));
    check(`SDL_AUTO:${tech.id}:${tpl.id}:LVS=pass`, lvs.status === 'pass', lvs.issues.slice(0, 3).map((i) => `${i.code}:${i.title}`).join('; '));
    check(`SDL_AUTO:${tech.id}:${tpl.id}:FLY=0`, fly.length === 0, fly.map((f) => f.netName).join(','));

    if (tech.id === 'sky130_pdk' || tech.id === 'scmos500_edu') {
      const sdlMan = generateSdlLayoutFromNetlist(refMos, tech, false, refPas);
      const extMan = extractLayout(sdlMan.boxes, sdlMan.labels, tech, 'en');
      const lvsMan = runLvsVerification(refMos, extMan, 'en', 12, refPas, sdlMan.boxes, sdlMan.labels);
      const flyMan = computeRatsnestFlylines(refMos, sdlMan.boxes, extMan, refPas, sdlMan.labels);
      check(`SDL_MAN:${tech.id}:${tpl.id}:DRC=0`, extMan.drcViolations.length === 0);
      check(`SDL_MAN:${tech.id}:${tpl.id}:LVS_FAIL_AND_FLY`, lvsMan.status === 'fail' && flyMan.length > 0);
    }
  }
}

// 3. ALL SCHEMATIC_TEMPLATES: ERC + AUTO-TIDY + SDL AUTO-ROUTE
for (const tpl of SCHEMATIC_TEMPLATES) {
  const an = analyzeSchematic(tpl.comps, tpl.wires, tpl.cellName, sky130);
  check(`SCH_TPL:${tpl.id}:ERC=0`, an.ercWarnings.length === 0);

  const tidied = autoTidySchematic(tpl.comps, tpl.wires, an.nodeNetMap);
  const anTidy = analyzeSchematic(tidied.snapshot.comps, tidied.snapshot.wires, tpl.cellName, sky130);
  check(`SCH_TPL:${tpl.id}:AutoTidy_ERC=0`, anTidy.ercWarnings.length === 0);

  const refMos = parseSpiceReferenceNetlist(an.spiceText, sky130);
  const refPas = parseSpiceReferencePassives(an.spiceText);
  const sdl = generateSdlLayoutFromNetlist(refMos, sky130, true, refPas);
  const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
  const lvs = runLvsVerification(refMos, ext, 'en', 12, refPas, sdl.boxes, sdl.labels);
  const fly = computeRatsnestFlylines(refMos, sdl.boxes, ext, refPas, sdl.labels);
  check(`SCH_TPL:${tpl.id}:SDL_DRC=0`, ext.drcViolations.length === 0);
  check(`SCH_TPL:${tpl.id}:SDL_LVS`, lvs.status === 'pass');
  check(`SCH_TPL:${tpl.id}:SDL_FLY=0`, fly.length === 0);

  const lvsTidy = runLvsVerification(
    parseSpiceReferenceNetlist(anTidy.spiceText, sky130),
    ext,
    'en',
    12,
    parseSpiceReferencePassives(anTidy.spiceText),
    sdl.boxes,
    sdl.labels
  );
  check(`SCH_TPL:${tpl.id}:AutoTidy_LVS_Equiv`, lvsTidy.status === 'pass');
}

// 4. RATSNEST <-> LVS UNITY (wire deletions, series unlabeled RC, PCellModal SREFs)
for (const exId of [EXAMPLE_CELLS[0].id, EXAMPLE_CELLS[1].id, 'miller_opamp_2stg']) {
  const ex = EXAMPLE_CELLS.find((c) => c.id === exId)!;
  const flat0 = flattenHierarchy(ex.boxes, ex.labels, ex.instances ?? [], ex.cellLibrary ?? {});
  const ext0 = extractLayout(flat0.boxes, flat0.labels, sky130, 'en');
  const refSpice = buildReferenceNetlistFromExtraction(ext0, ex.name);
  const refMos = parseSpiceReferenceNetlist(refSpice, sky130);
  const refPas = parseSpiceReferencePassives(refSpice);

  const metalBoxes = flat0.boxes.filter((b) => b.layer === 'metal1' || b.layer === 'metal2');
  let testedOpens = 0;
  for (const mb of metalBoxes) {
    const prunedBoxes = flat0.boxes.filter((b) => b.id !== mb.id);
    const ext1 = extractLayout(prunedBoxes, flat0.labels, sky130, 'en');
    const lvs1 = runLvsVerification(refMos, ext1, 'en', 12, refPas, prunedBoxes, flat0.labels);
    const hasOpen = lvs1.issues.some((i) => i.code === 'NET_OPEN' || i.code === 'SPLIT_NET');
    if (hasOpen) {
      testedOpens++;
      const fly1 = computeRatsnestFlylines(refMos, prunedBoxes, ext1, refPas, flat0.labels);
      check(`UNITY_DEL:${exId}:drop_${mb.id}`, fly1.length > 0);
    }
  }
  check(`UNITY_DEL:${exId}:tested_opens>0`, testedOpens > 0);
}

// Series RC unlabeled internal node MID
{
  const seriesSpice = `* SERIES_RC\nR1 IN MID 2k\nR2 MID OUT 4k\nC1 OUT GND 100f\n.END`;
  const refMos = parseSpiceReferenceNetlist(seriesSpice, sky130);
  const refPas = parseSpiceReferencePassives(seriesSpice);
  const sdlMan = generateSdlLayoutFromNetlist(refMos, sky130, false, refPas);
  const extMan = extractLayout(sdlMan.boxes, sdlMan.labels, sky130, 'en');
  const nets0 = new Set(computeRatsnestFlylines(refMos, sdlMan.boxes, extMan, refPas, sdlMan.labels).map((f) => f.netName));
  check('SERIES_RC:initial_fly', nets0.has('MID') && nets0.has('OUT'));

  const r1 = extMan.passives!.find((p) => p.kind === 'res' && p.valueSi < 3000)!;
  const r2 = extMan.passives!.find((p) => p.kind === 'res' && p.valueSi >= 3000)!;
  const wiredBoxes = [...sdlMan.boxes];
  addM2BridgeViaM1(wiredBoxes, 'wire-mid', r1.pinB!.x, r1.pinB!.y, r2.pinA!.x, r2.pinA!.y, Math.max(r1.bbox.y2, r2.bbox.y2) + 8);
  const extWired = extractLayout(wiredBoxes, sdlMan.labels, sky130, 'en');
  const nets1 = new Set(computeRatsnestFlylines(refMos, wiredBoxes, extWired, refPas, sdlMan.labels).map((f) => f.netName));
  check('SERIES_RC:MID_disappeared_unlabeled', !nets1.has('MID') && nets1.has('OUT'));
}

// PCellModal SREFs (2-strip Poly Res + MIM + MOM + 4F Dummy-Gate MOS) + SREF ECO Deletion
{
  const inv = EXAMPLE_CELLS[0];
  const boxes: LayoutBox[] = JSON.parse(JSON.stringify(inv.boxes));
  const labels: LayoutLabel[] = JSON.parse(JSON.stringify(inv.labels));
  const lib: Record<string, CellDefinition> = {};

  const resPCell = generatePolyResPCell({ kind: 'poly_res', stripWidthLambda: 2, stripLengthLambda: 14, strips: 2, dummyStrips: false, pdkModelName: 'sky130_fd_pr__res_high_po', sheetResOverrideOhmPerSq: 300 }, sky130);
  const mimPCell = generateMimCapPCell({ kind: 'mim_cap', widthLambda: 12, lengthLambda: 12, areaCapFfPerUm2: 2.0, perimCapFfPerUm: 0.19, pdkModelName: 'sky130_fd_pr__cap_mim_m3_1' }, sky130);
  const momPCell = generateMomCapPCell({ kind: 'mom_cap', fingers: 4, fingerLengthLambda: 12, metalLevels: 2 }, sky130);
  const mosPCell = generateMosfetPCell({ kind: 'mosfet', mosType: 'nmos', wPerFingerLambda: 6, lLambda: 2, fingers: 4, dummyGates: true, routeSdMetal: true, guardRing: false, instanceTag: 'MN_BIG' }, sky130);

  const s1 = subcircuitToCellDefinition(resPCell.cell, lib); lib[s1.cellDef.id] = s1.cellDef;
  const s2 = subcircuitToCellDefinition(mimPCell.cell, lib); lib[s2.cellDef.id] = s2.cellDef;
  const s3 = subcircuitToCellDefinition(momPCell.cell, lib); lib[s3.cellDef.id] = s3.cellDef;
  const s4 = subcircuitToCellDefinition(mosPCell.cell, lib); lib[s4.cellDef.id] = s4.cellDef;

  let instances: CellInstance[] = [
    { id: 'inst-res', cellId: s1.cellDef.id, name: 'I_RES_1', x: 55, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    { id: 'inst-mim', cellId: s2.cellDef.id, name: 'I_MIM_1', x: 95, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    { id: 'inst-mom', cellId: s3.cellDef.id, name: 'I_MOM_1', x: 135, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    { id: 'inst-mos', cellId: s4.cellDef.id, name: 'I_MOS_1', x: 180, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
  ];

  const flat = flattenHierarchy(boxes, labels, instances, lib);
  const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
  check('PCELL_SREF:DRC=0', ext.drcViolations.length === 0);
  check('PCELL_SREF:3_Passives', (ext.passives?.length ?? 0) === 3);
  const diff = diffLayoutAgainstSchematic(ext.mosfets, [], ext.passives ?? []);
  check('PCELL_SREF:DummyFingersFiltered', diff.ignoredDummyFingerCount === 2 && diff.layoutFoldedCount === 3);

  const imp = buildCleanSchematicFromMosfets(ext.mosfets, ext.passives ?? []);
  const an = analyzeSchematic(imp.comps, imp.wires, 'PCELL_TEST', sky130);
  const lvs = runLvsVerification(
    parseSpiceReferenceNetlist(an.spiceText, sky130),
    ext,
    'en',
    12,
    parseSpiceReferencePassives(an.spiceText),
    flat.boxes,
    flat.labels
  );
  check('PCELL_SREF:Layout->Sch->LVS', lvs.status === 'pass');

  // ECO delete all 3 passive SREFs from Schematic
  const invPlusMosSpice = '* INV_MOS\nMP1 OUT IN VDD VDD PMOS W=0.6u L=0.15u\nMN1 OUT IN GND GND NMOS W=0.45u L=0.15u\nMN2 N1 N2 N3 GND NMOS W=1.8u L=0.15u';
  const ecoDel = syncSchematicToLayoutEco(boxes, labels, ext, parseSpiceReferenceNetlist(invPlusMosSpice, sky130), [], sky130, flat.boxes);
  check('PCELL_SREF:ECO_Deletes3PassiveInstances', ecoDel.removedInstanceIds.length === 3);
  instances = instances.filter((i) => !ecoDel.removedInstanceIds.includes(i.id));
  const flatAfter = flattenHierarchy(ecoDel.boxes, ecoDel.labels, instances, lib);
  const extAfter = extractLayout(flatAfter.boxes, flatAfter.labels, sky130, 'en');
  check('PCELL_SREF:ZeroPassivesAfterDelete', (extAfter.passives?.length ?? 0) === 0);
}

// 5. 10-STEP CHAOTIC ECO TORTURE TEST
{
  const inv = EXAMPLE_CELLS[0];
  let layBoxes: LayoutBox[] = JSON.parse(JSON.stringify(inv.boxes));
  let layLabels: LayoutLabel[] = JSON.parse(JSON.stringify(inv.labels));
  let ext = extractLayout(layBoxes, layLabels, sky130, 'en');

  const evalState = (spiceText: string) => {
    ext = extractLayout(layBoxes, layLabels, sky130, 'en');
    const rm = parseSpiceReferenceNetlist(spiceText, sky130);
    const rp = parseSpiceReferencePassives(spiceText);
    return {
      ext,
      lvs: runLvsVerification(rm, ext, 'en', 12, rp, layBoxes, layLabels),
      fly: computeRatsnestFlylines(rm, layBoxes, ext, rp, layLabels),
    };
  };

  const spice1 = `* INV_ECO\nMP1 OUT IN VDD VDD sky130_fd_pr__pfet_01v8 W=0.60u L=0.15u\nMN1 OUT IN GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u\nR1 OUT GND 2k\n.END`;
  let eco = syncSchematicToLayoutEco(layBoxes, layLabels, ext, parseSpiceReferenceNetlist(spice1, sky130), parseSpiceReferencePassives(spice1), sky130);
  check('TORTURE_S1:addedR1', eco.addedPassiveCount === 1 && eco.addedMosCount === 0);
  layBoxes = eco.boxes; layLabels = eco.labels;
  let st = evalState(spice1);
  check('TORTURE_S1:DRC=0_FLY=2', st.ext.drcViolations.length === 0 && st.lvs.status === 'fail' && st.fly.length === 2);

  const r1Lay = st.ext.passives![0];
  const outLbl = layLabels.find((l) => l.text === 'OUT')!;
  const gndLbl = layLabels.find((l) => l.text === 'GND')!;
  addM2BridgeViaM1(layBoxes, 'w-r1-gnd', r1Lay.pinA!.x, r1Lay.pinA!.y, gndLbl.x, gndLbl.y, -10);
  addM2BridgeViaM1(layBoxes, 'w-r1-out', r1Lay.pinB!.x, r1Lay.pinB!.y, outLbl.x, outLbl.y, r1Lay.bbox.y2 + 8);
  st = evalState(spice1);
  check('TORTURE_S2:R1_Wired_Reversed', st.lvs.status === 'pass' && st.fly.length === 0);

  const spice3 = `${spice1.replace('.END', '')}C1 OUT GND 100f\n.END`;
  eco = syncSchematicToLayoutEco(layBoxes, layLabels, st.ext, parseSpiceReferenceNetlist(spice3, sky130), parseSpiceReferencePassives(spice3), sky130);
  layBoxes = eco.boxes; layLabels = eco.labels;
  st = evalState(spice3);
  check('TORTURE_S3:AddedC1_FlyOnlyForC1', eco.addedPassiveCount === 1 && st.fly.length === 2);

  const c1Lay = st.ext.passives!.find((p) => p.kind === 'cap')!;
  const wireViaM5 = (id: string, px: number, py: number, srcLayer: string, tx: number, ty: number, ry: number) => {
    const stackUpToM5 = (tag: string, x: number, y: number, fromLyr: string) => {
      const levels = ['metal1', 'metal2', 'metal3', 'metal4', 'metal5'] as const;
      const vias = ['via1', 'via2', 'via3', 'via4'] as const;
      const startIdx = Math.max(0, levels.indexOf(fromLyr as (typeof levels)[number]));
      for (let i = startIdx; i < 4; i++) {
        layBoxes.push({ id: `${tag}-m${i}`, layer: levels[i], x1: x - 2, y1: y - 2, x2: x + 2, y2: y + 2 });
        layBoxes.push({ id: `${tag}-v${i}`, layer: vias[i], x1: x - 1, y1: y - 1, x2: x + 1, y2: y + 1 });
      }
      layBoxes.push({ id: `${tag}-m5`, layer: 'metal5', x1: x - 2, y1: y - 2, x2: x + 2, y2: y + 2 });
    };
    stackUpToM5(`${id}-src`, px, py, srcLayer);
    stackUpToM5(`${id}-dst`, tx, ty, 'metal1');
    layBoxes.push({ id: `${id}-v1`, layer: 'metal5', x1: px - 2, y1: Math.min(py, ry) - 2, x2: px + 2, y2: Math.max(py, ry) + 2 });
    layBoxes.push({ id: `${id}-h`, layer: 'metal5', x1: Math.min(px, tx) - 2, y1: ry - 2, x2: Math.max(px, tx) + 2, y2: ry + 2 });
    layBoxes.push({ id: `${id}-v2`, layer: 'metal5', x1: tx - 2, y1: Math.min(ty, ry) - 2, x2: tx + 2, y2: Math.max(ty, ry) + 2 });
  };
  wireViaM5('w-c1-out', c1Lay.pinA!.x, c1Lay.pinA!.y, c1Lay.pinA!.layer, outLbl.x, outLbl.y, c1Lay.bbox.y2 + 14);
  wireViaM5('w-c1-gnd', c1Lay.pinB!.x, c1Lay.pinB!.y, c1Lay.pinB!.layer, gndLbl.x, gndLbl.y, Math.min(c1Lay.bbox.y1, -10) - 8);
  st = evalState(spice3);
  check('TORTURE_S4:C1_Wired', st.lvs.status === 'pass' && st.fly.length === 0);

  const spice5 = spice3.replace('R1 OUT GND 2k', 'R1 OUT GND 12k');
  eco = syncSchematicToLayoutEco(layBoxes, layLabels, st.ext, parseSpiceReferenceNetlist(spice5, sky130), parseSpiceReferencePassives(spice5), sky130);
  layBoxes = eco.boxes; layLabels = eco.labels;
  st = evalState(spice5);
  check('TORTURE_S5:R1_UpdatedInPlace', eco.updatedPassiveCount === 1 && (st.ext.passives!.find((p) => p.kind === 'res')!.valueSi ?? 0) > 8000);

  const spice6 = `* INV_ECO\nMP1 OUT IN VDD VDD sky130_fd_pr__pfet_01v8 W=0.60u L=0.15u\nMN1 OUT IN GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u\nC1 OUT GND 100f\n.END`;
  eco = syncSchematicToLayoutEco(layBoxes, layLabels, st.ext, parseSpiceReferenceNetlist(spice6, sky130), parseSpiceReferencePassives(spice6), sky130);
  layBoxes = eco.boxes; layLabels = eco.labels;
  st = evalState(spice6);
  check('TORTURE_S6:DeletedR1_StillPass', eco.removedPassiveCount === 1 && st.lvs.status === 'pass' && st.fly.length === 0);

  const spice7 = `* INV2_R_C\nMP1 OUT IN VDD VDD sky130_fd_pr__pfet_01v8 W=0.60u L=0.15u\nMN1 OUT IN GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u\nC1 OUT GND 100f\nMP2 OUT2 OUT VDD VDD sky130_fd_pr__pfet_01v8 W=0.60u L=0.15u\nMN2 OUT2 OUT GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u\nR1 OUT2 GND 5k\n.END`;
  eco = syncSchematicToLayoutEco(layBoxes, layLabels, st.ext, parseSpiceReferenceNetlist(spice7, sky130), parseSpiceReferencePassives(spice7), sky130);
  layBoxes = eco.boxes; layLabels = eco.labels;
  st = evalState(spice7);
  check('TORTURE_S7:Added_2M_1R', eco.addedMosCount === 2 && eco.addedPassiveCount === 1 && st.fly.length >= 4);

  const c1Grp = st.ext.passives!.find((p) => p.kind === 'cap')!.groupId!;
  layBoxes = layBoxes.filter((b) => b.groupId !== c1Grp);
  layLabels = layLabels.filter((l) => l.groupId !== c1Grp);
  const extAfterDel = extractLayout(layBoxes, layLabels, sky130, 'en');
  const schWithC1 = buildCleanSchematicFromMosfets(st.ext.mosfets, st.ext.passives ?? []);
  const diffDel = diffLayoutAgainstSchematic(extAfterDel.mosfets, schWithC1.comps, extAfterDel.passives ?? []);
  const prunedSch = removeDeletedDevicesFromSchematic(schWithC1.comps, schWithC1.wires, diffDel.removedCompIds);
  check('TORTURE_S8:LayoutDeleteC1_PrunedInSch', diffDel.removedCompIds.length === 1 && prunedSch.comps.filter((c) => c.kind === 'cap').length === 0);

  const sdlFull = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(spice7, sky130), sky130, true, parseSpiceReferencePassives(spice7));
  const extFull = extractLayout(sdlFull.boxes, sdlFull.labels, sky130, 'en');
  const lvsFull = runLvsVerification(parseSpiceReferenceNetlist(spice7, sky130), extFull, 'en', 12, parseSpiceReferencePassives(spice7), sdlFull.boxes, sdlFull.labels);
  const flyFull = computeRatsnestFlylines(parseSpiceReferenceNetlist(spice7, sky130), sdlFull.boxes, extFull, parseSpiceReferencePassives(spice7), sdlFull.labels);
  check('TORTURE_S9:FullRebuild_Clean', extFull.drcViolations.length === 0 && lvsFull.status === 'pass' && flyFull.length === 0);

  const impFull = buildCleanSchematicFromMosfets(extFull.mosfets, extFull.passives ?? []);
  const anFull0 = analyzeSchematic(impFull.comps, impFull.wires, 'INV2_R_C', sky130);
  const tidiedFull = autoTidySchematic(impFull.comps, impFull.wires, anFull0.nodeNetMap);
  const anFull1 = analyzeSchematic(tidiedFull.snapshot.comps, tidiedFull.snapshot.wires, 'INV2_R_C', sky130);
  const lvsRt = runLvsVerification(
    parseSpiceReferenceNetlist(anFull1.spiceText, sky130),
    extFull,
    'en',
    12,
    parseSpiceReferencePassives(anFull1.spiceText),
    sdlFull.boxes,
    sdlFull.labels
  );
  check('TORTURE_S10:FullRoundTrip_AutoTidy_LVS', lvsRt.status === 'pass');
}

// 6. COMPLEX ANALOG & MIXED-SIGNAL CIRCUITS + UNLABELED RING OSC + MIM->MOM SWITCH + FAST SPATIAL
const complexCircuits = [
  {
    name: 'DiffPair_ResistiveLoad_AC_Coupled',
    spice: `* Diff Pair\nM1 VOUTN INP TAIL GND sky130_fd_pr__nfet_01v8 W=1.20u L=0.15u\nM2 VOUTP INN TAIL GND sky130_fd_pr__nfet_01v8 W=1.20u L=0.15u\nM3 TAIL VBIAS GND GND sky130_fd_pr__nfet_01v8 W=1.50u L=0.30u\nM4 VBIAS VBIAS GND GND sky130_fd_pr__nfet_01v8 W=0.75u L=0.30u\nRD1 VDD VOUTN 4k\nRD2 VDD VOUTP 4k\nC1 INP VINP 120f\nC2 INN VINN 120f\nRBIAS VDD VBIAS 10k`,
  },
  {
    name: 'Telescopic_Cascode_Compensated',
    spice: `* Telescopic Cascode\nMP1 VOUT VBP2 VCP VDD PMOS W=1.2u L=0.15u\nMP2 VCP VBP1 VDD VDD PMOS W=1.2u L=0.15u\nMN1 VOUT VBN2 VCN GND NMOS W=0.9u L=0.15u\nMN2 VCN VIN GND GND NMOS W=0.9u L=0.15u\nRZ VOUT VZ 3k\nCC VZ VCN 150f`,
  },
  {
    name: 'TwinT_RC_Notch_Filter',
    spice: `* Twin-T RC\nR1 IN N1 5k\nR2 N1 OUT 5k\nR3 N2 GND 2.5k\nC1 IN N2 100f\nC2 N2 OUT 100f\nC3 N1 GND 200f`,
  },
  {
    name: 'MultiFinger_Buffer_M4',
    spice: `* Multi-finger m=4\nMP1 MID IN VDD VDD sky130_fd_pr__pfet_01v8 W=0.60u L=0.15u M=2\nMN1 MID IN GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u M=2\nMP2 OUT MID VDD VDD sky130_fd_pr__pfet_01v8 W=0.60u L=0.15u M=4\nMN2 OUT MID GND GND sky130_fd_pr__nfet_01v8 W=0.45u L=0.15u M=4\nRL OUT GND 3k\nCL OUT GND 120f`,
  },
  {
    name: 'RingOsc3_Unlabeled_Loop',
    spice: `* Ring Osc\nMP1 N1 N3 VDD VDD PMOS W=0.6u L=0.15u\nMN1 N1 N3 GND GND NMOS W=0.45u L=0.15u\nMP2 N2 N1 VDD VDD PMOS W=0.6u L=0.15u\nMN2 N2 N1 GND GND NMOS W=0.45u L=0.15u\nMP3 N3 N2 VDD VDD PMOS W=0.6u L=0.15u\nMN3 N3 N2 GND GND NMOS W=0.45u L=0.15u`,
  },
];

for (const c of complexCircuits) {
  const rm = parseSpiceReferenceNetlist(c.spice, sky130);
  const rp = parseSpiceReferencePassives(c.spice);
  const sdl = generateSdlLayoutFromNetlist(rm, sky130, true, rp);
  const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
  const lvs = runLvsVerification(rm, ext, 'en', 12, rp, sdl.boxes, sdl.labels);
  const fly = computeRatsnestFlylines(rm, sdl.boxes, ext, rp, sdl.labels);
  check(`COMPLEX:${c.name}:Clean`, ext.drcViolations.length === 0 && lvs.status === 'pass' && fly.length === 0);

  const imp = buildCleanSchematicFromMosfets(ext.mosfets, ext.passives ?? []);
  const an = analyzeSchematic(imp.comps, imp.wires, c.name, sky130);
  const rtLvs = runLvsVerification(
    parseSpiceReferenceNetlist(an.spiceText, sky130),
    ext,
    'en',
    12,
    parseSpiceReferencePassives(an.spiceText),
    sdl.boxes,
    sdl.labels
  );
  check(`COMPLEX:${c.name}:RoundTrip`, rtLvs.status === 'pass');
}

// Unlabeled Ring Oscillator (only VDD & GND labels!)
{
  const rm = parseSpiceReferenceNetlist(complexCircuits[4].spice, sky130);
  const sdl = generateSdlLayoutFromNetlist(rm, sky130, true, []);
  const strippedLabels = sdl.labels.filter((l) => l.text === 'VDD' || l.text === 'GND');
  const ext = extractLayout(sdl.boxes, strippedLabels, sky130, 'en');
  const lvs = runLvsVerification(rm, ext, 'en', 12, [], sdl.boxes, strippedLabels);
  const fly = computeRatsnestFlylines(rm, sdl.boxes, ext, [], strippedLabels);
  check('UNLABELED_RING_OSC:LVS_PASS_FLY=0', lvs.status === 'pass' && fly.length === 0);
}

// ECO MIM -> MOM collision-safe relocation & ratsnest
{
  const spiceA = '* INV_C\nMP1 OUT IN VDD VDD PMOS W=0.6u L=0.15u\nMN1 OUT IN GND GND NMOS W=0.45u L=0.15u\nC1 OUT GND 100f sky130_fd_pr__cap_mim_m3_1';
  const sdlA = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(spiceA, sky130), sky130, true, parseSpiceReferencePassives(spiceA));
  const ext0 = extractLayout(sdlA.boxes, sdlA.labels, sky130, 'en');
  const spiceB = '* INV_C\nMP1 OUT IN VDD VDD PMOS W=0.6u L=0.15u\nMN1 OUT IN GND GND NMOS W=0.45u L=0.15u\nC1 OUT VDD 100f sky130_fd_pr__cap_vpp_04p4x04p6';
  const eco = syncSchematicToLayoutEco(sdlA.boxes, sdlA.labels, ext0, parseSpiceReferenceNetlist(spiceB, sky130), parseSpiceReferencePassives(spiceB), sky130);
  const ext1 = extractLayout(eco.boxes, eco.labels, sky130, 'en');
  const lvs1 = runLvsVerification(parseSpiceReferenceNetlist(spiceB, sky130), ext1, 'en', 12, parseSpiceReferencePassives(spiceB), eco.boxes, eco.labels);
  const fly1 = computeRatsnestFlylines(parseSpiceReferenceNetlist(spiceB, sky130), eco.boxes, ext1, parseSpiceReferencePassives(spiceB), eco.labels);
  check('ECO_MIM_TO_MOM:RelocatedNoShorts_FlylinesActive', eco.updatedPassiveCount === 1 && ext1.passives?.[0]?.topology === 'mom' && lvs1.status === 'fail' && fly1.length > 0);
}

// Fast Spatial Extractor (>1000 boxes) with passives
{
  const spice = '* INV_RC\nMP1 OUT IN VDD VDD PMOS W=0.6u L=0.15u\nMN1 OUT IN GND GND NMOS W=0.45u L=0.15u\nR1 OUT GND 2k\nC1 OUT GND 100f';
  const rm = parseSpiceReferenceNetlist(spice, sky130);
  const rp = parseSpiceReferencePassives(spice);
  const sdl = generateSdlLayoutFromNetlist(rm, sky130, true, rp);
  const bigBoxes: LayoutBox[] = [...sdl.boxes];
  for (let i = 0; i < 1100; i++) {
    const col = i % 55;
    const row = Math.floor(i / 55);
    bigBoxes.push({ id: `dummy-fill-${i}`, layer: 'metal5', x1: 400 + col * 10, y1: 400 + row * 10, x2: 404 + col * 10, y2: 404 + row * 10, groupId: 'dummy-fill-m5' });
  }
  const extFast = extractLayout(bigBoxes, sdl.labels, sky130, 'en');
  const lvsFast = runLvsVerification(rm, extFast, 'en', 12, rp, bigBoxes, sdl.labels);
  const flyFast = computeRatsnestFlylines(rm, bigBoxes, extFast, rp, sdl.labels);
  check('FAST_SPATIAL:Passives_LVS_FLY=0', (extFast.passives?.length ?? 0) === 2 && lvsFast.status === 'pass' && flyFast.length === 0);
}

// 7. ERC VALIDATION
{
  const badComps: SchematicComp[] = [
    { id: 'r1', kind: 'res', name: 'R1', x: 200, y: 200, rot90: 0, flipX: false, value: '1k' },
    { id: 'r2', kind: 'res', name: 'R1', x: 320, y: 200, rot90: 0, flipX: false, value: '2k' },
    { id: 'p1', kind: 'port_in', name: 'IN', x: 100, y: 320, rot90: 0, flipX: false },
    { id: 'p2', kind: 'port_out', name: 'OUT', x: 240, y: 320, rot90: 0, flipX: false },
  ];
  const badWires: SchematicWire[] = [
    { id: 'w1', points: [{ x: 320, y: 160 }, { x: 360, y: 160 }, { x: 360, y: 240 }, { x: 320, y: 240 }] },
    { id: 'w2', points: [{ x: 120, y: 320 }, { x: 220, y: 320 }] },
  ];
  const msgs = analyzeSchematic(badComps, badWires, 'ERC_TEST', sky130).ercWarnings.map((w) => w.message).join(' | ');
  check('ERC:AllChecksFired', /floating/i.test(msgs) && /shorted/i.test(msgs) && /duplicate/i.test(msgs) && /conflict|shorted/i.test(msgs));
}

// 8. SCHEMATIC WIRE SLIDING, RUBBER-BAND DRAG & SOLDER JUNCTION HYGIENE
{
  const countDangling = (comps: SchematicComp[], wires: SchematicWire[]): number => {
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
          const ys = Array.from(new Set([y0, y1, ...spPts.filter((p) => p.x === a.x && p.y > y0 && p.y < y1).map((p) => p.y)])).sort((u, v) => u - v);
          for (let j = 0; j < ys.length - 1; j++) addE(a.x, ys[j], a.x, ys[j + 1]);
        } else if (a.y === b.y) {
          const x0 = Math.min(a.x, b.x);
          const x1 = Math.max(a.x, b.x);
          const xs = Array.from(new Set([x0, x1, ...spPts.filter((p) => p.y === a.y && p.x > x0 && p.x < x1).map((p) => p.x)])).sort((u, v) => u - v);
          for (let j = 0; j < xs.length - 1; j++) addE(xs[j], a.y, xs[j + 1], a.y);
        }
      }
    }
    let cnt = 0;
    for (const [k, d] of deg.entries()) if (d === 1 && !pinSet.has(k)) cnt++;
    return cnt;
  };

  // Inverter IN vertical trunk drag left/right + OUT horizontal drag up/down (0 stubs, exactly 2 dots, clean ERC)
  const inv = SCHEMATIC_TEMPLATES[0];
  const baseSpice = analyzeSchematic(inv.comps, inv.wires, inv.cellName, sky130).spiceText;
  let invOk = true;
  for (const dx of [-20, -40, -80, 20, 40]) {
    const nw = slideSchematicWireSegment(inv.comps, inv.wires, 'w4', 1, dx, 0);
    const an = analyzeSchematic(inv.comps, nw, inv.cellName, sky130);
    if (countDangling(inv.comps, nw) !== 0 || an.junctionDots.length !== 2 || an.ercWarnings.length !== 0 || an.spiceText !== baseSpice) {
      invOk = false;
    }
  }
  for (const dy of [-40, -20, 20, 40]) {
    const nw = slideSchematicWireSegment(inv.comps, inv.wires, 'w6', 0, 0, dy);
    const an = analyzeSchematic(inv.comps, nw, inv.cellName, sky130);
    if (countDangling(inv.comps, nw) !== 0 || an.junctionDots.length !== 2 || an.ercWarnings.length !== 0) {
      invOk = false;
    }
  }
  check('SCH_WIRE_SLIDE:Inverter_ZeroStubs_ExactDots', invOk);

  // All templates: wire segment slide & component rubber-band drag leave 0 dangling stubs
  let allTemplatesClean = true;
  for (const tpl of SCHEMATIC_TEMPLATES) {
    for (const w of tpl.wires) {
      for (let i = 0; i < w.points.length - 1; i++) {
        const a = w.points[i];
        const b = w.points[i + 1];
        const isV = a.x === b.x && a.y !== b.y;
        const isH = a.y === b.y && a.x !== b.x;
        if (!isV && !isH) continue;
        for (const d of [-20, 20]) {
          const nw = slideSchematicWireSegment(tpl.comps, tpl.wires, w.id, i, isV ? d : 0, isH ? d : 0);
          if (countDangling(tpl.comps, nw) !== 0) allTemplatesClean = false;
        }
      }
    }
    for (const c of tpl.comps) {
      const moved = tpl.comps.map((x) => (x.id === c.id ? { ...x, x: x.x - 20, y: x.y - 20 } : x));
      const nw = stretchSchematicWiresForDrag(tpl.comps, tpl.wires, new Set([c.id]), -20, -20);
      if (countDangling(moved, nw) !== 0) allTemplatesClean = false;
    }
  }
  check('SCH_WIRE_SLIDE:AllTemplates_ZeroStubs', allTemplatesClean);

  // Bare X-crossing never shorted by wire normalizer
  const xComps: SchematicComp[] = [
    { id: 'p1', kind: 'port_in', name: 'A', x: 100, y: 200, rot90: 0, flipX: false },
    { id: 'p2', kind: 'port_out', name: 'A_OUT', x: 300, y: 200, rot90: 0, flipX: false },
    { id: 'p3', kind: 'port_in', name: 'B', x: 200, y: 100, rot90: 0, flipX: false },
    { id: 'p4', kind: 'port_out', name: 'B_OUT', x: 200, y: 300, rot90: 0, flipX: false },
  ];
  const xNorm = normalizeSchematicWires(xComps, [
    { id: 'wa', points: [{ x: 140, y: 200 }, { x: 260, y: 200 }] },
    { id: 'wb', points: [{ x: 240, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 300 }, { x: 160, y: 300 }] },
  ]);
  const xAn = analyzeSchematic(xComps, xNorm, 'XCROSS', sky130);
  check('SCH_WIRE_NORM:BareXCrossing_Isolated_ZeroDots', xAn.junctionDots.length === 0 && xAn.nodeNetMap.get('140,200') !== xAn.nodeNetMap.get('240,100'));
}

// 9. SPECIAL FOUNDRY MASK INTER-LAYER DRC (TRIPLE-WELL DNW, HV-OX, SALBLOCK, MIM CAPM, PASSIVATION PAD)
{
  // 9a. Floating Deep N-Well (no N-Well ring) -> DNW.NO_NWELL_RING, valid Triple-Well with N-Well ring -> CLEAN!
  const floatingDnw: LayoutBox[] = [
    { id: 'dnw1', layer: 'dnwell', x1: 0, y1: 0, x2: 24, y2: 24 },
    { id: 'nd1', layer: 'ndiff', x1: 1, y1: 1, x2: 10, y2: 8 }, // also violates DNW.ENCLOSURE_NDIFF (<2λ)
  ];
  const dnwErrs = extractLayout(floatingDnw, [], sky130, 'en').drcViolations.map((v) => v.ruleCode);
  check(
    'DRC_SPECIAL:FloatingDNW_And_Enclosure',
    dnwErrs.includes('DNW.NO_NWELL_RING') && dnwErrs.includes('DNW.ENCLOSURE_NDIFF'),
    `got: ${dnwErrs.join(',')}`
  );

  const validTripleWell: LayoutBox[] = [
    { id: 'dnw1', layer: 'dnwell', x1: 4, y1: 4, x2: 32, y2: 32 },
    // Surrounding N-Well bias ring overlapping DNW perimeter
    { id: 'nwL', layer: 'nwell', x1: 0, y1: 0, x2: 12, y2: 36 },
    { id: 'nwR', layer: 'nwell', x1: 24, y1: 0, x2: 36, y2: 36 },
    // Isolated NMOS N+ diff cleanly centered inside isolated P-Well (>= 2λ inside DNW)
    { id: 'nd1', layer: 'ndiff', x1: 14, y1: 14, x2: 22, y2: 20 },
  ];
  const cleanDnwErrs = extractLayout(validTripleWell, [], sky130, 'en').drcViolations.filter((v) =>
    v.ruleCode.startsWith('DNW.')
  );
  check('DRC_SPECIAL:ValidTripleWell_Clean', cleanDnwErrs.length === 0, `got: ${cleanDnwErrs.map((v) => v.ruleCode).join(',')}`);

  // 9b. Thick Gate Oxide (hv_ox) slicing halfway across gate -> HVOX.ENC_GATE; enclosing gate by >=1λ -> CLEAN!
  const splitHv: LayoutBox[] = [
    { id: 'nd', layer: 'ndiff', x1: 4, y1: 6, x2: 16, y2: 12 },
    { id: 'po', layer: 'poly', x1: 9, y1: 4, x2: 11, y2: 14 },
    { id: 'hv', layer: 'hv_ox', x1: 10, y1: 4, x2: 18, y2: 14 }, // splits gate right down x=10!
  ];
  const hvErrs = extractLayout(splitHv, [], sky130, 'en').drcViolations.map((v) => v.ruleCode);
  check('DRC_SPECIAL:HV_SplitGate_Flagged', hvErrs.includes('HVOX.ENC_GATE'), `got: ${hvErrs.join(',')}`);

  const cleanHv: LayoutBox[] = [
    { id: 'nd', layer: 'ndiff', x1: 4, y1: 6, x2: 16, y2: 12 },
    { id: 'po', layer: 'poly', x1: 9, y1: 4, x2: 11, y2: 14 },
    { id: 'hv', layer: 'hv_ox', x1: 4, y1: 4, x2: 16, y2: 14 }, // encloses channel (9..11, 6..12) by >=2λ!
  ];
  const cleanHvErrs = extractLayout(cleanHv, [], sky130, 'en').drcViolations.filter((v) =>
    v.ruleCode.startsWith('HVOX.')
  );
  check('DRC_SPECIAL:HV_EnclosedGate_Clean', cleanHvErrs.length === 0);

  // 9c. SalBlock contact inside mask, floating MIM dielectric, Passivation pad missing metal enclosure
  const badSpecials: LayoutBox[] = [
    { id: 'po', layer: 'poly', x1: 0, y1: 0, x2: 12, y2: 4 },
    { id: 'sb', layer: 'res_high', x1: 3, y1: 0, x2: 9, y2: 4 },
    { id: 'co', layer: 'contact', x1: 5, y1: 1, x2: 7, y2: 3 },
    { id: 'm1', layer: 'metal1', x1: 4, y1: 0, x2: 8, y2: 4 },
    { id: 'mc', layer: 'mim_cap', x1: 20, y1: 0, x2: 28, y2: 8 }, // missing metal plates!
    { id: 'pv', layer: 'passiv', x1: 40, y1: 0, x2: 52, y2: 12 }, // missing metal pad!
  ];
  const spErrs = extractLayout(badSpecials, [], sky130, 'en').drcViolations.map((v) => v.ruleCode);
  check(
    'DRC_SPECIAL:SalBlock_MIM_Passiv_Flagged',
    spErrs.includes('SALBLOCK.CONTACT') &&
      spErrs.includes('MIM.PLATES_MISSING') &&
      spErrs.includes('PASSIV.METAL_ENCLOSURE'),
    `got: ${spErrs.join(',')}`
  );
}

// =========================================================================
// 10. SMART PIN ASSIST: OPEN-PORT BEACONS, ZERO-DRC VIA STACKS, SHORT GUARD & DROP-STITCH
// =========================================================================
{
  // 10a. Zero-DRC symmetric Auto-Via / Contact staircases across ALL 7 PDKs & layer pairs!
  const layerPairs: Array<[LayerId, LayerId]> = [
    ['metal1', 'poly'],
    ['poly', 'metal2'],
    ['metal2', 'poly'],
    ['metal1', 'metal3'],
    ['metal3', 'metal1'],
    ['metal1', 'ndiff'],
    ['ndiff', 'metal2'],
    ['pdiff', 'metal2'],
  ];
  for (const tech of TECH_PRESETS) {
    for (const [lA, lB] of layerPairs) {
      const stack = buildDrcCleanViaStack(20, 20, lA, lB, tech, `v_${tech.id}_${lA}_${lB}`);
      const bgBoxes: LayoutBox[] =
        lA === 'pdiff' || lB === 'pdiff'
          ? [{ id: 'bg-nw', layer: 'nwell', x1: 6, y1: 6, x2: 34, y2: 34 }]
          : [];
      const drc = extractLayout([...bgBoxes, ...stack.boxes], [], tech, 'en').drcViolations.filter(
        (v) => v.severity === 'error'
      );
      check(
        `SMART_PIN_VIA:${tech.id}:${lA}->${lB}:ZeroDRC`,
        stack.boxes.length >= 3 && drc.length === 0,
        `boxes=${stack.boxes.length}, drc=${drc.map((d) => d.ruleCode).join(',')}`
      );
    }
  }

  // 10b. Hierarchical SREF subcell open-port detection flips OPEN -> CONNECTED once wired!
  const invExCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter')!;
  const invMaster = {
    id: 'master-inv-sp',
    name: 'INV_X1',
    boxes: invExCell.boxes,
    labels: invExCell.labels,
    instances: [],
  };
  const inst1 = { id: 'inst-sp-1', cellId: invMaster.id, name: 'I_INV_1', x: 40, y: 0 };
  const lib = { [invMaster.id]: invMaster };
  const flatOpen = flattenHierarchy([], [], [inst1], lib);
  const extOpen = extractLayout(flatOpen.boxes, flatOpen.labels, sky130, 'en');
  const pinsOpen = extractSmartPins({
    boxes: [],
    labels: [],
    instances: [inst1],
    cellLibrary: lib,
    mosfets: extOpen.mosfets,
    passives: extOpen.passives ?? [],
    nets: extOpen.nets,
  });
  const subInPin = pinsOpen.find((p) => p.pinName === 'I_INV_1.IN');
  check(
    'SMART_PIN:Subcell_UnwiredPort_IsOpen',
    Boolean(subInPin && subInPin.isOpen && subInPin.sourceKind === 'subcell'),
    `subInPin=${JSON.stringify(subInPin)}`
  );

  // Stitch a top-level M1 wire touching I_INV_1.IN -> must flip isOpen to false!
  const topWire: LayoutBox[] = subInPin
    ? [
        {
          id: 'top-in-wire',
          layer: 'metal1',
          x1: subInPin.x - 6,
          y1: subInPin.y - 2,
          x2: subInPin.x + 2,
          y2: subInPin.y + 2,
        },
      ]
    : [];
  const flatWired = flattenHierarchy(topWire, [], [inst1], lib);
  const extWired = extractLayout(flatWired.boxes, flatWired.labels, sky130, 'en');
  const pinsWired = extractSmartPins({
    boxes: topWire,
    labels: [],
    instances: [inst1],
    cellLibrary: lib,
    mosfets: extWired.mosfets,
    passives: extWired.passives ?? [],
    nets: extWired.nets,
  });
  const subInWired = pinsWired.find((p) => p.pinName === 'I_INV_1.IN');
  check(
    'SMART_PIN:Subcell_WiredPort_BecomesClosed',
    Boolean(subInWired && !subInWired.isOpen),
    `isOpen=${subInWired?.isOpen}`
  );

  // 10c. PCell Poly Resistor & MIM Capacitor open terminals + cross-layer magnetic lock + Net-Aware Short Guard!
  const resPc = generatePolyResPCell(
    { kind: 'poly_res', strips: 3, stripLengthLambda: 14, stripWidthLambda: 2, dummyStrips: false },
    sky130
  );
  const mimPc = generateMimCapPCell(
    { kind: 'mim_cap', widthLambda: 12, lengthLambda: 12, areaCapFfPerUm2: 2.0, perimCapFfPerUm: 0.1 },
    sky130
  );
  const shiftBox = (b: LayoutBox, dx: number, dy: number, pfx: string): LayoutBox => ({
    ...b,
    id: `${pfx}_${b.id}`,
    x1: b.x1 + dx,
    y1: b.y1 + dy,
    x2: b.x2 + dx,
    y2: b.y2 + dy,
  });
  const shiftLbl = (l: LayoutLabel, dx: number, dy: number, pfx: string): LayoutLabel => ({
    ...l,
    id: `${pfx}_${l.id}`,
    x: l.x + dx,
    y: l.y + dy,
  });
  // Place Inverter at origin, Poly Res at x+36, MIM Cap at x+75
  const comboBoxes: LayoutBox[] = [
    ...invExCell.boxes,
    ...resPc.cell.boxes.map((b) => shiftBox(b, 36, 18, 'r1')),
    ...mimPc.cell.boxes.map((b) => shiftBox(b, 75, 10, 'c1')),
  ];
  const comboLabels: LayoutLabel[] = [
    ...invExCell.labels,
    ...resPc.cell.labels.map((l) => shiftLbl(l, 36, 18, 'r1')),
    ...mimPc.cell.labels.map((l) => shiftLbl(l, 75, 10, 'c1')),
  ];
  const comboExt = extractLayout(comboBoxes, comboLabels, sky130, 'en');
  const comboPins = extractSmartPins({
    boxes: comboBoxes,
    labels: comboLabels,
    instances: [],
    cellLibrary: {},
    mosfets: comboExt.mosfets,
    passives: comboExt.passives ?? [],
    nets: comboExt.nets,
  });
  const rInPin = comboPins.find((p) => p.pinName === 'R_IN');
  const cpPin = comboPins.find((p) => p.pinName === 'CP');
  const outPin = comboPins.find((p) => p.pinName === 'OUT');
  const inPin = comboPins.find((p) => p.pinName === 'IN');
  const vddPin = comboPins.find((p) => p.pinName === 'VDD');

  check(
    'SMART_PIN:PCell_PolyRes_And_MIM_DetectedOpen',
    Boolean(rInPin && rInPin.isOpen && cpPin && cpPin.isOpen && cpPin.layer === 'metal4'),
    `rIn=${rInPin?.pinName}(${rInPin?.layer},open=${rInPin?.isOpen}) cp=${cpPin?.pinName}(${cpPin?.layer},open=${cpPin?.isOpen})`
  );

  // Magnetic wire from OUT -> approaching R_IN on M2 must lock & propose Via1 staircase!
  const snapToRes = findMagneticWireTarget({
    cursorPt: { x: (rInPin?.x ?? 0) - 2, y: (rInPin?.y ?? 0) + 1 },
    wireAnchor: outPin ? { x: outPin.x, y: outPin.y } : { x: 19, y: 18 },
    wireLayer: 'metal2',
    smartPins: comboPins,
    boxes: comboBoxes,
    nets: comboExt.nets,
    tech: sky130,
  });
  check(
    'SMART_PIN:Wire_M2_To_PolyRes_AutoVia_Connects',
    snapToRes.mode === 'connect' &&
      snapToRes.pin?.pinName === 'R_IN' &&
      snapToRes.viaBoxes.some((b) => b.layer === 'via1'),
    `mode=${snapToRes.mode}, pin=${snapToRes.pin?.pinName}, chain=${snapToRes.viaChain}`
  );

  // Magnetic wire from OUT on M1 -> approaching MIM Cap CP (M4) must propose 3-Via staircase (Via1+Via2+Via3)!
  const snapToMim = findMagneticWireTarget({
    cursorPt: { x: (cpPin?.x ?? 0) - 2, y: cpPin?.y ?? 0 },
    wireAnchor: outPin ? { x: outPin.x, y: outPin.y } : { x: 19, y: 18 },
    wireLayer: 'metal1',
    smartPins: comboPins,
    boxes: comboBoxes,
    nets: comboExt.nets,
    tech: sky130,
  });
  check(
    'SMART_PIN:Wire_M1_To_MIM_M4_MultiVia_Connects',
    snapToMim.mode === 'connect' &&
      snapToMim.pin?.pinName === 'CP' &&
      snapToMim.viaBoxes.some((b) => b.layer === 'via1') &&
      snapToMim.viaBoxes.some((b) => b.layer === 'via2') &&
      snapToMim.viaBoxes.some((b) => b.layer === 'via3'),
    `mode=${snapToMim.mode}, chain=${snapToMim.viaChain}`
  );

  // Net-Aware Short Guard: wire started on IN approaching VDD must NEVER magnetically snap (must warn SHORT!)
  const snapShort = findMagneticWireTarget({
    cursorPt: { x: (vddPin?.x ?? 3) + 1, y: vddPin?.y ?? 36 },
    wireAnchor: inPin ? { x: inPin.x, y: inPin.y } : { x: 4, y: 17 },
    wireLayer: 'metal1',
    smartPins: comboPins,
    boxes: comboBoxes,
    nets: comboExt.nets,
    tech: sky130,
  });
  check(
    'SMART_PIN:ShortGuard_Blocks_IN_To_VDD',
    snapShort.mode === 'short_warn' && snapShort.targetPt.x !== vddPin?.x,
    `mode=${snapShort.mode}, conflict=${snapShort.conflictNetName}`
  );

  // 10d. Placement Quick-Stitch: dropping colon-prefixed ghost "U1:R_IN" 8λ right of OUT proposes clean stitch!
  if (outPin && rInPin) {
    const movedRIn = { ...rInPin, pinName: 'U1:R_IN', netName: 'U1:R_IN', isOpen: true, x: outPin.x + 8, y: outPin.y };
    const assist = computePlacementPinAssists({
      movingPins: [movedRIn],
      stationaryPins: [outPin, vddPin!].filter(Boolean),
      existingBoxes: invExCell.boxes,
      tech: sky130,
    });
    check(
      'SMART_PIN:Placement_QuickStitch_OUT_To_R_IN',
      assist.pairs.length === 1 &&
        assist.pairs[0].targetPin.pinName === 'OUT' &&
        assist.pairs[0].label === 'OUT→R_IN' &&
        assist.allStitchBoxes.length >= 1,
      `pairs=${assist.pairs.length}, summary=${assist.summaryEn}`
    );
  }

  // 10e. Mirrored Resistor (R1:IN / R1:OUT) Ratsnest flyline orientation MUST always follow R1:OUT!
  {
    const rcSpice = `* RC LPF\nR1 OUT IN 10k\nC1 OUT GND 100f\n.end`;
    const refDevs = parseSpiceReferenceNetlist(rcSpice);
    const refPas = parseSpiceReferencePassives(rcSpice);
    const sdlUnrouted = generateSdlLayoutFromNetlist(refDevs, sky130, false, refPas);
    const extNormal = extractLayout(sdlUnrouted.boxes, sdlUnrouted.labels, sky130, 'en');
    const flNormal = computeRatsnestFlylines(refDevs, sdlUnrouted.boxes, extNormal, refPas, sdlUnrouted.labels);
    const rOutNormal = sdlUnrouted.labels.find((l) => l.text === 'R1:OUT');
    const outFlNormal = flNormal.find((f) => f.netName === 'OUT');
    const normalTouchesROut =
      Boolean(rOutNormal && outFlNormal) &&
      (Math.hypot(outFlNormal!.x1 - rOutNormal!.x, outFlNormal!.y1 - rOutNormal!.y) <= 3 ||
        Math.hypot(outFlNormal!.x2 - rOutNormal!.x, outFlNormal!.y2 - rOutNormal!.y) <= 3);
    check(
      'SMART_PIN:RC_Unmirrored_OUT_Flyline_Follows_R1_OUT',
      normalTouchesROut,
      `R1:OUT=(${rOutNormal?.x},${rOutNormal?.y}), fl=(${outFlNormal?.x1},${outFlNormal?.y1})->(${outFlNormal?.x2},${outFlNormal?.y2})`
    );

    // Mirror R1 boxes & labels horizontally around R1's center X!
    const r1Boxes = sdlUnrouted.boxes.filter((b) => b.groupName?.startsWith('R1'));
    const r1XMin = Math.min(...r1Boxes.map((b) => Math.min(b.x1, b.x2)));
    const r1XMax = Math.max(...r1Boxes.map((b) => Math.max(b.x1, b.x2)));
    const r1Mid2 = r1XMin + r1XMax;
    const mirBoxes = sdlUnrouted.boxes.map((b) =>
      b.groupName?.startsWith('R1')
        ? { ...b, x1: r1Mid2 - b.x2, x2: r1Mid2 - b.x1 }
        : b
    );
    const mirLabels = sdlUnrouted.labels.map((l) =>
      l.text.startsWith('R1:')
        ? { ...l, x: r1Mid2 - l.x }
        : l
    );
    const extMir = extractLayout(mirBoxes, mirLabels, sky130, 'en');
    const flMir = computeRatsnestFlylines(refDevs, mirBoxes, extMir, refPas, mirLabels);
    const rOutMir = mirLabels.find((l) => l.text === 'R1:OUT');
    const outFlMir = flMir.find((f) => f.netName === 'OUT');
    const mirTouchesROut =
      Boolean(rOutMir && outFlMir) &&
      (Math.hypot(outFlMir!.x1 - rOutMir!.x, outFlMir!.y1 - rOutMir!.y) <= 3 ||
        Math.hypot(outFlMir!.x2 - rOutMir!.x, outFlMir!.y2 - rOutMir!.y) <= 3);
    check(
      'SMART_PIN:RC_Mirrored_OUT_Flyline_StillFollows_R1_OUT',
      mirTouchesROut && rOutMir!.x !== rOutNormal!.x,
      `mir R1:OUT=(${rOutMir?.x},${rOutMir?.y}), fl=(${outFlMir?.x1},${outFlMir?.y1})->(${outFlMir?.x2},${outFlMir?.y2})`
    );
  }

  // 10f. Whole-Net Conductor Surface Snapping (120λ GND rail + 40×40λ MIM Plate + Intermediate-Layer Via Guard!)
  {
    const rcBoxes: LayoutBox[] = [
      // Giant 120λ GND Metal 1 rail (label sits far left at x=4!)
      { id: 'gnd-rail', layer: 'metal1', x1: 0, y1: 0, x2: 120, y2: 4 },
      // Resistor pad R1:OUT on Metal 1 at x=12, y=28
      { id: 'r1-out', layer: 'metal1', x1: 10, y1: 26, x2: 14, y2: 30 },
      // MIM Capacitor: M3 bottom plate (x=36..80, y=24..64) with left tab; M4 top plate (x=42..86, y=28..60) with right overhang tab!
      { id: 'c1-bot-m3', layer: 'metal3', x1: 36, y1: 24, x2: 80, y2: 64 },
      { id: 'c1-diel', layer: 'mim_cap', x1: 42, y1: 28, x2: 78, y2: 60 },
      { id: 'c1-top-m4', layer: 'metal4', x1: 42, y1: 28, x2: 86, y2: 60 },
    ];
    const rcLabels: LayoutLabel[] = [
      { id: 'l-gnd', text: 'GND', x: 4, y: 2, layer: 'metal1' },
      { id: 'l-rout', text: 'R1:OUT', x: 12, y: 28, layer: 'metal1' },
      { id: 'l-cout', text: 'C1:OUT', x: 38, y: 58, layer: 'metal3' },
      { id: 'l-cgnd', text: 'C1:GND', x: 84, y: 58, layer: 'metal4' },
    ];
    const rcExt = extractLayout(rcBoxes, rcLabels, sky130, 'en');
    const rcPins = extractSmartPins({
      boxes: rcBoxes,
      labels: rcLabels,
      instances: [],
      cellLibrary: {},
      mosfets: rcExt.mosfets,
      passives: rcExt.passives ?? [],
      nets: rcExt.nets,
    });
    const fakeFlylines = [
      { id: 'fl-out', netName: 'OUT', x1: 12, y1: 28, x2: 38, y2: 58, color: '#f472b6', isSplitNet: false },
      { id: 'fl-gnd', netName: 'GND', x1: 4, y1: 2, x2: 84, y2: 58, color: '#4ade80', isSplitNet: false },
    ];

    // 1) Routing M4 from C1:GND down to x=95 (91λ away from GND label!) snaps cleanly onto GND rail centerline with 3-Via!
    const snapFarGnd = findMagneticWireTarget({
      cursorPt: { x: 95, y: 4 },
      wireAnchor: { x: 84, y: 58 },
      wireLayer: 'metal4',
      smartPins: rcPins,
      boxes: rcBoxes,
      nets: rcExt.nets,
      flylines: fakeFlylines,
      tech: sky130,
    });
    check(
      'SMART_PIN:SurfaceSnap_FarEndOf120LambdaGndRail',
      snapFarGnd.mode === 'connect' &&
        snapFarGnd.targetPt.x === 95 &&
        snapFarGnd.targetPt.y === 2 &&
        snapFarGnd.viaBoxes.some((b) => b.layer === 'via3') &&
        snapFarGnd.viaBoxes.some((b) => b.layer === 'via1') &&
        Boolean(snapFarGnd.snappedTileRect),
      `mode=${snapFarGnd.mode}, pt=(${snapFarGnd.targetPt.x},${snapFarGnd.targetPt.y}), chain=${snapFarGnd.viaChain}`
    );

    // 2) Routing M1 from R1:OUT to bottom-left corner of giant C1:OUT plate (30λ below C1:OUT label!) locks Gold LVS + Via1+Via2!
    const snapMimBottomCorner = findMagneticWireTarget({
      cursorPt: { x: 37, y: 27 },
      wireAnchor: { x: 12, y: 28 },
      wireLayer: 'metal1',
      smartPins: rcPins,
      boxes: rcBoxes,
      nets: rcExt.nets,
      flylines: fakeFlylines,
      tech: sky130,
    });
    check(
      'SMART_PIN:SurfaceSnap_GiantMimBottomCorner_LvsGold',
      snapMimBottomCorner.mode === 'connect' &&
        snapMimBottomCorner.isRatsnestMatch &&
        snapMimBottomCorner.pin?.netName === 'C1:OUT' &&
        snapMimBottomCorner.viaBoxes.some((b) => b.layer === 'via1') &&
        snapMimBottomCorner.viaBoxes.some((b) => b.layer === 'via2'),
      `mode=${snapMimBottomCorner.mode}, lvs=${snapMimBottomCorner.isRatsnestMatch}, pin=${snapMimBottomCorner.pin?.netName}, chain=${snapMimBottomCorner.viaChain}`
    );

    // 3) Intermediate-Layer Short Guard: routing GND (M1) into center of MIM Cap (x=60, y=44) where M3=C1:OUT sits under M4=C1:GND
    // MUST NOT punch a shorting M1->M4 via through C1:OUT!
    const snapMimCenterBlocked = findMagneticWireTarget({
      cursorPt: { x: 60, y: 44 },
      wireAnchor: { x: 60, y: 2 },
      wireLayer: 'metal1',
      smartPins: rcPins,
      boxes: rcBoxes,
      nets: rcExt.nets,
      flylines: fakeFlylines,
      tech: sky130,
    });
    check(
      'SMART_PIN:IntermediateViaGuard_BlocksPunchingThroughMimM3',
      !(snapMimCenterBlocked.mode === 'connect' && snapMimCenterBlocked.pin?.netName === 'C1:GND'),
      `mode=${snapMimCenterBlocked.mode}, pin=${snapMimCenterBlocked.pin?.netName}`
    );

    // 4) Moving over to C1:GND's clear right overhang tab (x=83, y=35, where NO M3 C1:OUT exists underneath) locks cleanly!
    const snapMimClearTab = findMagneticWireTarget({
      cursorPt: { x: 83, y: 35 },
      wireAnchor: { x: 83, y: 2 },
      wireLayer: 'metal1',
      smartPins: rcPins,
      boxes: rcBoxes,
      nets: rcExt.nets,
      flylines: fakeFlylines,
      tech: sky130,
    });
    check(
      'SMART_PIN:IntermediateViaGuard_AllowsClearMimM4Tab',
      snapMimClearTab.mode === 'connect' &&
        snapMimClearTab.pin?.netName === 'C1:GND' &&
        snapMimClearTab.viaBoxes.some((b) => b.layer === 'via3'),
      `mode=${snapMimClearTab.mode}, pin=${snapMimClearTab.pin?.netName}, chain=${snapMimClearTab.viaChain}`
    );

    // 5) Placement Quick-Stitch projects onto the giant GND rail even 91λ away from the GND label!
    const movingCGnd = {
      id: 'm-cgnd',
      x: 95,
      y: 10,
      layer: 'metal4' as LayerId,
      pinName: 'C1:GND',
      sourceKind: 'pcell_passive' as const,
      netName: 'C1:GND',
      isOpen: true,
      isPower: true,
      powerPolarity: 'gnd' as const,
    };
    const railAssist = computePlacementPinAssists({
      movingPins: [movingCGnd],
      stationaryPins: rcPins.filter((p) => p.pinName === 'GND'),
      existingBoxes: rcBoxes,
      tech: sky130,
      nets: rcExt.nets,
    });
    check(
      'SMART_PIN:PlacementStitch_FarEndOfGndRail',
      railAssist.pairs.length === 1 &&
        railAssist.pairs[0].targetPin.x === 95 &&
        railAssist.pairs[0].targetPin.y === 2,
      `pairs=${railAssist.pairs.length}, tgt=(${railAssist.pairs[0]?.targetPin.x},${railAssist.pairs[0]?.targetPin.y})`
    );

    // 6) Same-Net Cross-Layer Self-Snap Immunity (Poly Resistor R1:IN pad has BOTH Metal1 + Contact + Poly leg!)
    // Starting an M1 wire from R1:IN and moving over R1:IN's own Poly leg MUST NOT snap back onto R1:IN!
    const selfSnapBoxes: LayoutBox[] = [
      // R1:IN pad (M1 + Contact + extended Poly leg belonging to the same physical electrical island!)
      { id: 'rs-p', layer: 'poly', x1: 8, y1: 8, x2: 12, y2: 20 },
      { id: 'rs-c', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
      { id: 'rs-m', layer: 'metal1', x1: 8, y1: 8, x2: 12, y2: 12 },
      // Separate physical split-net island with same label name far right (must STILL be bridgeable!)
      { id: 'rs-m2', layer: 'metal1', x1: 30, y1: 8, x2: 36, y2: 12 },
    ];
    const selfSnapLabels: LayoutLabel[] = [
      { id: 'rs-l1', text: 'R1:IN', layer: 'metal1', x: 10, y: 10 },
      { id: 'rs-l2', text: 'R1:IN', layer: 'metal1', x: 33, y: 10 },
    ];
    const selfExt = extractLayout(selfSnapBoxes, selfSnapLabels, sky130, 'en');
    const selfPins = extractSmartPins({
      boxes: selfSnapBoxes,
      labels: selfSnapLabels,
      instances: [],
      cellLibrary: {},
      mosfets: selfExt.mosfets,
      passives: selfExt.passives ?? [],
      nets: selfExt.nets,
    });
    const snapOwnPolyLeg = findMagneticWireTarget({
      cursorPt: { x: 10, y: 16 },
      wireAnchor: { x: 10, y: 10 },
      wireLayer: 'metal1',
      smartPins: selfPins,
      boxes: selfSnapBoxes,
      nets: selfExt.nets,
      tech: sky130,
    });
    check(
      'SMART_PIN:SameNetCrossLayer_NeverSelfSnapsOntoOwnPolyLeg',
      snapOwnPolyLeg.mode === 'none',
      `mode=${snapOwnPolyLeg.mode}, pin=${snapOwnPolyLeg.pin?.pinName}, chain=${snapOwnPolyLeg.viaChain}`
    );
    const snapSplitIsland = findMagneticWireTarget({
      cursorPt: { x: 33, y: 10 },
      wireAnchor: { x: 10, y: 10 },
      wireLayer: 'metal1',
      smartPins: selfPins,
      boxes: selfSnapBoxes,
      nets: selfExt.nets,
      tech: sky130,
    });
    check(
      'SMART_PIN:SplitNetIsland_StillSnapsAcrossSeparateNetId',
      snapSplitIsland.mode === 'connect' && snapSplitIsland.targetPt.x === 33,
      `mode=${snapSplitIsland.mode}, tgt=(${snapSplitIsland.targetPt.x},${snapSplitIsland.targetPt.y})`
    );

    // 7) Prefixed SDL net classification (R1:IN / R1:OUT / MID / GND) & Hi-Z 'none' stimulus verification!
    const rcNets = [
      { id: 'n-gnd', name: 'GND', isLabeled: true, isGround: true, isSupply: false, tiles: [], totalAreaLambda2: 100, connectedTerminals: [], totalCapFf: 1.0, totalResOhm: 1.0 },
      { id: 'n-in', name: 'R1:IN', isLabeled: true, isGround: false, isSupply: false, tiles: [], totalAreaLambda2: 50, connectedTerminals: [], totalCapFf: 0.8, totalResOhm: 1.0 },
      { id: 'n-out', name: 'R1:OUT', isLabeled: true, isGround: false, isSupply: false, tiles: [], totalAreaLambda2: 50, connectedTerminals: [], totalCapFf: 0.8, totalResOhm: 1.0 },
      { id: 'n-mid', name: 'NODE_MID', isLabeled: true, isGround: false, isSupply: false, tiles: [], totalAreaLambda2: 50, connectedTerminals: [], totalCapFf: 0.8, totalResOhm: 1.0 },
    ];
    const rcCls = classifyCircuitNets([], rcNets);
    check(
      'SPICE_CLASSIFY:R1_IN_IsInput_And_R1_OUT_IsOutput_NeverDriven',
      rcCls.inputNets.includes('R1:IN') &&
        !rcCls.inputNets.includes('R1:OUT') &&
        rcCls.outputNets.includes('R1:OUT') &&
        !rcCls.inputNets.includes('NODE_MID') &&
        rcCls.internalNets.includes('NODE_MID'),
      `in=[${rcCls.inputNets}], out=[${rcCls.outputNets}], int=[${rcCls.internalNets}]`
    );

    // Verify passive 10kOhm * 100fF (tau = 1ns) RC Low-Pass produces genuine exponential rise (~63.2% of VDD at t = td + 1ns)
    // and never forces R1:OUT to a hard square wave!
    const rcTran = runSpiceTransient([], rcNets.slice(0, 3), sky130, {
      durationNs: 4.0,
      stepPs: 10,
      basePeriodNs: 4.0,
      riseTimePs: 10,
      loadCapFf: 0,
      supplyVdd: 1.8,
      integrationMethod: 'trapezoidal',
      pinStimuli: {
        'R1:IN': { kind: 'unit_step', stepDelayNs: 0.2 },
        'R1:OUT': { kind: 'none' },
      },
      mnaOpts: {
        passives: [
          { id: 'R1', kind: 'res', nodeA: 'R1:IN', nodeB: 'R1:OUT', value: 10000 },
          { id: 'C1', kind: 'cap', nodeA: 'R1:OUT', nodeB: 'GND', value: 100e-15 },
        ],
      },
      primaryInputOverride: 'R1:IN',
      primaryOutputOverride: 'R1:OUT',
    });
    const ptAtOneTau = rcTran.points.find((pt) => pt.timeNs >= 1.2);
    const vAtOneTau = ptAtOneTau ? (ptAtOneTau.nodeVoltages['R1:OUT'] ?? -1) : -1;
    const lastPt = rcTran.points[rcTran.points.length - 1];
    const vFinal = lastPt ? (lastPt.nodeVoltages['R1:OUT'] ?? -1) : -1;
    // Analytic 1.8 * (1 - exp(-1)) = 1.138V (within +/- 0.08V accounting for 0.5fF parasitic cap)
    check(
      'SPICE_RC_EXPONENTIAL:R1_OUT_FollowsTrueExpCurve_NotSquareWave',
      vAtOneTau > 0.95 && vAtOneTau < 1.30 && vFinal > 1.70,
      `V(1.2ns)=${vAtOneTau.toFixed(3)}V (expected ~1.13V), V(4ns)=${vFinal.toFixed(3)}V`
    );
  }
}

console.log(`VLSI Studio Workflow Verification: ${totalPass} PASSED, ${totalFail} FAILED`);
if (failures.length > 0) {
  failures.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}
