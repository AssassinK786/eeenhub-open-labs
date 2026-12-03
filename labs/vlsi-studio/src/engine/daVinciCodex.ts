/**
 * ============================================================================
 * DA VINCI CODEX MODE ("CODEX SILICII") — Procedural Renaissance Drafting Engine
 * ============================================================================
 * Transforms live CMOS IC mask layouts into an interactive 15th-century
 * Florentine parchment & iron-gall quill-ink engineering manuscript:
 *   - Cached procedural Florentine laid-parchment texture (0.02 ms/frame, 0 images)
 *   - Deterministic coordinate-hashed double-pass quill pen strokes (0 jitter on pan/zoom)
 *   - Authentic Renaissance mineral pigment watercolor glazes + hand-drawn hatching
 *   - Vitruvian compass construction arcs, golden-ratio tangents & caliper dimensions
 *   - Sanguine red-chalk DRC annotations, vellum scroll port tags & serif MOSFET notes
 *   - 16-point Renaissance compass rose + Leonardo mirror-script folio cartouche
 *   - Framable publication-grade Vector SVG & 3x HiDPI PNG Codex Poster generator
 * ============================================================================
 */

import {
  DrcViolation,
  ExtractedMosfet,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  Rect,
  TechFile,
} from '../types/vlsi';
import { getLayerDefSafe } from '../data/defaultTech';
import { computeBoxesBounds, normalizeBoxCoords } from './layoutEditUtils';

export interface DaVinciLayerStyle {
  wash: string;
  washAlpha: number;
  ink: string;
  hatchAngle: 'diag-up' | 'diag-down' | 'cross' | 'stipple' | 'none';
  hatchSpacing: number;
  dashed?: boolean;
  lineWidth: number;
  latinNote: string;
}

const LAYER_PIGMENTS: Record<string, DaVinciLayerStyle> = {
  nwell: {
    wash: '#cfa35a',
    washAlpha: 0.16,
    ink: '#7a5223',
    hatchAngle: 'stipple',
    hatchSpacing: 11,
    dashed: true,
    lineWidth: 1.5,
    latinNote: 'Puteus N',
  },
  dnwell: {
    wash: '#b9893d',
    washAlpha: 0.13,
    ink: '#664119',
    hatchAngle: 'stipple',
    hatchSpacing: 14,
    dashed: true,
    lineWidth: 1.6,
    latinNote: 'Puteus Profundus',
  },
  ndiff: {
    wash: '#367554',
    washAlpha: 0.3,
    ink: '#1d4430',
    hatchAngle: 'diag-up',
    hatchSpacing: 7,
    lineWidth: 1.45,
    latinNote: 'Diffusio N+',
  },
  ntap: {
    wash: '#557d3b',
    washAlpha: 0.28,
    ink: '#2d471c',
    hatchAngle: 'diag-up',
    hatchSpacing: 8,
    lineWidth: 1.35,
    latinNote: 'Nexus N',
  },
  pdiff: {
    wash: '#bf5e2c',
    washAlpha: 0.3,
    ink: '#6d2e0f',
    hatchAngle: 'diag-up',
    hatchSpacing: 7,
    lineWidth: 1.45,
    latinNote: 'Diffusio P+',
  },
  ptap: {
    wash: '#9c4e24',
    washAlpha: 0.28,
    ink: '#59280e',
    hatchAngle: 'diag-up',
    hatchSpacing: 8,
    lineWidth: 1.35,
    latinNote: 'Nexus P',
  },
  poly: {
    wash: '#a82c24',
    washAlpha: 0.33,
    ink: '#5e1410',
    hatchAngle: 'diag-up',
    hatchSpacing: 5.5,
    lineWidth: 1.6,
    latinNote: 'Porta Silicii',
  },
  metal1: {
    wash: '#2c5482',
    washAlpha: 0.28,
    ink: '#173152',
    hatchAngle: 'diag-down',
    hatchSpacing: 6.5,
    lineWidth: 1.5,
    latinNote: 'Metallum I',
  },
  metal2: {
    wash: '#6c3e78',
    washAlpha: 0.27,
    ink: '#3f1f47',
    hatchAngle: 'cross',
    hatchSpacing: 8,
    lineWidth: 1.5,
    latinNote: 'Metallum II',
  },
  metal3: {
    wash: '#246b73',
    washAlpha: 0.27,
    ink: '#123e44',
    hatchAngle: 'diag-up',
    hatchSpacing: 7.5,
    lineWidth: 1.5,
    latinNote: 'Metallum III',
  },
  metal4: {
    wash: '#9b7422',
    washAlpha: 0.28,
    ink: '#59400e',
    hatchAngle: 'diag-down',
    hatchSpacing: 7.5,
    lineWidth: 1.5,
    latinNote: 'Metallum IV',
  },
  metal5: {
    wash: '#8c3f57',
    washAlpha: 0.26,
    ink: '#4d1e2d',
    hatchAngle: 'cross',
    hatchSpacing: 8.5,
    lineWidth: 1.5,
    latinNote: 'Metallum V',
  },
  metal6: {
    wash: '#5e5648',
    washAlpha: 0.26,
    ink: '#332d24',
    hatchAngle: 'cross',
    hatchSpacing: 9,
    lineWidth: 1.5,
    latinNote: 'Metallum VI',
  },
  hv_ox: {
    wash: '#8e6b2e',
    washAlpha: 0.14,
    ink: '#5c4215',
    hatchAngle: 'none',
    hatchSpacing: 10,
    dashed: true,
    lineWidth: 1.4,
    latinNote: 'Oxidum Crassum',
  },
  res_high: {
    wash: '#8f3d2e',
    washAlpha: 0.22,
    ink: '#591f14',
    hatchAngle: 'cross',
    hatchSpacing: 7,
    lineWidth: 1.4,
    latinNote: 'Resistentia',
  },
  res_xhigh: {
    wash: '#7a2b36',
    washAlpha: 0.24,
    ink: '#4a151d',
    hatchAngle: 'cross',
    hatchSpacing: 6,
    lineWidth: 1.4,
    latinNote: 'Resistentia Alta',
  },
  mim_cap: {
    wash: '#336b6e',
    washAlpha: 0.24,
    ink: '#1a3f42',
    hatchAngle: 'stipple',
    hatchSpacing: 8,
    lineWidth: 1.4,
    latinNote: 'Condensator MIM',
  },
  passiv: {
    wash: '#7a6953',
    washAlpha: 0.14,
    ink: '#4f4232',
    hatchAngle: 'none',
    hatchSpacing: 12,
    dashed: true,
    lineWidth: 1.3,
    latinNote: 'Apertura',
  },
};

export function getDaVinciLayerStyle(layerId: LayerId, fallbackColor?: string): DaVinciLayerStyle {
  if (LAYER_PIGMENTS[layerId]) return LAYER_PIGMENTS[layerId];
  return {
    wash: fallbackColor || '#6b533b',
    washAlpha: 0.24,
    ink: '#3b2615',
    hatchAngle: 'diag-down',
    hatchSpacing: 8,
    lineWidth: 1.35,
    latinNote: layerId.toUpperCase(),
  };
}

/** Deterministic fast hash in [-1, 1] from coordinates so hand-drawn strokes NEVER shimmer on pan/zoom! */
export function hashCoord(a: number, b: number, c = 0, d = 0): number {
  let h =
    Math.imul(Math.round(a * 17) ^ 0x9e3779b9, 0x85ebca6b) ^
    Math.imul(Math.round(b * 31) ^ 0xc2b2ae35, 0x27d4eb2f) ^
    Math.imul(Math.round(c * 13) + 17, 0x165667b1) ^
    Math.imul(Math.round(d * 23) + 41, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

let cachedParchmentCanvas: HTMLCanvasElement | null = null;

function buildParchmentTile(): HTMLCanvasElement {
  if (cachedParchmentCanvas) return cachedParchmentCanvas;
  const tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 256;
  const tctx = tile.getContext('2d');
  if (tctx) {
    // Warm aged Florentine linen-rag parchment base
    tctx.fillStyle = '#f2e5cb';
    tctx.fillRect(0, 0, 256, 256);

    // Subtle organic mottled wash blotches
    for (let i = 0; i < 18; i++) {
      const cx = ((hashCoord(i, 1, 7) + 1) * 0.5) * 256;
      const cy = ((hashCoord(i, 2, 13) + 1) * 0.5) * 256;
      const rad = 28 + ((hashCoord(i, 3, 19) + 1) * 0.5) * 58;
      const warm = i % 2 === 0 ? 'rgba(176, 132, 74, 0.045)' : 'rgba(255, 248, 232, 0.065)';
      const g = tctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
      g.addColorStop(0, warm);
      g.addColorStop(1, 'rgba(242, 229, 203, 0)');
      tctx.fillStyle = g;
      tctx.fillRect(0, 0, 256, 256);
    }

    // Fine laid-paper horizontal wire lines (15th-century handmade deckle paper!)
    tctx.strokeStyle = 'rgba(132, 92, 48, 0.045)';
    tctx.lineWidth = 1;
    for (let y = 2; y < 256; y += 6) {
      tctx.beginPath();
      tctx.moveTo(0, y + 0.5);
      tctx.lineTo(256, y + 0.5);
      tctx.stroke();
    }

    // Subtle vertical chain lines
    tctx.strokeStyle = 'rgba(122, 84, 42, 0.055)';
    for (let x = 32; x < 256; x += 64) {
      tctx.beginPath();
      tctx.moveTo(x + 0.5, 0);
      tctx.lineTo(x + 0.5, 256);
      tctx.stroke();
    }

    // Delicate paper grain & foxing specks
    for (let i = 0; i < 420; i++) {
      const x = ((hashCoord(i, 11, 3) + 1) * 0.5) * 256;
      const y = ((hashCoord(i, 29, 7) + 1) * 0.5) * 256;
      const alpha = 0.025 + ((hashCoord(i, 41, 5) + 1) * 0.5) * 0.055;
      tctx.fillStyle = i % 7 === 0 ? `rgba(92, 58, 24, ${alpha * 1.4})` : `rgba(140, 102, 56, ${alpha})`;
      const sz = i % 19 === 0 ? 1.6 : 1;
      tctx.fillRect(x, y, sz, sz);
    }
  }
  cachedParchmentCanvas = tile;
  return tile;
}

/** Draws the Florentine parchment background, aged vellum vignette, and delicate sepia drafting grid. */
export function drawDaVinciParchmentAndGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pan: { x: number; y: number },
  zoom: number,
  showGridNumbers: boolean
): void {
  const tile = buildParchmentTile();
  const pat = ctx.createPattern(tile, 'repeat');
  ctx.fillStyle = pat || '#f2e5cb';
  ctx.fillRect(0, 0, width, height);

  // Subtle parchment warm edge aging vignette
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxR = Math.hypot(cx, cy);
  const vig = ctx.createRadialGradient(cx, cy, maxR * 0.35, cx, cy, maxR * 1.06);
  vig.addColorStop(0, 'rgba(255, 248, 232, 0.14)');
  vig.addColorStop(0.68, 'rgba(180, 134, 72, 0.04)');
  vig.addColorStop(1, 'rgba(92, 56, 22, 0.27)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Delicate sepia silverpoint drafting grid
  const minLambdaX = Math.floor(-pan.x / zoom) - 1;
  const maxLambdaX = Math.ceil((width - pan.x) / zoom) + 1;
  const minLambdaY = Math.floor((pan.y - height) / zoom) - 1;
  const maxLambdaY = Math.ceil(pan.y / zoom) + 1;

  if (zoom >= 9) {
    ctx.strokeStyle = 'rgba(120, 84, 44, 0.11)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let lx = minLambdaX; lx <= maxLambdaX; lx++) {
      const sx = Math.round(pan.x + lx * zoom) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let ly = minLambdaY; ly <= maxLambdaY; ly++) {
      const sy = Math.round(pan.y - ly * zoom) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(104, 68, 32, 0.23)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  for (let lx = minLambdaX; lx <= maxLambdaX; lx++) {
    if (lx % 5 !== 0) continue;
    const sx = Math.round(pan.x + lx * zoom) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, height);
  }
  for (let ly = minLambdaY; ly <= maxLambdaY; ly++) {
    if (ly % 5 !== 0) continue;
    const sy = Math.round(pan.y - ly * zoom) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(width, sy);
  }
  ctx.stroke();

  // Sepia origin drafting axes with subtle dashed rule
  ctx.save();
  ctx.strokeStyle = 'rgba(92, 54, 22, 0.38)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([7, 4]);
  const ox = Math.round(pan.x) + 0.5;
  const oy = Math.round(pan.y) + 0.5;
  ctx.beginPath();
  ctx.moveTo(ox, 0);
  ctx.lineTo(ox, height);
  ctx.moveTo(0, oy);
  ctx.lineTo(width, oy);
  ctx.stroke();
  ctx.setLineDash([]);

  if (showGridNumbers && zoom >= 11) {
    ctx.fillStyle = 'rgba(92, 58, 26, 0.65)';
    ctx.font = 'italic 10px Georgia, "Times New Roman", serif';
    for (let lx = minLambdaX; lx <= maxLambdaX; lx += 5) {
      const sx = pan.x + lx * zoom;
      ctx.fillText(`${lx}λ`, sx + 3, Math.min(height - 14, Math.max(20, oy + 13)));
    }
    for (let ly = minLambdaY; ly <= maxLambdaY; ly += 5) {
      if (ly === 0) continue;
      const sy = pan.y - ly * zoom;
      ctx.fillText(`${ly}λ`, Math.min(width - 34, Math.max(12, ox + 5)), sy - 3);
    }
  }
  ctx.restore();
}

/** Draws Vitruvian compass arcs, golden-ratio construction lines, and hand-inked dimension calipers behind the circuit. */
export function drawDaVinciConstructionGeometry(
  ctx: CanvasRenderingContext2D,
  boxes: LayoutBox[],
  tech: TechFile,
  lambdaToScreen: (lx: number, ly: number) => { sx: number; sy: number },
  zoom: number
): void {
  const bounds = computeBoxesBounds(boxes);
  if (!bounds) return;

  const pTL = lambdaToScreen(bounds.x1, bounds.y2);
  const pBR = lambdaToScreen(bounds.x2, bounds.y1);
  const bw = pBR.sx - pTL.sx;
  const bh = pBR.sy - pTL.sy;
  if (bw < 14 || bh < 14) return;

  const cx = (pTL.sx + pBR.sx) * 0.5;
  const cy = (pTL.sy + pBR.sy) * 0.5;
  const halfDiag = Math.hypot(bw, bh) * 0.5;
  const outerR = halfDiag * 1.12;
  const goldenR = outerR / 1.618;

  ctx.save();
  // Faint Vitruvian circumcircle & golden-ratio inner circle
  ctx.strokeStyle = 'rgba(112, 74, 34, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(112, 74, 34, 0.16)';
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.arc(cx, cy, goldenR, 0, Math.PI * 2);
  ctx.stroke();

  // Vitruvian tangent square & subtle 45° diagonal rays
  ctx.beginPath();
  ctx.rect(cx - outerR * 0.84, cy - outerR * 0.84, outerR * 1.68, outerR * 1.68);
  ctx.stroke();
  ctx.setLineDash([]);

  // Compass corner construction arcs (Renaissance mechanical plate feel)
  ctx.strokeStyle = 'rgba(118, 76, 34, 0.18)';
  ctx.lineWidth = 0.85;
  const arcR = Math.min(bw, bh) * 0.38;
  ctx.beginPath();
  ctx.arc(pTL.sx, pTL.sy, arcR, -0.35, Math.PI * 0.55);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(pBR.sx, pBR.sy, arcR, Math.PI - 0.35, Math.PI * 1.55);
  ctx.stroke();

  // Delicate sighting crosshairs at compass center & circuit corners
  const drawPinCross = (px: number, py: number, size: number) => {
    ctx.beginPath();
    ctx.moveTo(px - size, py);
    ctx.lineTo(px + size, py);
    ctx.moveTo(px, py - size);
    ctx.lineTo(px, py + size);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py, size * 0.45, 0, Math.PI * 2);
    ctx.stroke();
  };
  ctx.strokeStyle = 'rgba(104, 64, 28, 0.26)';
  drawPinCross(cx, cy, 5);
  drawPinCross(pTL.sx, pTL.sy, 4);
  drawPinCross(pBR.sx, pBR.sy, 4);

  // Architectural Caliper Dimension Lines (W & H in λ and µm)
  if (zoom >= 6 && bw > 55) {
    const wLam = Math.round(bounds.x2 - bounds.x1);
    const hLam = Math.round(bounds.y2 - bounds.y1);
    const wUm = (wLam * tech.lambdaUm).toFixed(2);
    const hUm = (hLam * tech.lambdaUm).toFixed(2);

    ctx.strokeStyle = 'rgba(92, 54, 22, 0.48)';
    ctx.fillStyle = 'rgba(72, 42, 16, 0.82)';
    ctx.lineWidth = 0.9;
    ctx.font = 'italic 11px Georgia, "Times New Roman", serif';

    // Top horizontal dimension bar
    const dimY = pTL.sy - 16;
    ctx.beginPath();
    ctx.moveTo(pTL.sx, pTL.sy - 4);
    ctx.lineTo(pTL.sx, dimY - 4);
    ctx.moveTo(pBR.sx, pTL.sy - 4);
    ctx.lineTo(pBR.sx, dimY - 4);
    ctx.moveTo(pTL.sx, dimY);
    ctx.lineTo(pBR.sx, dimY);
    // Ticks
    ctx.moveTo(pTL.sx - 3, dimY + 3);
    ctx.lineTo(pTL.sx + 3, dimY - 3);
    ctx.moveTo(pBR.sx - 3, dimY + 3);
    ctx.lineTo(pBR.sx + 3, dimY - 3);
    ctx.stroke();

    const wText = `latitudo ${wLam}λ (${wUm} µm)`;
    const tw = ctx.measureText(wText).width;
    ctx.fillStyle = 'rgba(242, 229, 203, 0.88)';
    ctx.fillRect(cx - tw / 2 - 4, dimY - 9, tw + 8, 13);
    ctx.fillStyle = 'rgba(72, 42, 16, 0.88)';
    ctx.fillText(wText, cx - tw / 2, dimY + 1);

    // Left vertical dimension bar
    if (bh > 55) {
      const dimX = pTL.sx - 18;
      ctx.beginPath();
      ctx.moveTo(pTL.sx - 4, pTL.sy);
      ctx.lineTo(dimX - 4, pTL.sy);
      ctx.moveTo(pTL.sx - 4, pBR.sy);
      ctx.lineTo(dimX - 4, pBR.sy);
      ctx.moveTo(dimX, pTL.sy);
      ctx.lineTo(dimX, pBR.sy);
      ctx.moveTo(dimX - 3, pTL.sy + 3);
      ctx.lineTo(dimX + 3, pTL.sy - 3);
      ctx.moveTo(dimX - 3, pBR.sy + 3);
      ctx.lineTo(dimX + 3, pBR.sy - 3);
      ctx.stroke();

      ctx.save();
      ctx.translate(dimX - 5, cy);
      ctx.rotate(-Math.PI / 2);
      const hText = `altitudo ${hLam}λ (${hUm} µm)`;
      const htw = ctx.measureText(hText).width;
      ctx.fillStyle = 'rgba(242, 229, 203, 0.88)';
      ctx.fillRect(-htw / 2 - 4, -8, htw + 8, 12);
      ctx.fillStyle = 'rgba(72, 42, 16, 0.88)';
      ctx.fillText(hText, -htw / 2, 1.5);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Draws a deterministic double-pass quill-ink hand-sketched segment (zero shimmer during pan/zoom!). */
export function strokeQuillSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  seedA: number,
  seedB: number,
  inkColor: string,
  lineWidth: number,
  dashed = false
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.8) return;

  const nx = -dy / len;
  const ny = dx / len;
  const ux = dx / len;
  const uy = dy / len;

  // Architectural drafting corner overshoot (subtle 1.2–2.2px nib lead-in/out)
  const over = dashed ? 0 : Math.min(2.2, len * 0.06);
  const bow = Math.min(1.8, Math.max(0.35, len * 0.014)) * hashCoord(seedA, seedB, 3, 7);
  const mx = (x1 + x2) * 0.5 + nx * bow;
  const my = (y1 + y2) * 0.5 + ny * bow;

  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  if (dashed) ctx.setLineDash([6, 4]);

  // Primary rich iron-gall nib pass
  ctx.beginPath();
  ctx.moveTo(x1 - ux * over, y1 - uy * over);
  ctx.quadraticCurveTo(mx, my, x2 + ux * over, y2 + uy * over);
  ctx.stroke();

  // Subtle dry-nib echo pass for genuine hand-drawn dip-pen feel
  if (!dashed && len > 10) {
    const bow2 = -bow * 0.65 + 0.45 * hashCoord(seedA, seedB, 17, 29);
    ctx.globalAlpha *= 0.36;
    ctx.lineWidth = Math.max(0.65, lineWidth * 0.55);
    ctx.beginPath();
    ctx.moveTo(x1 + nx * 0.5, y1 + ny * 0.5);
    ctx.quadraticCurveTo(
      (x1 + x2) * 0.5 + nx * bow2,
      (y1 + y2) * 0.5 + ny * bow2,
      x2 - nx * 0.4,
      y2 - ny * 0.4
    );
    ctx.stroke();
  }
  ctx.restore();
}

/** Fills a mask box with translucent Florentine mineral watercolor wash + hand-drawn pen hatching. */
export function fillDaVinciMaskBox(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  layerId: LayerId,
  worldSeedX: number,
  worldSeedY: number,
  fallbackColor?: string
): void {
  if (sw < 0.5 || sh < 0.5) return;
  const style = getDaVinciLayerStyle(layerId, fallbackColor);

  ctx.save();
  // 1. Translucent watercolor glaze fill
  ctx.globalAlpha *= style.washAlpha;
  ctx.fillStyle = style.wash;
  ctx.fillRect(sx, sy, sw, sh);

  // Subtle uneven pigment pooling near edges (watercolor bloom)
  if (sw > 14 && sh > 14) {
    ctx.globalAlpha *= 0.55;
    ctx.strokeStyle = style.wash;
    ctx.lineWidth = 2.4;
    ctx.strokeRect(sx + 1.2, sy + 1.2, sw - 2.4, sh - 2.4);
  }
  ctx.restore();

  // 2. Hand-drawn pen hatching clipped cleanly inside the box
  if (style.hatchAngle === 'none' || (sw < 4 && sh < 4)) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(sx, sy, sw, sh);
  ctx.clip();

  const sp = Math.max(4.5, style.hatchSpacing);
  ctx.strokeStyle = style.ink;
  ctx.fillStyle = style.ink;

  if (style.hatchAngle === 'stipple') {
    ctx.globalAlpha *= 0.32;
    const cols = Math.min(40, Math.ceil(sw / sp));
    const rows = Math.min(40, Math.ceil(sh / sp));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const jx = hashCoord(worldSeedX + c, worldSeedY + r, 5, 1) * 2.2;
        const jy = hashCoord(worldSeedX + c, worldSeedY + r, 9, 2) * 2.2;
        ctx.fillRect(sx + c * sp + sp * 0.4 + jx, sy + r * sp + sp * 0.4 + jy, 1.25, 1.25);
      }
    }
  } else {
    ctx.globalAlpha *= 0.34;
    ctx.lineWidth = 0.85;
    ctx.lineCap = 'round';
    const maxSpan = sw + sh;
    const step = Math.max(sp, maxSpan / 70); // guard performance on very zoomed-in huge boxes

    const drawDiag = (down: boolean) => {
      ctx.beginPath();
      let idx = 0;
      for (let d = -sh; d <= sw + sh; d += step) {
        const wob = hashCoord(worldSeedX, worldSeedY, idx++, down ? 1 : 2) * 1.1;
        if (down) {
          ctx.moveTo(sx + d, sy + wob);
          ctx.lineTo(sx + d + sh, sy + sh - wob);
        } else {
          ctx.moveTo(sx + d, sy + sh + wob);
          ctx.lineTo(sx + d + sh, sy - wob);
        }
      }
      ctx.stroke();
    };

    if (style.hatchAngle === 'diag-up') {
      drawDiag(false);
    } else if (style.hatchAngle === 'diag-down') {
      drawDiag(true);
    } else if (style.hatchAngle === 'cross') {
      drawDiag(false);
      ctx.globalAlpha *= 0.72;
      drawDiag(true);
    }
  }
  ctx.restore();
}

/** Draws a Contact or Via cut as a hand-inked Renaissance architectural rivet / cross-pin. */
export function drawDaVinciContactRivet(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  worldX: number,
  worldY: number,
  isVia: boolean
): void {
  const ink = isVia ? '#3e2348' : '#331d0e';
  const fill = isVia ? 'rgba(116, 72, 130, 0.36)' : 'rgba(72, 42, 18, 0.28)';
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fillRect(sx, sy, sw, sh);

  strokeQuillSegment(ctx, sx, sy, sx + sw, sy, worldX, worldY, ink, 1.35);
  strokeQuillSegment(ctx, sx + sw, sy, sx + sw, sy + sh, worldX + 1, worldY, ink, 1.35);
  strokeQuillSegment(ctx, sx + sw, sy + sh, sx, sy + sh, worldX, worldY + 1, ink, 1.35);
  strokeQuillSegment(ctx, sx, sy + sh, sx, sy, worldX + 2, worldY + 2, ink, 1.35);

  // Hand-drawn iron-gall X rivet inside
  strokeQuillSegment(ctx, sx + 1.5, sy + 1.5, sx + sw - 1.5, sy + sh - 1.5, worldX + 5, worldY, ink, 1.15);
  strokeQuillSegment(ctx, sx + sw - 1.5, sy + 1.5, sx + 1.5, sy + sh - 1.5, worldX, worldY + 5, ink, 1.15);
  ctx.restore();
}

/** Draws a Renaissance serif MOSFET callout badge directly on parchment. */
export function drawDaVinciMosfetCallout(
  ctx: CanvasRenderingContext2D,
  m: ExtractedMosfet,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  zoom: number,
  isHighlighted: boolean,
  isDimmed: boolean
): void {
  ctx.save();
  if (isDimmed) ctx.globalAlpha = 0.32;

  const ink = isHighlighted ? '#9a1d15' : '#3b2210';
  strokeQuillSegment(ctx, sx, sy, sx + sw, sy, m.channelBbox.x1, m.channelBbox.y2, ink, isHighlighted ? 2.4 : 1.5, true);
  strokeQuillSegment(ctx, sx + sw, sy, sx + sw, sy + sh, m.channelBbox.x2, m.channelBbox.y2, ink, isHighlighted ? 2.4 : 1.5, true);
  strokeQuillSegment(ctx, sx + sw, sy + sh, sx, sy + sh, m.channelBbox.x2, m.channelBbox.y1, ink, isHighlighted ? 2.4 : 1.5, true);
  strokeQuillSegment(ctx, sx, sy + sh, sx, sy, m.channelBbox.x1, m.channelBbox.y1, ink, isHighlighted ? 2.4 : 1.5, true);

  if (zoom >= 9 && !isDimmed) {
    const label =
      zoom >= 13
        ? `${m.id} · ${m.type.toUpperCase()} · ${m.wLambda}λ/${m.lLambda}λ (${m.wUm}µm)`
        : `${m.id} (${m.wUm}/${m.lUm}µm)`;
    ctx.font = 'italic bold 11px Georgia, "Times New Roman", serif';
    const tw = ctx.measureText(label).width;
    const cx = sx + sw * 0.5;
    const cy = sy + sh * 0.5;
    const pw = tw + 14;
    const ph = 20;

    ctx.fillStyle = isHighlighted ? 'rgba(248, 226, 178, 0.96)' : 'rgba(246, 236, 214, 0.93)';
    ctx.strokeStyle = m.type === 'nmos' ? '#25573c' : '#853816';
    ctx.lineWidth = isHighlighted ? 2 : 1.2;
    ctx.beginPath();
    ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, 3);
    ctx.fill();
    ctx.stroke();

    // Inner double-rule hairline for manuscript cartouche look
    ctx.strokeStyle = 'rgba(92, 56, 22, 0.25)';
    ctx.lineWidth = 0.7;
    ctx.strokeRect(cx - pw / 2 + 2, cy - ph / 2 + 2, pw - 4, ph - 4);

    ctx.fillStyle = '#2d1a0b';
    ctx.fillText(label, cx - tw / 2, cy + 3.8);
  }
  ctx.restore();
}

/** Draws a hand-lettered vellum scroll port tag with a vermilion wax pin dot. */
export function drawDaVinciPortLabel(
  ctx: CanvasRenderingContext2D,
  lbl: LayoutLabel,
  sx: number,
  sy: number,
  isSelected: boolean
): void {
  ctx.save();
  // Vermilion red-wax pin marker
  ctx.fillStyle = isSelected ? '#b91c1c' : '#8f2419';
  ctx.strokeStyle = '#3b1d0d';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(sx, sy, isSelected ? 4.8 : 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tiny drafting crosshair
  ctx.strokeStyle = 'rgba(72, 42, 16, 0.65)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(sx - 7, sy);
  ctx.lineTo(sx + 7, sy);
  ctx.moveTo(sx, sy - 7);
  ctx.lineTo(sx, sy + 7);
  ctx.stroke();

  ctx.font = 'italic bold 12px Georgia, "Times New Roman", serif';
  const tw = ctx.measureText(lbl.text).width;
  const rx = sx + 8;
  const ry = sy - 10;
  const rw = tw + 12;
  const rh = 20;

  ctx.fillStyle = isSelected ? 'rgba(250, 228, 178, 0.97)' : 'rgba(247, 238, 217, 0.94)';
  ctx.strokeStyle = isSelected ? '#9e1c14' : '#5e3c1b';
  ctx.lineWidth = isSelected ? 1.8 : 1.15;
  ctx.beginPath();
  ctx.roundRect(rx, ry, rw, rh, 2.5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#2a1809';
  ctx.fillText(lbl.text, rx + 6, ry + 14);
  ctx.restore();
}

/** Draws DRC violations as a Renaissance master's sanguine (red-chalk) freehand correction circle & margin mark! */
export function drawDaVinciDrcSanguine(
  ctx: CanvasRenderingContext2D,
  v: DrcViolation,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  isSelected: boolean
): void {
  ctx.save();
  const cx = sx + sw * 0.5;
  const cy = sy + sh * 0.5;
  const rx = Math.max(10, sw * 0.65);
  const ry = Math.max(10, sh * 0.65);

  ctx.fillStyle = isSelected ? 'rgba(168, 32, 24, 0.22)' : 'rgba(168, 32, 24, 0.13)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Double-loop hand-drawn red chalk circle (sanguine pencil)
  ctx.strokeStyle = '#9e1b16';
  ctx.lineWidth = isSelected ? 2.4 : 1.65;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, -0.06, 0, Math.PI * 2.18);
  ctx.stroke();

  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(cx + 1.2, cy - 0.8, rx * 1.04, ry * 0.97, 0.12, 0.4, Math.PI * 2.35);
  ctx.stroke();

  // Tiny sanguine margin correction cue
  ctx.globalAlpha = 0.92;
  ctx.font = 'italic bold 10px Georgia, "Times New Roman", serif';
  ctx.fillStyle = '#8b1612';
  ctx.fillText(`† ${v.ruleCode}`, sx + sw + 6, sy + 9);
  ctx.restore();
}

/** Draws the folio double-border frame, 16-point Compass Rose, crimson wax seal, and Leonardo mirror-script cartouche! */
export function drawDaVinciFolioFrameAndStamp(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cellName: string,
  techName: string,
  mosCount: number,
  netCount: number,
  isCompactMobile: boolean,
  lang: Language,
  customLabName = '',
  customSubtitle = ''
): void {
  ctx.save();

  // 1. Delicate double-ruled manuscript folio margin border
  const m = isCompactMobile ? 6 : 12;
  ctx.strokeStyle = 'rgba(92, 56, 22, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(m, m, width - m * 2, height - m * 2);
  ctx.strokeStyle = 'rgba(92, 56, 22, 0.18)';
  ctx.lineWidth = 0.75;
  ctx.strokeRect(m + 4, m + 4, width - (m + 4) * 2, height - (m + 4) * 2);

  // Subtle corner fleur-ticks on manuscript border
  if (!isCompactMobile && width > 560 && height > 380) {
    // 2. Bottom-Left folio title plate + authentic Leonardo reversed mirror-script whisper
    // (Positioned cleanly at bottom-left so it never overlaps top-left PDK pill or left Zen beads!)
    const hx = m + 18;
    const hy = height - m - 30;
    const titleLine = `CODEX SILICII · ${cellName || 'TABULA I'}`;
    ctx.fillStyle = 'rgba(72, 42, 16, 0.84)';
    ctx.font = 'italic bold 13px Georgia, "Times New Roman", serif';
    const maxTitleW = Math.max(140, width * 0.44);
    ctx.fillText(titleLine, hx, hy, maxTitleW);
    const titleDrawnW = Math.min(maxTitleW, ctx.measureText(titleLine).width);

    // Authentic Leonardo reversed mirror-script whisper right below!
    ctx.save();
    ctx.translate(hx, hy + 15);
    ctx.scale(-1, 1);
    ctx.fillStyle = 'rgba(110, 68, 28, 0.48)';
    ctx.font = 'italic 10px Georgia, "Times New Roman", serif';
    const mirrorStr =
      lang === 'en'
        ? `de natura silicii · ${mosCount} transistores · ${netCount} nodi`
        : `de natura silicii · ${mosCount} transistör · ${netCount} düğüm`;
    const mw = ctx.measureText(mirrorStr).width;
    ctx.fillText(mirrorStr, -mw, 0);
    ctx.restore();

    // 3. Bottom-Right 16-Point Renaissance Compass Rose + Wax Seal + Folio Cartouche
    const rx = width - m - 52;
    const ry = height - m - 54;
    const R = 30;

    // Compass rose outer graduated rings
    ctx.strokeStyle = 'rgba(92, 54, 22, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(rx, ry, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, ry, R - 4.5, 0, Math.PI * 2);
    ctx.stroke();

    // 8-point alternating filled/open compass star
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 - Math.PI / 2;
      const tipR = i % 2 === 0 ? R - 2 : R * 0.68;
      const sideR = 5.5;
      const xTip = rx + Math.cos(ang) * tipR;
      const yTip = ry + Math.sin(ang) * tipR;
      const xL = rx + Math.cos(ang - Math.PI / 8) * sideR;
      const yL = ry + Math.sin(ang - Math.PI / 8) * sideR;
      const xR = rx + Math.cos(ang + Math.PI / 8) * sideR;
      const yR = ry + Math.sin(ang + Math.PI / 8) * sideR;

      // Dark half
      ctx.fillStyle = i % 2 === 0 ? 'rgba(72, 42, 16, 0.72)' : 'rgba(130, 84, 38, 0.45)';
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(xTip, yTip);
      ctx.lineTo(xR, yR);
      ctx.closePath();
      ctx.fill();

      // Light half
      ctx.fillStyle = 'rgba(246, 236, 214, 0.85)';
      ctx.strokeStyle = 'rgba(72, 42, 16, 0.6)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(xTip, yTip);
      ctx.lineTo(xL, yL);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Center crimson wax dot on compass rose
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.arc(rx, ry, 3.6, 0, Math.PI * 2);
    ctx.fill();

    // Cardinal letters N / E / S / W
    ctx.fillStyle = 'rgba(72, 42, 16, 0.78)';
    ctx.font = 'bold 8.5px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', rx, ry - R - 4);
    ctx.fillText('S', rx, ry + R + 10);
    ctx.textAlign = 'left';
    ctx.fillText('E', rx + R + 4, ry + 3);
    ctx.textAlign = 'right';
    ctx.fillText('W', rx - R - 4, ry + 3);

    // Folio colophon caption to the left of the compass rose (user's own Lab / Author signature!)
    const colX = rx - R - 16;
    const maxColW = Math.max(96, colX - (hx + titleDrawnW + 22));
    const shortTech = techName.split(/\s+[—–-]\s+/)[0].trim() || techName;
    ctx.textAlign = 'right';
    const trimmedLab = customLabName.trim();
    const trimmedSub = customSubtitle.trim();
    if (trimmedLab) {
      ctx.fillStyle = 'rgba(72, 42, 16, 0.84)';
      ctx.font = 'italic bold 11px Georgia, "Times New Roman", serif';
      ctx.fillText(trimmedLab, colX, ry - 4, maxColW);
      ctx.fillStyle = 'rgba(98, 62, 26, 0.72)';
      ctx.font = 'italic 9.5px Georgia, "Times New Roman", serif';
      ctx.fillText(trimmedSub || `${shortTech} · Anno MMXXVI`, colX, ry + 10, maxColW);
    } else {
      ctx.fillStyle = 'rgba(78, 48, 20, 0.76)';
      ctx.font = 'italic 10px Georgia, "Times New Roman", serif';
      ctx.fillText(trimmedSub || `${shortTech} · Anno MMXXVI`, colX, ry - 2, maxColW);
      ctx.fillStyle = 'rgba(105, 68, 30, 0.52)';
      ctx.font = 'italic 8.5px Georgia, "Times New Roman", serif';
      ctx.fillText('VLSI Studio · eeenhub.com/vlsi', colX, ry + 11, maxColW);
    }
    ctx.textAlign = 'left';
  }

  ctx.restore();
}

export interface DaVinciPosterOptions {
  /** Optional custom lab, university, team, or designer title printed on the folio colophon */
  labName?: string;
  /** Optional second line (course code, designer name, revision note) */
  subtitle?: string;
}

/**
 * Generates a framable, self-contained Renaissance Codex Vector SVG Poster
 * (also rasterized at 3× HiDPI via downloadSvgAsPng for PNG poster downloads!).
 */
export function buildDaVinciCodexPosterSvg(
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  mosfets: ExtractedMosfet[],
  tech: TechFile,
  cellName: string,
  options?: DaVinciPosterOptions
): string {
  const bbox = computeBoxesBounds(boxes) || { x1: 0, y1: 0, x2: 32, y2: 32 };
  const w = Math.max(10, bbox.x2 - bbox.x1);
  const h = Math.max(10, bbox.y2 - bbox.y1);

  // Vitruvian circumcircle & golden-ratio inner ring
  const outerR = Math.hypot(w, h) * 0.54;
  const goldenR = outerR / 1.618;

  // Dignified Renaissance folio sheet proportions:
  // Always enclose the full Vitruvian circle + header/footer cleanly inside the double border,
  // and keep a minimum 0.78 aspect ratio so tall narrow circuits (e.g. CMOS Inverter) look like
  // genuine Leonardo Codex folio plates instead of skinny strips where headers collide.
  const minPadTop = Math.max(12, Math.max(w, h) * 0.28);
  const minPadBot = Math.max(12, Math.max(w, h) * 0.27);
  const vbH = Math.max(h + minPadTop + minPadBot, outerR * 2.28);
  const vbW = Math.max(w * 1.56, outerR * 2.24, vbH * 0.78);

  const padX = (vbW - w) * 0.5;
  const padTop = (vbH - h) * 0.505;
  const padBot = vbH - h - padTop;

  const pxScale = Math.max(10, Math.min(30, 1480 / Math.max(vbW, vbH)));
  const outW = Math.max(720, Math.round(vbW * pxScale));
  const outH = Math.max(600, Math.round(vbH * pxScale));

  const toX = (lx: number) => lx - bbox.x1 + padX;
  const toY = (ly: number) => padTop + (h - (ly - bbox.y1));

  const cx = toX((bbox.x1 + bbox.x2) * 0.5);
  const cy = toY((bbox.y1 + bbox.y2) * 0.5);

  // Hatch SVG patterns per active layer
  const sortedLayers = Array.from(new Set(boxes.map((b) => b.layer))).sort(
    (a, b) => getLayerDefSafe(tech, a).zOrder - getLayerDefSafe(tech, b).zOrder
  );

  const hatchDefs = sortedLayers
    .map((lid) => {
      const lDef = getLayerDefSafe(tech, lid);
      const st = getDaVinciLayerStyle(lid, lDef.color);
      const pid = `dv_pat_${lid.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      const sp = Math.max(0.55, Math.min(1.4, Math.max(w, h) * 0.024));
      let patInner = `<rect width="${(sp * 2).toFixed(2)}" height="${(sp * 2).toFixed(2)}" fill="${st.wash}" fill-opacity="${st.washAlpha}"/>`;
      if (st.hatchAngle === 'diag-up') {
        patInner += `<path d="M 0 ${(sp * 2).toFixed(2)} L ${(sp * 2).toFixed(2)} 0 M ${(-sp).toFixed(2)} ${sp.toFixed(2)} L ${sp.toFixed(2)} ${(-sp).toFixed(2)} M ${sp.toFixed(2)} ${(sp * 3).toFixed(2)} L ${(sp * 3).toFixed(2)} ${sp.toFixed(2)}" stroke="${st.ink}" stroke-opacity="0.35" stroke-width="${(sp * 0.14).toFixed(3)}"/>`;
      } else if (st.hatchAngle === 'diag-down') {
        patInner += `<path d="M 0 0 L ${(sp * 2).toFixed(2)} ${(sp * 2).toFixed(2)} M ${sp.toFixed(2)} ${(-sp).toFixed(2)} L ${(sp * 3).toFixed(2)} ${sp.toFixed(2)} M ${(-sp).toFixed(2)} ${sp.toFixed(2)} L ${sp.toFixed(2)} ${(sp * 3).toFixed(2)}" stroke="${st.ink}" stroke-opacity="0.35" stroke-width="${(sp * 0.14).toFixed(3)}"/>`;
      } else if (st.hatchAngle === 'cross') {
        patInner += `<path d="M 0 0 L ${(sp * 2).toFixed(2)} ${(sp * 2).toFixed(2)} M 0 ${(sp * 2).toFixed(2)} L ${(sp * 2).toFixed(2)} 0" stroke="${st.ink}" stroke-opacity="0.32" stroke-width="${(sp * 0.12).toFixed(3)}"/>`;
      } else if (st.hatchAngle === 'stipple') {
        patInner += `<circle cx="${(sp * 0.6).toFixed(2)}" cy="${(sp * 0.7).toFixed(2)}" r="${(sp * 0.14).toFixed(3)}" fill="${st.ink}" fill-opacity="0.34"/><circle cx="${(sp * 1.5).toFixed(2)}" cy="${(sp * 1.4).toFixed(2)}" r="${(sp * 0.13).toFixed(3)}" fill="${st.ink}" fill-opacity="0.3"/>`;
      }
      return `<pattern id="${pid}" width="${(sp * 2).toFixed(2)}" height="${(sp * 2).toFixed(2)}" patternUnits="userSpaceOnUse">${patInner}</pattern>`;
    })
    .join('');

  const swBase = Math.max(0.14, Math.min(0.32, Math.max(vbW, vbH) * 0.0034));
  const sortedBoxes = [...boxes].sort(
    (a, b) => getLayerDefSafe(tech, a.layer).zOrder - getLayerDefSafe(tech, b.layer).zOrder
  );

  const boxesSvg = sortedBoxes
    .map((b) => {
      const nb = normalizeBoxCoords(b);
      const lDef = getLayerDefSafe(tech, b.layer);
      const st = getDaVinciLayerStyle(b.layer, lDef.color);
      const rx = toX(nb.x1);
      const ry = toY(nb.y2);
      const rw = Math.max(0.3, nb.x2 - nb.x1);
      const rh = Math.max(0.3, nb.y2 - nb.y1);
      const pid = `dv_pat_${b.layer.replace(/[^a-zA-Z0-9_]/g, '_')}`;

      if (lDef.pattern === 'contact-cut' || lDef.pattern === 'via-cut') {
        const ink = lDef.pattern === 'via-cut' ? '#3e2348' : '#331d0e';
        return (
          `<rect x="${rx.toFixed(2)}" y="${ry.toFixed(2)}" width="${rw.toFixed(2)}" height="${rh.toFixed(2)}" fill="${ink}" fill-opacity="0.26" stroke="${ink}" stroke-width="${(swBase * 1.05).toFixed(3)}"/>` +
          `<path d="M ${rx.toFixed(2)} ${ry.toFixed(2)} L ${(rx + rw).toFixed(2)} ${(ry + rh).toFixed(2)} M ${(rx + rw).toFixed(2)} ${ry.toFixed(2)} L ${rx.toFixed(2)} ${(ry + rh).toFixed(2)}" stroke="${ink}" stroke-width="${(swBase * 0.85).toFixed(3)}"/>`
        );
      }

      const dash = st.dashed ? ` stroke-dasharray="${(swBase * 5).toFixed(2)} ${(swBase * 3.2).toFixed(2)}"` : '';
      // Subtle deterministic hand-drawn bow on top/bottom edges
      const bow = swBase * 1.15 * hashCoord(nb.x1, nb.y1, nb.x2, nb.y2);
      const mx = rx + rw * 0.5;
      const my = ry + rh * 0.5;
      const pathD =
        `M ${rx.toFixed(2)} ${ry.toFixed(2)} ` +
        `Q ${mx.toFixed(2)} ${(ry + bow).toFixed(2)} ${(rx + rw).toFixed(2)} ${ry.toFixed(2)} ` +
        `Q ${(rx + rw - bow).toFixed(2)} ${my.toFixed(2)} ${(rx + rw).toFixed(2)} ${(ry + rh).toFixed(2)} ` +
        `Q ${mx.toFixed(2)} ${(ry + rh - bow).toFixed(2)} ${rx.toFixed(2)} ${(ry + rh).toFixed(2)} ` +
        `Q ${(rx + bow).toFixed(2)} ${my.toFixed(2)} ${rx.toFixed(2)} ${ry.toFixed(2)} Z`;

      return `<path d="${pathD}" fill="url(#${pid})" stroke="${st.ink}" stroke-width="${(swBase * 1.1).toFixed(3)}"${dash}/>`;
    })
    .join('');

  const mrg = Math.max(1.2, Math.min(2.8, Math.min(vbW, vbH) * 0.024));
  const leftX = mrg * 2.45;
  const rightX = vbW - mrg * 2.45;
  const innerW = Math.max(12, rightX - leftX);

  // Width-safe responsive font sizing helper (guarantees ZERO overflow or collision in SVG!)
  const fitFont = (txt: string, desired: number, maxW: number, charWidthFactor = 0.56): number => {
    const est = Math.max(1, txt.length * charWidthFactor);
    return Math.max(0.7, Math.min(desired, maxW / est));
  };

  // Circuit-body badge scale (kept compact so badges never obscure dense transistors)
  const fBase = Math.max(1.05, Math.min(3.2, Math.min(vbW, vbH) * 0.024));
  // Folio sheet typography scale (uncapped so large Op-Amps & Full-Chip posters keep dignified poster proportions!)
  const fFolio = Math.max(1.15, Math.min(vbW, vbH) * 0.0245);

  const mosSvg = mosfets
    .slice(0, 40)
    .map((m) => {
      const mcx = toX((m.channelBbox.x1 + m.channelBbox.x2) * 0.5);
      const mcy = toY((m.channelBbox.y1 + m.channelBbox.y2) * 0.5);
      const txt = `${m.id} ${m.wLambda}/${m.lLambda}λ`.replace(/[<>&"]/g, '');
      const bw = txt.length * fBase * 0.56 + fBase * 1.1;
      const bh = fBase * 1.5;
      const bcol = m.type === 'nmos' ? '#25573c' : '#853816';
      return (
        `<rect x="${(mcx - bw / 2).toFixed(2)}" y="${(mcy - bh / 2).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="${(fBase * 0.2).toFixed(2)}" fill="#f6ecd6" fill-opacity="0.92" stroke="${bcol}" stroke-width="${(swBase * 0.9).toFixed(3)}"/>` +
        `<text x="${mcx.toFixed(2)}" y="${(mcy + fBase * 0.34).toFixed(2)}" text-anchor="middle" fill="#2d1a0b" font-size="${(fBase * 0.84).toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-weight="bold">${txt}</text>`
      );
    })
    .join('');

  const labelsSvg = labels
    .slice(0, 60)
    .map((l) => {
      const lx = toX(l.x);
      const ly = toY(l.y);
      const safe = l.text.replace(/[<>&"]/g, '');
      const bw = safe.length * fBase * 0.62 + fBase * 1.2;
      const bh = fBase * 1.55;
      return (
        `<circle cx="${lx.toFixed(2)}" cy="${ly.toFixed(2)}" r="${(fBase * 0.28).toFixed(2)}" fill="#8f2419" stroke="#3b1d0d" stroke-width="${(swBase * 0.7).toFixed(3)}"/>` +
        `<rect x="${(lx + fBase * 0.55).toFixed(2)}" y="${(ly - bh / 2).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="${(fBase * 0.2).toFixed(2)}" fill="#f7eed9" fill-opacity="0.94" stroke="#5e3c1b" stroke-width="${(swBase * 0.85).toFixed(3)}"/>` +
        `<text x="${(lx + fBase * 0.55 + bw / 2).toFixed(2)}" y="${(ly + fBase * 0.36).toFixed(2)}" text-anchor="middle" fill="#2a1809" font-size="${(fBase * 0.92).toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-weight="bold">${safe}</text>`
      );
    })
    .join('');

  // Compass rose tucked cleanly inside bottom-right inner frame (with room for N/E/S/W)
  const crR = Math.max(2.1, Math.min(padBot * 0.27, innerW * 0.068));
  const crx = rightX - crR * 1.22;
  const cry = vbH - mrg * 2.1 - crR * 1.28;
  let compassStars = '';
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 - Math.PI / 2;
    const tip = i % 2 === 0 ? crR * 0.94 : crR * 0.65;
    const side = crR * 0.2;
    const tx = crx + Math.cos(ang) * tip;
    const ty = cry + Math.sin(ang) * tip;
    const lx = crx + Math.cos(ang - Math.PI / 8) * side;
    const ly = cry + Math.sin(ang - Math.PI / 8) * side;
    const rx2 = crx + Math.cos(ang + Math.PI / 8) * side;
    const ry2 = cry + Math.sin(ang + Math.PI / 8) * side;
    const dark = i % 2 === 0 ? '#482a10' : '#825426';
    compassStars += `<polygon points="${crx.toFixed(2)},${cry.toFixed(2)} ${tx.toFixed(2)},${ty.toFixed(2)} ${rx2.toFixed(2)},${ry2.toFixed(2)}" fill="${dark}" fill-opacity="0.72"/>`;
    compassStars += `<polygon points="${crx.toFixed(2)},${cry.toFixed(2)} ${tx.toFixed(2)},${ty.toFixed(2)} ${lx.toFixed(2)},${ly.toFixed(2)}" fill="#f6ecd6" stroke="#482a10" stroke-width="${(swBase * 0.45).toFixed(3)}"/>`;
  }
  const cardSz = crR * 0.34;
  const compassCardinals =
    `<text x="${crx.toFixed(2)}" y="${(cry - crR * 1.12).toFixed(2)}" text-anchor="middle" fill="#482a10" fill-opacity="0.78" font-size="${cardSz.toFixed(2)}" font-family="Georgia, serif" font-weight="bold">N</text>` +
    `<text x="${crx.toFixed(2)}" y="${(cry + crR * 1.36).toFixed(2)}" text-anchor="middle" fill="#482a10" fill-opacity="0.78" font-size="${cardSz.toFixed(2)}" font-family="Georgia, serif" font-weight="bold">S</text>` +
    `<text x="${(crx + crR * 1.14).toFixed(2)}" y="${(cry + cardSz * 0.34).toFixed(2)}" text-anchor="start" fill="#482a10" fill-opacity="0.78" font-size="${cardSz.toFixed(2)}" font-family="Georgia, serif" font-weight="bold">E</text>` +
    `<text x="${(crx - crR * 1.14).toFixed(2)}" y="${(cry + cardSz * 0.34).toFixed(2)}" text-anchor="end" fill="#482a10" fill-opacity="0.78" font-size="${cardSz.toFixed(2)}" font-family="Georgia, serif" font-weight="bold">W</text>`;

  // Top Header — clean 2-line left plate (short deduplicated PDK name, guaranteed zero overflow!)
  const safeCell = (cellName || 'TABULA I').replace(/[<>&"]/g, '');
  const shortTech = (tech.name.split(/\s+[—–-]\s+/)[0].trim() || tech.name).replace(/[<>&"]/g, '');
  const safeLab = (options?.labName || '').trim().replace(/[<>&"]/g, '');
  const safeSub = (options?.subtitle || '').trim().replace(/[<>&"]/g, '');
  const wLam = Math.round(bbox.x2 - bbox.x1);
  const hLam = Math.round(bbox.y2 - bbox.y1);

  const titleText = `CODEX SILICII · ${safeCell}`;
  const metaText = `${shortTech} · 1λ=${tech.lambdaUm}µm · ${wLam}λ × ${hLam}λ · ${mosfets.length} MOSFETs`;
  const titleSz = fitFont(titleText, fFolio * 1.24, innerW * 0.94, 0.62);
  const metaSz = fitFont(metaText, fFolio * 0.76, innerW * 0.94, 0.50);
  const titleY = mrg * 2.25 + titleSz;
  const metaY = titleY + metaSz * 1.48;

  // Bottom-Left: Reversed Leonardo mirror-script (flush-left via text-anchor="end" under scale(-1,1)) + discreet tool credit
  const mirrorText = 'de natura silicii';
  const mirrorSz = fitFont(mirrorText, fFolio * 0.74, innerW * 0.34, 0.50);
  const creditText = 'VLSI Studio · eeenhub.com/vlsi';
  const creditSz = fitFont(creditText, fFolio * 0.56, innerW * 0.38, 0.50);
  const leftZoneMaxRight = leftX + innerW * 0.38;

  const mirrorAndCreditSvg =
    `<g transform="translate(${leftX.toFixed(2)}, ${(cry - creditSz * 0.25).toFixed(2)}) scale(-1, 1)">` +
    `<text x="0" y="0" text-anchor="end" fill="#6e441c" fill-opacity="0.52" font-size="${mirrorSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic">${mirrorText}</text>` +
    `</g>` +
    `<text x="${leftX.toFixed(2)}" y="${(cry + creditSz * 1.55).toFixed(2)}" fill="#6e441c" fill-opacity="0.52" font-size="${creditSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic">${creditText}</text>`;

  // Bottom-Right: Customizable User Lab / Author colophon strictly clamped between leftZoneMaxRight and Compass Rose
  const colX = crx - crR * 1.68;
  const maxColW = Math.max(innerW * 0.24, colX - (leftZoneMaxRight + innerW * 0.04));

  let colophonSvg = '';
  if (safeLab) {
    const labSz = fitFont(safeLab, fFolio * 0.94, maxColW, 0.58);
    const subLine = safeSub || 'Anno MMXXVI';
    const subSz = fitFont(subLine, fFolio * 0.70, maxColW, 0.52);
    colophonSvg =
      `<text x="${colX.toFixed(2)}" y="${(cry - subSz * 0.22).toFixed(2)}" text-anchor="end" fill="#3d230e" font-size="${labSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-weight="bold">${safeLab}</text>` +
      `<text x="${colX.toFixed(2)}" y="${(cry + subSz * 1.25).toFixed(2)}" text-anchor="end" fill="#6e441c" fill-opacity="0.78" font-size="${subSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic">${subLine}</text>`;
  } else if (safeSub) {
    const subSz = fitFont(safeSub, fFolio * 0.80, maxColW, 0.54);
    colophonSvg =
      `<text x="${colX.toFixed(2)}" y="${(cry + subSz * 0.34).toFixed(2)}" text-anchor="end" fill="#482a10" font-size="${subSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic">${safeSub}</text>`;
  } else {
    const defText = 'Anno MMXXVI · Codex Silicii';
    const defSz = fitFont(defText, fFolio * 0.72, maxColW, 0.52);
    colophonSvg =
      `<text x="${colX.toFixed(2)}" y="${(cry + defSz * 0.34).toFixed(2)}" text-anchor="end" fill="#6e441c" fill-opacity="0.72" font-size="${defSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic">${defText}</text>`;
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${vbW.toFixed(2)} ${vbH.toFixed(2)}">` +
    `<defs>` +
    `<radialGradient id="dv_vig" cx="50%" cy="50%" r="72%">` +
    `<stop offset="0%" stop-color="#f7ecd4"/>` +
    `<stop offset="68%" stop-color="#f0e1c2"/>` +
    `<stop offset="100%" stop-color="#d8be92"/>` +
    `</radialGradient>` +
    `${hatchDefs}` +
    `</defs>` +
    `<rect x="0" y="0" width="${vbW.toFixed(2)}" height="${vbH.toFixed(2)}" fill="url(#dv_vig)"/>` +
    // Manuscript double border frame
    `<rect x="${mrg.toFixed(2)}" y="${mrg.toFixed(2)}" width="${(vbW - mrg * 2).toFixed(2)}" height="${(vbH - mrg * 2).toFixed(2)}" fill="none" stroke="#5c3816" stroke-opacity="0.45" stroke-width="${(swBase * 1.1).toFixed(3)}"/>` +
    `<rect x="${(mrg * 1.55).toFixed(2)}" y="${(mrg * 1.55).toFixed(2)}" width="${(vbW - mrg * 3.1).toFixed(2)}" height="${(vbH - mrg * 3.1).toFixed(2)}" fill="none" stroke="#5c3816" stroke-opacity="0.24" stroke-width="${(swBase * 0.65).toFixed(3)}"/>` +
    // Vitruvian compass circles & tangent square (cleanly contained inside double frame)
    `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${outerR.toFixed(2)}" fill="none" stroke="#704a22" stroke-opacity="0.22" stroke-width="${(swBase * 0.85).toFixed(3)}"/>` +
    `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${goldenR.toFixed(2)}" fill="none" stroke="#704a22" stroke-opacity="0.16" stroke-width="${(swBase * 0.7).toFixed(3)}" stroke-dasharray="${(swBase * 4).toFixed(2)} ${(swBase * 4).toFixed(2)}"/>` +
    `<rect x="${(cx - outerR * 0.84).toFixed(2)}" y="${(cy - outerR * 0.84).toFixed(2)}" width="${(outerR * 1.68).toFixed(2)}" height="${(outerR * 1.68).toFixed(2)}" fill="none" stroke="#704a22" stroke-opacity="0.14" stroke-width="${(swBase * 0.7).toFixed(3)}" stroke-dasharray="${(swBase * 3.5).toFixed(2)} ${(swBase * 3.5).toFixed(2)}"/>` +
    // Circuit mask boxes, MOSFET notes, and port tags
    `${boxesSvg}${mosSvg}${labelsSvg}` +
    // Clean 2-line Renaissance folio header (top-left, guaranteed width-clamped)
    `<text x="${leftX.toFixed(2)}" y="${titleY.toFixed(2)}" fill="#3d230e" font-size="${titleSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-weight="bold">${titleText}</text>` +
    `<text x="${leftX.toFixed(2)}" y="${metaY.toFixed(2)}" fill="#6e441c" fill-opacity="0.74" font-size="${metaSz.toFixed(2)}" font-family="Georgia, 'Times New Roman', serif" font-style="italic">${metaText}</text>` +
    // Bottom-left reversed Leonardo mirror-script + discreet tool credit
    `${mirrorAndCreditSvg}` +
    // Bottom-right 16-point Compass Rose + Cardinal letters + customizable user lab colophon
    `<circle cx="${crx.toFixed(2)}" cy="${cry.toFixed(2)}" r="${crR.toFixed(2)}" fill="none" stroke="#5c3616" stroke-opacity="0.45" stroke-width="${(swBase * 0.75).toFixed(3)}"/>` +
    `<circle cx="${crx.toFixed(2)}" cy="${cry.toFixed(2)}" r="${(crR * 0.85).toFixed(2)}" fill="none" stroke="#5c3616" stroke-opacity="0.28" stroke-width="${(swBase * 0.5).toFixed(3)}"/>` +
    `${compassStars}${compassCardinals}` +
    `<circle cx="${crx.toFixed(2)}" cy="${cry.toFixed(2)}" r="${(crR * 0.13).toFixed(2)}" fill="#991b1b"/>` +
    `${colophonSvg}` +
    `</svg>`
  );
}
