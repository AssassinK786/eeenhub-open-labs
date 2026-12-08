import assert from 'node:assert/strict';
import { TECH_PRESETS } from '../src/data/defaultTech';
import { extractLayout } from '../src/engine/extractor';
import {
  computeInstanceBounds,
  flattenHierarchy,
  subcircuitToCellDefinition,
} from '../src/engine/hierarchyEngine';
import {
  countPCellMasterRefs,
  generatePCell,
  regenerateGroupedPCell,
  regeneratePCellInstance,
} from '../src/engine/pcellGenerator';
import { foldParallelLayoutMosfets, generateSdlLayoutFromNetlist } from '../src/engine/lvsEngine';
import { AnyPCellParams, CellDefinition, CellInstance } from '../src/types/vlsi';

const tech = TECH_PRESETS[0]; // SkyWater 130nm

// 1. All 8 PCell kinds attach accurate pcellParams on result.cell
const sampleParams: AnyPCellParams[] = [
  {
    kind: 'mosfet',
    mosType: 'nmos',
    wPerFingerLambda: 10,
    lLambda: 2,
    fingers: 4,
    dummyGates: true,
    routeSdMetal: true,
    guardRing: false,
  },
  {
    kind: 'mosfet',
    mosType: 'pmos',
    wPerFingerLambda: 12,
    lLambda: 2,
    fingers: 6,
    dummyGates: true,
    routeSdMetal: true,
    guardRing: true,
  },
  {
    kind: 'current_mirror',
    mosType: 'nmos',
    wPerFingerLambda: 10,
    lLambda: 2,
    refFingers: 1,
    outFingers: 4,
    diodeConnected: true,
    dummyGates: true,
    guardRing: true,
  },
  {
    kind: 'diff_pair',
    mosType: 'pmos',
    wPerFingerLambda: 8,
    lLambda: 2,
    pattern: 'abba',
    dummyGates: true,
    guardRing: false,
  },
  {
    kind: 'current_mirror',
    mosType: 'nmos',
    wPerFingerLambda: 10,
    lLambda: 2,
    refFingers: 1,
    outFingers: 4,
    diodeConnected: true,
    dummyGates: true,
    guardRing: false,
  },
  {
    kind: 'guard_ring',
    tapType: 'ptap',
    innerWidthLambda: 24,
    innerHeightLambda: 20,
    ringWidthLambda: 4,
  },
  {
    kind: 'substrate_tap',
    tapType: 'ntap',
    cols: 2,
    rows: 2,
  },
  {
    kind: 'mom_cap',
    fingers: 8,
    fingerLengthLambda: 20,
    metalLevels: 2,
  },
  {
    kind: 'mim_cap',
    widthLambda: 16,
    lengthLambda: 16,
    areaCapFfPerUm2: 2.0,
    perimCapFfPerUm: 0.12,
  },
  {
    kind: 'poly_res',
    strips: 4,
    stripLengthLambda: 20,
    stripWidthLambda: 2,
    dummyStrips: true,
  },
];

for (const p of sampleParams) {
  const res = generatePCell(p, tech);
  assert.ok(res.cell.pcellParams, `Expected pcellParams on ${p.kind}`);
  assert.equal(res.cell.pcellParams?.kind, p.kind);
  const ext = extractLayout(res.cell.boxes, res.cell.labels, tech, 'en');
  assert.equal(
    ext.drcViolations.length,
    0,
    `Expected 0 DRC for fresh ${p.kind} PCell, got ${ext.drcViolations.map((v) => v.message).join('; ')}`
  );
}

// 2. subcircuitToCellDefinition preserves pcellParams & differentiates differing options with same name prefix
const mosNoGuard = generatePCell(sampleParams[0], tech);
const mosWithGuard = generatePCell(
  { ...sampleParams[0], guardRing: true } as AnyPCellParams,
  tech
);
const lib0: Record<string, CellDefinition> = {};
const def1 = subcircuitToCellDefinition(mosNoGuard.cell, lib0);
assert.ok(def1.cellDef.pcellParams, 'CellDefinition must preserve pcellParams');
lib0[def1.cellDef.id] = def1.cellDef;
const def2 = subcircuitToCellDefinition(mosWithGuard.cell, lib0);
assert.notEqual(
  def2.cellDef.id,
  def1.cellDef.id,
  'PCell with guardRing=true must not silently reuse guardRing=false master!'
);
assert.equal(
  def2.cellDef.pcellParams?.kind === 'mosfet' && def2.cellDef.pcellParams.guardRing,
  true
);

// 3. regeneratePCellInstance: fingers 4 -> 6 + Guard Ring ON + Rotated 90° center preservation + 0 DRC!
const instA: CellInstance = {
  id: 'inst-a',
  cellId: def1.cellDef.id,
  name: 'I_NMOS_0',
  x: 40,
  y: 30,
  rot90: 1,
  flipX: true,
  labelMode: 'prefix',
};
const instB: CellInstance = {
  id: 'inst-b',
  cellId: def1.cellDef.id,
  name: 'I_NMOS_1',
  x: 120,
  y: 30,
  rot90: 0,
  labelMode: 'prefix',
};
const initialInsts = [instA, instB];
assert.equal(countPCellMasterRefs(def1.cellDef.id, initialInsts, lib0), 2);

const oldBoundsA = computeInstanceBounds(instA, lib0)!;
const oldCxA = (oldBoundsA.x1 + oldBoundsA.x2) / 2;
const oldCyA = (oldBoundsA.y1 + oldBoundsA.y2) / 2;

// 3a. Scope = 'this' forks unique master, preserves rotated center, leaves instB untouched!
const regenThis = regeneratePCellInstance(
  'inst-a',
  {
    kind: 'mosfet',
    mosType: 'nmos',
    wPerFingerLambda: 14,
    lLambda: 2,
    fingers: 6,
    dummyGates: true,
    routeSdMetal: true,
    guardRing: true,
  },
  'this',
  initialInsts,
  lib0,
  tech
);
assert.ok(regenThis, 'regeneratePCellInstance(this) must succeed');
const nextA = regenThis.nextInstances.find((i) => i.id === 'inst-a')!;
const nextB = regenThis.nextInstances.find((i) => i.id === 'inst-b')!;
assert.notEqual(nextA.cellId, def1.cellDef.id, 'scope=this must fork a unique master cell');
assert.equal(nextB.cellId, def1.cellDef.id, 'inst-b must keep original 4-finger master');

const newBoundsA = computeInstanceBounds(nextA, regenThis.nextLibrary)!;
const newCxA = (newBoundsA.x1 + newBoundsA.x2) / 2;
const newCyA = (newBoundsA.y1 + newBoundsA.y2) / 2;
assert.ok(
  Math.abs(newCxA - oldCxA) <= 1 && Math.abs(newCyA - oldCyA) <= 1,
  `Rotated center must stay anchored within 1λ: old=(${oldCxA},${oldCyA}), new=(${newCxA},${newCyA})`
);

const flatA = flattenHierarchy([], [], [nextA], regenThis.nextLibrary);
const extA = extractLayout(flatA.boxes, flatA.labels, tech, 'en');
assert.equal(extA.drcViolations.length, 0, 'Regenerated 6-finger guarded rotated MOSFET must be 0 DRC');
assert.equal(extA.mosfets.length, 8, 'Expected 6 active + 2 off-state dummy poly fingers');
const foldedA = foldParallelLayoutMosfets(extA.mosfets);
assert.equal(foldedA.length, 1, 'LVS folder should collapse 6 active fingers into 1 device (filtering 2 dummies)');
assert.equal(foldedA[0].fingers, 6, 'Expected 6 active NMOS fingers after dummy filtering');

// 3b. Scope = 'all' updates shared master for BOTH instances simultaneously!
const regenAll = regeneratePCellInstance(
  'inst-a',
  {
    kind: 'mosfet',
    mosType: 'pmos',
    wPerFingerLambda: 12,
    lLambda: 2,
    fingers: 8,
    dummyGates: false,
    routeSdMetal: true,
    guardRing: false,
  },
  'all',
  initialInsts,
  lib0,
  tech
);
assert.ok(regenAll, 'regeneratePCellInstance(all) must succeed');
const allA = regenAll.nextInstances.find((i) => i.id === 'inst-a')!;
const allB = regenAll.nextInstances.find((i) => i.id === 'inst-b')!;
assert.equal(allA.cellId, def1.cellDef.id, 'scope=all keeps shared master cellId');
assert.equal(allB.cellId, def1.cellDef.id, 'inst-b shares updated master cellId');
const sharedMaster = regenAll.nextLibrary[def1.cellDef.id];
assert.equal(sharedMaster.pcellParams?.kind === 'mosfet' && sharedMaster.pcellParams.fingers, 8);
assert.equal(sharedMaster.pcellParams?.kind === 'mosfet' && sharedMaster.pcellParams.mosType, 'pmos');

// 4. regenerateGroupedPCell on SDL-generated MOSFET & Poly Resistor!
const sdl = generateSdlLayoutFromNetlist(
  [
    {
      id: 'M1',
      type: 'nmos',
      drainNet: 'OUT',
      gateNet: 'IN',
      sourceNet: 'GND',
      bulkNet: 'GND',
      wLambda: 10,
      lLambda: 2,
    },
  ],
  tech,
  false,
  [
    {
      id: 'R1',
      kind: 'res',
      nodeA: 'VDD',
      nodeB: 'OUT',
      value: '5k',
    },
  ]
);
const mosBox = sdl.boxes.find((b) => b.pcellParams?.kind === 'mosfet');
const resBox = sdl.boxes.find((b) => b.pcellParams?.kind === 'poly_res');
assert.ok(mosBox?.groupId && mosBox.pcellParams, 'SDL MOSFET boxes must carry pcellParams');
assert.ok(resBox?.groupId && resBox.pcellParams, 'SDL Poly Resistor boxes must carry pcellParams');

const regenSdlMos = regenerateGroupedPCell(
  mosBox.groupId,
  {
    ...mosBox.pcellParams,
    fingers: 4,
    wPerFingerLambda: 12,
    dummyGates: true,
    routeSdMetal: true,
  },
  sdl.boxes,
  sdl.labels,
  tech
);
assert.ok(regenSdlMos, 'regenerateGroupedPCell on SDL MOSFET must succeed');
const updatedSdlBoxes = regenSdlMos.nextBoxes.filter((b) => b.groupId === mosBox.groupId);
assert.equal(
  updatedSdlBoxes[0].pcellParams?.kind === 'mosfet' && updatedSdlBoxes[0].pcellParams.fingers,
  4
);
const extSdlMos = extractLayout(
  updatedSdlBoxes,
  regenSdlMos.nextLabels.filter((l) => l.groupId === mosBox.groupId),
  tech,
  'en'
);
assert.equal(extSdlMos.drcViolations.length, 0, 'Regenerated SDL MOSFET must have 0 DRC');
const foldedSdl = foldParallelLayoutMosfets(extSdlMos.mosfets);
assert.equal(foldedSdl.length, 1, 'Expected 1 folded SDL MOSFET after dummy filtering');
assert.equal(foldedSdl[0].fingers, 4, 'Regenerated SDL MOSFET must extract 4 active fingers');

console.log(
  '✅ Live Post-Placement PCell Editing Suite PASSED! (8/8 PCell kinds 0-DRC, unique-fork vs shared-all scope, rotated center anchor, and SDL grouped regeneration verified)'
);
