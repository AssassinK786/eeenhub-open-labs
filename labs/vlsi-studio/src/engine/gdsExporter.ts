import {
  CellDefinition,
  CellInstance,
  LayerId,
  LayoutBox,
  LayoutLabel,
  TechFile,
  TechLayerDef,
} from '../types/vlsi';
import {
  buildInstanceTransform,
  decomposeTransformToGds,
  gdsTransformToInstanceOrient,
  getTopologicalCellOrder,
} from './hierarchyEngine';

export interface GdsLayerSpec {
  layer: number;
  datatype: number;
  textLayer?: number;
  textDatatype?: number;
  /** Optional implant layer automatically emitted around diffusion/tap (e.g. Sky130 nsdm/psdm) */
  implantLayer?: number;
  implantDatatype?: number;
  implantEncloseLambda?: number;
}

export interface GdsExportResult {
  bytes: Uint8Array;
  fileName: string;
  pdkMapName: string;
  polygonCount: number;
  labelCount: number;
  subcellCount: number;
  instanceCount?: number;
}

export interface GdsImportResult {
  cellName: string;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances?: CellInstance[];
  cellLibrary?: Record<string, CellDefinition>;
  /** Optional color-coded visual layers synthesized when importing unmapped GDS layers */
  extraTechLayers?: Record<string, TechLayerDef>;
  importedPolygons: number;
  skippedPolygons: number;
  dbUnitMeters: number;
}

export const GDS_VISUAL_PALETTE: ReadonlyArray<{ color: string; border: string }> = [
  { color: '#38bdf8', border: '#7dd3fc' },
  { color: '#34d399', border: '#6ee7b7' },
  { color: '#f59e0b', border: '#fcd34d' },
  { color: '#f472b6', border: '#f9a8d4' },
  { color: '#a78bfa', border: '#c4b5fd' },
  { color: '#fb7185', border: '#fda4af' },
  { color: '#22d3ee', border: '#67e8f9' },
  { color: '#fb923c', border: '#fdba74' },
  { color: '#4ade80', border: '#86efac' },
  { color: '#60a5fa', border: '#93c5fd' },
  { color: '#e879f9', border: '#f0abfc' },
  { color: '#2dd4bf', border: '#5eead4' },
  { color: '#facc15', border: '#fde047' },
  { color: '#818cf8', border: '#a5b4fc' },
  { color: '#a3e635', border: '#bef264' },
  { color: '#f87171', border: '#fca5a5' },
];

export function getVisualGdsLayerId(layer: number, datatype: number): LayerId {
  return `custom_gds_${layer}_${datatype}`;
}

export function getVisualGdsLayerColor(
  layer: number,
  datatype: number
): { color: string; border: string } {
  const idx = ((layer * 7 + datatype * 3) >>> 0) % GDS_VISUAL_PALETTE.length;
  return GDS_VISUAL_PALETTE[idx];
}

function buildVisualGdsLayerDef(layer: number, datatype: number): TechLayerDef {
  const id = getVisualGdsLayerId(layer, datatype);
  const { color, border } = getVisualGdsLayerColor(layer, datatype);
  const tag = `GDS ${layer}/${datatype}`;
  return {
    id,
    name: id,
    enName: tag,
    trName: tag,
    magicAliases: [id, `gds_${layer}_${datatype}`],
    color,
    borderColor: border,
    pattern: 'solid',
    opacity: 0.52,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 0,
    minWidthLambda: 1,
    minSpacingLambda: 1,
    shortcut: '',
    zOrder: 18 + (layer % 32),
    tier: 'custom',
    role: 'custom',
    pdkLayerName: tag,
    gdsLayer: layer,
    gdsDatatype: datatype,
    enDescription: `Auto-colored visual inspection layer for GDSII ${layer}/${datatype}. Load a matching PDK .tf / .layermap for physical extraction.`,
    description: `GDSII ${layer}/${datatype} için otomatik renklendirilmiş görsel inceleme katmanı. Fiziksel çıkarım için eşleşen PDK .tf / .layermap yükleyin.`,
  };
}

// ============================================================================
// AUTHENTIC OPEN-SOURCE PDK & GENERIC GDSII LAYER / DATATYPE MAPS
// ============================================================================

const SKY130_GDS_MAP: Record<LayerId, GdsLayerSpec> = {
  nwell: { layer: 64, datatype: 20, textLayer: 64, textDatatype: 5 },
  ndiff: {
    layer: 65,
    datatype: 20,
    implantLayer: 93,
    implantDatatype: 44, // nsdm.drawing
    implantEncloseLambda: 1,
  },
  pdiff: {
    layer: 65,
    datatype: 20,
    implantLayer: 94,
    implantDatatype: 20, // psdm.drawing
    implantEncloseLambda: 1,
  },
  ntap: {
    layer: 65,
    datatype: 44, // tap.drawing
    implantLayer: 93,
    implantDatatype: 44, // nsdm.drawing
    implantEncloseLambda: 1,
  },
  ptap: {
    layer: 65,
    datatype: 44, // tap.drawing
    implantLayer: 94,
    implantDatatype: 20, // psdm.drawing
    implantEncloseLambda: 1,
  },
  poly: { layer: 66, datatype: 20, textLayer: 66, textDatatype: 5 },
  contact: { layer: 66, datatype: 44 }, // licon1.drawing
  metal1: { layer: 68, datatype: 20, textLayer: 68, textDatatype: 5 },
  via1: { layer: 68, datatype: 44 }, // via.drawing
  metal2: { layer: 69, datatype: 20, textLayer: 69, textDatatype: 5 },
  via2: { layer: 69, datatype: 44 }, // via2.drawing
  metal3: { layer: 70, datatype: 20, textLayer: 70, textDatatype: 5 },
  via3: { layer: 70, datatype: 44 }, // via3.drawing
  metal4: { layer: 71, datatype: 20, textLayer: 71, textDatatype: 5 },
  via4: { layer: 71, datatype: 44 }, // via4.drawing
  metal5: { layer: 72, datatype: 20, textLayer: 72, textDatatype: 5 },
  via5: { layer: 72, datatype: 44 },
  metal6: { layer: 73, datatype: 20, textLayer: 73, textDatatype: 5 },
  dnwell: { layer: 64, datatype: 18 }, // dnwell.drawing
  hv_ox: { layer: 75, datatype: 20 }, // hvi.drawing
  res_high: { layer: 86, datatype: 20 }, // rpm.drawing
  res_xhigh: { layer: 79, datatype: 20 }, // urpm.drawing
  mim_cap: { layer: 89, datatype: 44 }, // capm.drawing
  passiv: { layer: 76, datatype: 20 }, // pad.drawing
  prbndry: { layer: 235, datatype: 4 }, // prBoundary.boundary
  ind_mk: { layer: 81, datatype: 14 }, // areaid.rf
};

const GF180MCU_GDS_MAP: Record<LayerId, GdsLayerSpec> = {
  nwell: { layer: 21, datatype: 0, textLayer: 21, textDatatype: 10 },
  ndiff: {
    layer: 22,
    datatype: 0, // COMP
    implantLayer: 32,
    implantDatatype: 0, // Nplus
    implantEncloseLambda: 1,
  },
  pdiff: {
    layer: 22,
    datatype: 0,
    implantLayer: 31,
    implantDatatype: 0, // Pplus
    implantEncloseLambda: 1,
  },
  ntap: {
    layer: 22,
    datatype: 0,
    implantLayer: 32,
    implantDatatype: 0,
    implantEncloseLambda: 1,
  },
  ptap: {
    layer: 22,
    datatype: 0,
    implantLayer: 31,
    implantDatatype: 0,
    implantEncloseLambda: 1,
  },
  poly: { layer: 30, datatype: 0, textLayer: 30, textDatatype: 10 },
  contact: { layer: 33, datatype: 0 },
  metal1: { layer: 34, datatype: 0, textLayer: 34, textDatatype: 10 },
  via1: { layer: 35, datatype: 0 },
  metal2: { layer: 36, datatype: 0, textLayer: 36, textDatatype: 10 },
  via2: { layer: 38, datatype: 0 },
  metal3: { layer: 42, datatype: 0, textLayer: 42, textDatatype: 10 },
  via3: { layer: 40, datatype: 0 },
  metal4: { layer: 46, datatype: 0, textLayer: 46, textDatatype: 10 },
  via4: { layer: 41, datatype: 0 },
  metal5: { layer: 81, datatype: 0, textLayer: 81, textDatatype: 10 },
  via5: { layer: 82, datatype: 0 },
  metal6: { layer: 53, datatype: 0, textLayer: 53, textDatatype: 10 },
  dnwell: { layer: 12, datatype: 0 }, // DNWELL
  hv_ox: { layer: 55, datatype: 0 }, // Dualgate
  res_high: { layer: 49, datatype: 0 }, // SAB
  res_xhigh: { layer: 110, datatype: 5 }, // RES_MK
  mim_cap: { layer: 117, datatype: 5 }, // MIM_L_MK
  passiv: { layer: 37, datatype: 0 }, // PAD
  prbndry: { layer: 0, datatype: 0 }, // PR_bndry
  ind_mk: { layer: 151, datatype: 5 }, // IND_MK
};

const IHP_SG13G2_GDS_MAP: Record<LayerId, GdsLayerSpec> = {
  nwell: { layer: 31, datatype: 0, textLayer: 31, textDatatype: 25 },
  ndiff: {
    layer: 1,
    datatype: 0, // Activ
    implantLayer: 7,
    implantDatatype: 0, // nSD
    implantEncloseLambda: 1,
  },
  pdiff: {
    layer: 1,
    datatype: 0,
    implantLayer: 14,
    implantDatatype: 0, // pSD
    implantEncloseLambda: 1,
  },
  ntap: {
    layer: 1,
    datatype: 0,
    implantLayer: 7,
    implantDatatype: 0,
    implantEncloseLambda: 1,
  },
  ptap: {
    layer: 1,
    datatype: 0,
    implantLayer: 14,
    implantDatatype: 0,
    implantEncloseLambda: 1,
  },
  poly: { layer: 5, datatype: 0, textLayer: 5, textDatatype: 25 }, // GatPoly
  contact: { layer: 6, datatype: 0 }, // Cont
  metal1: { layer: 8, datatype: 0, textLayer: 8, textDatatype: 25 },
  via1: { layer: 19, datatype: 0 },
  metal2: { layer: 10, datatype: 0, textLayer: 10, textDatatype: 25 },
  via2: { layer: 29, datatype: 0 },
  metal3: { layer: 30, datatype: 0, textLayer: 30, textDatatype: 25 },
  via3: { layer: 49, datatype: 0 },
  metal4: { layer: 50, datatype: 0, textLayer: 50, textDatatype: 25 },
  via4: { layer: 66, datatype: 0 },
  metal5: { layer: 67, datatype: 0, textLayer: 67, textDatatype: 25 },
  via5: { layer: 125, datatype: 0 }, // TopVia1
  metal6: { layer: 126, datatype: 0, textLayer: 126, textDatatype: 25 }, // TopMetal1
  dnwell: { layer: 32, datatype: 0 }, // nBuLay
  hv_ox: { layer: 44, datatype: 0 }, // ThickGateOx
  res_high: { layer: 28, datatype: 0 }, // SalBlock
  res_xhigh: { layer: 128, datatype: 0 }, // PolyRes
  mim_cap: { layer: 36, datatype: 0 }, // MIM
  passiv: { layer: 9, datatype: 0 }, // Passiv
  prbndry: { layer: 189, datatype: 0 }, // prBoundary
  ind_mk: { layer: 27, datatype: 0 }, // IND
};

const GENERIC_SCMOS_GDS_MAP: Record<LayerId, GdsLayerSpec> = {
  nwell: { layer: 1, datatype: 0, textLayer: 1, textDatatype: 0 },
  ndiff: { layer: 2, datatype: 0, textLayer: 2, textDatatype: 0 },
  pdiff: { layer: 3, datatype: 0, textLayer: 3, textDatatype: 0 },
  ntap: { layer: 4, datatype: 0, textLayer: 4, textDatatype: 0 },
  ptap: { layer: 5, datatype: 0, textLayer: 5, textDatatype: 0 },
  poly: { layer: 6, datatype: 0, textLayer: 6, textDatatype: 0 },
  contact: { layer: 7, datatype: 0 },
  metal1: { layer: 8, datatype: 0, textLayer: 8, textDatatype: 0 },
  via1: { layer: 9, datatype: 0 },
  metal2: { layer: 10, datatype: 0, textLayer: 10, textDatatype: 0 },
  via2: { layer: 11, datatype: 0 },
  metal3: { layer: 12, datatype: 0, textLayer: 12, textDatatype: 0 },
  via3: { layer: 13, datatype: 0 },
  metal4: { layer: 14, datatype: 0, textLayer: 14, textDatatype: 0 },
  via4: { layer: 15, datatype: 0 },
  metal5: { layer: 16, datatype: 0, textLayer: 16, textDatatype: 0 },
  via5: { layer: 17, datatype: 0 },
  metal6: { layer: 18, datatype: 0, textLayer: 18, textDatatype: 0 },
  dnwell: { layer: 19, datatype: 0 },
  hv_ox: { layer: 20, datatype: 0 },
  res_high: { layer: 21, datatype: 0 },
  res_xhigh: { layer: 22, datatype: 0 },
  mim_cap: { layer: 23, datatype: 0 },
  passiv: { layer: 24, datatype: 0 },
  prbndry: { layer: 25, datatype: 0 },
  ind_mk: { layer: 26, datatype: 0 },
};

export function getGdsLayerMapForTech(tech: TechFile): {
  mapName: string;
  map: Record<string, GdsLayerSpec>;
} {
  const id = (tech.id || '').toLowerCase();
  const base = id.includes('sky130')
    ? { mapName: 'SkyWater 130nm (sky130A)', map: { ...SKY130_GDS_MAP } }
    : id.includes('gf180')
    ? { mapName: 'GlobalFoundries 180nm (gf180mcu)', map: { ...GF180MCU_GDS_MAP } }
    : id.includes('ihp') || id.includes('sg13')
    ? { mapName: 'IHP 130nm (SG13G2)', map: { ...IHP_SG13G2_GDS_MAP } }
    : { mapName: 'Generic SCMOS / FreePDK', map: { ...GENERIC_SCMOS_GDS_MAP } };

  // Collect every GDS stream (layer:datatype) explicitly declared by this TechFile so stale
  // generic fallback entries on unmatched built-in layers can NEVER hijack real PDK layers!
  const explicitStreams = new Set<string>();
  const explicitLayerIds = new Set<string>();
  for (const lid of Object.keys(tech.layers || {})) {
    const lDef = tech.layers[lid];
    if (lDef && typeof lDef.gdsLayer === 'number') {
      const dt = lDef.gdsDatatype ?? base.map[lid]?.datatype ?? 0;
      explicitStreams.add(`${lDef.gdsLayer}:${dt}`);
      explicitLayerIds.add(lid);
    }
  }

  // Merge per-layer custom GDS stream overrides & arbitrary custom/KLayout .lyp layers!
  const merged: Record<string, GdsLayerSpec> = { ...base.map };
  let fallbackStream = 200;
  let hasImportedOverrides = false;
  for (const lid of Object.keys(tech.layers || {})) {
    const lDef = tech.layers[lid];
    if (!lDef) continue;
    if (typeof lDef.gdsLayer === 'number') {
      const existing = merged[lid];
      const targetDt = lDef.gdsDatatype ?? existing?.datatype ?? 0;
      const streamChanged =
        existing && (existing.layer !== lDef.gdsLayer || existing.datatype !== targetDt);
      if (streamChanged || !existing) hasImportedOverrides = true;
      const explicitImplant =
        typeof lDef.implantGdsLayer === 'number'
          ? {
              implantLayer: lDef.implantGdsLayer,
              implantDatatype: lDef.implantGdsDatatype ?? 0,
              implantEncloseLambda: 1,
            }
          : {};
      const explicitText =
        typeof lDef.textGdsLayer === 'number'
          ? {
              textLayer: lDef.textGdsLayer,
              textDatatype: lDef.textGdsDatatype ?? 0,
            }
          : {};
      merged[lid] = streamChanged
        ? { layer: lDef.gdsLayer, datatype: targetDt, ...explicitImplant, ...explicitText }
        : {
            ...(existing || {}),
            layer: lDef.gdsLayer,
            datatype: targetDt,
            ...explicitImplant,
            ...explicitText,
          };
    } else if (!merged[lid]) {
      merged[lid] = { layer: fallbackStream++, datatype: 0 };
      hasImportedOverrides = true;
    }
  }

  // Anti-collision guard: remove unmapped base fallback entries whose stream number collides
  // with any explicitly declared PDK layer (e.g. generic nwell 1/0 colliding with PDK DIFF 1/0).
  if (explicitLayerIds.size >= 4) {
    for (const lid of Object.keys(merged)) {
      if (explicitLayerIds.has(lid)) continue;
      const spec = merged[lid];
      if (spec && explicitStreams.has(`${spec.layer}:${spec.datatype}`)) {
        delete merged[lid];
      }
    }
  }

  return {
    mapName: hasImportedOverrides && tech.name ? tech.name : base.mapName,
    map: merged,
  };
}

// ============================================================================
// GDSII STREAM FORMAT v6.0 BINARY ENCODING PRIMITIVES
// ============================================================================

/**
 * Encodes an IEEE-754 double into GDSII 8-byte IBM System/360 Excess-64 real format.
 * Value = (-1)^sign * (mantissa / 2^56) * 16^(exponent - 64)
 */
export function encodeGdsReal8(val: number): Uint8Array {
  const out = new Uint8Array(8);
  if (val === 0 || !Number.isFinite(val)) return out;

  const signBit = val < 0 ? 0x80 : 0x00;
  let mant = Math.abs(val);
  let exp = 64;

  while (mant >= 1.0) {
    mant /= 16.0;
    exp++;
  }
  while (mant < 0.0625) {
    mant *= 16.0;
    exp--;
  }

  out[0] = signBit | (exp & 0x7f);
  for (let i = 1; i <= 7; i++) {
    mant *= 256.0;
    const b = Math.floor(mant);
    out[i] = b & 0xff;
    mant -= b;
  }
  return out;
}

/**
 * Decodes a GDSII 8-byte IBM System/360 Excess-64 real back to JS number.
 */
export function decodeGdsReal8(bytes: Uint8Array, offset = 0): number {
  const b0 = bytes[offset];
  const sign = (b0 & 0x80) !== 0 ? -1 : 1;
  const exp = (b0 & 0x7f) - 64;

  let mant = 0;
  let div = 256.0;
  for (let i = 1; i <= 7; i++) {
    mant += bytes[offset + i] / div;
    div *= 256.0;
  }
  if (mant === 0) return 0;
  return sign * mant * Math.pow(16, exp);
}

export interface GdsProgressEvent {
  phase: 'read' | 'decompress' | 'parse' | 'inspect' | 'import' | 'export' | 'compress';
  pct: number;
  bytesDone?: number;
  bytesTotal?: number;
  structCount?: number;
  shapeCount?: number;
  detailEn?: string;
  detailTr?: string;
}

export type GdsProgressCallback = (ev: GdsProgressEvent) => void;

/**
 * High-speed single-buffer GDSII binary writer (eliminates millions of per-record
 * Uint8Array / DataView heap allocations when exporting large 10k-100k+ polygon chips).
 */
class GdsBinaryWriter {
  private buf: Uint8Array;
  private dv: DataView;
  private pos = 0;

  constructor(initialBytes = 65536) {
    this.buf = new Uint8Array(initialBytes);
    this.dv = new DataView(this.buf.buffer);
  }

  private ensure(extra: number) {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) return;
    let nextCap = this.buf.length;
    while (nextCap < needed) nextCap *= 2;
    const grown = new Uint8Array(nextCap);
    grown.set(this.buf.subarray(0, this.pos), 0);
    this.buf = grown;
    this.dv = new DataView(grown.buffer);
  }

  noData(recType: number) {
    this.ensure(4);
    this.dv.setUint16(this.pos, 4, false);
    this.buf[this.pos + 2] = recType;
    this.buf[this.pos + 3] = 0x00;
    this.pos += 4;
  }

  bitArray(recType: number, bits: number) {
    this.ensure(6);
    this.dv.setUint16(this.pos, 6, false);
    this.buf[this.pos + 2] = recType;
    this.buf[this.pos + 3] = 0x01;
    this.dv.setUint16(this.pos + 4, bits & 0xffff, false);
    this.pos += 6;
  }

  int16s(recType: number, values: number[]) {
    const totalLen = 4 + values.length * 2;
    this.ensure(totalLen);
    this.dv.setUint16(this.pos, totalLen, false);
    this.buf[this.pos + 2] = recType;
    this.buf[this.pos + 3] = 0x02;
    let o = this.pos + 4;
    for (let i = 0; i < values.length; i++) {
      this.dv.setInt16(o, values[i], false);
      o += 2;
    }
    this.pos += totalLen;
  }

  int32s(recType: number, values: number[]) {
    const totalLen = 4 + values.length * 4;
    this.ensure(totalLen);
    this.dv.setUint16(this.pos, totalLen, false);
    this.buf[this.pos + 2] = recType;
    this.buf[this.pos + 3] = 0x03;
    let o = this.pos + 4;
    for (let i = 0; i < values.length; i++) {
      this.dv.setInt32(o, values[i], false);
      o += 4;
    }
    this.pos += totalLen;
  }

  /** Zero-allocation fast-path emitting an entire 68-byte BOUNDARY rectangle (BOUNDARY + LAYER + DATATYPE + XY(5) + ENDEL). */
  writeBoundaryRectRecord(
    gdsLayer: number,
    gdsDatatype: number,
    x1Db: number,
    y1Db: number,
    x2Db: number,
    y2Db: number
  ) {
    this.ensure(68);
    const dv = this.dv;
    const b = this.buf;
    let p = this.pos;
    // BOUNDARY (4B)
    dv.setUint16(p, 4, false);
    b[p + 2] = REC_BOUNDARY;
    b[p + 3] = 0x00;
    p += 4;
    // LAYER (6B)
    dv.setUint16(p, 6, false);
    b[p + 2] = REC_LAYER;
    b[p + 3] = 0x02;
    dv.setInt16(p + 4, gdsLayer, false);
    p += 6;
    // DATATYPE (6B)
    dv.setUint16(p, 6, false);
    b[p + 2] = REC_DATATYPE;
    b[p + 3] = 0x02;
    dv.setInt16(p + 4, gdsDatatype, false);
    p += 6;
    // XY 5-point closed CCW rect (44B)
    dv.setUint16(p, 44, false);
    b[p + 2] = REC_XY;
    b[p + 3] = 0x03;
    dv.setInt32(p + 4, x1Db, false);
    dv.setInt32(p + 8, y1Db, false);
    dv.setInt32(p + 12, x2Db, false);
    dv.setInt32(p + 16, y1Db, false);
    dv.setInt32(p + 20, x2Db, false);
    dv.setInt32(p + 24, y2Db, false);
    dv.setInt32(p + 28, x1Db, false);
    dv.setInt32(p + 32, y2Db, false);
    dv.setInt32(p + 36, x1Db, false);
    dv.setInt32(p + 40, y1Db, false);
    p += 44;
    // ENDEL (4B)
    dv.setUint16(p, 4, false);
    b[p + 2] = REC_ENDEL;
    b[p + 3] = 0x00;
    this.pos = p + 4;
  }

  real8s(recType: number, values: number[]) {
    const totalLen = 4 + values.length * 8;
    this.ensure(totalLen);
    this.dv.setUint16(this.pos, totalLen, false);
    this.buf[this.pos + 2] = recType;
    this.buf[this.pos + 3] = 0x05;
    let o = this.pos + 4;
    for (let i = 0; i < values.length; i++) {
      this.buf.set(encodeGdsReal8(values[i]), o);
      o += 8;
    }
    this.pos += totalLen;
  }

  ascii(recType: number, text: string) {
    const clean = text.replace(/[^\x20-\x7e]/g, '_');
    const evenLen = clean.length % 2 === 0 ? clean.length : clean.length + 1;
    const totalLen = 4 + evenLen;
    this.ensure(totalLen);
    this.dv.setUint16(this.pos, totalLen, false);
    this.buf[this.pos + 2] = recType;
    this.buf[this.pos + 3] = 0x06;
    const o = this.pos + 4;
    for (let i = 0; i < clean.length; i++) {
      this.buf[o + i] = clean.charCodeAt(i) & 0x7f;
    }
    if (evenLen > clean.length) this.buf[o + clean.length] = 0;
    this.pos += totalLen;
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

// GDSII Record Type Constants
const REC_HEADER = 0x00;
const REC_BGNLIB = 0x01;
const REC_LIBNAME = 0x02;
const REC_UNITS = 0x03;
const REC_ENDLIB = 0x04;
const REC_BGNSTR = 0x05;
const REC_STRNAME = 0x06;
const REC_ENDSTR = 0x07;
const REC_BOUNDARY = 0x08;
const REC_PATH = 0x09;
const REC_SREF = 0x0a;
const REC_AREF = 0x0b;
const REC_TEXT = 0x0c;
const REC_LAYER = 0x0d;
const REC_DATATYPE = 0x0e;
const REC_WIDTH = 0x0f;
const REC_XY = 0x10;
const REC_ENDEL = 0x11;
const REC_SNAME = 0x12;
const REC_COLROW = 0x13;
const REC_TEXTTYPE = 0x16;
const REC_PRESENTATION = 0x17;
const REC_STRING = 0x19;
const REC_STRANS = 0x1a;
const REC_ANGLE = 0x1c;
const REC_PATHTYPE = 0x21;
const REC_BOX = 0x2d;

function currentGdsTimestamp(): number[] {
  const now = new Date();
  const ts = [
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate(),
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
  ];
  return [...ts, ...ts];
}

function sanitizeGdsName(name: string, fallback = 'TOP_CELL'): string {
  const clean = name.trim().replace(/[^A-Za-z0-9_$]/g, '_').slice(0, 32);
  return clean || fallback;
}

/**
 * Exports the current CMOS layout to a spec-compliant GDSII Stream Format v6.0 binary (.gds).
 * - Database unit: 1 nm (1e-9 m), User unit: 1 um (1e-3 user/db).
 * - Automatically maps layers to real PDK GDS layer/datatype pairs (Sky130A, GF180MCU, IHP SG13G2, or Generic SCMOS).
 * - Emits implant layers (e.g. Sky130 nsdm/psdm) for N+/P+ diffusions & taps so KLayout displays them accurately.
 * - Preserves subcircuit cell groups (groupId) as true GDSII SREF hierarchy structures!
 */
export function exportGdsFile(
  cellName: string,
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  tech: TechFile,
  instances?: CellInstance[],
  cellLibrary?: Record<string, CellDefinition>,
  onProgress?: GdsProgressCallback
): GdsExportResult {
  const { mapName, map } = getGdsLayerMapForTech(tech);
  const estBoxes =
    boxes.length +
    (cellLibrary
      ? Object.values(cellLibrary).reduce((acc, c) => acc + c.boxes.length, 0)
      : 0);
  const w = new GdsBinaryWriter(Math.max(65536, Math.min(32 * 1024 * 1024, estBoxes * 96)));
  const ts = currentGdsTimestamp();
  const topName = sanitizeGdsName(cellName, 'VLSI_STUDIO_CELL');
  const nmPerLambda = tech.lambdaUm * 1000; // 1 db unit = 1 nm

  const toDb = (lambdaCoord: number): number => Math.round(lambdaCoord * nmPerLambda);

  let polygonCount = 0;
  let labelCount = 0;
  let instanceCount = 0;
  let processedBoxes = 0;
  const totalBoxesForProg = Math.max(1, estBoxes);
  let lastProgEmit = 0;
  const emitExportProg = (force = false) => {
    if (!onProgress) return;
    if (!force && (processedBoxes & 2047) !== 0) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - lastProgEmit < 35) return;
    lastProgEmit = now;
    onProgress({
      phase: 'export',
      pct: Math.min(99, Math.round((processedBoxes / totalBoxesForProg) * 100)),
      shapeCount: polygonCount,
      detailEn: `Writing GDSII stream (${polygonCount.toLocaleString()} polygons)…`,
      detailTr: `GDSII ikili akışı yazılıyor (${polygonCount.toLocaleString()} poligon)…`,
    });
  };

  const writeBoundaryRect = (
    gdsLayer: number,
    gdsDatatype: number,
    x1Db: number,
    y1Db: number,
    x2Db: number,
    y2Db: number
  ) => {
    w.writeBoundaryRectRecord(gdsLayer, gdsDatatype, x1Db, y1Db, x2Db, y2Db);
    polygonCount++;
  };

  const emitBoxElement = (b: LayoutBox, originXLambda = 0, originYLambda = 0) => {
    processedBoxes++;
    emitExportProg(false);
    const spec = map[b.layer];
    if (!spec) return;
    const x1 = Math.min(b.x1, b.x2) - originXLambda;
    const y1 = Math.min(b.y1, b.y2) - originYLambda;
    const x2 = Math.max(b.x1, b.x2) - originXLambda;
    const y2 = Math.max(b.y1, b.y2) - originYLambda;
    if (x2 <= x1 || y2 <= y1) return;

    writeBoundaryRect(
      spec.layer,
      spec.datatype,
      toDb(x1),
      toDb(y1),
      toDb(x2),
      toDb(y2)
    );

    if (spec.implantLayer !== undefined && spec.implantDatatype !== undefined) {
      const enc = spec.implantEncloseLambda ?? 1;
      writeBoundaryRect(
        spec.implantLayer,
        spec.implantDatatype,
        toDb(x1 - enc),
        toDb(y1 - enc),
        toDb(x2 + enc),
        toDb(y2 + enc)
      );
    }
  };

  const emitLabelElement = (
    lbl: LayoutLabel,
    originXLambda = 0,
    originYLambda = 0
  ) => {
    const spec = map[lbl.layer] || map.metal1;
    const txtLayer = spec.textLayer ?? spec.layer;
    const txtType = spec.textDatatype ?? spec.datatype;
    w.noData(REC_TEXT);
    w.int16s(REC_LAYER, [txtLayer]);
    w.int16s(REC_TEXTTYPE, [txtType]);
    w.bitArray(REC_PRESENTATION, 0x0005); // Middle-Center presentation
    w.int32s(REC_XY, [
      toDb(lbl.x - originXLambda),
      toDb(lbl.y - originYLambda),
    ]);
    w.ascii(REC_STRING, lbl.text.trim() || 'NET');
    w.noData(REC_ENDEL);
    labelCount++;
  };

  // ---- TRUE HIERARCHICAL GDSII v6.0 MODE (Real CellDefinitions + SREF / AREF!) ----
  if (instances && instances.length > 0 && cellLibrary) {
    const orderedCells = getTopologicalCellOrder(instances, cellLibrary);
    const usedNames = new Set<string>([topName]);
    const cellIdToGdsName = new Map<string, string>();

    for (const def of orderedCells) {
      const base = sanitizeGdsName(def.name, 'SUBCELL');
      let unique = base;
      let suf = 2;
      while (usedNames.has(unique)) {
        unique = `${base.slice(0, 28)}_${suf++}`;
      }
      usedNames.add(unique);
      cellIdToGdsName.set(def.id, unique);
    }

    const emitInstanceRef = (inst: CellInstance) => {
      const sname = cellIdToGdsName.get(inst.cellId);
      if (!sname) return;
      const t0 = buildInstanceTransform(inst, 0, 0);
      const { reflectXAxis, ccwAngleDeg } = decomposeTransformToGds(t0);
      const cols = Math.max(1, Math.round(inst.cols ?? 1));
      const rows = Math.max(1, Math.round(inst.rows ?? 1));
      const ox = toDb(inst.x);
      const oy = toDb(inst.y);

      if (cols > 1 || rows > 1) {
        const pitchXDb = toDb(inst.pitchX ?? 0);
        const pitchYDb = toDb(inst.pitchY ?? 0);
        w.noData(REC_AREF);
        w.ascii(REC_SNAME, sname);
        if (reflectXAxis || ccwAngleDeg !== 0) {
          w.bitArray(REC_STRANS, reflectXAxis ? 0x8000 : 0x0000);
          if (ccwAngleDeg !== 0) {
            w.real8s(REC_ANGLE, [ccwAngleDeg]);
          }
        }
        w.int16s(REC_COLROW, [cols, rows]);
        // GDSII AREF 3-point XY: [origin, origin + cols*colStep, origin + rows*rowStep]
        w.int32s(REC_XY, [
          ox,
          oy,
          ox + cols * pitchXDb,
          oy,
          ox,
          oy + rows * pitchYDb,
        ]);
        w.noData(REC_ENDEL);
        instanceCount += cols * rows;
      } else {
        w.noData(REC_SREF);
        w.ascii(REC_SNAME, sname);
        if (reflectXAxis || ccwAngleDeg !== 0) {
          w.bitArray(REC_STRANS, reflectXAxis ? 0x8000 : 0x0000);
          if (ccwAngleDeg !== 0) {
            w.real8s(REC_ANGLE, [ccwAngleDeg]);
          }
        }
        w.int32s(REC_XY, [ox, oy]);
        w.noData(REC_ENDEL);
        instanceCount += 1;
      }
    };

    // Write GDSII library header
    w.int16s(REC_HEADER, [600]);
    w.int16s(REC_BGNLIB, ts);
    w.ascii(REC_LIBNAME, `${topName}_LIB`);
    w.real8s(REC_UNITS, [1e-3, 1e-9]);

    // 1. Emit every master CellDefinition (leaves first -> parents last)
    for (const def of orderedCells) {
      const sname = cellIdToGdsName.get(def.id)!;
      w.int16s(REC_BGNSTR, ts);
      w.ascii(REC_STRNAME, sname);
      for (const b of def.boxes) emitBoxElement(b, 0, 0);
      for (const l of def.labels) emitLabelElement(l, 0, 0);
      for (const childInst of def.instances || []) emitInstanceRef(childInst);
      w.noData(REC_ENDSTR);
    }

    // 2. Emit TOP structure (top-level routing + SREF/AREF instances)
    w.int16s(REC_BGNSTR, ts);
    w.ascii(REC_STRNAME, topName);
    for (const b of boxes) emitBoxElement(b, 0, 0);
    for (const l of labels) emitLabelElement(l, 0, 0);
    for (const inst of instances) emitInstanceRef(inst);
    w.noData(REC_ENDSTR);
    w.noData(REC_ENDLIB);
    onProgress?.({ phase: 'export', pct: 100, shapeCount: polygonCount });

    return {
      bytes: w.toUint8Array(),
      fileName: `${topName.toLowerCase()}.gds`,
      pdkMapName: mapName,
      polygonCount,
      labelCount,
      subcellCount: orderedCells.length,
      instanceCount,
    };
  }

  // Partition boxes & labels into hierarchical subcell groups vs top-level geometry
  const groupBuckets = new Map<
    string,
    {
      structName: string;
      originX: number;
      originY: number;
      boxes: LayoutBox[];
      labels: LayoutLabel[];
    }
  >();
  const topBoxes: LayoutBox[] = [];
  const topLabels: LayoutLabel[] = [];

  const usedStructNames = new Set<string>([topName]);

  for (const b of boxes) {
    if (!b.groupId) {
      topBoxes.push(b);
      continue;
    }
    let bucket = groupBuckets.get(b.groupId);
    if (!bucket) {
      const rawName = sanitizeGdsName(
        (b.groupName || 'SUBCELL').replace(/:/g, '_'),
        'SUBCELL'
      );
      let uniqueName = rawName;
      let suffix = 2;
      while (usedStructNames.has(uniqueName)) {
        uniqueName = `${rawName.slice(0, 28)}_${suffix++}`;
      }
      usedStructNames.add(uniqueName);
      bucket = {
        structName: uniqueName,
        originX: Infinity,
        originY: Infinity,
        boxes: [],
        labels: [],
      };
      groupBuckets.set(b.groupId, bucket);
    }
    bucket.boxes.push(b);
    bucket.originX = Math.min(bucket.originX, b.x1, b.x2);
    bucket.originY = Math.min(bucket.originY, b.y1, b.y2);
  }

  for (const l of labels) {
    if (l.groupId && groupBuckets.has(l.groupId)) {
      groupBuckets.get(l.groupId)!.labels.push(l);
    } else {
      topLabels.push(l);
    }
  }

  // --- WRITE GDSII LIBRARY STREAM ---
  w.int16s(REC_HEADER, [600]); // GDSII Release 6.0
  w.int16s(REC_BGNLIB, ts);
  w.ascii(REC_LIBNAME, `${topName}_LIB`);
  w.real8s(REC_UNITS, [1e-3, 1e-9]); // 1 user unit = 1 um, 1 DB unit = 1 nm

  // 1. Emit each subcell structure before the top structure (good GDSII convention)
  for (const sub of groupBuckets.values()) {
    const ox = Number.isFinite(sub.originX) ? sub.originX : 0;
    const oy = Number.isFinite(sub.originY) ? sub.originY : 0;
    w.int16s(REC_BGNSTR, ts);
    w.ascii(REC_STRNAME, sub.structName);
    for (const b of sub.boxes) emitBoxElement(b, ox, oy);
    for (const l of sub.labels) emitLabelElement(l, ox, oy);
    w.noData(REC_ENDSTR);
  }

  // 2. Emit Top Cell structure (top geometry + SREF instances of subcells)
  w.int16s(REC_BGNSTR, ts);
  w.ascii(REC_STRNAME, topName);

  for (const b of topBoxes) emitBoxElement(b, 0, 0);
  for (const l of topLabels) emitLabelElement(l, 0, 0);

  for (const sub of groupBuckets.values()) {
    const ox = Number.isFinite(sub.originX) ? sub.originX : 0;
    const oy = Number.isFinite(sub.originY) ? sub.originY : 0;
    w.noData(REC_SREF);
    w.ascii(REC_SNAME, sub.structName);
    w.int32s(REC_XY, [toDb(ox), toDb(oy)]);
    w.noData(REC_ENDEL);
  }

  w.noData(REC_ENDSTR);
  w.noData(REC_ENDLIB);
  onProgress?.({ phase: 'export', pct: 100, shapeCount: polygonCount });

  return {
    bytes: w.toUint8Array(),
    fileName: `${topName.toLowerCase()}.gds`,
    pdkMapName: mapName,
    polygonCount,
    labelCount,
    subcellCount: groupBuckets.size,
  };
}

// ============================================================================
// BINARY GDSII (.gds) IMPORTER & INSPECTOR
// Supports BOUNDARY (including L/T orthogonal polygons), PATH, BOX, TEXT, SREF & AREF,
// real Sky130 li1/mcon standard cells, origin normalization, and memory-safe caps!
// ============================================================================

export interface GdsImportOptions {
  targetCellName?: string;
  customLayerOverrides?: Record<string, LayerId | 'skip'>;
  maxBoxes?: number;
  normalizeOrigin?: boolean;
  customLambdaUm?: number;
  /** Preserve GDSII STRUCTURE + SREF/AREF hierarchy into CellDefinitions & CellInstances */
  preserveHierarchy?: boolean;
  /** Synthesize color-coded visual layers (`GDS L/DT`) for GDS layers not in the active PDK map */
  includeUnmappedAsVisual?: boolean;
}

export interface GdsInspectCellInfo {
  name: string;
  ownShapes: number;
  srefCount: number;
  arefCount: number;
  isTopCandidate: boolean;
  /** Exact total hierarchical polygon count across SREF/AREF subtree (computed via O(unique_cells) DAG memoization) */
  totalFlattenedShapes?: number;
}

export interface GdsInspectLayerInfo {
  key: string; // e.g. "68:20"
  layer: number;
  datatype: number;
  count: number;
  autoMappedTo: LayerId | 'implant' | 'skip';
}

export interface GdsInspectResult {
  cells: GdsInspectCellInfo[];
  defaultTopCell: string;
  detectedPdkName: string;
  dbUnitMeters: number;
  layerStats: GdsInspectLayerInfo[];
  totalFlattenedShapes: number;
  /** Total unique rectangles parsed across all cells in the file */
  totalRawShapes?: number;
}

/**
 * Real SkyWater 130nm standard cells (sky130_fd_sc_hd, OpenLane, TinyTapeout) use
 * li1 (67/20) + mcon (67/44) between licon (66/44) and met1 (68/20).
 * When 67/20 is detected in an imported GDS, we map li1->metal1, mcon->via1, met1->metal2...
 * so electrical layers stay cleanly separated instead of shorting li1 to met1!
 */
const SKY130_LI1_GDS_MAP: Record<LayerId, GdsLayerSpec> = {
  ...SKY130_GDS_MAP,
  metal1: { layer: 67, datatype: 20, textLayer: 67, textDatatype: 5 }, // li1.drawing
  via1: { layer: 67, datatype: 44 }, // mcon.drawing
  metal2: { layer: 68, datatype: 20, textLayer: 68, textDatatype: 5 }, // met1.drawing
  via2: { layer: 68, datatype: 44 }, // via.drawing
  metal3: { layer: 69, datatype: 20, textLayer: 69, textDatatype: 5 }, // met2.drawing
  via3: { layer: 69, datatype: 44 }, // via2.drawing
  metal4: { layer: 70, datatype: 20, textLayer: 70, textDatatype: 5 }, // met3.drawing
  via4: { layer: 70, datatype: 44 }, // via3.drawing
  metal5: { layer: 71, datatype: 20, textLayer: 71, textDatatype: 5 }, // met4.drawing
  via5: { layer: 71, datatype: 44 }, // via4.drawing
  metal6: { layer: 72, datatype: 20, textLayer: 72, textDatatype: 5 }, // met5.drawing
};

function packLayerDt(layer: number, datatype: number): number {
  return (((layer & 0xffff) << 16) | (datatype & 0xffff)) >>> 0;
}

function unpackLayer(packed: number): number {
  return (packed >>> 16) & 0xffff;
}

function unpackDatatype(packed: number): number {
  return packed & 0xffff;
}

/**
 * Compact flat Int32Array rectangle store: 5 Int32s (20 bytes) per rectangle
 * `[packedLayerDt, x1, y1, x2, y2]` — 6x less RAM & zero V8 heap-object GC churn
 * on 70-100+ MB fabricated GDSII tape-out files!
 */
class Int32RectStore {
  data: Int32Array;
  /** Number of stored rectangles (length in ints = count * 5) */
  count = 0;

  constructor(initialRects = 16) {
    this.data = new Int32Array(initialRects * 5);
  }

  push(packedLayerDt: number, x1: number, y1: number, x2: number, y2: number) {
    const off = this.count * 5;
    if (off + 5 > this.data.length) {
      const next = new Int32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data[off] = packedLayerDt | 0;
    this.data[off + 1] = x1 | 0;
    this.data[off + 2] = y1 | 0;
    this.data[off + 3] = x2 | 0;
    this.data[off + 4] = y2 | 0;
    this.count++;
  }
}

/** Lightweight O(1) spatial hash grid for fast implant/N-Well point-containment checks. */
class SpatialRectIndex {
  private rects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  private grid: Map<string, number[]> | null = null;
  private cellSize = 1000;

  push(x1: number, y1: number, x2: number, y2: number) {
    this.rects.push({ x1, y1, x2, y2 });
    this.grid = null;
  }

  private ensureIndex() {
    if (this.grid || this.rects.length <= 24) return;
    let sumW = 0;
    let sumH = 0;
    const sampleN = Math.min(this.rects.length, 256);
    for (let i = 0; i < sampleN; i++) {
      sumW += Math.abs(this.rects[i].x2 - this.rects[i].x1);
      sumH += Math.abs(this.rects[i].y2 - this.rects[i].y1);
    }
    this.cellSize = Math.max(100, Math.round(((sumW + sumH) / Math.max(1, sampleN * 2)) * 4));
    const map = new Map<string, number[]>();
    const cs = this.cellSize;
    for (let i = 0; i < this.rects.length; i++) {
      const r = this.rects[i];
      const gx0 = Math.floor(r.x1 / cs);
      const gx1 = Math.floor(r.x2 / cs);
      const gy0 = Math.floor(r.y1 / cs);
      const gy1 = Math.floor(r.y2 / cs);
      // Guard against huge chip-wide wells spanning 1000+ cells
      if ((gx1 - gx0 + 1) * (gy1 - gy0 + 1) > 64) {
        const big = map.get('__big__');
        if (big) big.push(i);
        else map.set('__big__', [i]);
        continue;
      }
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const k = `${gx},${gy}`;
          const b = map.get(k);
          if (b) b.push(i);
          else map.set(k, [i]);
        }
      }
    }
    this.grid = map;
  }

  containsCenter(x1: number, y1: number, x2: number, y2: number): boolean {
    if (this.rects.length === 0) return false;
    const cx = (x1 + x2) * 0.5;
    const cy = (y1 + y2) * 0.5;
    if (this.rects.length <= 24) {
      for (let i = 0; i < this.rects.length; i++) {
        const r = this.rects[i];
        if (cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2) return true;
      }
      return false;
    }
    this.ensureIndex();
    const map = this.grid!;
    const bucket = map.get(`${Math.floor(cx / this.cellSize)},${Math.floor(cy / this.cellSize)}`);
    if (bucket) {
      for (let i = 0; i < bucket.length; i++) {
        const r = this.rects[bucket[i]];
        if (cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2) return true;
      }
    }
    const big = map.get('__big__');
    if (big) {
      for (let i = 0; i < big.length; i++) {
        const r = this.rects[big[i]];
        if (cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2) return true;
      }
    }
    return false;
  }
}

interface RawGdsText {
  layer: number;
  texttype: number;
  x: number;
  y: number;
  text: string;
}

interface RawGdsSref {
  sname: string;
  x: number;
  y: number;
  reflectX: boolean;
  angleDeg: number;
}

interface RawGdsAref {
  sname: string;
  cols: number;
  rows: number;
  originX: number;
  originY: number;
  colX: number;
  colY: number;
  rowX: number;
  rowY: number;
  reflectX: boolean;
  angleDeg: number;
}

interface RawGdsStruct {
  name: string;
  rects: Int32RectStore;
  /** Own-shape layer/datatype histogram built during streaming parse for O(unique_cells) DAG inspection */
  ownLayerCounts: Map<number, number>;
  texts: RawGdsText[];
  srefs: RawGdsSref[];
  arefs: RawGdsAref[];
}

export interface ParsedGdsStream {
  dbUnitMeters: number;
  structs: Map<string, RawGdsStruct>;
  fallbackCellName: string;
  totalRawShapes: number;
  byteLength: number;
  referencedNames: Set<string>;
  defaultTopCell: string;
}

/**
 * Decomposes an orthogonal closed GDSII BOUNDARY polygon (including L/T/U shapes)
 * into exact non-overlapping rectangles using horizontal scanline parity.
 * Falls back cleanly to bounding box for simple 4/5-vertex rectangles or non-Manhattan shapes.
 */
function decomposeOrthoPolygonToRects(
  xy: number[]
): Array<{ x1: number; y1: number; x2: number; y2: number }> {
  const nPts = Math.floor(xy.length / 2);
  if (nPts < 3) return [];

  // Build vertex list (drop duplicate closing point if present)
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < nPts; i++) {
    pts.push({ x: xy[i * 2], y: xy[i * 2 + 1] });
  }
  if (
    pts.length > 1 &&
    pts[0].x === pts[pts.length - 1].x &&
    pts[0].y === pts[pts.length - 1].y
  ) {
    pts.pop();
  }
  if (pts.length < 3) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (maxX <= minX || maxY <= minY) return [];

  // Fast path: standard 4-vertex rectangle
  if (pts.length <= 4) {
    return [{ x1: minX, y1: minY, x2: maxX, y2: maxY }];
  }

  // Check if all edges are axis-aligned (Manhattan / orthogonal polygon)
  const vertEdges: Array<{ x: number; y1: number; y2: number }> = [];
  const ySet = new Set<number>();
  let isOrtho = true;

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    ySet.add(a.y);
    if (a.x === b.x && a.y !== b.y) {
      vertEdges.push({
        x: a.x,
        y1: Math.min(a.y, b.y),
        y2: Math.max(a.y, b.y),
      });
    } else if (a.y !== b.y && a.x !== b.x) {
      isOrtho = false;
      break;
    }
  }

  if (!isOrtho || vertEdges.length < 2 || ySet.size > 64) {
    // Non-orthogonal (45-deg / octagonal / curved pad) -> safe bounding box
    return [{ x1: minX, y1: minY, x2: maxX, y2: maxY }];
  }

  const ys = Array.from(ySet).sort((a, b) => a - b);
  const rects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  for (let i = 0; i < ys.length - 1; i++) {
    const y1 = ys[i];
    const y2 = ys[i + 1];
    if (y2 <= y1) continue;
    const midY = (y1 + y2) / 2;

    const xs: number[] = [];
    for (const ve of vertEdges) {
      if (ve.y1 < midY && ve.y2 > midY) {
        xs.push(ve.x);
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] > xs[k]) {
        rects.push({ x1: xs[k], y1, x2: xs[k + 1], y2 });
      }
    }
  }

  return rects.length > 0 ? rects : [{ x1: minX, y1: minY, x2: maxX, y2: maxY }];
}

/**
 * Converts a GDSII PATH element (centerline vertices + width + pathtype) into rectangles.
 */
function pathToRects(
  xy: number[],
  width: number,
  pathtype: number
): Array<{ x1: number; y1: number; x2: number; y2: number }> {
  const nPts = Math.floor(xy.length / 2);
  if (nPts < 2) return [];
  const halfW = Math.max(1, Math.round(Math.abs(width) / 2));
  const extendEnds = pathtype === 1 || pathtype === 2;
  const rects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  for (let i = 0; i < nPts - 1; i++) {
    const xA = xy[i * 2];
    const yA = xy[i * 2 + 1];
    const xB = xy[(i + 1) * 2];
    const yB = xy[(i + 1) * 2 + 1];

    if (yA === yB && xA !== xB) {
      // Horizontal segment
      const extL = i === 0 && !extendEnds ? 0 : halfW;
      const extR = i === nPts - 2 && !extendEnds ? 0 : halfW;
      const minX = Math.min(xA, xB) - (xA < xB ? extL : extR);
      const maxX = Math.max(xA, xB) + (xA < xB ? extR : extL);
      rects.push({ x1: minX, y1: yA - halfW, x2: maxX, y2: yA + halfW });
    } else if (xA === xB && yA !== yB) {
      // Vertical segment
      const extB = i === 0 && !extendEnds ? 0 : halfW;
      const extT = i === nPts - 2 && !extendEnds ? 0 : halfW;
      const minY = Math.min(yA, yB) - (yA < yB ? extB : extT);
      const maxY = Math.max(yA, yB) + (yA < yB ? extT : extB);
      rects.push({ x1: xA - halfW, y1: minY, x2: xA + halfW, y2: maxY });
    } else if (xA !== xB || yA !== yB) {
      // Diagonal segment fallback
      rects.push({
        x1: Math.min(xA, xB) - halfW,
        y1: Math.min(yA, yB) - halfW,
        x2: Math.max(xA, xB) + halfW,
        y2: Math.max(yA, yB) + halfW,
      });
    }
  }
  return rects;
}

/**
 * Parses a binary GDSII Stream (.gds) buffer ONCE into a compact Int32Array-backed structure graph:
 *  - Zero-allocation 4-corner axis-aligned rectangle fast-path (~95% of real CMOS chip geometry)
 *  - 20 bytes/rectangle flat typed-array storage (6x less RAM & zero V8 GC pause on 70-100+ MB files)
 *  - Byte-level progress reporting for smooth Web Worker `%` progress bars
 *  - Per-struct layer/datatype histogram built inline during the single binary scan
 */
export function parseGdsStream(
  buffer: ArrayBuffer,
  fallbackCellName = 'GDS_CELL',
  onProgress?: GdsProgressCallback
): ParsedGdsStream {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  const totalBytes = bytes.length;

  let dbUnitMeters = 1e-9;
  const structs = new Map<string, RawGdsStruct>();
  let curStruct: RawGdsStruct | null = null;
  let totalRawShapes = 0;

  let curElem: 'BOUNDARY' | 'PATH' | 'BOX' | 'TEXT' | 'SREF' | 'AREF' | null = null;
  let curLayer = 0;
  let curDatatype = 0;
  let curTexttype = 0;
  let curWidth = 0;
  let curPathtype = 0;
  let curCols = 1;
  let curRows = 1;
  let curXY: number[] = [];
  let hasFastRect = false;
  let fastX1 = 0;
  let fastY1 = 0;
  let fastX2 = 0;
  let fastY2 = 0;
  let curStr = '';
  let curSname = '';
  let curReflectX = false;
  let curAngle = 0;

  const pushStructRect = (
    st: RawGdsStruct,
    packed: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ) => {
    st.rects.push(packed, x1, y1, x2, y2);
    st.ownLayerCounts.set(packed, (st.ownLayerCounts.get(packed) ?? 0) + 1);
    totalRawShapes++;
  };

  let pos = 0;
  let recCounter = 0;
  let lastProgAt = 0;
  let lastPct = 0;

  onProgress?.({
    phase: 'parse',
    pct: 0,
    bytesDone: 0,
    bytesTotal: totalBytes,
    structCount: 0,
    shapeCount: 0,
  });

  while (pos + 4 <= totalBytes) {
    const recLen = dv.getUint16(pos, false);
    if (recLen < 4 || pos + recLen > totalBytes) break;
    const recType = bytes[pos + 2];
    const dataStart = pos + 4;
    const dataLen = recLen - 4;

    if (onProgress && (++recCounter & 8191) === 0) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const nextPct = Math.min(99, Math.round((pos / Math.max(1, totalBytes)) * 100));
      if (now - lastProgAt >= 25 || nextPct - lastPct >= 8) {
        lastProgAt = now;
        lastPct = nextPct;
        onProgress({
          phase: 'parse',
          pct: nextPct,
          bytesDone: pos,
          bytesTotal: totalBytes,
          structCount: structs.size,
          shapeCount: totalRawShapes,
        });
      }
    }

    if (recType === REC_XY && dataLen >= 8) {
      // Zero-allocation 4-corner axis-aligned rectangle fast-path (5 closed XY pairs = 40 bytes!)
      if (dataLen === 40 && (curElem === 'BOUNDARY' || curElem === 'BOX')) {
        const x0 = dv.getInt32(dataStart, false);
        const y0 = dv.getInt32(dataStart + 4, false);
        const x1 = dv.getInt32(dataStart + 8, false);
        const y1 = dv.getInt32(dataStart + 12, false);
        const x2 = dv.getInt32(dataStart + 16, false);
        const y2 = dv.getInt32(dataStart + 20, false);
        const x3 = dv.getInt32(dataStart + 24, false);
        const y3 = dv.getInt32(dataStart + 28, false);
        const x4 = dv.getInt32(dataStart + 32, false);
        const y4 = dv.getInt32(dataStart + 36, false);
        const isClosedOrthoRect =
          x0 === x4 &&
          y0 === y4 &&
          ((x0 === x1 && y1 === y2 && x2 === x3 && y3 === y0) ||
            (y0 === y1 && x1 === x2 && y2 === y3 && x3 === x0));
        if (isClosedOrthoRect) {
          hasFastRect = true;
          fastX1 = x0 < x2 ? x0 : x2;
          fastX2 = x0 > x2 ? x0 : x2;
          fastY1 = y0 < y2 ? y0 : y2;
          fastY2 = y0 > y2 ? y0 : y2;
          pos += recLen;
          continue;
        }
      }
      hasFastRect = false;
      const nInts = dataLen >> 2;
      curXY = new Array<number>(nInts);
      for (let i = 0; i < nInts; i++) {
        curXY[i] = dv.getInt32(dataStart + (i << 2), false);
      }
    } else if (recType === REC_ENDEL && curStruct && curElem) {
      if (curElem === 'BOUNDARY' || curElem === 'BOX') {
        const packed = packLayerDt(curLayer, curDatatype);
        if (hasFastRect) {
          if (fastX2 > fastX1 && fastY2 > fastY1) {
            pushStructRect(curStruct, packed, fastX1, fastY1, fastX2, fastY2);
          }
          hasFastRect = false;
        } else if (curXY.length >= 6) {
          const rects = decomposeOrthoPolygonToRects(curXY);
          for (let i = 0; i < rects.length; i++) {
            const r = rects[i];
            pushStructRect(curStruct, packed, r.x1, r.y1, r.x2, r.y2);
          }
        }
      } else if (curElem === 'PATH' && curXY.length >= 4 && curWidth !== 0) {
        const packed = packLayerDt(curLayer, curDatatype);
        const rects = pathToRects(curXY, curWidth, curPathtype);
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i];
          pushStructRect(curStruct, packed, r.x1, r.y1, r.x2, r.y2);
        }
      } else if (curElem === 'TEXT' && curXY.length >= 2 && curStr) {
        curStruct.texts.push({
          layer: curLayer,
          texttype: curTexttype,
          x: curXY[0],
          y: curXY[1],
          text: curStr,
        });
      } else if (curElem === 'SREF' && curSname && curXY.length >= 2) {
        curStruct.srefs.push({
          sname: curSname,
          x: curXY[0],
          y: curXY[1],
          reflectX: curReflectX,
          angleDeg: curAngle,
        });
      } else if (curElem === 'AREF' && curSname && curXY.length >= 6) {
        curStruct.arefs.push({
          sname: curSname,
          cols: curCols,
          rows: curRows,
          originX: curXY[0],
          originY: curXY[1],
          colX: curXY[2],
          colY: curXY[3],
          rowX: curXY[4],
          rowY: curXY[5],
          reflectX: curReflectX,
          angleDeg: curAngle,
        });
      }
      curElem = null;
      hasFastRect = false;
    } else if (recType === REC_BOUNDARY || recType === REC_BOX) {
      curElem = recType === REC_BOX ? 'BOX' : 'BOUNDARY';
      curLayer = 0;
      curDatatype = 0;
      hasFastRect = false;
      curXY = [];
    } else if (recType === REC_LAYER && dataLen >= 2) {
      curLayer = dv.getInt16(dataStart, false);
    } else if (recType === REC_DATATYPE && dataLen >= 2) {
      curDatatype = dv.getInt16(dataStart, false);
    } else if (recType === REC_PATH) {
      curElem = 'PATH';
      curLayer = 0;
      curDatatype = 0;
      curWidth = 0;
      curPathtype = 0;
      hasFastRect = false;
      curXY = [];
    } else if (recType === REC_TEXT) {
      curElem = 'TEXT';
      curLayer = 0;
      curTexttype = 0;
      hasFastRect = false;
      curXY = [];
      curStr = '';
    } else if (recType === REC_SREF) {
      curElem = 'SREF';
      curSname = '';
      hasFastRect = false;
      curXY = [];
      curReflectX = false;
      curAngle = 0;
    } else if (recType === REC_AREF) {
      curElem = 'AREF';
      curSname = '';
      curCols = 1;
      curRows = 1;
      hasFastRect = false;
      curXY = [];
      curReflectX = false;
      curAngle = 0;
    } else if (recType === REC_TEXTTYPE && dataLen >= 2) {
      curTexttype = dv.getInt16(dataStart, false);
    } else if (recType === REC_WIDTH && dataLen >= 4) {
      curWidth = dv.getInt32(dataStart, false);
    } else if (recType === REC_PATHTYPE && dataLen >= 2) {
      curPathtype = dv.getInt16(dataStart, false);
    } else if (recType === REC_COLROW && dataLen >= 4) {
      curCols = Math.max(1, dv.getInt16(dataStart, false));
      curRows = Math.max(1, dv.getInt16(dataStart + 2, false));
    } else if (recType === REC_STRANS && dataLen >= 2) {
      curReflectX = (dv.getUint16(dataStart, false) & 0x8000) !== 0;
    } else if (recType === REC_ANGLE && dataLen >= 8) {
      curAngle = decodeGdsReal8(bytes, dataStart);
    } else if (recType === REC_BGNSTR) {
      curStruct = {
        name: fallbackCellName,
        rects: new Int32RectStore(16),
        ownLayerCounts: new Map<number, number>(),
        texts: [],
        srefs: [],
        arefs: [],
      };
    } else if (recType === REC_ENDSTR && curStruct) {
      structs.set(curStruct.name, curStruct);
      curStruct = null;
    } else if (recType === REC_STRNAME && curStruct) {
      let s = '';
      for (let i = 0; i < dataLen; i++) {
        const ch = bytes[dataStart + i];
        if (ch === 0) break;
        s += String.fromCharCode(ch);
      }
      curStruct.name = s.trim() || fallbackCellName;
    } else if (recType === REC_SNAME) {
      let s = '';
      for (let i = 0; i < dataLen; i++) {
        const ch = bytes[dataStart + i];
        if (ch === 0) break;
        s += String.fromCharCode(ch);
      }
      curSname = s.trim();
    } else if (recType === REC_STRING) {
      let s = '';
      for (let i = 0; i < dataLen; i++) {
        const ch = bytes[dataStart + i];
        if (ch === 0) break;
        s += String.fromCharCode(ch);
      }
      curStr = s.trim();
    } else if (recType === REC_UNITS && dataLen >= 16) {
      const dbVal = decodeGdsReal8(bytes, dataStart + 8);
      if (dbVal > 0 && Number.isFinite(dbVal)) {
        dbUnitMeters = dbVal;
      }
    }

    pos += recLen;
  }

  const referencedNames = new Set<string>();
  for (const st of structs.values()) {
    for (let i = 0; i < st.srefs.length; i++) referencedNames.add(st.srefs[i].sname);
    for (let i = 0; i < st.arefs.length; i++) referencedNames.add(st.arefs[i].sname);
  }
  const allStructList = Array.from(structs.values());
  const defaultTopStruct =
    [...allStructList].reverse().find((s) => !referencedNames.has(s.name)) ||
    allStructList[allStructList.length - 1];

  onProgress?.({
    phase: 'parse',
    pct: 100,
    bytesDone: totalBytes,
    bytesTotal: totalBytes,
    structCount: structs.size,
    shapeCount: totalRawShapes,
  });

  return {
    dbUnitMeters,
    structs,
    fallbackCellName,
    totalRawShapes,
    byteLength: totalBytes,
    referencedNames,
    defaultTopCell: defaultTopStruct?.name || fallbackCellName,
  };
}

/**
 * Memoized O(unique_cells) bottom-up DAG aggregation of exact hierarchical layer/datatype counts.
 * Computes exact counts across 50-million-polygon AREF/SREF chips in < 5 ms without flattening!
 */
function buildHierarchicalLayerCounts(
  structs: Map<string, RawGdsStruct>
): {
  getSubtreeCounts: (sname: string) => Map<number, number>;
  getSubtreeTotal: (sname: string) => number;
} {
  const countCache = new Map<string, Map<number, number>>();
  const totalCache = new Map<string, number>();
  const visiting = new Set<string>();

  const compute = (sname: string): Map<number, number> => {
    const cached = countCache.get(sname);
    if (cached) return cached;
    if (visiting.has(sname)) return new Map<number, number>();
    const st = structs.get(sname);
    if (!st) return new Map<number, number>();

    visiting.add(sname);
    const merged = new Map<number, number>(st.ownLayerCounts);

    const addChild = (childName: string, mult: number) => {
      if (mult <= 0) return;
      const childMap = compute(childName);
      for (const [k, cnt] of childMap.entries()) {
        merged.set(k, (merged.get(k) ?? 0) + cnt * mult);
      }
    };

    for (let i = 0; i < st.srefs.length; i++) {
      addChild(st.srefs[i].sname, 1);
    }
    for (let i = 0; i < st.arefs.length; i++) {
      const ar = st.arefs[i];
      addChild(ar.sname, Math.max(1, ar.cols) * Math.max(1, ar.rows));
    }

    visiting.delete(sname);
    countCache.set(sname, merged);
    let tot = 0;
    for (const v of merged.values()) tot += v;
    totalCache.set(sname, tot);
    return merged;
  };

  return {
    getSubtreeCounts: compute,
    getSubtreeTotal: (sname: string) => {
      compute(sname);
      return totalCache.get(sname) ?? 0;
    },
  };
}

function detectBestGdsLayerMapFromCounts(
  layerCounts: Map<number, number>,
  tech: TechFile
): { mapName: string; map: Record<LayerId, GdsLayerSpec> } {
  const active = getGdsLayerMapForTech(tech);
  const hasSky130Li1 = (layerCounts.get(packLayerDt(67, 20)) ?? 0) > 0;
  const hasCustomLoadedLayers = Object.keys(tech.layers || {}).length > 26;

  const candidates: Array<{ mapName: string; map: Record<LayerId, GdsLayerSpec> }> = [
    ...(hasCustomLoadedLayers ? [active] : []),
    ...(hasSky130Li1
      ? [{ mapName: 'SkyWater 130nm (sky130A + li1)', map: SKY130_LI1_GDS_MAP }]
      : []),
    ...(!hasCustomLoadedLayers ? [active] : []),
    { mapName: 'SkyWater 130nm (sky130A)', map: SKY130_GDS_MAP },
    { mapName: 'GlobalFoundries 180nm (gf180mcu)', map: GF180MCU_GDS_MAP },
    { mapName: 'IHP 130nm (SG13G2)', map: IHP_SG13G2_GDS_MAP },
    { mapName: 'Generic SCMOS / FreePDK', map: GENERIC_SCMOS_GDS_MAP },
  ];

  let best = candidates[0];
  let bestScore = -1;

  candidates.forEach((cand, mapIdx) => {
    const known = new Set<number>();
    for (const spec of Object.values(cand.map)) {
      known.add(packLayerDt(spec.layer, spec.datatype));
      if (spec.implantLayer !== undefined && spec.implantDatatype !== undefined) {
        known.add(packLayerDt(spec.implantLayer, spec.implantDatatype));
      }
    }
    let score = 0;
    for (const [packed, cnt] of layerCounts.entries()) {
      if (known.has(packed)) score += cnt;
    }
    const weighted = score + (mapIdx === 0 ? 0.5 : 0);
    if (weighted > bestScore) {
      bestScore = weighted;
      best = cand;
    }
  });

  return best;
}

/**
 * Instant O(unique_cells) inspection of an already-parsed GDSII stream (safe & sub-10ms on 70-100MB files!).
 */
export function inspectGdsStream(
  parsed: ParsedGdsStream,
  tech: TechFile,
  selectedCellName?: string,
  onProgress?: GdsProgressCallback
): GdsInspectResult {
  const { dbUnitMeters, structs, fallbackCellName, referencedNames, defaultTopCell, totalRawShapes } = parsed;
  if (structs.size === 0) {
    return {
      cells: [],
      defaultTopCell: fallbackCellName,
      detectedPdkName: getGdsLayerMapForTech(tech).mapName,
      dbUnitMeters,
      layerStats: [],
      totalFlattenedShapes: 0,
      totalRawShapes: 0,
    };
  }

  onProgress?.({ phase: 'inspect', pct: 20, structCount: structs.size, shapeCount: totalRawShapes });
  const dag = buildHierarchicalLayerCounts(structs);
  const targetName =
    selectedCellName && structs.has(selectedCellName) ? selectedCellName : defaultTopCell;
  const countMap = dag.getSubtreeCounts(targetName);
  const totalFlattenedShapes = dag.getSubtreeTotal(targetName);

  const { mapName, map } = detectBestGdsLayerMapFromCounts(countMap, tech);
  const nImp = map.ndiff;
  const pImp = map.pdiff;
  const nImpPacked =
    nImp && nImp.implantLayer !== undefined && nImp.implantDatatype !== undefined
      ? packLayerDt(nImp.implantLayer, nImp.implantDatatype)
      : -1;
  const pImpPacked =
    pImp && pImp.implantLayer !== undefined && pImp.implantDatatype !== undefined
      ? packLayerDt(pImp.implantLayer, pImp.implantDatatype)
      : -1;

  // O(1) packed layer lookup map
  const firstLayerByPacked = new Map<number, LayerId>();
  for (const [lid, spec] of Object.entries(map) as Array<[LayerId, GdsLayerSpec]>) {
    const pk = packLayerDt(spec.layer, spec.datatype);
    if (!firstLayerByPacked.has(pk)) firstLayerByPacked.set(pk, lid);
  }

  const layerStats: GdsInspectLayerInfo[] = Array.from(countMap.entries())
    .map(([packed, count]) => {
      const layer = unpackLayer(packed);
      const datatype = unpackDatatype(packed);
      let autoMappedTo: LayerId | 'implant' | 'skip' = 'skip';
      if (packed === nImpPacked || packed === pImpPacked) {
        autoMappedTo = 'implant';
      } else {
        autoMappedTo = firstLayerByPacked.get(packed) ?? 'skip';
      }
      return {
        key: `${layer}:${datatype}`,
        layer,
        datatype,
        count,
        autoMappedTo,
      };
    })
    .sort((a, b) => b.count - a.count);

  const cells: GdsInspectCellInfo[] = Array.from(structs.values()).map((st) => ({
    name: st.name,
    ownShapes: st.rects.count,
    srefCount: st.srefs.length,
    arefCount: st.arefs.length,
    isTopCandidate: !referencedNames.has(st.name),
    totalFlattenedShapes: dag.getSubtreeTotal(st.name),
  }));

  onProgress?.({ phase: 'inspect', pct: 100, structCount: structs.size, shapeCount: totalRawShapes });

  return {
    cells,
    defaultTopCell,
    detectedPdkName: mapName,
    dbUnitMeters,
    layerStats,
    totalFlattenedShapes,
    totalRawShapes,
  };
}

/**
 * Inspects a binary GDSII file quickly (cells, layer/datatype breakdown, detected PDK).
 */
export function inspectGdsFile(
  buffer: ArrayBuffer,
  tech: TechFile,
  fallbackCellName = 'GDS_CELL',
  selectedCellName?: string,
  onProgress?: GdsProgressCallback
): GdsInspectResult {
  const parsed = parseGdsStream(buffer, fallbackCellName, onProgress);
  return inspectGdsStream(parsed, tech, selectedCellName, onProgress);
}

/**
 * Imports a pre-parsed GDSII stream (from `parseGdsStream` / Web Worker cache) into VLSI Studio
 * boxes, labels, and optional live CellDefinitions/CellInstances.
 *
 * Engineered for real 70-100+ MB fabricated tape-out GDSII files:
 *  - Zero re-parsing when called from the Web Worker cache
 *  - O(1) packed layer/datatype resolution (zero inner-loop Object.entries)
 *  - O(1) SpatialRectIndex for implant / N-Well diffusion classification
 *  - O(1) DAG dead-branch skipping (skips million-tile unmapped CMP dummy-fill AREFs instantly)
 *  - Hard memory-safe polygon & instance caps in BOTH flat and hierarchical modes
 *  - Live `%` progress reporting via `onProgress`
 */
export function importGdsStream(
  parsed: ParsedGdsStream,
  tech: TechFile,
  options: GdsImportOptions = {},
  onProgress?: GdsProgressCallback
): GdsImportResult {
  const { dbUnitMeters, structs, fallbackCellName, defaultTopCell } = parsed;

  if (structs.size === 0) {
    onProgress?.({ phase: 'import', pct: 100, shapeCount: 0 });
    return {
      cellName: fallbackCellName,
      boxes: [],
      labels: [],
      importedPolygons: 0,
      skippedPolygons: 0,
      dbUnitMeters,
    };
  }

  onProgress?.({ phase: 'import', pct: 4, structCount: structs.size, shapeCount: 0 });

  const topStruct =
    (options.targetCellName && structs.get(options.targetCellName)) ||
    structs.get(defaultTopCell) ||
    Array.from(structs.values())[structs.size - 1];

  const maxBoxes = Math.max(100, options.maxBoxes ?? 5000);
  const dag = buildHierarchicalLayerCounts(structs);
  const topLayerCounts = dag.getSubtreeCounts(topStruct.name);
  const { map: bestMap } = detectBestGdsLayerMapFromCounts(topLayerCounts, tech);

  const lambdaUm = Math.max(0.005, options.customLambdaUm ?? tech.lambdaUm);
  const dbToLambdaFactor = (dbUnitMeters * 1e6) / lambdaUm;
  const dbToLambda = (dbCoord: number): number => Math.round(dbCoord * dbToLambdaFactor);

  // Build O(1) packed layer lookup structures once
  const overridesPacked = new Map<number, LayerId | null>();
  if (options.customLayerOverrides) {
    for (const [k, v] of Object.entries(options.customLayerOverrides)) {
      const colon = k.indexOf(':');
      if (colon > 0) {
        const l = parseInt(k.slice(0, colon), 10);
        const dt = parseInt(k.slice(colon + 1), 10);
        if (Number.isFinite(l) && Number.isFinite(dt)) {
          overridesPacked.set(packLayerDt(l, dt), v === 'skip' ? null : (v as LayerId));
        }
      }
    }
  }

  const nImpSpec = bestMap.ndiff;
  const pImpSpec = bestMap.pdiff;
  const nwSpec = bestMap.nwell;
  const nImpPacked =
    nImpSpec && nImpSpec.implantLayer !== undefined && nImpSpec.implantDatatype !== undefined
      ? packLayerDt(nImpSpec.implantLayer, nImpSpec.implantDatatype)
      : -1;
  const pImpPacked =
    pImpSpec && pImpSpec.implantLayer !== undefined && pImpSpec.implantDatatype !== undefined
      ? packLayerDt(pImpSpec.implantLayer, pImpSpec.implantDatatype)
      : -1;
  const nwPacked = nwSpec ? packLayerDt(nwSpec.layer, nwSpec.datatype) : -1;

  const matchesByPacked = new Map<number, LayerId[]>();
  const textExactByPacked = new Map<number, LayerId>();
  const textByLayer = new Map<number, LayerId>();
  const CONDUCTING_TEXT_TARGETS = new Set<string>([
    'metal1', 'metal2', 'metal3', 'metal4', 'metal5', 'metal6',
    'poly', 'ndiff', 'pdiff', 'ntap', 'ptap', 'nwell',
  ]);
  // Pass 1: register drawing map AND explicit textLayer/textDatatype mappings FIRST so dedicated
  // text streams (e.g. M1_CAD.TEXT) always win over unrelated custom drawing layers sharing the same number.
  for (const [lid, spec] of Object.entries(bestMap) as Array<[LayerId, GdsLayerSpec]>) {
    const pk = packLayerDt(spec.layer, spec.datatype);
    const arr = matchesByPacked.get(pk);
    if (arr) arr.push(lid);
    else matchesByPacked.set(pk, [lid]);

    if (spec.textLayer !== undefined && spec.textDatatype !== undefined) {
      const tpk = packLayerDt(spec.textLayer, spec.textDatatype);
      if (!textExactByPacked.has(tpk)) textExactByPacked.set(tpk, lid);
      if (!textByLayer.has(spec.textLayer)) textByLayer.set(spec.textLayer, lid);
    }
  }
  // Pass 2: conducting drawing layers as text targets (handles same-layer pin text like metal1 46/0)
  for (const [lid, spec] of Object.entries(bestMap) as Array<[LayerId, GdsLayerSpec]>) {
    if (!CONDUCTING_TEXT_TARGETS.has(lid)) continue;
    const pk = packLayerDt(spec.layer, spec.datatype);
    if (!textExactByPacked.has(pk)) textExactByPacked.set(pk, lid);
    if (!textByLayer.has(spec.layer)) textByLayer.set(spec.layer, lid);
  }
  // Pass 3: remaining custom/auxiliary layers only if not already claimed by a conducting layer
  for (const [lid, spec] of Object.entries(bestMap) as Array<[LayerId, GdsLayerSpec]>) {
    const pk = packLayerDt(spec.layer, spec.datatype);
    if (!textExactByPacked.has(pk)) textExactByPacked.set(pk, lid);
    if (!textByLayer.has(spec.layer)) textByLayer.set(spec.layer, lid);
  }

  /** Filters CAD schematic-instance annotations (e.g. "/M1", "/M25", "/I3") that are never electrical ports. */
  const isCadAnnotationText = (raw: string): boolean => {
    const trimmed = raw.trim();
    if (!trimmed) return true;
    return /^\/[A-Za-z][A-Za-z0-9_[\]<>.-]*$/.test(trimmed);
  };

  // Classify each packed key into: fixed LayerId, 'ambiguous' (needs implant/nwell), visual custom, or null (skip)
  const includeVisual = Boolean(options.includeUnmappedAsVisual);
  const extraTechLayers: Record<string, TechLayerDef> = {};
  const visualIdByPacked = new Map<number, LayerId>();

  const getOrCreateVisualLayer = (pk: number): LayerId => {
    const existing = visualIdByPacked.get(pk);
    if (existing) return existing;
    const l = unpackLayer(pk);
    const dt = unpackDatatype(pk);
    const id = getVisualGdsLayerId(l, dt);
    visualIdByPacked.set(pk, id);
    if (!tech.layers[id] && !extraTechLayers[id]) {
      extraTechLayers[id] = buildVisualGdsLayerDef(l, dt);
    }
    return id;
  };

  const isPackedAmbiguous = (pk: number): boolean => {
    if (overridesPacked.has(pk)) return false;
    if (pk === nImpPacked || pk === pImpPacked) return false;
    const m = matchesByPacked.get(pk);
    return !!m && m.length > 1;
  };

  const isPackedMapped = (pk: number): boolean => {
    if (overridesPacked.has(pk)) return overridesPacked.get(pk) !== null;
    if (pk === nImpPacked || pk === pImpPacked) return false;
    if (matchesByPacked.has(pk)) return true;
    return includeVisual;
  };

  const isPackedAuxRegion = (pk: number): boolean =>
    pk === nImpPacked || pk === pImpPacked || pk === nwPacked;

  const resolvePackedWithIndices = (
    pk: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    nImpIdx: SpatialRectIndex,
    pImpIdx: SpatialRectIndex,
    nwIdx: SpatialRectIndex
  ): LayerId | null => {
    if (overridesPacked.has(pk)) {
      return overridesPacked.get(pk) ?? null;
    }
    if (pk === nImpPacked || pk === pImpPacked) {
      return null;
    }
    const matches = matchesByPacked.get(pk);
    if (!matches || matches.length === 0) {
      return includeVisual ? getOrCreateVisualLayer(pk) : null;
    }
    if (matches.length === 1) return matches[0];

    const inNImp = nImpIdx.containsCenter(x1, y1, x2, y2);
    const inPImp = pImpIdx.containsCenter(x1, y1, x2, y2);
    const inNw = nwIdx.containsCenter(x1, y1, x2, y2);

    if (matches.includes('ntap') && matches.includes('ptap') && !matches.includes('ndiff')) {
      if (inNImp) return 'ntap';
      if (inPImp) return 'ptap';
      return inNw ? 'ntap' : 'ptap';
    }
    if (matches.includes('ndiff') && matches.includes('pdiff')) {
      if (matches.includes('ntap') && inNImp && inNw) return 'ntap';
      if (matches.includes('ptap') && inPImp && !inNw) return 'ptap';
      if (inPImp) return 'pdiff';
      if (inNImp) return 'ndiff';
      return inNw ? 'pdiff' : 'ndiff';
    }
    return matches[0];
  };

  const resolveTextLayer = (t: RawGdsText): LayerId => {
    const exact = textExactByPacked.get(packLayerDt(t.layer, t.texttype));
    if (exact) return exact;
    return textByLayer.get(t.layer) ?? 'metal1';
  };

  /**
   * O(N) 64-bin log2-area structural selector:
   * When a single cell exceeds its polygon quota (e.g. a 230k-rect top cell full of 1x1um CMP
   * dummy fill or a 7,200-rect bond pad containing 7,000 tiny via dots), prioritizes large
   * structural geometry (bond pads, power rings, buses, wells, macro frames) first and samples
   * boundary-size shapes uniformly across the entire die rather than cutting off at a single corner!
   */
  const buildPriorityKeepMask = (
    st: RawGdsStruct,
    quota: number
  ): Uint8Array | null => {
    const rectCount = st.rects.count;
    if (rectCount <= quota) return null;
    const data = st.rects.data;
    const hist = new Int32Array(64);
    let wantedTotal = 0;

    for (let i = 0; i < rectCount; i++) {
      const off = i * 5;
      const pk = data[off] >>> 0;
      if (!isPackedMapped(pk)) continue;
      const dx = Math.abs(data[off + 3] - data[off + 1]);
      const dy = Math.abs(data[off + 4] - data[off + 2]);
      const area = dx * dy;
      const bin = area <= 0 ? 0 : Math.min(63, Math.floor(Math.log2(area + 1)));
      hist[bin]++;
      wantedTotal++;
    }

    if (wantedTotal <= quota) return null;

    let above = 0;
    let cutBin = 0;
    for (let b = 63; b >= 0; b--) {
      if (above + hist[b] >= quota) {
        cutBin = b;
        break;
      }
      above += hist[b];
    }

    const needFromCut = Math.max(0, quota - above);
    const cutTotal = Math.max(1, hist[cutBin]);
    const mask = new Uint8Array(rectCount);
    let acc = 0;

    for (let i = 0; i < rectCount; i++) {
      const off = i * 5;
      const pk = data[off] >>> 0;
      if (!isPackedMapped(pk)) continue;
      const dx = Math.abs(data[off + 3] - data[off + 1]);
      const dy = Math.abs(data[off + 4] - data[off + 2]);
      const area = dx * dy;
      const bin = area <= 0 ? 0 : Math.min(63, Math.floor(Math.log2(area + 1)));
      if (bin > cutBin) {
        mask[i] = 1;
      } else if (bin === cutBin && needFromCut > 0) {
        acc += needFromCut;
        if (acc >= cutTotal) {
          acc -= cutTotal;
          mask[i] = 1;
        }
      }
    }
    return mask;
  };

  // Pre-cache whether a subtree contains any mapped or aux (implant/nwell) geometry so unmapped
  // million-tile CMP dummy-fill AREFs are skipped in O(1)!
  const subtreeHasMappedCache = new Map<string, boolean>();
  const subtreeHasMapped = (sname: string): boolean => {
    const cached = subtreeHasMappedCache.get(sname);
    if (cached !== undefined) return cached;
    const cnts = dag.getSubtreeCounts(sname);
    let ok = false;
    for (const pk of cnts.keys()) {
      if (isPackedMapped(pk)) {
        ok = true;
        break;
      }
    }
    subtreeHasMappedCache.set(sname, ok);
    return ok;
  };

  const subtreeHasWantedCache = new Map<string, boolean>();
  const subtreeHasWanted = (sname: string): boolean => {
    const cached = subtreeHasWantedCache.get(sname);
    if (cached !== undefined) return cached;
    const cnts = dag.getSubtreeCounts(sname);
    let ok = false;
    for (const pk of cnts.keys()) {
      if (isPackedMapped(pk) || isPackedAuxRegion(pk)) {
        ok = true;
        break;
      }
    }
    subtreeHasWantedCache.set(sname, ok);
    return ok;
  };

  const runToken = Date.now().toString(36);

  // ============================================================================
  // MODE A: TRUE HIERARCHY PRESERVATION (Fair Water-Filling + Area-Priority Full-Chip!)
  // ============================================================================
  if (
    options.preserveHierarchy &&
    (topStruct.srefs.length > 0 || topStruct.arefs.length > 0)
  ) {
    const importedLibrary: Record<string, CellDefinition> = {};
    const structNameToCellId = new Map<string, string>();
    let totalPolys = 0;
    let totalSkipped = 0;
    let totalInstances = 0;
    const maxInstances = Math.min(12000, Math.max(2500, Math.floor(maxBoxes / 2)));
    const maxArefTiles = 4000;

    // 1. Compute exact placement multiplicity for every reachable cell in the hierarchy DAG
    //    so heavily instanced cells (e.g. 44x bond pads, 24x ESD cells) share canvas budget fairly!
    const instMultiplicity = new Map<string, number>();
    const reachableStructs = new Set<string>();
    const accumulateMult = (sname: string, mult: number, path: Set<string>) => {
      if (path.has(sname) || mult <= 0) return;
      const st = structs.get(sname);
      if (!st) return;
      reachableStructs.add(sname);
      instMultiplicity.set(sname, (instMultiplicity.get(sname) ?? 0) + mult);
      path.add(sname);
      for (let i = 0; i < st.srefs.length; i++) {
        const cn = st.srefs[i].sname;
        if (subtreeHasMapped(cn)) accumulateMult(cn, mult, path);
      }
      for (let i = 0; i < st.arefs.length; i++) {
        const ar = st.arefs[i];
        if (!subtreeHasMapped(ar.sname)) continue;
        const tiles = Math.min(maxArefTiles, Math.max(1, ar.cols) * Math.max(1, ar.rows));
        accumulateMult(ar.sname, mult * tiles, path);
      }
      path.delete(sname);
    };
    accumulateMult(topStruct.name, 1, new Set<string>());

    // 2. Exact Flattened-Budget Water-Filling Allocation across ALL reachable cells:
    //    - Guarantees sum(quota[c] * mult[c]) <= flattenedBudget (<= 46,000 < flattenHierarchy's 50,000 cap)
    //      so flattenHierarchy NEVER truncates mid-chip and EVERY bond pad, ESD cell, core block, and
    //      top-level power ring renders cleanly across the entire die!
    //    - Reserves up to 25% of flattenedBudget for top-cell own structural routing/rings when top cell is large.
    const flattenedBudget = Math.min(46000, Math.max(maxBoxes, 12000));
    interface CellQuotaEntry {
      name: string;
      ownMapped: number;
      mult: number;
      effNeed: number;
      quota: number;
      isTop: boolean;
    }
    const entries: CellQuotaEntry[] = [];
    for (const sname of reachableStructs) {
      const st = structs.get(sname);
      if (!st) continue;
      let ownMapped = 0;
      for (const [pk, cnt] of st.ownLayerCounts.entries()) {
        if (isPackedMapped(pk)) ownMapped += cnt;
      }
      if (ownMapped === 0) continue;
      const mult = Math.max(1, instMultiplicity.get(sname) ?? 1);
      entries.push({
        name: sname,
        ownMapped,
        mult,
        effNeed: ownMapped * mult,
        quota: ownMapped,
        isTop: sname === topStruct.name,
      });
    }

    // Reserve up to 25% of flattenedBudget for topStruct's own power rings / top routing when it's huge
    const topEntry = entries.find((e) => e.isTop);
    const subEntries = entries.filter((e) => !e.isTop);
    let remFlat = flattenedBudget;

    if (topEntry) {
      const topReserve = Math.min(topEntry.ownMapped, Math.floor(flattenedBudget * 0.25));
      topEntry.quota = topReserve;
      remFlat -= topReserve;
    }

    // Exact water-filling over all subcells sorted by effNeed ascending (zero overspend!).
    // High-multiplicity tiny via-pcell masters (e.g. a 3-rect via instanced 7,000x where
    // even 1 box * mult exceeds the cell's fair flattened share) naturally get quota = 0 at
    // full-chip scale so bond pads, ESD blocks, macro cells & top-level rings render cleanly!
    subEntries.sort((a, b) => a.effNeed - b.effNeed);
    let remCells = subEntries.length;
    for (let i = 0; i < subEntries.length; i++) {
      const e = subEntries[i];
      const fairShare = Math.floor(remFlat / Math.max(1, remCells));
      if (e.effNeed <= fairShare) {
        e.quota = e.ownMapped;
        remFlat -= e.effNeed;
      } else {
        const byShare = Math.floor(fairShare / e.mult);
        if (byShare >= 1) {
          e.quota = Math.min(e.ownMapped, byShare);
          remFlat = Math.max(0, remFlat - e.quota * e.mult);
        } else {
          // Even 1 box in this high-multiplicity leaf cell would consume > fairShare (e.g. 5,000x via cell)
          e.quota = 0;
        }
      }
      remCells--;
    }

    // Second pass: redistribute any leftover remFlat to cells whose quota < ownMapped and mult <= remFlat
    if (remFlat > 0) {
      const under = entries
        .filter((e) => e.quota < e.ownMapped && e.mult <= remFlat)
        .sort((a, b) => (a.isTop ? 1 : 0) - (b.isTop ? 1 : 0) || a.mult - b.mult);
      let remUnder = under.length;
      for (const e of under) {
        if (remFlat <= 0) break;
        const extraShare = Math.floor(remFlat / Math.max(1, remUnder));
        const add = Math.min(e.ownMapped - e.quota, Math.floor(extraShare / e.mult));
        if (add > 0) {
          e.quota += add;
          remFlat -= add * e.mult;
        }
        remUnder--;
      }
    }

    // Hard guarantee: total flattened boxes across ALL instances <= flattenedBudget (< 50k canvas cap!)
    let totalFlatPlanned = 0;
    for (const e of entries) totalFlatPlanned += e.quota * e.mult;
    if (totalFlatPlanned > flattenedBudget) {
      const overOrder = [...entries].sort((a, b) => b.quota * b.mult - a.quota * a.mult);
      for (const e of overOrder) {
        if (totalFlatPlanned <= flattenedBudget) break;
        if (e.quota <= 0) continue;
        const excess = totalFlatPlanned - flattenedBudget;
        const drop = Math.min(e.quota, Math.ceil(excess / e.mult));
        e.quota -= drop;
        totalFlatPlanned -= drop * e.mult;
      }
    }

    // Also keep unique stored master boxes within maxBoxes cleanly
    let sumUnique = 0;
    for (const e of entries) sumUnique += e.quota;
    if (sumUnique > maxBoxes && sumUnique > 0) {
      const ratio = maxBoxes / sumUnique;
      for (const e of entries) {
        if (e.quota > 0) {
          e.quota = Math.max(1, Math.min(e.ownMapped, Math.floor(e.quota * ratio)));
        }
      }
    }

    const quotaByCell = new Map<string, number>();
    for (const e of entries) quotaByCell.set(e.name, e.quota);

    const totalTargetStructs = Math.max(1, reachableStructs.size);
    let processedStructs = 0;
    let lastPct = 4;

    const convertStructBoxes = (
      st: RawGdsStruct,
      idPrefix: string
    ): { sBoxes: LayoutBox[]; sLabels: LayoutLabel[] } => {
      const rectCount = st.rects.count;
      const data = st.rects.data;
      const cellQuota = quotaByCell.get(st.name) ?? 0;
      if (cellQuota <= 0 || rectCount === 0) {
        totalSkipped += rectCount;
        const sLabels: LayoutLabel[] = st.texts
          .filter((t) => !isCadAnnotationText(t.text))
          .map((t, i) => ({
            id: `${idPrefix}-l-${i}`,
            text: t.text,
            x: dbToLambda(t.x),
            y: dbToLambda(t.y),
            layer: resolveTextLayer(t),
          }));
        processedStructs++;
        return { sBoxes: [], sLabels };
      }
      const keepMask = buildPriorityKeepMask(st, cellQuota);

      // Build local spatial index ONLY if this cell contains any ambiguous shared layer
      let hasAmbiguous = false;
      for (const pk of st.ownLayerCounts.keys()) {
        if (isPackedAmbiguous(pk)) {
          hasAmbiguous = true;
          break;
        }
      }

      const localNImp = new SpatialRectIndex();
      const localPImp = new SpatialRectIndex();
      const localNw = new SpatialRectIndex();
      if (hasAmbiguous) {
        for (let i = 0; i < rectCount; i++) {
          const off = i * 5;
          const pk = data[off] >>> 0;
          if (pk === nImpPacked) {
            localNImp.push(data[off + 1], data[off + 2], data[off + 3], data[off + 4]);
          } else if (pk === pImpPacked) {
            localPImp.push(data[off + 1], data[off + 2], data[off + 3], data[off + 4]);
          }
          if (pk === nwPacked) {
            localNw.push(data[off + 1], data[off + 2], data[off + 3], data[off + 4]);
          }
        }
      }

      const sBoxes: LayoutBox[] = [];
      for (let i = 0; i < rectCount; i++) {
        if (keepMask && keepMask[i] === 0) {
          totalSkipped++;
          continue;
        }
        const off = i * 5;
        const pk = data[off] >>> 0;
        const rx1 = data[off + 1];
        const ry1 = data[off + 2];
        const rx2 = data[off + 3];
        const ry2 = data[off + 4];
        const lid = resolvePackedWithIndices(
          pk,
          rx1,
          ry1,
          rx2,
          ry2,
          localNImp,
          localPImp,
          localNw
        );
        if (!lid) {
          totalSkipped++;
          continue;
        }
        const x1 = dbToLambda(rx1);
        const y1 = dbToLambda(ry1);
        const x2 = Math.max(x1 + 1, dbToLambda(rx2));
        const y2 = Math.max(y1 + 1, dbToLambda(ry2));
        sBoxes.push({ id: `${idPrefix}-b-${i}`, layer: lid, x1, y1, x2, y2 });
        totalPolys++;
      }

      const sLabels: LayoutLabel[] = st.texts.map((t, i) => ({
        id: `${idPrefix}-l-${i}`,
        text: t.text,
        x: dbToLambda(t.x),
        y: dbToLambda(t.y),
        layer: resolveTextLayer(t),
      }));

      processedStructs++;
      const pct = Math.min(96, 8 + Math.round((processedStructs / totalTargetStructs) * 86));
      if (pct !== lastPct) {
        lastPct = pct;
        onProgress?.({
          phase: 'import',
          pct,
          structCount: processedStructs,
          shapeCount: totalPolys,
        });
      }

      return { sBoxes, sLabels };
    };

    const ensureCellDef = (sname: string, visited: Set<string>): string | null => {
      if (structNameToCellId.has(sname)) return structNameToCellId.get(sname)!;
      if (visited.has(sname)) return null;
      const st = structs.get(sname);
      if (!st) return null;
      if (!subtreeHasMapped(sname) && st.texts.length === 0) {
        totalSkipped += dag.getSubtreeTotal(sname);
        return null;
      }

      const cellId = `gds-cell-${sname.replace(/[^A-Za-z0-9_]/g, '_')}-${runToken}`;
      structNameToCellId.set(sname, cellId);
      const nextVisited = new Set(visited);
      nextVisited.add(sname);

      const { sBoxes, sLabels } = convertStructBoxes(st, cellId);
      const childInsts = buildInstancesForStruct(st, nextVisited);

      importedLibrary[cellId] = {
        id: cellId,
        name: st.name || 'SUBCELL',
        boxes: sBoxes,
        labels: sLabels,
        instances: childInsts,
      };
      return cellId;
    };

    const buildInstancesForStruct = (
      st: RawGdsStruct,
      visited: Set<string>
    ): CellInstance[] => {
      const insts: CellInstance[] = [];
      for (let idx = 0; idx < st.srefs.length; idx++) {
        const sr = st.srefs[idx];
        if (!subtreeHasMapped(sr.sname)) {
          totalSkipped += dag.getSubtreeTotal(sr.sname);
          continue;
        }
        if (totalInstances >= maxInstances) {
          totalSkipped += dag.getSubtreeTotal(sr.sname);
          continue;
        }
        const cid = ensureCellDef(sr.sname, visited);
        if (!cid) continue;
        const orient = gdsTransformToInstanceOrient(sr.reflectX, sr.angleDeg);
        insts.push({
          id: `gds-sref-${totalInstances}-${runToken}`,
          cellId: cid,
          name: `I_${sr.sname.slice(0, 12)}_${idx}`,
          x: dbToLambda(sr.x),
          y: dbToLambda(sr.y),
          flipX: orient.flipX,
          flipY: orient.flipY,
          rot90: orient.rot90,
          labelMode: 'prefix',
        });
        totalInstances++;
      }

      for (let idx = 0; idx < st.arefs.length; idx++) {
        const ar = st.arefs[idx];
        const origCols = Math.max(1, ar.cols);
        const origRows = Math.max(1, ar.rows);
        if (!subtreeHasMapped(ar.sname)) {
          totalSkipped += dag.getSubtreeTotal(ar.sname) * origCols * origRows;
          continue;
        }
        if (totalInstances >= maxInstances) {
          totalSkipped += dag.getSubtreeTotal(ar.sname) * origCols * origRows;
          continue;
        }
        const cid = ensureCellDef(ar.sname, visited);
        if (!cid) continue;
        const orient = gdsTransformToInstanceOrient(ar.reflectX, ar.angleDeg);
        const pitchX = origCols > 0 ? dbToLambda((ar.colX - ar.originX) / origCols) : 0;
        const pitchY = origRows > 0 ? dbToLambda((ar.rowY - ar.originY) / origRows) : 0;

        // Guard against massive dummy-fill AREFs (e.g., 1000x1000) exhausting canvas/RAM
        let cols = origCols;
        let rows = origRows;
        if (cols * rows > maxArefTiles) {
          const scale = Math.sqrt(maxArefTiles / (cols * rows));
          cols = Math.max(1, Math.floor(cols * scale));
          rows = Math.max(1, Math.floor(rows * scale));
          totalSkipped += dag.getSubtreeTotal(ar.sname) * (origCols * origRows - cols * rows);
        }

        insts.push({
          id: `gds-aref-${totalInstances}-${runToken}`,
          cellId: cid,
          name: `A_${ar.sname.slice(0, 12)}_${idx}`,
          x: dbToLambda(ar.originX),
          y: dbToLambda(ar.originY),
          flipX: orient.flipX,
          flipY: orient.flipY,
          rot90: orient.rot90,
          cols,
          rows,
          pitchX,
          pitchY,
          labelMode: 'prefix',
        });
        totalInstances++;
      }
      return insts;
    };

    const topInsts = buildInstancesForStruct(topStruct, new Set([topStruct.name]));
    const { sBoxes: topOwnBoxes, sLabels: topOwnLabels } = convertStructBoxes(
      topStruct,
      'gds-top'
    );

    onProgress?.({
      phase: 'import',
      pct: 100,
      structCount: Object.keys(importedLibrary).length + 1,
      shapeCount: totalPolys,
    });

    return {
      cellName: topStruct.name || fallbackCellName,
      boxes: topOwnBoxes,
      labels: topOwnLabels,
      instances: topInsts,
      cellLibrary: importedLibrary,
      ...(Object.keys(extraTechLayers).length > 0 ? { extraTechLayers } : {}),
      importedPolygons: totalPolys,
      skippedPolygons: totalSkipped,
      dbUnitMeters,
    };
  }

  // ============================================================================
  // MODE B: FAST BOUNDED FLATTENING (Zero-Alloc Int32RectStore + Spatial Index)
  // ============================================================================
  const keepRects = new Int32RectStore(Math.min(maxBoxes, 4096));
  const keepGroupIdx = new Int32Array(maxBoxes);
  const groupIds: string[] = [];
  const groupNames: string[] = [];
  const nImpIdx = new SpatialRectIndex();
  const pImpIdx = new SpatialRectIndex();
  const nwIdx = new SpatialRectIndex();
  const flatTexts: Array<RawGdsText & { groupId?: string; groupName?: string }> = [];

  const maxAuxRects = Math.max(maxBoxes * 3, 120_000);
  const maxTexts = 6000;
  let auxCount = 0;
  let skippedPolygons = 0;
  let hasAmbiguousKept = false;
  let instanceCounter = 0;
  let lastFlatPct = 4;
  let stepsSinceProgress = 0;

  const maybeReportFlatProgress = (force = false) => {
    stepsSinceProgress++;
    if (!force && stepsSinceProgress < 512) return;
    stepsSinceProgress = 0;
    const ratio = Math.min(1, keepRects.count / maxBoxes);
    const pct = Math.min(72, 6 + Math.round(ratio * 66));
    if (pct !== lastFlatPct) {
      lastFlatPct = pct;
      onProgress?.({ phase: 'import', pct, shapeCount: keepRects.count });
    }
  };

  const flatMaskCache = new Map<string, Uint8Array | null>();
  const getFlatMask = (st: RawGdsStruct): Uint8Array | null => {
    if (st.rects.count <= maxBoxes) return null;
    if (flatMaskCache.has(st.name)) return flatMaskCache.get(st.name)!;
    const m = buildPriorityKeepMask(st, maxBoxes);
    flatMaskCache.set(st.name, m);
    return m;
  };

  const flattenVisit = (
    st: RawGdsStruct,
    a: number,
    b: number,
    c: number,
    d: number,
    tx: number,
    ty: number,
    depth: number,
    gIdx: number,
    gId?: string,
    gName?: string
  ) => {
    if (depth > 24) return;
    const isOrtho = (b === 0 && c === 0) || (a === 0 && d === 0);
    const isIdentity = a === 1 && b === 0 && c === 0 && d === 1 && tx === 0 && ty === 0;

    // 1. Process this structure's own compact Int32RectStore (area-prioritized if oversized)
    const rectCount = st.rects.count;
    const data = st.rects.data;
    const keepMask = getFlatMask(st);
    for (let i = 0; i < rectCount; i++) {
      const off = i * 5;
      const pk = data[off] >>> 0;
      const wantAux = isPackedAuxRegion(pk);
      const wantMapped = isPackedMapped(pk) && (!keepMask || keepMask[i] === 1);

      if (!wantMapped && !wantAux) {
        skippedPolygons++;
        continue;
      }

      const full = keepRects.count >= maxBoxes;
      if (full && (!wantAux || !hasAmbiguousKept || auxCount >= maxAuxRects)) {
        skippedPolygons += wantMapped ? 1 : 0;
        if (!hasAmbiguousKept) {
          skippedPolygons += rectCount - i - 1;
          break;
        }
        continue;
      }

      const rx1 = data[off + 1];
      const ry1 = data[off + 2];
      const rx2 = data[off + 3];
      const ry2 = data[off + 4];
      let wx1: number;
      let wy1: number;
      let wx2: number;
      let wy2: number;
      if (isIdentity) {
        wx1 = rx1;
        wy1 = ry1;
        wx2 = rx2;
        wy2 = ry2;
      } else if (isOrtho) {
        const px1 = Math.round(a * rx1 + b * ry1 + tx);
        const py1 = Math.round(c * rx1 + d * ry1 + ty);
        const px2 = Math.round(a * rx2 + b * ry2 + tx);
        const py2 = Math.round(c * rx2 + d * ry2 + ty);
        wx1 = px1 < px2 ? px1 : px2;
        wx2 = px1 < px2 ? px2 : px1;
        wy1 = py1 < py2 ? py1 : py2;
        wy2 = py1 < py2 ? py2 : py1;
      } else {
        const p1x = a * rx1 + b * ry1 + tx;
        const p1y = c * rx1 + d * ry1 + ty;
        const p2x = a * rx2 + b * ry1 + tx;
        const p2y = c * rx2 + d * ry1 + ty;
        const p3x = a * rx2 + b * ry2 + tx;
        const p3y = c * rx2 + d * ry2 + ty;
        const p4x = a * rx1 + b * ry2 + tx;
        const p4y = c * rx1 + d * ry2 + ty;
        wx1 = Math.round(Math.min(p1x, p2x, p3x, p4x));
        wx2 = Math.round(Math.max(p1x, p2x, p3x, p4x));
        wy1 = Math.round(Math.min(p1y, p2y, p3y, p4y));
        wy2 = Math.round(Math.max(p1y, p2y, p3y, p4y));
      }

      if (wantAux && auxCount < maxAuxRects) {
        if (pk === nImpPacked) nImpIdx.push(wx1, wy1, wx2, wy2);
        else if (pk === pImpPacked) pImpIdx.push(wx1, wy1, wx2, wy2);
        if (pk === nwPacked) nwIdx.push(wx1, wy1, wx2, wy2);
        auxCount++;
      }

      if (wantMapped) {
        if (keepRects.count < maxBoxes) {
          keepGroupIdx[keepRects.count] = gIdx;
          keepRects.push(pk, wx1, wy1, wx2, wy2);
          if (!hasAmbiguousKept && isPackedAmbiguous(pk)) {
            hasAmbiguousKept = true;
          }
          maybeReportFlatProgress();
        } else {
          skippedPolygons++;
        }
      }
    }

    // 2. Transform TEXT elements (capped to prevent pathological pin-text floods)
    //    Standard flat LVS/DRC semantics: when the top target cell explicitly defines its own
    //    electrical port TEXT records, omit internal subcell TEXT records (depth > 0) so subcell
    //    IN/OUT/A/B/Y pins never falsely collide across connected gates!
    const topHasElectricalTexts = topStruct.texts.some((t) => !isCadAnnotationText(t.text));
    if (depth === 0 || !topHasElectricalTexts) {
      for (let i = 0; i < st.texts.length && flatTexts.length < maxTexts; i++) {
        const t = st.texts[i];
        if (isCadAnnotationText(t.text)) continue;
        const wx = isIdentity ? t.x : Math.round(a * t.x + b * t.y + tx);
        const wy = isIdentity ? t.y : Math.round(c * t.x + d * t.y + ty);
        flatTexts.push({
          layer: t.layer,
          texttype: t.texttype,
          x: wx,
          y: wy,
          text: t.text,
          groupId: gId,
          groupName: gName,
        });
      }
    }

    if (keepRects.count >= maxBoxes) return;

    // 3. Visit SREFs
    for (let i = 0; i < st.srefs.length; i++) {
      const sr = st.srefs[i];
      const child = structs.get(sr.sname);
      if (!child) continue;
      if (keepRects.count >= maxBoxes) {
        skippedPolygons += dag.getSubtreeTotal(sr.sname);
        continue;
      }
      if (!subtreeHasWanted(sr.sname) && child.texts.length === 0) {
        skippedPolygons += dag.getSubtreeTotal(sr.sname);
        continue;
      }

      const rad = (sr.angleDeg * Math.PI) / 180;
      const isRightAngle = Math.abs(sr.angleDeg % 90) < 1e-6;
      const cosA = isRightAngle ? Math.round(Math.cos(rad)) : Math.cos(rad);
      const sinA = isRightAngle ? Math.round(Math.sin(rad)) : Math.sin(rad);
      const la = cosA;
      const lb = sr.reflectX ? sinA : -sinA;
      const lc = sinA;
      const ld = sr.reflectX ? -cosA : cosA;

      const na = a * la + b * lc;
      const nb = a * lb + b * ld;
      const nc = c * la + d * lc;
      const nd = c * lb + d * ld;
      const ntx = a * sr.x + b * sr.y + tx;
      const nty = c * sr.x + d * sr.y + ty;

      let childGIdx = gIdx;
      let childGId = gId;
      let childGName = gName;
      if (depth === 0) {
        childGIdx = groupIds.length;
        childGId = `gds-inst-${sr.sname}-${++instanceCounter}`;
        childGName = sr.sname;
        groupIds.push(childGId);
        groupNames.push(childGName);
      }

      flattenVisit(child, na, nb, nc, nd, ntx, nty, depth + 1, childGIdx, childGId, childGName);
    }

    // 4. Visit AREFs (with O(1) dead-branch skipping & instant exit on budget cap)
    for (let i = 0; i < st.arefs.length; i++) {
      const ar = st.arefs[i];
      const child = structs.get(ar.sname);
      if (!child) continue;
      const cols = Math.max(1, ar.cols);
      const rows = Math.max(1, ar.rows);
      const totalTiles = cols * rows;

      if (keepRects.count >= maxBoxes || (!subtreeHasWanted(ar.sname) && child.texts.length === 0)) {
        skippedPolygons += dag.getSubtreeTotal(ar.sname) * totalTiles;
        continue;
      }

      const rad = (ar.angleDeg * Math.PI) / 180;
      const isRightAngle = Math.abs(ar.angleDeg % 90) < 1e-6;
      const cosA = isRightAngle ? Math.round(Math.cos(rad)) : Math.cos(rad);
      const sinA = isRightAngle ? Math.round(Math.sin(rad)) : Math.sin(rad);
      const la = cosA;
      const lb = ar.reflectX ? sinA : -sinA;
      const lc = sinA;
      const ld = ar.reflectX ? -cosA : cosA;

      const na = a * la + b * lc;
      const nb = a * lb + b * ld;
      const nc = c * la + d * lc;
      const nd = c * lb + d * ld;

      const stepColX = (ar.colX - ar.originX) / cols;
      const stepColY = (ar.colY - ar.originY) / cols;
      const stepRowX = (ar.rowX - ar.originX) / rows;
      const stepRowY = (ar.rowY - ar.originY) / rows;

      let visitedTiles = 0;
      outer: for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          if (keepRects.count >= maxBoxes) {
            skippedPolygons += dag.getSubtreeTotal(ar.sname) * (totalTiles - visitedTiles);
            break outer;
          }
          const lx = ar.originX + col * stepColX + r * stepRowX;
          const ly = ar.originY + col * stepColY + r * stepRowY;
          const ntx = a * lx + b * ly + tx;
          const nty = c * lx + d * ly + ty;

          let childGIdx = gIdx;
          let childGId = gId;
          let childGName = gName;
          if (depth === 0) {
            childGIdx = groupIds.length;
            childGId = `gds-aref-${ar.sname}-${col}x${r}-${++instanceCounter}`;
            childGName = `${ar.sname}[${col},${r}]`;
            groupIds.push(childGId);
            groupNames.push(childGName);
          }

          flattenVisit(child, na, nb, nc, nd, ntx, nty, depth + 1, childGIdx, childGId, childGName);
          visitedTiles++;
        }
      }
    }
  };

  flattenVisit(topStruct, 1, 0, 0, 1, 0, 0, 0, -1);

  onProgress?.({ phase: 'import', pct: 76, shapeCount: keepRects.count });

  // Pass 2: Materialize only the kept (<= maxBoxes) rectangles into LayoutBox objects
  const boxes: LayoutBox[] = [];
  const kCount = keepRects.count;
  const kData = keepRects.data;

  for (let idx = 0; idx < kCount; idx++) {
    const off = idx * 5;
    const pk = kData[off] >>> 0;
    const wx1 = kData[off + 1];
    const wy1 = kData[off + 2];
    const wx2 = kData[off + 3];
    const wy2 = kData[off + 4];
    const lid = resolvePackedWithIndices(pk, wx1, wy1, wx2, wy2, nImpIdx, pImpIdx, nwIdx);
    if (!lid) {
      skippedPolygons++;
      continue;
    }
    const x1 = dbToLambda(wx1);
    const y1 = dbToLambda(wy1);
    const x2 = Math.max(x1 + 1, dbToLambda(wx2));
    const y2 = Math.max(y1 + 1, dbToLambda(wy2));
    const gi = keepGroupIdx[idx];
    boxes.push({
      id: `gds-b-${runToken}-${idx}`,
      layer: lid,
      x1,
      y1,
      x2,
      y2,
      ...(gi >= 0 ? { groupId: groupIds[gi], groupName: groupNames[gi] } : {}),
    });

    if ((idx & 2047) === 0 && kCount > 2048) {
      onProgress?.({
        phase: 'import',
        pct: 76 + Math.round((idx / kCount) * 20),
        shapeCount: boxes.length,
      });
    }
  }

  let labels: LayoutLabel[] = flatTexts.map((ft, idx) => ({
    id: `gds-l-${runToken}-${idx}`,
    text: ft.text,
    x: dbToLambda(ft.x),
    y: dbToLambda(ft.y),
    layer: resolveTextLayer(ft),
    ...(ft.groupId ? { groupId: ft.groupId, groupName: ft.groupName } : {}),
  }));

  // Optional origin normalization so external GDS cells with arbitrary offsets land cleanly at (0, 0)
  if (options.normalizeOrigin && boxes.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.x1 < minX) minX = b.x1;
      if (b.y1 < minY) minY = b.y1;
    }
    if (minX !== 0 || minY !== 0) {
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        b.x1 -= minX;
        b.x2 -= minX;
        b.y1 -= minY;
        b.y2 -= minY;
      }
      labels = labels.map((l) => ({ ...l, x: l.x - minX, y: l.y - minY }));
    }
  }

  onProgress?.({ phase: 'import', pct: 100, shapeCount: boxes.length });

  return {
    cellName: topStruct.name || fallbackCellName,
    boxes,
    labels,
    ...(Object.keys(extraTechLayers).length > 0 ? { extraTechLayers } : {}),
    importedPolygons: boxes.length,
    skippedPolygons,
    dbUnitMeters,
  };
}

/**
 * Parses and imports a binary GDSII Stream (.gds) buffer into VLSI Studio boxes & labels.
 * Backward-compatible single-call entry point backed by `parseGdsStream` + `importGdsStream`.
 */
export function importGdsFile(
  buffer: ArrayBuffer,
  tech: TechFile,
  fallbackCellName = 'GDS_CELL',
  options: GdsImportOptions = {},
  onProgress?: GdsProgressCallback
): GdsImportResult {
  const parsed = parseGdsStream(buffer, fallbackCellName, onProgress);
  return importGdsStream(parsed, tech, options, onProgress);
}

/** Returns true if the binary buffer begins with the standard RFC 1952 gzip header (0x1f 0x8b). */
export function isGzipBuffer(buf: ArrayBuffer | Uint8Array): boolean {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Transparently decompresses gzip-compressed GDSII streams (.gds.gz / .gds2.gz / .gdsii.gz)
 * using the browser/Web-standard `DecompressionStream('gzip')` with streaming byte-level `%` progress.
 * Non-gzipped buffers are returned unchanged.
 */
export async function decompressGdsBufferIfGzip(
  buf: ArrayBuffer,
  onProgress?: GdsProgressCallback
): Promise<ArrayBuffer> {
  if (!isGzipBuffer(buf)) return buf;
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Gzip decompression (DecompressionStream) is not supported in this browser.');
  }
  const input = new Uint8Array(buf);
  const totalIn = input.byteLength;
  if (!onProgress || totalIn < 262_144) {
    onProgress?.({ phase: 'decompress', pct: 0, bytesDone: 0, bytesTotal: totalIn });
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    const out = await new Response(stream).arrayBuffer();
    onProgress?.({ phase: 'decompress', pct: 100, bytesDone: totalIn, bytesTotal: totalIn });
    return out;
  }

  onProgress({ phase: 'decompress', pct: 0, bytesDone: 0, bytesTotal: totalIn });
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const CHUNK = 262_144;
  const chunks: Uint8Array[] = [];
  let outLen = 0;

  const writePromise = (async () => {
    let off = 0;
    let lastPct = -1;
    while (off < totalIn) {
      const end = Math.min(totalIn, off + CHUNK);
      await writer.write(input.subarray(off, end));
      off = end;
      const pct = Math.min(99, Math.round((off / totalIn) * 100));
      if (pct !== lastPct) {
        lastPct = pct;
        onProgress({ phase: 'decompress', pct, bytesDone: off, bytesTotal: totalIn });
      }
    }
    await writer.close();
  })();

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        outLen += value.byteLength;
      }
    }
  })();

  await Promise.all([writePromise, readPromise]);
  const merged = new Uint8Array(outLen);
  let pos = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], pos);
    pos += chunks[i].byteLength;
  }
  onProgress({ phase: 'decompress', pct: 100, bytesDone: totalIn, bytesTotal: totalIn });
  return merged.buffer;
}

/**
 * Checks whether an ArrayBuffer starts with PKZIP magic bytes (`50 4B 03 04`).
 */
export function isZipBuffer(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const u8 = new Uint8Array(buf, 0, 4);
  return u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04;
}

/**
 * Extracts the largest `.gds` / `.gds2` / `.gdsii` entry from a PKZIP (`.gds.zip`) archive
 * using native `DecompressionStream('deflate-raw')` (zero external dependencies) with live `%` progress.
 */
export async function extractGdsFromZipBuffer(
  buf: ArrayBuffer,
  onProgress?: GdsProgressCallback
): Promise<{ buffer: ArrayBuffer; entryName: string }> {
  const bytes = new Uint8Array(buf);
  const dv = new DataView(buf);
  const len = bytes.byteLength;

  // Locate End of Central Directory (EOCD: 0x06054b50) scanning backward up to 65 KB
  const minEocd = Math.max(0, len - 65557);
  let eocdPos = -1;
  for (let i = len - 22; i >= minEocd; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error('Invalid ZIP archive: End of Central Directory record not found.');
  }

  const cdEntries = dv.getUint16(eocdPos + 10, true);
  const cdOffset = dv.getUint32(eocdPos + 16, true);
  const dec = new TextDecoder('utf-8');

  interface ZipEntry {
    name: string;
    method: number;
    compSize: number;
    uncompSize: number;
    localOffset: number;
  }

  const entries: ZipEntry[] = [];
  let ptr = cdOffset;
  for (let e = 0; e < cdEntries && ptr + 46 <= len; e++) {
    if (dv.getUint32(ptr, true) !== 0x02014b50) break;
    const method = dv.getUint16(ptr + 10, true);
    const compSize = dv.getUint32(ptr + 20, true);
    const uncompSize = dv.getUint32(ptr + 24, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localOffset = dv.getUint32(ptr + 42, true);
    const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    if (!name.endsWith('/') && uncompSize > 0) {
      entries.push({ name, method, compSize, uncompSize, localOffset });
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  // Prefer the largest .gds/.gds2/.gdsii entry (excluding macOS __MACOSX metadata)
  const gdsEntries = entries
    .filter((e) => !e.name.startsWith('__MACOSX/') && /\.(gds2?|gdsii)$/i.test(e.name))
    .sort((a, b) => b.uncompSize - a.uncompSize);
  const chosen =
    gdsEntries[0] ||
    entries.filter((e) => !e.name.startsWith('__MACOSX/')).sort((a, b) => b.uncompSize - a.uncompSize)[0];

  if (!chosen) {
    throw new Error('ZIP archive does not contain a readable GDSII (.gds) file.');
  }

  const lh = chosen.localOffset;
  if (lh + 30 > len || dv.getUint32(lh, true) !== 0x04034b50) {
    throw new Error(`ZIP entry "${chosen.name}" has an invalid local header.`);
  }
  const lhNameLen = dv.getUint16(lh + 26, true);
  const lhExtraLen = dv.getUint16(lh + 28, true);
  const dataStart = lh + 30 + lhNameLen + lhExtraLen;
  const dataEnd = Math.min(len, dataStart + chosen.compSize);
  const payload = bytes.subarray(dataStart, dataEnd);

  if (chosen.method === 0) {
    // Stored (uncompressed)
    onProgress?.({ phase: 'decompress', pct: 100, bytesDone: payload.byteLength, bytesTotal: payload.byteLength });
    return { buffer: payload.slice().buffer, entryName: chosen.name };
  }
  if (chosen.method !== 8) {
    throw new Error(`Unsupported ZIP compression method (${chosen.method}) for "${chosen.name}".`);
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('ZIP decompression (DecompressionStream) is not supported in this browser.');
  }

  const totalIn = payload.byteLength;
  onProgress?.({ phase: 'decompress', pct: 0, bytesDone: 0, bytesTotal: totalIn });
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const CHUNK = 262_144;
  const chunks: Uint8Array[] = [];
  let outLen = 0;

  const writePromise = (async () => {
    let off = 0;
    let lastPct = -1;
    while (off < totalIn) {
      const end = Math.min(totalIn, off + CHUNK);
      await writer.write(payload.subarray(off, end));
      off = end;
      const pct = Math.min(99, Math.round((off / Math.max(1, totalIn)) * 100));
      if (pct !== lastPct) {
        lastPct = pct;
        onProgress?.({ phase: 'decompress', pct, bytesDone: off, bytesTotal: totalIn });
      }
    }
    await writer.close();
  })();

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        outLen += value.byteLength;
      }
    }
  })();

  await Promise.all([writePromise, readPromise]);
  const merged = new Uint8Array(outLen);
  let pos = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], pos);
    pos += chunks[i].byteLength;
  }
  onProgress?.({ phase: 'decompress', pct: 100, bytesDone: totalIn, bytesTotal: totalIn });
  return { buffer: merged.buffer, entryName: chosen.name };
}

/**
 * Compresses a raw GDSII binary stream into RFC 1952 `.gds.gz` using `CompressionStream('gzip')`
 * with live byte-level `%` progress reporting.
 */
export async function compressGdsBufferToGzip(
  bytes: Uint8Array,
  onProgress?: GdsProgressCallback
): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Gzip compression (CompressionStream) is not supported in this browser.');
  }
  const totalIn = bytes.byteLength;
  if (!onProgress || totalIn < 262_144) {
    onProgress?.({ phase: 'compress', pct: 0, bytesDone: 0, bytesTotal: totalIn });
    const stream = new Blob([bytes.buffer as ArrayBuffer]).stream().pipeThrough(new CompressionStream('gzip'));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    onProgress?.({ phase: 'compress', pct: 100, bytesDone: totalIn, bytesTotal: totalIn });
    return out;
  }

  onProgress({ phase: 'compress', pct: 0, bytesDone: 0, bytesTotal: totalIn });
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  const reader = cs.readable.getReader();

  const CHUNK = 262_144;
  const chunks: Uint8Array[] = [];
  let outLen = 0;

  const writePromise = (async () => {
    let off = 0;
    let lastPct = -1;
    while (off < totalIn) {
      const end = Math.min(totalIn, off + CHUNK);
      await writer.write(bytes.subarray(off, end));
      off = end;
      const pct = Math.min(99, Math.round((off / totalIn) * 100));
      if (pct !== lastPct) {
        lastPct = pct;
        onProgress({ phase: 'compress', pct, bytesDone: off, bytesTotal: totalIn });
      }
    }
    await writer.close();
  })();

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        outLen += value.byteLength;
      }
    }
  })();

  await Promise.all([writePromise, readPromise]);
  const merged = new Uint8Array(outLen);
  let pos = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], pos);
    pos += chunks[i].byteLength;
  }
  onProgress({ phase: 'compress', pct: 100, bytesDone: totalIn, bytesTotal: totalIn });
  return merged;
}
