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

export interface VerilogSourceFile {
  name: string;
  content: string;
}

export interface VerilogIncludeRef {
  includePath: string;
  normalizedPath: string;
  fromFile: string;
  line: number;
}

export interface VerilogLintNotice {
  id: string;
  kind: VerilogLintKind;
  severity: 'info' | 'warning';
  action: 'ignored' | 'warning';
  line: number;
  file?: string;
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

export interface MultiFileVerilogAnalysis {
  files: VerilogSourceFile[];
  entryFiles: string[];
  includedFiles: string[];
  headerFiles: string[];
  skippedTestbenchFiles: string[];
  includeDirs: string[];
  allIncludes: VerilogIncludeRef[];
  missingIncludes: VerilogIncludeRef[];
  yosysTree: YosysTree;
  combinedReport: VerilogSanitizeReport;
  detectedTopModule?: string;
  autoWrapped: boolean;
}

export interface YosysSynthesisOutput extends SynthNetlist {
  yosysVersion: string;
  gateLevelVerilog: string;
  yosysLog: string;
  statSummary: YosysSynthesisStat;
  elapsedMs: number;
  autoWrappedModule: boolean;
  sanitizeReport?: VerilogSanitizeReport;
  sourceFilesCount?: number;
  entryFiles?: string[];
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

/** Masks // and /* comments *\/ while preserving newlines and string literals (for `include parsing). */
function maskVerilogCommentsOnly(src: string): string {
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
      i++;
      while (i < n) {
        if (src[i] === '\\' && i + 1 < n) {
          i += 2;
          continue;
        }
        const isEnd = src[i] === '"';
        i++;
        if (isEnd) break;
      }
      continue;
    }
    i++;
  }
  return out.join('');
}

const RESERVED_YOSYS_FILES = new Set([
  'vlsi_seq_map.v',
  'pre_seq.json',
  'synth_gates.v',
  'synth_flat.json',
]);

/** Sanitizes a user-supplied filename or relative include path into a safe POSIX virtual path. */
export function normalizeVerilogVirtualPath(rawName: string): string {
  const unified = rawName.trim().replace(/\\/g, '/');
  const rawSegments = unified.split('/');
  const resolved: string[] = [];
  for (const rawSeg of rawSegments) {
    const trimmed = rawSeg.trim();
    if (!trimmed || trimmed === '.') continue;
    if (trimmed === '..') {
      if (resolved.length > 0) resolved.pop();
      continue;
    }
    const safeSeg = trimmed.replace(/[^A-Za-z0-9._-]/g, '_');
    if (safeSeg && safeSeg !== '.' && safeSeg !== '..') {
      resolved.push(safeSeg);
    }
  }
  let joined = resolved.join('/');
  if (!joined) joined = 'design.v';
  if (RESERVED_YOSYS_FILES.has(joined.toLowerCase())) {
    joined = `user_${joined}`;
  }
  return joined;
}

export function isVerilogHeaderPath(path: string): boolean {
  return /\.(vh|svh|h|inc)$/i.test(path);
}

function getPathDir(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx > 0 ? path.slice(0, idx) : '';
}

function getPathBase(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

function resolveRelativeIncludePath(fromFile: string, includePath: string): string {
  const fromDir = getPathDir(fromFile);
  const cleanInc = includePath.trim().replace(/\\/g, '/');
  if (!fromDir || cleanInc.startsWith('/')) {
    return normalizeVerilogVirtualPath(cleanInc);
  }
  return normalizeVerilogVirtualPath(`${fromDir}/${cleanInc}`);
}

/** Comment-aware `include "..." / <...> extractor (ignores // and /* *\/ comments). */
export function extractVerilogIncludes(code: string, fromFile = 'top.v'): VerilogIncludeRef[] {
  if (!code) return [];
  const masked = maskVerilogCommentsOnly(code);
  const incRe = /^[ \t]*`include[ \t]+(?:"([^"\r\n]+)"|<([^>\r\n]+)>)/gm;
  const refs: VerilogIncludeRef[] = [];
  let m: RegExpExecArray | null;
  while ((m = incRe.exec(masked)) !== null) {
    const rawTarget = (m[1] ?? m[2] ?? '').trim();
    if (!rawTarget) continue;
    refs.push({
      includePath: rawTarget,
      normalizedPath: normalizeVerilogVirtualPath(rawTarget),
      fromFile,
      line: offsetToLine(code, m.index),
    });
  }
  return refs;
}

/** Extracts the missing filename from a Yosys "Can't open include file `foo.v'!" error. */
export function extractMissingIncludeFromYosysError(errorMsg: string): string | null {
  const m = errorMsg.match(/Can't open include file\s+[`'"]([^`'"\r\n]+)['"`]/i);
  return m ? m[1].trim() : null;
}

function mountFileInYosysTree(tree: YosysTree, relPath: string, content: string): void {
  const parts = normalizeVerilogVirtualPath(relPath).split('/').filter(Boolean);
  if (parts.length === 0) return;
  let cur: YosysTree = tree;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    const existing = cur[seg];
    if (!existing || typeof existing === 'string' || existing instanceof Uint8Array) {
      const dir: YosysTree = {};
      cur[seg] = dir;
      cur = dir;
    } else {
      cur = existing;
    }
  }
  cur[parts[parts.length - 1]] = content;
}

/** Serializes single or multi-file Verilog tabs into a clean portable bundle string. */
export function serializeVerilogBundle(files: VerilogSourceFile[]): string {
  if (files.length === 0) return '';
  if (files.length === 1) return files[0].content;
  return files
    .map((f) => `// === FILE: ${normalizeVerilogVirtualPath(f.name)} ===\n${f.content}`)
    .join('\n\n');
}

/** Restores single or multi-file Verilog tabs from a serialized bundle string. */
export function parseVerilogBundle(raw: string, fallbackName = 'top.v'): VerilogSourceFile[] {
  const headerRe = /^\/\/ === FILE:\s*([^\r\n]+?)\s*===\r?$/gm;
  const matches: Array<{ name: string; contentStart: number; matchStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = headerRe.exec(raw)) !== null) {
    matches.push({
      name: normalizeVerilogVirtualPath(m[1]),
      matchStart: m.index,
      contentStart: headerRe.lastIndex + (raw[headerRe.lastIndex] === '\n' ? 1 : 0),
    });
  }
  if (matches.length === 0) {
    return [{ name: normalizeVerilogVirtualPath(fallbackName), content: raw }];
  }
  const files: VerilogSourceFile[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].contentStart;
    const end = i + 1 < matches.length ? matches[i + 1].matchStart : raw.length;
    const content = raw.slice(start, end).replace(/\n+$/, '');
    let name = matches[i].name;
    if (seen.has(name)) {
      const extIdx = name.lastIndexOf('.');
      const stem = extIdx > 0 ? name.slice(0, extIdx) : name;
      const ext = extIdx > 0 ? name.slice(extIdx) : '.v';
      let k = 2;
      while (seen.has(`${stem}_${k}${ext}`)) k++;
      name = `${stem}_${k}${ext}`;
    }
    seen.add(name);
    files.push({ name, content });
  }
  return files.length > 0 ? files : [{ name: normalizeVerilogVirtualPath(fallbackName), content: raw }];
}

interface ScannedModuleInfo {
  name: string;
  hasPorts: boolean;
  looksLikeTb: boolean;
  bodyMasked: string;
}

/**
 * Determines whether a Verilog/SystemVerilog module actually declares module-level ports
 * (ignores `input`/`output` inside `task ... endtask` or `function ... endfunction`, and
 * recognizes `module tb;` / `module tb();` as 0-port modules immediately).
 */
function moduleBodyHasPorts(bodyMasked: string): boolean {
  let s = bodyMasked.trimStart();
  if (s.startsWith('#')) {
    const openIdx = s.indexOf('(');
    if (openIdx >= 0) {
      let depth = 0;
      let i = openIdx;
      for (; i < s.length; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
      s = s.slice(i).trimStart();
    }
  }
  if (s.startsWith(';')) return false;
  if (/^\(\s*\)\s*;/.test(s)) return false;
  const withoutRoutines = s
    .replace(/\btask\b[\s\S]*?\bendtask\b/g, ' ')
    .replace(/\bfunction\b[\s\S]*?\bendfunction\b/g, ' ');
  return /\b(input|output|inout)\b/.test(withoutRoutines);
}

function scanModulesInVerilog(code: string): {
  modules: ScannedModuleInfo[];
  hasPackage: boolean;
  hasTopLevelDefine: boolean;
} {
  const masked = maskVerilogCommentsAndStrings(code);
  const commentsOnly = maskVerilogCommentsOnly(code);
  const hasPackage = /\bpackage\s+[A-Za-z_][A-Za-z0-9_]*\b/.test(masked);
  const hasTopLevelDefine = /^[ \t]*`define\b/m.test(commentsOnly);
  const modRe = /\bmodule\s+([A-Za-z_][A-Za-z0-9_]*)\b([\s\S]*?)\bendmodule\b/g;
  const modules: ScannedModuleInfo[] = [];
  let m: RegExpExecArray | null;
  while ((m = modRe.exec(masked)) !== null) {
    const name = m[1];
    const bodyMasked = m[2];
    const hasPorts = moduleBodyHasPorts(bodyMasked);
    const looksLikeTb =
      !hasPorts || /^(tb_|test_|sim_)/i.test(name) || /(_tb|_test|_testbench)$/i.test(name);
    modules.push({ name, hasPorts, looksLikeTb, bodyMasked });
  }
  return { modules, hasPackage, hasTopLevelDefine };
}

/**
 * Analyzes a single- or multi-file Verilog/SystemVerilog project:
 * - Sanitizes simulation-only constructs per file & skips standalone 0-port testbench files,
 * - Resolves `` `include `` directives (exact, relative, or unambiguous basename match),
 * - Prevents Yosys module re-definition errors by excluding `` `include ``d files & headers from CLI args,
 * - Supports separate multi-module files with NO `` `include `` via `hierarchy -check -auto-top`,
 * - Reports missing `` `include `` files for instant UI quick-add before or after synthesis.
 */
export function analyzeMultiFileVerilogProject(
  rawFiles: VerilogSourceFile[],
  options?: { autoStrip?: boolean; customTopName?: string }
): MultiFileVerilogAnalysis {
  const autoStrip = options?.autoStrip ?? true;
  const inputFiles =
    rawFiles.length > 0 ? rawFiles : [{ name: 'design.v', content: '' }];

  // 1. Normalize virtual filenames (preserve unique names in tab order)
  const deduped: VerilogSourceFile[] = [];
  const usedNames = new Set<string>();
  for (const f of inputFiles) {
    let name = normalizeVerilogVirtualPath(f.name || 'design.v');
    if (usedNames.has(name.toLowerCase())) {
      const dot = name.lastIndexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : '.v';
      let k = 2;
      while (usedNames.has(`${stem}_${k}${ext}`.toLowerCase())) k++;
      name = `${stem}_${k}${ext}`;
    }
    usedNames.add(name.toLowerCase());
    deduped.push({ name, content: f.content ?? '' });
  }

  const isMulti = deduped.length > 1;
  const headerFiles: string[] = [];

  // 2. Sanitize every file and inspect declared modules
  const processed = deduped.map((f) => {
    const isHeader = isVerilogHeaderPath(f.name);
    if (isHeader) headerFiles.push(f.name);
    const report = sanitizeVerilogForSynthesis(f.content, { autoStrip });
    const scan = scanModulesInVerilog(report.sanitizedVerilog);
    return {
      name: f.name,
      original: f.content,
      sanitized: report.sanitizedVerilog,
      isHeader,
      report,
      modules: scan.modules,
      hasPackage: scan.hasPackage,
      hasTopLevelDefine: scan.hasTopLevelDefine,
      skippedTb: false,
    };
  });

  // 3. Detect & skip standalone 0-port testbench files when at least one real DUT file exists
  const hasAnyDutFile = processed.some(
    (p) => !p.isHeader && p.modules.some((m) => m.hasPorts)
  );
  const skippedTestbenchFiles: string[] = [];
  const allNotices: VerilogLintNotice[] = [];
  const allStrippedTbs: string[] = [];

  for (const p of processed) {
    const isPureZeroPortTb =
      isMulti &&
      hasAnyDutFile &&
      !p.isHeader &&
      p.modules.length > 0 &&
      p.modules.every((m) => !m.hasPorts);

    if (isPureZeroPortTb) {
      const tbNames = p.modules.map((m) => m.name).join(', ');
      if (autoStrip) {
        p.skippedTb = true;
        skippedTestbenchFiles.push(p.name);
        allStrippedTbs.push(...p.modules.map((m) => m.name));
      }
      allNotices.push({
        id: `tbfile-${p.name}`,
        kind: 'testbench_module',
        severity: 'info',
        action: autoStrip ? 'ignored' : 'warning',
        line: 1,
        file: p.name,
        snippet: `${p.name} (${tbNames})`,
        messageEn: autoStrip
          ? `Ignored standalone 0-port testbench file "${p.name}" (${tbNames}) during multi-file synthesis.`
          : `Standalone 0-port testbench file "${p.name}" (${tbNames}) detected — enable Auto-Ignore Sim to exclude it.`,
        messageTr: autoStrip
          ? `Çoklu dosya sentezinde 0-portlu "${p.name}" (${tbNames}) testbench dosyası otomatik yoksayıldı.`
          : `0-portlu "${p.name}" (${tbNames}) testbench dosyası tespit edildi — dışlamak için Sim Bloklarını Yoksay’ı açın.`,
      });
      continue;
    }

    for (const n of p.report.notices) {
      allNotices.push({
        ...n,
        id: isMulti ? `${p.name}:${n.id}` : n.id,
        file: isMulti ? p.name : undefined,
      });
    }
    allStrippedTbs.push(...p.report.strippedTestbenches);
  }

  // 4. Build lookup tables over active (non-skipped) files
  const activeFiles = processed.filter((p) => !p.skippedTb);
  const byExactPath = new Map<string, (typeof processed)[number]>();
  const byLowerPath = new Map<string, (typeof processed)[number]>();
  const byExactBase = new Map<string, Array<(typeof processed)[number]>>();
  const byLowerBase = new Map<string, Array<(typeof processed)[number]>>();

  for (const f of activeFiles) {
    byExactPath.set(f.name, f);
    byLowerPath.set(f.name.toLowerCase(), f);
    const base = getPathBase(f.name);
    const baseList = byExactBase.get(base) ?? [];
    baseList.push(f);
    byExactBase.set(base, baseList);
    const lowerBase = base.toLowerCase();
    const lowerList = byLowerBase.get(lowerBase) ?? [];
    lowerList.push(f);
    byLowerBase.set(lowerBase, lowerList);
  }

  // 5. Resolve `include references across active files & record virtual aliases / missing includes
  const allIncludes: VerilogIncludeRef[] = [];
  const missingIncludes: VerilogIncludeRef[] = [];
  const missingSeen = new Set<string>();
  const includedSet = new Set<string>();
  const mountAliases = new Map<string, string>(); // aliasPath -> targetContent

  const resolveIncludeTarget = (
    fromFile: string,
    inc: VerilogIncludeRef
  ): (typeof processed)[number] | null => {
    const relCandidate = resolveRelativeIncludePath(fromFile, inc.includePath);
    const hitExactRel = byExactPath.get(relCandidate) ?? byLowerPath.get(relCandidate.toLowerCase());
    if (hitExactRel) return hitExactRel;

    const hitExactRoot =
      byExactPath.get(inc.normalizedPath) ?? byLowerPath.get(inc.normalizedPath.toLowerCase());
    if (hitExactRoot) return hitExactRoot;

    const base = getPathBase(inc.normalizedPath);
    const exactBaseHits = byExactBase.get(base);
    if (exactBaseHits && exactBaseHits.length === 1) return exactBaseHits[0];

    const lowerBaseHits = byLowerBase.get(base.toLowerCase());
    if (lowerBaseHits && lowerBaseHits.length === 1) return lowerBaseHits[0];

    return null;
  };

  for (const f of activeFiles) {
    const refs = extractVerilogIncludes(f.sanitized, f.name);
    for (const ref of refs) {
      allIncludes.push(ref);
      const target = resolveIncludeTarget(f.name, ref);
      if (target) {
        if (target.name !== f.name) {
          includedSet.add(target.name);
        }
        // Mount virtual aliases whenever the `include path differs from the file's canonical tab name
        const relPath = resolveRelativeIncludePath(f.name, ref.includePath);
        if (relPath !== target.name) {
          mountAliases.set(relPath, target.sanitized);
        }
        if (ref.normalizedPath !== target.name) {
          mountAliases.set(ref.normalizedPath, target.sanitized);
        }
        const base = getPathBase(ref.normalizedPath);
        if (base && base !== target.name && !byExactPath.has(base)) {
          mountAliases.set(base, target.sanitized);
        }
      } else {
        const key = `${ref.normalizedPath.toLowerCase()}@${ref.fromFile}:${ref.line}`;
        if (!missingSeen.has(key)) {
          missingSeen.add(key);
          missingIncludes.push(ref);
        }
      }
    }
  }

  // 6. Single-file bare Boolean auto-wrap (keeps 1-line `assign Y = A ^ B;` working seamlessly)
  let autoWrapped = false;
  if (
    activeFiles.length === 1 &&
    !activeFiles[0].isHeader &&
    allIncludes.length === 0 &&
    activeFiles[0].modules.length === 0
  ) {
    const wrapped = normalizeVerilogForYosys(
      activeFiles[0].sanitized,
      options?.customTopName
    );
    activeFiles[0].sanitized = wrapped.verilog;
    autoWrapped = wrapped.autoWrapped;
    if (autoWrapped) {
      activeFiles[0].modules = scanModulesInVerilog(wrapped.verilog).modules;
    }
  }

  // 7. Determine CLI entry files for `read_verilog` (exclude headers & `include-d files so Yosys never hits module re-definition)
  let entryFileObjs = activeFiles.filter(
    (f) => !f.isHeader && !includedSet.has(f.name) && f.sanitized.trim().length > 0
  );
  if (entryFileObjs.length === 0) {
    const nonHeader = activeFiles.filter((f) => !f.isHeader && f.sanitized.trim().length > 0);
    entryFileObjs = nonHeader.length > 0 ? [nonHeader[0]] : activeFiles.slice(0, 1);
  }
  // Hoist SystemVerilog packages and files declaring global `define macros before consumer files
  const priorityOf = (f: (typeof entryFileObjs)[number]): number => {
    if (f.hasPackage) return 0;
    if (f.hasTopLevelDefine) return 1;
    return 2;
  };
  entryFileObjs = [...entryFileObjs].sort((a, b) => priorityOf(a) - priorityOf(b));
  const entryFiles = entryFileObjs.map((f) => f.name);

  // 8. Mount all active files + resolved include aliases into virtual YosysTree & collect -I dirs
  const yosysTree: YosysTree = {};
  const includeDirSet = new Set<string>(['.']);
  for (const f of activeFiles) {
    mountFileInYosysTree(yosysTree, f.name, f.sanitized);
    const dir = getPathDir(f.name);
    if (dir) includeDirSet.add(dir);
  }
  for (const [aliasPath, aliasContent] of mountAliases.entries()) {
    mountFileInYosysTree(yosysTree, aliasPath, aliasContent);
    const dir = getPathDir(aliasPath);
    if (dir) includeDirSet.add(dir);
  }

  // 9. Detect top DUT module across the project (prefer a DUT module that is NOT instantiated by another module)
  const allDutModules: Array<{ name: string; file: string; isEntry: boolean; looksLikeTb: boolean }> = [];
  const entryNameSet = new Set(entryFiles);
  for (const f of activeFiles) {
    for (const m of f.modules) {
      if (m.hasPorts) {
        allDutModules.push({
          name: m.name,
          file: f.name,
          isEntry: entryNameSet.has(f.name),
          looksLikeTb: m.looksLikeTb,
        });
      }
    }
  }
  let detectedTopModule: string | undefined;
  if (allDutModules.length === 1) {
    detectedTopModule = allDutModules[0].name;
  } else if (allDutModules.length > 1) {
    const instantiatedNames = new Set<string>();
    for (const f of activeFiles) {
      for (const m of f.modules) {
        for (const cand of allDutModules) {
          if (cand.name === m.name) continue;
          // Match module instantiation: `cand_name [#(...)] inst_name (`
          const instRe = new RegExp(
            `\\b${cand.name}\\s*(?:#\\s*\\([\\s\\S]*?\\)\\s*)?[A-Za-z_][A-Za-z0-9_]*\\s*\\(`
          );
          if (instRe.test(m.bodyMasked)) {
            instantiatedNames.add(cand.name);
          }
        }
      }
    }
    const uninstantiated = allDutModules.filter(
      (m) => !instantiatedNames.has(m.name) && !m.looksLikeTb
    );
    const entryTop = uninstantiated.find((m) => m.isEntry) ?? uninstantiated[0];
    detectedTopModule =
      entryTop?.name ??
      allDutModules.find((m) => m.isEntry && !m.looksLikeTb)?.name ??
      allDutModules[0]?.name;
  }

  const ignoredCount = allNotices.filter((n) => n.action === 'ignored').length;
  const warningCount = allNotices.filter((n) => n.action === 'warning').length;
  const primarySanitized =
    entryFileObjs[0]?.sanitized ?? activeFiles[0]?.sanitized ?? '';

  return {
    files: activeFiles.map((f) => ({ name: f.name, content: f.sanitized })),
    entryFiles,
    includedFiles: Array.from(includedSet),
    headerFiles,
    skippedTestbenchFiles,
    includeDirs: Array.from(includeDirSet),
    allIncludes,
    missingIncludes,
    yosysTree,
    combinedReport: {
      sanitizedVerilog: primarySanitized,
      notices: allNotices,
      ignoredCount,
      warningCount,
      detectedDutModule: detectedTopModule,
      strippedTestbenches: Array.from(new Set(allStrippedTbs)),
    },
    detectedTopModule,
    autoWrapped,
  };
}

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
      const hasPorts = moduleBodyHasPorts(body);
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
  const errLines = lines.filter(
    (l) => /(?:^|:\s*)ERROR:/i.test(l) || /syntax error/i.test(l)
  );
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
    files?: VerilogSourceFile[];
    onProgress?: (pct: number, stage: string) => void;
    fetchProgress?: YosysRunOptions['fetchProgress'];
  }
): Promise<YosysSynthesisOutput> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const autoSanitize = options?.autoSanitize ?? true;
  const sourceFiles: VerilogSourceFile[] =
    options?.files && options.files.length > 0
      ? options.files
      : [{ name: 'design.v', content: rawCode }];

  const analysis = analyzeMultiFileVerilogProject(sourceFiles, {
    autoStrip: autoSanitize,
    customTopName: options?.customTopName,
  });

  const dec = new TextDecoder();
  let stdoutBuf = '';
  let stderrBuf = '';

  const includeFlags = analysis.includeDirs.map((dir) => `-I${dir}`).join(' ');
  const readVerilogCmd = `read_verilog -sv ${includeFlags} ${analysis.entryFiles.join(' ')}`;

  const yosysScript = [
    readVerilogCmd,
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
        ...analysis.yosysTree,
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
    autoWrappedModule: analysis.autoWrapped,
    sanitizeReport: analysis.combinedReport,
    sourceFilesCount: analysis.files.length,
    entryFiles: analysis.entryFiles,
  };
}
