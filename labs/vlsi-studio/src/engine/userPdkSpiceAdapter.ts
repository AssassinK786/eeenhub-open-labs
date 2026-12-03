import { TechFile } from '../types/vlsi';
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

export interface UserPdkDeckPlan {
  /** True when user's uploaded rawSpiceModels deck is actively mounted and used in ngspice-46 */
  usesUserDeck: boolean;
  /** Human-readable deck provenance label (e.g. "User PDK: sm141064.ngspice (BSIM4)" or "Calibrated BSIM4.8.2") */
  deckLabel: string;
  /** Extra virtual MEMFS files to mount before running ngspice (e.g. { '/user_pdk.lib': '...' }) */
  virtualFiles: Record<string, string>;
  /** SPICE header lines (.param, .lib / .include / .model) to inject into circuit */
  headerLines: string[];
  /** Device binding for NMOS and PMOS transistors */
  nmosBinding: ResolvedDeviceBinding;
  pmosBinding: ResolvedDeviceBinding;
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

/**
 * Statically scans `{ ... }` and `'...'` parameter expressions inside a user-uploaded PDK deck
 * to pre-declare any unresolved foundry corner/mismatch switch parameters (such as Sky130
 * `*_slope` / `*_diff` or GF180 `fnoicor` / `sw_stat_*`) as `.param <id>=0` in 1 single pass!
 */
function collectUnresolvedDeckParams(rawDeck: string): string[] {
  const defined = new Set<string>([
    'mc_mm_switch',
    'mc_pr_switch',
    'sw_stat_global',
    'sw_stat_mismatch',
    'fnoicor',
  ]);
  // 1. Gather every `.param name = ...` and `.subckt ... name = ...` definition
  for (const m of rawDeck.matchAll(/(?:\.param|\+|\.subckt[^\n]*)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=/gim)) {
    defined.add(m[1].toLowerCase());
  }
  for (const m of rawDeck.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(?:[-+0-9.'{])/g)) {
    // Parameter LHS inside .param blocks or subckt parameter headers
    if (/slope|switch|cor|stat|mis_|var_|par_|p_sqrt/i.test(m[1])) {
      defined.add(m[1].toLowerCase());
    }
  }
  // 2. Scan `{...}` brace expressions for referenced foundry corner/mismatch/slope variables
  const missing: string[] = [];
  const seenMissing = new Set<string>();
  for (const m of rawDeck.matchAll(/\{([^}]{1,300})\}/g)) {
    const expr = m[1];
    for (const idMatch of expr.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]{2,})\b/g)) {
      const tok = idMatch[1];
      const low = tok.toLowerCase();
      if (defined.has(low) || RESERVED_SPICE_EXPR_TOKENS.has(low) || seenMissing.has(low)) {
        continue;
      }
      // Pre-declare external foundry corner/mismatch/slope/switch symbols safely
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

const CORNER_SECTION_ALIASES: Record<Bsim4Corner, string[]> = {
  TT: ['tt', 'typical', 'typ', 'nom', 'nominal', 'tm', 'mos_tt'],
  FF: ['ff', 'fast', 'mos_ff', 'ws_fast'],
  SS: ['ss', 'slow', 'mos_ss', 'ws_slow'],
  SF: ['sf', 'mos_sf'],
  FS: ['fs', 'mos_fs'],
};

/**
 * Inspects `tech.rawSpiceModels` (from any user-uploaded .lib/.mod/.prm/.ngspice/.spice file)
 * and builds a bulletproof ngspice-46 mounting & binding plan:
 *   - Supports flat .model cards (Level 1/2/3, BSIM3v3 level=8/49, BSIM4 level=14/54, binned .0/.1)
 *   - Supports .subckt-wrapped foundry devices (e.g. official Sky130 sky130_fd_pr__nfet_01v8)
 *   - Supports .lib corner sections (e.g. official GF180MCU sm141064.ngspice `.LIB typical/ff/ss`)
 *   - Detects unsupported external OSDI/Verilog-A/PSP103 or encrypted decks and falls back cleanly
 *     to calibrated BSIM4.8.2 with an honest, non-crashing diagnostic notice!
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

  const raw = (tech.rawSpiceModels || '').trim();
  const fileName = tech.prmFileName || 'user_pdk.lib';
  const isBuiltinStub =
    !tech.isCustom && BUILTIN_STUB_PRM_FILES.has(fileName.trim().toLowerCase());

  if (!raw || raw.length < 24 || isBuiltinStub) {
    return buildFallback();
  }

  // 1. Detect encrypted commercial decks or unsupported compiled OSDI / Verilog-A / PSP103 models
  if (/^\s*\.prot\b|\.protect\b|BEGIN\s+ENCRYPTION/im.test(raw)) {
    return buildFallback(
      `Uploaded file "${fileName}" is encrypted and cannot be read by open-source ngspice — using calibrated BSIM4.8.2.`,
      `Yüklenen "${fileName}" dosyası şifreli olduğundan açık kaynak ngspice tarafından okunamaz — kalibre BSIM4.8.2 kullanılıyor.`
    );
  }
  if (/\bpsp103\b|\bmosvar\b|\bosdi\b|\bveriloga\b|level\s*=\s*(?:103|107|72|73)\b/i.test(raw)) {
    return buildFallback(
      `Uploaded file "${fileName}" requires external compiled OSDI/PSP103 binaries not bundled in browser WASM — using calibrated BSIM4.8.2.`,
      `Yüklenen "${fileName}" harici derlenmiş OSDI/PSP103 ikilisi gerektiriyor (tarayıcı WASM'da yok) — kalibre BSIM4.8.2 kullanılıyor.`
    );
  }

  // 2. Discover .lib corner sections (e.g. `.LIB typical`, `.lib tt`)
  const libSections: string[] = [];
  for (const m of raw.matchAll(/^\s*\.lib\s+([a-zA-Z0-9_]+)\s*$/gim)) {
    const sec = m[1].trim();
    if (!libSections.some((s) => s.toLowerCase() === sec.toLowerCase())) {
      libSections.push(sec);
    }
  }

  let chosenLibSection: string | null = null;
  if (libSections.length > 0) {
    const wanted = CORNER_SECTION_ALIASES[corner] || CORNER_SECTION_ALIASES.TT;
    for (const alias of wanted) {
      const hit = libSections.find((s) => s.toLowerCase() === alias);
      if (hit) {
        chosenLibSection = hit;
        break;
      }
    }
    if (!chosenLibSection) {
      for (const alias of CORNER_SECTION_ALIASES.TT) {
        const hit = libSections.find((s) => s.toLowerCase() === alias);
        if (hit) {
          chosenLibSection = hit;
          break;
        }
      }
    }
    if (!chosenLibSection) chosenLibSection = libSections[0];
  }

  // 3. Discover all .subckt MOSFET wrappers (4-terminal d g s b) and flat .model nmos/pmos cards
  const subckts: Array<{ name: string; innerMos?: string; kind: 'nmos' | 'pmos' | 'unknown' }> = [];
  const subcktBlocks = raw.split(/(?=^\s*\.subckt\b)/gim);
  for (const blk of subcktBlocks) {
    const hdr = blk.match(/^\s*\.subckt\s+([^\s]+)\s+([^\r\n]+)/i);
    if (!hdr) continue;
    const name = hdr[1].trim();
    const body = blk.split(/^\s*\.ends\b/im)[0] || blk;
    const innerMatch = body.match(/^\s*(m[a-zA-Z0-9_.$]+)\s+\S+\s+\S+\s+\S+\s+\S+\s+(\S+)/im);
    const hasNmosModel = /\bnmos\b/i.test(body) || /nfet|nmos|nch|cmosn/i.test(name);
    const hasPmosModel = /\bpmos\b/i.test(body) || /pfet|pmos|pch|cmosp/i.test(name);
    const kind =
      hasNmosModel && !hasPmosModel
        ? 'nmos'
        : hasPmosModel && !hasNmosModel
        ? 'pmos'
        : /nfet|nmos|nch/i.test(name)
        ? 'nmos'
        : /pfet|pmos|pch/i.test(name)
        ? 'pmos'
        : 'unknown';
    // Skip non-MOSFET resistor/diode/cap subckts
    if (kind !== 'unknown' && (innerMatch || /fet|mos/i.test(name))) {
      subckts.push({ name, innerMos: innerMatch?.[1]?.toLowerCase(), kind });
    }
  }

  // Scan ONLY top-level .model cards (outside .subckt ... .ends blocks!) without greedy cursor advance
  const topLevelOnly = raw.replace(/^\s*\.subckt\b[\s\S]*?^\s*\.ends\b[^\n]*/gim, '');
  const flatModels: Array<{ baseName: string; type: 'nmos' | 'pmos'; level: number }> = [];
  const seenFlat = new Set<string>();
  for (const m of topLevelOnly.matchAll(/^\s*\.model\s+([^\s(]+)\s+(nmos|pmos)\b/gim)) {
    const rawName = m[1].trim();
    const baseName = rawName.replace(/\.\d+$/, ''); // binned models nmos_3p3.0 -> nmos_3p3
    const type = m[2].toLowerCase() as 'nmos' | 'pmos';
    const startIdx = (m.index ?? 0) + m[0].length;
    const cardChunk = topLevelOnly
      .slice(startIdx, startIdx + 800)
      .split(/^\s*\.(?:model|subckt|ends|lib|endl)\b/im)[0];
    const lvlMatch = cardChunk.match(/\blevel\s*=\s*(\d+)/i);
    const level = lvlMatch ? Number(lvlMatch[1]) : 1;
    const key = `${type}:${baseName.toLowerCase()}`;
    if (!seenFlat.has(key)) {
      seenFlat.add(key);
      flatModels.push({ baseName, type, level });
    }
  }

  // Helper to pick best matching NMOS or PMOS binding from the uploaded file
  const pickBinding = (
    type: 'nmos' | 'pmos',
    preferredName: string
  ): ResolvedDeviceBinding | null => {
    const prefLow = preferredName.toLowerCase();

    // Exact subckt match first (e.g. sky130_fd_pr__nfet_01v8)
    const exactSub = subckts.find((s) => s.name.toLowerCase() === prefLow);
    if (exactSub) {
      return { prefix: 'X', targetName: exactSub.name, innerMosName: exactSub.innerMos };
    }

    // Exact flat model match (e.g. nmos_3p3, CMOSN, nfet_01v8)
    const exactFlat = flatModels.find(
      (f) => f.type === type && f.baseName.toLowerCase() === prefLow
    );
    if (exactFlat) {
      return {
        prefix: 'M',
        targetName: exactFlat.baseName,
        isLegacyLevel123: exactFlat.level >= 1 && exactFlat.level <= 3,
      };
    }

    // Best non-SAB / standard-Vt flat model of this type
    const typedFlats = flatModels.filter((f) => f.type === type && !/__model$/i.test(f.baseName));
    if (typedFlats.length > 0) {
      const scored = [...typedFlats].sort((a, b) => {
        const score = (n: string) => {
          const l = n.toLowerCase();
          let sc = 0;
          if (/sab|nat|hvt|lvt|esd|6p0|5v|io/.test(l)) sc += 20;
          if (/01v8|3p3|1v8|std|cmosn|cmosp|vtl|nmos$|pmos$/.test(l)) sc -= 10;
          return sc + l.length * 0.05;
        };
        return score(a.baseName) - score(b.baseName);
      });
      const best = scored[0];
      return {
        prefix: 'M',
        targetName: best.baseName,
        isLegacyLevel123: best.level >= 1 && best.level <= 3,
      };
    }

    // Best subckt of this type (excluding SAB/ESD variants)
    const typedSubs = subckts.filter((s) => s.kind === type);
    if (typedSubs.length > 0) {
      const scored = [...typedSubs].sort((a, b) => {
        const sc = (n: string) => (/sab|nat|esd|hvt|lvt/i.test(n) ? 10 : 0) + n.length * 0.05;
        return sc(a.name) - sc(b.name);
      });
      return { prefix: 'X', targetName: scored[0].name, innerMosName: scored[0].innerMos };
    }

    return null;
  };

  const nBind = pickBinding('nmos', defaultN);
  const pBind = pickBinding('pmos', defaultP);

  // Need at least one valid NMOS or PMOS model in the uploaded file!
  if (!nBind && !pBind) {
    return buildFallback(
      `No standard NMOS/PMOS .model or .subckt found inside "${fileName}" — using calibrated BSIM4.8.2.`,
      `"${fileName}" içinde standart NMOS/PMOS .model veya .subckt bulunamadı — kalibre BSIM4.8.2 kullanılıyor.`
    );
  }

  // 4. Sanitize external relative .include / .lib references that aren't mounted in MEMFS
  // (Keep self-referential `.lib 'sm141064.ngspice' ...` pointed to `/user_pdk.lib`!)
  let missingExternalIncludes = 0;
  const sanitizedDeck = raw
    .split(/\r?\n/)
    .map((line) => {
      // Rewrite self-referential .lib '<sameFile>' <sec> to /user_pdk.lib
      const libRef = line.match(/^(\s*\.lib\s+)(['"]?)([^'"\s]+)\2(\s+\S+.*)$/i);
      if (libRef) {
        const refFile = libRef[3].split(/[\\/]/).pop()?.toLowerCase() || '';
        const myBase = fileName.split(/[\\/]/).pop()?.toLowerCase() || '';
        if (refFile === myBase || refFile.endsWith('.ngspice') || refFile.endsWith('.lib')) {
          return `${libRef[1]}/user_pdk.lib${libRef[4]}`;
        }
        missingExternalIncludes++;
        return `* [VLSI Studio skipped missing external lib] ${line}`;
      }
      if (/^\s*\.include\s+/i.test(line)) {
        missingExternalIncludes++;
        return `* [VLSI Studio skipped missing external include] ${line}`;
      }
      return line;
    })
    .join('\n');

  // If only one polarity was present in the uploaded file, supplement the missing polarity from BSIM4
  const unresolvedParams = collectUnresolvedDeckParams(sanitizedDeck);
  const headerLines: string[] = [
    `* --- User-Uploaded PDK SPICE Deck: ${fileName}${chosenLibSection ? ` (.lib ${chosenLibSection})` : ''} ---`,
    '.param mc_mm_switch=0 mc_pr_switch=0 sw_stat_global=0 sw_stat_mismatch=0 fnoicor=0',
  ];
  for (let i = 0; i < unresolvedParams.length; i += 6) {
    const chunk = unresolvedParams.slice(i, i + 6).map((p) => `${p}=0`).join(' ');
    headerLines.push(`.param ${chunk}`);
  }

  const virtualFiles: Record<string, string> = {};
  if (chosenLibSection) {
    virtualFiles['/user_pdk.lib'] = sanitizedDeck;
    headerLines.push(`.lib /user_pdk.lib ${chosenLibSection}`);
  } else {
    virtualFiles['/user_pdk.spice'] = sanitizedDeck;
    headerLines.push(`.include /user_pdk.spice`);
  }

  // Helper to detect smallest valid binned lmin / wmin (µm) across binned foundry decks (e.g. GF180 lmin=0.28µm)
  const detectMinBinUm = (param: 'lmin' | 'wmin'): number | undefined => {
    const rx = new RegExp(`(?:^|[\\s+(])${param}\\s*=\\s*([0-9]+(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)`, 'gim');
    let bestMeters = Infinity;
    for (const m of raw.matchAll(rx)) {
      const val = Number(m[1]);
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
    finalN = nBind ? { ...nBind, minLUm: deckMinLUm, minWUm: deckMinWUm } : { prefix: 'M', targetName: defaultN };
    finalP = pBind ? { ...pBind, minLUm: deckMinLUm, minWUm: deckMinWUm } : { prefix: 'M', targetName: defaultP };
  } else {
    finalN = { ...nBind, minLUm: deckMinLUm, minWUm: deckMinWUm };
    finalP = { ...pBind, minLUm: deckMinLUm, minWUm: deckMinWUm };
  }

  const warningEn =
    missingExternalIncludes > 0
      ? `Loaded "${fileName}" (${missingExternalIncludes} external .include line(s) skipped — upload a self-contained single-file .lib/.spice for full multi-file PDKs).`
      : undefined;
  const warningTr =
    missingExternalIncludes > 0
      ? `"${fileName}" yüklendi (${missingExternalIncludes} harici .include satırı atlandı — çok dosyalı PDK'lar için tek dosya .lib/.spice önerilir).`
      : undefined;

  return {
    usesUserDeck: true,
    deckLabel: `User PDK: ${fileName}${chosenLibSection ? ` [${chosenLibSection}]` : ''}`,
    virtualFiles,
    headerLines,
    nmosBinding: finalN,
    pmosBinding: finalP,
    warningEn,
    warningTr,
  };
}
