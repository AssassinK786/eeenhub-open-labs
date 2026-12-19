import { PdkSpiceSourceFile, TechFile } from '../types/vlsi';
import { Bsim4Corner, buildBsim4ModelCards, sanitizeSpiceIdent } from './bsim4Models';

export interface ResolvedDeviceBinding {
  /** 'M' for standard .model card, 'X' for .subckt-wrapped PDK device (e.g. Sky130 sky130_fd_pr__nfet_01v8) */
  prefix: 'M' | 'X';
  /** Exact SPICE model or subckt name to instantiate */
  targetName: string;
  /** If prefix === 'X', optional inner MOSFET instance name inside the .subckt for @m.x1.<inner>[id] OP probing */
  innerMosName?: string;
  /** Whether the underlying model is Level 1/2/3 (exposes [von] rather than [vth]) */
  isLegacyLevel123?: boolean;
  /** Minimum binned channel length / width (µm) declared by binned foundry models (e.g. GF180 lmin=0.28µm) */
  minLUm?: number;
  minWUm?: number;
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

/** Wraps bare arithmetic expressions on parameter RHS in `{...}` so ngspice evaluates them reliably inside .model cards. */
function normalizeModelParamAssignments(paramText: string, defaultIsPmos: boolean): {
  polarity: 'nmos' | 'pmos';
  params: string[];
} {
  let polarity: 'nmos' | 'pmos' = defaultIsPmos ? 'pmos' : 'nmos';
  const params: string[] = [];
  // Normalize spaces around '=' so `vth0 = 0.40 + dv` becomes tokenizable
  const compact = paramText
    .replace(/\r?\n/g, ' ')
    .replace(/\s*=\s*/g, '=')
    .replace(/\s*([+\-*/])\s*/g, (m, op, offset, full) => {
      // Keep sign attached to value after '=' or '(' and keep operators tight inside expressions
      const prev = full[offset - 1] || '';
      if (op === '+' || op === '-') {
        // Avoid merging two separate key=val assignments like `vth0=0.4 +u0=0.04`
        const after = full.slice(offset + m.length);
        if (/^[a-zA-Z_][a-zA-Z0-9_]*=/.test(after)) return ` ${op}`;
      }
      return prev === '=' || prev === '(' ? op : op;
    });

  // Match key=value pairs where value stops before next `<ident>=`
  const assignRe = /\b([a-zA-Z_][a-zA-Z0-9_]*)=((?:\{[^}]*\}|'[^']*'|"[^"]*"|\([^)]*\)|[^\s{}])+)/g;
  let m: RegExpExecArray | null;
  while ((m = assignRe.exec(compact)) !== null) {
    const key = m[1].toLowerCase();
    let val = m[2].trim().replace(/,$/, '');
    if (!val) continue;
    if (key === 'type') {
      if (val.toLowerCase().startsWith('p')) polarity = 'pmos';
      else if (val.toLowerCase().startsWith('n')) polarity = 'nmos';
      continue;
    }
    if (key === 'compatible' || key === 'scale') continue;
    // Strip surrounding quotes if pure number, else wrap math expression in {...}
    if (!val.startsWith('{') && !val.startsWith("'") && /[+\-*/()]/.test(val.replace(/^[+-]/, '').replace(/[eE][+-]\d+/g, ''))) {
      val = `{${val}}`;
    }
    params.push(`${key}=${val}`);
  }
  return { polarity, params };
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

  const unsupportedSet = new Set<string>();
  // Remove /* ... */ block comments while preserving line count roughly
  const withoutBlocks = raw.replace(/\/\*[\s\S]*?\*\//g, (blk) =>
    blk.replace(/[^\n]/g, ' ')
  );

  // Split lines, strip // comments, join trailing `\` continuations
  const rawLines = withoutBlocks.split(/\r?\n/);
  const logicalLines: string[] = [];
  let acc = '';
  for (const rLine of rawLines) {
    const noSlashComment = rLine.replace(/\/\/.*$/, '');
    const trimmedRight = noSlashComment.replace(/\s+$/, '');
    if (trimmedRight.endsWith('\\')) {
      acc += `${trimmedRight.slice(0, -1)} `;
    } else {
      logicalLines.push(acc ? `${acc}${noSlashComment}` : noSlashComment);
      acc = '';
    }
  }
  if (acc) logicalLines.push(acc);

  const outLines: string[] = [
    `* [VLSI Studio Spectre->SPICE transpiled from ${normalizePdkVirtualPath(filePath)}]`,
  ];
  let langMode: 'spectre' | 'spice' = 'spectre';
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
    const subMatch = trimmed.match(/^(?:inline\s+)?subckt\s+([a-zA-Z0-9_.$]+)\s*(?:\(([^)]*)\)|([^\r\n]*))$/i);
    if (subMatch) {
      const sName = subMatch[1];
      const sPorts = (subMatch[2] || subMatch[3] || '').trim();
      outLines.push(`.subckt ${sName} ${sPorts}`.trim());
      continue;
    }
    const endsMatch = trimmed.match(/^ends(?:\s+([a-zA-Z0-9_.$]+))?\b/i);
    if (endsMatch) {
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
        let depth = 0;
        for (const ch of rest) {
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
        }
        while (depth > 0 && i < logicalLines.length) {
          const nextL = logicalLines[i++];
          rest += `\n${nextL}`;
          for (const ch of nextL) {
            if (ch === '{') depth++;
            else if (ch === '}') depth--;
          }
        }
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

    // Spectre subckt instance line: `m1 (d g s b) nch w=w l=l` -> `m1 d g s b nch w=w l=l`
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

  return {
    spiceText: outLines.join('\n'),
    wasSpectre: true,
    unsupportedPrimitives: [...unsupportedSet],
  };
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

function prepareDeckFiles(files: PdkSpiceSourceFile[]): PreparedPdkFile[] {
  return files.map((f) => {
    const normPath = normalizePdkVirtualPath(f.path);
    const raw = f.content;

    if (/^\s*\.prot\b|\.protect\b|BEGIN\s+ENCRYPTION/im.test(raw)) {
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

    const transpiled = transpileSpectreToSpice(raw, normPath);
    let spiceText = transpiled.spiceText;
    const unsupportedSet = new Set<string>(transpiled.unsupportedPrimitives);

    if (/\bpsp103\b|\bmosvar\b|\bosdi\b|\bveriloga\b|level\s*=\s*(?:103|107|72|73)\b/i.test(spiceText)) {
      if (/\bpsp103\b|level\s*=\s*103\b/i.test(spiceText)) unsupportedSet.add('PSP103');
      if (/level\s*=\s*107\b/i.test(spiceText)) unsupportedSet.add('BSIM-CMG (LEVEL=107)');
      if (/level\s*=\s*(?:72|73)\b/i.test(spiceText)) unsupportedSet.add('BSIM-IMG/SOI');
      if (/\bosdi\b|\bveriloga\b/i.test(spiceText)) unsupportedSet.add('OSDI / Verilog-A');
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
  passiveModelCount: number;
  allCornerSections: string[];
  sectionToFile: Map<string, PreparedPdkFile>;
  missingIncludes: string[];
} {
  const nmosMap = new Map<string, DiscoveredPdkMosDevice>();
  const pmosMap = new Map<string, DiscoveredPdkMosDevice>();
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

    // Unfold '+' continuation lines cleanly for parameter scanning
    const unfolded = f.spiceText
      .split(/\r?\n/)
      .filter((l) => {
        const s = l.trim();
        return s.length > 0 && !s.startsWith('*');
      })
      .join('\n')
      .replace(/\n\s*\+/g, ' ');

    // 1. Discover .subckt MOSFET wrappers
    const subBlocks = f.spiceText.split(/(?=^\s*\.subckt\b)/gim);
    for (const blk of subBlocks) {
      const hdr = blk.match(/^\s*\.subckt\s+([^\s]+)\s+([^\r\n]+)/i);
      if (!hdr) continue;
      const name = hdr[1].trim();
      const body = blk.split(/^\s*\.ends\b/im)[0] || blk;
      const innerMatch = body.match(/^\s*(m[a-zA-Z0-9_.$]+)\s+\S+\s+\S+\s+\S+\s+\S+\s+(\S+)/im);
      const hasN = /\bnmos\b/i.test(body) || /(?:^|[_-])(?:nfet|nmos|nch|cmosn|n1[28]|n25|n33|n_)/i.test(name);
      const hasP = /\bpmos\b/i.test(body) || /(?:^|[_-])(?:pfet|pmos|pch|cmosp|p1[28]|p25|p33|p_)/i.test(name);
      const kind: 'nmos' | 'pmos' | 'unknown' =
        hasN && !hasP
          ? 'nmos'
          : hasP && !hasN
          ? 'pmos'
          : /nfet|nmos|nch/i.test(name)
          ? 'nmos'
          : /pfet|pmos|pch/i.test(name)
          ? 'pmos'
          : 'unknown';
      if (kind !== 'unknown' && (innerMatch || /fet|mos|nch|pch/i.test(name))) {
        const map = kind === 'nmos' ? nmosMap : pmosMap;
        const key = name.toLowerCase();
        if (!map.has(key)) {
          const lvlM = body.match(/\blevel\s*=\s*(\d+)/i);
          const vthM = body.match(/\b(?:vth0|vto)\s*=\s*([{'"]?[-+0-9.eE]+[fpnumkMgT]?)/i);
          const toxM = body.match(/\b(?:toxe|tox)\s*=\s*([{'"]?[-+0-9.eE]+[fpnumkMgT]?)/i);
          const vthVal = parseLeadingSpiceNum(vthM?.[1]);
          const toxVal = parseLeadingSpiceNum(toxM?.[1]);
          map.set(key, {
            name,
            type: kind,
            kind: 'subckt',
            level: lvlM ? Number(lvlM[1]) : 54,
            vth0: Number.isFinite(vthVal) ? Number(vthVal.toFixed(4)) : undefined,
            tox: Number.isFinite(toxVal) && toxVal > 0 ? toxVal.toExponential(2) : undefined,
            binCount: 1,
            innerMosName: innerMatch?.[1]?.toLowerCase(),
            sourceFile: f.path,
          });
        }
      }
    }

    // 2. Discover top-level flat/binned `.model` cards (outside .subckt ... .ends)
    const topLevelUnfolded = unfolded.replace(/^\s*\.subckt\b[\s\S]*?^\s*\.ends\b[^\n]*/gim, '');
    const modelRe = /^\s*\.model\s+([^\s(]+)\s+(nmos|pmos|r|res|c|cap|d|npn|pnp)\b([^\n]*)/gim;
    let m: RegExpExecArray | null;
    while ((m = modelRe.exec(topLevelUnfolded)) !== null) {
      const rawName = m[1].trim();
      const mKind = m[2].toLowerCase();
      if (mKind !== 'nmos' && mKind !== 'pmos') {
        passiveModelCount++;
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
    if (/sab|nat|hvt|lvt|esd|6p0|5v|io|rf|mac|dnw|hv/.test(l)) sc += 20;
    if (/01v8|3p3|1v8|1v2|std|cmosn|cmosp|vtl|^nch$|^pch$|^nmos$|^pmos$|_18$|_12$|_25$/.test(l)) {
      sc -= 12;
    }
    if (d.kind === 'model') sc -= 2; // Prefer direct .model over wrapper unless user selects wrapper
    return sc + l.length * 0.05;
  };

  return {
    nmosModels: [...nmosMap.values()].sort((a, b) => scoreDevice(a) - scoreDevice(b)),
    pmosModels: [...pmosMap.values()].sort((a, b) => scoreDevice(a) - scoreDevice(b)),
    passiveModelCount,
    allCornerSections,
    sectionToFile,
    missingIncludes: [...missingSet],
  };
}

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
  const wanted = CORNER_SECTION_ALIASES[corner] || CORNER_SECTION_ALIASES.TT;
  for (const alias of wanted) {
    const hit = availableSections.find((s) => s.toLowerCase() === alias);
    if (hit) return hit;
  }
  // Substring fallback (e.g. `tt_18_mm`, `ff_core`)
  const cLow = corner.toLowerCase();
  const fuzzy = availableSections.find((s) => new RegExp(`(?:^|_)${cLow}(?:_|$)`, 'i').test(s));
  if (fuzzy) return fuzzy;

  for (const alias of CORNER_SECTION_ALIASES.TT) {
    const hit = availableSections.find((s) => s.toLowerCase() === alias);
    if (hit) return hit;
  }
  return availableSections[0];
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

  const recommendedCorner =
    chooseCornerSection(catalog.allCornerSections, 'TT', tech.selectedSpiceCornerSection) ??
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
export function resolveSpiceModelDeckPlan(
  tech: TechFile,
  corner: Bsim4Corner,
  extraAliases: { nmos?: string[]; pmos?: string[] } = {}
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
  ): ResolvedDeviceBinding | null => {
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
      prefix: chosen.kind === 'subckt' ? 'X' : 'M',
      targetName: chosen.name,
      innerMosName: chosen.innerMosName,
      isLegacyLevel123: chosen.kind === 'model' && chosen.level >= 1 && chosen.level <= 3,
      minLUm: chosen.minLUm,
    };
  };

  const nBind = pickFromCatalog(catalog.nmosModels, tech.selectedNmosModel, defaultN);
  const pBind = pickFromCatalog(catalog.pmosModels, tech.selectedPmosModel, defaultP);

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

  // Enable ngspice-46 commercial SPICE dialect compatibility (`hsa`) for user PDK decks:
  // natively supports LEVEL=49 BSIM3v3, LEVEL=54 BSIM4, single-quoted math `'a+b'`, binned models, and .lib sections!
  virtualFiles['/.spiceinit'] = 'set ngbehavior=hsa\n';

  const chosenCorner = chooseCornerSection(
    catalog.allCornerSections,
    corner,
    tech.selectedSpiceCornerSection
  );

  // Build SPICE header lines
  const combinedText = allCombinedText.join('\n');
  const unresolvedParams = collectUnresolvedDeckParams(combinedText);
  const headerLines: string[] = [
    `* --- User-Uploaded PDK Deck: ${primaryName}${rawFiles.length > 1 ? ` (+${rawFiles.length - 1} files)` : ''}${chosenCorner ? ` [.lib ${chosenCorner}]` : ''} ---`,
    '.param mc_mm_switch=0 mc_pr_switch=0 sw_stat_global=0 sw_stat_mismatch=0 fnoicor=0',
  ];
  for (let i = 0; i < unresolvedParams.length; i += 6) {
    const chunk = unresolvedParams.slice(i, i + 6).map((p) => `${p}=0`).join(' ');
    headerLines.push(`.param ${chunk}`);
  }

  if (chosenCorner) {
    const ownerFile = catalog.sectionToFile.get(chosenCorner.toLowerCase()) || runnableFiles[0];
    headerLines.push(`.lib "${ownerFile.mountPath}" ${chosenCorner}`);
    // Also include any standalone companion files (no .lib sections & not already referenced by ownerFile)
    const referencedMountPaths = new Set<string>([ownerFile.mountPath]);
    const queue = [ownerFile];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const ref of cur.referencedFiles) {
        const tgt = resolveReferencedFile(cur, ref.rawRef, runnableFiles);
        if (tgt && !referencedMountPaths.has(tgt.mountPath)) {
          referencedMountPaths.add(tgt.mountPath);
          queue.push(tgt);
        }
      }
    }
    for (const f of runnableFiles) {
      if (!referencedMountPaths.has(f.mountPath) && f.cornerSections.length === 0) {
        headerLines.push(`.include "${f.mountPath}"`);
      }
    }
  } else {
    // No `.lib` sections: include top-level non-referenced files (or all files in order)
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
      headerLines.push(`.include "${f.mountPath}"`);
    }
  }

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
    missingIncludeFiles,
    activeCornerSection: chosenCorner ?? undefined,
    warningEn: noticesEn.length > 0 ? noticesEn.join(' ') : undefined,
    warningTr: noticesTr.length > 0 ? noticesTr.join(' ') : undefined,
  };
}
