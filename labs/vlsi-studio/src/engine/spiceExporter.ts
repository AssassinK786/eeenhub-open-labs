import {
  CellDefinition,
  CellInstance,
  ExtractedMosfet,
  ExtractedPassive,
  ExtractionResult,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  SpiceExportOptions,
  TechFile,
} from '../types/vlsi';
import { LAYER_ORDER } from '../data/defaultTech';
import { APP_VERSION } from '../data/releaseNotes';
import { extractLayout } from './extractor';
import {
  buildInstanceTransform,
  computeCellLocalBounds,
  flattenHierarchy,
  transformPoint,
  transformRect,
} from './hierarchyEngine';
import { normNetName, sanitizeSpiceSubcktName } from './schematicHierarchy';

export interface SpiceHierarchyContext {
  topBoxes: LayoutBox[];
  topLabels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
}

function isPrimitivePcellDef(def: CellDefinition): boolean {
  return Boolean(
    def.pcellParams &&
      (def.pcellParams.kind === 'mosfet' ||
        def.pcellParams.kind === 'poly_res' ||
        def.pcellParams.kind === 'mim_cap' ||
        def.pcellParams.kind === 'mom_cap' ||
        def.pcellParams.kind === 'guard_ring' ||
        def.pcellParams.kind === 'substrate_tap')
  );
}

function isGndToken(raw: string): boolean {
  const u = (raw || '').trim().toUpperCase();
  return u === '0' || u === 'GND' || u === 'VSS' || u === 'AVSS' || u === 'DVSS' || u === 'GND!' || u === 'VSS!';
}

function isVddToken(raw: string): boolean {
  const u = (raw || '').trim().toUpperCase();
  return u === 'VDD' || u === 'VCC' || u === 'AVDD' || u === 'DVDD' || u === 'VDD!' || u === 'VCC!';
}

function formatSpiceNode(raw: string, useGndName: boolean): string {
  if (isGndToken(raw)) return useGndName ? 'GND' : '0';
  if (isVddToken(raw)) return 'VDD';
  return (raw || '0').trim().replace(/\s+/g, '_');
}

interface IndexedTileEntry {
  netName: string;
  layer: LayerId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

class PointTileIndex {
  private readonly items: IndexedTileEntry[] = [];
  private readonly originX: number;
  private readonly originY: number;
  private readonly cellSize: number;
  private readonly buckets = new Map<number, number[]>();
  private readonly globals: number[] = [];

  constructor(extraction: ExtractionResult) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let ni = 0; ni < extraction.nets.length; ni++) {
      const net = extraction.nets[ni];
      const nm = net.name;
      for (let ti = 0; ti < net.tiles.length; ti++) {
        const t = net.tiles[ti];
        if (t.x1 < minX) minX = t.x1;
        if (t.y1 < minY) minY = t.y1;
        if (t.x2 > maxX) maxX = t.x2;
        if (t.y2 > maxY) maxY = t.y2;
        this.items.push({ netName: nm, layer: t.layer, x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2 });
      }
    }
    if (this.items.length === 0) {
      this.originX = 0;
      this.originY = 0;
      this.cellSize = 32;
      return;
    }
    this.originX = minX;
    this.originY = minY;
    const span = Math.max(32, maxX - minX, maxY - minY);
    const divs = Math.min(256, Math.max(32, Math.round(Math.sqrt(this.items.length) * 1.5)));
    this.cellSize = Math.max(8, Math.round(span / divs));

    for (let i = 0; i < this.items.length; i++) {
      const t = this.items[i];
      const bx1 = Math.floor((t.x1 - 0.5 - this.originX) / this.cellSize);
      const bx2 = Math.floor((t.x2 + 0.5 - this.originX) / this.cellSize);
      const by1 = Math.floor((t.y1 - 0.5 - this.originY) / this.cellSize);
      const by2 = Math.floor((t.y2 + 0.5 - this.originY) / this.cellSize);
      if ((bx2 - bx1 + 1) * (by2 - by1 + 1) > 256) {
        this.globals.push(i);
        continue;
      }
      for (let bx = bx1; bx <= bx2; bx++) {
        const rowBase = (bx + 65536) * 131072;
        for (let by = by1; by <= by2; by++) {
          const k = rowBase + (by + 65536);
          let arr = this.buckets.get(k);
          if (!arr) {
            arr = [];
            this.buckets.set(k, arr);
          }
          arr.push(i);
        }
      }
    }
  }

  findAtPoint(x: number, y: number, layer: LayerId): string | null {
    if (this.items.length === 0) return null;
    let condHit: string | null = null;
    const bx = Math.floor((x - this.originX) / this.cellSize);
    const by = Math.floor((y - this.originY) / this.cellSize);
    const list = this.buckets.get((bx + 65536) * 131072 + (by + 65536));
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const t = this.items[list[i]];
        if (x >= t.x1 - 0.5 && x <= t.x2 + 0.5 && y >= t.y1 - 0.5 && y <= t.y2 + 0.5) {
          if (t.layer === layer) return t.netName;
          if (t.layer !== 'nwell' && !condHit) condHit = t.netName;
        }
      }
    }
    for (let i = 0; i < this.globals.length; i++) {
      const t = this.items[this.globals[i]];
      if (x >= t.x1 - 0.5 && x <= t.x2 + 0.5 && y >= t.y1 - 0.5 && y <= t.y2 + 0.5) {
        if (t.layer === layer) return t.netName;
        if (t.layer !== 'nwell' && !condHit) condHit = t.netName;
      }
    }
    return condHit;
  }
}

interface NormLayerBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

class LayerBoxOverlapIndex {
  private readonly boxes: NormLayerBox[];
  private readonly originX: number;
  private readonly originY: number;
  private readonly cellSize: number;
  private readonly buckets = new Map<number, number[]>();
  private readonly globals: number[] = [];

  constructor(boxes: NormLayerBox[]) {
    this.boxes = boxes;
    if (boxes.length === 0) {
      this.originX = 0;
      this.originY = 0;
      this.cellSize = 32;
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.x1 < minX) minX = b.x1;
      if (b.y1 < minY) minY = b.y1;
      if (b.x2 > maxX) maxX = b.x2;
      if (b.y2 > maxY) maxY = b.y2;
    }
    this.originX = minX;
    this.originY = minY;
    const span = Math.max(32, maxX - minX, maxY - minY);
    const divs = Math.min(256, Math.max(32, Math.round(Math.sqrt(boxes.length) * 1.5)));
    this.cellSize = Math.max(8, Math.round(span / divs));
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const bx1 = Math.floor((b.x1 - this.originX) / this.cellSize);
      const bx2 = Math.floor((b.x2 - this.originX) / this.cellSize);
      const by1 = Math.floor((b.y1 - this.originY) / this.cellSize);
      const by2 = Math.floor((b.y2 - this.originY) / this.cellSize);
      if ((bx2 - bx1 + 1) * (by2 - by1 + 1) > 256) {
        this.globals.push(i);
        continue;
      }
      for (let bx = bx1; bx <= bx2; bx++) {
        const rowBase = (bx + 65536) * 131072;
        for (let by = by1; by <= by2; by++) {
          const k = rowBase + (by + 65536);
          let arr = this.buckets.get(k);
          if (!arr) {
            arr = [];
            this.buckets.set(k, arr);
          }
          arr.push(i);
        }
      }
    }
  }

  hasOverlap(t: NormLayerBox): boolean {
    if (this.boxes.length === 0) return false;
    for (let i = 0; i < this.globals.length; i++) {
      const tb = this.boxes[this.globals[i]];
      if (
        Math.min(t.x2, tb.x2) > Math.max(t.x1, tb.x1) - 0.05 &&
        Math.min(t.y2, tb.y2) > Math.max(t.y1, tb.y1) - 0.05
      ) {
        return true;
      }
    }
    const bx1 = Math.floor((t.x1 - 0.05 - this.originX) / this.cellSize);
    const bx2 = Math.floor((t.x2 + 0.05 - this.originX) / this.cellSize);
    const by1 = Math.floor((t.y1 - 0.05 - this.originY) / this.cellSize);
    const by2 = Math.floor((t.y2 + 0.05 - this.originY) / this.cellSize);
    if ((bx2 - bx1 + 1) * (by2 - by1 + 1) > 1024) {
      for (let i = 0; i < this.boxes.length; i++) {
        const tb = this.boxes[i];
        if (
          Math.min(t.x2, tb.x2) > Math.max(t.x1, tb.x1) - 0.05 &&
          Math.min(t.y2, tb.y2) > Math.max(t.y1, tb.y1) - 0.05
        ) {
          return true;
        }
      }
      return false;
    }
    for (let bx = bx1; bx <= bx2; bx++) {
      const rowBase = (bx + 65536) * 131072;
      for (let by = by1; by <= by2; by++) {
        const list = this.buckets.get(rowBase + (by + 65536));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const tb = this.boxes[list[i]];
          if (
            Math.min(t.x2, tb.x2) > Math.max(t.x1, tb.x1) - 0.05 &&
            Math.min(t.y2, tb.y2) > Math.max(t.y1, tb.y1) - 0.05
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }
}

class MosCenterSpatialMap<T> {
  private readonly cellSize = 4;
  private readonly buckets = new Map<number, Array<{ cx: number; cy: number; item: T }>>();

  add(cx: number, cy: number, item: T): void {
    const bx = Math.floor(cx / this.cellSize);
    const by = Math.floor(cy / this.cellSize);
    const k = (bx + 524288) * 1048576 + (by + 524288);
    let arr = this.buckets.get(k);
    if (!arr) {
      arr = [];
      this.buckets.set(k, arr);
    }
    arr.push({ cx, cy, item });
  }

  findNear(cx: number, cy: number, tol = 0.6): T | undefined {
    const bx1 = Math.floor((cx - tol) / this.cellSize);
    const bx2 = Math.floor((cx + tol) / this.cellSize);
    const by1 = Math.floor((cy - tol) / this.cellSize);
    const by2 = Math.floor((cy + tol) / this.cellSize);
    for (let bx = bx1; bx <= bx2; bx++) {
      const rowBase = (bx + 524288) * 1048576;
      for (let by = by1; by <= by2; by++) {
        const list = this.buckets.get(rowBase + (by + 524288));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          if (Math.abs(p.cx - cx) <= tol && Math.abs(p.cy - cy) <= tol) return p.item;
        }
      }
    }
    return undefined;
  }
}

interface ParentSpatialLookup {
  tileIndex: PointTileIndex;
  netByNormName: Map<string, ExtractionResult['nets'][number]>;
  instancesByCellId: Map<string, CellInstance[]>;
  boxIndexByLayer: Map<LayerId, LayerBoxOverlapIndex>;
  mosByCenter: MosCenterSpatialMap<ExtractedMosfet>;
}

function buildParentSpatialLookup(
  parentBoxes: LayoutBox[],
  parentInstances: CellInstance[],
  parentExtraction: ExtractionResult
): ParentSpatialLookup {
  const tileIndex = new PointTileIndex(parentExtraction);
  const netByNormName = new Map<string, ExtractionResult['nets'][number]>();
  for (let i = 0; i < parentExtraction.nets.length; i++) {
    const n = parentExtraction.nets[i];
    netByNormName.set(normNetName(n.name), n);
  }
  const instancesByCellId = new Map<string, CellInstance[]>();
  for (let i = 0; i < parentInstances.length; i++) {
    const inst = parentInstances[i];
    let arr = instancesByCellId.get(inst.cellId);
    if (!arr) {
      arr = [];
      instancesByCellId.set(inst.cellId, arr);
    }
    arr.push(inst);
  }
  const boxesByLayer = new Map<LayerId, NormLayerBox[]>();
  for (let i = 0; i < parentBoxes.length; i++) {
    const b = parentBoxes[i];
    let arr = boxesByLayer.get(b.layer);
    if (!arr) {
      arr = [];
      boxesByLayer.set(b.layer, arr);
    }
    arr.push({
      x1: Math.min(b.x1, b.x2),
      y1: Math.min(b.y1, b.y2),
      x2: Math.max(b.x1, b.x2),
      y2: Math.max(b.y1, b.y2),
    });
  }
  const boxIndexByLayer = new Map<LayerId, LayerBoxOverlapIndex>();
  for (const [lyr, list] of boxesByLayer.entries()) {
    boxIndexByLayer.set(lyr, new LayerBoxOverlapIndex(list));
  }
  const mosByCenter = new MosCenterSpatialMap<ExtractedMosfet>();
  for (let i = 0; i < parentExtraction.mosfets.length; i++) {
    const m = parentExtraction.mosfets[i];
    mosByCenter.add(
      (m.channelBbox.x1 + m.channelBbox.x2) / 2,
      (m.channelBbox.y1 + m.channelBbox.y2) / 2,
      m
    );
  }
  return { tileIndex, netByNormName, instancesByCellId, boxIndexByLayer, mosByCenter };
}

function appendMosfetSpiceLines(
  lines: string[],
  m: ExtractedMosfet,
  options: SpiceExportOptions,
  useGndName: boolean
): void {
  lines.push(
    `* ${m.id} (${m.type.toUpperCase()}): W=${m.wLambda}λ (${m.wUm}µm), L=${m.lLambda}λ (${m.lUm}µm) | AD=${m.adLambda2}λ², AS=${m.asLambda2}λ², PD=${m.pdLambda}λ, PS=${m.psLambda}λ`
  );
  if (m.warnings.length > 0) {
    for (const w of m.warnings) {
      lines.push(`* [DRC WARNING] ${w}`);
    }
  }
  const d = formatSpiceNode(m.drainNet, useGndName);
  const g = formatSpiceNode(m.gateNet, useGndName);
  const s = formatSpiceNode(m.sourceNet, useGndName);
  const b = formatSpiceNode(m.bulkNet, useGndName);
  let mosLine = `${m.id} ${d} ${g} ${s} ${b} ${m.modelName}`;
  if (options.useScaleOption) {
    mosLine += ` L=${m.lLambda} W=${m.wLambda}`;
    if (options.includeAreaPerim) {
      mosLine += ` AD=${m.adLambda2} AS=${m.asLambda2} PD=${m.pdLambda} PS=${m.psLambda}`;
    }
  } else {
    mosLine += ` L=${m.lUm}u W=${m.wUm}u`;
    if (options.includeAreaPerim) {
      mosLine += ` AD=${m.adUm2}p AS=${m.asUm2}p PD=${m.pdUm}u PS=${m.psUm}u`;
    }
  }
  lines.push(mosLine);
}

interface CompiledLayoutSubckt {
  cellId: string;
  subcktName: string;
  ports: string[];
  pinAnchors: Map<string, { x: number; y: number; layer: LayerId }>;
  localMosCenters: Array<{ cx: number; cy: number }>;
  privateInternalNets: Set<string>;
  subcktLines: string[];
}

interface HierarchicalSpiceBuild {
  subcktDefs: CompiledLayoutSubckt[];
  topInstanceLines: string[];
  looseMosfets: ExtractedMosfet[];
  loosePassives: ExtractedPassive[];
  topPortNets: string[];
  topInputHints: string[];
  privateTopNetNames: Set<string>;
  singleSoleCleanMap: Map<string, string>;
}

/**
 * Recursively compiles Layout `SREF`/`AREF` hierarchy into genuine post-order SPICE
 * `.subckt ... .ends` blocks + `X...` instances with full physical `W/L/AD/AS/PD/PS`
 * and double-count-free parasitic capacitances!
 */
function compileHierarchicalLayoutSpice(
  topBoxes: LayoutBox[],
  topLabels: LayoutLabel[],
  topInstances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  topExtraction: ExtractionResult,
  tech: TechFile,
  options: SpiceExportOptions,
  lang: Language
): HierarchicalSpiceBuild | null {
  if (topInstances.length === 0) return null;

  const compiledByCellId = new Map<string, CompiledLayoutSubckt | null>();
  const orderedSubckts: CompiledLayoutSubckt[] = [];
  const usedSubcktNames = new Set<string>();
  const localBoundsCache = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
  const topLookup = buildParentSpatialLookup(topBoxes, topInstances, topExtraction);

  const getLocalBounds = (cid: string) => {
    let b = localBoundsCache.get(cid);
    if (!b) {
      const d = cellLibrary[cid];
      b = d ? computeCellLocalBounds(d, cellLibrary) : { x1: 0, y1: 0, x2: 0, y2: 0 };
      localBoundsCache.set(cid, b);
    }
    return b;
  };

  const makeUniqueSubcktName = (raw: string): string => {
    const base = sanitizeSpiceSubcktName(raw, 'SUBCELL');
    let name = base;
    let k = 2;
    while (usedSubcktNames.has(name)) name = `${base}_${k++}`;
    usedSubcktNames.add(name);
    return name;
  };

  const probeExternalConnection = (
    cid: string,
    localX: number,
    localY: number,
    layer: LayerId,
    parentLookup: ParentSpatialLookup
  ): { isExternal: boolean; worldNet: string | null } => {
    const insts = parentLookup.instancesByCellId.get(cid);
    if (!insts || insts.length === 0) return { isExternal: false, worldNet: null };
    const localB = getLocalBounds(cid);

    for (let ii = 0; ii < insts.length; ii++) {
      const inst = insts[ii];
      const cols = Math.max(1, inst.cols ?? 1);
      const rows = Math.max(1, inst.rows ?? 1);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const xf = buildInstanceTransform(inst, c, r);
          const wPt = transformPoint(localX, localY, xf);
          const resolvedRaw = parentLookup.tileIndex.findAtPoint(wPt.x, wPt.y, layer);
          if (!resolvedRaw) continue;
          const resolvedNorm = normNetName(resolvedRaw);
          const myPrefix = `${normNetName(cols * rows > 1 ? `${inst.name}_${c}_${r}` : inst.name)}:`;
          if (!resolvedNorm.includes(':') || !resolvedNorm.startsWith(myPrefix)) {
            return { isExternal: true, worldNet: resolvedRaw };
          }
          const netObj = parentLookup.netByNormName.get(resolvedNorm);
          if (netObj) {
            const tileB = transformRect(localB, xf);
            for (let ti = 0; ti < netObj.tiles.length; ti++) {
              const t = netObj.tiles[ti];
              if (t.layer === 'nwell') continue;
              if (
                t.x1 < tileB.x1 - 0.1 ||
                t.x2 > tileB.x2 + 0.1 ||
                t.y1 < tileB.y1 - 0.1 ||
                t.y2 > tileB.y2 + 0.1
              ) {
                return { isExternal: true, worldNet: resolvedRaw };
              }
              const boxIdx = parentLookup.boxIndexByLayer.get(t.layer);
              if (boxIdx && boxIdx.hasOverlap(t)) {
                return { isExternal: true, worldNet: resolvedRaw };
              }
            }
          }
        }
      }
    }
    return { isExternal: false, worldNet: null };
  };

  const compileMaster = (
    cid: string,
    parentLookup: ParentSpatialLookup,
    visiting: Set<string>
  ): CompiledLayoutSubckt | null => {
    if (compiledByCellId.has(cid)) return compiledByCellId.get(cid) ?? null;
    if (visiting.has(cid)) return null;
    const def = cellLibrary[cid];
    if (!def || isPrimitivePcellDef(def)) {
      compiledByCellId.set(cid, null);
      return null;
    }

    const nextVis = new Set(visiting);
    nextVis.add(cid);

    const subFlat = flattenHierarchy(def.boxes, def.labels, def.instances ?? [], cellLibrary);
    const subExt = extractLayout(subFlat.boxes, subFlat.labels, tech, lang);
    const subMosCount = subExt.mosfets.length;
    const subPasCount = subExt.passives?.length ?? 0;
    if ((subMosCount + subPasCount < 2 && subMosCount < 1) || (subMosCount === 0 && subPasCount <= 1)) {
      compiledByCellId.set(cid, null);
      return null;
    }

    // 1. Recursively compile nested child masters FIRST (strict post-order!)
    const childInstances = def.instances ?? [];
    const subLookup =
      childInstances.length > 0
        ? buildParentSpatialLookup(def.boxes, childInstances, subExt)
        : null;
    const promotedChildIds = new Set<string>();
    const childWorldMosCenters = new MosCenterSpatialMap<true>();
    const childPrivateNets = new Set<string>();
    const childCallLines: string[] = [];
    const usedChildInstNames = new Set<string>();

    if (subLookup) {
      for (const ci of childInstances) {
        const childSub = compileMaster(ci.cellId, subLookup, nextVis);
        if (!childSub) continue;
        promotedChildIds.add(ci.id);
        const cols = Math.max(1, ci.cols ?? 1);
        const rows = Math.max(1, ci.rows ?? 1);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const xf = buildInstanceTransform(ci, c, r);
            for (const mc of childSub.localMosCenters) {
              const wMc = transformPoint(mc.cx, mc.cy, xf);
              childWorldMosCenters.add(wMc.x, wMc.y, true);
            }
            const tileTag = cols * rows > 1 ? `${ci.name}_${r}_${c}` : ci.name;
            const cleanInstBase = sanitizeSpiceSubcktName(tileTag, `U${childCallLines.length + 1}`);
            const xBase = cleanInstBase.startsWith('X') ? cleanInstBase : `X${cleanInstBase}`;
            let xName = xBase;
            let dup = 2;
            while (usedChildInstNames.has(xName)) xName = `${xBase}_${dup++}`;
            usedChildInstNames.add(xName);

            const actualPorts: string[] = [];
            for (const p of childSub.ports) {
              const anchor = childSub.pinAnchors.get(p);
              let resolved: string | null = null;
              if (anchor) {
                const wPt = transformPoint(anchor.x, anchor.y, xf);
                resolved = subLookup.tileIndex.findAtPoint(wPt.x, wPt.y, anchor.layer);
              }
              if (!resolved) resolved = p;
              actualPorts.push(formatSpiceNode(resolved, true));
            }
            childCallLines.push(`${xName} ${actualPorts.join(' ')} ${childSub.subcktName}`);

            const instPrefixNorm = `${normNetName(cols * rows > 1 ? `${ci.name}_${c}_${r}` : ci.name)}:`;
            for (const pn of childSub.privateInternalNets) {
              childPrivateNets.add(`${instPrefixNorm}${pn}`);
            }
          }
        }
      }
    }

    // 2. Physical anonymous-net enrichment against enclosing parent extraction (handles partial Make Subcell!)
    const anonNetRename = new Map<string, string>();
    const anonNetAnchors = new Map<string, { x: number; y: number; layer: LayerId }>();
    const existingSubNamedNets = new Set(
      subExt.nets.map((n) => normNetName(n.name)).filter((nm) => nm && !/^N\d+$/i.test(nm))
    );
    const instsOfCell = parentLookup.instancesByCellId.get(cid) ?? [];
    if (instsOfCell.length > 0) {
      for (const sNet of subExt.nets) {
        const sName = normNetName(sNet.name);
        if (!sName || !/^N\d+$/i.test(sName) || sNet.tiles.length === 0) continue;
        const probeTile =
          sNet.tiles.find((t) => t.layer === 'metal2' || t.layer === 'metal1' || t.layer === 'metal3') ??
          sNet.tiles.find((t) => t.layer === 'poly') ??
          sNet.tiles.find((t) => t.layer === 'ndiff' || t.layer === 'pdiff') ??
          sNet.tiles.find((t) => t.layer === 'ntap' || t.layer === 'ptap') ??
          sNet.tiles[0];
        if (!probeTile) continue;
        const px = Math.round((probeTile.x1 + probeTile.x2) / 2);
        const py = Math.round((probeTile.y1 + probeTile.y2) / 2);
        const worldHits: string[] = [];
        for (const inst of instsOfCell) {
          const cols = Math.max(1, inst.cols ?? 1);
          const rows = Math.max(1, inst.rows ?? 1);
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const wPt = transformPoint(px, py, buildInstanceTransform(inst, c, r));
              const wNet = parentLookup.tileIndex.findAtPoint(wPt.x, wPt.y, probeTile.layer);
              if (wNet) worldHits.push(normNetName(wNet));
            }
          }
        }
        if (worldHits.length > 0 && worldHits.every((w) => w === 'VDD')) {
          anonNetRename.set(sName, 'VDD');
          if (!anonNetAnchors.has('VDD')) anonNetAnchors.set('VDD', { x: px, y: py, layer: probeTile.layer });
        } else if (worldHits.length > 0 && worldHits.every((w) => w === 'GND')) {
          anonNetRename.set(sName, 'GND');
          if (!anonNetAnchors.has('GND')) anonNetAnchors.set('GND', { x: px, y: py, layer: probeTile.layer });
        } else if (
          worldHits.length === 1 &&
          !worldHits[0].includes(':') &&
          !/^N\d+$/i.test(worldHits[0]) &&
          !existingSubNamedNets.has(worldHits[0])
        ) {
          anonNetRename.set(sName, worldHits[0]);
          existingSubNamedNets.add(worldHits[0]);
          anonNetAnchors.set(worldHits[0], { x: px, y: py, layer: probeTile.layer });
        } else {
          anonNetAnchors.set(sName, { x: px, y: py, layer: probeTile.layer });
        }
      }
    }

    const firstInstXf = instsOfCell.length > 0 ? buildInstanceTransform(instsOfCell[0], 0, 0) : null;
    const mapAnon = (raw: string): string => {
      const k = normNetName(raw);
      return anonNetRename.get(k) ?? raw;
    };

    const enrichedMosfets: ExtractedMosfet[] = subExt.mosfets.map((m) => {
      let bulk = mapAnon(m.bulkNet);
      if ((!bulk || /^n\d+$/i.test(bulk.trim())) && firstInstXf) {
        const lcx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
        const lcy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
        const wPt = transformPoint(lcx, lcy, firstInstXf);
        const topMatch = parentLookup.mosByCenter.findNear(wPt.x, wPt.y, 0.6);
        if (topMatch && (isVddToken(topMatch.bulkNet) || isGndToken(topMatch.bulkNet))) {
          bulk = isVddToken(topMatch.bulkNet) ? 'VDD' : 'GND';
        }
      }
      return {
        ...m,
        drainNet: mapAnon(m.drainNet),
        gateNet: mapAnon(m.gateNet),
        sourceNet: mapAnon(m.sourceNet),
        bulkNet: bulk,
      };
    });

    const enrichedPassives: ExtractedPassive[] = (subExt.passives ?? []).map((p) => ({
      ...p,
      netA: mapAnon(p.netA),
      netB: mapAnon(p.netB),
    }));

    // 3. Classify internal vs external formal `.subckt` ports cleanly (mirrors Schematic Hierarchy rules!)
    const driven = new Set<string>();
    const consumed = new Set<string>();
    const degMap = new Map<string, number>();
    let usesVdd = false;
    let usesGnd = false;
    const allUsedNets = new Set<string>();

    const touchNet = (raw: string, isGate: boolean, isDriver: boolean) => {
      const nm = formatSpiceNode(raw, true);
      if (!nm) return;
      allUsedNets.add(nm);
      if (nm === 'VDD') {
        usesVdd = true;
        return;
      }
      if (nm === 'GND') {
        usesGnd = true;
        return;
      }
      degMap.set(nm, (degMap.get(nm) ?? 0) + 1);
      if (isGate) consumed.add(nm);
      if (isDriver) driven.add(nm);
    };

    for (const m of enrichedMosfets) {
      touchNet(m.drainNet, false, true);
      touchNet(m.sourceNet, false, true);
      touchNet(m.gateNet, true, false);
      touchNet(m.bulkNet, false, false);
    }
    for (const p of enrichedPassives) {
      touchNet(p.netA, false, true);
      touchNet(p.netB, false, true);
    }

    const pinAnchors = new Map<string, { x: number; y: number; layer: LayerId }>();
    const signalPorts: string[] = [];
    const seenPort = new Set<string>();

    const addPort = (portName: string, anchor?: { x: number; y: number; layer: LayerId }) => {
      const clean = formatSpiceNode(portName, true);
      if (!clean || clean === 'VDD' || clean === 'GND') {
        if (anchor && clean && !pinAnchors.has(clean)) pinAnchors.set(clean, anchor);
        return;
      }
      if (!seenPort.has(clean)) {
        seenPort.add(clean);
        signalPorts.push(clean);
      }
      if (anchor && !pinAnchors.has(clean)) pinAnchors.set(clean, anchor);
    };

    // Pass A: Inspect master's own labels (promoting true I/O & externally tapped nodes, keeping N_INT_*/U*_NSER internal!)
    const candidateLabels = def.labels.length > 0 ? def.labels : subFlat.labels;
    for (const lbl of candidateLabels) {
      const rawStripped = lbl.text.includes(':') ? lbl.text.split(':').pop() || lbl.text : lbl.text;
      const pName = formatSpiceNode(rawStripped, true);
      if (!pName) continue;
      if (pName === 'VDD' || pName === 'GND') {
        if (!pinAnchors.has(pName)) pinAnchors.set(pName, { x: lbl.x, y: lbl.y, layer: lbl.layer });
        continue;
      }
      if (!allUsedNets.has(pName)) continue;

      const isPureIn = consumed.has(pName) && !driven.has(pName);
      const isPureOut = driven.has(pName) && !consumed.has(pName) && (degMap.get(pName) ?? 0) >= 1 && !/^(N_INT_|N\d+$|U\d+_|MID|INT)/i.test(pName);
      const deg = degMap.get(pName) ?? 0;
      const mayBeInternal =
        !isPureIn &&
        !isPureOut &&
        ((/^(N_INT_|N\d+$|U\d+_|MID|INT)/i.test(pName)) ||
          (driven.has(pName) &&
            (consumed.has(pName) || deg >= 2) &&
            !/^(IN|VIN|VIP|INN|INP|OUT|VOUT|IOUT|IREF|VBIAS|IBIAS|TAIL|SRC|A|B|C|D|Y|Z|CLK|EN|RST|BL|BLB|WL)\d*$/i.test(pName)));
      const extProbe = mayBeInternal
        ? probeExternalConnection(cid, lbl.x, lbl.y, lbl.layer, parentLookup)
        : { isExternal: false, worldNet: null };
      const isInternalMid = mayBeInternal && !extProbe.isExternal;

      if (!isInternalMid) {
        addPort(pName, { x: lbl.x, y: lbl.y, layer: lbl.layer });
      }
    }

    // Pass B: Inspect ALL extracted nets inside `def` for unlabeled externally-connected boundary wires or pure I/O!
    for (const sNet of subExt.nets) {
      const mapped = formatSpiceNode(mapAnon(sNet.name), true);
      if (!mapped || mapped === 'VDD' || mapped === 'GND' || seenPort.has(mapped)) continue;
      if (!allUsedNets.has(mapped)) continue;
      const probeTile =
        sNet.tiles.find((t) => t.layer === 'metal2' || t.layer === 'metal1' || t.layer === 'metal3') ??
        sNet.tiles.find((t) => t.layer === 'poly') ??
        sNet.tiles.find((t) => t.layer !== 'nwell');
      if (!probeTile) continue;
      const px = Math.round((probeTile.x1 + probeTile.x2) / 2);
      const py = Math.round((probeTile.y1 + probeTile.y2) / 2);
      const isPureIn = consumed.has(mapped) && !driven.has(mapped);
      const isPureOut = driven.has(mapped) && !consumed.has(mapped) && !/^(N_INT_|U\d+_)/i.test(mapped);
      if (isPureIn || (isPureOut && !/^N\d+$/i.test(mapped))) {
        addPort(mapped, { x: px, y: py, layer: probeTile.layer });
      } else {
        const extProbe = probeExternalConnection(cid, px, py, probeTile.layer, parentLookup);
        if (extProbe.isExternal) {
          addPort(mapped, { x: px, y: py, layer: probeTile.layer });
        }
      }
    }

    // Order ports cleanly: inputs first, then outputs, then VDD, then GND (matches Schematic `.subckt`!)
    const outRe = /^(OUT|VOUT|IOUT|Y\d*|Q\d*|QB\d*|COUT)/i;
    const inPorts = signalPorts.filter((p) => !outRe.test(p) && !(driven.has(p) && !consumed.has(p))).sort();
    const outPorts = signalPorts.filter((p) => !inPorts.includes(p)).sort();
    const ports: string[] = [...inPorts, ...outPorts];
    if (usesVdd) {
      ports.push('VDD');
      if (!pinAnchors.has('VDD')) {
        const a = anonNetAnchors.get('VDD');
        if (a) pinAnchors.set('VDD', a);
        else {
          const vn = subExt.nets.find((n) => n.isSupply);
          if (vn && vn.tiles.length > 0) {
            const t = vn.tiles.find((x) => x.layer === 'metal1' || x.layer === 'metal2') ?? vn.tiles[0];
            pinAnchors.set('VDD', { x: Math.round((t.x1 + t.x2) / 2), y: Math.round((t.y1 + t.y2) / 2), layer: t.layer });
          }
        }
      }
    }
    if (usesGnd) {
      ports.push('GND');
      if (!pinAnchors.has('GND')) {
        const a = anonNetAnchors.get('GND');
        if (a) pinAnchors.set('GND', a);
        else {
          const gn = subExt.nets.find((n) => n.isGround);
          if (gn && gn.tiles.length > 0) {
            const t = gn.tiles.find((x) => x.layer === 'metal1' || x.layer === 'metal2') ?? gn.tiles[0];
            pinAnchors.set('GND', { x: Math.round((t.x1 + t.x2) / 2), y: Math.round((t.y1 + t.y2) / 2), layer: t.layer });
          }
        }
      }
    }

    // Guarantee every port has a physical anchor inside `def`
    for (const p of ports) {
      if (pinAnchors.has(p)) continue;
      const fromAnon = anonNetAnchors.get(p);
      if (fromAnon) {
        pinAnchors.set(p, fromAnon);
        continue;
      }
      const matchNet = subExt.nets.find((n) => formatSpiceNode(mapAnon(n.name), true) === p);
      if (matchNet && matchNet.tiles.length > 0) {
        const t =
          matchNet.tiles.find((x) => x.layer === 'metal2' || x.layer === 'metal1') ??
          matchNet.tiles.find((x) => x.layer !== 'nwell') ??
          matchNet.tiles[0];
        pinAnchors.set(p, {
          x: Math.round((t.x1 + t.x2) / 2),
          y: Math.round((t.y1 + t.y2) / 2),
          layer: t.layer,
        });
      }
    }

    // 4. Filter out devices already emitted inside nested promoted child subcircuits
    const localOwnMosfets = enrichedMosfets.filter((m) => {
      const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
      const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
      return !childWorldMosCenters.findNear(cx, cy, 0.6);
    });
    const promotedChildGroupIds = new Set(Array.from(promotedChildIds).map((id) => `hier:${id}`));
    const localOwnPassives = enrichedPassives.filter(
      (p) => !p.groupId || !promotedChildGroupIds.has(p.groupId)
    );

    // 5. Emit `.subckt <NAME> <PORTS>` body
    const subcktName = makeUniqueSubcktName(def.name);
    const subLines: string[] = [];
    subLines.push(
      lang === 'en'
        ? `* Subcircuit Master: ${subcktName} (${subMosCount} MOSFET${subMosCount === 1 ? '' : 's'}${subPasCount > 0 ? `, ${subPasCount} R/C` : ''})`
        : `* Alt Devre Ana Hücresi: ${subcktName} (${subMosCount} MOSFET${subPasCount > 0 ? `, ${subPasCount} R/C` : ''})`
    );
    subLines.push(`.subckt ${subcktName} ${ports.length > 0 ? ports.join(' ') : 'VDD GND'}`);

    if (childCallLines.length > 0) {
      for (const cl of childCallLines) subLines.push(cl);
    }
    for (const m of localOwnMosfets) {
      appendMosfetSpiceLines(subLines, m, options, usesGnd);
    }
    for (const p of localOwnPassives) {
      const modelNote = p.pdkModel ? ` ; ${p.pdkModel}` : '';
      subLines.push(
        `${p.id} ${formatSpiceNode(p.netA, usesGnd)} ${formatSpiceNode(p.netB, usesGnd)} ${p.valueText}${modelNote}`
      );
    }

    // Internal-only parasitic caps inside `.subckt` (zero double-counting with top-level!)
    const portSet = new Set(ports);
    const privateInternalNets = new Set<string>();
    if (options.includeParasiticCaps) {
      let cIdx = 1;
      for (const net of subExt.nets) {
        if (net.isGround) continue;
        const normN = formatSpiceNode(mapAnon(net.name), true);
        if (portSet.has(normN)) continue;
        if (childPrivateNets.has(normNetName(net.name))) continue;
        privateInternalNets.add(normNetName(net.name));
        if (net.totalCapFf >= options.minParasiticCapFf) {
          subLines.push(
            `Cpar_${cIdx++} ${normN} ${usesGnd ? 'GND' : '0'} ${net.totalCapFf.toFixed(3)}fF ; Internal interconnect cap`
          );
        }
      }
    } else {
      for (const net of subExt.nets) {
        if (net.isGround) continue;
        const normN = formatSpiceNode(mapAnon(net.name), true);
        if (!portSet.has(normN)) privateInternalNets.add(normNetName(net.name));
      }
    }
    for (const cpn of childPrivateNets) privateInternalNets.add(cpn);

    subLines.push(`.ends ${subcktName}`);

    const compiled: CompiledLayoutSubckt = {
      cellId: cid,
      subcktName,
      ports,
      pinAnchors,
      localMosCenters: subExt.mosfets.map((m) => ({
        cx: (m.channelBbox.x1 + m.channelBbox.x2) / 2,
        cy: (m.channelBbox.y1 + m.channelBbox.y2) / 2,
      })),
      privateInternalNets,
      subcktLines: subLines,
    };
    compiledByCellId.set(cid, compiled);
    orderedSubckts.push(compiled);
    return compiled;
  };

  // Compile every top-level referenced master cell
  for (const inst of topInstances) {
    compileMaster(inst.cellId, topLookup, new Set<string>());
  }
  if (orderedSubckts.length === 0) return null;

  // Build top-level instance call list & track owned MOSFETs / passives / private nets
  const promotedTopInstIds = new Set<string>();
  const promotedWorldMosCenters = new MosCenterSpatialMap<true>();
  const privateTopNetNames = new Set<string>();
  const pendingCalls: Array<{ xName: string; sub: CompiledLayoutSubckt; rawActuals: string[] }> = [];
  const usedTopXNames = new Set<string>();

  for (const inst of topInstances) {
    const sub = compiledByCellId.get(inst.cellId);
    if (!sub) continue;
    promotedTopInstIds.add(inst.id);
    const cols = Math.max(1, inst.cols ?? 1);
    const rows = Math.max(1, inst.rows ?? 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const xf = buildInstanceTransform(inst, c, r);
        for (const mc of sub.localMosCenters) {
          const wMc = transformPoint(mc.cx, mc.cy, xf);
          promotedWorldMosCenters.add(wMc.x, wMc.y, true);
        }

        const tileTag = cols * rows > 1 ? `${inst.name}_${r}_${c}` : inst.name;
        const cleanInstBase = sanitizeSpiceSubcktName(tileTag, `U${pendingCalls.length + 1}`);
        const xBase = cleanInstBase.startsWith('X') ? cleanInstBase : `X${cleanInstBase}`;
        let xName = xBase;
        let dup = 2;
        while (usedTopXNames.has(xName)) xName = `${xBase}_${dup++}`;
        usedTopXNames.add(xName);

        const rawActuals: string[] = [];
        for (const p of sub.ports) {
          const anchor = sub.pinAnchors.get(p);
          let resolved: string | null = null;
          if (anchor) {
            const wPt = transformPoint(anchor.x, anchor.y, xf);
            resolved = topLookup.tileIndex.findAtPoint(wPt.x, wPt.y, anchor.layer);
          }
          if (!resolved) resolved = p;
          rawActuals.push(resolved);
        }
        pendingCalls.push({ xName, sub, rawActuals });

        // Mark strictly private internal nets of this instance so top-level Cpar doesn't double-count them!
        const tilePrefix = `${normNetName(cols * rows > 1 ? `${inst.name}_${c}_${r}` : inst.name)}:`;
        for (const pn of sub.privateInternalNets) {
          privateTopNetNames.add(`${tilePrefix}${pn}`);
        }
      }
    }
  }

  // Loose top-level MOSFETs & passives NOT owned by any promoted SREF
  const looseMosfets = topExtraction.mosfets.filter((m) => {
    const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
    const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
    return !promotedWorldMosCenters.findNear(cx, cy, 0.6);
  });
  const promotedHierGroupIds = new Set(Array.from(promotedTopInstIds).map((id) => `hier:${id}`));
  const loosePassives = (topExtraction.passives ?? []).filter(
    (p) => !p.groupId || !promotedHierGroupIds.has(p.groupId)
  );

  // Single wrapped SREF cleanup: `I_MY_SUBCELL_0:A` -> clean top-level port `A`, `Y` (matches Schematic & Testbench!)
  const singleSoleCleanMap = new Map<string, string>();
  const topInputHints: string[] = [];
  const topPortNets: string[] = [];
  const topUseGnd = options.asSubckt;

  if (pendingCalls.length === 1 && looseMosfets.length === 0 && loosePassives.length === 0) {
    const sole = pendingCalls[0];
    const usedClean = new Set<string>();
    const outRe = /^(OUT|VOUT|IOUT|Y\d*|Q\d*|QB\d*|COUT)/i;
    sole.sub.ports.forEach((p, idx) => {
      const raw = sole.rawActuals[idx];
      if (isGndToken(raw) || isVddToken(raw)) return;
      const base = raw.includes(':') ? raw.split(':').pop() || p : raw;
      const clean = formatSpiceNode(base, topUseGnd);
      if (clean && !usedClean.has(clean)) {
        usedClean.add(clean);
        singleSoleCleanMap.set(raw, clean);
        sole.rawActuals[idx] = clean;
        topPortNets.push(clean);
        if (!outRe.test(clean)) topInputHints.push(clean);
      }
    });
    if (sole.sub.ports.includes('VDD')) topPortNets.push('VDD');
    if (sole.sub.ports.includes('GND')) topPortNets.push(topUseGnd ? 'GND' : '0');
  } else {
    for (const net of topExtraction.nets) {
      if (net.isLabeled && !privateTopNetNames.has(normNetName(net.name))) {
        topPortNets.push(formatSpiceNode(net.name, topUseGnd));
      }
    }
  }

  const topInstanceLines = pendingCalls.map(({ xName, sub, rawActuals }) => {
    const formatted = rawActuals.map((a) => formatSpiceNode(a, topUseGnd));
    return `${xName} ${formatted.join(' ')} ${sub.subcktName}`;
  });

  return {
    subcktDefs: orderedSubckts,
    topInstanceLines,
    looseMosfets,
    loosePassives,
    topPortNets: Array.from(new Set(topPortNets)),
    topInputHints,
    privateTopNetNames,
    singleSoleCleanMap,
  };
}

export function generateSpiceNetlist(
  extraction: ExtractionResult,
  tech: TechFile,
  options: SpiceExportOptions,
  lang: Language = 'en',
  hierContext?: SpiceHierarchyContext
): string {
  const lines: string[] = [];
  const cellName = (options.cellName || 'CMOS_CELL').replace(/\s+/g, '_');

  const wantHierarchy = options.preserveHierarchy !== false;
  const hierBuild =
    wantHierarchy && hierContext && hierContext.instances.length > 0
      ? compileHierarchicalLayoutSpice(
          hierContext.topBoxes,
          hierContext.topLabels,
          hierContext.instances,
          hierContext.cellLibrary,
          extraction,
          tech,
          options,
          lang
        )
      : null;

  lines.push(`* ====================================================================`);
  const extractedPassives = extraction.passives ?? [];
  if (lang === 'en') {
    lines.push(
      `* VLSI Studio v${APP_VERSION} (by Baykal Sarıoğlu) — ${hierBuild ? 'Hierarchical ' : ''}Extracted SPICE Netlist`
    );
    lines.push(`* Simulator  : Standard SPICE / ngspice compatible`);
    lines.push(`* Cell Name  : ${cellName}`);
    lines.push(`* Technology : ${tech.name} (1λ = ${tech.lambdaUm} µm)`);
    lines.push(
      `* Extracted  : ${extraction.mosfets.length} MOSFET(s)${extractedPassives.length > 0 ? `, ${extractedPassives.length} R/C Passive(s)` : ''}${hierBuild ? `, ${hierBuild.subcktDefs.length} Subcircuit Master(s) (${hierBuild.topInstanceLines.length} X-Inst)` : ''}, ${extraction.nets.length} Electrical Node(s)`
    );
  } else {
    lines.push(
      `* VLSI Studio v${APP_VERSION} (Baykal Sarıoğlu) — ${hierBuild ? 'Hiyerarşik ' : ''}Otomatik Çıkarılan SPICE Netlist`
    );
    lines.push(`* Simülatör  : Standart SPICE / ngspice uyumlu`);
    lines.push(`* Hücre Adı  : ${cellName}`);
    lines.push(`* Teknoloji  : ${tech.name} (1λ = ${tech.lambdaUm} µm)`);
    lines.push(
      `* Özütlenen  : ${extraction.mosfets.length} MOSFET${extractedPassives.length > 0 ? `, ${extractedPassives.length} R/C Pasif` : ''}${hierBuild ? `, ${hierBuild.subcktDefs.length} Alt Devre (${hierBuild.topInstanceLines.length} X-Blok)` : ''}, ${extraction.nets.length} Düğüm (Net)`
    );
  }
  lines.push(`* ====================================================================`);
  lines.push(``);

  if (options.useScaleOption) {
    lines.push(
      lang === 'en'
        ? `* Lambda scaling enabled (1 unit = ${tech.lambdaUm}u)`
        : `* Lambda ölçekleme aktif (1 birimin fiziksel karşılığı: ${tech.lambdaUm}u)`
    );
    lines.push(`.option scale=${tech.lambdaUm}u`);
    lines.push(``);
  }

  if (hierBuild) {
    lines.push(
      lang === 'en'
        ? `* --- Hierarchical Subcircuit Definitions (Extracted from Layout SREF/AREF) ---`
        : `* --- Hiyerarşik Alt Devre Tanımları (Layout SREF/AREF Çıkarımı) ---`
    );
    for (const def of hierBuild.subcktDefs) {
      for (const sl of def.subcktLines) lines.push(sl);
      lines.push(``);
    }

    if (options.asSubckt) {
      const portStr = hierBuild.topPortNets.length > 0 ? hierBuild.topPortNets.join(' ') : 'VDD GND';
      lines.push(`.subckt ${cellName} ${portStr}`);
      lines.push(``);
    }

    lines.push(
      lang === 'en'
        ? `* --- Top-Level Subcircuit Instances (${cellName}) ---`
        : `* --- Üst Düzey Alt Devre Örnekleri (${cellName}) ---`
    );
    for (const xl of hierBuild.topInstanceLines) {
      lines.push(xl);
    }

    if (hierBuild.looseMosfets.length > 0) {
      lines.push(``);
      lines.push(
        lang === 'en'
          ? `* --- Top-Level Standalone Transistors (MOSFETs) ---`
          : `* --- Üst Düzey Bağımsız Transistörler (MOSFETs) ---`
      );
      for (const m of hierBuild.looseMosfets) {
        appendMosfetSpiceLines(lines, m, options, options.asSubckt);
      }
    }

    if (hierBuild.loosePassives.length > 0) {
      lines.push(``);
      lines.push(
        lang === 'en'
          ? `* --- Top-Level On-Chip Passives (Poly Resistors, MIM & MOM Capacitors) ---`
          : `* --- Üst Düzey Yonga İçi Pasifler (Poly Direnç, MIM & MOM Kapasitör) ---`
      );
      for (const p of hierBuild.loosePassives) {
        const modelNote = p.pdkModel ? ` ; ${p.pdkModel}` : '';
        lines.push(
          `${p.id} ${formatSpiceNode(p.netA, options.asSubckt)} ${formatSpiceNode(p.netB, options.asSubckt)} ${p.valueText}${modelNote}`
        );
      }
    }

    if (options.includeParasiticCaps) {
      lines.push(``);
      lines.push(
        lang === 'en'
          ? `* --- Top-Level Node Parasitic Capacitances (to Substrate / GND) ---`
          : `* --- Üst Düzey Düğüm Parazitik Kapasitansları (Substrat / Toprağa Karşı) ---`
      );
      let cIdx = 1;
      for (const net of extraction.nets) {
        if (net.isGround) continue;
        if (hierBuild.privateTopNetNames.has(normNetName(net.name))) continue;
        if (net.totalCapFf >= options.minParasiticCapFf) {
          const mappedName = hierBuild.singleSoleCleanMap.get(net.name) ?? formatSpiceNode(net.name, options.asSubckt);
          lines.push(
            lang === 'en'
              ? `Cpar_${cIdx++} ${mappedName} ${options.asSubckt ? 'GND' : '0'} ${net.totalCapFf.toFixed(3)}fF ; Interconnect capacitance`
              : `Cpar_${cIdx++} ${mappedName} ${options.asSubckt ? 'GND' : '0'} ${net.totalCapFf.toFixed(3)}fF ; Katman ara bağlantı kapasitansı`
          );
        }
      }
      if (cIdx === 1) {
        lines.push(
          lang === 'en'
            ? `* (No top-level parasitic capacitance above threshold ${options.minParasiticCapFf}fF)`
            : `* (Eşik değer ${options.minParasiticCapFf}fF üzerinde üst düzey parazitik kapasitans yok)`
        );
      }
    }

    if (options.asSubckt) {
      lines.push(``);
      lines.push(`.ends ${cellName}`);
    }
  } else {
    const portNets = extraction.nets
      .filter((n) => n.isLabeled)
      .map((n) => formatSpiceNode(n.name, options.asSubckt));

    if (options.asSubckt) {
      const portStr = portNets.length > 0 ? portNets.join(' ') : 'VDD GND';
      lines.push(`.subckt ${cellName} ${portStr}`);
      lines.push(``);
    }

    lines.push(
      lang === 'en'
        ? `* --- Transistors (MOSFETs: Drain Gate Source Bulk Model) ---`
        : `* --- Transistörler (MOSFETs: Drain Gate Source Bulk Model) ---`
    );
    if (extraction.mosfets.length === 0) {
      lines.push(
        lang === 'en'
          ? `* [Warning] No Poly + Diffusion overlap (MOSFET) found in layout.`
          : `* [Uyarı] Çizimde henüz Poly + Diffusion kesişimi (MOSFET) bulunamadı.`
      );
    } else {
      for (const m of extraction.mosfets) {
        appendMosfetSpiceLines(lines, m, options, options.asSubckt);
      }
    }

    if (extractedPassives.length > 0) {
      lines.push(``);
      lines.push(
        lang === 'en'
          ? `* --- Physical On-Chip Passives (Poly Resistors, MIM & MOM Capacitors) ---`
          : `* --- Yonga İçi Fiziksel Pasifler (Poly Dirençler, MIM ve MOM Kapasitörler) ---`
      );
      for (const p of extractedPassives) {
        const modelNote = p.pdkModel ? ` ; ${p.pdkModel}` : '';
        lines.push(
          `${p.id} ${formatSpiceNode(p.netA, options.asSubckt)} ${formatSpiceNode(p.netB, options.asSubckt)} ${p.valueText}${modelNote}`
        );
      }
    }

    if (options.includeParasiticCaps) {
      lines.push(``);
      lines.push(
        lang === 'en'
          ? `* --- Node Parasitic Capacitances (to Substrate / GND) ---`
          : `* --- Düğüm Parazitik Kapasitansları (Substrat / Toprağa Karşı) ---`
      );
      let cIdx = 1;
      for (const net of extraction.nets) {
        if (net.isGround) continue;
        if (net.totalCapFf >= options.minParasiticCapFf) {
          lines.push(
            lang === 'en'
              ? `Cpar_${cIdx++} ${formatSpiceNode(net.name, options.asSubckt)} ${options.asSubckt ? 'GND' : '0'} ${net.totalCapFf.toFixed(3)}fF ; Interconnect capacitance`
              : `Cpar_${cIdx++} ${formatSpiceNode(net.name, options.asSubckt)} ${options.asSubckt ? 'GND' : '0'} ${net.totalCapFf.toFixed(3)}fF ; Katman ara bağlantı kapasitansı`
          );
        }
      }
      if (cIdx === 1) {
        lines.push(
          lang === 'en'
            ? `* (No parasitic capacitance above threshold ${options.minParasiticCapFf}fF)`
            : `* (Eşik değer ${options.minParasiticCapFf}fF üzerinde parazitik kapasitans yok)`
        );
      }
    }

    if (options.asSubckt) {
      lines.push(``);
      lines.push(`.ends ${cellName}`);
    }
  }

  if (options.useIncludeDirective) {
    const prmFile = tech.prmFileName || 'sky130.prm';
    lines.push(``);
    lines.push(
      lang === 'en'
        ? `* --- External Technology Model File (${prmFile}) ---`
        : `* --- Harici Teknoloji Model Dosyası (${prmFile}) ---`
    );
    lines.push(`.include "${prmFile}"`);
  } else if (options.includeModelCards) {
    lines.push(``);
    if (tech.rawSpiceModels) {
      lines.push(tech.rawSpiceModels.trim());
    } else {
      const nm = tech.models.nmos;
      const pm = tech.models.pmos;
      lines.push(
        lang === 'en'
          ? `* --- Technology SPICE Model Cards (${tech.processNode}) ---`
          : `* --- Teknoloji SPICE Model Kartları (${tech.processNode}) ---`
      );
      lines.push(
        `.model ${nm.modelName} NMOS (LEVEL=${nm.level} VTO=${nm.vto} KP=${nm.kp} GAMMA=${nm.gamma} PHI=${nm.phi} LAMBDA=${nm.lambda} TOX=${nm.tox} CJ=${nm.cj} CJSW=${nm.cjsw} CGSO=${nm.cgso} CGDO=${nm.cgdo})`
      );
      lines.push(
        `.model ${pm.modelName} PMOS (LEVEL=${pm.level} VTO=${pm.vto} KP=${pm.kp} GAMMA=${pm.gamma} PHI=${pm.phi} LAMBDA=${pm.lambda} TOX=${pm.tox} CJ=${pm.cj} CJSW=${pm.cjsw} CGSO=${pm.cgso} CGDO=${pm.cgdo})`
      );
    }
  }

  if (options.includeTestbench) {
    lines.push(``);
    lines.push(
      lang === 'en'
        ? `* --- Simulation Testbench Stimuli (Standard SPICE / ngspice) ---`
        : `* --- Örnek Simülasyon Testbench (Standart SPICE / ngspice) ---`
    );
    lines.push(`Vdd VDD 0 DC ${options.vddVoltage}`);

    const inputNetNames: string[] =
      hierBuild && hierBuild.topInputHints.length > 0
        ? hierBuild.topInputHints
        : extraction.nets
            .filter(
              (n) =>
                n.isLabeled &&
                !n.isGround &&
                !n.isSupply &&
                !n.name.includes(':') &&
                !['OUT', 'Y', 'Z', 'Q', 'OUT_N'].includes(n.name.toUpperCase())
            )
            .map((n) => n.name);

    if (inputNetNames.length > 0) {
      inputNetNames.forEach((inNetName, idx) => {
        const periodNs = (idx + 1) * 20;
        const pulseW = periodNs / 2;
        lines.push(
          `V_${inNetName} ${inNetName} 0 PULSE(0 ${options.vddVoltage} 2n 0.2n 0.2n ${pulseW}n ${periodNs}n)`
        );
      });
    } else {
      lines.push(
        `* V_in IN 0 PULSE(0 ${options.vddVoltage} 2n 0.2n 0.2n 10n 20n)`
      );
    }

    lines.push(`.tran 0.05n 45n`);
    lines.push(`* .dc V_${inputNetNames[0] || 'IN'} 0 ${options.vddVoltage} 0.05`);
  }

  lines.push(``);
  lines.push(`.end`);
  return lines.join('\n');
}

export function exportMagicMagFile(
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  _tech: TechFile
): string {
  const lines: string[] = [
    `magic`,
    `tech scmos`,
    `timestamp ${Math.floor(Date.now() / 1000)}`,
  ];

  const orderedLayers = Array.from(
    new Set<LayerId>([...LAYER_ORDER, ...Object.keys(_tech.layers || {}), ...boxes.map((b) => b.layer)])
  );
  for (const layerId of orderedLayers) {
    const lBoxes = boxes.filter((b) => b.layer === layerId);
    if (lBoxes.length === 0) continue;
    lines.push(`<< ${layerId} >>`);
    for (const b of lBoxes) {
      const x1 = Math.min(b.x1, b.x2);
      const y1 = Math.min(b.y1, b.y2);
      const x2 = Math.max(b.x1, b.x2);
      const y2 = Math.max(b.y1, b.y2);
      lines.push(`rect ${x1} ${y1} ${x2} ${y2}`);
    }
  }

  if (labels.length > 0) {
    lines.push(`<< labels >>`);
    for (const lbl of labels) {
      lines.push(
        `rlabel ${lbl.layer} ${lbl.x} ${lbl.y} ${lbl.x} ${lbl.y} 1 ${lbl.text}`
      );
    }
  }

  lines.push(`<< end >>`);
  return lines.join('\n');
}

export function importMagicMagFile(
  magText: string,
  tech: TechFile
): { boxes: LayoutBox[]; labels: LayoutLabel[] } {
  const boxes: LayoutBox[] = [];
  const labels: LayoutLabel[] = [];

  const aliasMap = new Map<string, LayerId>();
  for (const layerId of Object.keys(tech.layers || {})) {
    aliasMap.set(layerId.toLowerCase(), layerId);
    const lDef = tech.layers[layerId];
    if (lDef?.pdkLayerName) {
      aliasMap.set(lDef.pdkLayerName.toLowerCase(), layerId);
    }
    for (const alias of lDef?.magicAliases || []) {
      aliasMap.set(alias.toLowerCase(), layerId);
    }
  }

  let currentSection = '';
  const lines = magText.split(/\r?\n/);
  let idCount = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const secMatch = line.match(/^<<\s*([^\s>]+)\s*>>$/);
    if (secMatch) {
      currentSection = secMatch[1].toLowerCase();
      continue;
    }

    if (currentSection === 'end') break;

    const tokens = line.split(/\s+/);
    if (tokens[0] === 'rect' && tokens.length >= 5) {
      const x1 = parseInt(tokens[1], 10);
      const y1 = parseInt(tokens[2], 10);
      const x2 = parseInt(tokens[3], 10);
      const y2 = parseInt(tokens[4], 10);
      if (!isNaN(x1) && !isNaN(y1) && !isNaN(x2) && !isNaN(y2)) {
        if (currentSection === 'ntransistor' || currentSection === 'nfet') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'ndiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'poly', x1, y1, x2, y2 });
        } else if (currentSection === 'ptransistor' || currentSection === 'pfet') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'pdiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'poly', x1, y1, x2, y2 });
        } else if (currentSection === 'ndcontact' || currentSection === 'ndc') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'ndiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'metal1', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'contact', x1, y1, x2, y2 });
        } else if (currentSection === 'pdcontact' || currentSection === 'pdc') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'pdiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'metal1', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'contact', x1, y1, x2, y2 });
        } else if (currentSection === 'polycontact' || currentSection === 'pc') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'poly', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'metal1', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'contact', x1, y1, x2, y2 });
        } else {
          const mapped = aliasMap.get(currentSection);
          if (mapped) {
            boxes.push({ id: `mag-${idCount++}`, layer: mapped, x1, y1, x2, y2 });
          }
        }
      }
    } else if (currentSection === 'labels' && tokens[0] === 'rlabel' && tokens.length >= 8) {
      const rawLayer = tokens[1].toLowerCase();
      const x1 = parseInt(tokens[2], 10);
      const y1 = parseInt(tokens[3], 10);
      const text = tokens.slice(7).join(' ');
      const mapped = aliasMap.get(rawLayer) || 'metal1';
      if (!isNaN(x1) && !isNaN(y1) && text) {
        labels.push({
          id: `lbl-${idCount++}`,
          layer: mapped,
          x: x1,
          y: y1,
          text,
        });
      }
    }
  }

  return { boxes, labels };
}
