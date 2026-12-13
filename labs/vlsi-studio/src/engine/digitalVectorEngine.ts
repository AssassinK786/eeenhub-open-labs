/**
 * ============================================================================
 * DIGITAL BUS VECTOR & ASSEMBLY -> REAL SPICE PWL STIMULUS COMPILER
 * ============================================================================
 * Bridges high-level digital / Assembly test programs to transistor-level
 * BSIM4.8 ngspice-46 (.TRAN) simulation and live Replay on Silicon telemetry:
 *
 *  1. Groups extracted bit pins (`INSTR_0..6`, `ACC_0..3`, `PC_0..2`, `SUM_0..2`)
 *     into clean multi-bit buses and single-bit signals.
 *  2. Compiles BOTH:
 *       - Universal cycle-by-cycle bus assignments (`RST=1 A=0x3 B=0x2`) for ANY
 *         synthesized Verilog / custom digital circuit, AND
 *       - Real BILGI-CPU4 Assembly mnemonics (`RST`, `LDI 5`, `MOVB`, `ADD`,
 *         `SUB`, `AND`, `XOR`, `NOP`, `JZ 0`) into exact 7-bit `INSTR[6:0]` + `RST`!
 *  3. Generates setup/hold-safe SPICE `PWL(...)` waveforms (inputs update early
 *     in each cycle, `CLK` rises cleanly mid-cycle) for genuine transistor simulation.
 *  4. Decodes real BSIM4 node voltages at any replay timestamp `t` back into
 *     live hex/decimal/binary bus values (`PC=0x4`, `ACC=0x8`, `REG_B=0x5`)!
 * ============================================================================
 */

import { ExtractedNet } from '../types/vlsi';
import { PinStimulusConfig, TranTimePoint } from './spiceSimulator';

export interface SignalBusGroup {
  /** Base bus name, e.g. 'ACC', 'PC', 'INSTR', 'CLK' */
  name: string;
  /** Bit width (1 for scalar, N for multi-bit bus) */
  width: number;
  /** Exact net name for each bit index (index 0 = LSB, width-1 = MSB) */
  bitNets: string[];
  /** True if bus comes from primary input nets */
  isInput: boolean;
}

export interface CompiledVectorCycle {
  index: number;
  tStartNs: number;
  tEndNs: number;
  /** Rising clock sample instant (when clocked) or mid-cycle settled instant */
  sampleTimeNs: number;
  /** Concise instruction or vector summary (e.g. "LDI 5" or "A=3 B=2") */
  label: string;
  /** Optional inline comment from user's program */
  comment: string;
  /** Resolved per-pin binary values (0 or 1) for this cycle */
  pinBits: Record<string, 0 | 1>;
}

export interface CompiledVectorProgram {
  cycles: CompiledVectorCycle[];
  pinStimuli: Record<string, PinStimulusConfig>;
  drivenPins: string[];
  totalDurationNs: number;
  cyclePeriodNs: number;
  hasClock: boolean;
  clockPin: string | null;
  errors: string[];
  /** Suggested default oscilloscope probes for the compiled program */
  recommendedProbes: string[];
}

export interface DecodedBusValue {
  name: string;
  width: number;
  isInput: boolean;
  /** Numeric unsigned value if all bits are valid 0/1, otherwise null */
  value: number | null;
  /** Formatted hex string (e.g. '0x8' or '0x?') */
  hex: string;
  /** Formatted binary string MSB..LSB (e.g. '1000' or '1X00') */
  bin: string;
  /** True if any bit is currently mid-transition between 0.35*VDD and 0.65*VDD */
  hasTransition: boolean;
}

const INTERNAL_AUTO_NET_RE = /^N_(?:Y|INT|W)\d+$/i;

function stripHierPrefix(netName: string): string {
  const idx = netName.lastIndexOf(':');
  return idx >= 0 ? netName.slice(idx + 1) : netName;
}

/**
 * Groups individual bit nets (`ACC_0..ACC_3`, `INSTR_0..INSTR_6`, `CLK`, `RST`)
 * into clean MSB..LSB bus groups for display and vector compilation.
 */
export function groupSignalBuses(
  inputNets: string[],
  outputNets: string[]
): SignalBusGroup[] {
  const collect = (nets: string[], isInput: boolean): SignalBusGroup[] => {
    const bitBuckets = new Map<string, Array<{ bit: number; net: string }>>();
    const scalars: SignalBusGroup[] = [];

    for (const rawNet of nets) {
      const base = stripHierPrefix(rawNet).trim();
      if (!base || INTERNAL_AUTO_NET_RE.test(base)) continue;
      const m = base.match(/^([A-Za-z][A-Za-z0-9_]*?)_(\d+)$/);
      if (m) {
        const busName = m[1].toUpperCase();
        const bit = Number.parseInt(m[2], 10);
        if (Number.isFinite(bit) && bit >= 0 && bit < 32) {
          const arr = bitBuckets.get(busName) || [];
          arr.push({ bit, net: rawNet });
          bitBuckets.set(busName, arr);
          continue;
        }
      }
      scalars.push({
        name: base.toUpperCase(),
        width: 1,
        bitNets: [rawNet],
        isInput,
      });
    }

    const out: SignalBusGroup[] = [];
    for (const [busName, entries] of bitBuckets.entries()) {
      entries.sort((a, b) => a.bit - b.bit);
      const maxBit = entries[entries.length - 1].bit;
      if (entries.length === 1 && entries[0].bit > 0) {
        // Lone suffixed pin like Y_1 -> keep literal name
        out.push({
          name: `${busName}_${entries[0].bit}`,
          width: 1,
          bitNets: [entries[0].net],
          isInput,
        });
      } else {
        const bitNets: string[] = new Array(maxBit + 1).fill('');
        for (const e of entries) bitNets[e.bit] = e.net;
        out.push({
          name: busName,
          width: bitNets.length,
          bitNets,
          isInput,
        });
      }
    }

    out.push(...scalars);
    out.sort((a, b) => {
      // Put canonical CPU / control buses in readable order
      const prio = (name: string): number => {
        if (name === 'CLK' || name === 'CLOCK') return 0;
        if (name === 'RST' || name === 'RESET') return 1;
        if (name === 'INSTR' || name === 'INST' || name === 'OP') return 2;
        if (name === 'PC') return 3;
        if (name === 'ACC' || name === 'R0') return 4;
        if (name === 'REG_B' || name === 'R1') return 5;
        if (name === 'SUM' || name === 'Q' || name === 'Y' || name === 'OUT') return 6;
        if (name === 'ZF' || name === 'CF' || name === 'COUT') return 7;
        return 10;
      };
      return prio(a.name) - prio(b.name) || a.name.localeCompare(b.name);
    });
    return out;
  };

  return [...collect(inputNets, true), ...collect(outputNets, false)];
}

/** Detects whether the active circuit matches the BILGI-CPU4 Harvard ISA interface. */
export function isBilgiCpu4Interface(inputNets: string[], outputNets: string[]): boolean {
  const buses = groupSignalBuses(inputNets, outputNets);
  const byName = new Map(buses.map((b) => [b.name, b]));
  const clk = byName.get('CLK');
  const rst = byName.get('RST');
  const instr = byName.get('INSTR');
  return Boolean(clk && rst && instr && instr.isInput && instr.width >= 7);
}

/** Parses decimal (`5`), hex (`0xA`, `4'hA`), or binary (`0b0101`, `7'b010_0000`) literals. */
export function parseDigitalLiteral(raw: string): number | null {
  const s = raw.trim().replace(/_/g, '');
  if (!s) return null;
  if (/^0x[0-9a-f]+$/i.test(s)) return Number.parseInt(s.slice(2), 16);
  if (/^0b[01]+$/i.test(s)) return Number.parseInt(s.slice(2), 2);
  const vHex = s.match(/^\d*'h([0-9a-f]+)$/i);
  if (vHex) return Number.parseInt(vHex[1], 16);
  const vBin = s.match(/^\d*'b([01]+)$/i);
  if (vBin) return Number.parseInt(vBin[1], 2);
  const vDec = s.match(/^\d*'d(\d+)$/i);
  if (vDec) return Number.parseInt(vDec[1], 10);
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10);
  return null;
}

export const BILGI_CPU4_DEFAULT_ASM = `; BILGI-CPU4 Assembly Program (runs on 1,088 real BSIM4 MOSFETs!)
RST        ; Reset: PC=0, ACC=0, REG_B=0
LDI 5      ; ACC <= 5 (0x5)
MOVB       ; REG_B <= ACC (0x5)
LDI 3      ; ACC <= 3 (0x3)
ADD        ; ACC <= 3 + 5 = 8 (0x8)
SUB        ; ACC <= 8 - 5 = 3 (0x3)
XOR        ; ACC <= 3 ^ 5 = 6 (0x6)`;

/**
 * Generates an immediately runnable starter Assembly or Bus Vector program
 * tailored to the extracted ports of ANY digital circuit on the canvas.
 */
export function generateDefaultVectorProgram(
  inputNets: string[],
  outputNets: string[]
): { program: string; cyclePeriodNs: number; isCpuAsm: boolean } {
  if (isBilgiCpu4Interface(inputNets, outputNets)) {
    return {
      program: BILGI_CPU4_DEFAULT_ASM,
      cyclePeriodNs: 8.0,
      isCpuAsm: true,
    };
  }

  const buses = groupSignalBuses(inputNets, outputNets);
  const inBuses = buses.filter((b) => b.isInput);
  const hasClk = inBuses.some((b) => b.name === 'CLK' || b.name === 'CLOCK');
  const rstBus = inBuses.find((b) => b.name === 'RST' || b.name === 'RESET');
  const nonClkInputs = inBuses.filter(
    (b) => b.name !== 'CLK' && b.name !== 'CLOCK' && b.name !== 'RST' && b.name !== 'RESET'
  );

  // Clocked sequential circuit (e.g., 2-bit counter, shift register, custom FSM)
  if (hasClk) {
    const lines: string[] = [`; Sequential Vector Testbench (${inBuses.map((b) => b.name).join(', ')})`];
    if (rstBus) {
      const zeroOthers = nonClkInputs.map((b) => `${b.name}=0`).join(' ');
      lines.push(`${rstBus.name}=1${zeroOthers ? ' ' + zeroOthers : ''}  ; Synchronous Reset`);
      for (let c = 1; c <= 5; c++) {
        const vals = nonClkInputs
          .map((b, idx) => `${b.name}=${(c + idx) % (1 << Math.min(b.width, 4))}`)
          .join(' ');
        lines.push(`${rstBus.name}=0${vals ? ' ' + vals : ''}  ; Cycle ${c}`);
      }
    } else {
      for (let c = 0; c < 6; c++) {
        const vals = nonClkInputs
          .map((b, idx) => `${b.name}=${(c + idx) % (1 << Math.min(b.width, 4))}`)
          .join(' ');
        lines.push(`${vals || 'NOP'}  ; Cycle ${c}`);
      }
    }
    return { program: lines.join('\n'), cyclePeriodNs: 3.0, isCpuAsm: false };
  }

  // Combinational multi-bus circuit (e.g., 2-bit Adder, 4:1 MUX, 2-to-4 Decoder, ALU slice)
  const lines: string[] = [`; Combinational Vector Testbench (${inBuses.map((b) => b.name).join(', ')})`];
  if (inBuses.length === 0) {
    return { program: '; No input ports found', cyclePeriodNs: 2.0, isCpuAsm: false };
  }

  const patterns = 6;
  for (let i = 0; i < patterns; i++) {
    const assigns = inBuses.map((b, bIdx) => {
      const maxVal = (1 << Math.min(b.width, 4)) - 1;
      if (b.name === 'EN' || b.name === 'ENABLE') {
        return `${b.name}=${i === 0 ? 0 : 1}`;
      }
      const val = bIdx === 0 ? i % (maxVal + 1) : ((i * 2 + 1) % (maxVal + 1));
      return `${b.name}=${val > 9 ? '0x' + val.toString(16).toUpperCase() : val}`;
    });
    lines.push(`${assigns.join('  ')}  ; Vector ${i}`);
  }
  return { program: lines.join('\n'), cyclePeriodNs: 2.0, isCpuAsm: false };
}

interface CpuAsmParsed {
  label: string;
  rst: 0 | 1;
  instrVal: number;
}

function tryParseBilgiCpu4Mnemonic(
  statement: string
): { parsed?: CpuAsmParsed; error?: string } | null {
  const tokens = statement.trim().split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const op = tokens[0].toUpperCase();
  // Never steal key=value vector lines
  if (op.includes('=')) return null;

  const parseImm = (tok: string | undefined, opName: string): number | string => {
    if (!tok) return `${opName} expects an immediate operand (0..15), e.g. "${opName} 5"`;
    const val = parseDigitalLiteral(tok);
    if (val === null || val < 0 || val > 15) {
      return `Invalid operand "${tok}" for ${opName} (expected 0..15 or 0x0..0xF)`;
    }
    return val;
  };

  switch (op) {
    case 'RST':
    case 'RESET':
      return { parsed: { label: 'RST', rst: 1, instrVal: 0 } };
    case 'LDI': {
      const imm = parseImm(tokens[1], 'LDI');
      if (typeof imm === 'string') return { error: imm };
      return { parsed: { label: `LDI ${imm}`, rst: 0, instrVal: (0b000 << 4) | (imm & 0xf) } };
    }
    case 'MOVB':
    case 'MOV':
      return { parsed: { label: 'MOVB', rst: 0, instrVal: 0b001 << 4 } };
    case 'ADD':
      return { parsed: { label: 'ADD', rst: 0, instrVal: 0b010 << 4 } };
    case 'SUB':
      return { parsed: { label: 'SUB', rst: 0, instrVal: 0b011 << 4 } };
    case 'AND':
      return { parsed: { label: 'AND', rst: 0, instrVal: 0b100 << 4 } };
    case 'XOR':
      return { parsed: { label: 'XOR', rst: 0, instrVal: 0b101 << 4 } };
    case 'NOP':
      return { parsed: { label: 'NOP', rst: 0, instrVal: 0b110 << 4 } };
    case 'JZ':
    case 'BEQ': {
      const addr = parseImm(tokens[1], op);
      if (typeof addr === 'string') return { error: addr };
      return {
        parsed: { label: `JZ ${addr & 0x7}`, rst: 0, instrVal: (0b111 << 4) | (addr & 0xf) },
      };
    }
    default:
      return null;
  }
}

function buildPwlString(
  samples: Array<{ tNs: number; v: number }>
): string {
  // Collapse redundant consecutive identical voltages while keeping crisp transitions
  const cleaned: Array<{ tNs: number; v: number }> = [];
  for (const pt of samples) {
    const t = Math.max(0, Number(pt.tNs.toFixed(4)));
    const v = Number(pt.v.toFixed(4));
    if (cleaned.length > 0 && Math.abs(cleaned[cleaned.length - 1].tNs - t) < 1e-4) {
      cleaned[cleaned.length - 1].v = v;
      continue;
    }
    cleaned.push({ tNs: t, v });
  }
  return cleaned.map((p) => `${p.tNs}n ${p.v}`).join(', ');
}

/**
 * Compiles an Assembly / Bus Vector program into setup/hold-safe SPICE `PWL(...)`
 * `PinStimulusConfig` entries ready for real ngspice-46 BSIM4.8 `.TRAN` simulation!
 */
export function compileDigitalVectorProgram(
  programText: string,
  inputNets: string[],
  outputNets: string[],
  opts: {
    vdd: number;
    cyclePeriodNs?: number;
    edgePs?: number;
  }
): CompiledVectorProgram {
  const vdd = opts.vdd > 0 ? opts.vdd : 1.8;
  const cyclePeriodNs = Math.max(0.5, Math.min(50, opts.cyclePeriodNs ?? 4.0));
  const edgeNs = Math.max(0.01, Math.min(cyclePeriodNs * 0.08, (opts.edgePs ?? 40) * 1e-3));

  const buses = groupSignalBuses(inputNets, outputNets);
  const inBuses = buses.filter((b) => b.isInput);
  const inBusMap = new Map<string, SignalBusGroup>();
  const singlePinMap = new Map<string, string>();
  for (const b of inBuses) {
    inBusMap.set(b.name.toUpperCase(), b);
    for (const net of b.bitNets) {
      if (!net) continue;
      singlePinMap.set(net.toUpperCase(), net);
      singlePinMap.set(stripHierPrefix(net).toUpperCase(), net);
    }
  }

  const clkBus = inBusMap.get('CLK') || inBusMap.get('CLOCK') || null;
  const clockPin = clkBus?.bitNets[0] || null;
  const hasClock = Boolean(clockPin);
  const isCpu = isBilgiCpu4Interface(inputNets, outputNets);

  const errors: string[] = [];
  const cycles: CompiledVectorCycle[] = [];
  const drivenPinSet = new Set<string>();
  const allNonClockInputPins: string[] = [];
  for (const n of inputNets) {
    if (n !== clockPin) allNonClockInputPins.push(n);
  }

  // Carry forward pin state across cycles so partial overrides (e.g. only changing A=3) hold previous values
  const prevBits: Record<string, 0 | 1> = {};
  for (const pin of allNonClockInputPins) prevBits[pin] = 0;

  const rawLines = programText.split(/\r?\n/);
  rawLines.forEach((rawLine, lineIdx) => {
    // Extract optional comment (; or // or #)
    let codePart = rawLine;
    let comment = '';
    const cMatch = rawLine.match(/(;|\/\/|#)(.*)$/);
    if (cMatch && cMatch.index !== undefined) {
      codePart = rawLine.slice(0, cMatch.index);
      comment = cMatch[2].trim();
    }
    const stmt = codePart.trim();
    if (!stmt) return;

    const cycleBits: Record<string, 0 | 1> = { ...prevBits };
    let label = '';

    // 1. Try BILGI-CPU4 Assembly mnemonic if circuit has INSTR[6:0] + RST
    const asmTry = isCpu ? tryParseBilgiCpu4Mnemonic(stmt) : null;
    if (asmTry) {
      if (asmTry.error) {
        errors.push(`Line ${lineIdx + 1}: ${asmTry.error}`);
        return;
      }
      if (asmTry.parsed) {
        label = asmTry.parsed.label;
        const rstPin = inBusMap.get('RST')?.bitNets[0];
        if (rstPin) {
          cycleBits[rstPin] = asmTry.parsed.rst;
          drivenPinSet.add(rstPin);
        }
        const instrBus = inBusMap.get('INSTR');
        if (instrBus) {
          for (let bit = 0; bit < instrBus.width; bit++) {
            const net = instrBus.bitNets[bit];
            if (!net) continue;
            cycleBits[net] = ((asmTry.parsed.instrVal >> bit) & 1) as 0 | 1;
            drivenPinSet.add(net);
          }
        }
      }
    } else {
      // 2. Parse universal `BUS=VAL` / `PIN=VAL` vector tokens
      const tokens = stmt.split(/[\s,]+/).filter(Boolean);
      const labels: string[] = [];
      for (const tok of tokens) {
        if (tok.toUpperCase() === 'NOP') {
          labels.push('NOP');
          continue;
        }
        const eq = tok.indexOf('=');
        if (eq <= 0 || eq === tok.length - 1) {
          errors.push(
            `Line ${lineIdx + 1}: Expected "PIN=VAL" (or CPU mnemonic like "LDI 5"), got "${tok}"`
          );
          return;
        }
        const targetRaw = tok.slice(0, eq).trim().toUpperCase();
        const valRaw = tok.slice(eq + 1).trim();
        const val = parseDigitalLiteral(valRaw);
        if (val === null) {
          errors.push(`Line ${lineIdx + 1}: Invalid numeric value "${valRaw}" for ${targetRaw}`);
          return;
        }

        const bus = inBusMap.get(targetRaw);
        if (bus) {
          for (let bit = 0; bit < bus.width; bit++) {
            const net = bus.bitNets[bit];
            if (!net) continue;
            cycleBits[net] = ((val >> bit) & 1) as 0 | 1;
            drivenPinSet.add(net);
          }
          labels.push(`${bus.name}=${valRaw}`);
        } else {
          const pin = singlePinMap.get(targetRaw);
          if (!pin) {
            errors.push(`Line ${lineIdx + 1}: Unknown input pin/bus "${targetRaw}"`);
            return;
          }
          cycleBits[pin] = (val & 1) as 0 | 1;
          drivenPinSet.add(pin);
          labels.push(`${targetRaw}=${val & 1}`);
        }
      }
      label = labels.join(' ') || `Cycle ${cycles.length}`;
    }

    // Update carry-forward state
    for (const pin of allNonClockInputPins) {
      prevBits[pin] = cycleBits[pin] ?? 0;
    }

    const idx = cycles.length;
    const tStartNs = Number((idx * cyclePeriodNs).toFixed(4));
    const tEndNs = Number(((idx + 1) * cyclePeriodNs).toFixed(4));
    // Sample settled outputs near the end of the cycle (after posedge clk at +0.5*T + propagation delay!)
    const sampleTimeNs = Number((tStartNs + cyclePeriodNs * 0.92).toFixed(4));
    cycles.push({
      index: idx,
      tStartNs,
      tEndNs,
      sampleTimeNs,
      label,
      comment,
      pinBits: cycleBits,
    });
  });

  if (cycles.length === 0 && errors.length === 0) {
    errors.push('Program contains no executable cycles.');
  }

  // Always drive ALL non-clock primary inputs (defaulting unmentioned ones to 0) so no floating gates exist
  for (const pin of allNonClockInputPins) drivenPinSet.add(pin);
  if (clockPin) drivenPinSet.add(clockPin);

  const totalDurationNs = Number(Math.max(cyclePeriodNs, cycles.length * cyclePeriodNs).toFixed(3));
  const pinStimuli: Record<string, PinStimulusConfig> = {};

  // Build crisp setup/hold-safe SPICE PWL for every non-clock input pin
  const setupLeadNs = cyclePeriodNs * 0.06;
  for (const pin of allNonClockInputPins) {
    const pts: Array<{ tNs: number; v: number }> = [];
    if (cycles.length > 0) {
      const v0 = (cycles[0].pinBits[pin] ?? 0) * vdd;
      pts.push({ tNs: 0, v: v0 });
      let prevV = v0;
      for (let k = 1; k < cycles.length; k++) {
        const nextV = (cycles[k].pinBits[pin] ?? 0) * vdd;
        if (Math.abs(nextV - prevV) > 1e-6) {
          const tSwitch = cycles[k].tStartNs + setupLeadNs;
          pts.push({ tNs: tSwitch, v: prevV });
          pts.push({ tNs: tSwitch + edgeNs, v: nextV });
          prevV = nextV;
        }
      }
      pts.push({ tNs: totalDurationNs, v: prevV });
    }
    pinStimuli[pin] = {
      kind: 'pwl',
      pwlSpec: buildPwlString(pts),
    };
  }

  // Build clean mid-cycle rising-edge clock PWL (rises at +0.50*T, falls at +0.90*T!)
  if (clockPin && cycles.length > 0) {
    const clkPts: Array<{ tNs: number; v: number }> = [{ tNs: 0, v: 0 }];
    for (let k = 0; k < cycles.length; k++) {
      const tRise = cycles[k].tStartNs + cyclePeriodNs * 0.5;
      const tFall = cycles[k].tStartNs + cyclePeriodNs * 0.9;
      clkPts.push({ tNs: tRise, v: 0 });
      clkPts.push({ tNs: tRise + edgeNs, v: vdd });
      clkPts.push({ tNs: tFall, v: vdd });
      clkPts.push({ tNs: tFall + edgeNs, v: 0 });
    }
    clkPts.push({ tNs: totalDurationNs, v: 0 });
    pinStimuli[clockPin] = {
      kind: 'pwl',
      pwlSpec: buildPwlString(clkPts),
    };
  }

  // Pick clean default probes (CLK, RST, primary outputs up to 7 traces)
  const recommendedProbes: string[] = [];
  if (clockPin) recommendedProbes.push(clockPin);
  const rstPin = inBusMap.get('RST')?.bitNets[0];
  if (rstPin) recommendedProbes.push(rstPin);
  const outBuses = buses.filter((b) => !b.isInput);
  for (const ob of outBuses) {
    for (const bn of ob.bitNets) {
      if (bn && !recommendedProbes.includes(bn) && recommendedProbes.length < 7) {
        recommendedProbes.push(bn);
      }
    }
  }
  if (recommendedProbes.length < 4) {
    for (const p of allNonClockInputPins) {
      if (!recommendedProbes.includes(p) && recommendedProbes.length < 6) {
        recommendedProbes.push(p);
      }
    }
  }

  return {
    cycles,
    pinStimuli,
    drivenPins: Array.from(drivenPinSet),
    totalDurationNs,
    cyclePeriodNs,
    hasClock,
    clockPin,
    errors,
    recommendedProbes,
  };
}

/**
 * Decodes real SPICE node voltages (`nodeVoltages`) into live bus hex/binary readouts
 * for Replay on Silicon HUD and per-cycle execution verification tables.
 */
export function decodeBusValuesFromVoltages(
  nodeVoltages: Record<string, number>,
  vdd: number,
  inputNets: string[],
  outputNets: string[]
): DecodedBusValue[] {
  const buses = groupSignalBuses(inputNets, outputNets);
  const hiTh = vdd * 0.65;
  const loTh = vdd * 0.35;
  const out: DecodedBusValue[] = [];

  for (const b of buses) {
    let val = 0;
    let valid = true;
    let hasTransition = false;
    const binChars: string[] = [];

    for (let bit = b.width - 1; bit >= 0; bit--) {
      const net = b.bitNets[bit];
      const v = net ? nodeVoltages[net] : undefined;
      if (v === undefined || !Number.isFinite(v)) {
        valid = false;
        binChars.push('?');
      } else if (v >= hiTh) {
        val |= 1 << bit;
        binChars.push('1');
      } else if (v <= loTh) {
        binChars.push('0');
      } else {
        valid = false;
        hasTransition = true;
        binChars.push('X');
      }
    }

    const hexDigits = Math.max(1, Math.ceil(b.width / 4));
    const hex = valid
      ? b.width === 1
        ? String(val)
        : `0x${val.toString(16).toUpperCase().padStart(hexDigits, '0')}`
      : b.width === 1
      ? hasTransition
        ? 'X'
        : '?'
      : '0x?';

    out.push({
      name: b.name,
      width: b.width,
      isInput: b.isInput,
      value: valid ? val : null,
      hex,
      bin: binChars.join(''),
      hasTransition,
    });
  }

  return out;
}

/** Finds the active program cycle executing at replay timestamp `timeNs`. */
export function findActiveVectorCycle(
  cycles: CompiledVectorCycle[] | undefined,
  timeNs: number
): CompiledVectorCycle | null {
  if (!cycles || cycles.length === 0) return null;
  for (let i = 0; i < cycles.length; i++) {
    if (timeNs < cycles[i].tEndNs - 1e-5 || i === cycles.length - 1) {
      return cycles[i];
    }
  }
  return cycles[cycles.length - 1];
}

/**
 * Samples solved SPICE .TRAN waveforms at each cycle's settled end instant
 * (`sampleTimeNs`) so the UI can display a live transistor-verified execution trace!
 */
export function sampleCycleExecutionTrace(
  cycles: CompiledVectorCycle[],
  points: TranTimePoint[],
  vdd: number,
  inputNets: string[],
  outputNets: string[]
): Array<{ cycle: CompiledVectorCycle; outputs: DecodedBusValue[] }> {
  if (cycles.length === 0 || points.length === 0) return [];
  const rows: Array<{ cycle: CompiledVectorCycle; outputs: DecodedBusValue[] }> = [];

  for (const cyc of cycles) {
    // Binary search nearest point <= sampleTimeNs
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid].timeNs < cyc.sampleTimeNs) lo = mid + 1;
      else hi = mid;
    }
    const pt = points[Math.min(points.length - 1, lo)];
    const decoded = decodeBusValuesFromVoltages(pt.nodeVoltages, vdd, inputNets, outputNets).filter(
      (b) => !b.isInput
    );
    rows.push({ cycle: cyc, outputs: decoded });
  }
  return rows;
}

/** Helper extracting primary non-supply labeled buses straight from raw ExtractedNet[] when Replay runs. */
export function extractReplayOutputAndInputNames(
  inputNets: string[],
  outputNets: string[],
  allNets?: ExtractedNet[]
): { inputs: string[]; outputs: string[] } {
  const cleanOut = outputNets.filter((n) => !INTERNAL_AUTO_NET_RE.test(stripHierPrefix(n)));
  if (cleanOut.length > 0 || !allNets) {
    return { inputs: inputNets, outputs: cleanOut };
  }
  return { inputs: inputNets, outputs: [] };
}
