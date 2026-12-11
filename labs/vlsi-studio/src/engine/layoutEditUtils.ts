import {
  AlignMode,
  CellInstance,
  DistributeAxis,
  LayerId,
  LayoutBox,
  LayoutLabel,
  Rect,
  SmartGuideLine,
  SubcircuitCell,
  SubcircuitLabelMode,
} from '../types/vlsi';

export interface ClipboardData {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances?: CellInstance[];
  bbox: Rect;
}

export interface PlacementTransform {
  flipX: boolean;
  flipY: boolean;
  rot90: 0 | 1 | 2 | 3; // clockwise 90-degree increments
}

const POWER_LABEL_NAMES = new Set(['VDD', 'VCC', 'GND', 'VSS', '0']);

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export function normalizeBoxCoords(b: Rect): Rect {
  return {
    x1: Math.min(b.x1, b.x2),
    y1: Math.min(b.y1, b.y2),
    x2: Math.max(b.x1, b.x2),
    y2: Math.max(b.y1, b.y2),
  };
}

export function computeBoxesBounds(boxes: LayoutBox[]): Rect | null {
  if (boxes.length === 0) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const b of boxes) {
    const nb = normalizeBoxCoords(b);
    x1 = Math.min(x1, nb.x1);
    y1 = Math.min(y1, nb.y1);
    x2 = Math.max(x2, nb.x2);
    y2 = Math.max(y2, nb.y2);
  }
  return { x1, y1, x2, y2 };
}

/**
 * Finds all labels that belong to the given selected boxes
 * (either sharing a groupId or lying inside any selected box).
 */
export function findAssociatedLabels(
  selectedBoxes: LayoutBox[],
  allLabels: LayoutLabel[]
): LayoutLabel[] {
  if (selectedBoxes.length === 0) return [];
  const groupIds = new Set<string>();
  const normBoxes = selectedBoxes.map((b) => {
    if (b.groupId) groupIds.add(b.groupId);
    return normalizeBoxCoords(b);
  });

  return allLabels.filter((lbl) => {
    if (lbl.groupId && groupIds.has(lbl.groupId)) return true;
    return normBoxes.some(
      (nb) => lbl.x >= nb.x1 && lbl.x <= nb.x2 && lbl.y >= nb.y1 && lbl.y <= nb.y2
    );
  });
}

/**
 * Captures the selected boxes, instances and their associated labels into a ClipboardData payload
 */
export function buildClipboardFromSelection(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  selectedIds: string[],
  selectedInstances: CellInstance[] = [],
  instanceBounds: Rect[] = []
): ClipboardData | null {
  const idSet = new Set(selectedIds);
  const selBoxes = allBoxes.filter((b) => idSet.has(b.id));
  if (selBoxes.length === 0 && selectedInstances.length === 0) return null;

  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  const bb = computeBoxesBounds(selBoxes);
  if (bb) {
    x1 = Math.min(x1, bb.x1);
    y1 = Math.min(y1, bb.y1);
    x2 = Math.max(x2, bb.x2);
    y2 = Math.max(y2, bb.y2);
  }
  for (const ib of instanceBounds) {
    x1 = Math.min(x1, ib.x1);
    y1 = Math.min(y1, ib.y1);
    x2 = Math.max(x2, ib.x2);
    y2 = Math.max(y2, ib.y2);
  }
  if (!Number.isFinite(x1)) return null;
  const bbox: Rect = { x1, y1, x2, y2 };

  const selGroups = new Set<string>();
  for (const b of selBoxes) if (b.groupId) selGroups.add(b.groupId);
  for (const i of selectedInstances) if (i.groupId) selGroups.add(i.groupId);

  const boxLabelIds = new Set(findAssociatedLabels(selBoxes, allLabels).map((l) => l.id));
  const selLabels = allLabels.filter((l) => {
    if (boxLabelIds.has(l.id)) return true;
    if (l.groupId && selGroups.has(l.groupId)) return true;
    return instanceBounds.some(
      (ib) => l.x >= ib.x1 - 1 && l.x <= ib.x2 + 1 && l.y >= ib.y1 - 1 && l.y <= ib.y2 + 1
    );
  });

  return {
    boxes: selBoxes.map((b) => ({ ...b })),
    labels: selLabels.map((l) => ({ ...l })),
    instances: selectedInstances.map((i) => ({ ...i })),
    bbox,
  };
}

/**
 * Instantiates cloned copies of clipboard boxes, instances & labels shifted by (dx, dy).
 * Remaps any groupId so pasted subcircuit copies are independent instances.
 */
export function instantiateClipboard(
  clip: ClipboardData,
  dx: number,
  dy: number,
  existingBoxes: LayoutBox[],
  existingInstances: CellInstance[] = []
): { boxes: LayoutBox[]; labels: LayoutLabel[]; instances: CellInstance[] } {
  const groupMap = new Map<string, { id: string; name: string }>();

  // Count existing U# instances to generate clean U2, U3... names
  const existingGroupNames = new Set<string>([
    ...(existingBoxes.map((b) => b.groupName).filter(Boolean) as string[]),
    ...(existingInstances.map((i) => i.groupName).filter(Boolean) as string[]),
  ]);
  let nextIdx = existingGroupNames.size + 1;

  const mapGroup = (
    oldGroupId?: string,
    oldGroupName?: string
  ): { groupId?: string; groupName?: string } => {
    if (!oldGroupId) return {};
    let mapped = groupMap.get(oldGroupId);
    if (!mapped) {
      const baseCell = oldGroupName?.includes(':')
        ? oldGroupName.split(':').slice(1).join(':')
        : oldGroupName || 'CELL';
      let candidateName = `U${nextIdx}:${baseCell}`;
      while (existingGroupNames.has(candidateName)) {
        nextIdx++;
        candidateName = `U${nextIdx}:${baseCell}`;
      }
      existingGroupNames.add(candidateName);
      nextIdx++;
      mapped = { id: makeUid('grp'), name: candidateName };
      groupMap.set(oldGroupId, mapped);
    }
    return { groupId: mapped.id, groupName: mapped.name };
  };

  const newBoxes: LayoutBox[] = clip.boxes.map((b) => {
    const nb = normalizeBoxCoords(b);
    const gm = mapGroup(b.groupId, b.groupName);
    return {
      ...b,
      ...gm,
      id: makeUid('box'),
      x1: Math.round(nb.x1 + dx),
      y1: Math.round(nb.y1 + dy),
      x2: Math.round(nb.x2 + dx),
      y2: Math.round(nb.y2 + dy),
    };
  });

  const usedInstNames = new Set(existingInstances.map((i) => i.name));
  const newInstances: CellInstance[] = (clip.instances ?? []).map((inst) => {
    const gm = mapGroup(inst.groupId, inst.groupName);
    let cand = `${inst.name}_C`;
    let n = 1;
    while (usedInstNames.has(cand)) {
      n++;
      cand = `${inst.name}_C${n}`;
    }
    usedInstNames.add(cand);
    return {
      ...inst,
      ...gm,
      id: makeUid('inst'),
      name: cand,
      x: Math.round(inst.x + dx),
      y: Math.round(inst.y + dy),
    };
  });

  const newLabels: LayoutLabel[] = clip.labels.map((l) => {
    const gm = mapGroup(l.groupId, l.groupName);
    const upper = l.text.trim().toUpperCase();
    let nextText = l.text;
    // If label belonged to a subcell/ECO device and is not a power rail, update prefix cleanly with ':'
    if (gm.groupName && !POWER_LABEL_NAMES.has(upper)) {
      const newPrefix = gm.groupName.split(':')[0];
      const oldPrefix = l.groupName?.split(':')[0];
      if (oldPrefix && (nextText.startsWith(`${oldPrefix}_`) || nextText.startsWith(`${oldPrefix}:`))) {
        nextText = `${newPrefix}:${nextText.slice(oldPrefix.length + 1)}`;
      } else if (nextText.includes(':')) {
        const pinPart = nextText.split(':').slice(-1)[0];
        nextText = `${newPrefix}:${pinPart}`;
      }
    }
    return {
      ...l,
      ...gm,
      id: makeUid('lbl'),
      text: nextText,
      x: Math.round(l.x + dx),
      y: Math.round(l.y + dy),
    };
  });

  return { boxes: newBoxes, labels: newLabels, instances: newInstances };
}

/**
 * Transforms selected boxes & associated labels (flipX, flipY, or rotate90 CW)
 * around the selection's bounding box center, keeping integer lambda coordinates.
 */
export function transformSelection(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  selectedIds: string[],
  action: 'flipX' | 'flipY' | 'rotate90'
): { boxes: LayoutBox[]; labels: LayoutLabel[]; changed: boolean } {
  const idSet = new Set(selectedIds);
  const selBoxes = allBoxes.filter((b) => idSet.has(b.id));
  const bbox = computeBoxesBounds(selBoxes);
  if (!bbox) return { boxes: allBoxes, labels: allLabels, changed: false };

  const assocLabels = findAssociatedLabels(selBoxes, allLabels);
  const assocLabelIds = new Set(assocLabels.map((l) => l.id));

  const sumX = bbox.x1 + bbox.x2;
  const sumY = bbox.y1 + bbox.y2;
  const cx = sumX / 2;
  const cy = sumY / 2;

  const transformPoint = (x: number, y: number): { x: number; y: number } => {
    if (action === 'flipX') {
      return { x: sumX - x, y };
    }
    if (action === 'flipY') {
      return { x, y: sumY - y };
    }
    // 90 deg clockwise in Cartesian Y-up lambda coordinates: (dx, dy) -> (dy, -dx)
    const dx = x - cx;
    const dy = y - cy;
    return {
      x: Math.round(cx + dy),
      y: Math.round(cy - dx),
    };
  };

  const nextBoxes = allBoxes.map((b) => {
    if (!idSet.has(b.id)) return b;
    const nb = normalizeBoxCoords(b);
    const p1 = transformPoint(nb.x1, nb.y1);
    const p2 = transformPoint(nb.x2, nb.y2);
    const nx1 = Math.min(p1.x, p2.x);
    const nx2 = Math.max(p1.x, p2.x);
    const ny1 = Math.min(p1.y, p2.y);
    const ny2 = Math.max(p1.y, p2.y);
    return {
      ...b,
      x1: nx1,
      y1: ny1,
      x2: Math.max(nx1 + 1, nx2),
      y2: Math.max(ny1 + 1, ny2),
    };
  });

  const nextLabels = allLabels.map((l) => {
    if (!assocLabelIds.has(l.id)) return l;
    const p = transformPoint(l.x, l.y);
    return {
      ...l,
      x: Math.round(p.x),
      y: Math.round(p.y),
    };
  });

  return { boxes: nextBoxes, labels: nextLabels, changed: true };
}

interface SelectionUnit {
  unitKey: string;
  boxIds: Set<string>;
  labelIds: Set<string>;
  bbox: Rect;
}

/**
 * Splits a selection into rigid units:
 * - Boxes sharing a groupId act as a single rigid unit (e.g., an inverter subcell instance)
 * - Ungrouped boxes each act as their own unit
 */
function buildSelectionUnits(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  selectedIds: string[]
): SelectionUnit[] {
  const idSet = new Set(selectedIds);
  const selBoxes = allBoxes.filter((b) => idSet.has(b.id));

  const groupBuckets = new Map<string, LayoutBox[]>();
  const standaloneBoxes: LayoutBox[] = [];

  for (const b of selBoxes) {
    if (b.groupId) {
      const list = groupBuckets.get(b.groupId) || [];
      list.push(b);
      groupBuckets.set(b.groupId, list);
    } else {
      standaloneBoxes.push(b);
    }
  }

  const units: SelectionUnit[] = [];

  // If ONLY a single group is selected (no other units), let individual boxes inside it NOT collapse
  for (const [gid, gBoxes] of groupBuckets.entries()) {
    const bbox = computeBoxesBounds(gBoxes);
    if (!bbox) continue;
    const labelIds = new Set(
      allLabels.filter((l) => l.groupId === gid).map((l) => l.id)
    );
    units.push({
      unitKey: `grp:${gid}`,
      boxIds: new Set(gBoxes.map((b) => b.id)),
      labelIds,
      bbox,
    });
  }

  for (const b of standaloneBoxes) {
    const nb = normalizeBoxCoords(b);
    const labelIds = new Set(
      allLabels
        .filter(
          (l) =>
            !l.groupId &&
            l.x >= nb.x1 &&
            l.x <= nb.x2 &&
            l.y >= nb.y1 &&
            l.y <= nb.y2
        )
        .map((l) => l.id)
    );
    units.push({
      unitKey: `box:${b.id}`,
      boxIds: new Set([b.id]),
      labelIds,
      bbox: nb,
    });
  }

  return units;
}

/**
 * Aligns selected boxes / subcell units along 6 edges/centers:
 * left, centerX, right, top, centerY, bottom
 */
export function alignSelection(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  selectedIds: string[],
  mode: AlignMode
): { boxes: LayoutBox[]; labels: LayoutLabel[]; changed: boolean } {
  const units = buildSelectionUnits(allBoxes, allLabels, selectedIds);
  if (units.length < 2) {
    return { boxes: allBoxes, labels: allLabels, changed: false };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const u of units) {
    minX = Math.min(minX, u.bbox.x1);
    maxX = Math.max(maxX, u.bbox.x2);
    minY = Math.min(minY, u.bbox.y1);
    maxY = Math.max(maxY, u.bbox.y2);
  }
  const targetCenterX = (minX + maxX) / 2;
  const targetCenterY = (minY + maxY) / 2;

  const boxDeltas = new Map<string, { dx: number; dy: number }>();
  const labelDeltas = new Map<string, { dx: number; dy: number }>();
  let changed = false;

  for (const u of units) {
    let dx = 0;
    let dy = 0;
    const uCx = (u.bbox.x1 + u.bbox.x2) / 2;
    const uCy = (u.bbox.y1 + u.bbox.y2) / 2;

    if (mode === 'left') dx = Math.round(minX - u.bbox.x1);
    else if (mode === 'right') dx = Math.round(maxX - u.bbox.x2);
    else if (mode === 'centerX') dx = Math.round(targetCenterX - uCx);
    else if (mode === 'bottom') dy = Math.round(minY - u.bbox.y1);
    else if (mode === 'top') dy = Math.round(maxY - u.bbox.y2);
    else if (mode === 'centerY') dy = Math.round(targetCenterY - uCy);

    if (dx !== 0 || dy !== 0) {
      changed = true;
      for (const bid of u.boxIds) boxDeltas.set(bid, { dx, dy });
      for (const lid of u.labelIds) labelDeltas.set(lid, { dx, dy });
    }
  }

  if (!changed) return { boxes: allBoxes, labels: allLabels, changed: false };

  const nextBoxes = allBoxes.map((b) => {
    const d = boxDeltas.get(b.id);
    if (!d) return b;
    return {
      ...b,
      x1: b.x1 + d.dx,
      x2: b.x2 + d.dx,
      y1: b.y1 + d.dy,
      y2: b.y2 + d.dy,
    };
  });

  const nextLabels = allLabels.map((l) => {
    const d = labelDeltas.get(l.id);
    if (!d) return l;
    return {
      ...l,
      x: l.x + d.dx,
      y: l.y + d.dy,
    };
  });

  return { boxes: nextBoxes, labels: nextLabels, changed: true };
}

/**
 * Evenly distributes 3+ selected boxes / subcell units horizontally or vertically
 */
export function distributeSelection(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  selectedIds: string[],
  axis: DistributeAxis
): { boxes: LayoutBox[]; labels: LayoutLabel[]; changed: boolean } {
  const units = buildSelectionUnits(allBoxes, allLabels, selectedIds);
  if (units.length < 3) {
    return { boxes: allBoxes, labels: allLabels, changed: false };
  }

  const sorted = [...units].sort((a, b) =>
    axis === 'horizontal'
      ? a.bbox.x1 - b.bbox.x1
      : a.bbox.y1 - b.bbox.y1
  );

  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  const boxDeltas = new Map<string, { dx: number; dy: number }>();
  const labelDeltas = new Map<string, { dx: number; dy: number }>();
  let changed = false;

  if (axis === 'horizontal') {
    const totalSpan = last.bbox.x2 - first.bbox.x1;
    const totalWidth = sorted.reduce(
      (acc, u) => acc + (u.bbox.x2 - u.bbox.x1),
      0
    );
    const gap = (totalSpan - totalWidth) / (sorted.length - 1);
    let cursor = first.bbox.x1;

    for (const u of sorted) {
      const targetX1 = Math.round(cursor);
      const dx = targetX1 - u.bbox.x1;
      if (dx !== 0) {
        changed = true;
        for (const bid of u.boxIds) boxDeltas.set(bid, { dx, dy: 0 });
        for (const lid of u.labelIds) labelDeltas.set(lid, { dx, dy: 0 });
      }
      cursor += u.bbox.x2 - u.bbox.x1 + gap;
    }
  } else {
    const totalSpan = last.bbox.y2 - first.bbox.y1;
    const totalHeight = sorted.reduce(
      (acc, u) => acc + (u.bbox.y2 - u.bbox.y1),
      0
    );
    const gap = (totalSpan - totalHeight) / (sorted.length - 1);
    let cursor = first.bbox.y1;

    for (const u of sorted) {
      const targetY1 = Math.round(cursor);
      const dy = targetY1 - u.bbox.y1;
      if (dy !== 0) {
        changed = true;
        for (const bid of u.boxIds) boxDeltas.set(bid, { dx: 0, dy });
        for (const lid of u.labelIds) labelDeltas.set(lid, { dx: 0, dy });
      }
      cursor += u.bbox.y2 - u.bbox.y1 + gap;
    }
  }

  if (!changed) return { boxes: allBoxes, labels: allLabels, changed: false };

  const nextBoxes = allBoxes.map((b) => {
    const d = boxDeltas.get(b.id);
    if (!d) return b;
    return {
      ...b,
      x1: b.x1 + d.dx,
      x2: b.x2 + d.dx,
      y1: b.y1 + d.dy,
      y2: b.y2 + d.dy,
    };
  });

  const nextLabels = allLabels.map((l) => {
    const d = labelDeltas.get(l.id);
    if (!d) return l;
    return {
      ...l,
      x: l.x + d.dx,
      y: l.y + d.dy,
    };
  });

  return { boxes: nextBoxes, labels: nextLabels, changed: true };
}

export type ArrayLabelMode = 'auto_number' | 'keep_same' | 'power_only';

/**
 * Creates a rows x cols array from the current selection with specified gapX / gapY (in lambda).
 * By default (`auto_number`), power rail labels (VDD/GND) stay shared while copied signal labels
 * are numbered uniquely (IN_2, OUT_2...) so arrayed cells never create accidental split-net collisions.
 */
export function createArrayDuplicate(
  allBoxes: LayoutBox[],
  allLabels: LayoutLabel[],
  selectedIds: string[],
  rows: number,
  cols: number,
  gapX: number,
  gapY: number,
  labelMode: ArrayLabelMode = 'auto_number'
): { boxes: LayoutBox[]; labels: LayoutLabel[]; newIds: string[] } {
  const clip = buildClipboardFromSelection(allBoxes, allLabels, selectedIds);
  if (!clip) return { boxes: allBoxes, labels: allLabels, newIds: [] };

  const stepX = clip.bbox.x2 - clip.bbox.x1 + gapX;
  const stepY = clip.bbox.y2 - clip.bbox.y1 + gapY;

  const addedBoxes: LayoutBox[] = [];
  const addedLabels: LayoutLabel[] = [];
  const usedLabelNames = new Set(
    allLabels.map((l) => l.text.trim().toUpperCase())
  );
  let copyIdx = 1;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === 0 && c === 0) continue; // Keep original at (0,0)
      copyIdx++;
      const inst = instantiateClipboard(
        clip,
        c * stepX,
        r * stepY,
        [...allBoxes, ...addedBoxes]
      );
      addedBoxes.push(...inst.boxes);

      for (const lbl of inst.labels) {
        const clean = lbl.text.trim();
        const upper = clean.toUpperCase();
        const isPower = POWER_LABEL_NAMES.has(upper);
        if (isPower || labelMode === 'keep_same') {
          addedLabels.push(lbl);
        } else if (labelMode === 'power_only') {
          continue;
        } else {
          // auto_number: IN -> IN_2, IN_3, ... (skip already-used names cleanly)
          const base = clean.replace(/_\d+$/, '');
          let n = copyIdx;
          let cand = `${base}_${n}`;
          while (usedLabelNames.has(cand.toUpperCase())) {
            n++;
            cand = `${base}_${n}`;
          }
          usedLabelNames.add(cand.toUpperCase());
          addedLabels.push({ ...lbl, text: cand });
        }
      }
    }
  }

  return {
    boxes: [...allBoxes, ...addedBoxes],
    labels: [...allLabels, ...addedLabels],
    newIds: [...selectedIds, ...addedBoxes.map((b) => b.id)],
  };
}

/**
 * Computes smart alignment guide lines when dragging selected boxes relative to unselected visible boxes
 */
export function computeSmartGuides(
  allBoxes: LayoutBox[],
  selectedIds: string[],
  visibleLayers: Record<LayerId, boolean>
): SmartGuideLine[] {
  const idSet = new Set(selectedIds);
  const selBoxes = allBoxes.filter((b) => idSet.has(b.id) && visibleLayers[b.layer]);
  const selBounds = computeBoxesBounds(selBoxes);
  if (!selBounds) return [];

  const selCx = (selBounds.x1 + selBounds.x2) / 2;
  const selCy = (selBounds.y1 + selBounds.y2) / 2;

  const guidesMap = new Map<string, SmartGuideLine>();
  const addGuide = (
    axis: 'x' | 'y',
    coord: number,
    kind: 'edge' | 'center',
    s1: number,
    s2: number
  ) => {
    const key = `${axis}:${coord.toFixed(1)}:${kind}`;
    const existing = guidesMap.get(key);
    if (existing) {
      existing.spanStart = Math.min(existing.spanStart, s1);
      existing.spanEnd = Math.max(existing.spanEnd, s2);
    } else {
      guidesMap.set(key, { axis, coord, kind, spanStart: s1, spanEnd: s2 });
    }
  };

  for (const ob of allBoxes) {
    if (idSet.has(ob.id) || !visibleLayers[ob.layer]) continue;
    const nb = normalizeBoxCoords(ob);
    const oCx = (nb.x1 + nb.x2) / 2;
    const oCy = (nb.y1 + nb.y2) / 2;

    const spanY1 = Math.min(selBounds.y1, nb.y1) - 3;
    const spanY2 = Math.max(selBounds.y2, nb.y2) + 3;
    const spanX1 = Math.min(selBounds.x1, nb.x1) - 3;
    const spanX2 = Math.max(selBounds.x2, nb.x2) + 3;

    // Vertical X-alignment guides
    if (selBounds.x1 === nb.x1 || selBounds.x1 === nb.x2) {
      addGuide('x', selBounds.x1, 'edge', spanY1, spanY2);
    }
    if (selBounds.x2 === nb.x1 || selBounds.x2 === nb.x2) {
      addGuide('x', selBounds.x2, 'edge', spanY1, spanY2);
    }
    if (Math.abs(selCx - oCx) < 0.01) {
      addGuide('x', selCx, 'center', spanY1, spanY2);
    }

    // Horizontal Y-alignment guides
    if (selBounds.y1 === nb.y1 || selBounds.y1 === nb.y2) {
      addGuide('y', selBounds.y1, 'edge', spanX1, spanX2);
    }
    if (selBounds.y2 === nb.y1 || selBounds.y2 === nb.y2) {
      addGuide('y', selBounds.y2, 'edge', spanX1, spanX2);
    }
    if (Math.abs(selCy - oCy) < 0.01) {
      addGuide('y', selCy, 'center', spanX1, spanX2);
    }
  }

  return Array.from(guidesMap.values()).slice(0, 8);
}

/**
 * Normalizes a SubcircuitCell to origin (0,0), applies placement transform (flipX/flipY/rot90),
 * and returns preview/ready boxes & labels anchored at (placeX, placeY).
 */
export function buildSubcircuitInstanceAt(
  cell: SubcircuitCell,
  placeX: number,
  placeY: number,
  transform: PlacementTransform,
  existingBoxes: LayoutBox[],
  options: {
    asGroup: boolean;
    labelMode: SubcircuitLabelMode;
    isPreview?: boolean;
  }
): {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instanceName: string;
  groupId?: string;
  widthLambda: number;
  heightLambda: number;
} {
  const rawBounds = computeBoxesBounds(cell.boxes) || {
    x1: 0,
    y1: 0,
    x2: 10,
    y2: 10,
  };
  const origW = rawBounds.x2 - rawBounds.x1;
  const origH = rawBounds.y2 - rawBounds.y1;

  // Map a point from cell local space [0..origW, 0..origH] through flip + rotate
  const xformLocal = (
    lx: number,
    ly: number
  ): { x: number; y: number } => {
    let x = lx;
    let y = ly;
    if (transform.flipX) x = origW - x;
    if (transform.flipY) y = origH - y;

    // Apply clockwise 90-degree rotations while keeping result anchored in positive quadrant
    let curW = origW;
    let curH = origH;
    for (let r = 0; r < transform.rot90; r++) {
      // (x, y) -> (y, curW - x)
      const nx = y;
      const ny = curW - x;
      x = nx;
      y = ny;
      const tmp = curW;
      curW = curH;
      curH = tmp;
    }
    return { x: Math.round(x), y: Math.round(y) };
  };

  const finalW = transform.rot90 % 2 === 1 ? origH : origW;
  const finalH = transform.rot90 % 2 === 1 ? origW : origH;

  // Generate unique U1, U2, ... prefix
  const existingPrefixes = new Set<string>();
  for (const b of existingBoxes) {
    if (b.groupName) existingPrefixes.add(b.groupName.split(':')[0]);
  }
  let idx = 1;
  while (existingPrefixes.has(`U${idx}`)) idx++;
  const prefix = `U${idx}`;
  const cleanCellName = cell.name.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
  const instanceName = `${prefix}:${cleanCellName}`;
  const groupId = options.asGroup ? makeUid('inst') : undefined;

  const boxes: LayoutBox[] = cell.boxes.map((b, bi) => {
    const nb = normalizeBoxCoords(b);
    const p1 = xformLocal(nb.x1 - rawBounds.x1, nb.y1 - rawBounds.y1);
    const p2 = xformLocal(nb.x2 - rawBounds.x1, nb.y2 - rawBounds.y1);
    const x1 = Math.min(p1.x, p2.x) + placeX;
    const x2 = Math.max(p1.x, p2.x) + placeX;
    const y1 = Math.min(p1.y, p2.y) + placeY;
    const y2 = Math.max(p1.y, p2.y) + placeY;
    return {
      id: options.isPreview ? `prev-b-${bi}` : makeUid('box'),
      layer: b.layer,
      x1,
      y1,
      x2: Math.max(x1 + 1, x2),
      y2: Math.max(y1 + 1, y2),
      ...(groupId ? { groupId, groupName: instanceName } : {}),
      ...(groupId && cell.pcellParams ? { pcellParams: { ...cell.pcellParams } } : {}),
      ...(b.isResistorBody ? { isResistorBody: true } : {}),
      ...(b.passiveMeta ? { passiveMeta: b.passiveMeta } : {}),
    };
  });

  const labels: LayoutLabel[] = [];
  if (options.labelMode !== 'none') {
    cell.labels.forEach((l, li) => {
      const p = xformLocal(l.x - rawBounds.x1, l.y - rawBounds.y1);
      const upper = l.text.trim().toUpperCase();
      const isPower = POWER_LABEL_NAMES.has(upper);
      const cleanTxt = l.text.trim();
      const pinBase = cleanTxt.includes(':') ? cleanTxt.split(':').slice(-1)[0] : cleanTxt;
      const finalText =
        options.labelMode === 'prefix' && !isPower
          ? `${prefix}:${pinBase}`
          : cleanTxt;

      labels.push({
        id: options.isPreview ? `prev-l-${li}` : makeUid('lbl'),
        text: finalText,
        x: p.x + placeX,
        y: p.y + placeY,
        layer: l.layer,
        ...(groupId ? { groupId, groupName: instanceName } : {}),
      });
    });
  }

  return {
    boxes,
    labels,
    instanceName,
    groupId,
    widthLambda: finalW,
    heightLambda: finalH,
  };
}
