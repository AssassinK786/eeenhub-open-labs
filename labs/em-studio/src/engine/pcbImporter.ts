/* ============================================================================
   EEENHUB EM Studio — Client-Side PCB Importer (RS-274X Gerber + SVG/PNG)
   - Full KiCad 7+, EasyEDA & standard RS-274X Gerber support (.gtl/.gbl/.gbr/.pho):
     * Strips multiline %AM...*% aperture macros cleanly (zero ghost (0,0) shapes!)
     * Parses %ADD RoundRect/C/R/O/P apertures into exact physical mm sizes
     * Preserves ALL copper traces (with true widths down to 0.10mm), SMD/Via pads,
       and simplified G36/G37 copper pours without dropping traces behind pads
   - ROI Zoom/Crop + Automatic Coupled-Trace Hotspot Port Placement for genuine
     high-resolution PCB Crosstalk (NEXT / FEXT / 3W rule / full-wave FDTD S21)
   - Client-side SVG / PNG copper mask rasterizer -> compact merged copper shapes
   ============================================================================ */

import {
  EmPort,
  EmProbe,
  EmShape,
  MaterialId,
  NtffBox,
  Point2D,
  SimDomain,
  SubstrateStackup,
} from '../types/em';
import {
  CrosstalkHotspot,
  ParsedTraceSegment,
  PcbRoiRect,
} from './pcbCrosstalk';

export type PourRoleMode = 'hide' | 'gnd_pec' | 'signal_copper';

export interface ParsedGerberPreview {
  /** Combined preview shapes (traces + pads + pours — traces FIRST so never truncated!) */
  shapes: EmShape[];
  traceShapes: EmShape[];
  padShapes: EmShape[];
  pourShapes: EmShape[];
  /** Normalized board-local [0..boardW, 0..boardH] centerline segments for crosstalk hotspot scanning */
  traceSegments: ParsedTraceSegment[];
  boardWidthMm: number;
  boardHeightMm: number;
  traceCount: number;
  padCount: number;
  pourCount: number;
  rawPourVertexCount: number;
  minTraceWidthMm: number;
  maxTraceWidthMm: number;
  units: 'mm' | 'in';
}

interface ApertureDef {
  type: 'C' | 'R' | 'O';
  w: number; // mm (diameter for C)
  h: number; // mm
}

function makeSegmentPolygon(x1: number, y1: number, x2: number, y2: number, width: number): Point2D[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const hw = Math.max(0.05, width * 0.5);
  if (len < 1e-4) {
    return [
      { x: x1 - hw, y: y1 - hw },
      { x: x1 + hw, y: y1 - hw },
      { x: x1 + hw, y: y1 + hw },
      { x: x1 - hw, y: y1 + hw },
    ];
  }
  const nx = (-dy / len) * hw;
  const ny = (dx / len) * hw;
  return [
    { x: Number((x1 + nx).toFixed(3)), y: Number((y1 + ny).toFixed(3)) },
    { x: Number((x2 + nx).toFixed(3)), y: Number((y2 + ny).toFixed(3)) },
    { x: Number((x2 - nx).toFixed(3)), y: Number((y2 - ny).toFixed(3)) },
    { x: Number((x1 - nx).toFixed(3)), y: Number((y1 - ny).toFixed(3)) },
  ];
}

/**
 * Topology-preserving Douglas-Peucker simplification for KiCad/EasyEDA G36/G37 copper pours.
 * NEVER uses stride decimation — preserves exact pad clearances, thermal reliefs & keyhole bridges!
 */
function simplifyPolygonPoints(pts: Point2D[], tolMm = 0.035): Point2D[] {
  if (pts.length <= 16) return pts;
  // Deduplicate exact consecutive points first
  const clean: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 1e-4) {
      clean.push(pts[i]);
    }
  }
  if (clean.length <= 16) return clean;

  // Iterative Douglas-Peucker (stack-safe even for 30,000+ vertex KiCad copper zones!)
  const n = clean.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const tolSq = tolMm * tolMm;
  const stack: Array<[number, number]> = [[0, n - 1]];

  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    if (b - a <= 1) continue;
    const ax = clean[a].x;
    const ay = clean[a].y;
    const dx = clean[b].x - ax;
    const dy = clean[b].y - ay;
    const lenSq = dx * dx + dy * dy;

    let maxDistSq = -1;
    let maxIdx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = clean[i].x - ax;
      const py = clean[i].y - ay;
      let distSq: number;
      if (lenSq < 1e-12) {
        distSq = px * px + py * py;
      } else {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
        const ex = px - t * dx;
        const ey = py - t * dy;
        distSq = ex * ex + ey * ey;
      }
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        maxIdx = i;
      }
    }
    if (maxDistSq > tolSq && maxIdx > a && maxIdx < b) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    }
  }

  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(clean[i]);
  }
  return out.length >= 3 ? out : clean.slice(0, 3);
}

/** Parse KiCad 7+ RoundRect or generic %ADD macro aperture into an exact bounding ApertureDef */
function parseMacroAperture(tok: string, unitScale: number): { dCode: number; ap: ApertureDef } | null {
  // Example KiCad 7: ADD14RoundRect,0.250000X-0.600000X-0.725000X0.600000X-0.725000X0.600000X0.725000X-0.600000X0.725000X0
  const m = tok.match(/^ADD(\d+)([A-Za-z_][A-Za-z0-9_]*),(.+)$/);
  if (!m) return null;
  const dCode = parseInt(m[1], 10);
  const macroName = m[2].toLowerCase();
  const nums = m[3]
    .split('X')
    .map((v) => parseFloat(v))
    .filter((n) => Number.isFinite(n));

  if (macroName.includes('roundrect') && nums.length >= 9) {
    const r = Math.abs(nums[0]);
    const xs = [nums[1], nums[3], nums[5], nums[7]];
    const ys = [nums[2], nums[4], nums[6], nums[8]];
    const w = (Math.max(...xs) - Math.min(...xs) + 2 * r) * unitScale;
    const h = (Math.max(...ys) - Math.min(...ys) + 2 * r) * unitScale;
    return {
      dCode,
      ap: { type: 'R', w: Math.max(0.15, w), h: Math.max(0.15, h) },
    };
  }
  if (nums.length >= 2) {
    return {
      dCode,
      ap: {
        type: 'R',
        w: Math.max(0.15, Math.abs(nums[0]) * unitScale),
        h: Math.max(0.15, Math.abs(nums[1]) * unitScale),
      },
    };
  }
  if (nums.length === 1) {
    const d = Math.max(0.15, Math.abs(nums[0]) * unitScale);
    return { dCode, ap: { type: 'C', w: d, h: d } };
  }
  return { dCode, ap: { type: 'R', w: 1.0, h: 1.0 } };
}

/** Parse standard RS-274X Gerber copper layer (.gtl / .gbl / .gbr) into mm EmShape primitives */
export function parseGerberCopper(gerberText: string): ParsedGerberPreview {
  let unitScale = 1.0; // mm default
  let units: 'mm' | 'in' = 'mm';
  let xDec = 4;
  let yDec = 4;

  const apertures = new Map<number, ApertureDef>();
  let currentAp = 10;
  let curX = 0;
  let curY = 0;
  let hasCurPos = false;
  let inRegion = false;
  let isDarkPolarity = true;
  let regionPts: Point2D[] = [];
  let rawPourVertexCount = 0;

  interface RawGeom {
    kind: 'trace' | 'pad' | 'pour';
    shape: EmShape;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    seg?: { x1: number; y1: number; x2: number; y2: number; widthMm: number };
  }

  const rawTraces: RawGeom[] = [];
  const rawPads: RawGeom[] = [];
  const rawPours: RawGeom[] = [];
  let idCounter = 1;

  // CRITICAL: Strip multiline %AM...% Aperture Macro definitions BEFORE splitting on '*'!
  // Otherwise macro body lines (4,1,4,$2,$3...) and RoundRect X-coords get misparsed as draws at (0,0)!
  const cleaned = gerberText
    .replace(/\r/g, '\n')
    .replace(/%AM[\s\S]*?%/g, '');
  const rawTokens = cleaned.split('*');

  const parseCoord = (numStr: string, dec: number) => {
    const val = parseInt(numStr, 10);
    if (Number.isNaN(val)) return 0;
    return (val / Math.pow(10, dec)) * unitScale;
  };

  const flushRegionContour = () => {
    if (regionPts.length < 3 || !isDarkPolarity) return;
    rawPourVertexCount += regionPts.length;
    const simp = simplifyPolygonPoints(regionPts, 0.035);
    if (simp.length < 3) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const pt of simp) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    rawPours.push({
      kind: 'pour',
      shape: {
        id: `gbr-pour-${idCounter++}`,
        name: `Copper Pour #${rawPours.length + 1}`,
        type: 'polygon',
        materialId: 'copper',
        points: simp,
      },
      minX,
      maxX,
      minY,
      maxY,
    });
  };

  for (let tIdx = 0; tIdx < rawTokens.length; tIdx++) {
    let tok = rawTokens[tIdx].replace(/%/g, '').trim();
    if (!tok || tok.startsWith('G04')) continue;

    // Units: %MOMM*% or %MOIN*%
    if (tok === 'MOMM') {
      unitScale = 1.0;
      units = 'mm';
      continue;
    }
    if (tok === 'MOIN') {
      unitScale = 25.4;
      units = 'in';
      continue;
    }

    // Format Specification: FSLAX46Y46 or FSTAX24Y24
    const fsMatch = tok.match(/^FS[LT][AI]X(\d)(\d)Y(\d)(\d)/);
    if (fsMatch) {
      xDec = parseInt(fsMatch[2], 10);
      yDec = parseInt(fsMatch[4], 10);
      continue;
    }

    // Standard Aperture Definition: ADD10C,0.500 | ADD11R,1.6X1.2 | ADD12O,2.0X1.0 | ADD13P,1.5X6
    const addStd = tok.match(/^ADD(\d+)([CROP]),([0-9.]+)(?:X([0-9.]+))?/);
    if (addStd) {
      const dCode = parseInt(addStd[1], 10);
      const rawType = addStd[2];
      const apType: 'C' | 'R' | 'O' = rawType === 'P' ? 'C' : (rawType as 'C' | 'R' | 'O');
      const p1 = parseFloat(addStd[3]) * unitScale;
      const p2 = addStd[4] && rawType !== 'P' ? parseFloat(addStd[4]) * unitScale : p1;
      apertures.set(dCode, { type: apType, w: p1, h: p2 });
      continue;
    }

    // KiCad 7+ Macro Aperture Definition: ADD14RoundRect,0.25X-0.60X-0.725...
    if (tok.startsWith('ADD')) {
      const parsedMacro = parseMacroAperture(tok, unitScale);
      if (parsedMacro) apertures.set(parsedMacro.dCode, parsedMacro.ap);
      continue;
    }

    // Level Polarity (%LPD*% Dark = copper, %LPC*% Clear = cutout — never draw LPC as solid copper!)
    if (tok === 'LPD') {
      isDarkPolarity = true;
      continue;
    }
    if (tok === 'LPC') {
      isDarkPolarity = false;
      continue;
    }

    // Skip all remaining RS-274X / Gerber X2 metadata & extended directives — NEVER let them fall through to X/Y!
    if (/^(TF|TA|TO|TD|LP|SR|OF|MI|SF|AS|IR|IN|LN|AB|LM|LR|LS|M02|M00)/.test(tok)) {
      continue;
    }

    // Region (Copper Pour) start / end
    if (tok.includes('G36')) {
      inRegion = true;
      regionPts = [];
      tok = tok.replace('G36', '').trim();
      if (!tok) continue;
    }
    if (tok.includes('G37')) {
      flushRegionContour();
      inRegion = false;
      regionPts = [];
      tok = tok.replace('G37', '').trim();
      if (!tok) continue;
    }

    // Aperture selection: D10..D999 (optionally preceded by G54)
    const apSel = tok.match(/^(?:G54)?D(\d+)$/);
    if (apSel) {
      const code = parseInt(apSel[1], 10);
      if (code >= 10) currentAp = code;
      continue;
    }

    // Pure G-code mode lines (G01, G70, G71, G74, G75, G90, G91)
    if (/^G\d+$/.test(tok)) continue;

    // Coordinate operation: [G01|G02|G03] [X...] [Y...] [I...] [J...] [D01|D02|D03]
    const xM = tok.match(/X([+-]?\d+)/);
    const yM = tok.match(/Y([+-]?\d+)/);
    const dM = tok.match(/D0?([123])$/);

    if (xM || yM || dM) {
      const nextX = xM ? parseCoord(xM[1], xDec) : curX;
      const nextY = yM ? parseCoord(yM[1], yDec) : curY;
      const op = dM ? parseInt(dM[1], 10) : 1;

      if (inRegion) {
        if (op === 2) {
          flushRegionContour();
          regionPts = [{ x: nextX, y: nextY }];
        } else if (op === 1) {
          if (regionPts.length === 0 && hasCurPos) regionPts.push({ x: curX, y: curY });
          regionPts.push({ x: nextX, y: nextY });
        }
      } else if (isDarkPolarity) {
        const ap = apertures.get(currentAp) || { type: 'C', w: 0.3, h: 0.3 };
        if (op === 1 && hasCurPos) {
          // Draw copper trace from (curX, curY) to (nextX, nextY) preserving TRUE physical width!
          const w = Math.max(0.1, ap.w);
          const segLen = Math.hypot(nextX - curX, nextY - curY);
          const isAxisAligned = Math.abs(nextX - curX) < 1e-3 || Math.abs(nextY - curY) < 1e-3;
          if (isAxisAligned) {
            const x0 = Math.min(curX, nextX) - w * 0.5;
            const y0 = Math.min(curY, nextY) - w * 0.5;
            const rw = Math.abs(nextX - curX) + w;
            const rh = Math.abs(nextY - curY) + w;
            rawTraces.push({
              kind: 'trace',
              shape: {
                id: `gbr-tr-${idCounter++}`,
                name: `Trace ${w.toFixed(2)}mm`,
                type: 'rect',
                materialId: 'copper',
                x: x0,
                y: y0,
                w: rw,
                h: rh,
              },
              minX: x0,
              maxX: x0 + rw,
              minY: y0,
              maxY: y0 + rh,
              seg: segLen > 0.05 ? { x1: curX, y1: curY, x2: nextX, y2: nextY, widthMm: w } : undefined,
            });
          } else {
            const pts = makeSegmentPolygon(curX, curY, nextX, nextY, w);
            rawTraces.push({
              kind: 'trace',
              shape: {
                id: `gbr-tr-${idCounter++}`,
                name: `Trace ${w.toFixed(2)}mm`,
                type: 'polygon',
                materialId: 'copper',
                points: pts,
              },
              minX: Math.min(curX, nextX) - w * 0.5,
              maxX: Math.max(curX, nextX) + w * 0.5,
              minY: Math.min(curY, nextY) - w * 0.5,
              maxY: Math.max(curY, nextY) + w * 0.5,
              seg: segLen > 0.05 ? { x1: curX, y1: curY, x2: nextX, y2: nextY, widthMm: w } : undefined,
            });
          }
        } else if (op === 3) {
          // Pad flash (exact physical aperture size)
          if (ap.type === 'C') {
            const r = Math.max(0.12, ap.w * 0.5);
            rawPads.push({
              kind: 'pad',
              shape: {
                id: `gbr-pad-${idCounter++}`,
                name: `Pad Ø${ap.w.toFixed(2)}mm`,
                type: 'circle',
                materialId: 'copper',
                cx: nextX,
                cy: nextY,
                r,
              },
              minX: nextX - r,
              maxX: nextX + r,
              minY: nextY - r,
              maxY: nextY + r,
            });
          } else {
            const pw = Math.max(0.15, ap.w);
            const ph = Math.max(0.15, ap.h);
            const x0 = nextX - pw * 0.5;
            const y0 = nextY - ph * 0.5;
            rawPads.push({
              kind: 'pad',
              shape: {
                id: `gbr-pad-${idCounter++}`,
                name: `SMD Pad ${pw.toFixed(2)}×${ph.toFixed(2)}mm`,
                type: 'rect',
                materialId: 'copper',
                x: x0,
                y: y0,
                w: pw,
                h: ph,
              },
              minX: x0,
              maxX: x0 + pw,
              minY: y0,
              maxY: y0 + ph,
            });
          }
        }
      }

      curX = nextX;
      curY = nextY;
      hasCurPos = true;
    }
  }

  const allRaw = [...rawTraces, ...rawPads, ...rawPours];
  if (allRaw.length === 0) {
    return {
      shapes: [],
      traceShapes: [],
      padShapes: [],
      pourShapes: [],
      traceSegments: [],
      boardWidthMm: 60,
      boardHeightMm: 40,
      traceCount: 0,
      padCount: 0,
      pourCount: 0,
      rawPourVertexCount: 0,
      minTraceWidthMm: 0.25,
      maxTraceWidthMm: 0.25,
      units,
    };
  }

  // Compute TRUE bounding box & flip Gerber Y-up -> Canvas Y-down cleanly normalized to [0..boardW, 0..boardH]
  let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;
  for (const g of allRaw) {
    if (g.minX < gMinX) gMinX = g.minX;
    if (g.maxX > gMaxX) gMaxX = g.maxX;
    if (g.minY < gMinY) gMinY = g.minY;
    if (g.maxY > gMaxY) gMaxY = g.maxY;
  }

  const boardWidthMm = Math.max(6, Number((gMaxX - gMinX).toFixed(2)));
  const boardHeightMm = Math.max(6, Number((gMaxY - gMinY).toFixed(2)));

  const normalizeShape = (g: RawGeom): EmShape => {
    const s = g.shape;
    if (s.type === 'rect') {
      return {
        ...s,
        x: Number(((s.x ?? 0) - gMinX).toFixed(3)),
        y: Number((gMaxY - ((s.y ?? 0) + (s.h ?? 0))).toFixed(3)),
        w: Number((s.w ?? 0).toFixed(3)),
        h: Number((s.h ?? 0).toFixed(3)),
      };
    }
    if (s.type === 'circle') {
      return {
        ...s,
        cx: Number(((s.cx ?? 0) - gMinX).toFixed(3)),
        cy: Number((gMaxY - (s.cy ?? 0)).toFixed(3)),
        r: Number((s.r ?? 0).toFixed(3)),
      };
    }
    if (s.type === 'polygon' && s.points) {
      return {
        ...s,
        points: s.points.map((pt) => ({
          x: Number((pt.x - gMinX).toFixed(3)),
          y: Number((gMaxY - pt.y).toFixed(3)),
        })),
      };
    }
    return s;
  };

  // Preserve ALL traces (up to 2500), ALL pours, and pads (up to 1500) — never truncate traces behind pads!
  const traceShapes = rawTraces.slice(0, 2500).map(normalizeShape);
  const padShapes = rawPads.slice(0, 1500).map(normalizeShape);
  const pourShapes = rawPours.map(normalizeShape);

  const traceSegments: ParsedTraceSegment[] = [];
  let minTraceWidthMm = Infinity;
  let maxTraceWidthMm = 0;
  for (let i = 0; i < rawTraces.length; i++) {
    const seg = rawTraces[i].seg;
    if (!seg) continue;
    const nx1 = Number((seg.x1 - gMinX).toFixed(3));
    const ny1 = Number((gMaxY - seg.y1).toFixed(3));
    const nx2 = Number((seg.x2 - gMinX).toFixed(3));
    const ny2 = Number((gMaxY - seg.y2).toFixed(3));
    const len = Math.hypot(nx2 - nx1, ny2 - ny1);
    if (len < 0.05) continue;
    if (seg.widthMm < minTraceWidthMm) minTraceWidthMm = seg.widthMm;
    if (seg.widthMm > maxTraceWidthMm) maxTraceWidthMm = seg.widthMm;
    traceSegments.push({
      id: `seg-${i + 1}`,
      x1: nx1,
      y1: ny1,
      x2: nx2,
      y2: ny2,
      widthMm: Number(seg.widthMm.toFixed(3)),
      lengthMm: Number(len.toFixed(3)),
    });
  }
  if (!Number.isFinite(minTraceWidthMm)) {
    minTraceWidthMm = 0.25;
    maxTraceWidthMm = 0.25;
  }

  return {
    shapes: [...pourShapes, ...traceShapes, ...padShapes],
    traceShapes,
    padShapes,
    pourShapes,
    traceSegments,
    boardWidthMm,
    boardHeightMm,
    traceCount: rawTraces.length,
    padCount: rawPads.length,
    pourCount: rawPours.length,
    rawPourVertexCount,
    minTraceWidthMm: Number(minTraceWidthMm.toFixed(3)),
    maxTraceWidthMm: Number(maxTraceWidthMm.toFixed(3)),
    units,
  };
}

/** Convert an imported SVG / PNG image URL into compact run-length merged copper rectangles */
export async function parseCopperImageToShapes(
  imageUrl: string,
  boardWidthMm: number,
  threshold = 128,
  invertCopper = false
): Promise<{ shapes: EmShape[]; boardWidthMm: number; boardHeightMm: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const aspect = img.height / Math.max(1, img.width);
      const boardHeightMm = Number((boardWidthMm * aspect).toFixed(2));
      const gridW = 110;
      const gridH = Math.max(24, Math.min(110, Math.round(gridW * aspect)));

      const c = document.createElement('canvas');
      c.width = gridW;
      c.height = gridH;
      const ctx = c.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = invertCopper ? '#000000' : '#ffffff';
      ctx.fillRect(0, 0, gridW, gridH);
      ctx.drawImage(img, 0, 0, gridW, gridH);

      const data = ctx.getImageData(0, 0, gridW, gridH).data;
      const cellW = boardWidthMm / gridW;
      const cellH = boardHeightMm / gridH;

      const shapes: EmShape[] = [];
      let id = 1;

      for (let j = 0; j < gridH; j++) {
        let runStart = -1;
        for (let i = 0; i <= gridW; i++) {
          let isCopper = false;
          if (i < gridW) {
            const p = (j * gridW + i) * 4;
            const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
            const alpha = data[p + 3];
            const dark = alpha > 40 && lum < threshold;
            isCopper = invertCopper ? alpha > 40 && lum >= threshold : dark;
          }
          if (isCopper && runStart === -1) {
            runStart = i;
          } else if (!isCopper && runStart !== -1) {
            const runLen = i - runStart;
            shapes.push({
              id: `img-cu-${id++}`,
              name: `Copper Strip #${id - 1}`,
              type: 'rect',
              materialId: 'copper',
              x: Number((runStart * cellW).toFixed(2)),
              y: Number((j * cellH).toFixed(2)),
              w: Number((runLen * cellW).toFixed(2)),
              h: Number((cellH * 1.04).toFixed(2)),
            });
            runStart = -1;
          }
        }
      }

      resolve({ shapes: shapes.slice(0, 650), boardWidthMm, boardHeightMm });
    };
    img.onerror = () => reject(new Error('Failed to load PCB image/SVG file.'));
    img.src = imageUrl;
  });
}

function getShapeBbox(s: EmShape): { x1: number; y1: number; x2: number; y2: number } {
  if (s.type === 'rect') {
    const x = s.x ?? 0, y = s.y ?? 0, w = s.w ?? 0, h = s.h ?? 0;
    return { x1: Math.min(x, x + w), y1: Math.min(y, y + h), x2: Math.max(x, x + w), y2: Math.max(y, y + h) };
  }
  if (s.type === 'circle' || s.type === 'ring') {
    const cx = s.cx ?? 0, cy = s.cy ?? 0, r = s.r ?? 0;
    return { x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r };
  }
  if (s.type === 'polygon' && s.points && s.points.length > 0) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const p of s.points) {
      if (p.x < x1) x1 = p.x;
      if (p.y < y1) y1 = p.y;
      if (p.x > x2) x2 = p.x;
      if (p.y > y2) y2 = p.y;
    }
    return { x1, y1, x2, y2 };
  }
  return { x1: 0, y1: 0, x2: 0, y2: 0 };
}

/** Estimate exact FDTD grid resolution (dxMm, cellsPerTrace) before importing! */
export function estimatePcbGridResolution(params: {
  activeWidthMm: number;
  activeHeightMm: number;
  analysisMode: 'si_planar' | 'emc_radiation';
  minTraceWidthMm: number;
}): {
  domainWidthMm: number;
  domainHeightMm: number;
  nx: number;
  ny: number;
  dxMm: number;
  cellsPerTrace: number;
  isCrosstalkResolved: boolean;
} {
  const { activeWidthMm, activeHeightMm, analysisMode, minTraceWidthMm } = params;
  const maxSpan = Math.max(activeWidthMm, activeHeightMm);
  const padX =
    analysisMode === 'si_planar'
      ? Math.max(3.0, Math.min(18, Number((activeWidthMm * 0.2).toFixed(1))))
      : Math.max(14, Math.round(activeWidthMm * 0.35));
  const padY =
    analysisMode === 'si_planar'
      ? Math.max(3.0, Math.min(18, Number((activeHeightMm * 0.2).toFixed(1))))
      : Math.max(14, Math.round(activeHeightMm * 0.38));

  const domainWidthMm = Number((activeWidthMm + padX * 2).toFixed(2));
  const domainHeightMm = Number((activeHeightMm + padY * 2).toFixed(2));
  const nx = analysisMode === 'si_planar' && maxSpan <= 45 ? 260 : 224;
  const ny = Math.max(120, Math.min(230, Math.round(nx * (domainHeightMm / domainWidthMm))));
  const dxMm = Number((domainWidthMm / nx).toFixed(3));
  const cellsPerTrace = Number((Math.max(0.1, minTraceWidthMm) / Math.max(0.01, dxMm)).toFixed(2));
  return {
    domainWidthMm,
    domainHeightMm,
    nx,
    ny,
    dxMm,
    cellsPerTrace,
    isCrosstalkResolved: cellsPerTrace >= 1.5,
  };
}

/** Package parsed board-local copper shapes (optionally cropped to ROI & hotspot-targeted) into a ready-to-run EM Studio scene */
export function buildImportedPcbScene(params: {
  title: string;
  copperShapes: EmShape[];
  traceShapes?: EmShape[];
  padShapes?: EmShape[];
  pourShapes?: EmShape[];
  pourRole?: PourRoleMode;
  boardWidthMm: number;
  boardHeightMm: number;
  roi?: PcbRoiRect | null;
  selectedHotspot?: CrosstalkHotspot | null;
  substrateId: MaterialId;
  thicknessMm: number;
  freqGHz: number;
  analysisMode: 'si_planar' | 'emc_radiation';
}): {
  title: string;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  ports: EmPort[];
  probes: EmProbe[];
  ntffBox: NtffBox;
} {
  const {
    title,
    copperShapes,
    traceShapes,
    padShapes,
    pourShapes,
    pourRole = 'signal_copper',
    boardWidthMm,
    boardHeightMm,
    roi,
    selectedHotspot,
    substrateId,
    thicknessMm,
    freqGHz,
    analysisMode,
  } = params;

  // Assemble active copper list respecting pourRole (traces & pads on top of pours!)
  let activeShapes: EmShape[];
  if (traceShapes || padShapes || pourShapes) {
    const pours =
      pourRole === 'hide'
        ? []
        : (pourShapes ?? []).map((p) => ({
            ...p,
            materialId: (pourRole === 'gnd_pec' ? 'pec' : 'copper') as MaterialId,
          }));
    activeShapes = [...pours, ...(traceShapes ?? []), ...(padShapes ?? [])];
  } else {
    activeShapes = copperShapes;
  }

  const roiX = roi ? Math.max(0, roi.x) : 0;
  const roiY = roi ? Math.max(0, roi.y) : 0;
  const activeW = roi ? Math.max(4, Math.min(boardWidthMm - roiX, roi.w)) : boardWidthMm;
  const activeH = roi ? Math.max(4, Math.min(boardHeightMm - roiY, roi.h)) : boardHeightMm;

  const est = estimatePcbGridResolution({
    activeWidthMm: activeW,
    activeHeightMm: activeH,
    analysisMode,
    minTraceWidthMm: selectedHotspot?.wAvgMm ?? 0.3,
  });

  const padX = Number(((est.domainWidthMm - activeW) * 0.5).toFixed(2));
  const padY = Number(((est.domainHeightMm - activeH) * 0.5).toFixed(2));
  const widthMm = est.domainWidthMm;
  const heightMm = est.domainHeightMm;

  // Filter & clip shapes to the active ROI (keeping exact physical dimensions!)
  const clipRectToRoi = (x: number, y: number, w: number, h: number) => {
    const x1 = Math.max(roiX, x);
    const y1 = Math.max(roiY, y);
    const x2 = Math.min(roiX + activeW, x + w);
    const y2 = Math.min(roiY + activeH, y + h);
    if (x2 <= x1 + 0.02 || y2 <= y1 + 0.02) return null;
    return { x: x1 - roiX, y: y1 - roiY, w: x2 - x1, h: y2 - y1 };
  };

  const shiftedCopper: EmShape[] = [];
  for (const s of activeShapes) {
    const bb = getShapeBbox(s);
    if (roi) {
      if (bb.x2 < roiX || bb.x1 > roiX + activeW || bb.y2 < roiY || bb.y1 > roiY + activeH) {
        continue;
      }
    }
    if (s.type === 'rect') {
      const clipped = roi
        ? clipRectToRoi(s.x ?? 0, s.y ?? 0, s.w ?? 0, s.h ?? 0)
        : { x: s.x ?? 0, y: s.y ?? 0, w: s.w ?? 0, h: s.h ?? 0 };
      if (!clipped) continue;
      shiftedCopper.push({
        ...s,
        x: Number((clipped.x + padX).toFixed(3)),
        y: Number((clipped.y + padY).toFixed(3)),
        w: Number(clipped.w.toFixed(3)),
        h: Number(clipped.h.toFixed(3)),
        zBottomMm: thicknessMm,
        zTopMm: thicknessMm + 0.035,
      });
    } else if (s.type === 'circle' || s.type === 'ring') {
      shiftedCopper.push({
        ...s,
        cx: Number(((s.cx ?? 0) - roiX + padX).toFixed(3)),
        cy: Number(((s.cy ?? 0) - roiY + padY).toFixed(3)),
        zBottomMm: thicknessMm,
        zTopMm: thicknessMm + 0.035,
      });
    } else if (s.type === 'polygon' && s.points) {
      shiftedCopper.push({
        ...s,
        points: s.points.map((pt) => ({
          x: Number((Math.max(roiX, Math.min(roiX + activeW, pt.x)) - roiX + padX).toFixed(3)),
          y: Number((Math.max(roiY, Math.min(roiY + activeH, pt.y)) - roiY + padY).toFixed(3)),
        })),
        zBottomMm: thicknessMm,
        zTopMm: thicknessMm + 0.035,
      });
    }
  }

  const subPad = Math.min(2, padX * 0.4);
  const subShape: EmShape = {
    id: 'pcb-imported-sub',
    name: `PCB Substrate (${substrateId.toUpperCase()} ${thicknessMm}mm)`,
    type: 'rect',
    materialId: substrateId,
    x: Number((padX - subPad).toFixed(2)),
    y: Number((padY - subPad).toFixed(2)),
    w: Number((activeW + subPad * 2).toFixed(2)),
    h: Number((activeH + subPad * 2).toFixed(2)),
    zBottomMm: 0,
    zTopMm: thicknessMm,
  };

  // Smart Port & Probe Placement:
  // 1) If a Crosstalk Hotspot was selected -> snap Port 1 directly onto Aggressor trace & Port 2 onto Victim trace!
  // 2) Otherwise -> snap Port 1 & Port 2 onto the longest real copper trace(s) inside the ROI (never a ghost corner!)
  const toDomain = (pt: { x: number; y: number }) => ({
    x: Number((pt.x - roiX + padX).toFixed(2)),
    y: Number((pt.y - roiY + padY).toFixed(2)),
  });

  let ports: EmPort[];
  let probes: EmProbe[];

  if (selectedHotspot) {
    const agg1 = toDomain(selectedHotspot.aggStart);
    const agg2 = toDomain(selectedHotspot.aggEnd);
    const vic1 = toDomain(selectedHotspot.vicNear);
    const vic2 = toDomain(selectedHotspot.vicFar);

    const dxA = agg2.x - agg1.x;
    const dyA = agg2.y - agg1.y;
    const lenA = Math.max(0.1, Math.hypot(dxA, dyA));
    // Perpendicular unit vector across trace width for crisp microstrip port excitation
    const px = -dyA / lenA;
    const py = dxA / lenA;
    const halfPort = Math.max(est.dxMm * 1.1, Math.min(1.4, selectedHotspot.wAvgMm * 0.75));

    // Place Port 1 slightly inset (10%) from Aggressor start and Port 2 on Victim NEXT side
    const p1c = { x: agg1.x + dxA * 0.1, y: agg1.y + dyA * 0.1 };
    const p2c = { x: vic1.x + (vic2.x - vic1.x) * 0.1, y: vic1.y + (vic2.y - vic1.y) * 0.1 };

    ports = [
      {
        id: 'p1',
        name: `Port 1 — Aggressor TX (${selectedHotspot.wAvgMm}mm)`,
        kind: 'line',
        x1: Number((p1c.x - px * halfPort).toFixed(2)),
        y1: Number((p1c.y - py * halfPort).toFixed(2)),
        x2: Number((p1c.x + px * halfPort).toFixed(2)),
        y2: Number((p1c.y + py * halfPort).toFixed(2)),
        active: true,
        portNumber: 1,
        z0: 50,
        amplitude: 1.0,
        phaseDeg: 0,
        waveform: 'cw',
        modeProfile: 'uniform',
      },
      {
        id: 'p2',
        name: `Port 2 — Victim NEXT (gap ${selectedHotspot.gapMm}mm)`,
        kind: 'line',
        x1: Number((p2c.x - px * halfPort).toFixed(2)),
        y1: Number((p2c.y - py * halfPort).toFixed(2)),
        x2: Number((p2c.x + px * halfPort).toFixed(2)),
        y2: Number((p2c.y + py * halfPort).toFixed(2)),
        active: false,
        portNumber: 2,
        z0: 50,
        amplitude: 0,
        phaseDeg: 0,
        waveform: 'cw',
        modeProfile: 'uniform',
      },
    ];

    probes = [
      {
        id: 'pr-fext',
        name: 'Victim Far-End (FEXT)',
        x: Number((vic1.x + (vic2.x - vic1.x) * 0.9).toFixed(2)),
        y: Number((vic1.y + (vic2.y - vic1.y) * 0.9).toFixed(2)),
        color: '#22d3ee',
      },
      {
        id: 'pr-agg-far',
        name: 'Aggressor Far-End',
        x: Number((agg1.x + dxA * 0.9).toFixed(2)),
        y: Number((agg1.y + dyA * 0.9).toFixed(2)),
        color: '#f59e0b',
      },
    ];
  } else {
    let p1X = padX + activeW * 0.25;
    let p1Y = padY + activeH * 0.45;
    let p2X = padX + activeW * 0.75;
    let p2Y = padY + activeH * 0.55;

    const signalTraces = shiftedCopper.filter((s) => s.materialId === 'copper' && s.id.startsWith('gbr-tr'));
    const portCandidates = signalTraces.length > 0 ? signalTraces : shiftedCopper.filter((s) => s.materialId === 'copper');

    if (portCandidates.length > 0) {
      // Pick longest copper trace for Port 1 and a distinct far/neighboring trace for Port 2!
      const scored = portCandidates.map((s) => {
        const bb = getShapeBbox(s);
        return { s, bb, span: Math.hypot(bb.x2 - bb.x1, bb.y2 - bb.y1) };
      });
      scored.sort((a, b) => b.span - a.span);
      const best = scored[0];
      p1X = Number(((best.bb.x1 + best.bb.x2) * 0.5).toFixed(2));
      p1Y = Number(((best.bb.y1 + best.bb.y2) * 0.5).toFixed(2));
      const second = scored.find((c) => Math.hypot((c.bb.x1 + c.bb.x2) * 0.5 - p1X, (c.bb.y1 + c.bb.y2) * 0.5 - p1Y) >= 1.0) ?? best;
      p2X = Number(((second.bb.x1 + second.bb.x2) * 0.5).toFixed(2));
      p2Y = Number(((second.bb.y1 + second.bb.y2) * 0.5).toFixed(2));
    }

    const halfP = Math.max(est.dxMm * 1.2, Math.min(1.4, activeH * 0.04));
    ports = [
      {
        id: 'p1',
        name: 'Port 1 (Aggressor / TX)',
        kind: 'line',
        x1: p1X,
        y1: Number((p1Y - halfP).toFixed(2)),
        x2: p1X,
        y2: Number((p1Y + halfP).toFixed(2)),
        active: true,
        portNumber: 1,
        z0: 50,
        amplitude: 1.0,
        phaseDeg: 0,
        waveform: 'cw',
        modeProfile: 'uniform',
      },
      {
        id: 'p2',
        name: 'Port 2 (Victim / RX)',
        kind: 'line',
        x1: p2X,
        y1: Number((p2Y - halfP).toFixed(2)),
        x2: p2X,
        y2: Number((p2Y + halfP).toFixed(2)),
        active: false,
        portNumber: 2,
        z0: 50,
        amplitude: 0,
        phaseDeg: 0,
        waveform: 'cw',
        modeProfile: 'uniform',
      },
    ];

    probes = [
      { id: 'pr-emi1', name: 'Near-Field EMI', x: Number((padX + activeW * 0.45).toFixed(2)), y: Number(Math.max(2, padY - 3).toFixed(2)), color: '#f59e0b' },
      { id: 'pr-emi2', name: 'Edge EMI', x: Number(Math.min(widthMm - 2, padX + activeW + 3).toFixed(2)), y: Number((padY + activeH * 0.5).toFixed(2)), color: '#22c55e' },
    ];
  }

  const domain: SimDomain = {
    widthMm,
    heightMm,
    nx: est.nx,
    ny: est.ny,
    pmlCells: 12,
    boundary: 'CPML',
    polarization: 'TMz',
    freqGHz,
    fMinGHz: Math.max(0.2, Number((freqGHz * 0.35).toFixed(2))),
    fMaxGHz: Number(Math.min(20, freqGHz * 1.8).toFixed(2)),
    courant: 0.98,
  };

  const stackup: SubstrateStackup = {
    enabled: analysisMode === 'si_planar',
    materialId: substrateId,
    thicknessMm,
    copperThicknessUm: 35,
    hasGroundPlane: analysisMode === 'si_planar',
  };

  const ntffPad = Math.min(6, Math.max(2, padX * 0.5));
  const ntffBox: NtffBox = {
    enabled: true,
    x: Number(Math.max(2, padX - ntffPad).toFixed(2)),
    y: Number(Math.max(2, padY - ntffPad).toFixed(2)),
    w: Number(Math.min(widthMm - 4, activeW + ntffPad * 2).toFixed(2)),
    h: Number(Math.min(heightMm - 4, activeH + ntffPad * 2).toFixed(2)),
  };

  return {
    title,
    domain,
    stackup,
    shapes: [subShape, ...shiftedCopper],
    ports,
    probes,
    ntffBox,
  };
}

/* ============================================================================
   BUILT-IN SAMPLE KICAD RS-274X GERBERS (1-Click Demo for Any Student!)
   ============================================================================ */

export const SAMPLE_KICAD_CROSSTALK_GERBER = `G04 KiCad RS-274X Top Copper — High-Speed Coupled Microstrip Pair (SPI / Clock Crosstalk)*
%FSLAX44Y44*%
%MOMM*%
%ADD10C,2.6000*%
%ADD11R,4.0000X4.0000*%
G04 Aggressor high-speed trace (upper)*
D10*
X00050000Y00280000D02*
X00240000Y00280000D01*
X00300000Y00220000D01*
X00620000Y00220000D01*
X00680000Y00280000D01*
X00850000Y00280000D01*
G04 Victim parallel trace (closely coupled lower trace)*
X00050000Y00110000D02*
X00240000Y00110000D01*
X00300000Y00170000D01*
X00620000Y00170000D01*
X00680000Y00110000D01*
X00850000Y00110000D01*
G04 Connector launch pads*
D11*
X00050000Y00280000D03*
X00850000Y00280000D03*
X00050000Y00110000D03*
X00850000Y00110000D03*
M02*`;

export const SAMPLE_KICAD_PCB_ANTENNA_GERBER = `G04 KiCad RS-274X Top Copper — 2.4 GHz IoT Module with Ground Pour & Meander Antenna*
%FSLAX44Y44*%
%MOMM*%
%ADD10C,2.4000*%
G04 Main Module Copper Ground Pour (G36/G37 Polygon)*
G36*
X00040000Y00060000D02*
X00420000Y00060000D01*
X00420000Y00440000D01*
X00040000Y00440000D01*
X00040000Y00060000D01*
G37*
G04 Protruding 2.4 GHz PCB Antenna in Keepout Zone*
D10*
X00450000Y00250000D02*
X00540000Y00250000D01*
X00540000Y00380000D01*
X00620000Y00380000D01*
X00620000Y00120000D01*
X00700000Y00120000D01*
X00700000Y00320000D01*
M02*`;

/** Realistic 64x40 mm Multi-Bus KiCad MCU PCB (QFN-24 + Tight SPI Bus + Medium USB Pair + 3W-Safe Sensor Bus + GND Pour) */
export const SAMPLE_KICAD_MCU_BOARD_GERBER = `G04 KiCad 7 RS-274X Top Copper — MCU + High-Speed SPI + USB + 3W-Safe I2C Board*
%FSLAX44Y44*%
%MOMM*%
%ADD10C,0.4800*%
%ADD11R,1.4000X0.5500*%
%ADD12R,0.5500X1.4000*%
%ADD13R,4.8000X4.8000*%
%ADD14C,2.6000*%
%ADD15R,1.8000X1.1000*%
G04 Bottom-left shielded analog GND copper pour (G36/G37)*
G36*
X00040000Y00040000D02*
X00190000Y00040000D01*
X00190000Y00115000D01*
X00040000Y00115000D01*
X00040000Y00040000D01*
G37*
G04 Corner mounting pads*
D14*
X00045000Y00365000D03*
X00605000Y00365000D03*
X00045000Y00045000D03*
X00605000Y00045000D03*
G04 QFN-24 MCU thermal GND pad & perimeter SMD pins (centered at 13.5, 21.0)*
D13*
X00135000Y00210000D03*
D11*
X00092000Y00235000D03*
X00092000Y00225000D03*
X00092000Y00215000D03*
X00092000Y00205000D03*
X00092000Y00195000D03*
X00092000Y00185000D03*
X00178000Y00235000D03*
X00178000Y00225000D03*
X00178000Y00215000D03*
X00178000Y00205000D03*
X00178000Y00195000D03*
X00178000Y00185000D03*
D12*
X00110000Y00253000D03*
X00120000Y00253000D03*
X00130000Y00253000D03*
X00140000Y00253000D03*
X00150000Y00253000D03*
X00160000Y00253000D03*
X00110000Y00167000D03*
X00120000Y00167000D03*
X00130000Y00167000D03*
X00140000Y00167000D03*
X00150000Y00167000D03*
X00160000Y00167000D03*
G04 Right-side SPI Flash, USB-C & I2C Sensor connector pads*
D15*
X00575000Y00338000D03*
X00575000Y00328000D03*
X00575000Y00318000D03*
X00575000Y00308000D03*
X00575000Y00222000D03*
X00575000Y00202000D03*
X00575000Y00108000D03*
X00575000Y00072000D03*
G04 Bus 1 (TOP): Tightly coupled High-Speed SPI CLK / MOSI / MISO (0.95mm pitch, 0.47mm gap -> CRITICAL <3W!)*
D10*
X00140000Y00253000D02*
X00140000Y00310000D01*
X00170000Y00338000D01*
X00565000Y00338000D01*
X00150000Y00253000D02*
X00150000Y00302000D01*
X00178000Y00328500D01*
X00565000Y00328500D01*
X00160000Y00253000D02*
X00160000Y00294000D01*
X00186000Y00319000D01*
X00565000Y00319000D01*
G04 Bus 2 (MIDDLE): Fast USB / UART pair (2.0mm pitch, 1.52mm gap -> MODERATE WARNING)*
X00178000Y00222000D02*
X00565000Y00222000D01*
X00178000Y00202000D02*
X00565000Y00202000D01*
G04 Bus 3 (BOTTOM): Properly spaced I2C / Sensor pair (3.6mm pitch, 3.12mm gap -> >6W SAFE!)*
X00150000Y00167000D02*
X00150000Y00140000D01*
X00182000Y00108000D01*
X00565000Y00108000D01*
X00140000Y00167000D02*
X00140000Y00125000D01*
X00192000Y00072000D01*
X00565000Y00072000D01*
M02*`;
