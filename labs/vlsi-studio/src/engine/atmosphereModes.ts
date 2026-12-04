/**
 * ============================================================================
 * LIGHTWEIGHT PROCEDURAL ATMOSPHERE & VISUAL MODES
 * ============================================================================
 * 100% procedural Canvas2D (0 external images, 0 audio assets, 0 shadowBlur):
 *   1. Neon Grid Mode: High-contrast electric cyan & solar-amber holographic
 *      laser-grid CMOS mask renderer + optical trace light-pulses.
 *   2. Storm & Leaves Mode: Gentle diagonal rain, surface ripples, occasional
 *      branching sky lightning, and wind-swept drifting autumn leaves on the
 *      existing 60 FPS transparent overlay canvas (0% CPU when disabled/hidden).
 * ============================================================================
 */

import { LayerId, LayoutBox } from '../types/vlsi';

export interface NeonLayerStyle {
  fill: string;
  fillAlpha: number;
  glow: string;
  core: string;
  dashed?: boolean;
  isCut?: boolean;
}

const NEON_LAYER_STYLES: Record<string, NeonLayerStyle> = {
  nwell: {
    fill: '#00f5a0',
    fillAlpha: 0.08,
    glow: 'rgba(0, 245, 160, 0.24)',
    core: '#00f5a0',
    dashed: true,
  },
  dnwell: {
    fill: '#00d4ff',
    fillAlpha: 0.07,
    glow: 'rgba(0, 212, 255, 0.22)',
    core: '#00d4ff',
    dashed: true,
  },
  ndiff: {
    fill: '#00ff9d',
    fillAlpha: 0.20,
    glow: 'rgba(0, 255, 157, 0.30)',
    core: '#34ffb4',
  },
  ntap: {
    fill: '#10ffb0',
    fillAlpha: 0.22,
    glow: 'rgba(16, 255, 176, 0.30)',
    core: '#5effc8',
  },
  pdiff: {
    fill: '#ff7b00',
    fillAlpha: 0.22,
    glow: 'rgba(255, 123, 0, 0.34)',
    core: '#ff9e3d',
  },
  ptap: {
    fill: '#ff9500',
    fillAlpha: 0.22,
    glow: 'rgba(255, 149, 0, 0.32)',
    core: '#ffb347',
  },
  poly: {
    fill: '#ff3b5c',
    fillAlpha: 0.28,
    glow: 'rgba(255, 59, 92, 0.36)',
    core: '#ff6b81',
  },
  metal1: {
    fill: '#00f0ff',
    fillAlpha: 0.22,
    glow: 'rgba(0, 240, 255, 0.38)',
    core: '#47f7ff',
  },
  metal2: {
    fill: '#e879f9',
    fillAlpha: 0.22,
    glow: 'rgba(232, 121, 249, 0.34)',
    core: '#f0abfc',
  },
  metal3: {
    fill: '#38bdf8',
    fillAlpha: 0.22,
    glow: 'rgba(56, 189, 248, 0.34)',
    core: '#7dd3fc',
  },
  metal4: {
    fill: '#facc15',
    fillAlpha: 0.22,
    glow: 'rgba(250, 204, 21, 0.34)',
    core: '#fde047',
  },
  metal5: {
    fill: '#a3e635',
    fillAlpha: 0.20,
    glow: 'rgba(163, 230, 53, 0.32)',
    core: '#bef264',
  },
  metal6: {
    fill: '#fb7185',
    fillAlpha: 0.20,
    glow: 'rgba(251, 113, 133, 0.32)',
    core: '#fda4af',
  },
  contact: {
    fill: '#ffffff',
    fillAlpha: 0.36,
    glow: 'rgba(0, 240, 255, 0.55)',
    core: '#ffffff',
    isCut: true,
  },
  via1: {
    fill: '#e0faff',
    fillAlpha: 0.36,
    glow: 'rgba(232, 121, 249, 0.52)',
    core: '#ffffff',
    isCut: true,
  },
  via2: {
    fill: '#e0faff',
    fillAlpha: 0.36,
    glow: 'rgba(56, 189, 248, 0.52)',
    core: '#ffffff',
    isCut: true,
  },
  via3: {
    fill: '#fef9c3',
    fillAlpha: 0.36,
    glow: 'rgba(250, 204, 21, 0.52)',
    core: '#ffffff',
    isCut: true,
  },
  via4: {
    fill: '#ecfccb',
    fillAlpha: 0.36,
    glow: 'rgba(163, 230, 53, 0.52)',
    core: '#ffffff',
    isCut: true,
  },
  via5: {
    fill: '#ffe4e6',
    fillAlpha: 0.36,
    glow: 'rgba(251, 113, 133, 0.52)',
    core: '#ffffff',
    isCut: true,
  },
  res_high: {
    fill: '#c084fc',
    fillAlpha: 0.16,
    glow: 'rgba(192, 132, 252, 0.34)',
    core: '#d8b4fe',
    dashed: true,
  },
  res_xhigh: {
    fill: '#f472b6',
    fillAlpha: 0.16,
    glow: 'rgba(244, 114, 182, 0.34)',
    core: '#f9a8d4',
    dashed: true,
  },
  cap_mim: {
    fill: '#22d3ee',
    fillAlpha: 0.14,
    glow: 'rgba(34, 211, 238, 0.34)',
    core: '#67e8f9',
    dashed: true,
  },
};

export function getNeonGridLayerStyle(layerId: LayerId, fallbackColor: string): NeonLayerStyle {
  const hit = NEON_LAYER_STYLES[layerId];
  if (hit) return hit;
  return {
    fill: fallbackColor,
    fillAlpha: 0.18,
    glow: 'rgba(0, 240, 255, 0.28)',
    core: fallbackColor,
  };
}

/** Draws abyssal void canvas with glowing electric-cyan dual-tier laser grid & origin reticle */
export function drawNeonGridBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pan: { x: number; y: number },
  zoom: number,
  showGridNumbers: boolean
): void {
  ctx.save();
  ctx.fillStyle = '#02060d';
  ctx.fillRect(0, 0, width, height);

  // Subtle radial electric-cyan depth glow centered on viewport
  const rg = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    Math.min(width, height) * 0.05,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  rg.addColorStop(0, 'rgba(0, 195, 255, 0.085)');
  rg.addColorStop(0.55, 'rgba(0, 95, 160, 0.035)');
  rg.addColorStop(1, 'rgba(1, 3, 8, 0.45)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, width, height);

  const minLambdaX = Math.floor(-pan.x / zoom) - 1;
  const maxLambdaX = Math.ceil((width - pan.x) / zoom) + 1;
  const minLambdaY = Math.floor((pan.y - height) / zoom) - 1;
  const maxLambdaY = Math.ceil(pan.y / zoom) + 1;

  if (zoom >= 8) {
    ctx.strokeStyle = 'rgba(0, 230, 255, 0.065)';
    ctx.lineWidth = 1;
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

  // Luminous 5λ major laser grid
  ctx.strokeStyle = 'rgba(0, 238, 255, 0.16)';
  ctx.lineWidth = 1;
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

  // Subtle intersection nodes on 10λ grid when zoomed in nicely
  if (zoom >= 10) {
    ctx.fillStyle = 'rgba(0, 245, 255, 0.30)';
    for (let lx = Math.floor(minLambdaX / 10) * 10; lx <= maxLambdaX; lx += 10) {
      const sx = Math.round(pan.x + lx * zoom);
      for (let ly = Math.floor(minLambdaY / 10) * 10; ly <= maxLambdaY; ly += 10) {
        const sy = Math.round(pan.y - ly * zoom);
        ctx.fillRect(sx - 1, sy - 1, 2, 2);
      }
    }
  }

  // Double-pass glowing origin axes
  const ox = Math.round(pan.x) + 0.5;
  const oy = Math.round(pan.y) + 0.5;
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(ox, 0);
  ctx.lineTo(ox, height);
  ctx.moveTo(0, oy);
  ctx.lineTo(width, oy);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(0, 245, 255, 0.52)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(ox, 0);
  ctx.lineTo(ox, height);
  ctx.moveTo(0, oy);
  ctx.lineTo(width, oy);
  ctx.stroke();

  // Glowing origin target reticle
  if (ox >= -20 && ox <= width + 20 && oy >= -20 && oy <= height + 20) {
    ctx.strokeStyle = 'rgba(255, 138, 0, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ox, oy, 7, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (showGridNumbers && zoom >= 11) {
    ctx.fillStyle = 'rgba(103, 232, 249, 0.62)';
    ctx.font = '10px monospace';
    for (let lx = minLambdaX; lx <= maxLambdaX; lx += 5) {
      if (lx === 0) continue;
      const sx = pan.x + lx * zoom;
      if (sx > 18 && sx < width - 26) {
        ctx.fillText(`${lx}λ`, sx + 3, Math.max(14, Math.min(height - 6, oy - 4)));
      }
    }
    for (let ly = minLambdaY; ly <= maxLambdaY; ly += 5) {
      if (ly === 0) continue;
      const sy = pan.y - ly * zoom;
      if (sy > 14 && sy < height - 12) {
        ctx.fillText(`${ly}λ`, Math.max(6, Math.min(width - 36, ox + 4)), sy - 3);
      }
    }
  }
  ctx.restore();
}

/** Fills a CMOS mask rectangle with translucent holographic glow + crisp inner laser styling */
export function fillNeonGridMaskBox(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  layerId: LayerId,
  fallbackColor: string
): void {
  if (sw <= 0 || sh <= 0) return;
  const st = getNeonGridLayerStyle(layerId, fallbackColor);
  ctx.save();
  ctx.globalAlpha = st.fillAlpha;
  ctx.fillStyle = st.fill;
  ctx.fillRect(sx, sy, sw, sh);

  if (st.isCut && sw >= 4 && sh >= 4) {
    // Contact / Via luminous laser cross node
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = st.core;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(sx + 1.5, sy + 1.5);
    ctx.lineTo(sx + sw - 1.5, sy + sh - 1.5);
    ctx.moveTo(sx + sw - 1.5, sy + 1.5);
    ctx.lineTo(sx + 1.5, sy + sh - 1.5);
    ctx.stroke();
  } else if (sw >= 10 && sh >= 10 && layerId !== 'nwell' && layerId !== 'dnwell') {
    // Crisp inner double-line neon bezel for unmistakable holographic depth
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = st.core;
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 2.5, sy + 2.5, sw - 5, sh - 5);
  }
  ctx.restore();
}

/** Draws minimalist glowing corner brackets + micro telemetry frame for Neon Grid Mode */
export function drawNeonGridFrameHud(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cellName: string,
  mosCount: number,
  netCount: number,
  isCompactMobile: boolean
): void {
  const m = isCompactMobile ? 8 : 14;
  const len = isCompactMobile ? 14 : 20;
  ctx.save();

  // Outer soft glow + crisp cyan L-brackets at 4 corners
  const drawBrackets = (stroke: string, lw: number) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(m, m + len);
    ctx.lineTo(m, m);
    ctx.lineTo(m + len, m);
    // Top-right
    ctx.moveTo(width - m - len, m);
    ctx.lineTo(width - m, m);
    ctx.lineTo(width - m, m + len);
    // Bottom-left
    ctx.moveTo(m, height - m - len);
    ctx.lineTo(m, height - m);
    ctx.lineTo(m + len, height - m);
    // Bottom-right
    ctx.moveTo(width - m - len, height - m);
    ctx.lineTo(width - m, height - m);
    ctx.lineTo(width - m, height - m - len);
    ctx.stroke();
  };
  drawBrackets('rgba(0, 240, 255, 0.24)', 4);
  drawBrackets('rgba(0, 245, 255, 0.85)', 1.3);

  // Subtle solar-amber corner micro pips
  ctx.fillStyle = '#ff8a00';
  ctx.fillRect(m + len + 4, m - 1, 5, 2);
  ctx.fillRect(width - m - len - 9, height - m - 1, 5, 2);

  if (!isCompactMobile) {
    const tag = `NEON GRID // ${cellName.toUpperCase()} · ${mosCount}M · ${netCount}N`;
    ctx.font = 'bold 10px monospace';
    const tw = ctx.measureText(tag).width;
    const x = width - m - tw - 12;
    const y = height - m - 8;
    ctx.fillStyle = 'rgba(2, 12, 24, 0.72)';
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - 6, y - 11, tw + 12, 16, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#67e8f9';
    ctx.fillText(tag, x, y + 0.5);
  }
  ctx.restore();
}

// ============================================================================
// 60 FPS TRANSPARENT OVERLAY ENGINE: NEON OPTICAL PULSES + STORM & LEAVES
// ============================================================================

interface NeonPulse {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  t: number; // 0..1
  speed: number; // fraction/sec
  dir: 1 | -1;
  color: string;
  glow: string;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

interface RainRipple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

interface LightningBolt {
  segments: Array<{ x1: number; y1: number; x2: number; y2: number; width: number }>;
  age: number;
  duration: number;
}

interface DriftingLeaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  flutterPhase: number;
  flutterFreq: number;
  color: string;
  veinColor: string;
}

export interface AtmosphereOverlayState {
  pulses: NeonPulse[];
  rain: RainDrop[];
  ripples: RainRipple[];
  leaves: DriftingLeaf[];
  bolt: LightningBolt | null;
  nextLightningTimer: number;
  windClock: number;
  initializedW: number;
  initializedH: number;
}

const LEAF_PALETTE: Array<[string, string]> = [
  ['#f59e0b', '#fde68a'], // warm autumn gold
  ['#ea580c', '#fed7aa'], // burnt terracotta
  ['#fb923c', '#ffedd5'], // amber maple
  ['#ef4444', '#fecaca'], // crimson leaf
  ['#d97706', '#fef3c7'], // ochre
];

export function createAtmosphereOverlayState(): AtmosphereOverlayState {
  return {
    pulses: [],
    rain: [],
    ripples: [],
    leaves: [],
    bolt: null,
    nextLightningTimer: 2.2, // first gentle distant flash shortly after toggling ON
    windClock: 0,
    initializedW: 0,
    initializedH: 0,
  };
}

/** Syncs optical light-pulse rails directly from the circuit's longest metal & poly traces */
export function syncNeonPulsesFromBoxes(
  state: AtmosphereOverlayState,
  boxes: LayoutBox[]
): void {
  const candidates: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    len: number;
    layer: LayerId;
  }> = [];

  for (const b of boxes) {
    if (
      b.layer !== 'metal1' &&
      b.layer !== 'metal2' &&
      b.layer !== 'metal3' &&
      b.layer !== 'metal4' &&
      b.layer !== 'poly'
    ) {
      continue;
    }
    const x1 = Math.min(b.x1, b.x2);
    const x2 = Math.max(b.x1, b.x2);
    const y1 = Math.min(b.y1, b.y2);
    const y2 = Math.max(b.y1, b.y2);
    const w = x2 - x1;
    const h = y2 - y1;
    const major = Math.max(w, h);
    const minor = Math.min(w, h);
    if (major < 8 || minor > 18) continue; // wires/rails only, not giant MIM plates
    if (w >= h) {
      const cy = (y1 + y2) * 0.5;
      candidates.push({ x1, y1: cy, x2, y2: cy, len: w, layer: b.layer });
    } else {
      const cx = (x1 + x2) * 0.5;
      candidates.push({ x1: cx, y1, x2: cx, y2, len: h, layer: b.layer });
    }
  }

  candidates.sort((a, b) => b.len - a.len);
  const picked = candidates.slice(0, 14);
  state.pulses = picked.map((seg, i) => {
    const isOrange = seg.layer === 'poly' || seg.layer === 'metal4' || i % 4 === 3;
    return {
      x1: seg.x1,
      y1: seg.y1,
      x2: seg.x2,
      y2: seg.y2,
      t: (i * 0.19) % 1,
      speed: Math.max(0.22, Math.min(0.75, 16 / Math.max(10, seg.len))),
      dir: i % 2 === 0 ? 1 : -1,
      color: isOrange ? '#ff9924' : '#00f5ff',
      glow: isOrange ? 'rgba(255, 138, 0, 0.34)' : 'rgba(0, 240, 255, 0.34)',
    };
  });
}

function buildBranchingBolt(w: number, h: number): LightningBolt {
  const onLeft = Math.random() < 0.5;
  const startX = onLeft ? w * (0.08 + Math.random() * 0.24) : w * (0.68 + Math.random() * 0.24);
  const startY = 0;
  const endX = startX + (Math.random() - 0.5) * w * 0.14;
  const endY = h * (0.28 + Math.random() * 0.26);

  const segments: LightningBolt['segments'] = [];
  const subdivide = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    depth: number,
    jitter: number,
    width: number
  ) => {
    if (depth <= 0) {
      segments.push({ x1, y1, x2, y2, width });
      return;
    }
    const mx = (x1 + x2) * 0.5 + (Math.random() - 0.5) * jitter;
    const my = (y1 + y2) * 0.5 + (Math.random() - 0.5) * jitter * 0.28;
    subdivide(x1, y1, mx, my, depth - 1, jitter * 0.54, width);
    subdivide(mx, my, x2, y2, depth - 1, jitter * 0.54, width);
    // Occasional graceful side fork
    if (depth === 3 && Math.random() < 0.72) {
      const bx = mx + (Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 48);
      const by = my + 32 + Math.random() * 58;
      subdivide(mx, my, bx, by, 2, jitter * 0.42, Math.max(0.8, width * 0.55));
    }
  };

  subdivide(startX, startY, endX, endY, 4, 52, 1.8);
  return { segments, age: 0, duration: 0.32 };
}

function ensureStormEntities(state: AtmosphereOverlayState, w: number, h: number): void {
  if (state.rain.length === 0 || Math.abs(state.initializedW - w) > 200 || Math.abs(state.initializedH - h) > 200) {
    state.initializedW = w;
    state.initializedH = h;
    state.rain = Array.from({ length: 36 }, () => ({
      x: Math.random() * (w + 140) - 70,
      y: Math.random() * h,
      len: 14 + Math.random() * 20,
      speed: 480 + Math.random() * 280,
      alpha: 0.13 + Math.random() * 0.17,
    }));
    state.leaves = Array.from({ length: 7 }, (_, i) => {
      const [color, veinColor] = LEAF_PALETTE[i % LEAF_PALETTE.length];
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        vx: 26 + Math.random() * 34,
        vy: 18 + Math.random() * 24,
        size: 6 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 1.4),
        flutterPhase: Math.random() * Math.PI * 2,
        flutterFreq: 2.0 + Math.random() * 1.8,
        color,
        veinColor,
      };
    });
  }
}

/** Advances both Neon Grid optical pulses and Storm & Leaves ambient weather by dt seconds */
export function stepAtmosphereOverlay(
  state: AtmosphereOverlayState,
  neonGridMode: boolean,
  stormMode: boolean,
  dt: number,
  w: number,
  h: number
): void {
  if (neonGridMode) {
    for (const p of state.pulses) {
      p.t += p.speed * dt * p.dir;
      if (p.t > 1) {
        p.t = 1;
        p.dir = -1;
      } else if (p.t < 0) {
        p.t = 0;
        p.dir = 1;
      }
    }
  }

  if (stormMode) {
    ensureStormEntities(state, w, h);
    state.windClock += dt;
    const windGust = 1 + 0.25 * Math.sin(state.windClock * 0.65);

    // 1. Slanted rain drops + subtle surface ripples
    const rainAngleX = 0.26 * windGust;
    for (const d of state.rain) {
      d.x += d.speed * rainAngleX * dt;
      d.y += d.speed * dt;
      if (d.y > h + 24 || d.x > w + 90) {
        if (state.ripples.length < 8 && Math.random() < 0.16) {
          state.ripples.push({
            x: 20 + Math.random() * Math.max(40, w - 40),
            y: 40 + Math.random() * Math.max(40, h - 80),
            r: 2,
            maxR: 12 + Math.random() * 10,
            alpha: 0.30,
          });
        }
        d.x = Math.random() * (w + 160) - 120;
        d.y = -16 - Math.random() * 40;
      }
    }

    for (let i = state.ripples.length - 1; i >= 0; i--) {
      const rp = state.ripples[i];
      rp.r += 24 * dt;
      rp.alpha *= Math.max(0, 1 - 2.4 * dt);
      if (rp.r >= rp.maxR || rp.alpha <= 0.02) {
        state.ripples.splice(i, 1);
      }
    }

    // 2. Occasional branching sky lightning (gentle, non-blinding double-flicker)
    if (state.bolt) {
      state.bolt.age += dt;
      if (state.bolt.age >= state.bolt.duration) {
        state.bolt = null;
        state.nextLightningTimer = 7.5 + Math.random() * 8.5;
      }
    } else {
      state.nextLightningTimer -= dt;
      if (state.nextLightningTimer <= 0) {
        state.bolt = buildBranchingBolt(w, h);
      }
    }

    // 3. Wind-swept tumbling autumn leaves
    for (const lf of state.leaves) {
      lf.flutterPhase += lf.flutterFreq * dt;
      lf.x += (lf.vx * windGust + Math.sin(lf.flutterPhase) * 18) * dt;
      lf.y += (lf.vy + Math.cos(lf.flutterPhase * 0.8) * 10) * dt;
      lf.rot += lf.vRot * dt;
      if (lf.x > w + 28 || lf.y > h + 28) {
        if (Math.random() < 0.55) {
          lf.x = -20;
          lf.y = Math.random() * h * 0.72;
        } else {
          lf.x = Math.random() * w * 0.78;
          lf.y = -20;
        }
      }
    }
  }
}

/** Renders Neon Grid optical pulses and/or Storm & Leaves onto the transparent overlay canvas */
export function renderAtmosphereOverlay(
  ctx: CanvasRenderingContext2D,
  state: AtmosphereOverlayState,
  neonGridMode: boolean,
  stormMode: boolean,
  isLightCanvas: boolean,
  panX: number,
  panY: number,
  zoom: number,
  w: number,
  h: number
): void {
  // 1. Neon Grid animated optical light-packets gliding along metal/poly traces
  if (neonGridMode && state.pulses.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const p of state.pulses) {
      const sx1 = panX + p.x1 * zoom;
      const sy1 = panY - p.y1 * zoom;
      const sx2 = panX + p.x2 * zoom;
      const sy2 = panY - p.y2 * zoom;
      if (
        Math.max(sx1, sx2) < -20 ||
        Math.min(sx1, sx2) > w + 20 ||
        Math.max(sy1, sy2) < -20 ||
        Math.min(sy1, sy2) > h + 20
      ) {
        continue;
      }
      const hx = sx1 + (sx2 - sx1) * p.t;
      const hy = sy1 + (sy2 - sy1) * p.t;
      const tailSpan = Math.min(0.24, 24 / Math.max(24, Math.hypot(sx2 - sx1, sy2 - sy1)));
      const tTail = Math.max(0, Math.min(1, p.t - tailSpan * p.dir));
      const tx = sx1 + (sx2 - sx1) * tTail;
      const ty = sy1 + (sy2 - sy1) * tTail;

      ctx.strokeStyle = p.glow;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(hx, hy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Storm & Leaves ambient weather overlay (rain, ripples, distant lightning & autumn leaves)
  if (stormMode) {
    ctx.save();

    // Soft cool sky flash during active lightning double-flicker (subtle 5.5% max — never harsh!)
    if (state.bolt) {
      const u = state.bolt.age / state.bolt.duration;
      const flicker =
        u < 0.28
          ? Math.sin((u / 0.28) * Math.PI)
          : u > 0.42 && u < 0.85
          ? 0.72 * Math.sin(((u - 0.42) / 0.43) * Math.PI)
          : 0;
      if (flicker > 0.02) {
        ctx.fillStyle = isLightCanvas
          ? `rgba(191, 219, 254, ${(flicker * 0.08).toFixed(3)})`
          : `rgba(186, 230, 253, ${(flicker * 0.06).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);

        // Branching lightning fork (2-pass luminous outer glow + bright white core)
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const seg of state.bolt.segments) {
          ctx.strokeStyle = `rgba(125, 211, 252, ${(flicker * 0.34).toFixed(3)})`;
          ctx.lineWidth = seg.width * 3.8;
          ctx.beginPath();
          ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
          ctx.stroke();

          ctx.strokeStyle = `rgba(248, 250, 252, ${(flicker * 0.92).toFixed(3)})`;
          ctx.lineWidth = seg.width;
          ctx.beginPath();
          ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
          ctx.stroke();
        }
      }
    }

    // Slanted rain streaks
    const rainRgb = isLightCanvas ? '71, 85, 105' : '165, 226, 255';
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.05;
    for (const d of state.rain) {
      ctx.strokeStyle = `rgba(${rainRgb}, ${d.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - d.len * 0.25, d.y - d.len);
      ctx.stroke();
    }

    // Expanding raindrop ripples
    ctx.lineWidth = 1;
    for (const rp of state.ripples) {
      ctx.strokeStyle = `rgba(${rainRgb}, ${rp.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Wind-swept botanical autumn leaves
    for (const lf of state.leaves) {
      ctx.save();
      ctx.translate(lf.x, lf.y);
      ctx.rotate(lf.rot);
      const tilt = 0.45 + 0.55 * Math.abs(Math.cos(lf.flutterPhase));
      ctx.scale(1, tilt);
      const s = lf.size;
      ctx.globalAlpha = isLightCanvas ? 0.78 : 0.72;
      ctx.fillStyle = lf.color;
      ctx.beginPath();
      ctx.moveTo(-s, 0);
      ctx.quadraticCurveTo(0, -s * 0.78, s, 0);
      ctx.quadraticCurveTo(0, s * 0.78, -s, 0);
      ctx.closePath();
      ctx.fill();

      // Delicate midrib vein + stem
      ctx.strokeStyle = lf.veinColor;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(-s * 1.18, 0);
      ctx.lineTo(s * 0.75, 0);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}
