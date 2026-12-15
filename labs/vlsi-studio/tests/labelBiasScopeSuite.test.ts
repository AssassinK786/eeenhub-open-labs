/**
 * ============================================================================
 * VLSI Studio — Pro-Grade Label Intelligence, Internet SPICE Import/Bias &
 *               Interactive Oscilloscope Viewport Verification Suite
 * ============================================================================
 *
 * Exhaustive automated verification suite covering ALL 3 pillars:
 *   Suite 1: Unplaced Schematic Label Intelligence & Quick-Stamp Flow
 *            (`computeUnplacedSchematicLabels` priority order, anon/SREF filtering,
 *             extraSchematicNames, case-insensitive dedupe, flyline proximity auto-suggest,
 *             and full missing-label -> Quick-Stamp -> LVS PASS round-trip!)
 *   Suite 2: Internet SPICE .cir/.sp Import & .subckt Flattening
 *            (`flattenSpiceSubcktsForImport`, `parseSpiceReferenceNetlist`,
 *             `parseSpiceReferencePassives`: `+` continuations, spaced `W = 12u`,
 *             `nf=2`, nested `.subckt` + `X` calls, standalone `.subckt`, `r=`/`c=`)
 *   Suite 3: Automatic SPICE Source & Bias Extraction (`parseSpiceSourcesAndBiases`)
 *            (VDD, multi-pin DC biases, `from_vdd` & `to_gnd` IDC sources, single-ended
 *             & differential 0°/180° AC inputs, SIN sources, `.ac dec` sweep bounds)
 *   Suite 4: REAL ngspice-46 BSIM4.8.2 End-to-End Internet SPICE -> SDL Layout ->
 *            Extracted .AC Bode & Bias Sensitivity Verification (CS Amp + 5T OTA .subckt)
 *   Suite 5: Bidirectional Current-Source Physics (`from_vdd` & `to_gnd`) Parity
 *            between REAL ngspice-46 BSIM4.8.2 AND Fast-TS Full-Matrix MNA
 *   Suite 6: Interactive Oscilloscope Viewport Engine (`scopeViewport.ts`)
 *            Mathematical Invariants + Log-Frequency Sub-Decade Ticks + 200-Step Fuzzer
 */

import createNgspiceModule from '@o.z/ngspice-wasm';
import { TECH_PRESETS } from '../src/data/defaultTech';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { extractLayout, subtractIntervals1D } from '../src/engine/extractor';
import { analyzeAnalogSense } from '../src/engine/analogSenseEngine';
import {
  ARENA_CHALLENGES,
  ArenaBsim4Runner,
  buildChallengeSubmission,
  computeSiliconElo,
  evaluateChallengeLocal,
  evaluateChallengeWithBsim4,
  getArenaChallenge,
  parseChallengeSubmission,
  verifyChallengeSubmissionWithBsim4,
} from '../src/engine/challengeArenaEngine';
import {
  buildGroupBoundsCache,
  buildInstanceRenderCache,
  buildLayerRenderCache,
  computeCanvasLodTier,
  computeSeamFreeEdgesFast,
  computeViewportWorldBounds,
  isDummyFillBox,
  isRectInViewport,
  NormalizedRenderBox,
} from '../src/engine/layoutRenderCache';
import { flattenHierarchy, subcircuitToCellDefinition } from '../src/engine/hierarchyEngine';
import {
  buildReferenceNetlistFromExtraction,
  computeRatsnestFlylines,
  computeUnplacedSchematicLabels,
  flattenSpiceSubcktsForImport,
  generateSdlLayoutFromNetlist,
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  parseSpiceSourcesAndBiases,
  RatsnestFlyline,
  runLvsVerification,
} from '../src/engine/lvsEngine';
import { AnyPCellParams, generatePCell } from '../src/engine/pcellGenerator';
import {
  appendLayoutMosfetsToSchematic,
  buildCleanSchematicFromMosfets,
  diffLayoutAgainstSchematic,
} from '../src/engine/schematicAutoLayout';
import {
  analyzeHierarchicalSchematic,
  buildHierarchicalSchematicFromLayoutSrefs,
} from '../src/engine/schematicHierarchy';
import {
  buildBatchedSchematicWires,
  computeSchematicLodTier,
  computeSchematicWireBounds,
  computeSchematicWorldViewport,
  schematicRectsOverlap,
} from '../src/engine/schematicLod';
import { generateDummyMetalFill, runSignoffSuite } from '../src/engine/signoffEngine';
import {
  getGuideText,
  GLOSSARY_GUIDE_LIST,
  resolveVerificationGuide,
  VERIFICATION_GUIDES,
} from '../src/data/verificationGuides';
import { CellDefinition, CellInstance, LayoutBox, LayoutLabel } from '../src/types/vlsi';
import {
  NgspiceFactory,
  runNgspiceAcBode,
  runNgspiceDcOp,
  runNgspiceDcSweep,
  runNgspiceTransient,
} from '../src/engine/ngspiceCore';
import { runSpiceDcSweep, runSpiceTransient } from '../src/engine/spiceSimulator';
import {
  applyYViewRange,
  boxZoomScope,
  formatShortFreqTick,
  FULL_SCOPE_VIEW,
  generateLogFreqTicks,
  getScopePanFracX,
  getScopeZoomFactorX,
  getScopeZoomFactorY,
  isScopeYZoomed,
  isScopeZoomed,
  normalizeScopeView,
  panScopeByViewDelta,
  ScopeViewWindow,
  setScopeZoomX,
  zoomScopeAtPoint,
} from '../src/engine/scopeViewport';
import {
  computeConductorShading,
  computeSafePlazaSpawn,
  resolveBoxNetName,
  rgbDistance,
  rgbLuminance,
  voltageNormToHex,
  voltageNormToThermalRgb,
} from '../src/engine/siliconWalkShading';
import { resolvePhysicalLayer } from '../src/engine/pdkStackResolver';
import { solveAnalogDcOp } from '../src/engine/spiceSimulator';
import { LayoutLabel } from '../src/types/vlsi';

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

// ============================================================================
// SUITE 1: UNPLACED SCHEMATIC LABEL INTELLIGENCE & QUICK-STAMP FLOW
// ============================================================================

function runSuite1_UnplacedSchematicLabels(): void {
  console.log('\n[Suite 1] Unplaced Schematic Label Intelligence & Quick-Stamp Flow');

  const otaSpice = `
* 5T Differential Pair OTA
M1 N1 VIP TAIL GND NMOS W=2.0u L=0.18u
M2 OUT VIN TAIL GND NMOS W=2.0u L=0.18u
M3 N1 N1 VDD VDD PMOS W=3.0u L=0.18u
M4 OUT N1 VDD VDD PMOS W=3.0u L=0.18u
M5 TAIL VBIAS GND GND NMOS W=2.0u L=0.18u
R1 OUT NET_1 10k
C1 NET_1 GND 50f
`;
  const refM = parseSpiceReferenceNetlist(otaSpice, sky130);
  const refP = parseSpiceReferencePassives(otaSpice);

  // Case A: Partial layout labels (only VDD, gnd lowercase, OUT placed)
  const partialLabels: LayoutLabel[] = [
    { id: 'l1', text: 'VDD', x: 10, y: 10, layer: 'metal1' },
    { id: 'l2', text: 'gnd', x: 10, y: 80, layer: 'metal1' },
    { id: 'l3', text: 'OUT', x: 90, y: 40, layer: 'metal1' },
  ];

  const statusA = computeUnplacedSchematicLabels(refM, refP, partialLabels, [], ['VCM_EXT', 'N2', 'I_SUB_0:IN']);
  check(
    'S1.A:UnplacedContainsMissingPins',
    statusA.unplaced.includes('VIP') &&
      statusA.unplaced.includes('VIN') &&
      statusA.unplaced.includes('VBIAS') &&
      statusA.unplaced.includes('TAIL') &&
      statusA.unplaced.includes('VCM_EXT'),
    `unplaced=${JSON.stringify(statusA.unplaced)}`
  );
  check(
    'S1.A:PlacedCaseInsensitiveMatch',
    statusA.placed.includes('VDD') && statusA.placed.includes('GND') && statusA.placed.includes('OUT'),
    `placed=${JSON.stringify(statusA.placed)}`
  );
  check(
    'S1.A:UnplacedExcludesPlaced',
    !statusA.unplaced.includes('VDD') && !statusA.unplaced.includes('GND') && !statusA.unplaced.includes('OUT'),
    `unplaced=${JSON.stringify(statusA.unplaced)}`
  );
  check(
    'S1.B:ExcludesAnonymousAndSrefNets',
    !statusA.unplaced.includes('N1') &&
      !statusA.unplaced.includes('N2') &&
      !statusA.unplaced.includes('NET_1') &&
      !statusA.unplaced.some((n) => n.includes(':')),
    `unplaced=${JSON.stringify(statusA.unplaced)}`
  );
  check(
    'S1.A:PriorityInputsBeforeBiasBeforeOther',
    statusA.unplaced.indexOf('VIP') < statusA.unplaced.indexOf('VBIAS') &&
      statusA.unplaced.indexOf('VBIAS') < statusA.unplaced.indexOf('TAIL'),
    `order=${JSON.stringify(statusA.unplaced)}`
  );
  check(
    'S1.A:FallbackNoDuplicateWithExpected',
    !statusA.standardFallback.includes('VDD') &&
      !statusA.standardFallback.includes('GND') &&
      !statusA.standardFallback.includes('OUT'),
    `fallback=${JSON.stringify(statusA.standardFallback)}`
  );

  // Case E: Flyline proximity auto-suggestion within 16λ promotes net to unplaced[0]
  const mockFlylines: RatsnestFlyline[] = [
    {
      id: 'fl1',
      netName: 'VBIAS',
      x1: 50,
      y1: 60,
      x2: 120,
      y2: 60,
      fromPin: 'M5.G',
      toPin: 'VBIAS',
      color: '#f59e0b',
    },
    {
      id: 'fl2',
      netName: 'VIN',
      x1: 200,
      y1: 200,
      x2: 240,
      y2: 200,
      fromPin: 'M2.G',
      toPin: 'VIN',
      color: '#38bdf8',
    },
  ];
  const nearBias = computeUnplacedSchematicLabels(refM, refP, partialLabels, [], [], mockFlylines, { x: 54, y: 63 });
  check('S1.E:NearFlylineSuggestsVBIAS', nearBias.suggestedAtPoint === 'VBIAS', `got=${nearBias.suggestedAtPoint}`);
  check('S1.E:SuggestedPromotedToFront', nearBias.unplaced[0] === 'VBIAS', `first=${nearBias.unplaced[0]}`);

  const farClick = computeUnplacedSchematicLabels(refM, refP, partialLabels, [], [], mockFlylines, { x: 500, y: 500 });
  check('S1.E:FarClickNoSuggestion', farClick.suggestedAtPoint === null, `got=${farClick.suggestedAtPoint}`);

  // Case F: Real SDL Inverter -> Delete IN & OUT labels -> Missing list shows IN, OUT -> Stamp back -> LVS PASS!
  const invSpice = `
* CMOS Inverter
MP1 OUT IN VDD VDD PMOS W=1.2u L=0.18u
MN1 OUT IN GND GND NMOS W=0.6u L=0.18u
`;
  const invRefM = parseSpiceReferenceNetlist(invSpice, sky130);
  const sdl = generateSdlLayoutFromNetlist(invRefM, sky130, true, []);
  const removedLabels = sdl.labels.filter((l) => l.text.toUpperCase() === 'IN' || l.text.toUpperCase() === 'OUT');
  const keptLabels = sdl.labels.filter((l) => l.text.toUpperCase() !== 'IN' && l.text.toUpperCase() !== 'OUT');
  check('S1.F:RemovedInAndOutLabels', removedLabels.length >= 2, `removed=${removedLabels.length}`);

  const extMissing = extractLayout(sdl.boxes, keptLabels, sky130, 'en');
  const statusMissing = computeUnplacedSchematicLabels(invRefM, [], keptLabels, extMissing.nets);
  check(
    'S1.F:MissingLabelsDetectedInPicker',
    statusMissing.unplaced.includes('IN') && statusMissing.unplaced.includes('OUT'),
    `unplaced=${JSON.stringify(statusMissing.unplaced)}`
  );

  // Quick-Stamp each missing label back at its target metal geometry
  const restampedLabels = [...keptLabels];
  for (const miss of statusMissing.unplaced) {
    const orig = removedLabels.find((l) => l.text.toUpperCase() === miss);
    if (orig) restampedLabels.push({ ...orig, id: `restamp_${miss}` });
  }
  const extRestored = extractLayout(sdl.boxes, restampedLabels, sky130, 'en');
  const statusRestored = computeUnplacedSchematicLabels(invRefM, [], restampedLabels, extRestored.nets);
  check('S1.F:ZeroMissingAfterQuickStamp', statusRestored.unplaced.length === 0, `left=${JSON.stringify(statusRestored.unplaced)}`);
  const lvsRestored = runLvsVerification(invRefM, extRestored, 'en', 12, [], sdl.boxes, restampedLabels);
  check('S1.F:LvsPassAfterQuickStamp', lvsRestored.status === 'pass', `status=${lvsRestored.status}`);
}

// ============================================================================
// SUITE 2: INTERNET SPICE .CIR/.SP IMPORT & .SUBCKT FLATTENING
// ============================================================================

function runSuite2_InternetSpiceImport(): void {
  console.log('\n[Suite 2] Internet SPICE .cir/.sp Import & .subckt Flattening');

  // Deck 1: Line continuations (+), spaced W = 12u, nf = 2, passives with r=/c=
  const deck1 = `
* Downloaded CS Amplifier from web
VDD VDD 0 DC 1.8
VIN IN 0 DC 0.68 AC 1
M1 OUT IN GND GND nmos_01v8
+ W = 6u L = 0.18u
+ nf = 2
RD VDD OUT r=12k
CL OUT 0 c=45f
.ac dec 20 100 5G
.end
`;
  const m1 = parseSpiceReferenceNetlist(deck1, sky130);
  const p1 = parseSpiceReferencePassives(deck1);
  check('S2.D1:ParsedMosWithContinuation', m1.length === 1, `len=${m1.length}`);
  check('S2.D1:MultipliedNfWidth', Math.abs(m1[0].wUm - 12.0) < 0.05, `wUm=${m1[0]?.wUm}`);
  check('S2.D1:SpacedLength', Math.abs(m1[0].lUm - 0.18) < 0.01, `lUm=${m1[0]?.lUm}`);
  check('S2.D1:ParsedTwoPassives', p1.length === 2, `len=${p1.length}`);
  check('S2.D1:PassiveRValue', p1.find((p) => p.kind === 'res')?.value === '12k', `r=${p1.find((p) => p.kind === 'res')?.value}`);
  check('S2.D1:PassiveCValue', p1.find((p) => p.kind === 'cap')?.value === '45f', `c=${p1.find((p) => p.kind === 'cap')?.value}`);

  // Deck 2: .subckt OTA5T + top-level X1 instantiation
  const deck2 = `
* Textbook 5T OTA Subcircuit
.subckt OTA5T VDD VSS VIP VIN VBIAS OUT
M1 MIR VIP TAIL VSS NMOS W=2.4u L=0.3u
M2 OUT VIN TAIL VSS NMOS W=2.4u L=0.3u
M3 MIR MIR VDD VDD PMOS W=3.6u L=0.3u
M4 OUT MIR VDD VDD PMOS W=3.6u L=0.3u
M5 TAIL VBIAS VSS VSS NMOS W=2.4u L=0.3u
.ends OTA5T

VDD VDD 0 DC 1.8
VBIAS VB 0 DC 0.62
VIP INP 0 DC 0.9 AC 0.5 0
VIN INN 0 DC 0.9 AC 0.5 180
X1 VDD GND INP INN VB OUT OTA5T
`;
  const m2 = parseSpiceReferenceNetlist(deck2, sky130);
  check('S2.D2:Flattened5Mosfets', m2.length === 5, `len=${m2.length}`);
  check('S2.D2:MappedPortINP', m2.some((m) => m.gateNet === 'INP'), `gates=${m2.map((m) => m.gateNet)}`);
  check('S2.D2:MappedPortINN', m2.some((m) => m.gateNet === 'INN'), `gates=${m2.map((m) => m.gateNet)}`);
  check('S2.D2:MappedPortVB', m2.some((m) => m.gateNet === 'VB'), `gates=${m2.map((m) => m.gateNet)}`);
  check('S2.D2:ScopedInternalTailNet', m2.some((m) => m.sourceNet.includes('TAIL')), `sources=${m2.map((m) => m.sourceNet)}`);

  // Deck 3: Standalone .subckt file with NO top-level X call
  const deck3 = `
.subckt INV_ONLY IN OUT VDD GND
MP OUT IN VDD VDD PMOS W=1.5u L=0.18u
MN OUT IN GND GND NMOS W=0.75u L=0.18u
.ends
`;
  const m3 = parseSpiceReferenceNetlist(deck3, sky130);
  check('S2.D3:StandaloneSubcktExposed', m3.length === 2, `len=${m3.length}`);
  check('S2.D3:StandaloneSubcktPortsIntact', m3[0].gateNet === 'IN' && m3[0].drainNet === 'OUT', `m0=${JSON.stringify(m3[0])}`);

  // Deck 4: Nested 2-level .subckt (BUF calling 2× INV) — internal MID scoped cleanly!
  const deck4 = `
.subckt INV A Y VDD GND
MP Y A VDD VDD PMOS W=1.2u L=0.18u
MN Y A GND GND NMOS W=0.6u L=0.18u
.ends
.subckt BUF IN OUT VDD GND
XI1 IN MID VDD GND INV
XI2 MID OUT VDD GND INV
.ends
XTOP A Z VDD GND BUF
`;
  const flat4 = flattenSpiceSubcktsForImport(deck4);
  const m4 = parseSpiceReferenceNetlist(deck4, sky130);
  check('S2.D4:NestedSubckt4Mosfets', m4.length === 4, `len=${m4.length}\n${flat4}`);
  check('S2.D4:TopPortAAndZConnected', m4.some((m) => m.gateNet === 'A') && m4.some((m) => m.drainNet === 'Z'), `nets=${m4.map((m) => `${m.gateNet}->${m.drainNet}`)}`);
  // Mid net must connect XI1 drain to XI2 gate
  const xi1Drain = m4.find((m) => m.gateNet === 'A')?.drainNet;
  check('S2.D4:InternalMidChainContinuous', Boolean(xi1Drain) && m4.some((m) => m.gateNet === xi1Drain && m.drainNet === 'Z'), `xi1Drain=${xi1Drain}`);

  // Deck 5: Resilient against CRLF, comments, .model, .options
  const deck5 = '* header\r\n; semicolon comment\r\n.options gmin=1e-12\r\n.model nch nmos level=54\r\nM1 OUT IN 0 0 nch W=1u L=0.18u $ inline\r\nR1 VDD OUT 5k\r\n.end\r\n';
  const m5 = parseSpiceReferenceNetlist(deck5, sky130);
  const p5 = parseSpiceReferencePassives(deck5);
  check('S2.D5:CrlfAndCommentsClean', m5.length === 1 && p5.length === 1, `m=${m5.length} p=${p5.length}`);
}

// ============================================================================
// SUITE 3: AUTOMATIC SPICE SOURCE & BIAS EXTRACTION
// ============================================================================

function runSuite3_SourceAndBiasExtraction(): void {
  console.log('\n[Suite 3] Automatic SPICE Source & Bias Extraction (parseSpiceSourcesAndBiases)');

  const diffDeck = `
* Diff Pair + Cascode + Both Current-Source Directions
VDD VDD 0 DC 1.8
VBIAS1 VB1 0 DC 0.65
VBIAS2 VB2 GND 1.15
VINP VIP 0 DC 0.90 AC 0.5 0
VINN VIN 0 DC 0.90 AC 0.5 180
VSIG SIG 0 SIN(0.85 20m 25Meg)
IBIAS_TAIL TAIL 0 DC 40u
IREF_MIR VDD IREF DC 25u
.ac dec 25 100 10G
`;
  const src = parseSpiceSourcesAndBiases(diffDeck);
  check('S3:VddParsed', src.vddVoltage === 1.8, `vdd=${src.vddVoltage}`);
  check('S3:DcBiasVB1', Math.abs((src.dcBiases['VB1'] ?? 0) - 0.65) < 1e-6, `VB1=${src.dcBiases['VB1']}`);
  check('S3:DcBiasVB2BareValue', Math.abs((src.dcBiases['VB2'] ?? 0) - 1.15) < 1e-6, `VB2=${src.dcBiases['VB2']}`);
  check('S3:DcBiasVIP', Math.abs((src.dcBiases['VIP'] ?? 0) - 0.9) < 1e-6, `VIP=${src.dcBiases['VIP']}`);
  check('S3:DcBiasVIN', Math.abs((src.dcBiases['VIN'] ?? 0) - 0.9) < 1e-6, `VIN=${src.dcBiases['VIN']}`);
  check('S3:AcPrimaryInput', src.acInput === 'VIP', `acInput=${src.acInput}`);
  check('S3:AcDifferentialRef180Deg', src.acRefInput === 'VIN', `acRefInput=${src.acRefInput}`);
  check('S3:SineSourceParsed', Boolean(src.sineSources['SIG']) && Math.abs(src.sineSources['SIG'].dcV - 0.85) < 1e-6 && Math.abs(src.sineSources['SIG'].ampMv - 20) < 0.01 && Math.abs(src.sineSources['SIG'].freqMHz - 25) < 0.01, `sin=${JSON.stringify(src.sineSources['SIG'])}`);

  const tailSrc = src.currentBiases.find((c) => c.node === 'TAIL');
  const mirSrc = src.currentBiases.find((c) => c.node === 'IREF');
  check('S3:IdcSinkToGndParsed', Boolean(tailSrc) && tailSrc!.direction === 'to_gnd' && Math.abs(tailSrc!.currentUa - 40) < 0.01, `tail=${JSON.stringify(tailSrc)}`);
  check('S3:IdcInjectFromVddParsed', Boolean(mirSrc) && mirSrc!.direction === 'from_vdd' && Math.abs(mirSrc!.currentUa - 25) < 0.01, `mir=${JSON.stringify(mirSrc)}`);

  check(
    'S3:AcSweepBoundsParsed',
    Boolean(src.acSweep) &&
      Math.abs(src.acSweep!.fStartHz - 100) < 1 &&
      Math.abs(src.acSweep!.fStopHz - 1e10) < 1e6 &&
      src.acSweep!.ptsPerDec === 25,
    `acSweep=${JSON.stringify(src.acSweep)}`
  );

  // Single-ended AC deck with V_IN AC 1 (no DC keyword, e.g. `VIN IN 0 0.72 AC 1`)
  const seDeck = `
VDD vdd gnd 1.2
VIN IN 0 0.72 AC 1
I_INJ 0 BIAS 15u
.ac dec 10 1k 1G
`;
  const se = parseSpiceSourcesAndBiases(seDeck);
  check('S3:LowVdd1.2V', se.vddVoltage === 1.2, `vdd=${se.vddVoltage}`);
  check('S3:SingleEndedAcInput', se.acInput === 'IN' && se.acRefInput === undefined, `ac=${se.acInput}/${se.acRefInput}`);
  check('S3:BareDcBeforeAc', Math.abs((se.dcBiases['IN'] ?? 0) - 0.72) < 1e-6, `IN=${se.dcBiases['IN']}`);
  check('S3:GndToNodeCurrentInject', se.currentBiases.length === 1 && se.currentBiases[0].node === 'BIAS' && se.currentBiases[0].direction === 'from_vdd' && Math.abs(se.currentBiases[0].currentUa - 15) < 0.01, `cb=${JSON.stringify(se.currentBiases)}`);
}

// ============================================================================
// SUITE 4: REAL NGSPICE-46 BSIM4.8.2 — INTERNET SPICE -> SDL -> .AC & BIAS SHIFT
// ============================================================================

async function runSuite4_NgspiceInternetSpiceToAc(): Promise<void> {
  console.log('\n[Suite 4] REAL ngspice-46 BSIM4.8.2 — Internet SPICE -> SDL -> .AC & Bias Sensitivity');

  // 4A: Downloaded Common-Source Amplifier with resistive load RD & CL
  const csDeck = `
* Downloaded Common-Source Amplifier
VDD VDD 0 DC 1.8
VIN IN 0 DC 0.65 AC 1
M1 OUT IN GND GND NMOS W=6.0u L=0.3u
RD VDD OUT 12k
CL OUT 0 40f
.ac dec 15 1k 10G
.end
`;
  const parsedSrc = parseSpiceSourcesAndBiases(csDeck);
  const refM = parseSpiceReferenceNetlist(csDeck, sky130);
  const refP = parseSpiceReferencePassives(csDeck);
  const sdl = generateSdlLayoutFromNetlist(refM, sky130, true, refP);
  const ext = extractLayout(sdl.boxes, sdl.labels, sky130, 'en');
  const lvs = runLvsVerification(refM, ext, 'en', 12, refP, sdl.boxes, sdl.labels);
  check('S4.A:CsAmpSdlLvsPass', lvs.status === 'pass', `lvs=${lvs.status}`);

  // Run REAL ngspice-46 .AC at parsed DC bias (0.65V)
  const acMid = await runNgspiceAcBode(factory, {
    mosfets: ext.mosfets,
    nets: ext.nets,
    passives: ext.passives,
    tech: sky130,
    acInput: parsedSrc.acInput ?? 'IN',
    acOutput: 'OUT',
    fixedInputs: parsedSrc.dcBiases,
    vddVoltage: parsedSrc.vddVoltage ?? 1.8,
    loadCapFf: 10,
    fStartHz: parsedSrc.acSweep?.fStartHz ?? 1e3,
    fStopHz: parsedSrc.acSweep?.fStopHz ?? 1e10,
    ptsPerDec: 12,
  });

  const dcGainMid = acMid.metrics.dcGainDb;
  check('S4.A:CsAmpActiveGainOver8dB', dcGainMid > 8.0, `dcGain=${dcGainMid.toFixed(2)} dB`);
  check('S4.A:CsAmpBodePointsPopulated', acMid.points.length >= 40, `pts=${acMid.points.length}`);

  // Bias Sweep Sensitivity: Cutoff (0.10V) vs Active Sat (0.65V) vs Deep Triode (1.65V)
  const opCut = await runNgspiceDcOp(factory, {
    mosfets: ext.mosfets,
    nets: ext.nets,
    passives: ext.passives,
    tech: sky130,
    fixedInputs: { IN: 0.1 },
    vddVoltage: 1.8,
    loadCapFf: 10,
  });
  const opSat = await runNgspiceDcOp(factory, {
    mosfets: ext.mosfets,
    nets: ext.nets,
    passives: ext.passives,
    tech: sky130,
    fixedInputs: { IN: 0.65 },
    vddVoltage: 1.8,
    loadCapFf: 10,
  });
  const opTri = await runNgspiceDcOp(factory, {
    mosfets: ext.mosfets,
    nets: ext.nets,
    passives: ext.passives,
    tech: sky130,
    fixedInputs: { IN: 1.65 },
    vddVoltage: 1.8,
    loadCapFf: 10,
  });
  const regCut = Object.values(opCut.mosfetOps)[0]?.region;
  const regSat = Object.values(opSat.mosfetOps)[0]?.region;
  const regTri = Object.values(opTri.mosfetOps)[0]?.region;
  check('S4.A:Bias0.1VIsCutoff', regCut === 'CUTOFF' || regCut === 'SUBTHRESHOLD', `reg=${regCut}`);
  check('S4.A:Bias0.65VIsSaturation', regSat === 'SATURATION', `reg=${regSat} vout=${opSat.nodeVoltages['OUT']}`);
  check('S4.A:Bias1.65VIsLinearTriode', regTri === 'LINEAR', `reg=${regTri} vout=${opTri.nodeVoltages['OUT']}`);

  const acCut = await runNgspiceAcBode(factory, {
    mosfets: ext.mosfets,
    nets: ext.nets,
    passives: ext.passives,
    tech: sky130,
    acInput: 'IN',
    acOutput: 'OUT',
    fixedInputs: { IN: 0.1 },
    vddVoltage: 1.8,
    loadCapFf: 10,
    fStartHz: 1e3,
    fStopHz: 1e9,
    ptsPerDec: 8,
  });
  const acTri = await runNgspiceAcBode(factory, {
    mosfets: ext.mosfets,
    nets: ext.nets,
    passives: ext.passives,
    tech: sky130,
    acInput: 'IN',
    acOutput: 'OUT',
    fixedInputs: { IN: 1.65 },
    vddVoltage: 1.8,
    loadCapFf: 10,
    fStartHz: 1e3,
    fStopHz: 1e9,
    ptsPerDec: 8,
  });
  check(
    'S4.A:SatGainBeatsCutoffAndTriode',
    dcGainMid > acCut.metrics.dcGainDb + 10 && dcGainMid > acTri.metrics.dcGainDb + 5,
    `cut=${acCut.metrics.dcGainDb.toFixed(1)}dB sat=${dcGainMid.toFixed(1)}dB tri=${acTri.metrics.dcGainDb.toFixed(1)}dB`
  );

  // 4B: Downloaded .subckt 5T Diff-Pair OTA with parsed differential AC + VBIAS!
  const otaDeck = `
.subckt OTA5T VDD VSS VIP VIN VBIAS OUT
M1 MIR VIP TAIL VSS NMOS W=3.0u L=0.3u
M2 OUT VIN TAIL VSS NMOS W=3.0u L=0.3u
M3 MIR MIR VDD VDD PMOS W=4.5u L=0.3u
M4 OUT MIR VDD VDD PMOS W=4.5u L=0.3u
M5 TAIL VBIAS VSS VSS NMOS W=3.0u L=0.3u
.ends OTA5T

VDD VDD 0 DC 1.8
VBIAS VB 0 DC 0.65
VIP INP 0 DC 0.90 AC 0.5 0
VIN INN 0 DC 0.90 AC 0.5 180
X1 VDD GND INP INN VB OUT OTA5T
.ac dec 12 100 5G
`;
  const otaSrc = parseSpiceSourcesAndBiases(otaDeck);
  const otaRefM = parseSpiceReferenceNetlist(otaDeck, sky130);
  const otaRefP = parseSpiceReferencePassives(otaDeck);
  const otaSdl = generateSdlLayoutFromNetlist(otaRefM, sky130, true, otaRefP);
  const otaExt = extractLayout(otaSdl.boxes, otaSdl.labels, sky130, 'en');
  const otaAc = await runNgspiceAcBode(factory, {
    mosfets: otaExt.mosfets,
    nets: otaExt.nets,
    passives: otaExt.passives,
    tech: sky130,
    acInput: otaSrc.acInput ?? 'INP',
    acOutput: 'OUT',
    fixedInputs: otaSrc.dcBiases,
    vddVoltage: otaSrc.vddVoltage ?? 1.8,
    loadCapFf: 50,
    isDifferential: Boolean(otaSrc.acRefInput),
    invInputNet: otaSrc.acRefInput,
    fStartHz: 100,
    fStopHz: 5e9,
    ptsPerDec: 10,
  });
  check(
    'S4.B:Subckt5TOtaDiffGainOver15dB',
    otaAc.metrics.dcGainDb > 15,
    `otaDcGain=${otaAc.metrics.dcGainDb.toFixed(2)} dB`
  );
  check(
    'S4.B:Subckt5TOtaUgbwOver10MHz',
    (otaAc.metrics.postUgbwMHz ?? 0) > 10,
    `ugbw=${otaAc.metrics.postUgbwMHz} MHz`
  );
}

// ============================================================================
// SUITE 5: BIDIRECTIONAL CURRENT SOURCES (from_vdd & to_gnd) — NGSPICE vs FAST-TS
// ============================================================================

async function runSuite5_CurrentSourceDirections(): Promise<void> {
  console.log('\n[Suite 5] Bidirectional IDC Sources (from_vdd & to_gnd) — ngspice-46 vs Fast-TS Parity');

  // 5A: from_vdd Current Injection into 1:2 NMOS Current Mirror (IREF VDD IREF DC 25u)
  const mirrorDeck = `
M1 IREF IREF GND GND NMOS W=2.0u L=0.3u
M2 OUT  IREF GND GND NMOS W=4.0u L=0.3u
RL VDD OUT 10k
`;
  const mirSdl = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(mirrorDeck, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(mirrorDeck)
  );
  const mirExt = extractLayout(mirSdl.boxes, mirSdl.labels, sky130, 'en');
  const mnaInject = {
    currentSources: [{ node: 'IREF', currentAmps: 25e-6, direction: 'from_vdd' as const }],
  };

  const ngMir = await runNgspiceDcOp(factory, {
    mosfets: mirExt.mosfets,
    nets: mirExt.nets,
    passives: mirExt.passives,
    tech: sky130,
    fixedInputs: {},
    vddVoltage: 1.8,
    loadCapFf: 10,
    mnaOpts: mnaInject,
  });
  const tsMir = solveAnalogDcOp(
    mirExt.mosfets,
    mirExt.nets,
    sky130,
    {},
    1.8,
    10,
    undefined,
    {
      ...mnaInject,
      passives: [{ id: 'RL', kind: 'res', nodeA: 'VDD', nodeB: 'OUT', value: 10000 }],
    }
  );
  const ngViref = ngMir.nodeVoltages['IREF'] ?? 0;
  const tsViref = tsMir.nodeVoltages['IREF'] ?? 0;
  check('S5.A:NgspiceMirrorVirefActive', ngViref > 0.4 && ngViref < 1.2, `ngViref=${ngViref.toFixed(3)}V`);
  check('S5.A:FastTsMirrorVirefActive', tsViref > 0.4 && tsViref < 1.2, `tsViref=${tsViref.toFixed(3)}V`);
  const ngRefFingers = mirExt.mosfets.filter((m) => m.drainNet === 'IREF');
  const ngRefIdSum = ngRefFingers.reduce((acc, m) => acc + (ngMir.mosfetOps[m.id]?.idUa ?? 0), 0);
  const tsRefIdSum = ngRefFingers.reduce((acc, m) => acc + (tsMir.mosfetOps[m.id]?.idUa ?? 0), 0);
  check('S5.A:NgspiceMirrorTotalIdMatches25uA', Math.abs(ngRefIdSum - 25) < 1.0, `ngSum=${ngRefIdSum.toFixed(2)}uA (${ngRefFingers.length} fingers)`);
  check('S5.A:FastTsMirrorTotalIdMatches25uA', Math.abs(tsRefIdSum - 25) < 1.0, `tsSum=${tsRefIdSum.toFixed(2)}uA (${ngRefFingers.length} fingers)`);

  // 5B: to_gnd Tail Current Sink on Differential Pair (IBIAS TAIL 0 DC 40u)
  const diffDeck = `
M1 OUTN VIP TAIL GND NMOS W=3.0u L=0.3u
M2 OUTP VIN TAIL GND NMOS W=3.0u L=0.3u
R1 VDD OUTN 12k
R2 VDD OUTP 12k
`;
  const diffSdl = generateSdlLayoutFromNetlist(
    parseSpiceReferenceNetlist(diffDeck, sky130),
    sky130,
    true,
    parseSpiceReferencePassives(diffDeck)
  );
  const diffExt = extractLayout(diffSdl.boxes, diffSdl.labels, sky130, 'en');

  const runSinkCase = async (sinkUa: number) => {
    const ng = await runNgspiceDcOp(factory, {
      mosfets: diffExt.mosfets,
      nets: diffExt.nets,
      passives: diffExt.passives,
      tech: sky130,
      fixedInputs: { VIP: 1.0, VIN: 1.0 },
      vddVoltage: 1.8,
      loadCapFf: 10,
      mnaOpts: {
        currentSources: [{ node: 'TAIL', currentAmps: sinkUa * 1e-6, direction: 'to_gnd' }],
      },
    });
    const ts = solveAnalogDcOp(
      diffExt.mosfets,
      diffExt.nets,
      sky130,
      { VIP: 1.0, VIN: 1.0 },
      1.8,
      10,
      undefined,
      {
        currentSources: [{ node: 'TAIL', currentAmps: sinkUa * 1e-6, direction: 'to_gnd' }],
        passives: [
          { id: 'R1', kind: 'res', nodeA: 'VDD', nodeB: 'OUTN', value: 12000 },
          { id: 'R2', kind: 'res', nodeA: 'VDD', nodeB: 'OUTP', value: 12000 },
        ],
      }
    );
    return { ng, ts };
  };

  const sink40 = await runSinkCase(40);
  const sink80 = await runSinkCase(80);
  const ngSum40 = Object.values(sink40.ng.mosfetOps).reduce((acc, op) => acc + op.idUa, 0);
  const tsSum40 = Object.values(sink40.ts.mosfetOps).reduce((acc, op) => acc + op.idUa, 0);
  const ngSum80 = Object.values(sink80.ng.mosfetOps).reduce((acc, op) => acc + op.idUa, 0);
  const tsSum80 = Object.values(sink80.ts.mosfetOps).reduce((acc, op) => acc + op.idUa, 0);

  check('S5.B:NgspiceTailSink40uAExact', Math.abs(ngSum40 - 40) < 2.5, `ngSum40=${ngSum40.toFixed(2)}uA`);
  check('S5.B:FastTsTailSink40uAExact', Math.abs(tsSum40 - 40) < 2.5, `tsSum40=${tsSum40.toFixed(2)}uA`);
  check('S5.B:NgspiceTailSinkScales40To80', Math.abs(ngSum80 - 80) < 4 && ngSum80 > ngSum40 + 30, `ngSum80=${ngSum80.toFixed(2)}uA`);
  check('S5.B:FastTsTailSinkScales40To80', Math.abs(tsSum80 - 80) < 4 && tsSum80 > tsSum40 + 30, `tsSum80=${tsSum80.toFixed(2)}uA`);
  // Check output drop matches I_branch * R_load (~20uA * 12k = 0.24V -> Vout ~ 1.56V)
  const ngVout40 = sink40.ng.nodeVoltages['OUTP'] ?? 0;
  const tsVout40 = sink40.ts.nodeVoltages['OUTP'] ?? 0;
  check('S5.B:NgspiceDiffOutDropMatchesOhmsLaw', Math.abs(ngVout40 - (1.8 - 0.24)) < 0.05, `ngVout40=${ngVout40.toFixed(3)}V`);
  check('S5.B:FastTsDiffOutDropMatchesOhmsLaw', Math.abs(tsVout40 - (1.8 - 0.24)) < 0.05, `tsVout40=${tsVout40.toFixed(3)}V`);
}

// ============================================================================
// SUITE 6: INTERACTIVE OSCILLOSCOPE VIEWPORT ENGINE INVARIANTS & 200-STEP FUZZER
// ============================================================================

function runSuite6_ScopeViewportMath(): void {
  console.log('\n[Suite 6] Interactive Oscilloscope Viewport Engine Invariants & 200-Step Fuzzer');

  // 6.1 Identity checks
  check('S6.1:FullViewNotZoomed', !isScopeZoomed(FULL_SCOPE_VIEW) && !isScopeYZoomed(FULL_SCOPE_VIEW));
  check('S6.1:FullViewFactorsAreOne', getScopeZoomFactorX(FULL_SCOPE_VIEW) === 1 && getScopeZoomFactorY(FULL_SCOPE_VIEW) === 1);
  check('S6.1:FullViewPanIsZero', getScopePanFracX(FULL_SCOPE_VIEW) === 0);

  // 6.2 Cursor Anchor Lock Invariant (world coord under cursor MUST NOT drift!)
  const startView: ScopeViewWindow = { x0: 0.2, x1: 0.8, y0: 0.1, y1: 0.9 };
  for (const anchorX of [0.15, 0.37, 0.5, 0.73, 0.88]) {
    for (const anchorY of [0.2, 0.5, 0.8]) {
      const worldXBefore = startView.x0 + anchorX * (startView.x1 - startView.x0);
      const worldYBefore = startView.y0 + anchorY * (startView.y1 - startView.y0);
      const zoomed = zoomScopeAtPoint(startView, 'xy', anchorX, anchorY, 2.5);
      const worldXAfter = zoomed.x0 + anchorX * (zoomed.x1 - zoomed.x0);
      const worldYAfter = zoomed.y0 + anchorY * (zoomed.y1 - zoomed.y0);
      check(
        `S6.2:CursorAnchorLockX_${anchorX}_${anchorY}`,
        Math.abs(worldXAfter - worldXBefore) < 1e-5,
        `before=${worldXBefore} after=${worldXAfter}`
      );
      check(
        `S6.2:CursorAnchorLockY_${anchorX}_${anchorY}`,
        Math.abs(worldYAfter - worldYBefore) < 1e-5,
        `before=${worldYBefore} after=${worldYAfter}`
      );
    }
  }

  // 6.3 Zoom-Out snaps back to 1.0, Max-Zoom caps cleanly at 500× (X) and 50× (Y)
  let vZoomIn = FULL_SCOPE_VIEW;
  for (let i = 0; i < 100; i++) {
    vZoomIn = zoomScopeAtPoint(vZoomIn, 'xy', 0.42, 0.5, 1.35);
  }
  check('S6.3:MaxZoomCapped500x', getScopeZoomFactorX(vZoomIn) <= 500.001 && getScopeZoomFactorX(vZoomIn) >= 499.9, `zX=${getScopeZoomFactorX(vZoomIn)}`);
  check('S6.3:MaxZoomYCapped50x', getScopeZoomFactorY(vZoomIn) <= 50.001 && getScopeZoomFactorY(vZoomIn) >= 49.9, `zY=${getScopeZoomFactorY(vZoomIn)}`);

  let vZoomOut = vZoomIn;
  for (let i = 0; i < 120; i++) {
    vZoomOut = zoomScopeAtPoint(vZoomOut, 'xy', 0.5, 0.5, 0.7);
  }
  check('S6.3:ZoomOutSnapsToFullView', !isScopeZoomed(vZoomOut) && !isScopeYZoomed(vZoomOut), `v=${JSON.stringify(vZoomOut)}`);

  // 6.4 Box-Zoom exact composition & inverted-corner resilience
  const box1 = boxZoomScope(FULL_SCOPE_VIEW, 0.8, 0.2, 0.1, 0.6); // reversed x0/x1 intentionally!
  check('S6.4:BoxZoomReordersX', Math.abs(box1.x0 - 0.2) < 1e-6 && Math.abs(box1.x1 - 0.8) < 1e-6, `box1=${JSON.stringify(box1)}`);
  check('S6.4:BoxZoomMapsY', Math.abs(box1.y0 - 0.1) < 1e-6 && Math.abs(box1.y1 - 0.6) < 1e-6, `box1=${JSON.stringify(box1)}`);

  const box2 = boxZoomScope(box1, 0.25, 0.75); // X-only 2nd zoom (omitting Y args!)
  check('S6.4:NestedBoxZoomXExact', Math.abs(box2.x0 - 0.35) < 1e-6 && Math.abs(box2.x1 - 0.65) < 1e-6, `box2=${JSON.stringify(box2)}`);
  check('S6.4:BoxZoomXOnlyPreservesY', Math.abs(box2.y0 - 0.1) < 1e-6 && Math.abs(box2.y1 - 0.6) < 1e-6, `box2=${JSON.stringify(box2)}`);

  // 6.5 Grab-Pan preserves exact span even when clamping against [0, 1] walls
  // Grab-pan physics: dragging mouse RIGHT (+delta) moves window LEFT toward 0; dragging LEFT (-delta) moves window RIGHT toward 1!
  const z4 = setScopeZoomX(FULL_SCOPE_VIEW, 4);
  const spanBefore = z4.x1 - z4.x0;
  const pannedToStart = panScopeByViewDelta(z4, +10, 0);
  const pannedToEnd = panScopeByViewDelta(z4, -10, 0);
  check('S6.5:PanClampStartPreservesSpan', pannedToStart.x0 === 0 && Math.abs((pannedToStart.x1 - pannedToStart.x0) - spanBefore) < 1e-6, `v=${JSON.stringify(pannedToStart)}`);
  check('S6.5:PanClampEndPreservesSpan', pannedToEnd.x1 === 1 && Math.abs((pannedToEnd.x1 - pannedToEnd.x0) - spanBefore) < 1e-6, `v=${JSON.stringify(pannedToEnd)}`);

  // 6.6 applyYViewRange
  const [yLo, yHi] = applyYViewRange(-60, 40, { x0: 0, x1: 1, y0: 0.2, y1: 0.7 });
  check('S6.6:ApplyYViewRangeExact', Math.abs(yLo - -40) < 1e-6 && Math.abs(yHi - 10) < 1e-6, `[${yLo}, ${yHi}]`);

  // 6.7 Dynamic Log-Frequency Ticks (Hz inputs!) across full span & tight sub-decade zooms
  const fullTicks = generateLogFreqTicks(10, 1e10, 8); // 10Hz .. 10GHz
  check('S6.7:FullLogTicksNonEmptySorted', fullTicks.length >= 4 && fullTicks.every((t, i) => i === 0 || t > fullTicks[i - 1]), `ticks=${JSON.stringify(fullTicks)}`);

  const subDecTicks = generateLogFreqTicks(1.2e8, 8.5e8, 6); // 120MHz .. 850MHz (inside 1 decade!)
  check(
    'S6.7:SubDecadeTicksPopulateIntermediate200M_500M',
    subDecTicks.length >= 2 && subDecTicks.every((f) => f >= 1.19e8 && f <= 8.51e8),
    `subDec=${subDecTicks.map(formatShortFreqTick).join(', ')}`
  );

  const microTicks = generateLogFreqTicks(2.1e9, 2.6e9, 5); // 2.1GHz .. 2.6GHz
  check('S6.7:MicroZoomTicksPopulate', microTicks.length >= 2, `micro=${microTicks.map(formatShortFreqTick).join(', ')}`);
  check('S6.7:FormatShortFreqTickClean', formatShortFreqTick(1e9) === '1G' && formatShortFreqTick(500e6) === '500M' && formatShortFreqTick(2.5e9) === '2.5G', `${formatShortFreqTick(1e9)},${formatShortFreqTick(500e6)},${formatShortFreqTick(2.5e9)}`);

  // 6.8 200-Step Randomized Interaction Fuzzer
  const rng = makeRng(20261208);
  let cur = FULL_SCOPE_VIEW;
  let fuzzOk = true;
  for (let step = 0; step < 200; step++) {
    const op = Math.floor(rng() * 6);
    if (op === 0) {
      cur = zoomScopeAtPoint(cur, 'x', rng(), rng(), 0.4 + rng() * 3.0);
    } else if (op === 1) {
      cur = zoomScopeAtPoint(cur, 'y', rng(), rng(), 0.4 + rng() * 3.0);
    } else if (op === 2) {
      cur = panScopeByViewDelta(cur, (rng() - 0.5) * 1.5, (rng() - 0.5) * 1.5);
    } else if (op === 3) {
      cur = rng() > 0.5 ? boxZoomScope(cur, rng(), rng(), rng(), rng()) : boxZoomScope(cur, rng(), rng());
    } else if (op === 4) {
      cur = setScopeZoomX(cur, 1 + rng() * 32);
    } else {
      cur = normalizeScopeView({
        x0: cur.x0 + (rng() - 0.5) * 0.2,
        x1: cur.x1 + (rng() - 0.5) * 0.2,
        y0: cur.y0 + (rng() - 0.5) * 0.2,
        y1: cur.y1 + (rng() - 0.5) * 0.2,
      });
    }
    const valid =
      Number.isFinite(cur.x0) &&
      Number.isFinite(cur.x1) &&
      Number.isFinite(cur.y0) &&
      Number.isFinite(cur.y1) &&
      cur.x0 >= -1e-6 &&
      cur.x1 <= 1 + 1e-6 &&
      cur.x1 - cur.x0 >= 1 / 500 - 1e-5 &&
      cur.y0 >= -1e-6 &&
      cur.y1 <= 1 + 1e-6 &&
      cur.y1 - cur.y0 >= 1 / 50 - 1e-5;
    if (!valid) {
      fuzzOk = false;
      check(`S6.8:FuzzStep_${step}`, false, JSON.stringify(cur));
      break;
    }
  }
  check('S6.8:200StepRandomScopeViewportFuzzerAllValid', fuzzOk);
}

// ============================================================================
// SUITE 7: 3D SILICON WALK VOLTAGE & CALIBRATED LAYER CONTRAST SHADING
// ============================================================================

function runSuite7_SiliconWalkVoltageContrast(): void {
  console.log('\n[Suite 7] 3D Silicon Walk Voltage & Calibrated Layer Contrast Shading');

  const m1Base: [number, number, number] = [0.06, 0.56, 0.72];
  const polyBase: [number, number, number] = [0.74, 0.18, 0.28];

  // 7.1 Voltage Mode: 0V vs MID (0.9V) vs VDD (1.8V) MUST have massive RGB distance & emissive jump!
  const vLow = computeConductorShading({
    layer: 'metal1',
    baseColor: m1Base,
    baseEmissive: 0.12,
    isConductive: true,
    isViaOrContact: false,
    isSubstrateOrWell: false,
    nodeVoltage: 0.0,
    vddVoltage: 1.8,
    colorMode: 'voltage',
  });
  const vMid = computeConductorShading({
    layer: 'metal1',
    baseColor: m1Base,
    baseEmissive: 0.12,
    isConductive: true,
    isViaOrContact: false,
    isSubstrateOrWell: false,
    nodeVoltage: 0.9,
    vddVoltage: 1.8,
    colorMode: 'voltage',
  });
  const vHigh = computeConductorShading({
    layer: 'metal1',
    baseColor: m1Base,
    baseEmissive: 0.12,
    isConductive: true,
    isViaOrContact: false,
    isSubstrateOrWell: false,
    nodeVoltage: 1.8,
    vddVoltage: 1.8,
    colorMode: 'voltage',
  });

  check('S7.1:VoltMode0VIsCharmingNotGloomyBlack', rgbLuminance(vLow.color) >= 0.30 && rgbLuminance(vLow.color) <= 0.55 && vLow.emissive <= 0.20, `lum=${rgbLuminance(vLow.color).toFixed(3)} em=${vLow.emissive}`);
  check('S7.1:VoltModeHighIsBlazingEmissive', vHigh.emissive > 0.90 && vHigh.color[0] > 0.90, `col=${vHigh.color.map((c) => c.toFixed(2))} em=${vHigh.emissive}`);
  check('S7.1:VoltModeHugeColorDistance0VsVdd', rgbDistance(vLow.color, vHigh.color) > 0.85, `dist=${rgbDistance(vLow.color, vHigh.color).toFixed(3)}`);
  check('S7.1:VoltModeMidDistinctFromBothRails', rgbDistance(vLow.color, vMid.color) > 0.35 && rgbDistance(vMid.color, vHigh.color) > 0.45, `dLow=${rgbDistance(vLow.color, vMid.color).toFixed(3)} dHigh=${rgbDistance(vMid.color, vHigh.color).toFixed(3)}`);
  check('S7.1:VoltModeEmissiveMonotonic', vLow.emissive < vMid.emissive && vMid.emissive < vHigh.emissive, `${vLow.emissive.toFixed(2)} < ${vMid.emissive.toFixed(2)} < ${vHigh.emissive.toFixed(2)}`);

  // 7.1B Inter-Layer Separability AT THE SAME VOLTAGE in Volt mode (M1, M2, Poly, N+Diff, P+Diff, Contact!)
  const layersToDistinguish = [
    { layer: 'metal1' as const, base: m1Base, via: false },
    { layer: 'metal2' as const, base: [0.56, 0.24, 0.76] as [number, number, number], via: false },
    { layer: 'poly' as const, base: polyBase, via: false },
    { layer: 'ndiff' as const, base: [0.08, 0.58, 0.34] as [number, number, number], via: false },
    { layer: 'pdiff' as const, base: [0.76, 0.38, 0.10] as [number, number, number], via: false },
    { layer: 'contact' as const, base: [0.64, 0.72, 0.80] as [number, number, number], via: true },
  ];
  for (const testV of [0.0, 1.8]) {
    const shadedLayers = layersToDistinguish.map((l) => ({
      name: l.layer,
      res: computeConductorShading({
        layer: l.layer,
        baseColor: l.base,
        baseEmissive: 0.12,
        isConductive: true,
        isViaOrContact: l.via,
        isSubstrateOrWell: false,
        nodeVoltage: testV,
        vddVoltage: 1.8,
        colorMode: 'voltage',
      }),
    }));
    const minReqDist = testV === 0 ? 0.18 : 0.28;
    for (let i = 0; i < shadedLayers.length; i++) {
      for (let j = i + 1; j < shadedLayers.length; j++) {
        const d = rgbDistance(shadedLayers[i].res.color, shadedLayers[j].res.color);
        check(
          `S7.1B:LayerSep_${testV}V_${shadedLayers[i].name}_vs_${shadedLayers[j].name}`,
          d >= minReqDist,
          `dist=${d.toFixed(3)} (min=${minReqDist})`
        );
      }
    }
  }

  // 7.2 Layer Mode: charming satin 0V (not pitch black!) vs vivid luminous HIGH (>1.8x luminance & >5x emissive!)
  const lLow = computeConductorShading({
    baseColor: polyBase,
    baseEmissive: 0.12,
    isConductive: true,
    isViaOrContact: false,
    isSubstrateOrWell: false,
    nodeVoltage: 0.0,
    vddVoltage: 1.8,
    colorMode: 'layer',
  });
  const lHigh = computeConductorShading({
    baseColor: polyBase,
    baseEmissive: 0.12,
    isConductive: true,
    isViaOrContact: false,
    isSubstrateOrWell: false,
    nodeVoltage: 1.8,
    vddVoltage: 1.8,
    colorMode: 'layer',
  });
  const lLumRatio = rgbLuminance(lHigh.color) / Math.max(0.01, rgbLuminance(lLow.color));
  check('S7.2:LayerMode0VCharmingNotPitchBlack', rgbLuminance(lLow.color) >= 0.14 && rgbLuminance(lLow.color) <= 0.35 && lLow.emissive <= 0.18, `lum=${rgbLuminance(lLow.color).toFixed(3)} em=${lLow.emissive}`);
  check('S7.2:LayerModeStrongLuminanceAndEmissiveJump', lLumRatio > 2.2 && lHigh.emissive > lLow.emissive * 5, `lumRatio=${lLumRatio.toFixed(2)} em=${lLow.emissive}->${lHigh.emissive}`);

  // 7.3 Substrate / N-Well stays calm recessed
  const nwellVolt = computeConductorShading({
    baseColor: [0.05, 0.34, 0.22],
    baseEmissive: 0.05,
    isConductive: false,
    isViaOrContact: false,
    isSubstrateOrWell: true,
    nodeVoltage: 1.8,
    vddVoltage: 1.8,
    colorMode: 'voltage',
  });
  check('S7.3:NwellStaysSubduedRecessed', rgbLuminance(nwellVolt.color) < 0.24 && nwellVolt.emissive <= 0.10, `lum=${rgbLuminance(nwellVolt.color).toFixed(3)}`);

  // 7.4 Vertical Contact / Via net inheritance on real SDL Inverter!
  const invSpice = `
MP1 OUT IN VDD VDD PMOS W=1.2u L=0.18u
MN1 OUT IN GND GND NMOS W=0.6u L=0.18u
`;
  const invRef = parseSpiceReferenceNetlist(invSpice, sky130);
  const invSdl = generateSdlLayoutFromNetlist(invRef, sky130, true, []);
  const invExt = extractLayout(invSdl.boxes, invSdl.labels, sky130, 'en');
  const contactBoxes = invSdl.boxes.filter((b) => resolvePhysicalLayer(b.layer, sky130).isViaOrContact);
  const resolvedContactNets = contactBoxes.map((cb) =>
    resolveBoxNetName(cb, resolvePhysicalLayer(cb.layer, sky130), invExt.nets)
  );
  check(
    'S7.4:ContactsAndViasInheritNetNames',
    contactBoxes.length > 0 && resolvedContactNets.filter(Boolean).length >= contactBoxes.length * 0.8,
    `resolved=${resolvedContactNets.filter(Boolean).length}/${contactBoxes.length}`
  );
  check(
    'S7.5:BeaconHexDistinctLowVsHigh',
    voltageNormToHex(0) === '#38bdf8' && voltageNormToHex(1) === '#ff6a24' && voltageNormToThermalRgb(0)[2] > voltageNormToThermalRgb(1)[2],
    `low=${voltageNormToHex(0)} high=${voltageNormToHex(1)}`
  );

  // 7.6 Safe Plaza Spawn on HUGE 120λ chip NEVER spawns inside southern metal/contact boxes!
  const hugeChipBounds = { cy: 60, minY: 0 }; // chipSouthZ = 60 (> old broken 28 clamp!)
  const southMetalWall = [{ x1: -40, x2: 40, z1: 54, z2: 67, y1: 0.2, y2: 3.1 }];
  const safeSpawn = computeSafePlazaSpawn(hugeChipBounds, southMetalWall, 0.38, 1.62);
  check(
    'S7.6:HugeChipSpawnClearsSouthMetalWall',
    safeSpawn.z > 68.0,
    `spawnZ=${safeSpawn.z.toFixed(2)} (wall ends at z=67)`
  );
}

// ============================================================================
// SUITE 8: PCELL DROP, SPLIT-NET PRIORITY, OUTER-SPACE LATCH-UP, FLOATING WELL & ERC
// ============================================================================

function runSuite8_PCellDropLatchUpErcSplitNetTorture(): void {
  console.log('\n[Suite 8] PCell-Drop, From-Layout, Wiring, Outer-Space Latch-Up, Floating N-Well & Split-Net Torture');

  const scmos = TECH_PRESETS.find((t) => t.id === 'scmos') || TECH_PRESETS[TECH_PRESETS.length - 1];
  const free45 = TECH_PRESETS.find((t) => t.id.includes('freepdk45')) || sky130;
  const invCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter') || EXAMPLE_CELLS[0];
  const nandCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_nand2')!;
  const otaCell = EXAMPLE_CELLS.find((c) => c.id === 'ota_5t_diff')!;

  // 8.1 ALL 8 PCells x GuardRing OFF/ON x Negative & Positive Coordinates next to CMOS_NAND2 (ZERO wires!)
  const pcellMatrix: Array<{ tag: string; params: AnyPCellParams }> = [
    { tag: 'NMOS_NoGR', params: { kind: 'mosfet', mosType: 'nmos', wPerFingerLambda: 12, lLambda: 2, fingers: 2, dummyGates: true, guardRing: false, routeSdMetal: true } },
    { tag: 'NMOS_GR', params: { kind: 'mosfet', mosType: 'nmos', wPerFingerLambda: 12, lLambda: 2, fingers: 2, dummyGates: true, guardRing: true, routeSdMetal: true } },
    { tag: 'PMOS_NoGR', params: { kind: 'mosfet', mosType: 'pmos', wPerFingerLambda: 16, lLambda: 2, fingers: 2, dummyGates: true, guardRing: false, routeSdMetal: true } },
    { tag: 'PMOS_GR', params: { kind: 'mosfet', mosType: 'pmos', wPerFingerLambda: 16, lLambda: 2, fingers: 2, dummyGates: true, guardRing: true, routeSdMetal: true } },
    { tag: 'DIFF_ABBA_N_NoGR', params: { kind: 'diff_pair', mosType: 'nmos', wPerFingerLambda: 12, lLambda: 2, pattern: 'abba', dummyGates: true, guardRing: false } },
    { tag: 'DIFF_ABBA_P_GR', params: { kind: 'diff_pair', mosType: 'pmos', wPerFingerLambda: 12, lLambda: 2, pattern: 'abba', dummyGates: true, guardRing: true } },
    { tag: 'DIFF_QUAD_N_GR', params: { kind: 'diff_pair', mosType: 'nmos', wPerFingerLambda: 12, lLambda: 2, pattern: 'quad_2d', dummyGates: true, guardRing: true } },
    { tag: 'MIRROR_1X4_N_NoGR', params: { kind: 'current_mirror', mosType: 'nmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: false } },
    { tag: 'MIRROR_1X4_N_GR', params: { kind: 'current_mirror', mosType: 'nmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: true } },
    { tag: 'MIRROR_1X4_P_NoGR', params: { kind: 'current_mirror', mosType: 'pmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: false } },
    { tag: 'MIRROR_1X4_P_GR', params: { kind: 'current_mirror', mosType: 'pmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: true } },
    { tag: 'GUARD_PTAP', params: { kind: 'guard_ring', tapType: 'ptap', innerWidthLambda: 20, innerHeightLambda: 20, ringWidthLambda: 4 } },
    { tag: 'GUARD_NTAP', params: { kind: 'guard_ring', tapType: 'ntap', innerWidthLambda: 20, innerHeightLambda: 20, ringWidthLambda: 4 } },
    { tag: 'SUB_PTAP', params: { kind: 'substrate_tap', tapType: 'ptap', cols: 2, rows: 1 } },
    { tag: 'SUB_NTAP', params: { kind: 'substrate_tap', tapType: 'ntap', cols: 2, rows: 1 } },
    { tag: 'POLY_RES', params: { kind: 'poly_res', strips: 3, stripLengthLambda: 18, stripWidthLambda: 2, dummyStrips: true } },
    { tag: 'MIM_CAP', params: { kind: 'mim_cap', widthLambda: 16, lengthLambda: 16, areaCapFfPerUm2: 2.0, perimCapFfPerUm: 0.12 } },
    { tag: 'MOM_CAP', params: { kind: 'mom_cap', fingers: 6, fingerLengthLambda: 16, metalLevels: 2 } },
  ];

  const baseNandExt = extractLayout(nandCell.boxes, nandCell.labels, scmos, 'en');
  const baseNandRefText = buildReferenceNetlistFromExtraction(baseNandExt, nandCell.name);
  const baseNandRefMos = parseSpiceReferenceNetlist(baseNandRefText, scmos);
  const baseNandSch = buildCleanSchematicFromMosfets(baseNandExt.mosfets, baseNandExt.passives ?? []);
  const baseNandAn = analyzeHierarchicalSchematic(baseNandSch.comps, baseNandSch.wires, nandCell.name, scmos, {});

  for (const item of pcellMatrix) {
    const pcell = generatePCell(item.params, scmos);
    const { cellDef } = subcircuitToCellDefinition(pcell.cell, {});
    const lib: Record<string, CellDefinition> = { [cellDef.id]: cellDef };

    // Drop at BOTH negative y (-25) AND positive y (+40) next to CMOS_NAND2!
    for (const [posTag, px, py] of [
      ['NegY', 85, -25],
      ['PosY', 85, 40],
    ] as const) {
      const inst: CellInstance = {
        id: `inst_${item.tag}_${posTag}`,
        cellId: cellDef.id,
        name: `I_${item.tag}_0`,
        x: px,
        y: py,
        rot90: 0,
        flipX: false,
        flipY: false,
        labelMode: 'prefix',
      };
      const flat = flattenHierarchy(nandCell.boxes, nandCell.labels, [inst], lib);
      const ext = extractLayout(flat.boxes, flat.labels, scmos, 'en');

      // 1) Zero mask DRC, zero split-nets, ZERO GND#2 / VDD#2 hijacking!
      const hasHijackedRail = ext.nets.some((n) => /^(GND|VDD)#\d+$/i.test(n.name));
      check(
        `S8.1:${item.tag}_${posTag}:ZeroDRC_ZeroSplit_NoRailHijack`,
        ext.drcViolations.length === 0 && (ext.splitNets?.length ?? 0) === 0 && !hasHijackedRail,
        `drc=${ext.drcViolations.map((d) => d.ruleCode).join(',')} split=${ext.splitNets?.length ?? 0} hijacked=${hasHijackedRail}`
      );

      // 2) CMOS_NAND2 bottom NMOS MUST remain cleanly connected to '0' (GND), NEVER 'GND#2'!
      const nandBottomNmos = ext.mosfets.find((m) => m.type === 'nmos' && m.gateNet === 'A');
      check(
        `S8.1:${item.tag}_${posTag}:BaseNandGndIntact`,
        Boolean(nandBottomNmos && (nandBottomNmos.sourceNet === '0' || nandBottomNmos.drainNet === '0')),
        `nandA=${nandBottomNmos ? `${nandBottomNmos.drainNet}/${nandBottomNmos.sourceNet}` : 'missing'}`
      );

      // 3) ZERO phantom flylines before From Layout!
      const flyBefore = computeRatsnestFlylines(baseNandRefMos, flat.boxes, ext, [], flat.labels);
      check(
        `S8.1:${item.tag}_${posTag}:ZeroPhantomFlylines`,
        flyBefore.length === 0,
        `fly=${flyBefore.map((f) => `${f.id}:${f.fromPin}->${f.toPin}`).join(', ')}`
      );

      // 4) From Layout (Flat Rebuild, ECO Append, AND Hierarchical Block Rebuild) -> LVS PASS + 0 Flylines!
      if (posTag === 'NegY') {
        const flatSch = buildCleanSchematicFromMosfets(ext.mosfets, ext.passives ?? []);
        const flatAn = analyzeHierarchicalSchematic(flatSch.comps, flatSch.wires, nandCell.name, scmos, {});
        const lvsFlat = runLvsVerification(
          parseSpiceReferenceNetlist(flatAn.flatSpiceText, scmos),
          ext,
          'en',
          12,
          parseSpiceReferencePassives(flatAn.flatSpiceText),
          flat.boxes,
          flat.labels
        );
        const flyFlat = computeRatsnestFlylines(
          parseSpiceReferenceNetlist(flatAn.flatSpiceText, scmos),
          flat.boxes,
          ext,
          parseSpiceReferencePassives(flatAn.flatSpiceText),
          flat.labels
        );
        check(
          `S8.1:${item.tag}:FlatFromLayout_LVS_Pass_0Fly`,
          lvsFlat.status === 'pass' && flyFlat.length === 0 && !/GND#2|VDD#2/i.test(flatAn.flatSpiceText),
          `lvs=${lvsFlat.status} issues=${lvsFlat.issues.map((i) => i.code).join(',')} fly=${flyFlat.length}`
        );

        const diff = diffLayoutAgainstSchematic(ext.mosfets, baseNandSch.comps, ext.passives ?? [], baseNandAn.mosPinNets);
        const eco = appendLayoutMosfetsToSchematic(
          baseNandSch.comps,
          baseNandSch.wires,
          diff.addedDevices,
          diff.addedPassives,
          baseNandAn.distinctNets
        );
        const ecoAn = analyzeHierarchicalSchematic(eco.snapshot.comps, eco.snapshot.wires, nandCell.name, scmos, {});
        const lvsEco = runLvsVerification(
          parseSpiceReferenceNetlist(ecoAn.flatSpiceText, scmos),
          ext,
          'en',
          12,
          parseSpiceReferencePassives(ecoAn.flatSpiceText),
          flat.boxes,
          flat.labels
        );
        check(
          `S8.1:${item.tag}:EcoAppendFromLayout_LVS_Pass`,
          lvsEco.status === 'pass',
          `lvs=${lvsEco.status} issues=${lvsEco.issues.map((i) => `${i.code}:${i.title}`).join(' | ')}`
        );

        const hierSch = buildHierarchicalSchematicFromLayoutSrefs(
          nandCell.boxes,
          nandCell.labels,
          [inst],
          lib,
          ext,
          scmos,
          {}
        );
        const hierAn = analyzeHierarchicalSchematic(hierSch.comps, hierSch.wires, nandCell.name, scmos, hierSch.subcells);
        const lvsHier = runLvsVerification(
          parseSpiceReferenceNetlist(hierAn.flatSpiceText, scmos),
          ext,
          'en',
          12,
          parseSpiceReferencePassives(hierAn.flatSpiceText),
          flat.boxes,
          flat.labels
        );
        check(
          `S8.1:${item.tag}:HierFromLayout_LVS_Pass`,
          lvsHier.status === 'pass',
          `lvs=${lvsHier.status} issues=${lvsHier.issues.map((i) => `${i.code}:${i.title}`).join(' | ')}`
        );
      }
    }
  }

  // 8.1B Also verify dropping Current Mirror next to EVERY key built-in example (Inverter, NAND2, Current Mirror, 5T OTA, Miller Op-Amp, 6T SRAM)
  //      and running `Yes — Sync ECO` (zero spurious deletions, +2 Mirror MOS, LVS PASS on 1st click!)
  const mirN = generatePCell(
    { kind: 'current_mirror', mosType: 'nmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: false },
    sky130
  );
  const { cellDef: mirNDef } = subcircuitToCellDefinition(mirN.cell, {});
  const keyExamples = [
    invCell,
    nandCell,
    EXAMPLE_CELLS.find((c) => c.id === 'sram_6t')!,
    EXAMPLE_CELLS.find((c) => c.id === 'current_mirror_1to2')!,
    otaCell,
    EXAMPLE_CELLS.find((c) => c.id === 'miller_opamp_2stg')!,
  ];
  for (const baseCell of keyExamples) {
    const baseFlat = flattenHierarchy(baseCell.boxes, baseCell.labels, baseCell.instances ?? [], baseCell.cellLibrary ?? {});
    const baseExt = extractLayout(baseFlat.boxes, baseFlat.labels, sky130, 'en');
    const baseSch = buildCleanSchematicFromMosfets(baseExt.mosfets, baseExt.passives ?? []);
    const baseAn = analyzeHierarchicalSchematic(baseSch.comps, baseSch.wires, baseCell.name, sky130, {});
    const maxBaseX = Math.max(0, ...baseFlat.boxes.map((b) => Math.max(b.x1, b.x2)));
    const inst: CellInstance = {
      id: `inst_mir_${baseCell.id}`,
      cellId: mirNDef.id,
      name: 'I_MIRROR_1X4_NMOS_0',
      x: maxBaseX + 35,
      y: -15,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    };
    const flat = flattenHierarchy(
      baseCell.boxes,
      baseCell.labels,
      [...(baseCell.instances ?? []), inst],
      { ...(baseCell.cellLibrary ?? {}), [mirNDef.id]: mirNDef }
    );
    const ext = extractLayout(flat.boxes, flat.labels, sky130, 'en');
    check(
      `S8.1B:${baseCell.id}+Mirror:Clean0DRC_0Split`,
      ext.drcViolations.length === 0 && (ext.splitNets?.length ?? 0) === 0,
      `drc=${ext.drcViolations.length} split=${ext.splitNets?.length ?? 0}`
    );
    const diff = diffLayoutAgainstSchematic(ext.mosfets, baseSch.comps, ext.passives ?? [], baseAn.mosPinNets);
    check(
      `S8.1B:${baseCell.id}+Mirror:EcoDiffExactPlus2ZeroRemoved`,
      diff.removedCompIds.length === 0 && diff.addedDevices.length === 2,
      `added=${diff.addedDevices.length} removed=${diff.removedCompIds.length}`
    );
    const eco = appendLayoutMosfetsToSchematic(
      baseSch.comps,
      baseSch.wires,
      diff.addedDevices,
      diff.addedPassives,
      baseAn.distinctNets
    );
    const ecoAn = analyzeHierarchicalSchematic(eco.snapshot.comps, eco.snapshot.wires, baseCell.name, sky130, {});
    const ecoLvs = runLvsVerification(
      parseSpiceReferenceNetlist(ecoAn.flatSpiceText, sky130),
      ext,
      'en',
      12,
      parseSpiceReferencePassives(ecoAn.flatSpiceText),
      flat.boxes,
      flat.labels
    );
    check(
      `S8.1B:${baseCell.id}+Mirror:EcoFirstClickLvsPass`,
      ecoLvs.status === 'pass',
      `lvs=${ecoLvs.status} issues=${ecoLvs.issues.map((i) => `${i.code}:${i.title}`).join(' | ')}`
    );
  }

  // 8.2 Physical M1 Wire Connecting MIRROR:SRC to NAND2:GND -> Auto-Merges into GND ('0'), Clears ERC.FLOATING_ISLAND!
  {
    const mirScmos = generatePCell(
      { kind: 'current_mirror', mosType: 'nmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: false },
      scmos
    );
    const { cellDef: mDef } = subcircuitToCellDefinition(mirScmos.cell, {});
    const inst: CellInstance = {
      id: 'inst_wire_mir',
      cellId: mDef.id,
      name: 'I_MIRROR_1X4_NMOS_0',
      x: 72,
      y: -5,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    };
    const flatUnwired = flattenHierarchy(nandCell.boxes, nandCell.labels, [inst], { [mDef.id]: mDef });
    const extUnwired = extractLayout(flatUnwired.boxes, flatUnwired.labels, scmos, 'en');
    const soUnwired = runSignoffSuite(flatUnwired.boxes, extUnwired, scmos, 'en');
    check(
      'S8.2:UnwiredMirrorFlaggedByErcFloatingIsland',
      soUnwired.issues.some((i) => i.ruleCode === 'ERC.FLOATING_ISLAND'),
      `signoff=${soUnwired.issues.map((i) => i.ruleCode).join(',')}`
    );

    // Find exact M1 coordinates of NAND2's GND rail and Mirror's SRC rail
    const gndLbl = nandCell.labels.find((l) => l.text.toUpperCase() === 'GND')!;
    const srcLblFlat = flatUnwired.labels.find((l) => l.text.endsWith(':SRC'))!;
    // Route an orthogonal M1 L-bridge below y=-12 from NAND2 GND rail to Mirror SRC rail
    const bridgeBoxes: LayoutBox[] = [
      ...nandCell.boxes,
      { id: 'w-gnd-drop', layer: 'metal1', x1: gndLbl.x - 2, y1: -16, x2: gndLbl.x + 2, y2: gndLbl.y + 2 },
      { id: 'w-gnd-horiz', layer: 'metal1', x1: gndLbl.x - 2, y1: -16, x2: srcLblFlat.x + 2, y2: -12 },
      { id: 'w-gnd-rise', layer: 'metal1', x1: srcLblFlat.x - 2, y1: -16, x2: srcLblFlat.x + 2, y2: srcLblFlat.y + 2 },
    ];
    const flatWired = flattenHierarchy(bridgeBoxes, nandCell.labels, [inst], { [mDef.id]: mDef });
    const extWired = extractLayout(flatWired.boxes, flatWired.labels, scmos, 'en');
    const soWired = runSignoffSuite(flatWired.boxes, extWired, scmos, 'en');
    const mirrorMos = extWired.mosfets.filter((m) => m.gateNet.includes(':IREF'));
    const allMirSourcesOnGnd =
      mirrorMos.length === 5 &&
      mirrorMos.every((m) => m.sourceNet === '0' || m.drainNet === '0');
    check(
      'S8.2:WiredSrcToGndMergesCleanlyIntoGnd0',
      extWired.drcViolations.length === 0 &&
        (extWired.splitNets?.length ?? 0) === 0 &&
        allMirSourcesOnGnd,
      `drc=${extWired.drcViolations.length} split=${extWired.splitNets?.length ?? 0} mirNets=${mirrorMos.map((m) => `${m.drainNet}/${m.sourceNet}`).join(',')}`
    );
    check(
      'S8.2:WiredMirrorClearsErcFloatingIsland',
      !soWired.issues.some((i) => i.ruleCode === 'ERC.FLOATING_ISLAND'),
      `signoff=${soWired.issues.map((i) => i.ruleCode).join(',')}`
    );
    const schWired = buildCleanSchematicFromMosfets(extWired.mosfets, extWired.passives ?? []);
    const anWired = analyzeHierarchicalSchematic(schWired.comps, schWired.wires, nandCell.name, scmos, {});
    const lvsWired = runLvsVerification(
      parseSpiceReferenceNetlist(anWired.flatSpiceText, scmos),
      extWired,
      'en',
      12,
      [],
      flatWired.boxes,
      flatWired.labels
    );
    check('S8.2:WiredMirrorFromLayout_LVS_Pass', lvsWired.status === 'pass', lvsWired.issues.map((i) => i.title).join(' | '));
  }

  // 8.3 OUTER-SPACE FOUNDRY LATCH-UP & FLOATING ISOLATED N-WELL STRESS TEST (EXACT USER SCENARIO!)
  {
    const libSky: Record<string, CellDefinition> = { [mirNDef.id]: mirNDef };

    // 8.3A Nearby (< 15um on Sky130A): 0 Latch-Up errors, but ERC.FLOATING_ISLAND warns!
    const nearInst: CellInstance = {
      id: 'lu_near',
      cellId: mirNDef.id,
      name: 'I_MIR_NEAR',
      x: 60,
      y: 0,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    };
    const flatNear = flattenHierarchy(invCell.boxes, invCell.labels, [nearInst], libSky);
    const extNear = extractLayout(flatNear.boxes, flatNear.labels, sky130, 'en');
    const soNear = runSignoffSuite(flatNear.boxes, extNear, sky130, 'en');
    check(
      'S8.3A:NearbyNmosMirrorPassesLatchUpButWarnsFloatingIsland',
      soNear.issues.filter((i) => i.category === 'latchup').length === 0 &&
        soNear.issues.some((i) => i.ruleCode === 'ERC.FLOATING_ISLAND'),
      `issues=${soNear.issues.map((i) => i.ruleCode).join(',')}`
    );

    // 8.3B Flung into Outer Space (240λ, 140λ -> ~21um > 15um Sky130A limit!): MUST FAIL LATCHUP.PTAP!
    const spaceInst: CellInstance = {
      ...nearInst,
      id: 'lu_space',
      name: 'I_MIR_SPACE',
      x: 240,
      y: 140,
    };
    const flatSpace = flattenHierarchy(invCell.boxes, invCell.labels, [spaceInst], libSky);
    const extSpace = extractLayout(flatSpace.boxes, flatSpace.labels, sky130, 'en');
    const soSpace = runSignoffSuite(flatSpace.boxes, extSpace, sky130, 'en');
    const luErrs = soSpace.issues.filter((i) => i.ruleCode === 'LATCHUP.PTAP' && i.severity === 'error');
    check(
      'S8.3B:OuterSpaceNmosMirrorFailsHardLatchUpPtap',
      soSpace.status === 'fail' && luErrs.length === 5,
      `status=${soSpace.status} luErrs=${luErrs.length}`
    );

    // 8.3C Uncontacted raw PTAP right next to outer-space mirror MUST STILL FAIL LATCHUP.PTAP!
    const fakeUncontactedPtap: LayoutBox = {
      id: 'fake-ptap',
      layer: 'ptap',
      x1: 235,
      y1: 135,
      x2: 245,
      y2: 145,
    };
    const flatFakeTap = flattenHierarchy([...invCell.boxes, fakeUncontactedPtap], invCell.labels, [spaceInst], libSky);
    const extFakeTap = extractLayout(flatFakeTap.boxes, flatFakeTap.labels, sky130, 'en');
    const soFakeTap = runSignoffSuite(flatFakeTap.boxes, extFakeTap, sky130, 'en');
    check(
      'S8.3C:UncontactedPtapDoesNotCheatLatchUp',
      soFakeTap.status === 'fail' && soFakeTap.issues.filter((i) => i.ruleCode === 'LATCHUP.PTAP').length === 5,
      `status=${soFakeTap.status}`
    );

    // 8.3D Guard Ring ON in Outer Space -> Clears LATCHUP.PTAP, BUT ERC.PTAP_NOT_TIED STILL warns it isn't wired to GND!
    const mirNGr = generatePCell(
      { kind: 'current_mirror', mosType: 'nmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: true },
      sky130
    );
    const { cellDef: mirNGrDef } = subcircuitToCellDefinition(mirNGr.cell, {});
    const spaceGrInst: CellInstance = {
      id: 'lu_space_gr',
      cellId: mirNGrDef.id,
      name: 'I_MIR_SPACE_GR',
      x: 240,
      y: 140,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    };
    const flatSpaceGr = flattenHierarchy(invCell.boxes, invCell.labels, [spaceGrInst], { [mirNGrDef.id]: mirNGrDef });
    const extSpaceGr = extractLayout(flatSpaceGr.boxes, flatSpaceGr.labels, sky130, 'en');
    const soSpaceGr = runSignoffSuite(flatSpaceGr.boxes, extSpaceGr, sky130, 'en');
    check(
      'S8.3D:OuterSpaceGuardRingClearsLatchUpAndFlagsUntiedTapErc',
      soSpaceGr.issues.filter((i) => i.category === 'latchup').length === 0 &&
        soSpaceGr.issues.some((i) => i.ruleCode === 'ERC.PTAP_NOT_TIED'),
      `issues=${soSpaceGr.issues.map((i) => i.ruleCode).join(',')}`
    );

    // 8.3E PMOS Mirror nearby (60, 0) WITHOUT Guard Ring -> ISOLATED FLOATING N-WELL MUST FAIL LATCHUP.NTAP IMMEDIATELY!
    const mirP = generatePCell(
      { kind: 'current_mirror', mosType: 'pmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: false },
      sky130
    );
    const { cellDef: mirPDef } = subcircuitToCellDefinition(mirP.cell, {});
    const pNearInst: CellInstance = {
      id: 'lu_pmos_near',
      cellId: mirPDef.id,
      name: 'I_PMIR_NEAR',
      x: 60,
      y: 0,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    };
    const flatPNear = flattenHierarchy(invCell.boxes, invCell.labels, [pNearInst], { [mirPDef.id]: mirPDef });
    const extPNear = extractLayout(flatPNear.boxes, flatPNear.labels, sky130, 'en');
    const soPNear = runSignoffSuite(flatPNear.boxes, extPNear, sky130, 'en');
    const floatingWellErrs = soPNear.issues.filter((i) => i.ruleCode === 'LATCHUP.NTAP' && i.severity === 'error');
    check(
      'S8.3E:NearbyIsolatedPmosNwellFailsHardFloatingWellLatchUp',
      soPNear.status === 'fail' && floatingWellErrs.length === 5,
      `status=${soPNear.status} ntapErrs=${floatingWellErrs.length}`
    );

    // 8.3F PMOS Mirror WITH Guard Ring -> Clears LATCHUP.NTAP, flags ERC.NTAP_NOT_TIED!
    const mirPGr = generatePCell(
      { kind: 'current_mirror', mosType: 'pmos', wPerFingerLambda: 18, lLambda: 2, refFingers: 1, outFingers: 4, diodeConnected: true, dummyGates: true, guardRing: true },
      sky130
    );
    const { cellDef: mirPGrDef } = subcircuitToCellDefinition(mirPGr.cell, {});
    const pGrInst: CellInstance = {
      ...pNearInst,
      id: 'lu_pmos_gr',
      cellId: mirPGrDef.id,
      name: 'I_PMIR_GR',
    };
    const flatPGr = flattenHierarchy(invCell.boxes, invCell.labels, [pGrInst], { [mirPGrDef.id]: mirPGrDef });
    const extPGr = extractLayout(flatPGr.boxes, flatPGr.labels, sky130, 'en');
    const soPGr = runSignoffSuite(flatPGr.boxes, extPGr, sky130, 'en');
    check(
      'S8.3F:PmosGuardRingClearsLatchUpAndFlagsUntiedNtapErc',
      soPGr.issues.filter((i) => i.category === 'latchup').length === 0 &&
        soPGr.issues.some((i) => i.ruleCode === 'ERC.NTAP_NOT_TIED'),
      `issues=${soPGr.issues.map((i) => i.ruleCode).join(',')}`
    );

    // 8.3G FreePDK45 tighter 10um Latch-Up limit check (at x=160λ * 0.075? FreePDK45 lambda=0.025um -> 450λ = 11.25um > 10um!)
    const freeSpaceInst: CellInstance = { ...nearInst, id: 'lu_free45', x: Math.ceil(12 / free45.lambdaUm), y: 0 };
    const flatFree = flattenHierarchy(invCell.boxes, invCell.labels, [freeSpaceInst], libSky);
    const extFree = extractLayout(flatFree.boxes, flatFree.labels, free45, 'en');
    const soFree = runSignoffSuite(flatFree.boxes, extFree, free45, 'en');
    check(
      'S8.3G:FreePDK45Tight10umLatchUpEnforced',
      soFree.status === 'fail' && soFree.issues.some((i) => i.ruleCode === 'LATCHUP.PTAP'),
      `limit=${soFree.maxTapDistanceLimitUm}um maxObs=${soFree.maxObservedTapDistUm.toFixed(2)}um`
    );
  }

  // 8.4 Substrate & Guard-Ring Soft-Connect DRC / ERC Torture (Real Silicon Tape-Out Killers!)
  {
    // 8.4A Exact Student Tape-Out Bug: P-Tap Guard Ring accidentally tied to VDD alongside GND P-Tap -> SUBSTRATE.VDD_GND_SHORT!
    const badSubBoxes: LayoutBox[] = [
      ...invCell.boxes,
      { id: 'bad-gr-ptap', layer: 'ptap', x1: 42, y1: 6, x2: 50, y2: 12 },
      { id: 'bad-gr-cont', layer: 'contact', x1: 45, y1: 8, x2: 47, y2: 10 },
      { id: 'bad-gr-m1', layer: 'metal1', x1: 44, y1: 7, x2: 48, y2: 11 },
    ];
    const badSubLabels: LayoutLabel[] = [
      ...invCell.labels,
      { id: 'bad-gr-lbl', text: 'VDD', x: 46, y: 9, layer: 'metal1' },
    ];
    const extBadSubEn = extractLayout(badSubBoxes, badSubLabels, sky130, 'en');
    const extBadSubTr = extractLayout(badSubBoxes, badSubLabels, sky130, 'tr');
    const soBadSub = runSignoffSuite(badSubBoxes, extBadSubEn, sky130, 'en');
    check(
      'S8.4A:PtapTiedToVddTriggersHardSubstrateShortDrcAndErc',
      extBadSubEn.drcViolations.some((v) => v.ruleCode === 'SUBSTRATE.VDD_GND_SHORT' && v.severity === 'error') &&
        extBadSubTr.drcViolations.some((v) => v.ruleCode === 'SUBSTRATE.VDD_GND_SHORT' && v.message.includes('P-Substrat')) &&
        soBadSub.status === 'fail' &&
        soBadSub.issues.some((i) => i.ruleCode === 'ERC.SUBSTRATE_VDD_SHORT' && i.severity === 'error'),
      `drc=${extBadSubEn.drcViolations.map((v) => v.ruleCode).join(',')} so=${soBadSub.issues.map((i) => i.ruleCode).join(',')}`
    );

    // 8.4B N-Tap placed OUTSIDE N-Well -> TAP.NTAP_OUTSIDE_NWELL
    const badNtapOutBoxes: LayoutBox[] = [
      ...invCell.boxes,
      { id: 'bad-ntap-out', layer: 'ntap', x1: 44, y1: 6, x2: 50, y2: 12 },
      { id: 'bad-ntap-c', layer: 'contact', x1: 46, y1: 8, x2: 48, y2: 10 },
      { id: 'bad-ntap-m1', layer: 'metal1', x1: 45, y1: 7, x2: 49, y2: 11 },
    ];
    const extNtapOut = extractLayout(badNtapOutBoxes, invCell.labels, sky130, 'en');
    check(
      'S8.4B:NtapOutsideNwellTriggersDrcError',
      extNtapOut.drcViolations.some((v) => v.ruleCode === 'TAP.NTAP_OUTSIDE_NWELL' && v.severity === 'error'),
      `drc=${extNtapOut.drcViolations.map((v) => v.ruleCode).join(',')}`
    );

    // 8.4C P-Tap placed INSIDE N-Well -> TAP.PTAP_INSIDE_NWELL
    const badPtapInBoxes: LayoutBox[] = [
      ...invCell.boxes,
      { id: 'bad-nw-box', layer: 'nwell', x1: 40, y1: 20, x2: 60, y2: 40 },
      { id: 'bad-ptap-in', layer: 'ptap', x1: 46, y1: 26, x2: 54, y2: 34 },
      { id: 'bad-ptap-in-c', layer: 'contact', x1: 49, y1: 29, x2: 51, y2: 31 },
      { id: 'bad-ptap-in-m1', layer: 'metal1', x1: 48, y1: 28, x2: 52, y2: 32 },
    ];
    const extPtapIn = extractLayout(badPtapInBoxes, invCell.labels, sky130, 'en');
    check(
      'S8.4C:PtapInsideNwellTriggersDrcError',
      extPtapIn.drcViolations.some((v) => v.ruleCode === 'TAP.PTAP_INSIDE_NWELL' && v.severity === 'error'),
      `drc=${extPtapIn.drcViolations.map((v) => v.ruleCode).join(',')}`
    );

    // 8.4D N-Well Guard Ring / N-Tap wired to GND -> WELL.NTAP_TIED_TO_GND + ERC.WELL_GND_SHORT
    const badWellGndBoxes: LayoutBox[] = [
      ...invCell.boxes,
      { id: 'bad-nw-gnd', layer: 'nwell', x1: 42, y1: 20, x2: 62, y2: 40 },
      { id: 'bad-ntap-gnd', layer: 'ntap', x1: 48, y1: 26, x2: 56, y2: 34 },
      { id: 'bad-ntap-gnd-c', layer: 'contact', x1: 51, y1: 29, x2: 53, y2: 31 },
      { id: 'bad-ntap-gnd-m1', layer: 'metal1', x1: 50, y1: 28, x2: 54, y2: 32 },
    ];
    const badWellGndLabels: LayoutLabel[] = [
      ...invCell.labels,
      { id: 'bad-nw-gnd-lbl', text: 'GND', x: 52, y: 30, layer: 'metal1' },
    ];
    const extWellGnd = extractLayout(badWellGndBoxes, badWellGndLabels, sky130, 'en');
    const soWellGnd = runSignoffSuite(badWellGndBoxes, extWellGnd, sky130, 'en');
    check(
      'S8.4D:NtapTiedToGndTriggersWellShortDrcAndErc',
      extWellGnd.drcViolations.some((v) => v.ruleCode === 'WELL.NTAP_TIED_TO_GND' && v.severity === 'error') &&
        soWellGnd.status === 'fail' &&
        soWellGnd.issues.some((i) => i.ruleCode === 'ERC.WELL_GND_SHORT' && i.severity === 'error'),
      `drc=${extWellGnd.drcViolations.map((v) => v.ruleCode).join(',')} so=${soWellGnd.issues.map((i) => i.ruleCode).join(',')}`
    );

    // 8.4E Global P-Sub P-Tap wired to active signal net OUT while GND P-Tap exists -> SUBSTRATE.SOFT_SHORT
    const badSigSubBoxes: LayoutBox[] = [
      ...invCell.boxes,
      { id: 'bad-sig-ptap', layer: 'ptap', x1: 44, y1: 6, x2: 50, y2: 12 },
      { id: 'bad-sig-c', layer: 'contact', x1: 46, y1: 8, x2: 48, y2: 10 },
      { id: 'bad-sig-m1', layer: 'metal1', x1: 45, y1: 7, x2: 49, y2: 11 },
    ];
    const badSigSubLabels: LayoutLabel[] = [
      ...invCell.labels,
      { id: 'bad-sig-lbl', text: 'OUT', x: 47, y: 9, layer: 'metal1' },
    ];
    const extSigSub = extractLayout(badSigSubBoxes, badSigSubLabels, sky130, 'en');
    check(
      'S8.4E:PtapWiredToSignalNetTriggersSubstrateSoftShort',
      extSigSub.drcViolations.some((v) => v.ruleCode === 'SUBSTRATE.SOFT_SHORT' && v.severity === 'error'),
      `drc=${extSigSub.drcViolations.map((v) => v.ruleCode).join(',')}`
    );

    // 8.4F Triple-Well Isolated P-Well inside Deep N-Well tied to quiet bias VBIAS_ISO -> ZERO Substrate Short false positive!
    const tripleWellBoxes: LayoutBox[] = [
      ...invCell.boxes,
      { id: 'tw-dnw', layer: 'dnwell', x1: 48, y1: 4, x2: 88, y2: 44 },
      // N-Well bias perimeter ring around DNW (leaving hollow isolated P-Well center x=58..78, y=14..34!)
      { id: 'tw-nw-b', layer: 'nwell', x1: 44, y1: 0, x2: 92, y2: 12 },
      { id: 'tw-nw-t', layer: 'nwell', x1: 44, y1: 36, x2: 92, y2: 48 },
      { id: 'tw-nw-l', layer: 'nwell', x1: 44, y1: 12, x2: 56, y2: 36 },
      { id: 'tw-nw-r', layer: 'nwell', x1: 80, y1: 12, x2: 92, y2: 36 },
      // Isolated P-Tap inside hollow DNW center wired to isolated quiet ground VBIAS_ISO
      { id: 'tw-iso-ptap', layer: 'ptap', x1: 64, y1: 20, x2: 70, y2: 26 },
      { id: 'tw-iso-c', layer: 'contact', x1: 66, y1: 22, x2: 68, y2: 24 },
      { id: 'tw-iso-m1', layer: 'metal1', x1: 65, y1: 21, x2: 69, y2: 25 },
    ];
    const tripleWellLabels: LayoutLabel[] = [
      ...invCell.labels,
      { id: 'tw-iso-lbl', text: 'VBIAS_ISO', x: 67, y: 23, layer: 'metal1' },
    ];
    const extTriple = extractLayout(tripleWellBoxes, tripleWellLabels, sky130, 'en');
    const tapErrorsTriple = extTriple.drcViolations.filter(
      (v) => v.ruleCode.startsWith('TAP.') || v.ruleCode.startsWith('SUBSTRATE.') || v.ruleCode.startsWith('WELL.NTAP')
    );
    check(
      'S8.4F:TripleWellIsolatedPwellInDnwHasZeroFalsePositiveSubstrateShort',
      tapErrorsTriple.length === 0,
      `tapErrors=${tapErrorsTriple.map((v) => v.ruleCode).join(',')}`
    );
  }

  // 8.4 Genuine Split-Net Priority (Top-Level ALWAYS owns GND over Child SREF below y=0) & Exact Label Anchors!
  {
    const childCell: CellDefinition = {
      id: 'custom-subcell-gnd',
      name: 'SUB_GND_BLOCK',
      boxes: [
        { id: 'c-m1', layer: 'metal1', x1: 0, y1: 0, x2: 30, y2: 4 },
        { id: 'c-m1-up', layer: 'metal1', x1: 12, y1: 4, x2: 16, y2: 30 }, // Tall T-shape so bbox center != label!
      ],
      labels: [{ id: 'c-l1', layer: 'metal1', x: 5, y: 2, text: 'GND' }],
    };
    const topBoxes: LayoutBox[] = [
      { id: 't-m1', layer: 'metal1', x1: 0, y1: 20, x2: 30, y2: 24 },
      { id: 't-m1-up', layer: 'metal1', x1: 20, y1: 24, x2: 24, y2: 60 },
    ];
    const topLabels: LayoutLabel[] = [{ id: 't-l1', layer: 'metal1', x: 4, y: 22, text: 'GND' }];
    // Place child SREF BELOW top-level rail (y = -20 < 20!)
    const subInst: CellInstance = {
      id: 'sub_below',
      cellId: childCell.id,
      name: 'I_SUB_0',
      x: 60,
      y: -20,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    };
    const flatSplit = flattenHierarchy(topBoxes, topLabels, [subInst], { [childCell.id]: childCell });
    const extSplit = extractLayout(flatSplit.boxes, flatSplit.labels, sky130, 'en');
    const gndSplit = (extSplit.splitNets ?? []).find((s) => s.label.toUpperCase() === 'GND');
    check(
      'S8.4:GenuineSplitNetDetectedAndDrcFlagged',
      Boolean(gndSplit && gndSplit.islands.length === 2) &&
        extSplit.drcViolations.some((v) => v.ruleCode === 'SPLIT-NET'),
      `split=${JSON.stringify(gndSplit)}`
    );
    if (gndSplit && gndSplit.islands.length === 2) {
      // Island 0 MUST be top-level label at (4, 22) with netName '0', NOT hijacked by child at (65, -18)!
      const topIsl = gndSplit.islands[0];
      const childIsl = gndSplit.islands[1];
      check(
        'S8.4:TopLevelOwnsPrimaryGndOverLowerChildSref',
        topIsl.netName === '0' && childIsl.netName === 'GND#2',
        `isl0=${topIsl.netName}@(${topIsl.cx},${topIsl.cy}) isl1=${childIsl.netName}@(${childIsl.cx},${childIsl.cy})`
      );
      check(
        'S8.4:SplitFlylineAnchorsSitOnActualLabelsNotAirBboxCenter',
        Math.hypot(topIsl.cx - 4, topIsl.cy - 22) < 0.01 &&
          Math.hypot(childIsl.cx - 65, childIsl.cy - -18) < 0.01,
        `top=(${topIsl.cx},${topIsl.cy}) expected (4,22); child=(${childIsl.cx},${childIsl.cy}) expected (65,-18)`
      );
    }
  }

  // 8.5 Multi-Layer CMP Dummy Metal Fill (METAL1 & METAL2!) -> Clears Low Density with 0 DRC & 0 Shorts!
  {
    const libSky: Record<string, CellDefinition> = { [mirNDef.id]: mirNDef };
    const instM2: CellInstance = {
      id: 'inst_m2_fill',
      cellId: mirNDef.id,
      name: 'I_MIR_M2',
      x: 60,
      y: 0,
      rot90: 0,
      flipX: false,
      flipY: false,
      labelMode: 'prefix',
    };
    const flat0 = flattenHierarchy(invCell.boxes, invCell.labels, [instM2], libSky);
    const ext0 = extractLayout(flat0.boxes, flat0.labels, sky130, 'en');
    const so0 = runSignoffSuite(flat0.boxes, ext0, sky130, 'en');
    const m2Before = so0.densitySummaries.find((d) => d.layer === 'metal2')!;
    check(
      'S8.5:Metal2StartsLowDensity',
      m2Before && m2Before.globalDensityPct < 20 && so0.issues.some((i) => i.ruleCode === 'DENSITY.MIN.METAL2'),
      `m2Before=${m2Before?.globalDensityPct.toFixed(1)}%`
    );

    const m2Fill = generateDummyMetalFill(flat0.boxes, sky130, 'metal2');
    const flat1 = flattenHierarchy([...invCell.boxes, ...m2Fill], invCell.labels, [instM2], libSky);
    const ext1 = extractLayout(flat1.boxes, flat1.labels, sky130, 'en');
    const so1 = runSignoffSuite(flat1.boxes, ext1, sky130, 'en');
    const m2After = so1.densitySummaries.find((d) => d.layer === 'metal2')!;
    check(
      'S8.5:Metal2DummyFillClearsLowDensityWithZeroDrc',
      m2Fill.length > 0 &&
        ext1.drcViolations.length === 0 &&
        (ext1.shortedLabels?.length ?? 0) === 0 &&
        m2After.globalDensityPct >= 20 &&
        m2After.globalDensityPct <= 80 &&
        !so1.issues.some((i) => i.ruleCode === 'DENSITY.MIN.METAL2'),
      `tiles=${m2Fill.length} m2After=${m2After?.globalDensityPct.toFixed(1)}% drc=${ext1.drcViolations.map((v) => v.ruleCode).join(',')}`
    );

    // Wide layout where BOTH M1 & M2 are low -> sequential fill of both layers clears BOTH!
    const instWide: CellInstance = { ...instM2, id: 'inst_wide', x: 140, y: 40 };
    const flatW0 = flattenHierarchy(invCell.boxes, invCell.labels, [instWide], libSky);
    const fM1 = generateDummyMetalFill(flatW0.boxes, sky130, 'metal1');
    const fM2 = generateDummyMetalFill([...flatW0.boxes, ...fM1], sky130, 'metal2');
    const flatW1 = flattenHierarchy([...invCell.boxes, ...fM1, ...fM2], invCell.labels, [instWide], libSky);
    const extW1 = extractLayout(flatW1.boxes, flatW1.labels, sky130, 'en');
    const soW1 = runSignoffSuite(flatW1.boxes, extW1, sky130, 'en');
    const wM1 = soW1.densitySummaries.find((d) => d.layer === 'metal1')!;
    const wM2 = soW1.densitySummaries.find((d) => d.layer === 'metal2')!;
    check(
      'S8.5:MultiLayerM1PlusM2DummyFillBothIn20To80AndZeroDrc',
      extW1.drcViolations.length === 0 &&
        wM1.globalDensityPct >= 20 &&
        wM1.globalDensityPct <= 80 &&
        wM2.globalDensityPct >= 20 &&
        wM2.globalDensityPct <= 80,
      `M1=${wM1.globalDensityPct.toFixed(1)}% M2=${wM2.globalDensityPct.toFixed(1)}% drc=${extW1.drcViolations.map((v) => v.ruleCode).join(',')}`
    );
  }

  // 8.6 Bilingual Interactive DRC/ERC/Sign-Off Rule Guide Coverage (EN & TR + Zero Commercial Trademarks!)
  {
    const ruleSamples: Array<[string, string]> = [
      ['LATCHUP.PTAP', 'latchup_ptap'],
      ['LATCHUP.NTAP', 'latchup_ntap'],
      ['DENSITY.MIN.METAL2', 'density_cmp'],
      ['DENSITY.MAX.METAL1', 'density_cmp'],
      ['ANTENNA.METAL2', 'antenna_par'],
      ['ERC.FLOATING_ISLAND', 'erc_floating_island'],
      ['ERC.PTAP_NOT_TIED', 'erc_untied_tap'],
      ['ERC.NTAP_NOT_TIED', 'erc_untied_tap'],
      ['SPLIT-NET', 'split_net'],
      ['SHORT.VDD_GND', 'short_circuit'],
      ['WIDTH.metal1', 'mask_width'],
      ['SPACE.metal2', 'mask_spacing'],
      ['OVERHANG.POLY_DIFF', 'mask_overhang'],
      ['WELL.ENCLOSURE', 'mask_well'],
      ['CONTACT.ON_GATE', 'mask_contact_via'],
      ['DNW.NO_NWELL_RING', 'mask_special'],
    ];
    for (const [rc, expectedId] of ruleSamples) {
      const g = resolveVerificationGuide(rc);
      const en = getGuideText(g, 'en');
      const tr = getGuideText(g, 'tr');
      check(
        `S8.6:Guide_${rc}`,
        g.id === expectedId &&
          en.what.length > 20 &&
          en.why.length > 20 &&
          en.fix.length > 15 &&
          tr.what.length > 20 &&
          tr.why.length > 20 &&
          tr.fix.length > 15,
        `got=${g.id}`
      );
    }
    const allText = Object.values(VERIFICATION_GUIDES)
      .map((g) => `${g.titleEn} ${g.titleTr} ${g.whatEn} ${g.whatTr} ${g.whyEn} ${g.whyTr} ${g.fixEn} ${g.fixTr}`)
      .join(' ');
    const trademarkLeak = /cadence|virtuoso|calibre|mentor|synopsys|hspice|ltspice|tsmc|samsung|intel|nvidia|ansys|comsol|matlab/i.test(allText);
    check(
      'S8.6:GlossaryPopulatedAndZeroTrademarks',
      GLOSSARY_GUIDE_LIST.length >= 12 && !trademarkLeak,
      `glossary=${GLOSSARY_GUIDE_LIST.length} leak=${trademarkLeak}`
    );
  }
}

// ============================================================================
// SUITE 9: ZERO-DEAD-KNOB SPICE PARAMETER SENSITIVITY AUDIT (NGSPICE + FAST-TS)
// ============================================================================

async function runSuite9_ZeroDeadKnobSpiceSensitivity(): Promise<void> {
  console.log('\n[Suite 9] Zero-Dead-Knob SPICE Parameter Sensitivity Audit (Step Δt, V_step, T_stop, T_start, Edge, C_load, Presets)');

  const factory = createNgspiceModule as unknown as NgspiceFactory;
  const invCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter') || EXAMPLE_CELLS[0];
  const invExt = extractLayout(invCell.boxes, invCell.labels, sky130, 'en');
  const millerCell = EXAMPLE_CELLS.find((c) => c.id === 'miller_opamp_2stg')!;
  const millerExt = extractLayout(millerCell.boxes, millerCell.labels, sky130, 'en');

  // 9.1 NGSPICE .TRAN Step Δt MUST strictly change sample count & actualStepPs across fine AND coarse steps!
  const invSteps = [1, 2, 10, 50, 200, 500];
  const ngInvCounts: number[] = [];
  for (const stepPs of invSteps) {
    const r = await runNgspiceTransient(factory, {
      mosfets: invExt.mosfets,
      nets: invExt.nets,
      passives: invExt.passives ?? [],
      tech: sky130,
      config: {
        durationNs: 2.5,
        stepPs,
        basePeriodNs: 2.0,
        riseTimePs: 20,
        loadCapFf: 15,
        supplyVdd: 1.8,
        integrationMethod: 'trapezoidal',
        pinStimuli: { IN: { kind: 'clock' } },
      },
    });
    ngInvCounts.push(r.points.length);
    check(
      `S9.1:NgTranInv_Step${stepPs}ps_ExactActualStep`,
      Math.abs((r.metrics.actualStepPs ?? 0) - stepPs) < 0.1,
      `actual=${r.metrics.actualStepPs}ps pts=${r.points.length}`
    );
  }
  let strictMonoNg = true;
  for (let i = 1; i < ngInvCounts.length; i++) {
    if (!(ngInvCounts[i] < ngInvCounts[i - 1])) strictMonoNg = false;
  }
  check(
    'S9.1:NgTranInv_CountsStrictlyDecreaseWithStepDt',
    strictMonoNg && ngInvCounts[0] >= 2000 && ngInvCounts[ngInvCounts.length - 1] <= 10,
    `counts=${ngInvCounts.join(' > ')}`
  );

  // 9.2 NGSPICE .TRAN on Miller Op-Amp (100ns): 50ps -> 200ps -> 1000ps -> 5000ps MUST strictly decrease!
  const milCounts: number[] = [];
  for (const stepPs of [50, 200, 1000, 5000]) {
    const r = await runNgspiceTransient(factory, {
      mosfets: millerExt.mosfets,
      nets: millerExt.nets,
      passives: millerExt.passives ?? [],
      tech: sky130,
      config: {
        durationNs: 100,
        stepPs,
        basePeriodNs: 20,
        riseTimePs: 50,
        loadCapFf: 100,
        supplyVdd: 1.8,
        integrationMethod: 'trapezoidal',
        pinStimuli: {
          VIP: { kind: 'sine', dcV: 0.9, ampMv: 10, freqMHz: 20 },
          VIN: { kind: 'dc', dcV: 0.9 },
          VBIAS: { kind: 'dc', dcV: 0.65 },
        },
      },
    });
    milCounts.push(r.points.length);
  }
  check(
    'S9.2:NgTranMiller100ns_StepDtStrictlyChangesResolution',
    milCounts[0] > milCounts[1] && milCounts[1] > milCounts[2] && milCounts[2] > milCounts[3] && milCounts[3] <= 25,
    `millerCounts=${milCounts.join(' > ')}`
  );

  // 9.3 Fast-TS .TRAN Step Δt MUST also strictly decrease across fine AND coarse steps (no 80-step clamp)!
  const tsInvCounts = invSteps.map(
    (stepPs) =>
      runSpiceTransient(invExt.mosfets, invExt.nets, sky130, {
        durationNs: 2.5,
        stepPs,
        basePeriodNs: 2.0,
        riseTimePs: 20,
        loadCapFf: 15,
        supplyVdd: 1.8,
        integrationMethod: 'trapezoidal',
        pinStimuli: { IN: { kind: 'clock' } },
      }).points.length
  );
  let strictMonoTs = true;
  for (let i = 1; i < tsInvCounts.length; i++) {
    if (!(tsInvCounts[i] < tsInvCounts[i - 1])) strictMonoTs = false;
  }
  check(
    'S9.3:FastTsTran_CountsStrictlyDecreaseWithStepDt',
    strictMonoTs && tsInvCounts[tsInvCounts.length - 1] <= 10,
    `counts=${tsInvCounts.join(' > ')}`
  );

  // 9.4 NGSPICE & Fast-TS .DC V_step (2, 20, 100, 300, 500 mV) MUST strictly change sweep resolution!
  const dcStepsMv = [2, 20, 100, 300, 500];
  const ngDcCounts: number[] = [];
  const tsDcCounts: number[] = [];
  for (const stepMv of dcStepsMv) {
    const ng = await runNgspiceDcSweep(factory, {
      mosfets: invExt.mosfets,
      nets: invExt.nets,
      passives: invExt.passives ?? [],
      tech: sky130,
      sweepInput: 'IN',
      primaryOutput: 'OUT',
      fixedInputs: {},
      vddVoltage: 1.8,
      steps: 80,
      vStartV: 0,
      vStopV: 1.8,
      vStepV: stepMv * 1e-3,
    });
    ngDcCounts.push(ng.points.length);
    const ts = runSpiceDcSweep(
      invExt.mosfets,
      invExt.nets,
      sky130,
      'IN',
      {},
      1.8,
      80,
      undefined,
      'OUT',
      undefined,
      { vStartV: 0, vStopV: 1.8, vStepV: stepMv * 1e-3 }
    );
    tsDcCounts.push(ts.points.length);
  }
  check(
    'S9.4:NgDcSweep_VStepStrictlyChangesResolution',
    ngDcCounts.every((c, i) => i === 0 || c < ngDcCounts[i - 1]) && ngDcCounts[0] >= 800 && ngDcCounts[4] <= 6,
    `ngDcCounts=${ngDcCounts.join(' > ')}`
  );
  check(
    'S9.4:FastTsDcSweep_VStepStrictlyChangesResolution',
    tsDcCounts.every((c, i) => i === 0 || c < tsDcCounts[i - 1]) && tsDcCounts[0] >= 800 && tsDcCounts[4] <= 6,
    `tsDcCounts=${tsDcCounts.join(' > ')}`
  );

  // 9.5 T_start, T_stop, C_load, Edge tr/tf, and Unit Step vs Fall Step presets ALL genuinely affect output!
  const rBase = await runNgspiceTransient(factory, {
    mosfets: invExt.mosfets,
    nets: invExt.nets,
    passives: invExt.passives ?? [],
    tech: sky130,
    config: {
      durationNs: 1.5,
      tStartNs: 0,
      stepPs: 5,
      basePeriodNs: 2.0,
      riseTimePs: 10,
      loadCapFf: 10,
      supplyVdd: 1.8,
      pinStimuli: { IN: { kind: 'unit_step', stepDelayNs: 0.2 } },
    },
  });
  const rHeavyLoad = await runNgspiceTransient(factory, {
    mosfets: invExt.mosfets,
    nets: invExt.nets,
    passives: invExt.passives ?? [],
    tech: sky130,
    config: {
      durationNs: 3.5,
      tStartNs: 0.4,
      stepPs: 5,
      basePeriodNs: 2.0,
      riseTimePs: 10,
      loadCapFf: 150,
      supplyVdd: 1.8,
      pinStimuli: { IN: { kind: 'fall_step', stepDelayNs: 0.6 } },
    },
  });
  check(
    'S9.5:TStartAndFallStepAndLoadActuallyChangeSimulation',
    rBase.points[0].timeNs < 0.05 &&
      rHeavyLoad.points[0].timeNs >= 0.39 &&
      rBase.points[0].nodeVoltages.OUT > 1.5 &&
      rHeavyLoad.points[0].nodeVoltages.OUT < 0.3 &&
      (rHeavyLoad.metrics.trPs ?? 0) > (rBase.metrics.tfPs ?? 0),
    `t0=${rBase.points[0].timeNs}/${rHeavyLoad.points[0].timeNs} out0=${rBase.points[0].nodeVoltages.OUT}/${rHeavyLoad.points[0].nodeVoltages.OUT} tr=${rHeavyLoad.metrics.trPs} tf=${rBase.metrics.tfPs}`
  );

  // 9.6 IDC Current Source in .TRAN (never dropped!) & .AC ptsPerDec sensitivity
  const mirrorCell = EXAMPLE_CELLS.find((c) => c.id === 'current_mirror_1to2')!;
  const mirrorExt = extractLayout(mirrorCell.boxes, mirrorCell.labels, sky130);
  const mLow = await runNgspiceTransient(factory, {
    mosfets: mirrorExt.mosfets,
    nets: mirrorExt.nets,
    passives: mirrorExt.passives ?? [],
    tech: sky130,
    config: {
      durationNs: 2.0,
      stepPs: 50,
      basePeriodNs: 2.0,
      riseTimePs: 20,
      loadCapFf: 10,
      supplyVdd: 1.8,
      pinStimuli: { IREF: { kind: 'idc', currentUa: 40, idcDirection: 'from_vdd' } },
      mnaOpts: { externalVddLoads: [{ node: 'IOUT', resOhm: 5000 }] },
    },
  });
  const mHigh = await runNgspiceTransient(factory, {
    mosfets: mirrorExt.mosfets,
    nets: mirrorExt.nets,
    passives: mirrorExt.passives ?? [],
    tech: sky130,
    config: {
      durationNs: 2.0,
      stepPs: 50,
      basePeriodNs: 2.0,
      riseTimePs: 20,
      loadCapFf: 10,
      supplyVdd: 1.8,
      pinStimuli: { IREF: { kind: 'idc', currentUa: 120, idcDirection: 'from_vdd' } },
      mnaOpts: { externalVddLoads: [{ node: 'IOUT', resOhm: 5000 }] },
    },
  });
  const vIrefLow = mLow.points[mLow.points.length - 1]?.nodeVoltages.IREF ?? 0;
  const vIrefHigh = mHigh.points[mHigh.points.length - 1]?.nodeVoltages.IREF ?? 0;
  check(
    'S9.6:NgTranIdcCurrentSourceSensitivity',
    vIrefLow > 0.3 && vIrefHigh > vIrefLow + 0.05 && mHigh.metrics.peakCurrentUa > mLow.metrics.peakCurrentUa * 1.5,
    `V(IREF)@40uA=${vIrefLow.toFixed(3)}V vs @120uA=${vIrefHigh.toFixed(3)}V | Ipeak=${mLow.metrics.peakCurrentUa} vs ${mHigh.metrics.peakCurrentUa}uA`
  );

  const acCoarse = await runNgspiceAcBode(factory, {
    mosfets: invExt.mosfets,
    nets: invExt.nets,
    passives: invExt.passives ?? [],
    tech: sky130,
    acInput: 'IN',
    acOutput: 'OUT',
    fixedInputs: { IN: 0.9 },
    vddVoltage: 1.8,
    loadCapFf: 15,
    fStartHz: 1e3,
    fStopHz: 1e9,
    ptsPerDec: 4,
  });
  const acFine = await runNgspiceAcBode(factory, {
    mosfets: invExt.mosfets,
    nets: invExt.nets,
    passives: invExt.passives ?? [],
    tech: sky130,
    acInput: 'IN',
    acOutput: 'OUT',
    fixedInputs: { IN: 0.9 },
    vddVoltage: 1.8,
    loadCapFf: 15,
    fStartHz: 1e3,
    fStopHz: 1e9,
    ptsPerDec: 24,
  });
  check(
    'S9.6:NgAcPtsPerDecStrictlyChangesResolution',
    acFine.points.length > acCoarse.points.length * 4,
    `ac4=${acCoarse.points.length} pts vs ac24=${acFine.points.length} pts`
  );
}

// ============================================================================
// MAIN RUNNER
// ============================================================================

// ============================================================================
// SUITE 10: 60 FPS RENDER CACHE, O(N) SEAM PARITY, 3-TIER LOD & DUMMY ISOLATION
// ============================================================================

function runSuite10_LodRenderCacheAndDummyFillOptimization(): void {
  console.log('\n[Suite 10] 60 FPS Render Cache, O(N) Seam Parity, 3-Tier LOD & Dummy Fill Isolation');

  // 10.1 Exact bit-parity between O(N) computeSeamFreeEdgesFast and brute-force O(N^2) seam cutting
  const testNormBoxes: NormalizedRenderBox[] = [
    { id: 'b1', layer: 'metal1', x1: 0, y1: 0, x2: 10, y2: 4, w: 10, h: 4, isDummy: false },
    { id: 'b2', layer: 'metal1', x1: 10, y1: 0, x2: 18, y2: 4, w: 8, h: 4, isDummy: false },
    { id: 'b3', layer: 'metal1', x1: 4, y1: 4, x2: 14, y2: 10, w: 10, h: 6, isDummy: false },
    { id: 'b4', layer: 'metal1', x1: 4, y1: 10, x2: 8, y2: 16, w: 4, h: 6, isDummy: false },
    { id: 'b5', layer: 'metal1', x1: 10, y1: 10, x2: 14, y2: 16, w: 4, h: 6, isDummy: false },
    { id: 'b6', layer: 'metal1', x1: 24, y1: 0, x2: 30, y2: 6, w: 6, h: 6, isDummy: false },
  ];
  const fastEdges = computeSeamFreeEdgesFast(testNormBoxes);
  const bruteEdges: string[] = [];
  for (let i = 0; i < testNormBoxes.length; i++) {
    const nb = testNormBoxes[i];
    const topCuts: Array<[number, number]> = [];
    const botCuts: Array<[number, number]> = [];
    const leftCuts: Array<[number, number]> = [];
    const rightCuts: Array<[number, number]> = [];
    for (let j = 0; j < testNormBoxes.length; j++) {
      if (i === j) continue;
      const ob = testNormBoxes[j];
      if (ob.y1 === nb.y2) topCuts.push([Math.max(nb.x1, ob.x1), Math.min(nb.x2, ob.x2)]);
      if (ob.y2 === nb.y1) botCuts.push([Math.max(nb.x1, ob.x1), Math.min(nb.x2, ob.x2)]);
      if (ob.x2 === nb.x1) leftCuts.push([Math.max(nb.y1, ob.y1), Math.min(nb.y2, ob.y2)]);
      if (ob.x1 === nb.x2) rightCuts.push([Math.max(nb.y1, ob.y1), Math.min(nb.y2, ob.y2)]);
    }
    for (const [a, b] of subtractIntervals1D(nb.x1, nb.x2, topCuts)) bruteEdges.push(`H:${a},${nb.y2},${b},${nb.y2}`);
    for (const [a, b] of subtractIntervals1D(nb.x1, nb.x2, botCuts)) bruteEdges.push(`H:${a},${nb.y1},${b},${nb.y1}`);
    for (const [a, b] of subtractIntervals1D(nb.y1, nb.y2, leftCuts)) bruteEdges.push(`V:${nb.x1},${a},${nb.x1},${b}`);
    for (const [a, b] of subtractIntervals1D(nb.y1, nb.y2, rightCuts)) bruteEdges.push(`V:${nb.x2},${a},${nb.x2},${b}`);
  }
  const fastKeys = fastEdges
    .map((e) => `${e.horiz ? 'H' : 'V'}:${e.x1},${e.y1},${e.x2},${e.y2}`)
    .sort();
  bruteEdges.sort();
  check(
    'S10.1:FastSeamFreeEdgesBitExactParity',
    fastKeys.length === bruteEdges.length && fastKeys.every((k, idx) => k === bruteEdges[idx]),
    `fast=${fastKeys.length} brute=${bruteEdges.length}`
  );

  // 10.2 3-Tier LOD selection & zero-allocation viewport frustum culling
  check(
    'S10.2:LodTierSelectionTransitions',
    computeCanvasLodTier(12, 1800, 1200) === 0 &&
      computeCanvasLodTier(4.5, 420, 369) === 1 &&
      computeCanvasLodTier(1.5, 420, 369) === 2 &&
      computeCanvasLodTier(2.8, 2200, 1500) === 2 &&
      computeCanvasLodTier(6.5, 40, 0) === 0,
    `tiers=[${computeCanvasLodTier(12, 1800, 1200)},${computeCanvasLodTier(4.5, 420, 369)},${computeCanvasLodTier(1.5, 420, 369)},${computeCanvasLodTier(2.8, 2200, 1500)},${computeCanvasLodTier(6.5, 40, 0)}]`
  );
  const vp = computeViewportWorldBounds(400, 300, 10, 1000, 600, 20);
  check(
    'S10.2:ViewportFrustumCulling',
    isRectInViewport(0, 0, 10, 10, vp) === true &&
      isRectInViewport(500, 500, 520, 520, vp) === false &&
      isRectInViewport(-200, -200, -180, -180, vp) === false,
    `vp=[${vp.minX.toFixed(1)}..${vp.maxX.toFixed(1)}, ${vp.minY.toFixed(1)}..${vp.maxY.toFixed(1)}]`
  );

  // 10.3 Heavy 2,000-shape Render Cache & Hierarchy Cache Speed Benchmark
  const invCell = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter') || EXAMPLE_CELLS[0];
  const stressBoxes: LayoutBox[] = [...invCell.boxes];
  for (let i = 0; i < 450; i++) {
    const gx = (i % 30) * 14;
    const gy = Math.floor(i / 30) * 14;
    stressBoxes.push({
      id: `reg-m1-${i}`,
      layer: 'metal1',
      x1: gx,
      y1: gy,
      x2: gx + 10,
      y2: gy + 4,
    });
  }
  for (let i = 0; i < 1500; i++) {
    const gx = (i % 50) * 10;
    const gy = Math.floor(i / 50) * 10;
    stressBoxes.push({
      id: `dummy-fill-metal2-t-${i}`,
      layer: 'metal2',
      x1: gx,
      y1: gy,
      x2: gx + 6,
      y2: gy + 6,
      groupId: 'dummy-fill-metal2-bench',
      groupName: 'DUMMY_METAL2',
    });
  }
  const { cellDef: invDef } = subcircuitToCellDefinition(invCell, {});
  const cellLib = { [invDef.id]: invDef };
  const stressInsts = Array.from({ length: 25 }, (_, i) => ({
    id: `inst-inv-${i}`,
    cellId: invDef.id,
    name: `I_INV_${i}`,
    x: (i % 5) * 40,
    y: Math.floor(i / 5) * 50,
  }));

  const t0 = performance.now();
  const rCache = buildLayerRenderCache(stressBoxes, sky130);
  const iCache = buildInstanceRenderCache(stressInsts, cellLib, sky130, true);
  const gCache = buildGroupBoundsCache(stressBoxes, stressInsts, cellLib);
  const cacheMs = performance.now() - t0;

  check(
    'S10.3:RenderCacheSplits2000ShapesFast',
    rCache.totalBoxCount === stressBoxes.length &&
      rCache.dummyBoxCount === 1500 &&
      (rCache.byLayer.get('metal2')?.dummyBoxes.length ?? 0) === 1500 &&
      iCache.macros.length === 25 &&
      iCache.totalInstanceBoxes === 25 * invDef.boxes.length &&
      gCache.some((g) => g.groupId === 'dummy-fill-metal2-bench' && g.isDummyGroup) &&
      cacheMs < 120,
    `total=${rCache.totalBoxCount} dummy=${rCache.dummyBoxCount} instBoxes=${iCache.totalInstanceBoxes} time=${cacheMs.toFixed(2)}ms`
  );

  // 10.4 Clean Dummy-Fill Electrical Net Isolation (Dense-Grid <=160 AND Fast-Spatial >160!)
  // 10.4A: Dense-Grid path (Inverter + M1 Dummy Fill)
  const baseInvExt = extractLayout(invCell.boxes, invCell.labels, sky130, 'en');
  const invPlusWide = [
    ...invCell.boxes,
    { id: 'far-m1-anchor', layer: 'metal1' as const, x1: 70, y1: 0, x2: 76, y2: 6 },
  ];
  const baseDenseExt = extractLayout(invPlusWide, invCell.labels, sky130, 'en');
  const denseFill = generateDummyMetalFill(invPlusWide, sky130, 'metal1');
  const denseBoxesWithFill = [...invPlusWide, ...denseFill];
  check(
    'S10.4A:DenseGridDummyFillGenerated',
    denseFill.length >= 6 && denseBoxesWithFill.length <= 160 && denseFill.every(isDummyFillBox),
    `fill=${denseFill.length} total=${denseBoxesWithFill.length}`
  );
  const extDenseWithFill = extractLayout(denseBoxesWithFill, invCell.labels, sky130, 'en');
  const soDenseWithFill = runSignoffSuite(denseBoxesWithFill, extDenseWithFill, sky130, 'en');
  const m1DensePct = soDenseWithFill.densitySummaries.find((d) => d.layer === 'metal1')?.globalDensityPct ?? 0;
  check(
    'S10.4A:DenseGridIsolatesFloatingDummyNetsAndPassesDrcCmp',
    extDenseWithFill.nets.length === baseDenseExt.nets.length &&
      extDenseWithFill.mosfets.length === baseInvExt.mosfets.length &&
      extDenseWithFill.drcViolations.length === 0 &&
      m1DensePct >= 20,
    `nets=${extDenseWithFill.nets.length} (base=${baseDenseExt.nets.length}) drc=${extDenseWithFill.drcViolations.length} m1=${m1DensePct.toFixed(1)}%`
  );

  // 10.4B: Fast-Spatial path (Inverter + Current Mirror 1:4 + ~300-450 M2 Dummy Fill tiles)
  const mirCell = generatePCell(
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
    } as AnyPCellParams,
    sky130
  ).cell;
  const shiftedMirBoxes = mirCell.boxes.map((b, idx) => ({
    ...b,
    id: `mir-b-${idx}`,
    x1: b.x1 + 120,
    x2: b.x2 + 120,
    y1: b.y1 + 60,
    y2: b.y2 + 60,
  }));
  const shiftedMirLabels = mirCell.labels.map((l, idx) => ({
    ...l,
    id: `mir-l-${idx}`,
    x: l.x + 120,
    y: l.y + 60,
  }));
  const bigBaseBoxes = [...invCell.boxes, ...shiftedMirBoxes];
  const bigBaseLabels = [...invCell.labels, ...shiftedMirLabels];
  const bigBaseExt = extractLayout(bigBaseBoxes, bigBaseLabels, sky130, 'en');

  const tFill0 = performance.now();
  const m2Fill = generateDummyMetalFill(bigBaseBoxes, sky130, 'metal2');
  const bigBoxesWithM2Fill = [...bigBaseBoxes, ...m2Fill];
  const bigExtWithFill = extractLayout(bigBoxesWithM2Fill, bigBaseLabels, sky130, 'en');
  const bigSoWithFill = runSignoffSuite(bigBoxesWithM2Fill, bigExtWithFill, sky130, 'en');
  const fillPipelineMs = performance.now() - tFill0;

  const m2Pct = bigSoWithFill.densitySummaries.find((d) => d.layer === 'metal2')?.globalDensityPct ?? 0;
  check(
    'S10.4B:FastSpatialDummyM2CleanNetsDrcZeroCmpPassAndFast',
    m2Fill.length >= 150 &&
      bigBoxesWithM2Fill.length > 200 &&
      bigExtWithFill.nets.length === bigBaseExt.nets.length &&
      bigExtWithFill.mosfets.length === bigBaseExt.mosfets.length &&
      bigExtWithFill.drcViolations.filter((v) => v.severity === 'error').length === 0 &&
      m2Pct >= 20 &&
      fillPipelineMs < 200,
    `m2Tiles=${m2Fill.length} nets=${bigExtWithFill.nets.length} (base=${bigBaseExt.nets.length}) drcErr=${bigExtWithFill.drcViolations.filter((v) => v.severity === 'error').length} m2=${m2Pct.toFixed(1)}% time=${fillPipelineMs.toFixed(1)}ms`
  );

  // 10.5 Safety Audit: A dummy-fill tile that accidentally bridges IN & OUT MUST still be caught as a short!
  const inLbl = invCell.labels.find((l) => l.text === 'IN')!;
  const outLbl = invCell.labels.find((l) => l.text === 'OUT')!;
  const shortingDummy: LayoutBox = {
    id: 'dummy-fill-metal1-short-test',
    layer: 'metal1',
    x1: Math.min(inLbl.x, outLbl.x) - 2,
    y1: Math.min(inLbl.y, outLbl.y) - 2,
    x2: Math.max(inLbl.x, outLbl.x) + 2,
    y2: Math.max(inLbl.y, outLbl.y) + 2,
    groupId: 'dummy-fill-metal1-short',
    groupName: 'DUMMY_METAL1',
  };
  const denseShortExt = extractLayout([...invCell.boxes, shortingDummy], invCell.labels, sky130, 'en');
  const spatialShortExt = extractLayout(
    [...bigBoxesWithM2Fill, shortingDummy],
    bigBaseLabels,
    sky130,
    'en'
  );
  check(
    'S10.5:ShortingDummyTileNeverSilentlyIgnored',
    (denseShortExt.shortedLabels?.length ?? 0) > 0 &&
      (spatialShortExt.shortedLabels?.length ?? 0) > 0,
    `denseShorts=${denseShortExt.shortedLabels?.length ?? 0} spatialShorts=${spatialShortExt.shortedLabels?.length ?? 0}`
  );

  // 10.6 Schematic Composer 3-Tier LOD, Viewport Frustum Culling & 3-Path Wire Batching (1,088-MOS CPU!)
  check(
    'S10.6:SchematicLodTierThresholdsAndExportOverride',
    computeSchematicLodTier(0.1, 20, 40) === 0 &&
      computeSchematicLodTier(0.12, 294, 2720) === 2 &&
      computeSchematicLodTier(0.45, 294, 2720) === 1 &&
      computeSchematicLodTier(0.85, 294, 2720) === 0 &&
      computeSchematicLodTier(0.12, 294, 2720, true) === 0
  );
  const bigWires = Array.from({ length: 2720 }, (_, i) => ({
    id: `w-${i}`,
    points: [
      { x: (i % 40) * 120, y: Math.floor(i / 40) * 80 },
      { x: (i % 40) * 120 + 60, y: Math.floor(i / 40) * 80 },
    ],
  }));
  const wireNetMap = new Map<string, string>();
  bigWires.forEach((w, i) => wireNetMap.set(w.id, i % 10 === 0 ? 'VDD' : i % 10 === 1 ? 'GND' : `N${i}`));
  const tSch0 = performance.now();
  const schVp = computeSchematicWorldViewport({ x: 40, y: 25 }, 0.85, 1100, 760);
  const culledWires = bigWires.filter((w) => schematicRectsOverlap(computeSchematicWireBounds(w), schVp));
  const batchedAll = buildBatchedSchematicWires(
    bigWires,
    wireNetMap,
    new Set(['w-5']),
    'N12',
    true
  );
  const schLodMs = performance.now() - tSch0;
  check(
    'S10.6:SchematicFrustumCullingAnd3PathWireBatchingFast',
    culledWires.length < 400 &&
      batchedAll.batchedCount === 2718 &&
      batchedAll.interactiveWires.length === 2 &&
      batchedAll.signalD.length > 0 &&
      batchedAll.vddD.length > 0 &&
      batchedAll.gndD.length > 0 &&
      schLodMs < 40,
    `culled=${culledWires.length}/2720 batched=${batchedAll.batchedCount} interactive=${batchedAll.interactiveWires.length} time=${schLodMs.toFixed(2)}ms`
  );
}

// ============================================================================
// SUITE 11: ANALOG SENSE LIVE X-RAY & REAL BSIM4 INTER-NET C_c PEX INJECTION
// ============================================================================
async function runSuite11_AnalogSenseAndCouplingPex(): Promise<void> {
  console.log('\n--- Suite 11: Analog Sense Live X-Ray & Inter-Net C_c BSIM4 PEX ---');
  const tech = TECH_PRESETS[0];

  // S11.1: 5T Diff Pair OTA detects both Differential Pair & Current Mirror + coupling C_c
  const otaEx = EXAMPLE_CELLS.find((e) => e.id === 'ota_5t_diff')!;
  const otaExt = extractLayout(otaEx.boxes, otaEx.labels, tech, 'en');
  const otaSense = analyzeAnalogSense(otaEx.boxes, otaExt.mosfets, otaExt.nets, tech);
  const otaHasDiff = otaSense.matchedPairs.some((p) => p.kind === 'diff_pair');
  const otaHasMirror = otaSense.matchedPairs.some((p) => p.kind === 'current_mirror');
  check(
    'S11.1:AnalogSense5TOtaDetectsDiffPairMirrorAndCoupling',
    otaHasDiff &&
      otaHasMirror &&
      otaSense.couplingCaps.length > 0 &&
      otaSense.totalCouplingCapFf > 0.1 &&
      otaSense.artistryScore >= 0 &&
      otaSense.artistryScore <= 100 &&
      otaSense.mentorTipEn.length > 10 &&
      otaSense.mentorTipTr.length > 10,
    `pairs=${otaSense.matchedPairs.length} diff=${otaHasDiff} mirror=${otaHasMirror} ccPairs=${otaSense.couplingCaps.length} sumCc=${otaSense.totalCouplingCapFf}fF score=${otaSense.artistryScore}`
  );

  // S11.2: 2-Stage Miller Op-Amp detects analog pairs + real vertical/lateral coupling arcs
  const millerEx = EXAMPLE_CELLS.find((e) => e.id === 'miller_opamp_2stg')!;
  const millerExt = extractLayout(millerEx.boxes, millerEx.labels, tech, 'en');
  const millerSense = analyzeAnalogSense(millerEx.boxes, millerExt.mosfets, millerExt.nets, tech);
  check(
    'S11.2:AnalogSenseMillerOpAmpDetectsPairsAndCouplingArcs',
    millerSense.matchedPairs.length >= 2 &&
      millerSense.couplingArcs.length > 0 &&
      millerSense.couplingCaps.length > 0,
    `pairs=${millerSense.matchedPairs.length} arcs=${millerSense.couplingArcs.length} sumCc=${millerSense.totalCouplingCapFf}fF score=${millerSense.artistryScore}`
  );

  // S11.3: 1:2 Current Mirror detects ~1:2 width ratio accurately
  const cmEx = EXAMPLE_CELLS.find((e) => e.id === 'current_mirror_1to2')!;
  const cmExt = extractLayout(cmEx.boxes, cmEx.labels, tech, 'en');
  const cmSense = analyzeAnalogSense(cmEx.boxes, cmExt.mosfets, cmExt.nets, tech);
  const cmPair = cmSense.matchedPairs.find((p) => p.kind === 'current_mirror');
  check(
    'S11.3:AnalogSenseCurrentMirrorDetectsWidthRatio',
    Boolean(cmPair) && cmPair!.widthRatio >= 1.8 && cmPair!.widthRatio <= 2.2,
    `mirror=${cmPair?.label ?? 'none'} ratio=1:${cmPair?.widthRatio ?? 0}`
  );

  // S11.4: ABBA Common-Centroid Diff Pair PCell achieves CC Lock (<=0.2um) & Dummy Poly Protection!
  const abbaWithDummy = generatePCell(
    {
      kind: 'diff_pair',
      mosType: 'nmos',
      wPerFingerLambda: 8,
      lLambda: 2,
      pattern: 'abba',
      dummyGates: true,
      guardRing: false,
    },
    tech
  );
  const abbaExt = extractLayout(abbaWithDummy.cell.boxes, abbaWithDummy.cell.labels, tech, 'en');
  const abbaSense = analyzeAnalogSense(abbaWithDummy.cell.boxes, abbaExt.mosfets, abbaExt.nets, tech);
  const abbaDiff = abbaSense.matchedPairs.find((p) => p.kind === 'diff_pair');

  const abbaNoDummy = generatePCell(
    {
      kind: 'diff_pair',
      mosType: 'nmos',
      wPerFingerLambda: 8,
      lLambda: 2,
      pattern: 'abba',
      dummyGates: false,
      guardRing: false,
    },
    tech
  );
  const abbaNoDummyExt = extractLayout(
    abbaNoDummy.cell.boxes,
    abbaNoDummy.cell.labels,
    tech,
    'en'
  );
  const abbaNoDummySense = analyzeAnalogSense(
    abbaNoDummy.cell.boxes,
    abbaNoDummyExt.mosfets,
    abbaNoDummyExt.nets,
    tech
  );
  check(
    'S11.4:AbbaCommonCentroidLockAndDummyLodAudit',
    Boolean(abbaDiff) &&
      abbaDiff!.status === 'common_centroid' &&
      abbaDiff!.centroidDistUm <= 0.2 &&
      abbaSense.dummyScore === 100 &&
      abbaSense.exposedEdgeCount === 0 &&
      abbaNoDummySense.exposedEdgeCount > 0 &&
      abbaNoDummySense.dummyScore < 100,
    `abbaStatus=${abbaDiff?.status ?? 'none'} dist=${abbaDiff?.centroidDistUm ?? -1}um dummyWith=${abbaSense.dummyScore} dummyWithout=${abbaNoDummySense.dummyScore} exposedWithout=${abbaNoDummySense.exposedEdgeCount}`
  );

  // S11.5: Real ngspice-46 BSIM4.8 .AC Bode with Analog Sense C_c coupling caps injected cleanly
  const acRes = await runNgspiceAcBode(createNgspiceModule, {
    mosfets: otaExt.mosfets,
    nets: otaExt.nets,
    passives: otaExt.passives,
    tech,
    acInput: 'VIP',
    invInputNet: 'VIN',
    isDifferential: true,
    acOutput: 'VOUT',
    fixedInputs: { VIP: 0.9, VIN: 0.9, VBIAS: 0.65 },
    vddVoltage: 1.8,
    loadCapFf: 20,
    fStartHz: 1e3,
    fStopHz: 1e9,
    ptsPerDec: 6,
    mnaOpts: {
      couplingCaps: otaSense.couplingCaps,
    },
  });
  const hasCcInDeck = acRes.netlist.includes('C_CC_1 ');
  check(
    'S11.5:NgspiceBsim4InjectsRealCouplingCapsIntoPostLayoutPex',
    hasCcInDeck &&
      acRes.points.length >= 20 &&
      Number.isFinite(acRes.metrics.dcGainDb) &&
      acRes.metrics.dcGainDb > 15,
    `hasC_CC=${hasCcInDeck} pts=${acRes.points.length} dcGain=${acRes.metrics.dcGainDb.toFixed(1)}dB`
  );
}

// ============================================================================
// SUITE 12: SILICON ARENA 7-LEVEL BSIM4 REFEREE & ANTI-CHEAT JUDGE VERIFIER
// ============================================================================
async function runSuite12_SiliconArenaRefereeAndAntiCheat(): Promise<void> {
  console.log('\n--- Suite 12: Silicon Arena 7-Level BSIM4 Referee & Anti-Cheat Judge ---');
  const tech = TECH_PRESETS[0];
  const nodeRunner: ArenaBsim4Runner = {
    runDcSweep: (p) => runNgspiceDcSweep(createNgspiceModule, p),
    runTransient: (p) => runNgspiceTransient(createNgspiceModule, p),
    runOp: (p) => runNgspiceDcOp(createNgspiceModule, p),
    runAcBode: (p) => runNgspiceAcBode(createNgspiceModule, p),
  };

  // S12.1: Every one of the 7 Arena starter layouts is 0 DRC, 0 Hard Tap ERC, LVS Clean — AND fails >= 1 puzzle gate on Turn 1!
  let allStartersClean = true;
  let allStartersRequireWork = true;
  const starterNotes: string[] = [];
  for (const ch of ARENA_CHALLENGES) {
    const st = ch.buildStarter();
    const loc = evaluateChallengeLocal({
      challenge: ch,
      boxes: st.boxes,
      labels: st.labels,
      tech,
      lang: 'en',
    });
    if (loc.drcCount !== 0 || loc.hardSignoffCount !== 0 || loc.lvsStatus !== 'pass') {
      allStartersClean = false;
      starterNotes.push(
        `Lv${ch.level}(drc=${loc.drcCount},tap=${loc.hardSignoffCount},lvs=${loc.lvsStatus})`
      );
    }
    // Verify no starter can pass immediately on Turn 1 without edits (Lv1 fails BSIM4 VM, Lv2-7 fail local spec gates!)
    if (ch.level >= 2 && loc.allLocalGatesPass) {
      allStartersRequireWork = false;
      starterNotes.push(`Lv${ch.level}(STARTER_TOO_EASY)`);
    }
  }
  check(
    'S12.1:All7ArenaStartersAreCleanAndCannotInstantPass',
    allStartersClean && allStartersRequireWork && ARENA_CHALLENGES.length === 7,
    starterNotes.length > 0 ? starterNotes.join(' ') : '7/7 starters clean & require real player edits'
  );

  // S12.2: Lv1 Starter fails skewed VM while Balanced CMOS Inverter passes real BSIM4 .DC & wins Medal!
  const lv1 = getArenaChallenge('lv1_first_silicon')!;
  const lv1Starter = lv1.buildStarter();
  const lv1FailRes = await evaluateChallengeWithBsim4({
    challenge: lv1,
    boxes: lv1Starter.boxes,
    labels: lv1Starter.labels,
    tech,
    runner: nodeRunner,
  });
  const invSolved = EXAMPLE_CELLS.find((e) => e.id === 'cmos_inverter')!;
  const lv1PassRes = await evaluateChallengeWithBsim4({
    challenge: lv1,
    boxes: invSolved.boxes,
    labels: invSolved.labels,
    tech,
    runner: nodeRunner,
    elapsedSec: 42.6,
  });
  check(
    'S12.2:ArenaLv1Bsim4DcRejectsSkewedStarterAndAwardsBalancedInverter',
    !lv1FailRes.passed &&
      lv1PassRes.passed &&
      lv1PassRes.medal !== 'none' &&
      lv1PassRes.score >= 700 &&
      lv1PassRes.elapsedSec === 42.6,
    `starterVM=${lv1FailRes.metrics.vmV}V(pass=${lv1FailRes.passed}) solvedVM=${lv1PassRes.metrics.vmV}V(medal=${lv1PassRes.medal},score=${lv1PassRes.score},t=${lv1PassRes.elapsedSec}s)`
  );

  // S12.3: Lv2 Compact NAND2 passes real BSIM4 .TRAN delay gate & earns Gold/Grandmaster!
  const lv2 = getArenaChallenge('lv2_compact_nand')!;
  const nandSolved = EXAMPLE_CELLS.find((e) => e.id === 'cmos_nand2')!;
  const lv2PassRes = await evaluateChallengeWithBsim4({
    challenge: lv2,
    boxes: nandSolved.boxes,
    labels: nandSolved.labels,
    tech,
    runner: nodeRunner,
  });
  check(
    'S12.3:ArenaLv2Bsim4TranVerifiesCompactNand2',
    lv2PassRes.passed &&
      lv2PassRes.metrics.tpdPs !== null &&
      (lv2PassRes.metrics.tpdPs ?? 999) <= 120 &&
      lv2PassRes.score >= 700,
    `tpd=${lv2PassRes.metrics.tpdPs}ps medal=${lv2PassRes.medal} score=${lv2PassRes.score}`
  );

  // S12.4: Lv5 Crosstalk Shielding Starter fails C_c gate; rerouting CLK to quiet margin passes BSIM4 .AC!
  const lv5 = getArenaChallenge('lv5_silent_routing')!;
  const lv5Starter = lv5.buildStarter();
  const lv5FailLocal = evaluateChallengeLocal({
    challenge: lv5,
    boxes: lv5Starter.boxes,
    labels: lv5Starter.labels,
    tech,
  });
  const lv5SolvedBoxes = lv5Starter.boxes
    .filter((b) => !b.id.startsWith('a5-clk-'))
    .concat([{ id: 'a5-clk-quiet', layer: 'metal2', x1: 0, y1: -12, x2: 30, y2: -8 }]);
  const lv5SolvedLabels = lv5Starter.labels.map((l) =>
    l.text === 'CLK' ? { ...l, x: 15, y: -10 } : l
  );
  const lv5PassRes = await evaluateChallengeWithBsim4({
    challenge: lv5,
    boxes: lv5SolvedBoxes,
    labels: lv5SolvedLabels,
    tech,
    runner: nodeRunner,
  });
  check(
    'S12.4:ArenaLv5CrosstalkShieldingFailsAggressorAndPassesReroutedClk',
    !lv5FailLocal.allLocalGatesPass &&
      lv5FailLocal.analogSense.criticalCouplingCapFf > 0.25 &&
      lv5PassRes.passed &&
      lv5PassRes.criticalCcFf <= 0.25,
    `starterCc=${lv5FailLocal.analogSense.criticalCouplingCapFf}fF solvedCc=${lv5PassRes.criticalCcFf}fF gain=${lv5PassRes.metrics.dcGainDb}dB medal=${lv5PassRes.medal}`
  );

  // S12.5: Zero-Server Anti-Cheat Judge catches forged JSON score while approving genuine submission!
  const genuineSub = buildChallengeSubmission({
    challengeId: lv1.id,
    playerName: 'Ada Lovelace',
    affiliation: 'Istanbul Bilgi University',
    techId: tech.id,
    craftMode: 'pure_manual',
    boxes: invSolved.boxes,
    labels: invSolved.labels,
    instances: [],
    cellLibrary: {},
    result: lv1PassRes,
  });
  const genuineParsed = parseChallengeSubmission(JSON.stringify(genuineSub));
  const genuineJudged = await verifyChallengeSubmissionWithBsim4(
    genuineParsed,
    'ada-lv1.vlsichallenge.json',
    nodeRunner
  );

  const forgedSub = {
    ...genuineSub,
    playerName: 'Cheater Bot',
    boxes: lv1Starter.boxes,
    labels: lv1Starter.labels,
    claimedResult: {
      passed: true,
      medal: 'grandmaster' as const,
      score: 999,
      dieAreaUm2: 1.0,
      artistryScore: 100,
    },
  };
  const forgedJudged = await verifyChallengeSubmissionWithBsim4(
    parseChallengeSubmission(JSON.stringify(forgedSub)),
    'cheater-lv1.vlsichallenge.json',
    nodeRunner
  );
  check(
    'S12.5:AntiCheatJudgeApprovesGenuineAndFlagsTamperedJson',
    !genuineJudged.tampered &&
      Boolean(genuineJudged.verified?.passed) &&
      forgedJudged.tampered &&
      !forgedJudged.verified?.passed,
    `genuineTampered=${genuineJudged.tampered}(pass=${genuineJudged.verified?.passed}) forgedTampered=${forgedJudged.tampered}(pass=${forgedJudged.verified?.passed})`
  );

  // S12.6: Silicon Elo rating scales cleanly from 800 baseline
  const elo0 = computeSiliconElo({ playerName: '', affiliation: '', records: {} });
  const elo1 = computeSiliconElo({
    playerName: 'Ada',
    affiliation: 'Bilgi',
    records: {
      lv1_first_silicon: {
        bestMedal: 'gold',
        bestScore: 860,
        bestAreaUm2: 5.8,
        bestCraftMode: 'pure_manual',
        completedAtIso: new Date().toISOString(),
      },
      lv7_miller_grandmaster: {
        bestMedal: 'grandmaster',
        bestScore: 940,
        bestAreaUm2: 55,
        bestCraftMode: 'pure_manual',
        completedAtIso: new Date().toISOString(),
      },
    },
  });
  check(
    'S12.6:SiliconEloRatingProgressesDeterministically',
    elo0.elo === 800 && elo0.solvedCount === 0 && elo1.elo > 1150 && elo1.solvedCount === 2,
    `elo0=${elo0.elo} elo2=${elo1.elo}(${elo1.titleEn})`
  );
}

async function main(): Promise<void> {
  console.log('======================================================================');
  console.log(' VLSI Studio — Label, Internet SPICE Bias & Scope Zoom Verification');
  console.log('======================================================================');

  runSuite1_UnplacedSchematicLabels();
  runSuite2_InternetSpiceImport();
  runSuite3_SourceAndBiasExtraction();
  await runSuite4_NgspiceInternetSpiceToAc();
  await runSuite5_CurrentSourceDirections();
  runSuite6_ScopeViewportMath();
  runSuite7_SiliconWalkVoltageContrast();
  runSuite8_PCellDropLatchUpErcSplitNetTorture();
  await runSuite9_ZeroDeadKnobSpiceSensitivity();
  runSuite10_LodRenderCacheAndDummyFillOptimization();
  await runSuite11_AnalogSenseAndCouplingPex();
  await runSuite12_SiliconArenaRefereeAndAntiCheat();

  console.log('\n======================================================================');
  console.log(` TOTAL: ${totalPass} PASSED, ${totalFail} FAILED`);
  console.log('======================================================================');

  if (totalFail > 0) {
    console.error('\nFAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled test error:', err);
  process.exit(1);
});
