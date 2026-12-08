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
import { flattenHierarchy, subcircuitToCellDefinition } from '../src/engine/hierarchyEngine';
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
  detectSubcellCycle,
  extractSelectionIntoSubcell,
  flattenSubcellInstanceInPlace,
  forkSubcellInstanceMaster,
  makeSubcellInstanceComp,
  updateMasterSubcellAndSync,
} from '../src/engine/schematicHierarchy';
import {
  analyzeSchematic,
  buildDefaultSubcellLibrary,
  HIERARCHICAL_SCHEMATIC_TEMPLATES,
  normalizeSchematicWires,
  SCHEMATIC_TEMPLATES,
  slideSchematicWireSegment,
  stretchSchematicWiresForDrag,
} from '../src/components/SchematicEditorModal';
import { NgspiceFactory, runNgspiceDcOp, runNgspiceTransient } from '../src/engine/ngspiceCore';
import { CellDefinition, CellInstance, LayoutBox, LayoutLabel } from '../src/types/vlsi';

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

console.log('\n====================================================================');
console.log(`HIERARCHICAL SCHEMATIC SUITE: ${totalPass} PASSED, ${totalFail} FAILED`);
console.log('====================================================================');
if (totalFail > 0) {
  console.error(`\nFirst ${Math.min(failures.length, 30)} failure(s):`);
  for (const f of failures.slice(0, 30)) console.error('  ' + f);
  process.exit(1);
}
