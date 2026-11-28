import { CadShape, FemScene, MaterialId, Point2D } from '../types/fem';

export interface Segment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  shapeId: string | null;
  hLocal?: number;
}

export function getShapeBounds(s: CadShape): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  if (s.kind === 'rect') {
    const x = s.x ?? 0;
    const y = s.y ?? 0;
    const w = s.w ?? 1;
    const h = s.h ?? 1;
    return {
      minX: Math.min(x, x + w),
      maxX: Math.max(x, x + w),
      minY: Math.min(y, y + h),
      maxY: Math.max(y, y + h),
    };
  }
  if (s.kind === 'circle') {
    const cx = s.cx ?? 0;
    const cy = s.cy ?? 0;
    const r = Math.abs(s.r ?? 1);
    return { minX: cx - r, minY: cy - r, maxX: cx + r, maxY: cy + r };
  }
  const pts = s.points ?? [];
  if (pts.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function isPointInPolygon(pts: Point2D[], x: number, y: number, eps = 1e-9): boolean {
  const n = pts.length;
  if (n < 3) return false;
  // Check exact edge proximity first
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    if (distPointToSegment(x, y, a.x, a.y, b.x, b.y) <= eps) {
      return true;
    }
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-30) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-24) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function isPointInShape(s: CadShape, x: number, y: number, eps = 1e-7): boolean {
  if (s.kind === 'rect') {
    const b = getShapeBounds(s);
    return x >= b.minX - eps && x <= b.maxX + eps && y >= b.minY - eps && y <= b.maxY + eps;
  }
  if (s.kind === 'circle') {
    const cx = s.cx ?? 0;
    const cy = s.cy ?? 0;
    const r = Math.abs(s.r ?? 0);
    return Math.hypot(x - cx, y - cy) <= r + eps;
  }
  return isPointInPolygon(s.points ?? [], x, y, eps);
}

/** Strict interior check (for holes so boundary vertices remain valid) */
export function isPointStrictlyInShape(s: CadShape, x: number, y: number, eps = 1e-6): boolean {
  if (s.kind === 'rect') {
    const b = getShapeBounds(s);
    return x > b.minX + eps && x < b.maxX - eps && y > b.minY + eps && y < b.maxY - eps;
  }
  if (s.kind === 'circle') {
    const cx = s.cx ?? 0;
    const cy = s.cy ?? 0;
    const r = Math.abs(s.r ?? 0);
    return Math.hypot(x - cx, y - cy) < r - eps;
  }
  const pts = s.points ?? [];
  if (pts.length < 3) return false;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (distPointToSegment(x, y, a.x, a.y, b.x, b.y) <= eps) {
      return false;
    }
  }
  return isPointInPolygon(pts, x, y, 0);
}

export function distToShapeBoundary(s: CadShape, x: number, y: number): number {
  if (s.kind === 'rect') {
    const b = getShapeBounds(s);
    const d1 = distPointToSegment(x, y, b.minX, b.minY, b.maxX, b.minY);
    const d2 = distPointToSegment(x, y, b.maxX, b.minY, b.maxX, b.maxY);
    const d3 = distPointToSegment(x, y, b.maxX, b.maxY, b.minX, b.maxY);
    const d4 = distPointToSegment(x, y, b.minX, b.maxY, b.minX, b.minY);
    return Math.min(d1, d2, d3, d4);
  }
  if (s.kind === 'circle') {
    const cx = s.cx ?? 0;
    const cy = s.cy ?? 0;
    const r = Math.abs(s.r ?? 0);
    return Math.abs(Math.hypot(x - cx, y - cy) - r);
  }
  const pts = s.points ?? [];
  if (pts.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = distPointToSegment(x, y, a.x, a.y, b.x, b.y);
    if (d < best) best = d;
  }
  return best;
}

export function getShapeBoundarySegments(s: CadShape, hGlobal: number): Segment2D[] {
  const hLocal = s.meshSize ? Math.min(hGlobal, s.meshSize) : hGlobal;
  if (s.kind === 'rect') {
    const b = getShapeBounds(s);
    return [
      { x1: b.minX, y1: b.minY, x2: b.maxX, y2: b.minY, shapeId: s.id, hLocal },
      { x1: b.maxX, y1: b.minY, x2: b.maxX, y2: b.maxY, shapeId: s.id, hLocal },
      { x1: b.maxX, y1: b.maxY, x2: b.minX, y2: b.maxY, shapeId: s.id, hLocal },
      { x1: b.minX, y1: b.maxY, x2: b.minX, y2: b.minY, shapeId: s.id, hLocal },
    ];
  }
  if (s.kind === 'circle') {
    const cx = s.cx ?? 0;
    const cy = s.cy ?? 0;
    const r = Math.abs(s.r ?? 1);
    const circ = 2 * Math.PI * r;
    const nSeg = Math.max(24, Math.min(96, Math.ceil(circ / Math.max(hLocal * 0.72, 1e-6))));
    const segs: Segment2D[] = [];
    for (let i = 0; i < nSeg; i++) {
      const a0 = (i / nSeg) * 2 * Math.PI;
      const a1 = ((i + 1) / nSeg) * 2 * Math.PI;
      segs.push({
        x1: cx + r * Math.cos(a0),
        y1: cy + r * Math.sin(a0),
        x2: cx + r * Math.cos(a1),
        y2: cy + r * Math.sin(a1),
        shapeId: s.id,
        hLocal,
      });
    }
    return segs;
  }
  const pts = s.points ?? [];
  const segs: Segment2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, shapeId: s.id, hLocal });
  }
  return segs;
}

export interface DomainEvalResult {
  inside: boolean;
  material: MaterialId;
  shapeId: string | null;
}

/**
 * Evaluates whether a 2D point (in display units) belongs to the active FEM domain,
 * returning its top-most solid material and shape ID (respecting hole cutouts).
 */
export function evalDomainAtPoint(
  scene: FemScene,
  x: number,
  y: number,
  boundaryEps = 1e-7
): DomainEvalResult {
  // Check outer box bounds
  if (
    x < -boundaryEps ||
    x > scene.width + boundaryEps ||
    y < -boundaryEps ||
    y > scene.height + boundaryEps
  ) {
    return { inside: false, material: scene.backgroundMaterial, shapeId: null };
  }

  let inside = scene.domainMode === 'full_box';
  let material: MaterialId = scene.backgroundMaterial;
  let shapeId: string | null = null;

  for (const s of scene.shapes) {
    if (s.role === 'bc_zone') continue;
    if (s.role === 'solid') {
      if (isPointInShape(s, x, y, boundaryEps)) {
        inside = true;
        material = s.material;
        shapeId = s.id;
      }
    } else if (s.role === 'hole') {
      if (isPointStrictlyInShape(s, x, y, boundaryEps)) {
        inside = false;
        shapeId = null;
      }
    }
  }

  return { inside, material, shapeId };
}

/**
 * Computes exact intersection point between two closed segments if they strictly cross
 * (returns null for parallel/collinear or endpoint-only touches).
 */
export function segmentIntersection(
  a: Segment2D,
  b: Segment2D
): { x: number; y: number; ta: number; tb: number } | null {
  const rx = a.x2 - a.x1;
  const ry = a.y2 - a.y1;
  const sx = b.x2 - b.x1;
  const sy = b.y2 - b.y1;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const qpx = b.x1 - a.x1;
  const qpy = b.y1 - a.y1;
  const ta = (qpx * sy - qpy * sx) / denom;
  const tb = (qpx * ry - qpy * rx) / denom;
  if (ta > 1e-5 && ta < 1 - 1e-5 && tb > 1e-5 && tb < 1 - 1e-5) {
    return { x: a.x1 + ta * rx, y: a.y1 + ta * ry, ta, tb };
  }
  return null;
}

export function getActiveBoundingBox(scene: FemScene): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  if (scene.domainMode === 'full_box') {
    return { minX: 0, minY: 0, maxX: scene.width, maxY: scene.height };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const s of scene.shapes) {
    if (s.role !== 'solid') continue;
    const b = getShapeBounds(s);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
    found = true;
  }
  if (!found) {
    return { minX: 0, minY: 0, maxX: scene.width, maxY: scene.height };
  }
  return {
    minX: Math.max(0, minX),
    minY: Math.max(0, minY),
    maxX: Math.min(scene.width, maxX),
    maxY: Math.min(scene.height, maxY),
  };
}
