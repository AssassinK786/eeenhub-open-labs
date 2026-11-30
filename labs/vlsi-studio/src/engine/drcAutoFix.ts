import { DrcViolation, LayerId, LayoutBox, TechFile } from '../types/vlsi';
import { normalizeBoxCoords } from './layoutEditUtils';

export interface DrcFixResult {
  fixed: boolean;
  boxes: LayoutBox[];
  summary: string;
}

function rectsOverlap(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number
): boolean {
  return !(ax2 <= bx1 || ax1 >= bx2 || ay2 <= by1 || ay1 >= by2);
}

function rectsTouchOrOverlap(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number
): boolean {
  return !(ax2 < bx1 || ax1 > bx2 || ay2 < by1 || ay1 > by2);
}

/**
 * Returns true if a DRC violation ruleCode is automatically repairable by 1-Click DRC Auto-Fix.
 */
export function isDrcViolationAutoFixable(v: DrcViolation): boolean {
  const code = (v.ruleCode || '').toUpperCase();
  return (
    code.startsWith('WIDTH.') ||
    code.startsWith('SPACE.') ||
    code.includes('OVERHANG') ||
    code.includes('NWELL') ||
    code.includes('ENC') ||
    code.includes('CONTACT') ||
    code.includes('VIA')
  );
}

/**
 * 1-Click DRC Auto-Fix Engine:
 * Geometrically repairs common foundry DRC violations (minimum width, poly/diff overhang,
 * N-Well enclosure, contact/via metal enclosure, and same-layer minimum spacing).
 */
export function autoFixDrcViolation(
  violation: DrcViolation,
  boxes: LayoutBox[],
  tech: TechFile
): DrcFixResult {
  const code = (violation.ruleCode || '').toUpperCase();
  const vb = normalizeBoxCoords(violation.bbox);
  const nextBoxes = boxes.map((b) => ({ ...b }));

  // 1. MINIMUM WIDTH VIOLATION (WIDTH.<layer>) -> widen offending box to minWidthLambda!
  if (code.startsWith('WIDTH.')) {
    const layer = code.slice('WIDTH.'.length).toLowerCase() as LayerId;
    const minW = tech.layers[layer]?.minWidthLambda;
    if (minW) {
      const idx = nextBoxes.findIndex((b) => {
        if (b.layer !== layer) return false;
        const nb = normalizeBoxCoords(b);
        return (
          rectsTouchOrOverlap(nb.x1, nb.y1, nb.x2, nb.y2, vb.x1, vb.y1, vb.x2, vb.y2) &&
          (nb.x2 - nb.x1 < minW || nb.y2 - nb.y1 < minW)
        );
      });
      if (idx >= 0) {
        const nb = normalizeBoxCoords(nextBoxes[idx]);
        let { x1, y1, x2, y2 } = nb;
        if (x2 - x1 < minW) {
          const deficit = minW - (x2 - x1);
          x1 -= Math.floor(deficit / 2);
          x2 += Math.ceil(deficit / 2);
        }
        if (y2 - y1 < minW) {
          const deficit = minW - (y2 - y1);
          y1 -= Math.floor(deficit / 2);
          y2 += Math.ceil(deficit / 2);
        }
        nextBoxes[idx] = { ...nextBoxes[idx], x1, y1, x2, y2 };
        return {
          fixed: true,
          boxes: nextBoxes,
          summary: `Widened ${layer.toUpperCase()} shape to ≥ ${minW}λ`,
        };
      }
    }
  }

  // 2. POLY GATE OVERHANG VIOLATION -> extend poly strip past diffusion channel by polyOverhangDiffLambda!
  if (code.includes('POLY') && code.includes('OVERHANG')) {
    const req = tech.drcRules.polyOverhangDiffLambda || 2;
    const polyIdx = nextBoxes.findIndex((b) => {
      if (b.layer !== 'poly' || b.isResistorBody) return false;
      const nb = normalizeBoxCoords(b);
      return rectsTouchOrOverlap(nb.x1, nb.y1, nb.x2, nb.y2, vb.x1, vb.y1, vb.x2, vb.y2);
    });
    if (polyIdx >= 0) {
      const pb = normalizeBoxCoords(nextBoxes[polyIdx]);
      const isVertGate = vb.y2 - vb.y1 >= vb.x2 - vb.x1;
      const next = { ...pb };
      if (isVertGate) {
        next.y1 = Math.min(pb.y1, vb.y1 - req);
        next.y2 = Math.max(pb.y2, vb.y2 + req);
      } else {
        next.x1 = Math.min(pb.x1, vb.x1 - req);
        next.x2 = Math.max(pb.x2, vb.x2 + req);
      }
      nextBoxes[polyIdx] = { ...nextBoxes[polyIdx], ...next };
      return {
        fixed: true,
        boxes: nextBoxes,
        summary: `Extended Polysilicon gate overhang to ${req}λ`,
      };
    }
  }

  // 3. DIFFUSION S/D OVERHANG VIOLATION -> extend ndiff/pdiff past poly gate!
  if (code.includes('DIFF') && code.includes('OVERHANG')) {
    const req = tech.drcRules.diffOverhangPolyLambda || 3;
    const diffIdx = nextBoxes.findIndex((b) => {
      if (b.layer !== 'ndiff' && b.layer !== 'pdiff') return false;
      const nb = normalizeBoxCoords(b);
      return rectsTouchOrOverlap(nb.x1, nb.y1, nb.x2, nb.y2, vb.x1, vb.y1, vb.x2, vb.y2);
    });
    if (diffIdx >= 0) {
      const db = normalizeBoxCoords(nextBoxes[diffIdx]);
      const isVertGate = vb.y2 - vb.y1 >= vb.x2 - vb.x1;
      const next = { ...db };
      if (isVertGate) {
        next.x1 = Math.min(db.x1, vb.x1 - req);
        next.x2 = Math.max(db.x2, vb.x2 + req);
      } else {
        next.y1 = Math.min(db.y1, vb.y1 - req);
        next.y2 = Math.max(db.y2, vb.y2 + req);
      }
      nextBoxes[diffIdx] = { ...nextBoxes[diffIdx], ...next };
      return {
        fixed: true,
        boxes: nextBoxes,
        summary: `Extended ${nextBoxes[diffIdx].layer.toUpperCase()} S/D overhang to ${req}λ`,
      };
    }
  }

  // 4. N-WELL ENCLOSURE AROUND P-DIFF / N-TAP -> expand existing N-Well or create one!
  if (code.includes('NWELL') && (code.includes('ENC') || code.includes('PDIFF') || code.includes('NTAP'))) {
    const req = tech.drcRules.nwellEnclosurePdiffLambda || 3;
    const reqX1 = vb.x1 - req;
    const reqY1 = vb.y1 - req;
    const reqX2 = vb.x2 + req;
    const reqY2 = vb.y2 + req;
    const nwIdx = nextBoxes.findIndex((b) => {
      if (b.layer !== 'nwell') return false;
      const nb = normalizeBoxCoords(b);
      return rectsTouchOrOverlap(nb.x1, nb.y1, nb.x2, nb.y2, reqX1, reqY1, reqX2, reqY2);
    });
    if (nwIdx >= 0) {
      const nb = normalizeBoxCoords(nextBoxes[nwIdx]);
      nextBoxes[nwIdx] = {
        ...nextBoxes[nwIdx],
        x1: Math.min(nb.x1, reqX1),
        y1: Math.min(nb.y1, reqY1),
        x2: Math.max(nb.x2, reqX2),
        y2: Math.max(nb.y2, reqY2),
      };
      return {
        fixed: true,
        boxes: nextBoxes,
        summary: `Expanded N-Well enclosure to ≥ ${req}λ`,
      };
    } else {
      nextBoxes.push({
        id: `fix-nw-${Date.now().toString(36)}`,
        layer: 'nwell',
        x1: reqX1,
        y1: reqY1,
        x2: reqX2,
        y2: reqY2,
      });
      return {
        fixed: true,
        boxes: nextBoxes,
        summary: `Added N-Well enclosure (${req}λ margin)`,
      };
    }
  }

  // 5. CONTACT / VIA ENCLOSURE VIOLATION -> add DRC-clean metal/via pad around the cut!
  if (code.includes('CONTACT') || code.includes('VIA')) {
    const enc = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);
    const msg = (violation.message || '').toLowerCase();
    const targetLayers: LayerId[] = [];
    if (msg.includes('metal 1') || msg.includes('m1')) targetLayers.push('metal1');
    if (msg.includes('metal 2') || msg.includes('m2')) targetLayers.push('metal2');
    if (msg.includes('metal 3') || msg.includes('m3')) targetLayers.push('metal3');
    if (msg.includes('metal 4') || msg.includes('m4')) targetLayers.push('metal4');
    if (msg.includes('metal 5') || msg.includes('m5')) targetLayers.push('metal5');
    if (msg.includes('metal 6') || msg.includes('m6')) targetLayers.push('metal6');
    if (msg.includes('poly')) targetLayers.push('poly');
    if (targetLayers.length === 0) targetLayers.push('metal1');

    for (const tl of targetLayers) {
      nextBoxes.push({
        id: `fix-pad-${tl}-${Date.now().toString(36)}`,
        layer: tl,
        x1: vb.x1 - enc,
        y1: vb.y1 - enc,
        x2: vb.x2 + enc,
        y2: vb.y2 + enc,
      });
    }
    return {
      fixed: true,
      boxes: nextBoxes,
      summary: `Added ${enc}λ ${targetLayers.map((l) => l.toUpperCase()).join('/')} enclosure pad`,
    };
  }

  // 6. MINIMUM SPACING VIOLATION (SPACE.<layer>) -> nudge smaller offending shape outward!
  if (code.startsWith('SPACE.')) {
    const layer = code.slice('SPACE.'.length).toLowerCase() as LayerId;
    const minSp = tech.layers[layer]?.minSpacingLambda ?? 3;
    const gapW = vb.x2 - vb.x1;
    const gapH = vb.y2 - vb.y1;
    const near = nextBoxes
      .map((b, idx) => ({ b, idx, nb: normalizeBoxCoords(b) }))
      .filter(
        ({ b, nb }) =>
          b.layer === layer &&
          rectsTouchOrOverlap(nb.x1, nb.y1, nb.x2, nb.y2, vb.x1 - 1, vb.y1 - 1, vb.x2 + 1, vb.y2 + 1)
      );

    if (near.length >= 2) {
      // Never tear a single strip out of a calibrated passive PCell (R/C) — prefer nudging non-passive, smaller box!
      near.sort((a, b) => {
        const aPas = a.b.passiveMeta || a.b.isResistorBody ? 1 : 0;
        const bPas = b.b.passiveMeta || b.b.isResistorBody ? 1 : 0;
        if (aPas !== bPas) return aPas - bPas;
        return (
          (a.nb.x2 - a.nb.x1) * (a.nb.y2 - a.nb.y1) -
          (b.nb.x2 - b.nb.x1) * (b.nb.y2 - b.nb.y1)
        );
      });
      const target = near[0];
      const other = near[1];
      if (target.b.passiveMeta || target.b.isResistorBody) {
        return {
          fixed: false,
          boxes,
          summary: 'Move passive device as a group to satisfy spacing rule',
        };
      }
      const cxT = (target.nb.x1 + target.nb.x2) / 2;
      const cyT = (target.nb.y1 + target.nb.y2) / 2;
      const cxO = (other.nb.x1 + other.nb.x2) / 2;
      const cyO = (other.nb.y1 + other.nb.y2) / 2;

      const isHorizGap = gapW <= gapH;
      const shiftX = isHorizGap ? (cxT >= cxO ? minSp - gapW : -(minSp - gapW)) : 0;
      const shiftY = !isHorizGap ? (cyT >= cyO ? minSp - gapH : -(minSp - gapH)) : 0;

      if (shiftX !== 0 || shiftY !== 0) {
        const sx = Math.round(shiftX);
        const sy = Math.round(shiftY);
        nextBoxes[target.idx] = {
          ...nextBoxes[target.idx],
          x1: target.nb.x1 + sx,
          x2: target.nb.x2 + sx,
          y1: target.nb.y1 + sy,
          y2: target.nb.y2 + sy,
        };
        // Avoid accidental self-overlap check
        void rectsOverlap;
        return {
          fixed: true,
          boxes: nextBoxes,
          summary: `Nudged ${layer.toUpperCase()} shape by (${sx}λ, ${sy}λ) to satisfy ${minSp}λ spacing`,
        };
      }
    }
  }

  return { fixed: false, boxes, summary: 'Manual geometry adjustment required' };
}
