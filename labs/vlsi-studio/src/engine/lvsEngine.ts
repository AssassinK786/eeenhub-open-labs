import {
  ExtractedMosfet,
  ExtractionResult,
  Language,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import {
  generateMimCapPCell,
  generateMomCapPCell,
  generateMosfetPCell,
  generatePolyResPCell,
} from './pcellGenerator';
import {
  parseSpiceEngValue,
  pickDefaultCapacitorModel,
  pickDefaultResistorModel,
  solveCapacitorGeometry,
  solveResistorGeometry,
} from '../data/pdkDeviceCatalog';

export interface RefPassive {
  id: string;
  kind: 'res' | 'cap';
  nodeA: string;
  nodeB: string;
  value: string;
  modelName?: string;
}

export interface RefMosfet {
  id: string;
  type: 'nmos' | 'pmos';
  drainNet: string;
  gateNet: string;
  sourceNet: string;
  bulkNet: string;
  wUm: number;
  lUm: number;
  wLambda: number;
  lLambda: number;
  modelName: string;
}

export interface FoldedLayoutMosfet {
  id: string;
  memberIds: string[];
  type: 'nmos' | 'pmos';
  drainNet: string;
  gateNet: string;
  sourceNet: string;
  bulkNet: string;
  wUm: number;
  lUm: number;
  wLambda: number;
  lLambda: number;
  fingers: number;
  primaryMosfet: ExtractedMosfet;
}

export interface LvsIssue {
  id: string;
  severity: 'error' | 'warning';
  code:
    | 'DEVICE_COUNT'
    | 'MISSING_DEVICE'
    | 'EXTRA_DEVICE'
    | 'NET_OPEN'
    | 'NET_SHORT'
    | 'PIN_MISMATCH'
    | 'SIZE_MISMATCH';
  title: string;
  message: string;
  highlightMosfetId?: string;
  highlightNetName?: string;
}

export interface LvsMatchedPair {
  ref: RefMosfet;
  layout: FoldedLayoutMosfet;
  wMatch: boolean;
  lMatch: boolean;
  pinMatch: boolean;
}

export interface LvsNetSummary {
  refNet: string;
  layoutNets: string[];
  status: 'matched' | 'open' | 'short' | 'unmapped';
}

export interface LvsReport {
  status: 'pass' | 'fail' | 'empty';
  refDeviceCount: number;
  layoutRawDeviceCount: number;
  layoutFoldedDeviceCount: number;
  matchedCount: number;
  matchedPairs: LvsMatchedPair[];
  issues: LvsIssue[];
  netSummaries: LvsNetSummary[];
}

export interface RatsnestFlyline {
  id: string;
  netName: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fromPin: string;
  toPin: string;
  color: string;
}

export interface LvsTemplate {
  id: string;
  enTitle: string;
  trTitle: string;
  cellName: string;
  netlist: string;
}

export const LVS_TEMPLATES: LvsTemplate[] = [
  {
    id: 'inv',
    enTitle: 'CMOS Inverter (2T)',
    trTitle: 'CMOS Evirici / Inverter (2T)',
    cellName: 'CMOS_INVERTER',
    netlist: `* Golden Schematic Reference — CMOS Inverter
M1 OUT IN VDD VDD PMOS W=8 L=2
M2 OUT IN GND GND NMOS W=6 L=2`,
  },
  {
    id: 'nand2',
    enTitle: '2-Input CMOS NAND Gate (4T)',
    trTitle: '2-Girişli CMOS NAND Kapısı (4T)',
    cellName: 'CMOS_NAND2',
    netlist: `* Golden Schematic Reference — 2-Input NAND Gate
MP1 OUT A VDD VDD PMOS W=10 L=2
MP2 OUT B VDD VDD PMOS W=10 L=2
MN1 OUT A N1 GND NMOS W=8 L=2
MN2 N1 B GND GND NMOS W=8 L=2`,
  },
  {
    id: 'nor2',
    enTitle: '2-Input CMOS NOR Gate (4T)',
    trTitle: '2-Girişli CMOS NOR Kapısı (4T)',
    cellName: 'CMOS_NOR2',
    netlist: `* Golden Schematic Reference — 2-Input NOR Gate
MP1 N1 A VDD VDD PMOS W=12 L=2
MP2 OUT B N1 VDD PMOS W=12 L=2
MN1 OUT A GND GND NMOS W=6 L=2
MN2 OUT B GND GND NMOS W=6 L=2`,
  },
  {
    id: 'ota5t',
    enTitle: '5-Transistor CMOS OTA (Op-Amp)',
    trTitle: '5-Transistörlü CMOS OTA (Op-Amp)',
    cellName: 'CMOS_5T_OTA',
    netlist: `* Golden Schematic Reference — 5T CMOS Differential OTA
* Differential Input Pair (M1, M2) + Active PMOS Mirror Load (M3, M4) + Tail Bias (M5)
M1 N_MIR INP TAIL GND NMOS W=12 L=2
M2 OUT INN TAIL GND NMOS W=12 L=2
M3 N_MIR N_MIR VDD VDD PMOS W=12 L=2
M4 OUT N_MIR VDD VDD PMOS W=12 L=2
M5 TAIL VBIAS GND GND NMOS W=16 L=2`,
  },
  {
    id: 'cs_amp',
    enTitle: 'Common-Source Amp w/ Active Load (3T)',
    trTitle: 'Aktif Yüklü Ortak-Kaynak Kuvvetlendirici (3T)',
    cellName: 'CS_ACTIVE_AMP',
    netlist: `* Golden Schematic Reference — Common-Source Amp + PMOS Current Mirror
M1 OUT VIN GND GND NMOS W=12 L=2
M2 OUT VBIAS VDD VDD PMOS W=12 L=2
M3 VBIAS VBIAS VDD VDD PMOS W=6 L=2`,
  },
];

export function normalizeLvsNetName(raw: string): string {
  const s = raw.trim().toUpperCase().replace(/!$/, '');
  if (s === '0' || s === 'VSS' || s === 'GND' || s === 'AVSS' || s === 'DVSS') {
    return 'GND';
  }
  if (s === 'VDD' || s === 'VCC' || s === 'AVDD' || s === 'DVDD') {
    return 'VDD';
  }
  return s;
}

function parseDimensionToUm(rawVal: string, lambdaUm: number): number {
  const s = rawVal.trim().toLowerCase();
  const match = s.match(/^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-zµλ]*)$/);
  if (!match) return 2 * lambdaUm;
  const num = parseFloat(match[1]);
  const unit = match[2];
  if (!Number.isFinite(num) || num <= 0) return 2 * lambdaUm;

  if (unit === 'u' || unit === 'um' || unit === 'µm') return num;
  if (unit === 'n' || unit === 'nm') return num * 1e-3;
  if (unit === 'm' || unit === 'mm') return num * 1e3;
  if (unit === 'p' || unit === 'pm') return num * 1e-6;
  if (unit === 'l' || unit === 'λ' || unit === 'lambda') return num * lambdaUm;
  // Unitless: if tiny (< 1e-3), it's in meters (SPICE native); otherwise treat as lambda!
  if (num < 1e-3) return num * 1e6;
  return num * lambdaUm;
}

/**
 * Parses a SPICE netlist text into a list of reference MOSFETs for LVS & SDL.
 * Supports standard M-lines (M1 D G S B MODEL W=... L=... M=...) and line continuations (+).
 */
export function parseSpiceReferenceNetlist(
  spiceText: string,
  tech: TechFile
): RefMosfet[] {
  // Join SPICE '+' continuation lines
  const rawLines = spiceText.split(/\r?\n/);
  const logicalLines: string[] = [];
  for (const rl of rawLines) {
    const trimmed = rl.trim();
    if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith(';')) continue;
    if (trimmed.startsWith('+') && logicalLines.length > 0) {
      logicalLines[logicalLines.length - 1] += ' ' + trimmed.slice(1).trim();
    } else {
      logicalLines.push(trimmed);
    }
  }

  const devices: RefMosfet[] = [];
  for (const line of logicalLines) {
    // Strip inline comments
    const clean = line.split(/[;$]/)[0].trim();
    if (!clean || clean.startsWith('.')) continue;
    if (!/^m/i.test(clean)) continue;

    const tokens = clean.split(/\s+/);
    if (tokens.length < 6) continue;

    const id = tokens[0].toUpperCase();
    const drainNet = normalizeLvsNetName(tokens[1]);
    const gateNet = normalizeLvsNetName(tokens[2]);
    const sourceNet = normalizeLvsNetName(tokens[3]);
    const bulkNet = normalizeLvsNetName(tokens[4]);
    const modelName = tokens[5];

    const mLower = modelName.toLowerCase();
    const type: 'nmos' | 'pmos' =
      mLower.includes('p') && !mLower.startsWith('n') ? 'pmos' : 'nmos';

    let wUm = 6 * tech.lambdaUm;
    let lUm = 2 * tech.lambdaUm;
    let mult = 1;

    for (let i = 6; i < tokens.length; i++) {
      const kv = tokens[i].split('=');
      if (kv.length !== 2) continue;
      const k = kv[0].trim().toLowerCase();
      const v = kv[1].trim();
      if (k === 'w') wUm = parseDimensionToUm(v, tech.lambdaUm);
      else if (k === 'l') lUm = parseDimensionToUm(v, tech.lambdaUm);
      else if (k === 'm' || k === 'mult') {
        const mv = parseFloat(v);
        if (Number.isFinite(mv) && mv > 0) mult = mv;
      }
    }

    const effWUm = Number((wUm * mult).toFixed(4));
    const effLUm = Number(lUm.toFixed(4));
    devices.push({
      id,
      type,
      drainNet,
      gateNet,
      sourceNet,
      bulkNet,
      wUm: effWUm,
      lUm: effLUm,
      wLambda: Math.max(2, Math.round(effWUm / tech.lambdaUm)),
      lLambda: Math.max(2, Math.round(effLUm / tech.lambdaUm)),
      modelName,
    });
  }

  return devices;
}

/**
 * Parses SPICE passive devices (Resistors `R...` and Capacitors `C...`) so they
 * can also be synthesized into physical Serpentine Poly Resistors and MOM Capacitors
 * during Schematic → Layout / SPICE → Layout generation — even when unconnected!
 */
export function parseSpiceReferencePassives(netlistText: string): RefPassive[] {
  const passives: RefPassive[] = [];
  const rawLines = netlistText.split(/\r?\n/);

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith('.')) continue;
    const noComment = trimmed.split(/[;$]/)[0].trim();
    if (!noComment) continue;
    const tokens = noComment.split(/\s+/);
    if (tokens.length < 3) continue;

    const id = tokens[0];
    const first = id[0].toUpperCase();
    if (first !== 'R' && first !== 'C') continue;

    const nodeA = normalizeLvsNetName(tokens[1]);
    const nodeB = normalizeLvsNetName(tokens[2]);
    const value = tokens[3] || (first === 'R' ? '10k' : '50f');
    const rawModel = tokens[4]?.replace(/^model=/i, '');
    passives.push({
      id,
      kind: first === 'R' ? 'res' : 'cap',
      nodeA,
      nodeB,
      value,
      ...(rawModel ? { modelName: rawModel } : {}),
    });
  }
  return passives;
}

/**
 * Generates a SPICE reference text directly from the current extracted layout
 * ("Capture Current Layout as Golden Schematic Reference").
 */
export function buildReferenceNetlistFromExtraction(
  extraction: ExtractionResult,
  cellName: string
): string {
  const folded = foldParallelLayoutMosfets(extraction.mosfets);
  const lines = [`* Captured Golden Reference from ${cellName}`];
  folded.forEach((m, idx) => {
    const model = m.type === 'pmos' ? 'PMOS' : 'NMOS';
    const fingerNote = m.fingers > 1 ? ` * ${m.fingers} parallel fingers` : '';
    lines.push(
      `M${idx + 1} ${normalizeLvsNetName(m.drainNet)} ${normalizeLvsNetName(
        m.gateNet
      )} ${normalizeLvsNetName(m.sourceNet)} ${normalizeLvsNetName(
        m.bulkNet
      )} ${model} W=${m.wUm}u L=${m.lUm}u${fingerNote}`
    );
  });
  return lines.join('\n');
}

/**
 * Collapses parallel layout MOSFET fingers sharing identical (type, gate, {source, drain}, L)
 * standard parallel MOSFET reduction (merging identical parallel fingers for LVS).
 */
export function foldParallelLayoutMosfets(
  mosfets: ExtractedMosfet[]
): FoldedLayoutMosfet[] {
  const groups = new Map<string, ExtractedMosfet[]>();
  for (const m of mosfets) {
    const g = normalizeLvsNetName(m.gateNet);
    const s = normalizeLvsNetName(m.sourceNet);
    const d = normalizeLvsNetName(m.drainNet);
    const sdSorted = s <= d ? `${s}|${d}` : `${d}|${s}`;
    const key = `${m.type}::${g}::${sdSorted}::${m.lLambda}`;
    const arr = groups.get(key) || [];
    arr.push(m);
    groups.set(key, arr);
  }

  const folded: FoldedLayoutMosfet[] = [];
  for (const list of groups.values()) {
    const first = list[0];
    const totalWUm = Number(list.reduce((s, x) => s + x.wUm, 0).toFixed(4));
    const totalWLambda = list.reduce((s, x) => s + x.wLambda, 0);
    folded.push({
      id: list.length === 1 ? first.id : `${first.id}..(${list.length}f)`,
      memberIds: list.map((x) => x.id),
      type: first.type,
      drainNet: normalizeLvsNetName(first.drainNet),
      gateNet: normalizeLvsNetName(first.gateNet),
      sourceNet: normalizeLvsNetName(first.sourceNet),
      bulkNet: normalizeLvsNetName(first.bulkNet),
      wUm: totalWUm,
      lUm: first.lUm,
      wLambda: totalWLambda,
      lLambda: first.lLambda,
      fingers: list.length,
      primaryMosfet: first,
    });
  }
  return folded;
}

/**
 * Finds the extracted physical electrical net at a given layout (x, y) pin coordinate,
 * preferring conductive metal/poly tiles over substrate/well layers.
 */
function findExtractedNetAtPoint(
  x: number,
  y: number,
  extraction: ExtractionResult
): { netId: string; netName: string } | null {
  let fallback: { netId: string; netName: string } | null = null;
  for (const net of extraction.nets) {
    for (const t of net.tiles) {
      if (x >= t.x1 - 0.5 && x <= t.x2 + 0.5 && y >= t.y1 - 0.5 && y <= t.y2 + 0.5) {
        const res = { netId: net.id, netName: normalizeLvsNetName(net.name) };
        if (t.layer !== 'nwell') return res;
        if (!fallback) fallback = res;
      }
    }
  }
  return fallback;
}

interface LayoutPassiveMatch {
  ref: RefPassive;
  found: boolean;
  pinA?: { x: number; y: number; layoutNetId: string; layoutNetName: string; label: string };
  pinB?: { x: number; y: number; layoutNetId: string; layoutNetName: string; label: string };
}

/**
 * Locates physical passive devices (R / C) in the layout and inspects which physical
 * extracted net each of their two terminals is currently wired to!
 */
function findLayoutPassiveMatches(
  refPassives: RefPassive[],
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  extraction: ExtractionResult
): LayoutPassiveMatch[] {
  if (refPassives.length === 0) return [];

  // Index layout groups by normalized first token of groupName (e.g. "R1 [sky130...] 9.94kΩ" -> "R1")
  const groupIdByDevToken = new Map<string, string>();
  for (const b of boxes) {
    if (b.groupId && b.groupName) {
      const tok = b.groupName.trim().split(/[\s([]+/)[0].toUpperCase();
      if (tok && !groupIdByDevToken.has(tok)) {
        groupIdByDevToken.set(tok, b.groupId);
      }
    }
  }

  return refPassives.map((pas) => {
    const devTok = pas.id.trim().toUpperCase();
    const gid = groupIdByDevToken.get(devTok);
    if (!gid) {
      return { ref: pas, found: false };
    }
    const devLabels = labels.filter((l) => l.groupId === gid);
    // Fallback to pin labels prefixed with "R1:" if ungrouped/flattened
    const pinLbls =
      devLabels.length >= 2
        ? devLabels.slice(0, 2)
        : labels.filter((l) => l.text.toUpperCase().startsWith(`${devTok}:`)).slice(0, 2);

    const resolvePin = (
      lbl: LayoutLabel | undefined,
      idx: number
    ): LayoutPassiveMatch['pinA'] => {
      if (!lbl) return undefined;
      const hit = findExtractedNetAtPoint(lbl.x, lbl.y, extraction);
      return {
        x: lbl.x,
        y: lbl.y,
        layoutNetId: hit?.netId ?? `unwired-${pas.id}-${idx}`,
        layoutNetName: hit?.netName ?? `${devTok}:${idx + 1}`,
        label: `${pas.id}.${idx + 1}`,
      };
    };

    return {
      ref: pas,
      found: true,
      pinA: resolvePin(pinLbls[0], 0),
      pinB: resolvePin(pinLbls[1], 1),
    };
  });
}

/**
 * Runs full graph-based Layout-vs-Schematic (LVS) verification comparing
 * parsed Reference SPICE devices (MOSFETs + R/C Passives) against the extracted Layout.
 */
export function runLvsVerification(
  refDevices: RefMosfet[],
  extraction: ExtractionResult,
  lang: Language = 'en',
  sizeTolPercent = 10,
  refPassives: RefPassive[] = [],
  boxes: LayoutBox[] = [],
  labels: LayoutLabel[] = []
): LvsReport {
  if (refDevices.length === 0 && refPassives.length === 0) {
    return {
      status: 'empty',
      refDeviceCount: 0,
      layoutRawDeviceCount: extraction.mosfets.length,
      layoutFoldedDeviceCount: 0,
      matchedCount: 0,
      matchedPairs: [],
      issues: [],
      netSummaries: [],
    };
  }

  const foldedLayout = foldParallelLayoutMosfets(extraction.mosfets);
  const issues: LvsIssue[] = [];
  let issueIdx = 1;

  // 1. Build net equivalence map (Ref Net -> Layout Net)
  // Seed with exact matching labeled net names (VDD, GND, IN, OUT, A, B, etc.)
  const layoutNetNames = new Set<string>();
  for (const lm of foldedLayout) {
    layoutNetNames.add(lm.drainNet);
    layoutNetNames.add(lm.gateNet);
    layoutNetNames.add(lm.sourceNet);
  }
  for (const n of extraction.nets) {
    layoutNetNames.add(normalizeLvsNetName(n.name));
  }

  const refNetNames = new Set<string>();
  for (const rd of refDevices) {
    refNetNames.add(rd.drainNet);
    refNetNames.add(rd.gateNet);
    refNetNames.add(rd.sourceNet);
  }

  const refToLayNet = new Map<string, string>();
  for (const rn of refNetNames) {
    if (layoutNetNames.has(rn)) {
      refToLayNet.set(rn, rn);
    }
  }

  // Helper: compute device-degree structural signature for anonymous internal net discovery
  const buildNetSignatures = (
    devs: Array<{ type: 'nmos' | 'pmos'; gateNet: string; sourceNet: string; drainNet: string }>,
    knownMap?: Map<string, string>,
    isLayoutSide = false
  ) => {
    const sigs = new Map<string, string[]>();
    const addRole = (net: string, role: string) => {
      const arr = sigs.get(net) || [];
      arr.push(role);
      sigs.set(net, arr);
    };
    for (const d of devs) {
      const gTag = isLayoutSide
        ? d.gateNet
        : knownMap?.get(d.gateNet) ?? '?';
      addRole(d.gateNet, `${d.type}:G`);
      addRole(d.sourceNet, `${d.type}:SD(G=${gTag})`);
      addRole(d.drainNet, `${d.type}:SD(G=${gTag})`);
    }
    const out = new Map<string, string>();
    for (const [k, arr] of sigs.entries()) {
      out.set(k, arr.sort().join('|'));
    }
    return out;
  };

  // Two passes of structural refinement to auto-match unnamed internal nets (e.g. Ref N1 <-> Layout NET_3)
  for (let pass = 0; pass < 2; pass++) {
    const refSigs = buildNetSignatures(refDevices, refToLayNet, false);
    const laySigs = buildNetSignatures(foldedLayout, undefined, true);
    const usedLayNets = new Set(refToLayNet.values());

    for (const rn of refNetNames) {
      if (refToLayNet.has(rn)) continue;
      const rSig = refSigs.get(rn);
      if (!rSig) continue;
      const candidates = Array.from(layoutNetNames).filter(
        (ln) => !usedLayNets.has(ln) && laySigs.get(ln) === rSig
      );
      if (candidates.length === 1) {
        refToLayNet.set(rn, candidates[0]);
        usedLayNets.add(candidates[0]);
      }
    }
  }

  const mapRefNet = (rn: string) => refToLayNet.get(rn) ?? rn;
  const sdMatch = (rS: string, rD: string, lS: string, lD: string) =>
    (rS === lS && rD === lD) || (rS === lD && rD === lS);

  const withinTol = (a: number, b: number) => {
    if (a <= 0 || b <= 0) return true;
    return Math.abs(a - b) / Math.max(a, b) <= sizeTolPercent / 100;
  };

  // 2. Match Reference devices to Folded Layout devices (Pass A: exact topology; Pass B: gate+partial; Pass C: same-type)
  const matchedLayIndices = new Set<number>();
  const matchedRefIndices = new Set<number>();
  const matchedPairs: LvsMatchedPair[] = [];

  // Pass A: Exact topological match (type + gate + symmetric {S,D}), preferring closest W/L
  refDevices.forEach((rd, rIdx) => {
    const rg = mapRefNet(rd.gateNet);
    const rs = mapRefNet(rd.sourceNet);
    const rdNet = mapRefNet(rd.drainNet);

    let bestIdx = -1;
    let bestSizeErr = Infinity;
    foldedLayout.forEach((lm, lIdx) => {
      if (matchedLayIndices.has(lIdx)) return;
      if (lm.type !== rd.type) return;
      if (lm.gateNet !== rg) return;
      if (!sdMatch(rs, rdNet, lm.sourceNet, lm.drainNet)) return;
      const err = Math.abs(lm.wUm - rd.wUm) + Math.abs(lm.lUm - rd.lUm) * 10;
      if (err < bestSizeErr) {
        bestSizeErr = err;
        bestIdx = lIdx;
      }
    });

    if (bestIdx >= 0) {
      matchedRefIndices.add(rIdx);
      matchedLayIndices.add(bestIdx);
      const lm = foldedLayout[bestIdx];
      const wMatch = withinTol(rd.wUm, lm.wUm);
      const lMatch = withinTol(rd.lUm, lm.lUm);
      matchedPairs.push({ ref: rd, layout: lm, wMatch, lMatch, pinMatch: true });

      if (!wMatch || !lMatch) {
        issues.push({
          id: `LVS-${issueIdx++}`,
          severity: 'warning',
          code: 'SIZE_MISMATCH',
          title:
            lang === 'en'
              ? `Device Sizing Mismatch: ${rd.id} ↔ ${lm.id}`
              : `Cihaz Boyut (W/L) Uyumsuzluğu: ${rd.id} ↔ ${lm.id}`,
          message:
            lang === 'en'
              ? `Schematic ${rd.id} expects W/L = ${rd.wUm.toFixed(2)}µm / ${rd.lUm.toFixed(2)}µm, but Layout ${lm.id} has ${lm.wUm.toFixed(2)}µm / ${lm.lUm.toFixed(2)}µm.`
              : `Şemada ${rd.id} için W/L = ${rd.wUm.toFixed(2)}µm / ${rd.lUm.toFixed(2)}µm bekleniyor, ancak Layout ${lm.id} ölçüsü ${lm.wUm.toFixed(2)}µm / ${lm.lUm.toFixed(2)}µm.`,
          highlightMosfetId: lm.primaryMosfet.id,
        });
      }
    }
  });

  // Pass B: Unmatched devices — try matching by same type & highest pin overlap to give crystal-clear diagnostics!
  refDevices.forEach((rd, rIdx) => {
    if (matchedRefIndices.has(rIdx)) return;
    const rg = mapRefNet(rd.gateNet);
    const rs = mapRefNet(rd.sourceNet);
    const rdNet = mapRefNet(rd.drainNet);

    let bestIdx = -1;
    let bestScore = 0;
    foldedLayout.forEach((lm, lIdx) => {
      if (matchedLayIndices.has(lIdx)) return;
      if (lm.type !== rd.type) return;
      let score = 1;
      if (lm.gateNet === rg) score += 3;
      if (lm.sourceNet === rs || lm.sourceNet === rdNet) score += 2;
      if (lm.drainNet === rs || lm.drainNet === rdNet) score += 2;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = lIdx;
      }
    });

    if (bestIdx >= 0) {
      matchedRefIndices.add(rIdx);
      matchedLayIndices.add(bestIdx);
      const lm = foldedLayout[bestIdx];
      matchedPairs.push({
        ref: rd,
        layout: lm,
        wMatch: withinTol(rd.wUm, lm.wUm),
        lMatch: withinTol(rd.lUm, lm.lUm),
        pinMatch: false,
      });

      const diffs: string[] = [];
      if (lm.gateNet !== rg) {
        diffs.push(`Gate: ${rd.gateNet} ≠ ${lm.gateNet}`);
      }
      if (!sdMatch(rs, rdNet, lm.sourceNet, lm.drainNet)) {
        diffs.push(`S/D: {${rd.sourceNet}, ${rd.drainNet}} ≠ {${lm.sourceNet}, ${lm.drainNet}}`);
      }

      issues.push({
        id: `LVS-${issueIdx++}`,
        severity: 'error',
        code: 'PIN_MISMATCH',
        title:
          lang === 'en'
            ? `Pin / Connectivity Mismatch: ${rd.id} ↔ ${lm.id}`
            : `Pin / Bağlantı Hatası: ${rd.id} ↔ ${lm.id}`,
        message:
          lang === 'en'
            ? `${rd.id} (${rd.type.toUpperCase()}) differs on ${diffs.join(' • ')}`
            : `${rd.id} (${rd.type.toUpperCase()}) bağlantı farkı: ${diffs.join(' • ')}`,
        highlightMosfetId: lm.primaryMosfet.id,
      });
    } else {
      issues.push({
        id: `LVS-${issueIdx++}`,
        severity: 'error',
        code: 'MISSING_DEVICE',
        title:
          lang === 'en'
            ? `Missing Device in Layout: ${rd.id} (${rd.type.toUpperCase()})`
            : `Layout’ta Eksik Transistör: ${rd.id} (${rd.type.toUpperCase()})`,
        message:
          lang === 'en'
            ? `Schematic requires ${rd.id} (${rd.type.toUpperCase()} W=${rd.wUm.toFixed(2)}µm, G=${rd.gateNet}, D=${rd.drainNet}, S=${rd.sourceNet}) which was not found in the layout.`
            : `Şemadaki ${rd.id} (${rd.type.toUpperCase()} G=${rd.gateNet}, D=${rd.drainNet}, S=${rd.sourceNet}) transistörü çizimde bulunamadı.`,
      });
    }
  });

  // Pass C: Extra unmatched layout devices
  foldedLayout.forEach((lm, lIdx) => {
    if (matchedLayIndices.has(lIdx)) return;
    issues.push({
      id: `LVS-${issueIdx++}`,
      severity: 'error',
      code: 'EXTRA_DEVICE',
      title:
        lang === 'en'
          ? `Extra Unmatched Device in Layout: ${lm.id}`
          : `Layout’ta Fazla / Eşleşmeyen Cihaz: ${lm.id}`,
      message:
        lang === 'en'
          ? `Layout contains extra ${lm.type.toUpperCase()} ${lm.id} (G=${lm.gateNet}, D=${lm.drainNet}, S=${lm.sourceNet}) not present in the reference schematic.`
          : `Çizimde referans şemada olmayan fazladan ${lm.type.toUpperCase()} ${lm.id} (G=${lm.gateNet}, D=${lm.drainNet}, S=${lm.sourceNet}) bulunuyor.`,
      highlightMosfetId: lm.primaryMosfet.id,
    });
  });

  // 3. Detect Net Shorts & Opens across matched pairs
  const refNetToObservedLay = new Map<string, Set<string>>();
  const layNetToObservedRef = new Map<string, Set<string>>();
  const recordObs = (rn: string, ln: string) => {
    if (!refNetToObservedLay.has(rn)) refNetToObservedLay.set(rn, new Set());
    refNetToObservedLay.get(rn)!.add(ln);
    if (!layNetToObservedRef.has(ln)) layNetToObservedRef.set(ln, new Set());
    layNetToObservedRef.get(ln)!.add(rn);
  };

  for (const mp of matchedPairs) {
    recordObs(mp.ref.gateNet, mp.layout.gateNet);
    if (
      mapRefNet(mp.ref.sourceNet) === mp.layout.drainNet &&
      mapRefNet(mp.ref.drainNet) === mp.layout.sourceNet
    ) {
      recordObs(mp.ref.sourceNet, mp.layout.drainNet);
      recordObs(mp.ref.drainNet, mp.layout.sourceNet);
    } else {
      recordObs(mp.ref.sourceNet, mp.layout.sourceNet);
      recordObs(mp.ref.drainNet, mp.layout.drainNet);
    }
  }

  const splitNets = extraction.splitNets ?? [];
  const shortedLabels = extraction.shortedLabels ?? [];
  const splitByNormLabel = new Map(
    splitNets.map((sn) => [normalizeLvsNetName(sn.label), sn])
  );
  const shortedNormLabels = new Set<string>();

  // 3A. Physical Shorted Pin Labels (Multiple Distinct Labels on Same Conductor) — ALWAYS a hard LVS SHORT error!
  for (const sh of shortedLabels) {
    const pairStr = sh.labels.join(' ↔ ');
    const listStr = sh.labels.join(', ');
    for (const lbl of sh.labels) {
      shortedNormLabels.add(normalizeLvsNetName(lbl));
    }
    shortedNormLabels.add(normalizeLvsNetName(sh.netName));
    issues.push({
      id: `LVS-${issueIdx++}`,
      severity: 'error',
      code: 'NET_SHORT',
      title:
        lang === 'en'
          ? `Shorted Pin Labels on Net "${sh.netName}": ${pairStr}`
          : `Kısa Devre Pin Etiketleri ("${sh.netName}"): ${pairStr}`,
      message:
        lang === 'en'
          ? `Distinct port/pin labels (${listStr}) are physically shorted onto the same continuous conductor ("${sh.netName}"). Remove/rename the conflicting pin label or cut the metal path between them.`
          : `Farklı port/pin etiketleri (${listStr}) fiziksel olarak birleşik aynı iletken üzerinde ("${sh.netName}") kısa devre olmuş. Çakışan pin etiketini silin/yeniden adlandırın ya da aradaki metal bağlantıyı kesin.`,
      highlightNetName: sh.netName,
    });
  }

  // 3B. Physical Split-Net (Duplicated Label on Unconnected Islands) — ALWAYS a hard LVS OPEN error!
  for (const sn of splitNets) {
    const names = sn.islands.map((i) => i.netName).join(', ');
    issues.push({
      id: `LVS-${issueIdx++}`,
      severity: 'error',
      code: 'NET_OPEN',
      title:
        lang === 'en'
          ? `Open (Split) Net Label "${sn.label}" (${sn.islands.length} disconnected islands)`
          : `Kopuk (Bölünmüş) Etiket Düğümü "${sn.label}" (${sn.islands.length} ayrı ada)`,
      message:
        lang === 'en'
          ? `Label "${sn.label}" sits on ${sn.islands.length} physically unconnected islands (${names}). Route metal/via to merge them, or rename each port uniquely (e.g. ${sn.label}_1, ${sn.label}_2…).`
          : `"${sn.label}" etiketi fiziksel olarak birbirine değmeyen ${sn.islands.length} ayrı adada bulunuyor (${names}). Birleştirmek için metal/via yolu çizin ya da her porta farklı ad verin (örn. ${sn.label}_1, ${sn.label}_2…).`,
      highlightNetName: sn.islands[1]?.netName ?? sn.islands[0]?.netName,
    });
  }

  const netSummaries: LvsNetSummary[] = [];
  for (const rn of Array.from(refNetNames).sort()) {
    const splitMatch = splitByNormLabel.get(rn);
    const obsLay = Array.from(refNetToObservedLay.get(rn) || []);
    let status: LvsNetSummary['status'] = 'unmapped';
    if (splitMatch && splitMatch.islands.length > 1) {
      status = 'open';
      netSummaries.push({
        refNet: rn,
        layoutNets: splitMatch.islands.map((i) => i.netName),
        status,
      });
      continue;
    }
    if (obsLay.length === 1) {
      const sharedWith = Array.from(layNetToObservedRef.get(obsLay[0]) || []);
      status = sharedWith.length > 1 || shortedNormLabels.has(rn) ? 'short' : 'matched';
    } else if (obsLay.length > 1) {
      status = 'open';
      issues.push({
        id: `LVS-${issueIdx++}`,
        severity: 'error',
        code: 'NET_OPEN',
        title:
          lang === 'en'
            ? `Open (Split) Net: ${rn}`
            : `Açık Devre (Bölünmüş) Düğüm: ${rn}`,
        message:
          lang === 'en'
            ? `Schematic net "${rn}" is split across ${obsLay.length} disconnected layout nets: ${obsLay.join(', ')}. Route them together!`
            : `Şemadaki "${rn}" düğümü çizimde ${obsLay.length} ayrı düğüme bölünmüş: ${obsLay.join(', ')}. Bunları iletkenle birleştirin!`,
        highlightNetName: obsLay[0],
      });
    }
    netSummaries.push({ refNet: rn, layoutNets: obsLay, status });
  }

  for (const [ln, refSet] of layNetToObservedRef.entries()) {
    if (refSet.size > 1) {
      const shorted = Array.from(refSet).join(' & ');
      issues.push({
        id: `LVS-${issueIdx++}`,
        severity: 'error',
        code: 'NET_SHORT',
        title:
          lang === 'en'
            ? `Short Circuit Detected on Layout Net "${ln}"!`
            : `Kısa Devre Algılandı: Layout Düğümü "${ln}"!`,
        message:
          lang === 'en'
            ? `Distinct schematic nets (${shorted}) are shorted together onto layout net "${ln}".`
            : `Şemada ayrı olması gereken (${shorted}) düğümleri çizimde "${ln}" üzerinde kısa devre olmuş.`,
        highlightNetName: ln,
      });
    }
  }

  // 4. Verify Schematic Passive Devices (Resistors & Capacitors) existence & physical wiring!
  let matchedPassiveCount = 0;
  if (refPassives.length > 0) {
    // Count how many schematic terminals connect to each net (across MOS + R/C)
    const schNetDegree = new Map<string, number>();
    const bumpSch = (n: string) => {
      if (!n || n === 'NC') return;
      schNetDegree.set(n, (schNetDegree.get(n) ?? 0) + 1);
    };
    for (const d of refDevices) {
      bumpSch(d.gateNet);
      bumpSch(d.sourceNet);
      bumpSch(d.drainNet);
    }
    for (const p of refPassives) {
      bumpSch(p.nodeA);
      bumpSch(p.nodeB);
    }

    // Build expected layout net name for each schematic net (from mapped MOS nets or labeled layout nets)
    const labeledLayoutNetNames = new Set<string>();
    for (const n of extraction.nets) {
      if (n.isLabeled && !n.name.includes(':')) {
        labeledLayoutNetNames.add(normalizeLvsNetName(n.name));
      }
    }

    const passiveMatches = findLayoutPassiveMatches(refPassives, boxes, labels, extraction);

    // Map each schematic net shared by passives to observed physical layout net IDs
    const passiveNetObs = new Map<string, Set<string>>();
    for (const pm of passiveMatches) {
      if (!pm.found) {
        issues.push({
          id: `LVS-${issueIdx++}`,
          severity: 'error',
          code: 'MISSING_DEVICE',
          title:
            lang === 'en'
              ? `Missing Passive in Layout: ${pm.ref.id} (${pm.ref.value})`
              : `Layout’ta Eksik Pasif Eleman: ${pm.ref.id} (${pm.ref.value})`,
          message:
            lang === 'en'
              ? `Schematic requires ${pm.ref.kind === 'res' ? 'Resistor' : 'Capacitor'} ${pm.ref.id} (${pm.ref.value}) between ${pm.ref.nodeA} and ${pm.ref.nodeB}, not found in layout.`
              : `Şemadaki ${pm.ref.id} (${pm.ref.value}, ${pm.ref.nodeA}–${pm.ref.nodeB}) elemanı Layout’ta bulunamadı.`,
        });
        continue;
      }

      let pasOk = true;
      const checkTerminal = (
        refNet: string,
        pin: LayoutPassiveMatch['pinA'],
        termLabel: string
      ) => {
        if (!refNet || refNet === 'NC') return;
        const deg = schNetDegree.get(refNet) ?? 1;
        const isNamedTarget =
          refNet === 'VDD' ||
          refNet === 'GND' ||
          labeledLayoutNetNames.has(refNet) ||
          refNetToObservedLay.has(refNet);

        if (!pin) {
          pasOk = false;
          return;
        }
        if (deg >= 2 || isNamedTarget) {
          // Determine expected layout net name for this schematic net
          const mappedLay = mapRefNet(refNet);
          const obsFromMos = refNetToObservedLay.get(refNet);
          const expectedLay =
            obsFromMos && obsFromMos.size === 1 ? Array.from(obsFromMos)[0] : mappedLay;

          // If expected net exists on layout (from MOSFETs or port labels), pin MUST physically sit on it!
          if (
            (isNamedTarget || (obsFromMos && obsFromMos.size > 0)) &&
            pin.layoutNetName !== expectedLay
          ) {
            pasOk = false;
            issues.push({
              id: `LVS-${issueIdx++}`,
              severity: 'error',
              code: 'NET_OPEN',
              title:
                lang === 'en'
                  ? `Unconnected Passive Pin: ${pm.ref.id}.${termLabel} → ${refNet}`
                  : `Bağlanmamış Pasif Ucu: ${pm.ref.id}.${termLabel} → ${refNet}`,
              message:
                lang === 'en'
                  ? `${pm.ref.id} pin ${termLabel} must be physically wired to net "${refNet}" (currently open on "${pin.layoutNetName}"). Follow the Ratsnest flyline with Wire (W).`
                  : `${pm.ref.id} elemanının ${termLabel} ucu fiziksel olarak "${refNet}" düğümüne bağlanmalı (şu an "${pin.layoutNetName}" üzerinde kopuk). Yol (W) ile kılavuz çizgisini takip edin.`,
              highlightNetName: refNet,
            });
          } else if (deg >= 2) {
            // Pure passive-to-passive shared internal net (e.g. R1 & R2 tied on N1): track distinct physical netIds
            if (!passiveNetObs.has(refNet)) passiveNetObs.set(refNet, new Set());
            passiveNetObs.get(refNet)!.add(pin.layoutNetId);
          }
        }
      };

      checkTerminal(pm.ref.nodeA, pm.pinA, '1');
      checkTerminal(pm.ref.nodeB, pm.pinB, '2');
      if (pasOk) matchedPassiveCount++;
    }

    // Check if any passive-to-passive internal shared net is split across multiple disconnected layout nets!
    for (const [rn, netIdSet] of passiveNetObs.entries()) {
      if (netIdSet.size > 1) {
        issues.push({
          id: `LVS-${issueIdx++}`,
          severity: 'error',
          code: 'NET_OPEN',
          title:
            lang === 'en'
              ? `Open Passive Net "${rn}" (${netIdSet.size} disconnected terminals)`
              : `Kopuk Pasif Bağlantı "${rn}" (${netIdSet.size} ayrı uç)`,
          message:
            lang === 'en'
              ? `Schematic connects multiple passive pins on net "${rn}", but they are not physically wired together in the layout.`
              : `Şemada "${rn}" düğümünde birleşen pasif uçlar Layout’ta fiziksel olarak birbirine bağlanmamış.`,
        });
      }
    }
  }

  const hasErrors = issues.some((i) => i.severity === 'error');
  const exactPinMatched = matchedPairs.filter((p) => p.pinMatch).length;
  const totalRefDevices = refDevices.length + refPassives.length;
  const totalMatched = exactPinMatched + matchedPassiveCount;
  const pass =
    !hasErrors &&
    exactPinMatched === refDevices.length &&
    foldedLayout.length === refDevices.length &&
    matchedPassiveCount === refPassives.length;

  return {
    status: pass ? 'pass' : 'fail',
    refDeviceCount: totalRefDevices,
    layoutRawDeviceCount: extraction.mosfets.length + refPassives.filter((p) =>
      boxes.some((b) => b.groupName?.trim().toUpperCase().startsWith(p.id.trim().toUpperCase()))
    ).length,
    layoutFoldedDeviceCount: foldedLayout.length + matchedPassiveCount,
    matchedCount: totalMatched,
    matchedPairs,
    issues,
    netSummaries,
  };
}

/**
 * Schematic-Driven Layout (SDL — "Generate All From Source"):
 * Automatically generates DRC-clean MOSFET PCells from a parsed SPICE netlist,
 * placing PMOS devices in an upper row and NMOS devices in a lower row with clean
 * VDD/GND supply buses + N-Tap/P-Tap ties.
 *
 * When `autoRoute = true`, also runs a collision-free Multi-Layer Channel Auto-Router
 * (Metal 1 + Via1 + Metal 2 + Metal 3 overpass) that routes every net to LVS CLEAN!
 */
export function generateSdlLayoutFromNetlist(
  refDevices: RefMosfet[],
  tech: TechFile,
  autoRoute = false,
  refPassives: RefPassive[] = []
): {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  placedCount: number;
  passiveCount: number;
  routedNets: number;
} {
  if (refDevices.length === 0 && refPassives.length === 0) {
    return { boxes: [], labels: [], placedCount: 0, passiveCount: 0, routedNets: 0 };
  }

  // Helper: synthesize physically accurate PDK Serpentine Resistors & MIM/MOM Capacitors!
  const appendPhysicalPassives = (
    targetBoxes: LayoutBox[],
    targetLabels: LayoutLabel[],
    startX: number,
    baseY: number
  ): number => {
    if (refPassives.length === 0) return 0;
    let curX = startX;
    const ts = Date.now().toString(36);

    refPassives.forEach((pas, idx) => {
      let pcell;
      let gName = `${pas.id} (${pas.value})`;

      if (pas.kind === 'res') {
        const targetOhms = parseSpiceEngValue(pas.value, 10000);
        const model = pickDefaultResistorModel(targetOhms, tech, pas.modelName);
        const solved = solveResistorGeometry(targetOhms, model, tech);
        pcell = generatePolyResPCell(
          {
            kind: 'poly_res',
            strips: solved.strips,
            stripLengthLambda: solved.stripLengthLambda,
            stripWidthLambda: solved.stripWidthLambda,
            dummyStrips: false,
            sheetResOverrideOhmPerSq: model.sheetResOhmPerSq,
            contactResOhm: model.contactResOhm,
            pdkModelName: model.pdkModelName,
          },
          tech
        );
        const actualTxt =
          solved.actualOhms >= 1000
            ? `${(solved.actualOhms / 1000).toFixed(2)}kΩ`
            : `${Math.round(solved.actualOhms)}Ω`;
        gName = `${pas.id} [${model.pdkModelName}] ${actualTxt}`;
      } else {
        const targetF = parseSpiceEngValue(pas.value, 50e-15);
        const targetFf = targetF > 1e-6 ? targetF : targetF * 1e15;
        const model = pickDefaultCapacitorModel(tech, pas.modelName);
        const solved = solveCapacitorGeometry(targetFf, model, tech);
        if (solved.topology === 'mim') {
          pcell = generateMimCapPCell(
            {
              kind: 'mim_cap',
              widthLambda: solved.widthLambda ?? 20,
              lengthLambda: solved.lengthLambda ?? 20,
              areaCapFfPerUm2: model.areaCapFfPerUm2,
              perimCapFfPerUm: model.perimCapFfPerUm,
              pdkModelName: model.pdkModelName,
            },
            tech
          );
        } else {
          pcell = generateMomCapPCell(
            {
              kind: 'mom_cap',
              fingers: solved.fingers ?? 6,
              fingerLengthLambda: solved.fingerLengthLambda ?? 16,
              metalLevels: (solved.metalLevels ?? 2) as 1 | 2 | 3,
            },
            tech
          );
        }
        gName = `${pas.id} [${model.pdkModelName}] ${solved.actualFf}fF`;
      }

      let pMinX = Infinity,
        pMinY = Infinity,
        pMaxX = -Infinity;
      for (const b of pcell.cell.boxes) {
        pMinX = Math.min(pMinX, b.x1, b.x2);
        pMinY = Math.min(pMinY, b.y1, b.y2);
        pMaxX = Math.max(pMaxX, b.x1, b.x2);
      }
      const dx = curX - pMinX;
      const dy = baseY - pMinY;
      const gid = `sdl-pas-${pas.id}-${ts}-${idx}`;

      pcell.cell.boxes.forEach((b, bi) => {
        targetBoxes.push({
          ...b,
          id: `${gid}-b${bi}`,
          x1: b.x1 + dx,
          y1: b.y1 + dy,
          x2: b.x2 + dx,
          y2: b.y2 + dy,
          groupId: gid,
          groupName: gName,
        });
      });

      pcell.cell.labels.forEach((l, li) => {
        const isFirstTerm = l.text === 'R_IN' || l.text === 'CP' || li === 0;
        const termNet = isFirstTerm ? pas.nodeA : pas.nodeB;
        const lblText =
          termNet && termNet !== 'NC'
            ? `${pas.id}:${termNet}`
            : `${pas.id}:${isFirstTerm ? '1' : '2'}`;
        targetLabels.push({
          ...l,
          id: `${gid}-l${li}`,
          x: l.x + dx,
          y: l.y + dy,
          text: lblText,
          groupId: gid,
          groupName: gName,
        });
      });

      curX += Math.max(18, pMaxX - pMinX) + 16;
    });

    return refPassives.length;
  };

  // Pure passive schematic (e.g., 2 resistors / RC filter with 0 MOSFETs) -> place directly!
  if (refDevices.length === 0 && refPassives.length > 0) {
    const outBoxes: LayoutBox[] = [];
    const outLabels: LayoutLabel[] = [];
    const placedPas = appendPhysicalPassives(outBoxes, outLabels, 10, 14);
    return {
      boxes: outBoxes,
      labels: outLabels,
      placedCount: 0,
      passiveCount: placedPas,
      routedNets: 0,
    };
  }

  const pmosList = refDevices.filter((d) => d.type === 'pmos');
  const nmosList = refDevices.filter((d) => d.type === 'nmos');

  // Collect all unique non-supply signal nets to size the middle routing channel cleanly
  const signalNetSet = new Set<string>();
  for (const d of refDevices) {
    for (const nn of [d.gateNet, d.sourceNet, d.drainNet]) {
      if (nn !== 'VDD' && nn !== 'GND') signalNetSet.add(nn);
    }
  }
  const signalNets = Array.from(signalNetSet).sort();

  const outBoxes: LayoutBox[] = [];
  const outLabels: LayoutLabel[] = [];

  interface PlacedPin {
    devId: string;
    role: 'G' | 'S' | 'D';
    netName: string;
    x: number;
    y: number;
    row: 'nmos' | 'pmos';
  }
  const placedPins: PlacedPin[] = [];

  const gapX = 14;
  const placeRow = (devs: RefMosfet[], baseY: number, startX: number, rowTag: 'nmos' | 'pmos') => {
    let curX = startX;
    let maxH = 0;

    devs.forEach((dev, idx) => {
      const fingers = dev.wLambda > 16 ? Math.min(8, Math.ceil(dev.wLambda / 12)) : 1;
      const wPerF = Math.max(4, Math.round(dev.wLambda / fingers));
      const pcell = generateMosfetPCell(
        {
          kind: 'mosfet',
          mosType: dev.type,
          wPerFingerLambda: wPerF,
          lLambda: Math.max(2, dev.lLambda),
          fingers,
          dummyGates: false,
          routeSdMetal: fingers > 1,
          guardRing: false,
          instanceTag: dev.id,
          gateLabel: '__G__',
          drainLabel: '__D__',
          sourceLabel: '__S__',
        },
        tech
      );

      const gid = `sdl-${dev.id}-${Date.now().toString(36)}-${idx}`;
      for (const b of pcell.cell.boxes) {
        outBoxes.push({
          ...b,
          id: `${gid}-${b.id}`,
          x1: b.x1 + curX,
          x2: b.x2 + curX,
          y1: b.y1 + baseY,
          y2: b.y2 + baseY,
          groupId: gid,
          groupName: dev.id,
        });
      }

      // Extract exact Metal 1 pin coordinates from temporary __G__/__S__/__D__ markers
      for (const lbl of pcell.cell.labels) {
        const px = lbl.x + curX;
        const py = lbl.y + baseY;
        if (lbl.text === '__G__') {
          placedPins.push({ devId: dev.id, role: 'G', netName: dev.gateNet, x: px, y: py, row: rowTag });
        } else if (lbl.text === '__S__') {
          placedPins.push({ devId: dev.id, role: 'S', netName: dev.sourceNet, x: px, y: py, row: rowTag });
        } else if (lbl.text === '__D__') {
          placedPins.push({ devId: dev.id, role: 'D', netName: dev.drainNet, x: px, y: py, row: rowTag });
        }
      }

      curX += pcell.widthLambda + gapX;
      maxH = Math.max(maxH, pcell.heightLambda);
    });

    return { totalW: Math.max(28, curX - gapX + 8), maxH };
  };

  const nBaseY = 14;
  const nRow = placeRow(nmosList, nBaseY, 6, 'nmos');
  const channelStartY = nBaseY + (nRow.maxH > 0 ? nRow.maxH + 10 : 12);
  const trackPitch = 9;
  const channelH = Math.max(22, signalNets.length * trackPitch + 12);
  const pBaseY = channelStartY + channelH;
  // Align PMOS and NMOS rows cleanly on X so co-linear same-net pins share straight vertical trunks!
  const pStartX = 6;
  const pRow = placeRow(pmosList, pBaseY, pStartX, 'pmos');
  const railW = Math.max(nRow.totalW, pRow.totalW, 38);

  const topRailY = pBaseY + (pRow.maxH > 0 ? pRow.maxH + 10 : 24);
  const botRailY = 2;

  // Top VDD Metal1 supply rail + N-Tap well tie (inside unified N-Well when PMOS present)
  outBoxes.push({
    id: `sdl-rail-vdd`,
    layer: 'metal1',
    x1: 0,
    y1: topRailY,
    x2: railW,
    y2: topRailY + 4,
  });
  outBoxes.push({
    id: `sdl-ntap-rail`,
    layer: 'ntap',
    x1: 2,
    y1: topRailY,
    x2: 6,
    y2: topRailY + 4,
  });
  outBoxes.push({
    id: `sdl-ntap-cont`,
    layer: 'contact',
    x1: 3,
    y1: topRailY + 1,
    x2: 5,
    y2: topRailY + 3,
  });
  if (pmosList.length > 0) {
    // Extend N-Well smoothly across PMOS row and up to encompass the N-Tap VDD tie!
    outBoxes.push({
      id: `sdl-nwell-unified`,
      layer: 'nwell',
      x1: 0,
      y1: pBaseY - 2,
      x2: railW,
      y2: topRailY + 6,
    });
  }
  outLabels.push({
    id: `sdl-lbl-vdd`,
    layer: 'metal1',
    x: 4,
    y: topRailY + 2,
    text: 'VDD',
  });

  // Bottom GND Metal1 supply rail + P-Tap substrate tie
  outBoxes.push({
    id: `sdl-rail-gnd`,
    layer: 'metal1',
    x1: 0,
    y1: botRailY,
    x2: railW,
    y2: botRailY + 4,
  });
  outBoxes.push({
    id: `sdl-ptap-rail`,
    layer: 'ptap',
    x1: 2,
    y1: botRailY,
    x2: 6,
    y2: botRailY + 4,
  });
  outBoxes.push({
    id: `sdl-ptap-cont`,
    layer: 'contact',
    x1: 3,
    y1: botRailY + 1,
    x2: 5,
    y2: botRailY + 3,
  });
  outLabels.push({
    id: `sdl-lbl-gnd`,
    layer: 'metal1',
    x: 4,
    y: botRailY + 2,
    text: 'GND',
  });

  let routedNets = 0;

  if (autoRoute) {
    let rIdx = 0;
    const addRouteBox = (layer: LayoutBox['layer'], x1: number, y1: number, x2: number, y2: number) => {
      outBoxes.push({
        id: `sdl-rt-${rIdx++}`,
        layer,
        x1: Math.round(Math.min(x1, x2)),
        y1: Math.round(Math.min(y1, y2)),
        x2: Math.round(Math.max(x1, x2)),
        y2: Math.round(Math.max(y1, y2)),
      });
    };

    const m1MinSp = tech.layers.metal1?.minSpacingLambda ?? 3;
    const m2MinSp = tech.layers.metal2?.minSpacingLambda ?? 4;
    const m3MinSp = tech.layers.metal3?.minSpacingLambda ?? 4;
    const v1MinSp = tech.layers.via1?.minSpacingLambda ?? 3;
    const v2MinSp = tech.layers.via2?.minSpacingLambda ?? 3;

    interface TrackedRect {
      x1: number;
      x2: number;
      y1: number;
      y2: number;
      net: string;
    }

    // Track all routed M1/M2/M3 and Via1/Via2 geometries for lithography-exact DRC spacing
    const m1Trunks: TrackedRect[] = [
      { x1: 0, x2: railW, y1: topRailY, y2: topRailY + 4, net: 'VDD' },
      { x1: 0, x2: railW, y1: botRailY, y2: botRailY + 4, net: 'GND' },
    ];
    const m2Boxes: TrackedRect[] = [];
    const m3Trunks: TrackedRect[] = [];
    const via1Cuts: Array<{ cx: number; cy: number; net: string }> = [];
    const via2Cuts: Array<{ cx: number; cy: number; net: string }> = [];

    const hasViaConflict = (
      cuts: Array<{ cx: number; cy: number; net: string }>,
      cx: number,
      cy: number,
      minSpace: number
    ) =>
      cuts.some((v) => {
        if (v.cx === cx && v.cy === cy) return false; // exact duplicate is deduplicated
        const dx = Math.max(0, Math.abs(v.cx - cx) - 2);
        const dy = Math.max(0, Math.abs(v.cy - cy) - 2);
        return Math.hypot(dx, dy) < minSpace;
      });

    const hasNearbySameNetVia = (
      cuts: Array<{ cx: number; cy: number; net: string }>,
      cx: number,
      cy: number,
      net: string
    ) => cuts.some((v) => v.net === net && Math.abs(v.cx - cx) <= 4 && Math.abs(v.cy - cy) <= 4);

    // Seed with existing M1 device shapes (tagged with their owning pin net)
    const deviceM1Boxes: TrackedRect[] = outBoxes
      .filter((b) => b.layer === 'metal1' && b.groupId)
      .map((b) => {
        const cx = (b.x1 + b.x2) / 2;
        const cy = (b.y1 + b.y2) / 2;
        let ownerNet = '__DEV__';
        let bestD = Infinity;
        for (const p of placedPins) {
          const d = Math.hypot(p.x - cx, p.y - cy);
          if (d < bestD) {
            bestD = d;
            ownerNet = p.netName;
          }
        }
        return { x1: b.x1, x2: b.x2, y1: b.y1, y2: b.y2, net: ownerNet };
      });

    // Photolithography-exact spacing check:
    // - Different net: must maintain >= minSpace (never touch/overlap or approach < minSpace)
    // - Same net: may touch/overlap cleanly (merged polygon) OR stay >= minSpace apart (never 1..2λ sliver gap!)
    const hasDrcConflict = (
      list: TrackedRect[],
      rx1: number,
      ry1: number,
      rx2: number,
      ry2: number,
      net: string,
      minSpace: number
    ) =>
      list.some((t) => {
        const dx = Math.max(0, t.x1 - rx2, rx1 - t.x2);
        const dy = Math.max(0, t.y1 - ry2, ry1 - t.y2);
        const touchingOrOverlapping = dx === 0 && dy === 0;
        const dist = Math.hypot(dx, dy);
        if (t.net !== net) {
          return dist < minSpace;
        }
        return !touchingOrOverlapping && dist < minSpace;
      });

    const addTrackedViaStack = (cx: number, cy: number, net: string, toM3: boolean) => {
      addRouteBox('metal1', cx - 2, cy - 2, cx + 2, cy + 2);
      m1Trunks.push({ x1: cx - 2, x2: cx + 2, y1: cy - 2, y2: cy + 2, net });
      addRouteBox('metal2', cx - 2, cy - 2, cx + 2, cy + 2);
      m2Boxes.push({ x1: cx - 2, x2: cx + 2, y1: cy - 2, y2: cy + 2, net });
      // Only place a Via1 cut if there isn't already an exact or pad-touching same-net Via1 right here
      if (!hasNearbySameNetVia(via1Cuts, cx, cy, net)) {
        addRouteBox('via1', cx - 1, cy - 1, cx + 1, cy + 1);
        via1Cuts.push({ cx, cy, net });
      }
      if (toM3) {
        addRouteBox('metal3', cx - 2, cy - 2, cx + 2, cy + 2);
        m3Trunks.push({ x1: cx - 2, x2: cx + 2, y1: cy - 2, y2: cy + 2, net });
        if (!hasNearbySameNetVia(via2Cuts, cx, cy, net)) {
          addRouteBox('via2', cx - 1, cy - 1, cx + 1, cy + 1);
          via2Cuts.push({ cx, cy, net });
        }
      }
    };

    const routeVerticalPinToY = (
      pin: PlacedPin,
      targetY: number,
      targetLayer: 'metal1' | 'metal2'
    ): number => {
      const yLo = Math.min(pin.y, targetY);
      const yHi = Math.max(pin.y, targetY);
      const ry1 = yLo - 2;
      const ry2 = yHi + 2;
      const x1 = pin.x - 2;
      const x2 = pin.x + 2;

      const needsNewVia1AtTarget =
        targetLayer === 'metal2' && !hasNearbySameNetVia(via1Cuts, pin.x, targetY, pin.netName);

      const blockedOnM1 =
        hasDrcConflict(m1Trunks, x1, ry1, x2, ry2, pin.netName, m1MinSp) ||
        hasDrcConflict(deviceM1Boxes, x1, ry1, x2, ry2, pin.netName, m1MinSp) ||
        (targetLayer === 'metal2' &&
          hasDrcConflict(m2Boxes, pin.x - 2, targetY - 2, pin.x + 2, targetY + 2, pin.netName, m2MinSp)) ||
        (needsNewVia1AtTarget && hasViaConflict(via1Cuts, pin.x, targetY, v1MinSp));

      if (!blockedOnM1) {
        addRouteBox('metal1', x1, ry1, x2, ry2);
        m1Trunks.push({ x1, x2, y1: ry1, y2: ry2, net: pin.netName });
        if (targetLayer === 'metal2') {
          addTrackedViaStack(pin.x, targetY, pin.netName, false);
        }
        return pin.x;
      }

      // Collision-free Metal 3 overpass cleanly jumping over M1 & M2!
      // Search candidate X offsets (0, +8, -8, +16, -16...) that are DRC-clean on M3, M2, M1 & Vias
      const candidateOffsets = [0, 8, -8, 16, -16, 24, -24, 32, -32];
      let rx = pin.x;
      for (const off of candidateOffsets) {
        const cx = pin.x + off;
        const m3Ok = !hasDrcConflict(m3Trunks, cx - 2, ry1, cx + 2, ry2, pin.netName, m3MinSp);
        const m2StartOk = !hasDrcConflict(m2Boxes, cx - 2, pin.y - 2, cx + 2, pin.y + 2, pin.netName, m2MinSp);
        const m2EndOk = !hasDrcConflict(m2Boxes, cx - 2, targetY - 2, cx + 2, targetY + 2, pin.netName, m2MinSp);
        const v1StartOk =
          hasNearbySameNetVia(via1Cuts, cx, pin.y, pin.netName) ||
          !hasViaConflict(via1Cuts, cx, pin.y, v1MinSp);
        const v2StartOk =
          hasNearbySameNetVia(via2Cuts, cx, pin.y, pin.netName) ||
          !hasViaConflict(via2Cuts, cx, pin.y, v2MinSp);
        const v2EndOk =
          hasNearbySameNetVia(via2Cuts, cx, targetY, pin.netName) ||
          !hasViaConflict(via2Cuts, cx, targetY, v2MinSp);
        const v1EndOk =
          targetLayer === 'metal2' ||
          hasNearbySameNetVia(via1Cuts, cx, targetY, pin.netName) ||
          !hasViaConflict(via1Cuts, cx, targetY, v1MinSp);
        const jogX1 = Math.min(pin.x, cx) - 2;
        const jogX2 = Math.max(pin.x, cx) + 2;
        const m1JogOk =
          off === 0 ||
          (!hasDrcConflict(m1Trunks, jogX1, pin.y - 2, jogX2, pin.y + 2, pin.netName, m1MinSp) &&
            !hasDrcConflict(deviceM1Boxes, jogX1, pin.y - 2, jogX2, pin.y + 2, pin.netName, m1MinSp));
        const m1EndOk =
          targetLayer === 'metal2' ||
          !hasDrcConflict(m1Trunks, cx - 2, targetY - 2, cx + 2, targetY + 2, pin.netName, m1MinSp);
        if (m3Ok && m2StartOk && m2EndOk && v1StartOk && v2StartOk && v2EndOk && v1EndOk && m1JogOk && m1EndOk) {
          rx = cx;
          break;
        }
      }

      if (rx !== pin.x) {
        const jx1 = Math.min(pin.x, rx) - 2;
        const jx2 = Math.max(pin.x, rx) + 2;
        addRouteBox('metal1', jx1, pin.y - 2, jx2, pin.y + 2);
        m1Trunks.push({ x1: jx1, x2: jx2, y1: pin.y - 2, y2: pin.y + 2, net: pin.netName });
      }
      addTrackedViaStack(rx, pin.y, pin.netName, true);
      addRouteBox('metal3', rx - 2, ry1, rx + 2, ry2);
      m3Trunks.push({ x1: rx - 2, x2: rx + 2, y1: ry1, y2: ry2, net: pin.netName });
      if (targetLayer === 'metal2') {
        // Drop Via2 down from M3 onto the M2 horizontal channel track!
        addRouteBox('metal2', rx - 2, targetY - 2, rx + 2, targetY + 2);
        m2Boxes.push({ x1: rx - 2, x2: rx + 2, y1: targetY - 2, y2: targetY + 2, net: pin.netName });
        if (!hasNearbySameNetVia(via2Cuts, rx, targetY, pin.netName)) {
          addRouteBox('via2', rx - 1, targetY - 1, rx + 1, targetY + 1);
          via2Cuts.push({ cx: rx, cy: targetY, net: pin.netName });
        }
      } else {
        // Drop M3 -> Via2 -> M2 -> Via1 -> M1 onto the VDD/GND M1 rail!
        addTrackedViaStack(rx, targetY, pin.netName, true);
      }
      return rx;
    };

    // 1. Route VDD pins up to Top Rail & GND pins down to Bottom Rail
    for (const pin of placedPins) {
      if (pin.netName === 'VDD') {
        routeVerticalPinToY(pin, topRailY + 2, 'metal1');
      } else if (pin.netName === 'GND') {
        routeVerticalPinToY(pin, botRailY + 2, 'metal1');
      }
    }

    // 2. Route each Signal Net onto its dedicated Metal 2 horizontal channel track
    signalNets.forEach((sigNet, tIdx) => {
      const pins = placedPins.filter((p) => p.netName === sigNet);
      if (pins.length === 0) return;
      const trackY = channelStartY + tIdx * trackPitch + 2;

      const xs: number[] = [];
      for (const p of pins) {
        const landedX = routeVerticalPinToY(p, trackY, 'metal2');
        xs.push(landedX);
      }

      const minX = Math.min(...xs) - 2;
      const maxX = Math.max(...xs) + 2;
      addRouteBox('metal2', minX, trackY - 2, maxX, trackY + 2);
      m2Boxes.push({ x1: minX, x2: maxX, y1: trackY - 2, y2: trackY + 2, net: sigNet });
      outLabels.push({
        id: `sdl-lbl-${sigNet}`,
        layer: 'metal2',
        x: Math.round((minX + maxX) / 2),
        y: trackY,
        text: sigNet,
      });
      routedNets++;
    });
  }

  // Place any schematic Resistors / Capacitors cleanly to the right of the MOSFET array!
  let passiveCount = 0;
  if (refPassives.length > 0) {
    let maxExistingX = 0;
    for (const b of outBoxes) {
      maxExistingX = Math.max(maxExistingX, b.x1, b.x2);
    }
    passiveCount = appendPhysicalPassives(outBoxes, outLabels, maxExistingX + 18, botRailY + 12);
  }

  return {
    boxes: outBoxes,
    labels: outLabels,
    placedCount: refDevices.length,
    passiveCount,
    routedNets,
  };
}

/**
 * Non-Destructive Incremental Layout Update (ECO):
 * Preserves 100% of existing layout polygons, wires, labels & routing!
 * Detects ONLY newly added MOSFETs and R/C passives from the schematic that do not
 * yet exist in the current layout, and places them cleanly to the right (0 DRC).
 */
export function appendIncrementalDevicesToLayout(
  existingBoxes: LayoutBox[],
  existingLabels: LayoutLabel[],
  existingExtraction: ExtractionResult,
  refDevices: RefMosfet[],
  refPassives: RefPassive[],
  tech: TechFile
): {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  addedMosCount: number;
  addedPassiveCount: number;
} {
  let maxX = 0;
  let minY = 12;
  if (existingBoxes.length > 0) {
    maxX = -Infinity;
    minY = Infinity;
    for (const b of existingBoxes) {
      maxX = Math.max(maxX, b.x1, b.x2);
      minY = Math.min(minY, b.y1, b.y2);
    }
  }

  // 1. Identify which schematic passives are NOT yet placed in existingBoxes (by groupName prefix e.g. "R1 ")
  const existingGroupPrefixes = new Set<string>();
  for (const b of existingBoxes) {
    if (b.groupName) {
      const tok = b.groupName.trim().split(/[\s([]+/)[0].toUpperCase();
      if (tok) existingGroupPrefixes.add(tok);
    }
  }
  const newPassives = refPassives.filter(
    (p) => !existingGroupPrefixes.has(p.id.trim().toUpperCase())
  );

  // 2. Identify extra MOSFETs beyond what is already extracted in existing layout (by type count!)
  const existPmosCount = existingExtraction.mosfets.filter((m) => m.type === 'pmos').length;
  const existNmosCount = existingExtraction.mosfets.filter((m) => m.type === 'nmos').length;
  const refPmos = refDevices.filter((d) => d.type === 'pmos');
  const refNmos = refDevices.filter((d) => d.type === 'nmos');
  const newMosfets: RefMosfet[] = [
    ...refPmos.slice(existPmosCount),
    ...refNmos.slice(existNmosCount),
  ];

  if (newMosfets.length === 0 && newPassives.length === 0) {
    return {
      boxes: existingBoxes,
      labels: existingLabels,
      addedMosCount: 0,
      addedPassiveCount: 0,
    };
  }

  const newBoxes: LayoutBox[] = [];
  const newLabels: LayoutLabel[] = [];
  let curX = existingBoxes.length > 0 ? maxX + 18 : 10;
  const baseY = existingBoxes.length > 0 ? Math.max(8, minY + 4) : 14;
  const ts = Date.now().toString(36);

  // Place newly added MOSFETs cleanly to the right without touching existing geometry
  newMosfets.forEach((dev, idx) => {
    const fingers = dev.wLambda > 16 ? Math.min(8, Math.ceil(dev.wLambda / 12)) : 1;
    const wPerF = Math.max(4, Math.round(dev.wLambda / fingers));
    const pcell = generateMosfetPCell(
      {
        kind: 'mosfet',
        mosType: dev.type,
        wPerFingerLambda: wPerF,
        lLambda: Math.max(2, dev.lLambda),
        fingers,
        dummyGates: false,
        routeSdMetal: fingers > 1,
        guardRing: false,
        instanceTag: dev.id,
        gateLabel: dev.gateNet || `${dev.id}_G`,
        drainLabel: dev.drainNet || `${dev.id}_D`,
        sourceLabel: dev.sourceNet || `${dev.id}_S`,
      },
      tech
    );

    let pMinX = Infinity,
      pMinY = Infinity,
      pMaxX = -Infinity;
    for (const b of pcell.cell.boxes) {
      pMinX = Math.min(pMinX, b.x1, b.x2);
      pMinY = Math.min(pMinY, b.y1, b.y2);
      pMaxX = Math.max(pMaxX, b.x1, b.x2);
    }
    const dx = curX - pMinX;
    const dy = baseY - pMinY;
    const gid = `eco-mos-${dev.id}-${ts}-${idx}`;
    const gName = `${dev.id} (${dev.type.toUpperCase()} ${dev.wLambda}/${dev.lLambda}λ)`;

    pcell.cell.boxes.forEach((b, bi) => {
      newBoxes.push({
        ...b,
        id: `${gid}-b${bi}`,
        x1: b.x1 + dx,
        y1: b.y1 + dy,
        x2: b.x2 + dx,
        y2: b.y2 + dy,
        groupId: gid,
        groupName: gName,
      });
    });
    pcell.cell.labels.forEach((l, li) => {
      newLabels.push({
        ...l,
        id: `${gid}-l${li}`,
        x: l.x + dx,
        y: l.y + dy,
        groupId: gid,
        groupName: gName,
      });
    });
    curX += Math.max(14, pMaxX - pMinX) + 14;
  });

  // Place newly added Resistors & Capacitors using exact PDK physical solvers
  newPassives.forEach((pas, idx) => {
    let pcell;
    let gName = `${pas.id} (${pas.value})`;

    if (pas.kind === 'res') {
      const targetOhms = parseSpiceEngValue(pas.value, 10000);
      const model = pickDefaultResistorModel(targetOhms, tech, pas.modelName);
      const solved = solveResistorGeometry(targetOhms, model, tech);
      pcell = generatePolyResPCell(
        {
          kind: 'poly_res',
          strips: solved.strips,
          stripLengthLambda: solved.stripLengthLambda,
          stripWidthLambda: solved.stripWidthLambda,
          dummyStrips: false,
          sheetResOverrideOhmPerSq: model.sheetResOhmPerSq,
          contactResOhm: model.contactResOhm,
          pdkModelName: model.pdkModelName,
        },
        tech
      );
      const actTxt =
        solved.actualOhms >= 1000
          ? `${(solved.actualOhms / 1000).toFixed(2)}kΩ`
          : `${Math.round(solved.actualOhms)}Ω`;
      gName = `${pas.id} [${model.pdkModelName}] ${actTxt}`;
    } else {
      const targetF = parseSpiceEngValue(pas.value, 100e-15);
      const targetFf = targetF > 1e-6 ? targetF : targetF * 1e15;
      const model = pickDefaultCapacitorModel(tech, pas.modelName);
      const solved = solveCapacitorGeometry(targetFf, model, tech);
      if (solved.topology === 'mim') {
        pcell = generateMimCapPCell(
          {
            kind: 'mim_cap',
            widthLambda: solved.widthLambda ?? 20,
            lengthLambda: solved.lengthLambda ?? 20,
            areaCapFfPerUm2: model.areaCapFfPerUm2,
            perimCapFfPerUm: model.perimCapFfPerUm,
            pdkModelName: model.pdkModelName,
          },
          tech
        );
      } else {
        pcell = generateMomCapPCell(
          {
            kind: 'mom_cap',
            fingers: solved.fingers ?? 6,
            fingerLengthLambda: solved.fingerLengthLambda ?? 16,
            metalLevels: (solved.metalLevels ?? 2) as 1 | 2 | 3,
          },
          tech
        );
      }
      gName = `${pas.id} [${model.pdkModelName}] ${solved.actualFf}fF`;
    }

    let pMinX = Infinity,
      pMinY = Infinity,
      pMaxX = -Infinity;
    for (const b of pcell.cell.boxes) {
      pMinX = Math.min(pMinX, b.x1, b.x2);
      pMinY = Math.min(pMinY, b.y1, b.y2);
      pMaxX = Math.max(pMaxX, b.x1, b.x2);
    }
    const dx = curX - pMinX;
    const dy = baseY - pMinY;
    const gid = `eco-pas-${pas.id}-${ts}-${idx}`;

    pcell.cell.boxes.forEach((b, bi) => {
      newBoxes.push({
        ...b,
        id: `${gid}-b${bi}`,
        x1: b.x1 + dx,
        y1: b.y1 + dy,
        x2: b.x2 + dx,
        y2: b.y2 + dy,
        groupId: gid,
        groupName: gName,
      });
    });
    pcell.cell.labels.forEach((l, li) => {
      const isFirstTerm = l.text === 'R_IN' || l.text === 'CP' || li === 0;
      const termNet = isFirstTerm ? pas.nodeA : pas.nodeB;
      const lblText =
        termNet && termNet !== 'NC'
          ? `${pas.id}:${termNet}`
          : `${pas.id}:${isFirstTerm ? '1' : '2'}`;
      newLabels.push({
        ...l,
        id: `${gid}-l${li}`,
        x: l.x + dx,
        y: l.y + dy,
        text: lblText,
        groupId: gid,
        groupName: gName,
      });
    });
    curX += Math.max(18, pMaxX - pMinX) + 16;
  });

  return {
    boxes: [...existingBoxes, ...newBoxes],
    labels: [...existingLabels, ...newLabels],
    addedMosCount: newMosfets.length,
    addedPassiveCount: newPassives.length,
  };
}

/**
 * Computes Live Rubber-Band Ratsnest Flylines (Schematic-Driven Layout)
 * between disconnected transistor terminals that MUST be wired together
 * according to the active Reference Schematic Netlist!
 *
 * The instant the user routes a wire connecting two terminals, their extracted netId
 * becomes equal and the flyline vanishes in real time!
 */
export function computeRatsnestFlylines(
  refDevices: RefMosfet[],
  boxes: LayoutBox[],
  extraction: ExtractionResult,
  refPassives: RefPassive[] = [],
  labels: LayoutLabel[] = []
): RatsnestFlyline[] {
  const splitNets = extraction.splitNets ?? [];
  if (refDevices.length === 0 && refPassives.length === 0 && splitNets.length === 0) return [];

  // Map each layout MOSFET channel center to its containing groupName (e.g. "M1", "M2") if SDL-generated
  const findGroupNameForMosfet = (m: ExtractedMosfet): string | null => {
    const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
    const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
    for (const b of boxes) {
      if (
        b.groupName &&
        b.layer === 'poly' &&
        cx >= Math.min(b.x1, b.x2) &&
        cx <= Math.max(b.x1, b.x2) &&
        cy >= Math.min(b.y1, b.y2) &&
        cy <= Math.max(b.y1, b.y2)
      ) {
        return b.groupName.toUpperCase();
      }
    }
    return null;
  };

  // Match each RefMosfet to its layout ExtractedMosfet(s) by groupName (SDL) or index/type fallback
  const refToLayoutMos = new Map<string, ExtractedMosfet>();
  const usedLayoutIds = new Set<string>();

  // First pass: exact SDL groupName match (e.g. groupName "M1" === ref.id "M1")
  for (const rd of refDevices) {
    const hit = extraction.mosfets.find(
      (m) =>
        !usedLayoutIds.has(m.id) &&
        m.type === rd.type &&
        findGroupNameForMosfet(m) === rd.id.toUpperCase()
    );
    if (hit) {
      refToLayoutMos.set(rd.id, hit);
      usedLayoutIds.add(hit.id);
    }
  }

  // Second pass: fallback by LVS matched pairs or same-type order
  for (const rd of refDevices) {
    if (refToLayoutMos.has(rd.id)) continue;
    const hit = extraction.mosfets.find(
      (m) => !usedLayoutIds.has(m.id) && m.type === rd.type
    );
    if (hit) {
      refToLayoutMos.set(rd.id, hit);
      usedLayoutIds.add(hit.id);
    }
  }

  // Also locate labeled rail/port anchors (VDD, GND, IN, OUT, etc. — excluding "R1:OUT" pin hint labels!)
  const railAnchors = new Map<string, { x: number; y: number; layoutNet: string }>();
  for (const n of extraction.nets) {
    if (n.name.includes(':')) continue;
    const norm = normalizeLvsNetName(n.name);
    if (n.isLabeled && n.tiles.length > 0 && !railAnchors.has(norm)) {
      const t = n.tiles[0];
      railAnchors.set(norm, {
        x: (t.x1 + t.x2) / 2,
        y: (t.y1 + t.y2) / 2,
        layoutNet: normalizeLvsNetName(n.name),
      });
    }
  }

  // Collect all physical terminal anchor points per Reference Net
  interface PinAnchor {
    x: number;
    y: number;
    layoutNet: string;
    label: string;
  }
  const pinsByRefNet = new Map<string, PinAnchor[]>();
  const pushPin = (refNet: string, anchor: PinAnchor) => {
    const arr = pinsByRefNet.get(refNet) || [];
    arr.push(anchor);
    pinsByRefNet.set(refNet, arr);
  };

  for (const rd of refDevices) {
    const lm = refToLayoutMos.get(rd.id);
    if (!lm) continue;
    const cb = lm.channelBbox;
    const cx = (cb.x1 + cb.x2) / 2;
    const cy = (cb.y1 + cb.y2) / 2;
    const isVertGate = cb.y2 - cb.y1 >= cb.x2 - cb.x1;

    // Gate pin (bottom of poly), Source pin (left side), Drain pin (right side)
    const gPt = isVertGate
      ? { x: cx, y: cb.y1 - 2 }
      : { x: cb.x1 - 2, y: cy };
    const sPt = isVertGate
      ? { x: cb.x1 - 2.5, y: cy }
      : { x: cx, y: cb.y1 - 2.5 };
    const dPt = isVertGate
      ? { x: cb.x2 + 2.5, y: cy }
      : { x: cx, y: cb.y2 + 2.5 };

    pushPin(rd.gateNet, {
      x: gPt.x,
      y: gPt.y,
      layoutNet: normalizeLvsNetName(lm.gateNet),
      label: `${rd.id}.G`,
    });
    pushPin(rd.sourceNet, {
      x: sPt.x,
      y: sPt.y,
      layoutNet: normalizeLvsNetName(lm.sourceNet),
      label: `${rd.id}.S`,
    });
    pushPin(rd.drainNet, {
      x: dPt.x,
      y: dPt.y,
      layoutNet: normalizeLvsNetName(lm.drainNet),
      label: `${rd.id}.D`,
    });
  }

  // Add Passive (Resistor & Capacitor) terminal anchors so flylines guide wiring to/from R & C pins!
  if (refPassives.length > 0) {
    const pasMatches = findLayoutPassiveMatches(refPassives, boxes, labels, extraction);
    for (const pm of pasMatches) {
      if (!pm.found) continue;
      if (pm.pinA && pm.ref.nodeA && pm.ref.nodeA !== 'NC') {
        pushPin(pm.ref.nodeA, {
          x: pm.pinA.x,
          y: pm.pinA.y,
          layoutNet: pm.pinA.layoutNetName,
          label: `${pm.ref.id}.1`,
        });
      }
      if (pm.pinB && pm.ref.nodeB && pm.ref.nodeB !== 'NC') {
        pushPin(pm.ref.nodeB, {
          x: pm.pinB.x,
          y: pm.pinB.y,
          layoutNet: pm.pinB.layoutNetName,
          label: `${pm.ref.id}.2`,
        });
      }
    }
  }

  // Add supply/port rail anchors so pins know to connect to the VDD/GND/OUT/IN rails!
  for (const [refNet, anchor] of railAnchors.entries()) {
    if (pinsByRefNet.has(refNet)) {
      pushPin(refNet, {
        x: anchor.x,
        y: anchor.y,
        layoutNet: anchor.layoutNet,
        label: refNet,
      });
    }
  }

  const palette = [
    '#f472b6', // pink
    '#facc15', // yellow
    '#38bdf8', // sky
    '#fb923c', // orange
    '#a78bfa', // violet
    '#4ade80', // green
  ];

  const flylines: RatsnestFlyline[] = [];
  let netIdx = 0;

  for (const [refNet, pins] of pinsByRefNet.entries()) {
    // Group pins by their CURRENT extracted layoutNet (already-connected pins share 1 cluster!)
    const clusters = new Map<string, PinAnchor[]>();
    for (const p of pins) {
      const arr = clusters.get(p.layoutNet) || [];
      arr.push(p);
      clusters.set(p.layoutNet, arr);
    }

    const clusterKeys = Array.from(clusters.keys());
    if (clusterKeys.length <= 1) continue; // Already 100% electrically connected!

    // Build Minimum Spanning Tree (Prim's algorithm) connecting disconnected clusters
    const color =
      refNet === 'VDD'
        ? '#f59e0b'
        : refNet === 'GND'
        ? '#10b981'
        : palette[netIdx % palette.length];
    netIdx++;

    const connected = new Set<number>([0]);
    while (connected.size < clusterKeys.length) {
      let bestDist = Infinity;
      let bestFrom: PinAnchor | null = null;
      let bestTo: PinAnchor | null = null;
      let bestTargetCluster = -1;

      for (const cA of connected) {
        const pinsA = clusters.get(clusterKeys[cA])!;
        for (let cB = 0; cB < clusterKeys.length; cB++) {
          if (connected.has(cB)) continue;
          const pinsB = clusters.get(clusterKeys[cB])!;
          for (const pa of pinsA) {
            for (const pb of pinsB) {
              const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
              if (d < bestDist) {
                bestDist = d;
                bestFrom = pa;
                bestTo = pb;
                bestTargetCluster = cB;
              }
            }
          }
        }
      }

      if (bestTargetCluster < 0 || !bestFrom || !bestTo) break;
      connected.add(bestTargetCluster);
      flylines.push({
        id: `fly-${refNet}-${flylines.length}`,
        netName: refNet,
        x1: bestFrom.x,
        y1: bestFrom.y,
        x2: bestTo.x,
        y2: bestTo.y,
        fromPin: bestFrom.label,
        toPin: bestTo.label,
        color,
      });
    }
  }

  // Also emit Minimum-Spanning-Tree Open-Net Flylines between physically disconnected islands sharing the same label!
  const splitPalette = ['#f43f5e', '#38bdf8', '#f59e0b', '#a855f7', '#10b981', '#ec4899'];
  splitNets.forEach((sn, sIdx) => {
    if (sn.islands.length < 2) return;
    const color =
      sn.label.toUpperCase() === 'VDD'
        ? '#f59e0b'
        : sn.label.toUpperCase() === 'GND'
        ? '#10b981'
        : splitPalette[sIdx % splitPalette.length];

    const connected = new Set<number>([0]);
    while (connected.size < sn.islands.length) {
      let bestDist = Infinity;
      let bestA = -1;
      let bestB = -1;
      for (const iA of connected) {
        const a = sn.islands[iA];
        for (let iB = 0; iB < sn.islands.length; iB++) {
          if (connected.has(iB)) continue;
          const b = sn.islands[iB];
          const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
          if (d < bestDist) {
            bestDist = d;
            bestA = iA;
            bestB = iB;
          }
        }
      }
      if (bestA < 0 || bestB < 0) break;
      connected.add(bestB);
      const a = sn.islands[bestA];
      const b = sn.islands[bestB];
      flylines.push({
        id: `fly-split-${sn.label}-${flylines.length}`,
        netName: sn.label,
        x1: a.cx,
        y1: a.cy,
        x2: b.cx,
        y2: b.cy,
        fromPin: a.netName,
        toPin: b.netName,
        color,
      });
    }
  });

  return flylines;
}
