import {
  CellDefinition,
  CellInstance,
  LayoutBox,
  LayoutLabel,
  RtlPlaceAndRouteOptions,
  TechFile,
} from '../types/vlsi';
import { computeInstanceBounds } from './hierarchyEngine';

export type PlacementStrategy = NonNullable<RtlPlaceAndRouteOptions['placement']>;
export type RowCountChoice = NonNullable<RtlPlaceAndRouteOptions['rowCount']>;
export type RowStyle = NonNullable<RtlPlaceAndRouteOptions['rowStyle']>;
export type RoutingStrategy = NonNullable<RtlPlaceAndRouteOptions['routing']>;

export const DEFAULT_PR_OPTIONS: Required<RtlPlaceAndRouteOptions> = {
  placement: 'topological',
  rowCount: 'auto',
  rowStyle: 'standard',
  routing: 'left_edge',
};

export interface SynthGate {
  id: string; // e.g. "U1"
  kind: 'INV' | 'NAND2' | 'NOR2';
  inputs: string[]; // 1 input for INV, 2 for NAND2/NOR2
  output: string;
}

export interface SynthNetlist {
  topCellName: string;
  primaryInputs: string[];
  primaryOutputs: string[];
  gates: SynthGate[];
}

export interface RtlSynthResult {
  topCellName: string;
  primaryInputs: string[];
  primaryOutputs: string[];
  gates: SynthGate[];
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
  goldenSpiceNetlist: string;
  engine: 'builtin' | 'yosys';
  yosysVersion?: string;
  gateLevelVerilog?: string;
  yosysLog?: string;
  sequentialCellCount?: number;
  maxGatesExceeded?: boolean;
  prOptions: Required<RtlPlaceAndRouteOptions>;
  stats: {
    gateCount: number;
    mosfetCount: number;
    netCount: number;
    rowCount: number;
    rowWidthLambda: number;
    totalHeightLambda: number;
    hpwlLambda: number;
    totalTrackCount: number;
    interRowNetCount: number;
    dieAreaUm2: number;
    /** Horizontal M4 tracks used (over-the-cell + stacked M4 channel tracks) */
    m4TrackCount?: number;
    /** Distinct vertical M5 spine columns used directly over the silicon die */
    m5ColumnCount?: number;
    /** Highest metal layer actually utilized by the router (capped by PDK stack) */
    effectiveMaxMetal?: 3 | 4 | 5;
  };
}

export interface RtlPreset {
  id: string;
  category: 'verilog' | 'boolean';
  requiresYosys?: boolean;
  enTitle: string;
  trTitle: string;
  cellName: string;
  code: string;
  /** Optional multi-file Verilog project (e.g., top.v + `include "alu.v" + defs.vh). */
  files?: Array<{ name: string; content: string }>;
}

export const RTL_PRESETS: RtlPreset[] = [
  {
    id: 'adder2_behav',
    category: 'verilog',
    requiresYosys: true,
    enTitle: '2-Bit Behavioral Adder (a + b)',
    trTitle: '2-Bit Davranışsal Toplayıcı (a + b)',
    cellName: 'ADD2_BEHAV',
    code: `// Real Behavioral Verilog — synthesized via Yosys WASM + ABC
module add2_behav (
  input  wire [1:0] a,
  input  wire [1:0] b,
  output wire [2:0] sum
);
  assign sum = a + b;
endmodule`,
  },
  {
    id: 'mux4_case',
    category: 'verilog',
    requiresYosys: true,
    enTitle: '4:1 MUX (always @(*) case)',
    trTitle: '4:1 Çoklayıcı (always @(*) case)',
    cellName: 'MUX4_CASE',
    code: `// Behavioral 4-to-1 Multiplexer with case statement
module mux4_case (
  input  wire [3:0] d,
  input  wire [1:0] sel,
  output reg        y
);
  always @(*) begin
    case (sel)
      2'd0: y = d[0];
      2'd1: y = d[1];
      2'd2: y = d[2];
      default: y = d[3];
    endcase
  end
endmodule`,
  },
  {
    id: 'decoder2to4',
    category: 'verilog',
    requiresYosys: true,
    enTitle: '2-to-4 Decoder (enable + if/else)',
    trTitle: '2→4 Kod Çözücü (enable + if/else)',
    cellName: 'DEC2TO4',
    code: `// Behavioral 2-to-4 Active-High Decoder with Enable
module dec2to4 (
  input  wire       en,
  input  wire [1:0] a,
  output reg  [3:0] y
);
  always @(*) begin
    if (!en)
      y = 4'b0000;
    else
      y = 4'b0001 << a;
  end
endmodule`,
  },
  {
    id: 'counter2_sync',
    category: 'verilog',
    requiresYosys: true,
    enTitle: '2-Bit Counter (always @(posedge clk))',
    trTitle: '2-Bit Sayaç (always @(posedge clk))',
    cellName: 'CNT2_SYNC',
    code: `// Sequential 2-Bit Up-Counter with Synchronous Reset
module cnt2_sync (
  input  wire       clk,
  input  wire       rst,
  output reg  [1:0] q
);
  always @(posedge clk) begin
    if (rst)
      q <= 2'b00;
    else
      q <= q + 2'b01;
  end
endmodule`,
  },
  {
    id: 'bilgi_cpu4',
    category: 'verilog',
    requiresYosys: true,
    enTitle: '4-Bit Harvard RISC CPU (1,088 MOS)',
    trTitle: '4-Bit Harvard RISC CPU (1.088 MOS)',
    cellName: 'BILGI_CPU4',
    code: `// BILGI-CPU4: Full 4-Bit Single-Cycle Harvard RISC CPU (294 Cells · 1,088 MOS)
// 7-Bit ISA: instr[6:4] = opcode, instr[3:0] = imm / branch target
//   000 LDI  : ACC <= imm        | 001 MOVB : REG_B <= ACC
//   010 ADD  : ACC <= ACC+REG_B  | 011 SUB  : ACC <= ACC-REG_B
//   100 AND  : ACC <= ACC&REG_B  | 101 XOR  : ACC <= ACC^REG_B
//   110 NOP  : Hold ACC          | 111 JZ   : if (ZF) PC <= imm[2:0]
module bilgi_cpu4 (
  input  wire       clk,
  input  wire       rst,
  input  wire [6:0] instr,
  output reg  [2:0] pc,
  output reg  [3:0] acc,
  output reg  [3:0] reg_b,
  output wire       zf,
  output wire       cf
);
  wire [2:0] op  = instr[6:4];
  wire [3:0] imm = instr[3:0];
  assign zf = (acc == 4'b0000);
  wire       is_sub  = (op == 3'b011);
  wire [4:0] add_res = {1'b0, acc} + {1'b0, is_sub ? ~reg_b : reg_b} + {4'b0, is_sub};
  assign cf = add_res[4];
  reg [3:0] next_acc;
  always @(*) begin
    case (op)
      3'b000: next_acc = imm;
      3'b010,
      3'b011: next_acc = add_res[3:0];
      3'b100: next_acc = acc & reg_b;
      3'b101: next_acc = acc ^ reg_b;
      default: next_acc = acc;
    endcase
  end
  always @(posedge clk) begin
    if (rst) begin
      pc    <= 3'd0;
      acc   <= 4'd0;
      reg_b <= 4'd0;
    end else begin
      pc <= (op == 3'b111 && zf) ? imm[2:0] : (pc + 3'd1);
      if (op == 3'b001) reg_b <= acc;
      acc <= next_acc;
    end
  end
endmodule`,
  },
  {
    id: 'multifile_alu2',
    category: 'verilog',
    requiresYosys: true,
    enTitle: 'Multi-File ALU (`include)',
    trTitle: 'Çoklu Dosya ALU (`include)',
    cellName: 'ALU2_TOP',
    code: `// Multi-File Verilog Project — top.v includes defs.vh & alu.v
\`include "defs.vh"
\`include "alu.v"

module alu2_top (
  input  wire [1:0] a,
  input  wire [1:0] b,
  input  wire [1:0] op,
  output wire [1:0] y,
  output wire       zf
);
  alu2_core u_alu (
    .a  (a),
    .b  (b),
    .op (op),
    .y  (y)
  );
  assign zf = (y == 2'b00);
endmodule`,
    files: [
      {
        name: 'top.v',
        content: `// Multi-File Verilog Project — top.v includes defs.vh & alu.v
\`include "defs.vh"
\`include "alu.v"

module alu2_top (
  input  wire [1:0] a,
  input  wire [1:0] b,
  input  wire [1:0] op,
  output wire [1:0] y,
  output wire       zf
);
  alu2_core u_alu (
    .a  (a),
    .b  (b),
    .op (op),
    .y  (y)
  );
  assign zf = (y == 2'b00);
endmodule`,
      },
      {
        name: 'alu.v',
        content: `// 2-Bit 4-Op ALU Submodule (included by top.v)
module alu2_core (
  input  wire [1:0] a,
  input  wire [1:0] b,
  input  wire [1:0] op,
  output reg  [1:0] y
);
  always @(*) begin
    case (op)
      \`OP_ADD: y = a + b;
      \`OP_AND: y = a & b;
      \`OP_OR:  y = a | b;
      default: y = a ^ b;
    endcase
  end
endmodule`,
      },
      {
        name: 'defs.vh',
        content: `// Shared ALU Opcode Definitions Header
\`define OP_ADD 2'b00
\`define OP_AND 2'b01
\`define OP_OR  2'b10
\`define OP_XOR 2'b11`,
      },
    ],
  },
  {
    id: 'aoi21',
    category: 'boolean',
    enTitle: 'AOI21: Y = ~((A & B) | C)',
    trTitle: 'AOI21: Y = ~((A & B) | C)',
    cellName: 'SYNTH_AOI21',
    code: `// 3-Input AND-OR-INVERT Gate
assign Y = ~((A & B) | C);`,
  },
  {
    id: 'xor2',
    category: 'boolean',
    enTitle: '2-Input XOR: Y = A ^ B',
    trTitle: '2-Girişli XOR: Y = A ^ B',
    cellName: 'SYNTH_XOR2',
    code: `// Minimal 4-NAND2 CMOS XOR Gate
assign Y = A ^ B;`,
  },
  {
    id: 'mux2',
    category: 'boolean',
    enTitle: '2:1 MUX: (S & B) | (~S & A)',
    trTitle: '2:1 MUX: (S & B) | (~S & A)',
    cellName: 'SYNTH_MUX2',
    code: `// 2-to-1 Digital Multiplexer
assign Y = (S & B) | (~S & A);`,
  },
  {
    id: 'half_adder',
    category: 'boolean',
    enTitle: '1-Bit Half Adder',
    trTitle: '1-Bit Yarım Toplayıcı',
    cellName: 'SYNTH_HALF_ADDER',
    code: `// 1-Bit CMOS Half Adder
assign SUM = A ^ B;
assign COUT = A & B;`,
  },
  {
    id: 'full_adder',
    category: 'boolean',
    enTitle: '1-Bit Full Adder',
    trTitle: '1-Bit Tam Toplayıcı',
    cellName: 'SYNTH_FULL_ADDER',
    code: `// 1-Bit CMOS Full Adder (Structural / Dataflow Verilog)
module full_adder(input A, input B, input CIN, output SUM, output COUT);
  wire P;
  assign P = A ^ B;
  assign SUM = P ^ CIN;
  assign COUT = (A & B) | (CIN & P);
endmodule`,
  },
  {
    id: 'alu1_slice',
    category: 'boolean',
    enTitle: '1-Bit RISC ALU Slice',
    trTitle: '1-Bit RISC ALU Dilimi',
    cellName: 'SYNTH_ALU1_SLICE',
    code: `// 1-Bit 2-Op RISC ALU (OP=0: ADD, OP=1: XOR)
module alu1_slice(input A, input B, input CIN, input OP, output Y, output COUT);
  wire P, SUM;
  assign P = A ^ B;
  assign SUM = P ^ CIN;
  assign COUT = (A & B) | (CIN & P);
  assign Y = (OP & P) | (~OP & SUM);
endmodule`,
  },
];

// ============================================================================
// 1. UNIFIED-HEIGHT (40λ) DRC-CLEAN CMOS STANDARD CELL LIBRARY (INV, NAND2, NOR2)
//    ALL 3 cells share exact abutment geometry:
//      - GND Metal1 rail: y = 0..4
//      - N-Well:          y = 18..40
//      - VDD Metal1 rail: y = 34..38
//    So cells abut edge-to-edge in a true standard-cell row with ZERO DRC errors!
// ============================================================================

export interface StdCellSpec {
  id: string;
  name: string;
  widthLambda: number;
  pins: Record<string, { x: number; y: number }>; // Metal1 pin centers ready for upward routing!
  def: CellDefinition;
}

export function buildUnifiedStdCellSpecs(): Record<'INV' | 'NAND2' | 'NOR2', StdCellSpec> {
  // 1. INV_X1 (Width = 26λ, Height = 40λ): PMOS W=8 L=2, NMOS W=6 L=2
  const invDef: CellDefinition = {
    id: 'std-inv-x1',
    name: 'INV_X1',
    boxes: [
      { id: 'si-nw', layer: 'nwell', x1: 0, y1: 18, x2: 26, y2: 40 },
      { id: 'si-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 26, y2: 4 },
      { id: 'si-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 26, y2: 38 },
      { id: 'si-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'si-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'si-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
      { id: 'si-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
      { id: 'si-ndiff', layer: 'ndiff', x1: 8, y1: 7, x2: 20, y2: 13 },
      { id: 'si-pdiff', layer: 'pdiff', x1: 8, y1: 23, x2: 20, y2: 31 },
      { id: 'si-poly-g', layer: 'poly', x1: 13, y1: 5, x2: 15, y2: 33 },
      { id: 'si-poly-in', layer: 'poly', x1: 3, y1: 15, x2: 15, y2: 19 },
      { id: 'si-in-c', layer: 'contact', x1: 4, y1: 16, x2: 6, y2: 18 },
      { id: 'si-in-m1', layer: 'metal1', x1: 3, y1: 15, x2: 7, y2: 19 },
      { id: 'si-ns-c', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
      { id: 'si-ns-m1', layer: 'metal1', x1: 8, y1: 0, x2: 12, y2: 12 },
      { id: 'si-ps-c', layer: 'contact', x1: 9, y1: 26, x2: 11, y2: 28 },
      { id: 'si-ps-m1', layer: 'metal1', x1: 8, y1: 25, x2: 12, y2: 38 },
      { id: 'si-nd-c', layer: 'contact', x1: 17, y1: 9, x2: 19, y2: 11 },
      { id: 'si-pd-c', layer: 'contact', x1: 17, y1: 26, x2: 19, y2: 28 },
      { id: 'si-out-m1', layer: 'metal1', x1: 16, y1: 8, x2: 20, y2: 29 },
    ],
    labels: [
      { id: 'si-lvdd', text: 'VDD', x: 4, y: 36, layer: 'metal1' },
      { id: 'si-lgnd', text: 'GND', x: 4, y: 2, layer: 'metal1' },
      { id: 'si-lin', text: 'A', x: 5, y: 17, layer: 'metal1' },
      { id: 'si-lout', text: 'Y', x: 18, y: 18, layer: 'metal1' },
    ],
    instances: [],
  };

  // 2. NAND2_X1 (Width = 42λ, Height = 40λ): 2 parallel PMOS (W=8, L=2) + 2 series NMOS (W=6, L=2)
  //    Clean M1 input pads for A (x=4..8, y=15..19) & B (x=34..38, y=15..19) and output Y (x=25..29, y=8..29)!
  const nand2Def: CellDefinition = {
    id: 'std-nand2-x1',
    name: 'NAND2_X1',
    boxes: [
      { id: 'sn-nw', layer: 'nwell', x1: 0, y1: 18, x2: 42, y2: 40 },
      { id: 'sn-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 42, y2: 4 },
      { id: 'sn-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 42, y2: 38 },
      { id: 'sn-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'sn-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'sn-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
      { id: 'sn-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
      // Active Diffusions (x = 9..31, 2 gates at x=14..16 and x=24..26 -> generous 8λ middle space!)
      { id: 'sn-ndiff', layer: 'ndiff', x1: 9, y1: 7, x2: 31, y2: 13 },
      { id: 'sn-pdiff', layer: 'pdiff', x1: 9, y1: 23, x2: 31, y2: 31 },
      // Gate A (x = 14..16) + left poly contact pad (x = 3..7, y = 15..19)
      { id: 'sn-poly-a', layer: 'poly', x1: 14, y1: 5, x2: 16, y2: 33 },
      { id: 'sn-poly-a-tab', layer: 'poly', x1: 3, y1: 15, x2: 16, y2: 19 },
      { id: 'sn-a-c', layer: 'contact', x1: 4, y1: 16, x2: 6, y2: 18 },
      { id: 'sn-a-m1', layer: 'metal1', x1: 3, y1: 15, x2: 7, y2: 19 },
      // Gate B (x = 24..26) + right poly contact pad (x = 35..39, y = 15..19)
      { id: 'sn-poly-b', layer: 'poly', x1: 24, y1: 5, x2: 26, y2: 33 },
      { id: 'sn-poly-b-tab', layer: 'poly', x1: 24, y1: 15, x2: 39, y2: 19 },
      { id: 'sn-b-c', layer: 'contact', x1: 36, y1: 16, x2: 38, y2: 18 },
      { id: 'sn-b-m1', layer: 'metal1', x1: 35, y1: 15, x2: 39, y2: 19 },
      // NMOS left source -> GND (x = 9..13)
      { id: 'sn-ns-c', layer: 'contact', x1: 10, y1: 9, x2: 12, y2: 11 },
      { id: 'sn-ns-m1', layer: 'metal1', x1: 9, y1: 0, x2: 13, y2: 12 },
      // PMOS left source -> VDD (x = 9..13) & PMOS right source -> VDD (x = 27..31)
      { id: 'sn-ps1-c', layer: 'contact', x1: 10, y1: 26, x2: 12, y2: 28 },
      { id: 'sn-ps1-m1', layer: 'metal1', x1: 9, y1: 25, x2: 13, y2: 38 },
      { id: 'sn-ps2-c', layer: 'contact', x1: 28, y1: 26, x2: 30, y2: 28 },
      { id: 'sn-ps2-m1', layer: 'metal1', x1: 27, y1: 25, x2: 31, y2: 38 },
      // Output Y: PMOS center drain (x = 19..21, y = 26..28) -> NMOS right drain (x = 28..30, y = 9..11)
      { id: 'sn-pd-c', layer: 'contact', x1: 19, y1: 26, x2: 21, y2: 28 },
      { id: 'sn-nd-c', layer: 'contact', x1: 28, y1: 9, x2: 30, y2: 11 },
      { id: 'sn-out-v1', layer: 'metal1', x1: 18, y1: 15, x2: 22, y2: 29 },
      { id: 'sn-out-h', layer: 'metal1', x1: 18, y1: 15, x2: 31, y2: 19 },
      { id: 'sn-out-v2', layer: 'metal1', x1: 27, y1: 8, x2: 31, y2: 19 },
    ],
    labels: [
      { id: 'sn-lvdd', text: 'VDD', x: 4, y: 36, layer: 'metal1' },
      { id: 'sn-lgnd', text: 'GND', x: 4, y: 2, layer: 'metal1' },
      { id: 'sn-la', text: 'A', x: 5, y: 17, layer: 'metal1' },
      { id: 'sn-lb', text: 'B', x: 37, y: 17, layer: 'metal1' },
      { id: 'sn-ly', text: 'Y', x: 20, y: 17, layer: 'metal1' },
    ],
    instances: [],
  };

  // 3. NOR2_X1 (Width = 42λ, Height = 40λ): 2 series PMOS (W=8, L=2) + 2 parallel NMOS (W=6, L=2)
  //    Exact dual of NAND2_X1 — same 40λ row height & identical pin access!
  const nor2Def: CellDefinition = {
    id: 'std-nor2-x1',
    name: 'NOR2_X1',
    boxes: [
      { id: 'sr-nw', layer: 'nwell', x1: 0, y1: 18, x2: 42, y2: 40 },
      { id: 'sr-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 42, y2: 4 },
      { id: 'sr-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 42, y2: 38 },
      { id: 'sr-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'sr-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'sr-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
      { id: 'sr-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
      { id: 'sr-ndiff', layer: 'ndiff', x1: 9, y1: 7, x2: 31, y2: 13 },
      { id: 'sr-pdiff', layer: 'pdiff', x1: 9, y1: 23, x2: 31, y2: 31 },
      // Gate A (x = 14..16) + left pad (x = 3..7, y = 15..19)
      { id: 'sr-poly-a', layer: 'poly', x1: 14, y1: 5, x2: 16, y2: 33 },
      { id: 'sr-poly-a-tab', layer: 'poly', x1: 3, y1: 15, x2: 16, y2: 19 },
      { id: 'sr-a-c', layer: 'contact', x1: 4, y1: 16, x2: 6, y2: 18 },
      { id: 'sr-a-m1', layer: 'metal1', x1: 3, y1: 15, x2: 7, y2: 19 },
      // Gate B (x = 24..26) + right pad (x = 35..39, y = 15..19)
      { id: 'sr-poly-b', layer: 'poly', x1: 24, y1: 5, x2: 26, y2: 33 },
      { id: 'sr-poly-b-tab', layer: 'poly', x1: 24, y1: 15, x2: 39, y2: 19 },
      { id: 'sr-b-c', layer: 'contact', x1: 36, y1: 16, x2: 38, y2: 18 },
      { id: 'sr-b-m1', layer: 'metal1', x1: 35, y1: 15, x2: 39, y2: 19 },
      // PMOS left source -> VDD (x = 9..13)
      { id: 'sr-ps-c', layer: 'contact', x1: 10, y1: 26, x2: 12, y2: 28 },
      { id: 'sr-ps-m1', layer: 'metal1', x1: 9, y1: 25, x2: 13, y2: 38 },
      // NMOS left & right sources -> GND (parallel pull-down!)
      { id: 'sr-ns1-c', layer: 'contact', x1: 10, y1: 9, x2: 12, y2: 11 },
      { id: 'sr-ns1-m1', layer: 'metal1', x1: 9, y1: 0, x2: 13, y2: 12 },
      { id: 'sr-ns2-c', layer: 'contact', x1: 28, y1: 9, x2: 30, y2: 11 },
      { id: 'sr-ns2-m1', layer: 'metal1', x1: 27, y1: 0, x2: 31, y2: 12 },
      // Output Y: NMOS center drain (x = 19..21, y = 9..11) -> PMOS right drain (x = 28..30, y = 26..28)
      { id: 'sr-nd-c', layer: 'contact', x1: 19, y1: 9, x2: 21, y2: 11 },
      { id: 'sr-pd-c', layer: 'contact', x1: 28, y1: 26, x2: 30, y2: 28 },
      { id: 'sr-out-v1', layer: 'metal1', x1: 18, y1: 8, x2: 22, y2: 21 },
      { id: 'sr-out-h', layer: 'metal1', x1: 18, y1: 17, x2: 31, y2: 21 },
      { id: 'sr-out-v2', layer: 'metal1', x1: 27, y1: 17, x2: 31, y2: 29 },
    ],
    labels: [
      { id: 'sr-lvdd', text: 'VDD', x: 4, y: 36, layer: 'metal1' },
      { id: 'sr-lgnd', text: 'GND', x: 4, y: 2, layer: 'metal1' },
      { id: 'sr-la', text: 'A', x: 5, y: 17, layer: 'metal1' },
      { id: 'sr-lb', text: 'B', x: 37, y: 17, layer: 'metal1' },
      { id: 'sr-ly', text: 'Y', x: 20, y: 19, layer: 'metal1' },
    ],
    instances: [],
  };

  return {
    INV: {
      id: invDef.id,
      name: invDef.name,
      widthLambda: 26,
      pins: { A: { x: 5, y: 17 }, Y: { x: 18, y: 18 } },
      def: invDef,
    },
    NAND2: {
      id: nand2Def.id,
      name: nand2Def.name,
      widthLambda: 42,
      pins: { A: { x: 5, y: 17 }, B: { x: 37, y: 17 }, Y: { x: 20, y: 17 } },
      def: nand2Def,
    },
    NOR2: {
      id: nor2Def.id,
      name: nor2Def.name,
      widthLambda: 42,
      pins: { A: { x: 5, y: 17 }, B: { x: 37, y: 17 }, Y: { x: 20, y: 19 } },
      def: nor2Def,
    },
  };
}

// ============================================================================
// 2. BOOLEAN / MINI-VERILOG RECURSIVE-DESCENT PARSER & CMOS TECH MAPPER
// ============================================================================

type ExprAst =
  | { op: 'var'; name: string }
  | { op: 'not'; child: ExprAst }
  | { op: 'and' | 'or' | 'xor' | 'nand' | 'nor'; left: ExprAst; right: ExprAst };

function tokenizeBoolExpr(expr: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '~' && (expr[i + 1] === '&' || expr[i + 1] === '|')) {
      tokens.push(ch + expr[i + 1]);
      i += 2;
      continue;
    }
    if ('()~!&|^'.includes(ch)) {
      tokens.push(ch === '!' ? '~' : ch);
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < expr.length && /[A-Za-z0-9_]/.test(expr[j])) j++;
      tokens.push(expr.slice(i, j).toUpperCase());
      i = j;
      continue;
    }
    i++;
  }
  return tokens;
}

function parseBoolAst(expr: string): ExprAst {
  const toks = tokenizeBoolExpr(expr);
  let pos = 0;
  const peek = () => toks[pos];
  const eat = (expected?: string) => {
    const t = toks[pos];
    if (expected && t !== expected) {
      throw new Error(`Expected "${expected}", got "${t ?? 'EOF'}"`);
    }
    pos++;
    return t;
  };

  const parseOr = (): ExprAst => {
    let left = parseXor();
    while (peek() === '|' || peek() === '~|') {
      const op = eat() === '~|' ? 'nor' : 'or';
      left = { op, left, right: parseXor() };
    }
    return left;
  };

  const parseXor = (): ExprAst => {
    let left = parseAnd();
    while (peek() === '^') {
      eat();
      left = { op: 'xor', left, right: parseAnd() };
    }
    return left;
  };

  const parseAnd = (): ExprAst => {
    let left = parseUnary();
    while (peek() === '&' || peek() === '~&') {
      const op = eat() === '~&' ? 'nand' : 'and';
      left = { op, left, right: parseUnary() };
    }
    return left;
  };

  const parseUnary = (): ExprAst => {
    if (peek() === '~') {
      eat();
      return { op: 'not', child: parseUnary() };
    }
    if (peek() === '(') {
      eat('(');
      const inner = parseOr();
      if (peek() === ')') eat(')');
      return inner;
    }
    const name = eat();
    if (!name || '()~&|^'.includes(name)) {
      throw new Error(`Unexpected token "${name ?? 'EOF'}" in Boolean expression`);
    }
    return { op: 'var', name };
  };

  const ast = parseOr();
  if (pos < toks.length) {
    throw new Error(`Unexpected trailing token "${toks[pos]}"`);
  }
  return ast;
}

/**
 * Parses multi-line Boolean / mini-Verilog `assign` statements and synthesizes an optimized
 * CMOS gate netlist (INV, NAND2, NOR2) with common-subexpression sharing.
 */
export function synthesizeBooleanToGates(code: string): {
  topCellName: string;
  primaryInputs: string[];
  primaryOutputs: string[];
  gates: SynthGate[];
} {
  // Strip C/Verilog comments
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');

  let topCellName = 'SYNTH_LOGIC';
  const modMatch = stripped.match(/\bmodule\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  if (modMatch) {
    topCellName = modMatch[1].toUpperCase();
  }

  // Extract explicit output declarations if present in module header
  const declaredOutputs = new Set<string>();
  const outDeclMatches = stripped.matchAll(/\boutput\s+(?:wire\s+)?([A-Za-z_][A-Za-z0-9_]*)/gi);
  for (const m of outDeclMatches) declaredOutputs.add(m[1].toUpperCase());

  // Split into statements by ';' or newline
  const rawStmts = stripped
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^(module|endmodule|input|output|wire)\b/i.test(s));

  const assignments: Array<{ lhs: string; rhs: string }> = [];
  for (const st of rawStmts) {
    const clean = st.replace(/^assign\s+/i, '').trim();
    const eqIdx = clean.indexOf('=');
    if (eqIdx <= 0) continue;
    const lhs = clean
      .slice(0, eqIdx)
      .trim()
      .replace(/[^A-Za-z0-9_]/g, '')
      .toUpperCase();
    const rhs = clean.slice(eqIdx + 1).trim();
    if (lhs && rhs) assignments.push({ lhs, rhs });
  }

  if (assignments.length === 0) {
    throw new Error('No assignments found. Example: assign Y = ~((A & B) | C);');
  }

  const gates: SynthGate[] = [];
  const cseMap = new Map<string, string>(); // "NAND2:A,B" -> wire name
  let wireCounter = 1;
  let gateCounter = 1;

  const newWire = () => `N_INT_${wireCounter++}`;

  const emitGate = (
    kind: 'INV' | 'NAND2' | 'NOR2',
    inputs: string[],
    forcedOutput?: string
  ): string => {
    const normInputs = kind === 'INV' ? [inputs[0]] : [...inputs].sort();
    const cseKey = `${kind}:${normInputs.join(',')}`;
    if (!forcedOutput && cseMap.has(cseKey)) {
      return cseMap.get(cseKey)!;
    }
    const out = forcedOutput || newWire();
    gates.push({
      id: `U${gateCounter++}`,
      kind,
      inputs: normInputs,
      output: out,
    });
    if (!forcedOutput) cseMap.set(cseKey, out);
    return out;
  };

  // Recursive CMOS tech mapper (exploits native inverting CMOS gates: ~(A&B)->NAND2, ~(A|B)->NOR2!)
  const mapNode = (node: ExprAst, targetOut?: string): string => {
    if (node.op === 'var') {
      if (targetOut && targetOut !== node.name) {
        // Buffer via double inversion only if explicitly aliased
        const inv1 = emitGate('INV', [node.name]);
        return emitGate('INV', [inv1], targetOut);
      }
      return node.name;
    }

    if (node.op === 'not') {
      // Double negation elimination: ~~X -> X
      if (node.child.op === 'not') {
        return mapNode(node.child.child, targetOut);
      }
      // Native CMOS NAND2: ~(A & B) -> 1 NAND2 gate!
      if (node.child.op === 'and') {
        const l = mapNode(node.child.left);
        const r = mapNode(node.child.right);
        return emitGate('NAND2', [l, r], targetOut);
      }
      // Native CMOS NOR2: ~(A | B) -> 1 NOR2 gate!
      if (node.child.op === 'or') {
        const l = mapNode(node.child.left);
        const r = mapNode(node.child.right);
        return emitGate('NOR2', [l, r], targetOut);
      }
      const c = mapNode(node.child);
      return emitGate('INV', [c], targetOut);
    }

    if (node.op === 'nand') {
      const l = mapNode(node.left);
      const r = mapNode(node.right);
      return emitGate('NAND2', [l, r], targetOut);
    }

    if (node.op === 'nor') {
      const l = mapNode(node.left);
      const r = mapNode(node.right);
      return emitGate('NOR2', [l, r], targetOut);
    }

    if (node.op === 'and') {
      const l = mapNode(node.left);
      const r = mapNode(node.right);
      const n = emitGate('NAND2', [l, r]);
      return emitGate('INV', [n], targetOut);
    }

    if (node.op === 'or') {
      const l = mapNode(node.left);
      const r = mapNode(node.right);
      const n = emitGate('NOR2', [l, r]);
      return emitGate('INV', [n], targetOut);
    }

    // Minimal 4-NAND2 XOR: t1=NAND(a,b), t2=NAND(a,t1), t3=NAND(b,t1), out=NAND(t2,t3)
    const l = mapNode(node.left);
    const r = mapNode(node.right);
    const t1 = emitGate('NAND2', [l, r]);
    const t2 = emitGate('NAND2', [l, t1]);
    const t3 = emitGate('NAND2', [r, t1]);
    return emitGate('NAND2', [t2, t3], targetOut);
  };

  const assignedSet = new Set<string>();
  const referencedVars = new Set<string>();

  const collectVars = (ast: ExprAst) => {
    if (ast.op === 'var') referencedVars.add(ast.name);
    else if (ast.op === 'not') collectVars(ast.child);
    else {
      collectVars(ast.left);
      collectVars(ast.right);
    }
  };

  for (const { lhs, rhs } of assignments) {
    const ast = parseBoolAst(rhs);
    collectVars(ast);
    mapNode(ast, lhs);
    assignedSet.add(lhs);
  }

  const primaryInputs = Array.from(referencedVars)
    .filter((v) => !assignedSet.has(v))
    .sort();
  const primaryOutputs =
    declaredOutputs.size > 0
      ? assignments.map((a) => a.lhs).filter((n) => declaredOutputs.has(n))
      : assignments.map((a) => a.lhs);

  return {
    topCellName,
    primaryInputs,
    primaryOutputs: Array.from(new Set(primaryOutputs)),
    gates,
  };
}

// ============================================================================
// 3. MULTI-ROW STANDARD-CELL PLACEMENT + LEFT-EDGE M2/M3 CHANNEL AUTO-ROUTER
//    Produces True Hierarchical SREF Layout + 0 DRC Errors + 100% LVS CLEAN!
// ============================================================================

export interface PlaceAndRouteMeta {
  engine?: 'builtin' | 'yosys';
  yosysVersion?: string;
  gateLevelVerilog?: string;
  yosysLog?: string;
  sequentialCellCount?: number;
  maxPhysicalGates?: number;
  prOptions?: RtlPlaceAndRouteOptions;
}

// ============================================================================
// 3A. ADVANCED PLACEMENT ALGORITHMS (Topological · Barycenter · Simulated Annealing)
// ============================================================================

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function partitionGatesIntoRows(
  gates: SynthGate[],
  rowCountChoice: RowCountChoice
): SynthGate[][] {
  if (gates.length === 0) return [];
  const targetRows =
    rowCountChoice === 'auto'
      ? gates.length <= 12
        ? 1
        : Math.min(8, Math.max(2, Math.ceil(Math.sqrt(gates.length / 4))))
      : Math.min(gates.length, Math.max(1, rowCountChoice));
  const base = Math.floor(gates.length / targetRows);
  const rem = gates.length % targetRows;
  const rows: SynthGate[][] = [];
  let cursor = 0;
  for (let r = 0; r < targetRows; r++) {
    const sz = base + (r < rem ? 1 : 0);
    if (sz > 0) {
      rows.push(gates.slice(cursor, cursor + sz));
      cursor += sz;
    }
  }
  return rows;
}

/**
 * Arranges synthesized standard cells into rows using the selected VLSI placement strategy:
 * - 'topological': preserves clean input-to-output level order
 * - 'barycenter': force-directed barycenter relaxation + greedy swap refinement
 * - 'annealing': deterministic TimberWolf-style Simulated Annealing minimizing HPWL + inter-row cuts
 */
function placeGatesIntoRows(
  synth: SynthNetlist,
  strategy: PlacementStrategy,
  rowCountChoice: RowCountChoice,
  useOnDieSpines = false
): SynthGate[][] {
  const n = synth.gates.length;
  if (n <= 2 || strategy === 'topological') {
    return partitionGatesIntoRows(synth.gates, rowCountChoice);
  }

  // Build compact net incidence index over signal nets (excluding VDD/GND)
  const netToGates = new Map<string, number[]>();
  const gateNets: number[][] = Array.from({ length: n }, () => []);
  const netList: number[][] = [];
  const netNameToIdx = new Map<string, number>();

  const primaryInSet = new Set(synth.primaryInputs);
  const primaryOutSet = new Set(synth.primaryOutputs);

  for (let gi = 0; gi < n; gi++) {
    const g = synth.gates[gi];
    const netsOfGate = new Set<string>([...g.inputs, g.output]);
    for (const nm of netsOfGate) {
      if (nm === 'VDD' || nm === 'GND') continue;
      let idx = netNameToIdx.get(nm);
      if (idx === undefined) {
        idx = netList.length;
        netNameToIdx.set(nm, idx);
        netList.push([]);
        netToGates.set(nm, netList[idx]);
      }
      netList[idx].push(gi);
      gateNets[gi].push(idx);
    }
  }

  // Keep only multi-gate nets for placement cost (single-gate nets have 0 wirelength between gates)
  const activeNetIds: number[] = [];
  for (let ni = 0; ni < netList.length; ni++) {
    if (netList[ni].length >= 2) activeNetIds.push(ni);
  }
  const activeGateNets: number[][] = gateNets.map((arr) =>
    arr.filter((ni) => netList[ni].length >= 2)
  );
  // High-fanout global nets (e.g. CLK, RST) get mild barycenter pull so they never scramble local logic cones
  const highFanoutCut = Math.max(8, Math.floor(n * 0.12));

  // Step 1: Force-Directed / Barycenter 1D ordering (weighted by 1/(deg-1) so local 2-pin nets dominate!)
  const pos = new Float64Array(n);
  for (let i = 0; i < n; i++) pos[i] = i / Math.max(1, n - 1);

  for (let iter = 0; iter < 8; iter++) {
    const netCenters = new Float64Array(netList.length);
    for (const ni of activeNetIds) {
      const members = netList[ni];
      let sum = 0;
      for (let k = 0; k < members.length; k++) sum += pos[members[k]];
      netCenters[ni] = sum / members.length;
    }
    const nextPos = new Float64Array(n);
    for (let gi = 0; gi < n; gi++) {
      let sum = pos[gi] * 0.5;
      let weight = 0.5;
      const g = synth.gates[gi];
      // Gentle I/O anchor pull so primary inputs lean left and primary outputs lean right
      if (g.inputs.some((inp) => primaryInSet.has(inp))) {
        sum += 0.0 * 0.35;
        weight += 0.35;
      }
      if (primaryOutSet.has(g.output)) {
        sum += 1.0 * 0.35;
        weight += 0.35;
      }
      const inc = activeGateNets[gi];
      for (let k = 0; k < inc.length; k++) {
        const ni = inc[k];
        const deg = netList[ni].length;
        if (deg > highFanoutCut) continue; // Ignore global CLK/RST nets during local barycenter clustering
        const w = 1 / Math.max(1, deg - 1);
        sum += netCenters[ni] * w;
        weight += w;
      }
      nextPos[gi] = sum / weight;
    }
    // Re-normalize ranks to [0, 1] to prevent collapse to center
    const order = Array.from({ length: n }, (_, i) => i).sort(
      (a, b) => nextPos[a] - nextPos[b] || a - b
    );
    for (let rank = 0; rank < n; rank++) {
      pos[order[rank]] = rank / Math.max(1, n - 1);
    }
  }

  const gateIdToOrigIdx = new Map<string, number>();
  synth.gates.forEach((g, idx) => gateIdToOrigIdx.set(g.id, idx));

  const topoRows = partitionGatesIntoRows(synth.gates, rowCountChoice);
  const baryOrder = Array.from({ length: n }, (_, i) => i).sort((a, b) => pos[a] - pos[b] || a - b);
  const baryRows = partitionGatesIntoRows(
    baryOrder.map((gi) => synth.gates[gi]),
    rowCountChoice
  );

  // True physical row pitch & inter-row M3 spine cost:
  // Any net crossing rows adds a vertical M3 spine + right-edge M2 routing trunks in every spanned row,
  // so penalizing cuts proportionally to row width & height minimizes HPWL, M2 tracks, M3 spines & Die Area together!
  const avgColsPerRow = Math.max(4, Math.ceil(n / Math.max(1, topoRows.length)));
  const X_WEIGHT = 38;
  const Y_WEIGHT = Math.max(100, 48 + Math.min(28, avgColsPerRow) * 8);
  const CUT_PENALTY = Math.max(260, avgColsPerRow * 24 + Y_WEIGHT);

  const scoreRowCandidate = (rows: SynthGate[][]): number => {
    const tmpR = new Int32Array(n);
    const tmpC = new Int32Array(n);
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const gi = gateIdToOrigIdx.get(rows[r][c].id)!;
        tmpR[gi] = r;
        tmpC[gi] = c;
      }
    }
    let total = 0;
    for (const ni of activeNetIds) {
      const members = netList[ni];
      let minC = Infinity;
      let maxC = -Infinity;
      let minR = Infinity;
      let maxR = -Infinity;
      for (let k = 0; k < members.length; k++) {
        const gi = members[k];
        if (tmpC[gi] < minC) minC = tmpC[gi];
        if (tmpC[gi] > maxC) maxC = tmpC[gi];
        if (tmpR[gi] < minR) minR = tmpR[gi];
        if (tmpR[gi] > maxR) maxR = tmpR[gi];
      }
      const rowSpan = maxR - minR;
      total +=
        (maxC - minC) * X_WEIGHT +
        rowSpan * Y_WEIGHT +
        (rowSpan > 0 ? CUT_PENALTY + (avgColsPerRow - minC) * 14 : 0);
    }
    return total;
  };

  // Start from whichever seed (Topological vs Force-Directed Barycenter) has strictly lower HPWL+cut cost!
  const initialRows =
    scoreRowCandidate(baryRows) < scoreRowCandidate(topoRows) ? baryRows : topoRows;
  const numRows = initialRows.length;

  // Map each gate index to (row, col) slot for fast incremental HPWL + inter-row cut optimization
  const slotRow = new Int32Array(n);
  const slotCol = new Int32Array(n);
  const rowSizes: number[] = initialRows.map((r) => r.length);

  const rowSlots: number[][] = initialRows.map((row, r) =>
    row.map((g, c) => {
      const gi = gateIdToOrigIdx.get(g.id)!;
      slotRow[gi] = r;
      slotCol[gi] = c;
      return gi;
    })
  );

  const evalSingleNetCost = (ni: number): number => {
    const members = netList[ni];
    let minC = Infinity;
    let maxC = -Infinity;
    let minR = Infinity;
    let maxR = -Infinity;
    for (let k = 0; k < members.length; k++) {
      const gi = members[k];
      const c = slotCol[gi];
      const r = slotRow[gi];
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
    const rowSpan = maxR - minR;
    return (
      (maxC - minC) * X_WEIGHT +
      rowSpan * Y_WEIGHT +
      (rowSpan > 0 ? CUT_PENALTY + (useOnDieSpines ? 0 : (avgColsPerRow - minC) * 14) : 0)
    );
  };

  const netCostCache = new Float64Array(netList.length);
  let currentCost = 0;
  for (const ni of activeNetIds) {
    const c = evalSingleNetCost(ni);
    netCostCache[ni] = c;
    currentCost += c;
  }

  // Helper to evaluate delta cost for swapping two gate indices gA and gB incrementally
  const touchedMark = new Int32Array(netList.length);
  let markEpoch = 1;
  const touchedBuf: number[] = [];

  const evalSwapDelta = (gA: number, gB: number): number => {
    markEpoch++;
    touchedBuf.length = 0;
    const incA = activeGateNets[gA];
    const incB = activeGateNets[gB];
    for (let i = 0; i < incA.length; i++) {
      const ni = incA[i];
      if (touchedMark[ni] !== markEpoch) {
        touchedMark[ni] = markEpoch;
        touchedBuf.push(ni);
      }
    }
    for (let i = 0; i < incB.length; i++) {
      const ni = incB[i];
      if (touchedMark[ni] !== markEpoch) {
        touchedMark[ni] = markEpoch;
        touchedBuf.push(ni);
      }
    }

    // Tentatively swap slots
    const rA = slotRow[gA];
    const cA = slotCol[gA];
    slotRow[gA] = slotRow[gB];
    slotCol[gA] = slotCol[gB];
    slotRow[gB] = rA;
    slotCol[gB] = cA;

    let delta = 0;
    for (let i = 0; i < touchedBuf.length; i++) {
      const ni = touchedBuf[i];
      delta += evalSingleNetCost(ni) - netCostCache[ni];
    }

    // Revert tentative swap
    slotRow[gB] = slotRow[gA];
    slotCol[gB] = slotCol[gA];
    slotRow[gA] = rA;
    slotCol[gA] = cA;
    return delta;
  };

  const commitSwap = (gA: number, gB: number, delta: number) => {
    const rA = slotRow[gA];
    const cA = slotCol[gA];
    const rB = slotRow[gB];
    const cB = slotCol[gB];
    rowSlots[rA][cA] = gB;
    rowSlots[rB][cB] = gA;
    slotRow[gA] = rB;
    slotCol[gA] = cB;
    slotRow[gB] = rA;
    slotCol[gB] = cA;
    for (let i = 0; i < touchedBuf.length; i++) {
      const ni = touchedBuf[i];
      netCostCache[ni] = evalSingleNetCost(ni);
    }
    currentCost += delta;
  };

  // Step 2: Fast greedy horizontal + vertical neighbor swap polish (both 'barycenter' and warm-up for 'annealing')
  const runGreedyPolish = (maxPasses: number) => {
    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (let r = 0; r < numRows; r++) {
        const row = rowSlots[r];
        for (let c = 0; c + 1 < row.length; c++) {
          const gA = row[c];
          const gB = row[c + 1];
          const delta = evalSwapDelta(gA, gB);
          if (delta < -0.5) {
            commitSwap(gA, gB, delta);
            improved = true;
          }
        }
        // Also test direct vertical swaps with row r + 1 at the same column (collapses inter-row cuts!)
        if (r + 1 < numRows) {
          const nextRow = rowSlots[r + 1];
          const minCols = Math.min(row.length, nextRow.length);
          for (let c = 0; c < minCols; c++) {
            const gA = row[c];
            const gB = nextRow[c];
            const delta = evalSwapDelta(gA, gB);
            if (delta < -0.5) {
              commitSwap(gA, gB, delta);
              improved = true;
            }
          }
        }
      }
      if (!improved) break;
    }
  };

  runGreedyPolish(4);

  // Step 3: Full Simulated Annealing HPWL + Inter-Row Cut Optimizer
  // Temperature is calibrated to single-swap ΔE (independent of chip size n) so even 300-gate CPUs converge sharply!
  if (strategy === 'annealing' && activeNetIds.length > 0) {
    const rand = mulberry32(0x51a7e001 ^ (n * 2654435761));
    let bestCost = currentCost;
    let bestRowSlots = rowSlots.map((r) => [...r]);

    const totalMoves = Math.min(20000, Math.max(2000, n * 68));
    const tStart = 420;
    const tEnd = 1.2;
    const coolRatio = Math.pow(tEnd / tStart, 1 / totalMoves);
    let temp = tStart;

    for (let step = 0; step < totalMoves; step++) {
      const r1 = Math.floor(rand() * numRows);
      const c1 = Math.floor(rand() * rowSizes[r1]);
      let r2 = r1;
      if (numRows > 1 && rand() < 0.55) {
        r2 = Math.floor(rand() * numRows);
      }
      const c2 = Math.floor(rand() * rowSizes[r2]);
      if (r1 === r2 && c1 === c2) {
        temp *= coolRatio;
        continue;
      }
      const gA = rowSlots[r1][c1];
      const gB = rowSlots[r2][c2];
      const delta = evalSwapDelta(gA, gB);
      if (delta <= 0 || rand() < Math.exp(-delta / Math.max(0.5, temp))) {
        commitSwap(gA, gB, delta);
        if (currentCost < bestCost - 0.5) {
          bestCost = currentCost;
          bestRowSlots = rowSlots.map((r) => [...r]);
        }
      }
      temp *= coolRatio;
    }

    // Restore best SA state and apply a final 2-pass deterministic quench
    for (let r = 0; r < numRows; r++) {
      for (let c = 0; c < bestRowSlots[r].length; c++) {
        const gi = bestRowSlots[r][c];
        rowSlots[r][c] = gi;
        slotRow[gi] = r;
        slotCol[gi] = c;
      }
    }
    currentCost = 0;
    for (const ni of activeNetIds) {
      const c = evalSingleNetCost(ni);
      netCostCache[ni] = c;
      currentCost += c;
    }
    runGreedyPolish(3);

    return rowSlots.map((row) => row.map((gi) => synth.gates[gi]));
  }

  return rowSlots.map((row) => row.map((gi) => synth.gates[gi]));
}

function buildGoldenSpiceForGates(topCellName: string, gates: SynthGate[]): {
  spiceText: string;
  mosfetCount: number;
} {
  const spiceLines: string[] = [
    `* Auto-Synthesized Golden Reference SPICE — ${topCellName}`,
    `* Gates: ${gates.map((g) => `${g.id}:${g.kind}`).join(', ')}`,
  ];
  let mIdx = 1;
  let mosfetCount = 0;
  for (const g of gates) {
    if (g.kind === 'INV') {
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[0]} VDD VDD PMOS W=8 L=2`);
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[0]} GND GND NMOS W=6 L=2`);
      mosfetCount += 2;
    } else if (g.kind === 'NAND2') {
      const mid = `${g.id}_NSER`;
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[0]} VDD VDD PMOS W=8 L=2`);
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[1]} VDD VDD PMOS W=8 L=2`);
      spiceLines.push(`M${mIdx++} ${mid} ${g.inputs[0]} GND GND NMOS W=6 L=2`);
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[1]} ${mid} GND NMOS W=6 L=2`);
      mosfetCount += 4;
    } else {
      const mid = `${g.id}_PSER`;
      spiceLines.push(`M${mIdx++} ${mid} ${g.inputs[0]} VDD VDD PMOS W=8 L=2`);
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[1]} ${mid} VDD PMOS W=8 L=2`);
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[0]} GND GND NMOS W=6 L=2`);
      spiceLines.push(`M${mIdx++} ${g.output} ${g.inputs[1]} GND GND NMOS W=6 L=2`);
      mosfetCount += 4;
    }
  }
  return { spiceText: spiceLines.join('\n'), mosfetCount };
}

/**
 * Places and routes any canonical CMOS gate netlist (from either real Yosys WASM
 * or the instant built-in Boolean mapper) into a 0-DRC, 100% LVS-clean hierarchical
 * SREF standard-cell layout supporting selectable VLSI P&R strategies:
 *  - Placement: Topological, Barycenter Force-Directed, or Simulated Annealing (HPWL)
 *  - Row Architecture: Standard unidirectional rows OR ASIC Flipped Shared-Rail (`flipY`) rows
 *  - Routing: Left-Edge Packed M2 channel OR Dedicated Track-per-Net educational mode
 */
export function placeAndRouteSynthNetlist(
  synth: SynthNetlist,
  tech: TechFile,
  customCellName?: string,
  meta?: PlaceAndRouteMeta
): RtlSynthResult {
  const topCellName =
    customCellName?.trim().replace(/[^A-Za-z0-9_]/g, '_').toUpperCase() ||
    synth.topCellName;

  const prOptions: Required<RtlPlaceAndRouteOptions> = {
    placement: meta?.prOptions?.placement ?? DEFAULT_PR_OPTIONS.placement,
    rowCount: meta?.prOptions?.rowCount ?? DEFAULT_PR_OPTIONS.rowCount,
    rowStyle: meta?.prOptions?.rowStyle ?? DEFAULT_PR_OPTIONS.rowStyle,
    routing: meta?.prOptions?.routing ?? DEFAULT_PR_OPTIONS.routing,
  };

  const { spiceText, mosfetCount } = buildGoldenSpiceForGates(topCellName, synth.gates);
  const maxGates = meta?.maxPhysicalGates ?? 300;
  const engine = meta?.engine ?? 'builtin';

  if (synth.gates.length > maxGates) {
    return {
      topCellName,
      primaryInputs: synth.primaryInputs,
      primaryOutputs: synth.primaryOutputs,
      gates: synth.gates,
      boxes: [],
      labels: [],
      instances: [],
      cellLibrary: {},
      goldenSpiceNetlist: spiceText,
      engine,
      yosysVersion: meta?.yosysVersion,
      gateLevelVerilog: meta?.gateLevelVerilog,
      yosysLog: meta?.yosysLog,
      sequentialCellCount: meta?.sequentialCellCount,
      maxGatesExceeded: true,
      prOptions,
      stats: {
        gateCount: synth.gates.length,
        mosfetCount,
        netCount: new Set(synth.gates.flatMap((g) => [...g.inputs, g.output])).size + 2,
        rowCount: 0,
        rowWidthLambda: 0,
        totalHeightLambda: 0,
        hpwlLambda: 0,
        totalTrackCount: 0,
        interRowNetCount: 0,
        dieAreaUm2: 0,
      },
    };
  }

  const stdSpecs = buildUnifiedStdCellSpecs();
  const cellLibrary: Record<string, CellDefinition> = {};
  const instances: CellInstance[] = [];
  const topBoxes: LayoutBox[] = [];
  const topLabels: LayoutLabel[] = [];

  const maxMetalLayers = tech.maxMetalLayers ?? 5;
  const useOtcM4 = prOptions.routing === 'over_the_cell' && maxMetalLayers >= 4;
  const useOtcM5 = prOptions.routing === 'over_the_cell' && maxMetalLayers >= 5;
  const effectiveMaxMetal: 3 | 4 | 5 = useOtcM5 ? 5 : useOtcM4 ? 4 : 3;

  // Run selected placement algorithm (Topological / Barycenter / Simulated Annealing HPWL)
  const rowGates = placeGatesIntoRows(synth, prOptions.placement, prOptions.rowCount, useOtcM5);
  const rowCount = rowGates.length;
  const useFlippedShared = prOptions.rowStyle === 'flipped_shared' && rowCount >= 2;

  interface PlacedCellDraft {
    gate: SynthGate;
    spec: StdCellSpec;
    rowIdx: number;
    x: number;
    globalIdx: number;
    flipY: boolean;
  }
  interface PinDraft {
    net: string;
    rowIdx: number;
    x: number;
    /** Offset relative to the row's bottom origin (0..40) AFTER applying flipY if any */
    relY: number;
  }

  const placedCells: PlacedCellDraft[] = [];
  const allPins: PinDraft[] = [];
  const rowWidths: number[] = [];

  let globalIdx = 0;
  for (let r = 0; r < rowCount; r++) {
    const isFlippedRow = useFlippedShared && r % 2 === 1;
    let curX = 0;
    for (const g of rowGates[r]) {
      const spec = stdSpecs[g.kind];
      cellLibrary[spec.id] = spec.def;
      placedCells.push({
        gate: g,
        spec,
        rowIdx: r,
        x: curX,
        globalIdx: globalIdx++,
        flipY: isFlippedRow,
      });

      const mapPinY = (localY: number) => (isFlippedRow ? 40 - localY : localY);
      if (g.kind === 'INV') {
        allPins.push({ net: g.inputs[0], rowIdx: r, x: curX + spec.pins.A.x, relY: mapPinY(spec.pins.A.y) });
        allPins.push({ net: g.output, rowIdx: r, x: curX + spec.pins.Y.x, relY: mapPinY(spec.pins.Y.y) });
      } else {
        allPins.push({ net: g.inputs[0], rowIdx: r, x: curX + spec.pins.A.x, relY: mapPinY(spec.pins.A.y) });
        allPins.push({ net: g.inputs[1], rowIdx: r, x: curX + spec.pins.B.x, relY: mapPinY(spec.pins.B.y) });
        allPins.push({ net: g.output, rowIdx: r, x: curX + spec.pins.Y.x, relY: mapPinY(spec.pins.Y.y) });
      }
      curX += spec.widthLambda;
    }
    rowWidths.push(Math.max(26, curX));
  }

  const maxRowWidth = Math.max(26, ...rowWidths);
  const m1MinSp = tech.layers.metal1?.minSpacingLambda ?? 3;
  const m2MinSp = tech.layers.metal2?.minSpacingLambda ?? 4;
  const m3MinSp = tech.layers.metal3?.minSpacingLambda ?? 4;
  const m4MinSp = tech.layers.metal4?.minSpacingLambda ?? 4;
  const m5MinSp = tech.layers.metal5?.minSpacingLambda ?? 4;
  const m5MinW = Math.max(4, tech.layers.metal5?.minWidthLambda ?? 4);
  const m5Half = Math.ceil(m5MinW / 2);
  const via4MinSp = tech.layers.via4?.minSpacingLambda ?? 3;
  const nwellMinSp = tech.layers.nwell?.minSpacingLambda ?? 6;

  const m1Gap = Math.max(4, m1MinSp + 1);
  const trackPitch = useOtcM4
    ? Math.max(9, m2MinSp + 5, m4MinSp + 5)
    : Math.max(9, m2MinSp + 5);
  const spinePitch = Math.max(8, m3MinSp + 5);
  const m5ColPitch = Math.max(m5Half * 2 + m5MinSp + 1, 2 + via4MinSp + 4, 9);

  // Over-the-Cell horizontal M4 track Y offsets inside each 40λ standard-cell row
  // (4 tracks at +6, +15, +24, +33 for standard m4MinSp=4λ -> 5λ inter-track gap & 9λ gap across flipped pair!)
  const otcOffsets: number[] = [];
  if (useOtcM4) {
    const otcPitch = Math.max(9, m4MinSp + 5);
    for (let oy = 6; oy <= 34; oy += otcPitch) {
      otcOffsets.push(oy);
    }
  }

  const vddStrapX1 = -m1Gap - 4;
  const vddStrapX2 = -m1Gap;
  const vddTieX = -m1Gap - 2;

  const gndStrapX1 = maxRowWidth + m1Gap;
  const gndStrapX2 = maxRowWidth + m1Gap + 4;
  const gndTieX = maxRowWidth + m1Gap + 2;

  const spineBaseX = gndStrapX2 + m3MinSp + 4;

  // Detect constant tie references to VDD / GND
  const needsVddTie = allPins.some((p) => p.net === 'VDD');
  const needsGndTie = allPins.some((p) => p.net === 'GND');
  if (needsVddTie) {
    allPins.push({ net: 'VDD', rowIdx: 0, x: vddTieX, relY: 36 });
  }
  if (needsGndTie) {
    allPins.push({ net: 'GND', rowIdx: 0, x: gndTieX, relY: 2 });
  }

  // Group pins by signal net & allocate vertical inter-row spines:
  // - Classic M1-M3 / 4M PDK: right-edge M3 spines
  // - Over-the-Cell M2-M5 (5M/6M PDK): Manhattan vertical M5 spines packed directly OVER the silicon die near pin centroids!
  const netPinsMap = new Map<string, PinDraft[]>();
  for (const p of allPins) {
    const arr = netPinsMap.get(p.net) || [];
    arr.push(p);
    netPinsMap.set(p.net, arr);
  }
  const allNetNames = Array.from(netPinsMap.keys()).sort();

  const netSpineX = new Map<string, number>();
  let spineCounter = 0;
  const usedM5ColXs = new Set<number>();

  if (useOtcM5) {
    interface InterRowReq {
      netName: string;
      minRow: number;
      maxRow: number;
      centroidX: number;
    }
    const interReqs: InterRowReq[] = [];
    for (const netName of allNetNames) {
      const pins = netPinsMap.get(netName)!;
      let minRow = Infinity;
      let maxRow = -Infinity;
      let sumX = 0;
      for (const p of pins) {
        if (p.rowIdx < minRow) minRow = p.rowIdx;
        if (p.rowIdx > maxRow) maxRow = p.rowIdx;
        sumX += p.x;
      }
      if (maxRow > minRow) {
        interReqs.push({
          netName,
          minRow,
          maxRow,
          centroidX: sumX / pins.length,
        });
      }
    }
    // Pack longer vertical spans first so they claim optimal centroid M5 columns; short spans fill gaps!
    interReqs.sort(
      (a, b) =>
        b.maxRow - b.minRow - (a.maxRow - a.minRow) ||
        a.centroidX - b.centroidX ||
        a.netName.localeCompare(b.netName)
    );

    const onDieCandXs: number[] = [];
    for (let x = 6; x <= maxRowWidth - 6; x += m5ColPitch) {
      onDieCandXs.push(x);
    }
    const onDieIntervals: Array<Array<{ minRow: number; maxRow: number }>> = onDieCandXs.map(
      () => []
    );
    const overflowCols: Array<{ x: number; intervals: Array<{ minRow: number; maxRow: number }> }> =
      [];
    const overflowBaseX = gndStrapX2 + m5MinSp + 4;

    const fitsInterval = (
      ivs: Array<{ minRow: number; maxRow: number }>,
      minRow: number,
      maxRow: number
    ) => ivs.every((iv) => iv.maxRow < minRow || maxRow < iv.minRow);

    for (const req of interReqs) {
      let bestCol = -1;
      let bestDist = Infinity;
      for (let c = 0; c < onDieCandXs.length; c++) {
        if (!fitsInterval(onDieIntervals[c], req.minRow, req.maxRow)) continue;
        const dist = Math.abs(onDieCandXs[c] - req.centroidX);
        if (dist < bestDist) {
          bestDist = dist;
          bestCol = c;
        }
      }
      if (bestCol >= 0) {
        const sx = onDieCandXs[bestCol];
        onDieIntervals[bestCol].push({ minRow: req.minRow, maxRow: req.maxRow });
        netSpineX.set(req.netName, sx);
        usedM5ColXs.add(sx);
      } else {
        let ovCol = overflowCols.find((oc) => fitsInterval(oc.intervals, req.minRow, req.maxRow));
        if (!ovCol) {
          ovCol = {
            x: overflowBaseX + overflowCols.length * m5ColPitch,
            intervals: [],
          };
          overflowCols.push(ovCol);
        }
        ovCol.intervals.push({ minRow: req.minRow, maxRow: req.maxRow });
        netSpineX.set(req.netName, ovCol.x);
        usedM5ColXs.add(ovCol.x);
      }
      spineCounter++;
    }
  } else {
    for (const netName of allNetNames) {
      const pins = netPinsMap.get(netName)!;
      const distinctRows = new Set(pins.map((p) => p.rowIdx));
      if (distinctRows.size > 1) {
        netSpineX.set(netName, spineBaseX + spineCounter * spinePitch);
        spineCounter++;
      }
    }
  }

  // Per-row horizontal track assignment:
  // - 'left_edge': Classic Left-Edge M2 channel packing
  // - 'dedicated': Dedicated M2 track per net (educational trace)
  // - 'over_the_cell': 4 over-cell M4 tracks inside every 40λ row + dual stacked M2/M4 channel tracks!
  interface RowTrackSegment {
    net: string;
    pins: PinDraft[];
    spineX?: number;
    segX1: number;
    segX2: number;
    trackIdx: number;
    layer: 'metal2' | 'metal4';
    overCell: boolean;
  }

  const rowSegments: RowTrackSegment[][] = Array.from({ length: rowCount }, () => []);
  const rowTrackCounts: number[] = new Array(rowCount).fill(useOtcM4 ? 0 : 1);
  let totalTrackCount = 0;
  let m4TrackCount = 0;

  for (let r = 0; r < rowCount; r++) {
    const segs: RowTrackSegment[] = [];
    for (const netName of allNetNames) {
      const pinsInRow = netPinsMap.get(netName)!.filter((p) => p.rowIdx === r);
      if (pinsInRow.length === 0) continue;
      const sx = netSpineX.get(netName);
      const xs = pinsInRow.map((p) => p.x);
      if (sx !== undefined) xs.push(sx);
      segs.push({
        net: netName,
        pins: pinsInRow,
        spineX: sx,
        segX1: Math.min(...xs) - 2,
        segX2: Math.max(...xs) + 2,
        trackIdx: 0,
        layer: 'metal2',
        overCell: false,
      });
    }

    if (useOtcM4) {
      const horizClearance = Math.max(m2MinSp, m4MinSp) + 2;
      const otcSlots: Array<Array<{ x1: number; x2: number }>> = otcOffsets.map(() => []);

      const mustM4: RowTrackSegment[] = [];
      const flexSegs: RowTrackSegment[] = [];
      for (const s of segs) {
        if (useOtcM5 && s.spineX !== undefined) {
          mustM4.push(s);
        } else {
          flexSegs.push(s);
        }
      }
      mustM4.sort((a, b) => a.segX1 - b.segX1 || a.segX2 - b.segX2);
      flexSegs.sort((a, b) => a.segX1 - b.segX1 || a.segX2 - b.segX2);

      const tryPackOtc = (seg: RowTrackSegment): boolean => {
        for (let t = 0; t < otcSlots.length; t++) {
          const fits = otcSlots[t].every(
            (iv) => seg.segX2 + horizClearance <= iv.x1 || iv.x2 + horizClearance <= seg.segX1
          );
          if (fits) {
            otcSlots[t].push({ x1: seg.segX1, x2: seg.segX2 });
            seg.layer = 'metal4';
            seg.overCell = true;
            seg.trackIdx = t;
            return true;
          }
        }
        return false;
      };

      const overflowMustM4: RowTrackSegment[] = [];
      for (const s of mustM4) {
        if (!tryPackOtc(s)) overflowMustM4.push(s);
      }
      const overflowFlex: RowTrackSegment[] = [];
      for (const s of flexSegs) {
        if (!tryPackOtc(s)) overflowFlex.push(s);
      }

      // Pack channel overflow across dual insulated M2 & M4 planes sharing identical Y slots!
      const chanM4RightEdges: number[] = [];
      const chanM2RightEdges: number[] = [];

      const packOnPlane = (rightEdges: number[], seg: RowTrackSegment): number => {
        for (let t = 0; t < rightEdges.length; t++) {
          if (rightEdges[t] + horizClearance <= seg.segX1) {
            rightEdges[t] = seg.segX2;
            return t;
          }
        }
        return -1;
      };

      for (const s of overflowMustM4) {
        let assigned = packOnPlane(chanM4RightEdges, s);
        if (assigned === -1) {
          assigned = chanM4RightEdges.length;
          chanM4RightEdges.push(s.segX2);
        }
        s.layer = 'metal4';
        s.overCell = false;
        s.trackIdx = assigned;
      }

      for (const s of overflowFlex) {
        const m2Idx = packOnPlane(chanM2RightEdges, s);
        if (m2Idx !== -1) {
          s.layer = 'metal2';
          s.overCell = false;
          s.trackIdx = m2Idx;
          continue;
        }
        const m4Idx = packOnPlane(chanM4RightEdges, s);
        if (m4Idx !== -1) {
          s.layer = 'metal4';
          s.overCell = false;
          s.trackIdx = m4Idx;
          continue;
        }
        // Open a new track on whichever plane has fewer tracks (keeps channel height = max(M2, M4) minimal!)
        if (chanM2RightEdges.length <= chanM4RightEdges.length) {
          s.layer = 'metal2';
          s.overCell = false;
          s.trackIdx = chanM2RightEdges.length;
          chanM2RightEdges.push(s.segX2);
        } else {
          s.layer = 'metal4';
          s.overCell = false;
          s.trackIdx = chanM4RightEdges.length;
          chanM4RightEdges.push(s.segX2);
        }
      }

      const otcUsed = otcSlots.filter((s) => s.length > 0).length;
      const chanHeightTracks = Math.max(chanM2RightEdges.length, chanM4RightEdges.length);
      rowTrackCounts[r] = chanHeightTracks;
      m4TrackCount += otcUsed + chanM4RightEdges.length;
      totalTrackCount += otcUsed + chanM4RightEdges.length + chanM2RightEdges.length;
    } else if (prOptions.routing === 'dedicated') {
      segs.sort((a, b) => a.net.localeCompare(b.net));
      segs.forEach((seg, idx) => {
        seg.trackIdx = idx;
      });
      rowTrackCounts[r] = Math.max(1, segs.length);
      totalTrackCount += rowTrackCounts[r];
    } else {
      // Classic Left-Edge Algorithm: pack non-overlapping horizontal M2 tracks with safe spacing
      segs.sort((a, b) => a.segX1 - b.segX1 || a.segX2 - b.segX2);
      const trackRightEdges: number[] = [];
      const m2HorizClearance = m2MinSp + 2;
      for (const seg of segs) {
        let assigned = -1;
        for (let t = 0; t < trackRightEdges.length; t++) {
          if (trackRightEdges[t] + m2HorizClearance <= seg.segX1) {
            assigned = t;
            trackRightEdges[t] = seg.segX2;
            break;
          }
        }
        if (assigned === -1) {
          assigned = trackRightEdges.length;
          trackRightEdges.push(seg.segX2);
        }
        seg.trackIdx = assigned;
      }
      rowTrackCounts[r] = Math.max(1, trackRightEdges.length);
      totalTrackCount += rowTrackCounts[r];
    }

    rowSegments[r] = segs;
  }

  // Compute exact bottom Y origin & routing direction for every row
  // - Standard rows: every row routes UP into its channel at rowY[r] + 48 + trackIdx * trackPitch (collapses cleanly if 0 channel tracks!)
  // - Flipped Shared-Rail rows: rows pair back-to-back (Row 2k bottom normal, Row 2k+1 top flippedY)
  //   sharing ONE merged N-Well (y+18..y+62) & ONE central VDD bus (y+34..y+46)!
  //   Row 2k routes DOWN into its bottom channel; Row 2k+1 routes UP into its top channel -> ZERO collisions!
  const rowBottomY: number[] = new Array(rowCount).fill(0);
  const rowChannelDir: Array<1 | -1> = new Array(rowCount).fill(1);
  const rowChannelBaseY: number[] = new Array(rowCount).fill(48);
  const interRowPad = Math.max(14, nwellMinSp + 8);

  if (!useFlippedShared) {
    for (let r = 0; r < rowCount; r++) {
      if (r > 0) {
        const prevTopY =
          rowTrackCounts[r - 1] > 0
            ? rowChannelBaseY[r - 1] + (rowTrackCounts[r - 1] - 1) * trackPitch + 2
            : rowBottomY[r - 1] + 40;
        rowBottomY[r] = prevTopY + interRowPad;
      }
      rowChannelDir[r] = 1;
      rowChannelBaseY[r] = rowBottomY[r] + 48;
    }
  } else {
    // Pair 0..P-1: each pair occupies 80λ vertically (Row 2p: 0..40, Row 2p+1: 40..80 flipped!)
    // Reserve space below Row 0 only if Row 0 actually needs downward channel tracks!
    let curPairBaseY =
      rowTrackCounts[0] > 0 ? (rowTrackCounts[0] - 1) * trackPitch + 16 : 0;
    for (let r = 0; r < rowCount; r++) {
      const isTopOfPair = r % 2 === 1;
      if (!isTopOfPair) {
        const hasPartnerAbove = r + 1 < rowCount;
        if (r > 0) {
          const prevHasChan = rowTrackCounts[r - 1] > 0;
          const prevTopY = prevHasChan
            ? rowChannelBaseY[r - 1] + (rowTrackCounts[r - 1] - 1) * trackPitch + 2
            : rowBottomY[r - 1] + 40;
          if (hasPartnerAbove && rowTrackCounts[r] > 0) {
            // Previous row (r - 1) routed UP (or over-cell); current row (r) routes DOWN -> separate tracks cleanly!
            const myDownChanH = (rowTrackCounts[r] - 1) * trackPitch + 12;
            const sepPad = prevHasChan ? trackPitch : interRowPad;
            curPairBaseY = prevTopY + sepPad + myDownChanH;
          } else {
            // Trailing single row or 0 downward channel tracks -> compact interRowPad
            curPairBaseY = prevTopY + interRowPad;
          }
        }
        rowBottomY[r] = curPairBaseY;
        if (hasPartnerAbove) {
          // Bottom of a flipped pair routes DOWN cleanly below GND rail
          rowChannelDir[r] = -1;
          rowChannelBaseY[r] = rowBottomY[r] - 10;
        } else {
          // Odd trailing single row routes UP like a normal row
          rowChannelDir[r] = 1;
          rowChannelBaseY[r] = rowBottomY[r] + 48;
        }
      } else {
        // Top flipped partner abuts directly at pairBaseY + 40 (inst.y = pairBaseY + 80 with flipY: true!)
        rowBottomY[r] = curPairBaseY + 40;
        rowChannelDir[r] = 1;
        rowChannelBaseY[r] = rowBottomY[r] + 48;
      }
    }
  }

  // Instantiate all SREF standard cells at their exact (x, y) and orientation (flipY for shared-rail pairs!)
  const stamp = Date.now().toString(36);
  for (const c of placedCells) {
    instances.push({
      id: `synth-inst-${c.globalIdx}-${stamp}`,
      cellId: c.spec.id,
      name: `${c.gate.id}_${c.gate.kind}`,
      x: c.x,
      y: c.flipY ? rowBottomY[c.rowIdx] + 40 : rowBottomY[c.rowIdx],
      flipX: false,
      flipY: c.flipY,
      rot90: 0,
      labelMode: 'none',
    });
  }

  let rIdx = 0;
  const addBox = (layer: LayoutBox['layer'], x1: number, y1: number, x2: number, y2: number) => {
    topBoxes.push({
      id: `synth-rt-${rIdx++}`,
      layer,
      x1: Math.round(Math.min(x1, x2)),
      y1: Math.round(Math.min(y1, y2)),
      x2: Math.round(Math.max(x1, x2)),
      y2: Math.round(Math.max(y1, y2)),
    });
  };

  // Helper returning each row's exact VDD and GND M1 rail Y bounds
  const rowVddRange = (r: number): [number, number] => {
    const isFlip = useFlippedShared && r % 2 === 1;
    return isFlip
      ? [rowBottomY[r] + 2, rowBottomY[r] + 6] // local 34..38 flipped around +40 -> 2..6 (abuts bottom row's 34..38!)
      : [rowBottomY[r] + 34, rowBottomY[r] + 38];
  };
  const rowGndRange = (r: number): [number, number] => {
    const isFlip = useFlippedShared && r % 2 === 1;
    return isFlip
      ? [rowBottomY[r] + 36, rowBottomY[r] + 40] // local 0..4 flipped around +40 -> 36..40
      : [rowBottomY[r], rowBottomY[r] + 4];
  };

  // In Flipped Shared-Rail mode, bridge every back-to-back pair's VDD rails (y+34..38 & y+42..46)
  // into ONE solid continuous 12λ shared VDD bus (zero M1 spacing error & zero contact clash!)
  if (useFlippedShared) {
    for (let r = 0; r + 1 < rowCount; r += 2) {
      const pairW = Math.max(rowWidths[r], rowWidths[r + 1]);
      addBox('metal1', 0, rowBottomY[r] + 34, pairW, rowBottomY[r] + 46);
    }
  }

  // Emit continuous pure-M1 power straps when multi-row or when constant VDD/GND ties exist
  if (rowCount > 1 || needsVddTie) {
    const [firstVddY1] = rowVddRange(0);
    const [, lastVddY2] = rowVddRange(rowCount - 1);
    addBox('metal1', vddStrapX1, firstVddY1, vddStrapX2, lastVddY2);
    for (let r = 0; r < rowCount; r++) {
      const [vy1, vy2] = rowVddRange(r);
      addBox('metal1', vddStrapX1, vy1, 0, vy2);
    }
  }
  if (rowCount > 1 || needsGndTie) {
    const [firstGndY1] = rowGndRange(0);
    const [, lastGndY2] = rowGndRange(rowCount - 1);
    addBox('metal1', gndStrapX1, firstGndY1, gndStrapX2, lastGndY2);
    for (let r = 0; r < rowCount; r++) {
      const [gy1, gy2] = rowGndRange(r);
      addBox('metal1', rowWidths[r], gy1, gndStrapX2, gy2);
    }
  }

  // Supply Port Labels on the continuous abutted VDD & GND rails of Row 0
  const [v0y1, v0y2] = rowVddRange(0);
  const [g0y1, g0y2] = rowGndRange(0);
  topLabels.push(
    { id: 'synth-lbl-vdd', text: 'VDD', x: 4, y: Math.round((v0y1 + v0y2) / 2), layer: 'metal1' },
    { id: 'synth-lbl-gnd', text: 'GND', x: 4, y: Math.round((g0y1 + g0y2) / 2), layer: 'metal1' }
  );

  // Route every row's M1->Via1->M2->Via2->M3 pin trunks and M2 channel tracks, while computing exact HPWL!
  const labeledNets = new Set<string>(['VDD', 'GND']);
  const spineTrackYs = new Map<string, number[]>();
  const netBbox = new Map<string, { minX: number; maxX: number; minY: number; maxY: number }>();

  const touchNetBbox = (net: string, x: number, y: number) => {
    const cur = netBbox.get(net);
    if (!cur) {
      netBbox.set(net, { minX: x, maxX: x, minY: y, maxY: y });
    } else {
      if (x < cur.minX) cur.minX = x;
      if (x > cur.maxX) cur.maxX = x;
      if (y < cur.minY) cur.minY = y;
      if (y > cur.maxY) cur.maxY = y;
    }
  };

  for (let r = 0; r < rowCount; r++) {
    const dir = rowChannelDir[r];
    for (const seg of rowSegments[r]) {
      const trackY = seg.overCell
        ? rowBottomY[r] + otcOffsets[seg.trackIdx]
        : rowChannelBaseY[r] + dir * seg.trackIdx * trackPitch;

      for (const pin of seg.pins) {
        const py = rowBottomY[r] + pin.relY;
        touchNetBbox(seg.net, pin.x, py);
        // Pin launch via stack (M1 already exists at every std-cell pin pad & tie strap)
        addBox('via1', pin.x - 1, py - 1, pin.x + 1, py + 1);
        addBox('metal2', pin.x - 2, py - 2, pin.x + 2, py + 2);
        addBox('via2', pin.x - 1, py - 1, pin.x + 1, py + 1);
        addBox(
          'metal3',
          pin.x - 2,
          Math.min(py, trackY) - 2,
          pin.x + 2,
          Math.max(py, trackY) + 2
        );
        if (seg.layer === 'metal4') {
          // Climb M3 -> Via3 -> M4 horizontal over-the-cell or stacked channel track
          addBox('via3', pin.x - 1, trackY - 1, pin.x + 1, trackY + 1);
          addBox('metal4', pin.x - 2, trackY - 2, pin.x + 2, trackY + 2);
        } else {
          // Drop Via2 onto the horizontal M2 channel track at trackY
          addBox('via2', pin.x - 1, trackY - 1, pin.x + 1, trackY + 1);
          addBox('metal2', pin.x - 2, trackY - 2, pin.x + 2, trackY + 2);
        }
      }

      if (seg.spineX !== undefined) {
        if (useOtcM5) {
          // Connect horizontal M4 track up to vertical over-the-cell M5 spine via Via4
          addBox('via4', seg.spineX - 1, trackY - 1, seg.spineX + 1, trackY + 1);
          addBox('metal4', seg.spineX - 2, trackY - 2, seg.spineX + 2, trackY + 2);
          addBox('metal5', seg.spineX - m5Half, trackY - 2, seg.spineX + m5Half, trackY + 2);
        } else if (seg.layer === 'metal4') {
          // 4M PDK: connect horizontal M4 track down to vertical right-edge M3 spine via Via3
          addBox('via3', seg.spineX - 1, trackY - 1, seg.spineX + 1, trackY + 1);
          addBox('metal4', seg.spineX - 2, trackY - 2, seg.spineX + 2, trackY + 2);
          addBox('metal3', seg.spineX - 2, trackY - 2, seg.spineX + 2, trackY + 2);
        } else {
          addBox('via2', seg.spineX - 1, trackY - 1, seg.spineX + 1, trackY + 1);
          addBox('metal2', seg.spineX - 2, trackY - 2, seg.spineX + 2, trackY + 2);
        }
        const list = spineTrackYs.get(seg.net) || [];
        list.push(trackY);
        spineTrackYs.set(seg.net, list);
      }

      addBox(seg.layer, seg.segX1, trackY - 2, seg.segX2, trackY + 2);

      if (!labeledNets.has(seg.net)) {
        labeledNets.add(seg.net);
        const rawMidX = Math.round((seg.segX1 + Math.min(seg.segX2, maxRowWidth)) / 2);
        const labelX = Math.max(seg.segX1 + 2, Math.min(seg.segX2 - 2, rawMidX));
        topLabels.push({
          id: `synth-lbl-${seg.net}`,
          text: seg.net,
          x: labelX,
          y: trackY,
          layer: seg.layer,
        });
      }
    }
  }

  // Emit collision-free vertical spines connecting inter-row nets (M5 over-cell in 5M/6M OTC, else M3)
  const spineLayer: LayoutBox['layer'] = useOtcM5 ? 'metal5' : 'metal3';
  const spineHalfW = useOtcM5 ? m5Half : 2;
  for (const [netName, ys] of spineTrackYs.entries()) {
    const sx = netSpineX.get(netName);
    if (sx === undefined || ys.length < 2) continue;
    const minY = Math.min(...ys) - 2;
    const maxY = Math.max(...ys) + 2;
    addBox(spineLayer, sx - spineHalfW, minY, sx + spineHalfW, maxY);
  }

  // Compute exact HPWL (Half-Perimeter Wirelength in λ) across all signal nets
  let hpwlLambda = 0;
  for (const [net, bb] of netBbox.entries()) {
    if (net === 'VDD' || net === 'GND') continue;
    hpwlLambda += (bb.maxX - bb.minX) + (bb.maxY - bb.minY);
  }

  // Compute true tight bounding width & height across all cells and routing
  let minYAll = 0;
  let maxYAll = 40;
  for (let r = 0; r < rowCount; r++) {
    minYAll = Math.min(minYAll, rowBottomY[r]);
    maxYAll = Math.max(maxYAll, rowBottomY[r] + 40);
    if (rowTrackCounts[r] > 0) {
      const farTrackY =
        rowChannelBaseY[r] + rowChannelDir[r] * (rowTrackCounts[r] - 1) * trackPitch;
      minYAll = Math.min(minYAll, farTrackY - 4);
      maxYAll = Math.max(maxYAll, farTrackY + 6);
    }
  }

  let totalLeftX = rowCount > 1 || needsVddTie ? vddStrapX1 : 0;
  let totalRightX = rowCount > 1 || needsGndTie ? gndStrapX2 : maxRowWidth;
  if (!useOtcM5 && spineCounter > 0) {
    totalRightX = Math.max(totalRightX, spineBaseX + (spineCounter - 1) * spinePitch + 4);
  }
  for (const b of topBoxes) {
    if (b.x1 < totalLeftX) totalLeftX = b.x1;
    if (b.x2 > totalRightX) totalRightX = b.x2;
  }
  const rowWidthLambda = Math.round(totalRightX - totalLeftX);
  const totalHeightLambda = Math.round(maxYAll - minYAll);
  const dieAreaUm2 = Number(
    (rowWidthLambda * tech.lambdaUm * (totalHeightLambda * tech.lambdaUm)).toFixed(1)
  );
  const signalNetCount = allNetNames.filter((n) => n !== 'VDD' && n !== 'GND').length;

  return {
    topCellName,
    primaryInputs: synth.primaryInputs,
    primaryOutputs: synth.primaryOutputs,
    gates: synth.gates,
    boxes: topBoxes,
    labels: topLabels,
    instances,
    cellLibrary,
    goldenSpiceNetlist: spiceText,
    engine,
    yosysVersion: meta?.yosysVersion,
    gateLevelVerilog: meta?.gateLevelVerilog,
    yosysLog: meta?.yosysLog,
    sequentialCellCount: meta?.sequentialCellCount,
    prOptions,
    stats: {
      gateCount: synth.gates.length,
      mosfetCount,
      netCount: signalNetCount + 2,
      rowCount,
      rowWidthLambda,
      totalHeightLambda,
      hpwlLambda: Math.round(hpwlLambda),
      totalTrackCount,
      interRowNetCount: spineCounter,
      dieAreaUm2,
      m4TrackCount: useOtcM4 ? m4TrackCount : 0,
      m5ColumnCount: useOtcM5 ? usedM5ColXs.size : 0,
      effectiveMaxMetal,
    },
  };
}

export function synthesizeRtlToHierarchicalLayout(
  code: string,
  tech: TechFile,
  customCellName?: string,
  prOptions?: RtlPlaceAndRouteOptions
): RtlSynthResult {
  const synth = synthesizeBooleanToGates(code);
  return placeAndRouteSynthNetlist(synth, tech, customCellName, {
    engine: 'builtin',
    prOptions,
  });
}

// ============================================================================
// 4. HARD MACRO (SUBCIRCUIT) PACKAGING & INCREMENTAL MACRO RE-SPIN HELPERS
//    Packages a synthesized RTL block as a single origin-normalized CellDefinition
//    with clean external-only port labels (primary I/O + VDD/GND) and rtlMeta so
//    chip designers can place it alongside analog blocks and re-synthesize in place
//    without touching the rest of the chip!
// ============================================================================

export interface RtlMacroBuildResult {
  macroDef: CellDefinition;
  dependencyLibrary: Record<string, CellDefinition>;
  widthLambda: number;
  heightLambda: number;
}

export function buildRtlMacroCellDefinition(
  result: RtlSynthResult,
  sourceVerilog: string,
  existingCellId?: string
): RtlMacroBuildResult {
  // Compute exact tight local bounds across all top routing boxes and child std-cell instances
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const b of result.boxes) {
    if (b.x1 < minX) minX = b.x1;
    if (b.y1 < minY) minY = b.y1;
    if (b.x2 > maxX) maxX = b.x2;
    if (b.y2 > maxY) maxY = b.y2;
  }
  for (const inst of result.instances) {
    const b = computeInstanceBounds(inst, result.cellLibrary);
    if (b) {
      if (b.x1 < minX) minX = b.x1;
      if (b.y1 < minY) minY = b.y1;
      if (b.x2 > maxX) maxX = b.x2;
      if (b.y2 > maxY) maxY = b.y2;
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = Math.max(26, result.stats.rowWidthLambda);
    maxY = Math.max(40, result.stats.totalHeightLambda);
  }

  // Anchor bottom-left strictly at local (0, 0) so Macro Re-Spin never creeps left into neighbors!
  const shiftX = -Math.round(minX);
  const shiftY = -Math.round(minY);
  const stamp = Date.now().toString(36);
  const safeSlug = result.topCellName.toLowerCase().replace(/[^a-z0-9_]+/g, '_') || 'rtl_macro';
  const cellId = existingCellId || `rtl-macro-${safeSlug}-${stamp}`;

  const externalPortNames = new Set<string>([
    'VDD',
    'GND',
    ...result.primaryInputs.map((p) => p.trim().toUpperCase()),
    ...result.primaryOutputs.map((p) => p.trim().toUpperCase()),
  ]);

  const macroBoxes: LayoutBox[] = result.boxes.map((b, i) => ({
    ...b,
    id: `${cellId}-b${i}`,
    x1: b.x1 + shiftX,
    y1: b.y1 + shiftY,
    x2: b.x2 + shiftX,
    y2: b.y2 + shiftY,
  }));

  const macroInstances: CellInstance[] = result.instances.map((inst, i) => ({
    ...inst,
    id: `${cellId}-i${i}`,
    x: inst.x + shiftX,
    y: inst.y + shiftY,
  }));

  // Expose ONLY true Verilog module ports + VDD/GND as macro pins (keeps .subckt & Smart Pin Assist clean!)
  const macroLabels: LayoutLabel[] = result.labels
    .filter((l) => externalPortNames.has(l.text.trim().toUpperCase()))
    .map((l, i) => ({
      ...l,
      id: `${cellId}-l${i}`,
      x: l.x + shiftX,
      y: l.y + shiftY,
    }));

  const macroDef: CellDefinition = {
    id: cellId,
    name: result.topCellName,
    boxes: macroBoxes,
    labels: macroLabels,
    instances: macroInstances,
    rtlMeta: {
      sourceVerilog,
      engine: result.engine,
      yosysVersion: result.yosysVersion,
      primaryInputs: [...result.primaryInputs],
      primaryOutputs: [...result.primaryOutputs],
      prOptions: { ...result.prOptions },
    },
  };

  return {
    macroDef,
    dependencyLibrary: result.cellLibrary,
    widthLambda: Math.round(maxX - minX),
    heightLambda: Math.round(maxY - minY),
  };
}

/**
 * Computes a DRC-safe, 2λ-aligned placement origin immediately to the right of all existing
 * layout shapes and cell instances so a new Hard Macro never overlaps the rest of the chip.
 */
export function computeNonOverlappingMacroOrigin(
  activeBoxes: LayoutBox[],
  activeInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  gapLambda = 24
): { x: number; y: number } {
  if (activeBoxes.length === 0 && activeInstances.length === 0) {
    return { x: 0, y: 0 };
  }
  let maxX = -Infinity;
  let minY = Infinity;
  for (const b of activeBoxes) {
    if (b.x2 > maxX) maxX = b.x2;
    if (b.y1 < minY) minY = b.y1;
  }
  for (const inst of activeInstances) {
    const b = computeInstanceBounds(inst, cellLibrary);
    if (b) {
      if (b.x2 > maxX) maxX = b.x2;
      if (b.y1 < minY) minY = b.y1;
    }
  }
  if (!Number.isFinite(maxX) || !Number.isFinite(minY)) {
    return { x: 0, y: 0 };
  }
  return {
    x: Math.ceil((maxX + gapLambda) / 2) * 2,
    y: Math.floor(minY / 2) * 2,
  };
}
