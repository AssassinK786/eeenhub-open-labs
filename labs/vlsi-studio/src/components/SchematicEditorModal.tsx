import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  Box,
  BoxSelect,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  FlipHorizontal2,
  FolderInput,
  GitCompare,
  GitFork,
  HelpCircle,
  Layers,
  Maximize2,
  MoreHorizontal,
  MousePointer2,
  PackagePlus,
  Plus,
  Redo2,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Ungroup,
  Wand2,
  Waypoints,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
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
  SchematicSubcellDef,
  SchematicSubcellLibrary,
  SchematicWire,
  SubcellPinDef,
  SymbolStyle,
  appendLayoutMosfetsToSchematic,
  autoTidySchematic,
  buildCleanSchematicFromMosfets,
  computeLayoutMosfetSignature,
  computeSchematicLabelWidth,
  computeSubcellSymbolGeometry,
  diffLayoutAgainstSchematic,
  getWorldPins,
  ptKey,
  removeDeletedDevicesFromSchematic,
  transformLocal,
} from '../engine/schematicAutoLayout';
import {
  HierarchicalAnalysisResult,
  analyzeHierarchicalSchematic,
  buildHierarchicalSchematicFromLayoutSrefs,
  countSubcellFlatDevices,
  countSubcellUsage,
  createSubcellFromSheet,
  detectSubcellCycle,
  extractSelectionIntoSubcell,
  flattenSubcellInstanceInPlace,
  forkSubcellInstanceMaster,
  inferSubcellPinsFromSchematic,
  makeSubcellInstanceComp,
  sanitizeSpiceSubcktName,
  syncSubcellInstancesInComps,
  updateMasterSubcellAndSync,
} from '../engine/schematicHierarchy';
import {
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  runLvsVerification,
} from '../engine/lvsEngine';
import { TECH_PRESETS } from '../data/defaultTech';
import { getGuideText, VERIFICATION_GUIDES } from '../data/verificationGuides';
import {
  buildComposerPublicationSvg,
  downloadSvgAsPng,
  downloadSvgFile,
} from '../engine/svgPublicationExport';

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

function buildFromLayoutMosfets(
  mosfets: ExtractedMosfet[],
  passives: ExtractedPassive[] = []
): SchematicSnapshot {
  return buildCleanSchematicFromMosfets(mosfets, passives);
}

interface HierarchyNavFrame {
  parentCellName: string;
  parentComps: SchematicComp[];
  parentWires: SchematicWire[];
  parentPast: SchematicSnapshot[];
  parentFuture: SchematicSnapshot[];
  instanceId: string;
  instanceName: string;
  subcellId: string;
}

interface SchematicEditorModalProps {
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
let persistedSchematicDraft: {
  cellName: string;
  comps: SchematicComp[];
  wires: SchematicWire[];
  subcells?: SchematicSubcellLibrary;
  /** Signature of layout MOSFETs & R/C Passives when this schematic was last synced/acknowledged. */
  lastSyncedLayoutSignature?: string;
} | null = null;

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
          lastSyncedLayoutSignature: layoutSig,
        };
        return;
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
  layoutTopBoxes = [],
  layoutTopLabels = [],
  layoutInstances = [],
  layoutCellLibrary = {},
  currentCellName,
  hasExistingLayout,
  onPushSchematicToLayout,
  onAppendSchematicDevices,
  onSetGoldenLvsNetlist,
  onSyncGoldenLvsNetlistSilently,
  onClose,
}) => {
  const hasAnyLayoutDevices = extractedMosfets.length > 0 || extractedPassives.length > 0;
  const hasHierarchicalLayoutSrefs = useMemo(
    () =>
      layoutInstances.some((inst) => {
        const def = layoutCellLibrary[inst.cellId];
        return Boolean(def && def.boxes.length >= 4);
      }),
    [layoutInstances, layoutCellLibrary]
  );
  const initialLayoutSignature = useMemo(
    () => computeLayoutMosfetSignature(extractedMosfets, extractedPassives),
    [extractedMosfets, extractedPassives]
  );
  const [initialFallbackSnap] = useState<SchematicSnapshot | null>(() =>
    !persistedSchematicDraft && hasAnyLayoutDevices
      ? buildFromLayoutMosfets(extractedMosfets, extractedPassives)
      : null
  );
  const [cellName, setCellName] = useState<string>(
    () =>
      persistedSchematicDraft?.cellName ??
      (initialFallbackSnap ? currentCellName || 'SCH_FROM_LAYOUT' : SCHEMATIC_TEMPLATES[0].cellName)
  );
  const [comps, setComps] = useState<SchematicComp[]>(() =>
    JSON.parse(
      JSON.stringify(
        persistedSchematicDraft?.comps ??
          initialFallbackSnap?.comps ??
          SCHEMATIC_TEMPLATES[0].comps
      )
    )
  );
  const [wires, setWires] = useState<SchematicWire[]>(() =>
    JSON.parse(
      JSON.stringify(
        persistedSchematicDraft?.wires ??
          initialFallbackSnap?.wires ??
          SCHEMATIC_TEMPLATES[0].wires
      )
    )
  );
  const [subcells, setSubcells] = useState<SchematicSubcellLibrary>(() => ({
    ...buildDefaultSubcellLibrary(),
    ...(persistedSchematicDraft?.subcells
      ? JSON.parse(JSON.stringify(persistedSchematicDraft.subcells))
      : {}),
  }));
  const [hierarchyStack, setHierarchyStack] = useState<HierarchyNavFrame[]>([]);
  const [placingSubcellId, setPlacingSubcellId] = useState<string | null>(null);
  const [showErcHelp, setShowErcHelp] = useState<boolean>(false);
  const [spiceViewMode, setSpiceViewMode] = useState<'hier' | 'flat'>('hier');
  const [createSubcellModal, setCreateSubcellModal] = useState<{
    mode: 'sheet' | 'selection';
    name: string;
    symbolStyle: SymbolStyle;
    wrapSheet: boolean;
    error?: string;
  } | null>(null);
  const [lastSyncedLayoutSig, setLastSyncedLayoutSig] = useState<string | undefined>(
    () => persistedSchematicDraft?.lastSyncedLayoutSignature
  );

  const activeSubcellId =
    hierarchyStack.length > 0 ? hierarchyStack[hierarchyStack.length - 1].subcellId : null;

  // Live master library reflecting real-time edits when descended inside a subcell!
  const liveSubcells = useMemo<SchematicSubcellLibrary>(() => {
    if (!activeSubcellId || !subcells[activeSubcellId]) return subcells;
    const { nextSubcells } = updateMasterSubcellAndSync(
      activeSubcellId,
      comps,
      wires,
      [],
      subcells,
      { name: cellName }
    );
    return nextSubcells;
  }, [activeSubcellId, subcells, comps, wires, cellName]);

  // Live top-level sheet (always synced with any live edits inside descended subcells!)
  const rootSheet = useMemo(() => {
    if (hierarchyStack.length === 0) {
      return {
        cellName,
        comps: syncSubcellInstancesInComps(comps, liveSubcells),
        wires,
      };
    }
    const base = hierarchyStack[0];
    return {
      cellName: base.parentCellName,
      comps: syncSubcellInstancesInComps(base.parentComps, liveSubcells),
      wires: base.parentWires,
    };
  }, [hierarchyStack, cellName, comps, wires, liveSubcells]);

  useEffect(() => {
    persistedSchematicDraft = {
      cellName: rootSheet.cellName,
      comps: JSON.parse(JSON.stringify(rootSheet.comps)),
      wires: JSON.parse(JSON.stringify(rootSheet.wires)),
      subcells: JSON.parse(JSON.stringify(liveSubcells)),
      lastSyncedLayoutSignature: lastSyncedLayoutSig,
    };
  }, [rootSheet, liveSubcells, lastSyncedLayoutSig]);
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
    if (initialFallbackSnap) return false;
    const initComps: SchematicComp[] =
      persistedSchematicDraft?.comps ?? SCHEMATIC_TEMPLATES[0].comps;
    const initWires: SchematicWire[] =
      persistedSchematicDraft?.wires ?? SCHEMATIC_TEMPLATES[0].wires;
    const initCell = persistedSchematicDraft?.cellName ?? SCHEMATIC_TEMPLATES[0].cellName;
    const initSubcells: SchematicSubcellLibrary = {
      ...buildDefaultSubcellLibrary(),
      ...(persistedSchematicDraft?.subcells ?? {}),
    };
    // If Layout is ALREADY 100% LVS-equivalent to this schematic (e.g. user simply finished
    // wiring a newly ECO-appended resistor on Layout!), never pop up a spurious sync prompt!
    let initialLvsFailed = false;
    if (extraction) {
      const initAnalysis = analyzeSchematic(initComps, initWires, initCell, tech, initSubcells);
      const refM = parseSpiceReferenceNetlist(initAnalysis.flatSpiceText, tech);
      const refP = parseSpiceReferencePassives(initAnalysis.flatSpiceText);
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
        initialLvsFailed = true;
      }
    }
    const curSig = computeLayoutMosfetSignature(extractedMosfets, extractedPassives);
    const savedSig = persistedSchematicDraft?.lastSyncedLayoutSignature;
    const diff = diffLayoutAgainstSchematic(extractedMosfets, initComps, extractedPassives);
    if (savedSig !== undefined) {
      // Prompt whenever Layout devices OR physical connections changed (and LVS is no longer clean!)
      return savedSig !== curSig && (diff.hasDeviceDiff || initialLvsFailed);
    }
    return diff.hasDeviceDiff || initialLvsFailed;
  });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastSyncedSpiceRef = useRef<string | null>(null);
  const propUndoArmedRef = useRef<boolean>(false);

  // Active sheet analysis (what's on screen right now — either Top-Level or descended Subcell)
  const analysis = useMemo(
    () => analyzeSchematic(comps, wires, cellName, tech, liveSubcells),
    [comps, wires, cellName, tech, liveSubcells]
  );

  // Detect top-level disconnected/unpowered MOSFET islands (e.g. freshly imported unwired PCells)
  const unpoweredIslandNames = useMemo(() => {
    if (hierarchyStack.length > 0) return [] as string[];
    const mosList = parseSpiceReferenceNetlist(analysis.flatSpiceText, tech);
    const pasList = parseSpiceReferencePassives(analysis.flatSpiceText);
    if (mosList.length === 0) return [] as string[];
    const isRail = (n: string) => {
      const u = n.trim().toUpperCase();
      return u === 'VDD' || u === 'VCC' || u === 'GND' || u === 'VSS' || u === '0';
    };
    const total = mosList.length + pasList.length;
    const parent = Array.from({ length: total }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const firstDev = new Map<string, number>();
    const link = (raw: string, idx: number) => {
      const k = raw.trim().toUpperCase();
      if (!k || k === 'NC') return;
      const p = firstDev.get(k);
      if (p === undefined) firstDev.set(k, idx);
      else parent[find(p)] = find(idx);
    };
    mosList.forEach((m, i) => {
      link(m.gateNet, i);
      link(m.drainNet, i);
      link(m.sourceNet, i);
    });
    pasList.forEach((p, idx) => {
      const d = mosList.length + idx;
      link(p.nodeA, d);
      link(p.nodeB, d);
    });
    const clusterHasRail = new Map<number, boolean>();
    const clusterNames = new Map<number, string[]>();
    mosList.forEach((m, i) => {
      const r = find(i);
      const list = clusterNames.get(r) || [];
      list.push(m.id);
      clusterNames.set(r, list);
      if (isRail(m.gateNet) || isRail(m.drainNet) || isRail(m.sourceNet)) {
        clusterHasRail.set(r, true);
      }
    });
    pasList.forEach((p, idx) => {
      const r = find(mosList.length + idx);
      if (isRail(p.nodeA) || isRail(p.nodeB)) clusterHasRail.set(r, true);
    });
    const out: string[] = [];
    for (const [r, names] of clusterNames.entries()) {
      if (!clusterHasRail.get(r)) out.push(...names);
    }
    return out;
  }, [analysis.flatSpiceText, tech, hierarchyStack.length]);

  // Always-top-level analysis (used for chip-wide LVS, Push-to-Layout ECO & Full SDL Rebuild!)
  const topAnalysis = useMemo(
    () =>
      hierarchyStack.length === 0
        ? analysis
        : analyzeSchematic(rootSheet.comps, rootSheet.wires, rootSheet.cellName, tech, liveSubcells),
    [hierarchyStack.length, analysis, rootSheet, tech, liveSubcells]
  );

  const liveLvs = useMemo(() => {
    if (!extraction || topAnalysis.deviceCount === 0) return null;
    const refM = parseSpiceReferenceNetlist(topAnalysis.flatSpiceText, tech);
    const refP = parseSpiceReferencePassives(topAnalysis.flatSpiceText);
    return runLvsVerification(refM, extraction, lang, 12, refP, layoutBoxes, layoutLabels);
  }, [extraction, topAnalysis.flatSpiceText, topAnalysis.deviceCount, tech, lang, layoutBoxes, layoutLabels]);

  const layoutDiff = useMemo(
    () =>
      diffLayoutAgainstSchematic(
        extractedMosfets,
        rootSheet.comps,
        extractedPassives,
        topAnalysis.mosPinNets
      ),
    [extractedMosfets, rootSheet.comps, extractedPassives, topAnalysis.mosPinNets]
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

  // Capture initial top-level flattened SPICE snapshot on modal open so we know if user edited devices!
  useEffect(() => {
    if (lastSyncedSpiceRef.current === null) {
      lastSyncedSpiceRef.current = topAnalysis.flatSpiceText;
    }
  }, [topAnalysis.flatSpiceText]);

  const hasUnsyncedChanges =
    topAnalysis.deviceCount > 0 &&
    lastSyncedSpiceRef.current !== null &&
    topAnalysis.flatSpiceText !== lastSyncedSpiceRef.current;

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

  const liveSubcellsRef = useRef<SchematicSubcellLibrary>(liveSubcells);
  liveSubcellsRef.current = liveSubcells;

  const fitViewFor = useCallback(
    (targetComps: SchematicComp[], subcellLib?: SchematicSubcellLibrary) => {
      if (targetComps.length === 0) {
        setZoom(1.05);
        setPan({ x: 40, y: 25 });
        return;
      }
      const lib = subcellLib ?? liveSubcellsRef.current;
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const c of targetComps) {
        let halfW = 95;
        let halfH = 60;
        if (c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out') {
          halfW = Math.max(75, computeSchematicLabelWidth(c.name) / 2 + 28);
        } else if (c.kind === 'subcell') {
          const master = c.subcellId ? lib[c.subcellId] : undefined;
          const pins = master?.pins ?? c.symbolPins ?? [];
          const geom = computeSubcellSymbolGeometry(
            pins,
            master?.name ?? c.subcellName ?? c.name,
            master?.symbolStyle ?? c.symbolStyle ?? 'ic_block'
          );
          const rotSwap = c.rot90 === 1 || c.rot90 === 3;
          halfW = (rotSwap ? geom.halfH : geom.halfW) + 40;
          halfH = (rotSwap ? geom.halfW : geom.halfH) + 46;
        }
        minX = Math.min(minX, c.x - halfW);
        maxX = Math.max(maxX, c.x + halfW);
        minY = Math.min(minY, c.y - halfH);
        maxY = Math.max(maxY, c.y + halfH);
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
    },
    []
  );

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
  // Updates finger multipliers & passive values/models in-place, removes deleted layout devices,
  // appends only genuinely new devices, AND verifies real LVS status!
  const handleAppendFromLayout = useCallback(() => {
    if (
      layoutDiff.addedDevices.length === 0 &&
      layoutDiff.addedPassives.length === 0 &&
      layoutDiff.multUpdates.length === 0 &&
      layoutDiff.passiveUpdates.length === 0 &&
      layoutDiff.removedCompIds.length === 0
    ) {
      setShowLayoutSyncPrompt(false);
      setLastSyncedLayoutSig(initialLayoutSignature);
      return;
    }
    const baseComps = rootSheet.comps;
    const baseWires = rootSheet.wires;
    const baseCellName = rootSheet.cellName;
    if (hierarchyStack.length > 0) {
      setSubcells(liveSubcells);
      setHierarchyStack([]);
    }
    const multMap = new Map(layoutDiff.multUpdates.map((u) => [u.compId, u.newMult]));
    const pasUpdMap = new Map(layoutDiff.passiveUpdates.map((u) => [u.compId, u]));
    let workComps =
      multMap.size > 0 || pasUpdMap.size > 0
        ? baseComps.map((c) => {
            if (multMap.has(c.id)) return { ...c, mult: multMap.get(c.id)! };
            const pu = pasUpdMap.get(c.id);
            if (pu) {
              return {
                ...c,
                value: pu.newValue || c.value,
                ...(pu.newModel ? { pdkModel: pu.newModel } : {}),
              };
            }
            return c;
          })
        : baseComps;
    let workWires = baseWires;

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
            layoutDiff.addedPassives,
            topAnalysis.distinctNets
          )
        : {
            snapshot: { comps: workComps, wires: workWires },
            addedMosIds: [...Array.from(multMap.keys()), ...Array.from(pasUpdMap.keys())],
          };

    const nextCellName = baseComps.length === 0 ? currentCellName || baseCellName : baseCellName;
    if (nextCellName !== cellName) setCellName(nextCellName);
    commitChange(eco.snapshot.comps, eco.snapshot.wires);
    setSelectedCompIds(eco.addedMosIds);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextAnalysis = analyzeSchematic(
      eco.snapshot.comps,
      eco.snapshot.wires,
      nextCellName,
      tech,
      liveSubcells
    );
    const nextSpice = nextAnalysis.flatSpiceText;
    lastSyncedSpiceRef.current = nextSpice;
    onSyncGoldenLvsNetlistSilently?.(nextSpice);
    let ecoLvsStatus: 'pass' | 'fail' | 'unknown' = 'unknown';
    let ecoLvsIssues = 0;
    if (extraction && nextAnalysis.deviceCount > 0) {
      const checkLvs = runLvsVerification(
        parseSpiceReferenceNetlist(nextSpice, tech),
        extraction,
        lang,
        12,
        parseSpiceReferencePassives(nextSpice),
        layoutBoxes,
        layoutLabels
      );
      ecoLvsStatus = checkLvs.status === 'pass' ? 'pass' : 'fail';
      ecoLvsIssues = checkLvs.issues.length;
    }
    const parts: string[] = [];
    if (layoutDiff.multUpdates.length > 0) {
      parts.push(
        layoutDiff.multUpdates.map((u) => `${u.compName} m=${u.oldMult}→${u.newMult}`).join(', ')
      );
    }
    if (layoutDiff.passiveUpdates.length > 0) {
      parts.push(
        layoutDiff.passiveUpdates.map((u) => `${u.compName} ${u.newValue}`).join(', ')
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
    const lvsSuffix =
      ecoLvsStatus === 'pass'
        ? lang === 'en'
          ? 'LVS PASS ✓'
          : 'LVS TEMİZ ✓'
        : ecoLvsStatus === 'fail'
        ? lang === 'en'
          ? `LVS: ${ecoLvsIssues} issue(s)`
          : `LVS: ${ecoLvsIssues} fark`
        : lang === 'en'
        ? 'schematic updated'
        : 'şema güncellendi';
    setTidyNotice(
      lang === 'en'
        ? `Synced from Layout: ${parts.join(' · ')} — ${lvsSuffix}`
        : `Layout’tan senkronlandı: ${parts.join(' · ')} — ${lvsSuffix}`
    );
    window.setTimeout(() => setTidyNotice(null), 5000);
    window.setTimeout(() => fitViewFor(eco.snapshot.comps, liveSubcells), 25);
  }, [
    layoutDiff,
    rootSheet,
    hierarchyStack.length,
    liveSubcells,
    topAnalysis.distinctNets,
    extraction,
    layoutBoxes,
    layoutLabels,
    currentCellName,
    cellName,
    commitChange,
    initialLayoutSignature,
    tech,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  // Full Layout -> Schematic Rebuild (replaces sheet with topology-aware folded schematic + verifies real LVS!)
  const handleRebuildFromLayout = useCallback(() => {
    if (!hasAnyLayoutDevices) {
      setShowLayoutSyncPrompt(false);
      return;
    }
    if (hierarchyStack.length > 0) {
      setSubcells(liveSubcells);
      setHierarchyStack([]);
    }
    const imp = buildFromLayoutMosfets(extractedMosfets, extractedPassives);
    const nextCellName = currentCellName || 'SCH_FROM_LAYOUT';
    setCellName(nextCellName);
    commitChange(imp.comps, imp.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextAnalysis = analyzeSchematic(
      imp.comps,
      imp.wires,
      nextCellName,
      tech,
      liveSubcells
    );
    const nextSpice = nextAnalysis.flatSpiceText;
    lastSyncedSpiceRef.current = nextSpice;
    onSyncGoldenLvsNetlistSilently?.(nextSpice);
    const mosCount = imp.comps.filter((c) => c.kind === 'pmos' || c.kind === 'nmos').length;
    const pasCount = imp.comps.filter((c) => c.kind === 'res' || c.kind === 'cap').length;
    let rebuildLvsSuffix = lang === 'en' ? 'LVS PASS ✓' : 'LVS TEMİZ ✓';
    if (extraction && nextAnalysis.deviceCount > 0) {
      const checkLvs = runLvsVerification(
        parseSpiceReferenceNetlist(nextSpice, tech),
        extraction,
        lang,
        12,
        parseSpiceReferencePassives(nextSpice),
        layoutBoxes,
        layoutLabels
      );
      if (checkLvs.status !== 'pass') {
        rebuildLvsSuffix =
          lang === 'en'
            ? `LVS: ${checkLvs.issues.length} layout issue(s)`
            : `LVS: ${checkLvs.issues.length} layout sorunu`;
      }
    }
    setTidyNotice(
      lang === 'en'
        ? `Rebuilt schematic from Layout: ${mosCount} MOS${pasCount > 0 ? ` + ${pasCount} R/C` : ''} — ${rebuildLvsSuffix}`
        : `Şema Layout’tan sıfırdan kuruldu: ${mosCount} MOS${pasCount > 0 ? ` + ${pasCount} R/C` : ''} — ${rebuildLvsSuffix}`
    );
    window.setTimeout(() => setTidyNotice(null), 5000);
    window.setTimeout(() => fitViewFor(imp.comps, liveSubcells), 25);
  }, [
    hasAnyLayoutDevices,
    hierarchyStack.length,
    liveSubcells,
    extractedMosfets,
    extractedPassives,
    extraction,
    layoutBoxes,
    layoutLabels,
    currentCellName,
    commitChange,
    initialLayoutSignature,
    tech,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  // Hierarchical Layout SREF/AREF -> Block-Diagram Schematic Rebuild (enterable blocks + real LVS check!)
  const handleRebuildHierarchicalFromLayout = useCallback(() => {
    if (!hasAnyLayoutDevices || !extraction || !hasHierarchicalLayoutSrefs) {
      setShowLayoutSyncPrompt(false);
      return;
    }
    const built = buildHierarchicalSchematicFromLayoutSrefs(
      layoutTopBoxes,
      layoutTopLabels,
      layoutInstances,
      layoutCellLibrary,
      extraction,
      tech,
      liveSubcells
    );
    const nextCellName = currentCellName || 'HIER_FROM_LAYOUT';
    setHierarchyStack([]);
    setSubcells(built.subcells);
    setCellName(nextCellName);
    commitChange(built.comps, built.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextAnalysis = analyzeSchematic(
      built.comps,
      built.wires,
      nextCellName,
      tech,
      built.subcells
    );
    const nextFlatSpice = nextAnalysis.flatSpiceText;
    lastSyncedSpiceRef.current = nextFlatSpice;
    onSyncGoldenLvsNetlistSilently?.(nextFlatSpice);
    let lvsSuffix = lang === 'en' ? 'LVS PASS ✓' : 'LVS TEMİZ ✓';
    if (nextAnalysis.deviceCount > 0) {
      const checkLvs = runLvsVerification(
        parseSpiceReferenceNetlist(nextFlatSpice, tech),
        extraction,
        lang,
        12,
        parseSpiceReferencePassives(nextFlatSpice),
        layoutBoxes,
        layoutLabels
      );
      if (checkLvs.status !== 'pass') {
        lvsSuffix =
          lang === 'en'
            ? `LVS: ${checkLvs.issues.length} issue(s)`
            : `LVS: ${checkLvs.issues.length} fark`;
      }
    }
    setTidyNotice(
      lang === 'en'
        ? `Built Hierarchical Schematic: ${built.blockCount} block(s) (${nextAnalysis.mosCount}M${nextAnalysis.passiveCount > 0 ? ` + ${nextAnalysis.passiveCount}RC` : ''}) — ${lvsSuffix}`
        : `Hiyerarşik Blok Şema kuruldu: ${built.blockCount} blok (${nextAnalysis.mosCount}M${nextAnalysis.passiveCount > 0 ? ` + ${nextAnalysis.passiveCount}RC` : ''}) — ${lvsSuffix}`
    );
    window.setTimeout(() => setTidyNotice(null), 5500);
    window.setTimeout(() => fitViewFor(built.comps, built.subcells), 25);
  }, [
    hasAnyLayoutDevices,
    hasHierarchicalLayoutSrefs,
    extraction,
    layoutTopBoxes,
    layoutTopLabels,
    layoutInstances,
    layoutCellLibrary,
    layoutBoxes,
    layoutLabels,
    tech,
    liveSubcells,
    currentCellName,
    commitChange,
    initialLayoutSignature,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  // ==================== HIERARCHICAL NAVIGATION & SUBCELL AUTHORING ====================
  const handleDescendIntoSubcell = useCallback(
    (subcellId: string, instanceId = '', instanceName = '') => {
      const targetMaster = liveSubcells[subcellId];
      if (!targetMaster) return;
      // Flush any unsaved edits of the current level into `subcells` first so multi-level nesting stays 100% consistent
      const flushedLib = liveSubcells;
      setSubcells(flushedLib);
      const frame: HierarchyNavFrame = {
        parentCellName: cellName,
        parentComps: JSON.parse(JSON.stringify(comps)),
        parentWires: JSON.parse(JSON.stringify(wires)),
        parentPast: past,
        parentFuture: future,
        instanceId,
        instanceName: instanceName || targetMaster.name,
        subcellId,
      };
      const childComps: SchematicComp[] = JSON.parse(JSON.stringify(targetMaster.comps));
      const childWires: SchematicWire[] = JSON.parse(JSON.stringify(targetMaster.wires));
      setHierarchyStack((prev) => [...prev, frame]);
      setCellName(targetMaster.name);
      setComps(childComps);
      setWires(childWires);
      setPast([]);
      setFuture([]);
      setTool('select');
      setPlacingKind(null);
      setPlacingSubcellId(null);
      setWireDraftPts([]);
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setHighlightedNet(null);
      setDragState(null);
      setWireDragState(null);
      setMobileDrawer('none');
      setMobileMoreOpen(false);
      window.setTimeout(() => fitViewFor(childComps, flushedLib), 20);
    },
    [liveSubcells, cellName, comps, wires, past, future, fitViewFor]
  );

  const handleAscendToDepth = useCallback(
    (targetDepth: number) => {
      if (hierarchyStack.length === 0 || targetDepth >= hierarchyStack.length || targetDepth < 0) return;
      let workingLib: SchematicSubcellLibrary = { ...subcells };
      let curSubId: string | null = hierarchyStack[hierarchyStack.length - 1].subcellId;
      let curName = cellName;
      let curComps = comps;
      let curWires = wires;
      let curPast = past;
      let curFuture = future;
      const editedMasterName = curName;
      const editedSubId = curSubId;

      for (let idx = hierarchyStack.length - 1; idx >= targetDepth; idx--) {
        const frame = hierarchyStack[idx];
        if (curSubId && workingLib[curSubId]) {
          const synced = updateMasterSubcellAndSync(
            curSubId,
            curComps,
            curWires,
            frame.parentComps,
            workingLib,
            { name: curName }
          );
          workingLib = synced.nextSubcells;
          curComps = synced.nextTopComps;
        } else {
          curComps = syncSubcellInstancesInComps(frame.parentComps, workingLib);
        }
        curWires = frame.parentWires;
        curName = frame.parentCellName;
        curPast = frame.parentPast;
        curFuture = frame.parentFuture;
        curSubId = idx > 0 ? hierarchyStack[idx - 1].subcellId : null;
      }

      const nextStack = hierarchyStack.slice(0, targetDepth);
      setSubcells(workingLib);
      setHierarchyStack(nextStack);
      setCellName(curName);
      setComps(curComps);
      setWires(curWires);
      setPast(curPast);
      setFuture(curFuture);
      setTool('select');
      setPlacingKind(null);
      setPlacingSubcellId(null);
      setWireDraftPts([]);
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setHighlightedNet(null);
      setDragState(null);
      setWireDragState(null);
      setMobileDrawer('none');
      if (editedSubId) {
        const rootCompsForCount = nextStack.length === 0 ? curComps : nextStack[0].parentComps;
        const uses = countSubcellUsage(editedSubId, rootCompsForCount, workingLib);
        if (uses > 1) {
          setTidyNotice(
            lang === 'en'
              ? `Synced "${editedMasterName}" edits across all ${uses} instances ✓`
              : `"${editedMasterName}" değişiklikleri ${uses} bloğa senkronlandı ✓`
          );
          window.setTimeout(() => setTidyNotice(null), 3500);
        }
      }
      window.setTimeout(() => fitViewFor(curComps, workingLib), 20);
    },
    [hierarchyStack, subcells, cellName, comps, wires, past, future, lang, fitViewFor]
  );

  const startPlaceSubcell = useCallback(
    (subcellId: string) => {
      const def = liveSubcells[subcellId];
      if (!def) return;
      if (activeSubcellId && detectSubcellCycle(activeSubcellId, subcellId, liveSubcells)) {
        setTidyNotice(
          lang === 'en'
            ? `Blocked: cannot place "${def.name}" inside itself (cyclic hierarchy).`
            : `Engellendi: "${def.name}" kendi içine yerleştirilemez (döngüsel hiyerarşi).`
        );
        window.setTimeout(() => setTidyNotice(null), 4000);
        return;
      }
      setTool('place');
      setPlacingKind('subcell');
      setPlacingSubcellId(subcellId);
      setPlaceRot(0);
      setPlaceFlipX(false);
      setWireDraftPts([]);
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setMobileDrawer('none');
      setMobileMoreOpen(false);
    },
    [liveSubcells, activeSubcellId, lang]
  );

  const handleOpenCreateSubcellModal = useCallback(
    (mode: 'sheet' | 'selection') => {
      const baseRaw = mode === 'sheet' ? cellName || 'MY_SUBCELL' : 'SUB_BLOCK';
      const baseClean = sanitizeSpiceSubcktName(baseRaw, 'SUB_BLOCK');
      const existingNames = new Set(Object.values(liveSubcells).map((s) => s.name.toUpperCase()));
      let suggested = baseClean;
      let idx = 2;
      while (existingNames.has(suggested.toUpperCase())) {
        suggested = `${baseClean}_${idx++}`;
      }
      setMobileDrawer('none');
      setCreateSubcellModal({
        mode,
        name: suggested,
        symbolStyle: 'ic_block',
        wrapSheet: false,
      });
    },
    [cellName, liveSubcells]
  );

  const handleConfirmCreateSubcell = useCallback(() => {
    if (!createSubcellModal) return;
    const cleanName = sanitizeSpiceSubcktName(createSubcellModal.name, '');
    if (!cleanName) {
      setCreateSubcellModal((prev) =>
        prev
          ? {
              ...prev,
              error: lang === 'en' ? 'Enter a valid block name.' : 'Geçerli bir blok adı girin.',
            }
          : null
      );
      return;
    }

    if (createSubcellModal.mode === 'selection') {
      const res = extractSelectionIntoSubcell(
        cleanName,
        selectedCompIds,
        comps,
        wires,
        liveSubcells,
        { symbolStyle: createSubcellModal.symbolStyle }
      );
      if (!res) {
        setCreateSubcellModal((prev) =>
          prev
            ? {
                ...prev,
                error:
                  lang === 'en'
                    ? 'Select at least one transistor, passive, or block first.'
                    : 'Önce en az bir transistör, pasif veya blok seçin.',
              }
            : null
        );
        return;
      }
      setSubcells(res.nextSubcells);
      commitChange(res.nextComps, res.nextWires);
      setSelectedCompIds([res.newInstance.id]);
      setSelectedWireIds([]);
      setCreateSubcellModal(null);
      setTidyNotice(
        lang === 'en'
          ? `Extracted "${res.newSubcell.name}" (${res.newSubcell.pins.length} pins) as ${res.newInstance.name} ✓`
          : `"${res.newSubcell.name}" (${res.newSubcell.pins.length} pin) → ${res.newInstance.name} bloğuna dönüştürüldü ✓`
      );
      window.setTimeout(() => setTidyNotice(null), 4500);
      return;
    }

    // Mode === 'sheet': Save current sheet as a reusable subcell master!
    const newDef = createSubcellFromSheet(cleanName, comps, wires, liveSubcells, {
      symbolStyle: createSubcellModal.symbolStyle,
    });
    const nextLib: SchematicSubcellLibrary = {
      ...liveSubcells,
      [newDef.id]: newDef,
    };
    setSubcells(nextLib);

    if (createSubcellModal.wrapSheet && hierarchyStack.length === 0) {
      // Replace top sheet with a cleanly wired U1 instance + matching ports/rails (0 ERC!)
      const u1 = makeSubcellInstanceComp(newDef, 'U1', 380, 240, 0, false);
      const geom = computeSubcellSymbolGeometry(newDef.pins, newDef.name, newDef.symbolStyle);
      const wrapComps: SchematicComp[] = [u1];
      const wrapWires: SchematicWire[] = [];
      geom.pins.forEach((gp, idx) => {
        const px = u1.x + gp.lx;
        const py = u1.y + gp.ly;
        if (gp.name === 'VDD') {
          wrapComps.push({ id: `wr_vdd_${idx}`, kind: 'vdd', name: 'VDD', x: px, y: py - 20, rot90: 0, flipX: false });
        } else if (gp.name === 'GND') {
          wrapComps.push({ id: `wr_gnd_${idx}`, kind: 'gnd', name: 'GND', x: px, y: py + 20, rot90: 0, flipX: false });
        } else if (gp.side === 'right') {
          wrapWires.push({ id: `wr_w_${idx}`, points: [{ x: px, y: py }, { x: px + 40, y: py }] });
          wrapComps.push({ id: `wr_po_${idx}`, kind: 'port_out', name: gp.name, x: px + 80, y: py, rot90: 0, flipX: false });
        } else if (gp.side === 'left') {
          wrapWires.push({ id: `wr_w_${idx}`, points: [{ x: px - 40, y: py }, { x: px, y: py }] });
          wrapComps.push({ id: `wr_pi_${idx}`, kind: 'port_in', name: gp.name, x: px - 80, y: py, rot90: 0, flipX: false });
        } else {
          const dy = gp.side === 'top' ? -40 : 40;
          wrapWires.push({ id: `wr_w_${idx}`, points: [{ x: px, y: py }, { x: px, y: py + dy }] });
          wrapComps.push({ id: `wr_nl_${idx}`, kind: 'net_label', name: gp.name, x: px, y: py + dy, rot90: 0, flipX: false });
        }
      });
      commitChange(wrapComps, wrapWires);
      setSelectedCompIds([u1.id]);
      setSelectedWireIds([]);
      setCellName(`${newDef.name}_TOP`);
      window.setTimeout(() => fitViewFor(wrapComps, nextLib), 25);
    }

    setCreateSubcellModal(null);
    setTidyNotice(
      lang === 'en'
        ? `Saved "${newDef.name}" to Subcell Library (${newDef.pins.length} pins) ✓`
        : `"${newDef.name}" Alt Hücre Kütüphanesine kaydedildi (${newDef.pins.length} pin) ✓`
    );
    window.setTimeout(() => setTidyNotice(null), 4500);
  }, [createSubcellModal, selectedCompIds, comps, wires, liveSubcells, hierarchyStack.length, commitChange, fitViewFor, lang]);

  const handleFlattenSelectedSubcell = useCallback(() => {
    if (!selectedComp || selectedComp.kind !== 'subcell') return;
    const res = flattenSubcellInstanceInPlace(selectedComp.id, comps, wires, liveSubcells);
    if (!res) return;
    const blockName = selectedComp.name;
    commitChange(res.comps, res.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setTidyNotice(
      lang === 'en'
        ? `Flattened block "${blockName}" in place (Ctrl+Z to undo)`
        : `"${blockName}" bloğu yerinde açıldı (Ctrl+Z ile geri alınır)`
    );
    window.setTimeout(() => setTidyNotice(null), 4500);
  }, [selectedComp, comps, wires, liveSubcells, commitChange, lang]);

  const handleForkSelectedSubcell = useCallback(() => {
    if (!selectedComp || selectedComp.kind !== 'subcell') return;
    const res = forkSubcellInstanceMaster(selectedComp.id, comps, liveSubcells);
    if (!res) return;
    setSubcells(res.nextSubcells);
    commitChange(res.nextComps, wires);
    setTidyNotice(
      lang === 'en'
        ? `Created unique copy "${res.newMaster.name}" for ${selectedComp.name} ✓`
        : `${selectedComp.name} için bağımsız kopya "${res.newMaster.name}" oluşturuldu ✓`
    );
    window.setTimeout(() => setTidyNotice(null), 4500);
  }, [selectedComp, comps, wires, liveSubcells, commitChange, lang]);

  const handleDeleteSubcellMaster = useCallback(
    (subcellId: string) => {
      if (activeSubcellId === subcellId) return;
      if (countSubcellUsage(subcellId, rootSheet.comps, liveSubcells) > 0) return;
      setSubcells((prev) => {
        const next = { ...prev };
        delete next[subcellId];
        return next;
      });
      if (placingSubcellId === subcellId) {
        setPlacingSubcellId(null);
        setPlacingKind(null);
        setTool('select');
      }
    },
    [activeSubcellId, rootSheet.comps, liveSubcells, placingSubcellId]
  );

  const handleUpdateSelectedSubcellStyle = useCallback(
    (style: SymbolStyle) => {
      if (!selectedComp || selectedComp.kind !== 'subcell' || !selectedComp.subcellId) return;
      const master = liveSubcells[selectedComp.subcellId];
      if (!master) return;
      const synced = updateMasterSubcellAndSync(
        master.id,
        master.comps,
        master.wires,
        comps,
        liveSubcells,
        { symbolStyle: style }
      );
      setSubcells(synced.nextSubcells);
      commitChange(synced.nextTopComps, wires);
    },
    [selectedComp, liveSubcells, comps, wires, commitChange]
  );

  const handleDismissLayoutSyncPrompt = useCallback(() => {
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
  }, [initialLayoutSignature]);

  const fitView = useCallback(() => fitViewFor(comps, liveSubcells), [fitViewFor, comps, liveSubcells]);

  const formatAutoTidySummary = (s: AutoLayoutSummary, language: Language): string => {
    const parts: string[] = [];
    if ((s.subcellCount ?? 0) > 0) parts.push(language === 'en' ? `${s.subcellCount} Block(s)` : `${s.subcellCount} Blok`);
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
    const { snapshot, summary } = autoTidySchematic(comps, wires, analysis.nodeNetMap, liveSubcells);
    commitChange(snapshot.comps, snapshot.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setTidyNotice(formatAutoTidySummary(summary, lang));
    window.setTimeout(() => fitViewFor(snapshot.comps, liveSubcells), 20);
    window.setTimeout(() => setTidyNotice(null), 5500);
  }, [comps, wires, analysis.nodeNetMap, liveSubcells, commitChange, fitViewFor, lang]);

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
    if (kind !== 'subcell') setPlacingSubcellId(null);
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
        subcell: 'U',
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
      if (kind === 'subcell' && placingSubcellId && liveSubcells[placingSubcellId]) {
        return makeSubcellInstanceComp(
          liveSubcells[placingSubcellId],
          assignedName,
          x,
          y,
          rot90,
          flipX
        );
      }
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
    [comps, tech, placingSubcellId, liveSubcells, allocateUniqueCompName]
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
      if (createSubcellModal) {
        setCreateSubcellModal(null);
      } else if (wireDraftPts.length > 0) {
        setWireDraftPts([]);
      } else if (tool === 'place') {
        setTool('select');
        setPlacingKind(null);
        setPlacingSubcellId(null);
      } else if (selectedCompIds.length > 0 || selectedWireIds.length > 0 || highlightedNet) {
        setSelectedCompIds([]);
        setSelectedWireIds([]);
        setHighlightedNet(null);
      } else if (hierarchyStack.length > 0) {
        handleAscendToDepth(hierarchyStack.length - 1);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    if (mod) return;
    if (k === 'e') {
      if (selectedComp && selectedComp.kind === 'subcell' && selectedComp.subcellId) {
        e.preventDefault();
        handleDescendIntoSubcell(selectedComp.subcellId, selectedComp.id, selectedComp.name);
      }
      return;
    }
    if (k === 'w') {
      e.preventDefault();
      setTool('wire');
      setPlacingKind(null);
      setPlacingSubcellId(null);
    } else if (k === 'v') {
      e.preventDefault();
      setTool('select');
      setPlacingKind(null);
      setPlacingSubcellId(null);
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
      for (const wp of getWorldPins(c, liveSubcells)) {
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
        setPlacingSubcellId(null);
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
            normalizeSchematicWires(
              comps,
              [...wires, { id: `w_${Date.now().toString(36)}`, points: wireDraftPts }],
              { subcells: liveSubcells }
            )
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
          normalizeSchematicWires(
            comps,
            [...wires, { id: `w_${Date.now().toString(36)}`, points: nextPts }],
            { subcells: liveSubcells }
          )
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
            dy,
            liveSubcells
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
          dy,
          liveSubcells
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
          .filter((c) => {
            if (c.kind === 'subcell') {
              const master = c.subcellId ? liveSubcells[c.subcellId] : undefined;
              const geom = computeSubcellSymbolGeometry(
                master?.pins ?? c.symbolPins ?? [],
                master?.name ?? c.subcellName ?? c.name,
                master?.symbolStyle ?? c.symbolStyle ?? 'ic_block'
              );
              const rotSwap = c.rot90 === 1 || c.rot90 === 3;
              const hw = rotSwap ? geom.halfH : geom.halfW;
              const hh = rotSwap ? geom.halfW : geom.halfH;
              return c.x + hw >= minX && c.x - hw <= maxX && c.y + hh >= minY && c.y - hh <= maxY;
            }
            return c.x + 26 >= minX && c.x - 26 <= maxX && c.y + 26 >= minY && c.y - 26 <= maxY;
          })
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
    [comps, wires, liveSubcells]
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
            normalizeSchematicWires(
              comps,
              [...wires, { id: `w_${Date.now().toString(36)}`, points: wireDraftPts }],
              { subcells: liveSubcells }
            )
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
          normalizeSchematicWires(
            comps,
            [...wires, { id: `w_${Date.now().toString(36)}`, points: nextPts }],
            { subcells: liveSubcells }
          )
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
            dy,
            liveSubcells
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
          dy,
          liveSubcells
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
    if (hierarchyStack.length > 0) {
      setSubcells(liveSubcells);
      setHierarchyStack([]);
    }
    const nextComps: SchematicComp[] = JSON.parse(JSON.stringify(tpl.comps));
    commitChange(nextComps, JSON.parse(JSON.stringify(tpl.wires)));
    setCellName(tpl.cellName);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setHighlightedNet(null);
    setMobileDrawer('none');
    setMobileMoreOpen(false);
    fitViewFor(nextComps, liveSubcells);
  };

  const applyLoadHierarchicalTemplate = (htpl: HierarchicalSchematicTemplate) => {
    const built = htpl.build(liveSubcells);
    setHierarchyStack([]);
    setSubcells(built.subcells);
    commitChange(built.comps, built.wires);
    setCellName(htpl.cellName);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setHighlightedNet(null);
    setMobileDrawer('none');
    setMobileMoreOpen(false);
    setSpiceViewMode('hier');
    window.setTimeout(() => fitViewFor(built.comps, built.subcells), 20);
  };

  const handleLoadHierarchicalTemplate = (htpl: HierarchicalSchematicTemplate) => {
    if (comps.length === 0 && wires.length === 0) {
      applyLoadHierarchicalTemplate(htpl);
      return;
    }
    setPendingSheetConfirm({
      titleEn: 'Load Hierarchical Block-Diagram Template?',
      titleTr: 'Hiyerarşik Blok Şema Şablonu Yüklensin mi?',
      subtitle: htpl.label,
      bodyEn: `Your current schematic "${cellName}" will be replaced by the hierarchical block diagram "${htpl.label}". Double-click any block to descend inside it!`,
      bodyTr: `Mevcut "${cellName}" şemanız "${htpl.label}" hiyerarşik blok diyagramı ile değiştirilecek. Herhangi bir bloğa çift tıklayarak içine girebilirsiniz!`,
      confirmEn: 'Yes, Load Hierarchical Template',
      confirmTr: 'Evet, Blok Şablonu Yükle',
      onConfirm: () => applyLoadHierarchicalTemplate(htpl),
    });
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
    const pushSpice = topAnalysis.flatSpiceText;
    const pushCell = rootSheet.cellName;
    const runReplace = () => {
      lastSyncedSpiceRef.current = pushSpice;
      setShowSyncPrompt(false);
      onPushSchematicToLayout(pushSpice, autoRoute, pushCell);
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
      subtitle: `${pushCell} (${topAnalysis.mosCount} MOS${topAnalysis.passiveCount > 0 ? ` + ${topAnalysis.passiveCount} R/C` : ''})`,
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
        lastSyncedSpiceRef.current = pushSpice;
        setShowSyncPrompt(false);
        onAppendSchematicDevices(pushSpice, pushCell);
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
    const text =
      analysis.hasHierarchy && spiceViewMode === 'flat'
        ? analysis.flatSpiceText
        : analysis.spiceText;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cellName.toLowerCase()}${analysis.hasHierarchy && spiceViewMode === 'flat' ? '_flat' : ''}.cir`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderComponentSymbol = (c: SchematicComp, isGhost = false) => {
    const isSel = !isGhost && selectedCompIds.includes(c.id);
    const transformStr = `translate(${c.x}, ${c.y}) rotate(${c.rot90 * 90}) scale(${c.flipX ? -1 : 1}, 1)`;
    const worldPins = getWorldPins(c, liveSubcells);
    const subMaster = c.kind === 'subcell' && c.subcellId ? liveSubcells[c.subcellId] : undefined;
    const subPins = subMaster?.pins ?? c.symbolPins ?? [];
    const subStyle: SymbolStyle = subMaster?.symbolStyle ?? c.symbolStyle ?? 'ic_block';
    const subTitle = subMaster?.name ?? c.subcellName ?? 'SUBCELL';
    const subAccent = subMaster?.accentColor ?? c.accentColor ?? '#38bdf8';
    const subGeom =
      c.kind === 'subcell' ? computeSubcellSymbolGeometry(subPins, subTitle, subStyle) : null;
    const subFlatCounts =
      c.kind === 'subcell' && c.subcellId
        ? countSubcellFlatDevices(c.subcellId, liveSubcells)
        : null;

    const onCompDoubleClick = (e: React.MouseEvent) => {
      if (isGhost || c.kind !== 'subcell' || !c.subcellId) return;
      e.stopPropagation();
      setDragState(null);
      handleDescendIntoSubcell(c.subcellId, c.id, c.name);
    };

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
        const lblW = computeSchematicLabelWidth(c.name);
        const tailLeft = -Math.max(26, lblW - 14);
        return (
          <polygon
            points={`${tailLeft},-12 24,-12 40,0 24,12 ${tailLeft},12`}
            fill="#0c4a6e"
            stroke="#38bdf8"
            strokeWidth={2}
          />
        );
      }
      if (c.kind === 'port_out') {
        const lblW = computeSchematicLabelWidth(c.name);
        const tailRight = Math.max(26, lblW - 14);
        return (
          <polygon
            points={`-40,0 -24,-12 ${tailRight},-12 ${tailRight},12 -24,12`}
            fill="#3b0764"
            stroke="#c084fc"
            strokeWidth={2}
          />
        );
      }
      if (c.kind === 'subcell' && subGeom) {
        const hw = subGeom.halfW;
        const hh = subGeom.halfH;
        const leftPins = subGeom.pins.filter((p) => p.side === 'left');
        const rightPins = subGeom.pins.filter((p) => p.side === 'right');
        const topPins = subGeom.pins.filter((p) => p.side === 'top');
        const botPins = subGeom.pins.filter((p) => p.side === 'bottom');
        const useInvOrBuf =
          (subStyle === 'inv' || subStyle === 'buf') &&
          leftPins.length <= 1 &&
          rightPins.length <= 1 &&
          topPins.length <= 1 &&
          botPins.length <= 1;
        const useNandOrNor =
          (subStyle === 'nand' || subStyle === 'nor') &&
          leftPins.length <= 2 &&
          rightPins.length <= 1 &&
          topPins.length <= 1 &&
          botPins.length <= 1;
        const useOpAmp =
          subStyle === 'opamp' &&
          leftPins.length <= 3 &&
          rightPins.length <= 1 &&
          topPins.length <= 1 &&
          botPins.length <= 1;

        const pinLeadColor = (nm: string) =>
          nm === 'VDD' ? '#f87171' : nm === 'GND' ? '#60a5fa' : subAccent;

        if (useInvOrBuf) {
          const hasBubble = subStyle === 'inv';
          const triTip = hasBubble ? hw - 12 : hw;
          return (
            <g>
              {/* Supply rail leads into triangle body */}
              {topPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={-16} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {botPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={16} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {leftPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={-hw + 8} y2={p.by} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              {rightPins.map((p) => (
                <line key={p.name} x1={hasBubble ? triTip + 11 : triTip} y1={p.by} x2={p.lx} y2={p.ly} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              <polygon
                points={`${-hw + 8},${-hh + 10} ${triTip},0 ${-hw + 8},${hh - 10}`}
                fill="#0b1224"
                stroke={subAccent}
                strokeWidth={2.4}
                strokeLinejoin="round"
              />
              {hasBubble && (
                <circle cx={triTip + 5.5} cy={0} r={5.5} fill="#020617" stroke={subAccent} strokeWidth={2.2} />
              )}
            </g>
          );
        }

        if (useNandOrNor) {
          const isNor = subStyle === 'nor';
          const bodyRight = hw - 12;
          const gatePath = isNor
            ? `M ${-hw + 4} ${-hh + 10} Q ${-hw + 18} 0 ${-hw + 4} ${hh - 10} L -4 ${hh - 10} Q ${bodyRight} ${hh - 10} ${bodyRight} 0 Q ${bodyRight} ${-hh + 10} -4 ${-hh + 10} Z`
            : `M ${-hw + 6} ${-hh + 10} L 0 ${-hh + 10} A ${bodyRight} ${hh - 10} 0 0 1 0 ${hh - 10} L ${-hw + 6} ${hh - 10} Z`;
          return (
            <g>
              {topPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={-hh + 10} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {botPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={hh - 10} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {leftPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={isNor ? -hw + 12 : -hw + 6} y2={p.by} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              {rightPins.map((p) => (
                <line key={p.name} x1={bodyRight + 11} y1={p.by} x2={p.lx} y2={p.ly} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              <path d={gatePath} fill="#0b1224" stroke={subAccent} strokeWidth={2.4} strokeLinejoin="round" />
              <circle cx={bodyRight + 5.5} cy={0} r={5.5} fill="#020617" stroke={subAccent} strokeWidth={2.2} />
            </g>
          );
        }

        if (useOpAmp) {
          return (
            <g>
              {topPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={-hh * 0.5} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {botPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={hh * 0.5} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {leftPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={-hw} y2={p.by} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              {rightPins.map((p) => (
                <line key={p.name} x1={hw} y1={p.by} x2={p.lx} y2={p.ly} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              <polygon
                points={`${-hw},${-hh} ${hw},0 ${-hw},${hh}`}
                fill="#0b1224"
                stroke={subAccent}
                strokeWidth={2.5}
                strokeLinejoin="round"
              />
              {leftPins.map((p, idx) => {
                const sym =
                  /P$|PLUS|\+/i.test(p.name) || (leftPins.length >= 2 && idx === 0 && !/N$|MINUS/i.test(p.name))
                    ? '+'
                    : /N$|MINUS|\-/i.test(p.name) || (leftPins.length >= 2 && idx === 1)
                    ? '−'
                    : p.name.slice(0, 4);
                const isSign = sym === '+' || sym === '−';
                return (
                  <text
                    key={`op_${p.name}`}
                    x={-hw + (isSign ? 12 : 8)}
                    y={p.by + (isSign ? 4.5 : 3.5)}
                    textAnchor={isSign ? 'middle' : 'start'}
                    fill={sym === '+' ? '#6ee7b7' : sym === '−' ? '#fca5a5' : '#cbd5e1'}
                    fontSize={isSign ? '14' : '8.5'}
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {sym}
                  </text>
                );
              })}
            </g>
          );
        }

        // Default Pro Hierarchical IC Block Box (with header bar, double-frame corner & interior pin labels)
        return (
          <g>
            {/* Pin Leads */}
            {subGeom.pins.map((p) => (
              <line
                key={`lead_${p.name}`}
                x1={p.lx}
                y1={p.ly}
                x2={p.bx}
                y2={p.by}
                stroke={pinLeadColor(p.name)}
                strokeWidth={2.2}
              />
            ))}
            {/* Outer IC Block Shell */}
            <rect
              x={-hw}
              y={-hh}
              width={hw * 2}
              height={hh * 2}
              rx={7}
              fill="#0b1224"
              stroke={subAccent}
              strokeWidth={2.3}
            />
            {/* Inner Subtle Technical Border */}
            <rect
              x={-hw + 4}
              y={-hh + 4}
              width={hw * 2 - 8}
              height={hh * 2 - 8}
              rx={4}
              fill="none"
              stroke={subAccent}
              strokeOpacity={0.22}
              strokeWidth={1}
            />
            {/* Top Colored Accent Strip */}
            <rect
              x={-hw + 1}
              y={-hh + 1}
              width={hw * 2 - 2}
              height={7}
              rx={4}
              fill={subAccent}
              fillOpacity={0.28}
            />
            {/* Interior Pin Labels */}
            {subGeom.pins.map((p) => {
              if (p.side === 'left') {
                return (
                  <text
                    key={`pl_${p.name}`}
                    x={-hw + 8}
                    y={p.by + 3.5}
                    textAnchor="start"
                    fill="#cbd5e1"
                    fontSize="9"
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {p.name}
                  </text>
                );
              }
              if (p.side === 'right') {
                return (
                  <text
                    key={`pr_${p.name}`}
                    x={hw - 8}
                    y={p.by + 3.5}
                    textAnchor="end"
                    fill="#cbd5e1"
                    fontSize="9"
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {p.name}
                  </text>
                );
              }
              if (p.side === 'top') {
                return (
                  <text
                    key={`pt_${p.name}`}
                    x={p.bx}
                    y={-hh + 17}
                    textAnchor="middle"
                    fill={p.name === 'VDD' ? '#fca5a5' : '#cbd5e1'}
                    fontSize="8.5"
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {p.name}
                  </text>
                );
              }
              return (
                <text
                  key={`pb_${p.name}`}
                  x={p.bx}
                  y={hh - 7}
                  textAnchor="middle"
                  fill={p.name === 'GND' ? '#93c5fd' : '#cbd5e1'}
                  fontSize="8.5"
                  fontWeight="bold"
                  className="font-mono"
                >
                  {p.name}
                </text>
              );
            })}
          </g>
        );
      }

      // net_label (dynamic pill width so long hierarchical SREF nets never overflow!)
      const lblW = computeSchematicLabelWidth(c.name);
      return (
        <g>
          <rect
            x={-lblW / 2}
            y={-10}
            width={lblW}
            height={20}
            rx={4}
            fill="#064e3b"
            stroke="#34d399"
            strokeWidth={1.6}
          />
        </g>
      );
    };

    const wUm = ((c.wLambda ?? 6) * tech.lambdaUm).toFixed(2);
    const lUm = ((c.lLambda ?? 2) * tech.lambdaUm).toFixed(2);
    const dynLblW =
      c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out'
        ? computeSchematicLabelWidth(c.name)
        : 0;
    const hitX =
      c.kind === 'subcell' && subGeom
        ? -subGeom.halfW - 6
        : c.kind === 'net_label'
        ? -dynLblW / 2 - 6
        : c.kind === 'port_in'
        ? -Math.max(36, dynLblW - 8)
        : -36;
    const hitY = c.kind === 'subcell' && subGeom ? -subGeom.halfH - 6 : -36;
    const hitW =
      c.kind === 'subcell' && subGeom
        ? subGeom.halfW * 2 + 12
        : c.kind === 'net_label'
        ? dynLblW + 12
        : c.kind === 'port_in' || c.kind === 'port_out'
        ? Math.max(76, dynLblW + 32)
        : 72;
    const hitH = c.kind === 'subcell' && subGeom ? subGeom.halfH * 2 + 12 : 72;

    return (
      <g key={c.id} opacity={isGhost ? 0.55 : 1} data-export-ignore={isGhost ? 'true' : undefined}>
        <g
          transform={transformStr}
          onMouseDown={onCompMouseDown}
          onDoubleClick={onCompDoubleClick}
          onTouchStart={onCompTouchStart}
          className={isGhost ? 'pointer-events-none' : tool === 'select' ? 'cursor-move' : ''}
        >
          {/* Invisible hit target */}
          <rect x={hitX} y={hitY} width={hitW} height={hitH} fill="transparent" data-export-ignore="true" />
          {isSel && (
            <rect
              x={hitX - 6}
              y={c.kind === 'net_label' ? -18 : c.kind === 'subcell' && subGeom ? hitY - 6 : -44}
              width={hitW + 12}
              height={c.kind === 'net_label' ? 36 : c.kind === 'subcell' && subGeom ? hitH + 12 : 88}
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

        {/* Crisp Upright Text Labels (smart placement for horizontal rotated FETs, Subcell Blocks & mirrored pairs!) */}
        {c.kind === 'subcell' && subGeom ? (() => {
          const rotSwap = c.rot90 === 1 || c.rot90 === 3;
          const effH = rotSwap ? subGeom.halfW : subGeom.halfH;
          const effW = rotSwap ? subGeom.halfH : subGeom.halfW;
          const devSummary = subFlatCounts
            ? `${subFlatCounts.mos}M${subFlatCounts.passives > 0 ? `·${subFlatCounts.passives}RC` : ''}`
            : '';
          const isIconSymbol =
            (subStyle === 'inv' || subStyle === 'buf' || subStyle === 'nand' || subStyle === 'nor' || subStyle === 'opamp') &&
            subGeom.halfW <= 60;
          return (
            <g className="pointer-events-none font-mono">
              {/* Top-left instance badge (clear of top VDD pin at x=0!) */}
              <text
                x={c.x - effW + 4}
                y={c.y - effH - 7}
                textAnchor="start"
                fill={subAccent}
                fontSize="10.5"
                fontWeight="bold"
              >
                {c.name}
              </text>
              {/* Top-right enter-hierarchy glyph & device count */}
              <text
                x={c.x + effW - 4}
                y={c.y - effH - 7}
                textAnchor="end"
                fill="#94a3b8"
                fontSize="9"
              >
                {devSummary ? `${devSummary} ↳` : '↳'}
              </text>
              {/* Master Cell Name: centered in wide half of Op-Amp, below-left for compact gates, centered in IC block */}
              {isIconSymbol ? (
                subStyle === 'opamp' ? (
                  <text
                    x={c.x - 10}
                    y={c.y + 3}
                    textAnchor="middle"
                    fill="#e2e8f0"
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    {subTitle.length > 10 ? `${subTitle.slice(0, 9)}…` : subTitle}
                  </text>
                ) : (
                  <text
                    x={c.x - effW + 4}
                    y={c.y + effH + 12}
                    textAnchor="start"
                    fill="#cbd5e1"
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    {subTitle.length > 14 ? `${subTitle.slice(0, 13)}…` : subTitle}
                  </text>
                )
              ) : (
                <>
                  <text
                    x={c.x}
                    y={c.y - 3}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="10.5"
                    fontWeight="bold"
                  >
                    {subTitle}
                  </text>
                  {devSummary && (
                    <text
                      x={c.x}
                      y={c.y + 11}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="8.5"
                    >
                      {devSummary} · dbl-click
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })() : c.kind === 'pmos' || c.kind === 'nmos' ? (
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
          (() => {
            const localCx =
              c.kind === 'port_in'
                ? (-Math.max(26, dynLblW - 14) + 24) / 2
                : c.kind === 'port_out'
                ? (-24 + Math.max(26, dynLblW - 14)) / 2
                : 0;
            const offset = transformLocal(localCx, 0, c.flipX, c.rot90);
            return (
              <text
                x={c.x + offset.dx}
                y={c.y + offset.dy + 4}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="10.5"
                fontWeight="bold"
                className="pointer-events-none font-mono"
              >
                {c.name}
              </text>
            );
          })()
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
                      normalizeSchematicWires(
                        comps,
                        [
                          ...wires,
                          { id: `w_${Date.now().toString(36)}`, points: [...wireDraftPts, ...seg.slice(1)] },
                        ],
                        { subcells: liveSubcells }
                      )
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
                    setPlacingSubcellId(null);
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
                      normalizeSchematicWires(
                        comps,
                        [
                          ...wires,
                          { id: `w_${Date.now().toString(36)}`, points: [...wireDraftPts, ...seg.slice(1)] },
                        ],
                        { subcells: liveSubcells }
                      )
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
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CMOS Schematic Composer" className="fixed inset-0 h-[100dvh] z-50 bg-slate-950 flex flex-col text-xs text-slate-200 select-none overflow-hidden">
      {/* ==================== TOP INDUSTRIAL SCHEMATIC TOOLBAR ==================== */}
      {isCompactSchematic ? (
        <header className="min-h-11 px-2 py-1.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-1.5 shrink-0 relative z-30">
          <div className="flex items-center gap-1.5 min-w-0 shrink">
            <div className="w-7 h-7 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shadow-sm shrink-0">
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
      <header className="h-12 px-2.5 xl:px-4 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shadow-sm shrink-0">
            <Waypoints className="w-4 h-4 text-white" />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden 2xl:inline font-bold text-sm text-white whitespace-nowrap">
              {lang === 'en' ? 'Schematic Composer' : 'Şema Editörü (Composer)'}
            </span>
            <input
              type="text"
              value={cellName}
              onChange={(e) => setCellName(e.target.value.toUpperCase())}
              className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 font-mono text-xs font-bold text-emerald-300 w-28 xl:w-32 2xl:w-36 focus:outline-none focus:border-emerald-400"
              title={lang === 'en' ? 'Schematic Cell Name' : 'Şema Hücre Adı'}
            />
            <span className="hidden 2xl:inline text-[10.5px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800 whitespace-nowrap truncate max-w-[180px]">
              {tech.name} (1λ={tech.lambdaUm}µm)
            </span>
          </div>
        </div>

        {/* Center Editing Tools */}
        <div className="flex items-center gap-1 vlsi-tool-group p-1 rounded-lg shrink-0">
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
            className={`px-2 py-1 rounded-md font-semibold text-[10.5px] flex items-center gap-1 whitespace-nowrap shrink-0 transition border cursor-pointer ${
              rubberBandWires
                ? 'bg-slate-800/90 border-emerald-500/55 text-emerald-300'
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
            className="px-2 py-1 rounded-md font-semibold text-[10.5px] flex items-center gap-1 whitespace-nowrap shrink-0 transition border bg-slate-800/85 hover:bg-slate-700 border-slate-700 hover:border-fuchsia-500/50 text-slate-100 disabled:opacity-30 cursor-pointer"
            title={
              lang === 'en'
                ? 'Topology-Aware Auto-Tidy: auto-faces Current Mirrors, Diff Pairs, 5T OTA / Miller Op-Amp, 6T SRAM & CMOS Gates cleanly (Undoable with Ctrl+Z)'
                : 'Topoloji Odaklı Oto-Düzen: Akım Aynaları, Fark Çiftleri, 5T OTA / Miller Op-Amp, 6T SRAM ve CMOS Kapılarını karşılıklı ve çakışmasız dizer (Ctrl+Z ile geri alınır)'
            }
          >
            <Sparkles className="w-3 h-3 text-fuchsia-400 shrink-0" />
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
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition cursor-pointer ${
                hasUnsyncedLayoutChanges
                  ? 'bg-teal-700/25 hover:bg-teal-700/40 border-teal-400/70 text-teal-100 shadow-sm'
                  : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700/85 hover:border-teal-500/50 text-slate-100'
              }`}
              title={
                lang === 'en'
                  ? 'Import or ECO-sync MOSFETs, Resistors & Capacitors from Layout into Schematic'
                  : 'Layout’taki MOSFET, Direnç ve Kapasitör değişikliklerini Şematiğe aktar'
              }
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span>{lang === 'en' ? 'From Layout' : 'Layout’tan Al'}</span>
              {layoutDiff.totalAddedSymbolCount > 0 || layoutDiff.removedCompIds.length > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold font-mono tabular-nums leading-tight">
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
            className="px-2 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 hover:border-sky-500/50 text-slate-100 font-semibold flex items-center gap-1 shrink-0 transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Export print-ready Black-on-White IEEE Vector SVG (auto-cropped)'
                : 'Baskıya hazır Beyaz Üzerine Siyah IEEE Vektör SVG indir (otomatik kırpılmış)'
            }
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden 2xl:inline">SVG</span>
          </button>
          <button
            onClick={handleExportPng}
            className="px-2 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 hover:border-indigo-500/50 text-slate-100 font-semibold flex items-center gap-1 shrink-0 transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Export print-ready 3× HiDPI Black-on-White PNG image (auto-cropped)'
                : 'Baskıya hazır yüksek çözünürlüklü (3× HiDPI) PNG görseli indir'
            }
          >
            <Download className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden 2xl:inline">PNG</span>
          </button>
          <button
            onClick={handleExportCir}
            className="px-2 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 hover:border-emerald-500/50 text-slate-100 font-semibold flex items-center gap-1 shrink-0 transition cursor-pointer"
            title={lang === 'en' ? 'Download SPICE .cir netlist' : 'SPICE .cir netlist indir'}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden 2xl:inline">.cir</span>
          </button>
          <button
            onClick={handleRequestSwitchToLayout}
            className="px-2.5 2xl:px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 border border-sky-500/40 text-white font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm transition relative cursor-pointer"
            title={
              lang === 'en'
                ? 'Close Schematic Composer and switch back to Layout View'
                : 'Şema Editörünü kapat ve Layout görünümüne dön'
            }
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden 2xl:inline">
              {lang === 'en' ? 'Switch to Layout View' : 'Layout Görünümüne Dön'}
            </span>
            <span className="2xl:hidden">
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
                className={`p-2 rounded-lg border font-semibold text-left transition cursor-pointer ${
                  tool === 'place' && placingKind === 'pmos'
                    ? 'bg-orange-600 text-white border-orange-300 shadow-sm'
                    : 'bg-slate-950/85 hover:bg-slate-800 text-slate-100 border-slate-800 hover:border-orange-400/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${tool === 'place' && placingKind === 'pmos' ? 'bg-white' : 'bg-orange-400'}`} />
                    <span>PMOS</span>
                  </span>
                  <span className={`w-4 h-4 inline-flex items-center justify-center text-[9.5px] rounded border vlsi-kbd-cap ${
                    tool === 'place' && placingKind === 'pmos'
                      ? 'bg-orange-700 border-orange-300/60 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}>P</span>
                </div>
                <div className={`text-[9.5px] font-mono mt-0.5 ${tool === 'place' && placingKind === 'pmos' ? 'text-orange-100' : 'text-slate-400'}`}>4-Term FET</div>
              </button>
              <button
                onClick={() => startPlaceComponent('nmos')}
                className={`p-2 rounded-lg border font-semibold text-left transition cursor-pointer ${
                  tool === 'place' && placingKind === 'nmos'
                    ? 'bg-emerald-700 text-white border-emerald-400 shadow-sm'
                    : 'bg-slate-950/85 hover:bg-slate-800 text-slate-100 border-slate-800 hover:border-emerald-400/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${tool === 'place' && placingKind === 'nmos' ? 'bg-white' : 'bg-emerald-400'}`} />
                    <span>NMOS</span>
                  </span>
                  <span className={`w-4 h-4 inline-flex items-center justify-center text-[9.5px] rounded border vlsi-kbd-cap ${
                    tool === 'place' && placingKind === 'nmos'
                      ? 'bg-emerald-800 border-emerald-400/60 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}>N</span>
                </div>
                <div className={`text-[9.5px] font-mono mt-0.5 ${tool === 'place' && placingKind === 'nmos' ? 'text-emerald-100' : 'text-slate-400'}`}>4-Term FET</div>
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
                  className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                    tool === 'place' && placingKind === item.kind
                      ? 'bg-sky-700 text-white border-sky-400 shadow-sm'
                      : 'bg-slate-950/85 hover:bg-slate-800 text-slate-100 border-slate-800 hover:border-sky-500/50'
                  }`}
                >
                  <div className="font-semibold text-[11px]">{item.label}</div>
                  <div className={`text-[9.5px] font-mono ${tool === 'place' && placingKind === item.kind ? 'text-sky-100' : 'text-slate-400'}`}>{item.sub}</div>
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
                  { kind: 'vdd', label: 'VDD Rail', dot: 'bg-rose-400', hoverBorder: 'hover:border-rose-400/60', span: '' },
                  { kind: 'gnd', label: 'GND', dot: 'bg-sky-400', hoverBorder: 'hover:border-sky-400/60', span: '' },
                  { kind: 'port_in', label: 'Input Port', dot: 'bg-cyan-400', hoverBorder: 'hover:border-cyan-400/60', span: '' },
                  { kind: 'port_out', label: 'Output Port', dot: 'bg-purple-400', hoverBorder: 'hover:border-purple-400/60', span: '' },
                  { kind: 'net_label', label: 'Net Label', dot: 'bg-emerald-400', hoverBorder: 'hover:border-emerald-400/60', span: 'col-span-2' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  onClick={() => startPlaceComponent(item.kind)}
                  className={`px-2 py-1.5 rounded-lg border font-semibold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${item.span} ${
                    tool === 'place' && placingKind === item.kind
                      ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-sm'
                      : `bg-slate-950/85 hover:bg-slate-800 border-slate-800 ${item.hoverBorder} text-slate-100`
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tool === 'place' && placingKind === item.kind ? 'bg-slate-950' : item.dot}`} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Subcells & Hierarchical Blocks Library */}
          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-bold uppercase tracking-wider text-violet-400 flex items-center gap-1">
                <Box className="w-3 h-3" />
                <span>{lang === 'en' ? 'Subcells & Blocks' : 'Alt Hücre & Bloklar'}</span>
              </div>
              <span className="text-[9px] font-mono text-slate-500">
                {Object.keys(liveSubcells).length}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="save-sheet-subcell-btn"
                disabled={comps.length === 0}
                onClick={() => handleOpenCreateSubcellModal('sheet')}
                className="px-2 py-1.5 rounded-lg bg-violet-950/60 hover:bg-violet-900/70 disabled:opacity-35 border border-violet-500/45 text-violet-200 font-bold text-[10px] flex items-center justify-center gap-1 transition"
                title={
                  lang === 'en'
                    ? 'Save the current schematic sheet as a reusable hierarchical block symbol'
                    : 'Mevcut şemayı tekrar kullanılabilir hiyerarşik blok sembolü olarak kaydet'
                }
              >
                <PackagePlus className="w-3 h-3 shrink-0" />
                <span className="truncate">{lang === 'en' ? 'Save Sheet' : 'Blok Yap'}</span>
              </button>
              <button
                type="button"
                data-testid="extract-selection-subcell-btn"
                disabled={selectedCompIds.length === 0}
                onClick={() => handleOpenCreateSubcellModal('selection')}
                className="px-2 py-1.5 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/70 disabled:opacity-35 border border-indigo-500/45 text-indigo-200 font-bold text-[10px] flex items-center justify-center gap-1 transition"
                title={
                  lang === 'en'
                    ? 'Group selected devices into a new hierarchical subcell block'
                    : 'Seçili elemanları yeni bir hiyerarşik alt hücre bloğuna dönüştür'
                }
              >
                <FolderInput className="w-3 h-3 shrink-0" />
                <span className="truncate">{lang === 'en' ? 'Extract Sel' : 'Seçimden'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
              {Object.values(liveSubcells).map((def) => {
                const isCyclic = Boolean(
                  activeSubcellId && detectSubcellCycle(activeSubcellId, def.id, liveSubcells)
                );
                const isActivePlace = tool === 'place' && placingKind === 'subcell' && placingSubcellId === def.id;
                const flatC = countSubcellFlatDevices(def.id, liveSubcells);
                const usage = countSubcellUsage(def.id, rootSheet.comps, liveSubcells);
                const canDelete = !def.id.startsWith('sub_cmos_') && def.id !== 'sub_current_mirror' && def.id !== 'sub_ota_5t' && def.id !== 'sub_miller_opamp' && usage === 0 && activeSubcellId !== def.id;
                return (
                  <div
                    key={def.id}
                    className={`rounded-lg border transition overflow-hidden flex flex-col ${
                      isActivePlace
                        ? 'bg-violet-600/35 border-violet-300 shadow'
                        : isCyclic
                        ? 'bg-slate-950/50 border-slate-800/70 opacity-45'
                        : 'bg-slate-950 hover:bg-slate-800/90 border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`place-subcell-${def.id}`}
                      disabled={isCyclic}
                      onClick={() => startPlaceSubcell(def.id)}
                      className="p-1.5 text-left flex-1 min-w-0 disabled:cursor-not-allowed"
                      title={
                        isCyclic
                          ? lang === 'en'
                            ? 'Cannot place inside itself (cyclic hierarchy)'
                            : 'Kendi içine yerleştirilemez (döngü)'
                          : `${def.name} (${def.pins.length} pins · ${flatC.mos}M${flatC.passives > 0 ? `·${flatC.passives}RC` : ''}) — Click to place`
                      }
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: def.accentColor || '#38bdf8' }}
                        />
                        <span className="font-mono font-bold text-[10px] text-slate-100 truncate">
                          {def.name}
                        </span>
                      </div>
                      <div className="text-[9px] font-mono text-slate-400 mt-0.5 flex items-center justify-between gap-1">
                        <span>
                          {def.pins.length}p · {flatC.mos}M{flatC.passives > 0 ? `+${flatC.passives}RC` : ''}
                        </span>
                        {isCyclic && (
                          <span className="text-rose-400 font-bold">Cycle</span>
                        )}
                      </div>
                    </button>
                    <div className="flex items-center border-t border-slate-800/80 bg-slate-900/70">
                      <button
                        type="button"
                        disabled={activeSubcellId === def.id}
                        onClick={() => handleDescendIntoSubcell(def.id, '', def.name)}
                        className="flex-1 py-0.5 px-1.5 text-[9px] font-bold text-violet-300 hover:text-white hover:bg-violet-900/40 disabled:opacity-40 flex items-center justify-center gap-0.5"
                        title={lang === 'en' ? 'Open & edit master schematic' : 'Ana şemayı aç & düzenle'}
                      >
                        <span>↳ {lang === 'en' ? 'Edit' : 'Aç'}</span>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSubcellMaster(def.id)}
                          className="py-0.5 px-1.5 text-rose-400 hover:bg-rose-950/60"
                          title={lang === 'en' ? 'Delete unused custom subcell' : 'Kullanılmayan alt hücreyi sil'}
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1">
              <Layers className="w-3 h-3" />
              <span>{lang === 'en' ? 'Circuit Templates' : 'Hazır Devre Şemaları'}</span>
            </div>
            <div className="space-y-1">
              {HIERARCHICAL_SCHEMATIC_TEMPLATES.map((htpl) => (
                <button
                  key={htpl.id}
                  type="button"
                  data-testid={`load-hier-tpl-${htpl.id}`}
                  onClick={() => handleLoadHierarchicalTemplate(htpl)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-left font-semibold text-[11px] border transition flex items-center justify-between gap-1.5 ${
                    cellName === htpl.cellName && hierarchyStack.length === 0
                      ? 'bg-violet-600/35 border-violet-400 text-violet-100'
                      : 'bg-violet-950/35 border-violet-500/35 text-violet-200 hover:bg-violet-900/50'
                  }`}
                >
                  <span className="truncate">{htpl.label}</span>
                  <span className="px-1 py-0.2 rounded bg-violet-500/30 border border-violet-400/40 text-[8.5px] font-mono font-extrabold text-violet-200 shrink-0">
                    HIER
                  </span>
                </button>
              ))}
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

        {/* CENTER INFINITE DRAFTING CANVAS + HIERARCHY BREADCRUMB BAR */}
        <main className="flex-1 flex flex-col relative bg-[#030712] overflow-hidden min-w-0">
          {(hierarchyStack.length > 0 || analysis.hasHierarchy) && (
            <div
              data-testid="schematic-hierarchy-breadcrumb"
              className={`shrink-0 px-2.5 py-1.5 border-b flex items-center justify-between gap-2 text-[11px] z-20 ${
                hierarchyStack.length > 0
                  ? 'bg-amber-950/55 border-amber-500/45 text-amber-100'
                  : 'bg-slate-900/90 border-slate-800 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
                {hierarchyStack.length > 0 && (
                  <button
                    type="button"
                    data-testid="hierarchy-ascend-btn"
                    onClick={() => handleAscendToDepth(hierarchyStack.length - 1)}
                    className="px-2 py-0.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[10.5px] flex items-center gap-1 shrink-0 shadow transition"
                    title={lang === 'en' ? 'Return to parent sheet (Esc)' : 'Üst şemaya dön (Esc)'}
                  >
                    <ArrowUpLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>{isCompactSchematic ? (lang === 'en' ? 'Back' : 'Geri') : lang === 'en' ? 'Ascend (Esc)' : 'Üste Çık (Esc)'}</span>
                  </button>
                )}

                {isCompactSchematic && hierarchyStack.length > 0 ? (
                  <div className="flex items-center gap-1 min-w-0 font-mono text-[10.5px]">
                    <span className="text-amber-300/80 shrink-0">
                      L{hierarchyStack.length}:
                    </span>
                    <span className="font-bold text-white truncate">
                      {hierarchyStack[hierarchyStack.length - 1].instanceName} ({cellName})
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 min-w-0 font-mono text-[10.5px]">
                    <button
                      type="button"
                      data-testid="breadcrumb-level-0"
                      disabled={hierarchyStack.length === 0}
                      onClick={() => handleAscendToDepth(0)}
                      className={`px-1.5 py-0.5 rounded whitespace-nowrap transition ${
                        hierarchyStack.length === 0
                          ? 'font-bold text-emerald-300 cursor-default'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      TOP: {rootSheet.cellName}
                    </button>
                    {hierarchyStack.map((fr, idx) => {
                      const isLast = idx === hierarchyStack.length - 1;
                      const label = isLast
                        ? `${fr.instanceName} (${cellName})`
                        : `${fr.instanceName} (${hierarchyStack[idx + 1].parentCellName})`;
                      return (
                        <React.Fragment key={`${fr.subcellId}_${idx}`}>
                          <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
                          <button
                            type="button"
                            data-testid={`breadcrumb-level-${idx + 1}`}
                            disabled={isLast}
                            onClick={() => handleAscendToDepth(idx + 1)}
                            className={`px-1.5 py-0.5 rounded whitespace-nowrap transition ${
                              isLast
                                ? 'bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold cursor-default'
                                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hierarchyStack.length > 0 && activeSubcellId ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/45 text-amber-200 font-mono text-[9.5px] font-bold whitespace-nowrap">
                    {(() => {
                      const uses = countSubcellUsage(activeSubcellId, rootSheet.comps, liveSubcells);
                      return isCompactSchematic
                        ? `${uses}×`
                        : lang === 'en'
                        ? `Master · used by ${uses}×`
                        : `Ana Blok · ${uses}× kullanım`;
                    })()}
                  </span>
                ) : (
                  <span className="hidden md:inline text-[10px] text-violet-300/90 font-medium whitespace-nowrap">
                    {lang === 'en'
                      ? `${analysis.subcellCount} block(s) — Double-click any block or press E to descend`
                      : `${analysis.subcellCount} blok — İçine girmek için bloğa çift tıklayın veya E'ye basın`}
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="flex-1 relative min-h-0 overflow-hidden">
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
                  for (const wp of getWorldPins(c, liveSubcells)) {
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
                    {placingKind === 'subcell' && placingSubcellId && liveSubcells[placingSubcellId]
                      ? lang === 'en'
                        ? `Tap to place ${liveSubcells[placingSubcellId].name}`
                        : `${liveSubcells[placingSubcellId].name} için dokun`
                      : lang === 'en'
                      ? `Tap to place ${placingKind.toUpperCase()}`
                      : `${placingKind.toUpperCase()} için dokun`}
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
                      setPlacingSubcellId(null);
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
                          normalizeSchematicWires(
                            comps,
                            [...wires, { id: `w_${Date.now().toString(36)}`, points: wireDraftPts }],
                            { subcells: liveSubcells }
                          )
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
                      {selectedComp && selectedComp.kind === 'subcell' && selectedComp.subcellId && (
                        <button
                          type="button"
                          data-testid="mobile-enter-block-btn"
                          onClick={() =>
                            handleDescendIntoSubcell(
                              selectedComp.subcellId!,
                              selectedComp.id,
                              selectedComp.name
                            )
                          }
                          className="px-2 py-1 rounded-full bg-violet-500 hover:bg-violet-400 text-white font-extrabold whitespace-nowrap shadow"
                        >
                          ↳ {lang === 'en' ? 'Enter' : 'İçine Gir'}
                        </button>
                      )}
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
          </div>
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

                {selectedComp.kind === 'subcell' && (() => {
                  const master = selectedComp.subcellId ? liveSubcells[selectedComp.subcellId] : undefined;
                  const flatC = selectedComp.subcellId
                    ? countSubcellFlatDevices(selectedComp.subcellId, liveSubcells)
                    : { mos: 0, passives: 0, subcells: 0 };
                  const usage = selectedComp.subcellId
                    ? countSubcellUsage(selectedComp.subcellId, rootSheet.comps, liveSubcells)
                    : 0;
                  const pinNets = analysis.subcellPinNets.get(selectedComp.id) || {};
                  return (
                    <div className="space-y-2 pt-1 border-t border-slate-800">
                      <button
                        type="button"
                        data-testid="inspector-descend-btn"
                        disabled={!master}
                        onClick={() => {
                          if (master) handleDescendIntoSubcell(master.id, selectedComp.id, selectedComp.name);
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 shadow transition"
                      >
                        <Box className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'en'
                            ? `↳ Descend Into ${master?.name || 'Block'} (E)`
                            : `↳ ${master?.name || 'Bloğun'} İçine Gir (E)`}
                        </span>
                      </button>

                      {master && (
                        <>
                          <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800 font-mono text-[10px] space-y-1 text-slate-300">
                            <div className="flex justify-between">
                              <span className="text-slate-400">Master Cell:</span>
                              <span className="text-violet-300 font-bold">{master.name}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-400">Contents:</span>
                              <span className="text-emerald-300 font-bold">
                                {flatC.mos} MOS{flatC.passives > 0 ? ` · ${flatC.passives} R/C` : ''}
                                {flatC.subcells > 0 ? ` · ${flatC.subcells} Sub` : ''}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-400">Instances:</span>
                              <span className="text-amber-300 font-bold">
                                {usage}× {usage > 1 ? (lang === 'en' ? '(shared master)' : '(ortak ana blok)') : ''}
                              </span>
                            </div>
                          </div>

                          <label className="space-y-0.5 block">
                            <span className="text-[10px] text-slate-400">
                              {lang === 'en' ? 'Symbol Style' : 'Sembol Stili'}
                            </span>
                            <select
                              value={master.symbolStyle}
                              onChange={(e) => handleUpdateSelectedSubcellStyle(e.target.value as SymbolStyle)}
                              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10.5px] font-mono text-white"
                            >
                              <option value="ic_block">IC Block Box</option>
                              <option value="inv">Inverter Triangle</option>
                              <option value="buf">Buffer Triangle</option>
                              <option value="nand">NAND Gate</option>
                              <option value="nor">NOR Gate</option>
                              <option value="opamp">Op-Amp / OTA Triangle</option>
                            </select>
                          </label>

                          {master.pins.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                {lang === 'en' ? 'Pin Connections' : 'Pin Bağlantıları'}
                              </div>
                              <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px]">
                                {master.pins.map((p) => {
                                  const net = pinNets[p.name] || 'NC';
                                  return (
                                    <button
                                      key={p.name}
                                      type="button"
                                      onClick={() => setHighlightedNet((cur) => (cur === net ? null : net))}
                                      className="px-1.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-between gap-1 text-left"
                                    >
                                      <span className="text-slate-400 truncate">{p.name}</span>
                                      <span className="text-sky-300 font-bold truncate">{net}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                            <button
                              type="button"
                              data-testid="inspector-fork-btn"
                              onClick={handleForkSelectedSubcell}
                              className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-200 font-semibold text-[10px] flex items-center justify-center gap-1"
                              title={
                                lang === 'en'
                                  ? 'Detach from shared master so edits apply only to this block instance'
                                  : 'Ortak ana bloktan ayır — değişiklikler sadece bu bloğu etkilesin'
                              }
                            >
                              <GitFork className="w-3 h-3 shrink-0" />
                              <span className="truncate">{lang === 'en' ? 'Make Unique' : 'Bağımsız Yap'}</span>
                            </button>
                            <button
                              type="button"
                              data-testid="inspector-flatten-btn"
                              onClick={handleFlattenSelectedSubcell}
                              className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-200 font-semibold text-[10px] flex items-center justify-center gap-1"
                              title={
                                lang === 'en'
                                  ? 'Expand this block directly into its internal transistors & passives here'
                                  : 'Bu bloğu yerinde açarak içindeki transistör ve pasifleri şemaya yerleştir'
                              }
                            >
                              <Ungroup className="w-3 h-3 shrink-0" />
                              <span className="truncate">{lang === 'en' ? 'Flatten Here' : 'Yerinde Aç'}</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}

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
                  <div className="text-slate-400 text-[9.5px]">
                    {analysis.subcellCount > 0 ? 'BLOCKS' : 'R/C'}
                  </div>
                  <div
                    className={`font-bold text-sm ${
                      analysis.subcellCount > 0 ? 'text-violet-300' : 'text-pink-300'
                    }`}
                  >
                    {analysis.subcellCount > 0 ? analysis.subcellCount : analysis.passiveCount}
                  </div>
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
              analysis.ercWarnings.length === 0 && unpoweredIslandNames.length === 0
                ? 'bg-emerald-950/35 border-emerald-500/40'
                : 'bg-amber-950/35 border-amber-500/45'
            }`}
          >
            <div className="font-bold text-[11px] flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {analysis.ercWarnings.length === 0 && unpoweredIslandNames.length === 0 ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300 truncate">
                      {lang === 'en' ? 'ERC CLEAN — All Pins Connected' : 'ERC TEMİZ — Tüm Pinler Bağlı'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-amber-200 truncate">
                      ERC: {analysis.ercWarnings.length + (unpoweredIslandNames.length > 0 ? 1 : 0)}{' '}
                      {lang === 'en' ? 'Warning(s)' : 'Uyarı'}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowErcHelp((v) => !v)}
                data-testid="schematic-erc-help-btn"
                className={`p-0.5 rounded-full transition shrink-0 ${
                  showErcHelp
                    ? 'bg-sky-500 text-white'
                    : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
                }`}
                title={
                  lang === 'en'
                    ? 'What is ERC & why do these warnings appear?'
                    : 'ERC nedir ve bu uyarılar neden çıkar?'
                }
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            </div>
            {showErcHelp &&
              (() => {
                const gTxt = getGuideText(VERIFICATION_GUIDES.schematic_erc, lang);
                return (
                  <div className="p-2 rounded-lg bg-slate-950/95 border border-sky-500/45 text-[10px] space-y-1 text-slate-300 leading-relaxed">
                    <div className="font-bold text-sky-300">{gTxt.title}</div>
                    <div>
                      <b className="text-slate-100">
                        {lang === 'en' ? 'What: ' : 'Nedir: '}
                      </b>
                      {gTxt.what}
                    </div>
                    <div>
                      <b className="text-amber-300">
                        {lang === 'en' ? 'Why: ' : 'Neden: '}
                      </b>
                      {gTxt.why}
                    </div>
                    <div>
                      <b className="text-emerald-300">
                        {lang === 'en' ? 'Fix: ' : 'Çözüm: '}
                      </b>
                      {gTxt.fix}
                    </div>
                  </div>
                );
              })()}
            {unpoweredIslandNames.length > 0 && (
              <div className="text-[10.5px] leading-snug text-amber-200/95">
                •{' '}
                {lang === 'en'
                  ? `Unpowered floating island (${unpoweredIslandNames.slice(0, 4).join(', ')}${unpoweredIslandNames.length > 4 ? ` +${unpoweredIslandNames.length - 4}` : ''}): no DC path to VDD or GND yet.`
                  : `Beslemesiz yüzen ada (${unpoweredIslandNames.slice(0, 4).join(', ')}${unpoweredIslandNames.length > 4 ? ` +${unpoweredIslandNames.length - 4}` : ''}): VDD veya GND’ye DC yolu henüz bağlı değil.`}
              </div>
            )}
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

          {/* 4. Live SPICE Netlist (Hierarchical .subckt/X + Flat Toggle) */}
          <div className="flex-1 flex flex-col min-h-[116px] rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
            <div className="flex items-center justify-between gap-1 px-2.5 py-1.5 bg-slate-900/75 border-b border-slate-800 text-[10px] shrink-0">
              <span className="font-bold uppercase tracking-wider text-emerald-400 truncate">
                {lang === 'en' ? 'Live SPICE Netlist' : 'Canlı SPICE Netlist'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {analysis.hasHierarchy && (
                  <div className="inline-flex rounded-md bg-slate-950 border border-slate-800 p-0.5 text-[9px] font-mono">
                    <button
                      type="button"
                      data-testid="spice-mode-hier"
                      onClick={() => setSpiceViewMode('hier')}
                      className={`px-1.5 py-0.5 rounded font-bold transition cursor-pointer ${
                        spiceViewMode === 'hier'
                          ? 'bg-violet-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      .subckt
                    </button>
                    <button
                      type="button"
                      data-testid="spice-mode-flat"
                      onClick={() => setSpiceViewMode('flat')}
                      className={`px-1.5 py-0.5 rounded font-bold transition cursor-pointer ${
                        spiceViewMode === 'flat'
                          ? 'bg-emerald-700 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Flat
                    </button>
                  </div>
                )}
                <button
                  onClick={() => {
                    const textToCopy =
                      analysis.hasHierarchy && spiceViewMode === 'flat'
                        ? analysis.flatSpiceText
                        : analysis.spiceText;
                    navigator.clipboard?.writeText(textToCopy);
                    setCopiedSpice(true);
                    setTimeout(() => setCopiedSpice(false), 1800);
                  }}
                  className="text-sky-300 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  {copiedSpice ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedSpice ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <pre
              data-testid="live-spice-pre"
              className="flex-1 p-2.5 font-mono text-[10px] text-emerald-200 overflow-auto leading-relaxed select-text"
            >
              {analysis.hasHierarchy && spiceViewMode === 'flat'
                ? analysis.flatSpiceText
                : analysis.spiceText}
            </pre>
          </div>

          {/* 5. Push-to-Layout Actions (Always emits Top-Level Flattened Chip SPICE!) */}
          <div className="space-y-2 pt-1 border-t border-slate-800 shrink-0">
            {hasExistingLayout && (
              <button
                disabled={topAnalysis.deviceCount === 0}
                onClick={() => {
                  lastSyncedSpiceRef.current = topAnalysis.flatSpiceText;
                  onAppendSchematicDevices(topAnalysis.flatSpiceText, rootSheet.cellName);
                  onClose();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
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
              disabled={topAnalysis.deviceCount === 0}
              onClick={() => handleRequestFullLayoutPush(true)}
              className={`w-full py-2 px-3 rounded-xl disabled:opacity-40 font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                hasExistingLayout
                  ? 'bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-emerald-500/50 text-emerald-300'
                  : 'bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 text-white shadow-sm'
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
                disabled={topAnalysis.deviceCount === 0}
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
                disabled={topAnalysis.deviceCount === 0}
                onClick={() => {
                  lastSyncedSpiceRef.current = topAnalysis.flatSpiceText;
                  onSetGoldenLvsNetlist(topAnalysis.flatSpiceText);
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
                layoutDiff.passiveUpdates.length > 0 ||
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
                        if (layoutDiff.passiveUpdates.length > 0) {
                          parts.push(
                            lang === 'en'
                              ? `Update ${layoutDiff.passiveUpdates.length} R/C`
                              : `${layoutDiff.passiveUpdates.length} R/C`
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

              {hasHierarchicalLayoutSrefs && (
                <button
                  onClick={handleRebuildHierarchicalFromLayout}
                  data-testid="layout-sync-hierarchical-btn"
                  className="w-full py-2.5 px-3 rounded-xl bg-violet-600/25 hover:bg-violet-600/40 border border-violet-400/60 text-violet-100 font-bold flex items-center justify-center gap-2 transition"
                >
                  <Box className="w-4 h-4 shrink-0 text-violet-300" />
                  <span>
                    {lang === 'en'
                      ? 'Build Hierarchical Block Schematic (SREF → Enterable Blocks)'
                      : 'Hiyerarşik Blok Şeması Oluştur (SREF → Girilebilir Bloklar)'}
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
                    layoutDiff.passiveUpdates.length === 0 &&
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
                    ? `${topAnalysis.mosCount} MOSFET(s) and ${topAnalysis.passiveCount} R/C passive(s) in "${rootSheet.cellName}".`
                    : `"${rootSheet.cellName}" şemasında ${topAnalysis.mosCount} MOSFET ve ${topAnalysis.passiveCount} R/C eleman var.`}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2">
              <button
                onClick={() => {
                  lastSyncedSpiceRef.current = topAnalysis.flatSpiceText;
                  setShowSyncPrompt(false);
                  onAppendSchematicDevices(topAnalysis.flatSpiceText, rootSheet.cellName);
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
                    lastSyncedSpiceRef.current = topAnalysis.flatSpiceText;
                    setShowSyncPrompt(false);
                    onSetGoldenLvsNetlist(topAnalysis.flatSpiceText);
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

      {/* Create Subcell / Extract Selection into Hierarchical Block Modal */}
      {createSubcellModal && (() => {
        const previewPins =
          createSubcellModal.mode === 'sheet'
            ? inferSubcellPinsFromSchematic(comps, wires, liveSubcells)
            : [];
        return (
          <div
            data-testid="create-subcell-modal"
            className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setCreateSubcellModal(null);
            }}
          >
            <div className="w-full max-w-md bg-slate-900 border border-violet-500/60 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
              <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-violet-500/20 border border-violet-400/40 flex items-center justify-center shrink-0">
                    <PackagePlus className="w-4 h-4 text-violet-300" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white truncate">
                      {createSubcellModal.mode === 'sheet'
                        ? lang === 'en'
                          ? 'Save Sheet as Hierarchical Subcell'
                          : 'Şemayı Hiyerarşik Alt Hücre Yap'
                        : lang === 'en'
                        ? `Extract ${selectedCompIds.length} Selected Item(s) → Block`
                        : `${selectedCompIds.length} Seçili Elemanı Bloğa Dönüştür`}
                    </h3>
                    <p className="text-[10.5px] text-slate-400">
                      {lang === 'en'
                        ? 'Auto-generates a 20px-grid block symbol & .subckt definition.'
                        : '20px ızgaraya hizalı blok sembolü ve .subckt tanımı otomatik üretilir.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateSubcellModal(null)}
                  className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3">
                <label className="block space-y-1">
                  <span className="text-[10.5px] font-bold text-slate-300">
                    {lang === 'en' ? 'Subcell / Block Name (.subckt)' : 'Alt Hücre / Blok Adı (.subckt)'}
                  </span>
                  <input
                    type="text"
                    autoFocus
                    data-testid="create-subcell-name-input"
                    value={createSubcellModal.name}
                    onChange={(e) =>
                      setCreateSubcellModal((prev) =>
                        prev ? { ...prev, name: e.target.value.toUpperCase(), error: undefined } : null
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleConfirmCreateSubcell();
                    }}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-violet-400 rounded-lg px-3 py-2 font-mono text-xs font-bold text-violet-200 focus:outline-none"
                  />
                </label>

                <div className="space-y-1">
                  <span className="text-[10.5px] font-bold text-slate-300">
                    {lang === 'en' ? 'Block Symbol Style' : 'Blok Sembol Stili'}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'ic_block', label: 'IC Block' },
                        { id: 'inv', label: 'Inverter' },
                        { id: 'buf', label: 'Buffer' },
                        { id: 'nand', label: 'NAND' },
                        { id: 'nor', label: 'NOR' },
                        { id: 'opamp', label: 'Op-Amp' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setCreateSubcellModal((prev) =>
                            prev ? { ...prev, symbolStyle: st.id } : null
                          )
                        }
                        className={`py-1.5 px-2 rounded-lg border font-bold text-[10.5px] transition ${
                          createSubcellModal.symbolStyle === st.id
                            ? 'bg-violet-600 border-violet-300 text-white shadow'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {createSubcellModal.mode === 'sheet' && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {lang === 'en'
                        ? `Auto-Detected External Pins (${previewPins.length})`
                        : `Otomatik Algılanan Dış Pinler (${previewPins.length})`}
                    </span>
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 flex flex-wrap gap-1 min-h-[34px]">
                      {previewPins.length > 0 ? (
                        previewPins.map((p) => (
                          <span
                            key={p.name}
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold border ${
                              p.side === 'top'
                                ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                                : p.side === 'bottom'
                                ? 'bg-blue-950/60 border-blue-500/40 text-blue-200'
                                : p.side === 'right'
                                ? 'bg-purple-950/60 border-purple-500/40 text-purple-200'
                                : 'bg-sky-950/60 border-sky-500/40 text-sky-200'
                            }`}
                          >
                            {p.name} ({p.side[0].toUpperCase()})
                          </span>
                        ))
                      ) : (
                        <span className="text-[10.5px] text-slate-500">
                          {lang === 'en'
                            ? 'Add Input/Output Ports or VDD/GND rails to expose pins.'
                            : 'Pin çıkarmak için Giriş/Çıkış Portu veya VDD/GND barası ekleyin.'}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {createSubcellModal.mode === 'sheet' && hierarchyStack.length === 0 && (
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-950/80 border border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="create-subcell-wrap-checkbox"
                      checked={createSubcellModal.wrapSheet}
                      onChange={(e) =>
                        setCreateSubcellModal((prev) =>
                          prev ? { ...prev, wrapSheet: e.target.checked } : null
                        )
                      }
                      className="rounded border-slate-600 bg-slate-900 text-violet-500"
                    />
                    <span className="text-[11px] text-slate-200">
                      {lang === 'en'
                        ? 'Replace current sheet with a single U1 block instance'
                        : 'Mevcut sayfayı tek bir U1 blok örneği ile değiştir'}
                    </span>
                  </label>
                )}

                {createSubcellModal.error && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 border border-rose-500/45 text-rose-200 text-[11px] font-semibold">
                    {createSubcellModal.error}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreateSubcellModal(null)}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition"
                  >
                    {lang === 'en' ? 'Cancel' : 'İptal'}
                  </button>
                  <button
                    type="button"
                    data-testid="create-subcell-confirm-btn"
                    onClick={handleConfirmCreateSubcell}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold shadow transition"
                  >
                    {lang === 'en' ? 'Create Subcell Block' : 'Alt Hücre Oluştur'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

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
