import {
  SchematicComp,
  SchematicSubcellLibrary,
  SchematicWire,
  SymbolStyle,
  computeSubcellSymbolGeometry,
} from './schematicAutoLayout';
import { countSubcellFlatDevices } from './schematicHierarchy';

export type SchematicLodTier = 0 | 1 | 2;

export interface SchematicWorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SubcellRenderMeta {
  geom: ReturnType<typeof computeSubcellSymbolGeometry>;
  flatCounts: { mos: number; passives: number };
  style: SymbolStyle;
  title: string;
  accent: string;
}

export interface BatchedSchematicWires {
  signalD: string;
  vddD: string;
  gndD: string;
  /** Wires that still need individual interactive rendering (selected, highlighted, or LOD 0 visible) */
  interactiveWires: SchematicWire[];
  batchedCount: number;
}

/**
 * Selects the 3-tier Schematic Composer Level-of-Detail (LOD 0 / 1 / 2):
 *  - Tier 0 (Full Detail): small/medium sheets (<= 160 primitives) OR zoomed-in editing (zoom >= 0.60)
 *  - Tier 1 (Mid-Zoom):    0.28 <= zoom < 0.60 on large sheets (> 160 primitives); batches unselected wires
 *                          into 3 merged SVG paths and skips sub-pixel micro text while keeping crisp symbols
 *  - Tier 2 (Overview):    zoom < 0.28 (or zoom < 0.36 on 800+ primitive CPUs); replaces every component with
 *                          a single color-coded proxy rect + 3 batched wire paths (~5,000x fewer SVG DOM nodes!)
 */
export function computeSchematicLodTier(
  zoom: number,
  compCount: number,
  wireCount: number,
  forceFullDetail = false
): SchematicLodTier {
  if (forceFullDetail) return 0;
  const total = compCount + wireCount;
  if (total <= 160) return 0;
  if (zoom < 0.28 || (total >= 800 && zoom < 0.36)) return 2;
  if (zoom < 0.6) return 1;
  return 0;
}

/**
 * Computes the world-space viewport frustum for SVG transform `translate(pan.x, pan.y) scale(zoom)`
 * with generous screen-aware margin so symbols never pop at the edges during fast panning.
 */
export function computeSchematicWorldViewport(
  pan: { x: number; y: number },
  zoom: number,
  viewportW: number,
  viewportH: number
): SchematicWorldRect {
  const safeZoom = Math.max(0.02, zoom);
  const w = Math.max(320, viewportW || 1200);
  const h = Math.max(240, viewportH || 800);
  const padWorld = Math.min(900, Math.max(180, 220 / safeZoom));
  return {
    minX: -pan.x / safeZoom - padWorld,
    minY: -pan.y / safeZoom - padWorld,
    maxX: (w - pan.x) / safeZoom + padWorld,
    maxY: (h - pan.y) / safeZoom + padWorld,
  };
}

export function schematicRectsOverlap(a: SchematicWorldRect, b: SchematicWorldRect): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

/**
 * Precomputes symbol geometry & flat transistor/passive counts once per subcell master
 * so large hierarchical sheets (e.g. 294-cell CPU) never recompute subcell bounds 294x per frame!
 */
export function buildSubcellRenderMetaCache(
  subcells: SchematicSubcellLibrary
): Map<string, SubcellRenderMeta> {
  const cache = new Map<string, SubcellRenderMeta>();
  for (const [id, sc] of Object.entries(subcells)) {
    const style: SymbolStyle = sc.symbolStyle ?? 'ic_block';
    const title = sc.name ?? 'SUBCELL';
    const accent = sc.accentColor ?? '#38bdf8';
    const geom = computeSubcellSymbolGeometry(sc.pins ?? [], title, style);
    const flatCounts = countSubcellFlatDevices(id, subcells);
    cache.set(id, { geom, flatCounts, style, title, accent });
  }
  return cache;
}

export function computeSchematicCompBounds(
  c: SchematicComp,
  subcellMetaCache: Map<string, SubcellRenderMeta>
): SchematicWorldRect {
  if (c.kind === 'subcell') {
    const meta = c.subcellId ? subcellMetaCache.get(c.subcellId) : undefined;
    const geom =
      meta?.geom ??
      computeSubcellSymbolGeometry(
        c.symbolPins ?? [],
        c.subcellName ?? c.name,
        c.symbolStyle ?? 'ic_block'
      );
    const rotSwap = c.rot90 === 1 || c.rot90 === 3;
    const hw = (rotSwap ? geom.halfH : geom.halfW) + 28;
    const hh = (rotSwap ? geom.halfW : geom.halfH) + 28;
    return { minX: c.x - hw, minY: c.y - hh, maxX: c.x + hw, maxY: c.y + hh };
  }
  return { minX: c.x - 56, minY: c.y - 56, maxX: c.x + 56, maxY: c.y + 56 };
}

export function computeSchematicWireBounds(w: SchematicWire): SchematicWorldRect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < w.points.length; i++) {
    const p = w.points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX: minX - 8, minY: minY - 8, maxX: maxX + 8, maxY: maxY + 8 };
}

/**
 * Merges unselected, non-highlighted visible wires into 3 SVG `<path>` strings (signal, VDD, GND)
 * during LOD 1 / LOD 2 or active panning, slashing 15,000+ wire SVG DOM nodes down to 3!
 */
export function buildBatchedSchematicWires(
  visibleWires: SchematicWire[],
  wireNetMap: Map<string, string>,
  selectedWireIds: Set<string>,
  highlightedNet: string | null,
  batchUnselected: boolean
): BatchedSchematicWires {
  if (!batchUnselected) {
    return {
      signalD: '',
      vddD: '',
      gndD: '',
      interactiveWires: visibleWires,
      batchedCount: 0,
    };
  }

  const sigParts: string[] = [];
  const vddParts: string[] = [];
  const gndParts: string[] = [];
  const interactiveWires: SchematicWire[] = [];
  let batchedCount = 0;

  for (let i = 0; i < visibleWires.length; i++) {
    const w = visibleWires[i];
    if (w.points.length < 2) continue;
    const netNm = wireNetMap.get(w.id) || '';
    if (selectedWireIds.has(w.id) || (highlightedNet !== null && highlightedNet === netNm)) {
      interactiveWires.push(w);
      continue;
    }
    let seg = `M${w.points[0].x} ${w.points[0].y}`;
    for (let k = 1; k < w.points.length; k++) {
      seg += `L${w.points[k].x} ${w.points[k].y}`;
    }
    if (netNm === 'VDD') vddParts.push(seg);
    else if (netNm === 'GND') gndParts.push(seg);
    else sigParts.push(seg);
    batchedCount++;
  }

  return {
    signalD: sigParts.join(' '),
    vddD: vddParts.join(' '),
    gndD: gndParts.join(' '),
    interactiveWires,
    batchedCount,
  };
}

export function getProxyFillStrokeForComp(
  c: SchematicComp,
  subcellMetaCache: Map<string, SubcellRenderMeta>,
  isSelected: boolean
): { fill: string; stroke: string; hw: number; hh: number } {
  if (c.kind === 'subcell') {
    const meta = c.subcellId ? subcellMetaCache.get(c.subcellId) : undefined;
    const geom =
      meta?.geom ??
      computeSubcellSymbolGeometry(
        c.symbolPins ?? [],
        c.subcellName ?? c.name,
        c.symbolStyle ?? 'ic_block'
      );
    const rotSwap = c.rot90 === 1 || c.rot90 === 3;
    const hw = rotSwap ? geom.halfH : geom.halfW;
    const hh = rotSwap ? geom.halfW : geom.halfH;
    const accent = meta?.accent ?? c.accentColor ?? '#38bdf8';
    return {
      fill: isSelected ? 'rgba(56,189,248,0.34)' : 'rgba(30,41,59,0.92)',
      stroke: isSelected ? '#facc15' : accent,
      hw,
      hh,
    };
  }
  const colorByKind: Record<string, { fill: string; stroke: string; hw: number; hh: number }> = {
    pmos: { fill: 'rgba(245,158,11,0.22)', stroke: '#f59e0b', hw: 24, hh: 30 },
    nmos: { fill: 'rgba(56,189,248,0.22)', stroke: '#38bdf8', hw: 24, hh: 30 },
    res: { fill: 'rgba(16,185,129,0.22)', stroke: '#10b981', hw: 22, hh: 26 },
    cap: { fill: 'rgba(168,85,247,0.22)', stroke: '#a855f7', hw: 22, hh: 24 },
    vdd: { fill: 'rgba(248,113,113,0.28)', stroke: '#f87171', hw: 16, hh: 14 },
    gnd: { fill: 'rgba(96,165,250,0.28)', stroke: '#60a5fa', hw: 16, hh: 14 },
    pin_in: { fill: 'rgba(52,211,153,0.28)', stroke: '#34d399', hw: 26, hh: 12 },
    pin_out: { fill: 'rgba(56,189,248,0.28)', stroke: '#38bdf8', hw: 26, hh: 12 },
    net_label: { fill: 'rgba(250,204,21,0.24)', stroke: '#facc15', hw: 26, hh: 11 },
  };
  const base = colorByKind[c.kind] ?? { fill: 'rgba(148,163,184,0.22)', stroke: '#94a3b8', hw: 22, hh: 22 };
  return {
    ...base,
    stroke: isSelected ? '#facc15' : base.stroke,
  };
}
