/**
 * ============================================================================
 * VLSI STUDIO — 60 FPS PRECOMPUTED GEOMETRY CACHE, O(N) SEAM REMOVAL & 3-TIER LOD
 * ============================================================================
 * Eliminates all per-frame O(N^2) loops, per-frame hierarchy flattening, and
 * per-frame CanvasPattern GPU texture allocations so layouts with 500–10,000+
 * rectangles (CMP dummy metal fill, multi-finger arrays, or future synthesized
 * Verilog standard-cell blocks) pan, zoom, and edit smoothly at 60 FPS.
 */

import { CellDefinition, CellInstance, LayerId, LayoutBox, TechFile } from '../types/vlsi';
import { getLayerDefSafe, LAYER_ORDER } from '../data/defaultTech';
import { computeInstanceBounds, flattenHierarchy } from './hierarchyEngine';
import { subtractIntervals1D } from './extractor';

export type RenderLodTier = 0 | 1 | 2;

export interface NormalizedRenderBox {
  id: string;
  layer: LayerId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  h: number;
  isDummy: boolean;
}

export interface RenderEdgeSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** True for horizontal segments (y1 === y2), false for vertical (x1 === x2) */
  horiz: boolean;
}

export interface LayerRenderBatch {
  layer: LayerId;
  regularBoxes: NormalizedRenderBox[];
  dummyBoxes: NormalizedRenderBox[];
  /** Seam-free merged perimeter edges for regularBoxes (precomputed ONCE in O(N)!) */
  regularEdges: RenderEdgeSegment[];
  regularBounds: { x1: number; y1: number; x2: number; y2: number } | null;
  dummyBounds: { x1: number; y1: number; x2: number; y2: number } | null;
}

export interface LayoutRenderCache {
  sortedLayers: LayerId[];
  byLayer: Map<LayerId, LayerRenderBatch>;
  totalBoxCount: number;
  dummyBoxCount: number;
}

export interface CachedInstanceMacro {
  idx: number;
  inst: CellInstance;
  bounds: { x1: number; y1: number; x2: number; y2: number; w: number; h: number };
  boxCount: number;
  dominantColor: string;
}

export interface CachedInstanceLayerBox {
  instIdx: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface InstanceRenderCache {
  macros: CachedInstanceMacro[];
  byLayer: Map<LayerId, CachedInstanceLayerBox[]>;
  totalInstanceBoxes: number;
}

export interface CachedGroupBound {
  groupId: string;
  name: string;
  isDummyGroup: boolean;
  /** Layers present in this group's boxes (for fast visibility check) */
  layers: LayerId[];
  /** Per-layer bounds so toggling a single layer updates group visibility accurately */
  boxIds: string[];
  instIds: string[];
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ViewportWorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Fast check identifying generated floating CMP Dummy Metal Fill rectangles */
export function isDummyFillBox(b: Pick<LayoutBox, 'groupId' | 'id'>): boolean {
  return Boolean(
    (b.groupId && b.groupId.startsWith('dummy-fill-')) ||
      (b.id && b.id.startsWith('dummy-fill-'))
  );
}

/**
 * Selects the optimal 3-tier Level-of-Detail (LOD) for the current zoom & complexity:
 *  - LOD 0 (Full): crisp hatch patterns, merged seam-free edges, contact X-cuts, full detail.
 *  - LOD 1 (Balanced): fast batched solid dummy fill (skip dummy hatch/borders), skip tiny contact X-cuts.
 *  - LOD 2 (Overview): single-pass batched solid fills, macro-box LOD for small instances, skip sub-pixel dust.
 */
export function computeCanvasLodTier(
  zoomPxPerLambda: number,
  totalBoxes: number,
  dummyBoxes: number
): RenderLodTier {
  // Always reward deep zoom-in with crisp LOD 0 detail on what is visible in the viewport
  if (zoomPxPerLambda >= 8.5) return 0;
  // Wide chip-overview zoom -> LOD 2 immediately
  if (zoomPxPerLambda < 2.2) return 2;
  if (zoomPxPerLambda < 3.4 && (totalBoxes > 1600 || dummyBoxes > 600)) return 2;
  // Medium zoom or heavy dummy/cell counts -> LOD 1 (batched fast dummy fill + clean geometry)
  if (zoomPxPerLambda < 5.5 || totalBoxes > 220 || dummyBoxes > 40) return 1;
  return 0;
}

/**
 * Computes world-space (lambda) bounds visible in the current viewport with a small margin
 * so strokes/borders near the viewport edge never pop abruptly.
 */
export function computeViewportWorldBounds(
  panX: number,
  panY: number,
  zoom: number,
  width: number,
  height: number,
  marginPx = 24
): ViewportWorldBounds {
  // Support ultra-wide full-chip & reticle dies (1.5 mm – 20 mm+ where zoom can be 0.005–0.03 px/λ!)
  // Previously clamping safeZoom >= 0.05 halved & shifted the culling box at zoom < 0.05, clipping bond pads!
  const safeZoom = Math.max(1e-5, zoom);
  return {
    minX: (-marginPx - panX) / safeZoom,
    maxX: (width + marginPx - panX) / safeZoom,
    minY: (panY - (height + marginPx)) / safeZoom,
    maxY: (panY + marginPx) / safeZoom,
  };
}

/** Fast AABB vs Viewport overlap test (zero allocations) */
export function isRectInViewport(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  vp: ViewportWorldBounds
): boolean {
  return x2 >= vp.minX && x1 <= vp.maxX && y2 >= vp.minY && y1 <= vp.maxY;
}

/**
 * O(N) Coordinate-Hashed Seam-Free Perimeter Edge Extractor.
 * Replaces the legacy O(N^2) all-pairs edge-cutting loop that stalled on large layouts!
 * Boxes sharing an exact abutting coordinate (ob.y1 === nb.y2, etc.) are found in O(1)
 * average time via coordinate buckets keyed on exact horizontal/vertical edge values.
 */
export function computeSeamFreeEdgesFast(
  boxes: NormalizedRenderBox[],
  maxEdgeBoxes = 1400
): RenderEdgeSegment[] {
  const n = boxes.length;
  if (n === 0) return [];

  // For ultra-massive single-layer clouds (>1400 regular boxes), emit raw box perimeters in O(N)
  if (n > maxEdgeBoxes) {
    const raw: RenderEdgeSegment[] = new Array(n * 4);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const b = boxes[i];
      raw[k++] = { x1: b.x1, y1: b.y2, x2: b.x2, y2: b.y2, horiz: true };
      raw[k++] = { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y1, horiz: true };
      raw[k++] = { x1: b.x1, y1: b.y1, x2: b.x1, y2: b.y2, horiz: false };
      raw[k++] = { x1: b.x2, y1: b.y1, x2: b.x2, y2: b.y2, horiz: false };
    }
    return raw;
  }

  // Bucket boxes by each of their 4 boundary coordinates in O(N)
  const byY1 = new Map<number, number[]>();
  const byY2 = new Map<number, number[]>();
  const byX1 = new Map<number, number[]>();
  const byX2 = new Map<number, number[]>();

  const pushBucket = (map: Map<number, number[]>, key: number, idx: number) => {
    let arr = map.get(key);
    if (!arr) {
      arr = [];
      map.set(key, arr);
    }
    arr.push(idx);
  };

  for (let i = 0; i < n; i++) {
    const b = boxes[i];
    pushBucket(byY1, b.y1, i);
    pushBucket(byY2, b.y2, i);
    pushBucket(byX1, b.x1, i);
    pushBucket(byX2, b.x2, i);
  }

  const edges: RenderEdgeSegment[] = [];

  for (let i = 0; i < n; i++) {
    const nb = boxes[i];

    // Top edge (nb.y2) abutted by any box with ob.y1 === nb.y2
    const topCands = byY1.get(nb.y2);
    if (!topCands) {
      edges.push({ x1: nb.x1, y1: nb.y2, x2: nb.x2, y2: nb.y2, horiz: true });
    } else {
      const cuts: Array<[number, number]> = [];
      for (let k = 0; k < topCands.length; k++) {
        const j = topCands[k];
        if (j === i) continue;
        const ob = boxes[j];
        const lo = Math.max(nb.x1, ob.x1);
        const hi = Math.min(nb.x2, ob.x2);
        if (hi > lo) cuts.push([lo, hi]);
      }
      if (cuts.length === 0) {
        edges.push({ x1: nb.x1, y1: nb.y2, x2: nb.x2, y2: nb.y2, horiz: true });
      } else {
        for (const [sx1, sx2] of subtractIntervals1D(nb.x1, nb.x2, cuts)) {
          edges.push({ x1: sx1, y1: nb.y2, x2: sx2, y2: nb.y2, horiz: true });
        }
      }
    }

    // Bottom edge (nb.y1) abutted by any box with ob.y2 === nb.y1
    const botCands = byY2.get(nb.y1);
    if (!botCands) {
      edges.push({ x1: nb.x1, y1: nb.y1, x2: nb.x2, y2: nb.y1, horiz: true });
    } else {
      const cuts: Array<[number, number]> = [];
      for (let k = 0; k < botCands.length; k++) {
        const j = botCands[k];
        if (j === i) continue;
        const ob = boxes[j];
        const lo = Math.max(nb.x1, ob.x1);
        const hi = Math.min(nb.x2, ob.x2);
        if (hi > lo) cuts.push([lo, hi]);
      }
      if (cuts.length === 0) {
        edges.push({ x1: nb.x1, y1: nb.y1, x2: nb.x2, y2: nb.y1, horiz: true });
      } else {
        for (const [sx1, sx2] of subtractIntervals1D(nb.x1, nb.x2, cuts)) {
          edges.push({ x1: sx1, y1: nb.y1, x2: sx2, y2: nb.y1, horiz: true });
        }
      }
    }

    // Left edge (nb.x1) abutted by any box with ob.x2 === nb.x1
    const leftCands = byX2.get(nb.x1);
    if (!leftCands) {
      edges.push({ x1: nb.x1, y1: nb.y1, x2: nb.x1, y2: nb.y2, horiz: false });
    } else {
      const cuts: Array<[number, number]> = [];
      for (let k = 0; k < leftCands.length; k++) {
        const j = leftCands[k];
        if (j === i) continue;
        const ob = boxes[j];
        const lo = Math.max(nb.y1, ob.y1);
        const hi = Math.min(nb.y2, ob.y2);
        if (hi > lo) cuts.push([lo, hi]);
      }
      if (cuts.length === 0) {
        edges.push({ x1: nb.x1, y1: nb.y1, x2: nb.x1, y2: nb.y2, horiz: false });
      } else {
        for (const [sy1, sy2] of subtractIntervals1D(nb.y1, nb.y2, cuts)) {
          edges.push({ x1: nb.x1, y1: sy1, x2: nb.x1, y2: sy2, horiz: false });
        }
      }
    }

    // Right edge (nb.x2) abutted by any box with ob.x1 === nb.x2
    const rightCands = byX1.get(nb.x2);
    if (!rightCands) {
      edges.push({ x1: nb.x2, y1: nb.y1, x2: nb.x2, y2: nb.y2, horiz: false });
    } else {
      const cuts: Array<[number, number]> = [];
      for (let k = 0; k < rightCands.length; k++) {
        const j = rightCands[k];
        if (j === i) continue;
        const ob = boxes[j];
        const lo = Math.max(nb.y1, ob.y1);
        const hi = Math.min(nb.y2, ob.y2);
        if (hi > lo) cuts.push([lo, hi]);
      }
      if (cuts.length === 0) {
        edges.push({ x1: nb.x2, y1: nb.y1, x2: nb.x2, y2: nb.y2, horiz: false });
      } else {
        for (const [sy1, sy2] of subtractIntervals1D(nb.y1, nb.y2, cuts)) {
          edges.push({ x1: nb.x2, y1: sy1, x2: nb.x2, y2: sy2, horiz: false });
        }
      }
    }
  }

  return edges;
}

/**
 * Precomputes per-layer normalized boxes, separate dummy-fill batches, bounding boxes,
 * and O(N) seam-free perimeter edges ONCE per geometry change.
 */
export function buildLayerRenderCache(boxes: LayoutBox[], tech: TechFile): LayoutRenderCache {
  const layerSet = new Set<LayerId>([
    ...LAYER_ORDER,
    ...Object.keys(tech.layers || {}),
  ]);

  const rawRegularByLayer = new Map<LayerId, NormalizedRenderBox[]>();
  const rawDummyByLayer = new Map<LayerId, NormalizedRenderBox[]>();
  let dummyBoxCount = 0;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    layerSet.add(b.layer);
    const x1 = b.x1 < b.x2 ? b.x1 : b.x2;
    const x2 = b.x1 < b.x2 ? b.x2 : b.x1;
    const y1 = b.y1 < b.y2 ? b.y1 : b.y2;
    const y2 = b.y1 < b.y2 ? b.y2 : b.y1;
    const isDummy = isDummyFillBox(b);
    const nb: NormalizedRenderBox = {
      id: b.id,
      layer: b.layer,
      x1,
      y1,
      x2,
      y2,
      w: x2 - x1,
      h: y2 - y1,
      isDummy,
    };
    if (isDummy) {
      dummyBoxCount++;
      let arr = rawDummyByLayer.get(b.layer);
      if (!arr) {
        arr = [];
        rawDummyByLayer.set(b.layer, arr);
      }
      arr.push(nb);
    } else {
      let arr = rawRegularByLayer.get(b.layer);
      if (!arr) {
        arr = [];
        rawRegularByLayer.set(b.layer, arr);
      }
      arr.push(nb);
    }
  }

  const sortedLayers = Array.from(layerSet).sort(
    (a, b) => getLayerDefSafe(tech, a).zOrder - getLayerDefSafe(tech, b).zOrder
  );

  const computeBounds = (arr: NormalizedRenderBox[]) => {
    if (arr.length === 0) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      if (b.x1 < x1) x1 = b.x1;
      if (b.y1 < y1) y1 = b.y1;
      if (b.x2 > x2) x2 = b.x2;
      if (b.y2 > y2) y2 = b.y2;
    }
    return { x1, y1, x2, y2 };
  };

  const byLayer = new Map<LayerId, LayerRenderBatch>();
  for (const lid of sortedLayers) {
    const regularBoxes = rawRegularByLayer.get(lid) || [];
    const dummyBoxes = rawDummyByLayer.get(lid) || [];
    if (regularBoxes.length === 0 && dummyBoxes.length === 0) continue;
    const lDef = getLayerDefSafe(tech, lid);
    const isCut = lDef.pattern === 'contact-cut' || lDef.pattern === 'via-cut';
    byLayer.set(lid, {
      layer: lid,
      regularBoxes,
      dummyBoxes,
      regularEdges: isCut ? [] : computeSeamFreeEdgesFast(regularBoxes),
      regularBounds: computeBounds(regularBoxes),
      dummyBounds: computeBounds(dummyBoxes),
    });
  }

  return {
    sortedLayers,
    byLayer,
    totalBoxCount: boxes.length,
    dummyBoxCount,
  };
}

/**
 * Precomputes flattened hierarchical instance geometry grouped by layer + per-instance
 * macro bounding boxes so SREF/AREF arrays render at 60 FPS with automatic Macro LOD!
 */
export function buildInstanceRenderCache(
  instances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  tech: TechFile,
  expanded: boolean
): InstanceRenderCache {
  const macros: CachedInstanceMacro[] = [];
  const byLayer = new Map<LayerId, CachedInstanceLayerBox[]>();
  let totalInstanceBoxes = 0;

  if (!expanded || instances.length === 0) {
    return { macros, byLayer, totalInstanceBoxes };
  }

  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    const b = computeInstanceBounds(inst, cellLibrary);
    if (!b) continue;
    const flat = flattenHierarchy([], [], [inst], cellLibrary, 20000);
    const boxCount = flat.boxes.length;
    totalInstanceBoxes += boxCount;

    // Pick a crisp representative layer color for LOD 2 Macro Cell rendering
    let dominantColor = '#38bdf8';
    for (let k = 0; k < flat.boxes.length; k++) {
      const lay = flat.boxes[k].layer;
      if (lay === 'metal2' || lay === 'metal1' || lay === 'poly') {
        dominantColor = getLayerDefSafe(tech, lay).color;
        if (lay === 'metal2') break;
      }
    }

    macros.push({
      idx: i,
      inst,
      bounds: { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, w: b.x2 - b.x1, h: b.y2 - b.y1 },
      boxCount,
      dominantColor,
    });

    for (let k = 0; k < flat.boxes.length; k++) {
      const fb = flat.boxes[k];
      const x1 = fb.x1 < fb.x2 ? fb.x1 : fb.x2;
      const x2 = fb.x1 < fb.x2 ? fb.x2 : fb.x1;
      const y1 = fb.y1 < fb.y2 ? fb.y1 : fb.y2;
      const y2 = fb.y1 < fb.y2 ? fb.y2 : fb.y1;
      let arr = byLayer.get(fb.layer);
      if (!arr) {
        arr = [];
        byLayer.set(fb.layer, arr);
      }
      arr.push({ instIdx: i, x1, y1, x2, y2 });
    }
  }

  return { macros, byLayer, totalInstanceBoxes };
}

/**
 * Precomputes per-group bounding boxes ONCE per layout edit instead of re-scanning all boxes every frame!
 */
export function buildGroupBoundsCache(
  boxes: LayoutBox[],
  instances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>
): CachedGroupBound[] {
  const map = new Map<
    string,
    {
      name: string;
      isDummyGroup: boolean;
      layers: Set<LayerId>;
      boxIds: string[];
      instIds: string[];
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  >();

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b.groupId) continue;
    let g = map.get(b.groupId);
    if (!g) {
      g = {
        name: b.groupName || 'SUBCELL',
        isDummyGroup: b.groupId.startsWith('dummy-fill-'),
        layers: new Set<LayerId>(),
        boxIds: [],
        instIds: [],
        x1: Infinity,
        y1: Infinity,
        x2: -Infinity,
        y2: -Infinity,
      };
      map.set(b.groupId, g);
    }
    g.layers.add(b.layer);
    g.boxIds.push(b.id);
    const x1 = b.x1 < b.x2 ? b.x1 : b.x2;
    const x2 = b.x1 < b.x2 ? b.x2 : b.x1;
    const y1 = b.y1 < b.y2 ? b.y1 : b.y2;
    const y2 = b.y1 < b.y2 ? b.y2 : b.y1;
    if (x1 < g.x1) g.x1 = x1;
    if (y1 < g.y1) g.y1 = y1;
    if (x2 > g.x2) g.x2 = x2;
    if (y2 > g.y2) g.y2 = y2;
  }

  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    if (!inst.groupId) continue;
    const ib = computeInstanceBounds(inst, cellLibrary);
    if (!ib) continue;
    let g = map.get(inst.groupId);
    if (!g) {
      g = {
        name: inst.groupName || 'SUBCELL',
        isDummyGroup: inst.groupId.startsWith('dummy-fill-'),
        layers: new Set<LayerId>(),
        boxIds: [],
        instIds: [],
        x1: Infinity,
        y1: Infinity,
        x2: -Infinity,
        y2: -Infinity,
      };
      map.set(inst.groupId, g);
    }
    g.instIds.push(inst.id);
    if (ib.x1 < g.x1) g.x1 = ib.x1;
    if (ib.y1 < g.y1) g.y1 = ib.y1;
    if (ib.x2 > g.x2) g.x2 = ib.x2;
    if (ib.y2 > g.y2) g.y2 = ib.y2;
  }

  const out: CachedGroupBound[] = [];
  for (const [groupId, g] of map.entries()) {
    if (!Number.isFinite(g.x1)) continue;
    out.push({
      groupId,
      name: g.name,
      isDummyGroup: g.isDummyGroup,
      layers: Array.from(g.layers),
      boxIds: g.boxIds,
      instIds: g.instIds,
      x1: g.x1,
      y1: g.y1,
      x2: g.x2,
      y2: g.y2,
    });
  }
  return out;
}

/**
 * WeakMap-backed CanvasPattern cache keyed per CanvasRenderingContext2D + (color, patternType).
 * Eliminates 16+ offscreen <canvas> DOM allocations & GPU texture uploads per render frame!
 */
const patternCacheByCtx = new WeakMap<
  CanvasRenderingContext2D,
  Map<string, CanvasPattern | string>
>();

export function getCachedHatchPattern(
  ctx: CanvasRenderingContext2D,
  color: string,
  patternType: string
): CanvasPattern | string {
  let ctxMap = patternCacheByCtx.get(ctx);
  if (!ctxMap) {
    ctxMap = new Map<string, CanvasPattern | string>();
    patternCacheByCtx.set(ctx, ctxMap);
  }
  const key = `${color}|${patternType}`;
  const hit = ctxMap.get(key);
  if (hit !== undefined) return hit;

  const pCanvas = document.createElement('canvas');
  pCanvas.width = 16;
  pCanvas.height = 16;
  const pCtx = pCanvas.getContext('2d');
  if (!pCtx) {
    ctxMap.set(key, color);
    return color;
  }

  pCtx.fillStyle = color + '44';
  pCtx.fillRect(0, 0, 16, 16);

  pCtx.strokeStyle = color;
  pCtx.lineWidth = 1.5;

  if (patternType === 'diag-right') {
    pCtx.beginPath();
    pCtx.moveTo(0, 16);
    pCtx.lineTo(16, 0);
    pCtx.moveTo(-8, 8);
    pCtx.lineTo(8, -8);
    pCtx.moveTo(8, 24);
    pCtx.lineTo(24, 8);
    pCtx.stroke();
  } else if (patternType === 'diag-left') {
    pCtx.beginPath();
    pCtx.moveTo(0, 0);
    pCtx.lineTo(16, 16);
    pCtx.moveTo(-8, 8);
    pCtx.lineTo(8, 24);
    pCtx.moveTo(8, -8);
    pCtx.lineTo(24, 8);
    pCtx.stroke();
  } else if (patternType === 'cross') {
    pCtx.beginPath();
    pCtx.moveTo(0, 16);
    pCtx.lineTo(16, 0);
    pCtx.moveTo(0, 0);
    pCtx.lineTo(16, 16);
    pCtx.stroke();
  } else if (patternType === 'dots') {
    pCtx.fillStyle = color;
    pCtx.fillRect(3, 3, 3, 3);
    pCtx.fillRect(11, 11, 3, 3);
    pCtx.fillRect(3, 11, 2, 2);
    pCtx.fillRect(11, 3, 2, 2);
  } else if (patternType === 'well') {
    pCtx.fillStyle = color + '28';
    pCtx.fillRect(0, 0, 16, 16);
    pCtx.strokeStyle = color + '88';
    pCtx.lineWidth = 1;
    pCtx.beginPath();
    pCtx.moveTo(0, 8);
    pCtx.lineTo(6, 8);
    pCtx.moveTo(10, 8);
    pCtx.lineTo(16, 8);
    pCtx.stroke();
  } else {
    pCtx.fillStyle = color + '99';
    pCtx.fillRect(0, 0, 16, 16);
  }

  const pat = ctx.createPattern(pCanvas, 'repeat') || color;
  ctxMap.set(key, pat);
  return pat;
}
