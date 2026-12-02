/**
 * ============================================================================
 * EXPERIMENTAL REMOVABLE MODULE: High-Performance Granular Silicon Arcade FX
 * ============================================================================
 * Engineered for 60 FPS even on 5,000+ shape SoCs / 4-bit ALUs:
 *   - Renders on a dedicated transparent overlay <canvas> -> ZERO React
 *     re-renders and ZERO redraws of the main VLSI layout canvas!
 *   - Routes cached ONLY when mosfets/nets/simResult change (never per-frame).
 *   - Viewport frustum culling (spawns & draws only inside visible screen).
 *   - Zero Canvas2D `shadowBlur` (uses cheap crisp alpha halos -> 5-10x faster).
 *   - Hard particle/critter budgets + auto-sleep at 0% CPU when idle or tab hidden.
 *   - Dust puffs fire ONLY on fresh placement & erase (never while dragging/moving!).
 * ============================================================================
 */

import { DrcViolation, ExtractedMosfet, ExtractedNet, LayoutBox, Rect } from '../types/vlsi';
import { SimResult } from './quickSim';

export interface ArcadeFxSettings {
  enabled: boolean;
  dustPuffs: boolean;
  critters: boolean;
  soundFx: boolean;
  mosfetBirth: boolean;
  shortSparks: boolean;
  celebrations: boolean;
}

export const DEFAULT_ARCADE_FX_SETTINGS: ArcadeFxSettings = {
  enabled: false,
  dustPuffs: true,
  critters: true,
  soundFx: true,
  mosfetBirth: true,
  shortSparks: true,
  celebrations: true,
};

export interface DustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  maxAge: number;
  kind: 'cloud' | 'spark' | 'poof_ring' | 'bonk' | 'smoke';
  color: string;
  rotation: number;
}

export interface PlopHighlight {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
  maxAge: number;
  color: string;
  isViaSnap: boolean;
}

export interface FloatingCallout {
  x: number;
  y: number;
  text: string;
  color: string;
  bgColor: string;
  age: number;
  maxAge: number;
  screenSpace?: boolean;
}

export interface ConfettiPiece {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rot: number;
  vRot: number;
  age: number;
  maxAge: number;
}

export type CritterKind = 'pullup' | 'pulldown' | 'scout_bonk' | 'short_panic';

export interface CritterRoute {
  kind: CritterKind;
  path: Array<{ x: number; y: number }>;
  badge: string;
  /** Route bounding box in lambda for fast O(1) viewport frustum culling */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface CarrierCritter {
  id: number;
  kind: CritterKind;
  path: Array<{ x: number; y: number }>;
  segIdx: number;
  segT: number;
  speed: number;
  walkPhase: number;
  bonkTimer: number;
  hasBonked: boolean;
  scale: number;
  badge: string;
  stepDustAccum: number;
}

export interface ArcadeFxState {
  puffs: DustPuff[];
  plops: PlopHighlight[];
  callouts: FloatingCallout[];
  confetti: ConfettiPiece[];
  critters: CarrierCritter[];
  /** Cached physical routes (rebuilt ONLY on netlist/sim changes — O(1) during animation!) */
  cachedRoutes: CritterRoute[];
  /** Cached SHORT.* violation centers for O(1) short-circuit smoke */
  cachedShortPoints: Array<{ x: number; y: number }>;
  nextCritterId: number;
  spawnAccum: number;
  shortSmokeAccum: number;
  lastShortBuzzMs: number;
  prevBoxIds: Map<string, { rect: Rect; layer: string }>;
  prevMosStates: Map<string, 'ON' | 'OFF'>;
  prevVoltages: Map<string, number>;
  prevMosChannels: Array<{ type: 'nmos' | 'pmos'; bbox: Rect }>;
  prevDrcCount: number | null;
  prevLvsStatus: string | null;
  /** True right after any switch flip -> launches a fresh critter wave from t=0 immediately! */
  pendingWaveBurst: boolean;
  initialized: boolean;
}

const MAX_PUFFS = 72;
const MAX_PLOPS = 14;
const MAX_CONFETTI = 48;
const MAX_CACHED_ROUTES = 24;

export function createArcadeFxState(): ArcadeFxState {
  return {
    puffs: [],
    plops: [],
    callouts: [],
    confetti: [],
    critters: [],
    cachedRoutes: [],
    cachedShortPoints: [],
    nextCritterId: 1,
    spawnAccum: 0,
    shortSmokeAccum: 0,
    lastShortBuzzMs: 0,
    prevBoxIds: new Map(),
    prevMosStates: new Map(),
    prevVoltages: new Map(),
    prevMosChannels: [],
    prevDrcCount: null,
    prevLvsStatus: null,
    pendingWaveBurst: false,
    initialized: false,
  };
}

// ============================================================================
// PURE WEBAUDIO TACTILE SYNTH FOLEY (Zero external sound assets!)
// ============================================================================

let sharedAudioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!sharedAudioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export type ArcadeSoundKind =
  | 'place'
  | 'snap_via'
  | 'erase'
  | 'switch_on'
  | 'switch_off'
  | 'mosfet_born'
  | 'celebrate'
  | 'short_buzz';

export function playArcadeSound(kind: ArcadeSoundKind): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  try {
    if (kind === 'place') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(185, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.055);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (kind === 'snap_via') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.042);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (kind === 'erase') {
      const bufSize = Math.floor(ctx.sampleRate * 0.09);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1050, now);
      filter.frequency.exponentialRampToValueAtTime(360, now + 0.085);
      filter.Q.value = 1.4;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
    } else if (kind === 'switch_on' || kind === 'switch_off') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const f0 = kind === 'switch_on' ? 1480 : 920;
      const f1 = kind === 'switch_on' ? 760 : 480;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + 0.018);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.025);
    } else if (kind === 'mosfet_born') {
      [523.25, 783.99].forEach((freq, i) => {
        const t0 = now + i * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.075, t0 + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.15);
      });
    } else if (kind === 'celebrate') {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const t0 = now + i * 0.065;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.075, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.26);
      });
    } else if (kind === 'short_buzz') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.linearRampToValueAtTime(95, now + 0.09);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    }
  } catch {
    // Ignore audio context restrictions gracefully
  }
}

// ============================================================================
// PARTICLE SPAWNERS (PLACE, ERASE & DROP-ON-RELEASE — NEVER MID-DRAG!)
// ============================================================================

export function triggerArcadeDropPuff(
  state: ArcadeFxState,
  settings: ArcadeFxSettings,
  rects: Rect[]
): void {
  if (!settings.enabled || rects.length === 0) return;
  if (settings.dustPuffs) {
    if (rects.length <= 2) {
      for (const r of rects) {
        spawnBoxDustPuff(state, r, 'place', false);
      }
    } else {
      let x1 = Infinity;
      let y1 = Infinity;
      let x2 = -Infinity;
      let y2 = -Infinity;
      for (const r of rects) {
        x1 = Math.min(x1, r.x1, r.x2);
        y1 = Math.min(y1, r.y1, r.y2);
        x2 = Math.max(x2, r.x1, r.x2);
        y2 = Math.max(y2, r.y1, r.y2);
      }
      if (Number.isFinite(x1)) {
        spawnBoxDustPuff(state, { x1, y1, x2, y2 }, 'place', false);
      }
    }
  }
  if (settings.soundFx) {
    playArcadeSound('place');
  }
}

export function spawnBoxDustPuff(
  state: ArcadeFxState,
  rect: Rect,
  mode: 'place' | 'erase',
  isViaOrContact = false
): void {
  const x1 = Math.min(rect.x1, rect.x2);
  const x2 = Math.max(rect.x1, rect.x2);
  const y1 = Math.min(rect.y1, rect.y2);
  const y2 = Math.max(rect.y1, rect.y2);
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const w = Math.max(2, x2 - x1);
  const h = Math.max(2, y2 - y1);

  state.puffs.push({
    x: cx,
    y: cy,
    vx: 0,
    vy: 0,
    radius: Math.max(1.2, Math.min(4.8, Math.max(w, h) * 0.42)),
    age: 0,
    maxAge: isViaOrContact ? 0.34 : 0.36,
    kind: 'poof_ring',
    color: mode === 'erase' ? '#fda4af' : isViaOrContact ? '#38bdf8' : '#ffffff',
    rotation: 0,
  });

  if (mode === 'place') {
    state.plops.push({
      x1,
      y1,
      x2,
      y2,
      age: 0,
      maxAge: isViaOrContact ? 0.32 : 0.25,
      color: isViaOrContact ? '#7dd3fc' : '#ffffff',
      isViaSnap: isViaOrContact,
    });
  }

  const cloudCount = isViaOrContact ? 6 : 8;
  for (let i = 0; i < cloudCount; i++) {
    const angle = (i / cloudCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
    const edgeX = cx + Math.cos(angle) * (w * 0.46);
    const edgeY = cy + Math.sin(angle) * (h * 0.46);
    const speed = (mode === 'erase' ? 4.0 : 5.2) + Math.random() * 4.0;
    state.puffs.push({
      x: edgeX,
      y: edgeY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed + 1.1,
      radius: 0.9 + Math.random() * 1.0,
      age: 0,
      maxAge: 0.4 + Math.random() * 0.22,
      kind: 'cloud',
      color: mode === 'erase' ? '#f1f5f9' : '#ffffff',
      rotation: Math.random() * Math.PI * 2,
    });
  }

  if (mode === 'place') {
    const sparkN = isViaOrContact ? 5 : 3;
    for (let i = 0; i < sparkN; i++) {
      const angle = (i / sparkN) * Math.PI * 2 + Math.random() * 0.4;
      const speed = (isViaOrContact ? 8.2 : 6.8) + Math.random() * 4.2;
      state.puffs.push({
        x: cx + Math.cos(angle) * (w * 0.35),
        y: cy + Math.sin(angle) * (h * 0.35),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + 1.8,
        radius: 0.52 + Math.random() * 0.3,
        age: 0,
        maxAge: 0.36 + Math.random() * 0.14,
        kind: 'spark',
        color: i % 2 === 0 ? '#fde047' : '#38bdf8',
        rotation: Math.random() * Math.PI,
      });
    }
  }

  if (state.puffs.length > MAX_PUFFS) state.puffs.splice(0, state.puffs.length - MAX_PUFFS);
  if (state.plops.length > MAX_PLOPS) state.plops.splice(0, state.plops.length - MAX_PLOPS);
}

export function spawnPointPuff(
  state: ArcadeFxState,
  x: number,
  y: number,
  color: string,
  kind: 'cloud' | 'spark' | 'bonk' | 'smoke' = 'cloud',
  count = 3
): void {
  for (let i = 0; i < count; i++) {
    const angle =
      kind === 'smoke'
        ? Math.PI * 0.5 + (Math.random() - 0.5) * 0.9
        : (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.6;
    const speed =
      kind === 'smoke'
        ? 3.0 + Math.random() * 2.2
        : kind === 'bonk'
        ? 4.2 + Math.random() * 2.6
        : 2.4 + Math.random() * 2.8;
    state.puffs.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed + (kind === 'smoke' ? 1.6 : 0.9),
      radius: kind === 'spark' ? 0.5 : kind === 'smoke' ? 0.78 + Math.random() * 0.65 : 0.68 + Math.random() * 0.45,
      age: 0,
      maxAge: kind === 'smoke' ? 0.8 + Math.random() * 0.3 : kind === 'bonk' ? 0.34 : 0.36 + Math.random() * 0.14,
      kind,
      color,
      rotation: Math.random() * Math.PI,
    });
  }
  if (state.puffs.length > MAX_PUFFS) state.puffs.splice(0, state.puffs.length - MAX_PUFFS);
}

const SILICON_CONFETTI_COLORS = [
  '#22c55e',
  '#ef4444',
  '#3b82f6',
  '#a855f7',
  '#f59e0b',
  '#38bdf8',
  '#fde047',
];

export function spawnCelebrationConfetti(
  state: ArcadeFxState,
  bannerText: string,
  accentColor: string
): void {
  for (let i = 0; i < 32; i++) {
    const angle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.5;
    const speed = 0.24 + Math.random() * 0.4;
    state.confetti.push({
      nx: 0.5 + (Math.random() - 0.5) * 0.16,
      ny: 0.16 + Math.random() * 0.05,
      vx:
        Math.cos(angle) * speed * (Math.random() < 0.5 ? 1 : -1) * 0.65 +
        (Math.random() - 0.5) * 0.35,
      vy: -0.18 - Math.random() * 0.22,
      w: 5 + Math.random() * 5,
      h: 3 + Math.random() * 3,
      color: SILICON_CONFETTI_COLORS[i % SILICON_CONFETTI_COLORS.length],
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 10,
      age: 0,
      maxAge: 1.3 + Math.random() * 0.5,
    });
  }
  state.callouts.push({
    x: 0.5,
    y: 0.17,
    text: bannerText,
    color: accentColor,
    bgColor: 'rgba(15, 23, 42, 0.9)',
    age: 0,
    maxAge: 1.4,
    screenSpace: true,
  });
  if (state.confetti.length > MAX_CONFETTI) {
    state.confetti.splice(0, state.confetti.length - MAX_CONFETTI);
  }
}

// ============================================================================
// CACHED PHYSICAL CONDUCTOR PATH BUILDER (RUNS ONLY ON CIRCUIT/SIM CHANGE!)
// ============================================================================

interface NetAnchor {
  net: ExtractedNet;
  cx: number;
  cy: number;
  rects: Rect[];
}

function rectCenter(r: Rect): { x: number; y: number } {
  return { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 };
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function segmentIntersectsRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: Rect,
  pad = 0.05
): boolean {
  const x1 = Math.min(r.x1, r.x2) - pad;
  const x2 = Math.max(r.x1, r.x2) + pad;
  const y1 = Math.min(r.y1, r.y2) - pad;
  const y2 = Math.max(r.y1, r.y2) + pad;
  if (Math.max(ax, bx) < x1 || Math.min(ax, bx) > x2) return false;
  if (Math.max(ay, by) < y1 || Math.min(ay, by) > y2) return false;
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, ax - x1) &&
    clip(dx, x2 - ax) &&
    clip(-dy, ay - y1) &&
    clip(dy, y2 - ay)
  );
}

function segmentHitsAnyRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rects: Rect[],
  pad = 0.05
): Rect | null {
  for (const r of rects) {
    if (segmentIntersectsRect(ax, ay, bx, by, r, pad)) return r;
  }
  return null;
}

function pointInsideAnyRect(x: number, y: number, rects: Rect[], pad = 0.05): boolean {
  for (const r of rects) {
    const x1 = Math.min(r.x1, r.x2) - pad;
    const x2 = Math.max(r.x1, r.x2) + pad;
    const y1 = Math.min(r.y1, r.y2) - pad;
    const y2 = Math.max(r.y1, r.y2) + pad;
    if (x >= x1 && x <= x2 && y >= y1 && y <= y2) return true;
  }
  return false;
}

function pathHitsAnyRect(pts: Array<{ x: number; y: number }>, rects: Rect[], pad = 0.05): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    if (segmentHitsAnyRect(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, rects, pad)) {
      return true;
    }
  }
  return false;
}

function appendManhattanWaypoints(
  pts: Array<{ x: number; y: number }>,
  toX: number,
  toY: number,
  preferHorizontalFirst: boolean,
  avoidRects: Rect[] = []
): void {
  if (pts.length === 0) {
    pts.push({ x: toX, y: toY });
    return;
  }
  const prev = pts[pts.length - 1];
  const dx = Math.abs(toX - prev.x);
  const dy = Math.abs(toY - prev.y);
  if (dx < 0.3 && dy < 0.3) return;

  if (avoidRects.length === 0) {
    if (dx >= 0.6 && dy >= 0.6) {
      if (preferHorizontalFirst) pts.push({ x: toX, y: prev.y });
      else pts.push({ x: prev.x, y: toY });
    }
    pts.push({ x: toX, y: toY });
    return;
  }

  // Test L-bend orders to pick a clean route around any OFF transistor channel!
  const hCorner = { x: toX, y: prev.y };
  const vCorner = { x: prev.x, y: toY };
  const candidates: Array<Array<{ x: number; y: number }>> =
    dx < 0.6 || dy < 0.6
      ? [[prev, { x: toX, y: toY }]]
      : preferHorizontalFirst
      ? [
          [prev, hCorner, { x: toX, y: toY }],
          [prev, vCorner, { x: toX, y: toY }],
        ]
      : [
          [prev, vCorner, { x: toX, y: toY }],
          [prev, hCorner, { x: toX, y: toY }],
        ];

  for (const cand of candidates) {
    if (!pathHitsAnyRect(cand, avoidRects, 0.08)) {
      for (let i = 1; i < cand.length; i++) pts.push(cand[i]);
      return;
    }
  }

  // Fallback: detour cleanly around the blocking OFF channel's nearest outside edge!
  const blocker = segmentHitsAnyRect(prev.x, prev.y, toX, toY, avoidRects, 0.08)
    ?? segmentHitsAnyRect(prev.x, prev.y, hCorner.x, hCorner.y, avoidRects, 0.08)
    ?? segmentHitsAnyRect(hCorner.x, hCorner.y, toX, toY, avoidRects, 0.08);

  if (blocker) {
    const bx1 = Math.min(blocker.x1, blocker.x2) - 1.6;
    const bx2 = Math.max(blocker.x1, blocker.x2) + 1.6;
    const by1 = Math.min(blocker.y1, blocker.y2) - 1.6;
    const by2 = Math.max(blocker.y1, blocker.y2) + 1.6;
    const detours: Array<Array<{ x: number; y: number }>> = [
      [prev, { x: prev.x, y: by2 }, { x: toX, y: by2 }, { x: toX, y: toY }],
      [prev, { x: prev.x, y: by1 }, { x: toX, y: by1 }, { x: toX, y: toY }],
      [prev, { x: bx1, y: prev.y }, { x: bx1, y: toY }, { x: toX, y: toY }],
      [prev, { x: bx2, y: prev.y }, { x: bx2, y: toY }, { x: toX, y: toY }],
    ];
    let bestDetour: Array<{ x: number; y: number }> | null = null;
    let bestLen = Infinity;
    for (const d of detours) {
      if (!pathHitsAnyRect(d, avoidRects, 0.08)) {
        let len = 0;
        for (let i = 0; i < d.length - 1; i++) {
          len += Math.hypot(d[i + 1].x - d[i].x, d[i + 1].y - d[i].y);
        }
        if (len < bestLen) {
          bestLen = len;
          bestDetour = d;
        }
      }
    }
    if (bestDetour) {
      for (let i = 1; i < bestDetour.length; i++) pts.push(bestDetour[i]);
      return;
    }
  }

  if (dx >= 0.6 && dy >= 0.6) {
    if (preferHorizontalFirst) pts.push(hCorner);
    else pts.push(vCorner);
  }
  pts.push({ x: toX, y: toY });
}

function rectsTouch(a: Rect, b: Rect, eps = 0.25): boolean {
  const ax1 = Math.min(a.x1, a.x2);
  const ax2 = Math.max(a.x1, a.x2);
  const ay1 = Math.min(a.y1, a.y2);
  const ay2 = Math.max(a.y1, a.y2);
  const bx1 = Math.min(b.x1, b.x2);
  const bx2 = Math.max(b.x1, b.x2);
  const by1 = Math.min(b.y1, b.y2);
  const by2 = Math.max(b.y1, b.y2);
  return ax1 <= bx2 + eps && ax2 >= bx1 - eps && ay1 <= by2 + eps && ay2 >= by1 - eps;
}

/**
 * Walks along a net's actual physical Metal/Diffusion rectangles via fast tile-BFS!
 * Keeps critters physically ON real wires and prevents blind shortcuts across OFF transistors.
 */
function appendNetWirePath(
  pts: Array<{ x: number; y: number }>,
  anchor: NetAnchor,
  toX: number,
  toY: number,
  avoidRects: Rect[]
): void {
  if (pts.length === 0) {
    pts.push({ x: toX, y: toY });
    return;
  }
  const fromPt = pts[pts.length - 1];
  if (Math.hypot(toX - fromPt.x, toY - fromPt.y) < 0.6) {
    pts.push({ x: toX, y: toY });
    return;
  }

  // Filter tiles to local region around (fromPt -> toPt) so even giant SoC power rails stay <= 48 tiles!
  let tiles = anchor.rects;
  if (tiles.length > 48) {
    const pad = 28;
    const lx1 = Math.min(fromPt.x, toX) - pad;
    const lx2 = Math.max(fromPt.x, toX) + pad;
    const ly1 = Math.min(fromPt.y, toY) - pad;
    const ly2 = Math.max(fromPt.y, toY) + pad;
    const local = tiles.filter((r) => {
      const rx1 = Math.min(r.x1, r.x2);
      const rx2 = Math.max(r.x1, r.x2);
      const ry1 = Math.min(r.y1, r.y2);
      const ry2 = Math.max(r.y1, r.y2);
      return rx2 >= lx1 && rx1 <= lx2 && ry2 >= ly1 && ry1 <= ly2;
    });
    tiles = local.length > 0 ? sampleUniform(local, 48) : sampleUniform(tiles, 48);
  }

  if (tiles.length <= 1) {
    appendManhattanWaypoints(pts, toX, toY, true, avoidRects);
    return;
  }

  const distToTile = (r: Rect, px: number, py: number): number => {
    const x1 = Math.min(r.x1, r.x2);
    const x2 = Math.max(r.x1, r.x2);
    const y1 = Math.min(r.y1, r.y2);
    const y2 = Math.max(r.y1, r.y2);
    const cx = Math.max(x1, Math.min(x2, px));
    const cy = Math.max(y1, Math.min(y2, py));
    return distSq(cx, cy, px, py);
  };

  let startIdx = 0;
  let goalIdx = 0;
  let bestStart = Infinity;
  let bestGoal = Infinity;
  for (let i = 0; i < tiles.length; i++) {
    const ds = distToTile(tiles[i], fromPt.x, fromPt.y);
    if (ds < bestStart) {
      bestStart = ds;
      startIdx = i;
    }
    const dg = distToTile(tiles[i], toX, toY);
    if (dg < bestGoal) {
      bestGoal = dg;
      goalIdx = i;
    }
  }

  if (startIdx === goalIdx) {
    appendManhattanWaypoints(pts, toX, toY, true, avoidRects);
    return;
  }

  // Tiny BFS over touching conductor tiles
  const parent = new Int32Array(tiles.length).fill(-1);
  const visited = new Uint8Array(tiles.length);
  const queue: number[] = [startIdx];
  visited[startIdx] = 1;
  let head = 0;
  let found = false;

  while (head < queue.length) {
    const u = queue[head++];
    if (u === goalIdx) {
      found = true;
      break;
    }
    for (let v = 0; v < tiles.length; v++) {
      if (visited[v]) continue;
      if (rectsTouch(tiles[u], tiles[v], 0.3)) {
        visited[v] = 1;
        parent[v] = u;
        queue.push(v);
      }
    }
  }

  if (!found) {
    appendManhattanWaypoints(pts, toX, toY, true, avoidRects);
    return;
  }

  // Reconstruct tile sequence and step through shared overlap midpoints (stays physically inside metal!)
  const tileChain: number[] = [];
  let cur = goalIdx;
  while (cur !== -1) {
    tileChain.push(cur);
    cur = parent[cur];
  }
  tileChain.reverse();

  for (let i = 0; i < tileChain.length - 1; i++) {
    const a = tiles[tileChain[i]];
    const b = tiles[tileChain[i + 1]];
    const ox1 = Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2));
    const ox2 = Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2));
    const oy1 = Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2));
    const oy2 = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2));
    const jx = (ox1 + ox2) / 2;
    const jy = (oy1 + oy2) / 2;
    if (!pointInsideAnyRect(jx, jy, avoidRects, 0.08)) {
      appendManhattanWaypoints(pts, jx, jy, true, avoidRects);
    }
  }

  appendManhattanWaypoints(pts, toX, toY, true, avoidRects);
}

function finalizeRoute(
  kind: CritterKind,
  path: Array<{ x: number; y: number }>,
  badge: string
): CritterRoute {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of path) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { kind, path, badge, minX, maxX, minY, maxY };
}

function closestPointOnNet(
  anchor: NetAnchor,
  rx: number,
  ry: number,
  avoidRects: Rect[] = []
): { x: number; y: number } {
  let best = { x: anchor.cx, y: anchor.cy };
  let bestD = Infinity;
  // Cap per-net tile scan to 32 tiles for O(1) worst-case on massive power meshes
  const step = Math.max(1, Math.floor(anchor.rects.length / 32));
  for (let i = 0; i < anchor.rects.length; i += step) {
    const r = anchor.rects[i];
    const x1 = Math.min(r.x1, r.x2);
    const x2 = Math.max(r.x1, r.x2);
    const y1 = Math.min(r.y1, r.y2);
    const y2 = Math.max(r.y1, r.y2);
    const px = Math.max(x1 + 0.35, Math.min(x2 - 0.35, rx));
    const py = Math.max(y1 + 0.35, Math.min(y2 - 0.35, ry));
    if (avoidRects.length > 0 && pointInsideAnyRect(px, py, avoidRects, 0.1)) continue;
    const d = distSq(px, py, rx, ry);
    if (d < bestD) {
      bestD = d;
      best = { x: px, y: py };
    }
  }
  return best;
}

function runwayPointOnNet(
  anchor: NetAnchor,
  rx: number,
  ry: number,
  preferTopOrBottom: 'top' | 'bottom' | 'any',
  avoidRects: Rect[] = []
): { x: number; y: number } {
  if (anchor.rects.length === 0) return { x: anchor.cx, y: anchor.cy };
  let best = { x: anchor.cx, y: anchor.cy };
  let bestScore = -Infinity;
  const step = Math.max(1, Math.floor(anchor.rects.length / 28));
  for (let i = 0; i < anchor.rects.length; i += step) {
    const c = rectCenter(anchor.rects[i]);
    if (avoidRects.length > 0 && pointInsideAnyRect(c.x, c.y, avoidRects, 0.25)) continue;
    const dist = Math.sqrt(distSq(c.x, c.y, rx, ry));
    // Prefer nearby conductor tiles (within 18λ) so critters don't leap across distant branches
    let score = Math.min(dist, 16) - Math.max(0, dist - 22) * 0.4;
    if (preferTopOrBottom === 'top') score += c.y * 0.15;
    if (preferTopOrBottom === 'bottom') score -= c.y * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function sampleUniform<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  if (limit <= 0) return [];
  const out: T[] = [];
  const step = items.length / limit;
  for (let i = 0; i < limit; i++) {
    out.push(items[Math.min(items.length - 1, Math.floor(i * step))]);
  }
  return out;
}

function buildChainPolyline(
  netChain: string[],
  mosChain: ExtractedMosfet[],
  anchors: Map<string, NetAnchor>,
  startPref: 'top' | 'bottom' | 'any',
  endPref: 'top' | 'bottom' | 'any',
  offBboxes: Rect[]
): Array<{ x: number; y: number }> {
  if (netChain.length < 2 || mosChain.length === 0) return [];
  const firstA = anchors.get(netChain[0]);
  const lastA = anchors.get(netChain[netChain.length - 1]);
  if (!firstA || !lastA) return [];

  const firstCh = rectCenter(mosChain[0].channelBbox);
  const pts: Array<{ x: number; y: number }> = [
    runwayPointOnNet(firstA, firstCh.x, firstCh.y, startPref, offBboxes),
  ];

  for (let i = 0; i < mosChain.length; i++) {
    const m = mosChain[i];
    const fromA = anchors.get(netChain[i]);
    const toA = anchors.get(netChain[i + 1]);
    if (!fromA || !toA) continue;
    const ch = rectCenter(m.channelBbox);
    const enterPt = closestPointOnNet(fromA, ch.x, ch.y, offBboxes);
    const exitPt = closestPointOnNet(toA, ch.x, ch.y, offBboxes);
    // Walk along the actual physical conductor tiles of fromA up to the ON transistor's source/drain
    appendNetWirePath(pts, fromA, enterPt.x, enterPt.y, offBboxes);
    // Cross strictly through THIS ON transistor's open channel
    appendManhattanWaypoints(pts, ch.x, ch.y, false, offBboxes);
    appendManhattanWaypoints(pts, exitPt.x, exitPt.y, false, offBboxes);
  }

  const lastCh = rectCenter(mosChain[mosChain.length - 1].channelBbox);
  const endPt = runwayPointOnNet(lastA, lastCh.x, lastCh.y, endPref, offBboxes);
  appendNetWirePath(pts, lastA, endPt.x, endPt.y, offBboxes);
  return pts;
}

function computeClosedGateStopPoint(
  m: ExtractedMosfet,
  fromAnchor: NetAnchor,
  offBboxes: Rect[]
): { x: number; y: number } {
  const ch = rectCenter(m.channelBbox);
  const enterPt = closestPointOnNet(fromAnchor, ch.x, ch.y, offBboxes);
  const halfW = Math.abs(m.channelBbox.x2 - m.channelBbox.x1) / 2;
  const halfH = Math.abs(m.channelBbox.y2 - m.channelBbox.y1) / 2;
  const dx = enterPt.x - ch.x;
  const dy = enterPt.y - ch.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 0.05 ? dx / len : 0;
  const uy = len > 0.05 ? dy / len : m.type === 'pmos' ? 1 : -1;
  // Strictly stop OUTSIDE the closed transistor's channelBbox (never cross an OFF gate!)
  const boxExtent = Math.abs(ux) * halfW + Math.abs(uy) * halfH;
  const standOff = boxExtent + 1.45;
  return len >= standOff
    ? enterPt
    : { x: ch.x + ux * standOff, y: ch.y + uy * standOff };
}

function buildCachedCritterRoutes(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  simResult?: SimResult | null,
  vdd = 1.8
): CritterRoute[] {
  if (mosfets.length === 0 || nets.length === 0) return [];

  const anchors = new Map<string, NetAnchor>();
  for (const n of nets) {
    const rects: Rect[] = n.tiles.length > 0 ? n.tiles : [];
    const sampleStep = Math.max(1, Math.floor(rects.length / 24));
    let sx = 0;
    let sy = 0;
    let cnt = 0;
    for (let i = 0; i < rects.length; i += sampleStep) {
      const c = rectCenter(rects[i]);
      sx += c.x;
      sy += c.y;
      cnt++;
    }
    anchors.set(n.name, {
      net: n,
      cx: cnt > 0 ? sx / cnt : 0,
      cy: cnt > 0 ? sy / cnt : 0,
      rects,
    });
  }

  const getV = (name: string): number => {
    if (simResult && name in simResult.nodeVoltages) return simResult.nodeVoltages[name];
    const a = anchors.get(name);
    if (a?.net.isSupply) return vdd;
    if (a?.net.isGround) return 0;
    return vdd * 0.5;
  };

  // STRICT CLOSED-GATE RULE:
  // When simResult is present, ONLY transistors with state === 'ON' are passable edges!
  // Any transistor with state === 'OFF' is a 100% impassable wall!
  const isMosOn = (m: ExtractedMosfet): boolean =>
    simResult ? simResult.mosfetStates[m.id] === 'ON' : true;

  const onPmosAdj = new Map<string, ExtractedMosfet[]>();
  const onNmosAdj = new Map<string, ExtractedMosfet[]>();
  const hasPmosOnNet = new Set<string>();
  const hasNmosOnNet = new Set<string>();
  const hasGateOnNet = new Set<string>();
  const hasOffPmosOnNet = new Set<string>();
  const hasOffNmosOnNet = new Set<string>();
  const offMos: ExtractedMosfet[] = [];

  const pushAdj = (map: Map<string, ExtractedMosfet[]>, net: string, m: ExtractedMosfet) => {
    let arr = map.get(net);
    if (!arr) {
      arr = [];
      map.set(net, arr);
    }
    arr.push(m);
  };

  for (const m of mosfets) {
    hasGateOnNet.add(m.gateNet);
    if (m.type === 'pmos') {
      hasPmosOnNet.add(m.sourceNet);
      hasPmosOnNet.add(m.drainNet);
      if (isMosOn(m)) {
        pushAdj(onPmosAdj, m.sourceNet, m);
        pushAdj(onPmosAdj, m.drainNet, m);
      } else {
        hasOffPmosOnNet.add(m.sourceNet);
        hasOffPmosOnNet.add(m.drainNet);
        offMos.push(m);
      }
    } else {
      hasNmosOnNet.add(m.sourceNet);
      hasNmosOnNet.add(m.drainNet);
      if (isMosOn(m)) {
        pushAdj(onNmosAdj, m.sourceNet, m);
        pushAdj(onNmosAdj, m.drainNet, m);
      } else {
        hasOffNmosOnNet.add(m.sourceNet);
        hasOffNmosOnNet.add(m.drainNet);
        offMos.push(m);
      }
    }
  }

  interface ChainNode {
    netChain: string[];
    mosChain: ExtractedMosfet[];
  }

  // 1. Multi-hop BFS from VDD supply nets strictly through ON PMOS transistors (max 4 series hops)
  const vddReach = new Map<string, ChainNode>();
  const pQueue: string[] = [];
  for (const n of nets) {
    if (n.isSupply) {
      vddReach.set(n.name, { netChain: [n.name], mosChain: [] });
      pQueue.push(n.name);
    }
  }
  let pHead = 0;
  while (pHead < pQueue.length) {
    const curNet = pQueue[pHead++];
    const curNode = vddReach.get(curNet)!;
    if (curNode.mosChain.length >= 4) continue;
    const edges = onPmosAdj.get(curNet);
    if (!edges) continue;
    for (const m of edges) {
      const nextNet = m.sourceNet === curNet ? m.drainNet : m.sourceNet;
      if (!nextNet || vddReach.has(nextNet)) continue;
      vddReach.set(nextNet, {
        netChain: [...curNode.netChain, nextNet],
        mosChain: [...curNode.mosChain, m],
      });
      pQueue.push(nextNet);
    }
  }

  // 2. Multi-hop BFS from GND nets strictly through ON NMOS transistors (max 4 series hops)
  const gndReach = new Map<string, ChainNode>();
  const nQueue: string[] = [];
  for (const n of nets) {
    if (n.isGround) {
      gndReach.set(n.name, { netChain: [n.name], mosChain: [] });
      nQueue.push(n.name);
    }
  }
  let nHead = 0;
  while (nHead < nQueue.length) {
    const curNet = nQueue[nHead++];
    const curNode = gndReach.get(curNet)!;
    if (curNode.mosChain.length >= 4) continue;
    const edges = onNmosAdj.get(curNet);
    if (!edges) continue;
    for (const m of edges) {
      const nextNet = m.sourceNet === curNet ? m.drainNet : m.sourceNet;
      if (!nextNet || gndReach.has(nextNet)) continue;
      gndReach.set(nextNet, {
        netChain: [...curNode.netChain, nextNet],
        mosChain: [...curNode.mosChain, m],
      });
      nQueue.push(nextNet);
    }
  }

  const shortCandidates: CritterRoute[] = [];
  const pullupCandidates: CritterRoute[] = [];
  const pulldownCandidates: CritterRoute[] = [];
  const bonkCandidates: CritterRoute[] = [];
  const shootThroughNets = new Set<string>();
  const allOffBboxes: Rect[] = offMos.map((m) => m.channelBbox);

  // Filter offBboxes to the local neighborhood of a polyline's endpoints -> O(1) even on 500-MOSFET SoCs!
  const localOffBboxesFor = (focusPts: Array<{ x: number; y: number }>, pad = 26): Rect[] => {
    if (allOffBboxes.length <= 16) return allOffBboxes;
    let x1 = Infinity;
    let x2 = -Infinity;
    let y1 = Infinity;
    let y2 = -Infinity;
    for (const p of focusPts) {
      if (p.x < x1) x1 = p.x;
      if (p.x > x2) x2 = p.x;
      if (p.y < y1) y1 = p.y;
      if (p.y > y2) y2 = p.y;
    }
    x1 -= pad;
    x2 += pad;
    y1 -= pad;
    y2 += pad;
    const out: Rect[] = [];
    for (const r of allOffBboxes) {
      if (Math.max(r.x1, r.x2) >= x1 && Math.min(r.x1, r.x2) <= x2 && Math.max(r.y1, r.y2) >= y1 && Math.min(r.y1, r.y2) <= y2) {
        out.push(r);
      }
    }
    return out;
  };

  // Identify pure intermediate series nodes (e.g. N_mid between series NMOS/PMOS) so we emit ONE
  // clean full chain (OUT -> MN1 -> MN2 -> GND) instead of duplicate partial chains!
  const vddParentNets = new Set<string>();
  for (const node of vddReach.values()) {
    for (let i = 1; i < node.netChain.length - 1; i++) {
      vddParentNets.add(node.netChain[i]);
    }
  }
  const gndParentNets = new Set<string>();
  for (const node of gndReach.values()) {
    for (let i = 1; i < node.netChain.length - 1; i++) {
      gndParentNets.add(node.netChain[i]);
    }
  }

  // Pre-collect & stride-sample lightweight chain descriptors BEFORE running tile-BFS polyline routing!
  const rawShortSpecs: Array<{ fullNets: string[]; fullMos: ExtractedMosfet[] }> = [];
  for (const [netName, pNode] of vddReach.entries()) {
    const nNode = gndReach.get(netName);
    if (!nNode) continue;
    if (pNode.mosChain.length === 0 && nNode.mosChain.length === 0) continue;
    shootThroughNets.add(netName);
    rawShortSpecs.push({
      fullNets: [...pNode.netChain, ...nNode.netChain.slice(0, -1).reverse()],
      fullMos: [...pNode.mosChain, ...[...nNode.mosChain].reverse()],
    });
  }

  const rawPullupSpecs: ChainNode[] = [];
  for (const [netName, pNode] of vddReach.entries()) {
    if (pNode.mosChain.length === 0 || shootThroughNets.has(netName)) continue;
    const a = anchors.get(netName);
    if (!a || a.net.isSupply || a.net.isGround) continue;
    const isOuterEndpoint =
      hasNmosOnNet.has(netName) ||
      hasGateOnNet.has(netName) ||
      a.net.isLabeled ||
      (!hasOffPmosOnNet.has(netName) && !vddParentNets.has(netName));
    if (!isOuterEndpoint) continue;
    rawPullupSpecs.push(pNode);
  }

  const rawPulldownSpecs: ChainNode[] = [];
  for (const [netName, nNode] of gndReach.entries()) {
    if (nNode.mosChain.length === 0 || shootThroughNets.has(netName)) continue;
    const a = anchors.get(netName);
    if (!a || a.net.isSupply || a.net.isGround) continue;
    const isOuterSource =
      hasPmosOnNet.has(netName) ||
      hasGateOnNet.has(netName) ||
      a.net.isLabeled ||
      (!hasOffNmosOnNet.has(netName) && !gndParentNets.has(netName));
    if (!isOuterSource) continue;
    rawPulldownSpecs.push(nNode);
  }

  // 3. Build sampled Shoot-Through polylines (max 6)
  for (const spec of sampleUniform(rawShortSpecs, 8)) {
    const focus = spec.fullMos.map((m) => rectCenter(m.channelBbox));
    const localOff = localOffBboxesFor(focus, 48);
    const pts = buildChainPolyline(spec.fullNets, spec.fullMos, anchors, 'top', 'bottom', localOff);
    if (pts.length >= 2 && !pathHitsAnyRect(pts, localOffBboxesFor(pts, 4), 0.04)) {
      shortCandidates.push(finalizeRoute('short_panic', pts, '!'));
      if (shortCandidates.length >= 6) break;
    }
  }

  // 4. Build sampled Pull-Up polylines (VDD -> ON PMOS chain -> driven output/load net)
  for (const pNode of sampleUniform(rawPullupSpecs, 16)) {
    const focus = pNode.mosChain.map((m) => rectCenter(m.channelBbox));
    const localOff = localOffBboxesFor(focus, 48);
    const pts = buildChainPolyline(pNode.netChain, pNode.mosChain, anchors, 'top', 'any', localOff);
    if (pts.length >= 2 && !pathHitsAnyRect(pts, localOffBboxesFor(pts, 4), 0.04)) {
      pullupCandidates.push(finalizeRoute('pullup', pts, '+'));
      if (pullupCandidates.length >= 12) break;
    }
  }

  // 5. Build sampled Pull-Down polylines (driven output/load net -> ON NMOS chain -> GND)
  for (const nNode of sampleUniform(rawPulldownSpecs, 16)) {
    const downNets = [...nNode.netChain].reverse();
    const downMos = [...nNode.mosChain].reverse();
    const focus = downMos.map((m) => rectCenter(m.channelBbox));
    const localOff = localOffBboxesFor(focus, 48);
    const pts = buildChainPolyline(downNets, downMos, anchors, 'any', 'bottom', localOff);
    if (pts.length >= 2 && !pathHitsAnyRect(pts, localOffBboxesFor(pts, 4), 0.04)) {
      pulldownCandidates.push(finalizeRoute('pulldown', pts, '-'));
      if (pulldownCandidates.length >= 12) break;
    }
  }

  // 6. Closed-Gate Barrier Scouts ('scout_bonk', sampled before routing!):
  //    Walk physically along conductor wires up to an OFF transistor (even through an upstream ON series
  //    transistor like NAND2 A=1,B=0!) and STOP STRICTLY OUTSIDE its closed channel -> BONK & reverse!
  for (const m of sampleUniform(offMos, 12)) {
    const aS = anchors.get(m.sourceNet);
    const aD = anchors.get(m.drainNet);
    if (!aS || !aD) continue;

    const sInVdd = vddReach.has(m.sourceNet);
    const dInVdd = vddReach.has(m.drainNet);
    const vS = getV(m.sourceNet);
    const vD = getV(m.drainNet);

    let approachNet: string | null = null;
    if (sInVdd && !dInVdd) approachNet = m.sourceNet;
    else if (dInVdd && !sInVdd) approachNet = m.drainNet;
    else if (vS >= vD && vS > vdd * 0.45) approachNet = m.sourceNet;
    else if (vD > vS && vD > vdd * 0.45) approachNet = m.drainNet;

    let preMos: ExtractedMosfet | null = null;
    let preOriginNet: string | null = null;
    if (!approachNet && m.type === 'nmos') {
      for (const sideNet of [m.sourceNet, m.drainNet]) {
        const adjOn = onNmosAdj.get(sideNet);
        if (!adjOn) continue;
        for (const upM of adjOn) {
          const otherNet = upM.sourceNet === sideNet ? upM.drainNet : upM.sourceNet;
          if (otherNet && (vddReach.has(otherNet) || getV(otherNet) > vdd * 0.55)) {
            approachNet = sideNet;
            preMos = upM;
            preOriginNet = otherNet;
            break;
          }
        }
        if (approachNet) break;
      }
    }
    if (!approachNet) continue;

    const approachAnchor = anchors.get(approachNet);
    if (!approachAnchor) continue;
    const focus = [rectCenter(m.channelBbox)];
    if (preMos) focus.push(rectCenter(preMos.channelBbox));
    const localOff = localOffBboxesFor(focus, 48);
    const stopPt = computeClosedGateStopPoint(m, approachAnchor, localOff);
    let pts: Array<{ x: number; y: number }> = [];

    const vddNode = vddReach.get(approachNet);
    if (m.type === 'pmos' && vddNode && vddNode.mosChain.length >= 1) {
      pts = buildChainPolyline(vddNode.netChain, vddNode.mosChain, anchors, 'top', 'any', localOff);
      if (pts.length > 1) pts.pop();
      appendNetWirePath(pts, approachAnchor, stopPt.x, stopPt.y, localOff);
    } else if (preMos && preOriginNet && anchors.has(preOriginNet)) {
      pts = buildChainPolyline([preOriginNet, approachNet], [preMos], anchors, 'any', 'any', localOff);
      if (pts.length > 1) pts.pop();
      appendNetWirePath(pts, approachAnchor, stopPt.x, stopPt.y, localOff);
    } else {
      const startPt = runwayPointOnNet(
        approachAnchor,
        stopPt.x,
        stopPt.y,
        approachAnchor.net.isSupply ? 'top' : 'any',
        localOff
      );
      pts = [startPt];
      appendNetWirePath(pts, approachAnchor, stopPt.x, stopPt.y, localOff);
    }

    if (pts.length >= 2 && !pathHitsAnyRect(pts, localOffBboxesFor(pts, 4), 0.04)) {
      bonkCandidates.push(finalizeRoute('scout_bonk', pts, '?'));
      if (bonkCandidates.length >= 6) break;
    }
  }

  // Budget & uniformly sample across huge chips so we stay <= MAX_CACHED_ROUTES (24) at 60 FPS!
  const routes: CritterRoute[] = [];
  const pushSampled = (list: CritterRoute[], maxSlots: number) => {
    for (const r of sampleUniform(list, maxSlots)) {
      if (routes.length < MAX_CACHED_ROUTES) routes.push(r);
    }
  };

  pushSampled(shortCandidates, 6);
  const remainingForFlow = Math.max(0, MAX_CACHED_ROUTES - routes.length - Math.min(4, bonkCandidates.length));
  const halfFlow = Math.ceil(remainingForFlow / 2);
  const pQuota =
    pulldownCandidates.length === 0
      ? remainingForFlow
      : Math.min(pullupCandidates.length, Math.max(halfFlow, remainingForFlow - pulldownCandidates.length));
  const nQuota = Math.max(0, remainingForFlow - pQuota);
  pushSampled(pullupCandidates, pQuota);
  pushSampled(pulldownCandidates, nQuota);
  pushSampled(bonkCandidates, Math.max(0, MAX_CACHED_ROUTES - routes.length));

  return routes;
}

/**
 * Syncs circuit events & refreshes cached routes/short-points ONLY when layout/sim changes!
 * Dust puffs, MOSFET birth sparkles/popups, short buzz & celebrations wait until drag release
 * (`isInteracting === false`) — ZERO mid-drag spam when dragging Poly across Diffusion!
 */
export function syncArcadeEvents(
  state: ArcadeFxState,
  settings: ArcadeFxSettings,
  boxes: LayoutBox[],
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  simResult?: SimResult | null,
  drcViolations: DrcViolation[] = [],
  lvsStatus?: string,
  vdd = 1.8,
  isInteracting = false,
  transformRect?: (r: Rect) => Rect
): void {
  // While the user is actively dragging/resizing/stretching shapes, keep pre-drag snapshots frozen!
  // Evaluation (MOSFET birth at the exact transistor, DRC/LVS celebrations, routes) runs cleanly ONCE on mouseUp!
  if (isInteracting && state.initialized) {
    return;
  }

  const mapRect = (r: Rect): Rect => (transformRect ? transformRect(r) : r);
  const nextBoxIds = new Map<string, { rect: Rect; layer: string }>();
  for (const b of boxes) {
    nextBoxIds.set(b.id, {
      rect: { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 },
      layer: b.layer,
    });
  }
  const nextMosChannels = mosfets.map((m) => ({
    type: m.type,
    bbox: {
      x1: Math.min(m.channelBbox.x1, m.channelBbox.x2),
      y1: Math.min(m.channelBbox.y1, m.channelBbox.y2),
      x2: Math.max(m.channelBbox.x1, m.channelBbox.x2),
      y2: Math.max(m.channelBbox.y1, m.channelBbox.y2),
    },
  }));

  // Refresh cached routes & short-circuit points once per topology/sim change (never per-frame!)
  state.cachedRoutes = settings.critters
    ? buildCachedCritterRoutes(mosfets, nets, simResult, vdd)
    : [];
  state.cachedShortPoints = settings.shortSparks
    ? drcViolations
        .filter((v) => v.ruleCode.startsWith('SHORT'))
        .slice(0, 8)
        .map((v) => {
          const vb = mapRect(v.bbox);
          return {
            x: (vb.x1 + vb.x2) / 2,
            y: (vb.y1 + vb.y2) / 2,
          };
        })
    : [];

  if (!settings.critters && state.critters.length > 0) {
    state.critters = [];
  }

  if (state.initialized) {
    let hasOverlap = false;
    for (const b of boxes) {
      if (state.prevBoxIds.has(b.id)) {
        hasOverlap = true;
        break;
      }
    }
    const isBulkPresetSwap =
      state.prevBoxIds.size >= 4 && boxes.length >= 4 && !hasOverlap;

    if (isBulkPresetSwap) {
      // Clear stale FX from the previous circuit so critters & puffs immediately belong to the new chip
      state.critters = [];
      state.puffs = [];
      state.plops = [];
      state.callouts = [];
      state.pendingWaveBurst = true;
    } else {
      let addedCount = 0;
      let addedVia = false;
      let removedCount = 0;

      // ONLY newly placed boxes trigger dust puffs (existing IDs moving/dragging puff via drop-on-release!)
      for (const b of boxes) {
        if (!state.prevBoxIds.has(b.id)) {
          const isVia = b.layer === 'contact' || b.layer.startsWith('via');
          if (settings.dustPuffs && addedCount < 6) {
            spawnBoxDustPuff(state, b, 'place', isVia);
          }
          if (isVia) addedVia = true;
          addedCount++;
        }
      }

      // Erased / deleted boxes trigger soft exit poof
      for (const [oldId, oldEntry] of state.prevBoxIds.entries()) {
        if (!nextBoxIds.has(oldId)) {
          if (settings.dustPuffs && removedCount < 5) {
            spawnBoxDustPuff(state, oldEntry.rect, 'erase');
          }
          removedCount++;
        }
      }

      if (settings.soundFx) {
        if (addedCount > 0) playArcadeSound(addedVia ? 'snap_via' : 'place');
        else if (removedCount > 0) playArcadeSound('erase');
      }

      // Transistor Birth Sparkle & "+NMOS" / "+PMOS" callout right AT the newly formed channel!
      // Matches by SPATIAL channel geometry (never positional M1/M2/M3 index!) so renumbering
      // never pops a label on an unrelated transistor in the center of the canvas!
      if (settings.mosfetBirth || settings.soundFx) {
        // Detect rigid translations where BOTH poly and diffusion moved together by the exact same (dx, dy)
        const polyDeltas = new Set<string>();
        const diffDeltas = new Set<string>();
        for (const b of boxes) {
          const prev = state.prevBoxIds.get(b.id);
          if (!prev) continue;
          const dx = b.x1 - prev.rect.x1;
          const dy = b.y1 - prev.rect.y1;
          if (dx === 0 && dy === 0) continue;
          if (b.x2 - prev.rect.x2 !== dx || b.y2 - prev.rect.y2 !== dy) continue;
          const key = `${dx},${dy}`;
          if (b.layer === 'poly') polyDeltas.add(key);
          else if (b.layer === 'ndiff' || b.layer === 'pdiff') diffDeltas.add(key);
        }
        const rigidTransistorDeltas: Array<{ dx: number; dy: number }> = [];
        for (const key of polyDeltas) {
          if (diffDeltas.has(key)) {
            const [dx, dy] = key.split(',').map(Number);
            rigidTransistorDeltas.push({ dx, dy });
          }
        }

        const matchedPrev = new Uint8Array(state.prevMosChannels.length);
        const matchedCur = new Uint8Array(mosfets.length);

        const rectsOverlap = (a: Rect, b: Rect) =>
          Math.min(a.x2, b.x2) > Math.max(a.x1, b.x1) &&
          Math.min(a.y2, b.y2) > Math.max(a.y1, b.y1);

        // Pass 1: Match stationary or in-place resized existing transistors
        for (let i = 0; i < mosfets.length; i++) {
          const cur = nextMosChannels[i];
          for (let j = 0; j < state.prevMosChannels.length; j++) {
            if (matchedPrev[j]) continue;
            const prev = state.prevMosChannels[j];
            if (prev.type === cur.type && rectsOverlap(prev.bbox, cur.bbox)) {
              matchedPrev[j] = 1;
              matchedCur[i] = 1;
              break;
            }
          }
        }

        // Pass 2: Match rigidly moved existing transistors (poly + diff dragged together)
        if (rigidTransistorDeltas.length > 0) {
          for (let i = 0; i < mosfets.length; i++) {
            if (matchedCur[i]) continue;
            const cur = nextMosChannels[i];
            for (let j = 0; j < state.prevMosChannels.length; j++) {
              if (matchedPrev[j]) continue;
              const prev = state.prevMosChannels[j];
              if (prev.type !== cur.type) continue;
              const movedMatch = rigidTransistorDeltas.some(
                ({ dx, dy }) =>
                  Math.abs(prev.bbox.x1 + dx - cur.bbox.x1) <= 0.25 &&
                  Math.abs(prev.bbox.y1 + dy - cur.bbox.y1) <= 0.25 &&
                  Math.abs(prev.bbox.x2 + dx - cur.bbox.x2) <= 0.25 &&
                  Math.abs(prev.bbox.y2 + dy - cur.bbox.y2) <= 0.25
              );
              if (movedMatch) {
                matchedPrev[j] = 1;
                matchedCur[i] = 1;
                break;
              }
            }
          }
        }

        let bornCount = 0;
        for (let i = 0; i < mosfets.length; i++) {
          if (matchedCur[i]) continue;
          const m = mosfets[i];
          bornCount++;
          if (settings.mosfetBirth && bornCount <= 4) {
            const ch = mapRect(m.channelBbox);
            const cx = (ch.x1 + ch.x2) / 2;
            const cy = (ch.y1 + ch.y2) / 2;
            const topY = Math.max(ch.y1, ch.y2);
            spawnPointPuff(
              state,
              cx,
              cy,
              m.type === 'pmos' ? '#fbbf24' : '#34d399',
              'spark',
              6
            );
            state.callouts.push({
              x: cx,
              y: topY + 0.45,
              text: m.type === 'pmos' ? '⚡ +PMOS' : '⚡ +NMOS',
              color: m.type === 'pmos' ? '#fde047' : '#6ee7b7',
              bgColor: 'rgba(15, 23, 42, 0.92)',
              age: 0,
              maxAge: 1.25,
            });
          }
        }
        if (bornCount > 0 && settings.soundFx) playArcadeSound('mosfet_born');
      }

      // MOSFET switch flip sparks, relay click-clack & INSTANT fresh-wave critter restart!
      if (simResult) {
        let flippedOn = false;
        let flippedOff = false;
        let sparkBudget = 0;
        for (const m of mosfets) {
          const cur = simResult.mosfetStates[m.id] ?? 'OFF';
          const prev = state.prevMosStates.get(m.id);
          if (prev && prev !== cur) {
            if (cur === 'ON') flippedOn = true;
            else flippedOff = true;
            if (settings.dustPuffs && sparkBudget < 4) {
              sparkBudget++;
              const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
              const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
              spawnPointPuff(
                state,
                cx,
                cy,
                cur === 'ON' ? (m.type === 'pmos' ? '#fde047' : '#38bdf8') : '#ffffff',
                cur === 'ON' ? 'spark' : 'cloud',
                4
              );
            }
          }
        }

        let anyVoltageFlipped = false;
        for (const [netName, curV] of Object.entries(simResult.nodeVoltages)) {
          const prevV = state.prevVoltages.get(netName);
          if (prevV !== undefined && Math.abs(curV - prevV) > vdd * 0.25) {
            anyVoltageFlipped = true;
            break;
          }
        }

        // Whenever ANY transistor or logic input flips -> retire all stale in-flight critters
        // (so nobody EVER finishes crossing a newly closed transistor!) and launch a fresh wave from start!
        if (flippedOn || flippedOff || anyVoltageFlipped) {
          if (settings.critters) {
            let poofBudget = 0;
            for (const oldC of state.critters) {
              if (settings.dustPuffs && poofBudget < 4) {
                const p0 = oldC.path[oldC.segIdx];
                const p1 = oldC.path[oldC.segIdx + 1];
                if (p0 && p1) {
                  const t = Math.max(0, Math.min(1, oldC.segT));
                  spawnPointPuff(
                    state,
                    p0.x + (p1.x - p0.x) * t,
                    p0.y + (p1.y - p0.y) * t,
                    '#e2e8f0',
                    'cloud',
                    2
                  );
                  poofBudget++;
                }
              }
            }
            state.critters = [];
            state.spawnAccum = 0;
            state.pendingWaveBurst = true;
          }
          if (settings.soundFx && (flippedOn || flippedOff)) {
            playArcadeSound(flippedOn ? 'switch_on' : 'switch_off');
          }
        }
      }

      // DRC=0 & LVS Clean Mini Celebration Confetti + Chime
      const curDrc = drcViolations.length;
      const drcJustCleared =
        state.prevDrcCount !== null && state.prevDrcCount > 0 && curDrc === 0 && boxes.length > 0;
      const lvsJustPassed =
        state.prevLvsStatus !== null && state.prevLvsStatus !== 'pass' && lvsStatus === 'pass';

      if (drcJustCleared || lvsJustPassed) {
        if (settings.celebrations) {
          spawnCelebrationConfetti(
            state,
            lvsJustPassed && drcJustCleared
              ? '✨ DRC: 0 · LVS Clean!'
              : lvsJustPassed
              ? '✨ LVS Clean!'
              : '✨ DRC: 0 Clean!',
            '#6ee7b7'
          );
        }
        if (settings.soundFx) playArcadeSound('celebrate');
      }

      if (state.cachedShortPoints.length > 0 && settings.soundFx) {
        const nowMs = performance.now();
        if (nowMs - state.lastShortBuzzMs > 1800) {
          state.lastShortBuzzMs = nowMs;
          playArcadeSound('short_buzz');
        }
      }
    }
  } else {
    state.initialized = true;
    if (settings.critters && state.cachedRoutes.length > 0) {
      state.pendingWaveBurst = true;
    }
  }

  state.prevBoxIds = nextBoxIds;
  state.prevMosChannels = nextMosChannels;
  state.prevDrcCount = drcViolations.length;
  state.prevLvsStatus = lvsStatus ?? null;
  state.prevMosStates.clear();
  state.prevVoltages.clear();
  if (simResult) {
    for (const m of mosfets) {
      state.prevMosStates.set(m.id, simResult.mosfetStates[m.id] ?? 'OFF');
    }
    for (const [netName, v] of Object.entries(simResult.nodeVoltages)) {
      state.prevVoltages.set(netName, v);
    }
  }
}

export function isArcadeFxActive(
  state: ArcadeFxState,
  settings: ArcadeFxSettings
): boolean {
  if (!settings.enabled) return false;
  if (settings.critters && state.cachedRoutes.length > 0) return true;
  if (settings.shortSparks && state.cachedShortPoints.length > 0) return true;
  return (
    state.puffs.length > 0 ||
    state.plops.length > 0 ||
    state.callouts.length > 0 ||
    state.confetti.length > 0 ||
    state.critters.length > 0
  );
}

/** O(particles + critters) per-frame step using pre-cached routes + viewport frustum filter! */
export function stepArcadeFx(
  state: ArcadeFxState,
  settings: ArcadeFxSettings,
  dt: number,
  viewBounds: { minX: number; maxX: number; minY: number; maxY: number },
  zoom: number
): void {
  for (let i = state.puffs.length - 1; i >= 0; i--) {
    const p = state.puffs[i];
    p.age += dt;
    if (p.age >= p.maxAge) {
      state.puffs.splice(i, 1);
      continue;
    }
    const drag = p.kind === 'spark' ? 0.92 : p.kind === 'smoke' ? 0.96 : 0.9;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(drag, dt * 60);
    p.vy *= Math.pow(drag, dt * 60);
    if (p.kind === 'cloud') p.radius += dt * 1.1;
    else if (p.kind === 'smoke') p.radius += dt * 1.4;
    else if (p.kind === 'poof_ring') p.radius += dt * 7.2;
  }

  for (let i = state.plops.length - 1; i >= 0; i--) {
    state.plops[i].age += dt;
    if (state.plops[i].age >= state.plops[i].maxAge) state.plops.splice(i, 1);
  }

  for (let i = state.callouts.length - 1; i >= 0; i--) {
    state.callouts[i].age += dt;
    if (state.callouts[i].age >= state.callouts[i].maxAge) state.callouts.splice(i, 1);
  }

  for (let i = state.confetti.length - 1; i >= 0; i--) {
    const cf = state.confetti[i];
    cf.age += dt;
    if (cf.age >= cf.maxAge) {
      state.confetti.splice(i, 1);
      continue;
    }
    cf.vy += 0.58 * dt;
    cf.nx += cf.vx * dt;
    cf.ny += cf.vy * dt;
    cf.vx *= Math.pow(0.985, dt * 60);
    cf.rot += cf.vRot * dt;
  }

  // Short-circuit sparks & rising smoke (uses O(1) cached points!)
  if (settings.shortSparks && state.cachedShortPoints.length > 0) {
    state.shortSmokeAccum += dt;
    if (state.shortSmokeAccum >= 0.16) {
      state.shortSmokeAccum = 0;
      const pt =
        state.cachedShortPoints[Math.floor(Math.random() * state.cachedShortPoints.length)];
      if (
        pt.x >= viewBounds.minX &&
        pt.x <= viewBounds.maxX &&
        pt.y >= viewBounds.minY &&
        pt.y <= viewBounds.maxY
      ) {
        spawnPointPuff(state, pt.x, pt.y, '#94a3b8', 'smoke', 1);
        spawnPointPuff(state, pt.x, pt.y, Math.random() < 0.5 ? '#fde047' : '#fb7185', 'spark', 2);
      }
    }
  }

  if (!settings.critters) {
    state.critters = [];
    return;
  }

  const spawnFromRoute = (chosen: CritterRoute) => {
    if (!chosen || chosen.path.length < 2) return;
    state.critters.push({
      id: state.nextCritterId++,
      kind: chosen.kind,
      path: chosen.path,
      segIdx: 0,
      segT: 0,
      speed:
        chosen.kind === 'short_panic'
          ? 14 + Math.random() * 4
          : chosen.kind === 'scout_bonk'
          ? 6.8 + Math.random() * 1.4
          : 8.5 + Math.random() * 2.5,
      walkPhase: Math.random() * Math.PI * 2,
      bonkTimer: 0,
      hasBonked: false,
      scale: 0.92 + Math.random() * 0.16,
      badge: chosen.badge,
      stepDustAccum: 0,
    });
  };

  // Adaptive critter budget: smaller when zoomed far out on a huge SoC so it stays crisp & fast!
  const routes = state.cachedRoutes;
  const maxCritters = zoom < 6 ? 8 : Math.min(14, Math.max(4, routes.length * 3));
  state.spawnAccum += dt;
  const spawnInterval = zoom < 6 ? 0.65 : 0.48;

  // Instant fresh-wave launch right after any switch flip or initial activation (no waiting!)
  if (state.pendingWaveBurst && routes.length > 0) {
    state.pendingWaveBurst = false;
    state.spawnAccum = 0;
    const visibleRoutes = routes.filter(
      (r) =>
        r.maxX >= viewBounds.minX &&
        r.minX <= viewBounds.maxX &&
        r.maxY >= viewBounds.minY &&
        r.minY <= viewBounds.maxY
    );
    const activeRoutes = visibleRoutes.filter((r) => r.kind !== 'scout_bonk');
    const bonkRoutes = visibleRoutes.filter((r) => r.kind === 'scout_bonk');
    const burstActiveCap = Math.min(activeRoutes.length, Math.max(1, maxCritters - 2));
    for (let i = 0; i < burstActiveCap && state.critters.length < maxCritters; i++) {
      spawnFromRoute(activeRoutes[i]);
    }
    const burstBonkCap = Math.min(bonkRoutes.length, activeRoutes.length === 0 ? 3 : 1);
    for (let i = 0; i < burstBonkCap && state.critters.length < maxCritters; i++) {
      spawnFromRoute(bonkRoutes[i]);
    }
  }

  if (routes.length > 0 && state.critters.length < maxCritters && state.spawnAccum >= spawnInterval) {
    state.spawnAccum = 0;
    // Viewport frustum-culled route pool -> never wastes critters offscreen!
    const visibleRoutes = routes.filter(
      (r) =>
        r.maxX >= viewBounds.minX &&
        r.minX <= viewBounds.maxX &&
        r.maxY >= viewBounds.minY &&
        r.minY <= viewBounds.maxY
    );
    if (visibleRoutes.length > 0) {
      const activeRoutes = visibleRoutes.filter((r) => r.kind !== 'scout_bonk');
      const bonkRoutes = visibleRoutes.filter((r) => r.kind === 'scout_bonk');
      const pickPool =
        activeRoutes.length > 0 && (bonkRoutes.length === 0 || Math.random() < 0.78)
          ? activeRoutes
          : visibleRoutes;
      const chosen = pickPool[Math.floor(Math.random() * pickPool.length)];
      if (chosen) spawnFromRoute(chosen);
    }
  }

  for (let i = state.critters.length - 1; i >= 0; i--) {
    const c = state.critters[i];
    if (c.bonkTimer > 0) {
      c.bonkTimer -= dt;
      c.walkPhase += dt * 4;
      if (c.bonkTimer <= 0) {
        c.path = [...c.path].reverse();
        c.segIdx = 0;
        c.segT = 0;
      }
      continue;
    }

    const p0 = c.path[c.segIdx];
    const p1 = c.path[c.segIdx + 1];
    if (!p0 || !p1) {
      state.critters.splice(i, 1);
      continue;
    }
    const segLen = Math.max(0.25, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    c.segT += (c.speed * dt) / segLen;
    c.walkPhase += dt * (c.kind === 'short_panic' ? 24 : 15);
    c.stepDustAccum += dt;

    if (zoom >= 7 && c.stepDustAccum > (c.kind === 'short_panic' ? 0.18 : 0.42)) {
      c.stepDustAccum = 0;
      const cx = p0.x + (p1.x - p0.x) * Math.min(1, c.segT);
      const cy = p0.y + (p1.y - p0.y) * Math.min(1, c.segT);
      state.puffs.push({
        x: cx,
        y: cy,
        vx: (Math.random() - 0.5) * 1.1,
        vy: 0.8 + Math.random() * 0.7,
        radius: c.kind === 'short_panic' ? 0.52 : 0.36,
        age: 0,
        maxAge: 0.26,
        kind: c.kind === 'short_panic' ? 'spark' : 'cloud',
        color: c.kind === 'short_panic' ? '#fb923c' : '#ffffff',
        rotation: 0,
      });
      if (state.puffs.length > MAX_PUFFS) state.puffs.shift();
    }

    while (c.segT >= 1 && c.segIdx < c.path.length - 2) {
      c.segT -= 1;
      c.segIdx++;
    }

    if (c.segT >= 1 && c.segIdx >= c.path.length - 2) {
      const endPt = c.path[c.path.length - 1];
      if (c.kind === 'scout_bonk' && !c.hasBonked) {
        c.hasBonked = true;
        c.bonkTimer = 0.46;
        c.segT = 1;
        c.badge = '!';
        spawnPointPuff(state, endPt.x, endPt.y, '#f8fafc', 'bonk', 3);
      } else {
        if (zoom >= 6) {
          const arrivalColor =
            c.kind === 'short_panic'
              ? '#f87171'
              : c.kind === 'pullup'
              ? '#fde047'
              : c.kind === 'pulldown'
              ? '#38bdf8'
              : '#e2e8f0';
          spawnPointPuff(state, endPt.x, endPt.y, arrivalColor, 'cloud', 3);
        }
        state.critters.splice(i, 1);
      }
    }
  }
}

// ============================================================================
// ULTRA-FAST OVERLAY CANVAS RENDERER (ZERO shadowBlur, FRUSTUM-CULLED!)
// ============================================================================

export function renderArcadeFx(
  ctx: CanvasRenderingContext2D,
  state: ArcadeFxState,
  settings: ArcadeFxSettings,
  panX: number,
  panY: number,
  zoom: number,
  canvasWidth: number,
  canvasHeight: number
): void {
  const toScreenX = (lx: number) => panX + lx * zoom;
  const toScreenY = (ly: number) => panY - ly * zoom;
  const margin = 48;

  ctx.save();

  // 1. Fresh-plop / Via snap-pop elastic highlight halo
  for (const pl of state.plops) {
    const t = pl.age / pl.maxAge;
    const bounce = pl.isViaSnap
      ? Math.sin(t * Math.PI * 1.45) * (1 - t) * Math.max(7, zoom * 0.65)
      : (1 - Math.pow(1 - t, 3)) * Math.max(4, zoom * 0.45);
    const alpha = Math.max(0, (1 - t) * (pl.isViaSnap ? 0.85 : 0.65));
    const sx1 = toScreenX(pl.x1);
    const sy1 = toScreenY(pl.y2);
    const sx2 = toScreenX(pl.x2);
    const sy2 = toScreenY(pl.y1);
    if (sx2 < -margin || sx1 > canvasWidth + margin || sy2 < -margin || sy1 > canvasHeight + margin) {
      continue;
    }
    const expand = Math.max(0, bounce);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = pl.color;
    ctx.lineWidth = Math.max(1.5, (1 - t) * (pl.isViaSnap ? 4.0 : 2.8));
    ctx.beginPath();
    ctx.roundRect(
      sx1 - expand,
      sy1 - expand,
      sx2 - sx1 + expand * 2,
      sy2 - sy1 + expand * 2,
      pl.isViaSnap ? 8 : 6
    );
    ctx.stroke();
  }

  // 2. Fluffy white cartoon dust clouds, smoke curls, poof rings & sparkles
  const scaleFactor = Math.max(8, Math.min(24, zoom));
  for (const p of state.puffs) {
    const sx = toScreenX(p.x);
    const sy = toScreenY(p.y);
    if (sx < -margin || sx > canvasWidth + margin || sy < -margin || sy > canvasHeight + margin) {
      continue;
    }
    const t = p.age / p.maxAge;
    const pxRadius = Math.max(2.2, p.radius * scaleFactor);

    if (p.kind === 'poof_ring') {
      ctx.globalAlpha = Math.max(0, (1 - t) * 0.55);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1.2, (1 - t) * 3.2);
      ctx.beginPath();
      ctx.arc(sx, sy, pxRadius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'smoke') {
      const popIn = Math.min(1, t * 4);
      const fadeOut = Math.max(0, 1 - t);
      ctx.globalAlpha = popIn * fadeOut * 0.52;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, pxRadius * (0.65 + t * 0.6), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'cloud' || p.kind === 'bonk') {
      const popIn = Math.min(1, t * 6);
      const fadeOut = Math.max(0, 1 - Math.pow(t, 1.5));
      ctx.globalAlpha = popIn * fadeOut * 0.92;
      const r = pxRadius * (0.55 + popIn * 0.45);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.arc(sx - r * 0.48, sy + r * 0.16, r * 0.68, 0, Math.PI * 2);
      ctx.arc(sx + r * 0.46, sy + r * 0.14, r * 0.64, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.beginPath();
      ctx.arc(sx, sy + r * 0.25, r * 0.72, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.fill();
    } else if (p.kind === 'spark') {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.translate(sx, sy);
      ctx.rotate(p.rotation + t * 4);
      const sr = Math.max(3, pxRadius * (1 - t * 0.3));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        ctx.lineTo(Math.cos(a) * sr, Math.sin(a) * sr);
        ctx.lineTo(
          Math.cos(a + Math.PI / 4) * (sr * 0.34),
          Math.sin(a + Math.PI / 4) * (sr * 0.34)
        );
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // 3. Adorable Marching Helmeted Charge Critters (ZERO shadowBlur — cheap soft alpha halo!)
  if (settings.critters && state.critters.length > 0) {
    const baseUnit = Math.max(7.2, Math.min(13.5, zoom * 0.62));
    ctx.globalAlpha = 1;
    for (const c of state.critters) {
      const p0 = c.path[c.segIdx];
      const p1 = c.path[c.segIdx + 1];
      if (!p0 || !p1) continue;
      const t = Math.max(0, Math.min(1, c.segT));
      const sx = toScreenX(p0.x + (p1.x - p0.x) * t);
      const sy = toScreenY(p0.y + (p1.y - p0.y) * t);
      if (sx < -margin || sx > canvasWidth + margin || sy < -margin || sy > canvasHeight + margin) {
        continue;
      }

      const dx = p1.x - p0.x;
      const facingRight = dx >= -0.05;
      const u = baseUnit * c.scale;
      const stride = Math.sin(c.walkPhase);
      const bob =
        c.bonkTimer > 0
          ? Math.abs(Math.sin(c.walkPhase * 3)) * u * 0.22
          : Math.abs(stride) * u * 0.24;
      const tilt = c.bonkTimer > 0 ? (facingRight ? -0.22 : 0.22) : stride * 0.1;

      const bodyColor =
        c.kind === 'short_panic'
          ? '#f43f5e'
          : c.kind === 'pullup'
          ? '#f59e0b'
          : c.kind === 'pulldown'
          ? '#06b6d4'
          : '#a78bfa';
      const helmetColor =
        c.kind === 'short_panic'
          ? '#fef08a'
          : c.kind === 'pullup'
          ? '#fde047'
          : c.kind === 'pulldown'
          ? '#7dd3fc'
          : '#e2e8f0';
      const haloColor =
        c.kind === 'short_panic'
          ? 'rgba(244, 63, 94, 0.28)'
          : c.kind === 'pullup'
          ? 'rgba(251, 191, 36, 0.24)'
          : c.kind === 'pulldown'
          ? 'rgba(56, 189, 248, 0.24)'
          : 'rgba(167, 139, 250, 0.2)';

      ctx.save();
      ctx.translate(sx, sy - bob);

      // Cheap soft alpha halo (10x faster than Canvas2D shadowBlur!)
      ctx.fillStyle = haloColor;
      ctx.beginPath();
      ctx.arc(0, u * 0.1, u * 0.92, 0, Math.PI * 2);
      ctx.fill();

      // Ground shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, u * 0.72 + bob * 0.65, u * 0.52, u * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(tilt);

      // Animated marching boots
      const leftFootX = -u * 0.24 + stride * u * 0.28;
      const rightFootX = u * 0.24 - stride * u * 0.28;
      const leftFootY = u * 0.54 - Math.max(0, stride) * u * 0.16;
      const rightFootY = u * 0.54 - Math.max(0, -stride) * u * 0.16;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(leftFootX, leftFootY, u * 0.22, u * 0.14, 0, 0, Math.PI * 2);
      ctx.ellipse(rightFootX, rightFootY, u * 0.22, u * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cute plump body
      ctx.fillStyle = bodyColor;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.1, u * 0.13);
      ctx.beginPath();
      ctx.roundRect(-u * 0.48, -u * 0.24, u * 0.96, u * 0.76, u * 0.38);
      ctx.fill();
      ctx.stroke();

      // Tiny swinging arm
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.2, u * 0.14);
      ctx.lineCap = 'round';
      ctx.beginPath();
      const armSide = facingRight ? 1 : -1;
      ctx.moveTo(armSide * u * 0.32, u * 0.12);
      ctx.lineTo(
        armSide * (u * 0.58 + stride * u * 0.14),
        c.kind === 'short_panic' ? -u * 0.28 : u * 0.22 - stride * u * 0.16
      );
      ctx.stroke();

      // Face + expressive eyes
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(facingRight ? u * 0.1 : -u * 0.1, -u * 0.02, u * 0.26, 0, Math.PI * 2);
      ctx.fill();
      const eyeOff = facingRight ? u * 0.16 : -u * 0.16;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(eyeOff - u * 0.08, -u * 0.05, Math.max(1.1, u * 0.08), 0, Math.PI * 2);
      ctx.arc(eyeOff + u * 0.08, -u * 0.05, Math.max(1.1, u * 0.08), 0, Math.PI * 2);
      ctx.fill();

      // Helmet dome & brim
      ctx.fillStyle = helmetColor;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.0, u * 0.12);
      ctx.beginPath();
      ctx.arc(0, -u * 0.24, u * 0.46, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-u * 0.56, -u * 0.24);
      ctx.lineTo(u * 0.56, -u * 0.24);
      ctx.stroke();

      if (c.bonkTimer > 0) {
        // Crisp red blocked-gate badge ("✖") right above helmet when bouncing off an OFF transistor!
        const rBadge = Math.max(5.5, u * 0.48);
        const by = -u * 1.12;
        ctx.fillStyle = '#ef4444';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.0, u * 0.11);
        ctx.beginPath();
        ctx.arc(0, by, rBadge, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.3, u * 0.14);
        ctx.lineCap = 'round';
        const xr = rBadge * 0.44;
        ctx.beginPath();
        ctx.moveTo(-xr, by - xr);
        ctx.lineTo(xr, by + xr);
        ctx.moveTo(xr, by - xr);
        ctx.lineTo(-xr, by + xr);
        ctx.stroke();
      } else if (c.kind === 'short_panic') {
        ctx.fillStyle = '#fde047';
        ctx.font = `900 ${Math.max(9, Math.round(u * 0.92))}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('⚡', 0, -u * 0.78);
      } else if (u >= 9) {
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 ${Math.max(7, Math.round(u * 0.58))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.badge, 0, -u * 0.44);
      }

      ctx.restore();
    }
  }

  // 4. Silicon-colored Celebration Confetti
  for (const cf of state.confetti) {
    const t = cf.age / cf.maxAge;
    ctx.save();
    ctx.globalAlpha = Math.max(0, t < 0.75 ? 1 : (1 - t) / 0.25);
    ctx.translate(cf.nx * canvasWidth, cf.ny * canvasHeight);
    ctx.rotate(cf.rot);
    ctx.fillStyle = cf.color;
    ctx.fillRect(-cf.w / 2, -cf.h / 2, cf.w, cf.h * (0.45 + 0.55 * Math.abs(Math.cos(cf.rot * 2))));
    ctx.restore();
  }

  // 5. Floating birth / celebration callouts (world-anchored pills point directly at the transistor!)
  for (const co of state.callouts) {
    const t = co.age / co.maxAge;
    const ease = 1 - Math.pow(1 - Math.min(1, t * 2.2), 3);
    const alpha = t < 0.72 ? Math.min(1, t * 5.5) : Math.max(0, (1 - t) / 0.28);
    const rawSx = co.screenSpace ? co.x * canvasWidth : toScreenX(co.x);
    const rawSy = co.screenSpace
      ? co.y * canvasHeight - ease * 24
      : toScreenY(co.y) - 14 - ease * 18;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '800 11px ui-sans-serif, system-ui, sans-serif';
    const textW = ctx.measureText(co.text).width;
    const pillW = textW + 18;
    const pillH = 22;
    const sx = co.screenSpace
      ? rawSx
      : Math.max(pillW / 2 + 8, Math.min(canvasWidth - pillW / 2 - 8, rawSx));
    const sy = co.screenSpace
      ? rawSy
      : Math.max(pillH / 2 + 8, Math.min(canvasHeight - pillH / 2 - 12, rawSy));
    ctx.fillStyle = co.bgColor;
    ctx.strokeStyle = co.color;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.roundRect(sx - pillW / 2, sy - pillH / 2, pillW, pillH, 999);
    ctx.fill();
    ctx.stroke();
    // Tiny downward pointer caret aimed straight at the newly formed transistor channel
    if (!co.screenSpace) {
      const tipX = Math.max(sx - pillW / 2 + 10, Math.min(sx + pillW / 2 - 10, rawSx));
      ctx.fillStyle = co.color;
      ctx.beginPath();
      ctx.moveTo(tipX - 4, sy + pillH / 2 - 0.5);
      ctx.lineTo(tipX + 4, sy + pillH / 2 - 0.5);
      ctx.lineTo(tipX, sy + pillH / 2 + 4.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = co.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(co.text, sx, sy + 0.5);
    ctx.restore();
  }

  ctx.restore();
}
