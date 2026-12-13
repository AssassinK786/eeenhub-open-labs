/**
 * ============================================================================
 * VLSI Studio — Pro-Grade Hierarchical Schematic & Block-Diagram Verification Suite
 * ============================================================================
 *
 * Exhaustive, tapeout-grade automated audit covering ALL 10 hierarchical pillars:
 *   Suite  1: Default 6-Master Subcell Library & Built-In Hierarchical Templates
 *             (20px grid pin invariant across all 8 D4 orientations, 0 ERC, .subckt/X + Flat, SDL 0 DRC & LVS PASS)
 *   Suite  2: Unlimited-Depth 3-Level Nesting (CHIP -> STAGE -> INV)
 *             (Post-order .subckt emission, strict internal net scoping without sibling shorts, SDL -> LVS PASS)
 *   Suite  3: Single-Source Master Editing Propagation (Sizing W/L + Live Pin Addition Sync Across All Instances)
 *   Suite  4: Make Unique Copy (`forkSubcellInstanceMaster`) Complete Isolation Verification
 *   Suite  5: Cycle Detection (Self, 2-Cycle, 3-Cycle Blocked; Diamond DAG Allowed) + Corrupted Cycle ERC Guard
 *   Suite  6: In-Place Flatten (`flattenSubcellInstanceInPlace`) & Selection Extraction (`extractSelectionIntoSubcell`)
 *             100% LVS Equivalence Against Physical Layout
 *   Suite  7: Block Canvas Operations (Drag Rubber-Band Wire Stretch, Segment Slide, Auto-Tidy) Netlist Invariance
 *   Suite  8: Layout SREF Hierarchy -> `buildHierarchicalSchematicFromLayoutSrefs` -> Enterable Blocks & LVS PASS
 *   Suite  9: Real ngspice-46 BSIM4 Physics Parity (Hierarchical Block Chains & Buffered OTA vs Flat Reference + Master W Shift)
 *   Suite 10: 50-Seed Stochastic Multi-Level Hierarchical Block Fuzzer (SDL, Auto-Tidy & Flatten LVS Equivalence)
 */

import createNgspiceModule from '@o.z/ngspice-wasm';
import { TECH_PRESETS } from '../src/data/defaultTech';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { extractLayout } from '../src/engine/extractor';
import {
  createHierarchicalCellFromSelection,
  flattenHierarchy,
  flattenSingleInstance,
  makeInstanceUnique,
  subcircuitToCellDefinition,
} from '../src/engine/hierarchyEngine';
import {
  computeRatsnestFlylines,
  generateSdlLayoutFromNetlist,
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  runLvsVerification,
} from '../src/engine/lvsEngine';
import { generateDiffPairPCell, generateMimCapPCell, generatePolyResPCell } from '../src/engine/pcellGenerator';
import {
  autoTidySchematic,
  buildHierarchicalBlockSchematic,
  computeSubcellSymbolGeometry,
  diffLayoutAgainstSchematic,
  getWorldPins,
  SchematicComp,
  SchematicSubcellLibrary,
  SchematicWire,
  SymbolStyle,
} from '../src/engine/schematicAutoLayout';
import {
  analyzeHierarchicalSchematic,
  buildHierarchicalSchematicFromLayoutSrefs,
  countSubcellFlatDevices,
  countSubcellUsage,
  createSubcellFromSheet,
  detectLayoutSchematicHierarchyMismatch,
  detectSubcellCycle,
  extractSelectionIntoSubcell,
  extractSheetConnectivity,
  flattenSubcellInstanceInPlace,
  forkSubcellInstanceMaster,
  inferSubcellPinsFromSchematic,
  makeSubcellInstanceComp,
  previewSelectionSubcellPins,
  reattachParentSheetAfterMasterSync,
  updateMasterSubcellAndSync,
} from '../src/engine/schematicHierarchy';
import {
  generateHierarchicalSdlLayoutFromSpice,
  hasHierarchicalSubcircuits,
  parseHierarchicalSpiceNetlist,
  syncHierarchicalSchematicToLayoutEco,
} from '../src/engine/hierarchicalSdlEngine';
import {
  analyzeSchematic,
  buildDefaultSubcellLibrary,
  HIERARCHICAL_SCHEMATIC_TEMPLATES,
  normalizeSchematicWires,
  SCHEMATIC_TEMPLATES,
  slideSchematicWireSegment,
  stretchSchematicWiresForDrag,
} from '../src/components/SchematicEditorModal';
import { executeNgspiceBatch, NgspiceFactory, runNgspiceDcOp, runNgspiceTransient } from '../src/engine/ngspiceCore';
import { generateSpiceNetlist } from '../src/engine/spiceExporter';
import { CellDefinition, CellInstance, LayoutBox, LayoutLabel, SpiceExportOptions } from '../src/types/vlsi';

const sky130 = TECH_PRESETS.find((t) => t.id === 'sky130') ?? TECH_PRESETS[0];
const factory = createNgspiceModule as unknown as NgspiceFactory;

let totalPass = 0;
let totalFail = 0;
const failures: string[] = [];

function check(label: string, cond: boolean, detail = ''): void {
  if (cond) {
    totalPass++;
  } else {
    totalFail++;
    const msg = `FAIL [${label}]${detail ? ` — ${detail}` : ''}`;
    failures.push(msg);
    console.error('  ✗ ' + msg);
  }
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function assertLvsAgainstSdl(
  tag: string,
  flatSpice: string,
  sdlBoxes: LayoutBox[],
  sdlLabels: LayoutLabel[]
): void {
  const ext = extractLayout(sdlBoxes, sdlLabels, sky130, 'en');
  const refM = parseSpiceReferenceNetlist(flatSpice, sky130);
  const refP = parseSpiceReferencePassives(flatSpice);
  const lvs = runLvsVerification(refM, ext, 'en', 12, refP, sdlBoxes, sdlLabels);
  check(
    `${tag}:LVS_PASS`,
    lvs.status === 'pass',
    lvs.status === 'pass'
      ? ''
      : lvs.issues
          .slice(0, 4)
          .map((i) => i.title)
          .join(' | ')
  );
  const fly = computeRatsnestFlylines(refM, sdlBoxes, ext, refP, sdlLabels);
  check(`${tag}:ZeroFlylines`, fly.length === 0, `flylines=${fly.length}`);
}

// ============================================================================
console.log('=== SUITE 1: DEFAULT SUBCELL LIBRARY & HIERARCHICAL TEMPLATES ===');
// ============================================================================
{
  const lib = buildDefaultSubcellLibrary();
  const defs = Object.values(lib);
  check('S1:DefaultLibCount', defs.length === 6, `got ${defs.length}`);

  for (const def of defs) {
    // Master sheet ERC clean
    const masterAn = analyzeHierarchicalSchematic(def.comps, def.wires, def.name, sky130, lib);
    check(
      `S1:${def.name}:MasterErcClean`,
      masterAn.ercWarnings.length === 0,
      masterAn.ercWarnings.map((w) => w.message).join('; ')
    );
    check(`S1:${def.name}:HasPins`, def.pins.length >= 3, `pins=${def.pins.length}`);

    // Test ALL 8 D4 orientations for exact 20px-grid pin alignment and zero pin collisions
    for (const rot90 of [0, 1, 2, 3] as const) {
      for (const flipX of [false, true]) {
        const inst = makeSubcellInstanceComp(def, 'U1', 400, 300, rot90, flipX);
        const wps = getWorldPins(inst, lib);
        check(
          `S1:${def.name}:r${rot90}f${flipX ? 1 : 0}:PinCount`,
          wps.length === def.pins.length,
          `${wps.length} vs ${def.pins.length}`
        );
        const seenCoords = new Set<string>();
        let allOnGrid = true;
        let allUnique = true;
        for (const wp of wps) {
          if (wp.x % 20 !== 0 || wp.y % 20 !== 0) allOnGrid = false;
          const k = `${wp.x},${wp.y}`;
          if (seenCoords.has(k)) allUnique = false;
          seenCoords.add(k);
        }
        check(`S1:${def.name}:r${rot90}f${flipX ? 1 : 0}:20pxGrid`, allOnGrid);
        check(`S1:${def.name}:r${rot90}f${flipX ? 1 : 0}:UniquePins`, allUnique);
      }
    }
  }

  // Verify both built-in hierarchical block-diagram templates
  for (const htpl of HIERARCHICAL_SCHEMATIC_TEMPLATES) {
    const built = htpl.build(lib);
    const an = analyzeSchematic(built.comps, built.wires, htpl.cellName, sky130, built.subcells);
    check(`S1:Tpl:${htpl.id}:HasHierarchy`, an.hasHierarchy && an.subcellCount >= 2);
    check(
      `S1:Tpl:${htpl.id}:ErcClean`,
      an.ercWarnings.length === 0,
      an.ercWarnings.map((w) => w.message).join('; ')
    );
    check(
      `S1:Tpl:${htpl.id}:SubcktEmitted`,
      an.spiceText.includes('.subckt ') && an.spiceText.includes('.ends ') && /\nXU/i.test(an.spiceText)
    );
    check(
      `S1:Tpl:${htpl.id}:FlatNoSubckt`,
      !an.flatSpiceText.includes('.subckt') && !/\nXU/i.test(an.flatSpiceText)
    );

    const expectedMos = htpl.id === 'ring_osc_blocks' ? 6 : 7;
    const expectedPas = htpl.id === 'ring_osc_blocks' ? 0 : 1;
    check(
      `S1:Tpl:${htpl.id}:FlatCounts`,
      an.mosCount === expectedMos && an.passiveCount === expectedPas,
      `got ${an.mosCount}M+${an.passiveCount}RC`
    );

    // Push flattened SPICE -> SDL Auto-Route -> 0 DRC & LVS PASS & 0 Flylines!
    const refM = parseSpiceReferenceNetlist(an.flatSpiceText, sky130);
    const refP = parseSpiceReferencePassives(an.flatSpiceText);
    const sdl = generateSdlLayoutFromNetlist(refM, sky130, true, refP);
    const sdlExt = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
    check(`S1:Tpl:${htpl.id}:SDL_ZeroDRC`, sdlExt.drcViolations.length === 0, `drc=${sdlExt.drcViolations.length}`);
    assertLvsAgainstSdl(`S1:Tpl:${htpl.id}:SDL`, an.flatSpiceText, sdl.boxes, sdl.labels);
  }
}

// ============================================================================
console.log('=== SUITE 2: 3-LEVEL DEEP NESTING (CHIP -> STAGE -> INV) ===');
// ============================================================================
{
  const lib = buildDefaultSubcellLibrary();
  const inv = lib['sub_cmos_inverter'];

  // Level 2 master: STAGE_BUF = 2 cascaded CMOS_INVERTER blocks (U_A -> MID -> U_B)
  const stageBuilt = buildHierarchicalBlockSchematic(
    [
      {
        id: 'st_ua',
        name: 'U_A',
        subcellId: inv.id,
        subcellName: inv.name,
        symbolStyle: inv.symbolStyle,
        accentColor: inv.accentColor,
        pins: inv.pins,
        pinNets: { IN: 'IN', OUT: 'MID', VDD: 'VDD', GND: 'GND' },
      },
      {
        id: 'st_ub',
        name: 'U_B',
        subcellId: inv.id,
        subcellName: inv.name,
        symbolStyle: inv.symbolStyle,
        accentColor: inv.accentColor,
        pins: inv.pins,
        pinNets: { IN: 'MID', OUT: 'OUT', VDD: 'VDD', GND: 'GND' },
      },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const stageDef = createSubcellFromSheet('STAGE_BUF', stageBuilt.comps, stageBuilt.wires, lib, {
    id: 'sub_stage_buf',
    symbolStyle: 'buf',
    accentColor: '#34d399',
  });
  const lib2: SchematicSubcellLibrary = { ...lib, [stageDef.id]: stageDef };

  // Level 3 top: CHIP_3LVL = 2 cascaded STAGE_BUF blocks (U_S1 -> N_BUS -> U_S2)
  const chipBuilt = buildHierarchicalBlockSchematic(
    [
      {
        id: 'ch_s1',
        name: 'U_S1',
        subcellId: stageDef.id,
        subcellName: stageDef.name,
        symbolStyle: stageDef.symbolStyle,
        accentColor: stageDef.accentColor,
        pins: stageDef.pins,
        pinNets: { IN: 'IN', OUT: 'N_BUS', VDD: 'VDD', GND: 'GND' },
      },
      {
        id: 'ch_s2',
        name: 'U_S2',
        subcellId: stageDef.id,
        subcellName: stageDef.name,
        symbolStyle: stageDef.symbolStyle,
        accentColor: stageDef.accentColor,
        pins: stageDef.pins,
        pinNets: { IN: 'N_BUS', OUT: 'OUT', VDD: 'VDD', GND: 'GND' },
      },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );

  const an3 = analyzeHierarchicalSchematic(chipBuilt.comps, chipBuilt.wires, 'CHIP_3LVL', sky130, lib2);
  check('S2:3Level:ErcClean', an3.ercWarnings.length === 0, an3.ercWarnings.map((w) => w.message).join('; '));
  check('S2:3Level:Flat8Mos', an3.mosCount === 8, `got ${an3.mosCount}`);

  // Verify strict POST-ORDER `.subckt` emission: SCH_INVERTER MUST appear BEFORE STAGE_BUF!
  const invIdx = an3.spiceText.indexOf(`.subckt ${inv.name}`);
  const stgIdx = an3.spiceText.indexOf('.subckt STAGE_BUF');
  check('S2:3Level:PostOrderSubckt', invIdx > 0 && stgIdx > invIdx, `invIdx=${invIdx}, stgIdx=${stgIdx}`);

  // Verify strict internal net scoping (U_S1:MID vs U_S2:MID never shorted together!)
  check('S2:3Level:ScopedNetS1', an3.flatSpiceText.includes('U_S1:MID'), an3.flatSpiceText);
  check('S2:3Level:ScopedNetS2', an3.flatSpiceText.includes('U_S2:MID'), an3.flatSpiceText);

  const flatM = parseSpiceReferenceNetlist(an3.flatSpiceText, sky130);
  const uniqueNames = new Set(flatM.map((m) => m.id));
  check('S2:3Level:Unique8Names', uniqueNames.size === 8, `unique=${uniqueNames.size}`);

  // Verify SDL Auto-Route -> 0 DRC & LVS PASS!
  const sdl3 = generateSdlLayoutFromNetlist(flatM, sky130, true);
  const ext3 = extractLayout(sdl3.boxes, sdl3.labels, sky130, 'en');
  check('S2:3Level:SDL_ZeroDRC', ext3.drcViolations.length === 0, `drc=${ext3.drcViolations.length}`);
  assertLvsAgainstSdl('S2:3Level:SDL', an3.flatSpiceText, sdl3.boxes, sdl3.labels);
}

// ============================================================================
console.log('=== SUITE 3: SINGLE-SOURCE MASTER EDITING PROPAGATION ===');
// ============================================================================
{
  const baseLib = buildDefaultSubcellLibrary();
  const ringTpl = HIERARCHICAL_SCHEMATIC_TEMPLATES[0];
  const ring = ringTpl.build(baseLib);
  const invId = 'sub_cmos_inverter';

  check('S3:UsageIs3', countSubcellUsage(invId, ring.comps, ring.subcells) === 3);

  // Edit master: widen MP1 from W=8/L=2 -> W=16/L=3 AND add an external AUX port!
  const oldMaster = ring.subcells[invId];
  const editedComps: SchematicComp[] = oldMaster.comps.map((c) =>
    c.kind === 'pmos' ? { ...c, wLambda: 16, lLambda: 3 } : c
  );
  editedComps.push({
    id: 'extra_aux_port',
    kind: 'port_in',
    name: 'EN',
    x: 60,
    y: 340,
    rot90: 0,
    flipX: false,
  });

  const { nextTopComps, nextSubcells } = updateMasterSubcellAndSync(
    invId,
    editedComps,
    oldMaster.wires,
    ring.comps,
    ring.subcells
  );

  // Check ALL 3 instances got the new EN pin in their cached symbolPins!
  const topBlocks = nextTopComps.filter((c) => c.kind === 'subcell');
  check('S3:All3BlocksSyncedPins', topBlocks.length === 3 && topBlocks.every((b) => (b.symbolPins ?? []).some((p) => p.name === 'EN')));

  // Check flat SPICE reflects W=16 L=3 on ALL 3 PMOS instances!
  const anAfter = analyzeHierarchicalSchematic(nextTopComps, ring.wires, 'RING_OSC_3STG', sky130, nextSubcells);
  const flatM = parseSpiceReferenceNetlist(anAfter.flatSpiceText, sky130);
  const pmosList = flatM.filter((m) => m.type === 'pmos');
  check(
    'S3:All3PmosUpdatedW16L3',
    pmosList.length === 3 && pmosList.every((m) => m.wLambda === 16 && m.lLambda === 3),
    pmosList.map((m) => `${m.name}:W=${m.wLambda},L=${m.lLambda}`).join(', ')
  );
  // Also verify countSubcellFlatDevices matches
  const flatCounts = countSubcellFlatDevices(invId, nextSubcells);
  check('S3:FlatDeviceCount', flatCounts.mos === 2 && flatCounts.passives === 0);
}

// ============================================================================
console.log('=== SUITE 4: MAKE UNIQUE COPY (FORK MASTER) ISOLATION ===');
// ============================================================================
{
  const baseLib = buildDefaultSubcellLibrary();
  const ring = HIERARCHICAL_SCHEMATIC_TEMPLATES[0].build(baseLib);
  const u2 = ring.comps.find((c) => c.name === 'U2')!;

  const forked = forkSubcellInstanceMaster(u2.id, ring.comps, ring.subcells);
  check('S4:ForkSucceeded', forked !== null);
  if (forked) {
    check('S4:NewMasterCreated', forked.newMaster.id !== u2.subcellId);
    // Edit ONLY the forked master's PMOS to W=24
    const editedForkComps = forked.newMaster.comps.map((c) =>
      c.kind === 'pmos' ? { ...c, wLambda: 24 } : c
    );
    const { nextTopComps, nextSubcells } = updateMasterSubcellAndSync(
      forked.newMaster.id,
      editedForkComps,
      forked.newMaster.wires,
      forked.nextComps,
      forked.nextSubcells
    );

    const an = analyzeHierarchicalSchematic(nextTopComps, ring.wires, 'RING_FORKED', sky130, nextSubcells);
    check('S4:ErcClean', an.ercWarnings.length === 0, an.ercWarnings.map((w) => w.message).join('; '));
    check(
      'S4:BothSubcktsEmitted',
      an.spiceText.includes(`.subckt ${baseLib['sub_cmos_inverter'].name} `) && an.spiceText.includes(`.subckt ${forked.newMaster.name} `)
    );

    const flatM = parseSpiceReferenceNetlist(an.flatSpiceText, sky130);
    const pmosWs = flatM
      .filter((m) => m.type === 'pmos')
      .map((m) => m.wLambda)
      .sort((a, b) => a - b);
    check('S4:IsolatedSizing8_8_24', JSON.stringify(pmosWs) === JSON.stringify([8, 8, 24]), JSON.stringify(pmosWs));

    const sdl = generateSdlLayoutFromNetlist(flatM, sky130, true);
    assertLvsAgainstSdl('S4:ForkedSDL', an.flatSpiceText, sdl.boxes, sdl.labels);
  }
}

// ============================================================================
console.log('=== SUITE 5: CYCLE DETECTION & ADVERSARIAL CORRUPT-CYCLE GUARD ===');
// ============================================================================
{
  const lib = buildDefaultSubcellLibrary();
  const invId = 'sub_cmos_inverter';

  // Direct self-cycle: INV -> INV
  check('S5:SelfCycleDetected', detectSubcellCycle(invId, invId, lib) === true);

  // Build A -> B -> C chain (no cycle yet)
  const defC = createSubcellFromSheet('CELL_C', lib[invId].comps, lib[invId].wires, lib, { id: 'sub_c' });
  const libC = { ...lib, [defC.id]: defC };
  const defB = createSubcellFromSheet('CELL_B', [makeSubcellInstanceComp(defC, 'U1', 200, 200)], [], libC, { id: 'sub_b' });
  const libBC = { ...libC, [defB.id]: defB };
  const defA = createSubcellFromSheet('CELL_A', [makeSubcellInstanceComp(defB, 'U1', 200, 200)], [], libBC, { id: 'sub_a' });
  const libABC = { ...libBC, [defA.id]: defA };

  // 2-cycle: B trying to place A (A -> B -> A)
  check('S5:2NodeCycleDetected', detectSubcellCycle('sub_b', 'sub_a', libABC) === true);
  // 3-cycle: C trying to place A (A -> B -> C -> A)
  check('S5:3NodeCycleDetected', detectSubcellCycle('sub_c', 'sub_a', libABC) === true);
  // Valid non-cyclic DAG: A placing C directly (diamond A->B->C and A->C) MUST be allowed!
  check('S5:DiamondDagAllowed', detectSubcellCycle('sub_a', 'sub_c', libABC) === false);

  // Corrupted library with injected cycle MUST NOT infinite-loop and MUST emit hard ERC error!
  const corruptLib: SchematicSubcellLibrary = JSON.parse(JSON.stringify(libABC));
  corruptLib['sub_c'].comps.push(makeSubcellInstanceComp(corruptLib['sub_a'], 'U_BAD', 400, 200));
  const topCyclicComps = [makeSubcellInstanceComp(corruptLib['sub_a'], 'U_TOP', 300, 200)];
  const anBad = analyzeHierarchicalSchematic(topCyclicComps, [], 'CORRUPT_TOP', sky130, corruptLib);
  check(
    'S5:CorruptCycleTerminatesWithError',
    anBad.ercWarnings.some((w) => w.severity === 'error' && /cyclic/i.test(w.message)),
    anBad.ercWarnings.map((w) => w.message).join('; ')
  );
}

// ============================================================================
console.log('=== SUITE 6: IN-PLACE FLATTEN & SELECTION EXTRACTION LVS EQUIVALENCE ===');
// ============================================================================
{
  const baseLib = buildDefaultSubcellLibrary();

  // 6A: Flatten U2 in RING_OSC_3STG -> 100% LVS PASS against original Ring Osc SDL layout!
  const ring = HIERARCHICAL_SCHEMATIC_TEMPLATES[0].build(baseLib);
  const anRingOrig = analyzeHierarchicalSchematic(ring.comps, ring.wires, 'RING_OSC_3STG', sky130, ring.subcells);
  const sdlRing = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(anRingOrig.flatSpiceText, sky130), sky130, true);

  const u2 = ring.comps.find((c) => c.name === 'U2')!;
  const flat1 = flattenSubcellInstanceInPlace(u2.id, ring.comps, ring.wires, ring.subcells);
  check('S6A:FlattenU2Succeeded', flat1 !== null);
  if (flat1) {
    const anFlat1 = analyzeHierarchicalSchematic(flat1.comps, flat1.wires, 'RING_FLAT_U2', sky130, ring.subcells);
    check('S6A:Still6Mos', anFlat1.mosCount === 6 && anFlat1.subcellCount === 2, `mos=${anFlat1.mosCount}, sub=${anFlat1.subcellCount}`);
    check(
      'S6A:NoErcErrors',
      anFlat1.ercWarnings.filter((w) => w.severity === 'error').length === 0,
      anFlat1.ercWarnings.map((w) => w.message).join('; ')
    );
    assertLvsAgainstSdl('S6A:FlattenU2_vs_OrigSDL', anFlat1.flatSpiceText, sdlRing.boxes, sdlRing.labels);
  }

  // 6B: Flatten BOTH U_OTA and U_BUF in BUFFERED_OTA_AMP -> 100% LVS PASS against original SDL layout!
  const bota = HIERARCHICAL_SCHEMATIC_TEMPLATES[1].build(baseLib);
  const anBotaOrig = analyzeHierarchicalSchematic(bota.comps, bota.wires, 'BUFFERED_OTA_AMP', sky130, bota.subcells);
  const sdlBota = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(anBotaOrig.flatSpiceText, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(anBotaOrig.flatSpiceText)
  );
  const uOta = bota.comps.find((c) => c.name === 'U_OTA')!;
  const f1 = flattenSubcellInstanceInPlace(uOta.id, bota.comps, bota.wires, bota.subcells)!;
  const uBuf = f1.comps.find((c) => c.name === 'U_BUF')!;
  const f2 = flattenSubcellInstanceInPlace(uBuf.id, f1.comps, f1.wires, bota.subcells)!;
  const anF2 = analyzeHierarchicalSchematic(f2.comps, f2.wires, 'BOTA_ALL_FLAT', sky130, bota.subcells);
  check('S6B:FullyFlattenedCounts', anF2.subcellCount === 0 && anF2.mosCount === 7 && anF2.passiveCount === 1);
  assertLvsAgainstSdl('S6B:FlattenAll_vs_OrigSDL', anF2.flatSpiceText, sdlBota.boxes, sdlBota.labels);

  // 6C: Extract Selection -> Subcell on flat 2-Stage Miller Op-Amp (extract 5-MOS Stage 1 into STAGE1_OTA block!)
  const millerTpl = SCHEMATIC_TEMPLATES.find((t) => t.id === 'miller_opamp')!;
  const anMillerOrig = analyzeHierarchicalSchematic(millerTpl.comps, millerTpl.wires, 'MILLER_ORIG', sky130, baseLib);
  const sdlMiller = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(anMillerOrig.flatSpiceText, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(anMillerOrig.flatSpiceText)
  );
  const stage1Ids = ['c_p1', 'c_p2', 'c_n1', 'c_n2', 'c_nt'];
  const extracted = extractSelectionIntoSubcell(
    'STAGE1_OTA',
    stage1Ids,
    millerTpl.comps,
    millerTpl.wires,
    baseLib,
    { symbolStyle: 'opamp' }
  );
  check('S6C:ExtractSucceeded', extracted !== null);
  if (extracted) {
    const anExt = analyzeHierarchicalSchematic(
      extracted.nextComps,
      extracted.nextWires,
      'MILLER_HIER',
      sky130,
      extracted.nextSubcells
    );
    check(
      'S6C:ExtractedHierarchyStats',
      anExt.hasHierarchy && anExt.subcellCount === 1 && anExt.mosCount === 7 && anExt.passiveCount === 2,
      `sub=${anExt.subcellCount}, mos=${anExt.mosCount}, pas=${anExt.passiveCount}`
    );
    check('S6C:SubcktGenerated', anExt.spiceText.includes('.subckt STAGE1_OTA'));
    assertLvsAgainstSdl('S6C:ExtractedMiller_vs_OrigSDL', anExt.flatSpiceText, sdlMiller.boxes, sdlMiller.labels);
  }
}

// ============================================================================
console.log('=== SUITE 7: BLOCK DRAG STRETCH, SEGMENT SLIDE & AUTO-TIDY INVARIANCE ===');
// ============================================================================
{
  const baseLib = buildDefaultSubcellLibrary();
  for (const htpl of HIERARCHICAL_SCHEMATIC_TEMPLATES) {
    const built = htpl.build(baseLib);
    const anOrig = analyzeHierarchicalSchematic(built.comps, built.wires, htpl.cellName, sky130, built.subcells);
    const sdlOrig = generateSdlLayoutFromNetlist(
      parseSpiceReferenceNetlist(anOrig.flatSpiceText, sky130),
      sky130,
      true,
      parseSpiceReferencePassives(anOrig.flatSpiceText)
    );

    // 7A: Drag a subcell block by (+40, -20) with rubber-band wire stretching!
    const firstBlock = built.comps.find((c) => c.kind === 'subcell')!;
    const moving = new Set([firstBlock.id]);
    const draggedComps = built.comps.map((c) =>
      moving.has(c.id) ? { ...c, x: c.x + 40, y: c.y - 20 } : c
    );
    const draggedWires = stretchSchematicWiresForDrag(
      built.comps,
      built.wires,
      moving,
      40,
      -20,
      built.subcells
    );
    const anDrag = analyzeHierarchicalSchematic(draggedComps, draggedWires, htpl.cellName, sky130, built.subcells);
    check(
      `S7A:${htpl.id}:DragStretchErcClean`,
      anDrag.ercWarnings.length === 0,
      anDrag.ercWarnings.map((w) => w.message).join('; ')
    );
    assertLvsAgainstSdl(`S7A:${htpl.id}:DragStretchLvs`, anDrag.flatSpiceText, sdlOrig.boxes, sdlOrig.labels);

    // 7B: Slide a horizontal wire segment on the hierarchical sheet!
    const hWire = built.wires.find((w) => w.points.length >= 2 && w.points[0].y === w.points[1].y);
    if (hWire) {
      const slidWires = slideSchematicWireSegment(built.comps, built.wires, hWire.id, 0, 0, -20, built.subcells);
      const normWires = normalizeSchematicWires(built.comps, slidWires, { subcells: built.subcells });
      const anSlide = analyzeHierarchicalSchematic(built.comps, normWires, htpl.cellName, sky130, built.subcells);
      check(
        `S7B:${htpl.id}:WireSlideErcClean`,
        anSlide.ercWarnings.length === 0,
        anSlide.ercWarnings.map((w) => w.message).join('; ')
      );
      assertLvsAgainstSdl(`S7B:${htpl.id}:WireSlideLvs`, anSlide.flatSpiceText, sdlOrig.boxes, sdlOrig.labels);
    }

    // 7C: Auto-Tidy on hierarchical block sheet preserves all subcells, 0 ERC, LVS PASS & 0 overlaps!
    const tidy = autoTidySchematic(built.comps, built.wires, anOrig.nodeNetMap, built.subcells);
    const anTidy = analyzeHierarchicalSchematic(
      tidy.snapshot.comps,
      tidy.snapshot.wires,
      htpl.cellName,
      sky130,
      built.subcells
    );
    check(
      `S7C:${htpl.id}:AutoTidyPreservesBlocks`,
      anTidy.subcellCount === anOrig.subcellCount && (tidy.summary.subcellCount ?? 0) === anOrig.subcellCount,
      `orig=${anOrig.subcellCount}, tidy=${anTidy.subcellCount}`
    );
    check(
      `S7C:${htpl.id}:AutoTidyErcClean`,
      anTidy.ercWarnings.length === 0,
      anTidy.ercWarnings.map((w) => w.message).join('; ')
    );
    assertLvsAgainstSdl(`S7C:${htpl.id}:AutoTidyLvs`, anTidy.flatSpiceText, sdlOrig.boxes, sdlOrig.labels);
  }
}

// ============================================================================
console.log('=== SUITE 8: LAYOUT SREF -> HIERARCHICAL BLOCK SCHEMATIC -> LVS PASS ===');
// ============================================================================
{
  // 8A: 2× Inverter SREF instances cascaded + wired top-level 50fF MIM Cap -> Hierarchical Block Schematic!
  const invEx = EXAMPLE_CELLS[0];
  const invDef: CellDefinition = {
    id: 'cell_inv_sref',
    name: 'INV_CELL',
    boxes: JSON.parse(JSON.stringify(invEx.boxes)),
    labels: JSON.parse(JSON.stringify(invEx.labels)),
    instances: [],
  };
  const cellLib: Record<string, CellDefinition> = { [invDef.id]: invDef };
  const mimRes = generateMimCapPCell(
    {
      kind: 'mim_cap',
      widthLambda: 16,
      lengthLambda: 16,
      areaCapFfPerUm2: 2.0,
      perimCapFfPerUm: 0.19,
      pdkModelName: 'sky130_fd_pr__cap_mim_m3_1',
    },
    sky130
  );
  const sMim = subcircuitToCellDefinition(mimRes.cell, cellLib);
  cellLib[sMim.cellDef.id] = sMim.cellDef;
  const mimDef = sMim.cellDef;

  const invMaxX = Math.max(...invDef.boxes.map((b) => b.x2));
  const dx2 = Math.ceil((invMaxX + 24) / 2) * 2;
  const dxCap = dx2 * 2;
  const instances: CellInstance[] = [
    { id: 'inst_inv1', name: 'I_INV1', cellId: invDef.id, x: 0, y: 0, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    { id: 'inst_inv2', name: 'I_INV2', cellId: invDef.id, x: dx2, y: 0, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    { id: 'inst_cap1', name: 'I_CAP1', cellId: mimDef.id, x: dxCap, y: 0, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
  ];

  // Discover exact physical pin coordinates from flattened pre-wire layout
  const preFlat = flattenHierarchy([], [], instances, cellLib);
  const preExt = extractLayout(preFlat.boxes, preFlat.labels, sky130, 'en');
  const lblOf = (def: CellDefinition, txt: string, ox: number) => {
    const l = def.labels.find((lb) => lb.text.toUpperCase() === txt.toUpperCase())!;
    return { x: l.x + ox, y: l.y, layer: l.layer };
  };
  const u1Out = lblOf(invDef, 'OUT', 0);
  const u2In = lblOf(invDef, 'IN', dx2);
  const u2Out = lblOf(invDef, 'OUT', dx2);
  const u1Vdd = lblOf(invDef, 'VDD', 0);
  const u2Vdd = lblOf(invDef, 'VDD', dx2);
  const u1Gnd = lblOf(invDef, 'GND', 0);
  const u2Gnd = lblOf(invDef, 'GND', dx2);
  const capObj = preExt.passives!.find((p) => p.kind === 'cap')!;
  const capTop = capObj.pinB!.layer === 'metal4' ? capObj.pinB! : capObj.pinA!;
  const capBot = capTop === capObj.pinB ? capObj.pinA! : capObj.pinB!;

  const topBoxes: LayoutBox[] = [
    // Wire VDD & GND rails across U1 & U2 on M1
    { id: 'tb_vdd', layer: 'metal1', x1: Math.min(u1Vdd.x, u2Vdd.x) - 2, y1: u1Vdd.y - 2, x2: Math.max(u1Vdd.x, u2Vdd.x) + 2, y2: u1Vdd.y + 2 },
    { id: 'tb_gnd', layer: 'metal1', x1: Math.min(u1Gnd.x, u2Gnd.x) - 2, y1: u1Gnd.y - 2, x2: Math.max(u1Gnd.x, u2Gnd.x) + 2, y2: u1Gnd.y + 2 },
    // Wire U1.OUT -> U2.IN on M2 (with via1 & contact to U2.IN poly)
    { id: 'tb_mid_v1', layer: 'via1', x1: u1Out.x - 1, y1: u1Out.y - 1, x2: u1Out.x + 1, y2: u1Out.y + 1 },
    { id: 'tb_mid_m2a', layer: 'metal2', x1: u1Out.x - 2, y1: u1Out.y - 2, x2: u2In.x + 2, y2: u1Out.y + 2 },
    { id: 'tb_mid_m2b', layer: 'metal2', x1: u2In.x - 2, y1: Math.min(u1Out.y, u2In.y) - 2, x2: u2In.x + 2, y2: Math.max(u1Out.y, u2In.y) + 2 },
    { id: 'tb_mid_v2', layer: 'via1', x1: u2In.x - 1, y1: u2In.y - 1, x2: u2In.x + 1, y2: u2In.y + 1 },
    { id: 'tb_mid_m1b', layer: 'metal1', x1: u2In.x - 2, y1: u2In.y - 2, x2: u2In.x + 2, y2: u2In.y + 2 },
    { id: 'tb_mid_cnt', layer: 'contact', x1: u2In.x - 1, y1: u2In.y - 1, x2: u2In.x + 1, y2: u2In.y + 1 },
    // Wire U2.OUT -> CAP.pinA (M1 -> M2 -> M3 -> M4; capTop is ALREADY on metal4 — never drop via3 onto MIM plates!)
    { id: 'tb_out_v1', layer: 'via1', x1: u2Out.x - 1, y1: u2Out.y - 1, x2: u2Out.x + 1, y2: u2Out.y + 1 },
    { id: 'tb_out_m2', layer: 'metal2', x1: u2Out.x - 2, y1: u2Out.y - 2, x2: u2Out.x + 2, y2: u2Out.y + 2 },
    { id: 'tb_out_v2', layer: 'via2', x1: u2Out.x - 1, y1: u2Out.y - 1, x2: u2Out.x + 1, y2: u2Out.y + 1 },
    { id: 'tb_out_m3', layer: 'metal3', x1: u2Out.x - 2, y1: u2Out.y - 2, x2: u2Out.x + 2, y2: u2Out.y + 2 },
    { id: 'tb_out_v3', layer: 'via3', x1: u2Out.x - 1, y1: u2Out.y - 1, x2: u2Out.x + 1, y2: u2Out.y + 1 },
    { id: 'tb_out_m4a', layer: 'metal4', x1: Math.min(u2Out.x, capTop.x) - 2, y1: u2Out.y - 2, x2: Math.max(u2Out.x, capTop.x) + 2, y2: u2Out.y + 2 },
    { id: 'tb_out_m4b', layer: 'metal4', x1: capTop.x - 2, y1: Math.min(u2Out.y, capTop.y) - 2, x2: capTop.x + 2, y2: Math.max(u2Out.y, capTop.y) + 2 },
    // Wire CAP.pinB (M3) -> GND rail (M1 via via2 + M2 + via1)
    { id: 'tb_cb_m3', layer: 'metal3', x1: Math.min(u2Gnd.x, capBot.x) - 2, y1: capBot.y - 2, x2: Math.max(u2Gnd.x, capBot.x) + 2, y2: capBot.y + 2 },
    { id: 'tb_cb_m3v', layer: 'metal3', x1: u2Gnd.x - 2, y1: Math.min(u2Gnd.y, capBot.y) - 2, x2: u2Gnd.x + 2, y2: Math.max(u2Gnd.y, capBot.y) + 2 },
    { id: 'tb_cb_v2', layer: 'via2', x1: u2Gnd.x - 1, y1: u2Gnd.y - 1, x2: u2Gnd.x + 1, y2: u2Gnd.y + 1 },
    { id: 'tb_cb_m2', layer: 'metal2', x1: u2Gnd.x - 2, y1: u2Gnd.y - 2, x2: u2Gnd.x + 2, y2: u2Gnd.y + 2 },
    { id: 'tb_cb_v1', layer: 'via1', x1: u2Gnd.x - 1, y1: u2Gnd.y - 1, x2: u2Gnd.x + 1, y2: u2Gnd.y + 1 },
  ];
  const topLabels: LayoutLabel[] = [
    { id: 'tl_in', text: 'IN', layer: lblOf(invDef, 'IN', 0).layer, x: lblOf(invDef, 'IN', 0).x, y: lblOf(invDef, 'IN', 0).y },
    { id: 'tl_mid', text: 'MID', layer: 'metal2', x: u1Out.x + 4, y: u1Out.y },
    { id: 'tl_out', text: 'OUT', layer: 'metal4', x: capTop.x, y: capTop.y },
    { id: 'tl_vdd', text: 'VDD', layer: 'metal1', x: u1Vdd.x, y: u1Vdd.y },
    { id: 'tl_gnd', text: 'GND', layer: 'metal1', x: u1Gnd.x, y: u1Gnd.y },
  ];

  const flatLay = flattenHierarchy(topBoxes, topLabels, instances, cellLib);
  const topExt = extractLayout(flatLay.boxes, flatLay.labels, sky130, 'en');
  check('S8A:LayoutHas4Mos1Cap', topExt.mosfets.length === 4 && (topExt.passives?.length ?? 0) === 1, `M=${topExt.mosfets.length}, RC=${topExt.passives?.length}`);

  const hierFromLay = buildHierarchicalSchematicFromLayoutSrefs(
    topBoxes,
    topLabels,
    instances,
    cellLib,
    topExt,
    sky130,
    buildDefaultSubcellLibrary()
  );
  check('S8A:Created2InvBlocks', hierFromLay.blockCount === 2, `blockCount=${hierFromLay.blockCount}`);

  const anHL = analyzeHierarchicalSchematic(
    hierFromLay.comps,
    hierFromLay.wires,
    'HIER_INV2_CAP',
    sky130,
    hierFromLay.subcells
  );
  check('S8A:HasHierarchyAndTopCap', anHL.hasHierarchy && anHL.subcellCount === 2 && anHL.mosCount === 4 && anHL.passiveCount === 1);
  check(
    'S8A:ErcClean',
    anHL.ercWarnings.length === 0,
    anHL.ercWarnings.map((w) => w.message).join('; ')
  );
  const lvsHL = runLvsVerification(
    parseSpiceReferenceNetlist(anHL.flatSpiceText, sky130),
    topExt,
    'en',
    12,
    parseSpiceReferencePassives(anHL.flatSpiceText),
    flatLay.boxes,
    flatLay.labels
  );
  check(
    'S8A:HierFromLayout_LVS_PASS',
    lvsHL.status === 'pass',
    lvsHL.issues.map((i) => i.title).join(' | ')
  );

  // 8B: Diff Pair ABBA SREF + Poly Resistor SREF -> Hierarchical Block Schematic -> LVS PASS!
  const dpLib: Record<string, CellDefinition> = {};
  const dpGen = generateDiffPairPCell(
    { kind: 'diff_pair', mosType: 'nmos', wPerFingerLambda: 10, lLambda: 2, pattern: 'abba', dummyGates: false, guardRing: false },
    sky130
  );
  const prGen = generatePolyResPCell(
    { kind: 'poly_res', strips: 2, stripLengthLambda: 16, stripWidthLambda: 4, dummyStrips: false, sheetResOverrideOhmPerSq: 300, pdkModelName: 'sky130_fd_pr__res_high_po' },
    sky130
  );
  const sDp = subcircuitToCellDefinition(dpGen.cell, dpLib); dpLib[sDp.cellDef.id] = sDp.cellDef;
  const sPr = subcircuitToCellDefinition(prGen.cell, dpLib); dpLib[sPr.cellDef.id] = sPr.cellDef;
  const dpMaxX = Math.max(...sDp.cellDef.boxes.map((b) => b.x2));
  const rxOff = Math.ceil((dpMaxX + 20) / 2) * 2;
  const dpInsts: CellInstance[] = [
    { id: 'i_dp', name: 'I_DP', cellId: sDp.cellDef.id, x: 0, y: 0, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    { id: 'i_pr', name: 'I_PR', cellId: sPr.cellDef.id, x: rxOff, y: 0, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
  ];
  const preDp = flattenHierarchy([], [], dpInsts, dpLib);
  const preDpExt = extractLayout(preDp.boxes, preDp.labels, sky130, 'en');
  const dpOutP = lblOf(sDp.cellDef, 'OUTP', 0);
  const prObj = preDpExt.passives!.find((p) => p.kind === 'res')!;
  const prA = prObj.pinA!;
  const prB = prObj.pinB!;
  const dpTopBoxes: LayoutBox[] = [
    { id: 'w_dp_r1', layer: 'metal1', x1: Math.min(dpOutP.x, prA.x) - 2, y1: dpOutP.y - 2, x2: Math.max(dpOutP.x, prA.x) + 2, y2: dpOutP.y + 2 },
    { id: 'w_dp_r2', layer: 'metal1', x1: prA.x - 2, y1: Math.min(dpOutP.y, prA.y) - 2, x2: prA.x + 2, y2: Math.max(dpOutP.y, prA.y) + 2 },
  ];
  const dpTopLabels: LayoutLabel[] = [
    { id: 'l_outp', text: 'OUTP', layer: 'metal1', x: dpOutP.x, y: dpOutP.y },
    { id: 'l_rb', text: 'VDD', layer: prB.layer, x: prB.x, y: prB.y },
  ];
  const flatDp = flattenHierarchy(dpTopBoxes, dpTopLabels, dpInsts, dpLib);
  const extDp = extractLayout(flatDp.boxes, flatDp.labels, sky130, 'en');
  const hierDp = buildHierarchicalSchematicFromLayoutSrefs(dpTopBoxes, dpTopLabels, dpInsts, dpLib, extDp, sky130, buildDefaultSubcellLibrary());
  const anDp = analyzeHierarchicalSchematic(hierDp.comps, hierDp.wires, 'HIER_DP_RES', sky130, hierDp.subcells);
  check('S8B:DiffPairBlockPromoted', hierDp.blockCount === 1 && anDp.subcellCount === 1 && anDp.passiveCount === 1);
  const lvsDp = runLvsVerification(
    parseSpiceReferenceNetlist(anDp.flatSpiceText, sky130),
    extDp,
    'en',
    12,
    parseSpiceReferencePassives(anDp.flatSpiceText),
    flatDp.boxes,
    flatDp.labels
  );
  check('S8B:DiffPairHierFromLayout_LVS_PASS', lvsDp.status === 'pass', lvsDp.issues.map((i) => i.title).join(' | '));
}

// ============================================================================
console.log('=== SUITE 9: REAL NGSPICE-46 BSIM4 PHYSICS PARITY ===');
// ============================================================================
async function runSuite9(): Promise<void> {
  const lib = buildDefaultSubcellLibrary();
  const inv = lib['sub_cmos_inverter'];

  // 9A: 3-Stage Inverter Chain built from 3× CMOS_INVERTER subcell blocks vs hand-written flat reference!
  const chain3 = buildHierarchicalBlockSchematic(
    [
      { id: 'c_u1', name: 'U1', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'IN', OUT: 'N1', VDD: 'VDD', GND: 'GND' } },
      { id: 'c_u2', name: 'U2', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'N1', OUT: 'N2', VDD: 'VDD', GND: 'GND' } },
      { id: 'c_u3', name: 'U3', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'N2', OUT: 'OUT', VDD: 'VDD', GND: 'GND' } },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const anHier = analyzeHierarchicalSchematic(chain3.comps, chain3.wires, 'INV_CHAIN3_HIER', sky130, lib);
  const flatRefSpice = [
    '* FLAT_INV_CHAIN3',
    'MP1 N1 IN VDD VDD PMOS W=8 L=2',
    'MN1 N1 IN GND GND NMOS W=6 L=2',
    'MP2 N2 N1 VDD VDD PMOS W=8 L=2',
    'MN2 N2 N1 GND GND NMOS W=6 L=2',
    'MP3 OUT N2 VDD VDD PMOS W=8 L=2',
    'MN3 OUT N2 GND GND NMOS W=6 L=2',
  ].join('\n');

  const sdlHier = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(anHier.flatSpiceText, sky130), sky130, true);
  const sdlFlat = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(flatRefSpice, sky130), sky130, true);
  const extHier = extractLayout(sdlHier.boxes, sdlHier.labels, sky130, 'en');
  const extFlat = extractLayout(sdlFlat.boxes, sdlFlat.labels, sky130, 'en');

  const opH0 = await runNgspiceDcOp(factory, { mosfets: extHier.mosfets, nets: extHier.nets, passives: extHier.passives, tech: sky130, fixedInputs: { IN: 0.0 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'OUT' });
  const opH1 = await runNgspiceDcOp(factory, { mosfets: extHier.mosfets, nets: extHier.nets, passives: extHier.passives, tech: sky130, fixedInputs: { IN: 1.8 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'OUT' });
  const opHm = await runNgspiceDcOp(factory, { mosfets: extHier.mosfets, nets: extHier.nets, passives: extHier.passives, tech: sky130, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'OUT' });
  const opFm = await runNgspiceDcOp(factory, { mosfets: extFlat.mosfets, nets: extFlat.nets, passives: extFlat.passives, tech: sky130, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'OUT' });

  check('S9A:Chain3InvertingLowToHigh', (opH0.nodeVoltages['OUT'] ?? 0) > 1.75, `V(OUT|IN=0)=${opH0.nodeVoltages['OUT']}`);
  check('S9A:Chain3InvertingHighToLow', (opH1.nodeVoltages['OUT'] ?? 1.8) < 0.05, `V(OUT|IN=1.8)=${opH1.nodeVoltages['OUT']}`);
  check(
    'S9A:HierVsFlat_BSIM4_ExactParity',
    Math.abs((opHm.nodeVoltages['OUT'] ?? NaN) - (opFm.nodeVoltages['OUT'] ?? NaN)) < 0.02,
    `hier=${opHm.nodeVoltages['OUT']?.toFixed(4)}V vs flat=${opFm.nodeVoltages['OUT']?.toFixed(4)}V`
  );

  // Transient check on 3-stage hierarchical inverter chain
  const tranCfg = {
    supplyVdd: 1.8,
    durationNs: 4,
    stepPs: 50,
    basePeriodNs: 4,
    riseTimePs: 20,
    loadCapFf: 10,
    pinStimuli: { IN: { kind: 'unit_step' as const, vLow: 0, vHigh: 1.8, delayNs: 0.4, risePs: 20 } },
    primaryInputOverride: 'IN',
    primaryOutputOverride: 'OUT',
  };
  const trH = await runNgspiceTransient(factory, { mosfets: extHier.mosfets, nets: extHier.nets, passives: extHier.passives, tech: sky130, config: tranCfg });
  const trF = await runNgspiceTransient(factory, { mosfets: extFlat.mosfets, nets: extFlat.nets, passives: extFlat.passives, tech: sky130, config: tranCfg });
  const vStartH = trH.points[0]?.nodeVoltages['OUT'] ?? NaN;
  const vEndH = trH.points[trH.points.length - 1]?.nodeVoltages['OUT'] ?? NaN;
  const vEndF = trF.points[trF.points.length - 1]?.nodeVoltages['OUT'] ?? NaN;
  check('S9A:Chain3TransientSwitches', vStartH > 1.7 && vEndH < 0.1, `start=${vStartH?.toFixed(3)}V -> end=${vEndH?.toFixed(3)}V`);
  check('S9A:Chain3TransientParity', Math.abs(vEndH - vEndF) < 0.02, `|H-F|=${Math.abs(vEndH - vEndF).toFixed(4)}V`);

  // 9B: BUFFERED_OTA_AMP (OTA_5T block + CMOS_INVERTER block + CL) — real BSIM4 differential gain & inversion!
  const bota = HIERARCHICAL_SCHEMATIC_TEMPLATES[1].build(lib);
  const anBota = analyzeHierarchicalSchematic(bota.comps, bota.wires, 'BUFFERED_OTA_AMP', sky130, bota.subcells);
  const sdlBota = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(anBota.flatSpiceText, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(anBota.flatSpiceText)
  );
  const extBota = extractLayout(sdlBota.boxes, sdlBota.labels, sky130, 'en');
  const opPos = await runNgspiceDcOp(factory, { mosfets: extBota.mosfets, nets: extBota.nets, passives: extBota.passives, tech: sky130, fixedInputs: { VIP: 1.05, VIN: 0.75, VBIAS: 0.65 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'VOUT' });
  const opNeg = await runNgspiceDcOp(factory, { mosfets: extBota.mosfets, nets: extBota.nets, passives: extBota.passives, tech: sky130, fixedInputs: { VIP: 0.75, VIN: 1.05, VBIAS: 0.65 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'VOUT' });
  const vPos = opPos.nodeVoltages['VOUT'] ?? NaN;
  const vNeg = opNeg.nodeVoltages['VOUT'] ?? NaN;
  check(
    'S9B:BufferedOTA_DifferentialGainFlipsOutput',
    Number.isFinite(vPos) && Number.isFinite(vNeg) && Math.abs(vPos - vNeg) > 1.2,
    `V(VOUT|VIP>VIN)=${vPos?.toFixed(3)}V vs V(VOUT|VIP<VIN)=${vNeg?.toFixed(3)}V`
  );

  // 9C: Master W-Edit Physics Sensitivity (widen PMOS inside CMOS_INVERTER master 8λ -> 24λ -> V(OUT|IN=0.9V) rises!)
  const singleInv = buildHierarchicalBlockSchematic(
    [{ id: 's9_u1', name: 'U1', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'IN', OUT: 'OUT', VDD: 'VDD', GND: 'GND' } }],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const anNarrow = analyzeHierarchicalSchematic(singleInv.comps, singleInv.wires, 'S9_NARROW', sky130, lib);
  const wideComps = inv.comps.map((c) => (c.kind === 'pmos' ? { ...c, wLambda: 24 } : c));
  const { nextTopComps: wideTop, nextSubcells: wideLib } = updateMasterSubcellAndSync(inv.id, wideComps, inv.wires, singleInv.comps, lib);
  const anWide = analyzeHierarchicalSchematic(wideTop, singleInv.wires, 'S9_WIDE', sky130, wideLib);

  const extN = extractLayout(generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(anNarrow.flatSpiceText, sky130), sky130, true).boxes, generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(anNarrow.flatSpiceText, sky130), sky130, true).labels, sky130, 'en');
  const sdlW = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(anWide.flatSpiceText, sky130), sky130, true);
  const extW = extractLayout(sdlW.boxes, sdlW.labels, sky130, 'en');

  const opN = await runNgspiceDcOp(factory, { mosfets: extN.mosfets, nets: extN.nets, passives: extN.passives, tech: sky130, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'OUT' });
  const opW = await runNgspiceDcOp(factory, { mosfets: extW.mosfets, nets: extW.nets, passives: extW.passives, tech: sky130, fixedInputs: { IN: 0.9 }, vddVoltage: 1.8, loadCapFf: 0, primaryOutNet: 'OUT' });
  check(
    'S9C:MasterPmosWideningShiftsVoutUp',
    (opW.nodeVoltages['OUT'] ?? 0) > (opN.nodeVoltages['OUT'] ?? 1.8) + 0.15,
    `W=8 -> ${opN.nodeVoltages['OUT']?.toFixed(3)}V, W=24 -> ${opW.nodeVoltages['OUT']?.toFixed(3)}V`
  );
}

await runSuite9();

// ============================================================================
console.log('=== SUITE 10: 50-SEED STOCHASTIC MULTI-LEVEL HIERARCHICAL BLOCK FUZZER ===');
// ============================================================================
{
  const baseLib = buildDefaultSubcellLibrary();
  const inv = baseLib['sub_cmos_inverter'];
  const nand = baseLib['sub_cmos_nand2'];
  const nor = baseLib['sub_cmos_nor2'];
  const ota = baseLib['sub_ota_5t'];

  // Create a 2-level nested composite block (DOUBLE_INV) for deeper fuzzer coverage
  const dblSnap = buildHierarchicalBlockSchematic(
    [
      { id: 'd1', name: 'U1', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'IN', OUT: 'M1', VDD: 'VDD', GND: 'GND' } },
      { id: 'd2', name: 'U2', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'M1', OUT: 'OUT', VDD: 'VDD', GND: 'GND' } },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const dblDef = createSubcellFromSheet('DOUBLE_INV', dblSnap.comps, dblSnap.wires, baseLib, { id: 'sub_double_inv', symbolStyle: 'buf' });
  const fuzzLib: SchematicSubcellLibrary = { ...baseLib, [dblDef.id]: dblDef };
  const stylePool: SymbolStyle[] = ['ic_block', 'inv', 'buf', 'nand', 'nor', 'opamp'];

  for (let seed = 1; seed <= 50; seed++) {
    const rng = makeRng(seed * 7919 + 13);
    const nBlocks = 2 + Math.floor(rng() * 3); // 2..4 blocks
    const blocks: Parameters<typeof buildHierarchicalBlockSchematic>[0] = [];
    const extInputs = new Set<string>(['IN0']);
    let curNet = 'IN0';

    for (let i = 0; i < nBlocks; i++) {
      const pick = Math.floor(rng() * 5);
      const nextNet = i === nBlocks - 1 ? 'OUT' : `NET_${i + 1}`;
      if (pick === 0) {
        blocks.push({
          id: `f_${seed}_${i}`,
          name: `U${i + 1}`,
          subcellId: inv.id,
          subcellName: inv.name,
          symbolStyle: inv.symbolStyle,
          accentColor: inv.accentColor,
          pins: inv.pins,
          pinNets: { IN: curNet, OUT: nextNet, VDD: 'VDD', GND: 'GND' },
        });
      } else if (pick === 1) {
        const bIn = `IN_B${i}`;
        extInputs.add(bIn);
        blocks.push({
          id: `f_${seed}_${i}`,
          name: `U${i + 1}`,
          subcellId: nand.id,
          subcellName: nand.name,
          symbolStyle: 'nand',
          accentColor: nand.accentColor,
          pins: nand.pins,
          pinNets: { A: curNet, B: bIn, OUT: nextNet, VDD: 'VDD', GND: 'GND' },
        });
      } else if (pick === 2) {
        const bIn = `IN_B${i}`;
        extInputs.add(bIn);
        blocks.push({
          id: `f_${seed}_${i}`,
          name: `U${i + 1}`,
          subcellId: nor.id,
          subcellName: nor.name,
          symbolStyle: 'nor',
          accentColor: nor.accentColor,
          pins: nor.pins,
          pinNets: { A: curNet, B: bIn, OUT: nextNet, VDD: 'VDD', GND: 'GND' },
        });
      } else if (pick === 3) {
        blocks.push({
          id: `f_${seed}_${i}`,
          name: `U${i + 1}`,
          subcellId: dblDef.id,
          subcellName: dblDef.name,
          symbolStyle: 'buf',
          accentColor: dblDef.accentColor,
          pins: dblDef.pins,
          pinNets: { IN: curNet, OUT: nextNet, VDD: 'VDD', GND: 'GND' },
        });
      } else {
        const vin = `VIN_${i}`;
        const vb = `VBIAS_${i}`;
        extInputs.add(vin);
        extInputs.add(vb);
        blocks.push({
          id: `f_${seed}_${i}`,
          name: `U${i + 1}`,
          subcellId: ota.id,
          subcellName: ota.name,
          symbolStyle: 'opamp',
          accentColor: ota.accentColor,
          pins: ota.pins,
          pinNets: { VIP: curNet, VIN: vin, VBIAS: vb, VOUT: nextNet, VDD: 'VDD', GND: 'GND' },
        });
      }
      curNet = nextNet;
    }

    // Optionally add a top-level load capacitor or pull-up resistor!
    const topPassives: Parameters<typeof buildHierarchicalBlockSchematic>[2] = [];
    if (rng() > 0.4) {
      topPassives.push({
        id: `CL${seed}`,
        kind: 'cap',
        topology: 'mim',
        netA: 'OUT',
        netB: 'GND',
        value: (50 + Math.floor(rng() * 150)) * 1e-15,
        valueText: `${50 + Math.floor(rng() * 150)}f`,
        bbox: { x1: 0, y1: 0, x2: 10, y2: 10 },
      });
    }
    if (rng() > 0.6) {
      topPassives.push({
        id: `RL${seed}`,
        kind: 'res',
        topology: 'poly',
        netA: 'OUT',
        netB: 'VDD',
        value: (2 + Math.floor(rng() * 10)) * 1000,
        valueText: `${2 + Math.floor(rng() * 10)}k`,
        bbox: { x1: 0, y1: 0, x2: 10, y2: 10 },
      });
    }

    const built = buildHierarchicalBlockSchematic(blocks, [], topPassives, Array.from(extInputs), ['OUT']);
    const an = analyzeHierarchicalSchematic(built.comps, built.wires, `FUZZ_${seed}`, sky130, fuzzLib);
    check(
      `S10:Seed${seed}:ErcClean`,
      an.ercWarnings.length === 0,
      an.ercWarnings.map((w) => w.message).join('; ')
    );

    // Every single block pin on exact 20px grid
    let pinsOnGrid = true;
    for (const c of built.comps) {
      for (const wp of getWorldPins(c, fuzzLib)) {
        if (wp.x % 20 !== 0 || wp.y % 20 !== 0) pinsOnGrid = false;
      }
    }
    check(`S10:Seed${seed}:PinsOn20pxGrid`, pinsOnGrid);

    // SDL Auto-Route -> LVS PASS!
    const refM = parseSpiceReferenceNetlist(an.flatSpiceText, sky130);
    const refP = parseSpiceReferencePassives(an.flatSpiceText);
    const sdl = generateSdlLayoutFromNetlist(refM, sky130, true, refP);
    const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
    const lvsSdl = runLvsVerification(refM, ext, 'en', 12, refP, sdl.boxes, sdl.labels);
    check(`S10:Seed${seed}:SDL_LVS_PASS`, lvsSdl.status === 'pass', lvsSdl.issues.map((i) => i.title).join(' | '));

    // Auto-Tidy -> LVS PASS!
    const tidy = autoTidySchematic(built.comps, built.wires, an.nodeNetMap, fuzzLib);
    const anTidy = analyzeHierarchicalSchematic(tidy.snapshot.comps, tidy.snapshot.wires, `FUZZ_${seed}_T`, sky130, fuzzLib);
    const lvsTidy = runLvsVerification(
      parseSpiceReferenceNetlist(anTidy.flatSpiceText, sky130),
      ext,
      'en',
      12,
      parseSpiceReferencePassives(anTidy.flatSpiceText),
      sdl.boxes,
      sdl.labels
    );
    check(`S10:Seed${seed}:AutoTidy_LVS_PASS`, lvsTidy.status === 'pass', lvsTidy.issues.map((i) => i.title).join(' | '));

    // Flatten random block instance -> LVS PASS!
    const placedBlocks = built.comps.filter((c) => c.kind === 'subcell');
    const pickBlk = placedBlocks[Math.floor(rng() * placedBlocks.length)];
    const flattened = flattenSubcellInstanceInPlace(pickBlk.id, built.comps, built.wires, fuzzLib);
    check(`S10:Seed${seed}:FlattenOk`, flattened !== null);
    if (flattened) {
      const anFl = analyzeHierarchicalSchematic(flattened.comps, flattened.wires, `FUZZ_${seed}_F`, sky130, fuzzLib);
      const lvsFl = runLvsVerification(
        parseSpiceReferenceNetlist(anFl.flatSpiceText, sky130),
        ext,
        'en',
        12,
        parseSpiceReferencePassives(anFl.flatSpiceText),
        sdl.boxes,
        sdl.labels
      );
      check(`S10:Seed${seed}:Flatten_LVS_PASS`, lvsFl.status === 'pass', lvsFl.issues.map((i) => i.title).join(' | '));
    }
  }
}

// ============================================================================
console.log('=== SUITE 11: TRUE HIERARCHICAL SPICE/SCHEMATIC -> SREF LAYOUT (ALL PDKS) ===');
// ============================================================================
{
  const baseLib = buildDefaultSubcellLibrary();

  for (const htpl of HIERARCHICAL_SCHEMATIC_TEMPLATES) {
    const built = htpl.build(baseLib);
    const an = analyzeSchematic(built.comps, built.wires, htpl.cellName, sky130, built.subcells);
    check(`S11:${htpl.id}:DetectedHierarchical`, hasHierarchicalSubcircuits(an.spiceText));

    // A. Auto-Route mode across ALL built-in PDKs!
    for (const pdk of TECH_PRESETS) {
      const hier = generateHierarchicalSdlLayoutFromSpice(an.spiceText, pdk, true);
      check(`S11:${htpl.id}:${pdk.id}:HierBuilt`, hier !== null);
      if (!hier) continue;
      check(
        `S11:${htpl.id}:${pdk.id}:InstancesPreserved`,
        hier.instances.length === an.subcellCount,
        `insts=${hier.instances.length} vs ${an.subcellCount}`
      );
      if (htpl.id === 'ring_osc_blocks') {
        check(
          `S11:RingOsc:${pdk.id}:SharedSingleMaster`,
          Object.keys(hier.cellLibrary).length === 1 && hier.instances.length === 3,
          `masters=${Object.keys(hier.cellLibrary).length}, insts=${hier.instances.length}`
        );
      }

      const flatH = flattenHierarchy(hier.boxes, hier.labels, hier.instances, hier.cellLibrary);
      const extH = extractLayout(flatH.boxes, flatH.labels, pdk, 'en');
      check(
        `S11:${htpl.id}:${pdk.id}:ZeroDRC`,
        extH.drcViolations.length === 0,
        extH.drcViolations.slice(0, 4).map((v) => `${v.ruleCode}:${v.title}`).join(' | ')
      );
      check(
        `S11:${htpl.id}:${pdk.id}:ZeroSplitNets`,
        (extH.splitNets?.length ?? 0) === 0,
        `splits=${extH.splitNets?.map((s) => s.label).join(',')}`
      );
      check(
        `S11:${htpl.id}:${pdk.id}:ZeroShortedLabels`,
        (extH.shortedLabels?.length ?? 0) === 0,
        `shorts=${extH.shortedLabels?.map((s) => s.labels.join('/')).join(',')}`
      );

      const refM = parseSpiceReferenceNetlist(an.spiceText, pdk);
      const refP = parseSpiceReferencePassives(an.spiceText);
      const lvs = runLvsVerification(refM, extH, 'en', 12, refP, flatH.boxes, flatH.labels);
      check(
        `S11:${htpl.id}:${pdk.id}:LVS_PASS`,
        lvs.status === 'pass',
        lvs.issues.slice(0, 4).map((i) => i.title).join(' | ')
      );
      const fly = computeRatsnestFlylines(refM, flatH.boxes, extH, refP, flatH.labels);
      check(`S11:${htpl.id}:${pdk.id}:ZeroFlylines`, fly.length === 0, `fly=${fly.length}`);
    }

    // B. Manual Placement mode (`autoRoute = false`): blocks stay SREF, 0 DRC, 0 Split-Nets, clean Ratsnest!
    const hierMan = generateHierarchicalSdlLayoutFromSpice(an.spiceText, sky130, false);
    check(`S11:${htpl.id}:Manual:HierBuilt`, hierMan !== null);
    if (hierMan) {
      check(`S11:${htpl.id}:Manual:InstancesPreserved`, hierMan.instances.length === an.subcellCount);
      const flatM = flattenHierarchy(hierMan.boxes, hierMan.labels, hierMan.instances, hierMan.cellLibrary);
      const extM = extractLayout(flatM.boxes, flatM.labels, sky130, 'en');
      check(
        `S11:${htpl.id}:Manual:ZeroDRC`,
        extM.drcViolations.length === 0,
        extM.drcViolations.slice(0, 4).map((v) => `${v.ruleCode}:${v.title}`).join(' | ')
      );
      check(
        `S11:${htpl.id}:Manual:ZeroSplitNets`,
        (extM.splitNets?.length ?? 0) === 0,
        `splits=${extM.splitNets?.map((s) => s.label).join(',')}`
      );
      const refM = parseSpiceReferenceNetlist(an.spiceText, sky130);
      const refP = parseSpiceReferencePassives(an.spiceText);
      const flyM = computeRatsnestFlylines(refM, flatM.boxes, extM, refP, flatM.labels);
      check(`S11:${htpl.id}:Manual:HasInterBlockFlylines`, flyM.length > 0, `fly=${flyM.length}`);
    }
  }
}

// ============================================================================
console.log('=== SUITE 12: 3-LEVEL NESTED SREF, REMAPPED POWER PINS & PASSIVE/NMOS-ONLY SUBCKTS ===');
// ============================================================================
{
  const lib = buildDefaultSubcellLibrary();
  const inv = lib['sub_cmos_inverter'];

  // A. 3-Level nested CHIP -> STAGE_BUF -> CMOS_INVERTER
  const stageBuilt = buildHierarchicalBlockSchematic(
    [
      {
        id: 's12_ua',
        name: 'U_A',
        subcellId: inv.id,
        subcellName: inv.name,
        symbolStyle: inv.symbolStyle,
        accentColor: inv.accentColor,
        pins: inv.pins,
        pinNets: { IN: 'IN', OUT: 'MID', VDD: 'VDD', GND: 'GND' },
      },
      {
        id: 's12_ub',
        name: 'U_B',
        subcellId: inv.id,
        subcellName: inv.name,
        symbolStyle: inv.symbolStyle,
        accentColor: inv.accentColor,
        pins: inv.pins,
        pinNets: { IN: 'MID', OUT: 'OUT', VDD: 'VDD', GND: 'GND' },
      },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const stageDef = createSubcellFromSheet('STAGE_BUF', stageBuilt.comps, stageBuilt.wires, lib, {
    id: 'sub_stage_buf_s12',
    symbolStyle: 'buf',
  });
  const lib2: SchematicSubcellLibrary = { ...lib, [stageDef.id]: stageDef };
  const chipBuilt = buildHierarchicalBlockSchematic(
    [
      {
        id: 's12_s1',
        name: 'U_S1',
        subcellId: stageDef.id,
        subcellName: stageDef.name,
        symbolStyle: stageDef.symbolStyle,
        accentColor: stageDef.accentColor,
        pins: stageDef.pins,
        pinNets: { IN: 'IN', OUT: 'BUS_MID', VDD: 'VDD', GND: 'GND' },
      },
      {
        id: 's12_s2',
        name: 'U_S2',
        subcellId: stageDef.id,
        subcellName: stageDef.name,
        symbolStyle: stageDef.symbolStyle,
        accentColor: stageDef.accentColor,
        pins: stageDef.pins,
        pinNets: { IN: 'BUS_MID', OUT: 'OUT', VDD: 'VDD', GND: 'GND' },
      },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );

  const an3 = analyzeHierarchicalSchematic(chipBuilt.comps, chipBuilt.wires, 'CHIP_3LVL', sky130, lib2);
  const hier3 = generateHierarchicalSdlLayoutFromSpice(an3.spiceText, sky130, true);
  check('S12:3Level:HierBuilt', hier3 !== null);
  if (hier3) {
    check('S12:3Level:Top2Instances', hier3.instances.length === 2, `top=${hier3.instances.length}`);
    const stageMaster = Object.values(hier3.cellLibrary).find((c) => c.name === 'STAGE_BUF');
    check(
      'S12:3Level:Nested2ChildInstances',
      Boolean(stageMaster && stageMaster.instances.length === 2),
      `childInsts=${stageMaster?.instances.length}`
    );
    const flat3 = flattenHierarchy(hier3.boxes, hier3.labels, hier3.instances, hier3.cellLibrary);
    const ext3 = extractLayout(flat3.boxes, flat3.labels, sky130, 'en');
    check(
      'S12:3Level:ZeroDRC',
      ext3.drcViolations.length === 0,
      ext3.drcViolations.slice(0, 4).map((v) => `${v.ruleCode}:${v.title}`).join(' | ')
    );
    check('S12:3Level:ZeroSplitNets', (ext3.splitNets?.length ?? 0) === 0);
    check('S12:3Level:ZeroShortedLabels', (ext3.shortedLabels?.length ?? 0) === 0);
    const refM3 = parseSpiceReferenceNetlist(an3.spiceText, sky130);
    const lvs3 = runLvsVerification(refM3, ext3, 'en', 12, [], flat3.boxes, flat3.labels);
    check('S12:3Level:LVS_PASS', lvs3.status === 'pass', lvs3.issues.slice(0, 4).map((i) => i.title).join(' | '));
    const fly3 = computeRatsnestFlylines(refM3, flat3.boxes, ext3, [], flat3.labels);
    check('S12:3Level:ZeroFlylines', fly3.length === 0, `fly=${fly3.length}`);
  }

  // B. Remapped power pin (Current-Starved Inverter: U1's GND pin wired to VTAIL!)
  const starvedSpice = `
.subckt STARVED_INV IN OUT VDD GND
MP1 OUT IN VDD VDD PMOS W=8 L=2
MN1 OUT IN GND GND NMOS W=6 L=2
.ends STARVED_INV

XU1 IN OUT VDD VTAIL STARVED_INV
MN_TAIL VTAIL VBIAS GND GND NMOS W=10 L=2
`;
  const hierStarved = generateHierarchicalSdlLayoutFromSpice(starvedSpice, sky130, true);
  check('S12:RemappedGND:HierBuilt', hierStarved !== null);
  if (hierStarved) {
    check('S12:RemappedGND:HasSref', hierStarved.instances.length === 1);
    const flatS = flattenHierarchy(hierStarved.boxes, hierStarved.labels, hierStarved.instances, hierStarved.cellLibrary);
    const extS = extractLayout(flatS.boxes, flatS.labels, sky130, 'en');
    check(
      'S12:RemappedGND:ZeroDRC',
      extS.drcViolations.length === 0,
      extS.drcViolations.slice(0, 4).map((v) => `${v.ruleCode}:${v.title}`).join(' | ')
    );
    check(
      'S12:RemappedGND:ZeroShortedLabels',
      (extS.shortedLabels?.length ?? 0) === 0,
      extS.shortedLabels?.map((s) => s.labels.join('/')).join(',')
    );
    const refMS = parseSpiceReferenceNetlist(starvedSpice, sky130);
    const lvsS = runLvsVerification(refMS, extS, 'en', 12, [], flatS.boxes, flatS.labels);
    check('S12:RemappedGND:LVS_PASS', lvsS.status === 'pass', lvsS.issues.slice(0, 4).map((i) => i.title).join(' | '));
  }

  // C. Pure-Passive Subcircuit (2 cascaded RC filter stages) + NMOS-only Current Mirror subcircuit!
  const rcCascadeSpice = `
.subckt RC_STAGE IN OUT GND
R1 IN OUT 4k
C1 OUT GND 100f
.ends RC_STAGE

XU1 VIN VMID GND RC_STAGE
XU2 VMID VOUT GND RC_STAGE
`;
  const hierRc = generateHierarchicalSdlLayoutFromSpice(rcCascadeSpice, sky130, true);
  check('S12:PurePassive:HierBuilt', hierRc !== null);
  if (hierRc) {
    check('S12:PurePassive:2Instances1Master', hierRc.instances.length === 2 && Object.keys(hierRc.cellLibrary).length === 1);
    const flatR = flattenHierarchy(hierRc.boxes, hierRc.labels, hierRc.instances, hierRc.cellLibrary);
    const extR = extractLayout(flatR.boxes, flatR.labels, sky130, 'en');
    check('S12:PurePassive:ZeroDRC', extR.drcViolations.length === 0, extR.drcViolations.map((v) => v.title).join(' | '));
    const refPR = parseSpiceReferencePassives(rcCascadeSpice);
    const lvsR = runLvsVerification([], extR, 'en', 12, refPR, flatR.boxes, flatR.labels);
    check('S12:PurePassive:LVS_PASS', lvsR.status === 'pass', lvsR.issues.map((i) => i.title).join(' | '));
  }

  const mirrorPairSpice = `
.subckt CMIR_1X2 IREF IOUT GND
MN1 IREF IREF GND GND NMOS W=8 L=2
MN2 IOUT IREF GND GND NMOS W=16 L=2
.ends CMIR_1X2

XU1 IREF1 IOUT1 GND CMIR_1X2
XU2 IREF2 IOUT2 GND CMIR_1X2
`;
  const hierMir = generateHierarchicalSdlLayoutFromSpice(mirrorPairSpice, sky130, true);
  check('S12:NmosOnlyMirror:HierBuilt', hierMir !== null);
  if (hierMir) {
    const flatMir = flattenHierarchy(hierMir.boxes, hierMir.labels, hierMir.instances, hierMir.cellLibrary);
    const extMir = extractLayout(flatMir.boxes, flatMir.labels, sky130, 'en');
    check('S12:NmosOnlyMirror:ZeroDRC', extMir.drcViolations.length === 0, extMir.drcViolations.map((v) => v.title).join(' | '));
    const refMM = parseSpiceReferenceNetlist(mirrorPairSpice, sky130);
    const lvsMir = runLvsVerification(refMM, extMir, 'en', 12, [], flatMir.boxes, flatMir.labels);
    check('S12:NmosOnlyMirror:LVS_PASS', lvsMir.status === 'pass', lvsMir.issues.map((i) => i.title).join(' | '));
  }
}

// ============================================================================
console.log('=== SUITE 13: FULL ROUND-TRIP (SCH -> SREF LAYOUT -> SCH -> SREF LAYOUT) & DIFF ZERO-DUP ===');
// ============================================================================
{
  const lib = buildDefaultSubcellLibrary();
  const ring = HIERARCHICAL_SCHEMATIC_TEMPLATES[0].build(lib);
  const an1 = analyzeSchematic(ring.comps, ring.wires, 'RING_ROUNDTRIP', sky130, ring.subcells);
  const lay1 = generateHierarchicalSdlLayoutFromSpice(an1.spiceText, sky130, true)!;
  const flat1 = flattenHierarchy(lay1.boxes, lay1.labels, lay1.instances, lay1.cellLibrary);
  const ext1 = extractLayout(flat1.boxes, flat1.labels, sky130, 'en');

  // 1. diffLayoutAgainstSchematic MUST see ZERO missing/extra devices when schematic uses subcells!
  const diff = diffLayoutAgainstSchematic(
    ext1.mosfets,
    ring.comps,
    ext1.passives ?? [],
    an1.mosPinNets,
    ring.subcells
  );
  check(
    'S13:DiffHierarchicalZeroDup',
    !diff.hasDeviceDiff && diff.totalAddedSymbolCount === 0 && diff.removedCompIds.length === 0,
    `hasDiff=${diff.hasDeviceDiff}, added=${diff.totalAddedSymbolCount}, removed=${diff.removedCompIds.length}`
  );

  // 2. Layout SREF -> Hierarchical Schematic -> LVS PASS -> Re-Push to SREF Layout!
  const schRebuilt = buildHierarchicalSchematicFromLayoutSrefs(
    lay1.boxes,
    lay1.labels,
    lay1.instances,
    lay1.cellLibrary,
    ext1,
    sky130,
    {}
  );
  check('S13:RoundTrip:Rebuilt3Blocks', schRebuilt.blockCount === 3, `blocks=${schRebuilt.blockCount}`);
  const an2 = analyzeHierarchicalSchematic(
    schRebuilt.comps,
    schRebuilt.wires,
    'RING_ROUNDTRIP',
    sky130,
    schRebuilt.subcells
  );
  check('S13:RoundTrip:RebuiltErcClean', an2.ercWarnings.length === 0, an2.ercWarnings.map((w) => w.message).join('; '));
  const lvsSchVsLay = runLvsVerification(
    parseSpiceReferenceNetlist(an2.spiceText, sky130),
    ext1,
    'en',
    12,
    [],
    flat1.boxes,
    flat1.labels
  );
  check('S13:RoundTrip:SchVsLay_LVS_PASS', lvsSchVsLay.status === 'pass', lvsSchVsLay.issues.map((i) => i.title).join(' | '));

  const lay2 = generateHierarchicalSdlLayoutFromSpice(an2.spiceText, sky130, true)!;
  check('S13:RoundTrip:RePush3Srefs', lay2 !== null && lay2.instances.length === 3);
  if (lay2) {
    const flat2 = flattenHierarchy(lay2.boxes, lay2.labels, lay2.instances, lay2.cellLibrary);
    const ext2 = extractLayout(flat2.boxes, flat2.labels, sky130, 'en');
    check('S13:RoundTrip:RePushZeroDRC', ext2.drcViolations.length === 0);
    const lvs2 = runLvsVerification(
      parseSpiceReferenceNetlist(an2.spiceText, sky130),
      ext2,
      'en',
      12,
      [],
      flat2.boxes,
      flat2.labels
    );
    check('S13:RoundTrip:RePush_LVS_PASS', lvs2.status === 'pass', lvs2.issues.map((i) => i.title).join(' | '));
  }
}

// ============================================================================
console.log('=== SUITE 14: NON-DESTRUCTIVE HIERARCHICAL ECO SYNC ===');
// ============================================================================
{
  const spice2Inv = `
.subckt MY_INV IN OUT VDD GND
MP1 OUT IN VDD VDD PMOS W=8 L=2
MN1 OUT IN GND GND NMOS W=6 L=2
.ends MY_INV

XU1 IN MID VDD GND MY_INV
XU2 MID OUT VDD GND MY_INV
`;
  const baseLay = generateHierarchicalSdlLayoutFromSpice(spice2Inv, sky130, true)!;
  // Add a custom hand-drawn marker metal strip to verify ECO preserves existing top-level boxes!
  const userWire: LayoutBox = { id: 'user-metal-keep', layer: 'metal3', x1: -20, y1: 0, x2: -14, y2: 12 };
  const startBoxes = [...baseLay.boxes, userWire];

  // ECO 1: Add U3 instance of MY_INV -> MUST stay SREF reusing the SAME master!
  const spice3Inv = spice2Inv + '\nXU3 OUT OUT2 VDD GND MY_INV\n';
  const eco1 = syncHierarchicalSchematicToLayoutEco(
    startBoxes,
    baseLay.labels,
    baseLay.instances,
    baseLay.cellLibrary,
    spice3Inv,
    sky130
  )!;
  check('S14:EcoAddU3:Succeeded', eco1 !== null);
  check('S14:EcoAddU3:Added1Sref', eco1.addedInstanceCount === 1 && eco1.instances.length === 3);
  check('S14:EcoAddU3:ReusedSingleMaster', Object.keys(eco1.cellLibrary).length === 1);
  check('S14:EcoAddU3:PreservedUserWire', eco1.boxes.some((b) => b.id === 'user-metal-keep'));
  const flatEco1 = flattenHierarchy(eco1.boxes, eco1.labels, eco1.instances, eco1.cellLibrary);
  const extEco1 = extractLayout(flatEco1.boxes, flatEco1.labels, sky130, 'en');
  check('S14:EcoAddU3:ZeroDRC', extEco1.drcViolations.length === 0, extEco1.drcViolations.map((v) => v.title).join(' | '));
  check('S14:EcoAddU3:6MosfetsTotal', extEco1.mosfets.length === 6, `got ${extEco1.mosfets.length}`);

  // ECO 2: Widen MY_INV PMOS from W=8 -> W=16 -> updates shared master across ALL 3 instances!
  const spiceWiden = spice3Inv.replace('W=8', 'W=16');
  const eco2 = syncHierarchicalSchematicToLayoutEco(
    eco1.boxes,
    eco1.labels,
    eco1.instances,
    eco1.cellLibrary,
    spiceWiden,
    sky130
  )!;
  check('S14:EcoWidenMaster:Updated1Master', eco2.updatedMasterCount === 1 && eco2.instances.length === 3);
  const flatEco2 = flattenHierarchy(eco2.boxes, eco2.labels, eco2.instances, eco2.cellLibrary);
  const extEco2 = extractLayout(flatEco2.boxes, flatEco2.labels, sky130, 'en');
  const pmosWs = extEco2.mosfets.filter((m) => m.type === 'pmos').map((m) => m.wLambda);
  check('S14:EcoWidenMaster:All3PmosW16', pmosWs.length === 3 && pmosWs.every((w) => w === 16), JSON.stringify(pmosWs));

  // ECO 3: Remove U2 + Add loose top-level resistor RL!
  const spiceRmAddR = `
.subckt MY_INV IN OUT VDD GND
MP1 OUT IN VDD VDD PMOS W=16 L=2
MN1 OUT IN GND GND NMOS W=6 L=2
.ends MY_INV

XU1 IN MID VDD GND MY_INV
XU3 OUT OUT2 VDD GND MY_INV
RL OUT2 GND 5k
`;
  const eco3 = syncHierarchicalSchematicToLayoutEco(
    eco2.boxes,
    eco2.labels,
    eco2.instances,
    eco2.cellLibrary,
    spiceRmAddR,
    sky130
  )!;
  check(
    'S14:EcoRemoveU2AddR:Counts',
    eco3.removedInstanceCount === 1 && eco3.instances.length === 2 && eco3.addedPassiveCount === 1,
    `rm=${eco3.removedInstanceCount}, insts=${eco3.instances.length}, addP=${eco3.addedPassiveCount}`
  );
  const flatEco3 = flattenHierarchy(eco3.boxes, eco3.labels, eco3.instances, eco3.cellLibrary);
  const extEco3 = extractLayout(flatEco3.boxes, flatEco3.labels, sky130, 'en');
  check('S14:EcoRemoveU2AddR:4Mos1Res', extEco3.mosfets.length === 4 && (extEco3.passives?.length ?? 0) === 1);
  check('S14:EcoRemoveU2AddR:ZeroDRC', extEco3.drcViolations.length === 0, extEco3.drcViolations.map((v) => v.title).join(' | '));
}

// ============================================================================
console.log('=== SUITE 15: SUBCIRCUIT PIN-INTEGRITY TORTURE SUITE (ALL 7 ROOT CAUSES) ===');
// ============================================================================
{
  const invTpl = SCHEMATIC_TEMPLATES.find((t) => t.id === 'inv')!;

  // 1. Marquee selection including ALL components (MP1, MN1, port_in IN, port_out OUT, VDD, GND)!
  const allIds = invTpl.comps.map((c) => c.id);
  const prevPins = previewSelectionSubcellPins(allIds, invTpl.comps, invTpl.wires, {});
  const prevNames = prevPins.map((p) => p.name).sort();
  check(
    'S15:MarqueeAll:PreviewHasAll4Pins',
    JSON.stringify(prevNames) === JSON.stringify(['GND', 'IN', 'OUT', 'VDD']),
    JSON.stringify(prevNames)
  );
  const extAll = extractSelectionIntoSubcell('MARQUEE_INV', allIds, invTpl.comps, invTpl.wires, {});
  check('S15:MarqueeAll:ExtractOk', extAll !== null);
  if (extAll) {
    const subNames = extAll.newSubcell.pins.map((p) => p.name).sort();
    check(
      'S15:MarqueeAll:SubcellHasAll4Pins',
      JSON.stringify(subNames) === JSON.stringify(['GND', 'IN', 'OUT', 'VDD']),
      JSON.stringify(subNames)
    );
    check(
      'S15:MarqueeAll:ParentKeptPortInAndOut',
      extAll.nextComps.some((c) => c.kind === 'port_in' && c.name === 'IN') &&
        extAll.nextComps.some((c) => c.kind === 'port_out' && c.name === 'OUT')
    );
    const anM = analyzeHierarchicalSchematic(extAll.nextComps, extAll.nextWires, 'TOP_M', sky130, extAll.nextSubcells);
    check('S15:MarqueeAll:ZeroERC', anM.ercWarnings.length === 0, anM.ercWarnings.map((w) => w.message).join('; '));
    const hierM = generateHierarchicalSdlLayoutFromSpice(anM.spiceText, sky130, true)!;
    const flatM = flattenHierarchy(hierM.boxes, hierM.labels, hierM.instances, hierM.cellLibrary);
    const extLayM = extractLayout(flatM.boxes, flatM.labels, sky130, 'en');
    const lvsM = runLvsVerification(parseSpiceReferenceNetlist(anM.spiceText, sky130), extLayM, 'en', 12, [], flatM.boxes, flatM.labels);
    check('S15:MarqueeAll:HierSDL_LVS_PASS', lvsM.status === 'pass' && extLayM.drcViolations.length === 0);
  }

  // 2. Wire carrying BOTH a `net_label` ("DRAIN_NODE") AND a `port_out` ("OUT"): Port MUST win!
  const dualLabelComps: SchematicComp[] = [
    ...JSON.parse(JSON.stringify(invTpl.comps)),
    { id: 'c_lbl_clash', kind: 'net_label', name: 'DRAIN_NODE', x: 420, y: 240, rot90: 0, flipX: false },
  ];
  const dualConn = extractSheetConnectivity(dualLabelComps, invTpl.wires, {});
  check(
    'S15:PortBeatsNetLabel:NetIsOUT',
    dualConn.nodeNetMap.get('360,240') === 'OUT',
    `got ${dualConn.nodeNetMap.get('360,240')}`
  );
  const dualSub = createSubcellFromSheet('DUAL_LBL_INV', dualLabelComps, invTpl.wires, {});
  const dualLib: SchematicSubcellLibrary = { [dualSub.id]: dualSub };
  const dualTop = buildHierarchicalBlockSchematic(
    [
      {
        id: 'du1',
        name: 'U1',
        subcellId: dualSub.id,
        subcellName: dualSub.name,
        symbolStyle: 'inv',
        pins: dualSub.pins,
        pinNets: { IN: 'A', OUT: 'Y', VDD: 'VDD', GND: 'GND' },
      },
    ],
    [],
    [],
    ['A'],
    ['Y']
  );
  const anDual = analyzeHierarchicalSchematic(dualTop.comps, dualTop.wires, 'DUAL_TOP', sky130, dualLib);
  check(
    'S15:PortBeatsNetLabel:SubcktBodyUsesOUT',
    anDual.spiceText.includes('MP1 OUT IN VDD VDD') && anDual.spiceText.includes('MN1 OUT IN GND GND'),
    anDual.spiceText
  );

  // 3. VSS / VCC / Spaced / Signed port names ("IN 1", "V+", "V-", "VSS", "VCC")
  const weirdComps: SchematicComp[] = [
    { id: 'wp1', kind: 'port_in', name: 'IN 1', x: 100, y: 160, rot90: 0, flipX: false },
    { id: 'wp2', kind: 'port_in', name: 'V+', x: 100, y: 240, rot90: 0, flipX: false },
    { id: 'wp3', kind: 'port_out', name: 'V-', x: 520, y: 200, rot90: 0, flipX: false },
    { id: 'wp4', kind: 'port_in', name: 'VCC', x: 300, y: 60, rot90: 0, flipX: false },
    { id: 'wp5', kind: 'port_in', name: 'VSS', x: 300, y: 360, rot90: 0, flipX: false },
    { id: 'wm1', kind: 'pmos', name: 'MP1', x: 300, y: 140, rot90: 0, flipX: false, wLambda: 8, lLambda: 2, bulkNet: 'VCC' },
    { id: 'wm2', kind: 'nmos', name: 'MN1', x: 300, y: 260, rot90: 0, flipX: false, wLambda: 6, lLambda: 2, bulkNet: 'VSS' },
  ];
  const weirdWires: SchematicWire[] = [
    { id: 'ww1', points: [{ x: 140, y: 160 }, { x: 260, y: 140 }] },
    { id: 'ww1a', points: [{ x: 140, y: 160 }, { x: 200, y: 160 }, { x: 200, y: 140 }, { x: 260, y: 140 }] },
    { id: 'ww2', points: [{ x: 140, y: 240 }, { x: 200, y: 240 }, { x: 200, y: 260 }, { x: 260, y: 260 }] },
    { id: 'ww3', points: [{ x: 300, y: 180 }, { x: 300, y: 220 }] },
    { id: 'ww4', points: [{ x: 300, y: 200 }, { x: 480, y: 200 }] },
    { id: 'ww5', points: [{ x: 340, y: 60 }, { x: 340, y: 100 }, { x: 300, y: 100 }] },
    { id: 'ww6', points: [{ x: 340, y: 360 }, { x: 340, y: 300 }, { x: 300, y: 300 }] },
  ];
  const weirdSub = createSubcellFromSheet('WEIRD_PORTS', weirdComps, weirdWires, {});
  const wPinNames = weirdSub.pins.map((p) => p.name).sort();
  check(
    'S15:WeirdPorts:CanonicalUniquePins',
    JSON.stringify(wPinNames) === JSON.stringify(['GND', 'IN_1', 'VDD', 'V_N', 'V_P']),
    JSON.stringify(wPinNames)
  );

  // 4. Mixed port_in/port_out + dangling named net_label (VBIAS) while keeping internal driven net (TAIL) hidden!
  const otaTpl = SCHEMATIC_TEMPLATES.find((t) => t.id === 'ota5t')!;
  const mixedOtaComps: SchematicComp[] = (JSON.parse(JSON.stringify(otaTpl.comps)) as SchematicComp[]).map((c) =>
    c.id === 'c_vb' ? { ...c, kind: 'net_label', x: c.x + 40 } : c
  );
  mixedOtaComps.push({ id: 'c_tail_lbl', kind: 'net_label', name: 'TAIL', x: 400, y: 340, rot90: 0, flipX: false });
  const mixedPins = inferSubcellPinsFromSchematic(mixedOtaComps, otaTpl.wires, {}).map((p) => p.name);
  check(
    'S15:MixedPortAndLabel:ExposesVbiasHidesTail',
    mixedPins.includes('VBIAS') && !mixedPins.includes('TAIL') && mixedPins.includes('VIP') && mixedPins.includes('VOUT'),
    JSON.stringify(mixedPins)
  );

  // 5. Nested subcell-only sheet (NO bare PMOS/NMOS, NO vdd/gnd symbols) STILL infers VDD & GND!
  const baseLib = buildDefaultSubcellLibrary();
  const invDef = baseLib['sub_cmos_inverter'];
  const childOnlyComps: SchematicComp[] = [
    makeSubcellInstanceComp(invDef, 'U1', 300, 200),
    { id: 'co_in', kind: 'port_in', name: 'A', x: 160, y: 200, rot90: 0, flipX: false },
    { id: 'co_out', kind: 'port_out', name: 'Y', x: 440, y: 200, rot90: 0, flipX: false },
  ];
  const childOnlyWires: SchematicWire[] = [
    { id: 'cow1', points: [{ x: 200, y: 200 }, { x: 240, y: 200 }] },
    { id: 'cow2', points: [{ x: 360, y: 200 }, { x: 400, y: 200 }] },
  ];
  const childOnlyPins = inferSubcellPinsFromSchematic(childOnlyComps, childOnlyWires, baseLib).map((p) => p.name);
  check(
    'S15:NestedSubcellOnly:InfersVddAndGnd',
    childOnlyPins.includes('VDD') && childOnlyPins.includes('GND') && childOnlyPins.includes('A') && childOnlyPins.includes('Y'),
    JSON.stringify(childOnlyPins)
  );

  // 6. Master pin edit -> Parent wire re-attachment preserves connectivity when pins shift!
  const parentSheet = buildHierarchicalBlockSchematic(
    [
      {
        id: 'p_u1',
        name: 'U1',
        subcellId: invDef.id,
        subcellName: invDef.name,
        symbolStyle: 'ic_block',
        pins: invDef.pins,
        pinNets: { IN: 'SIG_IN', OUT: 'SIG_OUT', VDD: 'VDD', GND: 'GND' },
      },
    ],
    [],
    [],
    ['SIG_IN'],
    ['SIG_OUT']
  );
  const editedInvComps: SchematicComp[] = [
    ...invDef.comps,
    { id: 'add_en', kind: 'port_in', name: 'EN', x: 160, y: 120, rot90: 0, flipX: false },
    { id: 'add_rst', kind: 'port_in', name: 'RST', x: 160, y: 360, rot90: 0, flipX: false },
  ];
  const syncedMaster = updateMasterSubcellAndSync(
    invDef.id,
    editedInvComps,
    invDef.wires,
    parentSheet.comps,
    baseLib
  );
  const reattached = reattachParentSheetAfterMasterSync(
    parentSheet.comps,
    syncedMaster.nextTopComps,
    parentSheet.wires,
    baseLib,
    syncedMaster.nextSubcells
  );
  const anRe = analyzeHierarchicalSchematic(
    reattached.comps,
    reattached.wires,
    'REATTACH_TOP',
    sky130,
    syncedMaster.nextSubcells
  );
  const u1PinNets = anRe.subcellPinNets.get('p_u1');
  check(
    'S15:MasterPinShift:WiresStayAttached',
    Boolean(
      u1PinNets &&
        u1PinNets.IN === 'SIG_IN' &&
        u1PinNets.OUT === 'SIG_OUT' &&
        u1PinNets.VDD === 'VDD' &&
        u1PinNets.GND === 'GND'
    ),
    JSON.stringify(u1PinNets)
  );

  // 7. Custom pin side overrides preserved across master edits!
  const customSub = createSubcellFromSheet('CUSTOM_SIDE_INV', invTpl.comps, invTpl.wires, {}, {
    customPins: [
      { name: 'IN', side: 'top', role: 'in' },
      { name: 'OUT', side: 'bottom', role: 'out' },
      { name: 'VDD', side: 'left', role: 'power' },
      { name: 'GND', side: 'right', role: 'ground' },
    ],
  });
  const customLib: SchematicSubcellLibrary = { [customSub.id]: customSub };
  const afterMasterEdit = updateMasterSubcellAndSync(
    customSub.id,
    customSub.comps,
    customSub.wires,
    [],
    customLib
  );
  const preservedInSide = afterMasterEdit.nextSubcells[customSub.id].pins.find((p) => p.name === 'IN')?.side;
  const preservedOutSide = afterMasterEdit.nextSubcells[customSub.id].pins.find((p) => p.name === 'OUT')?.side;
  check(
    'S15:CustomPinSidesPreserved',
    preservedInSide === 'top' && preservedOutSide === 'bottom',
    `IN=${preservedInSide}, OUT=${preservedOutSide}`
  );
}

// ============================================================================
console.log('=== SUITE 16: 30-SEED STOCHASTIC HIERARCHICAL SREF LAYOUT FUZZER ===');
// ============================================================================
{
  const baseLib = buildDefaultSubcellLibrary();
  const inv = baseLib['sub_cmos_inverter'];
  const nand = baseLib['sub_cmos_nand2'];
  const nor = baseLib['sub_cmos_nor2'];
  const ota = baseLib['sub_ota_5t'];

  const dblSnap = buildHierarchicalBlockSchematic(
    [
      { id: 'd1', name: 'U1', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', pins: inv.pins, pinNets: { IN: 'IN', OUT: 'MID', VDD: 'VDD', GND: 'GND' } },
      { id: 'd2', name: 'U2', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', pins: inv.pins, pinNets: { IN: 'MID', OUT: 'OUT', VDD: 'VDD', GND: 'GND' } },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const dblDef = createSubcellFromSheet('DOUBLE_INV', dblSnap.comps, dblSnap.wires, baseLib, { id: 'sub_double_inv_s16', symbolStyle: 'buf' });
  const fuzzLib: SchematicSubcellLibrary = { ...baseLib, [dblDef.id]: dblDef };

  for (let seed = 1; seed <= 30; seed++) {
    const rng = makeRng(seed * 104729 + 31);
    const nBlocks = 2 + Math.floor(rng() * 3);
    const blocks: Parameters<typeof buildHierarchicalBlockSchematic>[0] = [];
    const extInputs = new Set<string>(['IN0']);
    let curNet = 'IN0';

    for (let i = 0; i < nBlocks; i++) {
      const pick = Math.floor(rng() * 5);
      const nextNet = i === nBlocks - 1 ? 'OUT' : `NET_${i + 1}`;
      if (pick === 0) {
        blocks.push({ id: `hf_${seed}_${i}`, name: `U${i + 1}`, subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', pins: inv.pins, pinNets: { IN: curNet, OUT: nextNet, VDD: 'VDD', GND: 'GND' } });
      } else if (pick === 1) {
        const bIn = `IN_B${i}`;
        extInputs.add(bIn);
        blocks.push({ id: `hf_${seed}_${i}`, name: `U${i + 1}`, subcellId: nand.id, subcellName: nand.name, symbolStyle: 'nand', pins: nand.pins, pinNets: { A: curNet, B: bIn, OUT: nextNet, VDD: 'VDD', GND: 'GND' } });
      } else if (pick === 2) {
        const bIn = `IN_B${i}`;
        extInputs.add(bIn);
        blocks.push({ id: `hf_${seed}_${i}`, name: `U${i + 1}`, subcellId: nor.id, subcellName: nor.name, symbolStyle: 'nor', pins: nor.pins, pinNets: { A: curNet, B: bIn, OUT: nextNet, VDD: 'VDD', GND: 'GND' } });
      } else if (pick === 3) {
        blocks.push({ id: `hf_${seed}_${i}`, name: `U${i + 1}`, subcellId: dblDef.id, subcellName: dblDef.name, symbolStyle: 'buf', pins: dblDef.pins, pinNets: { IN: curNet, OUT: nextNet, VDD: 'VDD', GND: 'GND' } });
      } else {
        const vin = `VIN_${i}`;
        const vb = `VBIAS_${i}`;
        extInputs.add(vin);
        extInputs.add(vb);
        blocks.push({ id: `hf_${seed}_${i}`, name: `U${i + 1}`, subcellId: ota.id, subcellName: ota.name, symbolStyle: 'opamp', pins: ota.pins, pinNets: { VIP: curNet, VIN: vin, VBIAS: vb, VOUT: nextNet, VDD: 'VDD', GND: 'GND' } });
      }
      curNet = nextNet;
    }

    const topPassives: Parameters<typeof buildHierarchicalBlockSchematic>[2] = [];
    if (rng() > 0.45) {
      topPassives.push({
        id: `CL${seed}`,
        kind: 'cap',
        topology: 'mim',
        netA: 'OUT',
        netB: 'GND',
        value: 100e-15,
        valueText: '100f',
        bbox: { x1: 0, y1: 0, x2: 10, y2: 10 },
      });
    }

    const built = buildHierarchicalBlockSchematic(blocks, [], topPassives, Array.from(extInputs), ['OUT']);
    const an = analyzeHierarchicalSchematic(built.comps, built.wires, `HFUZZ_${seed}`, sky130, fuzzLib);
    const hier = generateHierarchicalSdlLayoutFromSpice(an.spiceText, sky130, true);
    check(`S16:Seed${seed}:HierBuilt`, hier !== null && hier.instances.length === nBlocks);
    if (!hier) continue;
    const flatH = flattenHierarchy(hier.boxes, hier.labels, hier.instances, hier.cellLibrary);
    const extH = extractLayout(flatH.boxes, flatH.labels, sky130, 'en');
    check(
      `S16:Seed${seed}:ZeroDRC`,
      extH.drcViolations.length === 0,
      extH.drcViolations.slice(0, 3).map((v) => `${v.ruleCode}:${v.title}`).join(' | ')
    );
    check(`S16:Seed${seed}:ZeroSplitNets`, (extH.splitNets?.length ?? 0) === 0);
    const refM = parseSpiceReferenceNetlist(an.spiceText, sky130);
    const refP = parseSpiceReferencePassives(an.spiceText);
    const lvsH = runLvsVerification(refM, extH, 'en', 12, refP, flatH.boxes, flatH.labels);
    check(`S16:Seed${seed}:LVS_PASS`, lvsH.status === 'pass', lvsH.issues.slice(0, 3).map((i) => i.title).join(' | '));
    const flyH = computeRatsnestFlylines(refM, flatH.boxes, extH, refP, flatH.labels);
    check(`S16:Seed${seed}:ZeroFlylines`, flyH.length === 0, `fly=${flyH.length}`);
  }
}

// ============================================================================
console.log('=== SUITE 17: LAYOUT MAKE-SUBCELL / PARTIAL-SUBCELL / FLATTEN <-> SCHEMATIC SYNC ===');
// ============================================================================
{
  const aoi21Spice = `
* Auto-Synthesized Golden Reference SPICE — SYNTH_AOI21
M1 N_INT_1 A VDD VDD PMOS W=8 L=2
M2 N_INT_1 B VDD VDD PMOS W=8 L=2
M3 U1_NSER A GND GND NMOS W=6 L=2
M4 N_INT_1 B U1_NSER GND NMOS W=6 L=2
M5 N_INT_2 N_INT_1 VDD VDD PMOS W=8 L=2
M6 N_INT_2 N_INT_1 GND GND NMOS W=6 L=2
M7 U3_PSER C VDD VDD PMOS W=8 L=2
M8 Y N_INT_2 U3_PSER VDD PMOS W=8 L=2
M9 Y C GND GND NMOS W=6 L=2
M10 Y N_INT_2 GND GND NMOS W=6 L=2
`;
  const aoiRefM = parseSpiceReferenceNetlist(aoi21Spice, sky130);
  const flatSdl = generateSdlLayoutFromNetlist(aoiRefM, sky130, true);
  const flatExt = extractLayout(flatSdl.boxes, flatSdl.labels, sky130, 'en');
  check('S17:AOI21:FlatSdlZeroDRC', flatExt.drcViolations.length === 0, `drc=${flatExt.drcViolations.length}`);
  check('S17:AOI21:Flat10Mos', flatExt.mosfets.length === 10, `mos=${flatExt.mosfets.length}`);

  // A. Full-Circuit `Make Subcell` (exact repro of user screenshot!)
  const made = createHierarchicalCellFromSelection(
    flatSdl.boxes,
    flatSdl.labels,
    [],
    flatSdl.boxes.map((b) => b.id),
    'MY_SUBCELL',
    {}
  );
  check('S17:FullMakeSubcell:Created', made !== null);
  if (made) {
    // 1. Old flat 10-MOS schematic vs new 1-SREF Layout MUST flag hierarchy mismatch!
    const oldFlatSch = buildHierarchicalBlockSchematic([], flatExt.mosfets, [], ['A', 'B', 'C'], ['Y']);
    const mismatchBefore = detectLayoutSchematicHierarchyMismatch(
      made.nextInstances,
      made.nextLibrary,
      oldFlatSch.comps,
      {}
    );
    check(
      'S17:FullMakeSubcell:DetectsFlatVsHierMismatch',
      mismatchBefore.mismatch && mismatchBefore.layoutBlockCount === 1 && mismatchBefore.schBlockCount === 0,
      `mismatch=${mismatchBefore.mismatch} lay=${mismatchBefore.layoutBlockCount} sch=${mismatchBefore.schBlockCount}`
    );

    // 2. Sync Layout SREF -> Hierarchical Schematic
    const flatWrapped = flattenHierarchy(made.nextBoxes, made.nextLabels, made.nextInstances, made.nextLibrary);
    const extWrapped = extractLayout(flatWrapped.boxes, flatWrapped.labels, sky130, 'en');
    check('S17:FullMakeSubcell:WrappedZeroDRC', extWrapped.drcViolations.length === 0);

    const hierSch = buildHierarchicalSchematicFromLayoutSrefs(
      made.nextBoxes,
      made.nextLabels,
      made.nextInstances,
      made.nextLibrary,
      extWrapped,
      sky130,
      buildDefaultSubcellLibrary()
    );
    check('S17:FullMakeSubcell:Built1Block', hierSch.blockCount === 1, `blocks=${hierSch.blockCount}`);

    const mySubDef = Object.values(hierSch.subcells).find((s) => s.name === 'MY_SUBCELL');
    check('S17:FullMakeSubcell:MasterCreated', Boolean(mySubDef));
    const pinNames = (mySubDef?.pins ?? []).map((p) => p.name).sort();
    check(
      'S17:FullMakeSubcell:CleanExternalPinsOnly',
      JSON.stringify(pinNames) === JSON.stringify(['A', 'B', 'C', 'GND', 'VDD', 'Y']),
      `pins=${pinNames.join(',')}`
    );

    const topPortNames = hierSch.comps
      .filter((c) => c.kind === 'port_in' || c.kind === 'port_out')
      .map((c) => c.name)
      .sort();
    check(
      'S17:FullMakeSubcell:CleanTopPortsNoColonPrefix',
      JSON.stringify(topPortNames) === JSON.stringify(['A', 'B', 'C', 'Y']),
      `topPorts=${topPortNames.join(',')}`
    );

    const anHier = analyzeHierarchicalSchematic(
      hierSch.comps,
      hierSch.wires,
      'SYNTH_AOI21',
      sky130,
      hierSch.subcells
    );
    check('S17:FullMakeSubcell:HasHierarchy', anHier.hasHierarchy && /\.subckt\s+MY_SUBCELL\b/i.test(anHier.spiceText));
    check(
      'S17:FullMakeSubcell:ZeroERC',
      anHier.ercWarnings.length === 0,
      anHier.ercWarnings.map((w) => w.messageEn).join(' | ')
    );
    check('S17:FullMakeSubcell:Flat10MosPreserved', anHier.mosCount === 10, `mos=${anHier.mosCount}`);

    // 3. Hierarchy mismatch MUST now be false!
    const mismatchAfter = detectLayoutSchematicHierarchyMismatch(
      made.nextInstances,
      made.nextLibrary,
      hierSch.comps,
      hierSch.subcells
    );
    check('S17:FullMakeSubcell:AlignedAfterSync', !mismatchAfter.mismatch);

    // 4. LVS MUST PASS between clean top-level hierarchical schematic (`A,B,C,Y`) and wrapped Layout (`I_MY_SUBCELL_0:A`...)!
    const refM = parseSpiceReferenceNetlist(anHier.flatSpiceText, sky130);
    const lvsWrapped = runLvsVerification(refM, extWrapped, 'en', 12, [], flatWrapped.boxes, flatWrapped.labels);
    check(
      'S17:FullMakeSubcell:LVS_PASS',
      lvsWrapped.status === 'pass',
      lvsWrapped.issues.slice(0, 4).map((i) => i.title).join(' | ')
    );
    const flyWrapped = computeRatsnestFlylines(refM, flatWrapped.boxes, extWrapped, [], flatWrapped.labels);
    check('S17:FullMakeSubcell:ZeroFlylines', flyWrapped.length === 0, `fly=${flyWrapped.length}`);

    // 5. Add a 2nd `MY_SUBCELL` block in Schematic and ECO back to Layout -> reuses user's exact Layout master!
    if (mySubDef) {
      const blk2 = makeSubcellInstanceComp(mySubDef, 'U_MY_2', 900, 320);
      const comps2 = [...hierSch.comps, blk2];
      const an2 = analyzeHierarchicalSchematic(comps2, hierSch.wires, 'SYNTH_AOI21', sky130, hierSch.subcells);
      const eco2 = syncHierarchicalSchematicToLayoutEco(
        made.nextBoxes,
        made.nextLabels,
        made.nextInstances,
        made.nextLibrary,
        an2.spiceText,
        sky130
      );
      check('S17:EcoAddSecondInstance:Applied', eco2 !== null && eco2.addedInstanceCount === 1);
      if (eco2) {
        check(
          'S17:EcoAddSecondInstance:ReusesSingleMaster',
          eco2.instances.length === 2 &&
            eco2.instances[0].cellId === eco2.instances[1].cellId &&
            eco2.instances[0].cellId === made.createdCell.id,
          `insts=${eco2.instances.length}, ids=${eco2.instances.map((i) => i.cellId).join(',')}`
        );
        const flatEco2 = flattenHierarchy(eco2.boxes, eco2.labels, eco2.instances, eco2.cellLibrary);
        const extEco2 = extractLayout(flatEco2.boxes, flatEco2.labels, sky130, 'en');
        check(
          'S17:EcoAddSecondInstance:ZeroDRC',
          extEco2.drcViolations.length === 0,
          extEco2.drcViolations.slice(0, 3).map((v) => v.title).join(' | ')
        );

        // 6. Make Unique on 2nd instance -> MUST trigger hierarchy mismatch against 2x MY_SUBCELL Schematic!
        const uniq = makeInstanceUnique(eco2.instances, eco2.instances[1].id, eco2.cellLibrary);
        check('S17:MakeUnique:Cloned', uniq !== null);
        if (uniq) {
          const uniqMismatch = detectLayoutSchematicHierarchyMismatch(
            uniq.nextInstances,
            uniq.nextLibrary,
            comps2,
            hierSch.subcells
          );
          check(
            'S17:MakeUnique:DetectsMasterDivergence',
            uniqMismatch.mismatch,
            `lay=${uniqMismatch.layoutMasters.join(',')} sch=${uniqMismatch.schMasters.join(',')}`
          );
        }
      }
    }

    // 7. Flatten `I_MY_SUBCELL_0` back to flat -> MUST trigger hierarchy mismatch against 1-block Schematic!
    const flattened = flattenSingleInstance(
      made.nextBoxes,
      made.nextLabels,
      made.nextInstances,
      made.createdInstance.id,
      made.nextLibrary
    );
    check('S17:Flatten:Succeeded', flattened !== null && flattened.nextInstances.length === 0);
    if (flattened) {
      const flatMismatch = detectLayoutSchematicHierarchyMismatch(
        flattened.nextInstances,
        made.nextLibrary,
        hierSch.comps,
        hierSch.subcells
      );
      check(
        'S17:Flatten:DetectsHierToFlatMismatch',
        flatMismatch.mismatch && flatMismatch.layoutBlockCount === 0 && flatMismatch.schBlockCount === 1
      );
    }
  }

  // B. Partial `Make Subcell` (select ONLY left half of AOI21 boxes -> 1 SREF + loose MOSFETs wired across boundary!)
  const allBoxX = flatSdl.boxes.map((b) => (b.x1 + b.x2) / 2);
  const midX = (Math.min(...allBoxX) + Math.max(...allBoxX)) / 2;
  // Pick a clean subset: all boxes whose center is left of midX (exclude global full-width VDD/GND metal1 rails so boundary splits cleanly)
  const partialSelIds = flatSdl.boxes
    .filter((b) => Math.max(b.x1, b.x2) <= midX + 2)
    .map((b) => b.id);
  const partialMade = createHierarchicalCellFromSelection(
    flatSdl.boxes,
    flatSdl.labels,
    [],
    partialSelIds,
    'PARTIAL_STAGE',
    {}
  );
  check('S17:PartialMakeSubcell:Created', partialMade !== null);
  if (partialMade) {
    const flatPart = flattenHierarchy(
      partialMade.nextBoxes,
      partialMade.nextLabels,
      partialMade.nextInstances,
      partialMade.nextLibrary
    );
    const extPart = extractLayout(flatPart.boxes, flatPart.labels, sky130, 'en');
    check('S17:PartialMakeSubcell:Preserves10Mos', extPart.mosfets.length === 10, `mos=${extPart.mosfets.length}`);
    const partSch = buildHierarchicalSchematicFromLayoutSrefs(
      partialMade.nextBoxes,
      partialMade.nextLabels,
      partialMade.nextInstances,
      partialMade.nextLibrary,
      extPart,
      sky130,
      buildDefaultSubcellLibrary()
    );
    check('S17:PartialMakeSubcell:Built1Block', partSch.blockCount === 1, `blocks=${partSch.blockCount}`);
    const partAn = analyzeHierarchicalSchematic(
      partSch.comps,
      partSch.wires,
      'PARTIAL_TOP',
      sky130,
      partSch.subcells
    );
    check('S17:PartialMakeSubcell:Flat10Mos', partAn.mosCount === 10, `mos=${partAn.mosCount}`);
    check(
      'S17:PartialMakeSubcell:ZeroERC',
      partAn.ercWarnings.length === 0,
      partAn.ercWarnings.map((w) => w.messageEn).join(' | ')
    );
    const partRefM = parseSpiceReferenceNetlist(partAn.flatSpiceText, sky130);
    const partLvs = runLvsVerification(partRefM, extPart, 'en', 12, [], flatPart.boxes, flatPart.labels);
    check(
      'S17:PartialMakeSubcell:LVS_PASS',
      partLvs.status === 'pass',
      partLvs.issues.slice(0, 4).map((i) => i.title).join(' | ')
    );
  }

  // C. Primitive single-passive PCells (Poly Res / MIM Cap) MUST NOT trigger spurious hierarchy mismatch!
  const resGen = generatePolyResPCell(
    { kind: 'poly_res', strips: 1, stripLengthLambda: 16, stripWidthLambda: 4, dummyStrips: false, sheetResOverrideOhmPerSq: 300, pdkModelName: 'sky130_fd_pr__res_high_po' },
    sky130
  );
  const capGen = generateMimCapPCell(
    { kind: 'mim_cap', widthLambda: 16, lengthLambda: 16, areaCapFfPerUm2: 2.0, perimCapFfPerUm: 0.19, pdkModelName: 'sky130_fd_pr__cap_mim_m3_1' },
    sky130
  );
  const { cellDef: resDef } = subcircuitToCellDefinition(resGen.cell, {});
  const { cellDef: capDef } = subcircuitToCellDefinition(capGen.cell, { [resDef.id]: resDef });
  const pcellMismatch = detectLayoutSchematicHierarchyMismatch(
    [
      { id: 'pr1', cellId: resDef.id, name: 'I_R1', x: 0, y: 0 },
      { id: 'pc1', cellId: capDef.id, name: 'I_C1', x: 40, y: 0 },
    ],
    { [resDef.id]: resDef, [capDef.id]: capDef },
    [],
    {}
  );
  check(
    'S17:PrimitivePCells:NoSpuriousHierMismatch',
    !pcellMismatch.mismatch && pcellMismatch.layoutBlockCount === 0
  );
}

// ============================================================================
console.log('=== SUITE 18: HIERARCHICAL LAYOUT -> SPICE (.subckt + X...) & NGSPICE-46 EXACT PARITY ===');
// ============================================================================
async function runSuite18(): Promise<void> {
  const baseSpiceOpts: SpiceExportOptions = {
    cellName: 'SYNTH_AOI21',
    asSubckt: false,
    preserveHierarchy: true,
    includeAreaPerim: true,
    includeParasiticCaps: true,
    minParasiticCapFf: 0.05,
    includeModelCards: true,
    useIncludeDirective: false,
    includeTestbench: false,
    vddVoltage: 1.8,
    useScaleOption: false,
  };

  // Helper: feed raw Layout-extracted SPICE deck straight into REAL ngspice-46 and read DC OP V(outNode)!
  const evalDeckDcOut = async (
    rawSpice: string,
    stimuliLines: string[],
    outNode: string
  ): Promise<number> => {
    const bodyWithoutEnd = rawSpice.replace(/\n\.end\s*$/i, '\n');
    const fullDeck = [
      bodyWithoutEnd,
      'Vdd VDD 0 DC 1.8',
      ...stimuliLines,
      '.op',
      '.control',
      'op',
      `print v(${outNode.toLowerCase()})`,
      'quit',
      '.endc',
      '.end',
    ].join('\n');
    const res = await executeNgspiceBatch(factory, fullDeck);
    const outText = res.stdout;
    const m = outText.match(/v\([^)]+\)\s*=\s*([-+]?[0-9]*\.?[0-9]+(?:[eE][-+]?[0-9]+)?)/i);
    if (!m) {
      throw new Error(`ngspice failed to parse V(${outNode}): status=${res.exitCode} stderr=${res.stderr.slice(0, 200)}`);
    }
    return parseFloat(m[1]);
  };

  // 18A: Full `Make Subcell` (`SYNTH_AOI21` -> `MY_SUBCELL`) -> Hierarchical Layout->SPICE + ngspice-46 exact parity!
  const aoi21Spice = `
M1 N_INT_1 A VDD VDD PMOS W=8 L=2
M2 N_INT_1 B VDD VDD PMOS W=8 L=2
M3 U1_NSER A GND GND NMOS W=6 L=2
M4 N_INT_1 B U1_NSER GND NMOS W=6 L=2
M5 N_INT_2 N_INT_1 VDD VDD PMOS W=8 L=2
M6 N_INT_2 N_INT_1 GND GND NMOS W=6 L=2
M7 U3_PSER C VDD VDD PMOS W=8 L=2
M8 Y N_INT_2 U3_PSER VDD PMOS W=8 L=2
M9 Y C GND GND NMOS W=6 L=2
M10 Y N_INT_2 GND GND NMOS W=6 L=2
`;
  const flatSdl = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(aoi21Spice, sky130), sky130, true);
  const made = createHierarchicalCellFromSelection(
    flatSdl.boxes,
    flatSdl.labels,
    [],
    flatSdl.boxes.map((b) => b.id),
    'MY_SUBCELL',
    {}
  );
  check('S18A:MakeSubcellCreated', made !== null);
  if (made) {
    const flatW = flattenHierarchy(made.nextBoxes, made.nextLabels, made.nextInstances, made.nextLibrary);
    const extW = extractLayout(flatW.boxes, flatW.labels, sky130, 'en');
    const hierCtx = {
      topBoxes: made.nextBoxes,
      topLabels: made.nextLabels,
      instances: made.nextInstances,
      cellLibrary: made.nextLibrary,
    };

    const hierSpice = generateSpiceNetlist(extW, sky130, { ...baseSpiceOpts, includeTestbench: true }, 'en', hierCtx);
    const flatSpice = generateSpiceNetlist(extW, sky130, { ...baseSpiceOpts, preserveHierarchy: false }, 'en', hierCtx);

    const subcktMatch = hierSpice.match(/^\.subckt\s+MY_SUBCELL\s+(.+)$/m);
    const actualPorts = subcktMatch ? subcktMatch[1].trim().split(/\s+/).sort() : [];
    check(
      'S18A:EmitsSubcktWithCleanPortsOnly',
      JSON.stringify(actualPorts) === JSON.stringify(['A', 'B', 'C', 'GND', 'VDD', 'Y']),
      `header=${subcktMatch?.[0] ?? 'MISSING'}`
    );
    check(
      'S18A:EmitsCleanTopXCall',
      /^XI_MY_SUBCELL_0\s+A\s+B\s+C\s+Y\s+VDD\s+0\s+MY_SUBCELL$/m.test(hierSpice),
      hierSpice.split('\n').find((l) => l.startsWith('X')) || 'NO X-LINE'
    );
    check(
      'S18A:TestbenchHasCleanInputPulses',
      /V_A A 0 PULSE/.test(hierSpice) && /V_B B 0 PULSE/.test(hierSpice) && /V_C C 0 PULSE/.test(hierSpice)
    );
    check('S18A:FlatToggleOmitsSubckt', !/^\.subckt\s+MY_SUBCELL\b/m.test(flatSpice));

    // Wrap top in .subckt as well -> NO `0` in formal top `.subckt` ports!
    const wrappedTopSpice = generateSpiceNetlist(
      extW,
      sky130,
      { ...baseSpiceOpts, asSubckt: true, includeTestbench: false },
      'en',
      hierCtx
    );
    const topSubLine = wrappedTopSpice.match(/^\.subckt\s+SYNTH_AOI21\s+(.+)$/m)?.[0] ?? '';
    check(
      'S18A:WrapTopSubcktUsesGndNotZero',
      Boolean(topSubLine) && !/\s0(\s|$)/.test(topSubLine) && /\bGND\b/.test(topSubLine),
      topSubLine
    );

    // REAL ngspice-46 DC parity across 3 AOI21 input vectors!
    const hierDeck = generateSpiceNetlist(extW, sky130, baseSpiceOpts, 'en', hierCtx);
    const flatDeck = generateSpiceNetlist(
      extractLayout(flatSdl.boxes, flatSdl.labels, sky130, 'en'),
      sky130,
      { ...baseSpiceOpts, preserveHierarchy: false }
    );
    const vectors: Array<[string, number, number, number, 'high' | 'low']> = [
      ['000->H', 0, 0, 0, 'high'],
      ['110->L', 1.8, 1.8, 0, 'low'],
      ['001->L', 0, 0, 1.8, 'low'],
    ];
    for (const [tag, va, vb, vc, expect] of vectors) {
      const stim = [`Va A 0 DC ${va}`, `Vb B 0 DC ${vb}`, `Vc C 0 DC ${vc}`];
      const vh = await evalDeckDcOut(hierDeck, stim, 'Y');
      const vf = await evalDeckDcOut(flatDeck, stim, 'Y');
      check(
        `S18A:ngspice:${tag}:LogicCorrect`,
        expect === 'high' ? vh > 1.75 : vh < 0.05,
        `V_hier(Y)=${vh.toFixed(6)}V`
      );
      check(
        `S18A:ngspice:${tag}:HierEqualsFlatExact`,
        Math.abs(vh - vf) < 1e-4,
        `hier=${vh.toFixed(6)}V vs flat=${vf.toFixed(6)}V`
      );
    }
  }

  // 18B: 3-Stage Ring Oscillator (`3x SCH_INVERTER` sharing 1 master) -> 1 `.subckt` + 3 `X...` + round-trip SDL!
  const baseLib = buildDefaultSubcellLibrary();
  const ringBuilt = HIERARCHICAL_SCHEMATIC_TEMPLATES[0].build(baseLib);
  const ringAn = analyzeSchematic(ringBuilt.comps, ringBuilt.wires, 'RING_OSC_3STG', sky130, ringBuilt.subcells);
  const ringHier = generateHierarchicalSdlLayoutFromSpice(ringAn.spiceText, sky130, true);
  check('S18B:RingOscHierBuilt', ringHier !== null);
  if (ringHier) {
    const flatR = flattenHierarchy(ringHier.boxes, ringHier.labels, ringHier.instances, ringHier.cellLibrary);
    const extR = extractLayout(flatR.boxes, flatR.labels, sky130, 'en');
    const ringLayoutSpice = generateSpiceNetlist(
      extR,
      sky130,
      { ...baseSpiceOpts, cellName: 'RING_OSC_3STG' },
      'en',
      {
        topBoxes: ringHier.boxes,
        topLabels: ringHier.labels,
        instances: ringHier.instances,
        cellLibrary: ringHier.cellLibrary,
      }
    );
    const subcktMatches = ringLayoutSpice.match(/^\.subckt\s+\S+/gm) ?? [];
    const xCallMatches = ringLayoutSpice.match(/^X\S+\s+.+\s+SCH_INVERTER$/gm) ?? [];
    check('S18B:SingleSharedSubcktDef', subcktMatches.length === 1, `defs=${subcktMatches.join(',')}`);
    check('S18B:ThreeXInstances', xCallMatches.length === 3, `xCalls=${xCallMatches.length}`);
    check('S18B:DetectedAsHierarchicalSpice', hasHierarchicalSubcircuits(ringLayoutSpice));

    // Round-trip: paste Layout->SPICE hierarchical output straight back into SPICE->Layout!
    const rtHier = generateHierarchicalSdlLayoutFromSpice(ringLayoutSpice, sky130, true);
    check('S18B:RoundTripSpiceToLayoutPreserves3Srefs', Boolean(rtHier && rtHier.instances.length === 3));
    if (rtHier) {
      const flatRt = flattenHierarchy(rtHier.boxes, rtHier.labels, rtHier.instances, rtHier.cellLibrary);
      const extRt = extractLayout(flatRt.boxes, flatRt.labels, sky130, 'en');
      check('S18B:RoundTripZeroDRC', extRt.drcViolations.length === 0, `drc=${extRt.drcViolations.length}`);
    }
  }

  // 18C: 3-Level Nested Hierarchy (`CHIP_3LVL -> STAGE_BUF -> SCH_INVERTER`) -> strict post-order `.subckt` + ngspice parity!
  const inv = baseLib['sub_cmos_inverter'];
  const stageBuilt = buildHierarchicalBlockSchematic(
    [
      { id: 's18_ua', name: 'U_A', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'IN', OUT: 'MID', VDD: 'VDD', GND: 'GND' } },
      { id: 's18_ub', name: 'U_B', subcellId: inv.id, subcellName: inv.name, symbolStyle: 'inv', accentColor: inv.accentColor, pins: inv.pins, pinNets: { IN: 'MID', OUT: 'OUT', VDD: 'VDD', GND: 'GND' } },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const stageDef = createSubcellFromSheet('STAGE_BUF', stageBuilt.comps, stageBuilt.wires, baseLib, {
    id: 'sub_stage_buf_s18',
    symbolStyle: 'buf',
  });
  const lib3: SchematicSubcellLibrary = { ...baseLib, [stageDef.id]: stageDef };
  const chip3Built = buildHierarchicalBlockSchematic(
    [
      { id: 's18_s1', name: 'U_S1', subcellId: stageDef.id, subcellName: stageDef.name, symbolStyle: 'buf', accentColor: stageDef.accentColor, pins: stageDef.pins, pinNets: { IN: 'IN', OUT: 'BUS_MID', VDD: 'VDD', GND: 'GND' } },
      { id: 's18_s2', name: 'U_S2', subcellId: stageDef.id, subcellName: stageDef.name, symbolStyle: 'buf', accentColor: stageDef.accentColor, pins: stageDef.pins, pinNets: { IN: 'BUS_MID', OUT: 'OUT', VDD: 'VDD', GND: 'GND' } },
    ],
    [],
    [],
    ['IN'],
    ['OUT']
  );
  const an3 = analyzeHierarchicalSchematic(chip3Built.comps, chip3Built.wires, 'CHIP_3LVL', sky130, lib3);
  const hier3 = generateHierarchicalSdlLayoutFromSpice(an3.spiceText, sky130, true);
  check('S18C:3LevelBuilt', hier3 !== null);
  if (hier3) {
    const flat3 = flattenHierarchy(hier3.boxes, hier3.labels, hier3.instances, hier3.cellLibrary);
    const ext3 = extractLayout(flat3.boxes, flat3.labels, sky130, 'en');
    const hCtx3 = {
      topBoxes: hier3.boxes,
      topLabels: hier3.labels,
      instances: hier3.instances,
      cellLibrary: hier3.cellLibrary,
    };
    const spice3H = generateSpiceNetlist(ext3, sky130, { ...baseSpiceOpts, cellName: 'CHIP_3LVL' }, 'en', hCtx3);
    const spice3F = generateSpiceNetlist(ext3, sky130, { ...baseSpiceOpts, cellName: 'CHIP_3LVL', preserveHierarchy: false }, 'en', hCtx3);
    const idxInv = spice3H.indexOf('.subckt SCH_INVERTER ');
    const idxStage = spice3H.indexOf('.subckt STAGE_BUF ');
    check(
      'S18C:PostOrderLeafBeforeParentSubckt',
      idxInv >= 0 && idxStage > idxInv,
      `idxInv=${idxInv}, idxStage=${idxStage}`
    );
    const vh0 = await evalDeckDcOut(spice3H, ['Vin IN 0 DC 0'], 'OUT');
    const vf0 = await evalDeckDcOut(spice3F, ['Vin IN 0 DC 0'], 'OUT');
    const vh1 = await evalDeckDcOut(spice3H, ['Vin IN 0 DC 1.8'], 'OUT');
    const vf1 = await evalDeckDcOut(spice3F, ['Vin IN 0 DC 1.8'], 'OUT');
    check(
      'S18C:ngspice:3LevelBufferParity',
      vh0 < 0.05 && vh1 > 1.75 && Math.abs(vh0 - vf0) < 1e-4 && Math.abs(vh1 - vf1) < 1e-4,
      `0V: ${vh0.toFixed(5)} vs ${vf0.toFixed(5)} | 1.8V: ${vh1.toFixed(5)} vs ${vf1.toFixed(5)}`
    );
  }

  // 18D: Partial `Make Subcell` (`PARTIAL_STAGE` + 6 loose top-level MOSFETs) -> mixed `.subckt` + standalone `M` + ngspice parity!
  const allBoxX = flatSdl.boxes.map((b) => (b.x1 + b.x2) / 2);
  const midX = (Math.min(...allBoxX) + Math.max(...allBoxX)) / 2;
  const partialSelIds = flatSdl.boxes.filter((b) => Math.max(b.x1, b.x2) <= midX + 2).map((b) => b.id);
  const partialMade = createHierarchicalCellFromSelection(flatSdl.boxes, flatSdl.labels, [], partialSelIds, 'PARTIAL_STAGE', {});
  if (partialMade) {
    const flatP = flattenHierarchy(partialMade.nextBoxes, partialMade.nextLabels, partialMade.nextInstances, partialMade.nextLibrary);
    const extP = extractLayout(flatP.boxes, flatP.labels, sky130, 'en');
    const pCtx = {
      topBoxes: partialMade.nextBoxes,
      topLabels: partialMade.nextLabels,
      instances: partialMade.nextInstances,
      cellLibrary: partialMade.nextLibrary,
    };
    const spicePH = generateSpiceNetlist(extP, sky130, { ...baseSpiceOpts, cellName: 'PARTIAL_AOI21' }, 'en', pCtx);
    const spicePF = generateSpiceNetlist(extP, sky130, { ...baseSpiceOpts, cellName: 'PARTIAL_AOI21', preserveHierarchy: false }, 'en', pCtx);
    check('S18D:PartialEmitsSubcktAndStandaloneMos', /^\.subckt\s+PARTIAL_STAGE\b/m.test(spicePH) && /Top-Level Standalone Transistors/.test(spicePH));
    // Note: on partial Make Subcell, A & B inside PARTIAL_STAGE have I_PARTIAL_STAGE_0:A / :B labels while C & Y are top-level!
    const stimPartial = ['Va I_PARTIAL_STAGE_0:A 0 DC 1.8', 'Vb I_PARTIAL_STAGE_0:B 0 DC 1.8', 'Vc C 0 DC 0'];
    const vph = await evalDeckDcOut(spicePH, stimPartial, 'Y');
    const vpf = await evalDeckDcOut(spicePF, stimPartial, 'Y');
    check(
      'S18D:ngspice:PartialSubcellExactParity',
      vph < 0.05 && Math.abs(vph - vpf) < 1e-4,
      `hier=${vph.toFixed(6)}V vs flat=${vpf.toFixed(6)}V`
    );
  }
}

await runSuite18();

console.log('\n====================================================================');
console.log(`HIERARCHICAL SCHEMATIC SUITE: ${totalPass} PASSED, ${totalFail} FAILED`);
console.log('====================================================================');
if (totalFail > 0) {
  console.error(`\nFirst ${Math.min(failures.length, 30)} failure(s):`);
  for (const f of failures.slice(0, 30)) console.error('  ' + f);
  process.exit(1);
}
