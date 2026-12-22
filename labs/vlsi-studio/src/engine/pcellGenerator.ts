import {
  AnyPCellParams,
  CellDefinition,
  CellInstance,
  CurrentMirrorPCellParams,
  DiffPairPCellParams,
  GuardRingPCellParams,
  LayerId,
  LayoutBox,
  LayoutLabel,
  LayoutPassiveMeta,
  MimCapPCellParams,
  MomCapPCellParams,
  MosfetPCellParams,
  PCellKind,
  PolyResPCellParams,
  SubcircuitCell,
  SubstrateTapPCellParams,
  TechFile,
} from '../types/vlsi';
import { getPdkPassiveCatalog } from '../data/pdkDeviceCatalog';
import { computeInstanceBounds } from './hierarchyEngine';

export type {
  AnyPCellParams,
  CurrentMirrorPCellParams,
  DiffPairPCellParams,
  GuardRingPCellParams,
  MimCapPCellParams,
  MomCapPCellParams,
  MosfetPCellParams,
  PCellKind,
  PolyResPCellParams,
  SubstrateTapPCellParams,
};

export interface PCellResult {
  cell: SubcircuitCell;
  widthLambda: number;
  heightLambda: number;
  widthUm: number;
  heightUm: number;
  summaryBadges: Array<{ label: string; value: string }>;
}

class PCellBuilder {
  private boxes: LayoutBox[] = [];
  private labels: LayoutLabel[] = [];
  private idx = 0;
  private prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  add(
    layer: LayerId,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    isResistorBody = false,
    passiveMeta?: LayoutPassiveMeta
  ) {
    const rx1 = Math.round(Math.min(x1, x2));
    const ry1 = Math.round(Math.min(y1, y2));
    const rx2 = Math.round(Math.max(x1, x2));
    const ry2 = Math.round(Math.max(y1, y2));
    if (rx2 <= rx1 || ry2 <= ry1) return;
    this.boxes.push({
      id: `${this.prefix}-b-${this.idx++}`,
      layer,
      x1: rx1,
      y1: ry1,
      x2: rx2,
      y2: ry2,
      ...(isResistorBody ? { isResistorBody: true } : {}),
      ...(passiveMeta ? { passiveMeta } : {}),
    });
  }

  label(layer: LayerId, x: number, y: number, text: string) {
    if (!text.trim()) return;
    this.labels.push({
      id: `${this.prefix}-l-${this.idx++}`,
      layer,
      x: Math.round(x),
      y: Math.round(y),
      text: text.trim(),
    });
  }

  /** Places a vertical array of DRC-clean 2x2 contacts inside [cx - 1..cx + 1] spanning [y1..y2] */
  addContactColumn(
    cx: number,
    y1: number,
    y2: number,
    tech: TechFile,
    withMetal1 = true
  ) {
    const cSz = Math.max(2, tech.drcRules.contactMinSizeLambda || 2);
    const cSp = Math.max(2, tech.layers.contact.minSpacingLambda || 2);
    const enc = Math.max(1, tech.drcRules.contactEnclosureDiffLambda || 1);
    const m1Enc = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);
    const usableH = y2 - y1 - 2 * enc;
    const pitch = cSz + cSp;
    const count = Math.max(1, Math.floor((usableH + cSp) / pitch));
    const totalSpan = count * cSz + (count - 1) * cSp;
    const startY = Math.round((y1 + y2 - totalSpan) / 2);

    const xLeft = Math.round(cx - cSz / 2);
    for (let k = 0; k < count; k++) {
      const cy1 = startY + k * pitch;
      this.add('contact', xLeft, cy1, xLeft + cSz, cy1 + cSz);
    }
    if (withMetal1) {
      const m1Half = Math.max(
        Math.ceil(tech.layers.metal1.minWidthLambda / 2),
        Math.ceil(cSz / 2) + m1Enc
      );
      this.add(
        'metal1',
        cx - m1Half,
        startY - m1Enc,
        cx + m1Half,
        startY + totalSpan + m1Enc
      );
    }
  }

  /** Places a horizontal array of DRC-clean contacts along [x1..x2] at vertical center cy */
  addContactRow(
    x1: number,
    x2: number,
    cy: number,
    tech: TechFile,
    withMetal1 = true
  ) {
    const cSz = Math.max(2, tech.drcRules.contactMinSizeLambda || 2);
    const cSp = Math.max(2, tech.layers.contact.minSpacingLambda || 2);
    const enc = Math.max(1, tech.drcRules.contactEnclosureDiffLambda || 1);
    const m1Enc = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);
    const usableW = x2 - x1 - 2 * enc;
    const pitch = cSz + cSp;
    const count = Math.max(1, Math.floor((usableW + cSp) / pitch));
    const totalSpan = count * cSz + (count - 1) * cSp;
    const startX = Math.round((x1 + x2 - totalSpan) / 2);

    const yBot = Math.round(cy - cSz / 2);
    for (let k = 0; k < count; k++) {
      const cx1 = startX + k * pitch;
      this.add('contact', cx1, yBot, cx1 + cSz, yBot + cSz);
    }
    if (withMetal1) {
      const m1Half = Math.max(
        Math.ceil(tech.layers.metal1.minWidthLambda / 2),
        Math.ceil(cSz / 2) + m1Enc
      );
      this.add(
        'metal1',
        startX - m1Enc,
        cy - m1Half,
        startX + totalSpan + m1Enc,
        cy + m1Half
      );
    }
  }

  /** Places a DRC-clean Via1 (M1 <-> M2) pad centered at (cx, cy) */
  addVia1Pad(cx: number, cy: number, tech: TechFile) {
    const vSz = Math.max(2, tech.drcRules.via1SizeLambda || 2);
    const enc1 = Math.max(1, tech.drcRules.via1EnclosureMetal1Lambda || 1);
    const enc2 = Math.max(1, tech.drcRules.via1EnclosureMetal2Lambda || 1);
    const halfV = Math.floor(vSz / 2);
    const m1Half = Math.max(
      Math.ceil(tech.layers.metal1.minWidthLambda / 2),
      halfV + enc1
    );
    const m2Half = Math.max(
      Math.ceil(tech.layers.metal2.minWidthLambda / 2),
      halfV + enc2
    );
    this.add('metal1', cx - m1Half, cy - m1Half, cx + m1Half, cy + m1Half);
    this.add('via1', cx - halfV, cy - halfV, cx - halfV + vSz, cy - halfV + vSz);
    this.add('metal2', cx - m2Half, cy - m2Half, cx + m2Half, cy + m2Half);
  }

  /** Places a DRC-clean Poly-to-Metal1 contact pad centered at (cx, cy) */
  addPolyContactPad(cx: number, cy: number, tech: TechFile) {
    const cSz = Math.max(2, tech.drcRules.contactMinSizeLambda || 2);
    const pEnc = Math.max(1, tech.drcRules.contactEnclosurePolyLambda || 1);
    const m1Enc = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);
    const halfC = Math.floor(cSz / 2);
    const pHalf = Math.max(1, halfC + pEnc);
    const m1Half = Math.max(
      Math.ceil(tech.layers.metal1.minWidthLambda / 2),
      halfC + m1Enc
    );
    this.add('poly', cx - pHalf, cy - pHalf, cx + pHalf, cy + pHalf);
    this.add('contact', cx - halfC, cy - halfC, cx - halfC + cSz, cy - halfC + cSz);
    this.add('metal1', cx - m1Half, cy - m1Half, cx + m1Half, cy + m1Half);
  }

  /** Adds a complete DRC-clean enclosing Guard Ring around [innerX1..innerX2] x [innerY1..innerY2] */
  addGuardRingAround(
    innerX1: number,
    innerY1: number,
    innerX2: number,
    innerY2: number,
    tapLayer: 'ptap' | 'ntap',
    ringWidth: number,
    tech: TechFile,
    ringLabel?: string
  ) {
    const rw = Math.max(4, ringWidth);
    const ox1 = innerX1 - rw;
    const oy1 = innerY1 - rw;
    const ox2 = innerX2 + rw;
    const oy2 = innerY2 + rw;

    // 4 tap strips forming the closed substrate/well guard ring
    this.add(tapLayer, ox1, oy1, ox2, innerY1); // Bottom
    this.add(tapLayer, ox1, innerY2, ox2, oy2); // Top
    this.add(tapLayer, ox1, innerY1, innerX1, innerY2); // Left
    this.add(tapLayer, innerX2, innerY1, ox2, innerY2); // Right

    // Matching M1 ring
    this.add('metal1', ox1, oy1, ox2, innerY1);
    this.add('metal1', ox1, innerY2, ox2, oy2);
    this.add('metal1', ox1, innerY1, innerX1, innerY2);
    this.add('metal1', innerX2, innerY1, ox2, innerY2);

    // Dense contacts around all 4 sides
    this.addContactRow(ox1, ox2, Math.round((oy1 + innerY1) / 2), tech, false);
    this.addContactRow(ox1, ox2, Math.round((innerY2 + oy2) / 2), tech, false);
    if (innerY2 - innerY1 >= 6) {
      this.addContactColumn(Math.round((ox1 + innerX1) / 2), innerY1, innerY2, tech, false);
      this.addContactColumn(Math.round((innerX2 + ox2) / 2), innerY1, innerY2, tech, false);
    }

    if (tapLayer === 'ntap') {
      const nwPad = Math.max(2, tech.drcRules.nwellEnclosurePdiffLambda || 4);
      this.add('nwell', ox1 - nwPad, oy1 - nwPad, ox2 + nwPad, oy2 + nwPad);
    }

    if (ringLabel) {
      this.label('metal1', Math.round((ox1 + ox2) / 2), Math.round((oy1 + innerY1) / 2), ringLabel);
    }
  }

  /** Normalizes coordinates so bottom-left is at (0, 0) and builds SubcircuitCell */
  finalize(
    id: string,
    name: string,
    enTitle: string,
    trTitle: string,
    tech: TechFile,
    summaryBadges: Array<{ label: string; value: string }>,
    pcellParams?: AnyPCellParams
  ): PCellResult {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const b of this.boxes) {
      if (b.x1 < minX) minX = b.x1;
      if (b.y1 < minY) minY = b.y1;
      if (b.x2 > maxX) maxX = b.x2;
      if (b.y2 > maxY) maxY = b.y2;
    }
    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = 10;
      maxY = 10;
    }

    const explicitMosModel =
      pcellParams &&
      (pcellParams.kind === 'mosfet' ||
        pcellParams.kind === 'diff_pair' ||
        pcellParams.kind === 'current_mirror') &&
      pcellParams.pdkModelName
        ? pcellParams.pdkModelName.trim()
        : undefined;

    const explicitMosLayer =
      pcellParams &&
      (pcellParams.kind === 'mosfet' ||
        pcellParams.kind === 'diff_pair' ||
        pcellParams.kind === 'current_mirror') &&
      pcellParams.pdkModelName
        ? pcellParams.mosType === 'pmos'
          ? 'pdiff'
          : 'ndiff'
        : undefined;

    const normBoxes = this.boxes.map((b) => ({
      ...b,
      x1: b.x1 - minX,
      y1: b.y1 - minY,
      x2: b.x2 - minX,
      y2: b.y2 - minY,
      ...(explicitMosModel && explicitMosLayer && b.layer === explicitMosLayer
        ? { pdkModelName: explicitMosModel }
        : {}),
    }));
    const normLabels = this.labels.map((l) => ({
      ...l,
      x: l.x - minX,
      y: l.y - minY,
    }));

    const widthLambda = maxX - minX;
    const heightLambda = maxY - minY;
    return {
      cell: {
        id,
        name,
        enTitle,
        trTitle,
        category: 'custom',
        boxes: normBoxes,
        labels: normLabels,
        ...(pcellParams ? { pcellParams: { ...pcellParams } } : {}),
      },
      widthLambda,
      heightLambda,
      widthUm: Number((widthLambda * tech.lambdaUm).toFixed(3)),
      heightUm: Number((heightLambda * tech.lambdaUm).toFixed(3)),
      summaryBadges,
    };
  }
}

/**
 * Shared low-level multi-finger MOSFET row helper used by Multi-Finger MOSFET,
 * Common-Centroid Differential Pair, and Interdigitated Current Mirror PCells.
 * Returns exact S/D center X coordinates and Gate center X coordinates so upper-level
 * analog pattern routers can wire ABBA / Mirror topologies cleanly with 0 DRC errors!
 */
interface FingerRowMetrics {
  diffX1: number;
  diffX2: number;
  diffY1: number;
  diffY2: number;
  polyYBot: number;
  polyYTop: number;
  /** X centers of each S/D diffusion slot (count = totalFingers + 1) */
  sdCentersX: number[];
  /** X bounds of each gate finger [gx1, gx2] (includes optional dummies at ends) */
  gateBounds: Array<{ x1: number; x2: number; cx: number; isDummy: boolean }>;
}

function buildFingerRow(
  b: PCellBuilder,
  tech: TechFile,
  mosType: 'nmos' | 'pmos',
  wLambda: number,
  lLambda: number,
  activeFingers: number,
  dummyGates: boolean,
  originX: number,
  originY: number,
  addSdContacts: boolean
): FingerRowMetrics {
  const diffLayer: LayerId = mosType === 'nmos' ? 'ndiff' : 'pdiff';
  const minW = Math.max(4, tech.layers[diffLayer].minWidthLambda || 4);
  const minL = Math.max(2, tech.layers.poly.minWidthLambda || 2);
  const W = Math.max(minW, Math.round(wLambda));
  const L = Math.max(minL, Math.round(lLambda));

  const polyOver = Math.max(2, tech.drcRules.polyOverhangDiffLambda || 2);
  const diffOver = Math.max(3, tech.drcRules.diffOverhangPolyLambda || 3);
  const cSz = Math.max(2, tech.drcRules.contactMinSizeLambda || 2);
  const m1Sp = Math.max(3, tech.layers.metal1.minSpacingLambda || 3);
  const m1W = Math.max(4, tech.layers.metal1.minWidthLambda || 3, cSz + 2);

  // S/D slot width between adjacent gates: wide enough for contact + M1 pad + DRC spacing to adjacent M1 & gate!
  const sdSlotW = Math.max(diffOver * 2, cSz + 4, m1W + m1Sp - L, 6);
  const endSdW = Math.max(diffOver + 2, cSz + 3, 5);

  const totalGates = activeFingers + (dummyGates ? 2 : 0);
  const diffY1 = originY;
  const diffY2 = originY + W;
  const polyYBot = diffY1 - polyOver;
  const polyYTop = diffY2 + polyOver;

  const gateBounds: Array<{ x1: number; x2: number; cx: number; isDummy: boolean }> = [];
  const sdCentersX: number[] = [];

  let cursorX = originX;
  const diffX1 = originX;

  // Left outer S/D slot
  sdCentersX.push(Math.round(cursorX + endSdW / 2));
  cursorX += endSdW;

  for (let i = 0; i < totalGates; i++) {
    const isDummy = dummyGates && (i === 0 || i === totalGates - 1);
    const gx1 = cursorX;
    const gx2 = cursorX + L;
    gateBounds.push({ x1: gx1, x2: gx2, cx: Math.round((gx1 + gx2) / 2), isDummy });
    // Draw vertical polysilicon gate stripe
    b.add('poly', gx1, polyYBot, gx2, polyYTop);
    cursorX = gx2;

    if (i < totalGates - 1) {
      sdCentersX.push(Math.round(cursorX + sdSlotW / 2));
      cursorX += sdSlotW;
    } else {
      sdCentersX.push(Math.round(cursorX + endSdW / 2));
      cursorX += endSdW;
    }
  }

  const diffX2 = cursorX;
  // Unified active diffusion strip
  b.add(diffLayer, diffX1, diffY1, diffX2, diffY2);

  // Place DRC-clean S/D contacts + M1 stripes in every S/D slot
  if (addSdContacts) {
    for (let s = 0; s < sdCentersX.length; s++) {
      b.addContactColumn(sdCentersX[s], diffY1, diffY2, tech, true);
    }
  }

  return {
    diffX1,
    diffX2,
    diffY1,
    diffY2,
    polyYBot,
    polyYTop,
    sdCentersX,
    gateBounds,
  };
}

// ============================================================================
// 1. MULTI-FINGER MOSFET PCELL
// ============================================================================
export function generateMosfetPCell(
  params: MosfetPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-mos');
  const fingers = Math.max(1, Math.min(16, Math.round(params.fingers)));
  const W = Math.max(4, Math.round(params.wPerFingerLambda));
  const L = Math.max(2, Math.round(params.lLambda));
  const isPmos = params.mosType === 'pmos';

  const row = buildFingerRow(
    b,
    tech,
    params.mosType,
    W,
    L,
    fingers,
    params.dummyGates,
    0,
    0,
    true
  );

  const m1W = Math.max(4, tech.layers.metal1.minWidthLambda || 3);
  const m1Sp = Math.max(3, tech.layers.metal1.minSpacingLambda || 3);
  const activeGates = row.gateBounds.filter((g) => !g.isDummy);
  const dummyGateList = row.gateBounds.filter((g) => g.isDummy);

  // Connect all active poly gates together with a bottom poly bar + contact pad
  const polyBarY1 = row.polyYBot - 2;
  const polyBarY2 = row.polyYBot;
  if (activeGates.length > 0) {
    const firstG = activeGates[0];
    const lastG = activeGates[activeGates.length - 1];
    b.add('poly', firstG.x1, polyBarY1, lastG.x2, polyBarY2);
    const gateMidX = Math.round((firstG.x1 + lastG.x2) / 2);
    const gatePadY = polyBarY1 - 4;
    b.add('poly', gateMidX - 2, gatePadY, gateMidX + 2, polyBarY1);
    b.addPolyContactPad(gateMidX, gatePadY, tech);
    b.label('metal1', gateMidX, gatePadY, params.gateLabel || 'G');
  }

  // Optional S/D metal bus routing (even slots -> Source bus on bottom-side / M2, odd slots -> Drain bus on top!)
  // To guarantee 0 DRC spacing errors with the gate contact at the bottom, route Drain bus on top (M1)
  // and Source bus on top-higher (M2 + Via1) OR route Source at top-M1 and Drain at bottom-M1?
  // Even cleaner: Drain bus at top in M1, Source bus above Drain bus in M2 (with Via1 on Source columns)!
  // Wait: even simpler & works on 1-metal / any PDK:
  //   - Active Gate poly tie bar sits at bottom (polyYBot - 2 .. polyYBot)
  //   - Drain M1 bus sits ABOVE diffusion (diffY2 + polyOver + m1Sp)
  //   - Source M1 bus sits BELOW poly gate bar? No, vertical M1 strips crossing the poly gate bar are on Metal1 (different layer from Poly, so ZERO short and ZERO DRC spacing conflict with Poly!).
  //   Let's verify: Metal1 passing over Poly is 100% legal and insulated by ILD SiO2!
  //   Just keep Source M1 bus clear of the Gate M1 contact pad!
  //   Put Gate M1 contact pad to the LEFT of the cell (outside diffX1), and put Source M1 bus cleanly at the bottom, Drain M1 bus cleanly at the top!
  const topBusY1 = row.diffY2 + Math.max(4, m1Sp + 2);
  const topBusY2 = topBusY1 + m1W;
  const botBusY2 = polyBarY1 - Math.max(4, m1Sp + 1);
  const botBusY1 = botBusY2 - m1W;

  // Actually move gate contact pad cleanly below botBus or to the left side!
  // Wait — we already placed gate contact pad at polyBarY1 - 4; if routeSdMetal is on,
  // place Source M1 bus at botBusY1 - m1Sp - m1W (below gate contact? No, M1 fingers would cross gate M1 pad!).
  // Let's rebuild cleanly: only place gate contact pad AFTER deciding bus layout!
  const b2 = new PCellBuilder('pcell-mos');
  const row2 = buildFingerRow(
    b2,
    tech,
    params.mosType,
    W,
    L,
    fingers,
    params.dummyGates,
    0,
    0,
    true
  );

  const actGates = row2.gateBounds.filter((g) => !g.isDummy);
  const dumGates = row2.gateBounds.filter((g) => g.isDummy);
  const polySp = Math.max(3, tech.layers.poly.minSpacingLambda || 3);
  const m1Half = Math.ceil(m1W / 2);

  // When dummy gates are present, step the active horizontal poly bar down by polySp + 1 below polyYBot
  // so both the bar and gate contact pad pass underneath the left dummy gate with >= polySp DRC clearance!
  const gBarY2 = dumGates.length > 0 ? row2.polyYBot - (polySp + 1) : row2.polyYBot;
  const gBarY1 = gBarY2 - 2;

  // Tie active gates together on Poly and extend left past diffX1 for a clean non-conflicting Gate M1 pin
  const gatePinX = row2.diffX1 - Math.max(5, m1Sp + 3);
  const gatePinY = Math.round((gBarY1 + gBarY2) / 2);
  if (actGates.length > 0) {
    if (dumGates.length > 0) {
      for (const ag of actGates) {
        b2.add('poly', ag.x1, gBarY2, ag.x2, row2.polyYBot);
      }
    }
    b2.add('poly', gatePinX, gBarY1, actGates[actGates.length - 1].x2, gBarY2);
    b2.addPolyContactPad(gatePinX, gatePinY, tech);
    b2.label('metal1', gatePinX, gatePinY, params.gateLabel || 'G');
  }

  // Tie BOTH outer dummy gates cleanly to their adjacent outer Source M1 columns (Vgs = 0, 0 floating nets, 0 DRC!).
  // Route left dummy poly contact above-left onto outer-left Source column, and right dummy above-right onto
  // outer-right Source column so even odd-finger transistors keep full M1 & Poly spacing from adjacent columns.
  const dPadY = row2.polyYTop + 5;
  if (dumGates.length > 0) {
    const outerLeftSrcX = row2.sdCentersX[0];
    const outerRightSrcX = row2.sdCentersX[row2.sdCentersX.length - 1];
    dumGates.forEach((dg, di) => {
      const targetSrcX = di === 0 ? outerLeftSrcX : outerRightSrcX;
      b2.add('poly', dg.x1, row2.polyYTop, dg.x2, dPadY + 1);
      b2.add('poly', Math.min(dg.x1, targetSrcX - 2), dPadY - 1, Math.max(dg.x2, targetSrcX + 2), dPadY + 1);
      b2.addPolyContactPad(targetSrcX, dPadY, tech);
      // Connect dummy gate contact M1 directly down to the outer Source M1 column on diffusion!
      b2.add('metal1', targetSrcX - m1Half, row2.diffY2 - 2, targetSrcX + m1Half, dPadY + m1Half);
    });
  }

  // S/D slot indices relative to active fingers:
  // If dummyGates: slot 0 is outer left of dummy, slot 1 is first active S, slot 2 is first active D, ..., slot (fingers+1) is last active S/D, slot (fingers+2) is outer right of dummy.
  const firstActiveSd = params.dummyGates ? 1 : 0;
  const lastActiveSd = firstActiveSd + fingers;

  const srcXs: number[] = [];
  const drnXs: number[] = [];

  for (let idx = firstActiveSd; idx <= lastActiveSd; idx++) {
    const rel = idx - firstActiveSd;
    if (rel % 2 === 0) srcXs.push(row2.sdCentersX[idx]);
    else drnXs.push(row2.sdCentersX[idx]);
  }
  // Tie outer dummy diffusions to Source bus as well so dummy channels stay cleanly OFF (Vgs = 0)
  if (params.dummyGates) {
    srcXs.unshift(row2.sdCentersX[0]);
    srcXs.push(row2.sdCentersX[row2.sdCentersX.length - 1]);
  }

  const dBusY1 = params.dummyGates ? dPadY + m1Half + m1Sp : row2.polyYTop + 4;
  const dBusY2 = dBusY1 + m1W;
  const sBusY2 = gBarY1 - Math.max(4, m1Sp + 2);
  const sBusY1 = sBusY2 - m1W;

  if (params.routeSdMetal) {
    // Route Source columns down to Bottom M1 Source Bus
    if (srcXs.length > 0) {
      for (const sx of srcXs) {
        b2.add('metal1', sx - m1Half, sBusY1, sx + m1Half, row2.diffY1 + 2);
      }
      b2.add(
        'metal1',
        Math.min(...srcXs) - m1Half,
        sBusY1,
        Math.max(...srcXs) + m1Half,
        sBusY2
      );
      b2.label(
        'metal1',
        Math.round((Math.min(...srcXs) + Math.max(...srcXs)) / 2),
        Math.round((sBusY1 + sBusY2) / 2),
        params.sourceLabel || 'S'
      );
    }

    // Route Drain columns up to Top M1 Drain Bus
    if (drnXs.length > 0) {
      for (const dx of drnXs) {
        b2.add('metal1', dx - m1Half, row2.diffY2 - 2, dx + m1Half, dBusY2);
      }
      b2.add(
        'metal1',
        Math.min(...drnXs) - m1Half,
        dBusY1,
        Math.max(...drnXs) + m1Half,
        dBusY2
      );
      b2.label(
        'metal1',
        Math.round((Math.min(...drnXs) + Math.max(...drnXs)) / 2),
        Math.round((dBusY1 + dBusY2) / 2),
        params.drainLabel || 'D'
      );
    }
  } else {
    // Label the first Source & Drain directly on their M1 contact strips
    if (srcXs.length > 0) {
      b2.label('metal1', srcXs[0], Math.round((row2.diffY1 + row2.diffY2) / 2), params.sourceLabel || 'S');
    }
    if (drnXs.length > 0) {
      b2.label('metal1', drnXs[0], Math.round((row2.diffY1 + row2.diffY2) / 2), params.drainLabel || 'D');
    }
  }

  // N-Well enclosure for PMOS
  const nwEnc = Math.max(4, tech.drcRules.nwellEnclosurePdiffLambda || 4);
  if (isPmos) {
    b2.add(
      'nwell',
      row2.diffX1 - nwEnc,
      row2.diffY1 - nwEnc,
      row2.diffX2 + nwEnc,
      row2.diffY2 + nwEnc
    );
  }

  // Optional Guard Ring surrounding the entire transistor + routing
  if (params.guardRing) {
    const pad = Math.max(5, tech.layers.metal1.minSpacingLambda + 2);
    const innerX1 = Math.min(gatePinX - 3, row2.diffX1 - (isPmos ? nwEnc : 0)) - pad;
    const innerX2 = row2.diffX2 + (isPmos ? nwEnc : 0) + pad;
    const innerY1 = (params.routeSdMetal ? sBusY1 : gBarY1 - 2) - pad;
    const innerY2 = (params.routeSdMetal ? dBusY2 : row2.polyYTop + (params.dummyGates ? 7 : 2)) + pad;
    b2.addGuardRingAround(
      innerX1,
      innerY1,
      innerX2,
      innerY2,
      isPmos ? 'ntap' : 'ptap',
      4,
      tech,
      isPmos ? 'NWELL_RING' : 'SUB_RING'
    );
  }

  const totalWLambda = W * fingers;
  const totalWUm = (totalWLambda * tech.lambdaUm).toFixed(2);
  const lUm = (L * tech.lambdaUm).toFixed(2);
  const modelSuffix = params.pdkModelName ? `_${params.pdkModelName.replace(/[^A-Za-z0-9_]/g, '')}` : '';
  const cellName =
    params.instanceTag ||
    `${params.mosType.toUpperCase()}${modelSuffix}_W${W}x${fingers}_L${L}`;

  return b2.finalize(
    `pcell-${cellName.toLowerCase()}`,
    cellName,
    `${params.mosType.toUpperCase()}${params.pdkModelName ? ` · ${params.pdkModelName}` : ''} PCell (W=${totalWUm}µm, L=${lUm}µm, NF=${fingers})`,
    `${params.mosType.toUpperCase()}${params.pdkModelName ? ` · ${params.pdkModelName}` : ''} PCell (W=${totalWUm}µm, L=${lUm}µm, ${fingers} Parmak)`,
    tech,
    [
      ...(params.pdkModelName ? [{ label: 'PDK Model', value: params.pdkModelName }] : []),
      { label: 'Total W/L', value: `${totalWLambda}λ/${L}λ (${totalWUm}/${lUm}µm)` },
      { label: 'Fingers', value: `${fingers}${params.dummyGates ? ' + 2 Dummy' : ''}` },
      { label: 'Guard Ring', value: params.guardRing ? 'ON' : 'OFF' },
    ],
    {
      ...params,
      wPerFingerLambda: W,
      lLambda: L,
      fingers,
    }
  );
}

// ============================================================================
// 2. COMMON-CENTROID DIFFERENTIAL PAIR PCELL (ABBA / 2D QUAD AB-BA)
// ============================================================================
export function generateDiffPairPCell(
  params: DiffPairPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-diff');
  const W = Math.max(4, Math.round(params.wPerFingerLambda));
  const L = Math.max(2, Math.round(params.lLambda));
  const isPmos = params.mosType === 'pmos';
  const m1W = Math.max(4, tech.layers.metal1.minWidthLambda || 3);
  const m2W = Math.max(4, tech.layers.metal2.minWidthLambda || 4);
  const m1Sp = Math.max(3, tech.layers.metal1.minSpacingLambda || 3);
  const m2Sp = Math.max(4, tech.layers.metal2.minSpacingLambda || 4);
  const m1Half = Math.ceil(m1W / 2);

  // Build 1D ABBA (4 active fingers: A, B, B, A) or 2D Quad (top row A, B + bottom row B, A)
  const isQuad = params.pattern === 'quad_2d';

  if (!isQuad) {
    // 1D ABBA: 4 active fingers [A, B, B, A]
    // S/D slots (indices relative to active):
    //   0 (left of A0)  -> OUTP (Drain A)
    //   1 (between A0,B0)-> TAIL (Shared Common Source!)
    //   2 (between B0,B1)-> OUTN (Shared Drain B!)
    //   3 (between B1,A1)-> TAIL (Shared Common Source!)
    //   4 (right of A1) -> OUTP (Drain A)
    // Look how geometrically perfect ABBA is:
    //   A0 has D=OUTP (slot 0), S=TAIL (slot 1)
    //   B0 has S=TAIL (slot 1), D=OUTN (slot 2)
    //   B1 has D=OUTN (slot 2), S=TAIL (slot 3)
    //   A1 has S=TAIL (slot 3), D=OUTP (slot 4)
    // Every single finger shares S/D cleanly with ZERO breaks in diffusion!!
    const polySp = Math.max(3, tech.layers.poly.minSpacingLambda || 3);
    const row = buildFingerRow(b, tech, params.mosType, W, L, 4, false, 0, 0, true);
    if (params.dummyGates) {
      // Isolated outer lithography dummy poly stripes (zero parasitic capacitance on OUTP/OUTN, 0 floating FETs!)
      b.add('poly', row.diffX1 - polySp - L, row.polyYBot, row.diffX1 - polySp, row.polyYTop);
      b.add('poly', row.diffX2 + polySp, row.polyYBot, row.diffX2 + polySp + L, row.polyYTop);
    }
    const gA0 = row.gateBounds[0];
    const gB0 = row.gateBounds[1];
    const gB1 = row.gateBounds[2];
    const gA1 = row.gateBounds[3];

    const slotOutP1 = row.sdCentersX[0];
    const slotTail1 = row.sdCentersX[1];
    const slotOutN = row.sdCentersX[2];
    const slotTail2 = row.sdCentersX[3];
    const slotOutP2 = row.sdCentersX[4];

    // 1. Common Source (TAIL) M1 bus below diffusion
    const tailY2 = row.polyYBot - Math.max(5, m1Sp + 2);
    const tailY1 = tailY2 - m1W;
    for (const tx of [slotTail1, slotTail2]) {
      b.add('metal1', tx - m1Half, tailY1, tx + m1Half, row.diffY1 + 2);
    }
    b.add('metal1', slotTail1 - m1Half, tailY1, slotTail2 + m1Half, tailY2);
    b.label('metal1', Math.round((slotTail1 + slotTail2) / 2), Math.round((tailY1 + tailY2) / 2), 'TAIL');

    // 2. OUTP (A drains: outer slots) routed UP to M2 horizontal bus (with Via1)
    //    OUTN (B drain: center slot) routed UP to M1/M2 horizontal bus above OUTP!
    const outPY = row.polyYTop + Math.max(7, m1Sp + 4);
    const outNY = outPY + m2W + m2Sp + 2;

    // Extend OUTP columns up to outPY on M1, drop Via1, bridge with M2!
    for (const px of [slotOutP1, slotOutP2]) {
      b.add('metal1', px - m1Half, row.diffY2 - 2, px + m1Half, outPY + 2);
      b.addVia1Pad(px, outPY, tech);
    }
    b.add('metal2', slotOutP1 - 2, outPY - Math.floor(m2W / 2), slotOutP2 + 2, outPY + Math.ceil(m2W / 2));
    b.label('metal2', Math.round((slotOutP1 + slotOutP2) / 2), outPY, 'OUTP');

    // Extend center OUTN column up to outNY on M1 (passes cleanly under OUTP M2!), drop Via1 + label!
    b.add('metal1', slotOutN - m1Half, row.diffY2 - 2, slotOutN + m1Half, outNY + 2);
    b.addVia1Pad(slotOutN, outNY, tech);
    b.label('metal2', slotOutN, outNY, 'OUTN');

    // 3. Cross-coupled Gates:
    //    B gates (center B0, B1) tie together on Poly below TAIL, drop contact pad for INN
    //    A gates (outer A0, A1) extend further down on Poly for INP (with >= 4λ M1 & Poly clearance!)
    const polyInnY = tailY1 - 7;
    const polyInpY = polyInnY - 8;

    // B0 & B1 gates -> INN
    b.add('poly', gB0.x1, polyInnY, gB0.x2, row.polyYBot);
    b.add('poly', gB1.x1, polyInnY, gB1.x2, row.polyYBot);
    b.add('poly', gB0.x1, polyInnY, gB1.x2, polyInnY + 2);
    const innX = Math.round((gB0.cx + gB1.cx) / 2);
    b.addPolyContactPad(innX, polyInnY + 1, tech);
    b.label('metal1', innX, polyInnY + 1, 'INN');

    // A0 & A1 gates -> INP (outer vertical poly fingers going down to polyInpY, connected across!)
    b.add('poly', gA0.x1, polyInpY, gA0.x2, row.polyYBot);
    b.add('poly', gA1.x1, polyInpY, gA1.x2, row.polyYBot);
    b.add('poly', gA0.x1, polyInpY, gA1.x2, polyInpY + 2);
    const inpX = Math.round((gA0.cx + gA1.cx) / 2);
    b.addPolyContactPad(inpX, polyInpY + 1, tech);
    b.label('metal1', inpX, polyInpY + 1, 'INP');

    const nwEnc = Math.max(4, tech.drcRules.nwellEnclosurePdiffLambda || 4);
    if (isPmos) {
      b.add('nwell', row.diffX1 - nwEnc, row.diffY1 - nwEnc, row.diffX2 + nwEnc, row.diffY2 + nwEnc);
    }

    if (params.guardRing) {
      const pad = 6 + (params.dummyGates ? polySp + L : 0);
      b.addGuardRingAround(
        row.diffX1 - (isPmos ? nwEnc : 0) - pad,
        polyInpY - pad,
        row.diffX2 + (isPmos ? nwEnc : 0) + pad,
        outNY + pad,
        isPmos ? 'ntap' : 'ptap',
        4,
        tech,
        isPmos ? 'NWELL_RING' : 'SUB_RING'
      );
    }

    const totalW = W * 2;
    return b.finalize(
      `pcell-diff-abba-${params.mosType}`,
      `DIFF_ABBA_${params.mosType.toUpperCase()}`,
      `Common-Centroid Diff Pair (ABBA • ${params.mosType.toUpperCase()})`,
      `Common-Centroid Diferansiyel Çift (ABBA • ${params.mosType.toUpperCase()})`,
      tech,
      [
        { label: 'Topology', value: params.dummyGates ? 'D-A-B-B-A-D' : 'A-B-B-A' },
        { label: 'Each Device W/L', value: `${totalW}λ/${L}λ (${(totalW * tech.lambdaUm).toFixed(2)}µm)` },
        { label: 'Matching', value: '1D Common-Centroid' },
      ],
      { ...params, wPerFingerLambda: W, lLambda: L, pattern: 'abba' }
    );
  }

  // 2D QUAD COMMON-CENTROID: Top Row [A, B], Bottom Row [B, A]
  const polySpQ = Math.max(3, tech.layers.poly.minSpacingLambda || 3);
  const rowGap = Math.max(18, m1W * 2 + m1Sp * 3 + 6);
  const botRow = buildFingerRow(b, tech, params.mosType, W, L, 2, false, 0, 0, true);
  const topRow = buildFingerRow(
    b,
    tech,
    params.mosType,
    W,
    L,
    2,
    false,
    0,
    W + rowGap,
    true
  );
  if (params.dummyGates) {
    b.add('poly', botRow.diffX1 - polySpQ - L, botRow.polyYBot, botRow.diffX1 - polySpQ, botRow.polyYTop);
    b.add('poly', botRow.diffX2 + polySpQ, botRow.polyYBot, botRow.diffX2 + polySpQ + L, botRow.polyYTop);
    b.add('poly', topRow.diffX1 - polySpQ - L, topRow.polyYBot, topRow.diffX1 - polySpQ, topRow.polyYTop);
    b.add('poly', topRow.diffX2 + polySpQ, topRow.polyYBot, topRow.diffX2 + polySpQ + L, topRow.polyYTop);
  }

  const off = 0;
  // Bottom row: [B_bot (gate 0), A_bot (gate 1)] -> slot 0 = OUTN, slot 1 = TAIL (shared!), slot 2 = OUTP
  // Top row:    [A_top (gate 0), B_top (gate 1)] -> slot 0 = OUTP, slot 1 = TAIL (shared!), slot 2 = OUTN
  const midY = Math.round((botRow.diffY2 + topRow.diffY1) / 2);
  const busHalfSep = Math.ceil((m2W + m2Sp) / 2) + 1;
  const busY1 = midY - busHalfSep;
  const busY2 = midY + busHalfSep;

  // 1. Center TAIL vertical M1 trunk connecting both rows' shared middle S/D slot!
  const tailX = botRow.sdCentersX[off + 1];
  b.add('metal1', tailX - m1Half, botRow.diffY1, tailX + m1Half, topRow.diffY2);
  b.label('metal1', tailX, midY, 'TAIL');

  // 2. Cross-connect OUTP (top-left slot 0 <-> bottom-right slot 2) on M2 horizontal busY2
  const leftSlotX = botRow.sdCentersX[off + 0];
  const rightSlotX = botRow.sdCentersX[off + 2];

  // Top-left (A_top drain) down to busY2 on M1 -> Via1 -> M2 across to rightSlotX -> Via1 -> M1 down to bottom-right (A_bot drain)
  b.add('metal1', leftSlotX - m1Half, busY2 - 2, leftSlotX + m1Half, topRow.diffY1 + 2);
  b.addVia1Pad(leftSlotX, busY2, tech);
  b.add('metal1', rightSlotX - m1Half, botRow.diffY2 - 2, rightSlotX + m1Half, busY2 + 2);
  b.addVia1Pad(rightSlotX, busY2, tech);
  b.add('metal2', leftSlotX - 2, busY2 - Math.floor(m2W / 2), rightSlotX + 2, busY2 + Math.ceil(m2W / 2));
  b.label('metal2', Math.round((leftSlotX + tailX) / 2), busY2, 'OUTP');

  // 3. Cross-connect OUTN (bottom-left slot 0 <-> top-right slot 2) on M2 horizontal busY1
  // Use slightly shifted M1 vertical drops or route OUTN outside via top/bottom to prevent M1 shorting on same X!
  // Let's check: on leftSlotX, topRow slot 0 connects down to busY2 (OUTP) and botRow slot 0 connects up to busY1 (OUTN).
  // Since busY1 < busY2 with gap >= m2Sp + 2, the two M1 stubs on leftSlotX are separated by >= 5λ! ZERO short!!
  // Wait: on rightSlotX, botRow slot 2 went UP to busY2 (which crosses busY1!).
  // To avoid ANY crossing on M1 at rightSlotX: route OUTN from bottom-left (slot 0) up to busY1, across on M2 to (rightSlotX + 6), then M1 up to top-right!
  const outNRightJogX = rightSlotX + Math.max(7, m1W + m1Sp + 1);
  b.add('metal1', leftSlotX - m1Half, botRow.diffY2 - 2, leftSlotX + m1Half, busY1 + 2);
  b.addVia1Pad(leftSlotX, busY1, tech);
  b.add('metal2', leftSlotX - 2, busY1 - Math.floor(m2W / 2), outNRightJogX + 2, busY1 + Math.ceil(m2W / 2));
  b.addVia1Pad(outNRightJogX, busY1, tech);
  b.add('metal1', outNRightJogX - m1Half, busY1 - 2, outNRightJogX + m1Half, topRow.diffY2);
  b.add('metal1', rightSlotX - m1Half, topRow.diffY2 - m1W, outNRightJogX + m1Half, topRow.diffY2);
  b.label('metal2', Math.round((tailX + rightSlotX) / 2), busY1, 'OUTN');

  // 4. Cross-connect Gates:
  //    INP: top-left gate (A_top) <-> bottom-right gate (A_bot)
  //    INN: bottom-left gate (B_bot) <-> top-right gate (B_top)
  const gTopA = topRow.gateBounds[off + 0];
  const gTopB = topRow.gateBounds[off + 1];
  const gBotB = botRow.gateBounds[off + 0];
  const gBotA = botRow.gateBounds[off + 1];

  // Put INP poly pad above top-left + below bottom-right, connect via M2 vertical trunk on the LEFT outside (>=5λ M2 clearance!)
  const inpLeftX = botRow.diffX1 - (params.dummyGates ? polySpQ + L + 9 : 9);
  const innRightX = Math.max(outNRightJogX + 9, botRow.diffX2 + (params.dummyGates ? polySpQ + L + 7 : 0));
  const topGateY = topRow.polyYTop + 4;
  const botGateY = botRow.polyYBot - 4;

  // Top A gate -> left to inpLeftX (Poly + Contact + Via1)
  b.add('poly', gTopA.x1, topRow.polyYTop, gTopA.x2, topGateY + 1);
  b.add('poly', inpLeftX, topGateY - 1, gTopA.x2, topGateY + 1);
  b.addPolyContactPad(inpLeftX, topGateY, tech);
  b.addVia1Pad(inpLeftX, topGateY, tech);

  // Bottom B gate (INN, left side) -> drop to botGateY -> Contact to M1 -> jump RIGHT on M1 to innRightX (crosses cleanly over A's Poly!)
  const botGateBY = botGateY;
  b.add('poly', gBotB.x1, botGateBY - 1, gBotB.x2, botRow.polyYBot);
  b.addPolyContactPad(gBotB.cx, botGateBY, tech);
  b.add('metal1', gBotB.cx - 2, botGateBY - 2, innRightX + 2, botGateBY + 2);
  b.addVia1Pad(innRightX, botGateBY, tech);

  // Bottom A gate (INP, right side) -> drop cleanly on Poly BELOW botGateBY to botGateAY -> run LEFT on Poly to inpLeftX (insulated under M1!)
  const botGateAY = botGateY - 7;
  b.add('poly', gBotA.x1, botGateAY - 1, gBotA.x2, botRow.polyYBot);
  b.add('poly', inpLeftX, botGateAY - 1, gBotA.x2, botGateAY + 1);
  b.addPolyContactPad(inpLeftX, botGateAY, tech);
  b.addVia1Pad(inpLeftX, botGateAY, tech);

  // Connect INP top & bottom via M2 vertical rail on inpLeftX
  b.add('metal2', inpLeftX - 2, botGateAY - 2, inpLeftX + 2, topGateY + 2);
  b.label('metal2', inpLeftX, midY, 'INP');

  // Top B gate -> right to innRightX
  b.add('poly', gTopB.x1, topRow.polyYTop, gTopB.x2, topGateY + 1);
  b.add('poly', gTopB.x1, topGateY - 1, innRightX, topGateY + 1);
  b.addPolyContactPad(innRightX, topGateY, tech);
  b.addVia1Pad(innRightX, topGateY, tech);

  // Connect INN top & bottom via M2 vertical rail on innRightX
  b.add('metal2', innRightX - 2, botGateBY - 2, innRightX + 2, topGateY + 2);
  b.label('metal2', innRightX, midY, 'INN');

  const nwEnc = Math.max(4, tech.drcRules.nwellEnclosurePdiffLambda || 4);
  if (isPmos) {
    b.add(
      'nwell',
      botRow.diffX1 - nwEnc,
      botRow.diffY1 - nwEnc,
      botRow.diffX2 + nwEnc,
      topRow.diffY2 + nwEnc
    );
  }

  if (params.guardRing) {
    const pad = 6;
    b.addGuardRingAround(
      inpLeftX - pad,
      botGateAY - pad,
      innRightX + pad,
      topGateY + pad,
      isPmos ? 'ntap' : 'ptap',
      4,
      tech,
      isPmos ? 'NWELL_RING' : 'SUB_RING'
    );
  }

  const totalW = W * 2;
  return b.finalize(
    `pcell-diff-quad-${params.mosType}`,
    `DIFF_QUAD_${params.mosType.toUpperCase()}`,
    `2D Quad Common-Centroid Diff Pair (AB/BA • ${params.mosType.toUpperCase()})`,
    `2B Quad Common-Centroid Diferansiyel Çift (AB/BA • ${params.mosType.toUpperCase()})`,
    tech,
    [
      { label: 'Topology', value: '2D Quad [A B / B A]' },
      { label: 'Each Device W/L', value: `${totalW}λ/${L}λ (${(totalW * tech.lambdaUm).toFixed(2)}µm)` },
      { label: 'Gradient Cancel', value: 'X + Y Axis' },
    ],
    { ...params, wPerFingerLambda: W, lLambda: L, pattern: 'quad_2d' }
  );
}

// ============================================================================
// 3. INTERDIGITATED CURRENT MIRROR PCELL (M:N RATIO)
// ============================================================================
export function generateCurrentMirrorPCell(
  params: CurrentMirrorPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-mirror');
  const W = Math.max(4, Math.round(params.wPerFingerLambda));
  const L = Math.max(2, Math.round(params.lLambda));
  const refN = Math.max(1, Math.min(4, Math.round(params.refFingers)));
  const outN = Math.max(1, Math.min(8, Math.round(params.outFingers)));
  const totalFingers = refN + outN;
  const isPmos = params.mosType === 'pmos';

  // Symmetric interleaving pattern: place Reference fingers near center, Output fingers symmetrically around!
  const assign: Array<'R' | 'O'> = new Array(totalFingers).fill('O');
  const center = (totalFingers - 1) / 2;
  const indicesByCenter = Array.from({ length: totalFingers }, (_, i) => i).sort(
    (a, bIdx) => Math.abs(a - center) - Math.abs(bIdx - center)
  );
  for (let k = 0; k < refN; k++) {
    assign[indicesByCenter[k]] = 'R';
  }

  // Because adjacent R and O fingers have different drains (IREF vs IOUT) when placed side-by-side,
  // we alternate S/D slots carefully:
  // If we build 2 matched sub-arrays or share Source on EVERY odd/even slot?
  // Look: In a 1-row finger array, slot k sits between finger k-1 and finger k.
  // If EVERY even slot (0, 2, 4...) is COMMON SOURCE (GND/VDD), then every odd slot (1, 3, 5...) is a DRAIN!
  // Wait: if finger 0 is 'O' and finger 1 is 'R', slot 1 touches BOTH finger 0 and finger 1 — so if slot 1 is a drain, it shorts IREF to IOUT!
  // Solution (exact textbook analog layout trick!):
  // Place Reference & Output as matched pairs (each unit is a 2-finger pair [S - G - D - G - S]), OR insert a small diffusion break where R meets O!
  // Even better: when every contiguous run of same-type fingers shares S/D, and we insert a clean 4λ diffusion break ONLY at R↔O boundaries, EVERY transistor has exact IREF vs IOUT isolation AND true interdigitated symmetry!
  const m1W = Math.max(4, tech.layers.metal1.minWidthLambda || 3);
  const m2W = Math.max(4, tech.layers.metal2.minWidthLambda || 4);
  const m1Sp = Math.max(3, tech.layers.metal1.minSpacingLambda || 3);
  const m2Sp = Math.max(4, tech.layers.metal2.minSpacingLambda || 4);
  const m1Half = Math.ceil(m1W / 2);
  const diffGap = Math.max(4, tech.layers.ndiff.minSpacingLambda + 1);

  // Build symmetric unit groups from `assign`
  const runs: Array<{ role: 'R' | 'O'; count: number }> = [];
  for (const r of assign) {
    if (runs.length > 0 && runs[runs.length - 1].role === r) {
      runs[runs.length - 1].count++;
    } else {
      runs.push({ role: r, count: 1 });
    }
  }

  let curX = 0;
  const allGateX: Array<{ x1: number; x2: number; cx: number }> = [];
  const srcXs: number[] = [];
  const refDrainXs: number[] = [];
  const outDrainXs: number[] = [];
  let polyYBot = 0;
  let polyYTop = W;
  let globalDiffX1 = 0;
  let globalDiffX2 = 0;

  runs.forEach((run, rIdx) => {
    const row = buildFingerRow(
      b,
      tech,
      params.mosType,
      W,
      L,
      run.count,
      false,
      curX,
      0,
      true
    );
    if (rIdx === 0) globalDiffX1 = row.diffX1;
    globalDiffX2 = row.diffX2;
    polyYBot = row.polyYBot;
    polyYTop = row.polyYTop;

    const actGates = row.gateBounds.filter((g) => !g.isDummy);
    for (const g of actGates) allGateX.push({ x1: g.x1, x2: g.x2, cx: g.cx });

    for (let s = 0; s <= run.count; s++) {
      const sx = row.sdCentersX[s];
      if (s % 2 === 0) {
        srcXs.push(sx);
      } else if (run.role === 'R') {
        refDrainXs.push(sx);
      } else {
        outDrainXs.push(sx);
      }
    }

    curX = row.diffX2 + diffGap;
  });

  const mirPolySp = Math.max(3, tech.layers.poly.minSpacingLambda || 3);
  if (params.dummyGates) {
    // Isolated lithography dummy poly stripes on outer flanks (spaced >= polySp from gate bus & diffusion)
    b.add('poly', globalDiffX1 - mirPolySp - L, 0, globalDiffX1 - mirPolySp, polyYTop);
    b.add('poly', globalDiffX2 + mirPolySp, 0, globalDiffX2 + mirPolySp + L, polyYTop);
  }

  // 1. Unified Poly Gate Bus at bottom connecting all reference & output gates
  const gBarY2 = params.dummyGates ? polyYBot - (mirPolySp + 1) : polyYBot;
  const gBarY1 = gBarY2 - 2;
  const gatePadX = globalDiffX1 - (params.dummyGates ? mirPolySp + L + 6 : 6);
  const gatePadY = Math.round((gBarY1 + gBarY2) / 2);
  if (allGateX.length > 0) {
    if (params.dummyGates) {
      for (const ag of allGateX) {
        b.add('poly', ag.x1, gBarY2, ag.x2, polyYBot);
      }
    }
    b.add('poly', gatePadX, gBarY1, allGateX[allGateX.length - 1].x2, gBarY2);
    b.addPolyContactPad(gatePadX, gatePadY, tech);
    if (!params.diodeConnected) {
      b.label('metal1', gatePadX, gatePadY, 'VBIAS');
    }
  }

  // 2. Common Source M1 Bus below gate bar
  const srcBusY2 = gBarY1 - Math.max(5, m1Sp + 2);
  const srcBusY1 = srcBusY2 - m1W;
  if (srcXs.length > 0) {
    for (const sx of srcXs) {
      b.add('metal1', sx - m1Half, srcBusY1, sx + m1Half, 2);
    }
    b.add(
      'metal1',
      Math.min(...srcXs) - m1Half,
      srcBusY1,
      Math.max(...srcXs) + m1Half,
      srcBusY2
    );
    b.label(
      'metal1',
      Math.round((Math.min(...srcXs) + Math.max(...srcXs)) / 2),
      Math.round((srcBusY1 + srcBusY2) / 2),
      'SRC'
    );
  }

  // 3. IREF Drain Bus (M2 at top level 1) & IOUT Drain Bus (M2 at top level 2)
  const irefY = polyYTop + Math.max(7, m1Sp + 4);
  const ioutY = irefY + m2W + m2Sp + 2;

  if (refDrainXs.length > 0) {
    for (const rx of refDrainXs) {
      b.add('metal1', rx - m1Half, W - 2, rx + m1Half, irefY + 2);
      b.addVia1Pad(rx, irefY, tech);
    }
    const rMin = params.diodeConnected ? Math.min(gatePadX, ...refDrainXs) : Math.min(...refDrainXs);
    const rMax = Math.max(...refDrainXs);
    b.add('metal2', rMin - 2, irefY - Math.floor(m2W / 2), rMax + 2, irefY + Math.ceil(m2W / 2));
    b.label('metal2', Math.round((rMin + rMax) / 2), irefY, 'IREF');

    // Diode-connect IREF drain to VBIAS gate via M2 drop on gatePadX!
    if (params.diodeConnected) {
      b.addVia1Pad(gatePadX, gatePadY, tech);
      b.add('metal2', gatePadX - 2, gatePadY - 2, gatePadX + 2, irefY + 2);
    }
  }

  if (outDrainXs.length > 0) {
    for (const ox of outDrainXs) {
      b.add('metal1', ox - m1Half, W - 2, ox + m1Half, ioutY + 2);
      b.addVia1Pad(ox, ioutY, tech);
    }
    const oMin = Math.min(...outDrainXs);
    const oMax = Math.max(...outDrainXs);
    b.add('metal2', oMin - 2, ioutY - Math.floor(m2W / 2), oMax + 2, ioutY + Math.ceil(m2W / 2));
    b.label('metal2', Math.round((oMin + oMax) / 2), ioutY, 'IOUT');
  }

  const nwEnc = Math.max(4, tech.drcRules.nwellEnclosurePdiffLambda || 4);
  if (isPmos) {
    b.add('nwell', globalDiffX1 - nwEnc, -nwEnc, globalDiffX2 + nwEnc, W + nwEnc);
  }

  if (params.guardRing) {
    const pad = 6;
    const grInnerY1 = srcBusY1 - pad;
    b.addGuardRingAround(
      gatePadX - pad,
      grInnerY1,
      globalDiffX2 + (isPmos ? nwEnc : 0) + pad,
      ioutY + pad,
      isPmos ? 'ntap' : 'ptap',
      4,
      tech,
      undefined
    );
    // Physically strap the Mirror's common-source supply bus into the matching Guard Ring M1 rail (0 Split-Net DRC!)
    if (srcXs.length > 0) {
      const strapCx = Math.round((Math.min(...srcXs) + Math.max(...srcXs)) / 2);
      b.add('metal1', strapCx - m1Half, grInnerY1 - 4, strapCx + m1Half, srcBusY1 + 1);
    }
  }

  return b.finalize(
    `pcell-mirror-${params.mosType}-${refN}to${outN}`,
    `MIRROR_${refN}X${outN}_${params.mosType.toUpperCase()}`,
    `Interdigitated Current Mirror (${refN}:${outN} • ${params.mosType.toUpperCase()})`,
    `İç İçe Akım Aynası (${refN}:${outN} • ${params.mosType.toUpperCase()})`,
    tech,
    [
      { label: 'Mirror Ratio', value: `${refN} : ${outN} (${(outN / refN).toFixed(2)}×)` },
      { label: 'Pattern', value: assign.join('-') },
      { label: 'Diode Tie', value: params.diodeConnected ? 'VBIAS=IREF' : 'External Gate' },
    ],
    { ...params, wPerFingerLambda: W, lLambda: L, refFingers: refN, outFingers: outN }
  );
}

// ============================================================================
// 4. STANDALONE GUARD RING PCELL
// ============================================================================
export function generateGuardRingPCell(
  params: GuardRingPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-gr');
  const innerW = Math.max(12, Math.round(params.innerWidthLambda));
  const innerH = Math.max(12, Math.round(params.innerHeightLambda));
  const rw = Math.max(4, Math.round(params.ringWidthLambda));

  b.addGuardRingAround(
    0,
    0,
    innerW,
    innerH,
    params.tapType,
    rw,
    tech,
    params.tapType === 'ntap' ? 'NWELL_RING' : 'SUB_RING'
  );

  return b.finalize(
    `pcell-guard-${params.tapType}`,
    `GUARD_RING_${params.tapType.toUpperCase()}`,
    `${params.tapType === 'ntap' ? 'N-Well (VDD)' : 'P-Sub (GND)'} Guard Ring`,
    `${params.tapType === 'ntap' ? 'N-Well (VDD)' : 'P-Sub (GND)'} Koruma Halkası`,
    tech,
    [
      { label: 'Inner Clear', value: `${innerW}λ × ${innerH}λ` },
      { label: 'Ring Width', value: `${rw}λ (${(rw * tech.lambdaUm).toFixed(2)}µm)` },
      { label: 'Type', value: params.tapType === 'ntap' ? 'N-Tap + N-Well' : 'P-Tap Substrate' },
    ],
    { ...params, innerWidthLambda: innerW, innerHeightLambda: innerH, ringWidthLambda: rw }
  );
}

// ============================================================================
// 5. MOM INTERDIGITATED FINGER CAPACITOR PCELL
// ============================================================================
export function generateMomCapPCell(
  params: MomCapPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-mom');
  const fingers = Math.max(4, Math.min(24, Math.round(params.fingers)));
  const len = Math.max(12, Math.round(params.fingerLengthLambda));
  const maxAvail = Math.min(params.metalLevels, Math.max(1, (tech.maxMetalLayers ?? 6) - 1));
  const fullMetalStack: Array<{ metal: LayerId; via?: LayerId }> = [
    { metal: 'metal1' },
    { metal: 'metal2', via: 'via1' },
    { metal: 'metal3', via: 'via2' },
  ];
  const metalStack = fullMetalStack.slice(0, maxAvail);

  const fW = Math.max(4, tech.layers.metal2.minWidthLambda || 4);
  const fSp = Math.max(4, tech.layers.metal2.minSpacingLambda || 4);
  const pitch = fW + fSp;
  const endGap = fSp;
  const busH = fW;

  const totalW = (fingers - 1) * pitch + fW;
  const botBusY1 = 0;
  const botBusY2 = busH;
  const topBusY1 = busH + len + endGap;
  const topBusY2 = topBusY1 + busH;

  // Physics-based MOM lateral + vertical capacitance estimate (SiO2 eps_r = 3.9, ~0.075 fF/um per sidewall pair per metal level)
  const overlapUm = Math.max(0, (len - endGap) * tech.lambdaUm);
  const gapUm = Math.max(0.05, fSp * tech.lambdaUm);
  const metalThickUm = 0.55;
  const epsOxFfPerUm = 3.9 * 8.854e-3; // 0.0345 fF/um
  const cLateralPerGapFf = (epsOxFfPerUm * (metalThickUm / gapUm) + 0.045) * overlapUm;
  const totalCapFf = Number(((fingers - 1) * cLateralPerGapFf * metalStack.length).toFixed(2));
  const momPdkModel = getPdkPassiveCatalog(tech).capacitors.find((c) => c.topology === 'mom')?.pdkModelName;
  const momMeta: LayoutPassiveMeta = {
    kind: 'cap',
    topology: 'mom',
    valueText: `${totalCapFf}f`,
    valueSi: totalCapFf * 1e-15,
    pdkModel: momPdkModel,
    role: 'finger',
  };

  for (let mIdx = 0; mIdx < metalStack.length; mIdx++) {
    const { metal, via } = metalStack[mIdx];
    // Bottom & Top collector bars
    b.add(metal, 0, botBusY1, totalW, botBusY2, false, momMeta);
    b.add(metal, 0, topBusY1, totalW, topBusY2, false, momMeta);

    // Interdigitated fingers (even -> bottom plate PLUS, odd -> top plate MINUS)
    for (let f = 0; f < fingers; f++) {
      const fx1 = f * pitch;
      const fx2 = fx1 + fW;
      if (f % 2 === 0) {
        b.add(metal, fx1, botBusY2, fx2, botBusY2 + len, false, momMeta);
      } else {
        b.add(metal, fx1, botBusY2 + endGap, fx2, topBusY1, false, momMeta);
      }
    }

    // Connect stacked metal bars with vias so all plates are cleanly in parallel
    if (via) {
      const vSz = 2;
      const vPitch = 6;
      const vCount = Math.max(2, Math.floor((totalW - 4) / vPitch));
      const vSpan = (vCount - 1) * vPitch + vSz;
      const vx0 = Math.round((totalW - vSpan) / 2);
      for (let k = 0; k < vCount; k++) {
        const vx = vx0 + k * vPitch;
        b.add(via, vx, 1, vx + vSz, 1 + vSz);
        b.add(via, vx, topBusY1 + 1, vx + vSz, topBusY1 + 1 + vSz);
      }
    }
  }

  b.label('metal1', Math.round(totalW / 2), Math.round(busH / 2), 'CP');
  b.label('metal1', Math.round(totalW / 2), Math.round((topBusY1 + topBusY2) / 2), 'CM');

  return b.finalize(
    `pcell-momcap-${fingers}f-${metalStack.length}m`,
    `MOM_CAP_${fingers}F_${metalStack.length}M`,
    `MOM Finger Capacitor (${totalCapFf} fF • ${metalStack.length}M)`,
    `MOM Parmaklı Kapasitör (${totalCapFf} fF • ${metalStack.length}M)`,
    tech,
    [
      { label: 'Est. Cap', value: `${totalCapFf} fF` },
      { label: 'Fingers', value: `${fingers} × ${len}λ` },
      { label: 'Metal Stack', value: `M1–M${metalStack.length}` },
    ],
    { ...params, fingers, fingerLengthLambda: len, metalLevels: metalStack.length as 1 | 2 | 3 }
  );
}

// ============================================================================
// 6. SERPENTINE POLY RESISTOR PCELL
// ============================================================================
export function generatePolyResPCell(
  params: PolyResPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-res');
  const strips = Math.max(1, Math.min(16, Math.round(params.strips)));
  const len = Math.max(8, Math.round(params.stripLengthLambda));
  const w = Math.max(2, Math.round(params.stripWidthLambda));
  const cSz = Math.max(2, tech.drcRules.contactMinSizeLambda || 2);
  const pEnc = Math.max(1, tech.drcRules.contactEnclosurePolyLambda || 1);
  const m1Enc = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);
  const halfC = Math.floor(cSz / 2);
  const padMaxHalf = Math.max(
    halfC + pEnc,
    Math.ceil(tech.layers.metal1.minWidthLambda / 2),
    halfC + m1Enc
  );
  const minPadClear = Math.max(
    tech.layers.poly.minSpacingLambda || 3,
    tech.layers.metal1.minSpacingLambda || 3
  );
  // For 2-strip resistors, both bottom contact pads sit at the same Y — ensure clear pitch >= 2*padMaxHalf + minPadClear (0 DRC on all PDKs!)
  const minTwoStripSp = strips === 2 ? Math.max(0, 2 * padMaxHalf + minPadClear - w) : 0;
  const sp = Math.max(4, (tech.layers.poly.minSpacingLambda || 3) + 1, minTwoStripSp);
  const pitch = w + sp;

  // Effective squares: N strips * (len / w) + (N-1) bends * (sp/w + 2 * 0.559 corner factor)
  const squares = strips * (len / w) + (strips - 1) * (sp / w + 1.118);
  const rSheet = params.sheetResOverrideOhmPerSq ?? (tech.layers.poly.sheetResOhmPerSq || 8);
  const rEnds = 2 * (params.contactResOhm ?? 0);
  const totalOhm = squares * rSheet + rEnds;
  const spiceR =
    totalOhm >= 1e6
      ? `${Number((totalOhm / 1e6).toFixed(2))}meg`
      : totalOhm >= 1000
      ? `${Number((totalOhm / 1000).toFixed(2))}k`
      : `${Math.round(totalOhm)}`;
  const resMeta: LayoutPassiveMeta = {
    kind: 'res',
    topology: 'poly_res',
    valueText: spiceR,
    valueSi: totalOhm,
    pdkModel: params.pdkModelName,
    sheetResOhmPerSq: rSheet,
    contactResOhm: params.contactResOhm ?? 0,
    role: 'body',
  };

  // Optional dummy poly strips on left & right for uniform optical/etch lithography
  if (params.dummyStrips) {
    b.add('poly', -pitch, 0, -pitch + w, len);
    b.add('poly', strips * pitch, 0, strips * pitch + w, len);
  }

  for (let i = 0; i < strips; i++) {
    const x1 = i * pitch;
    const x2 = x1 + w;
    b.add('poly', x1, 0, x2, len, true, resMeta);
    // Serpentine U-turn bridges alternating top and bottom
    if (i < strips - 1) {
      if (i % 2 === 0) {
        b.add('poly', x1, len, (i + 1) * pitch + w, len + w, true, resMeta);
      } else {
        b.add('poly', x1, -w, (i + 1) * pitch + w, 0, true, resMeta);
      }
    }
  }

  // Emit authentic foundry Salicide-Block / High-R / XHigh-R mask covering the serpentine body!
  // (Visually distinguishes High-R / XHigh-R resistors from standard gate poly & enables true mask-driven extraction + GDSII!)
  if (rSheet >= 150) {
    const markerLayer: LayerId = rSheet >= 900 ? 'res_xhigh' : 'res_high';
    const bodyMaxX = (strips - 1) * pitch + w;
    b.add(markerLayer, -1, 0, bodyMaxX + 1, len);
  }

  // Contact pads well clear (>= minPadClear) of adjacent U-turn bridges and dummy strips
  const padOffset = Math.max(w + sp + 2, w + padMaxHalf + minPadClear + 1);
  const startCx = Math.round(w / 2);
  const startCy = -padOffset;
  b.add('poly', 0, startCy, w, 0, true, resMeta);
  b.addPolyContactPad(startCx, startCy, tech);
  b.label('metal1', startCx, startCy, 'R_IN');

  const lastX1 = (strips - 1) * pitch;
  const endCx = Math.round(lastX1 + w / 2);
  const endsAtTop = strips % 2 === 1;
  const endCy = endsAtTop ? len + padOffset : -padOffset;
  if (endsAtTop) {
    b.add('poly', lastX1, len, lastX1 + w, endCy, true, resMeta);
  } else {
    b.add('poly', lastX1, endCy, lastX1 + w, 0, true, resMeta);
  }
  b.addPolyContactPad(endCx, endCy, tech);
  b.label('metal1', endCx, endCy, 'R_OUT');

  const rLabel =
    totalOhm >= 1000
      ? `${(totalOhm / 1000).toFixed(2)} kΩ`
      : `${Math.round(totalOhm)} Ω`;

  return b.finalize(
    `pcell-res-${strips}x${len}`,
    params.pdkModelName ? params.pdkModelName.toUpperCase() : `POLY_RES_${strips}S`,
    `Poly Resistor (${rLabel})`,
    `Poly Direnç (${rLabel})`,
    tech,
    [
      { label: 'Est. Resistance', value: rLabel },
      { label: 'Squares', value: `${squares.toFixed(1)} □ (${rSheet} Ω/□)` },
      { label: 'Model', value: params.pdkModelName || 'Generic Poly' },
    ],
    { ...params, strips, stripLengthLambda: len, stripWidthLambda: w }
  );
}

// ============================================================================
// 7. MIM PARALLEL-PLATE CAPACITOR PCELL (Metal3–Metal4 or Top-1/Top Metal)
// ============================================================================
export function generateMimCapPCell(
  params: MimCapPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-mim');
  const maxM = tech.maxMetalLayers ?? 5;
  const botMetal: LayerId = maxM >= 4 ? 'metal3' : 'metal2';
  const topMetal: LayerId = maxM >= 4 ? 'metal4' : 'metal3';

  const w = Math.max(8, Math.round(params.widthLambda));
  const l = Math.max(8, Math.round(params.lengthLambda));
  const enc = 2; // bottom plate encloses top MIM plate by 2λ on all sides (foundry MIM rule!)

  const wUm = w * tech.lambdaUm;
  const lUm = l * tech.lambdaUm;
  const areaUm2 = wUm * lUm;
  const totalCapFf = Number(
    (areaUm2 * params.areaCapFfPerUm2 + 2 * (wUm + lUm) * params.perimCapFfPerUm).toFixed(2)
  );
  const mimBaseMeta: Omit<LayoutPassiveMeta, 'role'> = {
    kind: 'cap',
    topology: 'mim',
    valueText: `${totalCapFf}f`,
    valueSi: totalCapFf * 1e-15,
    pdkModel: params.pdkModelName,
    areaCapFfPerUm2: params.areaCapFfPerUm2,
    perimCapFfPerUm: params.perimCapFfPerUm,
  };

  const botMinSp = Math.max(3, tech.layers[botMetal]?.minSpacingLambda || 3);
  const tabPadHalf = Math.max(2, Math.ceil((tech.drcRules.via1SizeLambda || 2) / 2) + 1);

  // Bottom Plate (extends left by 4λ for clean bottom-plate terminal tab)
  b.add(botMetal, -2 * tabPadHalf, 0, w + 2 * enc, l + 2 * enc, false, { ...mimBaseMeta, role: 'bot' });
  b.label(botMetal, -tabPadHalf, Math.round((l + 2 * enc) / 2), 'CM');

  // Authentic Foundry MIM High-K Dielectric / CAPM Mask between bottom & top plates!
  b.add('mim_cap', enc, enc, enc + w, enc + l);

  // Top MIM Plate (centered inside bottom plate, extends right past botMetal by botMinSp + 2*tabPadHalf
  // so a stacked via landing on CP clears the underlying bottom plate with 0 short & 0 DRC!)
  const cpX = w + 2 * enc + botMinSp + tabPadHalf;
  b.add(topMetal, enc, enc, cpX + tabPadHalf, enc + l, false, { ...mimBaseMeta, role: 'top' });
  b.label(topMetal, cpX, Math.round((l + 2 * enc) / 2), 'CP');

  return b.finalize(
    `pcell-mim-${w}x${l}`,
    params.pdkModelName ? params.pdkModelName.toUpperCase() : `MIM_CAP_${w}X${l}`,
    `MIM Capacitor (${totalCapFf} fF · ${wUm.toFixed(1)}×${lUm.toFixed(1)}µm)`,
    `MIM Kapasitör (${totalCapFf} fF · ${wUm.toFixed(1)}×${lUm.toFixed(1)}µm)`,
    tech,
    [
      { label: 'Est. Cap', value: `${totalCapFf} fF` },
      { label: 'Plate', value: `${wUm.toFixed(2)}×${lUm.toFixed(2)} µm` },
      { label: 'Layers', value: `${botMetal.toUpperCase()}–${topMetal.toUpperCase()}` },
    ],
    { ...params, widthLambda: w, lengthLambda: l }
  );
}

// ============================================================================
// 8. COMPACT SUBSTRATE / N-WELL TAP CELL PCELL (P-Tap GND / N-Tap VDD)
// ============================================================================
export function generateSubstrateTapPCell(
  params: SubstrateTapPCellParams,
  tech: TechFile
): PCellResult {
  const b = new PCellBuilder('pcell-tap');
  const cols = Math.max(1, Math.min(4, Math.round(params.cols)));
  const rows = Math.max(1, Math.min(4, Math.round(params.rows)));
  const isNtap = params.tapType === 'ntap';

  const cSz = Math.max(2, tech.drcRules.contactMinSizeLambda || 2);
  const cSp = Math.max(2, tech.layers.contact.minSpacingLambda || 2);
  const diffEnc = Math.max(1, tech.drcRules.contactEnclosureDiffLambda || 1);
  const m1Enc = Math.max(1, tech.drcRules.contactEnclosureMetal1Lambda || 1);
  const tapMinW = Math.max(4, tech.layers[params.tapType].minWidthLambda || 4);
  const m1MinW = Math.max(3, tech.layers.metal1.minWidthLambda || 3);

  const spanX = cols * cSz + (cols - 1) * cSp;
  const spanY = rows * cSz + (rows - 1) * cSp;
  const tapW = Math.max(tapMinW, spanX + 2 * diffEnc);
  const tapH = Math.max(tapMinW, spanY + 2 * diffEnc);
  const m1W = Math.max(m1MinW, spanX + 2 * m1Enc);
  const m1H = Math.max(m1MinW, spanY + 2 * m1Enc);

  const cx0 = Math.round((tapW - spanX) / 2);
  const cy0 = Math.round((tapH - spanY) / 2);
  const m1x0 = Math.round((tapW - m1W) / 2);
  const m1y0 = Math.round((tapH - m1H) / 2);

  if (isNtap) {
    const nwEnc = Math.max(3, tech.drcRules.nwellEnclosurePdiffLambda || 4);
    const nwMinW = tech.layers.nwell.minWidthLambda || 12;
    const nwW = Math.max(tapW + 2 * nwEnc, nwMinW);
    const nwH = Math.max(tapH + 2 * nwEnc, nwMinW);
    const nwX1 = Math.floor((tapW - nwW) / 2);
    const nwY1 = Math.floor((tapH - nwH) / 2);
    b.add('nwell', nwX1, nwY1, nwX1 + nwW, nwY1 + nwH);
  }
  b.add(params.tapType, 0, 0, tapW, tapH);
  b.add('metal1', m1x0, m1y0, m1x0 + m1W, m1y0 + m1H);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x1 = cx0 + c * (cSz + cSp);
      const y1 = cy0 + r * (cSz + cSp);
      b.add('contact', x1, y1, x1 + cSz, y1 + cSz);
    }
  }

  b.label('metal1', Math.round(tapW / 2), Math.round(tapH / 2), isNtap ? 'NW_TAP' : 'SUB_TAP');

  const count = cols * rows;
  return b.finalize(
    `pcell-tap-${params.tapType}-${cols}x${rows}`,
    `${isNtap ? 'NTAP' : 'PTAP'}_${cols}X${rows}`,
    `${isNtap ? 'N-Well Tap (VDD)' : 'P-Sub Tap (GND)'} (${cols}×${rows} contacts)`,
    `${isNtap ? 'N-Kuyu Bağlantısı (VDD)' : 'P-Alttaş Bağlantısı (GND)'} (${cols}×${rows} kontak)`,
    tech,
    [
      { label: 'Contacts', value: `${count} (${cols}×${rows})` },
      { label: 'Tie', value: isNtap ? 'N-Tap + N-Well' : 'P-Tap Substrate' },
    ],
    { ...params, cols, rows }
  );
}

export function generatePCell(params: AnyPCellParams, tech: TechFile): PCellResult {
  switch (params.kind) {
    case 'mosfet':
      return generateMosfetPCell(params, tech);
    case 'diff_pair':
      return generateDiffPairPCell(params, tech);
    case 'current_mirror':
      return generateCurrentMirrorPCell(params, tech);
    case 'guard_ring':
      return generateGuardRingPCell(params, tech);
    case 'substrate_tap':
      return generateSubstrateTapPCell(params, tech);
    case 'mom_cap':
      return generateMomCapPCell(params, tech);
    case 'mim_cap':
      return generateMimCapPCell(params, tech);
    case 'poly_res':
      return generatePolyResPCell(params, tech);
  }
}

/** Counts how many live instances (top-level + nested inside cellLibrary) reference a given master cellId. */
export function countPCellMasterRefs(
  cellId: string,
  activeInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>
): number {
  let count = 0;
  for (const inst of activeInstances) {
    if (inst.cellId === cellId) count++;
  }
  for (const def of Object.values(cellLibrary)) {
    for (const ci of def.instances || []) {
      if (ci.cellId === cellId) count++;
    }
  }
  return count;
}

/**
 * Live post-placement PCell regeneration for a hierarchical CellInstance (SREF/AREF).
 * Preserves each instance's exact visual center across rotations/flips so toggling Guard Ring,
 * Dummy Gates, Fingers, or W/L expands symmetrically in place without ripping wires off pins!
 * When `scope === 'this'` and multiple instances share the same master cell, automatically forks
 * a unique master cell so only the selected instance diverges.
 */
export function regeneratePCellInstance(
  instanceId: string,
  nextParams: AnyPCellParams,
  scope: 'this' | 'all',
  activeInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  tech: TechFile
): {
  nextInstances: CellInstance[];
  nextLibrary: Record<string, CellDefinition>;
  updatedMaster: CellDefinition;
  result: PCellResult;
} | null {
  const targetInst = activeInstances.find((i) => i.id === instanceId);
  if (!targetInst) return null;
  const oldMaster = cellLibrary[targetInst.cellId];
  if (!oldMaster) return null;

  const result = generatePCell(nextParams, tech);
  const sub = result.cell;

  const cleanName =
    sub.name.toUpperCase().replace(/[^A-Za-z0-9_]/g, '_') || oldMaster.name || 'PCELL';
  const normBoxes: LayoutBox[] = sub.boxes.map((b, idx) => ({
    id: `cbox-${idx}-${b.id}`,
    layer: b.layer,
    x1: Math.round(Math.min(b.x1, b.x2)),
    y1: Math.round(Math.min(b.y1, b.y2)),
    x2: Math.round(Math.max(b.x1, b.x2)),
    y2: Math.round(Math.max(b.y1, b.y2)),
    ...(b.isResistorBody ? { isResistorBody: true } : {}),
    ...(b.passiveMeta ? { passiveMeta: b.passiveMeta } : {}),
  }));
  const normLabels: LayoutLabel[] = sub.labels.map((l, idx) => ({
    id: `clbl-${idx}-${l.id}`,
    text: l.text,
    layer: l.layer,
    x: Math.round(l.x),
    y: Math.round(l.y),
  }));

  const sharedRefs = countPCellMasterRefs(targetInst.cellId, activeInstances, cellLibrary);
  const shouldForkUnique = scope === 'this' && sharedRefs > 1;
  const nextCellId = shouldForkUnique
    ? `pcell-${nextParams.kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    : targetInst.cellId;

  const updatedMaster: CellDefinition = {
    id: nextCellId,
    name: cleanName,
    boxes: normBoxes,
    labels: normLabels,
    instances: [],
    pcellParams: sub.pcellParams ? { ...sub.pcellParams } : { ...nextParams },
  };

  const nextLibrary: Record<string, CellDefinition> = {
    ...cellLibrary,
    [nextCellId]: updatedMaster,
  };

  const reanchorInstance = (inst: CellInstance, cellIdAfter: string): CellInstance => {
    // Anchor single-tile center (preserves exact center across rot90/flipX/flipY and AREF origin tile!)
    const oldSingle: CellInstance = { ...inst, cols: 1, rows: 1 };
    const oldBounds = computeInstanceBounds(oldSingle, cellLibrary);
    const probeNew: CellInstance = {
      ...inst,
      cellId: cellIdAfter,
      x: 0,
      y: 0,
      cols: 1,
      rows: 1,
    };
    const newRaw = computeInstanceBounds(probeNew, nextLibrary);
    if (!oldBounds || !newRaw) {
      return { ...inst, cellId: cellIdAfter };
    }
    const oldCx = (oldBounds.x1 + oldBounds.x2) / 2;
    const oldCy = (oldBounds.y1 + oldBounds.y2) / 2;
    const rawCx = (newRaw.x1 + newRaw.x2) / 2;
    const rawCy = (newRaw.y1 + newRaw.y2) / 2;
    return {
      ...inst,
      cellId: cellIdAfter,
      x: Math.round(oldCx - rawCx),
      y: Math.round(oldCy - rawCy),
    };
  };

  const nextInstances = activeInstances.map((inst) => {
    if (shouldForkUnique) {
      return inst.id === targetInst.id ? reanchorInstance(inst, nextCellId) : inst;
    }
    return inst.cellId === targetInst.cellId ? reanchorInstance(inst, nextCellId) : inst;
  });

  return {
    nextInstances,
    nextLibrary,
    updatedMaster,
    result,
  };
}

/**
 * Live post-placement PCell regeneration for grouped local PCell boxes (e.g. Schematic-to-Layout
 * SDL transistors/resistors/capacitors or grouped non-SREF PCells).
 * Preserves the group's visual center, groupId, groupName, and regenerates DRC-clean geometry!
 */
export function regenerateGroupedPCell(
  groupId: string,
  nextParams: AnyPCellParams,
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  tech: TechFile
): {
  nextBoxes: LayoutBox[];
  nextLabels: LayoutLabel[];
  newBoxIds: string[];
  result: PCellResult;
} | null {
  const oldGroupBoxes = boxes.filter((b) => b.groupId === groupId);
  if (oldGroupBoxes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of oldGroupBoxes) {
    minX = Math.min(minX, b.x1, b.x2);
    minY = Math.min(minY, b.y1, b.y2);
    maxX = Math.max(maxX, b.x1, b.x2);
    maxY = Math.max(maxY, b.y1, b.y2);
  }
  const oldCx = (minX + maxX) / 2;
  const oldCy = (minY + maxY) / 2;
  const groupName = oldGroupBoxes[0].groupName;
  const oldGroupLabels = labels.filter((l) => l.groupId === groupId);

  const result = generatePCell(nextParams, tech);
  const sub = result.cell;
  const dx = Math.round(oldCx - result.widthLambda / 2);
  const dy = Math.round(oldCy - result.heightLambda / 2);
  const nonce = Date.now().toString(36);
  const savedParams = sub.pcellParams ? { ...sub.pcellParams } : { ...nextParams };

  const newBoxes: LayoutBox[] = sub.boxes.map((b, idx) => ({
    ...b,
    id: `${groupId}-pc-${nonce}-${idx}`,
    x1: Math.round(b.x1 + dx),
    y1: Math.round(b.y1 + dy),
    x2: Math.round(b.x2 + dx),
    y2: Math.round(b.y2 + dy),
    groupId,
    groupName,
    pcellParams: savedParams,
  }));

  const newLabels: LayoutLabel[] =
    oldGroupLabels.length > 0
      ? sub.labels.map((l, idx) => ({
          ...l,
          id: `${groupId}-pl-${nonce}-${idx}`,
          x: Math.round(l.x + dx),
          y: Math.round(l.y + dy),
          groupId,
          groupName,
        }))
      : [];

  const nextBoxes = [...boxes.filter((b) => b.groupId !== groupId), ...newBoxes];
  const nextLabels = [...labels.filter((l) => l.groupId !== groupId), ...newLabels];

  return {
    nextBoxes,
    nextLabels,
    newBoxIds: newBoxes.map((b) => b.id),
    result,
  };
}
