/* ============================================================================
   EEENHUB EM Studio v1.1 — Client-Side PCB Importer (RS-274X Gerber + SVG/PNG)
   - Zero-server RS-274X Gerber parser for KiCad, EasyEDA, Altium & Eagle
     (.gtl, .gbl, .gbr, .pho): supports %MO (MM/IN), %FSLA, %ADD (C/R/O),
     linear trace draws (D01), moves (D02), pad flashes (D03), and G36/G37 pours
   - Client-side SVG / PNG copper mask rasterizer -> compact merged copper shapes
   - Built-in realistic sample KiCad RS-274X Gerber strings for 1-click testing!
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

export interface ParsedGerberPreview {
  shapes: EmShape[];
  boardWidthMm: number;
  boardHeightMm: number;
  traceCount: number;
  padCount: number;
  pourCount: number;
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
  const hw = Math.max(0.25, width * 0.5);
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
  let inRegion = false;
  let regionPts: Point2D[] = [];

  interface RawGeom {
    kind: 'trace' | 'pad' | 'pour';
    shape: EmShape;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }

  const rawGeoms: RawGeom[] = [];
  let idCounter = 1;

  // Tokenize by * delimiter while preserving %...% extended commands
  const cleaned = gerberText.replace(/\r/g, '\n');
  const rawTokens = cleaned.split('*');

  const parseCoord = (numStr: string, dec: number) => {
    const val = parseInt(numStr, 10);
    if (Number.isNaN(val)) return 0;
    return (val / Math.pow(10, dec)) * unitScale;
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

    // Aperture Definition: ADD10C,0.500 or ADD11R,1.6X1.2 or ADD12O,2.0X1.0
    const addMatch = tok.match(/^ADD(\d+)([CRO]),([0-9.]+)(?:X([0-9.]+))?/);
    if (addMatch) {
      const dCode = parseInt(addMatch[1], 10);
      const apType = addMatch[2] as 'C' | 'R' | 'O';
      const p1 = parseFloat(addMatch[3]) * unitScale;
      const p2 = addMatch[4] ? parseFloat(addMatch[4]) * unitScale : p1;
      apertures.set(dCode, { type: apType, w: p1, h: p2 });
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
      if (regionPts.length >= 3) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const pt of regionPts) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
        rawGeoms.push({
          kind: 'pour',
          shape: {
            id: `gbr-pour-${idCounter++}`,
            name: `Copper Pour #${idCounter - 1}`,
            type: 'polygon',
            materialId: 'copper',
            points: [...regionPts],
          },
          minX,
          maxX,
          minY,
          maxY,
        });
      }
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

    // Coordinate operation: [G01] [X...] [Y...] [D01|D02|D03]
    const xM = tok.match(/X([+-]?\d+)/);
    const yM = tok.match(/Y([+-]?\d+)/);
    const dM = tok.match(/D0?([123])$/);

    if (xM || yM || dM) {
      const nextX = xM ? parseCoord(xM[1], xDec) : curX;
      const nextY = yM ? parseCoord(yM[1], yDec) : curY;
      const op = dM ? parseInt(dM[1], 10) : 1;

      if (inRegion) {
        if (op === 2) {
          // Start new contour inside region
          if (regionPts.length >= 3) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const pt of regionPts) {
              if (pt.x < minX) minX = pt.x;
              if (pt.x > maxX) maxX = pt.x;
              if (pt.y < minY) minY = pt.y;
              if (pt.y > maxY) maxY = pt.y;
            }
            rawGeoms.push({
              kind: 'pour',
              shape: {
                id: `gbr-pour-${idCounter++}`,
                name: `Copper Pour #${idCounter - 1}`,
                type: 'polygon',
                materialId: 'copper',
                points: [...regionPts],
              },
              minX,
              maxX,
              minY,
              maxY,
            });
          }
          regionPts = [{ x: nextX, y: nextY }];
        } else if (op === 1) {
          if (regionPts.length === 0) regionPts.push({ x: curX, y: curY });
          regionPts.push({ x: nextX, y: nextY });
        }
      } else {
        const ap = apertures.get(currentAp) || { type: 'C', w: 0.8, h: 0.8 };
        if (op === 1) {
          // Draw copper trace from (curX, curY) to (nextX, nextY)
          const isAxisAligned = Math.abs(nextX - curX) < 1e-3 || Math.abs(nextY - curY) < 1e-3;
          const w = Math.max(0.35, ap.w);
          if (isAxisAligned) {
            const x0 = Math.min(curX, nextX) - w * 0.5;
            const y0 = Math.min(curY, nextY) - w * 0.5;
            const rw = Math.abs(nextX - curX) + w;
            const rh = Math.abs(nextY - curY) + w;
            rawGeoms.push({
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
            });
          } else {
            const pts = makeSegmentPolygon(curX, curY, nextX, nextY, w);
            rawGeoms.push({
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
            });
          }
        } else if (op === 3) {
          // Pad flash
          if (ap.type === 'C') {
            const r = Math.max(0.3, ap.w * 0.5);
            rawGeoms.push({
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
            const x0 = nextX - ap.w * 0.5;
            const y0 = nextY - ap.h * 0.5;
            rawGeoms.push({
              kind: 'pad',
              shape: {
                id: `gbr-pad-${idCounter++}`,
                name: `SMD Pad ${ap.w.toFixed(1)}×${ap.h.toFixed(1)}mm`,
                type: 'rect',
                materialId: 'copper',
                x: x0,
                y: y0,
                w: ap.w,
                h: ap.h,
              },
              minX: x0,
              maxX: x0 + ap.w,
              minY: y0,
              maxY: y0 + ap.h,
            });
          }
        }
      }

      curX = nextX;
      curY = nextY;
    }
  }

  if (rawGeoms.length === 0) {
    return {
      shapes: [],
      boardWidthMm: 60,
      boardHeightMm: 40,
      traceCount: 0,
      padCount: 0,
      pourCount: 0,
      units,
    };
  }

  // Compute bounding box & flip Gerber Y-up -> Canvas Y-down cleanly normalized to [0..boardW, 0..boardH]
  let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity;
  for (const g of rawGeoms) {
    if (g.minX < gMinX) gMinX = g.minX;
    if (g.maxX > gMaxX) gMaxX = g.maxX;
    if (g.minY < gMinY) gMinY = g.minY;
    if (g.maxY > gMaxY) gMaxY = g.maxY;
  }

  const boardWidthMm = Math.max(10, Number((gMaxX - gMinX).toFixed(2)));
  const boardHeightMm = Math.max(10, Number((gMaxY - gMinY).toFixed(2)));

  let traceCount = 0, padCount = 0, pourCount = 0;
  // Cap vector shapes cleanly to 450 for silky canvas performance
  const shapes: EmShape[] = rawGeoms.slice(0, 450).map((g) => {
    if (g.kind === 'trace') traceCount++;
    else if (g.kind === 'pad') padCount++;
    else pourCount++;

    const s = g.shape;
    if (s.type === 'rect') {
      return {
        ...s,
        x: Number(((s.x ?? 0) - gMinX).toFixed(2)),
        y: Number((gMaxY - ((s.y ?? 0) + (s.h ?? 0))).toFixed(2)),
        w: Number((s.w ?? 0).toFixed(2)),
        h: Number((s.h ?? 0).toFixed(2)),
      };
    }
    if (s.type === 'circle') {
      return {
        ...s,
        cx: Number(((s.cx ?? 0) - gMinX).toFixed(2)),
        cy: Number((gMaxY - (s.cy ?? 0)).toFixed(2)),
        r: Number((s.r ?? 0).toFixed(2)),
      };
    }
    if (s.type === 'polygon' && s.points) {
      return {
        ...s,
        points: s.points.map((pt) => ({
          x: Number((pt.x - gMinX).toFixed(2)),
          y: Number((gMaxY - pt.y).toFixed(2)),
        })),
      };
    }
    return s;
  });

  return {
    shapes,
    boardWidthMm,
    boardHeightMm,
    traceCount,
    padCount,
    pourCount,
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

      // Row-wise run-length encoding of copper pixels -> crisp compact rectangles!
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

/** Package parsed board-local copper shapes into a complete ready-to-run EM Studio scene */
export function buildImportedPcbScene(params: {
  title: string;
  copperShapes: EmShape[];
  boardWidthMm: number;
  boardHeightMm: number;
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
  const { title, copperShapes, boardWidthMm, boardHeightMm, substrateId, thicknessMm, freqGHz, analysisMode } = params;
  const padX = Math.max(16, Math.round(boardWidthMm * 0.35));
  const padY = Math.max(16, Math.round(boardHeightMm * 0.38));
  const widthMm = Math.round(boardWidthMm + padX * 2);
  const heightMm = Math.round(boardHeightMm + padY * 2);

  // Shift all imported copper shapes into centered domain coordinates
  const shiftedCopper: EmShape[] = copperShapes.map((s) => {
    if (s.type === 'rect') {
      return {
        ...s,
        x: Number(((s.x ?? 0) + padX).toFixed(2)),
        y: Number(((s.y ?? 0) + padY).toFixed(2)),
        zBottomMm: thicknessMm,
        zTopMm: thicknessMm + 0.035,
      };
    }
    if (s.type === 'circle' || s.type === 'ring') {
      return {
        ...s,
        cx: Number(((s.cx ?? 0) + padX).toFixed(2)),
        cy: Number(((s.cy ?? 0) + padY).toFixed(2)),
        zBottomMm: thicknessMm,
        zTopMm: thicknessMm + 0.035,
      };
    }
    if (s.type === 'polygon' && s.points) {
      return {
        ...s,
        points: s.points.map((pt) => ({
          x: Number((pt.x + padX).toFixed(2)),
          y: Number((pt.y + padY).toFixed(2)),
        })),
        zBottomMm: thicknessMm,
        zTopMm: thicknessMm + 0.035,
      };
    }
    return s;
  });

  const subShape: EmShape = {
    id: 'pcb-imported-sub',
    name: `PCB Substrate (${substrateId.toUpperCase()} ${thicknessMm}mm)`,
    type: 'rect',
    materialId: substrateId,
    x: padX - 2,
    y: padY - 2,
    w: boardWidthMm + 4,
    h: boardHeightMm + 4,
    zBottomMm: 0,
    zTopMm: thicknessMm,
  };

  // Auto-place Port 1 on leftmost copper trace & Port 2 on rightmost trace (user can move or add more!)
  let p1X = padX + 2;
  let p1Y = padY + boardHeightMm * 0.35;
  let p2X = padX + boardWidthMm - 2;
  let p2Y = padY + boardHeightMm * 0.65;

  if (shiftedCopper.length > 0) {
    let leftMost = shiftedCopper[0];
    let rightMost = shiftedCopper[0];
    const getX = (s: EmShape) => (s.type === 'rect' ? s.x ?? 0 : s.type === 'circle' ? s.cx ?? 0 : s.points?.[0]?.x ?? 0);
    const getY = (s: EmShape) =>
      s.type === 'rect' ? (s.y ?? 0) + (s.h ?? 0) * 0.5 : s.type === 'circle' ? s.cy ?? 0 : s.points?.[0]?.y ?? 0;

    for (const s of shiftedCopper) {
      if (getX(s) < getX(leftMost)) leftMost = s;
      if (getX(s) > getX(rightMost)) rightMost = s;
    }
    p1X = getX(leftMost) + 1.5;
    p1Y = getY(leftMost);
    p2X = getX(rightMost) + (rightMost.w ? rightMost.w * 0.85 : 0);
    p2Y = getY(rightMost);
  }

  const ports: EmPort[] = [
    {
      id: 'p1',
      name: 'Port 1 (Aggressor / TX)',
      kind: 'line',
      x1: p1X,
      y1: p1Y - 1.4,
      x2: p1X,
      y2: p1Y + 1.4,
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
      y1: p2Y - 1.4,
      x2: p2X,
      y2: p2Y + 1.4,
      active: false,
      portNumber: 2,
      z0: 50,
      amplitude: 0,
      phaseDeg: 0,
      waveform: 'cw',
      modeProfile: 'uniform',
    },
  ];

  const probes: EmProbe[] = [
    { id: 'pr-emi1', name: 'Near-Field EMI', x: padX + boardWidthMm * 0.45, y: padY - 8, color: '#f59e0b' },
    { id: 'pr-emi2', name: 'Edge EMI', x: padX + boardWidthMm + 6, y: padY + boardHeightMm * 0.5, color: '#22c55e' },
  ];

  const domain: SimDomain = {
    widthMm,
    heightMm,
    nx: 224,
    ny: Math.max(120, Math.min(200, Math.round(224 * (heightMm / widthMm)))),
    pmlCells: 12,
    boundary: 'CPML',
    polarization: 'TMz',
    freqGHz,
    fMinGHz: Math.max(0.2, Number((freqGHz * 0.4).toFixed(2))),
    fMaxGHz: Number((freqGHz * 1.8).toFixed(2)),
    courant: 0.98,
  };

  const stackup: SubstrateStackup = {
    enabled: analysisMode === 'si_planar',
    materialId: substrateId,
    thicknessMm,
    copperThicknessUm: 35,
    hasGroundPlane: analysisMode === 'si_planar',
  };

  const ntffBox: NtffBox = {
    enabled: true,
    x: Math.max(8, padX - 8),
    y: Math.max(8, padY - 8),
    w: Math.min(widthMm - 16, boardWidthMm + 16),
    h: Math.min(heightMm - 16, boardHeightMm + 16),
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
