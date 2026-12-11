/**
 * Multi-PDK Universal Stack & Dynamic Fabrication Recipe Verification Suite
 * Tests Sky130A, GF180MCU, IHP SG13G2, FreePDK45, SCMOS & synthetic 10-Metal
 * + Custom Uploaded KLayout (.lyp) PDK decks!
 */
import assert from 'node:assert/strict';
import { TECH_PRESETS, getAllLayersForTech } from '../src/data/defaultTech';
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

console.log(`✅ Multi-PDK Universal Stack & Fab Recipe Test Suite: ${passed}/${passed} checks PASSED!`);
