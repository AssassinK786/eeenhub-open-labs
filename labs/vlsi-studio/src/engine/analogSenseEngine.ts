import {
  ExtractedMosfet,
  ExtractedNet,
  LayerId,
  LayoutBox,
  Rect,
  TechFile,
} from '../types/vlsi';

export type AnalogPairKind = 'diff_pair' | 'current_mirror';
export type SymmetryStatus = 'common_centroid' | 'aligned' | 'asymmetric';

export interface AnalogDeviceLeg {
  key: string;
  type: 'nmos' | 'pmos';
  gateNet: string;
  drainNet: string;
  sourceNet: string;
  mosIds: string[];
  fingerCount: number;
  totalWUm: number;
  lUm: number;
  cxLambda: number;
  cyLambda: number;
  bbox: Rect;
}

export interface AnalogMatchedPair {
  id: string;
  kind: AnalogPairKind;
  type: 'nmos' | 'pmos';
  label: string;
  legA: AnalogDeviceLeg;
  legB: AnalogDeviceLeg;
  centroidDistLambda: number;
  centroidDistUm: number;
  dxUm: number;
  dyUm: number;
  status: SymmetryStatus;
  /** Random Pelgrom Vth mismatch (1-sigma, mV) */
  pelgromVosMv: number;
  /** Systematic cross-die linear gradient contribution (mV) */
  gradientVosMv: number;
  /** Combined estimated input offset / mismatch V_os (mV) */
  estVosMv: number;
  /** Interconnect capacitance imbalance between the pair's twin signal nets (fF) */
  twinCapAFf: number;
  twinCapBFf: number;
  deltaCapFf: number;
  twinNetA: string;
  twinNetB: string;
  /** Width ratio (e.g. 1 : 4.00 for mirrors, 1 : 1.00 for diff pairs) */
  widthRatio: number;
}

export interface CouplingArc {
  id: string;
  netA: string;
  netB: string;
  kind: 'vertical' | 'lateral';
  layerLabel: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  capFf: number;
  severity: 'critical' | 'moderate';
}

export interface AggregatedCouplingCap {
  netA: string;
  netB: string;
  capFf: number;
  isSensitive: boolean;
}

export interface EdgeEnvironmentFinding {
  id: string;
  mosId: string;
  side: 'left' | 'right';
  x: number;
  y1: number;
  y2: number;
  protected: boolean;
}

export interface AnalogSenseReport {
  matchedPairs: AnalogMatchedPair[];
  couplingArcs: CouplingArc[];
  couplingCaps: AggregatedCouplingCap[];
  totalCouplingCapFf: number;
  criticalCouplingCapFf: number;
  edgeFindings: EdgeEnvironmentFinding[];
  protectedEdgeCount: number;
  exposedEdgeCount: number;
  artistryScore: number;
  symmetryScore: number;
  dummyScore: number;
  crosstalkScore: number;
  balanceScore: number;
  mentorTipEn: string;
  mentorTipTr: string;
  sensitiveNets: string[];
}

const METAL_STACK_ADJACENCY: Array<[LayerId, LayerId, string, number]> = [
  ['poly', 'metal1', 'M1↔Poly', 0.048],
  ['metal1', 'metal2', 'M2↔M1', 0.042],
  ['metal2', 'metal3', 'M3↔M2', 0.036],
  ['metal3', 'metal4', 'M4↔M3', 0.03],
  ['metal4', 'metal5', 'M5↔M4', 0.026],
  ['metal5', 'metal6', 'M6↔M5', 0.022],
];

const LATERAL_LAYER_TAG: Partial<Record<LayerId, string>> = {
  poly: 'Poly∥Poly',
  metal1: 'M1∥M1',
  metal2: 'M2∥M2',
  metal3: 'M3∥M3',
  metal4: 'M4∥M4',
  metal5: 'M5∥M5',
  metal6: 'M6∥M6',
};

function normNet(n: string): string {
  const u = n.trim().toUpperCase();
  if (u === 'GND' || u === 'VSS' || u === '0' || u === 'AGND' || u === 'DGND') return '0';
  return u;
}

function isSupplyOrGround(n: string): boolean {
  const u = normNet(n);
  return (
    u === '0' ||
    u === 'VDD' ||
    u === 'VCC' ||
    u === 'VDDA' ||
    u === 'VDDD' ||
    u === 'AVDD' ||
    u === 'DVDD' ||
    u === 'VDDIO' ||
    u.startsWith('VDD_')
  );
}

function isOffStateDummyMosfet(m: ExtractedMosfet): boolean {
  const g = normNet(m.gateNet);
  const d = normNet(m.drainNet);
  const s = normNet(m.sourceNet);
  if (d !== s) return false;
  if (m.type === 'nmos' && g === '0') return true;
  if (m.type === 'pmos' && isSupplyOrGround(g) && g !== '0') return true;
  return false;
}

function mergeRects(a: Rect, b: Rect): Rect {
  return {
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
    x2: Math.max(a.x2, b.x2),
    y2: Math.max(a.y2, b.y2),
  };
}

/**
 * Runs real-time Analog Sense physics analysis (<3 ms) directly on the live layout:
 *  - Automatic Diff Pair & Current Mirror detection + Common-Centroid / Pelgrom V_os estimation
 *  - 2D/3D Inter-Net Capacitive Coupling (vertical overlap + lateral parallel fringe C_c in fF)
 *  - Dummy Poly Gate / STI (LOD) outer-edge protection audit
 */
export function analyzeAnalogSense(
  boxes: LayoutBox[],
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile
): AnalogSenseReport {
  const lambdaUm = tech.lambdaUm;
  const lambdaUm2 = lambdaUm * lambdaUm;

  // Build quick net capacitance lookup (normalized + raw)
  const netCapMap = new Map<string, number>();
  for (const n of nets) {
    netCapMap.set(n.name.toUpperCase(), n.totalCapFf);
    netCapMap.set(normNet(n.name), n.totalCapFf);
  }
  const getNetCap = (nm: string) =>
    netCapMap.get(nm.toUpperCase()) ?? netCapMap.get(normNet(nm)) ?? 0;

  // 1. Separate active MOSFETs from off-state lithography dummy fingers & group parallel fingers into Legs
  const activeMos: ExtractedMosfet[] = [];
  const dummyMos: ExtractedMosfet[] = [];
  for (const m of mosfets) {
    if (isOffStateDummyMosfet(m)) dummyMos.push(m);
    else activeMos.push(m);
  }

  const legMap = new Map<
    string,
    {
      type: 'nmos' | 'pmos';
      gateNet: string;
      drainNet: string;
      sourceNet: string;
      mosIds: string[];
      fingerCount: number;
      totalWUm: number;
      lUm: number;
      sumWx: number;
      sumWy: number;
      sumWeight: number;
      bbox: Rect;
    }
  >();

  for (const m of activeMos) {
    const gN = normNet(m.gateNet);
    const dN = normNet(m.drainNet);
    const sN = normNet(m.sourceNet);
    // Canonicalize unordered {D, S} so folded / interdigitated ABBA fingers with alternating S/D
    // diffusion sides always merge into the exact same physical transistor leg!
    let canonSource = m.sourceNet;
    let canonDrain = m.drainNet;
    if (isSupplyOrGround(dN) && !isSupplyOrGround(sN)) {
      canonSource = m.drainNet;
      canonDrain = m.sourceNet;
    } else if (!isSupplyOrGround(sN) && !isSupplyOrGround(dN) && dN < sN) {
      canonSource = m.drainNet;
      canonDrain = m.sourceNet;
    }
    const [sdLo, sdHi] = dN <= sN ? [dN, sN] : [sN, dN];
    const key = `${m.type}|G:${gN}|SD:${sdLo}+${sdHi}`;
    const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
    const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
    const weight = Math.max(0.01, m.wUm * m.lUm);
    const cur = legMap.get(key);
    if (!cur) {
      legMap.set(key, {
        type: m.type,
        gateNet: m.gateNet,
        drainNet: canonDrain,
        sourceNet: canonSource,
        mosIds: [m.id],
        fingerCount: 1,
        totalWUm: m.wUm,
        lUm: m.lUm,
        sumWx: cx * weight,
        sumWy: cy * weight,
        sumWeight: weight,
        bbox: { ...m.channelBbox },
      });
    } else {
      cur.mosIds.push(m.id);
      cur.fingerCount++;
      cur.totalWUm += m.wUm;
      cur.sumWx += cx * weight;
      cur.sumWy += cy * weight;
      cur.sumWeight += weight;
      cur.bbox = mergeRects(cur.bbox, m.channelBbox);
    }
  }

  const legs: AnalogDeviceLeg[] = Array.from(legMap.entries()).map(([key, v]) => ({
    key,
    type: v.type,
    gateNet: v.gateNet,
    drainNet: v.drainNet,
    sourceNet: v.sourceNet,
    mosIds: v.mosIds,
    fingerCount: v.fingerCount,
    totalWUm: Number(v.totalWUm.toFixed(3)),
    lUm: Number(v.lUm.toFixed(3)),
    cxLambda: v.sumWx / v.sumWeight,
    cyLambda: v.sumWy / v.sumWeight,
    bbox: v.bbox,
  }));

  // 2. Detect Matched Differential Pairs & Current Mirrors
  const matchedPairs: AnalogMatchedPair[] = [];
  const usedPairKeys = new Set<string>();
  const matchedMosIds = new Set<string>();
  const sensitiveNetSet = new Set<string>();

  // Pelgrom A_VT (mV*um) scaled realistically by open-PDK node
  const avtMvUm = lambdaUm <= 0.04 ? 2.8 : lambdaUm <= 0.08 ? 4.0 : 5.2;
  const linearGradMvPerUm = 0.28; // realistic thermal / oxide thickness gradient across die

  const addMatchedPair = (
    kind: AnalogPairKind,
    legA: AnalogDeviceLeg,
    legB: AnalogDeviceLeg
  ) => {
    const pairKey = [legA.key, legB.key].sort().join('||');
    if (usedPairKeys.has(pairKey)) return;
    usedPairKeys.add(pairKey);

    const dxL = legB.cxLambda - legA.cxLambda;
    const dyL = legB.cyLambda - legA.cyLambda;
    const distL = Math.hypot(dxL, dyL);
    const dxUm = Math.abs(dxL) * lambdaUm;
    const dyUm = Math.abs(dyL) * lambdaUm;
    const distUm = distL * lambdaUm;

    // Effective area of smaller leg governs Pelgrom 1-sigma Vth mismatch
    const minAreaUm2 = Math.max(
      0.04,
      Math.min(legA.totalWUm * legA.lUm, legB.totalWUm * legB.lUm)
    );
    const pelgromVosMv = Number((avtMvUm / Math.sqrt(minAreaUm2)).toFixed(2));
    const gradientVosMv = Number((distUm * linearGradMvPerUm).toFixed(2));
    const estVosMv = Number(Math.hypot(pelgromVosMv, gradientVosMv).toFixed(2));

    const status: SymmetryStatus =
      distUm <= 0.2
        ? 'common_centroid'
        : Math.min(dxUm, dyUm) <= 0.45 && distUm <= 2.4
          ? 'aligned'
          : 'asymmetric';

    const twinNetA = kind === 'diff_pair' ? legA.gateNet : legA.drainNet;
    const twinNetB = kind === 'diff_pair' ? legB.gateNet : legB.drainNet;
    const twinCapAFf = Number(getNetCap(twinNetA).toFixed(2));
    const twinCapBFf = Number(getNetCap(twinNetB).toFixed(2));
    const deltaCapFf = Number(Math.abs(twinCapAFf - twinCapBFf).toFixed(2));
    const minW = Math.max(0.01, Math.min(legA.totalWUm, legB.totalWUm));
    const maxW = Math.max(legA.totalWUm, legB.totalWUm);
    const widthRatio = Number((maxW / minW).toFixed(2));

    const aLabel = legA.mosIds[0] + (legA.fingerCount > 1 ? `×${legA.fingerCount}` : '');
    const bLabel = legB.mosIds[0] + (legB.fingerCount > 1 ? `×${legB.fingerCount}` : '');
    const label =
      kind === 'diff_pair'
        ? `${aLabel} / ${bLabel} (${legA.gateNet} ↔ ${legB.gateNet})`
        : `${aLabel} / ${bLabel} (Mirror ${legA.gateNet})`;

    for (const id of [...legA.mosIds, ...legB.mosIds]) matchedMosIds.add(id);
    if (!isSupplyOrGround(legA.gateNet)) sensitiveNetSet.add(normNet(legA.gateNet));
    if (!isSupplyOrGround(legB.gateNet)) sensitiveNetSet.add(normNet(legB.gateNet));
    if (kind === 'diff_pair') {
      if (!isSupplyOrGround(legA.drainNet)) sensitiveNetSet.add(normNet(legA.drainNet));
      if (!isSupplyOrGround(legB.drainNet)) sensitiveNetSet.add(normNet(legB.drainNet));
    }

    matchedPairs.push({
      id: `pair-${matchedPairs.length + 1}`,
      kind,
      type: legA.type,
      label,
      legA,
      legB,
      centroidDistLambda: Number(distL.toFixed(1)),
      centroidDistUm: Number(distUm.toFixed(2)),
      dxUm: Number(dxUm.toFixed(2)),
      dyUm: Number(dyUm.toFixed(2)),
      status,
      pelgromVosMv,
      gradientVosMv,
      estVosMv,
      twinCapAFf,
      twinCapBFf,
      deltaCapFf,
      twinNetA,
      twinNetB,
      widthRatio,
    });
  };

  const findSharedTerminal = (
    a: AnalogDeviceLeg,
    b: AnalogDeviceLeg
  ): { shared: string; sharedNorm: string; otherA: string; otherB: string } | null => {
    const aTerms = [
      { raw: a.sourceNet, norm: normNet(a.sourceNet) },
      { raw: a.drainNet, norm: normNet(a.drainNet) },
    ];
    const bTerms = [
      { raw: b.sourceNet, norm: normNet(b.sourceNet) },
      { raw: b.drainNet, norm: normNet(b.drainNet) },
    ];
    for (let ia = 0; ia < 2; ia++) {
      for (let ib = 0; ib < 2; ib++) {
        if (aTerms[ia].norm === bTerms[ib].norm) {
          const otherA = aTerms[1 - ia];
          const otherB = bTerms[1 - ib];
          if (otherA.norm !== otherB.norm) {
            return {
              shared: aTerms[ia].raw,
              sharedNorm: aTerms[ia].norm,
              otherA: otherA.raw,
              otherB: otherB.raw,
            };
          }
        }
      }
    }
    return null;
  };

  // Pass 2A: Differential Pairs (same type, shared non-rail tail terminal, distinct non-rail gates)
  for (let i = 0; i < legs.length; i++) {
    for (let j = i + 1; j < legs.length; j++) {
      const a = legs[i];
      const b = legs[j];
      if (a.type !== b.type) continue;
      const gA = normNet(a.gateNet);
      const gB = normNet(b.gateNet);
      if (
        gA === gB ||
        isSupplyOrGround(gA) ||
        isSupplyOrGround(gB) ||
        Math.abs(a.lUm - b.lUm) > 0.05
      ) {
        continue;
      }
      const shared = findSharedTerminal(a, b);
      if (
        shared &&
        !isSupplyOrGround(shared.sharedNorm) &&
        !isSupplyOrGround(normNet(shared.otherA)) &&
        !isSupplyOrGround(normNet(shared.otherB))
      ) {
        // Real differential pairs have matching input widths (excludes tail current sink & mismatched bias FETs)
        const wRatio =
          Math.max(a.totalWUm, b.totalWUm) / Math.max(0.01, Math.min(a.totalWUm, b.totalWUm));
        if (wRatio <= 1.25) {
          addMatchedPair(
            'diff_pair',
            { ...a, sourceNet: shared.shared, drainNet: shared.otherA },
            { ...b, sourceNet: shared.shared, drainNet: shared.otherB }
          );
        }
      }
    }
  }

  // Pass 2B: Current Mirrors (same type, shared non-rail gate, shared source, distinct drains)
  for (let i = 0; i < legs.length; i++) {
    for (let j = i + 1; j < legs.length; j++) {
      const a = legs[i];
      const b = legs[j];
      if (a.type !== b.type) continue;
      const gA = normNet(a.gateNet);
      const gB = normNet(b.gateNet);
      if (gA !== gB || isSupplyOrGround(gA)) continue;
      const shared = findSharedTerminal(a, b);
      if (!shared) continue;
      const dANorm = normNet(shared.otherA);
      const dBNorm = normNet(shared.otherB);
      const hasDiode = dANorm === gA || dBNorm === gB;
      if (hasDiode || (a.fingerCount >= 1 && b.fingerCount >= 1 && Math.abs(a.lUm - b.lUm) <= 0.05)) {
        addMatchedPair(
          'current_mirror',
          { ...a, sourceNet: shared.shared, drainNet: shared.otherA },
          { ...b, sourceNet: shared.shared, drainNet: shared.otherB }
        );
      }
    }
  }

  // If no formal diff pair / mirror exists yet (e.g. inverter or CS amp), still mark non-rail gate nets as sensitive!
  if (sensitiveNetSet.size === 0) {
    for (const m of activeMos) {
      if (!isSupplyOrGround(m.gateNet)) sensitiveNetSet.add(normNet(m.gateNet));
    }
  }

  // 3. Dummy Poly Gate & STI (LOD) Outer-Edge Environment Audit
  // Collect all poly channel/dummy rects (including standalone dummy poly strips sitting over diff or flanking gates!)
  const allPolyRects: Rect[] = [];
  for (const b of boxes) {
    if (b.layer === 'poly' && !b.isResistorBody) {
      allPolyRects.push({
        x1: Math.min(b.x1, b.x2),
        y1: Math.min(b.y1, b.y2),
        x2: Math.max(b.x1, b.x2),
        y2: Math.max(b.y1, b.y2),
      });
    }
  }
  for (const dm of dummyMos) {
    allPolyRects.push(dm.channelBbox);
  }

  // Audit all matched-pair MOSFETs (or all active MOSFETs if small analog cell <= 16 FETs)
  const auditMosList =
    matchedMosIds.size > 0
      ? activeMos.filter((m) => matchedMosIds.has(m.id))
      : activeMos.length <= 16
        ? activeMos
        : [];

  const edgeFindings: EdgeEnvironmentFinding[] = [];
  let protectedEdgeCount = 0;
  let exposedEdgeCount = 0;
  const maxFlankDistL = 14;

  for (const m of auditMosList) {
    const cb = m.channelBbox;
    const cy1 = cb.y1;
    const cy2 = cb.y2;
    let hasLeftNeighbor = false;
    let hasRightNeighbor = false;

    for (const pr of allPolyRects) {
      // Must vertically span at least half of the MOSFET channel height
      const ovY = Math.min(pr.y2, cy2) - Math.max(pr.y1, cy1);
      if (ovY < (cy2 - cy1) * 0.5) continue;
      const dxLeft = cb.x1 - pr.x2;
      if (dxLeft > 0 && dxLeft <= maxFlankDistL) hasLeftNeighbor = true;
      const dxRight = pr.x1 - cb.x2;
      if (dxRight > 0 && dxRight <= maxFlankDistL) hasRightNeighbor = true;
      if (hasLeftNeighbor && hasRightNeighbor) break;
    }

    if (hasLeftNeighbor) protectedEdgeCount++;
    else exposedEdgeCount++;
    edgeFindings.push({
      id: `edge-${m.id}-L`,
      mosId: m.id,
      side: 'left',
      x: cb.x1,
      y1: cb.y1,
      y2: cb.y2,
      protected: hasLeftNeighbor,
    });

    if (hasRightNeighbor) protectedEdgeCount++;
    else exposedEdgeCount++;
    edgeFindings.push({
      id: `edge-${m.id}-R`,
      mosId: m.id,
      side: 'right',
      x: cb.x2,
      y1: cb.y1,
      y2: cb.y2,
      protected: hasRightNeighbor,
    });
  }

  // 4. Real 2D/3D Inter-Net Capacitive Coupling (Vertical Overlap + Lateral Parallel Fringe C_c!)
  interface TileRec {
    netName: string;
    netNorm: string;
    isRail: boolean;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }
  const tilesByLayer = new Map<LayerId, TileRec[]>();
  const couplingLayers: LayerId[] = [
    'poly',
    'metal1',
    'metal2',
    'metal3',
    'metal4',
    'metal5',
    'metal6',
  ];
  for (const ly of couplingLayers) tilesByLayer.set(ly, []);

  // Coalesce coordinate-compressed micro-tiles per (net, layer) back into maximal unbroken
  // rectangles so parallel wire runs & vertical crossings integrate accurately at O(N) speed!
  const coalesceRects = (rects: Rect[]): Rect[] => {
    if (rects.length <= 1) return rects;
    // Pass 1: horizontal merge for identical (y1, y2)
    const hSorted = [...rects].sort((a, b) => a.y1 - b.y1 || a.y2 - b.y2 || a.x1 - b.x1);
    const hMerged: Rect[] = [];
    for (const r of hSorted) {
      const last = hMerged[hMerged.length - 1];
      if (
        last &&
        last.y1 === r.y1 &&
        last.y2 === r.y2 &&
        r.x1 <= last.x2 + 1e-6
      ) {
        last.x2 = Math.max(last.x2, r.x2);
      } else {
        hMerged.push({ ...r });
      }
    }
    // Pass 2: vertical merge for identical (x1, x2)
    hMerged.sort((a, b) => a.x1 - b.x1 || a.x2 - b.x2 || a.y1 - b.y1);
    const vMerged: Rect[] = [];
    for (const r of hMerged) {
      const last = vMerged[vMerged.length - 1];
      if (
        last &&
        last.x1 === r.x1 &&
        last.x2 === r.x2 &&
        r.y1 <= last.y2 + 1e-6
      ) {
        last.y2 = Math.max(last.y2, r.y2);
      } else {
        vMerged.push({ ...r });
      }
    }
    return vMerged;
  };

  // Cap per-layer tile budget for ultra-large digital CPUs so live overlay stays strictly < 3 ms
  let totalTileCount = 0;
  const maxTilesForLiveCc = 3200;
  for (const n of nets) {
    if (totalTileCount >= maxTilesForLiveCc) break;
    const netNorm = normNet(n.name);
    const isRail = n.isGround || n.isSupply || isSupplyOrGround(n.name);
    const perLayerRaw = new Map<LayerId, Rect[]>();
    for (const t of n.tiles) {
      if (!tilesByLayer.has(t.layer)) continue;
      let arr = perLayerRaw.get(t.layer);
      if (!arr) {
        arr = [];
        perLayerRaw.set(t.layer, arr);
      }
      arr.push({
        x1: Math.min(t.x1, t.x2),
        y1: Math.min(t.y1, t.y2),
        x2: Math.max(t.x1, t.x2),
        y2: Math.max(t.y1, t.y2),
      });
    }
    for (const [ly, rawList] of perLayerRaw.entries()) {
      const bucket = tilesByLayer.get(ly)!;
      const merged = coalesceRects(rawList);
      for (const r of merged) {
        bucket.push({
          netName: n.name,
          netNorm,
          isRail,
          x1: r.x1,
          y1: r.y1,
          x2: r.x2,
          y2: r.y2,
        });
        totalTileCount++;
        if (totalTileCount >= maxTilesForLiveCc) break;
      }
      if (totalTileCount >= maxTilesForLiveCc) break;
    }
  }

  const pairCapAgg = new Map<
    string,
    { netA: string; netB: string; capFf: number; isSensitive: boolean }
  >();
  // Aggregate physical arcs per (netA, netB, layerLabel) keeping peak-coupling geometry anchor
  const arcAgg = new Map<
    string,
    {
      netA: string;
      netB: string;
      kind: 'vertical' | 'lateral';
      layerLabel: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      peakSegCap: number;
      totalCapFf: number;
      isSensitive: boolean;
      bothSignal: boolean;
    }
  >();

  const recordCoupling = (
    netA: string,
    netB: string,
    normA: string,
    normB: string,
    isRailA: boolean,
    isRailB: boolean,
    kind: 'vertical' | 'lateral',
    layerLabel: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    capFf: number
  ) => {
    if (capFf < 0.002) return;
    // Skip VDD-to-GND rail decoupling in crosstalk hotspots (decoupling is actually helpful!)
    if (isRailA && isRailB) return;
    const isSens = sensitiveNetSet.has(normA) || sensitiveNetSet.has(normB);
    const bothSignal = !isRailA && !isRailB;
    const [k1, k2] = netA < netB ? [netA, netB] : [netB, netA];
    const pKey = `${k1}||${k2}`;
    const prev = pairCapAgg.get(pKey);
    if (prev) {
      prev.capFf += capFf;
      prev.isSensitive = prev.isSensitive || isSens;
    } else {
      pairCapAgg.set(pKey, { netA: k1, netB: k2, capFf, isSensitive: isSens });
    }

    const aKey = `${k1}||${k2}||${layerLabel}`;
    const prevArc = arcAgg.get(aKey);
    if (!prevArc) {
      arcAgg.set(aKey, {
        netA: k1,
        netB: k2,
        kind,
        layerLabel,
        x1,
        y1,
        x2,
        y2,
        peakSegCap: capFf,
        totalCapFf: capFf,
        isSensitive: isSens,
        bothSignal,
      });
    } else {
      prevArc.totalCapFf += capFf;
      prevArc.isSensitive = prevArc.isSensitive || isSens;
      if (capFf > prevArc.peakSegCap) {
        prevArc.peakSegCap = capFf;
        prevArc.kind = kind;
        prevArc.x1 = x1;
        prevArc.y1 = y1;
        prevArc.x2 = x2;
        prevArc.y2 = y2;
      }
    }
  };

  // 4A. Vertical Inter-Layer Overlap + Fringe Coupling (Adjacent Layers: Poly↔M1, M1↔M2, M2↔M3, ...)
  for (const [lowLyr, highLyr, tag, capPerUm2] of METAL_STACK_ADJACENCY) {
    const lowTiles = tilesByLayer.get(lowLyr) || [];
    const highTiles = tilesByLayer.get(highLyr) || [];
    if (lowTiles.length === 0 || highTiles.length === 0) continue;
    if (lowTiles.length * highTiles.length > 600_000) continue;

    for (let i = 0; i < lowTiles.length; i++) {
      const a = lowTiles[i];
      for (let j = 0; j < highTiles.length; j++) {
        const b = highTiles[j];
        if (a.netNorm === b.netNorm) continue;
        const ox1 = Math.max(a.x1, b.x1);
        const oy1 = Math.max(a.y1, b.y1);
        const ox2 = Math.min(a.x2, b.x2);
        const oy2 = Math.min(a.y2, b.y2);
        if (ox2 <= ox1 || oy2 <= oy1) continue;
        const wUm = (ox2 - ox1) * lambdaUm;
        const hUm = (oy2 - oy1) * lambdaUm;
        const areaUm2 = wUm * hUm;
        const perimUm = 2 * (wUm + hUm);
        // Parallel-plate + sidewall fringe (open-PDK calibrated: ~0.048 fF/um^2 + ~0.036 fF/um)
        const capFf = areaUm2 * capPerUm2 + perimUm * 0.036;
        const cx = (ox1 + ox2) / 2;
        const cy = (oy1 + oy2) / 2;
        recordCoupling(
          a.netName,
          b.netName,
          a.netNorm,
          b.netNorm,
          a.isRail,
          b.isRail,
          'vertical',
          tag,
          cx,
          cy,
          cx,
          cy,
          capFf
        );
      }
    }
  }

  // 4B. Lateral Parallel Same-Layer Sidewall + Fringe Coupling (Sakurai-Tamaru calibrated, gap <= 14λ)
  const maxGapL = 14;
  const minRunL = 2;

  for (const lyr of couplingLayers) {
    const list = tilesByLayer.get(lyr) || [];
    if (list.length < 2 || list.length > 900) continue;
    const tag = LATERAL_LAYER_TAG[lyr] || `${lyr}∥${lyr}`;
    const isUpperMetal = lyr === 'metal4' || lyr === 'metal5' || lyr === 'metal6';
    const sidewallCoeff = isUpperMetal ? 0.024 : 0.015;
    const fringeCoeff = isUpperMetal ? 0.038 : 0.032;

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (a.netNorm === b.netNorm) continue;
        // Horizontal parallel overlap (separated vertically)
        const ovX1 = Math.max(a.x1, b.x1);
        const ovX2 = Math.min(a.x2, b.x2);
        const runX = ovX2 - ovX1;
        if (runX >= minRunL) {
          const gapY = a.y2 <= b.y1 ? b.y1 - a.y2 : b.y2 <= a.y1 ? a.y1 - b.y2 : 0;
          if (gapY > 0 && gapY <= maxGapL) {
            const runUm = runX * lambdaUm;
            const gapUm = Math.max(0.12, gapY * lambdaUm);
            const capFf =
              runUm * (sidewallCoeff / gapUm + fringeCoeff / Math.pow(gapUm, 0.35));
            const mx = (ovX1 + ovX2) / 2;
            const yA = a.y2 <= b.y1 ? a.y2 : a.y1;
            const yB = a.y2 <= b.y1 ? b.y1 : b.y2;
            recordCoupling(
              a.netName,
              b.netName,
              a.netNorm,
              b.netNorm,
              a.isRail,
              b.isRail,
              'lateral',
              tag,
              mx,
              yA,
              mx,
              yB,
              capFf
            );
            continue;
          }
        }
        // Vertical parallel overlap (separated horizontally)
        const ovY1 = Math.max(a.y1, b.y1);
        const ovY2 = Math.min(a.y2, b.y2);
        const runY = ovY2 - ovY1;
        if (runY >= minRunL) {
          const gapX = a.x2 <= b.x1 ? b.x1 - a.x2 : b.x2 <= a.x1 ? a.x1 - b.x2 : 0;
          if (gapX > 0 && gapX <= maxGapL) {
            const runUm = runY * lambdaUm;
            const gapUm = Math.max(0.12, gapX * lambdaUm);
            const capFf =
              runUm * (sidewallCoeff / gapUm + fringeCoeff / Math.pow(gapUm, 0.35));
            const my = (ovY1 + ovY2) / 2;
            const xA = a.x2 <= b.x1 ? a.x2 : a.x1;
            const xB = a.x2 <= b.x1 ? b.x1 : b.x2;
            recordCoupling(
              a.netName,
              b.netName,
              a.netNorm,
              b.netNorm,
              a.isRail,
              b.isRail,
              'lateral',
              tag,
              xA,
              my,
              xB,
              my,
              capFf
            );
          }
        }
      }
    }
  }

  // Convert aggregated hotspots into clean, non-overlapping visual arcs
  const rawArcs: CouplingArc[] = [];
  for (const ag of arcAgg.values()) {
    if (ag.totalCapFf < 0.03) continue;
    const severity: 'critical' | 'moderate' =
      (ag.isSensitive && ag.totalCapFf >= 0.05) || (ag.bothSignal && ag.totalCapFf >= 0.12)
        ? 'critical'
        : 'moderate';
    rawArcs.push({
      id: `cc-${rawArcs.length + 1}`,
      netA: ag.netA,
      netB: ag.netB,
      kind: ag.kind,
      layerLabel: ag.layerLabel,
      x1: ag.x1,
      y1: ag.y1,
      x2: ag.x2,
      y2: ag.y2,
      capFf: Number(ag.totalCapFf.toFixed(2)),
      severity,
    });
  }
  rawArcs.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return b.capFf - a.capFf;
  });
  const couplingArcs: CouplingArc[] = [];
  for (const arc of rawArcs) {
    if (couplingArcs.length >= 24) break;
    const mx = (arc.x1 + arc.x2) / 2;
    const my = (arc.y1 + arc.y2) / 2;
    const dup = couplingArcs.some(
      (ex) =>
        ex.netA === arc.netA &&
        ex.netB === arc.netB &&
        Math.hypot((ex.x1 + ex.x2) / 2 - mx, (ex.y1 + ex.y2) / 2 - my) < 8
    );
    if (!dup) couplingArcs.push(arc);
  }

  const couplingCaps: AggregatedCouplingCap[] = Array.from(pairCapAgg.values())
    .filter((c) => c.capFf >= 0.02)
    .map((c) => ({ ...c, capFf: Number(c.capFf.toFixed(3)) }))
    .sort((a, b) => {
      if (a.isSensitive !== b.isSensitive) return a.isSensitive ? -1 : 1;
      return b.capFf - a.capFf;
    });

  const totalCouplingCapFf = Number(
    couplingCaps.reduce((acc, c) => acc + c.capFf, 0).toFixed(2)
  );
  const criticalCouplingCapFf = Number(
    couplingCaps
      .filter((c) => c.isSensitive)
      .reduce((acc, c) => acc + c.capFf, 0)
      .toFixed(2)
  );

  // 5. Compute Analog Artistry Subscores (0-100) + Actionable Mentor Tip
  let symmetryScore = 100;
  if (matchedPairs.length > 0) {
    const avgPairScore =
      matchedPairs.reduce((acc, p) => {
        if (p.status === 'common_centroid') return acc + 100;
        if (p.status === 'aligned') return acc + Math.max(72, Math.round(96 - p.centroidDistUm * 8));
        return acc + Math.max(30, Math.round(85 - p.centroidDistUm * 9));
      }, 0) / matchedPairs.length;
    symmetryScore = Math.round(avgPairScore);
  }

  const totalEdges = protectedEdgeCount + exposedEdgeCount;
  const dummyScore = totalEdges > 0 ? Math.round((protectedEdgeCount / totalEdges) * 100) : 100;

  let balanceScore = 100;
  if (matchedPairs.length > 0) {
    const maxDelta = Math.max(...matchedPairs.map((p) => p.deltaCapFf));
    balanceScore = Math.max(35, Math.round(100 - maxDelta * 18));
  }

  const crosstalkScore = Math.max(30, Math.round(100 - criticalCouplingCapFf * 14));

  const artistryScore = Math.round(
    symmetryScore * 0.35 + dummyScore * 0.25 + balanceScore * 0.2 + crosstalkScore * 0.2
  );

  // Pick the #1 highest-leverage Mentor Tip for the designer right now!
  let mentorTipEn = 'Clean analog symmetry & low parasitic coupling — ready for BSIM4 verification!';
  let mentorTipTr = 'Simetri ve parazitik kuplaj çok temiz — BSIM4 doğrulamasına hazır!';

  const worstPair = [...matchedPairs].sort((a, b) => b.centroidDistUm - a.centroidDistUm)[0];
  const worstArc = couplingArcs.find((a) => a.severity === 'critical');

  if (worstPair && worstPair.status === 'asymmetric') {
    mentorTipEn = `Pair ${worstPair.label} centroid offset is ${worstPair.centroidDistUm.toFixed(2)} µm (est. Vos ≈ ${worstPair.estVosMv.toFixed(1)} mV). Interdigitate (ABBA / 2D Quad) or align symmetrically to cancel process gradients!`;
    mentorTipTr = `${worstPair.label} çiftinin ağırlık merkezi ${worstPair.centroidDistUm.toFixed(2)} µm kayık (tahmini Vos ≈ ${worstPair.estVosMv.toFixed(1)} mV). Süreç gradyanlarını sıfırlamak için ABBA / Common-Centroid dizin!`;
  } else if (exposedEdgeCount > 0 && dummyScore < 85) {
    mentorTipEn = `${exposedEdgeCount} outer transistor edge(s) lack Dummy Poly gates — add flanking off-state dummy fingers to prevent microloading & STI (LOD) mismatch.`;
    mentorTipTr = `${exposedEdgeCount} dış transistör kenarında Dummy Poly kapı eksik — aşındırma ve STI (LOD) kaymasını önlemek için iki yana dummy parmak ekleyin.`;
  } else if (worstArc && worstArc.capFf >= 0.2) {
    mentorTipEn = `Coupling hotspot: ${worstArc.netA} ↔ ${worstArc.netB} (${worstArc.capFf} fF on ${worstArc.layerLabel}). Increase spacing or cross orthogonally (90°) to cut crosstalk!`;
    mentorTipTr = `Kuplaj noktası: ${worstArc.netA} ↔ ${worstArc.netB} (${worstArc.layerLabel} üzerinde ${worstArc.capFf} fF). Crosstalk’ı azaltmak için aralığı açın veya 90° dik kesiştirin!`;
  } else if (worstPair && worstPair.deltaCapFf >= 0.4) {
    mentorTipEn = `Twin-net parasitic imbalance: ${worstPair.twinNetA} (${worstPair.twinCapAFf} fF) vs ${worstPair.twinNetB} (${worstPair.twinCapBFf} fF). Match wire lengths for higher CMRR!`;
    mentorTipTr = `İkiz hat parazitik dengesizliği: ${worstPair.twinNetA} (${worstPair.twinCapAFf} fF) vs ${worstPair.twinNetB} (${worstPair.twinCapBFf} fF). Daha yüksek CMRR için tel uzunluklarını eşitleyin!`;
  }

  return {
    matchedPairs,
    couplingArcs,
    couplingCaps,
    totalCouplingCapFf,
    criticalCouplingCapFf,
    edgeFindings,
    protectedEdgeCount,
    exposedEdgeCount,
    artistryScore,
    symmetryScore,
    dummyScore,
    crosstalkScore,
    balanceScore,
    mentorTipEn,
    mentorTipTr,
    sensitiveNets: Array.from(sensitiveNetSet),
  };
}
