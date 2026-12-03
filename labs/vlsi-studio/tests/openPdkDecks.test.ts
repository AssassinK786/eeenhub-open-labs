// Open PDK decks (FP5A, FB5, ETRI050): inverter DRC / LVS / transient smoke test.
import { TECH_PRESETS } from '../src/data/defaultTech';
import { extractLayout } from '../src/engine/extractor';
import { LVS_TEMPLATES, parseSpiceReferenceNetlist, parseSpiceReferencePassives, generateSdlLayoutFromNetlist, runLvsVerification } from '../src/engine/lvsEngine';
import { runSpiceTransient } from '../src/engine/spiceSimulator';
import { generateSpiceNetlist } from '../src/engine/spiceExporter';

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, info = '') => {
  if (ok) pass++;
  else {
    fail++;
    console.log(`  FAIL [${name}] ${info}`);
  }
};

const inv = LVS_TEMPLATES.find((t) => t.id === 'inv')!;
for (const id of ['fp5a_pdk', 'fb5_pdk', 'etri050']) {
  const tech = TECH_PRESETS.find((t) => t.id === id);
  check(`${id}:present`, !!tech);
  if (!tech) continue;
  const ref = parseSpiceReferenceNetlist(inv.netlist, tech);
  const pas = parseSpiceReferencePassives(inv.netlist);
  const sdl = generateSdlLayoutFromNetlist(ref, tech, true, pas);
  const ext = extractLayout(sdl.boxes, sdl.labels, tech, 'en');
  const lvs = runLvsVerification(ref, ext, 'en', 12, pas, sdl.boxes, sdl.labels);
  check(`${id}:inv:DRC=0`, ext.drcViolations.length === 0, ext.drcViolations.map((v) => v.ruleCode).join(','));
  check(`${id}:inv:LVS`, lvs.status === 'pass');
  check(`${id}:inv:models`, ext.mosfets.some((m) => m.modelName === tech.models.nmos.modelName) && ext.mosfets.some((m) => m.modelName === tech.models.pmos.modelName));
  const vdd = tech.defaultVdd!;
  const tr = runSpiceTransient(ext.mosfets, ext.nets, tech, { durationNs: 40, stepPs: 20, basePeriodNs: 20, riseTimePs: 200, loadCapFf: 50, supplyVdd: vdd });
  const out = tr.outputNets[0];
  const swing = tr.metrics.voutP2pMv / 1000;
  check(`${id}:inv:tran_swing`, swing > 0.9 * vdd, `swing=${swing}`);
  const net = generateSpiceNetlist(ext, tech, { cellName: 'INV', asSubckt: false, includeAreaPerim: true, includeParasiticCaps: true, minParasiticCapFf: 0.01, includeModelCards: true, useIncludeDirective: false, includeTestbench: true, vddVoltage: vdd, useScaleOption: false } as any);
  if (id === 'etri050') {
    // GPL-3.0 kit: models must be referenced by .include, never embedded
    check(`${id}:netlist_includes_models`, net.includes('.include "ETRI-0.5um-CMOS-MPW-Std-Cell-DK/tech/05cmos_model_240201.lib"') && !/\.MODEL\s/i.test(net));
  } else {
    check(`${id}:netlist_has_model_cards`, net.includes(`.MODEL ${tech.models.nmos.modelName} NMOS`) && net.includes(`.MODEL ${tech.models.pmos.modelName} PMOS`));
  }
  if (process.env.OPEN_PDK_NETLIST_DIR) (await import('node:fs')).writeFileSync(`${process.env.OPEN_PDK_NETLIST_DIR}/${id}_inv.spice`, net);
  console.log(`  ${id}: ${ext.mosfets.length} MOS, DRC ${ext.drcViolations.length}, LVS ${lvs.status}, out=${out} swing=${swing.toFixed(3)} V (VDD ${vdd}), tpHL=${tr.metrics.tpHLPs} ps tpLH=${tr.metrics.tpLHPs} ps (50 fF)`);
}
console.log(`Open PDK deck verification: ${pass} PASSED, ${fail} FAILED`);
if (fail) process.exit(1);
