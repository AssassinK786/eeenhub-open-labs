import { PdkSpiceSourceFile, TechFile } from '../types/vlsi';
import { Bsim4Corner, buildBsim4ModelCards, sanitizeSpiceIdent } from './bsim4Models';
import { getNgspiceMosParamAllowlist } from './ngspiceModelParams';

export interface ResolvedDeviceBinding {
  /** 'M' for standard .model card, 'X' for .subckt-wrapped PDK device (e.g. Sky130 sky130_fd_pr__nfet_01v8) */
  prefix: 'M' | 'X';
  /** Exact SPICE model or subckt name to instantiate */
  targetName: string;
  /** If prefix === 'X', optional inner MOSFET instance name inside the .subckt for @m.x1.<inner>[id] OP probing */
  innerMosName?: string;
  /** Whether the underlying model is Level 1/2/3 (exposes [von] rather than [vth]) */
  isLegacyLevel123?: boolean;
  /** Resolved SPICE MOSFET model level (e.g. 1, 2, 3, 8/49 for BSIM3, 14/54 for BSIM4) */
  modelLevel?: number;
  /** Minimum binned channel length / width (µm) declared by binned foundry models (e.g. GF180 lmin=0.28µm) */
  minLUm?: number;
  minWUm?: number;
  /** Number of terminal ports for .subckt wrappers (4 = D G S B, 5 = D G S B PSUB, 6 = D G S B DNW PSUB) */
  portCount?: number;
}

export interface DiscoveredPdkPassiveDevice {
  name: string;
  kind: 'res' | 'cap';
  subtype: 'poly_res' | 'diff_res' | 'nwell_res' | 'mim' | 'mom';
  format: 'model' | 'subckt';
  portCount: number;
  thirdPortTie?: 'gnd' | 'vdd';
  paramStyle: 'wl' | 'wrlr' | 'value';
  sheetResOhmPerSq?: number;
  areaCapFfPerUm2?: number;
  perimCapFfPerUm?: number;
  sourceFile: string;
}

export interface ResolvedPassiveBinding {
  prefix: 'R' | 'C' | 'X';
  targetName: string;
  kind: 'res' | 'cap';
  portCount: number;
  thirdPortTie?: 'gnd' | 'vdd';
  paramStyle: 'wl' | 'wrlr' | 'value';
  sheetResOhmPerSq?: number;
  areaCapFfPerUm2?: number;
  sourceFile: string;
}

export interface DiscoveredPdkMosDevice {
  name: string;
  type: 'nmos' | 'pmos';
  kind: 'model' | 'subckt';
  level: number;
  vth0?: number;
  tox?: string;
  minLUm?: number;
  maxLUm?: number;
  binCount: number;
  innerMosName?: string;
  portCount?: number;
  sourceFile: string;
}

export interface InspectedPdkFileSummary {
  path: string;
  format: 'spice' | 'spectre' | 'encrypted' | 'unsupported';
  sizeKb: number;
  lineCount: number;
  cornerSections: string[];
}

export interface UserPdkInspectionReport {
  hasCustomDeck: boolean;
  status: 'none' | 'ready' | 'partial' | 'fallback';
  files: InspectedPdkFileSummary[];
  cornerSections: string[];
  nmosModels: DiscoveredPdkMosDevice[];
  pmosModels: DiscoveredPdkMosDevice[];
  resistorModels: DiscoveredPdkPassiveDevice[];
  capacitorModels: DiscoveredPdkPassiveDevice[];
  passiveModelCount: number;
  missingIncludes: string[];
  encryptedFiles: string[];
  unsupportedPrimitives: string[];
  hadScaleOption: boolean;
  compatMode: 'hsa' | 'standard';
  recommendedCorner?: string;
  recommendedNmos?: string;
  recommendedPmos?: string;
}

export interface UserPdkDeckPlan {
  /** True when user's uploaded SPICE/Spectre PDK deck is actively mounted and used in ngspice-46 */
  usesUserDeck: boolean;
  /** Human-readable deck provenance label (e.g. "User PDK: toplevel.lib [tt]" or "Calibrated BSIM4.8.2") */
  deckLabel: string;
  /** Extra virtual MEMFS files to mount before running ngspice (e.g. { '/.spiceinit': '...', '/pdk/top.lib': '...' }) */
  virtualFiles: Record<string, string>;
  /** SPICE header lines (.param, .lib / .include / .model) to inject into circuit */
  headerLines: string[];
  /** Device binding for NMOS and PMOS transistors */
  nmosBinding: ResolvedDeviceBinding;
  pmosBinding: ResolvedDeviceBinding;
  /** Per-device PDK bindings keyed by lowercase model/subckt name for mixed-Vt / Core+IO circuits */
  mosBindingsByName?: Record<string, ResolvedDeviceBinding>;
  /** Per-device PDK passive bindings keyed by lowercase resistor/capacitor model/subckt name */
  passiveBindingsByName?: Record<string, ResolvedPassiveBinding>;
  /** Any external .lib / .include filenames referenced by the deck that were not uploaded */
  missingIncludeFiles?: string[];
  /** Active corner section name selected for this run, if any */
  activeCornerSection?: string;
  /** Optional non-fatal bilingual notice (e.g. OSDI/PSP fallback or missing external .include) */
  warningEn?: string;
  warningTr?: string;
}

const BUILTIN_STUB_PRM_FILES = new Set([
  'sky130.prm',
  'gf180mcu.prm',
  'ihp_sg13g2.prm',
  'freepdk45.prm',
  'scmos180.prm',
  'scmos350.prm',
  'scmos500.prm',
]);

const RESERVED_SPICE_EXPR_TOKENS = new Set([
  'sqrt', 'exp', 'log', 'log10', 'ln', 'abs', 'min', 'max', 'pow', 'pwr',
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh',
  'sgn', 'int', 'floor', 'ceil', 'nint', 'limit', 'if', 'ternary_fcn',
  'agauss', 'gauss', 'unif', 'aunif', 'flat', 'sgauss', 'pi', 'temp', 'temper', 'hertz',
  'l', 'w', 'ad', 'as', 'pd', 'ps', 'nf', 'mult', 'm', 'sa', 'sb', 'sd',
  'nrd', 'nrs', 'par', 'dtemp', 'sca', 'scb', 'scc', 'sc', 'delvto', 'mulu0',
  'geol', 'geow', 'area', 'perim', 'pj', 'weff', 'leff', 'w_eff', 'l_eff',
]);

const CORNER_SECTION_ALIASES: Record<Bsim4Corner, string[]> = {
  TT: ['tt', 'typical', 'typ', 'nom', 'nominal', 'tm', 'mos_tt', 'tt_mm', 'tt_lib', 'core_tt', 'tt_18', 'tt_12', 'tt_25', 'tt_33', 'tt_3v', 'tt_1v8', 'tt_1v2'],
  FF: ['ff', 'fast', 'mos_ff', 'ws_fast', 'ff_mm', 'ff_lib', 'core_ff', 'ff_18', 'ff_12', 'ff_25', 'ff_33'],
  SS: ['ss', 'slow', 'mos_ss', 'ws_slow', 'ss_mm', 'ss_lib', 'core_ss', 'ss_18', 'ss_12', 'ss_25', 'ss_33'],
  SF: ['sf', 'mos_sf', 'snfp', 'sf_mm', 'core_sf', 'sf_18', 'sf_12'],
  FS: ['fs', 'mos_fs', 'fnsp', 'fs_mm', 'core_fs', 'fs_18', 'fs_12'],
};

/** Normalizes any uploaded PDK filename / relative path into a safe clean POSIX relative path. */
export function normalizePdkVirtualPath(rawPath: string): string {
  const cleaned = String(rawPath || 'user_pdk.lib')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
  return cleaned || 'user_pdk.lib';
}

function getBaseName(p: string): string {
  const parts = normalizePdkVirtualPath(p).split('/');
  return parts[parts.length - 1] || p;
}

function getDirName(p: string): string {
  const parts = normalizePdkVirtualPath(p).split('/');
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
}

function resolveRelativePosix(baseDir: string, relRef: string): string {
  const cleanedRef = relRef.replace(/\\/g, '/').replace(/^["']|["']$/g, '').trim();
  if (!cleanedRef) return '';
  if (cleanedRef.startsWith('/')) {
    return normalizePdkVirtualPath(cleanedRef);
  }
  const combined = baseDir ? `${baseDir}/${cleanedRef}` : cleanedRef;
  const out: string[] = [];
  for (const seg of combined.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out.join('/');
}

/** Detects whether a model file uses Spectre (.scs) syntax. */
export function isSpectreModelSyntax(raw: string, filePath = ''): boolean {
  if (/^\s*simulator\s+lang\s*=\s*spectre\b/im.test(raw)) return true;
  if (/^\s*section\s+[a-zA-Z0-9_]+\b/im.test(raw) && /^\s*endsection\b/im.test(raw)) return true;
  if (/^\s*model\s+[a-zA-Z0-9_.$]+\s+(?:bsim3v3|bsim4|bsim3|mos1|mos2|mos3)\b/im.test(raw)) {
    return true;
  }
  if (/\.scs$/i.test(filePath) && !/^\s*\.model\s+/im.test(raw)) return true;
  return false;
}

function spectrePrimToSpiceLevel(prim: string): number | null {
  const p = prim.toLowerCase();
  if (p === 'bsim4' || p === 'bsim4v5' || p === 'bsim4v7' || p === 'bsim4v8') return 54;
  if (p === 'bsim3v3' || p === 'bsim3') return 49;
  if (p === 'mos1' || p === 'level1') return 1;
  if (p === 'mos2' || p === 'level2') return 2;
  if (p === 'mos3' || p === 'level3') return 3;
  return null;
}

/**
 * Strict O(N) single-pass scanner for `key = value` parameter assignments inside SPICE/Spectre
 * `.model` bodies. Handles spaced arithmetic expressions (`vth0 = - 4.55e-1 + dvth0`),
 * single-quoted `'...'`, braced `{...}`, and parenthesized expressions without quadratic slicing.
 */
function scanKeyValueAssignments(rawText: string): Array<{ key: string; value: string }> {
  let s = rawText.trim();
  // Strip outer wrapping `(` ... `)` commonly used on SPICE .model cards
  // (including decks where the closing `)` sits on a separate non-`+` line or has trailing inline comments)
  if (s.startsWith('(')) {
    let depth = 0;
    let inSq = false;
    let inDq = false;
    let closesBeforeEnd = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inSq) {
        if (ch === "'") inSq = false;
        continue;
      }
      if (inDq) {
        if (ch === '"') inDq = false;
        continue;
      }
      if (ch === "'") { inSq = true; continue; }
      if (ch === '"') { inDq = true; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          if (i < s.length - 1) closesBeforeEnd = true;
          break;
        }
      }
    }
    if (!closesBeforeEnd) {
      s = s.slice(1);
      if (depth === 0 && s.trimEnd().endsWith(')')) {
        s = s.trimEnd().slice(0, -1);
      }
      s = s.trim();
    }
  }

  const n = s.length;
  const boundaries: Array<{ key: string; keyStart: number; valStart: number }> = [];
  let inSingle = false;
  let inDouble = false;
  let braceDepth = 0;
  let parenDepth = 0;

  const isIdentChar = (code: number) =>
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 95;
  const isIdentStart = (code: number) =>
    (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;

  for (let i = 0; i < n; i++) {
    const ch = s.charCodeAt(i);
    if (inSingle) {
      if (ch === 39) inSingle = false; // '
      continue;
    }
    if (inDouble) {
      if (ch === 34) inDouble = false; // "
      continue;
    }
    if (ch === 39) {
      inSingle = true;
      continue;
    }
    if (ch === 34) {
      inDouble = true;
      continue;
    }
    if (ch === 123) {
      braceDepth++;
      continue;
    }
    if (ch === 125) {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (ch === 40) {
      parenDepth++;
      continue;
    }
    if (ch === 41) {
      if (parenDepth > 0) parenDepth--;
      continue;
    }
    // Top-level '=' (ignore '==', '!=', '<=', '>=')
    if (ch === 61 && braceDepth === 0 && parenDepth === 0) {
      const next = i + 1 < n ? s.charCodeAt(i + 1) : 0;
      const prevRaw = i > 0 ? s.charCodeAt(i - 1) : 0;
      if (next === 61 || prevRaw === 33 || prevRaw === 60 || prevRaw === 62 || prevRaw === 61) {
        if (next === 61) i++;
        continue;
      }
      // Walk backward over whitespace to find the parameter identifier
      let endIdent = i - 1;
      while (endIdent >= 0 && s.charCodeAt(endIdent) <= 32) endIdent--;
      if (endIdent < 0 || !isIdentChar(s.charCodeAt(endIdent))) continue;
      let startIdent = endIdent;
      while (startIdent > 0 && isIdentChar(s.charCodeAt(startIdent - 1))) startIdent--;
      if (!isIdentStart(s.charCodeAt(startIdent))) continue;
      // Identifier must begin at start-of-string or after delimiter/whitespace (not inside `a.b=`)
      if (startIdent > 0) {
        const before = s.charCodeAt(startIdent - 1);
        if (before > 32 && before !== 44 && before !== 40 && before !== 59 && before !== 43) {
          continue;
        }
      }
      boundaries.push({
        key: s.slice(startIdent, endIdent + 1).toLowerCase(),
        keyStart: startIdent,
        valStart: i + 1,
      });
    }
  }

  const out: Array<{ key: string; value: string }> = [];
  for (let b = 0; b < boundaries.length; b++) {
    const cur = boundaries[b];
    const valEnd = b + 1 < boundaries.length ? boundaries[b + 1].keyStart : n;
    let val = s.slice(cur.valStart, valEnd).trim();
    // Strip trailing comma or stray continuation '+' at end of value
    val = val.replace(/[,;]+\s*$/, '').trim();
    if (val) {
      out.push({ key: cur.key, value: val });
    }
  }
  return out;
}

/** Formats a single parameter RHS cleanly for ngspice .model cards (strict O(N)). */
function formatModelParamRhs(rawVal: string): string {
  let val = rawVal.trim().replace(/e-00\b/gi, 'e+00');
  if (!val) return val;
  if (val.startsWith('{') || val.startsWith("'") || val.startsWith('"')) {
    return val;
  }
  // Remove spaces around arithmetic operators inside unquoted expressions (e.g. `- 4.55e-01 + dvth0`)
  const compact = val.replace(/\s+/g, '');
  const strippedSci = compact.replace(/^[+-]/, '').replace(/[eE][+-]\d+/g, '');
  if (/[+\-*/()]/.test(strippedSci)) {
    return `{${compact}}`;
  }
  return compact;
}

/** Wraps bare arithmetic expressions on parameter RHS in `{...}` so ngspice evaluates them reliably inside .model cards. */
function normalizeModelParamAssignments(paramText: string, defaultIsPmos: boolean): {
  polarity: 'nmos' | 'pmos';
  params: string[];
} {
  let polarity: 'nmos' | 'pmos' = defaultIsPmos ? 'pmos' : 'nmos';
  const params: string[] = [];
  const pairs = scanKeyValueAssignments(paramText.replace(/\r?\n/g, ' '));
  for (let i = 0; i < pairs.length; i++) {
    const { key, value } = pairs[i];
    if (key === 'type') {
      if (value.toLowerCase().startsWith('p')) polarity = 'pmos';
      else if (value.toLowerCase().startsWith('n')) polarity = 'nmos';
      continue;
    }
    if (key === 'compatible' || key === 'scale') continue;
    const formatted = formatModelParamRhs(value);
    if (formatted) {
      params.push(`${key}=${formatted}`);
    }
  }
  return { polarity, params };
}

/**
 * Strips encrypted `.prot ... .unprot` / `BEGIN ENCRYPTION ... END ENCRYPTION` spans in O(N)
 * while preserving all plaintext `.model` / `.subckt` / `.lib` sections in monolithic libraries.
 */
function stripProtectedBlocks(raw: string): { text: string; strippedBlockCount: number } {
  if (!/\.prot|BEGIN\s+ENCRYPTION/i.test(raw)) {
    return { text: raw, strippedBlockCount: 0 };
  }
  const lines = raw.split(/\r?\n/);
  const out: string[] = [];
  let inProt = false;
  let strippedBlockCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!inProt) {
      if (
        !trimmed.startsWith('*') &&
        !trimmed.startsWith('//') &&
        (/^\.prot(?:ect)?\b/i.test(trimmed) || /BEGIN\s+ENCRYPTION/i.test(trimmed))
      ) {
        inProt = true;
        strippedBlockCount++;
        out.push('* [VLSI Studio skipped encrypted block]');
        continue;
      }
      out.push(line);
    } else {
      if (/^\.unprot(?:ect)?\b/i.test(trimmed) || /END\s+ENCRYPTION/i.test(trimmed)) {
        inProt = false;
      }
    }
  }
  return { text: out.join('\n'), strippedBlockCount };
}

// Lightweight LRU cache so multi-pass calls (parseTechFileBundle -> inspectUserPdkDeck -> resolveSpiceModelDeckPlan)
// never re-transpile or re-sanitize 10-20 MB monolithic foundry libraries repeatedly!
const SPECTRE_TRANSPILE_CACHE = new Map<
  string,
  { spiceText: string; wasSpectre: boolean; unsupportedPrimitives: string[] }
>();
const SANITIZE_MODEL_CACHE = new Map<string, string>();

function makeDeckCacheKey(tag: string, raw: string): string {
  const n = raw.length;
  return `${tag}|${n}|${raw.slice(0, 64)}|${raw.slice(n >> 1, (n >> 1) + 32)}|${raw.slice(Math.max(0, n - 64))}`;
}

function setBoundedCache<T>(map: Map<string, T>, key: string, val: T, maxEntries = 12): void {
  if (map.size >= maxEntries) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, val);
}

/**
 * Clean-room ngspice-46 WASM `.model` sanitizer for MOS1/2/3, BSIM3v3 (L8/49), and BSIM4 (L14/54):
 *  - Maps standard SPICE junction/noise/temperature aliases (`php`, `cjgate`, `cta`, `ctp`, `pta`, `ptp`, `noimod`, etc.)
 *  - Normalizes scientific `level=4.9000e+01` -> `level=49` and `version=3.2000e+00` -> `version=3.2`
 *  - Filters against the official open-source ngspice-46 parameter table so Emscripten/musl `strtod(EINVAL)`
 *    never aborts on extension parameters inside external SPICE or .scs model decks.
 */
function sanitizeNgspiceMosModelCards(spiceText: string): string {
  const cacheKey = makeDeckCacheKey('san', spiceText);
  const cached = SANITIZE_MODEL_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  const lines = spiceText.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const hdr = line.match(/^\s*\.model\s+([^\s(]+)\s+(nmos|pmos)\b([\s\S]*)$/i);
    if (!hdr) {
      out.push(line);
      i++;
      continue;
    }

    const modelName = hdr[1];
    const polarity = hdr[2].toLowerCase();
    const parts: string[] = [hdr[3] || ''];
    i++;

    // Collect all `+` continuation lines (allowing interstitial blank/comment lines common in external .mdl/.lib files)
    while (i < lines.length) {
      let look = i;
      while (look < lines.length) {
        const lt = lines[look].trim();
        if (!lt || lt.startsWith('*')) {
          look++;
          continue;
        }
        break;
      }
      if (look < lines.length && lines[look].trim().startsWith('+')) {
        parts.push(lines[look].trim().slice(1));
        i = look + 1;
      } else if (look < lines.length && lines[look].trim() === ')') {
        // Consume orphan closing `)` line terminating a multi-line `.model name nmos ( ... \n )` block
        parts.push(')');
        i = look + 1;
        break;
      } else {
        break;
      }
    }

    const rawBody = parts.join(' ');
    const pairs = scanKeyValueAssignments(rawBody);
    if (pairs.length === 0) {
      out.push(`.model ${modelName} ${polarity}`);
      continue;
    }

    let level = 1;
    for (let p = 0; p < pairs.length; p++) {
      if (pairs[p].key === 'level') {
        const lv = parseLeadingSpiceNum(pairs[p].value);
        if (Number.isFinite(lv) && lv > 0) level = Math.round(lv);
        break;
      }
    }

    const allowlist = getNgspiceMosParamAllowlist(level);
    if (!allowlist) {
      // Non-MOS1..3/BSIM3/BSIM4 level (e.g. PSP103 / BSIM-CMG): preserve verbatim for detection
      out.push(`.model ${modelName} ${polarity} ${rawBody.trim()}`);
      continue;
    }

    const presentKeys = new Set<string>(pairs.map((p) => p.key));
    const finalMap = new Map<string, string>();
    const addIfAllowed = (k: string, v: string) => {
      if (!allowlist.has(k) || finalMap.has(k)) return;
      finalMap.set(k, v);
    };

    for (let p = 0; p < pairs.length; p++) {
      const k = pairs[p].key;
      let v = formatModelParamRhs(pairs[p].value);
      if (!v) continue;

      if (k === 'level') {
        finalMap.set('level', String(level));
        continue;
      }
      if (k === 'version') {
        const vn = Number(v);
        if ((level === 8 || level === 49) && Number.isFinite(vn) && vn < 3.2) {
          // ngspice-46 legacy BSIM3v3.1 device rejects v3.2+ junction/temp params (pbsw/cjswg/tcj/tpb) with strtod(EINVAL);
          // BSIM3v3.2.4 is backward-compatible with v3.1 while supporting the full BSIM3v3 parameter table.
          finalMap.set('version', '3.2.4');
        } else {
          finalMap.set('version', Number.isFinite(vn) && /[eE]/.test(v) ? String(vn) : v);
        }
        continue;
      }

      // Standard SPICE -> UC Berkeley BSIM3v3 (L8/49) & BSIM4 (L14/54) parameter aliases
      if (level === 8 || level === 49) {
        if (k === 'php' && !presentKeys.has('pbsw')) {
          addIfAllowed('pbsw', v);
          continue;
        }
        if (k === 'cjgate' && !presentKeys.has('cjswg')) {
          addIfAllowed('cjswg', v);
          continue;
        }
        if (k === 'n' && !presentKeys.has('nj')) {
          addIfAllowed('nj', v);
          continue;
        }
        if (k === 'cta' && !presentKeys.has('tcj')) {
          addIfAllowed('tcj', v);
          continue;
        }
        if (k === 'ctp' && !presentKeys.has('tcjsw')) {
          addIfAllowed('tcjsw', v);
          continue;
        }
        if (k === 'pta' && !presentKeys.has('tpb')) {
          addIfAllowed('tpb', v);
          continue;
        }
        if (k === 'ptp' && !presentKeys.has('tpbsw')) {
          addIfAllowed('tpbsw', v);
          continue;
        }
      } else if (level === 14 || level === 54) {
        if ((k === 'php' || k === 'pbsw') && !allowlist.has(k)) {
          if (!presentKeys.has('pbsws')) addIfAllowed('pbsws', v);
          if (!presentKeys.has('pbswd')) addIfAllowed('pbswd', v);
          continue;
        }
        if ((k === 'cjgate' || k === 'cjswg') && !allowlist.has(k)) {
          if (!presentKeys.has('cjswgs')) addIfAllowed('cjswgs', v);
          if (!presentKeys.has('cjswgd')) addIfAllowed('cjswgd', v);
          continue;
        }
        if (k === 'pb' && !allowlist.has(k)) {
          if (!presentKeys.has('pbs')) addIfAllowed('pbs', v);
          if (!presentKeys.has('pbd')) addIfAllowed('pbd', v);
          continue;
        }
        if (k === 'cj' && !allowlist.has(k)) {
          if (!presentKeys.has('cjs')) addIfAllowed('cjs', v);
          if (!presentKeys.has('cjd')) addIfAllowed('cjd', v);
          continue;
        }
        if (k === 'mj' && !allowlist.has(k)) {
          if (!presentKeys.has('mjs')) addIfAllowed('mjs', v);
          if (!presentKeys.has('mjd')) addIfAllowed('mjd', v);
          continue;
        }
        if (k === 'cjsw' && !allowlist.has(k)) {
          if (!presentKeys.has('cjsws')) addIfAllowed('cjsws', v);
          if (!presentKeys.has('cjswd')) addIfAllowed('cjswd', v);
          continue;
        }
        if (k === 'mjsw' && !allowlist.has(k)) {
          if (!presentKeys.has('mjsws')) addIfAllowed('mjsws', v);
          if (!presentKeys.has('mjswd')) addIfAllowed('mjswd', v);
          continue;
        }
        if (k === 'mjswg' && !allowlist.has(k)) {
          if (!presentKeys.has('mjswgs')) addIfAllowed('mjswgs', v);
          if (!presentKeys.has('mjswgd')) addIfAllowed('mjswgd', v);
          continue;
        }
        if (k === 'js' && !allowlist.has(k)) {
          if (!presentKeys.has('jss')) addIfAllowed('jss', v);
          if (!presentKeys.has('jsd')) addIfAllowed('jsd', v);
          continue;
        }
        if (k === 'jsw' && !allowlist.has(k)) {
          if (!presentKeys.has('jsws')) addIfAllowed('jsws', v);
          if (!presentKeys.has('jswd')) addIfAllowed('jswd', v);
          continue;
        }
        if (k === 'xti' && !allowlist.has(k)) {
          if (!presentKeys.has('xtis')) addIfAllowed('xtis', v);
          if (!presentKeys.has('xtid')) addIfAllowed('xtid', v);
          continue;
        }
        if ((k === 'n' || k === 'nj') && !allowlist.has(k)) {
          if (!presentKeys.has('njs')) addIfAllowed('njs', v);
          if (!presentKeys.has('njd')) addIfAllowed('njd', v);
          continue;
        }
        if (k === 'noimod' && !presentKeys.has('fnoimod')) {
          addIfAllowed('fnoimod', v);
          continue;
        }
        if (k === 'cta' && !presentKeys.has('tcj')) {
          addIfAllowed('tcj', v);
          continue;
        }
        if (k === 'ctp' && !presentKeys.has('tcjsw')) {
          addIfAllowed('tcjsw', v);
          continue;
        }
        if (k === 'pta' && !presentKeys.has('tpb')) {
          addIfAllowed('tpb', v);
          continue;
        }
        if (k === 'ptp' && !presentKeys.has('tpbsw')) {
          addIfAllowed('tpbsw', v);
          continue;
        }
      }

      if (allowlist.has(k)) {
        finalMap.set(k, v);
      }
    }

    // Emit clean multi-line SPICE .model card (8 params/line keeps ngspice line buffers well within limits)
    const entries = [...finalMap.entries()].map(([k, v]) => `${k}=${v}`);
    if (entries.length <= 8) {
      out.push(`.model ${modelName} ${polarity} ( ${entries.join(' ')} )`);
    } else {
      out.push(`.model ${modelName} ${polarity} (`);
      for (let e = 0; e < entries.length; e += 8) {
        const suffix = e + 8 >= entries.length ? ' )' : '';
        out.push(`+ ${entries.slice(e, e + 8).join(' ')}${suffix}`);
      }
    }
  }

  const result = out.join('\n');
  setBoundedCache(SANITIZE_MODEL_CACHE, cacheKey, result);
  return result;
}

/**
 * Clean-room Spectre (.scs) -> Standard SPICE transpiler for ngspice-46 (HSA mode).
 * Converts:
 *   - `simulator lang=spectre` / `simulator lang=spice` mid-file switches
 *   - `//` and `/* ... *\/` comments + `\` line continuations
 *   - `section <sec>` / `endsection` -> `.lib <sec>` / `.endl <sec>`
 *   - `include "file" section=sec` -> `.lib "file" sec` & `include "file"` -> `.include "file"`
 *   - `parameters a=1 b=2` -> `.param a=1 b=2`
 *   - Flat & binned `model <name> bsim3v3|bsim4|mos1..3 { ... }` -> `.model <name>[.<bin>] nmos|pmos level=49|54 ...`
 *   - `[inline] subckt <name> (p1 p2 ...)` / `ends` -> `.subckt` / `.ends`
 */
export function transpileSpectreToSpice(raw: string, filePath = 'models.scs'): {
  spiceText: string;
  wasSpectre: boolean;
  unsupportedPrimitives: string[];
} {
  if (!isSpectreModelSyntax(raw, filePath)) {
    return { spiceText: raw, wasSpectre: false, unsupportedPrimitives: [] };
  }

  const cacheKey = makeDeckCacheKey(normalizePdkVirtualPath(filePath), raw);
  const cached = SPECTRE_TRANSPILE_CACHE.get(cacheKey);
  if (cached) return cached;

  const unsupportedSet = new Set<string>();
  // Remove /* ... */ block comments while preserving line count roughly
  const withoutBlocks = raw.includes('/*')
    ? raw.replace(/\/\*[\s\S]*?\*\//g, (blk) => blk.replace(/[^\n]/g, ' '))
    : raw;

  // Split lines, strip // comments, join both trailing `\` AND SPICE-style leading `+` continuations (strict O(N) array buffers!)
  const rawLines = withoutBlocks.split(/\r?\n/);
  const logicalChunks: string[][] = [];
  let accParts: string[] = [];
  let lastStmtIdx = -1;
  let scanLang: 'spectre' | 'spice' = 'spectre';
  for (let rIdx = 0; rIdx < rawLines.length; rIdx++) {
    const rLine = rawLines[rIdx];
    const slashIdx = scanLang === 'spectre' ? rLine.indexOf('//') : -1;
    const noSlashComment = slashIdx >= 0 ? rLine.slice(0, slashIdx) : rLine;
    const trimmedRight = noSlashComment.trimEnd();
    if (trimmedRight.endsWith('\\')) {
      accParts.push(trimmedRight.slice(0, -1));
      continue;
    }
    let fullLine: string;
    if (accParts.length > 0) {
      accParts.push(noSlashComment);
      fullLine = accParts.join(' ');
      accParts = [];
    } else {
      fullLine = noSlashComment;
    }
    const tr = fullLine.trim();

    if (tr.length >= 14 && (tr.charCodeAt(0) === 115 || tr.charCodeAt(0) === 83)) {
      const langHit = tr.match(/^simulator\s+lang\s*=\s*(spectre|spice)\b/i);
      if (langHit) {
        scanLang = langHit[1].toLowerCase() as 'spectre' | 'spice';
        logicalChunks.push([fullLine]);
        lastStmtIdx = -1;
        continue;
      }
    }

    if (!tr || tr.charCodeAt(0) === 42) {
      logicalChunks.push([fullLine]);
      continue;
    }

    // Join SPICE-style leading `+` continuation lines onto the preceding logical statement in O(1) amortized!
    if (scanLang === 'spectre' && tr.charCodeAt(0) === 43 && lastStmtIdx >= 0) {
      logicalChunks[lastStmtIdx].push(tr.slice(1).trim());
      continue;
    }

    logicalChunks.push([fullLine]);
    if (/^(?:endsection|ends|endlibrary|\})\b/i.test(tr)) {
      lastStmtIdx = -1;
    } else {
      lastStmtIdx = logicalChunks.length - 1;
    }
  }
  if (accParts.length > 0) logicalChunks.push([accParts.join(' ')]);
  const logicalLines = logicalChunks.map((parts) => (parts.length === 1 ? parts[0] : parts.join(' ')));

  const outLines: string[] = [
    `* [VLSI Studio Spectre->SPICE transpiled from ${normalizePdkVirtualPath(filePath)}]`,
  ];
  let langMode: 'spectre' | 'spice' = 'spectre';
  let activeInlineSubckt: string | null = null;
  let i = 0;

  while (i < logicalLines.length) {
    const line = logicalLines[i];
    const trimmed = line.trim();
    i++;

    if (!trimmed) {
      outLines.push('');
      continue;
    }

    // Handle language switching directives
    const simLangMatch = trimmed.match(/^simulator\s+lang\s*=\s*(spectre|spice)\b/i);
    if (simLangMatch) {
      langMode = simLangMatch[1].toLowerCase() as 'spectre' | 'spice';
      outLines.push(`* ${trimmed}`);
      continue;
    }

    if (trimmed.startsWith('*')) {
      outLines.push(line);
      continue;
    }

    // Pass SPICE lines directly when switched to `simulator lang=spice`
    if (langMode === 'spice' || trimmed.startsWith('.')) {
      outLines.push(line);
      continue;
    }

    // Detect unsupported Verilog-A / OSDI directives in Spectre
    if (/^ahdl_include\b/i.test(trimmed)) {
      unsupportedSet.add('Verilog-A (ahdl_include)');
      outLines.push(`* [VLSI Studio skipped ahdl_include] ${trimmed}`);
      continue;
    }

    // library / endlibrary wrapper
    if (/^(?:library|endlibrary)\b/i.test(trimmed)) {
      outLines.push(`* ${trimmed}`);
      continue;
    }

    // section <name> / endsection [name]
    const secMatch = trimmed.match(/^section\s+([a-zA-Z0-9_]+)/i);
    if (secMatch) {
      outLines.push(`.lib ${secMatch[1]}`);
      continue;
    }
    const endSecMatch = trimmed.match(/^endsection(?:\s+([a-zA-Z0-9_]+))?/i);
    if (endSecMatch) {
      outLines.push(endSecMatch[1] ? `.endl ${endSecMatch[1]}` : '.endl');
      continue;
    }

    // include "file.scs" section=tt  |  include "file.scs"
    const incMatch = trimmed.match(
      /^include\s+(?:["']([^"']+)["']|(\S+))(?:\s+section\s*=\s*([a-zA-Z0-9_]+))?/i
    );
    if (incMatch) {
      const target = incMatch[1] || incMatch[2];
      const sec = incMatch[3];
      outLines.push(sec ? `.lib "${target}" ${sec}` : `.include "${target}"`);
      continue;
    }

    // parameters a=1 b=2+c
    const paramMatch = trimmed.match(/^parameters\s+([\s\S]+)$/i);
    if (paramMatch) {
      outLines.push(`.param ${paramMatch[1].trim()}`);
      continue;
    }

    // [inline] subckt name (d g s b) / ends [name]
    const subMatch = trimmed.match(/^(inline\s+)?subckt\s+([a-zA-Z0-9_.$]+)\s*(?:\(([^)]*)\)|([^\r\n]*))$/i);
    if (subMatch) {
      const isInline = Boolean(subMatch[1]);
      const sName = subMatch[2];
      const sPorts = (subMatch[3] || subMatch[4] || '').trim();
      activeInlineSubckt = isInline ? sName.toLowerCase() : null;
      outLines.push(`.subckt ${sName} ${sPorts}`.trim());
      continue;
    }
    const endsMatch = trimmed.match(/^ends(?:\s+([a-zA-Z0-9_.$]+))?\b/i);
    if (endsMatch) {
      activeInlineSubckt = null;
      outLines.push(endsMatch[1] ? `.ends ${endsMatch[1]}` : '.ends');
      continue;
    }

    // model <name> <prim> ... (either single-line or braced `{ ... }` block including numbered bins!)
    const modelHdr = trimmed.match(/^model\s+([a-zA-Z0-9_.$]+)\s+([a-zA-Z0-9_]+)\s*([\s\S]*)$/i);
    if (modelHdr) {
      const mName = modelHdr[1];
      const prim = modelHdr[2];
      let rest = modelHdr[3] || '';
      const primLow = prim.toLowerCase();

      // Collect full braced block `{ ... }` if present (even if `{` is on the next line)
      if (!rest.includes('{') && i < logicalLines.length && logicalLines[i].trim().startsWith('{')) {
        rest = `${rest} ${logicalLines[i]}`;
        i++;
      }
      if (rest.includes('{')) {
        const restParts: string[] = [rest];
        let depth = 0;
        for (let ci = 0; ci < rest.length; ci++) {
          const code = rest.charCodeAt(ci);
          if (code === 123) depth++;
          else if (code === 125) depth--;
        }
        while (depth > 0 && i < logicalLines.length) {
          const nextL = logicalLines[i++];
          restParts.push(nextL);
          for (let ci = 0; ci < nextL.length; ci++) {
            const code = nextL.charCodeAt(ci);
            if (code === 123) depth++;
            else if (code === 125) depth--;
          }
        }
        if (restParts.length > 1) rest = restParts.join('\n');
      }

      const level = spectrePrimToSpiceLevel(primLow);
      if (/^(?:psp103|psp102|psp103va|bsimcmg|hisim|mosvar)/i.test(primLow)) {
        unsupportedSet.add(prim.toUpperCase());
        outLines.push(`* [VLSI Studio unsupported Spectre model ${prim}] ${mName}`);
        continue;
      }

      if (level !== null) {
        const defaultIsPmos = /^(?:p|pch|pfet|pmos)/i.test(mName) || /(?:_p|_pch|_pfet|_pmos)/i.test(mName);
        const outerOpen = rest.indexOf('{');
        const outerClose = rest.lastIndexOf('}');
        const innerBody =
          outerOpen >= 0 && outerClose > outerOpen
            ? rest.slice(outerOpen + 1, outerClose)
            : rest;

        // Check for Spectre binned models: `1: { ... }` or `1: type=n lmin=...`
        // Also inherit any shared preamble parameters (e.g. `type=n` or `toxe=...`) written before `1:`!
        const binChunks: Array<{ binId: string; body: string }> = [];
        let sharedPolarity: 'nmos' | 'pmos' = defaultIsPmos ? 'pmos' : 'nmos';
        let sharedParams: string[] = [];
        const hasNumberedBins = /(?:^|\n)\s*\d+\s*:/m.test(innerBody);
        if (hasNumberedBins) {
          const binStarts = [...innerBody.matchAll(/(?:^|\n)\s*(\d+)\s*:/g)];
          const preambleText = innerBody.slice(0, binStarts[0].index ?? 0).trim();
          if (preambleText) {
            const pre = normalizeModelParamAssignments(preambleText, defaultIsPmos);
            sharedPolarity = pre.polarity;
            sharedParams = pre.params;
          }
          for (let bIdx = 0; bIdx < binStarts.length; bIdx++) {
            const binId = binStarts[bIdx][1];
            const startPos = (binStarts[bIdx].index ?? 0) + binStarts[bIdx][0].length;
            const endPos =
              bIdx + 1 < binStarts.length ? (binStarts[bIdx + 1].index ?? innerBody.length) : innerBody.length;
            let chunk = innerBody.slice(startPos, endPos).trim();
            if (chunk.startsWith('{') && chunk.endsWith('}')) {
              chunk = chunk.slice(1, -1);
            }
            binChunks.push({ binId, body: chunk });
          }
        } else {
          binChunks.push({ binId: '', body: innerBody });
        }

        for (const chunk of binChunks) {
          const { polarity, params } = normalizeModelParamAssignments(
            chunk.body,
            sharedPolarity === 'pmos'
          );
          const mergedMap = new Map<string, string>();
          for (const sp of sharedParams) {
            const eq = sp.indexOf('=');
            if (eq > 0) mergedMap.set(sp.slice(0, eq), sp);
          }
          for (const bp of params) {
            const eq = bp.indexOf('=');
            if (eq > 0) mergedMap.set(bp.slice(0, eq), bp);
          }
          // ngspice binned-model selector requires explicit lmin/lmax AND wmin/wmax on every `.bin`
          // (Spectre treats omitted bounds as unconstrained, whereas ngspice defaults omitted wmax to 0!)
          if (chunk.binId) {
            if (!mergedMap.has('lmin')) mergedMap.set('lmin', 'lmin=1e-9');
            if (!mergedMap.has('lmax')) mergedMap.set('lmax', 'lmax=1e-2');
            if (!mergedMap.has('wmin')) mergedMap.set('wmin', 'wmin=1e-9');
            if (!mergedMap.has('wmax')) mergedMap.set('wmax', 'wmax=1e-2');
          }
          if (!mergedMap.has('version')) {
            if (level === 54) mergedMap.set('version', 'version=4.8.2');
            else if (level === 49) mergedMap.set('version', 'version=3.3');
          }
          const mergedParams = [...mergedMap.values()];
          const cardName = chunk.binId ? `${mName}.${chunk.binId}` : mName;
          const hasLevelParam = mergedParams.some((p) => p.startsWith('level='));
          const allParams = hasLevelParam ? mergedParams : [`level=${level}`, ...mergedParams];
          outLines.push(`.model ${cardName} ${polarity} ( ${allParams.join(' ')} )`);
        }
        continue;
      }

      // Passive Spectre models (resistor / capacitor / diode) -> keep commented cleanly so they don't break SPICE parser
      outLines.push(`* [Spectre ${prim} model ${mName}]`);
      continue;
    }

    // Spectre subckt instance line:
    //  - Inside `inline subckt <name>`, the primary inner MOSFET is named `<name> (d g s b) <model> ...`
    //    -> rewrite to valid SPICE MOSFET instance `m_inline d g s b <model> ...`!
    //  - Standard instance `m1 (d g s b) nch w=w l=l` -> `m1 d g s b nch w=w l=l`
    if (activeInlineSubckt) {
      const inlineInstMatch = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_.$]*)\s*\(([^)]+)\)\s+([\s\S]+)$/);
      if (inlineInstMatch && inlineInstMatch[1].toLowerCase() === activeInlineSubckt) {
        const instName = /^m/i.test(inlineInstMatch[1]) ? inlineInstMatch[1] : 'm_inline';
        outLines.push(`${instName} ${inlineInstMatch[2].trim()} ${inlineInstMatch[3].trim()}`);
        continue;
      }
    }
    const instMatch = trimmed.match(/^([mrxcdq][a-zA-Z0-9_.$]*)\s*\(([^)]+)\)\s+([\s\S]+)$/i);
    if (instMatch) {
      outLines.push(`${instMatch[1]} ${instMatch[2].trim()} ${instMatch[3].trim()}`);
      continue;
    }

    // Skip Spectre-only statistics / simulator / options blocks safely
    if (/^(?:statistics|options|global|ahdl_include|info|save)\b/i.test(trimmed)) {
      if (trimmed.includes('{')) {
        let depth = 0;
        for (const ch of trimmed) {
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
        }
        while (depth > 0 && i < logicalLines.length) {
          const nextL = logicalLines[i++];
          for (const ch of nextL) {
            if (ch === '{') depth++;
            else if (ch === '}') depth--;
          }
        }
      }
      outLines.push(`* [Spectre directive skipped] ${trimmed.slice(0, 80)}`);
      continue;
    }

    outLines.push(`* ${trimmed}`);
  }

  const res = {
    spiceText: outLines.join('\n'),
    wasSpectre: true,
    unsupportedPrimitives: [...unsupportedSet],
  };
  setBoundedCache(SPECTRE_TRANSPILE_CACHE, cacheKey, res);
  return res;
}

/**
 * Statically scans `{ ... }` and `'...'` parameter expressions inside a user-uploaded PDK deck
 * to pre-declare any unresolved foundry corner/mismatch switch parameters as `.param <id>=0` in 1 pass.
 */
function collectUnresolvedDeckParams(rawDeck: string): string[] {
  const defined = new Set<string>([
    'mc_mm_switch',
    'mc_pr_switch',
    'sw_stat_global',
    'sw_stat_mismatch',
    'fnoicor',
  ]);
  for (const m of rawDeck.matchAll(/(?:\.param|\+|\.subckt[^\n]*)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=/gim)) {
    defined.add(m[1].toLowerCase());
  }
  for (const m of rawDeck.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(?:[-+0-9.'{])/g)) {
    if (/slope|switch|cor|stat|mis_|var_|par_|p_sqrt/i.test(m[1])) {
      defined.add(m[1].toLowerCase());
    }
  }
  const missing: string[] = [];
  const seenMissing = new Set<string>();
  for (const m of rawDeck.matchAll(/(?:\{([^}]{1,300})\}|'([^']{1,300})')/g)) {
    const expr = m[1] || m[2] || '';
    for (const idMatch of expr.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]{2,})\b/g)) {
      const tok = idMatch[1];
      const low = tok.toLowerCase();
      if (defined.has(low) || RESERVED_SPICE_EXPR_TOKENS.has(low) || seenMissing.has(low)) {
        continue;
      }
      if (
        /slope|switch|corner|stat|mismatch|global|fnoicor|__.*__|delta_|dvt_|dvth|process|mc_|sw_/i.test(
          tok
        )
      ) {
        seenMissing.add(low);
        missing.push(tok);
      }
    }
  }
  return missing;
}

function parseLeadingSpiceNum(raw: string | undefined): number {
  if (!raw) return NaN;
  const m = raw.match(/^[{'"]*\s*([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)([fpnumkMgT]?)/);
  if (!m) return NaN;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return NaN;
  const mult: Record<string, number> = {
    f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6, g: 1e9, T: 1e12,
  };
  return m[2] && mult[m[2]] ? num * mult[m[2]] : num;
}

function getEffectiveDeckFiles(tech: TechFile): PdkSpiceSourceFile[] {
  if (tech.spiceDeckFiles && tech.spiceDeckFiles.length > 0) {
    return tech.spiceDeckFiles
      .filter((f) => f && typeof f.content === 'string' && f.content.trim().length > 0)
      .map((f) => ({
        path: normalizePdkVirtualPath(f.path),
        content: f.content,
      }));
  }
  const raw = (tech.rawSpiceModels || '').trim();
  const fileName = tech.prmFileName || 'user_pdk.lib';
  const isBuiltinStub =
    !tech.isCustom && BUILTIN_STUB_PRM_FILES.has(fileName.trim().toLowerCase());
  if (!raw || raw.length < 24 || isBuiltinStub) return [];
  return [{ path: normalizePdkVirtualPath(fileName), content: raw }];
}

interface PreparedPdkFile {
  path: string;
  mountPath: string;
  originalFormat: 'spice' | 'spectre' | 'encrypted' | 'unsupported';
  spiceText: string;
  cornerSections: string[];
  hadScaleOption: boolean;
  unsupportedPrimitives: string[];
  referencedFiles: Array<{ rawRef: string; kind: 'lib' | 'include'; section?: string }>;
}

/**
 * Strict O(N) SPICE continuation normalizer:
 * Many foundry decks place blank lines or `*` comment lines between a `.subckt`, `.param`, or `.model`
 * header and its `+` continuation lines. ngspice breaks continuation on blank lines, causing orphaned `+`
 * lines (`Formula() error` / missing default params). This pass removes interstitial blank/comment lines
 * ONLY when followed immediately by a `+` continuation line, leaving all other comments intact.
 */
function collapseSpacedSpiceContinuations(spiceText: string): string {
  const lines = spiceText.split(/\r?\n/);
  const out: string[] = [];
  const pending: string[] = [];
  let hasActiveStmt = false;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const tr = ln.trim();
    if (!tr || tr.startsWith('*')) {
      pending.push(ln);
      continue;
    }
    if (tr.startsWith('+') && hasActiveStmt) {
      // Drop interstitial blank/comment lines so `+` attaches directly to the active statement
      pending.length = 0;
      out.push(ln);
      continue;
    }
    if (pending.length > 0) {
      for (let j = 0; j < pending.length; j++) out.push(pending[j]);
      pending.length = 0;
    }
    out.push(ln);
    hasActiveStmt = true;
  }
  for (let j = 0; j < pending.length; j++) out.push(pending[j]);
  return out.join('\n');
}

/**
 * Clean-room ngspice compatibility rewrite for `.subckt` blocks that declare a local parameter
 * colliding with ngspice's built-in `min(a,b)` / `max(a,b)` math functions (e.g. `+ min = 1` for
 * minimum source/drain diffusion sharing). Renames non-call `\bmin\b(?!\s*\()` -> `min_sd_` inside
 * only those `.subckt ... .ends` blocks so `Formula()` evaluates cleanly without touching `min(a,b)`.
 */
function renameReservedSubcktParams(spiceText: string): string {
  if (!/\bmin\s*=/i.test(spiceText)) return spiceText;
  const lines = spiceText.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (!/^\s*\.subckt\b/i.test(ln)) {
      out.push(ln);
      i++;
      continue;
    }
    const blk: string[] = [ln];
    let depth = 1;
    i++;
    while (i < lines.length && depth > 0) {
      const cur = lines[i];
      if (/^\s*\.subckt\b/i.test(cur)) depth++;
      else if (/^\s*\.ends\b/i.test(cur)) depth--;
      blk.push(cur);
      i++;
    }
    const blkText = blk.join('\n');
    // Check if the `.subckt` header/param lines declare a parameter named `min`
    if (/(?:^|[\s+])min\s*=\s*[^\s=]/im.test(blkText)) {
      out.push(
        blk
          .map((bl) => {
            const tr = bl.trim();
            if (tr.startsWith('*')) return bl;
            return bl.replace(/\bmin\b(?!\s*\()/gi, 'min_sd_');
          })
          .join('\n')
      );
    } else {
      out.push(blkText);
    }
  }
  return out.join('\n');
}

function prepareDeckFiles(files: PdkSpiceSourceFile[]): PreparedPdkFile[] {
  return files.map((f) => {
    const normPath = normalizePdkVirtualPath(f.path);
    const { text: strippedRaw, strippedBlockCount } = stripProtectedBlocks(f.content);

    const hasPlaintextContent =
      /^\s*\.?(?:model|subckt|lib|section)\s+\S+/im.test(strippedRaw) ||
      /^\s*(?:inline\s+subckt|include)\s+/im.test(strippedRaw);

    if (strippedBlockCount > 0 && !hasPlaintextContent) {
      return {
        path: normPath,
        mountPath: `/pdk/${normPath}`,
        originalFormat: 'encrypted',
        spiceText: `* [Encrypted file ${normPath} skipped]`,
        cornerSections: [],
        hadScaleOption: false,
        unsupportedPrimitives: [],
        referencedFiles: [],
      };
    }

    const transpiled = transpileSpectreToSpice(strippedRaw, normPath);
    const contiguousSpice = collapseSpacedSpiceContinuations(transpiled.spiceText);
    const paramSafeSpice = renameReservedSubcktParams(contiguousSpice);
    let spiceText = sanitizeNgspiceMosModelCards(paramSafeSpice);
    const unsupportedSet = new Set<string>(transpiled.unsupportedPrimitives);

    if (/\bpsp103\b|\bmosvar\b|\bosdi\b|\bveriloga\b|level\s*=\s*(?:103|107|72|73)\b/i.test(spiceText)) {
      if (/\bpsp103\b|level\s*=\s*103\b/i.test(spiceText)) unsupportedSet.add('PSP103');
      if (/level\s*=\s*107\b/i.test(spiceText)) unsupportedSet.add('BSIM-CMG (LEVEL=107)');
      if (/level\s*=\s*(?:72|73)\b/i.test(spiceText)) unsupportedSet.add('BSIM-IMG/SOI');
      if (/\bosdi\b|\bveriloga\b/i.test(spiceText)) unsupportedSet.add('OSDI / Verilog-A');
    }
    if (/^\s*\.hdl\b/im.test(spiceText)) {
      unsupportedSet.add('Verilog-A (.hdl)');
    }

    // Guard against `.option scale=1e-6` conflicting with SI-unit instance `w=0.5u l=0.18u`
    let hadScaleOption = false;
    const hasMicroScale = /^\s*\.opt(?:ion|ions)?\b[^\r\n]*\bscale\s*=\s*(?:1e-6|1\.0*e-6|1u)\b/im.test(
      spiceText
    );
    if (hasMicroScale) {
      hadScaleOption = true;
      spiceText = spiceText.replace(
        /^(\s*\.opt(?:ion|ions)?\b[^\r\n]*\bscale\s*=\s*\S+[^\r\n]*)$/gim,
        '* [VLSI Studio neutralized .option scale to preserve SI-unit W/L] $1'
      );
      // Upgrade bare micron bin bounds (`lmin=0.06` -> `lmin=0.06u`) when deck relied on scale=1e-6
      spiceText = spiceText.replace(
        /\b(lmin|lmax|wmin|wmax)\s*=\s*(\d+(?:\.\d+)?)(?![a-zA-Z0-9_.+-])/gi,
        (_full, k: string, numStr: string) => {
          const v = parseFloat(numStr);
          if (Number.isFinite(v) && v >= 0.01 && v <= 5000) {
            return `${k}=${numStr}u`;
          }
          return `${k}=${numStr}`;
        }
      );
    }

    // Discover `.lib <section>` definitions inside this file
    const cornerSections: string[] = [];
    for (const m of spiceText.matchAll(/^\s*\.lib\s+([a-zA-Z0-9_]+)\s*$/gim)) {
      const sec = m[1].trim();
      if (!cornerSections.some((s) => s.toLowerCase() === sec.toLowerCase())) {
        cornerSections.push(sec);
      }
    }

    // Record external `.lib 'file' sec` and `.include 'file'` references
    const referencedFiles: Array<{ rawRef: string; kind: 'lib' | 'include'; section?: string }> = [];
    for (const line of spiceText.split(/\r?\n/)) {
      const libRef = line.match(/^\s*\.lib\s+(?:['"]([^'"]+)['"]|([^\s'"]+))\s+([a-zA-Z0-9_]+)/i);
      if (libRef) {
        referencedFiles.push({
          rawRef: (libRef[1] || libRef[2] || '').trim(),
          kind: 'lib',
          section: libRef[3].trim(),
        });
        continue;
      }
      const incRef = line.match(/^\s*\.inc(?:lude)?\s+(?:['"]([^'"]+)['"]|([^\s'"]+))/i);
      if (incRef) {
        referencedFiles.push({
          rawRef: (incRef[1] || incRef[2] || '').trim(),
          kind: 'include',
        });
      }
    }

    const hasStandardMos =
      /^\s*\.model\s+\S+\s+(?:nmos|pmos)\b/im.test(spiceText) ||
      /^\s*\.subckt\s+\S+/im.test(spiceText) ||
      cornerSections.length > 0 ||
      referencedFiles.length > 0;

    return {
      path: normPath,
      mountPath: `/pdk/${normPath}`,
      originalFormat:
        unsupportedSet.size > 0 && !hasStandardMos
          ? 'unsupported'
          : transpiled.wasSpectre
          ? 'spectre'
          : 'spice',
      spiceText,
      cornerSections,
      hadScaleOption,
      unsupportedPrimitives: [...unsupportedSet],
      referencedFiles,
    };
  });
}

function resolveReferencedFile(
  curFile: PreparedPdkFile,
  rawRef: string,
  allFiles: PreparedPdkFile[]
): PreparedPdkFile | null {
  const relResolved = resolveRelativePosix(getDirName(curFile.path), rawRef).toLowerCase();
  const refNorm = normalizePdkVirtualPath(rawRef).toLowerCase();
  const refBase = getBaseName(rawRef).toLowerCase();

  // 1. Exact relative path match
  const exactRel = allFiles.find((f) => f.path.toLowerCase() === relResolved);
  if (exactRel) return exactRel;
  // 2. Exact normalized path match
  const exactNorm = allFiles.find((f) => f.path.toLowerCase() === refNorm);
  if (exactNorm) return exactNorm;
  // 3. Unique or first basename match (handles flat uploads of nested PDK trees!)
  const baseHit = allFiles.find((f) => getBaseName(f.path).toLowerCase() === refBase);
  if (baseHit) return baseHit;
  // 4. Self-reference shortcut when single file `.lib 'same.lib' sec`
  if (allFiles.length === 1 && (refBase === getBaseName(curFile.path).toLowerCase() || refBase.endsWith('.ngspice') || refBase.endsWith('.lib'))) {
    return curFile;
  }
  return null;
}

function discoverCatalogFromPrepared(prepared: PreparedPdkFile[]): {
  nmosModels: DiscoveredPdkMosDevice[];
  pmosModels: DiscoveredPdkMosDevice[];
  resistorModels: DiscoveredPdkPassiveDevice[];
  capacitorModels: DiscoveredPdkPassiveDevice[];
  passiveModelCount: number;
  allCornerSections: string[];
  sectionToFile: Map<string, PreparedPdkFile>;
  missingIncludes: string[];
} {
  const nmosMap = new Map<string, DiscoveredPdkMosDevice>();
  const pmosMap = new Map<string, DiscoveredPdkMosDevice>();
  const resMap = new Map<string, DiscoveredPdkPassiveDevice>();
  const capMap = new Map<string, DiscoveredPdkPassiveDevice>();
  let passiveModelCount = 0;
  const allCornerSections: string[] = [];
  const sectionToFile = new Map<string, PreparedPdkFile>();
  const missingSet = new Set<string>();

  // Track which files are wrapper libraries (reference other files) so they win section ownership!
  const sortedForSections = [...prepared].sort(
    (a, b) => b.referencedFiles.length - a.referencedFiles.length
  );
  for (const f of sortedForSections) {
    for (const sec of f.cornerSections) {
      const low = sec.toLowerCase();
      if (!sectionToFile.has(low)) {
        sectionToFile.set(low, f);
        allCornerSections.push(sec);
      }
    }
  }

  for (const f of prepared) {
    if (f.originalFormat === 'encrypted') continue;

    for (const ref of f.referencedFiles) {
      if (!resolveReferencedFile(f, ref.rawRef, prepared)) {
        missingSet.add(getBaseName(ref.rawRef));
      }
    }

    // Single-pass O(N) partition into `.subckt ... .ends` blocks and top-level unfolded lines
    // (avoids catastrophic regex backtracking on 10-20 MB monolithic foundry libraries!)
    const rawLines = f.spiceText.split(/\r?\n/);
    const subcktBlocks: string[] = [];
    const topLevelUnfoldedLines: string[] = [];
    let subDepth = 0;
    let curSubLines: string[] = [];

    for (let li = 0; li < rawLines.length; li++) {
      const ln = rawLines[li];
      const tr = ln.trim();
      if (!tr || tr.startsWith('*')) continue;

      if (/^\.subckt\b/i.test(tr)) {
        if (subDepth === 0) curSubLines = [tr];
        else curSubLines.push(tr);
        subDepth++;
        continue;
      }
      if (subDepth > 0) {
        if (tr.startsWith('+') && curSubLines.length > 0) {
          curSubLines[curSubLines.length - 1] += ` ${tr.slice(1).trim()}`;
        } else {
          curSubLines.push(tr);
        }
        if (/^\.ends\b/i.test(tr)) {
          subDepth--;
          if (subDepth === 0) {
            subcktBlocks.push(curSubLines.join('\n'));
            curSubLines = [];
          }
        }
        continue;
      }

      if (tr.startsWith('+') && topLevelUnfoldedLines.length > 0) {
        topLevelUnfoldedLines[topLevelUnfoldedLines.length - 1] += ` ${tr.slice(1).trim()}`;
      } else {
        topLevelUnfoldedLines.push(tr);
      }
    }
    if (curSubLines.length > 0) {
      subcktBlocks.push(curSubLines.join('\n'));
    }

    const NON_MOS_SUBCKT_RE =
      /(?:^|[_-])(?:ncap|pcap|nmoscap|pmoscap|moscap|misvar|nmisvar|pmisvar|mosvar|jvar|varact|varactor|cvar|mimcap|momcap|diode|dio|esd|bjt|npn|pnp|res|rpoly|rdiff|ind|spiral|pad|fuse|cap)(?:[_-\d]|$)/i;
    const RES_SUBCKT_RE =
      /^(?:r(?:n|p)?(?:npo|ppo|hr|poly|high|ppd|sil|diff|nw|well|m\d|nd|pd|p1|p2)|res_|r_poly|r_high|r_diff|ppoly|nplus_u|pplus_u|sky130_fd_pr__res_)/i;
    const CAP_SUBCKT_RE =
      /^(?:mimcap|cmim|cap_mim|c_mim|mim_|momcap|cap_mom|c_mom|cap_vpp|mom_|sky130_fd_pr__cap_)/i;
    const SKIP_PASSIVE_RE = /(?:rf|var|dio|esd|ind|spiral|pad|fuse|ncap|pcap|moscap|probe|subc)/i;

    // 1. Discover .subckt MOSFET wrappers AND PDK passive subckts (resistors & MIM/MOM capacitors)
    for (let sbIdx = 0; sbIdx < subcktBlocks.length; sbIdx++) {
      const blk = subcktBlocks[sbIdx];
      const nlIdx = blk.indexOf('\n');
      const firstLine = nlIdx >= 0 ? blk.slice(0, nlIdx) : blk;
      const hdr = firstLine.match(/^\.subckt\s+([^\s]+)\s+([^\r\n]+)/i);
      if (!hdr) continue;
      const name = hdr[1].trim();

      // Collect port tokens appearing before parameter assignments (`w = ... l = ...`)
      // Normalize spaces around `=` first so `+ dtemp = 0` never leaks `dtemp` as a port!
      const normalizedHdr = hdr[2].trim().replace(/\s*=\s*/g, '=');
      const rawTokens = normalizedHdr.split(/\s+/);
      const portTokens: string[] = [];
      for (const tok of rawTokens) {
        if (!tok) continue;
        if (tok.includes('=') || tok.toLowerCase() === 'params:') break;
        portTokens.push(tok);
      }

      const body = nlIdx >= 0 ? blk.slice(nlIdx + 1) : '';
      const lowName = name.toLowerCase();

      // 1a. Check for standard 2- or 3-terminal PDK resistor / capacitor subcircuit
      if (portTokens.length >= 2 && portTokens.length <= 3 && !SKIP_PASSIVE_RE.test(lowName)) {
        const isResSub =
          RES_SUBCKT_RE.test(lowName) ||
          (/(?:^|[_-])(?:rpoly|rnppo|rnnpo|rnhr|rhigh|rppd|rsil|rdiff|res_poly|res_high)(?:[_-\d]|$)/i.test(lowName) &&
            /^\s*r\w+\s+/im.test(body));
        const isCapSub =
          !isResSub &&
          (CAP_SUBCKT_RE.test(lowName) ||
            (/(?:^|[_-])(?:mimcap|mimcaps|cmim|momcap|cap_mim|cap_mom)(?:[_-\d]|$)/i.test(lowName) &&
              /^\s*c\w+\s+/im.test(body)));

        if (isResSub && !resMap.has(lowName)) {
          const allSubText = `${normalizedHdr}\n${body}`;
          const hasWrLr = /\bwr\s*=/i.test(allSubText) && /\blr\s*=/i.test(allSubText);
          const hasWL = /\bw\s*=/i.test(allSubText) && /\bl\s*=/i.test(allSubText);
          const thirdTok = (portTokens[2] || '').toLowerCase();
          const thirdPortTie: 'gnd' | 'vdd' | undefined =
            portTokens.length === 3 ? (/^(?:nw|nwell|bnw|vdd)/i.test(thirdTok) ? 'vdd' : 'gnd') : undefined;
          const rshMatch = allSubText.match(/\b(?:rsh|rs)\s*=\s*['"{]?\s*([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/i);
          const parsedRsh = rshMatch ? parseFloat(rshMatch[1]) : NaN;
          const subtype: DiscoveredPdkPassiveDevice['subtype'] = /nwell|nw|iso_pw/i.test(lowName)
            ? 'nwell_res'
            : /diff|nd|pd|nplus|pplus/i.test(lowName)
            ? 'diff_res'
            : 'poly_res';
          resMap.set(lowName, {
            name,
            kind: 'res',
            subtype,
            format: 'subckt',
            portCount: portTokens.length,
            thirdPortTie,
            paramStyle: hasWrLr ? 'wrlr' : hasWL ? 'wl' : 'value',
            sheetResOhmPerSq:
              Number.isFinite(parsedRsh) && parsedRsh >= 1 && parsedRsh <= 50000
                ? Number(parsedRsh.toFixed(2))
                : undefined,
            sourceFile: f.path,
          });
          passiveModelCount++;
          continue;
        }

        if (isCapSub && !capMap.has(lowName)) {
          const allSubText = `${normalizedHdr}\n${body}`;
          const hasWrLr = /\bwr\s*=/i.test(allSubText) && /\blr\s*=/i.test(allSubText);
          const hasWL = /\bw\s*=/i.test(allSubText) && /\bl\s*=/i.test(allSubText);
          const thirdTok = (portTokens[2] || '').toLowerCase();
          const thirdPortTie: 'gnd' | 'vdd' | undefined =
            portTokens.length === 3 ? (/^(?:nw|nwell|vdd)/i.test(thirdTok) ? 'vdd' : 'gnd') : undefined;
          const cmMatch = allSubText.match(/\b(?:cm|carea|cox)\s*=\s*['"{]?\s*([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/i);
          let areaCapFfPerUm2: number | undefined;
          if (cmMatch) {
            const rawC = parseFloat(cmMatch[1]);
            const asFfUm2 = rawC < 1e-10 ? rawC * 1e15 : rawC < 0.05 ? rawC * 1e3 : rawC;
            if (Number.isFinite(asFfUm2) && asFfUm2 >= 0.05 && asFfUm2 <= 25) {
              areaCapFfPerUm2 = Number(asFfUm2.toFixed(3));
            }
          }
          const cmfMatch = allSubText.match(/\b(?:cmf|cperim|cfringe)\s*=\s*['"{]?\s*([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/i);
          let perimCapFfPerUm: number | undefined;
          if (cmfMatch) {
            const rawCf = parseFloat(cmfMatch[1]);
            const asFfUm = rawCf < 1e-12 ? rawCf * 1e15 : rawCf < 1e-6 ? rawCf * 1e9 : rawCf;
            if (Number.isFinite(asFfUm) && asFfUm >= 0.005 && asFfUm <= 5) {
              perimCapFfPerUm = Number(asFfUm.toFixed(3));
            }
          }
          capMap.set(lowName, {
            name,
            kind: 'cap',
            subtype: /mom|vpp|finger/i.test(lowName) ? 'mom' : 'mim',
            format: 'subckt',
            portCount: portTokens.length,
            thirdPortTie,
            paramStyle: hasWrLr ? 'wrlr' : hasWL ? 'wl' : 'value',
            areaCapFfPerUm2,
            perimCapFfPerUm,
            sourceFile: f.path,
          });
          passiveModelCount++;
          continue;
        }
      }

      if (NON_MOS_SUBCKT_RE.test(name)) continue;
      if (portTokens.length < 3 || portTokens.length > 6) continue;
      const innerMatch = body.match(/^\s*(m[a-zA-Z0-9_.$]+)\s+\S+\s+\S+\s+\S+\s+\S+\s+(\S+)/im);
      const nestedModelMatch = body.match(/^\s*\.model\s+\S+\s+(nmos|pmos)\b([^\n]*)/im);
      if (!innerMatch && !nestedModelMatch && !/(?:fet|mos|nch|pch)/i.test(name)) continue;

      // Determine polarity primarily from nested `.model ... (nmos|pmos)`, then subckt name prefix
      let kind: 'nmos' | 'pmos' | 'unknown' = 'unknown';
      if (nestedModelMatch) {
        kind = nestedModelMatch[1].toLowerCase() as 'nmos' | 'pmos';
      } else if (/^(?:n_|nfet|nmos|nch|cmosn|n1[128]|n25|n33)/i.test(name) || /(?:^|[_-])(?:nfet|nmos|nch)(?:[_-\d]|$)/i.test(name)) {
        kind = 'nmos';
      } else if (/^(?:p_|pfet|pmos|pch|cmosp|p1[128]|p25|p33)/i.test(name) || /(?:^|[_-])(?:pfet|pmos|pch)(?:[_-\d]|$)/i.test(name)) {
        kind = 'pmos';
      } else {
        const hasN = /\bnmos\b/i.test(body);
        const hasP = /\bpmos\b/i.test(body);
        if (hasN && !hasP) kind = 'nmos';
        else if (hasP && !hasN) kind = 'pmos';
      }

      if (kind !== 'unknown') {
        const map = kind === 'nmos' ? nmosMap : pmosMap;
        const key = name.toLowerCase();
        if (!map.has(key)) {
          const modelBody = nestedModelMatch?.[2] || body;
          const lvlVal = parseLeadingSpiceNum(modelBody.match(/\blevel\s*=\s*([^\s)]+)/i)?.[1]);
          const vthVal = parseLeadingSpiceNum(modelBody.match(/\b(?:vth0|vto)\s*=\s*([^\s)]+)/i)?.[1]);
          const toxVal = parseLeadingSpiceNum(modelBody.match(/\b(?:toxe|tox)\s*=\s*([^\s)]+)/i)?.[1]);
          const lminVal = parseLeadingSpiceNum(modelBody.match(/\blmin\s*=\s*([^\s)]+)/i)?.[1]);
          const lmaxVal = parseLeadingSpiceNum(modelBody.match(/\blmax\s*=\s*([^\s)]+)/i)?.[1]);
          const lminUm = Number.isFinite(lminVal) && lminVal >= 1e-8 && lminVal <= 5e-5 ? Number((lminVal * 1e6).toFixed(4)) : undefined;
          const lmaxUm = Number.isFinite(lmaxVal) && lmaxVal >= 1e-8 && lmaxVal <= 1e-2 ? Number((lmaxVal * 1e6).toFixed(4)) : undefined;
          map.set(key, {
            name,
            type: kind,
            kind: 'subckt',
            level: Number.isFinite(lvlVal) ? Math.round(lvlVal) : 54,
            vth0: Number.isFinite(vthVal) ? Number(vthVal.toFixed(4)) : undefined,
            tox: Number.isFinite(toxVal) && toxVal > 0 ? toxVal.toExponential(2) : undefined,
            minLUm: lminUm,
            maxLUm: lmaxUm,
            binCount: 1,
            innerMosName: innerMatch?.[1]?.toLowerCase(),
            portCount: portTokens.length,
            sourceFile: f.path,
          });
        }
      }
    }

    // 2. Discover top-level flat/binned `.model` cards (outside .subckt ... .ends)
    const topLevelUnfolded = topLevelUnfoldedLines.join('\n');
    const modelRe = /^\s*\.model\s+([^\s(]+)\s+(nmos|pmos|r|res|c|cap|d|npn|pnp)\b([^\n]*)/gim;
    let m: RegExpExecArray | null;
    while ((m = modelRe.exec(topLevelUnfolded)) !== null) {
      const rawName = m[1].trim();
      const mKind = m[2].toLowerCase();
      if (mKind !== 'nmos' && mKind !== 'pmos') {
        passiveModelCount++;
        const pLow = rawName.toLowerCase();
        const pBody = m[3] || '';
        if ((mKind === 'r' || mKind === 'res') && !resMap.has(pLow) && !SKIP_PASSIVE_RE.test(pLow)) {
          const rshVal = parseLeadingSpiceNum(pBody.match(/\brsh\s*=\s*([^\s)]+)/i)?.[1]);
          resMap.set(pLow, {
            name: rawName,
            kind: 'res',
            subtype: /nwell|nw/i.test(pLow) ? 'nwell_res' : /diff|nd|pd/i.test(pLow) ? 'diff_res' : 'poly_res',
            format: 'model',
            portCount: 2,
            paramStyle: Number.isFinite(rshVal) && rshVal > 0 ? 'wl' : 'value',
            sheetResOhmPerSq: Number.isFinite(rshVal) && rshVal >= 1 && rshVal <= 50000 ? Number(rshVal.toFixed(2)) : undefined,
            sourceFile: f.path,
          });
        } else if ((mKind === 'c' || mKind === 'cap') && !capMap.has(pLow) && !SKIP_PASSIVE_RE.test(pLow)) {
          const cjVal = parseLeadingSpiceNum(pBody.match(/\b(?:cj|cox|cap)\s*=\s*([^\s)]+)/i)?.[1]);
          const areaFf = Number.isFinite(cjVal) ? (cjVal < 1e-10 ? cjVal * 1e15 : cjVal < 0.05 ? cjVal * 1e3 : cjVal) : NaN;
          capMap.set(pLow, {
            name: rawName,
            kind: 'cap',
            subtype: /mom|vpp|finger/i.test(pLow) ? 'mom' : 'mim',
            format: 'model',
            portCount: 2,
            paramStyle: Number.isFinite(areaFf) ? 'wl' : 'value',
            areaCapFfPerUm2: Number.isFinite(areaFf) && areaFf >= 0.05 && areaFf <= 25 ? Number(areaFf.toFixed(3)) : undefined,
            sourceFile: f.path,
          });
        }
        continue;
      }
      const baseName = rawName.replace(/\.\d+$/, '');
      if (/__model$/i.test(baseName)) continue;
      const body = m[3] || '';
      const type = mKind as 'nmos' | 'pmos';
      const map = type === 'nmos' ? nmosMap : pmosMap;
      const key = baseName.toLowerCase();

      const lvlVal = parseLeadingSpiceNum(body.match(/\blevel\s*=\s*([^\s)]+)/i)?.[1]);
      const vthVal = parseLeadingSpiceNum(body.match(/\b(?:vth0|vto)\s*=\s*([^\s)]+)/i)?.[1]);
      const toxVal = parseLeadingSpiceNum(body.match(/\b(?:toxe|tox)\s*=\s*([^\s)]+)/i)?.[1]);
      const lminVal = parseLeadingSpiceNum(body.match(/\blmin\s*=\s*([^\s)]+)/i)?.[1]);
      const lmaxVal = parseLeadingSpiceNum(body.match(/\blmax\s*=\s*([^\s)]+)/i)?.[1]);
      const lminUm = Number.isFinite(lminVal) && lminVal >= 1e-8 && lminVal <= 5e-5 ? Number((lminVal * 1e6).toFixed(4)) : undefined;
      const lmaxUm = Number.isFinite(lmaxVal) && lmaxVal >= 1e-8 && lmaxVal <= 1e-2 ? Number((lmaxVal * 1e6).toFixed(4)) : undefined;

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          name: baseName,
          type,
          kind: 'model',
          level: Number.isFinite(lvlVal) ? Math.round(lvlVal) : 1,
          vth0: Number.isFinite(vthVal) ? Number(vthVal.toFixed(4)) : undefined,
          tox: Number.isFinite(toxVal) && toxVal > 0 ? toxVal.toExponential(2) : undefined,
          minLUm: lminUm,
          maxLUm: lmaxUm,
          binCount: 1,
          sourceFile: f.path,
        });
      } else if (existing.kind === 'model') {
        existing.binCount += 1;
        if (lminUm !== undefined && (existing.minLUm === undefined || lminUm < existing.minLUm)) {
          existing.minLUm = lminUm;
        }
        if (lmaxUm !== undefined && (existing.maxLUm === undefined || lmaxUm > existing.maxLUm)) {
          existing.maxLUm = lmaxUm;
        }
        if (existing.vth0 === undefined && Number.isFinite(vthVal)) {
          existing.vth0 = Number(vthVal.toFixed(4));
        }
      }
    }
  }

  const scoreDevice = (d: DiscoveredPdkMosDevice): number => {
    const l = d.name.toLowerCase();
    let sc = 0;
    if (/sab|nat|hvt|lvt|ulvt|esd|6p0|5v|io|rf|mac|dnw|hv|bpw|5t|cap|var|_ig\b/.test(l)) sc += 22;
    if (/01v8|3p3|1v8|1v2|1p1|p9|rvt|std|cmosn|cmosp|vtl|^nch$|^pch$|^nmos$|^pmos$|_18$|_12$|_25$|_mm$|_g2$/.test(l)) {
      sc -= 12;
    }
    if (d.kind === 'model') sc -= 2; // Prefer direct .model over wrapper unless user selects wrapper
    if (d.portCount && d.portCount !== 4) sc += 10; // Prefer standard 4-terminal devices over 5/6-port RF/DNW
    return sc + l.length * 0.05;
  };

  return {
    nmosModels: [...nmosMap.values()].sort((a, b) => scoreDevice(a) - scoreDevice(b)),
    pmosModels: [...pmosMap.values()].sort((a, b) => scoreDevice(a) - scoreDevice(b)),
    resistorModels: [...resMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    capacitorModels: [...capMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    passiveModelCount,
    allCornerSections,
    sectionToFile,
    missingIncludes: [...missingSet],
  };
}

const PASSIVE_CORNER_SECTION_RE = /(?:mimcap|momcap|cap|res|ind|bjt|bip|dio|var|pad|fuse|rfmos)/i;

function chooseCornerSection(
  availableSections: string[],
  corner: Bsim4Corner,
  explicitOverride?: string
): string | null {
  if (availableSections.length === 0) return null;
  if (explicitOverride) {
    const exact = availableSections.find(
      (s) => s.toLowerCase() === explicitOverride.trim().toLowerCase()
    );
    if (exact) return exact;
  }
  const coreSections = availableSections.filter((s) => !PASSIVE_CORNER_SECTION_RE.test(s));
  const pool = coreSections.length > 0 ? coreSections : availableSections;

  const wanted = CORNER_SECTION_ALIASES[corner] || CORNER_SECTION_ALIASES.TT;
  for (const alias of wanted) {
    const hit = pool.find((s) => s.toLowerCase() === alias);
    if (hit) return hit;
  }
  // Substring fallback (e.g. `tt_18_mm`, `ff_core`)
  const cLow = corner.toLowerCase();
  const fuzzy = pool.find((s) => new RegExp(`(?:^|_)${cLow}(?:_|$)`, 'i').test(s));
  if (fuzzy) return fuzzy;

  for (const alias of CORNER_SECTION_ALIASES.TT) {
    const hit = pool.find((s) => s.toLowerCase() === alias);
    if (hit) return hit;
  }
  return pool[0];
}

/** Collects all mountPaths reachable via .lib / .include starting from `rootFile`. */
function collectReachableMountPaths(
  rootFile: PreparedPdkFile,
  allFiles: PreparedPdkFile[],
  out: Set<string> = new Set()
): Set<string> {
  if (out.has(rootFile.mountPath)) return out;
  out.add(rootFile.mountPath);
  const queue: PreparedPdkFile[] = [rootFile];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const ref of cur.referencedFiles) {
      const tgt = resolveReferencedFile(cur, ref.rawRef, allFiles);
      if (tgt && !out.has(tgt.mountPath)) {
        out.add(tgt.mountPath);
        queue.push(tgt);
      }
    }
  }
  return out;
}

/**
 * Finds the exact `.lib` wrapper file in a multi-file PDK bundle that owns (or directly references)
 * the model file defining the selected NMOS/PMOS device. Prevents passive-only libraries (e.g. mimcap.lib)
 * from hijacking MOSFET corner selection while preferring top-level corner wrappers (e.g. toplevel.lib
 * wrapping leaf models/mos_all.l) and always honoring explicit user corner selection.
 */
function findOwnerLibForSourceFile(
  srcFile: PreparedPdkFile | undefined,
  runnableFiles: PreparedPdkFile[],
  explicitCornerSection?: string
): PreparedPdkFile | null {
  if (!srcFile) return null;

  const explicitLow = explicitCornerSection?.trim().toLowerCase();
  const srcStem = getBaseName(srcFile.path).replace(/\.(?:mdl|mod|lib|scs|l|inc|sp|spice|prm)(?:\.scs)?$/i, '').toLowerCase();
  const candidates: Array<{ file: PreparedPdkFile; score: number }> = [];

  for (const f of runnableFiles) {
    if (f.cornerSections.length === 0) continue;
    const isSelf = f === srcFile;
    const reachable = isSelf ? new Set<string>([f.mountPath]) : collectReachableMountPaths(f, runnableFiles);
    if (!reachable.has(srcFile.mountPath)) continue;

    let score = 0;
    if (explicitLow && f.cornerSections.some((s) => s.toLowerCase() === explicitLow)) {
      score -= 500; // Always honor the file defining the user's explicitly selected corner section
    }
    const fStem = getBaseName(f.path).replace(/\.(?:mdl|mod|lib|scs|l|inc|sp|spice|prm)(?:\.scs)?$/i, '').toLowerCase();
    const hasCoreCorner = f.cornerSections.some((s) => !PASSIVE_CORNER_SECTION_RE.test(s));
    if (!isSelf && hasCoreCorner) {
      // An outer `.lib` wrapper (e.g. toplevel.lib -> mos_all.l or reg18.lib -> reg18.mdl) sets corner params!
      score -= 60;
      if (f.cornerSections.length > srcFile.cornerSections.length) score -= 35;
    }
    if (!isSelf && fStem === srcStem) score -= 100; // Exact companion `.lib` for `.mdl` (e.g. reg18.lib -> reg18.mdl)
    else if (!isSelf && (fStem.includes(srcStem) || srcStem.includes(fStem))) score -= 40;
    if (hasCoreCorner) score -= 25;
    if (PASSIVE_CORNER_SECTION_RE.test(fStem)) score += 30;
    score += reachable.size * 0.5; // Prefer tight wrapper over mega-aggregator
    candidates.push({ file: f, score });
  }

  candidates.sort((a, b) => a.score - b.score);
  return candidates[0]?.file ?? null;
}

/**
 * Inspects a TechFile's uploaded SPICE / Spectre PDK bundle and returns a structured
 * compatibility report (files, corners, discovered NMOS/PMOS variants, missing includes,
 * encrypted/OSDI warnings, and recommended defaults) for the TechFileModal UI.
 */
export function inspectUserPdkDeck(tech: TechFile): UserPdkInspectionReport {
  const rawFiles = getEffectiveDeckFiles(tech);
  if (rawFiles.length === 0) {
    return {
      hasCustomDeck: false,
      status: 'none',
      files: [],
      cornerSections: [],
      nmosModels: [],
      pmosModels: [],
      resistorModels: [],
      capacitorModels: [],
      passiveModelCount: 0,
      missingIncludes: [],
      encryptedFiles: [],
      unsupportedPrimitives: [],
      hadScaleOption: false,
      compatMode: 'standard',
    };
  }

  const prepared = prepareDeckFiles(rawFiles);
  const catalog = discoverCatalogFromPrepared(prepared);
  const encryptedFiles = prepared
    .filter((f) => f.originalFormat === 'encrypted')
    .map((f) => f.path);
  const unsupportedSet = new Set<string>();
  let hadScaleOption = false;
  for (const f of prepared) {
    if (f.hadScaleOption) hadScaleOption = true;
    f.unsupportedPrimitives.forEach((p) => unsupportedSet.add(p));
  }

  const hasAnyMos = catalog.nmosModels.length > 0 || catalog.pmosModels.length > 0;
  const hasBothMos = catalog.nmosModels.length > 0 && catalog.pmosModels.length > 0;
  const status: UserPdkInspectionReport['status'] = !hasAnyMos
    ? 'fallback'
    : hasBothMos && catalog.missingIncludes.length === 0 && encryptedFiles.length === 0
    ? 'ready'
    : 'partial';

  const runnableForRec = prepared.filter((f) => f.originalFormat !== 'encrypted');
  const recNmosFile = catalog.nmosModels[0]
    ? runnableForRec.find((f) => f.path === catalog.nmosModels[0].sourceFile)
    : undefined;
  const recOwnerLib = findOwnerLibForSourceFile(
    recNmosFile,
    runnableForRec,
    tech.selectedSpiceCornerSection
  );
  const recCornerPool = recOwnerLib?.cornerSections.length
    ? recOwnerLib.cornerSections
    : catalog.allCornerSections;
  const recommendedCorner =
    chooseCornerSection(recCornerPool, 'TT', tech.selectedSpiceCornerSection) ??
    undefined;

  return {
    hasCustomDeck: true,
    status,
    files: prepared.map((f, idx) => ({
      path: f.path,
      format: f.originalFormat,
      sizeKb: Number((rawFiles[idx].content.length / 1024).toFixed(1)),
      lineCount: rawFiles[idx].content.split(/\r?\n/).length,
      cornerSections: f.cornerSections,
    })),
    cornerSections: catalog.allCornerSections,
    nmosModels: catalog.nmosModels,
    pmosModels: catalog.pmosModels,
    resistorModels: catalog.resistorModels,
    capacitorModels: catalog.capacitorModels,
    passiveModelCount: catalog.passiveModelCount,
    missingIncludes: catalog.missingIncludes,
    encryptedFiles,
    unsupportedPrimitives: [...unsupportedSet],
    hadScaleOption,
    compatMode: 'hsa',
    recommendedCorner,
    recommendedNmos: catalog.nmosModels[0]?.name,
    recommendedPmos: catalog.pmosModels[0]?.name,
  };
}

/**
 * Builds a complete, multi-file ngspice-46 mounting & binding plan for ANY user-uploaded
 * SPICE (.lib/.l/.inc/.prm/.mod/.sp/.spice/.mdl) or Spectre (.scs) PDK bundle:
 *   - Transpiles Spectre (.scs) syntax cleanly to SPICE on the fly
 *   - Mounts all files into MEMFS `/pdk/...` and rewrites cross-file `.lib` & `.include` paths
 *   - Activates `/.spiceinit` (`set ngbehavior=hsa`) for BSIM3v3 (LEVEL=49), BSIM4 (LEVEL=54),
 *     single-quoted parameter math, binned models, and commercial SPICE dialect compatibility
 *   - Honors explicit user corner, NMOS, and PMOS selections from TechFileModal
 *   - Falls back gracefully to calibrated BSIM4.8.2 for encrypted or OSDI/PSP103-only decks
 */
/** Matches a device variant suffix (e.g. `_hvt`, `_lvt`, `_18`, `_33`) to a matching corner section (e.g. `TT_hvt`, `TT_18`). */
function findVariantCornerSection(
  deviceName: string,
  ownerSections: string[],
  corner: Bsim4Corner
): string | null {
  if (ownerSections.length <= 1) return null;
  const suffixMatch = deviceName
    .toLowerCase()
    .match(/(?:_|-)(hvt|lvt|ulvt|mlvt|rvt|18|25|33|1v8|2v5|3v3|5v|na|na25|mim|res)$/);
  if (!suffixMatch) return null;
  const tag = suffixMatch[1];
  const wanted = CORNER_SECTION_ALIASES[corner] || CORNER_SECTION_ALIASES.TT;
  for (const alias of wanted) {
    const exact = ownerSections.find((s) => s.toLowerCase() === `${alias}_${tag}`);
    if (exact) return exact;
  }
  const cLow = corner.toLowerCase();
  const fuzzy = ownerSections.find(
    (s) => new RegExp(`^${cLow}_${tag}$`, 'i').test(s) || new RegExp(`^${cLow}_.*_${tag}$`, 'i').test(s)
  );
  return fuzzy ?? null;
}

export function resolveSpiceModelDeckPlan(
  tech: TechFile,
  corner: Bsim4Corner,
  extraAliases: { nmos?: string[]; pmos?: string[] } = {},
  requestedModels?: { mos?: string[]; passives?: string[] }
): UserPdkDeckPlan {
  const defaultN = sanitizeSpiceIdent(tech.models.nmos.modelName || 'NMOS_BSIM4');
  const defaultP = sanitizeSpiceIdent(tech.models.pmos.modelName || 'PMOS_BSIM4');

  const buildFallback = (warningEn?: string, warningTr?: string): UserPdkDeckPlan => ({
    usesUserDeck: false,
    deckLabel: `Calibrated BSIM4.8.2 (${tech.id})`,
    virtualFiles: {},
    headerLines: [buildBsim4ModelCards(tech, corner, extraAliases)],
    nmosBinding: { prefix: 'M', targetName: defaultN },
    pmosBinding: { prefix: 'M', targetName: defaultP },
    warningEn,
    warningTr,
  });

  const rawFiles = getEffectiveDeckFiles(tech);
  if (rawFiles.length === 0) return buildFallback();

  const prepared = prepareDeckFiles(rawFiles);
  const runnableFiles = prepared.filter((f) => f.originalFormat !== 'encrypted');
  const encryptedFiles = prepared.filter((f) => f.originalFormat === 'encrypted');
  const primaryName = rawFiles[0].path;

  if (runnableFiles.length === 0) {
    return buildFallback(
      `Uploaded file "${primaryName}" is encrypted and cannot be read by open-source ngspice — using calibrated BSIM4.8.2.`,
      `Yüklenen "${primaryName}" dosyası şifreli olduğundan açık kaynak ngspice tarafından okunamaz — kalibre BSIM4.8.2 kullanılıyor.`
    );
  }

  const catalog = discoverCatalogFromPrepared(runnableFiles);
  const allUnsupported = new Set<string>();
  for (const f of runnableFiles) {
    f.unsupportedPrimitives.forEach((p) => allUnsupported.add(p));
  }

  if (catalog.nmosModels.length === 0 && catalog.pmosModels.length === 0) {
    if (allUnsupported.size > 0) {
      const list = [...allUnsupported].join(', ');
      return buildFallback(
        `Uploaded file "${primaryName}" requires external compiled ${list} models not bundled in browser WASM — using calibrated BSIM4.8.2.`,
        `Yüklenen "${primaryName}" dosyası tarayıcı WASM'da bulunmayan derlenmiş ${list} modelleri gerektiriyor — kalibre BSIM4.8.2 kullanılıyor.`
      );
    }
    return buildFallback(
      `No standard NMOS/PMOS .model or .subckt found inside "${primaryName}" — using calibrated BSIM4.8.2.`,
      `"${primaryName}" içinde standart NMOS/PMOS .model veya .subckt bulunamadı — kalibre BSIM4.8.2 kullanılıyor.`
    );
  }

  // Pick active NMOS & PMOS bindings (explicit user selection > tech.models.<t>.modelName > best discovered)
  const pickFromCatalog = (
    list: DiscoveredPdkMosDevice[],
    explicitOverride: string | undefined,
    preferredName: string
  ): { binding: ResolvedDeviceBinding; device: DiscoveredPdkMosDevice } | null => {
    if (list.length === 0) return null;
    const tryNames = [explicitOverride, preferredName].filter(
      (n): n is string => Boolean(n && n.trim())
    );
    let chosen: DiscoveredPdkMosDevice | undefined;
    for (const target of tryNames) {
      const low = target.trim().toLowerCase();
      chosen = list.find((d) => d.name.toLowerCase() === low);
      if (chosen) break;
    }
    if (!chosen) chosen = list[0];
    return {
      device: chosen,
      binding: {
        prefix: chosen.kind === 'subckt' ? 'X' : 'M',
        targetName: chosen.name,
        innerMosName: chosen.innerMosName,
        isLegacyLevel123: chosen.kind === 'model' && chosen.level >= 1 && chosen.level <= 3,
        modelLevel: chosen.level,
        minLUm: chosen.minLUm,
        portCount: chosen.portCount,
      },
    };
  };

  const nPick = pickFromCatalog(catalog.nmosModels, tech.selectedNmosModel, defaultN);
  const pPick = pickFromCatalog(catalog.pmosModels, tech.selectedPmosModel, defaultP);
  const nBind = nPick?.binding ?? null;
  const pBind = pPick?.binding ?? null;

  // Build full per-device lookup tables for ALL discovered NMOS, PMOS & Passive models in the PDK
  const allMosCatalog = [...catalog.nmosModels, ...catalog.pmosModels];
  const mosDeviceByLow = new Map<string, DiscoveredPdkMosDevice>();
  const mosBindingsByName: Record<string, ResolvedDeviceBinding> = {};
  for (const dev of allMosCatalog) {
    const key = dev.name.toLowerCase();
    mosDeviceByLow.set(key, dev);
    mosBindingsByName[key] = {
      prefix: dev.kind === 'subckt' ? 'X' : 'M',
      targetName: dev.name,
      innerMosName: dev.innerMosName,
      isLegacyLevel123: dev.kind === 'model' && dev.level >= 1 && dev.level <= 3,
      modelLevel: dev.level,
      minLUm: dev.minLUm,
      portCount: dev.portCount,
    };
  }

  const allPassiveCatalog = [...catalog.resistorModels, ...catalog.capacitorModels];
  const passiveDeviceByLow = new Map<string, DiscoveredPdkPassiveDevice>();
  const passiveBindingsByName: Record<string, ResolvedPassiveBinding> = {};
  for (const pas of allPassiveCatalog) {
    const key = pas.name.toLowerCase();
    passiveDeviceByLow.set(key, pas);
    passiveBindingsByName[key] = {
      prefix: pas.format === 'subckt' ? 'X' : pas.kind === 'res' ? 'R' : 'C',
      targetName: pas.name,
      kind: pas.kind,
      portCount: pas.portCount,
      thirdPortTie: pas.thirdPortTie,
      paramStyle: pas.paramStyle,
      sheetResOhmPerSq: pas.sheetResOhmPerSq,
      areaCapFfPerUm2: pas.areaCapFfPerUm2,
      sourceFile: pas.sourceFile,
    };
  }

  // Rewrite cross-file `.lib` and `.include` paths to exact mounted `/pdk/...` virtual paths
  const missingIncludeSet = new Set<string>();
  const virtualFiles: Record<string, string> = {};
  const allCombinedText: string[] = [];

  for (const f of runnableFiles) {
    const rewritten = f.spiceText
      .split(/\r?\n/)
      .map((line) => {
        const libRef = line.match(
          /^(\s*\.lib\s+)(['"]?)([^'"\s]+)\2(\s+[a-zA-Z0-9_]+.*)$/i
        );
        if (libRef) {
          const target = resolveReferencedFile(f, libRef[3], runnableFiles);
          if (target) {
            return `${libRef[1]}"${target.mountPath}"${libRef[4]}`;
          }
          missingIncludeSet.add(getBaseName(libRef[3]));
          return `* [VLSI Studio skipped missing external lib] ${line}`;
        }
        const incRef = line.match(/^(\s*\.inc(?:lude)?\s+)(['"]?)([^'"\s]+)\2(.*)$/i);
        if (incRef) {
          const target = resolveReferencedFile(f, incRef[3], runnableFiles);
          if (target) {
            return `${incRef[1]}"${target.mountPath}"${incRef[4]}`;
          }
          missingIncludeSet.add(getBaseName(incRef[3]));
          return `* [VLSI Studio skipped missing external include] ${line}`;
        }
        return line;
      })
      .join('\n');

    virtualFiles[f.mountPath] = rewritten;
    allCombinedText.push(rewritten);
  }

  // Enable ngspice-46 standard SPICE dialect compatibility (`hsa`) for user PDK decks:
  // natively supports LEVEL=49 BSIM3v3, LEVEL=54 BSIM4, single-quoted math `'a+b'`, binned models, and .lib sections!
  virtualFiles['/.spiceinit'] = 'set ngbehavior=hsa\n';

  // Resolve exact `.lib` wrapper file(s) owning BOTH default NMOS/PMOS AND any additional
  // per-transistor / per-passive PDK models actually used in the circuit (e.g. Core 1.8V + IO 3.3V + LVT + MIM cap)!
  const activeDevices: Array<{ name: string; sourceFile: string; isPassive?: boolean }> = [];
  if (nPick) activeDevices.push({ name: nPick.device.name, sourceFile: nPick.device.sourceFile });
  if (pPick) activeDevices.push({ name: pPick.device.name, sourceFile: pPick.device.sourceFile });
  for (const reqName of requestedModels?.mos || []) {
    const dev = mosDeviceByLow.get((reqName || '').trim().toLowerCase());
    if (dev && !activeDevices.some((a) => a.name.toLowerCase() === dev.name.toLowerCase())) {
      activeDevices.push({ name: dev.name, sourceFile: dev.sourceFile });
    }
  }
  for (const reqPas of requestedModels?.passives || []) {
    const pas = passiveDeviceByLow.get((reqPas || '').trim().toLowerCase());
    if (pas && !activeDevices.some((a) => a.name.toLowerCase() === pas.name.toLowerCase())) {
      activeDevices.push({ name: pas.name, sourceFile: pas.sourceFile, isPassive: true });
    }
  }

  const targetSourceFiles: PreparedPdkFile[] = [];
  const ownerLibEntries: Array<{ owner: PreparedPdkFile; deviceName: string; isPassive?: boolean }> = [];
  for (const dev of activeDevices) {
    const sf = runnableFiles.find((f) => f.path === dev.sourceFile);
    if (!sf) continue;
    if (!targetSourceFiles.includes(sf)) targetSourceFiles.push(sf);
    const owner = findOwnerLibForSourceFile(
      sf,
      runnableFiles,
      dev.isPassive ? undefined : tech.selectedSpiceCornerSection
    );
    if (owner) {
      ownerLibEntries.push({ owner, deviceName: dev.name, isPassive: dev.isPassive });
    }
  }

  const ownerLibs: PreparedPdkFile[] = [];
  for (const e of ownerLibEntries) {
    if (!ownerLibs.includes(e.owner)) ownerLibs.push(e.owner);
  }

  const loadedMountPaths = new Set<string>();
  const includeHeaderLines: string[] = [];
  const emittedLibKeys = new Set<string>();
  let chosenCorner: string | null = null;

  const emitLibSectionOnce = (ownerFile: PreparedPdkFile, sec: string) => {
    const key = `${ownerFile.mountPath.toLowerCase()}::${sec.toLowerCase()}`;
    if (emittedLibKeys.has(key)) return;
    emittedLibKeys.add(key);
    if (!chosenCorner) chosenCorner = sec;
    includeHeaderLines.push(`.lib "${ownerFile.mountPath}" ${sec}`);
    collectReachableMountPaths(ownerFile, runnableFiles, loadedMountPaths);
  };

  if (ownerLibEntries.length > 0) {
    for (const entry of ownerLibEntries) {
      const baseSec = chooseCornerSection(
        entry.owner.cornerSections,
        corner,
        entry.isPassive ? undefined : tech.selectedSpiceCornerSection
      );
      if (baseSec) {
        emitLibSectionOnce(entry.owner, baseSec);
      }
      if (!entry.isPassive) {
        const variantSec = findVariantCornerSection(
          entry.deviceName,
          entry.owner.cornerSections,
          corner
        );
        if (variantSec) {
          emitLibSectionOnce(entry.owner, variantSec);
        }
      }
    }
    for (const sf of targetSourceFiles) {
      if (!loadedMountPaths.has(sf.mountPath) && sf.cornerSections.length === 0) {
        includeHeaderLines.push(`.include "${sf.mountPath}"`);
        collectReachableMountPaths(sf, runnableFiles, loadedMountPaths);
      }
    }
  } else {
    chosenCorner = chooseCornerSection(
      catalog.allCornerSections,
      corner,
      tech.selectedSpiceCornerSection
    );
    if (chosenCorner) {
      const ownerFile = catalog.sectionToFile.get(chosenCorner.toLowerCase()) || runnableFiles[0];
      includeHeaderLines.push(`.lib "${ownerFile.mountPath}" ${chosenCorner}`);
      collectReachableMountPaths(ownerFile, runnableFiles, loadedMountPaths);
      for (const sf of targetSourceFiles) {
        if (!loadedMountPaths.has(sf.mountPath) && sf.cornerSections.length === 0) {
          includeHeaderLines.push(`.include "${sf.mountPath}"`);
          collectReachableMountPaths(sf, runnableFiles, loadedMountPaths);
        }
      }
    } else if (targetSourceFiles.length > 0) {
      for (const sf of targetSourceFiles) {
        if (!loadedMountPaths.has(sf.mountPath)) {
          includeHeaderLines.push(`.include "${sf.mountPath}"`);
          collectReachableMountPaths(sf, runnableFiles, loadedMountPaths);
        }
      }
    } else {
      const referencedByOthers = new Set<string>();
      for (const f of runnableFiles) {
        for (const ref of f.referencedFiles) {
          const tgt = resolveReferencedFile(f, ref.rawRef, runnableFiles);
          if (tgt && tgt.mountPath !== f.mountPath) {
            referencedByOthers.add(tgt.mountPath);
          }
        }
      }
      const roots = runnableFiles.filter((f) => !referencedByOthers.has(f.mountPath));
      const entryList = roots.length > 0 ? roots : runnableFiles;
      for (const f of entryList) {
        includeHeaderLines.push(`.include "${f.mountPath}"`);
        collectReachableMountPaths(f, runnableFiles, loadedMountPaths);
      }
    }
  }

  // Build SPICE header lines using ONLY the loaded files for unresolved-param detection
  const loadedText =
    loadedMountPaths.size > 0
      ? [...loadedMountPaths].map((mp) => virtualFiles[mp] || '').join('\n')
      : allCombinedText.join('\n');
  const combinedText = loadedText;
  const unresolvedParams = collectUnresolvedDeckParams(loadedText);
  const displayEntryName = ownerLibs[0]?.path || targetSourceFiles[0]?.path || primaryName;
  const headerLines: string[] = [
    `* --- User-Uploaded PDK Deck: ${displayEntryName}${rawFiles.length > 1 ? ` (+${rawFiles.length - 1} files)` : ''}${chosenCorner ? ` [.lib ${chosenCorner}]` : ''} ---`,
    '.param mc_mm_switch=0 mc_pr_switch=0 sw_stat_global=0 sw_stat_mismatch=0 fnoicor=0',
  ];
  for (let i = 0; i < unresolvedParams.length; i += 6) {
    const chunk = unresolvedParams.slice(i, i + 6).map((p) => `${p}=0`).join(' ');
    headerLines.push(`.param ${chunk}`);
  }
  headerLines.push(...includeHeaderLines);

  // Detect global smallest lmin / wmin (µm) across binned models as a safety guard
  const detectMinBinUm = (param: 'lmin' | 'wmin'): number | undefined => {
    const rx = new RegExp(
      `(?:^|[\\s+(])${param}\\s*=\\s*([0-9]+(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)([unpm]?)`,
      'gim'
    );
    let bestMeters = Infinity;
    for (const m of combinedText.matchAll(rx)) {
      const val = parseLeadingSpiceNum(`${m[1]}${m[2] || ''}`);
      if (Number.isFinite(val) && val >= 2e-8 && val <= 5e-6 && val < bestMeters) {
        bestMeters = val;
      }
    }
    return Number.isFinite(bestMeters) ? Number((bestMeters * 1e6).toFixed(4)) : undefined;
  };
  const deckMinLUm = detectMinBinUm('lmin');
  const deckMinWUm = detectMinBinUm('wmin');

  let finalN: ResolvedDeviceBinding;
  let finalP: ResolvedDeviceBinding;
  if (!nBind || !pBind) {
    headerLines.push(buildBsim4ModelCards(tech, corner, extraAliases));
    finalN = nBind
      ? { ...nBind, minLUm: nBind.minLUm ?? deckMinLUm, minWUm: deckMinWUm }
      : { prefix: 'M', targetName: defaultN };
    finalP = pBind
      ? { ...pBind, minLUm: pBind.minLUm ?? deckMinLUm, minWUm: deckMinWUm }
      : { prefix: 'M', targetName: defaultP };
  } else {
    finalN = { ...nBind, minLUm: nBind.minLUm ?? deckMinLUm, minWUm: deckMinWUm };
    finalP = { ...pBind, minLUm: pBind.minLUm ?? deckMinLUm, minWUm: deckMinWUm };
  }

  const missingIncludeFiles = [...missingIncludeSet];
  const noticesEn: string[] = [];
  const noticesTr: string[] = [];
  if (missingIncludeFiles.length > 0) {
    const preview = missingIncludeFiles.slice(0, 4).join(', ');
    noticesEn.push(
      `Missing ${missingIncludeFiles.length} referenced file(s): ${preview}${missingIncludeFiles.length > 4 ? '…' : ''} — upload them in Technology & PDK Manager for full corner fidelity.`
    );
    noticesTr.push(
      `${missingIncludeFiles.length} harici referans dosya eksik: ${preview}${missingIncludeFiles.length > 4 ? '…' : ''} — tam köşe doğruluğu için PDK Yöneticisi'nden ekleyin.`
    );
  }
  if (encryptedFiles.length > 0) {
    noticesEn.push(`Skipped ${encryptedFiles.length} encrypted file(s).`);
    noticesTr.push(`${encryptedFiles.length} şifreli dosya atlandı.`);
  }

  const hasSpectre = runnableFiles.some((f) => f.originalFormat === 'spectre');
  const deckTag =
    rawFiles.length > 1 ? `${primaryName} (+${rawFiles.length - 1})` : primaryName;

  return {
    usesUserDeck: true,
    deckLabel: `User PDK${hasSpectre ? ' (.scs)' : ''}: ${deckTag}${chosenCorner ? ` [${chosenCorner}]` : ''}`,
    virtualFiles,
    headerLines,
    nmosBinding: finalN,
    pmosBinding: finalP,
    mosBindingsByName,
    passiveBindingsByName,
    missingIncludeFiles,
    activeCornerSection: chosenCorner ?? undefined,
    warningEn: noticesEn.length > 0 ? noticesEn.join(' ') : undefined,
    warningTr: noticesTr.length > 0 ? noticesTr.join(' ') : undefined,
  };
}
