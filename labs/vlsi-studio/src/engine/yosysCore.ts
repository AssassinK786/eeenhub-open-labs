import type { SynthGate, SynthNetlist } from './rtlSynthesizer';

export const YOSYS_WASM_DOWNLOAD_INFO = {
  yosysVersion: '0.57',
  packageVersion: '0.57.985',
  license: 'ISC',
  gzipMb: 10.8,
  rawMb: 40.0,
} as const;

export const MAX_PHYSICAL_LAYOUT_GATES = 300;

export type YosysTree = {
  [name: string]: YosysTree | string | Uint8Array;
};

export interface YosysRunOptions {
  stdin?: ((byteLength: number) => Uint8Array | null) | null;
  stdout?: ((bytes: Uint8Array | null) => void) | null;
  stderr?: ((bytes: Uint8Array | null) => void) | null;
  decodeASCII?: boolean;
  synchronously?: boolean;
  fetchProgress?: (event: { source: object; totalLength: number; doneLength: number }) => void;
}

export type RunYosysFn = (
  args?: string[],
  files?: YosysTree,
  options?: YosysRunOptions
) => Promise<YosysTree> | YosysTree | undefined;

export interface YosysSynthesisStat {
  totalCellsBeforeSeqExpand: number;
  cellTypeCountsBeforeSeqExpand: Record<string, number>;
  sequentialCellCount: number;
  physicalGateCount: number;
  invCount: number;
  nand2Count: number;
  nor2Count: number;
  hasSequentialElements: boolean;
}

export type VerilogLintKind =
  | 'testbench_module'
  | 'system_task'
  | 'initial_block'
  | 'clock_gen'
  | 'timing_delay'
  | 'timescale'
  | 'non_synth_keyword';

export interface VerilogLintNotice {
  id: string;
  kind: VerilogLintKind;
  severity: 'info' | 'warning';
  action: 'ignored' | 'warning';
  line: number;
  snippet: string;
  messageEn: string;
  messageTr: string;
}

export interface VerilogSanitizeReport {
  sanitizedVerilog: string;
  notices: VerilogLintNotice[];
  ignoredCount: number;
  warningCount: number;
  detectedDutModule?: string;
  strippedTestbenches: string[];
}

export interface YosysSynthesisOutput extends SynthNetlist {
  yosysVersion: string;
  gateLevelVerilog: string;
  yosysLog: string;
  statSummary: YosysSynthesisStat;
  elapsedMs: number;
  autoWrappedModule: boolean;
  sanitizeReport?: VerilogSanitizeReport;
}

/**
 * Structural CMOS standard-cell techmap that lowers any legalized sequential primitive
 * ($_DLATCH_P_, $_DFF_P_, $_DFF_PP0_, $_DFF_PP1_) and any leftover combinational
 * single-bit gate into our DRC-clean 40λ CMOS cell basis ($_NOT_, $_NAND_, $_NOR_).
 */
export const VLSI_SEQ_AND_FALLBACK_TECHMAP = `
module \\$_DLATCH_P_ (input E, input D, output Q);
  wire s, r, qn;
  \\$_NAND_ u_s (.A(D), .B(E), .Y(s));
  \\$_NAND_ u_r (.A(s), .B(E), .Y(r));
  \\$_NAND_ u_q (.A(s), .B(qn), .Y(Q));
  \\$_NAND_ u_qn (.A(r), .B(Q), .Y(qn));
endmodule

module \\$_DFF_P_ (input C, input D, output Q);
  wire cn, sm, rm, qm, qmn, ss, rs, qn;
  \\$_NOT_ u_cn (.A(C), .Y(cn));
  \\$_NAND_ u_sm (.A(D), .B(cn), .Y(sm));
  \\$_NAND_ u_rm (.A(sm), .B(cn), .Y(rm));
  \\$_NAND_ u_qm (.A(sm), .B(qmn), .Y(qm));
  \\$_NAND_ u_qmn (.A(rm), .B(qm), .Y(qmn));
  \\$_NAND_ u_ss (.A(qm), .B(C), .Y(ss));
  \\$_NAND_ u_rs (.A(ss), .B(C), .Y(rs));
  \\$_NAND_ u_qs (.A(ss), .B(qn), .Y(Q));
  \\$_NAND_ u_qns (.A(rs), .B(Q), .Y(qn));
endmodule

module \\$_DFF_PP0_ (input C, input R, input D, output Q);
  wire cn, rn, dn, en_m_n, en_m, s_m_n, s_m, rd_m_n, rst_m, qm, qmn;
  wire en_s_n, en_s, qm_n, s_s_n, s_s, rd_s_n, rst_s, qn;
  \\$_NOT_ u_cn (.A(C), .Y(cn));
  \\$_NOT_ u_rn (.A(R), .Y(rn));
  \\$_NOT_ u_dn (.A(D), .Y(dn));
  \\$_NAND_ u_emn (.A(cn), .B(rn), .Y(en_m_n));
  \\$_NOT_ u_em (.A(en_m_n), .Y(en_m));
  \\$_NAND_ u_smn (.A(D), .B(en_m), .Y(s_m_n));
  \\$_NOT_ u_sm (.A(s_m_n), .Y(s_m));
  \\$_NAND_ u_rdmn (.A(dn), .B(en_m), .Y(rd_m_n));
  \\$_NAND_ u_rstm (.A(rn), .B(rd_m_n), .Y(rst_m));
  \\$_NOR_ u_qm (.A(rst_m), .B(qmn), .Y(qm));
  \\$_NOR_ u_qmn (.A(s_m), .B(qm), .Y(qmn));
  \\$_NAND_ u_esn (.A(C), .B(rn), .Y(en_s_n));
  \\$_NOT_ u_es (.A(en_s_n), .Y(en_s));
  \\$_NOT_ u_qmn2 (.A(qm), .Y(qm_n));
  \\$_NAND_ u_ssn (.A(qm), .B(en_s), .Y(s_s_n));
  \\$_NOT_ u_ss (.A(s_s_n), .Y(s_s));
  \\$_NAND_ u_rdsn (.A(qm_n), .B(en_s), .Y(rd_s_n));
  \\$_NAND_ u_rsts (.A(rn), .B(rd_s_n), .Y(rst_s));
  \\$_NOR_ u_qs (.A(rst_s), .B(qn), .Y(Q));
  \\$_NOR_ u_qns (.A(s_s), .B(Q), .Y(qn));
endmodule

module \\$_DFF_PP1_ (input C, input R, input D, output Q);
  wire dn, qn;
  \\$_NOT_ u_dn (.A(D), .Y(dn));
  \\$_DFF_PP0_ u_ff (.C(C), .R(R), .D(dn), .Q(qn));
  \\$_NOT_ u_q (.A(qn), .Y(Q));
endmodule

module \\$_AND_ (input A, input B, output Y);
  wire n;
  \\$_NAND_ u1 (.A(A), .B(B), .Y(n));
  \\$_NOT_ u2 (.A(n), .Y(Y));
endmodule

module \\$_OR_ (input A, input B, output Y);
  wire n;
  \\$_NOR_ u1 (.A(A), .B(B), .Y(n));
  \\$_NOT_ u2 (.A(n), .Y(Y));
endmodule

module \\$_XOR_ (input A, input B, output Y);
  wire t1, t2, t3;
  \\$_NAND_ u1 (.A(A), .B(B), .Y(t1));
  \\$_NAND_ u2 (.A(A), .B(t1), .Y(t2));
  \\$_NAND_ u3 (.A(B), .B(t1), .Y(t3));
  \\$_NAND_ u4 (.A(t2), .B(t3), .Y(Y));
endmodule

module \\$_XNOR_ (input A, input B, output Y);
  wire t1, t2, t3, x;
  \\$_NAND_ u1 (.A(A), .B(B), .Y(t1));
  \\$_NAND_ u2 (.A(A), .B(t1), .Y(t2));
  \\$_NAND_ u3 (.A(B), .B(t1), .Y(t3));
  \\$_NAND_ u4 (.A(t2), .B(t3), .Y(x));
  \\$_NOT_ u5 (.A(x), .Y(Y));
endmodule

module \\$_ANDNOT_ (input A, input B, output Y);
  wire bn, n;
  \\$_NOT_ u1 (.A(B), .Y(bn));
  \\$_NAND_ u2 (.A(A), .B(bn), .Y(n));
  \\$_NOT_ u3 (.A(n), .Y(Y));
endmodule

module \\$_ORNOT_ (input A, input B, output Y);
  wire bn, n;
  \\$_NOT_ u1 (.A(B), .Y(bn));
  \\$_NOR_ u2 (.A(A), .B(bn), .Y(n));
  \\$_NOT_ u3 (.A(n), .Y(Y));
endmodule

module \\$_MUX_ (input A, input B, input S, output Y);
  wire sn, p0, p1;
  \\$_NOT_ u1 (.A(S), .Y(sn));
  \\$_NAND_ u2 (.A(A), .B(sn), .Y(p0));
  \\$_NAND_ u3 (.A(B), .B(S), .Y(p1));
  \\$_NAND_ u4 (.A(p0), .B(p1), .Y(Y));
endmodule
`;

const VERILOG_KEYWORDS = new Set([
  'assign',
  'wire',
  'reg',
  'input',
  'output',
  'inout',
  'module',
  'endmodule',
  'begin',
  'end',
  'if',
  'else',
  'case',
  'endcase',
  'default',
  'always',
  'posedge',
  'negedge',
  'or',
  'and',
  'not',
  'nand',
  'nor',
  'xor',
  'xnor',
  'localparam',
  'parameter',
  'integer',
  'logic',
]);

const NON_SYNTH_SYSTEM_TASKS = new Set([
  '$display',
  '$displayb',
  '$displayh',
  '$displayo',
  '$write',
  '$writeb',
  '$writeh',
  '$writeo',
  '$strobe',
  '$strobeb',
  '$strobeh',
  '$strobeo',
  '$monitor',
  '$monitorb',
  '$monitorh',
  '$monitoro',
  '$fdisplay',
  '$fwrite',
  '$fstrobe',
  '$fmonitor',
  '$fopen',
  '$fclose',
  '$finish',
  '$stop',
  '$dumpfile',
  '$dumpvars',
  '$dumpon',
  '$dumpoff',
  '$dumpall',
  '$dumpflush',
  '$readmemh',
  '$readmemb',
  '$info',
  '$warning',
  '$error',
  '$fatal',
  '$random',
  '$urandom',
  '$urandom_range',
  '$time',
  '$realtime',
  '$stime',
]);

/** Masks // comments, /* comments *\/, and "..." strings with spaces while preserving exact offsets & newlines. */
function maskVerilogCommentsAndStrings(src: string): string {
  const out = src.split('');
  const n = src.length;
  let i = 0;
  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : '';
    if (ch === '/' && next === '/') {
      out[i] = ' ';
      out[i + 1] = ' ';
      i += 2;
      while (i < n && src[i] !== '\n') {
        out[i] = ' ';
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out[i] = ' ';
      out[i + 1] = ' ';
      i += 2;
      while (i < n) {
        if (src[i] === '*' && i + 1 < n && src[i + 1] === '/') {
          out[i] = ' ';
          out[i + 1] = ' ';
          i += 2;
          break;
        }
        if (src[i] !== '\n') out[i] = ' ';
        i++;
      }
      continue;
    }
    if (ch === '"') {
      out[i] = ' ';
      i++;
      while (i < n) {
        if (src[i] === '\\' && i + 1 < n) {
          out[i] = ' ';
          if (src[i + 1] !== '\n') out[i + 1] = ' ';
          i += 2;
          continue;
        }
        const isEnd = src[i] === '"';
        if (src[i] !== '\n') out[i] = ' ';
        i++;
        if (isEnd) break;
      }
      continue;
    }
    i++;
  }
  return out.join('');
}

function offsetToLine(src: string, offset: number): number {
  let line = 1;
  const lim = Math.min(offset, src.length);
  for (let i = 0; i < lim; i++) {
    if (src[i] === '\n') line++;
  }
  return line;
}

function compactSnippet(raw: string): string {
  const oneLine = raw.replace(/\s+/g, ' ').trim();
  return oneLine.length > 68 ? `${oneLine.slice(0, 65)}...` : oneLine;
}

function blankCharsPreserveNewlines(chars: string[], start: number, end: number, leadChar?: string): void {
  let placedLead = false;
  for (let i = start; i < end && i < chars.length; i++) {
    if (chars[i] === '\n') continue;
    if (leadChar && !placedLead) {
      chars[i] = leadChar;
      placedLead = true;
    } else {
      chars[i] = ' ';
    }
  }
}

/** Finds end index (exclusive) of a Verilog procedural statement or nested begin...end block starting at `pos`. */
function findProceduralStatementEnd(masked: string, startPos: number): number {
  const n = masked.length;
  let i = startPos;
  while (i < n && /\s/.test(masked[i])) i++;

  // Optional label or begin...end block
  if (masked.slice(i).match(/^begin\b/)) {
    let depth = 0;
    const tokRe = /\b(begin|end)\b/g;
    tokRe.lastIndex = i;
    let m: RegExpExecArray | null;
    while ((m = tokRe.exec(masked)) !== null) {
      if (m[1] === 'begin') depth++;
      else {
        depth--;
        if (depth === 0) {
          return tokRe.lastIndex;
        }
      }
    }
    return n;
  }

  // Otherwise single statement terminated by ';' (respecting parentheses)
  let paren = 0;
  while (i < n) {
    const ch = masked[i];
    if (ch === '(') paren++;
    else if (ch === ')' && paren > 0) paren--;
    else if (ch === ';' && paren === 0) return i + 1;
    i++;
  }
  return n;
}

/**
 * Inspects Verilog/SystemVerilog source for non-synthesizable simulation constructs
 * (`$display`, `$monitor`, `$finish`, `initial`, `#delay`, `always #clk`, `timescale`,
 * 0-port testbench modules, `real`, `while`, `fork/join`, `force/release`), optionally
 * strips simulation-only constructs cleanly while preserving line numbers, and returns
 * structured bilingual diagnostics.
 */
export function sanitizeVerilogForSynthesis(
  rawCode: string,
  options?: { autoStrip?: boolean }
): VerilogSanitizeReport {
  const autoStrip = options?.autoStrip ?? true;
  const notices: VerilogLintNotice[] = [];
  const strippedTestbenches: string[] = [];
  let detectedDutModule: string | undefined;

  if (!rawCode.trim()) {
    return {
      sanitizedVerilog: rawCode,
      notices: [],
      ignoredCount: 0,
      warningCount: 0,
      strippedTestbenches: [],
    };
  }

  const outChars = rawCode.split('');
  const maskedChars = maskVerilogCommentsAndStrings(rawCode).split('');
  const getMasked = () => maskedChars.join('');

  const applyBlank = (start: number, end: number, leadChar?: string) => {
    if (autoStrip) {
      blankCharsPreserveNewlines(outChars, start, end, leadChar);
    }
    blankCharsPreserveNewlines(maskedChars, start, end, leadChar);
  };

  // 1. Detect & ignore 0-port simulation testbench modules when a real DUT module with ports exists
  {
    const masked = getMasked();
    const modRe = /\bmodule\s+([A-Za-z_][A-Za-z0-9_]*)\b([\s\S]*?)\bendmodule\b/g;
    const mods: Array<{
      name: string;
      start: number;
      end: number;
      hasPorts: boolean;
      looksLikeTb: boolean;
    }> = [];
    let m: RegExpExecArray | null;
    while ((m = modRe.exec(masked)) !== null) {
      const name = m[1];
      const body = m[2];
      const hasPorts = /\b(input|output|inout)\b/.test(body);
      const looksLikeTb =
        !hasPorts || /^(tb_|test_|sim_)/i.test(name) || /(_tb|_test|_testbench)$/i.test(name);
      mods.push({
        name,
        start: m.index,
        end: modRe.lastIndex,
        hasPorts,
        looksLikeTb,
      });
    }
    const dutMods = mods.filter((x) => x.hasPorts && !x.looksLikeTb);
    const fallbackDut = mods.filter((x) => x.hasPorts);
    const chosenDut = dutMods[0] ?? fallbackDut[0];
    if (chosenDut) {
      detectedDutModule = chosenDut.name;
    }
    if (chosenDut && mods.length > 1) {
      for (const mod of mods) {
        if (mod.name === chosenDut.name) continue;
        if (!mod.hasPorts) {
          strippedTestbenches.push(mod.name);
          const line = offsetToLine(rawCode, mod.start);
          notices.push({
            id: `tb-${mod.name}-${line}`,
            kind: 'testbench_module',
            severity: 'info',
            action: autoStrip ? 'ignored' : 'warning',
            line,
            snippet: `module ${mod.name} ... endmodule`,
            messageEn: autoStrip
              ? `Ignored 0-port simulation testbench "${mod.name}" — synthesizing design module "${chosenDut.name}" instead.`
              : `0-port simulation testbench "${mod.name}" detected alongside "${chosenDut.name}" (enable auto-ignore to exclude it).`,
            messageTr: autoStrip
              ? `0-portlu "${mod.name}" simülasyon testbench’i otomatik yoksayıldı — tasarım modülü "${chosenDut.name}" sentezleniyor.`
              : `"${chosenDut.name}" yanında 0-portlu "${mod.name}" testbench modülü tespit edildi (dışlamak için otomatik yoksaymayı açın).`,
          });
          applyBlank(mod.start, mod.end);
        }
      }
    }
  }

  // 2. Strip `timescale / `celldefine / `endcelldefine directives cleanly
  {
    const masked = getMasked();
    const dirRe = /^[ \t]*`(timescale|celldefine|endcelldefine)\b[^\n]*/gm;
    let m: RegExpExecArray | null;
    while ((m = dirRe.exec(masked)) !== null) {
      const start = m.index;
      const end = dirRe.lastIndex;
      const line = offsetToLine(rawCode, start);
      const snippet = compactSnippet(rawCode.slice(start, end));
      notices.push({
        id: `dir-${line}-${start}`,
        kind: 'timescale',
        severity: 'info',
        action: autoStrip ? 'ignored' : 'warning',
        line,
        snippet,
        messageEn: autoStrip
          ? `Ignored simulation directive (${snippet}) — timing scale is only used by event simulators.`
          : `Simulation directive (${snippet}) has no effect on CMOS gate synthesis.`,
        messageTr: autoStrip
          ? `Simülasyon yönergesi (${snippet}) yoksayıldı — zaman ölçeği yalnızca simülatörlerde kullanılır.`
          : `Simülasyon yönergesi (${snippet}) CMOS kapı sentezini etkilemez.`,
      });
      applyBlank(start, end);
    }
  }

  // 3. Strip `initial` blocks (`initial begin ... end` or single-statement `initial ...;`)
  {
    let guard = 0;
    while (guard++ < 200) {
      const masked = getMasked();
      const m = /\binitial\b/.exec(masked);
      if (!m) break;
      const start = m.index;
      const end = findProceduralStatementEnd(masked, start + m[0].length);
      const line = offsetToLine(rawCode, start);
      const snippet = compactSnippet(rawCode.slice(start, Math.min(end, start + 80)));
      notices.push({
        id: `init-${line}-${start}`,
        kind: 'initial_block',
        severity: 'warning',
        action: autoStrip ? 'ignored' : 'warning',
        line,
        snippet,
        messageEn: autoStrip
          ? 'Ignored non-synthesizable "initial" block — physical CMOS registers require an explicit reset pin inside always @(posedge clk or posedge rst).'
          : 'Non-synthesizable "initial" block detected — physical silicon cannot execute simulation initial blocks; use a reset pin instead.',
        messageTr: autoStrip
          ? 'Sentezlenemeyen "initial" bloğu yoksayıldı — fiziksel CMOS yazmaçlar için always @(posedge clk or posedge rst) içinde reset pini kullanın.'
          : 'Sentezlenemeyen "initial" bloğu tespit edildi — gerçek silikonda başlangıç bloğu çalışmaz; reset sinyali kullanın.',
      });
      applyBlank(start, end);
    }
  }

  // 4. Strip unconditional simulation clock generators (`always #5 clk = ~clk;` or `always begin #5 ... end`)
  {
    let guard = 0;
    while (guard++ < 100) {
      const masked = getMasked();
      const m = /\balways\s+(?:#\d|begin\s+#\d)/.exec(masked);
      if (!m) break;
      const start = m.index;
      const end = findProceduralStatementEnd(masked, start + 'always'.length);
      const line = offsetToLine(rawCode, start);
      const snippet = compactSnippet(rawCode.slice(start, Math.min(end, start + 80)));
      notices.push({
        id: `clkgen-${line}-${start}`,
        kind: 'clock_gen',
        severity: 'warning',
        action: autoStrip ? 'ignored' : 'warning',
        line,
        snippet,
        messageEn: autoStrip
          ? 'Ignored simulation clock generator (always #delay) — drive clocks externally from the Pro SPICE or Assembly testbench.'
          : 'Simulation clock generator (always #delay) is not synthesizable into standard cells.',
        messageTr: autoStrip
          ? 'Simülasyon saat üreteci (always #gecikme) yoksayıldı — saati Pro SPICE veya Assembly test ortamından sürün.'
          : 'Simülasyon saat üreteci (always #gecikme) standart hücrelere sentezlenemez.',
      });
      applyBlank(start, end);
    }
  }

  // 5. Strip non-synthesizable simulation system tasks (`$display`, `$write`, `$monitor`, `$finish`, `$dumpvars`, ...)
  {
    let guard = 0;
    while (guard++ < 300) {
      const masked = getMasked();
      const taskRe = /(\$[A-Za-z_][A-Za-z0-9_]*)/g;
      let hit: RegExpExecArray | null = null;
      let cur: RegExpExecArray | null;
      while ((cur = taskRe.exec(masked)) !== null) {
        if (NON_SYNTH_SYSTEM_TASKS.has(cur[1].toLowerCase())) {
          hit = cur;
          break;
        }
      }
      if (!hit) break;
      const start = hit.index;
      const taskName = hit[1];
      const end = findProceduralStatementEnd(masked, start);
      const line = offsetToLine(rawCode, start);
      const snippet = compactSnippet(rawCode.slice(start, end));
      notices.push({
        id: `sys-${line}-${start}`,
        kind: 'system_task',
        severity: 'info',
        action: autoStrip ? 'ignored' : 'warning',
        line,
        snippet,
        messageEn: autoStrip
          ? `Ignored simulation task "${taskName}" — print/dump/control tasks have no physical CMOS gate equivalent.`
          : `Non-synthesizable simulation task "${taskName}" detected — print/control tasks cannot map to CMOS gates.`,
        messageTr: autoStrip
          ? `Simülasyon komutu "${taskName}" yoksayıldı — yazdırma/kontrol komutlarının fiziksel CMOS kapı karşılığı yoktur.`
          : `Sentezlenemeyen simülasyon komutu "${taskName}" tespit edildi — yazdırma komutları CMOS kapıya dönüşmez.`,
      });
      // Replace with ';' null statement so `if (en) $display(...); else ...` remains 100% valid Verilog!
      applyBlank(start, end, ';');
    }
  }

  // 6. Strip behavioral inline timing delays (`#5`, `#10ns`, `#2.5`) without touching `#(...)` parameter lists!
  {
    const masked = getMasked();
    const delayRe = /#(\d+(?:\.\d+)?)(?:\s*(?:fs|ps|ns|us|ms|s))?(?![A-Za-z0-9_])/g;
    const hits: Array<{ start: number; end: number; text: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = delayRe.exec(masked)) !== null) {
      // Skip if preceded by identifier/digit/tick (e.g. hex literal or macro)
      const prev = m.index > 0 ? masked[m.index - 1] : ' ';
      if (/[A-Za-z0-9_']/.test(prev)) continue;
      hits.push({ start: m.index, end: delayRe.lastIndex, text: rawCode.slice(m.index, delayRe.lastIndex) });
    }
    for (const h of hits) {
      const line = offsetToLine(rawCode, h.start);
      notices.push({
        id: `delay-${line}-${h.start}`,
        kind: 'timing_delay',
        severity: 'info',
        action: autoStrip ? 'ignored' : 'warning',
        line,
        snippet: h.text.trim(),
        messageEn: autoStrip
          ? `Ignored behavioral delay (${h.text.trim()}) — true propagation delay is computed from physical layout + BSIM4.8 SPICE.`
          : `Behavioral timing delay (${h.text.trim()}) is ignored by hardware synthesis.`,
        messageTr: autoStrip
          ? `Davranışsal gecikme (${h.text.trim()}) yoksayıldı — gerçek gecikme fiziksel serim + BSIM4.8 SPICE ile hesaplanır.`
          : `Davranışsal gecikme (${h.text.trim()}) donanım sentezinde dikkate alınmaz.`,
      });
      applyBlank(h.start, h.end);
    }
  }

  // 7. Warn on hard non-synthesizable constructs that cannot be silently deleted without altering logic
  {
    const masked = getMasked();
    const hardRe = /\b(real|realtime|force|release|fork|join|wait|while)\b/g;
    let m: RegExpExecArray | null;
    while ((m = hardRe.exec(masked)) !== null) {
      const kw = m[1];
      const line = offsetToLine(rawCode, m.index);
      notices.push({
        id: `hard-${kw}-${line}-${m.index}`,
        kind: 'non_synth_keyword',
        severity: 'warning',
        action: 'warning',
        line,
        snippet: kw,
        messageEn: `Non-synthesizable keyword "${kw}" — rewrite using fixed-width bit vectors ([N:0]) or clocked always @(posedge clk) state machines.`,
        messageTr: `Sentezlenemeyen "${kw}" anahtar kelimesi — sabit genişlikli bit vektörleri ([N:0]) veya saatli always @(posedge clk) durum makinesiyle yeniden yazın.`,
      });
    }
  }

  notices.sort((a, b) => a.line - b.line);
  const ignoredCount = notices.filter((n) => n.action === 'ignored').length;
  const warningCount = notices.filter((n) => n.action === 'warning').length;

  return {
    sanitizedVerilog: autoStrip ? outChars.join('') : rawCode,
    notices,
    ignoredCount,
    warningCount,
    detectedDutModule,
    strippedTestbenches,
  };
}

/**
 * Accepts full Verilog/SystemVerilog modules as-is, and automatically wraps bare
 * Boolean `assign` equations into a valid Verilog module so all quick presets also
 * run smoothly through real Yosys WASM.
 */
export function normalizeVerilogForYosys(
  rawCode: string,
  fallbackTopName = 'SYNTH_TOP'
): { verilog: string; autoWrapped: boolean } {
  const stripped = rawCode
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');

  if (/\bmodule\s+[A-Za-z_][A-Za-z0-9_]*/.test(stripped)) {
    return { verilog: rawCode, autoWrapped: false };
  }

  const stmts = stripped
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const assignments: Array<{ lhs: string; rhs: string }> = [];
  for (const st of stmts) {
    const clean = st.replace(/^assign\s+/i, '').trim();
    const eqIdx = clean.indexOf('=');
    if (eqIdx <= 0) continue;
    const lhs = clean.slice(0, eqIdx).trim();
    const rhs = clean.slice(eqIdx + 1).trim();
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(lhs) && rhs.length > 0) {
      assignments.push({ lhs, rhs });
    }
  }

  if (assignments.length === 0) {
    return { verilog: rawCode, autoWrapped: false };
  }

  const assigned = new Set<string>();
  const referenced = new Set<string>();
  for (const a of assignments) {
    assigned.add(a.lhs);
    const ids = a.rhs.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) || [];
    for (const id of ids) {
      if (!VERILOG_KEYWORDS.has(id.toLowerCase())) {
        referenced.add(id);
      }
    }
  }

  const inputs = Array.from(referenced).filter((v) => !assigned.has(v)).sort();
  const outputs = Array.from(assigned);
  const safeTop =
    fallbackTopName
      .trim()
      .replace(/[^A-Za-z0-9_]/g, '_')
      .replace(/^([0-9])/, '_$1') || 'SYNTH_TOP';

  const portDecls = [
    ...inputs.map((i) => `  input wire ${i}`),
    ...outputs.map((o) => `  output wire ${o}`),
  ];
  const body = assignments.map((a) => `  assign ${a.lhs} = ${a.rhs};`).join('\n');

  const verilog = `module ${safeTop} (\n${portDecls.join(',\n')}\n);\n${body}\nendmodule\n`;
  return { verilog, autoWrapped: true };
}

type YosysBit = number | '0' | '1' | 'x' | 'z';

interface YosysJsonPort {
  direction: 'input' | 'output' | 'inout';
  bits: YosysBit[];
  offset?: number;
  upto?: number;
}

interface YosysJsonCell {
  type: string;
  port_directions?: Record<string, 'input' | 'output' | 'inout'>;
  connections: Record<string, YosysBit[]>;
}

interface YosysJsonNetname {
  hide_name?: number;
  bits: YosysBit[];
  offset?: number;
  upto?: number;
}

interface YosysJsonModule {
  attributes?: Record<string, unknown>;
  ports?: Record<string, YosysJsonPort>;
  cells?: Record<string, YosysJsonCell>;
  netnames?: Record<string, YosysJsonNetname>;
}

interface YosysJsonRoot {
  creator?: string;
  modules?: Record<string, YosysJsonModule>;
}

function sanitizeSpiceNetName(raw: string): string {
  const cleaned = raw
    .replace(/^\\+/, '')
    .replace(/\[(\d+)\]/g, '_$1')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase();
  if (!cleaned) return 'N_SIG';
  if (cleaned === 'VDD' || cleaned === 'GND' || cleaned === 'VSS' || cleaned === '0') {
    return `SIG_${cleaned}`;
  }
  return /^[0-9]/.test(cleaned) ? `N_${cleaned}` : cleaned;
}

function formatPortBitName(
  portName: string,
  bitIndex: number,
  totalBits: number,
  offset = 0,
  upto = 0
): string {
  const base = sanitizeSpiceNetName(portName);
  if (totalBits <= 1) return base;
  const logicalIdx = upto ? offset + (totalBits - 1 - bitIndex) : offset + bitIndex;
  return `${base}_${logicalIdx}`;
}

function isSequentialCellType(type: string): boolean {
  return /^\$_(DFF|SDFF|ADFF|DFFE|SDFFE|ADFFE|DLATCH|SR|ALDFF)/.test(type);
}

/**
 * Parses Yosys `write_json` output into VLSI Studio's canonical `SynthNetlist`
 * (pure INV / NAND2 / NOR2 gate list, topologically ordered, with guaranteed
 * distinct output port nets and clean VDD/GND constant ties).
 */
export function parseYosysJsonToSynthNetlist(
  jsonText: string,
  preExpandJsonText?: string
): {
  netlist: SynthNetlist;
  statSummary: YosysSynthesisStat;
} {
  const root = JSON.parse(jsonText) as YosysJsonRoot;
  const modules = root.modules || {};
  const moduleEntries = Object.entries(modules);
  if (moduleEntries.length === 0) {
    throw new Error('Yosys produced no synthesizable top module.');
  }

  // Pick top module (attribute top=1 or first module after hierarchy -auto-top; flatten)
  const topEntry =
    moduleEntries.find(([, m]) => {
      const topAttr = m.attributes?.top;
      return topAttr === 1 || topAttr === '1' || topAttr === '00000000000000000000000000000001';
    }) || moduleEntries[0];

  const [rawTopName, topMod] = topEntry;
  const topCellName = sanitizeSpiceNetName(rawTopName);

  // Collect pre-expansion Yosys gate/DFF statistics if provided
  const cellTypeCountsBeforeSeqExpand: Record<string, number> = {};
  let totalCellsBeforeSeqExpand = 0;
  let sequentialCellCount = 0;
  if (preExpandJsonText) {
    try {
      const preRoot = JSON.parse(preExpandJsonText) as YosysJsonRoot;
      const preMod = preRoot.modules?.[rawTopName] || Object.values(preRoot.modules || {})[0];
      for (const cell of Object.values(preMod?.cells || {})) {
        totalCellsBeforeSeqExpand++;
        cellTypeCountsBeforeSeqExpand[cell.type] =
          (cellTypeCountsBeforeSeqExpand[cell.type] || 0) + 1;
        if (isSequentialCellType(cell.type)) {
          sequentialCellCount++;
        }
      }
    } catch {
      // Fallback to post-expansion counts below
    }
  }

  const bitToNetName = new Map<number, string>();
  const usedNames = new Set<string>(['VDD', 'GND']);
  const allocUniqueName = (candidate: string): string => {
    let name = candidate;
    let suffix = 2;
    while (usedNames.has(name)) {
      name = `${candidate}_${suffix++}`;
    }
    usedNames.add(name);
    return name;
  };

  const primaryInputs: string[] = [];
  const primaryOutputs: string[] = [];
  const primaryOutputSpecs: Array<{ name: string; bit: YosysBit }> = [];

  // 1. Register primary input/inout port bit names first (highest naming priority for drivers)
  const portEntries = Object.entries(topMod.ports || {});
  for (const [pName, port] of portEntries) {
    if (port.direction === 'input' || port.direction === 'inout') {
      port.bits.forEach((bit, idx) => {
        const netLabel = allocUniqueName(
          formatPortBitName(pName, idx, port.bits.length, port.offset ?? 0, port.upto ?? 0)
        );
        primaryInputs.push(netLabel);
        if (typeof bit === 'number' && !bitToNetName.has(bit)) {
          bitToNetName.set(bit, netLabel);
        }
      });
    }
  }

  // 2. Register primary output port specs (and claim their bit names if not already bound to an input/another output)
  const aliasedOutputs: Array<{ outputName: string; sourceBit: YosysBit }> = [];
  for (const [pName, port] of portEntries) {
    if (port.direction === 'output') {
      port.bits.forEach((bit, idx) => {
        const outLabel = allocUniqueName(
          formatPortBitName(pName, idx, port.bits.length, port.offset ?? 0, port.upto ?? 0)
        );
        primaryOutputs.push(outLabel);
        primaryOutputSpecs.push({ name: outLabel, bit });
        if (typeof bit === 'number') {
          if (!bitToNetName.has(bit)) {
            bitToNetName.set(bit, outLabel);
          } else {
            // Output directly aliases an input port or another output port!
            // Insert a 2-INV buffer so both port labels remain electrically distinct (zero SHORT.LABEL DRC).
            aliasedOutputs.push({ outputName: outLabel, sourceBit: bit });
          }
        } else {
          // Constant output bit ("0" / "1" / "x" / "z") -> drive via INV(VDD) or INV(GND)
          aliasedOutputs.push({ outputName: outLabel, sourceBit: bit });
        }
      });
    }
  }

  // 3. Name internal signal bits cleanly
  let intWireCounter = 1;
  const resolveBit = (bit: YosysBit | undefined): string => {
    if (bit === '1') return 'VDD';
    if (bit === '0' || bit === 'x' || bit === 'z' || bit === undefined) return 'GND';
    const existing = bitToNetName.get(bit);
    if (existing) return existing;
    const fresh = allocUniqueName(`N_Y${intWireCounter++}`);
    bitToNetName.set(bit, fresh);
    return fresh;
  };

  // Build initial raw gates from Yosys cells
  const rawGates: Array<{ kind: 'INV' | 'NAND2' | 'NOR2'; inputs: string[]; output: string }> = [];
  const bufAliases: Array<{ inBit: YosysBit; outName: string }> = [];

  for (const [cellName, cell] of Object.entries(topMod.cells || {})) {
    const t = cell.type;
    const conn = cell.connections || {};
    const aBit = conn.A?.[0];
    const bBit = conn.B?.[0];
    const yBit = conn.Y?.[0];

    if (t === '$_NOT_') {
      rawGates.push({ kind: 'INV', inputs: [resolveBit(aBit)], output: resolveBit(yBit) });
    } else if (t === '$_NAND_') {
      rawGates.push({
        kind: 'NAND2',
        inputs: [resolveBit(aBit), resolveBit(bBit)],
        output: resolveBit(yBit),
      });
    } else if (t === '$_NOR_') {
      rawGates.push({
        kind: 'NOR2',
        inputs: [resolveBit(aBit), resolveBit(bBit)],
        output: resolveBit(yBit),
      });
    } else if (t === '$_BUF_') {
      bufAliases.push({ inBit: aBit ?? '0', outName: resolveBit(yBit) });
    } else {
      throw new Error(
        `Unsupported Yosys primitive "${t}" (cell ${cellName}). Please ensure the Verilog module is synthesizable.`
      );
    }
  }

  // Lower any surviving $_BUF_ cells into double-INV buffers
  for (const buf of bufAliases) {
    const mid = allocUniqueName(`N_BUF_${intWireCounter++}`);
    rawGates.push({ kind: 'INV', inputs: [resolveBit(buf.inBit)], output: mid });
    rawGates.push({ kind: 'INV', inputs: [mid], output: buf.outName });
  }

  // Lower any aliased or constant primary outputs so every output port has a clean physical driver
  for (const ao of aliasedOutputs) {
    if (ao.sourceBit === '1') {
      rawGates.push({ kind: 'INV', inputs: ['GND'], output: ao.outputName });
    } else if (ao.sourceBit === '0' || ao.sourceBit === 'x' || ao.sourceBit === 'z') {
      rawGates.push({ kind: 'INV', inputs: ['VDD'], output: ao.outputName });
    } else {
      const srcName = resolveBit(ao.sourceBit);
      const mid = allocUniqueName(`N_OUT_${intWireCounter++}`);
      rawGates.push({ kind: 'INV', inputs: [srcName], output: mid });
      rawGates.push({ kind: 'INV', inputs: [mid], output: ao.outputName });
    }
  }

  // Handle degenerate empty module (e.g. only ports with no logic)
  if (rawGates.length === 0) {
    if (primaryInputs.length > 0 && primaryOutputs.length > 0) {
      const mid = allocUniqueName(`N_PASS_${intWireCounter++}`);
      rawGates.push({ kind: 'INV', inputs: [primaryInputs[0]], output: mid });
      rawGates.push({ kind: 'INV', inputs: [mid], output: primaryOutputs[0] });
    } else {
      throw new Error(
        'Yosys optimized the design down to 0 gates (no observable logic between inputs and outputs).'
      );
    }
  }

  // 4. Topological / BFS level ordering (cycle-safe for feedback latches in DFFs!)
  const driverOfNet = new Map<string, number>();
  rawGates.forEach((g, idx) => {
    driverOfNet.set(g.output, idx);
  });

  const inDegree = new Int32Array(rawGates.length);
  const dependents: number[][] = Array.from({ length: rawGates.length }, () => []);
  rawGates.forEach((g, idx) => {
    const seenPred = new Set<number>();
    for (const inp of g.inputs) {
      const pred = driverOfNet.get(inp);
      if (pred !== undefined && pred !== idx && !seenPred.has(pred)) {
        seenPred.add(pred);
        dependents[pred].push(idx);
        inDegree[idx]++;
      }
    }
  });

  const orderedIndices: number[] = [];
  const visited = new Uint8Array(rawGates.length);
  const queue: number[] = [];
  for (let i = 0; i < rawGates.length; i++) {
    if (inDegree[i] === 0) queue.push(i);
  }
  while (orderedIndices.length < rawGates.length) {
    if (queue.length === 0) {
      // Break latch feedback cycles deterministically by picking lowest-indegree unvisited gate
      let best = -1;
      let bestDeg = Infinity;
      for (let i = 0; i < rawGates.length; i++) {
        if (!visited[i] && inDegree[i] < bestDeg) {
          bestDeg = inDegree[i];
          best = i;
        }
      }
      if (best === -1) break;
      queue.push(best);
    }
    const cur = queue.shift()!;
    if (visited[cur]) continue;
    visited[cur] = 1;
    orderedIndices.push(cur);
    for (const nxt of dependents[cur]) {
      inDegree[nxt]--;
      if (inDegree[nxt] <= 0 && !visited[nxt]) {
        queue.push(nxt);
      }
    }
  }

  let invCount = 0;
  let nand2Count = 0;
  let nor2Count = 0;
  const gates: SynthGate[] = orderedIndices.map((origIdx, seqIdx) => {
    const g = rawGates[origIdx];
    if (g.kind === 'INV') invCount++;
    else if (g.kind === 'NAND2') nand2Count++;
    else nor2Count++;
    return {
      id: `U${seqIdx + 1}`,
      kind: g.kind,
      inputs: g.inputs,
      output: g.output,
    };
  });

  if (totalCellsBeforeSeqExpand === 0) {
    totalCellsBeforeSeqExpand = gates.length;
    if (invCount) cellTypeCountsBeforeSeqExpand['$_NOT_'] = invCount;
    if (nand2Count) cellTypeCountsBeforeSeqExpand['$_NAND_'] = nand2Count;
    if (nor2Count) cellTypeCountsBeforeSeqExpand['$_NOR_'] = nor2Count;
  }

  // Ensure every referenced primary input actually exists cleanly (deduplicated)
  const uniquePrimaryInputs = Array.from(new Set(primaryInputs));
  const uniquePrimaryOutputs = Array.from(new Set(primaryOutputs));

  return {
    netlist: {
      topCellName,
      primaryInputs: uniquePrimaryInputs,
      primaryOutputs: uniquePrimaryOutputs,
      gates,
    },
    statSummary: {
      totalCellsBeforeSeqExpand,
      cellTypeCountsBeforeSeqExpand,
      sequentialCellCount,
      physicalGateCount: gates.length,
      invCount,
      nand2Count,
      nor2Count,
      hasSequentialElements: sequentialCellCount > 0,
    },
  };
}

function extractReadableYosysError(log: string, fallback: string): string {
  const lines = log
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const errLines = lines.filter((l) => /^ERROR:/i.test(l) || /syntax error/i.test(l));
  if (errLines.length > 0) {
    return errLines.slice(0, 3).join(' | ');
  }
  return fallback;
}

/**
 * Runs real Yosys WASM synthesis end-to-end on arbitrary synthesizable Verilog/SystemVerilog
 * (combinational + sequential) and returns the mapped CMOS standard-cell netlist, gate-level
 * Verilog, and Yosys console log.
 */
export async function runYosysSynthesis(
  runYosysFn: RunYosysFn,
  rawCode: string,
  options?: {
    customTopName?: string;
    autoSanitize?: boolean;
    onProgress?: (pct: number, stage: string) => void;
    fetchProgress?: YosysRunOptions['fetchProgress'];
  }
): Promise<YosysSynthesisOutput> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const autoSanitize = options?.autoSanitize ?? true;
  const sanitizeReport = sanitizeVerilogForSynthesis(rawCode, { autoStrip: autoSanitize });
  const { verilog, autoWrapped } = normalizeVerilogForYosys(
    sanitizeReport.sanitizedVerilog,
    options?.customTopName
  );

  const dec = new TextDecoder();
  let stdoutBuf = '';
  let stderrBuf = '';

  const yosysScript = [
    'read_verilog -sv design.v',
    'hierarchy -check -auto-top',
    'flatten',
    'proc; opt; fsm; opt; memory; opt',
    'techmap; opt',
    'dfflegalize -cell $_DFF_P_ x -cell $_DFF_PP0_ x -cell $_DFF_PP1_ x -cell $_DLATCH_P_ x',
    'abc -g NAND,NOR',
    'clean; opt_clean -purge',
    'stat',
    'write_json pre_seq.json',
    'write_verilog -noattr synth_gates.v',
    'techmap -map vlsi_seq_map.v',
    'techmap -map vlsi_seq_map.v',
    'clean',
    'write_json synth_flat.json',
  ].join('; ');

  options?.onProgress?.(35, 'Running Yosys elaboration & ABC techmap');

  let outFiles: YosysTree | undefined;
  try {
    outFiles = await runYosysFn(
      ['-p', yosysScript],
      {
        'design.v': verilog,
        'vlsi_seq_map.v': VLSI_SEQ_AND_FALLBACK_TECHMAP,
      },
      {
        stdout: (bytes) => {
          if (bytes) stdoutBuf += dec.decode(bytes, { stream: true });
        },
        stderr: (bytes) => {
          if (bytes) stderrBuf += dec.decode(bytes, { stream: true });
        },
        fetchProgress: options?.fetchProgress,
      }
    );
  } catch (err) {
    const combined = `${stderrBuf}\n${stdoutBuf}`;
    const msg = extractReadableYosysError(
      combined,
      err instanceof Error ? err.message : 'Yosys synthesis failed'
    );
    throw new Error(msg);
  }

  options?.onProgress?.(82, 'Parsing Yosys JSON gate netlist');

  const combinedLog = [stdoutBuf.trim(), stderrBuf.trim()].filter(Boolean).join('\n');
  const flatJsonRaw = outFiles?.['synth_flat.json'];
  const preSeqJsonRaw = outFiles?.['pre_seq.json'];
  const gateVerilogRaw = outFiles?.['synth_gates.v'];

  const decodeFile = (f: YosysTree | string | Uint8Array | undefined): string => {
    if (typeof f === 'string') return f;
    if (f instanceof Uint8Array) return new TextDecoder().decode(f);
    return '';
  };

  const flatJsonText = decodeFile(flatJsonRaw);
  if (!flatJsonText) {
    throw new Error(
      extractReadableYosysError(combinedLog, 'Yosys did not emit a JSON netlist.')
    );
  }
  const preSeqJsonText = decodeFile(preSeqJsonRaw);
  const gateLevelVerilog = decodeFile(gateVerilogRaw).trim();

  const { netlist, statSummary } = parseYosysJsonToSynthNetlist(flatJsonText, preSeqJsonText);

  const elapsedMs = Math.max(
    1,
    Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
  );

  options?.onProgress?.(100, 'Yosys synthesis complete');

  return {
    ...netlist,
    yosysVersion: YOSYS_WASM_DOWNLOAD_INFO.yosysVersion,
    gateLevelVerilog,
    yosysLog: combinedLog,
    statSummary,
    elapsedMs,
    autoWrappedModule: autoWrapped,
    sanitizeReport,
  };
}
