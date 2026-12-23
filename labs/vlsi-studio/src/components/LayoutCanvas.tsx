import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  ArcadeFxSettings,
  createArcadeFxState,
  DEFAULT_ARCADE_FX_SETTINGS,
  isArcadeFxActive,
  renderArcadeFx,
  stepArcadeFx,
  syncArcadeEvents,
  triggerArcadeDropPuff,
} from '../engine/arcadeFx';
import {
  drawDaVinciConstructionGeometry,
  drawDaVinciContactRivet,
  drawDaVinciDrcSanguine,
  drawDaVinciFolioFrameAndStamp,
  drawDaVinciMosfetCallout,
  drawDaVinciParchmentAndGrid,
  drawDaVinciPortLabel,
  fillDaVinciMaskBox,
  getDaVinciLayerStyle,
  strokeQuillSegment,
} from '../engine/daVinciCodex';
import {
  createAtmosphereOverlayState,
  drawNeonGridBackground,
  drawNeonGridFrameHud,
  fillNeonGridMaskBox,
  getNeonGridLayerStyle,
  renderAtmosphereOverlay,
  stepAtmosphereOverlay,
  syncNeonPulsesFromBoxes,
} from '../engine/atmosphereModes';
import type { CanvasSurfaceColors } from '../data/themes';
import type { DcOpResult } from '../engine/spiceSimulator';
import type { AnalogSenseReport } from '../engine/analogSenseEngine';
import {
  lookupReplayVoltage,
  SpiceReplayFrame,
  SpiceReplaySummary,
  voltageToSiliconColor,
} from '../engine/spiceReplayEngine';
import {
  buildSiliconFlowNetwork,
  SiliconFlowNetwork,
  solveSiliconFlowCurrents,
} from '../engine/siliconCurrentFlow';
import type { SpiceReplayOptions } from './SpiceReplayHud';
import { LivePCellEditorPopover } from './LivePCellEditorPopover';
import { countPCellMasterRefs } from '../engine/pcellGenerator';
import { resolvePhysicalLayer } from '../engine/pdkStackResolver';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookmarkPlus,
  Boxes,
  BoxSelect,
  ClipboardPaste,
  Copy,
  CopyPlus,
  CornerLeftUp,
  Cpu,
  FlipHorizontal2,
  FlipVertical2,
  Grid2x2,
  Group,
  Layers,
  Magnet,
  RotateCw,
  Route,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  Ungroup,
  X,
  Zap,
} from 'lucide-react';
import {
  AlignMode,
  AnyPCellParams,
  CellDefinition,
  CellInstance,
  CrossSectionCut,
  DistributeAxis,
  DrcViolation,
  EditContextFrame,
  ExtractedMosfet,
  ExtractedNet,
  ExtractedPassive,
  HierarchyDisplayMode,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  PersistentRuler,
  Rect,
  SmartGuideLine,
  SubcircuitCell,
  SubcircuitLabelMode,
  TechFile,
} from '../types/vlsi';
import { RatsnestFlyline } from '../engine/lvsEngine';
import {
  buildDrcCleanViaStack,
  computePlacementPinAssists,
  extractSmartPins,
  findMagneticWireTarget,
  getPowerPolarity,
  getShortLayerTag,
  isRoutablePinLayer,
  type MagneticWireSnapResult,
  type PlacementPinAssistResult,
  type SmartPin,
} from '../engine/smartPinAssist';
import { parseSupplyRailVoltage, type SimResult } from '../engine/quickSim';
import { SignoffReport } from '../engine/signoffEngine';
import {
  applyWorldOrthoAction,
  buildInstanceTransform,
  computeCellLocalBounds,
  computeInstanceBounds,
  findClickedArrayTile,
  invertTransform,
  transformPoint,
  transformRect,
} from '../engine/hierarchyEngine';
import {
  getActiveLayersForTech,
  getLayerDefSafe,
  getLayerDisplayName,
  LAYER_ORDER,
} from '../data/defaultTech';
import {
  findIntersectingSameLayerBoxIds,
  mergeSameLayerBoxes,
} from '../engine/extractor';
import {
  buildGroupBoundsCache,
  buildInstanceRenderCache,
  buildLayerRenderCache,
  computeCanvasLodTier,
  computeViewportWorldBounds,
  getCachedHatchPattern,
  isRectInViewport,
  type RenderLodTier,
} from '../engine/layoutRenderCache';
import {
  alignSelection,
  ArrayLabelMode,
  buildClipboardFromSelection,
  buildSubcircuitInstanceAt,
  ClipboardData,
  computeBoxesBounds,
  computeSmartGuides,
  createArrayDuplicate,
  distributeSelection,
  findAssociatedLabels,
  instantiateClipboard,
  PlacementTransform,
  transformSelection,
} from '../engine/layoutEditUtils';

export type EditorTool =
  | 'draw'
  | 'wire'
  | 'select'
  | 'erase'
  | 'probe'
  | 'label'
  | 'ruler'
  | 'cut';
export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

const ROUTABLE_STACK: LayerId[] = [
  'poly',
  'metal1',
  'metal2',
  'metal3',
  'metal4',
  'metal5',
  'metal6',
];

// Layers that Interactive smart wire-continue can pick up and extend seamlessly (highest priority first)
const CONTINUABLE_LAYERS: LayerId[] = [
  'metal6',
  'metal5',
  'metal4',
  'metal3',
  'metal2',
  'metal1',
  'poly',
  'ndiff',
  'pdiff',
];

const MAX_WIRE_WIDTH_LAMBDA = 256;

function wireWidthStepFor(w: number): number {
  if (w >= 80) return 8;
  if (w >= 32) return 4;
  if (w >= 12) return 2;
  return 1;
}

export function computeContinueFromBox(
  box: LayoutBox,
  cursorPt: { x: number; y: number },
  tech: TechFile
): {
  layer: LayerId;
  width: number;
  anchor: { x: number; y: number };
  bendMode: 'hv' | 'vh';
} {
  const bx1 = Math.min(box.x1, box.x2);
  const bx2 = Math.max(box.x1, box.x2);
  const by1 = Math.min(box.y1, box.y2);
  const by2 = Math.max(box.y1, box.y2);
  const bw = bx2 - bx1;
  const bh = by2 - by1;

  const minW = Math.max(2, tech.layers[box.layer]?.minWidthLambda || 3);

  // Small square contact pad / via pad -> snap right to exact center
  if (bw <= 8 && bh <= 8 && Math.abs(bw - bh) <= 2) {
    const padW = Math.max(minW, Math.round(Math.min(bw, bh)));
    return {
      layer: box.layer,
      width: padW,
      anchor: {
        x: bx1 + Math.floor(bw / 2),
        y: by1 + Math.floor(bh / 2),
      },
      bendMode: 'hv',
    };
  }

  const dLeft = Math.abs(cursorPt.x - bx1);
  const dRight = Math.abs(bx2 - cursorPt.x);
  const dBot = Math.abs(cursorPt.y - by1);
  const dTop = Math.abs(by2 - cursorPt.y);

  // Determine whether this shape is a clearly horizontal bus, clearly vertical bus, or chunky/square wide block:
  // On chunky/near-square wide blocks (e.g. 64λ × 96λ), follow whichever edge (Left/Right vs Top/Bottom) the user points at!
  const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
  const isHorizontalOrient =
    aspect >= 1.25
      ? bw >= bh
      : Math.min(dLeft, dRight) <= Math.min(dBot, dTop);

  if (isHorizontalOrient) {
    // Full height of horizontal bus / right-left face (up to 256λ — never arbitrarily shrink wide power buses!)
    const width = Math.max(minW, Math.min(MAX_WIRE_WIDTH_LAMBDA, Math.round(bh)));
    const halfLow = Math.floor(width / 2);
    const halfHigh = width - halfLow;
    const flushY = bh === width ? by1 + halfLow : Math.round((by1 + by2) / 2);

    // For wide buses (w > 8), buildManhattanWireBoxes uses flush outer tips so anchor sits RIGHT on the edge (bx1 or bx2)!
    // For narrow wires (w <= 8), anchor is inset by halfLow/halfHigh so the cap lands flush on bx1/bx2.
    const leftEdgeAnchor = width > 8 ? bx1 : bx1 + halfLow;
    const rightEdgeAnchor = width > 8 ? bx2 : Math.max(leftEdgeAnchor, bx2 - halfHigh);
    const tipZone = Math.max(4, Math.min(24, bw * 0.28));

    let ax = Math.round(cursorPt.x);
    if (dLeft <= tipZone && dLeft <= dRight) {
      ax = leftEdgeAnchor;
    } else if (dRight <= tipZone) {
      ax = rightEdgeAnchor;
    }
    return {
      layer: box.layer,
      width,
      anchor: { x: ax, y: flushY },
      bendMode: 'hv',
    };
  }

  // Vertical bus / top-bottom face -> exact full width bw (up to 256λ)!
  const width = Math.max(minW, Math.min(MAX_WIRE_WIDTH_LAMBDA, Math.round(bw)));
  const halfLow = Math.floor(width / 2);
  const halfHigh = width - halfLow;
  const flushX = bw === width ? bx1 + halfLow : Math.round((bx1 + bx2) / 2);

  const botEdgeAnchor = width > 8 ? by1 : by1 + halfLow;
  const topEdgeAnchor = width > 8 ? by2 : Math.max(botEdgeAnchor, by2 - halfHigh);
  const tipZone = Math.max(4, Math.min(24, bh * 0.28));

  let ay = Math.round(cursorPt.y);
  if (dBot <= tipZone && dBot <= dTop) {
    ay = botEdgeAnchor;
  } else if (dTop <= tipZone) {
    ay = topEdgeAnchor;
  }
  return {
    layer: box.layer,
    width,
    anchor: { x: flushX, y: ay },
    bendMode: 'vh',
  };
}

const VIA_BETWEEN_ROUTABLE: LayerId[] = [
  'contact', // poly <-> metal1
  'via1',    // metal1 <-> metal2
  'via2',    // metal2 <-> metal3
  'via3',    // metal3 <-> metal4
  'via4',    // metal4 <-> metal5
  'via5',    // metal5 <-> metal6
];

export function buildManhattanWireBoxes(
  pA: { x: number; y: number },
  pB: { x: number; y: number },
  layer: LayerId,
  width: number,
  bendMode: 'hv' | 'vh',
  idPrefix: string,
  startFlush = false
): LayoutBox[] {
  const w = Math.max(2, Math.round(width));
  const halfLow = Math.floor(w / 2);
  const halfHigh = w - halfLow;
  const out: LayoutBox[] = [];
  let idx = 0;

  // Narrow signal wires (w <= 8) wrap contact centers with square end-caps on both ends.
  // Wide buses (w > 8) terminate FLUSH at the cursor tip (extEnd = false -> zero wild +32λ overshoot!)
  // and flush at the starting box edge when startFlush = true, while chained waypoints & interior 90° L-corners
  // extend cleanly by halfLow/halfHigh so elbows have ZERO missing corner notch!
  const extStartOuter = w <= 8 ? true : !startFlush;
  const extEndOuter = w <= 8;

  const pushSeg = (
    xA: number,
    yA: number,
    xB: number,
    yB: number,
    extStart: boolean,
    extEnd: boolean
  ) => {
    if (xA === xB && yA === yB) return;
    if (yA === yB) {
      const goingRight = xB >= xA;
      const x1 = goingRight
        ? xA - (extStart ? halfLow : 0)
        : xB - (extEnd ? halfLow : 0);
      const x2 = goingRight
        ? xB + (extEnd ? halfHigh : 0)
        : xA + (extStart ? halfHigh : 0);
      out.push({
        id: `${idPrefix}-${idx++}`,
        layer,
        x1,
        x2,
        y1: yA - halfLow,
        y2: yA + halfHigh,
      });
    } else if (xA === xB) {
      const goingUp = yB >= yA;
      const y1 = goingUp
        ? yA - (extStart ? halfLow : 0)
        : yB - (extEnd ? halfLow : 0);
      const y2 = goingUp
        ? yB + (extEnd ? halfHigh : 0)
        : yA + (extStart ? halfHigh : 0);
      out.push({
        id: `${idPrefix}-${idx++}`,
        layer,
        x1: xA - halfLow,
        x2: xA + halfHigh,
        y1,
        y2,
      });
    }
  };

  if (pA.x === pB.x || pA.y === pB.y) {
    pushSeg(pA.x, pA.y, pB.x, pB.y, extStartOuter, extEndOuter);
  } else if (bendMode === 'hv') {
    // Seg 1 ends at corner (extend end to fill outer corner); Seg 2 starts at corner (extend start to fill corner)
    pushSeg(pA.x, pA.y, pB.x, pA.y, extStartOuter, true);
    pushSeg(pB.x, pA.y, pB.x, pB.y, true, extEndOuter);
  } else {
    pushSeg(pA.x, pA.y, pA.x, pB.y, extStartOuter, true);
    pushSeg(pA.x, pB.y, pB.x, pB.y, true, extEndOuter);
  }
  return out;
}

function buildAutoViaTransitionBoxes(
  cx: number,
  cy: number,
  fromLayer: LayerId,
  toLayer: LayerId,
  tech: TechFile,
  idPrefix: string
): LayoutBox[] {
  const cutSize = Math.max(2, tech.drcRules.via1SizeLambda || 2);
  const halfCut = Math.floor(cutSize / 2);
  const out: LayoutBox[] = [];
  let idx = 0;

  // Support stepping straight up from N-Diff / P-Diff -> Contact -> Metal 1 (and higher!)
  if (fromLayer === 'ndiff' || fromLayer === 'pdiff') {
    const iTo = ROUTABLE_STACK.indexOf(toLayer);
    if (iTo < 1) return []; // must target metal1 or higher
    const diffPadHalf = Math.max(2, halfCut + (tech.drcRules.contactEnclosureDiffLambda || 1));
    out.push({
      id: `${idPrefix}-diff-${idx++}`,
      layer: fromLayer,
      x1: cx - diffPadHalf,
      y1: cy - diffPadHalf,
      x2: cx + diffPadHalf,
      y2: cy + diffPadHalf,
    });
    out.push({
      id: `${idPrefix}-cont-${idx++}`,
      layer: 'contact',
      x1: cx - halfCut,
      y1: cy - halfCut,
      x2: cx - halfCut + cutSize,
      y2: cy - halfCut + cutSize,
    });
    const m1PadHalf = Math.max(
      Math.ceil((tech.layers.metal1.minWidthLambda || 3) / 2),
      halfCut + 1
    );
    out.push({
      id: `${idPrefix}-m1-${idx++}`,
      layer: 'metal1',
      x1: cx - m1PadHalf,
      y1: cy - m1PadHalf,
      x2: cx + m1PadHalf,
      y2: cy + m1PadHalf,
    });
    if (iTo > 1) {
      out.push(
        ...buildAutoViaTransitionBoxes(
          cx,
          cy,
          'metal1',
          toLayer,
          tech,
          `${idPrefix}-up`
        )
      );
    }
    return out;
  }

  const iFrom = ROUTABLE_STACK.indexOf(fromLayer);
  const iTo = ROUTABLE_STACK.indexOf(toLayer);
  if (iFrom < 0 || iTo < 0 || iFrom === iTo) return [];

  const lo = Math.min(iFrom, iTo);
  const hi = Math.max(iFrom, iTo);

  for (let s = lo; s <= hi; s++) {
    const lid = ROUTABLE_STACK[s];
    const padHalf = Math.max(
      Math.ceil((tech.layers[lid].minWidthLambda || 3) / 2),
      halfCut + 1
    );
    out.push({
      id: `${idPrefix}-pad-${idx++}`,
      layer: lid,
      x1: cx - padHalf,
      y1: cy - padHalf,
      x2: cx + padHalf,
      y2: cy + padHalf,
    });
    if (s < hi) {
      const viaLid = VIA_BETWEEN_ROUTABLE[s];
      out.push({
        id: `${idPrefix}-via-${idx++}`,
        layer: viaLid,
        x1: cx - halfCut,
        y1: cy - halfCut,
        x2: cx - halfCut + cutSize,
        y2: cy - halfCut + cutSize,
      });
    }
  }
  return out;
}

/**
 * Smart Multi-Via Array Generator ("O" shortcut):
 * Inspects all overlapping conductive layers at `pt` (e.g. Metal1 ∩ Metal2, Poly/Diff ∩ Metal1),
 * computes the exact overlap rectangle, and fills it with the maximum DRC-clean N×M contact/via matrix!
 */
function buildMultiViaArrayAtPoint(
  pt: { x: number; y: number },
  boxes: LayoutBox[],
  visibleLayers: Record<LayerId, boolean>,
  tech: TechFile
): { viaLayer: LayerId; cuts: LayoutBox[]; cols: number; rows: number } | null {
  const viaPairs: Array<{ bot: LayerId[]; top: LayerId; via: LayerId }> = [
    { bot: ['metal5'], top: 'metal6', via: 'via5' },
    { bot: ['metal4'], top: 'metal5', via: 'via4' },
    { bot: ['metal3'], top: 'metal4', via: 'via3' },
    { bot: ['metal2'], top: 'metal3', via: 'via2' },
    { bot: ['metal1'], top: 'metal2', via: 'via1' },
    { bot: ['poly', 'ndiff', 'pdiff', 'ntap', 'ptap'], top: 'metal1', via: 'contact' },
  ];

  const atPt = boxes.filter((b) => {
    if (!visibleLayers[b.layer]) return false;
    const x1 = Math.min(b.x1, b.x2);
    const x2 = Math.max(b.x1, b.x2);
    const y1 = Math.min(b.y1, b.y2);
    const y2 = Math.max(b.y1, b.y2);
    return pt.x >= x1 && pt.x <= x2 && pt.y >= y1 && pt.y <= y2;
  });

  for (const pair of viaPairs) {
    const topBox = atPt.find((b) => b.layer === pair.top);
    const botBox = atPt.find((b) => pair.bot.includes(b.layer));
    if (!topBox || !botBox) continue;

    const ix1 = Math.max(Math.min(topBox.x1, topBox.x2), Math.min(botBox.x1, botBox.x2));
    const iy1 = Math.max(Math.min(topBox.y1, topBox.y2), Math.min(botBox.y1, botBox.y2));
    const ix2 = Math.min(Math.max(topBox.x1, topBox.x2), Math.max(botBox.x1, botBox.x2));
    const iy2 = Math.min(Math.max(topBox.y1, topBox.y2), Math.max(botBox.y1, botBox.y2));

    const cutSize = Math.max(2, tech.drcRules.via1SizeLambda || 2);
    const enc = Math.max(1, tech.drcRules.via1EnclosureMetal1Lambda || 1);
    const minSp = Math.max(2, tech.layers[pair.via]?.minSpacingLambda || 3);

    const innerW = ix2 - ix1 - 2 * enc;
    const innerH = iy2 - iy1 - 2 * enc;
    if (innerW < cutSize || innerH < cutSize) continue;

    const pitch = cutSize + minSp;
    const cols = Math.max(1, Math.floor((innerW - cutSize) / pitch) + 1);
    const rows = Math.max(1, Math.floor((innerH - cutSize) / pitch) + 1);
    const spanW = (cols - 1) * pitch + cutSize;
    const spanH = (rows - 1) * pitch + cutSize;
    const startX = Math.round(ix1 + enc + (innerW - spanW) / 2);
    const startY = Math.round(iy1 + enc + (innerH - spanH) / 2);

    const existingVias = boxes.filter((b) => b.layer === pair.via);
    const cuts: LayoutBox[] = [];
    const uid = `mva-${Date.now().toString(36)}`;
    let idx = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx1 = startX + c * pitch;
        const cy1 = startY + r * pitch;
        const cx2 = cx1 + cutSize;
        const cy2 = cy1 + cutSize;
        const overlapsExisting = existingVias.some((ev) => {
          const ex1 = Math.min(ev.x1, ev.x2);
          const ex2 = Math.max(ev.x1, ev.x2);
          const ey1 = Math.min(ev.y1, ev.y2);
          const ey2 = Math.max(ev.y1, ev.y2);
          return !(cx2 + minSp <= ex1 || cx1 - minSp >= ex2 || cy2 + minSp <= ey1 || cy1 - minSp >= ey2);
        });
        if (!overlapsExisting) {
          cuts.push({
            id: `${uid}-${idx++}`,
            layer: pair.via,
            x1: cx1,
            y1: cy1,
            x2: cx2,
            y2: cy2,
          });
        }
      }
    }

    if (cuts.length > 0) {
      return { viaLayer: pair.via, cuts, cols, rows };
    }
  }
  return null;
}

/**
 * Computes DRC-clean multi-via arrays for any adjacent-layer overlaps involving `selectedIds`
 * (so users can select two crossing metals or a pad and click "Via Array (O)" directly!).
 */
function buildMultiViaArraysForSelectedBoxes(
  selectedIds: string[],
  boxes: LayoutBox[],
  visibleLayers: Record<LayerId, boolean>,
  tech: TechFile
): { viaLayer: LayerId; cuts: LayoutBox[]; countRegions: number } | null {
  if (selectedIds.length === 0) return null;
  const selSet = new Set(selectedIds);
  const selBoxes = boxes.filter((b) => selSet.has(b.id) && visibleLayers[b.layer]);
  if (selBoxes.length === 0) return null;

  const viaPairs: Array<{ bot: LayerId[]; top: LayerId; via: LayerId }> = [
    { bot: ['metal5'], top: 'metal6', via: 'via5' },
    { bot: ['metal4'], top: 'metal5', via: 'via4' },
    { bot: ['metal3'], top: 'metal4', via: 'via3' },
    { bot: ['metal2'], top: 'metal3', via: 'via2' },
    { bot: ['metal1'], top: 'metal2', via: 'via1' },
    { bot: ['poly', 'ndiff', 'pdiff', 'ntap', 'ptap'], top: 'metal1', via: 'contact' },
  ];

  const allCuts: LayoutBox[] = [];
  let firstViaLayer: LayerId | null = null;
  let countRegions = 0;
  const workingBoxes = [...boxes];

  for (const sb of selBoxes) {
    const sx1 = Math.min(sb.x1, sb.x2);
    const sx2 = Math.max(sb.x1, sb.x2);
    const sy1 = Math.min(sb.y1, sb.y2);
    const sy2 = Math.max(sb.y1, sb.y2);

    for (const other of boxes) {
      if (other.id === sb.id || !visibleLayers[other.layer]) continue;
      // Check if (sb, other) form an adjacent via pair
      const pair = viaPairs.find(
        (p) =>
          (sb.layer === p.top && p.bot.includes(other.layer)) ||
          (other.layer === p.top && p.bot.includes(sb.layer))
      );
      if (!pair) continue;

      const ox1 = Math.min(other.x1, other.x2);
      const ox2 = Math.max(other.x1, other.x2);
      const oy1 = Math.min(other.y1, other.y2);
      const oy2 = Math.max(other.y1, other.y2);
      const ix1 = Math.max(sx1, ox1);
      const iy1 = Math.max(sy1, oy1);
      const ix2 = Math.min(sx2, ox2);
      const iy2 = Math.min(sy2, oy2);
      if (ix2 - ix1 < 4 || iy2 - iy1 < 4) continue;

      const midPt = { x: (ix1 + ix2) / 2, y: (iy1 + iy2) / 2 };
      const res = buildMultiViaArrayAtPoint(midPt, workingBoxes, visibleLayers, tech);
      if (res && res.cuts.length > 0) {
        if (!firstViaLayer) firstViaLayer = res.viaLayer;
        allCuts.push(...res.cuts);
        workingBoxes.push(...res.cuts);
        countRegions++;
      }
    }
  }

  if (allCuts.length === 0 || !firstViaLayer) return null;
  return { viaLayer: firstViaLayer, cuts: allCuts, countRegions };
}

interface LayoutCanvasProps {
  lang: Language;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  tech: TechFile;
  activeLayer: LayerId;
  visibleLayers: Record<LayerId, boolean>;
  activeTool: EditorTool;
  autoPaintOnBox: boolean;
  mosfets: ExtractedMosfet[];
  nets: ExtractedNet[];
  drcViolations: DrcViolation[];
  highlightedNetId: string | null;
  highlightedMosfetId: string | null;
  highlightedDrcId: string | null;
  showTransistorOverlay: boolean;
  showDrcOverlay: boolean;
  showGridNumbers: boolean;
  fitRequestKey?: number;
  vddVoltage?: number;
  flylines?: RatsnestFlyline[];
  showFlylines?: boolean;
  highlightedFlylineId?: string | null;
  // True Hierarchy & Edit-in-Place Props
  instances?: CellInstance[];
  cellLibrary?: Record<string, CellDefinition>;
  editStack?: EditContextFrame[];
  dimmedContextBoxes?: LayoutBox[];
  liveMasterInstanceCount?: number;
  hierarchyDisplayMode?: HierarchyDisplayMode;
  onToggleHierarchyDisplayMode?: (mode: HierarchyDisplayMode) => void;
  selectedInstanceId?: string | null;
  onSelectInstanceId?: (id: string | null) => void;
  onEnterEditInPlace?: (inst: CellInstance, col: number, row: number) => void;
  onPopEditInPlace?: () => void;
  onUpdateInstances?: (
    nextInstances: CellInstance[],
    nextLibrary?: Record<string, CellDefinition>
  ) => void;
  onUpdateInstancesLive?: (nextInstances: CellInstance[]) => void;
  onPlaceHierarchicalSubcell?: (
    cell: SubcircuitCell,
    x: number,
    y: number,
    transform: PlacementTransform,
    labelMode: SubcircuitLabelMode
  ) => void;
  onMakeSubcellFromSelection?: (
    selectedBoxIds: string[],
    cellName: string,
    selectedInstanceIds?: string[],
    selectedLabelIds?: string[]
  ) => void;
  onFlattenInstance?: (instanceId: string) => void;
  onMakeInstanceUnique?: (instanceId: string) => void;
  /** Opens RTL Synthesizer in Incremental Macro Re-Spin mode for an RTL Hard Macro master */
  onEditRtlMacro?: (cellId: string) => void;
  /** Live post-placement PCell parameter editing hooks (hierarchical SREF/AREF & grouped SDL PCells!) */
  onUpdatePCellInstance?: (
    instanceId: string,
    nextParams: AnyPCellParams,
    scope: 'this' | 'all'
  ) => void;
  onUpdateGroupedPCell?: (groupId: string, nextParams: AnyPCellParams) => string[] | null;
  // Physical Sign-Off, Live DRC Halo & 2D Cross-Section Cut Line
  signoffReport?: SignoffReport;
  signoffHeatmapMode?: 'none' | 'latchup' | 'density';
  crossSectionCut?: CrossSectionCut | null;
  onChangeCrossSectionCut?: (cut: CrossSectionCut | null) => void;
  focusRectRequest?: { rect: Rect; key: number } | null;
  showDrcHalo?: boolean;
  canvasColors?: CanvasSurfaceColors;
  onActiveLayerChange?: (layer: LayerId) => void;
  onActiveToolChange?: (tool: EditorTool) => void;
  onOpenTechModal?: () => void;
  magicBox: Rect | null;
  placingCell: SubcircuitCell | null;
  placingOptions: { asGroup: boolean; labelMode: SubcircuitLabelMode };
  onCancelPlaceCell: () => void;
  onSaveSelectionAsCell?: (boxes: LayoutBox[], labels: LayoutLabel[]) => void;
  onMagicBoxChange: (rect: Rect | null) => void;
  onAddBox: (box: Omit<LayoutBox, 'id'>) => void;
  onUpdateBoxes: (boxes: LayoutBox[]) => void;
  onUpdateLabels: (labels: LayoutLabel[]) => void;
  onCommitBoxesMove: (
    beforeBoxes: LayoutBox[],
    afterBoxes: LayoutBox[],
    beforeLabels?: LayoutLabel[],
    afterLabels?: LayoutLabel[],
    beforeInstances?: CellInstance[],
    afterInstances?: CellInstance[]
  ) => void;
  onDeleteBoxIds: (ids: string[]) => void;
  onEraseInRect: (rect: Rect, onlyActiveLayer: boolean) => void;
  onAddLabel: (x: number, y: number, layer: LayerId) => void;
  onDeleteLabel: (id: string) => void;
  onDeleteSelection?: (boxIds: string[], labelIds: string[], instIds?: string[]) => void;
  onSelectNet: (netId: string | null) => void;
  onCursorMove: (pos: { x: number; y: number }) => void;
  disableShortcuts?: boolean;
  zenMode?: boolean;
  shannonMode?: boolean;
  /** Da Vinci Codex Mode ("Codex Silicii") — Florentine parchment, mineral glazes & quill ink */
  daVinciMode?: boolean;
  /** Neon Grid Mode — Cyber-holographic electric laser-grid silicon canvas & trace pulses */
  neonGridMode?: boolean;
  /** Storm & Leaves Mode — Gentle rain, surface ripples, occasional lightning & drifting leaves */
  stormMode?: boolean;
  /** Optional custom lab / university / author name for Da Vinci folio colophon */
  daVinciLabName?: string;
  /** Optional custom course / note subtitle for Da Vinci folio colophon */
  daVinciSubtitle?: string;
  /** Live DC Operating Point Back-Annotation overlay (Id, gm/Id, Vov, SAT/SUBTH/LIN/OFF on MOSFETs) */
  showDcOpOverlay?: boolean;
  dcOpOverlay?: DcOpResult | null;
  /** Live Analog Sense X-Ray overlay (Symmetry centroids, inter-net C_c coupling arcs, dummy/LOD edges) */
  analogSenseMode?: boolean;
  analogSenseReport?: AnalogSenseReport | null;
  /** Live Replay SPICE on Silicon transient playback frame, summary & overlay options */
  spiceReplayFrame?: SpiceReplayFrame | null;
  spiceReplaySummary?: SpiceReplaySummary | null;
  spiceReplayOptions?: SpiceReplayOptions;
  /** Active cell name for Da Vinci folio cartouche */
  cellName?: string;
  passives?: ExtractedPassive[];
  simResult?: SimResult;
  simInputMap?: Record<string, boolean>;
  shannonInputNets?: string[];
  onToggleSimInput?: (netName: string) => void;
  /** Experimental removable fun mode settings: dust puffs, critters/pulses, foley, sparkles & confetti */
  arcadeSettings?: ArcadeFxSettings;
  lvsStatus?: string;
  /** True on portrait phones (<768px) and compact landscape phones (<520px height) */
  isCompactMobile?: boolean;
  /** True while a full-screen 3D/Fab/Litho/SEM/Schematic modal covers the canvas — sleeps all 2D rAF loops at 0% CPU/GPU */
  suspendBackgroundLoops?: boolean;
}

export const LayoutCanvas: React.FC<LayoutCanvasProps> = ({
  lang,
  boxes,
  labels,
  tech,
  activeLayer,
  visibleLayers,
  activeTool,
  autoPaintOnBox,
  mosfets,
  nets,
  drcViolations,
  highlightedNetId,
  highlightedMosfetId,
  highlightedDrcId,
  showTransistorOverlay,
  showDrcOverlay,
  showGridNumbers,
  fitRequestKey = 0,
  vddVoltage,
  flylines = [],
  showFlylines = false,
  highlightedFlylineId = null,
  instances = [],
  cellLibrary = {},
  editStack = [],
  dimmedContextBoxes = [],
  liveMasterInstanceCount = 0,
  hierarchyDisplayMode = 'expanded',
  onToggleHierarchyDisplayMode,
  selectedInstanceId = null,
  onSelectInstanceId,
  onEnterEditInPlace,
  onPopEditInPlace,
  onUpdateInstances,
  onUpdateInstancesLive,
  onPlaceHierarchicalSubcell,
  onMakeSubcellFromSelection,
  onFlattenInstance,
  onMakeInstanceUnique,
  onEditRtlMacro,
  onUpdatePCellInstance,
  onUpdateGroupedPCell,
  signoffReport,
  signoffHeatmapMode = 'none',
  crossSectionCut = null,
  onChangeCrossSectionCut,
  focusRectRequest = null,
  showDrcHalo = true,
  canvasColors,
  onActiveLayerChange,
  onActiveToolChange,
  onOpenTechModal,
  magicBox,
  placingCell,
  placingOptions,
  onCancelPlaceCell,
  onSaveSelectionAsCell,
  onMagicBoxChange,
  onAddBox,
  onUpdateBoxes,
  onUpdateLabels,
  onCommitBoxesMove,
  onDeleteBoxIds,
  onEraseInRect,
  onAddLabel,
  onDeleteLabel,
  onDeleteSelection,
  onSelectNet,
  onCursorMove,
  disableShortcuts = false,
  zenMode = false,
  shannonMode = false,
  daVinciMode = false,
  neonGridMode = false,
  stormMode = false,
  daVinciLabName = '',
  daVinciSubtitle = '',
  showDcOpOverlay = false,
  dcOpOverlay = null,
  analogSenseMode = false,
  analogSenseReport = null,
  spiceReplayFrame = null,
  spiceReplaySummary = null,
  spiceReplayOptions,
  cellName = 'CMOS_CELL',
  passives = [],
  simResult,
  simInputMap,
  shannonInputNets = [],
  onToggleSimInput,
  arcadeSettings = DEFAULT_ARCADE_FX_SETTINGS,
  lvsStatus,
  isCompactMobile = false,
  suspendBackgroundLoops = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const arcadeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showMobileGeoEdit, setShowMobileGeoEdit] = useState<boolean>(false);
  const [isPCellEditorOpen, setIsPCellEditorOpen] = useState<boolean>(false);
  const [pcellEditScope, setPCellEditScope] = useState<'this' | 'all'>('this');
  const isTouchPrimaryNow = () =>
    typeof window !== 'undefined' &&
    (Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
      Boolean(window.matchMedia?.('(hover: none)').matches));
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(isTouchPrimaryNow);
  const [mobileMultiSelect, setMobileMultiSelect] = useState<boolean>(false);
  const [longPressRing, setLongPressRing] = useState<{ x: number; y: number } | null>(null);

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

  const showTouchMultiUi = isCompactMobile && isTouchDevice;

  useEffect(() => {
    if (activeTool !== 'select' || placingCell) {
      setMobileMultiSelect(false);
    }
  }, [activeTool, placingCell]);

  const [zoom, setZoom] = useState<number>(18);
  const [showLodHelp, setShowLodHelp] = useState<boolean>(false);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 140, y: 580 });

  // Shannon Switch View transition & blade animation state — runs ONLY for ~200ms on enter/toggle, then stops (0% idle CPU!)
  const shannonAnimRef = useRef<{ progress: Map<string, number>; reveal: number; wasActive: boolean }>({
    progress: new Map(),
    reveal: 0,
    wasActive: false,
  });
  const [shannonTick, setShannonTick] = useState<number>(0);
  const [shannonHoverTarget, setShannonHoverTarget] = useState<{
    kind: 'port' | 'mosfet';
    id: string;
    netName: string;
  } | null>(null);

  useEffect(() => {
    if (!shannonMode) {
      shannonAnimRef.current.wasActive = false;
      shannonAnimRef.current.reveal = 0;
      setShannonHoverTarget(null);
      return;
    }
    if (suspendBackgroundLoops) return;
    const anim = shannonAnimRef.current;
    const prog = anim.progress;
    const motionDisabled =
      document.documentElement.getAttribute('data-ui-motion') === 'off' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (motionDisabled) {
      anim.wasActive = true;
      anim.reveal = 1;
      for (const m of mosfets) {
        prog.set(m.id, simResult?.mosfetStates[m.id] === 'ON' ? 1 : 0);
      }
      setShannonTick((t) => (t + 1) & 0xffff);
      return;
    }
    let needsAnim = false;
    if (!anim.wasActive) {
      anim.wasActive = true;
      anim.reveal = 0;
      needsAnim = true;
    }
    for (const m of mosfets) {
      const target = simResult?.mosfetStates[m.id] === 'ON' ? 1 : 0;
      if (!prog.has(m.id)) {
        prog.set(m.id, target);
      } else if (Math.abs(target - prog.get(m.id)!) >= 0.01) {
        needsAnim = true;
      }
    }
    if (!needsAnim) return;

    let rafId = 0;
    let lastTime = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      const rate = Math.min(1, dt * 16);
      let anyMoving = false;
      if (anim.reveal < 1) {
        const diff = 1 - anim.reveal;
        if (diff < 0.015) {
          anim.reveal = 1;
        } else {
          anim.reveal += diff * rate;
          anyMoving = true;
        }
      }
      for (const m of mosfets) {
        const target = simResult?.mosfetStates[m.id] === 'ON' ? 1 : 0;
        const cur = prog.has(m.id) ? prog.get(m.id)! : target;
        const diff = target - cur;
        if (Math.abs(diff) < 0.015) {
          prog.set(m.id, target);
        } else {
          prog.set(m.id, cur + diff * rate);
          anyMoving = true;
        }
      }
      setShannonTick((t) => (t + 1) & 0xffff);
      if (anyMoving) {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [shannonMode, mosfets, simResult, suspendBackgroundLoops]);

  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Magic-style 2-step corner anchor:
  // Left-click sets anchorPoint (no need to hold button!).
  // Moving mouse updates hoverPoint.
  // Right-click (or second Left-click) decides the opposite corner!
  const [anchorPoint, setAnchorPoint] = useState<{ x: number; y: number } | null>(null);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [mouseDownPoint, setMouseDownPoint] = useState<{ x: number; y: number } | null>(null);

  const [selectedBoxIds, setSelectedBoxIds] = useState<string[]>([]);
  const [selectedInstanceIds, setSelectedInstanceIds] = useState<string[]>([]);
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [draggingLabelId, setDraggingLabelId] = useState<string | null>(null);
  const [viaArrayMode, setViaArrayMode] = useState<boolean>(false);
  const [overlappingBoxIds, setOverlappingBoxIds] = useState<string[]>([]);
  const [cycleOnMouseUpId, setCycleOnMouseUpId] = useState<string | null>(null);
  const [moveStartLambda, setMoveStartLambda] = useState<{ x: number; y: number } | null>(null);
  const [moveInitialBoxes, setMoveInitialBoxes] = useState<LayoutBox[]>([]);
  const [moveInitialLabels, setMoveInitialLabels] = useState<LayoutLabel[]>([]);
  const [moveInitialInstances, setMoveInitialInstances] = useState<CellInstance[]>([]);
  const [moveAssocLabelIds, setMoveAssocLabelIds] = useState<Set<string>>(new Set());
  const [dragPreviewDelta, setDragPreviewDelta] = useState<{ dx: number; dy: number } | null>(null);
  const dragMoveTargetRef = useRef<{ boxIds: Set<string>; instIds: Set<string> }>({
    boxIds: new Set(),
    instIds: new Set(),
  });
  const dragOriginRef = useRef<{
    boxes: LayoutBox[];
    labels: LayoutLabel[];
    instances: CellInstance[];
  } | null>(null);
  const lastInternalInstSyncRef = useRef<string | null | undefined>(undefined);

  const syncSelectedInstances = useCallback(
    (nextIds: string[]) => {
      setSelectedInstanceIds(nextIds);
      const primary = nextIds.length === 1 ? nextIds[0] : null;
      lastInternalInstSyncRef.current = primary;
      onSelectInstanceId?.(primary);
    },
    [onSelectInstanceId]
  );

  // Sync external single-instance selection (e.g. clicking in Hierarchy sidebar or placing a new cell)
  useEffect(() => {
    if (selectedInstanceId === lastInternalInstSyncRef.current) return;
    lastInternalInstSyncRef.current = selectedInstanceId;
    if (!selectedInstanceId) {
      setSelectedInstanceIds([]);
      return;
    }
    const inst = instances.find((i) => i.id === selectedInstanceId);
    if (inst?.groupId) {
      const gid = inst.groupId;
      setSelectedBoxIds(boxes.filter((b) => b.groupId === gid).map((b) => b.id));
      setSelectedInstanceIds(instances.filter((i) => i.groupId === gid).map((i) => i.id));
      setSelectedLabelIds(labels.filter((l) => l.groupId === gid).map((l) => l.id));
    } else {
      setSelectedInstanceIds([selectedInstanceId]);
      setSelectedBoxIds([]);
      setSelectedLabelIds([]);
    }
  }, [selectedInstanceId, boxes, instances, labels]);

  // Remove deleted instances from multi-selection automatically
  useEffect(() => {
    if (selectedInstanceIds.length > 0) {
      const validIds = new Set(instances.map((i) => i.id));
      const filtered = selectedInstanceIds.filter((id) => validIds.has(id));
      if (filtered.length !== selectedInstanceIds.length) {
        syncSelectedInstances(filtered);
      }
    }
  }, [instances, selectedInstanceIds, syncSelectedInstances]);

  const getGroupMembers = useCallback(
    (gid: string) => ({
      boxIds: boxes.filter((b) => b.groupId === gid).map((b) => b.id),
      instIds: instances.filter((i) => i.groupId === gid).map((i) => i.id),
      labelIds: labels.filter((l) => l.groupId === gid).map((l) => l.id),
    }),
    [boxes, instances, labels]
  );
  const [activeResizeHandle, setActiveResizeHandle] = useState<ResizeHandle | null>(null);
  const [hoveredResizeHandle, setHoveredResizeHandle] = useState<ResizeHandle | null>(null);
  const [activeStretchEdge, setActiveStretchEdge] = useState<'n' | 's' | 'e' | 'w' | null>(null);
  const [hoveredStretchEdge, setHoveredStretchEdge] = useState<'n' | 's' | 'e' | 'w' | null>(null);
  const [stretchInitBounds, setStretchInitBounds] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  // Interactive Multi-Layer Wire Routing + Auto-Via + Interactive Continue-Wire + Smart Pin Assist State
  const [wireAnchor, setWireAnchor] = useState<{ x: number; y: number } | null>(null);
  const [wireStartFlush, setWireStartFlush] = useState<boolean>(false);
  const [wireStartViaBoxes, setWireStartViaBoxes] = useState<LayoutBox[]>([]);
  const [wireBendMode, setWireBendMode] = useState<'hv' | 'vh'>('hv');
  const [wireWidthOverride, setWireWidthOverride] = useState<number | null>(null);
  const [wireAutoPick, setWireAutoPick] = useState<boolean>(true);
  const [smartPinAssist, setSmartPinAssist] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('vlsi-studio-smart-pin-assist-v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [altBypassHeld, setAltBypassHeld] = useState<boolean>(false);
  const [pendingDropStitch, setPendingDropStitch] = useState<PlacementPinAssistResult | null>(null);
  const dropStitchTimerRef = useRef<number | null>(null);
  const prevActiveToolRef = useRef<EditorTool>(activeTool);

  useEffect(() => {
    try {
      window.localStorage.setItem('vlsi-studio-smart-pin-assist-v1', smartPinAssist ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [smartPinAssist]);

  // Track Alt key globally for instant zero-friction freehand magnet bypass
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltBypassHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltBypassHeld(false);
    };
    const onBlur = () => setAltBypassHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const offerDropStitch = useCallback((assist: PlacementPinAssistResult | null) => {
    if (dropStitchTimerRef.current !== null) {
      window.clearTimeout(dropStitchTimerRef.current);
      dropStitchTimerRef.current = null;
    }
    if (!assist || assist.pairs.length === 0) {
      setPendingDropStitch(null);
      return;
    }
    setPendingDropStitch(assist);
    dropStitchTimerRef.current = window.setTimeout(() => {
      setPendingDropStitch(null);
      dropStitchTimerRef.current = null;
    }, 9000);
  }, []);

  useEffect(() => {
    return () => {
      if (dropStitchTimerRef.current !== null) {
        window.clearTimeout(dropStitchTimerRef.current);
      }
    };
  }, []);

  const availableRoutableLayers = useMemo(() => {
    const activeSet = new Set(getActiveLayersForTech(tech));
    return ROUTABLE_STACK.filter((l) => activeSet.has(l));
  }, [tech]);

  const wireLayer: LayerId = useMemo(() => {
    if (availableRoutableLayers.includes(activeLayer)) return activeLayer;
    if (activeLayer === 'ndiff' || activeLayer === 'pdiff') return activeLayer;
    return 'metal1';
  }, [availableRoutableLayers, activeLayer]);

  const wireWidthLambda = useMemo(() => {
    const minW = Math.max(2, tech.layers[wireLayer]?.minWidthLambda || 3);
    return wireWidthOverride !== null ? Math.max(minW, wireWidthOverride) : minW;
  }, [tech.layers, wireLayer, wireWidthOverride]);

  // Find the best existing continuable shape under a lambda point (interactive wire-continue)
  const findContinuableBoxAt = useCallback(
    (pt: { x: number; y: number }, preferredLayer?: LayerId): LayoutBox | null => {
      const hits: LayoutBox[] = [];
      for (const b of boxes) {
        if (!visibleLayers[b.layer]) continue;
        if (!CONTINUABLE_LAYERS.includes(b.layer)) continue;
        // Never treat calibrated Poly resistor bodies or wide MIM capacitor plates as wires to continue at full width
        if (b.isResistorBody || b.passiveMeta?.topology === 'mim') continue;
        const x1 = Math.min(b.x1, b.x2);
        const x2 = Math.max(b.x1, b.x2);
        const y1 = Math.min(b.y1, b.y2);
        const y2 = Math.max(b.y1, b.y2);
        if (pt.x >= x1 && pt.x <= x2 && pt.y >= y1 && pt.y <= y2) {
          hits.push(b);
        }
      }
      if (hits.length === 0) return null;
      // If active/preferred routable layer is directly under the cursor, prefer it first
      if (preferredLayer && CONTINUABLE_LAYERS.includes(preferredLayer)) {
        const prefHit = hits.find((h) => h.layer === preferredLayer);
        if (prefHit) return prefHit;
      }
      // Otherwise choose highest-priority layer (Metal 6 -> Metal 1 -> Poly -> Diff)
      hits.sort(
        (a, b) =>
          CONTINUABLE_LAYERS.indexOf(a.layer) - CONTINUABLE_LAYERS.indexOf(b.layer)
      );
      return hits[0];
    },
    [boxes, visibleLayers]
  );

  // While routing an active wire, softly snap the endpoint flush onto any target shape on the SAME layer!
  const snapWireTargetPoint = useCallback(
    (
      pt: { x: number; y: number }
    ): { snappedPt: { x: number; y: number }; targetBox: LayoutBox | null } => {
      if (!wireAutoPick) return { snappedPt: pt, targetBox: null };
      for (let i = boxes.length - 1; i >= 0; i--) {
        const b = boxes[i];
        if (b.layer !== wireLayer || !visibleLayers[b.layer]) continue;
        const x1 = Math.min(b.x1, b.x2);
        const x2 = Math.max(b.x1, b.x2);
        const y1 = Math.min(b.y1, b.y2);
        const y2 = Math.max(b.y1, b.y2);
        if (pt.x >= x1 && pt.x <= x2 && pt.y >= y1 && pt.y <= y2) {
          const bw = x2 - x1;
          const bh = y2 - y1;
          // Small pad -> lock to pad center
          if (bw <= 8 && bh <= 8 && Math.abs(bw - bh) <= 2) {
            return {
              snappedPt: { x: x1 + Math.floor(bw / 2), y: y1 + Math.floor(bh / 2) },
              targetBox: b,
            };
          }
          // Wide metal blocks (both sides > 24λ): don't violently snap cursor to dead center; keep exact cursor!
          if (bw > 24 && bh > 24) {
            return { snappedPt: pt, targetBox: b };
          }
          // Horizontal target -> flush centerline Y
          if (bw > bh) {
            return {
              snappedPt: { x: pt.x, y: y1 + Math.floor(bh / 2) },
              targetBox: b,
            };
          }
          // Vertical target -> flush centerline X
          return {
            snappedPt: { x: x1 + Math.floor(bw / 2), y: pt.y },
            targetBox: b,
          };
        }
      }
      return { snappedPt: pt, targetBox: null };
    },
    [wireAutoPick, boxes, wireLayer, visibleLayers]
  );

  // Clear deleted labels from selectedLabelIds if removed externally
  useEffect(() => {
    if (selectedLabelIds.length > 0) {
      const validIds = new Set(labels.map((l) => l.id));
      const filtered = selectedLabelIds.filter((id) => validIds.has(id));
      if (filtered.length !== selectedLabelIds.length) {
        setSelectedLabelIds(filtered);
      }
    }
  }, [labels, selectedLabelIds]);

  // Copy/Paste Clipboard, Smart Guides, Array Dialog & Placement Transform
  const [clipboard, setClipboard] = useState<ClipboardData | null>(null);
  const [pasteStepCount, setPasteStepCount] = useState<number>(0);
  const [smartGuides, setSmartGuides] = useState<SmartGuideLine[]>([]);
  const [canvasToast, setCanvasToast] = useState<string | null>(null);
  const [showArrayPopover, setShowArrayPopover] = useState<boolean>(false);
  const [arrayCols, setArrayCols] = useState<number>(2);
  const [arrayRows, setArrayRows] = useState<number>(1);
  const [arrayGapX, setArrayGapX] = useState<number>(4);
  const [arrayGapY, setArrayGapY] = useState<number>(4);
  const [arrayLabelMode, setArrayLabelMode] = useState<ArrayLabelMode>('auto_number');
  const [placeTransform, setPlaceTransform] = useState<PlacementTransform>({
    flipX: false,
    flipY: false,
    rot90: 0,
  });

  const showToast = useCallback((msg: string) => {
    setCanvasToast(msg);
    setTimeout(() => {
      setCanvasToast((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  // Reset placement transform whenever user picks a new subcircuit to place
  useEffect(() => {
    if (placingCell) {
      setPlaceTransform({ flipX: false, flipY: false, rot90: 0 });
      setAnchorPoint(null);
      setMouseDownPoint(null);
      setShowArrayPopover(false);
    }
  }, [placingCell]);

  const [rulerRect, setRulerRect] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  // Persistent Multi-Rulers (K to add, Shift+K to clear all)
  const [persistentRulers, setPersistentRulers] = useState<PersistentRuler[]>([]);
  // Hierarchical Instance Inline Array Popover
  const [showInstArrayPopover, setShowInstArrayPopover] = useState<boolean>(false);
  // Live 2D Cross-Section Cut Line Handle Dragging ('a' | 'b' | 'new')
  const [draggingCutHandle, setDraggingCutHandle] = useState<'a' | 'b' | 'new' | null>(null);
  // Make-Subcell inline name popover
  const [showMakeCellPopover, setShowMakeCellPopover] = useState<boolean>(false);
  const [makeCellName, setMakeCellName] = useState<string>('MY_SUBCELL');

  const screenToLambda = useCallback(
    (clientX: number, clientY: number, snap = true): { x: number; y: number } => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const rawX = (sx - pan.x) / zoom;
      const rawY = (pan.y - sy) / zoom;
      return {
        x: snap ? Math.round(rawX) : rawX,
        y: snap ? Math.round(rawY) : rawY,
      };
    },
    [pan, zoom]
  );

  const lambdaToScreen = useCallback(
    (lx: number, ly: number): { sx: number; sy: number } => {
      return {
        sx: pan.x + lx * zoom,
        sy: pan.y - ly * zoom,
      };
    },
    [pan, zoom]
  );

  // Hit-test Port Labels on screen (both the crosshair anchor AND the label text pill!)
  const getHitLabelAtScreen = useCallback(
    (clientX: number, clientY: number): LayoutLabel | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;

      // Reverse order so topmost-rendered label wins
      for (let i = labels.length - 1; i >= 0; i--) {
        const lbl = labels[i];
        const pt = lambdaToScreen(lbl.x, lbl.y);
        const estTextW = Math.max(20, lbl.text.length * 7.6);
        const hitCrosshair = Math.hypot(mx - pt.sx, my - pt.sy) <= 9;
        const hitPill =
          mx >= pt.sx + 4 &&
          mx <= pt.sx + 18 + estTextW &&
          my >= pt.sy - 11 &&
          my <= pt.sy + 11;
        if (hitCrosshair || hitPill) {
          return lbl;
        }
      }
      return null;
    },
    [labels, lambdaToScreen]
  );

  // Switch routing layer during active Wire routing and auto-insert a DRC-clean Via / Contact stack!
  const handleWireLayerSwitch = useCallback(
    (targetLayer: LayerId) => {
      if (!availableRoutableLayers.includes(targetLayer)) return;
      if (targetLayer === wireLayer) return;

      if (activeTool === 'wire' && wireAnchor) {
        const segBoxes = buildManhattanWireBoxes(
          wireAnchor,
          hoverPoint,
          wireLayer,
          wireWidthLambda,
          wireBendMode,
          `wire-${Date.now().toString(36)}`
        );
        const viaBoxes = buildAutoViaTransitionBoxes(
          hoverPoint.x,
          hoverPoint.y,
          wireLayer,
          targetLayer,
          tech,
          `autovia-${Date.now().toString(36)}`
        );
        const nextBoxes = [...boxes, ...segBoxes, ...viaBoxes];
        onCommitBoxesMove(boxes, nextBoxes);
        setWireAnchor({ x: hoverPoint.x, y: hoverPoint.y });
        const nextMinW = Math.max(2, tech.layers[targetLayer]?.minWidthLambda || 3);
        setWireWidthOverride((prev) => (prev !== null ? Math.max(nextMinW, prev) : null));
        onActiveLayerChange?.(targetLayer);
        showToast(
          lang === 'en'
            ? `Auto-Via inserted: ${wireLayer.toUpperCase()} → ${targetLayer.toUpperCase()} (W=${Math.max(nextMinW, wireWidthLambda)}λ)`
            : `Otomatik Via eklendi: ${wireLayer.toUpperCase()} → ${targetLayer.toUpperCase()} (W=${Math.max(nextMinW, wireWidthLambda)}λ)`
        );
      } else {
        const nextMinW = Math.max(2, tech.layers[targetLayer]?.minWidthLambda || 3);
        setWireWidthOverride((prev) => (prev !== null ? Math.max(nextMinW, prev) : null));
        onActiveLayerChange?.(targetLayer);
      }
    },
    [
      availableRoutableLayers,
      wireLayer,
      activeTool,
      wireAnchor,
      hoverPoint,
      wireWidthLambda,
      wireBendMode,
      tech,
      boxes,
      onCommitBoxesMove,
      onActiveLayerChange,
      showToast,
      lang,
    ]
  );

  const handleWireStepDelta = useCallback(
    (delta: 1 | -1) => {
      // Stepping UP from N-Diff / P-Diff drops a Contact directly to Metal 1!
      if (wireLayer === 'ndiff' || wireLayer === 'pdiff') {
        if (delta === 1 && availableRoutableLayers.includes('metal1')) {
          handleWireLayerSwitch('metal1');
        }
        return;
      }
      const idx = availableRoutableLayers.indexOf(wireLayer);
      if (idx < 0) return;
      const nextIdx = Math.max(0, Math.min(availableRoutableLayers.length - 1, idx + delta));
      if (nextIdx !== idx) {
        handleWireLayerSwitch(availableRoutableLayers[nextIdx]);
      }
    },
    [availableRoutableLayers, wireLayer, handleWireLayerSwitch]
  );

  // Symmetrically widen/narrow selected wire(s) around their centerline!
  const handleResizeSelectedWireWidth = useCallback(
    (deltaOrAbsolute: number, isAbsolute = false) => {
      if (selectedBoxIds.length === 0) return;
      const selSet = new Set(selectedBoxIds);
      let changed = false;
      let lastNewW = 0;
      const nextBoxes = boxes.map((b) => {
        if (!selSet.has(b.id)) return b;
        const x1 = Math.min(b.x1, b.x2);
        const x2 = Math.max(b.x1, b.x2);
        const y1 = Math.min(b.y1, b.y2);
        const y2 = Math.max(b.y1, b.y2);
        const bw = x2 - x1;
        const bh = y2 - y1;
        const minW = Math.max(2, tech.layers[b.layer]?.minWidthLambda || 3);
        const isHorizontal = bw >= bh;
        const curW = isHorizontal ? bh : bw;
        const step = wireWidthStepFor(curW);
        const deltaScaled = isAbsolute ? deltaOrAbsolute : curW + deltaOrAbsolute * step;
        const targetW = Math.max(
          minW,
          Math.min(MAX_WIRE_WIDTH_LAMBDA, Math.round(deltaScaled))
        );
        if (targetW === curW) return b;
        changed = true;
        lastNewW = targetW;
        if (isHorizontal) {
          const midY = (y1 + y2) / 2;
          const ny1 = Math.round(midY - targetW / 2);
          return { ...b, y1: ny1, y2: ny1 + targetW };
        }
        const midX = (x1 + x2) / 2;
        const nx1 = Math.round(midX - targetW / 2);
        return { ...b, x1: nx1, x2: nx1 + targetW };
      });
      if (changed) {
        onCommitBoxesMove(boxes, nextBoxes);
        const um = (lastNewW * tech.lambdaUm).toFixed(2);
        showToast(
          lang === 'en'
            ? `Wire Width → ${lastNewW}λ (${um} µm)`
            : `Hat Genişliği → ${lastNewW}λ (${um} µm)`
        );
      }
    },
    [selectedBoxIds, boxes, tech.layers, tech.lambdaUm, onCommitBoxesMove, showToast, lang]
  );

  // Smart wire continue: pick up layer, width, orientation & flush centerline from an existing shape!
  const startContinuingBox = useCallback(
    (box: LayoutBox, cursorPt: { x: number; y: number }) => {
      const info = computeContinueFromBox(box, cursorPt, tech);
      onActiveLayerChange?.(info.layer);
      setWireWidthOverride(info.width);
      setWireBendMode(info.bendMode);
      setWireAnchor(info.anchor);
      setWireStartFlush(info.width > 8);
      setSelectedBoxIds([]);
      setSelectedLabelIds([]);
      setOverlappingBoxIds([]);
      const lName = getLayerDisplayName(tech.layers[info.layer], lang);
      showToast(
        lang === 'en'
          ? `Continuing ${lName} (W=${info.width}λ)`
          : `${lName} (W=${info.width}λ) yolundan devam ediliyor`
      );
    },
    [tech, onActiveLayerChange, lang, showToast]
  );

  // Auto-continue selected shape when entering Wire (W) mode; clean up anchor when leaving Wire mode
  useEffect(() => {
    const prevTool = prevActiveToolRef.current;
    prevActiveToolRef.current = activeTool;

    if (activeTool !== 'wire') {
      setWireAnchor(null);
      return;
    }

    if (prevTool !== 'wire' && wireAutoPick && !wireAnchor && selectedBoxIds.length > 0) {
      // Find the most recently selected continuable shape and pick it up automatically!
      for (let i = selectedBoxIds.length - 1; i >= 0; i--) {
        const selBox = boxes.find((b) => b.id === selectedBoxIds[i]);
        if (selBox && CONTINUABLE_LAYERS.includes(selBox.layer)) {
          startContinuingBox(selBox, hoverPoint);
          break;
        }
      }
    }
  }, [activeTool, wireAutoPick, wireAnchor, selectedBoxIds, boxes, hoverPoint, startContinuingBox]);

  const getResizeHandlesForBox = useCallback(
    (
      b: LayoutBox
    ): { handle: ResizeHandle; sx: number; sy: number }[] => {
      const x1 = Math.min(b.x1, b.x2);
      const y1 = Math.min(b.y1, b.y2);
      const x2 = Math.max(b.x1, b.x2);
      const y2 = Math.max(b.y1, b.y2);
      const p1 = lambdaToScreen(x1, y2); // top-left
      const p2 = lambdaToScreen(x2, y1); // bottom-right
      const midX = (p1.sx + p2.sx) / 2;
      const midY = (p1.sy + p2.sy) / 2;
      const out = 3; // slight outward offset so interior of small 2x2 boxes stays easy to move/click
      return [
        { handle: 'nw', sx: p1.sx - out, sy: p1.sy - out },
        { handle: 'ne', sx: p2.sx + out, sy: p1.sy - out },
        { handle: 'sw', sx: p1.sx - out, sy: p2.sy + out },
        { handle: 'se', sx: p2.sx + out, sy: p2.sy + out },
        { handle: 'n', sx: midX, sy: p1.sy - out },
        { handle: 's', sx: midX, sy: p2.sy + out },
        { handle: 'w', sx: p1.sx - out, sy: midY },
        { handle: 'e', sx: p2.sx + out, sy: midY },
      ];
    },
    [lambdaToScreen]
  );

  const hitTestResizeHandle = useCallback(
    (clientX: number, clientY: number): ResizeHandle | null => {
      if (selectedBoxIds.length !== 1) return null;
      const selBox = boxes.find((b) => b.id === selectedBoxIds[0]);
      if (!selBox || !visibleLayers[selBox.layer]) return null;
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const handles = getResizeHandlesForBox(selBox);
      for (const h of handles) {
        if (Math.hypot(mx - h.sx, my - h.sy) <= 7.5) {
          return h.handle;
        }
      }
      return null;
    },
    [selectedBoxIds, boxes, visibleLayers, getResizeHandlesForBox]
  );

  // Multi-Box Partial-Edge Stretch bounds & 4 cyan edge handles (N/S/E/W)
  const getMultiSelectionBounds = useCallback((): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null => {
    if (selectedBoxIds.length < 2) return null;
    const idSet = new Set(selectedBoxIds);
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    let count = 0;
    for (const b of boxes) {
      if (!idSet.has(b.id) || !visibleLayers[b.layer]) continue;
      x1 = Math.min(x1, b.x1, b.x2);
      y1 = Math.min(y1, b.y1, b.y2);
      x2 = Math.max(x2, b.x1, b.x2);
      y2 = Math.max(y2, b.y1, b.y2);
      count++;
    }
    return count >= 2 ? { x1, y1, x2, y2 } : null;
  }, [selectedBoxIds, boxes, visibleLayers]);

  const getMultiStretchHandles = useCallback((): Array<{
    edge: 'n' | 's' | 'e' | 'w';
    sx: number;
    sy: number;
  }> => {
    const b = getMultiSelectionBounds();
    if (!b) return [];
    const tl = lambdaToScreen(b.x1, b.y2);
    const br = lambdaToScreen(b.x2, b.y1);
    const midX = (tl.sx + br.sx) / 2;
    const midY = (tl.sy + br.sy) / 2;
    return [
      { edge: 'n', sx: midX, sy: tl.sy - 6 },
      { edge: 's', sx: midX, sy: br.sy + 6 },
      { edge: 'w', sx: tl.sx - 6, sy: midY },
      { edge: 'e', sx: br.sx + 6, sy: midY },
    ];
  }, [getMultiSelectionBounds, lambdaToScreen]);

  const selectedGroupIds = useMemo(() => {
    const bIdSet = new Set(selectedBoxIds);
    const iIdSet = new Set(selectedInstanceIds);
    const gSet = new Set<string>();
    for (const b of boxes) {
      if (bIdSet.has(b.id) && b.groupId) gSet.add(b.groupId);
    }
    for (const inst of instances) {
      if (iIdSet.has(inst.id) && inst.groupId) gSet.add(inst.groupId);
    }
    return Array.from(gSet);
  }, [boxes, instances, selectedBoxIds, selectedInstanceIds]);

  // Detect if the current selection is a single editable live PCell (either hierarchical SREF/AREF or grouped SDL PCell)
  const activeSelectedPCellTarget = useMemo(() => {
    if (
      selectedInstanceIds.length === 1 &&
      selectedBoxIds.length === 0 &&
      selectedLabelIds.length === 0 &&
      selectedGroupIds.length === 0
    ) {
      const inst = instances.find((i) => i.id === selectedInstanceIds[0]);
      if (!inst) return null;
      const master = cellLibrary[inst.cellId];
      if (!master?.pcellParams) return null;
      return {
        targetType: 'instance' as const,
        key: `inst:${inst.id}`,
        inst,
        master,
        title: inst.name,
        params: master.pcellParams,
        sharedCount: countPCellMasterRefs(inst.cellId, instances, cellLibrary),
      };
    }
    if (
      selectedGroupIds.length === 1 &&
      selectedInstanceIds.length === 0 &&
      selectedBoxIds.length > 0
    ) {
      const gid = selectedGroupIds[0];
      const grpBoxes = boxes.filter((b) => b.groupId === gid);
      const pcellBox = grpBoxes.find((b) => Boolean(b.pcellParams));
      if (!pcellBox?.pcellParams) return null;
      return {
        targetType: 'group' as const,
        key: `grp:${gid}`,
        groupId: gid,
        title: pcellBox.groupName || gid,
        params: pcellBox.pcellParams,
        sharedCount: 1,
      };
    }
    return null;
  }, [
    selectedInstanceIds,
    selectedBoxIds.length,
    selectedLabelIds.length,
    selectedGroupIds,
    instances,
    cellLibrary,
    boxes,
  ]);

  const prevPCellTargetKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const nextKey = activeSelectedPCellTarget?.key ?? null;
    if (!nextKey) {
      setIsPCellEditorOpen(false);
    } else if (prevPCellTargetKeyRef.current && prevPCellTargetKeyRef.current !== nextKey) {
      setPCellEditScope('this');
    }
    prevPCellTargetKeyRef.current = nextKey;
  }, [activeSelectedPCellTarget?.key]);

  const handleApplyActivePCellParams = useCallback(
    (nextParams: AnyPCellParams) => {
      if (!activeSelectedPCellTarget) return;
      if (activeSelectedPCellTarget.targetType === 'instance') {
        onUpdatePCellInstance?.(activeSelectedPCellTarget.inst.id, nextParams, pcellEditScope);
      } else {
        const nextBoxIds = onUpdateGroupedPCell?.(activeSelectedPCellTarget.groupId, nextParams);
        if (nextBoxIds && nextBoxIds.length > 0) {
          setSelectedBoxIds(nextBoxIds);
        }
      }
    },
    [activeSelectedPCellTarget, onUpdatePCellInstance, onUpdateGroupedPCell, pcellEditScope]
  );

  const hitTestMultiStretchHandle = useCallback(
    (clientX: number, clientY: number): 'n' | 's' | 'e' | 'w' | null => {
      if (
        selectedBoxIds.length < 2 ||
        selectedInstanceIds.length > 0 ||
        selectedGroupIds.length > 0
      ) {
        return null;
      }
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const handles = getMultiStretchHandles();
      for (const h of handles) {
        if (Math.hypot(mx - h.sx, my - h.sy) <= 9) {
          return h.edge;
        }
      }
      return null;
    },
    [selectedBoxIds.length, selectedInstanceIds.length, selectedGroupIds.length, getMultiStretchHandles]
  );

  // Return all visible boxes containing rawPt, sorted so smaller/active layers come first and huge wells come last
  const getHitBoxesAtPoint = useCallback(
    (rawPt: { x: number; y: number }): LayoutBox[] => {
      const hits = boxes.filter(
        (b) =>
          visibleLayers[b.layer] &&
          rawPt.x >= Math.min(b.x1, b.x2) &&
          rawPt.x <= Math.max(b.x1, b.x2) &&
          rawPt.y >= Math.min(b.y1, b.y2) &&
          rawPt.y <= Math.max(b.y1, b.y2)
      );
      return hits.sort((a, b) => {
        // 1. Prefer currently active layer in sidebar if user selected it
        const aActive = a.layer === activeLayer ? 1 : 0;
        const bActive = b.layer === activeLayer ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;

        // 2. Keep nwell at the back of the cycle unless nwell is activeLayer
        const aWell = a.layer === 'nwell' ? 1 : 0;
        const bWell = b.layer === 'nwell' ? 1 : 0;
        if (aWell !== bWell) return aWell - bWell;

        // 3. Smaller area boxes (contacts, gates, vias) before huge power rails/diffusions
        const areaA = Math.abs((a.x2 - a.x1) * (a.y2 - a.y1));
        const areaB = Math.abs((b.x2 - b.x1) * (b.y2 - b.y1));
        if (areaA !== areaB) return areaA - areaB;

        // 4. Higher zOrder first
        return getLayerDefSafe(tech, b.layer).zOrder - getLayerDefSafe(tech, a.layer).zOrder;
      });
    },
    [boxes, visibleLayers, activeLayer, tech.layers]
  );

  const fitViewToLayout = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const viewW = canvas.parentElement?.clientWidth || canvas.width || 800;
    const viewH = canvas.parentElement?.clientHeight || canvas.height || 600;
    if (boxes.length === 0 && instances.length === 0) {
      setZoom(isCompactMobile ? 7 : 10);
      setPan({ x: Math.round(viewW * 0.14), y: Math.round(viewH * 0.78) });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, b.x1, b.x2);
      maxX = Math.max(maxX, b.x1, b.x2);
      minY = Math.min(minY, b.y1, b.y2);
      maxY = Math.max(maxY, b.y1, b.y2);
    }
    for (const inst of instances) {
      const ib = computeInstanceBounds(inst, cellLibrary);
      if (ib) {
        minX = Math.min(minX, ib.x1);
        maxX = Math.max(maxX, ib.x2);
        minY = Math.min(minY, ib.y1);
        maxY = Math.max(maxY, ib.y2);
      }
    }
    for (const l of labels) {
      minX = Math.min(minX, l.x - 2);
      maxX = Math.max(maxX, l.x + 4);
      minY = Math.min(minY, l.y - 2);
      maxY = Math.max(maxY, l.y + 2);
    }
    if (!Number.isFinite(minX)) {
      setZoom(18);
      setPan({ x: 120, y: viewH - 100 });
      return;
    }
    const rawW = Math.max(14, maxX - minX);
    const rawH = Math.max(14, maxY - minY);
    const isSingleStarterCell = boxes.length === 0 && instances.length === 1;
    const padX = isSingleStarterCell ? Math.max(28, rawW * 0.9) : Math.max(14, rawW * 0.22);
    const padY = isSingleStarterCell ? Math.max(24, rawH * 0.7) : Math.max(14, rawH * 0.22);
    const spanX = rawW + padX;
    const spanY = rawH + padY;
    const usableHeight = Math.max(200, viewH - 76);
    const rawFitZoom = Math.min(viewW / spanX, usableHeight / spanY);
    const newZoom = Math.max(
      0.02,
      Math.min(
        32,
        rawFitZoom >= 4
          ? Math.floor(rawFitZoom)
          : rawFitZoom >= 1
          ? Number(rawFitZoom.toFixed(2))
          : Number(rawFitZoom.toFixed(3))
      )
    );
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    setZoom(newZoom);
    setPan({
      x: Math.round(viewW / 2 - centerX * newZoom),
      y: Math.round((viewH + 36) / 2 + centerY * newZoom),
    });
  }, [boxes, labels, instances, cellLibrary, isCompactMobile]);

  // Active Edit-in-Place world <-> local transforms:
  // Extraction overlays (MOSFETs, Nets, DRC, Flylines, Sign-Off, Cut Line) are computed in
  // flattened world coordinates, while Edit-in-Place renders the active cell in its local frame.
  const activeEditWorldTransform = useMemo(
    () => (editStack.length > 0 ? editStack[editStack.length - 1].worldTransform : null),
    [editStack]
  );
  const editInvTransform = useMemo(
    () => (activeEditWorldTransform ? invertTransform(activeEditWorldTransform) : null),
    [activeEditWorldTransform]
  );
  const worldRectToLocal = useCallback(
    (r: Rect): Rect => (editInvTransform ? transformRect(r, editInvTransform) : r),
    [editInvTransform]
  );
  const worldPtToLocal = useCallback(
    (x: number, y: number): { x: number; y: number } =>
      editInvTransform ? transformPoint(x, y, editInvTransform) : { x, y },
    [editInvTransform]
  );
  const localPtToWorld = useCallback(
    (x: number, y: number): { x: number; y: number } =>
      activeEditWorldTransform ? transformPoint(x, y, activeEditWorldTransform) : { x, y },
    [activeEditWorldTransform]
  );

  // Unified Smart Pin Registry: subcell SREF/AREF open ports, passive PCells (Poly Res/MIM/MOM), labels & raw MOSFETs!
  const smartPins = useMemo(
    () =>
      extractSmartPins({
        boxes,
        labels,
        instances,
        cellLibrary,
        mosfets,
        passives,
        nets,
        flylines,
        worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
      }),
    [boxes, labels, instances, cellLibrary, mosfets, passives, nets, flylines, editStack.length, worldPtToLocal]
  );

  const activeWireMagnet: MagneticWireSnapResult = useMemo(() => {
    if (activeTool !== 'wire' || !smartPinAssist || altBypassHeld || placingCell) {
      return {
        mode: 'none',
        pin: null,
        targetPt: hoverPoint,
        viaBoxes: [],
        viaChain: '',
        isRatsnestMatch: false,
        sourceNetName: null,
      };
    }
    return findMagneticWireTarget({
      cursorPt: hoverPoint,
      wireAnchor,
      wireLayer,
      smartPins,
      boxes,
      nets,
      flylines,
      tech,
      worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
    });
  }, [
    activeTool,
    smartPinAssist,
    altBypassHeld,
    placingCell,
    hoverPoint,
    wireAnchor,
    wireLayer,
    smartPins,
    boxes,
    nets,
    flylines,
    tech,
    editStack.length,
    worldPtToLocal,
  ]);

  const buildGhostCellSmartPins = useCallback(
    (ghostLabels: LayoutLabel[], ownerId: string): SmartPin[] =>
      ghostLabels.map((gl, idx) => {
        const pol = getPowerPolarity(gl.text);
        return {
          id: `ghost-pin-${ownerId}-${idx}`,
          x: Math.round(gl.x),
          y: Math.round(gl.y),
          layer: isRoutablePinLayer(gl.layer) ? gl.layer : 'metal1',
          pinName: gl.text,
          sourceKind: 'subcell',
          ownerId,
          netName: gl.text,
          isOpen: true,
          isPower: Boolean(pol),
          powerPolarity: pol,
        };
      }),
    []
  );

  const commitPendingDropStitch = useCallback(() => {
    if (!pendingDropStitch || pendingDropStitch.allStitchBoxes.length === 0) return;
    const stamp = Date.now().toString(36);
    const freshBoxes = pendingDropStitch.allStitchBoxes.map((b, i) => ({
      ...b,
      id: `stitch-${stamp}-${i}`,
    }));
    onCommitBoxesMove(boxes, [...boxes, ...freshBoxes]);
    showToast(
      lang === 'en'
        ? `Stitched: ${pendingDropStitch.summaryEn}`
        : `Bağlandı: ${pendingDropStitch.summaryTr}`
    );
    offerDropStitch(null);
  }, [pendingDropStitch, boxes, onCommitBoxesMove, showToast, lang, offerDropStitch]);

  const commitMagneticWireEnd = useCallback(
    (snap: MagneticWireSnapResult): boolean => {
      if (!wireAnchor || snap.mode !== 'connect' || !snap.pin) return false;
      const targetPt = snap.targetPt;
      const stamp = Date.now().toString(36);
      const segBoxes =
        targetPt.x === wireAnchor.x && targetPt.y === wireAnchor.y
          ? []
          : buildManhattanWireBoxes(
              wireAnchor,
              targetPt,
              wireLayer,
              wireWidthLambda,
              wireBendMode,
              `wire-${stamp}`,
              wireStartFlush
            );
      const endVia =
        wireLayer !== snap.pin.layer
          ? buildDrcCleanViaStack(
              targetPt.x,
              targetPt.y,
              wireLayer,
              snap.pin.layer,
              tech,
              `autovia-${stamp}`,
              boxes
            )
          : { boxes: [], viaLabels: [], stepChain: '', fromLayer: wireLayer, toLayer: snap.pin.layer };
      const added = [...wireStartViaBoxes, ...segBoxes, ...endVia.boxes];
      if (added.length > 0) {
        onCommitBoxesMove(boxes, [...boxes, ...added]);
      }
      setWireAnchor(null);
      setWireStartFlush(false);
      setWireStartViaBoxes([]);
      const viaTxt = endVia.stepChain ? ` (${endVia.stepChain})` : ` (${getShortLayerTag(snap.pin.layer)})`;
      showToast(
        lang === 'en'
          ? `Connected ${snap.pin.pinName}${viaTxt}`
          : `Bağlandı: ${snap.pin.pinName}${viaTxt}`
      );
      return true;
    },
    [
      wireAnchor,
      wireLayer,
      wireWidthLambda,
      wireBendMode,
      wireStartFlush,
      wireStartViaBoxes,
      tech,
      boxes,
      onCommitBoxesMove,
      showToast,
      lang,
    ]
  );

  // Shared fast rectilinear union builder: merges overlapping/adjacent tiles into minimal
  // non-overlapping fill rectangles + exposed outer perimeter edges ONLY (ZERO internal grid seams!).
  const buildMonolithicUnion = useCallback(
    (
      rects: Array<{ x1: number; y1: number; x2: number; y2: number }>,
      maxGridCells = 60000
    ): {
      fillRects: Array<{ x1: number; y1: number; x2: number; y2: number }>;
      outlineSegments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
    } => {
      if (rects.length === 0) return { fillRects: [], outlineSegments: [] };

      const dedupSorted = (vals: number[]) => {
        vals.sort((a, b) => a - b);
        const out: number[] = [];
        for (let i = 0; i < vals.length; i++) {
          if (out.length === 0 || vals[i] - out[out.length - 1] > 1e-4) {
            out.push(vals[i]);
          }
        }
        return out;
      };

      const findIdx = (arr: number[], v: number) => {
        let lo = 0;
        let hi = arr.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (Math.abs(arr[mid] - v) <= 1e-4) return mid;
          if (arr[mid] < v) lo = mid + 1;
          else hi = mid - 1;
        }
        return Math.max(0, Math.min(arr.length - 1, lo));
      };

      const rawX: number[] = [];
      const rawY: number[] = [];
      for (const r of rects) {
        rawX.push(r.x1, r.x2);
        rawY.push(r.y1, r.y2);
      }

      const xs = dedupSorted(rawX);
      const ys = dedupSorted(rawY);
      const nx = xs.length - 1;
      const ny = ys.length - 1;

      if (nx <= 0 || ny <= 0 || nx * ny > maxGridCells) {
        return { fillRects: rects, outlineSegments: [] };
      }

      const occ = new Uint8Array(nx * ny);
      for (const r of rects) {
        const ix1 = findIdx(xs, r.x1);
        const ix2 = findIdx(xs, r.x2);
        const iy1 = findIdx(ys, r.y1);
        const iy2 = findIdx(ys, r.y2);
        for (let iy = iy1; iy < iy2; iy++) {
          const rowOff = iy * nx;
          for (let ix = ix1; ix < ix2; ix++) {
            occ[rowOff + ix] = 1;
          }
        }
      }

      const isOcc = (ix: number, iy: number) =>
        ix >= 0 && ix < nx && iy >= 0 && iy < ny && occ[iy * nx + ix] === 1;

      // 1. Merge occupied cells horizontally then vertically into minimal monolithic fill rectangles
      const rowStrips: Array<Array<{ x1: number; x2: number; y1: number; y2: number }>> = [];
      for (let iy = 0; iy < ny; iy++) {
        const strips: Array<{ x1: number; x2: number; y1: number; y2: number }> = [];
        let ix = 0;
        while (ix < nx) {
          if (!isOcc(ix, iy)) {
            ix++;
            continue;
          }
          const start = ix;
          while (ix < nx && isOcc(ix, iy)) ix++;
          strips.push({ x1: xs[start], x2: xs[ix], y1: ys[iy], y2: ys[iy + 1] });
        }
        rowStrips.push(strips);
      }

      const fillRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      let activePrev = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
      for (let iy = 0; iy < ny; iy++) {
        const nextActive = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
        for (const s of rowStrips[iy]) {
          const key = `${s.x1.toFixed(3)}|${s.x2.toFixed(3)}`;
          const prev = activePrev.get(key);
          if (prev && Math.abs(prev.y2 - s.y1) <= 1e-4) {
            prev.y2 = s.y2;
            nextActive.set(key, prev);
          } else {
            const box = { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 };
            fillRects.push(box);
            nextActive.set(key, box);
          }
        }
        activePrev = nextActive;
      }

      // 2. Collect ONLY outer exposed boundary edges (merged collinear segments -> zero interior grid lines!)
      const outlineSegments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

      for (let iy = 0; iy < ny; iy++) {
        let ix = 0;
        while (ix < nx) {
          if (isOcc(ix, iy) && !isOcc(ix, iy - 1)) {
            const start = ix;
            while (ix < nx && isOcc(ix, iy) && !isOcc(ix, iy - 1)) ix++;
            outlineSegments.push({ x1: xs[start], y1: ys[iy], x2: xs[ix], y2: ys[iy] });
          } else {
            ix++;
          }
        }
        ix = 0;
        while (ix < nx) {
          if (isOcc(ix, iy) && !isOcc(ix, iy + 1)) {
            const start = ix;
            while (ix < nx && isOcc(ix, iy) && !isOcc(ix, iy + 1)) ix++;
            outlineSegments.push({ x1: xs[start], y1: ys[iy + 1], x2: xs[ix], y2: ys[iy + 1] });
          } else {
            ix++;
          }
        }
      }

      for (let ix = 0; ix < nx; ix++) {
        let iy = 0;
        while (iy < ny) {
          if (isOcc(ix, iy) && !isOcc(ix - 1, iy)) {
            const start = iy;
            while (iy < ny && isOcc(ix, iy) && !isOcc(ix - 1, iy)) iy++;
            outlineSegments.push({ x1: xs[ix], y1: ys[start], x2: xs[ix], y2: ys[iy] });
          } else {
            iy++;
          }
        }
        iy = 0;
        while (iy < ny) {
          if (isOcc(ix, iy) && !isOcc(ix + 1, iy)) {
            const start = iy;
            while (iy < ny && isOcc(ix, iy) && !isOcc(ix + 1, iy)) iy++;
            outlineSegments.push({ x1: xs[ix + 1], y1: ys[start], x2: xs[ix + 1], y2: ys[iy] });
          } else {
            iy++;
          }
        }
      }

      return { fillRects, outlineSegments };
    },
    []
  );

  // Seamless monolithic highlight geometry for the actively probed/selected net (ZERO Hanan checkerboard seams!)
  const highlightedNetUnion = useMemo(() => {
    if (!highlightedNetId) return null;
    const net = nets.find((n) => n.id === highlightedNetId || n.name === highlightedNetId);
    if (!net) return null;

    const conductorRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const wellRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

    for (const t of net.tiles) {
      const rt = worldRectToLocal(t);
      const x1 = Math.min(rt.x1, rt.x2);
      const x2 = Math.max(rt.x1, rt.x2);
      const y1 = Math.min(rt.y1, rt.y2);
      const y2 = Math.max(rt.y1, rt.y2);
      if (x2 - x1 <= 1e-4 || y2 - y1 <= 1e-4) continue;
      if (t.layer === 'nwell') {
        wellRects.push({ x1, y1, x2, y2 });
      } else {
        conductorRects.push({ x1, y1, x2, y2 });
      }
    }

    return {
      conductor: buildMonolithicUnion(conductorRects, 120000),
      well: buildMonolithicUnion(wellRects, 60000),
    };
  }, [highlightedNetId, nets, worldRectToLocal, buildMonolithicUnion]);

  const isSpiceReplayActive = Boolean(spiceReplayFrame);

  // Precompute seamless single-piece unified fills + outer-only perimeter contours per net
  // for BOTH Shannon Switch View AND Replay SPICE on Silicon (works across ANY PDK!).
  const shannonNetGeometries = useMemo(() => {
    type UnionGeom = {
      fillRects: Array<{ x1: number; y1: number; x2: number; y2: number }>;
      outlineSegments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
    };
    const map = new Map<string, { body: UnionGeom; poly: UnionGeom }>();
    if (!shannonMode && !isSpiceReplayActive) return map;

    for (const net of nets) {
      const bodyRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const polyRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

      for (const t of net.tiles) {
        const rl = resolvePhysicalLayer(t.layer, tech);
        if (
          !rl.isPhysical ||
          rl.stageGroup === 'well' ||
          rl.stageGroup === 'deep_well' ||
          rl.stageGroup === 'passivation' ||
          rl.role === 'tap'
        ) {
          continue;
        }
        const rt = worldRectToLocal(t);
        const x1 = Math.min(rt.x1, rt.x2);
        const x2 = Math.max(rt.x1, rt.x2);
        const y1 = Math.min(rt.y1, rt.y2);
        const y2 = Math.max(rt.y1, rt.y2);
        if (x2 - x1 <= 1e-4 || y2 - y1 <= 1e-4) continue;
        if (rl.stageGroup === 'poly') {
          polyRects.push({ x1, y1, x2, y2 });
        } else {
          bodyRects.push({ x1, y1, x2, y2 });
        }
      }

      if (bodyRects.length === 0 && polyRects.length === 0) continue;
      map.set(net.id, {
        body: buildMonolithicUnion(bodyRects),
        poly: buildMonolithicUnion(polyRects),
      });
    }

    return map;
  }, [shannonMode, isSpiceReplayActive, nets, tech, worldRectToLocal, buildMonolithicUnion]);

  // Smooth Zoom-to-Violation when user clicks a DRC or Sign-Off issue
  const lastFocusKeyRef = useRef<number>(0);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!focusRectRequest || !canvas || focusRectRequest.key === lastFocusKeyRef.current) return;
    lastFocusKeyRef.current = focusRectRequest.key;
    const r = worldRectToLocal(focusRectRequest.rect);
    const cx = (r.x1 + r.x2) / 2;
    const cy = (r.y1 + r.y2) / 2;
    const rw = Math.max(16, Math.abs(r.x2 - r.x1) + 18);
    const rh = Math.max(16, Math.abs(r.y2 - r.y1) + 18);
    const targetZoom = Math.max(
      10,
      Math.min(28, Math.floor(Math.min(canvas.width / rw, canvas.height / rh)))
    );
    setZoom(targetZoom);
    setPan({
      x: Math.round(canvas.width / 2 - cx * targetZoom),
      y: Math.round(canvas.height / 2 + cy * targetZoom),
    });
  }, [focusRectRequest, worldRectToLocal]);

  // Hierarchical Edit-in-Place Seamless Pan Compensation (keeps instance frozen in place on screen!)
  const prevEditDepthRef = useRef<number>(editStack.length);
  const prevTopFrameRef = useRef<EditContextFrame | null>(
    editStack.length > 0 ? editStack[editStack.length - 1] : null
  );
  useEffect(() => {
    const prevDepth = prevEditDepthRef.current;
    const prevFrame = prevTopFrameRef.current;
    const curDepth = editStack.length;
    const curFrame = curDepth > 0 ? editStack[curDepth - 1] : null;
    prevEditDepthRef.current = curDepth;
    prevTopFrameRef.current = curFrame;

    if (curDepth > prevDepth && curFrame) {
      const t = curFrame.localToParent;
      if (t.a === 1 && t.b === 0 && t.c === 0 && t.d === 1) {
        setPan((p) => ({ x: Math.round(p.x + t.tx * zoom), y: Math.round(p.y - t.ty * zoom) }));
      } else {
        fitViewToLayout();
      }
      setSelectedBoxIds([]);
      setSelectedLabelIds([]);
      onSelectInstanceId?.(null);
    } else if (curDepth < prevDepth && prevFrame) {
      const t = prevFrame.localToParent;
      if (t.a === 1 && t.b === 0 && t.c === 0 && t.d === 1) {
        setPan((p) => ({ x: Math.round(p.x - t.tx * zoom), y: Math.round(p.y + t.ty * zoom) }));
      } else {
        fitViewToLayout();
      }
      setSelectedBoxIds([]);
      setSelectedLabelIds([]);
    }
  }, [editStack, zoom, fitViewToLayout, onSelectInstanceId]);

  // Hit-test hierarchical CellInstances at lambda point
  const getHitInstanceAtPoint = useCallback(
    (rawPt: { x: number; y: number }): CellInstance | null => {
      for (let i = instances.length - 1; i >= 0; i--) {
        const inst = instances[i];
        const ib = computeInstanceBounds(inst, cellLibrary);
        if (
          ib &&
          rawPt.x >= ib.x1 &&
          rawPt.x <= ib.x2 &&
          rawPt.y >= ib.y1 &&
          rawPt.y <= ib.y2
        ) {
          return inst;
        }
      }
      return null;
    },
    [instances, cellLibrary]
  );

  // Smart Multi-Via Array Generator ("O" shortcut):
  // 1) If cursor is directly over an adjacent-layer overlap -> stamp immediately!
  // 2) Else if selected box(es) overlap an adjacent layer -> fill selected overlaps!
  // 3) Else -> toggle interactive Live Ghost Preview Via-Array placement mode!
  const handleInsertMultiViaArray = useCallback(
    (preferToggleMode = false) => {
      if (!preferToggleMode) {
        const atCursor = buildMultiViaArrayAtPoint(hoverPoint, boxes, visibleLayers, tech);
        if (atCursor) {
          onCommitBoxesMove(boxes, [...boxes, ...atCursor.cuts]);
          showToast(
            lang === 'en'
              ? `Inserted ${atCursor.cols}×${atCursor.rows} ${atCursor.viaLayer.toUpperCase()} array (${atCursor.cuts.length} cuts)`
              : `${atCursor.cols}×${atCursor.rows} ${atCursor.viaLayer.toUpperCase()} dizisi eklendi (${atCursor.cuts.length} kesik)`
          );
          return;
        }
      }

      if (selectedBoxIds.length > 0) {
        const fromSel = buildMultiViaArraysForSelectedBoxes(
          selectedBoxIds,
          boxes,
          visibleLayers,
          tech
        );
        if (fromSel) {
          onCommitBoxesMove(boxes, [...boxes, ...fromSel.cuts]);
          showToast(
            lang === 'en'
              ? `Filled ${fromSel.countRegions} overlap(s) with ${fromSel.cuts.length} ${fromSel.viaLayer.toUpperCase()} cuts!`
              : `${fromSel.countRegions} kesişim ${fromSel.cuts.length} adet ${fromSel.viaLayer.toUpperCase()} kesikle dolduruldu!`
          );
          return;
        }
      }

      setViaArrayMode((prev) => {
        const next = !prev;
        if (next) {
          showToast(
            lang === 'en'
              ? 'Via Array Mode ON: Hover over any Metal/Poly/Diff overlap & Left-Click to stamp (Right-Click / Esc to exit)'
              : 'Via Dizisi Modu AÇIK: Metal/Poly/Difüzyon kesişimine gelip Sol-Tıklayın (Çıkmak için Sağ-Tık / Esc)'
          );
        }
        return next;
      });
    },
    [hoverPoint, selectedBoxIds, boxes, visibleLayers, tech, onCommitBoxesMove, showToast, lang]
  );

  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const hasInitialFitRef = useRef(false);
  const lastFitKeyRef = useRef(fitRequestKey);
  const prevCanvasSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;
    // IMPORTANT: Never mutate canvas.width/height inside ResizeObserver!
    // Setting canvas.width clears the bitmap immediately before React repaints, causing 1-frame flicker.
    // Instead, update state here and resize + redraw synchronously inside useLayoutEffect before browser paint!
    const updateSize = () => {
      if (!canvas.parentElement) return;
      const w = canvas.parentElement.clientWidth;
      const h = canvas.parentElement.clientHeight;
      const prev = prevCanvasSizeRef.current;
      if (w > 0 && h > 0 && (prev.w !== w || prev.h !== h)) {
        prevCanvasSizeRef.current = { w, h };
        if (hasInitialFitRef.current && prev.w > 0 && prev.h > 0) {
          const dw = w - prev.w;
          const dh = h - prev.h;
          if (dw !== 0 || dh !== 0) {
            setPan((p) => ({ x: p.x + dw / 2, y: p.y + dh / 2 }));
          }
        }
        setCanvasSize({ w, h });
      }
    };
    const ro = new ResizeObserver(updateSize);
    ro.observe(canvas.parentElement);
    updateSize();
    return () => {
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!hasInitialFitRef.current && canvasSize.w > 0 && canvasSize.h > 0) {
      hasInitialFitRef.current = true;
      fitViewToLayout();
    }
  }, [canvasSize, fitViewToLayout]);

  useEffect(() => {
    if (fitRequestKey !== lastFitKeyRef.current && canvasSize.w > 0 && canvasSize.h > 0) {
      lastFitKeyRef.current = fitRequestKey;
      setWireWidthOverride(null);
      setWireAnchor(null);
      setWireStartFlush(false);
      fitViewToLayout();
    }
  }, [fitRequestKey, canvasSize.w, canvasSize.h, fitViewToLayout]);

  // Experimental Removable Granular Arcade FX + Atmosphere Overlay Engine on dedicated transparent overlay <canvas>:
  // Zero React re-renders & zero main-canvas redraws -> 60 FPS even on huge 5,000+ shape SoCs!
  const arcadeFxRef = useRef(createArcadeFxState());
  const atmoFxRef = useRef(createAtmosphereOverlayState());
  const [arcadeWakeSeq, setArcadeWakeSeq] = useState<number>(0);
  const arcadeCameraRef = useRef({
    panX: pan.x,
    panY: pan.y,
    zoom,
    w: canvasSize.w,
    h: canvasSize.h,
    settings: arcadeSettings,
    neonGridMode,
    stormMode,
    isLightCanvas: daVinciMode || (canvasColors?.isLightPaper ?? false),
  });
  // Precompute physical Kirchhoff wire/channel/passive skeleton once per layout when SPICE Replay is active!
  const isFalstadParticlesActive = Boolean(
    spiceReplayFrame && (spiceReplayOptions?.showCurrentParticles ?? true)
  );
  const siliconFlowNetwork = useMemo<SiliconFlowNetwork | null>(() => {
    if (!isFalstadParticlesActive) return null;
    return buildSiliconFlowNetwork(nets, mosfets, passives, labels, tech, worldRectToLocal);
  }, [isFalstadParticlesActive, nets, mosfets, passives, labels, tech, worldRectToLocal]);

  const isAcSmallSignalFlow = Boolean(spiceReplayOptions?.acSmallSignalFlow);

  const siliconFlowCurrents = useMemo<Map<string, number> | null>(() => {
    if (!siliconFlowNetwork || !spiceReplayFrame) return null;
    return solveSiliconFlowCurrents(siliconFlowNetwork, spiceReplayFrame, {
      acSmallSignalOnly: isAcSmallSignalFlow,
      summary: spiceReplaySummary,
    });
  }, [siliconFlowNetwork, spiceReplayFrame, isAcSmallSignalFlow, spiceReplaySummary]);

  const falstadFlowRef = useRef<{
    active: boolean;
    network: SiliconFlowNetwork | null;
    currents: Map<string, number> | null;
    frame: SpiceReplayFrame | null;
    electronFlow: boolean;
    acSmallSignalFlow: boolean;
    peakCurrentUa: number;
    phaseBySeg: Map<string, number>;
  }>({
    active: false,
    network: null,
    currents: null,
    frame: null,
    electronFlow: true,
    acSmallSignalFlow: false,
    peakCurrentUa: 50,
    phaseBySeg: new Map<string, number>(),
  });
  falstadFlowRef.current.active = isFalstadParticlesActive;
  falstadFlowRef.current.network = siliconFlowNetwork;
  falstadFlowRef.current.currents = siliconFlowCurrents;
  falstadFlowRef.current.frame = spiceReplayFrame;
  falstadFlowRef.current.electronFlow = spiceReplayOptions?.electronFlow ?? true;
  falstadFlowRef.current.acSmallSignalFlow = isAcSmallSignalFlow;
  falstadFlowRef.current.peakCurrentUa = isAcSmallSignalFlow
    ? Math.max(1.5, spiceReplaySummary?.peakAcCurrentUa ?? 8)
    : Math.max(15, spiceReplaySummary?.peakIddUa ?? spiceReplayFrame?.peakIddUa ?? 50);

  // Clear accumulated phases when leaving Replay mode or toggling Total vs AC ΔI mode
  useEffect(() => {
    if (!isFalstadParticlesActive) {
      falstadFlowRef.current.phaseBySeg.clear();
    }
  }, [isFalstadParticlesActive]);
  useEffect(() => {
    falstadFlowRef.current.phaseBySeg.clear();
  }, [isAcSmallSignalFlow]);

  arcadeCameraRef.current.panX = pan.x;
  arcadeCameraRef.current.panY = pan.y;
  arcadeCameraRef.current.zoom = zoom;
  arcadeCameraRef.current.w = canvasSize.w;
  arcadeCameraRef.current.h = canvasSize.h;
  arcadeCameraRef.current.settings = arcadeSettings;
  arcadeCameraRef.current.neonGridMode = neonGridMode && !daVinciMode;
  arcadeCameraRef.current.stormMode = stormMode;
  arcadeCameraRef.current.isLightCanvas =
    daVinciMode || (!neonGridMode && (canvasColors?.isLightPaper ?? false));

  const drawArcadeOverlayFrame = useCallback(() => {
    const overlay = arcadeCanvasRef.current;
    if (!overlay) return;
    const cam = arcadeCameraRef.current;
    const targetW = cam.w || overlay.parentElement?.clientWidth || overlay.width;
    const targetH = cam.h || overlay.parentElement?.clientHeight || overlay.height;
    if (targetW <= 0 || targetH <= 0) return;
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
    }
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, targetW, targetH);
    if (cam.neonGridMode || cam.stormMode) {
      renderAtmosphereOverlay(
        ctx,
        atmoFxRef.current,
        cam.neonGridMode,
        cam.stormMode,
        cam.isLightCanvas,
        cam.panX,
        cam.panY,
        cam.zoom,
        targetW,
        targetH
      );
    }

    // ---- SILICON-NATIVE DRUDE CHARGE CARRIERS (STANDING AT REST, CALM DRIFT + TAILS, MULTI-LANE CHANNELS & MAXWELL CAP E-FIELD!) ----
    const ff = falstadFlowRef.current;
    if (ff.active && ff.network && ff.currents) {
      const z = Math.max(0.02, cam.zoom);
      const baseSpacingLambda = Math.max(1.8, 21 / z); // Calm ~21px lattice spacing at any zoom!
      const isElectron = ff.electronFlow;
      const isAcOnly = ff.acSmallSignalFlow;
      const dirFlip = isElectron ? -1 : 1;
      const beadColor = isAcOnly
        ? '#6ee7b7'
        : isElectron
        ? '#67e8f9'
        : '#fde047';
      const restColor = isAcOnly
        ? 'rgba(110, 231, 183, 0.72)'
        : isElectron
        ? 'rgba(165, 235, 252, 0.75)'
        : 'rgba(254, 240, 138, 0.75)';
      const tailColor = isAcOnly
        ? 'rgba(52, 211, 153, 0.72)'
        : isElectron
        ? 'rgba(34, 211, 238, 0.75)'
        : 'rgba(250, 204, 21, 0.75)';
      const haloColor = isAcOnly
        ? 'rgba(52, 211, 153, 0.24)'
        : isElectron
        ? 'rgba(34, 211, 238, 0.24)'
        : 'rgba(250, 204, 21, 0.25)';
      const rimColor = cam.isLightCanvas ? 'rgba(15, 23, 42, 0.78)' : 'rgba(2, 6, 23, 0.86)';
      const refI = isAcOnly
        ? Math.max(1.0, ff.peakCurrentUa * 0.65)
        : Math.max(12, ff.peakCurrentUa * 0.55);

      const drawCarrierDot = (
        px: number,
        py: number,
        ux: number,
        uy: number,
        motion: number, // 0 = calm resting Drude electron, 0..1 = moving intensity
        rBase = 1.65
      ) => {
        if (px < -16 || px > targetW + 16 || py < -16 || py > targetH + 16) return;
        const rPx = Math.min(3.1, rBase + motion * 1.15);

        // Sleek directional velocity tail ONLY when actually moving (shows speed & direction even while paused!)
        if (motion >= 0.05) {
          const tailPx = Math.min(11.5, 2.5 + motion * 9.0);
          ctx.save();
          ctx.globalAlpha = Math.min(0.85, 0.25 + motion * 0.6);
          ctx.strokeStyle = tailColor;
          ctx.lineWidth = Math.max(1.2, rPx * 0.85);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(px - ux * tailPx, py - uy * tailPx);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.restore();
        }

        // Gentle aura ONLY on active strong current (zero loud halo at rest!)
        if (motion > 0.14) {
          ctx.globalAlpha = Math.min(0.8, motion * 0.75);
          ctx.fillStyle = haloColor;
          ctx.beginPath();
          ctx.arc(px, py, rPx * 1.55, 0, Math.PI * 2);
          ctx.fill();
        }

        // Crisp dark micro-rim + standing/drifting carrier body (clearly legible at rest, zero halo clutter!)
        ctx.globalAlpha = 0.48 + motion * 0.50;
        ctx.fillStyle = rimColor;
        ctx.beginPath();
        ctx.arc(px, py, rPx + 0.85, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = motion > 0.06 ? beadColor : restColor;
        ctx.beginPath();
        ctx.arc(px, py, rPx, 0, Math.PI * 2);
        ctx.fill();

        if (motion > 0.12) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(px, py, rPx * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
      };

      ctx.save();

      // 1. REAL MAXWELL CAPACITOR DIELECTRIC DISPLACEMENT FIELD (NO FAKE ELECTRONS JUMPING THROUGH OXIDE!)
      if (ff.frame && ff.network.capacitors.length > 0) {
        const vddCap = Math.max(0.2, ff.frame.vdd || 1.8);
        for (const cap of ff.network.capacitors) {
          const sx1 = cam.panX + cap.rect.x1 * z;
          const sy1 = cam.panY - cap.rect.y2 * z;
          const sx2 = cam.panX + cap.rect.x2 * z;
          const sy2 = cam.panY - cap.rect.y1 * z;
          const cw = sx2 - sx1;
          const ch = sy2 - sy1;
          if (cw < 10 || ch < 10 || sx2 < 0 || sx1 > targetW || sy2 < 0 || sy1 > targetH) continue;

          const vA = lookupReplayVoltage(ff.frame.nodeVoltages, cap.netA, vddCap) ?? 0;
          const vB = lookupReplayVoltage(ff.frame.nodeVoltages, cap.netB, vddCap) ?? 0;
          const dV = vA - vB;
          const iCap = ff.currents.get(cap.refSegId) ?? 0;
          const fieldMag = Math.min(1, Math.abs(dV) / (vddCap * 0.75));
          const dispMag = Math.min(1, Math.abs(iCap) / Math.max(0.5, refI * 0.25));

          ctx.save();
          // Subtle parallel dielectric E-field flux lines spanning Plate A <-> Plate B
          const lineCount = Math.max(3, Math.min(5, Math.round((cap.horizontal ? ch : cw) / 14)));
          const aFirst = cap.horizontal ? cap.ptA.x <= cap.ptB.x : cap.ptA.y >= cap.ptB.y;
          const fieldDir = (dV >= 0 ? 1 : -1) * (aFirst ? 1 : -1);

          const fieldIntensity = Math.max(dispMag, fieldMag * 0.85);
          ctx.strokeStyle =
            fieldIntensity > 0.12
              ? `rgba(196, 181, 253, ${(0.38 + fieldIntensity * 0.52).toFixed(2)})`
              : 'rgba(148, 163, 184, 0.38)';
          ctx.lineWidth = 1.15 + fieldIntensity * 0.75;
          ctx.setLineDash([4, 3]);
          const phaseShift = ((ff.phaseBySeg.get(`cap_${cap.id}`) ?? 0) * 7) % 7;
          ctx.lineDashOffset = -phaseShift;

          for (let k = 0; k < lineCount; k++) {
            const f = (k + 0.5) / lineCount;
            ctx.beginPath();
            if (cap.horizontal) {
              const ly = sy1 + ch * (0.16 + 0.68 * f);
              ctx.moveTo(sx1 + 6, ly);
              ctx.lineTo(sx2 - 6, ly);
            } else {
              const lx = sx1 + cw * (0.16 + 0.68 * f);
              ctx.moveTo(lx, sy1 + 6);
              ctx.lineTo(lx, sy2 - 6);
            }
            ctx.stroke();
          }
          ctx.setLineDash([]);

          // Live surface charge polarity markers (+ / -) on the two metal plates (breathing with V_A - V_B!)
          if (cw >= 28 && ch >= 16) {
            const leftPositive = (aFirst && dV >= 0) || (!aFirst && dV < 0);
            ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const chargeAlpha = Math.max(0.35, 0.35 + fieldMag * 0.55 + dispMag * 0.2);
            if (cap.horizontal) {
              ctx.fillStyle = leftPositive
                ? `rgba(251, 191, 36, ${chargeAlpha.toFixed(2)})`
                : `rgba(56, 189, 248, ${chargeAlpha.toFixed(2)})`;
              ctx.fillText(leftPositive ? '+' : '−', sx1 + 7, sy1 + ch * 0.5);
              ctx.fillStyle = leftPositive
                ? `rgba(56, 189, 248, ${chargeAlpha.toFixed(2)})`
                : `rgba(251, 191, 36, ${chargeAlpha.toFixed(2)})`;
              ctx.fillText(leftPositive ? '−' : '+', sx2 - 7, sy1 + ch * 0.5);
            } else {
              ctx.fillStyle = leftPositive
                ? `rgba(251, 191, 36, ${chargeAlpha.toFixed(2)})`
                : `rgba(56, 189, 248, ${chargeAlpha.toFixed(2)})`;
              ctx.fillText(leftPositive ? '+' : '−', sx1 + cw * 0.5, sy1 + 7);
              ctx.fillStyle = leftPositive
                ? `rgba(56, 189, 248, ${chargeAlpha.toFixed(2)})`
                : `rgba(251, 191, 36, ${chargeAlpha.toFixed(2)})`;
              ctx.fillText(leftPositive ? '−' : '+', sx1 + cw * 0.5, sy2 - 7);
            }

            // Tiny E-field direction chevron in the center of the dielectric when V_A != V_B
            if (Math.abs(dV) > 0.015) {
              const mx = (sx1 + sx2) * 0.5;
              const my = (sy1 + sy2) * 0.5;
              ctx.strokeStyle = `rgba(196, 181, 253, ${(0.45 + fieldMag * 0.45).toFixed(2)})`;
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              if (cap.horizontal) {
                ctx.moveTo(mx - fieldDir * 3, my - 3.5);
                ctx.lineTo(mx + fieldDir * 3, my);
                ctx.lineTo(mx - fieldDir * 3, my + 3.5);
              } else {
                ctx.moveTo(mx - 3.5, my - fieldDir * 3);
                ctx.lineTo(mx, my + fieldDir * 3);
                ctx.lineTo(mx + 3.5, my - fieldDir * 3);
              }
              ctx.stroke();
            }
          }
          ctx.restore();
        }
      }

      // 2. QUIET STANDING FREE-ELECTRON SEA ON ALL ZERO-CURRENT / INPUT / DEAD-END METAL TRACES (ALWAYS AT REST!)
      for (const rChain of ff.network.restingWireChains) {
        if (rChain.totalLength < 1.2) continue;
        const pts = rChain.points;
        const cum = rChain.cumLengths;
        let legIdx = 0;
        for (let d = baseSpacingLambda * 0.5; d < rChain.totalLength; d += baseSpacingLambda) {
          while (legIdx < cum.length - 2 && cum[legIdx + 1] < d) legIdx++;
          const legStart = cum[legIdx];
          const legLen = Math.max(1e-6, cum[legIdx + 1] - legStart);
          const t = (d - legStart) / legLen;
          const wx = pts[legIdx].x + (pts[legIdx + 1].x - pts[legIdx].x) * t;
          const wy = pts[legIdx].y + (pts[legIdx + 1].y - pts[legIdx].y) * t;
          drawCarrierDot(cam.panX + wx * z, cam.panY - wy * z, 0, 0, 0, 1.85);
        }
      }

      // 3. LIVE STANDING + SMOOTHLY DRIFTING / SLOSHING CARRIERS ON ALL ACTIVE WIRES, RESISTORS & MULTI-LANE MOSFET CHANNELS!
      for (const chain of ff.network.chains) {
        if (chain.kind === 'cap_dielectric') continue;
        if (chain.totalLength < (chain.kind === 'channel' ? 0.3 : 0.65)) continue;

        const iUa = (ff.currents.get(chain.refSegId) ?? 0) * chain.refSign;
        const absI = Math.abs(iUa);
        const motionSign = (iUa >= 0 ? 1 : -1) * dirFlip;
        const stopFloor = isAcOnly ? 0.03 : 0.05;
        const motion =
          absI <= stopFloor ? 0 : Math.min(1, Math.pow(absI / refI, 0.62));

        // 3A. SILICON EXCLUSIVE: Multi-lane parallel carriers across real MOSFET channel width W!
        if (chain.kind === 'channel' && chain.channelRect && ff.frame) {
          const ms = chain.deviceId ? ff.frame.mosfetStates[chain.deviceId] : undefined;
          // When MOSFET is OFF, depleted gate blocks carriers (resting electrons wait outside on diffusion!)
          if (!ms || ms.region === 'OFF') continue;

          const ch = chain.channelRect;
          const isVert = chain.isVerticalGate ?? ch.y2 - ch.y1 >= ch.x2 - ch.x1;
          const chW = isVert ? ch.y2 - ch.y1 : ch.x2 - ch.x1;
          const lanes = Math.max(1, Math.min(4, Math.round((chW * z) / 13)));
          const spacingLambda = Math.min(baseSpacingLambda, Math.max(1.2, chain.totalLength * 0.9));
          const rawPhase = ff.phaseBySeg.get(chain.id) ?? 0;

          const p0 = chain.points[0];
          const p1 = chain.points[1];
          const dxS = p1.x - p0.x;
          const dyS = -(p1.y - p0.y);
          const dLen = Math.max(1e-6, Math.hypot(dxS, dyS));
          const ux = (dxS / dLen) * motionSign;
          const uy = (dyS / dLen) * motionSign;

          for (let lane = 0; lane < lanes; lane++) {
            const fW = (lane + 0.5) / lanes; // 0..1 uniformly across full physical transistor width W!
            const laneShift = (lane / lanes) * spacingLambda * 0.45;
            const startOffset =
              (((rawPhase + laneShift) % spacingLambda) + spacingLambda) % spacingLambda;
            const offsetNorm = (fW - 0.5) * 0.80; // -0.40 .. +0.40 of channel width W

            for (let d = startOffset; d < chain.totalLength; d += spacingLambda) {
              const t = d / chain.totalLength; // 0 at p0, 1 at p1
              let wx = p0.x + (p1.x - p0.x) * t;
              let wy = p0.y + (p1.y - p0.y) * t;
              if (isVert) {
                wy = (ch.y1 + ch.y2) * 0.5 + chW * offsetNorm;
              } else {
                wx = (ch.x1 + ch.x2) * 0.5 + chW * offsetNorm;
              }
              drawCarrierDot(cam.panX + wx * z, cam.panY - wy * z, ux, uy, motion, 1.6);
            }
          }
          continue;
        }

        // 3B. Active Metal/Diff Wires & Conductive Resistors (ALWAYS visible — calm standing dots when I=0, drifting/sloshing when I!=0!)
        const spacingLambda = baseSpacingLambda;
        const rawPhase = ff.phaseBySeg.get(chain.id) ?? 0;
        const startOffset = ((rawPhase % spacingLambda) + spacingLambda) % spacingLambda;
        const pts = chain.points;
        const cum = chain.cumLengths;
        let legIdx = 0;

        for (let d = startOffset; d < chain.totalLength; d += spacingLambda) {
          while (legIdx < cum.length - 2 && cum[legIdx + 1] < d) {
            legIdx++;
          }
          const legStart = cum[legIdx];
          const legLen = Math.max(1e-6, cum[legIdx + 1] - legStart);
          const t = (d - legStart) / legLen;
          const wx = pts[legIdx].x + (pts[legIdx + 1].x - pts[legIdx].x) * t;
          const wy = pts[legIdx].y + (pts[legIdx + 1].y - pts[legIdx].y) * t;
          const dxS = pts[legIdx + 1].x - pts[legIdx].x;
          const dyS = -(pts[legIdx + 1].y - pts[legIdx].y);
          const dLen = Math.max(1e-6, Math.hypot(dxS, dyS));
          const ux = (dxS / dLen) * motionSign;
          const uy = (dyS / dLen) * motionSign;

          drawCarrierDot(cam.panX + wx * z, cam.panY - wy * z, ux, uy, motion, 1.85);
        }
      }
      ctx.restore();
    }

    if (!cam.settings.enabled) return;
    renderArcadeFx(
      ctx,
      arcadeFxRef.current,
      cam.settings,
      cam.panX,
      cam.panY,
      cam.zoom,
      targetW,
      targetH
    );
  }, []);

  // Single crisp landing puff + thump ONLY when a dragged/resized/stretched selection is released on mouseUp!
  const emitArcadeDropPuff = useCallback(
    (rects: Rect[]) => {
      if (!arcadeSettings.enabled || rects.length === 0) return;
      triggerArcadeDropPuff(arcadeFxRef.current, arcadeSettings, rects);
      drawArcadeOverlayFrame();
      if (isArcadeFxActive(arcadeFxRef.current, arcadeSettings)) {
        setArcadeWakeSeq((n) => (n + 1) & 0xffff);
      }
    },
    [arcadeSettings, drawArcadeOverlayFrame]
  );

  const isArcadeInteracting = Boolean(
    moveStartLambda || activeResizeHandle || activeStretchEdge || draggingLabelId
  );

  // Refresh cached critter routes & diff box/MOSFET/DRC/LVS events ONLY when design/sim changes
  // (and defer birth/celebration checks until mouseUp release so dragging Poly over Diff stays calm!)
  useEffect(() => {
    if (!arcadeSettings.enabled) {
      arcadeFxRef.current = createArcadeFxState();
      drawArcadeOverlayFrame();
      return;
    }
    syncArcadeEvents(
      arcadeFxRef.current,
      arcadeSettings,
      boxes,
      mosfets,
      nets,
      simResult,
      drcViolations,
      lvsStatus,
      vddVoltage ?? tech.defaultVdd ?? 1.8,
      isArcadeInteracting,
      worldRectToLocal
    );
    drawArcadeOverlayFrame();
    if (isArcadeFxActive(arcadeFxRef.current, arcadeSettings)) {
      setArcadeWakeSeq((n) => (n + 1) & 0xffff);
    }
  }, [
    arcadeSettings,
    boxes,
    mosfets,
    nets,
    simResult,
    drcViolations,
    lvsStatus,
    vddVoltage,
    tech.defaultVdd,
    isArcadeInteracting,
    worldRectToLocal,
    drawArcadeOverlayFrame,
  ]);

  // Sync Neon Grid optical trace pulses when Neon Grid mode is active & geometry changes
  useEffect(() => {
    if (neonGridMode && !daVinciMode) {
      syncNeonPulsesFromBoxes(atmoFxRef.current, boxes);
    } else if (!stormMode) {
      atmoFxRef.current = createAtmosphereOverlayState();
    }
    drawArcadeOverlayFrame();
  }, [neonGridMode, stormMode, daVinciMode, boxes, drawArcadeOverlayFrame]);

  // Keep overlay locked to pan/zoom/resize in the same paint frame (zero camera lag!)
  useLayoutEffect(() => {
    const hasAtmo = (neonGridMode && !daVinciMode) || stormMode;
    if (
      !hasAtmo &&
      !isFalstadParticlesActive &&
      (!arcadeSettings.enabled || !isArcadeFxActive(arcadeFxRef.current, arcadeSettings))
    ) {
      return;
    }
    drawArcadeOverlayFrame();
  }, [
    pan,
    zoom,
    canvasSize,
    arcadeSettings,
    neonGridMode,
    stormMode,
    daVinciMode,
    isFalstadParticlesActive,
    suspendBackgroundLoops,
    drawArcadeOverlayFrame,
  ]);

  // Dedicated overlay rAF loop: ZERO React state updates, pauses on tab hidden or 3D/fullscreen modals, auto-sleeps at 0% CPU
  useEffect(() => {
    if (suspendBackgroundLoops) return;
    const hasAtmo = (neonGridMode && !daVinciMode) || stormMode;
    const hasArcade = arcadeSettings.enabled && isArcadeFxActive(arcadeFxRef.current, arcadeSettings);
    if (!hasAtmo && !hasArcade && !isFalstadParticlesActive) {
      drawArcadeOverlayFrame();
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let disposed = false;

    const scheduleNext = () => {
      if (disposed || document.hidden) return;
      rafId = requestAnimationFrame(tick);
    };

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || document.hidden) return;
      const dt = Math.min(0.05, Math.max(0.005, (now - lastTime) / 1000));
      lastTime = now;
      const cam = arcadeCameraRef.current;
      const w = cam.w || arcadeCanvasRef.current?.parentElement?.clientWidth || 1200;
      const h = cam.h || arcadeCanvasRef.current?.parentElement?.clientHeight || 800;
      const z = Math.max(0.25, cam.zoom);
      const padLambda = 4;
      const viewBounds = {
        minX: -cam.panX / z - padLambda,
        maxX: (w - cam.panX) / z + padLambda,
        minY: (cam.panY - h) / z - padLambda,
        maxY: cam.panY / z + padLambda,
      };

      // Smoothly integrate calm Drude carrier displacement along every continuous FlowChain!
      // Calm, watchable drift velocity (0 at I = 0 -> smooth forward/back AC slosh & gentle deceleration to a dead stop!)
      const ff = falstadFlowRef.current;
      if (ff.active && ff.network && ff.currents) {
        const dirFlip = ff.electronFlow ? -1 : 1;
        const isAcOnly = ff.acSmallSignalFlow;
        const refI = isAcOnly
          ? Math.max(1.0, ff.peakCurrentUa * 0.65)
          : Math.max(12, ff.peakCurrentUa * 0.55);
        const stopFloor = isAcOnly ? 0.03 : 0.05;

        for (const chain of ff.network.chains) {
          const iUa = (ff.currents.get(chain.refSegId) ?? 0) * chain.refSign;
          const absI = Math.abs(iUa);
          if (absI <= stopFloor) continue;
          const sign = (iUa >= 0 ? 1 : -1) * dirFlip;
          const norm = absI / refI;
          // Zen, watchable drift speed in lambda/sec (never frantic strobing!)
          const speedLambdaPerSec = Math.min(9.5, 6.0 * Math.pow(norm, 0.72));
          const prev = ff.phaseBySeg.get(chain.id) ?? 0;
          ff.phaseBySeg.set(chain.id, prev + sign * speedLambdaPerSec * dt);
        }
        // Subtle displacement E-field phase inside MIM/MOM capacitors
        for (const cap of ff.network.capacitors) {
          const iCap = ff.currents.get(cap.refSegId) ?? 0;
          if (Math.abs(iCap) <= stopFloor) continue;
          const sgn = iCap >= 0 ? 1 : -1;
          const spd = Math.min(5.0, 3.2 * Math.pow(Math.abs(iCap) / Math.max(0.5, refI * 0.3), 0.7));
          const prev = ff.phaseBySeg.get(`cap_${cap.id}`) ?? 0;
          ff.phaseBySeg.set(`cap_${cap.id}`, prev + sgn * spd * dt);
        }
      }

      if (cam.neonGridMode || cam.stormMode) {
        stepAtmosphereOverlay(atmoFxRef.current, cam.neonGridMode, cam.stormMode, dt, w, h);
      }
      if (cam.settings.enabled) {
        stepArcadeFx(arcadeFxRef.current, cam.settings, dt, viewBounds, z);
      }
      drawArcadeOverlayFrame();

      if (
        cam.neonGridMode ||
        cam.stormMode ||
        ff.active ||
        isArcadeFxActive(arcadeFxRef.current, cam.settings)
      ) {
        scheduleNext();
      }
    };

    const onVisibilityChange = () => {
      if (disposed) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        lastTime = performance.now();
        const cam = arcadeCameraRef.current;
        if (
          (cam.neonGridMode ||
            cam.stormMode ||
            falstadFlowRef.current.active ||
            isArcadeFxActive(arcadeFxRef.current, cam.settings)) &&
          !rafId
        ) {
          scheduleNext();
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    scheduleNext();

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    arcadeSettings,
    arcadeWakeSeq,
    neonGridMode,
    stormMode,
    daVinciMode,
    isFalstadParticlesActive,
    suspendBackgroundLoops,
    drawArcadeOverlayFrame,
  ]);

  const handleSelectIntersectingSameLayer = useCallback(() => {
    if (selectedBoxIds.length === 0) return;
    const connected = findIntersectingSameLayerBoxIds(boxes, selectedBoxIds);
    setSelectedBoxIds(connected);
  }, [boxes, selectedBoxIds]);

  const handleMergeSameLayer = useCallback(() => {
    const res = mergeSameLayerBoxes(
      boxes,
      selectedBoxIds.length > 0 ? selectedBoxIds : undefined
    );
    if (res.changed) {
      onCommitBoxesMove(boxes, res.boxes);
      setSelectedBoxIds(res.mergedIds);
      showToast(
        lang === 'en'
          ? 'Merged overlapping same-layer shapes (R/C passives protected)'
          : 'Aynı katmandaki çakışan şekiller birleştirildi (R/C pasifler korundu)'
      );
    } else {
      const selSet = new Set(selectedBoxIds);
      const hasPassive = (selectedBoxIds.length > 0
        ? boxes.filter((b) => selSet.has(b.id))
        : boxes
      ).some((b) => Boolean(b.passiveMeta || b.isResistorBody));
      if (hasPassive) {
        showToast(
          lang === 'en'
            ? 'Already clean — passive R/C shapes stay separate to prevent short circuits'
            : 'Zaten temiz — kısa devreyi önlemek için pasif R/C yapıları korunur'
        );
      }
      if (res.mergedIds.length > 0) {
        setSelectedBoxIds(res.mergedIds);
      }
    }
  }, [boxes, selectedBoxIds, onCommitBoxesMove, showToast, lang]);

  // --- COPY / PASTE / DUPLICATE / ARRAY (Supports Boxes + Hierarchical CellInstances + Labels!) ---
  const handleCopySelection = useCallback(() => {
    if (selectedBoxIds.length === 0 && selectedInstanceIds.length === 0) return;
    const selInsts = instances.filter((i) => selectedInstanceIds.includes(i.id));
    const instBounds = selInsts
      .map((i) => computeInstanceBounds(i, cellLibrary))
      .filter((r): r is Rect => Boolean(r));
    const clip = buildClipboardFromSelection(
      boxes,
      labels,
      selectedBoxIds,
      selInsts,
      instBounds
    );
    if (!clip) return;
    setClipboard(clip);
    setPasteStepCount(0);
    const instCount = clip.instances?.length ?? 0;
    showToast(
      lang === 'en'
        ? `Copied ${instCount > 0 ? `${instCount} cell(s) + ` : ''}${clip.boxes.length} box(es) & ${clip.labels.length} label(s)`
        : `${instCount > 0 ? `${instCount} hücre + ` : ''}${clip.boxes.length} kutu ve ${clip.labels.length} etiket kopyalandı`
    );
  }, [boxes, instances, cellLibrary, labels, selectedBoxIds, selectedInstanceIds, lang, showToast]);

  const handlePasteClipboard = useCallback(
    (atCursor = false) => {
      if (!clipboard || (clipboard.boxes.length === 0 && (clipboard.instances?.length ?? 0) === 0)) return;
      const step = pasteStepCount + 1;
      const dx = atCursor
        ? hoverPoint.x - clipboard.bbox.x1
        : step * 4;
      const dy = atCursor
        ? hoverPoint.y - clipboard.bbox.y1
        : 0;

      const inst = instantiateClipboard(clipboard, dx, dy, boxes, instances);
      const nextBoxes = [...boxes, ...inst.boxes];
      const nextLabels = [...labels, ...inst.labels];
      const nextInstances =
        inst.instances.length > 0 ? [...instances, ...inst.instances] : undefined;
      onCommitBoxesMove(
        boxes,
        nextBoxes,
        labels,
        nextLabels,
        nextInstances ? instances : undefined,
        nextInstances
      );
      setSelectedBoxIds(inst.boxes.map((b) => b.id));
      syncSelectedInstances(inst.instances.map((i) => i.id));
      setSelectedLabelIds(inst.labels.map((l) => l.id));
      setOverlappingBoxIds([]);
      setPasteStepCount(step);
      showToast(
        lang === 'en'
          ? `Pasted ${inst.instances.length > 0 ? `${inst.instances.length} cell(s) + ` : ''}${inst.boxes.length} box(es)`
          : `${inst.instances.length > 0 ? `${inst.instances.length} hücre + ` : ''}${inst.boxes.length} kutu yapıştırıldı`
      );
    },
    [
      clipboard,
      pasteStepCount,
      hoverPoint,
      boxes,
      instances,
      labels,
      onCommitBoxesMove,
      syncSelectedInstances,
      lang,
      showToast,
    ]
  );

  const handleDuplicateSelection = useCallback(() => {
    if (selectedBoxIds.length === 0 && selectedInstanceIds.length === 0) return;
    const selInsts = instances.filter((i) => selectedInstanceIds.includes(i.id));
    const instBounds = selInsts
      .map((i) => computeInstanceBounds(i, cellLibrary))
      .filter((r): r is Rect => Boolean(r));
    const clip = buildClipboardFromSelection(
      boxes,
      labels,
      selectedBoxIds,
      selInsts,
      instBounds
    );
    if (!clip) return;
    const spanW = clip.bbox.x2 - clip.bbox.x1;
    const dx = Math.max(4, spanW + 4);
    const inst = instantiateClipboard(clip, dx, 0, boxes, instances);
    const nextBoxes = [...boxes, ...inst.boxes];
    const nextLabels = [...labels, ...inst.labels];
    const nextInstances =
      inst.instances.length > 0 ? [...instances, ...inst.instances] : undefined;
    onCommitBoxesMove(
      boxes,
      nextBoxes,
      labels,
      nextLabels,
      nextInstances ? instances : undefined,
      nextInstances
    );
    setSelectedBoxIds(inst.boxes.map((b) => b.id));
    syncSelectedInstances(inst.instances.map((i) => i.id));
    setSelectedLabelIds(inst.labels.map((l) => l.id));
    setOverlappingBoxIds([]);
    showToast(
      lang === 'en'
        ? `Duplicated ${inst.instances.length > 0 ? `${inst.instances.length} cell(s) + ` : ''}${inst.boxes.length} box(es) (+${dx}λ)`
        : `${inst.instances.length > 0 ? `${inst.instances.length} hücre + ` : ''}${inst.boxes.length} kutu çoğaltıldı (+${dx}λ)`
    );
  }, [
    boxes,
    instances,
    cellLibrary,
    labels,
    selectedBoxIds,
    selectedInstanceIds,
    onCommitBoxesMove,
    syncSelectedInstances,
    lang,
    showToast,
  ]);

  const handleApplyArrayDuplicate = useCallback(() => {
    if (selectedBoxIds.length === 0) return;
    const r = Math.max(1, Math.min(12, arrayRows));
    const c = Math.max(1, Math.min(12, arrayCols));
    if (r === 1 && c === 1) {
      setShowArrayPopover(false);
      return;
    }
    const res = createArrayDuplicate(
      boxes,
      labels,
      selectedBoxIds,
      r,
      c,
      arrayGapX,
      arrayGapY,
      arrayLabelMode
    );
    onCommitBoxesMove(boxes, res.boxes, labels, res.labels);
    setSelectedBoxIds(res.newIds);
    setShowArrayPopover(false);
    showToast(
      lang === 'en'
        ? `Created ${c}×${r} array (${res.newIds.length} boxes)`
        : `${c}×${r} dizi oluşturuldu (${res.newIds.length} kutu)`
    );
  }, [
    boxes,
    labels,
    selectedBoxIds,
    arrayRows,
    arrayCols,
    arrayGapX,
    arrayGapY,
    arrayLabelMode,
    onCommitBoxesMove,
    lang,
    showToast,
  ]);

  // --- TRANSFORM (FLIP X, FLIP Y, ROTATE 90 CW) — Supports flat boxes, grouped devices, hierarchical SREFs, AND mid-drag rotation! ---
  const handleTransform = useCallback(
    (action: 'flipX' | 'flipY' | 'rotate90') => {
      if (selectedBoxIds.length === 0 && selectedInstanceIds.length === 0) return;

      // 1. If >40 items are currently in wireframe ghost-drag mode (dragPreviewDelta active),
      //    bake the current preview offset into working copies first so rotating mid-drag never snaps back!
      const previewDx = moveStartLambda && dragPreviewDelta ? dragPreviewDelta.dx : 0;
      const previewDy = moveStartLambda && dragPreviewDelta ? dragPreviewDelta.dy : 0;
      const moveBoxSet =
        dragMoveTargetRef.current.boxIds.size > 0
          ? dragMoveTargetRef.current.boxIds
          : new Set(selectedBoxIds);
      const moveInstSet =
        dragMoveTargetRef.current.instIds.size > 0
          ? dragMoveTargetRef.current.instIds
          : new Set(selectedInstanceIds);
      const workBoxes =
        previewDx !== 0 || previewDy !== 0
          ? boxes.map((b) =>
              moveBoxSet.has(b.id)
                ? { ...b, x1: b.x1 + previewDx, x2: b.x2 + previewDx, y1: b.y1 + previewDy, y2: b.y2 + previewDy }
                : b
            )
          : boxes;
      const workLabels =
        (previewDx !== 0 || previewDy !== 0) && moveAssocLabelIds.size > 0
          ? labels.map((l) =>
              moveAssocLabelIds.has(l.id) ? { ...l, x: l.x + previewDx, y: l.y + previewDy } : l
            )
          : labels;
      const workInstances =
        previewDx !== 0 || previewDy !== 0
          ? instances.map((inst) =>
              moveInstSet.has(inst.id) ? { ...inst, x: inst.x + previewDx, y: inst.y + previewDy } : inst
            )
          : instances;

      // 2. Compute shared bounding box across all selected boxes + selected hierarchical SREF instances
      const selBoxSet = new Set(selectedBoxIds);
      const selInstSet = new Set(selectedInstanceIds);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const b of workBoxes) {
        if (!selBoxSet.has(b.id)) continue;
        minX = Math.min(minX, b.x1, b.x2);
        minY = Math.min(minY, b.y1, b.y2);
        maxX = Math.max(maxX, b.x1, b.x2);
        maxY = Math.max(maxY, b.y1, b.y2);
      }
      for (const inst of workInstances) {
        if (!selInstSet.has(inst.id)) continue;
        const ib = computeInstanceBounds(inst, cellLibrary);
        if (!ib) continue;
        minX = Math.min(minX, ib.x1, ib.x2);
        minY = Math.min(minY, ib.y1, ib.y2);
        maxX = Math.max(maxX, ib.x1, ib.x2);
        maxY = Math.max(maxY, ib.y1, ib.y2);
      }
      if (!Number.isFinite(minX)) return;

      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const sumX = minX + maxX;
      const sumY = minY + maxY;
      const xformPt = (x: number, y: number): { x: number; y: number } => {
        if (action === 'flipX') return { x: sumX - x, y };
        if (action === 'flipY') return { x, y: sumY - y };
        const dx = x - cx;
        const dy = y - cy;
        return { x: Math.round(cx + dy), y: Math.round(cy - dx) };
      };

      // 3. Transform selected flat boxes + associated labels
      let nextBoxes = workBoxes;
      let nextLabels = workLabels;
      let boxesChanged = false;
      if (selectedBoxIds.length > 0) {
        if (selectedInstanceIds.length === 0) {
          const res = transformSelection(workBoxes, workLabels, selectedBoxIds, action);
          if (res.changed) {
            nextBoxes = res.boxes;
            nextLabels = res.labels;
            boxesChanged = true;
          }
        } else {
          // Mixed selection: transform boxes & associated labels around shared (cx, cy)
          const assocLblIds = new Set(
            findAssociatedLabels(
              workBoxes.filter((b) => selBoxSet.has(b.id)),
              workLabels
            ).map((l) => l.id)
          );
          nextBoxes = workBoxes.map((b) => {
            if (!selBoxSet.has(b.id)) return b;
            const p1 = xformPt(Math.min(b.x1, b.x2), Math.min(b.y1, b.y2));
            const p2 = xformPt(Math.max(b.x1, b.x2), Math.max(b.y1, b.y2));
            const nx1 = Math.min(p1.x, p2.x);
            const nx2 = Math.max(p1.x, p2.x);
            const ny1 = Math.min(p1.y, p2.y);
            const ny2 = Math.max(p1.y, p2.y);
            return { ...b, x1: nx1, y1: ny1, x2: Math.max(nx1 + 1, nx2), y2: Math.max(ny1 + 1, ny2) };
          });
          nextLabels = workLabels.map((l) => {
            if (!assocLblIds.has(l.id)) return l;
            const p = xformPt(l.x, l.y);
            return { ...l, x: Math.round(p.x), y: Math.round(p.y) };
          });
          boxesChanged = true;
        }
      }

      // 4. Transform selected hierarchical SREF instances (keeping each centered around its transformed bbox center!)
      let nextInstances = workInstances;
      let instsChanged = false;
      if (selectedInstanceIds.length > 0) {
        nextInstances = workInstances.map((inst) => {
          if (!selInstSet.has(inst.id)) return inst;
          const oldB = computeInstanceBounds(inst, cellLibrary);
          const oldCx = oldB ? (oldB.x1 + oldB.x2) / 2 : inst.x;
          const oldCy = oldB ? (oldB.y1 + oldB.y2) / 2 : inst.y;
          const targetCenter = xformPt(oldCx, oldCy);
          const nextOrient = applyWorldOrthoAction(inst, action);
          const updated: CellInstance = {
            ...inst,
            ...nextOrient,
          };
          const newB = computeInstanceBounds(updated, cellLibrary);
          if (newB) {
            const newCx = (newB.x1 + newB.x2) / 2;
            const newCy = (newB.y1 + newB.y2) / 2;
            updated.x = Math.round(updated.x + (targetCenter.x - newCx));
            updated.y = Math.round(updated.y + (targetCenter.y - newCy));
          }
          return updated;
        });
        instsChanged = true;
      }

      if (!boxesChanged && !instsChanged) return;

      // 5. CRITICAL: If user pressed R/H/V MID-DRAG (while moveStartLambda is active),
      //    update live geometry AND re-base moveInitial* + moveStartLambda so moving the mouse
      //    continues dragging the ROTATED shape instead of snapping back to the unrotated snapshot!
      if (moveStartLambda) {
        if (boxesChanged) {
          onUpdateBoxes(nextBoxes);
          onUpdateLabels(nextLabels);
        }
        if (instsChanged) {
          const liveInstUpdater = onUpdateInstancesLive ?? onUpdateInstances;
          liveInstUpdater?.(nextInstances);
        }
        setMoveInitialBoxes(nextBoxes);
        setMoveInitialLabels(nextLabels);
        setMoveInitialInstances(nextInstances);
        setMoveStartLambda(hoverPoint);
        setDragPreviewDelta(null);
      } else {
        onCommitBoxesMove(
          boxes,
          nextBoxes,
          labels,
          nextLabels,
          instsChanged ? instances : undefined,
          instsChanged ? nextInstances : undefined
        );
      }
    },
    [
      boxes,
      labels,
      instances,
      cellLibrary,
      selectedBoxIds,
      selectedInstanceIds,
      moveStartLambda,
      dragPreviewDelta,
      moveAssocLabelIds,
      hoverPoint,
      onUpdateBoxes,
      onUpdateLabels,
      onUpdateInstancesLive,
      onUpdateInstances,
      onCommitBoxesMove,
    ]
  );

  // --- ALIGNMENT & DISTRIBUTE ---
  const handleAlign = useCallback(
    (mode: AlignMode) => {
      if (selectedBoxIds.length < 2) return;
      const res = alignSelection(boxes, labels, selectedBoxIds, mode);
      if (res.changed) {
        onCommitBoxesMove(boxes, res.boxes, labels, res.labels);
        showToast(
          lang === 'en' ? `Aligned (${mode})` : `Hizalandı (${mode})`
        );
      }
    },
    [boxes, labels, selectedBoxIds, onCommitBoxesMove, lang, showToast]
  );

  const handleDistribute = useCallback(
    (axis: DistributeAxis) => {
      if (selectedBoxIds.length < 3) return;
      const res = distributeSelection(boxes, labels, selectedBoxIds, axis);
      if (res.changed) {
        onCommitBoxesMove(boxes, res.boxes, labels, res.labels);
        showToast(
          lang === 'en'
            ? `Distributed (${axis})`
            : axis === 'horizontal'
            ? 'Yatay eşit dağıtıldı'
            : 'Dikey eşit dağıtıldı'
        );
      }
    },
    [boxes, labels, selectedBoxIds, onCommitBoxesMove, lang, showToast]
  );

  // --- GROUP / FLATTEN SUBCIRCUIT INSTANCES (Unified across Boxes + Hierarchical CellInstances + Labels!) ---
  // Selection unit count (each group counts as 1 unit; each ungrouped box or cell instance counts as 1 unit)
  const selectionUnitCount = useMemo(() => {
    const bIdSet = new Set(selectedBoxIds);
    const iIdSet = new Set(selectedInstanceIds);
    const groups = new Set<string>();
    let standalone = 0;
    for (const b of boxes) {
      if (!bIdSet.has(b.id)) continue;
      if (b.groupId) groups.add(b.groupId);
      else standalone++;
    }
    for (const inst of instances) {
      if (!iIdSet.has(inst.id)) continue;
      if (inst.groupId) groups.add(inst.groupId);
      else standalone++;
    }
    return groups.size + standalone;
  }, [boxes, instances, selectedBoxIds, selectedInstanceIds]);

  const handleGroupSelection = useCallback(() => {
    if (selectedBoxIds.length + selectedInstanceIds.length < 2) return;
    const bIdSet = new Set(selectedBoxIds);
    const iIdSet = new Set(selectedInstanceIds);
    const selBoxes = boxes.filter((b) => bIdSet.has(b.id));
    const selInsts = instances.filter((i) => iIdSet.has(i.id));

    // Also include all members of any partially-selected existing group so nothing gets orphaned
    const touchedGroups = new Set<string>();
    for (const b of selBoxes) if (b.groupId) touchedGroups.add(b.groupId);
    for (const i of selInsts) if (i.groupId) touchedGroups.add(i.groupId);
    for (const b of boxes) if (b.groupId && touchedGroups.has(b.groupId)) bIdSet.add(b.id);
    for (const i of instances) if (i.groupId && touchedGroups.has(i.groupId)) iIdSet.add(i.id);

    const finalSelBoxes = boxes.filter((b) => bIdSet.has(b.id));
    const finalSelInsts = instances.filter((i) => iIdSet.has(i.id));
    const instBounds: Rect[] = [];
    for (const inst of finalSelInsts) {
      const ib = computeInstanceBounds(inst, cellLibrary);
      if (ib) instBounds.push(ib);
    }

    const assocLblIds = new Set<string>([
      ...selectedLabelIds,
      ...findAssociatedLabels(finalSelBoxes, labels).map((l) => l.id),
    ]);
    for (const l of labels) {
      if (l.groupId && touchedGroups.has(l.groupId)) {
        assocLblIds.add(l.id);
      } else if (
        instBounds.some(
          (ib) => l.x >= ib.x1 - 1 && l.x <= ib.x2 + 1 && l.y >= ib.y1 - 1 && l.y <= ib.y2 + 1
        )
      ) {
        assocLblIds.add(l.id);
      }
    }

    const existingNames = new Set<string>([
      ...(boxes.map((b) => b.groupName).filter(Boolean) as string[]),
      ...(instances.map((i) => i.groupName).filter(Boolean) as string[]),
    ]);
    let idx = existingNames.size + 1;
    let groupName = `U${idx}:GROUP`;
    while (existingNames.has(groupName)) {
      idx++;
      groupName = `U${idx}:GROUP`;
    }
    const groupId = `grp-${Date.now().toString(36)}`;
    const nextBoxes = boxes.map((b) =>
      bIdSet.has(b.id) ? { ...b, groupId, groupName } : b
    );
    const nextInstances = instances.map((i) =>
      iIdSet.has(i.id) ? { ...i, groupId, groupName } : i
    );
    const nextLabels = labels.map((l) =>
      assocLblIds.has(l.id) ? { ...l, groupId, groupName } : l
    );
    onCommitBoxesMove(boxes, nextBoxes, labels, nextLabels, instances, nextInstances);
    setSelectedBoxIds(Array.from(bIdSet));
    syncSelectedInstances(Array.from(iIdSet));
    setSelectedLabelIds(Array.from(assocLblIds));
    const partsEn: string[] = [];
    const partsTr: string[] = [];
    if (iIdSet.size > 0) {
      partsEn.push(`${iIdSet.size} cell${iIdSet.size > 1 ? 's' : ''}`);
      partsTr.push(`${iIdSet.size} hücre`);
    }
    if (bIdSet.size > 0) {
      partsEn.push(`${bIdSet.size} shape${bIdSet.size > 1 ? 's' : ''}`);
      partsTr.push(`${bIdSet.size} şekil`);
    }
    showToast(
      lang === 'en'
        ? `Grouped as ${groupName} (${partsEn.join(' + ')})`
        : `${groupName} olarak gruplandı (${partsTr.join(' + ')})`
    );
  }, [
    boxes,
    instances,
    labels,
    cellLibrary,
    selectedBoxIds,
    selectedInstanceIds,
    selectedLabelIds,
    onCommitBoxesMove,
    syncSelectedInstances,
    lang,
    showToast,
  ]);

  const handleFlattenSelection = useCallback(() => {
    if (selectedGroupIds.length === 0) return;
    const gSet = new Set(selectedGroupIds);
    const nextBoxes = boxes.map((b) => {
      if (!b.groupId || !gSet.has(b.groupId)) return b;
      const copy = { ...b };
      delete copy.groupId;
      delete copy.groupName;
      return copy;
    });
    const nextInstances = instances.map((i) => {
      if (!i.groupId || !gSet.has(i.groupId)) return i;
      const copy = { ...i };
      delete copy.groupId;
      delete copy.groupName;
      return copy;
    });
    const nextLabels = labels.map((l) => {
      if (!l.groupId || !gSet.has(l.groupId)) return l;
      const copy = { ...l };
      delete copy.groupId;
      delete copy.groupName;
      return copy;
    });
    onCommitBoxesMove(boxes, nextBoxes, labels, nextLabels, instances, nextInstances);
    showToast(
      lang === 'en'
        ? 'Ungrouped selection into individual editable units'
        : 'Grup çözüldü — birimler artık tekil düzenlenebilir'
    );
  }, [boxes, instances, labels, selectedGroupIds, onCommitBoxesMove, lang, showToast]);

  // Keyboard navigation & editing shortcuts (Ctrl+C/V/D/A, Flip, Rotate, Delete, Tab, I, M, F, Esc, Arrows)
  // Uses a ref + capture-phase listener mounted once so LayoutCanvas ALWAYS handles editing keys (R/H/V/O/I/M)
  // BEFORE App.tsx's bubble-phase layer hotkeys (e.g. Via 3 = 'r'), with zero stale closures or listener churn!
  const keyDownHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyDownHandlerRef.current = (e: KeyboardEvent) => {
    if (disableShortcuts) return;
    if (
      document.activeElement &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
    ) {
      return;
    }

      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      // Placement mode shortcuts (R rotate, H/F flipX, V flipY, Esc cancel)
      if (placingCell) {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancelPlaceCell();
          return;
        }
        if (!mod && k === 'r') {
          e.preventDefault();
          setPlaceTransform((t) => applyWorldOrthoAction(t, 'rotate90'));
          return;
        }
        if (!mod && (k === 'h' || k === 'f')) {
          e.preventDefault();
          setPlaceTransform((t) => applyWorldOrthoAction(t, 'flipX'));
          return;
        }
        if (!mod && k === 'v') {
          e.preventDefault();
          setPlaceTransform((t) => applyWorldOrthoAction(t, 'flipY'));
          return;
        }
        return;
      }

      // Copy / Paste / Duplicate / Select All
      if (mod && k === 'c' && (selectedBoxIds.length > 0 || selectedInstanceIds.length > 0)) {
        e.preventDefault();
        handleCopySelection();
        return;
      }
      if (mod && k === 'v' && clipboard) {
        e.preventDefault();
        handlePasteClipboard(false);
        return;
      }
      if (mod && k === 'd' && (selectedBoxIds.length > 0 || selectedInstanceIds.length > 0)) {
        e.preventDefault();
        handleDuplicateSelection();
        return;
      }
      if (mod && k === 'a') {
        e.preventDefault();
        const visIds = boxes
          .filter((b) => visibleLayers[b.layer])
          .map((b) => b.id);
        setSelectedBoxIds(visIds);
        syncSelectedInstances(instances.map((i) => i.id));
        setSelectedLabelIds(labels.map((l) => l.id));
        return;
      }
      if (mod && k === 'g') {
        e.preventDefault();
        if (e.shiftKey) {
          handleFlattenSelection();
        } else {
          handleGroupSelection();
        }
        return;
      }

      // Hierarchy Display Shortcut: Ctrl+F -> BBox view!
      if (mod && k === 'f') {
        e.preventDefault();
        onToggleHierarchyDisplayMode?.('bbox');
        showToast(
          lang === 'en'
            ? 'Hierarchy Display: Bounding Boxes Only (Ctrl+F — press Shift+F to expand)'
            : 'Hiyerarşi Görünümü: Sadece Çerçeve Kutuları (Ctrl+F — açmak için Shift+F)'
        );
        return;
      }
      // Duplicate selected hierarchical instance (Ctrl+D)
      if (mod && k === 'd' && selectedInstanceId && onUpdateInstances) {
        const src = instances.find((i) => i.id === selectedInstanceId);
        if (src) {
          e.preventDefault();
          const ib = computeInstanceBounds(src, cellLibrary);
          const dx = ib ? Math.max(8, ib.x2 - ib.x1 + 4) : 16;
          const dup: CellInstance = {
            ...src,
            id: `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            name: `${src.name}_DUP`,
            x: src.x + dx,
          };
          onUpdateInstances([...instances, dup]);
          onSelectInstanceId?.(dup.id);
          showToast(
            lang === 'en'
              ? `Duplicated live reference ${dup.name}`
              : `Canlı referans ${dup.name} çoğaltıldı`
          );
          return;
        }
      }

      if (mod) return;

      // Hierarchy & Productivity Shortcuts!
      if (k === 'f' && e.shiftKey) {
        e.preventDefault();
        onToggleHierarchyDisplayMode?.('expanded');
        showToast(
          lang === 'en'
            ? 'Hierarchy Display: Full Expanded Geometry (Shift+F)'
            : 'Hiyerarşi Görünümü: Tam Açık Geometri (Shift+F)'
        );
        return;
      }
      if (k === 'x' && e.shiftKey && editStack.length > 0) {
        e.preventDefault();
        onPopEditInPlace?.();
        return;
      }
      if (k === 'x' && !e.shiftKey && selectedInstanceId && onEnterEditInPlace) {
        const inst = instances.find((i) => i.id === selectedInstanceId);
        if (inst) {
          e.preventDefault();
          onEnterEditInPlace(inst, 0, 0);
          return;
        }
      }
      if (k === 'k' && e.shiftKey && persistentRulers.length > 0) {
        e.preventDefault();
        setPersistentRulers([]);
        setRulerRect(null);
        showToast(lang === 'en' ? 'Cleared all rulers (Shift+K)' : 'Tüm cetveller temizlendi (Shift+K)');
        return;
      }
      if (k === 'o') {
        e.preventDefault();
        handleInsertMultiViaArray();
        return;
      }

      // Instance delete shortcut when a single ungrouped instance is selected
      // (Note: R / H / Shift+V intentionally fall through to unified handleTransform below so
      //  single SREF instances rotate around their bbox center AND preserve orientation mid-drag!)
      if (
        selectedInstanceIds.length === 1 &&
        selectedBoxIds.length === 0 &&
        selectedGroupIds.length === 0 &&
        onUpdateInstances
      ) {
        const selInst = instances.find((i) => i.id === selectedInstanceIds[0]);
        if (selInst && (e.key === 'Delete' || e.key === 'Backspace')) {
          e.preventDefault();
          onUpdateInstances(instances.filter((i) => i.id !== selInst.id));
          onSelectInstanceId?.(null);
          showToast(lang === 'en' ? `Deleted instance ${selInst.name}` : `${selInst.name} örneği silindi`);
          return;
        }
      }

      // Floating Quick-Stitch Chip shortcuts (Enter commits all clean stitches in 1 step; Esc dismisses quietly)
      if (pendingDropStitch && !wireAnchor && !placingCell) {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitPendingDropStitch();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          offerDropStitch(null);
          return;
        }
      }

      // Active Wire Routing shortcuts (Tab: Magnetic Auto-Connect, Space / '/' flip bend, '[' / ']' width, PageUp / PageDown Auto-Via!)
      if (activeTool === 'wire') {
        if (
          e.key === 'Tab' &&
          wireAnchor &&
          activeWireMagnet.mode === 'connect' &&
          activeWireMagnet.pin
        ) {
          e.preventDefault();
          commitMagneticWireEnd(activeWireMagnet);
          return;
        }
        if (e.key === ' ' || e.key === '/') {
          e.preventDefault();
          setWireBendMode((m) => (m === 'hv' ? 'vh' : 'hv'));
          return;
        }
        if (e.key === '[') {
          e.preventDefault();
          const minW = Math.max(2, tech.layers[wireLayer]?.minWidthLambda || 3);
          const step = wireWidthStepFor(Math.max(minW, wireWidthLambda - 1));
          setWireWidthOverride((prev) => Math.max(minW, (prev ?? minW) - step));
          return;
        }
        if (e.key === ']') {
          e.preventDefault();
          const minW = Math.max(2, tech.layers[wireLayer]?.minWidthLambda || 3);
          const step = wireWidthStepFor(wireWidthLambda);
          setWireWidthOverride((prev) => Math.min(MAX_WIRE_WIDTH_LAMBDA, (prev ?? minW) + step));
          return;
        }
        if (e.key === 'PageUp' || e.key === '+' || e.key === '=') {
          e.preventDefault();
          handleWireStepDelta(1);
          return;
        }
        if (e.key === 'PageDown' || e.key === '-') {
          e.preventDefault();
          handleWireStepDelta(-1);
          return;
        }
        if ((e.key === 'Escape' || e.key === 'Enter') && wireAnchor) {
          e.preventDefault();
          setWireAnchor(null);
          setWireStartViaBoxes([]);
          return;
        }
      }

      // Selected Wire Width Grow/Shrink ('[' / ']') in Select mode!
      if (activeTool === 'select' && selectedBoxIds.length > 0) {
        if (e.key === '[') {
          e.preventDefault();
          handleResizeSelectedWireWidth(-1, false);
          return;
        }
        if (e.key === ']') {
          e.preventDefault();
          handleResizeSelectedWireWidth(1, false);
          return;
        }
      }

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        (selectedBoxIds.length > 0 ||
          selectedLabelIds.length > 0 ||
          selectedInstanceIds.length > 0)
      ) {
        e.preventDefault();
        if (onDeleteSelection) {
          onDeleteSelection(selectedBoxIds, selectedLabelIds, selectedInstanceIds);
        } else {
          if (selectedBoxIds.length > 0) onDeleteBoxIds(selectedBoxIds);
          if (selectedInstanceIds.length > 0 && onUpdateInstances) {
            const delSet = new Set(selectedInstanceIds);
            onUpdateInstances(instances.filter((i) => !delSet.has(i.id)));
          }
          for (const lid of selectedLabelIds) onDeleteLabel(lid);
        }
        if (
          selectedLabelIds.length > 0 &&
          selectedBoxIds.length === 0 &&
          selectedInstanceIds.length === 0
        ) {
          showToast(
            lang === 'en'
              ? `Deleted ${selectedLabelIds.length} port label(s)`
              : `${selectedLabelIds.length} port etiketi silindi`
          );
        }
        setSelectedBoxIds([]);
        syncSelectedInstances([]);
        setSelectedLabelIds([]);
        setOverlappingBoxIds([]);
        setShowArrayPopover(false);
        return;
      } else if (e.key === 'Tab' && overlappingBoxIds.length > 1) {
        e.preventDefault();
        const curId = selectedBoxIds[0];
        const idx = overlappingBoxIds.indexOf(curId);
        const nextId = overlappingBoxIds[(idx + 1) % overlappingBoxIds.length];
        if (nextId) {
          setSelectedBoxIds([nextId]);
        }
      } else if (k === 'r' && (selectedBoxIds.length > 0 || selectedInstanceIds.length > 0)) {
        e.preventDefault();
        handleTransform('rotate90');
      } else if (k === 'h' && (selectedBoxIds.length > 0 || selectedInstanceIds.length > 0)) {
        e.preventDefault();
        handleTransform('flipX');
      } else if (k === 'v' && e.shiftKey && (selectedBoxIds.length > 0 || selectedInstanceIds.length > 0)) {
        e.preventDefault();
        handleTransform('flipY');
      } else if (k === 'i' && selectedBoxIds.length > 0) {
        e.preventDefault();
        handleSelectIntersectingSameLayer();
      } else if (k === 'm') {
        e.preventDefault();
        handleMergeSameLayer();
      } else if (k === 'f') {
        fitViewToLayout();
      } else if (e.key === 'Escape') {
        setViaArrayMode(false);
        setAnchorPoint(null);
        setWireAnchor(null);
        setMouseDownPoint(null);
        setMoveStartLambda(null);
        setMoveInitialBoxes([]);
        setMoveInitialInstances([]);
        setMoveInitialLabels([]);
        setDragPreviewDelta(null);
        dragMoveTargetRef.current = { boxIds: new Set(), instIds: new Set() };
        dragOriginRef.current = null;
        setSelectedBoxIds([]);
        syncSelectedInstances([]);
        setSelectedLabelIds([]);
        setDraggingLabelId(null);
        setOverlappingBoxIds([]);
        setActiveResizeHandle(null);
        setRulerRect(null);
        setShowArrayPopover(false);
        setSmartGuides([]);
        onMagicBoxChange(null);
        onSelectNet(null);
      } else if (e.key === 'ArrowLeft') {
        setPan((p) => ({ ...p, x: p.x + zoom * 2 }));
      } else if (e.key === 'ArrowRight') {
        setPan((p) => ({ ...p, x: p.x - zoom * 2 }));
      } else if (e.key === 'ArrowUp') {
        setPan((p) => ({ ...p, y: p.y + zoom * 2 }));
      } else if (e.key === 'ArrowDown') {
        setPan((p) => ({ ...p, y: p.y - zoom * 2 }));
      }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyDownHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Clear pending anchor and stale magicBox if user switches tools
  useEffect(() => {
    setAnchorPoint(null);
    setMouseDownPoint(null);
    if (activeTool === 'select' || activeTool === 'erase') {
      onMagicBoxChange(null);
    }
  }, [activeTool, onMagicBoxChange]);

  // Precomputed 60 FPS Geometry Caches & 3-Tier LOD (O(N) edge-hash seam removal, cached hierarchy & groups!)
  const layerRenderCache = useMemo(
    () => buildLayerRenderCache(boxes, tech),
    [boxes, tech]
  );

  const instanceRenderCache = useMemo(
    () =>
      buildInstanceRenderCache(
        instances,
        cellLibrary,
        tech,
        hierarchyDisplayMode === 'expanded'
      ),
    [instances, cellLibrary, tech, hierarchyDisplayMode]
  );

  const groupBoundsCache = useMemo(
    () => buildGroupBoundsCache(boxes, instances, cellLibrary),
    [boxes, instances, cellLibrary]
  );

  const boxByIdMap = useMemo(() => {
    const m = new Map<string, LayoutBox>();
    for (let i = 0; i < boxes.length; i++) m.set(boxes[i].id, boxes[i]);
    return m;
  }, [boxes]);

  const selectedBoxIdSet = useMemo(() => new Set(selectedBoxIds), [selectedBoxIds]);
  const selectedInstIdSet = useMemo(() => new Set(selectedInstanceIds), [selectedInstanceIds]);

  const activeLodTier: RenderLodTier = useMemo(
    () =>
      computeCanvasLodTier(
        zoom,
        layerRenderCache.totalBoxCount + instanceRenderCache.totalInstanceBoxes,
        layerRenderCache.dummyBoxCount
      ),
    [
      zoom,
      layerRenderCache.totalBoxCount,
      layerRenderCache.dummyBoxCount,
      instanceRenderCache.totalInstanceBoxes,
    ]
  );

  const createHatchPattern = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      color: string,
      patternType: string
    ): CanvasPattern | string => getCachedHatchPattern(ctx, color, patternType),
    []
  );

  // Commit a decided box between cornerA and cornerB
  const finalizeBoxDecision = useCallback(
    (cornerA: { x: number; y: number }, cornerB: { x: number; y: number }) => {
      const x1 = Math.min(cornerA.x, cornerB.x);
      const y1 = Math.min(cornerA.y, cornerB.y);
      const x2 = Math.max(cornerA.x, cornerB.x);
      const y2 = Math.max(cornerA.y, cornerB.y);

      if (activeTool === 'ruler') {
        if (cornerA.x !== cornerB.x || cornerA.y !== cornerB.y) {
          setPersistentRulers((prev) => [
            ...prev,
            {
              id: `ruler-${Date.now().toString(36)}-${prev.length}`,
              x1: cornerA.x,
              y1: cornerA.y,
              x2: cornerB.x,
              y2: cornerB.y,
            },
          ]);
        }
        setRulerRect(null);
        setAnchorPoint(null);
        setMouseDownPoint(null);
        return;
      }

      if (activeTool === 'cut') {
        if (cornerA.x !== cornerB.x || cornerA.y !== cornerB.y) {
          onChangeCrossSectionCut?.({
            x1: cornerA.x,
            y1: cornerA.y,
            x2: cornerB.x,
            y2: cornerB.y,
          });
        }
        setAnchorPoint(null);
        setMouseDownPoint(null);
        return;
      }

      if (x2 > x1 && y2 > y1) {
        if (activeTool === 'draw') {
          if (autoPaintOnBox) {
            onAddBox({ layer: activeLayer, x1, y1, x2, y2 });
            onMagicBoxChange(null);
          } else {
            onMagicBoxChange({ x1, y1, x2, y2 });
          }
        } else if (activeTool === 'erase') {
          onEraseInRect({ x1, y1, x2, y2 }, false);
          onMagicBoxChange(null);
        } else if (activeTool === 'select') {
          const boxIdSet = new Set(
            boxes
              .filter((b) => {
                if (!visibleLayers[b.layer]) return false;
                const bx1 = Math.min(b.x1, b.x2);
                const by1 = Math.min(b.y1, b.y2);
                const bx2 = Math.max(b.x1, b.x2);
                const by2 = Math.max(b.y1, b.y2);
                return !(bx2 <= x1 || bx1 >= x2 || by2 <= y1 || by1 >= y2);
              })
              .map((b) => b.id)
          );
          // Also capture all hierarchical CellInstances overlapping the selection marquee!
          const instIdSet = new Set(
            instances
              .filter((inst) => {
                const ib = computeInstanceBounds(inst, cellLibrary);
                if (!ib) return false;
                return !(ib.x2 <= x1 || ib.x1 >= x2 || ib.y2 <= y1 || ib.y1 >= y2);
              })
              .map((inst) => inst.id)
          );
          // Also select all Port Labels inside the selection box!
          const labelIdSet = new Set(
            labels
              .filter((lbl) => {
                const estPillWLambda = Math.max(2, (lbl.text.length * 7.5 + 16) / Math.max(4, zoom));
                const lx1 = lbl.x - 1;
                const lx2 = lbl.x + estPillWLambda;
                const ly1 = lbl.y - 1;
                const ly2 = lbl.y + 1;
                return !(lx2 < x1 || lx1 > x2 || ly2 < y1 || ly1 > y2);
              })
              .map((l) => l.id)
          );
          // Expand any partially-touched logical groups so moving/re-grouping keeps groups intact!
          const touchedGroups = new Set<string>();
          for (const b of boxes) if (boxIdSet.has(b.id) && b.groupId) touchedGroups.add(b.groupId);
          for (const inst of instances) if (instIdSet.has(inst.id) && inst.groupId) touchedGroups.add(inst.groupId);
          for (const lbl of labels) if (labelIdSet.has(lbl.id) && lbl.groupId) touchedGroups.add(lbl.groupId);
          if (touchedGroups.size > 0) {
            for (const b of boxes) if (b.groupId && touchedGroups.has(b.groupId)) boxIdSet.add(b.id);
            for (const inst of instances) if (inst.groupId && touchedGroups.has(inst.groupId)) instIdSet.add(inst.id);
            for (const lbl of labels) if (lbl.groupId && touchedGroups.has(lbl.groupId)) labelIdSet.add(lbl.id);
          }

          setSelectedBoxIds(Array.from(boxIdSet));
          syncSelectedInstances(Array.from(instIdSet));
          setSelectedLabelIds(Array.from(labelIdSet));
          onMagicBoxChange(null);
        }
      }

      setAnchorPoint(null);
      setMouseDownPoint(null);
    },
    [
      activeTool,
      autoPaintOnBox,
      activeLayer,
      boxes,
      instances,
      cellLibrary,
      labels,
      zoom,
      visibleLayers,
      syncSelectedInstances,
      onMagicBoxChange,
      onAddBox,
      onEraseInRect,
      onChangeCrossSectionCut,
    ]
  );

  // Render Canvas synchronously before browser paint (resizes bitmap & redraws atomically -> zero flicker!)
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const targetW = canvasSize.w || canvas.parentElement?.clientWidth || canvas.width;
    const targetH = canvasSize.h || canvas.parentElement?.clientHeight || canvas.height;
    if (targetW <= 0 || targetH <= 0) return;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    const cBg = canvasColors?.bg ?? '#090d16';
    const cMinor = canvasColors?.minorGrid ?? '#162032';
    const cMajor = canvasColors?.majorGrid ?? '#1e293b';
    const cAxis = canvasColors?.axis ?? '#334155';
    const cGridText = canvasColors?.gridText ?? '#64748b';
    const isNeonGrid = neonGridMode && !daVinciMode;
    const isLightPaper = daVinciMode || (!isNeonGrid && (canvasColors?.isLightPaper ?? false));

    if (daVinciMode) {
      drawDaVinciParchmentAndGrid(ctx, width, height, pan, zoom, showGridNumbers);
      drawDaVinciConstructionGeometry(ctx, boxes, tech, lambdaToScreen, zoom);
    } else if (isNeonGrid) {
      drawNeonGridBackground(ctx, width, height, pan, zoom, showGridNumbers);
    } else {
      ctx.fillStyle = cBg;
      ctx.fillRect(0, 0, width, height);

      const minLambdaX = Math.floor(-pan.x / zoom) - 1;
      const maxLambdaX = Math.ceil((width - pan.x) / zoom) + 1;
      const minLambdaY = Math.floor((pan.y - height) / zoom) - 1;
      const maxLambdaY = Math.ceil(pan.y / zoom) + 1;

      if (zoom >= 8) {
        ctx.strokeStyle = cMinor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let lx = minLambdaX; lx <= maxLambdaX; lx++) {
          const sx = Math.round(pan.x + lx * zoom) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
        }
        for (let ly = minLambdaY; ly <= maxLambdaY; ly++) {
          const sy = Math.round(pan.y - ly * zoom) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
        ctx.stroke();
      }

      const majorStep =
        zoom < 0.06
          ? 1000
          : zoom < 0.15
          ? 500
          : zoom < 0.35
          ? 200
          : zoom < 0.7
          ? 100
          : zoom < 1.2
          ? 50
          : zoom < 2.6
          ? 25
          : zoom < 5.5
          ? 10
          : 5;
      const startMajorX = Math.ceil(minLambdaX / majorStep) * majorStep;
      const startMajorY = Math.ceil(minLambdaY / majorStep) * majorStep;
      ctx.strokeStyle = cMajor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let lx = startMajorX; lx <= maxLambdaX; lx += majorStep) {
        const sx = Math.round(pan.x + lx * zoom) + 0.5;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, height);
      }
      for (let ly = startMajorY; ly <= maxLambdaY; ly += majorStep) {
        const sy = Math.round(pan.y - ly * zoom) + 0.5;
        ctx.moveTo(0, sy);
        ctx.lineTo(width, sy);
      }
      ctx.stroke();

      ctx.strokeStyle = cAxis;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const ox = Math.round(pan.x) + 0.5;
      const oy = Math.round(pan.y) + 0.5;
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, height);
      ctx.moveTo(0, oy);
      ctx.lineTo(width, oy);
      ctx.stroke();

      if (showGridNumbers && zoom >= 11) {
        ctx.fillStyle = cGridText;
        ctx.font = '10px monospace';
        const labelStartX = Math.ceil(minLambdaX / 5) * 5;
        const labelStartY = Math.ceil(minLambdaY / 5) * 5;
        for (let lx = labelStartX; lx <= maxLambdaX; lx += 5) {
          const sx = pan.x + lx * zoom;
          ctx.fillText(`${lx}λ`, sx + 2, Math.min(height - 6, Math.max(14, oy + 12)));
        }
        for (let ly = labelStartY; ly <= maxLambdaY; ly += 5) {
          if (ly === 0) continue;
          const sy = pan.y - ly * zoom;
          ctx.fillText(`${ly}λ`, Math.min(width - 28, Math.max(4, ox + 4)), sy - 3);
        }
      }
    }

    const vpWorld = computeViewportWorldBounds(pan.x, pan.y, zoom, width, height, 24);
    const lodTier = activeLodTier;
    const sortedLayers = layerRenderCache.sortedLayers;

    const patternsCache = new Map<LayerId, CanvasPattern | string>();
    for (const lid of sortedLayers) {
      const lDef = getLayerDefSafe(tech, lid);
      patternsCache.set(lid, createHatchPattern(ctx, lDef.color, lDef.pattern));
    }

    // 0A. Hierarchical Edit-in-Place Dimmed Parent & Live Sibling Context (drawn subtly underneath!)
    if (dimmedContextBoxes.length > 0) {
      ctx.save();
      ctx.globalAlpha = 0.24;
      for (const lid of sortedLayers) {
        if (visibleLayers[lid] === false) continue;
        const lDef = getLayerDefSafe(tech, lid);
        const fillStyle =
          lodTier >= 2 ? lDef.color + '88' : patternsCache.get(lid) || lDef.color;
        ctx.fillStyle = fillStyle;
        ctx.strokeStyle = lDef.borderColor;
        ctx.lineWidth = 0.8;
        const strokeDimmed = lodTier < 2 && zoom >= 2.5;
        if (strokeDimmed) ctx.beginPath();
        for (let i = 0; i < dimmedContextBoxes.length; i++) {
          const cb = dimmedContextBoxes[i];
          if (cb.layer !== lid) continue;
          const x1 = cb.x1 < cb.x2 ? cb.x1 : cb.x2;
          const x2 = cb.x1 < cb.x2 ? cb.x2 : cb.x1;
          const y1 = cb.y1 < cb.y2 ? cb.y1 : cb.y2;
          const y2 = cb.y1 < cb.y2 ? cb.y2 : cb.y1;
          if (!isRectInViewport(x1, y1, x2, y2, vpWorld)) continue;
          const sx = pan.x + x1 * zoom;
          const sy = pan.y - y2 * zoom;
          const sw = (x2 - x1) * zoom;
          const sh = (y2 - y1) * zoom;
          if (lodTier >= 2 && sw < 0.75 && sh < 0.75) continue;
          ctx.fillRect(sx, sy, sw, sh);
          if (strokeDimmed && (sw >= 2.5 || sh >= 2.5)) {
            ctx.rect(sx, sy, sw, sh);
          }
        }
        if (strokeDimmed) ctx.stroke();
      }
      ctx.restore();
    }

    // 0B. Hierarchical Cell Instances (Precomputed Expanded Cache + Automatic Macro BBox LOD!)
    if (instances.length > 0 && hierarchyDisplayMode === 'expanded') {
      const visibleInstIdxSet = new Set<number>();
      const macroCollapsedIdxSet = new Set<number>();

      for (let i = 0; i < instanceRenderCache.macros.length; i++) {
        const m = instanceRenderCache.macros[i];
        if (!isRectInViewport(m.bounds.x1, m.bounds.y1, m.bounds.x2, m.bounds.y2, vpWorld)) {
          continue;
        }
        visibleInstIdxSet.add(m.idx);
        const screenMaxDim = Math.max(m.bounds.w * zoom, m.bounds.h * zoom);
        if ((lodTier >= 2 || zoom < 1.8) && screenMaxDim < 44 && m.boxCount >= 16) {
          macroCollapsedIdxSet.add(m.idx);
        }
      }

      // Draw Macro Cell LOD proxies for tiny distant subcells (zero sub-pixel thrash!)
      if (macroCollapsedIdxSet.size > 0) {
        ctx.save();
        for (let i = 0; i < instanceRenderCache.macros.length; i++) {
          const m = instanceRenderCache.macros[i];
          if (!macroCollapsedIdxSet.has(m.idx)) continue;
          const sx = pan.x + m.bounds.x1 * zoom;
          const sy = pan.y - m.bounds.y2 * zoom;
          const sw = Math.max(2, m.bounds.w * zoom);
          const sh = Math.max(2, m.bounds.h * zoom);
          ctx.globalAlpha = shannonMode ? 0.16 : 0.34;
          ctx.fillStyle = m.dominantColor;
          ctx.fillRect(sx, sy, sw, sh);
          ctx.globalAlpha = shannonMode ? 0.28 : 0.78;
          ctx.strokeStyle = m.dominantColor;
          ctx.lineWidth = 1.1;
          ctx.strokeRect(sx, sy, sw, sh);
          if (sw >= 24 && sh >= 12) {
            ctx.fillStyle = isLightPaper ? '#0f172a' : '#e2e8f0';
            ctx.font = 'bold 9px monospace';
            const tag = m.inst.name.slice(0, 10);
            ctx.fillText(tag, sx + 3, sy + Math.min(sh - 3, 10));
          }
        }
        ctx.restore();
      }

      // Draw expanded per-layer instance geometry for visible non-collapsed instances
      if (visibleInstIdxSet.size > macroCollapsedIdxSet.size) {
        for (const lid of sortedLayers) {
          if (visibleLayers[lid] === false) continue;
          const layerInstBoxes = instanceRenderCache.byLayer.get(lid);
          if (!layerInstBoxes || layerInstBoxes.length === 0) continue;
          const lDef = getLayerDefSafe(tech, lid);
          const fillStyle =
            lodTier >= 2 ? lDef.color + '99' : patternsCache.get(lid) || lDef.color;

          if (daVinciMode || isNeonGrid) {
            for (let i = 0; i < layerInstBoxes.length; i++) {
              const ib = layerInstBoxes[i];
              if (!visibleInstIdxSet.has(ib.instIdx) || macroCollapsedIdxSet.has(ib.instIdx)) {
                continue;
              }
              if (!isRectInViewport(ib.x1, ib.y1, ib.x2, ib.y2, vpWorld)) continue;
              const sx = pan.x + ib.x1 * zoom;
              const sy = pan.y - ib.y2 * zoom;
              const sw = (ib.x2 - ib.x1) * zoom;
              const sh = (ib.y2 - ib.y1) * zoom;
              if (lodTier >= 2 && sw < 0.75 && sh < 0.75) continue;
              ctx.save();
              if (daVinciMode) {
                if (shannonMode) ctx.globalAlpha *= 0.25;
                if (lDef.pattern === 'contact-cut' || lDef.pattern === 'via-cut') {
                  drawDaVinciContactRivet(ctx, sx, sy, sw, sh, ib.x1, ib.y1, lDef.pattern === 'via-cut');
                } else {
                  fillDaVinciMaskBox(ctx, sx, sy, sw, sh, lid, ib.x1, ib.y1, lDef.color);
                  const dvSt = getDaVinciLayerStyle(lid, lDef.color);
                  ctx.strokeStyle = dvSt.ink;
                  ctx.lineWidth = 1;
                  if (dvSt.dashed) ctx.setLineDash([5, 4]);
                  ctx.strokeRect(sx, sy, sw, sh);
                  ctx.setLineDash([]);
                }
              } else {
                if (shannonMode) ctx.globalAlpha *= 0.25;
                fillNeonGridMaskBox(ctx, sx, sy, sw, sh, lid, lDef.color);
                const ngSt = getNeonGridLayerStyle(lid, lDef.color);
                if (ngSt.dashed) ctx.setLineDash([5, 4]);
                ctx.strokeStyle = ngSt.glow;
                ctx.lineWidth = 3.2;
                ctx.strokeRect(sx, sy, sw, sh);
                ctx.strokeStyle = ngSt.core;
                ctx.lineWidth = 1.1;
                ctx.strokeRect(sx, sy, sw, sh);
                ctx.setLineDash([]);
              }
              ctx.restore();
            }
          } else {
            // Fast batched standard instance rendering (zero per-box ctx.save/restore!)
            ctx.save();
            ctx.globalAlpha = shannonMode ? lDef.opacity * 0.28 : lDef.opacity;
            ctx.fillStyle = fillStyle;
            const doStroke = lodTier < 2 && zoom >= 2.2;
            const visibleScreenRects: number[] = [];
            for (let i = 0; i < layerInstBoxes.length; i++) {
              const ib = layerInstBoxes[i];
              if (!visibleInstIdxSet.has(ib.instIdx) || macroCollapsedIdxSet.has(ib.instIdx)) {
                continue;
              }
              if (!isRectInViewport(ib.x1, ib.y1, ib.x2, ib.y2, vpWorld)) continue;
              const sx = pan.x + ib.x1 * zoom;
              const sy = pan.y - ib.y2 * zoom;
              const sw = (ib.x2 - ib.x1) * zoom;
              const sh = (ib.y2 - ib.y1) * zoom;
              if (lodTier >= 2 && sw < 0.75 && sh < 0.75) continue;
              ctx.fillRect(sx, sy, sw, sh);
              if (doStroke && (sw >= 2.5 || sh >= 2.5)) {
                visibleScreenRects.push(sx, sy, sw, sh);
              }
            }
            if (visibleScreenRects.length > 0) {
              ctx.globalAlpha = shannonMode ? 0.2 : Math.min(1, lDef.opacity + 0.25);
              ctx.strokeStyle = lDef.borderColor;
              ctx.lineWidth = 1;
              ctx.beginPath();
              for (let k = 0; k < visibleScreenRects.length; k += 4) {
                ctx.rect(
                  visibleScreenRects[k],
                  visibleScreenRects[k + 1],
                  visibleScreenRects[k + 2],
                  visibleScreenRects[k + 3]
                );
              }
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }
    }

    ctx.save();
    const isMotionOff =
      document.documentElement.getAttribute('data-ui-motion') === 'off';
    const shannonReveal = shannonMode
      ? isMotionOff
        ? 1
        : Math.max(0.04, shannonAnimRef.current.reveal)
      : 0;
    if (shannonMode && !isSpiceReplayActive) {
      const targetDim = isLightPaper ? 0.18 : 0.14;
      ctx.globalAlpha = 1 - (1 - targetDim) * shannonReveal;
    } else if (isSpiceReplayActive) {
      ctx.globalAlpha = isLightPaper ? 0.28 : 0.24;
    }
    for (const lid of sortedLayers) {
      if (visibleLayers[lid] === false) continue;
      const lDef = getLayerDefSafe(tech, lid);
      // In Shannon View, hide contact/via X-cut squares so conductive busbars look cleanly unified
      if (shannonMode && (lDef.pattern === 'contact-cut' || lDef.pattern === 'via-cut')) {
        continue;
      }
      const batch = layerRenderCache.byLayer.get(lid);
      if (!batch) continue;

      if (lDef.pattern === 'contact-cut' || lDef.pattern === 'via-cut') {
        const regBoxes = batch.regularBoxes;
        if (
          regBoxes.length === 0 ||
          (batch.regularBounds &&
            !isRectInViewport(
              batch.regularBounds.x1,
              batch.regularBounds.y1,
              batch.regularBounds.x2,
              batch.regularBounds.y2,
              vpWorld
            ))
        ) {
          continue;
        }

        if (daVinciMode || isNeonGrid) {
          for (let i = 0; i < regBoxes.length; i++) {
            const b = regBoxes[i];
            if (!isRectInViewport(b.x1, b.y1, b.x2, b.y2, vpWorld)) continue;
            const sx = pan.x + b.x1 * zoom;
            const sy = pan.y - b.y2 * zoom;
            const w = b.w * zoom;
            const h = b.h * zoom;
            if (daVinciMode) {
              drawDaVinciContactRivet(ctx, sx, sy, w, h, b.x1, b.y1, lDef.pattern === 'via-cut');
            } else {
              fillNeonGridMaskBox(ctx, sx, sy, w, h, lid, lDef.color);
              const ngSt = getNeonGridLayerStyle(lid, lDef.color);
              ctx.strokeStyle = ngSt.glow;
              ctx.lineWidth = 3.5;
              ctx.strokeRect(sx, sy, w, h);
              ctx.strokeStyle = ngSt.core;
              ctx.lineWidth = 1.25;
              ctx.strokeRect(sx, sy, w, h);
            }
          }
        } else {
          // Batched contact/via rendering with automatic LOD X-cross culling
          const invertContact = isLightPaper && lDef.pattern === 'contact-cut';
          ctx.fillStyle = invertContact ? '#1e293bdd' : lDef.color + 'cc';
          const doCutStroke = lodTier < 2 && zoom >= 2.2;
          const strokeRects: number[] = [];
          for (let i = 0; i < regBoxes.length; i++) {
            const b = regBoxes[i];
            if (!isRectInViewport(b.x1, b.y1, b.x2, b.y2, vpWorld)) continue;
            const sx = pan.x + b.x1 * zoom;
            const sy = pan.y - b.y2 * zoom;
            const w = b.w * zoom;
            const h = b.h * zoom;
            if (lodTier >= 2 && w < 0.7 && h < 0.7) continue;
            ctx.fillRect(sx, sy, w, h);
            if (doCutStroke && (w >= 2.5 || h >= 2.5)) {
              strokeRects.push(sx, sy, w, h);
            }
          }
          if (strokeRects.length > 0) {
            ctx.strokeStyle = invertContact ? '#f8fafc' : lDef.borderColor;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let k = 0; k < strokeRects.length; k += 4) {
              const sx = strokeRects[k];
              const sy = strokeRects[k + 1];
              const w = strokeRects[k + 2];
              const h = strokeRects[k + 3];
              ctx.rect(sx, sy, w, h);
              if (lodTier === 0 && w >= 6 && h >= 6) {
                ctx.moveTo(sx, sy);
                ctx.lineTo(sx + w, sy + h);
                ctx.moveTo(sx + w, sy);
                ctx.lineTo(sx, sy + h);
              }
            }
            ctx.stroke();
          }
        }
      } else {
        // 1A. Regular Circuit Geometry (viewport-culled fills + precomputed O(N) seam-free edges!)
        const regBoxes = batch.regularBoxes;
        const regInView =
          regBoxes.length > 0 &&
          (!batch.regularBounds ||
            isRectInViewport(
              batch.regularBounds.x1,
              batch.regularBounds.y1,
              batch.regularBounds.x2,
              batch.regularBounds.y2,
              vpWorld
            ));

        if (regInView) {
          if (daVinciMode) {
            for (let i = 0; i < regBoxes.length; i++) {
              const nb = regBoxes[i];
              if (!isRectInViewport(nb.x1, nb.y1, nb.x2, nb.y2, vpWorld)) continue;
              const sx = pan.x + nb.x1 * zoom;
              const sy = pan.y - nb.y2 * zoom;
              fillDaVinciMaskBox(ctx, sx, sy, nb.w * zoom, nb.h * zoom, lid, nb.x1, nb.y1, lDef.color);
            }
          } else if (isNeonGrid) {
            for (let i = 0; i < regBoxes.length; i++) {
              const nb = regBoxes[i];
              if (!isRectInViewport(nb.x1, nb.y1, nb.x2, nb.y2, vpWorld)) continue;
              const sx = pan.x + nb.x1 * zoom;
              const sy = pan.y - nb.y2 * zoom;
              fillNeonGridMaskBox(ctx, sx, sy, nb.w * zoom, nb.h * zoom, lid, lDef.color);
            }
          } else {
            ctx.fillStyle =
              lodTier >= 2 ? lDef.color + '88' : patternsCache.get(lid) || lDef.color;
            for (let i = 0; i < regBoxes.length; i++) {
              const nb = regBoxes[i];
              if (!isRectInViewport(nb.x1, nb.y1, nb.x2, nb.y2, vpWorld)) continue;
              const sx = pan.x + nb.x1 * zoom;
              const sy = pan.y - nb.y2 * zoom;
              const sw = nb.w * zoom;
              const sh = nb.h * zoom;
              if (lodTier >= 2 && sw < 0.6 && sh < 0.6) continue;
              ctx.fillRect(sx, sy, sw, sh);
            }
          }

          // Stroke precomputed O(N) merged outer perimeter edges (ZERO per-frame O(N^2) seam search!)
          const regEdges = batch.regularEdges;
          const skipRegularEdges =
            !daVinciMode && !isNeonGrid && lodTier >= 2 && zoom < 1.8 && lid !== 'nwell';
          if (regEdges.length > 0 && !skipRegularEdges) {
            const dvStyle = daVinciMode ? getDaVinciLayerStyle(lid, lDef.color) : null;
            const ngStyle = isNeonGrid ? getNeonGridLayerStyle(lid, lDef.color) : null;
            if (!daVinciMode) {
              ctx.strokeStyle = ngStyle ? ngStyle.core : lDef.borderColor;
              ctx.lineWidth = lid === 'nwell' ? 1.5 : 1.2;
              if (lid === 'nwell' || ngStyle?.dashed) {
                ctx.setLineDash([6, 4]);
              }
              ctx.beginPath();
            }
            for (let i = 0; i < regEdges.length; i++) {
              const e = regEdges[i];
              if (
                e.x2 < vpWorld.minX ||
                e.x1 > vpWorld.maxX ||
                e.y2 < vpWorld.minY ||
                e.y1 > vpWorld.maxY
              ) {
                continue;
              }
              const sx1 = pan.x + e.x1 * zoom;
              const sy1 = pan.y - e.y1 * zoom;
              const sx2 = pan.x + e.x2 * zoom;
              const sy2 = pan.y - e.y2 * zoom;
              if (dvStyle) {
                strokeQuillSegment(
                  ctx,
                  sx1,
                  sy1,
                  sx2,
                  sy2,
                  e.x1,
                  e.y1,
                  dvStyle.ink,
                  dvStyle.lineWidth,
                  dvStyle.dashed
                );
              } else {
                ctx.moveTo(sx1, sy1);
                ctx.lineTo(sx2, sy2);
              }
            }
            if (!daVinciMode) {
              if (ngStyle) {
                ctx.strokeStyle = ngStyle.glow;
                ctx.lineWidth = 4.4;
                ctx.stroke();
                ctx.strokeStyle = ngStyle.core;
                ctx.lineWidth = 1.35;
                ctx.stroke();
              } else {
                ctx.stroke();
              }
              ctx.setLineDash([]);
            }
          }
        }

        // 1B. Ultra-Fast Batched 3-Tier LOD Pass for Floating CMP Dummy Fill Tiles!
        // Dummy tiles never abut each other so they need ZERO seam-removal and batch in 1 draw call.
        const dummyBoxes = batch.dummyBoxes;
        const dummyInView =
          dummyBoxes.length > 0 &&
          (!batch.dummyBounds ||
            isRectInViewport(
              batch.dummyBounds.x1,
              batch.dummyBounds.y1,
              batch.dummyBounds.x2,
              batch.dummyBounds.y2,
              vpWorld
            ));

        if (dummyInView) {
          if (daVinciMode && lodTier === 0) {
            const dvStyle = getDaVinciLayerStyle(lid, lDef.color);
            for (let i = 0; i < dummyBoxes.length; i++) {
              const db = dummyBoxes[i];
              if (!isRectInViewport(db.x1, db.y1, db.x2, db.y2, vpWorld)) continue;
              const sx = pan.x + db.x1 * zoom;
              const sy = pan.y - db.y2 * zoom;
              const sw = db.w * zoom;
              const sh = db.h * zoom;
              fillDaVinciMaskBox(ctx, sx, sy, sw, sh, lid, db.x1, db.y1, lDef.color);
              ctx.strokeStyle = dvStyle.ink;
              ctx.lineWidth = 0.9;
              ctx.strokeRect(sx, sy, sw, sh);
            }
          } else if (isNeonGrid && lodTier === 0) {
            const ngStyle = getNeonGridLayerStyle(lid, lDef.color);
            ctx.beginPath();
            for (let i = 0; i < dummyBoxes.length; i++) {
              const db = dummyBoxes[i];
              if (!isRectInViewport(db.x1, db.y1, db.x2, db.y2, vpWorld)) continue;
              const sx = pan.x + db.x1 * zoom;
              const sy = pan.y - db.y2 * zoom;
              const sw = db.w * zoom;
              const sh = db.h * zoom;
              fillNeonGridMaskBox(ctx, sx, sy, sw, sh, lid, lDef.color);
              ctx.rect(sx, sy, sw, sh);
            }
            ctx.strokeStyle = ngStyle.glow;
            ctx.lineWidth = 3.2;
            ctx.stroke();
            ctx.strokeStyle = ngStyle.core;
            ctx.lineWidth = 1.0;
            ctx.stroke();
          } else {
            // LOD 0: crisp hatch + batched border | LOD 1: clean translucent fill + thin batched border | LOD 2: pure batched solid fill
            ctx.fillStyle =
              lodTier === 0
                ? patternsCache.get(lid) || lDef.color
                : lodTier === 1
                  ? lDef.color + '5c'
                  : lDef.color + '68';
            const strokeDummy = lodTier === 0 || (lodTier === 1 && zoom >= 3.2);
            if (strokeDummy) ctx.beginPath();
            for (let i = 0; i < dummyBoxes.length; i++) {
              const db = dummyBoxes[i];
              if (!isRectInViewport(db.x1, db.y1, db.x2, db.y2, vpWorld)) continue;
              const sx = pan.x + db.x1 * zoom;
              const sy = pan.y - db.y2 * zoom;
              const sw = db.w * zoom;
              const sh = db.h * zoom;
              if (lodTier >= 2) {
                const drawW = sw < 1 ? 1 : sw;
                const drawH = sh < 1 ? 1 : sh;
                ctx.fillRect(sx, sy, drawW, drawH);
              } else {
                ctx.fillRect(sx, sy, sw, sh);
                if (strokeDummy && sw >= 3 && sh >= 3) {
                  ctx.rect(sx, sy, sw, sh);
                }
              }
            }
            if (strokeDummy) {
              ctx.strokeStyle = lodTier === 0 ? lDef.borderColor : lDef.borderColor + 'aa';
              ctx.lineWidth = lodTier === 0 ? 1.1 : 0.85;
              ctx.stroke();
            }
          }
        }
      }
    }
    ctx.restore();

    // ==================== SHANNON SWITCH VIEW (1937): SEAMLESS LOGIC BUSBARS + MECHANICAL RELAY SWITCHES ====================
    if (shannonMode && !spiceReplayFrame && simResult) {
      ctx.save();
      ctx.globalAlpha = shannonReveal;
      const vddRef = vddVoltage ?? tech.defaultVdd ?? 1.8;
      const supplyVals = simResult.supplyVoltages ? Object.values(simResult.supplyVoltages) : [];
      const minSupplyRef = supplyVals.length > 0 ? Math.min(vddRef, ...supplyVals) : vddRef;
      const highThresh = minSupplyRef * 0.68;
      const lowThresh = minSupplyRef * 0.32;

      const activeSwitchNets = new Set<string>();
      for (const m of mosfets) {
        if (simResult.mosfetStates[m.id] === 'ON') {
          activeSwitchNets.add(m.sourceNet);
          activeSwitchNets.add(m.drainNet);
        }
      }

      type ShannonNetState = 'HIGH' | 'LOW' | 'ANALOG' | 'CONTEND' | 'FLOAT';

      const classifyNetLogic = (netName: string): ShannonNetState => {
        const v = simResult.nodeVoltages[netName];
        if (v === undefined) return 'FLOAT';
        if (v >= highThresh) return 'HIGH';
        if (v <= lowThresh) return 'LOW';
        const kind = simResult.nodeKinds?.[netName];
        if (kind === 'analog') return 'ANALOG';
        if (kind === 'contend' || activeSwitchNets.has(netName)) return 'CONTEND';
        return 'FLOAT';
      };

      const logicPalette = (state: ShannonNetState) => {
        if (state === 'HIGH') {
          return isLightPaper
            ? { fill: 'rgba(245, 158, 11, 0.34)', stroke: '#d97706', glow: '#f59e0b' }
            : { fill: 'rgba(251, 191, 36, 0.30)', stroke: '#fbbf24', glow: '#fde047' };
        }
        if (state === 'LOW') {
          return isLightPaper
            ? { fill: 'rgba(2, 132, 199, 0.26)', stroke: '#0284c7', glow: '#38bdf8' }
            : { fill: 'rgba(56, 189, 248, 0.25)', stroke: '#38bdf8', glow: '#7dd3fc' };
        }
        if (state === 'ANALOG') {
          return isLightPaper
            ? { fill: 'rgba(147, 51, 234, 0.24)', stroke: '#9333ea', glow: '#a855f7' }
            : { fill: 'rgba(192, 132, 252, 0.27)', stroke: '#c084fc', glow: '#d8b4fe' };
        }
        if (state === 'CONTEND') {
          return { fill: 'rgba(244, 63, 94, 0.36)', stroke: '#f43f5e', glow: '#fb7185' };
        }
        return { fill: 'rgba(148, 163, 184, 0.14)', stroke: '#94a3b8', glow: '#94a3b8' };
      };

      const polyPalette = (state: ShannonNetState) => {
        // Subtle crimson-warmth shift for Polysilicon gates (still clearly warm=1 / cool=0, distinct from Metal!)
        if (state === 'HIGH') {
          return isLightPaper
            ? { fill: 'rgba(234, 88, 12, 0.29)', stroke: '#ea580c', glow: '#f97316' }
            : { fill: 'rgba(251, 146, 60, 0.31)', stroke: '#fb923c', glow: '#fdba74' };
        }
        if (state === 'LOW') {
          return isLightPaper
            ? { fill: 'rgba(99, 102, 241, 0.24)', stroke: '#6366f1', glow: '#818cf8' }
            : { fill: 'rgba(129, 140, 248, 0.27)', stroke: '#818cf8', glow: '#a5b4fc' };
        }
        if (state === 'ANALOG') {
          return isLightPaper
            ? { fill: 'rgba(168, 85, 247, 0.26)', stroke: '#a855f7', glow: '#c084fc' }
            : { fill: 'rgba(216, 180, 254, 0.28)', stroke: '#d8b4fe', glow: '#e9d5ff' };
        }
        if (state === 'CONTEND') {
          return { fill: 'rgba(244, 63, 94, 0.36)', stroke: '#f43f5e', glow: '#fb7185' };
        }
        return { fill: 'rgba(168, 162, 185, 0.16)', stroke: '#a1a1aa', glow: '#a1a1aa' };
      };

      const paintMonolithicUnion = (
        union: {
          fillRects: Array<{ x1: number; y1: number; x2: number; y2: number }>;
          outlineSegments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
        },
        st: ShannonNetState,
        pal: { fill: string; stroke: string; glow: string }
      ) => {
        if (union.fillRects.length === 0) return;
        ctx.fillStyle = pal.fill;
        ctx.beginPath();
        for (const r of union.fillRects) {
          const p1 = lambdaToScreen(r.x1, r.y2);
          const p2 = lambdaToScreen(r.x2, r.y1);
          if (p2.sx < -20 || p1.sx > width + 20 || p2.sy < -20 || p1.sy > height + 20) continue;
          ctx.rect(
            Math.floor(p1.sx),
            Math.floor(p1.sy),
            Math.ceil(p2.sx) - Math.floor(p1.sx),
            Math.ceil(p2.sy) - Math.floor(p1.sy)
          );
        }
        ctx.fill();

        if (union.outlineSegments.length > 0) {
          ctx.strokeStyle = pal.stroke;
          ctx.lineWidth = st === 'HIGH' || st === 'LOW' ? 2.2 : 1.3;
          if (st === 'FLOAT') ctx.setLineDash([5, 4]);
          else ctx.setLineDash([]);
          ctx.beginPath();
          for (const seg of union.outlineSegments) {
            const p1 = lambdaToScreen(seg.x1, seg.y1);
            const p2 = lambdaToScreen(seg.x2, seg.y2);
            if (
              Math.max(p1.sx, p2.sx) < -20 ||
              Math.min(p1.sx, p2.sx) > width + 20 ||
              Math.max(p1.sy, p2.sy) < -20 ||
              Math.min(p1.sy, p2.sy) > height + 20
            ) {
              continue;
            }
            ctx.moveTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy);
          }
          ctx.stroke();
        }
      };

      // 1. Paint Polysilicon gates first (subtle coral-amber / periwinkle-indigo tint), then Metal/Diff busbars cleanly above!
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const net of nets) {
        const geom = shannonNetGeometries.get(net.id);
        if (!geom || geom.poly.fillRects.length === 0) continue;
        const st = classifyNetLogic(net.name);
        paintMonolithicUnion(geom.poly, st, polyPalette(st));
      }
      for (const net of nets) {
        const geom = shannonNetGeometries.get(net.id);
        if (!geom || geom.body.fillRects.length === 0) continue;
        const st = classifyNetLogic(net.name);
        paintMonolithicUnion(geom.body, st, logicPalette(st));
      }
      ctx.setLineDash([]);
      ctx.restore();

      // 2. Transform EVERY MOSFET right on top of its silicon channel into an animated Mechanical Relay Switch!
      const mosScreenMeta = mosfets.map((m) => {
        const ch = worldRectToLocal(m.channelBbox);
        const p1 = lambdaToScreen(ch.x1, ch.y2);
        const p2 = lambdaToScreen(ch.x2, ch.y1);
        return {
          m,
          ch,
          cx: (p1.sx + p2.sx) / 2,
          cy: (p1.sy + p2.sy) / 2,
          chW: p2.sx - p1.sx,
          chH: p2.sy - p1.sy,
        };
      });

      for (let mi = 0; mi < mosScreenMeta.length; mi++) {
        const { m, ch, cx, cy, chW, chH } = mosScreenMeta[mi];
        if (cx < -120 || cx > width + 120 || cy < -120 || cy > height + 120) continue;

        // Compute nearest same-row neighbor distance so multi-transistor layouts (NAND2/NOR2/ALU) never collide!
        let minSameRowDx = 9999;
        for (let mj = 0; mj < mosScreenMeta.length; mj++) {
          if (mi === mj) continue;
          const other = mosScreenMeta[mj];
          if (Math.abs(other.cy - cy) < 46) {
            const dx = Math.abs(other.cx - cx);
            if (dx > 2 && dx < minSameRowDx) minSameRowDx = dx;
          }
        }

        // Physically detect whether S/D diffusion extends Left/Right or Top/Bottom of the channel!
        const diffLayer: LayerId = m.type === 'nmos' ? 'ndiff' : 'pdiff';
        let horizDiffHit = 0;
        let vertDiffHit = 0;
        for (const b of boxes) {
          if (b.layer !== diffLayer) continue;
          const bx1 = Math.min(b.x1, b.x2);
          const bx2 = Math.max(b.x1, b.x2);
          const by1 = Math.min(b.y1, b.y2);
          const by2 = Math.max(b.y1, b.y2);
          if (bx2 < ch.x1 - 0.5 || bx1 > ch.x2 + 0.5 || by2 < ch.y1 - 0.5 || by1 > ch.y2 + 0.5) continue;
          if (bx1 < ch.x1 - 0.5 || bx2 > ch.x2 + 0.5) horizDiffHit++;
          if (by1 < ch.y1 - 0.5 || by2 > ch.y2 + 0.5) vertDiffHit++;
        }
        const isHorizSwitch =
          horizDiffHit !== vertDiffHit
            ? horizDiffHit > vertDiffHit
            : chW <= chH;

        const isOn = simResult.mosfetStates[m.id] === 'ON';
        const animT = shannonAnimRef.current.progress.get(m.id) ?? (isOn ? 1 : 0);
        const isPmos = m.type === 'pmos';

        const gateSt = classifyNetLogic(m.gateNet);
        const gateBit = gateSt === 'HIGH' ? '1' : gateSt === 'LOW' ? '0' : '?';
        const srcSt = classifyNetLogic(m.sourceNet);
        const drnSt = classifyNetLogic(m.drainNet);
        const srcPal = logicPalette(srcSt);
        const drnPal = logicPalette(drnSt);
        const gatePal = logicPalette(gateSt);

        // Actual logic potential conducted across the switch when closed (S <-> D shorted!)
        const shortedSt: ShannonNetState =
          srcSt === 'CONTEND' ||
          drnSt === 'CONTEND' ||
          (srcSt === 'HIGH' && drnSt === 'LOW') ||
          (srcSt === 'LOW' && drnSt === 'HIGH')
            ? 'CONTEND'
            : srcSt === 'HIGH' || drnSt === 'HIGH'
            ? 'HIGH'
            : srcSt === 'LOW' || drnSt === 'LOW'
            ? 'LOW'
            : srcSt === 'ANALOG' || drnSt === 'ANALOG'
            ? 'ANALOG'
            : 'FLOAT';

        const shortedInner =
          shortedSt === 'HIGH'
            ? isLightPaper
              ? {
                  tint: 'rgba(245, 158, 11, 0.19)',
                  band: 'rgba(245, 158, 11, 0.34)',
                  shadow: 'rgba(245, 158, 11, 0.45)',
                  bladeGlow: 'rgba(217, 119, 6, 0.46)',
                  bladeCore: '#d97706',
                }
              : {
                  tint: 'rgba(251, 191, 36, 0.22)',
                  band: 'rgba(251, 191, 36, 0.38)',
                  shadow: 'rgba(251, 191, 36, 0.55)',
                  bladeGlow: 'rgba(251, 191, 36, 0.58)',
                  bladeCore: '#fef08a',
                }
            : shortedSt === 'LOW'
            ? isLightPaper
              ? {
                  tint: 'rgba(2, 132, 199, 0.17)',
                  band: 'rgba(2, 132, 199, 0.30)',
                  shadow: 'rgba(2, 132, 199, 0.40)',
                  bladeGlow: 'rgba(2, 132, 199, 0.42)',
                  bladeCore: '#0284c7',
                }
              : {
                  tint: 'rgba(56, 189, 248, 0.23)',
                  band: 'rgba(56, 189, 248, 0.40)',
                  shadow: 'rgba(56, 189, 248, 0.55)',
                  bladeGlow: 'rgba(56, 189, 248, 0.60)',
                  bladeCore: '#bae6fd',
                }
            : shortedSt === 'ANALOG'
            ? isLightPaper
              ? {
                  tint: 'rgba(147, 51, 234, 0.16)',
                  band: 'rgba(147, 51, 234, 0.28)',
                  shadow: 'rgba(147, 51, 234, 0.38)',
                  bladeGlow: 'rgba(147, 51, 234, 0.40)',
                  bladeCore: '#9333ea',
                }
              : {
                  tint: 'rgba(192, 132, 252, 0.22)',
                  band: 'rgba(192, 132, 252, 0.36)',
                  shadow: 'rgba(192, 132, 252, 0.50)',
                  bladeGlow: 'rgba(192, 132, 252, 0.52)',
                  bladeCore: '#e9d5ff',
                }
            : shortedSt === 'CONTEND'
            ? {
                tint: 'rgba(244, 63, 94, 0.28)',
                band: 'rgba(244, 63, 94, 0.46)',
                shadow: 'rgba(244, 63, 94, 0.60)',
                bladeGlow: 'rgba(244, 63, 94, 0.64)',
                bladeCore: '#fda4af',
              }
            : isLightPaper
            ? {
                tint: 'rgba(148, 163, 184, 0.12)',
                band: 'rgba(148, 163, 184, 0.22)',
                shadow: 'rgba(100, 116, 139, 0.25)',
                bladeGlow: 'rgba(100, 116, 139, 0.32)',
                bladeCore: '#64748b',
              }
            : {
                tint: 'rgba(148, 163, 184, 0.14)',
                band: 'rgba(148, 163, 184, 0.24)',
                shadow: 'rgba(148, 163, 184, 0.35)',
                bladeGlow: 'rgba(148, 163, 184, 0.38)',
                bladeCore: '#cbd5e1',
              };

        const rawSpan = Math.max(32, Math.min(64, isHorizSwitch ? Math.max(chW * 1.8, chH * 0.75) : Math.max(chH * 1.8, chW * 0.75)));
        const rawBoxW = isHorizSwitch ? rawSpan + 24 : Math.max(44, rawSpan * 0.76);
        const rawBoxH = isHorizSwitch ? Math.max(44, rawSpan * 0.76) : rawSpan + 24;
        const maxCardW = minSameRowDx < 9000 ? Math.max(40, minSameRowDx - 8) : rawBoxW;
        const boxW = Math.min(rawBoxW, maxCardW);
        const boxH = isHorizSwitch ? Math.min(rawBoxH, Math.max(38, boxW * 0.66)) : rawBoxH;
        const span = isHorizSwitch ? Math.max(22, Math.min(rawSpan, boxW - 20)) : Math.max(22, Math.min(rawSpan, boxH - 20));
        const half = span / 2;

        ctx.save();
        ctx.translate(cx, cy);

        const isSwitchHovered =
          shannonHoverTarget !== null &&
          ((shannonHoverTarget.kind === 'mosfet' && shannonHoverTarget.id === m.id) ||
            (shannonHoverTarget.kind === 'port' && shannonHoverTarget.netName === m.gateNet));

        // Switch Relay Housing Card (subtle inner tint of conducted voltage when closed, neutral insulated card when open)
        ctx.shadowColor = isSwitchHovered
          ? 'rgba(255, 255, 255, 0.55)'
          : isOn
          ? shortedInner.shadow
          : 'rgba(15, 23, 42, 0.35)';
        ctx.shadowBlur = isSwitchHovered ? 18 : isOn ? 16 : 6;
        ctx.fillStyle = isLightPaper
          ? isOn
            ? 'rgba(255, 255, 255, 0.96)'
            : 'rgba(248, 250, 252, 0.90)'
          : isOn
          ? 'rgba(10, 18, 30, 0.94)'
          : 'rgba(15, 23, 42, 0.90)';
        ctx.beginPath();
        ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Translucent conducted-value inner glow & S<->D short-circuit bridge band when CLOSED (smoothly animated by animT)
        if (animT > 0.04) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
          ctx.clip();

          // Soft interior wash reflecting the shorted logic value (amber=1, sky=0, purple=analog, rose=contend)
          ctx.globalAlpha = shannonReveal * animT;
          ctx.fillStyle = shortedInner.tint;
          ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);

          // Luminous conductive channel band running straight across the S <-> D shorting axis
          if (!isHorizSwitch) {
            ctx.rotate(Math.PI / 2);
          }
          const bandSpan = (isHorizSwitch ? boxW : boxH) / 2;
          const bandGrad = ctx.createLinearGradient(0, 4 - 13, 0, 4 + 13);
          bandGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
          bandGrad.addColorStop(0.5, shortedInner.band);
          bandGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = bandGrad;
          ctx.fillRect(-bandSpan, 4 - 13, bandSpan * 2, 26);
          ctx.restore();
        }

        // Crisp Housing Border (retains PMOS amber / NMOS emerald polarity identity)
        ctx.strokeStyle = isSwitchHovered
          ? '#ffffff'
          : isOn
          ? isPmos
            ? '#fbbf24'
            : '#34d399'
          : isLightPaper
          ? '#94a3b8'
          : '#475569';
        ctx.lineWidth = isSwitchHovered ? 2.8 : isOn ? 2.4 : 1.5;
        if (!isOn && !isSwitchHovered) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
        ctx.stroke();
        ctx.setLineDash([]);

        // Rotate local drawing frame by 90° if switch conducts vertically (Top <-> Bottom)
        ctx.save();
        if (!isHorizSwitch) {
          ctx.rotate(Math.PI / 2);
        }

        // Stub leads connecting housing edges to Terminal Posts A (left) and B (right)
        ctx.lineWidth = 3;
        ctx.strokeStyle = srcPal.stroke;
        ctx.beginPath();
        ctx.moveTo(-boxW / 2 - 4, 4);
        ctx.lineTo(-half, 4);
        ctx.stroke();

        ctx.strokeStyle = drnPal.stroke;
        ctx.beginPath();
        ctx.moveTo(half, 4);
        ctx.lineTo(boxW / 2 + 4, 4);
        ctx.stroke();

        // Gate Control Actuator Linkage (vertical dashed magnetic stem from top to switch arm)
        const gateYTop = -boxH / 2 - 4;
        const gateBubbleY = -boxH / 2 + 7;
        ctx.strokeStyle = gatePal.stroke;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(0, gateYTop);
        ctx.lineTo(0, 4 - (1 - animT) * 9);
        ctx.stroke();
        ctx.setLineDash([]);

        if (isPmos) {
          // PMOS Inversion Bubble ○ (teaches: 0 closes PMOS!)
          ctx.fillStyle = isLightPaper ? '#ffffff' : '#0f172a';
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(0, gateBubbleY, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          // NMOS Active-High Indicator ● (teaches: 1 closes NMOS!)
          ctx.fillStyle = '#34d399';
          ctx.beginPath();
          ctx.arc(0, gateBubbleY, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }

        // Animated Pivoting Mechanical Knife-Switch Blade (hinged at Post A = (-half, 4))
        const openAngleRad = -0.66; // ~38 deg lifted upward when OPEN
        const angle = (1 - animT) * openAngleRad;
        const bladeLen = half * 2;
        const tipX = -half + Math.cos(angle) * bladeLen;
        const tipY = 4 + Math.sin(angle) * bladeLen;

        // Luminous shorted-potential halo under closed blade
        if (animT > 0.7) {
          ctx.strokeStyle = shortedInner.bladeGlow;
          ctx.lineWidth = 10;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-half, 4);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();
        }

        // Metallic Knife-Switch Arm (glows with the conducted signal potential when closed)
        ctx.strokeStyle =
          animT > 0.7
            ? shortedInner.bladeCore
            : isLightPaper
            ? '#475569'
            : '#e2e8f0';
        ctx.lineWidth = 3.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-half, 4);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();

        // Terminal Contact Post A (hinge) & Post B (landing contact)
        for (const [px, postPal] of [
          [-half, srcPal],
          [half, drnPal],
        ] as const) {
          ctx.fillStyle = isLightPaper ? '#ffffff' : '#0f172a';
          ctx.strokeStyle = postPal.stroke;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(px, 4, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = postPal.glow;
          ctx.beginPath();
          ctx.arc(px, 4, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Crisp adaptive nameplate pill straddling the bottom rim of the switch housing (collision-free on dense gates!)
        if (zoom >= 5) {
          const role = isPmos ? 'PMOS ○' : 'NMOS ●';
          const candidates =
            lang === 'tr'
              ? [
                  `${role} · ${isOn ? 'İLETİMDE' : 'KESİMDE'} · G=${gateBit}`,
                  `${role} · ${isOn ? 'İLETİM' : 'KESİM'}`,
                  `${isPmos ? 'P○' : 'N●'} ${isOn ? 'ON' : 'OFF'}`,
                  `${isPmos ? 'P' : 'N'}:${isOn ? '1' : '0'}`,
                ]
              : [
                  `${role} · ${isOn ? 'CLOSED' : 'OPEN'} · G=${gateBit}`,
                  `${role} · ${isOn ? 'ON' : 'OFF'}`,
                  `${isPmos ? 'P○' : 'N●'} ${isOn ? 'ON' : 'OFF'}`,
                  `${isPmos ? 'P' : 'N'}:${isOn ? '1' : '0'}`,
                ];
          const maxPillW = minSameRowDx < 9000 ? Math.max(36, minSameRowDx - 6) : 220;
          ctx.font = 'bold 9.5px monospace';
          let tagText = candidates[candidates.length - 1];
          for (const cand of candidates) {
            if (ctx.measureText(cand).width + 12 <= maxPillW) {
              tagText = cand;
              break;
            }
          }
          const tw = ctx.measureText(tagText).width;
          const tagY = boxH / 2 - 5;
          ctx.fillStyle = isOn
            ? isPmos
              ? 'rgba(120, 53, 15, 0.96)'
              : 'rgba(6, 78, 59, 0.96)'
            : 'rgba(15, 23, 42, 0.94)';
          ctx.strokeStyle = isOn ? (isPmos ? '#fbbf24' : '#34d399') : '#64748b';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(-tw / 2 - 5, tagY, tw + 10, 15, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isOn ? (isPmos ? '#fef08a' : '#a7f3d0') : '#cbd5e1';
          ctx.fillText(tagText, -tw / 2, tagY + 10.5);
        }

        ctx.restore();
      }

      // 3. Render Passive Devices (Resistors as ─/\/\/─ DC conductors, Capacitors as ─┤ ├─ DC open circuits!)
      for (const p of passives) {
        const pb = worldRectToLocal(p.bbox);
        const p1 = lambdaToScreen(pb.x1, pb.y2);
        const p2 = lambdaToScreen(pb.x2, pb.y1);
        const cx = (p1.sx + p2.sx) / 2;
        const cy = (p1.sy + p2.sy) / 2;
        if (cx < -140 || cx > width + 140 || cy < -140 || cy > height + 140) continue;

        const bw = p2.sx - p1.sx;
        const bh = p2.sy - p1.sy;
        let isHoriz = bw >= bh;
        if (p.pinA && p.pinB) {
          const la = worldPtToLocal(p.pinA.x, p.pinA.y);
          const lb = worldPtToLocal(p.pinB.x, p.pinB.y);
          isHoriz = Math.abs(lb.x - la.x) >= Math.abs(lb.y - la.y);
        }

        const palA = logicPalette(classifyNetLogic(p.netA));
        const palB = logicPalette(classifyNetLogic(p.netB));
        const isRes = p.kind === 'res';

        const cardW = isHoriz ? Math.max(58, Math.min(86, bw * 0.85)) : Math.max(44, Math.min(56, bw * 0.85));
        const cardH = isHoriz ? Math.max(38, Math.min(48, bh * 0.85)) : Math.max(58, Math.min(86, bh * 0.85));
        const halfSpan = (isHoriz ? cardW : cardH) / 2 - 10;

        ctx.save();
        ctx.translate(cx, cy);

        // Passive Device Housing Card
        ctx.shadowColor = isRes ? 'rgba(192, 132, 252, 0.38)' : 'rgba(56, 189, 248, 0.30)';
        ctx.shadowBlur = 10;
        ctx.fillStyle = isLightPaper ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 20, 38, 0.93)';
        ctx.strokeStyle = isRes ? '#c084fc' : '#38bdf8';
        ctx.lineWidth = 1.8;
        if (!isRes) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 9);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;

        ctx.save();
        if (!isHoriz) ctx.rotate(Math.PI / 2);

        if (isRes) {
          // IEEE Zigzag Resistor Symbol (─/\/\/─)
          const zigHalf = Math.max(12, halfSpan - 6);
          const peaks = 6;
          const stepX = (zigHalf * 2) / peaks;
          ctx.strokeStyle = '#e9d5ff';
          ctx.lineWidth = 2.4;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-halfSpan, 0);
          ctx.lineTo(-zigHalf, 0);
          for (let k = 0; k < peaks; k++) {
            const xMid = -zigHalf + (k + 0.5) * stepX;
            const yPeak = k % 2 === 0 ? -7 : 7;
            ctx.lineTo(xMid, yPeak);
          }
          ctx.lineTo(zigHalf, 0);
          ctx.lineTo(halfSpan, 0);
          ctx.stroke();
        } else {
          // Parallel-Plate Capacitor Symbol (─┤ ├─) — visibly open in steady-state DC!
          const gap = 4.5;
          const plateH = 11;
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-halfSpan, 0);
          ctx.lineTo(-gap, 0);
          ctx.moveTo(-gap, -plateH);
          ctx.lineTo(-gap, plateH);
          ctx.moveTo(gap, -plateH);
          ctx.lineTo(gap, plateH);
          ctx.moveTo(gap, 0);
          ctx.lineTo(halfSpan, 0);
          ctx.stroke();
        }

        // Terminal contact dots colored by netA & netB DC potentials
        for (const [tx, tPal] of [
          [-halfSpan, palA],
          [halfSpan, palB],
        ] as const) {
          ctx.fillStyle = isLightPaper ? '#ffffff' : '#0f172a';
          ctx.strokeStyle = tPal.stroke;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.arc(tx, 0, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        // Compact Nameplate Pill straddling bottom rim
        if (zoom >= 3) {
          const valRaw = p.valueText || '';
          const valStr = isRes
            ? valRaw.endsWith('Ω')
              ? valRaw
              : `${valRaw}Ω`
            : valRaw.endsWith('F')
            ? valRaw
            : `${valRaw}F`;
          const tagText = isRes
            ? `R · ${valStr}`
            : zoom >= 7
            ? `C · ${valStr} (${lang === 'tr' ? 'DC açık' : 'DC open'})`
            : `C · ${valStr}`;
          ctx.font = 'bold 9.5px monospace';
          const tw = ctx.measureText(tagText).width;
          const tagY = cardH / 2 - 5;
          ctx.fillStyle = isRes ? 'rgba(59, 7, 100, 0.96)' : 'rgba(12, 74, 110, 0.96)';
          ctx.strokeStyle = isRes ? '#c084fc' : '#38bdf8';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(-tw / 2 - 5, tagY, tw + 10, 15, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isRes ? '#f3e8ff' : '#e0f2fe';
          ctx.fillText(tagText, -tw / 2, tagY + 10.5);
        }

        ctx.restore();
      }
      ctx.restore();
    }

    // Draw Subcircuit / Group Boundaries using precomputed groupBoundsCache & O(1) selection sets!
    for (let gi = 0; gi < groupBoundsCache.length; gi++) {
      const gInfo = groupBoundsCache[gi];
      const hasVisibleLayer =
        gInfo.layers.length === 0
          ? gInfo.instIds.length > 0
          : gInfo.layers.some((lid) => visibleLayers[lid] !== false);
      if (!hasVisibleLayer) continue;
      if (!isRectInViewport(gInfo.x1, gInfo.y1, gInfo.x2, gInfo.y2, vpWorld)) continue;

      const gp1 = lambdaToScreen(gInfo.x1, gInfo.y2);
      const gp2 = lambdaToScreen(gInfo.x2, gInfo.y1);
      const isAnySel =
        (selectedBoxIdSet.size > 0 &&
          gInfo.boxIds.some((id) => selectedBoxIdSet.has(id))) ||
        (selectedInstIdSet.size > 0 &&
          gInfo.instIds.some((id) => selectedInstIdSet.has(id)));
      ctx.save();
      ctx.strokeStyle = isAnySel ? '#facc15' : '#38bdf8';
      ctx.lineWidth = isAnySel ? 2.4 : 1.5;
      ctx.setLineDash([7, 4]);
      ctx.strokeRect(
        gp1.sx - 3,
        gp1.sy - 3,
        gp2.sx - gp1.sx + 6,
        gp2.sy - gp1.sy + 6
      );
      ctx.setLineDash([]);

      // Group name badge above top-left corner (visible when selected or zoom >= 2!)
      if (isAnySel || zoom >= 2) {
        const badgeText = gInfo.name;
        ctx.font = 'bold 10.5px monospace';
        const tw = ctx.measureText(badgeText).width;
        ctx.fillStyle = isAnySel
          ? 'rgba(113, 63, 18, 0.94)'
          : 'rgba(8, 47, 73, 0.92)';
        ctx.strokeStyle = isAnySel ? '#facc15' : '#38bdf8';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(gp1.sx - 3, gp1.sy - 21, tw + 10, 16, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isAnySel ? '#fef08a' : '#e0f2fe';
        ctx.fillText(badgeText, gp1.sx + 2, gp1.sy - 9);
      }
      ctx.restore();
    }

    // Draw selected boxes highlight & 8 interactive resize handles ON TOP of all layers (O(1) lookup + batched large selections!)
    if (selectedBoxIds.length > 0) {
      if (selectedBoxIds.length > 32) {
        ctx.save();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = lodTier >= 2 ? 1.2 : 2.0;
        ctx.beginPath();
        for (let i = 0; i < selectedBoxIds.length; i++) {
          const b = boxByIdMap.get(selectedBoxIds[i]);
          if (!b || visibleLayers[b.layer] === false) continue;
          const x1 = b.x1 < b.x2 ? b.x1 : b.x2;
          const x2 = b.x1 < b.x2 ? b.x2 : b.x1;
          const y1 = b.y1 < b.y2 ? b.y1 : b.y2;
          const y2 = b.y1 < b.y2 ? b.y2 : b.y1;
          if (!isRectInViewport(x1, y1, x2, y2, vpWorld)) continue;
          const sx = pan.x + x1 * zoom;
          const sy = pan.y - y2 * zoom;
          const w = (x2 - x1) * zoom;
          const h = (y2 - y1) * zoom;
          ctx.fillRect(sx, sy, w, h);
          if (w >= 2 || h >= 2) {
            ctx.rect(sx - 0.5, sy - 0.5, w + 1, h + 1);
          }
        }
        ctx.stroke();
        ctx.restore();
      } else {
        for (let i = 0; i < selectedBoxIds.length; i++) {
          const b = boxByIdMap.get(selectedBoxIds[i]);
          if (!b || visibleLayers[b.layer] === false) continue;
          const x1 = Math.min(b.x1, b.x2);
          const y1 = Math.min(b.y1, b.y2);
          const x2 = Math.max(b.x1, b.x2);
          const y2 = Math.max(b.y1, b.y2);
          if (!isRectInViewport(x1, y1, x2, y2, vpWorld)) continue;
          const p1 = lambdaToScreen(x1, y2);
          const p2 = lambdaToScreen(x2, y1);
          const w = p2.sx - p1.sx;
          const h = p2.sy - p1.sy;

          ctx.save();
          ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
          ctx.fillRect(p1.sx, p1.sy, w, h);
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(p1.sx - 1, p1.sy - 1, w + 2, h + 2);

          // If a single rectangle is selected, draw 8 corner/edge resize handles + dimension badge
          if (selectedBoxIds.length === 1) {
            const handles = getResizeHandlesForBox(b);
            for (const hPt of handles) {
              const isHovered =
                hoveredResizeHandle === hPt.handle || activeResizeHandle === hPt.handle;
              const sz = isHovered ? 8 : 6;
              ctx.fillStyle = isHovered ? '#38bdf8' : '#facc15';
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 1.5;
              ctx.fillRect(hPt.sx - sz / 2, hPt.sy - sz / 2, sz, sz);
              ctx.strokeRect(hPt.sx - sz / 2, hPt.sy - sz / 2, sz, sz);
            }

            const dW = x2 - x1;
            const dH = y2 - y1;
            const lName = getLayerDisplayName(tech.layers[b.layer], lang);
            const badge = `${lName}: ${dW}λ × ${dH}λ`;
            ctx.font = 'bold 11px monospace';
            const tw = ctx.measureText(badge).width;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.roundRect(p1.sx, p1.sy - 24, tw + 12, 18, 4);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#fde047';
            ctx.fillText(badge, p1.sx + 6, p1.sy - 11);
          }
          ctx.restore();
        }
      }

      // Multi-Box Partial-Edge Stretch Frame & 4 Cyan Edge Handles (N/S/E/W)
      // Hidden when selection contains rigid groups or cell instances so moving never distorts them!
      if (
        selectedBoxIds.length >= 2 &&
        selectedInstanceIds.length === 0 &&
        selectedGroupIds.length === 0
      ) {
        const mb = getMultiSelectionBounds();
        if (mb) {
          const tl = lambdaToScreen(mb.x1, mb.y2);
          const br = lambdaToScreen(mb.x2, mb.y1);
          ctx.save();
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.75)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(tl.sx - 4, tl.sy - 4, br.sx - tl.sx + 8, br.sy - tl.sy + 8);
          ctx.setLineDash([]);

          const sHandles = getMultiStretchHandles();
          for (const sh of sHandles) {
            const isAct = hoveredStretchEdge === sh.edge || activeStretchEdge === sh.edge;
            const isHoriz = sh.edge === 'n' || sh.edge === 's';
            const rw = isHoriz ? (isAct ? 18 : 14) : isAct ? 9 : 7;
            const rh = isHoriz ? (isAct ? 9 : 7) : isAct ? 18 : 14;
            ctx.fillStyle = isAct ? '#fde047' : '#22d3ee';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.roundRect(sh.sx - rw / 2, sh.sy - rh / 2, rw, rh, 3);
            ctx.fill();
            ctx.stroke();
          }

          const sBadge =
            lang === 'en'
              ? `Stretch ${selectedBoxIds.length} shapes (${mb.x2 - mb.x1}λ × ${mb.y2 - mb.y1}λ)`
              : `Esnet: ${selectedBoxIds.length} şekil (${mb.x2 - mb.x1}λ × ${mb.y2 - mb.y1}λ)`;
          ctx.font = 'bold 10.5px monospace';
          const tw = ctx.measureText(sBadge).width;
          ctx.fillStyle = 'rgba(8, 47, 73, 0.92)';
          ctx.strokeStyle = '#22d3ee';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(tl.sx - 4, tl.sy - 26, tw + 12, 17, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#67e8f9';
          ctx.fillText(sBadge, tl.sx + 2, tl.sy - 14);
          ctx.restore();
        }
      }
    }

    if (highlightedNetUnion) {
      ctx.save();
      const { conductor, well } = highlightedNetUnion;
      const hasConductors = conductor.fillRects.length > 0;

      // High-contrast Electric Gold net-probe palette (distinct from blue Metal 1, red Poly & green Diff!)
      const wellFill = hasConductors
        ? isLightPaper
          ? 'rgba(245, 158, 11, 0.10)'
          : 'rgba(250, 204, 21, 0.10)'
        : isLightPaper
        ? 'rgba(245, 158, 11, 0.28)'
        : 'rgba(250, 204, 21, 0.30)';
      const wellStroke = hasConductors
        ? isLightPaper
          ? 'rgba(217, 119, 6, 0.72)'
          : 'rgba(253, 224, 71, 0.72)'
        : isLightPaper
        ? '#d97706'
        : '#fde047';

      // 1. Bulk Well tub (N-Well): subtle seamless golden tint + crisp dashed perimeter so MOSFETs stay sharp!
      if (well.fillRects.length > 0) {
        ctx.fillStyle = wellFill;
        for (const r of well.fillRects) {
          const p1 = lambdaToScreen(r.x1, r.y2);
          const p2 = lambdaToScreen(r.x2, r.y1);
          ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        }
        if (well.outlineSegments.length > 0) {
          ctx.strokeStyle = wellStroke;
          ctx.lineWidth = hasConductors ? 1.9 : 2.8;
          if (hasConductors) ctx.setLineDash([6, 4]);
          ctx.beginPath();
          for (const seg of well.outlineSegments) {
            const p1 = lambdaToScreen(seg.x1, seg.y1);
            const p2 = lambdaToScreen(seg.x2, seg.y2);
            ctx.moveTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // 2. Primary Conductors (Metal / Poly / Diffusion / Via): radiant monolithic electric-gold glow + 3-pass laser rim!
      if (hasConductors) {
        ctx.fillStyle = isLightPaper
          ? 'rgba(245, 158, 11, 0.30)'
          : 'rgba(250, 204, 21, 0.34)';
        for (const r of conductor.fillRects) {
          const p1 = lambdaToScreen(r.x1, r.y2);
          const p2 = lambdaToScreen(r.x2, r.y1);
          ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        }
        if (conductor.outlineSegments.length > 0) {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const buildOutlinePath = () => {
            ctx.beginPath();
            for (const seg of conductor.outlineSegments) {
              const p1 = lambdaToScreen(seg.x1, seg.y1);
              const p2 = lambdaToScreen(seg.x2, seg.y2);
              ctx.moveTo(p1.sx, p1.sy);
              ctx.lineTo(p2.sx, p2.sy);
            }
          };
          // Pass A: Soft wide neon halo (zero shadowBlur lag -> 60 FPS!)
          buildOutlinePath();
          ctx.strokeStyle = isLightPaper
            ? 'rgba(245, 158, 11, 0.36)'
            : 'rgba(250, 204, 21, 0.38)';
          ctx.lineWidth = 8.5;
          ctx.stroke();

          // Pass B: Vivid gold/amber core contour
          buildOutlinePath();
          ctx.strokeStyle = isLightPaper ? '#d97706' : '#fde047';
          ctx.lineWidth = 3.0;
          ctx.stroke();

          // Pass C: Crisp incandescent white-gold filament
          buildOutlinePath();
          ctx.strokeStyle = isLightPaper
            ? 'rgba(254, 240, 138, 0.92)'
            : 'rgba(255, 255, 255, 0.88)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // ==================== REPLAY SPICE ON SILICON: PURE VOLTAGE COLORMAP + FALSTAD MOVING CURRENT PARTICLES ====================
    if (spiceReplayFrame) {
      const showTags = spiceReplayOptions?.showVoltageTags ?? true;
      const showParticles = spiceReplayOptions?.showCurrentParticles ?? true;
      const isElectron = spiceReplayOptions?.electronFlow ?? false;
      const boostAnalog = spiceReplayOptions?.boostAnalogContrast ?? false;
      const vddRef = Math.max(0.2, spiceReplayFrame.vdd || tech.defaultVdd || 1.8);

      const paintReplayUnion = (
        union: {
          fillRects: Array<{ x1: number; y1: number; x2: number; y2: number }>;
          outlineSegments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
        },
        fill: string,
        stroke: string,
        glow: string,
        isOvershootOrUnder: boolean
      ) => {
        if (union.fillRects.length === 0) return;
        ctx.save();
        if (isOvershootOrUnder) {
          ctx.shadowColor = glow;
          ctx.shadowBlur = 12;
        }
        ctx.fillStyle = fill;
        ctx.beginPath();
        for (const r of union.fillRects) {
          const p1 = lambdaToScreen(r.x1, r.y2);
          const p2 = lambdaToScreen(r.x2, r.y1);
          if (p2.sx < -24 || p1.sx > width + 24 || p2.sy < -24 || p1.sy > height + 24) continue;
          ctx.rect(
            Math.floor(p1.sx),
            Math.floor(p1.sy),
            Math.ceil(p2.sx) - Math.floor(p1.sx),
            Math.ceil(p2.sy) - Math.floor(p1.sy)
          );
        }
        ctx.fill();

        if (union.outlineSegments.length > 0) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = isOvershootOrUnder ? 2.5 : 1.75;
          ctx.beginPath();
          for (const seg of union.outlineSegments) {
            const p1 = lambdaToScreen(seg.x1, seg.y1);
            const p2 = lambdaToScreen(seg.x2, seg.y2);
            if (
              Math.max(p1.sx, p2.sx) < -24 ||
              Math.min(p1.sx, p2.sx) > width + 24 ||
              Math.max(p1.sy, p2.sy) < -24 ||
              Math.min(p1.sy, p2.sy) > height + 24
            ) {
              continue;
            }
            ctx.moveTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy);
          }
          ctx.stroke();
        }
        ctx.restore();
      };

      // 1. Paint Polysilicon Gates first, then Metal/Diff/Via monolithic busbars with rock-steady V(t) voltage fills!
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const pass of ['poly', 'body'] as const) {
        for (const net of nets) {
          const geom = shannonNetGeometries.get(net.id);
          if (!geom) continue;
          const union = pass === 'poly' ? geom.poly : geom.body;
          if (union.fillRects.length === 0) continue;

          const v = lookupReplayVoltage(spiceReplayFrame.nodeVoltages, net.name, vddRef);
          if (v === undefined) continue;
          const swingStats =
            spiceReplaySummary?.netSwings[net.name] ??
            spiceReplaySummary?.netSwings[net.name.toUpperCase()];
          const pal = voltageToSiliconColor(v, vddRef, {
            isPoly: pass === 'poly',
            isLightPaper,
            boostAnalogContrast: boostAnalog,
            swingStats,
          });
          paintReplayUnion(
            union,
            pal.fill,
            pal.stroke,
            pal.glow,
            pal.isOvershoot || pal.isUndershoot
          );
        }
      }
      ctx.restore();

      // Track placed pill rectangles so MOSFET current tags & V(t) badges NEVER overlap each other!
      const placedBadges: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

      // 2. SILICON-NATIVE 2D MOSFET CHANNEL PHYSICS (Live Gradual-Channel Inversion Sheet & Saturation Pinch-Off Wedge!)
      //    Impossible in 1D schematic simulators: shows real depletion barrier when OFF, uniform inversion sheet in LIN,
      //    and physically oriented Source->Drain tapered pinch-off wedge in SAT directly inside each gate's W x L silicon channel!
      const chChainByMosId = new Map<string, { drainPt: { x: number; y: number }; sourcePt: { x: number; y: number } }>();
      if (siliconFlowNetwork) {
        for (const c of siliconFlowNetwork.chains) {
          if (c.kind === 'channel' && c.deviceId && c.points.length >= 2) {
            chChainByMosId.set(c.deviceId, { drainPt: c.points[0], sourcePt: c.points[1] });
          }
        }
      }

      for (const m of mosfets) {
        const ms = spiceReplayFrame.mosfetStates[m.id];
        if (!ms) continue;
        const ch = worldRectToLocal(m.channelBbox);
        const p1 = lambdaToScreen(ch.x1, ch.y2);
        const p2 = lambdaToScreen(ch.x2, ch.y1);
        const rw = Math.max(3, p2.sx - p1.sx);
        const rh = Math.max(3, p2.sy - p1.sy);
        if (p2.sx < -40 || p1.sx > width + 40 || p2.sy < -40 || p1.sy > height + 40) continue;
        const cx = (p1.sx + p2.sx) * 0.5;
        const cy = (p1.sy + p2.sy) * 0.5;
        const isVertGate = rh >= rw;

        const isConducting = ms.region === 'SAT' || ms.region === 'LIN';
        ctx.save();
        if (isConducting) {
          // TRUE TOP-DOWN (W x L) PLANAR MOSFET PHYSICS (Translationally uniform across FULL width W!):
          //   - Sheet inversion charge Q_inv(x) = C_ox * (V_ov - V(x)) is densest at Source and fades along L toward Drain.
          //   - In SAT (V_DS >= V_ov), inversion pinches off along a straight line PARALLEL to the gate edge across FULL width W,
          //     leaving a Drain high-field space-charge depletion strip ΔL (channel-length modulation)!
          const chPts = chChainByMosId.get(m.id);
          const physSourceIsDrainPt =
            m.type === 'nmos' ? ms.vd < ms.vs : ms.vd > ms.vs;
          const physSrc = chPts ? (physSourceIsDrainPt ? chPts.drainPt : chPts.sourcePt) : null;
          const physDrn = chPts ? (physSourceIsDrainPt ? chPts.sourcePt : chPts.drainPt) : null;

          const vovSafe = Math.max(0.05, ms.vov);
          const absVds = Math.abs(ms.vds);
          const isSat = ms.region === 'SAT';
          const drainChargeRatio = isSat ? 0 : Math.max(0, 1 - absVds / vovSafe);
          // Channel-length modulation depletion fraction ΔL / L along the Drain edge (full width W!)
          const deltaLFrac = isSat
            ? Math.min(0.32, 0.15 + 0.14 * Math.min(1, Math.max(0, absVds - vovSafe) / Math.max(0.25, vddRef * 0.6)))
            : 0;
          const pinchStop = 1 - deltaLFrac;

          const invRgb = m.type === 'nmos' ? '34, 211, 238' : '251, 191, 36';
          const strength = 0.28 + ms.conductionIntensity * 0.34;
          const srcAlpha = Math.min(0.68, strength + 0.16);
          const drnAlpha = isSat ? 0.04 : Math.max(0.10, srcAlpha * (0.25 + 0.75 * drainChargeRatio));

          if (isVertGate) {
            const srcIsLeft = physSrc && physDrn ? physSrc.x <= physDrn.x : true;
            const xSrc = srcIsLeft ? p1.sx : p2.sx;
            const xDrn = srcIsLeft ? p2.sx : p1.sx;
            const grad = ctx.createLinearGradient(xSrc, cy, xDrn, cy);
            grad.addColorStop(0, `rgba(${invRgb}, ${srcAlpha.toFixed(2)})`);
            if (isSat) {
              grad.addColorStop(pinchStop, `rgba(${invRgb}, 0.07)`);
              grad.addColorStop(Math.min(1, pinchStop + 0.02), 'rgba(15, 23, 42, 0.42)');
              grad.addColorStop(1, 'rgba(15, 23, 42, 0.48)');
            } else {
              grad.addColorStop(1, `rgba(${invRgb}, ${drnAlpha.toFixed(2)})`);
            }
            ctx.fillStyle = grad;
            ctx.fillRect(p1.sx, p1.sy, rw, rh);

            // Crisp parallel Pinch-Off Boundary Line across FULL width W in SAT!
            if (isSat && rw >= 8) {
              const xPinch = xSrc + (xDrn - xSrc) * pinchStop;
              ctx.strokeStyle = `rgba(${invRgb}, 0.72)`;
              ctx.lineWidth = 1.15;
              ctx.setLineDash([3, 2.5]);
              ctx.beginPath();
              ctx.moveTo(xPinch, p1.sy + 1);
              ctx.lineTo(xPinch, p2.sy - 1);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          } else {
            const srcIsTop = physSrc && physDrn ? physSrc.y >= physDrn.y : true;
            const ySrc = srcIsTop ? p1.sy : p2.sy;
            const yDrn = srcIsTop ? p2.sy : p1.sy;
            const grad = ctx.createLinearGradient(cx, ySrc, cx, yDrn);
            grad.addColorStop(0, `rgba(${invRgb}, ${srcAlpha.toFixed(2)})`);
            if (isSat) {
              grad.addColorStop(pinchStop, `rgba(${invRgb}, 0.07)`);
              grad.addColorStop(Math.min(1, pinchStop + 0.02), 'rgba(15, 23, 42, 0.42)');
              grad.addColorStop(1, 'rgba(15, 23, 42, 0.48)');
            } else {
              grad.addColorStop(1, `rgba(${invRgb}, ${drnAlpha.toFixed(2)})`);
            }
            ctx.fillStyle = grad;
            ctx.fillRect(p1.sx, p1.sy, rw, rh);

            if (isSat && rh >= 8) {
              const yPinch = ySrc + (yDrn - ySrc) * pinchStop;
              ctx.strokeStyle = `rgba(${invRgb}, 0.72)`;
              ctx.lineWidth = 1.15;
              ctx.setLineDash([3, 2.5]);
              ctx.beginPath();
              ctx.moveTo(p1.sx + 1, yPinch);
              ctx.lineTo(p2.sx - 1, yPinch);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }

          ctx.strokeStyle = isLightPaper
            ? 'rgba(15, 23, 42, 0.72)'
            : 'rgba(248, 250, 252, 0.68)';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(p1.sx, p1.sy, rw, rh);
        } else {
          // Depleted OFF gate barrier (physically blocks resting electrons!)
          ctx.fillStyle = isLightPaper
            ? 'rgba(100, 116, 139, 0.22)'
            : 'rgba(15, 23, 42, 0.48)';
          ctx.fillRect(p1.sx, p1.sy, rw, rh);
          ctx.strokeStyle = isLightPaper
            ? 'rgba(100, 116, 139, 0.48)'
            : 'rgba(148, 163, 184, 0.30)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(p1.sx, p1.sy, rw, rh);
          ctx.setLineDash([]);
        }

        // Clean compact current readout pill on conducting MOSFETs when zoomed in (supports both Total I and AC ΔI!)
        if (showParticles && zoom >= 6.5 && isConducting) {
          let shownUa = ms.idUa;
          let signPrefix = '';
          if (isAcSmallSignalFlow && spiceReplaySummary) {
            const signedNow = ms.currentSign !== 0 ? ms.idUa * ms.currentSign : 0;
            const deltaUa = signedNow - (spiceReplaySummary.meanMosfetSignedUa[m.id] ?? 0);
            shownUa = Math.abs(deltaUa);
            signPrefix = deltaUa >= 0.05 ? '+' : deltaUa <= -0.05 ? '−' : '±';
          }
          if (shownUa >= (isAcSmallSignalFlow ? 0.05 : 0.2)) {
            const idTxt =
              shownUa >= 100
                ? `${signPrefix}${shownUa.toFixed(0)}µA`
                : shownUa >= 1
                ? `${signPrefix}${shownUa.toFixed(1)}µA`
                : `${signPrefix}${(shownUa * 1000).toFixed(0)}nA`;
            const pillTxt = `${m.id} ${idTxt}`;
            ctx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            const tw = ctx.measureText(pillTxt).width;
            const bw = tw + 16;
            const bh = 15;
            const px = cx - bw * 0.5;
            const py = p2.sy + 3;
            placedBadges.push({ x1: px, y1: py, x2: px + bw, y2: py + bh });

            const pillAccent = isAcSmallSignalFlow
              ? '#6ee7b7'
              : isElectron
              ? '#67e8f9'
              : '#fde047';
            ctx.fillStyle = isLightPaper ? 'rgba(255, 252, 245, 0.92)' : 'rgba(6, 11, 22, 0.88)';
            ctx.strokeStyle = isAcSmallSignalFlow
              ? 'rgba(52, 211, 153, 0.7)'
              : isElectron
              ? 'rgba(34, 211, 238, 0.65)'
              : 'rgba(250, 204, 21, 0.65)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.roundRect(px, py, bw, bh, 4);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = pillAccent;
            ctx.beginPath();
            ctx.arc(px + 6.5, py + bh * 0.5, 2.5, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = isLightPaper ? '#0f172a' : '#f1f5f9';
            ctx.fillText(pillTxt, px + 12, py + 10.5);
          }
        }
        ctx.restore();
      }

      // 3. Live Floating V(t) Voltage Probe Badges anchored cleanly on Physical Nets (with full collision avoidance!)
      if (showTags && zoom >= 2.6) {
        const labelAnchorByName = new Map<string, { x: number; y: number; text: string }>();
        const labelAnchorByUpper = new Map<string, { x: number; y: number; text: string }>();
        for (const lbl of labels) {
          const nm = lbl.text.trim();
          if (!nm) continue;
          const entry = { x: lbl.x, y: lbl.y, text: nm };
          if (!labelAnchorByName.has(nm)) labelAnchorByName.set(nm, entry);
          const up = nm.toUpperCase();
          if (!labelAnchorByUpper.has(up)) labelAnchorByUpper.set(up, entry);
        }

        const resolveNetBadgeAnchor = (net: ExtractedNet) => {
          const direct = labelAnchorByName.get(net.name) ?? labelAnchorByUpper.get(net.name.toUpperCase());
          if (direct) return direct;
          if (net.isGround || net.name === '0') {
            for (const alias of ['GND', 'VSS', 'AGND', 'DGND', 'VSSA', 'VSSD', '0']) {
              const hit = labelAnchorByUpper.get(alias);
              if (hit) return hit;
            }
          }
          if (net.isSupply || /^(VDD|VCC|VDDA|VDDD|AVDD|DVDD)$/i.test(net.name)) {
            for (const alias of ['VDD', 'VCC', 'VDDA', 'VDDD', 'AVDD', 'DVDD']) {
              const hit = labelAnchorByUpper.get(alias);
              if (hit) return hit;
            }
          }
          return undefined;
        };

        // Prioritize active signal nets (IN/OUT/internal) ahead of constant VDD/GND rails
        const sortedNetsForTags = [...nets].sort((a, b) => {
          const aRail = a.isSupply || a.isGround || /^(VDD|VSS|GND|VCC|VDDA|VSSA|0)$/i.test(a.name) ? 1 : 0;
          const bRail = b.isSupply || b.isGround || /^(VDD|VSS|GND|VCC|VDDA|VSSA|0)$/i.test(b.name) ? 1 : 0;
          if (aRail !== bRail) return aRail - bRail;
          const aLabeled = resolveNetBadgeAnchor(a) ? 0 : 1;
          const bLabeled = resolveNetBadgeAnchor(b) ? 0 : 1;
          return aLabeled - bLabeled;
        });

        ctx.save();
        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        for (const net of sortedNetsForTags) {
          const v = lookupReplayVoltage(spiceReplayFrame.nodeVoltages, net.name, vddRef);
          if (v === undefined) continue;

          // Determine anchor point & friendly display name (e.g. GND instead of '0')
          const resolvedLbl = resolveNetBadgeAnchor(net);
          let anchor: { x: number; y: number } | undefined = resolvedLbl;
          if (!anchor) {
            // Fall back to centroid of the largest metal/poly tile on this net
            let bestArea = -1;
            for (const t of net.tiles) {
              const rl = resolvePhysicalLayer(t.layer, tech);
              if (!rl.isPhysical || rl.stageGroup === 'well' || rl.stageGroup === 'deep_well') continue;
              const rt = worldRectToLocal(t);
              const area = Math.abs(rt.x2 - rt.x1) * Math.abs(rt.y2 - rt.y1) * (rl.role === 'metal' ? 2.5 : 1);
              if (area > bestArea) {
                bestArea = area;
                anchor = { x: (rt.x1 + rt.x2) * 0.5, y: (rt.y1 + rt.y2) * 0.5 };
              }
            }
          }
          if (!anchor) continue;

          const scr = lambdaToScreen(anchor.x, anchor.y);
          if (scr.sx < 24 || scr.sx > width - 24 || scr.sy < 24 || scr.sy > height - 74) continue;

          const dvDt =
            spiceReplayFrame.nodeDvDt[net.name] ??
            spiceReplayFrame.nodeDvDt[net.name.toUpperCase()] ??
            0;
          const swingStats =
            spiceReplaySummary?.netSwings[net.name] ??
            spiceReplaySummary?.netSwings[net.name.toUpperCase()];
          const pal = voltageToSiliconColor(v, vddRef, {
            isPoly: false,
            isLightPaper,
            boostAnalogContrast: boostAnalog,
            swingStats,
          });

          const arrow = dvDt > 0.65 ? '↑' : dvDt < -0.65 ? '↓' : '';
          const vStr =
            Math.abs(v) < 0.095 && Math.abs(v) > 0.0005
              ? `${(v * 1000).toFixed(0)}mV`
              : `${v.toFixed(2)}V`;
          const displayName = resolvedLbl?.text ?? (net.isGround && net.name === '0' ? 'GND' : net.name);
          const shortNet = displayName.length > 8 ? displayName.slice(0, 8) : displayName;
          const badgeTxt = `${shortNet} ${vStr}${arrow}`;
          const tw = ctx.measureText(badgeTxt).width;
          const bw = tw + 18;
          const bh = 18;

          // Try clean non-overlapping slot: above anchor -> below anchor -> above shifted
          const candidates = [
            { bx: scr.sx - bw * 0.5, by: scr.sy - bh - 12 },
            { bx: scr.sx - bw * 0.5, by: scr.sy + 12 },
            { bx: scr.sx + 10, by: scr.sy - bh * 0.5 },
          ];
          let chosen: { bx: number; by: number } | null = null;
          for (const cand of candidates) {
            if (cand.by < 8 || cand.by + bh > height - 68) continue;
            const collides = placedBadges.some(
              (r) =>
                !(
                  cand.bx + bw + 3 < r.x1 ||
                  cand.bx - 3 > r.x2 ||
                  cand.by + bh + 3 < r.y1 ||
                  cand.by - 3 > r.y2
                )
            );
            if (!collides) {
              chosen = cand;
              break;
            }
          }
          if (!chosen) continue;
          const { bx, by } = chosen;
          placedBadges.push({ x1: bx, y1: by, x2: bx + bw, y2: by + bh });

          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = pal.stroke;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          // Live colored voltage dot
          ctx.fillStyle = pal.stroke;
          ctx.beginPath();
          ctx.arc(bx + 7, by + bh * 0.5, 3, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = pal.text;
          ctx.fillText(badgeTxt, bx + 13, by + 12.5);
        }
        ctx.restore();
      }
    }

    if ((showTransistorOverlay || (showDcOpOverlay && dcOpOverlay)) && !shannonMode && !spiceReplayFrame) {
      // When inside Edit-in-Place, gently dim MOSFET channel overlays that belong to the surrounding
      // dimmed parent context so the active cell's transistors stand out cleanly.
      let activeLocalBounds: Rect | null = null;
      if (editInvTransform) {
        let ax1 = Infinity;
        let ay1 = Infinity;
        let ax2 = -Infinity;
        let ay2 = -Infinity;
        for (const b of boxes) {
          ax1 = Math.min(ax1, Math.min(b.x1, b.x2));
          ay1 = Math.min(ay1, Math.min(b.y1, b.y2));
          ax2 = Math.max(ax2, Math.max(b.x1, b.x2));
          ay2 = Math.max(ay2, Math.max(b.y1, b.y2));
        }
        for (const inst of instances) {
          const ib = computeInstanceBounds(inst, cellLibrary);
          if (!ib) continue;
          ax1 = Math.min(ax1, ib.x1);
          ay1 = Math.min(ay1, ib.y1);
          ax2 = Math.max(ax2, ib.x2);
          ay2 = Math.max(ay2, ib.y2);
        }
        if (Number.isFinite(ax1)) {
          activeLocalBounds = { x1: ax1 - 1, y1: ay1 - 1, x2: ax2 + 1, y2: ay2 + 1 };
        }
      }

      for (const m of mosfets) {
        const isHighlighted = m.id === highlightedMosfetId;
        const chRect = worldRectToLocal(m.channelBbox);
        const isDimmedContextMos =
          Boolean(activeLocalBounds) &&
          !isHighlighted &&
          (chRect.x2 < activeLocalBounds!.x1 ||
            chRect.x1 > activeLocalBounds!.x2 ||
            chRect.y2 < activeLocalBounds!.y1 ||
            chRect.y1 > activeLocalBounds!.y2);
        const p1 = lambdaToScreen(chRect.x1, chRect.y2);
        const p2 = lambdaToScreen(chRect.x2, chRect.y1);
        const w = p2.sx - p1.sx;
        const h = p2.sy - p1.sy;

        // Live SPICE DC Operating Point Back-Annotation Badge (SAT / SUBTH / LIN / OFF + Id + gm/Id)
        const liveMop = showDcOpOverlay && dcOpOverlay ? dcOpOverlay.mosfetOps[m.id] : undefined;
        if (liveMop && !isDimmedContextMos) {
          ctx.save();
          const regColor =
            liveMop.region === 'SATURATION'
              ? '#34d399'
              : liveMop.region === 'SUBTHRESHOLD'
              ? '#a78bfa'
              : liveMop.region === 'LINEAR'
              ? '#fbbf24'
              : '#94a3b8';
          const regShort =
            liveMop.region === 'SATURATION'
              ? 'SAT'
              : liveMop.region === 'SUBTHRESHOLD'
              ? 'SUBTH'
              : liveMop.region === 'LINEAR'
              ? 'LIN'
              : 'OFF';
          ctx.strokeStyle = isHighlighted ? '#fde047' : regColor;
          ctx.lineWidth = isHighlighted ? 3 : 2;
          ctx.strokeRect(p1.sx, p1.sy, w, h);

          if (zoom >= 2.8) {
            const cx = (p1.sx + p2.sx) / 2;
            const cy = (p1.sy + p2.sy) / 2;
            const idStr =
              liveMop.idUa >= 100
                ? `${liveMop.idUa.toFixed(0)}µA`
                : liveMop.idUa >= 1
                ? `${liveMop.idUa.toFixed(1)}µA`
                : `${(liveMop.idUa * 1000).toFixed(0)}nA`;

            if (zoom >= 7.5) {
              const line1 = `${m.id} · ${regShort}${liveMop.gmOverId ? ` · ${liveMop.gmOverId}V⁻¹` : ''}`;
              const line2 =
                liveMop.region === 'CUTOFF'
                  ? `Vgs=${liveMop.vgs.toFixed(2)}V`
                  : liveMop.vov !== undefined
                  ? `Id=${idStr} · Vov=${liveMop.vov >= 0 ? '+' : ''}${liveMop.vov.toFixed(2)}V`
                  : `Id=${idStr} · gm=${liveMop.gmUs.toFixed(0)}µS`;
              ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
              const w1 = ctx.measureText(line1).width;
              ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
              const w2 = ctx.measureText(line2).width;
              const bw = Math.max(w1, w2) + 12;
              const bh = 28;
              ctx.fillStyle = isLightPaper ? 'rgba(255, 252, 244, 0.94)' : 'rgba(9, 13, 24, 0.92)';
              ctx.strokeStyle = regColor;
              ctx.lineWidth = isHighlighted ? 2 : 1.4;
              ctx.beginPath();
              ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 5);
              ctx.fill();
              ctx.stroke();

              ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
              ctx.fillStyle = isLightPaper ? '#1e293b' : regColor;
              ctx.fillText(line1, cx - w1 / 2, cy - 2);
              ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
              ctx.fillStyle = isLightPaper ? '#334155' : '#e2e8f0';
              ctx.fillText(line2, cx - w2 / 2, cy + 10);
            } else {
              // Compact stacked 2-line mini-pill so adjacent matched diff-pair/mirror devices never overlap!
              const l1 = `${m.id}·${regShort}`;
              const l2 = liveMop.region === 'CUTOFF' ? 'OFF' : idStr;
              ctx.font = 'bold 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
              const w1 = ctx.measureText(l1).width;
              ctx.font = '600 8px ui-monospace, SFMono-Regular, Menlo, monospace';
              const w2 = ctx.measureText(l2).width;
              const bw = Math.max(w1, w2) + 8;
              const bh = 21;
              ctx.fillStyle = isLightPaper ? 'rgba(255, 252, 244, 0.94)' : 'rgba(9, 13, 24, 0.92)';
              ctx.strokeStyle = regColor;
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 4);
              ctx.fill();
              ctx.stroke();
              ctx.font = 'bold 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
              ctx.fillStyle = isLightPaper ? '#0f172a' : regColor;
              ctx.fillText(l1, cx - w1 / 2, cy - 1);
              ctx.font = '600 8px ui-monospace, SFMono-Regular, Menlo, monospace';
              ctx.fillStyle = isLightPaper ? '#334155' : '#e2e8f0';
              ctx.fillText(l2, cx - w2 / 2, cy + 8.5);
            }
          }
          ctx.restore();
          continue;
        }

        if (daVinciMode) {
          drawDaVinciMosfetCallout(ctx, m, p1.sx, p1.sy, w, h, zoom, isHighlighted, isDimmedContextMos);
          continue;
        }

        ctx.save();
        if (isDimmedContextMos) {
          ctx.globalAlpha = 0.28;
        }
        ctx.strokeStyle = isHighlighted ? '#fde047' : '#ffffff';
        ctx.lineWidth = isHighlighted ? 3 : 1.8;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(p1.sx, p1.sy, w, h);
        ctx.setLineDash([]);

        if (zoom >= 9 && !isDimmedContextMos) {
          const badgeText =
            zoom >= 13
              ? `${m.id} ${m.type.toUpperCase()} ${m.wLambda}λ/${m.lLambda}λ (${m.wUm}/${m.lUm}µm)`
              : `${m.id} (${m.wUm}/${m.lUm}µm)`;
          ctx.font = 'bold 10.5px sans-serif';
          const tw = ctx.measureText(badgeText).width;
          const cx = (p1.sx + p2.sx) / 2;
          const cy = (p1.sy + p2.sy) / 2;

          ctx.fillStyle = isHighlighted
            ? 'rgba(234, 179, 8, 0.95)'
            : 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = m.type === 'nmos' ? '#4ade80' : '#fbbf24';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(cx - tw / 2 - 5, cy - 9, tw + 10, 18, 4);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = isHighlighted ? '#0f172a' : '#f8fafc';
          ctx.fillText(badgeText, cx - tw / 2, cy + 4);
        }
        ctx.restore();
      }
    }

    // Live Analog Sense X-Ray Overlay: Symmetry Centroids, Inter-Net C_c Coupling Arcs & Dummy/LOD Outer-Edge Brackets
    if (analogSenseMode && analogSenseReport && !shannonMode && !spiceReplayFrame) {
      const mapWorldPt = (wx: number, wy: number) => {
        const lr = worldRectToLocal({ x1: wx, y1: wy, x2: wx, y2: wy });
        return lambdaToScreen(lr.x1, lr.y1);
      };

      ctx.save();

      // 1. Dummy Poly / STI (LOD) Outer-Edge Brackets on audited transistors
      for (const ef of analogSenseReport.edgeFindings) {
        const lr = worldRectToLocal({ x1: ef.x, y1: ef.y1, x2: ef.x, y2: ef.y2 });
        const top = lambdaToScreen(lr.x1, lr.y2);
        const bot = lambdaToScreen(lr.x1, lr.y1);
        const hPx = Math.abs(bot.sy - top.sy);
        if (hPx < 5) continue;

        if (!ef.protected) {
          const dir = ef.side === 'left' ? -1 : 1;
          const bx = top.sx + dir * 4;
          const tick = 5;
          ctx.strokeStyle = isLightPaper ? '#b45309' : '#f59e0b';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(bx - dir * tick, top.sy);
          ctx.lineTo(bx, top.sy);
          ctx.lineTo(bx, bot.sy);
          ctx.lineTo(bx - dir * tick, bot.sy);
          ctx.stroke();
        } else if (zoom >= 4.5) {
          const dir = ef.side === 'left' ? -1 : 1;
          const bx = top.sx + dir * 3;
          ctx.strokeStyle = isLightPaper
            ? 'rgba(4, 120, 87, 0.7)'
            : 'rgba(52, 211, 153, 0.65)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(bx, top.sy + 2);
          ctx.lineTo(bx, bot.sy - 2);
          ctx.stroke();
        }
      }

      // 2. Real Inter-Net Capacitive Coupling (C_c) Electric-Field Arcs & Vertical Crossing Markers
      for (const arc of analogSenseReport.couplingArcs) {
        const s1 = mapWorldPt(arc.x1, arc.y1);
        const s2 = mapWorldPt(arc.x2, arc.y2);
        const isCrit = arc.severity === 'critical';
        const strokeCol = isCrit
          ? isLightPaper
            ? '#be185d'
            : '#f472b6'
          : isLightPaper
            ? '#0284c7'
            : '#38bdf8';

        if (arc.kind === 'vertical') {
          // Inter-layer vertical overlap capacitor marker
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = isCrit ? 1.8 : 1.4;
          ctx.setLineDash([2.5, 2.5]);
          ctx.beginPath();
          ctx.arc(s1.sx, s1.sy, isCrit ? 6.5 : 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = strokeCol;
          ctx.beginPath();
          ctx.arc(s1.sx, s1.sy, 2.4, 0, Math.PI * 2);
          ctx.fill();

          if (zoom >= 4.8 && (isCrit || arc.capFf >= 0.14)) {
            const labelTxt = `${arc.capFf.toFixed(2)}fF`;
            ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
            const tw = ctx.measureText(labelTxt).width;
            const px = s1.sx + 8;
            const py = s1.sy - 13;
            ctx.fillStyle = isLightPaper ? 'rgba(255,252,244,0.92)' : 'rgba(15,23,42,0.9)';
            ctx.strokeStyle = strokeCol;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(px, py, tw + 8, 15, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = strokeCol;
            ctx.fillText(labelTxt, px + 4, py + 10.5);
          }
        } else {
          // Lateral parallel same-layer electric field fringe arcs
          const dx = s2.sx - s1.sx;
          const dy = s2.sy - s1.sy;
          const len = Math.hypot(dx, dy);
          if (len < 2) continue;
          const nx = -dy / len;
          const ny = dx / len;
          const bow = Math.min(14, Math.max(5, len * 0.28));
          const mx = (s1.sx + s2.sx) / 2;
          const my = (s1.sy + s2.sy) / 2;

          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = isCrit ? 1.8 : 1.35;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(s1.sx, s1.sy);
          ctx.quadraticCurveTo(mx + nx * bow, my + ny * bow, s2.sx, s2.sy);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(s1.sx, s1.sy);
          ctx.quadraticCurveTo(mx - nx * bow, my - ny * bow, s2.sx, s2.sy);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = strokeCol;
          ctx.beginPath();
          ctx.arc(s1.sx, s1.sy, 2.3, 0, Math.PI * 2);
          ctx.arc(s2.sx, s2.sy, 2.3, 0, Math.PI * 2);
          ctx.fill();

          if (zoom >= 4.2 && (isCrit || arc.capFf >= 0.16)) {
            const labelTxt = `${arc.capFf.toFixed(2)}fF`;
            ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
            const tw = ctx.measureText(labelTxt).width;
            const px = mx - tw / 2 - 4;
            const py = my - 8;
            ctx.fillStyle = isLightPaper ? 'rgba(255,252,244,0.92)' : 'rgba(15,23,42,0.9)';
            ctx.strokeStyle = strokeCol;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(px, py, tw + 8, 15, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = strokeCol;
            ctx.fillText(labelTxt, px + 4, py + 10.5);
          }
        }
      }

      // 3. Matched Pair Leg Halos, Symmetry Mirror Axis & Area-Weighted Centroid Crosshairs
      for (const pair of analogSenseReport.matchedPairs) {
        const bA = worldRectToLocal(pair.legA.bbox);
        const bB = worldRectToLocal(pair.legB.bbox);
        const pA1 = lambdaToScreen(bA.x1, bA.y2);
        const pA2 = lambdaToScreen(bA.x2, bA.y1);
        const pB1 = lambdaToScreen(bB.x1, bB.y2);
        const pB2 = lambdaToScreen(bB.x2, bB.y1);

        // Subtle leg A (sky) & leg B (violet) outlines so fingers are immediately distinguishable
        ctx.fillStyle = isLightPaper ? 'rgba(2, 132, 199, 0.08)' : 'rgba(56, 189, 248, 0.10)';
        ctx.strokeStyle = isLightPaper ? 'rgba(2, 132, 199, 0.7)' : 'rgba(56, 189, 248, 0.75)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.fillRect(pA1.sx - 3, pA1.sy - 3, pA2.sx - pA1.sx + 6, pA2.sy - pA1.sy + 6);
        ctx.strokeRect(pA1.sx - 3, pA1.sy - 3, pA2.sx - pA1.sx + 6, pA2.sy - pA1.sy + 6);

        ctx.fillStyle = isLightPaper ? 'rgba(124, 58, 237, 0.08)' : 'rgba(167, 139, 250, 0.10)';
        ctx.strokeStyle = isLightPaper ? 'rgba(124, 58, 237, 0.7)' : 'rgba(167, 139, 250, 0.75)';
        ctx.fillRect(pB1.sx - 3, pB1.sy - 3, pB2.sx - pB1.sx + 6, pB2.sy - pB1.sy + 6);
        ctx.strokeRect(pB1.sx - 3, pB1.sy - 3, pB2.sx - pB1.sx + 6, pB2.sy - pB1.sy + 6);
        ctx.setLineDash([]);

        const cA = mapWorldPt(pair.legA.cxLambda, pair.legA.cyLambda);
        const cB = mapWorldPt(pair.legB.cxLambda, pair.legB.cyLambda);
        const midX = (cA.sx + cB.sx) / 2;
        const midY = (cA.sy + cB.sy) / 2;

        const statusCol =
          pair.status === 'common_centroid'
            ? isLightPaper
              ? '#047857'
              : '#34d399'
            : pair.status === 'aligned'
              ? isLightPaper
                ? '#0369a1'
                : '#38bdf8'
              : isLightPaper
                ? '#b45309'
                : '#fbbf24';

        // Symmetry mirror axis perpendicular to centroid vector
        const vdx = cB.sx - cA.sx;
        const vdy = cB.sy - cA.sy;
        const vLen = Math.hypot(vdx, vdy);
        const axisSpan = Math.max(
          28,
          Math.max(pA2.sy, pB2.sy) - Math.min(pA1.sy, pB1.sy) + 26
        );
        ctx.strokeStyle = statusCol;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.3;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        if (vLen >= 2) {
          const ax = -vdy / vLen;
          const ay = vdx / vLen;
          ctx.moveTo(midX - ax * (axisSpan / 2), midY - ay * (axisSpan / 2));
          ctx.lineTo(midX + ax * (axisSpan / 2), midY + ay * (axisSpan / 2));
        } else {
          ctx.moveTo(midX, midY - axisSpan / 2);
          ctx.lineTo(midX, midY + axisSpan / 2);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        // Connecting centroid delta vector
        if (vLen >= 2) {
          ctx.strokeStyle = statusCol;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cA.sx, cA.sy);
          ctx.lineTo(cB.sx, cB.sy);
          ctx.stroke();
        }

        // Precision centroid bullseye crosshairs
        const drawBullseye = (sx: number, sy: number, col: string, doubleRing: boolean) => {
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
          ctx.stroke();
          if (doubleRing) {
            ctx.beginPath();
            ctx.arc(sx, sy, 9.5, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.moveTo(sx - 8, sy);
          ctx.lineTo(sx + 8, sy);
          ctx.moveTo(sx, sy - 8);
          ctx.lineTo(sx, sy + 8);
          ctx.stroke();
        };

        if (pair.status === 'common_centroid' && vLen < 4) {
          drawBullseye(midX, midY, statusCol, true);
        } else {
          drawBullseye(cA.sx, cA.sy, isLightPaper ? '#0284c7' : '#38bdf8', false);
          drawBullseye(cB.sx, cB.sy, isLightPaper ? '#7c3aed' : '#a78bfa', false);
        }

        // Crisp symmetry + offset pill above pair
        const topY = Math.min(pA1.sy, pB1.sy) - 24;
        const pillText =
          pair.status === 'common_centroid'
            ? `CC Lock ✓ · Vos ${pair.estVosMv.toFixed(1)}mV`
            : `Δ=${pair.centroidDistUm.toFixed(2)}µm · Vos≈${pair.estVosMv.toFixed(1)}mV`;
        ctx.font = 'bold 10.5px "JetBrains Mono", ui-monospace, monospace';
        const ptw = ctx.measureText(pillText).width;
        const pbw = ptw + 14;
        const pbh = 19;
        const pbx = midX - pbw / 2;
        const pby = topY;

        ctx.fillStyle = isLightPaper ? 'rgba(255, 252, 244, 0.95)' : 'rgba(15, 23, 42, 0.94)';
        ctx.strokeStyle = statusCol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(pbx, pby, pbw, pbh, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isLightPaper ? '#0f172a' : statusCol;
        ctx.fillText(pillText, pbx + 7, pby + 13);
      }

      // 4. Compact Operating-Point Micro-Badges (SAT / SUBTH / LIN / OFF) when DC OP data is ready
      if (dcOpOverlay && !showDcOpOverlay && zoom >= 3.2) {
        for (const m of mosfets) {
          const mop = dcOpOverlay.mosfetOps[m.id];
          if (!mop) continue;
          const chRect = worldRectToLocal(m.channelBbox);
          const p1 = lambdaToScreen(chRect.x1, chRect.y2);
          const p2 = lambdaToScreen(chRect.x2, chRect.y1);
          const cx = (p1.sx + p2.sx) / 2;
          const cy = (p1.sy + p2.sy) / 2;
          const regShort =
            mop.region === 'SATURATION'
              ? 'SAT'
              : mop.region === 'SUBTHRESHOLD'
                ? 'SUB'
                : mop.region === 'LINEAR'
                  ? 'LIN'
                  : 'OFF';
          const regCol =
            mop.region === 'SATURATION'
              ? isLightPaper
                ? '#047857'
                : '#34d399'
              : mop.region === 'SUBTHRESHOLD'
                ? isLightPaper
                  ? '#6d28d9'
                  : '#a78bfa'
                : mop.region === 'LINEAR'
                  ? isLightPaper
                    ? '#b45309'
                    : '#fbbf24'
                  : '#94a3b8';
          ctx.font = 'bold 9.5px "JetBrains Mono", ui-monospace, monospace';
          const tw = ctx.measureText(regShort).width;
          ctx.fillStyle = isLightPaper ? 'rgba(255,252,244,0.92)' : 'rgba(9,13,24,0.9)';
          ctx.strokeStyle = regCol;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(cx - tw / 2 - 4, cy - 7, tw + 8, 14, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = regCol;
          ctx.fillText(regShort, cx - tw / 2, cy + 3.5);
        }
      }

      ctx.restore();
    }

    if (showDrcOverlay && drcViolations.length > 0) {
      for (const v of drcViolations) {
        const isSel = v.id === highlightedDrcId;
        const vb = worldRectToLocal(v.bbox);
        const p1 = lambdaToScreen(vb.x1, vb.y2);
        const p2 = lambdaToScreen(vb.x2, vb.y1);
        const w = Math.max(8, p2.sx - p1.sx);
        const h = Math.max(8, p2.sy - p1.sy);

        if (daVinciMode) {
          drawDaVinciDrcSanguine(ctx, v, p1.sx, p1.sy, w, h, isSel);
          continue;
        }

        ctx.save();
        ctx.fillStyle = isSel
          ? 'rgba(239, 68, 68, 0.45)'
          : 'rgba(248, 113, 113, 0.28)';
        ctx.strokeStyle = isSel ? '#ffffff' : '#ef4444';
        ctx.lineWidth = isSel ? 3 : 2;
        ctx.setLineDash([4, 2]);
        ctx.fillRect(p1.sx, p1.sy, w, h);
        ctx.strokeRect(p1.sx, p1.sy, w, h);
        ctx.restore();
      }
    }

    // Live Foundry Latch-Up / Floating N-Well Error Halos (ALWAYS visible when DRC overlay is ON,
    // even before opening the Sign-Off heatmap — never let an outer-space transistor or floating well hide!)
    if (
      showDrcOverlay &&
      signoffHeatmapMode !== 'latchup' &&
      signoffReport &&
      signoffReport.latchupMetrics.some((m) => m.status === 'fail')
    ) {
      const failedLu = signoffReport.latchupMetrics.filter((m) => m.status === 'fail');
      // Group co-located failed transistors (within 40λ) into clean cluster boxes so 5-finger mirrors draw 1 crisp badge
      const visited = new Array<boolean>(failedLu.length).fill(false);
      ctx.save();
      for (let i = 0; i < failedLu.length; i++) {
        if (visited[i]) continue;
        visited[i] = true;
        const cluster = [failedLu[i]];
        const queue = [failedLu[i]];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          const cx = (cur.bbox.x1 + cur.bbox.x2) / 2;
          const cy = (cur.bbox.y1 + cur.bbox.y2) / 2;
          for (let j = 0; j < failedLu.length; j++) {
            if (visited[j] || failedLu[j].requiredTap !== cur.requiredTap) continue;
            const ox = (failedLu[j].bbox.x1 + failedLu[j].bbox.x2) / 2;
            const oy = (failedLu[j].bbox.y1 + failedLu[j].bbox.y2) / 2;
            if (Math.hypot(cx - ox, cy - oy) <= 45) {
              visited[j] = true;
              cluster.push(failedLu[j]);
              queue.push(failedLu[j]);
            }
          }
        }
        let x1 = Infinity,
          y1 = Infinity,
          x2 = -Infinity,
          y2 = -Infinity;
        let maxD = 0;
        let anyMissing = false;
        for (const m of cluster) {
          x1 = Math.min(x1, m.bbox.x1);
          y1 = Math.min(y1, m.bbox.y1);
          x2 = Math.max(x2, m.bbox.x2);
          y2 = Math.max(y2, m.bbox.y2);
          if (!Number.isFinite(m.distanceUm)) anyMissing = true;
          else if (m.distanceUm > maxD) maxD = m.distanceUm;
        }
        const vb = worldRectToLocal({ x1: x1 - 2, y1: y1 - 2, x2: x2 + 2, y2: y2 + 2 });
        const p1 = lambdaToScreen(vb.x1, vb.y2);
        const p2 = lambdaToScreen(vb.x2, vb.y1);
        const w = Math.max(14, p2.sx - p1.sx);
        const h = Math.max(14, p2.sy - p1.sy);

        ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 3]);
        ctx.fillRect(p1.sx, p1.sy, w, h);
        ctx.strokeRect(p1.sx, p1.sy, w, h);
        ctx.setLineDash([]);

        const reqTap = cluster[0].requiredTap;
        const badgeText = anyMissing
          ? reqTap === 'ntap'
            ? lang === 'en'
              ? `LU.NTAP: FLOATING N-WELL (${cluster.length} PMOS)`
              : `LU.NTAP: YÜZEN N-KUYU (${cluster.length} PMOS)`
            : lang === 'en'
            ? `LU.PTAP: NO P-TAP (${cluster.length} NMOS)`
            : `LU.PTAP: P-TAP YOK (${cluster.length} NMOS)`
          : `LU.${reqTap.toUpperCase()}: ${maxD.toFixed(1)}µm > ${signoffReport.maxTapDistanceLimitUm}µm`;
        ctx.font = 'bold 10px monospace';
        const tw = ctx.measureText(badgeText).width;
        const bx = p1.sx;
        const by = p1.sy - 20;
        ctx.fillStyle = 'rgba(136, 19, 55, 0.94)';
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw + 12, 17, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffe4e6';
        ctx.fillText(badgeText, bx + 6, by + 12);
      }
      ctx.restore();
    }

    // Live Schematic-Driven Layout (SDL) Rubber-Band Ratsnest Flylines!
    if (showFlylines && flylines.length > 0) {
      ctx.save();
      for (const fl of flylines) {
        const lp1 = worldPtToLocal(fl.x1, fl.y1);
        const lp2 = worldPtToLocal(fl.x2, fl.y2);
        const p1 = lambdaToScreen(lp1.x, lp1.y);
        const p2 = lambdaToScreen(lp2.x, lp2.y);
        const isHi = highlightedFlylineId === fl.id;
        const isDimmed = highlightedFlylineId !== null && !isHi;

        ctx.globalAlpha = isDimmed ? 0.25 : 1;

        // Soft glow line
        ctx.strokeStyle = isHi ? '#ffffffaa' : fl.color + '44';
        ctx.lineWidth = isHi ? 7.5 : 4.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();

        // Crisp dashed rubber-band guide
        ctx.strokeStyle = isHi ? '#ffffff' : fl.color;
        ctx.lineWidth = isHi ? 2.6 : 1.6;
        ctx.setLineDash(isHi ? [8, 4] : [6, 4]);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
        ctx.setLineDash([]);

        // Endpoint pin dots
        ctx.fillStyle = isHi ? '#ffffff' : fl.color;
        for (const ep of [p1, p2]) {
          ctx.beginPath();
          ctx.arc(ep.sx, ep.sy, isHi ? 4.8 : 3.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Endpoint pin tags when hovered/highlighted or zoomed in closely
        if (isHi || zoom >= 14) {
          ctx.font = isHi ? 'bold 10px monospace' : '600 9px monospace';
          const drawPinTag = (pt: { sx: number; sy: number }, text: string) => {
            const tw = ctx.measureText(text).width;
            const bx = pt.sx + 6;
            const by = pt.sy - 14;
            ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
            ctx.strokeStyle = isHi ? '#ffffff' : fl.color;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx - 3, by - 2, tw + 6, 13, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = isHi ? '#ffffff' : '#e2e8f0';
            ctx.fillText(text, bx, by + 8);
          };
          drawPinTag(p1, fl.fromPin);
          drawPinTag(p2, fl.toPin);
        }

        // Midpoint Net badge
        if (isHi || zoom >= 8) {
          const mx = (p1.sx + p2.sx) / 2;
          const my = (p1.sy + p2.sy) / 2;
          ctx.font = isHi ? 'bold 10.5px monospace' : 'bold 9.5px monospace';
          const labelTxt = isHi ? `${fl.netName} (${fl.fromPin} ↔ ${fl.toPin})` : fl.netName;
          const tw = ctx.measureText(labelTxt).width;
          ctx.fillStyle = isHi ? 'rgba(15, 23, 42, 0.96)' : 'rgba(2, 6, 23, 0.88)';
          ctx.strokeStyle = isHi ? '#ffffff' : fl.color;
          ctx.lineWidth = isHi ? 1.5 : 1;
          ctx.beginPath();
          ctx.roundRect(mx - tw / 2 - 5, my - 8, tw + 10, 16, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isHi ? '#ffffff' : fl.color;
          ctx.fillText(labelTxt, mx - tw / 2, my + 3.5);
        }
      }
      ctx.restore();
    }

    for (const lbl of labels) {
      const pt = lambdaToScreen(lbl.x, lbl.y);
      const lDef = getLayerDefSafe(tech, lbl.layer);
      const isLblSelected = selectedLabelIds.includes(lbl.id);

      // In Shannon Switch View: render clickable tactile 0/1 Toggle Switches on Input Ports & Live Logic LEDs on Outputs!
      if (shannonMode && simResult) {
        const vddRef = vddVoltage ?? tech.defaultVdd ?? 1.8;
        const supplyVals = simResult.supplyVoltages ? Object.values(simResult.supplyVoltages) : [];
        const minSupplyRef = supplyVals.length > 0 ? Math.min(vddRef, ...supplyVals) : vddRef;
        const isInputPin = shannonInputNets.includes(lbl.text);
        const upperLbl = lbl.text.trim().replace(/!+$/, '').toUpperCase();
        const isGroundLbl =
          upperLbl === 'GND' ||
          upperLbl === 'VSS' ||
          upperLbl === 'AGND' ||
          upperLbl === 'DGND' ||
          upperLbl === 'AVSS' ||
          upperLbl === 'DVSS' ||
          upperLbl === 'VGND' ||
          upperLbl === 'VSSIO' ||
          upperLbl === '0';
        const supplyInfo = parseSupplyRailVoltage(lbl.text, vddRef);
        const v =
          simResult.nodeVoltages[lbl.text] ??
          (isGroundLbl
            ? simResult.nodeVoltages['0'] ?? 0
            : supplyInfo.isSupply
            ? simResult.supplyVoltages?.[lbl.text] ?? supplyInfo.voltage
            : undefined);
        const isHigh = isInputPin
          ? Boolean(simInputMap?.[lbl.text])
          : v !== undefined && v >= minSupplyRef * 0.68;
        const isLow = isInputPin
          ? !simInputMap?.[lbl.text]
          : v !== undefined && v <= minSupplyRef * 0.32;
        const bitStr = isHigh ? '1' : isLow ? '0' : '?';

        ctx.save();
        if (isInputPin) {
          const isPillHovered =
            shannonHoverTarget?.kind === 'port' && shannonHoverTarget.id === lbl.id;
          const pillText = `${lbl.text} = ${bitStr}`;
          ctx.font = 'bold 12px monospace';
          const tw = ctx.measureText(pillText).width;
          const pw = tw + 34;
          const ph = 24;
          ctx.shadowColor = isPillHovered
            ? 'rgba(255, 255, 255, 0.65)'
            : isHigh
            ? 'rgba(251, 191, 36, 0.55)'
            : 'rgba(56, 189, 248, 0.45)';
          ctx.shadowBlur = isPillHovered ? 16 : 10;
          ctx.fillStyle = isHigh ? 'rgba(180, 83, 9, 0.96)' : 'rgba(12, 74, 110, 0.96)';
          ctx.strokeStyle = isPillHovered ? '#ffffff' : isHigh ? '#fde047' : '#7dd3fc';
          ctx.lineWidth = isPillHovered ? 2.6 : 2;
          ctx.beginPath();
          ctx.roundRect(pt.sx + 6, pt.sy - ph / 2, pw, ph, 12);
          ctx.fill();
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Mini tactile toggle track + knob inside input pill
          const trackX = pt.sx + 13;
          const trackY = pt.sy - 5;
          ctx.fillStyle = isHigh ? '#fbbf24' : '#38bdf8';
          ctx.beginPath();
          ctx.roundRect(trackX, trackY, 16, 10, 5);
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(isHigh ? trackX + 11 : trackX + 5, pt.sy, 3.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.fillText(pillText, pt.sx + 34, pt.sy + 4);
        } else {
          const nodeKind = simResult.nodeKinds?.[lbl.text];
          const isAnalogVal = !isHigh && !isLow && v !== undefined && nodeKind === 'analog';
          const isContendVal = !isHigh && !isLow && v !== undefined && nodeKind === 'contend';
          const showExactDomainV =
            v !== undefined &&
            isHigh &&
            (Boolean(simResult.isMultiVdd) || supplyInfo.isExplicitVoltage);
          const pillText = isAnalogVal
            ? `${lbl.text} = ${v.toFixed(2)}V`
            : isContendVal
            ? `${lbl.text} = ${v.toFixed(2)}V!`
            : showExactDomainV
            ? `${lbl.text} = ${Number(v.toFixed(2))}V`
            : v !== undefined
            ? `${lbl.text} = ${bitStr}`
            : lbl.text;
          ctx.font = 'bold 11.5px monospace';
          const tw = ctx.measureText(pillText).width;
          ctx.fillStyle = isHigh
            ? 'rgba(120, 53, 15, 0.94)'
            : isLow
            ? 'rgba(12, 74, 110, 0.92)'
            : isAnalogVal
            ? 'rgba(59, 7, 100, 0.95)'
            : isContendVal
            ? 'rgba(136, 19, 55, 0.95)'
            : 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle = isHigh
            ? '#fbbf24'
            : isLow
            ? '#38bdf8'
            : isAnalogVal
            ? '#c084fc'
            : isContendVal
            ? '#fb7185'
            : '#94a3b8';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.roundRect(pt.sx + 6, pt.sy - 11, tw + 14, 22, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = isHigh
            ? '#fef08a'
            : isLow
            ? '#e0f2fe'
            : isAnalogVal
            ? '#f3e8ff'
            : isContendVal
            ? '#ffe4e6'
            : '#f8fafc';
          ctx.fillText(pillText, pt.sx + 13, pt.sy + 4);
        }
        ctx.restore();
        continue;
      }

      if (daVinciMode) {
        drawDaVinciPortLabel(ctx, lbl, pt.sx, pt.sy, isLblSelected);
        continue;
      }

      ctx.save();
      ctx.strokeStyle = isLblSelected ? '#facc15' : '#ffffff';
      ctx.lineWidth = isLblSelected ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.moveTo(pt.sx - 5, pt.sy);
        ctx.lineTo(pt.sx + 5, pt.sy);
        ctx.moveTo(pt.sx, pt.sy - 5);
        ctx.lineTo(pt.sx, pt.sy + 5);
        ctx.stroke();

        if (isLblSelected) {
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, 7, 0, Math.PI * 2);
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        ctx.font = 'bold 12px monospace';
        const tw = ctx.measureText(lbl.text).width;
        ctx.fillStyle = isLblSelected
          ? 'rgba(113, 63, 18, 0.95)'
          : 'rgba(15, 23, 42, 0.9)';
        ctx.strokeStyle = isLblSelected
          ? '#facc15'
          : lDef?.borderColor || '#38bdf8';
        ctx.lineWidth = isLblSelected ? 2.4 : 1.5;
        ctx.beginPath();
        ctx.roundRect(pt.sx + 6, pt.sy - 10, tw + 10, 20, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isLblSelected ? '#fef08a' : '#f8fafc';
        ctx.fillText(lbl.text, pt.sx + 11, pt.sy + 4);
        ctx.restore();
      }

    // Precision Wire Mode Crosshair & Live Alignment Beams (Before & During Routing!)
    if (activeTool === 'wire' && !placingCell) {
      const wirePt = wireAnchor ? snapWireTargetPoint(hoverPoint).snappedPt : hoverPoint;
      const halfLow = Math.floor(wireWidthLambda / 2);
      const halfHigh = wireWidthLambda - halfLow;
      const wLeft = wirePt.x - halfLow;
      const wRight = wirePt.x + halfHigh;
      const wBot = wirePt.y - halfLow;
      const wTop = wirePt.y + halfHigh;
      const curS = lambdaToScreen(wirePt.x, wirePt.y);

      ctx.save();
      // 1. Subtle full-viewport precision crosshair centered on the active wire cursor
      ctx.strokeStyle = isLightPaper ? 'rgba(2, 132, 199, 0.30)' : 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, Math.round(curS.sy) + 0.5);
      ctx.lineTo(width, Math.round(curS.sy) + 0.5);
      ctx.moveTo(Math.round(curS.sx) + 0.5, 0);
      ctx.lineTo(Math.round(curS.sx) + 0.5, height);
      ctx.stroke();
      ctx.setLineDash([]);

      // 2. Scan visible target shapes (same layer + contacts/vias + port labels) for exact Center & Edge alignments!
      const alignedTargetsX: Array<{ cx: number; cy: number; label?: string }> = [];
      const alignedTargetsY: Array<{ cx: number; cy: number; label?: string }> = [];
      const alignedEdges: Array<{ axis: 'x' | 'y'; coord: number; s1: number; s2: number }> = [];

      const relevantLayers = new Set<LayerId>([
        wireLayer,
        'contact',
        'via1',
        'via2',
        'via3',
        'via4',
        'via5',
      ]);
      // Cap scan cleanly on huge multi-thousand polygon chips to stay 60fps
      const scanBoxes = boxes.length > 800 ? boxes.slice(0, 800) : boxes;
      for (const b of scanBoxes) {
        if (!visibleLayers[b.layer] || !relevantLayers.has(b.layer)) continue;
        const bx1 = Math.min(b.x1, b.x2);
        const bx2 = Math.max(b.x1, b.x2);
        const by1 = Math.min(b.y1, b.y2);
        const by2 = Math.max(b.y1, b.y2);
        const bcx = (bx1 + bx2) / 2;
        const bcy = (by1 + by2) / 2;

        // Center-to-center alignment (within 0.5λ so odd/even widths both lock cleanly!)
        if (Math.abs(bcx - wirePt.x) <= 0.5 && Math.abs(bcy - wirePt.y) > 0.5) {
          if (alignedTargetsX.length < 6) alignedTargetsX.push({ cx: bcx, cy: bcy });
        }
        if (Math.abs(bcy - wirePt.y) <= 0.5 && Math.abs(bcx - wirePt.x) > 0.5) {
          if (alignedTargetsY.length < 6) alignedTargetsY.push({ cx: bcx, cy: bcy });
        }

        // Same-layer flush edge alignment (wire left/right or bottom/top flush with existing shape!)
        if (b.layer === wireLayer && alignedEdges.length < 8) {
          if (bx1 === wLeft || bx2 === wLeft) {
            alignedEdges.push({
              axis: 'x',
              coord: wLeft,
              s1: Math.min(by1, wBot),
              s2: Math.max(by2, wTop),
            });
          } else if (bx1 === wRight || bx2 === wRight) {
            alignedEdges.push({
              axis: 'x',
              coord: wRight,
              s1: Math.min(by1, wBot),
              s2: Math.max(by2, wTop),
            });
          }
          if (by1 === wBot || by2 === wBot) {
            alignedEdges.push({
              axis: 'y',
              coord: wBot,
              s1: Math.min(bx1, wLeft),
              s2: Math.max(bx2, wRight),
            });
          } else if (by1 === wTop || by2 === wTop) {
            alignedEdges.push({
              axis: 'y',
              coord: wTop,
              s1: Math.min(bx1, wLeft),
              s2: Math.max(bx2, wRight),
            });
          }
        }
      }

      // Check alignment with labeled ports / pins as well (highest readability!)
      for (const lbl of labels) {
        if (Math.abs(lbl.x - wirePt.x) <= 0.5 && Math.abs(lbl.y - wirePt.y) > 0.5) {
          alignedTargetsX.unshift({ cx: lbl.x, cy: lbl.y, label: lbl.text });
        }
        if (Math.abs(lbl.y - wirePt.y) <= 0.5 && Math.abs(lbl.x - wirePt.x) > 0.5) {
          alignedTargetsY.unshift({ cx: lbl.x, cy: lbl.y, label: lbl.text });
        }
      }

      // Draw Cyan Flush-Edge Alignment Beams
      if (alignedEdges.length > 0) {
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 3]);
        for (const eg of alignedEdges) {
          ctx.beginPath();
          if (eg.axis === 'x') {
            const pA = lambdaToScreen(eg.coord, eg.s1);
            const pB = lambdaToScreen(eg.coord, eg.s2);
            ctx.moveTo(pA.sx, pA.sy);
            ctx.lineTo(pB.sx, pB.sy);
          } else {
            const pA = lambdaToScreen(eg.s1, eg.coord);
            const pB = lambdaToScreen(eg.s2, eg.coord);
            ctx.moveTo(pA.sx, pA.sy);
            ctx.lineTo(pB.sx, pB.sy);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // Draw Fuchsia Center-to-Center Alignment Beams + Glowing Target Diamonds
      const drawCenterBeam = (t: { cx: number; cy: number; label?: string }, axis: 'x' | 'y') => {
        const tS = lambdaToScreen(t.cx, t.cy);
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(curS.sx, curS.sy);
        ctx.lineTo(axis === 'x' ? curS.sx : tS.sx, axis === 'x' ? tS.sy : curS.sy);
        ctx.stroke();
        ctx.setLineDash([]);

        // Glowing target diamond at aligned contact/pad/port
        ctx.fillStyle = '#e879f9';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(tS.sx, tS.sy - 5);
        ctx.lineTo(tS.sx + 5, tS.sy);
        ctx.lineTo(tS.sx, tS.sy + 5);
        ctx.lineTo(tS.sx - 5, tS.sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (t.label) {
          ctx.font = 'bold 10px monospace';
          const tw = ctx.measureText(t.label).width;
          ctx.fillStyle = 'rgba(74, 4, 78, 0.92)';
          ctx.strokeStyle = '#e879f9';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(tS.sx + 8, tS.sy - 9, tw + 8, 16, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#f5d0fe';
          ctx.fillText(t.label, tS.sx + 12, tS.sy + 3);
        }
      };

      // Pick nearest aligned vertical & horizontal targets (plus any labeled ports!)
      if (alignedTargetsX.length > 0) {
        alignedTargetsX.sort((a, b) => Math.abs(a.cy - wirePt.y) - Math.abs(b.cy - wirePt.y));
        drawCenterBeam(alignedTargetsX[0], 'x');
        const labeledX = alignedTargetsX.find((t, i) => i > 0 && t.label);
        if (labeledX) drawCenterBeam(labeledX, 'x');
      }
      if (alignedTargetsY.length > 0) {
        alignedTargetsY.sort((a, b) => Math.abs(a.cx - wirePt.x) - Math.abs(b.cx - wirePt.x));
        drawCenterBeam(alignedTargetsY[0], 'y');
        const labeledY = alignedTargetsY.find((t, i) => i > 0 && t.label);
        if (labeledY) drawCenterBeam(labeledY, 'y');
      }

      // Draw translucent wire-width footprint box right under cursor before first click so width is unmistakable!
      if (!wireAnchor) {
        const fp1 = lambdaToScreen(wLeft, wTop);
        const fp2 = lambdaToScreen(wRight, wBot);
        const lDefW = tech.layers[wireLayer];
        ctx.fillStyle = (lDefW?.color || '#38bdf8') + '45';
        ctx.strokeStyle =
          alignedTargetsX.length > 0 || alignedTargetsY.length > 0
            ? '#e879f9'
            : alignedEdges.length > 0
            ? '#22d3ee'
            : lDefW?.borderColor || '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.fillRect(fp1.sx, fp1.sy, fp2.sx - fp1.sx, fp2.sy - fp1.sy);
        ctx.strokeRect(fp1.sx, fp1.sy, fp2.sx - fp1.sx, fp2.sy - fp1.sy);
      }

      ctx.restore();
    }

    // Unified Smart Pin Open-Port Beacons (Progressive Disclosure: awake during Wire, Place, Drag, or close hover!)
    if (smartPinAssist && !daVinciMode && smartPins.length > 0) {
      const showAllOpenBeacons =
        activeTool === 'wire' || Boolean(placingCell) || Boolean(moveStartLambda);
      ctx.save();
      for (const pin of smartPins) {
        const dist = Math.hypot(pin.x - hoverPoint.x, pin.y - hoverPoint.y);
        const isLockedPin =
          activeTool === 'wire' &&
          activeWireMagnet.mode === 'connect' &&
          activeWireMagnet.pin?.id === pin.id;
        const isShortPin =
          activeTool === 'wire' &&
          activeWireMagnet.mode === 'short_warn' &&
          activeWireMagnet.pin?.id === pin.id;

        if (!pin.isOpen && !isLockedPin && !isShortPin) {
          if (activeTool !== 'wire' || dist > 7.5) continue;
        }
        if (pin.isOpen && !showAllOpenBeacons && dist > 9) continue;

        const sp = lambdaToScreen(pin.x, pin.y);
        if (sp.sx < -40 || sp.sx > width + 40 || sp.sy < -40 || sp.sy > height + 40) continue;

        const baseColor = isShortPin
          ? '#f43f5e'
          : isLockedPin
          ? activeWireMagnet.isRatsnestMatch
            ? '#facc15'
            : '#34d399'
          : pin.sourceKind === 'subcell'
          ? '#fbbf24'
          : '#2dd4bf';

        // Outer soft halo + crisp hollow target ring
        ctx.beginPath();
        ctx.arc(sp.sx, sp.sy, isLockedPin || isShortPin ? 9.5 : 6, 0, Math.PI * 2);
        ctx.fillStyle = isShortPin
          ? 'rgba(244, 63, 94, 0.22)'
          : isLockedPin
          ? 'rgba(52, 211, 153, 0.26)'
          : pin.sourceKind === 'subcell'
          ? 'rgba(251, 191, 36, 0.16)'
          : 'rgba(45, 212, 191, 0.16)';
        ctx.fill();
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = isLockedPin || isShortPin ? 2.4 : 1.6;
        ctx.stroke();

        // Center precision dot
        ctx.beginPath();
        ctx.arc(sp.sx, sp.sy, isLockedPin ? 3 : 2, 0, Math.PI * 2);
        ctx.fillStyle = isLockedPin ? '#ffffff' : baseColor;
        ctx.fill();

        // Compact micro-pill for open ports when near cursor or zoomed in (skip when cursor has the main lock badge)
        if (!isLockedPin && !isShortPin && pin.isOpen && (dist <= 13 || (showAllOpenBeacons && zoom >= 12))) {
          const tag = `${pin.pinName} · ${getShortLayerTag(pin.layer)}`;
          ctx.font = 'bold 9.5px monospace';
          const tw = ctx.measureText(tag).width;
          const bw = tw + 8;
          const bx = Math.max(8, Math.min(width - bw - 8, sp.sx + 9));
          const by = Math.max(8, Math.min(height - 20, sp.sy - 18));
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, 15, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = pin.sourceKind === 'subcell' ? '#fde68a' : '#99f6e4';
          ctx.fillText(tag, bx + 4, by + 10.5);
        }
      }
      ctx.restore();
    }

    // Pre-Start Wire Routing Priority (before first click in Wire mode):
    //   1. Exact open device/subcell pin center (R1:IN, R1:OUT, C1:OUT, I_INV_0.IN, M1.G) -> Magnetic Pin Start
    //   2. Top-level wire/bus/rail box (when Continue: ON) -> Exact-Width Wire Continue!
    //   3. Fallback to Whole-Net Surface Magnet (e.g. SREF subcell rails, MIM capacitor plates, or Continue: OFF)
    const hoverContinue =
      activeTool === 'wire' && !wireAnchor && wireAutoPick
        ? findContinuableBoxAt(hoverPoint, activeLayer)
        : null;
    const isExactOpenPinPreStart =
      activeTool === 'wire' &&
      !wireAnchor &&
      activeWireMagnet.mode === 'connect' &&
      activeWireMagnet.pin !== null &&
      !activeWireMagnet.snappedTileRect &&
      activeWireMagnet.pin.isOpen &&
      !(activeWireMagnet.pin.sourceKind === 'label' && !activeWireMagnet.pin.ownerId) &&
      Math.hypot(
        activeWireMagnet.pin.x - hoverPoint.x,
        activeWireMagnet.pin.y - hoverPoint.y
      ) <= 3.5;
    const hasPreStartPinLock =
      activeTool === 'wire' &&
      !wireAnchor &&
      activeWireMagnet.mode === 'connect' &&
      activeWireMagnet.pin !== null &&
      (isExactOpenPinPreStart || !hoverContinue);

    if (hasPreStartPinLock && activeWireMagnet.pin) {
      const lp = activeWireMagnet.pin;
      const aPt = lambdaToScreen(lp.x, lp.y);
      ctx.save();
      if (activeWireMagnet.snappedTileRect) {
        const tr = activeWireMagnet.snappedTileRect;
        const p1 = lambdaToScreen(tr.x1, tr.y2);
        const p2 = lambdaToScreen(tr.x2, tr.y1);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
        ctx.fillStyle = 'rgba(52, 211, 153, 0.10)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.setLineDash([]);
        // Landing ring right at the projected point on the wide rail/plate
        ctx.beginPath();
        ctx.arc(aPt.sx, aPt.sy, 7.5, 0, Math.PI * 2);
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(aPt.sx, aPt.sy, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      const lTag = getShortLayerTag(lp.layer);
      const badge =
        lang === 'en'
          ? `⚡ ${lp.pinName} (${lTag}) · Click to route`
          : `⚡ ${lp.pinName} (${lTag}) · Tıkla & bağla`;
      ctx.font = 'bold 11px monospace';
      const tw = ctx.measureText(badge).width;
      const bw = tw + 12;
      const bx = Math.max(8, Math.min(width - bw - 8, aPt.sx + 12));
      const by = Math.max(8, Math.min(height - 26, aPt.sy - 24));
      ctx.fillStyle = 'rgba(2, 44, 34, 0.95)';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 21, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#a7f3d0';
      ctx.fillText(badge, bx + 6, by + 14);
      ctx.restore();
    }

    // Interactive Continue-Wire Hover Highlight (exact width W, flush centerline & orientation!)
    if (activeTool === 'wire' && !wireAnchor && hoverContinue && !hasPreStartPinLock) {
      const info = computeContinueFromBox(hoverContinue, hoverPoint, tech);
      const bx1 = Math.min(hoverContinue.x1, hoverContinue.x2);
      const bx2 = Math.max(hoverContinue.x1, hoverContinue.x2);
      const by1 = Math.min(hoverContinue.y1, hoverContinue.y2);
      const by2 = Math.max(hoverContinue.y1, hoverContinue.y2);
      const p1 = lambdaToScreen(bx1, by2);
      const p2 = lambdaToScreen(bx2, by1);
      const aPt = lambdaToScreen(info.anchor.x, info.anchor.y);

      ctx.save();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(p1.sx - 1, p1.sy - 1, p2.sx - p1.sx + 2, p2.sy - p1.sy + 2);
      ctx.setLineDash([]);

      // Glowing flush centerline anchor dot
      ctx.fillStyle = '#34d399';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(aPt.sx, aPt.sy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Compact Continue cursor badge (clamped cleanly inside viewport!)
      const badge =
        lang === 'en'
          ? `Click to continue ${info.layer.toUpperCase()} (W=${info.width}λ)`
          : `Devam et: ${info.layer.toUpperCase()} (W=${info.width}λ)`;
      ctx.font = 'bold 11px monospace';
      const tw = ctx.measureText(badge).width;
      const bw = tw + 12;
      const bx = Math.max(8, Math.min(width - bw - 8, aPt.sx + 10));
      const by = Math.max(8, Math.min(height - 26, aPt.sy - 24));
      ctx.fillStyle = 'rgba(2, 44, 34, 0.94)';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 20, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#a7f3d0';
      ctx.fillText(badge, bx + 6, by + 14);
      ctx.restore();
    }

    // Active Interactive Manhattan Wire Preview (with Magnetic Pin Auto-Via Ghost, Short Guard & Live Resistance!)
    if (activeTool === 'wire' && wireAnchor) {
      const isMagnetLock =
        activeWireMagnet.mode === 'connect' && activeWireMagnet.pin !== null;
      const isShortWarn =
        activeWireMagnet.mode === 'short_warn' && activeWireMagnet.pin !== null;
      const fallbackSnap = snapWireTargetPoint(hoverPoint);
      const wireEndPt = isMagnetLock ? activeWireMagnet.targetPt : fallbackSnap.snappedPt;
      const wireSnapBox = isMagnetLock ? null : fallbackSnap.targetBox;

      const previewSegs = buildManhattanWireBoxes(
        wireAnchor,
        wireEndPt,
        wireLayer,
        wireWidthLambda,
        wireBendMode,
        'wire-prev',
        wireStartFlush
      );
      const lDef = tech.layers[wireLayer];
      ctx.save();

      // Render starting auto-contact ghost if started on raw NDiff/PDiff pin
      for (const sv of wireStartViaBoxes) {
        const p1 = lambdaToScreen(sv.x1, sv.y2);
        const p2 = lambdaToScreen(sv.x2, sv.y1);
        const isCut = sv.layer === 'contact' || sv.layer.startsWith('via');
        ctx.fillStyle = isCut ? 'rgba(250, 204, 21, 0.65)' : (getLayerDefSafe(tech, sv.layer)?.color || '#38bdf8') + '77';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
      }

      for (const sb of previewSegs) {
        const p1 = lambdaToScreen(sb.x1, sb.y2);
        const p2 = lambdaToScreen(sb.x2, sb.y1);
        ctx.fillStyle = isShortWarn
          ? 'rgba(244, 63, 94, 0.55)'
          : (lDef?.color || '#38bdf8') + '88';
        ctx.strokeStyle = isShortWarn
          ? '#fda4af'
          : isMagnetLock
          ? activeWireMagnet.isRatsnestMatch
            ? '#fde047'
            : '#6ee7b7'
          : '#ffffff';
        ctx.lineWidth = 2;
        if (isMagnetLock) ctx.setLineDash([6, 3]);
        ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.setLineDash([]);
      }

      // Highlight the entire target metal conductor surface when landing anywhere on a wide rail/plate!
      if (isMagnetLock && activeWireMagnet.snappedTileRect) {
        const tr = activeWireMagnet.snappedTileRect;
        const p1 = lambdaToScreen(tr.x1, tr.y2);
        const p2 = lambdaToScreen(tr.x2, tr.y1);
        const hiStroke = activeWireMagnet.isRatsnestMatch ? '#facc15' : '#34d399';
        const hiFill = activeWireMagnet.isRatsnestMatch
          ? 'rgba(250, 204, 21, 0.14)'
          : 'rgba(52, 211, 153, 0.12)';
        ctx.fillStyle = hiFill;
        ctx.strokeStyle = hiStroke;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 3]);
        ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.setLineDash([]);
      }

      // Render Ghost Auto-Via / Contact Staircase right on the target pin when layers differ!
      if (isMagnetLock && activeWireMagnet.viaBoxes.length > 0) {
        for (const vb of activeWireMagnet.viaBoxes) {
          const p1 = lambdaToScreen(vb.x1, vb.y2);
          const p2 = lambdaToScreen(vb.x2, vb.y1);
          const isCut = vb.layer === 'contact' || vb.layer.startsWith('via');
          const vDef = getLayerDefSafe(tech, vb.layer);
          ctx.fillStyle = isCut
            ? 'rgba(250, 204, 21, 0.72)'
            : (vDef?.color || '#34d399') + '66';
          ctx.strokeStyle = isCut ? '#fef08a' : '#a7f3d0';
          ctx.lineWidth = isCut ? 1.8 : 1.4;
          ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
          ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
          if (isCut) {
            ctx.beginPath();
            ctx.moveTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy);
            ctx.moveTo(p2.sx, p1.sy);
            ctx.lineTo(p1.sx, p2.sy);
            ctx.stroke();
          }
        }
      }

      // Start & end markers
      const sPt = lambdaToScreen(wireAnchor.x, wireAnchor.y);
      const ePt = lambdaToScreen(wireEndPt.x, wireEndPt.y);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(sPt.sx, sPt.sy, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Target magnetic landing reticle when locked onto a wide metal conductor surface
      if (isMagnetLock && activeWireMagnet.snappedTileRect) {
        ctx.strokeStyle = activeWireMagnet.isRatsnestMatch ? '#facc15' : '#34d399';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(ePt.sx, ePt.sy, 8.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ePt.sx, ePt.sy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Target flush-snap ring when locked onto an existing same-layer shape
      if (wireSnapBox) {
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(ePt.sx, ePt.sy, 7, 0, Math.PI * 2);
        ctx.stroke();
      }

      const manhattanLen =
        Math.abs(wireEndPt.x - wireAnchor.x) + Math.abs(wireEndPt.y - wireAnchor.y);
      const lenUm = (manhattanLen * tech.lambdaUm).toFixed(2);
      const squares = manhattanLen / Math.max(1, wireWidthLambda);
      const rOhm = (squares * (lDef?.sheetResOhmPerSq || 0.1)).toFixed(2);
      const snapTxt = wireSnapBox ? ' • SNAP ✓' : '';

      let wireTag: string;
      let pillBg = 'rgba(15, 23, 42, 0.95)';
      let pillBorder = wireSnapBox ? '#34d399' : lDef?.borderColor || '#38bdf8';
      let pillText = wireSnapBox ? '#a7f3d0' : '#e0f2fe';

      if (isMagnetLock && activeWireMagnet.pin) {
        const p = activeWireMagnet.pin;
        const viaNote = activeWireMagnet.viaChain
          ? ` (${activeWireMagnet.viaChain})`
          : ` (${getShortLayerTag(p.layer)})`;
        const verb = activeWireMagnet.isRatsnestMatch
          ? lang === 'en'
            ? '★ LVS Connect'
            : '★ LVS Bağla'
          : lang === 'en'
          ? '⚡ Connect'
          : '⚡ Bağla';
        wireTag = `${verb}: ${p.pinName}${viaNote} • ${lang === 'en' ? 'Click / Tab' : 'Tık / Tab'}`;
        pillBg = activeWireMagnet.isRatsnestMatch
          ? 'rgba(66, 32, 6, 0.96)'
          : 'rgba(2, 44, 34, 0.96)';
        pillBorder = activeWireMagnet.isRatsnestMatch ? '#facc15' : '#34d399';
        pillText = activeWireMagnet.isRatsnestMatch ? '#fef08a' : '#a7f3d0';
      } else if (isShortWarn && activeWireMagnet.pin) {
        wireTag =
          lang === 'en'
            ? `⚠ SHORT: ${activeWireMagnet.sourceNetName || 'NET'} ↔ ${activeWireMagnet.conflictNetName || activeWireMagnet.pin.pinName} (Alt: override)`
            : `⚠ KISA DEVRE: ${activeWireMagnet.sourceNetName || 'AĞ'} ↔ ${activeWireMagnet.conflictNetName || activeWireMagnet.pin.pinName} (Alt: serbest)`;
        pillBg = 'rgba(76, 5, 25, 0.96)';
        pillBorder = '#f43f5e';
        pillText = '#fecdd3';
      } else {
        wireTag = `${wireLayer.toUpperCase()} W=${wireWidthLambda}λ • L=${manhattanLen}λ (${lenUm}µm) • R≈${rOhm}Ω${snapTxt} • [Space: Flip | PgUp/Dn: Via | Enter: Done]`;
      }

      ctx.font = 'bold 11.5px monospace';
      const tw = ctx.measureText(wireTag).width;
      const bw = tw + 12;
      const bx = Math.max(8, Math.min(width - bw - 8, ePt.sx + 12));
      const by = Math.max(8, Math.min(height - 28, ePt.sy - 26));
      ctx.fillStyle = pillBg;
      ctx.strokeStyle = pillBorder;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 22, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pillText;
      ctx.fillText(wireTag, bx + 6, by + 15);
      ctx.restore();
    }

    // Decided Magic Box overlay (white dashed Magic VLSI cursor box with corner handles)
    if (magicBox && !anchorPoint) {
      const x1 = Math.min(magicBox.x1, magicBox.x2);
      const y1 = Math.min(magicBox.y1, magicBox.y2);
      const x2 = Math.max(magicBox.x1, magicBox.x2);
      const y2 = Math.max(magicBox.y1, magicBox.y2);
      const p1 = lambdaToScreen(x1, y2);
      const p2 = lambdaToScreen(x2, y1);
      const sw = p2.sx - p1.sx;
      const sh = p2.sy - p1.sy;

      ctx.save();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(p1.sx, p1.sy, sw, sh);
      ctx.setLineDash([]);

      // Draw lower-left (x1,y1) and upper-right (x2,y2) corner ticks like Magic VLSI
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(p1.sx - 3, p2.sy - 3, 6, 6);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(p2.sx - 3, p1.sy - 3, 6, 6);

      const dW = x2 - x1;
      const dH = y2 - y1;
      const boxBadge = `Box: ${dW}λ × ${dH}λ`;
      ctx.font = 'bold 11px monospace';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(p1.sx, p1.sy - 18, ctx.measureText(boxBadge).width + 10, 16);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(boxBadge, p1.sx + 5, p1.sy - 6);
      ctx.restore();
    }

    // Active Hands-Free Box Preview (after Left-Click anchor, before Right-Click decision)
    if (anchorPoint) {
      const x1 = Math.min(anchorPoint.x, hoverPoint.x);
      const y1 = Math.min(anchorPoint.y, hoverPoint.y);
      const x2 = Math.max(anchorPoint.x, hoverPoint.x);
      const y2 = Math.max(anchorPoint.y, hoverPoint.y);
      const dW = x2 - x1;
      const dH = y2 - y1;

      const p1 = lambdaToScreen(x1, y2);
      const p2 = lambdaToScreen(x2, y1);
      const sw = p2.sx - p1.sx;
      const sh = p2.sy - p1.sy;

      const anchorScreen = lambdaToScreen(anchorPoint.x, anchorPoint.y);

      ctx.save();
      // Highlight the Left-Clicked anchor point
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(anchorScreen.sx, anchorScreen.sy, 5, 0, Math.PI * 2);
      ctx.fill();

      if (activeTool === 'draw') {
        const lDef = getLayerDefSafe(tech, activeLayer);
        ctx.fillStyle = lDef.color + '66';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.fillRect(p1.sx, p1.sy, sw, sh);
        ctx.strokeRect(p1.sx, p1.sy, sw, sh);
      } else if (activeTool === 'erase') {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.fillRect(p1.sx, p1.sy, sw, sh);
        ctx.strokeRect(p1.sx, p1.sy, sw, sh);
      } else if (activeTool === 'select') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.15)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.fillRect(p1.sx, p1.sy, sw, sh);
        ctx.strokeRect(p1.sx, p1.sy, sw, sh);
      }

      const wUm = (dW * tech.lambdaUm).toFixed(2);
      const hUm = (dH * tech.lambdaUm).toFixed(2);
      const hint =
        lang === 'en'
          ? 'Left-Click: Finish • Right-Click: Cancel'
          : 'Sol-Tık: Bitir • Sağ-Tık: İptal';
      const dimLabel = `${dW}λ × ${dH}λ (${wUm}µm × ${hUm}µm) • [${hint}]`;
      ctx.font = 'bold 12px monospace';
      const tw = ctx.measureText(dimLabel).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.roundRect(p2.sx + 8, p2.sy - 28, tw + 14, 24, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(dimLabel, p2.sx + 15, p2.sy - 12);
      ctx.restore();
    }

    // Hierarchical Instance Frames (Expanded subtle outline / BBox architectural block + selection glow!)
    if (instances.length > 0) {
      ctx.save();
      for (const inst of instances) {
        const master = cellLibrary[inst.cellId];
        if (!master) continue;
        const ib = computeInstanceBounds(inst, cellLibrary);
        if (!ib) continue;
        const isSelInst = selectedInstanceIds.includes(inst.id);
        const p1 = lambdaToScreen(ib.x1, ib.y2);
        const p2 = lambdaToScreen(ib.x2, ib.y1);
        const sw = p2.sx - p1.sx;
        const sh = p2.sy - p1.sy;
        const cols = Math.max(1, inst.cols ?? 1);
        const rows = Math.max(1, inst.rows ?? 1);
        const isArray = cols > 1 || rows > 1;
        const tag = `${inst.name} : ${master.name}${isArray ? ` [${cols}×${rows}]` : ''}`;

        if (hierarchyDisplayMode === 'bbox') {
          // Hierarchy Ctrl+F Bounding Box Mode: sleek architectural block per tile + edge port ticks!
          const localB = computeCellLocalBounds(master, cellLibrary);
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const t = buildInstanceTransform(inst, c, r);
              const tb = transformRect(localB, t);
              const tp1 = lambdaToScreen(tb.x1, tb.y2);
              const tp2 = lambdaToScreen(tb.x2, tb.y1);
              ctx.fillStyle = isSelInst
                ? 'rgba(6, 182, 212, 0.28)'
                : 'rgba(14, 116, 144, 0.22)';
              ctx.strokeStyle = isSelInst ? '#22d3ee' : '#38bdf8';
              ctx.lineWidth = isSelInst ? 2.4 : 1.4;
              ctx.fillRect(tp1.sx, tp1.sy, tp2.sx - tp1.sx, tp2.sy - tp1.sy);
              ctx.strokeRect(tp1.sx, tp1.sy, tp2.sx - tp1.sx, tp2.sy - tp1.sy);

              // Show master cell port pins on the BBox!
              if (zoom >= 6) {
                for (const ml of master.labels) {
                  const ptW = transformPoint(ml.x, ml.y, t);
                  const ps = lambdaToScreen(ptW.x, ptW.y);
                  ctx.fillStyle = '#fbbf24';
                  ctx.beginPath();
                  ctx.arc(ps.sx, ps.sy, 2.6, 0, Math.PI * 2);
                  ctx.fill();
                  if (zoom >= 10) {
                    ctx.font = 'bold 9px monospace';
                    ctx.fillStyle = '#fef08a';
                    ctx.fillText(ml.text, ps.sx + 4, ps.sy + 3);
                  }
                }
              }
            }
          }
          // Centered bold cell title
          ctx.font = 'bold 11.5px monospace';
          const tw = ctx.measureText(tag).width;
          const cx = p1.sx + sw / 2;
          const cy = p1.sy + sh / 2;
          ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
          ctx.strokeStyle = isSelInst ? '#22d3ee' : '#0284c7';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(cx - tw / 2 - 6, cy - 10, tw + 12, 20, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#cffafe';
          ctx.fillText(tag, cx - tw / 2, cy + 4);
        } else {
          // Hierarchy Shift+F Expanded Mode: crisp subtle cyan dashed instance outline + corner badge
          ctx.strokeStyle = isSelInst ? '#22d3ee' : 'rgba(56, 189, 248, 0.55)';
          ctx.lineWidth = isSelInst ? 2.5 : 1.2;
          ctx.setLineDash(isSelInst ? [] : [5, 4]);
          ctx.strokeRect(p1.sx, p1.sy, sw, sh);
          ctx.setLineDash([]);

          if (isSelInst || zoom >= 7) {
            ctx.font = 'bold 9.5px monospace';
            const tw = ctx.measureText(tag).width;
            ctx.fillStyle = isSelInst ? 'rgba(8, 145, 178, 0.95)' : 'rgba(2, 6, 23, 0.82)';
            ctx.strokeStyle = isSelInst ? '#67e8f9' : 'rgba(56, 189, 248, 0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(p1.sx + 2, p1.sy - 16, tw + 8, 15, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = isSelInst ? '#ffffff' : '#7dd3fc';
            ctx.fillText(tag, p1.sx + 6, p1.sy - 5);
          }
        }
      }
      ctx.restore();
    }

    // Ultra-Fast 120 FPS Ghost Wireframe Preview when dragging large multi-unit blocks (>40 items)
    if (dragPreviewDelta && (dragPreviewDelta.dx !== 0 || dragPreviewDelta.dy !== 0)) {
      const { dx, dy } = dragPreviewDelta;
      const moveBoxSet =
        dragMoveTargetRef.current.boxIds.size > 0
          ? dragMoveTargetRef.current.boxIds
          : new Set(selectedBoxIds);
      const moveInstSet =
        dragMoveTargetRef.current.instIds.size > 0
          ? dragMoveTargetRef.current.instIds
          : new Set(selectedInstanceIds);

      let gx1 = Infinity;
      let gy1 = Infinity;
      let gx2 = -Infinity;
      let gy2 = -Infinity;

      ctx.save();
      // Draw shifted translucent outlines of every moved cell instance
      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 1.2;
      for (const inst of instances) {
        if (!moveInstSet.has(inst.id)) continue;
        const ib = computeInstanceBounds(inst, cellLibrary);
        if (!ib) continue;
        const sx1 = ib.x1 + dx;
        const sy1 = ib.y1 + dy;
        const sx2 = ib.x2 + dx;
        const sy2 = ib.y2 + dy;
        gx1 = Math.min(gx1, sx1);
        gy1 = Math.min(gy1, sy1);
        gx2 = Math.max(gx2, sx2);
        gy2 = Math.max(gy2, sy2);
        const p1 = lambdaToScreen(sx1, sy2);
        const p2 = lambdaToScreen(sx2, sy1);
        ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
      }

      for (const b of boxes) {
        if (!moveBoxSet.has(b.id)) continue;
        const bx1 = Math.min(b.x1, b.x2) + dx;
        const by1 = Math.min(b.y1, b.y2) + dy;
        const bx2 = Math.max(b.x1, b.x2) + dx;
        const by2 = Math.max(b.y1, b.y2) + dy;
        gx1 = Math.min(gx1, bx1);
        gy1 = Math.min(gy1, by1);
        gx2 = Math.max(gx2, bx2);
        gy2 = Math.max(gy2, by2);
      }

      if (Number.isFinite(gx1)) {
        const gp1 = lambdaToScreen(gx1, gy2);
        const gp2 = lambdaToScreen(gx2, gy1);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.fillRect(gp1.sx, gp1.sy, gp2.sx - gp1.sx, gp2.sy - gp1.sy);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([8, 4]);
        ctx.strokeRect(gp1.sx, gp1.sy, gp2.sx - gp1.sx, gp2.sy - gp1.sy);
        ctx.setLineDash([]);

        const signX = dx >= 0 ? `+${dx}` : `${dx}`;
        const signY = dy >= 0 ? `+${dy}` : `${dy}`;
        const badge =
          lang === 'en'
            ? `Move ${moveInstSet.size > 0 ? `${moveInstSet.size} cells + ` : ''}${moveBoxSet.size} shapes (ΔX=${signX}λ, ΔY=${signY}λ)`
            : `Taşı: ${moveInstSet.size > 0 ? `${moveInstSet.size} hücre + ` : ''}${moveBoxSet.size} kutu (ΔX=${signX}λ, ΔY=${signY}λ)`;
        ctx.font = 'bold 11px monospace';
        const tw = ctx.measureText(badge).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(gp1.sx, gp1.sy - 26, tw + 14, 21, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.fillText(badge, gp1.sx + 7, gp1.sy - 11);
      }
      ctx.restore();
    }

    // Physical Sign-Off Canvas Heatmap Overlays (Latch-Up Tap-Distance OR CMP Metal Density!)
    if (signoffReport && signoffHeatmapMode === 'density') {
      ctx.save();
      const m1Tiles = signoffReport.densityTiles.filter((t) => t.layer === 'metal1');
      const tilesToShow = m1Tiles.length > 0 ? m1Tiles : signoffReport.densityTiles;
      for (const tile of tilesToShow) {
        const rt = worldRectToLocal(tile);
        const p1 = lambdaToScreen(rt.x1, rt.y2);
        const p2 = lambdaToScreen(rt.x2, rt.y1);
        const sw = p2.sx - p1.sx;
        const sh = p2.sy - p1.sy;
        const col =
          tile.status === 'ok'
            ? 'rgba(16, 185, 129, 0.16)'
            : tile.status === 'low'
            ? 'rgba(245, 158, 11, 0.22)'
            : 'rgba(244, 63, 94, 0.28)';
        const stroke =
          tile.status === 'ok' ? '#10b981' : tile.status === 'low' ? '#f59e0b' : '#f43f5e';
        ctx.fillStyle = col;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.fillRect(p1.sx, p1.sy, sw, sh);
        ctx.strokeRect(p1.sx, p1.sy, sw, sh);
        if (sw >= 28 && sh >= 18) {
          ctx.font = 'bold 10px monospace';
          ctx.fillStyle = stroke;
          ctx.fillText(`${tile.densityPct.toFixed(0)}%`, p1.sx + 4, p1.sy + 13);
        }
      }
      ctx.restore();
    } else if (signoffReport && signoffHeatmapMode === 'latchup') {
      ctx.save();
      for (const lm of signoffReport.latchupMetrics) {
        const lb = worldRectToLocal(lm.bbox);
        const mcx = (lb.x1 + lb.x2) / 2;
        const mcy = (lb.y1 + lb.y2) / 2;
        const mp = lambdaToScreen(mcx, mcy);
        const col =
          lm.status === 'pass' ? '#34d399' : lm.status === 'warn' ? '#fbbf24' : '#fb7185';
        ctx.fillStyle = col + '33';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mp.sx, mp.sy, Math.max(10, zoom * 1.6), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (lm.nearestTapPt) {
          const lt = worldPtToLocal(lm.nearestTapPt.x, lm.nearestTapPt.y);
          const tp = lambdaToScreen(lt.x, lt.y);
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(mp.sx, mp.sy);
          ctx.lineTo(tp.sx, tp.sy);
          ctx.stroke();
          ctx.setLineDash([]);
          const mx = (mp.sx + tp.sx) / 2;
          const my = (mp.sy + tp.sy) / 2;
          ctx.font = 'bold 9.5px monospace';
          const lbl = `${lm.distanceUm.toFixed(2)}µm`;
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
          ctx.fillRect(mx - tw / 2 - 3, my - 7, tw + 6, 13);
          ctx.fillStyle = col;
          ctx.fillText(lbl, mx - tw / 2, my + 3);
        }
      }
      ctx.restore();
    }

    // Live DRC Spacing Halo (shows minSpacing keep-out around nearby same-layer shapes!)
    if (
      showDrcHalo &&
      (activeTool === 'draw' || activeTool === 'wire') &&
      zoom >= 7
    ) {
      const targetLayer = activeTool === 'wire' ? wireLayer : activeLayer;
      const minSp = tech.layers[targetLayer]?.minSpacingLambda ?? 0;
      if (minSp > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.48)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        const searchR = 16;
        for (const b of boxes) {
          if (b.layer !== targetLayer || !visibleLayers[b.layer]) continue;
          const bx1 = Math.min(b.x1, b.x2);
          const bx2 = Math.max(b.x1, b.x2);
          const by1 = Math.min(b.y1, b.y2);
          const by2 = Math.max(b.y1, b.y2);
          if (
            hoverPoint.x < bx1 - searchR ||
            hoverPoint.x > bx2 + searchR ||
            hoverPoint.y < by1 - searchR ||
            hoverPoint.y > by2 + searchR
          ) {
            continue;
          }
          const hp1 = lambdaToScreen(bx1 - minSp, by2 + minSp);
          const hp2 = lambdaToScreen(bx2 + minSp, by1 - minSp);
          ctx.strokeRect(hp1.sx, hp1.sy, hp2.sx - hp1.sx, hp2.sy - hp1.sy);
        }
        ctx.restore();
      }
    }

    // Persistent Multi-Rulers (K to place, Shift+K to clear all)
    if (persistentRulers.length > 0) {
      ctx.save();
      for (const pr of persistentRulers) {
        const p1 = lambdaToScreen(pr.x1, pr.y1);
        const p2 = lambdaToScreen(pr.x2, pr.y2);
        const dx = Math.abs(pr.x2 - pr.x1);
        const dy = Math.abs(pr.y2 - pr.y1);
        const dist = Number(Math.hypot(dx, dy).toFixed(2));
        const distUm = Number((dist * tech.lambdaUm).toFixed(3));
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
        for (const ep of [p1, p2]) {
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(ep.sx, ep.sy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        const midX = (p1.sx + p2.sx) / 2;
        const midY = (p1.sy + p2.sy) / 2;
        const rText =
          dx === 0
            ? `${dy}λ (${(dy * tech.lambdaUm).toFixed(2)}µm)`
            : dy === 0
            ? `${dx}λ (${(dx * tech.lambdaUm).toFixed(2)}µm)`
            : `${dx}×${dy}λ (${distUm}µm)`;
        ctx.font = 'bold 10.5px monospace';
        const tw = ctx.measureText(rText).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(midX - tw / 2 - 4, midY - 9, tw + 8, 17, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.fillText(rText, midX - tw / 2, midY + 3);
      }
      ctx.restore();
    }

    // Interactive 2D Silicon Cross-Section Cut Line (A ── B) with draggable handles!
    if (crossSectionCut) {
      const ca = worldPtToLocal(crossSectionCut.x1, crossSectionCut.y1);
      const cb = worldPtToLocal(crossSectionCut.x2, crossSectionCut.y2);
      const pa = lambdaToScreen(ca.x, ca.y);
      const pb = lambdaToScreen(cb.x, cb.y);
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.stroke();

      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const [ptS, lbl] of [
        [pa, 'A'],
        [pb, 'B'],
      ] as const) {
        ctx.fillStyle = '#0891b2';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ptS.sx, ptS.sy, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = 'bold 10.5px monospace';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(lbl, ptS.sx - 3.5, ptS.sy + 3.5);
      }
      ctx.restore();
    }

    // Live Interactive Via Array Placement Ghost Preview (Interactive "O" Mode!)
    if (viaArrayMode) {
      const preview = buildMultiViaArrayAtPoint(hoverPoint, boxes, visibleLayers, tech);
      const curS = lambdaToScreen(hoverPoint.x, hoverPoint.y);
      ctx.save();
      if (preview && preview.cuts.length > 0) {
        const lDef = tech.layers[preview.viaLayer];
        for (const c of preview.cuts) {
          const p1 = lambdaToScreen(c.x1, c.y2);
          const p2 = lambdaToScreen(c.x2, c.y1);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.55)';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
          ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
          // Classic X mark inside via cut
          ctx.strokeStyle = lDef?.borderColor || '#fde047';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.moveTo(p2.sx, p1.sy);
          ctx.lineTo(p1.sx, p2.sy);
          ctx.stroke();
        }
        const tag =
          lang === 'en'
            ? `Click to stamp ${preview.cols}×${preview.rows} ${preview.viaLayer.toUpperCase()} (${preview.cuts.length} cuts)`
            : `Tıkla: ${preview.cols}×${preview.rows} ${preview.viaLayer.toUpperCase()} (${preview.cuts.length} kesik)`;
        ctx.font = 'bold 11.5px monospace';
        const tw = ctx.measureText(tag).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(curS.sx + 12, curS.sy - 26, tw + 12, 22, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.fillText(tag, curS.sx + 18, curS.sy - 11);
      } else {
        const hint =
          lang === 'en'
            ? 'Via Array Mode: Hover over a Metal/Poly/Diff overlap (≥ 4×4λ)'
            : 'Via Dizisi Modu: Metal/Poly/Difüzyon kesişimine (≥ 4×4λ) gelin';
        ctx.font = 'bold 11px monospace';
        const tw = ctx.measureText(hint).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.strokeStyle = '#818cf8';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(curS.sx + 12, curS.sy - 24, tw + 12, 20, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#c7d2fe';
        ctx.fillText(hint, curS.sx + 18, curS.sy - 10);
      }
      ctx.restore();
    }

    if (rulerRect) {
      const p1 = lambdaToScreen(rulerRect.x1, rulerRect.y1);
      const p2 = lambdaToScreen(rulerRect.x2, rulerRect.y2);
      const dx = Math.abs(rulerRect.x2 - rulerRect.x1);
      const dy = Math.abs(rulerRect.y2 - rulerRect.y1);
      const dist = Number(Math.hypot(dx, dy).toFixed(2));
      const distUm = Number((dist * tech.lambdaUm).toFixed(3));

      ctx.save();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();

      const midX = (p1.sx + p2.sx) / 2;
      const midY = (p1.sy + p2.sy) / 2;
      const rText = `ΔX=${dx}λ, ΔY=${dy}λ | L=${dist}λ (${distUm}µm)`;
      ctx.font = 'bold 12px monospace';
      const tw = ctx.measureText(rText).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.strokeStyle = '#fde047';
      ctx.beginPath();
      ctx.roundRect(midX - tw / 2 - 6, midY - 14, tw + 12, 24, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.fillText(rText, midX - tw / 2, midY + 2);
      ctx.restore();
    }

    // Draw Interactive Subcircuit Ghost Preview (when placing a cell from the library or imported .mag/.json)
    let activeGuides = smartGuides;
    if (placingCell) {
      const ghost = buildSubcircuitInstanceAt(
        placingCell,
        hoverPoint.x,
        hoverPoint.y,
        placeTransform,
        boxes,
        {
          asGroup: placingOptions.asGroup,
          labelMode: placingOptions.labelMode,
          isPreview: true,
        }
      );

      // Compute live smart alignment guides & Pin Quick-Stitch preview for the ghost cell!
      const combinedForGuides = [...boxes, ...ghost.boxes];
      const ghostIds = ghost.boxes.map((b) => b.id);
      activeGuides = computeSmartGuides(combinedForGuides, ghostIds, visibleLayers);
      let ghostPinAssist: PlacementPinAssistResult | null = null;
      if (smartPinAssist && !altBypassHeld && ghost.labels.length > 0 && smartPins.length > 0) {
        const ghostPins = buildGhostCellSmartPins(ghost.labels, 'placing-ghost');
        ghostPinAssist = computePlacementPinAssists({
          movingPins: ghostPins,
          stationaryPins: smartPins,
          existingBoxes: boxes,
          tech,
          nets,
          worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
        });
        if (ghostPinAssist.alignmentGuides.length > 0) {
          activeGuides = [...activeGuides, ...ghostPinAssist.alignmentGuides];
        }
      }

      ctx.save();
      ctx.globalAlpha = 0.65;
      for (const gb of ghost.boxes) {
        const lDef = getLayerDefSafe(tech, gb.layer);
        const p1 = lambdaToScreen(gb.x1, gb.y2);
        const p2 = lambdaToScreen(gb.x2, gb.y1);
        ctx.fillStyle = lDef?.color || '#38bdf8';
        ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
      }

      // Live dashed emerald stitch bridges for nearby compatible ports BEFORE dropping!
      if (ghostPinAssist && ghostPinAssist.pairs.length > 0) {
        ctx.globalAlpha = 0.92;
        for (const pair of ghostPinAssist.pairs) {
          for (const sb of [...pair.wireBoxes, ...pair.viaBoxes]) {
            const p1 = lambdaToScreen(sb.x1, sb.y2);
            const p2 = lambdaToScreen(sb.x2, sb.y1);
            const isCut = sb.layer === 'contact' || sb.layer.startsWith('via');
            ctx.fillStyle = isCut ? 'rgba(250, 204, 21, 0.7)' : 'rgba(52, 211, 153, 0.42)';
            ctx.strokeStyle = isCut ? '#fef08a' : '#34d399';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([4, 3]);
            ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
            ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
            ctx.setLineDash([]);
          }
        }
      }

      // Outer ghost bounding box & label
      const gBounds = computeBoxesBounds(ghost.boxes);
      if (gBounds) {
        const p1 = lambdaToScreen(gBounds.x1, gBounds.y2);
        const p2 = lambdaToScreen(gBounds.x2, gBounds.y1);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = ghostPinAssist && ghostPinAssist.pairs.length > 0 ? '#34d399' : '#22d3ee';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(
          p1.sx - 2,
          p1.sy - 2,
          p2.sx - p1.sx + 4,
          p2.sy - p1.sy + 4
        );
        ctx.setLineDash([]);

        const stitchHint =
          ghostPinAssist && ghostPinAssist.pairs.length > 0
            ? ` • ⚡ ${lang === 'en' ? ghostPinAssist.summaryEn : ghostPinAssist.summaryTr}`
            : '';
        const gTag = `${ghost.instanceName} (${ghost.widthLambda}λ×${ghost.heightLambda}λ) @ (${hoverPoint.x}λ, ${hoverPoint.y}λ)${stitchHint}`;
        ctx.font = 'bold 11.5px monospace';
        const tw = ctx.measureText(gTag).width;
        ctx.fillStyle =
          ghostPinAssist && ghostPinAssist.pairs.length > 0
            ? 'rgba(2, 44, 34, 0.95)'
            : 'rgba(8, 47, 73, 0.95)';
        ctx.strokeStyle =
          ghostPinAssist && ghostPinAssist.pairs.length > 0 ? '#34d399' : '#22d3ee';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(p1.sx - 2, p1.sy - 24, tw + 12, 19, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle =
          ghostPinAssist && ghostPinAssist.pairs.length > 0 ? '#a7f3d0' : '#a5f3fc';
        ctx.fillText(gTag, p1.sx + 4, p1.sy - 11);
      }

      // Ghost labels
      ctx.globalAlpha = 0.85;
      ctx.font = 'bold 10.5px monospace';
      for (const gl of ghost.labels) {
        const lp = lambdaToScreen(gl.x, gl.y);
        ctx.fillStyle = '#e0f2fe';
        ctx.fillText(gl.text, lp.sx + 4, lp.sy + 3);
      }
      ctx.restore();
    }

    // Live Drag-Move Pin Alignment & Preview Stitch Bridges (while dragging an existing Subcell/PCell!)
    if (
      smartPinAssist &&
      !altBypassHeld &&
      !placingCell &&
      moveStartLambda &&
      dragPreviewDelta &&
      (dragPreviewDelta.dx !== 0 || dragPreviewDelta.dy !== 0) &&
      smartPins.length > 0
    ) {
      const { dx, dy } = dragPreviewDelta;
      const moveBoxSet =
        dragMoveTargetRef.current.boxIds.size > 0
          ? dragMoveTargetRef.current.boxIds
          : new Set(selectedBoxIds);
      const moveInstSet =
        dragMoveTargetRef.current.instIds.size > 0
          ? dragMoveTargetRef.current.instIds
          : new Set(selectedInstanceIds);
      const movedGroupIds = new Set<string>();
      for (const b of moveInitialBoxes) {
        if (moveBoxSet.has(b.id) && b.groupId) movedGroupIds.add(b.groupId);
      }
      const isMovingPin = (p: SmartPin): boolean => {
        if (p.ownerId && (moveInstSet.has(p.ownerId) || movedGroupIds.has(p.ownerId))) {
          return true;
        }
        return moveInitialLabels.some(
          (l) =>
            moveAssocLabelIds.has(l.id) &&
            Math.abs(l.x - p.x) <= 1 &&
            Math.abs(l.y - p.y) <= 1
        );
      };
      const movedPins = smartPins
        .filter(isMovingPin)
        .map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
      const stationaryPins = smartPins.filter((p) => !isMovingPin(p));
      if (movedPins.length > 0 && stationaryPins.length > 0) {
        const dragAssist = computePlacementPinAssists({
          movingPins: movedPins,
          stationaryPins,
          existingBoxes: boxes,
          tech,
          nets,
          worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
        });
        if (dragAssist.alignmentGuides.length > 0) {
          activeGuides = [...activeGuides, ...dragAssist.alignmentGuides];
        }
        if (dragAssist.allStitchBoxes.length > 0) {
          ctx.save();
          for (const sb of dragAssist.allStitchBoxes) {
            const p1 = lambdaToScreen(sb.x1, sb.y2);
            const p2 = lambdaToScreen(sb.x2, sb.y1);
            const isCut = sb.layer === 'contact' || sb.layer.startsWith('via');
            ctx.fillStyle = isCut ? 'rgba(250, 204, 21, 0.72)' : 'rgba(52, 211, 153, 0.44)';
            ctx.strokeStyle = isCut ? '#fef08a' : '#34d399';
            ctx.lineWidth = 1.8;
            ctx.setLineDash([4, 3]);
            ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
            ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
            ctx.setLineDash([]);
          }
          ctx.restore();
        }
      }
    }

    // Live Ghost Preview of Pending Quick-Stitch (after dropping a PCell/Subcell near compatible ports!)
    if (pendingDropStitch && pendingDropStitch.allStitchBoxes.length > 0 && !placingCell) {
      ctx.save();
      for (const sb of pendingDropStitch.allStitchBoxes) {
        const p1 = lambdaToScreen(sb.x1, sb.y2);
        const p2 = lambdaToScreen(sb.x2, sb.y1);
        const isCut = sb.layer === 'contact' || sb.layer.startsWith('via');
        ctx.fillStyle = isCut ? 'rgba(250, 204, 21, 0.72)' : 'rgba(52, 211, 153, 0.48)';
        ctx.strokeStyle = isCut ? '#fef08a' : '#34d399';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.fillRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.strokeRect(p1.sx, p1.sy, p2.sx - p1.sx, p2.sy - p1.sy);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // Draw Smart Alignment Guides (cyan for aligned edges, fuchsia for aligned centers)
    if (activeGuides.length > 0) {
      ctx.save();
      for (const g of activeGuides) {
        ctx.strokeStyle = g.kind === 'center' ? '#e879f9' : '#22d3ee';
        ctx.lineWidth = 1.4;
        ctx.setLineDash(g.kind === 'center' ? [3, 3] : [6, 3]);
        ctx.beginPath();
        if (g.axis === 'x') {
          const pA = lambdaToScreen(g.coord, g.spanStart);
          const pB = lambdaToScreen(g.coord, g.spanEnd);
          ctx.moveTo(pA.sx, pA.sy);
          ctx.lineTo(pB.sx, pB.sy);
        } else {
          const pA = lambdaToScreen(g.spanStart, g.coord);
          const pB = lambdaToScreen(g.spanEnd, g.coord);
          ctx.moveTo(pA.sx, pA.sy);
          ctx.lineTo(pB.sx, pB.sy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Da Vinci Codex Folio Double-Border, Compass Rose, Wax Seal & Leonardo Mirror-Script Stamp
    if (daVinciMode) {
      drawDaVinciFolioFrameAndStamp(
        ctx,
        width,
        height,
        cellName,
        tech.name,
        mosfets.length,
        nets.length,
        isCompactMobile,
        lang,
        daVinciLabName,
        daVinciSubtitle
      );
    } else if (isNeonGrid) {
      drawNeonGridFrameHud(
        ctx,
        width,
        height,
        cellName,
        mosfets.length,
        nets.length,
        isCompactMobile
      );
    }
  }, [
    lang,
    boxes,
    labels,
    tech,
    activeLayer,
    visibleLayers,
    activeTool,
    mosfets,
    passives,
    nets,
    drcViolations,
    highlightedNetId,
    highlightedNetUnion,
    highlightedMosfetId,
    highlightedDrcId,
    showTransistorOverlay,
    shannonMode,
    daVinciMode,
    neonGridMode,
    stormMode,
    daVinciLabName,
    daVinciSubtitle,
    showDcOpOverlay,
    dcOpOverlay,
    analogSenseMode,
    analogSenseReport,
    spiceReplayFrame,
    spiceReplaySummary,
    spiceReplayOptions,
    siliconFlowNetwork,
    isAcSmallSignalFlow,
    cellName,
    isCompactMobile,
    simResult,
    simInputMap,
    shannonInputNets,
    shannonNetGeometries,
    shannonTick,
    shannonHoverTarget,
    showDrcOverlay,
    showGridNumbers,
    canvasColors,
    magicBox,
    placingCell,
    placingOptions,
    placeTransform,
    smartGuides,
    pan,
    zoom,
    anchorPoint,
    wireAnchor,
    wireStartFlush,
    wireStartViaBoxes,
    wireLayer,
    wireWidthLambda,
    wireBendMode,
    wireAutoPick,
    smartPinAssist,
    altBypassHeld,
    smartPins,
    activeWireMagnet,
    pendingDropStitch,
    buildGhostCellSmartPins,
    findContinuableBoxAt,
    snapWireTargetPoint,
    flylines,
    showFlylines,
    highlightedFlylineId,
    selectedLabelIds,
    viaArrayMode,
    hoverPoint,
    selectedBoxIds,
    hoveredResizeHandle,
    activeResizeHandle,
    hoveredStretchEdge,
    activeStretchEdge,
    getMultiSelectionBounds,
    getMultiStretchHandles,
    rulerRect,
    persistentRulers,
    instances,
    cellLibrary,
    dimmedContextBoxes,
    hierarchyDisplayMode,
    selectedInstanceId,
    selectedInstanceIds,
    selectedGroupIds,
    dragPreviewDelta,
    signoffReport,
    signoffHeatmapMode,
    crossSectionCut,
    showDrcHalo,
    editInvTransform,
    worldRectToLocal,
    worldPtToLocal,
    canvasSize,
    lambdaToScreen,
    getResizeHandlesForBox,
    createHatchPattern,
    layerRenderCache,
    instanceRenderCache,
    groupBoundsCache,
    boxByIdMap,
    selectedBoxIdSet,
    selectedInstIdSet,
    activeLodTier,
  ]);

  const findShannonTargetAtClient = (
    clientX: number,
    clientY: number
  ): { kind: 'port' | 'mosfet'; id: string; netName: string } | null => {
    if (!shannonMode || !onToggleSimInput || shannonInputNets.length === 0 || placingCell) {
      return null;
    }
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    // 1) Check Input Port Toggle Pills first (drawn on top of switches)
    for (let i = labels.length - 1; i >= 0; i--) {
      const lbl = labels[i];
      if (!shannonInputNets.includes(lbl.text)) continue;
      const lp = lambdaToScreen(lbl.x, lbl.y);
      const estW = Math.max(64, (lbl.text.length + 4) * 7.6 + 34);
      if (mx >= lp.sx + 2 && mx <= lp.sx + 10 + estW && my >= lp.sy - 14 && my <= lp.sy + 14) {
        return { kind: 'port', id: lbl.id, netName: lbl.text };
      }
    }

    // 2) Check MOSFET Relay Switches whose gate is a toggleable input (pick closest if adjacent)
    let bestMos: { kind: 'mosfet'; id: string; netName: string; dist: number } | null = null;
    for (const m of mosfets) {
      if (!shannonInputNets.includes(m.gateNet)) continue;
      const ch = worldRectToLocal(m.channelBbox);
      const p1 = lambdaToScreen(ch.x1, ch.y2);
      const p2 = lambdaToScreen(ch.x2, ch.y1);
      const cx = (p1.sx + p2.sx) / 2;
      const cy = (p1.sy + p2.sy) / 2;
      const dx = Math.abs(mx - cx);
      const dy = Math.abs(my - cy);
      if (dx <= 44 && dy <= 34) {
        const dist = dx * dx + dy * dy;
        if (!bestMos || dist < bestMos.dist) {
          bestMos = { kind: 'mosfet', id: m.id, netName: m.gateNet, dist };
        }
      }
    }
    if (bestMos) {
      return { kind: bestMos.kind, id: bestMos.id, netName: bestMos.netName };
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Middle click or Alt+Left click -> Pan camera
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setIsPanning(true);
      setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      return;
    }

    const pt = screenToLambda(e.clientX, e.clientY, true);
    const rawPt = screenToLambda(e.clientX, e.clientY, false);
    setHoverPoint(pt);

    // RIGHT CLICK (button === 2): Cancel placement, current drawing, wire run, ruler, or selection
    if (e.button === 2) {
      e.preventDefault();
      if (viaArrayMode) {
        setViaArrayMode(false);
        return;
      }
      if (placingCell) {
        onCancelPlaceCell();
        return;
      }
      setAnchorPoint(null);
      setWireAnchor(null);
      setMouseDownPoint(null);
      setRulerRect(null);
      setActiveResizeHandle(null);
      setSelectedBoxIds([]);
      syncSelectedInstances([]);
      setSelectedLabelIds([]);
      setDraggingLabelId(null);
      setOverlappingBoxIds([]);
      setSmartGuides([]);
      setShowArrayPopover(false);
      onMagicBoxChange(null);
      return;
    }

    if (e.button !== 0) return;

    // LEFT CLICK (button === 0)
    // -1. Interactive Via Array Placement Mode: click any overlap to stamp maximum DRC-clean via array!
    if (viaArrayMode) {
      const res = buildMultiViaArrayAtPoint(pt, boxes, visibleLayers, tech);
      if (res && res.cuts.length > 0) {
        onCommitBoxesMove(boxes, [...boxes, ...res.cuts]);
        showToast(
          lang === 'en'
            ? `Stamped ${res.cols}×${res.rows} ${res.viaLayer.toUpperCase()} array (${res.cuts.length} cuts) — Click another overlap or Esc to exit`
            : `${res.cols}×${res.rows} ${res.viaLayer.toUpperCase()} dizisi eklendi (${res.cuts.length} kesik) — Devam edin veya Esc ile çıkın`
        );
      } else {
        showToast(
          lang === 'en'
            ? 'No ≥ 4×4λ adjacent-layer overlap here (e.g. Metal1 ∩ Metal2 or Poly/Diff ∩ Metal1)'
            : 'Burada ≥ 4×4λ komşu katman kesişimi yok (örn. Metal1 ∩ Metal2 veya Poly/Diff ∩ Metal1)'
        );
      }
      return;
    }

    // 0. If placing a subcircuit from the Cell Library / Import, stamp it at pt!
    if (placingCell) {
      const ghostForStitch =
        smartPinAssist && !altBypassHeld && smartPins.length > 0
          ? buildSubcircuitInstanceAt(
              placingCell,
              pt.x,
              pt.y,
              placeTransform,
              boxes,
              {
                asGroup: placingOptions.asGroup,
                labelMode: placingOptions.labelMode,
                isPreview: true,
              }
            )
          : null;
      const dropAssist =
        ghostForStitch && ghostForStitch.labels.length > 0
          ? computePlacementPinAssists({
              movingPins: buildGhostCellSmartPins(ghostForStitch.labels, 'just-placed'),
              stationaryPins: smartPins,
              existingBoxes: [...boxes, ...ghostForStitch.boxes],
              tech,
              nets,
              worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
            })
          : null;

      if (placingOptions.asGroup && onPlaceHierarchicalSubcell) {
        onPlaceHierarchicalSubcell(
          placingCell,
          pt.x,
          pt.y,
          placeTransform,
          placingOptions.labelMode
        );
        if (dropAssist && dropAssist.pairs.length > 0) {
          offerDropStitch(dropAssist);
        }
        showToast(
          placingCell.pcellParams
            ? lang === 'en'
              ? `Placed live PCell ${placingCell.name} at (${pt.x}λ, ${pt.y}λ) — Double-click or click Edit PCell to tweak fingers, W/L & options!`
              : `Canlı PCell ${placingCell.name} (${pt.x}λ, ${pt.y}λ) konumuna eklendi — Parmak, W/L ve seçenekleri değiştirmek için çift tıklayın!`
            : lang === 'en'
            ? `Instantiated live SREF ${placingCell.name} at (${pt.x}λ, ${pt.y}λ) — Double-click to Edit-in-Place!`
            : `Canlı SREF ${placingCell.name} (${pt.x}λ, ${pt.y}λ) konumuna eklendi — Yerinde düzenlemek için çift tıklayın!`
        );
        if (!e.shiftKey) {
          onCancelPlaceCell();
        }
        return;
      }

      const placed = buildSubcircuitInstanceAt(
        placingCell,
        pt.x,
        pt.y,
        placeTransform,
        boxes,
        {
          asGroup: placingOptions.asGroup,
          labelMode: placingOptions.labelMode,
          isPreview: false,
        }
      );
      const nextBoxes = [...boxes, ...placed.boxes];
      const nextLabels = [...labels, ...placed.labels];
      onCommitBoxesMove(boxes, nextBoxes, labels, nextLabels);
      setSelectedBoxIds(placed.boxes.map((b) => b.id));
      if (dropAssist && dropAssist.pairs.length > 0) {
        offerDropStitch(dropAssist);
      }
      showToast(
        lang === 'en'
          ? `Placed ${placed.instanceName} at (${pt.x}λ, ${pt.y}λ)`
          : `${placed.instanceName} (${pt.x}λ, ${pt.y}λ) konumuna yerleştirildi`
      );
      // Holding Shift allows stamping multiple copies rapidly; otherwise exit placement mode
      if (!e.shiftKey) {
        onCancelPlaceCell();
      }
      return;
    }

    // 0A. Shannon Switch View Direct Click-to-Toggle: click ANY input pill OR MOSFET switch to flip its 0/1 input!
    if (shannonMode && onToggleSimInput && shannonInputNets.length > 0 && !placingCell) {
      const hitTarget = findShannonTargetAtClient(e.clientX, e.clientY);
      if (hitTarget) {
        onToggleSimInput(hitTarget.netName);
        return;
      }
    }

    // 0B. Interactive Cross-Section Cut Line Handle Drag (grab A or B endpoint in Select or Cut mode!)
    if (crossSectionCut && (activeTool === 'select' || activeTool === 'cut')) {
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const ca = worldPtToLocal(crossSectionCut.x1, crossSectionCut.y1);
        const cb = worldPtToLocal(crossSectionCut.x2, crossSectionCut.y2);
        const pa = lambdaToScreen(ca.x, ca.y);
        const pb = lambdaToScreen(cb.x, cb.y);
        if (Math.hypot(mx - pa.sx, my - pa.sy) <= 13) {
          setDraggingCutHandle('a');
          return;
        }
        if (Math.hypot(mx - pb.sx, my - pb.sy) <= 13) {
          setDraggingCutHandle('b');
          return;
        }
      }
    }

    // 0C. Active Cut Line Tool ('cut'): drag A -> B to slice live 2D Silicon Cross-Section!
    if (activeTool === 'cut') {
      setDraggingCutHandle('new');
      const wp1 = localPtToWorld(pt.x, pt.y);
      const wp2 = localPtToWorld(pt.x + 1, pt.y);
      onChangeCrossSectionCut?.({ x1: wp1.x, y1: wp1.y, x2: wp2.x, y2: wp2.y });
      return;
    }

    // 1. Check if clicking one of the 8 resize handles on a selected rectangle
    if (selectedBoxIds.length === 1 && !anchorPoint) {
      const handle = hitTestResizeHandle(e.clientX, e.clientY);
      if (handle) {
        setActiveResizeHandle(handle);
        setMoveStartLambda(pt);
        setMoveInitialBoxes(boxes);
        setMoveInitialLabels(labels);
        setCycleOnMouseUpId(null);
        return;
      }
    }

    // 1B. Multi-Box Partial-Edge Stretch handle hit-test (loose ungrouped shapes only)
    if (
      selectedBoxIds.length >= 2 &&
      selectedInstanceIds.length === 0 &&
      selectedGroupIds.length === 0 &&
      !anchorPoint
    ) {
      const stretchEdge = hitTestMultiStretchHandle(e.clientX, e.clientY);
      if (stretchEdge) {
        const mb = getMultiSelectionBounds();
        if (mb) {
          const selBoxes = boxes.filter((b) => selectedBoxIds.includes(b.id));
          const assocIds = new Set<string>([
            ...selectedLabelIds,
            ...findAssociatedLabels(selBoxes, labels).map((l) => l.id),
          ]);
          setActiveStretchEdge(stretchEdge);
          setStretchInitBounds(mb);
          setMoveStartLambda(pt);
          setMoveInitialBoxes(boxes);
          setMoveInitialLabels(labels);
          setMoveAssocLabelIds(assocIds);
          setCycleOnMouseUpId(null);
          return;
        }
      }
    }

    // Interactive Multi-Layer Wire Routing Tool (Smart Pin Magnet + Auto-Via/Contact + Click-to-Continue!)
    if (activeTool === 'wire') {
      if (pendingDropStitch) offerDropStitch(null);
      if (!wireAnchor) {
        const startSnap =
          smartPinAssist && !e.altKey && !altBypassHeld
            ? findMagneticWireTarget({
                cursorPt: pt,
                wireAnchor: null,
                wireLayer,
                smartPins,
                boxes,
                nets,
                flylines,
                tech,
                worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
              })
            : null;
        const hitContinueBox = wireAutoPick ? findContinuableBoxAt(pt, activeLayer) : null;
        const isExactOpenPin = Boolean(
          startSnap &&
            startSnap.mode === 'connect' &&
            startSnap.pin &&
            !startSnap.snappedTileRect &&
            startSnap.pin.isOpen &&
            !(startSnap.pin.sourceKind === 'label' && !startSnap.pin.ownerId) &&
            Math.hypot(startSnap.pin.x - pt.x, startSnap.pin.y - pt.y) <= 3.5
        );

        const beginMagneticPinStart = (sp: SmartPin) => {
          const anchorPt = { x: sp.x, y: sp.y };
          if (sp.layer === 'ndiff' || sp.layer === 'pdiff' || sp.layer === 'ntap' || sp.layer === 'ptap') {
            // Auto-step up from raw diffusion pad to Metal 1 with DRC-clean Contact!
            const startVia = buildDrcCleanViaStack(
              sp.x,
              sp.y,
              sp.layer,
              'metal1',
              tech,
              `startvia-${Date.now().toString(36)}`,
              boxes
            );
            setWireStartViaBoxes(startVia.boxes);
            onActiveLayerChange?.('metal1');
          } else {
            setWireStartViaBoxes([]);
            if (availableRoutableLayers.includes(sp.layer) && sp.layer !== wireLayer) {
              onActiveLayerChange?.(sp.layer);
            }
          }
          setWireAnchor(anchorPt);
          setWireStartFlush(false);
          // Record the ACTUAL mouse-down point `pt` (NOT the snapped `anchorPt`) so mouse-up
          // after a simple click NEVER misinterprets the magnetic snap offset as a drag-to-wire!
          setMouseDownPoint(pt);
          setHoverPoint(pt);
        };

        // Priority 1: Exact open device/subcell pin center (R1:IN, R1:OUT, C1:OUT, I_INV_0.IN, M1.G)
        if (isExactOpenPin && startSnap?.pin) {
          beginMagneticPinStart(startSnap.pin);
          return;
        }
        // Priority 2: Exact-Width Wire Continue on any top-level wire/bus/rail box!
        if (hitContinueBox) {
          setWireStartViaBoxes([]);
          startContinuingBox(hitContinueBox, pt);
          setMouseDownPoint(pt);
          setHoverPoint(pt);
          return;
        }
        // Priority 3: Whole-Net Surface Magnet start (e.g. SREF subcell rails, MIM plates, or Continue: OFF)
        if (startSnap && startSnap.mode === 'connect' && startSnap.pin) {
          beginMagneticPinStart(startSnap.pin);
          return;
        }
        setWireStartViaBoxes([]);
        setWireAnchor(pt);
        setWireStartFlush(wireWidthLambda > 8);
        setMouseDownPoint(pt);
        setHoverPoint(pt);
        return;
      }

      // Active wire click: if magnetically locked onto a compatible pin, stitch + Auto-Via & finish cleanly!
      if (smartPinAssist && !e.altKey && !altBypassHeld) {
        const endSnap = findMagneticWireTarget({
          cursorPt: pt,
          wireAnchor,
          wireLayer,
          smartPins,
          boxes,
          nets,
          flylines,
          tech,
          worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
        });
        if (endSnap.mode === 'connect' && endSnap.pin) {
          commitMagneticWireEnd(endSnap);
          return;
        }
      }

      const { snappedPt } = snapWireTargetPoint(pt);
      if (snappedPt.x === wireAnchor.x && snappedPt.y === wireAnchor.y) {
        setWireAnchor(null);
        setWireStartFlush(false);
        setWireStartViaBoxes([]);
        return;
      }
      const segBoxes = buildManhattanWireBoxes(
        wireAnchor,
        snappedPt,
        wireLayer,
        wireWidthLambda,
        wireBendMode,
        `wire-${Date.now().toString(36)}`,
        wireStartFlush
      );
      const added = [...wireStartViaBoxes, ...segBoxes];
      if (added.length > 0) {
        onCommitBoxesMove(boxes, [...boxes, ...added]);
      }
      setWireAnchor(snappedPt);
      setWireStartFlush(false);
      setWireStartViaBoxes([]);
      return;
    }

    if (activeTool === 'label') {
      const hitLabel = getHitLabelAtScreen(e.clientX, e.clientY);
      if (hitLabel && e.shiftKey) {
        onDeleteLabel(hitLabel.id);
        showToast(
          lang === 'en'
            ? `Deleted port "${hitLabel.text}"`
            : `"${hitLabel.text}" portu silindi`
        );
        return;
      }
      onAddLabel(pt.x, pt.y, activeLayer);
      return;
    }

    if (activeTool === 'erase' && !anchorPoint) {
      const hitLabel = getHitLabelAtScreen(e.clientX, e.clientY);
      if (hitLabel) {
        onDeleteLabel(hitLabel.id);
        setSelectedLabelIds((prev) => prev.filter((id) => id !== hitLabel.id));
        showToast(
          lang === 'en'
            ? `Deleted port "${hitLabel.text}"`
            : `"${hitLabel.text}" portu silindi`
        );
        return;
      }
    }

    if (activeTool === 'probe') {
      const probePt = localPtToWorld(rawPt.x, rawPt.y);
      const probeLayerPriority = (layer: string): number => {
        if (layer === 'nwell') return 1;
        if (layer === 'ntap' || layer === 'ptap') return 2;
        if (layer === 'ndiff' || layer === 'pdiff') return 3;
        if (layer === 'poly') return 4;
        if (layer === 'contact') return 5;
        if (layer === 'metal1') return 6;
        if (layer === 'via1') return 7;
        if (layer === 'metal2') return 8;
        if (layer === 'via2') return 9;
        if (layer === 'metal3') return 10;
        if (layer === 'via3') return 11;
        if (layer === 'metal4') return 12;
        if (layer === 'via4') return 13;
        if (layer === 'metal5') return 14;
        return 5;
      };
      let bestNetId: string | null = null;
      let bestPrio = -1;
      for (const n of nets) {
        for (const t of n.tiles) {
          if (visibleLayers[t.layer as LayerId] === false) continue;
          if (
            probePt.x >= t.x1 &&
            probePt.x <= t.x2 &&
            probePt.y >= t.y1 &&
            probePt.y <= t.y2
          ) {
            const prio = probeLayerPriority(t.layer);
            if (prio > bestPrio) {
              bestPrio = prio;
              bestNetId = n.id;
            }
          }
        }
      }
      onSelectNet(bestNetId);
      return;
    }

    if (activeTool === 'select' && !anchorPoint) {
      const startUnifiedDrag = (
        nextBoxSel: string[],
        nextInstSel: string[],
        extraLabelIds: string[]
      ) => {
        const bSet = new Set(nextBoxSel);
        const iSet = new Set(nextInstSel);
        const selBoxObjs = boxes.filter((b) => bSet.has(b.id));
        const selInstObjs = instances.filter((i) => iSet.has(i.id));
        const shouldMoveAssocLabels =
          selBoxObjs.some((b) => Boolean(b.groupId)) ||
          selInstObjs.some((i) => Boolean(i.groupId)) ||
          selBoxObjs.length + selInstObjs.length > 1;
        const assocLblIds = new Set<string>(extraLabelIds);
        if (shouldMoveAssocLabels) {
          for (const al of findAssociatedLabels(selBoxObjs, labels)) {
            assocLblIds.add(al.id);
          }
          const selGroups = new Set<string>();
          for (const b of selBoxObjs) if (b.groupId) selGroups.add(b.groupId);
          for (const i of selInstObjs) if (i.groupId) selGroups.add(i.groupId);
          for (const l of labels) {
            if (l.groupId && selGroups.has(l.groupId)) assocLblIds.add(l.id);
          }
          if (selInstObjs.length > 0) {
            for (const inst of selInstObjs) {
              const ib = computeInstanceBounds(inst, cellLibrary);
              if (!ib) continue;
              for (const l of labels) {
                if (l.x >= ib.x1 - 1 && l.x <= ib.x2 + 1 && l.y >= ib.y1 - 1 && l.y <= ib.y2 + 1) {
                  assocLblIds.add(l.id);
                }
              }
            }
          }
        }
        dragMoveTargetRef.current = { boxIds: bSet, instIds: iSet };
        dragOriginRef.current = { boxes, labels, instances };
        setMoveStartLambda(pt);
        setMoveInitialBoxes(boxes);
        setMoveInitialInstances(instances);
        setMoveInitialLabels(labels);
        setMoveAssocLabelIds(assocLblIds);
        onMagicBoxChange(null);
      };

      // First check if user clicked directly on a Port Label (crosshair or pill).
      // If the label belongs to a logical group (and Ctrl/Cmd is NOT held), select & drag the whole group!
      const hitLabel = getHitLabelAtScreen(e.clientX, e.clientY);
      if (hitLabel) {
        if (hitLabel.groupId && !(e.ctrlKey || e.metaKey)) {
          const grp = getGroupMembers(hitLabel.groupId);
          const alreadyInMulti =
            !e.shiftKey &&
            selectedBoxIds.length + selectedInstanceIds.length > 1 &&
            (grp.boxIds.some((id) => selectedBoxIds.includes(id)) ||
              grp.instIds.some((id) => selectedInstanceIds.includes(id)));
          let nextBoxes = selectedBoxIds;
          let nextInsts = selectedInstanceIds;
          let nextLbls = selectedLabelIds;
          if (e.shiftKey) {
            const allIn =
              grp.boxIds.every((id) => selectedBoxIds.includes(id)) &&
              grp.instIds.every((id) => selectedInstanceIds.includes(id));
            nextBoxes = allIn
              ? selectedBoxIds.filter((id) => !grp.boxIds.includes(id))
              : Array.from(new Set([...selectedBoxIds, ...grp.boxIds]));
            nextInsts = allIn
              ? selectedInstanceIds.filter((id) => !grp.instIds.includes(id))
              : Array.from(new Set([...selectedInstanceIds, ...grp.instIds]));
            nextLbls = allIn
              ? selectedLabelIds.filter((id) => !grp.labelIds.includes(id))
              : Array.from(new Set([...selectedLabelIds, ...grp.labelIds]));
          } else if (!alreadyInMulti) {
            nextBoxes = grp.boxIds;
            nextInsts = grp.instIds;
            nextLbls = grp.labelIds;
          }
          setSelectedBoxIds(nextBoxes);
          syncSelectedInstances(nextInsts);
          setSelectedLabelIds(nextLbls);
          setOverlappingBoxIds([]);
          setCycleOnMouseUpId(null);
          setShowArrayPopover(false);
          setShowInstArrayPopover(false);
          startUnifiedDrag(nextBoxes, nextInsts, nextLbls);
          return;
        }

        const nextLblSel = e.shiftKey
          ? selectedLabelIds.includes(hitLabel.id)
            ? selectedLabelIds.filter((id) => id !== hitLabel.id)
            : [...selectedLabelIds, hitLabel.id]
          : selectedLabelIds.includes(hitLabel.id) && selectedLabelIds.length > 1
          ? selectedLabelIds
          : [hitLabel.id];
        setSelectedLabelIds(nextLblSel);
        setDraggingLabelId(hitLabel.id);
        if (!e.shiftKey) {
          setSelectedBoxIds([]);
          syncSelectedInstances([]);
        }
        setOverlappingBoxIds([]);
        setShowArrayPopover(false);
        setMoveStartLambda(pt);
        setMoveInitialLabels(labels);
        setMoveInitialBoxes(boxes);
        setMoveInitialInstances(instances);
        onMagicBoxChange(null);
        return;
      }
      if (!e.shiftKey && selectedBoxIds.length === 0 && selectedInstanceIds.length === 0) {
        setSelectedLabelIds([]);
      }

      const hitBoxes = getHitBoxesAtPoint(rawPt);
      const hitInst = getHitInstanceAtPoint(rawPt);
      setOverlappingBoxIds(hitBoxes.map((b) => b.id));

      // If clicking on ANY box or instance that is already inside an active multi-selection
      // (without Shift or Ctrl/Cmd), keep the ENTIRE selection intact so everything drags together!
      const isExistingMulti = selectedBoxIds.length + selectedInstanceIds.length > 1;
      const clickedInsideCurrentMulti =
        !e.shiftKey &&
        !(e.ctrlKey || e.metaKey) &&
        isExistingMulti &&
        (hitBoxes.some((b) => selectedBoxIds.includes(b.id)) ||
          Boolean(hitInst && selectedInstanceIds.includes(hitInst.id)));

      if (clickedInsideCurrentMulti) {
        setCycleOnMouseUpId(null);
        setShowArrayPopover(false);
        setShowInstArrayPopover(false);
        startUnifiedDrag(selectedBoxIds, selectedInstanceIds, selectedLabelIds);
        return;
      }

      if (hitBoxes.length > 0) {
        setShowInstArrayPopover(false);
        const topBox = hitBoxes[0];
        // Clicking any box inside a logical group selects the ENTIRE group (all boxes + all instances + all labels!)
        // unless Ctrl/Cmd is held (deep-select single box inside group)
        const grp =
          topBox.groupId && !(e.ctrlKey || e.metaKey)
            ? getGroupMembers(topBox.groupId)
            : { boxIds: [topBox.id], instIds: [] as string[], labelIds: [] as string[] };

        let nextBoxSel = selectedBoxIds;
        let nextInstSel = selectedInstanceIds;
        let nextLblSel = selectedLabelIds;

        if (e.shiftKey) {
          const allIn =
            grp.boxIds.every((id) => selectedBoxIds.includes(id)) &&
            grp.instIds.every((id) => selectedInstanceIds.includes(id));
          nextBoxSel = allIn
            ? selectedBoxIds.filter((id) => !grp.boxIds.includes(id))
            : Array.from(new Set([...selectedBoxIds, ...grp.boxIds]));
          nextInstSel = allIn
            ? selectedInstanceIds.filter((id) => !grp.instIds.includes(id))
            : Array.from(new Set([...selectedInstanceIds, ...grp.instIds]));
          nextLblSel = allIn
            ? selectedLabelIds.filter((id) => !grp.labelIds.includes(id))
            : Array.from(new Set([...selectedLabelIds, ...grp.labelIds]));
          setSelectedBoxIds(nextBoxSel);
          syncSelectedInstances(nextInstSel);
          setSelectedLabelIds(nextLblSel);
          setCycleOnMouseUpId(null);
        } else if (
          selectedBoxIds.length === 1 &&
          selectedInstanceIds.length === 0 &&
          hitBoxes.some((b) => b.id === selectedBoxIds[0]) &&
          !topBox.groupId
        ) {
          // Keep current box selected during mouseDown so dragging immediately moves it;
          // if the user releases without dragging and multiple boxes overlap here, cycle to the next layer!
          if (hitBoxes.length > 1) {
            const curIdx = hitBoxes.findIndex((b) => b.id === selectedBoxIds[0]);
            const nextBox = hitBoxes[(curIdx + 1) % hitBoxes.length];
            setCycleOnMouseUpId(nextBox.id);
          } else {
            setCycleOnMouseUpId(null);
          }
          nextBoxSel = selectedBoxIds;
          nextInstSel = [];
          nextLblSel = [];
        } else {
          nextBoxSel = grp.boxIds;
          nextInstSel = grp.instIds;
          nextLblSel = grp.labelIds;
          setSelectedBoxIds(nextBoxSel);
          syncSelectedInstances(nextInstSel);
          setSelectedLabelIds(nextLblSel);
          setCycleOnMouseUpId(null);
        }

        startUnifiedDrag(nextBoxSel, nextInstSel, nextLblSel);
        return;
      } else if (hitInst) {
        setOverlappingBoxIds([]);
        setShowArrayPopover(false);
        setShowInstArrayPopover(false);
        setCycleOnMouseUpId(null);

        // If this CellInstance belongs to a group (and Ctrl/Cmd is NOT held), select the ENTIRE group!
        const grp =
          hitInst.groupId && !(e.ctrlKey || e.metaKey)
            ? getGroupMembers(hitInst.groupId)
            : { boxIds: [] as string[], instIds: [hitInst.id], labelIds: [] as string[] };

        let nextBoxSel = selectedBoxIds;
        let nextInstSel = selectedInstanceIds;
        let nextLblSel = selectedLabelIds;

        if (e.shiftKey) {
          const allIn =
            grp.boxIds.every((id) => selectedBoxIds.includes(id)) &&
            grp.instIds.every((id) => selectedInstanceIds.includes(id));
          nextBoxSel = allIn
            ? selectedBoxIds.filter((id) => !grp.boxIds.includes(id))
            : Array.from(new Set([...selectedBoxIds, ...grp.boxIds]));
          nextInstSel = allIn
            ? selectedInstanceIds.filter((id) => !grp.instIds.includes(id))
            : Array.from(new Set([...selectedInstanceIds, ...grp.instIds]));
          nextLblSel = allIn
            ? selectedLabelIds.filter((id) => !grp.labelIds.includes(id))
            : Array.from(new Set([...selectedLabelIds, ...grp.labelIds]));
        } else {
          nextBoxSel = grp.boxIds;
          nextInstSel = grp.instIds;
          nextLblSel = grp.labelIds;
        }

        setSelectedBoxIds(nextBoxSel);
        syncSelectedInstances(nextInstSel);
        setSelectedLabelIds(nextLblSel);
        startUnifiedDrag(nextBoxSel, nextInstSel, nextLblSel);
        return;
      } else {
        // Clicked empty space in Select mode: deselect immediately!
        // Only start a marquee drag if the user holds the mouse button down and drags.
        syncSelectedInstances([]);
        setShowInstArrayPopover(false);
        setSelectedBoxIds([]);
        setSelectedLabelIds([]);
        setOverlappingBoxIds([]);
        setCycleOnMouseUpId(null);
        setShowArrayPopover(false);
        setSmartGuides([]);
        onMagicBoxChange(null);
        setMouseDownPoint(pt);
        setHoverPoint(pt);
        return;
      }
    }

    // If user already Left-Clicked once to set anchorPoint, a second Left-Click at a different point
    // ALSO decides the box (so both Left->Right and Left->Left work seamlessly without holding!).
    if (
      anchorPoint &&
      (pt.x !== anchorPoint.x || pt.y !== anchorPoint.y)
    ) {
      finalizeBoxDecision(anchorPoint, pt);
      return;
    }

    // First Left-Click: set anchor corner at pt!
    setAnchorPoint(pt);
    setHoverPoint(pt);
    setMouseDownPoint(pt);
    if (activeTool === 'ruler') {
      setRulerRect({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = screenToLambda(e.clientX, e.clientY, true);
    onCursorMove(pt);
    setHoverPoint(pt);

    if (isPanning) {
      setPan({ x: e.clientX - panStart.x, y: e.clientY - panStart.y });
      return;
    }

    if (shannonMode) {
      const nextTarget = findShannonTargetAtClient(e.clientX, e.clientY);
      setShannonHoverTarget((prev) =>
        prev?.kind === nextTarget?.kind && prev?.id === nextTarget?.id ? prev : nextTarget
      );
    }

    if (placingCell) {
      return;
    }

    // Safety guard: if mouse button was released outside the canvas or over a floating overlay,
    // never continue a ghost drag that would overwrite mid-drag/post-click R/H/V transforms!
    if (
      (e.buttons & 1) === 0 &&
      (moveStartLambda ||
        draggingLabelId ||
        activeResizeHandle ||
        activeStretchEdge ||
        draggingCutHandle)
    ) {
      handleMouseUp(e);
      return;
    }

    // Live 2D Cross-Section Cut Line endpoint dragging (60fps!)
    if (draggingCutHandle && crossSectionCut && onChangeCrossSectionCut) {
      const wp = localPtToWorld(pt.x, pt.y);
      if (draggingCutHandle === 'a') {
        onChangeCrossSectionCut({ ...crossSectionCut, x1: wp.x, y1: wp.y });
      } else {
        onChangeCrossSectionCut({ ...crossSectionCut, x2: wp.x, y2: wp.y });
      }
      return;
    }

    // Live Hierarchical CellInstance drag-move
    // Active Port Label drag in Select mode (moves all marquee/shift-selected ports together!)
    if (draggingLabelId && moveStartLambda) {
      const dx = pt.x - moveStartLambda.x;
      const dy = pt.y - moveStartLambda.y;
      if (dx === 0 && dy === 0) return;
      const moveSet = new Set(
        selectedLabelIds.includes(draggingLabelId)
          ? selectedLabelIds
          : [draggingLabelId]
      );
      const movedLabels = moveInitialLabels.map((l) =>
        moveSet.has(l.id) ? { ...l, x: l.x + dx, y: l.y + dy } : l
      );
      onUpdateLabels(movedLabels);
      return;
    }

    // Active corner or edge resize drag on selected rectangle
    if (
      activeResizeHandle &&
      selectedBoxIds.length === 1 &&
      moveInitialBoxes.length > 0
    ) {
      const targetId = selectedBoxIds[0];
      const initBox = moveInitialBoxes.find((b) => b.id === targetId);
      if (initBox) {
        const ix1 = Math.min(initBox.x1, initBox.x2);
        const iy1 = Math.min(initBox.y1, initBox.y2);
        const ix2 = Math.max(initBox.x1, initBox.x2);
        const iy2 = Math.max(initBox.y1, initBox.y2);

        let nx1 = ix1;
        let ny1 = iy1;
        let nx2 = ix2;
        let ny2 = iy2;

        if (activeResizeHandle.includes('w')) {
          nx1 = Math.min(pt.x, ix2 - 1);
        }
        if (activeResizeHandle.includes('e')) {
          nx2 = Math.max(pt.x, ix1 + 1);
        }
        if (activeResizeHandle.includes('n')) {
          ny2 = Math.max(pt.y, iy1 + 1);
        }
        if (activeResizeHandle.includes('s')) {
          ny1 = Math.min(pt.y, iy2 - 1);
        }

        const resized = moveInitialBoxes.map((b) =>
          b.id === targetId ? { ...b, x1: nx1, y1: ny1, x2: nx2, y2: ny2 } : b
        );
        onUpdateBoxes(resized);
        setSmartGuides(computeSmartGuides(resized, [targetId], visibleLayers));
      }
      return;
    }

    // Multi-Box Partial-Edge Stretch live drag
    if (
      activeStretchEdge &&
      stretchInitBounds &&
      moveStartLambda &&
      selectedBoxIds.length >= 2 &&
      moveInitialBoxes.length > 0
    ) {
      const dx = pt.x - moveStartLambda.x;
      const dy = pt.y - moveStartLambda.y;
      const selSet = new Set(selectedBoxIds);
      const stretched = moveInitialBoxes.map((b) => {
        if (!selSet.has(b.id)) return b;
        const ix1 = Math.min(b.x1, b.x2);
        const iy1 = Math.min(b.y1, b.y2);
        const ix2 = Math.max(b.x1, b.x2);
        const iy2 = Math.max(b.y1, b.y2);
        let nx1 = ix1;
        let ny1 = iy1;
        let nx2 = ix2;
        let ny2 = iy2;

        if (activeStretchEdge === 'e') {
          if (ix1 >= stretchInitBounds.x2 - 4) {
            nx1 = ix1 + dx;
            nx2 = ix2 + dx;
          } else if (ix2 >= stretchInitBounds.x2 - 3) {
            nx2 = Math.max(ix1 + 1, ix2 + dx);
          }
        } else if (activeStretchEdge === 'w') {
          if (ix2 <= stretchInitBounds.x1 + 4) {
            nx1 = ix1 + dx;
            nx2 = ix2 + dx;
          } else if (ix1 <= stretchInitBounds.x1 + 3) {
            nx1 = Math.min(ix2 - 1, ix1 + dx);
          }
        } else if (activeStretchEdge === 'n') {
          if (iy1 >= stretchInitBounds.y2 - 4) {
            ny1 = iy1 + dy;
            ny2 = iy2 + dy;
          } else if (iy2 >= stretchInitBounds.y2 - 3) {
            ny2 = Math.max(iy1 + 1, iy2 + dy);
          }
        } else if (activeStretchEdge === 's') {
          if (iy2 <= stretchInitBounds.y1 + 4) {
            ny1 = iy1 + dy;
            ny2 = iy2 + dy;
          } else if (iy1 <= stretchInitBounds.y1 + 3) {
            ny1 = Math.min(iy2 - 1, iy1 + dy);
          }
        }
        return { ...b, x1: nx1, y1: ny1, x2: nx2, y2: ny2 };
      });
      onUpdateBoxes(stretched);

      if (moveAssocLabelIds.size > 0) {
        const stretchedLabels = moveInitialLabels.map((l) => {
          if (!moveAssocLabelIds.has(l.id)) return l;
          if (activeStretchEdge === 'e' && l.x >= stretchInitBounds.x2 - 4) {
            return { ...l, x: l.x + dx };
          }
          if (activeStretchEdge === 'w' && l.x <= stretchInitBounds.x1 + 4) {
            return { ...l, x: l.x + dx };
          }
          if (activeStretchEdge === 'n' && l.y >= stretchInitBounds.y2 - 4) {
            return { ...l, y: l.y + dy };
          }
          if (activeStretchEdge === 's' && l.y <= stretchInitBounds.y1 + 4) {
            return { ...l, y: l.y + dy };
          }
          return l;
        });
        onUpdateLabels(stretchedLabels);
      }
      return;
    }

    if (selectedBoxIds.length === 1 && selectedInstanceIds.length === 0 && !moveStartLambda) {
      setHoveredResizeHandle(hitTestResizeHandle(e.clientX, e.clientY));
      if (hoveredStretchEdge) setHoveredStretchEdge(null);
    } else if (
      selectedBoxIds.length >= 2 &&
      selectedInstanceIds.length === 0 &&
      selectedGroupIds.length === 0 &&
      !moveStartLambda
    ) {
      setHoveredStretchEdge(hitTestMultiStretchHandle(e.clientX, e.clientY));
      if (hoveredResizeHandle) setHoveredResizeHandle(null);
    } else {
      if (hoveredResizeHandle) setHoveredResizeHandle(null);
      if (hoveredStretchEdge) setHoveredStretchEdge(null);
    }

    if (
      activeTool === 'select' &&
      moveStartLambda &&
      (dragMoveTargetRef.current.boxIds.size > 0 ||
        dragMoveTargetRef.current.instIds.size > 0 ||
        selectedBoxIds.length > 0 ||
        selectedInstanceIds.length > 0)
    ) {
      const dx = pt.x - moveStartLambda.x;
      const dy = pt.y - moveStartLambda.y;
      if (dx === 0 && dy === 0 && !dragPreviewDelta) return;
      setCycleOnMouseUpId(null);

      const moveBoxSet =
        dragMoveTargetRef.current.boxIds.size > 0
          ? dragMoveTargetRef.current.boxIds
          : new Set(selectedBoxIds);
      const moveInstSet =
        dragMoveTargetRef.current.instIds.size > 0
          ? dragMoveTargetRef.current.instIds
          : new Set(selectedInstanceIds);

      // For large multi-unit circuits (> 40 items, e.g. 4-Bit ALU / 16-Pad SoC),
      // render a 120 FPS CAD ghost wireframe preview during drag and apply ONCE on mouseUp!
      if (moveBoxSet.size + moveInstSet.size > 40) {
        setDragPreviewDelta({ dx, dy });
        return;
      }

      if (moveBoxSet.size > 0) {
        const moved = moveInitialBoxes.map((b) =>
          moveBoxSet.has(b.id)
            ? { ...b, x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy }
            : b
        );
        onUpdateBoxes(moved);
        setSmartGuides(computeSmartGuides(moved, Array.from(moveBoxSet), visibleLayers));
      }

      if (moveInstSet.size > 0) {
        const liveInstUpdater = onUpdateInstancesLive ?? onUpdateInstances;
        if (liveInstUpdater) {
          const movedInsts = moveInitialInstances.map((inst) =>
            moveInstSet.has(inst.id) ? { ...inst, x: inst.x + dx, y: inst.y + dy } : inst
          );
          liveInstUpdater(movedInsts);
        }
      }

      if (moveAssocLabelIds.size > 0) {
        const movedLabels = moveInitialLabels.map((l) =>
          moveAssocLabelIds.has(l.id) ? { ...l, x: l.x + dx, y: l.y + dy } : l
        );
        onUpdateLabels(movedLabels);
      }

      return;
    }

    if (
      activeTool === 'select' &&
      mouseDownPoint &&
      !anchorPoint &&
      (e.buttons & 1) === 1 &&
      (Math.abs(pt.x - mouseDownPoint.x) >= 1 || Math.abs(pt.y - mouseDownPoint.y) >= 1)
    ) {
      setAnchorPoint(mouseDownPoint);
    }

    if (anchorPoint && activeTool === 'ruler') {
      setRulerRect({ x1: anchorPoint.x, y1: anchorPoint.y, x2: pt.x, y2: pt.y });
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isPanning) {
      setIsPanning(false);
      return;
    }

    if (placingCell) {
      return;
    }

    if (draggingCutHandle) {
      setDraggingCutHandle(null);
      return;
    }

    if (draggingLabelId) {
      const changed =
        moveInitialLabels.length === labels.length &&
        moveInitialLabels.some(
          (initL, idx) => initL.x !== labels[idx].x || initL.y !== labels[idx].y
        );
      if (changed) {
        onCommitBoxesMove(boxes, boxes, moveInitialLabels, labels);
      }
      setDraggingLabelId(null);
      setMoveStartLambda(null);
      setMoveInitialLabels([]);
      setMoveInitialBoxes([]);
      return;
    }

    if (activeResizeHandle) {
      const changed =
        moveInitialBoxes.length === boxes.length &&
        moveInitialBoxes.some((initB, idx) => {
          const curB = boxes[idx];
          return (
            initB.x1 !== curB.x1 ||
            initB.y1 !== curB.y1 ||
            initB.x2 !== curB.x2 ||
            initB.y2 !== curB.y2
          );
        });
      if (changed) {
        onCommitBoxesMove(moveInitialBoxes, boxes);
        const changedRects = boxes.filter((curB, idx) => {
          const initB = moveInitialBoxes[idx];
          return (
            initB &&
            (initB.x1 !== curB.x1 ||
              initB.y1 !== curB.y1 ||
              initB.x2 !== curB.x2 ||
              initB.y2 !== curB.y2)
          );
        });
        emitArcadeDropPuff(changedRects);
      }
      setActiveResizeHandle(null);
      setMoveStartLambda(null);
      setMoveInitialBoxes([]);
      setMoveInitialLabels([]);
      setSmartGuides([]);
      return;
    }

    if (activeStretchEdge) {
      const boxChanged =
        moveInitialBoxes.length === boxes.length &&
        moveInitialBoxes.some((initB, idx) => {
          const curB = boxes[idx];
          return (
            initB.x1 !== curB.x1 ||
            initB.y1 !== curB.y1 ||
            initB.x2 !== curB.x2 ||
            initB.y2 !== curB.y2
          );
        });
      const lblChanged =
        moveInitialLabels.length === labels.length &&
        moveInitialLabels.some(
          (initL, idx) => initL.x !== labels[idx].x || initL.y !== labels[idx].y
        );
      if (boxChanged || lblChanged) {
        onCommitBoxesMove(
          moveInitialBoxes,
          boxes,
          moveInitialLabels,
          labels
        );
        if (boxChanged) {
          const stretchedRects = boxes.filter((curB, idx) => {
            const initB = moveInitialBoxes[idx];
            return (
              initB &&
              (initB.x1 !== curB.x1 ||
                initB.y1 !== curB.y1 ||
                initB.x2 !== curB.x2 ||
                initB.y2 !== curB.y2)
            );
          });
          emitArcadeDropPuff(stretchedRects);
        }
        showToast(
          lang === 'en'
            ? `Stretched ${selectedBoxIds.length} shapes (Edge Stretch)`
            : `${selectedBoxIds.length} şekil kenardan esnetildi`
        );
      }
      setActiveStretchEdge(null);
      setStretchInitBounds(null);
      setMoveStartLambda(null);
      setMoveInitialBoxes([]);
      setMoveInitialLabels([]);
      setMoveAssocLabelIds(new Set());
      return;
    }

    if (moveStartLambda) {
      const origin = dragOriginRef.current;
      const beforeBoxes = origin ? origin.boxes : moveInitialBoxes;
      const beforeLabels = origin ? origin.labels : moveInitialLabels;
      const beforeInstances = origin ? origin.instances : moveInitialInstances;

      if (dragPreviewDelta && (dragPreviewDelta.dx !== 0 || dragPreviewDelta.dy !== 0)) {
        const { dx, dy } = dragPreviewDelta;
        const moveBoxSet =
          dragMoveTargetRef.current.boxIds.size > 0
            ? dragMoveTargetRef.current.boxIds
            : new Set(selectedBoxIds);
        const moveInstSet =
          dragMoveTargetRef.current.instIds.size > 0
            ? dragMoveTargetRef.current.instIds
            : new Set(selectedInstanceIds);

        const finalBoxes =
          moveBoxSet.size > 0
            ? moveInitialBoxes.map((b) =>
                moveBoxSet.has(b.id)
                  ? { ...b, x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy }
                  : b
              )
            : moveInitialBoxes;
        const finalInsts =
          moveInstSet.size > 0
            ? moveInitialInstances.map((inst) =>
                moveInstSet.has(inst.id) ? { ...inst, x: inst.x + dx, y: inst.y + dy } : inst
              )
            : moveInitialInstances;
        const finalLabels =
          moveAssocLabelIds.size > 0
            ? moveInitialLabels.map((l) =>
                moveAssocLabelIds.has(l.id) ? { ...l, x: l.x + dx, y: l.y + dy } : l
              )
            : moveInitialLabels;

        onCommitBoxesMove(
          beforeBoxes,
          finalBoxes,
          moveAssocLabelIds.size > 0 ? beforeLabels : undefined,
          moveAssocLabelIds.size > 0 ? finalLabels : undefined,
          moveInstSet.size > 0 ? beforeInstances : undefined,
          moveInstSet.size > 0 ? finalInsts : undefined
        );
        const landedRects: Rect[] = [];
        for (const b of finalBoxes) {
          if (moveBoxSet.has(b.id)) landedRects.push(b);
        }
        for (const inst of finalInsts) {
          if (moveInstSet.has(inst.id)) {
            const ib = computeInstanceBounds(inst, cellLibrary);
            if (ib) landedRects.push(ib);
          }
        }
        emitArcadeDropPuff(landedRects);
        // Smart Pin Quick-Stitch check after dropping moved subcell(s) or PCell group(s) near compatible ports!
        if (smartPinAssist && !altBypassHeld && smartPins.length > 0) {
          const movedGroupIds = new Set<string>();
          for (const b of moveInitialBoxes) {
            if (moveBoxSet.has(b.id) && b.groupId) movedGroupIds.add(b.groupId);
          }
          const isMovingPin = (p: SmartPin): boolean => {
            if (p.ownerId && (moveInstSet.has(p.ownerId) || movedGroupIds.has(p.ownerId))) {
              return true;
            }
            return moveInitialLabels.some(
              (l) =>
                moveAssocLabelIds.has(l.id) &&
                Math.abs(l.x - p.x) <= 1 &&
                Math.abs(l.y - p.y) <= 1
            );
          };
          const movedPins = smartPins
            .filter(isMovingPin)
            .map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
          const stationaryPins = smartPins.filter((p) => !isMovingPin(p));
          if (movedPins.length > 0 && stationaryPins.length > 0) {
            const dropAssist = computePlacementPinAssists({
              movingPins: movedPins,
              stationaryPins,
              existingBoxes: finalBoxes,
              tech,
              nets,
              worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
            });
            if (dropAssist.pairs.length > 0) {
              offerDropStitch(dropAssist);
            }
          }
        }
        setDragPreviewDelta(null);
      } else {
        setDragPreviewDelta(null);
        const boxChanged =
          beforeBoxes.length === boxes.length &&
          beforeBoxes.some((initB, idx) => {
            const curB = boxes[idx];
            return (
              initB.x1 !== curB.x1 ||
              initB.y1 !== curB.y1 ||
              initB.x2 !== curB.x2 ||
              initB.y2 !== curB.y2
            );
          });
        const instChanged =
          beforeInstances.length === instances.length &&
          beforeInstances.some((initI, idx) => {
            const curI = instances[idx];
            return (
              initI.x !== curI.x ||
              initI.y !== curI.y ||
              initI.rot90 !== curI.rot90 ||
              initI.flipX !== curI.flipX ||
              initI.flipY !== curI.flipY
            );
          });
        const lblChanged =
          beforeLabels.length === labels.length &&
          beforeLabels.some(
            (initL, idx) => initL.x !== labels[idx].x || initL.y !== labels[idx].y
          );
        if (boxChanged || instChanged || lblChanged) {
          onCommitBoxesMove(
            beforeBoxes,
            boxes,
            lblChanged || moveAssocLabelIds.size > 0 ? beforeLabels : undefined,
            lblChanged || moveAssocLabelIds.size > 0 ? labels : undefined,
            instChanged ? beforeInstances : undefined,
            instChanged ? instances : undefined
          );
          const landedRects: Rect[] = [];
          if (boxChanged) {
            boxes.forEach((curB, idx) => {
              const initB = beforeBoxes[idx];
              if (
                initB &&
                (initB.x1 !== curB.x1 ||
                  initB.y1 !== curB.y1 ||
                  initB.x2 !== curB.x2 ||
                  initB.y2 !== curB.y2)
              ) {
                landedRects.push(curB);
              }
            });
          }
          if (instChanged) {
            instances.forEach((curI, idx) => {
              const initI = beforeInstances[idx];
              if (
                initI &&
                (initI.x !== curI.x ||
                  initI.y !== curI.y ||
                  initI.rot90 !== curI.rot90 ||
                  initI.flipX !== curI.flipX ||
                  initI.flipY !== curI.flipY)
              ) {
                const ib = computeInstanceBounds(curI, cellLibrary);
                if (ib) landedRects.push(ib);
              }
            });
          }
          emitArcadeDropPuff(landedRects);
        } else if (cycleOnMouseUpId) {
          setSelectedBoxIds([cycleOnMouseUpId]);
        }
      }
      dragMoveTargetRef.current = { boxIds: new Set(), instIds: new Set() };
      dragOriginRef.current = null;
      setCycleOnMouseUpId(null);
      setMoveStartLambda(null);
      setMoveInitialBoxes([]);
      setMoveInitialInstances([]);
      setMoveInitialLabels([]);
      setMoveAssocLabelIds(new Set());
      setSmartGuides([]);
      return;
    }

    // In Select mode, releasing the mouse button always finishes any drag-marquee or clears empty-space click
    if (activeTool === 'select') {
      if (anchorPoint && mouseDownPoint) {
        const pt = screenToLambda(e.clientX, e.clientY, true);
        finalizeBoxDecision(anchorPoint, pt);
      }
      setAnchorPoint(null);
      setMouseDownPoint(null);
      return;
    }

    // If user single-clicked in Erase mode on a point without dragging, erase top-priority box under point
    if (e.button === 0 && activeTool === 'erase' && mouseDownPoint) {
      const pt = screenToLambda(e.clientX, e.clientY, true);
      if (pt.x === mouseDownPoint.x && pt.y === mouseDownPoint.y) {
        const rawPt = screenToLambda(e.clientX, e.clientY, false);
        const hitBoxes = getHitBoxesAtPoint(rawPt);
        if (hitBoxes.length > 0) {
          onDeleteBoxIds([hitBoxes[0].id]);
          setAnchorPoint(null);
          setMouseDownPoint(null);
          return;
        }
      }
    }

    // In Wire mode, if user genuinely held & dragged >= 2λ from start point (stylus/mouse drag-to-wire), commit on release!
    if (e.button === 0 && activeTool === 'wire' && wireAnchor && mouseDownPoint) {
      const pt = screenToLambda(e.clientX, e.clientY, true);
      if (Math.hypot(pt.x - mouseDownPoint.x, pt.y - mouseDownPoint.y) >= 2) {
        commitTouchWireEnd(e.clientX, e.clientY);
      }
      setMouseDownPoint(null);
      return;
    }

    // If the user DID hold Left-Click and dragged to a distant corner, complete on release;
    // otherwise keep anchorPoint active so they can move the mouse freely and Left-Click to decide the box!
    if (e.button === 0 && anchorPoint && mouseDownPoint) {
      const pt = screenToLambda(e.clientX, e.clientY, true);
      if (Math.abs(pt.x - mouseDownPoint.x) >= 1 && Math.abs(pt.y - mouseDownPoint.y) >= 1) {
        finalizeBoxDecision(anchorPoint, pt);
      }
      setMouseDownPoint(null);
    }
  };

  // Ensure releasing mouse over floating toolbars/sidebars or outside canvas always commits any active drag cleanly
  const handleMouseUpRef = useRef(handleMouseUp);
  handleMouseUpRef.current = handleMouseUp;
  useEffect(() => {
    const hasActiveDrag =
      isPanning ||
      Boolean(moveStartLambda) ||
      Boolean(activeResizeHandle) ||
      Boolean(activeStretchEdge) ||
      Boolean(draggingLabelId) ||
      Boolean(draggingCutHandle);
    if (!hasActiveDrag) return;
    const onWindowMouseUp = (ev: MouseEvent) => {
      if (ev.target === canvasRef.current) return;
      handleMouseUpRef.current(ev as unknown as React.MouseEvent<HTMLCanvasElement>);
    };
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => window.removeEventListener('mouseup', onWindowMouseUp);
  }, [
    isPanning,
    moveStartLambda,
    activeResizeHandle,
    activeStretchEdge,
    draggingLabelId,
    draggingCutHandle,
  ]);

  const handleWheelNative = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();

      // Interactive gesture: Shift + Scroll widens/narrows wire width live!
      if (e.shiftKey && activeTool === 'wire') {
        const minW = Math.max(2, tech.layers[wireLayer]?.minWidthLambda || 3);
        const dir = e.deltaY < 0 ? 1 : -1;
        const step = wireWidthStepFor(dir < 0 ? Math.max(minW, wireWidthLambda - 1) : wireWidthLambda);
        const nextW = Math.max(minW, Math.min(MAX_WIRE_WIDTH_LAMBDA, wireWidthLambda + dir * step));
        setWireWidthOverride(nextW);
        showToast(
          lang === 'en'
            ? `Wire Width: ${nextW}λ (${(nextW * tech.lambdaUm).toFixed(2)} µm)`
            : `Hat Genişliği: ${nextW}λ (${(nextW * tech.lambdaUm).toFixed(2)} µm)`
        );
        return;
      }
      if (e.shiftKey && activeTool === 'select' && selectedBoxIds.length > 0) {
        const dir = e.deltaY < 0 ? 1 : -1;
        handleResizeSelectedWireWidth(dir, false);
        return;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const lx = (mouseX - pan.x) / zoom;
      const ly = (pan.y - mouseY) / zoom;

      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      const rawNext = zoom * factor;
      const nextZoom = Math.max(
        0.02,
        Math.min(60, rawNext >= 1 ? Number(rawNext.toFixed(2)) : Number(rawNext.toFixed(3)))
      );

      setZoom(nextZoom);
      setPan({
        x: mouseX - lx * nextZoom,
        y: mouseY + ly * nextZoom,
      });
    },
    [
      pan.x,
      pan.y,
      zoom,
      activeTool,
      wireLayer,
      wireWidthLambda,
      tech.layers,
      tech.lambdaUm,
      selectedBoxIds.length,
      handleResizeSelectedWireWidth,
      showToast,
      lang,
    ]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.addEventListener('wheel', handleWheelNative, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheelNative);
  }, [handleWheelNative]);

  // Native Multi-Touch Support (Mobile & Tablet):
  // - 2-finger Pinch-to-Zoom & 2-finger Pan in EVERY tool (anchored around finger midpoint)
  // - 1-finger Draw / Wire / Erase / Label / Ruler, or Select/Drag (empty-space 1-finger drag pans smoothly!)
  const handleMouseDownRef = useRef(handleMouseDown);
  handleMouseDownRef.current = handleMouseDown;
  const handleMouseMoveRef = useRef(handleMouseMove);
  handleMouseMoveRef.current = handleMouseMove;
  const touchStateRef = useRef<{
    pinching: boolean;
    suppressUntilZero: boolean;
    dist0: number;
    zoom0: number;
    lx0: number;
    ly0: number;
    singleActive: boolean;
    singleButton: number;
    singleShift: boolean;
    lastX: number;
    lastY: number;
    startX: number;
    startY: number;
    moved: boolean;
    startMs: number;
    wireDragging: boolean;
    wireHadAnchorAtDown: boolean;
    wireStartedNearAnchor: boolean;
    longPressTimer: number | null;
    longPressPromoted: boolean;
  }>({
    pinching: false,
    suppressUntilZero: false,
    dist0: 1,
    zoom0: 18,
    lx0: 0,
    ly0: 0,
    singleActive: false,
    singleButton: 0,
    singleShift: false,
    lastX: 0,
    lastY: 0,
    startX: 0,
    startY: 0,
    moved: false,
    startMs: 0,
    wireDragging: false,
    wireHadAnchorAtDown: false,
    wireStartedNearAnchor: false,
    longPressTimer: null,
    longPressPromoted: false,
  });

  const commitTouchWireEnd = (clientX: number, clientY: number) => {
    if (activeTool !== 'wire' || !wireAnchor) return;
    const pt = screenToLambda(clientX, clientY, true);
    if (smartPinAssist && !altBypassHeld) {
      const endSnap = findMagneticWireTarget({
        cursorPt: pt,
        wireAnchor,
        wireLayer,
        smartPins,
        boxes,
        nets,
        flylines,
        tech,
        worldToLocal: editStack.length > 0 ? worldPtToLocal : undefined,
      });
      if (endSnap.mode === 'connect' && endSnap.pin) {
        commitMagneticWireEnd(endSnap);
        setHoverPoint(endSnap.targetPt);
        return;
      }
    }
    const { snappedPt } = snapWireTargetPoint(pt);
    if (snappedPt.x === wireAnchor.x && snappedPt.y === wireAnchor.y) {
      return;
    }
    const segBoxes = buildManhattanWireBoxes(
      wireAnchor,
      snappedPt,
      wireLayer,
      wireWidthLambda,
      wireBendMode,
      `wire-${Date.now().toString(36)}`,
      wireStartFlush
    );
    const added = [...wireStartViaBoxes, ...segBoxes];
    if (added.length > 0) {
      onCommitBoxesMove(boxes, [...boxes, ...added]);
    }
    setWireAnchor(snappedPt);
    setHoverPoint(snappedPt);
    setWireStartFlush(false);
    setWireStartViaBoxes([]);
  };
  const commitTouchWireEndRef = useRef(commitTouchWireEnd);
  commitTouchWireEndRef.current = commitTouchWireEnd;

  const touchCameraRef = useRef({
    zoom,
    pan,
    activeTool,
    boxes,
    labels,
    instances,
    cellLibrary,
    placingCell,
    wireAnchor,
    shannonMode,
    mosfets,
    mobileMultiSelect,
  });
  touchCameraRef.current = {
    zoom,
    pan,
    activeTool,
    boxes,
    labels,
    instances,
    cellLibrary,
    placingCell,
    wireAnchor,
    shannonMode,
    mosfets,
    mobileMultiSelect,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const clearLongPress = () => {
      const ts = touchStateRef.current;
      if (ts.longPressTimer !== null) {
        window.clearTimeout(ts.longPressTimer);
        ts.longPressTimer = null;
      }
    };

    const mkMouseEvt = (clientX: number, clientY: number, button = 0, shiftKey = false) =>
      ({
        clientX,
        clientY,
        button,
        buttons: button === 1 ? 4 : 1,
        altKey: false,
        shiftKey,
        ctrlKey: false,
        metaKey: false,
        preventDefault: () => {},
        stopPropagation: () => {},
      }) as unknown as React.MouseEvent<HTMLCanvasElement>;

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      const ts = touchStateRef.current;
      const rect = canvas.getBoundingClientRect();
      const cam = touchCameraRef.current;

      if (e.touches.length >= 2) {
        clearLongPress();
        ts.longPressPromoted = false;
        // Cancel any accidental 1-finger draft when 2nd finger lands for pinch/pan!
        if (ts.singleActive) {
          ts.singleActive = false;
          setAnchorPoint(null);
          setMouseDownPoint(null);
          setIsPanning(false);
          setMoveStartLambda(null);
          setDragPreviewDelta(null);
          // If finger 1 just placed a brand-new wireAnchor < 260ms before finger 2 landed, cancel it cleanly
          if (
            ts.wireDragging &&
            !ts.wireHadAnchorAtDown &&
            performance.now() - ts.startMs < 260
          ) {
            setWireAnchor(null);
            setWireStartFlush(false);
          }
          ts.wireDragging = false;
        }
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const mx = (t0.clientX + t1.clientX) * 0.5 - rect.left;
        const my = (t0.clientY + t1.clientY) * 0.5 - rect.top;
        ts.pinching = true;
        ts.suppressUntilZero = true;
        ts.dist0 = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        ts.zoom0 = cam.zoom;
        ts.lx0 = (mx - cam.pan.x) / cam.zoom;
        ts.ly0 = (cam.pan.y - my) / cam.zoom;
        return;
      }

      if (e.touches.length === 1 && !ts.suppressUntilZero) {
        clearLongPress();
        ts.longPressPromoted = false;
        const t = e.touches[0];
        ts.startX = t.clientX;
        ts.startY = t.clientY;
        ts.lastX = t.clientX;
        ts.lastY = t.clientY;
        ts.moved = false;
        ts.startMs = performance.now();
        ts.singleActive = true;
        ts.wireDragging = false;
        ts.wireHadAnchorAtDown = Boolean(cam.wireAnchor);
        ts.wireStartedNearAnchor = false;

        // Touch-Native Wire Routing: supports BOTH 1-finger drag-to-wire AND tap-to-tap chains!
        if (cam.activeTool === 'wire' && !cam.placingCell) {
          ts.singleButton = 0;
          ts.singleShift = false;
          ts.wireDragging = true;
          if (cam.wireAnchor) {
            const anchorSx = rect.left + cam.pan.x + cam.wireAnchor.x * cam.zoom;
            const anchorSy = rect.top + cam.pan.y - cam.wireAnchor.y * cam.zoom;
            const distToAnchor = Math.hypot(t.clientX - anchorSx, t.clientY - anchorSy);
            if (distToAnchor <= 30) {
              // User touched near existing wire endpoint to drag the NEXT chained segment!
              ts.wireStartedNearAnchor = true;
              handleMouseMoveRef.current(mkMouseEvt(t.clientX, t.clientY, 0, false));
              return;
            }
          }
          handleMouseDownRef.current(mkMouseEvt(t.clientX, t.clientY, 0, false));
          return;
        }

        // Pro Hybrid Mobile Select:
        // - When Multi mode is ON: drag empty space = Marquee Box Select; tap shapes = Shift-toggle add/remove!
        // - When Multi mode is OFF: quick drag empty space = smooth 1-finger Pan;
        //   350ms Long-Press on empty space = auto-promote to Marquee Box Select (Figma/Miro style)!
        let btn = 0;
        let shift = false;
        if (cam.activeTool === 'select' && !cam.placingCell) {
          const sx = t.clientX - rect.left;
          const sy = t.clientY - rect.top;
          const lx = (sx - cam.pan.x) / cam.zoom;
          const ly = (cam.pan.y - sy) / cam.zoom;
          const tol = Math.max(1.4, 18 / cam.zoom);
          const hitBox = cam.boxes.some(
            (b) => lx >= b.x1 - tol && lx <= b.x2 + tol && ly >= b.y1 - tol && ly <= b.y2 + tol
          );
          const hitLbl = cam.labels.some(
            (l) => Math.abs(lx - l.x) <= tol * 1.6 && Math.abs(ly - l.y) <= tol * 1.6
          );
          const hitInst = cam.instances.some((inst) => {
            const ib = computeInstanceBounds(inst, cam.cellLibrary);
            return (
              ib !== null &&
              lx >= ib.x1 - tol &&
              lx <= ib.x2 + tol &&
              ly >= ib.y1 - tol &&
              ly <= ib.y2 + tol
            );
          });
          const hitShannonMos =
            cam.shannonMode &&
            cam.mosfets.some((m) => {
              const ch = m.channelBbox;
              return lx >= ch.x1 - tol * 1.4 && lx <= ch.x2 + tol * 1.4 && ly >= ch.y1 - tol * 1.4 && ly <= ch.y2 + tol * 1.4;
            });
          const hitAnything = hitBox || hitLbl || hitInst || hitShannonMos;

          if (cam.mobileMultiSelect) {
            // Multi-Select mode: 1-finger empty drag draws Marquee box; tapping shapes toggles them in/out!
            btn = 0;
            shift = hitAnything;
          } else if (!hitAnything) {
            btn = 1; // instant 1-finger pan on quick swipe
            const downClientX = t.clientX;
            const downClientY = t.clientY;
            ts.longPressTimer = window.setTimeout(() => {
              const cur = touchStateRef.current;
              cur.longPressTimer = null;
              if (!cur.singleActive || cur.pinching || cur.moved) return;
              // Promote stationary 350ms hold on empty space into Marquee Box Selection!
              cur.longPressPromoted = true;
              try {
                navigator.vibrate?.(12);
              } catch {
                // ignore unsupported haptics
              }
              const liveRect = canvas.getBoundingClientRect();
              setLongPressRing({
                x: downClientX - liveRect.left,
                y: downClientY - liveRect.top,
              });
              window.setTimeout(() => setLongPressRing(null), 460);
              // Cleanly end Pan and begin live cyan Marquee Selection Box right under finger
              handleMouseUpRef.current(mkMouseEvt(cur.lastX, cur.lastY, 1, false));
              cur.singleButton = 0;
              cur.singleShift = false;
              handleMouseDownRef.current(mkMouseEvt(cur.lastX, cur.lastY, 0, false));
            }, 350);
          }
        }
        ts.singleButton = btn;
        ts.singleShift = shift;
        handleMouseDownRef.current(mkMouseEvt(t.clientX, t.clientY, btn, shift));
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      const ts = touchStateRef.current;
      const rect = canvas.getBoundingClientRect();

      if (e.touches.length >= 2 && ts.pinching) {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist1 = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const mx1 = (t0.clientX + t1.clientX) * 0.5 - rect.left;
        const my1 = (t0.clientY + t1.clientY) * 0.5 - rect.top;
        const rawNext = ts.zoom0 * (dist1 / ts.dist0);
        const nextZoom = Math.max(
          0.02,
          Math.min(60, rawNext >= 1 ? Number(rawNext.toFixed(2)) : Number(rawNext.toFixed(3)))
        );
        setZoom(nextZoom);
        setPan({
          x: mx1 - ts.lx0 * nextZoom,
          y: my1 + ts.ly0 * nextZoom,
        });
        return;
      }

      if (e.touches.length === 1 && ts.singleActive && !ts.pinching) {
        const t = e.touches[0];
        ts.lastX = t.clientX;
        ts.lastY = t.clientY;
        if (!ts.moved && Math.hypot(t.clientX - ts.startX, t.clientY - ts.startY) >= 8) {
          ts.moved = true;
          clearLongPress();
        }
        handleMouseMoveRef.current(mkMouseEvt(t.clientX, t.clientY, ts.singleButton, ts.singleShift));
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      clearLongPress();
      const ts = touchStateRef.current;
      if (ts.pinching) {
        if (e.touches.length < 2) {
          ts.pinching = false;
        }
        if (e.touches.length === 0) {
          ts.suppressUntilZero = false;
        }
        return;
      }
      if (ts.singleActive && e.touches.length === 0) {
        ts.singleActive = false;
        if (ts.wireDragging) {
          ts.wireDragging = false;
          if (ts.moved) {
            // Drag-to-Wire release: commit the live Manhattan wire segment & advance anchor!
            commitTouchWireEndRef.current(ts.lastX, ts.lastY);
          } else if (ts.wireStartedNearAnchor) {
            // Single tap right on existing wire anchor finishes the chain cleanly!
            setWireAnchor(null);
            setWireStartFlush(false);
          }
        } else {
          handleMouseUpRef.current(mkMouseEvt(ts.lastX, ts.lastY, ts.singleButton, ts.singleShift));
        }
        ts.longPressPromoted = false;
      }
      if (e.touches.length === 0) {
        ts.suppressUntilZero = false;
      }
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', onTouchEnd, { passive: false });
    return () => {
      clearLongPress();
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  const activeHandleForCursor =
    activeResizeHandle || hoveredResizeHandle || activeStretchEdge || hoveredStretchEdge;
  const resizeCursorClass =
    activeHandleForCursor === 'nw' || activeHandleForCursor === 'se'
      ? 'cursor-nwse-resize'
      : activeHandleForCursor === 'ne' || activeHandleForCursor === 'sw'
      ? 'cursor-nesw-resize'
      : activeHandleForCursor === 'n' || activeHandleForCursor === 's'
      ? 'cursor-ns-resize'
      : activeHandleForCursor === 'e' || activeHandleForCursor === 'w'
      ? 'cursor-ew-resize'
      : null;

  const selectedBox =
    selectedBoxIds.length === 1 && selectedInstanceIds.length === 0
      ? boxByIdMap.get(selectedBoxIds[0]) || null
      : null;

  const intersectingSameLayerIds = useMemo(
    () =>
      selectedBoxIds.length > 0 && selectedBoxIds.length <= 120
        ? findIntersectingSameLayerBoxIds(boxes, selectedBoxIds)
        : [],
    [boxes, selectedBoxIds]
  );

  const updateSelectedBoxGeometry = (
    updater: (b: { x1: number; y1: number; x2: number; y2: number; layer: LayerId }) => {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      layer: LayerId;
    }
  ) => {
    if (!selectedBox) return;
    const norm = {
      x1: Math.min(selectedBox.x1, selectedBox.x2),
      y1: Math.min(selectedBox.y1, selectedBox.y2),
      x2: Math.max(selectedBox.x1, selectedBox.x2),
      y2: Math.max(selectedBox.y1, selectedBox.y2),
      layer: selectedBox.layer,
    };
    const next = updater(norm);
    const updatedBoxes = boxes.map((b) =>
      b.id === selectedBox.id
        ? {
            ...b,
            layer: next.layer,
            x1: Math.min(next.x1, next.x2),
            y1: Math.min(next.y1, next.y2),
            x2: Math.max(next.x1 + 1, Math.max(next.x1, next.x2)),
            y2: Math.max(next.y1 + 1, Math.max(next.y1, next.y2)),
          }
        : b
    );
    onCommitBoxesMove(boxes, updatedBoxes);
  };

  const validOverlappingBoxes = useMemo(
    () =>
      overlappingBoxIds
        .map((id) => boxByIdMap.get(id))
        .filter((b): b is LayoutBox => Boolean(b)),
    [overlappingBoxIds, boxByIdMap]
  );

  const layoutDieBounds = useMemo(() => {
    let b = computeBoxesBounds(boxes);
    for (const inst of instances) {
      const ib = computeInstanceBounds(inst, cellLibrary);
      if (!ib) continue;
      if (!b) {
        b = { ...ib };
      } else {
        b = {
          x1: Math.min(b.x1, ib.x1),
          y1: Math.min(b.y1, ib.y1),
          x2: Math.max(b.x2, ib.x2),
          y2: Math.max(b.y2, ib.y2),
        };
      }
    }
    return b;
  }, [boxes, instances, cellLibrary]);
  const diePhysicalW = layoutDieBounds
    ? ((layoutDieBounds.x2 - layoutDieBounds.x1) * tech.lambdaUm).toFixed(2)
    : '0.00';
  const diePhysicalH = layoutDieBounds
    ? ((layoutDieBounds.y2 - layoutDieBounds.y1) * tech.lambdaUm).toFixed(2)
    : '0.00';
  const lambdaNm = Math.round(tech.lambdaUm * 1000);
  const minGateNm = Math.round(tech.layers.poly.minWidthLambda * tech.lambdaUm * 1000);
  const activeVdd = vddVoltage ?? tech.defaultVdd ?? 1.8;

  return (
    <div
      className="relative flex-1 h-full overflow-hidden bg-slate-950 select-none"
      style={{ backgroundColor: canvasColors?.bg ?? '#090d16' }}
    >
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => setShannonHoverTarget(null)}
        onDoubleClick={(e) => {
          if (activeTool === 'wire' && wireAnchor) {
            setWireAnchor(null);
            return;
          }
          // Double-click ANY hierarchical instance -> Live PCell Editor (for PCells) or Hierarchical Edit-in-Place (for regular subcells)!
          if (instances.length > 0) {
            const rawPt = screenToLambda(e.clientX, e.clientY, false);
            const hitInst = getHitInstanceAtPoint(rawPt);
            if (hitInst) {
              const hitMaster = cellLibrary[hitInst.cellId];
              if (hitMaster?.pcellParams && onUpdatePCellInstance) {
                setSelectedBoxIds([]);
                setSelectedLabelIds([]);
                setOverlappingBoxIds([]);
                syncSelectedInstances([hitInst.id]);
                setIsPCellEditorOpen(true);
                return;
              }
              if (onEnterEditInPlace) {
                const tile = findClickedArrayTile(hitInst, rawPt, cellLibrary);
                onEnterEditInPlace(hitInst, tile.col, tile.row);
                return;
              }
            }
          }
          // Double-click a grouped local PCell (e.g. Schematic-to-Layout MOSFET/Res/Cap) -> Live PCell Editor!
          if (activeSelectedPCellTarget?.targetType === 'group' && onUpdateGroupedPCell) {
            setIsPCellEditorOpen(true);
            return;
          }
          if (selectedBoxIds.length > 0) {
            handleSelectIntersectingSameLayer();
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
        className={`w-full h-full block touch-none ${
          isPanning
            ? 'cursor-grabbing'
            : shannonMode && shannonHoverTarget
            ? 'cursor-pointer'
            : resizeCursorClass
            ? resizeCursorClass
            : activeTool === 'draw' || activeTool === 'wire' || activeTool === 'ruler' || activeTool === 'cut'
            ? 'cursor-crosshair'
            : activeTool === 'probe'
            ? 'cursor-pointer'
            : 'cursor-default'
        }`}
      />

      {/* Dedicated transparent overlay <canvas> for Arcade Lab FX (zero main-canvas redraws!) */}
      <canvas
        ref={arcadeCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full block z-[5]"
      />

      {/* Top-Left Placement Bar, Active PDK Physical Scale HUD, or Studio Instruction Pill */}
      {placingCell ? (
        <div
          className={`absolute ${
            zenMode
              ? 'top-3 left-3 sm:top-auto sm:bottom-4 sm:left-1/2 sm:-translate-x-1/2'
              : 'top-3 left-3'
          } max-w-[calc(100%-24px)] sm:max-w-[92vw] flex items-center gap-2 bg-cyan-950/95 border border-cyan-400/80 rounded-xl px-3 py-1.5 shadow-2xl text-xs text-cyan-100 backdrop-blur-md z-20 flex-wrap`}
        >
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse" />
          <span className="font-bold text-cyan-200">
            {lang === 'en' ? `Placing: ${placingCell.name}` : `Yerleştiriliyor: ${placingCell.name}`}
          </span>
          <span className="text-cyan-300/90 hidden xl:inline">
            {lang === 'en'
              ? '• Left-Click: Place (Shift+Click: Multi) • Right-Click/Esc: Done'
              : '• Sol-Tık: Yerleştir (Shift+Tık: Çoklu) • Sağ-Tık/Esc: Bitir'}
          </span>
          <div className="flex items-center gap-1 ml-1">
            <button
              onClick={() => setPlaceTransform((t) => applyWorldOrthoAction(t, 'flipX'))}
              className="px-2 py-0.5 rounded bg-cyan-900 hover:bg-cyan-800 border border-cyan-500/50 text-[11px] font-semibold flex items-center gap-1"
              title={lang === 'en' ? 'Flip Horizontal (H)' : 'Yatay Aynala (H)'}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
              <span>H</span>
            </button>
            <button
              onClick={() => setPlaceTransform((t) => applyWorldOrthoAction(t, 'flipY'))}
              className="px-2 py-0.5 rounded bg-cyan-900 hover:bg-cyan-800 border border-cyan-500/50 text-[11px] font-semibold flex items-center gap-1"
              title={lang === 'en' ? 'Flip Vertical (V)' : 'Dikey Aynala (V)'}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
              <span>V</span>
            </button>
            <button
              onClick={() => setPlaceTransform((t) => applyWorldOrthoAction(t, 'rotate90'))}
              className="px-2 py-0.5 rounded bg-cyan-900 hover:bg-cyan-800 border border-cyan-500/50 text-[11px] font-semibold flex items-center gap-1"
              title={lang === 'en' ? 'Rotate 90° CW (R)' : '90° Döndür (R)'}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>R</span>
            </button>
            <button
              onClick={onCancelPlaceCell}
              className="px-2 py-0.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white text-[11px] font-bold ml-1"
            >
              {lang === 'en' ? 'Done (Esc)' : 'Bitir (Esc)'}
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`absolute ${
            isCompactMobile ? 'top-13 left-11 sm:left-14 right-2' : 'top-3 left-3 right-3'
          } flex flex-col items-start gap-1.5 z-20 pointer-events-none`}
        >
          {/* Hierarchical Edit-in-Place Breadcrumb Banner! */}
          {editStack.length > 0 && (
            <div className="pointer-events-auto max-w-[calc(100%-300px)] flex items-center gap-2 bg-cyan-950/95 border-2 border-cyan-400 rounded-xl px-2.5 py-1.5 shadow-2xl text-xs text-cyan-100 backdrop-blur-md">
              <Layers className="w-4 h-4 text-cyan-300 shrink-0 animate-pulse" />
              <div
                className="flex items-center gap-1 font-mono font-bold min-w-0 truncate"
                title={`TOP › ${editStack.map((fr) => `${fr.instanceName} (${fr.cellName})`).join(' › ')}`}
              >
                <span className="text-slate-400 shrink-0">TOP</span>
                {editStack.map((fr, idx) => (
                  <React.Fragment key={fr.instanceId + idx}>
                    <span className="text-cyan-500 shrink-0">›</span>
                    <span className={`truncate ${idx === editStack.length - 1 ? 'text-white' : 'text-cyan-300'}`}>
                      {fr.instanceName} ({fr.cellName})
                    </span>
                  </React.Fragment>
                ))}
              </div>
              {liveMasterInstanceCount > 1 && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[10px] font-bold whitespace-nowrap">
                  {liveMasterInstanceCount}{' '}
                  {lang === 'en' ? 'live' : 'canlı'}
                </span>
              )}
              <button
                onClick={() => onPopEditInPlace?.()}
                className="shrink-0 ml-0.5 flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[11px] shadow transition whitespace-nowrap"
                title={
                  lang === 'en'
                    ? 'Save & Pop Up one hierarchy level (Shift+X)'
                    : 'Kaydet ve bir üst hiyerarşi katına çık (Shift+X)'
                }
              >
                <CornerLeftUp className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'en' ? 'Pop Up (Shift+X)' : 'Üste Çık (Shift+X)'}</span>
              </button>
            </div>
          )}

          {/* Compact Physical Die Footprint & Grid Readout (full PDK specs live in Left ACTIVE PDK panel & tooltip) */}
          <button
            type="button"
            tabIndex={zenMode ? -1 : 0}
            aria-hidden={zenMode}
            onClick={() => onOpenTechModal?.()}
            className={`flex items-center gap-1.5 vlsi-instrument-pill hover:border-slate-500 rounded-md px-2 py-1 text-[11px] font-mono tabular-nums text-slate-300 transition-all duration-300 ease-out overflow-hidden cursor-pointer ${
              zenMode
                ? 'opacity-0 -translate-y-2.5 scale-95 pointer-events-none'
                : 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
            }`}
            title={
              lang === 'en'
                ? `${tech.name} • 1λ=${lambdaNm}nm • Lmin=${minGateNm}nm • VDD=${activeVdd}V${layoutDieBounds ? ` • Die: ${diePhysicalW}×${diePhysicalH}µm` : ''} — click to edit Tech/DRC`
                : `${tech.name} • 1λ=${lambdaNm}nm • Lmin=${minGateNm}nm • VDD=${activeVdd}V${layoutDieBounds ? ` • Alan: ${diePhysicalW}×${diePhysicalH}µm` : ''} — Teknoloji/DRC için tıklayın`
            }
          >
            {layoutDieBounds ? (
              <>
                <span className="text-slate-100 font-semibold whitespace-nowrap">
                  {Number(diePhysicalW) >= 1000 || Number(diePhysicalH) >= 1000
                    ? `${(Number(diePhysicalW) / 1000).toFixed(2)}×${(Number(diePhysicalH) / 1000).toFixed(2)} mm`
                    : `${diePhysicalW}×${diePhysicalH} µm`}
                </span>
                <span className="hidden 2xl:inline text-slate-600">·</span>
                <span className="hidden 2xl:inline text-slate-400 whitespace-nowrap">
                  1λ={lambdaNm}nm
                </span>
              </>
            ) : (
              <span className="text-slate-300 whitespace-nowrap">
                1λ={lambdaNm}nm · {activeVdd}V
              </span>
            )}
          </button>

          {/* Live Interactive Wire Routing & Auto-Via HUD Bar (Touch-ready ultra-compact strip on Mobile — fits cleanly inside 320px!) */}
          {activeTool === 'wire' && (
            <div
              className={`pointer-events-auto flex items-center bg-indigo-950/95 border border-indigo-400/75 rounded-xl shadow-2xl text-[11px] text-indigo-100 backdrop-blur-md ${
                isCompactMobile
                  ? 'gap-1 px-2 py-1 max-w-full overflow-x-auto vlsi-no-scrollbar flex-nowrap'
                  : 'gap-1.5 px-2.5 py-1.5 flex-wrap'
              }`}
            >
              <span
                className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-sm border border-white/50 shrink-0"
                style={{ backgroundColor: tech.layers[wireLayer]?.color }}
              />
              <span className="font-bold text-white whitespace-nowrap shrink-0 text-[10.5px] sm:text-[11px]">
                {isCompactMobile
                  ? wireLayer.replace('metal', 'M').toUpperCase()
                  : `${lang === 'en' ? 'Wire:' : 'Yol:'} ${wireLayer.toUpperCase()}`}
              </span>
              {!isCompactMobile && <span className="text-indigo-400 shrink-0">|</span>}
              {!isCompactMobile && <span className="text-indigo-200 font-mono">W:</span>}
              <button
                onClick={() => {
                  const minW = Math.max(2, tech.layers[wireLayer]?.minWidthLambda || 3);
                  const step = wireWidthStepFor(Math.max(minW, wireWidthLambda - 1));
                  setWireWidthOverride(Math.max(minW, wireWidthLambda - step));
                }}
                className="px-1.5 py-0.5 rounded bg-indigo-900 hover:bg-indigo-800 font-bold shrink-0"
                title={lang === 'en' ? 'Narrow wire ([ or Shift+Scroll)' : 'Hattı daralt ([ veya Shift+Tekerlek)'}
              >
                −
              </button>
              <span
                className="font-mono text-amber-300 font-bold whitespace-nowrap shrink-0 text-[10.5px] sm:text-[11px]"
                title={
                  lang === 'en'
                    ? `Current width: ${wireWidthLambda}λ = ${(wireWidthLambda * tech.lambdaUm).toFixed(2)} µm (EM Imax ≈ ${(wireWidthLambda * tech.lambdaUm * 1.1).toFixed(1)} mA) — Shift+Scroll or [ / ] to resize`
                    : `Genişlik: ${wireWidthLambda}λ = ${(wireWidthLambda * tech.lambdaUm).toFixed(2)} µm (EM Imax ≈ ${(wireWidthLambda * tech.lambdaUm * 1.1).toFixed(1)} mA) — Shift+Tekerlek veya [ / ]`
                }
              >
                {isCompactMobile
                  ? `${wireWidthLambda}λ`
                  : `${wireWidthLambda}λ (${(wireWidthLambda * tech.lambdaUm).toFixed(2)}µm)`}
              </span>
              <button
                onClick={() => {
                  const step = wireWidthStepFor(wireWidthLambda);
                  setWireWidthOverride(Math.min(MAX_WIRE_WIDTH_LAMBDA, wireWidthLambda + step));
                }}
                className="px-1.5 py-0.5 rounded bg-indigo-900 hover:bg-indigo-800 font-bold shrink-0"
                title={lang === 'en' ? 'Widen wire (] or Shift+Scroll)' : 'Hattı genişlet (] veya Shift+Tekerlek)'}
              >
                +
              </button>
              {/* Quick Wire Width Presets (Min / 2x / 4x / Power Rail) */}
              {(() => {
                const minW = Math.max(2, tech.layers[wireLayer]?.minWidthLambda || 3);
                const presets = [
                  { label: 'Min', w: minW },
                  { label: '2×', w: minW * 2 },
                  { label: '4×', w: minW * 4 },
                  { label: 'Rail', w: Math.max(12, minW * 5) },
                ];
                return (
                  <div className="hidden xl:flex items-center gap-0.5">
                    {presets.map((pr) => (
                      <button
                        key={pr.label}
                        onClick={() => setWireWidthOverride(Math.min(MAX_WIRE_WIDTH_LAMBDA, pr.w))}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition ${
                          wireWidthLambda === pr.w
                            ? 'bg-amber-500 text-slate-950 font-extrabold'
                            : 'bg-indigo-900/80 hover:bg-indigo-800 text-indigo-200'
                        }`}
                        title={`${pr.label} = ${pr.w}λ (${(pr.w * tech.lambdaUm).toFixed(2)} µm)`}
                      >
                        {pr.label}
                      </button>
                    ))}
                  </div>
                );
              })()}
              <span className="hidden 2xl:inline px-1.5 py-0.5 rounded bg-indigo-950/90 border border-indigo-700/70 text-[9.5px] font-mono text-indigo-300">
                Shift+Scroll
              </span>
              {!isCompactMobile && <span className="text-indigo-400 shrink-0">|</span>}
              <button
                onClick={() => handleWireStepDelta(-1)}
                disabled={availableRoutableLayers.indexOf(wireLayer) <= 0}
                className="flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 rounded bg-slate-900 hover:bg-indigo-800 disabled:opacity-35 border border-indigo-500/50 font-semibold whitespace-nowrap shrink-0"
                title={
                  lang === 'en'
                    ? 'Drop Auto-Via and step DOWN one routing layer (PageDown)'
                    : 'Otomatik Via bırak ve bir alt metal/poly katmanına in (PageDown)'
                }
              >
                <ArrowDown className="w-3 h-3 text-sky-300" />
                <span>{isCompactMobile ? 'V' : lang === 'en' ? 'Via Down' : 'Via İn'}</span>
                {!isCompactMobile && (
                  <kbd className="ml-0.5 px-1 py-0 rounded bg-indigo-950/90 border border-indigo-600/50 text-[9px] font-mono text-sky-300">
                    PgDn
                  </kbd>
                )}
              </button>
              <button
                onClick={() => handleWireStepDelta(1)}
                disabled={
                  wireLayer !== 'ndiff' &&
                  wireLayer !== 'pdiff' &&
                  availableRoutableLayers.indexOf(wireLayer) >=
                    availableRoutableLayers.length - 1
                }
                className="flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 rounded bg-slate-900 hover:bg-indigo-800 disabled:opacity-35 border border-indigo-500/50 font-semibold whitespace-nowrap shrink-0"
                title={
                  lang === 'en'
                    ? 'Drop Auto-Via and step UP one routing layer (PageUp)'
                    : 'Otomatik Via bırak ve bir üst metal katmanına çık (PageUp)'
                }
              >
                <ArrowUp className="w-3 h-3 text-emerald-300" />
                <span>
                  {wireLayer === 'ndiff' || wireLayer === 'pdiff'
                    ? 'M1'
                    : isCompactMobile
                    ? 'V'
                    : lang === 'en'
                    ? 'Via Up'
                    : 'Via Çık'}
                </span>
                {!isCompactMobile && (
                  <kbd className="ml-0.5 px-1 py-0 rounded bg-indigo-950/90 border border-indigo-600/50 text-[9px] font-mono text-emerald-300">
                    PgUp
                  </kbd>
                )}
              </button>
              <button
                onClick={() => setWireBendMode((m) => (m === 'hv' ? 'vh' : 'hv'))}
                className="px-1.5 sm:px-2 py-0.5 rounded bg-slate-900 hover:bg-indigo-800 border border-indigo-500/40 font-mono whitespace-nowrap shrink-0 text-[10.5px]"
                title={lang === 'en' ? 'Flip Manhattan corner (Space)' : 'Köşe yönünü çevir (Space)'}
              >
                {wireBendMode === 'hv' ? 'H→V' : 'V→H'}
              </button>
              {!isCompactMobile && (
                <button
                  onClick={() => setWireAutoPick((v) => !v)}
                  className={`px-2 py-0.5 rounded border font-semibold transition ${
                    wireAutoPick
                      ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                  }`}
                  title={
                    lang === 'en'
                      ? 'Smart Wire Continue Mode: click any existing metal/poly/diff shape (or press W while selected) to auto-adopt its layer, width & centerline'
                      : 'Akıllı Yol Devam Modu: mevcut bir metal/poly/difüzyona tıklayınca (veya seçiliyken W tuşuna basınca) katman, genişlik ve merkez eksenini otomatik alıp devam eder'
                  }
                >
                  {lang === 'en'
                    ? `Continue: ${wireAutoPick ? 'ON' : 'OFF'}`
                    : `Devam: ${wireAutoPick ? 'AÇIK' : 'KAPALI'}`}
                </button>
              )}
              <button
                onClick={() => setSmartPinAssist((v) => !v)}
                data-testid="smart-pin-magnet-toggle"
                className={`flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded border font-semibold whitespace-nowrap shrink-0 transition ${
                  altBypassHeld
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : smartPinAssist
                    ? 'bg-teal-500/20 border-teal-400/70 text-teal-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                }`}
                title={
                  lang === 'en'
                    ? 'Smart Pin Magnet & Auto-Via: highlights open PCell/Subcell ports, snaps wires with DRC-clean Contact/Via stacks, and guards against net shorts (Hold Alt to bypass temporarily)'
                    : 'Akıllı Pin Mıknatısı & Oto-Via: açık PCell/Subcell portlarını gösterir, DRC uyumlu Contact/Via yığınıyla otomatik bağlar ve kısa devreleri önler (Geçici kapatmak için Alt basılı tutun)'
                }
              >
                <Magnet className="w-3 h-3 shrink-0" />
                <span>
                  {altBypassHeld
                    ? lang === 'en'
                      ? 'Alt: Free'
                      : 'Alt: Serbest'
                    : isCompactMobile
                    ? smartPinAssist
                      ? 'Pin'
                      : 'Off'
                    : lang === 'en'
                    ? `Magnet: ${smartPinAssist ? 'ON' : 'OFF'}`
                    : `Mıknatıs: ${smartPinAssist ? 'AÇIK' : 'KAPALI'}`}
                </span>
              </button>
              {wireAnchor && (
                <button
                  onClick={() => {
                    setWireAnchor(null);
                    setWireStartFlush(false);
                    setWireStartViaBoxes([]);
                  }}
                  className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold whitespace-nowrap shrink-0"
                >
                  {isCompactMobile ? '✓' : lang === 'en' ? 'Done' : 'Bitir'}
                </button>
              )}
            </div>
          )}

          {/* Non-Blocking Floating Quick-Stitch Chip (appears briefly when a dropped PCell/Subcell aligns near open ports!) */}
          {pendingDropStitch && pendingDropStitch.pairs.length > 0 && !placingCell && (
            <div
              data-testid="smart-pin-stitch-chip"
              className="pointer-events-auto flex items-center gap-2 bg-emerald-950/95 border border-emerald-400/80 rounded-xl px-2.5 py-1.5 shadow-2xl text-[11.5px] text-emerald-100 backdrop-blur-md"
            >
              <Zap className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="font-semibold whitespace-nowrap">
                {lang === 'en' ? pendingDropStitch.summaryEn : pendingDropStitch.summaryTr}
              </span>
              <button
                type="button"
                data-testid="smart-pin-stitch-confirm"
                onClick={commitPendingDropStitch}
                className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px] shadow transition whitespace-nowrap"
              >
                <span>{lang === 'en' ? 'Connect' : 'Bağla'}</span>
                {!isCompactMobile && (
                  <kbd className="px-1 py-0 rounded bg-emerald-950/25 text-[9.5px] font-mono">
                    Enter
                  </kbd>
                )}
              </button>
              <button
                type="button"
                onClick={() => offerDropStitch(null)}
                className="p-0.5 rounded hover:bg-emerald-900/80 text-emerald-300/80 hover:text-white transition"
                aria-label={lang === 'en' ? 'Dismiss stitch suggestion' : 'Öneriyi kapat'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Live Selected Wire Width Bar (Desktop only — mobile uses compact bottom selection action bar!) */}
          {!isCompactMobile && activeTool === 'select' && selectedBoxIds.length > 0 && (() => {
            const firstBox = boxByIdMap.get(selectedBoxIds[0]);
            if (!firstBox) return null;
            const bw = Math.abs(firstBox.x2 - firstBox.x1);
            const bh = Math.abs(firstBox.y2 - firstBox.y1);
            const curW = Math.round(Math.min(bw, bh));
            const minW = Math.max(2, tech.layers[firstBox.layer]?.minWidthLambda || 3);
            return (
              <div className="pointer-events-auto flex items-center gap-1.5 bg-slate-900/95 border border-sky-500/60 rounded-xl px-2.5 py-1 shadow-xl text-[11px] text-slate-100 backdrop-blur-md">
                <span
                  className="w-2.5 h-2.5 rounded-sm border border-white/40 shrink-0"
                  style={{ backgroundColor: tech.layers[firstBox.layer]?.color }}
                />
                <span className="font-bold text-sky-300">
                  {lang === 'en' ? 'Width:' : 'Genişlik:'}
                </span>
                <button
                  onClick={() => handleResizeSelectedWireWidth(-1, false)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 font-bold"
                  title={lang === 'en' ? 'Narrow selected line ([ or Shift+Scroll)' : 'Seçili hattı daralt ([ veya Shift+Tekerlek)'}
                >
                  −
                </button>
                <span className="font-mono text-amber-300 font-bold">
                  {curW}λ ({(curW * tech.lambdaUm).toFixed(2)}µm)
                </span>
                <button
                  onClick={() => handleResizeSelectedWireWidth(1, false)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 font-bold"
                  title={lang === 'en' ? 'Widen selected line (] or Shift+Scroll)' : 'Seçili hattı genişlet (] veya Shift+Tekerlek)'}
                >
                  +
                </button>
                <button
                  onClick={() => handleResizeSelectedWireWidth(minW, true)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300"
                >
                  Min
                </button>
                <button
                  onClick={() => handleResizeSelectedWireWidth(minW * 2, true)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300"
                >
                  2×
                </button>
                <button
                  onClick={() => handleResizeSelectedWireWidth(Math.max(12, minW * 4), true)}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300"
                >
                  Rail
                </button>
                <span className="hidden xl:inline text-[10px] text-slate-400 font-mono">
                  ([ / ] · Shift+Scroll)
                </span>
              </div>
            );
          })()}

        </div>
      )}

      {/* Floating Toast Notification (positioned cleanly below top Wire HUD) */}
      {canvasToast && (
        <div className="absolute top-[112px] left-1/2 -translate-x-1/2 bg-slate-900/95 border border-sky-400/70 text-sky-200 px-3.5 py-1.5 rounded-full text-xs font-semibold shadow-2xl backdrop-blur-md pointer-events-none z-20">
          {canvasToast}
        </div>
      )}

      {/* Top-Right Zoom, Fit, Paste & Merge Controls (smoothly dissolves in Zen Mode) */}
      <div
        aria-hidden={zenMode}
        className={`absolute top-3 right-3 flex items-center gap-1 vlsi-instrument-pill rounded-lg px-1.5 py-1 text-[11px] text-slate-200 z-40 transition-all duration-300 ease-out ${
          zenMode
            ? 'opacity-0 -translate-y-2.5 scale-95 pointer-events-none'
            : 'opacity-100 translate-y-0 scale-100'
        }`}
      >
        {clipboard && (
          <>
            <button
              onClick={() => handlePasteClipboard(false)}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-semibold transition cursor-pointer"
              title={
                lang === 'en'
                  ? `Paste ${clipboard.boxes.length} copied box(es) (Ctrl+V)`
                  : `Kopyalanan ${clipboard.boxes.length} kutuyu yapıştır (Ctrl+V)`
              }
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Paste' : 'Yapıştır'}</span>
            </button>
            <div className="h-4 w-px bg-slate-700/80 mx-0.5" />
          </>
        )}
        <button
          onClick={() => handleInsertMultiViaArray(true)}
          className={`px-2 py-1 rounded-md font-semibold inline-flex items-center gap-1 border transition cursor-pointer ${
            viaArrayMode
              ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-sm'
              : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700/80 hover:border-amber-400/50 text-slate-100'
          }`}
          title={
            lang === 'en'
              ? 'Smart Multi-Via Array (Shortcut: O) — click to enter interactive Via Array placement mode (or hover any overlap & press O)'
              : 'Akıllı Çoklu Via Dizisi (Kısayol: O) — etkileşimli Via Dizisi modunu açar (veya kesişim üzerinde O tuşuna basın)'
          }
        >
          <Sparkles className={`w-3 h-3 ${viaArrayMode ? 'text-slate-950' : 'text-amber-400'}`} />
          <span>
            {viaArrayMode
              ? lang === 'en'
                ? 'Via: ON'
                : 'Via: AÇIK'
              : lang === 'en'
              ? 'Via (O)'
              : 'Via (O)'}
          </span>
        </button>
        {persistentRulers.length > 0 && (
          <button
            onClick={() => {
              setPersistentRulers([]);
              setRulerRect(null);
            }}
            className="px-2 py-1 rounded-md bg-amber-600/20 hover:bg-amber-600/35 border border-amber-400/50 text-amber-200 font-semibold transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Clear all persistent rulers (Shift+K)'
                : 'Tüm kalıcı cetvelleri temizle (Shift+K)'
            }
          >
            {lang === 'en'
              ? `Clear Rulers (${persistentRulers.length})`
              : `Cetvel Sil (${persistentRulers.length})`}
          </button>
        )}
        {instances.length > 0 && onToggleHierarchyDisplayMode && (
          <button
            onClick={() =>
              onToggleHierarchyDisplayMode(
                hierarchyDisplayMode === 'expanded' ? 'bbox' : 'expanded'
              )
            }
            className="px-2 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/80 hover:border-cyan-400/50 text-cyan-300 font-mono font-semibold transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Toggle Hierarchy Display: Expanded (Shift+F) vs. Bounding Boxes Only (Ctrl+F)'
                : 'Hiyerarşi Görünümü: Tam Açık (Shift+F) / Çerçeve Kutusu (Ctrl+F)'
            }
          >
            {hierarchyDisplayMode === 'expanded' ? 'Shift+F' : 'BBox'}
          </button>
        )}
        <button
          onClick={handleMergeSameLayer}
          className="px-2 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/80 hover:border-emerald-500/50 text-emerald-300 font-semibold whitespace-nowrap transition cursor-pointer"
          title={
            lang === 'en'
              ? 'Merge intersecting/touching rectangles on the same layer (Shortcut: M)'
              : 'Aynı katmanda kesişen/değen kutuları birleştir — Merge (Kısayol: M)'
          }
        >
          {lang === 'en' ? 'Merge' : 'Birleştir'}
        </button>
        <div className="h-4 w-px bg-slate-700/80 mx-0.5" />
        <button
          onClick={() =>
            setZoom((z) => {
              const next = z * 1.25;
              return Math.min(
                60,
                next >= 4 ? Math.round(next) : next >= 1 ? Number(next.toFixed(2)) : Number(next.toFixed(3))
              );
            })
          }
          className="w-6 h-6 inline-flex items-center justify-center rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/70 font-semibold text-slate-100 transition cursor-pointer"
          title={lang === 'en' ? 'Zoom In (Scroll Wheel)' : 'Yakınlaştır (Mouse Tekerleği)'}
          aria-label={lang === 'en' ? 'Zoom In' : 'Yakınlaştır'}
        >
          +
        </button>
        <span className="min-w-[38px] text-center px-1 font-mono tabular-nums text-sky-400 font-semibold whitespace-nowrap">
          {zoom >= 4 ? Math.round(zoom) : zoom >= 1 ? zoom.toFixed(1) : zoom >= 0.1 ? zoom.toFixed(2) : zoom.toFixed(3)}px
        </span>
        {activeLodTier > 0 &&
          layerRenderCache.totalBoxCount + instanceRenderCache.totalInstanceBoxes > 120 && (
            <div className="relative">
              <button
                type="button"
                data-testid="canvas-lod-badge"
                onClick={() => setShowLodHelp((v) => !v)}
                title={
                  lang === 'en'
                    ? `LOD ${activeLodTier} (${activeLodTier >= 2 ? 'Overview' : 'Balanced'}): sub-pixel shapes are simplified for 60 FPS. Zoom in ≥ 8.5px/λ for full LOD 0 transistor detail, or click for info.`
                    : `LOD ${activeLodTier} (${activeLodTier >= 2 ? 'Özet' : 'Dengeli'}): 60 FPS için alt-piksel detaylar sadeleştirildi. Tam LOD 0 transistör detayı için ≥ 8.5px/λ yakınlaştırın (bilgi için tıklayın).`
                }
                className="px-1.5 py-0.5 rounded bg-emerald-950/90 hover:bg-emerald-900 border border-emerald-500/45 text-[11px] font-mono tabular-nums font-bold text-emerald-300 whitespace-nowrap cursor-pointer"
              >
                LOD {activeLodTier} ?
              </button>
              {showLodHelp && (
                <div className="absolute top-full right-0 mt-1.5 w-72 p-3 rounded-xl bg-slate-950/95 border border-emerald-500/45 shadow-2xl text-[11px] text-slate-200 space-y-1.5 z-50 leading-relaxed">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-300 font-mono">
                      {lang === 'en'
                        ? `LOD ${activeLodTier} — ${activeLodTier >= 2 ? 'Chip Overview' : 'Balanced Detail'}`
                        : `LOD ${activeLodTier} — ${activeLodTier >= 2 ? 'Çip Özeti' : 'Dengeli Detay'}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLodHelp(false)}
                      className="text-slate-400 hover:text-white text-xs px-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                  <p className="text-slate-300">
                    {lang === 'en'
                      ? 'At wide chip zoom (< 8.5px/λ), tiny sub-pixel gates & vias are simplified to keep 60 FPS smooth.'
                      : 'Geniş çip görünümünde (< 8.5px/λ), 60 FPS akıcılık için alt-piksel kapı ve via detayları sadeleştirilir.'}
                  </p>
                  <p className="text-sky-200/95">
                    {lang === 'en'
                      ? 'To see transistors in full LOD 0 detail: scroll in deeper (≥ 8.5px/λ), click any transistor in the Circuit → MOSFETs tab to jump straight to it, or import a single subcell from your GDS.'
                      : 'Transistörleri tam LOD 0 detayda görmek için: daha derine yakınlaştırın (≥ 8.5px/λ), sağdaki Devre → MOSFETs listesinden bir transistöre tıklayıp doğrudan üzerine zıplayın, ya da GDS’ten tek bir alt hücre açın.'}
                  </p>
                </div>
              )}
            </div>
          )}
        <button
          onClick={() =>
            setZoom((z) => {
              const next = z * 0.8;
              return Math.max(
                0.02,
                next >= 4 ? Math.round(next) : next >= 1 ? Number(next.toFixed(2)) : Number(next.toFixed(3))
              );
            })
          }
          className="w-6 h-6 inline-flex items-center justify-center rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/70 font-semibold text-slate-100 transition cursor-pointer"
          title={lang === 'en' ? 'Zoom Out (Scroll Wheel)' : 'Uzaklaştır (Mouse Tekerleği)'}
          aria-label={lang === 'en' ? 'Zoom Out' : 'Uzaklaştır'}
        >
          −
        </button>
        <div className="h-4 w-px bg-slate-700/80 mx-0.5" />
        <button
          onClick={fitViewToLayout}
          className="px-2 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/70 text-slate-100 font-semibold whitespace-nowrap transition cursor-pointer"
          title={
            lang === 'en'
              ? 'Fit layout to screen (Shortcut: F)'
              : 'Çizimi Ekrana Sığdır (Kısayol: F)'
          }
        >
          {lang === 'en' ? 'Fit' : 'Sığdır'}
        </button>
      </div>

      {/* Bottom Selected Rectangle / Multi-Unit Inspector — Dedicated Guaranteed-Visible Compact Bar on Mobile (ABOVE bottom dock & browser bar!) */}
      {!placingCell &&
        !spiceReplayFrame &&
        (selectedBoxIds.length > 0 ||
          selectedInstanceIds.length > 1 ||
          (selectedInstanceIds.length === 1 && selectedGroupIds.length > 0)) && isCompactMobile && (
        <div className="absolute vlsi-bottom-above-dock left-2 right-2 z-30 flex flex-col gap-1.5 pointer-events-none">
          {/* Expandable Mini W/H/Layer Editor on Mobile */}
          {showMobileGeoEdit && selectedBox && (() => {
            const bw = Math.max(1, Math.abs(selectedBox.x2 - selectedBox.x1));
            const bh = Math.max(1, Math.abs(selectedBox.y2 - selectedBox.y1));
            return (
              <div className="pointer-events-auto mx-auto w-full max-w-md bg-slate-900/95 border border-sky-500/60 rounded-xl px-2.5 py-2 shadow-2xl text-[11px] text-slate-100 backdrop-blur-md flex items-center justify-between gap-2 flex-wrap">
                <select
                  value={selectedBox.layer}
                  onChange={(e) =>
                    updateSelectedBoxGeometry((b) => ({
                      ...b,
                      layer: e.target.value as LayerId,
                    }))
                  }
                  className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-100 max-w-[130px]"
                >
                  {getActiveLayersForTech(tech).map((lid) => (
                    <option key={lid} value={lid}>
                      {getLayerDisplayName(tech.layers[lid], lang)}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg px-1.5 py-0.5">
                  <span className="text-slate-400 font-mono">W</span>
                  <button
                    onClick={() => updateSelectedBoxGeometry((b) => ({ ...b, x2: Math.max(b.x1 + 1, b.x2 - 1) }))}
                    className="px-1.5 py-0.5 rounded bg-slate-800 font-bold"
                  >
                    −
                  </button>
                  <span className="font-mono text-amber-300 font-bold min-w-[24px] text-center">{bw}λ</span>
                  <button
                    onClick={() => updateSelectedBoxGeometry((b) => ({ ...b, x2: b.x2 + 1 }))}
                    className="px-1.5 py-0.5 rounded bg-slate-800 font-bold"
                  >
                    +
                  </button>
                </div>
                <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg px-1.5 py-0.5">
                  <span className="text-slate-400 font-mono">H</span>
                  <button
                    onClick={() => updateSelectedBoxGeometry((b) => ({ ...b, y2: Math.max(b.y1 + 1, b.y2 - 1) }))}
                    className="px-1.5 py-0.5 rounded bg-slate-800 font-bold"
                  >
                    −
                  </button>
                  <span className="font-mono text-amber-300 font-bold min-w-[24px] text-center">{bh}λ</span>
                  <button
                    onClick={() => updateSelectedBoxGeometry((b) => ({ ...b, y2: b.y2 + 1 }))}
                    className="px-1.5 py-0.5 rounded bg-slate-800 font-bold"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Overlapping Layers Quick Switcher on Mobile */}
          {selectedBox && validOverlappingBoxes.length > 1 && (
            <div className="pointer-events-auto mx-auto max-w-full flex items-center gap-1 overflow-x-auto vlsi-no-scrollbar bg-slate-950/90 border border-slate-700/70 rounded-full px-2 py-1 text-[10.5px] backdrop-blur-md">
              {validOverlappingBoxes.map((ob) => {
                const lDef = getLayerDefSafe(tech, ob.layer);
                const isCur = ob.id === selectedBox.id;
                return (
                  <button
                    key={ob.id}
                    onClick={() => setSelectedBoxIds([ob.id])}
                    className={`shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-full border transition ${
                      isCur
                        ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold'
                        : 'bg-slate-800/90 border-slate-700 text-slate-300'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: lDef.color }} />
                    <span>{getLayerDisplayName(lDef, lang)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Primary Single-Row Mobile Selection Action Pill — DELETE ALWAYS FIRST & UNCLIPPED! */}
          <div className="pointer-events-auto mx-auto max-w-full flex items-center gap-1 overflow-x-auto vlsi-no-scrollbar bg-slate-900/95 border border-amber-400/80 rounded-2xl px-1.5 py-1 shadow-2xl text-[11px] text-slate-100 backdrop-blur-md">
            {activeSelectedPCellTarget?.targetType === 'group' && onUpdateGroupedPCell && (
              <button
                type="button"
                data-testid="edit-pcell-btn"
                onClick={() => setIsPCellEditorOpen((v) => !v)}
                className={`shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-bold shadow-sm transition ${
                  isPCellEditorOpen
                    ? 'bg-fuchsia-600 text-white'
                    : 'bg-fuchsia-700 hover:bg-fuchsia-600 text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'PCell' : 'PCell'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (onDeleteSelection) {
                  onDeleteSelection(selectedBoxIds, selectedLabelIds, selectedInstanceIds);
                } else {
                  if (selectedBoxIds.length > 0) onDeleteBoxIds(selectedBoxIds);
                  if (selectedInstanceIds.length > 0 && onUpdateInstances) {
                    const delSet = new Set(selectedInstanceIds);
                    onUpdateInstances(instances.filter((i) => !delSet.has(i.id)));
                  }
                  for (const lid of selectedLabelIds) onDeleteLabel(lid);
                }
                setSelectedBoxIds([]);
                syncSelectedInstances([]);
                setSelectedLabelIds([]);
                setOverlappingBoxIds([]);
                setShowMobileGeoEdit(false);
              }}
              className="shrink-0 flex items-center gap-1 px-2 py-1.5 rounded-xl bg-rose-600 active:bg-rose-500 text-white font-bold shadow-md"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {lang === 'en' ? 'Del' : 'Sil'}
                {selectedBoxIds.length + selectedInstanceIds.length > 1
                  ? ` (${selectedBoxIds.length + selectedInstanceIds.length})`
                  : ''}
              </span>
            </button>

            {showTouchMultiUi && (
              <button
                type="button"
                data-testid="mobile-layout-multi-toggle"
                onClick={() => setMobileMultiSelect((v) => !v)}
                className={`shrink-0 flex items-center gap-1 px-1.5 py-1.5 rounded-xl border font-bold text-[11px] transition ${
                  mobileMultiSelect
                    ? 'bg-cyan-400 border-cyan-300 text-slate-950 shadow shadow-cyan-500/40'
                    : 'bg-slate-800 border-slate-700 text-cyan-300'
                }`}
                title={
                  lang === 'en'
                    ? 'Multi-Select Mode: drag marquee box or tap shapes to add/remove'
                    : 'Çoklu Seçim Modu: kutu çiz veya elemanlara dokunarak ekle/çıkar'
                }
              >
                <BoxSelect className="w-3.5 h-3.5" />
                <span>{mobileMultiSelect ? (lang === 'en' ? 'Multi' : 'Çoklu') : '+'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDuplicateSelection}
              className="shrink-0 p-1.5 rounded-xl bg-slate-800 border border-slate-700 text-amber-300"
              title={lang === 'en' ? 'Duplicate' : 'Çoğalt'}
            >
              <CopyPlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleTransform('rotate90')}
              className="shrink-0 p-1.5 rounded-xl bg-slate-800 border border-slate-700 text-amber-300"
              title={lang === 'en' ? 'Rotate 90°' : '90° Döndür'}
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleTransform('flipX')}
              className="shrink-0 p-1.5 rounded-xl bg-slate-800 border border-slate-700 text-sky-300"
              title={lang === 'en' ? 'Flip H' : 'Aynala'}
            >
              <FlipHorizontal2 className="w-4 h-4" />
            </button>
            {selectedBoxIds.length + selectedInstanceIds.length >= 2 && (
              <button
                type="button"
                onClick={handleGroupSelection}
                className="shrink-0 p-1.5 rounded-xl bg-slate-800 border border-slate-700 text-emerald-300"
                title={lang === 'en' ? 'Group Selection' : 'Seçimi Grupla'}
              >
                <Group className="w-4 h-4" />
              </button>
            )}
            {selectedBox && CONTINUABLE_LAYERS.includes(selectedBox.layer) && (
              <button
                type="button"
                onClick={() => {
                  const info = computeContinueFromBox(selectedBox, hoverPoint, tech);
                  onActiveLayerChange?.(info.layer);
                  setWireWidthOverride(info.width);
                  setWireBendMode(info.bendMode);
                  setWireAnchor(info.anchor);
                  setSelectedBoxIds([]);
                  setSelectedLabelIds([]);
                  setOverlappingBoxIds([]);
                  setShowMobileGeoEdit(false);
                  onActiveToolChange?.('wire');
                }}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold"
              >
                <Route className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Wire' : 'Yol'}</span>
              </button>
            )}
            {selectedBox && (
              <button
                type="button"
                onClick={() => setShowMobileGeoEdit((v) => !v)}
                className={`shrink-0 px-2 py-1.5 rounded-xl border font-mono text-[11px] font-bold ${
                  showMobileGeoEdit
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-sky-300'
                }`}
              >
                {Math.max(1, Math.abs(selectedBox.x2 - selectedBox.x1))}×{Math.max(1, Math.abs(selectedBox.y2 - selectedBox.y1))}λ
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedBoxIds([]);
                syncSelectedInstances([]);
                setSelectedLabelIds([]);
                setOverlappingBoxIds([]);
                setShowMobileGeoEdit(false);
                setMobileMultiSelect(false);
              }}
              className="shrink-0 px-2 py-1.5 rounded-xl bg-slate-800 text-slate-300 font-bold"
              aria-label="Deselect"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Compact Mobile Multi-Select Pill — ONLY on genuine touch devices (never on PC with mouse/keyboard!) */}
      {showTouchMultiUi &&
        activeTool === 'select' &&
        !placingCell &&
        selectedBoxIds.length === 0 &&
        selectedInstanceIds.length === 0 &&
        selectedLabelIds.length === 0 && (
          <div className="absolute vlsi-bottom-above-dock left-1/2 -translate-x-1/2 z-20 pointer-events-none max-w-[calc(100vw-20px)]">
            <div
              data-testid="mobile-layout-multi-pill"
              className={`pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full border shadow-xl backdrop-blur-md text-[11px] transition ${
                mobileMultiSelect
                  ? 'bg-cyan-950/95 border-cyan-400/80 text-cyan-100'
                  : 'bg-slate-900/85 border-slate-700/70 text-slate-300'
              }`}
            >
              <button
                type="button"
                data-testid="mobile-layout-multi-toggle"
                onClick={() => setMobileMultiSelect((v) => !v)}
                className="flex items-center gap-1.5 font-bold whitespace-nowrap"
              >
                <BoxSelect className={`w-3.5 h-3.5 ${mobileMultiSelect ? 'text-cyan-300' : 'text-sky-400'}`} />
                <span>
                  {mobileMultiSelect
                    ? lang === 'en'
                      ? 'Multi: Drag Box / Tap'
                      : 'Çoklu: Kutu Çiz / Dokun'
                    : lang === 'en'
                    ? 'Multi-Select'
                    : 'Çoklu Seç'}
                </span>
              </button>
              {mobileMultiSelect && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBoxIds(boxes.map((b) => b.id));
                      syncSelectedInstances(instances.map((i) => i.id));
                      setSelectedLabelIds(labels.map((l) => l.id));
                    }}
                    className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 text-cyan-200 font-bold"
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
                </>
              )}
            </div>
          </div>
        )}

      {/* Figma/Miro-style Long-Press Marquee Activation Halo */}
      {longPressRing && (
        <div
          className="pointer-events-none absolute z-30 w-12 h-12 -ml-6 -mt-6 rounded-full border-2 border-cyan-300 bg-cyan-400/20 animate-ping"
          style={{ left: longPressRing.x, top: longPressRing.y }}
        />
      )}

      {/* Desktop Bottom Selected Rectangle / Multi-Unit Inspector, Alignment, Copy/Paste, Transform & Group Controls */}
      {!placingCell &&
        !spiceReplayFrame &&
        (selectedBoxIds.length > 0 ||
          selectedInstanceIds.length > 1 ||
          (selectedInstanceIds.length === 1 && selectedGroupIds.length > 0)) && !isCompactMobile && (
        <div className="absolute bottom-3 left-3 right-3 max-w-5xl mx-auto bg-slate-900/95 border border-amber-400/70 rounded-xl px-3.5 py-2.5 shadow-2xl text-xs text-slate-100 backdrop-blur-md flex flex-col gap-2 z-10">
          {/* Row 0: Copy / Paste / Duplicate / Array • Transform • Align & Distribute • Group / Flatten / Save Cell */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap border-b border-slate-800 pb-2">
            {/* Clipboard & Array + Live PCell + Continue Wire */}
            <div className="flex items-center gap-1 flex-wrap">
              {activeSelectedPCellTarget?.targetType === 'group' && onUpdateGroupedPCell && (
                <>
                  <button
                    type="button"
                    data-testid="edit-pcell-btn"
                    onClick={() => setIsPCellEditorOpen((v) => !v)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold shadow-sm transition cursor-pointer ${
                      isPCellEditorOpen
                        ? 'bg-fuchsia-600 text-white ring-2 ring-fuchsia-300/60'
                        : 'bg-fuchsia-700 hover:bg-fuchsia-600 text-white'
                    }`}
                    title={
                      lang === 'en'
                        ? 'Edit live PCell parameters (fingers, W/L, dummy gates, guard ring, strips...)'
                        : 'Canlı PCell parametrelerini düzenle (parmak, W/L, dummy kapı, koruma halkası...)'
                    }
                  >
                    <Sliders className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'en' ? 'Edit PCell' : 'PCell Düzenle'}</span>
                  </button>
                  {activeSelectedPCellTarget.params.kind === 'mosfet' && (() => {
                    const mp = activeSelectedPCellTarget.params;
                    return (
                      <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-950 border border-fuchsia-500/45 text-[10.5px] font-mono">
                        <span className="text-fuchsia-300 font-bold mr-0.5">NF</span>
                        <button
                          type="button"
                          data-testid="inline-pcell-nf-dec"
                          disabled={mp.fingers <= 1}
                          onClick={() =>
                            handleApplyActivePCellParams({
                              ...mp,
                              fingers: Math.max(1, mp.fingers - 1),
                              routeSdMetal: mp.fingers - 1 > 1 ? true : mp.routeSdMetal,
                            })
                          }
                          className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-100 font-bold cursor-pointer"
                        >
                          −
                        </button>
                        <span className="px-1 text-amber-300 font-bold">{mp.fingers}</span>
                        <button
                          type="button"
                          data-testid="inline-pcell-nf-inc"
                          disabled={mp.fingers >= 16}
                          onClick={() =>
                            handleApplyActivePCellParams({
                              ...mp,
                              fingers: Math.min(16, mp.fingers + 1),
                              routeSdMetal: true,
                            })
                          }
                          className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-100 font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    );
                  })()}
                </>
              )}
              {(() => {
                let contBox: LayoutBox | undefined;
                for (let i = selectedBoxIds.length - 1; i >= 0; i--) {
                  const candidate = boxByIdMap.get(selectedBoxIds[i]);
                  if (candidate && CONTINUABLE_LAYERS.includes(candidate.layer)) {
                    contBox = candidate;
                    break;
                  }
                }
                if (!contBox) return null;
                return (
                  <button
                    onClick={() => {
                      const info = computeContinueFromBox(contBox, hoverPoint, tech);
                      onActiveLayerChange?.(info.layer);
                      setWireWidthOverride(info.width);
                      setWireBendMode(info.bendMode);
                      setWireAnchor(info.anchor);
                      setSelectedBoxIds([]);
                      setSelectedLabelIds([]);
                      setOverlappingBoxIds([]);
                      onActiveToolChange?.('wire');
                      const lName = getLayerDisplayName(tech.layers[info.layer], lang);
                      showToast(
                        lang === 'en'
                          ? `Continuing ${lName} (W=${info.width}λ)`
                          : `${lName} (W=${info.width}λ) yolundan devam ediliyor`
                      );
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold shadow-sm transition cursor-pointer"
                    title={
                      lang === 'en'
                        ? 'Extend / continue routing from this selected shape using its exact layer, width & centerline (Shortcut: W)'
                        : 'Seçili şeklin katmanını, genişliğini ve merkez eksenini alıp yol çizmeye devam et (Kısayol: W)'
                    }
                  >
                    <Route className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Continue Wire (W)' : 'Yoldan Devam Et (W)'}
                    </span>
                  </button>
                );
              })()}
              <button
                onClick={handleCopySelection}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-100"
                title={lang === 'en' ? 'Copy selection (Ctrl+C)' : 'Seçimi kopyala (Ctrl+C)'}
              >
                <Copy className="w-3.5 h-3.5 text-sky-400" />
                <span>{lang === 'en' ? 'Copy' : 'Kopyala'}</span>
              </button>
              <button
                onClick={() => handlePasteClipboard(false)}
                disabled={!clipboard}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none border border-slate-700 text-[11px] font-medium text-slate-100"
                title={lang === 'en' ? 'Paste clipboard (Ctrl+V)' : 'Panodan yapıştır (Ctrl+V)'}
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-emerald-400" />
                <span>{lang === 'en' ? 'Paste' : 'Yapıştır'}</span>
              </button>
              <button
                onClick={handleDuplicateSelection}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-100"
                title={lang === 'en' ? 'Duplicate selection (Ctrl+D)' : 'Seçimi çoğalt (Ctrl+D)'}
              >
                <CopyPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>{lang === 'en' ? 'Dup' : 'Çoğalt'}</span>
              </button>
              <div className="relative">
                <button
                  onClick={() => setShowArrayPopover((v) => !v)}
                  className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                    showArrayPopover
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
                  }`}
                  title={
                    lang === 'en'
                      ? 'Create a Rows × Cols array (for contacts, vias, or multi-finger MOSFETs)'
                      : 'Satır × Sütun dizisi oluştur (kontak/via dizileri ve çok parmaklı MOSFET için)'
                  }
                >
                  <Grid2x2 className="w-3.5 h-3.5 text-sky-300" />
                  <span>{lang === 'en' ? 'Array' : 'Dizi'}</span>
                </button>
                {showArrayPopover && (
                  <div className="absolute bottom-9 left-0 bg-slate-900 border border-sky-500/70 rounded-xl p-3 shadow-2xl w-64 space-y-2 z-30">
                    <div className="font-bold text-sky-300 text-[11px]">
                      {lang === 'en' ? 'Array Duplicate (Cols × Rows)' : 'Dizi Çoğaltma (Sütun × Satır)'}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <label className="flex flex-col gap-0.5">
                        <span className="text-slate-400">{lang === 'en' ? 'Cols (X):' : 'Sütun (X):'}</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={arrayCols}
                          onChange={(e) => setArrayCols(Math.max(1, parseInt(e.target.value, 10) || 1))}
                          className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-amber-300"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="text-slate-400">{lang === 'en' ? 'Rows (Y):' : 'Satır (Y):'}</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={arrayRows}
                          onChange={(e) => setArrayRows(Math.max(1, parseInt(e.target.value, 10) || 1))}
                          className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-amber-300"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="text-slate-400">{lang === 'en' ? 'Gap X (λ):' : 'Boşluk X (λ):'}</span>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          value={arrayGapX}
                          onChange={(e) => setArrayGapX(parseInt(e.target.value, 10) || 0)}
                          className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className="text-slate-400">{lang === 'en' ? 'Gap Y (λ):' : 'Boşluk Y (λ):'}</span>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          value={arrayGapY}
                          onChange={(e) => setArrayGapY(parseInt(e.target.value, 10) || 0)}
                          className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                        />
                      </label>
                    </div>
                    <label className="flex flex-col gap-0.5 text-[11px]">
                      <span className="text-slate-400">
                        {lang === 'en' ? 'Signal Labels:' : 'Sinyal Etiketleri:'}
                      </span>
                      <select
                        value={arrayLabelMode}
                        onChange={(e) => setArrayLabelMode(e.target.value as ArrayLabelMode)}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-emerald-300 font-medium"
                      >
                        <option value="auto_number">
                          {lang === 'en'
                            ? 'Auto-Number (IN_2, OUT_2…)'
                            : 'Otomatik Numarala (IN_2, OUT_2…)'}
                        </option>
                        <option value="keep_same">
                          {lang === 'en'
                            ? 'Keep Same (Wire as Bus / Parallel)'
                            : 'Aynı Bırak (Paralel / Bus Bağlanacak)'}
                        </option>
                        <option value="power_only">
                          {lang === 'en'
                            ? 'Power Rails Only (VDD/GND)'
                            : 'Yalnız Güç Rayları (VDD/GND)'}
                        </option>
                      </select>
                    </label>
                    <div className="flex justify-end gap-1.5 pt-1">
                      <button
                        onClick={() => setShowArrayPopover(false)}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                      >
                        {lang === 'en' ? 'Cancel' : 'İptal'}
                      </button>
                      <button
                        onClick={handleApplyArrayDuplicate}
                        className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold"
                      >
                        {lang === 'en' ? 'Apply' : 'Uygula'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="h-4 w-px bg-slate-700 mx-0.5" />

              {/* Transform: Flip H, Flip V, Rotate 90 */}
              <button
                onClick={() => handleTransform('flipX')}
                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                title={lang === 'en' ? 'Flip Horizontal (H)' : 'Yatay Aynala (H)'}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5 text-sky-300" />
              </button>
              <button
                onClick={() => handleTransform('flipY')}
                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                title={lang === 'en' ? 'Flip Vertical (Shift+V)' : 'Dikey Aynala (Shift+V)'}
              >
                <FlipVertical2 className="w-3.5 h-3.5 text-sky-300" />
              </button>
              <button
                onClick={() => handleTransform('rotate90')}
                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                title={lang === 'en' ? 'Rotate 90° Clockwise (R)' : '90° Saat Yönünde Döndür (R)'}
              >
                <RotateCw className="w-3.5 h-3.5 text-amber-300" />
              </button>
            </div>

            {/* Alignment (6 directions) & Distribute (2 axes) */}
            <div className="flex items-center gap-0.5 bg-slate-950/80 border border-slate-800 rounded-lg px-1.5 py-0.5">
              <span className="text-[10px] text-slate-400 font-semibold mr-1 hidden sm:inline">
                {lang === 'en' ? 'Align:' : 'Hizala:'}
              </span>
              {(
                [
                  { mode: 'left', icon: AlignStartVertical, en: 'Align Left Edges', tr: 'Sola Hizala' },
                  { mode: 'centerX', icon: AlignCenterVertical, en: 'Align Horizontal Centers', tr: 'Yatay Ortala' },
                  { mode: 'right', icon: AlignEndVertical, en: 'Align Right Edges', tr: 'Sağa Hizala' },
                  { mode: 'top', icon: AlignStartHorizontal, en: 'Align Top Edges', tr: 'Üste Hizala' },
                  { mode: 'centerY', icon: AlignCenterHorizontal, en: 'Align Vertical Centers', tr: 'Dikey Ortala' },
                  { mode: 'bottom', icon: AlignEndHorizontal, en: 'Align Bottom Edges', tr: 'Alta Hizala' },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.mode}
                    onClick={() => handleAlign(item.mode)}
                    disabled={selectionUnitCount < 2}
                    className="p-1 rounded hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none text-slate-200 hover:text-cyan-300 transition"
                    title={lang === 'en' ? item.en : item.tr}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}

              <div className="h-3.5 w-px bg-slate-700 mx-0.5" />

              <button
                onClick={() => handleDistribute('horizontal')}
                disabled={selectionUnitCount < 3}
                className="p-1 rounded hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none text-slate-200 hover:text-emerald-300 transition"
                title={
                  lang === 'en'
                    ? 'Distribute Horizontally (requires 3+ selected objects)'
                    : 'Yatay Eşit Dağıt (en az 3 nesne seçili olmalı)'
                }
              >
                <AlignHorizontalDistributeCenter className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleDistribute('vertical')}
                disabled={selectionUnitCount < 3}
                className="p-1 rounded hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none text-slate-200 hover:text-emerald-300 transition"
                title={
                  lang === 'en'
                    ? 'Distribute Vertically (requires 3+ selected objects)'
                    : 'Dikey Eşit Dağıt (en az 3 nesne seçili olmalı)'
                }
              >
                <AlignVerticalDistributeCenter className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Group / Ungroup / Make Hierarchical Subcell / Save Selection as Subcircuit Cell */}
            <div className="flex items-center gap-1">
              {selectionUnitCount >= 2 && (
                <button
                  onClick={handleGroupSelection}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/90 hover:bg-indigo-500 text-white text-[11px] font-semibold shadow-sm"
                  title={
                    lang === 'en'
                      ? 'Group all selected cells, shapes & ports into a single movable unit (Ctrl+G)'
                      : 'Seçili tüm hücre, şekil ve portları tek parça hareket eden grup yap (Ctrl+G)'
                  }
                >
                  <Group className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Group' : 'Grupla'}</span>
                </button>
              )}

              {selectedGroupIds.length > 0 && (
                <button
                  onClick={handleFlattenSelection}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-violet-600/80 hover:bg-violet-500 text-white text-[11px] font-semibold"
                  title={
                    lang === 'en'
                      ? 'Ungroup / dissolve group so cells & shapes can be moved individually (Ctrl+Shift+G)'
                      : 'Grubu çöz ve birimleri tekrar tekil olarak hareket ettir (Ctrl+Shift+G)'
                  }
                >
                  <Ungroup className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Ungroup' : 'Grubu Çöz'}</span>
                </button>
              )}

              {onMakeSubcellFromSelection &&
                (selectedBoxIds.length >= 1 || selectedInstanceIds.length >= 1) && (
                  <div className="relative">
                    <button
                      onClick={() => setShowMakeCellPopover((v) => !v)}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-700/85 hover:bg-emerald-600 text-white text-[11px] font-bold shadow"
                      title={
                        lang === 'en'
                          ? 'Convert selected shapes & child cells into a true hierarchical subcell instance (SREF) with Edit-in-Place'
                          : 'Seçili şekil ve alt hücreleri gerçek hiyerarşik alt hücre örneğine (SREF) dönüştür'
                      }
                    >
                      <Boxes className="w-3.5 h-3.5" />
                      <span>{lang === 'en' ? 'Make Subcell' : 'Alt Hücre Yap'}</span>
                    </button>
                    {showMakeCellPopover && (
                      <div className="absolute bottom-9 right-0 bg-slate-900 border border-emerald-500/70 rounded-xl p-3 shadow-2xl w-60 space-y-2 z-30">
                        <div className="font-bold text-emerald-300 text-[11px]">
                          {lang === 'en'
                            ? 'Create Hierarchical Subcell (SREF)'
                            : 'Hiyerarşik Alt Hücre Oluştur (SREF)'}
                        </div>
                        <input
                          type="text"
                          value={makeCellName}
                          onChange={(e) => setMakeCellName(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-xs text-white"
                          placeholder="MY_SUBCELL"
                        />
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => {
                              onMakeSubcellFromSelection(
                                selectedBoxIds,
                                makeCellName,
                                selectedInstanceIds,
                                selectedLabelIds
                              );
                              setSelectedBoxIds([]);
                              syncSelectedInstances([]);
                              setSelectedLabelIds([]);
                              setShowMakeCellPopover(false);
                            }}
                            className="flex-1 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px]"
                          >
                            {lang === 'en' ? 'Create' : 'Oluştur'}
                          </button>
                          <button
                            onClick={() => setShowMakeCellPopover(false)}
                            className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[11px]"
                          >
                            {lang === 'en' ? 'Cancel' : 'İptal'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {onSaveSelectionAsCell && selectedBoxIds.length >= 1 && (
                <button
                  onClick={() => {
                    const idSet = new Set(selectedBoxIds);
                    const selBoxes = boxes.filter((b) => idSet.has(b.id));
                    const selLabels = findAssociatedLabels(selBoxes, labels);
                    onSaveSelectionAsCell(selBoxes, selLabels);
                  }}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-700/80 hover:bg-cyan-600 text-white text-[11px] font-semibold"
                  title={
                    lang === 'en'
                      ? 'Save selected geometry as a reusable cell in the Subcircuit Library'
                      : 'Seçili alanı Alt Devre Kütüphanesine yeniden kullanılabilir hücre olarak kaydet'
                  }
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">
                    {lang === 'en' ? 'Save Cell' : 'Hücre Kaydet'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {selectedBox && validOverlappingBoxes.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap border-b border-slate-800 pb-2">
              <span className="text-[11px] font-semibold text-amber-300 mr-1">
                {lang === 'en'
                  ? `Overlapping at click (${validOverlappingBoxes.length} layers — Click or Tab):`
                  : `Tıklanan noktadaki katmanlar (${validOverlappingBoxes.length} — Tıkla veya Tab):`}
              </span>
              {validOverlappingBoxes.map((ob) => {
                const lDef = getLayerDefSafe(tech, ob.layer);
                const isCur = ob.id === selectedBox.id;
                const ow = Math.abs(ob.x2 - ob.x1);
                const oh = Math.abs(ob.y2 - ob.y1);
                return (
                  <button
                    key={ob.id}
                    onClick={() => setSelectedBoxIds([ob.id])}
                    className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] transition-all ${
                      isCur
                        ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-bold shadow-sm'
                        : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-sm border border-white/40"
                      style={{ backgroundColor: lDef.color }}
                    />
                    <span>{getLayerDisplayName(lDef, lang)}</span>
                    <span className="font-mono text-[10px] opacity-80">
                      ({ow}×{oh}λ)
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {selectedBox ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-amber-400 flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-3 rounded-sm border border-white/40"
                    style={{ backgroundColor: getLayerDefSafe(tech, selectedBox.layer).color }}
                  />
                  {lang === 'en' ? 'Selected Box:' : 'Seçili Kutu:'}
                </span>

                {/* Layer Switcher */}
                <label className="flex items-center gap-1 text-slate-300">
                  <span>{lang === 'en' ? 'Layer' : 'Katman'}:</span>
                  <select
                    value={selectedBox.layer}
                    onChange={(e) =>
                      updateSelectedBoxGeometry((b) => ({
                        ...b,
                        layer: e.target.value as LayerId,
                      }))
                    }
                    className="bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                  >
                    {getActiveLayersForTech(tech).map((lid) => (
                      <option key={lid} value={lid}>
                        {getLayerDisplayName(tech.layers[lid], lang)}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Width (W), Height (H), X1 & Y1 in lambda */}
                {(() => {
                  const bx1 = Math.min(selectedBox.x1, selectedBox.x2);
                  const by1 = Math.min(selectedBox.y1, selectedBox.y2);
                  const bw = Math.max(1, Math.abs(selectedBox.x2 - selectedBox.x1));
                  const bh = Math.max(1, Math.abs(selectedBox.y2 - selectedBox.y1));
                  return (
                    <>
                      <div className="flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded px-1.5 py-0.5">
                        <span className="text-slate-400 font-mono">W:</span>
                        <button
                          onClick={() =>
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              x2: Math.max(b.x1 + 1, b.x2 - 1),
                            }))
                          }
                          className="px-1 rounded hover:bg-slate-700 text-slate-300 font-bold"
                          title="-1λ Width"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={bw}
                          onChange={(e) => {
                            const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              x2: b.x1 + val,
                            }));
                          }}
                          className="w-11 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-center font-mono text-amber-300"
                        />
                        <button
                          onClick={() =>
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              x2: b.x2 + 1,
                            }))
                          }
                          className="px-1 rounded hover:bg-slate-700 text-slate-300 font-bold"
                          title="+1λ Width"
                        >
                          +
                        </button>
                        <span className="text-slate-400 font-mono">λ</span>
                      </div>

                      <div className="flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded px-1.5 py-0.5">
                        <span className="text-slate-400 font-mono">H:</span>
                        <button
                          onClick={() =>
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              y2: Math.max(b.y1 + 1, b.y2 - 1),
                            }))
                          }
                          className="px-1 rounded hover:bg-slate-700 text-slate-300 font-bold"
                          title="-1λ Height"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={bh}
                          onChange={(e) => {
                            const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              y2: b.y1 + val,
                            }));
                          }}
                          className="w-11 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-center font-mono text-amber-300"
                        />
                        <button
                          onClick={() =>
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              y2: b.y2 + 1,
                            }))
                          }
                          className="px-1 rounded hover:bg-slate-700 text-slate-300 font-bold"
                          title="+1λ Height"
                        >
                          +
                        </button>
                        <span className="text-slate-400 font-mono">λ</span>
                      </div>

                      <div className="flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded px-1.5 py-0.5">
                        <span className="text-slate-400 font-mono">X:</span>
                        <input
                          type="number"
                          value={bx1}
                          onChange={(e) => {
                            const newX1 = parseInt(e.target.value, 10);
                            if (Number.isNaN(newX1)) return;
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              x1: newX1,
                              x2: newX1 + bw,
                            }));
                          }}
                          className="w-12 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-center font-mono text-slate-200"
                        />
                        <span className="text-slate-400 font-mono ml-1">Y:</span>
                        <input
                          type="number"
                          value={by1}
                          onChange={(e) => {
                            const newY1 = parseInt(e.target.value, 10);
                            if (Number.isNaN(newY1)) return;
                            updateSelectedBoxGeometry((b) => ({
                              ...b,
                              y1: newY1,
                              y2: newY1 + bh,
                            }));
                          }}
                          className="w-12 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-center font-mono text-slate-200"
                        />
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-amber-400">
                  {(() => {
                    const parts: string[] = [];
                    if (selectedInstanceIds.length > 0) {
                      parts.push(
                        lang === 'en'
                          ? `${selectedInstanceIds.length} Cell${selectedInstanceIds.length > 1 ? 's' : ''}`
                          : `${selectedInstanceIds.length} Hücre`
                      );
                    }
                    if (selectedBoxIds.length > 0) {
                      parts.push(
                        lang === 'en'
                          ? `${selectedBoxIds.length} Shape${selectedBoxIds.length > 1 ? 's' : ''}`
                          : `${selectedBoxIds.length} Kutu`
                      );
                    }
                    const suffix =
                      selectedGroupIds.length === 1 && selectionUnitCount === 1
                        ? lang === 'en'
                          ? ' · 1 Group'
                          : ' · 1 Grup'
                        : '';
                    return `${parts.join(' + ')} ${
                      lang === 'en' ? 'Selected' : 'Seçili'
                    }${suffix}`;
                  })()}
                </span>
                <span className="text-slate-400">
                  {lang === 'en'
                    ? '(Drag anywhere on selection to move all together · Ctrl+G to Group)'
                    : '(Topluca taşımak için seçimin herhangi bir yerinden sürükleyin · Ctrl+G Grupla)'}
                </span>
              </div>
            )}

            {/* Select Intersecting (I) & Merge Same-Layer (M) + Delete */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {intersectingSameLayerIds.length > selectedBoxIds.length && (
                <button
                  onClick={handleSelectIntersectingSameLayer}
                  className="px-2.5 py-1 rounded bg-sky-600/90 hover:bg-sky-500 text-white font-semibold shadow-sm"
                  title={
                    lang === 'en'
                      ? 'Select all rectangles on the same layer that intersect or touch this box (Shortcut: I or Double-Click)'
                      : 'Aynı katmanda bu kutuyla kesişen veya değen tüm kutuları seç (Kısayol: I veya Çift-Tık)'
                  }
                >
                  {lang === 'en'
                    ? `Select Intersecting (${intersectingSameLayerIds.length}) [I]`
                    : `Kesişenleri Seç (${intersectingSameLayerIds.length}) [I]`}
                </button>
              )}

              {intersectingSameLayerIds.length > 1 && (
                <button
                  onClick={handleMergeSameLayer}
                  className="px-2.5 py-1 rounded bg-emerald-600/90 hover:bg-emerald-500 text-white font-semibold shadow-sm"
                  title={
                    lang === 'en'
                      ? 'Merge intersecting/touching same-layer rectangles into unified non-overlapping polygon (Shortcut: M)'
                      : 'Kesişen/değen aynı katman kutularını birleştir — Merge (Kısayol: M)'
                  }
                >
                  {lang === 'en' ? 'Merge Same-Layer (M)' : 'Katmanı Birleştir / Merge (M)'}
                </button>
              )}

              {selectedLabelIds.length > 0 && (
                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 font-mono text-[10.5px] font-bold flex items-center gap-1">
                  <Tag className="w-3 h-3" />
                  <span>
                    +{selectedLabelIds.length}{' '}
                    {lang === 'en' ? 'Port(s)' : 'Port'}
                  </span>
                </span>
              )}

              <button
                onClick={() => {
                  if (onDeleteSelection) {
                    onDeleteSelection(selectedBoxIds, selectedLabelIds, selectedInstanceIds);
                  } else {
                    if (selectedBoxIds.length > 0) onDeleteBoxIds(selectedBoxIds);
                    if (selectedInstanceIds.length > 0 && onUpdateInstances) {
                      const delSet = new Set(selectedInstanceIds);
                      onUpdateInstances(instances.filter((i) => !delSet.has(i.id)));
                    }
                    for (const lid of selectedLabelIds) onDeleteLabel(lid);
                  }
                  setSelectedBoxIds([]);
                  syncSelectedInstances([]);
                  setSelectedLabelIds([]);
                  setOverlappingBoxIds([]);
                }}
                className="px-2.5 py-1 rounded bg-rose-600/90 hover:bg-rose-500 text-white font-semibold"
                title={
                  lang === 'en'
                    ? 'Delete selected cells, shapes & ports (Delete)'
                    : 'Seçili hücre, kutu ve portları sil (Delete)'
                }
              >
                {selectedLabelIds.length > 0 || selectedInstanceIds.length > 0
                  ? lang === 'en'
                    ? `Delete (${selectedBoxIds.length + selectedInstanceIds.length}${
                        selectedLabelIds.length > 0 ? ` + ${selectedLabelIds.length}P` : ''
                      })`
                    : `Sil (${selectedBoxIds.length + selectedInstanceIds.length}${
                        selectedLabelIds.length > 0 ? ` + ${selectedLabelIds.length}P` : ''
                      })`
                  : lang === 'en'
                  ? 'Delete'
                  : 'Sil'}
              </button>
              <button
                onClick={() => {
                  setSelectedBoxIds([]);
                  syncSelectedInstances([]);
                  setSelectedLabelIds([]);
                  setOverlappingBoxIds([]);
                }}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Selected Port / Node Label Inspector (Supports 1 Port OR Multi-Port Selection Box!) */}
      {!placingCell &&
        !spiceReplayFrame &&
        selectedLabelIds.length > 0 &&
        selectedBoxIds.length === 0 &&
        selectedInstanceIds.length === 0 && (() => {
        const selLabels = labels.filter((l) => selectedLabelIds.includes(l.id));
        if (selLabels.length === 0) return null;
        if (selLabels.length === 1) {
          const selLbl = selLabels[0];
          return (
            <div
              className={`absolute ${
                isCompactMobile ? 'vlsi-bottom-above-dock max-w-[calc(100vw-16px)] z-30' : 'bottom-3 z-20'
              } left-1/2 -translate-x-1/2 bg-slate-900/95 border border-amber-400/80 rounded-xl px-3 py-2 shadow-2xl text-xs text-slate-100 backdrop-blur-md flex items-center gap-2 flex-wrap justify-center`}
            >
              <span className="font-bold text-amber-300 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Selected Port:' : 'Seçili Port:'}</span>
              </span>

              <input
                type="text"
                value={selLbl.text}
                onChange={(e) => {
                  const nextLabels = labels.map((l) =>
                    l.id === selLbl.id ? { ...l, text: e.target.value } : l
                  );
                  onUpdateLabels(nextLabels);
                }}
                onBlur={() => onCommitBoxesMove(boxes, boxes, labels, labels)}
                className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 font-mono font-bold text-white focus:outline-none focus:border-amber-400"
              />

              <select
                value={selLbl.layer}
                onChange={(e) => {
                  const nextLabels = labels.map((l) =>
                    l.id === selLbl.id ? { ...l, layer: e.target.value as LayerId } : l
                  );
                  onCommitBoxesMove(boxes, boxes, labels, nextLabels);
                }}
                className="bg-slate-800 border border-slate-700 rounded px-2 py-0.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
              >
                {getActiveLayersForTech(tech).map((lid) => (
                  <option key={lid} value={lid}>
                    {getLayerDisplayName(tech.layers[lid], lang)}
                  </option>
                ))}
              </select>

              <span className="font-mono text-[11px] text-slate-400">
                ({selLbl.x}λ, {selLbl.y}λ)
              </span>

              <button
                onClick={() => {
                  onDeleteLabel(selLbl.id);
                  setSelectedLabelIds([]);
                  showToast(
                    lang === 'en'
                      ? `Deleted port "${selLbl.text}"`
                      : `"${selLbl.text}" portu silindi`
                  );
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold"
                title={lang === 'en' ? 'Delete Port Label (Delete)' : 'Port Etiketini Sil (Delete)'}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Delete Port' : 'Portu Sil'}</span>
              </button>

              <button
                onClick={() => setSelectedLabelIds([])}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                ✕
              </button>
            </div>
          );
        }

        // Multiple ports selected via Marquee Selection Box or Shift+Click!
        return (
          <div
            className={`absolute ${
              isCompactMobile ? 'vlsi-bottom-above-dock max-w-[calc(100vw-16px)] z-30' : 'bottom-3 z-20'
            } left-1/2 -translate-x-1/2 bg-slate-900/95 border border-amber-400/80 rounded-xl px-3 py-2 shadow-2xl text-xs text-slate-100 backdrop-blur-md flex items-center gap-2 flex-wrap justify-center`}
          >
            <span className="font-bold text-amber-300 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5" />
              <span>
                {lang === 'en'
                  ? `${selLabels.length} Ports Selected:`
                  : `${selLabels.length} Port Seçili:`}
              </span>
            </span>
            <span className="font-mono text-[11px] text-sky-300 max-w-xs truncate">
              {selLabels.map((l) => l.text).join(', ')}
            </span>
            <span className="text-[10.5px] text-slate-400 hidden sm:inline">
              {lang === 'en' ? '(Drag any port to move all)' : '(Birlikte taşımak için sürükleyin)'}
            </span>
            <button
              onClick={() => {
                if (onDeleteSelection) {
                  onDeleteSelection([], selectedLabelIds);
                } else {
                  for (const lid of selectedLabelIds) onDeleteLabel(lid);
                }
                setSelectedLabelIds([]);
                showToast(
                  lang === 'en'
                    ? `Deleted ${selLabels.length} ports`
                    : `${selLabels.length} port silindi`
                );
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {lang === 'en'
                  ? `Delete ${selLabels.length} Ports (Del)`
                  : `${selLabels.length} Portu Sil (Del)`}
              </span>
            </button>
            <button
              onClick={() => setSelectedLabelIds([])}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              ✕
            </button>
          </div>
        );
      })()}

      {/* Bottom Selected Hierarchical Instance Inspector Bar (Edit-in-Place, AREF Array, Transform, Make Unique, Flatten!) */}
      {!placingCell &&
        !spiceReplayFrame &&
        selectedInstanceIds.length === 1 &&
        selectedBoxIds.length === 0 &&
        selectedLabelIds.length === 0 &&
        selectedGroupIds.length === 0 && (() => {
          const selInst = instances.find((i) => i.id === selectedInstanceIds[0]);
        if (!selInst) return null;
        const master = cellLibrary[selInst.cellId];
        if (!master) return null;
        const localB = computeCellLocalBounds(master, cellLibrary);
        const defPitchX = Math.max(4, localB.x2 - localB.x1);
        const defPitchY = Math.max(4, localB.y2 - localB.y1);
        const cols = Math.max(1, selInst.cols ?? 1);
        const rows = Math.max(1, selInst.rows ?? 1);
        const updateInst = (patch: Partial<CellInstance>) => {
          if (!onUpdateInstances) return;
          onUpdateInstances(
            instances.map((i) => (i.id === selInst.id ? { ...i, ...patch } : i))
          );
        };
        return (
          <div
            className={`absolute ${
              isCompactMobile
                ? 'vlsi-bottom-above-dock left-2 right-2 z-30 overflow-x-auto vlsi-no-scrollbar flex-nowrap'
                : 'bottom-3 left-1/2 -translate-x-1/2 max-w-[96%] flex-wrap z-10'
            } bg-slate-900/95 border-2 border-cyan-400/80 rounded-xl px-3 py-2 shadow-2xl text-xs text-slate-100 backdrop-blur-md flex items-center gap-2`}
          >
            <span className="font-bold text-cyan-300 flex items-center gap-1.5 shrink-0">
              <Boxes className="w-3.5 h-3.5 text-cyan-400" />
              <span>{master.name}</span>
              {master.pcellParams && (
                <span className="px-1.5 py-0.2 rounded bg-fuchsia-500/25 border border-fuchsia-400/60 text-[9.5px] font-mono text-fuchsia-200">
                  PCell
                </span>
              )}
            </span>

            {master.pcellParams && onUpdatePCellInstance && (
              <>
                <button
                  type="button"
                  data-testid="edit-pcell-btn"
                  onClick={() => setIsPCellEditorOpen((v) => !v)}
                  className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[11px] shadow-sm transition cursor-pointer ${
                    isPCellEditorOpen
                      ? 'bg-fuchsia-600 text-white ring-2 ring-fuchsia-300/70'
                      : 'bg-fuchsia-700 hover:bg-fuchsia-600 text-white'
                  }`}
                  title={
                    lang === 'en'
                      ? 'Edit live PCell parameters (fingers, W/L, dummy gates, guard ring... · Double-click PCell)'
                      : 'Canlı PCell parametrelerini düzenle (parmak, W/L, dummy kapı, koruma halkası... · Çift tık)'
                  }
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Edit PCell' : 'PCell Düzenle'}</span>
                </button>

                {!isCompactMobile && master.pcellParams.kind === 'mosfet' && (() => {
                  const mp = master.pcellParams;
                  return (
                    <div className="shrink-0 flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg bg-slate-950 border border-fuchsia-500/45 text-[10.5px] font-mono">
                      <span className="text-fuchsia-300 font-bold mr-0.5">NF</span>
                      <button
                        type="button"
                        data-testid="inline-pcell-nf-dec"
                        disabled={mp.fingers <= 1}
                        onClick={() =>
                          onUpdatePCellInstance(
                            selInst.id,
                            {
                              ...mp,
                              fingers: Math.max(1, mp.fingers - 1),
                            },
                            pcellEditScope
                          )
                        }
                        className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-100 font-bold cursor-pointer"
                        title={lang === 'en' ? 'Decrease Fingers' : 'Parmak Azalt'}
                      >
                        −
                      </button>
                      <span data-testid="inline-pcell-nf-val" className="px-1 text-amber-300 font-bold">
                        {mp.fingers}
                      </span>
                      <button
                        type="button"
                        data-testid="inline-pcell-nf-inc"
                        disabled={mp.fingers >= 16}
                        onClick={() =>
                          onUpdatePCellInstance(
                            selInst.id,
                            {
                              ...mp,
                              fingers: Math.min(16, mp.fingers + 1),
                              routeSdMetal: true,
                            },
                            pcellEditScope
                          )
                        }
                        className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-100 font-bold cursor-pointer"
                        title={lang === 'en' ? 'Increase Fingers' : 'Parmak Artır'}
                      >
                        +
                      </button>
                    </div>
                  );
                })()}
              </>
            )}

            <input
              type="text"
              value={selInst.name}
              onChange={(e) => updateInst({ name: e.target.value })}
              className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono font-bold text-white text-[11px] focus:outline-none focus:border-cyan-400"
              title={lang === 'en' ? 'Instance Name' : 'Örnek Adı'}
            />

            <span className="font-mono text-[10.5px] text-slate-400">
              ({selInst.x}λ, {selInst.y}λ)
            </span>

            {onEditRtlMacro && master?.rtlMeta && (
              <button
                type="button"
                onClick={() => onEditRtlMacro(master.id)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 text-white font-semibold text-[11px] shadow-sm cursor-pointer"
                title={
                  lang === 'en'
                    ? 'Edit Verilog & Re-Synthesize this Hard Macro in place (keeps rest of chip fixed)'
                    : 'Verilog Düzenle & Bu Hard Macro’yu Yerinde Yeniden Sentezle (çipin kalanı sabit kalır)'
                }
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Edit RTL' : 'RTL Düzenle'}</span>
              </button>
            )}

            {onEnterEditInPlace && (
              <button
                onClick={() => onEnterEditInPlace(selInst, 0, 0)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-cyan-600 to-sky-600 hover:from-cyan-500 hover:to-sky-500 text-white font-bold text-[11px] shadow"
                title={
                  lang === 'en'
                    ? 'Edit master cell in-place — live edits update every instance! (Double-click or X)'
                    : 'Ana hücreyi yerinde düzenle — değişiklikler tüm örneklere anında yansır! (Çift tık veya X)'
                }
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Edit in Place (X)' : 'Yerinde Düzenle (X)'}</span>
              </button>
            )}

            <button
              onClick={() => handleTransform('rotate90')}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              title={lang === 'en' ? 'Rotate 90° CW (R)' : '90° Döndür (R)'}
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => handleTransform('flipX')}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              title={lang === 'en' ? 'Flip Horizontal (H)' : 'Yatay Aynala (H)'}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => handleTransform('flipY')}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              title={lang === 'en' ? 'Flip Vertical (Shift+V)' : 'Dikey Aynala (Shift+V)'}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
            </button>

            {/* Live AREF Array Configurator (Cols × Rows / Pitch) */}
            <div className="relative">
              <button
                onClick={() => setShowInstArrayPopover((v) => !v)}
                className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-bold ${
                  cols > 1 || rows > 1
                    ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
                title={
                  lang === 'en'
                    ? 'Convert to GDSII AREF Array (Cols × Rows)'
                    : 'GDSII AREF Dizisine Dönüştür (Sütun × Satır)'
                }
              >
                <Grid2x2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {cols > 1 || rows > 1 ? `AREF ${cols}×${rows}` : 'AREF'}
                </span>
              </button>
              {showInstArrayPopover && (
                <div className="absolute bottom-9 left-0 bg-slate-900 border border-emerald-500/70 rounded-xl p-3 shadow-2xl w-64 space-y-2 z-30">
                  <div className="font-bold text-emerald-300 text-[11px]">
                    {lang === 'en'
                      ? 'Hierarchical AREF Array (GDSII)'
                      : 'Hiyerarşik AREF Dizisi (GDSII)'}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label className="flex flex-col gap-0.5">
                      <span className="text-slate-400">Cols (X):</span>
                      <input
                        type="number"
                        min={1}
                        max={32}
                        value={cols}
                        onChange={(e) => {
                          const nc = Math.max(1, Math.min(32, parseInt(e.target.value, 10) || 1));
                          updateInst({
                            cols: nc,
                            pitchX: selInst.pitchX ?? defPitchX,
                            pitchY: selInst.pitchY ?? defPitchY + 6,
                          });
                        }}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-amber-300"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-slate-400">Rows (Y):</span>
                      <input
                        type="number"
                        min={1}
                        max={32}
                        value={rows}
                        onChange={(e) => {
                          const nr = Math.max(1, Math.min(32, parseInt(e.target.value, 10) || 1));
                          updateInst({
                            rows: nr,
                            pitchX: selInst.pitchX ?? defPitchX,
                            pitchY: selInst.pitchY ?? defPitchY + 6,
                          });
                        }}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-amber-300"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-slate-400">Pitch X (λ):</span>
                      <input
                        type="number"
                        value={selInst.pitchX ?? defPitchX}
                        onChange={(e) =>
                          updateInst({ pitchX: parseInt(e.target.value, 10) || defPitchX })
                        }
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-slate-400">Pitch Y (λ):</span>
                      <input
                        type="number"
                        value={selInst.pitchY ?? defPitchY + 6}
                        onChange={(e) =>
                          updateInst({ pitchY: parseInt(e.target.value, 10) || defPitchY + 6 })
                        }
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                      />
                    </label>
                  </div>
                  <button
                    onClick={() => setShowInstArrayPopover(false)}
                    className="w-full py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px]"
                  >
                    {lang === 'en' ? 'Done' : 'Tamam'}
                  </button>
                </div>
              )}
            </div>

            {onMakeInstanceUnique && (
              <button
                onClick={() => onMakeInstanceUnique(selInst.id)}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-200 font-semibold text-[11px]"
                title={
                  lang === 'en'
                    ? 'Clone master cell so this instance can be customized independently'
                    : 'Ana hücreyi klonlayıp bu örneği bağımsızlaştır'
                }
              >
                {lang === 'en' ? 'Make Unique' : 'Bağımsızlaştır'}
              </button>
            )}

            {onFlattenInstance && (
              <button
                onClick={() => onFlattenInstance(selInst.id)}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-[11px]"
                title={
                  lang === 'en'
                    ? 'Flatten this instance into editable local rectangles'
                    : 'Bu örneği yerel kutulara düzleştir (Flatten)'
                }
              >
                <Ungroup className="w-3.5 h-3.5 text-amber-400" />
                <span>{lang === 'en' ? 'Flatten' : 'Düzleştir'}</span>
              </button>
            )}

            {onUpdateInstances && (
              <button
                onClick={() => {
                  onUpdateInstances(instances.filter((i) => i.id !== selInst.id));
                  syncSelectedInstances([]);
                }}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white font-bold"
                title={lang === 'en' ? 'Delete Instance (Del)' : 'Örneği Sil (Del)'}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isCompactMobile && <span>{lang === 'en' ? 'Delete' : 'Sil'}</span>}
              </button>
            )}

            <button
              onClick={() => syncSelectedInstances([])}
              className="shrink-0 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              ✕
            </button>
          </div>
        );
      })()}

      {/* Live Post-Placement PCell Parameter Editor Popover (All 8 PCell Kinds, Desktop & Mobile!) */}
      {!placingCell && !spiceReplayFrame && isPCellEditorOpen && activeSelectedPCellTarget && (
        <LivePCellEditorPopover
          lang={lang}
          tech={tech}
          params={activeSelectedPCellTarget.params}
          title={activeSelectedPCellTarget.title}
          sharedInstanceCount={activeSelectedPCellTarget.sharedCount}
          scope={pcellEditScope}
          onChangeScope={setPCellEditScope}
          onChangeParams={handleApplyActivePCellParams}
          onEnterEditInPlace={
            activeSelectedPCellTarget.targetType === 'instance' && onEnterEditInPlace
              ? () => onEnterEditInPlace(activeSelectedPCellTarget.inst, 0, 0)
              : undefined
          }
          onClose={() => setIsPCellEditorOpen(false)}
          isCompactMobile={isCompactMobile}
        />
      )}

      {highlightedNetId &&
        selectedBoxIds.length === 0 &&
        selectedLabelIds.length === 0 &&
        selectedInstanceIds.length === 0 && (
        <div
          className={`absolute ${
            isCompactMobile
              ? 'vlsi-bottom-above-dock left-2 right-2 z-20 flex-wrap justify-between'
              : 'bottom-3 left-3'
          } bg-slate-900/95 border border-sky-500/80 rounded-lg px-3 py-2 shadow-xl text-xs text-slate-100 flex items-center gap-2`}
        >
          {(() => {
            const net = nets.find(
              (n) => n.id === highlightedNetId || n.name === highlightedNetId
            );
            if (!net) return null;
            return (
              <>
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse" />
                <div>
                  <span className="font-bold text-sky-300">
                    {lang === 'en' ? 'Selected Net:' : 'Seçili Düğüm (Net):'} {net.name}
                  </span>
                  <span className="ml-3 text-slate-300">
                    {lang === 'en' ? 'Parasitic Cap:' : 'Parazitik Kap.:'}{' '}
                    <b>{net.totalCapFf.toFixed(3)} fF</b>
                  </span>
                  {net.connectedTerminals.length > 0 && (
                    <span className="ml-3 text-emerald-300">
                      {lang === 'en' ? 'Terminals:' : 'Uçlar:'}{' '}
                      {net.connectedTerminals.join(', ')}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => onSelectNet(null)}
                  className="ml-2 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  {lang === 'en' ? 'Close' : 'Kapat'}
                </button>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};
