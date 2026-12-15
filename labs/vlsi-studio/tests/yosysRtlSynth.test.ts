/**
 * ============================================================================
 * VLSI Studio — Real Yosys WASM RTL → Standard-Cell Layout & GDSII Test Suite
 * ============================================================================
 */
import assert from 'node:assert/strict';
import { runYosys } from '@yowasp/yosys';
import ngspiceFactory from '@o.z/ngspice-wasm';
import { TECH_PRESETS } from '../src/data/defaultTech';
import {
  BILGI_CPU4_DEFAULT_ASM,
  compileDigitalVectorProgram,
  generateDefaultVectorProgram,
  groupSignalBuses,
  isBilgiCpu4Interface,
  sampleCycleExecutionTrace,
} from '../src/engine/digitalVectorEngine';
import { runNgspiceTransient, type NgspiceFactory } from '../src/engine/ngspiceCore';
import { classifyCircuitNets } from '../src/engine/spiceSimulator';
import { EXAMPLE_CELLS } from '../src/data/exampleLayouts';
import { extractLayout } from '../src/engine/extractor';
import { exportGdsFile } from '../src/engine/gdsExporter';
import {
  computeCellLocalBounds,
  flattenHierarchy,
  makeInstanceUnique,
} from '../src/engine/hierarchyEngine';
import { parseSpiceReferenceNetlist, runLvsVerification } from '../src/engine/lvsEngine';
import { generateSpiceNetlist } from '../src/engine/spiceExporter';
import {
  analyzeHierarchicalSchematic,
  buildHierarchicalSchematicFromLayoutSrefs,
} from '../src/engine/schematicHierarchy';
import {
  buildRtlMacroCellDefinition,
  computeNonOverlappingMacroOrigin,
  placeAndRouteSynthNetlist,
  RTL_PRESETS,
  SynthGate,
  synthesizeRtlToHierarchicalLayout,
} from '../src/engine/rtlSynthesizer';
import type { CellDefinition, CellInstance } from '../src/types/vlsi';
import {
  buildRtlDesignReportHtml,
  buildRtlDesignReportMarkdown,
} from '../src/engine/rtlDesignReport';
import {
  analyzeMultiFileVerilogProject,
  extractMissingIncludeFromYosysError,
  extractVerilogIncludes,
  normalizeVerilogForYosys,
  parseVerilogBundle,
  runYosysSynthesis,
  sanitizeVerilogForSynthesis,
  serializeVerilogBundle,
  YOSYS_WASM_DOWNLOAD_INFO,
} from '../src/engine/yosysCore';

let passed = 0;
let failed = 0;

function check(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`  FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

/**
 * Combinational gate-level simulator to verify exact functional equivalence
 * of synthesized INV / NAND2 / NOR2 netlists against ground-truth Boolean tables.
 */
function evalCombinationalGates(
  gates: SynthGate[],
  inputVals: Record<string, 0 | 1>
): Record<string, 0 | 1> {
  const vals: Record<string, 0 | 1> = { VDD: 1, GND: 0, ...inputVals };
  for (let pass = 0; pass < gates.length + 2; pass++) {
    let changed = false;
    for (const g of gates) {
      let next: 0 | 1;
      if (g.kind === 'INV') {
        const a = vals[g.inputs[0]] ?? 0;
        next = a ? 0 : 1;
      } else if (g.kind === 'NAND2') {
        const a = vals[g.inputs[0]] ?? 0;
        const b = vals[g.inputs[1]] ?? 0;
        next = a & b ? 0 : 1;
      } else {
        const a = vals[g.inputs[0]] ?? 0;
        const b = vals[g.inputs[1]] ?? 0;
        next = a | b ? 0 : 1;
      }
      if (vals[g.output] !== next) {
        vals[g.output] = next;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return vals;
}

function verifyPhysicalDrcLvsGds(
  label: string,
  result: ReturnType<typeof placeAndRouteSynthNetlist>,
  tech = TECH_PRESETS[0]
) {
  const flat = flattenHierarchy(result.boxes, result.labels, result.instances, result.cellLibrary);
  const ext = extractLayout(flat.boxes, flat.labels, tech);
  const realDrcErrors = ext.drcViolations.filter((v) => v.severity === 'error');
  check(
    `${label}: 0 DRC errors (${tech.id})`,
    realDrcErrors.length === 0,
    realDrcErrors
      .slice(0, 5)
      .map((v) => `${v.rule}: ${v.message}`)
      .join('; ')
  );

  check(
    `${label}: extracted MOSFET count === golden (${ext.mosfets.length} vs ${result.stats.mosfetCount})`,
    ext.mosfets.length === result.stats.mosfetCount
  );

  const refMosfets = parseSpiceReferenceNetlist(result.goldenSpiceNetlist, tech);
  const lvs = runLvsVerification(refMosfets, ext, 'en');
  check(
    `${label}: LVS CLEAN`,
    lvs.status === 'pass',
    `status=${lvs.status}, matched=${lvs.matchedMosCount}/${lvs.refMosCount}, layout=${lvs.layoutMosCount}`
  );

  const gds = exportGdsFile(
    result.topCellName,
    result.boxes,
    result.labels,
    tech,
    result.instances,
    result.cellLibrary
  );
  check(`${label}: valid non-empty binary GDSII`, gds.bytes.length > 200 && gds.fileName.endsWith('.gds'));
}

async function main() {
  console.log(`\n=== VLSI Studio Real Yosys WASM (${YOSYS_WASM_DOWNLOAD_INFO.yosysVersion}) Verification Suite ===`);
  const scmos = TECH_PRESETS[0];

  // 1. Bare assign auto-wrapping + Yosys synthesis (AOI21)
  {
    const aoiPreset = RTL_PRESETS.find((p) => p.id === 'aoi21')!;
    const norm = normalizeVerilogForYosys(aoiPreset.code, aoiPreset.cellName);
    check('AOI21 bare assign auto-wrapped into Verilog module', norm.autoWrapped && norm.verilog.includes('module SYNTH_AOI21'));

    const yOut = await runYosysSynthesis(runYosys, aoiPreset.code, {
      customTopName: aoiPreset.cellName,
      fetchProgress: () => {},
    });
    check('AOI21 Yosys synthesized gates > 0', yOut.gates.length > 0 && yOut.gates.length <= 5);
    check('AOI21 Yosys produced gate-level Verilog', yOut.gateLevelVerilog.includes('module '));

    let ttOk = true;
    for (let a = 0; a <= 1; a++) {
      for (let b = 0; b <= 1; b++) {
        for (let c = 0; c <= 1; c++) {
          const vals = evalCombinationalGates(yOut.gates, {
            A: a as 0 | 1,
            B: b as 0 | 1,
            C: c as 0 | 1,
          });
          const expected = ((a & b) | c) ? 0 : 1;
          if (vals.Y !== expected) ttOk = false;
        }
      }
    }
    check('AOI21 8/8 truth-table functional equivalence', ttOk);

    const layout = placeAndRouteSynthNetlist(yOut, scmos, aoiPreset.cellName, {
      engine: 'yosys',
      yosysVersion: yOut.yosysVersion,
      gateLevelVerilog: yOut.gateLevelVerilog,
      yosysLog: yOut.yosysLog,
    });
    verifyPhysicalDrcLvsGds('AOI21 (Yosys)', layout, scmos);
  }

  // 2. 2-Bit Behavioral Adder (multi-row P&R + 16/16 truth table + 0 DRC + LVS CLEAN)
  {
    const addPreset = RTL_PRESETS.find((p) => p.id === 'adder2_behav')!;
    const yOut = await runYosysSynthesis(runYosys, addPreset.code, { fetchProgress: () => {} });
    check('2-Bit Adder synthesized cleanly', yOut.gates.length >= 10 && yOut.primaryOutputs.length === 3);

    let ttOk = true;
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) {
        const vals = evalCombinationalGates(yOut.gates, {
          A_0: (a & 1) as 0 | 1,
          A_1: ((a >> 1) & 1) as 0 | 1,
          B_0: (b & 1) as 0 | 1,
          B_1: ((b >> 1) & 1) as 0 | 1,
        });
        const got = (vals.SUM_0 ?? 0) | ((vals.SUM_1 ?? 0) << 1) | ((vals.SUM_2 ?? 0) << 2);
        if (got !== a + b) ttOk = false;
      }
    }
    check('2-Bit Adder 16/16 arithmetic truth-table equivalence', ttOk);

    const layout = placeAndRouteSynthNetlist(yOut, scmos, addPreset.cellName, { engine: 'yosys' });
    check('2-Bit Adder uses compact multi-row placement', layout.stats.rowCount >= 2);
    verifyPhysicalDrcLvsGds('2-Bit Adder (Multi-Row)', layout, scmos);
  }

  // 3. Behavioral 4:1 MUX (always @(*) case) + 64/64 truth table
  {
    const muxPreset = RTL_PRESETS.find((p) => p.id === 'mux4_case')!;
    const yOut = await runYosysSynthesis(runYosys, muxPreset.code, { fetchProgress: () => {} });
    let ttOk = true;
    for (let d = 0; d < 16; d++) {
      for (let sel = 0; sel < 4; sel++) {
        const vals = evalCombinationalGates(yOut.gates, {
          D_0: (d & 1) as 0 | 1,
          D_1: ((d >> 1) & 1) as 0 | 1,
          D_2: ((d >> 2) & 1) as 0 | 1,
          D_3: ((d >> 3) & 1) as 0 | 1,
          SEL_0: (sel & 1) as 0 | 1,
          SEL_1: ((sel >> 1) & 1) as 0 | 1,
        });
        if (vals.Y !== ((d >> sel) & 1)) ttOk = false;
      }
    }
    check('4:1 Case MUX 64/64 truth-table equivalence', ttOk);
    const layout = placeAndRouteSynthNetlist(yOut, scmos, muxPreset.cellName, { engine: 'yosys' });
    verifyPhysicalDrcLvsGds('4:1 Case MUX', layout, scmos);
  }

  // 4. Behavioral 2-to-4 Decoder (if/else + shift) + 8/8 truth table
  {
    const decPreset = RTL_PRESETS.find((p) => p.id === 'decoder2to4')!;
    const yOut = await runYosysSynthesis(runYosys, decPreset.code, { fetchProgress: () => {} });
    let ttOk = true;
    for (let en = 0; en <= 1; en++) {
      for (let a = 0; a < 4; a++) {
        const vals = evalCombinationalGates(yOut.gates, {
          EN: en as 0 | 1,
          A_0: (a & 1) as 0 | 1,
          A_1: ((a >> 1) & 1) as 0 | 1,
        });
        const got =
          (vals.Y_0 ?? 0) |
          ((vals.Y_1 ?? 0) << 1) |
          ((vals.Y_2 ?? 0) << 2) |
          ((vals.Y_3 ?? 0) << 3);
        const expected = en ? 1 << a : 0;
        if (got !== expected) ttOk = false;
      }
    }
    check('2-to-4 Decoder 8/8 truth-table equivalence', ttOk);
    const layout = placeAndRouteSynthNetlist(yOut, scmos, decPreset.cellName, { engine: 'yosys' });
    verifyPhysicalDrcLvsGds('2-to-4 Decoder', layout, scmos);
  }

  // 5. Sequential 2-Bit Synchronous Counter (always @(posedge clk))
  {
    const cntPreset = RTL_PRESETS.find((p) => p.id === 'counter2_sync')!;
    const yOut = await runYosysSynthesis(runYosys, cntPreset.code, { fetchProgress: () => {} });
    check(
      '2-Bit Sync Counter detected 2 flip-flops before expansion',
      yOut.statSummary.sequentialCellCount === 2 && yOut.statSummary.hasSequentialElements
    );
    check(
      '2-Bit Sync Counter gate-level Verilog retains sequential edge-triggered registers',
      /always @\(posedge clk\)|\$_DFF_/.test(yOut.gateLevelVerilog)
    );
    const layout = placeAndRouteSynthNetlist(yOut, scmos, cntPreset.cellName, {
      engine: 'yosys',
      sequentialCellCount: yOut.statSummary.sequentialCellCount,
    });
    verifyPhysicalDrcLvsGds('2-Bit Sync Counter (Sequential)', layout, scmos);
  }

  // 6. Sequential 2-Bit Async-Reset Counter (always @(posedge clk or posedge rst))
  {
    const asyncCode = `
      module cnt2_async (input clk, input rst, output reg [1:0] q);
        always @(posedge clk or posedge rst)
          if (rst) q <= 2'b00;
          else q <= q + 2'b01;
      endmodule
    `;
    const yOut = await runYosysSynthesis(runYosys, asyncCode, { fetchProgress: () => {} });
    check('2-Bit Async Counter detected 2 DFFs', yOut.statSummary.sequentialCellCount === 2);
    const layout = placeAndRouteSynthNetlist(yOut, scmos, 'CNT2_ASYNC', { engine: 'yosys' });
    verifyPhysicalDrcLvsGds('2-Bit Async Counter (Sequential)', layout, scmos);
  }

  // 7. Multi-Module Hierarchical Verilog (ha instantiated in fa)
  {
    const hierCode = `
      module ha(input a, input b, output s, output c);
        assign s = a ^ b;
        assign c = a & b;
      endmodule
      module fa_hier(input a, input b, input cin, output sum, output cout);
        wire s1, c1, c2;
        ha u1(.a(a), .b(b), .s(s1), .c(c1));
        ha u2(.a(s1), .b(cin), .s(sum), .c(c2));
        assign cout = c1 | c2;
      endmodule
    `;
    const yOut = await runYosysSynthesis(runYosys, hierCode, { fetchProgress: () => {} });
    check('Hierarchical Verilog auto-top resolved FA_HIER', yOut.topCellName === 'FA_HIER');
    let ttOk = true;
    for (let a = 0; a <= 1; a++) {
      for (let b = 0; b <= 1; b++) {
        for (let cin = 0; cin <= 1; cin++) {
          const vals = evalCombinationalGates(yOut.gates, {
            A: a as 0 | 1,
            B: b as 0 | 1,
            CIN: cin as 0 | 1,
          });
          if (vals.SUM !== ((a ^ b ^ cin) as 0 | 1)) ttOk = false;
          if (vals.COUT !== (((a & b) | (cin & (a ^ b))) as 0 | 1)) ttOk = false;
        }
      }
    }
    check('Hierarchical Full Adder 8/8 truth-table equivalence', ttOk);
    const layout = placeAndRouteSynthNetlist(yOut, scmos, 'FA_HIER', { engine: 'yosys' });
    verifyPhysicalDrcLvsGds('Hierarchical Full Adder', layout, scmos);
  }

  // 8. Edge cases: constant outputs (VDD/GND ties) & direct pass-through (zero SHORT.LABEL DRC!)
  {
    const constCode = `
      module const_and_pass(input a, output [1:0] k, output y);
        assign k = 2'b10;
        assign y = a;
      endmodule
    `;
    const yOut = await runYosysSynthesis(runYosys, constCode, { fetchProgress: () => {} });
    const v0 = evalCombinationalGates(yOut.gates, { A: 0 });
    const v1 = evalCombinationalGates(yOut.gates, { A: 1 });
    check(
      'Constant outputs + pass-through functionally exact',
      v0.K_0 === 0 && v0.K_1 === 1 && v0.Y === 0 && v1.K_0 === 0 && v1.K_1 === 1 && v1.Y === 1
    );
    const layout = placeAndRouteSynthNetlist(yOut, scmos, 'CONST_PASS', { engine: 'yosys' });
    verifyPhysicalDrcLvsGds('Constant Ties + Pass-Through', layout, scmos);
  }

  // 9. Multi-PDK DRC check (Sky130A + GF180MCU)
  {
    const addPreset = RTL_PRESETS.find((p) => p.id === 'adder2_behav')!;
    const yOut = await runYosysSynthesis(runYosys, addPreset.code, { fetchProgress: () => {} });
    const sky130 = TECH_PRESETS.find((t) => /sky130/i.test(t.id)) || TECH_PRESETS[1];
    const gf180 = TECH_PRESETS.find((t) => /gf180/i.test(t.id)) || TECH_PRESETS[2];
    if (sky130) {
      verifyPhysicalDrcLvsGds('Multi-PDK Adder', placeAndRouteSynthNetlist(yOut, sky130), sky130);
    }
    if (gf180) {
      verifyPhysicalDrcLvsGds('Multi-PDK Adder', placeAndRouteSynthNetlist(yOut, gf180), gf180);
    }
  }

  // 10. Graceful Yosys syntax error reporting
  {
    let caught = '';
    try {
      await runYosysSynthesis(runYosys, 'module broken(input a, output y); assign y = a & ; endmodule', {
        fetchProgress: () => {},
      });
    } catch (e) {
      caught = e instanceof Error ? e.message : String(e);
    }
    check('Syntax error produces readable Yosys diagnostic', /error|syntax/i.test(caught), caught);
  }

  // 11. Built-in instant offline Boolean mode regression check
  {
    const aluPreset = RTL_PRESETS.find((p) => p.id === 'alu1_slice')!;
    const builtIn = synthesizeRtlToHierarchicalLayout(aluPreset.code, scmos, aluPreset.cellName);
    check('Built-in offline Boolean synthesizer preserved', builtIn.engine === 'builtin' && builtIn.gates.length > 0);
    verifyPhysicalDrcLvsGds('Built-In Offline ALU1 Slice', builtIn, scmos);
  }

  // 12. Mixed-Signal Hard Macro (Subcircuit) Insertion, External-Only Ports, 2x Sibling Isolation,
  //     Hierarchical .subckt Export, Incremental Macro Re-Spin (ECO) & Make Unique Fork
  {
    // Start with an existing analog/CMOS circuit on canvas (built-in CMOS Inverter)
    const analogExample = EXAMPLE_CELLS[0];
    const chipBoxes = analogExample.boxes.map((b) => ({ ...b }));
    const chipLabels = analogExample.labels.map((l) => ({ ...l }));
    const chipInstances: CellInstance[] = [...(analogExample.instances || [])];
    const chipLib: Record<string, CellDefinition> = { ...(analogExample.cellLibrary || {}) };

    // Synthesize a 1st Verilog Hard Macro (2-to-4 Decoder) and insert beside the existing analog block
    const decPreset = RTL_PRESETS.find((p) => p.id === 'decoder2to4')!;
    const decYosys = await runYosysSynthesis(runYosys, decPreset.code, { fetchProgress: () => {} });
    const decLayout = placeAndRouteSynthNetlist(decYosys, scmos, decPreset.cellName, {
      engine: 'yosys',
      yosysVersion: decYosys.yosysVersion,
    });
    const macro1 = buildRtlMacroCellDefinition(decLayout, decPreset.code);
    for (const [k, v] of Object.entries(macro1.dependencyLibrary)) chipLib[k] = v;
    chipLib[macro1.macroDef.id] = macro1.macroDef;

    // Verify macro local origin is strictly anchored at (0, 0) & only external ports + VDD/GND are labeled
    const m1Local = computeCellLocalBounds(macro1.macroDef, chipLib);
    check(
      'Hard Macro bottom-left anchored at local (0, 0)',
      m1Local.x1 === 0 && m1Local.y1 === 0 && m1Local.x2 > 0 && m1Local.y2 > 0,
      `bounds=(${m1Local.x1},${m1Local.y1})..(${m1Local.x2},${m1Local.y2})`
    );
    const m1LabelTexts = new Set(macro1.macroDef.labels.map((l) => l.text.toUpperCase()));
    const hasInternalLeak = Array.from(m1LabelTexts).some((t) => /^N_Y\d+|^N_INT/.test(t));
    check(
      'Hard Macro exposes ONLY external Verilog I/O + VDD/GND (zero internal net leak)',
      !hasInternalLeak && m1LabelTexts.has('EN') && m1LabelTexts.has('Y_0') && m1LabelTexts.has('VDD') && m1LabelTexts.has('GND'),
      `labels=${Array.from(m1LabelTexts).join(',')}`
    );
    check(
      'Hard Macro persists rtlMeta source Verilog for Re-Spin ECO',
      macro1.macroDef.rtlMeta?.sourceVerilog === decPreset.code && macro1.macroDef.rtlMeta.engine === 'yosys'
    );

    const origin1 = computeNonOverlappingMacroOrigin(chipBoxes, chipInstances, chipLib, 24);
    const inst1: CellInstance = {
      id: 'inst-dec-1',
      cellId: macro1.macroDef.id,
      name: 'X_DEC_1',
      x: origin1.x,
      y: origin1.y,
      flipX: false,
      flipY: false,
      rot90: 0,
      labelMode: 'prefix',
    };
    chipInstances.push(inst1);

    // Place a 2nd identical instance of the same Hard Macro cleanly to the right (sibling isolation!)
    const origin2 = computeNonOverlappingMacroOrigin(chipBoxes, chipInstances, chipLib, 24);
    const inst2: CellInstance = {
      id: 'inst-dec-2',
      cellId: macro1.macroDef.id,
      name: 'X_DEC_2',
      x: origin2.x,
      y: origin2.y,
      flipX: false,
      flipY: false,
      rot90: 0,
      labelMode: 'prefix',
    };
    chipInstances.push(inst2);

    // Verify full mixed-signal chip (Analog + 2x Verilog Hard Macros) has 0 DRC errors!
    const flatChipBefore = flattenHierarchy(chipBoxes, chipLabels, chipInstances, chipLib);
    const extChipBefore = extractLayout(flatChipBefore.boxes, flatChipBefore.labels, scmos);
    const drcBefore = extChipBefore.drcViolations.filter((v) => v.severity === 'error');
    check(
      'Mixed-Signal Chip (Analog + 2x Yosys Hard Macros): 0 DRC errors',
      drcBefore.length === 0,
      drcBefore.slice(0, 4).map((v) => `${v.rule}: ${v.message}`).join('; ')
    );
    check(
      'Mixed-Signal Chip prefixes sibling macro pins cleanly (X_DEC_1:Y_0 & X_DEC_2:Y_0)',
      extChipBefore.nets.some((n) => n.name === 'X_DEC_1:Y_0') &&
        extChipBefore.nets.some((n) => n.name === 'X_DEC_2:Y_0')
    );

    // Verify Hierarchical SPICE .subckt export emits clean .subckt DEC2TO4 with X-instances
    const hierSpice = generateSpiceNetlist(
      extChipBefore,
      scmos,
      {
        cellName: 'MIXED_CHIP',
        includeModels: true,
        includeParasitics: false,
        includeTestbench: false,
        useGndName: false,
        preserveHierarchy: true,
      },
      'en',
      {
        topBoxes: chipBoxes,
        topLabels: chipLabels,
        instances: chipInstances,
        cellLibrary: chipLib,
      }
    );
    const subcktHeaders = hierSpice.split('\n').filter((l) => /^\.subckt\s+/i.test(l));
    const decHeader = subcktHeaders.find((l) => /DEC2TO4/i.test(l)) || '';
    check(
      'Hierarchical SPICE emits clean .subckt DEC2TO4 and X_DEC_1 / X_DEC_2 instances',
      /\.subckt\s+DEC2TO4\b/i.test(decHeader) &&
        !/N_Y\d+|N_INT/i.test(decHeader) &&
        /X_DEC_1/i.test(hierSpice) &&
        /X_DEC_2/i.test(hierSpice),
      `headers=[${subcktHeaders.join(' | ')}]`
    );

    // Test Make Unique (Fork) preserves rtlMeta so only X_DEC_2 can be forked & edited!
    const forked = makeInstanceUnique(chipInstances, inst2.id, chipLib);
    check(
      'Make Unique preserves rtlMeta on forked macro master',
      Boolean(forked && forked.newMaster.rtlMeta?.sourceVerilog === decPreset.code)
    );

    // Incremental Macro Re-Spin (ECO): Edit 2 lines of Verilog inside inst2's forked master
    // (add active-low invert option -> larger multi-row macro) while keeping analog + inst1 100% fixed!
    if (forked) {
      const editedVerilog = `
        module dec2to4_v2 (
          input  wire       en,
          input  wire [1:0] a,
          output reg  [3:0] y
        );
          always @(*) begin
            if (!en)
              y = 4'b1111;
            else
              y = ~(4'b0001 << a);
          end
        endmodule
      `;
      const respinYosys = await runYosysSynthesis(runYosys, editedVerilog, { fetchProgress: () => {} });
      const respinLayout = placeAndRouteSynthNetlist(respinYosys, scmos, forked.newMaster.name, {
        engine: 'yosys',
        yosysVersion: respinYosys.yosysVersion,
      });
      const updatedMacro = buildRtlMacroCellDefinition(
        respinLayout,
        editedVerilog,
        forked.newMaster.id
      );
      const nextLib = { ...forked.nextLibrary };
      for (const [k, v] of Object.entries(updatedMacro.dependencyLibrary)) nextLib[k] = v;
      nextLib[forked.newMaster.id] = updatedMacro.macroDef;

      // Verify origin of analog shapes, inst1, and inst2 stayed 100% untouched & DRC still 0!
      const flatChipAfter = flattenHierarchy(chipBoxes, chipLabels, forked.nextInstances, nextLib);
      const extChipAfter = extractLayout(flatChipAfter.boxes, flatChipAfter.labels, scmos);
      const drcAfter = extChipAfter.drcViolations.filter((v) => v.severity === 'error');
      const m2LocalAfter = computeCellLocalBounds(updatedMacro.macroDef, nextLib);
      check(
        'Macro Re-Spin (ECO) keeps bottom-left origin pinned at (0, 0)',
        m2LocalAfter.x1 === 0 && m2LocalAfter.y1 === 0
      );
      check(
        'Macro Re-Spin (ECO) leaves rest of chip pinned & preserves 0 DRC',
        drcAfter.length === 0 &&
          forked.nextInstances[0].x === origin1.x &&
          forked.nextInstances[1].x === origin2.x &&
          nextLib[macro1.macroDef.id].rtlMeta?.sourceVerilog === decPreset.code &&
          nextLib[forked.newMaster.id].rtlMeta?.sourceVerilog === editedVerilog,
        drcAfter.slice(0, 4).map((v) => `${v.rule}: ${v.message}`).join('; ')
      );
    }
  }

  // 13. Exact User Scenario Regression: CMOS_INVERTER + CNT2_SYNC Hard Macro -> Schematic From Layout
  //     -> Clean 6-pin block (CLK, RST, Q_0, Q_1, VDD, GND), 0 unpowered island ERC, 0 N1..N42 leak,
  //     and after wiring VDD & GND rails in Layout -> 0 DRC + 90/90 LVS PASS!
  {
    const invExample = EXAMPLE_CELLS[0];
    const chipBoxes = invExample.boxes.map((b) => ({ ...b }));
    const chipLabels = invExample.labels.map((l) => ({ ...l }));
    const chipInstances: CellInstance[] = [...(invExample.instances || [])];
    const chipLib: Record<string, CellDefinition> = { ...(invExample.cellLibrary || {}) };

    const cntPreset = RTL_PRESETS.find((p) => p.id === 'counter2_sync')!;
    const cntYosys = await runYosysSynthesis(runYosys, cntPreset.code, { fetchProgress: () => {} });
    const cntLayout = placeAndRouteSynthNetlist(cntYosys, scmos, cntPreset.cellName, {
      engine: 'yosys',
      yosysVersion: cntYosys.yosysVersion,
      sequentialCellCount: cntYosys.statSummary.sequentialCellCount,
    });
    const cntMacro = buildRtlMacroCellDefinition(cntLayout, cntPreset.code);
    for (const [k, v] of Object.entries(cntMacro.dependencyLibrary)) chipLib[k] = v;
    chipLib[cntMacro.macroDef.id] = cntMacro.macroDef;

    const origin = computeNonOverlappingMacroOrigin(chipBoxes, chipInstances, chipLib, 24);
    chipInstances.push({
      id: 'inst-cnt2-1',
      cellId: cntMacro.macroDef.id,
      name: 'X_CNT2_SYNC_1',
      x: origin.x,
      y: origin.y,
      flipX: false,
      flipY: false,
      rot90: 0,
      labelMode: 'prefix',
    });

    // Step A: Run Schematic "From Layout" BEFORE wiring VDD & GND (reproduces split VDD#2/GND#2!)
    const flatBeforeWire = flattenHierarchy(chipBoxes, chipLabels, chipInstances, chipLib);
    const extBeforeWire = extractLayout(flatBeforeWire.boxes, flatBeforeWire.labels, scmos);
    const schRes = buildHierarchicalSchematicFromLayoutSrefs(
      chipBoxes,
      chipLabels,
      chipInstances,
      chipLib,
      extBeforeWire,
      scmos
    );

    const cntSubcell = Object.values(schRes.subcells).find((s) => /CNT2_SYNC/i.test(s.name));
    check('Schematic From Layout created CNT2_SYNC subcell block', Boolean(cntSubcell));
    const pinNames = (cntSubcell?.pins ?? []).map((p) => p.name).sort();
    check(
      'CNT2_SYNC block has ONLY the 6 exact Verilog + supply pins (CLK, GND, Q_0, Q_1, RST, VDD)',
      pinNames.join(',') === 'CLK,GND,Q_0,Q_1,RST,VDD',
      `got ${pinNames.length} pins: [${pinNames.join(', ')}]`
    );

    const schAnalysis = analyzeHierarchicalSchematic(
      schRes.comps,
      schRes.wires,
      'CMOS_INVERTER',
      scmos,
      schRes.subcells
    );
    const hasUnpoweredErc = schAnalysis.ercWarnings.some((w) =>
      /unpowered|floating island/i.test(w.message)
    );
    const hasInternalPinErc = schAnalysis.ercWarnings.some((w) =>
      /X_CNT2_SYNC_1\.N\d+/i.test(w.message)
    );
    const hasSplitPowerNet = schAnalysis.distinctNets.some((n) => /^(VDD|GND)_\d+$/i.test(n));
    check(
      'Schematic From Layout has 0 unpowered floating island ERC warnings',
      !hasUnpoweredErc,
      schAnalysis.ercWarnings.slice(0, 4).map((w) => w.message).join(' | ')
    );
    check(
      'Schematic From Layout has 0 leaked N1..N42 internal pin warnings',
      !hasInternalPinErc,
      schAnalysis.ercWarnings.slice(0, 4).map((w) => w.message).join(' | ')
    );
    check(
      'Schematic From Layout maps VDD#2/GND#2 cleanly to VDD/GND (no VDD_2/GND_2)',
      !hasSplitPowerNet,
      `nets=${schAnalysis.distinctNets.join(',')}`
    );

    // Step B: Wire VDD & GND Metal1 bridges between CMOS_INVERTER and X_CNT2_SYNC_1 in Layout!
    const invVddLbl = chipLabels.find((l) => l.text.toUpperCase() === 'VDD')!;
    const invGndLbl = chipLabels.find((l) => l.text.toUpperCase() === 'GND')!;
    const macroVddLbl = cntMacro.macroDef.labels.find((l) => l.text.toUpperCase() === 'VDD')!;
    const macroGndLbl = cntMacro.macroDef.labels.find((l) => l.text.toUpperCase() === 'GND')!;
    const mvx = origin.x + macroVddLbl.x;
    const mvy = origin.y + macroVddLbl.y;
    const mgx = origin.x + macroGndLbl.x;
    const mgy = origin.y + macroGndLbl.y;
    // Clean L-shaped Metal1 VDD bridge (goes up to mvy in the gap x=origin.x-10..origin.x-6, then right)
    const bridgeX = origin.x - 10;
    chipBoxes.push(
      { id: 'bridge-vdd-h1', layer: 'metal1', x1: invVddLbl.x, y1: invVddLbl.y - 2, x2: bridgeX + 4, y2: invVddLbl.y + 2 },
      { id: 'bridge-vdd-v', layer: 'metal1', x1: bridgeX, y1: Math.min(invVddLbl.y, mvy) - 2, x2: bridgeX + 4, y2: Math.max(invVddLbl.y, mvy) + 2 },
      { id: 'bridge-vdd-h2', layer: 'metal1', x1: bridgeX, y1: mvy - 2, x2: mvx + 2, y2: mvy + 2 },
      // Clean Metal1 GND bridge
      { id: 'bridge-gnd-h1', layer: 'metal1', x1: invGndLbl.x, y1: invGndLbl.y - 2, x2: origin.x - 14 + 4, y2: invGndLbl.y + 2 },
      { id: 'bridge-gnd-v', layer: 'metal1', x1: origin.x - 14, y1: Math.min(invGndLbl.y, mgy) - 2, x2: origin.x - 14 + 4, y2: Math.max(invGndLbl.y, mgy) + 2 },
      { id: 'bridge-gnd-h2', layer: 'metal1', x1: origin.x - 14, y1: mgy - 2, x2: mgx + 2, y2: mgy + 2 }
    );

    const flatWired = flattenHierarchy(chipBoxes, chipLabels, chipInstances, chipLib);
    const extWired = extractLayout(flatWired.boxes, flatWired.labels, scmos);
    check(
      'Wired Mixed-Signal Layout (CMOS_INVERTER + CNT2_SYNC) has 0 DRC errors AND 0 Split-Net warnings',
      extWired.drcViolations.length === 0,
      extWired.drcViolations.slice(0, 5).map((v) => `${v.rule}: ${v.message}`).join(' | ')
    );

    // Step C: Compare Hierarchical Schematic SPICE (.subckt!) vs Wired Mixed-Signal Layout -> LVS PASS!
    const refMosFromHierSch = parseSpiceReferenceNetlist(schAnalysis.spiceText, scmos);
    const lvsHier = runLvsVerification(refMosFromHierSch, extWired, 'en');
    check(
      `Wired Mixed-Signal Layout vs Hierarchical Schematic (.subckt) LVS CLEAN (${lvsHier.matchedMosCount}/${lvsHier.refMosCount} MOS)`,
      lvsHier.status === 'pass' && lvsHier.matchedMosCount === extWired.mosfets.length,
      `status=${lvsHier.status}, matched=${lvsHier.matchedMosCount}/${lvsHier.refMosCount}, layout=${lvsHier.layoutMosCount}`
    );
  }

  // 14. Advanced Place & Route (P&R) Strategies:
  //     - Placement: Topological vs Barycenter vs Simulated Annealing (HPWL optimization)
  //     - Row Floorplan: 1, 2, 4, 6, 8 rows & odd auto rows
  //     - Row Architecture: Standard vs ASIC Flipped Shared-Rail (flipY back-to-back N-Well/VDD sharing)
  //     - Channel Router: Left-Edge Packed vs Dedicated Track-per-Net
  //     - Multi-PDK (SCMOS, Sky130A, GF180MCU) + Constant-Tie Flipped + Hard Macro prOptions persistence
  {
    const cntPreset = RTL_PRESETS.find((p) => p.id === 'counter2_sync')!;
    const cntYosys = await runYosysSynthesis(runYosys, cntPreset.code, { fetchProgress: () => {} });
    const sky130 = TECH_PRESETS.find((t) => /sky130/i.test(t.id)) || TECH_PRESETS[1];
    const gf180 = TECH_PRESETS.find((t) => /gf180/i.test(t.id)) || TECH_PRESETS[2];

    const topo4 = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_TOPO4', {
      engine: 'yosys',
      prOptions: { placement: 'topological', rowCount: 4, rowStyle: 'standard', routing: 'left_edge' },
    });
    const bary4 = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_BARY4', {
      engine: 'yosys',
      prOptions: { placement: 'barycenter', rowCount: 4, rowStyle: 'standard', routing: 'left_edge' },
    });
    const sa4 = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_SA4', {
      engine: 'yosys',
      prOptions: { placement: 'annealing', rowCount: 4, rowStyle: 'standard', routing: 'left_edge' },
    });
    const sa4Flip = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_SA4_FLIP', {
      engine: 'yosys',
      prOptions: { placement: 'annealing', rowCount: 4, rowStyle: 'flipped_shared', routing: 'left_edge' },
    });
    const ded4 = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_DED4', {
      engine: 'yosys',
      prOptions: { placement: 'topological', rowCount: 4, rowStyle: 'standard', routing: 'dedicated' },
    });

    verifyPhysicalDrcLvsGds('P&R Topological (4 rows)', topo4, scmos);
    verifyPhysicalDrcLvsGds('P&R Barycenter (4 rows)', bary4, scmos);
    verifyPhysicalDrcLvsGds('P&R Simulated Annealing (4 rows)', sa4, scmos);
    verifyPhysicalDrcLvsGds('P&R SA + Flipped Shared-Rail (4 rows)', sa4Flip, scmos);
    verifyPhysicalDrcLvsGds('P&R Dedicated Track Router (4 rows)', ded4, scmos);

    check(
      `Simulated Annealing reduces HPWL vs Topological (${sa4.stats.hpwlLambda}λ < ${topo4.stats.hpwlLambda}λ)`,
      sa4.stats.hpwlLambda < topo4.stats.hpwlLambda,
      `sa=${sa4.stats.hpwlLambda}λ, bary=${bary4.stats.hpwlLambda}λ, topo=${topo4.stats.hpwlLambda}λ`
    );
    check(
      `Flipped Shared-Rail places alternating flipY rows (${sa4Flip.instances.filter((i) => i.flipY).length} flipped / ${sa4Flip.instances.length} total)`,
      sa4Flip.instances.some((i) => i.flipY === true) && sa4Flip.instances.some((i) => !i.flipY)
    );
    check(
      `Flipped Shared-Rail saves vertical height & die area vs Standard (${sa4Flip.stats.totalHeightLambda}λ vs ${sa4.stats.totalHeightLambda}λ)`,
      sa4Flip.stats.totalHeightLambda < sa4.stats.totalHeightLambda &&
        sa4Flip.stats.dieAreaUm2 < sa4.stats.dieAreaUm2,
      `flip=${sa4Flip.stats.totalHeightLambda}λ (${sa4Flip.stats.dieAreaUm2}µm²), std=${sa4.stats.totalHeightLambda}λ (${sa4.stats.dieAreaUm2}µm²)`
    );
    check(
      `Left-Edge packs fewer M2 tracks than Dedicated (${topo4.stats.totalTrackCount} <= ${ded4.stats.totalTrackCount})`,
      topo4.stats.totalTrackCount < ded4.stats.totalTrackCount,
      `left_edge=${topo4.stats.totalTrackCount}, dedicated=${ded4.stats.totalTrackCount}`
    );

    // Odd row count (auto -> 3 rows on 24-gate counter) + 2 rows + 6 rows in Flipped Shared-Rail mode
    const autoFlip = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_AUTO_FLIP', {
      engine: 'yosys',
      prOptions: { placement: 'annealing', rowCount: 'auto', rowStyle: 'flipped_shared', routing: 'left_edge' },
    });
    const rows2Flip = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_2R_FLIP', {
      engine: 'yosys',
      prOptions: { placement: 'barycenter', rowCount: 2, rowStyle: 'flipped_shared', routing: 'left_edge' },
    });
    const rows6Flip = placeAndRouteSynthNetlist(cntYosys, scmos, 'CNT2_6R_FLIP', {
      engine: 'yosys',
      prOptions: { placement: 'annealing', rowCount: 6, rowStyle: 'flipped_shared', routing: 'left_edge' },
    });
    verifyPhysicalDrcLvsGds('P&R Flipped Shared-Rail (Auto/Odd rows)', autoFlip, scmos);
    verifyPhysicalDrcLvsGds('P&R Flipped Shared-Rail (2 rows)', rows2Flip, scmos);
    verifyPhysicalDrcLvsGds('P&R Flipped Shared-Rail (6 rows)', rows6Flip, scmos);

    // Multi-PDK verification for Flipped Shared-Rail + Annealing (Sky130A + GF180MCU)
    if (sky130) {
      verifyPhysicalDrcLvsGds(
        'P&R SA + Flipped Shared-Rail (Sky130A)',
        placeAndRouteSynthNetlist(cntYosys, sky130, 'CNT2_SKY_FLIP', {
          engine: 'yosys',
          prOptions: { placement: 'annealing', rowCount: 4, rowStyle: 'flipped_shared', routing: 'left_edge' },
        }),
        sky130
      );
    }
    if (gf180) {
      verifyPhysicalDrcLvsGds(
        'P&R SA + Flipped Shared-Rail (GF180MCU)',
        placeAndRouteSynthNetlist(cntYosys, gf180, 'CNT2_GF_FLIP', {
          engine: 'yosys',
          prOptions: { placement: 'annealing', rowCount: 4, rowStyle: 'flipped_shared', routing: 'left_edge' },
        }),
        gf180
      );
    }

    // Constant-tie VDD/GND circuit in Flipped Shared-Rail 2-row mode
    const constCode = `
      module const_flip(input a, input b, output [1:0] k, output y);
        assign k = 2'b10;
        assign y = a ^ b;
      endmodule
    `;
    const constYosys = await runYosysSynthesis(runYosys, constCode, { fetchProgress: () => {} });
    const constFlip = placeAndRouteSynthNetlist(constYosys, scmos, 'CONST_FLIP', {
      engine: 'yosys',
      prOptions: { placement: 'annealing', rowCount: 2, rowStyle: 'flipped_shared', routing: 'left_edge' },
    });
    verifyPhysicalDrcLvsGds('Constant Ties + Flipped Shared-Rail (2 rows)', constFlip, scmos);

    // Hard Macro packaging with Annealing + Flipped Shared-Rail preserves (0,0) anchor, prOptions & 0 DRC
    const macroFlip = buildRtlMacroCellDefinition(sa4Flip, cntPreset.code);
    const chipLib: Record<string, CellDefinition> = {
      ...(EXAMPLE_CELLS[0].cellLibrary || {}),
      ...macroFlip.dependencyLibrary,
      [macroFlip.macroDef.id]: macroFlip.macroDef,
    };
    const mLocal = computeCellLocalBounds(macroFlip.macroDef, chipLib);
    check(
      'Flipped Shared-Rail Hard Macro anchored at local (0, 0) and persists prOptions',
      mLocal.x1 === 0 &&
        mLocal.y1 === 0 &&
        macroFlip.macroDef.rtlMeta?.prOptions?.placement === 'annealing' &&
        macroFlip.macroDef.rtlMeta?.prOptions?.rowStyle === 'flipped_shared' &&
        macroFlip.macroDef.rtlMeta?.prOptions?.rowCount === 4,
      `bounds=(${mLocal.x1},${mLocal.y1})..(${mLocal.x2},${mLocal.y2}), pr=${JSON.stringify(macroFlip.macroDef.rtlMeta?.prOptions)}`
    );
    const invBoxes = EXAMPLE_CELLS[0].boxes.map((b) => ({ ...b }));
    const invLabels = EXAMPLE_CELLS[0].labels.map((l) => ({ ...l }));
    const flipOrigin = computeNonOverlappingMacroOrigin(invBoxes, [], chipLib, 24);
    const flatMacroFlip = flattenHierarchy(
      invBoxes,
      invLabels,
      [
        {
          id: 'inst-flip-1',
          cellId: macroFlip.macroDef.id,
          name: 'X_CNT2_FLIP_1',
          x: flipOrigin.x,
          y: flipOrigin.y,
          flipX: false,
          flipY: false,
          rot90: 0,
          labelMode: 'prefix',
        },
      ],
      chipLib
    );
    const extMacroFlip = extractLayout(flatMacroFlip.boxes, flatMacroFlip.labels, scmos);
    const drcMacroFlip = extMacroFlip.drcViolations.filter((v) => v.severity === 'error');
    check(
      'Mixed-Signal Chip with Flipped Shared-Rail Hard Macro has 0 DRC errors',
      drcMacroFlip.length === 0,
      drcMacroFlip.slice(0, 4).map((v) => `${v.rule}: ${v.message}`).join('; ')
    );
  }

  // 15. Flagship BILGI-CPU4 (1,088-MOSFET Harvard RISC CPU) + Assembly -> Real BSIM4.8 SPICE PWL Execution!
  {
    const cpuPreset = RTL_PRESETS.find((p) => p.id === 'bilgi_cpu4');
    check('RTL_PRESETS includes flagship bilgi_cpu4 preset', Boolean(cpuPreset));
    if (cpuPreset) {
      const sky130 = TECH_PRESETS.find((t) => /sky130/i.test(t.id)) || TECH_PRESETS[0];
      const cpuYosys = await runYosysSynthesis(runYosys, cpuPreset.code, { fetchProgress: () => {} });
      check(
        `BILGI-CPU4 fits 300-cell physical cap (${cpuYosys.gates.length} gates, ${cpuYosys.statSummary.sequentialCellCount} DFFs)`,
        cpuYosys.gates.length >= 200 && cpuYosys.gates.length <= 300
      );

      const cpuTopo = placeAndRouteSynthNetlist(cpuYosys, sky130, 'BILGI_CPU4', {
        engine: 'yosys',
        prOptions: { placement: 'topological', rowCount: 8, rowStyle: 'standard', routing: 'left_edge' },
      });
      const cpuSaFlip = placeAndRouteSynthNetlist(cpuYosys, sky130, 'BILGI_CPU4', {
        engine: 'yosys',
        prOptions: { placement: 'annealing', rowCount: 8, rowStyle: 'flipped_shared', routing: 'left_edge' },
      });
      check(
        `BILGI-CPU4 Annealing + Flipped Rail reduces HPWL & Area (${cpuSaFlip.stats.hpwlLambda}λ < ${cpuTopo.stats.hpwlLambda}λ)`,
        cpuSaFlip.stats.hpwlLambda < cpuTopo.stats.hpwlLambda &&
          cpuSaFlip.stats.dieAreaUm2 < cpuTopo.stats.dieAreaUm2
      );

      const flatCpu = flattenHierarchy(
        cpuSaFlip.boxes,
        cpuSaFlip.labels,
        cpuSaFlip.instances,
        cpuSaFlip.cellLibrary
      );
      const extCpu = extractLayout(flatCpu.boxes, flatCpu.labels, sky130);
      const drcCpu = extCpu.drcViolations.filter((v) => v.severity === 'error');
      check(
        `BILGI-CPU4 (8-row Flipped Shared-Rail, ${extCpu.mosfets.length} MOS): 0 DRC errors`,
        drcCpu.length === 0,
        drcCpu.slice(0, 4).map((v) => `${v.rule}: ${v.message}`).join('; ')
      );
      const refCpu = parseSpiceReferenceNetlist(cpuSaFlip.goldenSpiceNetlist, sky130);
      const lvsCpu = runLvsVerification(refCpu, extCpu, 'en');
      check(
        `BILGI-CPU4 LVS CLEAN (${lvsCpu.matchedMosCount}/${lvsCpu.refMosCount} MOS)`,
        lvsCpu.status === 'pass' && lvsCpu.matchedMosCount === extCpu.mosfets.length
      );

      // Verify clean port classification (zero N_Y* noise in outputNets) + Bus grouping + Assembly PWL compiler
      const clsCpu = classifyCircuitNets(extCpu.mosfets, extCpu.nets);
      check(
        'classifyCircuitNets excludes internal N_Y* nets from CPU outputNets',
        !clsCpu.outputNets.some((n) => /^N_Y\d+$/i.test(n)) &&
          clsCpu.outputNets.includes('ACC_0') &&
          clsCpu.outputNets.includes('PC_0') &&
          clsCpu.outputNets.includes('REG_B_0')
      );
      check('isBilgiCpu4Interface detects BILGI-CPU4 buses', isBilgiCpu4Interface(clsCpu.inputNets, clsCpu.outputNets));
      const starter = generateDefaultVectorProgram(clsCpu.inputNets, clsCpu.outputNets);
      check('Default starter program is BILGI-CPU4 Assembly @ 8ns', starter.isCpuAsm && starter.cyclePeriodNs === 8.0);

      // Test universal bus assignment syntax + invalid syntax rejection
      const busTest = compileDigitalVectorProgram(
        'RST=1 INSTR=0x00\nRST=0 INSTR=0b000_0101',
        clsCpu.inputNets,
        clsCpu.outputNets,
        { vdd: 1.8, cyclePeriodNs: 8.0 }
      );
      check('Universal BUS=VAL vector compiler parses hex & binary cleanly', busTest.errors.length === 0 && busTest.cycles.length === 2);
      const badTest = compileDigitalVectorProgram('BOGUS_PIN=1', clsCpu.inputNets, clsCpu.outputNets, { vdd: 1.8 });
      check('Vector compiler rejects unknown pin cleanly', badTest.errors.length > 0);
      const buses = groupSignalBuses(clsCpu.inputNets, clsCpu.outputNets);
      check('groupSignalBuses reconstructs INSTR[6:0], ACC[3:0], REG_B[3:0], PC[2:0]', buses.some((b) => b.name === 'INSTR' && b.width === 7) && buses.some((b) => b.name === 'ACC' && b.width === 4));

      // Execute ALL 7 Assembly instructions on REAL ngspice-46 BSIM4.8.2 (1,088 MOSFETs!)
      const compiledAsm = compileDigitalVectorProgram(
        BILGI_CPU4_DEFAULT_ASM,
        clsCpu.inputNets,
        clsCpu.outputNets,
        { vdd: 1.8, cyclePeriodNs: 8.0, edgePs: 40 }
      );
      check('BILGI-CPU4 7-instruction Assembly compiles with 0 errors', compiledAsm.errors.length === 0 && compiledAsm.cycles.length === 7);

      const tranCpu = await runNgspiceTransient(ngspiceFactory as unknown as NgspiceFactory, {
        mosfets: extCpu.mosfets,
        nets: extCpu.nets,
        passives: extCpu.passives,
        tech: sky130,
        config: {
          durationNs: compiledAsm.totalDurationNs,
          tStartNs: 0,
          stepPs: 200,
          basePeriodNs: 8.0,
          riseTimePs: 40,
          loadCapFf: 15,
          supplyVdd: 1.8,
          integrationMethod: 'trapezoidal',
          pinStimuli: compiledAsm.pinStimuli,
        },
      });
      const trace = sampleCycleExecutionTrace(
        compiledAsm.cycles,
        tranCpu.points,
        1.8,
        clsCpu.inputNets,
        clsCpu.outputNets
      );
      const busVal = (cycIdx: number, busName: string) =>
        trace[cycIdx]?.outputs.find((o) => o.name === busName)?.value ?? -1;

      check('BSIM4 Silicon C0 [RST  ]: PC=0, ACC=0, REG_B=0, ZF=1', busVal(0, 'PC') === 0 && busVal(0, 'ACC') === 0 && busVal(0, 'REG_B') === 0 && busVal(0, 'ZF') === 1);
      check('BSIM4 Silicon C1 [LDI 5]: PC=1, ACC=5, REG_B=0', busVal(1, 'PC') === 1 && busVal(1, 'ACC') === 5 && busVal(1, 'REG_B') === 0);
      check('BSIM4 Silicon C2 [MOVB ]: PC=2, ACC=5, REG_B=5', busVal(2, 'PC') === 2 && busVal(2, 'ACC') === 5 && busVal(2, 'REG_B') === 5);
      check('BSIM4 Silicon C3 [LDI 3]: PC=3, ACC=3, REG_B=5', busVal(3, 'PC') === 3 && busVal(3, 'ACC') === 3 && busVal(3, 'REG_B') === 5);
      check('BSIM4 Silicon C4 [ADD  ]: PC=4, ACC=8 (3+5), REG_B=5', busVal(4, 'PC') === 4 && busVal(4, 'ACC') === 8 && busVal(4, 'REG_B') === 5);
      check('BSIM4 Silicon C5 [SUB  ]: PC=5, ACC=3 (8-5), REG_B=5', busVal(5, 'PC') === 5 && busVal(5, 'ACC') === 3 && busVal(5, 'REG_B') === 5);
      check('BSIM4 Silicon C6 [XOR  ]: PC=6, ACC=6 (3^5), REG_B=5', busVal(6, 'PC') === 6 && busVal(6, 'ACC') === 6 && busVal(6, 'REG_B') === 5);

      // 16. Over-the-Cell Multi-Layer Manhattan Router (M2-M5 HVHV) + PDK Metal-Stack Awareness + BSIM4 Parity!
      const gf180 = TECH_PRESETS.find((t) => t.id === 'gf180mcu_pdk')!;
      const ihp130 = TECH_PRESETS.find((t) => t.id === 'ihp_sg13g2')!;
      const scmos350 = TECH_PRESETS.find((t) => t.id === 'scmos350_edu')!;
      const scmos500 = TECH_PRESETS.find((t) => t.id === 'scmos500_edu')!;

      const cpuOtcStd = placeAndRouteSynthNetlist(cpuYosys, sky130, 'BILGI_CPU4_OTC_STD', {
        engine: 'yosys',
        prOptions: { placement: 'topological', rowCount: 'auto', rowStyle: 'standard', routing: 'over_the_cell' },
      });
      const cpuOtcFlip = placeAndRouteSynthNetlist(cpuYosys, sky130, 'BILGI_CPU4_OTC_FLIP', {
        engine: 'yosys',
        prOptions: { placement: 'annealing', rowCount: 'auto', rowStyle: 'flipped_shared', routing: 'over_the_cell' },
      });
      const cpuAutoBase = placeAndRouteSynthNetlist(cpuYosys, sky130, 'BILGI_CPU4_BASE', {
        engine: 'yosys',
        prOptions: { placement: 'topological', rowCount: 'auto', rowStyle: 'standard', routing: 'left_edge' },
      });

      check(
        `OTC M2-M5 shrinks BILGI-CPU4 die area by >70% & HPWL by >50% (${cpuOtcFlip.stats.dieAreaUm2} vs ${cpuAutoBase.stats.dieAreaUm2} µm²)`,
        cpuOtcFlip.stats.dieAreaUm2 < cpuAutoBase.stats.dieAreaUm2 * 0.3 &&
          cpuOtcFlip.stats.hpwlLambda < cpuAutoBase.stats.hpwlLambda * 0.5 &&
          cpuOtcStd.stats.dieAreaUm2 < cpuAutoBase.stats.dieAreaUm2 * 0.4,
        `otcFlip=${cpuOtcFlip.stats.dieAreaUm2}µm² (${cpuOtcFlip.stats.hpwlLambda}λ), otcStd=${cpuOtcStd.stats.dieAreaUm2}µm², base=${cpuAutoBase.stats.dieAreaUm2}µm² (${cpuAutoBase.stats.hpwlLambda}λ)`
      );
      check(
        'OTC M2-M5 emits real metal4, via3, metal5, via4 Manhattan geometry',
        cpuOtcFlip.stats.effectiveMaxMetal === 5 &&
          (cpuOtcFlip.stats.m4TrackCount ?? 0) > 20 &&
          (cpuOtcFlip.stats.m5ColumnCount ?? 0) > 20 &&
          cpuOtcFlip.boxes.some((b) => b.layer === 'metal4') &&
          cpuOtcFlip.boxes.some((b) => b.layer === 'via3') &&
          cpuOtcFlip.boxes.some((b) => b.layer === 'metal5') &&
          cpuOtcFlip.boxes.some((b) => b.layer === 'via4')
      );

      for (const [tag, res, techObj] of [
        ['BILGI-CPU4 OTC-M5 Standard (Sky130 5M)', cpuOtcStd, sky130],
        ['BILGI-CPU4 OTC-M5 Annealing+Flipped (Sky130 5M)', cpuOtcFlip, sky130],
        [
          'BILGI-CPU4 OTC-M5 (GF180MCU 5M)',
          placeAndRouteSynthNetlist(cpuYosys, gf180, 'CPU_GF_OTC', {
            engine: 'yosys',
            prOptions: { placement: 'annealing', rowCount: 'auto', rowStyle: 'flipped_shared', routing: 'over_the_cell' },
          }),
          gf180,
        ],
        [
          'BILGI-CPU4 OTC-M5 (IHP SG13G2 6M)',
          placeAndRouteSynthNetlist(cpuYosys, ihp130, 'CPU_IHP_OTC', {
            engine: 'yosys',
            prOptions: { placement: 'annealing', rowCount: 'auto', rowStyle: 'flipped_shared', routing: 'over_the_cell' },
          }),
          ihp130,
        ],
      ] as const) {
        const flat = flattenHierarchy(res.boxes, res.labels, res.instances, res.cellLibrary);
        const ext = extractLayout(flat.boxes, flat.labels, techObj);
        const ref = parseSpiceReferenceNetlist(res.goldenSpiceNetlist, techObj);
        const lvs = runLvsVerification(ref, ext, 'en');
        const gds = exportGdsFile(res.topCellName, res.boxes, res.labels, techObj, res.instances, res.cellLibrary);
        check(
          `${tag}: 0 DRC, 0 false MIM passives, LVS Clean (${lvs.matchedMosCount}/${lvs.refMosCount}), GDSII OK`,
          ext.drcViolations.length === 0 &&
            ext.passives.length === 0 &&
            lvs.status === 'pass' &&
            lvs.matchedMosCount === ext.mosfets.length &&
            gds.bytes.length > 1000,
          `drc=${ext.drcViolations.length}, passives=${ext.passives.length}, lvs=${lvs.status}(${lvs.matchedMosCount}/${lvs.refMosCount})`
        );
      }

      // PDK-Aware Metal Stack Capping: 4M PDK uses M1-M4 (zero M5), 3M PDK caps to M1-M3 (zero M4/M5) -> 0 DRC!
      const cpuOtc4m = placeAndRouteSynthNetlist(cpuYosys, scmos350, 'CPU_350_OTC4M', {
        engine: 'yosys',
        prOptions: { placement: 'annealing', rowCount: 'auto', rowStyle: 'flipped_shared', routing: 'over_the_cell' },
      });
      const flat4m = flattenHierarchy(cpuOtc4m.boxes, cpuOtc4m.labels, cpuOtc4m.instances, cpuOtc4m.cellLibrary);
      const ext4m = extractLayout(flat4m.boxes, flat4m.labels, scmos350);
      const lvs4m = runLvsVerification(parseSpiceReferenceNetlist(cpuOtc4m.goldenSpiceNetlist, scmos350), ext4m, 'en');
      check(
        '4M PDK (SCMOS 350nm): OTC adapts to M1-M4 (zero M5/Via4), 0 DRC, 0 false MIM, LVS Clean',
        cpuOtc4m.stats.effectiveMaxMetal === 4 &&
          cpuOtc4m.boxes.some((b) => b.layer === 'metal4') &&
          !cpuOtc4m.boxes.some((b) => b.layer === 'metal5' || b.layer === 'via4') &&
          ext4m.drcViolations.length === 0 &&
          ext4m.passives.length === 0 &&
          lvs4m.status === 'pass'
      );

      const cpuOtc3m = placeAndRouteSynthNetlist(cpuYosys, scmos500, 'CPU_500_OTC3M', {
        engine: 'yosys',
        prOptions: { placement: 'annealing', rowCount: 'auto', rowStyle: 'flipped_shared', routing: 'over_the_cell' },
      });
      const flat3m = flattenHierarchy(cpuOtc3m.boxes, cpuOtc3m.labels, cpuOtc3m.instances, cpuOtc3m.cellLibrary);
      const ext3m = extractLayout(flat3m.boxes, flat3m.labels, scmos500);
      const lvs3m = runLvsVerification(parseSpiceReferenceNetlist(cpuOtc3m.goldenSpiceNetlist, scmos500), ext3m, 'en');
      check(
        '3M PDK (SCMOS 500nm): OTC gracefully caps to M1-M3 (zero M4/M5), 0 DRC, LVS Clean',
        cpuOtc3m.stats.effectiveMaxMetal === 3 &&
          !cpuOtc3m.boxes.some((b) => b.layer === 'metal4' || b.layer === 'metal5') &&
          ext3m.drcViolations.length === 0 &&
          lvs3m.status === 'pass'
      );

      // Constant-tie VDD/GND circuit + Hard Macro packaging in OTC M2-M5 mode
      const constOtcCode = `
        module const_otc(input a, input b, output [1:0] k, output y);
          assign k = 2'b10;
          assign y = a ^ b;
        endmodule
      `;
      const constOtcYosys = await runYosysSynthesis(runYosys, constOtcCode, { fetchProgress: () => {} });
      const constOtcRes = placeAndRouteSynthNetlist(constOtcYosys, sky130, 'CONST_OTC', {
        engine: 'yosys',
        prOptions: { placement: 'annealing', rowCount: 2, rowStyle: 'flipped_shared', routing: 'over_the_cell' },
      });
      verifyPhysicalDrcLvsGds('Constant Ties + OTC M2-M5 (Sky130 5M)', constOtcRes, sky130);
      const constOtcMacro = buildRtlMacroCellDefinition(constOtcRes, constOtcCode);
      check(
        'OTC M2-M5 Hard Macro persists prOptions.routing === over_the_cell',
        constOtcMacro.macroDef.rtlMeta?.prOptions?.routing === 'over_the_cell'
      );

      // Design Report (.md & .html) includes Manhattan OTC M2-M5 & Coupling educational note (EN & TR)
      const mdEn = buildRtlDesignReportMarkdown({ result: cpuOtcFlip, tech: sky130, sourceVerilog: cpuPreset.code, lang: 'en' });
      const htmlTr = buildRtlDesignReportHtml({ result: cpuOtcFlip, tech: sky130, sourceVerilog: cpuPreset.code, lang: 'tr' });
      check(
        'RTL Design Report (EN .md & TR .html) includes Manhattan M2-M5 & Coupling Trade-Off note',
        mdEn.includes('Over-the-Cell Manhattan (M2–M5') &&
          mdEn.includes('Manhattan Routing & Inter-Layer Coupling') &&
          htmlTr.includes('Hücre Üstü Manhattan (M2–M5') &&
          htmlTr.includes('Manhattan Yönlendirme ve Kuplaj Dengesi')
      );

      // REAL ngspice-46 BSIM4.8.2 7-instruction Assembly execution on the 5-Metal OTC M2-M5 BILGI-CPU4!
      const flatCpuOtc = flattenHierarchy(
        cpuOtcFlip.boxes,
        cpuOtcFlip.labels,
        cpuOtcFlip.instances,
        cpuOtcFlip.cellLibrary
      );
      const extCpuOtc = extractLayout(flatCpuOtc.boxes, flatCpuOtc.labels, sky130);
      const clsCpuOtc = classifyCircuitNets(extCpuOtc.mosfets, extCpuOtc.nets);
      const compiledAsmOtc = compileDigitalVectorProgram(
        BILGI_CPU4_DEFAULT_ASM,
        clsCpuOtc.inputNets,
        clsCpuOtc.outputNets,
        { vdd: 1.8, cyclePeriodNs: 8.0, edgePs: 40 }
      );
      const tranCpuOtc = await runNgspiceTransient(ngspiceFactory as unknown as NgspiceFactory, {
        mosfets: extCpuOtc.mosfets,
        nets: extCpuOtc.nets,
        passives: extCpuOtc.passives,
        tech: sky130,
        config: {
          durationNs: compiledAsmOtc.totalDurationNs,
          tStartNs: 0,
          stepPs: 200,
          basePeriodNs: 8.0,
          riseTimePs: 40,
          loadCapFf: 15,
          supplyVdd: 1.8,
          integrationMethod: 'trapezoidal',
          pinStimuli: compiledAsmOtc.pinStimuli,
        },
      });
      const traceOtc = sampleCycleExecutionTrace(
        compiledAsmOtc.cycles,
        tranCpuOtc.points,
        1.8,
        clsCpuOtc.inputNets,
        clsCpuOtc.outputNets
      );
      const otcBus = (cycIdx: number, busName: string) =>
        traceOtc[cycIdx]?.outputs.find((o) => o.name === busName)?.value ?? -1;
      check(
        'BSIM4.8 Silicon OTC M2-M5 (1,088 MOS): ALL 7 Assembly cycles bit-exact (ACC=0,5,5,3,8,3,6)',
        otcBus(0, 'ACC') === 0 &&
          otcBus(0, 'ZF') === 1 &&
          otcBus(1, 'ACC') === 5 &&
          otcBus(2, 'REG_B') === 5 &&
          otcBus(3, 'ACC') === 3 &&
          otcBus(4, 'ACC') === 8 &&
          otcBus(5, 'ACC') === 3 &&
          otcBus(6, 'ACC') === 6
      );
    }
  }

  // ---- PRE-SYNTHESIS NON-SYNTHESIZABLE VERILOG SANITIZER & REAL YOSYS TEST ----
  {
    const sky130 = TECH_PRESETS[0];
    const messyVerilog = `
\`timescale 1ns/1ps
module adder_with_prints #(parameter W = 2) (
  input wire [W-1:0] a,
  input wire [W-1:0] b,
  output reg [W:0] sum
);
  // Comment mentioning $display and initial must NOT trigger false positives
  initial begin
    $display("Booting simulation with #5 and end inside string");
  end

  always @(*) begin
    sum = #5 a + b;
    if (a == 2'b11)
      $display("a is max: %d", a);
  end
endmodule

module tb_adder;
  reg [1:0] a;
  reg [1:0] b;
  wire [2:0] sum;
  always #5 a = ~a;
  initial begin
    a = 0; b = 1;
    $monitor("sum=%d", sum);
    #20 $finish;
  end
endmodule
`;
    const san = sanitizeVerilogForSynthesis(messyVerilog, { autoStrip: true });
    check(
      'Sanitizer detects DUT module & strips 0-port testbench, $display, initial, #delay, timescale while keeping #(parameter W = 2)',
      san.detectedDutModule === 'adder_with_prints' &&
        san.strippedTestbenches.includes('tb_adder') &&
        san.ignoredCount >= 4 &&
        san.sanitizedVerilog.includes('#(parameter W = 2)') &&
        !san.sanitizedVerilog.includes('tb_adder')
    );

    const synthMessy = await runYosysSynthesis(runYosys, messyVerilog, { autoSanitize: true });
    const prMessy = placeAndRouteSynthNetlist(synthMessy, sky130, 'ADDER_WITH_PRINTS', {
      engine: 'yosys',
      yosysVersion: synthMessy.yosysVersion,
    });
    const flatMessy = flattenHierarchy(prMessy.boxes, prMessy.labels, prMessy.instances, prMessy.cellLibrary);
    const extMessy = extractLayout(flatMessy.boxes, flatMessy.labels, sky130, 'en');
    const lvsMessy = runLvsVerification(
      parseSpiceReferenceNetlist(prMessy.goldenSpiceNetlist, sky130),
      extMessy,
      'en',
      15,
      [],
      flatMessy.boxes,
      flatMessy.labels
    );
    check(
      'Real Yosys WASM synthesizes messy Verilog ($display + initial + #5 + tb_adder) into 0 DRC & LVS Clean CMOS silicon!',
      synthMessy.gates.length >= 6 &&
        extMessy.drcViolations.length === 0 &&
        lvsMessy.status === 'pass'
    );

    const hardWarnVerilog = `
module bad_hw(input clk, output reg y);
  real gain;
  always @(posedge clk) begin
    while (clk) y <= ~y;
  end
endmodule
`;
    const hardSan = sanitizeVerilogForSynthesis(hardWarnVerilog, { autoStrip: true });
    check(
      'Sanitizer emits explicit warnings for non-synthesizable real & while keywords',
      hardSan.warningCount >= 2 &&
        hardSan.notices.some((n) => n.snippet === 'real') &&
        hardSan.notices.some((n) => n.snippet === 'while')
    );
  }

  // ---- MULTI-FILE VERILOG & `include SYNTHESIS TESTS (REAL YOSYS WASM) ----
  {
    const sky130 = TECH_PRESETS[0];

    // 1. Comment-aware `include extraction & missing-include detection
    const commentedInc = `
// \`include "commented_out.v"
/* \`include "block_commented.v" */
\`include "defs.vh"
\`include "rtl/alu.v"
module top(input a, output y);
  assign y = a;
endmodule
`;
    const refs = extractVerilogIncludes(commentedInc, 'top.v');
    check(
      'extractVerilogIncludes ignores // and /* */ comments and extracts active `include directives with line numbers',
      refs.length === 2 &&
        refs[0].includePath === 'defs.vh' &&
        refs[0].line === 4 &&
        refs[1].includePath === 'rtl/alu.v' &&
        refs[1].line === 5,
      JSON.stringify(refs)
    );
    check(
      'extractMissingIncludeFromYosysError parses Yosys include error filenames',
      extractMissingIncludeFromYosysError("ERROR: Can't open include file `alu.v'!") === 'alu.v'
    );

    const missingAnalysis = analyzeMultiFileVerilogProject([
      { name: 'top.v', content: commentedInc },
    ]);
    check(
      'analyzeMultiFileVerilogProject reports missing `include files (defs.vh, rtl/alu.v)',
      missingAnalysis.missingIncludes.length === 2 &&
        missingAnalysis.missingIncludes[0].normalizedPath === 'defs.vh' &&
        missingAnalysis.missingIncludes[1].normalizedPath === 'rtl/alu.v'
    );

    // 2. Built-in Multi-File ALU preset (top.v + `include "defs.vh" + `include "alu.v")
    const mfPreset = RTL_PRESETS.find((p) => p.id === 'multifile_alu2');
    check('RTL_PRESETS includes multifile_alu2 preset with 3 files', Boolean(mfPreset?.files?.length === 3));
    if (mfPreset?.files) {
      const mfAnalysis = analyzeMultiFileVerilogProject(mfPreset.files, { autoStrip: true });
      check(
        'Multi-File ALU excludes `include-d alu.v & defs.vh from read_verilog entryFiles (prevents re-definition)',
        mfAnalysis.missingIncludes.length === 0 &&
          mfAnalysis.entryFiles.length === 1 &&
          mfAnalysis.entryFiles[0] === 'top.v' &&
          mfAnalysis.includedFiles.includes('alu.v') &&
          mfAnalysis.includedFiles.includes('defs.vh') &&
          mfAnalysis.detectedTopModule === 'alu2_top',
        `entry=${mfAnalysis.entryFiles.join(',')}, inc=${mfAnalysis.includedFiles.join(',')}, top=${mfAnalysis.detectedTopModule}`
      );

      const mfSynth = await runYosysSynthesis(runYosys, mfPreset.code, {
        files: mfPreset.files,
        autoSanitize: true,
        fetchProgress: () => {},
      });
      check(
        'Real Yosys WASM synthesizes Multi-File ALU (`include defs.vh + alu.v) with expected I/O ports',
        mfSynth.gates.length >= 12 &&
          mfSynth.primaryInputs.includes('A_0') &&
          mfSynth.primaryInputs.includes('OP_1') &&
          mfSynth.primaryOutputs.includes('Y_0') &&
          mfSynth.primaryOutputs.includes('ZF'),
        `gates=${mfSynth.gates.length}, in=${mfSynth.primaryInputs.join(',')}, out=${mfSynth.primaryOutputs.join(',')}`
      );
      const mfLayout = placeAndRouteSynthNetlist(mfSynth, sky130, 'ALU2_TOP', {
        engine: 'yosys',
        yosysVersion: mfSynth.yosysVersion,
      });
      verifyPhysicalDrcLvsGds('Multi-File ALU (`include)', mfLayout, sky130);

      // Bundle round-trip for Macro Re-Spin persistence
      const bundled = serializeVerilogBundle(mfPreset.files);
      const restored = parseVerilogBundle(bundled);
      check(
        'serializeVerilogBundle / parseVerilogBundle round-trips all 3 Verilog files losslessly',
        restored.length === 3 &&
          restored.every(
            (r, idx) =>
              r.name === mfPreset.files![idx].name &&
              r.content.trim() === mfPreset.files![idx].content.trim()
          )
      );
    }

    // 3. Subdirectory `include "rtl/sub_xor.v" resolved against flat uploaded "sub_xor.v" via basename alias
    const aliasFiles = [
      {
        name: 'top_alias.v',
        content: `
\`include "rtl/sub_xor.v"
module top_alias(input wire [1:0] x, input wire [1:0] y, output wire [1:0] z);
  sub_xor u0(.a(x[0]), .b(y[0]), .q(z[0]));
  sub_xor u1(.a(x[1]), .b(y[1]), .q(z[1]));
endmodule
`,
      },
      {
        name: 'sub_xor.v',
        content: `
module sub_xor(input wire a, input wire b, output wire q);
  assign q = a ^ b;
endmodule
`,
      },
    ];
    const aliasSynth = await runYosysSynthesis(runYosys, aliasFiles[0].content, {
      files: aliasFiles,
      autoSanitize: true,
      fetchProgress: () => {},
    });
    check(
      'Real Yosys WASM resolves `include "rtl/sub_xor.v" against flat uploaded sub_xor.v via virtual path alias',
      aliasSynth.gates.length >= 6 &&
        aliasSynth.primaryOutputs.includes('Z_0') &&
        aliasSynth.primaryOutputs.includes('Z_1')
    );

    // 4. Separate-file multi-module synthesis WITHOUT `include + standalone 0-port testbench auto-skipped
    const sepFiles = [
      {
        name: 'tb_top.v',
        content: `
\`include "add2_sub.v"
module tb_top;
  reg [1:0] a, b;
  wire [2:0] s;
  initial begin
    $display("running testbench");
    #10 $finish;
  end
endmodule
`,
      },
      {
        name: 'add2_sub.v',
        content: `
module add2_sub(input wire [1:0] a, input wire [1:0] b, output wire [2:0] s);
  assign s = a + b;
endmodule
`,
      },
      {
        name: 'chip_top.v',
        content: `
module chip_top(input wire [1:0] in_a, input wire [1:0] in_b, output wire [2:0] out_s, output wire nz);
  add2_sub u_add(.a(in_a), .b(in_b), .s(out_s));
  assign nz = |out_s;
endmodule
`,
      },
    ];
    const sepAnalysis = analyzeMultiFileVerilogProject(sepFiles, { autoStrip: true });
    check(
      'Separate multi-file project skips standalone tb_top.v without hiding add2_sub.v and detects chip_top',
      sepAnalysis.skippedTestbenchFiles.includes('tb_top.v') &&
        sepAnalysis.entryFiles.includes('add2_sub.v') &&
        sepAnalysis.entryFiles.includes('chip_top.v') &&
        !sepAnalysis.entryFiles.includes('tb_top.v') &&
        sepAnalysis.detectedTopModule === 'chip_top',
      `skipped=${sepAnalysis.skippedTestbenchFiles.join(',')}, entry=${sepAnalysis.entryFiles.join(',')}, top=${sepAnalysis.detectedTopModule}`
    );
    const sepSynth = await runYosysSynthesis(runYosys, sepFiles[2].content, {
      files: sepFiles,
      autoSanitize: true,
      fetchProgress: () => {},
    });
    const sepLayout = placeAndRouteSynthNetlist(sepSynth, sky130, 'CHIP_TOP', {
      engine: 'yosys',
      yosysVersion: sepSynth.yosysVersion,
    });
    verifyPhysicalDrcLvsGds('Multi-File Separate Modules + Auto-Skipped TB', sepLayout, sky130);

    // 5. Real-world GitHub quirks:
    //    (a) 0-port testbench with `task check; input ...; endtask` is still recognized & skipped!
    //    (b) Separate file with global `define opcodes sorted alphabetically AFTER consumer is auto-hoisted!
    const realWorldFiles = [
      {
        name: 'alu_consumer.v',
        content: `
module alu_consumer(input wire [1:0] a, input wire [1:0] b, input wire op, output wire [1:0] y);
  assign y = (op == \`MY_OP_ADD) ? (a + b) : (a ^ b);
endmodule
`,
      },
      {
        name: 'alu_tb.v',
        content: `
module alu_tb;
  reg [1:0] a, b;
  reg op;
  wire [1:0] y;
  alu_consumer dut(.a(a), .b(b), .op(op), .y(y));
  task check_res;
    input [1:0] expected;
    begin
      if (y !== expected) $display("mismatch");
    end
  endtask
  initial begin
    a = 2'd1; b = 2'd2; op = 1'b0;
    #5 check_res(2'd3);
    $finish;
  end
endmodule
`,
      },
      {
        name: 'z_opcodes.v',
        content: `
\`define MY_OP_ADD 1'b0
module dummy_unused_helper(input wire x, output wire z);
  assign z = ~x;
endmodule
`,
      },
    ];
    const rwAn = analyzeMultiFileVerilogProject(realWorldFiles, { autoStrip: true });
    check(
      'Skips 0-port testbench even when it contains `task ... input ...` and hoists `define provider z_opcodes.v first',
      rwAn.skippedTestbenchFiles.includes('alu_tb.v') &&
        rwAn.entryFiles[0] === 'z_opcodes.v' &&
        rwAn.entryFiles.includes('alu_consumer.v'),
      `skipped=${rwAn.skippedTestbenchFiles.join(',')}, entry=${rwAn.entryFiles.join(',')}`
    );
    const rwSynth = await runYosysSynthesis(runYosys, realWorldFiles[0].content, {
      files: realWorldFiles,
      autoSanitize: true,
      fetchProgress: () => {},
    });
    check(
      'Real Yosys WASM synthesizes cross-file `define project while ignoring task-bearing alu_tb.v',
      rwSynth.gates.length >= 4 && rwSynth.primaryOutputs.includes('Y_0')
    );
  }

  console.log(`\nYosys RTL Synthesis Suite: ${passed} passed, ${failed} failed.`);
  assert.equal(failed, 0, `${failed} Yosys RTL synthesis assertion(s) failed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
