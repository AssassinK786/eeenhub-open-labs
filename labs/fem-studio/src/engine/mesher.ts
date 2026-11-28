import {
  ElementOrder,
  FemMesh,
  FemScene,
  MaterialId,
  MeshDensity,
  Point2D,
  UNIT_TO_METERS,
} from '../types/fem';
import {
  distToShapeBoundary,
  evalDomainAtPoint,
  getActiveBoundingBox,
  getShapeBoundarySegments,
  isPointInShape,
  Segment2D,
  segmentIntersection,
} from './geometry';

interface SeedPoint {
  x: number;
  y: number;
  pinned: boolean;
}

interface RawTri {
  a: number;
  b: number;
  c: number;
  ccx: number;
  ccy: number;
  ccr2: number;
}

function computeCircumcircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): { ccx: number; ccy: number; ccr2: number } {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-22) {
    return { ccx: (ax + bx + cx) / 3, ccy: (ay + by + cy) / 3, ccr2: Infinity };
  }
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const dx = ax - ux;
  const dy = ay - uy;
  return { ccx: ux, ccy: uy, ccr2: dx * dx + dy * dy };
}

function makeRawTri(a: number, b: number, c: number, px: number[], py: number[]): RawTri {
  // Ensure CCW orientation
  const cross = (px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]);
  const i = a;
  let j = b;
  let k = c;
  if (cross < 0) {
    j = c;
    k = b;
  }
  const cc = computeCircumcircle(px[i], py[i], px[j], py[j], px[k], py[k]);
  return { a: i, b: j, c: k, ...cc };
}

/**
 * Exact 2D Bowyer-Watson Delaunay triangulation of a point cloud.
 */
function bowyerWatson(px: number[], py: number[]): Array<[number, number, number]> {
  const n = px.length;
  if (n < 3) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (px[i] < minX) minX = px[i];
    if (py[i] < minY) minY = py[i];
    if (px[i] > maxX) maxX = px[i];
    if (py[i] > maxY) maxY = py[i];
  }
  const dx = Math.max(maxX - minX, 1e-6);
  const dy = Math.max(maxY - minY, 1e-6);
  const deltaMax = Math.max(dx, dy);
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  // Append 3 super-triangle vertices
  const s0 = n;
  const s1 = n + 1;
  const s2 = n + 2;
  px.push(midX - 20 * deltaMax, midX, midX + 20 * deltaMax);
  py.push(midY - 5 * deltaMax, midY + 25 * deltaMax, midY - 5 * deltaMax);

  let tris: RawTri[] = [makeRawTri(s0, s1, s2, px, py)];

  // Insert points in deterministic x-sorted order (better cache locality & numerical stability)
  const order = Array.from({ length: n }, (_, i) => i);
  order.sort((u, v) => (px[u] !== px[v] ? px[u] - px[v] : py[u] - py[v]));

  const epsScale = deltaMax * deltaMax * 1e-11;

  for (let idx = 0; idx < n; idx++) {
    const p = order[idx];
    const x = px[p];
    const y = py[p];

    const bad: RawTri[] = [];
    const good: RawTri[] = [];

    for (let t = 0; t < tris.length; t++) {
      const tri = tris[t];
      const ddx = x - tri.ccx;
      const ddy = y - tri.ccy;
      if (ddx * ddx + ddy * ddy <= tri.ccr2 + epsScale) {
        bad.push(tri);
      } else {
        good.push(tri);
      }
    }

    // Count undirected edges of bad triangles; boundary of cavity has count === 1
    const edgeMap = new Map<string, { u: number; v: number; count: number }>();
    const addEdge = (u: number, v: number) => {
      const key = u < v ? `${u}_${v}` : `${v}_${u}`;
      const existing = edgeMap.get(key);
      if (existing) {
        existing.count++;
      } else {
        edgeMap.set(key, { u, v, count: 1 });
      }
    };

    for (let b = 0; b < bad.length; b++) {
      const tri = bad[b];
      addEdge(tri.a, tri.b);
      addEdge(tri.b, tri.c);
      addEdge(tri.c, tri.a);
    }

    for (const e of edgeMap.values()) {
      if (e.count === 1) {
        // Avoid collinear zero-area triangles
        const area2 = Math.abs(
          (px[e.v] - px[e.u]) * (y - py[e.u]) - (py[e.v] - py[e.u]) * (x - px[e.u])
        );
        if (area2 > 1e-14 * deltaMax * deltaMax) {
          good.push(makeRawTri(e.u, e.v, p, px, py));
        }
      }
    }

    tris = good;
  }

  // Remove super-triangle vertices and connected triangles
  px.length = n;
  py.length = n;

  const result: Array<[number, number, number]> = [];
  for (let t = 0; t < tris.length; t++) {
    const tri = tris[t];
    if (tri.a >= n || tri.b >= n || tri.c >= n) continue;
    result.push([tri.a, tri.b, tri.c]);
  }
  return result;
}

/**
 * Recovers missing short CAD boundary segments by performing exact Lawson diagonal flips
 * whenever a segment (u, v) is crossed by a single diagonal edge (p, q).
 */
function recoverConstrainedEdges(
  tris: Array<[number, number, number]>,
  px: number[],
  py: number[],
  constrainedEdges: Array<[number, number]>
): void {
  if (constrainedEdges.length === 0 || tris.length === 0) return;

  const edgeKey = (u: number, v: number) => (u < v ? `${u}_${v}` : `${v}_${u}`);

  const buildEdgeToTris = () => {
    const map = new Map<string, number[]>();
    for (let t = 0; t < tris.length; t++) {
      const [a, b, c] = tris[t];
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const k = edgeKey(u, v);
        let list = map.get(k);
        if (!list) {
          list = [];
          map.set(k, list);
        }
        list.push(t);
      }
    }
    return map;
  };

  let edgeToTris = buildEdgeToTris();

  const segmentsStrictlyCross = (u1: number, v1: number, u2: number, v2: number) => {
    if (u1 === u2 || u1 === v2 || v1 === u2 || v1 === v2) return false;
    const ccw = (i: number, j: number, k: number) =>
      (px[j] - px[i]) * (py[k] - py[i]) - (py[j] - py[i]) * (px[k] - px[i]);
    const d1 = ccw(u1, v1, u2);
    const d2 = ccw(u1, v1, v2);
    const d3 = ccw(u2, v2, u1);
    const d4 = ccw(u2, v2, v1);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };

  const oppositeVertex = (tri: [number, number, number], u: number, v: number): number => {
    if (tri[0] !== u && tri[0] !== v) return tri[0];
    if (tri[1] !== u && tri[1] !== v) return tri[1];
    return tri[2];
  };

  let flippedAny = false;
  for (let pass = 0; pass < 3; pass++) {
    flippedAny = false;
    for (const [cu, cv] of constrainedEdges) {
      if (cu === cv) continue;
      if (edgeToTris.has(edgeKey(cu, cv))) continue;

      // Search for an interior edge that crosses (cu, cv) whose quad is strictly convex
      for (const [k, tList] of edgeToTris.entries()) {
        if (tList.length !== 2) continue;
        const [t1, t2] = tList;
        const [e1Str, e2Str] = k.split('_');
        const p = Number(e1Str);
        const q = Number(e2Str);
        if (!segmentsStrictlyCross(cu, cv, p, q)) continue;

        const o1 = oppositeVertex(tris[t1], p, q);
        const o2 = oppositeVertex(tris[t2], p, q);
        // Verify strict convexity of quad (p, o1, q, o2)
        if (!segmentsStrictlyCross(o1, o2, p, q)) continue;

        // Flip diagonal (p, q) -> (o1, o2) ensuring CCW orientation
        const orient = (a: number, b: number, c: number): [number, number, number] => {
          const area2 = (px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]);
          return area2 >= 0 ? [a, b, c] : [a, c, b];
        };
        tris[t1] = orient(o1, o2, p);
        tris[t2] = orient(o2, o1, q);
        edgeToTris = buildEdgeToTris();
        flippedAny = true;
        break;
      }
    }
    if (!flippedAny) break;
  }
}

export interface MeshOptions {
  density: MeshDensity;
  order: ElementOrder;
  extraSeedPoints?: Point2D[];
  refinementLevel?: number;
  onProgress?: (pct: number, en: string, tr: string) => void;
}

const DENSITY_DIVS: Record<MeshDensity, number> = {
  coarse: 12,
  medium: 19,
  fine: 28,
  ultra: 38,
};

/**
 * Generates a boundary-conforming unstructured Delaunay triangular mesh (P1 or P2)
 * for any 2D CAD scene with holes, multi-material interfaces, and optional adaptive seeds.
 */
export function generateMesh(scene: FemScene, options: MeshOptions): FemMesh {
  const t0 = performance.now();
  options.onProgress?.(6, 'Sampling CAD boundaries & interfaces...', 'CAD sınırları ve arayüzler örnekleniyor...');
  const unitScale = UNIT_TO_METERS[scene.unit];
  const bbox = getActiveBoundingBox(scene);
  const spanX = Math.max(bbox.maxX - bbox.minX, 1e-6);
  const spanY = Math.max(bbox.maxY - bbox.minY, 1e-6);
  const diag = Math.hypot(spanX, spanY);

  // Target base element size h0 balanced between min & max span (handles slender beams nicely!)
  const divs = DENSITY_DIVS[options.density];
  const aspect = Math.max(spanX, spanY) / Math.max(Math.min(spanX, spanY), 1e-6);
  let h0: number;
  if (aspect > 3.5) {
    // Slender geometry (e.g. cantilever beam 100×12): ensure at least 3-5 elements across thickness
    const minAcross = options.density === 'coarse' ? 3 : options.density === 'medium' ? 4 : options.density === 'fine' ? 6 : 8;
    h0 = Math.min(Math.min(spanX, spanY) / minAcross, Math.max(spanX, spanY) / (divs * 1.4));
  } else {
    h0 = Math.sqrt(spanX * spanY) / divs;
  }
  // Never let ultra-tiny h0 create > 2400 P1 nodes for crisp interactive browser speeds
  const approxNodes = (spanX * spanY) / (h0 * h0 * 0.866);
  const maxAllowedP1 = options.order === 'P2' ? 950 : 2100;
  if (approxNodes > maxAllowedP1) {
    h0 = Math.sqrt((spanX * spanY) / (maxAllowedP1 * 0.866));
  }

  // 1. Collect all CAD boundary segments
  const rawSegments: Segment2D[] = [];
  if (scene.domainMode === 'full_box') {
    rawSegments.push(
      { x1: 0, y1: 0, x2: scene.width, y2: 0, shapeId: null, hLocal: h0 },
      { x1: scene.width, y1: 0, x2: scene.width, y2: scene.height, shapeId: null, hLocal: h0 },
      { x1: scene.width, y1: scene.height, x2: 0, y2: scene.height, shapeId: null, hLocal: h0 },
      { x1: 0, y1: scene.height, x2: 0, y2: 0, shapeId: null, hLocal: h0 }
    );
  }

  for (const s of scene.shapes) {
    if (s.role === 'bc_zone') continue;
    const segs = getShapeBoundarySegments(s, h0);
    for (const seg of segs) {
      // Clip segment endpoints softly to domain box
      const x1 = Math.max(0, Math.min(scene.width, seg.x1));
      const y1 = Math.max(0, Math.min(scene.height, seg.y1));
      const x2 = Math.max(0, Math.min(scene.width, seg.x2));
      const y2 = Math.max(0, Math.min(scene.height, seg.y2));
      if (Math.hypot(x2 - x1, y2 - y1) > 1e-7 * diag) {
        rawSegments.push({ ...seg, x1, y1, x2, y2 });
      }
    }
  }

  // 2. Split intersecting boundary segments so interfaces & overlapping solids conform cleanly
  const splitParams: number[][] = rawSegments.map(() => [0, 1]);
  for (let i = 0; i < rawSegments.length; i++) {
    for (let j = i + 1; j < rawSegments.length; j++) {
      const hit = segmentIntersection(rawSegments[i], rawSegments[j]);
      if (hit) {
        splitParams[i].push(hit.ta);
        splitParams[j].push(hit.tb);
      }
    }
  }

  // Also check if endpoints of any segment lie strictly on another segment (T-junctions!)
  const tEps = 1e-5 * diag;
  const projectOntoSeg = (px: number, py: number, s: Segment2D): number | null => {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-18) return null;
    const t = ((px - s.x1) * dx + (py - s.y1) * dy) / len2;
    if (t <= 1e-4 || t >= 1 - 1e-4) return null;
    const dist = Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
    return dist <= tEps ? t : null;
  };
  for (let i = 0; i < rawSegments.length; i++) {
    const si = rawSegments[i];
    for (let j = 0; j < rawSegments.length; j++) {
      if (i === j) continue;
      const sj = rawSegments[j];
      const t1 = projectOntoSeg(si.x1, si.y1, sj);
      if (t1 !== null) splitParams[j].push(t1);
      const t2 = projectOntoSeg(si.x2, si.y2, sj);
      if (t2 !== null) splitParams[j].push(t2);
    }
  }

  // 3. Deduplicated point pool with coarse-radius clearance grid (O(1) lookup for any merge distance)
  const mergeTol = 1e-4 * h0;
  const seeds: SeedPoint[] = [];
  const clearCell = Math.max(h0 * 0.5, 1e-6);
  const clearGrid = new Map<string, number[]>();

  const registerClearance = (idx: number) => {
    const gx = Math.floor(seeds[idx].x / clearCell);
    const gy = Math.floor(seeds[idx].y / clearCell);
    const key = `${gx}_${gy}`;
    let b = clearGrid.get(key);
    if (!b) {
      b = [];
      clearGrid.set(key, b);
    }
    b.push(idx);
  };

  const findNearestWithin = (x: number, y: number, radius: number): number => {
    const gx = Math.floor(x / clearCell);
    const gy = Math.floor(y / clearCell);
    const rad = Math.max(1, Math.ceil(radius / clearCell));
    let bestIdx = -1;
    let bestDist2 = radius * radius;
    for (let ox = -rad; ox <= rad; ox++) {
      for (let oy = -rad; oy <= rad; oy++) {
        const b = clearGrid.get(`${gx + ox}_${gy + oy}`);
        if (!b) continue;
        for (let k = 0; k < b.length; k++) {
          const idx = b[k];
          const sp = seeds[idx];
          const ddx = sp.x - x;
          const ddy = sp.y - y;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 <= bestDist2) {
            bestDist2 = d2;
            bestIdx = idx;
          }
        }
      }
    }
    return bestIdx;
  };

  const isTooCloseToExisting = (x: number, y: number, minDist: number): boolean =>
    findNearestWithin(x, y, minDist) !== -1;

  const addPoint = (x: number, y: number, pinned: boolean, tolOverride?: number): number => {
    const tol = tolOverride ?? mergeTol;
    const hit = findNearestWithin(x, y, tol);
    if (hit !== -1) {
      if (pinned) seeds[hit].pinned = true;
      return hit;
    }
    const idx = seeds.length;
    seeds.push({ x, y, pinned });
    registerClearance(idx);
    return idx;
  };

  // Sample all split boundary segments & record constrained sub-edges
  // Process finer segments first so overlapping collinear edges reuse the finer sampling cleanly!
  const segOrder = Array.from({ length: rawSegments.length }, (_, i) => i).sort(
    (a, b) => (rawSegments[a].hLocal ?? h0) - (rawSegments[b].hLocal ?? h0)
  );
  const constrainedEdges: Array<[number, number]> = [];
  const holeShapes = scene.shapes.filter((s) => s.role === 'hole');

  const isInsideAnyHoleStrictly = (x: number, y: number) => {
    for (const h of holeShapes) {
      const evalRes = evalDomainAtPoint(scene, x, y, 1e-6 * diag);
      if (!evalRes.inside && isPointInShape(h, x, y, -1e-5 * diag)) return true;
    }
    return false;
  };

  for (const i of segOrder) {
    const seg = rawSegments[i];
    const ts = splitParams[i].sort((a, b) => a - b);
    const uniqueTs: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniqueTs[uniqueTs.length - 1] > 1e-4) {
        uniqueTs.push(ts[k]);
      }
    }
    const hSeg = Math.min(h0, seg.hLocal ?? h0);
    for (let k = 0; k < uniqueTs.length - 1; k++) {
      const tA = uniqueTs[k];
      const tB = uniqueTs[k + 1];
      const ax = seg.x1 + tA * (seg.x2 - seg.x1);
      const ay = seg.y1 + tA * (seg.y2 - seg.y1);
      const bx = seg.x1 + tB * (seg.x2 - seg.x1);
      const by = seg.y1 + tB * (seg.y2 - seg.y1);
      const mx = 0.5 * (ax + bx);
      const my = 0.5 * (ay + by);
      if (isInsideAnyHoleStrictly(mx, my)) continue;

      const subLen = Math.hypot(bx - ax, by - ay);
      const nSub = Math.max(1, Math.round(subLen / hSeg));
      const interiorSnapTol = Math.min(hSeg * 0.35, (subLen / nSub) * 0.35);
      let prevIdx = addPoint(ax, ay, true);
      for (let s = 1; s <= nSub; s++) {
        const f = s / nSub;
        const pxCur = ax + f * (bx - ax);
        const pyCur = ay + f * (by - ay);
        const currIdx = addPoint(pxCur, pyCur, true, s < nSub ? interiorSnapTol : mergeTol);
        if (currIdx !== prevIdx) {
          constrainedEdges.push([prevIdx, currIdx]);
        }
        prevIdx = currIdx;
      }
    }
  }

  // 4. Add adaptive extra seed points (from Zienkiewicz-Zhu error indicator)
  if (options.extraSeedPoints && options.extraSeedPoints.length > 0) {
    for (const pt of options.extraSeedPoints) {
      const ev = evalDomainAtPoint(scene, pt.x, pt.y, 1e-7 * diag);
      if (ev.inside && !isTooCloseToExisting(pt.x, pt.y, h0 * 0.22)) {
        const idx = seeds.length;
        seeds.push({ x: pt.x, y: pt.y, pinned: false });
        registerClearance(idx);
      }
    }
  }

  // 5. Seed interior equilateral-triangle hexagonal lattice with local refinement near holes/small features
  const fineFeatures = scene.shapes.filter(
    (s) => s.role === 'hole' || (s.role === 'solid' && s.meshSize && s.meshSize < h0 * 0.85)
  );
  const localHAt = (x: number, y: number): number => {
    let h = h0;
    for (const f of fineFeatures) {
      const d = distToShapeBoundary(f, x, y);
      const target = f.meshSize ?? h0 * 0.55;
      const influence = Math.max(h0 * 2.5, (f.r ?? h0) * 2.2);
      if (d < influence) {
        const blend = target + ((h0 - target) * d) / influence;
        if (blend < h) h = blend;
      }
    }
    return Math.max(h, h0 * 0.35);
  };

  // Pass A: Fine local ring around holes / refined shapes
  if (fineFeatures.length > 0) {
    const hFine = h0 * 0.52;
    const dyFine = hFine * 0.8660254;
    let row = 0;
    for (let y = bbox.minY + dyFine * 0.5; y < bbox.maxY; y += dyFine, row++) {
      const xOff = row % 2 === 1 ? hFine * 0.5 : 0;
      for (let x = bbox.minX + xOff; x < bbox.maxX; x += hFine) {
        const hl = localHAt(x, y);
        if (hl >= h0 * 0.85) continue;
        const ev = evalDomainAtPoint(scene, x, y, 0);
        if (!ev.inside) continue;
        if (!isTooCloseToExisting(x, y, hl * 0.62)) {
          const idx = seeds.length;
          seeds.push({ x, y, pinned: false });
          registerClearance(idx);
        }
      }
    }
  }

  // Pass B: Uniform background equilateral lattice
  const dyStep = h0 * 0.8660254;
  let rowIdx = 0;
  for (let y = bbox.minY + dyStep * 0.45; y < bbox.maxY - dyStep * 0.1; y += dyStep, rowIdx++) {
    const xOff = rowIdx % 2 === 1 ? h0 * 0.5 : 0;
    for (let x = bbox.minX + xOff + h0 * 0.2; x < bbox.maxX - h0 * 0.1; x += h0) {
      const ev = evalDomainAtPoint(scene, x, y, 0);
      if (!ev.inside) continue;
      const hl = localHAt(x, y);
      if (!isTooCloseToExisting(x, y, hl * 0.60)) {
        const idx = seeds.length;
        seeds.push({ x, y, pinned: false });
        registerClearance(idx);
      }
    }
  }

  // 6. Run Bowyer-Watson Delaunay Triangulation
  options.onProgress?.(20, 'Bowyer–Watson Delaunay triangulation...', 'Bowyer–Watson Delaunay üçgenleme...');
  const px = seeds.map((s) => s.x);
  const py = seeds.map((s) => s.y);
  const rawTris = bowyerWatson(px, py);

  // 7. Recover any flipped constrained CAD boundary segments
  options.onProgress?.(32, 'Recovering boundaries & Laplacian smoothing...', 'Sınır kurtarma ve Laplacian yumuşatma...');
  recoverConstrainedEdges(rawTris, px, py, constrainedEdges);

  // 8. Filter triangles strictly inside the active domain & assign material
  const keptTris: Array<[number, number, number]> = [];
  const keptMats: MaterialId[] = [];
  const keptShapeIds: (string | null)[] = [];
  const minAreaTol = 1e-10 * spanX * spanY;

  for (let t = 0; t < rawTris.length; t++) {
    const [a, b, c] = rawTris[t];
    const area = 0.5 * ((px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]));
    if (area <= minAreaTol) continue;

    const cx = (px[a] + px[b] + px[c]) / 3;
    const cy = (py[a] + py[b] + py[c]) / 3;
    const ev = evalDomainAtPoint(scene, cx, cy, 1e-7 * diag);
    if (!ev.inside) continue;

    // Extra guard against skinny triangles bridging across thin circular holes
    if (holeShapes.length > 0) {
      const m01x = 0.5 * (px[a] + px[b]);
      const m01y = 0.5 * (py[a] + py[b]);
      const m12x = 0.5 * (px[b] + px[c]);
      const m12y = 0.5 * (py[b] + py[c]);
      const m20x = 0.5 * (px[c] + px[a]);
      const m20y = 0.5 * (py[c] + py[a]);
      if (
        !evalDomainAtPoint(scene, m01x, m01y, 1e-5 * diag).inside ||
        !evalDomainAtPoint(scene, m12x, m12y, 1e-5 * diag).inside ||
        !evalDomainAtPoint(scene, m20x, m20y, 1e-5 * diag).inside
      ) {
        continue;
      }
    }

    keptTris.push([a, b, c]);
    keptMats.push(ev.material);
    keptShapeIds.push(ev.shapeId);
  }

  // 9. Compact active corner nodes
  const oldToNew = new Int32Array(seeds.length).fill(-1);
  const cornerX: number[] = [];
  const cornerY: number[] = [];
  const cornerPinned: boolean[] = [];

  for (let t = 0; t < keptTris.length; t++) {
    const tri = keptTris[t];
    for (let k = 0; k < 3; k++) {
      const oldIdx = tri[k];
      if (oldToNew[oldIdx] === -1) {
        oldToNew[oldIdx] = cornerX.length;
        cornerX.push(seeds[oldIdx].x);
        cornerY.push(seeds[oldIdx].y);
        cornerPinned.push(seeds[oldIdx].pinned);
      }
      tri[k] = oldToNew[oldIdx];
    }
  }

  const numCornerNodes = cornerX.length;
  const numTris = keptTris.length;

  // Identify boundary edges & interface nodes so Laplacian smoothing never moves them
  const edgeCount = new Map<string, { n0: number; n1: number; triIdx: number; count: number }>();
  const nodeShapes = Array.from({ length: numCornerNodes }, () => new Set<string>());
  const nodeNeighbors = Array.from({ length: numCornerNodes }, () => new Set<number>());
  const nodeTris = Array.from({ length: numCornerNodes }, () => [] as number[]);

  for (let t = 0; t < numTris; t++) {
    const [a, b, c] = keptTris[t];
    const sid = keptShapeIds[t] ?? '__bg__';
    nodeShapes[a].add(sid);
    nodeShapes[b].add(sid);
    nodeShapes[c].add(sid);
    nodeTris[a].push(t);
    nodeTris[b].push(t);
    nodeTris[c].push(t);
    nodeNeighbors[a].add(b);
    nodeNeighbors[a].add(c);
    nodeNeighbors[b].add(a);
    nodeNeighbors[b].add(c);
    nodeNeighbors[c].add(a);
    nodeNeighbors[c].add(b);

    const edges: [number, number][] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of edges) {
      const key = u < v ? `${u}_${v}` : `${v}_${u}`;
      const e = edgeCount.get(key);
      if (e) {
        e.count++;
      } else {
        edgeCount.set(key, { n0: u, n1: v, triIdx: t, count: 1 });
      }
    }
  }

  for (const e of edgeCount.values()) {
    if (e.count === 1) {
      cornerPinned[e.n0] = true;
      cornerPinned[e.n1] = true;
    }
  }
  for (let i = 0; i < numCornerNodes; i++) {
    if (nodeShapes[i].size > 1) cornerPinned[i] = true;
  }

  // 10. Safe Laplacian Smoothing (5 passes) — preserves strict positive area & improves min angle
  for (let pass = 0; pass < 5; pass++) {
    for (let i = 0; i < numCornerNodes; i++) {
      if (cornerPinned[i]) continue;
      const nbrs = nodeNeighbors[i];
      if (nbrs.size < 3) continue;
      let sx = 0;
      let sy = 0;
      for (const nb of nbrs) {
        sx += cornerX[nb];
        sy += cornerY[nb];
      }
      const nx = cornerX[i] * 0.35 + (sx / nbrs.size) * 0.65;
      const ny = cornerY[i] * 0.35 + (sy / nbrs.size) * 0.65;

      // Verify no adjacent triangle flips or collapses
      const oldX = cornerX[i];
      const oldY = cornerY[i];
      cornerX[i] = nx;
      cornerY[i] = ny;
      let ok = true;
      for (const t of nodeTris[i]) {
        const [a, b, c] = keptTris[t];
        const area =
          0.5 *
          ((cornerX[b] - cornerX[a]) * (cornerY[c] - cornerY[a]) -
            (cornerY[b] - cornerY[a]) * (cornerX[c] - cornerX[a]));
        if (area <= minAreaTol * 10) {
          ok = false;
          break;
        }
      }
      if (!ok) {
        cornerX[i] = oldX;
        cornerY[i] = oldY;
      }
    }
  }

  // 11. Convert to SI meters & optionally upgrade to P2 (6-node quadratic triangles)
  const triCorners = new Int32Array(numTris * 3);
  for (let t = 0; t < numTris; t++) {
    triCorners[t * 3] = keptTris[t][0];
    triCorners[t * 3 + 1] = keptTris[t][1];
    triCorners[t * 3 + 2] = keptTris[t][2];
  }

  let totalNodes = numCornerNodes;
  const allX: number[] = cornerX.map((v) => v * unitScale);
  const allY: number[] = cornerY.map((v) => v * unitScale);
  let triMidNodes = new Int32Array(0);
  const midMap = new Map<string, number>();

  if (options.order === 'P2') {
    triMidNodes = new Int32Array(numTris * 3);
    const getOrCreateMid = (u: number, v: number): number => {
      const key = u < v ? `${u}_${v}` : `${v}_${u}`;
      const existing = midMap.get(key);
      if (existing !== undefined) return existing;
      const id = totalNodes++;
      allX.push(0.5 * (allX[u] + allX[v]));
      allY.push(0.5 * (allY[u] + allY[v]));
      midMap.set(key, id);
      return id;
    };
    for (let t = 0; t < numTris; t++) {
      const a = triCorners[t * 3];
      const b = triCorners[t * 3 + 1];
      const c = triCorners[t * 3 + 2];
      triMidNodes[t * 3] = getOrCreateMid(a, b);
      triMidNodes[t * 3 + 1] = getOrCreateMid(b, c);
      triMidNodes[t * 3 + 2] = getOrCreateMid(c, a);
    }
  }

  const xArr = Float64Array.from(allX);
  const yArr = Float64Array.from(allY);

  // 12. Compute triangle areas & quality statistics
  const triArea = new Float64Array(numTris);
  let minAngleDeg = 180;
  let minQuality = 1;
  let sumQuality = 0;
  const FOUR_SQRT3 = 4 * Math.sqrt(3);

  for (let t = 0; t < numTris; t++) {
    const a = triCorners[t * 3];
    const b = triCorners[t * 3 + 1];
    const c = triCorners[t * 3 + 2];
    const x1 = xArr[a];
    const y1 = yArr[a];
    const x2 = xArr[b];
    const y2 = yArr[b];
    const x3 = xArr[c];
    const y3 = yArr[c];

    const area = 0.5 * ((x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1));
    triArea[t] = Math.abs(area);

    const l12 = Math.hypot(x2 - x1, y2 - y1);
    const l23 = Math.hypot(x3 - x2, y3 - y2);
    const l31 = Math.hypot(x1 - x3, y1 - y3);
    const q = (FOUR_SQRT3 * triArea[t]) / Math.max(l12 * l12 + l23 * l23 + l31 * l31, 1e-30);
    if (q < minQuality) minQuality = q;
    sumQuality += q;

    // Interior angles via law of cosines
    const ang = (la: number, lb: number, lc: number) => {
      const cosVal = Math.max(-1, Math.min(1, (la * la + lb * lb - lc * lc) / Math.max(2 * la * lb, 1e-30)));
      return (Math.acos(cosVal) * 180) / Math.PI;
    };
    const mAng = Math.min(ang(l12, l31, l23), ang(l12, l23, l31), ang(l23, l31, l12));
    if (mAng < minAngleDeg) minAngleDeg = mAng;
  }

  // 13. Extract exterior boundary edges with exact outward unit normals
  const boundaryEdges: FemMesh['boundaryEdges'] = [];
  for (const e of edgeCount.values()) {
    if (e.count !== 1) continue;
    const { n0, n1, triIdx } = e;
    const a = triCorners[triIdx * 3];
    const b = triCorners[triIdx * 3 + 1];
    const c = triCorners[triIdx * 3 + 2];
    const opp = a !== n0 && a !== n1 ? a : b !== n0 && b !== n1 ? b : c;

    const ex = xArr[n1] - xArr[n0];
    const ey = yArr[n1] - yArr[n0];
    const len = Math.hypot(ex, ey);
    if (len < 1e-18) continue;

    // Candidate outward normal (ey, -ex) / len; verify dot with (opp - n0) < 0
    let nx = ey / len;
    let ny = -ex / len;
    const toOppX = xArr[opp] - xArr[n0];
    const toOppY = yArr[opp] - yArr[n0];
    if (nx * toOppX + ny * toOppY > 0) {
      nx = -nx;
      ny = -ny;
    }

    const midKey = n0 < n1 ? `${n0}_${n1}` : `${n1}_${n0}`;
    boundaryEdges.push({
      n0,
      n1,
      mid: options.order === 'P2' ? midMap.get(midKey) : undefined,
      triIdx,
      nx,
      ny,
      lengthM: len,
    });
  }

  const meshTimeMs = performance.now() - t0;

  return {
    numCornerNodes,
    numNodes: totalNodes,
    x: xArr,
    y: yArr,
    unitScale,
    order: options.order,
    numTris,
    triCorners,
    triMidNodes,
    triArea,
    triMaterial: keptMats,
    triShapeId: keptShapeIds,
    boundaryEdges,
    stats: {
      numNodes: totalNodes,
      numCornerNodes,
      numTris,
      minAngleDeg: numTris > 0 ? minAngleDeg : 0,
      meanQuality: numTris > 0 ? sumQuality / numTris : 0,
      minQuality: numTris > 0 ? minQuality : 0,
      meshTimeMs,
      refinementLevel: options.refinementLevel ?? 0,
    },
  };
}

/**
 * Selects adaptive refinement seed points at centroids of the top high-error triangles
 * (Zienkiewicz-Zhu / Dörfler marking strategy).
 */
export function selectAdaptiveSeeds(
  mesh: FemMesh,
  elementError: Float64Array,
  fraction = 0.22
): Point2D[] {
  const n = mesh.numTris;
  if (n === 0 || elementError.length !== n) return [];

  const indices = Array.from({ length: n }, (_, i) => i);
  indices.sort((a, b) => elementError[b] - elementError[a]);

  const count = Math.max(8, Math.min(220, Math.ceil(n * fraction)));
  const invScale = 1 / mesh.unitScale;
  const pts: Point2D[] = [];

  for (let k = 0; k < count; k++) {
    const t = indices[k];
    if (elementError[t] <= 0) break;
    const a = mesh.triCorners[t * 3];
    const b = mesh.triCorners[t * 3 + 1];
    const c = mesh.triCorners[t * 3 + 2];
    const cx = ((mesh.x[a] + mesh.x[b] + mesh.x[c]) / 3) * invScale;
    const cy = ((mesh.y[a] + mesh.y[b] + mesh.y[c]) / 3) * invScale;
    pts.push({ x: cx, y: cy });
  }
  return pts;
}
