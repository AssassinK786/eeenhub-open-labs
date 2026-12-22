import {
  DrcViolation,
  ExtractedMosfet,
  ExtractedNet,
  ExtractedPassive,
  ExtractionResult,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  PassiveTerminalAnchor,
  Rect,
  ShortedLabelIssue,
  SplitNetIssue,
  TechFile,
} from '../types/vlsi';
import { getLayerDefSafe, getLayerDisplayName, LAYER_ORDER } from '../data/defaultTech';
import { getPdkPassiveCatalog } from '../data/pdkDeviceCatalog';
import { isSupplyRailName } from './quickSim';

const CORE_CONDUCTING_LAYER_SET = new Set<string>([
  'nwell',
  'ndiff',
  'pdiff',
  'ntap',
  'ptap',
  'poly',
  'contact',
  'metal1',
  'via1',
  'metal2',
  'via2',
  'metal3',
  'via3',
  'metal4',
  'via4',
  'metal5',
  'via5',
  'metal6',
]);

/**
 * Lightweight zero-string-allocation 2D spatial hash grid for O(1) amortized
 * rectangle/point queries across multi-ten-thousand polygon tape-out layouts.
 */
class SpatialRectGrid<T extends Rect> {
  private readonly items: T[];
  private readonly originX: number;
  private readonly originY: number;
  private readonly cellSize: number;
  private readonly buckets = new Map<number, number[]>();
  private readonly globals: number[] = [];
  private readonly stamps: Int32Array;
  private stampSeq = 0;

  constructor(items: T[], customCellSize?: number) {
    this.items = items;
    this.stamps = new Int32Array(items.length);
    if (items.length === 0) {
      this.originX = 0;
      this.originY = 0;
      this.cellSize = 32;
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < items.length; i++) {
      const r = items[i];
      if (r.x1 < minX) minX = r.x1;
      if (r.y1 < minY) minY = r.y1;
      if (r.x2 > maxX) maxX = r.x2;
      if (r.y2 > maxY) maxY = r.y2;
    }
    this.originX = minX;
    this.originY = minY;
    const span = Math.max(32, maxX - minX, maxY - minY);
    const divs = Math.min(256, Math.max(32, Math.round(Math.sqrt(items.length) * 1.5)));
    this.cellSize = Math.max(8, customCellSize ?? Math.round(span / divs));

    for (let i = 0; i < items.length; i++) {
      const r = items[i];
      const bx1 = Math.floor((r.x1 - this.originX) / this.cellSize);
      const bx2 = Math.floor((r.x2 - this.originX) / this.cellSize);
      const by1 = Math.floor((r.y1 - this.originY) / this.cellSize);
      const by2 = Math.floor((r.y2 - this.originY) / this.cellSize);
      if ((bx2 - bx1 + 1) * (by2 - by1 + 1) > 256) {
        this.globals.push(i);
        continue;
      }
      for (let bx = bx1; bx <= bx2; bx++) {
        const rowBase = (bx + 65536) * 131072;
        for (let by = by1; by <= by2; by++) {
          const k = rowBase + (by + 65536);
          let list = this.buckets.get(k);
          if (!list) {
            list = [];
            this.buckets.set(k, list);
          }
          list.push(i);
        }
      }
    }
  }

  queryIndices(r: Rect, pad = 0): number[] {
    if (this.items.length === 0) return [];
    let seq = ++this.stampSeq;
    if (seq >= 0x7fffffff) {
      this.stamps.fill(0);
      this.stampSeq = 1;
      seq = 1;
    }
    const out: number[] = [];
    const stamps = this.stamps;
    const globals = this.globals;
    for (let i = 0; i < globals.length; i++) {
      const id = globals[i];
      if (stamps[id] !== seq) {
        stamps[id] = seq;
        out.push(id);
      }
    }
    const bx1 = Math.floor((r.x1 - pad - this.originX) / this.cellSize);
    const bx2 = Math.floor((r.x2 + pad - this.originX) / this.cellSize);
    const by1 = Math.floor((r.y1 - pad - this.originY) / this.cellSize);
    const by2 = Math.floor((r.y2 + pad - this.originY) / this.cellSize);
    // Guard against huge query boxes spanning tens of thousands of empty cells
    if ((bx2 - bx1 + 1) * (by2 - by1 + 1) > 2048) {
      for (let i = 0; i < this.items.length; i++) {
        if (stamps[i] !== seq) {
          stamps[i] = seq;
          out.push(i);
        }
      }
      return out;
    }
    for (let bx = bx1; bx <= bx2; bx++) {
      const rowBase = (bx + 65536) * 131072;
      for (let by = by1; by <= by2; by++) {
        const list = this.buckets.get(rowBase + (by + 65536));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const id = list[i];
          if (stamps[id] !== seq) {
            stamps[id] = seq;
            out.push(id);
          }
        }
      }
    }
    return out;
  }

  hasMatch(r: Rect, pred: (item: T, idx: number) => boolean, pad = 0): boolean {
    const cands = this.queryIndices(r, pad);
    for (let i = 0; i < cands.length; i++) {
      const idx = cands[i];
      if (pred(this.items[idx], idx)) return true;
    }
    return false;
  }

  findMatch(r: Rect, pred: (item: T, idx: number) => boolean, pad = 0): T | undefined {
    const cands = this.queryIndices(r, pad);
    for (let i = 0; i < cands.length; i++) {
      const idx = cands[i];
      const item = this.items[idx];
      if (pred(item, idx)) return item;
    }
    return undefined;
  }
}

/** Resolves explicit per-transistor PDK model tag (on active ndiff/pdiff, safe for shared-poly CMOS gates!) > HV thick-oxide mask > active PDK default MOSFET model */
function resolveMosfetModelName(
  type: 'nmos' | 'pmos',
  channelBbox: Rect,
  hvOxBoxes: LayoutBox[],
  tech: TechFile,
  taggedActiveBoxes?: LayoutBox[]
): string {
  if (taggedActiveBoxes && taggedActiveBoxes.length > 0) {
    const targetDiffLayer = type === 'pmos' ? 'pdiff' : 'ndiff';
    // Priority 1: polarity-specific active diffusion box (never collides across shared vertical poly!)
    const diffTagged = taggedActiveBoxes.find(
      (ab) =>
        ab.layer === targetDiffLayer &&
        ab.pdkModelName &&
        Math.min(channelBbox.x2, ab.x2) > Math.max(channelBbox.x1, ab.x1) &&
        Math.min(channelBbox.y2, ab.y2) > Math.max(channelBbox.y1, ab.y1)
    );
    if (diffTagged?.pdkModelName) return diffTagged.pdkModelName;
    // Priority 2: legacy poly-tagged box (only if it matches polarity or no diff tag exists)
    const polyTagged = taggedActiveBoxes.find(
      (pb) =>
        pb.layer === 'poly' &&
        pb.pdkModelName &&
        Math.min(channelBbox.x2, pb.x2) > Math.max(channelBbox.x1, pb.x1) &&
        Math.min(channelBbox.y2, pb.y2) > Math.max(channelBbox.y1, pb.y1)
    );
    if (polyTagged?.pdkModelName) return polyTagged.pdkModelName;
  }
  const base = type === 'nmos' ? tech.models.nmos.modelName : tech.models.pmos.modelName;
  if (hvOxBoxes.length === 0) return base;
  const isHv = hvOxBoxes.some(
    (hv) =>
      Math.min(channelBbox.x2, hv.x2) > Math.max(channelBbox.x1, hv.x1) &&
      Math.min(channelBbox.y2, hv.y2) > Math.max(channelBbox.y1, hv.y1)
  );
  if (!isHv) return base;
  const tid = (tech.id || '').toLowerCase();
  if (tid.includes('sky130')) return type === 'nmos' ? 'nfet_g5v0d10v5' : 'pfet_g5v0d10v5';
  if (tid.includes('gf180')) return type === 'nmos' ? 'nfet_06v0' : 'pfet_06v0';
  if (tid.includes('ihp') || tid.includes('sg13')) return type === 'nmos' ? 'sg13_hv_nmos' : 'sg13_hv_pmos';
  return `${base}_HV`;
}

function canonicalPinKey(label: string): string {
  const clean = label.trim().replace(/\s+/g, '_');
  if (isGroundName(clean)) return 'GND';
  return clean.toUpperCase();
}

function buildShortedLabelIssues<R>(
  sortedRoots: R[],
  rootLabelPoints: Map<R, Array<{ label: string; x: number; y: number }>>,
  rootToNetName: Map<R, string>,
  rootBbox: Map<R, Rect>,
  toNetId: (r: R) => string
): ShortedLabelIssue[] {
  const issues: ShortedLabelIssue[] = [];
  for (const r of sortedRoots) {
    const pts = rootLabelPoints.get(r);
    if (!pts || pts.length < 2) continue;

    // Only compare top-level/primary port labels (ignore hierarchical internal pins like "U1:IN")
    const primaryPts = pts.filter((p) => !p.label.includes(':'));
    if (primaryPts.length < 2) continue;

    const byKey = new Map<string, { label: string; x: number; y: number }>();
    for (const p of primaryPts) {
      const key = canonicalPinKey(p.label);
      if (!byKey.has(key)) {
        byKey.set(key, p);
      }
    }
    if (byKey.size < 2) continue;

    const distinctPts = Array.from(byKey.values());
    const distinctLabels = distinctPts.map((p) => p.label);
    const hasVdd = distinctLabels.some(isSupplyName);
    const hasGnd = distinctLabels.some(isGroundName);

    let x1 = Infinity,
      y1 = Infinity,
      x2 = -Infinity,
      y2 = -Infinity;
    for (const p of distinctPts) {
      if (p.x < x1) x1 = p.x;
      if (p.y < y1) y1 = p.y;
      if (p.x > x2) x2 = p.x;
      if (p.y > y2) y2 = p.y;
    }
    const rb = rootBbox.get(r);
    const pad = 1.5;
    const bbox: Rect = Number.isFinite(x1)
      ? { x1: x1 - pad, y1: y1 - pad, x2: x2 + pad, y2: y2 + pad }
      : rb ?? { x1: 0, y1: 0, x2: 4, y2: 4 };

    issues.push({
      netId: toNetId(r),
      netName: rootToNetName.get(r) ?? distinctLabels[0],
      labels: distinctLabels,
      isPowerShort: hasVdd && hasGnd,
      bbox,
      labelPoints: distinctPts,
    });
  }
  return issues;
}

function buildShortedLabelDrcErrors(
  shortedLabels: ShortedLabelIssue[],
  lang: Language
): DrcViolation[] {
  return shortedLabels.map((sh, idx) => {
    const pairStr = sh.labels.join(' ↔ ');
    const listStr = sh.labels.join(', ');
    if (sh.isPowerShort) {
      const vddLbl = sh.labels.find(isSupplyName) ?? 'VDD';
      const gndLbl = sh.labels.find(isGroundName) ?? 'GND';
      return {
        id: `drc-short-pwr-${idx + 1}`,
        ruleCode: 'SHORT.VDD_GND',
        severity: 'error',
        title:
          lang === 'en' ? 'VDD / GND Short Circuit!' : 'VDD ve GND Kısa Devre!',
        message:
          lang === 'en'
            ? `Both supply (${vddLbl}) and ground (${gndLbl}) labels are shorted on the same electrical node (${listStr}).`
            : `Aynı iletken düğüm üzerinde hem besleme (${vddLbl}) hem toprak (${gndLbl}) etiketi kısa devre olmuş (${listStr}).`,
        bbox: sh.bbox,
      };
    }
    return {
      id: `drc-short-lbl-${idx + 1}`,
      ruleCode: 'SHORT.LABEL',
      severity: 'error',
      title:
        lang === 'en'
          ? `Shorted Pin Labels (${pairStr})`
          : `Kısa Devre Pin Etiketleri (${pairStr})`,
      message:
        lang === 'en'
          ? `Distinct pin/port labels (${listStr}) are placed on the same physically connected conductor ("${sh.netName}"). Remove/rename the conflicting label or cut the metal between them.`
          : `Farklı pin/port etiketleri (${listStr}) fiziksel olarak birleşik aynı iletken düğümde ("${sh.netName}") kısa devre olmuş. Çakışan etiketi silin/yeniden adlandırın ya da aradaki metal yolu kesin.`,
      bbox: sh.bbox,
    };
  });
}

function buildSplitNetDrcWarnings(
  splitNets: SplitNetIssue[],
  lang: Language
): DrcViolation[] {
  return splitNets.map((sn, idx) => {
    const islandNames = sn.islands.map((i) => i.netName).join(', ');
    const targetBbox = sn.islands[1]?.bbox ?? sn.islands[0].bbox;
    return {
      id: `drc-split-net-${idx + 1}`,
      ruleCode: 'SPLIT-NET',
      severity: 'warning',
      title:
        lang === 'en'
          ? `Split (Open) Net "${sn.label}" (${sn.islands.length} disconnected islands)`
          : `Bölünmüş (Kopuk) Düğüm "${sn.label}" (${sn.islands.length} ayrı ada)`,
      message:
        lang === 'en'
          ? `Label "${sn.label}" is placed on ${sn.islands.length} physically unconnected conductor islands (${islandNames}). Route metal/via between them to merge electrically, or assign distinct port names (e.g. ${sn.label}_1, ${sn.label}_2…).`
          : `"${sn.label}" etiketi fiziksel olarak birbirine değmeyen ${sn.islands.length} ayrı iletken adada bulunuyor (${islandNames}). Elektriksel olarak birleştirmek için metal/via yolu çizin ya da her porta farklı ad verin (örn. ${sn.label}_1, ${sn.label}_2…).`,
      bbox: targetBbox,
    };
  });
}

/**
 * Substrate & Guard-Ring Soft-Connect DRC / ERC Checks:
 * Catches real-silicon catastrophic tape-out bugs that classic RC post-layout
 * extractors often miss because they omit global P-Substrate conductivity:
 *  1. TAP.NTAP_OUTSIDE_NWELL — N-Tap (n+ well tie) placed outside an N-Well
 *  2. TAP.PTAP_INSIDE_NWELL  — P-Tap (p+ substrate tie) placed inside an N-Well
 *  3. SUBSTRATE.VDD_GND_SHORT — Global P-Substrate P-Tap wired to VDD (ohmic wafer short to GND!)
 *  4. SUBSTRATE.SOFT_SHORT    — Global P-Substrate P-Tap wired to an active non-ground signal while GND taps exist
 *  5. WELL.NTAP_TIED_TO_GND   — Contacted N-Tap / N-Well guard ring wired to GND (forward-biased well diode & latch-up!)
 */
function buildSubstrateTapDrcErrors(
  boxes: LayoutBox[],
  nets: ExtractedNet[],
  lang: Language
): DrcViolation[] {
  const ntapBoxes: LayoutBox[] = [];
  const ptapBoxes: LayoutBox[] = [];
  const nwellBoxes: LayoutBox[] = [];
  const dnwellBoxes: LayoutBox[] = [];
  const contactBoxes: LayoutBox[] = [];

  for (const b of boxes) {
    if (b.layer === 'ntap') ntapBoxes.push(b);
    else if (b.layer === 'ptap') ptapBoxes.push(b);
    else if (b.layer === 'nwell') nwellBoxes.push(b);
    else if (b.layer === 'dnwell') dnwellBoxes.push(b);
    else if (b.layer === 'contact') contactBoxes.push(b);
  }

  if (ntapBoxes.length === 0 && ptapBoxes.length === 0) return [];

  const overlapsStrict = (a: Rect, b: Rect) =>
    Math.min(a.x2, b.x2) > Math.max(a.x1, b.x1) &&
    Math.min(a.y2, b.y2) > Math.max(a.y1, b.y1);

  const nwellGrid = new SpatialRectGrid(nwellBoxes);
  const dnwellGrid = new SpatialRectGrid(dnwellBoxes);
  const contactGrid = new SpatialRectGrid(contactBoxes);

  const pointInAnyNwell = (x: number, y: number) =>
    nwellGrid.hasMatch(
      { x1: x, y1: y, x2: x, y2: y },
      (r) => x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2
    );

  const isCoveredByNwell = (tb: Rect): boolean => {
    if (nwellBoxes.length === 0) return false;
    const epsX = Math.min(0.25, (tb.x2 - tb.x1) * 0.1);
    const epsY = Math.min(0.25, (tb.y2 - tb.y1) * 0.1);
    const cx = (tb.x1 + tb.x2) / 2;
    const cy = (tb.y1 + tb.y2) / 2;
    return (
      pointInAnyNwell(cx, cy) &&
      pointInAnyNwell(tb.x1 + epsX, tb.y1 + epsY) &&
      pointInAnyNwell(tb.x2 - epsX, tb.y1 + epsY) &&
      pointInAnyNwell(tb.x1 + epsX, tb.y2 - epsY) &&
      pointInAnyNwell(tb.x2 - epsX, tb.y2 - epsY)
    );
  };

  const violations: DrcViolation[] = [];
  let seq = 1;

  // 1. Geometric Polarity Check: N-Tap MUST be enclosed inside an N-Well
  let ntapOutCount = 0;
  for (const tb of ntapBoxes) {
    if (!isCoveredByNwell(tb)) {
      if (ntapOutCount < 20) {
        violations.push({
          id: `drc-tap-nw-${seq++}`,
          ruleCode: 'TAP.NTAP_OUTSIDE_NWELL',
          severity: 'error',
          title:
            lang === 'en'
              ? 'N-Tap Placed Outside N-Well!'
              : 'N-Tap, N-Well Dışına Yerleştirilmiş!',
          message:
            lang === 'en'
              ? 'N-Tap (n+ well contact) must lie inside an N-Well. Outside N-Well it forms a parasitic n+/P-Sub diode instead of biasing a well. Enclose it with N-Well or replace with P-Tap for a substrate tie.'
              : 'N-Tap (n+ kuyu kontağı) mutlaka bir N-Well içinde olmalıdır. N-Well dışında parazitik n+/P-Sub diyodu oluşturur ve kuyuyu bağlamaz. N-Well ile kuşatın veya substrat bağlantısı için P-Tap kullanın.',
          bbox: { x1: tb.x1, y1: tb.y1, x2: tb.x2, y2: tb.y2 },
        });
      }
      ntapOutCount++;
    }
  }

  // 2. Geometric Polarity Check: P-Tap MUST lie outside N-Well (never inside an N-Well!)
  let ptapInCount = 0;
  for (const tb of ptapBoxes) {
    const insideNw = nwellGrid.hasMatch(tb, (nw) => overlapsStrict(tb, nw));
    if (insideNw) {
      if (ptapInCount < 20) {
        violations.push({
          id: `drc-tap-pw-${seq++}`,
          ruleCode: 'TAP.PTAP_INSIDE_NWELL',
          severity: 'error',
          title:
            lang === 'en'
              ? 'P-Tap Placed Inside N-Well (Wrong Polarity!)'
              : 'P-Tap, N-Well İçine Yerleştirilmiş (Yanlış Polarite!)',
          message:
            lang === 'en'
              ? 'P-Tap (p+ substrate contact) cannot be placed inside an N-Well — it forms a p+/N-Well diode instead of an ohmic well contact and risks latch-up or VDD–GND short. Use N-Tap inside N-Well, or move P-Tap to P-Substrate.'
              : 'P-Tap (p+ substrat kontağı) N-Well içine konulamaz — omik kuyu kontağı yerine p+/N-Well diyodu oluşturur ve latch-up / VDD–GND kısa devresi riski yaratır. N-Well içinde N-Tap kullanın veya P-Tap’i P-Substrat’a taşıyın.',
          bbox: { x1: tb.x1, y1: tb.y1, x2: tb.x2, y2: tb.y2 },
        });
      }
      ptapInCount++;
    }
  }

  // Build fast spatially-indexed tap-tile lookup tables from extracted nets
  const ptapTiles: Array<{ net: ExtractedNet; x1: number; y1: number; x2: number; y2: number }> = [];
  const ntapTiles: Array<{ net: ExtractedNet; x1: number; y1: number; x2: number; y2: number }> = [];
  for (const net of nets) {
    for (const t of net.tiles) {
      if (t.layer === 'ptap') ptapTiles.push({ net, x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2 });
      else if (t.layer === 'ntap') ntapTiles.push({ net, x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2 });
    }
  }
  const ptapTileGrid = new SpatialRectGrid(ptapTiles);
  const ntapTileGrid = new SpatialRectGrid(ntapTiles);

  const baseToken = (raw: string) => raw.split(':').pop()!.split('#')[0].trim();
  const isGroundLike = (net: ExtractedNet) =>
    net.isGround ||
    isGroundName(baseToken(net.name)) ||
    (net.originalLabel ? isGroundName(baseToken(net.originalLabel)) : false);
  const isSupplyLike = (net: ExtractedNet) =>
    net.isSupply ||
    isSupplyName(baseToken(net.name)) ||
    (net.originalLabel ? isSupplyName(baseToken(net.originalLabel)) : false);
  const isPlaceholderTapName = (net: ExtractedNet) =>
    /^(SUB_RING|SUB_TAP|NWELL_RING|NW_TAP|PTAP|NTAP|SRC|SOURCE|BULK|SUB)(_\d+)?$/i.test(
      baseToken(net.name)
    );

  const findTapNet = (
    tb: Rect,
    tileGrid: SpatialRectGrid<{ net: ExtractedNet; x1: number; y1: number; x2: number; y2: number }>
  ): ExtractedNet | null => {
    const hit = tileGrid.findMatch(tb, (t) => overlapsStrict(tb, t));
    return hit ? hit.net : null;
  };

  const mergeBbox = (a: Rect | undefined, b: Rect): Rect =>
    a
      ? {
          x1: Math.min(a.x1, b.x1),
          y1: Math.min(a.y1, b.y1),
          x2: Math.max(a.x2, b.x2),
          y2: Math.max(a.y2, b.y2),
        }
      : { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 };

  // 3 & 4. Global P-Substrate Soft-Connect Check (ignores isolated Triple-Well DNW P-Wells!)
  const globalPtapByNet = new Map<string, { net: ExtractedNet; bbox: Rect }>();
  let globalGroundTapNet: ExtractedNet | null = null;

  for (const tb of ptapBoxes) {
    if (nwellGrid.hasMatch(tb, (nw) => overlapsStrict(tb, nw))) continue;
    // Skip isolated P-Well inside Triple-Well Deep N-Well (electrically isolated from global wafer substrate!)
    if (dnwellGrid.hasMatch(tb, (dw) => overlapsStrict(tb, dw))) continue;
    const isContacted = contactGrid.hasMatch(tb, (c) => overlapsStrict(c, tb));
    if (!isContacted) continue;
    const net = findTapNet(tb, ptapTileGrid);
    if (!net) continue;

    if (isGroundLike(net)) {
      if (!globalGroundTapNet) globalGroundTapNet = net;
    }
    const existing = globalPtapByNet.get(net.id);
    globalPtapByNet.set(net.id, { net, bbox: mergeBbox(existing?.bbox, tb) });
  }

  for (const { net, bbox } of globalPtapByNet.values()) {
    if (isSupplyLike(net)) {
      violations.push({
        id: `drc-sub-vdd-short-${seq++}`,
        ruleCode: 'SUBSTRATE.VDD_GND_SHORT',
        severity: 'error',
        title:
          lang === 'en'
            ? `VDD–GND Short via P-Substrate (Wrong Guard-Ring Tap on "${net.name}")!`
            : `P-Substrat Üzerinden VDD–GND Kısa Devresi ("${net.name}" Hattında Yanlış P-Tap)!`,
        message:
          lang === 'en'
            ? `Contacted P-Tap on "${net.name}" connects the supply directly to the conductive P-Substrate wafer, creating a catastrophic low-ohm short to GND across the chip! Classic post-layout RC SPICE can miss this while the fabricated silicon comes back dead-shorted. Use N-Tap inside an N-Well for VDD guard rings, or tie P-Tap to GND.`
            : `"${net.name}" hattındaki kontaklı P-Tap, beslemeyi ortak iletken P-Substrat’a doğrudan bağlayarak tüm çip gövdesi üzerinden GND’ye ölümcül düşük ohmlu kısa devre oluşturuyor! Klasik post-layout RC SPICE bunu kaçırabilir ama çip fabrikadan VDD–GND kısa devre gelir. VDD koruma halkası için N-Well içinde N-Tap kullanın veya bu P-Tap’i GND’ye bağlayın.`,
        bbox,
      });
    } else if (
      globalGroundTapNet &&
      !isGroundLike(net) &&
      !isPlaceholderTapName(net) &&
      !net.name.includes(':') &&
      (net.connectedTerminals.length > 0 || net.isLabeled)
    ) {
      violations.push({
        id: `drc-sub-soft-short-${seq++}`,
        ruleCode: 'SUBSTRATE.SOFT_SHORT',
        severity: 'error',
        title:
          lang === 'en'
            ? `Substrate Soft-Connect Short ("${net.name}" ↔ GND via P-Tap)!`
            : `P-Substrat Soft-Connect Kısa Devresi ("${net.name}" ↔ GND)!`,
        message:
          lang === 'en'
            ? `Contacted P-Tap on "${net.name}" shares the common conductive P-Substrate with Ground ("${globalGroundTapNet.name}"), shorting "${net.name}" to GND through the silicon wafer (which classic RC post-layout SPICE can miss). Tie P-Taps only to GND, or isolate with a Deep N-Well.`
            : `"${net.name}" hattındaki kontaklı P-Tap, ortak iletken P-Substrat’ı Toprak ("${globalGroundTapNet.name}") ile paylaşıyor ve silisyum gövde üzerinden "${net.name}" düğümünü GND’ye kısa devre ediyor (klasik RC post-layout SPICE bunu kaçırabilir). P-Tap’leri yalnızca GND’ye bağlayın veya Deep N-Well ile izole edin.`,
        bbox,
      });
    }
  }

  // 5. N-Well / N-Tap Wrong-Bias Check: Contacted N-Tap wired to GND -> Forward-Biased Well Diode & Latch-Up Short!
  const gndNtapByNet = new Map<string, { net: ExtractedNet; bbox: Rect }>();
  for (const tb of ntapBoxes) {
    const isContacted = contactGrid.hasMatch(tb, (c) => overlapsStrict(c, tb));
    if (!isContacted) continue;
    const net = findTapNet(tb, ntapTileGrid);
    if (!net || !isGroundLike(net)) continue;
    const existing = gndNtapByNet.get(net.id);
    gndNtapByNet.set(net.id, { net, bbox: mergeBbox(existing?.bbox, tb) });
  }

  for (const { net, bbox } of gndNtapByNet.values()) {
    violations.push({
      id: `drc-well-gnd-short-${seq++}`,
      ruleCode: 'WELL.NTAP_TIED_TO_GND',
      severity: 'error',
      title:
        lang === 'en'
          ? `N-Well Tap Tied to GND ("${net.name}") — Forward-Biased Well / Latch-Up Short!`
          : `N-Well Tap GND’ye Bağlı ("${net.name}") — İleri Yönlü Kuyu Diyodu / Latch-Up Kısa Devresi!`,
      message:
        lang === 'en'
          ? `Contacted N-Tap / N-Well guard ring on "${net.name}" is wired to Ground instead of VDD. In CMOS silicon, tying an N-Well to GND forward-biases PMOS p+/N-Well junctions, triggering destructive latch-up and a VDD–GND short! Use P-Tap (outside N-Well) for GND guard rings, or tie this N-Tap to VDD.`
          : `"${net.name}" hattındaki kontaklı N-Tap / N-Well koruma halkası VDD yerine Toprak (GND) hattına bağlanmış! Gerçek CMOS silisyumda N-Kuyu’yu GND’ye bağlamak PMOS p+/N-Well jonksiyonlarını ileri yönde kutuplayarak yıkıcı latch-up ve VDD–GND kısa devresine yol açar. GND koruma halkası için N-Well dışında P-Tap kullanın veya bu N-Tap’i VDD’ye bağlayın.`,
      bbox,
    });
  }

  return violations;
}

function formatSpicePassiveValue(kind: 'res' | 'cap', valueSi: number): string {
  if (!Number.isFinite(valueSi) || valueSi <= 0) return kind === 'res' ? '1k' : '50f';
  if (kind === 'res') {
    if (valueSi >= 1e6) return `${Number((valueSi / 1e6).toFixed(2))}meg`;
    if (valueSi >= 1e3) return `${Number((valueSi / 1e3).toFixed(2))}k`;
    return `${Math.max(1, Math.round(valueSi))}`;
  }
  const ff = valueSi * 1e15;
  if (ff >= 1e6) return `${Number((ff / 1e6).toFixed(2))}n`;
  if (ff >= 1e3) return `${Number((ff / 1e3).toFixed(2))}p`;
  return `${Number(ff.toFixed(2))}f`;
}

/**
 * Extracts physical on-chip passive devices directly from layout geometry & live extracted nets:
 *   1. Serpentine / strip Poly Resistors (`isResistorBody: true` connected components)
 *   2. MIM Parallel-Plate Capacitors (PCell-tagged OR hand-drawn enclosed M3-M4 / M2-M3 plates with no via)
 *   3. MOM Interdigitated Finger Capacitors (PCell-tagged metal finger clusters)
 * Resolves exact live terminal nets from Union-Find `nets` (so wiring passives to any node updates live!).
 */
function extractLayoutPassives(
  boxes: LayoutBox[],
  nets: ExtractedNet[],
  tech: TechFile
): ExtractedPassive[] {
  const passives: ExtractedPassive[] = [];
  if (boxes.length === 0) return passives;

  // Build spatially-indexed layer tile lookup for O(1) net resolution (carrying netId too!)
  type IndexedNetTile = { x1: number; y1: number; x2: number; y2: number; netName: string; netId: string };
  const tilesByLayer = new Map<LayerId, IndexedNetTile[]>();
  for (const net of nets) {
    for (const t of net.tiles) {
      let arr = tilesByLayer.get(t.layer);
      if (!arr) {
        arr = [];
        tilesByLayer.set(t.layer, arr);
      }
      arr.push({ x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2, netName: net.name, netId: net.id });
    }
  }
  const tileGridByLayer = new Map<LayerId, SpatialRectGrid<IndexedNetTile>>();
  const getTileGrid = (lyr: LayerId): { list: IndexedNetTile[]; grid: SpatialRectGrid<IndexedNetTile> } | null => {
    const list = tilesByLayer.get(lyr);
    if (!list || list.length === 0) return null;
    let grid = tileGridByLayer.get(lyr);
    if (!grid) {
      grid = new SpatialRectGrid(list);
      tileGridByLayer.set(lyr, grid);
    }
    return { list, grid };
  };

  const boxesByLayer = new Map<LayerId, LayoutBox[]>();
  for (const b of boxes) {
    let arr = boxesByLayer.get(b.layer);
    if (!arr) {
      arr = [];
      boxesByLayer.set(b.layer, arr);
    }
    arr.push(b);
  }
  const boxGridByLayer = new Map<LayerId, SpatialRectGrid<LayoutBox>>();
  const getBoxGrid = (lyr: LayerId): { list: LayoutBox[]; grid: SpatialRectGrid<LayoutBox> } | null => {
    const list = boxesByLayer.get(lyr);
    if (!list || list.length === 0) return null;
    let grid = boxGridByLayer.get(lyr);
    if (!grid) {
      grid = new SpatialRectGrid(list);
      boxGridByLayer.set(lyr, grid);
    }
    return { list, grid };
  };

  const rectsTouchOrOverlap = (a: Rect, b: Rect, pad = 0): boolean =>
    a.x1 - pad <= b.x2 &&
    a.x2 + pad >= b.x1 &&
    a.y1 - pad <= b.y2 &&
    a.y2 + pad >= b.y1;

  const rectsStrictOverlap = (a: Rect, b: Rect): boolean =>
    Math.min(a.x2, b.x2) > Math.max(a.x1, b.x1) &&
    Math.min(a.y2, b.y2) > Math.max(a.y1, b.y1);

  const findTileHitsForRect = (
    r: Rect,
    layers: LayerId[],
    allowEdgeTouch = false
  ): Array<{ netName: string; netId: string; x1: number; y1: number; x2: number; y2: number; layer: LayerId }> => {
    const hits: Array<{ netName: string; netId: string; x1: number; y1: number; x2: number; y2: number; layer: LayerId }> = [];
    for (const lyr of layers) {
      const entry = getTileGrid(lyr);
      if (!entry) continue;
      const { list, grid } = entry;
      const cands = grid.queryIndices(r, 0);
      for (let i = 0; i < cands.length; i++) {
        const t = list[cands[i]];
        const hit = allowEdgeTouch
          ? rectsTouchOrOverlap(r, t, 0) &&
            (Math.min(r.x2, t.x2) - Math.max(r.x1, t.x1) > 0 ||
              Math.min(r.y2, t.y2) - Math.max(r.y1, t.y1) > 0)
          : rectsStrictOverlap(r, t);
        if (hit) {
          hits.push({ ...t, layer: lyr });
        }
      }
    }
    return hits;
  };

  const findNetInfoTouchingRect = (
    r: Rect,
    layers: LayerId[],
    allowEdgeTouch = false
  ): Array<{ netName: string; netId: string }> => {
    const found: Array<{ netName: string; netId: string }> = [];
    const seen = new Set<string>();
    for (const h of findTileHitsForRect(r, layers, allowEdgeTouch)) {
      if (!seen.has(h.netId)) {
        seen.add(h.netId);
        found.push({ netName: h.netName, netId: h.netId });
      }
    }
    return found;
  };

  const contactBoxes = boxesByLayer.get('contact') ?? [];
  const contactGrid = new SpatialRectGrid(contactBoxes);

  const usedIds = new Set<string>();
  const allocPassiveId = (kind: 'res' | 'cap', groupName?: string, boxId?: string): string => {
    const prefix = kind === 'res' ? 'R' : 'C';
    // Preserve explicit schematic/showcase designator if present (e.g. "R1 [sky130...]" -> "R1", "op-rz-..." -> "RZ")
    if (groupName) {
      const tok = groupName.trim().split(/[\s([:]+/)[0].toUpperCase();
      if (new RegExp(`^${prefix}[A-Z0-9_]{1,8}$`).test(tok) && !usedIds.has(tok)) {
        usedIds.add(tok);
        return tok;
      }
    }
    if (boxId) {
      if (kind === 'res' && boxId.startsWith('op-rz-') && !usedIds.has('RZ')) {
        usedIds.add('RZ');
        return 'RZ';
      }
      if (kind === 'cap' && boxId.startsWith('op-cc-') && !usedIds.has('CC')) {
        usedIds.add('CC');
        return 'CC';
      }
    }
    let idx = 1;
    while (usedIds.has(`${prefix}${idx}`)) idx++;
    const id = `${prefix}${idx}`;
    usedIds.add(id);
    return id;
  };

  const computeBbox = (list: Rect[]): Rect => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const b of list) {
      if (b.x1 < x1) x1 = b.x1;
      if (b.y1 < y1) y1 = b.y1;
      if (b.x2 > x2) x2 = b.x2;
      if (b.y2 > y2) y2 = b.y2;
    }
    return { x1, y1, x2, y2 };
  };

  // --------------------------------------------------------------------------
  // 1. POLY RESISTORS (connected clusters of `isResistorBody: true` poly boxes)
  // --------------------------------------------------------------------------
  const resBoxes = boxes.filter((b) => b.layer === 'poly' && b.isResistorBody);
  if (resBoxes.length > 0) {
    const visited = new Uint8Array(resBoxes.length);
    for (let i = 0; i < resBoxes.length; i++) {
      if (visited[i]) continue;
      const cluster: LayoutBox[] = [];
      const queue = [i];
      visited[i] = 1;
      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cb = resBoxes[cur];
        cluster.push(cb);
        for (let j = 0; j < resBoxes.length; j++) {
          if (visited[j]) continue;
          const nb = resBoxes[j];
          // Same groupId (if both grouped) or touching/overlapping poly strips
          if (cb.groupId && nb.groupId && cb.groupId !== nb.groupId) continue;
          if (rectsTouchOrOverlap(cb, nb, 0)) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }

      // Find physical terminal pads touching conductive poly pads / contacts at the two ends of the resistor
      const rawPadHits: Array<{ x1: number; y1: number; x2: number; y2: number; netName: string; netId: string; layer: LayerId }> = [];
      for (const rb of cluster) {
        const hits = findTileHitsForRect(rb, ['poly', 'contact'], true);
        for (const h of hits) rawPadHits.push(h);
      }

      // Group touching/overlapping pad tiles into distinct physical terminal end pads
      // (so even if both ends of a resistor are wired to the same net, we retain both physical anchors!)
      const padVisited = new Uint8Array(rawPadHits.length);
      const termPads: Array<{ netName: string; netId: string; anchor: PassiveTerminalAnchor }> = [];
      for (let pi = 0; pi < rawPadHits.length; pi++) {
        if (padVisited[pi]) continue;
        const pCluster: typeof rawPadHits = [];
        const pQueue = [pi];
        padVisited[pi] = 1;
        while (pQueue.length > 0) {
          const curP = pQueue.pop()!;
          const curHit = rawPadHits[curP];
          pCluster.push(curHit);
          for (let pj = 0; pj < rawPadHits.length; pj++) {
            if (padVisited[pj]) continue;
            if (rectsTouchOrOverlap(curHit, rawPadHits[pj], 1)) {
              padVisited[pj] = 1;
              pQueue.push(pj);
            }
          }
        }
        const padBbox = computeBbox(pCluster);
        // Prefer the center of an actual contact cut inside this pad (sits right on the Metal1 terminal pad!)
        const contHit = contactGrid.findMatch(padBbox, (cb) => rectsTouchOrOverlap(cb, padBbox, 1), 1);
        const ax = contHit ? Math.round((contHit.x1 + contHit.x2) / 2) : Math.round((padBbox.x1 + padBbox.x2) / 2);
        const ay = contHit ? Math.round((contHit.y1 + contHit.y2) / 2) : Math.round((padBbox.y1 + padBbox.y2) / 2);
        termPads.push({
          netName: pCluster[0].netName,
          netId: pCluster[0].netId,
          anchor: {
            x: ax,
            y: ay,
            layer: contHit ? 'metal1' : 'poly',
            netId: pCluster[0].netId,
          },
        });
      }

      // Deterministic terminal order: lower-left first (matches R_IN), upper-right second (matches R_OUT)
      termPads.sort((a, b) => (a.anchor.x !== b.anchor.x ? a.anchor.x - b.anchor.x : a.anchor.y - b.anchor.y));

      const meta = cluster.find((b) => b.passiveMeta?.kind === 'res')?.passiveMeta;
      const groupId = cluster.find((b) => b.groupId)?.groupId;
      const groupName = cluster.find((b) => b.groupName)?.groupName;
      const id = allocPassiveId('res', groupName, cluster[0].id);

      let valueSi = meta?.valueSi ?? 0;
      if (!(valueSi > 0)) {
        // Fallback physical square estimate from strip geometry
        let totalSq = 0;
        for (const rb of cluster) {
          const w = Math.max(1, Math.min(rb.x2 - rb.x1, rb.y2 - rb.y1));
          const l = Math.max(1, Math.max(rb.x2 - rb.x1, rb.y2 - rb.y1));
          totalSq += l / w;
        }
        const rSheet = meta?.sheetResOhmPerSq ?? (tech.layers.poly.sheetResOhmPerSq || 8);
        valueSi = Math.max(10, totalSq * rSheet + 2 * (meta?.contactResOhm ?? 0));
      }
      const valueText = meta?.valueText || formatSpicePassiveValue('res', valueSi);
      const resBbox = computeBbox(cluster);
      const padA = termPads[0];
      const padB = termPads.length >= 2 ? termPads[termPads.length - 1] : undefined;
      const netA = padA?.netName ?? `${id}_A`;
      const netB = padB?.netName ?? `${id}_B`;

      passives.push({
        id,
        kind: 'res',
        topology: 'poly_res',
        netA,
        netB,
        pinA: padA?.anchor ?? { x: resBbox.x1, y: resBbox.y1, layer: 'metal1' },
        pinB: padB?.anchor ?? { x: resBbox.x2, y: resBbox.y2, layer: 'metal1' },
        valueText,
        valueSi,
        pdkModel: meta?.pdkModel,
        wUm: Number(((resBbox.x2 - resBbox.x1) * tech.lambdaUm).toFixed(3)),
        lUm: Number(((resBbox.y2 - resBbox.y1) * tech.lambdaUm).toFixed(3)),
        bbox: resBbox,
        groupId,
        groupName,
      });
    }
  }

  // Pass 1B: Pure Mask-Driven Resistors (Hand-drawn OR PCell poly/ndiff/pdiff/nwell covered by res_high / res_xhigh!)
  const resMarkerBoxes = [
    ...(boxesByLayer.get('res_high') ?? []),
    ...(boxesByLayer.get('res_xhigh') ?? []),
  ];
  if (resMarkerBoxes.length > 0) {
    const resMarkerGrid = new SpatialRectGrid(resMarkerBoxes);
    const claimedBodyIds = new Set(resBoxes.map((b) => b.id));
    // Any res_high/res_xhigh marker already covering a Poly resistor (PCell or hand-drawn)
    // is a polysilicon resistor mask — never double-extract a phantom N-Well/Diff resistor underneath it!
    const polyGridEntry = getBoxGrid('poly');
    const polyMarkerIds = new Set<string>();
    if (polyGridEntry) {
      for (const mk of resMarkerBoxes) {
        if (polyGridEntry.grid.hasMatch(mk, (pb) => rectsStrictOverlap(pb, mk))) {
          polyMarkerIds.add(mk.id);
        }
      }
    }
    const catalogRes = getPdkPassiveCatalog(tech).resistors;
    const bodyLayers: Array<'poly' | 'ndiff' | 'pdiff' | 'nwell'> = ['poly', 'ndiff', 'pdiff', 'nwell'];
    const condPolyForMask = (boxesByLayer.get('poly') ?? []).filter((b) => !b.isResistorBody);
    const condPolyGrid = new SpatialRectGrid(condPolyForMask);

    for (const bodyLayer of bodyLayers) {
      const layerBodies = boxesByLayer.get(bodyLayer);
      if (!layerBodies || layerBodies.length === 0) continue;
      const segs: Array<{
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        marker: 'res_high' | 'res_xhigh';
        groupId?: string;
        groupName?: string;
      }> = [];

      for (const bb of layerBodies) {
        if (claimedBodyIds.has(bb.id)) continue;
        const candMks = resMarkerGrid.queryIndices(bb, 0);
        for (let mIdx = 0; mIdx < candMks.length; mIdx++) {
          const mk = resMarkerBoxes[candMks[mIdx]];
          if (bodyLayer !== 'poly' && polyMarkerIds.has(mk.id)) continue;
          const ix1 = Math.max(bb.x1, mk.x1);
          const iy1 = Math.max(bb.y1, mk.y1);
          const ix2 = Math.min(bb.x2, mk.x2);
          const iy2 = Math.min(bb.y2, mk.y2);
          if (ix2 <= ix1 || iy2 <= iy1) continue;
          // Exclude diffusion regions that are MOSFET gates (poly overlaps diffusion)
          if (bodyLayer === 'ndiff' || bodyLayer === 'pdiff') {
            const ovRect = { x1: ix1, y1: iy1, x2: ix2, y2: iy2 };
            if (condPolyGrid.hasMatch(ovRect, (pb) => rectsStrictOverlap(pb, ovRect))) continue;
          }
          segs.push({
            x1: ix1,
            y1: iy1,
            x2: ix2,
            y2: iy2,
            marker: mk.layer as 'res_high' | 'res_xhigh',
            groupId: bb.groupId,
            groupName: bb.groupName,
          });
        }
      }

      if (segs.length === 0) continue;
      const segVis = new Uint8Array(segs.length);
      for (let i = 0; i < segs.length; i++) {
        if (segVis[i]) continue;
        const cluster: typeof segs = [];
        const q = [i];
        segVis[i] = 1;
        while (q.length > 0) {
          const cur = q.pop()!;
          const cs = segs[cur];
          cluster.push(cs);
          for (let j = 0; j < segs.length; j++) {
            if (segVis[j]) continue;
            if (rectsTouchOrOverlap(cs, segs[j], 0)) {
              segVis[j] = 1;
              q.push(j);
            }
          }
        }

        const isXHigh = cluster.some((s) => s.marker === 'res_xhigh');
        const touchLayers: LayerId[] =
          bodyLayer === 'nwell'
            ? ['nwell', 'ntap', 'contact']
            : [bodyLayer, 'contact'];
        const rawHits: Array<{ x1: number; y1: number; x2: number; y2: number; netName: string; netId: string; layer: LayerId }> = [];
        for (const seg of cluster) {
          for (const h of findTileHitsForRect(seg, touchLayers, true)) rawHits.push(h);
        }
        const padVis = new Uint8Array(rawHits.length);
        const pads: Array<{ netName: string; netId: string; anchor: PassiveTerminalAnchor }> = [];
        for (let pi = 0; pi < rawHits.length; pi++) {
          if (padVis[pi]) continue;
          const pc: typeof rawHits = [];
          const pq = [pi];
          padVis[pi] = 1;
          while (pq.length > 0) {
            const ch = rawHits[pq.pop()!];
            pc.push(ch);
            for (let pj = 0; pj < rawHits.length; pj++) {
              if (!padVis[pj] && rectsTouchOrOverlap(ch, rawHits[pj], 1)) {
                padVis[pj] = 1;
                pq.push(pj);
              }
            }
          }
          const pb = computeBbox(pc);
          const contHit = contactGrid.findMatch(pb, (cb) => rectsTouchOrOverlap(cb, pb, 2), 2);
          pads.push({
            netName: pc[0].netName,
            netId: pc[0].netId,
            anchor: {
              x: contHit ? Math.round((contHit.x1 + contHit.x2) / 2) : Math.round((pb.x1 + pb.x2) / 2),
              y: contHit ? Math.round((contHit.y1 + contHit.y2) / 2) : Math.round((pb.y1 + pb.y2) / 2),
              layer: contHit ? 'metal1' : bodyLayer,
              netId: pc[0].netId,
            },
          });
        }
        pads.sort((a, b) => (a.anchor.x !== b.anchor.x ? a.anchor.x - b.anchor.x : a.anchor.y - b.anchor.y));
        // A real N-Well resistor requires 2 distinct end-tie contacts (never flag a 1-contact PMOS well!)
        if (bodyLayer === 'nwell' && pads.length < 2) continue;

        let totalSq = 0;
        for (const s of cluster) {
          const w = Math.max(1, Math.min(s.x2 - s.x1, s.y2 - s.y1));
          const l = Math.max(1, Math.max(s.x2 - s.x1, s.y2 - s.y1));
          totalSq += l / w;
        }
        const rSheet =
          bodyLayer === 'poly'
            ? isXHigh
              ? getLayerDefSafe(tech, 'res_xhigh').sheetResOhmPerSq || 1500
              : getLayerDefSafe(tech, 'res_high').sheetResOhmPerSq || 300
            : bodyLayer === 'nwell'
            ? getLayerDefSafe(tech, 'nwell').sheetResOhmPerSq || 900
            : getLayerDefSafe(tech, bodyLayer).sheetResOhmPerSq || 120;
        const matchedCat = catalogRes.find(
          (r) =>
            r.layer === bodyLayer &&
            (isXHigh ? r.markerLayer === 'res_xhigh' : r.markerLayer === 'res_high')
        );
        const rContact = matchedCat?.contactResOhm ?? 20;
        const valueSi = Math.max(10, totalSq * rSheet + 2 * rContact);
        const resBbox = computeBbox(cluster);
        const id = allocPassiveId('res', cluster[0].groupName);
        const padA = pads[0];
        const padB = pads.length >= 2 ? pads[pads.length - 1] : undefined;
        passives.push({
          id,
          kind: 'res',
          topology: bodyLayer === 'poly' ? 'poly_res' : bodyLayer === 'nwell' ? 'nwell_res' : 'diff_res',
          netA: padA?.netName ?? `${id}_A`,
          netB: padB?.netName ?? `${id}_B`,
          pinA: padA?.anchor ?? { x: resBbox.x1, y: resBbox.y1, layer: bodyLayer },
          pinB: padB?.anchor ?? { x: resBbox.x2, y: resBbox.y2, layer: bodyLayer },
          valueText: formatSpicePassiveValue('res', valueSi),
          valueSi,
          pdkModel:
            matchedCat?.pdkModelName ??
            (bodyLayer === 'nwell'
              ? 'res_nwell'
              : bodyLayer === 'ndiff'
              ? 'res_ndiff'
              : bodyLayer === 'pdiff'
              ? 'res_pdiff'
              : isXHigh
              ? 'res_xhigh_poly'
              : 'res_high_poly'),
          bbox: resBbox,
          groupId: cluster[0].groupId,
          groupName: cluster[0].groupName,
        });
      }
    }
  }

  // --------------------------------------------------------------------------
  // 2. MIM PARALLEL-PLATE CAPACITORS (PCell-tagged + hand-drawn enclosed plates)
  // --------------------------------------------------------------------------
  const claimedMimBoxIds = new Set<string>();
  const mimTopBoxes = boxes.filter(
    (b) => b.passiveMeta?.topology === 'mim' && b.passiveMeta.role === 'top'
  );
  const mimBotBoxes = boxes.filter(
    (b) => b.passiveMeta?.topology === 'mim' && b.passiveMeta.role === 'bot'
  );
  const usedMimBots = new Set<string>();

  for (const top of mimTopBoxes) {
    const bot = mimBotBoxes.find(
      (b) =>
        !usedMimBots.has(b.id) &&
        (!top.groupId || !b.groupId || top.groupId === b.groupId) &&
        rectsStrictOverlap(top, b)
    );
    if (!bot) continue;
    usedMimBots.add(bot.id);
    claimedMimBoxIds.add(top.id);
    claimedMimBoxIds.add(bot.id);

    const meta = top.passiveMeta ?? bot.passiveMeta;
    const netBotInfo = findNetInfoTouchingRect(bot, [bot.layer], false)[0];
    const netTopInfo = findNetInfoTouchingRect(top, [top.layer], false)[0];
    const groupId = top.groupId ?? bot.groupId;
    const groupName = top.groupName ?? bot.groupName;
    const id = allocPassiveId('cap', groupName, top.id);
    const valueSi = meta?.valueSi && meta.valueSi > 0 ? meta.valueSi : 50e-15;
    const valueText = meta?.valueText || formatSpicePassiveValue('cap', valueSi);

    // Locate the physical terminal tab on each MIM plate (left tab on bottom plate, right tab on top plate)
    const botTabX =
      bot.x1 < top.x1 - 2
        ? Math.round((bot.x1 + top.x1) / 2)
        : bot.x2 > top.x2 + 2
        ? Math.round((top.x2 + bot.x2) / 2)
        : Math.round((bot.x1 + bot.x2) / 2);
    const botTabY = Math.round((bot.y1 + bot.y2) / 2);
    const topTabX =
      top.x2 > bot.x2 + 1
        ? Math.round((bot.x2 + top.x2) / 2)
        : top.x1 < bot.x1 - 1
        ? Math.round((top.x1 + bot.x1) / 2)
        : Math.round((top.x1 + top.x2) / 2);
    const topTabY = Math.round((top.y1 + top.y2) / 2);

    passives.push({
      id,
      kind: 'cap',
      topology: 'mim',
      netA: netBotInfo?.netName ?? `${id}_CM`,
      netB: netTopInfo?.netName ?? `${id}_CP`,
      pinA: { x: botTabX, y: botTabY, layer: bot.layer, netId: netBotInfo?.netId },
      pinB: { x: topTabX, y: topTabY, layer: top.layer, netId: netTopInfo?.netId },
      valueText,
      valueSi,
      pdkModel: meta?.pdkModel,
      wUm: Number(((Math.max(bot.x2, top.x2) - Math.min(bot.x1, top.x1)) * tech.lambdaUm).toFixed(3)),
      lUm: Number(((Math.max(bot.y2, top.y2) - Math.min(bot.y1, top.y1)) * tech.lambdaUm).toFixed(3)),
      bbox: computeBbox([bot, top]),
      groupId,
      groupName,
    });
  }

  // Pass 2A-Mask: Pure Mask-Driven MIM Capacitors (explicit `mim_cap` / CAPM dielectric layer between adjacent metals!)
  const mimMaskBoxes = boxes.filter((b) => b.layer === 'mim_cap');
  if (mimMaskBoxes.length > 0) {
    const mimDef = getLayerDefSafe(tech, 'mim_cap');
    const mimCatalogModel = getPdkPassiveCatalog(tech).capacitors.find((c) => c.topology === 'mim');
    const cArea =
      mimDef.areaCapAfPerUm2 > 0
        ? mimDef.areaCapAfPerUm2 / 1000
        : mimCatalogModel?.areaCapFfPerUm2 ?? 2.0;
    const cPerim =
      mimDef.perimCapAfPerUm > 0
        ? mimDef.perimCapAfPerUm / 1000
        : mimCatalogModel?.perimCapFfPerUm ?? 0.16;
    const metalPairs: Array<{ bot: LayerId; top: LayerId; via: LayerId }> = [
      { bot: 'metal4', top: 'metal5', via: 'via4' },
      { bot: 'metal3', top: 'metal4', via: 'via3' },
      { bot: 'metal2', top: 'metal3', via: 'via2' },
      { bot: 'metal1', top: 'metal2', via: 'via1' },
    ];
    for (const mk of mimMaskBoxes) {
      let matchedPair = false;
      for (const pair of metalPairs) {
        const botEntry = getBoxGrid(pair.bot);
        const topEntry = getBoxGrid(pair.top);
        if (!botEntry || !topEntry) continue;
        const bot = botEntry.grid.findMatch(
          mk,
          (b) => !claimedMimBoxIds.has(b.id) && rectsStrictOverlap(b, mk)
        );
        if (!bot) continue;
        const top = topEntry.grid.findMatch(
          mk,
          (b) => !claimedMimBoxIds.has(b.id) && rectsStrictOverlap(b, mk)
        );
        if (!top) continue;
        const ox1 = Math.max(mk.x1, bot.x1, top.x1);
        const oy1 = Math.max(mk.y1, bot.y1, top.y1);
        const ox2 = Math.min(mk.x2, bot.x2, top.x2);
        const oy2 = Math.min(mk.y2, bot.y2, top.y2);
        if (ox2 <= ox1 || oy2 <= oy1) continue;
        const ovRect: Rect = { x1: ox1, y1: oy1, x2: ox2, y2: oy2 };
        const viaEntry = getBoxGrid(pair.via);
        if (viaEntry && viaEntry.grid.hasMatch(ovRect, (v) => rectsStrictOverlap(v, ovRect))) continue;

        const netBotInfo = findNetInfoTouchingRect(bot, [pair.bot], false)[0];
        const netTopInfo = findNetInfoTouchingRect(top, [pair.top], false)[0];
        claimedMimBoxIds.add(bot.id);
        claimedMimBoxIds.add(top.id);
        const wUm = (ox2 - ox1) * tech.lambdaUm;
        const lUm = (oy2 - oy1) * tech.lambdaUm;
        const capFf = Number((wUm * lUm * cArea + 2 * (wUm + lUm) * cPerim).toFixed(2));
        const valueSi = Math.max(0.5e-15, capFf * 1e-15);
        const id = allocPassiveId('cap', top.groupName ?? bot.groupName ?? mk.groupName);

        passives.push({
          id,
          kind: 'cap',
          topology: 'mim',
          netA: netBotInfo?.netName ?? `${id}_CM`,
          netB: netTopInfo?.netName ?? `${id}_CP`,
          pinA: {
            x: Math.round((bot.x1 + bot.x2) / 2),
            y: Math.round((bot.y1 + bot.y2) / 2),
            layer: pair.bot,
            netId: netBotInfo?.netId,
          },
          pinB: {
            x: Math.round((top.x1 + top.x2) / 2),
            y: Math.round((top.y1 + top.y2) / 2),
            layer: pair.top,
            netId: netTopInfo?.netId,
          },
          valueText: formatSpicePassiveValue('cap', valueSi),
          valueSi,
          pdkModel: mimCatalogModel?.pdkModelName ?? mimDef.pdkLayerName ?? 'cap_mim',
          bbox: computeBbox([bot, top, mk]),
          groupId: top.groupId ?? bot.groupId ?? mk.groupId,
          groupName: top.groupName ?? bot.groupName ?? mk.groupName,
        });
        matchedPair = true;
        break;
      }
      if (matchedPair) continue;
    }
  }

  // Pass 2B: Hand-drawn MIM capacitors (M3 bottom plate enclosing M4 top plate on >=3 sides,
  // overlap area >= 64λ², zero Via3 between them, distinct electrical nets!)
  const maxM = tech.maxMetalLayers ?? 5;
  const mimBotLyr: LayerId = maxM >= 4 ? 'metal3' : 'metal2';
  const mimTopLyr: LayerId = maxM >= 4 ? 'metal4' : 'metal3';
  const mimViaLyr: LayerId = maxM >= 4 ? 'via3' : 'via2';
  const viaBoxesForMim = boxesByLayer.get(mimViaLyr) ?? [];
  const candBots = (boxesByLayer.get(mimBotLyr) ?? []).filter(
    (b) => !claimedMimBoxIds.has(b.id) && !b.passiveMeta
  );
  const candTops = (boxesByLayer.get(mimTopLyr) ?? []).filter(
    (b) => !claimedMimBoxIds.has(b.id) && !b.passiveMeta
  );
  if (candBots.length > 0 && candTops.length > 0) {
    const mimCatalogModel = getPdkPassiveCatalog(tech).capacitors.find((c) => c.topology === 'mim');
    const cArea = mimCatalogModel?.areaCapFfPerUm2 ?? 2.0;
    const cPerim = mimCatalogModel?.perimCapFfPerUm ?? 0.15;
    const candBotGrid = new SpatialRectGrid(candBots);
    const viaMimGrid = new SpatialRectGrid(viaBoxesForMim);

    for (const top of candTops) {
      if (claimedMimBoxIds.has(top.id)) continue;
      const nearBots = candBotGrid.queryIndices(top, 0);
      for (let bi = 0; bi < nearBots.length; bi++) {
        const bot = candBots[nearBots[bi]];
        if (claimedMimBoxIds.has(bot.id)) continue;
        const ox1 = Math.max(top.x1, bot.x1);
        const oy1 = Math.max(top.y1, bot.y1);
        const ox2 = Math.min(top.x2, bot.x2);
        const oy2 = Math.min(top.y2, bot.y2);
        const ow = ox2 - ox1;
        const oh = oy2 - oy1;
        if (ow < 6 || oh < 6 || ow * oh < 64) continue;
        // Require bottom plate to enclose top plate on at least 3 sides (distinguishes MIM cap from bus crossing!)
        const enclosedSides =
          (bot.x1 <= top.x1 - 1 ? 1 : 0) +
          (bot.x2 >= top.x2 + 1 ? 1 : 0) +
          (bot.y1 <= top.y1 - 1 ? 1 : 0) +
          (bot.y2 >= top.y2 + 1 ? 1 : 0);
        if (enclosedSides < 3) continue;
        const ovRect: Rect = { x1: ox1, y1: oy1, x2: ox2, y2: oy2 };
        if (viaMimGrid.hasMatch(ovRect, (v) => rectsStrictOverlap(v, ovRect))) continue;
        const netBotInfo = findNetInfoTouchingRect(bot, [mimBotLyr], false)[0];
        const netTopInfo = findNetInfoTouchingRect(top, [mimTopLyr], false)[0];
        if (!netBotInfo || !netTopInfo || netBotInfo.netName === netTopInfo.netName) continue;

        claimedMimBoxIds.add(top.id);
        claimedMimBoxIds.add(bot.id);
        const wUm = ow * tech.lambdaUm;
        const lUm = oh * tech.lambdaUm;
        const capFf = Number((wUm * lUm * cArea + 2 * (wUm + lUm) * cPerim).toFixed(2));
        const valueSi = capFf * 1e-15;
        const id = allocPassiveId('cap', top.groupName ?? bot.groupName);

        passives.push({
          id,
          kind: 'cap',
          topology: 'mim',
          netA: netBotInfo.netName,
          netB: netTopInfo.netName,
          pinA: {
            x: Math.round((bot.x1 + bot.x2) / 2),
            y: Math.round((bot.y1 + bot.y2) / 2),
            layer: mimBotLyr,
            netId: netBotInfo.netId,
          },
          pinB: {
            x: Math.round((top.x1 + top.x2) / 2),
            y: Math.round((top.y1 + top.y2) / 2),
            layer: mimTopLyr,
            netId: netTopInfo.netId,
          },
          valueText: formatSpicePassiveValue('cap', valueSi),
          valueSi,
          pdkModel: mimCatalogModel?.pdkModelName,
          bbox: computeBbox([bot, top]),
          groupId: top.groupId ?? bot.groupId,
          groupName: top.groupName ?? bot.groupName,
        });
        break;
      }
    }
  }

  // --------------------------------------------------------------------------
  // 3. MOM INTERDIGITATED FINGER CAPACITORS (grouped by groupId or proximity)
  // --------------------------------------------------------------------------
  const momBoxes = boxes.filter((b) => b.passiveMeta?.topology === 'mom');
  if (momBoxes.length > 0) {
    const visited = new Uint8Array(momBoxes.length);
    const fSpPad = Math.max(6, (tech.layers.metal2.minSpacingLambda || 4) + 2);
    for (let i = 0; i < momBoxes.length; i++) {
      if (visited[i]) continue;
      const cluster: LayoutBox[] = [];
      const queue = [i];
      visited[i] = 1;
      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cb = momBoxes[cur];
        cluster.push(cb);
        for (let j = 0; j < momBoxes.length; j++) {
          if (visited[j]) continue;
          const nb = momBoxes[j];
          if (cb.groupId && nb.groupId) {
            if (cb.groupId === nb.groupId) {
              visited[j] = 1;
              queue.push(j);
            }
            continue;
          }
          if (cb.groupId || nb.groupId) continue;
          if (rectsTouchOrOverlap(cb, nb, fSpPad)) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }

      const momBbox = computeBbox(cluster);
      // Locate the two MOM collector bars (bottom edge & top edge on lowest metal level, or left/right if rotated)
      const isHorizBars = (momBbox.x2 - momBbox.x1) >= 4 && cluster.some((b) => (b.x2 - b.x1) >= (momBbox.x2 - momBbox.x1) * 0.8 && (b.y2 - b.y1) <= (momBbox.y2 - momBbox.y1) * 0.35);
      const barLayer: LayerId = cluster.some((b) => b.layer === 'metal1') ? 'metal1' : cluster[0].layer;
      const barCandidates = cluster.filter((b) => b.layer === barLayer);
      let barA: LayoutBox | undefined;
      let barB: LayoutBox | undefined;
      if (isHorizBars) {
        const sortedByY = [...barCandidates].sort((a, b) => a.y1 - b.y1);
        barA = sortedByY[0];
        barB = sortedByY[sortedByY.length - 1];
      } else {
        const sortedByX = [...barCandidates].sort((a, b) => a.x1 - b.x1);
        barA = sortedByX[0];
        barB = sortedByX[sortedByX.length - 1];
      }

      const infoA = barA ? findNetInfoTouchingRect(barA, [barA.layer], false)[0] : undefined;
      const infoB = barB ? findNetInfoTouchingRect(barB, [barB.layer], false)[0] : undefined;

      const termInfos: Array<{ netName: string; netId: string }> = [];
      const seenTerm = new Set<string>();
      for (const mb of cluster) {
        const hits = findNetInfoTouchingRect(mb, [mb.layer], false);
        for (const h of hits) {
          if (!seenTerm.has(h.netId)) {
            seenTerm.add(h.netId);
            termInfos.push(h);
          }
        }
      }
      const meta = cluster[0].passiveMeta!;
      const groupId = cluster.find((b) => b.groupId)?.groupId;
      const groupName = cluster.find((b) => b.groupName)?.groupName;
      const id = allocPassiveId('cap', groupName, cluster[0].id);
      const valueSi = meta.valueSi > 0 ? meta.valueSi : 10e-15;

      const resolvedA = infoA ?? termInfos[0];
      const resolvedB = infoB ?? termInfos[1] ?? (termInfos.length === 1 ? termInfos[0] : undefined);

      passives.push({
        id,
        kind: 'cap',
        topology: 'mom',
        netA: resolvedA?.netName ?? `${id}_CP`,
        netB: resolvedB?.netName ?? `${id}_CM`,
        pinA: barA
          ? {
              x: Math.round((barA.x1 + barA.x2) / 2),
              y: Math.round((barA.y1 + barA.y2) / 2),
              layer: barA.layer,
              netId: resolvedA?.netId,
            }
          : { x: Math.round((momBbox.x1 + momBbox.x2) / 2), y: momBbox.y1 + 2, layer: barLayer, netId: resolvedA?.netId },
        pinB: barB
          ? {
              x: Math.round((barB.x1 + barB.x2) / 2),
              y: Math.round((barB.y1 + barB.y2) / 2),
              layer: barB.layer,
              netId: resolvedB?.netId,
            }
          : { x: Math.round((momBbox.x1 + momBbox.x2) / 2), y: momBbox.y2 - 2, layer: barLayer, netId: resolvedB?.netId },
        valueText: meta.valueText || formatSpicePassiveValue('cap', valueSi),
        valueSi,
        pdkModel: meta.pdkModel,
        bbox: momBbox,
        groupId,
        groupName,
      });
    }
  }

  return passives;
}

class DisjointSet {
  private parent: Map<string, string> = new Map();

  makeSet(id: string): void {
    if (!this.parent.has(id)) {
      this.parent.set(id, id);
    }
  }

  find(id: string): string {
    const p = this.parent.get(id);
    if (!p) {
      this.parent.set(id, id);
      return id;
    }
    if (p === id) return id;
    const root = this.find(p);
    this.parent.set(id, root);
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) {
      this.parent.set(rootB, rootA);
    }
  }
}

export function normalizeBox(b: LayoutBox): LayoutBox {
  return {
    ...b,
    x1: Math.min(b.x1, b.x2),
    y1: Math.min(b.y1, b.y2),
    x2: Math.max(b.x1, b.x2),
    y2: Math.max(b.y1, b.y2),
  };
}

function isGroundName(name: string): boolean {
  const u = name.trim().replace(/!+$/, '').toUpperCase();
  return (
    u === 'GND' ||
    u === 'VSS' ||
    u === 'AGND' ||
    u === 'DGND' ||
    u === 'AVSS' ||
    u === 'DVSS' ||
    u === 'VGND' ||
    u === 'VSSIO' ||
    u === '0'
  );
}

function isSupplyName(name: string): boolean {
  return isSupplyRailName(name);
}

type CondLayer =
  | 'nwell'
  | 'ndiff_sd'
  | 'pdiff_sd'
  | 'ntap'
  | 'ptap'
  | 'poly'
  | 'contact'
  | 'metal1'
  | 'via1'
  | 'metal2'
  | 'via2'
  | 'metal3'
  | 'via3'
  | 'metal4'
  | 'via4'
  | 'metal5'
  | 'via5'
  | 'metal6';

const CONDUCTING_LAYERS: CondLayer[] = [
  'nwell',
  'ndiff_sd',
  'pdiff_sd',
  'ntap',
  'ptap',
  'poly',
  'contact',
  'metal1',
  'via1',
  'metal2',
  'via2',
  'metal3',
  'via3',
  'metal4',
  'via4',
  'metal5',
  'via5',
  'metal6',
];

/**
 * Subtract a single channel rectangle `cut` from a diffusion rectangle `base`,
 * returning up to 4 non-overlapping residual S/D sub-rectangles.
 */
function subtractRectFromRect(base: Rect, cut: Rect): Rect[] {
  const ix1 = Math.max(base.x1, cut.x1);
  const iy1 = Math.max(base.y1, cut.y1);
  const ix2 = Math.min(base.x2, cut.x2);
  const iy2 = Math.min(base.y2, cut.y2);
  if (ix2 <= ix1 || iy2 <= iy1) return [base];

  const out: Rect[] = [];
  // Left strip
  if (ix1 > base.x1) {
    out.push({ x1: base.x1, y1: base.y1, x2: ix1, y2: base.y2 });
  }
  // Right strip
  if (ix2 < base.x2) {
    out.push({ x1: ix2, y1: base.y1, x2: base.x2, y2: base.y2 });
  }
  // Bottom middle strip
  if (iy1 > base.y1) {
    out.push({ x1: ix1, y1: base.y1, x2: ix2, y2: iy1 });
  }
  // Top middle strip
  if (iy2 < base.y2) {
    out.push({ x1: ix1, y1: iy2, x2: ix2, y2: base.y2 });
  }
  return out;
}

/**
 * Fast O(N) spatial-hash box-level extractor for medium & large layouts (e.g. external GDS files
 * with 200..10,000+ polygons). Avoids allocating dense nx*ny 2D grids and string-keyed DisjointSets,
 * keeping RAM usage minimal and extraction time under ~30ms.
 */
function isFloatingDummyFillBox(b: Pick<LayoutBox, 'groupId' | 'id'>): boolean {
  return Boolean(
    (b.groupId && b.groupId.startsWith('dummy-fill-')) ||
      (b.id && b.id.startsWith('dummy-fill-'))
  );
}

function extractLayoutFastSpatial(
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  tech: TechFile,
  lang: Language
): ExtractionResult {
  const lambdaUm = tech.lambdaUm;
  const lambda2Um2 = lambdaUm * lambdaUm;

  interface SpatialPiece {
    idx: number;
    layer: CondLayer;
    origLayer: LayerId;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    isDummy?: boolean;
  }

  const rectsOverlapStrict = (a: Rect, b: Rect) =>
    a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

  const rectsTouchOrOverlap = (a: Rect, b: Rect) =>
    a.x1 <= b.x2 &&
    a.x2 >= b.x1 &&
    a.y1 <= b.y2 &&
    a.y2 >= b.y1 &&
    // Exclude pure corner-point touch (must share edge length or area)
    (Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 0 ||
      Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 0);

  // 1. Index conductive poly boxes (excluding resistor bodies & res_high/res_xhigh masked regions!) to detect MOSFET channels
  const resMarkerBoxes: LayoutBox[] = [];
  const hvOxBoxes: LayoutBox[] = [];
  const rawPolyBoxes: LayoutBox[] = [];
  const nwellBoxes: LayoutBox[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.layer === 'res_high' || b.layer === 'res_xhigh') resMarkerBoxes.push(b);
    else if (b.layer === 'hv_ox') hvOxBoxes.push(b);
    else if (b.layer === 'poly') rawPolyBoxes.push(b);
    else if (b.layer === 'nwell') nwellBoxes.push(b);
  }
  const resMarkerGrid = new SpatialRectGrid(resMarkerBoxes);
  const rawPolyGrid = new SpatialRectGrid(rawPolyBoxes);
  const hvOxGrid = new SpatialRectGrid(hvOxBoxes);

  // Hoisted ONCE: only subtract res_high/res_xhigh markers from nwell that are NOT poly-resistor masks!
  const nonPolyResMarkers: LayoutBox[] =
    resMarkerBoxes.length > 0
      ? resMarkerBoxes.filter(
          (mk) => !rawPolyGrid.hasMatch(mk, (pb) => rectsOverlapStrict(pb, mk))
        )
      : [];
  const nonPolyResMarkerGrid = new SpatialRectGrid(nonPolyResMarkers);

  const subtractRectListSpatial = (
    rect: Rect,
    markers: LayoutBox[],
    markerGrid: SpatialRectGrid<LayoutBox>
  ): Rect[] => {
    if (markers.length === 0) return [rect];
    const candIdx = markerGrid.queryIndices(rect, 0);
    if (candIdx.length === 0) return [rect];
    let out: Rect[] = [rect];
    for (let i = 0; i < candIdx.length; i++) {
      const mk = markers[candIdx[i]];
      if (!rectsOverlapStrict(rect, mk)) continue;
      const next: Rect[] = [];
      for (let j = 0; j < out.length; j++) next.push(...subtractRectFromRect(out[j], mk));
      out = next;
      if (out.length === 0) break;
    }
    return out;
  };

  const subtractMarkers = (rect: Rect): Rect[] =>
    subtractRectListSpatial(rect, resMarkerBoxes, resMarkerGrid);

  const polyBoxes: LayoutBox[] = [];
  for (let i = 0; i < rawPolyBoxes.length; i++) {
    const b = rawPolyBoxes[i];
    if (!b.isResistorBody) {
      const parts = subtractMarkers(b);
      for (const p of parts) {
        polyBoxes.push({ ...b, x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2 });
      }
    }
  }
  const polyGrid = new SpatialRectGrid(polyBoxes);
  const nwellGrid = new SpatialRectGrid(nwellBoxes);

  interface RawChannel {
    type: 'nmos' | 'pmos';
    bbox: Rect;
    polyBoxIdx: number;
  }
  const rawChannels: RawChannel[] = [];
  const pieces: SpatialPiece[] = [];

  for (const b of boxes) {
    if (!CORE_CONDUCTING_LAYER_SET.has(b.layer)) continue;
    if (b.layer === 'ndiff' || b.layer === 'pdiff') {
      const candPolys = polyGrid.queryIndices(b, 0);
      const cuts: Rect[] = [];
      for (let ci = 0; ci < candPolys.length; ci++) {
        const pIdx = candPolys[ci];
        const pb = polyBoxes[pIdx];
        const ix1 = Math.max(b.x1, pb.x1);
        const iy1 = Math.max(b.y1, pb.y1);
        const ix2 = Math.min(b.x2, pb.x2);
        const iy2 = Math.min(b.y2, pb.y2);
        if (ix2 > ix1 && iy2 > iy1) {
          const chRect = { x1: ix1, y1: iy1, x2: ix2, y2: iy2 };
          cuts.push(chRect);
          rawChannels.push({
            type: b.layer === 'ndiff' ? 'nmos' : 'pmos',
            bbox: chRect,
            polyBoxIdx: pIdx,
          });
        }
      }

      let residuals: Rect[] = subtractMarkers({ x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 });
      for (const c of cuts) {
        const nextRes: Rect[] = [];
        for (const r of residuals) {
          nextRes.push(...subtractRectFromRect(r, c));
        }
        residuals = nextRes;
      }

      const condLayer: CondLayer = b.layer === 'ndiff' ? 'ndiff_sd' : 'pdiff_sd';
      for (const r of residuals) {
        pieces.push({
          idx: pieces.length,
          layer: condLayer,
          origLayer: b.layer,
          x1: r.x1,
          y1: r.y1,
          x2: r.x2,
          y2: r.y2,
        });
      }
    } else if (b.layer === 'poly' && !b.isResistorBody) {
      for (const r of subtractMarkers(b)) {
        pieces.push({
          idx: pieces.length,
          layer: 'poly',
          origLayer: 'poly',
          x1: r.x1,
          y1: r.y1,
          x2: r.x2,
          y2: r.y2,
        });
      }
    } else if (b.layer === 'nwell') {
      const nwParts = subtractRectListSpatial(b, nonPolyResMarkers, nonPolyResMarkerGrid);
      for (const r of nwParts) {
        pieces.push({
          idx: pieces.length,
          layer: 'nwell',
          origLayer: 'nwell',
          x1: r.x1,
          y1: r.y1,
          x2: r.x2,
          y2: r.y2,
        });
      }
    } else if (!b.isResistorBody) {
      pieces.push({
        idx: pieces.length,
        layer: b.layer as CondLayer,
        origLayer: b.layer,
        x1: b.x1,
        y1: b.y1,
        x2: b.x2,
        y2: b.y2,
        isDummy: isFloatingDummyFillBox(b),
      });
    }
  }

  // 2. Integer Union-Find (zero string allocations!)
  const nPieces = pieces.length;
  const parent = new Int32Array(nPieces);
  for (let i = 0; i < nPieces; i++) parent[i] = i;

  const findRoot = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    let cur = i;
    while (parent[cur] !== r) {
      const next = parent[cur];
      parent[cur] = r;
      cur = next;
    }
    return r;
  };
  const unionIdx = (a: number, b: number) => {
    const ra = findRoot(a);
    const rb = findRoot(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Spatial index per CondLayer (pre-grouped pieces -> tight local grids!)
  const piecesByLayer = new Map<CondLayer, SpatialPiece[]>();
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    let arr = piecesByLayer.get(p.layer);
    if (!arr) {
      arr = [];
      piecesByLayer.set(p.layer, arr);
    }
    arr.push(p);
  }
  const layerSpatial = new Map<CondLayer, { list: SpatialPiece[]; grid: SpatialRectGrid<SpatialPiece> }>();
  for (const [cl, list] of piecesByLayer.entries()) {
    layerSpatial.set(cl, { list, grid: new SpatialRectGrid(list) });
  }

  // Connect same-layer touching/overlapping pieces
  for (const { list, grid } of layerSpatial.values()) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const cands = grid.queryIndices(p, 0);
      for (let ci = 0; ci < cands.length; ci++) {
        const localIdx = cands[ci];
        if (localIdx <= i) continue;
        const other = list[localIdx];
        if (rectsTouchOrOverlap(p, other)) {
          unionIdx(p.idx, other.idx);
        }
      }
    }
  }

  // Vertical connection pairs (Contact / Via1..Via5 / N-Tap-in-N-Well)
  const verticalLinks: Array<[CondLayer, CondLayer[]]> = [
    ['contact', ['metal1', 'ndiff_sd', 'pdiff_sd', 'ntap', 'ptap', 'poly']],
    ['via1', ['metal1', 'metal2']],
    ['via2', ['metal2', 'metal3']],
    ['via3', ['metal3', 'metal4']],
    ['via4', ['metal4', 'metal5']],
    ['via5', ['metal5', 'metal6']],
    ['ntap', ['nwell']],
  ];

  for (const [viaLayer, targetLayers] of verticalLinks) {
    const viaList = piecesByLayer.get(viaLayer);
    if (!viaList || viaList.length === 0) continue;
    for (let vi = 0; vi < viaList.length; vi++) {
      const vp = viaList[vi];
      for (let ti = 0; ti < targetLayers.length; ti++) {
        const entry = layerSpatial.get(targetLayers[ti]);
        if (!entry) continue;
        const { list: tList, grid: tGrid } = entry;
        const cands = tGrid.queryIndices(vp, 0);
        for (let ci = 0; ci < cands.length; ci++) {
          const tp = tList[cands[ci]];
          if (rectsOverlapStrict(vp, tp)) {
            unionIdx(vp.idx, tp.idx);
          }
        }
      }
    }
  }

  // 3. Resolve Labels to piece roots
  const rootLabels = new Map<number, string[]>();
  const rootLabelPoints = new Map<number, Array<{ label: string; x: number; y: number }>>();
  const rootHasTopPrimary = new Set<number>();
  for (const lbl of labels) {
    const cleanText = lbl.text.trim();
    if (!cleanText) continue;
    const ptRect = { x1: lbl.x, y1: lbl.y, x2: lbl.x, y2: lbl.y };
    const prefLayer: CondLayer =
      lbl.layer === 'ndiff'
        ? 'ndiff_sd'
        : lbl.layer === 'pdiff'
        ? 'pdiff_sd'
        : (lbl.layer as CondLayer);

    let matchedRoot: number | null = null;
    const searchOrder: CondLayer[] = [
      prefLayer,
      'metal6',
      'metal5',
      'metal4',
      'metal3',
      'metal2',
      'metal1',
      'poly',
      'ndiff_sd',
      'pdiff_sd',
      'ntap',
      'ptap',
      'nwell',
    ];

    for (const cl of searchOrder) {
      const entry = layerSpatial.get(cl);
      if (!entry) continue;
      const { list, grid } = entry;
      const cands = grid.queryIndices(ptRect, 0);
      for (let ci = 0; ci < cands.length; ci++) {
        const p = list[cands[ci]];
        if (lbl.x >= p.x1 && lbl.x <= p.x2 && lbl.y >= p.y1 && lbl.y <= p.y2) {
          matchedRoot = findRoot(p.idx);
          break;
        }
      }
      if (matchedRoot !== null) break;
    }

    if (matchedRoot !== null) {
      const arr = rootLabels.get(matchedRoot) || [];
      if (!arr.includes(cleanText)) arr.push(cleanText);
      rootLabels.set(matchedRoot, arr);
      const pts = rootLabelPoints.get(matchedRoot) || [];
      pts.push({ label: cleanText, x: lbl.x, y: lbl.y });
      rootLabelPoints.set(matchedRoot, pts);
      if (!cleanText.includes(':') && !lbl.groupId?.startsWith('hier:')) {
        rootHasTopPrimary.add(matchedRoot);
      }
    }
  }

  // 4. Build Net Names & ExtractedNets
  // Omit cleanly isolated, unlabeled floating CMP dummy-fill islands from electrical nets
  // (if any dummy tile touches real metal/via or carries a label, it stays connected so shorts are caught!)
  const rootPieces = new Map<number, SpatialPiece[]>();
  for (const p of pieces) {
    const r = findRoot(p.idx);
    let arr = rootPieces.get(r);
    if (!arr) {
      arr = [];
      rootPieces.set(r, arr);
    }
    arr.push(p);
  }
  for (const [r, rPieces] of Array.from(rootPieces.entries())) {
    if ((rootLabels.get(r)?.length ?? 0) === 0 && rPieces.every((p) => p.isDummy)) {
      rootPieces.delete(r);
    }
  }

  // Compute bounding box per physical root & sort deterministically (bottom-left -> top-right)
  const rootBbox = new Map<number, Rect>();
  for (const [r, rPieces] of rootPieces.entries()) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const p of rPieces) {
      if (p.x1 < x1) x1 = p.x1;
      if (p.y1 < y1) y1 = p.y1;
      if (p.x2 > x2) x2 = p.x2;
      if (p.y2 > y2) y2 = p.y2;
    }
    rootBbox.set(r, { x1, y1, x2, y2 });
  }
  const sortedRoots = Array.from(rootPieces.keys()).sort((a, b) => {
    const topA = rootHasTopPrimary.has(a);
    const topB = rootHasTopPrimary.has(b);
    if (topA !== topB) return topA ? -1 : 1;
    const ba = rootBbox.get(a)!;
    const bb = rootBbox.get(b)!;
    if (ba.y1 !== bb.y1) return ba.y1 - bb.y1;
    if (ba.x1 !== bb.x1) return ba.x1 - bb.x1;
    return a - b;
  });

  const rootToNetName = new Map<number, string>();
  const rootOriginalLabel = new Map<number, string>();
  const usedNetNames = new Set<string>();
  const splitGroups = new Map<string, { displayLabel: string; isPowerRail: boolean; roots: number[] }>();
  let autoNetIdx = 1;

  for (const r of sortedRoots) {
    const lbls = rootLabels.get(r) || [];
    const primary = lbls.filter((l) => !l.includes(':'));
    const pick = primary.length > 0 ? primary : lbls;
    if (pick.length === 0) continue;

    let baseName: string;
    let displayLabel: string;
    let isPowerRail = false;
    if (pick.some(isGroundName)) {
      baseName = '0';
      displayLabel = 'GND';
      isPowerRail = true;
    } else if (pick.some(isSupplyName)) {
      const vddLbl = (pick.find(isSupplyName) || 'VDD').replace(/\s+/g, '_');
      baseName = vddLbl;
      displayLabel = vddLbl;
      isPowerRail = true;
    } else {
      baseName = pick[0].replace(/\s+/g, '_');
      displayLabel = baseName;
    }

    const isSecondaryOnly = primary.length === 0;
    if (isSecondaryOnly) {
      let candidate = baseName;
      let suffix = 2;
      while (usedNetNames.has(candidate)) {
        candidate = `${baseName}#${suffix++}`;
      }
      rootToNetName.set(r, candidate);
      usedNetNames.add(candidate);
      continue;
    }

    const grpKey = baseName.toUpperCase();
    const grp = splitGroups.get(grpKey);
    if (!grp) {
      splitGroups.set(grpKey, { displayLabel, isPowerRail, roots: [r] });
      rootToNetName.set(r, baseName);
      usedNetNames.add(baseName);
    } else {
      grp.roots.push(r);
      const prefix = baseName === '0' ? 'GND' : baseName;
      let suffix = grp.roots.length;
      let disambig = `${prefix}#${suffix}`;
      while (usedNetNames.has(disambig)) {
        suffix++;
        disambig = `${prefix}#${suffix}`;
      }
      rootToNetName.set(r, disambig);
      rootOriginalLabel.set(r, displayLabel);
      usedNetNames.add(disambig);
    }
  }
  for (const r of sortedRoots) {
    if (!rootToNetName.has(r)) {
      while (usedNetNames.has(`n${autoNetIdx}`)) autoNetIdx++;
      const name = `n${autoNetIdx++}`;
      rootToNetName.set(r, name);
      usedNetNames.add(name);
    }
  }

  const splitNets: SplitNetIssue[] = [];
  for (const grp of splitGroups.values()) {
    if (grp.roots.length >= 2) {
      splitNets.push({
        label: grp.displayLabel,
        isPowerRail: grp.isPowerRail,
        islands: grp.roots.map((r) => {
          const bb = rootBbox.get(r)!;
          const pts = rootLabelPoints.get(r) || [];
          const targetUpper = grp.displayLabel.toUpperCase();
          const matchedPt =
            pts.find(
              (p) =>
                p.label.toUpperCase() === targetUpper ||
                (targetUpper === 'GND' && isGroundName(p.label)) ||
                (targetUpper === 'VDD' && isSupplyName(p.label))
            ) ?? pts[0];
          return {
            netId: `net-${r}`,
            netName: rootToNetName.get(r)!,
            cx: matchedPt ? matchedPt.x : (bb.x1 + bb.x2) / 2,
            cy: matchedPt ? matchedPt.y : (bb.y1 + bb.y2) / 2,
            bbox: bb,
          };
        }),
      });
    }
  }

  const shortedLabels = buildShortedLabelIssues(
    sortedRoots,
    rootLabelPoints,
    rootToNetName,
    rootBbox,
    (r) => `net-${r}`
  );

  const netMap = new Map<number, ExtractedNet>();
  const netByName = new Map<string, ExtractedNet>();
  for (const r of sortedRoots) {
    const rPieces = rootPieces.get(r)!;
    const name = rootToNetName.get(r)!;
    const isGround = name === '0';
    const isSupply = isSupplyName(name);
    const isLabeled = (rootLabels.get(r)?.length ?? 0) > 0;

    let totalCapFf = 0;
    const layerBreakdown: ExtractedNet['layerBreakdown'] = {};
    const tiles: ExtractedNet['tiles'] = [];

    for (const p of rPieces) {
      const w = p.x2 - p.x1;
      const h = p.y2 - p.y1;
      const areaL2 = w * h;
      const perimL = 2 * (w + h);
      const lDef = getLayerDefSafe(tech, p.origLayer);
      const capFf =
        (areaL2 * lambda2Um2 * lDef.areaCapAfPerUm2 +
          perimL * lambdaUm * lDef.perimCapAfPerUm) /
        1000;
      totalCapFf += capFf;

      const cur = layerBreakdown[p.origLayer] || {
        areaLambda2: 0,
        perimLambda: 0,
        capFf: 0,
      };
      cur.areaLambda2 += areaL2;
      cur.perimLambda += perimL;
      cur.capFf += capFf;
      layerBreakdown[p.origLayer] = cur;

      tiles.push({
        layer: p.origLayer,
        x1: p.x1,
        y1: p.y1,
        x2: p.x2,
        y2: p.y2,
      });
    }

    const netObj: ExtractedNet = {
      id: `net-${r}`,
      name,
      originalLabel: rootOriginalLabel.get(r),
      isGround,
      isSupply,
      isLabeled,
      totalCapFf: Number(totalCapFf.toFixed(3)),
      layerBreakdown,
      tiles,
      connectedTerminals: [],
    };
    netMap.set(r, netObj);
    netByName.set(name, netObj);
  }

  // 5. Extract MOSFETs from rawChannels (limit to 2,000 devices max for UI responsiveness)
  const mosfets: ExtractedMosfet[] = [];
  const polySm = layerSpatial.get('poly');
  const nwSm = layerSpatial.get('nwell');
  const taggedPolyFast = boxes.filter(
    (b) => (b.layer === 'ndiff' || b.layer === 'pdiff' || b.layer === 'poly') && b.pdkModelName
  );

  rawChannels.slice(0, 2000).forEach((ch, idx) => {
    const cb = ch.bbox;
    const sdLayer: CondLayer = ch.type === 'nmos' ? 'ndiff_sd' : 'pdiff_sd';
    const sdSm = layerSpatial.get(sdLayer);

    // Find gate net from overlapping poly piece
    let gateNet = 'FLOATING_GATE';
    if (polySm) {
      const cands = polySm.grid.queryIndices(cb, 0);
      for (let ci = 0; ci < cands.length; ci++) {
        const pp = polySm.list[cands[ci]];
        if (rectsOverlapStrict(cb, pp)) {
          gateNet = rootToNetName.get(findRoot(pp.idx)) || gateNet;
          break;
        }
      }
    }

    // Find adjacent S/D pieces touching the channel edges
    const sdTouching: SpatialPiece[] = [];
    if (sdSm) {
      const cands = sdSm.grid.queryIndices(cb, 0);
      for (let ci = 0; ci < cands.length; ci++) {
        const sp = sdSm.list[cands[ci]];
        if (rectsTouchOrOverlap(cb, sp)) {
          sdTouching.push(sp);
        }
      }
    }

    // Determine W & L from channel contact edge orientation
    const cw = cb.x2 - cb.x1;
    const chH = cb.y2 - cb.y1;
    const hasLeftRight = sdTouching.some(
      (s) => (s.x2 === cb.x1 || s.x1 === cb.x2) && Math.min(s.y2, cb.y2) > Math.max(s.y1, cb.y1)
    );
    const lLambda = hasLeftRight ? cw : chH;
    const wLambda = hasLeftRight ? chH : cw;

    const sdNetSet: Array<{ net: string; areaL2: number; perimL: number }> = [];
    for (const sp of sdTouching) {
      const nName = rootToNetName.get(findRoot(sp.idx)) || 'FLOATING_SD';
      const a = (sp.x2 - sp.x1) * (sp.y2 - sp.y1);
      const p = 2 * (sp.x2 - sp.x1 + (sp.y2 - sp.y1));
      const existing = sdNetSet.find((x) => x.net === nName);
      if (existing) {
        existing.areaL2 += a;
        existing.perimL += p;
      } else {
        sdNetSet.push({ net: nName, areaL2: a, perimL: p });
      }
    }

    let drainNet = sdNetSet[0]?.net || 'FLOATING_D';
    let sourceNet = sdNetSet[1]?.net || sdNetSet[0]?.net || 'FLOATING_S';
    let adL2 = sdNetSet[0]?.areaL2 || wLambda * 3;
    let asL2 = sdNetSet[1]?.areaL2 || adL2;
    let pdL = sdNetSet[0]?.perimL || 2 * wLambda + 6;
    let psL = sdNetSet[1]?.perimL || pdL;

    // Canonicalize supply/ground as Source
    if (
      (ch.type === 'nmos' && drainNet === '0' && sourceNet !== '0') ||
      (ch.type === 'pmos' && isSupplyName(drainNet) && !isSupplyName(sourceNet))
    ) {
      [drainNet, sourceNet] = [sourceNet, drainNet];
      [adL2, asL2] = [asL2, adL2];
      [pdL, psL] = [psL, pdL];
    }

    // Determine Bulk net (N-Well for PMOS, Substrate 0 for NMOS)
    let bulkNet = ch.type === 'nmos' ? '0' : 'VDD';
    if (ch.type === 'pmos' && nwSm) {
      const cands = nwSm.grid.queryIndices(cb, 0);
      for (let ci = 0; ci < cands.length; ci++) {
        const nwp = nwSm.list[cands[ci]];
        if (rectsOverlapStrict(cb, nwp)) {
          bulkNet = rootToNetName.get(findRoot(nwp.idx)) || 'VDD';
          break;
        }
      }
    }

    const mId = `M${idx + 1}`;
    const nearbyHvOx =
      hvOxBoxes.length > 0
        ? hvOxGrid.queryIndices(cb, 0).map((hi) => hvOxBoxes[hi])
        : hvOxBoxes;
    const modelName = resolveMosfetModelName(ch.type, cb, nearbyHvOx, tech, taggedPolyFast);

    mosfets.push({
      id: mId,
      type: ch.type,
      modelName,
      drainNet,
      gateNet,
      sourceNet,
      bulkNet,
      wLambda,
      lLambda,
      wUm: Number((wLambda * lambdaUm).toFixed(3)),
      lUm: Number((lLambda * lambdaUm).toFixed(3)),
      adLambda2: Math.round(adL2),
      asLambda2: Math.round(asL2),
      pdLambda: Math.round(pdL),
      psLambda: Math.round(psL),
      adUm2: Number((adL2 * lambda2Um2).toFixed(4)),
      asUm2: Number((asL2 * lambda2Um2).toFixed(4)),
      pdUm: Number((pdL * lambdaUm).toFixed(3)),
      psUm: Number((psL * lambdaUm).toFixed(3)),
      channelBbox: cb,
      warnings: [],
    });

    const addTerm = (netName: string, term: string) => {
      const n = netByName.get(netName);
      if (n && n.connectedTerminals.length < 32) {
        n.connectedTerminals.push(`${mId}.${term}`);
      }
    };
    addTerm(drainNet, 'D');
    addTerm(gateNet, 'G');
    addTerm(sourceNet, 'S');
  });

  // 6. Fast essential DRC checks (capped at 100 violations for large GDS files)
  //    Merged-polygon MIN_WIDTH: GDSII L/T/U/stepped BOUNDARY shapes are decomposed into abutting
  //    scanline strips (e.g. 111λ×2λ + 111λ×2λ + 111λ×5λ = 111λ×9λ solid metal bus). Always verify
  //    width against the union of touching/overlapping same-layer shapes before flagging MIN_WIDTH!
  const drcViolations: DrcViolation[] = [
    ...buildShortedLabelDrcErrors(shortedLabels, lang),
    ...buildSplitNetDrcWarnings(splitNets, lang),
  ];

  const narrowCandidates: LayoutBox[] = [];
  const layersWithNarrow = new Set<LayerId>();
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const lDef = getLayerDefSafe(tech, b.layer);
    if (lDef.minWidthLambda > 0 && (b.x2 - b.x1 < lDef.minWidthLambda || b.y2 - b.y1 < lDef.minWidthLambda)) {
      narrowCandidates.push(b);
      layersWithNarrow.add(b.layer);
    }
  }

  if (narrowCandidates.length > 0) {
    const isGenericFallbackRules = tech.drcRuleSource === 'generic-fallback';
    const rawLayerGrids = new Map<LayerId, { list: LayoutBox[]; grid: SpatialRectGrid<LayoutBox> }>();
    for (const lid of layersWithNarrow) {
      const list: LayoutBox[] = [];
      for (let i = 0; i < boxes.length; i++) {
        if (boxes[i].layer === lid) list.push(boxes[i]);
      }
      rawLayerGrids.set(lid, { list, grid: new SpatialRectGrid(list) });
    }

    const boxesShareEdgeOrArea = (a: Rect, c: Rect): boolean => {
      const ox = Math.min(a.x2, c.x2) - Math.max(a.x1, c.x1);
      const oy = Math.min(a.y2, c.y2) - Math.max(a.y1, c.y1);
      return ox >= 0 && oy >= 0 && (ox > 0 || oy > 0);
    };

    const reportedWidthKeys = new Set<string>();

    for (let ci = 0; ci < narrowCandidates.length; ci++) {
      if (drcViolations.length >= 100) break;
      const b = narrowCandidates[ci];
      const lDef = getLayerDefSafe(tech, b.layer);
      const minW = lDef.minWidthLambda;
      const rawW = b.x2 - b.x1;
      const rawH = b.y2 - b.y1;
      const entry = rawLayerGrids.get(b.layer)!;

      // Gather touching/overlapping same-layer neighbors within 2 BFS hops (bounded for O(1) cost)
      const padWin: Rect = {
        x1: b.x1 - minW * 2,
        y1: b.y1 - minW * 2,
        x2: b.x2 + minW * 2,
        y2: b.y2 + minW * 2,
      };
      const cluster: LayoutBox[] = [b];
      const seenIds = new Set<string>([b.id]);
      let frontier: LayoutBox[] = [b];
      for (let hop = 0; hop < 2 && frontier.length > 0 && cluster.length < 64; hop++) {
        const nextFrontier: LayoutBox[] = [];
        for (let fi = 0; fi < frontier.length && cluster.length < 64; fi++) {
          const cur = frontier[fi];
          const nbrIdx = entry.grid.queryIndices(cur, 0);
          for (let ni = 0; ni < nbrIdx.length && cluster.length < 64; ni++) {
            const cand = entry.list[nbrIdx[ni]];
            if (seenIds.has(cand.id)) continue;
            if (!boxesShareEdgeOrArea(cur, cand)) continue;
            if (cand.x2 <= padWin.x1 || cand.x1 >= padWin.x2 || cand.y2 <= padWin.y1 || cand.y1 >= padWin.y2) {
              continue;
            }
            seenIds.add(cand.id);
            cluster.push(cand);
            nextFrontier.push(cand);
          }
        }
        frontier = nextFrontier;
      }

      let failed = false;
      let actualMinW = Math.min(rawW, rawH);

      if (cluster.length === 1) {
        // Isolated polygon: raw dimensions are exact
        failed = true;
      } else {
        // Exact 2D local coordinate compression of clipped cluster inside [b - minW, b + minW]
        const clipWin: Rect = {
          x1: b.x1 - minW,
          y1: b.y1 - minW,
          x2: b.x2 + minW,
          y2: b.y2 + minW,
        };
        const clipped: Rect[] = [];
        const xSet = new Set<number>([b.x1, b.x2]);
        const ySet = new Set<number>([b.y1, b.y2]);
        for (let k = 0; k < cluster.length; k++) {
          const r = cluster[k];
          const rx1 = Math.max(clipWin.x1, r.x1);
          const ry1 = Math.max(clipWin.y1, r.y1);
          const rx2 = Math.min(clipWin.x2, r.x2);
          const ry2 = Math.min(clipWin.y2, r.y2);
          if (rx2 > rx1 && ry2 > ry1) {
            clipped.push({ x1: rx1, y1: ry1, x2: rx2, y2: ry2 });
            xSet.add(rx1);
            xSet.add(rx2);
            ySet.add(ry1);
            ySet.add(ry2);
          }
        }
        const lxs = Array.from(xSet).sort((u, v) => u - v);
        const lys = Array.from(ySet).sort((u, v) => u - v);
        const lnx = lxs.length - 1;
        const lny = lys.length - 1;

        if (lnx > 0 && lny > 0 && lnx * lny <= 16384) {
          const grid = new Uint8Array(lnx * lny);
          for (let k = 0; k < clipped.length; k++) {
            const r = clipped[k];
            for (let ix = 0; ix < lnx; ix++) {
              if (lxs[ix] < r.x1 || lxs[ix + 1] > r.x2) continue;
              const colOff = ix * lny;
              for (let iy = 0; iy < lny; iy++) {
                if (lys[iy] >= r.y1 && lys[iy + 1] <= r.y2) {
                  grid[colOff + iy] = 1;
                }
              }
            }
          }

          // Inspect only sub-tiles inside b
          const bIxStart = lxs.indexOf(b.x1);
          const bIxEnd = lxs.indexOf(b.x2);
          const bIyStart = lys.indexOf(b.y1);
          const bIyEnd = lys.indexOf(b.y2);
          let worstSpan = Infinity;

          for (let ix = bIxStart; ix < bIxEnd; ix++) {
            const tileDx = lxs[ix + 1] - lxs[ix];
            for (let iy = bIyStart; iy < bIyEnd; iy++) {
              if (!grid[ix * lny + iy]) continue;
              const tileDy = lys[iy + 1] - lys[iy];

              let lI = ix;
              while (lI > 0 && grid[(lI - 1) * lny + iy]) lI--;
              let rI = ix;
              while (rI + 1 < lnx && grid[(rI + 1) * lny + iy]) rI++;
              const hSpan = lxs[rI + 1] - lxs[lI];

              let bJ = iy;
              while (bJ > 0 && grid[ix * lny + (bJ - 1)]) bJ--;
              let tJ = iy;
              while (tJ + 1 < lny && grid[ix * lny + (tJ + 1)]) tJ++;
              const vSpan = lys[tJ + 1] - lys[bJ];

              if (hSpan < minW || vSpan < minW) {
                // On layer-only imported GDS stacks with integer-λ snapping, ignore <=1λ edge
                // quantization jogs along wide (>= 2*minW) abutting polygons.
                if (isGenericFallbackRules) {
                  const isTinyQuantJogH = vSpan < minW && hSpan >= minW * 2 && tileDx <= 1;
                  const isTinyQuantJogV = hSpan < minW && vSpan >= minW * 2 && tileDy <= 1;
                  if (isTinyQuantJogH || isTinyQuantJogV) continue;
                }
                const localMin = Math.min(hSpan, vSpan);
                if (localMin < worstSpan) worstSpan = localMin;
                failed = true;
              }
            }
          }

          if (failed && Number.isFinite(worstSpan)) {
            actualMinW = worstSpan;
          }
        }
      }

      if (failed) {
        const dedupKey = `${b.layer}:${b.x1}:${b.y1}:${b.x2}:${b.y2}`;
        if (reportedWidthKeys.has(dedupKey)) continue;
        reportedWidthKeys.add(dedupKey);
        const dimLabel =
          cluster.length === 1
            ? `${rawW}λ×${rawH}λ`
            : `${actualMinW}λ (merged)`;
        drcViolations.push({
          id: `drc-w-${drcViolations.length}`,
          ruleCode: 'MIN_WIDTH',
          title:
            lang === 'en'
              ? `${getLayerDisplayName(lDef, lang)} Minimum Width`
              : `${getLayerDisplayName(lDef, lang)} Minimum Genişlik`,
          message:
            lang === 'en'
              ? `${getLayerDisplayName(lDef, lang)} size (${dimLabel}) is below minimum width ${minW}λ.`
              : `${getLayerDisplayName(lDef, lang)} ölçüsü (${dimLabel}) minimum genişlik olan ${minW}λ değerinden küçük.`,
          severity: 'error',
          bbox: { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 },
        });
      }
    }
  }

  // Check PMOS N-Well presence in fast mode
  for (const m of mosfets) {
    if (drcViolations.length >= 100) break;
    if (m.type === 'pmos') {
      const inNw = nwellGrid.hasMatch(m.channelBbox, (nw) =>
        rectsOverlapStrict(m.channelBbox, nw)
      );
      if (!inNw) {
        drcViolations.push({
          id: `drc-nw-${m.id}`,
          ruleCode: 'PMOS_NWELL',
          title: lang === 'en' ? 'PMOS Outside N-Well' : 'N-Well Dışında PMOS',
          message:
            lang === 'en'
              ? `${m.id} (PMOS) must be enclosed inside an N-Well.`
              : `${m.id} (PMOS) bir N-Well kuyusunun içinde olmalıdır.`,
          severity: 'error',
          bbox: m.channelBbox,
        });
      }
    }
  }

  const nets = Array.from(netMap.values()).sort((a, b) => {
    if (a.isSupply) return -1;
    if (b.isSupply) return 1;
    if (a.isGround) return -1;
    if (b.isGround) return 1;
    if (a.isLabeled !== b.isLabeled) return a.isLabeled ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  drcViolations.push(...buildSubstrateTapDrcErrors(boxes, nets, lang));

  const passives = extractLayoutPassives(boxes, nets, tech);
  return { mosfets, passives, nets, drcViolations, splitNets, shortedLabels };
}

export function extractLayout(
  rawBoxes: LayoutBox[],
  labels: LayoutLabel[],
  tech: TechFile,
  lang: Language = 'en'
): ExtractionResult {
  const boxes = rawBoxes
    .map(normalizeBox)
    .filter((b) => b.x2 > b.x1 && b.y2 > b.y1);

  if (boxes.length === 0) {
    return { mosfets: [], passives: [], nets: [], drcViolations: [] };
  }

  // 1. Coordinate compression across all boxes
  const xSet = new Set<number>();
  const ySet = new Set<number>();
  for (const b of boxes) {
    xSet.add(b.x1);
    xSet.add(b.x2);
    ySet.add(b.y1);
    ySet.add(b.y2);
  }
  const xs = Array.from(xSet).sort((a, b) => a - b);
  const ys = Array.from(ySet).sort((a, b) => a - b);

  const nx = xs.length - 1;
  const ny = ys.length - 1;

  if (nx <= 0 || ny <= 0) {
    return { mosfets: [], passives: [], nets: [], drcViolations: [] };
  }

  // Switch automatically to fast O(N) spatial extractor when layout complexity exceeds safe dense-grid limits
  if (boxes.length > 160 || nx * ny > 8000) {
    return extractLayoutFastSpatial(boxes, labels, tech, lang);
  }

  const hasLayer: Record<string, boolean[][]> = {};
  for (const l of LAYER_ORDER) {
    hasLayer[l] = Array.from({ length: nx }, () => Array(ny).fill(false));
  }
  for (const b of boxes) {
    if (!hasLayer[b.layer]) {
      hasLayer[b.layer] = Array.from({ length: nx }, () => Array(ny).fill(false));
    }
  }
  const hasCondPoly: boolean[][] = Array.from({ length: nx }, () => Array(ny).fill(false));
  const anyDummyFill = boxes.some(isFloatingDummyFillBox);
  const hasRealLayer: Record<string, boolean[][]> | null = anyDummyFill ? {} : null;
  if (hasRealLayer) {
    for (const l of Object.keys(hasLayer)) {
      hasRealLayer[l] = Array.from({ length: nx }, () => Array(ny).fill(false));
    }
  }

  for (const b of boxes) {
    const isDummy = anyDummyFill && isFloatingDummyFillBox(b);
    for (let i = 0; i < nx; i++) {
      if (xs[i] >= b.x1 && xs[i + 1] <= b.x2) {
        for (let j = 0; j < ny; j++) {
          if (ys[j] >= b.y1 && ys[j + 1] <= b.y2) {
            hasLayer[b.layer][i][j] = true;
            if (hasRealLayer && !isDummy) {
              hasRealLayer[b.layer][i][j] = true;
            }
            if (b.layer === 'poly' && !b.isResistorBody) {
              hasCondPoly[i][j] = true;
            }
          }
        }
      }
    }
  }

  // Derived semiconductor masks on tiles (including pure mask-driven SalBlock / High-R resistor cuts!)
  const isNmosChan: boolean[][] = Array.from({ length: nx }, () => Array(ny).fill(false));
  const isPmosChan: boolean[][] = Array.from({ length: nx }, () => Array(ny).fill(false));
  const hasCond: Record<CondLayer, boolean[][]> = {} as Record<CondLayer, boolean[][]>;
  for (const cl of CONDUCTING_LAYERS) {
    hasCond[cl] = Array.from({ length: nx }, () => Array(ny).fill(false));
  }

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const isResMask = Boolean(hasLayer.res_high?.[i]?.[j] || hasLayer.res_xhigh?.[i]?.[j]);
      const nd = hasLayer.ndiff[i][j];
      const pd = hasLayer.pdiff[i][j];
      const po = hasCondPoly[i][j] && !isResMask;
      const isPolyAtTile = hasLayer.poly[i][j];

      isNmosChan[i][j] = nd && po;
      isPmosChan[i][j] = pd && po;

      hasCond.nwell[i][j] = hasLayer.nwell[i][j] && !(isResMask && !isPolyAtTile);
      hasCond.ndiff_sd[i][j] = nd && !po && !isResMask;
      hasCond.pdiff_sd[i][j] = pd && !po && !isResMask;
      hasCond.ntap[i][j] = hasLayer.ntap[i][j];
      hasCond.ptap[i][j] = hasLayer.ptap[i][j];
      hasCond.poly[i][j] = po;
      hasCond.contact[i][j] = hasLayer.contact[i][j];
      hasCond.metal1[i][j] = hasLayer.metal1[i][j];
      hasCond.via1[i][j] = hasLayer.via1[i][j];
      hasCond.metal2[i][j] = hasLayer.metal2[i][j];
      hasCond.via2[i][j] = hasLayer.via2[i][j];
      hasCond.metal3[i][j] = hasLayer.metal3[i][j];
      hasCond.via3[i][j] = hasLayer.via3[i][j];
      hasCond.metal4[i][j] = hasLayer.metal4[i][j];
      hasCond.via4[i][j] = hasLayer.via4[i][j];
      hasCond.metal5[i][j] = hasLayer.metal5[i][j];
      hasCond.via5[i][j] = hasLayer.via5[i][j];
      hasCond.metal6[i][j] = hasLayer.metal6[i][j];
    }
  }

  // 2. Identify contiguous active S/D diffusion islands BEFORE vertical via/contact connections
  const diffIslandDS = new DisjointSet();
  const diffTileKey = (type: 'ndiff_sd' | 'pdiff_sd', i: number, j: number) =>
    `${type}:${i}:${j}`;

  for (const dType of ['ndiff_sd', 'pdiff_sd'] as const) {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        if (!hasCond[dType][i][j]) continue;
        const k = diffTileKey(dType, i, j);
        diffIslandDS.makeSet(k);
        if (i + 1 < nx && hasCond[dType][i + 1][j]) {
          diffIslandDS.union(k, diffTileKey(dType, i + 1, j));
        }
        if (j + 1 < ny && hasCond[dType][i][j + 1]) {
          diffIslandDS.union(k, diffTileKey(dType, i, j + 1));
        }
      }
    }
  }

  // Compute Area (in lambda^2) and Sidewall Perimeter (excluding gate edge, in lambda) for each diff island
  const diffIslandGeometry = new Map<
    string,
    { areaLambda2: number; perimLambda: number; attachedChannelCount: number }
  >();

  for (const dType of ['ndiff_sd', 'pdiff_sd'] as const) {
    const isChan = dType === 'ndiff_sd' ? isNmosChan : isPmosChan;
    for (let i = 0; i < nx; i++) {
      const dx = xs[i + 1] - xs[i];
      for (let j = 0; j < ny; j++) {
        if (!hasCond[dType][i][j]) continue;
        const dy = ys[j + 1] - ys[j];
        const root = diffIslandDS.find(diffTileKey(dType, i, j));
        let geom = diffIslandGeometry.get(root);
        if (!geom) {
          geom = { areaLambda2: 0, perimLambda: 0, attachedChannelCount: 0 };
          diffIslandGeometry.set(root, geom);
        }
        geom.areaLambda2 += dx * dy;

        if (i === 0 || (!hasCond[dType][i - 1][j] && !isChan[i - 1][j])) {
          geom.perimLambda += dy;
        }
        if (i === nx - 1 || (!hasCond[dType][i + 1][j] && !isChan[i + 1][j])) {
          geom.perimLambda += dy;
        }
        if (j === 0 || (!hasCond[dType][i][j - 1] && !isChan[i][j - 1])) {
          geom.perimLambda += dx;
        }
        if (j === ny - 1 || (!hasCond[dType][i][j + 1] && !isChan[i][j + 1])) {
          geom.perimLambda += dx;
        }
      }
    }
  }

  // 3. Build Global Electrical Connectivity Graph (Union-Find)
  const netDS = new DisjointSet();
  const netNodeKey = (cl: CondLayer, i: number, j: number) => `${cl}:${i}:${j}`;

  for (const cl of CONDUCTING_LAYERS) {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        if (!hasCond[cl][i][j]) continue;
        const key = netNodeKey(cl, i, j);
        netDS.makeSet(key);
        if (i + 1 < nx && hasCond[cl][i + 1][j]) {
          netDS.union(key, netNodeKey(cl, i + 1, j));
        }
        if (j + 1 < ny && hasCond[cl][i][j + 1]) {
          netDS.union(key, netNodeKey(cl, i, j + 1));
        }
      }
    }
  }

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      if (hasCond.contact[i][j]) {
        const cKey = netNodeKey('contact', i, j);
        if (hasCond.metal1[i][j]) netDS.union(cKey, netNodeKey('metal1', i, j));
        if (hasCond.ndiff_sd[i][j]) netDS.union(cKey, netNodeKey('ndiff_sd', i, j));
        if (hasCond.pdiff_sd[i][j]) netDS.union(cKey, netNodeKey('pdiff_sd', i, j));
        if (hasCond.ntap[i][j]) netDS.union(cKey, netNodeKey('ntap', i, j));
        if (hasCond.ptap[i][j]) netDS.union(cKey, netNodeKey('ptap', i, j));
        if (hasCond.poly[i][j] && !isNmosChan[i][j] && !isPmosChan[i][j]) {
          netDS.union(cKey, netNodeKey('poly', i, j));
        }
      }

      if (hasCond.via1[i][j]) {
        const vKey = netNodeKey('via1', i, j);
        if (hasCond.metal1[i][j]) netDS.union(vKey, netNodeKey('metal1', i, j));
        if (hasCond.metal2[i][j]) netDS.union(vKey, netNodeKey('metal2', i, j));
      }
      if (hasCond.via2[i][j]) {
        const vKey = netNodeKey('via2', i, j);
        if (hasCond.metal2[i][j]) netDS.union(vKey, netNodeKey('metal2', i, j));
        if (hasCond.metal3[i][j]) netDS.union(vKey, netNodeKey('metal3', i, j));
      }
      if (hasCond.via3[i][j]) {
        const vKey = netNodeKey('via3', i, j);
        if (hasCond.metal3[i][j]) netDS.union(vKey, netNodeKey('metal3', i, j));
        if (hasCond.metal4[i][j]) netDS.union(vKey, netNodeKey('metal4', i, j));
      }
      if (hasCond.via4[i][j]) {
        const vKey = netNodeKey('via4', i, j);
        if (hasCond.metal4[i][j]) netDS.union(vKey, netNodeKey('metal4', i, j));
        if (hasCond.metal5[i][j]) netDS.union(vKey, netNodeKey('metal5', i, j));
      }
      if (hasCond.via5[i][j]) {
        const vKey = netNodeKey('via5', i, j);
        if (hasCond.metal5[i][j]) netDS.union(vKey, netNodeKey('metal5', i, j));
        if (hasCond.metal6[i][j]) netDS.union(vKey, netNodeKey('metal6', i, j));
      }

      if (hasCond.ntap[i][j] && hasCond.nwell[i][j]) {
        netDS.union(netNodeKey('ntap', i, j), netNodeKey('nwell', i, j));
      }
    }
  }

  // 4. Resolve Labels to Electrical Nets
  const rootLabels = new Map<string, string[]>();
  const rootLabelPoints = new Map<string, Array<{ label: string; x: number; y: number }>>();
  const rootHasTopPrimaryTile = new Set<string>();

  const condPriorityForLayer: Partial<Record<LayerId, CondLayer[]>> = {
    metal6: ['metal6', 'via5', 'metal5'],
    via5: ['via5', 'metal6', 'metal5'],
    metal5: ['metal5', 'via4', 'metal4', 'via5', 'metal6'],
    via4: ['via4', 'metal5', 'metal4'],
    metal4: ['metal4', 'via3', 'metal3', 'via4', 'metal5'],
    via3: ['via3', 'metal4', 'metal3'],
    metal3: ['metal3', 'via2', 'metal2', 'via3', 'metal4'],
    via2: ['via2', 'metal3', 'metal2'],
    metal2: ['metal2', 'via1', 'metal1', 'via2', 'metal3'],
    via1: ['via1', 'metal2', 'metal1'],
    metal1: ['metal1', 'contact', 'poly', 'ndiff_sd', 'pdiff_sd', 'ntap', 'ptap'],
    contact: ['contact', 'metal1', 'poly', 'ndiff_sd', 'pdiff_sd', 'ntap', 'ptap'],
    poly: ['poly', 'contact', 'metal1'],
    ndiff: ['ndiff_sd', 'contact', 'metal1'],
    pdiff: ['pdiff_sd', 'contact', 'metal1'],
    ntap: ['ntap', 'nwell', 'contact', 'metal1'],
    ptap: ['ptap', 'contact', 'metal1'],
    nwell: ['nwell', 'ntap'],
  };

  for (const lbl of labels) {
    const cleanText = lbl.text.trim();
    if (!cleanText) continue;

    let matchedRoot: string | null = null;
    // Top-down signal priority fallback (highest metal -> poly -> diff -> well last)
    const topDownFallback: CondLayer[] = [
      'metal6',
      'via5',
      'metal5',
      'via4',
      'metal4',
      'via3',
      'metal3',
      'via2',
      'metal2',
      'via1',
      'metal1',
      'contact',
      'poly',
      'ndiff_sd',
      'pdiff_sd',
      'ntap',
      'ptap',
      'nwell',
    ];
    const candidateLayers = [
      ...(condPriorityForLayer[lbl.layer] || []),
      ...topDownFallback,
    ];

    for (const cl of candidateLayers) {
      if (matchedRoot) break;
      for (let i = 0; i < nx; i++) {
        if (lbl.x < xs[i] || lbl.x > xs[i + 1]) continue;
        for (let j = 0; j < ny; j++) {
          if (lbl.y < ys[j] || lbl.y > ys[j + 1]) continue;
          if (hasCond[cl][i][j]) {
            matchedRoot = netDS.find(netNodeKey(cl, i, j));
            break;
          }
        }
        if (matchedRoot) break;
      }
    }

    if (matchedRoot) {
      const list = rootLabels.get(matchedRoot) || [];
      if (!list.includes(cleanText)) {
        list.push(cleanText);
      }
      rootLabels.set(matchedRoot, list);
      const pts = rootLabelPoints.get(matchedRoot) || [];
      pts.push({ label: cleanText, x: lbl.x, y: lbl.y });
      rootLabelPoints.set(matchedRoot, pts);
      if (!cleanText.includes(':') && !lbl.groupId?.startsWith('hier:')) {
        rootHasTopPrimaryTile.add(matchedRoot);
      }
    }
  }

  // 5. Collect all unique electrical nets + physical bounding boxes for deterministic ordering
  const allRoots = new Set<string>();
  const rootBbox = new Map<string, Rect>();
  const rootsWithRealGeom = hasRealLayer ? new Set<string>() : null;
  const condToRealLayerKey: Partial<Record<CondLayer, LayerId>> = {
    metal1: 'metal1',
    metal2: 'metal2',
    metal3: 'metal3',
    metal4: 'metal4',
    metal5: 'metal5',
    metal6: 'metal6',
  };
  for (const cl of CONDUCTING_LAYERS) {
    const realMetalKey = condToRealLayerKey[cl];
    for (let i = 0; i < nx; i++) {
      const rx1 = xs[i];
      const rx2 = xs[i + 1];
      for (let j = 0; j < ny; j++) {
        if (!hasCond[cl][i][j]) continue;
        const r = netDS.find(netNodeKey(cl, i, j));
        allRoots.add(r);
        if (rootsWithRealGeom) {
          if (!realMetalKey || hasRealLayer![realMetalKey]?.[i]?.[j]) {
            rootsWithRealGeom.add(r);
          }
        }
        const ry1 = ys[j];
        const ry2 = ys[j + 1];
        const bb = rootBbox.get(r);
        if (!bb) {
          rootBbox.set(r, { x1: rx1, y1: ry1, x2: rx2, y2: ry2 });
        } else {
          if (rx1 < bb.x1) bb.x1 = rx1;
          if (ry1 < bb.y1) bb.y1 = ry1;
          if (rx2 > bb.x2) bb.x2 = rx2;
          if (ry2 > bb.y2) bb.y2 = ry2;
        }
      }
    }
  }
  if (rootsWithRealGeom) {
    for (const r of Array.from(allRoots)) {
      if (!rootsWithRealGeom.has(r) && (rootLabels.get(r)?.length ?? 0) === 0) {
        allRoots.delete(r);
      }
    }
  }

  // Sort roots deterministically (top-level user labels ALWAYS first, then bottom-left -> top-right)
  const sortedRoots = Array.from(allRoots).sort((a, b) => {
    const topA = rootHasTopPrimaryTile.has(a);
    const topB = rootHasTopPrimaryTile.has(b);
    if (topA !== topB) return topA ? -1 : 1;
    const ba = rootBbox.get(a)!;
    const bb = rootBbox.get(b)!;
    if (ba.y1 !== bb.y1) return ba.y1 - bb.y1;
    if (ba.x1 !== bb.x1) return ba.x1 - bb.x1;
    return a.localeCompare(b);
  });

  const rootToNetName = new Map<string, string>();
  const rootOriginalLabel = new Map<string, string>();
  const usedNetNames = new Set<string>();
  const splitGroups = new Map<
    string,
    { displayLabel: string; isPowerRail: boolean; roots: string[] }
  >();
  let autoNetCounter = 1;

  for (const root of sortedRoots) {
    const lbls = rootLabels.get(root);
    if (!lbls || lbls.length === 0) continue;
    const primary = lbls.filter((l) => !l.includes(':'));
    const pick = primary.length > 0 ? primary : lbls;
    const gndLbl = pick.find(isGroundName);
    const vddLbl = pick.find(isSupplyName);

    let baseName: string;
    let displayLabel: string;
    let isPowerRail = false;
    if (gndLbl) {
      baseName = '0';
      displayLabel = 'GND';
      isPowerRail = true;
    } else if (vddLbl) {
      baseName = 'VDD';
      displayLabel = 'VDD';
      isPowerRail = true;
    } else {
      baseName = pick[0].replace(/\s+/g, '_');
      displayLabel = baseName;
    }

    const isSecondaryOnly = primary.length === 0;
    if (isSecondaryOnly) {
      let candidate = baseName;
      let suffix = 2;
      while (usedNetNames.has(candidate)) {
        candidate = `${baseName}#${suffix++}`;
      }
      rootToNetName.set(root, candidate);
      usedNetNames.add(candidate);
      continue;
    }

    const grpKey = baseName.toUpperCase();
    const grp = splitGroups.get(grpKey);
    if (!grp) {
      splitGroups.set(grpKey, { displayLabel, isPowerRail, roots: [root] });
      rootToNetName.set(root, baseName);
      usedNetNames.add(baseName);
    } else {
      // Physically disconnected island carrying a duplicated label — NEVER virtually connect!
      grp.roots.push(root);
      const prefix = baseName === '0' ? 'GND' : baseName;
      let suffix = grp.roots.length;
      let disambig = `${prefix}#${suffix}`;
      while (usedNetNames.has(disambig)) {
        suffix++;
        disambig = `${prefix}#${suffix}`;
      }
      rootToNetName.set(root, disambig);
      rootOriginalLabel.set(root, displayLabel);
      usedNetNames.add(disambig);
    }
  }

  for (const root of sortedRoots) {
    if (!rootToNetName.has(root)) {
      while (usedNetNames.has(`n${autoNetCounter}`)) autoNetCounter++;
      const name = `n${autoNetCounter++}`;
      rootToNetName.set(root, name);
      usedNetNames.add(name);
    }
  }

  const splitNets: SplitNetIssue[] = [];
  for (const grp of splitGroups.values()) {
    if (grp.roots.length >= 2) {
      splitNets.push({
        label: grp.displayLabel,
        isPowerRail: grp.isPowerRail,
        islands: grp.roots.map((r) => {
          const bb = rootBbox.get(r)!;
          const pts = rootLabelPoints.get(r) || [];
          const targetUpper = grp.displayLabel.toUpperCase();
          const matchedPt =
            pts.find(
              (p) =>
                p.label.toUpperCase() === targetUpper ||
                (targetUpper === 'GND' && isGroundName(p.label)) ||
                (targetUpper === 'VDD' && isSupplyName(p.label))
            ) ?? pts[0];
          return {
            netId: r,
            netName: rootToNetName.get(r)!,
            cx: matchedPt ? matchedPt.x : (bb.x1 + bb.x2) / 2,
            cy: matchedPt ? matchedPt.y : (bb.y1 + bb.y2) / 2,
            bbox: bb,
          };
        }),
      });
    }
  }

  const shortedLabels = buildShortedLabelIssues(
    sortedRoots,
    rootLabelPoints,
    rootToNetName,
    rootBbox,
    (r) => r
  );

  let globalPtapNet = '0';
  let globalNwellNet = 'VDD';
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      if (hasCond.ptap[i][j]) {
        const r = netDS.find(netNodeKey('ptap', i, j));
        const nName = rootToNetName.get(r);
        if (nName) globalPtapNet = nName;
      }
      if (hasCond.nwell[i][j] && hasCond.ntap[i][j]) {
        const r = netDS.find(netNodeKey('nwell', i, j));
        const nName = rootToNetName.get(r);
        if (nName) globalNwellNet = nName;
      }
    }
  }

  // 6. Group Transistor Channels
  interface RawMosfet {
    type: 'nmos' | 'pmos';
    tiles: Array<{ i: number; j: number }>;
    gateRoot: string;
    bulkNet: string;
    inNwell: boolean;
    sdInterfaces: Map<
      string,
      {
        diffIslandRoot: string;
        netRoot: string;
        contactLengthLambda: number;
      }
    >;
    warnings: string[];
  }

  const rawMosfets: RawMosfet[] = [];

  for (const mosType of ['nmos', 'pmos'] as const) {
    const isChan = mosType === 'nmos' ? isNmosChan : isPmosChan;
    const sdCond: 'ndiff_sd' | 'pdiff_sd' =
      mosType === 'nmos' ? 'ndiff_sd' : 'pdiff_sd';
    const visited: boolean[][] = Array.from({ length: nx }, () =>
      Array(ny).fill(false)
    );

    for (let i0 = 0; i0 < nx; i0++) {
      for (let j0 = 0; j0 < ny; j0++) {
        if (!isChan[i0][j0] || visited[i0][j0]) continue;

        const queue: Array<{ i: number; j: number }> = [{ i: i0, j: j0 }];
        visited[i0][j0] = true;
        const tiles: Array<{ i: number; j: number }> = [];

        while (queue.length > 0) {
          const cur = queue.shift()!;
          tiles.push(cur);
          const neighbors = [
            { i: cur.i - 1, j: cur.j },
            { i: cur.i + 1, j: cur.j },
            { i: cur.i, j: cur.j - 1 },
            { i: cur.i, j: cur.j + 1 },
          ];
          for (const nb of neighbors) {
            if (
              nb.i >= 0 &&
              nb.i < nx &&
              nb.j >= 0 &&
              nb.j < ny &&
              isChan[nb.i][nb.j] &&
              !visited[nb.i][nb.j]
            ) {
              visited[nb.i][nb.j] = true;
              queue.push(nb);
            }
          }
        }

        const gateRoot = netDS.find(netNodeKey('poly', i0, j0));
        const inNwell = hasCond.nwell[i0][j0];
        let bulkNet = mosType === 'nmos' ? globalPtapNet : globalNwellNet;
        const warnings: string[] = [];

        if (mosType === 'pmos') {
          if (inNwell) {
            const nwRoot = netDS.find(netNodeKey('nwell', i0, j0));
            bulkNet = rootToNetName.get(nwRoot) || globalNwellNet;
          } else {
            warnings.push(
              lang === 'en'
                ? 'PMOS transistor is placed outside of N-Well!'
                : 'PMOS transistör N-Well (N-Kuyu) dışında çizilmiş!'
            );
          }
        } else if (mosType === 'nmos' && inNwell) {
          warnings.push(
            lang === 'en'
              ? 'NMOS transistor is placed inside N-Well (outside P-Substrate)!'
              : 'NMOS transistör N-Well içine çizilmiş (P-Substrat dışında)!'
          );
        }

        const sdInterfaces = new Map<
          string,
          {
            diffIslandRoot: string;
            netRoot: string;
            contactLengthLambda: number;
          }
        >();

        for (const t of tiles) {
          const dx = xs[t.i + 1] - xs[t.i];
          const dy = ys[t.j + 1] - ys[t.j];

          const checkNeighbor = (ni: number, nj: number, edgeLen: number) => {
            if (ni < 0 || ni >= nx || nj < 0 || nj >= ny) return;
            if (hasCond[sdCond][ni][nj]) {
              const dRoot = diffIslandDS.find(diffTileKey(sdCond, ni, nj));
              const nRoot = netDS.find(netNodeKey(sdCond, ni, nj));
              const existing = sdInterfaces.get(dRoot);
              if (existing) {
                existing.contactLengthLambda += edgeLen;
              } else {
                sdInterfaces.set(dRoot, {
                  diffIslandRoot: dRoot,
                  netRoot: nRoot,
                  contactLengthLambda: edgeLen,
                });
              }
            }
          };

          checkNeighbor(t.i - 1, t.j, dy);
          checkNeighbor(t.i + 1, t.j, dy);
          checkNeighbor(t.i, t.j - 1, dx);
          checkNeighbor(t.i, t.j + 1, dx);
        }

        for (const dRoot of sdInterfaces.keys()) {
          const geom = diffIslandGeometry.get(dRoot);
          if (geom) {
            geom.attachedChannelCount += 1;
          }
        }

        rawMosfets.push({
          type: mosType,
          tiles,
          gateRoot,
          bulkNet,
          inNwell,
          sdInterfaces,
          warnings,
        });
      }
    }
  }

  // 7. Build final ExtractedMosfet list
  const mosfets: ExtractedMosfet[] = [];
  let mosCounter = 1;
  const hvOxBoxesGrid = boxes.filter((b) => b.layer === 'hv_ox');
  const taggedPolyGrid = boxes.filter(
    (b) => (b.layer === 'ndiff' || b.layer === 'pdiff' || b.layer === 'poly') && b.pdkModelName
  );

  const mosfetRoots: Array<{
    id: string;
    drainRoot?: string;
    gateRoot: string;
    sourceRoot?: string;
  }> = [];

  for (const rm of rawMosfets) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let channelAreaLambda2 = 0;

    for (const t of rm.tiles) {
      minX = Math.min(minX, xs[t.i]);
      maxX = Math.max(maxX, xs[t.i + 1]);
      minY = Math.min(minY, ys[t.j]);
      maxY = Math.max(maxY, ys[t.j + 1]);
      channelAreaLambda2 += (xs[t.i + 1] - xs[t.i]) * (ys[t.j + 1] - ys[t.j]);
    }

    const interfaces = Array.from(rm.sdInterfaces.values());
    const term1 = interfaces[0];
    const term2 = interfaces[1] || interfaces[0];

    if (interfaces.length < 2) {
      rm.warnings.push(
        lang === 'en'
          ? 'Source/Drain diffusion found on only one side of the gate channel!'
          : 'Kanalın sadece tek tarafında Source/Drain difüzyonu bulundu (Açık devre kapı)!'
      );
    }

    let wLambda = maxY - minY;
    let lLambda = maxX - minX;

    if (term1 && term2) {
      wLambda = (term1.contactLengthLambda + term2.contactLengthLambda) / 2;
      if (wLambda > 0) {
        lLambda = channelAreaLambda2 / wLambda;
      }
    }

    const gateNet = rootToNetName.get(rm.gateRoot) || 'G_OPEN';
    const net1 = term1 ? rootToNetName.get(term1.netRoot) || 'S_OPEN' : 'OPEN';
    const net2 = term2 ? rootToNetName.get(term2.netRoot) || 'D_OPEN' : 'OPEN';

    let sourceTerm = term1;
    let drainTerm = term2;
    let sourceNet = net1;
    let drainNet = net2;

    if (rm.type === 'nmos') {
      if (isGroundName(net2) && !isGroundName(net1)) {
        sourceTerm = term2;
        drainTerm = term1;
        sourceNet = net2;
        drainNet = net1;
      }
    } else {
      if (isSupplyName(net2) && !isSupplyName(net1)) {
        sourceTerm = term2;
        drainTerm = term1;
        sourceNet = net2;
        drainNet = net1;
      }
    }

    const getIslandMetrics = (islandRoot?: string) => {
      if (!islandRoot) return { area: 0, perim: 0 };
      const g = diffIslandGeometry.get(islandRoot);
      if (!g) return { area: 0, perim: 0 };
      const share = Math.max(1, g.attachedChannelCount);
      return {
        area: Number((g.areaLambda2 / share).toFixed(2)),
        perim: Number((g.perimLambda / share).toFixed(2)),
      };
    };

    const drainMetrics = getIslandMetrics(drainTerm?.diffIslandRoot);
    const sourceMetrics = getIslandMetrics(sourceTerm?.diffIslandRoot);

    const lambdaUm = tech.lambdaUm;
    const wUm = Number((wLambda * lambdaUm).toFixed(4));
    const lUm = Number((lLambda * lambdaUm).toFixed(4));
    const adUm2 = Number((drainMetrics.area * lambdaUm * lambdaUm).toFixed(4));
    const asUm2 = Number((sourceMetrics.area * lambdaUm * lambdaUm).toFixed(4));
    const pdUm = Number((drainMetrics.perim * lambdaUm).toFixed(4));
    const psUm = Number((sourceMetrics.perim * lambdaUm).toFixed(4));

    const mId = `M${mosCounter++}`;
    mosfetRoots.push({
      id: mId,
      drainRoot: drainTerm?.netRoot,
      gateRoot: rm.gateRoot,
      sourceRoot: sourceTerm?.netRoot,
    });
    mosfets.push({
      id: mId,
      type: rm.type,
      modelName: resolveMosfetModelName(
        rm.type,
        { x1: minX, y1: minY, x2: maxX, y2: maxY },
        hvOxBoxesGrid,
        tech,
        taggedPolyGrid
      ),
      drainNet,
      gateNet,
      sourceNet,
      bulkNet: rm.bulkNet,
      wLambda: Number(wLambda.toFixed(2)),
      lLambda: Number(lLambda.toFixed(2)),
      wUm,
      lUm,
      adLambda2: drainMetrics.area,
      asLambda2: sourceMetrics.area,
      pdLambda: drainMetrics.perim,
      psLambda: sourceMetrics.perim,
      adUm2,
      asUm2,
      pdUm,
      psUm,
      channelBbox: { x1: minX, y1: minY, x2: maxX, y2: maxY },
      warnings: rm.warnings,
    });
  }

  // 8. Build ExtractedNet objects
  const condToTechLayer: Record<CondLayer, LayerId> = {
    nwell: 'nwell',
    ndiff_sd: 'ndiff',
    pdiff_sd: 'pdiff',
    ntap: 'ntap',
    ptap: 'ptap',
    poly: 'poly',
    contact: 'contact',
    metal1: 'metal1',
    via1: 'via1',
    metal2: 'metal2',
    via2: 'via2',
    metal3: 'metal3',
    via3: 'via3',
    metal4: 'metal4',
    via4: 'via4',
    metal5: 'metal5',
    via5: 'via5',
    metal6: 'metal6',
  };

  const netMap = new Map<string, ExtractedNet>();
  for (const root of sortedRoots) {
    const name = rootToNetName.get(root)!;
    const lbls = rootLabels.get(root) || [];
    netMap.set(root, {
      id: root,
      name,
      originalLabel: rootOriginalLabel.get(root),
      isGround: isGroundName(name),
      isSupply: isSupplyName(name),
      isLabeled: lbls.length > 0,
      totalCapFf: 0,
      layerBreakdown: {},
      tiles: [],
      connectedTerminals: [],
    });
  }

  const lambdaUm = tech.lambdaUm;
  const lambdaUm2 = lambdaUm * lambdaUm;

  for (const cl of CONDUCTING_LAYERS) {
    const techLayerId = condToTechLayer[cl];
    const layerDef = tech.layers[techLayerId];

    for (let i = 0; i < nx; i++) {
      const dx = xs[i + 1] - xs[i];
      for (let j = 0; j < ny; j++) {
        if (!hasCond[cl][i][j]) continue;
        const isGateTile =
          cl === 'poly' && (isNmosChan[i][j] || isPmosChan[i][j]);

        const dy = ys[j + 1] - ys[j];
        const root = netDS.find(netNodeKey(cl, i, j));
        const netObj = netMap.get(root);
        if (!netObj) continue;

        netObj.tiles.push({
          layer: techLayerId,
          x1: xs[i],
          y1: ys[j],
          x2: xs[i + 1],
          y2: ys[j + 1],
        });

        if (isGateTile) continue;

        const areaL2 = dx * dy;
        let perimL = 0;
        if (i === 0 || !hasCond[cl][i - 1][j]) perimL += dy;
        if (i === nx - 1 || !hasCond[cl][i + 1][j]) perimL += dy;
        if (j === 0 || !hasCond[cl][i][j - 1]) perimL += dx;
        if (j === ny - 1 || !hasCond[cl][i][j + 1]) perimL += dx;

        let bd = netObj.layerBreakdown[techLayerId];
        if (!bd) {
          bd = { areaLambda2: 0, perimLambda: 0, capFf: 0 };
          netObj.layerBreakdown[techLayerId] = bd;
        }
        bd.areaLambda2 += areaL2;
        bd.perimLambda += perimL;

        const areaCapFf =
          (areaL2 * lambdaUm2 * layerDef.areaCapAfPerUm2) / 1000;
        const perimCapFf =
          (perimL * lambdaUm * layerDef.perimCapAfPerUm) / 1000;
        const tileCapFf = areaCapFf + perimCapFf;
        bd.capFf = Number((bd.capFf + tileCapFf).toFixed(4));

        if (
          techLayerId === 'poly' ||
          techLayerId === 'metal1' ||
          techLayerId === 'metal2' ||
          techLayerId === 'metal3' ||
          techLayerId === 'metal4' ||
          techLayerId === 'metal5' ||
          techLayerId === 'metal6'
        ) {
          netObj.totalCapFf = Number((netObj.totalCapFf + tileCapFf).toFixed(4));
        }
      }
    }
  }

  // Attach MOSFET terminals strictly by physical Union-Find root (zero cross-island bleed!)
  for (const mr of mosfetRoots) {
    if (mr.drainRoot) {
      netMap.get(mr.drainRoot)?.connectedTerminals.push(`${mr.id}.D`);
    }
    netMap.get(mr.gateRoot)?.connectedTerminals.push(`${mr.id}.G`);
    if (mr.sourceRoot) {
      netMap.get(mr.sourceRoot)?.connectedTerminals.push(`${mr.id}.S`);
    }
  }

  const nets = Array.from(netMap.values()).sort((a, b) => {
    if (a.isSupply !== b.isSupply) return a.isSupply ? -1 : 1;
    if (a.isGround !== b.isGround) return a.isGround ? -1 : 1;
    if (a.isLabeled !== b.isLabeled) return a.isLabeled ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  // 9. Run Design Rule Checks (DRC) + Shorted-Label ERC + Substrate/Guard-Ring Soft-Connect + Split-Net Warnings
  const drcViolations = [
    ...buildShortedLabelDrcErrors(shortedLabels, lang),
    ...buildSubstrateTapDrcErrors(boxes, nets, lang),
    ...buildSplitNetDrcWarnings(splitNets, lang),
    ...runDrcChecks(
      boxes,
      xs,
      ys,
      hasLayer,
      isNmosChan,
      isPmosChan,
      tech,
      lang
    ),
  ];

  const passives = extractLayoutPassives(boxes, nets, tech);

  return {
    mosfets,
    passives,
    nets,
    drcViolations,
    splitNets,
    shortedLabels,
  };
}

function runDrcChecks(
  boxes: LayoutBox[],
  xs: number[],
  ys: number[],
  hasLayer: Record<LayerId, boolean[][]>,
  isNmosChan: boolean[][],
  isPmosChan: boolean[][],
  tech: TechFile,
  lang: Language
): DrcViolation[] {
  const violations: DrcViolation[] = [];
  let vCount = 1;

  const nx = xs.length - 1;
  const ny = ys.length - 1;

  for (const layerId of Object.keys(hasLayer)) {
    const def = getLayerDefSafe(tech, layerId);
    const lName = getLayerDisplayName(def, lang);
    const minW = def.minWidthLambda;
    if (minW <= 0) continue;

    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        if (!hasLayer[layerId][i][j]) continue;

        let leftI = i;
        while (leftI > 0 && hasLayer[layerId][leftI - 1][j]) leftI--;
        let rightI = i;
        while (rightI + 1 < nx && hasLayer[layerId][rightI + 1][j]) rightI++;
        const horizSpan = xs[rightI + 1] - xs[leftI];

        let botJ = j;
        while (botJ > 0 && hasLayer[layerId][i][botJ - 1]) botJ--;
        let topJ = j;
        while (topJ + 1 < ny && hasLayer[layerId][i][topJ + 1]) topJ++;
        const vertSpan = ys[topJ + 1] - ys[botJ];

        if (horizSpan < minW || vertSpan < minW) {
          const bbox: Rect = {
            x1: xs[leftI],
            y1: ys[botJ],
            x2: xs[rightI + 1],
            y2: ys[topJ + 1],
          };
          const dup = violations.some(
            (v) =>
              v.ruleCode === `WIDTH.${layerId}` &&
              v.bbox.x1 === bbox.x1 &&
              v.bbox.y1 === bbox.y1 &&
              v.bbox.x2 === bbox.x2 &&
              v.bbox.y2 === bbox.y2
          );
          if (!dup) {
            const actualW = Math.min(horizSpan, vertSpan);
            violations.push({
              id: `DRC-${vCount++}`,
              ruleCode: `WIDTH.${layerId}`,
              title:
                lang === 'en'
                  ? `${lName} Min Width Violation`
                  : `${lName} Minimum Genişlik İhlali`,
              message:
                lang === 'en'
                  ? `${lName} width (${actualW}λ) is smaller than the minimum rule (${minW}λ).`
                  : `${lName} genişliği (${actualW}λ), minimum kural olan ${minW}λ değerinden küçük.`,
              severity: 'error',
              bbox,
            });
          }
        }
      }
    }

    const layerBoxes = boxes.filter((b) => b.layer === layerId);
    const minS = def.minSpacingLambda;
    if (minS <= 0 || def.role === 'boundary') continue;

    // Use O(N) spatial bucketing whenever a layer has many shapes (e.g., CMP dummy fill arrays!)
    const useSpatial = layerBoxes.length > 32;
    const cellSz = Math.max(12, minS * 4);
    const spMap = useSpatial ? new Map<string, number[]>() : null;
    if (spMap) {
      for (let idx = 0; idx < layerBoxes.length; idx++) {
        const bx = layerBoxes[idx];
        const gx1 = Math.floor(bx.x1 / cellSz);
        const gx2 = Math.floor(bx.x2 / cellSz);
        const gy1 = Math.floor(bx.y1 / cellSz);
        const gy2 = Math.floor(bx.y2 / cellSz);
        if ((gx2 - gx1 + 1) * (gy2 - gy1 + 1) > 250) {
          let g = spMap.get('G');
          if (!g) {
            g = [];
            spMap.set('G', g);
          }
          g.push(idx);
          continue;
        }
        for (let gx = gx1; gx <= gx2; gx++) {
          for (let gy = gy1; gy <= gy2; gy++) {
            const k = `${gx},${gy}`;
            let arr = spMap.get(k);
            if (!arr) {
              arr = [];
              spMap.set(k, arr);
            }
            arr.push(idx);
          }
        }
      }
    }

    const checkPairSpacing = (a: number, b: number) => {
      const b1 = layerBoxes[a];
      const b2 = layerBoxes[b];

      const sepX = Math.max(0, Math.max(b1.x1 - b2.x2, b2.x1 - b1.x2));
      const sepY = Math.max(0, Math.max(b1.y1 - b2.y2, b2.y1 - b1.y2));

      if (sepX === 0 && sepY === 0) return;

      const dist =
        sepX > 0 && sepY > 0
          ? Math.hypot(sepX, sepY)
          : Math.max(sepX, sepY);

      if (dist > 0 && dist < minS) {
        const gapRect: Rect = {
          x1: Math.min(b1.x2, b2.x2),
          y1: Math.min(b1.y2, b2.y2),
          x2: Math.max(b1.x1, b2.x1),
          y2: Math.max(b1.y1, b2.y1),
        };
        const midX = (gapRect.x1 + gapRect.x2) / 2;
        const midY = (gapRect.y1 + gapRect.y2) / 2;
        let bridged = false;
        if (spMap) {
          const mx = Math.floor(midX / cellSz);
          const my = Math.floor(midY / cellSz);
          const checkList = [
            ...(spMap.get(`${mx},${my}`) || []),
            ...(spMap.get('G') || []),
          ];
          for (let k = 0; k < checkList.length; k++) {
            const other = layerBoxes[checkList[k]];
            if (
              other.x1 <= midX &&
              other.x2 >= midX &&
              other.y1 <= midY &&
              other.y2 >= midY
            ) {
              bridged = true;
              break;
            }
          }
        } else {
          bridged = layerBoxes.some(
            (other) =>
              other.x1 <= midX &&
              other.x2 >= midX &&
              other.y1 <= midY &&
              other.y2 >= midY
          );
        }
        if (!bridged) {
          const dStr = Number(dist.toFixed(1));
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: `SPACE.${layerId}`,
            title:
              lang === 'en'
                ? `${lName} Min Spacing Violation`
                : `${lName} Minimum Boşluk (Spacing) İhlali`,
            message:
              lang === 'en'
                ? `Spacing between two ${lName} shapes (${dStr}λ) is less than minimum ${minS}λ.`
                : `İki ${lName} bölgesi arasındaki mesafe (${dStr}λ), minimum ${minS}λ kuralından az.`,
            severity: 'error',
            bbox: {
              x1: Math.min(b1.x2, b2.x2),
              y1: Math.max(b1.y1, b2.y1),
              x2: Math.max(b1.x1, b2.x1),
              y2: Math.min(b1.y2, b2.y2),
            },
          });
        }
      }
    };

    if (spMap) {
      const globalList = spMap.get('G') || [];
      for (let a = 0; a < layerBoxes.length; a++) {
        const b1 = layerBoxes[a];
        const gx1 = Math.floor((b1.x1 - minS) / cellSz);
        const gx2 = Math.floor((b1.x2 + minS) / cellSz);
        const gy1 = Math.floor((b1.y1 - minS) / cellSz);
        const gy2 = Math.floor((b1.y2 + minS) / cellSz);
        const seen = new Set<number>();
        for (let k = 0; k < globalList.length; k++) {
          const b = globalList[k];
          if (b > a && !seen.has(b)) {
            seen.add(b);
            checkPairSpacing(a, b);
          }
        }
        for (let gx = gx1; gx <= gx2; gx++) {
          for (let gy = gy1; gy <= gy2; gy++) {
            const arr = spMap.get(`${gx},${gy}`);
            if (!arr) continue;
            for (let k = 0; k < arr.length; k++) {
              const b = arr[k];
              if (b > a && !seen.has(b)) {
                seen.add(b);
                checkPairSpacing(a, b);
              }
            }
          }
        }
      }
    } else {
      for (let a = 0; a < layerBoxes.length; a++) {
        for (let b = a + 1; b < layerBoxes.length; b++) {
          checkPairSpacing(a, b);
        }
      }
    }
  }

  // 3. Check Poly Gate Overhang & Diffusion Extension
  const minPolyOverhang = tech.drcRules.polyOverhangDiffLambda;
  const minDiffOverhang = tech.drcRules.diffOverhangPolyLambda;

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      if (!isNmosChan[i][j] && !isPmosChan[i][j]) continue;
      const diffLayer: LayerId = isNmosChan[i][j] ? 'ndiff' : 'pdiff';

      if (j === ny - 1 || !hasLayer[diffLayer][i][j + 1]) {
        let topPolyJ = j;
        while (topPolyJ + 1 < ny && hasLayer.poly[i][topPolyJ + 1]) topPolyJ++;
        const ext = ys[topPolyJ + 1] - ys[j + 1];
        if (ext < minPolyOverhang) {
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: 'OVERHANG.POLY_DIFF',
            title:
              lang === 'en'
                ? 'Poly Gate Overhang Violation'
                : 'Poly Kapı Taşma (Gate Overhang) İhlali',
            message:
              lang === 'en'
                ? `Polysilicon gate must extend at least ${minPolyOverhang}λ beyond diffusion edge (Current: ${ext}λ).`
                : `Polysilicon kapı, difüzyon kenarından dışarı en az ${minPolyOverhang}λ taşmalıdır (Mevcut: ${ext}λ).`,
            severity: 'error',
            bbox: { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[topPolyJ + 1] },
          });
        }
      }
      if (j === 0 || !hasLayer[diffLayer][i][j - 1]) {
        let botPolyJ = j;
        while (botPolyJ > 0 && hasLayer.poly[i][botPolyJ - 1]) botPolyJ--;
        const ext = ys[j] - ys[botPolyJ];
        if (ext < minPolyOverhang) {
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: 'OVERHANG.POLY_DIFF',
            title:
              lang === 'en'
                ? 'Poly Gate Overhang Violation'
                : 'Poly Kapı Taşma (Gate Overhang) İhlali',
            message:
              lang === 'en'
                ? `Polysilicon gate must extend at least ${minPolyOverhang}λ beyond diffusion edge (Current: ${ext}λ).`
                : `Polysilicon kapı, difüzyon kenarından dışarı en az ${minPolyOverhang}λ taşmalıdır (Mevcut: ${ext}λ).`,
            severity: 'error',
            bbox: { x1: xs[i], y1: ys[botPolyJ], x2: xs[i + 1], y2: ys[j + 1] },
          });
        }
      }

      if (i === 0 || !hasLayer.poly[i - 1][j]) {
        let leftDiffI = i;
        while (leftDiffI > 0 && hasLayer[diffLayer][leftDiffI - 1][j]) leftDiffI--;
        const ext = xs[i] - xs[leftDiffI];
        if (ext > 0 && ext < minDiffOverhang) {
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: 'OVERHANG.DIFF_POLY',
            title:
              lang === 'en'
                ? 'Source/Drain Diffusion Extension Violation'
                : 'Source/Drain Difüzyon Uzantısı İhlali',
            message:
              lang === 'en'
                ? `Source/Drain diffusion must extend at least ${minDiffOverhang}λ beyond gate edge (Current: ${ext}λ).`
                : `Source/Drain difüzyonu kapı kenarından en az ${minDiffOverhang}λ uzanmalıdır (Mevcut: ${ext}λ).`,
            severity: 'error',
            bbox: { x1: xs[leftDiffI], y1: ys[j], x2: xs[i], y2: ys[j + 1] },
          });
        }
      }
      if (i === nx - 1 || !hasLayer.poly[i + 1][j]) {
        let rightDiffI = i;
        while (rightDiffI + 1 < nx && hasLayer[diffLayer][rightDiffI + 1][j])
          rightDiffI++;
        const ext = xs[rightDiffI + 1] - xs[i + 1];
        if (ext > 0 && ext < minDiffOverhang) {
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: 'OVERHANG.DIFF_POLY',
            title:
              lang === 'en'
                ? 'Source/Drain Diffusion Extension Violation'
                : 'Source/Drain Difüzyon Uzantısı İhlali',
            message:
              lang === 'en'
                ? `Source/Drain diffusion must extend at least ${minDiffOverhang}λ beyond gate edge (Current: ${ext}λ).`
                : `Source/Drain difüzyonu kapı kenarından en az ${minDiffOverhang}λ uzanmalıdır (Mevcut: ${ext}λ).`,
            severity: 'error',
            bbox: { x1: xs[i + 1], y1: ys[j], x2: xs[rightDiffI + 1], y2: ys[j + 1] },
          });
        }
      }
    }
  }

  // 4. Check P-Diff inside N-Well with minimum enclosure
  const minWellEnc = tech.drcRules.nwellEnclosurePdiffLambda;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      if (!hasLayer.pdiff[i][j]) continue;
      if (!hasLayer.nwell[i][j]) {
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'WELL.PDIFF_OUTSIDE_NWELL',
          title:
            lang === 'en'
              ? 'P+ Diffusion Outside N-Well!'
              : 'P-Diffusion N-Well Dışında!',
          message:
            lang === 'en'
              ? 'P+ Diffusion (PMOS active region) must be placed inside an N-Well.'
              : 'P-Diffusion (PMOS aktif bölgesi) mutlaka bir N-Well (N-Kuyu) içine çizilmelidir.',
          severity: 'error',
          bbox: { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[j + 1] },
        });
      } else {
        let leftW = i;
        while (leftW > 0 && hasLayer.nwell[leftW - 1][j]) leftW--;
        let rightW = i;
        while (rightW + 1 < nx && hasLayer.nwell[rightW + 1][j]) rightW++;
        let botW = j;
        while (botW > 0 && hasLayer.nwell[i][botW - 1]) botW--;
        let topW = j;
        while (topW + 1 < ny && hasLayer.nwell[i][topW + 1]) topW++;

        const encLeft = xs[i] - xs[leftW];
        const encRight = xs[rightW + 1] - xs[i + 1];
        const encBot = ys[j] - ys[botW];
        const encTop = ys[topW + 1] - ys[j + 1];
        const minEnc = Math.min(encLeft, encRight, encBot, encTop);

        if (minEnc < minWellEnc) {
          const bbox = { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[j + 1] };
          const alreadyFlagged = violations.some(
            (v) => v.ruleCode === 'WELL.ENCLOSURE'
          );
          if (!alreadyFlagged) {
            violations.push({
              id: `DRC-${vCount++}`,
              ruleCode: 'WELL.ENCLOSURE',
              title:
                lang === 'en'
                  ? 'N-Well Enclosure Violation'
                  : 'N-Well Kuşatma (Enclosure) İhlali',
              message:
                lang === 'en'
                  ? `N-Well must enclose P+ Diffusion by at least ${minWellEnc}λ on all sides (Current min: ${minEnc}λ).`
                  : `N-Well katmanı P-Diffusion bölgesini her yönden en az ${minWellEnc}λ kuşatmalıdır (Mevcut en dar kenar: ${minEnc}λ).`,
              severity: 'warning',
              bbox,
            });
          }
        }
      }
    }
  }

  // 5. Inter-layer Spacing: N-Well to outside N+ Diffusion & N+ Diff to P+ Diff
  const nwellBoxes = boxes.filter((b) => b.layer === 'nwell');
  const ndiffBoxes = boxes.filter((b) => b.layer === 'ndiff');
  const pdiffBoxes = boxes.filter((b) => b.layer === 'pdiff');

  const minNwellNdiff = tech.drcRules.nwellSpacingNdiffLambda;
  for (const nw of nwellBoxes) {
    for (const nd of ndiffBoxes) {
      const sepX = Math.max(0, Math.max(nw.x1 - nd.x2, nd.x1 - nw.x2));
      const sepY = Math.max(0, Math.max(nw.y1 - nd.y2, nd.y1 - nw.y2));
      const dist =
        sepX > 0 && sepY > 0 ? Math.hypot(sepX, sepY) : Math.max(sepX, sepY);
      if (dist > 0 && dist < minNwellNdiff) {
        const dStr = Number(dist.toFixed(1));
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'SPACE.NWELL_NDIFF',
          title:
            lang === 'en'
              ? 'N-Well to N+ Diffusion Spacing Violation'
              : 'N-Well ile N+ Difüzyon Boşluk İhlali',
          message:
            lang === 'en'
              ? `Spacing between N-Well and outside N+ Diffusion (${dStr}λ) is less than minimum ${minNwellNdiff}λ.`
              : `N-Well ile dış N+ Difüzyon arasındaki mesafe (${dStr}λ), minimum ${minNwellNdiff}λ kuralından az.`,
          severity: 'error',
          bbox: {
            x1: Math.min(nw.x2, nd.x2),
            y1: Math.min(nw.y2, nd.y2),
            x2: Math.max(nw.x1, nd.x1),
            y2: Math.max(nw.y1, nd.y1),
          },
        });
      }
    }
  }

  const minNdiffPdiff = tech.drcRules.ndiffToPdiffSpacingLambda;
  for (const nd of ndiffBoxes) {
    for (const pd of pdiffBoxes) {
      const sepX = Math.max(0, Math.max(nd.x1 - pd.x2, pd.x1 - nd.x2));
      const sepY = Math.max(0, Math.max(nd.y1 - pd.y2, pd.y1 - nd.y2));
      const dist =
        sepX > 0 && sepY > 0 ? Math.hypot(sepX, sepY) : Math.max(sepX, sepY);
      if (dist < minNdiffPdiff) {
        const dStr = Number(dist.toFixed(1));
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'SPACE.NDIFF_PDIFF',
          title:
            lang === 'en'
              ? 'N+ to P+ Diffusion Spacing Violation'
              : 'N+ ve P+ Difüzyon Arası Boşluk İhlali',
          message:
            lang === 'en'
              ? `Spacing between N+ Diffusion and P+ Diffusion (${dStr}λ) is less than minimum ${minNdiffPdiff}λ.`
              : `N+ ve P+ Difüzyon bölgeleri arasındaki mesafe (${dStr}λ), minimum ${minNdiffPdiff}λ kuralından az.`,
          severity: 'error',
          bbox: {
            x1: Math.min(nd.x2, pd.x2),
            y1: Math.min(nd.y2, pd.y2),
            x2: Math.max(nd.x1, pd.x1),
            y2: Math.max(nd.y1, pd.y1),
          },
        });
      }
    }
  }

  // 6. Check Contact & Via1 coverage and enclosure
  const minContM1Enc = tech.drcRules.contactEnclosureMetal1Lambda;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      if (!hasLayer.contact[i][j]) continue;
      if (isNmosChan[i][j] || isPmosChan[i][j]) {
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'CONTACT.ON_GATE',
          title:
            lang === 'en'
              ? 'Contact Cut Over Active Gate Channel'
              : 'Transistör Kanalı Üzerinde Kontak İhlali',
          message:
            lang === 'en'
              ? 'Contact cuts cannot be placed directly on top of an active transistor channel (Poly ∩ Diffusion)!'
              : 'Aktif transistör kapısı (Poly + Diffusion kesişimi) üzerine doğrudan kontak konulamaz!',
          severity: 'error',
          bbox: { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[j + 1] },
        });
      } else if (!hasLayer.metal1[i][j]) {
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'CONTACT.NO_METAL1',
          title:
            lang === 'en'
              ? 'Unconnected Contact Cut (Missing Metal 1)'
              : 'Metal 1 Olmayan Kontak',
          message:
            lang === 'en'
              ? 'Contact cut is not covered by Metal 1.'
              : 'Contact kesiti üzerinde bağlantı sağlayacak Metal 1 katmanı bulunmuyor.',
          severity: 'warning',
          bbox: { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[j + 1] },
        });
      } else if (minContM1Enc > 0) {
        // Check Metal1 enclosure around contact tile
        let lI = i;
        while (lI > 0 && hasLayer.metal1[lI - 1][j]) lI--;
        let rI = i;
        while (rI + 1 < nx && hasLayer.metal1[rI + 1][j]) rI++;
        let bJ = j;
        while (bJ > 0 && hasLayer.metal1[i][bJ - 1]) bJ--;
        let tJ = j;
        while (tJ + 1 < ny && hasLayer.metal1[i][tJ + 1]) tJ++;
        const minEnc = Math.min(
          xs[i] - xs[lI],
          xs[rI + 1] - xs[i + 1],
          ys[j] - ys[bJ],
          ys[tJ + 1] - ys[j + 1]
        );
        if (minEnc < minContM1Enc) {
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: 'ENC.CONTACT_M1',
            title:
              lang === 'en'
                ? 'Metal 1 Contact Enclosure Violation'
                : 'Metal 1 Kontak Kuşatma İhlali',
            message:
              lang === 'en'
                ? `Metal 1 must enclose Contact cut by at least ${minContM1Enc}λ on all sides (Current min: ${minEnc}λ).`
                : `Metal 1 katmanı Contact kesitini her yönden en az ${minContM1Enc}λ kuşatmalıdır (Mevcut: ${minEnc}λ).`,
            severity: 'warning',
            bbox: { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[j + 1] },
          });
        }
      }
    }
  }

  // 7. Check Via 1..5 coverage by adjacent metal layers & unsupported upper metal layers
  const viaStack: Array<{ via: LayerId; lower: LayerId; upper: LayerId; mLevel: number }> = [
    { via: 'via1', lower: 'metal1', upper: 'metal2', mLevel: 2 },
    { via: 'via2', lower: 'metal2', upper: 'metal3', mLevel: 3 },
    { via: 'via3', lower: 'metal3', upper: 'metal4', mLevel: 4 },
    { via: 'via4', lower: 'metal4', upper: 'metal5', mLevel: 5 },
    { via: 'via5', lower: 'metal5', upper: 'metal6', mLevel: 6 },
  ];

  const maxM = tech.maxMetalLayers ?? 6;
  for (const vs of viaStack) {
    if (vs.mLevel > maxM) {
      for (const b of boxes) {
        if (b.layer === vs.via || b.layer === vs.upper) {
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: `STACK.${b.layer.toUpperCase()}`,
            title:
              lang === 'en'
                ? `Layer ${b.layer.toUpperCase()} Exceeds Process Stack (${maxM}M)`
                : `${b.layer.toUpperCase()} Katmanı Bu Teknolojide Yok (${maxM} Metal)`,
            message:
              lang === 'en'
                ? `${tech.name} supports up to Metal ${maxM}, but layout contains ${b.layer.toUpperCase()}.`
                : `${tech.name} teknolojisi en fazla Metal ${maxM} desteklemektedir, çizimde ${b.layer.toUpperCase()} kullanılmış.`,
            severity: 'error',
            bbox: b,
          });
        }
      }
    }

    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        if (!hasLayer[vs.via][i][j]) continue;
        if (!hasLayer[vs.lower][i][j] || !hasLayer[vs.upper][i][j]) {
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: `VIA.UNCONNECTED_${vs.via.toUpperCase()}`,
            title:
              lang === 'en'
                ? `${vs.via.toUpperCase()} Missing Adjacent Metal (${vs.lower.toUpperCase()} / ${vs.upper.toUpperCase()})`
                : `${vs.via.toUpperCase()} Üzerinde Eksik Metal (${vs.lower.toUpperCase()} / ${vs.upper.toUpperCase()})`,
            message:
              lang === 'en'
                ? `${vs.via.toUpperCase()} cut must be covered by both ${vs.lower.toUpperCase()} and ${vs.upper.toUpperCase()}.`
                : `${vs.via.toUpperCase()} geçişi hem ${vs.lower.toUpperCase()} hem de ${vs.upper.toUpperCase()} ile örtülmelidir.`,
            severity: 'warning',
            bbox: { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[j + 1] },
          });
        }
      }
    }
  }

  // 8. Special Foundry Mask Inter-Layer DRC Rules (Triple-Well DNW, Thick-Oxide HV, SalBlock, MIM CAPM & Passivation Pad)
  const overlapStrict = (a: Rect, b: Rect) =>
    Math.min(a.x2, b.x2) > Math.max(a.x1, b.x1) && Math.min(a.y2, b.y2) > Math.max(a.y1, b.y1);
  // 8a. Deep N-Well (dnwell): Must be biased by an overlapping N-Well perimeter ring (no floating buried N-layer!)
  //     and must enclose any isolated P-Well NMOS diffusion inside it by at least 2λ.
  const dnwellBoxes = boxes.filter((b) => b.layer === 'dnwell');
  for (const dnw of dnwellBoxes) {
    const touchesNwell = nwellBoxes.some((nw) => overlapStrict(dnw, nw));
    if (!touchesNwell) {
      violations.push({
        id: `DRC-${vCount++}`,
        ruleCode: 'DNW.NO_NWELL_RING',
        title:
          lang === 'en'
            ? 'Floating Deep N-Well (Missing N-Well Bias Ring)'
            : 'Yüzen Derin N-Kuyu (N-Well Kuşatma Halkası Eksik)',
        message:
          lang === 'en'
            ? 'Deep N-Well (DNW) must overlap an N-Well perimeter ring (tied via N-Tap) to prevent a floating buried N-layer and latch-up.'
            : 'Derin N-Kuyu (DNW) gömülü N-tabakasının yüzer (floating) kalmaması ve latch-up önlenmesi için bir N-Well halkasıyla örtüşmelidir.',
        severity: 'error',
        bbox: dnw,
      });
    }
    for (const nd of ndiffBoxes) {
      if (!overlapStrict(dnw, nd)) continue;
      const inNwell = nwellBoxes.some((nw) => overlapStrict(nd, nw));
      if (inNwell) continue;
      const encL = nd.x1 - dnw.x1;
      const encR = dnw.x2 - nd.x2;
      const encB = nd.y1 - dnw.y1;
      const encT = dnw.y2 - nd.y2;
      const minEnc = Math.min(encL, encR, encB, encT);
      if (minEnc < 2) {
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'DNW.ENCLOSURE_NDIFF',
          title:
            lang === 'en'
              ? 'Deep N-Well Enclosure of Isolated N+ Diffusion'
              : 'Derin N-Kuyu İzole N+ Difüzyon Kuşatma İhlali',
          message:
            lang === 'en'
              ? `Deep N-Well must enclose isolated N+ Diffusion by at least 2λ on all sides (Current min: ${Number(minEnc.toFixed(1))}λ).`
              : `Derin N-Kuyu içindeki izole N+ Difüzyon her kenardan en az 2λ içeride olmalıdır (Mevcut: ${Number(minEnc.toFixed(1))}λ).`,
          severity: 'error',
          bbox: nd,
        });
      }
    }
  }

  // 8b. Thick Gate Oxide (hv_ox): Must NEVER slice halfway across an active MOSFET gate channel (min 1λ enclosure!)
  const hvOxBoxesDrc = boxes.filter((b) => b.layer === 'hv_ox');
  if (hvOxBoxesDrc.length > 0 && hasLayer.hv_ox) {
    let hvPartialFlagged = false;
    for (let i = 0; i < nx && !hvPartialFlagged; i++) {
      for (let j = 0; j < ny && !hvPartialFlagged; j++) {
        if (!isNmosChan[i][j] && !isPmosChan[i][j]) continue;
        if (!hasLayer.hv_ox[i][j]) continue;
        // Walk contiguous channel & verify hv_ox covers the entire channel + >= 1λ margin on all sides
        let lI = i;
        while (lI > 0 && hasLayer.hv_ox[lI - 1][j]) lI--;
        let rI = i;
        while (rI + 1 < nx && hasLayer.hv_ox[rI + 1][j]) rI++;
        let bJ = j;
        while (bJ > 0 && hasLayer.hv_ox[i][bJ - 1]) bJ--;
        let tJ = j;
        while (tJ + 1 < ny && hasLayer.hv_ox[i][tJ + 1]) tJ++;
        const minEnc = Math.min(
          xs[i] - xs[lI],
          xs[rI + 1] - xs[i + 1],
          ys[j] - ys[bJ],
          ys[tJ + 1] - ys[j + 1]
        );
        if (minEnc < 1) {
          hvPartialFlagged = true;
          violations.push({
            id: `DRC-${vCount++}`,
            ruleCode: 'HVOX.ENC_GATE',
            title:
              lang === 'en'
                ? 'Thick Gate Oxide (HV) Gate Enclosure Violation'
                : 'Kalın Kapı Oksidi (HV) Kanal Kuşatma İhlali',
            message:
              lang === 'en'
                ? `Thick Gate Oxide (hv_ox) must enclose the entire MOSFET channel by at least 1λ on all sides — never split a gate channel (Current min: ${Number(minEnc.toFixed(1))}λ).`
                : `Kalın Kapı Oksidi (hv_ox) tüm MOSFET kanalını her yönden en az 1λ kuşatmalıdır — kapı kanalını yarım bölemez (Mevcut: ${Number(minEnc.toFixed(1))}λ).`,
            severity: 'error',
            bbox: { x1: xs[i], y1: ys[j], x2: xs[i + 1], y2: ys[j + 1] },
          });
        }
      }
    }
  }

  // 8c. Salicide Block (res_high / res_xhigh): Contact cuts must NOT be placed inside unsalicided resistor body!
  const resMaskBoxes = boxes.filter((b) => b.layer === 'res_high' || b.layer === 'res_xhigh');
  if (resMaskBoxes.length > 0) {
    const contactBoxesDrc = boxes.filter((b) => b.layer === 'contact');
    for (const cBox of contactBoxesDrc) {
      if (resMaskBoxes.some((rb) => overlapStrict(cBox, rb))) {
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'SALBLOCK.CONTACT',
          title:
            lang === 'en'
              ? 'Contact Inside Salicide-Block (High-R) Mask'
              : 'Salicide Blok (Yüksek-R) İçinde Kontak İhlali',
          message:
            lang === 'en'
              ? 'Contact cuts cannot be placed inside SalBlock / High-R masks; place contacts on the salicided poly/diffusion heads outside the resistor body.'
              : 'Salicide Blok (Yüksek-R) maskesi içine kontak konulamaz; kontakları direnç gövdesinin dışındaki başlıklara yerleştirin.',
          severity: 'error',
          bbox: cBox,
        });
      }
    }
  }

  // 8d. MIM Dielectric (mim_cap / CAPM): Must be sandwiched inside bottom & top metal plates!
  const mimCapBoxes = boxes.filter((b) => b.layer === 'mim_cap');
  if (mimCapBoxes.length > 0) {
    const metalLayersForMim: LayerId[] = ['metal2', 'metal3', 'metal4', 'metal5', 'metal6'];
    const upperMetals = boxes.filter((b) => metalLayersForMim.includes(b.layer));
    for (const mc of mimCapBoxes) {
      const coveringLayers = new Set<LayerId>();
      for (const mb of upperMetals) {
        if (overlapStrict(mc, mb)) coveringLayers.add(mb.layer);
      }
      if (coveringLayers.size < 2) {
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'MIM.PLATES_MISSING',
          title:
            lang === 'en'
              ? 'MIM Dielectric Missing Top/Bottom Metal Plates'
              : 'MIM Dielektrik Alt/Üst Metal Plaka Eksik',
          message:
            lang === 'en'
              ? 'MIM Dielectric (CAPM) must overlap both a bottom and top upper-metal plate (e.g. Metal 3 & Metal 4).'
              : 'MIM Dielektrik (CAPM) katmanı hem alt hem üst metal plakalar (örn. Metal 3 ve Metal 4) arasına yerleştirilmelidir.',
          severity: 'error',
          bbox: mc,
        });
      }
    }
  }

  // 8e. Passivation Pad Opening (passiv): Must be enclosed inside a Metal bondpad (min 1λ)!
  const passivBoxes = boxes.filter((b) => b.layer === 'passiv');
  if (passivBoxes.length > 0) {
    const allMetalBoxes = boxes.filter(
      (b) =>
        b.layer === 'metal1' ||
        b.layer === 'metal2' ||
        b.layer === 'metal3' ||
        b.layer === 'metal4' ||
        b.layer === 'metal5' ||
        b.layer === 'metal6'
    );
    for (const pb of passivBoxes) {
      const enclosedByMetal = allMetalBoxes.some(
        (mb) =>
          mb.x1 <= pb.x1 - 1 &&
          mb.x2 >= pb.x2 + 1 &&
          mb.y1 <= pb.y1 - 1 &&
          mb.y2 >= pb.y2 + 1
      );
      if (!enclosedByMetal) {
        violations.push({
          id: `DRC-${vCount++}`,
          ruleCode: 'PASSIV.METAL_ENCLOSURE',
          title:
            lang === 'en'
              ? 'Passivation Pad Opening Missing Metal Enclosure'
              : 'Pasivasyon Pad Penceresi Metal Kuşatması Eksik',
          message:
            lang === 'en'
              ? 'Passivation / Pad glass opening must be enclosed by a Metal pad by at least 1λ on all sides.'
              : 'Pasivasyon / Pad cam penceresi her yönden en az 1λ metal pad ile kuşatılmalıdır.',
          severity: 'error',
          bbox: pb,
        });
      }
    }
  }

  return violations;
}

/**
 * Returns true if two boxes are on the same layer and intersect in 2D area
 * or touch along a shared 1D edge segment of length > 0 ("kesişmek").
 */
export function boxesIntersectOrTouchSameLayer(a: LayoutBox, b: LayoutBox): boolean {
  if (a.layer !== b.layer) return false;
  const ax1 = Math.min(a.x1, a.x2);
  const ay1 = Math.min(a.y1, a.y2);
  const ax2 = Math.max(a.x1, a.x2);
  const ay2 = Math.max(a.y1, a.y2);

  const bx1 = Math.min(b.x1, b.x2);
  const by1 = Math.min(b.y1, b.y2);
  const bx2 = Math.max(b.x1, b.x2);
  const by2 = Math.max(b.y1, b.y2);

  const ox = Math.min(ax2, bx2) - Math.max(ax1, bx1);
  const oy = Math.min(ay2, by2) - Math.max(ay1, by1);
  // Must overlap or share at least a 1D edge (not just a 0D diagonal corner point)
  return ox >= 0 && oy >= 0 && (ox > 0 || oy > 0);
}

/**
 * Returns true if two boxes on the same layer are electrically and semantically safe to merge.
 * Critical foundry invariants:
 *   - NEVER merge parametric passive PCell geometry (`passiveMeta` on MIM plates, MOM combs, calibrated resistors).
 *   - NEVER merge a resistive polysilicon strip (`isResistorBody: true`) with conductive polysilicon pads/gates
 *     (doing so turns a resistor into a dead short circuit!).
 *   - NEVER merge shapes across distinct device/subcell group boundaries (`groupId`).
 */
export function canBoxesMergeSameLayer(a: LayoutBox, b: LayoutBox): boolean {
  if (!boxesIntersectOrTouchSameLayer(a, b)) return false;
  if (a.passiveMeta || b.passiveMeta) return false;
  if (Boolean(a.isResistorBody) !== Boolean(b.isResistorBody)) return false;
  if ((a.groupId || '') !== (b.groupId || '')) return false;
  return true;
}

/**
 * Given seed box IDs, finds all boxes on the same layer(s) that transitively
 * intersect or touch ("kesişmek") the seed boxes ("Select Intersecting Same-Layer").
 */
export function findIntersectingSameLayerBoxIds(
  boxes: LayoutBox[],
  seedIds: string[],
  respectMergeBoundaries = false
): string[] {
  const visited = new Set<string>(seedIds);
  const queue: LayoutBox[] = boxes.filter((b) => visited.has(b.id));

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const candidate of boxes) {
      if (visited.has(candidate.id)) continue;
      const hit = respectMergeBoundaries
        ? canBoxesMergeSameLayer(cur, candidate)
        : boxesIntersectOrTouchSameLayer(cur, candidate);
      if (hit) {
        visited.add(candidate.id);
        queue.push(candidate);
      }
    }
  }

  return Array.from(visited);
}

/**
 * Decomposes the exact Boolean union of a set of rectangles into the minimum
 * number of disjoint (non-overlapping) maximal rectangles by comparing
 * horizontal-first vs vertical-first strip coalescing.
 */
export function mergeConnectedRects(rects: Rect[]): Rect[] {
  if (rects.length === 0) return [];
  if (rects.length === 1) {
    const r = rects[0];
    return [
      {
        x1: Math.min(r.x1, r.x2),
        y1: Math.min(r.y1, r.y2),
        x2: Math.max(r.x1, r.x2),
        y2: Math.max(r.y1, r.y2),
      },
    ];
  }

  const norm = rects.map((r) => ({
    x1: Math.min(r.x1, r.x2),
    y1: Math.min(r.y1, r.y2),
    x2: Math.max(r.x1, r.x2),
    y2: Math.max(r.y1, r.y2),
  }));

  const xSet = new Set<number>();
  const ySet = new Set<number>();
  for (const r of norm) {
    xSet.add(r.x1);
    xSet.add(r.x2);
    ySet.add(r.y1);
    ySet.add(r.y2);
  }
  const xs = Array.from(xSet).sort((a, b) => a - b);
  const ys = Array.from(ySet).sort((a, b) => a - b);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx <= 0 || ny <= 0) return norm;

  const covered: boolean[][] = Array.from({ length: nx }, () =>
    Array(ny).fill(false)
  );
  for (const r of norm) {
    for (let ix = 0; ix < nx; ix++) {
      if (xs[ix] < r.x1 || xs[ix + 1] > r.x2) continue;
      for (let iy = 0; iy < ny; iy++) {
        if (ys[iy] >= r.y1 && ys[iy + 1] <= r.y2) {
          covered[ix][iy] = true;
        }
      }
    }
  }

  // Option A: Horizontal strips first, then coalesce vertically
  let horizActive: Rect[] = [];
  const horizFinal: Rect[] = [];
  for (let iy = 0; iy < ny; iy++) {
    const y1 = ys[iy];
    const y2 = ys[iy + 1];
    const rowIntervals: Array<{ x1: number; x2: number }> = [];
    let ix = 0;
    while (ix < nx) {
      if (!covered[ix][iy]) {
        ix++;
        continue;
      }
      const startX = xs[ix];
      while (ix < nx && covered[ix][iy]) ix++;
      rowIntervals.push({ x1: startX, x2: xs[ix] });
    }
    const nextActive: Rect[] = [];
    const used = new Array(rowIntervals.length).fill(false);
    for (const ar of horizActive) {
      const mIdx = rowIntervals.findIndex(
        (ri, idx) => !used[idx] && ri.x1 === ar.x1 && ri.x2 === ar.x2
      );
      if (mIdx !== -1) {
        used[mIdx] = true;
        nextActive.push({ x1: ar.x1, y1: ar.y1, x2: ar.x2, y2 });
      } else {
        horizFinal.push(ar);
      }
    }
    for (let idx = 0; idx < rowIntervals.length; idx++) {
      if (!used[idx]) {
        nextActive.push({
          x1: rowIntervals[idx].x1,
          y1,
          x2: rowIntervals[idx].x2,
          y2,
        });
      }
    }
    horizActive = nextActive;
  }
  horizFinal.push(...horizActive);

  // Option B: Vertical strips first, then coalesce horizontally
  let vertActive: Rect[] = [];
  const vertFinal: Rect[] = [];
  for (let ix = 0; ix < nx; ix++) {
    const x1 = xs[ix];
    const x2 = xs[ix + 1];
    const colIntervals: Array<{ y1: number; y2: number }> = [];
    let iy = 0;
    while (iy < ny) {
      if (!covered[ix][iy]) {
        iy++;
        continue;
      }
      const startY = ys[iy];
      while (iy < ny && covered[ix][iy]) iy++;
      colIntervals.push({ y1: startY, y2: ys[iy] });
    }
    const nextActive: Rect[] = [];
    const used = new Array(colIntervals.length).fill(false);
    for (const ar of vertActive) {
      const mIdx = colIntervals.findIndex(
        (ci, idx) => !used[idx] && ci.y1 === ar.y1 && ci.y2 === ar.y2
      );
      if (mIdx !== -1) {
        used[mIdx] = true;
        nextActive.push({ x1: ar.x1, y1: ar.y1, x2, y2: ar.y2 });
      } else {
        vertFinal.push(ar);
      }
    }
    for (let idx = 0; idx < colIntervals.length; idx++) {
      if (!used[idx]) {
        nextActive.push({
          x1,
          y1: colIntervals[idx].y1,
          x2,
          y2: colIntervals[idx].y2,
        });
      }
    }
    vertActive = nextActive;
  }
  vertFinal.push(...vertActive);

  return vertFinal.length < horizFinal.length ? vertFinal : horizFinal;
}

/**
 * Merge Same-Layer Graphics:
 * - If targetIds has 1 box, automatically finds all boxes on the same layer that intersect/touch it and merges them.
 * - If targetIds has >1 boxes, merges all intersecting/touching same-layer components among targetIds (or expands if they only selected 1 per layer).
 * - If targetIds is empty/omitted, merges all intersecting/touching same-layer boxes across the entire layout.
 */
export function mergeSameLayerBoxes(
  allBoxes: LayoutBox[],
  targetIds?: string[]
): { boxes: LayoutBox[]; mergedIds: string[]; changed: boolean } {
  let scopeIds: Set<string>;
  if (targetIds && targetIds.length > 0) {
    // Expand seed selection ONLY across merge-compatible boxes (never cross resistor/passive/group boundaries!)
    const expanded = findIntersectingSameLayerBoxIds(allBoxes, targetIds, true);
    scopeIds = new Set(expanded);
  } else {
    scopeIds = new Set(allBoxes.map((b) => b.id));
  }

  const inScope = allBoxes.filter((b) => scopeIds.has(b.id) && !b.passiveMeta);
  if (inScope.length < 2) {
    return { boxes: allBoxes, mergedIds: targetIds || [], changed: false };
  }

  // Group inScope boxes into merge-safe connected components per (layer, isResistorBody, groupId)
  const ds = new DisjointSet();
  for (const b of inScope) ds.makeSet(b.id);
  for (let i = 0; i < inScope.length; i++) {
    for (let j = i + 1; j < inScope.length; j++) {
      if (canBoxesMergeSameLayer(inScope[i], inScope[j])) {
        ds.union(inScope[i].id, inScope[j].id);
      }
    }
  }

  const compMap = new Map<string, LayoutBox[]>();
  for (const b of inScope) {
    const r = ds.find(b.id);
    const arr = compMap.get(r) || [];
    arr.push(b);
    compMap.set(r, arr);
  }

  const replacedIds = new Set<string>();
  const addedBoxes: LayoutBox[] = [];
  let changed = false;
  let seq = 0;

  for (const comp of compMap.values()) {
    if (comp.length < 2) continue;
    const proto = comp[0];
    const layer = proto.layer;
    const mergedRects = mergeConnectedRects(comp);

    // Check if the geometry actually changed (fewer boxes, or different coordinates because overlaps were removed)
    const isIdentical =
      mergedRects.length === comp.length &&
      comp.every((orig) => {
        const ox1 = Math.min(orig.x1, orig.x2);
        const oy1 = Math.min(orig.y1, orig.y2);
        const ox2 = Math.max(orig.x1, orig.x2);
        const oy2 = Math.max(orig.y1, orig.y2);
        return mergedRects.some(
          (mr) => mr.x1 === ox1 && mr.y1 === oy1 && mr.x2 === ox2 && mr.y2 === oy2
        );
      });

    if (!isIdentical) {
      changed = true;
      for (const b of comp) replacedIds.add(b.id);
      for (const mr of mergedRects) {
        addedBoxes.push({
          id: `box-mrg-${Date.now()}-${seq++}-${Math.random().toString(36).slice(2, 5)}`,
          layer,
          x1: mr.x1,
          y1: mr.y1,
          x2: mr.x2,
          y2: mr.y2,
          ...(proto.isResistorBody ? { isResistorBody: true } : {}),
          ...(proto.groupId ? { groupId: proto.groupId } : {}),
          ...(proto.groupName ? { groupName: proto.groupName } : {}),
        });
      }
    }
  }

  if (!changed) {
    return {
      boxes: allBoxes,
      mergedIds: Array.from(scopeIds),
      changed: false,
    };
  }

  const nextBoxes = [
    ...allBoxes.filter((b) => !replacedIds.has(b.id)),
    ...addedBoxes,
  ];
  return {
    boxes: nextBoxes,
    mergedIds: addedBoxes.map((b) => b.id),
    changed: true,
  };
}

/**
 * Subtracts 1D cut intervals from [start, end], returning the remaining visible segments.
 * Used to omit internal seam lines where two non-overlapping same-layer boxes cleanly abut.
 */
export function subtractIntervals1D(
  start: number,
  end: number,
  cuts: Array<[number, number]>
): Array<[number, number]> {
  let segs: Array<[number, number]> = [[start, end]];
  for (const [c1, c2] of cuts) {
    if (c2 <= c1) continue;
    const next: Array<[number, number]> = [];
    for (const [s1, s2] of segs) {
      if (c2 <= s1 || c1 >= s2) {
        next.push([s1, s2]);
      } else {
        if (c1 > s1) next.push([s1, c1]);
        if (c2 < s2) next.push([c2, s2]);
      }
    }
    segs = next;
    if (segs.length === 0) break;
  }
  return segs;
}
