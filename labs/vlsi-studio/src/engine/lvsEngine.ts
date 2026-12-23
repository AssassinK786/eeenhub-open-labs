import {
  ExtractedMosfet,
  ExtractedPassive,
  ExtractionResult,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  PassiveTerminalAnchor,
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

export interface LvsMatchedPassive {
  ref: RefPassive;
  layout: ExtractedPassive;
  pinMatch: boolean;
  valueMatch: boolean;
  swappedPins: boolean;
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
  refMosCount: number;
  refPassiveCount: number;
  layoutMosCount: number;
  layoutPassiveCount: number;
  matchedMosCount: number;
  matchedPassiveCount: number;
  matchedPairs: LvsMatchedPair[];
  matchedPassives: LvsMatchedPassive[];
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
  {
    id: 'cs_res',
    enTitle: 'Common-Source Amp w/ Poly Resistor Load (1M+1R)',
    trTitle: 'Poly Direnç Yüklü Ortak-Kaynak Kuvvetlendirici (1M+1R)',
    cellName: 'CS_RES_AMP',
    netlist: `* Golden Schematic Reference — Resistive-Load Common-Source Amp
MN1 OUT VIN GND GND NMOS W=10 L=2
RD VDD OUT 5k`,
  },
  {
    id: 'rc_lpf',
    enTitle: 'On-Chip RC Low-Pass Filter (1R+1C)',
    trTitle: 'Yonga İçi RC Alçak Geçiren Filtre (1R+1C)',
    cellName: 'RC_LPF',
    netlist: `* Golden Schematic Reference — On-Chip RC Low-Pass Filter
R1 IN OUT 5k
C1 OUT GND 100f`,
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
 * Joins SPICE '+' continuation lines and flattens any `.subckt ... .ends` + `X...` calls
 * (so downloaded internet SPICE files wrapped in `.subckt` import cleanly into LVS & SDL!).
 */
export function flattenSpiceSubcktsForImport(spiceText: string): string[] {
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

  interface SubcktDef {
    name: string;
    pins: string[];
    body: string[];
  }
  const subckts = new Map<string, SubcktDef>();
  const topLines: string[] = [];
  let activeSub: SubcktDef | null = null;

  for (const line of logicalLines) {
    const clean = line.split(/[;$]/)[0].trim();
    if (!clean) continue;
    if (/^\.subckt\b/i.test(clean)) {
      const toks = clean.split(/\s+/);
      const name = (toks[1] || 'SUB').toUpperCase();
      const pins = toks.slice(2).filter((t) => !t.includes('='));
      activeSub = { name, pins, body: [] };
      continue;
    }
    if (/^\.ends\b/i.test(clean)) {
      if (activeSub) {
        subckts.set(activeSub.name, activeSub);
        activeSub = null;
      }
      continue;
    }
    if (activeSub) activeSub.body.push(clean);
    else topLines.push(clean);
  }

  // If the file defined ONLY .subckt block(s) with no top-level devices or X calls, expose the last .subckt body directly!
  const hasTopDevicesOrCalls = topLines.some((l) => /^[mrcx]/i.test(l));
  if (subckts.size > 0 && !hasTopDevicesOrCalls) {
    const defs = Array.from(subckts.values());
    const mainDef = defs[defs.length - 1];
    return [...topLines, ...mainDef.body];
  }

  if (subckts.size === 0) return topLines;

  // Recursively expand X-calls against parsed .subckt definitions
  const expanded: string[] = [];
  const expandLines = (
    lines: string[],
    prefix: string,
    portMap: Map<string, string> | null,
    depth: number
  ) => {
    if (depth > 16) return;
    const mapNet = (raw: string): string => {
      const key = raw.trim().toUpperCase();
      if (!portMap) return raw;
      if (portMap.has(key)) return portMap.get(key)!;
      const norm = normalizeLvsNetName(raw);
      if (portMap.has(norm)) return portMap.get(norm)!;
      if (norm === 'VDD' || norm === 'GND' || key === '0') return raw;
      return `${prefix}:${raw}`;
    };

    for (const line of lines) {
      if (/^x/i.test(line)) {
        const toks = line.replace(/\s*=\s*/g, '=').split(/\s+/);
        // Find subckt name: last non-param token
        let subIdx = toks.length - 1;
        while (subIdx > 0 && toks[subIdx].includes('=')) subIdx--;
        const subName = (toks[subIdx] || '').toUpperCase();
        const def = subckts.get(subName);
        if (def && subIdx >= 2) {
          const instName = toks[0].replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
          const actualNodes = toks.slice(1, subIdx);
          const childMap = new Map<string, string>();
          def.pins.forEach((p, idx) => {
            if (actualNodes[idx]) {
              const mapped = mapNet(actualNodes[idx]);
              childMap.set(p.toUpperCase(), mapped);
              childMap.set(normalizeLvsNetName(p), mapped);
            }
          });
          const nextPfx = prefix ? `${prefix}_${instName}` : instName;
          expandLines(def.body, nextPfx, childMap, depth + 1);
          continue;
        }
      }
      if (!portMap) {
        expanded.push(line);
        continue;
      }
      const normLine = line.replace(/\s*=\s*/g, '=');
      const toks = normLine.split(/\s+/);
      const first = (toks[0]?.[0] || '').toUpperCase();
      if (first === 'M' && toks.length >= 6) {
        toks[0] = `M_${prefix}_${toks[0].replace(/^M/i, '')}`;
        toks[1] = mapNet(toks[1]);
        toks[2] = mapNet(toks[2]);
        toks[3] = mapNet(toks[3]);
        toks[4] = mapNet(toks[4]);
        expanded.push(toks.join(' '));
      } else if ((first === 'R' || first === 'C') && toks.length >= 4) {
        toks[0] = `${first}_${prefix}_${toks[0].slice(1)}`;
        toks[1] = mapNet(toks[1]);
        toks[2] = mapNet(toks[2]);
        expanded.push(toks.join(' '));
      } else if ((first === 'V' || first === 'I') && toks.length >= 4) {
        toks[0] = `${first}_${prefix}_${toks[0].slice(1)}`;
        toks[1] = mapNet(toks[1]);
        toks[2] = mapNet(toks[2]);
        expanded.push(toks.join(' '));
      } else {
        expanded.push(line);
      }
    }
  };

  expandLines(topLines, '', null, 0);
  return expanded;
}

export interface ImportedSpiceSources {
  /** Detected supply voltage from VDD/VCC DC source, if present */
  vddVoltage?: number;
  /** Detected DC voltage bias per node (e.g. { VBIAS: 0.65, VIP: 0.9, VIN: 0.9 }) */
  dcBiases: Record<string, number>;
  /** Detected DC current bias sources (both VDD->node injection and node->GND sink!) */
  currentBiases: Array<{
    node: string;
    currentUa: number;
    direction: 'from_vdd' | 'to_gnd';
  }>;
  /** Primary AC small-signal input net (from `AC ...` source), if present */
  acInput?: string;
  /** Secondary inverted AC reference net (for differential `AC 0.5 180` pairs), if present */
  acRefInput?: string;
  /** Optional sine wave params detected from SIN(vo va freq) */
  sineSources: Record<string, { dcV: number; ampMv: number; freqMHz: number; phaseDeg?: number }>;
  /** Optional .ac dec <pts> <fstart> <fstop> directive bounds */
  acSweep?: { fStartHz: number; fStopHz: number; ptsPerDec: number };
  /** True if at least one V/I bias or AC source was discovered */
  hasAnySources: boolean;
}

/**
 * Parses standard SPICE voltage sources (`V...`), current sources (`I...`), and `.ac` directives
 * from any pasted or uploaded SPICE deck so downloaded internet circuits auto-populate VDD,
 * DC operating-point biases, current-source biases, and AC excitation immediately!
 */
export function parseSpiceSourcesAndBiases(spiceText: string): ImportedSpiceSources {
  const result: ImportedSpiceSources = {
    dcBiases: {},
    currentBiases: [],
    sineSources: {},
    hasAnySources: false,
  };
  const lines = flattenSpiceSubcktsForImport(spiceText);
  const acCandidates: Array<{ node: string; mag: number; phaseDeg: number }> = [];

  for (const rawLine of lines) {
    const clean = rawLine.split(/[;$]/)[0].trim();
    if (!clean) continue;

    // Parse `.ac dec <pts> <fstart> <fstop>`
    if (/^\.ac\b/i.test(clean)) {
      const toks = clean.split(/\s+/);
      if (toks.length >= 5 && /^dec$/i.test(toks[1])) {
        const pts = parseInt(toks[2], 10);
        const fStart = parseSpiceEngValue(toks[3], 10);
        const fStop = parseSpiceEngValue(toks[4], 1e10);
        if (Number.isFinite(fStart) && Number.isFinite(fStop) && fStop > fStart) {
          result.acSweep = {
            fStartHz: Math.max(0.1, fStart),
            fStopHz: Math.max(fStart * 10, fStop),
            ptsPerDec: Number.isFinite(pts) ? Math.max(5, Math.min(60, pts)) : 14,
          };
        }
      }
      continue;
    }

    const first = clean[0].toUpperCase();
    if (first !== 'V' && first !== 'I') continue;

    // Tokenize while keeping parenthesized SIN(...) / PULSE(...) expressions intact
    const flatToks = clean
      .replace(/\s*=\s*/g, '=')
      .replace(/\(/g, ' ( ')
      .replace(/\)/g, ' ) ')
      .replace(/,/g, ' ')
      .trim()
      .split(/\s+/);
    if (flatToks.length < 4) continue;

    const nPos = normalizeLvsNetName(flatToks[1]);
    const nNeg = normalizeLvsNetName(flatToks[2]);
    const restStr = clean.slice(clean.indexOf(flatToks[2]) + flatToks[2].length).trim();

    if (first === 'V') {
      const isPosGnd = nPos === 'GND' || flatToks[1] === '0';
      const isNegGnd = nNeg === 'GND' || flatToks[2] === '0';
      if (!isPosGnd && !isNegGnd) continue; // skip floating series V-sources
      const targetNode = isNegGnd ? nPos : nNeg;
      const polarity = isNegGnd ? 1 : -1;

      let dcVal: number | null = null;
      const dcMatch = restStr.match(/\bdc\s+([+-]?[\d.]+(?:[eE][+-]?\d+)?[a-zA-Z]*)/i);
      if (dcMatch) {
        const parsed = parseSpiceEngValue(dcMatch[1], NaN);
        if (Number.isFinite(parsed)) dcVal = parsed * polarity;
      }

      // Check SIN(vo va freq [td theta phase])
      const sinMatch = restStr.match(/\bsin\s*\(([^)]+)\)/i);
      if (sinMatch) {
        const sArgs = sinMatch[1].trim().split(/[\s,]+/);
        const vo = parseSpiceEngValue(sArgs[0] || '0', 0) * polarity;
        const va = parseSpiceEngValue(sArgs[1] || '0.01', 0.01);
        const freqHz = parseSpiceEngValue(sArgs[2] || '1e6', 1e6);
        const phaseDeg = sArgs[5] ? parseFloat(sArgs[5]) : 0;
        if (dcVal === null) dcVal = vo;
        result.sineSources[targetNode] = {
          dcV: Number(vo.toFixed(4)),
          ampMv: Number(Math.max(0.1, Math.abs(va) * 1000).toFixed(2)),
          freqMHz: Number(Math.max(0.001, freqHz / 1e6).toFixed(4)),
          ...(Number.isFinite(phaseDeg) ? { phaseDeg } : {}),
        };
      }

      // Plain positional DC value: `VBIAS VBIAS 0 0.65` (token[3] is numeric, not AC/PULSE/SIN/PWL)
      if (dcVal === null && !/^(ac|pulse|sin|pwl|exp)\b/i.test(flatToks[3])) {
        const posVal = parseSpiceEngValue(flatToks[3], NaN);
        if (Number.isFinite(posVal)) dcVal = posVal * polarity;
      }

      // Check AC <mag> [phase]
      const acMatch = restStr.match(
        /\bac(?:\s+([+-]?[\d.]+(?:[eE][+-]?\d+)?[a-zA-Z]*))?(?:\s+([+-]?[\d.]+))?/i
      );
      if (acMatch && targetNode !== 'VDD' && targetNode !== 'GND') {
        const mag = acMatch[1] ? parseSpiceEngValue(acMatch[1], 1) : 1;
        const phaseDeg = acMatch[2] ? parseFloat(acMatch[2]) : 0;
        if (Number.isFinite(mag) && Math.abs(mag) > 0) {
          acCandidates.push({
            node: targetNode,
            mag: Math.abs(mag),
            phaseDeg: Number.isFinite(phaseDeg) ? phaseDeg : 0,
          });
        }
      }

      if (dcVal !== null && Number.isFinite(dcVal)) {
        if (targetNode === 'VDD') {
          if (dcVal > 0.2 && dcVal <= 12) {
            result.vddVoltage = Number(dcVal.toFixed(3));
            result.hasAnySources = true;
          }
        } else if (targetNode !== 'GND') {
          result.dcBiases[targetNode] = Number(dcVal.toFixed(4));
          result.hasAnySources = true;
        }
      }
    } else if (first === 'I') {
      // Current source: `IBIAS VDD IREF DC 20u` (from_vdd) OR `IBIAS TAIL 0 DC 40u` (to_gnd)
      let iAmps: number | null = null;
      const dcMatch = restStr.match(/\bdc\s+([+-]?[\d.]+(?:[eE][+-]?\d+)?[a-zA-Z]*)/i);
      if (dcMatch) {
        const v = parseSpiceEngValue(dcMatch[1], NaN);
        if (Number.isFinite(v)) iAmps = v;
      } else if (!/^(ac|pulse|sin|pwl)\b/i.test(flatToks[3])) {
        const v = parseSpiceEngValue(flatToks[3], NaN);
        if (Number.isFinite(v)) iAmps = v;
      }
      if (iAmps === null || !Number.isFinite(iAmps) || Math.abs(iAmps) < 1e-12) continue;

      const posIsRail = nPos === 'VDD' || nPos === 'GND' || flatToks[1] === '0';
      const negIsRail = nNeg === 'VDD' || nNeg === 'GND' || flatToks[2] === '0';
      if (nPos === 'VDD' && !negIsRail) {
        // Flows VDD -> nNeg (inject into nNeg if positive, sink if negative)
        result.currentBiases.push({
          node: nNeg,
          currentUa: Number((Math.abs(iAmps) * 1e6).toFixed(3)),
          direction: iAmps >= 0 ? 'from_vdd' : 'to_gnd',
        });
        result.hasAnySources = true;
      } else if ((nNeg === 'GND' || flatToks[2] === '0') && !posIsRail) {
        // Flows nPos -> GND (sink from nPos if positive, inject if negative)
        result.currentBiases.push({
          node: nPos,
          currentUa: Number((Math.abs(iAmps) * 1e6).toFixed(3)),
          direction: iAmps >= 0 ? 'to_gnd' : 'from_vdd',
        });
        result.hasAnySources = true;
      } else if ((nPos === 'GND' || flatToks[1] === '0') && !negIsRail) {
        // Flows GND -> nNeg (inject into nNeg if positive)
        result.currentBiases.push({
          node: nNeg,
          currentUa: Number((Math.abs(iAmps) * 1e6).toFixed(3)),
          direction: iAmps >= 0 ? 'from_vdd' : 'to_gnd',
        });
        result.hasAnySources = true;
      }
    }
  }

  if (acCandidates.length > 0) {
    const posAc = acCandidates.find((c) => Math.abs(c.phaseDeg % 360) < 45) ?? acCandidates[0];
    result.acInput = posAc.node;
    result.hasAnySources = true;
    const negAc = acCandidates.find(
      (c) =>
        c.node !== posAc.node &&
        (Math.abs(Math.abs(c.phaseDeg % 360) - 180) < 45 || acCandidates.length === 2)
    );
    if (negAc) result.acRefInput = negAc.node;
  }

  return result;
}

export interface UnplacedSchematicLabelsResult {
  /** Named nets from Schematic / Golden Reference that are NOT yet labeled on the Layout */
  unplaced: string[];
  /** Named nets from Schematic / Golden Reference that ARE already labeled on the Layout */
  placed: string[];
  /** Standard quick fallback presets excluding anything already shown above */
  standardFallback: string[];
  /** Optional flyline-proximity suggested unplaced net right at the clicked (x, y) coordinate */
  suggestedAtPoint: string | null;
}

/**
 * Computes which Schematic / Golden LVS Reference ports & named nets have NOT yet been
 * placed on the Layout — sorted by engineering priority and optionally pinpointing the
 * exact unplaced net near a clicked `(clickX, clickY)` via active Ratsnest flylines!
 */
export function computeUnplacedSchematicLabels(
  refDevices: RefMosfet[],
  refPassives: RefPassive[],
  layoutLabels: LayoutLabel[],
  layoutNets: Array<{ name: string; isLabeled?: boolean }> = [],
  extraSchematicNames: string[] = [],
  flylines: RatsnestFlyline[] = [],
  clickCoord?: { x: number; y: number } | null
): UnplacedSchematicLabelsResult {
  const isAnonAutoNet = (n: string) =>
    /^(N|NET|NODE)_?\d+$/i.test(n) || n === 'NC' || n === '0' || !n;
  const expectedSet = new Set<string>();
  const addExpected = (raw: string) => {
    const norm = normalizeLvsNetName(raw);
    if (!norm || isAnonAutoNet(norm)) return;
    if (norm.includes(':')) return; // skip internal SREF instance paths
    expectedSet.add(norm);
  };

  for (const d of refDevices) {
    addExpected(d.gateNet);
    addExpected(d.drainNet);
    addExpected(d.sourceNet);
    addExpected(d.bulkNet);
  }
  for (const p of refPassives) {
    addExpected(p.nodeA);
    addExpected(p.nodeB);
  }
  for (const nm of extraSchematicNames) {
    addExpected(nm);
  }

  const placedOnLayout = new Set<string>();
  for (const lbl of layoutLabels) {
    const norm = normalizeLvsNetName(lbl.text);
    if (norm && !norm.includes(':')) placedOnLayout.add(norm);
  }
  for (const net of layoutNets) {
    if (net.isLabeled && !net.name.includes(':')) {
      const norm = normalizeLvsNetName(net.name);
      if (norm) placedOnLayout.add(norm);
    }
  }

  const priorityRank = (nm: string): number => {
    if (nm === 'VDD') return 1;
    if (nm === 'GND') return 2;
    if (/^(IN|VIN|VIP|A|B|CLK|EN)/i.test(nm)) return 3;
    if (/^(VBIAS|IBIAS|VB|IB|VCM|VREF)/i.test(nm)) return 4;
    if (/^(OUT|VOUT|Y|Q|QB)/i.test(nm)) return 5;
    return 6;
  };
  const sortNets = (arr: string[]) =>
    arr.sort((a, b) => priorityRank(a) - priorityRank(b) || a.localeCompare(b));

  const unplaced: string[] = [];
  const placed: string[] = [];
  for (const nm of expectedSet) {
    if (placedOnLayout.has(nm)) placed.push(nm);
    else unplaced.push(nm);
  }
  sortNets(unplaced);
  sortNets(placed);

  // Check if clickCoord sits right on/near an active Ratsnest flyline endpoint belonging to an unplaced net!
  let suggestedAtPoint: string | null = null;
  if (clickCoord && flylines.length > 0 && unplaced.length > 0) {
    const unplacedSet = new Set(unplaced);
    let bestDist = 16; // within 16λ of flyline anchor
    for (const fl of flylines) {
      const flNorm = normalizeLvsNetName(fl.netName);
      if (!unplacedSet.has(flNorm)) continue;
      const d1 = Math.hypot(fl.x1 - clickCoord.x, fl.y1 - clickCoord.y);
      const d2 = Math.hypot(fl.x2 - clickCoord.x, fl.y2 - clickCoord.y);
      const d = Math.min(d1, d2);
      if (d < bestDist) {
        bestDist = d;
        suggestedAtPoint = flNorm;
      }
    }
  }

  // Promote suggestedAtPoint to front of `unplaced`
  if (suggestedAtPoint) {
    const idx = unplaced.indexOf(suggestedAtPoint);
    if (idx > 0) {
      unplaced.splice(idx, 1);
      unplaced.unshift(suggestedAtPoint);
    }
  }

  const standardPresets = ['IN', 'OUT', 'VDD', 'GND', 'A', 'B', 'Y', 'CLK'];
  const standardFallback = standardPresets.filter((p) => !expectedSet.has(p));

  return { unplaced, placed, standardFallback, suggestedAtPoint };
}

/**
 * Parses a SPICE netlist text into a list of reference MOSFETs for LVS & SDL.
 * Supports standard M-lines (M1 D G S B MODEL W=... L=... M=... NF=...), line continuations (+),
 * spaced `W = 10u`, SI units (`u`, `n`), AND `.subckt ... .ends` + `X...` flattening!
 */
export function parseSpiceReferenceNetlist(
  spiceText: string,
  tech: TechFile
): RefMosfet[] {
  const logicalLines = flattenSpiceSubcktsForImport(spiceText);

  const devices: RefMosfet[] = [];
  for (const line of logicalLines) {
    // Strip inline comments
    const clean = line.split(/[;$]/)[0].trim();
    if (!clean || clean.startsWith('.')) continue;
    if (!/^m/i.test(clean)) continue;

    const tokens = clean.replace(/\s*=\s*/g, '=').split(/\s+/);
    if (tokens.length < 6) continue;

    const id = tokens[0].toUpperCase();
    const drainNet = normalizeLvsNetName(tokens[1]);
    const gateNet = normalizeLvsNetName(tokens[2]);
    const sourceNet = normalizeLvsNetName(tokens[3]);
    const bulkNet = normalizeLvsNetName(tokens[4]);
    const modelName = tokens[5];

    const mLower = modelName.toLowerCase();
    const isExplicitNmos =
      /(^|[_\-.])(nmos|nfet|nch|cmosn|n_mos|n_fet)/i.test(mLower) ||
      /^n(mos|fet|ch|\d|$)/i.test(mLower);
    const isExplicitPmos =
      /(^|[_\-.])(pmos|pfet|pch|cmosp|p_mos|p_fet)/i.test(mLower) ||
      /^p(mos|fet|ch|\d|$)/i.test(mLower);
    const type: 'nmos' | 'pmos' =
      isExplicitPmos && !isExplicitNmos
        ? 'pmos'
        : isExplicitNmos && !isExplicitPmos
        ? 'nmos'
        : /^mp/i.test(id)
        ? 'pmos'
        : /^mn/i.test(id)
        ? 'nmos'
        : bulkNet === 'VDD'
        ? 'pmos'
        : 'nmos';

    let wUm = 6 * tech.lambdaUm;
    let lUm = 2 * tech.lambdaUm;
    let mult = 1;
    let nf = 1;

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
      } else if (k === 'nf') {
        const nfv = parseFloat(v);
        if (Number.isFinite(nfv) && nfv > 0) nf = nfv;
      }
    }

    const effWUm = Number((wUm * mult * nf).toFixed(4));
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
 * Also supports `.subckt` flattening and `r=10k`/`c=100f` parameter forms.
 */
export function parseSpiceReferencePassives(netlistText: string): RefPassive[] {
  const passives: RefPassive[] = [];
  const logicalLines = flattenSpiceSubcktsForImport(netlistText);

  for (const raw of logicalLines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith('.')) continue;
    const noComment = trimmed.split(/[;$]/)[0].trim();
    if (!noComment) continue;
    const tokens = noComment.replace(/\s*=\s*/g, '=').split(/\s+/);
    if (tokens.length < 3) continue;

    const id = tokens[0];
    const first = id[0].toUpperCase();
    if (first !== 'R' && first !== 'C') continue;

    const nodeA = normalizeLvsNetName(tokens[1]);
    const nodeB = normalizeLvsNetName(tokens[2]);
    let rawValTok = tokens[3] || (first === 'R' ? '10k' : '50f');
    if (/^[rc]=/i.test(rawValTok)) rawValTok = rawValTok.slice(2);
    const value = rawValTok;
    const rawModel = tokens[4]?.replace(/^model=/i, '');
    passives.push({
      id,
      kind: first === 'R' ? 'res' : 'cap',
      nodeA,
      nodeB,
      value,
      ...(rawModel && !rawModel.includes('=') ? { modelName: rawModel } : {}),
    });
  }
  return passives;
}

/**
 * Generates a SPICE reference text directly from the current extracted layout
 * ("Capture Current Layout as Golden Schematic Reference"), including BOTH
 * folded MOSFETs AND physical on-chip Resistors & Capacitors!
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
  for (const p of extraction.passives ?? []) {
    const modelSuffix = p.pdkModel ? ` ${p.pdkModel}` : '';
    lines.push(
      `${p.id} ${normalizeLvsNetName(p.netA)} ${normalizeLvsNetName(p.netB)} ${p.valueText}${modelSuffix}`
    );
  }
  return lines.join('\n');
}

/**
 * Collapses parallel layout MOSFET fingers sharing identical (type, gate, {source, drain}, L)
 * AND filters pure off-state lithography dummy fingers (G=D=S, or end dummies tied G=S in
 * parallel with an active finger on the exact same {D,S} and W/L) so LVS matches Schematic 1:1.
 */
export function foldParallelLayoutMosfets(
  mosfets: ExtractedMosfet[],
  refDevices?: RefMosfet[]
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

  // Track exact reference device counts & intentional tied-off/diode devices so LVS handles BOTH:
  //   - Multi-finger layout matching a single m=N schematic device (fold layout fingers -> 1)
  //   - Explicit N parallel identical schematic devices matching N layout devices (keep 1:1!)
  //   - Intentional G=D=S or diode-connected devices present in Schematic (never drop as dummies!)
  const refKeyCounts = new Map<string, number>();
  const refTiedOffBudget = new Map<string, number>();
  const refDiodeBudget = new Map<string, number>();
  if (refDevices) {
    for (const rd of refDevices) {
      const g = normalizeLvsNetName(rd.gateNet);
      const s = normalizeLvsNetName(rd.sourceNet);
      const d = normalizeLvsNetName(rd.drainNet);
      const sdSorted = s <= d ? `${s}|${d}` : `${d}|${s}`;
      const k = `${rd.type}::${g}::${sdSorted}::${rd.lLambda}`;
      refKeyCounts.set(k, (refKeyCounts.get(k) || 0) + 1);
      if (g && g === d && d === s) {
        const tk = `${rd.type}::${g}`;
        refTiedOffBudget.set(tk, (refTiedOffBudget.get(tk) || 0) + 1);
      } else if (g && d !== s && (g === d || g === s)) {
        const dk = `${rd.type}::${g}::${sdSorted}`;
        refDiodeBudget.set(dk, (refDiodeBudget.get(dk) || 0) + 1);
      }
    }
  }

  const makeFolded = (list: ExtractedMosfet[]): FoldedLayoutMosfet => {
    const first = list[0];
    const totalWUm = Number(list.reduce((s, x) => s + x.wUm, 0).toFixed(4));
    const totalWLambda = list.reduce((s, x) => s + x.wLambda, 0);
    return {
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
    };
  };

  const allFolded: FoldedLayoutMosfet[] = [];
  for (const [key, list] of groups.entries()) {
    const refCnt = refKeyCounts.get(key) ?? 0;
    if (list.length > 1 && refCnt === list.length) {
      for (const single of list) {
        allFolded.push(makeFolded([single]));
      }
    } else if (list.length > 1 && refCnt > 1) {
      // If Schematic explicitly has multiple parallel devices with distinct finger widths or bulks
      // (e.g. M1 W=6 M=2 + M2 W=10 M=1 generated by From Layout!), fold by (wLambda, bulkNet) so
      // LVS preserves exact 1:1 parity instead of over-merging distinct parallel transistors!
      const byWB = new Map<string, ExtractedMosfet[]>();
      for (const m of list) {
        const wbKey = `${m.wLambda}::${normalizeLvsNetName(m.bulkNet)}`;
        const arr = byWB.get(wbKey) || [];
        arr.push(m);
        byWB.set(wbKey, arr);
      }
      if (byWB.size === refCnt) {
        for (const subList of byWB.values()) {
          allFolded.push(makeFolded(subList));
        }
      } else {
        allFolded.push(makeFolded(list));
      }
    } else {
      allFolded.push(makeFolded(list));
    }
  }

  // Track active non-diode channels to identify genuine odd-finger off-state end dummies
  const activeParallelKeys = new Set<string>();
  for (const f of allFolded) {
    if (f.gateNet && f.drainNet && f.sourceNet && f.drainNet !== f.sourceNet) {
      if (f.gateNet !== f.drainNet && f.gateNet !== f.sourceNet) {
        const sd = f.sourceNet <= f.drainNet ? `${f.sourceNet}|${f.drainNet}` : `${f.drainNet}|${f.sourceNet}`;
        activeParallelKeys.add(`${f.type}::${sd}::${f.primaryMosfet.wLambda}::${f.lLambda}`);
      }
    }
  }

  return allFolded.filter((f) => {
    // 1. Pure off-state dummy (G = D = S): keep if Schematic explicitly expects such a tied-off device!
    if (f.gateNet && f.gateNet === f.drainNet && f.drainNet === f.sourceNet) {
      const tk = `${f.type}::${f.gateNet}`;
      const rem = refTiedOffBudget.get(tk) || 0;
      if (rem > 0) {
        refTiedOffBudget.set(tk, rem - 1);
        return true;
      }
      return false;
    }
    // 2. Odd-finger off-state end dummy: gate MUST be tied to OFF supply rail (VDD for PMOS, GND for NMOS)
    //    or explicit source pin-hint (:S / S) — NEVER drop a genuine diode-connected active load (e.g. G=D=MID, S=VDD)!
    if (
      f.gateNet &&
      f.drainNet !== f.sourceNet &&
      (f.gateNet === f.sourceNet || f.gateNet === f.drainNet)
    ) {
      const sd = f.sourceNet <= f.drainNet ? `${f.sourceNet}|${f.drainNet}` : `${f.drainNet}|${f.sourceNet}`;
      const dk = `${f.type}::${f.gateNet}::${sd}`;
      const remDiode = refDiodeBudget.get(dk) || 0;
      if (remDiode > 0) {
        refDiodeBudget.set(dk, remDiode - 1);
        return true;
      }
      const isOffRailGate =
        (f.type === 'pmos' && f.gateNet === 'VDD') ||
        (f.type === 'nmos' && f.gateNet === 'GND') ||
        f.gateNet === 'S' ||
        /:S$/i.test(f.gateNet);
      if (isOffRailGate && activeParallelKeys.has(`${f.type}::${sd}::${f.primaryMosfet.wLambda}::${f.lLambda}`)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Extracts normalized device designator token from a layout groupName
 * (e.g. "MN2 (NMOS 6/2λ)" -> "MN2", "R1 [sky130...] 2.0kΩ" -> "R1",
 * "U1:CMOS_INVERTER|MP1" -> "U1:CMOS_INVERTER|MP1").
 */
function extractGroupDeviceToken(groupName?: string): string | null {
  if (!groupName) return null;
  const trimmed = groupName.trim();
  if (!trimmed) return null;
  const tok = trimmed.split(/[\s([]+/)[0].toUpperCase();
  return tok || null;
}

/**
 * Matches either a flat device token ("MP1" === "MP1") OR a hierarchical instance+leaf token
 * ("U1:CMOS_INVERTER|MP1" <-> "M_XU1_P1" / "M_U1_MP1", "U_S1/U_A:INV|MP1" <-> "M_XU_S1_XU_A_P1")
 * so multiple identical unrouted sibling subcell instances NEVER cross-match in LVS or Ratsnest!
 */
function doesGroupTokenMatchRefId(groupTok: string | null, refId: string): boolean {
  if (!groupTok) return false;
  const r = refId.trim().toUpperCase();
  if (groupTok === r) return true;
  const pipeIdx = groupTok.lastIndexOf('|');
  if (pipeIdx > 0) {
    const pathPart = groupTok.slice(0, groupTok.indexOf(':'));
    const leafDev = groupTok.slice(pipeIdx + 1);
    if (!pathPart || !leafDev) return false;
    const segs = pathPart.split('/').filter(Boolean);
    const kindPrefix = leafDev[0]; // 'M', 'R', 'C'
    const leafTail = leafDev.slice(1);
    const xSegs = segs.map((s) => (s.startsWith('X') ? s : `X${s}`));
    const bareSegs = segs.map((s) => (s.startsWith('X') && s.length > 1 ? s.slice(1) : s));
    const candidates = [
      `${kindPrefix}_${xSegs.join('_')}_${leafTail}`,
      `${kindPrefix}_${xSegs.join('_')}_${leafDev}`,
      `${kindPrefix}_${bareSegs.join('_')}_${leafDev}`,
      `${kindPrefix}_${bareSegs.join('_')}_${leafTail}`,
      `${kindPrefix}_${segs.join('_')}_${leafDev}`,
      `${kindPrefix}_${segs.join('_')}_${leafTail}`,
    ];
    return candidates.includes(r);
  }
  return false;
}

/**
 * Finds the owning layout groupName token for an ExtractedMosfet by locating the poly box
 * covering its channel center.
 */
function findGroupTokenForMosfet(m: ExtractedMosfet, boxes: LayoutBox[]): string | null {
  const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
  const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
  for (const b of boxes) {
    if (
      b.groupName &&
      b.layer === 'poly' &&
      !b.isResistorBody &&
      cx >= Math.min(b.x1, b.x2) &&
      cx <= Math.max(b.x1, b.x2) &&
      cy >= Math.min(b.y1, b.y2) &&
      cy <= Math.max(b.y1, b.y2)
    ) {
      return extractGroupDeviceToken(b.groupName);
    }
  }
  return null;
}

/**
 * Finds the extracted physical electrical net at a given layout (x, y) pin coordinate,
 * preferring the requested layer if supplied, then conductive metal/poly/diff over well.
 */
function findExtractedNetAtPoint(
  x: number,
  y: number,
  extraction: ExtractionResult,
  preferredLayer?: LayerId
): { netId: string; netName: string } | null {
  let layerHit: { netId: string; netName: string } | null = null;
  let condHit: { netId: string; netName: string } | null = null;
  let fallback: { netId: string; netName: string } | null = null;
  for (const net of extraction.nets) {
    for (const t of net.tiles) {
      if (x >= t.x1 - 0.5 && x <= t.x2 + 0.5 && y >= t.y1 - 0.5 && y <= t.y2 + 0.5) {
        const res = { netId: net.id, netName: normalizeLvsNetName(net.name) };
        if (preferredLayer && t.layer === preferredLayer) {
          layerHit = res;
          break;
        }
        if (t.layer !== 'nwell' && !condHit) {
          condHit = res;
        } else if (!fallback) {
          fallback = res;
        }
      }
    }
    if (layerHit) return layerHit;
  }
  return condHit ?? fallback;
}

function passiveValuesWithinTol(
  kind: 'res' | 'cap',
  refValueStr: string,
  layoutSi: number,
  tolPercent = 25
): boolean {
  const defaultFallback = kind === 'res' ? 10000 : 50e-15;
  const raw = parseSpiceEngValue(refValueStr, defaultFallback);
  const refSi = kind === 'cap' && raw > 1e-6 ? raw * 1e-15 : raw;
  if (!(refSi > 0) || !(layoutSi > 0)) return true;
  return Math.abs(refSi - layoutSi) / Math.max(refSi, layoutSi) <= tolPercent / 100;
}

interface CircuitGraphMatchResult {
  foldedLayout: FoldedLayoutMosfet[];
  layoutPassives: ExtractedPassive[];
  refNetNames: Set<string>;
  layoutNetNames: Set<string>;
  labeledPrimaryLayoutNets: Set<string>;
  refToLayNet: Map<string, string>;
  mapRefNet: (rn: string) => string;
  matchedPairs: LvsMatchedPair[];
  unmatchedRefMos: RefMosfet[];
  unmatchedLayMos: FoldedLayoutMosfet[];
  matchedPassives: LvsMatchedPassive[];
  unmatchedRefPassives: RefPassive[];
  unmatchedLayPassives: ExtractedPassive[];
  mosGroupTokens: Map<string, string | null>;
}

/**
 * Unified Graph-Based Schematic ↔ Layout Matcher (Single Source of Truth!).
 * Used by BOTH `runLvsVerification` AND `computeRatsnestFlylines` so LVS diagnostics
 * and live Ratsnest guide lines ALWAYS agree 100% on MOSFETs, multi-finger folding,
 * symmetric S/D swaps, symmetric 2-terminal Passives, and anonymous internal nets!
 */
function matchCircuitGraph(
  refDevices: RefMosfet[],
  refPassives: RefPassive[],
  extraction: ExtractionResult,
  boxes: LayoutBox[],
  sizeTolPercent = 12
): CircuitGraphMatchResult {
  const foldedLayout = foldParallelLayoutMosfets(extraction.mosfets, refDevices);
  const layoutPassives = extraction.passives ?? [];

  const mosGroupTokens = new Map<string, string | null>();
  for (const lm of foldedLayout) {
    mosGroupTokens.set(lm.id, findGroupTokenForMosfet(lm.primaryMosfet, boxes));
  }

  // 1. Collect all net names across MOSFETs + Passives on both sides
  const layoutNetNames = new Set<string>();
  const labeledPrimaryLayoutNets = new Set<string>();
  for (const lm of foldedLayout) {
    layoutNetNames.add(lm.drainNet);
    layoutNetNames.add(lm.gateNet);
    layoutNetNames.add(lm.sourceNet);
  }
  for (const lp of layoutPassives) {
    layoutNetNames.add(normalizeLvsNetName(lp.netA));
    layoutNetNames.add(normalizeLvsNetName(lp.netB));
  }
  for (const n of extraction.nets) {
    const norm = normalizeLvsNetName(n.name);
    layoutNetNames.add(norm);
    if (n.isLabeled && !n.name.includes(':')) {
      labeledPrimaryLayoutNets.add(norm);
    }
  }

  const refNetNames = new Set<string>();
  for (const rd of refDevices) {
    if (rd.drainNet && rd.drainNet !== 'NC') refNetNames.add(rd.drainNet);
    if (rd.gateNet && rd.gateNet !== 'NC') refNetNames.add(rd.gateNet);
    if (rd.sourceNet && rd.sourceNet !== 'NC') refNetNames.add(rd.sourceNet);
  }
  for (const rp of refPassives) {
    if (rp.nodeA && rp.nodeA !== 'NC') refNetNames.add(rp.nodeA);
    if (rp.nodeB && rp.nodeB !== 'NC') refNetNames.add(rp.nodeB);
  }

  const isAutoNetName = (n: string) => /^N\d+$/i.test(n);

  // Seed refToLayNet with explicit power rails, user-named nets,
  // AND exact-matching hierarchical SREF nets (e.g. `I_DIFF_ABBA_NMOS_0:INP` imported via From Layout!).
  // Never pre-lock anonymous auto-generated N\d+ internal nets (even if SDL auto-stamped `N1`/`N2`
  // labels on internal routes!) — let Weisfeiler-Lehman graph refinement discover exact topological
  // equivalence even when hierarchical subcells renumber anonymous internal nodes (`N3` -> `N1`)!
  const refToLayNet = new Map<string, string>();
  for (const rn of refNetNames) {
    if (!layoutNetNames.has(rn)) continue;
    if (
      rn === 'VDD' ||
      rn === 'GND' ||
      !isAutoNetName(rn)
    ) {
      refToLayNet.set(rn, rn);
    }
  }
  // When a user wraps a whole Layout circuit with Make Subcell (`I_MY_SUBCELL_0:A`, `...:B`, `...:Y`),
  // uniquely match top-level clean port names (`A`, `B`, `Y`) to their single `:A` / `:B` / `:Y` layout net!
  const seededLaySet = new Set(refToLayNet.values());
  for (const rn of refNetNames) {
    if (refToLayNet.has(rn) || rn === 'VDD' || rn === 'GND' || isAutoNetName(rn) || rn.includes(':')) {
      continue;
    }
    const suffix = `:${rn}`;
    const matches = Array.from(layoutNetNames).filter(
      (ln) => !seededLaySet.has(ln) && ln.endsWith(suffix)
    );
    if (matches.length === 1) {
      refToLayNet.set(rn, matches[0]);
      seededLaySet.add(matches[0]);
    }
  }

  // Unified MOSFET + Passive structural signatures for anonymous internal net discovery
  // (e.g. Miller Op-Amp N3 <-> VMID, N2 <-> TAIL, ALU N1 <-> N30, RC filter N1 <-> n4!)
  // IMPORTANT: Both sides MUST use the exact same canonical color space (mapped nets keep
  // their mapped layout name; unmapped nets on BOTH ref AND layout become '?') so
  // Weisfeiler-Lehman multi-pass refinement converges symmetrically across deep chains!
  const buildNetSignatures = (
    mosList: Array<{ type: 'nmos' | 'pmos'; gateNet: string; sourceNet: string; drainNet: string }>,
    pasList: Array<{ kind: 'res' | 'cap'; a: string; b: string }>,
    knownRefMap?: Map<string, string>,
    knownLaySet?: Set<string>
  ) => {
    const sigs = new Map<string, string[]>();
    const addRole = (net: string, role: string) => {
      if (!net || net === 'NC') return;
      const arr = sigs.get(net) || [];
      arr.push(role);
      sigs.set(net, arr);
    };
    const tag = (net: string) =>
      knownLaySet
        ? knownLaySet.has(net)
          ? net
          : '?'
        : knownRefMap?.get(net) ?? '?';

    for (const d of mosList) {
      const gTag = tag(d.gateNet);
      const sdTags = [tag(d.sourceNet), tag(d.drainNet)].sort().join(',');
      addRole(d.gateNet, `${d.type}:G(SD=${sdTags})`);
      addRole(d.sourceNet, `${d.type}:SD(G=${gTag})`);
      addRole(d.drainNet, `${d.type}:SD(G=${gTag})`);
    }
    for (const p of pasList) {
      addRole(p.a, `${p.kind}:T(O=${tag(p.b)})`);
      addRole(p.b, `${p.kind}:T(O=${tag(p.a)})`);
    }
    const out = new Map<string, string>();
    for (const [k, arr] of sigs.entries()) {
      out.set(k, arr.sort().join('|'));
    }
    return out;
  };

  const refPasNorm = refPassives.map((p) => ({ kind: p.kind, a: p.nodeA, b: p.nodeB }));
  const layPasNorm = layoutPassives.map((p) => ({
    kind: p.kind,
    a: normalizeLvsNetName(p.netA),
    b: normalizeLvsNetName(p.netB),
  }));

  // Multi-pass Weisfeiler-Lehman fixpoint refinement (up to 32 passes for deep ALU / SoC logic chains).
  // Phase A: Strictly map UNIQUE structural matches (candidates.length === 1) until convergence.
  // Phase B: Only when Phase A stalls, break a symmetric tie (candidates.length > 1 && candidates.includes(rn))
  //          STRICTLY when all neighbor tags in rSig are already resolved (!rSig.includes('?')) — never guess
  //          on unresolved '?' signatures! — then resume Phase A.
  for (let pass = 0; pass < 32; pass++) {
    const usedLayNets = new Set(refToLayNet.values());
    const refSigs = buildNetSignatures(refDevices, refPasNorm, refToLayNet, undefined);
    const laySigs = buildNetSignatures(foldedLayout, layPasNorm, undefined, usedLayNets);
    let changed = false;

    for (const rn of refNetNames) {
      if (refToLayNet.has(rn)) continue;
      if (rn === 'VDD' || rn === 'GND') continue;
      const rSig = refSigs.get(rn);
      if (!rSig) continue;
      const candidates = Array.from(layoutNetNames).filter(
        (ln) =>
          !usedLayNets.has(ln) &&
          ln !== 'VDD' &&
          ln !== 'GND' &&
          laySigs.get(ln) === rSig
      );
      if (candidates.length === 1) {
        if (rSig.includes('|') || !rSig.includes('?')) {
          refToLayNet.set(rn, candidates[0]);
          usedLayNets.add(candidates[0]);
          changed = true;
        }
      }
    }

    if (!changed) {
      // Phase B: Symmetric tie-break ONLY on fully resolved (!rSig.includes('?')) signatures
      for (const rn of refNetNames) {
        if (refToLayNet.has(rn)) continue;
        if (rn === 'VDD' || rn === 'GND') continue;
        const rSig = refSigs.get(rn);
        if (!rSig || rSig.includes('?')) continue;
        const candidates = Array.from(layoutNetNames).filter(
          (ln) =>
            !usedLayNets.has(ln) &&
            ln !== 'VDD' &&
            ln !== 'GND' &&
            laySigs.get(ln) === rSig
        );
        if (candidates.length > 1 && candidates.includes(rn)) {
          refToLayNet.set(rn, rn);
          usedLayNets.add(rn);
          changed = true;
          break; // Re-run Phase A immediately after breaking one symmetry!
        }
      }
    }

    if (!changed) break;
  }

  // Final pass for symmetric floating auto-nets (degree-1 /^N\d+$/ on ref matched to degree-1
  // unlabeled/pin-hint floating passive terminal on layout, e.g. unwired PCell imported to Schematic).
  const refNetDegree = new Map<string, number>();
  const layNetDegree = new Map<string, number>();
  const bumpDeg = (m: Map<string, number>, n: string) => {
    if (!n || n === 'NC') return;
    m.set(n, (m.get(n) || 0) + 1);
  };
  for (const rd of refDevices) {
    bumpDeg(refNetDegree, rd.gateNet);
    bumpDeg(refNetDegree, rd.sourceNet);
    bumpDeg(refNetDegree, rd.drainNet);
  }
  for (const rp of refPassives) {
    bumpDeg(refNetDegree, rp.nodeA);
    bumpDeg(refNetDegree, rp.nodeB);
  }
  for (const lm of foldedLayout) {
    bumpDeg(layNetDegree, lm.gateNet);
    bumpDeg(layNetDegree, lm.sourceNet);
    bumpDeg(layNetDegree, lm.drainNet);
  }
  for (const lp of layoutPassives) {
    bumpDeg(layNetDegree, normalizeLvsNetName(lp.netA));
    bumpDeg(layNetDegree, normalizeLvsNetName(lp.netB));
  }

  const usedLayForFloat = new Set(refToLayNet.values());
  const usedLayPasFloat = new Set<number>();
  for (const rp of refPassives) {
    const aFloat =
      isAutoNetName(rp.nodeA) &&
      !refToLayNet.has(rp.nodeA) &&
      (refNetDegree.get(rp.nodeA) || 0) === 1;
    const bFloat =
      isAutoNetName(rp.nodeB) &&
      !refToLayNet.has(rp.nodeB) &&
      (refNetDegree.get(rp.nodeB) || 0) === 1;
    if (!aFloat && !bFloat) continue;
    const refFallback = rp.kind === 'res' ? 10000 : 50e-15;
    const rawVal = parseSpiceEngValue(rp.value, refFallback);
    const refSi = rp.kind === 'cap' && rawVal > 1e-6 ? rawVal * 1e-15 : rawVal;

    let bestLpIdx = -1;
    let bestErr = Infinity;
    layoutPassives.forEach((lp, lIdx) => {
      if (usedLayPasFloat.has(lIdx) || lp.kind !== rp.kind) return;
      const lA = normalizeLvsNetName(lp.netA);
      const lB = normalizeLvsNetName(lp.netB);
      const lAFloat =
        !labeledPrimaryLayoutNets.has(lA) &&
        !usedLayForFloat.has(lA) &&
        (layNetDegree.get(lA) || 0) === 1;
      const lBFloat =
        !labeledPrimaryLayoutNets.has(lB) &&
        !usedLayForFloat.has(lB) &&
        (layNetDegree.get(lB) || 0) === 1;
      if (aFloat && bFloat) {
        if (!lAFloat || !lBFloat || lA === lB) return;
      } else if (aFloat) {
        const mappedB = refToLayNet.get(rp.nodeB) ?? rp.nodeB;
        if (!((lAFloat && lB === mappedB) || (lBFloat && lA === mappedB))) return;
      } else if (bFloat) {
        const mappedA = refToLayNet.get(rp.nodeA) ?? rp.nodeA;
        if (!((lBFloat && lA === mappedA) || (lAFloat && lB === mappedA))) return;
      }
      const err =
        refSi > 0 && lp.valueSi > 0 ? Math.abs(refSi - lp.valueSi) / Math.max(refSi, lp.valueSi) : 0;
      if (err < bestErr) {
        bestErr = err;
        bestLpIdx = lIdx;
      }
    });
    if (bestLpIdx >= 0) {
      usedLayPasFloat.add(bestLpIdx);
      const lp = layoutPassives[bestLpIdx];
      const lA = normalizeLvsNetName(lp.netA);
      const lB = normalizeLvsNetName(lp.netB);
      if (aFloat && bFloat) {
        refToLayNet.set(rp.nodeA, lA);
        refToLayNet.set(rp.nodeB, lB);
        usedLayForFloat.add(lA);
        usedLayForFloat.add(lB);
      } else if (aFloat) {
        const mappedB = refToLayNet.get(rp.nodeB) ?? rp.nodeB;
        const target = lB === mappedB ? lA : lB;
        refToLayNet.set(rp.nodeA, target);
        usedLayForFloat.add(target);
      } else if (bFloat) {
        const mappedA = refToLayNet.get(rp.nodeA) ?? rp.nodeA;
        const target = lA === mappedA ? lB : lA;
        refToLayNet.set(rp.nodeB, target);
        usedLayForFloat.add(target);
      }
    }
  }

  const mapRefNet = (rn: string) => refToLayNet.get(rn) ?? rn;
  const sdMatch = (rS: string, rD: string, lS: string, lD: string) =>
    (rS === lS && rD === lD) || (rS === lD && rD === lS);
  const pasMatch = (rA: string, rB: string, lA: string, lB: string) =>
    (rA === lA && rB === lB) || (rA === lB && rB === lA);

  const withinTol = (a: number, b: number) => {
    if (a <= 0 || b <= 0) return true;
    return Math.abs(a - b) / Math.max(a, b) <= sizeTolPercent / 100;
  };

  // 2. Match MOSFETs: Pass A (exact topology), Pass B (groupName + highest pin overlap)
  const matchedLayIndices = new Set<number>();
  const matchedRefIndices = new Set<number>();
  const matchedPairs: LvsMatchedPair[] = [];

  refDevices.forEach((rd, rIdx) => {
    const rg = mapRefNet(rd.gateNet);
    const rs = mapRefNet(rd.sourceNet);
    const rdNet = mapRefNet(rd.drainNet);
    const rdTok = rd.id.trim().toUpperCase();

    let bestIdx = -1;
    let bestCost = Infinity;
    foldedLayout.forEach((lm, lIdx) => {
      if (matchedLayIndices.has(lIdx)) return;
      if (lm.type !== rd.type) return;
      if (lm.gateNet !== rg) return;
      if (!sdMatch(rs, rdNet, lm.sourceNet, lm.drainNet)) return;
      const groupBonus = doesGroupTokenMatchRefId(mosGroupTokens.get(lm.id) ?? null, rdTok)
        ? -1000
        : 0;
      const err = Math.abs(lm.wUm - rd.wUm) + Math.abs(lm.lUm - rd.lUm) * 10 + groupBonus;
      if (err < bestCost) {
        bestCost = err;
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
        pinMatch: true,
      });
    }
  });

  // Pass B1: Exact groupName token match for unmatched same-type MOSFETs (e.g. newly ECO-placed MN2!)
  refDevices.forEach((rd, rIdx) => {
    if (matchedRefIndices.has(rIdx)) return;
    const rdTok = rd.id.trim().toUpperCase();
    const hitIdx = foldedLayout.findIndex(
      (lm, lIdx) =>
        !matchedLayIndices.has(lIdx) &&
        lm.type === rd.type &&
        doesGroupTokenMatchRefId(mosGroupTokens.get(lm.id) ?? null, rdTok)
    );
    if (hitIdx >= 0) {
      matchedRefIndices.add(rIdx);
      matchedLayIndices.add(hitIdx);
      const lm = foldedLayout[hitIdx];
      matchedPairs.push({
        ref: rd,
        layout: lm,
        wMatch: withinTol(rd.wUm, lm.wUm),
        lMatch: withinTol(rd.lUm, lm.lUm),
        pinMatch: false,
      });
    }
  });

  // Pass B2: Highest pin overlap for remaining unmatched MOSFETs
  const unmatchedRefMos: RefMosfet[] = [];
  refDevices.forEach((rd, rIdx) => {
    if (matchedRefIndices.has(rIdx)) return;
    const rg = mapRefNet(rd.gateNet);
    const rs = mapRefNet(rd.sourceNet);
    const rdNet = mapRefNet(rd.drainNet);

    let bestIdx = -1;
    let bestScore = -Infinity;
    foldedLayout.forEach((lm, lIdx) => {
      if (matchedLayIndices.has(lIdx)) return;
      if (lm.type !== rd.type) return;
      let score = 1;
      if (lm.gateNet === rg) score += 4;
      if (lm.sourceNet === rs || lm.sourceNet === rdNet) score += 2;
      if (lm.drainNet === rs || lm.drainNet === rdNet) score += 2;
      score -= (Math.abs(lm.wUm - rd.wUm) + Math.abs(lm.lUm - rd.lUm) * 5) * 0.05;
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
    } else {
      unmatchedRefMos.push(rd);
    }
  });

  const unmatchedLayMos: FoldedLayoutMosfet[] = foldedLayout.filter(
    (_, lIdx) => !matchedLayIndices.has(lIdx)
  );

  // 3. Match Passives (Symmetric 2-terminal R & C!) using extracted layout passives directly!
  const matchedLayPasIndices = new Set<number>();
  const matchedRefPasIndices = new Set<number>();
  const matchedPassives: LvsMatchedPassive[] = [];

  const stripDeviceHintNet = (raw: string): string => {
    const trimmed = raw.trim();
    const idx = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf('.'));
    const suffix = idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
    return normalizeLvsNetName(suffix);
  };

  const evalPassiveOrientation = (rp: RefPassive, lp: ExtractedPassive) => {
    const rA = mapRefNet(rp.nodeA);
    const rB = mapRefNet(rp.nodeB);
    const lA = normalizeLvsNetName(lp.netA);
    const lB = normalizeLvsNetName(lp.netB);
    const scoreNormal = (rA === lA ? 1 : 0) + (rB === lB ? 1 : 0);
    const scoreSwapped = (rA === lB ? 1 : 0) + (rB === lA ? 1 : 0);

    // When neither terminal is physically wired yet (unrouted SDL hints like R1:IN / R1:OUT),
    // break orientation ties by matching the hint suffix so mirroring/rotating R1 keeps flylines glued to R1:OUT!
    let swappedPins = scoreSwapped > scoreNormal;
    if (scoreSwapped === scoreNormal) {
      const hA = stripDeviceHintNet(lp.netA);
      const hB = stripDeviceHintNet(lp.netB);
      const hintNormal = (rA === hA ? 1 : 0) + (rB === hB ? 1 : 0);
      const hintSwapped = (rA === hB ? 1 : 0) + (rB === hA ? 1 : 0);
      if (hintSwapped !== hintNormal) {
        swappedPins = hintSwapped > hintNormal;
      }
    }

    const exact = pasMatch(rA, rB, lA, lB);
    return {
      exact,
      swappedPins,
      overlap: Math.max(scoreNormal, scoreSwapped),
    };
  };

  // Passive Pass A: Exact topological match (symmetric!) preferring designator + closest value
  refPassives.forEach((rp, rIdx) => {
    const rpTok = rp.id.trim().toUpperCase();
    const refFallback = rp.kind === 'res' ? 10000 : 50e-15;
    const rawVal = parseSpiceEngValue(rp.value, refFallback);
    const refSi = rp.kind === 'cap' && rawVal > 1e-6 ? rawVal * 1e-15 : rawVal;

    let bestIdx = -1;
    let bestCost = Infinity;
    let bestSwap = false;
    layoutPassives.forEach((lp, lIdx) => {
      if (matchedLayPasIndices.has(lIdx)) return;
      if (lp.kind !== rp.kind) return;
      const ev = evalPassiveOrientation(rp, lp);
      if (!ev.exact) return;
      const lpTok = extractGroupDeviceToken(lp.groupName);
      const nameBonus =
        doesGroupTokenMatchRefId(lpTok, rpTok) || lp.id.toUpperCase() === rpTok ? -1000 : 0;
      const relErr =
        refSi > 0 && lp.valueSi > 0 ? Math.abs(refSi - lp.valueSi) / Math.max(refSi, lp.valueSi) : 0;
      const cost = nameBonus + relErr;
      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = lIdx;
        bestSwap = ev.swappedPins;
      }
    });

    if (bestIdx >= 0) {
      matchedRefPasIndices.add(rIdx);
      matchedLayPasIndices.add(bestIdx);
      const lp = layoutPassives[bestIdx];
      matchedPassives.push({
        ref: rp,
        layout: lp,
        pinMatch: true,
        valueMatch: passiveValuesWithinTol(rp.kind, rp.value, lp.valueSi, 25),
        swappedPins: bestSwap,
      });
    }
  });

  // Passive Pass B1: Exact designator match (e.g. unwired R1 / C1 from ECO or SDL!)
  refPassives.forEach((rp, rIdx) => {
    if (matchedRefPasIndices.has(rIdx)) return;
    const rpTok = rp.id.trim().toUpperCase();
    const hitIdx = layoutPassives.findIndex((lp, lIdx) => {
      if (matchedLayPasIndices.has(lIdx) || lp.kind !== rp.kind) return false;
      const grpTok = extractGroupDeviceToken(lp.groupName);
      return lp.id.toUpperCase() === rpTok || doesGroupTokenMatchRefId(grpTok, rpTok);
    });
    if (hitIdx >= 0) {
      matchedRefPasIndices.add(rIdx);
      matchedLayPasIndices.add(hitIdx);
      const lp = layoutPassives[hitIdx];
      const ev = evalPassiveOrientation(rp, lp);
      matchedPassives.push({
        ref: rp,
        layout: lp,
        pinMatch: ev.exact,
        valueMatch: passiveValuesWithinTol(rp.kind, rp.value, lp.valueSi, 25),
        swappedPins: ev.swappedPins,
      });
    }
  });

  // Passive Pass B2: Best same-kind match by pin overlap & closest value (covers PCellModal / renamed passives!)
  const unmatchedRefPassives: RefPassive[] = [];
  refPassives.forEach((rp, rIdx) => {
    if (matchedRefPasIndices.has(rIdx)) return;
    const refFallback = rp.kind === 'res' ? 10000 : 50e-15;
    const rawVal = parseSpiceEngValue(rp.value, refFallback);
    const refSi = rp.kind === 'cap' && rawVal > 1e-6 ? rawVal * 1e-15 : rawVal;

    let bestIdx = -1;
    let bestScore = -Infinity;
    let bestSwap = false;
    layoutPassives.forEach((lp, lIdx) => {
      if (matchedLayPasIndices.has(lIdx) || lp.kind !== rp.kind) return;
      const ev = evalPassiveOrientation(rp, lp);
      const relErr =
        refSi > 0 && lp.valueSi > 0 ? Math.abs(refSi - lp.valueSi) / Math.max(refSi, lp.valueSi) : 0;
      const score = ev.overlap * 10 - relErr;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = lIdx;
        bestSwap = ev.swappedPins;
      }
    });

    if (bestIdx >= 0) {
      matchedRefPasIndices.add(rIdx);
      matchedLayPasIndices.add(bestIdx);
      const lp = layoutPassives[bestIdx];
      const ev = evalPassiveOrientation(rp, lp);
      matchedPassives.push({
        ref: rp,
        layout: lp,
        pinMatch: ev.exact,
        valueMatch: passiveValuesWithinTol(rp.kind, rp.value, lp.valueSi, 25),
        swappedPins: bestSwap,
      });
    } else {
      unmatchedRefPassives.push(rp);
    }
  });

  const unmatchedLayPassives: ExtractedPassive[] = layoutPassives.filter(
    (_, lIdx) => !matchedLayPasIndices.has(lIdx)
  );

  return {
    foldedLayout,
    layoutPassives,
    refNetNames,
    layoutNetNames,
    labeledPrimaryLayoutNets,
    refToLayNet,
    mapRefNet,
    matchedPairs,
    unmatchedRefMos,
    unmatchedLayMos,
    matchedPassives,
    unmatchedRefPassives,
    unmatchedLayPassives,
    mosGroupTokens,
  };
}

/**
 * Runs full graph-based Layout-vs-Schematic (LVS) verification comparing
 * parsed Reference SPICE devices (MOSFETs + R/C Passives) against the extracted Layout.
 */
export function runLvsVerification(
  refDevices: RefMosfet[],
  extraction: ExtractionResult,
  lang: Language = 'en',
  sizeTolPercent = 12,
  refPassives: RefPassive[] = [],
  boxes: LayoutBox[] = [],
  _labels: LayoutLabel[] = []
): LvsReport {
  const layoutPassivesCount = extraction.passives?.length ?? 0;
  if (refDevices.length === 0 && refPassives.length === 0) {
    return {
      status: 'empty',
      refDeviceCount: 0,
      layoutRawDeviceCount: extraction.mosfets.length + layoutPassivesCount,
      layoutFoldedDeviceCount: 0,
      matchedCount: 0,
      refMosCount: 0,
      refPassiveCount: 0,
      layoutMosCount: 0,
      layoutPassiveCount: layoutPassivesCount,
      matchedMosCount: 0,
      matchedPassiveCount: 0,
      matchedPairs: [],
      matchedPassives: [],
      issues: [],
      netSummaries: [],
    };
  }

  const graph = matchCircuitGraph(refDevices, refPassives, extraction, boxes, sizeTolPercent);
  const {
    foldedLayout,
    layoutPassives,
    refNetNames,
    labeledPrimaryLayoutNets,
    mapRefNet,
    matchedPairs,
    unmatchedRefMos,
    unmatchedLayMos,
    matchedPassives,
    unmatchedRefPassives,
    unmatchedLayPassives,
  } = graph;

  const issues: LvsIssue[] = [];
  let issueIdx = 1;
  const sdMatch = (rS: string, rD: string, lS: string, lD: string) =>
    (rS === lS && rD === lD) || (rS === lD && rD === lS);

  // 1. MOSFET diagnostics (size warnings, pin mismatches, missing, extra)
  for (const mp of matchedPairs) {
    const { ref: rd, layout: lm } = mp;
    if (mp.pinMatch) {
      if (!mp.wMatch || !mp.lMatch) {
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
    } else {
      const rg = mapRefNet(rd.gateNet);
      const rs = mapRefNet(rd.sourceNet);
      const rdNet = mapRefNet(rd.drainNet);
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
    }
  }

  for (const rd of unmatchedRefMos) {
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

  for (const lm of unmatchedLayMos) {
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
  }

  // 2. Passive diagnostics (value warnings, pin mismatches, missing, extra)
  for (const mp of matchedPassives) {
    const { ref: rp, layout: lp, swappedPins } = mp;
    const layNetForA = normalizeLvsNetName(swappedPins ? lp.netB : lp.netA);
    const layNetForB = normalizeLvsNetName(swappedPins ? lp.netA : lp.netB);

    if (mp.pinMatch) {
      if (!mp.valueMatch) {
        issues.push({
          id: `LVS-${issueIdx++}`,
          severity: 'warning',
          code: 'SIZE_MISMATCH',
          title:
            lang === 'en'
              ? `Passive Value Differs: ${rp.id} ↔ ${lp.id}`
              : `Pasif Değer Farkı: ${rp.id} ↔ ${lp.id}`,
          message:
            lang === 'en'
              ? `Schematic ${rp.id} specifies ${rp.value}, while extracted Layout ${lp.id} is ${lp.valueText}.`
              : `Şemada ${rp.id} değeri ${rp.value}, Layout’ta çıkarılan ${lp.id} değeri ${lp.valueText}.`,
          highlightNetName: lp.netA,
        });
      }
    } else {
      const expA = mapRefNet(rp.nodeA);
      const expB = mapRefNet(rp.nodeB);
      if (rp.nodeA && rp.nodeA !== 'NC' && layNetForA !== expA) {
        issues.push({
          id: `LVS-${issueIdx++}`,
          severity: 'error',
          code: 'NET_OPEN',
          title:
            lang === 'en'
              ? `Unconnected Passive Pin: ${rp.id}.1 → ${rp.nodeA}`
              : `Bağlanmamış Pasif Ucu: ${rp.id}.1 → ${rp.nodeA}`,
          message:
            lang === 'en'
              ? `${rp.id} (${lp.id}) terminal 1 must connect to net "${rp.nodeA}" (currently on "${layNetForA}").`
              : `${rp.id} (${lp.id}) 1. ucu "${rp.nodeA}" düğümüne bağlanmalı (şu an "${layNetForA}" üzerinde).`,
          highlightNetName: labeledPrimaryLayoutNets.has(expA) ? expA : rp.nodeA,
        });
      }
      if (rp.nodeB && rp.nodeB !== 'NC' && layNetForB !== expB) {
        issues.push({
          id: `LVS-${issueIdx++}`,
          severity: 'error',
          code: 'NET_OPEN',
          title:
            lang === 'en'
              ? `Unconnected Passive Pin: ${rp.id}.2 → ${rp.nodeB}`
              : `Bağlanmamış Pasif Ucu: ${rp.id}.2 → ${rp.nodeB}`,
          message:
            lang === 'en'
              ? `${rp.id} (${lp.id}) terminal 2 must connect to net "${rp.nodeB}" (currently on "${layNetForB}").`
              : `${rp.id} (${lp.id}) 2. ucu "${rp.nodeB}" düğümüne bağlanmalı (şu an "${layNetForB}" üzerinde).`,
          highlightNetName: labeledPrimaryLayoutNets.has(expB) ? expB : rp.nodeB,
        });
      }
    }
  }

  for (const rp of unmatchedRefPassives) {
    issues.push({
      id: `LVS-${issueIdx++}`,
      severity: 'error',
      code: 'MISSING_DEVICE',
      title:
        lang === 'en'
          ? `Missing Passive in Layout: ${rp.id} (${rp.value})`
          : `Layout’ta Eksik Pasif Eleman: ${rp.id} (${rp.value})`,
      message:
        lang === 'en'
          ? `Schematic requires ${rp.kind === 'res' ? 'Resistor' : 'Capacitor'} ${rp.id} (${rp.value}) between ${rp.nodeA} and ${rp.nodeB}, not found in layout.`
          : `Şemadaki ${rp.id} (${rp.value}, ${rp.nodeA}–${rp.nodeB}) elemanı Layout’ta bulunamadı.`,
    });
  }

  for (const lp of unmatchedLayPassives) {
    issues.push({
      id: `LVS-${issueIdx++}`,
      severity: 'error',
      code: 'EXTRA_DEVICE',
      title:
        lang === 'en'
          ? `Extra Unmatched Passive in Layout: ${lp.id} (${lp.valueText})`
          : `Layout’ta Fazla Pasif Eleman: ${lp.id} (${lp.valueText})`,
      message:
        lang === 'en'
          ? `Layout contains extra ${lp.kind === 'res' ? 'Resistor' : 'Capacitor'} ${lp.id} (${lp.valueText}, ${lp.netA}–${lp.netB}) not present in the reference schematic.`
          : `Çizimde referans şemada olmayan fazladan ${lp.id} (${lp.valueText}, ${lp.netA}–${lp.netB}) bulunuyor.`,
      highlightNetName: lp.netA,
    });
  }

  // 3. Detect Net Shorts & Opens across ALL matched devices (MOSFETs + Passives!)
  const refNetToObservedLay = new Map<string, Set<string>>();
  const layNetToObservedRef = new Map<string, Set<string>>();
  const recordObs = (rn: string, ln: string) => {
    if (!rn || rn === 'NC' || !ln) return;
    if (!refNetToObservedLay.has(rn)) refNetToObservedLay.set(rn, new Set());
    refNetToObservedLay.get(rn)!.add(ln);
    if (!layNetToObservedRef.has(ln)) layNetToObservedRef.set(ln, new Set());
    layNetToObservedRef.get(ln)!.add(rn);
  };

  for (const mp of matchedPairs) {
    recordObs(mp.ref.gateNet, mp.layout.gateNet);
    const normScore =
      (mapRefNet(mp.ref.sourceNet) === mp.layout.sourceNet ? 1 : 0) +
      (mapRefNet(mp.ref.drainNet) === mp.layout.drainNet ? 1 : 0);
    const swapScore =
      (mapRefNet(mp.ref.sourceNet) === mp.layout.drainNet ? 1 : 0) +
      (mapRefNet(mp.ref.drainNet) === mp.layout.sourceNet ? 1 : 0);
    if (swapScore > normScore) {
      recordObs(mp.ref.sourceNet, mp.layout.drainNet);
      recordObs(mp.ref.drainNet, mp.layout.sourceNet);
    } else {
      recordObs(mp.ref.sourceNet, mp.layout.sourceNet);
      recordObs(mp.ref.drainNet, mp.layout.drainNet);
    }
  }

  for (const mp of matchedPassives) {
    const layNetA = normalizeLvsNetName(mp.swappedPins ? mp.layout.netB : mp.layout.netA);
    const layNetB = normalizeLvsNetName(mp.swappedPins ? mp.layout.netA : mp.layout.netB);
    recordObs(mp.ref.nodeA, layNetA);
    recordObs(mp.ref.nodeB, layNetB);
  }

  const splitNets = extraction.splitNets ?? [];
  const shortedLabels = extraction.shortedLabels ?? [];
  const splitByNormLabel = new Map(
    splitNets.map((sn) => [normalizeLvsNetName(sn.label), sn])
  );
  const shortedNormLabels = new Set<string>();

  // 3A. Physical Shorted Pin Labels (Multiple Distinct Primary Labels on Same Conductor)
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

  // 3B. Physical Split-Net (Duplicated Primary Label on Unconnected Islands)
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
      const expected = mapRefNet(rn);
      if (sharedWith.length > 1 || shortedNormLabels.has(rn)) {
        status = 'short';
      } else if (obsLay[0] === expected) {
        status = 'matched';
      } else {
        status = 'open';
      }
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

  const hasErrors = issues.some((i) => i.severity === 'error');
  const matchedMosCount = matchedPairs.filter((p) => p.pinMatch).length;
  const matchedPassiveCount = matchedPassives.filter((p) => p.pinMatch).length;
  const totalRefDevices = refDevices.length + refPassives.length;
  const totalMatched = matchedMosCount + matchedPassiveCount;
  const pass =
    !hasErrors &&
    matchedMosCount === refDevices.length &&
    foldedLayout.length === refDevices.length &&
    matchedPassiveCount === refPassives.length &&
    layoutPassives.length === refPassives.length;

  return {
    status: pass ? 'pass' : 'fail',
    refDeviceCount: totalRefDevices,
    layoutRawDeviceCount: extraction.mosfets.length + layoutPassives.length,
    layoutFoldedDeviceCount: foldedLayout.length + layoutPassives.length,
    matchedCount: totalMatched,
    refMosCount: refDevices.length,
    refPassiveCount: refPassives.length,
    layoutMosCount: foldedLayout.length,
    layoutPassiveCount: layoutPassives.length,
    matchedMosCount,
    matchedPassiveCount,
    matchedPairs,
    matchedPassives,
    issues,
    netSummaries,
  };
}

/**
 * Shared PDK-exact physical passive PCell builder used by both SDL Auto-Builder and ECO Sync.
 * Guarantees distinct terminal pin hints (fixing the MIM CM/CP label bug and shorted-pin collisions!).
 */
function buildPhysicalPassivePCell(
  pas: RefPassive,
  tech: TechFile
): {
  pcell: ReturnType<typeof generatePolyResPCell>;
  groupName: string;
  topology: 'poly_res' | 'mim' | 'mom';
  solvedSi: number;
  pdkModelName: string;
} {
  if (pas.kind === 'res') {
    const targetOhms = parseSpiceEngValue(pas.value, 10000);
    const model = pickDefaultResistorModel(targetOhms, tech, pas.modelName);
    const solved = solveResistorGeometry(targetOhms, model, tech);
    const pcell = generatePolyResPCell(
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
    return {
      pcell,
      groupName: `${pas.id} [${model.pdkModelName}] ${actualTxt}`,
      topology: 'poly_res',
      solvedSi: solved.actualOhms,
      pdkModelName: model.pdkModelName,
    };
  }

  const targetF = parseSpiceEngValue(pas.value, 50e-15);
  const targetFf = targetF > 1e-6 ? targetF : targetF * 1e15;
  const model = pickDefaultCapacitorModel(tech, pas.modelName);
  const solved = solveCapacitorGeometry(targetFf, model, tech);
  const pcell =
    solved.topology === 'mim'
      ? generateMimCapPCell(
          {
            kind: 'mim_cap',
            widthLambda: solved.widthLambda ?? 20,
            lengthLambda: solved.lengthLambda ?? 20,
            areaCapFfPerUm2: model.areaCapFfPerUm2,
            perimCapFfPerUm: model.perimCapFfPerUm,
            pdkModelName: model.pdkModelName,
          },
          tech
        )
      : generateMomCapPCell(
          {
            kind: 'mom_cap',
            fingers: solved.fingers ?? 6,
            fingerLengthLambda: solved.fingerLengthLambda ?? 16,
            metalLevels: (solved.metalLevels ?? 2) as 1 | 2 | 3,
          },
          tech
        );
  return {
    pcell,
    groupName: `${pas.id} [${model.pdkModelName}] ${solved.actualFf}fF`,
    topology: solved.topology,
    solvedSi: solved.actualFf * 1e-15,
    pdkModelName: model.pdkModelName,
  };
}

function makePassivePinHintLabel(pas: RefPassive, pinIndex: 0 | 1): string {
  const termNet = pinIndex === 0 ? pas.nodeA : pas.nodeB;
  const otherNet = pinIndex === 0 ? pas.nodeB : pas.nodeA;
  if (!termNet || termNet === 'NC') {
    return `${pas.id}:${pinIndex + 1}`;
  }
  if (termNet === otherNet) {
    return `${pas.id}:${termNet}_${pinIndex + 1}`;
  }
  return `${pas.id}:${termNet}`;
}

function makeMosfetPinHintLabels(dev: RefMosfet): {
  gateLabel: string;
  drainLabel: string;
  sourceLabel: string;
} {
  const g = dev.gateNet || 'G';
  const d = dev.drainNet || 'D';
  const s = dev.sourceNet || 'S';
  const dupG = g === d || g === s;
  const dupD = d === g || d === s;
  const dupS = s === g || s === d;
  return {
    gateLabel: dupG ? `${dev.id}:G_${g}` : `${dev.id}:${g}`,
    drainLabel: dupD ? `${dev.id}:D_${d}` : `${dev.id}:${d}`,
    sourceLabel: dupS ? `${dev.id}:S_${s}` : `${dev.id}:${s}`,
  };
}

/**
 * Schematic-Driven Layout (SDL — "Generate All From Source"):
 * Automatically generates DRC-clean MOSFET PCells AND physical PDK Passives (Poly Resistors,
 * MIM/MOM Capacitors) from a parsed SPICE netlist, placing PMOS + Passives above an obstacle-free
 * multi-layer horizontal routing channel and NMOS below, bounded by VDD/GND supply buses.
 *
 * When `autoRoute = true`, runs a collision-free Multi-Layer Channel Auto-Router
 * (Metal 1 + Via1 + Metal 2 + Metal 3 overpass + MIM/MOM breakouts) that routes ALL MOSFETs
 * AND ALL Passives to 0 DRC & LVS CLEAN!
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

  // Respect PDK upper-metal minimum widths (e.g. 5λ/6λ M3 or M4 decks); preserves exact 4λ width when minWidth <= 4λ.
  const m3HalfW = Math.max(2, Math.ceil((tech.layers.metal3?.minWidthLambda ?? 4) / 2));
  const m4HalfW = Math.max(2, Math.ceil((tech.layers.metal4?.minWidthLambda ?? 4) / 2));

  const pmosList = refDevices.filter((d) => d.type === 'pmos');
  const nmosList = refDevices.filter((d) => d.type === 'nmos');

  // Collect ALL unique non-supply signal nets across BOTH MOSFETs AND Passives!
  const signalNetSet = new Set<string>();
  let usesVdd = pmosList.length > 0;
  let usesGnd = nmosList.length > 0;
  for (const d of refDevices) {
    for (const nn of [d.gateNet, d.sourceNet, d.drainNet]) {
      if (nn === 'VDD') usesVdd = true;
      else if (nn === 'GND') usesGnd = true;
      else if (nn && nn !== 'NC') signalNetSet.add(nn);
    }
  }
  for (const p of refPassives) {
    for (const nn of [p.nodeA, p.nodeB]) {
      if (nn === 'VDD') usesVdd = true;
      else if (nn === 'GND') usesGnd = true;
      else if (nn && nn !== 'NC') signalNetSet.add(nn);
    }
  }
  const signalNets = Array.from(signalNetSet).sort();

  const outBoxes: LayoutBox[] = [];
  const outLabels: LayoutLabel[] = [];

  interface PlacedPin {
    devId: string;
    role: string;
    netName: string;
    x: number;
    y: number;
    row: 'nmos' | 'pmos' | 'passive';
  }
  const placedPins: PlacedPin[] = [];

  const ts = Date.now().toString(36);
  const gapX = 14;
  const placeRow = (devs: RefMosfet[], baseY: number, startX: number, rowTag: 'nmos' | 'pmos') => {
    let curX = startX;
    let maxH = 0;

    devs.forEach((dev, idx) => {
      const fingers = dev.wLambda > 16 ? Math.min(8, Math.ceil(dev.wLambda / 12)) : 1;
      const wPerF = Math.max(4, Math.round(dev.wLambda / fingers));
      const explicitPdkModel =
        dev.modelName && !/^(?:nmos|pmos|nfet|pfet)$/i.test(dev.modelName.trim())
          ? dev.modelName.trim()
          : undefined;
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
          ...(explicitPdkModel ? { pdkModelName: explicitPdkModel } : {}),
        },
        tech
      );

      const hints = makeMosfetPinHintLabels(dev);
      const sdlMosPcellParams = pcell.cell.pcellParams
        ? {
            ...pcell.cell.pcellParams,
            gateLabel: hints.gateLabel,
            drainLabel: hints.drainLabel,
            sourceLabel: hints.sourceLabel,
          }
        : undefined;
      const gid = `sdl-${dev.id}-${ts}-${idx}`;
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
          ...(sdlMosPcellParams ? { pcellParams: sdlMosPcellParams } : {}),
        });
      }

      // Extract exact Metal 1 pin coordinates from temporary __G__/__S__/__D__ markers
      for (let li = 0; li < pcell.cell.labels.length; li++) {
        const lbl = pcell.cell.labels[li];
        const px = lbl.x + curX;
        const py = lbl.y + baseY;
        if (lbl.text === '__G__') {
          placedPins.push({ devId: dev.id, role: 'G', netName: dev.gateNet, x: px, y: py, row: rowTag });
          if (!autoRoute) {
            outLabels.push({
              ...lbl,
              id: `${gid}-l${li}`,
              x: px,
              y: py,
              text: hints.gateLabel,
              groupId: gid,
              groupName: dev.id,
            });
          }
        } else if (lbl.text === '__S__') {
          placedPins.push({ devId: dev.id, role: 'S', netName: dev.sourceNet, x: px, y: py, row: rowTag });
          if (!autoRoute) {
            outLabels.push({
              ...lbl,
              id: `${gid}-l${li}`,
              x: px,
              y: py,
              text: hints.sourceLabel,
              groupId: gid,
              groupName: dev.id,
            });
          }
        } else if (lbl.text === '__D__') {
          placedPins.push({ devId: dev.id, role: 'D', netName: dev.drainNet, x: px, y: py, row: rowTag });
          if (!autoRoute) {
            outLabels.push({
              ...lbl,
              id: `${gid}-l${li}`,
              x: px,
              y: py,
              text: hints.drainLabel,
              groupId: gid,
              groupName: dev.id,
            });
          }
        }
      }

      curX += pcell.widthLambda + gapX;
      maxH = Math.max(maxH, pcell.heightLambda);
    });

    return { totalW: devs.length > 0 ? Math.max(28, curX - gapX + 8) : 0, maxH };
  };

  const botRailY = 2;
  const nBaseY = usesGnd ? 14 : 6;
  const nRow = placeRow(nmosList, nBaseY, 6, 'nmos');
  const channelStartY = nmosList.length > 0 ? nBaseY + nRow.maxH + 10 : usesGnd ? 14 : 6;
  const trackPitch = 9;
  const channelH = Math.max(20, signalNets.length * trackPitch + 12);
  const pBaseY = channelStartY + channelH;
  const pRow = placeRow(pmosList, pBaseY, 6, 'pmos');
  const mosRailW = Math.max(nRow.totalW, pRow.totalW, refDevices.length > 0 ? 38 : 0);

  // Place all physical Passives cleanly above the M2 channel (right of PMOS row, or at x=12 for pure passive cells!)
  // For MIM & MOM caps in autoRoute mode, add collision-free left/right Metal1 breakout pads so every terminal
  // routes cleanly through the open channel without crossing capacitor plates or fingers!
  let pasMaxX = mosRailW;
  let pasMaxY = pBaseY + pRow.maxH;
  let breakoutIdx = 0;

  if (refPassives.length > 0) {
    let curX = mosRailW > 0 ? mosRailW + 22 : 16;
    const maxM = tech.maxMetalLayers ?? 5;

    refPassives.forEach((pas, idx) => {
      const built = buildPhysicalPassivePCell(pas, tech);
      const { pcell, groupName, topology } = built;

      let pMinX = Infinity,
        pMinY = Infinity,
        pMaxX = -Infinity,
        pMaxY = -Infinity;
      for (const b of pcell.cell.boxes) {
        pMinX = Math.min(pMinX, b.x1, b.x2);
        pMinY = Math.min(pMinY, b.y1, b.y2);
        pMaxX = Math.max(pMaxX, b.x1, b.x2);
        pMaxY = Math.max(pMaxY, b.y1, b.y2);
      }

      const dx = curX - pMinX;
      const dy = pBaseY - pMinY;
      const gid = `sdl-pas-${pas.id}-${ts}-${idx}`;
      const placedMinX = curX;
      const placedMaxX = pMaxX + dx;
      const placedMaxY = pMaxY + dy;

      pcell.cell.boxes.forEach((b, bi) => {
        outBoxes.push({
          ...b,
          id: `${gid}-b${bi}`,
          x1: b.x1 + dx,
          y1: b.y1 + dy,
          x2: b.x2 + dx,
          y2: b.y2 + dy,
          groupId: gid,
          groupName,
          ...(pcell.cell.pcellParams ? { pcellParams: { ...pcell.cell.pcellParams } } : {}),
        });
      });

      const rawTerms = pcell.cell.labels.slice(0, 2).map((l, li) => ({
        x: Math.round(l.x + dx),
        y: Math.round(l.y + dy),
        layer: l.layer,
        netName: li === 0 ? pas.nodeA : pas.nodeB,
        hintText: makePassivePinHintLabel(pas, li === 0 ? 0 : 1),
      }));

      // Emit clean pin-hint labels in manual mode (in autoRoute mode, primary port labels are placed on routed nets!)
      if (!autoRoute) {
        rawTerms.forEach((t, li) => {
          outLabels.push({
            id: `${gid}-l${li}`,
            layer: t.layer,
            x: t.x,
            y: t.y,
            text: t.hintText,
            groupId: gid,
            groupName,
          });
        });
      }

      // Build clean Metal 1 breakout points for auto-routing every passive terminal
      const addPasBox = (layer: LayerId, x1: number, y1: number, x2: number, y2: number) => {
        outBoxes.push({
          id: `sdl-pbrk-${breakoutIdx++}`,
          layer,
          x1: Math.round(Math.min(x1, x2)),
          y1: Math.round(Math.min(y1, y2)),
          x2: Math.round(Math.max(x1, x2)),
          y2: Math.round(Math.max(y1, y2)),
        });
      };

      if (autoRoute) {
        if (topology === 'poly_res') {
          rawTerms.forEach((t, li) => {
            if (!t.netName || t.netName === 'NC') return;
            placedPins.push({
              devId: pas.id,
              role: li === 0 ? '1' : '2',
              netName: t.netName,
              x: t.x,
              y: t.y,
              row: 'passive',
            });
          });
        } else if (topology === 'mim') {
          // Left breakout for bottom plate (M3 or M2), right breakout for top plate (M4 or M3)
          const tA = rawTerms[0];
          const tB = rawTerms[1];
          const botLyr: LayerId = maxM >= 4 ? 'metal3' : 'metal2';
          const topLyr: LayerId = maxM >= 4 ? 'metal4' : 'metal3';

          if (tA && tA.netName && tA.netName !== 'NC') {
            const rx = placedMinX - 6;
            const ry = tA.y;
            const botHalfW = botLyr === 'metal3' ? m3HalfW : 2;
            addPasBox(botLyr, rx - botHalfW, ry - botHalfW, placedMinX + 2, ry + botHalfW);
            if (botLyr === 'metal3') {
              addPasBox('via2', rx - 1, ry - 1, rx + 1, ry + 1);
              addPasBox('metal2', rx - 2, ry - 2, rx + 2, ry + 2);
            }
            addPasBox('via1', rx - 1, ry - 1, rx + 1, ry + 1);
            addPasBox('metal1', rx - 2, ry - 2, rx + 2, ry + 2);
            placedPins.push({ devId: pas.id, role: '1', netName: tA.netName, x: rx, y: ry, row: 'passive' });
          }

          if (tB && tB.netName && tB.netName !== 'NC') {
            const rx = placedMaxX + 6;
            const ry = tB.y;
            const topHalfW = topLyr === 'metal4' ? m4HalfW : m3HalfW;
            addPasBox(topLyr, placedMaxX - 2, ry - topHalfW, rx + topHalfW, ry + topHalfW);
            if (topLyr === 'metal4') {
              addPasBox('via3', rx - 1, ry - 1, rx + 1, ry + 1);
              addPasBox('metal3', rx - m3HalfW, ry - m3HalfW, rx + m3HalfW, ry + m3HalfW);
            }
            addPasBox('via2', rx - 1, ry - 1, rx + 1, ry + 1);
            addPasBox('metal2', rx - 2, ry - 2, rx + 2, ry + 2);
            addPasBox('via1', rx - 1, ry - 1, rx + 1, ry + 1);
            addPasBox('metal1', rx - 2, ry - 2, rx + 2, ry + 2);
            placedPins.push({ devId: pas.id, role: '2', netName: tB.netName, x: rx, y: ry, row: 'passive' });
          }
        } else {
          // MOM cap: bottom bar extends left to rxA, top bar extends right to rxB on Metal 1 (100% clear of fingers!)
          const tA = rawTerms[0];
          const tB = rawTerms[1];
          if (tA && tA.netName && tA.netName !== 'NC') {
            const rx = placedMinX - 6;
            const ry = tA.y;
            addPasBox('metal1', rx - 2, ry - 2, placedMinX + 2, ry + 2);
            placedPins.push({ devId: pas.id, role: '1', netName: tA.netName, x: rx, y: ry, row: 'passive' });
          }
          if (tB && tB.netName && tB.netName !== 'NC') {
            const rx = placedMaxX + 6;
            const ry = tB.y;
            addPasBox('metal1', placedMaxX - 2, ry - 2, rx + 2, ry + 2);
            placedPins.push({ devId: pas.id, role: '2', netName: tB.netName, x: rx, y: ry, row: 'passive' });
          }
        }
      }

      pasMaxX = Math.max(pasMaxX, placedMaxX + 12);
      pasMaxY = Math.max(pasMaxY, placedMaxY);
      curX = placedMaxX + 26;
    });
  }

  const railW = Math.max(mosRailW, pasMaxX + 4, 38);
  const topRailY = Math.max(pBaseY + (pRow.maxH > 0 ? pRow.maxH + 10 : 12), pasMaxY + 12);

  // Top VDD Metal1 supply rail + N-Tap well tie (only when VDD or PMOS is used!)
  if (usesVdd) {
    outBoxes.push({
      id: `sdl-rail-vdd`,
      layer: 'metal1',
      x1: 0,
      y1: topRailY,
      x2: railW,
      y2: topRailY + 4,
    });
    if (pmosList.length > 0) {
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
      // Unified N-Well across PMOS row and up to the N-Tap VDD tie (keeping passive zone clean!)
      outBoxes.push({
        id: `sdl-nwell-unified`,
        layer: 'nwell',
        x1: 0,
        y1: pBaseY - 2,
        x2: Math.max(pRow.totalW, 12),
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
  }

  // Bottom GND Metal1 supply rail + P-Tap substrate tie (only when GND or NMOS is used!)
  if (usesGnd) {
    outBoxes.push({
      id: `sdl-rail-gnd`,
      layer: 'metal1',
      x1: 0,
      y1: botRailY,
      x2: railW,
      y2: botRailY + 4,
    });
    if (nmosList.length > 0) {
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
    }
    outLabels.push({
      id: `sdl-lbl-gnd`,
      layer: 'metal1',
      x: 4,
      y: botRailY + 2,
      text: 'GND',
    });
  }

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

    const findOwnerNet = (b: LayoutBox): string => {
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
      return bestD <= 14 ? ownerNet : '__DEV__';
    };

    // Track ALL existing M1/M2/M3 and Via1/Via2 geometries (rails, MOSFETs, passives & breakouts!)
    const m1Trunks: TrackedRect[] = [];
    if (usesVdd) m1Trunks.push({ x1: 0, x2: railW, y1: topRailY, y2: topRailY + 4, net: 'VDD' });
    if (usesGnd) m1Trunks.push({ x1: 0, x2: railW, y1: botRailY, y2: botRailY + 4, net: 'GND' });

    const m2Boxes: TrackedRect[] = [];
    const m3Trunks: TrackedRect[] = [];
    const via1Cuts: Array<{ cx: number; cy: number; net: string }> = [];
    const via2Cuts: Array<{ cx: number; cy: number; net: string }> = [];

    const deviceM1Boxes: TrackedRect[] = [];
    for (const b of outBoxes) {
      if (b.id === 'sdl-rail-vdd' || b.id === 'sdl-rail-gnd') continue;
      const net = findOwnerNet(b);
      if (b.layer === 'metal1') {
        deviceM1Boxes.push({ x1: b.x1, x2: b.x2, y1: b.y1, y2: b.y2, net });
      } else if (b.layer === 'metal2') {
        m2Boxes.push({ x1: b.x1, x2: b.x2, y1: b.y1, y2: b.y2, net });
      } else if (b.layer === 'metal3') {
        m3Trunks.push({ x1: b.x1, x2: b.x2, y1: b.y1, y2: b.y2, net });
      } else if (b.layer === 'via1') {
        via1Cuts.push({ cx: Math.round((b.x1 + b.x2) / 2), cy: Math.round((b.y1 + b.y2) / 2), net });
      } else if (b.layer === 'via2') {
        via2Cuts.push({ cx: Math.round((b.x1 + b.x2) / 2), cy: Math.round((b.y1 + b.y2) / 2), net });
      }
    }

    const hasViaConflict = (
      cuts: Array<{ cx: number; cy: number; net: string }>,
      cx: number,
      cy: number,
      minSpace: number
    ) =>
      cuts.some((v) => {
        if (v.cx === cx && v.cy === cy) return false;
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
      if (!hasNearbySameNetVia(via1Cuts, cx, cy, net)) {
        addRouteBox('via1', cx - 1, cy - 1, cx + 1, cy + 1);
        via1Cuts.push({ cx, cy, net });
      }
      if (toM3) {
        addRouteBox('metal3', cx - m3HalfW, cy - m3HalfW, cx + m3HalfW, cy + m3HalfW);
        m3Trunks.push({ x1: cx - m3HalfW, x2: cx + m3HalfW, y1: cy - m3HalfW, y2: cy + m3HalfW, net });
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

      // Collision-free Metal 3 overpass jumping cleanly over M1 & M2!
      const m3Ry1 = yLo - m3HalfW;
      const m3Ry2 = yHi + m3HalfW;
      const m3PitchStep = Math.max(8, m3HalfW * 2 + m3MinSp + 1);
      const candidateOffsets = [
        0,
        m3PitchStep,
        -m3PitchStep,
        m3PitchStep * 2,
        -m3PitchStep * 2,
        m3PitchStep * 3,
        -m3PitchStep * 3,
        m3PitchStep * 4,
        -m3PitchStep * 4,
        m3PitchStep * 5,
        -m3PitchStep * 5,
      ];
      let rx = pin.x;
      for (const off of candidateOffsets) {
        const cx = pin.x + off;
        const m3Ok = !hasDrcConflict(
          m3Trunks,
          cx - m3HalfW,
          m3Ry1,
          cx + m3HalfW,
          m3Ry2,
          pin.netName,
          m3MinSp
        );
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
      addRouteBox('metal3', rx - m3HalfW, m3Ry1, rx + m3HalfW, m3Ry2);
      m3Trunks.push({ x1: rx - m3HalfW, x2: rx + m3HalfW, y1: m3Ry1, y2: m3Ry2, net: pin.netName });
      if (targetLayer === 'metal2') {
        addRouteBox('metal2', rx - 2, targetY - 2, rx + 2, targetY + 2);
        m2Boxes.push({ x1: rx - 2, x2: rx + 2, y1: targetY - 2, y2: targetY + 2, net: pin.netName });
        if (!hasNearbySameNetVia(via2Cuts, rx, targetY, pin.netName)) {
          addRouteBox('via2', rx - 1, targetY - 1, rx + 1, targetY + 1);
          via2Cuts.push({ cx: rx, cy: targetY, net: pin.netName });
        }
      } else {
        addTrackedViaStack(rx, targetY, pin.netName, true);
      }
      return rx;
    };

    // 1. Route ALL VDD pins up to Top Rail & GND pins down to Bottom Rail (MOSFETs + Passives!)
    for (const pin of placedPins) {
      if (pin.netName === 'VDD' && usesVdd) {
        routeVerticalPinToY(pin, topRailY + 2, 'metal1');
      } else if (pin.netName === 'GND' && usesGnd) {
        routeVerticalPinToY(pin, botRailY + 2, 'metal1');
      }
    }

    // 2. Route EVERY Signal Net (MOSFETs + Passives!) onto its dedicated Metal 2 horizontal channel track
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

  return {
    boxes: outBoxes,
    labels: outLabels,
    placedCount: refDevices.length,
    passiveCount: refPassives.length,
    routedNets,
  };
}

export interface SchematicToLayoutEcoResult {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  removedInstanceIds: string[];
  addedMosCount: number;
  addedPassiveCount: number;
  removedMosCount: number;
  removedPassiveCount: number;
  updatedPassiveCount: number;
}

/**
 * Full Non-Destructive Bidirectional ECO Sync (Schematic → Layout):
 * Preserves 100% of existing layout polygons, wires, and untouched routing while:
 *   1. Adding genuinely new MOSFETs (matched via folded LVS graph — never raw finger count!) with
 *      collision-free colon-prefixed pin hints (`MN2:IN`, `MN2:OUT`, `MN2:GND`) so 0 split-nets fire.
 *   2. Adding genuinely new Resistors & MIM/MOM Capacitors with exact PDK geometry & distinct pin hints.
 *   3. Cleanly removing isolated layout passive groups / ECO-placed single MOSFET groups that were
 *      deleted in the Schematic!
 *   4. Updating existing grouped passives in-place when their Schematic value (>20%) or PDK model changed,
 *      and refreshing pin-hint labels when a passive's target nets changed!
 */
export function syncSchematicToLayoutEco(
  existingBoxes: LayoutBox[],
  existingLabels: LayoutLabel[],
  existingExtraction: ExtractionResult,
  refDevices: RefMosfet[],
  refPassives: RefPassive[],
  tech: TechFile,
  occupiedBoxes?: LayoutBox[]
): SchematicToLayoutEcoResult {
  const graph = matchCircuitGraph(
    refDevices,
    refPassives,
    existingExtraction,
    occupiedBoxes ?? existingBoxes,
    12
  );

  let workBoxes = [...existingBoxes];
  let workLabels = [...existingLabels];
  const removedInstanceIds: string[] = [];
  let removedMosCount = 0;
  let removedPassiveCount = 0;
  let updatedPassiveCount = 0;

  // 1. Remove deleted passives that belong to an isolated passive group or hierarchical instance
  const removedGroupIds = new Set<string>();
  for (const extraPas of graph.unmatchedLayPassives) {
    if (extraPas.groupId) {
      if (extraPas.groupId.startsWith('hier:')) {
        removedInstanceIds.push(extraPas.groupId.slice(5));
        removedPassiveCount++;
      } else {
        removedGroupIds.add(extraPas.groupId);
        removedPassiveCount++;
      }
    }
  }

  // 2. Remove deleted MOSFETs ONLY if they belong to a single-device ECO/SDL group (never break hand-drawn shared diffusion!)
  for (const extraMos of graph.unmatchedLayMos) {
    const cb = extraMos.primaryMosfet.channelBbox;
    const cx = (cb.x1 + cb.x2) / 2;
    const cy = (cb.y1 + cb.y2) / 2;
    const ownerPoly = workBoxes.find(
      (b) =>
        b.layer === 'poly' &&
        !b.isResistorBody &&
        b.groupId &&
        (b.groupId.startsWith('eco-mos-') || b.groupId.startsWith('sdl-')) &&
        cx >= Math.min(b.x1, b.x2) &&
        cx <= Math.max(b.x1, b.x2) &&
        cy >= Math.min(b.y1, b.y2) &&
        cy <= Math.max(b.y1, b.y2)
    );
    if (ownerPoly?.groupId) {
      removedGroupIds.add(ownerPoly.groupId);
      removedMosCount++;
    }
  }

  if (removedGroupIds.size > 0) {
    workBoxes = workBoxes.filter((b) => !b.groupId || !removedGroupIds.has(b.groupId));
    workLabels = workLabels.filter((l) => !l.groupId || !removedGroupIds.has(l.groupId));
  }

  // 3. Update existing matched passives if value (>20%) or PDK model changed, or refresh stale pin-hint labels
  const ts = Date.now().toString(36);
  graph.matchedPassives.forEach((mp, idx) => {
    const { ref: pas, layout: lp } = mp;
    if (!lp.groupId || lp.groupId.startsWith('hier:')) return;
    const grpBoxes = workBoxes.filter((b) => b.groupId === lp.groupId);
    if (grpBoxes.length === 0) return;

    const valMatches = passiveValuesWithinTol(pas.kind, pas.value, lp.valueSi, 20);
    const modelChanged =
      Boolean(pas.modelName) &&
      Boolean(lp.pdkModel) &&
      pas.modelName!.toLowerCase() !== lp.pdkModel!.toLowerCase();

    if (!valMatches || modelChanged) {
      // Regenerate passive PCell: keep anchored in-place if it fits cleanly without overlapping
      // existing rails/routing; otherwise relocate cleanly to open space on the right (0 shorts / 0 DRC!).
      const built = buildPhysicalPassivePCell(pas, tech);
      let curMinX = Infinity,
        curMinY = Infinity;
      for (const b of grpBoxes) {
        curMinX = Math.min(curMinX, b.x1, b.x2);
        curMinY = Math.min(curMinY, b.y1, b.y2);
      }
      let pMinX = Infinity,
        pMinY = Infinity,
        pMaxX = -Infinity,
        pMaxY = -Infinity;
      for (const b of built.pcell.cell.boxes) {
        pMinX = Math.min(pMinX, b.x1, b.x2);
        pMinY = Math.min(pMinY, b.y1, b.y2);
        pMaxX = Math.max(pMaxX, b.x1, b.x2);
        pMaxY = Math.max(pMaxY, b.y1, b.y2);
      }
      const newW = pMaxX - pMinX;
      const newH = pMaxY - pMinY;
      const gid = lp.groupId;

      workBoxes = workBoxes.filter((b) => b.groupId !== gid);
      workLabels = workLabels.filter((l) => l.groupId !== gid);

      const checkBoxes =
        occupiedBoxes && occupiedBoxes.length > 0
          ? occupiedBoxes.filter((b) => b.groupId !== gid).concat(workBoxes)
          : workBoxes;

      const candX1 = curMinX;
      const candY1 = curMinY;
      const candX2 = curMinX + newW;
      const candY2 = curMinY + newH;
      const pad = 4;
      const collidesInPlace = checkBoxes.some((ob) => {
        const ox1 = Math.min(ob.x1, ob.x2);
        const oy1 = Math.min(ob.y1, ob.y2);
        const ox2 = Math.max(ob.x1, ob.x2);
        const oy2 = Math.max(ob.y1, ob.y2);
        return (
          candX1 - pad < ox2 &&
          candX2 + pad > ox1 &&
          candY1 - pad < oy2 &&
          candY2 + pad > oy1
        );
      });

      let targetMinX = curMinX;
      let targetMinY = curMinY;
      if (collidesInPlace && checkBoxes.length > 0) {
        let rightEdge = -Infinity;
        let lowY = Infinity;
        for (const ob of checkBoxes) {
          rightEdge = Math.max(rightEdge, ob.x1, ob.x2);
          lowY = Math.min(lowY, ob.y1, ob.y2);
        }
        targetMinX = rightEdge + 18;
        targetMinY = Math.max(8, lowY + 4);
      }

      const dx = targetMinX - pMinX;
      const dy = targetMinY - pMinY;

      built.pcell.cell.boxes.forEach((b, bi) => {
        workBoxes.push({
          ...b,
          id: `${gid}-upd-${ts}-${idx}-b${bi}`,
          x1: b.x1 + dx,
          y1: b.y1 + dy,
          x2: b.x2 + dx,
          y2: b.y2 + dy,
          groupId: gid,
          groupName: built.groupName,
        });
      });
      built.pcell.cell.labels.slice(0, 2).forEach((l, li) => {
        workLabels.push({
          ...l,
          id: `${gid}-upd-${ts}-${idx}-l${li}`,
          x: l.x + dx,
          y: l.y + dy,
          text: makePassivePinHintLabel(pas, li === 0 ? 0 : 1),
          groupId: gid,
          groupName: built.groupName,
        });
      });
      updatedPassiveCount++;
    } else {
      // Refresh passive pin-hint labels (e.g. if user rewired R1 from GND -> VDD in Schematic)
      const grpLabels = workLabels.filter((l) => l.groupId === lp.groupId);
      if (grpLabels.length >= 2) {
        const hint0 = makePassivePinHintLabel(pas, mp.swappedPins ? 1 : 0);
        const hint1 = makePassivePinHintLabel(pas, mp.swappedPins ? 0 : 1);
        const id0 = grpLabels[0].id;
        const id1 = grpLabels[1].id;
        workLabels = workLabels.map((l) => {
          if (l.id === id0 && l.text.includes(':')) return { ...l, text: hint0 };
          if (l.id === id1 && l.text.includes(':')) return { ...l, text: hint1 };
          return l;
        });
      }
    }
  });

  // 4. Append genuinely NEW MOSFETs & Passives cleanly to the right of existing layout (0 DRC!)
  const newMosfets = graph.unmatchedRefMos;
  const newPassives = graph.unmatchedRefPassives;

  const footprintBoxes =
    occupiedBoxes && occupiedBoxes.length > 0
      ? [...occupiedBoxes, ...workBoxes]
      : workBoxes;
  let maxX = 0;
  let minY = 12;
  if (footprintBoxes.length > 0) {
    maxX = -Infinity;
    minY = Infinity;
    for (const b of footprintBoxes) {
      maxX = Math.max(maxX, b.x1, b.x2);
      minY = Math.min(minY, b.y1, b.y2);
    }
  }

  const newBoxes: LayoutBox[] = [];
  const newLabels: LayoutLabel[] = [];
  let curX = footprintBoxes.length > 0 ? maxX + 18 : 10;
  const baseY = footprintBoxes.length > 0 ? Math.max(8, minY + 4) : 14;

  newMosfets.forEach((dev, idx) => {
    const fingers = dev.wLambda > 16 ? Math.min(8, Math.ceil(dev.wLambda / 12)) : 1;
    const wPerF = Math.max(4, Math.round(dev.wLambda / fingers));
    const hints = makeMosfetPinHintLabels(dev);
    const explicitPdkModel =
      dev.modelName && !/^(?:nmos|pmos|nfet|pfet)$/i.test(dev.modelName.trim())
        ? dev.modelName.trim()
        : undefined;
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
        gateLabel: hints.gateLabel,
        drainLabel: hints.drainLabel,
        sourceLabel: hints.sourceLabel,
        ...(explicitPdkModel ? { pdkModelName: explicitPdkModel } : {}),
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
        ...(pcell.cell.pcellParams ? { pcellParams: { ...pcell.cell.pcellParams } } : {}),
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

  newPassives.forEach((pas, idx) => {
    const built = buildPhysicalPassivePCell(pas, tech);
    const { pcell, groupName } = built;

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
        groupName,
        ...(pcell.cell.pcellParams ? { pcellParams: { ...pcell.cell.pcellParams } } : {}),
      });
    });
    pcell.cell.labels.slice(0, 2).forEach((l, li) => {
      newLabels.push({
        ...l,
        id: `${gid}-l${li}`,
        x: l.x + dx,
        y: l.y + dy,
        text: makePassivePinHintLabel(pas, li === 0 ? 0 : 1),
        groupId: gid,
        groupName,
      });
    });
    curX += Math.max(18, pMaxX - pMinX) + 18;
  });

  return {
    boxes: [...workBoxes, ...newBoxes],
    labels: [...workLabels, ...newLabels],
    removedInstanceIds,
    addedMosCount: newMosfets.length,
    addedPassiveCount: newPassives.length,
    removedMosCount,
    removedPassiveCount,
    updatedPassiveCount,
  };
}

/**
 * Backward-compatible wrapper for Schematic → Layout ECO Sync.
 */
export function appendIncrementalDevicesToLayout(
  existingBoxes: LayoutBox[],
  existingLabels: LayoutLabel[],
  existingExtraction: ExtractionResult,
  refDevices: RefMosfet[],
  refPassives: RefPassive[],
  tech: TechFile
): SchematicToLayoutEcoResult {
  return syncSchematicToLayoutEco(
    existingBoxes,
    existingLabels,
    existingExtraction,
    refDevices,
    refPassives,
    tech
  );
}

/**
 * Resolves exact physical layout coordinates (Gate, Source, Drain) for an ExtractedMosfet
 * by probing which physical side of `channelBbox` touches `sourceNet` vs `drainNet`
 * and locating the real Gate contact pad when present!
 */
function resolvePhysicalMosfetPins(
  lm: ExtractedMosfet,
  extraction: ExtractionResult
): {
  gPt: { x: number; y: number };
  sPt: { x: number; y: number };
  dPt: { x: number; y: number };
} {
  const cb = lm.channelBbox;
  const cx = (cb.x1 + cb.x2) / 2;
  const cy = (cb.y1 + cb.y2) / 2;
  const isVertGate = cb.y2 - cb.y1 >= cb.x2 - cb.x1;

  const side1 = isVertGate ? { x: cb.x1 - 2, y: cy } : { x: cx, y: cb.y1 - 2 };
  const side2 = isVertGate ? { x: cb.x2 + 2, y: cy } : { x: cx, y: cb.y2 + 2 };

  const diffLayer: LayerId = lm.type === 'nmos' ? 'ndiff' : 'pdiff';
  const hit1 = findExtractedNetAtPoint(side1.x, side1.y, extraction, diffLayer);
  const hit2 = findExtractedNetAtPoint(side2.x, side2.y, extraction, diffLayer);

  const normS = normalizeLvsNetName(lm.sourceNet);
  const normD = normalizeLvsNetName(lm.drainNet);

  let sPt = side1;
  let dPt = side2;
  if (
    (hit1?.netName === normD && hit2?.netName !== normD) ||
    (hit2?.netName === normS && hit1?.netName !== normS)
  ) {
    sPt = side2;
    dPt = side1;
  }

  // Locate closest metal1 tile on gateNet near the channel (e.g. PCell gate contact pad)
  let gPt = isVertGate ? { x: cx, y: cb.y1 - 2 } : { x: cb.x1 - 2, y: cy };
  const normG = normalizeLvsNetName(lm.gateNet);
  const gateNetObj = extraction.nets.find((n) => normalizeLvsNetName(n.name) === normG);
  if (gateNetObj) {
    let bestD = Infinity;
    for (const t of gateNetObj.tiles) {
      if (t.layer !== 'metal1') continue;
      const tx = (t.x1 + t.x2) / 2;
      const ty = (t.y1 + t.y2) / 2;
      const d = Math.hypot(tx - cx, ty - cy);
      if (d < bestD && d <= 24) {
        bestD = d;
        gPt = { x: tx, y: ty };
      }
    }
  }

  return { gPt, sPt, dPt };
}

/**
 * Computes Live Rubber-Band Ratsnest Flylines (Schematic-Driven Layout) using the EXACT SAME
 * unified `matchCircuitGraph` engine as `runLvsVerification`!
 *
 * Guarantees Ratsnest ↔ LVS unity:
 *  - Multi-finger MOSFETs never steal another MOSFET's match
 *  - Symmetric MOSFET S/D swaps and symmetric 2-terminal Passive orientations never create ghost flylines
 *  - Works identically for ECO, SDL, PCellModal (SREF & flat), showcase, and hand-drawn devices
 *  - The instant two pins are physically wired onto the same extracted netId, their flyline vanishes!
 */
export function computeRatsnestFlylines(
  refDevices: RefMosfet[],
  boxes: LayoutBox[],
  extraction: ExtractionResult,
  refPassives: RefPassive[] = [],
  _labels: LayoutLabel[] = []
): RatsnestFlyline[] {
  const splitNets = extraction.splitNets ?? [];
  if (refDevices.length === 0 && refPassives.length === 0 && splitNets.length === 0) return [];

  const graph = matchCircuitGraph(refDevices, refPassives, extraction, boxes, 12);
  const { mapRefNet, matchedPairs, matchedPassives } = graph;

  // Map normalized layout netName -> canonical physical netId (for exact physical clustering)
  const netIdByNormName = new Map<string, string>();
  for (const n of extraction.nets) {
    const norm = normalizeLvsNetName(n.name);
    if (!netIdByNormName.has(norm)) {
      netIdByNormName.set(norm, n.id);
    }
  }
  const toClusterKey = (netName: string, netId?: string): string => {
    if (netId) return netId;
    const norm = normalizeLvsNetName(netName);
    return netIdByNormName.get(norm) ?? `name:${norm}`;
  };

  // Locate primary labeled rail/port anchors (VDD, GND, IN, OUT, etc. — excluding ":" pin hints!)
  const railAnchors = new Map<string, { x: number; y: number; clusterKey: string }>();
  for (const n of extraction.nets) {
    if (n.name.includes(':')) continue;
    const norm = normalizeLvsNetName(n.name);
    if (n.isLabeled && n.tiles.length > 0 && !railAnchors.has(norm)) {
      const prefTile =
        n.tiles.find((t) => t.layer === 'metal1' || t.layer === 'metal2') ?? n.tiles[0];
      railAnchors.set(norm, {
        x: (prefTile.x1 + prefTile.x2) / 2,
        y: (prefTile.y1 + prefTile.y2) / 2,
        clusterKey: n.id,
      });
    }
  }

  interface PinAnchor {
    x: number;
    y: number;
    clusterKey: string;
    label: string;
  }
  const pinsByRefNet = new Map<string, PinAnchor[]>();
  const pushPin = (refNet: string, anchor: PinAnchor) => {
    if (!refNet || refNet === 'NC') return;
    const arr = pinsByRefNet.get(refNet) || [];
    arr.push(anchor);
    pinsByRefNet.set(refNet, arr);
  };

  // 1. Add matched MOSFET terminal anchors (respecting symmetric S/D orientation!)
  for (const mp of matchedPairs) {
    const { ref: rd, layout: lm } = mp;
    const { gPt, sPt, dPt } = resolvePhysicalMosfetPins(lm.primaryMosfet, extraction);

    const stripHint = (raw: string): string => {
      const t = raw.trim();
      const idx = Math.max(t.lastIndexOf(':'), t.lastIndexOf('.'));
      return normalizeLvsNetName(idx >= 0 ? t.slice(idx + 1) : t);
    };
    const rS = mapRefNet(rd.sourceNet);
    const rD = mapRefNet(rd.drainNet);
    const normScore =
      (rS === lm.sourceNet ? 1 : 0) +
      (rD === lm.drainNet ? 1 : 0);
    const swapScore =
      (rS === lm.drainNet ? 1 : 0) +
      (rD === lm.sourceNet ? 1 : 0);
    let swapSd = swapScore > normScore;
    if (swapScore === normScore) {
      const hS = stripHint(lm.sourceNet);
      const hD = stripHint(lm.drainNet);
      const hintNorm = (rS === hS ? 1 : 0) + (rD === hD ? 1 : 0);
      const hintSwap = (rS === hD ? 1 : 0) + (rD === hS ? 1 : 0);
      if (hintSwap !== hintNorm) swapSd = hintSwap > hintNorm;
    }

    pushPin(rd.gateNet, {
      x: gPt.x,
      y: gPt.y,
      clusterKey: toClusterKey(lm.gateNet),
      label: `${rd.id}.G`,
    });
    pushPin(rd.sourceNet, {
      x: swapSd ? dPt.x : sPt.x,
      y: swapSd ? dPt.y : sPt.y,
      clusterKey: toClusterKey(swapSd ? lm.drainNet : lm.sourceNet),
      label: `${rd.id}.S`,
    });
    pushPin(rd.drainNet, {
      x: swapSd ? sPt.x : dPt.x,
      y: swapSd ? sPt.y : dPt.y,
      clusterKey: toClusterKey(swapSd ? lm.sourceNet : lm.drainNet),
      label: `${rd.id}.D`,
    });
  }

  // 2. Add matched Passive terminal anchors directly from extracted geometry (respecting symmetric swappedPins!)
  for (const mp of matchedPassives) {
    const { ref: rp, layout: lp, swappedPins } = mp;
    const anchorA: PassiveTerminalAnchor = lp.pinA ?? {
      x: lp.bbox.x1,
      y: (lp.bbox.y1 + lp.bbox.y2) / 2,
      layer: 'metal1',
    };
    const anchorB: PassiveTerminalAnchor = lp.pinB ?? {
      x: lp.bbox.x2,
      y: (lp.bbox.y1 + lp.bbox.y2) / 2,
      layer: 'metal1',
    };

    const chosenForNodeA = swappedPins
      ? { pt: anchorB, netName: lp.netB, netId: anchorB.netId }
      : { pt: anchorA, netName: lp.netA, netId: anchorA.netId };
    const chosenForNodeB = swappedPins
      ? { pt: anchorA, netName: lp.netA, netId: anchorA.netId }
      : { pt: anchorB, netName: lp.netB, netId: anchorB.netId };

    pushPin(rp.nodeA, {
      x: chosenForNodeA.pt.x,
      y: chosenForNodeA.pt.y,
      clusterKey: toClusterKey(chosenForNodeA.netName, chosenForNodeA.netId),
      label: `${rp.id}.1`,
    });
    pushPin(rp.nodeB, {
      x: chosenForNodeB.pt.x,
      y: chosenForNodeB.pt.y,
      clusterKey: toClusterKey(chosenForNodeB.netName, chosenForNodeB.netId),
      label: `${rp.id}.2`,
    });
  }

  // 3. Add supply/port rail anchors mapped via `mapRefNet(refNet)` so single-pin/disconnected nets
  //    connect to VDD/GND/IN/OUT AND renumbered anonymous nets (ref `N1` <-> layout `N3`) never false-collide!
  for (const refNet of Array.from(pinsByRefNet.keys())) {
    const mappedLayNet = mapRefNet(refNet);
    const anchor = railAnchors.get(mappedLayNet);
    if (anchor) {
      pushPin(refNet, {
        x: anchor.x,
        y: anchor.y,
        clusterKey: anchor.clusterKey,
        label: mappedLayNet,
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
    const clusters = new Map<string, PinAnchor[]>();
    for (const p of pins) {
      const arr = clusters.get(p.clusterKey) || [];
      arr.push(p);
      clusters.set(p.clusterKey, arr);
    }

    const clusterKeys = Array.from(clusters.keys());
    if (clusterKeys.length <= 1) continue; // Already 100% electrically connected!

    const color =
      refNet === 'VDD'
        ? '#f59e0b'
        : refNet === 'GND'
        ? '#10b981'
        : palette[netIdx % palette.length];
    netIdx++;

    const nClust = clusterKeys.length;
    const clusterPins = clusterKeys.map((k) => clusters.get(k)!);
    const inTree = new Uint8Array(nClust);
    const minDistSq = new Float64Array(nClust).fill(Infinity);
    const bestFromPin: Array<PinAnchor | null> = new Array(nClust).fill(null);
    const bestToPin: Array<PinAnchor | null> = new Array(nClust).fill(null);

    const relaxFrom = (srcIdx: number) => {
      const pinsA = clusterPins[srcIdx];
      for (let cB = 0; cB < nClust; cB++) {
        if (inTree[cB]) continue;
        const pinsB = clusterPins[cB];
        let bestSq = minDistSq[cB];
        let bA: PinAnchor | null = bestFromPin[cB];
        let bB: PinAnchor | null = bestToPin[cB];
        for (let ai = 0; ai < pinsA.length; ai++) {
          const pa = pinsA[ai];
          for (let bi = 0; bi < pinsB.length; bi++) {
            const pb = pinsB[bi];
            const dx = pa.x - pb.x;
            const dy = pa.y - pb.y;
            const dSq = dx * dx + dy * dy;
            if (dSq < bestSq) {
              bestSq = dSq;
              bA = pa;
              bB = pb;
            }
          }
        }
        minDistSq[cB] = bestSq;
        bestFromPin[cB] = bA;
        bestToPin[cB] = bB;
      }
    };

    inTree[0] = 1;
    relaxFrom(0);

    for (let step = 1; step < nClust; step++) {
      let bestDistSq = Infinity;
      let bestTargetCluster = -1;
      for (let cB = 0; cB < nClust; cB++) {
        if (!inTree[cB] && minDistSq[cB] < bestDistSq) {
          bestDistSq = minDistSq[cB];
          bestTargetCluster = cB;
        }
      }
      if (bestTargetCluster < 0) break;
      const bestFrom = bestFromPin[bestTargetCluster];
      const bestTo = bestToPin[bestTargetCluster];
      if (!bestFrom || !bestTo) break;
      inTree[bestTargetCluster] = 1;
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
      relaxFrom(bestTargetCluster);
    }
  }

  // 4. Emit Minimum-Spanning-Tree Open-Net Flylines for physically disconnected primary split-net islands!
  const splitPalette = ['#f43f5e', '#38bdf8', '#f59e0b', '#a855f7', '#10b981', '#ec4899'];
  splitNets.forEach((sn, sIdx) => {
    if (sn.islands.length < 2) return;
    const color =
      sn.label.toUpperCase() === 'VDD'
        ? '#f59e0b'
        : sn.label.toUpperCase() === 'GND'
        ? '#10b981'
        : splitPalette[sIdx % splitPalette.length];

    const nIsl = sn.islands.length;
    const inTree = new Uint8Array(nIsl);
    const minDistSq = new Float64Array(nIsl).fill(Infinity);
    const nearestFrom = new Int32Array(nIsl).fill(-1);

    const relaxIsland = (srcIdx: number) => {
      const a = sn.islands[srcIdx];
      const ax = a.cx;
      const ay = a.cy;
      for (let iB = 0; iB < nIsl; iB++) {
        if (inTree[iB]) continue;
        const b = sn.islands[iB];
        const dx = ax - b.cx;
        const dy = ay - b.cy;
        const dSq = dx * dx + dy * dy;
        if (dSq < minDistSq[iB]) {
          minDistSq[iB] = dSq;
          nearestFrom[iB] = srcIdx;
        }
      }
    };

    inTree[0] = 1;
    relaxIsland(0);

    for (let step = 1; step < nIsl; step++) {
      let bestDistSq = Infinity;
      let bestB = -1;
      for (let iB = 0; iB < nIsl; iB++) {
        if (!inTree[iB] && minDistSq[iB] < bestDistSq) {
          bestDistSq = minDistSq[iB];
          bestB = iB;
        }
      }
      if (bestB < 0) break;
      const bestA = nearestFrom[bestB];
      if (bestA < 0) break;
      inTree[bestB] = 1;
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
      relaxIsland(bestB);
    }
  });

  return flylines;
}
