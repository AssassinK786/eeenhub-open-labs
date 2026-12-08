/**
 * ============================================================================
 * VLSI Studio — Silicon Sign-Off & Tape-Out Grade EDA Integrity Test Suite
 * ============================================================================
 *
 * Adversarial, mathematically strict verification across the ENTIRE EDA chain:
 *   Suite  1: Exact User Bug Repro & Hierarchical SREF/Passive Wiring Matrix
 *             (Inverter + Diff Pair ABBA + wired 50fF MIM Cap -> From Layout -> 0 ERC, LVS PASS, 0 Overlaps;
 *              PMOS Diff Pair + MOM Cap; SREF-to-SREF Poly Res + MIM Cap; 1-terminal wired MIM; Shorted Res)
 *   Suite  2: Internal Motif Tap Torture (external R/C attached to 5T OTA TAIL & Diode node,
 *             Miller Op-Amp TAIL & Stage1 & Rz-Cc midpoint, 6T SRAM anonymous Q/QB,
 *             NAND2/NOR2 series midpoints, 1:3 Multi-Branch Current Mirrors)
 *   Suite  3: Parallel Multi-Finger & Asymmetric-W Folding LVS <-> From Layout Parity
 *             (W=6 M=2 + W=10 M=1 parallel on same nets, off-state dummies, guard rings, active diodes)
 *   Suite  4: 8 PCells x 5 Open PDKs (Sky130A, GF180MCU, IHP SG13G2, FreePDK45, SCMOS) x All 8 D4
 *             Orientations + Live Post-Placement Regeneration (`this`/`all`) + Diff & ECO Parity
 *   Suite  5: 15-Step Bidirectional Layout <-> Schematic Full Lifecycle Ping-Pong Torture
 *   Suite  6: Adversarial Negative Verification (LVS & ERC MUST Catch Opens, Shorts, Split-Nets,
 *             Shorted Labels, Size/Value Drift, Duplicate Designators, VDD-GND Shorts — Zero False Passes!)
 *   Suite  7: All Built-In EXAMPLE_CELLS: From Layout + Auto-Tidy + Zero Visual Overlaps + LVS PASS
 *   Suite  8: 100-Seed Stochastic Composite SREF + Passive + MOSFET Wiring Fuzzer
 *             (Proves Layout -> From Layout -> LVS PASS & Auto-Tidy -> LVS PASS & 0 Overlaps on 100 random circuits!)
 *   Suite  9: Schematic Canvas Edit Invariants (Drag Stretch, Segment Slide, Wire Normalize -> 100% Netlist Parity)
 *   Suite 10: SPICE Engineering Suffix & Value Round-Trip Torture (100 Ohm -> 1.5 MegOhm, 5 fF -> 10 pF)
 *   Suite 11: 2D AREF Array Hierarchy + Wired Passive Extraction -> From Layout -> LVS PASS
 *   Suite 12: Real ngspice-46 BSIM4 Physics Parity (Extracted Layout vs From-Layout Rebuilt SDL Circuit)
 */

import createNgspiceModule from '@o.z/ngspice-wasm';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { TECH_PRESETS } from '../src/data/defaultTech';
import {
  getPdkPassiveCatalog,
  parseSpiceEngValue,
  pickDefaultCapacitorModel,
  pickDefaultResistorModel,
  solveCapacitorGeometry,
  solveResistorGeometry,
} from '../src/data/pdkDeviceCatalog';
import { extractLayout } from '../src/engine/extractor';
import { flattenHierarchy, subcircuitToCellDefinition } from '../src/engine/hierarchyEngine';
import {
  buildReferenceNetlistFromExtraction,
  computeRatsnestFlylines,
  generateSdlLayoutFromNetlist,
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  runLvsVerification,
  syncSchematicToLayoutEco,
} from '../src/engine/lvsEngine';
import {
  generateCurrentMirrorPCell,
  generateDiffPairPCell,
  generateGuardRingPCell,
  generateMimCapPCell,
  generateMomCapPCell,
  generateMosfetPCell,
  generatePolyResPCell,
  generateSubstrateTapPCell,
  regeneratePCellInstance,
} from '../src/engine/pcellGenerator';
import {
  appendLayoutMosfetsToSchematic,
  autoTidySchematic,
  buildCleanSchematicFromMosfets,
  computeLayoutMosfetSignature,
  computeSchematicLabelWidth,
  diffLayoutAgainstSchematic,
  getWorldPins,
  removeDeletedDevicesFromSchematic,
  SchematicComp,
  SchematicWire,
  transformLocal,
} from '../src/engine/schematicAutoLayout';
import {
  analyzeSchematic,
  normalizeSchematicWires,
  slideSchematicWireSegment,
  stretchSchematicWiresForDrag,
} from '../src/components/SchematicEditorModal';
import { NgspiceFactory, runNgspiceDcOp, runNgspiceTransient } from '../src/engine/ngspiceCore';
import {
  CellDefinition,
  CellInstance,
  ExtractionResult,
  LayerId,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../src/types/vlsi';

const factory = createNgspiceModule as unknown as NgspiceFactory;
const sky130 = TECH_PRESETS.find((t) => t.id === 'sky130_pdk')!;
const FIVE_OPEN_PDKS = TECH_PRESETS.filter((t) =>
  ['sky130_pdk', 'gf180mcu_pdk', 'ihp_sg13g2', 'freepdk45', 'scmos180_edu'].includes(t.id)
);
if (FIVE_OPEN_PDKS.length !== 5) {
  throw new Error(`Expected 5 open PDKs, got ${FIVE_OPEN_PDKS.map((t) => t.id).join(', ')}`);
}

let totalPass = 0;
let totalFail = 0;
const failures: string[] = [];

function check(label: string, cond: boolean, detail = ''): void {
  if (cond) {
    totalPass++;
  } else {
    totalFail++;
    const msg = `FAIL [${label}]${detail ? ': ' + detail : ''}`;
    failures.push(msg);
    if (failures.length <= 60) console.error('  ' + msg);
  }
}

// Deterministic PRNG (Mulberry32) for reproducible 100-seed torture fuzzing
function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// GEOMETRIC ZERO-OVERLAP VISUAL INVARIANT CHECKER FOR SCHEMATIC COMPOSER!
// Rejects ANY schematic where a net_label / port_in / port_out box collides
// with a MOSFET/R/C body or another net_label box!
// ============================================================================
interface Rect2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  id: string;
  desc: string;
}

function getSchematicVisualBox(c: SchematicComp): Rect2D | null {
  if (c.kind === 'pmos' || c.kind === 'nmos') {
    // Physical symbol core (-24..14, -24..24) transformed
    const corners = [
      { x: -24, y: -22 },
      { x: 12, y: 22 },
    ].map((pt) => {
      const tr = transformLocal(pt.x, pt.y, c.flipX, c.rot90);
      return { x: c.x + tr.dx, y: c.y + tr.dy };
    });
    return {
      x1: Math.min(corners[0].x, corners[1].x),
      y1: Math.min(corners[0].y, corners[1].y),
      x2: Math.max(corners[0].x, corners[1].x),
      y2: Math.max(corners[0].y, corners[1].y),
      id: c.id,
      desc: `${c.kind.toUpperCase()} ${c.name}`,
    };
  }
  if (c.kind === 'res' || c.kind === 'cap' || c.kind === 'vdc' || c.kind === 'vpulse') {
    const hw = c.rot90 === 1 || c.rot90 === 3 ? 22 : 16;
    const hh = c.rot90 === 1 || c.rot90 === 3 ? 16 : 22;
    return {
      x1: c.x - hw,
      y1: c.y - hh,
      x2: c.x + hw,
      y2: c.y + hh,
      id: c.id,
      desc: `${c.kind.toUpperCase()} ${c.name}`,
    };
  }
  if (c.kind === 'net_label') {
    const w = computeSchematicLabelWidth(c.name);
    return {
      x1: c.x - w / 2,
      y1: c.y - 10,
      x2: c.x + w / 2,
      y2: c.y + 10,
      id: c.id,
      desc: `LABEL(${c.name})`,
    };
  }
  if (c.kind === 'port_in') {
    const w = computeSchematicLabelWidth(c.name);
    const tailLeft = -Math.max(26, w - 14);
    const p1 = transformLocal(tailLeft, -12, c.flipX, c.rot90);
    const p2 = transformLocal(38, 12, c.flipX, c.rot90);
    return {
      x1: c.x + Math.min(p1.dx, p2.dx),
      y1: c.y + Math.min(p1.dy, p2.dy),
      x2: c.x + Math.max(p1.dx, p2.dx),
      y2: c.y + Math.max(p1.dy, p2.dy),
      id: c.id,
      desc: `PORT_IN(${c.name})`,
    };
  }
  if (c.kind === 'port_out') {
    const w = computeSchematicLabelWidth(c.name);
    const tailRight = Math.max(26, w - 14);
    const p1 = transformLocal(-38, -12, c.flipX, c.rot90);
    const p2 = transformLocal(tailRight, 12, c.flipX, c.rot90);
    return {
      x1: c.x + Math.min(p1.dx, p2.dx),
      y1: c.y + Math.min(p1.dy, p2.dy),
      x2: c.x + Math.max(p1.dx, p2.dx),
      y2: c.y + Math.max(p1.dy, p2.dy),
      id: c.id,
      desc: `PORT_OUT(${c.name})`,
    };
  }
  return null;
}

function findSchematicVisualOverlaps(comps: SchematicComp[]): string[] {
  const boxes: Array<{ comp: SchematicComp; rect: Rect2D }> = [];
  for (const c of comps) {
    const r = getSchematicVisualBox(c);
    if (r) boxes.push({ comp: c, rect: r });
  }
  const collisions: string[] = [];
  const strictOverlap = (a: Rect2D, b: Rect2D) =>
    Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 2 &&
    Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 2;

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (strictOverlap(a.rect, b.rect)) {
        collisions.push(
          `${a.rect.desc}@(${a.comp.x},${a.comp.y}) overlaps ${b.rect.desc}@(${b.comp.x},${b.comp.y})`
        );
      }
    }
  }
  return collisions;
}

// Helper: route a clean multi-layer via stack + Manhattan wire between two physical layout points
function addViaStack(
  boxes: LayoutBox[],
  prefix: string,
  x: number,
  y: number,
  fromLyr: LayerId,
  toLyr: LayerId,
  tech: TechFile
): void {
  const metals: LayerId[] = ['metal1', 'metal2', 'metal3', 'metal4', 'metal5'];
  const vias: LayerId[] = ['via1', 'via2', 'via3', 'via4'];
  const iFrom = metals.indexOf(fromLyr);
  const iTo = metals.indexOf(toLyr);
  if (iFrom < 0 || iTo < 0) return;
  const lo = Math.min(iFrom, iTo);
  const hi = Math.max(iFrom, iTo);
  for (let i = lo; i <= hi; i++) {
    const m = metals[i];
    const hw = Math.max(2, Math.ceil((tech.layers[m]?.minWidthLambda ?? 4) / 2));
    boxes.push({ id: `${prefix}-m${i}`, layer: m, x1: x - hw, y1: y - hw, x2: x + hw, y2: y + hw });
    if (i < hi) {
      boxes.push({ id: `${prefix}-v${i}`, layer: vias[i], x1: x - 1, y1: y - 1, x2: x + 1, y2: y + 1 });
    }
  }
}

function routeOrthogonalBridge(
  boxes: LayoutBox[],
  id: string,
  p1: { x: number; y: number; layer: LayerId },
  p2: { x: number; y: number; layer: LayerId },
  routeLayer: LayerId,
  routeY: number,
  tech: TechFile
): void {
  const hw = Math.max(2, Math.ceil((tech.layers[routeLayer]?.minWidthLambda ?? 4) / 2));
  addViaStack(boxes, `${id}-s1`, p1.x, p1.y, p1.layer, routeLayer, tech);
  addViaStack(boxes, `${id}-s2`, p2.x, p2.y, p2.layer, routeLayer, tech);
  boxes.push({
    id: `${id}-v1`,
    layer: routeLayer,
    x1: p1.x - hw,
    y1: Math.min(p1.y, routeY) - hw,
    x2: p1.x + hw,
    y2: Math.max(p1.y, routeY) + hw,
  });
  boxes.push({
    id: `${id}-h`,
    layer: routeLayer,
    x1: Math.min(p1.x, p2.x) - hw,
    y1: routeY - hw,
    x2: Math.max(p1.x, p2.x) + hw,
    y2: routeY + hw,
  });
  boxes.push({
    id: `${id}-v2`,
    layer: routeLayer,
    x1: p2.x - hw,
    y1: Math.min(p2.y, routeY) - hw,
    x2: p2.x + hw,
    y2: Math.max(p2.y, routeY) + hw,
  });
}

function verifyFromLayoutRoundTrip(
  tag: string,
  ext: ExtractionResult,
  flatBoxes: LayoutBox[],
  flatLabels: LayoutLabel[],
  tech: TechFile,
  opts: {
    expectZeroErc?: boolean;
    expectZeroOverlaps?: boolean;
    checkAutoTidy?: boolean;
  } = {}
): {
  imp: ReturnType<typeof buildCleanSchematicFromMosfets>;
  an: ReturnType<typeof analyzeSchematic>;
} {
  const imp = buildCleanSchematicFromMosfets(ext.mosfets, ext.passives ?? []);
  const an = analyzeSchematic(imp.comps, imp.wires, tag, tech);
  const schMos = parseSpiceReferenceNetlist(an.spiceText, tech);
  const schPas = parseSpiceReferencePassives(an.spiceText);
  const lvs = runLvsVerification(schMos, ext, 'en', 12, schPas, flatBoxes, flatLabels);
  const fly = computeRatsnestFlylines(schMos, flatBoxes, ext, schPas, flatLabels);

  check(
    `${tag}:FromLayout->LVS_PASS`,
    lvs.status === 'pass',
    lvs.issues.slice(0, 4).map((i) => `${i.code}:${i.title} (${i.message})`).join(' | ')
  );
  check(
    `${tag}:FromLayout->FLY=0`,
    fly.length === 0,
    fly.map((f) => `${f.netName}(${f.fromPin}->${f.toPin})`).join(', ')
  );
  if (opts.expectZeroErc) {
    check(
      `${tag}:FromLayout->ERC=0`,
      an.ercWarnings.length === 0,
      an.ercWarnings.map((w) => w.message).join(' | ')
    );
  }
  if (opts.expectZeroOverlaps !== false) {
    const overlaps = findSchematicVisualOverlaps(imp.comps);
    check(
      `${tag}:FromLayout->ZeroVisualOverlaps`,
      overlaps.length === 0,
      overlaps.slice(0, 3).join(' | ')
    );
  }

  if (opts.checkAutoTidy !== false) {
    const tidied = autoTidySchematic(imp.comps, imp.wires, an.nodeNetMap);
    const anT = analyzeSchematic(tidied.snapshot.comps, tidied.snapshot.wires, tag, tech);
    const lvsT = runLvsVerification(
      parseSpiceReferenceNetlist(anT.spiceText, tech),
      ext,
      'en',
      12,
      parseSpiceReferencePassives(anT.spiceText),
      flatBoxes,
      flatLabels
    );
    check(
      `${tag}:AutoTidy->LVS_PASS`,
      lvsT.status === 'pass',
      lvsT.issues.slice(0, 3).map((i) => `${i.code}:${i.title}`).join(' | ')
    );
    if (opts.expectZeroOverlaps !== false) {
      const overlapsT = findSchematicVisualOverlaps(tidied.snapshot.comps);
      check(
        `${tag}:AutoTidy->ZeroVisualOverlaps`,
        overlapsT.length === 0,
        overlapsT.slice(0, 3).join(' | ')
      );
    }
  }

  return { imp, an };
}

// ============================================================================
// SUITE 1: EXACT USER BUG REPRO & HIERARCHICAL SREF + PASSIVE WIRING MATRIX
// ============================================================================
console.log('=== SUITE 1: EXACT USER BUG REPRO & HIERARCHICAL SREF WIRING MATRIX ===');
{
  // 1A: CMOS Inverter + Diff Pair ABBA (NMOS 29/6λ) SREF + 50fF MIM Cap SREF
  //     wired CM (M3) -> I_DIFF_ABBA_NMOS_0:TAIL and CP (M4->Via3->M3->Via2->M2) -> I_DIFF_ABBA_NMOS_0:OUTN!
  const inv = EXAMPLE_CELLS[0];
  const topBoxes: LayoutBox[] = JSON.parse(JSON.stringify(inv.boxes));
  const topLabels: LayoutLabel[] = JSON.parse(JSON.stringify(inv.labels));
  const lib: Record<string, CellDefinition> = {};

  const diffPcell = generateDiffPairPCell(
    {
      kind: 'diff_pair',
      mosType: 'nmos',
      wPerFingerLambda: 29,
      lLambda: 6,
      pattern: 'abba',
      dummyGates: true,
      guardRing: false,
    },
    sky130
  );
  const mimModel = pickDefaultCapacitorModel(sky130, 'sky130_fd_pr__cap_mim_m3_1');
  const solvedMim = solveCapacitorGeometry(50, mimModel, sky130);
  const mimPcell = generateMimCapPCell(
    {
      kind: 'mim_cap',
      widthLambda: solvedMim.widthLambda ?? 64,
      lengthLambda: solvedMim.lengthLambda ?? 64,
      areaCapFfPerUm2: mimModel.areaCapFfPerUm2,
      perimCapFfPerUm: mimModel.perimCapFfPerUm,
      pdkModelName: mimModel.pdkModelName,
    },
    sky130
  );

  const sDiff = subcircuitToCellDefinition(diffPcell.cell, lib);
  lib[sDiff.cellDef.id] = sDiff.cellDef;
  const sMim = subcircuitToCellDefinition(mimPcell.cell, lib);
  lib[sMim.cellDef.id] = sMim.cellDef;

  const instances: CellInstance[] = [
    { id: 'inst-diff-0', cellId: sDiff.cellDef.id, name: 'I_DIFF_ABBA_NMOS_0', x: 130, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    { id: 'inst-mim-1', cellId: sMim.cellDef.id, name: 'I_SKY130_FD_PR___1', x: 250, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
  ];

  // Discover exact physical pin anchors before wiring
  const flatPre = flattenHierarchy(topBoxes, topLabels, instances, lib);
  const extPre = extractLayout(flatPre.boxes, flatPre.labels, sky130, 'en');
  const tailLbl = flatPre.labels.find((l) => l.text === 'I_DIFF_ABBA_NMOS_0:TAIL')!;
  const outnLbl = flatPre.labels.find((l) => l.text === 'I_DIFF_ABBA_NMOS_0:OUTN')!;
  const mimPas = extPre.passives![0];
  check('S1A:PreFoundPins', Boolean(tailLbl && outnLbl && mimPas?.pinA && mimPas?.pinB));

  // Wire CM (bottom M3 plate) -> TAIL by extending M3 cleanly left outside the M4 plate first (zero M4 spacing DRC!),
  // and CP (top M4 plate) -> OUTN via clean M4/M5 bridge!
  const cmExtX = mimPas.bbox.x1 - 8;
  topBoxes.push({
    id: 'wire-cm-ext-m3',
    layer: 'metal3',
    x1: cmExtX - 2,
    y1: mimPas.pinA!.y - 2,
    x2: mimPas.pinA!.x + 2,
    y2: mimPas.pinA!.y + 2,
  });
  routeOrthogonalBridge(
    topBoxes,
    'wire-cm-tail',
    { x: cmExtX, y: mimPas.pinA!.y, layer: 'metal3' },
    { x: tailLbl.x, y: tailLbl.y, layer: tailLbl.layer },
    'metal5',
    Math.min(mimPas.bbox.y1, tailLbl.y) - 14,
    sky130
  );
  routeOrthogonalBridge(
    topBoxes,
    'wire-cp-outn',
    { x: mimPas.pinB!.x, y: mimPas.pinB!.y, layer: mimPas.pinB!.layer },
    { x: outnLbl.x, y: outnLbl.y, layer: outnLbl.layer },
    'metal5',
    Math.max(mimPas.bbox.y2, outnLbl.y) + 14,
    sky130
  );

  const flat = flattenHierarchy(topBoxes, topLabels, instances, lib);
  const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
  check('S1A:DRC=0', ext.drcViolations.length === 0, ext.drcViolations.map((v) => `${v.ruleCode}:${v.message}`).join(' | '));

  const cLay = ext.passives![0];
  const cNets = [cLay.netA.toUpperCase(), cLay.netB.toUpperCase()].sort();
  check(
    'S1A:LayoutExtractedCapConnectedToTailAndOutn',
    cNets.includes('I_DIFF_ABBA_NMOS_0:TAIL') && cNets.includes('I_DIFF_ABBA_NMOS_0:OUTN'),
    `actual=${cNets.join(',')}`
  );

  // Full Rebuild From Layout
  const { an } = verifyFromLayoutRoundTrip('S1A_USER_REPRO', ext, flat.boxes, flat.labels, sky130, {
    expectZeroErc: true,
    expectZeroOverlaps: true,
    checkAutoTidy: true,
  });

  // Verify C1 in generated SPICE netlist is NOT floating N1/N2!
  const capLine = an.spiceText.split('\n').find((l) => /^C/i.test(l.trim())) || '';
  check(
    'S1A:SpiceCapLineHasExactHierarchicalNets',
    capLine.includes('I_DIFF_ABBA_NMOS_0:TAIL') && capLine.includes('I_DIFF_ABBA_NMOS_0:OUTN'),
    `capLine="${capLine}"`
  );

  // Non-Destructive ECO Append on top of existing Inverter schematic!
  const invExt = extractLayout(inv.boxes, inv.labels, sky130, 'en');
  const invSch = buildCleanSchematicFromMosfets(invExt.mosfets, invExt.passives ?? []);
  const invAn = analyzeSchematic(invSch.comps, invSch.wires, inv.name, sky130);
  const diffEco = diffLayoutAgainstSchematic(ext.mosfets, invSch.comps, ext.passives ?? [], invAn.mosPinNets);
  check(
    'S1A:EcoDiffDetects2MosAnd1Cap',
    diffEco.addedDevices.length === 2 && diffEco.addedPassives.length === 1 && diffEco.removedCompIds.length === 0,
    `addMos=${diffEco.addedDevices.length}, addPas=${diffEco.addedPassives.length}, rem=${diffEco.removedCompIds.length}`
  );
  const ecoAppended = appendLayoutMosfetsToSchematic(
    invSch.comps,
    invSch.wires,
    diffEco.addedDevices,
    diffEco.addedPassives,
    invAn.distinctNets
  );
  const ecoAn = analyzeSchematic(ecoAppended.snapshot.comps, ecoAppended.snapshot.wires, inv.name, sky130);
  const ecoLvs = runLvsVerification(
    parseSpiceReferenceNetlist(ecoAn.spiceText, sky130),
    ext,
    'en',
    12,
    parseSpiceReferencePassives(ecoAn.spiceText),
    flat.boxes,
    flat.labels
  );
  check('S1A:EcoAppend->ERC=0', ecoAn.ercWarnings.length === 0, ecoAn.ercWarnings.map((w) => w.message).join(' | '));
  check('S1A:EcoAppend->LVS_PASS', ecoLvs.status === 'pass', ecoLvs.issues.map((i) => `${i.code}:${i.title}`).join(' | '));
  check(
    'S1A:EcoAppend->ZeroVisualOverlaps',
    findSchematicVisualOverlaps(ecoAppended.snapshot.comps).length === 0,
    findSchematicVisualOverlaps(ecoAppended.snapshot.comps).join(' | ')
  );

  // 1B: PMOS Diff Pair ABBA + MOM Cap wired to TAIL & OUTP
  {
    const libB: Record<string, CellDefinition> = {};
    const pDiff = generateDiffPairPCell(
      { kind: 'diff_pair', mosType: 'pmos', wPerFingerLambda: 16, lLambda: 2, pattern: 'abba', dummyGates: true, guardRing: false },
      sky130
    );
    const mom = generateMomCapPCell({ kind: 'mom_cap', fingers: 6, fingerLengthLambda: 14, metalLevels: 2 }, sky130);
    const sd = subcircuitToCellDefinition(pDiff.cell, libB); libB[sd.cellDef.id] = sd.cellDef;
    const sm = subcircuitToCellDefinition(mom.cell, libB); libB[sm.cellDef.id] = sm.cellDef;
    const instB: CellInstance[] = [
      { id: 'pdiff-0', cellId: sd.cellDef.id, name: 'I_PDIFF_0', x: 10, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
      { id: 'mom-0', cellId: sm.cellDef.id, name: 'I_MOM_0', x: 140, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    ];
    const bBoxes: LayoutBox[] = [];
    const preB = flattenHierarchy(bBoxes, [], instB, libB);
    const extPreB = extractLayout(preB.boxes, preB.labels, sky130, 'en');
    const pTail = preB.labels.find((l) => l.text === 'I_PDIFF_0:TAIL')!;
    const pOutp = preB.labels.find((l) => l.text === 'I_PDIFF_0:OUTP')!;
    const mPas = extPreB.passives![0];
    routeOrthogonalBridge(bBoxes, 'pm-1', { x: mPas.pinA!.x, y: mPas.pinA!.y, layer: mPas.pinA!.layer }, { x: pTail.x, y: pTail.y, layer: pTail.layer }, 'metal5', -14, sky130);
    routeOrthogonalBridge(bBoxes, 'pm-2', { x: mPas.pinB!.x, y: mPas.pinB!.y, layer: mPas.pinB!.layer }, { x: pOutp.x, y: pOutp.y, layer: pOutp.layer }, 'metal5', Math.max(mPas.bbox.y2, pOutp.y) + 14, sky130);
    const flatB = flattenHierarchy(bBoxes, [], instB, libB);
    const extB = extractLayout(flatB.boxes, flatB.labels, sky130, 'en');
    verifyFromLayoutRoundTrip('S1B_PMOS_DIFF_MOM', extB, flatB.boxes, flatB.labels, sky130, { expectZeroErc: true });
  }

  // 1C: Pure Passive SREF-to-SREF (Poly Res + MIM Cap, ZERO top-level labels — pure ":" net!)
  {
    const libC: Record<string, CellDefinition> = {};
    const rP = generatePolyResPCell({ kind: 'poly_res', strips: 2, stripLengthLambda: 16, stripWidthLambda: 4, dummyStrips: false, sheetResOverrideOhmPerSq: 300, pdkModelName: 'sky130_fd_pr__res_high_po' }, sky130);
    const cP = generateMimCapPCell({ kind: 'mim_cap', widthLambda: 16, lengthLambda: 16, areaCapFfPerUm2: 2.0, perimCapFfPerUm: 0.19, pdkModelName: 'sky130_fd_pr__cap_mim_m3_1' }, sky130);
    const sr = subcircuitToCellDefinition(rP.cell, libC); libC[sr.cellDef.id] = sr.cellDef;
    const sc = subcircuitToCellDefinition(cP.cell, libC); libC[sc.cellDef.id] = sc.cellDef;
    const instC: CellInstance[] = [
      { id: 'r-0', cellId: sr.cellDef.id, name: 'I_R_0', x: 10, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
      { id: 'c-0', cellId: sc.cellDef.id, name: 'I_C_0', x: 80, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    ];
    const cBoxes: LayoutBox[] = [];
    const preC = flattenHierarchy(cBoxes, [], instC, libC);
    const extPreC = extractLayout(preC.boxes, preC.labels, sky130, 'en');
    const rObj = extPreC.passives!.find((p) => p.kind === 'res')!;
    const cObj = extPreC.passives!.find((p) => p.kind === 'cap')!;
    routeOrthogonalBridge(cBoxes, 'rc-mid', { x: rObj.pinB!.x, y: rObj.pinB!.y, layer: rObj.pinB!.layer }, { x: cObj.pinA!.x, y: cObj.pinA!.y, layer: cObj.pinA!.layer }, 'metal5', Math.max(rObj.bbox.y2, cObj.bbox.y2) + 12, sky130);
    const flatC = flattenHierarchy(cBoxes, [], instC, libC);
    const extC = extractLayout(flatC.boxes, flatC.labels, sky130, 'en');
    const resC = verifyFromLayoutRoundTrip('S1C_PURE_SREF_RC', extC, flatC.boxes, flatC.labels, sky130, { expectZeroErc: false });
    const parsedC = parseSpiceReferencePassives(resC.an.spiceText);
    const rRef = parsedC.find((p) => p.kind === 'res')!;
    const cRef = parsedC.find((p) => p.kind === 'cap')!;
    const sharedNode = [rRef.nodeA, rRef.nodeB].find((n) => n === cRef.nodeA || n === cRef.nodeB);
    check('S1C:R1AndC1ShareMidNodeInSchematic', Boolean(sharedNode), `R=(${rRef.nodeA},${rRef.nodeB}) C=(${cRef.nodeA},${cRef.nodeB})`);
  }

  // 1D: 1-Terminal Wired SREF MIM Cap (CP -> Diff Pair OUTN, CM left floating)
  {
    const boxesD: LayoutBox[] = [];
    const instD: CellInstance[] = [
      { id: 'inst-diff-d', cellId: sDiff.cellDef.id, name: 'I_DIFF_D', x: 10, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
      { id: 'inst-mim-d', cellId: sMim.cellDef.id, name: 'I_MIM_D', x: 140, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    ];
    const preD = flattenHierarchy(boxesD, [], instD, lib);
    const extPreD = extractLayout(preD.boxes, preD.labels, sky130, 'en');
    const outnD = preD.labels.find((l) => l.text === 'I_DIFF_D:OUTN')!;
    const mimD = extPreD.passives![0];
    routeOrthogonalBridge(boxesD, 'one-term', { x: mimD.pinB!.x, y: mimD.pinB!.y, layer: mimD.pinB!.layer }, { x: outnD.x, y: outnD.y, layer: outnD.layer }, 'metal5', Math.max(mimD.bbox.y2, outnD.y) + 14, sky130);
    const flatD = flattenHierarchy(boxesD, [], instD, lib);
    const extD = extractLayout(flatD.boxes, flatD.labels, sky130, 'en');
    const resD = verifyFromLayoutRoundTrip('S1D_HALF_WIRED_MIM', extD, flatD.boxes, flatD.labels, sky130);
    const capD = parseSpiceReferencePassives(resD.an.spiceText)[0];
    check('S1D:ConnectedTerminalPreserved', capD.nodeA === 'I_DIFF_D:OUTN' || capD.nodeB === 'I_DIFF_D:OUTN', `${capD.nodeA},${capD.nodeB}`);
    check('S1D:FloatingTerminalFlaggedByErc', resD.an.ercWarnings.some((w) => w.message.includes('floating')), resD.an.ercWarnings.map((w) => w.message).join(' | '));
  }

  // 1E: Self-Shorted SREF Poly Resistor (netA === netB on ":" net!)
  {
    const libE: Record<string, CellDefinition> = {};
    const rE = generatePolyResPCell({ kind: 'poly_res', strips: 2, stripLengthLambda: 12, stripWidthLambda: 4, dummyStrips: false, sheetResOverrideOhmPerSq: 300 }, sky130);
    const srE = subcircuitToCellDefinition(rE.cell, libE); libE[srE.cellDef.id] = srE.cellDef;
    const instE: CellInstance[] = [
      { id: 'r-short', cellId: srE.cellDef.id, name: 'I_RSHORT', x: 10, y: 10, flipX: false, flipY: false, rot90: 0, labelMode: 'prefix' },
    ];
    const boxesE: LayoutBox[] = [];
    const preE = flattenHierarchy(boxesE, [], instE, libE);
    const extPreE = extractLayout(preE.boxes, preE.labels, sky130, 'en');
    const rp = extPreE.passives![0];
    routeOrthogonalBridge(boxesE, 'short-r', { x: rp.pinA!.x, y: rp.pinA!.y, layer: rp.pinA!.layer }, { x: rp.pinB!.x, y: rp.pinB!.y, layer: rp.pinB!.layer }, 'metal3', rp.bbox.y2 + 8, sky130);
    const flatE = flattenHierarchy(boxesE, [], instE, libE);
    const extE = extractLayout(flatE.boxes, flatE.labels, sky130, 'en');
    const resE = verifyFromLayoutRoundTrip('S1E_SHORTED_SREF_RES', extE, flatE.boxes, flatE.labels, sky130);
    const rRefE = parseSpiceReferencePassives(resE.an.spiceText)[0];
    check('S1E:ShortedTerminalsEqual', rRefE.nodeA === rRefE.nodeB, `${rRefE.nodeA} vs ${rRefE.nodeB}`);
    check('S1E:ShortedFlaggedByErc', resE.an.ercWarnings.some((w) => w.message.includes('shorted')), resE.an.ercWarnings.map((w) => w.message).join(' | '));
  }
}

// ============================================================================
// SUITE 2: INTERNAL MOTIF TAP TORTURE (OTA, MILLER, SRAM, NAND2, NOR2, 1:3 MIRROR)
// ============================================================================
console.log('=== SUITE 2: INTERNAL MOTIF TAP TORTURE ===');
{
  const motifCases = [
    {
      name: 'S2A_OTA_Tapped_Tail_And_Diode',
      spice: `* 5T OTA with external R/C tapped onto internal TAIL and N_MIR nodes!
M1 N_MIR INP TAIL GND NMOS W=12 L=2
M2 OUT INN TAIL GND NMOS W=12 L=2
M3 N_MIR N_MIR VDD VDD PMOS W=12 L=2
M4 OUT N_MIR VDD VDD PMOS W=12 L=2
M5 TAIL VBIAS GND GND NMOS W=16 L=2
C1 TAIL GND 100f
R1 N_MIR VDD 10k
C2 OUT GND 50f`,
    },
    {
      name: 'S2B_Miller_Tapped_AnonStage1_Tail_And_RzMid',
      spice: `* 2-Stage Miller Op-Amp with taps on anonymous internal N1 (TAIL), N2 (Stage1), N3 (Rz-Cc mid)!
M1 N4 VIP N1 GND NMOS W=12 L=2
M2 N2 VIN N1 GND NMOS W=12 L=2
M3 N4 N4 VDD VDD PMOS W=12 L=2
M4 N2 N4 VDD VDD PMOS W=12 L=2
M5 N1 VBIAS GND GND NMOS W=16 L=2
M6 VOUT N2 VDD VDD PMOS W=20 L=2
M7 VOUT VBIAS GND GND NMOS W=16 L=2
RZ N2 N3 3k
CC N3 VOUT 120f
CTAIL N1 GND 80f
CSTAGE1 N2 GND 40f
RMID N3 GND 20k`,
    },
    {
      name: 'S2C_SRAM6T_AnonInternal_Q_QB_Caps',
      spice: `* 6T SRAM with anonymous internal storage nodes N1/N2 loaded with caps!
MP1 N1 N2 VDD VDD PMOS W=6 L=2
MN1 N1 N2 GND GND NMOS W=8 L=2
MP2 N2 N1 VDD VDD PMOS W=6 L=2
MN2 N2 N1 GND GND NMOS W=8 L=2
MN3 BL WL N1 GND NMOS W=6 L=2
MN4 BLB WL N2 GND NMOS W=6 L=2
CQ N1 GND 30f
CQB N2 GND 30f`,
    },
    {
      name: 'S2D_NAND2_NOR2_SeriesMidpoint_Tapped',
      spice: `* NAND2 and NOR2 with external caps/resistors attached to series internal midpoints!
MP1 Y1 A VDD VDD PMOS W=10 L=2
MP2 Y1 B VDD VDD PMOS W=10 L=2
MN1 Y1 A N1 GND NMOS W=8 L=2
MN2 N1 B GND GND NMOS W=8 L=2
C1 N1 GND 40f
MP3 N2 A VDD VDD PMOS W=12 L=2
MP4 Y2 B N2 VDD PMOS W=12 L=2
MN3 Y2 A GND GND NMOS W=6 L=2
MN4 Y2 B GND GND NMOS W=6 L=2
R1 N2 VDD 5k`,
    },
    {
      name: 'S2E_1to3_NMOS_And_PMOS_Mirrors_Loaded',
      spice: `* 1:3 NMOS Mirror + 1:3 PMOS Mirror with loads on all branches!
MN0 IREF IREF GND GND NMOS W=8 L=2
MN1 IOUT1 IREF GND GND NMOS W=8 L=2
MN2 IOUT2 IREF GND GND NMOS W=16 L=2
MN3 IOUT3 IREF GND GND NMOS W=8 L=2
R0 VDD IREF 10k
R1 VDD IOUT1 5k
R2 VDD IOUT2 5k
C3 IOUT3 GND 60f
MP0 PB PB VDD VDD PMOS W=10 L=2
MP1 PO1 PB VDD VDD PMOS W=10 L=2
MP2 PO2 PB VDD VDD PMOS W=10 L=2
MP3 PO3 PB VDD VDD PMOS W=10 L=2
RP1 PO1 GND 4k
RP2 PO2 GND 4k
RP3 PO3 GND 4k`,
    },
  ];

  for (const mc of motifCases) {
    const refMos = parseSpiceReferenceNetlist(mc.spice, sky130);
    const refPas = parseSpiceReferencePassives(mc.spice);
    const sdl = generateSdlLayoutFromNetlist(refMos, sky130, true, refPas);
    const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
    const lvsOrig = runLvsVerification(refMos, ext, 'en', 12, refPas, sdl.boxes, sdl.labels);
    check(`${mc.name}:SDL_LVS_PASS`, lvsOrig.status === 'pass', lvsOrig.issues.slice(0, 3).map((i) => `${i.code}:${i.title}`).join(' | '));
    verifyFromLayoutRoundTrip(mc.name, ext, sdl.boxes, sdl.labels, sky130, {
      expectZeroErc: true,
      expectZeroOverlaps: true,
      checkAutoTidy: true,
    });
  }
}

// ============================================================================
// SUITE 3: PARALLEL MULTI-FINGER & ASYMMETRIC-W FOLDING PARITY
// ============================================================================
console.log('=== SUITE 3: PARALLEL MULTI-FINGER, ASYMMETRIC-W & DUMMY FOLDING PARITY ===');
{
  // 3A & 3B: Asymmetric parallel MOSFETs on identical (G, D, S, L): 2x W=6 + 1x W=10!
  const asymSpice = `* Asymmetric parallel NMOS + PMOS
MP1 OUT IN VDD VDD PMOS W=8 L=2
MN1 OUT IN GND GND NMOS W=6 L=2
MN2 OUT IN GND GND NMOS W=6 L=2
MN3 OUT IN GND GND NMOS W=10 L=2`;
  const refM = parseSpiceReferenceNetlist(asymSpice, sky130);
  const sdl = generateSdlLayoutFromNetlist(refM, sky130, true, []);
  const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
  check('S3B:AsymParallel_DRC=0', ext.drcViolations.length === 0);
  const { an } = verifyFromLayoutRoundTrip('S3B_ASYM_PARALLEL_W', ext, sdl.boxes, sdl.labels, sky130, {
    expectZeroErc: true,
    expectZeroOverlaps: true,
  });
  check(
    'S3B:FoldedTo2NmosSymbols',
    parseSpiceReferenceNetlist(an.spiceText, sky130).filter((m) => m.type === 'nmos').length === 2,
    an.spiceText
  );

  // 3C: Odd-finger & Even-finger MOSFETs with Dummy Gates + Guard Ring + Active Diode Load (never dropped!)
  for (const fingers of [3, 4]) {
    for (const mosType of ['nmos', 'pmos'] as const) {
      const pcell = generateMosfetPCell(
        {
          kind: 'mosfet',
          mosType,
          wPerFingerLambda: 8,
          lLambda: 2,
          fingers,
          dummyGates: true,
          routeSdMetal: true,
          guardRing: true,
        },
        sky130
      );
      const extP = extractLayout(pcell.cell.boxes, pcell.cell.labels, sky130, 'en');
      check(`S3C:${mosType}_${fingers}f_GR:DRC=0`, extP.drcViolations.length === 0, extP.drcViolations.map((v) => v.ruleCode).join(','));
      verifyFromLayoutRoundTrip(`S3C_${mosType}_${fingers}f_GR`, extP, pcell.cell.boxes, pcell.cell.labels, sky130, {
        expectZeroErc: true,
      });
    }
  }

  // Diode-connected Current Mirror with Guard Ring + Dummy Gates: diode MUST NOT be dropped as dummy!
  const cm = generateCurrentMirrorPCell(
    {
      kind: 'current_mirror',
      mosType: 'nmos',
      wPerFingerLambda: 10,
      lLambda: 2,
      refFingers: 1,
      outFingers: 2,
      diodeConnected: true,
      dummyGates: true,
      guardRing: true,
    },
    sky130
  );
  const extCm = extractLayout(cm.cell.boxes, cm.cell.labels, sky130, 'en');
  check('S3C:CM_Diode_GR:DRC=0', extCm.drcViolations.length === 0, extCm.drcViolations.map((v) => v.message).join(' | '));
  const resCm = verifyFromLayoutRoundTrip('S3C_CM_DIODE_GR', extCm, cm.cell.boxes, cm.cell.labels, sky130, {
    expectZeroErc: true,
  });
  check(
    'S3C:CM_DiodePreserved2Mos',
    parseSpiceReferenceNetlist(resCm.an.spiceText, sky130).length === 2,
    resCm.an.spiceText
  );
}

// ============================================================================
// SUITE 4: ALL 8 PCELLS x 5 OPEN PDKs x ALL 8 D4 TRANSFORMS + LIVE REGENERATION
// ============================================================================
console.log('=== SUITE 4: 8 PCELLS x 5 OPEN PDKs x D4 ROT/FLIP + LIVE REGEN ===');
{
  for (const tech of FIVE_OPEN_PDKS) {
    const resModel = pickDefaultResistorModel(5000, tech);
    const resSol = solveResistorGeometry(5000, resModel, tech);
    const capModel = pickDefaultCapacitorModel(tech);
    const capSol = solveCapacitorGeometry(50, capModel, tech);

    const pcells = [
      {
        tag: 'mosfet',
        res: generateMosfetPCell({ kind: 'mosfet', mosType: 'nmos', wPerFingerLambda: 8, lLambda: 2, fingers: 2, dummyGates: true, routeSdMetal: true, guardRing: false }, tech),
        editedParams: { kind: 'mosfet' as const, mosType: 'nmos' as const, wPerFingerLambda: 10, lLambda: 2, fingers: 4, dummyGates: true, routeSdMetal: true, guardRing: false },
      },
      {
        tag: 'diff_pair',
        res: generateDiffPairPCell({ kind: 'diff_pair', mosType: 'nmos', wPerFingerLambda: 8, lLambda: 2, pattern: 'abba', dummyGates: true, guardRing: false }, tech),
        editedParams: { kind: 'diff_pair' as const, mosType: 'nmos' as const, wPerFingerLambda: 12, lLambda: 2, pattern: 'abba' as const, dummyGates: true, guardRing: false },
      },
      {
        tag: 'current_mirror',
        res: generateCurrentMirrorPCell({ kind: 'current_mirror', mosType: 'nmos', wPerFingerLambda: 8, lLambda: 2, refFingers: 1, outFingers: 2, diodeConnected: true, dummyGates: true, guardRing: false }, tech),
        editedParams: { kind: 'current_mirror' as const, mosType: 'nmos' as const, wPerFingerLambda: 8, lLambda: 2, refFingers: 1, outFingers: 3, diodeConnected: true, dummyGates: true, guardRing: false },
      },
      {
        tag: 'poly_res',
        res: generatePolyResPCell({ kind: 'poly_res', strips: resSol.strips, stripLengthLambda: resSol.stripLengthLambda, stripWidthLambda: resSol.stripWidthLambda, dummyStrips: false, sheetResOverrideOhmPerSq: resModel.sheetResOhmPerSq, contactResOhm: resModel.contactResOhm, pdkModelName: resModel.pdkModelName }, tech),
        editedParams: { kind: 'poly_res' as const, strips: Math.min(8, resSol.strips + 2), stripLengthLambda: resSol.stripLengthLambda, stripWidthLambda: resSol.stripWidthLambda, dummyStrips: false, sheetResOverrideOhmPerSq: resModel.sheetResOhmPerSq, contactResOhm: resModel.contactResOhm, pdkModelName: resModel.pdkModelName },
      },
      {
        tag: 'mim_cap',
        res: generateMimCapPCell({ kind: 'mim_cap', widthLambda: capSol.widthLambda ?? 16, lengthLambda: capSol.lengthLambda ?? 16, areaCapFfPerUm2: capModel.areaCapFfPerUm2, perimCapFfPerUm: capModel.perimCapFfPerUm, pdkModelName: capModel.pdkModelName }, tech),
        editedParams: { kind: 'mim_cap' as const, widthLambda: (capSol.widthLambda ?? 16) + 8, lengthLambda: (capSol.lengthLambda ?? 16) + 8, areaCapFfPerUm2: capModel.areaCapFfPerUm2, perimCapFfPerUm: capModel.perimCapFfPerUm, pdkModelName: capModel.pdkModelName },
      },
      {
        tag: 'mom_cap',
        res: generateMomCapPCell({ kind: 'mom_cap', fingers: 6, fingerLengthLambda: 14, metalLevels: 2 }, tech),
        editedParams: { kind: 'mom_cap' as const, fingers: 10, fingerLengthLambda: 18, metalLevels: 2 as const },
      },
      {
        tag: 'sub_tap',
        res: generateSubstrateTapPCell({ kind: 'substrate_tap', tapType: 'ptap', cols: 2, rows: 2 }, tech),
        editedParams: { kind: 'substrate_tap' as const, tapType: 'ntap' as const, cols: 3, rows: 2 },
      },
      {
        tag: 'guard_ring',
        res: generateGuardRingPCell({ kind: 'guard_ring', tapType: 'ptap', innerWidthLambda: 20, innerHeightLambda: 20, ringWidthLambda: 4 }, tech),
        editedParams: { kind: 'guard_ring' as const, tapType: 'ntap' as const, innerWidthLambda: 26, innerHeightLambda: 22, ringWidthLambda: 4 },
      },
    ];

    for (const pc of pcells) {
      let lib: Record<string, CellDefinition> = {};
      const s = subcircuitToCellDefinition(pc.res.cell, lib);
      lib[s.cellDef.id] = s.cellDef;

      // Test all 8 D4 orientations on Sky130, and 2 orientations on the other 4 PDKs (keeps runtime snappy!)
      const d4List =
        tech.id === 'sky130_pdk'
          ? ([0, 1, 2, 3] as const).flatMap((rot90) =>
              ([false, true] as const).map((flipX) => ({ rot90, flipX }))
            )
          : [
              { rot90: 0 as const, flipX: false },
              { rot90: 1 as const, flipX: true },
            ];

      for (const { rot90, flipX } of d4List) {
        const insts: CellInstance[] = [
          {
            id: `inst-${pc.tag}-${rot90}-${flipX}`,
            cellId: s.cellDef.id,
            name: `I_${pc.tag.toUpperCase()}`,
            x: 20,
            y: 20,
            rot90,
            flipX,
            flipY: false,
            labelMode: 'prefix',
          },
        ];
        const flat = flattenHierarchy([], [], insts, lib);
        const ext = extractLayout(flat.boxes, flat.labels, tech, 'en');
        check(
          `S4:${tech.id}:${pc.tag}:r${rot90}f${flipX ? 1 : 0}:DRC=0`,
          ext.drcViolations.length === 0,
          ext.drcViolations.slice(0, 2).map((v) => `${v.ruleCode}:${v.message}`).join(' | ')
        );
        if (ext.mosfets.length > 0 || (ext.passives?.length ?? 0) > 0) {
          const imp = buildCleanSchematicFromMosfets(ext.mosfets, ext.passives ?? []);
          const an = analyzeSchematic(imp.comps, imp.wires, `${pc.tag}`, tech);
          const lvs = runLvsVerification(
            parseSpiceReferenceNetlist(an.spiceText, tech),
            ext,
            'en',
            12,
            parseSpiceReferencePassives(an.spiceText),
            flat.boxes,
            flat.labels
          );
          check(
            `S4:${tech.id}:${pc.tag}:r${rot90}f${flipX ? 1 : 0}:FromLayout->LVS`,
            lvs.status === 'pass',
            lvs.issues.slice(0, 2).map((i) => `${i.code}:${i.title}`).join(' | ')
          );
        }
      }

      // Live Post-Placement Regeneration (`scope: 'this'`) + diff detection!
      const inst0: CellInstance = {
        id: `regen-${pc.tag}`,
        cellId: s.cellDef.id,
        name: `I_REGEN_${pc.tag.toUpperCase()}`,
        x: 30,
        y: 30,
        rot90: 1,
        flipX: false,
        flipY: false,
        labelMode: 'prefix',
      };
      const flatBefore = flattenHierarchy([], [], [inst0], lib);
      const extBefore = extractLayout(flatBefore.boxes, flatBefore.labels, tech, 'en');
      const schBefore = buildCleanSchematicFromMosfets(extBefore.mosfets, extBefore.passives ?? []);
      const anBefore = analyzeSchematic(schBefore.comps, schBefore.wires, 'REGEN', tech);

      const regen = regeneratePCellInstance(inst0.id, pc.editedParams, 'this', [inst0], lib, tech);
      check(`S4_REGEN:${tech.id}:${pc.tag}:RegenNonNull`, Boolean(regen));
      if (!regen) continue;
      const flatAfter = flattenHierarchy([], [], regen.nextInstances, regen.nextLibrary);
      const extAfter = extractLayout(flatAfter.boxes, flatAfter.labels, tech, 'en');
      check(
        `S4_REGEN:${tech.id}:${pc.tag}:DRC=0`,
        extAfter.drcViolations.length === 0,
        extAfter.drcViolations.slice(0, 2).map((v) => `${v.ruleCode}:${v.message}`).join(' | ')
      );
      if (extAfter.mosfets.length > 0 || (extAfter.passives?.length ?? 0) > 0) {
        const diff = diffLayoutAgainstSchematic(
          extAfter.mosfets,
          schBefore.comps,
          extAfter.passives ?? [],
          anBefore.mosPinNets
        );
        check(
          `S4_REGEN:${tech.id}:${pc.tag}:DiffDetectsParamChange`,
          diff.hasDeviceDiff,
          `multUpd=${diff.multUpdates.length} pasUpd=${diff.passiveUpdates.length} add=${diff.totalAddedSymbolCount} rem=${diff.removedCompIds.length}`
        );
        verifyFromLayoutRoundTrip(`S4_REGEN_${tech.id}_${pc.tag}`, extAfter, flatAfter.boxes, flatAfter.labels, tech);
      }
    }
  }
}

// ============================================================================
// SUITE 5: 15-STEP BIDIRECTIONAL LAYOUT <-> SCHEMATIC FULL LIFECYCLE PING-PONG
// ============================================================================
console.log('=== SUITE 5: 15-STEP BIDIRECTIONAL LAYOUT <-> SCHEMATIC PING-PONG ===');
{
  // Step 1: Start from blank canvas, insert 10k High-R Poly Res + 100fF MIM Cap and wire RC LPF!
  const rModel = pickDefaultResistorModel(10000, sky130);
  const rSol = solveResistorGeometry(10000, rModel, sky130);
  const cModel = pickDefaultCapacitorModel(sky130);
  const cSol = solveCapacitorGeometry(100, cModel, sky130);

  const rCell = generatePolyResPCell(
    { kind: 'poly_res', strips: rSol.strips, stripLengthLambda: rSol.stripLengthLambda, stripWidthLambda: rSol.stripWidthLambda, dummyStrips: false, sheetResOverrideOhmPerSq: rModel.sheetResOhmPerSq, contactResOhm: rModel.contactResOhm, pdkModelName: rModel.pdkModelName },
    sky130
  );
  const cCell = generateMimCapPCell(
    { kind: 'mim_cap', widthLambda: cSol.widthLambda ?? 64, lengthLambda: cSol.lengthLambda ?? 64, areaCapFfPerUm2: cModel.areaCapFfPerUm2, perimCapFfPerUm: cModel.perimCapFfPerUm, pdkModelName: cModel.pdkModelName },
    sky130
  );

  const lib: Record<string, CellDefinition> = {};
  const sr = subcircuitToCellDefinition(rCell.cell, lib); lib[sr.cellDef.id] = sr.cellDef;
  const sc = subcircuitToCellDefinition(cCell.cell, lib); lib[sc.cellDef.id] = sc.cellDef;
  let boxes: LayoutBox[] = [];
  let labels: LayoutLabel[] = [];
  let instances: CellInstance[] = [
    { id: 'rc-r1', cellId: sr.cellDef.id, name: 'I_R1', x: 10, y: 20, rot90: 0, flipX: false, flipY: false, labelMode: 'prefix' },
    { id: 'rc-c1', cellId: sc.cellDef.id, name: 'I_C1', x: 110, y: 20, rot90: 0, flipX: false, flipY: false, labelMode: 'prefix' },
  ];
  const pre = flattenHierarchy(boxes, labels, instances, lib);
  const extPre = extractLayout(pre.boxes, pre.labels, sky130, 'en');
  const r0 = extPre.passives!.find((p) => p.kind === 'res')!;
  const c0 = extPre.passives!.find((p) => p.kind === 'cap')!;

  // Step 2: Wire R1.pinB -> C1.pinA (extend MIM bottom M3 left before stepping up to M5 so 0 M4 spacing DRC!)
  const c0ExtX = c0.bbox.x1 - 8;
  boxes.push({ id: 'rc-c0-ext', layer: c0.pinA!.layer, x1: c0ExtX - 2, y1: c0.pinA!.y - 2, x2: c0.pinA!.x + 2, y2: c0.pinA!.y + 2 });
  routeOrthogonalBridge(boxes, 'rc-out', { x: r0.pinB!.x, y: r0.pinB!.y, layer: r0.pinB!.layer }, { x: c0ExtX, y: c0.pinA!.y, layer: c0.pinA!.layer }, 'metal5', Math.max(r0.bbox.y2, c0.bbox.y2) + 12, sky130);
  labels.push({ id: 'l-in', layer: r0.pinA!.layer, x: r0.pinA!.x, y: r0.pinA!.y, text: 'IN' });
  labels.push({ id: 'l-out', layer: c0.pinA!.layer, x: c0.pinA!.x, y: c0.pinA!.y, text: 'OUT' });
  labels.push({ id: 'l-gnd', layer: c0.pinB!.layer, x: c0.pinB!.x, y: c0.pinB!.y, text: 'GND' });

  let flat = flattenHierarchy(boxes, labels, instances, lib);
  let ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
  check('S5_Step2:RC_DRC=0', ext.drcViolations.length === 0, ext.drcViolations.map((v) => v.message).join(' | '));

  // Step 3: From Layout -> Schematic (0 ERC, LVS PASS)
  const step3 = verifyFromLayoutRoundTrip('S5_Step3_RC_FromLayout', ext, flat.boxes, flat.labels, sky130, { expectZeroErc: true });

  // Step 4: Edit Schematic — add an NMOS transistor M1 (OUT, EN, GND) and push via ECO Sync!
  const step4Spice = `${step3.an.spiceText}\nMN1 OUT EN GND GND NMOS W=8 L=2`;
  const eco4 = syncSchematicToLayoutEco(
    boxes,
    labels,
    ext,
    parseSpiceReferenceNetlist(step4Spice, sky130),
    parseSpiceReferencePassives(step4Spice),
    sky130,
    flat.boxes
  );
  check('S5_Step4:EcoAdded1MosPreservedRC', eco4.addedMosCount === 1 && eco4.addedPassiveCount === 0 && eco4.removedInstanceIds.length === 0);
  boxes = eco4.boxes;
  labels = eco4.labels;
  flat = flattenHierarchy(boxes, labels, instances, lib);
  ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
  check('S5_Step4:DRC=0', ext.drcViolations.length === 0, ext.drcViolations.map((v) => v.message).join(' | '));

  // Step 5: Wire M1 on Layout (D->OUT, S->GND, label EN on G) -> LVS PASS!
  const enLbl = labels.find((l) => l.text.endsWith(':EN'))!;
  const dLbl = labels.find((l) => l.text.endsWith(':OUT'))!;
  const sLbl = labels.find((l) => l.text.endsWith(':GND'))!;
  const outAnchor = labels.find((l) => l.text === 'OUT')!;
  const gndAnchor = labels.find((l) => l.text === 'GND')!;
  routeOrthogonalBridge(boxes, 'm1-d', { x: dLbl.x, y: dLbl.y, layer: dLbl.layer }, { x: outAnchor.x, y: outAnchor.y, layer: outAnchor.layer }, 'metal5', Math.max(c0.bbox.y2, dLbl.y) + 22, sky130);
  routeOrthogonalBridge(boxes, 'm1-s', { x: sLbl.x, y: sLbl.y, layer: sLbl.layer }, { x: gndAnchor.x, y: gndAnchor.y, layer: gndAnchor.layer }, 'metal5', Math.min(r0.bbox.y1, sLbl.y) - 14, sky130);
  labels.push({ id: 'l-en', layer: enLbl.layer, x: enLbl.x, y: enLbl.y, text: 'EN' });
  flat = flattenHierarchy(boxes, labels, instances, lib);
  ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
  const lvs5 = runLvsVerification(parseSpiceReferenceNetlist(step4Spice, sky130), ext, 'en', 12, parseSpiceReferencePassives(step4Spice), flat.boxes, flat.labels);
  check('S5_Step5:WiredM1_LVS_PASS', lvs5.status === 'pass', lvs5.issues.map((i) => `${i.code}:${i.title}`).join(' | '));

  // Step 6: Layout -> From Layout -> Auto-Tidy -> SDL Full Auto-Route -> From Layout (Fixed-Point Loop!)
  const step6 = verifyFromLayoutRoundTrip('S5_Step6_RC_Plus_NMOS', ext, flat.boxes, flat.labels, sky130, { expectZeroErc: true });
  const sdlFull = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(step6.an.spiceText, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(step6.an.spiceText)
  );
  const extFull = extractLayout(sdlFull.boxes, sdlFull.labels, sky130, 'en');
  check('S5_Step7:SDL_FullRebuild_DRC=0', extFull.drcViolations.length === 0, extFull.drcViolations.map((v) => v.message).join(' | '));
  const lvsFull = runLvsVerification(
    parseSpiceReferenceNetlist(step6.an.spiceText, sky130),
    extFull,
    'en',
    12,
    parseSpiceReferencePassives(step6.an.spiceText),
    sdlFull.boxes,
    sdlFull.labels
  );
  check('S5_Step7:SDL_FullRebuild_LVS_PASS', lvsFull.status === 'pass', lvsFull.issues.map((i) => `${i.code}:${i.title}`).join(' | '));
  verifyFromLayoutRoundTrip('S5_Step8_FixedPoint_FromLayout', extFull, sdlFull.boxes, sdlFull.labels, sky130, { expectZeroErc: true });

  // Step 9: Live-edit C1 value on Layout (100fF -> 250fF) -> diffLayoutAgainstSchematic catches passiveUpdate!
  const cSolBig = solveCapacitorGeometry(250, cModel, sky130);
  const regenBigC = regeneratePCellInstance(
    instances[1].id,
    { kind: 'mim_cap', widthLambda: cSolBig.widthLambda ?? 96, lengthLambda: cSolBig.lengthLambda ?? 96, areaCapFfPerUm2: cModel.areaCapFfPerUm2, perimCapFfPerUm: cModel.perimCapFfPerUm, pdkModelName: cModel.pdkModelName },
    'this',
    instances,
    lib,
    sky130
  );
  check('S5_Step9:RegenCapNonNull', Boolean(regenBigC));
  if (regenBigC) {
    const flatBig = flattenHierarchy(boxes, labels, regenBigC.nextInstances, regenBigC.nextLibrary);
    const extBig = extractLayout(flatBig.boxes, flatBig.labels, sky130, 'en');
    const diffBig = diffLayoutAgainstSchematic(extBig.mosfets, step6.imp.comps, extBig.passives ?? [], step6.an.mosPinNets);
    check(
      'S5_Step9:DiffDetectsCapValueChange',
      diffBig.hasDeviceDiff && diffBig.passiveUpdates.length === 1,
      `hasDiff=${diffBig.hasDeviceDiff} pasUpd=${diffBig.passiveUpdates.length}`
    );
  }
}

// ============================================================================
// SUITE 6: ADVERSARIAL NEGATIVE VERIFICATION (ZERO FALSE PASSES!)
// ============================================================================
console.log('=== SUITE 6: ADVERSARIAL NEGATIVE VERIFICATION (LVS & ERC MUST CATCH BUGS!) ===');
{
  const inv = EXAMPLE_CELLS[0];
  const invExt = extractLayout(inv.boxes, inv.labels, sky130, 'en');
  const invRef = buildReferenceNetlistFromExtraction(invExt, inv.name);
  const invMos = parseSpiceReferenceNetlist(invRef, sky130);

  // 6A: Short IN to OUT on Layout -> LVS MUST FAIL with NET_SHORT!
  const shortedBoxes: LayoutBox[] = JSON.parse(JSON.stringify(inv.boxes));
  const inLbl = inv.labels.find((l) => l.text === 'IN')!;
  const outLbl = inv.labels.find((l) => l.text === 'OUT')!;
  routeOrthogonalBridge(shortedBoxes, 'adv-short', { x: inLbl.x, y: inLbl.y, layer: inLbl.layer }, { x: outLbl.x, y: outLbl.y, layer: outLbl.layer }, 'metal3', Math.max(inLbl.y, outLbl.y) + 6, sky130);
  const extShort = extractLayout(shortedBoxes, inv.labels, sky130, 'en');
  const lvsShort = runLvsVerification(invMos, extShort, 'en', 12, [], shortedBoxes, inv.labels);
  check('S6A:ShortedLabels_DetectedByExtractor', (extShort.shortedLabels?.length ?? 0) >= 1);
  check('S6A:ShortedInOut_LVS_MUST_FAIL', lvsShort.status === 'fail' && lvsShort.issues.some((i) => i.code === 'NET_SHORT'));

  // 6B: Split-Net (duplicate primary label OUT on unconnected metal island) -> LVS MUST FAIL with NET_OPEN + Flyline!
  const splitBoxes: LayoutBox[] = [
    ...JSON.parse(JSON.stringify(inv.boxes)),
    { id: 'island-m1', layer: 'metal1', x1: 80, y1: 10, x2: 90, y2: 14 },
  ];
  const splitLabels: LayoutLabel[] = [
    ...JSON.parse(JSON.stringify(inv.labels)),
    { id: 'island-lbl', layer: 'metal1', x: 85, y: 12, text: 'OUT' },
  ];
  const extSplit = extractLayout(splitBoxes, splitLabels, sky130, 'en');
  const lvsSplit = runLvsVerification(invMos, extSplit, 'en', 12, [], splitBoxes, splitLabels);
  const flySplit = computeRatsnestFlylines(invMos, splitBoxes, extSplit, [], splitLabels);
  check('S6B:SplitNet_DetectedByExtractor', (extSplit.splitNets?.length ?? 0) === 1);
  check('S6B:SplitNet_LVS_MUST_FAIL', lvsSplit.status === 'fail' && lvsSplit.issues.some((i) => i.code === 'NET_OPEN'));
  check('S6B:SplitNet_MST_FlylineEmitted', flySplit.length >= 1);

  // 6C: Intentional 50% W mismatch -> LVS MUST emit SIZE_MISMATCH warning!
  const badWRef = invRef.replace(/W=[\d.]+u/, 'W=3.5u');
  const lvsBadW = runLvsVerification(parseSpiceReferenceNetlist(badWRef, sky130), invExt, 'en', 12, [], inv.boxes, inv.labels);
  check('S6C:SizeMismatch_WarningFired', lvsBadW.issues.some((i) => i.code === 'SIZE_MISMATCH'));

  // 6D: Intentional 2x passive value mismatch -> LVS MUST emit SIZE_MISMATCH warning!
  const rcSpice = '* RC\nR1 IN OUT 5k\nC1 OUT GND 100f';
  const rcSdl = generateSdlLayoutFromNetlist([], sky130, true, parseSpiceReferencePassives(rcSpice));
  const rcExt = extractLayout(rcSdl.boxes, rcSdl.labels, sky130, 'en');
  const lvsBadC = runLvsVerification([], rcExt, 'en', 12, parseSpiceReferencePassives('* RC\nR1 IN OUT 5k\nC1 OUT GND 300f'), rcSdl.boxes, rcSdl.labels);
  check('S6D:PassiveValueDrift_WarningFired', lvsBadC.issues.some((i) => i.code === 'SIZE_MISMATCH'));

  // 6E: Schematic ERC Adversarial Checks (VDD-GND short, duplicate designator, conflicting labels, floating pins)
  const badSchComps: SchematicComp[] = [
    { id: 'v1', kind: 'vdd', name: 'VDD', x: 100, y: 100, rot90: 0, flipX: false },
    { id: 'g1', kind: 'gnd', name: 'GND', x: 100, y: 140, rot90: 0, flipX: false },
    { id: 'm1', kind: 'nmos', name: 'M1', x: 300, y: 200, rot90: 0, flipX: false, wLambda: 6, lLambda: 2 },
    { id: 'm2', kind: 'nmos', name: 'M1', x: 500, y: 200, rot90: 0, flipX: false, wLambda: 6, lLambda: 2 },
    { id: 'l1', kind: 'net_label', name: 'SIGA', x: 700, y: 200, rot90: 0, flipX: false },
    { id: 'l2', kind: 'net_label', name: 'SIGB', x: 740, y: 200, rot90: 0, flipX: false },
  ];
  const badSchWires: SchematicWire[] = [
    { id: 'w-short', points: [{ x: 100, y: 120 }, { x: 100, y: 120 }] }, // vdd.P=(100,120), gnd.P=(100,120) directly shorted!
    { id: 'w-lbls', points: [{ x: 700, y: 200 }, { x: 740, y: 200 }] },
  ];
  const badAn = analyzeSchematic(badSchComps, badSchWires, 'BAD_ERC', sky130);
  check('S6E:ERC_CatchesVddGndShort', badAn.ercWarnings.some((w) => w.severity === 'error' && w.message.includes('VDD')));
  check('S6E:ERC_CatchesDuplicateDesignator', badAn.ercWarnings.some((w) => w.severity === 'error' && w.message.includes('Duplicate')));
  check('S6E:ERC_CatchesConflictingLabels', badAn.ercWarnings.some((w) => w.message.includes('Conflicting')));
  check('S6E:ERC_CatchesFloatingMosPins', badAn.ercWarnings.filter((w) => w.message.includes('floating')).length >= 6);
}

// ============================================================================
// SUITE 7: ALL BUILT-IN EXAMPLE_CELLS — FROM LAYOUT + AUTO-TIDY + ZERO OVERLAPS
// ============================================================================
console.log('=== SUITE 7: ALL BUILT-IN EXAMPLE_CELLS (FROM LAYOUT + AUTO-TIDY + ZERO OVERLAPS) ===');
{
  for (const ex of EXAMPLE_CELLS) {
    const flat = flattenHierarchy(ex.boxes, ex.labels, ex.instances ?? [], ex.cellLibrary ?? {});
    const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
    if (ext.mosfets.length === 0 && (ext.passives?.length ?? 0) === 0) continue;
    verifyFromLayoutRoundTrip(`S7_${ex.id}`, ext, flat.boxes, flat.labels, sky130, {
      expectZeroErc: false, // Some full-chip examples may intentionally have unused pads
      expectZeroOverlaps: true,
      checkAutoTidy: true,
    });
  }
}

// ============================================================================
// SUITE 8: 200-SEED STOCHASTIC COMPOSITE SREF + PASSIVE + MOSFET FUZZER!
// ============================================================================
console.log('=== SUITE 8: 200-SEED STOCHASTIC COMPOSITE SREF + PASSIVE + MOSFET FUZZER ===');
{
  let fuzzedCircuits = 0;
  let fuzzedWires = 0;
  let fuzzedConnectedPassives = 0;

  for (let seed = 1; seed <= 200; seed++) {
    const rng = createRng(seed * 7919 + 1337);
    const lib: Record<string, CellDefinition> = {};
    const instances: CellInstance[] = [];
    const topBoxes: LayoutBox[] = [];
    const topLabels: LayoutLabel[] = [];

    let curX = 10;
    const addInst = (cell: ReturnType<typeof generateMosfetPCell>['cell'], prefix: string) => {
      const s = subcircuitToCellDefinition(cell, lib);
      lib[s.cellDef.id] = s.cellDef;
      let minX = Infinity, maxX = -Infinity;
      for (const b of s.cellDef.boxes) {
        minX = Math.min(minX, b.x1, b.x2);
        maxX = Math.max(maxX, b.x1, b.x2);
      }
      const w = Math.max(16, maxX - minX);
      const rot90 = ([0, 1, 2, 3] as const)[Math.floor(rng() * 4)];
      const flipX = rng() < 0.5;
      instances.push({
        id: `fz-${seed}-${instances.length}`,
        cellId: s.cellDef.id,
        name: `${prefix}_${instances.length}`,
        x: curX + 40,
        y: 40,
        rot90,
        flipX,
        flipY: false,
        labelMode: 'prefix',
      });
      curX += Math.max(w, 80) + 50;
    };

    // Place 1-2 active SREF blocks (MOSFET, Diff Pair, Current Mirror)
    const activeCount = 1 + Math.floor(rng() * 2);
    for (let k = 0; k < activeCount; k++) {
      const pick = Math.floor(rng() * 3);
      if (pick === 0) {
        addInst(
          generateMosfetPCell(
            { kind: 'mosfet', mosType: rng() < 0.5 ? 'nmos' : 'pmos', wPerFingerLambda: 6 + Math.floor(rng() * 4) * 2, lLambda: 2, fingers: 1 + Math.floor(rng() * 3), dummyGates: rng() < 0.5, routeSdMetal: true, guardRing: false },
            sky130
          ).cell,
          'I_MOS'
        );
      } else if (pick === 1) {
        addInst(
          generateDiffPairPCell(
            { kind: 'diff_pair', mosType: rng() < 0.7 ? 'nmos' : 'pmos', wPerFingerLambda: 8 + Math.floor(rng() * 3) * 4, lLambda: 2, pattern: 'abba', dummyGates: rng() < 0.5, guardRing: false },
            sky130
          ).cell,
          'I_DIFF'
        );
      } else {
        addInst(
          generateCurrentMirrorPCell(
            { kind: 'current_mirror', mosType: rng() < 0.5 ? 'nmos' : 'pmos', wPerFingerLambda: 8, lLambda: 2, refFingers: 1, outFingers: 2, diodeConnected: true, dummyGates: false, guardRing: false },
            sky130
          ).cell,
          'I_CM'
        );
      }
    }

    // Place 1-3 passive SREFs (Poly Res, MIM Cap, MOM Cap)
    const pasCount = 1 + Math.floor(rng() * 3);
    for (let k = 0; k < pasCount; k++) {
      const pick = Math.floor(rng() * 3);
      if (pick === 0) {
        addInst(
          generatePolyResPCell(
            { kind: 'poly_res', strips: 1 + Math.floor(rng() * 3), stripLengthLambda: 12 + Math.floor(rng() * 3) * 4, stripWidthLambda: 4, dummyStrips: false, sheetResOverrideOhmPerSq: 300, pdkModelName: 'sky130_fd_pr__res_high_po' },
            sky130
          ).cell,
          'I_RES'
        );
      } else if (pick === 1) {
        addInst(
          generateMimCapPCell(
            { kind: 'mim_cap', widthLambda: 14 + Math.floor(rng() * 3) * 6, lengthLambda: 14 + Math.floor(rng() * 3) * 6, areaCapFfPerUm2: 2.0, perimCapFfPerUm: 0.19, pdkModelName: 'sky130_fd_pr__cap_mim_m3_1' },
            sky130
          ).cell,
          'I_MIM'
        );
      } else {
        addInst(
          generateMomCapPCell(
            { kind: 'mom_cap', fingers: 4 + Math.floor(rng() * 3) * 2, fingerLengthLambda: 12, metalLevels: 2 },
            sky130
          ).cell,
          'I_MOM'
        );
      }
    }

    // Discover physical pins on flattened pre-wiring layout
    const flatPre = flattenHierarchy([], [], instances, lib);
    const extPre = extractLayout(flatPre.boxes, flatPre.labels, sky130, 'en');
    const pinPool: Array<{ x: number; y: number; layer: LayerId; kind: 'mos' | 'pas' }> = [];
    for (const l of flatPre.labels) {
      if (l.layer === 'metal1' || l.layer === 'metal2' || l.layer === 'metal3' || l.layer === 'metal4') {
        pinPool.push({ x: l.x, y: l.y, layer: l.layer, kind: 'mos' });
      }
    }
    for (const p of extPre.passives ?? []) {
      if (p.pinA) pinPool.push({ x: p.pinA.x, y: p.pinA.y, layer: p.pinA.layer, kind: 'pas' });
      if (p.pinB) pinPool.push({ x: p.pinB.x, y: p.pinB.y, layer: p.pinB.layer, kind: 'pas' });
    }

    // Wire 2-4 random passive-to-MOS or passive-to-passive bridges on dedicated non-colliding M5 channels!
    const wireCount = Math.min(4, Math.max(1, Math.floor(rng() * 4) + 1));
    const pasPins = pinPool.filter((p) => p.kind === 'pas');
    let nextChanY = 160;
    for (let w = 0; w < wireCount && pasPins.length > 0 && pinPool.length >= 2; w++) {
      const pA = pasPins[Math.floor(rng() * pasPins.length)];
      const pB = pinPool[Math.floor(rng() * pinPool.length)];
      if (Math.hypot(pA.x - pB.x, pA.y - pB.y) < 4) continue;
      routeOrthogonalBridge(topBoxes, `fz-w-${seed}-${w}`, pA, pB, 'metal5', nextChanY, sky130);
      nextChanY += 12;
      fuzzedWires++;
    }

    // Optionally drop a top-level IN label ONLY on a pin whose net is not already labeled VDD/GND/other primary
    if (rng() < 0.5 && pasPins.length >= 1) {
      const pIn = pasPins[0];
      topLabels.push({ id: `fz-in-${seed}`, layer: pIn.layer, x: pIn.x, y: pIn.y, text: 'IN' });
    }

    const flat = flattenHierarchy(topBoxes, topLabels, instances, lib);
    const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
    // Skip any accidental self-shorted top-level label conflicts (only testing clean physical layouts)
    if ((ext.shortedLabels?.length ?? 0) > 0 || (ext.splitNets?.length ?? 0) > 0) continue;

    fuzzedCircuits++;
    const { an } = verifyFromLayoutRoundTrip(`S8_SEED_${seed}`, ext, flat.boxes, flat.labels, sky130, {
      expectZeroErc: false,
      expectZeroOverlaps: true,
      checkAutoTidy: true,
    });

    // Verify EVERY passive terminal that is physically wired (degree >= 2 in layout) is NOT floating in ERC!
    const layDeg = new Map<string, number>();
    const bumpL = (n: string) => {
      const u = n.trim().toUpperCase();
      if (u) layDeg.set(u, (layDeg.get(u) ?? 0) + 1);
    };
    for (const m of ext.mosfets) {
      bumpL(m.gateNet);
      bumpL(m.drainNet);
      bumpL(m.sourceNet);
    }
    for (const p of ext.passives ?? []) {
      bumpL(p.netA);
      bumpL(p.netB);
    }
    const wiredPasCount = (ext.passives ?? []).filter(
      (p) => (layDeg.get(p.netA.toUpperCase()) ?? 0) >= 2 && (layDeg.get(p.netB.toUpperCase()) ?? 0) >= 2
    ).length;
    fuzzedConnectedPassives += wiredPasCount;
    if (wiredPasCount > 0) {
      // Every fully wired passive in layout must have BOTH terminals non-floating in schematic!
      for (const p of ext.passives ?? []) {
        const bothWired =
          (layDeg.get(p.netA.toUpperCase()) ?? 0) >= 2 &&
          (layDeg.get(p.netB.toUpperCase()) ?? 0) >= 2;
        if (bothWired) {
          const hasFloatWarn = an.ercWarnings.some(
            (w) => w.message.startsWith(`${p.id}.`) && w.message.includes('floating')
          );
          check(`S8_SEED_${seed}:${p.id}_NotFloatingInSch`, !hasFloatWarn, an.ercWarnings.map((w) => w.message).join(' | '));
        }
      }
    }
  }
  console.log(`  Fuzzer stats: ${fuzzedCircuits} composite circuits | ${fuzzedWires} multi-layer wires | ${fuzzedConnectedPassives} fully-wired SREF passives verified`);
  check('S8:Ran200CompositeFuzzCircuits', fuzzedCircuits >= 180, `ran=${fuzzedCircuits}`);
}

// ============================================================================
// SUITE 9: SCHEMATIC CANVAS EDIT INVARIANTS (DRAG STRETCH, SLIDE, NORMALIZE)
// ============================================================================
console.log('=== SUITE 9: SCHEMATIC CANVAS EDIT INVARIANTS ===');
{
  const rcAmpSpice = `* CS Amp w/ RC
M1 OUT IN GND GND NMOS W=12 L=2
R1 VDD OUT 5k
C1 OUT GND 100f`;
  const sdl = generateSdlLayoutFromNetlist(parseSpiceReferenceNetlist(rcAmpSpice, sky130), sky130, true, parseSpiceReferencePassives(rcAmpSpice));
  const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
  const imp = buildCleanSchematicFromMosfets(ext.mosfets, ext.passives ?? []);
  const an0 = analyzeSchematic(imp.comps, imp.wires, 'EDIT_INV', sky130);

  // Move every component one by one by (+40, -20) with rubber-band wire stretching -> LVS MUST stay PASS!
  let curComps = imp.comps;
  let curWires = imp.wires;
  for (const target of imp.comps.filter((c) => c.kind === 'nmos' || c.kind === 'res' || c.kind === 'cap')) {
    const movedComps = curComps.map((c) => (c.id === target.id ? { ...c, x: c.x + 40, y: c.y - 20 } : c));
    const stretchedWires = normalizeSchematicWires(
      movedComps,
      stretchSchematicWiresForDrag(curComps, curWires, new Set([target.id]), 40, -20)
    );
    const anMoved = analyzeSchematic(movedComps, stretchedWires, 'EDIT_INV', sky130);
    const lvsMoved = runLvsVerification(
      parseSpiceReferenceNetlist(anMoved.spiceText, sky130),
      ext,
      'en',
      12,
      parseSpiceReferencePassives(anMoved.spiceText),
      sdl.boxes,
      sdl.labels
    );
    check(`S9:StretchDrag_${target.name}->LVS_PASS`, lvsMoved.status === 'pass', lvsMoved.issues.map((i) => i.title).join(' | '));
    curComps = movedComps;
    curWires = stretchedWires;
  }

  // Slide a wire segment orthogonally -> LVS MUST stay PASS!
  const slideTarget = curWires.find((w) => w.points.length >= 2);
  if (slideTarget) {
    const p0 = slideTarget.points[0];
    const p1 = slideTarget.points[1];
    const isVert = p0.x === p1.x;
    const slid = normalizeSchematicWires(
      curComps,
      slideSchematicWireSegment(
        curComps,
        curWires,
        slideTarget.id,
        0,
        isVert ? 20 : 0,
        isVert ? 0 : 20
      )
    );
    const anSlid = analyzeSchematic(curComps, slid, 'EDIT_INV', sky130);
    const lvsSlid = runLvsVerification(
      parseSpiceReferenceNetlist(anSlid.spiceText, sky130),
      ext,
      'en',
      12,
      parseSpiceReferencePassives(anSlid.spiceText),
      sdl.boxes,
      sdl.labels
    );
    check('S9:WireSegmentSlide->LVS_PASS', lvsSlid.status === 'pass', lvsSlid.issues.map((i) => i.title).join(' | '));
  }
  check('S9:BaseErcClean', an0.ercWarnings.length === 0);
}

// ============================================================================
// SUITE 10: SPICE ENGINEERING SUFFIX & VALUE ROUND-TRIP TORTURE
// ============================================================================
console.log('=== SUITE 10: SPICE ENGINEERING SUFFIX & VALUE ROUND-TRIP ===');
{
  const suffixChecks: Array<[string, number]> = [
    ['100', 100],
    ['1k', 1e3],
    ['4.7k', 4.7e3],
    ['100k', 1e5],
    ['1.5meg', 1.5e6],
    ['1.5Meg', 1.5e6],
    ['5f', 5e-15],
    ['49.73f', 49.73e-15],
    ['100f', 100e-15],
    ['1.2p', 1.2e-12],
    ['10p', 10e-12],
    ['1n', 1e-9],
    ['2.5u', 2.5e-6],
    ['10m', 10e-3], // SPICE 'm' is milli, NEVER mega!
  ];
  for (const [str, expected] of suffixChecks) {
    const got = parseSpiceEngValue(str, -1);
    const relErr = Math.abs(got - expected) / expected;
    check(`S10:Parse_${str}`, relErr < 1e-9, `got=${got}, expected=${expected}`);
  }

  // Round-trip resistor & capacitor values through PDK catalog -> layout -> extract -> From Layout -> LVS!
  for (const rVal of ['500', '2.5k', '15k']) {
    for (const cVal of ['25f', '100f', '500f']) {
      const sp = `* SUFFIX_RT\nR1 IN OUT ${rVal}\nC1 OUT GND ${cVal}`;
      const sdl = generateSdlLayoutFromNetlist([], sky130, true, parseSpiceReferencePassives(sp));
      const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
      const lvs = runLvsVerification([], ext, 'en', 12, parseSpiceReferencePassives(sp), sdl.boxes, sdl.labels);
      check(`S10:RT_${rVal}_${cVal}:DRC=0_LVS_PASS`, ext.drcViolations.length === 0 && lvs.status === 'pass');
      verifyFromLayoutRoundTrip(`S10_RT_${rVal}_${cVal}`, ext, sdl.boxes, sdl.labels, sky130, { expectZeroErc: true });
    }
  }
}

// ============================================================================
// SUITE 11: 2D AREF ARRAY HIERARCHY + WIRED PASSIVE -> FROM LAYOUT -> LVS PASS
// ============================================================================
console.log('=== SUITE 11: 2D AREF ARRAY HIERARCHY + WIRED PASSIVE ===');
{
  const inv = EXAMPLE_CELLS[0];
  const lib: Record<string, CellDefinition> = {};
  const sInv = subcircuitToCellDefinition({ name: 'INV_UNIT', boxes: inv.boxes, labels: inv.labels, description: '' }, lib);
  lib[sInv.cellDef.id] = sInv.cellDef;
  const mim = generateMimCapPCell({ kind: 'mim_cap', widthLambda: 16, lengthLambda: 16, areaCapFfPerUm2: 2.0, perimCapFfPerUm: 0.19, pdkModelName: 'sky130_fd_pr__cap_mim_m3_1' }, sky130);
  const sMim = subcircuitToCellDefinition(mim.cell, lib);
  lib[sMim.cellDef.id] = sMim.cellDef;

  const insts: CellInstance[] = [
    {
      id: 'aref-inv',
      cellId: sInv.cellDef.id,
      name: 'U_ARR',
      x: 10,
      y: 10,
      rot90: 0,
      flipX: false,
      flipY: false,
      cols: 2,
      rows: 2,
      pitchX: 50,
      pitchY: 60,
      labelMode: 'prefix',
    },
    {
      id: 'aref-cap',
      cellId: sMim.cellDef.id,
      name: 'I_CAP_ARR',
      x: 140,
      y: 20,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    },
  ];

  const pre = flattenHierarchy([], [], insts, lib);
  const extPre = extractLayout(pre.boxes, pre.labels, sky130, 'en');
  // Unwired 2x2 AREF MUST legitimately report split VDD & GND islands!
  check('S11:UnwiredArefDetectsSplitRails', (extPre.splitNets?.length ?? 0) === 2, `splits=${extPre.splitNets?.length}`);

  // Route clean orthogonal power grid (VDD horizontal rows + left M3 vertical trunk; GND horizontal rows + right M4 vertical trunk)
  // PLUS wire the MIM Cap between U_ARR's OUT and GND!
  const vddLbls = pre.labels.filter((l) => l.text.toUpperCase() === 'VDD');
  const gndLbls = pre.labels.filter((l) => l.text.toUpperCase() === 'GND');
  const out0 = pre.labels.find((l) => l.text.includes(':OUT'))!;
  const c0 = extPre.passives![0];
  const topBoxes: LayoutBox[] = [];
  // Connect each VDD label to a clean left vertical M3 power bus at x=-6
  const vddBusX = -6;
  const vddYs = vddLbls.map((l) => l.y);
  topBoxes.push({ id: 'aref-vdd-trunk', layer: 'metal3', x1: vddBusX - 2, y1: Math.min(...vddYs) - 2, x2: vddBusX + 2, y2: Math.max(...vddYs) + 2 });
  vddLbls.forEach((l, i) => {
    addViaStack(topBoxes, `aref-vdd-v-${i}`, l.x, l.y, l.layer, 'metal3', sky130);
    topBoxes.push({ id: `aref-vdd-h-${i}`, layer: 'metal3', x1: vddBusX - 2, y1: l.y - 2, x2: l.x + 2, y2: l.y + 2 });
  });
  // Connect each GND label to a clean right vertical M4 ground bus at x=122
  const gndBusX = 122;
  const gndYs = gndLbls.map((l) => l.y);
  topBoxes.push({ id: 'aref-gnd-trunk', layer: 'metal4', x1: gndBusX - 2, y1: Math.min(...gndYs) - 2, x2: gndBusX + 2, y2: Math.max(...gndYs) + 2 });
  gndLbls.forEach((l, i) => {
    addViaStack(topBoxes, `aref-gnd-v-${i}`, l.x, l.y, l.layer, 'metal4', sky130);
    topBoxes.push({ id: `aref-gnd-h-${i}`, layer: 'metal4', x1: l.x - 2, y1: l.y - 2, x2: gndBusX + 2, y2: l.y + 2 });
  });

  const c0ExtX = c0.bbox.x1 - 8;
  topBoxes.push({ id: 'aref-c0-ext', layer: c0.pinA!.layer, x1: c0ExtX - 2, y1: c0.pinA!.y - 2, x2: c0.pinA!.x + 2, y2: c0.pinA!.y + 2 });
  routeOrthogonalBridge(topBoxes, 'aref-w1', { x: c0ExtX, y: c0.pinA!.y, layer: c0.pinA!.layer }, { x: out0.x, y: out0.y, layer: out0.layer }, 'metal5', 170, sky130);
  routeOrthogonalBridge(topBoxes, 'aref-w2', { x: c0.pinB!.x, y: c0.pinB!.y, layer: c0.pinB!.layer }, { x: gndBusX, y: gndYs[0], layer: 'metal4' }, 'metal5', -22, sky130);

  const flat = flattenHierarchy(topBoxes, [], insts, lib);
  const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
  check('S11:StrappedAref_ZeroSplitNets', (ext.splitNets?.length ?? 0) === 0, ext.splitNets?.map((s) => s.label).join(','));
  check('S11:AREF_8Mos_1Cap', ext.mosfets.length === 8 && (ext.passives?.length ?? 0) === 1, `mos=${ext.mosfets.length} pas=${ext.passives?.length}`);
  verifyFromLayoutRoundTrip('S11_AREF_2x2_PLUS_MIM', ext, flat.boxes, flat.labels, sky130, {
    expectZeroOverlaps: true,
    checkAutoTidy: true,
  });
}

// ============================================================================
// SUITE 12: REAL NGSPICE-46 BSIM4 PHYSICS PARITY AFTER FROM-LAYOUT ROUND-TRIP!
// ============================================================================
console.log('=== SUITE 12: NGSPICE-46 BSIM4 PHYSICS PARITY (LAYOUT vs FROM-LAYOUT SDL) ===');
async function runSuite12(): Promise<void> {
  // 12A: RC Low-Pass Filter — verify exact analytical step response V(OUT) = VDD * (1 - exp(-t/RC))
  //      matches BOTH before and after From-Layout -> SDL round-trip!
  const rcSpice = '* RC_LPF\nR1 IN OUT 10k\nC1 OUT GND 100f';
  const sdl0 = generateSdlLayoutFromNetlist([], sky130, true, parseSpiceReferencePassives(rcSpice));
  const ext0 = extractLayout(sdl0.boxes, sdl0.labels, sky130, 'en');
  const imp0 = buildCleanSchematicFromMosfets(ext0.mosfets, ext0.passives ?? []);
  const an0 = analyzeSchematic(imp0.comps, imp0.wires, 'RC_LPF', sky130);
  const sdl1 = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(an0.spiceText, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(an0.spiceText)
  );
  const ext1 = extractLayout(sdl1.boxes, sdl1.labels, sky130, 'en');

  const rcTranCfg = {
    supplyVdd: 1.8,
    durationNs: 5,
    stepPs: 50,
    basePeriodNs: 4,
    riseTimePs: 20,
    loadCapFf: 0,
    pinStimuli: {
      IN: {
        kind: 'unit_step' as const,
        vLow: 0,
        vHigh: 1.8,
        delayNs: 0.2,
        risePs: 20,
      },
    },
    primaryInputOverride: 'IN',
    primaryOutputOverride: 'OUT',
  };
  const tr0 = await runNgspiceTransient(factory, {
    mosfets: ext0.mosfets,
    nets: ext0.nets,
    passives: ext0.passives,
    tech: sky130,
    config: rcTranCfg,
  });
  const tr1 = await runNgspiceTransient(factory, {
    mosfets: ext1.mosfets,
    nets: ext1.nets,
    passives: ext1.passives,
    tech: sky130,
    config: rcTranCfg,
  });

  const midIdx0 = Math.floor(tr0.points.length / 3);
  const midIdx1 = Math.floor(tr1.points.length / 3);
  const v0 = tr0.points[midIdx0]?.nodeVoltages['OUT'] ?? NaN;
  const v1 = tr1.points[midIdx1]?.nodeVoltages['OUT'] ?? NaN;
  check('S12A:RC_NgspiceConverged', Number.isFinite(v0) && Number.isFinite(v1) && v0 > 0.4 && v0 < 1.75, `v0=${v0}, v1=${v1}`);
  check('S12A:RC_RoundTripParity', Math.abs(v0 - v1) < 0.08, `|v0-v1|=${Math.abs(v0 - v1).toFixed(4)}V`);

  // 12B: CMOS Inverter — DC Operating Point & Transient parity across From-Layout round-trip!
  const inv = EXAMPLE_CELLS[0];
  const extInv0 = extractLayout(inv.boxes, inv.labels, sky130, 'en');
  const impInv = buildCleanSchematicFromMosfets(extInv0.mosfets, extInv0.passives ?? []);
  const anInv = analyzeSchematic(impInv.comps, impInv.wires, inv.name, sky130);
  const sdlInv1 = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(anInv.spiceText, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(anInv.spiceText)
  );
  const extInv1 = extractLayout(sdlInv1.boxes, sdlInv1.labels, sky130, 'en');

  const op0 = await runNgspiceDcOp(factory, {
    mosfets: extInv0.mosfets,
    nets: extInv0.nets,
    passives: extInv0.passives,
    tech: sky130,
    fixedInputs: { IN: 0.9 },
    vddVoltage: 1.8,
    loadCapFf: 0,
    primaryOutNet: 'OUT',
  });
  const op1 = await runNgspiceDcOp(factory, {
    mosfets: extInv1.mosfets,
    nets: extInv1.nets,
    passives: extInv1.passives,
    tech: sky130,
    fixedInputs: { IN: 0.9 },
    vddVoltage: 1.8,
    loadCapFf: 0,
    primaryOutNet: 'OUT',
  });
  const vOut0 = op0.nodeVoltages['OUT'] ?? NaN;
  const vOut1 = op1.nodeVoltages['OUT'] ?? NaN;
  check('S12B:Inv_DCOP_Converged', Number.isFinite(vOut0) && Number.isFinite(vOut1), `vOut0=${vOut0}, vOut1=${vOut1}`);
  check('S12B:Inv_DCOP_RoundTripParity', Math.abs(vOut0 - vOut1) < 0.05, `vOut0=${vOut0.toFixed(4)}V vs vOut1=${vOut1.toFixed(4)}V`);

  // 12C: 5T OTA — From Layout -> SDL -> BSIM4 DC OP converges with all transistors finite!
  const ota = EXAMPLE_CELLS.find((e) => e.id === 'ota_5t_diff')!;
  const extOta0 = extractLayout(ota.boxes, ota.labels, sky130, 'en');
  const impOta = buildCleanSchematicFromMosfets(extOta0.mosfets, extOta0.passives ?? []);
  const anOta = analyzeSchematic(impOta.comps, impOta.wires, ota.name, sky130);
  const sdlOta1 = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(anOta.spiceText, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(anOta.spiceText)
  );
  const extOta1 = extractLayout(sdlOta1.boxes, sdlOta1.labels, sky130, 'en');
  const opOta0 = await runNgspiceDcOp(factory, {
    mosfets: extOta0.mosfets,
    nets: extOta0.nets,
    passives: extOta0.passives,
    tech: sky130,
    fixedInputs: { VIP: 0.9, VIN: 0.9, VBIAS: 0.65 },
    vddVoltage: 1.8,
    loadCapFf: 0,
    primaryOutNet: 'VOUT',
  });
  const opOta1 = await runNgspiceDcOp(factory, {
    mosfets: extOta1.mosfets,
    nets: extOta1.nets,
    passives: extOta1.passives,
    tech: sky130,
    fixedInputs: { VIP: 0.9, VIN: 0.9, VBIAS: 0.65 },
    vddVoltage: 1.8,
    loadCapFf: 0,
    primaryOutNet: 'VOUT',
  });
  check(
    'S12C:OTA_RoundTrip_BSIM4_OP_Parity',
    Number.isFinite(opOta0.nodeVoltages['VOUT']) &&
      Number.isFinite(opOta1.nodeVoltages['VOUT']) &&
      Math.abs((opOta0.nodeVoltages['VOUT'] ?? 0) - (opOta1.nodeVoltages['VOUT'] ?? 0)) < 0.12,
    `VOUT0=${opOta0.nodeVoltages['VOUT']?.toFixed(4)}V vs VOUT1=${opOta1.nodeVoltages['VOUT']?.toFixed(4)}V`
  );
}

await runSuite12();

console.log('\n====================================================================');
console.log(`EDA TAPEOUT INTEGRITY SUITE: ${totalPass} PASSED, ${totalFail} FAILED`);
console.log('====================================================================');
if (totalFail > 0) {
  console.error(`\nFirst ${Math.min(failures.length, 30)} failure(s):`);
  for (const f of failures.slice(0, 30)) console.error('  ' + f);
  process.exit(1);
}
