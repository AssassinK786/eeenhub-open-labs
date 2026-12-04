import {
  CellDefinition,
  CellInstance,
  ExtractedMosfet,
  ExtractedNet,
  ExtractedPassive,
  LayerId,
  LayoutBox,
  LayoutLabel,
  Rect,
  SmartGuideLine,
  TechFile,
} from '../types/vlsi';
import { buildInstanceTransform, transformPoint } from './hierarchyEngine';
import { RatsnestFlyline } from './lvsEngine';

export interface SmartPin {
  id: string;
  /** Pin center in current edit-frame integer lambda coords */
  x: number;
  y: number;
  /** Preferred routable landing layer for this pin */
  layer: LayerId;
  /** Short human-readable label (e.g. "R_IN", "CP", "I_INV_1.IN", "M1.G") */
  pinName: string;
  /** Origin category for subtle visual styling & priority */
  sourceKind: 'subcell' | 'pcell_passive' | 'label' | 'mosfet';
  /** Owning instance id, passive id, or groupId (to separate moving vs stationary pins) */
  ownerId?: string;
  /** Extracted physical net name currently at this pin (or empty if floating/new) */
  netName: string;
  /** True when this pin is electrically open / unconnected and waiting for a wire */
  isOpen: boolean;
  /** True for VDD/VCC/GND/VSS supply/ground rail pins */
  isPower: boolean;
  /** Specific rail polarity when isPower is true */
  powerPolarity?: 'vdd' | 'gnd';
  /** Optional bounding box of the underlying pad */
  padRect?: Rect;
}

export interface DrcViaStackResult {
  boxes: LayoutBox[];
  viaLabels: string[];
  stepChain: string;
  fromLayer: LayerId;
  toLayer: LayerId;
}

export interface MagneticWireSnapResult {
  mode: 'connect' | 'short_warn' | 'none';
  pin: SmartPin | null;
  targetPt: { x: number; y: number };
  viaBoxes: LayoutBox[];
  viaChain: string;
  isRatsnestMatch: boolean;
  sourceNetName: string | null;
  conflictNetName?: string;
  /** When snapped directly onto a wide net conductor surface (rail or capacitor plate), holds that tile rect for clean visual highlighting */
  snappedTileRect?: Rect;
}

export interface PlacementPinStitchPair {
  movingPin: SmartPin;
  targetPin: SmartPin;
  manhattanDist: number;
  wireLayer: LayerId;
  wireBoxes: LayoutBox[];
  viaBoxes: LayoutBox[];
  viaChain: string;
  label: string;
}

export interface PlacementPinAssistResult {
  pairs: PlacementPinStitchPair[];
  allStitchBoxes: LayoutBox[];
  alignmentGuides: SmartGuideLine[];
  summaryEn: string;
  summaryTr: string;
}

const ROUTABLE_METAL_STACK: LayerId[] = [
  'poly',
  'metal1',
  'metal2',
  'metal3',
  'metal4',
  'metal5',
  'metal6',
];

const VIA_BETWEEN_STACK: LayerId[] = [
  'contact',
  'via1',
  'via2',
  'via3',
  'via4',
  'via5',
];

const DIFF_LAYERS = new Set<LayerId>(['ndiff', 'pdiff', 'ntap', 'ptap']);
const VDD_NAMES = new Set(['VDD', 'VCC', 'AVDD', 'DVDD', 'VCCA', 'VDD!', 'VPP']);
const GND_NAMES = new Set(['GND', 'VSS', 'AGND', 'AVSS', 'DVSS', 'DGND', 'GND!', 'VSS!', '0']);

/** Default PCell terminal placeholder names that are freely weldable to any signal net while open */
const GENERIC_PCELL_PIN_NAMES = new Set([
  'R_IN',
  'R_OUT',
  'CP',
  'CM',
  'G',
  'D',
  'S',
  'B',
  'IN_P',
  'IN_N',
  'OUT_P',
  'OUT_N',
  'GATE',
  'DRAIN',
  'SOURCE',
  'P1',
  'P2',
  'TOP',
  'BOT',
]);

export function getShortLayerTag(layer: LayerId): string {
  switch (layer) {
    case 'poly':
      return 'POLY';
    case 'ndiff':
      return 'NDIFF';
    case 'pdiff':
      return 'PDIFF';
    case 'ntap':
      return 'NTAP';
    case 'ptap':
      return 'PTAP';
    case 'metal1':
      return 'M1';
    case 'metal2':
      return 'M2';
    case 'metal3':
      return 'M3';
    case 'metal4':
      return 'M4';
    case 'metal5':
      return 'M5';
    case 'metal6':
      return 'M6';
    case 'contact':
      return 'Cont';
    case 'via1':
      return 'Via1';
    case 'via2':
      return 'Via2';
    case 'via3':
      return 'Via3';
    case 'via4':
      return 'Via4';
    case 'via5':
      return 'Via5';
    default:
      return layer.toUpperCase();
  }
}

export function getPowerPolarity(name: string): 'vdd' | 'gnd' | undefined {
  const up = name.trim().toUpperCase().replace(/^.*[.:]/, '').replace(/#\d+$/, '');
  if (VDD_NAMES.has(up)) return 'vdd';
  if (GND_NAMES.has(up)) return 'gnd';
  return undefined;
}

function isAutoNetName(name: string): boolean {
  const t = name.trim();
  return !t || /^NET_\d+$/i.test(t);
}

function isGenericPinPlaceholder(pinName: string): boolean {
  const base = pinName.trim().toUpperCase().replace(/^.*[.:]/, '').replace(/_\d+$/, '');
  return GENERIC_PCELL_PIN_NAMES.has(base);
}

function boxContainsPt(b: Rect, x: number, y: number, pad = 0): boolean {
  const x1 = Math.min(b.x1, b.x2) - pad;
  const x2 = Math.max(b.x1, b.x2) + pad;
  const y1 = Math.min(b.y1, b.y2) - pad;
  const y2 = Math.max(b.y1, b.y2) + pad;
  return x >= x1 && x <= x2 && y >= y1 && y <= y2;
}

function getAllowedMetalIndex(tech: TechFile): number {
  const maxM = Math.max(3, Math.min(6, tech.maxMetalLayers ?? 5));
  // ROUTABLE_METAL_STACK index: 0=poly, 1=metal1 .. maxM=metal{maxM}
  return maxM;
}

export function isRoutablePinLayer(layer: LayerId): boolean {
  return DIFF_LAYERS.has(layer) || ROUTABLE_METAL_STACK.includes(layer);
}

/**
 * Symmetric, PDK-exact Zero-DRC Via & Contact Staircase Builder.
 * Connects ANY two conductive layers (Poly / NDiff / PDiff / NTap / PTap / Metal1..Metal6)
 * in EITHER direction with exact PDK cut size, min-width, and enclosure margins, skipping
 * any cut already present in `existingBoxes` at `(cx, cy)` to avoid duplicate-cut DRC spacing errors.
 */
export function buildDrcCleanViaStack(
  cx: number,
  cy: number,
  fromLayer: LayerId,
  toLayer: LayerId,
  tech: TechFile,
  idPrefix: string,
  existingBoxes: LayoutBox[] = []
): DrcViaStackResult {
  if (fromLayer === toLayer) {
    return { boxes: [], viaLabels: [], stepChain: '', fromLayer, toLayer };
  }

  const maxStackIdx = getAllowedMetalIndex(tech);
  const out: LayoutBox[] = [];
  const viaLabels: string[] = [];
  let idx = 0;

  const hasExistingCutAt = (viaLayer: LayerId): boolean =>
    existingBoxes.some((b) => b.layer === viaLayer && boxContainsPt(b, cx, cy, 1));

  const addEnclosedPad = (
    layer: LayerId,
    cutX1: number,
    cutY1: number,
    cutX2: number,
    cutY2: number,
    enclosure: number
  ) => {
    const minW = Math.max(2, tech.layers[layer]?.minWidthLambda || 3);
    const halfLow = Math.floor(minW / 2);
    const halfHigh = minW - halfLow;
    const x1 = Math.min(cutX1 - enclosure, cx - halfLow);
    const x2 = Math.max(cutX2 + enclosure, cx + halfHigh);
    const y1 = Math.min(cutY1 - enclosure, cy - halfLow);
    const y2 = Math.max(cutY2 + enclosure, cy + halfHigh);
    out.push({
      id: `${idPrefix}-${layer}-${idx++}`,
      layer,
      x1,
      y1,
      x2,
      y2,
    });
  };

  const cSz = Math.max(2, tech.drcRules.contactMinSizeLambda || 2);
  const halfC = Math.floor(cSz / 2);
  const cX1 = cx - halfC;
  const cY1 = cy - halfC;
  const cX2 = cX1 + cSz;
  const cY2 = cY1 + cSz;

  const vSz = Math.max(2, tech.drcRules.via1SizeLambda || 2);
  const halfV = Math.floor(vSz / 2);
  const vX1 = cx - halfV;
  const vY1 = cy - halfV;
  const vX2 = vX1 + vSz;
  const vY2 = vY1 + vSz;

  const fromIsDiff = DIFF_LAYERS.has(fromLayer);
  const toIsDiff = DIFF_LAYERS.has(toLayer);

  // Case 1: Diff <-> Metal1..MetalN (or Diff <-> Poly via Metal1 bridge!)
  if (fromIsDiff || toIsDiff) {
    if (fromIsDiff && toIsDiff) {
      return { boxes: [], viaLabels: [], stepChain: '', fromLayer, toLayer };
    }
    const diffLayer = fromIsDiff ? fromLayer : toLayer;
    const otherLayer = fromIsDiff ? toLayer : fromLayer;
    const encDiff = Math.max(1, tech.drcRules.contactEnclosureDiffLambda || 1);
    const encM1 = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);

    // Bridge Diff <-> Metal1 with a DRC-clean Contact
    addEnclosedPad(diffLayer, cX1, cY1, cX2, cY2, encDiff);
    if (!hasExistingCutAt('contact')) {
      out.push({
        id: `${idPrefix}-contact-${idx++}`,
        layer: 'contact',
        x1: cX1,
        y1: cY1,
        x2: cX2,
        y2: cY2,
      });
    }
    viaLabels.push('Cont');
    addEnclosedPad('metal1', cX1, cY1, cX2, cY2, encM1);

    if (otherLayer !== 'metal1') {
      const upper = buildDrcCleanViaStack(
        cx,
        cy,
        'metal1',
        otherLayer,
        tech,
        `${idPrefix}-u`,
        existingBoxes
      );
      out.push(...upper.boxes);
      viaLabels.push(...upper.viaLabels);
    }

    const stepChain =
      viaLabels.length <= 2
        ? `${getShortLayerTag(fromLayer)}→${viaLabels.join('→')}→${getShortLayerTag(toLayer)}`
        : `${getShortLayerTag(fromLayer)}→${getShortLayerTag(toLayer)} (${viaLabels.length} Via)`;
    return { boxes: out, viaLabels, stepChain, fromLayer, toLayer };
  }

  // Case 2: Both layers live on ROUTABLE_METAL_STACK (poly, metal1 .. metal6)
  const iFrom = ROUTABLE_METAL_STACK.indexOf(fromLayer);
  const iTo = ROUTABLE_METAL_STACK.indexOf(toLayer);
  if (iFrom < 0 || iTo < 0 || iFrom > maxStackIdx || iTo > maxStackIdx) {
    return { boxes: [], viaLabels: [], stepChain: '', fromLayer, toLayer };
  }

  const lo = Math.min(iFrom, iTo);
  const hi = Math.max(iFrom, iTo);

  for (let s = lo; s < hi; s++) {
    const botLid = ROUTABLE_METAL_STACK[s];
    const topLid = ROUTABLE_METAL_STACK[s + 1];
    const viaLid = VIA_BETWEEN_STACK[s];

    if (viaLid === 'contact') {
      const encPoly = Math.max(1, tech.drcRules.contactEnclosurePolyLambda || 1);
      const encM1 = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);
      addEnclosedPad(botLid, cX1, cY1, cX2, cY2, encPoly);
      if (!hasExistingCutAt('contact')) {
        out.push({
          id: `${idPrefix}-contact-${idx++}`,
          layer: 'contact',
          x1: cX1,
          y1: cY1,
          x2: cX2,
          y2: cY2,
        });
      }
      viaLabels.push('Cont');
      addEnclosedPad(topLid, cX1, cY1, cX2, cY2, encM1);
    } else {
      const encBot = Math.max(1, tech.drcRules.via1EnclosureMetal1Lambda || 1);
      const encTop = Math.max(1, tech.drcRules.via1EnclosureMetal2Lambda || 1);
      addEnclosedPad(botLid, vX1, vY1, vX2, vY2, encBot);
      if (!hasExistingCutAt(viaLid)) {
        out.push({
          id: `${idPrefix}-${viaLid}-${idx++}`,
          layer: viaLid,
          x1: vX1,
          y1: vY1,
          x2: vX2,
          y2: vY2,
        });
      }
      viaLabels.push(getShortLayerTag(viaLid));
      addEnclosedPad(topLid, vX1, vY1, vX2, vY2, encTop);
    }
  }

  // Deduplicate redundant middle pads emitted on consecutive steps
  const deduped: LayoutBox[] = [];
  const seenKey = new Set<string>();
  for (const b of out) {
    const key = `${b.layer}:${b.x1},${b.y1},${b.x2},${b.y2}`;
    if (!seenKey.has(key)) {
      seenKey.add(key);
      deduped.push(b);
    }
  }

  const stepChain =
    viaLabels.length <= 2
      ? `${getShortLayerTag(fromLayer)}→${viaLabels.join('→')}→${getShortLayerTag(toLayer)}`
      : `${getShortLayerTag(fromLayer)}→${getShortLayerTag(toLayer)} (${viaLabels.length} Via)`;

  return {
    boxes: deduped,
    viaLabels,
    stepChain,
    fromLayer,
    toLayer,
  };
}

/** Finds the best extracted net name covering `(x, y)` on `layer` (or any conductive tile there). */
export function findExtractedNetAtPoint(
  x: number,
  y: number,
  layer: LayerId | null,
  nets: ExtractedNet[],
  worldToLocal?: (wx: number, wy: number) => { x: number; y: number }
): ExtractedNet | null {
  const conv = (r: Rect): Rect => {
    if (!worldToLocal) return r;
    const p1 = worldToLocal(r.x1, r.y1);
    const p2 = worldToLocal(r.x2, r.y2);
    return {
      x1: Math.min(p1.x, p2.x),
      y1: Math.min(p1.y, p2.y),
      x2: Math.max(p1.x, p2.x),
      y2: Math.max(p1.y, p2.y),
    };
  };

  let fallback: ExtractedNet | null = null;
  for (const n of nets) {
    for (const tile of n.tiles) {
      const tr = conv(tile);
      if (!boxContainsPt(tr, x, y, 0.5)) continue;
      if (!layer || tile.layer === layer) return n;
      if (!fallback) fallback = n;
    }
  }
  return fallback;
}

/**
 * Extracts a unified, deduplicated registry of EVERY routable pin/terminal in the current layout:
 *  1. Hierarchical SREF / AREF subcell ports (explicitly flags unconnected subcell ports as `isOpen: true`!)
 *  2. Passive PCell terminals (Poly Resistors, MIM Caps, MOM Caps via `passives` + `labels`)
 *  3. Top-level port & PCell labels (MOSFET PCell G/D/S, user labels IN/OUT/VDD/GND)
 *  4. Unlabeled raw MOSFET gate overhang tips & open S/D diffusion lobes
 */
export function extractSmartPins(params: {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
  mosfets: ExtractedMosfet[];
  passives: ExtractedPassive[];
  nets: ExtractedNet[];
  flylines?: RatsnestFlyline[];
  worldToLocal?: (wx: number, wy: number) => { x: number; y: number };
}): SmartPin[] {
  const {
    boxes,
    labels,
    instances,
    cellLibrary,
    mosfets,
    passives,
    nets,
    flylines = [],
    worldToLocal,
  } = params;

  const pins: SmartPin[] = [];
  const netByName = new Map<string, ExtractedNet>();
  for (const n of nets) {
    netByName.set(n.name, n);
  }

  // Collect flyline endpoint coordinates (in local frame) so any LVS-open port stays marked `isOpen: true`
  const flylinePts: Array<{ x: number; y: number; netName: string }> = [];
  for (const fl of flylines) {
    const p1 = worldToLocal ? worldToLocal(fl.x1, fl.y1) : { x: fl.x1, y: fl.y1 };
    const p2 = worldToLocal ? worldToLocal(fl.x2, fl.y2) : { x: fl.x2, y: fl.y2 };
    flylinePts.push({ x: p1.x, y: p1.y, netName: fl.netName });
    flylinePts.push({ x: p2.x, y: p2.y, netName: fl.netName });
  }

  const nearFlyline = (x: number, y: number): boolean =>
    flylinePts.some((fp) => Math.hypot(fp.x - x, fp.y - y) <= 5.5);

  const hasPinNearby = (x: number, y: number, layer: LayerId, tol = 2.2): boolean =>
    pins.some(
      (p) =>
        p.layer === layer &&
        Math.abs(p.x - x) <= tol &&
        Math.abs(p.y - y) <= tol
    );

  // Pre-build a quick list of top-level conductive boxes for external subcell connection checks
  const topConductiveBoxes = boxes.filter(
    (b) => isRoutablePinLayer(b.layer) || VIA_BETWEEN_STACK.includes(b.layer)
  );

  // Pre-compute rough bounding boxes of each instance so we can detect inter-instance abutment cleanly
  const instExpandedBoxes: Array<{ instId: string; boxes: Array<{ layer: LayerId; rect: Rect }> }> = [];
  const MAX_INSTANCE_TILES = 64;
  let totalTilesSeen = 0;

  for (const inst of instances) {
    const master = cellLibrary[inst.cellId];
    if (!master) continue;
    const cols = Math.max(1, inst.cols ?? 1);
    const rows = Math.max(1, inst.rows ?? 1);
    const instRects: Array<{ layer: LayerId; rect: Rect }> = [];
    for (let r = 0; r < rows && totalTilesSeen < MAX_INSTANCE_TILES; r++) {
      for (let c = 0; c < cols && totalTilesSeen < MAX_INSTANCE_TILES; c++) {
        totalTilesSeen++;
        const tr = buildInstanceTransform(inst, c, r);
        for (const mb of master.boxes) {
          if (!isRoutablePinLayer(mb.layer)) continue;
          const p1 = transformPoint(mb.x1, mb.y1, tr);
          const p2 = transformPoint(mb.x2, mb.y2, tr);
          instRects.push({
            layer: mb.layer,
            rect: {
              x1: Math.min(p1.x, p2.x),
              y1: Math.min(p1.y, p2.y),
              x2: Math.max(p1.x, p2.x),
              y2: Math.max(p1.y, p2.y),
            },
          });
        }
      }
    }
    instExpandedBoxes.push({ instId: inst.id, boxes: instRects });
  }

  // 1. HIERARCHICAL SUBCELL (SREF / AREF) PORTS
  let subTileCount = 0;
  for (const inst of instances) {
    const master = cellLibrary[inst.cellId];
    if (!master) continue;
    const cols = Math.max(1, inst.cols ?? 1);
    const rows = Math.max(1, inst.rows ?? 1);
    for (let r = 0; r < rows && subTileCount < MAX_INSTANCE_TILES; r++) {
      for (let c = 0; c < cols && subTileCount < MAX_INSTANCE_TILES; c++) {
        subTileCount++;
        const tr = buildInstanceTransform(inst, c, r);
        const tileTag = cols * rows > 1 ? `${inst.name}[${c},${r}]` : inst.name;
        for (const lbl of master.labels) {
          const lp = transformPoint(lbl.x, lbl.y, tr);
          const px = Math.round(lp.x);
          const py = Math.round(lp.y);
          const layer: LayerId = isRoutablePinLayer(lbl.layer) ? lbl.layer : 'metal1';
          if (hasPinNearby(px, py, layer, 1.5)) continue;

          // Check whether any top-level wire/contact OR another subcell instance physically touches this port
          const touchedByTop = topConductiveBoxes.some(
            (tb) =>
              (tb.layer === layer || VIA_BETWEEN_STACK.includes(tb.layer)) &&
              boxContainsPt(tb, px, py, 1)
          );
          const touchedByNeighborInst =
            !touchedByTop &&
            instExpandedBoxes.some(
              (other) =>
                other.instId !== inst.id &&
                other.boxes.some((ob) => ob.layer === layer && boxContainsPt(ob.rect, px, py, 0.5))
            );

          const exNet = findExtractedNetAtPoint(px, py, layer, nets, worldToLocal);
          const polarity = getPowerPolarity(lbl.text);
          const isOpen = (!touchedByTop && !touchedByNeighborInst) || nearFlyline(px, py);

          pins.push({
            id: `pin-sub-${inst.id}-${c}-${r}-${lbl.id}`,
            x: px,
            y: py,
            layer,
            pinName: `${tileTag}.${lbl.text}`,
            sourceKind: 'subcell',
            ownerId: inst.id,
            netName: exNet?.name || lbl.text,
            isOpen,
            isPower: Boolean(polarity),
            powerPolarity: polarity,
          });
        }
      }
    }
  }

  // 2. EXTRACTED PASSIVE TERMINALS (Poly Resistors, MIM Caps, MOM Caps!)
  const consumedLabelIds = new Set<string>();
  for (const pas of passives) {
    const terminals: Array<{
      anchor: { x: number; y: number; layer: LayerId } | undefined;
      netName: string;
      fallbackLabel: string;
      suffix: 'A' | 'B';
    }> = [
      {
        anchor: pas.pinA,
        netName: pas.netA,
        fallbackLabel: pas.kind === 'res' ? `${pas.id}.A` : `${pas.id}.BOT`,
        suffix: 'A',
      },
      {
        anchor: pas.pinB,
        netName: pas.netB,
        fallbackLabel: pas.kind === 'res' ? `${pas.id}.B` : `${pas.id}.TOP`,
        suffix: 'B',
      },
    ];

    for (const term of terminals) {
      if (!term.anchor) continue;
      const loc = worldToLocal
        ? worldToLocal(term.anchor.x, term.anchor.y)
        : { x: term.anchor.x, y: term.anchor.y };
      const px = Math.round(loc.x);
      const py = Math.round(loc.y);

      // Prefer a matching top-level label near this passive terminal (e.g. R_IN / R_OUT / CP / CM)
      const nearLbl = labels.find(
        (l) => !consumedLabelIds.has(l.id) && Math.hypot(l.x - px, l.y - py) <= 5
      );
      if (nearLbl) consumedLabelIds.add(nearLbl.id);

      // If a Contact + Metal1 pad already sits right on top of a Poly resistor pad, land cleanly on Metal1!
      let landingLayer: LayerId = nearLbl && isRoutablePinLayer(nearLbl.layer)
        ? nearLbl.layer
        : isRoutablePinLayer(term.anchor.layer)
        ? term.anchor.layer
        : 'metal1';
      if (landingLayer === 'poly') {
        const hasM1Contact =
          boxes.some((b) => b.layer === 'contact' && boxContainsPt(b, px, py, 2)) &&
          boxes.some((b) => b.layer === 'metal1' && boxContainsPt(b, px, py, 2));
        if (hasM1Contact) landingLayer = 'metal1';
      }

      if (hasPinNearby(px, py, landingLayer, 2)) continue;

      const netObj = netByName.get(term.netName);
      const extTerminals = (netObj?.connectedTerminals || []).length;
      const polarity = getPowerPolarity(term.netName);
      const isOpen =
        (!polarity && extTerminals <= 1) || nearFlyline(px, py);

      pins.push({
        id: `pin-pas-${pas.id}-${term.suffix}`,
        x: px,
        y: py,
        layer: landingLayer,
        pinName: nearLbl?.text || term.fallbackLabel,
        sourceKind: 'pcell_passive',
        ownerId: pas.groupId || pas.id,
        netName: term.netName,
        isOpen,
        isPower: Boolean(polarity),
        powerPolarity: polarity,
      });
    }
  }

  // 3. TOP-LEVEL LABELS (User Ports + MOSFET PCell G/D/S + Grouped Subcircuit Ports)
  for (const lbl of labels) {
    if (consumedLabelIds.has(lbl.id)) continue;
    const px = Math.round(lbl.x);
    const py = Math.round(lbl.y);
    const layer: LayerId = isRoutablePinLayer(lbl.layer) ? lbl.layer : 'metal1';
    if (hasPinNearby(px, py, layer, 2)) continue;

    const exNet = findExtractedNetAtPoint(px, py, layer, nets, worldToLocal);
    const netName = exNet?.name || lbl.text;
    const polarity = getPowerPolarity(netName) || getPowerPolarity(lbl.text);
    const termCount = exNet?.connectedTerminals.length ?? 0;

    // A PCell group label (e.g. MOSFET PCell G/D/S) is open if no external device/net shares its net yet
    const isGroupedPcellPin = Boolean(lbl.groupId) && isGenericPinPlaceholder(lbl.text);
    const hasExternalTouch = lbl.groupId
      ? topConductiveBoxes.some(
          (b) =>
            b.groupId !== lbl.groupId &&
            (b.layer === layer || VIA_BETWEEN_STACK.includes(b.layer)) &&
            boxContainsPt(b, px, py, 1)
        )
      : true;
    const isOpen =
      nearFlyline(px, py) ||
      (isGroupedPcellPin && !hasExternalTouch) ||
      (!polarity && termCount <= 1 && isGenericPinPlaceholder(lbl.text));

    pins.push({
      id: `pin-lbl-${lbl.id}`,
      x: px,
      y: py,
      layer,
      pinName: lbl.text,
      sourceKind: 'label',
      ownerId: lbl.groupId,
      netName,
      isOpen,
      isPower: Boolean(polarity),
      powerPolarity: polarity,
    });
  }

  // 4. BARE UNLABELED MOSFET GATES & OPEN S/D PADS (Only for reasonable-size blocks <= 80 MOS)
  if (mosfets.length <= 80) {
    const polyBoxes = boxes.filter((b) => b.layer === 'poly' && !b.isResistorBody);
    for (const mos of mosfets) {
      const ch = worldToLocal
        ? (() => {
            const p1 = worldToLocal(mos.channelBbox.x1, mos.channelBbox.y1);
            const p2 = worldToLocal(mos.channelBbox.x2, mos.channelBbox.y2);
            return {
              x1: Math.min(p1.x, p2.x),
              y1: Math.min(p1.y, p2.y),
              x2: Math.max(p1.x, p2.x),
              y2: Math.max(p1.y, p2.y),
            };
          })()
        : mos.channelBbox;
      const gcx = Math.round((ch.x1 + ch.x2) / 2);
      const gcy = Math.round((ch.y1 + ch.y2) / 2);

      // Gate pin (only add if no existing pin already sits near this gate net)
      const gateNetObj = netByName.get(mos.gateNet);
      const gateIsOpen =
        (isAutoNetName(mos.gateNet) && (gateNetObj?.connectedTerminals.length ?? 0) <= 1) ||
        nearFlyline(gcx, gcy);
      const hasGatePin = pins.some(
        (p) => p.netName === mos.gateNet && Math.hypot(p.x - gcx, p.y - gcy) <= 10
      );
      if (!hasGatePin && gateIsOpen) {
        // Place gate pin cleanly on the outer Poly extension tip (never right on top of the active channel!)
        const hostPoly = polyBoxes.find(
          (pb) =>
            Math.max(pb.x1, pb.x2) >= ch.x1 &&
            Math.min(pb.x1, pb.x2) <= ch.x2 &&
            Math.max(pb.y1, pb.y2) >= ch.y1 &&
            Math.min(pb.y1, pb.y2) <= ch.y2
        );
        let tipX = gcx;
        let tipY = ch.y1 - 2;
        if (hostPoly) {
          const py1 = Math.min(hostPoly.y1, hostPoly.y2);
          const py2 = Math.max(hostPoly.y1, hostPoly.y2);
          const px1 = Math.min(hostPoly.x1, hostPoly.x2);
          const px2 = Math.max(hostPoly.x1, hostPoly.x2);
          const topExt = py2 - ch.y2;
          const botExt = ch.y1 - py1;
          const rightExt = px2 - ch.x2;
          const leftExt = ch.x1 - px1;
          const maxExt = Math.max(topExt, botExt, rightExt, leftExt);
          if (maxExt === botExt) {
            tipX = gcx;
            tipY = Math.round(py1 + Math.min(1, botExt / 2));
          } else if (maxExt === topExt) {
            tipX = gcx;
            tipY = Math.round(py2 - Math.min(1, topExt / 2));
          } else if (maxExt === leftExt) {
            tipX = Math.round(px1 + Math.min(1, leftExt / 2));
            tipY = gcy;
          } else {
            tipX = Math.round(px2 - Math.min(1, rightExt / 2));
            tipY = gcy;
          }
        }
        if (!hasPinNearby(tipX, tipY, 'poly', 2)) {
          pins.push({
            id: `pin-mos-g-${mos.id}`,
            x: tipX,
            y: tipY,
            layer: 'poly',
            pinName: `${mos.id}.G`,
            sourceKind: 'mosfet',
            ownerId: mos.id,
            netName: mos.gateNet,
            isOpen: true,
            isPower: false,
          });
        }
      }

      // Open unlabeled S/D diffusion lobes (if user drew a raw MOSFET without S/D contacts yet!)
      const diffLayer: LayerId = mos.type === 'nmos' ? 'ndiff' : 'pdiff';
      const sdCheck: Array<{ netName: string; role: 'D' | 'S'; side: -1 | 1 }> = [
        { netName: mos.sourceNet, role: 'S', side: -1 },
        { netName: mos.drainNet, role: 'D', side: 1 },
      ];
      for (const sd of sdCheck) {
        if (!isAutoNetName(sd.netName)) continue;
        const sdNet = netByName.get(sd.netName);
        if ((sdNet?.connectedTerminals.length ?? 0) > 1) continue;
        const px = sd.side < 0 ? Math.round(ch.x1 - 3) : Math.round(ch.x2 + 3);
        const py = gcy;
        const touchesDiff = boxes.some(
          (b) => b.layer === diffLayer && boxContainsPt(b, px, py, 1)
        );
        if (!touchesDiff) continue;
        if (pins.some((p) => Math.hypot(p.x - px, p.y - py) <= 4.5)) continue;
        pins.push({
          id: `pin-mos-${sd.role.toLowerCase()}-${mos.id}`,
          x: px,
          y: py,
          layer: diffLayer,
          pinName: `${mos.id}.${sd.role}`,
          sourceKind: 'mosfet',
          ownerId: mos.id,
          netName: sd.netName,
          isOpen: true,
          isPower: false,
        });
      }
    }
  }

  return pins;
}

/** Checks whether connecting `sourceNet` to `targetPin` would cause an unintended net short! */
export function classifyPinConnectionSafety(
  sourceNetName: string | null,
  targetPin: SmartPin,
  flylinePartnerNets: Set<string>,
  sourceIsOpen = false
): 'safe' | 'ratsnest' | 'short_conflict' {
  if (!sourceNetName) return 'safe';

  const srcUp = sourceNetName.trim().toUpperCase().replace(/#\d+$/, '');
  const tgtUp = targetPin.netName.trim().toUpperCase().replace(/#\d+$/, '');
  const srcHint = srcUp.replace(/^.*[.:]/, '');
  const tgtHint = tgtUp.replace(/^.*[.:]/, '');
  const pinHint = targetPin.pinName.trim().toUpperCase().replace(/^.*[.:]/, '');

  if (srcUp && tgtUp && srcUp === tgtUp) {
    return flylinePartnerNets.has(tgtUp) || flylinePartnerNets.has(tgtHint) ? 'ratsnest' : 'safe';
  }
  if (
    flylinePartnerNets.has(tgtUp) ||
    flylinePartnerNets.has(tgtHint) ||
    flylinePartnerNets.has(pinHint) ||
    flylinePartnerNets.has(targetPin.pinName.toUpperCase())
  ) {
    return 'ratsnest';
  }

  const srcPol = getPowerPolarity(srcUp);
  const tgtPol = targetPin.powerPolarity ?? getPowerPolarity(tgtUp);

  // Opposite power rails (VDD <-> GND) are ALWAYS a hard short conflict!
  if (srcPol && tgtPol && srcPol !== tgtPol) {
    return 'short_conflict';
  }

  // Same power rail (VDD <-> VDD or GND <-> GND) is ALWAYS safe!
  if (srcPol && tgtPol && srcPol === tgtPol) {
    return 'safe';
  }

  // If the target is an open non-power pin (PCell terminal or unconnected subcell signal port) -> SAFE!
  if (targetPin.isOpen && !tgtPol) {
    return 'safe';
  }

  // If the SOURCE is an open non-power pin (e.g. freshly placed PCell/subcell port R_IN or U1:IN landing on OUT) -> SAFE!
  if (sourceIsOpen && !srcPol && !tgtPol) {
    return 'safe';
  }

  // Unnamed auto-net (NET_7) can safely connect to any non-conflicting net
  if (isAutoNetName(sourceNetName) || isAutoNetName(targetPin.netName)) {
    return 'safe';
  }

  // Power rail <-> already-connected named signal net -> SHORT conflict!
  if ((srcPol && !tgtPol && !targetPin.isOpen) || (!srcPol && tgtPol && !isGenericPinPlaceholder(srcUp))) {
    return 'short_conflict';
  }

  // Two distinct explicitly named, already-connected signal nets (e.g. IN <-> OUT) -> SHORT conflict!
  if (!isGenericPinPlaceholder(srcUp) && !isGenericPinPlaceholder(tgtUp) && !targetPin.isOpen) {
    return 'short_conflict';
  }

  return 'safe';
}

/**
 * Computes the cleanest DRC-safe landing point `(x, y)` on a conductive net tile for `cursorPt`.
 * - Thin rails/buses snap cleanly to their centerline with end inset.
 * - Giant plates (e.g. MIM cap plates or wide bond pads) clamp `(x, y)` inside `[x1+m, x2-m]×[y1+m, y2-m]`
 *   so auto-vias land anywhere on the plate with zero edge overhang!
 */
function nearestLandingPointOnTile(
  tile: Rect,
  cursor: { x: number; y: number },
  insetMargin: number
): { x: number; y: number; dist: number; rawDist: number } {
  const x1 = Math.min(tile.x1, tile.x2);
  const x2 = Math.max(tile.x1, tile.x2);
  const y1 = Math.min(tile.y1, tile.y2);
  const y2 = Math.max(tile.y1, tile.y2);
  const w = x2 - x1;
  const h = y2 - y1;

  // Raw Euclidean distance from cursor to the rectangle (0 anywhere inside!)
  const rx = Math.max(x1, Math.min(x2, cursor.x));
  const ry = Math.max(y1, Math.min(y2, cursor.y));
  const rawDist = Math.hypot(rx - cursor.x, ry - cursor.y);

  const mx = Math.min(insetMargin, Math.floor(w / 2));
  const my = Math.min(insetMargin, Math.floor(h / 2));

  let lx: number;
  let ly: number;
  if (w <= 8 && h <= 8) {
    lx = Math.round((x1 + x2) / 2);
    ly = Math.round((y1 + y2) / 2);
  } else if (w > h && h <= 8) {
    // Horizontal rail / bus -> exact centerline Y
    ly = Math.round((y1 + y2) / 2);
    lx = Math.round(Math.max(x1 + mx, Math.min(x2 - mx, cursor.x)));
  } else if (h > w && w <= 8) {
    // Vertical bus / plate tab -> exact centerline X
    lx = Math.round((x1 + x2) / 2);
    ly = Math.round(Math.max(y1 + my, Math.min(y2 - my, cursor.y)));
  } else {
    // Wide plate (e.g. MIM capacitor plate or wide power trunk) -> land anywhere cleanly inside!
    lx = Math.round(Math.max(x1 + mx, Math.min(x2 - mx, cursor.x)));
    ly = Math.round(Math.max(y1 + my, Math.min(y2 - my, cursor.y)));
  }

  return { x: lx, y: ly, dist: Math.hypot(lx - cursor.x, ly - cursor.y), rawDist };
}

/**
 * Intermediate-Layer Via Short Guard:
 * Checks whether any conductive pad inside a multi-layer `viaBoxes` staircase (e.g. M3 inside M1->M4)
 * would physically collide with a tile belonging to a DIFFERENT net (e.g. punching through a MIM bottom plate!).
 */
function viaStackCollidesOtherNet(
  viaBoxes: LayoutBox[],
  allowedNetIds: Set<string>,
  allowedNetNamesUpper: Set<string>,
  nets: ExtractedNet[],
  convRect: (r: Rect) => Rect
): string | null {
  if (viaBoxes.length === 0) return null;
  const conductivePads = viaBoxes.filter((b) => isRoutablePinLayer(b.layer));
  if (conductivePads.length === 0) return null;

  for (const net of nets) {
    if (allowedNetIds.has(net.id)) continue;
    const nUp = net.name.trim().toUpperCase().replace(/#\d+$/, '');
    if (nUp && allowedNetNamesUpper.has(nUp)) continue;
    for (const tile of net.tiles) {
      const tr = convRect(tile);
      for (const pad of conductivePads) {
        if (pad.layer !== tile.layer) continue;
        // Overlap check with 0.5λ tolerance (touching/overlapping another net on the same metal layer = SHORT!)
        if (
          Math.max(pad.x1, pad.x2) > tr.x1 - 0.5 &&
          Math.min(pad.x1, pad.x2) < tr.x2 + 0.5 &&
          Math.max(pad.y1, pad.y2) > tr.y1 - 0.5 &&
          Math.min(pad.y1, pad.y2) < tr.y2 + 0.5
        ) {
          return net.name;
        }
      }
    }
  }
  return null;
}

/**
 * Net-Aware Magnetic Pin & Whole-Net Conductor Surface Snap for Wire Routing!
 * - Snaps cleanly to exact PCell/Subcell pin centers OR ANYWHERE along a net's metal rail/plate
 *   (e.g. anywhere along a 120λ GND rail or 60λ MIM Capacitor plate — no need to chase tiny port labels!).
 * - Computes exact PDK-DRC-0 Auto-Via/Contact staircases when layers differ AND protects intermediate
 *   metal layers against punching through a different net (e.g. MIM bottom plate M3 under top plate M4!).
 * - Never magnetically pulls toward a conflicting named net (e.g. VDD while routing IN);
 *   only shows a clear red `short_warn` if cursor is placed directly over it.
 */
export function findMagneticWireTarget(params: {
  cursorPt: { x: number; y: number };
  wireAnchor: { x: number; y: number } | null;
  wireLayer: LayerId;
  smartPins: SmartPin[];
  boxes: LayoutBox[];
  nets: ExtractedNet[];
  flylines?: RatsnestFlyline[];
  tech: TechFile;
  worldToLocal?: (wx: number, wy: number) => { x: number; y: number };
  captureRadiusLambda?: number;
}): MagneticWireSnapResult {
  const {
    cursorPt,
    wireAnchor,
    wireLayer,
    smartPins,
    boxes,
    nets,
    flylines = [],
    tech,
    worldToLocal,
    captureRadiusLambda = 5.5,
  } = params;

  if (smartPins.length === 0 && nets.length === 0) {
    return {
      mode: 'none',
      pin: null,
      targetPt: cursorPt,
      viaBoxes: [],
      viaChain: '',
      isRatsnestMatch: false,
      sourceNetName: null,
    };
  }

  const convRect = (r: Rect): Rect => {
    if (!worldToLocal) return r;
    const p1 = worldToLocal(r.x1, r.y1);
    const p2 = worldToLocal(r.x2, r.y2);
    return {
      x1: Math.min(p1.x, p2.x),
      y1: Math.min(p1.y, p2.y),
      x2: Math.max(p1.x, p2.x),
      y2: Math.max(p1.y, p2.y),
    };
  };

  // Resolve what net & physical net island the active wire is carrying from wireAnchor
  let sourceNetName: string | null = null;
  let sourceNetId: string | null = null;
  let sourceIsOpen = false;
  if (wireAnchor) {
    const anchorNet = findExtractedNetAtPoint(
      wireAnchor.x,
      wireAnchor.y,
      wireLayer,
      nets,
      worldToLocal
    );
    if (anchorNet) {
      sourceNetName = anchorNet.name;
      sourceNetId = anchorNet.id;
    }
    const anchorPin = smartPins.find(
      (p) => Math.hypot(p.x - wireAnchor.x, p.y - wireAnchor.y) <= 2.5
    );
    if (anchorPin) {
      if (anchorPin.netName) sourceNetName = anchorPin.netName;
      if (!sourceNetId) {
        const pNet = findExtractedNetAtPoint(
          anchorPin.x,
          anchorPin.y,
          anchorPin.layer,
          nets,
          worldToLocal
        );
        if (pNet) sourceNetId = pNet.id;
      }
      sourceIsOpen = anchorPin.isOpen;
    } else if (anchorNet) {
      sourceIsOpen =
        (anchorNet.connectedTerminals?.length ?? 0) <= 1 &&
        !anchorNet.isGround &&
        !anchorNet.isSupply;
    }
  }

  const flylinePartners = new Set<string>();
  const flylineNetSet = new Set<string>();
  for (const fl of flylines) {
    const flUp = fl.netName.toUpperCase().replace(/#\d+$/, '');
    flylineNetSet.add(flUp);
    if (sourceNetName) {
      const srcUp = sourceNetName.toUpperCase().replace(/#\d+$/, '');
      const srcHint = srcUp.replace(/^.*[.:]/, '');
      if (flUp === srcUp || flUp === srcHint) {
        flylinePartners.add(flUp);
      }
    }
  }

  let bestConnect: {
    pin: SmartPin;
    score: number;
    isRatsnest: boolean;
    viaBoxes: LayoutBox[];
    viaChain: string;
    snappedTileRect?: Rect;
  } | null = null;
  let nearestConflict: { pin: SmartPin; dist: number } | null = null;

  const checkViaSafe = (
    lx: number,
    ly: number,
    targetLayer: LayerId,
    targetNetId: string | null,
    targetNetName: string
  ): { ok: boolean; boxes: LayoutBox[]; chain: string } => {
    if (!wireAnchor || wireLayer === targetLayer) {
      return { ok: true, boxes: [], chain: '' };
    }
    const vs = buildDrcCleanViaStack(lx, ly, wireLayer, targetLayer, tech, 'ghost-via', boxes);
    if (vs.boxes.length === 0) return { ok: false, boxes: [], chain: '' };
    const allowedIds = new Set<string>();
    if (sourceNetId) allowedIds.add(sourceNetId);
    if (targetNetId) allowedIds.add(targetNetId);
    const allowedNames = new Set<string>();
    if (sourceNetName) allowedNames.add(sourceNetName.trim().toUpperCase().replace(/#\d+$/, ''));
    if (targetNetName) allowedNames.add(targetNetName.trim().toUpperCase().replace(/#\d+$/, ''));
    const blockedBy = viaStackCollidesOtherNet(vs.boxes, allowedIds, allowedNames, nets, convRect);
    if (blockedBy) return { ok: false, boxes: [], chain: '' };
    return { ok: true, boxes: vs.boxes, chain: vs.stepChain };
  };

  // PASS 1: Exact SmartPin centers (highest precision on small pads, MOSFET tips & subcell pins)
  for (const pin of smartPins) {
    if (wireAnchor && Math.hypot(pin.x - wireAnchor.x, pin.y - wireAnchor.y) <= 2.5) {
      continue;
    }
    const dist = Math.hypot(pin.x - cursorPt.x, pin.y - cursorPt.y);
    if (dist > captureRadiusLambda) continue;

    if (!wireAnchor) {
      if (dist > Math.min(4.5, captureRadiusLambda)) continue;
      const score = dist - (pin.isOpen ? 1.8 : 0.4);
      if (!bestConnect || score < bestConnect.score) {
        bestConnect = { pin, score, isRatsnest: false, viaBoxes: [], viaChain: '' };
      }
      continue;
    }

    const safety = classifyPinConnectionSafety(sourceNetName, pin, flylinePartners, sourceIsOpen);
    if (safety === 'short_conflict') {
      if (dist <= 2.2 && (!nearestConflict || dist < nearestConflict.dist)) {
        nearestConflict = { pin, dist };
      }
      continue;
    }

    // Never magnetically snap a wire back onto ANY pin already belonging to the exact same physical net island!
    // (Disconnected Split-Net islands have DIFFERENT net.id values, so bridging GND#1 -> GND#2 still works cleanly!)
    const pinNet = findExtractedNetAtPoint(pin.x, pin.y, pin.layer, nets, worldToLocal);
    if (sourceNetId && pinNet && pinNet.id === sourceNetId) {
      continue;
    }

    const viaCheck = checkViaSafe(pin.x, pin.y, pin.layer, pinNet?.id ?? null, pin.netName);
    if (!viaCheck.ok) continue;

    const isRatsnest = safety === 'ratsnest';
    const score =
      dist -
      (isRatsnest ? 3.5 : 0) -
      (pin.isOpen ? 1.5 : 0) -
      (pin.layer === wireLayer ? 0.5 : 0);

    if (!bestConnect || score < bestConnect.score) {
      bestConnect = {
        pin,
        score,
        isRatsnest,
        viaBoxes: viaCheck.boxes,
        viaChain: viaCheck.chain,
      };
    }
  }

  // PASS 2: Whole-Net Conductor Surface Magnet (snap ANYWHERE along a net's metal rail or capacitor plate!)
  const surfaceCapture = wireAnchor ? Math.min(4.0, captureRadiusLambda) : 1.5;
  const insetMargin = Math.max(2, Math.ceil((tech.drcRules.via1SizeLambda || 2) / 2) + 1);
  let scannedTiles = 0;
  const MAX_SCAN_TILES = 1500;

  for (const net of nets) {
    if (scannedTiles >= MAX_SCAN_TILES) break;
    // Skip disconnected 0-terminal unlabeled dummy junk islands
    const hasMeaningfulIdentity =
      net.isLabeled ||
      net.isGround ||
      net.isSupply ||
      (net.connectedTerminals?.length ?? 0) > 0;
    if (!hasMeaningfulIdentity) continue;

    const netUp = net.name.trim().toUpperCase().replace(/#\d+$/, '');
    const netHint = netUp.replace(/^.*[.:]/, '');
    const polarity = net.isSupply
      ? 'vdd'
      : net.isGround
      ? 'gnd'
      : getPowerPolarity(net.name);
    const isOpenNet =
      flylineNetSet.has(netUp) ||
      flylineNetSet.has(netHint) ||
      (!polarity && (net.connectedTerminals?.length ?? 0) <= 1);

    for (const tile of net.tiles) {
      if (scannedTiles++ >= MAX_SCAN_TILES) break;
      if (!isRoutablePinLayer(tile.layer)) continue;
      // Avoid sticky snapping to raw diffusion channels unless cursor is directly inside a pad
      const isMetal = tile.layer.startsWith('metal');
      const maxD = isMetal ? surfaceCapture : tile.layer === 'poly' ? Math.min(2.5, surfaceCapture) : 1.0;

      const tr = convRect(tile);
      // Fast AABB reject before exact landing calculation
      if (
        cursorPt.x < tr.x1 - maxD ||
        cursorPt.x > tr.x2 + maxD ||
        cursorPt.y < tr.y1 - maxD ||
        cursorPt.y > tr.y2 + maxD
      ) {
        continue;
      }

      const land = nearestLandingPointOnTile(tr, cursorPt, insetMargin);
      if (land.rawDist > maxD) continue;

      // Skip snapping back onto ANY layer/tile of the exact same physical electrical island we started from!
      // (e.g., starting on R1:IN M1 pad must NEVER self-snap back onto R1:IN's own Poly leg 2λ away;
      // disconnected Split-Net islands have distinct net.id values, so bridging GND#1 -> GND#2 still works!)
      if (wireAnchor && sourceNetId && net.id === sourceNetId) {
        continue;
      }
      if (wireAnchor && Math.hypot(land.x - wireAnchor.x, land.y - wireAnchor.y) <= 2.5) {
        continue;
      }

      const virtualPin: SmartPin = {
        id: `surf-${net.id}-${tile.layer}-${land.x}-${land.y}`,
        x: land.x,
        y: land.y,
        layer: tile.layer,
        pinName: net.name,
        sourceKind: isOpenNet ? 'pcell_passive' : 'label',
        netName: net.name,
        isOpen: isOpenNet,
        isPower: Boolean(polarity),
        powerPolarity: polarity,
        padRect: tr,
      };

      if (!wireAnchor) {
        // Pre-start surface pickup: prefer exact active wireLayer, else higher metal (e.g. M4/M3/M1)
        const layerRank = ROUTABLE_METAL_STACK.indexOf(tile.layer);
        const score =
          land.rawDist +
          0.6 - // slight preference for exact SmartPin center when cursor is right on a pin label
          (tile.layer === wireLayer ? 0.5 : 0) -
          (isMetal ? 0.3 + layerRank * 0.04 : 0);
        if (!bestConnect || score < bestConnect.score) {
          bestConnect = {
            pin: virtualPin,
            score,
            isRatsnest: false,
            viaBoxes: [],
            viaChain: '',
            snappedTileRect: tr,
          };
        }
        continue;
      }

      const safety = classifyPinConnectionSafety(
        sourceNetName,
        virtualPin,
        flylinePartners,
        sourceIsOpen
      );
      if (safety === 'short_conflict') {
        if (land.rawDist <= 1.2 && (!nearestConflict || land.rawDist < nearestConflict.dist)) {
          nearestConflict = { pin: virtualPin, dist: land.rawDist };
        }
        continue;
      }

      const viaCheck = checkViaSafe(land.x, land.y, tile.layer, net.id, net.name);
      if (!viaCheck.ok) continue;

      const isRatsnest = safety === 'ratsnest';
      const score =
        land.rawDist +
        0.35 -
        (isRatsnest ? 3.8 : 0) -
        (isOpenNet ? 1.2 : 0) -
        (tile.layer === wireLayer ? 0.7 : 0) -
        (isMetal ? 0.4 : 0);

      if (!bestConnect || score < bestConnect.score) {
        bestConnect = {
          pin: virtualPin,
          score,
          isRatsnest,
          viaBoxes: viaCheck.boxes,
          viaChain: viaCheck.chain,
          snappedTileRect: tr,
        };
      }
    }
  }

  if (bestConnect) {
    return {
      mode: 'connect',
      pin: bestConnect.pin,
      targetPt: { x: bestConnect.pin.x, y: bestConnect.pin.y },
      viaBoxes: bestConnect.viaBoxes,
      viaChain: bestConnect.viaChain,
      isRatsnestMatch: bestConnect.isRatsnest,
      sourceNetName,
      snappedTileRect: bestConnect.snappedTileRect,
    };
  }

  if (nearestConflict) {
    return {
      mode: 'short_warn',
      pin: nearestConflict.pin,
      targetPt: cursorPt,
      viaBoxes: [],
      viaChain: '',
      isRatsnestMatch: false,
      sourceNetName,
      conflictNetName: nearestConflict.pin.netName || nearestConflict.pin.pinName,
    };
  }

  return {
    mode: 'none',
    pin: null,
    targetPt: cursorPt,
    viaBoxes: [],
    viaChain: '',
    isRatsnestMatch: false,
    sourceNetName,
  };
}

/** Builds clean Manhattan bridge boxes connecting `(x1,y1)` -> `(x2,y2)` on `layer` with PDK min width. */
function buildStitchWireBoxes(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  layer: LayerId,
  tech: TechFile,
  idPrefix: string
): LayoutBox[] {
  const w = Math.max(2, tech.layers[layer]?.minWidthLambda || 3);
  const halfLow = Math.floor(w / 2);
  const halfHigh = w - halfLow;
  const out: LayoutBox[] = [];

  if (x1 === x2 && y1 === y2) return out;
  if (x1 === x2) {
    out.push({
      id: `${idPrefix}-v`,
      layer,
      x1: x1 - halfLow,
      x2: x1 + halfHigh,
      y1: Math.min(y1, y2) - halfLow,
      y2: Math.max(y1, y2) + halfHigh,
    });
    return out;
  }
  if (y1 === y2) {
    out.push({
      id: `${idPrefix}-h`,
      layer,
      x1: Math.min(x1, x2) - halfLow,
      x2: Math.max(x1, x2) + halfHigh,
      y1: y1 - halfLow,
      y2: y1 + halfHigh,
    });
    return out;
  }

  // L-shaped clean Manhattan bend
  out.push({
    id: `${idPrefix}-h`,
    layer,
    x1: Math.min(x1, x2) - halfLow,
    x2: Math.max(x1, x2) + halfHigh,
    y1: y1 - halfLow,
    y2: y1 + halfHigh,
  });
  out.push({
    id: `${idPrefix}-v`,
    layer,
    x1: x2 - halfLow,
    x2: x2 + halfHigh,
    y1: Math.min(y1, y2) - halfLow,
    y2: Math.max(y1, y2) + halfHigh,
  });
  return out;
}

/**
 * Computes Figma-style pin alignment guides + DRC-clean Quick-Stitch proposals
 * when placing a PCell/subcell or dropping a dragged block next to existing pins!
 */
export function computePlacementPinAssists(params: {
  movingPins: SmartPin[];
  stationaryPins: SmartPin[];
  existingBoxes: LayoutBox[];
  tech: TechFile;
  nets?: ExtractedNet[];
  worldToLocal?: (wx: number, wy: number) => { x: number; y: number };
  maxStitchDistLambda?: number;
  maxPairs?: number;
  idPrefix?: string;
}): PlacementPinAssistResult {
  const {
    movingPins,
    stationaryPins,
    existingBoxes,
    tech,
    nets = [],
    worldToLocal,
    maxStitchDistLambda = 14,
    maxPairs = 4,
    idPrefix = 'pstitch',
  } = params;

  const convRect = (r: Rect): Rect => {
    if (!worldToLocal) return r;
    const p1 = worldToLocal(r.x1, r.y1);
    const p2 = worldToLocal(r.x2, r.y2);
    return {
      x1: Math.min(p1.x, p2.x),
      y1: Math.min(p1.y, p2.y),
      x2: Math.max(p1.x, p2.x),
      y2: Math.max(p1.y, p2.y),
    };
  };

  // Build effective stationary targets: exact pins PLUS nearest points on wide metal rails/plates!
  const effectiveStationary: SmartPin[] = [...stationaryPins];
  if (nets.length > 0 && movingPins.length > 0) {
    const movingNetNames = new Set(
      movingPins.map((p) => p.netName.trim().toUpperCase()).filter(Boolean)
    );
    const insetMargin = Math.max(2, Math.ceil((tech.drcRules.via1SizeLambda || 2) / 2) + 1);
    let tileBudget = 0;
    for (const net of nets) {
      if (tileBudget >= 600) break;
      const netUp = net.name.trim().toUpperCase();
      if (!net.isLabeled && !net.isGround && !net.isSupply && (net.connectedTerminals?.length ?? 0) === 0) {
        continue;
      }
      // Don't project moving pins onto their own unmoved ghost tiles
      if (movingNetNames.has(netUp) && !net.isGround && !net.isSupply) continue;
      const pol = net.isSupply ? 'vdd' : net.isGround ? 'gnd' : getPowerPolarity(net.name);
      const isOpenNet = !pol && (net.connectedTerminals?.length ?? 0) <= 1;

      for (const tile of net.tiles) {
        if (tileBudget++ >= 600) break;
        if (!tile.layer.startsWith('metal')) continue;
        const tr = convRect(tile);
        const tw = tr.x2 - tr.x1;
        const th = tr.y2 - tr.y1;
        if (tw <= 8 && th <= 8) continue; // small pads are already covered by stationaryPins!

        for (const mPin of movingPins) {
          if (
            mPin.x < tr.x1 - maxStitchDistLambda ||
            mPin.x > tr.x2 + maxStitchDistLambda ||
            mPin.y < tr.y1 - maxStitchDistLambda ||
            mPin.y > tr.y2 + maxStitchDistLambda
          ) {
            continue;
          }
          const land = nearestLandingPointOnTile(tr, mPin, insetMargin);
          const mDist = Math.abs(land.x - mPin.x) + Math.abs(land.y - mPin.y);
          if (mDist > maxStitchDistLambda) continue;
          // Skip if an existing stationary pin is already right at this landing point
          if (
            effectiveStationary.some(
              (sp) => sp.layer === tile.layer && Math.hypot(sp.x - land.x, sp.y - land.y) <= 3
            )
          ) {
            continue;
          }
          effectiveStationary.push({
            id: `psurf-${net.id}-${tile.layer}-${land.x}-${land.y}`,
            x: land.x,
            y: land.y,
            layer: tile.layer,
            pinName: net.name,
            sourceKind: 'label',
            netName: net.name,
            isOpen: isOpenNet,
            isPower: Boolean(pol),
            powerPolarity: pol,
            padRect: tr,
          });
        }
      }
    }
  }

  const alignmentGuides: SmartGuideLine[] = [];
  const candidates: Array<{
    mPin: SmartPin;
    sPin: SmartPin;
    dist: number;
    score: number;
  }> = [];

  for (const mPin of movingPins) {
    for (const sPin of effectiveStationary) {
      // Never pair opposite power rails or signal-to-power mismatch
      if (mPin.powerPolarity && sPin.powerPolarity && mPin.powerPolarity !== sPin.powerPolarity) {
        continue;
      }
      if (mPin.isPower !== sPin.isPower) {
        // Only allow generic PCell pin (e.g. Resistor R_IN or MOSFET S) to snap to VDD/GND if very close
        if (!isGenericPinPlaceholder(mPin.pinName) && !isGenericPinPlaceholder(sPin.pinName)) {
          continue;
        }
      }
      // Avoid shorting two distinct non-open named signals (e.g. IN <-> OUT on already-wired cells)
      const safety = classifyPinConnectionSafety(
        mPin.netName || mPin.pinName,
        sPin,
        new Set(),
        mPin.isOpen
      );
      if (safety === 'short_conflict') continue;

      const dx = Math.abs(mPin.x - sPin.x);
      const dy = Math.abs(mPin.y - sPin.y);
      const dist = dx + dy;

      // Exact X or Y alignment guide (even at longer reach up to 60λ!)
      if (dx === 0 && dy > 0 && dy <= 60 && alignmentGuides.length < 6) {
        alignmentGuides.push({
          axis: 'x',
          coord: mPin.x,
          kind: 'center',
          spanStart: Math.min(mPin.y, sPin.y),
          spanEnd: Math.max(mPin.y, sPin.y),
        });
      } else if (dy === 0 && dx > 0 && dx <= 60 && alignmentGuides.length < 6) {
        alignmentGuides.push({
          axis: 'y',
          coord: mPin.y,
          kind: 'center',
          spanStart: Math.min(mPin.x, sPin.x),
          spanEnd: Math.max(mPin.x, sPin.x),
        });
      }

      if (dist > maxStitchDistLambda) continue;
      // Already physically overlapping on the exact same layer -> no stitch needed!
      if (dist <= 1 && mPin.layer === sPin.layer) continue;

      // Score: aligned & same-power or open signal pairs win
      const samePowerBonus = mPin.powerPolarity && mPin.powerPolarity === sPin.powerPolarity ? 5 : 0;
      const openBonus = mPin.isOpen || sPin.isOpen ? 2 : 0;
      const straightBonus = dx === 0 || dy === 0 ? 2 : 0;
      candidates.push({
        mPin,
        sPin,
        dist,
        score: dist - samePowerBonus - openBonus - straightBonus,
      });
    }
  }

  candidates.sort((a, b) => a.score - b.score);

  const usedMoving = new Set<string>();
  const usedStationary = new Set<string>();
  const pairs: PlacementPinStitchPair[] = [];
  const allStitchBoxes: LayoutBox[] = [];

  for (const cand of candidates) {
    if (pairs.length >= maxPairs) break;
    if (usedMoving.has(cand.mPin.id) || usedStationary.has(cand.sPin.id)) continue;
    usedMoving.add(cand.mPin.id);
    usedStationary.add(cand.sPin.id);

    // Route on the higher/metal layer when layers differ, and drop a DRC-clean via at the lower-layer pin!
    const iM = ROUTABLE_METAL_STACK.indexOf(cand.mPin.layer);
    const iS = ROUTABLE_METAL_STACK.indexOf(cand.sPin.layer);
    const wireLayer: LayerId =
      iM >= 1 && iS >= 1
        ? iM >= iS
          ? cand.mPin.layer
          : cand.sPin.layer
        : iM >= 1
        ? cand.mPin.layer
        : iS >= 1
        ? cand.sPin.layer
        : 'metal1';

    const wireBoxes = buildStitchWireBoxes(
      cand.mPin.x,
      cand.mPin.y,
      cand.sPin.x,
      cand.sPin.y,
      wireLayer,
      tech,
      `${idPrefix}-w${pairs.length}`
    );

    const viaBoxes: LayoutBox[] = [];
    const chains: string[] = [];
    if (cand.mPin.layer !== wireLayer) {
      const vs = buildDrcCleanViaStack(
        cand.mPin.x,
        cand.mPin.y,
        cand.mPin.layer,
        wireLayer,
        tech,
        `${idPrefix}-vm${pairs.length}`,
        existingBoxes
      );
      viaBoxes.push(...vs.boxes);
      if (vs.stepChain) chains.push(vs.stepChain);
    }
    if (cand.sPin.layer !== wireLayer) {
      const vs = buildDrcCleanViaStack(
        cand.sPin.x,
        cand.sPin.y,
        wireLayer,
        cand.sPin.layer,
        tech,
        `${idPrefix}-vs${pairs.length}`,
        existingBoxes
      );
      viaBoxes.push(...vs.boxes);
      if (vs.stepChain) chains.push(vs.stepChain);
    }

    const cleanM = cand.mPin.pinName.replace(/^.*[.:]/, '');
    const cleanS = cand.sPin.pinName.replace(/^.*[.:]/, '');
    const label = cleanM === cleanS ? cleanM : `${cleanS}→${cleanM}`;

    pairs.push({
      movingPin: cand.mPin,
      targetPin: cand.sPin,
      manhattanDist: cand.dist,
      wireLayer,
      wireBoxes,
      viaBoxes,
      viaChain: chains.join(' · '),
      label,
    });
    allStitchBoxes.push(...wireBoxes, ...viaBoxes);
  }

  const previewNames = pairs
    .slice(0, 2)
    .map((p) => p.label)
    .join(', ');
  const moreSuffix = pairs.length > 2 ? ` +${pairs.length - 2}` : '';

  return {
    pairs,
    allStitchBoxes,
    alignmentGuides,
    summaryEn:
      pairs.length === 1
        ? `Stitch 1 port (${previewNames})`
        : `Stitch ${pairs.length} ports (${previewNames}${moreSuffix})`,
    summaryTr:
      pairs.length === 1
        ? `1 portu bağla (${previewNames})`
        : `${pairs.length} portu bağla (${previewNames}${moreSuffix})`,
  };
}
