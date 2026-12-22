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
import {
  buildInstanceTransform,
  computeCellLocalBounds,
  flattenHierarchy,
  transformPoint,
  transformRect,
} from './hierarchyEngine';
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

export function normNetName(raw: string): string {
  const clean = (raw || '')
    .trim()
    .toUpperCase()
    .replace(/!$/, '')
    .replace(/\+/g, '_P')
    .replace(/-/g, '_N')
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_:]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!clean) return '';
  if (clean === '0' || clean === 'VSS' || clean === 'AVSS' || clean === 'DVSS') return 'GND';
  if (clean === 'VCC' || clean === 'AVDD' || clean === 'DVDD') return 'VDD';
  return clean;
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

  // Unite matching global named labels / supply rails / ports using canonical SPICE net names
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
        (c.kind === 'vdd' ? 'VDD' : c.kind === 'gnd' ? 'GND' : normNetName(c.name)) || 'NET';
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
      // Explicit I/O ports (prio 3) MUST take precedence over net_label (prio 2) so a .subckt
      // pin exposed via port_in/port_out NEVER detaches from its internal net!
      const prio =
        c.kind === 'vdd' || c.kind === 'gnd'
          ? 4
          : c.kind === 'port_in' || c.kind === 'port_out'
          ? 3
          : 2;
      const nm =
        c.kind === 'vdd' ? 'VDD' : c.kind === 'gnd' ? 'GND' : normNetName(c.name) || 'NET';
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
 *   - External / undriven named `net_label` taps (e.g. `VBIAS`, `IREF`, `EN`) -> left/right edge
 *   - `vdd` / `VDD` port / PMOS VDD bulk / child subcell VDD -> top edge (`VDD`)
 *   - `gnd` / `GND` port / NMOS GND bulk / child subcell GND -> bottom edge (`GND`)
 *   - Preserves previous user-chosen pin sides/roles when `prevPins` is supplied.
 */
export function inferSubcellPinsFromSchematic(
  comps: SchematicComp[],
  wires: SchematicWire[] = [],
  subcells?: SchematicSubcellLibrary,
  prevPins?: SubcellPinDef[]
): SubcellPinDef[] {
  const prevByName = new Map<string, SubcellPinDef>();
  if (prevPins) {
    for (const pp of prevPins) {
      prevByName.set(normNetName(pp.name), pp);
    }
  }

  const conn = extractSheetConnectivity(comps, wires, subcells);
  const seen = new Set<string>();
  const pins: SubcellPinDef[] = [];
  const addPin = (name: string, defaultSide: SubcellPinDef['side'], defaultRole: SubcellPinDef['role']) => {
    const nm = normNetName(name);
    if (!nm || seen.has(nm)) return;
    seen.add(nm);
    const prev = prevByName.get(nm);
    pins.push({
      name: nm,
      side: prev?.side ?? defaultSide,
      role: prev?.role ?? defaultRole,
    });
  };

  let explicitVdd = false;
  let explicitGnd = false;

  const inPorts = comps
    .filter((c) => c.kind === 'port_in')
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const outPorts = comps
    .filter((c) => c.kind === 'port_out')
    .sort((a, b) => a.y - b.y || a.x - b.x);

  for (const p of inPorts) {
    const nm = normNetName(p.name);
    if (nm === 'VDD') explicitVdd = true;
    else if (nm === 'GND') explicitGnd = true;
    else addPin(nm, 'left', 'in');
  }
  for (const p of outPorts) {
    const nm = normNetName(p.name);
    if (nm === 'VDD') explicitVdd = true;
    else if (nm === 'GND') explicitGnd = true;
    else addPin(nm, 'right', 'out');
  }

  // Analyze device touches per net so undriven/single-ended named net_labels (e.g. VBIAS, EN, IREF)
  // are never silently dropped even when other pins used port_in/port_out, while internal driven
  // nodes (e.g. Q, QB, V1, TAIL) stay internal!
  const devTouchCount = new Map<string, number>();
  const hasInternalDriver = new Set<string>();
  for (const c of comps) {
    if (!['pmos', 'nmos', 'res', 'cap', 'subcell', 'vdc', 'vpulse'].includes(c.kind)) continue;
    const wps = getWorldPins(c, subcells);
    const childMaster = c.kind === 'subcell' && c.subcellId ? subcells?.[c.subcellId] : undefined;
    for (const wp of wps) {
      const nm = normNetName(conn.nodeNetMap.get(ptKey(wp.x, wp.y)) || '');
      if (!nm || nm === 'NC') continue;
      devTouchCount.set(nm, (devTouchCount.get(nm) ?? 0) + 1);
      if (c.kind === 'pmos' || c.kind === 'nmos') {
        if (wp.id === 'D' || wp.id === 'S') hasInternalDriver.add(nm);
      } else if (c.kind === 'res' || c.kind === 'cap' || c.kind === 'vdc' || c.kind === 'vpulse') {
        hasInternalDriver.add(nm);
      } else if (c.kind === 'subcell') {
        const pDef = (childMaster?.pins ?? c.symbolPins ?? []).find(
          (sp) => normNetName(sp.name) === normNetName(wp.id)
        );
        if (!pDef || pDef.role === 'out' || pDef.role === 'inout') {
          hasInternalDriver.add(nm);
        }
      }
    }
  }

  const outRe = /^(OUT|VOUT|IOUT|Y\d*|Q\d*|QB\d*|COUT|ZERO|CLK_OUT)/i;
  const sigLabels = comps
    .filter((c) => c.kind === 'net_label' && !isSupplyOrGround(c.name) && !/^N\d+$/i.test(normNetName(c.name)))
    .sort((a, b) => a.x - b.x || a.y - b.y);

  if (pins.length === 0) {
    // Fallback: no explicit port_in/port_out yet -> infer all named net_labels as pins
    for (const lbl of sigLabels) {
      const nm = normNetName(lbl.name);
      if (outRe.test(nm)) addPin(nm, 'right', 'out');
      else addPin(nm, 'left', 'in');
    }
  } else {
    // Mixed ports + net_labels: expose named labels that are clearly external taps
    // (only 1 device pin attached, OR gate-only / undriven inputs like VBIAS / CLK / EN)
    for (const lbl of sigLabels) {
      const nm = normNetName(lbl.name);
      if (!nm || seen.has(nm)) continue;
      const touches = devTouchCount.get(nm) ?? 0;
      const isExternalTap = touches <= 1 || !hasInternalDriver.has(nm);
      if (isExternalTap) {
        if (outRe.test(nm)) addPin(nm, 'right', 'out');
        else addPin(nm, 'left', 'in');
      }
    }
  }

  const usesVdd =
    explicitVdd ||
    conn.distinctNets.includes('VDD') ||
    comps.some((c) => {
      if (c.kind === 'vdd') return true;
      if (c.kind === 'pmos' && normNetName(c.bulkNet || 'VDD') === 'VDD') return true;
      if ((c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out') && normNetName(c.name) === 'VDD') {
        return true;
      }
      if (c.kind === 'subcell') {
        const childPins = (c.subcellId ? subcells?.[c.subcellId]?.pins : undefined) ?? c.symbolPins ?? [];
        if (childPins.some((p) => normNetName(p.name) === 'VDD')) {
          const vddWp = getWorldPins(c, subcells).find((wp) => normNetName(wp.id) === 'VDD');
          const wired = vddWp ? normNetName(conn.nodeNetMap.get(ptKey(vddWp.x, vddWp.y)) || '') : '';
          return !wired || wired === 'VDD' || /^N\d+$/i.test(wired);
        }
      }
      return false;
    });

  const usesGnd =
    explicitGnd ||
    conn.distinctNets.includes('GND') ||
    comps.some((c) => {
      if (c.kind === 'gnd') return true;
      if (c.kind === 'nmos' && normNetName(c.bulkNet || 'GND') === 'GND') return true;
      if ((c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out') && normNetName(c.name) === 'GND') {
        return true;
      }
      if (c.kind === 'subcell') {
        const childPins = (c.subcellId ? subcells?.[c.subcellId]?.pins : undefined) ?? c.symbolPins ?? [];
        if (childPins.some((p) => normNetName(p.name) === 'GND')) {
          const gndWp = getWorldPins(c, subcells).find((wp) => normNetName(wp.id) === 'GND');
          const wired = gndWp ? normNetName(conn.nodeNetMap.get(ptKey(gndWp.x, gndWp.y)) || '') : '';
          return !wired || wired === 'GND' || /^N\d+$/i.test(wired);
        }
      }
      return false;
    });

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
  overrideMeta?: {
    name?: string;
    symbolStyle?: SymbolStyle;
    accentColor?: string;
    description?: string;
    customPins?: SubcellPinDef[];
  }
): {
  nextTopComps: SchematicComp[];
  nextSubcells: SchematicSubcellLibrary;
} {
  const existing = subcells[masterId];
  if (!existing) {
    return { nextTopComps: topComps, nextSubcells: subcells };
  }
  const nextPins =
    overrideMeta?.customPins && overrideMeta.customPins.length > 0
      ? overrideMeta.customPins.map((p) => ({ ...p, name: normNetName(p.name) })).filter((p) => Boolean(p.name))
      : inferSubcellPinsFromSchematic(nextMasterComps, nextMasterWires, subcells, existing.pins);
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
  opts?: {
    symbolStyle?: SymbolStyle;
    accentColor?: string;
    description?: string;
    id?: string;
    customPins?: SubcellPinDef[];
  }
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
  const pins =
    opts?.customPins && opts.customPins.length > 0
      ? opts.customPins.map((p) => ({ ...p, name: normNetName(p.name) })).filter((p) => Boolean(p.name))
      : inferSubcellPinsFromSchematic(clonedComps, clonedWires, existingLib);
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
 * Re-attaches parent wires and directly anchored pin markers (`vdd`, `gnd`, `port_in`, `port_out`, `net_label`)
 * whenever editing a subcell master shifts one or more pin terminal coordinates on parent instances!
 */
export function reattachParentSheetAfterMasterSync(
  prevParentComps: SchematicComp[],
  nextParentComps: SchematicComp[],
  parentWires: SchematicWire[],
  prevSubcells: SchematicSubcellLibrary,
  nextSubcells: SchematicSubcellLibrary
): { comps: SchematicComp[]; wires: SchematicWire[] } {
  const movedPins = new Map<string, { oldX: number; oldY: number; newX: number; newY: number }>();

  // Record every stationary component pin key so we never detach wires shared with another device
  const stationaryPinKeys = new Set<string>();
  const movedSubcellIds = new Set<string>();

  for (const nc of nextParentComps) {
    if (nc.kind !== 'subcell') continue;
    const pc = prevParentComps.find((c) => c.id === nc.id);
    if (!pc) continue;
    const oldWps = getWorldPins(pc, prevSubcells);
    const newWps = getWorldPins(nc, nextSubcells);
    let anyMoved = false;
    for (const ow of oldWps) {
      const nw = newWps.find((p) => normNetName(p.id) === normNetName(ow.id));
      if (nw && (nw.x !== ow.x || nw.y !== ow.y)) {
        movedPins.set(ptKey(ow.x, ow.y), { oldX: ow.x, oldY: ow.y, newX: nw.x, newY: nw.y });
        anyMoved = true;
      }
    }
    if (anyMoved) movedSubcellIds.add(nc.id);
  }

  if (movedPins.size === 0) {
    return { comps: nextParentComps, wires: parentWires };
  }

  for (const c of nextParentComps) {
    if (movedSubcellIds.has(c.id)) continue;
    if (['vdd', 'gnd', 'port_in', 'port_out', 'net_label'].includes(c.kind)) continue;
    for (const wp of getWorldPins(c, nextSubcells)) {
      stationaryPinKeys.add(ptKey(wp.x, wp.y));
    }
  }

  // Translate directly-attached 1-pin markers (VDD/GND/Ports/Labels) whose pin sat on a moved subcell pin
  const adjustedComps = nextParentComps.map((c) => {
    if (!['vdd', 'gnd', 'port_in', 'port_out', 'net_label'].includes(c.kind)) return c;
    const wp = getWorldPins(c, nextSubcells)[0];
    if (!wp) return c;
    const pk = ptKey(wp.x, wp.y);
    const mv = movedPins.get(pk);
    if (!mv || stationaryPinKeys.has(pk)) return c;
    return {
      ...c,
      x: c.x + (mv.newX - mv.oldX),
      y: c.y + (mv.newY - mv.oldY),
    };
  });

  // Stretch parent wire endpoints cleanly to follow moved pins orthogonally!
  const adjustedWires = parentWires.map((w) => {
    if (w.points.length < 2) return w;
    const pts = w.points.map((p) => ({ ...p }));
    const firstKey = ptKey(pts[0].x, pts[0].y);
    const firstMv = movedPins.get(firstKey);
    if (firstMv && !stationaryPinKeys.has(firstKey)) {
      const nextPt = pts[1];
      const isHoriz = pts[0].y === nextPt.y;
      const isVert = pts[0].x === nextPt.x;
      if (isHoriz && firstMv.newY === firstMv.oldY) {
        pts[0] = { x: firstMv.newX, y: firstMv.newY };
      } else if (isVert && firstMv.newX === firstMv.oldX) {
        pts[0] = { x: firstMv.newX, y: firstMv.newY };
      } else if (firstMv.newX === firstMv.oldX || firstMv.newY === firstMv.oldY) {
        pts.unshift({ x: firstMv.newX, y: firstMv.newY });
      } else {
        pts.unshift({ x: firstMv.newX, y: firstMv.newY }, { x: firstMv.newX, y: firstMv.oldY });
      }
    }
    const lastIdx = pts.length - 1;
    const lastKey = ptKey(pts[lastIdx].x, pts[lastIdx].y);
    const lastMv = movedPins.get(lastKey);
    if (lastMv && !stationaryPinKeys.has(lastKey)) {
      const prevPt = pts[lastIdx - 1];
      const isHoriz = pts[lastIdx].y === prevPt.y;
      const isVert = pts[lastIdx].x === prevPt.x;
      if (isHoriz && lastMv.newY === lastMv.oldY) {
        pts[lastIdx] = { x: lastMv.newX, y: lastMv.newY };
      } else if (isVert && lastMv.newX === lastMv.oldX) {
        pts[lastIdx] = { x: lastMv.newX, y: lastMv.newY };
      } else if (lastMv.newX === lastMv.oldX || lastMv.newY === lastMv.oldY) {
        pts.push({ x: lastMv.newX, y: lastMv.newY });
      } else {
        pts.push({ x: lastMv.newX, y: lastMv.oldY }, { x: lastMv.newX, y: lastMv.newY });
      }
    }
    return { ...w, points: pts };
  });

  return { comps: adjustedComps, wires: adjustedWires };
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
 * Previews the exact external pins that `extractSelectionIntoSubcell` will infer for a given selection
 * (used by the Create Subcell modal so designers can inspect & customize pins BEFORE creating the block!).
 */
export function previewSelectionSubcellPins(
  selectedIds: string[],
  comps: SchematicComp[],
  wires: SchematicWire[],
  subcells: SchematicSubcellLibrary
): SubcellPinDef[] {
  const selSet = new Set(selectedIds);
  const selDevices = comps.filter(
    (c) =>
      selSet.has(c.id) &&
      ['pmos', 'nmos', 'res', 'cap', 'subcell', 'vdc', 'vpulse'].includes(c.kind)
  );
  if (selDevices.length === 0) return [];

  const conn = extractSheetConnectivity(comps, wires, subcells);
  const unselectedComps = comps.filter((c) => !selSet.has(c.id));
  const selAuxComps = comps.filter(
    (c) =>
      selSet.has(c.id) &&
      ['port_in', 'port_out', 'vdd', 'gnd', 'net_label'].includes(c.kind)
  );

  // Preserve explicit port_in/port_out roles across the entire sheet (whether marquee-selected or not!)
  const sheetPortRole = new Map<string, 'in' | 'out'>();
  const selectedExplicitPortNets = new Set<string>();
  for (const c of comps) {
    if (c.kind === 'port_in') {
      const nm = normNetName(c.name);
      if (nm) sheetPortRole.set(nm, 'in');
      if (selSet.has(c.id) && nm) selectedExplicitPortNets.add(nm);
    } else if (c.kind === 'port_out') {
      const nm = normNetName(c.name);
      if (nm) sheetPortRole.set(nm, 'out');
      if (selSet.has(c.id) && nm) selectedExplicitPortNets.add(nm);
    } else if ((c.kind === 'vdd' || c.kind === 'gnd') && selSet.has(c.id)) {
      selectedExplicitPortNets.add(c.kind === 'vdd' ? 'VDD' : 'GND');
    }
  }

  const outerNets = new Set<string>(selectedExplicitPortNets);
  for (const c of unselectedComps) {
    for (const wp of getWorldPins(c, subcells)) {
      const n = conn.nodeNetMap.get(ptKey(wp.x, wp.y));
      if (n) outerNets.add(normNetName(n));
    }
  }

  const selNetCounts = new Map<string, number>();
  const selGateOnlyNets = new Set<string>();
  const selChannelNets = new Set<string>();
  let hasVdd = false;
  let hasGnd = false;

  for (const c of selDevices) {
    if (c.kind === 'pmos') {
      const bn = normNetName(c.bulkNet || 'VDD');
      if (bn === 'VDD') hasVdd = true;
      else if (bn === 'GND') hasGnd = true;
      else if (bn && outerNets.has(bn)) selNetCounts.set(bn, (selNetCounts.get(bn) ?? 0) + 1);
    } else if (c.kind === 'nmos') {
      const bn = normNetName(c.bulkNet || 'GND');
      if (bn === 'GND') hasGnd = true;
      else if (bn === 'VDD') hasVdd = true;
      else if (bn && outerNets.has(bn)) selNetCounts.set(bn, (selNetCounts.get(bn) ?? 0) + 1);
    }
    for (const wp of getWorldPins(c, subcells)) {
      const n = normNetName(conn.nodeNetMap.get(ptKey(wp.x, wp.y)) || '');
      if (!n) continue;
      if (n === 'VDD') hasVdd = true;
      else if (n === 'GND') hasGnd = true;
      selNetCounts.set(n, (selNetCounts.get(n) ?? 0) + 1);
      if (c.kind === 'pmos' || c.kind === 'nmos') {
        if (wp.id === 'G') selGateOnlyNets.add(n);
        else selChannelNets.add(n);
      } else if (c.kind === 'res' || c.kind === 'cap' || c.kind === 'vdc' || c.kind === 'vpulse') {
        selChannelNets.add(n);
      } else if (c.kind === 'subcell') {
        const master = c.subcellId ? subcells[c.subcellId] : undefined;
        const pDef = (master?.pins ?? c.symbolPins ?? []).find((p) => normNetName(p.name) === normNetName(wp.id));
        if (pDef?.role === 'out' || pDef?.role === 'inout') selChannelNets.add(n);
        else if (pDef?.role === 'in') selGateOnlyNets.add(n);
      }
    }
  }

  // Also check selected named net_labels on gate-only / external nets
  const selNamedLabelNets = new Set(
    selAuxComps
      .filter((c) => c.kind === 'net_label' && !isSupplyOrGround(c.name) && !/^N\d+$/i.test(normNetName(c.name)))
      .map((c) => normNetName(c.name))
  );

  const inPins: SubcellPinDef[] = [];
  const outPins: SubcellPinDef[] = [];
  const seen = new Set<string>();

  for (const [net, count] of selNetCounts.entries()) {
    if (!net || net === 'NC' || isSupplyOrGround(net) || seen.has(net)) continue;
    const isUndrivenNamedLabel = selNamedLabelNets.has(net) && !selChannelNets.has(net);
    const isBoundary = outerNets.has(net) || count === 1 || isUndrivenNamedLabel;
    if (!isBoundary) continue;
    seen.add(net);
    const explicitRole = sheetPortRole.get(net);
    const isOut =
      explicitRole === 'out'
        ? true
        : explicitRole === 'in'
        ? false
        : /^(OUT|VOUT|IOUT|Y\d*|Q\d*|QB\d*|COUT)/i.test(net) ||
          (selChannelNets.has(net) && !selGateOnlyNets.has(net));
    if (isOut) outPins.push({ name: net, side: 'right', role: 'out' });
    else inPins.push({ name: net, side: 'left', role: 'in' });
  }

  const out: SubcellPinDef[] = [...inPins, ...outPins];
  if (hasVdd) out.push({ name: 'VDD', side: 'top', role: 'power' });
  if (hasGnd) out.push({ name: 'GND', side: 'bottom', role: 'ground' });
  return out;
}

/**
 * Extracts a selected subset of components into a brand-new reusable Subcell Block,
 * replacing the selection on the parent sheet with an instantiated `subcell` symbol wired to the exact same boundary nets!
 * Safely handles marquee selections that sweep up `port_in` / `port_out` / `vdd` / `gnd` / `net_label` symbols
 * without EVER dropping boundary pins or stripping parent-sheet I/O ports!
 */
export function extractSelectionIntoSubcell(
  newCellName: string,
  selectedIds: string[],
  comps: SchematicComp[],
  wires: SchematicWire[],
  subcells: SchematicSubcellLibrary,
  opts?: {
    symbolStyle?: SymbolStyle;
    accentColor?: string;
    description?: string;
    customPins?: SubcellPinDef[];
  }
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
  const selAuxComps = comps.filter(
    (c) =>
      selSet.has(c.id) &&
      ['port_in', 'port_out', 'vdd', 'gnd', 'net_label'].includes(c.kind)
  );

  // Track ALL explicit port roles across the sheet, and specifically which port_in/port_out
  // were swept up inside the user's marquee selection so we preserve them both inside AND on parent!
  const sheetPortRole = new Map<string, 'in' | 'out'>();
  const selectedPortKinds = new Map<string, 'port_in' | 'port_out'>();
  const selectedExplicitPortNets = new Set<string>();
  for (const c of comps) {
    if (c.kind === 'port_in') {
      const nm = normNetName(c.name);
      if (nm) {
        sheetPortRole.set(nm, 'in');
        if (selSet.has(c.id)) {
          selectedExplicitPortNets.add(nm);
          selectedPortKinds.set(nm, 'port_in');
        }
      }
    } else if (c.kind === 'port_out') {
      const nm = normNetName(c.name);
      if (nm) {
        sheetPortRole.set(nm, 'out');
        if (selSet.has(c.id)) {
          selectedExplicitPortNets.add(nm);
          selectedPortKinds.set(nm, 'port_out');
        }
      }
    } else if ((c.kind === 'vdd' || c.kind === 'gnd') && selSet.has(c.id)) {
      selectedExplicitPortNets.add(c.kind === 'vdd' ? 'VDD' : 'GND');
    }
  }

  const unselectedExplicitPortNets = new Set<string>();
  for (const c of unselectedComps) {
    if (c.kind === 'port_in' || c.kind === 'port_out') {
      const nm = normNetName(c.name);
      if (nm) unselectedExplicitPortNets.add(nm);
    }
  }

  // Discover all electrical nets touching unselected components PLUS marquee-selected explicit ports!
  const outerNets = new Set<string>(selectedExplicitPortNets);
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
  let innerHasVdd = false;
  let innerHasGnd = false;

  for (const c of selDevices) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y);
    maxY = Math.max(maxY, c.y);
    if (c.kind === 'pmos') {
      const bn = normNetName(c.bulkNet || 'VDD');
      if (bn === 'VDD') innerHasVdd = true;
      else if (bn === 'GND') innerHasGnd = true;
    } else if (c.kind === 'nmos') {
      const bn = normNetName(c.bulkNet || 'GND');
      if (bn === 'GND') innerHasGnd = true;
      else if (bn === 'VDD') innerHasVdd = true;
    }
    for (const wp of getWorldPins(c, subcells)) {
      const n = normNetName(conn.nodeNetMap.get(ptKey(wp.x, wp.y)) || '');
      if (!n) continue;
      selNetCounts.set(n, (selNetCounts.get(n) ?? 0) + 1);
      if (c.kind === 'pmos' || c.kind === 'nmos') {
        if (wp.id === 'G') selGateOnlyNets.add(n);
        else selChannelNets.add(n);
      } else if (c.kind === 'res' || c.kind === 'cap' || c.kind === 'vdc' || c.kind === 'vpulse') {
        selChannelNets.add(n);
      } else if (c.kind === 'subcell') {
        const master = c.subcellId ? subcells[c.subcellId] : undefined;
        const pDef = (master?.pins ?? c.symbolPins ?? []).find((p) => normNetName(p.name) === normNetName(wp.id));
        if (pDef?.role === 'out' || pDef?.role === 'inout') selChannelNets.add(n);
        else if (pDef?.role === 'in') selGateOnlyNets.add(n);
      }
    }
  }

  const selNamedLabelNets = new Set(
    selAuxComps
      .filter((c) => c.kind === 'net_label' && !isSupplyOrGround(c.name) && !/^N\d+$/i.test(normNetName(c.name)))
      .map((c) => normNetName(c.name))
  );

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
  if (innerHasVdd) boundaryPinNets.set('VDD', 'VDD');
  if (innerHasGnd) boundaryPinNets.set('GND', 'GND');

  // If customPins were explicitly provided by user, use their exact names & roles
  const customPinSet = opts?.customPins
    ? new Map(opts.customPins.map((p) => [normNetName(p.name), p]))
    : null;

  let pSeq = 1;
  let inMinX = Infinity, inMaxX = -Infinity, inMinY = Infinity, inMaxY = -Infinity;
  const placedInnerLabelPts = new Set<string>();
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
      const isUndrivenNamedLabel = selNamedLabelNets.has(net) && !selChannelNets.has(net);
      const isBoundary = customPinSet
        ? customPinSet.has(net)
        : outerNets.has(net) || (selNetCounts.get(net) ?? 0) === 1 || isUndrivenNamedLabel;
      // Label every distinct pin point once so connectivity is 100% preserved with zero stacked labels!
      const pinPtK = ptKey(np.x, np.y);
      if (!placedInnerLabelPts.has(pinPtK)) {
        placedInnerLabelPts.add(pinPtK);
        innerComps.push({
          id: `${uid}_nl_${pSeq++}`,
          kind: 'net_label',
          name: net,
          x: np.x,
          y: np.y,
          rot90: 0,
          flipX: false,
        });
      }
      if (net === 'VDD') {
        boundaryPinNets.set('VDD', 'VDD');
        innerHasVdd = true;
      } else if (net === 'GND') {
        boundaryPinNets.set('GND', 'GND');
        innerHasGnd = true;
      } else if (isBoundary && !boundaryPinNets.has(net)) {
        boundaryPinNets.set(net, net);
        const customDef = customPinSet?.get(net);
        const explicitRole = sheetPortRole.get(net);
        const isOut = customDef
          ? customDef.side === 'right' || customDef.role === 'out'
          : explicitRole === 'out'
          ? true
          : explicitRole === 'in'
          ? false
          : /^(OUT|VOUT|IOUT|Y\d*|Q\d*|QB\d*|COUT)/i.test(net) ||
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
  // plus any wire whose BOTH endpoints sat exclusively on removed components!
  const removedPinKeys = new Set<string>();
  for (const c of [...selDevices, ...selAuxComps]) {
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
    // Also drop dangling stubs that no longer touch ANY kept component pin
    if (unselectedComps.length === 0) return false;
    return true;
  });

  // Preserve exact boundary net names on ANY unselected component pin whose net was shared with the extracted block!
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

  // Attach parent-side rails, restored port_in/port_out flags (if swept up in marquee!), or net_labels!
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
      const restoredPortKind =
        !unselectedExplicitPortNets.has(parentNet) ? selectedPortKinds.get(parentNet) : undefined;
      if (restoredPortKind === 'port_in' && gp.side === 'left') {
        attachWires.push({ id: `${uid}_pw_${idx}`, points: [{ x: px - 40, y: py }, { x: px, y: py }] });
        attachComps.push({ id: `${uid}_ppi_${idx}`, kind: 'port_in', name: parentNet, x: px - 80, y: py, rot90: 0, flipX: false });
      } else if (restoredPortKind === 'port_out' && gp.side === 'right') {
        attachWires.push({ id: `${uid}_pw_${idx}`, points: [{ x: px, y: py }, { x: px + 40, y: py }] });
        attachComps.push({ id: `${uid}_ppo_${idx}`, kind: 'port_out', name: parentNet, x: px + 80, y: py, rot90: 0, flipX: false });
      } else {
        const dx = gp.side === 'left' ? -40 : gp.side === 'right' ? 40 : 0;
        const dy = gp.side === 'top' ? -40 : gp.side === 'bottom' ? 40 : 0;
        attachWires.push({ id: `${uid}_pw_${idx}`, points: [{ x: px, y: py }, { x: px + dx, y: py + dy }] });
        attachComps.push({ id: `${uid}_pl_${idx}`, kind: 'net_label', name: parentNet, x: px + dx, y: py + dy, rot90: 0, flipX: false });
      }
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
        const bN = normNetName(c.bulkNet || (c.kind === 'pmos' ? 'VDD' : 'GND')) || (c.kind === 'pmos' ? 'VDD' : 'GND');
        const wL = Math.max(2, Math.round(c.wLambda ?? (c.kind === 'pmos' ? 8 : 6)));
        const lL = Math.max(2, Math.round(c.lLambda ?? 2));
        const m = Math.max(1, Math.round(c.mult ?? 1));
        const cleanName = (c.name || `M${mosCount}`).replace(/[^A-Za-z0-9_]/g, '') || `M${mosCount}`;
        const mId = cleanName.toUpperCase().startsWith('M') ? cleanName : `M${cleanName}`;
        checkUnique(mId);
        const modelToken = (c.pdkModel || '').trim() || c.kind.toUpperCase();
        lines.push(
          `${mId} ${dN} ${gN} ${sN} ${bN} ${modelToken} W=${wL} L=${lL}${m > 1 ? ` M=${m}` : ''}`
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
        const modelToken = (c.pdkModel || '').trim() || c.kind.toUpperCase();
        flatLines.push(
          `${mId} ${dN} ${gN} ${sN} ${bN} ${modelToken} W=${wL} L=${lL}${m > 1 ? ` M=${m}` : ''}`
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
 *   - Recursively converts multi-level Layout `CellDefinition` masters into enterable `SchematicSubcellDef`s
 *     (supporting 1-level, 2-level, 3+ level nested SREFs!)
 *   - Places each `CellInstance` (including AREF tiles!) as a crisp `subcell` block (`U1`, `U2`...)
 *     with exact pin-to-net connections resolved directly from top-level physical extraction!
 *   - Guarantees 100% pin parity even for colon-prefixed layout labels or wire-connected internal nets!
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
  const cellIdToLocalMosCenters = new Map<string, Array<{ cx: number; cy: number }>>();

  // Precompute which top-level layout nets touch geometry OUTSIDE a given instance (external wiring!),
  // so we know for certain whether an internal net inside a `Make Subcell` master is tapped externally!
  const topNetObjByName = new Map<string, ExtractionResult['nets'][number]>();
  for (const n of topExtraction.nets) {
    topNetObjByName.set(normNetName(n.name), n);
  }
  const cellBoundsCache = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
  const getLocalBounds = (cid: string) => {
    let b = cellBoundsCache.get(cid);
    if (!b) {
      const def = cellLibrary[cid];
      b = def ? computeCellLocalBounds(def, cellLibrary) : { x1: 0, y1: 0, x2: 0, y2: 0 };
      cellBoundsCache.set(cid, b);
    }
    return b;
  };
  const normTopBoxes = topBoxes.map((b) => ({
    layer: b.layer,
    x1: Math.min(b.x1, b.x2),
    y1: Math.min(b.y1, b.y2),
    x2: Math.max(b.x1, b.x2),
    y2: Math.max(b.y1, b.y2),
  }));
  const findExternalWorldNetForLocalPoint = (
    cid: string,
    localX: number,
    localY: number,
    layer: LayerId
  ): { isExternal: boolean; worldNet: string | null } => {
    const instsOfCell = instances.filter((i) => i.cellId === cid);
    const localB = getLocalBounds(cid);
    for (const inst of instsOfCell) {
      const cols = Math.max(1, inst.cols ?? 1);
      const rows = Math.max(1, inst.rows ?? 1);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const xf = buildInstanceTransform(inst, c, r);
          const wPt = transformPoint(localX, localY, xf);
          const resolved = findLayoutNetAtWorldPoint(wPt.x, wPt.y, layer, topExtraction);
          if (!resolved) continue;
          const myPrefix = `${normNetName(cols * rows > 1 ? `${inst.name}_${c}_${r}` : inst.name)}:`;
          const isAnonNet = /^N\d+$/i.test(resolved);
          // Net explicitly labeled at top-level (no colon, non-anonymous) or merged into another
          // instance's net -> definitely external! Anonymous internal nets (`N1..N42`) must pass
          // the physical tile-bounds / top-box overlap check below so internal nets never leak as pins.
          if (!isAnonNet && (!resolved.includes(':') || !resolved.startsWith(myPrefix))) {
            return { isExternal: true, worldNet: resolved };
          }
          const netObj = topNetObjByName.get(resolved);
          if (netObj) {
            const tileB = transformRect(localB, xf);
            for (const t of netObj.tiles) {
              if (t.layer === 'nwell') continue;
              // Tile extends physically outside this instance's bounding box -> external wiring!
              if (
                t.x1 < tileB.x1 - 0.1 ||
                t.x2 > tileB.x2 + 0.1 ||
                t.y1 < tileB.y1 - 0.1 ||
                t.y2 > tileB.y2 + 0.1
              ) {
                return { isExternal: true, worldNet: resolved };
              }
              // Tile directly overlaps a top-level loose box on the same conducting layer!
              for (const tb of normTopBoxes) {
                if (
                  tb.layer === t.layer &&
                  Math.min(t.x2, tb.x2) > Math.max(t.x1, tb.x1) - 0.05 &&
                  Math.min(t.y2, tb.y2) > Math.max(t.y1, tb.y1) - 0.05
                ) {
                  return { isExternal: true, worldNet: resolved };
                }
              }
            }
          }
        }
      }
    }
    return { isExternal: false, worldNet: null };
  };
  const isLocalPointExternallyConnected = (
    cid: string,
    localX: number,
    localY: number,
    layer: LayerId
  ): boolean => findExternalWorldNetForLocalPoint(cid, localX, localY, layer).isExternal;

  const inferStyleFromName = (name: string): SymbolStyle =>
    /INV/i.test(name)
      ? 'inv'
      : /NAND/i.test(name)
      ? 'nand'
      : /NOR/i.test(name)
      ? 'nor'
      : /OTA|OPAMP|MILLER/i.test(name)
      ? 'opamp'
      : /BUF|STAGE/i.test(name)
      ? 'buf'
      : 'ic_block';

  // Recursively convert any Layout CellDefinition into a SchematicSubcellDef + local pin anchor list!
  const convertCellDef = (cid: string, visiting: Set<string>): SchematicSubcellDef | null => {
    if (cellIdToSubDef.has(cid)) return cellIdToSubDef.get(cid)!;
    if (visiting.has(cid)) return null;
    const def = cellLibrary[cid];
    if (!def) return null;
    // Keep single-device primitive PCells (single MOSFET, single R/C, guard ring, tap) as flat
    // schematic primitives rather than boxy subcircuit blocks!
    if (
      def.pcellParams &&
      (def.pcellParams.kind === 'mosfet' ||
        def.pcellParams.kind === 'poly_res' ||
        def.pcellParams.kind === 'mim_cap' ||
        def.pcellParams.kind === 'mom_cap' ||
        def.pcellParams.kind === 'guard_ring' ||
        def.pcellParams.kind === 'substrate_tap')
    ) {
      return null;
    }

    const nextVis = new Set(visiting);
    nextVis.add(cid);

    const subFlat = flattenHierarchy(def.boxes, def.labels, def.instances ?? [], cellLibrary);
    const subExt = extractLayout(subFlat.boxes, subFlat.labels, tech, 'en');
    const subMosCount = subExt.mosfets.length;
    const subPasCount = subExt.passives?.length ?? 0;

    // Promote to hierarchical block when it has >= 1 MOSFET OR >= 2 passives
    if (subMosCount + subPasCount < 2 && subMosCount < 1) return null;
    if (subMosCount === 0 && subPasCount <= 1) return null;

    const childInstances = def.instances ?? [];
    let innerComps: SchematicComp[];
    let innerWires: SchematicWire[];

    // Check if this master itself contains nested multi-device child SREFs (multi-level hierarchy!)
    const nestedPromoted = childInstances.filter((ci) => {
      const cDef = convertCellDef(ci.cellId, nextVis);
      return Boolean(cDef);
    });

    // For partial `Make Subcell` cuts where full-width VDD/GND rails or boundary wires stayed outside
    // `def.boxes`, resolve anonymous internal nets (`n1`, `n5`, floating bulk `n3`) physically against
    // `topExtraction` BEFORE building the internal schematic so supply rails & boundary nets never drift!
    const anonNetRename = new Map<string, string>();
    const anonNetAnchors = new Map<string, { x: number; y: number; layer: LayerId }>();
    const existingSubNamedNets = new Set(
      subExt.nets.map((n) => normNetName(n.name)).filter((nm) => nm && !/^N\d+$/i.test(nm))
    );
    const instsOfCell = instances.filter((i) => i.cellId === cid);
    if (instsOfCell.length > 0) {
      for (const sNet of subExt.nets) {
        const sName = normNetName(sNet.name);
        if (!sName || !/^N\d+$/i.test(sName) || sNet.tiles.length === 0) continue;
        const probeTile =
          sNet.tiles.find((t) => t.layer === 'metal2' || t.layer === 'metal1' || t.layer === 'metal3') ??
          sNet.tiles.find((t) => t.layer === 'poly') ??
          sNet.tiles.find((t) => t.layer === 'ndiff' || t.layer === 'pdiff') ??
          sNet.tiles.find((t) => t.layer === 'ntap' || t.layer === 'ptap') ??
          sNet.tiles[0];
        if (!probeTile) continue;
        const px = Math.round((probeTile.x1 + probeTile.x2) / 2);
        const py = Math.round((probeTile.y1 + probeTile.y2) / 2);
        const worldHits: string[] = [];
        for (const inst of instsOfCell) {
          const cols = Math.max(1, inst.cols ?? 1);
          const rows = Math.max(1, inst.rows ?? 1);
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const wPt = transformPoint(px, py, buildInstanceTransform(inst, c, r));
              const wNet = findLayoutNetAtWorldPoint(wPt.x, wPt.y, probeTile.layer, topExtraction);
              if (wNet) worldHits.push(wNet);
            }
          }
        }
        if (worldHits.length > 0 && worldHits.every((w) => w === 'VDD')) {
          anonNetRename.set(sName, 'VDD');
          if (!anonNetAnchors.has('VDD')) anonNetAnchors.set('VDD', { x: px, y: py, layer: probeTile.layer });
        } else if (worldHits.length > 0 && worldHits.every((w) => w === 'GND')) {
          anonNetRename.set(sName, 'GND');
          if (!anonNetAnchors.has('GND')) anonNetAnchors.set('GND', { x: px, y: py, layer: probeTile.layer });
        } else if (
          worldHits.length === 1 &&
          !worldHits[0].includes(':') &&
          !/^N\d+$/i.test(worldHits[0]) &&
          !existingSubNamedNets.has(worldHits[0])
        ) {
          anonNetRename.set(sName, worldHits[0]);
          existingSubNamedNets.add(worldHits[0]);
          anonNetAnchors.set(worldHits[0], { x: px, y: py, layer: probeTile.layer });
        } else {
          anonNetAnchors.set(sName, { x: px, y: py, layer: probeTile.layer });
        }
      }
    }

    const firstInstXf = instsOfCell.length > 0 ? buildInstanceTransform(instsOfCell[0], 0, 0) : null;
    const mapAnon = (raw: string): string => {
      const k = normNetName(raw);
      return anonNetRename.get(k) ?? raw;
    };
    const enrichedSubMosfets: ExtractedMosfet[] = subExt.mosfets.map((m) => {
      let bulk = mapAnon(m.bulkNet);
      if ((!bulk || /^n\d+$/i.test(bulk.trim())) && firstInstXf) {
        const lcx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
        const lcy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
        const wPt = transformPoint(lcx, lcy, firstInstXf);
        const topMatch = topExtraction.mosfets.find((tm) => {
          const tcx = (tm.channelBbox.x1 + tm.channelBbox.x2) / 2;
          const tcy = (tm.channelBbox.y1 + tm.channelBbox.y2) / 2;
          return Math.abs(tcx - wPt.x) <= 0.6 && Math.abs(tcy - wPt.y) <= 0.6;
        });
        if (topMatch && isSupplyOrGround(topMatch.bulkNet)) {
          bulk = normNetName(topMatch.bulkNet);
        }
      }
      return {
        ...m,
        drainNet: mapAnon(m.drainNet),
        gateNet: mapAnon(m.gateNet),
        sourceNet: mapAnon(m.sourceNet),
        bulkNet: bulk,
      };
    });
    const enrichedSubPassives: ExtractedPassive[] = (subExt.passives ?? []).map((p) => ({
      ...p,
      netA: mapAnon(p.netA),
      netB: mapAnon(p.netB),
    }));

    if (nestedPromoted.length > 0) {
      const nestedRes = buildHierarchicalSchematicFromLayoutSrefs(
        def.boxes,
        def.labels,
        childInstances,
        cellLibrary,
        subExt,
        tech,
        nextSubcells
      );
      Object.assign(nextSubcells, nestedRes.subcells);
      innerComps = nestedRes.comps;
      innerWires = nestedRes.wires;
    } else {
      const innerSnap = buildCleanSchematicFromMosfets(enrichedSubMosfets, enrichedSubPassives);
      innerComps = innerSnap.comps;
      innerWires = innerSnap.wires;
    }

    const innerConn = extractSheetConnectivity(innerComps, innerWires, nextSubcells);
    const inferredStyle = inferStyleFromName(def.name);

    // Analyze which internal nets are driven AND consumed purely inside this master (like N_INT_1 / U1_NSER
    // left over when a user runs `Make Subcell` on a full SDL/RTL circuit!) so we don't pollute external pins!
    const innerDriven = new Set<string>();
    const innerConsumed = new Set<string>();
    const innerDevDeg = new Map<string, number>();
    for (const c of innerComps) {
      if (!['pmos', 'nmos', 'res', 'cap', 'subcell'].includes(c.kind)) continue;
      for (const wp of getWorldPins(c, nextSubcells)) {
        const nm = normNetName(innerConn.nodeNetMap.get(ptKey(wp.x, wp.y)) || '');
        if (!nm || nm === 'NC' || isSupplyOrGround(nm)) continue;
        innerDevDeg.set(nm, (innerDevDeg.get(nm) ?? 0) + 1);
        if (c.kind === 'pmos' || c.kind === 'nmos') {
          if (wp.id === 'G') innerConsumed.add(nm);
          else innerDriven.add(nm);
        } else if (c.kind === 'res' || c.kind === 'cap') {
          innerDriven.add(nm);
        } else if (c.kind === 'subcell') {
          const cm = c.subcellId ? nextSubcells[c.subcellId] : undefined;
          const pd = (cm?.pins ?? c.symbolPins ?? []).find((p) => normNetName(p.name) === normNetName(wp.id));
          if (pd?.role === 'in') innerConsumed.add(nm);
          else innerDriven.add(nm);
        }
      }
    }

    const existingPorts = new Set(
      innerComps
        .filter((c) => c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'vdd' || c.kind === 'gnd')
        .map((c) => (c.kind === 'vdd' ? 'VDD' : c.kind === 'gnd' ? 'GND' : normNetName(c.name)))
    );

    const isExplicitRtlMacro = Boolean(def.rtlMeta);
    const rtlDeclaredInputs = new Set(
      (def.rtlMeta?.primaryInputs ?? []).map((p) => normNetName(p)).filter(Boolean)
    );
    const rtlDeclaredOutputs = new Set(
      (def.rtlMeta?.primaryOutputs ?? []).map((p) => normNetName(p)).filter(Boolean)
    );
    const rtlDeclaredAll = new Set<string>([...rtlDeclaredInputs, ...rtlDeclaredOutputs]);

    // Collect local pin anchors from the master's OWN labels first, then fallback to flattened labels
    const candidateLabels = def.labels.length > 0 ? def.labels : subFlat.labels;
    const pinAnchors: Array<{ pinName: string; internalNet: string; x: number; y: number; layer: LayerId; promote: boolean }> = [];
    const seenPins = new Set<string>();
    for (const lbl of candidateLabels) {
      const rawStripped = lbl.text.includes(':') ? lbl.text.split(':').pop() || lbl.text : lbl.text;
      const pName = normNetName(rawStripped);
      if (!pName || seenPins.has(pName)) continue;
      if (isExplicitRtlMacro && !isSupplyOrGround(pName) && !rtlDeclaredAll.has(pName)) {
        continue;
      }
      const physNet = findLayoutNetAtWorldPoint(lbl.x, lbl.y, lbl.layer, subExt);
      const matchedInnerNet =
        innerConn.distinctNets.includes(pName)
          ? pName
          : physNet && innerConn.distinctNets.includes(physNet)
          ? physNet
          : isSupplyOrGround(pName)
          ? pName
          : null;
      if (!matchedInnerNet) continue;

      const isAlreadyPort = existingPorts.has(pName) || isSupplyOrGround(pName);
      const isExtWired = isLocalPointExternallyConnected(cid, lbl.x, lbl.y, lbl.layer);
      const deg = innerDevDeg.get(matchedInnerNet) ?? 0;
      const isInternalSeriesOrMid =
        !isAlreadyPort &&
        !isExtWired &&
        (innerDriven.has(matchedInnerNet) &&
          (innerConsumed.has(matchedInnerNet) || deg >= 2) &&
          !/^(IN|VIN|VIP|INN|INP|OUT|VOUT|IOUT|IREF|VBIAS|IBIAS|TAIL|SRC|A|B|C|D|Y|Z|CLK|EN|RST|BL|BLB|WL)\d*$/i.test(pName));
      // For pure intermediate nets (e.g. N_INT_1, N_INT_2, U1_NSER, U3_PSER, N1) that are NOT wired externally
      // and NOT already cell I/O ports, keep them internal!
      const isAutoInternal =
        !isExplicitRtlMacro &&
        !isAlreadyPort &&
        !isExtWired &&
        (/^(N_INT_|N\d+$|U\d+_|MID|INT)/i.test(pName) || isInternalSeriesOrMid);

      seenPins.add(pName);
      pinAnchors.push({
        pinName: pName,
        internalNet: matchedInnerNet,
        x: lbl.x,
        y: lbl.y,
        layer: lbl.layer,
        promote: isExplicitRtlMacro ? true : !isAutoInternal,
      });
    }

    // Also scan ALL extracted conducting nets inside `def` for unlabeled boundary wires that
    // physically connect to top-level / sibling geometry (crucial for partial `Make Subcell` cuts!).
    // Skip for explicit RTL Hard Macros whose exact module interface is already declared in `def.rtlMeta`.
    if (!isExplicitRtlMacro) {
      for (const sNet of subExt.nets) {
        const sName = normNetName(sNet.name);
        if (!sName || isSupplyOrGround(sName) || seenPins.has(sName)) continue;
        if (!innerConn.distinctNets.includes(sName)) continue;
        const probeTile =
          sNet.tiles.find((t) => t.layer === 'metal2' || t.layer === 'metal1' || t.layer === 'metal3') ??
          sNet.tiles.find((t) => t.layer === 'poly') ??
          sNet.tiles.find((t) => t.layer !== 'nwell');
        if (!probeTile) continue;
        const px = Math.round((probeTile.x1 + probeTile.x2) / 2);
        const py = Math.round((probeTile.y1 + probeTile.y2) / 2);
        const extProbe = findExternalWorldNetForLocalPoint(cid, px, py, probeTile.layer);
        if (!extProbe.isExternal) continue;
        const preferredClean =
          extProbe.worldNet && !extProbe.worldNet.includes(':') && !isSupplyOrGround(extProbe.worldNet)
            ? extProbe.worldNet
            : sName;
        const finalPinName = seenPins.has(preferredClean) || existingPorts.has(preferredClean) ? sName : preferredClean;
        seenPins.add(sName);
        seenPins.add(finalPinName);
        pinAnchors.push({
          pinName: finalPinName,
          internalNet: sName,
          x: px,
          y: py,
          layer: probeTile.layer,
          promote: true,
        });
      }
    }

    // Ensure EVERY promoted pin anchor appears as an explicit port/rail inside the schematic subcell master!
    const masterComps: SchematicComp[] = isExplicitRtlMacro
      ? innerComps.map((c) => {
          // Inside an RTL Hard Macro, any non-interface port_in/port_out stays an internal net_label
          if (c.kind === 'port_in' || c.kind === 'port_out') {
            const nm = normNetName(c.name);
            if (!isSupplyOrGround(nm) && !rtlDeclaredAll.has(nm)) {
              return { ...c, kind: 'net_label' as const };
            }
          }
          return c;
        })
      : [...innerComps];
    const masterWires: SchematicWire[] = [...innerWires];
    if (isExplicitRtlMacro) {
      existingPorts.clear();
      for (const c of masterComps) {
        if (c.kind === 'port_in' || c.kind === 'port_out') existingPorts.add(normNetName(c.name));
        else if (c.kind === 'vdd') existingPorts.add('VDD');
        else if (c.kind === 'gnd') existingPorts.add('GND');
      }
    }
    let extraPortSeq = 1;
    let maxRightX = 600;
    let minLeftX = 80;
    let midY = 240;
    if (masterComps.length > 0) {
      minLeftX = Math.min(...masterComps.map((c) => c.x));
      maxRightX = Math.max(...masterComps.map((c) => c.x));
      midY = Math.round(((Math.min(...masterComps.map((c) => c.y)) + Math.max(...masterComps.map((c) => c.y))) / 2) / 20) * 20;
    }

    for (const pa of pinAnchors) {
      if (!pa.promote) continue;
      if (existingPorts.has(pa.pinName)) continue;
      if (pa.pinName === 'VDD' || pa.pinName === 'GND') continue;

      // 0. If `pa.internalNet` was already promoted as an anonymous `port_in`/`port_out` (e.g. N1 -> N_INT_1),
      // rename that existing port + any sibling `net_label`s in-place instead of duplicating!
      if (pa.pinName !== pa.internalNet && existingPorts.has(pa.internalNet)) {
        const portIdx = masterComps.findIndex(
          (c) =>
            (c.kind === 'port_in' || c.kind === 'port_out') &&
            normNetName(c.name) === pa.internalNet
        );
        if (portIdx >= 0) {
          masterComps[portIdx] = { ...masterComps[portIdx], name: pa.pinName };
          for (let mi = 0; mi < masterComps.length; mi++) {
            if (
              masterComps[mi].kind === 'net_label' &&
              normNetName(masterComps[mi].name) === pa.internalNet
            ) {
              masterComps[mi] = { ...masterComps[mi], name: pa.pinName };
            }
          }
          existingPorts.delete(pa.internalNet);
          existingPorts.add(pa.pinName);
          continue;
        }
      }

      // 1. Promote matching net_label (by pinName or internalNet) to port_in / port_out!
      const lblIdx = masterComps.findIndex(
        (c) =>
          c.kind === 'net_label' &&
          (normNetName(c.name) === pa.pinName || normNetName(c.name) === pa.internalNet)
      );
      const isOut = isExplicitRtlMacro
        ? rtlDeclaredOutputs.has(pa.pinName)
        : /^(OUT|VOUT|IOUT|Y\d*|Q\d*|QB\d*|COUT)/i.test(pa.pinName);
      if (lblIdx >= 0) {
        const old = masterComps[lblIdx];
        masterComps[lblIdx] = {
          ...old,
          name: pa.pinName,
          kind: isOut ? 'port_out' : 'port_in',
          x: old.x + (isOut ? 40 : -40),
          rot90: 0,
          flipX: false,
        };
        // If we renamed an anonymous internal net (e.g. N3 -> N_INT_1), rename any sibling net_labels too!
        if (pa.pinName !== pa.internalNet) {
          for (let mi = 0; mi < masterComps.length; mi++) {
            if (mi === lblIdx) continue;
            if (
              masterComps[mi].kind === 'net_label' &&
              normNetName(masterComps[mi].name) === pa.internalNet
            ) {
              masterComps[mi] = { ...masterComps[mi], name: pa.pinName };
            }
          }
        }
        existingPorts.add(pa.pinName);
      } else {
        // 2. Net was connected purely via wires without a net_label -> attach an explicit port flag!
        let netPt: { x: number; y: number } | null = null;
        for (const [k, nm] of innerConn.nodeNetMap.entries()) {
          if (nm === pa.internalNet || nm === pa.pinName) {
            const [sx, sy] = k.split(',').map(Number);
            netPt = { x: sx, y: sy };
            break;
          }
        }
        if (netPt) {
          masterComps.push({
            id: `hport_nl_${extraPortSeq}`,
            kind: 'net_label',
            name: pa.pinName,
            x: netPt.x,
            y: netPt.y,
            rot90: 0,
            flipX: false,
          });
        }
        const px = isOut
          ? Math.ceil((maxRightX + 120) / 20) * 20
          : Math.floor((minLeftX - 120) / 20) * 20;
        const py = midY + (extraPortSeq - 1) * 40;
        masterComps.push({
          id: `hport_${extraPortSeq++}`,
          kind: isOut ? 'port_out' : 'port_in',
          name: pa.pinName,
          x: px,
          y: py,
          rot90: 0,
          flipX: false,
        });
        existingPorts.add(pa.pinName);
      }
    }

    const explicitRtlPins: SubcellPinDef[] | undefined = isExplicitRtlMacro
      ? [
          ...(def.rtlMeta?.primaryInputs ?? [])
            .map((p) => normNetName(p))
            .filter((nm) => nm && !isSupplyOrGround(nm) && seenPins.has(nm))
            .map((name) => ({ name, side: 'left' as const, role: 'in' as const })),
          ...(def.rtlMeta?.primaryOutputs ?? [])
            .map((p) => normNetName(p))
            .filter((nm) => nm && !isSupplyOrGround(nm) && seenPins.has(nm))
            .map((name) => ({ name, side: 'right' as const, role: 'out' as const })),
          { name: 'VDD', side: 'top' as const, role: 'power' as const },
          { name: 'GND', side: 'bottom' as const, role: 'ground' as const },
        ]
      : undefined;

    const subDef = createSubcellFromSheet(def.name, masterComps, masterWires, nextSubcells, {
      symbolStyle: isExplicitRtlMacro ? 'ic_block' : inferredStyle,
      description: isExplicitRtlMacro
        ? `RTL Hard Macro (${def.rtlMeta?.engine === 'yosys' ? `Yosys ${def.rtlMeta.yosysVersion || '0.57'}` : 'Boolean'} · ${subMosCount} MOS)`
        : `Hierarchical Layout SREF (${subMosCount} MOS${subPasCount > 0 ? `, ${subPasCount} R/C` : ''})`,
      ...(explicitRtlPins && explicitRtlPins.length > 0 ? { customPins: explicitRtlPins } : {}),
    });
    if (subDef.pins.length === 0) return null;

    // Guarantee EVERY pin in `subDef.pins` has a physical anchor coordinate inside `def`
    // (even if the user made a partial `Make Subcell` whose boundary metal pad had no local label!)
    const resolvedAnchors: Array<{ pinName: string; x: number; y: number; layer: LayerId }> = [];
    for (const pin of subDef.pins) {
      const fromLbl = pinAnchors.find((a) => a.pinName === pin.name);
      if (fromLbl) {
        resolvedAnchors.push({ pinName: pin.name, x: fromLbl.x, y: fromLbl.y, layer: fromLbl.layer });
        continue;
      }
      const fromAnon = anonNetAnchors.get(pin.name);
      if (fromAnon) {
        resolvedAnchors.push({ pinName: pin.name, x: fromAnon.x, y: fromAnon.y, layer: fromAnon.layer });
        continue;
      }
      const subNet = subExt.nets.find((n) => normNetName(n.name) === pin.name);
      if (subNet && subNet.tiles.length > 0) {
        const prefTile =
          subNet.tiles.find((t) => t.layer === 'metal2' || t.layer === 'metal1') ??
          subNet.tiles.find((t) => t.layer !== 'nwell') ??
          subNet.tiles[0];
        resolvedAnchors.push({
          pinName: pin.name,
          x: Math.round((prefTile.x1 + prefTile.x2) / 2),
          y: Math.round((prefTile.y1 + prefTile.y2) / 2),
          layer: prefTile.layer,
        });
      }
    }

    nextSubcells[subDef.id] = subDef;
    cellIdToSubDef.set(cid, subDef);
    cellIdToLocalPins.set(cid, resolvedAnchors);
    cellIdToLocalMosCenters.set(
      cid,
      subExt.mosfets.map((m) => ({
        cx: (m.channelBbox.x1 + m.channelBbox.x2) / 2,
        cy: (m.channelBbox.y1 + m.channelBbox.y2) / 2,
      }))
    );
    return subDef;
  };

  // 1. Convert every referenced Layout master cell (recursively!)
  const referencedCellIds = new Set(instances.map((i) => i.cellId));
  for (const cid of referencedCellIds) {
    convertCellDef(cid, new Set<string>());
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
  const promotedWorldMosCenters: Array<{ cx: number; cy: number }> = [];
  const logicalBlocks: LogicalSubcell[] = [];
  const usedBlockNames = new Set<string>();

  for (const inst of instances) {
    const subDef = cellIdToSubDef.get(inst.cellId);
    const localAnchors = cellIdToLocalPins.get(inst.cellId);
    if (!subDef || !localAnchors) continue;
    promotedInstIds.add(inst.id);
    const localMosCenters = cellIdToLocalMosCenters.get(inst.cellId) ?? [];

    const cols = Math.max(1, inst.cols ?? 1);
    const rows = Math.max(1, inst.rows ?? 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const xf = buildInstanceTransform(inst, c, r);
        for (const mc of localMosCenters) {
          const wMc = transformPoint(mc.cx, mc.cy, xf);
          promotedWorldMosCenters.push({ cx: wMc.x, cy: wMc.y });
        }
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
            let resolved = findLayoutNetAtWorldPoint(wPt.x, wPt.y, anchor.layer, topExtraction);
            // Collapse physical split-island power names (VDD#2 -> VDD_2, GND#2 -> GND_2) back to
            // logical VDD / GND rails in the schematic so unrouted power rails never become floating
            // signal nets or fail LVS once physically stitched on the layout!
            if (
              (pin.role === 'power' || pin.name === 'VDD') &&
              resolved &&
              /^(VDD|VCC|AVDD|DVDD)_\d+$/i.test(resolved)
            ) {
              resolved = 'VDD';
            } else if (
              (pin.role === 'ground' || pin.name === 'GND') &&
              resolved &&
              /^(GND|VSS|AVSS|DVSS)_\d+$/i.test(resolved)
            ) {
              resolved = 'GND';
            }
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
  // Matching by exact extracted channel centers guarantees ZERO boundary-straddling MOSFETs can vanish!
  const promotedHierGroupIds = new Set(Array.from(promotedInstIds).map((id) => `hier:${id}`));
  const looseMosfets: ExtractedMosfet[] = topExtraction.mosfets.filter((m) => {
    const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
    const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
    return !promotedWorldMosCenters.some(
      (p) => Math.abs(p.cx - cx) <= 0.6 && Math.abs(p.cy - cy) <= 0.6
    );
  });

  const loosePassives: ExtractedPassive[] = (topExtraction.passives ?? []).filter(
    (p) => !p.groupId || !promotedHierGroupIds.has(p.groupId)
  );

  // Clean up redundant single-instance prefix when a single wrapped subcell (`Make Subcell`)
  // is the sole circuit on Layout (e.g. `I_MY_SUBCELL_0:A` -> clean top-level port `A`, `Y`!)
  const promotedInPorts: string[] = [];
  const promotedOutPorts: string[] = [];
  if (logicalBlocks.length === 1 && looseMosfets.length === 0 && loosePassives.length === 0) {
    const sole = logicalBlocks[0];
    const usedClean = new Set<string>();
    for (const pin of sole.pins) {
      const rawNet = sole.pinNets[pin.name];
      if (!rawNet || isSupplyOrGround(rawNet)) continue;
      const cleanBase = rawNet.includes(':') ? normNetName(rawNet.split(':').pop() || pin.name) : rawNet;
      if (cleanBase && !usedClean.has(cleanBase)) {
        usedClean.add(cleanBase);
        sole.pinNets[pin.name] = cleanBase;
        if (pin.role === 'out' || pin.side === 'right') promotedOutPorts.push(cleanBase);
        else promotedInPorts.push(cleanBase);
      }
    }
  }

  // Collect explicit top-level input/output port hints
  const topPrimaryLabels = topLabels.filter((l) => !l.text.includes(':')).map((l) => normNetName(l.text));
  const outRe = /^(OUT|VOUT|IOUT|Y\d*|Q\d*|QB\d*|COUT)/i;
  const expOuts = [
    ...promotedOutPorts,
    ...topPrimaryLabels.filter((n) => !isSupplyOrGround(n) && outRe.test(n)),
  ];
  const expIns = [
    ...promotedInPorts,
    ...topPrimaryLabels.filter((n) => !isSupplyOrGround(n) && !outRe.test(n)),
  ];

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

export interface HierarchyMismatchReport {
  mismatch: boolean;
  layoutBlockCount: number;
  schBlockCount: number;
  layoutMasters: string[];
  schMasters: string[];
}

/**
 * Compares top-level hierarchical subcircuit structure between Layout (`SREF`/`AREF`) and Schematic (`subcell` blocks).
 * Because flat LVS ignores hierarchy boundaries (a flat 10-MOS circuit and a 1-SREF wrapped 10-MOS subcell have identical
 * flattened transistors!), this detector catches `Make Subcell`, `Flatten`, `Make Unique`, `Place Subcell`, and Undo/Redo
 * hierarchy divergences before flat LVS can mask them!
 */
export function detectLayoutSchematicHierarchyMismatch(
  layoutInstances: CellInstance[],
  layoutCellLibrary: Record<string, CellDefinition>,
  schComps: SchematicComp[],
  schSubcells: SchematicSubcellLibrary = {}
): HierarchyMismatchReport {
  const layoutMasters: string[] = [];
  for (const inst of layoutInstances) {
    const def = layoutCellLibrary[inst.cellId];
    if (!def) continue;
    // Primitive single-device PDK PCells (MOSFET, R/C, guard ring, tap) map to schematic primitives, not subcell blocks.
    if (
      def.pcellParams &&
      (def.pcellParams.kind === 'mosfet' ||
        def.pcellParams.kind === 'poly_res' ||
        def.pcellParams.kind === 'mim_cap' ||
        def.pcellParams.kind === 'mom_cap' ||
        def.pcellParams.kind === 'guard_ring' ||
        def.pcellParams.kind === 'substrate_tap')
    ) {
      continue;
    }
    if (def.boxes.length < 4 && (def.instances?.length ?? 0) === 0) continue;
    const tileCount = Math.max(1, inst.cols ?? 1) * Math.max(1, inst.rows ?? 1);
    const normMaster = sanitizeSpiceSubcktName(def.name, 'SUBCELL');
    for (let k = 0; k < tileCount; k++) {
      layoutMasters.push(normMaster);
    }
  }
  layoutMasters.sort();

  const schMasters: string[] = [];
  for (const c of schComps) {
    if (c.kind !== 'subcell') continue;
    const def = c.subcellId ? schSubcells[c.subcellId] : undefined;
    const rawName = def?.name || c.subcellName || c.name;
    schMasters.push(sanitizeSpiceSubcktName(rawName, 'SUBCELL'));
  }
  schMasters.sort();

  let mismatch = layoutMasters.length !== schMasters.length;
  if (!mismatch) {
    for (let i = 0; i < layoutMasters.length; i++) {
      if (layoutMasters[i] !== schMasters[i]) {
        mismatch = true;
        break;
      }
    }
  }

  return {
    mismatch,
    layoutBlockCount: layoutMasters.length,
    schBlockCount: schMasters.length,
    layoutMasters,
    schMasters,
  };
}
