import { ExtractedMosfet, ExtractedPassive } from '../types/vlsi';
import { GateMosfetInput, recognizeCmosGates } from './gateRecognizer';
import { parseSpiceEngValue } from '../data/pdkDeviceCatalog';

export type CompKind =
  | 'pmos'
  | 'nmos'
  | 'res'
  | 'cap'
  | 'vdc'
  | 'vpulse'
  | 'vdd'
  | 'gnd'
  | 'port_in'
  | 'port_out'
  | 'net_label'
  | 'subcell';

export type SymbolStyle = 'ic_block' | 'inv' | 'nand' | 'nor' | 'opamp' | 'buf';

export interface SubcellPinDef {
  name: string;
  side: 'left' | 'right' | 'top' | 'bottom';
  role: 'in' | 'out' | 'power' | 'ground' | 'inout';
}

export interface SchematicSubcellDef {
  id: string;
  name: string;
  description?: string;
  symbolStyle: SymbolStyle;
  pins: SubcellPinDef[];
  comps: SchematicComp[];
  wires: SchematicWire[];
  accentColor?: string;
}

export type SchematicSubcellLibrary = Record<string, SchematicSubcellDef>;

export interface CompPinDef {
  id: string;
  lx: number;
  ly: number;
  label?: string;
}

export interface SchematicComp {
  id: string;
  kind: CompKind;
  name: string;
  x: number;
  y: number;
  rot90: 0 | 1 | 2 | 3;
  flipX: boolean;
  wLambda?: number;
  lLambda?: number;
  mult?: number;
  bulkNet?: string;
  value?: string;
  pdkModel?: string;
  /** For kind === 'subcell': references SchematicSubcellDef.id in subcell library */
  subcellId?: string;
  /** Cached master cell name for rendering without library lookup */
  subcellName?: string;
  /** Cached visual style */
  symbolStyle?: SymbolStyle;
  /** Cached accent color */
  accentColor?: string;
  /** Cached external pin list (kept in sync with master subcell definition!) */
  symbolPins?: SubcellPinDef[];
}

export interface SchematicWire {
  id: string;
  points: Array<{ x: number; y: number }>;
}

export interface SchematicSnapshot {
  comps: SchematicComp[];
  wires: SchematicWire[];
  subcells?: SchematicSubcellLibrary;
}

export interface SubcellSymbolPinGeometry extends SubcellPinDef {
  /** External 20px-grid pin tip where schematic wires connect */
  lx: number;
  ly: number;
  /** Point where the pin lead meets the block boundary */
  bx: number;
  by: number;
}

export interface SubcellSymbolGeometry {
  halfW: number;
  halfH: number;
  pins: SubcellSymbolPinGeometry[];
}

/**
 * Distributes `count` pins symmetrically inside `[-halfSpan, +halfSpan]` strictly on the 20px grid.
 */
function distributePinOffsets20(count: number, halfSpan: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const step = 40;
  const total = (count - 1) * step;
  const start = -Math.round(total / 2 / 20) * 20;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const v = start + i * step;
    out.push(Math.max(-halfSpan + 20, Math.min(halfSpan - 20, v)));
  }
  return out;
}

/**
 * Computes exact 20px-grid-aligned symbol dimensions & pin terminal coordinates for any subcell block!
 * Every pin tip `(lx, ly)` is guaranteed to be an exact multiple of 20 so schematic wiring,
 * rubber-band dragging, rotation, mirroring, and Union-Find net extraction work with 100% precision.
 */
export function computeSubcellSymbolGeometry(
  pins: SubcellPinDef[],
  cellName = 'SUBCELL',
  symbolStyle: SymbolStyle = 'ic_block'
): SubcellSymbolGeometry {
  const leftPins = pins.filter((p) => p.side === 'left');
  const rightPins = pins.filter((p) => p.side === 'right');
  const topPins = pins.filter((p) => p.side === 'top');
  const bottomPins = pins.filter((p) => p.side === 'bottom');

  const maxLeftLen = leftPins.reduce((m, p) => Math.max(m, p.name.length), 0);
  const maxRightLen = rightPins.reduce((m, p) => Math.max(m, p.name.length), 0);
  const maxTopBotCount = Math.max(topPins.length, bottomPins.length);
  const maxSideCount = Math.max(leftPins.length, rightPins.length);

  const isCompactGate =
    (symbolStyle === 'inv' || symbolStyle === 'buf') &&
    leftPins.length <= 1 &&
    rightPins.length <= 1 &&
    topPins.length <= 1 &&
    bottomPins.length <= 1;
  const isLogicGate =
    (symbolStyle === 'nand' || symbolStyle === 'nor') &&
    leftPins.length <= 2 &&
    rightPins.length <= 1 &&
    topPins.length <= 1 &&
    bottomPins.length <= 1;
  const isOpAmp =
    symbolStyle === 'opamp' &&
    leftPins.length <= 3 &&
    rightPins.length <= 1 &&
    topPins.length <= 1 &&
    bottomPins.length <= 1;

  let halfW: number;
  let halfH: number;
  if (isCompactGate) {
    halfW = 40;
    halfH = 40;
  } else if (isLogicGate) {
    halfW = 40;
    halfH = 40;
  } else if (isOpAmp) {
    halfW = 60;
    halfH = Math.max(60, Math.ceil(((maxSideCount - 1) * 40 + 40) / 40) * 20);
  } else {
    const textMinW = Math.max(
      120,
      Math.ceil((cellName.length * 7.2 + 28) / 20) * 20,
      Math.ceil(((maxLeftLen + maxRightLen) * 6.5 + 48) / 20) * 20,
      maxTopBotCount * 40 + 40
    );
    halfW = Math.max(60, Math.ceil(textMinW / 40) * 20);
    const minH = Math.max(80, maxSideCount * 40 + (topPins.length > 0 || bottomPins.length > 0 ? 40 : 20));
    halfH = Math.max(40, Math.ceil(minH / 40) * 20);
  }

  const outPins: SubcellSymbolPinGeometry[] = [];
  const leftYs = distributePinOffsets20(leftPins.length, halfH);
  leftPins.forEach((p, i) => {
    outPins.push({ ...p, lx: -(halfW + 20), ly: leftYs[i], bx: -halfW, by: leftYs[i] });
  });
  const rightYs = distributePinOffsets20(rightPins.length, halfH);
  rightPins.forEach((p, i) => {
    outPins.push({ ...p, lx: halfW + 20, ly: rightYs[i], bx: halfW, by: rightYs[i] });
  });
  const topXs = distributePinOffsets20(topPins.length, halfW);
  topPins.forEach((p, i) => {
    outPins.push({ ...p, lx: topXs[i], ly: -(halfH + 20), bx: topXs[i], by: -halfH });
  });
  const botXs = distributePinOffsets20(bottomPins.length, halfW);
  bottomPins.forEach((p, i) => {
    outPins.push({ ...p, lx: botXs[i], ly: halfH + 20, bx: botXs[i], by: halfH });
  });

  return { halfW, halfH, pins: outPins };
}

export interface AutoLayoutSummary {
  otaCount: number;
  millerCount: number;
  mirrorCount: number;
  diffPairCount: number;
  sramCount: number;
  gateCount: number;
  standaloneCount: number;
  subcellCount?: number;
}

export function getLocalPins(kind: CompKind): CompPinDef[] {
  switch (kind) {
    case 'pmos':
      return [
        { id: 'G', lx: -40, ly: 0, label: 'G' },
        { id: 'S', lx: 0, ly: -40, label: 'S' },
        { id: 'D', lx: 0, ly: 40, label: 'D' },
      ];
    case 'nmos':
      return [
        { id: 'G', lx: -40, ly: 0, label: 'G' },
        { id: 'D', lx: 0, ly: -40, label: 'D' },
        { id: 'S', lx: 0, ly: 40, label: 'S' },
      ];
    case 'res':
    case 'cap':
      return [
        { id: 'A', lx: 0, ly: -40, label: '1' },
        { id: 'B', lx: 0, ly: 40, label: '2' },
      ];
    case 'vdc':
    case 'vpulse':
      return [
        { id: 'POS', lx: 0, ly: -40, label: '+' },
        { id: 'NEG', lx: 0, ly: 40, label: '-' },
      ];
    case 'vdd':
      return [{ id: 'P', lx: 0, ly: 20 }];
    case 'gnd':
      return [{ id: 'P', lx: 0, ly: -20 }];
    case 'port_in':
      return [{ id: 'P', lx: 40, ly: 0 }];
    case 'port_out':
      return [{ id: 'P', lx: -40, ly: 0 }];
    case 'net_label':
      return [{ id: 'P', lx: 0, ly: 0 }];
    case 'subcell':
      return [];
  }
}

export function getCompLocalPins(
  comp: SchematicComp,
  subcells?: SchematicSubcellLibrary
): CompPinDef[] {
  if (comp.kind !== 'subcell') return getLocalPins(comp.kind);
  const def = comp.subcellId ? subcells?.[comp.subcellId] : undefined;
  const pins = def?.pins ?? comp.symbolPins ?? [];
  const style = def?.symbolStyle ?? comp.symbolStyle ?? 'ic_block';
  const cellNm = def?.name ?? comp.subcellName ?? comp.name;
  const geom = computeSubcellSymbolGeometry(pins, cellNm, style);
  return geom.pins.map((p) => ({ id: p.name, lx: p.lx, ly: p.ly, label: p.name }));
}

export function transformLocal(
  lx: number,
  ly: number,
  flipX: boolean,
  rot90: 0 | 1 | 2 | 3
): { dx: number; dy: number } {
  const fx = flipX ? -lx : lx;
  const fy = ly;
  switch (rot90) {
    case 0:
      return { dx: fx, dy: fy };
    case 1:
      return { dx: -fy, dy: fx };
    case 2:
      return { dx: -fx, dy: -fy };
    case 3:
      return { dx: fy, dy: -fx };
  }
}

export function getWorldPins(
  comp: SchematicComp,
  subcells?: SchematicSubcellLibrary
): Array<CompPinDef & { x: number; y: number }> {
  return getCompLocalPins(comp, subcells).map((p) => {
    const { dx, dy } = transformLocal(p.lx, p.ly, comp.flipX, comp.rot90);
    return { ...p, x: comp.x + dx, y: comp.y + dy };
  });
}

export function ptKey(x: number, y: number): string {
  return `${Math.round(x)},${Math.round(y)}`;
}

/**
 * Computes exact SVG pill width (in schematic world px) for a net_label / port_in / port_out
 * so long hierarchical names like `I_DIFF_ABBA_NMOS_0:INP` never overflow or collide with devices.
 */
export function computeSchematicLabelWidth(text: string): number {
  const len = (text || '').trim().length;
  return Math.max(52, Math.ceil(len * 6.6) + 18);
}

// ============================================================================
// INTERNAL GRAPH REPRESENTATION FOR TOPOLOGY-AWARE SCHEMATIC SYNTHESIS
// ============================================================================

interface LogicalMos {
  id: string;
  type: 'pmos' | 'nmos';
  name: string;
  g: string;
  d: string;
  s: string;
  wLambda: number;
  lLambda: number;
  mult: number;
  bulkNet: string;
}

interface LogicalTwoTerm {
  id: string;
  kind: 'res' | 'cap' | 'vdc' | 'vpulse';
  name: string;
  a: string; // Pin A or POS
  b: string; // Pin B or NEG
  value?: string;
  pdkModel?: string;
}

export interface LogicalSubcell {
  id: string;
  name: string;
  subcellId: string;
  subcellName: string;
  symbolStyle: SymbolStyle;
  accentColor?: string;
  pins: SubcellPinDef[];
  pinNets: Record<string, string>;
}

function normNet(name: string): string {
  const u = (name || '').trim().toUpperCase();
  if (u === 'VDD!' || u === 'VCC' || u === 'VCC!') return 'VDD';
  if (u === 'GND!' || u === 'VSS' || u === 'VSS!' || u === '0') return 'GND';
  return u;
}

function isVdd(net: string): boolean {
  return normNet(net) === 'VDD';
}

function isGnd(net: string): boolean {
  return normNet(net) === 'GND';
}

function isRail(net: string): boolean {
  return isVdd(net) || isGnd(net);
}

/** Orient PMOS (top=S closer to VDD) / NMOS (bot=S closer to GND) cleanly */
function orientMosForRail(m: LogicalMos): { topNet: string; botNet: string } {
  if (m.type === 'pmos') {
    if (isVdd(m.d) && !isVdd(m.s)) return { topNet: m.d, botNet: m.s };
    return { topNet: m.s, botNet: m.d };
  }
  if (isGnd(m.d) && !isGnd(m.s)) return { topNet: m.s, botNet: m.d };
  return { topNet: m.d, botNet: m.s };
}

function otherChannelNet(m: LogicalMos, knownNet: string): string {
  return m.s === knownNet ? m.d : m.s;
}

function hasChannelNet(m: LogicalMos, net: string): boolean {
  return m.s === net || m.d === net;
}

function isDiodeConnected(m: LogicalMos): boolean {
  if (isRail(m.g)) return false;
  if (m.type === 'pmos') {
    return (isVdd(m.s) && m.d === m.g) || (isVdd(m.d) && m.s === m.g);
  }
  return (isGnd(m.s) && m.d === m.g) || (isGnd(m.d) && m.s === m.g);
}

/**
 * Core Topology-Aware Schematic Auto-Placement & Auto-Wiring Engine!
 *
 * Recognizes textbook analog & digital CMOS motifs and arranges them with
 * proper horizontal mirror orientation (`flipX`), orthogonal wires, and
 * guaranteed zero-overlap spacing:
 *   1. 5T Differential Pair OTA & 2-Stage Miller Op-Amp (facing active mirror + facing diff pair + tail + Stage 2 + Rz/Cc)
 *   2. Current Mirrors (1:1, 1:2, 1:N — NMOS or PMOS, diode-connected reference `flipX: true` facing mirrored outputs `flipX: false`)
 *   3. Standalone Differential Pairs (facing input pair + tail + optional resistive loads)
 *   4. 6T Cross-Coupled SRAM Latch (mirrored inverter pair + access transistors)
 *   5. Standard Static CMOS Gates (`INV`, `NAND2`, `NOR2`) in spacious non-overlapping tiled grids
 *   6. Remaining standalone MOSFETs, passives & sources in clean non-overlapping rows
 */
function synthesizeCleanSchematic(
  mosfets: LogicalMos[],
  twoTerms: LogicalTwoTerm[],
  inputPorts: Set<string>,
  outputPorts: Set<string>,
  externalConnectedNets?: Set<string>,
  subcellBlocks: LogicalSubcell[] = []
): { snapshot: SchematicSnapshot; summary: AutoLayoutSummary } {
  const comps: SchematicComp[] = [];
  const wires: SchematicWire[] = [];
  const usedMos = new Set<string>();
  const usedTwo = new Set<string>();

  const summary: AutoLayoutSummary = {
    otaCount: 0,
    millerCount: 0,
    mirrorCount: 0,
    diffPairCount: 0,
    sramCount: 0,
    gateCount: 0,
    standaloneCount: 0,
    subcellCount: 0,
  };

  // Count how many device pins touch each net across the whole circuit (including hierarchical blocks!)
  const netPinDegree = new Map<string, number>();
  const bump = (n: string) => {
    if (!n) return;
    netPinDegree.set(n, (netPinDegree.get(n) ?? 0) + 1);
  };
  for (const m of mosfets) {
    bump(m.g);
    bump(m.d);
    bump(m.s);
  }
  for (const t of twoTerms) {
    bump(t.a);
    bump(t.b);
  }
  for (const sb of subcellBlocks) {
    for (const p of sb.pins) {
      bump(normNet(sb.pinNets[p.name] || ''));
    }
  }

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;
  const placedInputPorts = new Set<string>();
  const placedOutputPorts = new Set<string>();

  const addWire = (points: Array<{ x: number; y: number }>) => {
    if (points.length >= 2) {
      wires.push({ id: nextId('w'), points });
    }
  };

  const addMosComp = (
    m: LogicalMos,
    x: number,
    y: number,
    flipX: boolean,
    rot90: 0 | 1 | 2 | 3 = 0
  ) => {
    comps.push({
      id: m.id,
      kind: m.type,
      name: m.name,
      x,
      y,
      rot90,
      flipX,
      wLambda: m.wLambda,
      lLambda: m.lLambda,
      mult: m.mult > 1 ? m.mult : undefined,
      bulkNet: m.bulkNet || (m.type === 'pmos' ? 'VDD' : 'GND'),
    });
  };

  const addTwoComp = (
    t: LogicalTwoTerm,
    x: number,
    y: number,
    rot90: 0 | 1 | 2 | 3 = 0
  ) => {
    comps.push({
      id: t.id,
      kind: t.kind,
      name: t.name,
      x,
      y,
      rot90,
      flipX: false,
      value: t.value,
      pdkModel: t.pdkModel,
    });
  };

  /**
   * Attaches a supply symbol, port flag, or net_label at (px, py) with a clean
   * orthogonal stub extending in `dir` so symbols and W/L labels NEVER overlap.
   */
  const attachNet = (
    px: number,
    py: number,
    rawNet: string,
    dir: 'left' | 'right' | 'up' | 'down',
    stubLen = 40
  ) => {
    const net = normNet(rawNet);
    if (!net) return;

    if (isVdd(net)) {
      if (dir === 'up') {
        comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: px, y: py - 20, rot90: 0, flipX: false });
      } else {
        const dx = dir === 'left' ? -stubLen : dir === 'right' ? stubLen : 0;
        const dy = dir === 'down' ? 20 : 0;
        if (dx !== 0 || dy !== 0) addWire([{ x: px, y: py }, { x: px + dx, y: py + dy }]);
        comps.push({
          id: nextId('vdd'),
          kind: 'vdd',
          name: 'VDD',
          x: px + dx,
          y: py + dy - 20,
          rot90: 0,
          flipX: false,
        });
      }
      return;
    }

    if (isGnd(net)) {
      if (dir === 'down') {
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: px, y: py + 20, rot90: 0, flipX: false });
      } else {
        const dx = dir === 'left' ? -stubLen : dir === 'right' ? stubLen : 0;
        const dy = dir === 'up' ? -20 : 0;
        if (dx !== 0 || dy !== 0) addWire([{ x: px, y: py }, { x: px + dx, y: py + dy }]);
        comps.push({
          id: nextId('gnd'),
          kind: 'gnd',
          name: 'GND',
          x: px + dx,
          y: py + dy + 20,
          rot90: 0,
          flipX: false,
        });
      }
      return;
    }

    const isAutoFloating =
      /^N\d+$/.test(net) &&
      (netPinDegree.get(net) ?? 0) <= 1 &&
      !externalConnectedNets?.has(net) &&
      !inputPorts.has(net) &&
      !outputPorts.has(net);
    if (isAutoFloating) return;

    // Prefer port_in on first placement if declared as input port
    if (inputPorts.has(net) && !placedInputPorts.has(net)) {
      placedInputPorts.add(net);
      if (dir === 'left') {
        addWire([{ x: px, y: py }, { x: px - 20, y: py }]);
        comps.push({ id: nextId('pin'), kind: 'port_in', name: net, x: px - 60, y: py, rot90: 0, flipX: false });
        return;
      }
      if (dir === 'right') {
        addWire([{ x: px, y: py }, { x: px + 20, y: py }]);
        comps.push({ id: nextId('pin'), kind: 'port_in', name: net, x: px + 60, y: py, rot90: 0, flipX: true });
        return;
      }
      if (dir === 'up') {
        addWire([{ x: px, y: py }, { x: px, y: py - 20 }, { x: px - 20, y: py - 20 }]);
        comps.push({ id: nextId('pin'), kind: 'port_in', name: net, x: px - 60, y: py - 20, rot90: 0, flipX: false });
        return;
      }
      addWire([{ x: px, y: py }, { x: px, y: py + 20 }, { x: px - 20, y: py + 20 }]);
      comps.push({ id: nextId('pin'), kind: 'port_in', name: net, x: px - 60, y: py + 20, rot90: 0, flipX: false });
      return;
    }

    // Prefer port_out on first placement if declared as output port
    if (outputPorts.has(net) && !placedOutputPorts.has(net)) {
      placedOutputPorts.add(net);
      if (dir === 'right') {
        addWire([{ x: px, y: py }, { x: px + 20, y: py }]);
        comps.push({ id: nextId('pout'), kind: 'port_out', name: net, x: px + 60, y: py, rot90: 0, flipX: false });
        return;
      }
      if (dir === 'left') {
        addWire([{ x: px, y: py }, { x: px - 20, y: py }]);
        comps.push({ id: nextId('pout'), kind: 'port_out', name: net, x: px - 60, y: py, rot90: 0, flipX: true });
        return;
      }
      if (dir === 'up') {
        addWire([{ x: px, y: py }, { x: px, y: py - 20 }, { x: px + 20, y: py - 20 }]);
        comps.push({ id: nextId('pout'), kind: 'port_out', name: net, x: px + 60, y: py - 20, rot90: 0, flipX: false });
        return;
      }
      addWire([{ x: px, y: py }, { x: px, y: py + 20 }, { x: px + 20, y: py + 20 }]);
      comps.push({ id: nextId('pout'), kind: 'port_out', name: net, x: px + 60, y: py + 20, rot90: 0, flipX: false });
      return;
    }

    // Default clean net_label with dynamic clearance so long hierarchical names NEVER overlap symbols!
    const halfW = computeSchematicLabelWidth(net) / 2;
    const horizStub = Math.max(stubLen, Math.ceil((halfW + 18) / 20) * 20);
    const vertStub = Math.max(40, Math.ceil(stubLen / 20) * 20);
    const dx = dir === 'left' ? -horizStub : dir === 'right' ? horizStub : 0;
    const dy = dir === 'up' ? -vertStub : dir === 'down' ? vertStub : 0;
    if (dx !== 0 || dy !== 0) {
      addWire([{ x: px, y: py }, { x: px + dx, y: py + dy }]);
    }
    comps.push({
      id: nextId('lbl'),
      kind: 'net_label',
      name: net,
      x: px + dx,
      y: py + dy,
      rot90: 0,
      flipX: false,
    });
  };

  /** True when an internal motif net also connects to external devices/passives outside the motif */
  const needsExternalNetLabel = (rawNet: string, localPinCount: number, labelNamed = false): boolean => {
    const net = normNet(rawNet);
    if (!net || isRail(net)) return false;
    if ((netPinDegree.get(net) ?? 0) > localPinCount) return true;
    if (externalConnectedNets?.has(net)) return true;
    if (labelNamed && !/^N\d+$/.test(net)) return true;
    return false;
  };

  let curY = 60;
  const BASE_X = 120;

  // ==========================================================================
  // PASS 0: HIERARCHICAL SUBCELL BLOCKS (CLEAN SIGNAL-FLOW BLOCK DIAGRAM!)
  // ==========================================================================
  if (subcellBlocks.length > 0) {
    const cols = Math.min(4, Math.max(1, subcellBlocks.length));
    let rowX = BASE_X + 120;
    let rowY = curY + 120;
    let rowMaxBottom = rowY + 80;
    let colIdx = 0;

    for (const sb of subcellBlocks) {
      summary.subcellCount = (summary.subcellCount ?? 0) + 1;
      const geom = computeSubcellSymbolGeometry(sb.pins, sb.subcellName, sb.symbolStyle);
      const maxLeftW = geom.pins
        .filter((p) => p.side === 'left')
        .reduce((mx, p) => Math.max(mx, computeSchematicLabelWidth(sb.pinNets[p.name] || '')), 40);
      const maxRightW = geom.pins
        .filter((p) => p.side === 'right')
        .reduce((mx, p) => Math.max(mx, computeSchematicLabelWidth(sb.pinNets[p.name] || '')), 40);

      const leftClear = Math.ceil((geom.halfW + 20 + maxLeftW + 40) / 20) * 20;
      const rightClear = Math.ceil((geom.halfW + 20 + maxRightW + 40) / 20) * 20;
      const cx = Math.round((rowX + leftClear) / 20) * 20;
      const cy = Math.round((rowY + geom.halfH + 40) / 20) * 20;

      comps.push({
        id: sb.id,
        kind: 'subcell',
        name: sb.name,
        x: cx,
        y: cy,
        rot90: 0,
        flipX: false,
        subcellId: sb.subcellId,
        subcellName: sb.subcellName,
        symbolStyle: sb.symbolStyle,
        accentColor: sb.accentColor,
        symbolPins: sb.pins,
      });

      for (const gp of geom.pins) {
        const net = normNet(sb.pinNets[gp.name] || '');
        if (!net) continue;
        const dir =
          gp.side === 'left'
            ? 'left'
            : gp.side === 'right'
            ? 'right'
            : gp.side === 'top'
            ? 'up'
            : 'down';
        attachNet(cx + gp.lx, cy + gp.ly, net, dir, 40);
      }

      rowX = cx + rightClear + 40;
      rowMaxBottom = Math.max(rowMaxBottom, cy + geom.halfH + 100);
      colIdx++;
      if (colIdx >= cols) {
        colIdx = 0;
        rowX = BASE_X + 120;
        rowY = rowMaxBottom + 80;
        rowMaxBottom = rowY + 80;
      }
    }
    curY = rowMaxBottom + 60;
  }

  // ==========================================================================
  // PASS 1: 5T DIFFERENTIAL PAIR OTA & 2-STAGE MILLER OP-AMP
  // ==========================================================================
  while (true) {
    const availNmos = mosfets.filter((m) => m.type === 'nmos' && !usedMos.has(m.id));
    const availPmos = mosfets.filter((m) => m.type === 'pmos' && !usedMos.has(m.id));

    let foundOta: {
      mn1: LogicalMos;
      mn2: LogicalMos;
      mp1: LogicalMos;
      mp2: LogicalMos;
      mtail: LogicalMos | null;
      tailNet: string;
      stage1Out: string;
      diodeNet: string;
    } | null = null;

    outerOta: for (let i = 0; i < availNmos.length; i++) {
      for (let j = i + 1; j < availNmos.length; j++) {
        const a = availNmos[i];
        const b = availNmos[j];
        if (a.g === b.g) continue;
        // Find shared non-rail tail node
        const sharedCandidates = [a.s, a.d].filter((n) => !isRail(n) && hasChannelNet(b, n));
        for (const tailNet of sharedCandidates) {
          const da = otherChannelNet(a, tailNet);
          const db = otherChannelNet(b, tailNet);
          if (isRail(da) || isRail(db) || da === db) continue;

          // Look for active PMOS current mirror loads on (da, db)
          const pOnA = availPmos.filter(
            (p) => (isVdd(p.s) && p.d === da) || (isVdd(p.d) && p.s === da)
          );
          const pOnB = availPmos.filter(
            (p) => (isVdd(p.s) && p.d === db) || (isVdd(p.d) && p.s === db)
          );
          for (const pa of pOnA) {
            for (const pb of pOnB) {
              if (pa.id === pb.id || pa.g !== pb.g) continue;
              const paDiode = isDiodeConnected(pa);
              const pbDiode = isDiodeConnected(pb);
              if (!paDiode && !pbDiode) continue;

              // Orient so diode-connected side is on the LEFT (mp1 / mn1)
              const mn1 = paDiode ? a : b;
              const mn2 = paDiode ? b : a;
              const mp1 = paDiode ? pa : pb;
              const mp2 = paDiode ? pb : pa;
              const diodeNet = paDiode ? da : db;
              const stage1Out = paDiode ? db : da;

              const mtail =
                availNmos.find(
                  (t) =>
                    t.id !== mn1.id &&
                    t.id !== mn2.id &&
                    ((hasChannelNet(t, tailNet) && isGnd(otherChannelNet(t, tailNet))))
                ) || null;

              foundOta = { mn1, mn2, mp1, mp2, mtail, tailNet, stage1Out, diodeNet };
              break outerOta;
            }
          }
        }
      }
    }

    if (!foundOta) break;

    const { mn1, mn2, mp1, mp2, mtail, tailNet, stage1Out, diodeNet } = foundOta;
    usedMos.add(mn1.id);
    usedMos.add(mn2.id);
    usedMos.add(mp1.id);
    usedMos.add(mp2.id);
    if (mtail) usedMos.add(mtail.id);

    // Check for Stage 2 Common-Source Output Stage (Miller Op-Amp!)
    let stage2: {
      mp3: LogicalMos;
      mn3: LogicalMos;
      outNet: string;
      compRes: LogicalTwoTerm | null;
      compCap: LogicalTwoTerm | null;
    } | null = null;

    const candMp3 = mosfets.find(
      (p) =>
        p.type === 'pmos' &&
        !usedMos.has(p.id) &&
        p.g === stage1Out &&
        (isVdd(p.s) || isVdd(p.d))
    );
    if (candMp3) {
      const outNet = isVdd(candMp3.s) ? candMp3.d : candMp3.s;
      const candMn3 = mosfets.find(
        (n) =>
          n.type === 'nmos' &&
          !usedMos.has(n.id) &&
          hasChannelNet(n, outNet) &&
          isGnd(otherChannelNet(n, outNet))
      );
      if (candMn3 && !isRail(outNet)) {
        // Optional Miller compensation: direct C or series R-C between stage1Out and outNet
        let compRes: LogicalTwoTerm | null = null;
        let compCap: LogicalTwoTerm | null = null;

        const directCap = twoTerms.find(
          (t) =>
            !usedTwo.has(t.id) &&
            t.kind === 'cap' &&
            ((t.a === stage1Out && t.b === outNet) || (t.b === stage1Out && t.a === outNet))
        );
        if (directCap) {
          compCap = directCap;
        } else {
          // Series R + C connecting stage1Out <-> mid <-> outNet
          for (const r of twoTerms) {
            if (usedTwo.has(r.id) || r.kind !== 'res') continue;
            const rMid = r.a === stage1Out ? r.b : r.b === stage1Out ? r.a : null;
            if (!rMid) continue;
            const c = twoTerms.find(
              (ct) =>
                !usedTwo.has(ct.id) &&
                ct.kind === 'cap' &&
                ((ct.a === rMid && ct.b === outNet) || (ct.b === rMid && ct.a === outNet))
            );
            if (c) {
              compRes = r;
              compCap = c;
              break;
            }
          }
          // Also check reversed C + R order
          if (!compCap) {
            for (const c of twoTerms) {
              if (usedTwo.has(c.id) || c.kind !== 'cap') continue;
              const cMid = c.a === stage1Out ? c.b : c.b === stage1Out ? c.a : null;
              if (!cMid) continue;
              const r = twoTerms.find(
                (rt) =>
                  !usedTwo.has(rt.id) &&
                  rt.kind === 'res' &&
                  ((rt.a === cMid && rt.b === outNet) || (rt.b === cMid && rt.a === outNet))
              );
              if (r) {
                compRes = r;
                compCap = c;
                break;
              }
            }
          }
        }

        usedMos.add(candMp3.id);
        usedMos.add(candMn3.id);
        if (compRes) usedTwo.add(compRes.id);
        if (compCap) usedTwo.add(compCap.id);
        stage2 = { mp3: candMp3, mn3: candMn3, outNet, compRes, compCap };
      }
    }

    const oy = curY;
    const cxL = BASE_X + 160; // 280
    const cxR = BASE_X + 480; // 600 (320px span -> wide breathing room for MN1/MN2 W/L text!)
    const cxM = BASE_X + 320; // 440

    // Active PMOS load current mirror (facing each other!)
    addMosComp(mp1, cxL, oy + 100, true); // Gate right
    addMosComp(mp2, cxR, oy + 100, false); // Gate left

    // Diff Pair NMOS (facing outward for VIP left / VIN right!)
    addMosComp(mn1, cxL, oy + 260, false); // Gate left
    addMosComp(mn2, cxR, oy + 260, true); // Gate right

    // Mirror common gate wire + diode tie
    addWire([{ x: cxL + 40, y: oy + 100 }, { x: cxR - 40, y: oy + 100 }]);
    addWire([{ x: cxL, y: oy + 140 }, { x: cxL, y: oy + 220 }]);
    addWire([
      { x: cxL, y: oy + 160 },
      { x: cxL + 120, y: oy + 160 },
      { x: cxL + 120, y: oy + 100 },
    ]);
    if (needsExternalNetLabel(diodeNet, 4)) {
      attachNet(cxL, oy + 160, diodeNet, 'left', 40);
    }

    // Right branch drain-to-drain wire (stage1Out)
    addWire([{ x: cxR, y: oy + 140 }, { x: cxR, y: oy + 220 }]);

    // Tail bus
    addWire([
      { x: cxL, y: oy + 300 },
      { x: cxL, y: oy + 320 },
      { x: cxR, y: oy + 320 },
      { x: cxR, y: oy + 300 },
    ]);

    // Diff pair inputs
    attachNet(cxL - 40, oy + 260, mn1.g, 'left', 40);
    attachNet(cxR + 40, oy + 260, mn2.g, 'right', 40);

    // Tail transistor
    if (mtail) {
      addMosComp(mtail, cxM, oy + 380, false);
      addWire([{ x: cxM, y: oy + 320 }, { x: cxM, y: oy + 340 }]);
      attachNet(cxM - 40, oy + 380, mtail.g, 'left', 40);
      if (needsExternalNetLabel(tailNet, 3)) {
        attachNet(cxR, oy + 320, tailNet, 'right', 40);
      }
    } else {
      attachNet(cxM, oy + 320, tailNet, 'down', 40);
    }

    if (stage2) {
      summary.millerCount++;
      const cx2 = BASE_X + 820; // 940
      addMosComp(stage2.mp3, cx2, oy + 120, false);
      addMosComp(stage2.mn3, cx2, oy + 380, false);

      // Shared top VDD rail across MP1, MP2, MP3
      addWire([
        { x: cxL, y: oy + 60 },
        { x: cxL, y: oy + 40 },
        { x: cx2, y: oy + 40 },
        { x: cx2, y: oy + 80 },
      ]);
      addWire([{ x: cxR, y: oy + 40 }, { x: cxR, y: oy + 60 }]);
      comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: cxR, y: oy + 20, rot90: 0, flipX: false });

      // Shared bottom GND rail across MTAIL & MN3
      if (mtail) {
        addWire([
          { x: cxM, y: oy + 420 },
          { x: cxM, y: oy + 460 },
          { x: cx2, y: oy + 460 },
          { x: cx2, y: oy + 420 },
        ]);
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cxR, y: oy + 480, rot90: 0, flipX: false });
      } else {
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cx2, y: oy + 440, rot90: 0, flipX: false });
      }

      // Stage 1 output -> MP3 gate + optional Miller Rz-Cc network
      addWire([
        { x: cxR, y: oy + 180 },
        { x: cxR + 40, y: oy + 180 },
        { x: cxR + 40, y: oy + 120 },
        { x: cx2 - 40, y: oy + 120 },
      ]);
      // Stage 2 drain-drain wire (VOUT)
      addWire([{ x: cx2, y: oy + 160 }, { x: cx2, y: oy + 340 }]);

      if (stage2.compRes && stage2.compCap) {
        addTwoComp(stage2.compRes, BASE_X + 600, oy + 180, 1);
        addTwoComp(stage2.compCap, BASE_X + 700, oy + 180, 1);
        addWire([{ x: cxR + 40, y: oy + 180 }, { x: BASE_X + 560, y: oy + 180 }]);
        addWire([{ x: BASE_X + 640, y: oy + 180 }, { x: BASE_X + 660, y: oy + 180 }]);
        addWire([{ x: BASE_X + 740, y: oy + 180 }, { x: cx2, y: oy + 180 }]);
        const rMid = stage2.compRes.a === stage1Out ? stage2.compRes.b : stage2.compRes.a;
        if (needsExternalNetLabel(rMid, 2, true)) {
          attachNet(BASE_X + 640, oy + 180, rMid, 'up', 40);
        }
      } else if (stage2.compCap) {
        addTwoComp(stage2.compCap, BASE_X + 660, oy + 180, 1);
        addWire([{ x: cxR + 40, y: oy + 180 }, { x: BASE_X + 620, y: oy + 180 }]);
        addWire([{ x: BASE_X + 700, y: oy + 180 }, { x: cx2, y: oy + 180 }]);
      }

      // Label Stage 1 node on a clean left stub (never sitting on top of the vertical wire!),
      // bias for MN3, and final output VOUT
      const stage1LocalPins = 3 + (stage2.compRes || stage2.compCap ? 1 : 0);
      if (needsExternalNetLabel(stage1Out, stage1LocalPins, true)) {
        attachNet(cxR, oy + 180, stage1Out, 'left', 60);
      }
      attachNet(cx2 - 40, oy + 380, stage2.mn3.g, 'left', 40);
      attachNet(cx2, oy + 240, stage2.outNet, 'right', 40);
      curY += 540;
    } else {
      summary.otaCount++;
      // Pure 5T OTA supply rails & output
      addWire([
        { x: cxL, y: oy + 60 },
        { x: cxL, y: oy + 40 },
        { x: cxR, y: oy + 40 },
        { x: cxR, y: oy + 60 },
      ]);
      comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: cxM, y: oy + 20, rot90: 0, flipX: false });
      if (mtail) {
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cxM, y: oy + 440, rot90: 0, flipX: false });
      }
      attachNet(cxR, oy + 180, stage1Out, 'right', 60);
      curY += 500;
    }
  }

  // ==========================================================================
  // PASS 2: STANDALONE CURRENT MIRRORS (NMOS & PMOS, 1:1 / 1:2 / 1:N FACING!)
  // ==========================================================================
  for (const kind of ['nmos', 'pmos'] as const) {
    const railCheck = kind === 'pmos' ? isVdd : isGnd;
    while (true) {
      const avail = mosfets.filter(
        (m) => m.type === kind && !usedMos.has(m.id) && (railCheck(m.s) || railCheck(m.d))
      );
      const refDev = avail.find((m) => isDiodeConnected(m));
      if (!refDev) break;
      const mirrorOuts = avail.filter((m) => m.id !== refDev.id && m.g === refDev.g);
      if (mirrorOuts.length === 0) break;

      usedMos.add(refDev.id);
      mirrorOuts.forEach((m) => usedMos.add(m.id));
      summary.mirrorCount++;

      const oy = curY;
      const cy = oy + 160;
      const refDrainNet = kind === 'nmos'
        ? (isGnd(refDev.s) ? refDev.d : refDev.s)
        : (isVdd(refDev.s) ? refDev.d : refDev.s);
      const mirrorMaxLblW = Math.max(
        60,
        computeSchematicLabelWidth(refDrainNet),
        ...mirrorOuts.map((mo) =>
          computeSchematicLabelWidth(
            kind === 'nmos' ? (isGnd(mo.s) ? mo.d : mo.s) : (isVdd(mo.s) ? mo.d : mo.s)
          )
        )
      );
      const cxRef = BASE_X + Math.max(160, Math.ceil((mirrorMaxLblW / 2 + 100) / 20) * 20);
      const pitchX = Math.max(240, Math.ceil((mirrorMaxLblW + 160) / 20) * 20);

      // Diode-connected reference transistor faces RIGHT (`flipX: true`)
      addMosComp(refDev, cxRef, cy, true);
      // Mirrored output transistor(s) face LEFT (`flipX: false`) toward reference!
      const outXs: number[] = [];
      mirrorOuts.forEach((mo, idx) => {
        const cxOut = cxRef + (idx + 1) * pitchX;
        outXs.push(cxOut);
        addMosComp(mo, cxOut, cy, false);
      });

      const lastOutX = outXs[outXs.length - 1];
      const midRailX = Math.round((cxRef + lastOutX) / 2 / 20) * 20;

      // Common gate wire directly linking MREF.G to MOUT_0.G; for 3+ branches attach clean named gate labels
      // so the wire never pierces through middle transistor bodies!
      addWire([{ x: cxRef + 40, y: cy }, { x: outXs[0] - 40, y: cy }]);
      for (let k = 1; k < outXs.length; k++) {
        attachNet(outXs[k] - 40, cy, refDrainNet, 'left', 20);
      }

      if (kind === 'nmos') {
        // Shared bottom GND rail
        addWire([
          { x: cxRef, y: cy + 40 },
          { x: cxRef, y: cy + 60 },
          { x: lastOutX, y: cy + 60 },
          { x: lastOutX, y: cy + 40 },
        ]);
        for (let k = 0; k < outXs.length - 1; k++) {
          addWire([{ x: outXs[k], y: cy + 40 }, { x: outXs[k], y: cy + 60 }]);
        }
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: midRailX, y: cy + 80, rot90: 0, flipX: false });

        // Diode-connection loop above MREF.D -> common gate bus
        addWire([{ x: cxRef, y: cy - 40 }, { x: cxRef, y: cy - 80 }]);
        addWire([
          { x: cxRef, y: cy - 60 },
          { x: cxRef + 100, y: cy - 60 },
          { x: cxRef + 100, y: cy },
        ]);
        const refDrain = isGnd(refDev.s) ? refDev.d : refDev.s;
        attachNet(cxRef, cy - 80, refDrain, 'up', 20);

        // Group parallel output drains sharing the exact same net (e.g. 1:2 two-finger mirror!)
        const outDrains = mirrorOuts.map((mo) => (isGnd(mo.s) ? mo.d : mo.s));
        const allSameOut = outDrains.every((d) => d === outDrains[0]);
        if (allSameOut && mirrorOuts.length >= 2) {
          addWire([
            { x: outXs[0], y: cy - 40 },
            { x: outXs[0], y: cy - 80 },
            { x: lastOutX, y: cy - 80 },
            { x: lastOutX, y: cy - 40 },
          ]);
          for (let k = 1; k < outXs.length - 1; k++) {
            addWire([{ x: outXs[k], y: cy - 40 }, { x: outXs[k], y: cy - 80 }]);
          }
          attachNet(lastOutX, cy - 80, outDrains[0], 'up', 20);
        } else {
          mirrorOuts.forEach((_, k) => {
            addWire([{ x: outXs[k], y: cy - 40 }, { x: outXs[k], y: cy - 80 }]);
            attachNet(outXs[k], cy - 80, outDrains[k], 'up', 20);
          });
        }
      } else {
        // PMOS mirror: shared top VDD rail
        addWire([
          { x: cxRef, y: cy - 40 },
          { x: cxRef, y: cy - 60 },
          { x: lastOutX, y: cy - 60 },
          { x: lastOutX, y: cy - 40 },
        ]);
        for (let k = 0; k < outXs.length - 1; k++) {
          addWire([{ x: outXs[k], y: cy - 40 }, { x: outXs[k], y: cy - 60 }]);
        }
        comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: midRailX, y: cy - 80, rot90: 0, flipX: false });

        // Diode-connection loop below MREF.D -> common gate bus
        addWire([{ x: cxRef, y: cy + 40 }, { x: cxRef, y: cy + 80 }]);
        addWire([
          { x: cxRef, y: cy + 60 },
          { x: cxRef + 100, y: cy + 60 },
          { x: cxRef + 100, y: cy },
        ]);
        const refDrain = isVdd(refDev.s) ? refDev.d : refDev.s;
        attachNet(cxRef, cy + 80, refDrain, 'down', 20);

        const outDrains = mirrorOuts.map((mo) => (isVdd(mo.s) ? mo.d : mo.s));
        const allSameOut = outDrains.every((d) => d === outDrains[0]);
        if (allSameOut && mirrorOuts.length >= 2) {
          addWire([
            { x: outXs[0], y: cy + 40 },
            { x: outXs[0], y: cy + 80 },
            { x: lastOutX, y: cy + 80 },
            { x: lastOutX, y: cy + 40 },
          ]);
          for (let k = 1; k < outXs.length - 1; k++) {
            addWire([{ x: outXs[k], y: cy + 40 }, { x: outXs[k], y: cy + 80 }]);
          }
          attachNet(lastOutX, cy + 80, outDrains[0], 'down', 20);
        } else {
          mirrorOuts.forEach((_, k) => {
            addWire([{ x: outXs[k], y: cy + 40 }, { x: outXs[k], y: cy + 80 }]);
            attachNet(outXs[k], cy + 80, outDrains[k], 'down', 20);
          });
        }
      }

      curY += 320;
    }
  }

  // ==========================================================================
  // PASS 3: CMOS GATE RECOGNITION (6T CROSS-COUPLED SRAM + INV / NAND2 / NOR2)
  // Run BEFORE standalone diff-pair so NAND2/NOR2 NMOS stacks are never mistaken for diff pairs!
  // ==========================================================================
  const remainingForGates: GateMosfetInput[] = mosfets
    .filter((m) => !usedMos.has(m.id))
    .map((m) => ({
      id: m.id,
      type: m.type,
      gateNet: m.g,
      drainNet: m.d,
      sourceNet: m.s,
    }));

  const mosById = new Map<string, LogicalMos>();
  for (const m of mosfets) mosById.set(m.id, m);

  const rec = recognizeCmosGates(remainingForGates);
  const usedGateIds = new Set<string>();

  // 3A. Detect Cross-Coupled Inverter Latch / 6T SRAM Bitcell!
  const invGates = rec.gates.filter((g) => g.kind === 'INV');
  for (let i = 0; i < invGates.length; i++) {
    const gL = invGates[i];
    if (usedGateIds.has(gL.id)) continue;
    const gR = invGates.find(
      (g) =>
        !usedGateIds.has(g.id) &&
        g.id !== gL.id &&
        g.output === gL.inputs[0] &&
        g.inputs[0] === gL.output
    );
    if (!gR) continue;

    usedGateIds.add(gL.id);
    usedGateIds.add(gR.id);
    gL.mosfets.forEach((m) => usedMos.add(m.id));
    gR.mosfets.forEach((m) => usedMos.add(m.id));
    summary.sramCount++;

    const pL = mosById.get(gL.mosfets.find((m) => m.type === 'pmos')!.id)!;
    const nL = mosById.get(gL.mosfets.find((m) => m.type === 'nmos')!.id)!;
    const pR = mosById.get(gR.mosfets.find((m) => m.type === 'pmos')!.id)!;
    const nR = mosById.get(gR.mosfets.find((m) => m.type === 'nmos')!.id)!;

    const qNet = gL.output;
    const qbNet = gR.output;

    // Optional access NMOS transistors touching Q and QB with same wordline gate!
    const accL =
      mosfets.find(
        (m) =>
          m.type === 'nmos' &&
          !usedMos.has(m.id) &&
          hasChannelNet(m, qNet) &&
          !isRail(otherChannelNet(m, qNet))
      ) || null;
    const accR =
      accL
        ? mosfets.find(
            (m) =>
              m.type === 'nmos' &&
              !usedMos.has(m.id) &&
              m.id !== accL.id &&
              m.g === accL.g &&
              hasChannelNet(m, qbNet) &&
              !isRail(otherChannelNet(m, qbNet))
          ) || null
        : null;

    if (accL) usedMos.add(accL.id);
    if (accR) usedMos.add(accR.id);

    const oy = curY;
    const cxL = BASE_X + 200; // 320
    const cxR = BASE_X + 440; // 560
    const cxM = BASE_X + 320; // 440

    // Left inverter mirrored (`flipX: true`) facing right into cross-couple; right inverter (`flipX: false`) facing left!
    addMosComp(pL, cxL, oy + 100, true);
    addMosComp(nL, cxL, oy + 300, true);
    addMosComp(pR, cxR, oy + 100, false);
    addMosComp(nR, cxR, oy + 300, false);

    // VDD & GND buses
    addWire([
      { x: cxL, y: oy + 60 },
      { x: cxL, y: oy + 40 },
      { x: cxR, y: oy + 40 },
      { x: cxR, y: oy + 60 },
    ]);
    comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: cxM, y: oy + 20, rot90: 0, flipX: false });
    addWire([
      { x: cxL, y: oy + 340 },
      { x: cxL, y: oy + 360 },
      { x: cxR, y: oy + 360 },
      { x: cxR, y: oy + 340 },
    ]);
    comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cxM, y: oy + 380, rot90: 0, flipX: false });

    // Vertical Q & QB spines
    addWire([{ x: cxL, y: oy + 140 }, { x: cxL, y: oy + 260 }]);
    addWire([{ x: cxR, y: oy + 140 }, { x: cxR, y: oy + 260 }]);

    // Cross-coupled feedback wires in the open center lane
    // Q (cxL) -> right inverter gates (cxR - 40)
    addWire([
      { x: cxL, y: oy + 180 },
      { x: cxR - 80, y: oy + 180 },
      { x: cxR - 80, y: oy + 100 },
      { x: cxR - 40, y: oy + 100 },
    ]);
    addWire([
      { x: cxR - 80, y: oy + 180 },
      { x: cxR - 80, y: oy + 300 },
      { x: cxR - 40, y: oy + 300 },
    ]);
    // QB (cxR) -> left inverter gates (cxL + 40)
    addWire([
      { x: cxR, y: oy + 220 },
      { x: cxL + 80, y: oy + 220 },
      { x: cxL + 80, y: oy + 100 },
      { x: cxL + 40, y: oy + 100 },
    ]);
    addWire([
      { x: cxL + 80, y: oy + 220 },
      { x: cxL + 80, y: oy + 300 },
      { x: cxL + 40, y: oy + 300 },
    ]);

    if (needsExternalNetLabel(qNet, 4 + (accL ? 1 : 0), true)) {
      comps.push({ id: nextId('lbl'), kind: 'net_label', name: qNet, x: cxL, y: oy + 180, rot90: 0, flipX: false });
    }
    if (needsExternalNetLabel(qbNet, 4 + (accR ? 1 : 0), true)) {
      comps.push({ id: nextId('lbl'), kind: 'net_label', name: qbNet, x: cxR, y: oy + 220, rot90: 0, flipX: false });
    }

    if (accL && accR) {
      // Horizontal access FETs (`rot90: 1`: Gate points UP to WL, left/right channel terminals!)
      addMosComp(accL, cxL - 140, oy + 200, false, 1);
      addMosComp(accR, cxR + 140, oy + 200, false, 1);
      addWire([{ x: cxL - 100, y: oy + 200 }, { x: cxL, y: oy + 200 }]);
      addWire([{ x: cxR, y: oy + 200 }, { x: cxR + 100, y: oy + 200 }]);
      const blNet = otherChannelNet(accL, qNet);
      const blbNet = otherChannelNet(accR, qbNet);
      attachNet(cxL - 180, oy + 200, blNet, 'left', 40);
      attachNet(cxR + 180, oy + 200, blbNet, 'right', 40);
      // Shared overhead WL bus
      addWire([
        { x: cxL - 140, y: oy + 160 },
        { x: cxL - 140, y: oy - 20 },
        { x: cxR + 140, y: oy - 20 },
        { x: cxR + 140, y: oy + 160 },
      ]);
      attachNet(cxL - 140, oy - 20, accL.g, 'left', 40);
    }

    curY += 460;
  }

  // 3B. Remaining Recognized Digital CMOS Gates (INV, NAND2, NOR2) in Clean Zero-Overlap Grid!
  const remainingGates = rec.gates.filter((g) => !usedGateIds.has(g.id));
  if (remainingGates.length > 0) {
    const N = remainingGates.length;
    const cols = N <= 3 ? N : N <= 8 ? 4 : Math.min(8, Math.ceil(Math.sqrt(N * 1.3)));
    const TILE_W = 540;
    const TILE_H = 500;
    const gridStartY = curY;

    remainingGates.forEach((g, idx) => {
      g.mosfets.forEach((m) => usedMos.add(m.id));
      summary.gateCount++;

      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = BASE_X + col * TILE_W;
      const ty = gridStartY + row * TILE_H;

      const pList = g.mosfets
        .filter((m) => m.type === 'pmos')
        .map((m) => mosById.get(m.id)!);
      const nList = g.mosfets
        .filter((m) => m.type === 'nmos')
        .map((m) => mosById.get(m.id)!);

      if (g.kind === 'INV' && pList.length === 1 && nList.length === 1) {
        const p = pList[0];
        const n = nList[0];
        const cx = tx + 220;
        addMosComp(p, cx, ty + 100, false);
        addMosComp(n, cx, ty + 240, false);
        comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: cx, y: ty + 40, rot90: 0, flipX: false });
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cx, y: ty + 300, rot90: 0, flipX: false });
        // Common gate wire
        addWire([
          { x: cx - 40, y: ty + 100 },
          { x: cx - 60, y: ty + 100 },
          { x: cx - 60, y: ty + 240 },
          { x: cx - 40, y: ty + 240 },
        ]);
        attachNet(cx - 60, ty + 170, p.g, 'left', 40);
        // Output wire
        addWire([{ x: cx, y: ty + 140 }, { x: cx, y: ty + 200 }]);
        addWire([{ x: cx, y: ty + 170 }, { x: cx + 100, y: ty + 170 }]);
        attachNet(cx + 100, ty + 170, g.output, 'right', 20);
      } else if (g.kind === 'NAND2' && pList.length === 2 && nList.length === 2) {
        // Order series NMOS: nTop touches g.output, nBot touches GND
        const nTop = nList.find((n) => hasChannelNet(n, g.output)) || nList[0];
        const nBot = nList.find((n) => n.id !== nTop.id) || nList[1];
        const p1 = pList[0];
        const p2 = pList[1];

        const xL = tx + 120;
        const xM = tx + 240;
        const xR = tx + 360;

        addMosComp(p1, xL, ty + 100, false);
        addMosComp(p2, xR, ty + 100, false);
        addMosComp(nTop, xM, ty + 220, false);
        addMosComp(nBot, xM, ty + 340, false);

        // Top VDD rail
        addWire([
          { x: xL, y: ty + 60 },
          { x: xL, y: ty + 40 },
          { x: xR, y: ty + 40 },
          { x: xR, y: ty + 60 },
        ]);
        comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: xM, y: ty + 20, rot90: 0, flipX: false });

        // Output bus connecting P1.D, P2.D, and N_TOP.D
        addWire([
          { x: xL, y: ty + 140 },
          { x: xL, y: ty + 160 },
          { x: xR, y: ty + 160 },
          { x: xR, y: ty + 140 },
        ]);
        addWire([{ x: xM, y: ty + 160 }, { x: xM, y: ty + 180 }]);
        addWire([{ x: xR, y: ty + 160 }, { x: xR + 40, y: ty + 160 }]);
        attachNet(xR + 40, ty + 160, g.output, 'right', 20);

        // Series NMOS connection & GND (label midNet if named or connected to external R/C/probe!)
        addWire([{ x: xM, y: ty + 260 }, { x: xM, y: ty + 300 }]);
        const nandMidNet = otherChannelNet(nTop, g.output);
        if (needsExternalNetLabel(nandMidNet, 2, true)) {
          attachNet(xM, ty + 280, nandMidNet, 'right', 40);
        }
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: xM, y: ty + 400, rot90: 0, flipX: false });

        // Clean zero-overlap gate stubs
        attachNet(xL - 40, ty + 100, p1.g, 'left', 40);
        attachNet(xR - 40, ty + 100, p2.g, 'left', 20);
        attachNet(xM - 40, ty + 220, nTop.g, 'left', 40);
        attachNet(xM - 40, ty + 340, nBot.g, 'left', 40);
      } else if (g.kind === 'NOR2' && pList.length === 2 && nList.length === 2) {
        // Order series PMOS: pTop touches VDD, pBot touches g.output
        const pTop = pList.find((p) => isVdd(p.s) || isVdd(p.d)) || pList[0];
        const pBot = pList.find((p) => p.id !== pTop.id) || pList[1];
        const n1 = nList[0];
        const n2 = nList[1];

        const xL = tx + 120;
        const xM = tx + 240;
        const xR = tx + 360;

        addMosComp(pTop, xM, ty + 100, false);
        addMosComp(pBot, xM, ty + 220, false);
        addMosComp(n1, xL, ty + 340, false);
        addMosComp(n2, xR, ty + 340, false);

        // VDD + series PMOS wire (label midNet if named or connected to external R/C/probe!)
        comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: xM, y: ty + 40, rot90: 0, flipX: false });
        addWire([{ x: xM, y: ty + 140 }, { x: xM, y: ty + 180 }]);
        const norMidNet = otherChannelNet(pBot, g.output);
        if (needsExternalNetLabel(norMidNet, 2, true)) {
          attachNet(xM, ty + 160, norMidNet, 'right', 40);
        }

        // Output bus connecting P_BOT.D, N1.D, and N2.D
        addWire([{ x: xM, y: ty + 260 }, { x: xM, y: ty + 280 }]);
        addWire([
          { x: xL, y: ty + 300 },
          { x: xL, y: ty + 280 },
          { x: xR, y: ty + 280 },
          { x: xR, y: ty + 300 },
        ]);
        addWire([{ x: xR, y: ty + 280 }, { x: xR + 40, y: ty + 280 }]);
        attachNet(xR + 40, ty + 280, g.output, 'right', 20);

        // Shared bottom GND rail
        addWire([
          { x: xL, y: ty + 380 },
          { x: xL, y: ty + 400 },
          { x: xR, y: ty + 400 },
          { x: xR, y: ty + 380 },
        ]);
        comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: xM, y: ty + 420, rot90: 0, flipX: false });

        // Clean zero-overlap gate stubs
        attachNet(xM - 40, ty + 100, pTop.g, 'left', 40);
        attachNet(xM - 40, ty + 220, pBot.g, 'left', 40);
        attachNet(xL - 40, ty + 340, n1.g, 'left', 40);
        attachNet(xR - 40, ty + 340, n2.g, 'left', 20);
      }
    });

    const rowsUsed = Math.ceil(N / cols);
    curY = gridStartY + rowsUsed * TILE_H + 40;
  }

  // ==========================================================================
  // PASS 4: STANDALONE DIFFERENTIAL PAIR (NMOS OR PMOS, WITH OR WITHOUT TAIL/LOADS!)
  // ==========================================================================
  for (const diffKind of ['nmos', 'pmos'] as const) {
    const tailRailCheck = diffKind === 'nmos' ? isGnd : isVdd;
    const loadRailCheck = diffKind === 'nmos' ? isVdd : isGnd;
    while (true) {
      const avail = mosfets.filter((m) => m.type === diffKind && !usedMos.has(m.id));
      let foundDiff: {
        m1: LogicalMos;
        m2: LogicalMos;
        mtail: LogicalMos | null;
        tailNet: string;
        d1: string;
        d2: string;
        r1: LogicalTwoTerm | null;
        r2: LogicalTwoTerm | null;
      } | null = null;

      outerDiff: for (let i = 0; i < avail.length; i++) {
        for (let j = i + 1; j < avail.length; j++) {
          const a = avail[i];
          const b = avail[j];
          if (a.g === b.g) continue;
          const shared = [a.s, a.d].filter((n) => n && !isRail(n) && hasChannelNet(b, n));
          for (const tailNet of shared) {
            const d1 = otherChannelNet(a, tailNet);
            const d2 = otherChannelNet(b, tailNet);
            if (!d1 || !d2 || isRail(d1) || isRail(d2) || d1 === d2) continue;
            const mtail =
              avail.find(
                (t) =>
                  t.id !== a.id &&
                  t.id !== b.id &&
                  hasChannelNet(t, tailNet) &&
                  tailRailCheck(otherChannelNet(t, tailNet))
              ) || null;
            const r1 =
              twoTerms.find(
                (r) =>
                  !usedTwo.has(r.id) &&
                  r.kind === 'res' &&
                  ((r.a === d1 && loadRailCheck(r.b)) || (r.b === d1 && loadRailCheck(r.a)))
              ) || null;
            const r2 =
              twoTerms.find(
                (r) =>
                  !usedTwo.has(r.id) &&
                  r.kind === 'res' &&
                  r.id !== r1?.id &&
                  ((r.a === d2 && loadRailCheck(r.b)) || (r.b === d2 && loadRailCheck(r.a)))
              ) || null;

            const isMatchedPair =
              a.wLambda === b.wLambda && a.lLambda === b.lLambda && a.mult === b.mult;
            if (mtail || (r1 && r2) || isMatchedPair) {
              foundDiff = { m1: a, m2: b, mtail, tailNet, d1, d2, r1, r2 };
              break outerDiff;
            }
          }
        }
      }

      if (!foundDiff) break;
      const { m1, m2, mtail, tailNet, d1, d2, r1, r2 } = foundDiff;
      usedMos.add(m1.id);
      usedMos.add(m2.id);
      if (mtail) usedMos.add(mtail.id);
      if (r1) usedTwo.add(r1.id);
      if (r2) usedTwo.add(r2.id);
      summary.diffPairCount++;

      const oy = curY;
      const maxLblW = Math.max(
        60,
        ...[m1.g, m2.g, d1, d2, tailNet].map(computeSchematicLabelWidth)
      );
      const halfSpan = Math.max(160, Math.ceil((maxLblW + 140) / 40) * 20);
      const leftPad = Math.max(160, Math.ceil((computeSchematicLabelWidth(m1.g) + 80) / 20) * 20);
      const cxL = BASE_X + leftPad;
      const cxM = cxL + halfSpan;
      const cxR = cxL + halfSpan * 2;

      if (diffKind === 'nmos') {
        const diffY = r1 || r2 ? oy + 240 : oy + 140;
        addMosComp(m1, cxL, diffY, false); // Left input facing left
        addMosComp(m2, cxR, diffY, true); // Right input facing right
        attachNet(cxL - 40, diffY, m1.g, 'left', 40);
        attachNet(cxR + 40, diffY, m2.g, 'right', 40);

        if (r1 && r2) {
          addTwoComp(r1, cxL, oy + 100, 0);
          addTwoComp(r2, cxR, oy + 100, 0);
          addWire([
            { x: cxL, y: oy + 60 },
            { x: cxL, y: oy + 40 },
            { x: cxR, y: oy + 40 },
            { x: cxR, y: oy + 60 },
          ]);
          comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: cxM, y: oy + 20, rot90: 0, flipX: false });
          addWire([{ x: cxL, y: oy + 140 }, { x: cxL, y: diffY - 40 }]);
          addWire([{ x: cxR, y: oy + 140 }, { x: cxR, y: diffY - 40 }]);
          attachNet(cxL, oy + 180, d1, 'left', 40);
          attachNet(cxR, oy + 180, d2, 'right', 40);
        } else {
          attachNet(cxL, diffY - 40, d1, 'up', 40);
          attachNet(cxR, diffY - 40, d2, 'up', 40);
        }

        addWire([
          { x: cxL, y: diffY + 40 },
          { x: cxL, y: diffY + 60 },
          { x: cxR, y: diffY + 60 },
          { x: cxR, y: diffY + 40 },
        ]);
        if (mtail) {
          addMosComp(mtail, cxM, diffY + 120, false);
          addWire([{ x: cxM, y: diffY + 60 }, { x: cxM, y: diffY + 80 }]);
          comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cxM, y: diffY + 180, rot90: 0, flipX: false });
          attachNet(cxM - 40, diffY + 120, mtail.g, 'left', 40);
          if (needsExternalNetLabel(tailNet, 3)) {
            attachNet(cxR, diffY + 60, tailNet, 'right', 40);
          }
          curY = diffY + 260;
        } else {
          attachNet(cxM, diffY + 60, tailNet, 'down', 40);
          curY = diffY + 180;
        }
      } else {
        // PMOS differential pair: shared tail bus on TOP (S=-40), drains on BOTTOM (D=+40)!
        const diffY = mtail ? oy + 240 : oy + 160;
        addMosComp(m1, cxL, diffY, false);
        addMosComp(m2, cxR, diffY, true);
        attachNet(cxL - 40, diffY, m1.g, 'left', 40);
        attachNet(cxR + 40, diffY, m2.g, 'right', 40);

        addWire([
          { x: cxL, y: diffY - 40 },
          { x: cxL, y: diffY - 60 },
          { x: cxR, y: diffY - 60 },
          { x: cxR, y: diffY - 40 },
        ]);
        if (mtail) {
          addMosComp(mtail, cxM, diffY - 120, false);
          addWire([{ x: cxM, y: diffY - 80 }, { x: cxM, y: diffY - 60 }]);
          comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: cxM, y: diffY - 180, rot90: 0, flipX: false });
          attachNet(cxM - 40, diffY - 120, mtail.g, 'left', 40);
          if (needsExternalNetLabel(tailNet, 3)) {
            attachNet(cxR, diffY - 60, tailNet, 'right', 40);
          }
        } else {
          attachNet(cxM, diffY - 60, tailNet, 'up', 40);
        }

        if (r1 && r2) {
          const resY = diffY + 140;
          addTwoComp(r1, cxL, resY, 0);
          addTwoComp(r2, cxR, resY, 0);
          addWire([{ x: cxL, y: diffY + 40 }, { x: cxL, y: resY - 40 }]);
          addWire([{ x: cxR, y: diffY + 40 }, { x: cxR, y: resY - 40 }]);
          attachNet(cxL, diffY + 80, d1, 'left', 40);
          attachNet(cxR, diffY + 80, d2, 'right', 40);
          addWire([
            { x: cxL, y: resY + 40 },
            { x: cxL, y: resY + 60 },
            { x: cxR, y: resY + 60 },
            { x: cxR, y: resY + 40 },
          ]);
          comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cxM, y: resY + 80, rot90: 0, flipX: false });
          curY = resY + 160;
        } else {
          attachNet(cxL, diffY + 40, d1, 'down', 40);
          attachNet(cxR, diffY + 40, d2, 'down', 40);
          curY = diffY + 160;
        }
      }
    }
  }

  // ==========================================================================
  // PASS 4B: COMMON-SOURCE / ACTIVE-LOAD GAIN STAGE (PMOS OVER NMOS SHARING DRAIN)
  // ==========================================================================
  while (true) {
    const availP = mosfets.filter(
      (m) => m.type === 'pmos' && !usedMos.has(m.id) && (isVdd(m.s) || isVdd(m.d))
    );
    const availN = mosfets.filter(
      (m) => m.type === 'nmos' && !usedMos.has(m.id) && (isGnd(m.s) || isGnd(m.d))
    );
    let foundCs: { p: LogicalMos; n: LogicalMos; outNet: string } | null = null;
    for (const p of availP) {
      const pOut = isVdd(p.s) ? p.d : p.s;
      if (isRail(pOut)) continue;
      const n = availN.find((nm) => (isGnd(nm.s) ? nm.d : nm.s) === pOut);
      if (n) {
        foundCs = { p, n, outNet: pOut };
        break;
      }
    }
    if (!foundCs) break;

    const { p, n, outNet } = foundCs;
    usedMos.add(p.id);
    usedMos.add(n.id);
    summary.standaloneCount += 2;

    const oy = curY;
    const cx = BASE_X + 200;
    addMosComp(p, cx, oy + 100, false);
    addMosComp(n, cx, oy + 260, false);
    comps.push({ id: nextId('vdd'), kind: 'vdd', name: 'VDD', x: cx, y: oy + 40, rot90: 0, flipX: false });
    comps.push({ id: nextId('gnd'), kind: 'gnd', name: 'GND', x: cx, y: oy + 320, rot90: 0, flipX: false });
    addWire([{ x: cx, y: oy + 140 }, { x: cx, y: oy + 220 }]);
    attachNet(cx - 40, oy + 100, p.g, 'left', 40);
    attachNet(cx - 40, oy + 260, n.g, 'left', 40);
    attachNet(cx, oy + 180, outNet, 'right', 60);
    curY += 380;
  }

  // ==========================================================================
  // PASS 5: REMAINING STANDALONE MOSFETS & PASSIVES/SOURCES (ZERO OVERLAP!)
  // ==========================================================================
  const remPmos = mosfets.filter((m) => m.type === 'pmos' && !usedMos.has(m.id));
  const remNmos = mosfets.filter((m) => m.type === 'nmos' && !usedMos.has(m.id));
  const remTwo = twoTerms.filter((t) => !usedTwo.has(t.id));

  const placeMosRowGroup = (list: LogicalMos[]) => {
    if (list.length === 0) return;
    const cols = Math.min(6, Math.max(1, list.length));
    const maxNetW = Math.max(
      60,
      ...list.flatMap((m) => [m.g, m.d, m.s]).map(computeSchematicLabelWidth)
    );
    const pitchX = Math.max(300, Math.ceil((maxNetW + 220) / 20) * 20);
    const pitchY = 280;
    const startX = BASE_X + Math.max(140, Math.ceil((maxNetW + 80) / 20) * 20);
    const startY = curY + 100;

    list.forEach((m, i) => {
      usedMos.add(m.id);
      summary.standaloneCount++;
      const cx = startX + (i % cols) * pitchX;
      const cy = startY + Math.floor(i / cols) * pitchY;
      addMosComp(m, cx, cy, false);
      const { topNet, botNet } = orientMosForRail(m);
      attachNet(cx - 40, cy, m.g, 'left', 40);
      attachNet(cx, cy - 40, topNet, 'up', 40);
      attachNet(cx, cy + 40, botNet, 'down', 40);
    });

    const rows = Math.ceil(list.length / cols);
    curY = startY + rows * pitchY + 20;
  };

  placeMosRowGroup(remPmos);
  placeMosRowGroup(remNmos);

  if (remTwo.length > 0) {
    const cols = Math.min(6, Math.max(1, remTwo.length));
    const maxNetW = Math.max(
      60,
      ...remTwo.flatMap((t) => [t.a, t.b]).map(computeSchematicLabelWidth)
    );
    const pitchX = Math.max(260, Math.ceil((maxNetW + 140) / 20) * 20);
    const pitchY = 260;
    const startX = BASE_X + Math.max(140, Math.ceil((maxNetW / 2 + 80) / 20) * 20);
    const startY = curY + 100;
    remTwo.forEach((t, i) => {
      usedTwo.add(t.id);
      summary.standaloneCount++;
      const cx = startX + (i % cols) * pitchX;
      const cy = startY + Math.floor(i / cols) * pitchY;
      addTwoComp(t, cx, cy, 0);
      attachNet(cx, cy - 40, t.a, 'up', 40);
      attachNet(cx, cy + 40, t.b, 'down', 40);
    });
    const rows = Math.ceil(remTwo.length / cols);
    curY = startY + rows * pitchY + 20;
  }

  return {
    snapshot: { comps, wires },
    summary,
  };
}

export interface FoldedLayoutMosfet {
  id: string;
  type: 'pmos' | 'nmos';
  name: string;
  g: string;
  d: string;
  s: string;
  wLambda: number;
  lLambda: number;
  mult: number;
  bulkNet: string;
  isDummy: boolean;
}

export interface SchematicMultUpdate {
  compId: string;
  compName: string;
  type: 'pmos' | 'nmos';
  oldMult: number;
  newMult: number;
}

export interface SchematicPassiveUpdate {
  compId: string;
  compName: string;
  kind: 'res' | 'cap';
  oldValue: string;
  newValue: string;
  oldModel?: string;
  newModel?: string;
}

export interface LayoutToSchematicDiff {
  hasDeviceDiff: boolean;
  layoutFingerCount: number;
  layoutFoldedCount: number;
  ignoredDummyFingerCount: number;
  schematicFingerCount: number;
  schematicSymbolCount: number;
  layoutPassiveCount: number;
  schematicPassiveCount: number;
  addedDevices: FoldedLayoutMosfet[];
  addedPassives: ExtractedPassive[];
  /** In-place finger multiplier updates for existing schematic MOSFETs on the exact same nets */
  multUpdates: SchematicMultUpdate[];
  /** In-place value/model updates for existing schematic Resistors & Capacitors */
  passiveUpdates: SchematicPassiveUpdate[];
  /** Schematic component IDs (MOSFETs & R/C passives) that no longer exist on Layout */
  removedCompIds: string[];
  removedCompNames: string[];
  addedFingerCount: number;
  addedNmosCount: number;
  addedPmosCount: number;
  addedResCount: number;
  addedCapCount: number;
  totalAddedSymbolCount: number;
  removedFingerCount: number;
  removedPassiveCount: number;
  unmatchedSchematicCount: number;
}

/**
 * Deterministic, order-independent electrical signature of layout-extracted MOSFETs
 * (after filtering inert off-state litho dummies) AND physical R/C passives.
 * Changes whenever transistors or passives are added, removed, resized, or rewired on the canvas.
 */
export function computeLayoutMosfetSignature(
  extractedMosfets: ExtractedMosfet[],
  extractedPassives: ExtractedPassive[] = []
): string {
  const { active } = foldLayoutMosfetsWithDummies(extractedMosfets);
  if (active.length === 0 && extractedPassives.length === 0) return 'empty';
  const mosSig = active
    .map((m) => {
      const sd = [m.d, m.s].sort().join('/');
      return `M:${m.type}:${m.wLambda}x${m.lLambda}x${m.mult}:${m.g}:${sd}:${m.bulkNet}`;
    })
    .sort()
    .join('|');
  const pasSig = extractedPassives
    .map((p) => {
      const ab = [normNet(p.netA), normNet(p.netB)].sort().join('/');
      return `P:${p.kind}:${p.topology}:${p.valueText.toLowerCase()}:${ab}`;
    })
    .sort()
    .join('|');
  return `${mosSig}##${pasSig}`;
}

/**
 * Collapses parallel identical layout fingers (same type, gate, unordered {D,S}, W, L, bulk)
 * into clean multi-finger schematic MOSFETs with `mult = N` AND cleanly separates pure off-state
 * lithography dummy fingers (G=D=S, or odd-finger end dummies tied G=S in parallel with an active
 * same-W/L finger on the same {D,S}) while preserving genuine MOSCAPs (G != D=S)!
 */
export function foldLayoutMosfetsWithDummies(
  extractedMosfets: ExtractedMosfet[]
): { active: FoldedLayoutMosfet[]; ignoredDummyFingerCount: number } {
  const groups = new Map<string, FoldedLayoutMosfet>();
  let idx = 0;
  for (const m of extractedMosfets) {
    const g = normNet(m.gateNet);
    const d = normNet(m.drainNet);
    const s = normNet(m.sourceNet);
    const bulk = normNet(m.bulkNet || (m.type === 'pmos' ? 'VDD' : 'GND'));
    const sdSorted = [d, s].sort().join('::');
    const canFold = Boolean(g && d && s);
    const key = canFold
      ? `${m.type}|${g}|${sdSorted}|${m.wLambda}|${m.lLambda}|${bulk}`
      : `__unique_${idx}`;
    const existing = groups.get(key);
    if (existing) {
      existing.mult += 1;
    } else {
      let drainNet = d;
      let sourceNet = s;
      if (m.type === 'pmos' && isVdd(d) && !isVdd(s)) {
        drainNet = s;
        sourceNet = d;
      } else if (m.type === 'nmos' && isGnd(d) && !isGnd(s)) {
        drainNet = s;
        sourceNet = d;
      }
      groups.set(key, {
        id: `imp_${m.type === 'pmos' ? 'p' : 'n'}_${idx}`,
        type: m.type,
        name: m.id,
        g,
        d: drainNet,
        s: sourceNet,
        wLambda: m.wLambda,
        lLambda: m.lLambda,
        mult: 1,
        bulkNet: bulk,
        isDummy: Boolean(g && d && s && g === d && d === s),
      });
      idx += 1;
    }
  }

  const allFolded = Array.from(groups.values());
  // Detect odd-finger off-state end dummies: G tied to S (or D), D != S, sitting in parallel
  // with a genuine active finger of identical (type, W, L, {D,S}) driven by a different gate!
  const activeKeyToGates = new Map<string, Set<string>>();
  for (const f of allFolded) {
    if (f.isDummy || !f.g || !f.d || !f.s || f.d === f.s) continue;
    const sdSorted = [f.d, f.s].sort().join('::');
    const k = `${f.type}|${f.wLambda}|${f.lLambda}|${sdSorted}`;
    if (f.g !== f.d && f.g !== f.s) {
      let set = activeKeyToGates.get(k);
      if (!set) {
        set = new Set();
        activeKeyToGates.set(k, set);
      }
      set.add(f.g);
    }
  }

  const active: FoldedLayoutMosfet[] = [];
  let ignoredDummyFingerCount = 0;
  for (const f of allFolded) {
    if (f.isDummy) {
      ignoredDummyFingerCount += f.mult;
      continue;
    }
    if (f.g && f.d && f.s && f.d !== f.s && (f.g === f.s || f.g === f.d)) {
      const isOffRailGate =
        (f.type === 'pmos' && isVdd(f.g)) ||
        (f.type === 'nmos' && isGnd(f.g)) ||
        f.g === 'S' ||
        /:S$/i.test(f.g);
      const sdSorted = [f.d, f.s].sort().join('::');
      const k = `${f.type}|${f.wLambda}|${f.lLambda}|${sdSorted}`;
      const parallelActiveGates = activeKeyToGates.get(k);
      if (isOffRailGate && parallelActiveGates && parallelActiveGates.size > 0) {
        ignoredDummyFingerCount += f.mult;
        continue;
      }
    }
    active.push(f);
  }

  return { active, ignoredDummyFingerCount };
}

export function foldLayoutMosfets(
  extractedMosfets: ExtractedMosfet[]
): FoldedLayoutMosfet[] {
  return foldLayoutMosfetsWithDummies(extractedMosfets).active;
}

function inferPortsFromMosfets(mosfets: LogicalMos[]): {
  inputPorts: Set<string>;
  outputPorts: Set<string>;
} {
  const gateNets = new Set<string>();
  const channelNets = new Set<string>();
  for (const m of mosfets) {
    if (!isRail(m.g)) gateNets.add(m.g);
    if (!isRail(m.d)) channelNets.add(m.d);
    if (!isRail(m.s)) channelNets.add(m.s);
  }
  const inputPorts = new Set<string>();
  const outputPorts = new Set<string>();
  for (const g of gateNets) {
    if (!channelNets.has(g) && !/^N\d+$/.test(g)) inputPorts.add(g);
  }
  for (const ch of channelNets) {
    if (/^(OUT|VOUT|IOUT|Y\d*|Q|QB|COUT|ZERO|CLK_OUT)([#_]\d+)?$/.test(ch)) {
      outputPorts.add(ch);
    }
  }
  return { inputPorts, outputPorts };
}

function passiveValuesApproxMatch(
  kind: 'res' | 'cap',
  layoutSi: number,
  schValueStr: string | undefined,
  maxRatio = 1.25
): boolean {
  const fallback = kind === 'res' ? 1000 : 50e-15;
  const raw = parseSpiceEngValue(schValueStr || '', fallback);
  const schSi = kind === 'cap' && raw > 1e-6 ? raw * 1e-15 : raw;
  if (!(layoutSi > 0) || !(schSi > 0)) return false;
  const ratio = Math.max(layoutSi, schSi) / Math.min(layoutSi, schSi);
  return ratio <= maxRatio;
}

/**
 * Compares layout-extracted MOSFETs (folded into parallel fingers, litho dummies filtered)
 * AND physical R/C passives against the current Schematic Composer components so we can offer
 * non-destructive ECO append (add only newly placed layout devices while preserving existing routing!).
 */
export function diffLayoutAgainstSchematic(
  extractedMosfets: ExtractedMosfet[],
  schComps: SchematicComp[],
  extractedPassives: ExtractedPassive[] = [],
  schMosPinNets?: Map<string, { g: string; d: string; s: string }>,
  subcells?: SchematicSubcellLibrary
): LayoutToSchematicDiff {
  const { active: foldedLayout, ignoredDummyFingerCount } =
    foldLayoutMosfetsWithDummies(extractedMosfets);

  interface DiffSchMos {
    id: string;
    name: string;
    type: 'pmos' | 'nmos';
    wLambda: number;
    lLambda: number;
    origMult: number;
    remainingMult: number;
    g: string;
    sdKey: string;
    fromSubcell: boolean;
  }
  interface DiffSchPassive {
    id: string;
    name: string;
    kind: 'res' | 'cap';
    nameUpper: string;
    value?: string;
    pdkModel?: string;
    matched: boolean;
    fromSubcell: boolean;
  }

  const schMos: DiffSchMos[] = schComps
    .filter((c) => c.kind === 'pmos' || c.kind === 'nmos')
    .map((c) => {
      const pn = schMosPinNets?.get(c.id);
      const origMult = Math.max(1, Math.round(c.mult ?? 1));
      return {
        id: c.id,
        name: c.name,
        type: c.kind as 'pmos' | 'nmos',
        wLambda: c.wLambda ?? (c.kind === 'pmos' ? 8 : 6),
        lLambda: c.lLambda ?? 2,
        origMult,
        remainingMult: origMult,
        g: pn ? normNet(pn.g) : '',
        sdKey: pn ? [normNet(pn.d), normNet(pn.s)].sort().join('::') : '',
        fromSubcell: false,
      };
    });

  const schPassives: DiffSchPassive[] = schComps
    .filter((c) => c.kind === 'res' || c.kind === 'cap')
    .map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind as 'res' | 'cap',
      nameUpper: c.name.trim().toUpperCase(),
      value: c.value,
      pdkModel: c.pdkModel,
      matched: false,
      fromSubcell: false,
    }));

  // Also account for ALL MOSFETs & R/C Passives instantiated inside hierarchical `subcell` blocks
  // so Layout -> Schematic diff NEVER sees subcell devices as "new/missing" and never duplicates them!
  if (subcells) {
    let vIdx = 0;
    const collectSubcellDevices = (list: SchematicComp[], path: string, stack: Set<string>) => {
      for (const c of list) {
        if (c.kind !== 'subcell' || !c.subcellId) continue;
        if (stack.has(c.subcellId)) continue;
        const master = subcells[c.subcellId];
        if (!master) continue;
        const nextStack = new Set(stack);
        nextStack.add(c.subcellId);
        const instPath = path ? `${path}:${c.name}` : c.name;
        for (const mc of master.comps) {
          if (mc.kind === 'pmos' || mc.kind === 'nmos') {
            const origMult = Math.max(1, Math.round(mc.mult ?? 1));
            schMos.push({
              id: `submos_${vIdx++}`,
              name: `${instPath}:${mc.name}`,
              type: mc.kind,
              wLambda: mc.wLambda ?? (mc.kind === 'pmos' ? 8 : 6),
              lLambda: mc.lLambda ?? 2,
              origMult,
              remainingMult: origMult,
              g: '',
              sdKey: '',
              fromSubcell: true,
            });
          } else if (mc.kind === 'res' || mc.kind === 'cap') {
            schPassives.push({
              id: `subpas_${vIdx++}`,
              name: `${instPath}:${mc.name}`,
              kind: mc.kind,
              nameUpper: mc.name.trim().toUpperCase(),
              value: mc.value,
              pdkModel: mc.pdkModel,
              matched: false,
              fromSubcell: true,
            });
          } else if (mc.kind === 'subcell' && mc.subcellId) {
            collectSubcellDevices([mc], instPath, nextStack);
          }
        }
      }
    };
    collectSubcellDevices(schComps, '', new Set<string>());
  }

  const layoutFingerCount = foldedLayout.reduce((acc, f) => acc + f.mult, 0);
  const schematicSymbolCount = schMos.length;
  const schematicFingerCount = schMos.reduce((acc, s) => acc + s.remainingMult, 0);

  // Track remaining unmatched fingers per folded layout MOSFET
  const remLayout = foldedLayout.map((fl) => ({
    dev: fl,
    sdKey: [normNet(fl.d), normNet(fl.s)].sort().join('::'),
    remainingMult: fl.mult,
  }));

  const multUpdates: SchematicMultUpdate[] = [];

  // Pass 0: Topology-Exact Match (same type, W, L, gate net & unordered {D,S} nets)!
  // If a schematic MOSFET sits on the EXACT same nets as a folded layout MOSFET whose finger count changed
  // (e.g. MP1 m=1 -> m=6 when adding parallel fingers), update `mult` in-place instead of appending a twin symbol!
  if (schMosPinNets && schMosPinNets.size > 0) {
    for (const rl of remLayout) {
      if (rl.remainingMult <= 0) continue;
      const gNorm = normNet(rl.dev.g);
      const match = schMos.find(
        (s) =>
          !s.fromSubcell &&
          s.remainingMult > 0 &&
          s.type === rl.dev.type &&
          s.wLambda === rl.dev.wLambda &&
          s.lLambda === rl.dev.lLambda &&
          s.g === gNorm &&
          s.sdKey === rl.sdKey
      );
      if (match) {
        if (match.origMult !== rl.dev.mult) {
          multUpdates.push({
            compId: match.id,
            compName: match.name,
            type: match.type,
            oldMult: match.origMult,
            newMult: rl.dev.mult,
          });
        }
        match.remainingMult = 0;
        rl.remainingMult = 0;
      }
    }
  }

  // Pass 1: exact (type, W, L, mult) match for remaining devices (e.g. renamed internal nets)
  for (const rl of remLayout) {
    if (rl.remainingMult <= 0) continue;
    const match = schMos.find(
      (s) =>
        s.remainingMult === rl.remainingMult &&
        s.type === rl.dev.type &&
        s.wLambda === rl.dev.wLambda &&
        s.lLambda === rl.dev.lLambda
    );
    if (match) {
      match.remainingMult = 0;
      rl.remainingMult = 0;
    }
  }

  // Pass 2: finger-level multiset fallback when topology pin map wasn't supplied OR for subcell-owned MOSFETs
  const hasSubcellMos = schMos.some((s) => s.fromSubcell);
  if (!schMosPinNets || schMosPinNets.size === 0 || hasSubcellMos) {
    for (const rl of remLayout) {
      if (rl.remainingMult <= 0) continue;
      for (const s of schMos) {
        if (s.remainingMult <= 0) continue;
        if (schMosPinNets && schMosPinNets.size > 0 && !s.fromSubcell) continue;
        if (
          s.type === rl.dev.type &&
          s.wLambda === rl.dev.wLambda &&
          s.lLambda === rl.dev.lLambda
        ) {
          const take = Math.min(rl.remainingMult, s.remainingMult);
          rl.remainingMult -= take;
          s.remainingMult -= take;
          if (rl.remainingMult <= 0) break;
        }
      }
    }
  }

  const addedDevices: FoldedLayoutMosfet[] = [];
  for (const rl of remLayout) {
    if (rl.remainingMult > 0) {
      addedDevices.push({
        ...rl.dev,
        mult: rl.remainingMult,
      });
    }
  }

  // Diff physical R/C passives: Pass 1 by (kind + exact name), Pass 2 by (kind + value within 25%)
  const layoutPassiveMatched = new Uint8Array(extractedPassives.length);
  const passiveUpdates: SchematicPassiveUpdate[] = [];

  // Pass 1: exact (kind, designator name) — matches RZ<->RZ, CC<->CC, R1<->R1 cleanly,
  // and detects in-place value (>5%) or PDK model changes made on Layout!
  extractedPassives.forEach((lp, li) => {
    const lpName = lp.id.trim().toUpperCase();
    const hit = schPassives.find(
      (sp) => !sp.matched && sp.kind === lp.kind && sp.nameUpper === lpName
    );
    if (hit) {
      hit.matched = true;
      layoutPassiveMatched[li] = 1;
      if (!hit.fromSubcell) {
        const valChanged = !passiveValuesApproxMatch(lp.kind, lp.valueSi, hit.value, 1.05);
        const modelChanged =
          Boolean(lp.pdkModel) &&
          Boolean(hit.pdkModel) &&
          lp.pdkModel!.toLowerCase() !== hit.pdkModel!.toLowerCase();
        if (valChanged || modelChanged) {
          passiveUpdates.push({
            compId: hit.id,
            compName: hit.name,
            kind: hit.kind,
            oldValue: hit.value || '',
            newValue: lp.valueText,
            oldModel: hit.pdkModel,
            newModel: lp.pdkModel,
          });
        }
      }
    }
  });

  // Pass 2: same kind + value within 25% tolerance
  extractedPassives.forEach((lp, li) => {
    if (layoutPassiveMatched[li]) return;
    const hit = schPassives.find(
      (sp) =>
        !sp.matched &&
        sp.kind === lp.kind &&
        passiveValuesApproxMatch(lp.kind, lp.valueSi, sp.value, 1.25)
    );
    if (hit) {
      hit.matched = true;
      layoutPassiveMatched[li] = 1;
    }
  });

  const addedPassives: ExtractedPassive[] = extractedPassives.filter(
    (_, li) => !layoutPassiveMatched[li]
  );
  const removedSchPassives = schPassives.filter((sp) => !sp.matched && !sp.fromSubcell);
  const removedPassiveCount = removedSchPassives.length;

  const removedSchMos = schMos.filter((s) => s.remainingMult > 0 && !s.fromSubcell);
  const removedCompIds = [
    ...removedSchMos.map((s) => s.id),
    ...removedSchPassives.map((sp) => sp.id),
  ];
  const removedCompNames = [
    ...removedSchMos.map((s) => s.name),
    ...removedSchPassives.map((sp) => sp.name),
  ];

  const addedFingerCount = addedDevices.reduce((acc, d) => acc + d.mult, 0);
  const addedNmosCount = addedDevices.filter((d) => d.type === 'nmos').length;
  const addedPmosCount = addedDevices.filter((d) => d.type === 'pmos').length;
  const addedResCount = addedPassives.filter((p) => p.kind === 'res').length;
  const addedCapCount = addedPassives.filter((p) => p.kind === 'cap').length;
  const totalAddedSymbolCount = addedDevices.length + addedPassives.length;
  const removedFingerCount = schMos
    .filter((s) => !s.fromSubcell)
    .reduce((acc, s) => acc + s.remainingMult, 0);
  const unmatchedSchematicCount = removedCompIds.length;

  return {
    hasDeviceDiff:
      addedFingerCount > 0 ||
      removedFingerCount > 0 ||
      multUpdates.length > 0 ||
      passiveUpdates.length > 0 ||
      addedPassives.length > 0 ||
      removedPassiveCount > 0,
    layoutFingerCount,
    layoutFoldedCount: foldedLayout.length,
    ignoredDummyFingerCount,
    schematicFingerCount,
    schematicSymbolCount,
    layoutPassiveCount: extractedPassives.length,
    schematicPassiveCount: schPassives.length,
    addedDevices,
    addedPassives,
    multUpdates,
    passiveUpdates,
    removedCompIds,
    removedCompNames,
    addedFingerCount,
    addedNmosCount,
    addedPmosCount,
    addedResCount,
    addedCapCount,
    totalAddedSymbolCount,
    removedFingerCount,
    removedPassiveCount,
    unmatchedSchematicCount,
  };
}

/**
 * Non-Destructive Removal of Deleted Layout Devices from Schematic:
 * Removes only the specified device symbols and any orphaned standalone net_label / stub wire
 * that was exclusively attached to those removed pins, preserving 100% of remaining circuit wiring!
 */
export function removeDeletedDevicesFromSchematic(
  comps: SchematicComp[],
  wires: SchematicWire[],
  removedCompIds: string[]
): SchematicSnapshot {
  if (removedCompIds.length === 0) return { comps, wires };
  const remSet = new Set(removedCompIds);
  const removedPinKeys = new Set<string>();
  for (const c of comps) {
    if (!remSet.has(c.id)) continue;
    for (const wp of getWorldPins(c)) {
      removedPinKeys.add(ptKey(wp.x, wp.y));
    }
  }

  const keptComps = comps.filter((c) => !remSet.has(c.id));
  const keptPinKeys = new Set<string>();
  for (const c of keptComps) {
    for (const wp of getWorldPins(c)) {
      keptPinKeys.add(ptKey(wp.x, wp.y));
    }
  }

  // Remove wires whose BOTH endpoints either belonged to a removed pin or touch no remaining component/wire
  const keptWires = wires.filter((w) => {
    if (w.points.length < 2) return false;
    const sKey = ptKey(w.points[0].x, w.points[0].y);
    const eKey = ptKey(w.points[w.points.length - 1].x, w.points[w.points.length - 1].y);
    const startRemovedOnly = removedPinKeys.has(sKey) && !keptPinKeys.has(sKey);
    const endRemovedOnly = removedPinKeys.has(eKey) && !keptPinKeys.has(eKey);
    if (startRemovedOnly && endRemovedOnly) return false;
    // Also remove pure 2-point stub wire connecting a removed pin to an unshared label
    if (startRemovedOnly || endRemovedOnly) {
      const otherKey = startRemovedOnly ? eKey : sKey;
      const touchesOtherWire = wires.some(
        (ow) =>
          ow.id !== w.id &&
          ow.points.some((p) => ptKey(p.x, p.y) === otherKey)
      );
      if (!touchesOtherWire && !keptPinKeys.has(otherKey)) return false;
    }
    return true;
  });

  // Remove orphaned net_labels sitting directly on a removed pin with no remaining wire or component pin
  const wireVertexKeys = new Set<string>();
  for (const w of keptWires) {
    for (const p of w.points) wireVertexKeys.add(ptKey(p.x, p.y));
  }
  const finalComps = keptComps.filter((c) => {
    if (c.kind !== 'net_label') return true;
    const pk = ptKey(c.x, c.y);
    if (removedPinKeys.has(pk) && !wireVertexKeys.has(pk)) return false;
    return true;
  });

  return { comps: finalComps, wires: keptWires };
}

/**
 * Builds a clean, topology-aware, zero-overlap schematic sheet directly from
 * layout-extracted physical silicon MOSFETs (collapsing parallel multi-finger PCells into m=N
 * and filtering inert off-state litho dummies) PLUS extracted Poly Resistors & MIM/MOM Capacitors!
 */
export function buildCleanSchematicFromMosfets(
  extractedMosfets: ExtractedMosfet[],
  extractedPassives: ExtractedPassive[] = []
): SchematicSnapshot {
  const folded = foldLayoutMosfets(extractedMosfets);
  const mosfets: LogicalMos[] = folded.map((m, idx) => ({
    id: `imp_${m.type === 'pmos' ? 'p' : 'n'}_${idx}`,
    type: m.type,
    name: m.name,
    g: m.g,
    d: m.d,
    s: m.s,
    wLambda: m.wLambda,
    lLambda: m.lLambda,
    mult: m.mult,
    bulkNet: m.bulkNet,
  }));

  // Count exact physical pin degree across ALL folded MOSFETs AND ALL Passives BEFORE resolving
  // passive nets — NEVER strip a hierarchical SREF/PCell net (e.g. `I_DIFF_ABBA_NMOS_0:TAIL`)
  // that actually connects 2+ device pins! Only leave truly isolated degree-1 PCell passive stubs floating.
  const rawNetDegree = new Map<string, number>();
  const bumpRaw = (raw: string) => {
    const n = normNet(raw);
    if (!n) return;
    rawNetDegree.set(n, (rawNetDegree.get(n) ?? 0) + 1);
  };
  for (const m of mosfets) {
    bumpRaw(m.g);
    bumpRaw(m.d);
    bumpRaw(m.s);
  }
  for (const p of extractedPassives) {
    bumpRaw(p.netA);
    bumpRaw(p.netB);
  }

  const resolvePassivePinNet = (raw: string): string => {
    const n = normNet(raw);
    if (!n) return '';
    if (!n.includes(':')) return n;
    return (rawNetDegree.get(n) ?? 0) >= 2 ? n : '';
  };

  const twoTerms: LogicalTwoTerm[] = extractedPassives.map((p, idx) => ({
    id: `imp_${p.kind}_${idx}`,
    kind: p.kind,
    name: p.id,
    a: resolvePassivePinNet(p.netA),
    b: resolvePassivePinNet(p.netB),
    value: p.valueText,
    pdkModel: p.pdkModel,
  }));

  const { inputPorts, outputPorts } = inferPortsFromMosfets(mosfets);
  return synthesizeCleanSchematic(mosfets, twoTerms, inputPorts, outputPorts).snapshot;
}

/**
 * Non-Destructive Layout -> Schematic ECO Append:
 * Keeps 100% of existing schematic symbols, wires, passives, and voltage sources untouched,
 * synthesizes ONLY the newly added layout MOSFETs & R/C Passives (recognizing sub-gates/mirrors/m=N),
 * and places them cleanly to the right of the existing sheet with zero overlap and unique names!
 */
export function appendLayoutMosfetsToSchematic(
  existingComps: SchematicComp[],
  existingWires: SchematicWire[],
  addedDevices: FoldedLayoutMosfet[],
  addedPassives: ExtractedPassive[] = [],
  existingAllNets?: Iterable<string>
): {
  snapshot: SchematicSnapshot;
  addedSymbolCount: number;
  addedMosIds: string[];
} {
  if (addedDevices.length === 0 && addedPassives.length === 0) {
    return {
      snapshot: { comps: existingComps, wires: existingWires },
      addedSymbolCount: 0,
      addedMosIds: [],
    };
  }

  // Reserve existing device names so newly appended MOSFETs & Passives never collide on SPICE names
  const usedNames = new Set(
    existingComps
      .filter((c) => c.kind === 'pmos' || c.kind === 'nmos' || c.kind === 'res' || c.kind === 'cap')
      .map((c) => c.name.trim().toUpperCase())
  );
  let nextMosIdx = 1;
  let nextResIdx = 1;
  let nextCapIdx = 1;
  const allocateUniqueName = (
    preferred: string,
    kind: 'pmos' | 'nmos' | 'res' | 'cap'
  ): string => {
    const cleanPref = preferred.trim().toUpperCase();
    if (cleanPref && !usedNames.has(cleanPref)) {
      usedNames.add(cleanPref);
      return preferred;
    }
    if (kind === 'res') {
      while (usedNames.has(`R${nextResIdx}`)) nextResIdx += 1;
      const assigned = `R${nextResIdx++}`;
      usedNames.add(assigned);
      return assigned;
    }
    if (kind === 'cap') {
      while (usedNames.has(`C${nextCapIdx}`)) nextCapIdx += 1;
      const assigned = `C${nextCapIdx++}`;
      usedNames.add(assigned);
      return assigned;
    }
    const prefix = kind === 'pmos' ? 'MP' : 'MN';
    while (usedNames.has(`${prefix}${nextMosIdx}`) || usedNames.has(`M${nextMosIdx}`)) {
      nextMosIdx += 1;
    }
    const assigned = `${prefix}${nextMosIdx++}`;
    usedNames.add(assigned);
    return assigned;
  };

  // Track ALL nets already present on the existing schematic + pin degrees across newly added devices
  const existingNetNames = new Set(
    existingComps
      .filter((c) => c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'net_label')
      .map((c) => normNet(c.name))
  );
  if (existingAllNets) {
    for (const en of existingAllNets) {
      const n = normNet(en);
      if (n) existingNetNames.add(n);
    }
  }

  const addedNetDegree = new Map<string, number>();
  const bumpAdded = (raw: string) => {
    const n = normNet(raw);
    if (!n) return;
    addedNetDegree.set(n, (addedNetDegree.get(n) ?? 0) + 1);
  };
  for (const m of addedDevices) {
    bumpAdded(m.g);
    bumpAdded(m.d);
    bumpAdded(m.s);
  }
  for (const p of addedPassives) {
    bumpAdded(p.netA);
    bumpAdded(p.netB);
  }

  const uidPrefix = `eco_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  const resolveEcoMosNet = (raw: string): string => normNet(raw);
  const resolveEcoPassiveNet = (raw: string): string => {
    const n = normNet(raw);
    if (!n) return '';
    if (!n.includes(':')) return n;
    return (addedNetDegree.get(n) ?? 0) >= 2 || existingNetNames.has(n) ? n : '';
  };

  const logicalNew: LogicalMos[] = addedDevices.map((m, idx) => ({
    id: `${uidPrefix}_${m.type}_${idx}`,
    type: m.type,
    name: allocateUniqueName(m.name, m.type),
    g: resolveEcoMosNet(m.g),
    d: resolveEcoMosNet(m.d),
    s: resolveEcoMosNet(m.s),
    wLambda: m.wLambda,
    lLambda: m.lLambda,
    mult: m.mult,
    bulkNet: m.bulkNet,
  }));

  const logicalNewPassives: LogicalTwoTerm[] = addedPassives.map((p, idx) => ({
    id: `${uidPrefix}_${p.kind}_${idx}`,
    kind: p.kind,
    name: allocateUniqueName(p.id, p.kind),
    a: resolveEcoPassiveNet(p.netA),
    b: resolveEcoPassiveNet(p.netB),
    value: p.valueText,
    pdkModel: p.pdkModel,
  }));

  // Avoid adding duplicate port_in/port_out symbols for nets that already exist on the sheet
  const { inputPorts, outputPorts } = inferPortsFromMosfets(logicalNew);
  for (const existingNet of existingNetNames) {
    inputPorts.delete(existingNet);
    outputPorts.delete(existingNet);
  }

  const sub = synthesizeCleanSchematic(
    logicalNew,
    logicalNewPassives,
    inputPorts,
    outputPorts,
    existingNetNames
  ).snapshot;

  // Compute grid-aligned offset cleanly to the right of existing sheet (zero overlap!)
  const snap20 = (v: number) => Math.round(v / 20) * 20;
  let shiftX = 0;
  let shiftY = 0;
  if (existingComps.length > 0 && sub.comps.length > 0) {
    let existMaxX = -Infinity;
    let existMinY = Infinity;
    for (const c of existingComps) {
      const halfLbl =
        c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out'
          ? Math.max(60, computeSchematicLabelWidth(c.name) / 2 + 24)
          : 80;
      existMaxX = Math.max(existMaxX, c.x + halfLbl);
      existMinY = Math.min(existMinY, c.y - 40);
    }
    for (const w of existingWires) {
      for (const p of w.points) {
        existMaxX = Math.max(existMaxX, p.x);
        existMinY = Math.min(existMinY, p.y);
      }
    }
    let subMinX = Infinity;
    let subMinY = Infinity;
    for (const c of sub.comps) {
      const halfLbl =
        c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out'
          ? Math.max(60, computeSchematicLabelWidth(c.name) / 2 + 24)
          : 80;
      subMinX = Math.min(subMinX, c.x - halfLbl);
      subMinY = Math.min(subMinY, c.y - 40);
    }
    for (const w of sub.wires) {
      for (const p of w.points) {
        subMinX = Math.min(subMinX, p.x);
        subMinY = Math.min(subMinY, p.y);
      }
    }
    if (Number.isFinite(existMaxX) && Number.isFinite(subMinX)) {
      shiftX = snap20(existMaxX + 160 - subMinX);
      shiftY = snap20(existMinY - subMinY);
    }
  }

  const existingCompIds = new Set(existingComps.map((c) => c.id));
  const existingWireIds = new Set(existingWires.map((w) => w.id));
  const shiftedComps: SchematicComp[] = sub.comps.map((c, i) => ({
    ...c,
    id: existingCompIds.has(c.id) ? `${uidPrefix}_c_${i}` : c.id,
    x: c.x + shiftX,
    y: c.y + shiftY,
  }));
  const shiftedWires: SchematicWire[] = sub.wires.map((w, i) => ({
    id: existingWireIds.has(w.id) ? `${uidPrefix}_w_${i}` : `${uidPrefix}_${w.id}_${i}`,
    points: w.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY })),
  }));

  const addedMosIds = shiftedComps
    .filter((c) => c.kind === 'pmos' || c.kind === 'nmos' || c.kind === 'res' || c.kind === 'cap')
    .map((c) => c.id);

  return {
    snapshot: {
      comps: [...existingComps, ...shiftedComps],
      wires: [...existingWires, ...shiftedWires],
    },
    addedSymbolCount: addedMosIds.length,
    addedMosIds,
  };
}

/**
 * Topology-Aware "Auto-Tidy / Clean Schematic" for any user-drawn or scrambled schematic!
 * Extracts exact device connectivity from the live `nodeNetMap`, recognizes analog
 * facing pairs (Current Mirrors, Differential Pairs, 5T OTAs, 2-Stage Miller Op-Amps),
 * cross-coupled SRAM cells, and CMOS logic gates, then rebuilds a crisp zero-overlap
 * schematic preserving 100% of device names, sizing, values, and electrical connectivity!
 */
export function autoTidySchematic(
  comps: SchematicComp[],
  wires: SchematicWire[],
  nodeNetMap: Map<string, string>,
  subcells?: SchematicSubcellLibrary
): { snapshot: SchematicSnapshot; summary: AutoLayoutSummary } {
  const mosfets: LogicalMos[] = [];
  const twoTerms: LogicalTwoTerm[] = [];
  const subcellBlocks: LogicalSubcell[] = [];
  const inputPorts = new Set<string>();
  const outputPorts = new Set<string>();

  for (const c of comps) {
    if (c.kind === 'port_in') {
      const n = normNet(c.name);
      if (n && !isRail(n)) inputPorts.add(n);
      continue;
    }
    if (c.kind === 'port_out') {
      const n = normNet(c.name);
      if (n && !isRail(n)) outputPorts.add(n);
      continue;
    }

    const pins = getWorldPins(c, subcells);
    const pinNet = (pinId: string) => {
      const wp = pins.find((p) => p.id === pinId);
      if (!wp) return '';
      return normNet(nodeNetMap.get(ptKey(wp.x, wp.y)) || '');
    };

    if (c.kind === 'subcell') {
      const def = c.subcellId ? subcells?.[c.subcellId] : undefined;
      const symPins = def?.pins ?? c.symbolPins ?? [];
      const pinNets: Record<string, string> = {};
      for (const sp of symPins) {
        pinNets[sp.name] = pinNet(sp.name);
      }
      subcellBlocks.push({
        id: c.id,
        name: c.name,
        subcellId: c.subcellId || '',
        subcellName: def?.name ?? c.subcellName ?? c.name,
        symbolStyle: def?.symbolStyle ?? c.symbolStyle ?? 'ic_block',
        accentColor: def?.accentColor ?? c.accentColor,
        pins: symPins,
        pinNets,
      });
    } else if (c.kind === 'pmos' || c.kind === 'nmos') {
      mosfets.push({
        id: c.id,
        type: c.kind,
        name: c.name,
        g: pinNet('G'),
        d: pinNet('D'),
        s: pinNet('S'),
        wLambda: c.wLambda ?? (c.kind === 'pmos' ? 8 : 6),
        lLambda: c.lLambda ?? 2,
        mult: c.mult ?? 1,
        bulkNet: normNet(c.bulkNet || (c.kind === 'pmos' ? 'VDD' : 'GND')),
      });
    } else if (c.kind === 'res' || c.kind === 'cap') {
      twoTerms.push({
        id: c.id,
        kind: c.kind,
        name: c.name,
        a: pinNet('A'),
        b: pinNet('B'),
        value: c.value,
        pdkModel: c.pdkModel,
      });
    } else if (c.kind === 'vdc' || c.kind === 'vpulse') {
      twoTerms.push({
        id: c.id,
        kind: c.kind,
        name: c.name,
        a: pinNet('POS'),
        b: pinNet('NEG'),
        value: c.value,
      });
    }
  }

  // Do not wipe a blank / label-only sheet
  if (mosfets.length === 0 && twoTerms.length === 0 && subcellBlocks.length === 0) {
    return {
      snapshot: { comps, wires },
      summary: {
        otaCount: 0,
        millerCount: 0,
        mirrorCount: 0,
        diffPairCount: 0,
        sramCount: 0,
        gateCount: 0,
        standaloneCount: 0,
        subcellCount: 0,
      },
    };
  }

  return synthesizeCleanSchematic(
    mosfets,
    twoTerms,
    inputPorts,
    outputPorts,
    undefined,
    subcellBlocks
  );
}

/**
 * Directly builds a clean hierarchical block-diagram schematic from logical blocks + loose devices!
 */
export function buildHierarchicalBlockSchematic(
  subcellBlocks: LogicalSubcell[],
  looseMosfets: ExtractedMosfet[] = [],
  loosePassives: ExtractedPassive[] = [],
  explicitInputs: Iterable<string> = [],
  explicitOutputs: Iterable<string> = []
): SchematicSnapshot {
  const folded = foldLayoutMosfets(looseMosfets);
  const mosfets: LogicalMos[] = folded.map((m, idx) => ({
    id: `himp_${m.type === 'pmos' ? 'p' : 'n'}_${idx}`,
    type: m.type,
    name: m.name,
    g: m.g,
    d: m.d,
    s: m.s,
    wLambda: m.wLambda,
    lLambda: m.lLambda,
    mult: m.mult,
    bulkNet: m.bulkNet,
  }));

  const rawDeg = new Map<string, number>();
  const bump = (raw: string) => {
    const n = normNet(raw);
    if (!n) return;
    rawDeg.set(n, (rawDeg.get(n) ?? 0) + 1);
  };
  for (const sb of subcellBlocks) {
    for (const p of sb.pins) bump(sb.pinNets[p.name] || '');
  }
  for (const m of mosfets) {
    bump(m.g);
    bump(m.d);
    bump(m.s);
  }
  for (const p of loosePassives) {
    bump(p.netA);
    bump(p.netB);
  }

  const twoTerms: LogicalTwoTerm[] = loosePassives.map((p, idx) => {
    const resolveP = (raw: string) => {
      const n = normNet(raw);
      if (!n) return '';
      if (!n.includes(':')) return n;
      return (rawDeg.get(n) ?? 0) >= 2 ? n : '';
    };
    return {
      id: `himp_${p.kind}_${idx}`,
      kind: p.kind,
      name: p.id,
      a: resolveP(p.netA),
      b: resolveP(p.netB),
      value: p.valueText,
      pdkModel: p.pdkModel,
    };
  });

  const inferred = inferPortsFromMosfets(mosfets);
  for (const inp of explicitInputs) {
    const n = normNet(inp);
    if (n && !isRail(n)) inferred.inputPorts.add(n);
  }
  for (const out of explicitOutputs) {
    const n = normNet(out);
    if (n && !isRail(n)) inferred.outputPorts.add(n);
  }

  return synthesizeCleanSchematic(
    mosfets,
    twoTerms,
    inferred.inputPorts,
    inferred.outputPorts,
    undefined,
    subcellBlocks
  ).snapshot;
}
