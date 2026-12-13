import {
  CellDefinition,
  CellInstance,
  ExtractedMosfet,
  ExtractedPassive,
  ExtractionResult,
  Language,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import {
  CompKind,
  CompPinDef,
  SchematicComp,
  SchematicSnapshot,
  SchematicSubcellDef,
  SchematicSubcellLibrary,
  SchematicWire,
  SubcellPinDef,
  SymbolStyle,
  buildCleanSchematicFromMosfets,
  computeLayoutMosfetSignature,
  diffLayoutAgainstSchematic,
  getWorldPins,
  ptKey,
} from './schematicAutoLayout';
import {
  HierarchicalAnalysisResult,
  analyzeHierarchicalSchematic,
  buildHierarchicalSchematicFromLayoutSrefs,
  createSubcellFromSheet,
  makeSubcellInstanceComp,
} from './schematicHierarchy';
import { TECH_PRESETS } from '../data/defaultTech';

export type {
  CompKind,
  CompPinDef,
  SchematicComp,
  SchematicSubcellDef,
  SchematicSubcellLibrary,
  SchematicWire,
  SubcellPinDef,
  SymbolStyle,
};

export const GRID = 20;
export const snap = (v: number) => Math.round(v / GRID) * GRID;

/** Check if point (px, py) lies on an orthogonal wire segment (ax, ay)-(bx, by). */
export function pointOnOrthoSeg(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  tol = 2
): boolean {
  if (Math.abs(ax - bx) <= tol) {
    return Math.abs(px - ax) <= tol && py >= Math.min(ay, by) - tol && py <= Math.max(ay, by) + tol;
  }
  if (Math.abs(ay - by) <= tol) {
    return Math.abs(py - ay) <= tol && px >= Math.min(ax, bx) - tol && px <= Math.max(ax, bx) + tol;
  }
  return false;
}

export function makeManhattanPoints(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bend: 'hv' | 'vh'
): Array<{ x: number; y: number }> {
  if (a.x === b.x || a.y === b.y) return [a, b];
  if (bend === 'hv') return [a, { x: b.x, y: a.y }, b];
  return [a, { x: a.x, y: b.y }, b];
}

function simplifyOrthoPoints(
  pts: Array<{ x: number; y: number }>,
  pinnedKeys?: Set<string>
): Array<{ x: number; y: number }> {
  const dedup: Array<{ x: number; y: number }> = [];
  for (const p of pts) {
    const last = dedup[dedup.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) {
      dedup.push({ x: p.x, y: p.y });
    }
  }
  if (dedup.length <= 2) return dedup;
  const out: Array<{ x: number; y: number }> = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const prev = out[out.length - 1];
    const cur = dedup[i];
    const next = dedup[i + 1];
    if (pinnedKeys?.has(ptKey(cur.x, cur.y))) {
      out.push(cur);
      continue;
    }
    const colX =
      prev.x === cur.x &&
      cur.x === next.x &&
      ((prev.y <= cur.y && cur.y <= next.y) || (prev.y >= cur.y && cur.y >= next.y));
    const colY =
      prev.y === cur.y &&
      cur.y === next.y &&
      ((prev.x <= cur.x && cur.x <= next.x) || (prev.x >= cur.x && cur.x >= next.x));
    if (!colX && !colY) {
      out.push(cur);
    }
  }
  out.push(dedup[dedup.length - 1]);
  return out;
}

interface AtomicSeg {
  a: { x: number; y: number };
  b: { x: number; y: number };
}

type CardinalDir = 'N' | 'S' | 'E' | 'W';

function segCardinalDir(
  from: { x: number; y: number },
  to: { x: number; y: number }
): CardinalDir | null {
  if (from.x === to.x) {
    if (to.y < from.y) return 'N';
    if (to.y > from.y) return 'S';
    return null;
  }
  if (from.y === to.y) {
    if (to.x > from.x) return 'E';
    if (to.x < from.x) return 'W';
    return null;
  }
  return null;
}

function collectPinKeys(
  comps: SchematicComp[],
  subcells?: SchematicSubcellLibrary
): Set<string> {
  const keys = new Set<string>();
  for (const c of comps) {
    for (const wp of getWorldPins(c, subcells)) {
      keys.add(ptKey(wp.x, wp.y));
    }
  }
  return keys;
}

/**
 * Decomposes schematic wires into deduplicated atomic orthogonal segments, splitting ONLY at
 * component pins and wire vertices lying on a segment (never at bare non-connecting X-crossings!).
 */
function extractAtomicWireSegments(
  comps: SchematicComp[],
  wires: SchematicWire[],
  subcells?: SchematicSubcellLibrary
): AtomicSeg[] {
  const splitPts: Array<{ x: number; y: number }> = [];
  const seenSplit = new Set<string>();
  const addSplitPt = (x: number, y: number) => {
    const k = ptKey(x, y);
    if (!seenSplit.has(k)) {
      seenSplit.add(k);
      splitPts.push({ x, y });
    }
  };
  for (const c of comps) {
    for (const wp of getWorldPins(c, subcells)) addSplitPt(wp.x, wp.y);
  }
  for (const w of wires) {
    for (const p of w.points) addSplitPt(p.x, p.y);
  }

  const edgeMap = new Map<string, AtomicSeg>();
  const pushEdge = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    if (p1.x === p2.x && p1.y === p2.y) return;
    const k1 = ptKey(p1.x, p1.y);
    const k2 = ptKey(p2.x, p2.y);
    const edgeKey = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
    if (!edgeMap.has(edgeKey)) {
      edgeMap.set(edgeKey, {
        a: k1 < k2 ? { x: p1.x, y: p1.y } : { x: p2.x, y: p2.y },
        b: k1 < k2 ? { x: p2.x, y: p2.y } : { x: p1.x, y: p1.y },
      });
    }
  };

  for (const w of wires) {
    for (let i = 0; i < w.points.length - 1; i++) {
      const a = w.points[i];
      const b = w.points[i + 1];
      if (a.x === b.x && a.y === b.y) continue;
      if (a.x === b.x) {
        const yMin = Math.min(a.y, b.y);
        const yMax = Math.max(a.y, b.y);
        const ys = new Set<number>([yMin, yMax]);
        for (const sp of splitPts) {
          if (sp.x === a.x && sp.y > yMin && sp.y < yMax) ys.add(sp.y);
        }
        const sortedY = Array.from(ys).sort((u, v) => u - v);
        for (let j = 0; j < sortedY.length - 1; j++) {
          pushEdge({ x: a.x, y: sortedY[j] }, { x: a.x, y: sortedY[j + 1] });
        }
      } else if (a.y === b.y) {
        const xMin = Math.min(a.x, b.x);
        const xMax = Math.max(a.x, b.x);
        const xs = new Set<number>([xMin, xMax]);
        for (const sp of splitPts) {
          if (sp.y === a.y && sp.x > xMin && sp.x < xMax) xs.add(sp.x);
        }
        const sortedX = Array.from(xs).sort((u, v) => u - v);
        for (let j = 0; j < sortedX.length - 1; j++) {
          pushEdge({ x: sortedX[j], y: a.y }, { x: sortedX[j + 1], y: a.y });
        }
      } else {
        // Non-orthogonal fallback: keep as-is
        pushEdge(a, b);
      }
    }
  }

  return Array.from(edgeMap.values());
}

/** Finds non-pin wire endpoints that currently have only 1 incident wire branch (intentional open stubs). */
function findDanglingWireEndpoints(
  comps: SchematicComp[],
  wires: SchematicWire[],
  subcells?: SchematicSubcellLibrary
): Set<string> {
  const pinKeys = collectPinKeys(comps, subcells);
  const segs = extractAtomicWireSegments(comps, wires, subcells);
  const deg = new Map<string, number>();
  for (const s of segs) {
    const ka = ptKey(s.a.x, s.a.y);
    const kb = ptKey(s.b.x, s.b.y);
    deg.set(ka, (deg.get(ka) ?? 0) + 1);
    deg.set(kb, (deg.get(kb) ?? 0) + 1);
  }
  const dangling = new Set<string>();
  for (const [k, d] of deg.entries()) {
    if (d === 1 && !pinKeys.has(k)) dangling.add(k);
  }
  return dangling;
}

/**
 * Canonical Topology-Preserving Schematic Wire Normalizer:
 * 1. Splits at pins & wire vertices (never shorts bare X-crossings).
 * 2. Deduplicates overlapping & 180°-folded hairpin segments.
 * 3. Prunes newly-created dead-end spurs ("çapak") while preserving intentional pre-existing stubs.
 * 4. Merges collinear straight chains back into minimal clean orthogonal polylines.
 */
export function normalizeSchematicWires(
  comps: SchematicComp[],
  wires: SchematicWire[],
  options?: { preserveDanglingKeys?: Set<string>; subcells?: SchematicSubcellLibrary }
): SchematicWire[] {
  const pinKeys = collectPinKeys(comps, options?.subcells);
  let segs = extractAtomicWireSegments(comps, wires, options?.subcells);
  if (segs.length === 0) return [];

  // Optional dead-spur pruning: removes any degree-1 non-pin stub that was NOT already dangling pre-drag!
  if (options?.preserveDanglingKeys) {
    const keepDangling = options.preserveDanglingKeys;
    let changed = true;
    while (changed) {
      changed = false;
      const deg = new Map<string, number>();
      for (const s of segs) {
        const ka = ptKey(s.a.x, s.a.y);
        const kb = ptKey(s.b.x, s.b.y);
        deg.set(ka, (deg.get(ka) ?? 0) + 1);
        deg.set(kb, (deg.get(kb) ?? 0) + 1);
      }
      const nextSegs = segs.filter((s) => {
        const ka = ptKey(s.a.x, s.a.y);
        const kb = ptKey(s.b.x, s.b.y);
        const deadA = (deg.get(ka) ?? 0) === 1 && !pinKeys.has(ka) && !keepDangling.has(ka);
        const deadB = (deg.get(kb) ?? 0) === 1 && !pinKeys.has(kb) && !keepDangling.has(kb);
        if (deadA || deadB) {
          changed = true;
          return false;
        }
        return true;
      });
      segs = nextSegs;
    }
  }

  if (segs.length === 0) return [];

  // Build adjacency graph for clean polyline reconstruction
  const ptByKey = new Map<string, { x: number; y: number }>();
  const adj = new Map<string, Array<{ toKey: string; edgeIdx: number }>>();
  const pushAdj = (from: string, to: string, edgeIdx: number) => {
    let arr = adj.get(from);
    if (!arr) {
      arr = [];
      adj.set(from, arr);
    }
    arr.push({ toKey: to, edgeIdx });
  };

  segs.forEach((s, idx) => {
    const ka = ptKey(s.a.x, s.a.y);
    const kb = ptKey(s.b.x, s.b.y);
    ptByKey.set(ka, s.a);
    ptByKey.set(kb, s.b);
    pushAdj(ka, kb, idx);
    pushAdj(kb, ka, idx);
  });

  // A node breaks a polyline chain if it's a junction (deg !== 2) or a component pin
  const isBreakNode = (k: string): boolean => {
    const deg = adj.get(k)?.length ?? 0;
    return deg !== 2 || pinKeys.has(k);
  };

  const usedEdge = new Uint8Array(segs.length);
  const outWires: SchematicWire[] = [];
  let wCounter = 1;

  const traceChain = (startKey: string, firstEdge: { toKey: string; edgeIdx: number }) => {
    usedEdge[firstEdge.edgeIdx] = 1;
    const pts: Array<{ x: number; y: number }> = [ptByKey.get(startKey)!];
    let curKey = firstEdge.toKey;
    pts.push(ptByKey.get(curKey)!);

    while (!isBreakNode(curKey)) {
      const neighbors = adj.get(curKey) ?? [];
      const next = neighbors.find((n) => !usedEdge[n.edgeIdx]);
      if (!next) break;
      usedEdge[next.edgeIdx] = 1;
      curKey = next.toKey;
      pts.push(ptByKey.get(curKey)!);
      if (curKey === startKey) break;
    }

    const simplified = simplifyOrthoPoints(pts, pinKeys);
    if (simplified.length >= 2) {
      outWires.push({ id: `w_n${wCounter++}`, points: simplified });
    }
  };

  // Pass 1: Trace all chains starting from endpoints, T-junctions, and pins
  for (const k of adj.keys()) {
    if (!isBreakNode(k)) continue;
    for (const edge of adj.get(k) ?? []) {
      if (!usedEdge[edge.edgeIdx]) {
        traceChain(k, edge);
      }
    }
  }

  // Pass 2: Trace any pure closed loops (all degree-2 cycles with no pins)
  for (const k of adj.keys()) {
    for (const edge of adj.get(k) ?? []) {
      if (!usedEdge[edge.edgeIdx]) {
        traceChain(k, edge);
      }
    }
  }

  return outWires;
}

/**
 * Industrial EDA-style Orthogonal Rubber-Band Wire Stretching!
 * When the user drags one or more schematic components (ports, MOSFETs, passives, supplies),
 * any wire connected to their pins stretches smoothly & orthogonally while preserving T-junctions.
 */
export function stretchSchematicWiresForDrag(
  initialComps: SchematicComp[],
  initialWires: SchematicWire[],
  movingIds: Set<string>,
  dx: number,
  dy: number,
  subcells?: SchematicSubcellLibrary
): SchematicWire[] {
  if (dx === 0 && dy === 0) return initialWires;
  const preExistingDangling = findDanglingWireEndpoints(initialComps, initialWires, subcells);

  const movedPinCoords: Array<{ x: number; y: number; key: string; comp: SchematicComp }> = [];
  const movedPinKeys = new Set<string>();
  const fixedPinKeys = new Set<string>();

  for (const c of initialComps) {
    const isMoving = movingIds.has(c.id);
    for (const wp of getWorldPins(c, subcells)) {
      const k = ptKey(wp.x, wp.y);
      if (isMoving) {
        movedPinKeys.add(k);
        movedPinCoords.push({ x: wp.x, y: wp.y, key: k, comp: c });
      } else {
        fixedPinKeys.add(k);
      }
    }
  }

  // Detect vertices shared by >=2 wires or hit by a T-junction from another wire
  const vertexWireCount = new Map<string, number>();
  for (const w of initialWires) {
    const seenInWire = new Set<string>();
    for (const p of w.points) {
      const k = ptKey(p.x, p.y);
      if (!seenInWire.has(k)) {
        seenInWire.add(k);
        vertexWireCount.set(k, (vertexWireCount.get(k) ?? 0) + 1);
      }
    }
  }
  const sharedJunctionKeys = new Set<string>();
  for (const [k, cnt] of vertexWireCount.entries()) {
    if (cnt >= 2) sharedJunctionKeys.add(k);
  }
  for (const wA of initialWires) {
    for (let i = 0; i < wA.points.length - 1; i++) {
      const a = wA.points[i];
      const b = wA.points[i + 1];
      for (const wB of initialWires) {
        if (wB.id === wA.id) continue;
        for (const q of wB.points) {
          if (pointOnOrthoSeg(q.x, q.y, a.x, a.y, b.x, b.y)) {
            sharedJunctionKeys.add(ptKey(q.x, q.y));
          }
        }
      }
    }
  }

  // Pre-split wire segments at interior T-junctions & fixed pins so dragging a device
  // NEVER tears a wire off a mid-segment tap (e.g. Current Mirror diode tie or OTA VOUT tap)!
  const splitAnchorPts: Array<{ x: number; y: number }> = [];
  const addedSplitKeys = new Set<string>();
  const registerSplitAnchor = (k: string) => {
    if (!addedSplitKeys.has(k)) {
      addedSplitKeys.add(k);
      const [ax, ay] = k.split(',').map(Number);
      splitAnchorPts.push({ x: ax, y: ay });
    }
  };
  for (const k of sharedJunctionKeys) registerSplitAnchor(k);
  for (const k of fixedPinKeys) registerSplitAnchor(k);

  const splitAtAnchors = (pts: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> => {
    const out: Array<{ x: number; y: number }> = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ak = ptKey(a.x, a.y);
      const bk = ptKey(b.x, b.y);
      const mids = splitAnchorPts.filter((q) => {
        const qk = ptKey(q.x, q.y);
        return qk !== ak && qk !== bk && pointOnOrthoSeg(q.x, q.y, a.x, a.y, b.x, b.y);
      });
      mids.sort((p1, p2) => Math.hypot(p1.x - a.x, p1.y - a.y) - Math.hypot(p2.x - a.x, p2.y - a.y));
      for (const m of mids) out.push({ x: m.x, y: m.y });
      out.push(b);
    }
    return out;
  };

  const endpointTouchedPins = new Set<string>();
  const stretchedWires: SchematicWire[] = [];

  const stretchOneEnd = (
    wireId: string,
    pts: Array<{ x: number; y: number }>,
    isStart: boolean
  ): Array<{ x: number; y: number }> => {
    const splitPts = splitAtAnchors(pts);
    const work = isStart ? splitPts.map((p) => ({ ...p })) : [...splitPts].reverse().map((p) => ({ ...p }));
    const origEnd = work[0];
    const origAdj = work[1];
    const newEnd = { x: origEnd.x + dx, y: origEnd.y + dy };
    const origEndKey = ptKey(origEnd.x, origEnd.y);
    const adjKey = ptKey(origAdj.x, origAdj.y);

    // If origEnd sits on the INTERIOR of another wire (a T-junction!), e.g. dragging a net_label
    // sitting on a bus junction, keep origEnd pinned on that wire so the T-junction NEVER disconnects!
    let origEndOnOtherWireInterior = false;
    for (const wOther of initialWires) {
      if (wOther.id === wireId) continue;
      for (let i = 0; i < wOther.points.length - 1; i++) {
        const a = wOther.points[i];
        const b = wOther.points[i + 1];
        if (
          pointOnOrthoSeg(origEnd.x, origEnd.y, a.x, a.y, b.x, b.y) &&
          origEndKey !== ptKey(a.x, a.y) &&
          origEndKey !== ptKey(b.x, b.y)
        ) {
          origEndOnOtherWireInterior = true;
          break;
        }
      }
      if (origEndOnOtherWireInterior) break;
    }

    const origEndPinned = origEndOnOtherWireInterior || fixedPinKeys.has(origEndKey);
    const wasHoriz = origEnd.y === origAdj.y && origEnd.x !== origAdj.x;
    const wasVert = origEnd.x === origAdj.x && origEnd.y !== origAdj.y;
    const adjIsFreeCorner =
      work.length >= 3 && !fixedPinKeys.has(adjKey) && !sharedJunctionKeys.has(adjKey);

    let updated: Array<{ x: number; y: number }>;
    if (origEndPinned) {
      updated =
        newEnd.x === origEnd.x || newEnd.y === origEnd.y
          ? [newEnd, origEnd, ...work.slice(1)]
          : [newEnd, { x: origEnd.x, y: newEnd.y }, origEnd, ...work.slice(1)];
    } else if ((wasHoriz && dy === 0) || (wasVert && dx === 0)) {
      // Pure axial stretch/shrink along existing wire direction
      updated = [newEnd, ...work.slice(1)];
    } else if (adjIsFreeCorner && wasHoriz) {
      // Slide adjacent free corner vertically to keep first segment purely horizontal
      updated = [newEnd, { x: origAdj.x, y: newEnd.y }, ...work.slice(2)];
    } else if (adjIsFreeCorner && wasVert) {
      // Slide adjacent free corner horizontally to keep first segment purely vertical
      updated = [newEnd, { x: newEnd.x, y: origAdj.y }, ...work.slice(2)];
    } else if (wasHoriz) {
      // Keep origAdj anchored (pinned terminal or T-junction); exit horizontally then bend 90°
      updated =
        newEnd.x === origAdj.x || newEnd.y === origAdj.y
          ? [newEnd, ...work.slice(1)]
          : [newEnd, { x: origAdj.x, y: newEnd.y }, ...work.slice(1)];
    } else if (wasVert) {
      // Keep origAdj anchored; exit vertically then bend 90°
      updated =
        newEnd.x === origAdj.x || newEnd.y === origAdj.y
          ? [newEnd, ...work.slice(1)]
          : [newEnd, { x: newEnd.x, y: origAdj.y }, ...work.slice(1)];
    } else {
      updated = [newEnd, { x: origAdj.x, y: newEnd.y }, ...work.slice(1)];
    }

    const restored = isStart ? updated : updated.reverse();
    return simplifyOrthoPoints(restored, sharedJunctionKeys);
  };

  for (const w of initialWires) {
    if (w.points.length < 2) {
      stretchedWires.push({ id: w.id, points: w.points.map((p) => ({ ...p })) });
      continue;
    }
    const startKey = ptKey(w.points[0].x, w.points[0].y);
    const endKey = ptKey(w.points[w.points.length - 1].x, w.points[w.points.length - 1].y);
    const startMoved = movedPinKeys.has(startKey);
    const endMoved = movedPinKeys.has(endKey);

    if (startMoved) endpointTouchedPins.add(startKey);
    if (endMoved) endpointTouchedPins.add(endKey);

    if (startMoved && endMoved) {
      stretchedWires.push({
        id: w.id,
        points: w.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      });
    } else if (startMoved) {
      const nextPts = stretchOneEnd(w.id, w.points, true);
      if (nextPts.length >= 2) {
        stretchedWires.push({ id: w.id, points: nextPts });
      }
    } else if (endMoved) {
      const nextPts = stretchOneEnd(w.id, w.points, false);
      if (nextPts.length >= 2) {
        stretchedWires.push({ id: w.id, points: nextPts });
      }
    } else {
      stretchedWires.push({ id: w.id, points: w.points.map((p) => ({ ...p })) });
    }
  }

  // Mid-segment T-junction attachment: if a dragged pin (e.g. a port/supply sitting directly on a bus)
  // was touching the interior of a wire segment, pull a clean orthogonal stub wire from that junction!
  let stubIdx = 0;
  for (const mp of movedPinCoords) {
    if (endpointTouchedPins.has(mp.key) || mp.comp.kind === 'net_label') continue;
    let sitsOnWire = false;
    for (const w of initialWires) {
      for (let i = 0; i < w.points.length - 1; i++) {
        if (
          pointOnOrthoSeg(
            mp.x,
            mp.y,
            w.points[i].x,
            w.points[i].y,
            w.points[i + 1].x,
            w.points[i + 1].y
          )
        ) {
          sitsOnWire = true;
          break;
        }
      }
      if (sitsOnWire) break;
    }
    const touchesFixedPin = fixedPinKeys.has(mp.key);
    if (sitsOnWire || touchesFixedPin) {
      const target = { x: mp.x + dx, y: mp.y + dy };
      const stubPts = makeManhattanPoints({ x: mp.x, y: mp.y }, target, 'hv');
      stretchedWires.push({
        id: `w_rb_${mp.comp.id}_${stubIdx++}`,
        points: stubPts,
      });
    }
  }

  const movedComps = initialComps.map((c) =>
    movingIds.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c
  );
  return normalizeSchematicWires(movedComps, stretchedWires, {
    preserveDanglingKeys: preExistingDangling,
    subcells,
  });
}

export interface ErcWarning {
  severity: 'error' | 'warn';
  message: string;
}

/**
 * Direct Orthogonal Wire Segment Sliding (interactive orthogonal schematic routing):
 * Slides the ENTIRE connected collinear wire trunk left/right (vertical) or up/down (horizontal)
 * while stretching/shrinking every touching perpendicular T-junction cleanly and pruning any
 * hairpin overlaps or dead-end stubs ("çapaklar") automatically!
 */
export function slideSchematicWireSegment(
  comps: SchematicComp[],
  initialWires: SchematicWire[],
  wireId: string,
  segIdx: number,
  dx: number,
  dy: number,
  subcells?: SchematicSubcellLibrary
): SchematicWire[] {
  const target = initialWires.find((w) => w.id === wireId);
  if (!target || segIdx < 0 || segIdx >= target.points.length - 1) return initialWires;

  const A = target.points[segIdx];
  const B = target.points[segIdx + 1];
  const isVertical = A.x === B.x && A.y !== B.y;
  const isHorizontal = A.y === B.y && A.x !== B.x;
  if (!isVertical && !isHorizontal) return initialWires;
  if (isVertical && dx === 0) return initialWires;
  if (isHorizontal && dy === 0) return initialWires;

  const pinKeys = collectPinKeys(comps, subcells);
  const preExistingDangling = findDanglingWireEndpoints(comps, initialWires, subcells);
  const atomicSegs = extractAtomicWireSegments(comps, initialWires, subcells);

  if (isVertical) {
    const x0 = A.x;
    const newX = x0 + dx;
    let trunkMinY = Math.min(A.y, B.y);
    let trunkMaxY = Math.max(A.y, B.y);

    // Expand across ALL connected collinear vertical segments on x === x0 (without crossing component pins!)
    // so dragging either half of a T-junction trunk slides the entire vertical bus cleanly together!
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const s of atomicSegs) {
        if (s.a.x !== x0 || s.b.x !== x0) continue;
        const sMin = Math.min(s.a.y, s.b.y);
        const sMax = Math.max(s.a.y, s.b.y);
        if (sMax === trunkMinY && !pinKeys.has(ptKey(x0, trunkMinY))) {
          trunkMinY = sMin;
          expanded = true;
        } else if (sMin === trunkMaxY && !pinKeys.has(ptKey(x0, trunkMaxY))) {
          trunkMaxY = sMax;
          expanded = true;
        } else if (sMin < trunkMaxY && sMax > trunkMinY) {
          if (sMin < trunkMinY) {
            trunkMinY = sMin;
            expanded = true;
          }
          if (sMax > trunkMaxY) {
            trunkMaxY = sMax;
            expanded = true;
          }
        }
      }
    }

    const nextWires: SchematicWire[] = [];
    let idx = 0;
    const pushSeg = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
      if (p1.x === p2.x && p1.y === p2.y) return;
      nextWires.push({ id: `w_s${idx++}`, points: [p1, p2] });
    };

    // Detect if vertical collinear segments continue outside the trunk at trunkMinY / trunkMaxY
    const hasOuterCollinear = (y: number) =>
      atomicSegs.some((s) => {
        if (s.a.x !== x0 || s.b.x !== x0) return false;
        const sMin = Math.min(s.a.y, s.b.y);
        const sMax = Math.max(s.a.y, s.b.y);
        return (sMax === y && sMin < trunkMinY) || (sMin === y && sMax > trunkMaxY);
      });

    for (const s of atomicSegs) {
      // Case 1: Segment belongs to the sliding vertical trunk
      if (s.a.x === x0 && s.b.x === x0) {
        const sMin = Math.min(s.a.y, s.b.y);
        const sMax = Math.max(s.a.y, s.b.y);
        if (sMin >= trunkMinY && sMax <= trunkMaxY) {
          pushSeg({ x: newX, y: s.a.y }, { x: newX, y: s.b.y });
          // Bridge back to any pin sitting directly on this trunk!
          if (pinKeys.has(ptKey(x0, s.a.y))) pushSeg({ x: x0, y: s.a.y }, { x: newX, y: s.a.y });
          if (pinKeys.has(ptKey(x0, s.b.y))) pushSeg({ x: x0, y: s.b.y }, { x: newX, y: s.b.y });
          continue;
        }
      }

      // Case 2: Horizontal segment touching the sliding trunk at a non-pin point -> stretch/shrink cleanly!
      if (s.a.y === s.b.y && s.a.y >= trunkMinY && s.a.y <= trunkMaxY) {
        const y = s.a.y;
        const aOnTrunk = s.a.x === x0 && !pinKeys.has(ptKey(x0, y));
        const bOnTrunk = s.b.x === x0 && !pinKeys.has(ptKey(x0, y));
        if (aOnTrunk && !bOnTrunk) {
          pushSeg({ x: newX, y }, s.b);
          continue;
        }
        if (bOnTrunk && !aOnTrunk) {
          pushSeg(s.a, { x: newX, y });
          continue;
        }
      }

      // Case 3: Unrelated segment stays untouched
      pushSeg(s.a, s.b);
    }

    // Bridge back if collinear vertical segments continue beyond a pin-stopped trunk boundary
    if (hasOuterCollinear(trunkMinY)) {
      pushSeg({ x: x0, y: trunkMinY }, { x: newX, y: trunkMinY });
    }
    if (hasOuterCollinear(trunkMaxY)) {
      pushSeg({ x: x0, y: trunkMaxY }, { x: newX, y: trunkMaxY });
    }

    // Preserve intentional pre-existing open wire tips that rode along the sliding vertical trunk
    const shiftedDangling = new Set<string>(preExistingDangling);
    for (const k of preExistingDangling) {
      const [kx, ky] = k.split(',').map(Number);
      if (kx === x0 && ky >= trunkMinY && ky <= trunkMaxY) {
        shiftedDangling.add(ptKey(newX, ky));
      }
    }

    return normalizeSchematicWires(comps, nextWires, {
      preserveDanglingKeys: shiftedDangling,
      subcells,
    });
  } else {
    const y0 = A.y;
    const newY = y0 + dy;
    let trunkMinX = Math.min(A.x, B.x);
    let trunkMaxX = Math.max(A.x, B.x);

    // Expand across ALL connected collinear horizontal segments on y === y0 (without crossing component pins!)
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const s of atomicSegs) {
        if (s.a.y !== y0 || s.b.y !== y0) continue;
        const sMin = Math.min(s.a.x, s.b.x);
        const sMax = Math.max(s.a.x, s.b.x);
        if (sMax === trunkMinX && !pinKeys.has(ptKey(trunkMinX, y0))) {
          trunkMinX = sMin;
          expanded = true;
        } else if (sMin === trunkMaxX && !pinKeys.has(ptKey(trunkMaxX, y0))) {
          trunkMaxX = sMax;
          expanded = true;
        } else if (sMin < trunkMaxX && sMax > trunkMinX) {
          if (sMin < trunkMinX) {
            trunkMinX = sMin;
            expanded = true;
          }
          if (sMax > trunkMaxX) {
            trunkMaxX = sMax;
            expanded = true;
          }
        }
      }
    }

    const nextWires: SchematicWire[] = [];
    let idx = 0;
    const pushSeg = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
      if (p1.x === p2.x && p1.y === p2.y) return;
      nextWires.push({ id: `w_s${idx++}`, points: [p1, p2] });
    };

    const hasOuterCollinear = (x: number) =>
      atomicSegs.some((s) => {
        if (s.a.y !== y0 || s.b.y !== y0) return false;
        const sMin = Math.min(s.a.x, s.b.x);
        const sMax = Math.max(s.a.x, s.b.x);
        return (sMax === x && sMin < trunkMinX) || (sMin === x && sMax > trunkMaxX);
      });

    for (const s of atomicSegs) {
      // Case 1: Segment belongs to the sliding horizontal trunk
      if (s.a.y === y0 && s.b.y === y0) {
        const sMin = Math.min(s.a.x, s.b.x);
        const sMax = Math.max(s.a.x, s.b.x);
        if (sMin >= trunkMinX && sMax <= trunkMaxX) {
          pushSeg({ x: s.a.x, y: newY }, { x: s.b.x, y: newY });
          if (pinKeys.has(ptKey(s.a.x, y0))) pushSeg({ x: s.a.x, y: y0 }, { x: s.a.x, y: newY });
          if (pinKeys.has(ptKey(s.b.x, y0))) pushSeg({ x: s.b.x, y: y0 }, { x: s.b.x, y: newY });
          continue;
        }
      }

      // Case 2: Vertical segment touching the sliding trunk at a non-pin point -> stretch/shrink cleanly!
      if (s.a.x === s.b.x && s.a.x >= trunkMinX && s.a.x <= trunkMaxX) {
        const x = s.a.x;
        const aOnTrunk = s.a.y === y0 && !pinKeys.has(ptKey(x, y0));
        const bOnTrunk = s.b.y === y0 && !pinKeys.has(ptKey(x, y0));
        if (aOnTrunk && !bOnTrunk) {
          pushSeg({ x, y: newY }, s.b);
          continue;
        }
        if (bOnTrunk && !aOnTrunk) {
          pushSeg(s.a, { x, y: newY });
          continue;
        }
      }

      // Case 3: Unrelated segment stays untouched
      pushSeg(s.a, s.b);
    }

    if (hasOuterCollinear(trunkMinX)) {
      pushSeg({ x: trunkMinX, y: y0 }, { x: trunkMinX, y: newY });
    }
    if (hasOuterCollinear(trunkMaxX)) {
      pushSeg({ x: trunkMaxX, y: y0 }, { x: trunkMaxX, y: newY });
    }

    // Preserve intentional pre-existing open wire tips that rode along the sliding horizontal trunk
    const shiftedDangling = new Set<string>(preExistingDangling);
    for (const k of preExistingDangling) {
      const [kx, ky] = k.split(',').map(Number);
      if (ky === y0 && kx >= trunkMinX && kx <= trunkMaxX) {
        shiftedDangling.add(ptKey(kx, newY));
      }
    }

    return normalizeSchematicWires(comps, nextWires, {
      preserveDanglingKeys: shiftedDangling,
      subcells,
    });
  }
}

/**
 * Full Hierarchical Connectivity Extractor + Dual SPICE Emitter (.subckt/X + Flat) + ERC!
 * Backward-compatible wrapper around `analyzeHierarchicalSchematic`.
 */
export function analyzeSchematic(
  comps: SchematicComp[],
  wires: SchematicWire[],
  cellName: string,
  tech: TechFile,
  subcells: SchematicSubcellLibrary = {}
): HierarchicalAnalysisResult {
  return analyzeHierarchicalSchematic(comps, wires, cellName, tech, subcells);
}

export interface SchematicTemplate {
  id: string;
  label: string;
  cellName: string;
  comps: SchematicComp[];
  wires: SchematicWire[];
}

export const SCHEMATIC_TEMPLATES: SchematicTemplate[] = [
  {
    id: 'inv',
    label: 'CMOS Inverter',
    cellName: 'SCH_INVERTER',
    comps: [
      { id: 'c_vdd', kind: 'vdd', name: 'VDD', x: 360, y: 80, rot90: 0, flipX: false },
      { id: 'c_gnd', kind: 'gnd', name: 'GND', x: 360, y: 420, rot90: 0, flipX: false },
      { id: 'c_in', kind: 'port_in', name: 'IN', x: 160, y: 240, rot90: 0, flipX: false },
      { id: 'c_out', kind: 'port_out', name: 'OUT', x: 540, y: 240, rot90: 0, flipX: false },
      { id: 'c_p1', kind: 'pmos', name: 'MP1', x: 360, y: 160, rot90: 0, flipX: false, wLambda: 8, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_n1', kind: 'nmos', name: 'MN1', x: 360, y: 320, rot90: 0, flipX: false, wLambda: 6, lLambda: 2, bulkNet: 'GND' },
    ],
    wires: [
      { id: 'w1', points: [{ x: 360, y: 100 }, { x: 360, y: 120 }] },
      { id: 'w2', points: [{ x: 360, y: 200 }, { x: 360, y: 280 }] },
      { id: 'w3', points: [{ x: 360, y: 360 }, { x: 360, y: 400 }] },
      { id: 'w4', points: [{ x: 200, y: 240 }, { x: 280, y: 240 }, { x: 280, y: 160 }, { x: 320, y: 160 }] },
      { id: 'w5', points: [{ x: 280, y: 240 }, { x: 280, y: 320 }, { x: 320, y: 320 }] },
      { id: 'w6', points: [{ x: 360, y: 240 }, { x: 500, y: 240 }] },
    ],
  },
  {
    id: 'nand2',
    label: '2-Input NAND',
    cellName: 'SCH_NAND2',
    comps: [
      { id: 'c_vdd', kind: 'vdd', name: 'VDD', x: 380, y: 60, rot90: 0, flipX: false },
      { id: 'c_gnd', kind: 'gnd', name: 'GND', x: 380, y: 480, rot90: 0, flipX: false },
      { id: 'c_a', kind: 'port_in', name: 'A', x: 120, y: 160, rot90: 0, flipX: false },
      { id: 'c_b', kind: 'port_in', name: 'B', x: 120, y: 380, rot90: 0, flipX: false },
      { id: 'c_out', kind: 'port_out', name: 'OUT', x: 600, y: 240, rot90: 0, flipX: false },
      { id: 'c_p1', kind: 'pmos', name: 'MP1', x: 300, y: 160, rot90: 0, flipX: false, wLambda: 8, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_p2', kind: 'pmos', name: 'MP2', x: 460, y: 160, rot90: 0, flipX: false, wLambda: 8, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_n1', kind: 'nmos', name: 'MN1', x: 380, y: 300, rot90: 0, flipX: false, wLambda: 8, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_n2', kind: 'nmos', name: 'MN2', x: 380, y: 400, rot90: 0, flipX: false, wLambda: 8, lLambda: 2, bulkNet: 'GND' },
    ],
    wires: [
      { id: 'w1', points: [{ x: 300, y: 120 }, { x: 300, y: 80 }, { x: 460, y: 80 }, { x: 460, y: 120 }] },
      { id: 'w2', points: [{ x: 300, y: 200 }, { x: 300, y: 240 }, { x: 460, y: 240 }, { x: 460, y: 200 }] },
      { id: 'w3', points: [{ x: 380, y: 240 }, { x: 380, y: 260 }] },
      { id: 'w4', points: [{ x: 460, y: 240 }, { x: 560, y: 240 }] },
      { id: 'w5', points: [{ x: 380, y: 340 }, { x: 380, y: 360 }] },
      { id: 'w6', points: [{ x: 380, y: 440 }, { x: 380, y: 460 }] },
      { id: 'w7', points: [{ x: 160, y: 160 }, { x: 260, y: 160 }] },
      { id: 'w8', points: [{ x: 220, y: 160 }, { x: 220, y: 300 }, { x: 340, y: 300 }] },
      { id: 'w9', points: [{ x: 160, y: 380 }, { x: 300, y: 380 }, { x: 300, y: 400 }, { x: 340, y: 400 }] },
      { id: 'w10', points: [{ x: 420, y: 160 }, { x: 400, y: 160 }, { x: 400, y: 220 }, { x: 260, y: 220 }, { x: 260, y: 380 }] },
    ],
  },
  {
    id: 'nor2',
    label: '2-Input NOR',
    cellName: 'SCH_NOR2',
    comps: [
      { id: 'c_vdd', kind: 'vdd', name: 'VDD', x: 380, y: 40, rot90: 0, flipX: false },
      { id: 'c_gnd', kind: 'gnd', name: 'GND', x: 380, y: 480, rot90: 0, flipX: false },
      { id: 'c_a', kind: 'port_in', name: 'A', x: 120, y: 120, rot90: 0, flipX: false },
      { id: 'c_b', kind: 'port_in', name: 'B', x: 120, y: 220, rot90: 0, flipX: false },
      { id: 'c_out', kind: 'port_out', name: 'OUT', x: 600, y: 300, rot90: 0, flipX: false },
      { id: 'c_p1', kind: 'pmos', name: 'MP1', x: 380, y: 120, rot90: 0, flipX: false, wLambda: 10, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_p2', kind: 'pmos', name: 'MP2', x: 380, y: 220, rot90: 0, flipX: false, wLambda: 10, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_n1', kind: 'nmos', name: 'MN1', x: 300, y: 380, rot90: 0, flipX: false, wLambda: 6, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_n2', kind: 'nmos', name: 'MN2', x: 460, y: 380, rot90: 0, flipX: false, wLambda: 6, lLambda: 2, bulkNet: 'GND' },
    ],
    wires: [
      { id: 'w1', points: [{ x: 380, y: 60 }, { x: 380, y: 80 }] },
      { id: 'w2', points: [{ x: 380, y: 160 }, { x: 380, y: 180 }] },
      { id: 'w3', points: [{ x: 380, y: 260 }, { x: 380, y: 300 }, { x: 560, y: 300 }] },
      { id: 'w4', points: [{ x: 300, y: 340 }, { x: 300, y: 300 }, { x: 460, y: 300 }, { x: 460, y: 340 }] },
      { id: 'w5', points: [{ x: 300, y: 420 }, { x: 300, y: 460 }, { x: 460, y: 460 }, { x: 460, y: 420 }] },
      { id: 'w6', points: [{ x: 160, y: 120 }, { x: 340, y: 120 }] },
      { id: 'w7', points: [{ x: 220, y: 120 }, { x: 220, y: 380 }, { x: 260, y: 380 }] },
      { id: 'w8', points: [{ x: 160, y: 220 }, { x: 340, y: 220 }] },
      { id: 'w9', points: [{ x: 260, y: 220 }, { x: 260, y: 280 }, { x: 420, y: 280 }, { x: 420, y: 380 }] },
    ],
  },
  {
    id: 'mirror',
    label: 'Current Mirror (1:2)',
    cellName: 'SCH_CURR_MIRROR',
    comps: [
      { id: 'c_gnd', kind: 'gnd', name: 'GND', x: 360, y: 420, rot90: 0, flipX: false },
      { id: 'c_iref', kind: 'port_in', name: 'IREF', x: 160, y: 160, rot90: 0, flipX: false },
      { id: 'c_iout', kind: 'port_out', name: 'IOUT', x: 560, y: 160, rot90: 0, flipX: false },
      { id: 'c_n1', kind: 'nmos', name: 'MN1', x: 280, y: 280, rot90: 0, flipX: true, wLambda: 8, lLambda: 4, bulkNet: 'GND' },
      { id: 'c_n2', kind: 'nmos', name: 'MN2', x: 440, y: 280, rot90: 0, flipX: false, wLambda: 16, lLambda: 4, bulkNet: 'GND' },
    ],
    wires: [
      { id: 'w1', points: [{ x: 200, y: 160 }, { x: 280, y: 160 }, { x: 280, y: 240 }] },
      { id: 'w2', points: [{ x: 320, y: 280 }, { x: 400, y: 280 }] },
      { id: 'w3', points: [{ x: 280, y: 200 }, { x: 360, y: 200 }, { x: 360, y: 280 }] },
      { id: 'w4', points: [{ x: 440, y: 240 }, { x: 440, y: 160 }, { x: 520, y: 160 }] },
      { id: 'w5', points: [{ x: 280, y: 320 }, { x: 280, y: 400 }, { x: 440, y: 400 }, { x: 440, y: 320 }] },
    ],
  },
  {
    id: 'ota5t',
    label: '5T Diff Pair OTA',
    cellName: 'SCH_5T_OTA',
    comps: [
      { id: 'c_vdd', kind: 'vdd', name: 'VDD', x: 400, y: 40, rot90: 0, flipX: false },
      { id: 'c_gnd', kind: 'gnd', name: 'GND', x: 400, y: 480, rot90: 0, flipX: false },
      { id: 'c_vip', kind: 'port_in', name: 'VIP', x: 100, y: 260, rot90: 0, flipX: false },
      { id: 'c_vin', kind: 'port_in', name: 'VIN', x: 700, y: 260, rot90: 0, flipX: true },
      { id: 'c_vb', kind: 'port_in', name: 'VBIAS', x: 180, y: 400, rot90: 0, flipX: false },
      { id: 'c_vo', kind: 'port_out', name: 'VOUT', x: 700, y: 180, rot90: 0, flipX: false },
      { id: 'c_p1', kind: 'pmos', name: 'MP1', x: 260, y: 120, rot90: 0, flipX: true, wLambda: 10, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_p2', kind: 'pmos', name: 'MP2', x: 540, y: 120, rot90: 0, flipX: false, wLambda: 10, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_n1', kind: 'nmos', name: 'MN1', x: 260, y: 260, rot90: 0, flipX: false, wLambda: 10, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_n2', kind: 'nmos', name: 'MN2', x: 540, y: 260, rot90: 0, flipX: true, wLambda: 10, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_nt', kind: 'nmos', name: 'MTAIL', x: 400, y: 400, rot90: 0, flipX: false, wLambda: 12, lLambda: 2, bulkNet: 'GND' },
    ],
    wires: [
      { id: 'w1', points: [{ x: 260, y: 80 }, { x: 260, y: 60 }, { x: 540, y: 60 }, { x: 540, y: 80 }] },
      { id: 'w2', points: [{ x: 300, y: 120 }, { x: 500, y: 120 }] },
      { id: 'w3', points: [{ x: 260, y: 160 }, { x: 260, y: 220 }] },
      { id: 'w4', points: [{ x: 260, y: 180 }, { x: 360, y: 180 }, { x: 360, y: 120 }] },
      { id: 'w5', points: [{ x: 540, y: 160 }, { x: 540, y: 220 }] },
      { id: 'w6', points: [{ x: 540, y: 180 }, { x: 660, y: 180 }] },
      { id: 'w7', points: [{ x: 140, y: 260 }, { x: 220, y: 260 }] },
      { id: 'w8', points: [{ x: 660, y: 260 }, { x: 580, y: 260 }] },
      { id: 'w9', points: [{ x: 260, y: 300 }, { x: 260, y: 340 }, { x: 540, y: 340 }, { x: 540, y: 300 }] },
      { id: 'w10', points: [{ x: 400, y: 340 }, { x: 400, y: 360 }] },
      { id: 'w11', points: [{ x: 220, y: 400 }, { x: 360, y: 400 }] },
      { id: 'w12', points: [{ x: 400, y: 440 }, { x: 400, y: 460 }] },
    ],
  },
  {
    id: 'sram6t',
    label: '6T SRAM Bitcell',
    cellName: 'SCH_6T_SRAM',
    comps: [
      { id: 'c_vdd', kind: 'vdd', name: 'VDD', x: 440, y: 40, rot90: 0, flipX: false },
      { id: 'c_gnd', kind: 'gnd', name: 'GND', x: 440, y: 440, rot90: 0, flipX: false },
      { id: 'c_bl', kind: 'port_in', name: 'BL', x: 40, y: 240, rot90: 0, flipX: false },
      { id: 'c_blb', kind: 'port_out', name: 'BLB', x: 840, y: 240, rot90: 0, flipX: false },
      { id: 'c_wl', kind: 'port_in', name: 'WL', x: 40, y: 140, rot90: 0, flipX: false },
      { id: 'c_pl', kind: 'pmos', name: 'MPL', x: 320, y: 140, rot90: 0, flipX: true, wLambda: 6, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_nl', kind: 'nmos', name: 'MNL', x: 320, y: 340, rot90: 0, flipX: true, wLambda: 8, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_pr', kind: 'pmos', name: 'MPR', x: 560, y: 140, rot90: 0, flipX: false, wLambda: 6, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_nr', kind: 'nmos', name: 'MNR', x: 560, y: 340, rot90: 0, flipX: false, wLambda: 8, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_al', kind: 'nmos', name: 'MAL', x: 180, y: 240, rot90: 1, flipX: false, wLambda: 6, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_ar', kind: 'nmos', name: 'MAR', x: 700, y: 240, rot90: 1, flipX: false, wLambda: 6, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_q', kind: 'net_label', name: 'Q', x: 320, y: 240, rot90: 0, flipX: false },
      { id: 'c_qb', kind: 'net_label', name: 'QB', x: 560, y: 240, rot90: 0, flipX: false },
    ],
    wires: [
      { id: 'w1', points: [{ x: 320, y: 100 }, { x: 320, y: 60 }, { x: 560, y: 60 }, { x: 560, y: 100 }] },
      { id: 'w2', points: [{ x: 320, y: 380 }, { x: 320, y: 420 }, { x: 560, y: 420 }, { x: 560, y: 380 }] },
      { id: 'w3', points: [{ x: 320, y: 180 }, { x: 320, y: 300 }] },
      { id: 'w4', points: [{ x: 560, y: 180 }, { x: 560, y: 300 }] },
      // Cross-coupled inverter feedback Q -> right gates, QB -> left gates
      { id: 'w5', points: [{ x: 320, y: 220 }, { x: 480, y: 220 }, { x: 480, y: 140 }, { x: 520, y: 140 }] },
      { id: 'w6', points: [{ x: 480, y: 220 }, { x: 480, y: 340 }, { x: 520, y: 340 }] },
      { id: 'w7', points: [{ x: 560, y: 260 }, { x: 400, y: 260 }, { x: 400, y: 140 }, { x: 360, y: 140 }] },
      { id: 'w8', points: [{ x: 400, y: 260 }, { x: 400, y: 340 }, { x: 360, y: 340 }] },
      // Access transistors BL -> Q, QB -> BLB, WL -> both access gates
      { id: 'w9', points: [{ x: 80, y: 240 }, { x: 140, y: 240 }] },
      { id: 'w10', points: [{ x: 220, y: 240 }, { x: 320, y: 240 }] },
      { id: 'w11', points: [{ x: 560, y: 240 }, { x: 660, y: 240 }] },
      { id: 'w12', points: [{ x: 740, y: 240 }, { x: 800, y: 240 }] },
      { id: 'w13', points: [{ x: 80, y: 140 }, { x: 180, y: 140 }, { x: 180, y: 200 }] },
      { id: 'w14', points: [{ x: 180, y: 140 }, { x: 180, y: 20 }, { x: 700, y: 20 }, { x: 700, y: 200 }] },
    ],
  },
  {
    id: 'miller_opamp',
    label: '2-Stage Miller Op-Amp',
    cellName: 'SCH_MILLER_OPAMP',
    comps: [
      { id: 'c_vdd', kind: 'vdd', name: 'VDD', x: 440, y: 40, rot90: 0, flipX: false },
      { id: 'c_gnd', kind: 'gnd', name: 'GND', x: 440, y: 500, rot90: 0, flipX: false },
      { id: 'c_vip', kind: 'port_in', name: 'VIP', x: 80, y: 280, rot90: 0, flipX: false },
      { id: 'c_vin', kind: 'port_in', name: 'VIN', x: 560, y: 280, rot90: 0, flipX: true },
      { id: 'c_vb', kind: 'port_in', name: 'VBIAS', x: 140, y: 400, rot90: 0, flipX: false },
      { id: 'c_vb2', kind: 'net_label', name: 'VBIAS', x: 700, y: 400, rot90: 0, flipX: false },
      { id: 'c_vo', kind: 'port_out', name: 'VOUT', x: 880, y: 260, rot90: 0, flipX: false },
      // Stage 1: 5T Differential Pair OTA
      { id: 'c_p1', kind: 'pmos', name: 'MP1', x: 200, y: 120, rot90: 0, flipX: true, wLambda: 10, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_p2', kind: 'pmos', name: 'MP2', x: 440, y: 120, rot90: 0, flipX: false, wLambda: 10, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_n1', kind: 'nmos', name: 'MN1', x: 200, y: 280, rot90: 0, flipX: false, wLambda: 10, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_n2', kind: 'nmos', name: 'MN2', x: 440, y: 280, rot90: 0, flipX: true, wLambda: 10, lLambda: 2, bulkNet: 'GND' },
      { id: 'c_nt', kind: 'nmos', name: 'MTAIL', x: 320, y: 400, rot90: 0, flipX: false, wLambda: 12, lLambda: 2, bulkNet: 'GND' },
      // Stage 2: Common-Source Output Gain Stage
      { id: 'c_p3', kind: 'pmos', name: 'MP3', x: 780, y: 140, rot90: 0, flipX: false, wLambda: 12, lLambda: 2, bulkNet: 'VDD' },
      { id: 'c_n3', kind: 'nmos', name: 'MN3', x: 780, y: 400, rot90: 0, flipX: false, wLambda: 12, lLambda: 2, bulkNet: 'GND' },
      // Miller Compensation Network (Nulling Resistor Rz + MIM Capacitor Cc)
      { id: 'c_rz', kind: 'res', name: 'RZ', x: 560, y: 200, rot90: 1, flipX: false, value: '2k' },
      { id: 'c_cc', kind: 'cap', name: 'CC', x: 660, y: 200, rot90: 1, flipX: false, value: '200f' },
      { id: 'c_v1', kind: 'net_label', name: 'V1', x: 380, y: 200, rot90: 0, flipX: false },
    ],
    wires: [
      // VDD & GND distribution buses
      { id: 'w1', points: [{ x: 200, y: 80 }, { x: 200, y: 60 }, { x: 780, y: 60 }, { x: 780, y: 100 }] },
      { id: 'w2', points: [{ x: 440, y: 60 }, { x: 440, y: 80 }] },
      { id: 'w3', points: [{ x: 320, y: 440 }, { x: 320, y: 480 }, { x: 780, y: 480 }, { x: 780, y: 440 }] },
      // Active PMOS load mirror + diode tie
      { id: 'w4', points: [{ x: 240, y: 120 }, { x: 400, y: 120 }] },
      { id: 'w5', points: [{ x: 200, y: 160 }, { x: 200, y: 240 }] },
      { id: 'w6', points: [{ x: 200, y: 180 }, { x: 300, y: 180 }, { x: 300, y: 120 }] },
      // Stage 1 output V1 -> MP3 gate & Miller Rz-Cc branch
      { id: 'w7', points: [{ x: 440, y: 160 }, { x: 440, y: 240 }] },
      { id: 'w8', points: [{ x: 440, y: 200 }, { x: 520, y: 200 }] },
      { id: 'w20', points: [{ x: 380, y: 200 }, { x: 440, y: 200 }] },
      { id: 'w9', points: [{ x: 480, y: 200 }, { x: 480, y: 140 }, { x: 740, y: 140 }] },
      { id: 'w10', points: [{ x: 600, y: 200 }, { x: 620, y: 200 }] },
      { id: 'w11', points: [{ x: 700, y: 200 }, { x: 780, y: 200 }] },
      // Diff pair inputs + tail node
      { id: 'w12', points: [{ x: 120, y: 280 }, { x: 160, y: 280 }] },
      { id: 'w13', points: [{ x: 520, y: 280 }, { x: 480, y: 280 }] },
      { id: 'w14', points: [{ x: 200, y: 320 }, { x: 200, y: 340 }, { x: 440, y: 340 }, { x: 440, y: 320 }] },
      { id: 'w15', points: [{ x: 320, y: 340 }, { x: 320, y: 360 }] },
      { id: 'w16', points: [{ x: 180, y: 400 }, { x: 280, y: 400 }] },
      // Stage 2 bias + output VOUT
      { id: 'w17', points: [{ x: 700, y: 400 }, { x: 740, y: 400 }] },
      { id: 'w18', points: [{ x: 780, y: 180 }, { x: 780, y: 360 }] },
      { id: 'w19', points: [{ x: 780, y: 260 }, { x: 840, y: 260 }] },
    ],
  },
];

/**
 * Builds the default ready-to-use Hierarchical Subcell Library (6 standard CMOS & Analog building blocks)
 * directly from `SCHEMATIC_TEMPLATES`, complete with auto-inferred 20px-grid block symbols!
 */
export function buildDefaultSubcellLibrary(): SchematicSubcellLibrary {
  const lib: SchematicSubcellLibrary = {};
  const specs: Array<{ tplId: string; id: string; style: SymbolStyle; accent: string; desc: string }> = [
    { tplId: 'inv', id: 'sub_cmos_inverter', style: 'inv', accent: '#38bdf8', desc: '2T CMOS Inverter (NOT)' },
    { tplId: 'nand2', id: 'sub_cmos_nand2', style: 'nand', accent: '#34d399', desc: '4T 2-Input CMOS NAND' },
    { tplId: 'nor2', id: 'sub_cmos_nor2', style: 'nor', accent: '#fb923c', desc: '4T 2-Input CMOS NOR' },
    { tplId: 'mirror', id: 'sub_current_mirror', style: 'ic_block', accent: '#f472b6', desc: '1:2 NMOS Current Mirror' },
    { tplId: 'ota5t', id: 'sub_ota_5t', style: 'opamp', accent: '#a78bfa', desc: '5T Differential Pair OTA' },
    { tplId: 'miller_opamp', id: 'sub_miller_opamp', style: 'opamp', accent: '#facc15', desc: '2-Stage Miller Op-Amp (Rz+Cc)' },
  ];
  for (const sp of specs) {
    const tpl = SCHEMATIC_TEMPLATES.find((t) => t.id === sp.tplId);
    if (!tpl) continue;
    const def = createSubcellFromSheet(tpl.cellName, tpl.comps, tpl.wires, lib, {
      id: sp.id,
      symbolStyle: sp.style,
      accentColor: sp.accent,
      description: sp.desc,
    });
    lib[def.id] = def;
  }
  return lib;
}

export interface HierarchicalSchematicTemplate {
  id: string;
  label: string;
  cellName: string;
  build: (baseLib: SchematicSubcellLibrary) => {
    comps: SchematicComp[];
    wires: SchematicWire[];
    subcells: SchematicSubcellLibrary;
  };
}

export const HIERARCHICAL_SCHEMATIC_TEMPLATES: HierarchicalSchematicTemplate[] = [
  {
    id: 'ring_osc_blocks',
    label: '3-Stage Ring Osc (3× INV Blocks)',
    cellName: 'RING_OSC_3STG',
    build: (baseLib) => {
      const lib = { ...buildDefaultSubcellLibrary(), ...baseLib };
      const inv = lib['sub_cmos_inverter'];
      const u1 = { ...makeSubcellInstanceComp(inv, 'U1', 240, 220), id: 'h_u1' };
      const u2 = { ...makeSubcellInstanceComp(inv, 'U2', 440, 220), id: 'h_u2' };
      const u3 = { ...makeSubcellInstanceComp(inv, 'U3', 640, 220), id: 'h_u3' };
      const comps: SchematicComp[] = [
        u1,
        u2,
        u3,
        { id: 'h_vdd', kind: 'vdd', name: 'VDD', x: 440, y: 100, rot90: 0, flipX: false },
        { id: 'h_gnd', kind: 'gnd', name: 'GND', x: 440, y: 320, rot90: 0, flipX: false },
        { id: 'h_out', kind: 'port_out', name: 'OSC_OUT', x: 800, y: 220, rot90: 0, flipX: false },
        { id: 'h_s1', kind: 'net_label', name: 'S1', x: 340, y: 220, rot90: 0, flipX: false },
        { id: 'h_s2', kind: 'net_label', name: 'S2', x: 540, y: 220, rot90: 0, flipX: false },
      ];
      const wires: SchematicWire[] = [
        { id: 'hw1', points: [{ x: 300, y: 220 }, { x: 380, y: 220 }] },
        { id: 'hw2', points: [{ x: 500, y: 220 }, { x: 580, y: 220 }] },
        { id: 'hw3', points: [{ x: 700, y: 220 }, { x: 760, y: 220 }] },
        {
          id: 'hw_fb',
          points: [
            { x: 720, y: 220 },
            { x: 720, y: 380 },
            { x: 140, y: 380 },
            { x: 140, y: 220 },
            { x: 180, y: 220 },
          ],
        },
        { id: 'hw_vdd', points: [{ x: 240, y: 160 }, { x: 240, y: 120 }, { x: 640, y: 120 }, { x: 640, y: 160 }] },
        { id: 'hw_vdd2', points: [{ x: 440, y: 120 }, { x: 440, y: 160 }] },
        { id: 'hw_gnd', points: [{ x: 240, y: 280 }, { x: 240, y: 300 }, { x: 640, y: 300 }, { x: 640, y: 280 }] },
        { id: 'hw_gnd2', points: [{ x: 440, y: 280 }, { x: 440, y: 300 }] },
      ];
      return { comps, wires, subcells: lib };
    },
  },
  {
    id: 'buffered_ota_blocks',
    label: 'Buffered OTA (OTA + INV + CL)',
    cellName: 'BUFFERED_OTA_AMP',
    build: (baseLib) => {
      const lib = { ...buildDefaultSubcellLibrary(), ...baseLib };
      const ota = lib['sub_ota_5t'];
      const inv = lib['sub_cmos_inverter'];
      const uOta = { ...makeSubcellInstanceComp(ota, 'U_OTA', 280, 240), id: 'h_ota' };
      const uBuf = { ...makeSubcellInstanceComp(inv, 'U_BUF', 520, 240), id: 'h_buf' };
      const comps: SchematicComp[] = [
        uOta,
        uBuf,
        { id: 'h_cl', kind: 'cap', name: 'CL', x: 660, y: 300, rot90: 0, flipX: false, value: '100f' },
        { id: 'h_vip', kind: 'port_in', name: 'VIP', x: 120, y: 200, rot90: 0, flipX: false },
        { id: 'h_vin', kind: 'port_in', name: 'VIN', x: 120, y: 240, rot90: 0, flipX: false },
        { id: 'h_vb', kind: 'port_in', name: 'VBIAS', x: 120, y: 280, rot90: 0, flipX: false },
        { id: 'h_vout', kind: 'port_out', name: 'VOUT', x: 760, y: 240, rot90: 0, flipX: false },
        { id: 'h_vdd', kind: 'vdd', name: 'VDD', x: 400, y: 100, rot90: 0, flipX: false },
        { id: 'h_gnd', kind: 'gnd', name: 'GND', x: 460, y: 380, rot90: 0, flipX: false },
      ];
      const wires: SchematicWire[] = [
        { id: 'bw1', points: [{ x: 160, y: 200 }, { x: 200, y: 200 }] },
        { id: 'bw2', points: [{ x: 160, y: 240 }, { x: 200, y: 240 }] },
        { id: 'bw3', points: [{ x: 160, y: 280 }, { x: 200, y: 280 }] },
        { id: 'bw4', points: [{ x: 360, y: 240 }, { x: 460, y: 240 }] },
        { id: 'bw5', points: [{ x: 580, y: 240 }, { x: 720, y: 240 }] },
        { id: 'bw6', points: [{ x: 660, y: 240 }, { x: 660, y: 260 }] },
        { id: 'bw_vdd', points: [{ x: 280, y: 160 }, { x: 280, y: 120 }, { x: 520, y: 120 }, { x: 520, y: 180 }] },
        { id: 'bw_gnd', points: [{ x: 280, y: 320 }, { x: 280, y: 360 }, { x: 660, y: 360 }, { x: 660, y: 340 }] },
        { id: 'bw_gnd2', points: [{ x: 520, y: 300 }, { x: 520, y: 360 }] },
      ];
      return { comps, wires, subcells: lib };
    },
  },
];

export function buildFromLayoutMosfets(
  mosfets: ExtractedMosfet[],
  passives: ExtractedPassive[] = []
): SchematicSnapshot {
  return buildCleanSchematicFromMosfets(mosfets, passives);
}

export interface HierarchyNavFrame {
  parentCellName: string;
  parentComps: SchematicComp[];
  parentWires: SchematicWire[];
  parentPast: SchematicSnapshot[];
  parentFuture: SchematicSnapshot[];
  instanceId: string;
  instanceName: string;
  subcellId: string;
}

export interface SchematicEditorModalProps {
  lang: Language;
  tech: TechFile;
  extractedMosfets: ExtractedMosfet[];
  extractedPassives?: ExtractedPassive[];
  extraction?: ExtractionResult;
  layoutBoxes?: LayoutBox[];
  layoutLabels?: LayoutLabel[];
  layoutTopBoxes?: LayoutBox[];
  layoutTopLabels?: LayoutLabel[];
  layoutInstances?: CellInstance[];
  layoutCellLibrary?: Record<string, CellDefinition>;
  currentCellName: string;
  hasExistingLayout: boolean;
  onPushSchematicToLayout: (
    spiceNetlist: string,
    autoRoute: boolean,
    suggestedCellName: string
  ) => void;
  onAppendSchematicDevices: (
    spiceNetlist: string,
    suggestedCellName: string
  ) => void;
  onSetGoldenLvsNetlist: (spiceNetlist: string) => void;
  onSyncGoldenLvsNetlistSilently?: (spiceNetlist: string) => void;
  onClose: () => void;
}

// Persist active schematic sheet & hierarchical subcell library across Schematic <-> Layout view switches!
export interface PersistedSchematicDraft {
  cellName: string;
  comps: SchematicComp[];
  wires: SchematicWire[];
  subcells?: SchematicSubcellLibrary;
  /** Signature of layout MOSFETs & R/C Passives when this schematic was last synced/acknowledged. */
  lastSyncedLayoutSignature?: string;
}

let persistedSchematicDraft: PersistedSchematicDraft | null = null;

export function getPersistedSchematicDraft(): PersistedSchematicDraft | null {
  return persistedSchematicDraft;
}

export function setPersistedSchematicDraft(draft: PersistedSchematicDraft | null): void {
  persistedSchematicDraft = draft;
}

/**
 * Returns all explicit port / rail / named net_label names currently present in the
 * Schematic Composer draft (so the Layout Label tool can immediately list any schematic
 * pins not yet placed on Layout!).
 */
export function getPersistedSchematicPinNames(): string[] {
  if (!persistedSchematicDraft) return [];
  const names = new Set<string>();
  for (const c of persistedSchematicDraft.comps) {
    if (c.kind === 'vdd') names.add('VDD');
    else if (c.kind === 'gnd') names.add('GND');
    else if (c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'net_label') {
      const clean = c.name.trim().toUpperCase();
      if (clean && !/^N\d+$/i.test(clean)) names.add(clean);
    }
  }
  return Array.from(names);
}

/**
 * Records that the persisted schematic draft is already in sync with the given layout
 * (called after pushing Schematic -> Layout so re-opening Schematic won't spuriously re-prompt).
 */
export function markPersistedSchematicSyncedWithLayout(
  extractedMosfets: ExtractedMosfet[],
  extractedPassives: ExtractedPassive[] = []
): void {
  const sig = computeLayoutMosfetSignature(extractedMosfets, extractedPassives);
  if (persistedSchematicDraft) {
    persistedSchematicDraft = {
      ...persistedSchematicDraft,
      lastSyncedLayoutSignature: sig,
    };
  }
}

/**
 * Invalidates the cached Layout->Schematic sync signature whenever Layout hierarchy changes
 * (e.g. placing a subcell, making unique, flattening, or Undo/Redo) so opening Schematic Composer
 * always checks for device & hierarchy divergence.
 */
export function invalidatePersistedSchematicSync(): void {
  if (persistedSchematicDraft) {
    persistedSchematicDraft = {
      ...persistedSchematicDraft,
      lastSyncedLayoutSignature: undefined,
    };
  }
}

/**
 * Synchronizes the Schematic Composer's persisted sheet whenever the user switches
 * Examples, synthesizes a fresh design, or restructures Layout hierarchy (`Make Subcell` / `Flatten`),
 * so Layout, Schematic & Golden LVS SPICE never drift apart!
 */
export function syncPersistedSchematicDraft(
  exampleIdOrEmpty: string | null,
  cellName: string,
  extractedMosfets: ExtractedMosfet[],
  extractedPassives: ExtractedPassive[] = [],
  hierContext?: {
    topBoxes: LayoutBox[];
    topLabels: LayoutLabel[];
    instances: CellInstance[];
    cellLibrary: Record<string, CellDefinition>;
    extraction: ExtractionResult;
    tech: TechFile;
  }
): { hierarchicalSpice?: string; flatSpice?: string; blockCount: number } {
  const layoutSig = computeLayoutMosfetSignature(extractedMosfets, extractedPassives);
  const existingSubcells = persistedSchematicDraft?.subcells ?? buildDefaultSubcellLibrary();
  // If Layout carries true multi-device SREF hierarchy (e.g. RTL Synth, Hierarchical SDL, or `Make Subcell`),
  // automatically initialize a HIERARCHICAL block-diagram schematic so subcells stay subcells!
  if (hierContext && hierContext.instances.length > 0) {
    const builtHier = buildHierarchicalSchematicFromLayoutSrefs(
      hierContext.topBoxes,
      hierContext.topLabels,
      hierContext.instances,
      hierContext.cellLibrary,
      hierContext.extraction,
      hierContext.tech,
      existingSubcells
    );
    if (builtHier.blockCount > 0) {
      const nextName = cellName || 'SYNCED_HIER_SCH';
      persistedSchematicDraft = {
        cellName: nextName,
        comps: builtHier.comps,
        wires: builtHier.wires,
        subcells: builtHier.subcells,
        lastSyncedLayoutSignature: layoutSig,
      };
      const hierAn = analyzeHierarchicalSchematic(
        builtHier.comps,
        builtHier.wires,
        nextName,
        hierContext.tech,
        builtHier.subcells
      );
      return {
        hierarchicalSpice: hierAn.spiceText,
        flatSpice: hierAn.flatSpiceText,
        blockCount: builtHier.blockCount,
      };
    }
  }
  // Only use hand-drawn schematic templates whose port names, device topology, and W/L/R/C values
  // match the active layout 100% (zero diff!). Otherwise synthesize directly from the extracted layout
  // so `Yes — Sync ECO` NEVER spuriously deletes/breaks existing devices (e.g. NAND2 `Y` vs `OUT`)!
  const exampleToTemplateId: Record<string, string> = {
    cmos_inverter: 'inv',
    sram_6t: 'sram6t',
    ota_5t_diff: 'ota5t',
  };
  const mappedTplId = exampleIdOrEmpty ? exampleToTemplateId[exampleIdOrEmpty] : undefined;
  if (mappedTplId) {
    const tpl = SCHEMATIC_TEMPLATES.find((t) => t.id === mappedTplId);
    if (tpl) {
      const tplAn = analyzeHierarchicalSchematic(
        tpl.comps,
        tpl.wires,
        cellName || tpl.cellName,
        TECH_PRESETS[0],
        {}
      );
      const tplDiff = diffLayoutAgainstSchematic(
        extractedMosfets,
        tpl.comps,
        extractedPassives,
        tplAn.mosPinNets
      );
      if (!tplDiff.hasDeviceDiff) {
        persistedSchematicDraft = {
          cellName: cellName || tpl.cellName,
          comps: JSON.parse(JSON.stringify(tpl.comps)),
          wires: JSON.parse(JSON.stringify(tpl.wires)),
          subcells: existingSubcells,
          lastSyncedLayoutSignature: layoutSig,
        };
        return { blockCount: 0 };
      }
    }
  }
  if (
    exampleIdOrEmpty === 'empty_cell' ||
    (extractedMosfets.length === 0 && extractedPassives.length === 0)
  ) {
    persistedSchematicDraft = {
      cellName: cellName || 'CUSTOM_CELL',
      comps: [],
      wires: [],
      subcells: existingSubcells,
      lastSyncedLayoutSignature: layoutSig,
    };
    return { blockCount: 0 };
  }
  const built = buildFromLayoutMosfets(extractedMosfets, extractedPassives);
  const nextFlatName = cellName || 'SYNCED_SCH';
  persistedSchematicDraft = {
    cellName: nextFlatName,
    comps: built.comps,
    wires: built.wires,
    subcells: existingSubcells,
    lastSyncedLayoutSignature: layoutSig,
  };
  if (hierContext?.tech) {
    const flatAn = analyzeHierarchicalSchematic(
      built.comps,
      built.wires,
      nextFlatName,
      hierContext.tech,
      existingSubcells
    );
    return { flatSpice: flatAn.flatSpiceText, blockCount: 0 };
  }
  return { blockCount: 0 };
}
