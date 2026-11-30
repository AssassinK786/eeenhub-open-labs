import {
  CellDefinition,
  CellInstance,
  LayerId,
  LayoutBox,
  LayoutLabel,
  TechFile,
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
  importedPolygons: number;
  skippedPolygons: number;
  dbUnitMeters: number;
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
      merged[lid] = streamChanged
        ? { layer: lDef.gdsLayer, datatype: targetDt }
        : {
            ...(existing || {}),
            layer: lDef.gdsLayer,
            datatype: targetDt,
          };
    } else if (!merged[lid]) {
      merged[lid] = { layer: fallbackStream++, datatype: 0 };
      hasImportedOverrides = true;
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

class GdsBinaryWriter {
  private chunks: Uint8Array[] = [];

  private writeRecord(recType: number, dataType: number, payload?: Uint8Array) {
    const payloadLen = payload ? payload.length : 0;
    const totalLen = 4 + payloadLen;
    const buf = new Uint8Array(totalLen);
    const dv = new DataView(buf.buffer);
    dv.setUint16(0, totalLen, false); // Big-Endian
    buf[2] = recType;
    buf[3] = dataType;
    if (payload && payloadLen > 0) {
      buf.set(payload, 4);
    }
    this.chunks.push(buf);
  }

  noData(recType: number) {
    this.writeRecord(recType, 0x00);
  }

  bitArray(recType: number, bits: number) {
    const p = new Uint8Array(2);
    new DataView(p.buffer).setUint16(0, bits & 0xffff, false);
    this.writeRecord(recType, 0x01, p);
  }

  int16s(recType: number, values: number[]) {
    const p = new Uint8Array(values.length * 2);
    const dv = new DataView(p.buffer);
    values.forEach((v, idx) => dv.setInt16(idx * 2, v, false));
    this.writeRecord(recType, 0x02, p);
  }

  int32s(recType: number, values: number[]) {
    const p = new Uint8Array(values.length * 4);
    const dv = new DataView(p.buffer);
    values.forEach((v, idx) => dv.setInt32(idx * 4, v, false));
    this.writeRecord(recType, 0x03, p);
  }

  real8s(recType: number, values: number[]) {
    const p = new Uint8Array(values.length * 8);
    values.forEach((v, idx) => {
      p.set(encodeGdsReal8(v), idx * 8);
    });
    this.writeRecord(recType, 0x05, p);
  }

  ascii(recType: number, text: string) {
    const clean = text.replace(/[^\x20-\x7e]/g, '_');
    // GDSII strings must be even-length (pad with trailing NUL byte if odd)
    const evenLen = clean.length % 2 === 0 ? clean.length : clean.length + 1;
    const p = new Uint8Array(evenLen);
    for (let i = 0; i < clean.length; i++) {
      p[i] = clean.charCodeAt(i) & 0x7f;
    }
    this.writeRecord(recType, 0x06, p);
  }

  toUint8Array(): Uint8Array {
    const total = this.chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Uint8Array(total);
    let off = 0;
    for (const c of this.chunks) {
      merged.set(c, off);
      off += c.length;
    }
    return merged;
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
  cellLibrary?: Record<string, CellDefinition>
): GdsExportResult {
  const { mapName, map } = getGdsLayerMapForTech(tech);
  const w = new GdsBinaryWriter();
  const ts = currentGdsTimestamp();
  const topName = sanitizeGdsName(cellName, 'VLSI_STUDIO_CELL');
  const nmPerLambda = tech.lambdaUm * 1000; // 1 db unit = 1 nm

  const toDb = (lambdaCoord: number): number => Math.round(lambdaCoord * nmPerLambda);

  let polygonCount = 0;
  let labelCount = 0;
  let instanceCount = 0;

  const writeBoundaryRect = (
    gdsLayer: number,
    gdsDatatype: number,
    x1Db: number,
    y1Db: number,
    x2Db: number,
    y2Db: number
  ) => {
    w.noData(REC_BOUNDARY);
    w.int16s(REC_LAYER, [gdsLayer]);
    w.int16s(REC_DATATYPE, [gdsDatatype]);
    // 5-vertex closed rectangle (CCW)
    w.int32s(REC_XY, [
      x1Db, y1Db,
      x2Db, y1Db,
      x2Db, y2Db,
      x1Db, y2Db,
      x1Db, y1Db,
    ]);
    w.noData(REC_ENDEL);
    polygonCount++;
  };

  const emitBoxElement = (b: LayoutBox, originXLambda = 0, originYLambda = 0) => {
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
}

export interface GdsInspectCellInfo {
  name: string;
  ownShapes: number;
  srefCount: number;
  arefCount: number;
  isTopCandidate: boolean;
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

interface RawGdsBoundary {
  layer: number;
  datatype: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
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
  boundaries: RawGdsBoundary[];
  texts: RawGdsText[];
  srefs: RawGdsSref[];
  arefs: RawGdsAref[];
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

function parseRawGdsStream(
  buffer: ArrayBuffer,
  fallbackCellName: string
): { dbUnitMeters: number; structs: Map<string, RawGdsStruct> } {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);

  let dbUnitMeters = 1e-9;
  const structs = new Map<string, RawGdsStruct>();
  let curStruct: RawGdsStruct | null = null;

  let curElem: 'BOUNDARY' | 'PATH' | 'BOX' | 'TEXT' | 'SREF' | 'AREF' | null = null;
  let curLayer = 0;
  let curDatatype = 0;
  let curTexttype = 0;
  let curWidth = 0;
  let curPathtype = 0;
  let curCols = 1;
  let curRows = 1;
  let curXY: number[] = [];
  let curStr = '';
  let curSname = '';
  let curReflectX = false;
  let curAngle = 0;

  let pos = 0;
  while (pos + 4 <= bytes.length) {
    const recLen = dv.getUint16(pos, false);
    if (recLen < 4 || pos + recLen > bytes.length) break;
    const recType = bytes[pos + 2];
    const dataStart = pos + 4;
    const dataLen = recLen - 4;

    const readAscii = (): string => {
      let s = '';
      for (let i = 0; i < dataLen; i++) {
        const ch = bytes[dataStart + i];
        if (ch === 0) break;
        s += String.fromCharCode(ch);
      }
      return s;
    };

    if (recType === REC_UNITS && dataLen >= 16) {
      const dbVal = decodeGdsReal8(bytes, dataStart + 8);
      if (dbVal > 0 && Number.isFinite(dbVal)) {
        dbUnitMeters = dbVal;
      }
    } else if (recType === REC_BGNSTR) {
      curStruct = {
        name: fallbackCellName,
        boundaries: [],
        texts: [],
        srefs: [],
        arefs: [],
      };
    } else if (recType === REC_STRNAME && curStruct) {
      curStruct.name = readAscii().trim() || fallbackCellName;
    } else if (recType === REC_ENDSTR && curStruct) {
      structs.set(curStruct.name, curStruct);
      curStruct = null;
    } else if (recType === REC_BOUNDARY || recType === REC_BOX) {
      curElem = recType === REC_BOX ? 'BOX' : 'BOUNDARY';
      curLayer = 0;
      curDatatype = 0;
      curXY = [];
    } else if (recType === REC_PATH) {
      curElem = 'PATH';
      curLayer = 0;
      curDatatype = 0;
      curWidth = 0;
      curPathtype = 0;
      curXY = [];
    } else if (recType === REC_TEXT) {
      curElem = 'TEXT';
      curLayer = 0;
      curTexttype = 0;
      curXY = [];
      curStr = '';
    } else if (recType === REC_SREF) {
      curElem = 'SREF';
      curSname = '';
      curXY = [];
      curReflectX = false;
      curAngle = 0;
    } else if (recType === REC_AREF) {
      curElem = 'AREF';
      curSname = '';
      curCols = 1;
      curRows = 1;
      curXY = [];
      curReflectX = false;
      curAngle = 0;
    } else if (recType === REC_LAYER && dataLen >= 2) {
      curLayer = dv.getInt16(dataStart, false);
    } else if (recType === REC_DATATYPE && dataLen >= 2) {
      curDatatype = dv.getInt16(dataStart, false);
    } else if (recType === REC_TEXTTYPE && dataLen >= 2) {
      curTexttype = dv.getInt16(dataStart, false);
    } else if (recType === REC_WIDTH && dataLen >= 4) {
      curWidth = dv.getInt32(dataStart, false);
    } else if (recType === REC_PATHTYPE && dataLen >= 2) {
      curPathtype = dv.getInt16(dataStart, false);
    } else if (recType === REC_COLROW && dataLen >= 4) {
      curCols = Math.max(1, dv.getInt16(dataStart, false));
      curRows = Math.max(1, dv.getInt16(dataStart + 2, false));
    } else if (recType === REC_SNAME) {
      curSname = readAscii().trim();
    } else if (recType === REC_STRING) {
      curStr = readAscii().trim();
    } else if (recType === REC_STRANS && dataLen >= 2) {
      const bits = dv.getUint16(dataStart, false);
      curReflectX = (bits & 0x8000) !== 0;
    } else if (recType === REC_ANGLE && dataLen >= 8) {
      curAngle = decodeGdsReal8(bytes, dataStart);
    } else if (recType === REC_XY && dataLen >= 8) {
      curXY = [];
      for (let i = 0; i + 4 <= dataLen; i += 4) {
        curXY.push(dv.getInt32(dataStart + i, false));
      }
    } else if (recType === REC_ENDEL && curStruct && curElem) {
      if ((curElem === 'BOUNDARY' || curElem === 'BOX') && curXY.length >= 6) {
        const rects = decomposeOrthoPolygonToRects(curXY);
        for (const r of rects) {
          curStruct.boundaries.push({
            layer: curLayer,
            datatype: curDatatype,
            x1: r.x1,
            y1: r.y1,
            x2: r.x2,
            y2: r.y2,
          });
        }
      } else if (curElem === 'PATH' && curXY.length >= 4 && curWidth !== 0) {
        const rects = pathToRects(curXY, curWidth, curPathtype);
        for (const r of rects) {
          curStruct.boundaries.push({
            layer: curLayer,
            datatype: curDatatype,
            x1: r.x1,
            y1: r.y1,
            x2: r.x2,
            y2: r.y2,
          });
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
    }

    pos += recLen;
  }

  return { dbUnitMeters, structs };
}

function flattenGdsStructure(
  structs: Map<string, RawGdsStruct>,
  topStruct: RawGdsStruct,
  maxShapesCap = 12000
): {
  flatBounds: Array<RawGdsBoundary & { groupId?: string; groupName?: string }>;
  flatTexts: Array<RawGdsText & { groupId?: string; groupName?: string }>;
} {
  const flatBounds: Array<RawGdsBoundary & { groupId?: string; groupName?: string }> = [];
  const flatTexts: Array<RawGdsText & { groupId?: string; groupName?: string }> = [];

  const flattenStruct = (
    st: RawGdsStruct,
    ox: number,
    oy: number,
    reflectX: boolean,
    angleDeg: number,
    depth: number,
    groupId?: string,
    groupName?: string
  ) => {
    if (depth > 16 || flatBounds.length >= maxShapesCap) return;
    const rad = (angleDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);

    const xformPt = (px: number, py: number): { x: number; y: number } => {
      const sy = reflectX ? -py : py;
      const rx = px * cosA - sy * sinA;
      const ry = px * sinA + sy * cosA;
      return { x: Math.round(ox + rx), y: Math.round(oy + ry) };
    };

    for (const b of st.boundaries) {
      if (flatBounds.length >= maxShapesCap) break;
      const p1 = xformPt(b.x1, b.y1);
      const p2 = xformPt(b.x2, b.y2);
      flatBounds.push({
        layer: b.layer,
        datatype: b.datatype,
        x1: Math.min(p1.x, p2.x),
        y1: Math.min(p1.y, p2.y),
        x2: Math.max(p1.x, p2.x),
        y2: Math.max(p1.y, p2.y),
        ...(groupId ? { groupId, groupName } : {}),
      });
    }

    for (const t of st.texts) {
      if (flatTexts.length >= 2000) break;
      const p = xformPt(t.x, t.y);
      flatTexts.push({
        layer: t.layer,
        texttype: t.texttype,
        x: p.x,
        y: p.y,
        text: t.text,
        ...(groupId ? { groupId, groupName } : {}),
      });
    }

    st.srefs.forEach((sr, idx) => {
      if (flatBounds.length >= maxShapesCap) return;
      const child = structs.get(sr.sname);
      if (!child) return;
      const p = xformPt(sr.x, sr.y);
      const childGid =
        depth === 0 ? `gds-inst-${Date.now().toString(36)}-${idx}` : groupId;
      const childGname = depth === 0 ? sr.sname : groupName;
      flattenStruct(
        child,
        p.x,
        p.y,
        reflectX !== sr.reflectX,
        angleDeg + sr.angleDeg,
        depth + 1,
        childGid,
        childGname
      );
    });

    for (const ar of st.arefs) {
      if (flatBounds.length >= maxShapesCap) break;
      const child = structs.get(ar.sname);
      if (!child) continue;
      const dxCol = (ar.colX - ar.originX) / Math.max(1, ar.cols);
      const dyCol = (ar.colY - ar.originY) / Math.max(1, ar.cols);
      const dxRow = (ar.rowX - ar.originX) / Math.max(1, ar.rows);
      const dyRow = (ar.rowY - ar.originY) / Math.max(1, ar.rows);

      for (let c = 0; c < ar.cols; c++) {
        for (let r = 0; r < ar.rows; r++) {
          if (flatBounds.length >= maxShapesCap) break;
          const localX = ar.originX + c * dxCol + r * dxRow;
          const localY = ar.originY + c * dyCol + r * dyRow;
          const p = xformPt(localX, localY);
          flattenStruct(
            child,
            p.x,
            p.y,
            reflectX !== ar.reflectX,
            angleDeg + ar.angleDeg,
            depth + 1,
            groupId,
            groupName
          );
        }
      }
    }
  };

  flattenStruct(topStruct, 0, 0, false, 0, 0);
  return { flatBounds, flatTexts };
}

function detectBestGdsLayerMap(
  flatBounds: RawGdsBoundary[],
  tech: TechFile
): { mapName: string; map: Record<LayerId, GdsLayerSpec> } {
  const active = getGdsLayerMapForTech(tech);
  // Detect real Sky130 standard cells containing li1 (67/20)
  const hasSky130Li1 = flatBounds.some((b) => b.layer === 67 && b.datatype === 20);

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
    const knownLayers = new Set<string>();
    for (const spec of Object.values(cand.map)) {
      knownLayers.add(`${spec.layer}:${spec.datatype}`);
      if (spec.implantLayer !== undefined && spec.implantDatatype !== undefined) {
        knownLayers.add(`${spec.implantLayer}:${spec.implantDatatype}`);
      }
    }
    let score = 0;
    for (const b of flatBounds) {
      if (knownLayers.has(`${b.layer}:${b.datatype}`)) score++;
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
 * Inspects a binary GDSII file quickly (cells, layer/datatype breakdown, detected PDK)
 * so the user can preview, select a specific cell, or adjust layer mappings before importing.
 */
export function inspectGdsFile(
  buffer: ArrayBuffer,
  tech: TechFile,
  fallbackCellName = 'GDS_CELL',
  selectedCellName?: string
): GdsInspectResult {
  const { dbUnitMeters, structs } = parseRawGdsStream(buffer, fallbackCellName);
  if (structs.size === 0) {
    return {
      cells: [],
      defaultTopCell: fallbackCellName,
      detectedPdkName: getGdsLayerMapForTech(tech).mapName,
      dbUnitMeters,
      layerStats: [],
      totalFlattenedShapes: 0,
    };
  }

  const referencedNames = new Set<string>();
  for (const st of structs.values()) {
    for (const sr of st.srefs) referencedNames.add(sr.sname);
    for (const ar of st.arefs) referencedNames.add(ar.sname);
  }

  const allStructList = Array.from(structs.values());
  const defaultTopStruct =
    [...allStructList].reverse().find((s) => !referencedNames.has(s.name)) ||
    allStructList[allStructList.length - 1];

  const targetStruct =
    (selectedCellName && structs.get(selectedCellName)) || defaultTopStruct;

  const { flatBounds } = flattenGdsStructure(structs, targetStruct, 12000);
  const { mapName, map } = detectBestGdsLayerMap(flatBounds, tech);

  const countMap = new Map<string, { layer: number; datatype: number; count: number }>();
  for (const fb of flatBounds) {
    const key = `${fb.layer}:${fb.datatype}`;
    const prev = countMap.get(key);
    if (prev) prev.count++;
    else countMap.set(key, { layer: fb.layer, datatype: fb.datatype, count: 1 });
  }

  const nImp = map.ndiff;
  const pImp = map.pdiff;

  const layerStats: GdsInspectLayerInfo[] = Array.from(countMap.entries())
    .map(([key, info]) => {
      let autoMappedTo: LayerId | 'implant' | 'skip' = 'skip';
      if (
        (nImp.implantLayer !== undefined &&
          info.layer === nImp.implantLayer &&
          info.datatype === nImp.implantDatatype) ||
        (pImp.implantLayer !== undefined &&
          info.layer === pImp.implantLayer &&
          info.datatype === pImp.implantDatatype)
      ) {
        autoMappedTo = 'implant';
      } else {
        for (const [lid, spec] of Object.entries(map) as Array<[LayerId, GdsLayerSpec]>) {
          if (spec.layer === info.layer && spec.datatype === info.datatype) {
            autoMappedTo = lid;
            break;
          }
        }
      }
      return {
        key,
        layer: info.layer,
        datatype: info.datatype,
        count: info.count,
        autoMappedTo,
      };
    })
    .sort((a, b) => b.count - a.count);

  const cells: GdsInspectCellInfo[] = allStructList.map((st) => ({
    name: st.name,
    ownShapes: st.boundaries.length,
    srefCount: st.srefs.length,
    arefCount: st.arefs.length,
    isTopCandidate: !referencedNames.has(st.name),
  }));

  return {
    cells,
    defaultTopCell: defaultTopStruct.name,
    detectedPdkName: mapName,
    dbUnitMeters,
    layerStats,
    totalFlattenedShapes: flatBounds.length,
  };
}

/**
 * Parses a binary GDSII Stream (.gds) file into VLSI Studio boxes & labels.
 * Supports BOUNDARY (including L/T orthogonal polygons), PATH, BOX, TEXT, SREF & AREF,
 * real Sky130 li1/mcon mapping, origin normalization, and memory-safe polygon caps.
 */
export function importGdsFile(
  buffer: ArrayBuffer,
  tech: TechFile,
  fallbackCellName = 'GDS_CELL',
  options: GdsImportOptions = {}
): GdsImportResult {
  const { dbUnitMeters, structs } = parseRawGdsStream(buffer, fallbackCellName);

  if (structs.size === 0) {
    return {
      cellName: fallbackCellName,
      boxes: [],
      labels: [],
      importedPolygons: 0,
      skippedPolygons: 0,
      dbUnitMeters,
    };
  }

  const referencedNames = new Set<string>();
  for (const st of structs.values()) {
    for (const sr of st.srefs) referencedNames.add(sr.sname);
    for (const ar of st.arefs) referencedNames.add(ar.sname);
  }
  const allStructList = Array.from(structs.values());
  const defaultTopStruct =
    [...allStructList].reverse().find((s) => !referencedNames.has(s.name)) ||
    allStructList[allStructList.length - 1];

  const topStruct =
    (options.targetCellName && structs.get(options.targetCellName)) ||
    defaultTopStruct;

  const maxBoxes = Math.max(100, options.maxBoxes ?? 3500);
  const { flatBounds, flatTexts } = flattenGdsStructure(
    structs,
    topStruct,
    maxBoxes * 3
  );

  const lambdaUm = Math.max(0.005, options.customLambdaUm ?? tech.lambdaUm);
  const dbToLambda = (dbCoord: number): number => {
    const um = dbCoord * dbUnitMeters * 1e6;
    return Math.round(um / lambdaUm);
  };

  const { map: bestMap } = detectBestGdsLayerMap(flatBounds, tech);
  const overrides = options.customLayerOverrides || {};

  // Collect implant regions (nsdm/psdm) and nwell regions to disambiguate shared DIFF/TAP GDS layers
  const nImplantRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const pImplantRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const nwellRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  const nImpSpec = bestMap.ndiff;
  const pImpSpec = bestMap.pdiff;
  const nwSpec = bestMap.nwell;

  for (const b of flatBounds) {
    if (
      nImpSpec.implantLayer !== undefined &&
      b.layer === nImpSpec.implantLayer &&
      b.datatype === nImpSpec.implantDatatype
    ) {
      nImplantRects.push(b);
    }
    if (
      pImpSpec.implantLayer !== undefined &&
      b.layer === pImpSpec.implantLayer &&
      b.datatype === pImpSpec.implantDatatype
    ) {
      pImplantRects.push(b);
    }
    if (b.layer === nwSpec.layer && b.datatype === nwSpec.datatype) {
      nwellRects.push(b);
    }
  }

  const containsCenter = (
    rects: Array<{ x1: number; y1: number; x2: number; y2: number }>,
    b: { x1: number; y1: number; x2: number; y2: number }
  ) => {
    const cx = (b.x1 + b.x2) / 2;
    const cy = (b.y1 + b.y2) / 2;
    return rects.some((r) => cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2);
  };

  const resolveBoxLayer = (b: RawGdsBoundary): LayerId | null => {
    const lKey = `${b.layer}:${b.datatype}`;
    if (lKey in overrides) {
      return overrides[lKey] === 'skip' ? null : (overrides[lKey] as LayerId);
    }

    // Skip pure implant mask polygons (used only for classifying ndiff/pdiff/ntap/ptap)
    if (
      (nImpSpec.implantLayer !== undefined &&
        b.layer === nImpSpec.implantLayer &&
        b.datatype === nImpSpec.implantDatatype) ||
      (pImpSpec.implantLayer !== undefined &&
        b.layer === pImpSpec.implantLayer &&
        b.datatype === pImpSpec.implantDatatype)
    ) {
      return null;
    }

    const matches: LayerId[] = [];
    for (const [lid, spec] of Object.entries(bestMap) as Array<[LayerId, GdsLayerSpec]>) {
      if (spec.layer === b.layer && spec.datatype === b.datatype) {
        matches.push(lid);
      }
    }

    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      const inNImp = containsCenter(nImplantRects, b);
      const inPImp = containsCenter(pImplantRects, b);
      const inNw = containsCenter(nwellRects, b);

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
    }

    // Do NOT blindly map unknown auxiliary/PR-boundary/annotation GDS layers (e.g. 235/4, 81/4)
    return null;
  };

  const resolveTextLayer = (t: RawGdsText): LayerId => {
    for (const [lid, spec] of Object.entries(bestMap) as Array<[LayerId, GdsLayerSpec]>) {
      if (
        (spec.textLayer === t.layer && spec.textDatatype === t.texttype) ||
        (spec.layer === t.layer && spec.datatype === t.texttype)
      ) {
        return lid;
      }
    }
    for (const [lid, spec] of Object.entries(bestMap) as Array<[LayerId, GdsLayerSpec]>) {
      if (spec.layer === t.layer || spec.textLayer === t.layer) return lid;
    }
    return 'metal1';
  };

  // Optional TRUE HIERARCHY preservation (converts GDSII STRUCTUREs + SREF/AREF into live CellDefinitions & CellInstances!)
  if (
    options.preserveHierarchy &&
    (topStruct.srefs.length > 0 || topStruct.arefs.length > 0)
  ) {
    const importedLibrary: Record<string, CellDefinition> = {};
    const structNameToCellId = new Map<string, string>();
    let totalPolys = 0;
    let totalSkipped = 0;

    const convertStructBoxes = (
      st: RawGdsStruct,
      idPrefix: string
    ): { sBoxes: LayoutBox[]; sLabels: LayoutLabel[] } => {
      // Local implant/nwell regions inside this cell structure
      const localNImp: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const localPImp: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const localNw: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      for (const b of st.boundaries) {
        if (
          nImpSpec.implantLayer !== undefined &&
          b.layer === nImpSpec.implantLayer &&
          b.datatype === nImpSpec.implantDatatype
        ) {
          localNImp.push(b);
        }
        if (
          pImpSpec.implantLayer !== undefined &&
          b.layer === pImpSpec.implantLayer &&
          b.datatype === pImpSpec.implantDatatype
        ) {
          localPImp.push(b);
        }
        if (b.layer === nwSpec.layer && b.datatype === nwSpec.datatype) {
          localNw.push(b);
        }
      }

      const resolveLocal = (b: RawGdsBoundary): LayerId | null => {
        const lKey = `${b.layer}:${b.datatype}`;
        if (lKey in overrides) {
          return overrides[lKey] === 'skip' ? null : (overrides[lKey] as LayerId);
        }
        if (
          (nImpSpec.implantLayer !== undefined &&
            b.layer === nImpSpec.implantLayer &&
            b.datatype === nImpSpec.implantDatatype) ||
          (pImpSpec.implantLayer !== undefined &&
            b.layer === pImpSpec.implantLayer &&
            b.datatype === pImpSpec.implantDatatype)
        ) {
          return null;
        }
        const matches: LayerId[] = [];
        for (const [lid, spec] of Object.entries(bestMap) as Array<[LayerId, GdsLayerSpec]>) {
          if (spec.layer === b.layer && spec.datatype === b.datatype) matches.push(lid);
        }
        if (matches.length === 1) return matches[0];
        if (matches.length > 1) {
          const inN = containsCenter(localNImp, b);
          const inP = containsCenter(localPImp, b);
          const inNw = containsCenter(localNw, b);
          if (matches.includes('ntap') && matches.includes('ptap') && !matches.includes('ndiff')) {
            return inN ? 'ntap' : inP ? 'ptap' : inNw ? 'ntap' : 'ptap';
          }
          if (matches.includes('ndiff') && matches.includes('pdiff')) {
            if (matches.includes('ntap') && inN && inNw) return 'ntap';
            if (matches.includes('ptap') && inP && !inNw) return 'ptap';
            if (inP) return 'pdiff';
            if (inN) return 'ndiff';
            return inNw ? 'pdiff' : 'ndiff';
          }
          return matches[0];
        }
        return null;
      };

      const sBoxes: LayoutBox[] = [];
      for (let i = 0; i < st.boundaries.length; i++) {
        const rb = st.boundaries[i];
        const lid = resolveLocal(rb);
        if (!lid) {
          totalSkipped++;
          continue;
        }
        const x1 = dbToLambda(rb.x1);
        const y1 = dbToLambda(rb.y1);
        const x2 = Math.max(x1 + 1, dbToLambda(rb.x2));
        const y2 = Math.max(y1 + 1, dbToLambda(rb.y2));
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

      return { sBoxes, sLabels };
    };

    const ensureCellDef = (sname: string, visited: Set<string>): string | null => {
      if (structNameToCellId.has(sname)) return structNameToCellId.get(sname)!;
      if (visited.has(sname)) return null;
      const st = structs.get(sname);
      if (!st) return null;

      const cellId = `gds-cell-${sname.replace(/[^A-Za-z0-9_]/g, '_')}-${Date.now().toString(36)}`;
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
      st.srefs.forEach((sr, idx) => {
        const cid = ensureCellDef(sr.sname, visited);
        if (!cid) return;
        const orient = gdsTransformToInstanceOrient(sr.reflectX, sr.angleDeg);
        insts.push({
          id: `gds-sref-${idx}-${Date.now().toString(36)}`,
          cellId: cid,
          name: `I_${sr.sname.slice(0, 12)}_${idx}`,
          x: dbToLambda(sr.x),
          y: dbToLambda(sr.y),
          flipX: orient.flipX,
          flipY: orient.flipY,
          rot90: orient.rot90,
          labelMode: 'prefix',
        });
      });

      st.arefs.forEach((ar, idx) => {
        const cid = ensureCellDef(ar.sname, visited);
        if (!cid) return;
        const orient = gdsTransformToInstanceOrient(ar.reflectX, ar.angleDeg);
        const cols = Math.max(1, ar.cols);
        const rows = Math.max(1, ar.rows);
        const pitchX = cols > 0 ? dbToLambda((ar.colX - ar.originX) / cols) : 0;
        const pitchY = rows > 0 ? dbToLambda((ar.rowY - ar.originY) / rows) : 0;
        insts.push({
          id: `gds-aref-${idx}-${Date.now().toString(36)}`,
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
      });
      return insts;
    };

    const { sBoxes: topOwnBoxes, sLabels: topOwnLabels } = convertStructBoxes(
      topStruct,
      'gds-top'
    );
    const topInsts = buildInstancesForStruct(topStruct, new Set([topStruct.name]));

    return {
      cellName: topStruct.name || fallbackCellName,
      boxes: topOwnBoxes,
      labels: topOwnLabels,
      instances: topInsts,
      cellLibrary: importedLibrary,
      importedPolygons: totalPolys,
      skippedPolygons: totalSkipped,
      dbUnitMeters,
    };
  }

  const boxes: LayoutBox[] = [];
  let skippedPolygons = 0;

  for (let idx = 0; idx < flatBounds.length; idx++) {
    const fb = flatBounds[idx];
    const lid = resolveBoxLayer(fb);
    if (!lid) {
      skippedPolygons++;
      continue;
    }
    if (boxes.length >= maxBoxes) {
      skippedPolygons++;
      continue;
    }
    const x1 = dbToLambda(fb.x1);
    const y1 = dbToLambda(fb.y1);
    const x2 = Math.max(x1 + 1, dbToLambda(fb.x2));
    const y2 = Math.max(y1 + 1, dbToLambda(fb.y2));
    boxes.push({
      id: `gds-b-${Date.now().toString(36)}-${idx}`,
      layer: lid,
      x1,
      y1,
      x2,
      y2,
      ...(fb.groupId ? { groupId: fb.groupId, groupName: fb.groupName } : {}),
    });
  }

  let labels: LayoutLabel[] = flatTexts.map((ft, idx) => ({
    id: `gds-l-${Date.now().toString(36)}-${idx}`,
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
    for (const b of boxes) {
      if (b.x1 < minX) minX = b.x1;
      if (b.y1 < minY) minY = b.y1;
    }
    if (minX !== 0 || minY !== 0) {
      for (const b of boxes) {
        b.x1 -= minX;
        b.x2 -= minX;
        b.y1 -= minY;
        b.y2 -= minY;
      }
      labels = labels.map((l) => ({ ...l, x: l.x - minX, y: l.y - minY }));
    }
  }

  return {
    cellName: topStruct.name || fallbackCellName,
    boxes,
    labels,
    importedPolygons: boxes.length,
    skippedPolygons,
    dbUnitMeters,
  };
}
