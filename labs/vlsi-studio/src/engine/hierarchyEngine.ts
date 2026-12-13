import {
  CellDefinition,
  CellInstance,
  EditContextFrame,
  LayoutBox,
  LayoutLabel,
  OrthoTransform,
  Rect,
  SubcircuitCell,
  SubcircuitLabelMode,
} from '../types/vlsi';
import { computeBoxesBounds, findAssociatedLabels, normalizeBoxCoords } from './layoutEditUtils';

const POWER_LABEL_NAMES = new Set(['VDD', 'VCC', 'GND', 'VSS', '0']);

export const IDENTITY_TRANSFORM: OrthoTransform = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  tx: 0,
  ty: 0,
};

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

/**
 * Builds the exact integer 2x2 orthogonal transform for a CellInstance tile (col, row).
 * Convention: mirror (flipX / flipY) -> clockwise rot90*90° -> translate (x + col*pitchX, y + row*pitchY).
 */
export function buildInstanceTransform(
  inst: CellInstance,
  col = 0,
  row = 0
): OrthoTransform {
  // Start with mirror
  let a = inst.flipX ? -1 : 1;
  let b = 0;
  let c = 0;
  let d = inst.flipY ? -1 : 1;

  // Apply clockwise 90° steps: (x, y) -> (y, -x) => [[0, 1], [-1, 0]] * M
  const rot = (((inst.rot90 ?? 0) % 4) + 4) % 4;
  for (let i = 0; i < rot; i++) {
    const na = c;
    const nb = d;
    const nc = -a;
    const nd = -b;
    a = na;
    b = nb;
    c = nc;
    d = nd;
  }

  const px = inst.pitchX ?? 0;
  const py = inst.pitchY ?? 0;

  return {
    a: a || 0,
    b: b || 0,
    c: c || 0,
    d: d || 0,
    tx: Math.round(inst.x + col * px) || 0,
    ty: Math.round(inst.y + row * py) || 0,
  };
}

/** Composes parentTransform ∘ childTransform (exact integer arithmetic). */
export function composeTransform(
  parent: OrthoTransform,
  child: OrthoTransform
): OrthoTransform {
  return {
    a: parent.a * child.a + parent.b * child.c,
    b: parent.a * child.b + parent.b * child.d,
    c: parent.c * child.a + parent.d * child.c,
    d: parent.c * child.b + parent.d * child.d,
    tx: parent.a * child.tx + parent.b * child.ty + parent.tx,
    ty: parent.c * child.tx + parent.d * child.ty + parent.ty,
  };
}

/** Exact inverse of an orthogonal transform (M^-1 = M^T). */
export function invertTransform(t: OrthoTransform): OrthoTransform {
  const a = t.a;
  const b = t.c;
  const c = t.b;
  const d = t.d;
  return {
    a,
    b,
    c,
    d,
    tx: -(a * t.tx + b * t.ty),
    ty: -(c * t.tx + d * t.ty),
  };
}

export function transformPoint(
  x: number,
  y: number,
  t: OrthoTransform
): { x: number; y: number } {
  return {
    x: t.a * x + t.b * y + t.tx,
    y: t.c * x + t.d * y + t.ty,
  };
}

export function transformRect(r: Rect, t: OrthoTransform): Rect {
  const p1 = transformPoint(r.x1, r.y1, t);
  const p2 = transformPoint(r.x2, r.y2, t);
  return {
    x1: Math.min(p1.x, p2.x),
    y1: Math.min(p1.y, p2.y),
    x2: Math.max(p1.x, p2.x),
    y2: Math.max(p1.y, p2.y),
  };
}

/**
 * Exact bijection from our OrthoTransform linear part to GDSII v6.0 STRANS (bit 15 = reflectXAxis: y -> -y)
 * and ANGLE (counter-clockwise degrees: 0, 90, 180, 270).
 */
export function decomposeTransformToGds(t: OrthoTransform): {
  reflectXAxis: boolean;
  ccwAngleDeg: 0 | 90 | 180 | 270;
} {
  const det = t.a * t.d - t.b * t.c;
  const reflectXAxis = det < 0;
  // Both R(theta) and R(theta)*diag(1,-1) have first column [cos(theta), sin(theta)] = [a, c]!
  let ccwAngleDeg: 0 | 90 | 180 | 270 = 0;
  if (t.a === 1 && t.c === 0) ccwAngleDeg = 0;
  else if (t.a === 0 && t.c === 1) ccwAngleDeg = 90;
  else if (t.a === -1 && t.c === 0) ccwAngleDeg = 180;
  else if (t.a === 0 && t.c === -1) ccwAngleDeg = 270;
  return { reflectXAxis, ccwAngleDeg };
}

/**
 * Exact inverse of decomposeTransformToGds: converts GDSII (reflectXAxis, ccwAngleDeg)
 * back to CellInstance orientation fields (flipX, flipY, rot90).
 */
export function gdsTransformToInstanceOrient(
  reflectXAxis: boolean,
  ccwAngleDeg: number
): { flipX: boolean; flipY: boolean; rot90: 0 | 1 | 2 | 3 } {
  const snapped = (((Math.round(ccwAngleDeg / 90) * 90) % 360) + 360) % 360;
  // Clockwise rot90 equivalent of CCW angle:
  // 0° CCW -> rot90=0, 90° CCW -> rot90=3, 180° CCW -> rot90=2, 270° CCW -> rot90=1
  const rotMap: Record<number, 0 | 1 | 2 | 3> = {
    0: 0,
    90: 3,
    180: 2,
    270: 1,
  };
  return {
    flipX: false,
    flipY: reflectXAxis,
    rot90: rotMap[snapped] ?? 0,
  };
}

/**
 * Applies a world-space orthogonal action ('rotate90' CW, 'flipX' horizontal mirror,
 * or 'flipY' vertical mirror) on top of an existing (flipX, flipY, rot90) orientation.
 * Exact D4 group composition — ensures 'H' (Flip Horizontal) ALWAYS flips horizontally
 * in world space even when rot90 is 1 (90°) or 3 (270°)!
 */
export function applyWorldOrthoAction(
  cur: { flipX?: boolean; flipY?: boolean; rot90?: 0 | 1 | 2 | 3 },
  action: 'rotate90' | 'flipX' | 'flipY'
): { flipX: boolean; flipY: boolean; rot90: 0 | 1 | 2 | 3 } {
  const curT = buildInstanceTransform({
    id: '',
    cellId: '',
    name: '',
    x: 0,
    y: 0,
    flipX: Boolean(cur.flipX),
    flipY: Boolean(cur.flipY),
    rot90: cur.rot90 ?? 0,
  });
  const worldOp: OrthoTransform =
    action === 'rotate90'
      ? { a: 0, b: 1, c: -1, d: 0, tx: 0, ty: 0 }
      : action === 'flipX'
      ? { a: -1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }
      : { a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 0 };
  const nextT = composeTransform(worldOp, curT);
  const gds = decomposeTransformToGds(nextT);
  return gdsTransformToInstanceOrient(gds.reflectXAxis, gds.ccwAngleDeg);
}

/** Computes the local bounding box of a CellDefinition (including nested child instances). */
export function computeCellLocalBounds(
  cell: CellDefinition,
  cellLibrary: Record<string, CellDefinition>,
  visited: Set<string> = new Set()
): Rect {
  if (visited.has(cell.id)) return { x1: 0, y1: 0, x2: 10, y2: 10 };
  const nextVisited = new Set(visited);
  nextVisited.add(cell.id);

  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;

  for (const b of cell.boxes) {
    const nb = normalizeBoxCoords(b);
    if (nb.x1 < x1) x1 = nb.x1;
    if (nb.y1 < y1) y1 = nb.y1;
    if (nb.x2 > x2) x2 = nb.x2;
    if (nb.y2 > y2) y2 = nb.y2;
  }

  for (const childInst of cell.instances || []) {
    const childMaster = cellLibrary[childInst.cellId];
    if (!childMaster || nextVisited.has(childMaster.id)) continue;
    const childLocal = computeCellLocalBounds(childMaster, cellLibrary, nextVisited);
    const cols = Math.max(1, childInst.cols ?? 1);
    const rows = Math.max(1, childInst.rows ?? 1);
    // Check 4 extreme array corners for O(1) exact array bbox
    const cornerPairs: Array<[number, number]> =
      cols === 1 && rows === 1
        ? [[0, 0]]
        : [
            [0, 0],
            [cols - 1, 0],
            [0, rows - 1],
            [cols - 1, rows - 1],
          ];
    for (const [col, row] of cornerPairs) {
      const tr = transformRect(childLocal, buildInstanceTransform(childInst, col, row));
      if (tr.x1 < x1) x1 = tr.x1;
      if (tr.y1 < y1) y1 = tr.y1;
      if (tr.x2 > x2) x2 = tr.x2;
      if (tr.y2 > y2) y2 = tr.y2;
    }
  }

  if (!Number.isFinite(x1)) {
    return { x1: 0, y1: 0, x2: 10, y2: 10 };
  }
  return { x1, y1, x2, y2 };
}

/** Computes the world bounding box of a single CellInstance (SREF or full AREF array) in its parent frame. */
export function computeInstanceBounds(
  inst: CellInstance,
  cellLibrary: Record<string, CellDefinition>
): Rect | null {
  const master = cellLibrary[inst.cellId];
  if (!master) return null;
  const local = computeCellLocalBounds(master, cellLibrary);
  const cols = Math.max(1, inst.cols ?? 1);
  const rows = Math.max(1, inst.rows ?? 1);
  const corners: Array<[number, number]> =
    cols === 1 && rows === 1
      ? [[0, 0]]
      : [
          [0, 0],
          [cols - 1, 0],
          [0, rows - 1],
          [cols - 1, rows - 1],
        ];
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const [col, row] of corners) {
    const tr = transformRect(local, buildInstanceTransform(inst, col, row));
    if (tr.x1 < x1) x1 = tr.x1;
    if (tr.y1 < y1) y1 = tr.y1;
    if (tr.x2 > x2) x2 = tr.x2;
    if (tr.y2 > y2) y2 = tr.y2;
  }
  return Number.isFinite(x1) ? { x1, y1, x2, y2 } : null;
}

/**
 * Given a click point inside an AREF instance, returns the closest (col, row) tile index
 * so Edit-in-Place opens cleanly on the exact array tile the user double-clicked!
 */
export function findClickedArrayTile(
  inst: CellInstance,
  clickPt: { x: number; y: number },
  cellLibrary: Record<string, CellDefinition>
): { col: number; row: number } {
  const cols = Math.max(1, inst.cols ?? 1);
  const rows = Math.max(1, inst.rows ?? 1);
  if (cols === 1 && rows === 1) return { col: 0, row: 0 };
  const master = cellLibrary[inst.cellId];
  if (!master) return { col: 0, row: 0 };
  const local = computeCellLocalBounds(master, cellLibrary);

  let bestCol = 0;
  let bestRow = 0;
  let bestDist = Infinity;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tb = transformRect(local, buildInstanceTransform(inst, c, r));
      if (
        clickPt.x >= tb.x1 &&
        clickPt.x <= tb.x2 &&
        clickPt.y >= tb.y1 &&
        clickPt.y <= tb.y2
      ) {
        return { col: c, row: r };
      }
      const cx = (tb.x1 + tb.x2) / 2;
      const cy = (tb.y1 + tb.y2) / 2;
      const d = Math.hypot(clickPt.x - cx, clickPt.y - cy);
      if (d < bestDist) {
        bestDist = d;
        bestCol = c;
        bestRow = r;
      }
    }
  }
  return { col: bestCol, row: bestRow };
}

export interface FlattenedHierarchyResult {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  totalInstancePlacements: number;
  uniqueMasterIds: string[];
}

/**
 * Recursively flattens top-level geometry + all SREF/AREF hierarchical CellInstances
 * into world-space boxes & labels for live extraction, DRC, LVS, SPICE, Simulation & 3D Silicon.
 * Top-level labels are emitted FIRST so top-level signal names naturally take precedence over
 * auto-prefixed child pins.
 */
export function flattenHierarchy(
  topBoxes: LayoutBox[],
  topLabels: LayoutLabel[],
  topInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  maxBoxes = 50000
): FlattenedHierarchyResult {
  if (topInstances.length === 0) {
    return {
      boxes: topBoxes,
      labels: topLabels,
      totalInstancePlacements: 0,
      uniqueMasterIds: [],
    };
  }

  const outBoxes: LayoutBox[] = [...topBoxes];
  const outLabels: LayoutLabel[] = [...topLabels];
  const uniqueMasters = new Set<string>();
  let totalPlacements = 0;

  const expandInstances = (
    instances: CellInstance[],
    parentT: OrthoTransform,
    pathPrefix: string,
    visited: Set<string>,
    depth: number
  ) => {
    if (depth > 16 || outBoxes.length >= maxBoxes) return;

    for (const inst of instances) {
      const master = cellLibrary[inst.cellId];
      if (!master || visited.has(master.id)) continue;
      uniqueMasters.add(master.id);

      const cols = Math.max(1, inst.cols ?? 1);
      const rows = Math.max(1, inst.rows ?? 1);
      const isArray = cols > 1 || rows > 1;
      const labelMode: SubcircuitLabelMode = inst.labelMode ?? 'prefix';
      const nextVisited = new Set(visited);
      nextVisited.add(master.id);

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (outBoxes.length >= maxBoxes) return;
          totalPlacements++;
          const tileTag = isArray ? `${inst.name}_${c}_${r}` : inst.name;
          const fullPath = pathPrefix ? `${pathPrefix}/${tileTag}` : tileTag;
          const tileT = composeTransform(parentT, buildInstanceTransform(inst, c, r));

          for (let bi = 0; bi < master.boxes.length; bi++) {
            if (outBoxes.length >= maxBoxes) break;
            const mb = master.boxes[bi];
            const tr = transformRect(mb, tileT);
            // Preserve leaf device token inside hierarchical groupName (e.g. "U1:MY_INV|MP1")
            // so LVS & Ratsnest match identical sibling subcell instances deterministically!
            const leafTok =
              mb.groupName && !mb.groupName.includes(':')
                ? mb.groupName.trim().split(/[\s([]+/)[0]
                : '';
            const hierGroupName = leafTok
              ? `${fullPath}:${master.name}|${leafTok}`
              : `${fullPath}:${master.name}`;
            outBoxes.push({
              id: `inst:${inst.id}:${c}:${r}:${bi}:${mb.id}`,
              layer: mb.layer,
              x1: tr.x1,
              y1: tr.y1,
              x2: tr.x2,
              y2: tr.y2,
              groupId: `hier:${inst.id}`,
              groupName: hierGroupName,
              ...(mb.isResistorBody ? { isResistorBody: true } : {}),
              ...(mb.passiveMeta ? { passiveMeta: mb.passiveMeta } : {}),
            });
          }

          if (labelMode !== 'none') {
            const isPcellMaster = Boolean(master.pcellParams);
            const prefixPower = isPcellMaster || Boolean(inst.prefixPowerLabels);
            for (let li = 0; li < master.labels.length; li++) {
              const ml = master.labels[li];
              const tp = transformPoint(ml.x, ml.y, tileT);
              const upper = ml.text.trim().toUpperCase();
              let text = ml.text.trim();
              // Standalone PDK PCells and hierarchical SDL subcell instances prefix VDD/GND too so
              // unrouted blocks never trigger phantom Split-Nets and remapped supply pins (e.g. VTAIL)
              // never trigger SHORTED-LABELS against global VDD/GND; abutted std cells keep global rails.
              if (labelMode === 'prefix' && (prefixPower || !POWER_LABEL_NAMES.has(upper))) {
                const pinBase = text.includes(':') ? text.split(':').slice(-1)[0] : text;
                text = `${fullPath.replace(/\//g, '_')}:${pinBase}`;
              }
              outLabels.push({
                id: `instlbl:${inst.id}:${c}:${r}:${li}:${ml.id}`,
                text,
                x: tp.x,
                y: tp.y,
                layer: ml.layer,
                groupId: `hier:${inst.id}`,
                groupName: `${fullPath}:${master.name}`,
              });
            }
          }

          if (master.instances && master.instances.length > 0) {
            expandInstances(master.instances, tileT, fullPath, nextVisited, depth + 1);
          }
        }
      }
    }
  };

  expandInstances(topInstances, IDENTITY_TRANSFORM, '', new Set<string>(), 0);

  return {
    boxes: outBoxes,
    labels: outLabels,
    totalInstancePlacements: totalPlacements,
    uniqueMasterIds: Array.from(uniqueMasters),
  };
}

/**
 * Collects all surrounding layout geometry (parent boxes + all OTHER sibling instances,
 * including other tiles of an AREF array!) inverse-transformed into the active Edit-in-Place
 * cell's local coordinate frame so the designer sees live dimmed context & live sibling updates!
 */
export function collectDimmedEditContext(
  topBoxes: LayoutBox[],
  topLabels: LayoutLabel[],
  topInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  editStack: EditContextFrame[],
  maxContextBoxes = 15000
): { contextBoxes: LayoutBox[]; contextLabels: LayoutLabel[]; liveMasterInstances: number } {
  if (editStack.length === 0) {
    return { contextBoxes: [], contextLabels: [], liveMasterInstances: 0 };
  }

  const activeFrame = editStack[editStack.length - 1];
  const invWorld = invertTransform(activeFrame.worldTransform);

  const worldBoxes: LayoutBox[] = [];
  const worldLabels: LayoutLabel[] = [];
  let liveMasterInstances = 0;

  const walk = (
    curBoxes: LayoutBox[],
    curLabels: LayoutLabel[],
    curInstances: CellInstance[],
    curT: OrthoTransform,
    depth: number,
    onActivePath: boolean,
    visited: Set<string>
  ) => {
    if (worldBoxes.length >= maxContextBoxes || depth > 16) return;

    // Emit local boxes/labels of this ancestor/sibling level
    for (let i = 0; i < curBoxes.length && worldBoxes.length < maxContextBoxes; i++) {
      const b = curBoxes[i];
      const tr = transformRect(b, curT);
      worldBoxes.push({ ...b, id: `ctx-${depth}-${i}-${b.id}`, ...tr });
    }
    for (let i = 0; i < curLabels.length; i++) {
      const l = curLabels[i];
      const tp = transformPoint(l.x, l.y, curT);
      worldLabels.push({ ...l, id: `ctxl-${depth}-${i}-${l.id}`, x: tp.x, y: tp.y });
    }

    const matchFrame = onActivePath && depth < editStack.length ? editStack[depth] : null;

    for (const inst of curInstances) {
      const master = cellLibrary[inst.cellId];
      if (!master || visited.has(master.id)) continue;

      const cols = Math.max(1, inst.cols ?? 1);
      const rows = Math.max(1, inst.rows ?? 1);
      if (master.id === activeFrame.cellId) {
        liveMasterInstances += cols * rows;
      }

      const nextVisited = new Set(visited);
      nextVisited.add(master.id);

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const isTargetStep =
            matchFrame !== null &&
            inst.id === matchFrame.instanceId &&
            c === matchFrame.arrayCol &&
            r === matchFrame.arrayRow;

          if (isTargetStep && depth === editStack.length - 1) {
            // Skip ONLY the exact leaf instance tile being actively edited!
            continue;
          }

          const tileT = composeTransform(curT, buildInstanceTransform(inst, c, r));
          walk(
            master.boxes,
            master.labels,
            master.instances || [],
            tileT,
            depth + 1,
            isTargetStep,
            nextVisited
          );
        }
      }
    }
  };

  walk(topBoxes, topLabels, topInstances, IDENTITY_TRANSFORM, 0, true, new Set<string>());

  // Inverse-transform all world context geometry into the active cell's local coordinate frame!
  const contextBoxes: LayoutBox[] = worldBoxes.map((b) => ({
    ...b,
    ...transformRect(b, invWorld),
  }));
  const contextLabels: LayoutLabel[] = worldLabels.map((l) => {
    const tp = transformPoint(l.x, l.y, invWorld);
    return { ...l, x: tp.x, y: tp.y };
  });

  return { contextBoxes, contextLabels, liveMasterInstances };
}

/** Generates a clean unique instance name such as I_INV_0, I_INV_1, ... */
export function generateUniqueInstanceName(
  cellName: string,
  existingInstances: CellInstance[]
): string {
  const clean = cellName
    .trim()
    .replace(/[^A-Za-z0-9_]/g, '_')
    .toUpperCase()
    .slice(0, 14) || 'CELL';
  const used = new Set(existingInstances.map((i) => i.name.toUpperCase()));
  let idx = 0;
  while (used.has(`I_${clean}_${idx}`)) idx++;
  return `I_${clean}_${idx}`;
}

/** Converts a SubcircuitCell into a normalized CellDefinition at local origin (0, 0). */
export function subcircuitToCellDefinition(
  sub: SubcircuitCell,
  existingLibrary: Record<string, CellDefinition>
): { cellDef: CellDefinition; reused: boolean } {
  // Reuse an existing master in library ONLY if identical cellId exists AND (for PCells) exact parameters match!
  const existing = existingLibrary[sub.id];
  if (
    existing &&
    (!sub.pcellParams ||
      JSON.stringify(existing.pcellParams) === JSON.stringify(sub.pcellParams))
  ) {
    return { cellDef: existing, reused: true };
  }
  const resolvedId = existing
    ? `${sub.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
    : sub.id;
  const bbox = computeBoxesBounds(sub.boxes) || { x1: 0, y1: 0, x2: 10, y2: 10 };
  const ox = bbox.x1;
  const oy = bbox.y1;

  const normBoxes: LayoutBox[] = sub.boxes.map((b, idx) => {
    const nb = normalizeBoxCoords(b);
    return {
      id: `cbox-${idx}-${b.id}`,
      layer: b.layer,
      x1: Math.round(nb.x1 - ox),
      y1: Math.round(nb.y1 - oy),
      x2: Math.round(nb.x2 - ox),
      y2: Math.round(nb.y2 - oy),
      ...(b.isResistorBody ? { isResistorBody: true } : {}),
      ...(b.passiveMeta ? { passiveMeta: b.passiveMeta } : {}),
    };
  });

  const normLabels: LayoutLabel[] = sub.labels.map((l, idx) => ({
    id: `clbl-${idx}-${l.id}`,
    text: l.text,
    layer: l.layer,
    x: Math.round(l.x - ox),
    y: Math.round(l.y - oy),
  }));

  return {
    reused: false,
    cellDef: {
      id: resolvedId,
      name: sub.name.toUpperCase().replace(/[^A-Za-z0-9_]/g, '_') || 'SUBCELL',
      boxes: normBoxes,
      labels: normLabels,
      instances: sub.instances ? sub.instances.map((i) => ({ ...i })) : [],
      ...(sub.pcellParams ? { pcellParams: { ...sub.pcellParams } } : {}),
    },
  };
}

/**
 * Wraps the selected boxes, child instances (and associated labels) into a brand-new
 * CellDefinition normalized to (0, 0) and replaces them in-place with a live CellInstance!
 */
export function createHierarchicalCellFromSelection(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  allInstances: CellInstance[],
  selectedBoxIds: string[],
  newCellName: string,
  cellLibrary: Record<string, CellDefinition>,
  selectedInstanceIds: string[] = [],
  selectedLabelIds: string[] = []
): {
  nextBoxes: LayoutBox[];
  nextLabels: LayoutLabel[];
  nextInstances: CellInstance[];
  nextLibrary: Record<string, CellDefinition>;
  createdCell: CellDefinition;
  createdInstance: CellInstance;
} | null {
  const idSet = new Set(selectedBoxIds);
  const instIdSet = new Set(selectedInstanceIds);
  const explicitLabelIdSet = new Set(selectedLabelIds);
  const selBoxes = allBoxes.filter((b) => idSet.has(b.id));
  const selInstances = allInstances.filter((inst) => instIdSet.has(inst.id));
  if (selBoxes.length === 0 && selInstances.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const b of selBoxes) {
    const nb = normalizeBoxCoords(b);
    if (nb.x1 < minX) minX = nb.x1;
    if (nb.y1 < minY) minY = nb.y1;
    if (nb.x2 > maxX) maxX = nb.x2;
    if (nb.y2 > maxY) maxY = nb.y2;
  }

  const instBoundsList: Rect[] = [];
  for (const inst of selInstances) {
    const ib = computeInstanceBounds(inst, cellLibrary);
    if (ib) {
      instBoundsList.push(ib);
      if (ib.x1 < minX) minX = ib.x1;
      if (ib.y1 < minY) minY = ib.y1;
      if (ib.x2 > maxX) maxX = ib.x2;
      if (ib.y2 > maxY) maxY = ib.y2;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const bbox: Rect = { x1: minX, y1: minY, x2: maxX, y2: maxY };

  const selGroupIds = new Set<string>();
  for (const b of selBoxes) if (b.groupId) selGroupIds.add(b.groupId);
  for (const i of selInstances) if (i.groupId) selGroupIds.add(i.groupId);

  const assocFromBoxes = new Set(findAssociatedLabels(selBoxes, allLabels).map((l) => l.id));
  const selLabels = allLabels.filter((l) => {
    if (explicitLabelIdSet.has(l.id) || assocFromBoxes.has(l.id)) return true;
    if (l.groupId && selGroupIds.has(l.groupId)) return true;
    return instBoundsList.some(
      (ib) => l.x >= ib.x1 - 1 && l.x <= ib.x2 + 1 && l.y >= ib.y1 - 1 && l.y <= ib.y2 + 1
    );
  });
  const selLabelIds = new Set(selLabels.map((l) => l.id));

  const cleanName =
    newCellName.trim().replace(/[^A-Za-z0-9_]/g, '_').toUpperCase() || 'SUBCELL';
  const cellId = makeUid('cell');

  const createdCell: CellDefinition = {
    id: cellId,
    name: cleanName,
    boxes: selBoxes.map((b, idx) => {
      const nb = normalizeBoxCoords(b);
      return {
        id: `mb-${idx}-${b.id}`,
        layer: b.layer,
        x1: Math.round(nb.x1 - bbox.x1),
        y1: Math.round(nb.y1 - bbox.y1),
        x2: Math.round(nb.x2 - bbox.x1),
        y2: Math.round(nb.y2 - bbox.y1),
        ...(b.isResistorBody ? { isResistorBody: true } : {}),
        ...(b.passiveMeta ? { passiveMeta: b.passiveMeta } : {}),
      };
    }),
    labels: selLabels.map((l, idx) => ({
      id: `ml-${idx}-${l.id}`,
      text: l.text,
      layer: l.layer,
      x: Math.round(l.x - bbox.x1),
      y: Math.round(l.y - bbox.y1),
    })),
    instances: selInstances.map((inst) => {
      const copy: CellInstance = {
        ...inst,
        x: Math.round(inst.x - bbox.x1),
        y: Math.round(inst.y - bbox.y1),
      };
      delete copy.groupId;
      delete copy.groupName;
      return copy;
    }),
  };

  const remainingInstances = allInstances.filter((inst) => !instIdSet.has(inst.id));
  const createdInstance: CellInstance = {
    id: makeUid('inst'),
    cellId,
    name: generateUniqueInstanceName(cleanName, remainingInstances),
    x: Math.round(bbox.x1),
    y: Math.round(bbox.y1),
    flipX: false,
    flipY: false,
    rot90: 0,
    labelMode: 'prefix',
  };

  return {
    nextBoxes: allBoxes.filter((b) => !idSet.has(b.id)),
    nextLabels: allLabels.filter((l) => !selLabelIds.has(l.id)),
    nextInstances: [...remainingInstances, createdInstance],
    nextLibrary: { ...cellLibrary, [cellId]: createdCell },
    createdCell,
    createdInstance,
  };
}

/** Flattens a single CellInstance (one level) into editable local boxes, labels & child instances. */
export function flattenSingleInstance(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  allInstances: CellInstance[],
  instanceId: string,
  cellLibrary: Record<string, CellDefinition>
): {
  nextBoxes: LayoutBox[];
  nextLabels: LayoutLabel[];
  nextInstances: CellInstance[];
  addedBoxIds: string[];
} | null {
  const inst = allInstances.find((i) => i.id === instanceId);
  if (!inst) return null;
  const master = cellLibrary[inst.cellId];
  if (!master) return null;

  const cols = Math.max(1, inst.cols ?? 1);
  const rows = Math.max(1, inst.rows ?? 1);
  const isArray = cols > 1 || rows > 1;
  const labelMode = inst.labelMode ?? 'prefix';

  const addedBoxes: LayoutBox[] = [];
  const addedLabels: LayoutLabel[] = [];
  const addedChildInsts: CellInstance[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tileT = buildInstanceTransform(inst, c, r);
      const tileTag = isArray ? `${inst.name}_${c}_${r}` : inst.name;

      for (const mb of master.boxes) {
        const tr = transformRect(mb, tileT);
        addedBoxes.push({
          id: makeUid('flatb'),
          layer: mb.layer,
          x1: tr.x1,
          y1: tr.y1,
          x2: tr.x2,
          y2: tr.y2,
          ...(mb.isResistorBody ? { isResistorBody: true } : {}),
          ...(mb.passiveMeta ? { passiveMeta: mb.passiveMeta } : {}),
        });
      }

      if (labelMode !== 'none') {
        for (const ml of master.labels) {
          const tp = transformPoint(ml.x, ml.y, tileT);
          const upper = ml.text.trim().toUpperCase();
          const text =
            labelMode === 'prefix' && !POWER_LABEL_NAMES.has(upper)
              ? `${tileTag}:${ml.text.includes(':') ? ml.text.split(':').slice(-1)[0] : ml.text}`
              : ml.text;
          addedLabels.push({
            id: makeUid('flatl'),
            text,
            layer: ml.layer,
            x: tp.x,
            y: tp.y,
          });
        }
      }

      for (const ci of master.instances || []) {
        const composed = composeTransform(tileT, buildInstanceTransform(ci, 0, 0));
        const gds = decomposeTransformToGds(composed);
        const orient = gdsTransformToInstanceOrient(gds.reflectXAxis, gds.ccwAngleDeg);
        addedChildInsts.push({
          ...ci,
          id: makeUid('flati'),
          name: `${tileTag}_${ci.name}`,
          x: composed.tx,
          y: composed.ty,
          flipX: orient.flipX,
          flipY: orient.flipY,
          rot90: orient.rot90,
        });
      }
    }
  }

  return {
    nextBoxes: [...allBoxes, ...addedBoxes],
    nextLabels: [...allLabels, ...addedLabels],
    nextInstances: [
      ...allInstances.filter((i) => i.id !== instanceId),
      ...addedChildInsts,
    ],
    addedBoxIds: addedBoxes.map((b) => b.id),
  };
}

/** Clones an instance's master cell definition so this instance can diverge independently. */
export function makeInstanceUnique(
  allInstances: CellInstance[],
  instanceId: string,
  cellLibrary: Record<string, CellDefinition>
): {
  nextInstances: CellInstance[];
  nextLibrary: Record<string, CellDefinition>;
  newMaster: CellDefinition;
} | null {
  const inst = allInstances.find((i) => i.id === instanceId);
  if (!inst) return null;
  const master = cellLibrary[inst.cellId];
  if (!master) return null;

  const usedNames = new Set(Object.values(cellLibrary).map((c) => c.name.toUpperCase()));
  let suffix = 2;
  let nextName = `${master.name}_V${suffix}`;
  while (usedNames.has(nextName.toUpperCase())) {
    suffix++;
    nextName = `${master.name}_V${suffix}`;
  }

  const newCellId = makeUid('cell');
  const newMaster: CellDefinition = {
    id: newCellId,
    name: nextName,
    boxes: master.boxes.map((b) => ({ ...b, id: makeUid('cb') })),
    labels: master.labels.map((l) => ({ ...l, id: makeUid('cl') })),
    instances: (master.instances || []).map((ci) => ({ ...ci, id: makeUid('ci') })),
    ...(master.pcellParams ? { pcellParams: { ...master.pcellParams } } : {}),
    ...(master.rtlMeta
      ? {
          rtlMeta: {
            ...master.rtlMeta,
            primaryInputs: [...master.rtlMeta.primaryInputs],
            primaryOutputs: [...master.rtlMeta.primaryOutputs],
            ...(master.rtlMeta.prOptions ? { prOptions: { ...master.rtlMeta.prOptions } } : {}),
          },
        }
      : {}),
  };

  return {
    nextInstances: allInstances.map((i) =>
      i.id === instanceId ? { ...i, cellId: newCellId } : i
    ),
    nextLibrary: { ...cellLibrary, [newCellId]: newMaster },
    newMaster,
  };
}

/** Returns referenced CellDefinitions in topological dependency order (leaves first, parents last — strict GDSII!). */
export function getTopologicalCellOrder(
  topInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>
): CellDefinition[] {
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: CellDefinition[] = [];

  const dfs = (cellId: string) => {
    if (visited.has(cellId) || visiting.has(cellId)) return;
    const def = cellLibrary[cellId];
    if (!def) return;
    visiting.add(cellId);
    for (const child of def.instances || []) {
      dfs(child.cellId);
    }
    visiting.delete(cellId);
    visited.add(cellId);
    ordered.push(def);
  };

  for (const inst of topInstances) {
    dfs(inst.cellId);
  }
  return ordered;
}

/** Counts total placements per master cellId across the entire design (counting AREF cols*rows). */
export function countCellUsages(
  topInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>
): Record<string, number> {
  const counts: Record<string, number> = {};
  const walk = (insts: CellInstance[], mult: number, visited: Set<string>) => {
    for (const inst of insts) {
      const master = cellLibrary[inst.cellId];
      if (!master || visited.has(master.id)) continue;
      const tileMult = Math.max(1, inst.cols ?? 1) * Math.max(1, inst.rows ?? 1) * mult;
      counts[master.id] = (counts[master.id] || 0) + tileMult;
      if (master.instances && master.instances.length > 0) {
        const nextVisited = new Set(visited);
        nextVisited.add(master.id);
        walk(master.instances, tileMult, nextVisited);
      }
    }
  };
  walk(topInstances, 1, new Set<string>());
  return counts;
}
