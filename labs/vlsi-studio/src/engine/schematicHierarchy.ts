/**
 * ============================================================================
 * VLSI Studio — Hierarchical Schematic Capture, Symbol & Subcircuit Engine
 * ============================================================================
 *
 * Full-featured EDA hierarchy engine supporting:
 *   1. Unlimited nesting depth (Top -> Subcell A -> Subcell B -> ... -> Leaf)
 *   2. Automatic 20px-grid-aligned symbol pin inference & generation
 *   3. Cycle detection (prevents A -> A or A -> B -> A infinite recursion)
 *   4. Single-source-of-truth master editing (updating a subcell updates all instances)
 *   5. Dual SPICE emission:
 *        - Standard hierarchical `.subckt ... .ends` + `XU...` calls (post-order topological)
 *        - Exact flattened SPICE (`flatSpiceText`) with instance-scoped internal nets (`U1:N1`)
 *          for LVS, Ratsnest, SDL Auto-Route, ECO Sync, and ngspice-46 BSIM4 verification!
 *   6. Selection -> Subcell extraction, In-Place Instance Flattening, and Make-Unique Forking
 *   7. Layout SREF -> Hierarchical Schematic Block conversion!
 */

import {
  CellDefinition,
  CellInstance,
  ExtractedMosfet,
  ExtractedPassive,
  ExtractionResult,
  LayerId,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import {
  parseSpiceEngValue,
  pickDefaultCapacitorModel,
  pickDefaultResistorModel,
} from '../data/pdkDeviceCatalog';
import { APP_VERSION } from '../data/releaseNotes';
import { extractLayout } from './extractor';
import { buildInstanceTransform, flattenHierarchy, transformPoint } from './hierarchyEngine';
import {
  buildCleanSchematicFromMosfets,
  buildHierarchicalBlockSchematic,
  computeSubcellSymbolGeometry,
  getWorldPins,
  LogicalSubcell,
  ptKey,
  SchematicComp,
  SchematicSubcellDef,
  SchematicSubcellLibrary,
  SchematicWire,
  SubcellPinDef,
  SymbolStyle,
} from './schematicAutoLayout';

export interface HierarchicalErcWarning {
  severity: 'error' | 'warn';
  message: string;
}

export interface SheetConnectivityResult {
  nodeNetMap: Map<string, string>;
  wireNetMap: Map<string, string>;
  junctionDots: Array<{ x: number; y: number; net: string }>;
  distinctNets: string[];
  netPinCount: Map<string, number>;
  vddGndShort: boolean;
  conflictingLabelGroups: string[][];
}

export interface HierarchicalAnalysisResult {
  /** Local sheet connectivity & junction dots */
  nodeNetMap: Map<string, string>;
  wireNetMap: Map<string, string>;
  junctionDots: Array<{ x: number; y: number; net: string }>;
  distinctNets: string[];
  /** Standard hierarchical SPICE netlist (`.subckt ... .ends` + `XU...`) when subcells are used, else flat */
  spiceText: string;
  /** Always-flattened SPICE netlist (all `XU...` recursively expanded) for LVS, SDL, ECO & BSIM4 */
  flatSpiceText: string;
  /** True when the sheet instantiates at least one subcell block */
  hasHierarchy: boolean;
  ercWarnings: HierarchicalErcWarning[];
  /** Local primitive counts on the active sheet */
  localMosCount: number;
  localPassiveCount: number;
  /** Total flattened device counts across the entire hierarchy */
  mosCount: number;
  passiveCount: number;
  subcellCount: number;
  deviceCount: number;
  mosPinNets: Map<string, { g: string; d: string; s: string }>;
  subcellPinNets: Map<string, Record<string, string>>;
  usedSubcellIds: string[];
}

export function sanitizeSpiceSubcktName(raw: string, fallback = 'SUBCELL'): string {
  const clean = (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/^_+/, '');
  if (!clean) return fallback;
  return /^[0-9]/.test(clean) ? `C_${clean}` : clean;
}

function normNetName(raw: string): string {
  const u = (raw || '').trim().toUpperCase().replace(/!$/, '');
  if (u === '0' || u === 'VSS' || u === 'AVSS' || u === 'DVSS') return 'GND';
  if (u === 'VCC' || u === 'AVDD' || u === 'DVDD') return 'VDD';
  return u;
}

function isSupplyOrGround(name: string): boolean {
  const u = normNetName(name);
  return u === 'VDD' || u === 'GND';
}

function pointOnOrthoSeg(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): boolean {
  if (ax === bx && px === ax) {
    const lo = Math.min(ay, by);
    const hi = Math.max(ay, by);
    return py >= lo && py <= hi;
  }
  if (ay === by && py === ay) {
    const lo = Math.min(ax, bx);
    const hi = Math.max(ax, bx);
    return px >= lo && px <= hi;
  }
  return false;
}

type CardinalDir = 'N' | 'S' | 'E' | 'W';
function segCardinalDir(
  from: { x: number; y: number },
  to: { x: number; y: number }
): CardinalDir | null {
  if (to.x > from.x && to.y === from.y) return 'E';
  if (to.x < from.x && to.y === from.y) return 'W';
  if (to.y > from.y && to.x === from.x) return 'S';
  if (to.y < from.y && to.x === from.x) return 'N';
  return null;
}

/**
 * Core single-sheet Union-Find electrical connectivity extractor (supports MOSFETs, Passives,
 * Sources, Rails, Ports, Net Labels AND Hierarchical Subcell Blocks seamlessly!).
 */
export function extractSheetConnectivity(
  comps: SchematicComp[],
  wires: SchematicWire[],
  subcells?: SchematicSubcellLibrary
): SheetConnectivityResult {
  const parent = new Map<string, string>();
  const ensure = (k: string) => {
    if (!parent.has(k)) parent.set(k, k);
  };
  const find = (k: string): string => {
    ensure(k);
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = k;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const unite = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const allPinPts: Array<{ key: string; x: number; y: number }> = [];
  for (const c of comps) {
    for (const wp of getWorldPins(c, subcells)) {
      const k = ptKey(wp.x, wp.y);
      ensure(k);
      allPinPts.push({ key: k, x: wp.x, y: wp.y });
    }
  }

  const allWireEndpoints: Array<{ x: number; y: number; key: string; wireId: string }> = [];
  for (const w of wires) {
    if (w.points.length < 2) continue;
    for (let i = 0; i < w.points.length; i++) {
      const k = ptKey(w.points[i].x, w.points[i].y);
      ensure(k);
      allWireEndpoints.push({ x: w.points[i].x, y: w.points[i].y, key: k, wireId: w.id });
      if (i > 0) {
        unite(ptKey(w.points[i - 1].x, w.points[i - 1].y), k);
      }
    }
  }

  const pinCountAtPt = new Map<string, number>();
  for (const p of allPinPts) {
    pinCountAtPt.set(p.key, (pinCountAtPt.get(p.key) ?? 0) + 1);
  }
  const dirsAtPt = new Map<string, Set<CardinalDir>>();
  const addDir = (k: string, d: CardinalDir | null) => {
    if (!d) return;
    let set = dirsAtPt.get(k);
    if (!set) {
      set = new Set();
      dirsAtPt.set(k, set);
    }
    set.add(d);
  };

  for (const w of wires) {
    for (let i = 0; i < w.points.length - 1; i++) {
      const a = w.points[i];
      const b = w.points[i + 1];
      if (a.x === b.x && a.y === b.y) continue;
      addDir(ptKey(a.x, a.y), segCardinalDir(a, b));
      addDir(ptKey(b.x, b.y), segCardinalDir(b, a));
    }
  }

  for (const w of wires) {
    for (let i = 0; i < w.points.length - 1; i++) {
      const a = w.points[i];
      const b = w.points[i + 1];
      if (a.x === b.x && a.y === b.y) continue;
      const ka = ptKey(a.x, a.y);
      const kb = ptKey(b.x, b.y);
      const dirAB = segCardinalDir(a, b);
      const dirBA = segCardinalDir(b, a);

      for (const p of allPinPts) {
        if (pointOnOrthoSeg(p.x, p.y, a.x, a.y, b.x, b.y)) {
          unite(p.key, ka);
          if (p.key !== ka && p.key !== kb) {
            addDir(p.key, dirAB);
            addDir(p.key, dirBA);
          }
        }
      }
      for (const we of allWireEndpoints) {
        if (we.wireId === w.id) continue;
        if (pointOnOrthoSeg(we.x, we.y, a.x, a.y, b.x, b.y)) {
          unite(we.key, ka);
          if (we.key !== ka && we.key !== kb) {
            addDir(we.key, dirAB);
            addDir(we.key, dirBA);
          }
        }
      }
    }
  }

  // Unite matching global named labels / supply rails / ports
  const namedAnchors = new Map<string, string>();
  for (const c of comps) {
    if (
      c.kind === 'vdd' ||
      c.kind === 'gnd' ||
      c.kind === 'port_in' ||
      c.kind === 'port_out' ||
      c.kind === 'net_label'
    ) {
      const wp = getWorldPins(c, subcells)[0];
      if (!wp) continue;
      const k = ptKey(wp.x, wp.y);
      const upper =
        (c.kind === 'vdd' ? 'VDD' : c.kind === 'gnd' ? 'GND' : c.name.trim().toUpperCase()) ||
        'NET';
      if (namedAnchors.has(upper)) {
        unite(k, namedAnchors.get(upper)!);
      } else {
        namedAnchors.set(upper, k);
      }
    }
  }

  const vddRoot = namedAnchors.has('VDD') ? find(namedAnchors.get('VDD')!) : null;
  const gndRoot = namedAnchors.has('GND') ? find(namedAnchors.get('GND')!) : null;
  const vddGndShort = Boolean(vddRoot && gndRoot && vddRoot === gndRoot);

  const rootName = new Map<string, string>();
  const rootPrio = new Map<string, number>();
  const rootDistinctPortLabels = new Map<string, Set<string>>();

  for (const c of comps) {
    if (
      c.kind === 'vdd' ||
      c.kind === 'gnd' ||
      c.kind === 'port_in' ||
      c.kind === 'port_out' ||
      c.kind === 'net_label'
    ) {
      const wp = getWorldPins(c, subcells)[0];
      if (!wp) continue;
      const r = find(ptKey(wp.x, wp.y));
      const prio = c.kind === 'vdd' || c.kind === 'gnd' ? 4 : c.kind === 'net_label' ? 3 : 2;
      const nm =
        c.kind === 'vdd'
          ? 'VDD'
          : c.kind === 'gnd'
          ? 'GND'
          : c.name.trim().toUpperCase() || 'NET';
      if (!rootDistinctPortLabels.has(r)) rootDistinctPortLabels.set(r, new Set());
      rootDistinctPortLabels.get(r)!.add(nm);
      if ((rootPrio.get(r) ?? 0) < prio) {
        rootPrio.set(r, prio);
        rootName.set(r, nm);
      }
    }
  }

  const usedRootNames = new Set<string>(rootName.values());
  let autoNetIdx = 1;
  const nextAutoNetName = (): string => {
    while (usedRootNames.has(`N${autoNetIdx}`)) autoNetIdx++;
    const nm = `N${autoNetIdx++}`;
    usedRootNames.add(nm);
    return nm;
  };

  const nodeNetMap = new Map<string, string>();
  const distinctSet = new Set<string>();
  for (const k of parent.keys()) {
    const r = find(k);
    if (!rootName.has(r)) rootName.set(r, nextAutoNetName());
    const nm = rootName.get(r)!;
    nodeNetMap.set(k, nm);
    distinctSet.add(nm);
  }

  const wireNetMap = new Map<string, string>();
  for (const w of wires) {
    if (w.points.length > 0) {
      wireNetMap.set(w.id, nodeNetMap.get(ptKey(w.points[0].x, w.points[0].y)) || 'NC');
    }
  }

  const junctionDots: Array<{ x: number; y: number; net: string }> = [];
  for (const [k, dirs] of dirsAtPt.entries()) {
    const totalBranches = dirs.size + (pinCountAtPt.get(k) ?? 0);
    if (dirs.size >= 1 && totalBranches >= 3) {
      const [sx, sy] = k.split(',').map(Number);
      junctionDots.push({ x: sx, y: sy, net: nodeNetMap.get(k) || '' });
    }
  }

  const netPinCount = new Map<string, number>();
  for (const p of allPinPts) {
    const nm = nodeNetMap.get(p.key)!;
    netPinCount.set(nm, (netPinCount.get(nm) ?? 0) + 1);
  }

  const conflictingLabelGroups: string[][] = [];
  for (const lblSet of rootDistinctPortLabels.values()) {
    if (lblSet.size > 1) {
      conflictingLabelGroups.push(Array.from(lblSet).sort());
    }
  }

  return {
    nodeNetMap,
    wireNetMap,
    junctionDots,
    distinctNets: Array.from(distinctSet).sort(),
    netPinCount,
    vddGndShort,
    conflictingLabelGroups,
  };
}

/**
 * Infers the external block symbol pin interface directly from an internal schematic sheet:
 *   - `port_in`  -> left edge (ordered top-to-bottom by Y)
 *   - `port_out` -> right edge (ordered top-to-bottom by Y)
 *   - `vdd` (or PMOS VDD bulk) -> top edge (`VDD`)
 *   - `gnd` (or NMOS GND bulk) -> bottom edge (`GND`)
 *   - Fallback when no explicit ports exist: named non-auto `net_label` signals!
 */
export function inferSubcellPinsFromSchematic(
  comps: SchematicComp[],
  _wires: SchematicWire[] = [],
  _subcells?: SchematicSubcellLibrary
): SubcellPinDef[] {
  const seen = new Set<string>();
  const pins: SubcellPinDef[] = [];
  const addPin = (name: string, side: SubcellPinDef['side'], role: SubcellPinDef['role']) => {
    const nm = normNetName(name);
    if (!nm || seen.has(nm)) return;
    seen.add(nm);
    pins.push({ name: nm, side, role });
  };

  const inPorts = comps
    .filter((c) => c.kind === 'port_in')
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const outPorts = comps
    .filter((c) => c.kind === 'port_out')
    .sort((a, b) => a.y - b.y || a.x - b.x);

  for (const p of inPorts) {
    if (!isSupplyOrGround(p.name)) addPin(p.name, 'left', 'in');
  }
  for (const p of outPorts) {
    if (!isSupplyOrGround(p.name)) addPin(p.name, 'right', 'out');
  }

  // Fallback: if sheet has no explicit port_in/port_out yet, infer signal pins from named net_labels!
  if (pins.length === 0) {
    const sigLabels = comps
      .filter((c) => c.kind === 'net_label' && !isSupplyOrGround(c.name) && !/^N\d+$/i.test(c.name.trim()))
      .sort((a, b) => a.x - b.x || a.y - b.y);
    const outRe = /^(OUT|VOUT|IOUT|Y\d*|Q|QB|COUT|ZERO|CLK_OUT)/i;
    for (const lbl of sigLabels) {
      const nm = normNetName(lbl.name);
      if (outRe.test(nm)) addPin(nm, 'right', 'out');
      else addPin(nm, 'left', 'in');
    }
  }

  const usesVdd = comps.some(
    (c) =>
      c.kind === 'vdd' ||
      (c.kind === 'pmos' && normNetName(c.bulkNet || 'VDD') === 'VDD') ||
      (c.kind === 'net_label' && normNetName(c.name) === 'VDD')
  );
  const usesGnd = comps.some(
    (c) =>
      c.kind === 'gnd' ||
      (c.kind === 'nmos' && normNetName(c.bulkNet || 'GND') === 'GND') ||
      (c.kind === 'net_label' && normNetName(c.name) === 'GND')
  );

  if (usesVdd) addPin('VDD', 'top', 'power');
  if (usesGnd) addPin('GND', 'bottom', 'ground');

  return pins;
}

/**
 * Returns true if placing `candidateChildId` inside `parentCellId` would create
 * a cyclic reference (A -> A, A -> B -> A, etc.).
 */
export function detectSubcellCycle(
  parentCellId: string | null,
  candidateChildId: string,
  subcells: SchematicSubcellLibrary
): boolean {
  if (!parentCellId) return false;
  if (parentCellId === candidateChildId) return true;
  const visited = new Set<string>();
  const stack = [candidateChildId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === parentCellId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const def = subcells[cur];
    if (!def) continue;
    for (const c of def.comps) {
      if (c.kind === 'subcell' && c.subcellId) {
        stack.push(c.subcellId);
      }
    }
  }
  return false;
}

/**
 * Synchronizes cached symbol metadata (`symbolPins`, `subcellName`, `symbolStyle`, `accentColor`)
 * on all `subcell` instances inside `comps` against the live master definitions in `subcells`.
 */
export function syncSubcellInstancesInComps(
  comps: SchematicComp[],
  subcells: SchematicSubcellLibrary
): SchematicComp[] {
  let changed = false;
  const out = comps.map((c) => {
    if (c.kind !== 'subcell' || !c.subcellId) return c;
    const def = subcells[c.subcellId];
    if (!def) return c;
    const pinsJson = JSON.stringify(def.pins);
    const oldPinsJson = JSON.stringify(c.symbolPins ?? []);
    if (
      c.subcellName === def.name &&
      c.symbolStyle === def.symbolStyle &&
      c.accentColor === def.accentColor &&
      pinsJson === oldPinsJson
    ) {
      return c;
    }
    changed = true;
    return {
      ...c,
      subcellName: def.name,
      symbolStyle: def.symbolStyle,
      accentColor: def.accentColor,
      symbolPins: def.pins.map((p) => ({ ...p })),
    };
  });
  return changed ? out : comps;
}

/**
 * Updates a master subcell definition (auto-recomputing its pins from its edited comps/wires)
 * and propagates updated symbol geometry across BOTH the top sheet and every parent subcell!
 */
export function updateMasterSubcellAndSync(
  masterId: string,
  nextMasterComps: SchematicComp[],
  nextMasterWires: SchematicWire[],
  topComps: SchematicComp[],
  subcells: SchematicSubcellLibrary,
  overrideMeta?: { name?: string; symbolStyle?: SymbolStyle; accentColor?: string; description?: string }
): {
  nextTopComps: SchematicComp[];
  nextSubcells: SchematicSubcellLibrary;
} {
  const existing = subcells[masterId];
  if (!existing) {
    return { nextTopComps: topComps, nextSubcells: subcells };
  }
  const nextPins = inferSubcellPinsFromSchematic(nextMasterComps, nextMasterWires, subcells);
  const updatedDef: SchematicSubcellDef = {
    ...existing,
    name: overrideMeta?.name ? sanitizeSpiceSubcktName(overrideMeta.name, existing.name) : existing.name,
    symbolStyle: overrideMeta?.symbolStyle ?? existing.symbolStyle,
    accentColor: overrideMeta?.accentColor ?? existing.accentColor,
    description: overrideMeta?.description ?? existing.description,
    pins: nextPins,
    comps: JSON.parse(JSON.stringify(nextMasterComps)),
    wires: JSON.parse(JSON.stringify(nextMasterWires)),
  };

  const nextLib: SchematicSubcellLibrary = {
    ...subcells,
    [masterId]: updatedDef,
  };

  // Propagate pin/name/style changes into every subcell that references masterId
  for (const id of Object.keys(nextLib)) {
    if (id === masterId) continue;
    const synced = syncSubcellInstancesInComps(nextLib[id].comps, nextLib);
    if (synced !== nextLib[id].comps) {
      nextLib[id] = { ...nextLib[id], comps: synced };
    }
  }
  const nextTopComps = syncSubcellInstancesInComps(topComps, nextLib);
  return { nextTopComps, nextSubcells: nextLib };
}

/** Counts how many total instances of `subcellId` exist across top-level and all other subcells. */
export function countSubcellUsage(
  subcellId: string,
  topComps: SchematicComp[],
  subcells: SchematicSubcellLibrary
): number {
  let count = 0;
  for (const c of topComps) {
    if (c.kind === 'subcell' && c.subcellId === subcellId) count++;
  }
  for (const def of Object.values(subcells)) {
    for (const c of def.comps) {
      if (c.kind === 'subcell' && c.subcellId === subcellId) count++;
    }
  }
  return count;
}

/** Recursively counts total flattened MOSFETs and R/C Passives inside a subcell master. */
export function countSubcellFlatDevices(
  subcellId: string,
  subcells: SchematicSubcellLibrary,
  visited = new Set<string>()
): { mos: number; passives: number; subcells: number } {
  if (visited.has(subcellId)) return { mos: 0, passives: 0, subcells: 0 };
  const def = subcells[subcellId];
  if (!def) return { mos: 0, passives: 0, subcells: 0 };
  const nextVis = new Set(visited);
  nextVis.add(subcellId);
  let mos = 0;
  let passives = 0;
  let subs = 0;
  for (const c of def.comps) {
    if (c.kind === 'pmos' || c.kind === 'nmos') mos++;
    else if (c.kind === 'res' || c.kind === 'cap') passives++;
    else if (c.kind === 'subcell' && c.subcellId) {
      subs++;
      const child = countSubcellFlatDevices(c.subcellId, subcells, nextVis);
      mos += child.mos;
      passives += child.passives;
      subs += child.subcells;
    }
  }
  return { mos, passives, subcells: subs };
}

const SUBCELL_PALETTE = [
  '#38bdf8', // sky
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fb923c', // orange
  '#f472b6', // pink
  '#facc15', // amber
];

/**
 * Creates a clean reusable `SchematicSubcellDef` from any schematic sheet (auto-inferring its pins!).
 */
export function createSubcellFromSheet(
  name: string,
  comps: SchematicComp[],
  wires: SchematicWire[],
  existingLib: SchematicSubcellLibrary,
  opts?: { symbolStyle?: SymbolStyle; accentColor?: string; description?: string; id?: string }
): SchematicSubcellDef {
  const cleanName = sanitizeSpiceSubcktName(name, 'SUBCELL');
  const baseId = opts?.id || `sub_${cleanName.toLowerCase()}`;
  let uid = baseId;
  let idx = 2;
  while (existingLib[uid]) {
    uid = `${baseId}_${idx++}`;
  }

  const clonedComps: SchematicComp[] = JSON.parse(JSON.stringify(comps));
  const clonedWires: SchematicWire[] = JSON.parse(JSON.stringify(wires));
  const pins = inferSubcellPinsFromSchematic(clonedComps, clonedWires, existingLib);
  const autoColor =
    opts?.accentColor ||
    SUBCELL_PALETTE[Object.keys(existingLib).length % SUBCELL_PALETTE.length];

  return {
    id: uid,
    name: cleanName,
    description: opts?.description,
    symbolStyle: opts?.symbolStyle ?? 'ic_block',
    accentColor: autoColor,
    pins,
    comps: clonedComps,
    wires: clonedWires,
  };
}

/**
 * Creates a placed `subcell` SchematicComp instance for a master definition.
 */
export function makeSubcellInstanceComp(
  def: SchematicSubcellDef,
  instanceName: string,
  x: number,
  y: number,
  rot90: 0 | 1 | 2 | 3 = 0,
  flipX = false
): SchematicComp {
  return {
    id: `subinst_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`,
    kind: 'subcell',
    name: instanceName,
    x: Math.round(x / 20) * 20,
    y: Math.round(y / 20) * 20,
    rot90,
    flipX,
    subcellId: def.id,
    subcellName: def.name,
    symbolStyle: def.symbolStyle,
    accentColor: def.accentColor,
    symbolPins: def.pins.map((p) => ({ ...p })),
  };
}

/**
 * Makes a selected `subcell` instance point to its own independent cloned master
 * so edits inside it will NOT affect sibling instances!
 */
export function forkSubcellInstanceMaster(
  compId: string,
  comps: SchematicComp[],
  subcells: SchematicSubcellLibrary
): {
  nextComps: SchematicComp[];
  nextSubcells: SchematicSubcellLibrary;
  newMaster: SchematicSubcellDef;
} | null {
  const target = comps.find((c) => c.id === compId && c.kind === 'subcell' && c.subcellId);
  if (!target || !target.subcellId) return null;
  const src = subcells[target.subcellId];
  if (!src) return null;

  let suffix = 2;
  let nextName = `${src.name}_V${suffix}`;
  const existingNames = new Set(Object.values(subcells).map((s) => s.name.toUpperCase()));
  while (existingNames.has(nextName.toUpperCase())) {
    suffix++;
    nextName = `${src.name}_V${suffix}`;
  }

  const forked = createSubcellFromSheet(nextName, src.comps, src.wires, subcells, {
    symbolStyle: src.symbolStyle,
    accentColor: src.accentColor,
    description: src.description,
  });

  const nextSubcells: SchematicSubcellLibrary = {
    ...subcells,
    [forked.id]: forked,
  };
  const nextComps = comps.map((c) =>
    c.id === compId
      ? {
          ...c,
          subcellId: forked.id,
          subcellName: forked.name,
          symbolStyle: forked.symbolStyle,
          accentColor: forked.accentColor,
          symbolPins: forked.pins.map((p) => ({ ...p })),
        }
      : c
  );
  return { nextComps, nextSubcells, newMaster: forked };
}

/**
 * In-Place Flatten of a single `subcell` block instance into its internal schematic primitives!
 * Preserves 100% of external connectivity via net_labels/rails and namespaces internal nodes (`U1:N1`)
 * so flattening never shorts internal nets against sibling blocks!
 */
export function flattenSubcellInstanceInPlace(
  compId: string,
  comps: SchematicComp[],
  wires: SchematicWire[],
  subcells: SchematicSubcellLibrary
): { comps: SchematicComp[]; wires: SchematicWire[] } | null {
  const target = comps.find((c) => c.id === compId && c.kind === 'subcell' && c.subcellId);
  if (!target || !target.subcellId) return null;
  const master = subcells[target.subcellId];
  if (!master) return null;

  const parentConn = extractSheetConnectivity(comps, wires, subcells);
  const instTag = sanitizeSpiceSubcktName(target.name, 'U1');

  // Map each master port name -> parent's electrical net connected to that pin!
  const portToParentNet = new Map<string, string>();
  const targetWorldPins = getWorldPins(target, subcells);
  for (const wp of targetWorldPins) {
    const pNet = parentConn.nodeNetMap.get(ptKey(wp.x, wp.y)) || '';
    if (pNet) portToParentNet.set(normNetName(wp.id), normNetName(pNet));
  }

  // Reserve existing parent designators so flattened child devices never collide
  const usedNames = new Set(
    comps
      .filter((c) => c.id !== compId && ['pmos', 'nmos', 'res', 'cap', 'subcell', 'vdc', 'vpulse'].includes(c.kind))
      .map((c) => c.name.trim().toUpperCase())
  );
  const allocChildName = (orig: string, kind: SchematicComp['kind']): string => {
    const cleanOrig = orig.trim();
    if (!['pmos', 'nmos', 'res', 'cap', 'subcell', 'vdc', 'vpulse'].includes(kind)) return cleanOrig;
    const prefix =
      kind === 'pmos' || kind === 'nmos'
        ? 'M'
        : kind === 'res'
        ? 'R'
        : kind === 'cap'
        ? 'C'
        : kind === 'subcell'
        ? 'U'
        : 'V';
    const candidate = `${prefix}_${instTag}_${cleanOrig.replace(/[^A-Za-z0-9_]/g, '')}`;
    let nm = candidate;
    let idx = 2;
    while (usedNames.has(nm.toUpperCase())) nm = `${candidate}_${idx++}`;
    usedNames.add(nm.toUpperCase());
    return nm;
  };

  // Compute bounding box of parent sheet (kept comps + wires) and master sheet
  // so expanded internal circuitry NEVER overlaps or accidentally shorts onto existing parent wires!
  const keptParentComps = comps.filter((c) => c.id !== compId);
  let pMaxY = -Infinity;
  for (const pc of keptParentComps) {
    pMaxY = Math.max(pMaxY, pc.y + 60);
    for (const wp of getWorldPins(pc, subcells)) pMaxY = Math.max(pMaxY, wp.y + 20);
  }
  for (const pw of wires) {
    for (const pt of pw.points) pMaxY = Math.max(pMaxY, pt.y + 20);
  }

  let mMinX = Infinity, mMaxX = -Infinity, mMinY = Infinity, mMaxY = -Infinity;
  for (const mc of master.comps) {
    mMinX = Math.min(mMinX, mc.x - 60);
    mMaxX = Math.max(mMaxX, mc.x + 60);
    mMinY = Math.min(mMinY, mc.y - 60);
    mMaxY = Math.max(mMaxY, mc.y + 60);
    for (const wp of getWorldPins(mc, subcells)) {
      mMinX = Math.min(mMinX, wp.x);
      mMaxX = Math.max(mMaxX, wp.x);
      mMinY = Math.min(mMinY, wp.y);
      mMaxY = Math.max(mMaxY, wp.y);
    }
  }
  for (const mw of master.wires) {
    for (const pt of mw.points) {
      mMinX = Math.min(mMinX, pt.x);
      mMaxX = Math.max(mMaxX, pt.x);
      mMinY = Math.min(mMinY, pt.y);
      mMaxY = Math.max(mMaxY, pt.y);
    }
  }
  const mCx = Number.isFinite(mMinX) ? (mMinX + mMaxX) / 2 : 0;
  const mTopY = Number.isFinite(mMinY) ? mMinY : 0;
  const safeTopY = Number.isFinite(pMaxY) ? Math.ceil((pMaxY + 140) / 20) * 20 : target.y;
  const shiftX = Math.round((target.x - mCx) / 20) * 20;
  const shiftY = Math.round((safeTopY - mTopY) / 20) * 20;

  const uid = `flt_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
  const flatChildComps: SchematicComp[] = [];
  const flatChildWires: SchematicWire[] = master.wires.map((w, wi) => ({
    id: `${uid}_w_${wi}`,
    points: w.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY })),
  }));

  master.comps.forEach((mc, ci) => {
    const nx = mc.x + shiftX;
    const ny = mc.y + shiftY;

    if (mc.kind === 'port_in' || mc.kind === 'port_out' || mc.kind === 'vdd' || mc.kind === 'gnd') {
      const portKey =
        mc.kind === 'vdd' ? 'VDD' : mc.kind === 'gnd' ? 'GND' : normNetName(mc.name);
      const mapped = portToParentNet.get(portKey) || portKey;
      const wp = getWorldPins(mc, subcells)[0];
      const pinX = (wp ? wp.x : mc.x) + shiftX;
      const pinY = (wp ? wp.y : mc.y) + shiftY;
      if (mapped === 'VDD' && mc.kind === 'vdd') {
        flatChildComps.push({ id: `${uid}_c_${ci}`, kind: 'vdd', name: 'VDD', x: pinX, y: pinY - 20, rot90: 0, flipX: false });
      } else if (mapped === 'GND' && mc.kind === 'gnd') {
        flatChildComps.push({ id: `${uid}_c_${ci}`, kind: 'gnd', name: 'GND', x: pinX, y: pinY + 20, rot90: 0, flipX: false });
      } else {
        flatChildComps.push({
          id: `${uid}_c_${ci}`,
          kind: 'net_label',
          name: mapped,
          x: pinX,
          y: pinY,
          rot90: 0,
          flipX: false,
        });
      }
      return;
    }

    if (mc.kind === 'net_label') {
      const key = normNetName(mc.name);
      const mapped = portToParentNet.get(key) ?? `${instTag}:${key}`;
      flatChildComps.push({
        ...mc,
        id: `${uid}_c_${ci}`,
        name: mapped,
        x: nx,
        y: ny,
      });
      return;
    }

    const nextBulk =
      mc.kind === 'pmos' || mc.kind === 'nmos'
        ? (() => {
            const bk = normNetName(mc.bulkNet || (mc.kind === 'pmos' ? 'VDD' : 'GND'));
            return portToParentNet.get(bk) ?? bk;
          })()
        : mc.bulkNet;

    flatChildComps.push({
      ...mc,
      id: `${uid}_c_${ci}`,
      name: allocChildName(mc.name, mc.kind),
      x: nx,
      y: ny,
      bulkNet: nextBulk,
    });
  });

  // Remove the block instance + attach net_labels wherever parent wires/pins touched a removed block pin
  // so every external connection (endpoints, T-junctions, or pin-to-pin abutments) stays 100% intact!
  const existingLabelKeys = new Set(
    keptParentComps
      .filter((c) => c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'vdd' || c.kind === 'gnd')
      .flatMap((c) => getWorldPins(c, subcells).map((wp) => ptKey(wp.x, wp.y)))
  );

  const bridgeLabels: SchematicComp[] = [];
  let bIdx = 0;
  for (const wp of targetWorldPins) {
    const pk = ptKey(wp.x, wp.y);
    const netNm = parentConn.nodeNetMap.get(pk);
    if (!netNm || isSupplyOrGround(netNm) || existingLabelKeys.has(pk)) continue;
    if ((parentConn.netPinCount.get(netNm) ?? 0) < 2) continue;
    existingLabelKeys.add(pk);
    bridgeLabels.push({
      id: `${uid}_br_${bIdx++}`,
      kind: 'net_label',
      name: netNm,
      x: wp.x,
      y: wp.y,
      rot90: 0,
      flipX: false,
    });
  }

  return {
    comps: [...keptParentComps, ...bridgeLabels, ...flatChildComps],
    wires: [...wires, ...flatChildWires],
  };
}

/**
 * Extracts a selected subset of components into a brand-new reusable Subcell Block,
 * replacing the selection on the parent sheet with an instantiated `subcell` symbol wired to the exact same boundary nets!
 */
export function extractSelectionIntoSubcell(
  newCellName: string,
  selectedIds: string[],
  comps: SchematicComp[],
  wires: SchematicWire[],
  subcells: SchematicSubcellLibrary,
  opts?: { symbolStyle?: SymbolStyle; accentColor?: string; description?: string }
): {
  nextComps: SchematicComp[];
  nextWires: SchematicWire[];
  nextSubcells: SchematicSubcellLibrary;
  newSubcell: SchematicSubcellDef;
  newInstance: SchematicComp;
} | null {
  const selSet = new Set(selectedIds);
  const selDevices = comps.filter(
    (c) =>
      selSet.has(c.id) &&
      ['pmos', 'nmos', 'res', 'cap', 'subcell', 'vdc', 'vpulse'].includes(c.kind)
  );
  if (selDevices.length === 0) return null;

  const conn = extractSheetConnectivity(comps, wires, subcells);
  const unselectedComps = comps.filter((c) => !selSet.has(c.id));

  // Discover all electrical nets touching unselected components (boundary nets!)
  const outerNets = new Set<string>();
  for (const c of unselectedComps) {
    for (const wp of getWorldPins(c, subcells)) {
      const n = conn.nodeNetMap.get(ptKey(wp.x, wp.y));
      if (n) outerNets.add(normNetName(n));
    }
  }

  // Collect all nets touching selected devices
  const selNetCounts = new Map<string, number>();
  const selGateOnlyNets = new Set<string>();
  const selChannelNets = new Set<string>();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  for (const c of selDevices) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y);
    maxY = Math.max(maxY, c.y);
    for (const wp of getWorldPins(c, subcells)) {
      const n = normNetName(conn.nodeNetMap.get(ptKey(wp.x, wp.y)) || '');
      if (!n) continue;
      selNetCounts.set(n, (selNetCounts.get(n) ?? 0) + 1);
      if (c.kind === 'pmos' || c.kind === 'nmos') {
        if (wp.id === 'G') selGateOnlyNets.add(n);
        else selChannelNets.add(n);
      }
    }
  }

  const centerX = Math.round(((minX + maxX) / 2) / 20) * 20;
  const centerY = Math.round(((minY + maxY) / 2) / 20) * 20;

  // Build collision-free internal subcell sheet by cloning selected devices with exact pin net_labels
  // and placing explicit I/O ports & supply rails in clean margins so internal ports NEVER collide with devices!
  const uid = `ext_${Date.now().toString(36)}`;
  const innerComps: SchematicComp[] = [];
  const innerWires: SchematicWire[] = [];
  const boundaryPinNets = new Map<string, string>(); // pinName -> parentNet
  const innerInPorts: string[] = [];
  const innerOutPorts: string[] = [];
  let innerHasVdd = false;
  let innerHasGnd = false;

  let pSeq = 1;
  let inMinX = Infinity, inMaxX = -Infinity, inMinY = Infinity, inMaxY = -Infinity;
  selDevices.forEach((c) => {
    const cloned: SchematicComp = JSON.parse(JSON.stringify(c));
    cloned.x -= centerX - 360;
    cloned.y -= centerY - 260;
    innerComps.push(cloned);
    inMinX = Math.min(inMinX, cloned.x - 60);
    inMaxX = Math.max(inMaxX, cloned.x + 60);
    inMinY = Math.min(inMinY, cloned.y - 60);
    inMaxY = Math.max(inMaxY, cloned.y + 60);

    const origPins = getWorldPins(c, subcells);
    const newPins = getWorldPins(cloned, subcells);
    origPins.forEach((op, pi) => {
      const np = newPins[pi];
      const net = normNetName(conn.nodeNetMap.get(ptKey(op.x, op.y)) || '');
      if (!net) return;
      const isBoundary = outerNets.has(net) || (selNetCounts.get(net) ?? 0) === 1;
      // Label every device pin directly so connectivity is 100% preserved with zero wire collisions!
      innerComps.push({
        id: `${uid}_nl_${pSeq++}`,
        kind: 'net_label',
        name: net,
        x: np.x,
        y: np.y,
        rot90: 0,
        flipX: false,
      });
      if (net === 'VDD') {
        boundaryPinNets.set('VDD', 'VDD');
        innerHasVdd = true;
      } else if (net === 'GND') {
        boundaryPinNets.set('GND', 'GND');
        innerHasGnd = true;
      } else if (isBoundary && !boundaryPinNets.has(net)) {
        boundaryPinNets.set(net, net);
        const isOut =
          /^(OUT|VOUT|IOUT|Y\d*|Q|QB|COUT)/i.test(net) ||
          (selChannelNets.has(net) && !selGateOnlyNets.has(net));
        if (isOut) innerOutPorts.push(net);
        else innerInPorts.push(net);
      }
    });
  });

  // Place clean explicit ports & rails in collision-free margins around the extracted devices
  const portLeftX = Math.floor((inMinX - 100) / 20) * 20;
  const portRightX = Math.ceil((inMaxX + 100) / 20) * 20;
  const portBaseY = Math.round(((inMinY + inMaxY) / 2) / 20) * 20;
  innerInPorts.forEach((net, i) => {
    const py = portBaseY + (i - Math.floor(innerInPorts.length / 2)) * 60;
    innerComps.push({ id: `${uid}_pi_${i}`, kind: 'port_in', name: net, x: portLeftX, y: py, rot90: 0, flipX: false });
  });
  innerOutPorts.forEach((net, i) => {
    const py = portBaseY + (i - Math.floor(innerOutPorts.length / 2)) * 60;
    innerComps.push({ id: `${uid}_po_${i}`, kind: 'port_out', name: net, x: portRightX, y: py, rot90: 0, flipX: false });
  });
  if (innerHasVdd) {
    innerComps.push({ id: `${uid}_ivdd`, kind: 'vdd', name: 'VDD', x: portLeftX, y: Math.floor((inMinY - 60) / 20) * 20, rot90: 0, flipX: false });
  }
  if (innerHasGnd) {
    innerComps.push({ id: `${uid}_ignd`, kind: 'gnd', name: 'GND', x: portLeftX, y: Math.ceil((inMaxY + 60) / 20) * 20, rot90: 0, flipX: false });
  }

  const newSubcell = createSubcellFromSheet(newCellName, innerComps, innerWires, subcells, opts);
  const nextSubcells: SchematicSubcellLibrary = {
    ...subcells,
    [newSubcell.id]: newSubcell,
  };

  // Allocate unique XU instance name on parent sheet
  const usedParentNames = new Set(unselectedComps.map((c) => c.name.trim().toUpperCase()));
  let uIdx = 1;
  while (usedParentNames.has(`U${uIdx}`)) uIdx++;
  const instName = `U${uIdx}`;

  // Drop ALL wires that belonged exclusively to purely-internal nets of the extracted selection,
  // plus any wire whose BOTH endpoints sat exclusively on removed device pins!
  const removedPinKeys = new Set<string>();
  for (const c of selDevices) {
    for (const wp of getWorldPins(c, subcells)) removedPinKeys.add(ptKey(wp.x, wp.y));
  }
  const keptPinKeys = new Set<string>();
  for (const c of unselectedComps) {
    for (const wp of getWorldPins(c, subcells)) keptPinKeys.add(ptKey(wp.x, wp.y));
  }
  const keptWires = wires.filter((w) => {
    if (w.points.length < 2) return false;
    const wNet = normNetName(conn.wireNetMap.get(w.id) || '');
    if (wNet && !outerNets.has(wNet)) return false;
    const k0 = ptKey(w.points[0].x, w.points[0].y);
    const k1 = ptKey(w.points[w.points.length - 1].x, w.points[w.points.length - 1].y);
    if (removedPinKeys.has(k0) && !keptPinKeys.has(k0) && removedPinKeys.has(k1) && !keptPinKeys.has(k1)) {
      return false;
    }
    return true;
  });

  // Preserve exact boundary net names on ANY unselected component pin whose net was shared with the extracted block!
  // (Handles T-junctions, dropped internal trunks like Stage-1 vertical drains, and anonymous nets cleanly!)
  const extraBridgeLabels: SchematicComp[] = [];
  const existingLabelPts = new Set(
    unselectedComps
      .filter((c) => c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'vdd' || c.kind === 'gnd')
      .flatMap((c) => getWorldPins(c, subcells).map((wp) => ptKey(wp.x, wp.y)))
  );
  let brIdx = 0;
  for (const c of unselectedComps) {
    if (c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'vdd' || c.kind === 'gnd') {
      continue;
    }
    for (const wp of getWorldPins(c, subcells)) {
      const pk = ptKey(wp.x, wp.y);
      const net = normNetName(conn.nodeNetMap.get(pk) || '');
      if (net && boundaryPinNets.has(net) && !isSupplyOrGround(net) && !existingLabelPts.has(pk)) {
        existingLabelPts.add(pk);
        extraBridgeLabels.push({
          id: `${uid}_pbr_${brIdx++}`,
          kind: 'net_label',
          name: net,
          x: wp.x,
          y: wp.y,
          rot90: 0,
          flipX: false,
        });
      }
    }
  }

  // Choose a guaranteed collision-free placement for `newInstance` + its pin stubs!
  const geom = computeSubcellSymbolGeometry(newSubcell.pins, newSubcell.name, newSubcell.symbolStyle);
  const padX = geom.halfW + 100;
  const padY = geom.halfH + 80;
  const overlapsParent = (cx: number, cy: number): boolean => {
    const x1 = cx - padX, x2 = cx + padX, y1 = cy - padY, y2 = cy + padY;
    for (const uc of unselectedComps) {
      if (uc.x >= x1 && uc.x <= x2 && uc.y >= y1 && uc.y <= y2) return true;
      for (const wp of getWorldPins(uc, subcells)) {
        if (wp.x >= x1 && wp.x <= x2 && wp.y >= y1 && wp.y <= y2) return true;
      }
    }
    for (const kw of keptWires) {
      for (let i = 0; i < kw.points.length - 1; i++) {
        const a = kw.points[i], b = kw.points[i + 1];
        if (
          Math.max(a.x, b.x) >= x1 &&
          Math.min(a.x, b.x) <= x2 &&
          Math.max(a.y, b.y) >= y1 &&
          Math.min(a.y, b.y) <= y2
        ) {
          return true;
        }
      }
    }
    return false;
  };

  let instX = centerX;
  let instY = centerY;
  if (overlapsParent(instX, instY)) {
    let pMinX = Infinity, pMaxY = -Infinity;
    for (const uc of unselectedComps) {
      pMinX = Math.min(pMinX, uc.x - 60);
      pMaxY = Math.max(pMaxY, uc.y + 60);
    }
    for (const kw of keptWires) {
      for (const pt of kw.points) {
        pMinX = Math.min(pMinX, pt.x);
        pMaxY = Math.max(pMaxY, pt.y);
      }
    }
    const candLeftX = Math.floor((pMinX - padX - 40) / 20) * 20;
    if (Number.isFinite(candLeftX) && !overlapsParent(candLeftX, centerY)) {
      instX = candLeftX;
    } else if (Number.isFinite(pMaxY)) {
      instY = Math.ceil((pMaxY + padY + 40) / 20) * 20;
    }
  }

  const newInstance = makeSubcellInstanceComp(newSubcell, instName, instX, instY, 0, false);

  // Attach parent-side rails & net_labels onto the new block's pins so parent sheet stays 100% connected!
  const attachComps: SchematicComp[] = [];
  const attachWires: SchematicWire[] = [];
  geom.pins.forEach((gp, idx) => {
    const px = newInstance.x + gp.lx;
    const py = newInstance.y + gp.ly;
    const parentNet = boundaryPinNets.get(gp.name) || gp.name;
    if (parentNet === 'VDD') {
      attachComps.push({ id: `${uid}_pv_${idx}`, kind: 'vdd', name: 'VDD', x: px, y: py - 20, rot90: 0, flipX: false });
    } else if (parentNet === 'GND') {
      attachComps.push({ id: `${uid}_pg_${idx}`, kind: 'gnd', name: 'GND', x: px, y: py + 20, rot90: 0, flipX: false });
    } else {
      const dx = gp.side === 'left' ? -40 : gp.side === 'right' ? 40 : 0;
      const dy = gp.side === 'top' ? -40 : gp.side === 'bottom' ? 40 : 0;
      attachWires.push({ id: `${uid}_pw_${idx}`, points: [{ x: px, y: py }, { x: px + dx, y: py + dy }] });
      attachComps.push({ id: `${uid}_pl_${idx}`, kind: 'net_label', name: parentNet, x: px + dx, y: py + dy, rot90: 0, flipX: false });
    }
  });

  return {
    nextComps: [...unselectedComps, ...extraBridgeLabels, newInstance, ...attachComps],
    nextWires: [...keptWires, ...attachWires],
    nextSubcells,
    newSubcell,
    newInstance,
  };
}

/**
 * Full Hierarchical Schematic Analyzer + Dual SPICE Emitter + Recursive Flattener!
 *
 * Emits:
 *   - `spiceText`: Clean hierarchical SPICE (`.subckt ... .ends` + `XU...`) when subcells are present,
 *                  or standard flat SPICE when there are no subcell blocks (100% backward compatible!).
 *   - `flatSpiceText`: Always fully flattened SPICE (recursive expansion of all `XU...` instances with
 *                      scoped internal nodes `U1:N1` and unique `M_U1_MP1` / `R_U1_R1` / `C_U1_C1` names)
 *                      for LVS, Ratsnest, SDL Auto-Route, ECO Sync, and ngspice-46 BSIM4 parity!
 */
export function analyzeHierarchicalSchematic(
  comps: SchematicComp[],
  wires: SchematicWire[],
  cellName: string,
  tech: TechFile,
  subcells: SchematicSubcellLibrary = {}
): HierarchicalAnalysisResult {
  const conn = extractSheetConnectivity(comps, wires, subcells);
  const ercWarnings: HierarchicalErcWarning[] = [];

  if (conn.vddGndShort) {
    ercWarnings.push({
      severity: 'error',
      message: 'SHORT CIRCUIT: VDD supply rail is directly shorted to GND!',
    });
  }
  for (const list of conn.conflictingLabelGroups) {
    if (list.includes('VDD') && list.includes('GND')) continue;
    const touchesPower = list.includes('VDD') || list.includes('GND');
    ercWarnings.push({
      severity: touchesPower ? 'error' : 'warn',
      message: `Conflicting net/port labels shorted on the same wire: ${list.join(' ↔ ')}.`,
    });
  }

  const headerLines: string[] = [
    `* VLSI Studio v${APP_VERSION} Schematic Composer — ${cellName}`,
    `* PDK: ${tech.name} (1λ = ${tech.lambdaUm}µm)`,
  ];

  // Collect all unique subcell definitions used anywhere under this sheet in POST-ORDER (leaves first!)
  const orderedSubcellIds: string[] = [];
  const subcellState = new Map<string, 'visiting' | 'done'>();
  const cyclicSubcellIds = new Set<string>();

  const visitSubcellOrder = (subId: string) => {
    const st = subcellState.get(subId);
    if (st === 'done') return;
    if (st === 'visiting') {
      cyclicSubcellIds.add(subId);
      return;
    }
    const def = subcells[subId];
    if (!def) return;
    subcellState.set(subId, 'visiting');
    for (const child of def.comps) {
      if (child.kind === 'subcell' && child.subcellId) {
        visitSubcellOrder(child.subcellId);
      }
    }
    subcellState.set(subId, 'done');
    orderedSubcellIds.push(subId);
  };

  for (const c of comps) {
    if (c.kind === 'subcell' && c.subcellId) {
      visitSubcellOrder(c.subcellId);
    }
  }

  // Emit SPICE lines for any single sheet (used for top-level AND for `.subckt` definitions!)
  const emitSingleSheetLines = (
    sheetComps: SchematicComp[],
    sheetWires: SchematicWire[],
    sheetConn: SheetConnectivityResult,
    collectErc: boolean,
    sheetMosPinNets?: Map<string, { g: string; d: string; s: string }>,
    sheetSubPinNets?: Map<string, Record<string, string>>
  ): {
    lines: string[];
    mosCount: number;
    passiveCount: number;
    subcellCount: number;
  } => {
    const lines: string[] = [];
    let mosCount = 0;
    let passiveCount = 0;
    let subcellCount = 0;
    const seenDesignators = new Set<string>();
    const checkUnique = (devId: string) => {
      if (!collectErc) return;
      const k = devId.toUpperCase();
      if (seenDesignators.has(k)) {
        ercWarnings.push({
          severity: 'error',
          message: `Duplicate device designator "${devId}" — rename one instance uniquely for LVS/SPICE.`,
        });
      } else {
        seenDesignators.add(k);
      }
    };

    for (const c of sheetComps) {
      const wps = getWorldPins(c, subcells);
      const pinNet = (pid: string) => {
        const found = wps.find((p) => p.id === pid);
        if (!found) return 'NC';
        return sheetConn.nodeNetMap.get(ptKey(found.x, found.y)) || 'NC';
      };

      if (c.kind === 'pmos' || c.kind === 'nmos') {
        mosCount++;
        const dN = pinNet('D');
        const gN = pinNet('G');
        const sN = pinNet('S');
        sheetMosPinNets?.set(c.id, { g: gN, d: dN, s: sN });
        const bN = (c.bulkNet || (c.kind === 'pmos' ? 'VDD' : 'GND')).replace(/\s+/g, '_').toUpperCase();
        const wL = Math.max(2, Math.round(c.wLambda ?? (c.kind === 'pmos' ? 8 : 6)));
        const lL = Math.max(2, Math.round(c.lLambda ?? 2));
        const m = Math.max(1, Math.round(c.mult ?? 1));
        const cleanName = (c.name || `M${mosCount}`).replace(/[^A-Za-z0-9_]/g, '') || `M${mosCount}`;
        const mId = cleanName.toUpperCase().startsWith('M') ? cleanName : `M${cleanName}`;
        checkUnique(mId);
        lines.push(
          `${mId} ${dN} ${gN} ${sN} ${bN} ${c.kind.toUpperCase()} W=${wL} L=${lL}${m > 1 ? ` M=${m}` : ''}`
        );
        if (collectErc) {
          for (const [term, n] of [
            ['Gate', gN],
            ['Drain', dN],
            ['Source', sN],
          ] as const) {
            if ((sheetConn.netPinCount.get(n) ?? 0) < 2) {
              ercWarnings.push({
                severity: 'warn',
                message: `${mId}.${term} (${n}) appears floating (unconnected pin).`,
              });
            }
          }
          if (dN === sN && (sheetConn.netPinCount.get(dN) ?? 0) >= 2) {
            ercWarnings.push({
              severity: 'warn',
              message: `${mId} Drain and Source are tied to the same net (${dN}).`,
            });
          }
        }
      } else if (c.kind === 'res') {
        passiveCount++;
        const aN = pinNet('A');
        const bN = pinNet('B');
        const cleanR = (c.name || `R${passiveCount}`).replace(/[^A-Za-z0-9_]/g, '') || `R${passiveCount}`;
        const rName = cleanR.toUpperCase().startsWith('R') ? cleanR : `R${cleanR}`;
        checkUnique(rName);
        const valStr = (c.value || '10k').trim().replace(/\s+/g, '') || '10k';
        const targetOhms = parseSpiceEngValue(valStr, 10000);
        const rModel = pickDefaultResistorModel(targetOhms, tech, c.pdkModel);
        lines.push(`${rName} ${aN} ${bN} ${valStr} ${rModel.pdkModelName}`);
        if (collectErc) {
          for (const [term, n] of [
            ['1', aN],
            ['2', bN],
          ] as const) {
            if ((sheetConn.netPinCount.get(n) ?? 0) < 2) {
              ercWarnings.push({
                severity: 'warn',
                message: `${rName}.${term} (${n}) appears floating (unconnected resistor pin).`,
              });
            }
          }
          if (aN === bN && (sheetConn.netPinCount.get(aN) ?? 0) >= 2) {
            ercWarnings.push({
              severity: 'warn',
              message: `${rName} both terminals are shorted onto the same net (${aN}).`,
            });
          }
        }
      } else if (c.kind === 'cap') {
        passiveCount++;
        const aN = pinNet('A');
        const bN = pinNet('B');
        const cleanC = (c.name || `C${passiveCount}`).replace(/[^A-Za-z0-9_]/g, '') || `C${passiveCount}`;
        const cName = cleanC.toUpperCase().startsWith('C') ? cleanC : `C${cleanC}`;
        checkUnique(cName);
        const valStr = (c.value || '100f').trim().replace(/\s+/g, '') || '100f';
        const cModel = pickDefaultCapacitorModel(tech, c.pdkModel);
        lines.push(`${cName} ${aN} ${bN} ${valStr} ${cModel.pdkModelName}`);
        if (collectErc) {
          for (const [term, n] of [
            ['1', aN],
            ['2', bN],
          ] as const) {
            if ((sheetConn.netPinCount.get(n) ?? 0) < 2) {
              ercWarnings.push({
                severity: 'warn',
                message: `${cName}.${term} (${n}) appears floating (unconnected capacitor pin).`,
              });
            }
          }
          if (aN === bN && (sheetConn.netPinCount.get(aN) ?? 0) >= 2) {
            ercWarnings.push({
              severity: 'warn',
              message: `${cName} both terminals are shorted onto the same net (${aN}).`,
            });
          }
        }
      } else if (c.kind === 'vdc') {
        const pN = pinNet('POS');
        const nN = pinNet('NEG');
        const cleanV = (c.name || 'V1').replace(/[^A-Za-z0-9_]/g, '') || 'V1';
        const vName = cleanV.toUpperCase().startsWith('V') ? cleanV : `V${cleanV}`;
        checkUnique(vName);
        lines.push(`${vName} ${pN} ${nN} DC ${c.value || '1.8'}`);
        if (collectErc && ((sheetConn.netPinCount.get(pN) ?? 0) < 2 || (sheetConn.netPinCount.get(nN) ?? 0) < 2)) {
          ercWarnings.push({ severity: 'warn', message: `${vName} has an unconnected terminal.` });
        }
      } else if (c.kind === 'vpulse') {
        const pN = pinNet('POS');
        const nN = pinNet('NEG');
        const cleanV = (c.name || 'VP1').replace(/[^A-Za-z0-9_]/g, '') || 'VP1';
        const vName = cleanV.toUpperCase().startsWith('V') ? cleanV : `V${cleanV}`;
        checkUnique(vName);
        lines.push(`${vName} ${pN} ${nN} PULSE(0 ${c.value || '1.8'} 0.2n 0.05n 0.05n 1n 2n)`);
        if (collectErc && ((sheetConn.netPinCount.get(pN) ?? 0) < 2 || (sheetConn.netPinCount.get(nN) ?? 0) < 2)) {
          ercWarnings.push({ severity: 'warn', message: `${vName} has an unconnected terminal.` });
        }
      } else if (c.kind === 'subcell') {
        subcellCount++;
        const def = c.subcellId ? subcells[c.subcellId] : undefined;
        const cleanU = (c.name || `U${subcellCount}`).replace(/[^A-Za-z0-9_]/g, '') || `U${subcellCount}`;
        const xName = cleanU.toUpperCase().startsWith('X') ? cleanU : `X${cleanU}`;
        checkUnique(xName);

        if (!def) {
          if (collectErc) {
            ercWarnings.push({
              severity: 'error',
              message: `${xName} references missing subcell definition "${c.subcellName || c.subcellId}".`,
            });
          }
          continue;
        }
        if (cyclicSubcellIds.has(def.id)) {
          if (collectErc) {
            ercWarnings.push({
              severity: 'error',
              message: `Cyclic hierarchy detected in subcell "${def.name}" — remove recursive self-reference.`,
            });
          }
          continue;
        }

        const pinMap: Record<string, string> = {};
        const orderedNets: string[] = [];
        for (const p of def.pins) {
          const n = pinNet(p.name);
          pinMap[p.name] = n;
          orderedNets.push(n);
          if (collectErc && (sheetConn.netPinCount.get(n) ?? 0) < 2) {
            ercWarnings.push({
              severity: 'warn',
              message: `${xName}.${p.name} (${n}) appears floating (unconnected subcell pin).`,
            });
          }
        }
        sheetSubPinNets?.set(c.id, pinMap);
        lines.push(`${xName} ${orderedNets.join(' ')} ${sanitizeSpiceSubcktName(def.name)}`);
      }
    }

    return { lines, mosCount, passiveCount, subcellCount };
  };

  const mosPinNets = new Map<string, { g: string; d: string; s: string }>();
  const subcellPinNets = new Map<string, Record<string, string>>();
  const topEmit = emitSingleSheetLines(comps, wires, conn, true, mosPinNets, subcellPinNets);

  // Build `.subckt ... .ends` blocks in post-order (leaves first)
  const subcktBlocks: string[] = [];
  for (const subId of orderedSubcellIds) {
    if (cyclicSubcellIds.has(subId)) continue;
    const def = subcells[subId];
    if (!def) continue;
    const subConn = extractSheetConnectivity(def.comps, def.wires, subcells);
    const subEmit = emitSingleSheetLines(def.comps, def.wires, subConn, false);
    const pinNames = def.pins.map((p) => p.name).join(' ');
    const scName = sanitizeSpiceSubcktName(def.name);
    subcktBlocks.push(
      `.subckt ${scName}${pinNames ? ` ${pinNames}` : ''}\n${subEmit.lines.join('\n')}\n.ends ${scName}`
    );
  }

  const hasHierarchy = topEmit.subcellCount > 0;
  const hierarchicalLines: string[] = [...headerLines];
  if (subcktBlocks.length > 0) {
    hierarchicalLines.push('');
    hierarchicalLines.push(...subcktBlocks);
    hierarchicalLines.push('');
    hierarchicalLines.push(`* Top-Level Circuit (${cellName})`);
  }
  hierarchicalLines.push(...topEmit.lines);

  // Recursive Flattener: expands EVERY `subcell` instance into flat MOSFETs + Passives + Sources
  // with exact instance-scoped internal nets (`U1:N1`, `U1:U2:MID`) so LVS, SDL, ECO & ngspice-46 work 100%!
  const flatLines: string[] = [...headerLines];
  let flatMosCount = 0;
  let flatPassiveCount = 0;
  const usedFlatDevNames = new Set<string>();
  const allocFlatDev = (prefix: string, rawName: string, pathPrefix: string): string => {
    const clean = rawName.replace(/[^A-Za-z0-9_]/g, '') || '1';
    const base = pathPrefix
      ? `${prefix}_${pathPrefix}_${clean}`
      : clean.toUpperCase().startsWith(prefix)
      ? clean
      : `${prefix}${clean}`;
    let out = base;
    let idx = 2;
    while (usedFlatDevNames.has(out.toUpperCase())) out = `${base}_${idx++}`;
    usedFlatDevNames.add(out.toUpperCase());
    return out;
  };

  const flattenRecursive = (
    sheetComps: SchematicComp[],
    sheetWires: SchematicWire[],
    sheetConn: SheetConnectivityResult,
    portMap: Map<string, string> | null,
    instPath: string,
    callStack: Set<string>
  ) => {
    const mapNet = (localNet: string): string => {
      const norm = normNetName(localNet);
      if (!portMap) return norm;
      if (portMap.has(norm)) return portMap.get(norm)!;
      if (norm === 'VDD' || norm === 'GND') return norm;
      return `${instPath}:${norm}`;
    };

    for (const c of sheetComps) {
      const wps = getWorldPins(c, subcells);
      const pinNet = (pid: string) => {
        const found = wps.find((p) => p.id === pid);
        if (!found) return 'NC';
        const local = sheetConn.nodeNetMap.get(ptKey(found.x, found.y)) || 'NC';
        return mapNet(local);
      };

      if (c.kind === 'pmos' || c.kind === 'nmos') {
        flatMosCount++;
        const dN = pinNet('D');
        const gN = pinNet('G');
        const sN = pinNet('S');
        const rawBulk = normNetName(c.bulkNet || (c.kind === 'pmos' ? 'VDD' : 'GND'));
        const bN = portMap ? portMap.get(rawBulk) ?? rawBulk : rawBulk;
        const wL = Math.max(2, Math.round(c.wLambda ?? (c.kind === 'pmos' ? 8 : 6)));
        const lL = Math.max(2, Math.round(c.lLambda ?? 2));
        const m = Math.max(1, Math.round(c.mult ?? 1));
        const mId = allocFlatDev('M', c.name || `M${flatMosCount}`, instPath);
        flatLines.push(
          `${mId} ${dN} ${gN} ${sN} ${bN} ${c.kind.toUpperCase()} W=${wL} L=${lL}${m > 1 ? ` M=${m}` : ''}`
        );
      } else if (c.kind === 'res') {
        flatPassiveCount++;
        const aN = pinNet('A');
        const bN = pinNet('B');
        const rId = allocFlatDev('R', c.name || `R${flatPassiveCount}`, instPath);
        const valStr = (c.value || '10k').trim().replace(/\s+/g, '') || '10k';
        const rModel = pickDefaultResistorModel(parseSpiceEngValue(valStr, 10000), tech, c.pdkModel);
        flatLines.push(`${rId} ${aN} ${bN} ${valStr} ${rModel.pdkModelName}`);
      } else if (c.kind === 'cap') {
        flatPassiveCount++;
        const aN = pinNet('A');
        const bN = pinNet('B');
        const cId = allocFlatDev('C', c.name || `C${flatPassiveCount}`, instPath);
        const valStr = (c.value || '100f').trim().replace(/\s+/g, '') || '100f';
        const cModel = pickDefaultCapacitorModel(tech, c.pdkModel);
        flatLines.push(`${cId} ${aN} ${bN} ${valStr} ${cModel.pdkModelName}`);
      } else if (c.kind === 'vdc' || c.kind === 'vpulse') {
        const pN = pinNet('POS');
        const nN = pinNet('NEG');
        const vId = allocFlatDev('V', c.name || 'V1', instPath);
        if (c.kind === 'vdc') {
          flatLines.push(`${vId} ${pN} ${nN} DC ${c.value || '1.8'}`);
        } else {
          flatLines.push(`${vId} ${pN} ${nN} PULSE(0 ${c.value || '1.8'} 0.2n 0.05n 0.05n 1n 2n)`);
        }
      } else if (c.kind === 'subcell' && c.subcellId) {
        const def = subcells[c.subcellId];
        if (!def || callStack.has(def.id)) continue;
        const nextPortMap = new Map<string, string>();
        for (const p of def.pins) {
          nextPortMap.set(normNetName(p.name), pinNet(p.name));
        }
        const seg = sanitizeSpiceSubcktName(c.name, 'U');
        const childPath = instPath ? `${instPath}_${seg}` : seg;
        const childStack = new Set(callStack);
        childStack.add(def.id);
        const childConn = extractSheetConnectivity(def.comps, def.wires, subcells);
        flattenRecursive(def.comps, def.wires, childConn, nextPortMap, childPath, childStack);
      }
    }
  };

  flattenRecursive(comps, wires, conn, null, '', new Set());

  const totalDevices = flatMosCount + flatPassiveCount;
  if (totalDevices === 0 && topEmit.subcellCount === 0) {
    ercWarnings.push({
      severity: 'warn',
      message: 'No devices placed yet. Add MOSFETs, Resistors, Capacitors, or Subcell Blocks from the left palette.',
    });
  }

  return {
    nodeNetMap: conn.nodeNetMap,
    wireNetMap: conn.wireNetMap,
    junctionDots: conn.junctionDots,
    distinctNets: conn.distinctNets,
    spiceText: hasHierarchy ? hierarchicalLines.join('\n') : flatLines.join('\n'),
    flatSpiceText: flatLines.join('\n'),
    hasHierarchy,
    ercWarnings,
    localMosCount: topEmit.mosCount,
    localPassiveCount: topEmit.passiveCount,
    mosCount: flatMosCount,
    passiveCount: flatPassiveCount,
    subcellCount: topEmit.subcellCount,
    deviceCount: totalDevices,
    mosPinNets,
    subcellPinNets,
    usedSubcellIds: orderedSubcellIds,
  };
}

/**
 * Finds which extracted top-level layout net touches a physical world coordinate `(x, y)`.
 */
function findLayoutNetAtWorldPoint(
  x: number,
  y: number,
  layer: LayerId,
  extraction: ExtractionResult
): string | null {
  let layerHit: string | null = null;
  let condHit: string | null = null;
  for (const net of extraction.nets) {
    for (const t of net.tiles) {
      if (x >= t.x1 - 0.5 && x <= t.x2 + 0.5 && y >= t.y1 - 0.5 && y <= t.y2 + 0.5) {
        const nm = normNetName(net.name);
        if (t.layer === layer) {
          layerHit = nm;
          break;
        }
        if (t.layer !== 'nwell' && !condHit) {
          condHit = nm;
        }
      }
    }
    if (layerHit) return layerHit;
  }
  return condHit;
}

/**
 * Builds a genuine HIERARCHICAL BLOCK-DIAGRAM SCHEMATIC directly from a hierarchical Layout (`SREF`/`AREF`)!
 *   - Converts each multi-device Layout `CellDefinition` into an enterable `SchematicSubcellDef`
 *   - Places each `CellInstance` (including AREF tiles!) as a crisp `subcell` block (`XU1`, `XU2`...)
 *     with exact pin-to-net connections resolved directly from top-level physical extraction!
 *   - Keeps top-level loose MOSFETs & R/C Passives (and single-passive SREFs like MIM Cap / Poly Res)
 *     at top level so the diagram looks like a true mixed-signal IC block schematic AND passes LVS 100%!
 */
export function buildHierarchicalSchematicFromLayoutSrefs(
  topBoxes: LayoutBox[],
  topLabels: LayoutLabel[],
  instances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  topExtraction: ExtractionResult,
  tech: TechFile,
  existingSubcells: SchematicSubcellLibrary = {}
): {
  comps: SchematicComp[];
  wires: SchematicWire[];
  subcells: SchematicSubcellLibrary;
  blockCount: number;
} {
  const nextSubcells: SchematicSubcellLibrary = { ...existingSubcells };
  const cellIdToSubDef = new Map<string, SchematicSubcellDef>();
  const cellIdToLocalPins = new Map<string, Array<{ pinName: string; x: number; y: number; layer: LayerId }>>();

  // 1. Inspect every referenced Layout master cell; promote multi-device / MOSFET masters to schematic subcells!
  //    (Keep single-passive SREFs like a lone MIM Cap or Poly Res as direct C/R symbols at top level!)
  const referencedCellIds = new Set(instances.map((i) => i.cellId));
  for (const cid of referencedCellIds) {
    const def = cellLibrary[cid];
    if (!def) continue;
    const subFlat = flattenHierarchy(def.boxes, def.labels, def.instances ?? [], cellLibrary);
    const subExt = extractLayout(subFlat.boxes, subFlat.labels, tech, 'en');
    const subMosCount = subExt.mosfets.length;
    const subPasCount = subExt.passives?.length ?? 0;

    // Promote to hierarchical block when it has >= 2 active MOSFETs OR (MOSFET + passive) OR >= 2 devices!
    if (subMosCount + subPasCount < 2 && subMosCount < 1) continue;
    // Skip single passive PCells (e.g. lone MIM Cap / MOM Cap / Poly Res) — keep those as clean C1/R1 symbols!
    if (subMosCount === 0 && subPasCount <= 1) continue;

    const innerSnap = buildCleanSchematicFromMosfets(subExt.mosfets, subExt.passives ?? []);
    const innerConn = extractSheetConnectivity(innerSnap.comps, innerSnap.wires, nextSubcells);
    const inferredStyle: SymbolStyle = /INV/i.test(def.name)
      ? 'inv'
      : /NAND/i.test(def.name)
      ? 'nand'
      : /NOR/i.test(def.name)
      ? 'nor'
      : /OTA|OPAMP|MILLER/i.test(def.name)
      ? 'opamp'
      : 'ic_block';

    // Collect local pin anchor coordinates in master layout coordinates (matching every label in subFlat)
    const pinAnchors: Array<{ pinName: string; x: number; y: number; layer: LayerId }> = [];
    const seenPins = new Set<string>();
    for (const lbl of subFlat.labels) {
      const pName = normNetName(lbl.text.includes(':') ? lbl.text.split(':').pop() || lbl.text : lbl.text);
      if (!pName || seenPins.has(pName)) continue;
      if (innerConn.distinctNets.includes(pName) || isSupplyOrGround(pName)) {
        seenPins.add(pName);
        pinAnchors.push({ pinName: pName, x: lbl.x, y: lbl.y, layer: lbl.layer });
      }
    }

    // Ensure every pin anchor appears as an explicit port/rail inside the subcell schematic!
    const masterComps: SchematicComp[] = [...innerSnap.comps];
    const existingPorts = new Set(
      masterComps
        .filter((c) => c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'vdd' || c.kind === 'gnd')
        .map((c) => (c.kind === 'vdd' ? 'VDD' : c.kind === 'gnd' ? 'GND' : normNetName(c.name)))
    );
    for (const pa of pinAnchors) {
      if (existingPorts.has(pa.pinName)) continue;
      // Promote matching net_label to port_in/port_out so the block symbol exposes this exact pin!
      const lblIdx = masterComps.findIndex(
        (c) => c.kind === 'net_label' && normNetName(c.name) === pa.pinName
      );
      if (lblIdx >= 0) {
        const old = masterComps[lblIdx];
        const isOut = /^(OUT|VOUT|IOUT|Y\d*|Q|QB|COUT)/i.test(pa.pinName);
        masterComps[lblIdx] = {
          ...old,
          kind: isOut ? 'port_out' : 'port_in',
          x: old.x + (isOut ? 40 : -40),
        };
        existingPorts.add(pa.pinName);
      }
    }

    const subDef = createSubcellFromSheet(def.name, masterComps, innerSnap.wires, nextSubcells, {
      symbolStyle: inferredStyle,
      description: `Hierarchical Layout SREF (${subMosCount} MOS${subPasCount > 0 ? `, ${subPasCount} R/C` : ''})`,
    });
    if (subDef.pins.length === 0) continue;

    nextSubcells[subDef.id] = subDef;
    cellIdToSubDef.set(cid, subDef);
    cellIdToLocalPins.set(cid, pinAnchors);
  }

  // If no multi-device SREF blocks qualified, fall back cleanly to flat reconstruction
  if (cellIdToSubDef.size === 0) {
    const flatSnap = buildCleanSchematicFromMosfets(
      topExtraction.mosfets,
      topExtraction.passives ?? []
    );
    return { comps: flatSnap.comps, wires: flatSnap.wires, subcells: nextSubcells, blockCount: 0 };
  }

  // 2. Build LogicalSubcell blocks for every promoted SREF/AREF instance & resolve exact top-level nets!
  const promotedInstIds = new Set<string>();
  const logicalBlocks: LogicalSubcell[] = [];
  const usedBlockNames = new Set<string>();

  for (const inst of instances) {
    const subDef = cellIdToSubDef.get(inst.cellId);
    const localAnchors = cellIdToLocalPins.get(inst.cellId);
    if (!subDef || !localAnchors) continue;
    promotedInstIds.add(inst.id);

    const cols = Math.max(1, inst.cols ?? 1);
    const rows = Math.max(1, inst.rows ?? 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const xf = buildInstanceTransform(inst, c, r);
        const tileTag = cols * rows > 1 ? `${inst.name}_${r}_${c}` : inst.name;
        let bName = sanitizeSpiceSubcktName(tileTag, `U${logicalBlocks.length + 1}`);
        if (!bName.startsWith('U') && !bName.startsWith('X')) bName = `U_${bName}`;
        let uniqueName = bName;
        let idx = 2;
        while (usedBlockNames.has(uniqueName)) uniqueName = `${bName}_${idx++}`;
        usedBlockNames.add(uniqueName);

        const pinNets: Record<string, string> = {};
        for (const pin of subDef.pins) {
          const anchor = localAnchors.find((a) => a.pinName === pin.name);
          if (anchor) {
            const wPt = transformPoint(anchor.x, anchor.y, xf);
            const resolved = findLayoutNetAtWorldPoint(wPt.x, wPt.y, anchor.layer, topExtraction);
            pinNets[pin.name] = resolved || pin.name;
          } else {
            pinNets[pin.name] = pin.name;
          }
        }

        logicalBlocks.push({
          id: `hblk_${inst.id}_${r}_${c}`,
          name: uniqueName,
          subcellId: subDef.id,
          subcellName: subDef.name,
          symbolStyle: subDef.symbolStyle,
          accentColor: subDef.accentColor,
          pins: subDef.pins,
          pinNets,
        });
      }
    }
  }

  // 3. Identify loose top-level MOSFETs & Passives NOT owned by any promoted SREF block!
  const promotedHierGroupIds = new Set(Array.from(promotedInstIds).map((id) => `hier:${id}`));
  const looseBoxes = flattenHierarchy(
    topBoxes,
    topLabels,
    instances.filter((i) => !promotedInstIds.has(i.id)),
    cellLibrary
  ).boxes;

  // Match loose MOSFETs by checking whether their channel center lies inside a loose poly box
  const looseMosfets: ExtractedMosfet[] = topExtraction.mosfets.filter((m) => {
    const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
    const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
    return looseBoxes.some(
      (b) =>
        b.layer === 'poly' &&
        !b.isResistorBody &&
        cx >= Math.min(b.x1, b.x2) &&
        cx <= Math.max(b.x1, b.x2) &&
        cy >= Math.min(b.y1, b.y2) &&
        cy <= Math.max(b.y1, b.y2)
    );
  });

  const loosePassives: ExtractedPassive[] = (topExtraction.passives ?? []).filter(
    (p) => !p.groupId || !promotedHierGroupIds.has(p.groupId)
  );

  // Collect explicit top-level input/output port hints
  const topPrimaryLabels = topLabels.filter((l) => !l.text.includes(':')).map((l) => normNetName(l.text));
  const outRe = /^(OUT|VOUT|IOUT|Y\d*|Q|QB|COUT)/i;
  const expOuts = topPrimaryLabels.filter((n) => !isSupplyOrGround(n) && outRe.test(n));
  const expIns = topPrimaryLabels.filter((n) => !isSupplyOrGround(n) && !outRe.test(n));

  const built = buildHierarchicalBlockSchematic(
    logicalBlocks,
    looseMosfets,
    loosePassives,
    expIns,
    expOuts
  );

  return {
    comps: built.comps,
    wires: built.wires,
    subcells: nextSubcells,
    blockCount: logicalBlocks.length,
  };
}
