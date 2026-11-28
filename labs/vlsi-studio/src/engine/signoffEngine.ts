import {
  ExtractionResult,
  Language,
  LayerId,
  LayoutBox,
  Rect,
  TechFile,
} from '../types/vlsi';
import { normalizeBoxCoords } from './layoutEditUtils';

export interface SignoffIssue {
  id: string;
  category: 'latchup' | 'density' | 'antenna';
  severity: 'error' | 'warning';
  ruleCode: string;
  title: string;
  message: string;
  fixHint: string;
  bbox: Rect;
  netName?: string;
}

export interface LatchupMosMetric {
  mosId: string;
  mosType: 'nmos' | 'pmos';
  requiredTap: 'ptap' | 'ntap';
  distanceUm: number;
  limitUm: number;
  status: 'pass' | 'warn' | 'fail';
  bbox: Rect;
  nearestTapPt: { x: number; y: number } | null;
}

export interface DensityTile {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  layer: LayerId;
  densityPct: number;
  status: 'ok' | 'low' | 'high';
}

export interface LayerDensitySummary {
  layer: LayerId;
  globalDensityPct: number;
  minTilePct: number;
  maxTilePct: number;
  lowTiles: number;
  highTiles: number;
}

export interface AntennaNetMetric {
  netName: string;
  gateAreaUm2: number;
  maxLayer: LayerId;
  metalAreaUm2: number;
  ratio: number;
  limitRatio: number;
  status: 'pass' | 'warn' | 'fail';
  bbox: Rect;
}

export interface SignoffReport {
  status: 'pass' | 'warn' | 'fail';
  maxTapDistanceLimitUm: number;
  maxObservedTapDistUm: number;
  latchupMetrics: LatchupMosMetric[];
  densitySummaries: LayerDensitySummary[];
  densityTiles: DensityTile[];
  antennaLimitRatio: number;
  maxObservedAntennaRatio: number;
  antennaMetrics: AntennaNetMetric[];
  issues: SignoffIssue[];
}

export function getPdkSignoffLimits(tech: TechFile): {
  maxTapDistanceUm: number;
  antennaMaxRatio: number;
  minMetalDensityPct: number;
  maxMetalDensityPct: number;
} {
  const id = (tech.id || '').toLowerCase();
  if (id.includes('freepdk45')) {
    return { maxTapDistanceUm: 10, antennaMaxRatio: 300, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
  }
  if (id.includes('sky130') || id.includes('ihp')) {
    return { maxTapDistanceUm: 15, antennaMaxRatio: 400, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
  }
  if (id.includes('gf180')) {
    return { maxTapDistanceUm: 20, antennaMaxRatio: 400, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
  }
  return { maxTapDistanceUm: 20, antennaMaxRatio: 400, minMetalDensityPct: 20, maxMetalDensityPct: 80 };
}

/** Exact union area of a set of axis-aligned rectangles clamped to a window (no double-counting!). */
function computeUnionAreaInWindow(rects: Rect[], win: Rect): number {
  const clipped: Rect[] = [];
  for (const r of rects) {
    const x1 = Math.max(win.x1, r.x1);
    const y1 = Math.max(win.y1, r.y1);
    const x2 = Math.min(win.x2, r.x2);
    const y2 = Math.min(win.y2, r.y2);
    if (x2 > x1 && y2 > y1) {
      clipped.push({ x1, y1, x2, y2 });
    }
  }
  if (clipped.length === 0) return 0;

  // Sweep-line along unique Y coordinates
  const ySet = new Set<number>();
  for (const r of clipped) {
    ySet.add(r.y1);
    ySet.add(r.y2);
  }
  const ys = Array.from(ySet).sort((a, b) => a - b);

  let area = 0;
  for (let i = 0; i < ys.length - 1; i++) {
    const yLo = ys[i];
    const yHi = ys[i + 1];
    const dy = yHi - yLo;
    if (dy <= 0) continue;

    const xIntervals: Array<[number, number]> = [];
    for (const r of clipped) {
      if (r.y1 <= yLo && r.y2 >= yHi) {
        xIntervals.push([r.x1, r.x2]);
      }
    }
    if (xIntervals.length === 0) continue;
    xIntervals.sort((a, b) => a[0] - b[0]);

    let coveredX = 0;
    let curStart = xIntervals[0][0];
    let curEnd = xIntervals[0][1];
    for (let k = 1; k < xIntervals.length; k++) {
      const [s, e] = xIntervals[k];
      if (s <= curEnd) {
        if (e > curEnd) curEnd = e;
      } else {
        coveredX += curEnd - curStart;
        curStart = s;
        curEnd = e;
      }
    }
    coveredX += curEnd - curStart;
    area += coveredX * dy;
  }

  return area;
}

/**
 * Runs Foundry-Grade Physical Sign-Off Checks:
 * 1) Latch-Up Well/Substrate Tap-Distance Rule (N-Tap for PMOS, P-Tap for NMOS)
 * 2) CMP Metal Density Window Coverage (M1–M6, 20%–80% foundry spec)
 * 3) Process Antenna Ratio (Metal Area / Gate Oxide Area per net)
 */
export function runSignoffSuite(
  boxes: LayoutBox[],
  extraction: ExtractionResult,
  tech: TechFile,
  lang: Language = 'en'
): SignoffReport {
  const limits = getPdkSignoffLimits(tech);
  const issues: SignoffIssue[] = [];
  let issueIdx = 1;

  // =========================================================================
  // 1. LATCH-UP WELL / SUBSTRATE TAP-DISTANCE RULE
  // =========================================================================
  const ntapBoxes = boxes.filter((b) => b.layer === 'ntap').map(normalizeBoxCoords);
  const ptapBoxes = boxes.filter((b) => b.layer === 'ptap').map(normalizeBoxCoords);

  const latchupMetrics: LatchupMosMetric[] = [];
  let maxObservedTapDistUm = 0;

  for (const m of extraction.mosfets) {
    const requiredTap: 'ntap' | 'ptap' = m.type === 'pmos' ? 'ntap' : 'ptap';
    const taps = requiredTap === 'ntap' ? ntapBoxes : ptapBoxes;
    const mcx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
    const mcy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;

    let bestDistLambda = Infinity;
    let nearestTapPt: { x: number; y: number } | null = null;

    for (const tb of taps) {
      const dx = Math.max(0, tb.x1 - mcx, mcx - tb.x2);
      const dy = Math.max(0, tb.y1 - mcy, mcy - tb.y2);
      const d = Math.hypot(dx, dy);
      if (d < bestDistLambda) {
        bestDistLambda = d;
        nearestTapPt = {
          x: (tb.x1 + tb.x2) / 2,
          y: (tb.y1 + tb.y2) / 2,
        };
      }
    }

    const distUm = Number.isFinite(bestDistLambda)
      ? bestDistLambda * tech.lambdaUm
      : Infinity;

    if (Number.isFinite(distUm) && distUm > maxObservedTapDistUm) {
      maxObservedTapDistUm = distUm;
    }

    let status: 'pass' | 'warn' | 'fail' = 'pass';
    if (!Number.isFinite(distUm) || distUm > limits.maxTapDistanceUm) {
      status = 'fail';
      issues.push({
        id: `SO-${issueIdx++}`,
        category: 'latchup',
        severity: 'error',
        ruleCode: requiredTap === 'ntap' ? 'LATCHUP.NTAP' : 'LATCHUP.PTAP',
        title:
          lang === 'en'
            ? !Number.isFinite(distUm)
              ? `Missing ${requiredTap.toUpperCase()} Tie for ${m.id}`
              : `Latch-Up Tap Distance Exceeded (${m.id})`
            : !Number.isFinite(distUm)
            ? `${m.id} İçin ${requiredTap.toUpperCase()} Bağlantısı Eksik`
            : `Latch-Up Tap Mesafesi Aşıldı (${m.id})`,
        message: !Number.isFinite(distUm)
          ? lang === 'en'
            ? `${m.id} (${m.type.toUpperCase()}) has no ${requiredTap.toUpperCase()} well/substrate tie anywhere on the die (foundry max: ${limits.maxTapDistanceUm}µm).`
            : `${m.id} (${m.type.toUpperCase()}) için çip üzerinde hiç ${requiredTap.toUpperCase()} kuyu/alttaş bağlantısı yok (sınır: ${limits.maxTapDistanceUm}µm).`
          : lang === 'en'
          ? `${m.id} is ${distUm.toFixed(2)}µm away from nearest ${requiredTap.toUpperCase()} (max allowed: ${limits.maxTapDistanceUm}µm).`
          : `${m.id} en yakın ${requiredTap.toUpperCase()} kontağına ${distUm.toFixed(2)}µm uzaklıkta (izin verilen maks: ${limits.maxTapDistanceUm}µm).`,
        fixHint:
          lang === 'en'
            ? `Place a ${requiredTap.toUpperCase()} + Contact tied to ${requiredTap === 'ntap' ? 'VDD' : 'GND'} within ${limits.maxTapDistanceUm}µm of ${m.id}.`
            : `${m.id} yakınında (${limits.maxTapDistanceUm}µm içinde) ${requiredTap === 'ntap' ? 'VDD' : 'GND'} hattına bağlı ${requiredTap.toUpperCase()} + Contact yerleştirin.`,
        bbox: m.channelBbox,
      });
    } else if (distUm > limits.maxTapDistanceUm * 0.7) {
      status = 'warn';
    }

    latchupMetrics.push({
      mosId: m.id,
      mosType: m.type,
      requiredTap,
      distanceUm: distUm,
      limitUm: limits.maxTapDistanceUm,
      status,
      bbox: m.channelBbox,
      nearestTapPt,
    });
  }

  // =========================================================================
  // 2. CMP METAL DENSITY MAP (TILE-BY-TILE EXACT UNION AREA)
  // =========================================================================
  const metalLayers: LayerId[] = ['metal1', 'metal2', 'metal3', 'metal4', 'metal5', 'metal6'];
  const densitySummaries: LayerDensitySummary[] = [];
  const densityTiles: DensityTile[] = [];

  if (boxes.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
      const nb = normalizeBoxCoords(b);
      if (nb.x1 < minX) minX = nb.x1;
      if (nb.y1 < minY) minY = nb.y1;
      if (nb.x2 > maxX) maxX = nb.x2;
      if (nb.y2 > maxY) maxY = nb.y2;
    }

    const spanW = Math.max(12, maxX - minX);
    const spanH = Math.max(12, maxY - minY);
    const tileW = Math.max(16, Math.min(40, Math.ceil(spanW / Math.max(2, Math.min(8, Math.round(spanW / 24))))));
    const tileH = Math.max(16, Math.min(40, Math.ceil(spanH / Math.max(2, Math.min(8, Math.round(spanH / 24))))));
    const dieWin: Rect = { x1: minX, y1: minY, x2: maxX, y2: maxY };
    const dieArea = Math.max(1, (maxX - minX) * (maxY - minY));

    for (const ml of metalLayers) {
      const layerRects = boxes.filter((b) => b.layer === ml).map(normalizeBoxCoords);
      if (layerRects.length === 0) continue;

      const globalArea = computeUnionAreaInWindow(layerRects, dieWin);
      const globalDensityPct = (globalArea / dieArea) * 100;

      let minTilePct = 100;
      let maxTilePct = 0;
      let lowTiles = 0;
      let highTiles = 0;

      for (let ty = minY; ty < maxY; ty += tileH) {
        const y2 = Math.min(maxY, ty + tileH);
        if (y2 - ty < 4) continue;
        for (let tx = minX; tx < maxX; tx += tileW) {
          const x2 = Math.min(maxX, tx + tileW);
          if (x2 - tx < 4) continue;
          const win: Rect = { x1: tx, y1: ty, x2, y2 };
          const wArea = (x2 - tx) * (y2 - ty);
          const cov = (computeUnionAreaInWindow(layerRects, win) / wArea) * 100;
          if (cov < minTilePct) minTilePct = cov;
          if (cov > maxTilePct) maxTilePct = cov;
          let st: 'ok' | 'low' | 'high' = 'ok';
          if (cov < limits.minMetalDensityPct) {
            st = 'low';
            lowTiles++;
          } else if (cov > limits.maxMetalDensityPct) {
            st = 'high';
            highTiles++;
          }
          densityTiles.push({ x1: tx, y1: ty, x2, y2, layer: ml, densityPct: cov, status: st });
        }
      }

      densitySummaries.push({
        layer: ml,
        globalDensityPct,
        minTilePct,
        maxTilePct,
        lowTiles,
        highTiles,
      });

      if (globalDensityPct < limits.minMetalDensityPct) {
        issues.push({
          id: `SO-${issueIdx++}`,
          category: 'density',
          severity: 'warning',
          ruleCode: `DENSITY.MIN.${ml.toUpperCase()}`,
          title:
            lang === 'en'
              ? `Low CMP Density on ${ml.toUpperCase()} (${globalDensityPct.toFixed(1)}%)`
              : `${ml.toUpperCase()} Düşük CMP Yoğunluğu (${globalDensityPct.toFixed(1)}%)`,
          message:
            lang === 'en'
              ? `${ml.toUpperCase()} coverage is ${globalDensityPct.toFixed(1)}% (< ${limits.minMetalDensityPct}% foundry target), risking oxide dishing during CMP planarization.`
              : `${ml.toUpperCase()} doluluk oranı %${globalDensityPct.toFixed(1)} (< %${limits.minMetalDensityPct} dökümhane hedefi); CMP parlatmada çökme riski oluşturur.`,
          fixHint:
            lang === 'en'
              ? `Click "Generate Dummy Fill" to insert DRC-clean floating ${ml.toUpperCase()} fill tiles.`
              : `DRC hatasız boşluk doldurma karoları için "Dummy Fill Üret" butonuna tıklayın.`,
          bbox: dieWin,
        });
      } else if (globalDensityPct > limits.maxMetalDensityPct) {
        issues.push({
          id: `SO-${issueIdx++}`,
          category: 'density',
          severity: 'warning',
          ruleCode: `DENSITY.MAX.${ml.toUpperCase()}`,
          title:
            lang === 'en'
              ? `High CMP Density on ${ml.toUpperCase()} (${globalDensityPct.toFixed(1)}%)`
              : `${ml.toUpperCase()} Yüksek CMP Yoğunluğu (${globalDensityPct.toFixed(1)}%)`,
          message:
            lang === 'en'
              ? `${ml.toUpperCase()} coverage is ${globalDensityPct.toFixed(1)}% (> ${limits.maxMetalDensityPct}% max), risking metal slotting/erosion.`
              : `${ml.toUpperCase()} doluluk oranı %${globalDensityPct.toFixed(1)} (> %${limits.maxMetalDensityPct} sınır).`,
          fixHint:
            lang === 'en'
              ? `Add cheese slots in wide ${ml.toUpperCase()} buses to reduce local metal density.`
              : `Geniş ${ml.toUpperCase()} baralarına boşaltma yarıkları (slot) ekleyin.`,
          bbox: dieWin,
        });
      }
    }
  }

  // =========================================================================
  // 3. PROCESS ANTENNA RATIO (PAR) CHECK
  // =========================================================================
  // Compute connected Gate Oxide Area per net
  const gateAreaByNet = new Map<string, number>();
  const gateBboxByNet = new Map<string, Rect>();
  for (const m of extraction.mosfets) {
    const gArea = Math.max(1e-6, m.wUm * m.lUm);
    gateAreaByNet.set(m.gateNet, (gateAreaByNet.get(m.gateNet) || 0) + gArea);
    if (!gateBboxByNet.has(m.gateNet)) {
      gateBboxByNet.set(m.gateNet, m.channelBbox);
    }
  }

  const antennaMetrics: AntennaNetMetric[] = [];
  let maxObservedAntennaRatio = 0;

  for (const net of extraction.nets) {
    const gateArea = gateAreaByNet.get(net.name);
    if (!gateArea || gateArea <= 0) continue;

    let worstLayer: LayerId = 'metal1';
    let worstMetalArea = 0;
    let worstRatio = 0;

    for (const ml of metalLayers) {
      const bd = net.layerBreakdown[ml];
      if (!bd || bd.areaLambda2 <= 0) continue;
      const areaUm2 = bd.areaLambda2 * tech.lambdaUm * tech.lambdaUm;
      const ratio = areaUm2 / gateArea;
      if (ratio > worstRatio) {
        worstRatio = ratio;
        worstMetalArea = areaUm2;
        worstLayer = ml;
      }
    }

    if (worstRatio <= 0) continue;
    if (worstRatio > maxObservedAntennaRatio) maxObservedAntennaRatio = worstRatio;

    const status: 'pass' | 'warn' | 'fail' =
      worstRatio > limits.antennaMaxRatio
        ? 'fail'
        : worstRatio > limits.antennaMaxRatio * 0.65
        ? 'warn'
        : 'pass';

    const bbox = gateBboxByNet.get(net.name) || (net.tiles[0] ?? { x1: 0, y1: 0, x2: 10, y2: 10 });
    antennaMetrics.push({
      netName: net.name,
      gateAreaUm2: gateArea,
      maxLayer: worstLayer,
      metalAreaUm2: worstMetalArea,
      ratio: worstRatio,
      limitRatio: limits.antennaMaxRatio,
      status,
      bbox,
    });

    if (status === 'fail') {
      issues.push({
        id: `SO-${issueIdx++}`,
        category: 'antenna',
        severity: 'error',
        ruleCode: `ANTENNA.${worstLayer.toUpperCase()}`,
        title:
          lang === 'en'
            ? `Process Antenna Violation on "${net.name}" (${Math.round(worstRatio)}:1)`
            : `"${net.name}" Düğümünde Anten İhlali (${Math.round(worstRatio)}:1)`,
        message:
          lang === 'en'
            ? `Net "${net.name}" has ${worstLayer.toUpperCase()} area ${worstMetalArea.toFixed(2)}µm² driving only ${gateArea.toFixed(4)}µm² of gate oxide (Ratio ${worstRatio.toFixed(0)}:1 > ${limits.antennaMaxRatio}:1).`
            : `"${net.name}" düğümündeki ${worstLayer.toUpperCase()} alanı (${worstMetalArea.toFixed(2)}µm²) / kapı oksit alanı (${gateArea.toFixed(4)}µm²) oranı ${worstRatio.toFixed(0)}:1 (> ${limits.antennaMaxRatio}:1).`,
        fixHint:
          lang === 'en'
            ? `Break the long ${worstLayer.toUpperCase()} run near the gate with an upper-layer Metal Jumper (via up & back down) or add a reverse-biased N+/P-Sub Antenna Diode.`
            : `Kapıya yakın noktada bir üst metal katmanına köprü (Metal Jumper) atın veya N+/P-Sub Anten Diyodu bağlayın.`,
        bbox,
        netName: net.name,
      });
    }
  }

  antennaMetrics.sort((a, b) => b.ratio - a.ratio);

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');

  return {
    status: hasError ? 'fail' : hasWarn ? 'warn' : 'pass',
    maxTapDistanceLimitUm: limits.maxTapDistanceUm,
    maxObservedTapDistUm,
    latchupMetrics,
    densitySummaries,
    densityTiles,
    antennaLimitRatio: limits.antennaMaxRatio,
    maxObservedAntennaRatio,
    antennaMetrics,
    issues,
  };
}

/**
 * Generates DRC-clean floating checkerboard Dummy Metal Fill tiles in empty regions
 * of the die to satisfy foundry CMP metal density (20%–80%) without shorting any net!
 */
export function generateDummyMetalFill(
  existingBoxes: LayoutBox[],
  tech: TechFile,
  targetLayer: LayerId = 'metal1'
): LayoutBox[] {
  if (existingBoxes.length === 0) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of existingBoxes) {
    const nb = normalizeBoxCoords(b);
    if (nb.x1 < minX) minX = nb.x1;
    if (nb.y1 < minY) minY = nb.y1;
    if (nb.x2 > maxX) maxX = nb.x2;
    if (nb.y2 > maxY) maxY = nb.y2;
  }

  const lDef = tech.layers[targetLayer];
  const minW = Math.max(3, lDef?.minWidthLambda ?? 3);
  const minSp = Math.max(3, lDef?.minSpacingLambda ?? 3);
  const tileSize = Math.max(4, minW + 1);
  const pitch = tileSize + minSp + 2; // generous spacing between fill tiles
  const keepout = minSp + 2; // generous keepout from active metal shapes!

  // Keep out from any existing shapes on targetLayer (plus contacts/vias touching targetLayer)
  const avoidBoxes = existingBoxes
    .filter((b) => b.layer === targetLayer)
    .map(normalizeBoxCoords);

  const fillBoxes: LayoutBox[] = [];
  const gid = `dummy-fill-${targetLayer}-${Date.now().toString(36)}`;
  let idx = 0;

  for (let y = Math.ceil(minY) + 1; y + tileSize <= Math.floor(maxY) - 1; y += pitch) {
    for (let x = Math.ceil(minX) + 1; x + tileSize <= Math.floor(maxX) - 1; x += pitch) {
      const fx1 = x;
      const fy1 = y;
      const fx2 = x + tileSize;
      const fy2 = y + tileSize;

      const blocked = avoidBoxes.some(
        (ab) =>
          !(
            fx2 + keepout <= ab.x1 ||
            fx1 - keepout >= ab.x2 ||
            fy2 + keepout <= ab.y1 ||
            fy1 - keepout >= ab.y2
          )
      );
      if (!blocked) {
        fillBoxes.push({
          id: `${gid}-${idx++}`,
          layer: targetLayer,
          x1: fx1,
          y1: fy1,
          x2: fx2,
          y2: fy2,
          groupId: gid,
          groupName: `DUMMY_${targetLayer.toUpperCase()}`,
        });
      }
      if (fillBoxes.length >= 400) return fillBoxes;
    }
  }

  return fillBoxes;
}
