/**
 * Multi-PDK Universal Stack & Dynamic Fabrication Recipe Verification Suite
 * Tests Sky130A, GF180MCU, IHP SG13G2, FreePDK45, SCMOS & synthetic 10-Metal
 * + Custom Uploaded KLayout (.lyp) PDK decks!
 */
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  TECH_PRESETS,
  applySelectedPdkModelToTech,
  getAllLayersForTech,
  parseDisplayDrf,
  parseTechFileBundleDetailed,
} from '../src/data/defaultTech';
import {
  compressGdsBufferToGzip,
  decompressGdsBufferIfGzip,
  exportGdsFile,
  GdsProgressEvent,
  importGdsFile,
  importGdsStream,
  inspectGdsFile,
  inspectGdsStream,
  isGzipBuffer,
  parseGdsStream,
} from '../src/engine/gdsExporter';
import {
  inspectUserPdkDeck,
  resolveSpiceModelDeckPlan,
  transpileSpectreToSpice,
} from '../src/engine/userPdkSpiceAdapter';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import {
  getSortedPhysicalLayers,
  resolvePhysicalLayer,
} from '../src/engine/pdkStackResolver';
import { buildDynamicFabSteps } from '../src/components/FabProcessModal';
import { LayoutBox, TechFile } from '../src/types/vlsi';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
}

// 1. Verify EVERY built-in TECH_PRESET resolves ALL its layers cleanly with zero crashes
for (const tech of TECH_PRESETS) {
  check(`Preset ${tech.id}: resolves all defined layers & excludes boundary/auxiliary`, () => {
    const allLayerIds = getAllLayersForTech(tech);
    const syntheticBoxes: LayoutBox[] = allLayerIds.map((lid, i) => ({
      id: `b_${i}`,
      layer: lid,
      x1: 0,
      y1: 0,
      x2: 10,
      y2: 10,
    }));

    const phys = getSortedPhysicalLayers(syntheticBoxes, tech);
    assert.ok(phys.length >= 10, `${tech.id} should have >=10 physical layers, got ${phys.length}`);

    // Non-physical prbndry / auxiliary MUST be excluded
    assert.ok(
      !phys.some((r) => r.id === 'prbndry' || r.def.isAuxiliary),
      `${tech.id} leaked non-physical boundary/auxiliary layer into physical stack`
    );

    // Strictly monotonic stackOrder & valid worldY1 < worldY2
    for (let i = 0; i < phys.length; i++) {
      assert.ok(
        Number.isFinite(phys[i].worldY1) &&
          Number.isFinite(phys[i].worldY2) &&
          phys[i].worldY2 > phys[i].worldY1,
        `${tech.id} invalid elevation for ${phys[i].id}: [${phys[i].worldY1}, ${phys[i].worldY2}]`
      );
      if (i > 0) {
        assert.ok(
          phys[i].stackOrder >= phys[i - 1].stackOrder,
          `${tech.id} non-monotonic stackOrder: ${phys[i - 1].id}(${phys[i - 1].stackOrder}) -> ${phys[i].id}(${phys[i].stackOrder})`
        );
      }
    }

    // mim_cap, hv_ox, dnwell, res_high, passiv must resolve to exact semantic stageGroups
    const byId = new Map(phys.map((r) => [r.id, r]));
    if (byId.has('dnwell')) assert.equal(byId.get('dnwell')!.stageGroup, 'deep_well');
    if (byId.has('hv_ox')) assert.equal(byId.get('hv_ox')!.stageGroup, 'hv_oxide');
    if (byId.has('res_high')) assert.equal(byId.get('res_high')!.stageGroup, 'res_salblock');
    if (byId.has('mim_cap')) {
      assert.equal(byId.get('mim_cap')!.stageGroup, 'mim_cap');
      assert.equal(byId.get('mim_cap')!.semMaterial, 'mim_dielectric');
    }
    if (byId.has('passiv')) assert.equal(byId.get('passiv')!.stageGroup, 'passivation');

    // Dynamic Fab Recipe MUST assign 100% of drawn physical layers (zero orphaned layers!)
    const steps = buildDynamicFabSteps(phys, tech);
    const covered = new Set<string>();
    for (const st of steps) {
      for (const lid of st.layersAdded) covered.add(lid);
    }
    for (const rl of phys) {
      assert.ok(
        covered.has(rl.id),
        `${tech.id}: physical layer "${rl.id}" (${rl.stageGroup}) was NOT assigned to any Fab Time-Machine step!`
      );
    }

    // Frontend optical prep MUST always open the flow in order: mask_set -> optical_stepper -> wafer
    const head = steps.slice(0, 3).map((s) => s.id);
    assert.deepEqual(head, ['mask_set', 'optical_stepper', 'wafer']);

    // Backend packaging steps MUST always conclude the flow in order: passivation -> dicing -> wirebond -> packaging
    const tail = steps.slice(-4).map((s) => s.id);
    assert.deepEqual(tail, ['passivation', 'dicing', 'wirebond', 'packaging']);
  });
}

// 2. Verify EVERY built-in EXAMPLE_CELL across ALL TECH_PRESETS
for (const cell of EXAMPLE_CELLS) {
  for (const tech of TECH_PRESETS) {
    check(`Example "${cell.id}" on PDK "${tech.id}": 100% physical layer coverage`, () => {
      const phys = getSortedPhysicalLayers(cell.boxes, tech);
      const steps = buildDynamicFabSteps(phys, tech);
      const covered = new Set<string>();
      for (const st of steps) for (const lid of st.layersAdded) covered.add(lid);
      for (const rl of phys) {
        assert.ok(covered.has(rl.id), `${cell.id}@${tech.id} missed layer ${rl.id}`);
      }
    });
  }
}

// 3. Brutal Synthetic 10-Metal + IHP TopMetal1/2 + Sky130 li1 + Custom Uploaded KLayout .lyp PDK Stress Test
check('Synthetic 10-Metal + TopMetal1/2 + li1 + Custom KLayout .lyp PDK stress test', () => {
  const base = TECH_PRESETS[0];
  const customTech: TechFile = {
    ...base,
    id: 'custom_10m_rf_test',
    name: 'OpenRF-10M Custom PDK',
    maxMetalLayers: 10,
    layers: {
      ...base.layers,
      li1: {
        id: 'li1',
        enName: 'Local Interconnect (li1)',
        trName: 'Yerel Bağlantı (li1)',
        pdkLayerName: 'li1',
        gdsLayer: 67,
        gdsDatatype: 20,
        color: '#38bdf8',
        fillAlpha: 0.45,
        zOrder: 9,
        role: 'metal',
        tier: 'primary',
      },
      metal7: { id: 'metal7', enName: 'Metal 7', trName: 'Metal 7', pdkLayerName: 'met7', gdsLayer: 74, gdsDatatype: 20, color: '#f97316', fillAlpha: 0.45, zOrder: 24, role: 'metal', tier: 'primary' },
      via6: { id: 'via6', enName: 'Via 6', trName: 'Via 6', pdkLayerName: 'via6', gdsLayer: 73, gdsDatatype: 44, color: '#fde047', fillAlpha: 0.8, zOrder: 23, role: 'via', tier: 'primary' },
      metal8: { id: 'metal8', enName: 'Metal 8', trName: 'Metal 8', pdkLayerName: 'met8', gdsLayer: 75, gdsDatatype: 20, color: '#ef4444', fillAlpha: 0.45, zOrder: 26, role: 'metal', tier: 'primary' },
      via7: { id: 'via7', enName: 'Via 7', trName: 'Via 7', pdkLayerName: 'via7', gdsLayer: 74, gdsDatatype: 44, color: '#fca5a5', fillAlpha: 0.8, zOrder: 25, role: 'via', tier: 'primary' },
      topvia1: { id: 'topvia1', enName: 'TopVia1', trName: 'TopVia1', pdkLayerName: 'TopVia1', gdsLayer: 125, gdsDatatype: 0, color: '#fef08a', fillAlpha: 0.85, zOrder: 27, role: 'via', tier: 'secondary' },
      topmetal1: { id: 'topmetal1', enName: 'TopMetal1', trName: 'TopMetal1', pdkLayerName: 'TopMetal1', gdsLayer: 126, gdsDatatype: 0, color: '#f59e0b', fillAlpha: 0.55, zOrder: 28, role: 'metal', tier: 'secondary' },
      topvia2: { id: 'topvia2', enName: 'TopVia2', trName: 'TopVia2', pdkLayerName: 'TopVia2', gdsLayer: 133, gdsDatatype: 0, color: '#fde68a', fillAlpha: 0.85, zOrder: 29, role: 'via', tier: 'secondary' },
      topmetal2: { id: 'topmetal2', enName: 'TopMetal2', trName: 'TopMetal2', pdkLayerName: 'TopMetal2', gdsLayer: 134, gdsDatatype: 0, color: '#eab308', fillAlpha: 0.6, zOrder: 30, role: 'metal', tier: 'secondary' },
      custom_feol_bip: { id: 'custom_feol_bip', enName: 'HBT Emitter', trName: 'HBT Emiter', pdkLayerName: 'EmWind', gdsLayer: 33, gdsDatatype: 0, color: '#ec4899', fillAlpha: 0.5, zOrder: 7, role: 'custom', tier: 'secondary' },
      custom_beol_shield: { id: 'custom_beol_shield', enName: 'RF Guard Shield', trName: 'RF Koruma', pdkLayerName: 'RfShield', gdsLayer: 199, gdsDatatype: 0, color: '#22d3ee', fillAlpha: 0.4, zOrder: 31, role: 'custom', tier: 'tertiary' },
      aux_label_marker: { id: 'aux_label_marker', enName: 'Aux Marker', trName: 'Aux Marker', pdkLayerName: 'TEXT', gdsLayer: 235, gdsDatatype: 4, color: '#94a3b8', fillAlpha: 0.2, zOrder: 1, role: 'auxiliary', tier: 'tertiary', isAuxiliary: true },
    },
  };

  const layerIds = [
    'prbndry', 'aux_label_marker',
    'dnwell', 'nwell', 'ndiff', 'pdiff', 'hv_ox', 'poly', 'res_high', 'custom_feol_bip',
    'contact', 'li1',
    'metal1', 'via1', 'metal2', 'via2', 'metal3', 'mim_cap', 'via3', 'metal4',
    'via4', 'metal5', 'via5', 'metal6', 'via6', 'metal7', 'via7', 'metal8',
    'topvia1', 'topmetal1', 'topvia2', 'topmetal2', 'ind_mk', 'custom_beol_shield', 'passiv',
  ];
  const boxes: LayoutBox[] = layerIds.map((l, idx) => ({
    id: `m_${idx}`,
    layer: l,
    x1: 0,
    y1: 0,
    x2: 20,
    y2: 20,
  }));

  const phys = getSortedPhysicalLayers(boxes, customTech);
  assert.equal(phys.length, layerIds.length - 2, 'Should exclude prbndry + aux_label_marker and include all 33 physical layers');

  // Verify exact physical vertical ordering checkpoints!
  const ord = (id: string) => resolvePhysicalLayer(id, customTech).stackOrder;
  assert.ok(ord('dnwell') < ord('nwell'));
  assert.ok(ord('nwell') < ord('ndiff'));
  assert.ok(ord('ndiff') < ord('hv_ox'));
  assert.ok(ord('hv_ox') < ord('poly'));
  assert.ok(ord('poly') < ord('res_high'));
  assert.ok(ord('res_high') < ord('contact'));
  assert.ok(ord('contact') < ord('li1'));
  assert.ok(ord('li1') < ord('metal1'));
  assert.ok(ord('metal1') < ord('via1'));
  assert.ok(ord('via1') < ord('metal2'));
  assert.ok(ord('metal6') < ord('metal7'));
  assert.ok(ord('metal8') < ord('topmetal1'));
  assert.ok(ord('topmetal1') < ord('topmetal2'));
  assert.ok(ord('topmetal2') < ord('passiv'));

  // Verify TopVia1/2 & all vias are flagged isViaOrContact = true
  for (const v of ['contact', 'via1', 'via6', 'via7', 'topvia1', 'topvia2']) {
    assert.equal(resolvePhysicalLayer(v, customTech).isViaOrContact, true, `${v} must be via/contact`);
  }

  // Verify Dynamic Fab Steps cover ALL 33 physical layers and include special steps!
  const steps = buildDynamicFabSteps(phys, customTech);
  const stepIds = steps.map((s) => s.id);
  for (const expectedId of [
    'wafer', 'deep_well', 'wells', 'active', 'hv_oxide', 'poly', 'sd_implant',
    'res_salblock', 'custom_feol', 'contact', 'local_interconnect', 'mim_cap',
    'inductor', 'custom_beol', 'passivation', 'dicing', 'wirebond', 'packaging',
  ]) {
    assert.ok(stepIds.includes(expectedId), `Expected dynamic fab step "${expectedId}" in [${stepIds.join(', ')}]`);
  }

  const covered = new Set<string>();
  for (const st of steps) for (const lid of st.layersAdded) covered.add(lid);
  for (const rl of phys) {
    assert.ok(covered.has(rl.id), `Custom 10M PDK layer "${rl.id}" was NOT covered by buildDynamicFabSteps!`);
  }
  // Confirm FEOL hot steps precede BEOL metal steps
  assert.ok(stepIds.indexOf('poly') < stepIds.indexOf('contact'));
  assert.ok(stepIds.indexOf('contact') < stepIds.indexOf('local_interconnect'));
  assert.ok(stepIds.indexOf('local_interconnect') < stepIds.indexOf('metal_1'));
});

// 4. Pro Multi-File PDK Bundle: Spectre (.scs) Transpiler + Combined .layermap/.tlef/.tf/.lib Bundle + Diagnostics
check('Spectre (.scs) transpiler converts binned BSIM4, sections, includes & inline subckts', () => {
  const scsSample = `
simulator lang=spectre
library generic_65
section tt
  parameters dv_n=0.01 dv_p=-0.01
  include "mos_core.scs" section=mos_tt
endsection tt

section mos_tt
  // Binned BSIM4 with shared preamble polarity
  model nch_core bsim4 {
    type=n
    toxe=2.6e-9
    1: { lmin=0.06u lmax=0.25u vth0=0.38+dv_n u0=0.042 }
    2: { lmin=0.25u lmax=10u vth0=0.35+dv_n u0=0.044 }
  }
  model pch_core bsim4 {
    type=p
    toxe=2.7e-9
    vth0=-0.40+dv_p
    u0=0.012
  }
  inline subckt nch_rf (d g s b)
    parameters w=1u l=0.065u
    m0 (d g s b) nch_core w=w l=l
  ends nch_rf
endsection mos_tt
endlibrary generic_65
`;
  const res = transpileSpectreToSpice(scsSample, 'generic_65.scs');
  assert.equal(res.wasSpectre, true);
  assert.ok(res.spiceText.includes('.lib tt'));
  assert.ok(res.spiceText.includes('.endl tt'));
  assert.ok(res.spiceText.includes('.lib "mos_core.scs" mos_tt'));
  assert.ok(res.spiceText.includes('.model nch_core.1 nmos'));
  assert.ok(res.spiceText.includes('.model nch_core.2 nmos'));
  assert.ok(res.spiceText.includes('vth0={0.38+dv_n}'));
  assert.ok(res.spiceText.includes('.model pch_core pmos'));
  assert.ok(res.spiceText.includes('.subckt nch_rf d g s b'));
  assert.ok(res.spiceText.includes('m0 d g s b nch_core w=w l=l'));
});

check('Multi-file PDK bundle merges .layermap + .tlef + .tf + multi-file SPICE models & diagnostics', () => {
  const base = TECH_PRESETS[0];
  const layermap = `
NWELL drawing 2 0
DIFF drawing 6 0
POLY drawing 17 0
CONT drawing 30 0
METAL1 drawing 31 0
VIA1 drawing 51 0
METAL2 drawing 32 0
`;
  const tlef = `
VERSION 5.8 ;
MANUFACTURINGGRID 0.005 ;
LAYER METAL1
  TYPE ROUTING ;
  WIDTH 0.16 ;
  SPACING 0.16 ;
  RESISTANCE RPERSQ 0.095 ;
  CAPACITANCE CPERSQDIST 0.000042 ;
  EDGECAPACITANCE 0.000038 ;
END METAL1
LAYER METAL2
  TYPE ROUTING ;
  WIDTH 0.20 ;
  SPACING 0.20 ;
  RESISTANCE RPERSQ 0.075 ;
END METAL2
`;
  const tfRules = `
; Generic S-Expr Physical Rules
physicalRules(
  ( minEnclosure "nwell" "pdiff" 0.45 )
  ( minExtension "poly" "ndiff" 0.22 )
)
`;
  const topLib = `
.lib tt_mm
.param dv_core=0.0
.lib "models/mos_all.l" core_tt
.include "missing_passives.inc"
.endl tt_mm
.lib ff_mm
.param dv_core=-0.05
.lib "models/mos_all.l" core_tt
.endl ff_mm
`;
  const mosLeaf = `
.lib core_tt
.option scale=1e-6
.model nch_18.1 nmos level=49 version=3.24 vth0='0.43+dv_core' tox=4.1e-9 u0=410 lmin=0.16 lmax=10 wmin=0.22 wmax=100
.model nch_33.1 nmos level=49 version=3.24 vth0=0.68 tox=7.2e-9 u0=390 lmin=0.35 lmax=10 wmin=0.40 wmax=100
.model pch_18.1 pmos level=49 version=3.24 vth0=-0.45 tox=4.1e-9 u0=125 lmin=0.16 lmax=10 wmin=0.22 wmax=100
.model pch_33.1 pmos level=49 version=3.24 vth0=-0.70 tox=7.2e-9 u0=115 lmin=0.35 lmax=10 wmin=0.40 wmax=100
.endl core_tt
`;

  const bundleRes = parseTechFileBundleDetailed(
    [
      { name: 'generic180.layermap', content: layermap },
      { name: 'generic180.tlef', content: tlef },
      { name: 'generic180_rules.tf', content: tfRules },
      { name: 'toplevel.lib', content: topLib },
      { name: 'models/mos_all.l', content: mosLeaf },
    ],
    base
  );

  assert.equal(bundleRes.format, 'pdk-bundle');
  assert.equal(bundleRes.tech.layers.metal1.gdsLayer, 31);
  assert.equal(bundleRes.tech.layers.metal1.sheetResOhmPerSq, 0.095);
  assert.equal(bundleRes.tech.layers.metal1.perimCapAfPerUm, 38);
  assert.equal(bundleRes.tech.spiceDeckFiles?.length, 2);

  const report = inspectUserPdkDeck(bundleRes.tech);
  assert.equal(report.status, 'partial'); // missing_passives.inc flagged cleanly!
  assert.deepEqual(report.missingIncludes, ['missing_passives.inc']);
  assert.equal(report.hadScaleOption, true);
  assert.ok(report.cornerSections.includes('tt_mm') && report.cornerSections.includes('ff_mm'));
  assert.equal(report.nmosModels.length, 2);
  assert.equal(report.pmosModels.length, 2);

  // Switch active NMOS/PMOS to 3.3V I/O variants & FF corner
  const switched = applySelectedPdkModelToTech(bundleRes.tech, {
    cornerSection: 'ff_mm',
    nmosModel: 'nch_33',
    pmosModel: 'pch_33',
  });
  assert.equal(switched.models.nmos.modelName, 'nch_33');
  assert.equal(switched.models.pmos.modelName, 'pch_33');

  const plan = resolveSpiceModelDeckPlan(switched, 'TT');
  assert.equal(plan.usesUserDeck, true);
  assert.equal(plan.activeCornerSection, 'ff_mm');
  assert.equal(plan.nmosBinding.targetName, 'nch_33');
  assert.equal(plan.pmosBinding.targetName, 'pch_33');
  assert.equal(plan.virtualFiles['/.spiceinit'], 'set ngbehavior=hsa\n');
  assert.ok(plan.virtualFiles['/pdk/toplevel.lib']?.includes('"/pdk/models/mos_all.l" core_tt'));
  assert.ok(plan.virtualFiles['/pdk/models/mos_all.l']?.includes('lmin=0.16u'));
});

check('display.drf + .tf techDisplays/mfgGridResolution/spacingRules & generic aliases (OD/PO1/ME1..ME8/VI1..VI7/RPO/CTM/CB)', () => {
  const base = TECH_PRESETS[0];
  const sampleDrf = `
drDefineColor(
  ( display  drf_red      230  45  60 )
  ( display  drf_blue      40 120 250 )
  ( display  drf_gold     245 190  25 )
  ( display  drf_teal      20 205 180 )
)
drDefinePacket(
  ( display  po_pkt   slash      solid  drf_red   drf_red   outlineStipple )
  ( display  m1_pkt   backslash  solid  drf_blue  drf_blue  outlineStipple )
  ( display  m7_pkt   cross      solid  drf_gold  drf_gold  outlineStipple )
  ( display  ctm_pkt  dots       solid  drf_teal  drf_teal  outlineStipple )
)
`;
  const sampleTf = `
controls(
  techParams(
    ( lambda 0.065 )
  )
  mfgGridResolution( ( 0.005 ) )
)
techDisplays(
  ( PO1  drawing  po_pkt   t t t t t )
  ( ME1  drawing  m1_pkt   t t t t t )
  ( ME7  drawing  m7_pkt   t t t t t )
  ( CTM  drawing  ctm_pkt  t t t t t )
)
streamLayers(
  ( ( OD   drawing )  6  0 t )
  ( ( PO1  drawing ) 17  0 t )
  ( ( CO   drawing ) 30  0 t )
  ( ( ME1  drawing ) 31  0 t )
  ( ( VI1  drawing ) 51  0 t )
  ( ( ME7  drawing ) 37  0 t )
  ( ( VI6  drawing ) 56  0 t )
  ( ( RPO  drawing ) 29  0 t )
  ( ( CTM  drawing ) 67  0 t )
  ( ( CB   drawing ) 76  0 t )
  ( ( NP   drawing ) 25  0 t )
  ( ( PP   drawing ) 26  0 t )
)
spacingRules(
  ( minWidth   "ME1" 0.13 )
  ( minSpacing "ME1" 0.13 )
)
orderedSpacingRules(
  ( minEnclosure "ME1" "CO" 0.065 )
  ( minExtension "PO1" "OD" 0.195 )
)
`;

  const drfParsed = parseDisplayDrf(sampleDrf);
  assert.equal(drfParsed.colors['drf_red'], '#e62d3c');
  assert.equal(drfParsed.packets['m1_pkt']?.fillHex, '#2878fa');
  assert.equal(drfParsed.packets['m1_pkt']?.pattern, 'diag-left');

  const res = parseTechFileBundleDetailed(
    [
      { name: 'generic_proc.tf', content: sampleTf },
      { name: 'display.drf', content: sampleDrf },
    ],
    base
  );

  // Authentic display.drf colors & patterns bound via techDisplays()
  assert.equal(res.tech.lambdaUm, 0.065);
  assert.equal(res.tech.layers.poly.color, '#e62d3c');
  assert.equal(res.tech.layers.metal1.color, '#2878fa');
  assert.equal(res.tech.layers.metal1.pattern, 'diag-left');
  assert.equal(res.tech.layers.mim_cap.color, '#14cdb4');
  assert.equal(res.tech.layers.ndiff.gdsLayer, 6);
  assert.equal(res.tech.layers.res_high.gdsLayer, 29);
  assert.equal(res.tech.layers.passiv.gdsLayer, 76);

  // NP / PP stay classified as implants (never clobbering ndiff/pdiff!)
  const npDef = Object.values(res.tech.layers).find((l) => l.gdsLayer === 25);
  const ppDef = Object.values(res.tech.layers).find((l) => l.gdsLayer === 26);
  const me7Def = Object.values(res.tech.layers).find((l) => l.gdsLayer === 37);
  const vi6Def = Object.values(res.tech.layers).find((l) => l.gdsLayer === 56);
  assert.equal(npDef?.role, 'implant');
  assert.equal(ppDef?.role, 'implant');
  assert.equal(me7Def?.color, '#f5be19'); // display.drf gold color applied to custom ME7!

  // ME7 / VI6 resolve accurately to metalLevel=7 / viaLevel=6 in 3D/Fab stack resolver
  const me7 = resolvePhysicalLayer(me7Def!.id, res.tech);
  const vi6 = resolvePhysicalLayer(vi6Def!.id, res.tech);
  assert.equal(me7.metalLevel, 7);
  assert.equal(vi6.viaLevel, 6);
  assert.equal(vi6.isViaOrContact, true);
  assert.ok(vi6.stackOrder < me7.stackOrder);

  // Physical rules parsed cleanly from spacingRules & orderedSpacingRules
  assert.equal(res.tech.layers.metal1.minWidthLambda, 2);
  assert.equal(res.tech.drcRules.contactEnclosureMetal1Lambda, 1);
  assert.equal(res.tech.drcRules.polyOverhangDiffLambda, 3);
});

async function runAsyncGdsGzCheck() {
  const sky130 = TECH_PRESETS[0];
  const inv = EXAMPLE_CELLS.find((c) => c.id === 'cmos_inverter')!;
  const exported = exportGdsFile('INV_GZ_TEST', inv.boxes, inv.labels, sky130);
  const rawArrBuf = exported.bytes.buffer.slice(
    exported.bytes.byteOffset,
    exported.bytes.byteOffset + exported.bytes.byteLength
  );
  const gzBytes = gzipSync(Buffer.from(exported.bytes));
  const gzArrBuf = gzBytes.buffer.slice(gzBytes.byteOffset, gzBytes.byteOffset + gzBytes.byteLength);

  assert.equal(isGzipBuffer(rawArrBuf), false);
  assert.equal(isGzipBuffer(gzArrBuf), true);

  const unzipped = await decompressGdsBufferIfGzip(gzArrBuf);
  assert.equal(unzipped.byteLength, rawArrBuf.byteLength);
  const insp = inspectGdsFile(unzipped, sky130, 'INV_GZ_TEST');
  assert.ok(insp.cells.length >= 1 && insp.defaultTopCell === 'INV_GZ_TEST');
  const imp = importGdsFile(unzipped, sky130, 'INV_GZ_TEST');
  assert.ok(imp.boxes.length >= inv.boxes.length);

  // Test native Web CompressionStream (.gds.gz) export round-trip
  const exportGz = await compressGdsBufferToGzip(exported.bytes);
  assert.equal(isGzipBuffer(exportGz), true);
  const reUnzipped = await decompressGdsBufferIfGzip(
    exportGz.buffer.slice(exportGz.byteOffset, exportGz.byteOffset + exportGz.byteLength)
  );
  assert.equal(reUnzipped.byteLength, exported.bytes.byteLength);
  passed++;
}

/**
 * Generates an authentic ~72 MB binary GDSII v6.0 stream in memory (~1,060,000 rectangles
 * across multiple cells + a 1000x1000 unmapped CMP dummy-fill AREF + an 8x8 circuit AREF)
 * and benchmarks parseGdsStream, inspectGdsStream (DAG), importGdsStream (flat + hierarchy),
 * and progress monotonicity.
 */
async function run70MbGdsStressBenchmark() {
  const sky130 = TECH_PRESETS[0];
  const rectCountInBigCell = 1_160_000; // 1.16M * 64 bytes = 70.8 MiB (74.2 MB)!
  const estBytes = rectCountInBigCell * 68 + 65536;
  const buf = new ArrayBuffer(estBytes);
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let p = 0;

  const writeNoData = (recType: number) => {
    dv.setUint16(p, 4, false);
    u8[p + 2] = recType;
    u8[p + 3] = 0x00;
    p += 4;
  };
  const writeInt16s = (recType: number, vals: number[]) => {
    const len = 4 + vals.length * 2;
    dv.setUint16(p, len, false);
    u8[p + 2] = recType;
    u8[p + 3] = 0x02;
    let o = p + 4;
    for (const v of vals) {
      dv.setInt16(o, v, false);
      o += 2;
    }
    p += len;
  };
  const writeInt32s = (recType: number, vals: number[]) => {
    const len = 4 + vals.length * 4;
    dv.setUint16(p, len, false);
    u8[p + 2] = recType;
    u8[p + 3] = 0x03;
    let o = p + 4;
    for (const v of vals) {
      dv.setInt32(o, v, false);
      o += 4;
    }
    p += len;
  };
  const writeAscii = (recType: number, s: string) => {
    const even = s.length % 2 === 0 ? s.length : s.length + 1;
    const len = 4 + even;
    dv.setUint16(p, len, false);
    u8[p + 2] = recType;
    u8[p + 3] = 0x06;
    for (let i = 0; i < s.length; i++) u8[p + 4 + i] = s.charCodeAt(i);
    if (even > s.length) u8[p + 4 + s.length] = 0;
    p += len;
  };
  const writeRect = (layer: number, dt: number, x1: number, y1: number, x2: number, y2: number) => {
    dv.setUint16(p, 4, false); u8[p + 2] = 0x08; u8[p + 3] = 0x00; p += 4;
    dv.setUint16(p, 6, false); u8[p + 2] = 0x0d; u8[p + 3] = 0x02; dv.setInt16(p + 4, layer, false); p += 6;
    dv.setUint16(p, 6, false); u8[p + 2] = 0x0e; u8[p + 3] = 0x02; dv.setInt16(p + 4, dt, false); p += 6;
    dv.setUint16(p, 44, false); u8[p + 2] = 0x10; u8[p + 3] = 0x03;
    dv.setInt32(p + 4, x1, false); dv.setInt32(p + 8, y1, false);
    dv.setInt32(p + 12, x2, false); dv.setInt32(p + 16, y1, false);
    dv.setInt32(p + 20, x2, false); dv.setInt32(p + 24, y2, false);
    dv.setInt32(p + 28, x1, false); dv.setInt32(p + 32, y2, false);
    dv.setInt32(p + 36, x1, false); dv.setInt32(p + 40, y1, false);
    p += 44;
    dv.setUint16(p, 4, false); u8[p + 2] = 0x11; u8[p + 3] = 0x00; p += 4;
  };

  // Header + Units (1nm DB unit)
  writeInt16s(0x00, [600]);
  writeInt16s(0x01, [2026, 1, 1, 0, 0, 0, 2026, 1, 1, 0, 0, 0]);
  writeAscii(0x02, 'CHIP_72MB_LIB');
  // UNITS: [1e-3, 1e-9] encoded as IBM real8
  dv.setUint16(p, 20, false); u8[p + 2] = 0x03; u8[p + 3] = 0x05;
  u8.set([0x3e, 0x41, 0x89, 0x37, 0x4b, 0xc6, 0xa7, 0xf0], p + 4); // ~1e-3
  u8.set([0x39, 0x44, 0xb8, 0x2f, 0xa0, 0x9b, 0x5a, 0x54], p + 12); // ~1e-9
  p += 20;

  // Subcell 1: Unmapped CMP dummy-fill tile (layer 150/99)
  writeInt16s(0x05, [2026, 1, 1, 0, 0, 0, 2026, 1, 1, 0, 0, 0]);
  writeAscii(0x06, 'CMP_DUMMY_TILE');
  writeRect(150, 99, 0, 0, 1000, 1000);
  writeRect(150, 99, 1500, 0, 2500, 1000);
  writeNoData(0x07);

  // Subcell 2: Active circuit cell (Sky130 metal1 68/20 + poly 66/20 + diff 65/20 + nwell 64/20)
  writeInt16s(0x05, [2026, 1, 1, 0, 0, 0, 2026, 1, 1, 0, 0, 0]);
  writeAscii(0x06, 'STD_INV_CELL');
  writeRect(64, 20, 0, 0, 2000, 2000);
  writeRect(65, 20, 200, 200, 1800, 800);
  writeRect(66, 20, 900, 100, 1100, 1900);
  writeRect(68, 20, 100, 1200, 1900, 1600);
  writeNoData(0x07);

  // Subcell 3: Massive 72 MB tape-out block with 1.06M rectangles!
  writeInt16s(0x05, [2026, 1, 1, 0, 0, 0, 2026, 1, 1, 0, 0, 0]);
  writeAscii(0x06, 'FULL_CHIP_ROUTING');
  const layerCycle = [68, 69, 70, 66];
  for (let i = 0; i < rectCountInBigCell; i++) {
    const col = i & 1023;
    const row = i >>> 10;
    const x1 = col * 400;
    const y1 = row * 400;
    writeRect(layerCycle[i & 3], 20, x1, y1, x1 + 200, y1 + 200);
  }
  writeNoData(0x07);

  // Top Cell referencing all three (including a 1000x1000 CMP dummy AREF = 2,000,000 dummy polygons!)
  writeInt16s(0x05, [2026, 1, 1, 0, 0, 0, 2026, 1, 1, 0, 0, 0]);
  writeAscii(0x06, 'TAPE_OUT_TOP');
  // AREF 1000x1000 CMP_DUMMY_TILE
  writeNoData(0x0b);
  writeAscii(0x12, 'CMP_DUMMY_TILE');
  writeInt16s(0x13, [1000, 1000]);
  writeInt32s(0x10, [0, 0, 3_000_000, 0, 0, 3_000_000]);
  writeNoData(0x11);
  // AREF 8x8 STD_INV_CELL
  writeNoData(0x0b);
  writeAscii(0x12, 'STD_INV_CELL');
  writeInt16s(0x13, [8, 8]);
  writeInt32s(0x10, [0, 0, 24000, 0, 0, 24000]);
  writeNoData(0x11);
  // SREF FULL_CHIP_ROUTING
  writeNoData(0x0a);
  writeAscii(0x12, 'FULL_CHIP_ROUTING');
  writeInt32s(0x10, [0, 0]);
  writeNoData(0x11);
  writeNoData(0x07);
  writeNoData(0x04);

  const gdsBuf = buf.slice(0, p);
  const sizeMb = gdsBuf.byteLength / (1024 * 1024);
  assert.ok(sizeMb >= 70, `Expected >=70 MB synthetic GDS, got ${sizeMb.toFixed(1)} MB`);

  // 1. Parse 72 MB GDSII stream ONCE + check monotonic % progress
  const parsePcts: number[] = [];
  const tParse0 = performance.now();
  const parsed = parseGdsStream(gdsBuf, 'TAPE_OUT_TOP', (ev: GdsProgressEvent) => {
    parsePcts.push(ev.pct);
  });
  const parseMs = performance.now() - tParse0;

  assert.equal(parsed.structs.size, 4);
  assert.equal(parsed.totalRawShapes, rectCountInBigCell + 6);
  assert.ok(parsePcts.length >= 10 && parsePcts[parsePcts.length - 1] === 100);
  for (let i = 1; i < parsePcts.length; i++) {
    assert.ok(parsePcts[i] >= parsePcts[i - 1], 'Parse % progress must be monotonic');
  }
  assert.ok(parseMs < 5000, `72 MB parse too slow: ${parseMs.toFixed(0)} ms`);

  // 2. O(unique_cells) DAG inspect across >3,000,000 hierarchical shapes in <50ms!
  const tInsp0 = performance.now();
  const insp = inspectGdsStream(parsed, sky130);
  const inspMs = performance.now() - tInsp0;

  assert.equal(insp.defaultTopCell, 'TAPE_OUT_TOP');
  // 2,000,000 CMP dummy + 256 STD_INV + 1,060,000 routing = 3,060,256 exact!
  assert.equal(insp.totalFlattenedShapes, 2_000_000 + 256 + rectCountInBigCell);
  assert.ok(inspMs < 50, `DAG inspect should be sub-50ms, took ${inspMs.toFixed(1)} ms`);

  // 3. Flat import with 12,000 polygon cap — skips 2M dummy AREF in O(1)!
  const tFlat0 = performance.now();
  const flatImp = importGdsStream(parsed, sky130, {
    targetCellName: 'TAPE_OUT_TOP',
    maxBoxes: 12000,
    preserveHierarchy: false,
    normalizeOrigin: true,
  });
  const flatMs = performance.now() - tFlat0;
  assert.equal(flatImp.boxes.length, 12000);
  assert.ok(flatImp.skippedPolygons >= 2_000_000, 'Should count skipped 2M dummy polygons');
  assert.ok(flatMs < 1500, `Flat bounded import too slow: ${flatMs.toFixed(0)} ms`);

  // 4. Hierarchical import — skips unmapped CMP_DUMMY_TILE AREF & caps unique boxes safely!
  const tHier0 = performance.now();
  const hierImp = importGdsStream(parsed, sky130, {
    targetCellName: 'TAPE_OUT_TOP',
    maxBoxes: 12000,
    preserveHierarchy: true,
  });
  const hierMs = performance.now() - tHier0;
  assert.ok((hierImp.instances?.length ?? 0) === 2, 'Only STD_INV_CELL AREF & FULL_CHIP_ROUTING SREF kept (CMP dummy skipped)');
  assert.ok(hierImp.importedPolygons <= 12000, 'Hierarchical import must enforce maxBoxes cap');
  assert.ok(hierMs < 1500, `Hierarchical bounded import too slow: ${hierMs.toFixed(0)} ms`);

  // 4b. Visual-mode import for unmapped GDS layers (synthesizes color-coded GDS L/DT custom layers!)
  const visImp = importGdsStream(parsed, sky130, {
    targetCellName: 'TAPE_OUT_TOP',
    maxBoxes: 12000,
    preserveHierarchy: true,
    includeUnmappedAsVisual: true,
  });
  assert.ok(
    visImp.extraTechLayers && 'custom_gds_150_99' in visImp.extraTechLayers,
    'Visual mode must synthesize custom_gds_150_99 for unmapped layer 150/99'
  );
  assert.equal(visImp.extraTechLayers.custom_gds_150_99.gdsLayer, 150);
  assert.equal(visImp.extraTechLayers.custom_gds_150_99.gdsDatatype, 99);
  assert.ok(visImp.importedPolygons <= 12000);

  // 5. Fast binary export of 12,000 boxes with live % progress
  const exportPcts: number[] = [];
  const tExp0 = performance.now();
  const exp = exportGdsFile('BENCH_12K', flatImp.boxes, flatImp.labels, sky130, undefined, undefined, (ev) => {
    exportPcts.push(ev.pct);
  });
  const expMs = performance.now() - tExp0;
  assert.ok(exp.bytes.byteLength > 700_000, `Expected >700 KB for 12k rects, got ${exp.bytes.byteLength}`);
  assert.ok(exportPcts[exportPcts.length - 1] === 100);
  assert.ok(expMs < 1000, `12k-polygon GDS export too slow: ${expMs.toFixed(0)} ms`);

  console.log(
    `🚀 72 MB GDSII Stress Benchmark (${sizeMb.toFixed(1)} MB, ${parsed.totalRawShapes.toLocaleString()} unique rects, ${insp.totalFlattenedShapes.toLocaleString()} hierarchical shapes): ` +
      `parse=${parseMs.toFixed(0)}ms, DAG-inspect=${inspMs.toFixed(1)}ms, flat-import(12k)=${flatMs.toFixed(0)}ms, hier-import(12k)=${hierMs.toFixed(0)}ms, export(12k)=${expMs.toFixed(0)}ms`
  );
  passed++;
}

await runAsyncGdsGzCheck();
await run70MbGdsStressBenchmark();
console.log(`✅ Multi-PDK Universal Stack & Fab Recipe Test Suite: ${passed}/${passed} checks PASSED!`);
