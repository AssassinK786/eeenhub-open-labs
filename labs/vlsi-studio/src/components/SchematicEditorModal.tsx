import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_VERSION } from '../data/releaseNotes';
import {
  AlertTriangle,
  BoxSelect,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FlipHorizontal2,
  GitCompare,
  Layers,
  Maximize2,
  MoreHorizontal,
  MousePointer2,
  Plus,
  Redo2,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
  Waypoints,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ExtractedMosfet,
  ExtractedPassive,
  ExtractionResult,
  Language,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import {
  getPdkPassiveCatalog,
  parseSpiceEngValue,
  pickDefaultCapacitorModel,
  pickDefaultResistorModel,
  solveCapacitorGeometry,
  solveResistorGeometry,
} from '../data/pdkDeviceCatalog';
import {
  AutoLayoutSummary,
  CompKind,
  CompPinDef,
  SchematicComp,
  SchematicSnapshot,
  SchematicWire,
  appendLayoutMosfetsToSchematic,
  autoTidySchematic,
  buildCleanSchematicFromMosfets,
  computeLayoutMosfetSignature,
  diffLayoutAgainstSchematic,
  getLocalPins,
  getWorldPins,
  ptKey,
  removeDeletedDevicesFromSchematic,
} from '../engine/schematicAutoLayout';
import {
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  runLvsVerification,
} from '../engine/lvsEngine';
import {
  buildComposerPublicationSvg,
  downloadSvgAsPng,
  downloadSvgFile,
} from '../engine/svgPublicationExport';

export type { CompKind, CompPinDef, SchematicComp, SchematicWire };

const GRID = 20;
const snap = (v: number) => Math.round(v / GRID) * GRID;

/** Check if point (px, py) lies on an orthogonal wire segment (ax, ay)-(bx, by). */
function pointOnOrthoSeg(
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

function makeManhattanPoints(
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

function collectPinKeys(comps: SchematicComp[]): Set<string> {
  const keys = new Set<string>();
  for (const c of comps) {
    for (const wp of getWorldPins(c)) {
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
  wires: SchematicWire[]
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
    for (const wp of getWorldPins(c)) addSplitPt(wp.x, wp.y);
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
  wires: SchematicWire[]
): Set<string> {
  const pinKeys = collectPinKeys(comps);
  const segs = extractAtomicWireSegments(comps, wires);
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
  options?: { preserveDanglingKeys?: Set<string> }
): SchematicWire[] {
  const pinKeys = collectPinKeys(comps);
  let segs = extractAtomicWireSegments(comps, wires);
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
  dy: number
): SchematicWire[] {
  if (dx === 0 && dy === 0) return initialWires;
  const preExistingDangling = findDanglingWireEndpoints(initialComps, initialWires);

  const movedPinCoords: Array<{ x: number; y: number; key: string; comp: SchematicComp }> = [];
  const movedPinKeys = new Set<string>();
  const fixedPinKeys = new Set<string>();

  for (const c of initialComps) {
    const isMoving = movingIds.has(c.id);
    for (const wp of getWorldPins(c)) {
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

    const wasHoriz = origEnd.y === origAdj.y && origEnd.x !== origAdj.x;
    const wasVert = origEnd.x === origAdj.x && origEnd.y !== origAdj.y;
    const adjIsFreeCorner =
      work.length >= 3 && !fixedPinKeys.has(adjKey) && !sharedJunctionKeys.has(adjKey);

    let updated: Array<{ x: number; y: number }>;
    if (origEndOnOtherWireInterior) {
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
    if (sitsOnWire) {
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
  });
}

interface ErcWarning {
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
  dy: number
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

  const pinKeys = collectPinKeys(comps);
  const preExistingDangling = findDanglingWireEndpoints(comps, initialWires);
  const atomicSegs = extractAtomicWireSegments(comps, initialWires);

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
    });
  }
}

/**
 * Full Connectivity Extractor (Union-Find over pins + wire vertices + T-junctions + global rail/port labels)
 * + SPICE Netlist Generator + Electrical Rule Check (ERC)!
 */
export function analyzeSchematic(
  comps: SchematicComp[],
  wires: SchematicWire[],
  cellName: string,
  tech: TechFile
): {
  nodeNetMap: Map<string, string>; // ptKey -> netName
  wireNetMap: Map<string, string>; // wireId -> netName
  junctionDots: Array<{ x: number; y: number; net: string }>;
  distinctNets: string[];
  spiceText: string;
  ercWarnings: ErcWarning[];
  mosCount: number;
  passiveCount: number;
  deviceCount: number;
  mosPinNets: Map<string, { g: string; d: string; s: string }>;
} {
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

  // Register all pin points
  const allPinPts: Array<{ key: string; x: number; y: number; comp: SchematicComp; pin: CompPinDef }> = [];
  for (const c of comps) {
    for (const wp of getWorldPins(c)) {
      const k = ptKey(wp.x, wp.y);
      ensure(k);
      allPinPts.push({ key: k, x: wp.x, y: wp.y, comp: c, pin: wp });
    }
  }

  // Register all wire points & connect segments along each wire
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

  // T-junction detection + true cardinal exit-direction counting (ZERO ghost dots on straight wires or overlaps!)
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
      const segKey = ptKey(a.x, a.y);
      const ka = ptKey(a.x, a.y);
      const kb = ptKey(b.x, b.y);
      const dirAB = segCardinalDir(a, b);
      const dirBA = segCardinalDir(b, a);

      for (const p of allPinPts) {
        if (pointOnOrthoSeg(p.x, p.y, a.x, a.y, b.x, b.y)) {
          unite(p.key, segKey);
          if (p.key !== ka && p.key !== kb) {
            addDir(p.key, dirAB);
            addDir(p.key, dirBA);
          }
        }
      }
      for (const we of allWireEndpoints) {
        if (we.wireId === w.id) continue;
        if (pointOnOrthoSeg(we.x, we.y, a.x, a.y, b.x, b.y)) {
          unite(we.key, segKey);
          if (we.key !== ka && we.key !== kb) {
            addDir(we.key, dirAB);
            addDir(we.key, dirBA);
          }
        }
      }
    }
  }

  // Unite matching global named labels / supply rails / ports automatically!
  const namedAnchors = new Map<string, string>();
  let vddGndShort = false;
  let vddRoot: string | null = null;
  let gndRoot: string | null = null;

  for (const c of comps) {
    if (
      c.kind === 'vdd' ||
      c.kind === 'gnd' ||
      c.kind === 'port_in' ||
      c.kind === 'port_out' ||
      c.kind === 'net_label'
    ) {
      const wp = getWorldPins(c)[0];
      const k = ptKey(wp.x, wp.y);
      const upper = (
        c.kind === 'vdd' ? 'VDD' : c.kind === 'gnd' ? 'GND' : c.name.trim().toUpperCase()
      ) || 'NET';
      if (namedAnchors.has(upper)) {
        unite(k, namedAnchors.get(upper)!);
      } else {
        namedAnchors.set(upper, k);
      }
    }
  }

  if (namedAnchors.has('VDD')) vddRoot = find(namedAnchors.get('VDD')!);
  if (namedAnchors.has('GND')) gndRoot = find(namedAnchors.get('GND')!);
  if (vddRoot && gndRoot && vddRoot === gndRoot) vddGndShort = true;

  // Assign canonical net names per root & track conflicting distinct port/supply names on same wire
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
      const wp = getWorldPins(c)[0];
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

  // Compute true physical solder junction dots via Kirchhoff branch degree:
  // A solder dot renders IFF total incident branches (distinct orthogonal wire directions + component pins) >= 3!
  const junctionDots: Array<{ x: number; y: number; net: string }> = [];
  for (const [k, dirs] of dirsAtPt.entries()) {
    const totalBranches = dirs.size + (pinCountAtPt.get(k) ?? 0);
    if (dirs.size >= 1 && totalBranches >= 3) {
      const [sx, sy] = k.split(',').map(Number);
      junctionDots.push({ x: sx, y: sy, net: nodeNetMap.get(k) || '' });
    }
  }

  // Count how many pins touch each net (for ERC floating pin check!)
  const netPinCount = new Map<string, number>();
  for (const p of allPinPts) {
    const nm = nodeNetMap.get(p.key)!;
    netPinCount.set(nm, (netPinCount.get(nm) ?? 0) + 1);
  }

  // Generate SPICE Netlist & ERC
  const lines: string[] = [
    `* VLSI Studio v${APP_VERSION} Schematic Composer — ${cellName}`,
    `* PDK: ${tech.name} (1λ = ${tech.lambdaUm}µm)`,
  ];
  const ercWarnings: ErcWarning[] = [];
  if (vddGndShort) {
    ercWarnings.push({
      severity: 'error',
      message: 'SHORT CIRCUIT: VDD supply rail is directly shorted to GND!',
    });
  }
  for (const lblSet of rootDistinctPortLabels.values()) {
    if (lblSet.size > 1) {
      const list = Array.from(lblSet).sort();
      if (list.includes('VDD') && list.includes('GND')) continue; // Already flagged above
      const touchesPower = list.includes('VDD') || list.includes('GND');
      ercWarnings.push({
        severity: touchesPower ? 'error' : 'warn',
        message: `Conflicting net/port labels shorted on the same wire: ${list.join(' ↔ ')}.`,
      });
    }
  }

  let mosCount = 0;
  let passiveCount = 0;
  const mosPinNets = new Map<string, { g: string; d: string; s: string }>();
  const seenDesignators = new Set<string>();
  const checkUniqueDesignator = (devId: string) => {
    const key = devId.toUpperCase();
    if (seenDesignators.has(key)) {
      ercWarnings.push({
        severity: 'error',
        message: `Duplicate device designator "${devId}" — rename one instance uniquely for LVS/SPICE.`,
      });
    } else {
      seenDesignators.add(key);
    }
  };

  for (const c of comps) {
    const wps = getWorldPins(c);
    const pinNet = (pid: string) => {
      const found = wps.find((p) => p.id === pid);
      if (!found) return 'NC';
      return nodeNetMap.get(ptKey(found.x, found.y)) || 'NC';
    };

    if (c.kind === 'pmos' || c.kind === 'nmos') {
      mosCount++;
      const dN = pinNet('D');
      const gN = pinNet('G');
      const sN = pinNet('S');
      mosPinNets.set(c.id, { g: gN, d: dN, s: sN });
      const bN = (c.bulkNet || (c.kind === 'pmos' ? 'VDD' : 'GND')).replace(/\s+/g, '_').toUpperCase();
      const wL = Math.max(2, Math.round(c.wLambda ?? (c.kind === 'pmos' ? 8 : 6)));
      const lL = Math.max(2, Math.round(c.lLambda ?? 2));
      const m = Math.max(1, Math.round(c.mult ?? 1));
      const cleanName = (c.name || `M${mosCount}`).replace(/[^A-Za-z0-9_]/g, '') || `M${mosCount}`;
      const mId = cleanName.toUpperCase().startsWith('M') ? cleanName : `M${cleanName}`;
      checkUniqueDesignator(mId);
      lines.push(
        `${mId} ${dN} ${gN} ${sN} ${bN} ${c.kind.toUpperCase()} W=${wL} L=${lL}${m > 1 ? ` M=${m}` : ''}`
      );

      for (const [term, n] of [
        ['Gate', gN],
        ['Drain', dN],
        ['Source', sN],
      ] as const) {
        if ((netPinCount.get(n) ?? 0) < 2) {
          ercWarnings.push({
            severity: 'warn',
            message: `${mId}.${term} (${n}) appears floating (unconnected pin).`,
          });
        }
      }
      if (dN === sN && (netPinCount.get(dN) ?? 0) >= 2) {
        ercWarnings.push({
          severity: 'warn',
          message: `${mId} Drain and Source are tied to the same net (${dN}).`,
        });
      }
    } else if (c.kind === 'res') {
      passiveCount++;
      const aN = pinNet('A');
      const bN = pinNet('B');
      const cleanR = (c.name || `R${passiveCount}`).replace(/[^A-Za-z0-9_]/g, '') || `R${passiveCount}`;
      const rName = cleanR.toUpperCase().startsWith('R') ? cleanR : `R${cleanR}`;
      checkUniqueDesignator(rName);
      const valStr = (c.value || '10k').trim().replace(/\s+/g, '') || '10k';
      const targetOhms = parseSpiceEngValue(valStr, 10000);
      const rModel = pickDefaultResistorModel(targetOhms, tech, c.pdkModel);
      lines.push(`${rName} ${aN} ${bN} ${valStr} ${rModel.pdkModelName}`);
      for (const [term, n] of [
        ['1', aN],
        ['2', bN],
      ] as const) {
        if ((netPinCount.get(n) ?? 0) < 2) {
          ercWarnings.push({
            severity: 'warn',
            message: `${rName}.${term} (${n}) appears floating (unconnected resistor pin).`,
          });
        }
      }
      if (aN === bN && (netPinCount.get(aN) ?? 0) >= 2) {
        ercWarnings.push({
          severity: 'warn',
          message: `${rName} both terminals are shorted onto the same net (${aN}).`,
        });
      }
    } else if (c.kind === 'cap') {
      passiveCount++;
      const aN = pinNet('A');
      const bN = pinNet('B');
      const cleanC = (c.name || `C${passiveCount}`).replace(/[^A-Za-z0-9_]/g, '') || `C${passiveCount}`;
      const cName = cleanC.toUpperCase().startsWith('C') ? cleanC : `C${cleanC}`;
      checkUniqueDesignator(cName);
      const valStr = (c.value || '100f').trim().replace(/\s+/g, '') || '100f';
      const cModel = pickDefaultCapacitorModel(tech, c.pdkModel);
      lines.push(`${cName} ${aN} ${bN} ${valStr} ${cModel.pdkModelName}`);
      for (const [term, n] of [
        ['1', aN],
        ['2', bN],
      ] as const) {
        if ((netPinCount.get(n) ?? 0) < 2) {
          ercWarnings.push({
            severity: 'warn',
            message: `${cName}.${term} (${n}) appears floating (unconnected capacitor pin).`,
          });
        }
      }
      if (aN === bN && (netPinCount.get(aN) ?? 0) >= 2) {
        ercWarnings.push({
          severity: 'warn',
          message: `${cName} both terminals are shorted onto the same net (${aN}).`,
        });
      }
    } else if (c.kind === 'vdc') {
      const pN = pinNet('POS');
      const nN = pinNet('NEG');
      const cleanV = (c.name || 'V1').replace(/[^A-Za-z0-9_]/g, '') || 'V1';
      const vName = cleanV.toUpperCase().startsWith('V') ? cleanV : `V${cleanV}`;
      checkUniqueDesignator(vName);
      lines.push(`${vName} ${pN} ${nN} DC ${c.value || '1.8'}`);
      if ((netPinCount.get(pN) ?? 0) < 2 || (netPinCount.get(nN) ?? 0) < 2) {
        ercWarnings.push({
          severity: 'warn',
          message: `${vName} has an unconnected terminal.`,
        });
      }
    } else if (c.kind === 'vpulse') {
      const pN = pinNet('POS');
      const nN = pinNet('NEG');
      const cleanV = (c.name || 'VP1').replace(/[^A-Za-z0-9_]/g, '') || 'VP1';
      const vName = cleanV.toUpperCase().startsWith('V') ? cleanV : `V${cleanV}`;
      checkUniqueDesignator(vName);
      lines.push(
        `${vName} ${pN} ${nN} PULSE(0 ${c.value || '1.8'} 0.2n 0.05n 0.05n 1n 2n)`
      );
      if ((netPinCount.get(pN) ?? 0) < 2 || (netPinCount.get(nN) ?? 0) < 2) {
        ercWarnings.push({
          severity: 'warn',
          message: `${vName} has an unconnected terminal.`,
        });
      }
    }
  }

  const deviceCount = mosCount + passiveCount;
  if (deviceCount === 0) {
    ercWarnings.push({
      severity: 'warn',
      message: 'No devices placed yet. Add MOSFETs, Resistors, or Capacitors from the left palette.',
    });
  }

  return {
    nodeNetMap,
    wireNetMap,
    junctionDots,
    distinctNets: Array.from(distinctSet).sort(),
    spiceText: lines.join('\n'),
    ercWarnings,
    mosCount,
    passiveCount,
    deviceCount,
    mosPinNets,
  };
}

interface SchematicTemplate {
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

function buildFromLayoutMosfets(
  mosfets: ExtractedMosfet[],
  passives: ExtractedPassive[] = []
): SchematicSnapshot {
  return buildCleanSchematicFromMosfets(mosfets, passives);
}

interface SchematicEditorModalProps {
  lang: Language;
  tech: TechFile;
  extractedMosfets: ExtractedMosfet[];
  extractedPassives?: ExtractedPassive[];
  extraction?: ExtractionResult;
  layoutBoxes?: LayoutBox[];
  layoutLabels?: LayoutLabel[];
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

// Persist active schematic sheet across Schematic <-> Layout view switches!
let persistedSchematicDraft: {
  cellName: string;
  comps: SchematicComp[];
  wires: SchematicWire[];
  /** Signature of layout MOSFETs & R/C Passives when this schematic was last synced/acknowledged. */
  lastSyncedLayoutSignature?: string;
} | null = null;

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
 * Synchronizes the Schematic Composer's persisted sheet whenever the user switches
 * Examples or synthesizes a fresh design, so Layout, Schematic & LVS never drift apart!
 */
export function syncPersistedSchematicDraft(
  exampleIdOrEmpty: string | null,
  cellName: string,
  extractedMosfets: ExtractedMosfet[],
  extractedPassives: ExtractedPassive[] = []
): void {
  const layoutSig = computeLayoutMosfetSignature(extractedMosfets, extractedPassives);
  const exampleToTemplateId: Record<string, string> = {
    cmos_inverter: 'inv',
    cmos_nand2: 'nand2',
    sram_6t: 'sram6t',
    current_mirror_1to2: 'mirror',
    ota_5t_diff: 'ota5t',
    miller_opamp_2stg: 'miller_opamp',
  };
  const mappedTplId = exampleIdOrEmpty ? exampleToTemplateId[exampleIdOrEmpty] : undefined;
  if (mappedTplId) {
    const tpl = SCHEMATIC_TEMPLATES.find((t) => t.id === mappedTplId);
    if (tpl) {
      persistedSchematicDraft = {
        cellName: cellName || tpl.cellName,
        comps: JSON.parse(JSON.stringify(tpl.comps)),
        wires: JSON.parse(JSON.stringify(tpl.wires)),
        lastSyncedLayoutSignature: layoutSig,
      };
      return;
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
      lastSyncedLayoutSignature: layoutSig,
    };
    return;
  }
  const built = buildFromLayoutMosfets(extractedMosfets, extractedPassives);
  persistedSchematicDraft = {
    cellName: cellName || 'SYNCED_SCH',
    comps: built.comps,
    wires: built.wires,
    lastSyncedLayoutSignature: layoutSig,
  };
}

export const SchematicEditorModal: React.FC<SchematicEditorModalProps> = ({
  lang,
  tech,
  extractedMosfets,
  extractedPassives = [],
  extraction,
  layoutBoxes = [],
  layoutLabels = [],
  currentCellName,
  hasExistingLayout,
  onPushSchematicToLayout,
  onAppendSchematicDevices,
  onSetGoldenLvsNetlist,
  onSyncGoldenLvsNetlistSilently,
  onClose,
}) => {
  const hasAnyLayoutDevices = extractedMosfets.length > 0 || extractedPassives.length > 0;
  const initialLayoutSignature = useMemo(
    () => computeLayoutMosfetSignature(extractedMosfets, extractedPassives),
    [extractedMosfets, extractedPassives]
  );
  const [cellName, setCellName] = useState<string>(
    () => persistedSchematicDraft?.cellName ?? SCHEMATIC_TEMPLATES[0].cellName
  );
  const [comps, setComps] = useState<SchematicComp[]>(() =>
    JSON.parse(JSON.stringify(persistedSchematicDraft?.comps ?? SCHEMATIC_TEMPLATES[0].comps))
  );
  const [wires, setWires] = useState<SchematicWire[]>(() =>
    JSON.parse(JSON.stringify(persistedSchematicDraft?.wires ?? SCHEMATIC_TEMPLATES[0].wires))
  );
  const [lastSyncedLayoutSig, setLastSyncedLayoutSig] = useState<string | undefined>(
    () => persistedSchematicDraft?.lastSyncedLayoutSignature
  );

  useEffect(() => {
    persistedSchematicDraft = {
      cellName,
      comps: JSON.parse(JSON.stringify(comps)),
      wires: JSON.parse(JSON.stringify(wires)),
      lastSyncedLayoutSignature: lastSyncedLayoutSig,
    };
  }, [cellName, comps, wires, lastSyncedLayoutSig]);
  const [past, setPast] = useState<SchematicSnapshot[]>([]);
  const [future, setFuture] = useState<SchematicSnapshot[]>([]);

  const [tool, setTool] = useState<'select' | 'wire' | 'place'>('select');
  const [placingKind, setPlacingKind] = useState<CompKind | null>(null);
  const [placeRot, setPlaceRot] = useState<0 | 1 | 2 | 3>(0);
  const [placeFlipX, setPlaceFlipX] = useState<boolean>(false);

  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [selectedWireIds, setSelectedWireIds] = useState<string[]>([]);
  const [highlightedNet, setHighlightedNet] = useState<string | null>(null);

  // Wiring state
  const [wireDraftPts, setWireDraftPts] = useState<Array<{ x: number; y: number }>>([]);
  const [wireBend, setWireBend] = useState<'hv' | 'vh'>('hv');
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number }>({ x: 300, y: 200 });

  // Viewport Pan & Zoom
  const [zoom, setZoom] = useState<number>(1.05);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 40, y: 25 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [panStart, setPanStart] = useState<{ mx: number; my: number; px: number; py: number }>({
    mx: 0,
    my: 0,
    px: 0,
    py: 0,
  });

  // Component Dragging + Orthogonal Rubber-Band Wire Stretching
  const [rubberBandWires, setRubberBandWires] = useState<boolean>(true);
  const [tidyNotice, setTidyNotice] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    startWorld: { x: number; y: number };
    initialComps: SchematicComp[];
    initialWires: SchematicWire[];
    originComps: SchematicComp[];
    originWires: SchematicWire[];
    movingIds: string[];
  } | null>(null);

  // Direct Orthogonal Wire Segment Sliding state (drag vertical wire left/right, horizontal up/down!)
  const [wireDragState, setWireDragState] = useState<{
    wireId: string;
    segIdx: number;
    axis: 'v' | 'h';
    origCoord: number;
    curCoord: number;
    netName: string;
    startWorld: { x: number; y: number };
    initialComps: SchematicComp[];
    initialWires: SchematicWire[];
  } | null>(null);
  const [hoveredWireSeg, setHoveredWireSeg] = useState<{ wireId: string; segIdx: number } | null>(null);

  const [copiedSpice, setCopiedSpice] = useState<boolean>(false);
  const [showSyncPrompt, setShowSyncPrompt] = useState<boolean>(false);
  const [pendingSheetConfirm, setPendingSheetConfirm] = useState<{
    titleEn: string;
    titleTr: string;
    subtitle?: string;
    bodyEn: string;
    bodyTr: string;
    confirmEn: string;
    confirmTr: string;
    onConfirm: () => void;
    altLabelEn?: string;
    altLabelTr?: string;
    onAlt?: () => void;
  } | null>(null);
  const [showLayoutSyncPrompt, setShowLayoutSyncPrompt] = useState<boolean>(() => {
    if (extractedMosfets.length === 0 && extractedPassives.length === 0) return false;
    const initComps: SchematicComp[] =
      persistedSchematicDraft?.comps ?? SCHEMATIC_TEMPLATES[0].comps;
    const initWires: SchematicWire[] =
      persistedSchematicDraft?.wires ?? SCHEMATIC_TEMPLATES[0].wires;
    const initCell = persistedSchematicDraft?.cellName ?? SCHEMATIC_TEMPLATES[0].cellName;
    // If Layout is ALREADY 100% LVS-equivalent to this schematic (e.g. user simply finished
    // wiring a newly ECO-appended resistor on Layout!), never pop up a spurious sync prompt!
    if (extraction) {
      const initAnalysis = analyzeSchematic(initComps, initWires, initCell, tech);
      const refM = parseSpiceReferenceNetlist(initAnalysis.spiceText, tech);
      const refP = parseSpiceReferencePassives(initAnalysis.spiceText);
      if (refM.length > 0 || refP.length > 0) {
        const lvsCheck = runLvsVerification(
          refM,
          extraction,
          lang,
          12,
          refP,
          layoutBoxes,
          layoutLabels
        );
        if (lvsCheck.status === 'pass') return false;
      }
    }
    const curSig = computeLayoutMosfetSignature(extractedMosfets, extractedPassives);
    const savedSig = persistedSchematicDraft?.lastSyncedLayoutSignature;
    const diff = diffLayoutAgainstSchematic(extractedMosfets, initComps, extractedPassives);
    if (savedSig !== undefined) {
      // Only prompt when devices actually changed (added/removed/resized) — not just wire edits!
      return savedSig !== curSig && diff.hasDeviceDiff;
    }
    return diff.hasDeviceDiff;
  });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastSyncedSpiceRef = useRef<string | null>(null);
  const propUndoArmedRef = useRef<boolean>(false);

  const analysis = useMemo(
    () => analyzeSchematic(comps, wires, cellName, tech),
    [comps, wires, cellName, tech]
  );

  const liveLvs = useMemo(() => {
    if (!extraction || analysis.deviceCount === 0) return null;
    const refM = parseSpiceReferenceNetlist(analysis.spiceText, tech);
    const refP = parseSpiceReferencePassives(analysis.spiceText);
    return runLvsVerification(refM, extraction, lang, 12, refP, layoutBoxes, layoutLabels);
  }, [extraction, analysis.spiceText, analysis.deviceCount, tech, lang, layoutBoxes, layoutLabels]);

  const layoutDiff = useMemo(
    () =>
      diffLayoutAgainstSchematic(
        extractedMosfets,
        comps,
        extractedPassives,
        analysis.mosPinNets
      ),
    [extractedMosfets, comps, extractedPassives, analysis.mosPinNets]
  );
  const hasUnsyncedLayoutChanges =
    hasAnyLayoutDevices &&
    liveLvs?.status !== 'pass' &&
    (layoutDiff.hasDeviceDiff ||
      (lastSyncedLayoutSig !== undefined && lastSyncedLayoutSig !== initialLayoutSignature));

  const commitChange = useCallback(
    (nextComps: SchematicComp[], nextWires: SchematicWire[]) => {
      setPast((p) => [
        ...p.slice(-60),
        {
          comps: JSON.parse(JSON.stringify(comps)),
          wires: JSON.parse(JSON.stringify(wires)),
        },
      ]);
      setFuture([]);
      setComps(nextComps);
      setWires(nextWires);
    },
    [comps, wires]
  );

  const pushPropUndoOnce = useCallback(() => {
    if (propUndoArmedRef.current) return;
    propUndoArmedRef.current = true;
    setPast((p) => [
      ...p.slice(-60),
      {
        comps: JSON.parse(JSON.stringify(comps)),
        wires: JSON.parse(JSON.stringify(wires)),
      },
    ]);
    setFuture([]);
  }, [comps, wires]);

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [
      { comps: JSON.parse(JSON.stringify(comps)), wires: JSON.parse(JSON.stringify(wires)) },
      ...f,
    ]);
    setComps(prev.comps);
    setWires(prev.wires);
  }, [past, comps, wires]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const nxt = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [
      ...p,
      { comps: JSON.parse(JSON.stringify(comps)), wires: JSON.parse(JSON.stringify(wires)) },
    ]);
    setComps(nxt.comps);
    setWires(nxt.wires);
  }, [future, comps, wires]);

  // Capture initial schematic snapshot on modal open so we know if user added/edited devices!
  useEffect(() => {
    if (lastSyncedSpiceRef.current === null) {
      lastSyncedSpiceRef.current = analysis.spiceText;
    }
  }, [analysis.spiceText]);

  const hasUnsyncedChanges =
    analysis.deviceCount > 0 &&
    lastSyncedSpiceRef.current !== null &&
    analysis.spiceText !== lastSyncedSpiceRef.current;

  const handleRequestSwitchToLayout = () => {
    if (hasUnsyncedChanges) {
      setShowSyncPrompt(true);
    } else {
      onClose();
    }
  };

  const isCompactSchematicNow = () =>
    typeof window !== 'undefined' &&
    (window.innerWidth < 1024 || (window.innerHeight < 540 && window.innerWidth < 1100));
  const isTouchPrimaryNow = () =>
    typeof window !== 'undefined' &&
    (Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
      Boolean(window.matchMedia?.('(hover: none)').matches));
  const [isCompactSchematic, setIsCompactSchematic] = useState<boolean>(isCompactSchematicNow);
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(isTouchPrimaryNow);
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'palette' | 'inspector'>('none');
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);
  const [mobileMultiSelect, setMobileMultiSelect] = useState<boolean>(false);

  useEffect(() => {
    const mqCoarse = window.matchMedia?.('(pointer: coarse)');
    const mqHover = window.matchMedia?.('(hover: none)');
    const syncTouch = () => {
      const touch = isTouchPrimaryNow();
      setIsTouchDevice(touch);
      if (!touch) setMobileMultiSelect(false);
    };
    const onFirstTouch = () => setIsTouchDevice(true);
    mqCoarse?.addEventListener?.('change', syncTouch);
    mqHover?.addEventListener?.('change', syncTouch);
    window.addEventListener('touchstart', onFirstTouch, { passive: true, once: true });
    return () => {
      mqCoarse?.removeEventListener?.('change', syncTouch);
      mqHover?.removeEventListener?.('change', syncTouch);
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, []);

  const showTouchMultiUi = isCompactSchematic && isTouchDevice;
  const [marqueeBox, setMarqueeBox] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    additive: boolean;
  } | null>(null);
  const [longPressRing, setLongPressRing] = useState<{ x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const lastTouchTsRef = useRef<number>(0);
  const touchGestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch' | 'comp' | 'wireSeg' | 'marquee';
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
    pinchDist: number;
    pinchZoom: number;
    pinchMidX: number;
    pinchMidY: number;
    pinchPanX: number;
    pinchPanY: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
    pinchDist: 0,
    pinchZoom: 1,
    pinchMidX: 0,
    pinchMidY: 0,
    pinchPanX: 0,
    pinchPanY: 0,
  });

  const clearSchLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (tool !== 'select') {
      setMobileMultiSelect(false);
      setMarqueeBox(null);
    }
  }, [tool]);

  useEffect(() => () => clearSchLongPress(), [clearSchLongPress]);

  const selectedComp = useMemo(
    () => (selectedCompIds.length === 1 ? comps.find((c) => c.id === selectedCompIds[0]) || null : null),
    [comps, selectedCompIds]
  );

  const fitViewFor = useCallback((targetComps: SchematicComp[]) => {
    if (targetComps.length === 0) {
      setZoom(1.05);
      setPan({ x: 40, y: 25 });
      return;
    }
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const c of targetComps) {
      minX = Math.min(minX, c.x - 75);
      maxX = Math.max(maxX, c.x + 75);
      minY = Math.min(minY, c.y - 60);
      maxY = Math.max(maxY, c.y + 60);
    }
    const svg = svgRef.current;
    const rect = svg ? svg.getBoundingClientRect() : null;
    const vw = rect && rect.width > 120 ? rect.width : 800;
    const vh = rect && rect.height > 120 ? rect.height : 600;
    const compactDockPad = isCompactSchematicNow() ? 64 : 0;
    const usableH = Math.max(160, vh - compactDockPad);
    const spanX = Math.max(200, maxX - minX);
    const spanY = Math.max(200, maxY - minY);
    const nextZ = Math.max(
      0.14,
      Math.min(1.4, Math.min((vw * 0.86) / spanX, (usableH * 0.86) / spanY))
    );
    setZoom(Number(nextZ.toFixed(2)));
    setPan({
      x: vw / 2 - ((minX + maxX) / 2) * nextZ,
      y: usableH / 2 - ((minY + maxY) / 2) * nextZ,
    });
  }, []);

  useEffect(() => {
    const onResize = () => {
      const compact = isCompactSchematicNow();
      setIsCompactSchematic(compact);
      if (!compact) {
        setMobileDrawer('none');
        setMobileMoreOpen(false);
      }
      window.setTimeout(() => fitViewFor(initialCompsRef.current), 45);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [fitViewFor]);

  // Non-destructive Layout -> Schematic ECO Sync:
  // Updates finger multipliers in-place, removes deleted layout devices, appends only genuinely new devices,
  // AND automatically keeps the Golden LVS Reference synchronized!
  const handleAppendFromLayout = useCallback(() => {
    if (
      layoutDiff.addedDevices.length === 0 &&
      layoutDiff.addedPassives.length === 0 &&
      layoutDiff.multUpdates.length === 0 &&
      layoutDiff.removedCompIds.length === 0
    ) {
      setShowLayoutSyncPrompt(false);
      setLastSyncedLayoutSig(initialLayoutSignature);
      return;
    }
    const multMap = new Map(layoutDiff.multUpdates.map((u) => [u.compId, u.newMult]));
    let workComps =
      multMap.size > 0
        ? comps.map((c) => (multMap.has(c.id) ? { ...c, mult: multMap.get(c.id)! } : c))
        : comps;
    let workWires = wires;

    if (layoutDiff.removedCompIds.length > 0) {
      const pruned = removeDeletedDevicesFromSchematic(
        workComps,
        workWires,
        layoutDiff.removedCompIds
      );
      workComps = pruned.comps;
      workWires = pruned.wires;
    }

    const eco =
      layoutDiff.addedDevices.length > 0 || layoutDiff.addedPassives.length > 0
        ? appendLayoutMosfetsToSchematic(
            workComps,
            workWires,
            layoutDiff.addedDevices,
            layoutDiff.addedPassives
          )
        : { snapshot: { comps: workComps, wires: workWires }, addedMosIds: Array.from(multMap.keys()) };

    const nextCellName = comps.length === 0 ? currentCellName || cellName : cellName;
    if (nextCellName !== cellName) setCellName(nextCellName);
    commitChange(eco.snapshot.comps, eco.snapshot.wires);
    setSelectedCompIds(eco.addedMosIds);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextSpice = analyzeSchematic(
      eco.snapshot.comps,
      eco.snapshot.wires,
      nextCellName,
      tech
    ).spiceText;
    lastSyncedSpiceRef.current = nextSpice;
    onSyncGoldenLvsNetlistSilently?.(nextSpice);
    const parts: string[] = [];
    if (layoutDiff.multUpdates.length > 0) {
      parts.push(
        layoutDiff.multUpdates.map((u) => `${u.compName} m=${u.oldMult}→${u.newMult}`).join(', ')
      );
    }
    if (layoutDiff.addedDevices.length > 0) {
      parts.push(
        lang === 'en'
          ? `+${layoutDiff.addedDevices.length} MOS${layoutDiff.addedFingerCount > layoutDiff.addedDevices.length ? ` (${layoutDiff.addedFingerCount}f)` : ''}`
          : `+${layoutDiff.addedDevices.length} MOS${layoutDiff.addedFingerCount > layoutDiff.addedDevices.length ? ` (${layoutDiff.addedFingerCount} parmak)` : ''}`
      );
    }
    if (layoutDiff.addedResCount > 0) parts.push(`+${layoutDiff.addedResCount} R`);
    if (layoutDiff.addedCapCount > 0) parts.push(`+${layoutDiff.addedCapCount} C`);
    if (layoutDiff.removedCompIds.length > 0) {
      parts.push(`-${layoutDiff.removedCompIds.length} ${lang === 'en' ? 'removed' : 'silindi'}`);
    }
    setTidyNotice(
      lang === 'en'
        ? `Synced from Layout: ${parts.join(' · ')} — existing schematic & LVS synced!`
        : `Layout’tan senkronlandı: ${parts.join(' · ')} — şema ve LVS güncellendi!`
    );
    window.setTimeout(() => setTidyNotice(null), 5000);
    window.setTimeout(() => fitViewFor(eco.snapshot.comps), 25);
  }, [
    layoutDiff,
    comps,
    wires,
    currentCellName,
    cellName,
    commitChange,
    initialLayoutSignature,
    tech,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  // Full Layout -> Schematic Rebuild (replaces sheet with topology-aware folded schematic + syncs LVS!)
  const handleRebuildFromLayout = useCallback(() => {
    if (!hasAnyLayoutDevices) {
      setShowLayoutSyncPrompt(false);
      return;
    }
    const imp = buildFromLayoutMosfets(extractedMosfets, extractedPassives);
    const nextCellName = currentCellName || 'SCH_FROM_LAYOUT';
    setCellName(nextCellName);
    commitChange(imp.comps, imp.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextSpice = analyzeSchematic(
      imp.comps,
      imp.wires,
      nextCellName,
      tech
    ).spiceText;
    lastSyncedSpiceRef.current = nextSpice;
    onSyncGoldenLvsNetlistSilently?.(nextSpice);
    const mosCount = imp.comps.filter((c) => c.kind === 'pmos' || c.kind === 'nmos').length;
    const pasCount = imp.comps.filter((c) => c.kind === 'res' || c.kind === 'cap').length;
    setTidyNotice(
      lang === 'en'
        ? `Rebuilt schematic from Layout: ${mosCount} MOS${pasCount > 0 ? ` + ${pasCount} R/C` : ''} — LVS synced!`
        : `Şema Layout’tan sıfırdan kuruldu: ${mosCount} MOS${pasCount > 0 ? ` + ${pasCount} R/C` : ''} — LVS senkron!`
    );
    window.setTimeout(() => setTidyNotice(null), 5000);
    window.setTimeout(() => fitViewFor(imp.comps), 25);
  }, [
    hasAnyLayoutDevices,
    extractedMosfets,
    extractedPassives,
    currentCellName,
    commitChange,
    initialLayoutSignature,
    tech,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  const handleDismissLayoutSyncPrompt = useCallback(() => {
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
  }, [initialLayoutSignature]);

  const fitView = useCallback(() => fitViewFor(comps), [fitViewFor, comps]);

  const formatAutoTidySummary = (s: AutoLayoutSummary, language: Language): string => {
    const parts: string[] = [];
    if (s.millerCount > 0) parts.push(language === 'en' ? `${s.millerCount} Miller Op-Amp` : `${s.millerCount} Miller Op-Amp`);
    if (s.otaCount > 0) parts.push(language === 'en' ? `${s.otaCount} 5T OTA` : `${s.otaCount} 5T OTA`);
    if (s.mirrorCount > 0) parts.push(language === 'en' ? `${s.mirrorCount} Current Mirror (facing)` : `${s.mirrorCount} Akım Aynası (karşılıklı)`);
    if (s.diffPairCount > 0) parts.push(language === 'en' ? `${s.diffPairCount} Diff Pair (facing)` : `${s.diffPairCount} Fark Çifti (karşılıklı)`);
    if (s.sramCount > 0) parts.push(language === 'en' ? `${s.sramCount} 6T SRAM Latch` : `${s.sramCount} 6T SRAM Hücresi`);
    if (s.gateCount > 0) parts.push(language === 'en' ? `${s.gateCount} CMOS Gates` : `${s.gateCount} CMOS Kapı`);
    if (s.standaloneCount > 0) parts.push(language === 'en' ? `${s.standaloneCount} Standalone` : `${s.standaloneCount} Tekil Eleman`);
    if (parts.length === 0) return language === 'en' ? 'Sheet already clean' : 'Şema zaten düzenli';
    return `${language === 'en' ? 'Auto-Tidy:' : 'Oto-Düzen:'} ${parts.join(' · ')} (Ctrl+Z)`;
  };

  const handleAutoTidy = useCallback(() => {
    const { snapshot, summary } = autoTidySchematic(comps, wires, analysis.nodeNetMap);
    commitChange(snapshot.comps, snapshot.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setTidyNotice(formatAutoTidySummary(summary, lang));
    window.setTimeout(() => fitViewFor(snapshot.comps), 20);
    window.setTimeout(() => setTidyNotice(null), 5500);
  }, [comps, wires, analysis.nodeNetMap, commitChange, fitViewFor, lang]);

  // Auto-fit active schematic cleanly on initial open (React 18 StrictMode-safe!)
  const initialCompsRef = useRef<SchematicComp[]>(comps);
  initialCompsRef.current = comps;
  useEffect(() => {
    const t = window.setTimeout(() => fitViewFor(initialCompsRef.current), 30);
    return () => window.clearTimeout(t);
  }, [fitViewFor]);

  const startPlaceComponent = (kind: CompKind) => {
    setTool('place');
    setPlacingKind(kind);
    setPlaceRot(0);
    setPlaceFlipX(false);
    setWireDraftPts([]);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setMobileDrawer('none');
    setMobileMoreOpen(false);
  };

  const allocateUniqueCompName = useCallback(
    (kind: CompKind, existingList: SchematicComp[]): string => {
      if (kind === 'vdd') return 'VDD';
      if (kind === 'gnd') return 'GND';
      const used = new Set(existingList.map((c) => c.name.trim().toUpperCase()));
      if (kind === 'port_in') {
        if (!used.has('IN')) return 'IN';
        let n = 2;
        while (used.has(`IN${n}`)) n++;
        return `IN${n}`;
      }
      if (kind === 'port_out') {
        if (!used.has('OUT')) return 'OUT';
        let n = 2;
        while (used.has(`OUT${n}`)) n++;
        return `OUT${n}`;
      }
      const prefixByKind: Record<string, string> = {
        pmos: 'MP',
        nmos: 'MN',
        res: 'R',
        cap: 'C',
        vdc: 'V',
        vpulse: 'VP',
        net_label: 'NET',
      };
      const pfx = prefixByKind[kind] || 'X';
      let n = 1;
      while (used.has(`${pfx}${n}`)) n++;
      return `${pfx}${n}`;
    },
    []
  );

  const makeNewComp = useCallback(
    (kind: CompKind, x: number, y: number, rot90: 0 | 1 | 2 | 3, flipX: boolean): SchematicComp => {
      const assignedName = allocateUniqueCompName(kind, comps);
      return {
        id: `c_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`,
        kind,
        name: assignedName,
        x,
        y,
        rot90,
        flipX,
        ...(kind === 'pmos' ? { wLambda: 8, lLambda: 2, mult: 1, bulkNet: 'VDD' } : {}),
        ...(kind === 'nmos' ? { wLambda: 6, lLambda: 2, mult: 1, bulkNet: 'GND' } : {}),
        ...(kind === 'res'
          ? {
              value: '10k',
              pdkModel: pickDefaultResistorModel(10000, tech).pdkModelName,
            }
          : {}),
        ...(kind === 'cap'
          ? {
              value: '100f',
              pdkModel: pickDefaultCapacitorModel(tech).pdkModelName,
            }
          : {}),
        ...(kind === 'vdc' || kind === 'vpulse' ? { value: String(tech.defaultVdd ?? 1.8) } : {}),
      };
    },
    [comps, tech, allocateUniqueCompName]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedCompIds.length === 0 && selectedWireIds.length === 0) return;
    const compSet = new Set(selectedCompIds);
    const wireSet = new Set(selectedWireIds);
    commitChange(
      compSet.size > 0 ? comps.filter((c) => !compSet.has(c.id)) : comps,
      wireSet.size > 0 ? wires.filter((w) => !wireSet.has(w.id)) : wires
    );
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setHighlightedNet(null);
  }, [selectedCompIds, selectedWireIds, comps, wires, commitChange]);

  const handleRotateSelected = useCallback(() => {
    if (tool === 'place') {
      setPlaceRot((r) => ((r + 1) % 4) as 0 | 1 | 2 | 3);
      return;
    }
    if (selectedCompIds.length === 0) return;
    const s = new Set(selectedCompIds);
    const nextComps = comps.map((c) =>
      s.has(c.id) ? { ...c, rot90: ((c.rot90 + 1) % 4) as 0 | 1 | 2 | 3 } : c
    );
    if (dragState) {
      setComps(nextComps);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              startWorld: cursorWorld,
              initialComps: JSON.parse(JSON.stringify(nextComps)),
              initialWires: JSON.parse(JSON.stringify(wires)),
            }
          : null
      );
    } else {
      commitChange(nextComps, wires);
    }
  }, [tool, selectedCompIds, comps, wires, dragState, cursorWorld, commitChange]);

  const handleFlipSelected = useCallback(() => {
    if (tool === 'place') {
      setPlaceFlipX((f) => !f);
      return;
    }
    if (selectedCompIds.length === 0) return;
    const s = new Set(selectedCompIds);
    const nextComps = comps.map((c) => (s.has(c.id) ? { ...c, flipX: !c.flipX } : c));
    if (dragState) {
      setComps(nextComps);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              startWorld: cursorWorld,
              initialComps: JSON.parse(JSON.stringify(nextComps)),
              initialWires: JSON.parse(JSON.stringify(wires)),
            }
          : null
      );
    } else {
      commitChange(nextComps, wires);
    }
  }, [tool, selectedCompIds, comps, wires, dragState, cursorWorld, commitChange]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedCompIds.length === 0) return;
    const s = new Set(selectedCompIds);
    const working: SchematicComp[] = [...comps];
    const clones: SchematicComp[] = [];
    comps
      .filter((c) => s.has(c.id))
      .forEach((c, idx) => {
        const nextName =
          c.kind === 'vdd' || c.kind === 'gnd'
            ? c.name
            : allocateUniqueCompName(c.kind, working);
        const clone: SchematicComp = {
          ...c,
          id: `c_${Date.now().toString(36)}_${idx}_${Math.floor(Math.random() * 999)}`,
          name: nextName,
          x: c.x + 80,
          y: c.y,
        };
        working.push(clone);
        clones.push(clone);
      });
    commitChange(working, wires);
    setSelectedCompIds(clones.map((c) => c.id));
  }, [selectedCompIds, comps, wires, commitChange, allocateUniqueCompName]);

  // Keyboard shortcuts inside Full-Screen Schematic Composer (ref-backed, mounted once -> zero listener churn!)
  const schKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  schKeyDownRef.current = (e: KeyboardEvent) => {
    if (
      document.activeElement &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
    ) {
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();

    if (mod && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (mod && k === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (mod && k === 'a') {
      e.preventDefault();
      setTool('select');
      setPlacingKind(null);
      setWireDraftPts([]);
      setSelectedCompIds(comps.map((c) => c.id));
      setSelectedWireIds(wires.map((w) => w.id));
      return;
    }
    if (mod && k === 'd') {
      e.preventDefault();
      handleDuplicateSelected();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (wireDraftPts.length > 0) setWireDraftPts([]);
      else if (tool === 'place') {
        setTool('select');
        setPlacingKind(null);
      } else {
        setSelectedCompIds([]);
        setSelectedWireIds([]);
        setHighlightedNet(null);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    if (mod) return;
    if (k === 'w') {
      e.preventDefault();
      setTool('wire');
      setPlacingKind(null);
    } else if (k === 'v') {
      e.preventDefault();
      setTool('select');
      setPlacingKind(null);
      setWireDraftPts([]);
    } else if (k === 'r') {
      e.preventDefault();
      handleRotateSelected();
    } else if (k === 'h') {
      e.preventDefault();
      handleFlipSelected();
    } else if (k === 'f') {
      e.preventDefault();
      fitView();
    } else if (k === ' ' && tool === 'wire') {
      e.preventDefault();
      setWireBend((b) => (b === 'hv' ? 'vh' : 'hv'));
    } else if (k === 'p') {
      e.preventDefault();
      startPlaceComponent('pmos');
    } else if (k === 'n') {
      e.preventDefault();
      startPlaceComponent('nmos');
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => schKeyDownRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const wx = (clientX - rect.left - pan.x) / zoom;
    const wy = (clientY - rect.top - pan.y) / zoom;
    return { x: snap(wx), y: snap(wy) };
  };

  // Check if a snapped world point hits a pin or an existing wire segment (auto-finish wire!)
  const isConnectionTarget = (pt: { x: number; y: number }): boolean => {
    for (const c of comps) {
      for (const wp of getWorldPins(c)) {
        if (wp.x === pt.x && wp.y === pt.y) return true;
      }
    }
    for (const w of wires) {
      for (let i = 0; i < w.points.length - 1; i++) {
        if (
          pointOnOrthoSeg(
            pt.x,
            pt.y,
            w.points[i].x,
            w.points[i].y,
            w.points[i + 1].x,
            w.points[i + 1].y
          )
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (Date.now() - lastTouchTsRef.current < 450) return;
    if (mobileMoreOpen) setMobileMoreOpen(false);
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setIsPanning(true);
      setPanStart({ mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y });
      return;
    }
    if (e.button === 2) {
      e.preventDefault();
      setWireDraftPts([]);
      if (tool === 'place') {
        setTool('select');
        setPlacingKind(null);
      }
      return;
    }
    const pt = screenToWorld(e.clientX, e.clientY);

    if (tool === 'place' && placingKind) {
      const nc = makeNewComp(placingKind, pt.x, pt.y, placeRot, placeFlipX);
      commitChange([...comps, nc], wires);
      setSelectedCompIds([nc.id]);
      return;
    }

    if (tool === 'wire') {
      if (wireDraftPts.length === 0) {
        setWireDraftPts([pt]);
        return;
      }
      const prev = wireDraftPts[wireDraftPts.length - 1];
      if (prev.x === pt.x && prev.y === pt.y) {
        // Double click / same point ends wire if >= 2 pts
        if (wireDraftPts.length >= 2) {
          commitChange(
            comps,
            normalizeSchematicWires(comps, [
              ...wires,
              { id: `w_${Date.now().toString(36)}`, points: wireDraftPts },
            ])
          );
        }
        setWireDraftPts([]);
        return;
      }
      const seg = makeManhattanPoints(prev, pt, wireBend);
      const nextPts = [...wireDraftPts, ...seg.slice(1)];
      if (isConnectionTarget(pt)) {
        commitChange(
          comps,
          normalizeSchematicWires(comps, [
            ...wires,
            { id: `w_${Date.now().toString(36)}`, points: nextPts },
          ])
        );
        setWireDraftPts([]);
      } else {
        setWireDraftPts(nextPts);
      }
      return;
    }

    // Select mode clicked empty canvas -> start desktop marquee box (deselects if released without drag)
    if (!e.shiftKey) {
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setHighlightedNet(null);
    }
    setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, additive: e.shiftKey });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (isPanning) {
      setPan({
        x: panStart.px + (e.clientX - panStart.mx),
        y: panStart.py + (e.clientY - panStart.my),
      });
      return;
    }
    const pt = screenToWorld(e.clientX, e.clientY);
    setCursorWorld(pt);

    if ((e.buttons & 1) === 0 && (dragState || wireDragState || marqueeBox)) {
      handleCanvasMouseUp();
      return;
    }

    if (marqueeBox) {
      setMarqueeBox((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }

    if (dragState) {
      const dx = pt.x - dragState.startWorld.x;
      const dy = pt.y - dragState.startWorld.y;
      const s = new Set(dragState.movingIds);
      setComps(
        dragState.initialComps.map((c) =>
          s.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c
        )
      );
      if (rubberBandWires) {
        setWires(
          stretchSchematicWiresForDrag(
            dragState.initialComps,
            dragState.initialWires,
            s,
            dx,
            dy
          )
        );
      }
    } else if (wireDragState) {
      const dx = pt.x - wireDragState.startWorld.x;
      const dy = pt.y - wireDragState.startWorld.y;
      const nextCoord =
        wireDragState.axis === 'v' ? wireDragState.origCoord + dx : wireDragState.origCoord + dy;
      if (nextCoord !== wireDragState.curCoord) {
        setWireDragState((prev) => (prev ? { ...prev, curCoord: nextCoord } : null));
      }
      setWires(
        slideSchematicWireSegment(
          wireDragState.initialComps,
          wireDragState.initialWires,
          wireDragState.wireId,
          wireDragState.segIdx,
          dx,
          dy
        )
      );
    }
  };

  const commitMarqueeSelection = useCallback(
    (mb: { x1: number; y1: number; x2: number; y2: number; additive: boolean }) => {
      const minX = Math.min(mb.x1, mb.x2);
      const maxX = Math.max(mb.x1, mb.x2);
      const minY = Math.min(mb.y1, mb.y2);
      const maxY = Math.max(mb.y1, mb.y2);
      if (maxX - minX >= 10 || maxY - minY >= 10) {
        const hitCompIds = comps
          .filter((c) => c.x + 26 >= minX && c.x - 26 <= maxX && c.y + 26 >= minY && c.y - 26 <= maxY)
          .map((c) => c.id);
        const wireHitsRect = (w: SchematicWire): boolean => {
          for (let i = 0; i < w.points.length - 1; i++) {
            const a = w.points[i];
            const b = w.points[i + 1];
            const segMinX = Math.min(a.x, b.x);
            const segMaxX = Math.max(a.x, b.x);
            const segMinY = Math.min(a.y, b.y);
            const segMaxY = Math.max(a.y, b.y);
            if (segMaxX < minX || segMinX > maxX || segMaxY < minY || segMinY > maxY) continue;
            // Orthogonal segments (horizontal/vertical) or endpoint inside marquee -> exact hit
            if (
              a.x === b.x ||
              a.y === b.y ||
              (a.x >= minX && a.x <= maxX && a.y >= minY && a.y <= maxY) ||
              (b.x >= minX && b.x <= maxX && b.y >= minY && b.y <= maxY)
            ) {
              return true;
            }
            // Diagonal segment Cohen-Sutherland / Liang-Barsky clip
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            let t0 = 0;
            let t1 = 1;
            const checks: Array<[number, number]> = [
              [-dx, a.x - minX],
              [dx, maxX - a.x],
              [-dy, a.y - minY],
              [dy, maxY - a.y],
            ];
            let ok = true;
            for (const [p, q] of checks) {
              if (p === 0) {
                if (q < 0) { ok = false; break; }
              } else {
                const t = q / p;
                if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
                else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
              }
            }
            if (ok && t0 <= t1) return true;
          }
          return false;
        };
        const hitWireIds = wires.filter(wireHitsRect).map((w) => w.id);
        setSelectedCompIds((prev) =>
          mb.additive ? Array.from(new Set([...prev, ...hitCompIds])) : hitCompIds
        );
        setSelectedWireIds((prev) =>
          mb.additive ? Array.from(new Set([...prev, ...hitWireIds])) : hitWireIds
        );
      }
      setMarqueeBox(null);
    },
    [comps, wires]
  );

  const handleCanvasMouseUp = () => {
    if (marqueeBox) {
      commitMarqueeSelection(marqueeBox);
      return;
    }
    if (isPanning) {
      setIsPanning(false);
      return;
    }
    if (wireDragState) {
      const changed = JSON.stringify(wires) !== JSON.stringify(wireDragState.initialWires);
      if (changed) {
        setPast((p) => [
          ...p.slice(-60),
          {
            comps: wireDragState.initialComps,
            wires: wireDragState.initialWires,
          },
        ]);
        setFuture([]);
        // Prune any stale pre-normalized wire IDs after segment merge
        setSelectedWireIds((cur) => cur.filter((id) => wires.some((w) => w.id === id)));
      }
      setHoveredWireSeg(null);
      setWireDragState(null);
      return;
    }
    if (dragState) {
      const changed = dragState.originComps.some((ic, i) => {
        const cur = comps[i];
        return (
          cur &&
          (cur.x !== ic.x || cur.y !== ic.y || cur.rot90 !== ic.rot90 || cur.flipX !== ic.flipX)
        );
      });
      if (changed) {
        setPast((p) => [
          ...p.slice(-60),
          {
            comps: dragState.originComps,
            wires: dragState.originWires,
          },
        ]);
        setFuture([]);
      }
      setDragState(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZ = Math.max(0.12, Math.min(2.6, Number((zoom * factor).toFixed(3))));
    setPan({
      x: mx - ((mx - pan.x) / zoom) * nextZ,
      y: my - ((my - pan.y) / zoom) * nextZ,
    });
    setZoom(nextZ);
  };

  // Multi-touch support for mobile Schematic Composer:
  // - 2 fingers: smooth pinch-to-zoom + pan anchored at finger midpoint
  // - 1 finger on empty canvas (Select): smooth pan (or tap to deselect)
  // - 1 finger in Place mode: tap to stamp component
  // - 1 finger in Wire mode: tap pins/points to route orthogonal wire
  const handleCanvasTouchStart = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTsRef.current = Date.now();
    if (mobileMoreOpen) setMobileMoreOpen(false);
    const svg = svgRef.current;
    if (!svg) return;

    if (e.touches.length === 2) {
      e.preventDefault();
      clearSchLongPress();
      // Cancel any in-progress 1-finger component, wire-segment, or marquee drag before pinching
      if (dragState) setDragState(null);
      if (wireDragState) setWireDragState(null);
      if (marqueeBox) setMarqueeBox(null);
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = svg.getBoundingClientRect();
      const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
      const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
      touchGestureRef.current = {
        ...touchGestureRef.current,
        mode: 'pinch',
        moved: true,
        pinchDist: dist,
        pinchZoom: zoom,
        pinchMidX: midX,
        pinchMidY: midY,
        pinchPanX: pan.x,
        pinchPanY: pan.y,
      };
      return;
    }

    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const pt = screenToWorld(t.clientX, t.clientY);
    setCursorWorld(pt);

    if (tool === 'place' && placingKind) {
      const nc = makeNewComp(placingKind, pt.x, pt.y, placeRot, placeFlipX);
      commitChange([...comps, nc], wires);
      setSelectedCompIds([nc.id]);
      touchGestureRef.current.mode = 'none';
      return;
    }

    if (tool === 'wire') {
      touchGestureRef.current.mode = 'none';
      if (wireDraftPts.length === 0) {
        setWireDraftPts([pt]);
        return;
      }
      const prev = wireDraftPts[wireDraftPts.length - 1];
      if (prev.x === pt.x && prev.y === pt.y) {
        if (wireDraftPts.length >= 2) {
          commitChange(
            comps,
            normalizeSchematicWires(comps, [
              ...wires,
              { id: `w_${Date.now().toString(36)}`, points: wireDraftPts },
            ])
          );
        }
        setWireDraftPts([]);
        return;
      }
      const seg = makeManhattanPoints(prev, pt, wireBend);
      const nextPts = [...wireDraftPts, ...seg.slice(1)];
      if (isConnectionTarget(pt)) {
        commitChange(
          comps,
          normalizeSchematicWires(comps, [
            ...wires,
            { id: `w_${Date.now().toString(36)}`, points: nextPts },
          ])
        );
        setWireDraftPts([]);
      } else {
        setWireDraftPts(nextPts);
      }
      return;
    }

    // Select mode on empty canvas:
    // - If Multi mode is ON: 1-finger drag draws live Marquee Box Select!
    // - If Multi mode is OFF: quick drag pans smoothly; 350ms Long-Press promotes to Marquee Box Select!
    clearSchLongPress();
    if (mobileMultiSelect) {
      touchGestureRef.current = {
        ...touchGestureRef.current,
        mode: 'marquee',
        startX: t.clientX,
        startY: t.clientY,
        moved: false,
      };
      setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, additive: true });
      return;
    }

    touchGestureRef.current = {
      ...touchGestureRef.current,
      mode: 'pan',
      startX: t.clientX,
      startY: t.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
    const downX = t.clientX;
    const downY = t.clientY;
    const startPt = pt;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      const g = touchGestureRef.current;
      if (g.mode !== 'pan' || g.moved) return;
      g.mode = 'marquee';
      g.moved = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // ignore unsupported haptics
      }
      const r = svg.getBoundingClientRect();
      setLongPressRing({ x: downX - r.left, y: downY - r.top });
      window.setTimeout(() => setLongPressRing(null), 460);
      setMarqueeBox({ x1: startPt.x, y1: startPt.y, x2: startPt.x, y2: startPt.y, additive: false });
    }, 350);
  };

  const handleCanvasTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTsRef.current = Date.now();
    const g = touchGestureRef.current;
    const svg = svgRef.current;
    if (!svg) return;

    if (e.touches.length === 2) {
      clearSchLongPress();
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = svg.getBoundingClientRect();
      const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
      const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
      if (g.mode !== 'pinch') {
        touchGestureRef.current = {
          ...g,
          mode: 'pinch',
          moved: true,
          pinchDist: dist,
          pinchZoom: zoom,
          pinchMidX: midX,
          pinchMidY: midY,
          pinchPanX: pan.x,
          pinchPanY: pan.y,
        };
        return;
      }
      const nextZ = Math.max(
        0.14,
        Math.min(2.6, Number((g.pinchZoom * (dist / g.pinchDist)).toFixed(3)))
      );
      const wx = (g.pinchMidX - g.pinchPanX) / g.pinchZoom;
      const wy = (g.pinchMidY - g.pinchPanY) / g.pinchZoom;
      setZoom(nextZ);
      setPan({
        x: midX - wx * nextZ,
        y: midY - wy * nextZ,
      });
      return;
    }

    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const pt = screenToWorld(t.clientX, t.clientY);
    setCursorWorld(pt);

    if (g.mode === 'marquee') {
      g.moved = true;
      setMarqueeBox((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }

    if (g.mode === 'pan') {
      const dxPx = t.clientX - g.startX;
      const dyPx = t.clientY - g.startY;
      if (!g.moved && Math.hypot(dxPx, dyPx) > 7) {
        g.moved = true;
        clearSchLongPress();
      }
      if (g.moved) {
        setPan({ x: g.startPanX + dxPx, y: g.startPanY + dyPx });
      }
      return;
    }

    if (g.mode === 'comp' && dragState) {
      const dx = pt.x - dragState.startWorld.x;
      const dy = pt.y - dragState.startWorld.y;
      if (dx !== 0 || dy !== 0) g.moved = true;
      const s = new Set(dragState.movingIds);
      setComps(
        dragState.initialComps.map((c) =>
          s.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c
        )
      );
      if (rubberBandWires) {
        setWires(
          stretchSchematicWiresForDrag(
            dragState.initialComps,
            dragState.initialWires,
            s,
            dx,
            dy
          )
        );
      }
      return;
    }

    if (g.mode === 'wireSeg' && wireDragState) {
      const dx = pt.x - wireDragState.startWorld.x;
      const dy = pt.y - wireDragState.startWorld.y;
      const nextCoord =
        wireDragState.axis === 'v' ? wireDragState.origCoord + dx : wireDragState.origCoord + dy;
      if (nextCoord !== wireDragState.curCoord) {
        g.moved = true;
        setWireDragState((prev) => (prev ? { ...prev, curCoord: nextCoord } : null));
      }
      setWires(
        slideSchematicWireSegment(
          wireDragState.initialComps,
          wireDragState.initialWires,
          wireDragState.wireId,
          wireDragState.segIdx,
          dx,
          dy
        )
      );
    }
  };

  const handleCanvasTouchEnd = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTsRef.current = Date.now();
    clearSchLongPress();
    const g = touchGestureRef.current;
    if (e.touches.length === 0) {
      if (g.mode === 'marquee' && marqueeBox) {
        commitMarqueeSelection(marqueeBox);
      } else if (g.mode === 'pan' && !g.moved && tool === 'select') {
        setSelectedCompIds([]);
        setSelectedWireIds([]);
        setHighlightedNet(null);
      }
      if (dragState || wireDragState) {
        handleCanvasMouseUp();
      }
      g.mode = 'none';
      g.moved = false;
    }
  };

  const applyLoadTemplate = (tpl: SchematicTemplate) => {
    const nextComps: SchematicComp[] = JSON.parse(JSON.stringify(tpl.comps));
    commitChange(nextComps, JSON.parse(JSON.stringify(tpl.wires)));
    setCellName(tpl.cellName);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setHighlightedNet(null);
    setMobileDrawer('none');
    setMobileMoreOpen(false);
    fitViewFor(nextComps);
  };

  const handleLoadTemplate = (tpl: SchematicTemplate) => {
    if (comps.length === 0 && wires.length === 0) {
      applyLoadTemplate(tpl);
      return;
    }
    setPendingSheetConfirm({
      titleEn: 'Replace Current Schematic with Template?',
      titleTr: 'Mevcut Şema Hazır Şablonla Değiştirilsin mi?',
      subtitle: tpl.label,
      bodyEn: `Your current schematic "${cellName}" (${analysis.mosCount} MOS, ${analysis.passiveCount} R/C, ${wires.length} wires) will be replaced by "${tpl.label}". (You can still undo with Ctrl+Z.)`,
      bodyTr: `Mevcut "${cellName}" şemanız (${analysis.mosCount} MOS, ${analysis.passiveCount} R/C, ${wires.length} kablo) "${tpl.label}" şablonuyla değiştirilecek. (İsterseniz Ctrl+Z ile geri alabilirsiniz.)`,
      confirmEn: 'Yes, Load Template',
      confirmTr: 'Evet, Şablonu Yükle',
      onConfirm: () => applyLoadTemplate(tpl),
    });
  };

  const handleRequestBlankSheet = () => {
    setMobileDrawer('none');
    const clearNow = () => {
      commitChange([], []);
      setCellName('CUSTOM_SCH');
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setWireDraftPts([]);
      setHighlightedNet(null);
    };
    if (comps.length === 0 && wires.length === 0) {
      clearNow();
      return;
    }
    setPendingSheetConfirm({
      titleEn: 'Clear Entire Schematic Sheet?',
      titleTr: 'Tüm Şema Sayfası Temizlensin mi?',
      subtitle: cellName,
      bodyEn: `All ${comps.length} symbol(s) and ${wires.length} wire(s) on "${cellName}" will be removed to start a blank schematic. (You can still undo with Ctrl+Z.)`,
      bodyTr: `"${cellName}" üzerindeki ${comps.length} sembol ve ${wires.length} kablo temizlenip boş şema açılacak. (Ctrl+Z ile geri alabilirsiniz.)`,
      confirmEn: 'Yes, Clear Sheet',
      confirmTr: 'Evet, Sayfayı Temizle',
      onConfirm: clearNow,
    });
  };

  const handleRequestFullLayoutPush = (autoRoute: boolean) => {
    const runReplace = () => {
      lastSyncedSpiceRef.current = analysis.spiceText;
      setShowSyncPrompt(false);
      onPushSchematicToLayout(analysis.spiceText, autoRoute, cellName);
      onClose();
    };
    if (!hasExistingLayout) {
      runReplace();
      return;
    }
    setPendingSheetConfirm({
      titleEn: autoRoute
        ? 'Replace Existing Layout & Auto-Route?'
        : 'Replace Existing Layout with Unrouted Devices?',
      titleTr: autoRoute
        ? 'Mevcut Layout Silinip Sıfırdan Kurulsun mu?'
        : 'Mevcut Layout Silinip Kablosuz Elemanlar Konsun mu?',
      subtitle: `${cellName} (${analysis.mosCount} MOS${analysis.passiveCount > 0 ? ` + ${analysis.passiveCount} R/C` : ''})`,
      bodyEn:
        'Your current Layout shapes and manual routing on the canvas will be completely replaced by a newly generated layout. To keep your existing routing, choose Sync ECO instead.',
      bodyTr:
        'Tuvaldeki mevcut Layout çiziminiz ve elle yaptığınız bağlantılar tamamen silinip sıfırdan kurulacak. Mevcut bağlantılarınızı korumak için ECO Senkron seçeneğini kullanabilirsiniz.',
      confirmEn: autoRoute ? 'Yes, Replace & Auto-Route' : 'Yes, Replace Layout',
      confirmTr: autoRoute ? 'Evet, Sıfırdan Kur & Bağla' : 'Evet, Mevcut Layout’u Değiştir',
      onConfirm: runReplace,
      altLabelEn: 'Sync Changes Instead (ECO — Keep Existing Routing ✓)',
      altLabelTr: 'Bunun Yerine ECO Senkronla (Mevcut Routing Korunur ✓)',
      onAlt: () => {
        lastSyncedSpiceRef.current = analysis.spiceText;
        setShowSyncPrompt(false);
        onAppendSchematicDevices(analysis.spiceText, cellName);
        onClose();
      },
    });
  };

  const handleExportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const svgString = buildComposerPublicationSvg(svg, comps, wires, cellName);
    downloadSvgFile(svgString, `${cellName.toLowerCase()}_schematic.svg`);
  };

  const handleExportPng = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const svgString = buildComposerPublicationSvg(svg, comps, wires, cellName);
    void downloadSvgAsPng(svgString, `${cellName.toLowerCase()}_schematic.png`, {
      scale: 3,
      background: '#ffffff',
    });
  };

  const handleExportCir = () => {
    const blob = new Blob([analysis.spiceText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cellName.toLowerCase()}.cir`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderComponentSymbol = (c: SchematicComp, isGhost = false) => {
    const isSel = !isGhost && selectedCompIds.includes(c.id);
    const transformStr = `translate(${c.x}, ${c.y}) rotate(${c.rot90 * 90}) scale(${c.flipX ? -1 : 1}, 1)`;
    const worldPins = getWorldPins(c);

    const onCompMouseDown = (e: React.MouseEvent) => {
      if (Date.now() - lastTouchTsRef.current < 450) return;
      if (isGhost) return;
      if (tool === 'wire') return; // let pin or wire handler fire
      e.stopPropagation();
      const pt = screenToWorld(e.clientX, e.clientY);
      const nextSel = e.shiftKey
        ? selectedCompIds.includes(c.id)
          ? selectedCompIds.filter((id) => id !== c.id)
          : [...selectedCompIds, c.id]
        : selectedCompIds.includes(c.id)
        ? selectedCompIds
        : [c.id];
      setSelectedCompIds(nextSel);
      if (!e.shiftKey && !selectedCompIds.includes(c.id)) {
        setSelectedWireIds([]);
        setHighlightedNet(null);
      }
      const snapComps: SchematicComp[] = JSON.parse(JSON.stringify(comps));
      const snapWires: SchematicWire[] = JSON.parse(JSON.stringify(wires));
      setDragState({
        startWorld: pt,
        initialComps: snapComps,
        initialWires: snapWires,
        originComps: snapComps,
        originWires: snapWires,
        movingIds: nextSel,
      });
    };

    const onCompTouchStart = (e: React.TouchEvent) => {
      if (e.touches.length !== 1 || isGhost || tool === 'wire' || tool === 'place') return;
      lastTouchTsRef.current = Date.now();
      clearSchLongPress();
      if (mobileMoreOpen) setMobileMoreOpen(false);
      e.stopPropagation();
      const t = e.touches[0];
      const pt = screenToWorld(t.clientX, t.clientY);
      setCursorWorld(pt);
      if (mobileMultiSelect) {
        // Canva-style tap-to-add/remove in Multi-Select mode!
        const nextSel = selectedCompIds.includes(c.id)
          ? selectedCompIds.filter((id) => id !== c.id)
          : [...selectedCompIds, c.id];
        setSelectedCompIds(nextSel);
        touchGestureRef.current.mode = 'none';
        return;
      }
      const nextSel = selectedCompIds.includes(c.id) ? selectedCompIds : [c.id];
      setSelectedCompIds(nextSel);
      if (!selectedCompIds.includes(c.id)) {
        setSelectedWireIds([]);
        setHighlightedNet(null);
      }
      const snapComps: SchematicComp[] = JSON.parse(JSON.stringify(comps));
      const snapWires: SchematicWire[] = JSON.parse(JSON.stringify(wires));
      setDragState({
        startWorld: pt,
        initialComps: snapComps,
        initialWires: snapWires,
        originComps: snapComps,
        originWires: snapWires,
        movingIds: nextSel,
      });
      touchGestureRef.current = {
        ...touchGestureRef.current,
        mode: 'comp',
        startX: t.clientX,
        startY: t.clientY,
        moved: false,
      };
    };

    const drawBody = () => {
      if (c.kind === 'pmos' || c.kind === 'nmos') {
        const isP = c.kind === 'pmos';
        const col = isP ? '#fb923c' : '#34d399';
        return (
          <g>
            {/* Gate bar & oxide channel */}
            <line x1={-16} y1={-20} x2={-16} y2={20} stroke={col} strokeWidth={2.6} />
            <line x1={-10} y1={-22} x2={-10} y2={22} stroke={col} strokeWidth={2.2} />
            {/* Drain/Source leads */}
            <line x1={-10} y1={-16} x2={0} y2={-16} stroke={col} strokeWidth={2.2} />
            <line x1={0} y1={-16} x2={0} y2={-40} stroke={col} strokeWidth={2.2} />
            <line x1={-10} y1={16} x2={0} y2={16} stroke={col} strokeWidth={2.2} />
            <line x1={0} y1={16} x2={0} y2={40} stroke={col} strokeWidth={2.2} />
            {/* Body tie arrow */}
            <line x1={-10} y1={0} x2={12} y2={0} stroke="#94a3b8" strokeWidth={1.5} />
            {isP ? (
              <polygon points="4,0 -4,-4 -4,4" fill={col} />
            ) : (
              <polygon points="-9,0 -1,-4 -1,4" fill={col} />
            )}
            {/* Gate lead + PMOS inversion bubble */}
            {isP ? (
              <>
                <circle cx={-21} cy={0} r={4.5} fill="#020617" stroke={col} strokeWidth={2.2} />
                <line x1={-40} y1={0} x2={-25.5} y2={0} stroke={col} strokeWidth={2.2} />
              </>
            ) : (
              <line x1={-40} y1={0} x2={-16} y2={0} stroke={col} strokeWidth={2.2} />
            )}
          </g>
        );
      }
      if (c.kind === 'res') {
        return (
          <g>
            <line x1={0} y1={-40} x2={0} y2={-22} stroke="#f472b6" strokeWidth={2.2} />
            <polyline
              points="0,-22 9,-17 -9,-10 9,-3 -9,4 9,11 -9,17 0,22"
              fill="none"
              stroke="#f472b6"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
            <line x1={0} y1={22} x2={0} y2={40} stroke="#f472b6" strokeWidth={2.2} />
          </g>
        );
      }
      if (c.kind === 'cap') {
        return (
          <g>
            <line x1={0} y1={-40} x2={0} y2={-6} stroke="#38bdf8" strokeWidth={2.2} />
            <line x1={-16} y1={-6} x2={16} y2={-6} stroke="#38bdf8" strokeWidth={3} />
            <line x1={-16} y1={6} x2={16} y2={6} stroke="#38bdf8" strokeWidth={3} />
            <line x1={0} y1={6} x2={0} y2={40} stroke="#38bdf8" strokeWidth={2.2} />
          </g>
        );
      }
      if (c.kind === 'vdc' || c.kind === 'vpulse') {
        return (
          <g>
            <line x1={0} y1={-40} x2={0} y2={-18} stroke="#a78bfa" strokeWidth={2.2} />
            <circle cx={0} cy={0} r={18} fill="#0f172a" stroke="#a78bfa" strokeWidth={2.2} />
            <line x1={0} y1={18} x2={0} y2={40} stroke="#a78bfa" strokeWidth={2.2} />
            {c.kind === 'vdc' ? (
              <>
                <text x={0} y={-4} textAnchor="middle" fill="#e9d5ff" fontSize="12" fontWeight="bold">+</text>
                <text x={0} y={13} textAnchor="middle" fill="#a78bfa" fontSize="13" fontWeight="bold">−</text>
              </>
            ) : (
              <polyline
                points="-10,6 -5,6 -5,-6 5,-6 5,6 10,6"
                fill="none"
                stroke="#e9d5ff"
                strokeWidth={2}
              />
            )}
          </g>
        );
      }
      if (c.kind === 'vdd') {
        return (
          <g>
            <line x1={-18} y1={0} x2={18} y2={0} stroke="#f87171" strokeWidth={3.5} />
            <line x1={0} y1={0} x2={0} y2={20} stroke="#f87171" strokeWidth={2.2} />
          </g>
        );
      }
      if (c.kind === 'gnd') {
        return (
          <g>
            <line x1={0} y1={-20} x2={0} y2={0} stroke="#60a5fa" strokeWidth={2.2} />
            <line x1={-16} y1={0} x2={16} y2={0} stroke="#60a5fa" strokeWidth={2.6} />
            <line x1={-10} y1={6} x2={10} y2={6} stroke="#60a5fa" strokeWidth={2.2} />
            <line x1={-4} y1={12} x2={4} y2={12} stroke="#60a5fa" strokeWidth={1.8} />
          </g>
        );
      }
      if (c.kind === 'port_in') {
        return (
          <polygon
            points="-26,-12 24,-12 40,0 24,12 -26,12"
            fill="#0c4a6e"
            stroke="#38bdf8"
            strokeWidth={2}
          />
        );
      }
      if (c.kind === 'port_out') {
        return (
          <polygon
            points="-40,0 -24,-12 26,-12 26,12 -24,12"
            fill="#3b0764"
            stroke="#c084fc"
            strokeWidth={2}
          />
        );
      }
      // net_label
      return (
        <g>
          <rect x={-26} y={-10} width={52} height={20} rx={4} fill="#064e3b" stroke="#34d399" strokeWidth={1.6} />
        </g>
      );
    };

    const wUm = ((c.wLambda ?? 6) * tech.lambdaUm).toFixed(2);
    const lUm = ((c.lLambda ?? 2) * tech.lambdaUm).toFixed(2);

    return (
      <g key={c.id} opacity={isGhost ? 0.55 : 1} data-export-ignore={isGhost ? 'true' : undefined}>
        <g
          transform={transformStr}
          onMouseDown={onCompMouseDown}
          onTouchStart={onCompTouchStart}
          className={isGhost ? 'pointer-events-none' : tool === 'select' ? 'cursor-move' : ''}
        >
          {/* Invisible hit target */}
          <rect x={-36} y={-36} width={72} height={72} fill="transparent" data-export-ignore="true" />
          {isSel && (
            <rect
              x={-44}
              y={-44}
              width={88}
              height={88}
              rx={8}
              fill="rgba(56,189,248,0.12)"
              stroke="#38bdf8"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              data-export-ignore="true"
            />
          )}
          {drawBody()}
        </g>

        {/* Crisp Upright Text Labels (smart placement for horizontal rotated FETs & mirrored pairs!) */}
        {c.kind === 'pmos' || c.kind === 'nmos' ? (
          c.rot90 === 1 || c.rot90 === 3 ? (
            <g className="pointer-events-none font-mono">
              <text
                x={c.x}
                y={c.y + 28}
                textAnchor="middle"
                fill={c.kind === 'pmos' ? '#fdba74' : '#6ee7b7'}
                fontSize="10.5"
                fontWeight="bold"
              >
                {c.name}
              </text>
              <text
                x={c.x}
                y={c.y + 40}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="9"
              >
                {c.wLambda}/{c.lLambda}λ ({wUm}/{lUm}µm)
              </text>
            </g>
          ) : (
            <g className="pointer-events-none font-mono">
              <text
                x={c.x + (c.flipX ? -16 : 16)}
                y={c.y - 6}
                textAnchor={c.flipX ? 'end' : 'start'}
                fill={c.kind === 'pmos' ? '#fdba74' : '#6ee7b7'}
                fontSize="10.5"
                fontWeight="bold"
              >
                {c.name}
              </text>
              <text
                x={c.x + (c.flipX ? -16 : 16)}
                y={c.y + 7}
                textAnchor={c.flipX ? 'end' : 'start'}
                fill="#cbd5e1"
                fontSize="9"
              >
                {c.wLambda}/{c.lLambda}λ ({wUm}/{lUm}µm)
              </text>
              {(c.mult ?? 1) > 1 && (
                <text
                  x={c.x + (c.flipX ? -16 : 16)}
                  y={c.y + 19}
                  textAnchor={c.flipX ? 'end' : 'start'}
                  fill="#fde047"
                  fontSize="8.5"
                >
                  m={c.mult}
                </text>
              )}
            </g>
          )
        ) : c.kind === 'vdd' ? (
          <text
            x={c.x}
            y={c.y - 8}
            textAnchor="middle"
            fill="#fca5a5"
            fontSize="11"
            fontWeight="bold"
            className="pointer-events-none font-mono"
          >
            {c.name}
          </text>
        ) : c.kind === 'gnd' ? (
          <text
            x={c.x}
            y={c.y + 25}
            textAnchor="middle"
            fill="#93c5fd"
            fontSize="10"
            fontWeight="bold"
            className="pointer-events-none font-mono"
          >
            GND
          </text>
        ) : c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'net_label' ? (
          <text
            x={c.x + (c.kind === 'port_in' ? -2 : c.kind === 'port_out' ? 2 : 0)}
            y={c.y + 4}
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="10.5"
            fontWeight="bold"
            className="pointer-events-none font-mono"
          >
            {c.name}
          </text>
        ) : c.rot90 === 1 || c.rot90 === 3 ? (
          <g className="pointer-events-none font-mono">
            <text
              x={c.x}
              y={c.y - 26}
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="10.5"
              fontWeight="bold"
            >
              {c.name}
            </text>
            <text
              x={c.x}
              y={c.y - 14}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="9.5"
            >
              {c.value}
            </text>
          </g>
        ) : (
          <g className="pointer-events-none font-mono">
            <text x={c.x + 22} y={c.y - 3} fill="#e2e8f0" fontSize="10.5" fontWeight="bold">
              {c.name}
            </text>
            <text x={c.x + 22} y={c.y + 11} fill="#94a3b8" fontSize="9.5">
              {c.value}
            </text>
          </g>
        )}

        {/* World-Transformed Clickable Pin Terminals (hidden in clean print SVG export) */}
        {!isGhost &&
          worldPins.map((wp) => {
            const netNm = analysis.nodeNetMap.get(ptKey(wp.x, wp.y)) || '';
            const isHiNet = highlightedNet && netNm === highlightedNet;
            return (
              <g
                key={wp.id}
                data-export-ignore="true"
                onMouseDown={(e) => {
                  if (Date.now() - lastTouchTsRef.current < 450) return;
                  e.stopPropagation();
                  if (tool !== 'wire') {
                    setTool('wire');
                    setPlacingKind(null);
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                    return;
                  }
                  if (wireDraftPts.length === 0) {
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                  } else {
                    const prev = wireDraftPts[wireDraftPts.length - 1];
                    const seg = makeManhattanPoints(prev, { x: wp.x, y: wp.y }, wireBend);
                    commitChange(
                      comps,
                      normalizeSchematicWires(comps, [
                        ...wires,
                        { id: `w_${Date.now().toString(36)}`, points: [...wireDraftPts, ...seg.slice(1)] },
                      ])
                    );
                    setWireDraftPts([]);
                  }
                }}
                onTouchStart={(e) => {
                  if (e.touches.length !== 1 || tool === 'place') return;
                  lastTouchTsRef.current = Date.now();
                  if (mobileMoreOpen) setMobileMoreOpen(false);
                  e.stopPropagation();
                  setCursorWorld({ x: wp.x, y: wp.y });
                  if (tool !== 'wire') {
                    setTool('wire');
                    setPlacingKind(null);
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                    return;
                  }
                  if (wireDraftPts.length === 0) {
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                  } else {
                    const prev = wireDraftPts[wireDraftPts.length - 1];
                    const seg = makeManhattanPoints(prev, { x: wp.x, y: wp.y }, wireBend);
                    commitChange(
                      comps,
                      normalizeSchematicWires(comps, [
                        ...wires,
                        { id: `w_${Date.now().toString(36)}`, points: [...wireDraftPts, ...seg.slice(1)] },
                      ])
                    );
                    setWireDraftPts([]);
                  }
                }}
                className="cursor-crosshair"
              >
                <circle cx={wp.x} cy={wp.y} r={isCompactSchematic ? 16 : 10} fill="transparent" />
                {(c.kind !== 'net_label' || isHiNet) && (
                  <circle
                    cx={wp.x}
                    cy={wp.y}
                    r={isHiNet ? 5.5 : 3.6}
                    fill={isHiNet ? '#fde047' : '#020617'}
                    stroke={isHiNet ? '#ffffff' : '#38bdf8'}
                    strokeWidth={2}
                  />
                )}
                <title>{`${c.name}.${wp.id} (Net: ${netNm})`}</title>
              </g>
            );
          })}
      </g>
    );
  };

  return (
    <div className="fixed inset-0 h-[100dvh] z-50 bg-slate-950 flex flex-col text-xs text-slate-200 select-none overflow-hidden">
      {/* ==================== TOP INDUSTRIAL SCHEMATIC TOOLBAR ==================== */}
      {isCompactSchematic ? (
        <header className="min-h-11 px-2 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-1.5 shrink-0 relative z-30">
          <div className="flex items-center gap-1.5 min-w-0 shrink">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow shrink-0">
              <Waypoints className="w-3.5 h-3.5 text-white" />
            </div>
            <input
              type="text"
              value={cellName}
              onChange={(e) => setCellName(e.target.value.toUpperCase())}
              className="bg-slate-950 border border-slate-700 rounded-md px-1.5 py-1 font-mono text-[11px] font-bold text-emerald-300 w-[86px] sm:w-32 min-w-0 focus:outline-none focus:border-emerald-400"
              title={lang === 'en' ? 'Schematic Cell Name' : 'Şema Hücre Adı'}
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="mobile-sch-palette-btn"
              onClick={() => {
                setMobileMoreOpen(false);
                setMobileDrawer((cur) => (cur === 'palette' ? 'none' : 'palette'));
              }}
              className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 transition shrink-0 ${
                mobileDrawer === 'palette'
                  ? 'bg-emerald-600 text-white border-emerald-400 shadow'
                  : 'bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 border-emerald-500/45'
              }`}
              title={lang === 'en' ? 'Components & Templates' : 'Elemanlar & Şablonlar'}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'en' ? 'Add' : 'Ekle'}</span>
            </button>

            <button
              type="button"
              data-testid="mobile-sch-inspector-btn"
              onClick={() => {
                setMobileMoreOpen(false);
                setMobileDrawer((cur) => (cur === 'inspector' ? 'none' : 'inspector'));
              }}
              className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 transition shrink-0 relative ${
                mobileDrawer === 'inspector'
                  ? 'bg-sky-600 text-white border-sky-400 shadow'
                  : 'bg-slate-800 hover:bg-slate-700 text-sky-200 border-slate-700'
              }`}
              title={
                lang === 'en'
                  ? 'Inspector, ERC, Live SPICE & Push to Layout'
                  : 'Özellikler, ERC, Canlı SPICE & Layout’a Aktar'
              }
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'en' ? 'SPICE' : 'SPICE'}</span>
              {(selectedComp || hasUnsyncedLayoutChanges) && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    hasUnsyncedLayoutChanges ? 'bg-amber-300 animate-pulse' : 'bg-emerald-400'
                  }`}
                />
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                data-testid="mobile-sch-more-btn"
                onClick={() => {
                  setMobileDrawer('none');
                  setMobileMoreOpen((v) => !v);
                }}
                className={`p-1.5 rounded-lg border transition shrink-0 ${
                  mobileMoreOpen
                    ? 'bg-indigo-600 text-white border-indigo-400'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
                title={lang === 'en' ? 'More Tools & Exports' : 'Diğer Araçlar & Dışa Aktar'}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {mobileMoreOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setMobileMoreOpen(false)}
                  />
                  <div
                    data-testid="mobile-sch-more-menu"
                    className="absolute right-0 top-10 z-50 w-60 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-2 space-y-1.5"
                  >
                    {liveLvs && liveLvs.status !== 'empty' && (
                      <div
                        className={`px-2.5 py-1.5 rounded-lg border font-mono text-[11px] font-bold flex items-center justify-between ${
                          liveLvs.status === 'pass'
                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                            : 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <GitCompare className="w-3.5 h-3.5 shrink-0" />
                          <span>LVS</span>
                        </span>
                        <span>
                          {liveLvs.status === 'pass'
                            ? 'Clean ✓'
                            : `${liveLvs.issues.length} ${lang === 'en' ? 'diff' : 'fark'}`}
                        </span>
                      </div>
                    )}

                    {hasAnyLayoutDevices && (
                      <button
                        type="button"
                        data-testid="sync-from-layout-btn"
                        onClick={() => {
                          setMobileMoreOpen(false);
                          setShowLayoutSyncPrompt(true);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg bg-teal-950/70 hover:bg-teal-900/70 border border-teal-500/45 text-teal-100 font-bold text-[11px] flex items-center justify-between gap-1.5"
                      >
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                          <span>{lang === 'en' ? 'Sync From Layout' : 'Layout’tan Al'}</span>
                        </span>
                        {layoutDiff.totalAddedSymbolCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold font-mono">
                            +{layoutDiff.totalAddedSymbolCount}
                          </span>
                        )}
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={comps.length === 0}
                        onClick={() => {
                          setMobileMoreOpen(false);
                          handleAutoTidy();
                        }}
                        className="px-2 py-1.5 rounded-lg bg-fuchsia-950/70 hover:bg-fuchsia-900/70 border border-fuchsia-500/45 text-fuchsia-200 font-bold text-[11px] flex items-center justify-center gap-1 disabled:opacity-35"
                      >
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>{lang === 'en' ? 'Auto-Tidy' : 'Oto-Düzen'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRubberBandWires((r) => !r)}
                        className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] flex items-center justify-center gap-1 ${
                          rubberBandWires
                            ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        <span>{rubberBandWires ? '⛓ Stretch' : '⛓ Detach'}</span>
                      </button>
                    </div>

                    <div className="border-t border-slate-800 pt-1.5">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1">
                        {lang === 'en' ? 'Export Schematic' : 'Şemayı İndir'}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMoreOpen(false);
                            handleExportSvg();
                          }}
                          className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-bold text-[10.5px] flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3 shrink-0" />
                          <span>SVG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMoreOpen(false);
                            handleExportPng();
                          }}
                          className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 font-bold text-[10.5px] flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3 shrink-0" />
                          <span>PNG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMoreOpen(false);
                            handleExportCir();
                          }}
                          className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[10.5px] flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3 shrink-0" />
                          <span>.cir</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              data-testid="mobile-sch-close-btn"
              onClick={handleRequestSwitchToLayout}
              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 shadow transition"
              title={
                lang === 'en'
                  ? 'Close Schematic Composer and switch back to Layout View'
                  : 'Şema Editörünü kapat ve Layout görünümüne dön'
              }
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Layout</span>
              {hasUnsyncedChanges && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />
              )}
            </button>
          </div>
        </header>
      ) : (
      <header className="h-12 px-2.5 xl:px-4 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-2 min-w-0 shrink">
          <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow shrink-0">
            <Waypoints className="w-4 h-4 text-white" />
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="hidden 2xl:inline font-bold text-sm text-white whitespace-nowrap">
              {lang === 'en' ? 'Schematic Composer' : 'Şema Editörü (Composer)'}
            </span>
            <input
              type="text"
              value={cellName}
              onChange={(e) => setCellName(e.target.value.toUpperCase())}
              className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 font-mono text-xs font-bold text-emerald-300 w-24 xl:w-32 2xl:w-36 focus:outline-none focus:border-emerald-400"
              title={lang === 'en' ? 'Schematic Cell Name' : 'Şema Hücre Adı'}
            />
            <span className="hidden 2xl:inline text-[10.5px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800 whitespace-nowrap truncate max-w-[180px]">
              {tech.name} (1λ={tech.lambdaUm}µm)
            </span>
          </div>
        </div>

        {/* Center Editing Tools */}
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 shrink-0">
          <button
            onClick={() => {
              setTool('select');
              setPlacingKind(null);
              setWireDraftPts([]);
            }}
            className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
              tool === 'select'
                ? 'bg-sky-600 text-white shadow'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Select & Move (V)"
          >
            <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? 'Select (V)' : 'Seç (V)'}</span>
          </button>
          <button
            onClick={() => {
              setTool('wire');
              setPlacingKind(null);
            }}
            className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
              tool === 'wire'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Orthogonal Wire (W — Space flips bend)"
          >
            <Waypoints className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? 'Wire (W)' : 'Kablo (W)'}</span>
          </button>
          <button
            onClick={() => setRubberBandWires((r) => !r)}
            className={`px-2 py-1 rounded-md font-bold text-[10.5px] flex items-center gap-1 whitespace-nowrap shrink-0 transition border ${
              rubberBandWires
                ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title={
              lang === 'en'
                ? 'Rubber-Band Wires (Stretch Mode): connected wires stretch orthogonally when dragging ports/devices'
                : 'Esnek Kablo Takibi (Stretch): port/eleman sürüklerken bağlı kablolar dik açıyla birlikte gelir'
            }
          >
            <span>{rubberBandWires ? '⛓ Stretch' : '⛓ Detach'}</span>
          </button>
          <button
            onClick={handleAutoTidy}
            disabled={comps.length === 0}
            className="px-2 py-1 rounded-md font-bold text-[10.5px] flex items-center gap-1 whitespace-nowrap shrink-0 transition border bg-fuchsia-950/70 hover:bg-fuchsia-900/70 border-fuchsia-500/50 text-fuchsia-200 disabled:opacity-30"
            title={
              lang === 'en'
                ? 'Topology-Aware Auto-Tidy: auto-faces Current Mirrors, Diff Pairs, 5T OTA / Miller Op-Amp, 6T SRAM & CMOS Gates cleanly (Undoable with Ctrl+Z)'
                : 'Topoloji Odaklı Oto-Düzen: Akım Aynaları, Fark Çiftleri, 5T OTA / Miller Op-Amp, 6T SRAM ve CMOS Kapılarını karşılıklı ve çakışmasız dizer (Ctrl+Z ile geri alınır)'
            }
          >
            <Sparkles className="w-3 h-3 text-fuchsia-300 shrink-0" />
            <span>{lang === 'en' ? 'Auto-Tidy' : 'Oto-Düzen'}</span>
          </button>

          <div className="w-px h-4 bg-slate-800 mx-0.5" />

          <button
            onClick={handleRotateSelected}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
            title="Rotate 90° (R)"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleFlipSelected}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
            title="Mirror Horizontal (H)"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleDuplicateSelected}
            disabled={selectedCompIds.length === 0}
            className="p-1.5 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-300 hover:text-white"
            title="Duplicate (Ctrl+D)"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleDeleteSelected}
            disabled={selectedCompIds.length === 0 && selectedWireIds.length === 0}
            className="p-1.5 rounded hover:bg-rose-900/60 disabled:opacity-30 text-rose-300"
            title="Delete (Del)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-800 mx-0.5" />

          <button
            onClick={handleUndo}
            disabled={past.length === 0}
            className="p-1.5 rounded hover:bg-slate-800 disabled:opacity-30 text-sky-400"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleRedo}
            disabled={future.length === 0}
            className="p-1.5 rounded hover:bg-slate-800 disabled:opacity-30 text-sky-400"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-800 mx-0.5" />

          <button
            onClick={() => setZoom((z) => Math.max(0.12, Number((z - 0.15).toFixed(2))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={fitView}
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 font-mono text-[10.5px]"
            title="Fit View (F)"
          >
            Fit
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Exports & Close */}
        <div className="flex items-center gap-1.5">
          {liveLvs && liveLvs.status !== 'empty' && (
            <div
              className={`px-2 py-1 rounded-lg border font-mono text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                liveLvs.status === 'pass'
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                  : 'bg-rose-500/15 border-rose-500/45 text-rose-300'
              }`}
              title={
                liveLvs.status === 'pass'
                  ? lang === 'en'
                    ? 'Current schematic matches physical Layout (LVS Clean)'
                    : 'Mevcut şema fiziksel Layout ile birebir eşleşiyor (LVS Temiz)'
                  : lang === 'en'
                  ? `Schematic vs Layout: ${liveLvs.issues.length} LVS difference(s)`
                  : `Şema vs Layout: ${liveLvs.issues.length} LVS farkı`
              }
            >
              <GitCompare className="w-3 h-3 shrink-0" />
              <span>
                {liveLvs.status === 'pass'
                  ? lang === 'en'
                    ? 'LVS ✓'
                    : 'LVS ✓'
                  : `LVS: ${liveLvs.issues.length}`}
              </span>
            </div>
          )}
          {hasAnyLayoutDevices && (
            <button
              onClick={() => setShowLayoutSyncPrompt(true)}
              data-testid="sync-from-layout-btn"
              className={`px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition ${
                hasUnsyncedLayoutChanges
                  ? 'bg-teal-600/25 hover:bg-teal-600/40 border-teal-400/70 text-teal-100 shadow shadow-teal-950/50'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-teal-300'
              }`}
              title={
                lang === 'en'
                  ? 'Import or ECO-sync MOSFETs, Resistors & Capacitors from Layout into Schematic'
                  : 'Layout’taki MOSFET, Direnç ve Kapasitör değişikliklerini Şematiğe aktar'
              }
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-300 shrink-0" />
              <span>{lang === 'en' ? 'From Layout' : 'Layout’tan Al'}</span>
              {layoutDiff.totalAddedSymbolCount > 0 || layoutDiff.removedCompIds.length > 0 ? (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold font-mono leading-tight">
                  {[
                    layoutDiff.totalAddedSymbolCount > 0 ? `+${layoutDiff.totalAddedSymbolCount}` : '',
                    layoutDiff.removedCompIds.length > 0 ? `-${layoutDiff.removedCompIds.length}` : '',
                  ]
                    .filter(Boolean)
                    .join('/')}
                </span>
              ) : hasUnsyncedLayoutChanges ? (
                <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
              ) : null}
            </button>
          )}
          <button
            onClick={handleExportSvg}
            className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-semibold flex items-center gap-1 shrink-0"
            title={
              lang === 'en'
                ? 'Export print-ready Black-on-White IEEE Vector SVG (auto-cropped)'
                : 'Baskıya hazır Beyaz Üzerine Siyah IEEE Vektör SVG indir (otomatik kırpılmış)'
            }
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">SVG</span>
          </button>
          <button
            onClick={handleExportPng}
            className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 font-semibold flex items-center gap-1 shrink-0"
            title={
              lang === 'en'
                ? 'Export print-ready 3× HiDPI Black-on-White PNG image (auto-cropped)'
                : 'Baskıya hazır yüksek çözünürlüklü (3× HiDPI) PNG görseli indir'
            }
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">PNG</span>
          </button>
          <button
            onClick={handleExportCir}
            className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold flex items-center gap-1 shrink-0"
            title={lang === 'en' ? 'Download SPICE .cir netlist' : 'SPICE .cir netlist indir'}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">.cir</span>
          </button>
          <button
            onClick={handleRequestSwitchToLayout}
            className="px-2.5 xl:px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow transition relative"
            title={
              lang === 'en'
                ? 'Close Schematic Composer and switch back to Layout View'
                : 'Şema Editörünü kapat ve Layout görünümüne dön'
            }
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">
              {lang === 'en' ? 'Switch to Layout View' : 'Layout Görünümüne Dön'}
            </span>
            <span className="xl:hidden">
              {lang === 'en' ? 'Layout' : 'Layout'}
            </span>
            {hasUnsyncedChanges && (
              <span
                className="w-2 h-2 rounded-full bg-amber-300 animate-pulse"
                title={
                  lang === 'en'
                    ? 'Unsynced schematic changes'
                    : 'Layout’a aktarılmamış şema değişiklikleri var'
                }
              />
            )}
          </button>
        </div>
      </header>
      )}

      {/* ==================== 3-PANE WORKSPACE (RESPONSIVE DRAWERS ON MOBILE) ==================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Mobile Slide-Over Backdrop */}
        {isCompactSchematic && mobileDrawer !== 'none' && (
          <div
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-[2px]"
            onClick={() => setMobileDrawer('none')}
          />
        )}

        {/* LEFT PALETTE: COMPONENTS & TEMPLATES */}
        {(!isCompactSchematic || mobileDrawer === 'palette') && (
        <aside
          data-testid="schematic-left-palette"
          className={
            isCompactSchematic
              ? 'fixed inset-y-0 left-0 z-40 w-[276px] max-w-[86vw] bg-slate-900 border-r border-slate-700 p-3 flex flex-col gap-3 overflow-y-auto shadow-2xl'
              : 'w-60 bg-slate-900 border-r border-slate-800 p-3 flex flex-col gap-3 overflow-y-auto shrink-0'
          }
        >
          {isCompactSchematic && (
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 shrink-0">
              <span className="font-bold text-xs text-white flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                {lang === 'en' ? 'Add Component / Template' : 'Eleman / Şablon Ekle'}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawer('none')}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* Active Devices */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              {lang === 'en' ? 'CMOS Transistors' : 'CMOS Transistörler'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => startPlaceComponent('pmos')}
                className={`p-2 rounded-lg border font-bold text-left transition ${
                  tool === 'place' && placingKind === 'pmos'
                    ? 'bg-orange-600 text-white border-orange-300 shadow'
                    : 'bg-orange-950/40 hover:bg-orange-900/50 text-orange-200 border-orange-500/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span>PMOS</span>
                  <span className="text-[9px] font-mono opacity-75">P</span>
                </div>
                <div className="text-[9.5px] font-normal opacity-80">4-Term FET</div>
              </button>
              <button
                onClick={() => startPlaceComponent('nmos')}
                className={`p-2 rounded-lg border font-bold text-left transition ${
                  tool === 'place' && placingKind === 'nmos'
                    ? 'bg-emerald-600 text-white border-emerald-300 shadow'
                    : 'bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-200 border-emerald-500/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span>NMOS</span>
                  <span className="text-[9px] font-mono opacity-75">N</span>
                </div>
                <div className="text-[9.5px] font-normal opacity-80">4-Term FET</div>
              </button>
            </div>
          </div>

          {/* Passives & Sources */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              {lang === 'en' ? 'Passives & Sources' : 'Pasifler & Kaynaklar'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { kind: 'res', label: 'Resistor', sub: 'R (Ω)' },
                  { kind: 'cap', label: 'Capacitor', sub: 'C (fF)' },
                  { kind: 'vdc', label: 'DC Source', sub: 'VDC' },
                  { kind: 'vpulse', label: 'Pulse Src', sub: 'VPULSE' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  onClick={() => startPlaceComponent(item.kind)}
                  className={`p-2 rounded-lg border text-left transition ${
                    tool === 'place' && placingKind === item.kind
                      ? 'bg-sky-600 text-white border-sky-300'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-800'
                  }`}
                >
                  <div className="font-bold text-[11px]">{item.label}</div>
                  <div className="text-[9.5px] text-slate-400 font-mono">{item.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Power Rails & Ports */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
              {lang === 'en' ? 'Power Rails & I/O Ports' : 'Güç Baraları & Portlar'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { kind: 'vdd', label: 'VDD Rail', cls: 'text-rose-300 border-rose-500/35 bg-rose-950/30' },
                  { kind: 'gnd', label: 'GND', cls: 'text-blue-300 border-blue-500/35 bg-blue-950/30' },
                  { kind: 'port_in', label: 'Input Port', cls: 'text-sky-300 border-sky-500/35 bg-sky-950/30' },
                  { kind: 'port_out', label: 'Output Port', cls: 'text-purple-300 border-purple-500/35 bg-purple-950/30' },
                  { kind: 'net_label', label: 'Net Label', cls: 'text-emerald-300 border-emerald-500/35 bg-emerald-950/30 col-span-2' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  onClick={() => startPlaceComponent(item.kind)}
                  className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] flex items-center justify-center gap-1 transition ${
                    tool === 'place' && placingKind === item.kind
                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                      : `${item.cls} hover:brightness-125`
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1">
              <Layers className="w-3 h-3" />
              <span>{lang === 'en' ? 'Circuit Templates' : 'Hazır Devre Şemaları'}</span>
            </div>
            <div className="space-y-1">
              {SCHEMATIC_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => handleLoadTemplate(tpl)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-left font-semibold text-[11px] border transition ${
                    cellName === tpl.cellName
                      ? 'bg-indigo-600/30 border-indigo-400 text-indigo-100'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {tpl.label}
                </button>
              ))}
              {hasAnyLayoutDevices && (
                <button
                  onClick={() => {
                    setMobileDrawer('none');
                    setShowLayoutSyncPrompt(true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left font-bold text-[11px] bg-teal-950/60 hover:bg-teal-900/70 border border-teal-500/40 text-teal-200 flex items-center justify-between gap-1.5"
                >
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    <Sparkles className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                    <span className="truncate">
                      {lang === 'en'
                        ? `Sync from Layout (${layoutDiff.layoutFoldedCount}M${extractedPassives.length > 0 ? `+${extractedPassives.length}RC` : ''})`
                        : `Layout’tan Aktar (${layoutDiff.layoutFoldedCount}M${extractedPassives.length > 0 ? `+${extractedPassives.length}RC` : ''})`}
                    </span>
                  </span>
                  {layoutDiff.totalAddedSymbolCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-950 text-[9.5px] font-extrabold font-mono shrink-0">
                      +{layoutDiff.totalAddedSymbolCount}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={handleRequestBlankSheet}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11px] bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400"
              >
                {lang === 'en' ? 'Blank Schematic Sheet' : 'Boş Şema Sayfası'}
              </button>
            </div>
          </div>
        </aside>
        )}

        {/* CENTER INFINITE DRAFTING CANVAS */}
        <main className="flex-1 relative bg-[#030712] overflow-hidden min-w-0">
          <svg
            ref={svgRef}
            className="w-full h-full block touch-none"
            style={{
              cursor: isPanning
                ? 'grabbing'
                : tool === 'wire' || tool === 'place'
                ? 'crosshair'
                : 'default',
            }}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={handleCanvasMouseUp}
            onTouchStart={handleCanvasTouchStart}
            onTouchMove={handleCanvasTouchMove}
            onTouchEnd={handleCanvasTouchEnd}
            onTouchCancel={handleCanvasTouchEnd}
            onWheel={handleWheel}
            onContextMenu={(e) => e.preventDefault()}
          >
            <defs>
              <pattern
                id="schMinorGrid"
                width={GRID * zoom}
                height={GRID * zoom}
                x={pan.x % (GRID * zoom)}
                y={pan.y % (GRID * zoom)}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${GRID * zoom} 0 L 0 0 0 ${GRID * zoom}`}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="1"
                />
              </pattern>
              <pattern
                id="schMajorGrid"
                width={GRID * 5 * zoom}
                height={GRID * 5 * zoom}
                x={pan.x % (GRID * 5 * zoom)}
                y={pan.y % (GRID * 5 * zoom)}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${GRID * 5 * zoom} 0 L 0 0 0 ${GRID * 5 * zoom}`}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="1.2"
                />
              </pattern>
            </defs>

            <rect width="100%" height="100%" fill="url(#schMinorGrid)" />
            <rect width="100%" height="100%" fill="url(#schMajorGrid)" />

            <g data-schematic-world="true" transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Drawn Orthogonal Wires */}
              {wires.map((w) => {
                if (w.points.length < 2) return null;
                const d = w.points
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                  .join(' ');
                const netNm = analysis.wireNetMap.get(w.id) || '';
                const isSel = selectedWireIds.includes(w.id);
                const isHi = highlightedNet === netNm;
                const stroke = isSel
                  ? '#facc15'
                  : isHi
                  ? '#fde047'
                  : netNm === 'VDD'
                  ? '#f87171'
                  : netNm === 'GND'
                  ? '#60a5fa'
                  : '#38bdf8';
                return (
                  <g key={w.id}>
                    {/* Visible wire path */}
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={isSel || isHi ? 3.5 : 2.3}
                      data-export-stroke-width="2.3"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      className="pointer-events-none"
                    />
                    {/* Per-Segment Interactive Drag Handles (slide vertical wires left/right, horizontal up/down!) */}
                    {w.points.slice(0, -1).map((pa, sIdx) => {
                      const pb = w.points[sIdx + 1];
                      const isVert = pa.x === pb.x && pa.y !== pb.y;
                      const isHoriz = pa.y === pb.y && pa.x !== pb.x;
                      const isSegDragged =
                        wireDragState !== null &&
                        wireDragState.netName === netNm &&
                        ((wireDragState.axis === 'v' && isVert && pa.x === wireDragState.curCoord) ||
                          (wireDragState.axis === 'h' && isHoriz && pa.y === wireDragState.curCoord));
                      const isSegHovered =
                        tool === 'select' &&
                        ((!wireDragState &&
                          hoveredWireSeg?.wireId === w.id &&
                          hoveredWireSeg?.segIdx === sIdx) ||
                          isSegDragged);
                      const segCursor =
                        tool !== 'select'
                          ? ''
                          : isVert
                          ? 'cursor-ew-resize'
                          : isHoriz
                          ? 'cursor-ns-resize'
                          : 'cursor-pointer';
                      return (
                        <g key={`${w.id}_seg_${sIdx}`}>
                          {isSegHovered && (
                            <line
                              x1={pa.x}
                              y1={pa.y}
                              x2={pb.x}
                              y2={pb.y}
                              stroke="#fde047"
                              strokeWidth={5.5}
                              strokeOpacity={0.55}
                              strokeLinecap="round"
                              className="pointer-events-none"
                              data-export-ignore="true"
                            />
                          )}
                          <line
                            x1={pa.x}
                            y1={pa.y}
                            x2={pb.x}
                            y2={pb.y}
                            stroke="transparent"
                            strokeWidth={isCompactSchematic ? 22 : 14}
                            data-export-ignore="true"
                            className={segCursor}
                            onMouseEnter={() => {
                              if (tool === 'select') setHoveredWireSeg({ wireId: w.id, segIdx: sIdx });
                            }}
                            onMouseLeave={() => {
                              setHoveredWireSeg((cur) =>
                                cur && cur.wireId === w.id && cur.segIdx === sIdx ? null : cur
                              );
                            }}
                            onMouseDown={(e) => {
                              if (Date.now() - lastTouchTsRef.current < 450) return;
                              if (tool === 'wire') return;
                              e.stopPropagation();
                              const pt = screenToWorld(e.clientX, e.clientY);
                              if (e.shiftKey) {
                                setSelectedWireIds((prev) =>
                                  prev.includes(w.id) ? prev.filter((id) => id !== w.id) : [...prev, w.id]
                                );
                                setHighlightedNet(netNm);
                                return;
                              }
                              setSelectedWireIds([w.id]);
                              setSelectedCompIds([]);
                              setHighlightedNet(netNm);
                              if (tool === 'select' && (isVert || isHoriz)) {
                                setWireDragState({
                                  wireId: w.id,
                                  segIdx: sIdx,
                                  axis: isVert ? 'v' : 'h',
                                  origCoord: isVert ? pa.x : pa.y,
                                  curCoord: isVert ? pa.x : pa.y,
                                  netName: netNm,
                                  startWorld: pt,
                                  initialComps: JSON.parse(JSON.stringify(comps)),
                                  initialWires: JSON.parse(JSON.stringify(wires)),
                                });
                              }
                            }}
                            onTouchStart={(e) => {
                              if (e.touches.length !== 1 || tool === 'wire' || tool === 'place') return;
                              lastTouchTsRef.current = Date.now();
                              if (mobileMoreOpen) setMobileMoreOpen(false);
                              e.stopPropagation();
                              const t = e.touches[0];
                              const pt = screenToWorld(t.clientX, t.clientY);
                              setCursorWorld(pt);
                              if (mobileMultiSelect) {
                                setSelectedWireIds((prev) =>
                                  prev.includes(w.id) ? prev.filter((id) => id !== w.id) : [...prev, w.id]
                                );
                                setHighlightedNet(netNm);
                                touchGestureRef.current.mode = 'none';
                                return;
                              }
                              setSelectedWireIds([w.id]);
                              setSelectedCompIds([]);
                              setHighlightedNet(netNm);
                              if (tool === 'select' && (isVert || isHoriz)) {
                                setWireDragState({
                                  wireId: w.id,
                                  segIdx: sIdx,
                                  axis: isVert ? 'v' : 'h',
                                  origCoord: isVert ? pa.x : pa.y,
                                  curCoord: isVert ? pa.x : pa.y,
                                  netName: netNm,
                                  startWorld: pt,
                                  initialComps: JSON.parse(JSON.stringify(comps)),
                                  initialWires: JSON.parse(JSON.stringify(wires)),
                                });
                                touchGestureRef.current = {
                                  ...touchGestureRef.current,
                                  mode: 'wireSeg',
                                  startX: t.clientX,
                                  startY: t.clientY,
                                  moved: false,
                                };
                              }
                            }}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* Solder Junction Dots (3-way / T-junctions) */}
              {analysis.junctionDots.map((dot, idx) => (
                <circle
                  key={idx}
                  cx={dot.x}
                  cy={dot.y}
                  r={4.2}
                  fill={
                    dot.net === 'VDD'
                      ? '#f87171'
                      : dot.net === 'GND'
                      ? '#60a5fa'
                      : '#38bdf8'
                  }
                  stroke="#020617"
                  strokeWidth={1.2}
                />
              ))}

              {/* Wire Mode Precision Crosshair + Live Pin Alignment Lasers & Target Snap Ring */}
              {tool === 'wire' && (() => {
                const alignedX: Array<{ x: number; y: number; tag: string }> = [];
                const alignedY: Array<{ x: number; y: number; tag: string }> = [];
                let exactPinHit: { x: number; y: number; tag: string } | null = null;

                for (const c of comps) {
                  for (const wp of getWorldPins(c)) {
                    const tag = wp.label ? `${c.name}.${wp.label}` : c.name;
                    if (wp.x === cursorWorld.x && wp.y === cursorWorld.y) {
                      exactPinHit = { x: wp.x, y: wp.y, tag };
                    } else if (wp.x === cursorWorld.x) {
                      alignedX.push({ x: wp.x, y: wp.y, tag });
                    } else if (wp.y === cursorWorld.y) {
                      alignedY.push({ x: wp.x, y: wp.y, tag });
                    }
                  }
                }
                const onWireOrPin = Boolean(exactPinHit) || isConnectionTarget(cursorWorld);

                return (
                  <g className="pointer-events-none" data-export-ignore="true">
                    {/* Subtle full-sheet hairline crosshair */}
                    <line
                      x1={-4000}
                      y1={cursorWorld.y}
                      x2={4000}
                      y2={cursorWorld.y}
                      stroke="#38bdf8"
                      strokeOpacity={0.22}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                    <line
                      x1={cursorWorld.x}
                      y1={-4000}
                      x2={cursorWorld.x}
                      y2={4000}
                      stroke="#38bdf8"
                      strokeOpacity={0.22}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />

                    {/* Vertical Pin-Alignment Lasers */}
                    {alignedX.map((p, idx) => (
                      <g key={`ax-${idx}`}>
                        <line
                          x1={cursorWorld.x}
                          y1={cursorWorld.y}
                          x2={p.x}
                          y2={p.y}
                          stroke="#e879f9"
                          strokeWidth={1.6}
                          strokeDasharray="4 3"
                        />
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={7}
                          fill="none"
                          stroke="#e879f9"
                          strokeWidth={2}
                        />
                      </g>
                    ))}

                    {/* Horizontal Pin-Alignment Lasers */}
                    {alignedY.map((p, idx) => (
                      <g key={`ay-${idx}`}>
                        <line
                          x1={cursorWorld.x}
                          y1={cursorWorld.y}
                          x2={p.x}
                          y2={p.y}
                          stroke="#22d3ee"
                          strokeWidth={1.6}
                          strokeDasharray="4 3"
                        />
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={7}
                          fill="none"
                          stroke="#22d3ee"
                          strokeWidth={2}
                        />
                      </g>
                    ))}

                    {/* Crisp Cursor Target Marker (Emerald Snap Ring when locked on Pin / Wire!) */}
                    <circle
                      cx={cursorWorld.x}
                      cy={cursorWorld.y}
                      r={onWireOrPin ? 8 : 4.5}
                      fill={onWireOrPin ? 'rgba(52, 211, 153, 0.25)' : 'rgba(56, 189, 248, 0.2)'}
                      stroke={onWireOrPin ? '#34d399' : '#38bdf8'}
                      strokeWidth={onWireOrPin ? 2.2 : 1.4}
                    />
                    {exactPinHit && (
                      <g transform={`translate(${cursorWorld.x + 12}, ${cursorWorld.y - 18})`}>
                        <rect
                          x={0}
                          y={0}
                          width={Math.max(46, exactPinHit.tag.length * 7.2 + 12)}
                          height={18}
                          rx={4}
                          fill="#022c22"
                          stroke="#34d399"
                          strokeWidth={1.2}
                        />
                        <text
                          x={6}
                          y={12.5}
                          fill="#a7f3d0"
                          fontSize="10"
                          fontWeight="bold"
                          className="font-mono"
                        >
                          {exactPinHit.tag} ✓
                        </text>
                      </g>
                    )}
                  </g>
                );
              })()}

              {/* Live Wire Rubber-Band Preview */}
              {tool === 'wire' && wireDraftPts.length > 0 && (() => {
                const last = wireDraftPts[wireDraftPts.length - 1];
                const previewSeg = makeManhattanPoints(last, cursorWorld, wireBend);
                const fullPts = [...wireDraftPts, ...previewSeg.slice(1)];
                const d = fullPts
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                  .join(' ');
                return (
                  <path
                    d={d}
                    fill="none"
                    stroke="#facc15"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    data-export-ignore="true"
                  />
                );
              })()}

              {/* Placed Symbols */}
              {comps.map((c) => renderComponentSymbol(c, false))}

              {/* Live Placement Ghost Symbol */}
              {tool === 'place' &&
                placingKind &&
                renderComponentSymbol(
                  makeNewComp(placingKind, cursorWorld.x, cursorWorld.y, placeRot, placeFlipX),
                  true
                )}

              {/* Marquee Multi-Selection Box (Desktop Drag & Mobile Multi / Long-Press!) */}
              {marqueeBox &&
                (Math.abs(marqueeBox.x2 - marqueeBox.x1) > 4 ||
                  Math.abs(marqueeBox.y2 - marqueeBox.y1) > 4) && (
                  <rect
                    x={Math.min(marqueeBox.x1, marqueeBox.x2)}
                    y={Math.min(marqueeBox.y1, marqueeBox.y2)}
                    width={Math.abs(marqueeBox.x2 - marqueeBox.x1)}
                    height={Math.abs(marqueeBox.y2 - marqueeBox.y1)}
                    fill="rgba(34, 211, 238, 0.14)"
                    stroke="#22d3ee"
                    strokeWidth={1.6 / Math.max(0.4, zoom)}
                    strokeDasharray={`${5 / Math.max(0.4, zoom)} ${3 / Math.max(0.4, zoom)}`}
                    className="pointer-events-none"
                    data-export-ignore="true"
                  />
                )}
            </g>
          </svg>

          {/* Figma/Miro-style Long-Press Marquee Activation Halo */}
          {longPressRing && (
            <div
              className="pointer-events-none absolute z-30 w-12 h-12 -ml-6 -mt-6 rounded-full border-2 border-cyan-300 bg-cyan-400/20 animate-ping"
              style={{ left: longPressRing.x, top: longPressRing.y }}
            />
          )}

          {/* Auto-Tidy Feedback Toast Pill */}
          {tidyNotice && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-fuchsia-950/95 border border-fuchsia-400/60 text-fuchsia-100 rounded-lg px-3.5 py-1.5 text-[11px] font-bold shadow-xl backdrop-blur-sm flex items-center gap-2 z-20">
              <Sparkles className="w-3.5 h-3.5 text-fuchsia-300 shrink-0" />
              <span>{tidyNotice}</span>
            </div>
          )}

          {/* Floating Mode & Shortcut HUD (Desktop) / Compact Touch Dock & Selection Bar (Mobile) */}
          {!isCompactSchematic ? (
            <div className="absolute bottom-3 left-3 bg-slate-900/90 border border-slate-700/80 rounded-lg px-3 py-1.5 text-[10.5px] text-slate-300 backdrop-blur-sm flex items-center gap-3 pointer-events-none">
              <span className="font-mono text-sky-400 font-bold">
                ({cursorWorld.x}, {cursorWorld.y})
              </span>
              <span>|</span>
              <span>
                {tool === 'wire'
                  ? lang === 'en'
                    ? 'Wire Mode: Click pin/wire to connect • Space: Flip H-V bend • Right-Click/Esc: Cancel'
                    : 'Kablo Modu: Pine/kabloya tıklayın • Space: Dirsek yönü • Sağ-Tık/Esc: İptal'
                  : tool === 'place'
                  ? lang === 'en'
                    ? 'Place Mode: Left-Click to stamp • R: Rotate 90° • H: Mirror • Esc: Done'
                    : 'Yerleştirme: Sol-Tık ile koyun • R: Döndür • H: Aynala • Esc: Çık'
                  : lang === 'en'
                  ? 'Drag components • Click any blue pin to wire • R: Rotate • H: Mirror • Alt+Drag: Pan • Wheel: Zoom'
                  : 'Elemanları sürükleyin • Kablo için mavi pine tıklayın • R: Döndür • H: Aynala • Alt+Sürükle: Kaydır'}
              </span>
            </div>
          ) : (
            <div className="absolute bottom-2.5 inset-x-2 z-20 flex flex-col items-center gap-1.5 pointer-events-none">
              {/* Contextual Mobile Action Strip: Placing / Wire Drafting / Selected Component / Selected Wire */}
              {tool === 'place' && placingKind && (
                <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-emerald-950/95 border border-emerald-400/60 shadow-xl backdrop-blur-md text-[11px] max-w-full overflow-x-auto">
                  <span className="font-bold text-emerald-200 whitespace-nowrap">
                    {lang === 'en' ? `Tap to place ${placingKind.toUpperCase()}` : `${placingKind.toUpperCase()} için dokun`}
                  </span>
                  <button
                    type="button"
                    onClick={handleRotateSelected}
                    className="p-1.5 rounded-full bg-slate-800 text-slate-200 hover:text-white"
                    title="Rotate 90°"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFlipSelected}
                    className="p-1.5 rounded-full bg-slate-800 text-slate-200 hover:text-white"
                    title="Mirror"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTool('select');
                      setPlacingKind(null);
                    }}
                    className="px-2.5 py-1 rounded-full bg-emerald-500 text-slate-950 font-bold whitespace-nowrap"
                  >
                    {lang === 'en' ? 'Done' : 'Bitti'}
                  </button>
                </div>
              )}

              {tool === 'wire' && wireDraftPts.length > 0 && (
                <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-amber-950/95 border border-amber-400/60 shadow-xl backdrop-blur-md text-[11px]">
                  <span className="font-bold text-amber-200 whitespace-nowrap">
                    {lang === 'en' ? 'Tap next pin' : 'Sonraki pine dokun'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setWireBend((b) => (b === 'hv' ? 'vh' : 'hv'))}
                    className="px-2 py-1 rounded-full bg-slate-800 text-amber-200 font-bold whitespace-nowrap"
                  >
                    {wireBend === 'hv' ? 'H→V' : 'V→H'}
                  </button>
                  {wireDraftPts.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        commitChange(
                          comps,
                          normalizeSchematicWires(comps, [
                            ...wires,
                            { id: `w_${Date.now().toString(36)}`, points: wireDraftPts },
                          ])
                        );
                        setWireDraftPts([]);
                      }}
                      className="px-2.5 py-1 rounded-full bg-emerald-500 text-slate-950 font-bold"
                    >
                      {lang === 'en' ? 'Finish' : 'Bitir'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setWireDraftPts([])}
                    className="px-2 py-1 rounded-full bg-rose-600/80 text-white font-bold"
                  >
                    {lang === 'en' ? 'Cancel' : 'İptal'}
                  </button>
                </div>
              )}

              {tool === 'select' && (selectedCompIds.length > 0 || selectedWireIds.length > 0) && (
                <div
                  data-testid="mobile-sch-selection-bar"
                  className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-full bg-slate-900/95 border border-sky-500/50 shadow-2xl backdrop-blur-md text-[11px] max-w-full"
                >
                  <span className="px-1.5 font-mono font-bold text-sky-300 truncate max-w-[92px]">
                    {selectedComp && selectedWireIds.length === 0
                      ? selectedComp.name
                      : selectedCompIds.length > 0 && selectedWireIds.length > 0
                      ? `${selectedCompIds.length}+${selectedWireIds.length}w`
                      : selectedCompIds.length > 1
                      ? `${selectedCompIds.length} sel`
                      : selectedWireIds.length > 1
                      ? `${selectedWireIds.length} ${lang === 'en' ? 'wires' : 'kablo'}`
                      : lang === 'en'
                      ? 'Wire'
                      : 'Kablo'}
                  </span>
                  {selectedCompIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleRotateSelected}
                        className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
                        title="Rotate 90°"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleFlipSelected}
                        className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
                        title="Mirror"
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDuplicateSelected}
                        className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
                        title="Duplicate"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileDrawer('inspector')}
                        className="px-2 py-1 rounded-full bg-sky-600/30 border border-sky-400/50 text-sky-200 font-bold whitespace-nowrap"
                      >
                        {lang === 'en' ? 'Edit' : 'Düzenle'}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    data-testid="mobile-sch-delete-btn"
                    onClick={handleDeleteSelected}
                    className="px-2 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1 shrink-0"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden xs:inline">{lang === 'en' ? 'Del' : 'Sil'}</span>
                  </button>
                </div>
              )}

              {showTouchMultiUi && tool === 'select' && mobileMultiSelect && selectedCompIds.length === 0 && selectedWireIds.length === 0 && (
                <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-950/95 border border-cyan-400/70 shadow-xl backdrop-blur-md text-[11px] text-cyan-100">
                  <BoxSelect className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="font-bold whitespace-nowrap">
                    {lang === 'en' ? 'Drag box or tap items' : 'Kutu çiz veya dokun'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCompIds(comps.map((c) => c.id));
                      setSelectedWireIds(wires.map((w) => w.id));
                    }}
                    className="px-2 py-0.5 rounded-full bg-slate-800 text-cyan-200 font-bold"
                  >
                    {lang === 'en' ? 'All' : 'Tümü'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileMultiSelect(false)}
                    className="px-2 py-0.5 rounded-full bg-cyan-400 text-slate-950 font-bold"
                  >
                    {lang === 'en' ? 'Done' : 'Bitti'}
                  </button>
                </div>
              )}

              {/* Primary Bottom Touch Tool Pill */}
              <div
                data-testid="mobile-sch-bottom-dock"
                className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-full bg-slate-900/95 border border-slate-700/80 shadow-2xl backdrop-blur-md"
              >
                <button
                  type="button"
                  onClick={() => {
                    setTool('select');
                    setPlacingKind(null);
                    setWireDraftPts([]);
                    setMobileMultiSelect(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-full font-bold text-[11px] flex items-center gap-1 transition ${
                    tool === 'select' && !mobileMultiSelect
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Select' : 'Seç'}</span>
                </button>
                {showTouchMultiUi && (
                  <button
                    type="button"
                    data-testid="mobile-sch-multi-btn"
                    onClick={() => {
                      setTool('select');
                      setPlacingKind(null);
                      setWireDraftPts([]);
                      setMobileMultiSelect((v) => !v);
                    }}
                    className={`px-2 py-1.5 rounded-full font-bold text-[11px] flex items-center gap-1 transition ${
                      tool === 'select' && mobileMultiSelect
                        ? 'bg-cyan-400 text-slate-950 shadow shadow-cyan-500/40'
                        : 'text-cyan-300 hover:bg-slate-800'
                    }`}
                    title={
                      lang === 'en'
                        ? 'Multi-Select: drag box or tap multiple symbols'
                        : 'Çoklu Seçim: kutu çiz veya birden fazla elemana dokun'
                    }
                  >
                    <BoxSelect className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Multi' : 'Çoklu'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setTool('wire');
                    setPlacingKind(null);
                    setMobileMultiSelect(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-full font-bold text-[11px] flex items-center gap-1 transition ${
                    tool === 'wire'
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Waypoints className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Wire' : 'Kablo'}</span>
                </button>

                <div className="w-px h-4 bg-slate-700 mx-0.5" />

                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={past.length === 0}
                  className="p-1.5 rounded-full hover:bg-slate-800 disabled:opacity-30 text-sky-400"
                  title="Undo"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={future.length === 0}
                  className="p-1.5 rounded-full hover:bg-slate-800 disabled:opacity-30 text-sky-400"
                  title="Redo"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-slate-700 mx-0.5" />

                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.12, Number((z - 0.15).toFixed(2))))}
                  className="hidden sm:inline-flex p-1.5 rounded-full hover:bg-slate-800 text-slate-300"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={fitView}
                  className="px-2 py-1 rounded-full hover:bg-slate-800 text-slate-200 font-mono text-[10.5px] font-bold"
                  title="Fit View"
                >
                  Fit
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
                  className="hidden sm:inline-flex p-1.5 rounded-full hover:bg-slate-800 text-slate-300"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </main>

        {/* RIGHT INSPECTOR: PROPERTIES, ERC, NETS, LIVE SPICE & PUSH TO LAYOUT */}
        {(!isCompactSchematic || mobileDrawer === 'inspector') && (
        <aside
          data-testid="schematic-right-inspector"
          className={
            isCompactSchematic
              ? 'fixed inset-y-0 right-0 z-40 w-[332px] max-w-[92vw] bg-slate-900 border-l border-slate-700 p-3.5 flex flex-col gap-3 overflow-y-auto shadow-2xl'
              : 'w-88 bg-slate-900 border-l border-slate-800 p-3.5 flex flex-col gap-3 overflow-y-auto shrink-0'
          }
        >
          {isCompactSchematic && (
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 shrink-0">
              <span className="font-bold text-xs text-white flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                {lang === 'en' ? 'Inspector, ERC, SPICE & ECO' : 'Özellikler, ERC, SPICE & ECO'}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawer('none')}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* 1. Selected Component Properties */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              {selectedComp
                ? `${lang === 'en' ? 'Component Inspector' : 'Eleman Özellikleri'} — ${selectedComp.kind.toUpperCase()}`
                : lang === 'en'
                ? 'Schematic Overview'
                : 'Şema Özeti'}
            </div>

            {selectedComp ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-400">Instance / Name</span>
                    <input
                      type="text"
                      value={selectedComp.name}
                      onChange={(e) => {
                        pushPropUndoOnce();
                        setComps((prev) =>
                          prev.map((c) =>
                            c.id === selectedComp.id ? { ...c, name: e.target.value } : c
                          )
                        );
                      }}
                      onBlur={() => {
                        propUndoArmedRef.current = false;
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                    />
                  </label>
                  {(selectedComp.kind === 'pmos' || selectedComp.kind === 'nmos') && (
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">Bulk Node (B)</span>
                      <input
                        type="text"
                        value={selectedComp.bulkNet ?? (selectedComp.kind === 'pmos' ? 'VDD' : 'GND')}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id ? { ...c, bulkNet: e.target.value } : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-amber-300"
                      />
                    </label>
                  )}
                  {(selectedComp.kind === 'res' ||
                    selectedComp.kind === 'cap' ||
                    selectedComp.kind === 'vdc' ||
                    selectedComp.kind === 'vpulse') && (
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">Value</span>
                      <input
                        type="text"
                        value={selectedComp.value ?? ''}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id ? { ...c, value: e.target.value } : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                      />
                    </label>
                  )}
                </div>

                {/* Real Open-Source PDK Device Model Selector & Live Physical Geometry Calculation for R / C! */}
                {selectedComp.kind === 'res' && (() => {
                  const catalog = getPdkPassiveCatalog(tech);
                  const targetOhms = parseSpiceEngValue(selectedComp.value || '10k', 10000);
                  const activeModel = pickDefaultResistorModel(targetOhms, tech, selectedComp.pdkModel);
                  const solved = solveResistorGeometry(targetOhms, activeModel, tech);
                  const actTxt =
                    solved.actualOhms >= 1000
                      ? `${(solved.actualOhms / 1000).toFixed(2)} kΩ`
                      : `${Math.round(solved.actualOhms)} Ω`;
                  return (
                    <div className="space-y-1.5 pt-1 border-t border-slate-800">
                      <label className="space-y-0.5 block">
                        <span className="text-[10px] text-amber-300 font-semibold">
                          PDK Resistor Model ({catalog.pdkLabel})
                        </span>
                        <select
                          value={activeModel.pdkModelName}
                          onChange={(e) =>
                            commitChange(
                              comps.map((c) =>
                                c.id === selectedComp.id ? { ...c, pdkModel: e.target.value } : c
                              ),
                              wires
                            )
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10.5px] font-mono text-white"
                        >
                          {catalog.resistors.map((rm) => (
                            <option key={rm.id} value={rm.pdkModelName}>
                              {rm.pdkModelName} — {rm.displayName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800 font-mono text-[10px] space-y-0.5 text-slate-300">
                        <div className="flex justify-between">
                          <span className="text-slate-400">R_sh / R_cnt:</span>
                          <span className="text-amber-300 font-bold">
                            {activeModel.sheetResOhmPerSq} Ω/□ · 2×{activeModel.contactResOhm}Ω
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Geometry:</span>
                          <span className="text-sky-300 font-bold">
                            {solved.strips}×{solved.stripLengthLambda}λ (W={solved.stripWidthLambda}λ · {solved.effectiveSquares}□)
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Solved R_act:</span>
                          <span className="text-emerald-300 font-bold">
                            {actTxt} ({solved.errorPct >= 0 ? '+' : ''}{solved.errorPct}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {selectedComp.kind === 'cap' && (() => {
                  const catalog = getPdkPassiveCatalog(tech);
                  const targetF = parseSpiceEngValue(selectedComp.value || '100f', 100e-15);
                  const targetFf = targetF > 1e-6 ? targetF : targetF * 1e15;
                  const activeModel = pickDefaultCapacitorModel(tech, selectedComp.pdkModel);
                  const solved = solveCapacitorGeometry(targetFf, activeModel, tech);
                  return (
                    <div className="space-y-1.5 pt-1 border-t border-slate-800">
                      <label className="space-y-0.5 block">
                        <span className="text-[10px] text-sky-300 font-semibold">
                          PDK Capacitor Model ({catalog.pdkLabel})
                        </span>
                        <select
                          value={activeModel.pdkModelName}
                          onChange={(e) =>
                            commitChange(
                              comps.map((c) =>
                                c.id === selectedComp.id ? { ...c, pdkModel: e.target.value } : c
                              ),
                              wires
                            )
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10.5px] font-mono text-white"
                        >
                          {catalog.capacitors.map((cm) => (
                            <option key={cm.id} value={cm.pdkModelName}>
                              {cm.pdkModelName} — {cm.displayName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800 font-mono text-[10px] space-y-0.5 text-slate-300">
                        {solved.topology === 'mim' ? (
                          <>
                            <div className="flex justify-between">
                              <span className="text-slate-400">C_area / C_p:</span>
                              <span className="text-sky-300 font-bold">
                                {activeModel.areaCapFfPerUm2} fF/µm² · {activeModel.perimCapFfPerUm} fF/µm
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-400">MIM Plate:</span>
                              <span className="text-amber-300 font-bold">
                                {solved.widthLambda}×{solved.lengthLambda}λ ({solved.areaUm2} µm²)
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="flex justify-between">
                            <span className="text-slate-400">MOM Array:</span>
                            <span className="text-amber-300 font-bold">
                              {solved.fingers}F × {solved.fingerLengthLambda}λ (M1–M{solved.metalLevels})
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-slate-400">Solved C_act:</span>
                          <span className="text-emerald-300 font-bold">
                            {solved.actualFf} fF ({solved.errorPct >= 0 ? '+' : ''}{solved.errorPct}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {(selectedComp.kind === 'pmos' || selectedComp.kind === 'nmos') && (
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">
                        W ({((selectedComp.wLambda ?? 6) * tech.lambdaUm).toFixed(2)}µm)
                      </span>
                      <input
                        type="number"
                        min={2}
                        max={80}
                        value={selectedComp.wLambda ?? 6}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id
                                ? { ...c, wLambda: Math.max(2, Number(e.target.value) || 2) }
                                : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">
                        L ({((selectedComp.lLambda ?? 2) * tech.lambdaUm).toFixed(2)}µm)
                      </span>
                      <input
                        type="number"
                        min={2}
                        max={24}
                        value={selectedComp.lLambda ?? 2}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id
                                ? { ...c, lLambda: Math.max(2, Number(e.target.value) || 2) }
                                : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">Mult (m)</span>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        value={selectedComp.mult ?? 1}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id
                                ? { ...c, mult: Math.max(1, Number(e.target.value) || 1) }
                                : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                  </div>
                )}

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    onClick={handleRotateSelected}
                    className="flex-1 py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] font-semibold flex items-center justify-center gap-1"
                  >
                    <RotateCw className="w-3 h-3" /> Rotate (R)
                  </button>
                  <button
                    onClick={handleFlipSelected}
                    className="flex-1 py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] font-semibold flex items-center justify-center gap-1"
                  >
                    <FlipHorizontal2 className="w-3 h-3" /> Mirror (H)
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-1.5 font-mono text-[10.5px]">
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">MOS</div>
                  <div className="text-emerald-300 font-bold text-sm">{analysis.mosCount}</div>
                </div>
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">R/C</div>
                  <div className="text-pink-300 font-bold text-sm">{analysis.passiveCount}</div>
                </div>
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">NETS</div>
                  <div className="text-sky-300 font-bold text-sm">{analysis.distinctNets.length}</div>
                </div>
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">WIRES</div>
                  <div className="text-amber-300 font-bold text-sm">{wires.length}</div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Electrical Rule Check (ERC) */}
          <div
            className={`rounded-xl p-2.5 border space-y-1.5 ${
              analysis.ercWarnings.length === 0
                ? 'bg-emerald-950/35 border-emerald-500/40'
                : 'bg-amber-950/35 border-amber-500/45'
            }`}
          >
            <div className="font-bold text-[11px] flex items-center gap-1.5">
              {analysis.ercWarnings.length === 0 ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">
                    {lang === 'en' ? 'ERC CLEAN — All Pins Connected' : 'ERC TEMİZ — Tüm Pinler Bağlı'}
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-amber-200">
                    ERC: {analysis.ercWarnings.length}{' '}
                    {lang === 'en' ? 'Warning(s)' : 'Uyarı'}
                  </span>
                </>
              )}
            </div>
            {analysis.ercWarnings.slice(0, 4).map((w, i) => (
              <div
                key={i}
                className={`text-[10.5px] leading-snug ${
                  w.severity === 'error' ? 'text-rose-300 font-bold' : 'text-amber-200/90'
                }`}
              >
                • {w.message}
              </div>
            ))}
          </div>

          {/* 3. Interactive Net Cross-Highlight Pills */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'en' ? 'Nets (Click to Highlight):' : 'Düğümler (Aydınlatmak İçin Tıklayın):'}
            </div>
            <div className="flex flex-wrap gap-1">
              {analysis.distinctNets.map((nm) => (
                <button
                  key={nm}
                  onClick={() => setHighlightedNet((cur) => (cur === nm ? null : nm))}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border transition ${
                    highlightedNet === nm
                      ? 'bg-amber-400 text-slate-950 border-amber-200'
                      : 'bg-slate-950 text-sky-300 border-slate-800 hover:border-sky-500'
                  }`}
                >
                  {nm}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Live SPICE Netlist */}
          <div className="space-y-1 flex-1 flex flex-col min-h-[110px]">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold uppercase tracking-wider text-emerald-400">
                {lang === 'en' ? 'Live SPICE Netlist' : 'Canlı SPICE Netlist'}
              </span>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(analysis.spiceText);
                  setCopiedSpice(true);
                  setTimeout(() => setCopiedSpice(false), 1800);
                }}
                className="text-sky-300 hover:text-white flex items-center gap-1"
              >
                {copiedSpice ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSpice ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="flex-1 p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] text-emerald-200 overflow-auto leading-relaxed select-text">
              {analysis.spiceText}
            </pre>
          </div>

          {/* 5. Push-to-Layout Actions (Non-Destructive ECO + Full Rebuild!) */}
          <div className="space-y-2 pt-1 border-t border-slate-800 shrink-0">
            {hasExistingLayout && (
              <button
                disabled={analysis.deviceCount === 0}
                onClick={() => {
                  lastSyncedSpiceRef.current = analysis.spiceText;
                  onAppendSchematicDevices(analysis.spiceText, cellName);
                  onClose();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-950/60"
                title={
                  lang === 'en'
                    ? 'Non-destructive ECO: keeps your existing layout & routing, adds new devices, removes deleted devices, and updates resized passives!'
                    : 'Mevcut layout ve routing’i koruyarak yeni eleman ekler, silinenleri çıkarır ve değişen R/C değerlerini günceller!'
                }
              >
                <Plus className="w-4 h-4" />
                <span>
                  {lang === 'en'
                    ? 'Sync Changes to Layout (ECO — Keep Routing)'
                    : 'Değişiklikleri Layout’a Senkronla (ECO)'}
                </span>
              </button>
            )}
            <button
              disabled={analysis.deviceCount === 0}
              onClick={() => handleRequestFullLayoutPush(true)}
              className={`w-full py-2 px-3 rounded-xl disabled:opacity-40 font-bold text-[11px] flex items-center justify-center gap-1.5 transition ${
                hasExistingLayout
                  ? 'bg-slate-800 hover:bg-slate-700 border border-emerald-500/40 text-emerald-200'
                  : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-lg shadow-emerald-950/60'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>
                {hasExistingLayout
                  ? lang === 'en'
                    ? 'Rebuild & Auto-Route Full Layout (Replaces)'
                    : 'Tüm Layout’u Sıfırdan Kur & Otomatik Bağla'
                  : lang === 'en'
                  ? 'Push & Auto-Route to Layout (0 DRC)'
                  : 'Layout’a Aktar & Otomatik Bağla (0 DRC)'}
              </span>
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                disabled={analysis.deviceCount === 0}
                onClick={() => handleRequestFullLayoutPush(false)}
                className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-sky-200 font-semibold text-[10.5px] flex items-center justify-center gap-1"
                title={
                  lang === 'en'
                    ? 'Place devices cleanly without wires so you can route manually using Ratsnest Guides'
                    : 'Elemanları kablosuz yerleştir — Ratsnest kılavuzlarıyla elle bağla'
                }
              >
                <Wrench className="w-3.5 h-3.5 text-sky-400" />
                <span>{lang === 'en' ? 'Place Only (Manual)' : 'Sadece Yerleştir'}</span>
              </button>
              <button
                disabled={analysis.deviceCount === 0}
                onClick={() => {
                  lastSyncedSpiceRef.current = analysis.spiceText;
                  onSetGoldenLvsNetlist(analysis.spiceText);
                  onClose();
                }}
                className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-amber-200 font-semibold text-[10.5px] flex items-center justify-center gap-1"
                title={
                  lang === 'en'
                    ? 'Update Golden LVS Reference & show Ratsnest guides without modifying Layout shapes'
                    : 'Layout şekillerine dokunmadan Altın LVS Referansını güncelle ve Ratsnest kılavuzlarını aç'
                }
              >
                <GitCompare className="w-3.5 h-3.5 text-amber-400" />
                <span>{lang === 'en' ? 'Set LVS Golden' : 'LVS Referans Yap'}</span>
              </button>
            </div>
          </div>
        </aside>
        )}
      </div>

      {/* Non-Destructive ECO Layout -> Schematic Sync Confirmation Prompt */}
      {showLayoutSyncPrompt && hasAnyLayoutDevices && (
        <div
          data-testid="layout-to-schematic-sync-modal"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) handleDismissLayoutSyncPrompt();
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-teal-500/50 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-teal-500/20 border border-teal-400/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-teal-300" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">
                  {lang === 'en'
                    ? 'Sync Layout Devices to Schematic?'
                    : 'Layout’taki Elemanlar Şematiğe Aktarılsın mı?'}
                </h3>
                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                  {layoutDiff.totalAddedSymbolCount > 0 || layoutDiff.removedCompIds.length > 0
                    ? lang === 'en'
                      ? `Layout has ${layoutDiff.layoutFoldedCount} MOSFET(s) & ${layoutDiff.layoutPassiveCount} R/C (${[
                          layoutDiff.totalAddedSymbolCount > 0
                            ? `+${layoutDiff.totalAddedSymbolCount} new`
                            : '',
                          layoutDiff.removedCompIds.length > 0
                            ? `-${layoutDiff.removedCompIds.length} removed`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(', ')}).`
                      : `Layout’ta ${layoutDiff.layoutFoldedCount} MOSFET ve ${layoutDiff.layoutPassiveCount} R/C var (${[
                          layoutDiff.totalAddedSymbolCount > 0
                            ? `+${layoutDiff.totalAddedSymbolCount} yeni`
                            : '',
                          layoutDiff.removedCompIds.length > 0
                            ? `-${layoutDiff.removedCompIds.length} silindi`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(', ')}).`
                    : lang === 'en'
                    ? `Layout has ${layoutDiff.layoutFoldedCount} MOSFET(s) & ${layoutDiff.layoutPassiveCount} R/C — connections or labels were updated.`
                    : `Layout’ta ${layoutDiff.layoutFoldedCount} MOSFET ve ${layoutDiff.layoutPassiveCount} R/C var — bağlantılar veya etiketler güncellenmiş.`}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2">
              {(layoutDiff.totalAddedSymbolCount > 0 ||
                layoutDiff.multUpdates.length > 0 ||
                layoutDiff.removedCompIds.length > 0) &&
                comps.length > 0 && (
                  <button
                    onClick={handleAppendFromLayout}
                    data-testid="layout-sync-append-btn"
                    className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 shadow transition"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>
                      {(() => {
                        const parts: string[] = [];
                        if (layoutDiff.multUpdates.length > 0) {
                          parts.push(
                            lang === 'en'
                              ? `Update ${layoutDiff.multUpdates.length} Mult`
                              : `${layoutDiff.multUpdates.length} Çarpan`
                          );
                        }
                        if (layoutDiff.totalAddedSymbolCount > 0) {
                          parts.push(`+${layoutDiff.totalAddedSymbolCount}`);
                        }
                        if (layoutDiff.removedCompIds.length > 0) {
                          parts.push(`-${layoutDiff.removedCompIds.length}`);
                        }
                        return lang === 'en'
                          ? `Yes — Sync ECO (${parts.join(' · ')}, Keep Schematic ✓)`
                          : `Evet — ECO Senkronla (${parts.join(' · ')}, Şema Korunur ✓)`;
                      })()}
                    </span>
                  </button>
                )}

              <button
                onClick={handleRebuildFromLayout}
                data-testid="layout-sync-rebuild-btn"
                className={`w-full py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-2 transition ${
                  comps.length === 0 ||
                  (layoutDiff.totalAddedSymbolCount === 0 &&
                    layoutDiff.multUpdates.length === 0 &&
                    layoutDiff.removedCompIds.length === 0)
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow'
                    : 'bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/45 text-sky-200 font-semibold'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {comps.length === 0
                    ? lang === 'en'
                      ? `Yes — Build Schematic from Layout (${layoutDiff.layoutFoldedCount + layoutDiff.layoutPassiveCount} devices ✓)`
                      : `Evet — Layout’tan Şematiği Oluştur (${layoutDiff.layoutFoldedCount + layoutDiff.layoutPassiveCount} eleman ✓)`
                    : lang === 'en'
                    ? 'Rebuild Entire Schematic from Layout (Replaces Sheet)'
                    : 'Tüm Şematiği Layout’tan Sıfırdan Kur (Mevcut Sayfa Değişir)'}
                </span>
              </button>

              {(layoutDiff.totalAddedSymbolCount > 0 || layoutDiff.removedCompNames.length > 0) && (
                <div className="px-2.5 py-2 rounded-lg bg-slate-950/90 border border-slate-800 text-[10.5px] text-slate-400 space-y-1.5">
                  {layoutDiff.totalAddedSymbolCount > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-teal-300">
                        {lang === 'en'
                          ? 'New devices detected on Layout:'
                          : 'Layout’ta tespit edilen yeni elemanlar:'}
                      </div>
                      <div className="font-mono text-slate-300 flex flex-wrap gap-1.5">
                        {layoutDiff.addedDevices.slice(0, 6).map((d) => (
                          <span
                            key={d.id}
                            className={`px-1.5 py-0.5 rounded border ${
                              d.type === 'pmos'
                                ? 'bg-orange-950/50 border-orange-500/35 text-orange-200'
                                : 'bg-emerald-950/50 border-emerald-500/35 text-emerald-200'
                            }`}
                          >
                            +{d.type.toUpperCase()} {d.wLambda}λ/{d.lLambda}λ
                            {d.mult > 1 ? ` ×${d.mult}` : ''}
                          </span>
                        ))}
                        {layoutDiff.addedPassives.slice(0, 6).map((p) => (
                          <span
                            key={p.id}
                            className={`px-1.5 py-0.5 rounded border ${
                              p.kind === 'res'
                                ? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
                                : 'bg-cyan-950/50 border-cyan-500/40 text-cyan-200'
                            }`}
                          >
                            +{p.kind === 'res' ? 'RES' : p.topology.toUpperCase()} {p.valueText}
                          </span>
                        ))}
                        {layoutDiff.totalAddedSymbolCount > 12 && (
                          <span className="px-1.5 py-0.5 text-slate-400">
                            +{layoutDiff.totalAddedSymbolCount - 12}…
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                  {layoutDiff.removedCompNames.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-rose-300">
                        {lang === 'en'
                          ? 'Removed from Layout:'
                          : 'Layout’tan silinen elemanlar:'}
                      </div>
                      <div className="font-mono text-rose-200 flex flex-wrap gap-1.5">
                        {layoutDiff.removedCompNames.slice(0, 8).map((nm, idx) => (
                          <span
                            key={`${nm}_${idx}`}
                            className="px-1.5 py-0.5 rounded border bg-rose-950/50 border-rose-500/40"
                          >
                            −{nm}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {layoutDiff.ignoredDummyFingerCount > 0 && (
                    <div className="text-[10px] text-slate-500 pt-0.5">
                      {lang === 'en'
                        ? `• ${layoutDiff.ignoredDummyFingerCount} off-state lithography dummy finger(s) auto-filtered.`
                        : `• ${layoutDiff.ignoredDummyFingerCount} kapalı (off-state) litografi dummy parmağı otomatik filtrelendi.`}
                    </div>
                  )}
                </div>
              )}

              <button
                onClick={handleDismissLayoutSyncPrompt}
                data-testid="layout-sync-keep-btn"
                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold transition"
              >
                {lang === 'en' ? 'No, Keep Current Schematic' : 'Hayır, Mevcut Şemayı Koru'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-Destructive ECO Sync Confirmation Prompt on Switch to Layout View */}
      {showSyncPrompt && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowSyncPrompt(false);
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4 text-emerald-300" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {lang === 'en'
                    ? 'Sync Schematic Changes to Layout?'
                    : 'Şema Değişiklikleri Layout’a Aktarılsın mı?'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {lang === 'en'
                    ? `${analysis.mosCount} MOSFET(s) and ${analysis.passiveCount} R/C passive(s) in "${cellName}".`
                    : `"${cellName}" şemasında ${analysis.mosCount} MOSFET ve ${analysis.passiveCount} R/C eleman var.`}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2">
              <button
                onClick={() => {
                  lastSyncedSpiceRef.current = analysis.spiceText;
                  setShowSyncPrompt(false);
                  onAppendSchematicDevices(analysis.spiceText, cellName);
                  onClose();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 shadow transition"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {hasExistingLayout
                    ? lang === 'en'
                      ? 'Yes — Sync Changes to Layout (ECO, Keep Routing ✓)'
                      : 'Evet — Değişiklikleri Senkronla (ECO, Routing Korunur ✓)'
                    : lang === 'en'
                    ? 'Yes — Place Devices on Layout (0 DRC)'
                    : 'Evet — Elemanları Layout’a Koy (0 DRC)'}
                </span>
              </button>

              <button
                onClick={() => handleRequestFullLayoutPush(true)}
                className="w-full py-2 px-3 rounded-xl bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/45 text-sky-200 font-semibold flex items-center justify-center gap-2 transition"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>
                  {hasExistingLayout
                    ? lang === 'en'
                      ? 'Rebuild & Auto-Route Whole Layout (Replaces Current)'
                      : 'Tüm Layout’u Sıfırdan Kur & Otomatik Bağla (Mevcut Silinir)'
                    : lang === 'en'
                    ? 'Place & Auto-Route Everything (0 DRC)'
                    : 'Yerleştir & Otomatik Bağla (0 DRC)'}
                </span>
              </button>

              {hasExistingLayout && (
                <button
                  onClick={() => {
                    lastSyncedSpiceRef.current = analysis.spiceText;
                    setShowSyncPrompt(false);
                    onSetGoldenLvsNetlist(analysis.spiceText);
                    onClose();
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/45 text-amber-200 font-semibold flex items-center justify-center gap-2 transition"
                >
                  <GitCompare className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'en'
                      ? 'Update LVS Reference Only (Show Ratsnest Guides)'
                      : 'Sadece LVS Referansını Güncelle (Ratsnest Kılavuzları Açık)'}
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => {
                    setShowSyncPrompt(false);
                    onClose();
                  }}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold transition"
                >
                  {lang === 'en' ? 'No, Keep Current Layout' : 'Hayır, Değiştirme'}
                </button>
                <button
                  onClick={() => setShowSyncPrompt(false)}
                  className="py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 font-semibold transition"
                >
                  {lang === 'en' ? 'Cancel (Stay Here)' : 'İptal (Şemada Kal)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Destructive Overwrite Confirmation Guard (Templates, Blank Sheet, Full Layout Replace) */}
      {pendingSheetConfirm && (
        <div
          data-testid="schematic-overwrite-confirm-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPendingSheetConfirm(null);
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-amber-500/60 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-amber-300" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">
                  {lang === 'en' ? pendingSheetConfirm.titleEn : pendingSheetConfirm.titleTr}
                </h3>
                {pendingSheetConfirm.subtitle && (
                  <p className="text-[11px] text-amber-300 font-semibold truncate">
                    {pendingSheetConfirm.subtitle}
                  </p>
                )}
              </div>
            </div>
            <div className="p-4 space-y-2.5">
              <p className="text-slate-300 leading-relaxed">
                {lang === 'en' ? pendingSheetConfirm.bodyEn : pendingSheetConfirm.bodyTr}
              </p>
              {pendingSheetConfirm.onAlt && (
                <button
                  data-testid="schematic-overwrite-alt-eco-btn"
                  onClick={() => {
                    const alt = pendingSheetConfirm.onAlt!;
                    setPendingSheetConfirm(null);
                    alt();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 shadow transition"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'en' ? pendingSheetConfirm.altLabelEn : pendingSheetConfirm.altLabelTr}
                  </span>
                </button>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  data-testid="schematic-overwrite-cancel-btn"
                  onClick={() => setPendingSheetConfirm(null)}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition"
                >
                  {lang === 'en' ? 'Cancel' : 'İptal'}
                </button>
                <button
                  data-testid="schematic-overwrite-confirm-btn"
                  onClick={() => {
                    const fn = pendingSheetConfirm.onConfirm;
                    setPendingSheetConfirm(null);
                    fn();
                  }}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow transition"
                >
                  {lang === 'en' ? pendingSheetConfirm.confirmEn : pendingSheetConfirm.confirmTr}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
