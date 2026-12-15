/**
 * ============================================================================
 * SILICON EXPLORER 3D — 3RD-PERSON JETPACK CLEANROOM ENGINEER & DIE INSPECTOR
 * ============================================================================
 * Zero-dependency WebGL2 3D Silicon Metropolis directly over your live CMOS
 * mask layout — 100% safe read-only classroom explorer:
 *   - 1.95s Cinematic 2D -> 3D Extrusion & Orbital Dive-In Transition
 *   - Articulated 3D Mini Cleanroom Engineer with Twin Ion Jetpack & Thrusters
 *   - Mario / Astro-style Grounded Drop-Shadow & Landing Target Ring
 *   - 3 Seamless Camera Modes (V): 3RD Chase (Default) · ISO 45° · 1ST Visor
 *   - Solid 3D Metal/Poly/Via AABB Collision, Gravity & Falling Off Edges
 *   - VLSI Via Lift Elevator (ride Contact / Via1–Via5 pillars to upper metals)
 *   - Electrostatic Grapple Hook (F / Right-Click) with Mouse-Cursor 3D Aiming
 *   - Live Standing-Net Readout, X-Ray Stack Slicer (X), Landmark Tour (Q),
 *     & Live Input Signal Flip (E)
 * ============================================================================
 */

import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Flame,
  Layers,
  Loader2,
  LogOut,
  Navigation,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Sparkles,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import {
  DrcViolation,
  ExtractedMosfet,
  ExtractedNet,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import { getLayerDefSafe } from '../data/defaultTech';
import { resolvePhysicalLayer } from '../engine/pdkStackResolver';
import { RatsnestFlyline } from '../engine/lvsEngine';
import { SimResult } from '../engine/quickSim';
import { TranSimResult } from '../engine/spiceSimulator';
import {
  formatReplayTime,
  sampleSpiceReplayFrame,
  SpiceReplayFrame,
  SpiceReplaySummary,
} from '../engine/spiceReplayEngine';
import {
  CompiledVectorCycle,
  decodeBusValuesFromVoltages,
  findActiveVectorCycle,
} from '../engine/digitalVectorEngine';
import {
  computeConductorShading,
  computeSafePlazaSpawn,
  createNetTileSpatialIndex,
  resolveBoxNetNameIndexed,
  SiliconWalkColorMode,
  voltageNormToHex,
} from '../engine/siliconWalkShading';
import {
  buildMosfetChannel3DGeos,
  computeLiveNetCurrentMap,
  layerToReplayStyleBucket,
  packLiveSlot,
  packReplayTexturePixels,
  REPLAY_EMISSIVE_SCALE,
  REPLAY_STYLE_BUCKETS,
  REPLAY_TEX_MAX_NETS,
} from '../engine/siliconWalkReplay';

export interface SiliconWalkTranReplayBundle {
  tran: TranSimResult;
  vdd: number;
  engineLabel: string;
  summary: SpiceReplaySummary;
  programCycles?: CompiledVectorCycle[];
  initialActive: boolean;
  initialPlaying: boolean;
  initialFrac: number;
  initialSpeed: 0.15 | 0.5 | 1 | 2;
  initialLoop: boolean;
  initialElectronFlow: boolean;
  initialBoostAnalogContrast: boolean;
  onSyncFrac?: (frac: number) => void;
}

export interface SiliconWalkFpvOverlayProps {
  lang: Language;
  cellName: string;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  mosfets: ExtractedMosfet[];
  nets: ExtractedNet[];
  flylines: RatsnestFlyline[];
  drcViolations: DrcViolation[];
  tech: TechFile;
  simResult?: SimResult;
  simInputMap?: Record<string, boolean>;
  onToggleSimInput?: (netName: string) => void;
  tranReplay?: SiliconWalkTranReplayBundle | null;
  onOpenSpiceSim?: () => void;
  onExit: () => void;
}

type CameraMode = '3rd' | 'iso' | '1st';
type XRayStackMode = 'all' | 'feol' | 'beol';

interface LayerZBand {
  y1: number;
  y2: number;
  color: [number, number, number];
  emissive: number;
}

const LAYER_Z_BANDS: Record<string, LayerZBand> = {
  // Calibrated satin-metallic PDK base tones (rich architectural contrast, never blown out at 0V!)
  dnwell: { y1: -0.42, y2: -0.02, color: [0.04, 0.28, 0.34], emissive: 0.05 },
  nwell: { y1: -0.22, y2: 0.04, color: [0.05, 0.34, 0.22], emissive: 0.05 },
  ndiff: { y1: 0.02, y2: 0.46, color: [0.08, 0.58, 0.34], emissive: 0.10 },
  ntap: { y1: 0.02, y2: 0.48, color: [0.14, 0.64, 0.40], emissive: 0.10 },
  pdiff: { y1: 0.02, y2: 0.46, color: [0.76, 0.38, 0.10], emissive: 0.10 },
  ptap: { y1: 0.02, y2: 0.48, color: [0.80, 0.46, 0.14], emissive: 0.10 },
  poly: { y1: 0.52, y2: 1.18, color: [0.74, 0.18, 0.28], emissive: 0.12 },
  contact: { y1: 0.42, y2: 2.48, color: [0.64, 0.72, 0.80], emissive: 0.16 },
  metal1: { y1: 2.42, y2: 3.10, color: [0.06, 0.56, 0.72], emissive: 0.12 },
  via1: { y1: 3.05, y2: 4.52, color: [0.68, 0.38, 0.78], emissive: 0.16 },
  metal2: { y1: 4.48, y2: 5.18, color: [0.56, 0.24, 0.76], emissive: 0.12 },
  via2: { y1: 5.12, y2: 6.62, color: [0.26, 0.58, 0.78], emissive: 0.16 },
  metal3: { y1: 6.58, y2: 7.32, color: [0.14, 0.50, 0.74], emissive: 0.12 },
  via3: { y1: 7.26, y2: 8.78, color: [0.78, 0.64, 0.20], emissive: 0.16 },
  metal4: { y1: 8.72, y2: 9.50, color: [0.78, 0.58, 0.12], emissive: 0.12 },
  via4: { y1: 9.44, y2: 10.90, color: [0.48, 0.70, 0.20], emissive: 0.16 },
  metal5: { y1: 10.86, y2: 11.65, color: [0.42, 0.68, 0.18], emissive: 0.12 },
  via5: { y1: 11.60, y2: 13.00, color: [0.78, 0.34, 0.44], emissive: 0.16 },
  metal6: { y1: 12.95, y2: 13.78, color: [0.76, 0.30, 0.42], emissive: 0.12 },
  res_high: { y1: 1.20, y2: 1.42, color: [0.54, 0.32, 0.74], emissive: 0.10 },
  res_xhigh: { y1: 1.20, y2: 1.42, color: [0.72, 0.32, 0.54], emissive: 0.10 },
  mim_cap: { y1: 7.34, y2: 8.70, color: [0.12, 0.60, 0.68], emissive: 0.12 },
  hv_ox: { y1: 0.46, y2: 0.64, color: [0.30, 0.52, 0.66], emissive: 0.08 },
};

interface ColliderBox {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  z1: number;
  z2: number;
  layer: LayerId;
  netName?: string;
}

interface ViaElevator {
  cx: number;
  cz: number;
  y1: number;
  y2: number;
  landY: number;
  layer: LayerId;
  targetLayer: string;
  netName?: string;
}

interface GrappleHit {
  hx: number;
  hy: number;
  hz: number;
  landX: number;
  landY: number;
  landZ: number;
  dist: number;
  layer: LayerId;
  label: string;
}

interface TargetInfo {
  id: string;
  kind: 'port' | 'mosfet' | 'drc';
  title: string;
  subtitle: string;
  detailLine?: string;
  wx: number;
  wy: number;
  wz: number;
  lx: number;
  ly: number;
  layer: LayerId;
  color: string;
  canToggleInput?: boolean;
  netName?: string;
  nodeVoltage?: number;
  drcViolation?: DrcViolation;
}

const EYE_HEIGHT = 1.62;
const PLAYER_RADIUS = 0.38;
const STEP_HEIGHT = 0.65;

function isViaLayer(layer: LayerId, tech: TechFile): boolean {
  return resolvePhysicalLayer(layer, tech).isViaOrContact;
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.0, 0.88, 1.0];
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function getLayerBand(layer: LayerId, tech: TechFile): LayerZBand {
  if (LAYER_Z_BANDS[layer]) return LAYER_Z_BANDS[layer];
  const resolved = resolvePhysicalLayer(layer, tech);
  return {
    y1: resolved.worldY1,
    y2: resolved.worldY2,
    color: [resolved.rgb01[0] * 0.72, resolved.rgb01[1] * 0.72, resolved.rgb01[2] * 0.72],
    emissive: resolved.isViaOrContact ? 0.16 : resolved.role === 'metal' ? 0.12 : 0.10,
  };
}

function isLayerHiddenByXray(layer: LayerId, xrayMode: XRayStackMode, tech: TechFile): boolean {
  if (xrayMode === 'all') return false;
  const r = resolvePhysicalLayer(layer, tech);
  if (!r.isPhysical) return true;
  if (xrayMode === 'feol') return r.domain === 'beol' || r.domain === 'packaging';
  if (xrayMode === 'beol') return r.domain === 'feol';
  return false;
}

function lerpAngle(cur: number, target: number, alpha: number): number {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * Math.min(1, alpha);
}

// ============================================================================
// 3D RAY-AABB INTERSECTION & MATRIX MATH
// ============================================================================

function raycastColliders(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  colliders: ColliderBox[],
  maxDist = 80
): GrappleHit | null {
  let bestT = maxDist;
  let bestBox: ColliderBox | null = null;
  const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
  const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
  const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const tx1 = (b.x1 - ox) * invX;
    const tx2 = (b.x2 - ox) * invX;
    let tmin = Math.min(tx1, tx2);
    let tmax = Math.max(tx1, tx2);

    const ty1 = (b.y1 - oy) * invY;
    const ty2 = (b.y2 - oy) * invY;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));

    const tz1 = (b.z1 - oz) * invZ;
    const tz2 = (b.z2 - oz) * invZ;
    tmin = Math.max(tmin, Math.min(tz1, tz2));
    tmax = Math.min(tmax, Math.max(tz1, tz2));

    if (tmax >= Math.max(0.45, tmin) && tmin < bestT) {
      bestT = Math.max(0.45, tmin);
      bestBox = b;
    }
  }

  if (!bestBox) return null;
  const hx = ox + dx * bestT;
  const hy = oy + dy * bestT;
  const hz = oz + dz * bestT;
  const padX = Math.min(0.42, (bestBox.x2 - bestBox.x1) * 0.35);
  const padZ = Math.min(0.42, (bestBox.z2 - bestBox.z1) * 0.35);
  const landX = Math.max(bestBox.x1 + padX, Math.min(bestBox.x2 - padX, hx));
  const landZ = Math.max(bestBox.z1 + padZ, Math.min(bestBox.z2 - padZ, hz));
  const landY = bestBox.y2 + EYE_HEIGHT;
  return {
    hx,
    hy,
    hz,
    landX,
    landY,
    landZ,
    dist: bestT,
    layer: bestBox.layer,
    label: bestBox.netName
      ? `${bestBox.layer.toUpperCase()} · ${bestBox.netName}`
      : bestBox.layer.toUpperCase(),
  };
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

function mat4LookAt(
  ex: number, ey: number, ez: number,
  tx: number, ty: number, tz: number,
  ux: number, uy: number, uz: number
): Float32Array {
  let zx = ex - tx;
  let zy = ey - ty;
  let zz = ez - tz;
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = uy * zz - uz * zy;
  let xy = uz * zx - ux * zz;
  let xz = ux * zy - uy * zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-6) {
    xx = 1; xy = 0; xz = 0;
  } else {
    xx /= len; xy /= len; xz /= len;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx; m[3] = 0;
  m[4] = xy; m[5] = yy; m[6] = zy; m[7] = 0;
  m[8] = xz; m[9] = yz; m[10] = zz; m[11] = 0;
  m[12] = -(xx * ex + xy * ey + xz * ez);
  m[13] = -(yx * ex + yy * ey + yz * ez);
  m[14] = -(zx * ex + zy * ey + zz * ez);
  m[15] = 1;
  return m;
}

function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Invert(m: Float32Array): Float32Array | null {
  const inv = new Float32Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-9) return null;
  det = 1.0 / det;

  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return inv;
}

function unprojectScreenRay(
  invVP: Float32Array,
  sx: number,
  sy: number,
  w: number,
  h: number
): { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number } {
  const ndcX = (sx / Math.max(1, w)) * 2 - 1;
  const ndcY = 1 - (sy / Math.max(1, h)) * 2;
  const mulPt = (nz: number) => {
    const x = invVP[0] * ndcX + invVP[4] * ndcY + invVP[8] * nz + invVP[12];
    const y = invVP[1] * ndcX + invVP[5] * ndcY + invVP[9] * nz + invVP[13];
    const z = invVP[2] * ndcX + invVP[6] * ndcY + invVP[10] * nz + invVP[14];
    const ww = invVP[3] * ndcX + invVP[7] * ndcY + invVP[11] * nz + invVP[15] || 1;
    return [x / ww, y / ww, z / ww];
  };
  const p0 = mulPt(-1);
  const p1 = mulPt(1);
  let dx = p1[0] - p0[0];
  let dy = p1[1] - p0[1];
  let dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len; dy /= len; dz /= len;
  return { ox: p0[0], oy: p0[1], oz: p0[2], dx, dy, dz };
}

function projectWorldToScreen(
  vp: Float32Array,
  wx: number, wy: number, wz: number,
  w: number, h: number
): { sx: number; sy: number; visible: boolean; w: number } {
  const cx = vp[0] * wx + vp[4] * wy + vp[8] * wz + vp[12];
  const cy = vp[1] * wx + vp[5] * wy + vp[9] * wz + vp[13];
  const cw = vp[3] * wx + vp[7] * wy + vp[11] * wz + vp[15];
  if (cw <= 0.12) return { sx: -9999, sy: -9999, visible: false, w: cw };
  const ndcX = cx / cw;
  const ndcY = cy / cw;
  return {
    sx: (ndcX * 0.5 + 0.5) * w,
    sy: (0.5 - ndcY * 0.5) * h,
    w: cw,
    visible: ndcX >= -1.25 && ndcX <= 1.25 && ndcY >= -1.25 && ndcY <= 1.25,
  };
}

// ============================================================================
// WEBGL2 SHADERS (Phong + Luminous Neon Edge Rim + Atmospheric Horizon Fog)
// ============================================================================

const SOLID_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aUv;
layout(location = 4) in float aEmissive;
layout(location = 5) in float aLiveSlot;

uniform mat4 uVP;
uniform float uExtrude;
uniform sampler2D uReplayTex;
uniform float uReplayActive;

out vec3 vWorldPos;
out vec3 vNorm;
out vec3 vColor;
out vec2 vUv;
out float vEmissive;

void main() {
  // Static DC channel strips carry aLiveSlot = -2.0; clip them off-screen instantaneously during live Replay!
  if (uReplayActive > 0.5 && aLiveSlot < -1.5) {
    vWorldPos = vec3(0.0);
    vNorm = vec3(0.0, 1.0, 0.0);
    vColor = vec3(0.0);
    vUv = vec2(0.0);
    vEmissive = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 pos = vec3(aPos.x, aPos.y * uExtrude, aPos.z);
  vWorldPos = pos;
  vNorm = aNorm;
  vUv = aUv;
  if (uReplayActive > 0.5 && aLiveSlot >= 0.0) {
    int slot = int(aLiveSlot + 0.5);
    int nx = slot >> 3;
    int sy = slot & 7;
    vec4 liveRgba = texelFetch(uReplayTex, ivec2(nx, sy), 0);
    vColor = liveRgba.rgb;
    vEmissive = liveRgba.a * ${REPLAY_EMISSIVE_SCALE.toFixed(2)};
  } else {
    vColor = aColor;
    vEmissive = aEmissive;
  }
  gl_Position = uVP * vec4(pos, 1.0);
}`;

const SOLID_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNorm;
in vec3 vColor;
in vec2 vUv;
in float vEmissive;

uniform vec3 uCamPos;
uniform float uTime;

out vec4 fragColor;

void main() {
  // Pure soft circular Mario/Astro drop-shadow disc (signaled via aEmissive < -0.5)
  if (vEmissive < -0.5) {
    float r = length(vUv - vec2(0.5)) * 2.0;
    if (r > 1.0) discard;
    float shade = smoothstep(1.0, 0.20, r);
    fragColor = vec4(vec3(0.01, 0.025, 0.06), shade * 0.68);
    return;
  }

  vec3 N = normalize(vNorm);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L1 = normalize(vec3(0.45, 0.82, 0.35));
  vec3 L2 = normalize(vec3(-0.6, 0.35, -0.7));

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0) * 0.34;
  float hemi = 0.25 + 0.19 * (N.y * 0.5 + 0.5);

  float emClamped = clamp(vEmissive, 0.0, 1.35);
  vec3 H = normalize(L1 + V);
  float spec = pow(max(dot(N, H), 0.0), 30.0) * (0.24 + 0.18 * clamp(emClamped, 0.0, 1.0));
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0) * (0.18 + 0.18 * clamp(emClamped, 0.0, 1.0));

  float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float rim = 1.0 - smoothstep(0.015, 0.058, edgeDist);

  // Subtle procedural real-fab surface micro-texture by physical stack elevation so every tier
  // (Diffusions, Poly Gates, Tungsten Vias, Brushed Metals) reads unmistakably even at the same voltage!
  float surfTex = 1.0;
  if (vWorldPos.y > 0.01 && vWorldPos.y < 0.49 && abs(N.y) > 0.6) {
    // Active silicon diffusion: crisp fine etched micro-grid
    float g = sin(vWorldPos.x * 7.5) * sin(vWorldPos.z * 7.5);
    surfTex = 0.94 + 0.07 * smoothstep(-0.2, 0.5, g);
  } else if (vWorldPos.y >= 0.49 && vWorldPos.y < 1.35) {
    // Polysilicon gate: fine diagonal crystalline grain ribs
    float d = sin((vWorldPos.x + vWorldPos.z) * 11.0);
    surfTex = 0.93 + 0.08 * d;
  } else if (vWorldPos.y >= 2.25 && abs(N.y) > 0.6) {
    // Metal interconnect top faces: sleek anisotropic brushed-metal sheen
    float brush = sin(vWorldPos.x * 9.0 + vWorldPos.z * 1.4);
    surfTex = 0.96 + 0.05 * brush;
  } else if (vWorldPos.y >= 0.55 && abs(N.y) < 0.35) {
    // Vertical Contact / Via tungsten plugs & sidewalls: crisp horizontal fluting bands
    float flute = sin(vWorldPos.y * 14.0);
    surfTex = 0.93 + 0.08 * flute;
  }

  // Charming diorama lighting: 0V conductors have a crisp, cute satin glow + subtle cool bevel,
  // while energized HIGH nets (em >= 0.72) burst with blazing emissive + travelling shimmer + hot gold rim!
  float pulse = 0.78 + 0.22 * sin(uTime * 4.5);
  float liveWave = 1.0 + 0.09 * smoothstep(0.68, 0.98, emClamped) * sin(uTime * 5.5 - (vWorldPos.x + vWorldPos.z) * 0.85);
  vec3 texturedCol = vColor * surfTex;
  vec3 base = texturedCol * (hemi + diff1 * 0.62 + diff2) + texturedCol * emClamped * (0.56 + 0.14 * pulse) * liveWave;
  float rimStrength = mix(0.22, 0.72 * pulse, smoothstep(0.22, 0.86, emClamped));
  vec3 rimTint = mix(mix(vColor, vec3(0.80, 0.94, 1.0), 0.35), vec3(1.0, 0.94, 0.66), smoothstep(0.36, 0.90, emClamped));
  vec3 rimGlow = rimTint * rim * rimStrength;
  vec3 lit = base + vec3(spec) + texturedCol * fresnel + rimGlow;

  float dist = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-dist * dist * 0.000038);
  vec3 fogColor = vec3(0.012, 0.032, 0.075);
  vec3 finalRgb = mix(lit, fogColor, clamp(fog, 0.0, 0.94));
  fragColor = vec4(finalRgb, 1.0);
}`;

const LINE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor;

uniform mat4 uVP;
uniform vec3 uCamPos;
out vec4 vColor;
out float vDist;

void main() {
  vColor = aColor;
  vDist = length(uCamPos - aPos);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
in vec4 vColor;
in float vDist;
out vec4 fragColor;

void main() {
  float fade = exp(-vDist * 0.010);
  fragColor = vec4(vColor.rgb, vColor.a * clamp(fade, 0.08, 1.0));
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function pushBoxPrism(
  out: number[],
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  col: [number, number, number],
  emissive: number,
  liveSlot = -1
): void {
  const faces: Array<{ n: [number, number, number]; v: Array<[number, number, number, number, number]> }> = [
    { n: [0, 1, 0], v: [[x1, y2, z2, 0, 0], [x2, y2, z2, 1, 0], [x2, y2, z1, 1, 1], [x1, y2, z1, 0, 1]] },
    { n: [0, -1, 0], v: [[x1, y1, z1, 0, 0], [x2, y1, z1, 1, 0], [x2, y1, z2, 1, 1], [x1, y1, z2, 0, 1]] },
    { n: [0, 0, 1], v: [[x1, y1, z2, 0, 0], [x2, y1, z2, 1, 0], [x2, y2, z2, 1, 1], [x1, y2, z2, 0, 1]] },
    { n: [0, 0, -1], v: [[x2, y1, z1, 0, 0], [x1, y1, z1, 1, 0], [x1, y2, z1, 1, 1], [x2, y2, z1, 0, 1]] },
    { n: [1, 0, 0], v: [[x2, y1, z2, 0, 0], [x2, y1, z1, 1, 0], [x2, y2, z1, 1, 1], [x2, y2, z2, 0, 1]] },
    { n: [-1, 0, 0], v: [[x1, y1, z1, 0, 0], [x1, y1, z2, 1, 0], [x1, y2, z2, 1, 1], [x1, y2, z1, 0, 1]] },
  ];
  const idx = [0, 1, 2, 0, 2, 3];
  for (const f of faces) {
    for (const k of idx) {
      const vt = f.v[k];
      out.push(vt[0], vt[1], vt[2], f.n[0], f.n[1], f.n[2], col[0], col[1], col[2], vt[3], vt[4], emissive, liveSlot);
    }
  }
}

/**
 * Pushes an articulated local box part of the 3D Mini Cleanroom Engineer:
 *   1. Rotates part around its local joint pivot (pivX, pivY, pivZ) by pitchX (limb swing!)
 *   2. Applies subtle torso forward lean (bodyTiltX)
 *   3. Rotates around Y by charYaw (0 = facing -Z North) and translates to (baseX, baseY, baseZ)
 */
function pushArticulatedBox(
  out: number[],
  // Local box bounds in character space (char faces -Z, +Y up, +X right)
  lx1: number, ly1: number, lz1: number,
  lx2: number, ly2: number, lz2: number,
  pivX: number, pivY: number, pivZ: number,
  limbPitchX: number,
  bodyTiltX: number,
  charYaw: number,
  baseX: number, baseY: number, baseZ: number,
  col: [number, number, number],
  emissive: number
): void {
  const cp = Math.cos(limbPitchX);
  const sp = Math.sin(limbPitchX);
  const ct = Math.cos(bodyTiltX);
  const st = Math.sin(bodyTiltX);
  const cy = Math.cos(charYaw);
  const sy = Math.sin(charYaw);

  const xfPt = (x: number, y: number, z: number): [number, number, number] => {
    // 1. Limb pitch around local joint pivot
    let px = x - pivX;
    let py = y - pivY;
    let pz = z - pivZ;
    const py1 = py * cp - pz * sp + pivY;
    const pz1 = py * sp + pz * cp + pivZ;
    px += pivX;
    // 2. Subtle whole-body lean around hip/feet (y=0.5)
    const by = py1 - 0.5;
    const py2 = by * ct - pz1 * st + 0.5;
    const pz2 = by * st + pz1 * ct;
    // 3. Character world yaw rotation (yaw=0 -> faces -Z)
    const wx = px * cy + pz2 * sy + baseX;
    const wy = py2 + baseY;
    const wz = -px * sy + pz2 * cy + baseZ;
    return [wx, wy, wz];
  };

  const xfNorm = (nx: number, ny: number, nz: number): [number, number, number] => {
    const ny1 = ny * cp - nz * sp;
    const nz1 = ny * sp + nz * cp;
    const ny2 = ny1 * ct - nz1 * st;
    const nz2 = ny1 * st + nz1 * ct;
    return [nx * cy + nz2 * sy, ny2, -nx * sy + nz2 * cy];
  };

  const faces: Array<{ n: [number, number, number]; v: Array<[number, number, number, number, number]> }> = [
    { n: [0, 1, 0], v: [[lx1, ly2, lz2, 0, 0], [lx2, ly2, lz2, 1, 0], [lx2, ly2, lz1, 1, 1], [lx1, ly2, lz1, 0, 1]] },
    { n: [0, -1, 0], v: [[lx1, ly1, lz1, 0, 0], [lx2, ly1, lz1, 1, 0], [lx2, ly1, lz2, 1, 1], [lx1, ly1, lz2, 0, 1]] },
    { n: [0, 0, 1], v: [[lx1, ly1, lz2, 0, 0], [lx2, ly1, lz2, 1, 0], [lx2, ly2, lz2, 1, 1], [lx1, ly2, lz2, 0, 1]] },
    { n: [0, 0, -1], v: [[lx2, ly1, lz1, 0, 0], [lx1, ly1, lz1, 1, 0], [lx1, ly2, lz1, 1, 1], [lx2, ly2, lz1, 0, 1]] },
    { n: [1, 0, 0], v: [[lx2, ly1, lz2, 0, 0], [lx2, ly1, lz1, 1, 0], [lx2, ly2, lz1, 1, 1], [lx2, ly2, lz2, 0, 1]] },
    { n: [-1, 0, 0], v: [[lx1, ly1, lz1, 0, 0], [lx1, ly1, lz2, 1, 0], [lx1, ly2, lz2, 1, 1], [lx1, ly2, lz1, 0, 1]] },
  ];
  const idx = [0, 1, 2, 0, 2, 3];
  for (const f of faces) {
    const rn = xfNorm(f.n[0], f.n[1], f.n[2]);
    for (const k of idx) {
      const vt = f.v[k];
      const rp = xfPt(vt[0], vt[1], vt[2]);
      out.push(rp[0], rp[1], rp[2], rn[0], rn[1], rn[2], col[0], col[1], col[2], vt[3], vt[4], emissive, -1);
    }
  }
}

/**
 * Builds the 3D Articulated Mini Cleanroom Engineer ("Silicon Explorer") + Twin Ion Jetpack + Drop-Shadow!
 * Returns the world-space tip of the engineer's right-hand grapple/probe emitter so 3D beams fire right from their hand!
 */
function buildCleanroomEngineerMesh(
  out: number[],
  px: number,
  feetY: number,
  pz: number,
  charYaw: number,
  walkPhase: number,
  moveBlend: number,
  grounded: boolean,
  vy: number,
  jetpacking: boolean,
  viaLifting: boolean,
  grappling: boolean,
  actionPulse: number,
  shadowY: number,
  elapsed: number
): { handX: number; handY: number; handZ: number } {
  const whiteSuit: [number, number, number] = [0.92, 0.96, 1.0];
  const suitShade: [number, number, number] = [0.76, 0.84, 0.94];
  const darkTrim: [number, number, number] = [0.13, 0.19, 0.29];
  const jetMetal: [number, number, number] = [0.24, 0.32, 0.44];
  const cyanGlow: [number, number, number] = [0.06, 0.92, 1.0];
  const visorCol: [number, number, number] =
    grappling || viaLifting
      ? [0.18, 0.98, 0.68]
      : jetpacking
      ? [1.0, 0.78, 0.18]
      : actionPulse > 0.15
      ? [1.0, 0.92, 0.45]
      : [0.08, 0.95, 1.0];

  const thrustActive = jetpacking || viaLifting || grappling;
  const stride = grounded ? Math.sin(walkPhase) * 0.68 * moveBlend : 0;
  const runBounce = grounded ? Math.abs(Math.sin(walkPhase)) * 0.08 * moveBlend : 0;
  const idleBreath = grounded && moveBlend < 0.1 ? Math.sin(elapsed * 2.8) * 0.025 : 0;
  const bodyTiltX = thrustActive
    ? -0.22 * Math.max(0.4, moveBlend)
    : grounded
    ? -0.14 * moveBlend
    : Math.max(-0.22, Math.min(0.18, -vy * 0.02));

  const leftLegPitch = grounded ? stride : thrustActive ? -0.28 : vy > 0 ? 0.30 : -0.18;
  const rightLegPitch = grounded ? -stride : thrustActive ? -0.14 : vy > 0 ? -0.22 : 0.20;
  // NOTE: Limbs hang down from shoulder/hip pivots (py = y - pivY < 0), and character faces -Z.
  // Under pz1 = py * sin(pitch) + pz * cos(pitch), POSITIVE pitch swings the limb FORWARD (-Z),
  // while NEGATIVE pitch swings the limb BACKWARD (+Z).
  const leftArmPitch = grounded ? -stride * 0.85 : thrustActive ? -0.38 : 0.45;
  const rightArmPitch =
    grappling || actionPulse > 0.1
      ? 1.35 // Raises right arm FORWARD (-Z) to fire Grapple Hook / Voltage Logic Probe!
      : grounded
      ? stride * 0.85
      : thrustActive
      ? -0.32
      : 0.45;

  const yBase = feetY + runBounce + idleBreath;

  // 1. Mario / Astro-style Soft Circular Grounded Contact Drop-Shadow Quad (no square edges!)
  const heightAbove = Math.max(0, feetY - shadowY);
  const shadowRad = Math.max(0.28, 0.62 - heightAbove * 0.022);
  const sy = shadowY + 0.03;
  const sQuad: Array<[number, number, number, number, number]> = [
    [px - shadowRad, sy, pz + shadowRad, 0, 0],
    [px + shadowRad, sy, pz + shadowRad, 1, 0],
    [px + shadowRad, sy, pz - shadowRad, 1, 1],
    [px - shadowRad, sy, pz - shadowRad, 0, 1],
  ];
  for (const k of [0, 1, 2, 0, 2, 3]) {
    const vt = sQuad[k];
    out.push(vt[0], vt[1], vt[2], 0, 1, 0, 0.01, 0.02, 0.06, vt[3], vt[4], -1.0, -1);
  }

  // 2. Left & Right Articulated Legs + Anti-Static Boots
  for (const side of [-1, 1] as const) {
    const lx = side * 0.14;
    const legPitch = side === -1 ? leftLegPitch : rightLegPitch;
    // Thigh & Shin
    pushArticulatedBox(
      out,
      lx - 0.09, 0.18, -0.09, lx + 0.09, 0.62, 0.09,
      lx, 0.62, 0, legPitch, bodyTiltX, charYaw, px, yBase, pz,
      whiteSuit, 0.14
    );
    // Cyan Knee Guard Stripe
    pushArticulatedBox(
      out,
      lx - 0.095, 0.34, -0.105, lx + 0.095, 0.42, -0.05,
      lx, 0.62, 0, legPitch, bodyTiltX, charYaw, px, yBase, pz,
      cyanGlow, 0.55
    );
    // Cleanroom Boot (slightly longer toward -Z toes)
    pushArticulatedBox(
      out,
      lx - 0.105, 0.0, -0.16, lx + 0.105, 0.19, 0.11,
      lx, 0.62, 0, legPitch, bodyTiltX, charYaw, px, yBase, pz,
      darkTrim, 0.12
    );
  }

  // 3. Cleanroom Bunny-Suit Torso + Utility Belt + Luminous Chest Core
  pushArticulatedBox(
    out,
    -0.24, 0.60, -0.16, 0.24, 1.18, 0.16,
    0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
    whiteSuit, 0.16
  );
  // Utility Belt
  pushArticulatedBox(
    out,
    -0.255, 0.60, -0.175, 0.255, 0.70, 0.175,
    0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
    darkTrim, 0.14
  );
  // Glowing EEENHUB Chest Core Strip (front -Z)
  pushArticulatedBox(
    out,
    -0.11, 0.86, -0.18, 0.11, 1.04, -0.14,
    0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
    visorCol, 0.90
  );
  // Shoulder Collar Rim
  pushArticulatedBox(
    out,
    -0.27, 1.12, -0.18, 0.27, 1.20, 0.18,
    0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
    suitShade, 0.18
  );

  // 4. Left & Right Articulated Arms + Right-Hand Mini Probe / Grapple Emitter
  for (const side of [-1, 1] as const) {
    const ax = side * 0.33;
    const armPitch = side === -1 ? leftArmPitch : rightArmPitch;
    pushArticulatedBox(
      out,
      ax - 0.08, 0.66, -0.08, ax + 0.08, 1.14, 0.08,
      ax, 1.10, 0, armPitch, bodyTiltX, charYaw, px, yBase, pz,
      whiteSuit, 0.15
    );
    // Anti-static Glove
    pushArticulatedBox(
      out,
      ax - 0.085, 0.56, -0.09, ax + 0.085, 0.67, 0.09,
      ax, 1.10, 0, armPitch, bodyTiltX, charYaw, px, yBase, pz,
      darkTrim, 0.12
    );
    // Right-hand Laser Probe / Grapple Emitter Nozzle
    if (side === 1) {
      pushArticulatedBox(
        out,
        ax - 0.05, 0.44, -0.14, ax + 0.05, 0.60, -0.02,
        ax, 1.10, 0, armPitch, bodyTiltX, charYaw, px, yBase, pz,
        cyanGlow, grappling || actionPulse > 0.1 ? 1.25 : 0.65
      );
    }
  }

  // 5. Iconic Stylized Cleanroom Helmet (Astro-Bot proportions — instant silhouette from 3RD & ISO!)
  const headBob = Math.sin(elapsed * 3.4) * 0.015;
  // Main Helmet Shell
  pushArticulatedBox(
    out,
    -0.29, 1.20 + headBob, -0.27, 0.29, 1.72 + headBob, 0.27,
    0, 1.20, 0, 0, bodyTiltX * 0.45, charYaw, px, yBase, pz,
    whiteSuit, 0.18
  );
  // Stepped Helmet Crown Cap
  pushArticulatedBox(
    out,
    -0.22, 1.72 + headBob, -0.20, 0.22, 1.79 + headBob, 0.20,
    0, 1.20, 0, 0, bodyTiltX * 0.45, charYaw, px, yBase, pz,
    suitShade, 0.22
  );
  // Dark Glossy Visor Bezel Frame (front -Z)
  pushArticulatedBox(
    out,
    -0.25, 1.30 + headBob, -0.295, 0.25, 1.62 + headBob, -0.22,
    0, 1.20, 0, 0, bodyTiltX * 0.45, charYaw, px, yBase, pz,
    darkTrim, 0.10
  );
  // Expressive Luminous Visor Glass + Dual Eye Glow Bars
  pushArticulatedBox(
    out,
    -0.21, 1.34 + headBob, -0.305, 0.21, 1.58 + headBob, -0.26,
    0, 1.20, 0, 0, bodyTiltX * 0.45, charYaw, px, yBase, pz,
    visorCol, 0.92
  );
  // Bright Visor Eye Highlights (subtle cute robotic glint!)
  for (const ex of [-0.095, 0.095]) {
    pushArticulatedBox(
      out,
      ex - 0.04, 1.43 + headBob, -0.315, ex + 0.04, 1.50 + headBob, -0.29,
      0, 1.20, 0, 0, bodyTiltX * 0.45, charYaw, px, yBase, pz,
      [0.95, 1.0, 1.0], 1.45
    );
  }
  // Helmet Micro-Antenna & Beacon Tip
  pushArticulatedBox(
    out,
    0.13, 1.76 + headBob, 0.02, 0.17, 1.96 + headBob, 0.06,
    0, 1.20, 0, 0, bodyTiltX * 0.45, charYaw, px, yBase, pz,
    darkTrim, 0.25
  );
  pushArticulatedBox(
    out,
    0.11, 1.95 + headBob, 0.0, 0.19, 2.04 + headBob, 0.08,
    0, 1.20, 0, 0, bodyTiltX * 0.45, charYaw, px, yBase, pz,
    visorCol, 1.30
  );

  // 6. Twin Ion Jetpack Mounted on Back (+Z) + Animated Flickering Plasma Plumes!
  pushArticulatedBox(
    out,
    -0.21, 0.72, 0.16, 0.21, 1.12, 0.30,
    0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
    jetMetal, 0.20
  );
  // Central Cyan Power Cell on Jetpack Back
  pushArticulatedBox(
    out,
    -0.06, 0.80, 0.28, 0.06, 1.05, 0.33,
    0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
    thrustActive ? [1.0, 0.82, 0.20] : cyanGlow, thrustActive ? 1.35 : 0.85
  );
  // Twin Thruster Nozzles & Live Plasma Exhaust Flames
  const flicker = 0.75 + 0.35 * Math.sin(elapsed * 42) + 0.18 * Math.cos(elapsed * 73);
  for (const jx of [-0.15, 0.15]) {
    pushArticulatedBox(
      out,
      jx - 0.075, 0.66, 0.17, jx + 0.075, 1.08, 0.34,
      0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
      jetMetal, 0.22
    );
    // Nozzle Lip Ring
    pushArticulatedBox(
      out,
      jx - 0.085, 0.60, 0.16, jx + 0.085, 0.67, 0.35,
      0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
      darkTrim, 0.18
    );

    if (thrustActive) {
      const flameLen = (jetpacking ? 0.92 : 0.68) * flicker;
      // Outer Neon-Cyan / Gold Plasma Plume
      pushArticulatedBox(
        out,
        jx - 0.075, 0.60 - flameLen, 0.18, jx + 0.075, 0.61, 0.33,
        0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
        viaLifting ? [0.18, 0.98, 0.68] : [0.06, 0.82, 1.0],
        1.45
      );
      // Inner White-Hot Ion Core
      pushArticulatedBox(
        out,
        jx - 0.038, 0.60 - flameLen * 0.62, 0.22, jx + 0.038, 0.61, 0.29,
        0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
        [0.95, 0.99, 1.0],
        1.80
      );
    } else {
      // Subtle Idle Ion Pilot Glow at Nozzle Tip
      pushArticulatedBox(
        out,
        jx - 0.04, 0.56, 0.21, jx + 0.04, 0.61, 0.29,
        0, 0.62, 0, 0, bodyTiltX, charYaw, px, yBase, pz,
        cyanGlow, 0.85
      );
    }
  }

  // Exact world-space tip of right-hand Grapple / Voltage Probe Emitter (matches +1.35 rad forward pose!)
  const fx = -Math.sin(charYaw);
  const fz = -Math.cos(charYaw);
  const rx = Math.cos(charYaw);
  const rz = -Math.sin(charYaw);
  const forwardReach = grappling || actionPulse > 0.1 ? 0.58 : 0.32;
  const handHeight = grappling || actionPulse > 0.1 ? 1.05 : 0.62;
  return {
    handX: px + rx * 0.33 + fx * forwardReach,
    handY: yBase + handHeight,
    handZ: pz + rz * 0.33 + fz * forwardReach,
  };
}

// ============================================================================
// MAIN REACT COMPONENT
// ============================================================================

export const SiliconWalkFpvOverlay: React.FC<SiliconWalkFpvOverlayProps> = ({
  lang,
  cellName,
  boxes,
  labels,
  mosfets,
  nets,
  flylines,
  drcViolations,
  tech,
  simResult,
  simInputMap = {},
  onToggleSimInput,
  tranReplay = null,
  onOpenSpiceSim,
  onExit,
}) => {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [camMode, setCamMode] = useState<CameraMode>('3rd');
  const [xrayMode, setXrayMode] = useState<XRayStackMode>('all');
  const [colorMode, setColorMode] = useState<SiliconWalkColorMode>('voltage');
  // Live 3D SPICE Transient Replay state (60 FPS GPU palette + 3D current streams)
  const [replayActive, setReplayActive] = useState<boolean>(() =>
    Boolean(tranReplay?.initialActive)
  );
  const [replayPlaying, setReplayPlaying] = useState<boolean>(() =>
    Boolean(tranReplay ? tranReplay.initialPlaying : true)
  );
  const [replaySpeed, setReplaySpeed] = useState<0.15 | 0.5 | 1 | 2>(
    () => tranReplay?.initialSpeed ?? 0.5
  );
  const [replayLoop, setReplayLoop] = useState<boolean>(
    () => tranReplay?.initialLoop ?? true
  );
  const [replayShowCurrents, setReplayShowCurrents] = useState<boolean>(true);
  const [replayElectronFlow, setReplayElectronFlow] = useState<boolean>(
    () => tranReplay?.initialElectronFlow ?? true
  );
  const [noSimHintDismissed, setNoSimHintDismissed] = useState<boolean>(false);
  const peakSpikeCursorRef = useRef<number>(0);
  const netCarrierPhaseRef = useRef<Map<string, number>>(new Map());
  const mosCarrierPhaseRef = useRef<Map<string, number>>(new Map());
  const [replayHudSnap, setReplayHudSnap] = useState<{
    frac: number;
    timeNs: number;
    iddUa: number;
    powerUw: number;
    activeMosCount: number;
    standingNetV?: number;
    cycleLabel?: string;
    busSummary?: string;
  }>(() => ({
    frac: tranReplay?.initialFrac ?? 0,
    timeNs: tranReplay ? tranReplay.summary.tStartNs + (tranReplay.initialFrac ?? 0) * tranReplay.summary.durationNs : 0,
    iddUa: 0,
    powerUw: 0,
    activeMosCount: 0,
  }));
  const replayFracRef = useRef<number>(tranReplay?.initialFrac ?? 0);
  const replayNetOrderRef = useRef<string[]>([]);
  const replayTexBufRef = useRef<Uint8Array | null>(null);
  const [pinnedTarget, setPinnedTarget] = useState<TargetInfo | null>(null);
  const [tourIdx, setTourIdx] = useState(0);
  const [missionToast, setMissionToast] = useState<string | null>(null);
  const [phaseLabel, setPhaseLabel] = useState<'diving' | 'active' | 'exiting'>('diving');
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [buildProgress, setBuildProgress] = useState<{
    active: boolean;
    pct: number;
    done: number;
    total: number;
    stage: 'index' | 'mesh' | 'vias' | 'ready';
  }>(() => ({
    active: boxes.length > 350,
    pct: boxes.length > 350 ? 5 : 100,
    done: 0,
    total: boxes.length,
    stage: boxes.length > 350 ? 'index' : 'ready',
  }));
  const isBuildingRef = useRef<boolean>(boxes.length > 350);
  const exitingImmediateRef = useRef<boolean>(false);
  const minimapCacheRef = useRef<{ canvas: HTMLCanvasElement | null; size: number; version: number }>({
    canvas: null,
    size: 0,
    version: -1,
  });
  const [hudStatus, setHudStatus] = useState<{
    surface: string;
    netName: string | null;
    altUm: string;
    nearViaLayer: string | null;
  }>({ surface: 'WAFER', netName: null, altUm: '0.00', nearViaLayer: null });

  const [viewportInfo, setViewportInfo] = useState<{
    vw: number;
    vh: number;
    isCoarse: boolean;
  }>(() => ({
    vw: typeof window !== 'undefined' ? window.innerWidth : 1440,
    vh: typeof window !== 'undefined' ? window.innerHeight : 900,
    isCoarse:
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0
        : false,
  }));
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);
  const [touchJetActive, setTouchJetActive] = useState(false);
  const [touchDescActive, setTouchDescActive] = useState(false);

  useEffect(() => {
    const syncViewport = () => {
      setViewportInfo({
        vw: window.innerWidth,
        vh: window.innerHeight,
        isCoarse:
          (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
          navigator.maxTouchPoints > 0,
      });
    };
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, []);

  const isCompactHud = viewportInfo.vw < 1024 || viewportInfo.vh < 540;
  const isShortLandscape = viewportInfo.vh < 500;
  const showTouchControls = isCompactHud || viewportInfo.isCoarse;

  useEffect(() => {
    const id = requestAnimationFrame(() => setOverlayVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  const showHudToast = useCallback((msg: string) => {
    setMissionToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setMissionToast(null), 2500);
  }, []);

  // Compute circuit center & extents in lambda coordinates
  const chipBounds = useMemo(() => {
    if (boxes.length === 0) {
      return { cx: 20, cy: 20, minX: 0, maxX: 40, minY: 0, maxY: 40, span: 40 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, b.x1, b.x2);
      maxX = Math.max(maxX, b.x1, b.x2);
      minY = Math.min(minY, b.y1, b.y2);
      maxY = Math.max(maxY, b.y1, b.y2);
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const span = Math.max(24, maxX - minX, maxY - minY);
    return { cx, cy, minX, maxX, minY, maxY, span };
  }, [boxes]);

  const lambdaToWorld = useCallback(
    (lx: number, ly: number): { wx: number; wz: number } => ({
      wx: lx - chipBounds.cx,
      wz: -(ly - chipBounds.cy),
    }),
    [chipBounds.cx, chipBounds.cy]
  );

  // Build inspectable 3D targets (Ports + MOSFETs + DRC anomalies)
  const targets = useMemo<TargetInfo[]>(() => {
    const out: TargetInfo[] = [];
    const seen = new Set<string>();
    const inputSet = new Set(Object.keys(simInputMap));
    const vdd = tech.defaultVdd ?? 1.8;

    for (const lbl of labels) {
      const { wx, wz } = lambdaToWorld(lbl.x, lbl.y);
      const band = getLayerBand(lbl.layer, tech);
      const key = `p:${lbl.text}:${Math.round(lbl.x)}:${Math.round(lbl.y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const up = lbl.text.toUpperCase();
      const isPower = up === 'VDD' || up === 'GND' || up === 'VSS' || up === '0';
      const isInput = inputSet.has(lbl.text) || up === 'IN' || up === 'A' || up === 'B';
      const nodeV = simResult?.nodeVoltages?.[lbl.text];
      const liveBeaconHex =
        nodeV !== undefined
          ? voltageNormToHex(nodeV / Math.max(0.2, vdd))
          : up === 'VDD'
          ? '#ff4d2e'
          : up === 'GND' || up === 'VSS'
          ? '#38bdf8'
          : isInput
          ? '#fbbf24'
          : '#00f0ff';
      out.push({
        id: key,
        kind: 'port',
        title: lbl.text,
        subtitle: `${lbl.layer.toUpperCase()}${
          nodeV !== undefined ? ` · ${nodeV.toFixed(2)}V (${nodeV >= vdd * 0.5 ? 'HIGH' : 'LOW'})` : ''
        }`,
        detailLine: isPower
          ? lang === 'en'
            ? `Supply Rail · (${Math.round(lbl.x)}λ, ${Math.round(lbl.y)}λ)`
            : `Besleme Hattı · (${Math.round(lbl.x)}λ, ${Math.round(lbl.y)}λ)`
          : isInput
          ? lang === 'en'
            ? `Interactive Input · Press E or click Flip to toggle 0 ↔ 1`
            : `Etkileşimli Giriş · E veya Değiştir ile 0 ↔ 1`
          : lang === 'en'
          ? `Signal Node · Layer ${lbl.layer.toUpperCase()} (${Math.round(lbl.x)}λ, ${Math.round(lbl.y)}λ)`
          : `Sinyal Düğümü · Katman ${lbl.layer.toUpperCase()} (${Math.round(lbl.x)}λ, ${Math.round(lbl.y)}λ)`,
        wx,
        wy: band.y2 + 1.35,
        wz,
        lx: Math.round(lbl.x),
        ly: Math.round(lbl.y),
        layer: lbl.layer,
        color: liveBeaconHex,
        canToggleInput: !isPower && isInput && Boolean(onToggleSimInput),
        netName: lbl.text,
        nodeVoltage: nodeV,
      });
    }

    for (const m of mosfets) {
      const lx = (m.channelBbox.x1 + m.channelBbox.x2) * 0.5;
      const ly = (m.channelBbox.y1 + m.channelBbox.y2) * 0.5;
      const { wx, wz } = lambdaToWorld(lx, ly);
      const wUm = (m.wLambda * tech.lambdaUm).toFixed(2);
      const lUm = (m.lLambda * tech.lambdaUm).toFixed(2);
      const vG = simResult?.nodeVoltages?.[m.gateNet];
      const vD = simResult?.nodeVoltages?.[m.drainNet];
      const vS = simResult?.nodeVoltages?.[m.sourceNet];
      const vStr =
        vG !== undefined && vS !== undefined
          ? `VG=${vG.toFixed(2)}V · VD=${(vD ?? 0).toFixed(2)}V · VS=${vS.toFixed(2)}V`
          : `G:${m.gateNet} · D:${m.drainNet} · S:${m.sourceNet}`;
      out.push({
        id: `m:${m.id}`,
        kind: 'mosfet',
        title: `${m.id} (${m.type.toUpperCase()})`,
        subtitle: `W/L = ${m.wLambda}λ/${m.lLambda}λ (${wUm}µm / ${lUm}µm)`,
        detailLine: vStr,
        wx,
        wy: 1.65,
        wz,
        lx: Math.round(lx),
        ly: Math.round(ly),
        layer: 'poly',
        color: m.type === 'pmos' ? '#fb923c' : '#34d399',
      });
    }

    for (const v of drcViolations.slice(0, 12)) {
      const lx = (v.bbox.x1 + v.bbox.x2) * 0.5;
      const ly = (v.bbox.y1 + v.bbox.y2) * 0.5;
      const { wx, wz } = lambdaToWorld(lx, ly);
      out.push({
        id: `drc:${v.id}`,
        kind: 'drc',
        title: `DRC: ${v.ruleCode}`,
        subtitle: v.message,
        detailLine:
          lang === 'en'
            ? `Inspection Hotspot · (${Math.round(lx)}λ, ${Math.round(ly)}λ)`
            : `DRC İnceleme Noktası · (${Math.round(lx)}λ, ${Math.round(ly)}λ)`,
        wx,
        wy: 2.2,
        wz,
        lx: Math.round(lx),
        ly: Math.round(ly),
        layer: 'metal1',
        color: '#ff3b5c',
        drcViolation: v,
      });
    }

    return out;
  }, [labels, mosfets, drcViolations, tech, lambdaToWorld, simInputMap, simResult, onToggleSimInput, lang]);

  const tourLandmarks = useMemo<TargetInfo[]>(() => {
    const inputs = targets.filter((t) => t.kind === 'port' && t.canToggleInput);
    const devices = targets.filter((t) => t.kind === 'mosfet');
    const outputs = targets.filter(
      (t) => t.kind === 'port' && !t.canToggleInput && !/^(VDD|GND|VSS|0)$/i.test(t.title.trim())
    );
    const drcs = targets.filter((t) => t.kind === 'drc');
    const supplies = targets.filter((t) => t.kind === 'port' && /^(VDD|GND|VSS)$/i.test(t.title.trim()));
    return [...inputs, ...devices, ...outputs, ...drcs, ...supplies];
  }, [targets]);

  const activeLandmark = tourLandmarks.length > 0 ? tourLandmarks[tourIdx % tourLandmarks.length] : null;
  const toggleableInputs = useMemo(
    () => targets.filter((t) => t.kind === 'port' && t.canToggleInput && t.netName),
    [targets]
  );
  const primaryToggleInput = toggleableInputs[0] || null;

  // Expanding 3D shockwave ring whenever a pin voltage is toggled live!
  const flipPulseRef = useRef<{
    active: boolean;
    wx: number;
    wy: number;
    wz: number;
    t: number;
    rgb: [number, number, number];
  }>({ active: false, wx: 0, wy: 2, wz: 0, t: 1, rgb: [1, 0.35, 0.14] });

  const spawnFlipPulseAtTarget = useCallback(
    (target: TargetInfo, nextHigh: boolean) => {
      flipPulseRef.current = {
        active: true,
        wx: target.wx,
        wy: Math.max(1.0, target.wy - 0.6),
        wz: target.wz,
        t: 0,
        rgb: nextHigh ? [1.0, 0.36, 0.12] : [0.22, 0.74, 0.98],
      };
    },
    []
  );

  // Spawn our Mini Cleanroom Engineer cleanly on the open south wafer plaza looking straight at the chip (unclamped — NEVER inside large chips!)
  const startSpawn = useMemo(() => {
    const safe = computeSafePlazaSpawn(chipBounds, [], PLAYER_RADIUS, EYE_HEIGHT);
    return {
      x: safe.x,
      y: safe.y,
      z: safe.z,
      yaw: 0,
      pitch: -0.44, // Elevated Mario / Astro Bot chase angle so the whole silicon skyline frames cleanly!
    };
  }, [chipBounds]);

  const camRef = useRef({
    // Player physical world position (y = eye level = feetY + EYE_HEIGHT)
    x: startSpawn.x,
    y: startSpawn.y,
    z: startSpawn.z,
    vy: 0,
    // Camera orbit angles & distance
    yaw: startSpawn.yaw,
    pitch: startSpawn.pitch,
    camDist: 9.4,
    targetCamDist: 9.4,
    camMode: '3rd' as CameraMode,
    // Smoothed camera world position (for buttery Nintendo spring-follow!)
    smoothCamX: startSpawn.x,
    smoothCamY: startSpawn.y + 4.4,
    smoothCamZ: startSpawn.z + 9.4,
    // Articulated Mini Engineer visual state
    charYaw: startSpawn.yaw,
    walkPhase: 0,
    moveBlend: 0,
    jetpacking: false,
    actionPulse: 0,
    grounded: true,
    standingLayer: 'WAFER',
    standingNet: null as string | null,
    landDip: 0,
    // Via Lift vertical elevator state
    viaLift: {
      active: false,
      t: 0,
      duration: 0.42,
      startX: 0,
      startY: EYE_HEIGHT,
      startZ: 0,
      targetX: 0,
      targetY: EYE_HEIGHT,
      targetZ: 0,
      targetLayer: 'METAL1',
    },
    nearbyVia: null as ViaElevator | null,
    // Electrostatic Grapple Hook zip-line state
    grapple: {
      active: false,
      t: 0,
      duration: 0.42,
      startX: 0,
      startY: EYE_HEIGHT,
      startZ: 0,
      hx: 0,
      hy: 0,
      hz: 0,
      landX: 0,
      landY: EYE_HEIGHT,
      landZ: 0,
      layer: 'metal1' as LayerId,
    },
    grappleHit: null as GrappleHit | null,
    // Cinematic state: 'diving' -> 'active' -> 'exiting' (real wall-clock paced so large chips never drag!)
    phase: 'diving' as 'diving' | 'active' | 'exiting',
    phaseTime: 0,
    diveWallStart: typeof performance !== 'undefined' ? performance.now() : 0,
    exitWallStart: 0,
    exitStart: { x: 0, y: 5, z: 20, lx: 0, ly: 1, lz: 0 },
    aimedTarget: null as TargetInfo | null,
  });

  const keysRef = useRef<Set<string>>(new Set());
  const mouseRef = useRef<{ x: number; y: number; inside: boolean }>({ x: 0, y: 0, inside: false });
  const dragLookRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });
  // Multi-touch mobile gamepad & viewport gesture refs (zero 60 FPS React re-render overhead!)
  const joyKnobRef = useRef<HTMLDivElement | null>(null);
  const touchJoyRef = useRef<{
    active: boolean;
    pointerId: number | null;
    cx: number;
    cy: number;
    maxR: number;
    dx: number;
    dy: number;
  }>({ active: false, pointerId: null, cx: 0, cy: 0, maxR: 36, dx: 0, dy: 0 });
  const touchHoldRef = useRef<{ jetpack: boolean; descend: boolean }>({
    jetpack: false,
    descend: false,
  });
  const touchOrbitRef = useRef<{
    mode: 'none' | 'orbit' | 'pinch';
    id1: number | null;
    id2: number | null;
    lastX: number;
    lastY: number;
    startX: number;
    startY: number;
    moved: boolean;
    lastPinchDist: number;
  }>({
    mode: 'none',
    id1: null,
    id2: null,
    lastX: 0,
    lastY: 0,
    startX: 0,
    startY: 0,
    moved: false,
    lastPinchDist: 0,
  });
  const lastVpRef = useRef<Float32Array | null>(null);

  const mosChannelGeos = useMemo(
    () => buildMosfetChannel3DGeos(mosfets, boxes, chipBounds.cx, chipBounds.cy),
    [mosfets, boxes, chipBounds.cx, chipBounds.cy]
  );

  const liveRef = useRef({
    boxes,
    labels,
    mosfets,
    mosChannelGeos,
    nets,
    flylines,
    drcViolations,
    targets,
    activeLandmark,
    tech,
    simResult,
    xrayMode,
    colorMode,
    pinnedTarget,
    lang,
    cellName,
    chipBounds,
    tranReplay,
    replayActive,
    replayPlaying,
    replaySpeed,
    replayLoop,
    replayShowCurrents,
    replayElectronFlow,
  });
  liveRef.current = {
    boxes,
    labels,
    mosfets,
    mosChannelGeos,
    nets,
    flylines,
    drcViolations,
    targets,
    activeLandmark,
    tech,
    simResult,
    xrayMode,
    colorMode,
    pinnedTarget,
    lang,
    cellName,
    chipBounds,
    tranReplay,
    replayActive,
    replayPlaying,
    replaySpeed,
    replayLoop,
    replayShowCurrents,
    replayElectronFlow,
  };

  // Switch Camera Mode cleanly (3RD <-> ISO <-> 1ST)
  const applyCameraMode = useCallback(
    (next: CameraMode, silent = false) => {
      const c = camRef.current;
      c.camMode = next;
      if (next === '3rd') {
        c.targetCamDist = 9.4;
        c.pitch = -0.44;
        if (document.pointerLockElement) document.exitPointerLock?.();
      } else if (next === 'iso') {
        c.targetCamDist = Math.min(24, Math.max(15.5, chipBounds.span * 0.44));
        c.yaw = 0.62;
        c.pitch = -0.68;
        if (document.pointerLockElement) document.exitPointerLock?.();
      } else {
        c.pitch = Math.max(-0.6, Math.min(0.4, -0.06));
      }
      setCamMode(next);
      if (!silent) {
        showHudToast(
          next === '3rd'
            ? lang === 'en'
              ? '🎥 3rd-Person Explorer (Drag to orbit · Space Jump / Hold Jetpack)'
              : '🎥 3. Şahıs Keşif Kamerası (Sürükleyip döndür · Space Zıpla / Jetpack)'
            : next === 'iso'
            ? lang === 'en'
              ? '🗺️ 45° Isometric Platformer Cam — Full Die Overview!'
              : '🗺️ 45° İzometrik Platform Kamerası — Tüm Çip Görünümü!'
            : lang === 'en'
            ? '👁️ 1st-Person Visor View — Eye-Level Silicon Inspection!'
            : '👁️ 1. Şahıs Vizör Görünümü — Göz Hizası Silikon İncelemesi!'
        );
      }
    },
    [chipBounds.span, lang, showHudToast]
  );

  const cycleCameraMode = useCallback(() => {
    const cur = camRef.current.camMode;
    const next: CameraMode = cur === '3rd' ? 'iso' : cur === 'iso' ? '1st' : '3rd';
    applyCameraMode(next);
  }, [applyCameraMode]);

  // Cycle X-Ray Stack Visibility (ALL -> FEOL Transistors -> BEOL Metals & Vias)
  const cycleXRayMode = useCallback(() => {
    setXrayMode((prev) => {
      const next: XRayStackMode = prev === 'all' ? 'feol' : prev === 'feol' ? 'beol' : 'all';
      showHudToast(
        next === 'feol'
          ? lang === 'en'
            ? '🔬 X-Ray FEOL: Upper Metals hidden — Transistors & Poly exposed!'
            : '🔬 X-Ray FEOL: Üst Metaller gizlendi — Transistörler ve Poly açık!'
          : next === 'beol'
          ? lang === 'en'
            ? '⚡ X-Ray BEOL: Substrate hidden — 3D Metal Highways & Vias isolated!'
            : '⚡ X-Ray BEOL: Taban gizlendi — 3B Metal Köprüleri ve Via’lar izole!'
          : lang === 'en'
          ? '🌐 Full 3D Silicon Stack restored (All CMOS Layers)'
          : '🌐 Tam 3B Silikon Yığını geri yüklendi (Tüm CMOS Katmanları)'
      );
      return next;
    });
  }, [lang, showHudToast]);

  // Orient toward next Classroom Tour Landmark (Q key or button!)
  const cycleLandmarkTour = useCallback(() => {
    if (tourLandmarks.length === 0) return;
    const nextIdx = (tourIdx + 1) % tourLandmarks.length;
    setTourIdx(nextIdx);
    const wp = tourLandmarks[nextIdx];
    setPinnedTarget(wp);
    const c = camRef.current;
    const dx = wp.wx - c.x;
    const dz = wp.wz - c.z;
    c.yaw = Math.atan2(-dx, -dz);
    c.charYaw = c.yaw;
    if (c.camMode === '1st') {
      const horiz = Math.max(0.1, Math.hypot(dx, dz));
      c.pitch = Math.max(-1.0, Math.min(0.8, Math.atan2(wp.wy - c.y, horiz)));
    }
    showHudToast(
      lang === 'en'
        ? `🧭 Landmark [${nextIdx + 1}/${tourLandmarks.length}]: ${wp.title}`
        : `🧭 Nokta [${nextIdx + 1}/${tourLandmarks.length}]: ${wp.title}`
    );
  }, [tourLandmarks, tourIdx, lang, showHudToast]);

  // Trigger smooth cinematic reverse-ascension exit (instant only if still loading or on 2nd Exit/Esc press)
  const triggerCinematicExit = useCallback(() => {
    liveRef.current.tranReplay?.onSyncFrac?.(replayFracRef.current);
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    const c = camRef.current;
    if (isBuildingRef.current || c.phase === 'exiting') {
      exitingImmediateRef.current = true;
      onExit();
      return;
    }
    c.exitStart = {
      x: c.smoothCamX,
      y: c.smoothCamY,
      z: c.smoothCamZ,
      lx: c.x,
      ly: c.y - 0.3,
      lz: c.z,
    };
    c.phase = 'exiting';
    c.phaseTime = 0;
    c.exitWallStart = performance.now();
    setPhaseLabel('exiting');
  }, [onExit]);

  // Build WebGL geometry buffers, O(1) spatial-hash net/via lookups & cached minimap in non-blocking chunks
  const solidMeshRef = useRef<{ data: Float32Array; vertCount: number; version: number }>({
    data: new Float32Array(0),
    vertCount: 0,
    version: 0,
  });
  const collidersRef = useRef<ColliderBox[]>([]);
  const colliderGridRef = useRef<{ cellSize: number; map: Map<string, ColliderBox[]> }>({
    cellSize: 12,
    map: new Map(),
  });
  const replayTracesRef = useRef<ColliderBox[]>([]);
  const viasRef = useRef<ViaElevator[]>([]);

  useEffect(() => {
    let cancelled = false;
    let chunkRaf = 0;
    const totalBoxes = boxes.length;
    const useChunked = totalBoxes > 350;
    const { cx, cy } = chipBounds;
    const vddNominal = tech.defaultVdd ?? 1.8;
    const nodeVoltages = simResult?.nodeVoltages;

    if (useChunked) {
      isBuildingRef.current = true;
      setBuildProgress({ active: true, pct: 6, done: 0, total: totalBoxes, stage: 'index' });
    } else {
      isBuildingRef.current = false;
    }

    const resolvedCache = new Map<LayerId, ReturnType<typeof resolvePhysicalLayer>>();
    const bandCache = new Map<LayerId, ReturnType<typeof getLayerBand>>();
    const viaLayerCache = new Map<LayerId, boolean>();
    const getResolved = (lid: LayerId) => {
      let r = resolvedCache.get(lid);
      if (!r) {
        r = resolvePhysicalLayer(lid, tech);
        resolvedCache.set(lid, r);
      }
      return r;
    };
    const getBand = (lid: LayerId) => {
      let b = bandCache.get(lid);
      if (!b) {
        b = getLayerBand(lid, tech);
        bandCache.set(lid, b);
      }
      return b;
    };
    const checkViaLayer = (lid: LayerId) => {
      let v = viaLayerCache.get(lid);
      if (v === undefined) {
        v = isViaLayer(lid, tech);
        viaLayerCache.set(lid, v);
      }
      return v;
    };

    const verts: number[] = [];
    const colliders: ColliderBox[] = [];
    const viaColliders: ColliderBox[] = [];
    const METAL_BUCKET_SIZE = 16;
    const metalBuckets = new Map<string, Array<{ box: ColliderBox; pdkLabel: string }>>();
    const netOrder: string[] = [];
    const netIdxMap = new Map<string, number>();
    const getOrAddNetIdx = (netName: string | undefined): number => {
      if (!netName) return -1;
      const existing = netIdxMap.get(netName);
      if (existing !== undefined) return existing;
      if (netOrder.length >= REPLAY_TEX_MAX_NETS) return -1;
      const idx = netOrder.length;
      netOrder.push(netName);
      netIdxMap.set(netName, idx);
      return idx;
    };

    // 1. Massive dark obsidian wafer foundation slab beneath the chip (scales to any chip size!)
    const slabHalf = Math.max(110, chipBounds.span * 2.6);
    pushBoxPrism(verts, -slabHalf, -1.6, -slabHalf, slabHalf, -0.02, slabHalf, [0.025, 0.055, 0.11], 0.08);

    const netIndex = createNetTileSpatialIndex(nets, 16);
    let boxCursor = 0;

    const finalizeScene = () => {
      if (cancelled) return;

      // 2B. Luminous conducting MOSFET inversion-channel glow strips whenever a transistor is ON!
      if (simResult?.mosfetStates && xrayMode !== 'beol') {
        for (const m of mosfets) {
          if (simResult.mosfetStates[m.id] !== 'ON') continue;
          const mx1 = Math.min(m.channelBbox.x1, m.channelBbox.x2) - cx;
          const mx2 = Math.max(m.channelBbox.x1, m.channelBbox.x2) - cx;
          const mz1 = -(Math.max(m.channelBbox.y1, m.channelBbox.y2) - cy);
          const mz2 = -(Math.min(m.channelBbox.y1, m.channelBbox.y2) - cy);
          if (mx2 - mx1 < 0.05 || mz2 - mz1 < 0.05) continue;
          const chCol: [number, number, number] = m.type === 'nmos' ? [0.18, 0.98, 0.72] : [1.0, 0.68, 0.16];
          // aLiveSlot = -2 marks static DC channels so GPU hides them instantaneously during live 3D SPICE Replay!
          pushBoxPrism(verts, mx1 - 0.06, 0.45, mz1 - 0.06, mx2 + 0.06, 0.55, mz2 + 0.06, chCol, 0.96, -2);
        }
      }

      // 2C. O(V) Spatial-Hash Via Elevators (eliminates 24M nested collider scan on large chips!)
      const vias: ViaElevator[] = [];
      for (let vi = 0; vi < viaColliders.length; vi++) {
        const cBox = viaColliders[vi];
        const vResolved = getResolved(cBox.layer);
        const vcx = (cBox.x1 + cBox.x2) * 0.5;
        const vcz = (cBox.z1 + cBox.z2) * 0.5;
        let topLandY = cBox.y2;
        let targetLayer = vResolved.viaLevel === 0 ? 'METAL1' : `METAL${vResolved.viaLevel + 1}`;
        const key = `${Math.floor(vcx / METAL_BUCKET_SIZE)},${Math.floor(vcz / METAL_BUCKET_SIZE)}`;
        const bucket = metalBuckets.get(key);
        if (bucket) {
          for (let mi = 0; mi < bucket.length; mi++) {
            const { box: mBox, pdkLabel } = bucket[mi];
            if (
              vcx >= mBox.x1 - 0.5 &&
              vcx <= mBox.x2 + 0.5 &&
              vcz >= mBox.z1 - 0.5 &&
              vcz <= mBox.z2 + 0.5 &&
              mBox.y1 <= cBox.y2 + 0.45 &&
              mBox.y2 >= cBox.y2 - 0.15
            ) {
              if (mBox.y2 > topLandY) {
                topLandY = mBox.y2;
                targetLayer = pdkLabel;
              }
            }
          }
        }
        vias.push({
          cx: vcx,
          cz: vcz,
          y1: cBox.y1,
          y2: cBox.y2,
          landY: topLandY,
          layer: cBox.layer,
          targetLayer,
          netName: cBox.netName,
        });
      }

      // 3. Glowing 3D floating diamond/obelisk beacons above every Port & DRC Anomaly (live voltage glow!)
      for (const t of targets) {
        if (t.kind === 'port') {
          const col = hexToRgb01(t.color);
          const s = 0.48;
          const vRatio =
            t.nodeVoltage !== undefined ? Math.max(0, Math.min(1, t.nodeVoltage / Math.max(0.2, vddNominal))) : 0.65;
          const beaconEm = 0.18 + vRatio * 1.02;
          const stalkEm = 0.10 + vRatio * 0.68;
          const beaconSlot = packLiveSlot(getOrAddNetIdx(t.netName), 7);
          pushBoxPrism(verts, t.wx - s, t.wy - s, t.wz - s, t.wx + s, t.wy + s, t.wz + s, col, beaconEm, beaconSlot);
          pushBoxPrism(verts, t.wx - 0.1, 0.1, t.wz - 0.1, t.wx + 0.1, t.wy - s, t.wz + 0.1, col, stalkEm, beaconSlot);
        } else if (t.kind === 'drc') {
          const s = 0.60;
          pushBoxPrism(verts, t.wx - s, t.wy - s, t.wz - s, t.wx + s, t.wy + s, t.wz + s, [1.0, 0.18, 0.30], 1.15);
        }
      }

      // 4. Pre-render static 112x112 minimap once offscreen (zero per-frame fillRect overhead!)
      if (typeof document !== 'undefined') {
        const mmSize = 112;
        const off = document.createElement('canvas');
        off.width = mmSize;
        off.height = mmSize;
        const octx = off.getContext('2d');
        if (octx) {
          const scaleMm = (mmSize * 0.72) / Math.max(24, chipBounds.span);
          const mmCx = mmSize * 0.5;
          const mmCy = mmSize * 0.5;
          for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            if (b.layer === 'nwell' || b.layer === 'dnwell') continue;
            const bx1 = mmCx + (Math.min(b.x1, b.x2) - cx) * scaleMm;
            const by1 = mmCy - (Math.max(b.y1, b.y2) - cy) * scaleMm;
            const bw = Math.max(1.2, Math.abs(b.x2 - b.x1) * scaleMm);
            const bh = Math.max(1.2, Math.abs(b.y2 - b.y1) * scaleMm);
            octx.fillStyle = b.layer.startsWith('metal')
              ? 'rgba(0, 240, 255, 0.45)'
              : b.layer === 'poly'
              ? 'rgba(255, 75, 100, 0.55)'
              : 'rgba(52, 211, 153, 0.35)';
            octx.fillRect(bx1, by1, bw, bh);
          }
        }
        minimapCacheRef.current = {
          canvas: off,
          size: mmSize,
          version: solidMeshRef.current.version + 1,
        };
      }

      // 5. Build O(1) 12λ spatial hash grid for player physics + shadowY AND pre-sorted trace index for 60 FPS large chips!
      const GRID_CELL = 12;
      const gridMap = new Map<string, ColliderBox[]>();
      const traceList: ColliderBox[] = [];
      for (let i = 0; i < colliders.length; i++) {
        const cb = colliders[i];
        const gx0 = Math.floor(cb.x1 / GRID_CELL);
        const gx1 = Math.floor(cb.x2 / GRID_CELL);
        const gz0 = Math.floor(cb.z1 / GRID_CELL);
        const gz1 = Math.floor(cb.z2 / GRID_CELL);
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const key = `${gx},${gz}`;
            let bucket = gridMap.get(key);
            if (!bucket) {
              bucket = [];
              gridMap.set(key, bucket);
            }
            bucket.push(cb);
          }
        }
        if (
          cb.netName &&
          (cb.layer.startsWith('metal') || cb.layer === 'poly') &&
          Math.max(cb.x2 - cb.x1, cb.z2 - cb.z1) >= 1.0
        ) {
          traceList.push(cb);
        }
      }
      if (traceList.length > 1) {
        traceList.sort(
          (a, b) =>
            Math.max(b.x2 - b.x1, b.z2 - b.z1) - Math.max(a.x2 - a.x1, a.z2 - a.z1)
        );
      }

      collidersRef.current = colliders;
      colliderGridRef.current = { cellSize: GRID_CELL, map: gridMap };
      replayTracesRef.current = traceList;
      viasRef.current = vias;
      replayNetOrderRef.current = netOrder;
      solidMeshRef.current = {
        data: new Float32Array(verts),
        vertCount: verts.length / 13,
        version: solidMeshRef.current.version + 1,
      };
      if (isBuildingRef.current) {
        isBuildingRef.current = false;
        camRef.current.diveWallStart = performance.now();
        setBuildProgress({ active: false, pct: 100, done: totalBoxes, total: totalBoxes, stage: 'ready' });
      }
    };

    const processChunk = () => {
      if (cancelled) return;
      const tStart = performance.now();
      const budgetMs = useChunked ? 11 : 1000;

      while (boxCursor < totalBoxes) {
        const b = boxes[boxCursor++];
        const resolved = getResolved(b.layer);
        if (!resolved.isPhysical) continue;
        if (isLayerHiddenByXray(b.layer, xrayMode, tech)) continue;
        const band = getBand(b.layer);
        const x1 = Math.min(b.x1, b.x2) - cx;
        const x2 = Math.max(b.x1, b.x2) - cx;
        const z1 = -(Math.max(b.y1, b.y2) - cy);
        const z2 = -(Math.min(b.y1, b.y2) - cy);
        if (x2 - x1 < 0.05 || z2 - z1 < 0.05) continue;

        const hitNetName = resolveBoxNetNameIndexed(b, resolved, netIndex);

        if (band.y2 > 0.06) {
          const cBox: ColliderBox = {
            x1,
            x2,
            y1: Math.max(0, band.y1),
            y2: band.y2,
            z1,
            z2,
            layer: b.layer,
            netName: hitNetName,
          };
          colliders.push(cBox);
          if (checkViaLayer(b.layer)) {
            viaColliders.push(cBox);
          } else if (resolved.role === 'metal') {
            const pdkLabel = resolved.pdkLabel.toUpperCase();
            const gx1 = Math.floor((x1 - 0.5) / METAL_BUCKET_SIZE);
            const gx2 = Math.floor((x2 + 0.5) / METAL_BUCKET_SIZE);
            const gz1 = Math.floor((z1 - 0.5) / METAL_BUCKET_SIZE);
            const gz2 = Math.floor((z2 + 0.5) / METAL_BUCKET_SIZE);
            for (let gx = gx1; gx <= gx2; gx++) {
              for (let gz = gz1; gz <= gz2; gz++) {
                const key = `${gx},${gz}`;
                let arr = metalBuckets.get(key);
                if (!arr) {
                  arr = [];
                  metalBuckets.set(key, arr);
                }
                arr.push({ box: cBox, pdkLabel });
              }
            }
          }
        }

        const isConductive =
          resolved.role === 'metal' ||
          resolved.role === 'poly' ||
          resolved.role === 'diff' ||
          resolved.role === 'tap' ||
          resolved.isViaOrContact;
        const isSubstrateOrWell =
          resolved.role === 'well' || b.layer === 'nwell' || b.layer === 'dnwell' || b.layer === 'hv_ox';
        const netV = hitNetName && nodeVoltages ? nodeVoltages[hitNetName] : undefined;

        const shaded = computeConductorShading({
          layer: b.layer,
          baseColor: band.color,
          baseEmissive: band.emissive,
          isConductive,
          isViaOrContact: resolved.isViaOrContact,
          isSubstrateOrWell,
          nodeVoltage: netV,
          vddVoltage: vddNominal,
          colorMode,
        });

        const liveSlot =
          isConductive && !isSubstrateOrWell && hitNetName
            ? packLiveSlot(
                getOrAddNetIdx(hitNetName),
                layerToReplayStyleBucket(b.layer, resolved.isViaOrContact)
              )
            : -1;
        pushBoxPrism(verts, x1, band.y1, z1, x2, band.y2, z2, shaded.color, shaded.emissive, liveSlot);

        if (useChunked && (boxCursor & 127) === 0 && performance.now() - tStart >= budgetMs) {
          const pct = Math.min(92, Math.max(8, Math.round(10 + (boxCursor / Math.max(1, totalBoxes)) * 82)));
          setBuildProgress({
            active: true,
            pct,
            done: boxCursor,
            total: totalBoxes,
            stage: 'mesh',
          });
          chunkRaf = requestAnimationFrame(processChunk);
          return;
        }
      }

      if (useChunked) {
        setBuildProgress({ active: true, pct: 95, done: totalBoxes, total: totalBoxes, stage: 'vias' });
        chunkRaf = requestAnimationFrame(finalizeScene);
      } else {
        finalizeScene();
      }
    };

    if (useChunked) {
      chunkRaf = requestAnimationFrame(processChunk);
    } else {
      processChunk();
    }

    return () => {
      cancelled = true;
      if (chunkRaf) cancelAnimationFrame(chunkRaf);
    };
  }, [boxes, tech, chipBounds, targets, nets, mosfets, simResult, xrayMode, colorMode]);

  // Fire Electrostatic Grapple Hook onto the aimed 3D Metal / Poly / Via ledge!
  const fireGrappleHook = useCallback(() => {
    const c = camRef.current;
    if (c.phase !== 'active') return;
    const hit = c.grappleHit;
    const curLang = liveRef.current.lang;
    if (!hit) {
      showHudToast(
        curLang === 'en'
          ? '🪝 Point at any Metal bridge, Poly gate, or Via pillar and press F / Right-Click!'
          : '🪝 Kanca atmak için bir Metal köprüye, Poly kapıya veya Via sütununa nişan alıp F / Sağ-Tık yapın!'
      );
      return;
    }
    c.viaLift.active = false;
    c.actionPulse = 1.0;
    c.vy = 0;
    c.grounded = false;
    c.charYaw = Math.atan2(-(hit.landX - c.x), -(hit.landZ - c.z));
    c.grapple = {
      active: true,
      t: 0,
      duration: Math.max(0.28, Math.min(0.62, 0.22 + hit.dist * 0.011)),
      startX: c.x,
      startY: c.y,
      startZ: c.z,
      hx: hit.hx,
      hy: hit.hy,
      hz: hit.hz,
      landX: hit.landX,
      landY: hit.landY,
      landZ: hit.landZ,
      layer: hit.layer,
    };
    showHudToast(
      curLang === 'en'
        ? `🪝 Grapple Zipping onto ${hit.label}!`
        : `🪝 ${hit.label} Üzerine Kanca Atıldı!`
    );
  }, [showHudToast]);

  // Activate VLSI Via Lift Elevator (rides nearby Contact/Via straight up onto upper metal!)
  const triggerViaLift = useCallback((): boolean => {
    const c = camRef.current;
    const via = c.nearbyVia;
    if (!via || c.phase !== 'active') return false;
    c.grapple.active = false;
    c.vy = 0;
    c.grounded = false;
    c.actionPulse = 0.85;
    c.viaLift = {
      active: true,
      t: 0,
      duration: 0.40,
      startX: c.x,
      startY: c.y,
      startZ: c.z,
      targetX: via.cx,
      targetY: via.landY + EYE_HEIGHT,
      targetZ: via.cz,
      targetLayer: via.targetLayer,
    };
    showHudToast(
      liveRef.current.lang === 'en'
        ? `▲ Via Lift (${via.layer.toUpperCase()}) → Rising to ${via.targetLayer}!`
        : `▲ Via Asansörü (${via.layer.toUpperCase()}) → ${via.targetLayer} katına çıkılıyor!`
    );
    return true;
  }, [showHudToast]);

  const toggleColorMode = useCallback(() => {
    setColorMode((prev) => {
      const next: SiliconWalkColorMode = prev === 'voltage' ? 'layer' : 'voltage';
      showHudToast(
        liveRef.current.lang === 'en'
          ? next === 'voltage'
            ? '⚡ 3D Live Voltage Mode (0V Cold Blue → VDD Blazing Orange)'
            : '🎨 3D PDK Layer Mode (0V Dimmed Matte → VDD Luminous)'
          : next === 'voltage'
          ? '⚡ 3B Canlı Gerilim Modu (0V Soğuk Mavi → VDD Parlak Turuncu)'
          : '🎨 3B PDK Katman Modu (0V Koyu Mat → VDD Parlak)'
      );
      return next;
    });
  }, [showHudToast]);

  // Flip a specific input target (or aimed/primary input net via E key) with instant 3D shockwave pulse!
  const flipInputTarget = useCallback(
    (targetInput: TargetInfo | null): boolean => {
      if (!targetInput?.netName || !onToggleSimInput) return false;
      const c = camRef.current;
      const vdd = liveRef.current.tech.defaultVdd ?? 1.8;
      const curV = liveRef.current.simResult?.nodeVoltages?.[targetInput.netName] ?? 0;
      const nextHigh = curV < vdd * 0.5;
      // Rotate the explorer toward the flipped pin beacon so the raised right arm aims straight at it!
      const dxToPin = targetInput.wx - c.x;
      const dzToPin = targetInput.wz - c.z;
      if (Math.hypot(dxToPin, dzToPin) > 0.35) {
        c.charYaw = Math.atan2(-dxToPin, -dzToPin);
      }
      c.actionPulse = 1.0;
      spawnFlipPulseAtTarget(targetInput, nextHigh);
      onToggleSimInput(targetInput.netName);
      setPinnedTarget(targetInput);
      const fromStr = curV.toFixed(1);
      const toStr = (nextHigh ? vdd : 0).toFixed(1);
      showHudToast(
        liveRef.current.lang === 'en'
          ? `⚡ ${targetInput.netName}: ${fromStr}V → ${toStr}V (${nextHigh ? 'HIGH 🔥' : 'LOW ❄️'})`
          : `⚡ ${targetInput.netName}: ${fromStr}V → ${toStr}V (${nextHigh ? 'YÜKSEK 🔥' : 'DÜŞÜK ❄️'})`
      );
      return true;
    },
    [onToggleSimInput, showHudToast, spawnFlipPulseAtTarget]
  );

  const triggerSignalFlip = useCallback(() => {
    const c = camRef.current;
    const aimed = c.aimedTarget;
    const targetInput = aimed?.canToggleInput && aimed.netName ? aimed : primaryToggleInput;
    return flipInputTarget(targetInput);
  }, [flipInputTarget, primaryToggleInput]);

  // Reset character position to guaranteed collision-free wafer entrance
  const resetExplorerPosition = useCallback(() => {
    const c = camRef.current;
    const safe = computeSafePlazaSpawn(chipBounds, collidersRef.current, PLAYER_RADIUS, EYE_HEIGHT);
    c.x = safe.x;
    c.y = safe.y;
    c.z = safe.z;
    c.charYaw = startSpawn.yaw;
    c.vy = 0;
    c.grapple.active = false;
    c.viaLift.active = false;
    c.grounded = true;
    c.standingLayer = 'WAFER';
    c.standingNet = null;
    if (c.camMode === 'iso') {
      c.yaw = 0.62;
      c.pitch = -0.68;
    } else {
      c.yaw = startSpawn.yaw;
      c.pitch = c.camMode === '3rd' ? -0.44 : -0.06;
    }
  }, [chipBounds, startSpawn]);

  // Keyboard & Mouse bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        if (!document.pointerLockElement) {
          e.preventDefault();
          triggerCinematicExit();
        }
        return;
      }
      if (['w', 'a', 's', 'd', ' ', 'shift', 'c', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault();
        keysRef.current.add(k);
      }
      if (k === 'v') {
        e.preventDefault();
        cycleCameraMode();
      }
      if (k === 'f') {
        e.preventDefault();
        fireGrappleHook();
      }
      if (k === 'e') {
        e.preventDefault();
        // Priority 1: Ride nearby Via Lift! Priority 2: Flip aimed/primary logic input!
        if (!triggerViaLift()) {
          triggerSignalFlip();
        }
      }
      if (k === 'q') {
        e.preventDefault();
        cycleLandmarkTour();
      }
      if (k === 'x') {
        e.preventDefault();
        cycleXRayMode();
      }
      if (k === 'h') {
        e.preventDefault();
        toggleColorMode();
      }
      if (k === 'r') {
        e.preventDefault();
        resetExplorerPosition();
      }
      if (k === 'p' && liveRef.current.tranReplay) {
        e.preventDefault();
        setReplayActive((wasActive) => {
          if (!wasActive) {
            setReplayPlaying(true);
            return true;
          }
          setReplayPlaying((p) => {
            if (!p && replayFracRef.current >= 0.995) {
              replayFracRef.current = 0;
            }
            return !p;
          });
          return true;
        });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    const onMouseMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY, inside: true };
      const c = camRef.current;
      if (c.phase !== 'active') return;
      if (document.pointerLockElement === hudCanvasRef.current) {
        c.yaw -= e.movementX * 0.0024;
        const maxPitch = c.camMode === '1st' ? 1.32 : -0.04;
        const minPitch = c.camMode === '1st' ? -1.32 : -1.22;
        c.pitch = Math.max(minPitch, Math.min(maxPitch, c.pitch - e.movementY * 0.0024));
      } else if (dragLookRef.current.active) {
        const dx = e.clientX - dragLookRef.current.lastX;
        const dy = e.clientY - dragLookRef.current.lastY;
        if (Math.abs(dx) + Math.abs(dy) > 2) dragLookRef.current.moved = true;
        dragLookRef.current.lastX = e.clientX;
        dragLookRef.current.lastY = e.clientY;
        c.yaw -= dx * 0.0052;
        const maxPitch = c.camMode === '1st' ? 1.32 : -0.05;
        const minPitch = c.camMode === '1st' ? -1.32 : -1.25;
        c.pitch = Math.max(minPitch, Math.min(maxPitch, c.pitch - dy * 0.0046));
      }
    };
    const onMouseUp = () => {
      dragLookRef.current.active = false;
    };
    const onWheel = (e: WheelEvent) => {
      const c = camRef.current;
      if (c.phase !== 'active' || c.camMode === '1st') return;
      e.preventDefault();
      c.targetCamDist = Math.max(4.5, Math.min(28, c.targetCamDist + e.deltaY * 0.012));
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('wheel', onWheel);
      if (document.pointerLockElement) document.exitPointerLock?.();
    };
  }, [
    triggerCinematicExit,
    cycleCameraMode,
    fireGrappleHook,
    triggerViaLift,
    triggerSignalFlip,
    cycleLandmarkTour,
    cycleXRayMode,
    toggleColorMode,
    resetExplorerPosition,
  ]);

  // Main WebGL2 + 2D HUD 60 FPS Render Loop
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const hudCanvas = hudCanvasRef.current;
    if (!glCanvas || !hudCanvas) return;

    const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) {
      setWebglError(
        lang === 'en' ? 'WebGL2 is unavailable in this browser.' : 'Bu tarayıcıda WebGL2 desteklenmiyor.'
      );
      return;
    }

    const solidProg = linkProgram(gl, SOLID_VS, SOLID_FS);
    const lineProg = linkProgram(gl, LINE_VS, LINE_FS);
    if (!solidProg || !lineProg) {
      setWebglError('WebGL2 shader compile error');
      return;
    }

    const setupSolidVao = () => {
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      const STRIDE = 13 * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE, 3 * 4);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, STRIDE, 6 * 4);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, STRIDE, 9 * 4);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, STRIDE, 11 * 4);
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 1, gl.FLOAT, false, STRIDE, 12 * 4);
      return { vao, vbo };
    };

    const { vao: solidVao, vbo: solidVbo } = setupSolidVao();
    const { vao: charVao, vbo: charVbo } = setupSolidVao();

    // Compact 2048 x 8 RGBA8 GPU lookup texture for zero-rebuild 60 FPS Live 3D SPICE Replay!
    const replayTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, replayTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      REPLAY_TEX_MAX_NETS,
      REPLAY_STYLE_BUCKETS,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );

    // Static infinite wafer laser-grid lines VAO
    const gridVerts: number[] = [];
    const G_SPAN = 110;
    for (let g = -G_SPAN; g <= G_SPAN; g += 2) {
      const isAxis = g === 0;
      const isMajor = g % 10 === 0;
      const r = isAxis ? 1.0 : 0.0;
      const gr = isAxis ? 0.56 : 0.90;
      const b = isAxis ? 0.10 : 1.0;
      const a = isAxis ? 0.65 : isMajor ? 0.30 : 0.10;
      gridVerts.push(g, 0.01, -G_SPAN, r, gr, b, a, g, 0.01, G_SPAN, r, gr, b, a);
      gridVerts.push(-G_SPAN, 0.01, g, r, gr, b, a, G_SPAN, 0.01, g, r, gr, b, a);
    }
    const gridVao = gl.createVertexArray();
    const gridVbo = gl.createBuffer();
    gl.bindVertexArray(gridVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gridVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(gridVerts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 7 * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 7 * 4, 3 * 4);
    const gridVertCount = gridVerts.length / 7;

    // Dynamic line buffer (LVS sky arcs, landing ring, grapple tether, via lift rings, jetpack sparks!)
    const dynVao = gl.createVertexArray();
    const dynVbo = gl.createBuffer();
    gl.bindVertexArray(dynVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 7 * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 7 * 4, 3 * 4);

    const uSolidVP = gl.getUniformLocation(solidProg, 'uVP');
    const uSolidExtrude = gl.getUniformLocation(solidProg, 'uExtrude');
    const uSolidCam = gl.getUniformLocation(solidProg, 'uCamPos');
    const uSolidTime = gl.getUniformLocation(solidProg, 'uTime');
    const uSolidReplayTex = gl.getUniformLocation(solidProg, 'uReplayTex');
    const uSolidReplayActive = gl.getUniformLocation(solidProg, 'uReplayActive');

    const uLineVP = gl.getUniformLocation(lineProg, 'uVP');
    const uLineCam = gl.getUniformLocation(lineProg, 'uCamPos');

    let uploadedVersion = -1;
    let uploadedVertCount = 0;
    let rafId = 0;
    let disposed = false;
    let lastNow = performance.now();
    let elapsed = 0;
    let lastHudSync = 0;
    let lastReplayHudSync = 0;
    let lastRaycastAt = 0;
    let cachedHoverAimed: TargetInfo | null = null;
    let cachedHoverGrapple: GrappleHit | null = null;
    let cachedReplayFrame: SpiceReplayFrame | null = null;
    let cachedReplayNetCur: Record<string, number> = {};
    let cachedReplayKey = '';
    let lastReplaySampleAt = 0;

    // Zero-allocation O(1) spatial query helper (avoids scanning 14,000+ colliders per frame on large CPUs!)
    const localColBuf: ColliderBox[] = [];
    const getLocalColliders = (px: number, pz: number, rad: number): ColliderBox[] => {
      const grid = colliderGridRef.current;
      if (grid.map.size === 0) return collidersRef.current;
      localColBuf.length = 0;
      const cs = grid.cellSize;
      const gx0 = Math.floor((px - rad) / cs);
      const gx1 = Math.floor((px + rad) / cs);
      const gz0 = Math.floor((pz - rad) / cs);
      const gz1 = Math.floor((pz + rad) / cs);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const bucket = grid.map.get(`${gx},${gz}`);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            localColBuf.push(bucket[i]);
          }
        }
      }
      return localColBuf;
    };

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const easeOutBack = (t: number) => {
      const c1 = 1.4;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    };

    const computeIdealThirdPersonCam = (
      px: number,
      feetY: number,
      pz: number,
      yaw: number,
      pitch: number,
      dist: number
    ) => {
      // Camera sits behind character along +forward back-ray:
      // forward = (-sin(yaw), 0, -cos(yaw)), so behind = (+sin(yaw), 0, +cos(yaw))
      const elev = Math.max(0.05, -pitch); // positive elevation angle above horizon
      const horizDist = Math.cos(elev) * dist;
      const vertOff = Math.sin(elev) * dist;
      const targetY = feetY + 1.32;
      const idealX = px + Math.sin(yaw) * horizDist;
      const idealY = Math.max(0.55, targetY + vertOff);
      const idealZ = pz + Math.cos(yaw) * horizDist;
      return { idealX, idealY, idealZ, targetX: px, targetY, targetZ: pz };
    };

    const tick = (now: number) => {
      if (disposed || exitingImmediateRef.current) return;
      if (isBuildingRef.current) {
        lastNow = now;
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;
      elapsed += dt;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = glCanvas.clientWidth || window.innerWidth;
      const cssH = glCanvas.clientHeight || window.innerHeight;
      const pixW = Math.round(cssW * dpr);
      const pixH = Math.round(cssH * dpr);
      if (glCanvas.width !== pixW || glCanvas.height !== pixH) {
        glCanvas.width = pixW;
        glCanvas.height = pixH;
        hudCanvas.width = pixW;
        hudCanvas.height = pixH;
      }

      if (solidMeshRef.current.version !== uploadedVersion) {
        uploadedVersion = solidMeshRef.current.version;
        uploadedVertCount = solidMeshRef.current.vertCount;
        gl.bindBuffer(gl.ARRAY_BUFFER, solidVbo);
        gl.bufferData(gl.ARRAY_BUFFER, solidMeshRef.current.data, gl.DYNAMIC_DRAW);
      }

      const c = camRef.current;
      const live = liveRef.current;
      c.actionPulse = Math.max(0, c.actionPulse - dt * 2.4);
      c.landDip = Math.max(0, c.landDip - dt * 2.2);
      c.camDist += (c.targetCamDist - c.camDist) * Math.min(1, dt * 10);

      // ================================================================
      // 1. CINEMATIC TRANSITION & 3RD-PERSON / ISO / 1ST PHYSICS ENGINE
      // ================================================================
      let camX = c.smoothCamX;
      let camY = c.smoothCamY;
      let camZ = c.smoothCamZ;
      let lookTx = c.x;
      let lookTy = c.y - 0.3;
      let lookTz = c.z;
      let upX = 0;
      let upY = 1;
      let upZ = 0;
      let fovDeg = c.camMode === 'iso' ? 48 : 62;
      let extrudeScale = 1.0;
      let letterboxFrac = 0;
      let diveSpeedLines = 0;

      const highAlt = Math.max(46, live.chipBounds.span * 1.45);
      const final3rd = computeIdealThirdPersonCam(
        startSpawn.x,
        startSpawn.y - EYE_HEIGHT,
        startSpawn.z,
        startSpawn.yaw,
        startSpawn.pitch,
        9.4
      );

      if (c.phase === 'diving') {
        const DIVE_DUR = 1.95;
        c.phaseTime = Math.max(0, (now - c.diveWallStart) / 1000);
        const p = Math.min(1, c.phaseTime / DIVE_DUR);

        const extT = Math.min(1, p / 0.35);
        extrudeScale = Math.max(0.02, Math.min(1.06, easeOutBack(extT)));

        const swoopRaw = Math.max(0, Math.min(1, (p - 0.12) / 0.88));
        const s = easeInOutCubic(swoopRaw);
        const orbitAngle = Math.sin(s * Math.PI) * 0.50;

        const baseX = final3rd.idealX * s;
        const baseZ = 0.08 + (final3rd.idealZ - 0.08) * s;
        camX = baseX + Math.sin(orbitAngle) * (final3rd.idealZ * 0.45);
        camZ = baseZ * Math.cos(orbitAngle * 0.4);
        camY = highAlt * Math.pow(1 - s, 1.85) + final3rd.idealY * s;

        lookTx = final3rd.targetX * s;
        lookTy = 0.5 * (1 - s) + final3rd.targetY * s;
        lookTz = final3rd.targetZ * s;

        upX = 0;
        upY = Math.max(0.05, s);
        upZ = -(1 - s);

        fovDeg = 44 + Math.sin(s * Math.PI) * 24 + s * 18;
        letterboxFrac = (1 - easeInOutCubic(Math.max(0, (p - 0.62) / 0.38))) * 0.10;
        diveSpeedLines = Math.sin(swoopRaw * Math.PI) * 0.78;

        if (p >= 1) {
          const safe = computeSafePlazaSpawn(live.chipBounds, collidersRef.current, PLAYER_RADIUS, EYE_HEIGHT);
          c.phase = 'active';
          c.x = safe.x;
          c.y = safe.y;
          c.z = safe.z;
          c.yaw = startSpawn.yaw;
          c.charYaw = startSpawn.yaw;
          c.pitch = startSpawn.pitch;
          const settledCam = computeIdealThirdPersonCam(safe.x, 0, safe.z, startSpawn.yaw, startSpawn.pitch, c.camDist);
          c.smoothCamX = settledCam.idealX;
          c.smoothCamY = settledCam.idealY;
          c.smoothCamZ = settledCam.idealZ;
          setPhaseLabel('active');
        }
      } else if (c.phase === 'exiting') {
        const EXIT_DUR = 0.72;
        c.phaseTime = Math.max(0, (now - c.exitWallStart) / 1000);
        const p = Math.min(1, c.phaseTime / EXIT_DUR);
        const s = easeInOutCubic(p);

        camX = c.exitStart.x * (1 - s);
        camZ = c.exitStart.z * (1 - s) + 0.08 * s;
        camY = c.exitStart.y + (highAlt - c.exitStart.y) * Math.pow(s, 1.45);
        extrudeScale = Math.max(0.02, 1 - Math.max(0, (p - 0.45) / 0.55));

        lookTx = c.exitStart.lx * (1 - s);
        lookTy = c.exitStart.ly * (1 - s);
        lookTz = c.exitStart.lz * (1 - s);

        upX = 0;
        upY = Math.max(0.05, 1 - s);
        upZ = -s;
        fovDeg = 62 - s * 18;
        letterboxFrac = Math.sin(p * Math.PI) * 0.08;
        diveSpeedLines = Math.sin(p * Math.PI) * 0.55;

        if (p >= 1) {
          disposed = true;
          onExit();
          return;
        }
      } else {
        // Active 60 FPS Character Movement with 3D Metal Collision, Gravity, Twin Ion Jetpack, Via Lift & Grapple!
        const keys = keysRef.current;
        const colliders = collidersRef.current;
        const sprint = keys.has('shift') ? 1.65 : 1.0;
        const moveSpeed = 11.4 * sprint;
        const fx = -Math.sin(c.yaw);
        const fz = -Math.cos(c.yaw);
        const rx = Math.cos(c.yaw);
        const rz = -Math.sin(c.yaw);

        c.jetpacking = false;
        let mLen = 0;

        if (c.viaLift.active) {
          // Smooth glowing vertical VLSI Via Lift ascent onto the upper Metal floor!
          c.viaLift.t += dt;
          const u = Math.min(1, c.viaLift.t / Math.max(0.15, c.viaLift.duration));
          const ease = 1 - Math.pow(1 - u, 3);
          c.x = c.viaLift.startX + (c.viaLift.targetX - c.viaLift.startX) * ease;
          c.z = c.viaLift.startZ + (c.viaLift.targetZ - c.viaLift.startZ) * ease;
          c.y = c.viaLift.startY + (c.viaLift.targetY - c.viaLift.startY) * ease + Math.sin(u * Math.PI) * 0.45;
          c.vy = 0;
          c.grounded = false;
          c.standingLayer = `VIA LIFT → ${c.viaLift.targetLayer}`;
          c.moveBlend = Math.max(0, c.moveBlend - dt * 6);
          if (u >= 1) {
            c.viaLift.active = false;
            c.x = c.viaLift.targetX;
            c.y = c.viaLift.targetY;
            c.z = c.viaLift.targetZ;
            c.grounded = true;
            c.standingLayer = c.viaLift.targetLayer;
            c.landDip = 0.14;
          }
        } else if (c.grapple.active) {
          // Parabolic Grapple Hook zip flight straight onto the hooked Metal/Poly ledge!
          c.grapple.t += dt;
          const u = Math.min(1, c.grapple.t / Math.max(0.15, c.grapple.duration));
          const ease = 1 - Math.pow(1 - u, 3);
          const arcLift = Math.sin(u * Math.PI) * 1.55;
          c.x = c.grapple.startX + (c.grapple.landX - c.grapple.startX) * ease;
          c.z = c.grapple.startZ + (c.grapple.landZ - c.grapple.startZ) * ease;
          c.y = c.grapple.startY + (c.grapple.landY - c.grapple.startY) * ease + arcLift;
          c.vy = 0;
          c.grounded = false;
          c.standingLayer = `HOOK → ${c.grapple.layer.toUpperCase()}`;
          c.moveBlend = 0.35;
          fovDeg = (c.camMode === 'iso' ? 48 : 62) + Math.sin(u * Math.PI) * 7.5;
          diveSpeedLines = Math.sin(u * Math.PI) * 0.45;

          if ((keys.has(' ') || touchHoldRef.current.jetpack) && u > 0.25) {
            c.grapple.active = false;
            c.vy = 7.8;
          } else if (u >= 1) {
            c.grapple.active = false;
            c.x = c.grapple.landX;
            c.y = c.grapple.landY;
            c.z = c.grapple.landZ;
            c.vy = 0;
            c.grounded = true;
            c.standingLayer = c.grapple.layer.toUpperCase();
            c.landDip = 0.16;
          }
        } else {
          let mx = 0;
          let mz = 0;
          if (keys.has('w') || keys.has('arrowup')) { mx += fx; mz += fz; }
          if (keys.has('s') || keys.has('arrowdown')) { mx -= fx; mz -= fz; }
          if (keys.has('d') || keys.has('arrowright')) { mx += rx; mz += rz; }
          if (keys.has('a') || keys.has('arrowleft')) { mx -= rx; mz -= rz; }
          const tj = touchJoyRef.current;
          if (tj.active && (Math.abs(tj.dx) > 0.08 || Math.abs(tj.dy) > 0.08)) {
            const forwardMag = -tj.dy;
            const strafeMag = tj.dx;
            mx += fx * forwardMag + rx * strafeMag;
            mz += fz * forwardMag + rz * strafeMag;
          }
          mLen = Math.hypot(mx, mz);

          const prevFeetY = c.y - EYE_HEIGHT;
          const headY = c.y + 0.25;
          // Anti-stuck horizontal wall check: if the player is ALREADY overlapping a collider (e.g.
          // landed inside a tight pillar), allow escaping out of it instead of freezing in place!
          const hitsHorizontalWall = (tx: number, tz: number): boolean => {
            const nearby = getLocalColliders(tx, tz, PLAYER_RADIUS + 0.2);
            for (let i = 0; i < nearby.length; i++) {
              const b = nearby[i];
              if (b.y2 <= prevFeetY + STEP_HEIGHT || b.y1 >= headY) continue;
              const nextInside =
                tx + PLAYER_RADIUS > b.x1 &&
                tx - PLAYER_RADIUS < b.x2 &&
                tz + PLAYER_RADIUS > b.z1 &&
                tz - PLAYER_RADIUS < b.z2;
              if (!nextInside) continue;
              const alreadyInside =
                c.x + PLAYER_RADIUS > b.x1 &&
                c.x - PLAYER_RADIUS < b.x2 &&
                c.z + PLAYER_RADIUS > b.z1 &&
                c.z - PLAYER_RADIUS < b.z2;
              if (alreadyInside) continue;
              return true;
            }
            return false;
          };

          if (mLen > 0) {
            const nx = mx / mLen;
            const nz = mz / mLen;
            const analogScale = Math.min(1, mLen);
            const dxMove = nx * moveSpeed * analogScale * dt;
            const dzMove = nz * moveSpeed * analogScale * dt;
            if (!hitsHorizontalWall(c.x + dxMove, c.z)) c.x += dxMove;
            if (!hitsHorizontalWall(c.x, c.z + dzMove)) c.z += dzMove;

            // Smoothly rotate the Mini Cleanroom Engineer to face their running direction!
            const desiredCharYaw = Math.atan2(-nx, -nz);
            c.charYaw = lerpAngle(c.charYaw, desiredCharYaw, dt * 13);
            c.moveBlend = Math.min(1, c.moveBlend + dt * 9);
            if (c.grounded) {
              c.walkPhase += dt * (sprint > 1 ? 14.5 : 10.5) * Math.max(0.45, analogScale);
            }
          } else {
            c.moveBlend = Math.max(0, c.moveBlend - dt * 10);
            if (c.camMode === '1st') c.charYaw = c.yaw;
          }

          const maxBound = Math.max(105, live.chipBounds.span * 2.4);
          c.x = Math.max(-maxBound, Math.min(maxBound, c.x));
          c.z = Math.max(-maxBound, Math.min(maxBound, c.z));

          // Gravity + Platformer Jump + Hold-Space / Touch-Hold Twin Ion Jetpack!
          const jumpHeld = keys.has(' ') || touchHoldRef.current.jetpack;
          const descHeld = keys.has('c') || touchHoldRef.current.descend;
          if (jumpHeld) {
            if (c.grounded && c.vy <= 0.1) {
              c.vy = 8.6; // Crisp Mario-style jump onto Poly / nearby ledges!
              c.grounded = false;
            } else {
              c.vy = Math.min(9.6, c.vy + 24.5 * dt); // Smooth Twin Ion Jetpack boost!
              c.jetpacking = true;
            }
          } else if (descHeld) {
            c.vy = Math.max(-13, c.vy - 26 * dt);
          } else {
            c.vy -= 19.2 * dt; // Crisp platformer gravity — walk off Metal edges to drop down!
          }

          const prevVy = c.vy;
          let nextFeetY = prevFeetY + c.vy * dt;

          // 1. Ceiling bump check underneath solid Metal bridges (O(1) spatial hash!)
          const feetColliders = getLocalColliders(c.x, c.z, PLAYER_RADIUS + 0.25);
          if (c.vy > 0) {
            const nextHeadY = nextFeetY + EYE_HEIGHT + 0.18;
            for (let i = 0; i < feetColliders.length; i++) {
              const b = feetColliders[i];
              if (
                c.x + PLAYER_RADIUS > b.x1 &&
                c.x - PLAYER_RADIUS < b.x2 &&
                c.z + PLAYER_RADIUS > b.z1 &&
                c.z - PLAYER_RADIUS < b.z2
              ) {
                if (b.y1 >= prevFeetY + EYE_HEIGHT - 0.15 && b.y1 <= nextHeadY) {
                  nextFeetY = b.y1 - EYE_HEIGHT - 0.2;
                  c.vy = 0;
                  break;
                }
              }
            }
          }

          // 2. Highest solid support surface directly beneath boots (O(1) spatial hash!)
          let supportY = 0;
          let supportLayer = 'WAFER';
          let supportNet: string | null = null;
          for (let i = 0; i < feetColliders.length; i++) {
            const b = feetColliders[i];
            if (
              c.x + PLAYER_RADIUS > b.x1 &&
              c.x - PLAYER_RADIUS < b.x2 &&
              c.z + PLAYER_RADIUS > b.z1 &&
              c.z - PLAYER_RADIUS < b.z2
            ) {
              if (b.y2 <= prevFeetY + STEP_HEIGHT && b.y2 > supportY) {
                supportY = b.y2;
                supportLayer = b.layer.toUpperCase();
                supportNet = b.netName ?? null;
              }
            }
          }

          if (nextFeetY <= supportY) {
            if (!c.grounded && prevVy < -4.2) {
              c.landDip = Math.min(0.24, -prevVy * 0.02);
            }
            c.y = supportY + EYE_HEIGHT;
            c.vy = 0;
            c.grounded = true;
            c.standingLayer = supportLayer;
            c.standingNet = supportNet;
          } else {
            c.y = nextFeetY + EYE_HEIGHT;
            c.grounded = false;
            c.standingLayer = c.jetpacking ? 'JETPACK' : c.vy > 0.5 ? 'JUMP' : 'FALLING';
            c.standingNet = null;
          }

          if (c.y > 28) {
            c.y = 28;
            c.vy = 0;
          }
        }

        // Detect nearest rideable Via Elevator within reach!
        const curFeetY = c.y - EYE_HEIGHT;
        let bestVia: ViaElevator | null = null;
        let bestViaD = 2.05;
        for (let vi = 0; vi < viasRef.current.length; vi++) {
          const v = viasRef.current[vi];
          const dxV = Math.abs(v.cx - c.x);
          if (dxV >= bestViaD) continue;
          const dzV = Math.abs(v.cz - c.z);
          if (dzV >= bestViaD) continue;
          if (v.landY <= curFeetY + 0.45) continue; // Already at or above this via's destination!
          if (v.y1 > curFeetY + 1.5) continue; // Too high to board from here
          const d = Math.hypot(dxV, dzV);
          if (d < bestViaD) {
            bestViaD = d;
            bestVia = v;
          }
        }
        c.nearbyVia = bestVia;

        // Compute Camera Pose for active camera mode (3RD / ISO / 1ST)
        if (c.camMode === '1st') {
          const bobY = c.grounded && mLen > 0 ? Math.sin(c.walkPhase) * 0.06 : 0;
          camX = c.x;
          camY = c.y + bobY - c.landDip;
          camZ = c.z;
          c.smoothCamX = camX;
          c.smoothCamY = camY;
          c.smoothCamZ = camZ;
          const cp = Math.cos(c.pitch);
          lookTx = camX + fx * cp;
          lookTy = camY + Math.sin(c.pitch);
          lookTz = camZ + fz * cp;
        } else {
          const orbit = computeIdealThirdPersonCam(c.x, curFeetY - c.landDip * 0.4, c.z, c.yaw, c.pitch, c.camDist);
          const smoothK = 1 - Math.exp(-11.5 * dt);
          c.smoothCamX += (orbit.idealX - c.smoothCamX) * smoothK;
          c.smoothCamY += (orbit.idealY - c.smoothCamY) * smoothK;
          c.smoothCamZ += (orbit.idealZ - c.smoothCamZ) * smoothK;
          camX = c.smoothCamX;
          camY = c.smoothCamY;
          camZ = c.smoothCamZ;
          lookTx = orbit.targetX;
          lookTy = orbit.targetY;
          lookTz = orbit.targetZ;
        }

        // Throttled HUD state sync (~12 Hz, zero React spam!)
        if (now - lastHudSync > 85) {
          lastHudSync = now;
          const altUm = Math.max(0, curFeetY * live.tech.lambdaUm).toFixed(2);
          setHudStatus((prev) =>
            prev.surface === c.standingLayer &&
            prev.netName === c.standingNet &&
            prev.altUm === altUm &&
            prev.nearViaLayer === (c.nearbyVia?.targetLayer ?? null)
              ? prev
              : {
                  surface: c.standingLayer,
                  netName: c.standingNet,
                  altUm,
                  nearViaLayer: c.nearbyVia?.targetLayer ?? null,
                }
          );
        }
      }

      const farClip = Math.max(420, live.chipBounds.span * 5.0);
      const proj = mat4Perspective((fovDeg * Math.PI) / 180, cssW / Math.max(1, cssH), 0.15, farClip);
      const view = mat4LookAt(camX, camY, camZ, lookTx, lookTy, lookTz, upX, upY, upZ);
      const vp = mat4Mul(proj, view);

      // Compute exact downward raycast for Mario/Astro grounded Drop-Shadow & Landing Ring (O(1) spatial hash!)
      const playerFeetY = c.y - EYE_HEIGHT;
      let shadowY = 0;
      const shadowCols = getLocalColliders(c.x, c.z, 0.25);
      for (let i = 0; i < shadowCols.length; i++) {
        const b = shadowCols[i];
        if (c.x >= b.x1 - 0.18 && c.x <= b.x2 + 0.18 && c.z >= b.z1 - 0.18 && c.z <= b.z2 + 0.18) {
          if (b.y2 <= playerFeetY + 0.25 && b.y2 > shadowY) {
            shadowY = b.y2;
          }
        }
      }

      // Build 3D Articulated Mini Cleanroom Engineer mesh (visible in 3RD, ISO & Dive-In; hidden in 1ST visor!)
      const charVerts: number[] = [];
      let handPos = { handX: c.x, handY: c.y - 0.3, handZ: c.z };
      const showCharacter = c.phase !== 'exiting' && (c.phase === 'diving' || c.camMode !== '1st');
      if (showCharacter) {
        handPos = buildCleanroomEngineerMesh(
          charVerts,
          c.x,
          Math.max(0, playerFeetY - c.landDip * 0.5),
          c.z,
          c.charYaw,
          c.walkPhase,
          c.moveBlend,
          c.grounded,
          c.vy,
          c.jetpacking,
          c.viaLift.active,
          c.grapple.active,
          c.actionPulse,
          shadowY,
          elapsed
        );
      }

      // ================================================================
      // 1B. LIVE 60 FPS SPICE TRANSIENT REPLAY FRAME SAMPLING & GPU PALETTE UPDATE
      //     Zero-allocation LUT packing + frame caching (0 ms when paused, 30Hz physics on 1,000+ MOS!)
      // ================================================================
      let activeReplayFrame: SpiceReplayFrame | null = null;
      const trBundle = live.tranReplay;
      if (live.replayActive && trBundle && c.phase !== 'exiting') {
        if (live.replayPlaying) {
          let nextFrac = replayFracRef.current + dt * (live.replaySpeed / 6.0);
          if (nextFrac >= 1) {
            if (live.replayLoop) {
              nextFrac = nextFrac % 1;
            } else {
              nextFrac = 1;
              setReplayPlaying(false);
            }
          }
          replayFracRef.current = nextFrac;
        }
        const quantFrac = Math.round(replayFracRef.current * 2000);
        const replayKey = `${quantFrac}|${live.colorMode}|${replayNetOrderRef.current.length}`;
        const minSampleIntervalMs = live.mosfets.length > 120 ? 32 : 0;
        const needsResample =
          !cachedReplayFrame ||
          (replayKey !== cachedReplayKey &&
            (!live.replayPlaying || now - lastReplaySampleAt >= minSampleIntervalMs));

        if (needsResample) {
          lastReplaySampleAt = now;
          cachedReplayKey = replayKey;
          cachedReplayFrame = sampleSpiceReplayFrame(
            trBundle.tran,
            live.mosfets,
            live.tech,
            trBundle.vdd,
            replayFracRef.current,
            trBundle.summary
          );
          if (cachedReplayFrame) {
            cachedReplayNetCur = computeLiveNetCurrentMap(live.mosfets, cachedReplayFrame);
            const netOrder = replayNetOrderRef.current;
            if (netOrder.length > 0) {
              const packed = packReplayTexturePixels({
                netNames: netOrder,
                nodeVoltages: cachedReplayFrame.nodeVoltages,
                vdd: cachedReplayFrame.vdd,
                colorMode: live.colorMode,
                boostAnalogContrast: trBundle.initialBoostAnalogContrast,
                summary: trBundle.summary,
                out: replayTexBufRef.current ?? undefined,
              });
              replayTexBufRef.current = packed.data;
              if (packed.width > 0) {
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, replayTex);
                gl.texSubImage2D(
                  gl.TEXTURE_2D,
                  0,
                  0,
                  0,
                  packed.width,
                  packed.height,
                  gl.RGBA,
                  gl.UNSIGNED_BYTE,
                  packed.data.subarray(0, packed.width * packed.height * 4)
                );
              }
            }
          }
        }
        activeReplayFrame = cachedReplayFrame;
      } else {
        cachedReplayFrame = null;
        cachedReplayKey = '';
      }

      // Throttled HUD telemetry sync (~12 Hz) when Live 3D Replay is active (works even during dive-in!)
      if (activeReplayFrame && trBundle && now - lastReplayHudSync > 80) {
        lastReplayHudSync = now;
        const standV =
          c.standingNet && activeReplayFrame.nodeVoltages[c.standingNet] !== undefined
            ? activeReplayFrame.nodeVoltages[c.standingNet]
            : undefined;
        const cyc = findActiveVectorCycle(trBundle.programCycles, activeReplayFrame.timeNs);
        const outBuses = trBundle.programCycles
          ? decodeBusValuesFromVoltages(
              activeReplayFrame.nodeVoltages,
              activeReplayFrame.vdd,
              trBundle.tran.inputNets,
              trBundle.tran.outputNets
            )
              .filter((b) => !b.isInput && b.width >= 2)
              .slice(0, 3)
          : [];
        const busSummary =
          outBuses.length > 0
            ? outBuses.map((b) => `${b.name}=${b.value}`).join(' · ')
            : undefined;
        const cycleLabel = cyc ? `C${cyc.index}: ${cyc.label}`.trim() : undefined;
        setReplayHudSnap({
          frac: replayFracRef.current,
          timeNs: activeReplayFrame.timeNs,
          iddUa: activeReplayFrame.iddUa,
          powerUw: activeReplayFrame.powerUw,
          activeMosCount: activeReplayFrame.activeMosCount,
          standingNetV: standV,
          cycleLabel,
          busSummary,
        });
      }

      // Dynamic 3D Conducting MOSFET Inversion Channels + Chunky 3D Solid Current Carrier Capsules!
      if (activeReplayFrame) {
        const liveNetCur = cachedReplayNetCur;
        const isElectron = live.replayElectronFlow;
        const isLargeChip = live.mosfets.length > 200;
        const camFocusDist = Math.hypot(camX - lookTx, camY - lookTy, camZ - lookTz);
        const nearRadius = Math.max(42, camFocusDist * 2.2);
        const nearRadSq = nearRadius * nearRadius;

        // A. Glowing 3D Conducting MOSFET Inversion Channels + Multi-Lane 3D Carrier Bars
        if (live.xrayMode !== 'beol') {
          let chBudget = isLargeChip ? 90 : 150;
          let mosCarrierBudget = isLargeChip ? 55 : 90;
          const geos = live.mosChannelGeos;
          const mosPhaseMap = mosCarrierPhaseRef.current;
          for (let i = 0; i < geos.length && chBudget > 0; i++) {
            const g = geos[i];
            if (isLargeChip) {
              const mdx = (g.x1 + g.x2) * 0.5 - lookTx;
              const mdz = (g.z1 + g.z2) * 0.5 - lookTz;
              if (mdx * mdx + mdz * mdz > nearRadSq) continue;
            }
            const ms = activeReplayFrame.mosfetStates[g.id];
            if (!ms || ms.region === 'OFF' || ms.conductionIntensity < 0.04) continue;
            chBudget--;
            const intens = Math.min(1, ms.conductionIntensity);
            const hot = Math.min(1, ms.powerIntensity);
            const baseCh: [number, number, number] =
              g.type === 'nmos'
                ? [0.10 + hot * 0.85, 0.96 - hot * 0.16, 0.78 - hot * 0.42]
                : [1.0, 0.68 + hot * 0.24, 0.16 + hot * 0.50];
            const em = 0.58 + intens * 0.52 + hot * 0.25;
            pushBoxPrism(
              charVerts,
              g.x1 - 0.06,
              0.46 * extrudeScale,
              g.z1 - 0.06,
              g.x2 + 0.06,
              0.57 * extrudeScale,
              g.z2 + 0.06,
              baseCh,
              em,
              -1
            );

            // Chunky 3D Solid Carrier Capsules flying across active MOSFET silicon channel!
            if (live.replayShowCurrents && mosCarrierBudget > 0 && ms.idUa >= 0.08 && ms.currentSign !== 0) {
              mosCarrierBudget--;
              const dir = (isElectron ? -1 : 1) * ms.currentSign * g.drainToSourceSign;
              const speed = 0.75 + Math.min(2.6, Math.log10(1 + ms.idUa) * 0.85);
              const prevPh = mosPhaseMap.get(g.id) ?? ((i * 0.23) % 1);
              const nextPh = (prevPh + dt * speed * (live.replayPlaying ? 1.0 : 0.65)) % 1;
              mosPhaseMap.set(g.id, nextPh);

              const capCol: [number, number, number] = isElectron ? [0.55, 1.0, 1.0] : [1.0, 0.95, 0.42];
              const lanes = g.flowAxis === 'x' ? (g.z2 - g.z1 > 2.2 ? 3 : 2) : g.x2 - g.x1 > 2.2 ? 3 : 2;
              const yBot = 0.60 * extrudeScale;
              const yTop = 0.86 * extrudeScale;
              for (let ln = 0; ln < lanes; ln++) {
                const laneFrac = (ln + 0.5) / lanes;
                const rawP = (nextPh + ln * 0.47) % 1;
                const p = dir > 0 ? rawP : 1 - rawP;
                if (g.flowAxis === 'x') {
                  const span = Math.max(0.3, g.x2 - g.x1);
                  const halfL = Math.min(0.36, span * 0.26);
                  const cxP = g.x1 + p * span;
                  const czP = g.z1 + laneFrac * (g.z2 - g.z1);
                  pushBoxPrism(charVerts, cxP - halfL, yBot, czP - 0.14, cxP + halfL, yTop, czP + 0.14, capCol, 1.35, -1);
                } else {
                  const span = Math.max(0.3, g.z2 - g.z1);
                  const halfL = Math.min(0.36, span * 0.26);
                  const cxP = g.x1 + laneFrac * (g.x2 - g.x1);
                  const czP = g.z1 + p * span;
                  pushBoxPrism(charVerts, cxP - 0.14, yBot, czP - halfL, cxP + 0.14, yTop, czP + halfL, capCol, 1.35, -1);
                }
              }

              // Bold 3D thermal switching halo cube over the hottest switching transistor!
              if (g.id === activeReplayFrame.hottestMosId && ms.powerIntensity > 0.30) {
                const hcx = (g.x1 + g.x2) * 0.5;
                const hcz = (g.z1 + g.z2) * 0.5;
                const pulseH = (0.35 + Math.sin(elapsed * 12) * 0.12) * extrudeScale;
                pushBoxPrism(
                  charVerts,
                  hcx - 0.28,
                  0.92 * extrudeScale,
                  hcz - 0.28,
                  hcx + 0.28,
                  0.92 * extrudeScale + pulseH,
                  hcz + 0.28,
                  [1.0, 0.42, 0.18],
                  1.35,
                  -1
                );
              }
            }
          }
        }

        // B. Real 3D Solid Carrier Orbs (Resting) -> Blazing 3D Energy Slugs (Flowing!) on Metal & Poly Bridges!
        if (live.replayShowCurrents) {
          const netPhaseMap = netCarrierPhaseRef.current;
          // Integrate carrier phases smoothly per net (zero backward teleport when current drops!)
          for (const [nName, curUa] of Object.entries(liveNetCur)) {
            if (curUa >= 0.25) {
              const spd = 0.45 + Math.min(2.6, Math.log10(1 + curUa) * 0.85);
              const prev = netPhaseMap.get(nName) ?? 0;
              netPhaseMap.set(nName, (prev + dt * spd * (live.replayPlaying ? 1.0 : 0.60)) % 1);
            }
          }

          const restCol: [number, number, number] = isElectron ? [0.16, 0.86, 1.0] : [1.0, 0.78, 0.26];
          const flowCol: [number, number, number] = isElectron ? [0.42, 1.0, 1.0] : [1.0, 0.94, 0.38];
          const tipCol: [number, number, number] = [0.98, 1.0, 1.0];
          const baseHalo: [number, number, number] = [0.04, 0.08, 0.16];
          const dir = isElectron ? -1 : 1;

          // Prioritize Metal/Poly traces right around the camera focus so huge chips always show dense visible carriers in view!
          const flowTraces: ColliderBox[] = [];
          const restTraces: ColliderBox[] = [];
          const traces = replayTracesRef.current;
          const maxFlow = isLargeChip ? 75 : 140;
          const maxRest = isLargeChip ? 35 : 85;
          for (let i = 0; i < traces.length; i++) {
            const b = traces[i];
            if (isLargeChip) {
              const nx = Math.max(b.x1, Math.min(lookTx, b.x2));
              const nz = Math.max(b.z1, Math.min(lookTz, b.z2));
              const tdx = nx - lookTx;
              const tdz = nz - lookTz;
              if (tdx * tdx + tdz * tdz > nearRadSq) continue;
            }
            if (b.netName && (liveNetCur[b.netName] ?? 0) >= 0.25) {
              if (flowTraces.length < maxFlow) flowTraces.push(b);
            } else if (restTraces.length < maxRest) {
              restTraces.push(b);
            }
            if (flowTraces.length >= maxFlow && restTraces.length >= maxRest) break;
          }

          let solidBeadBudget = isLargeChip ? 90 : 140;
          const emitTraceBeads = (list: ColliderBox[], flowing: boolean) => {
            for (let i = 0; i < list.length && solidBeadBudget > 0; i++) {
              const b = list[i];
              const curUa = b.netName ? (liveNetCur[b.netName] ?? 0) : 0;
              const flowNorm = flowing ? Math.min(1, Math.log10(1 + curUa) / 2.3) : 0;
              const lenX = b.x2 - b.x1;
              const lenZ = b.z2 - b.z1;
              const major = Math.max(lenX, lenZ);
              const count = major > 12 ? 3 : major > 5 ? 2 : 1;
              const netPh = b.netName ? (netPhaseMap.get(b.netName) ?? ((i * 0.19) % 1)) : 0;
              const yBase = (b.y2 + 0.03) * extrudeScale;
              const yOrb1 = (b.y2 + 0.10) * extrudeScale;
              const yOrb2 = (b.y2 + (flowing ? 0.42 + flowNorm * 0.10 : 0.32)) * extrudeScale;
              const halfThick = flowing ? 0.20 + flowNorm * 0.06 : 0.17;
              const halfLen = flowing ? Math.min(major * 0.28, 0.34 + flowNorm * 0.52) : 0.17;
              const col = flowing ? flowCol : restCol;
              const em = flowing ? 1.35 : 0.68;

              for (let s = 0; s < count && solidBeadBudget > 0; s++) {
                solidBeadBudget--;
                const rawF = (netPh + (s + 0.5) / count) % 1;
                const f = dir > 0 ? rawF : 1 - rawF;
                if (lenX >= lenZ) {
                  const cxP = b.x1 + halfLen + f * Math.max(0.05, lenX - halfLen * 2);
                  const czP = (b.z1 + b.z2) * 0.5;
                  // Crisp dark contrast rim plate under orb so it pops even on bright yellow 1.8V VDD metal!
                  pushBoxPrism(charVerts, cxP - halfLen - 0.05, yBase, czP - halfThick - 0.05, cxP + halfLen + 0.05, yOrb1, czP + halfThick + 0.05, baseHalo, 0.05, -1);
                  pushBoxPrism(charVerts, cxP - halfLen, yOrb1, czP - halfThick, cxP + halfLen, yOrb2, czP + halfThick, col, em, -1);
                  if (flowing) {
                    const tipX = cxP + dir * (halfLen - 0.08);
                    pushBoxPrism(charVerts, tipX - 0.11, yOrb1 + 0.03, czP - halfThick * 0.8, tipX + 0.11, yOrb2 + 0.05, czP + halfThick * 0.8, tipCol, 1.35, -1);
                  }
                } else {
                  const cxP = (b.x1 + b.x2) * 0.5;
                  const czP = b.z1 + halfLen + f * Math.max(0.05, lenZ - halfLen * 2);
                  pushBoxPrism(charVerts, cxP - halfThick - 0.05, yBase, czP - halfLen - 0.05, cxP + halfThick + 0.05, yOrb1, czP + halfLen + 0.05, baseHalo, 0.05, -1);
                  pushBoxPrism(charVerts, cxP - halfThick, yOrb1, czP - halfLen, cxP + halfThick, yOrb2, czP + halfLen, col, em, -1);
                  if (flowing) {
                    const tipZ = czP + dir * (halfLen - 0.08);
                    pushBoxPrism(charVerts, cxP - halfThick * 0.8, yOrb1 + 0.03, tipZ - 0.11, cxP + halfThick * 0.8, yOrb2 + 0.05, tipZ + 0.11, tipCol, 1.35, -1);
                  }
                }
              }
            }
          };

          emitTraceBeads(flowTraces, true);
          emitTraceBeads(restTraces, false);

          // C. Chunky 3D Glowing Collar Slugs Climbing / Descending Active Vertical Via Pillars!
          let viaSolidBudget = isLargeChip ? 28 : 42;
          const viasArr = viasRef.current;
          for (let i = 0; i < viasArr.length && viaSolidBudget > 0; i++) {
            const v = viasArr[i];
            if (!v.netName) continue;
            if (isLargeChip) {
              const vdx = v.cx - lookTx;
              const vdz = v.cz - lookTz;
              if (vdx * vdx + vdz * vdz > nearRadSq) continue;
            }
            const curUa = liveNetCur[v.netName] ?? 0;
            if (curUa < 0.25) continue;
            viaSolidBudget--;
            const spanY = Math.max(0.4, v.landY - v.y1);
            const netPh = netPhaseMap.get(v.netName) ?? ((i * 0.29) % 1);
            const vDir = isElectron ? 1 : -1;
            const p = vDir > 0 ? netPh : 1 - netPh;
            const cyP = (v.y1 + p * spanY) * extrudeScale;
            const halfH = Math.min(0.24, spanY * 0.18) * extrudeScale;
            pushBoxPrism(
              charVerts,
              v.cx - 0.44,
              Math.max(v.y1 * extrudeScale, cyP - halfH),
              v.cz - 0.44,
              v.cx + 0.44,
              Math.min(v.landY * extrudeScale, cyP + halfH),
              v.cz + 0.44,
              flowCol,
              1.35,
              -1
            );
          }
        }
      }

      // ================================================================
      // 2. WEBGL2 HARDWARE RENDER PASS
      // ================================================================
      gl.viewport(0, 0, pixW, pixH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);

      // 2A. Solid silicon chip prisms
      gl.useProgram(solidProg);
      gl.uniformMatrix4fv(uSolidVP, false, vp);
      gl.uniform1f(uSolidExtrude, extrudeScale);
      gl.uniform3f(uSolidCam, camX, camY, camZ);
      gl.uniform1f(uSolidTime, elapsed);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, replayTex);
      gl.uniform1i(uSolidReplayTex, 0);
      gl.uniform1f(uSolidReplayActive, activeReplayFrame ? 1.0 : 0.0);
      gl.bindVertexArray(solidVao);
      if (uploadedVertCount > 0) {
        gl.drawArrays(gl.TRIANGLES, 0, uploadedVertCount);
      }

      // 2B. Articulated 3D Mini Cleanroom Engineer + Jetpack + Live Replay Channels (uExtrude=1, uReplayActive=0)
      if (charVerts.length > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(uSolidExtrude, 1.0);
        gl.uniform1f(uSolidReplayActive, 0.0);
        gl.bindVertexArray(charVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, charVbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(charVerts), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, charVerts.length / 13);
        gl.disable(gl.BLEND);
      }

      // 2C. Luminous laser wafer grid
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(lineProg);
      gl.uniformMatrix4fv(uLineVP, false, vp);
      gl.uniform3f(uLineCam, camX, camY, camZ);
      gl.bindVertexArray(gridVao);
      gl.drawArrays(gl.LINES, 0, gridVertCount);

      // 2D. Dynamic 3D Effects (Landing Ring, Via Lift Rings, Jetpack Sparks, LVS Arcs, Grapple Cable!)
      const dynLines: number[] = [];
      const { cx, cy } = live.chipBounds;

      // Grounded Landing Target Ring + Airborne Vertical Altitude Plumb-Line (Mario/Astro precision!)
      if (showCharacter) {
        const heightGap = Math.max(0, playerFeetY - shadowY);
        const ringRad = Math.max(0.32, 0.58 - heightGap * 0.015);
        const ringCol: [number, number, number] =
          c.jetpacking ? [1.0, 0.80, 0.22] : heightGap > 0.2 ? [0.10, 0.96, 1.0] : [0.06, 0.86, 0.96];
        const ringAlpha = heightGap > 0.2 ? 0.92 : 0.42;
        const segs = 20;
        for (let i = 0; i < segs; i++) {
          const a0 = (i / segs) * Math.PI * 2;
          const a1 = ((i + 1) / segs) * Math.PI * 2;
          dynLines.push(
            c.x + Math.cos(a0) * ringRad, shadowY + 0.06, c.z + Math.sin(a0) * ringRad, ringCol[0], ringCol[1], ringCol[2], ringAlpha,
            c.x + Math.cos(a1) * ringRad, shadowY + 0.06, c.z + Math.sin(a1) * ringRad, ringCol[0], ringCol[1], ringCol[2], ringAlpha
          );
        }
        if (heightGap > 0.25) {
          // Subtle dashed vertical guide from boots down to the exact landing spot!
          const steps = Math.max(3, Math.min(12, Math.floor(heightGap * 2.5)));
          for (let i = 0; i < steps; i++) {
            const y0 = shadowY + 0.08 + (i / steps) * (heightGap - 0.1);
            const y1 = shadowY + 0.08 + ((i + 0.55) / steps) * (heightGap - 0.1);
            dynLines.push(c.x, y0, c.z, ringCol[0], ringCol[1], ringCol[2], 0.55, c.x, y1, c.z, ringCol[0], ringCol[1], ringCol[2], 0.55);
          }
        }

        // Jetpack ion trail sparkles streaming below nozzles!
        if (c.jetpacking || c.viaLift.active) {
          for (let p = 0; p < 6; p++) {
            const age = (elapsed * 3.8 + p * 0.16) % 1;
            const sy = playerFeetY + 0.55 - age * 2.2;
            const spread = (p % 2 === 0 ? -0.15 : 0.15) + Math.sin(elapsed * 20 + p * 4) * 0.06;
            const sx = c.x + Math.cos(c.charYaw) * spread + Math.sin(c.charYaw) * 0.25;
            const sz = c.z - Math.sin(c.charYaw) * spread + Math.cos(c.charYaw) * 0.25;
            const alpha = (1 - age) * 0.85;
            dynLines.push(sx, sy, sz, 0.15, 0.96, 1.0, alpha, sx, sy - 0.22, sz, 1.0, 0.85, 0.35, alpha * 0.4);
          }
        }
      }

      // Pulsing Glowing Elevator Rings around any nearby rideable Via Pillar!
      if (c.nearbyVia && c.phase === 'active') {
        const v = c.nearbyVia;
        for (let r = 0; r < 3; r++) {
          const frac = (elapsed * 1.15 + r / 3) % 1;
          const ry = v.y1 + frac * (v.landY - v.y1 + 0.2);
          const rad = 0.72 + Math.sin(frac * Math.PI) * 0.18;
          const alpha = Math.sin(frac * Math.PI) * 0.90;
          const segs = 16;
          for (let s = 0; s < segs; s++) {
            const a0 = (s / segs) * Math.PI * 2;
            const a1 = ((s + 1) / segs) * Math.PI * 2;
            dynLines.push(
              v.cx + Math.cos(a0) * rad, ry, v.cz + Math.sin(a0) * rad, 0.20, 0.98, 0.72, alpha,
              v.cx + Math.cos(a1) * rad, ry, v.cz + Math.sin(a1) * rad, 0.20, 0.98, 0.72, alpha
            );
          }
        }
      }

      // Golden parabolic energy arcs over open LVS flylines
      for (const fl of live.flylines) {
        const ax = fl.x1 - cx;
        const az = -(fl.y1 - cy);
        const bx = fl.x2 - cx;
        const bz = -(fl.y2 - cy);
        const segs = 14;
        const peakY = 5.5 + Math.min(7, Math.hypot(bx - ax, bz - az) * 0.12);
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const x0 = ax + (bx - ax) * t0;
          const z0 = az + (bz - az) * t0;
          const y0 = 3.2 + Math.sin(t0 * Math.PI) * peakY;
          const x1 = ax + (bx - ax) * t1;
          const z1 = az + (bz - az) * t1;
          const y1 = 3.2 + Math.sin(t1 * Math.PI) * peakY;
          const pulse = 0.55 + 0.45 * Math.sin(elapsed * 4.5 - i * 0.5);
          dynLines.push(x0, y0, z0, 1.0, 0.78, 0.14, pulse, x1, y1, z1, 1.0, 0.88, 0.25, pulse);
        }
      }

      // Thermal switching pulse ring over hottest active transistor during Replay (3D solid carriers drawn above in charVerts!)
      if (activeReplayFrame && live.replayShowCurrents) {
        if (live.xrayMode !== 'beol' && activeReplayFrame.hottestMosId) {
          const hotGeo = live.mosChannelGeos.find((g) => g.id === activeReplayFrame.hottestMosId);
          const hotMs = activeReplayFrame.mosfetStates[activeReplayFrame.hottestMosId];
          if (hotGeo && hotMs && hotMs.powerIntensity > 0.30) {
            const hcx = (hotGeo.x1 + hotGeo.x2) * 0.5;
            const hcz = (hotGeo.z1 + hotGeo.z2) * 0.5;
            const ringFrac = (elapsed * 1.9) % 1;
            const rad = 0.65 + ringFrac * 1.55;
            const ry = (0.85 + ringFrac * 1.25) * extrudeScale;
            const rAlpha = (1 - ringFrac) * 0.90;
            for (let s = 0; s < 16; s++) {
              const a0 = (s / 16) * Math.PI * 2;
              const a1 = ((s + 1) / 16) * Math.PI * 2;
              dynLines.push(
                hcx + Math.cos(a0) * rad, ry, hcz + Math.sin(a0) * rad, 1.0, 0.45, 0.16, rAlpha,
                hcx + Math.cos(a1) * rad, ry, hcz + Math.sin(a1) * rad, 1.0, 0.78, 0.25, rAlpha
              );
            }
          }
        }
      } else {
        // Static DC Mode: Cute Live Moving Golden Electric Sparks gliding across energized HIGH Metal & Poly traces!
        const liveNodeV = live.simResult?.nodeVoltages;
        if (liveNodeV) {
          const vddThresh = (live.tech.defaultVdd ?? 1.8) * 0.5;
          let sparkBudget = 80;
          const traces = replayTracesRef.current;
          for (let i = 0; i < traces.length && sparkBudget > 0; i++) {
            const b = traces[i];
            if (!b.netName) continue;
            const nv = liveNodeV[b.netName];
            if (nv === undefined || nv < vddThresh) continue;
            const lenX = b.x2 - b.x1;
            const lenZ = b.z2 - b.z1;
            const major = Math.max(lenX, lenZ);
            if (major < 1.2) continue;
            const sy = b.y2 + 0.08;
            const sparkCount = major > 12 ? 2 : 1;
            for (let s = 0; s < sparkCount && sparkBudget > 0; s++) {
              sparkBudget--;
              const frac = (elapsed * 0.42 + i * 0.23 + s * 0.5) % 1;
              const segLen = Math.min(1.8, major * 0.24);
              if (lenX >= lenZ) {
                const midZ = (b.z1 + b.z2) * 0.5;
                const x0 = b.x1 + frac * Math.max(0.1, lenX - segLen);
                const x1 = Math.min(b.x2, x0 + segLen);
                dynLines.push(x0, sy, midZ, 1.0, 0.72, 0.18, 0.25, x1, sy, midZ, 1.0, 0.98, 0.72, 0.95);
              } else {
                const midX = (b.x1 + b.x2) * 0.5;
                const z0 = b.z1 + frac * Math.max(0.1, lenZ - segLen);
                const z1 = Math.min(b.z2, z0 + segLen);
                dynLines.push(midX, sy, z0, 1.0, 0.72, 0.18, 0.25, midX, sy, z1, 1.0, 0.98, 0.72, 0.95);
              }
            }
          }
        }
      }

      // Expanding 3D Electric Shockwave Ring + Forward Hand-to-Beacon Probe Beam on Live Pin Voltage Flip!
      if (flipPulseRef.current.active) {
        const fp = flipPulseRef.current;
        fp.t += dt * 1.9;
        if (fp.t >= 1) {
          fp.active = false;
        } else {
          const ease = 1 - Math.pow(1 - fp.t, 3);
          const rad = 0.65 + ease * 6.5;
          const alpha = (1 - fp.t) * 0.95;
          const segs = 28;
          for (let ring = 0; ring < 2; ring++) {
            const rr = rad * (ring === 0 ? 1 : 0.62);
            const ry = fp.wy + ring * 0.45;
            for (let s = 0; s < segs; s++) {
              const a0 = (s / segs) * Math.PI * 2;
              const a1 = ((s + 1) / segs) * Math.PI * 2;
              dynLines.push(
                fp.wx + Math.cos(a0) * rr, ry, fp.wz + Math.sin(a0) * rr, fp.rgb[0], fp.rgb[1], fp.rgb[2], alpha,
                fp.wx + Math.cos(a1) * rr, ry, fp.wz + Math.sin(a1) * rr, fp.rgb[0], fp.rgb[1], fp.rgb[2], alpha
              );
            }
          }
          // Brief luminous logic-probe zap beam from the explorer's forward right hand to the flipped beacon!
          if (fp.t < 0.58) {
            const beamAlpha = (1 - fp.t / 0.58) * 0.95;
            const bx0 = c.camMode === '1st' ? camX : handPos.handX;
            const by0 = c.camMode === '1st' ? camY - 0.30 : handPos.handY;
            const bz0 = c.camMode === '1st' ? camZ : handPos.handZ;
            const bSegs = 10;
            for (let s = 0; s < bSegs; s++) {
              const t0 = s / bSegs;
              const t1 = (s + 1) / bSegs;
              const jit0 = Math.sin(t0 * Math.PI * 6 + elapsed * 42) * 0.06 * Math.sin(t0 * Math.PI);
              const jit1 = Math.sin(t1 * Math.PI * 6 + elapsed * 42) * 0.06 * Math.sin(t1 * Math.PI);
              dynLines.push(
                bx0 + (fp.wx - bx0) * t0 + jit0, by0 + (fp.wy - by0) * t0, bz0 + (fp.wz - bz0) * t0, fp.rgb[0], fp.rgb[1], fp.rgb[2], beamAlpha,
                bx0 + (fp.wx - bx0) * t1 + jit1, by0 + (fp.wy - by0) * t1, bz0 + (fp.wz - bz0) * t1, 1.0, 0.98, 0.9, beamAlpha
              );
            }
          }
        }
      }

      // Subtle beacon pillar on currently toured landmark
      if (live.activeLandmark && c.phase !== 'exiting') {
        const lm = live.activeLandmark;
        const col = hexToRgb01(lm.color);
        const pulse = 0.48 + 0.35 * Math.sin(elapsed * 4.0);
        dynLines.push(lm.wx, 0.06, lm.wz, col[0], col[1], col[2], pulse, lm.wx, 20, lm.wz, col[0], col[1], col[2], 0.04);
      }

      // Store latest View-Projection matrix for instant mobile touch tap-to-pick!
      lastVpRef.current = vp;

      // Mouse-cursor (3RD/ISO) or Center-reticle (1ST) 3D Aiming for Grapple Lock & Target Picking!
      let aimedTarget: TargetInfo | null = null;
      let grappleHit: GrappleHit | null = null;

      if (c.phase === 'active') {
        const rayIntervalMs = collidersRef.current.length > 600 ? 65 : 0;
        if (rayIntervalMs === 0 || now - lastRaycastAt >= rayIntervalMs) {
          lastRaycastAt = now;
          const useCursor = c.camMode !== '1st' && document.pointerLockElement !== hudCanvasRef.current && mouseRef.current.inside;
          const aimSx = useCursor ? mouseRef.current.x : cssW * 0.5;
          const aimSy = useCursor ? mouseRef.current.y : cssH * 0.5;

          let bestScreenD = useCursor ? 38 : 54;
          for (const t of live.targets) {
            const sp = projectWorldToScreen(vp, t.wx, t.wy, t.wz, cssW, cssH);
            if (!sp.visible || sp.w > 110) continue;
            const sd = Math.hypot(sp.sx - aimSx, sp.sy - aimSy);
            if (sd < bestScreenD) {
              bestScreenD = sd;
              aimedTarget = t;
            }
          }

          const invVP = mat4Invert(vp);
          if (invVP) {
            const ray = unprojectScreenRay(invVP, aimSx, aimSy, cssW, cssH);
            grappleHit = raycastColliders(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, collidersRef.current, 95);
          }
          if (!grappleHit && aimedTarget) {
            const band = getLayerBand(aimedTarget.layer, live.tech);
            grappleHit = {
              hx: aimedTarget.wx,
              hy: aimedTarget.wy,
              hz: aimedTarget.wz,
              landX: aimedTarget.wx,
              landY: Math.max(EYE_HEIGHT, band.y2 + EYE_HEIGHT),
              landZ: aimedTarget.wz,
              dist: Math.hypot(aimedTarget.wx - c.x, aimedTarget.wy - c.y, aimedTarget.wz - c.z),
              layer: aimedTarget.layer,
              label: aimedTarget.title,
            };
          }
          cachedHoverAimed = aimedTarget;
          cachedHoverGrapple = grappleHit;
        } else {
          aimedTarget = cachedHoverAimed;
          grappleHit = cachedHoverGrapple;
        }

        // 3D Glowing Electrostatic Grapple Tether Cable from Engineer's Hand to Hooked Ledge!
        if (c.grapple.active) {
          const g = c.grapple;
          const sx = c.camMode === '1st' ? camX : handPos.handX;
          const sy = c.camMode === '1st' ? camY - 0.32 : handPos.handY;
          const sz = c.camMode === '1st' ? camZ : handPos.handZ;
          const segs = 14;
          for (let i = 0; i < segs; i++) {
            const t0 = i / segs;
            const t1 = (i + 1) / segs;
            const wave0 = Math.sin(t0 * Math.PI * 5 + elapsed * 32) * 0.08 * Math.sin(t0 * Math.PI);
            const wave1 = Math.sin(t1 * Math.PI * 5 + elapsed * 32) * 0.08 * Math.sin(t1 * Math.PI);
            dynLines.push(
              sx + (g.hx - sx) * t0 + wave0, sy + (g.hy - sy) * t0, sz + (g.hz - sz) * t0, 0.12, 0.98, 0.72, 0.96,
              sx + (g.hx - sx) * t1 + wave1, sy + (g.hy - sy) * t1, sz + (g.hz - sz) * t1, 0.75, 1.0, 0.92, 0.96
            );
          }
        }
      }
      c.aimedTarget = aimedTarget;
      c.grappleHit = grappleHit;

      if (dynLines.length > 0) {
        gl.bindVertexArray(dynVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, dynVbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dynLines), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.LINES, 0, dynLines.length / 7);
      }

      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);

      // ================================================================
      // 3. CLEAN MINIMALIST 2D HUD (LABELS, GRAPPLE LOCK, VIA PROMPT & RADAR)
      // ================================================================
      const hctx = hudCanvas.getContext('2d');
      if (hctx) {
        hctx.save();
        hctx.scale(dpr, dpr);
        hctx.clearRect(0, 0, cssW, cssH);

        // Cinema dive speed-lines during 2D -> 3D swoop
        if (diveSpeedLines > 0.04) {
          hctx.save();
          hctx.strokeStyle = `rgba(0, 240, 255, ${(diveSpeedLines * 0.25).toFixed(3)})`;
          hctx.lineWidth = 1.3;
          const cxS = cssW * 0.5;
          const cyS = cssH * 0.5;
          for (let i = 0; i < 24; i++) {
            const ang = (i / 24) * Math.PI * 2 + elapsed * 0.25;
            const rIn = Math.min(cssW, cssH) * (0.30 + ((i * 19) % 10) * 0.015);
            const rOut = Math.max(cssW, cssH) * 0.72;
            hctx.beginPath();
            hctx.moveTo(cxS + Math.cos(ang) * rIn, cyS + Math.sin(ang) * rIn);
            hctx.lineTo(cxS + Math.cos(ang) * rOut, cyS + Math.sin(ang) * rOut);
            hctx.stroke();
          }
          hctx.restore();
        }

        // Projected 3D floating beacon labels (Ports, DRC & aimed/toured MOSFET)
        if (c.phase !== 'exiting') {
          const lm = live.activeLandmark;
          hctx.font = 'bold 11px monospace';
          for (const t of live.targets) {
            const isToured = Boolean(lm && t.id === lm.id);
            if (t.kind === 'mosfet' && t !== aimedTarget && !isToured) continue;
            const sp = projectWorldToScreen(vp, t.wx, t.wy + (isToured ? 1.65 : 0.95), t.wz, cssW, cssH);
            const topHudSafeY = cssW < 1024 ? (activeReplayFrame || !trBundle ? 134 : 96) : 68;
            if (!sp.visible || sp.w > 110 || sp.sy < topHudSafeY) continue;
            const isLocked = t === aimedTarget;
            const vddRef = activeReplayFrame ? activeReplayFrame.vdd : (live.tech.defaultVdd ?? 1.8);
            const livePortV =
              activeReplayFrame && t.netName && activeReplayFrame.nodeVoltages[t.netName] !== undefined
                ? activeReplayFrame.nodeVoltages[t.netName]
                : t.nodeVoltage;
            const hasV = t.kind === 'port' && livePortV !== undefined;
            const isHighPort = hasV && (livePortV as number) >= vddRef * 0.5;
            const vTag = hasV ? ` ${(livePortV as number).toFixed(2)}V${isHighPort ? ' ⚡' : ''}` : '';
            const tag = `${isToured ? '◆ ' : ''}${t.title}${vTag}`;
            const tw = hctx.measureText(tag).width;
            const pxS = sp.sx - tw * 0.5 - 7;
            const pyS = sp.sy - 11;
            const strokeCol =
              isLocked
                ? '#34d399'
                : activeReplayFrame && hasV
                ? voltageNormToHex((livePortV as number) / Math.max(0.2, vddRef))
                : t.color;
            hctx.fillStyle = isToured || isLocked
              ? 'rgba(2, 34, 38, 0.94)'
              : hasV
              ? isHighPort
                ? 'rgba(84, 18, 12, 0.90)'
                : 'rgba(8, 22, 46, 0.88)'
              : 'rgba(4, 14, 30, 0.78)';
            hctx.strokeStyle = strokeCol;
            hctx.lineWidth = isToured || isLocked || isHighPort ? 1.8 : 1.1;
            hctx.beginPath();
            hctx.roundRect(pxS, pyS, tw + 14, 20, 6);
            hctx.fill();
            hctx.stroke();
            hctx.fillStyle = isToured ? '#ffffff' : isLocked ? '#a7f3d0' : isHighPort ? '#ffedd5' : '#bae6fd';
            hctx.fillText(tag, pxS + 7, pyS + 13.5);
          }
        }

        if (c.phase === 'active') {
          // Floating Via Lift Elevator prompt right over the nearby Via pillar!
          if (c.nearbyVia && !c.viaLift.active) {
            const spV = projectWorldToScreen(vp, c.nearbyVia.cx, c.nearbyVia.y2 + 0.9, c.nearbyVia.cz, cssW, cssH);
            if (spV.visible) {
              const liftTxt =
                live.lang === 'en'
                  ? `▲ VIA LIFT [E] → ${c.nearbyVia.targetLayer}`
                  : `▲ VIA ASANSÖRÜ [E] → ${c.nearbyVia.targetLayer}`;
              hctx.save();
              hctx.font = 'bold 11px monospace';
              const tw = hctx.measureText(liftTxt).width;
              hctx.fillStyle = 'rgba(4, 36, 30, 0.94)';
              hctx.strokeStyle = '#34d399';
              hctx.lineWidth = 1.6;
              hctx.beginPath();
              hctx.roundRect(spV.sx - tw * 0.5 - 10, spV.sy - 14, tw + 20, 24, 8);
              hctx.fill();
              hctx.stroke();
              hctx.fillStyle = '#a7f3d0';
              hctx.fillText(liftTxt, spV.sx - tw * 0.5, spV.sy + 2);
              hctx.restore();
            }
          }

          // Subtle Grapple Lock Diamond on the hovered/aimed 3D Metal/Poly ledge!
          if (grappleHit && !c.grapple.active) {
            const spH = projectWorldToScreen(vp, grappleHit.hx, grappleHit.hy, grappleHit.hz, cssW, cssH);
            if (spH.visible) {
              const r = 8 + Math.sin(elapsed * 7) * 1.5;
              hctx.save();
              hctx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
              hctx.lineWidth = 1.7;
              hctx.beginPath();
              hctx.moveTo(spH.sx, spH.sy - r);
              hctx.lineTo(spH.sx + r, spH.sy);
              hctx.lineTo(spH.sx, spH.sy + r);
              hctx.lineTo(spH.sx - r, spH.sy);
              hctx.closePath();
              hctx.stroke();

              const tag = `🪝 ${grappleHit.label}`;
              hctx.font = 'bold 10px monospace';
              const tw = hctx.measureText(tag).width;
              hctx.fillStyle = 'rgba(2, 22, 26, 0.86)';
              hctx.beginPath();
              hctx.roundRect(spH.sx - tw * 0.5 - 6, spH.sy + r + 5, tw + 12, 18, 5);
              hctx.fill();
              hctx.fillStyle = '#6ee7b7';
              hctx.fillText(tag, spH.sx - tw * 0.5, spH.sy + r + 17);
              hctx.restore();
            }
          }

          // Minimal Center Crosshair ONLY in 1ST-Person Visor Mode
          if (c.camMode === '1st') {
            const midX = cssW * 0.5;
            const midY = cssH * 0.5;
            hctx.save();
            hctx.strokeStyle = aimedTarget ? '#34d399' : 'rgba(103, 232, 249, 0.85)';
            hctx.lineWidth = 1.5;
            const r = aimedTarget ? 11 : 7;
            hctx.beginPath();
            hctx.arc(midX, midY, r, 0, Math.PI * 2);
            hctx.moveTo(midX - r - 5, midY); hctx.lineTo(midX - r + 2, midY);
            hctx.moveTo(midX + r - 2, midY); hctx.lineTo(midX + r + 5, midY);
            hctx.moveTo(midX, midY - r - 5); hctx.lineTo(midX, midY - r + 2);
            hctx.moveTo(midX, midY + r - 2); hctx.lineTo(midX, midY + r + 5);
            hctx.stroke();
            hctx.restore();
          }

          // Compact Sleek Top-Right Radar Minimap (hidden on phones so zero HUD overlap!)
          if (cssW >= 768 && cssH >= 540) {
          const mmSize = cssW >= 1024 ? 112 : 78;
          const mmX = cssW - mmSize - 14;
          const mmY = cssW >= 1024 ? 60 : 108;
          hctx.save();
          hctx.fillStyle = 'rgba(2, 10, 24, 0.80)';
          hctx.strokeStyle = 'rgba(0, 240, 255, 0.36)';
          hctx.lineWidth = 1.1;
          hctx.beginPath();
          hctx.roundRect(mmX, mmY, mmSize, mmSize, 10);
          hctx.fill();
          hctx.stroke();
          hctx.beginPath();
          hctx.roundRect(mmX + 2, mmY + 2, mmSize - 4, mmSize - 4, 8);
          hctx.clip();

          const scaleMm = (mmSize * 0.72) / Math.max(24, live.chipBounds.span);
          const mmCx = mmX + mmSize * 0.5;
          const mmCy = mmY + mmSize * 0.5;

          const cachedMm = minimapCacheRef.current.canvas;
          if (cachedMm) {
            hctx.drawImage(cachedMm, mmX, mmY, mmSize, mmSize);
          } else {
            for (const b of live.boxes) {
              if (b.layer === 'nwell' || b.layer === 'dnwell') continue;
              const bx1 = mmCx + (Math.min(b.x1, b.x2) - cx) * scaleMm;
              const by1 = mmCy - (Math.max(b.y1, b.y2) - cy) * scaleMm;
              const bw = Math.max(1.5, Math.abs(b.x2 - b.x1) * scaleMm);
              const bh = Math.max(1.5, Math.abs(b.y2 - b.y1) * scaleMm);
              hctx.fillStyle = b.layer.startsWith('metal')
                ? 'rgba(0, 240, 255, 0.45)'
                : b.layer === 'poly'
                ? 'rgba(255, 75, 100, 0.55)'
                : 'rgba(52, 211, 153, 0.35)';
              hctx.fillRect(bx1, by1, bw, bh);
            }
          }

          const pxMm = mmCx + c.x * scaleMm;
          const pyMm = mmCy + c.z * scaleMm;
          const cfx = -Math.sin(c.charYaw);
          const cfz = -Math.cos(c.charYaw);
          hctx.fillStyle = 'rgba(0, 245, 255, 0.22)';
          hctx.beginPath();
          hctx.moveTo(pxMm, pyMm);
          hctx.lineTo(pxMm + (cfx * 16 - cfz * 8), pyMm + (cfz * 16 + cfx * 8));
          hctx.lineTo(pxMm + (cfx * 16 + cfz * 8), pyMm + (cfz * 16 - cfx * 8));
          hctx.closePath();
          hctx.fill();
          hctx.fillStyle = '#ffffff';
          hctx.beginPath();
          hctx.arc(pxMm, pyMm, 3.2, 0, Math.PI * 2);
          hctx.fill();
          hctx.restore();
          }
        }

        // Cinema letterbox bars during 2D -> 3D Dive-In & Exit Ascension
        if (letterboxFrac > 0.002) {
          const barH = cssH * letterboxFrac;
          hctx.fillStyle = '#02060d';
          hctx.fillRect(0, 0, cssW, barH);
          hctx.fillRect(0, cssH - barH, cssW, barH);
          if (c.phase === 'diving') {
            hctx.fillStyle = 'rgba(103, 232, 249, 0.92)';
            hctx.font = 'bold 12px monospace';
            const title =
              live.lang === 'en'
                ? `SILICON EXPLORER 3D // ${live.cellName.toUpperCase()} · 1λ = ${Math.round(live.tech.lambdaUm * 1000)} nm`
                : `SİLİKON KEŞFİ 3B // ${live.cellName.toUpperCase()} · 1λ = ${Math.round(live.tech.lambdaUm * 1000)} nm`;
            const tw = hctx.measureText(title).width;
            hctx.fillText(title, (cssW - tw) * 0.5, cssH - barH * 0.5 + 4);
          }
        }

        hctx.restore();
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      gl.deleteBuffer(solidVbo);
      gl.deleteBuffer(charVbo);
      gl.deleteBuffer(gridVbo);
      gl.deleteBuffer(dynVbo);
      gl.deleteTexture(replayTex);
      gl.deleteVertexArray(solidVao);
      gl.deleteVertexArray(charVao);
      gl.deleteVertexArray(gridVao);
      gl.deleteVertexArray(dynVao);
      gl.deleteProgram(solidProg);
      gl.deleteProgram(lineProg);
    };
  }, [lang, onExit, startSpawn]);

  const displayedInspect =
    (pinnedTarget ? targets.find((t) => t.id === pinnedTarget.id) ?? pinnedTarget : null) ??
    activeLandmark;
  const surfaceAccent =
    hudStatus.surface === 'JETPACK' || hudStatus.surface === 'JUMP'
      ? 'text-amber-300 border-amber-400/50 bg-amber-950/60'
      : hudStatus.surface.startsWith('VIA') || hudStatus.surface.startsWith('HOOK')
      ? 'text-emerald-300 border-emerald-400/50 bg-emerald-950/60'
      : hudStatus.surface.startsWith('METAL')
      ? 'text-cyan-200 border-cyan-400/50 bg-cyan-950/60'
      : hudStatus.surface === 'POLY'
      ? 'text-rose-200 border-rose-400/50 bg-rose-950/60'
      : 'text-slate-200 border-slate-600/60 bg-slate-900/75';

  // Touch tap-to-pick helper: finds nearest 3D port beacon or MOSFET under tapped finger
  const pickTargetAtScreenPos = useCallback(
    (clientX: number, clientY: number) => {
      const c = camRef.current;
      const vp = lastVpRef.current;
      const canvas = hudCanvasRef.current;
      if (c.phase !== 'active' || !vp || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const cssW = rect.width || window.innerWidth;
      const cssH = rect.height || window.innerHeight;
      let best: TargetInfo | null = null;
      let bestDist = 52; // generous finger-friendly hit radius
      for (const t of liveRef.current.targets) {
        const sp = projectWorldToScreen(vp, t.wx, t.wy, t.wz, cssW, cssH);
        if (!sp.visible || sp.w > 110) continue;
        const d = Math.hypot(sp.sx - sx, sp.sy - sy);
        if (d < bestDist) {
          bestDist = d;
          best = t;
        }
      }
      if (!best) return;
      if (best.canToggleInput && best.netName && onToggleSimInput) {
        flipInputTarget(best);
      } else {
        setPinnedTarget(best);
        c.actionPulse = 0.85;
        showHudToast(`🔬 ${best.title} — ${best.subtitle}`);
      }
    },
    [flipInputTarget, onToggleSimInput, showHudToast]
  );

  // Virtual Analog Thumbstick handlers (supports simultaneous multi-touch + desktop pointer!)
  const updateJoystickKnob = useCallback((dxNorm: number, dyNorm: number, maxR: number) => {
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = `translate3d(${(dxNorm * maxR).toFixed(1)}px, ${(dyNorm * maxR).toFixed(1)}px, 0)`;
    }
  }, []);

  const resetJoystick = useCallback(() => {
    touchJoyRef.current.active = false;
    touchJoyRef.current.pointerId = null;
    touchJoyRef.current.dx = 0;
    touchJoyRef.current.dy = 0;
    updateJoystickKnob(0, 0, 0);
  }, [updateJoystickKnob]);

  const handleJoystickDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (camRef.current.phase !== 'active') return;
      const rect = e.currentTarget.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = Math.max(24, rect.width * 0.34);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore unsupported capture */
      }
      const rx = e.clientX - cx;
      const ry = e.clientY - cy;
      const dist = Math.hypot(rx, ry);
      const clamped = Math.min(maxR, dist);
      const dx = dist > 1 ? (rx / dist) * (clamped / maxR) : 0;
      const dy = dist > 1 ? (ry / dist) * (clamped / maxR) : 0;
      touchJoyRef.current = { active: true, pointerId: e.pointerId, cx, cy, maxR, dx, dy };
      updateJoystickKnob(dx, dy, maxR);
    },
    [updateJoystickKnob]
  );

  const handleJoystickMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const tj = touchJoyRef.current;
      if (!tj.active || tj.pointerId !== e.pointerId) return;
      e.stopPropagation();
      const rx = e.clientX - tj.cx;
      const ry = e.clientY - tj.cy;
      const dist = Math.hypot(rx, ry);
      const clamped = Math.min(tj.maxR, dist);
      const dx = dist > 1 ? (rx / dist) * (clamped / tj.maxR) : 0;
      const dy = dist > 1 ? (ry / dist) * (clamped / tj.maxR) : 0;
      tj.dx = dx;
      tj.dy = dy;
      updateJoystickKnob(dx, dy, tj.maxR);
    },
    [updateJoystickKnob]
  );

  const handleJoystickUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (touchJoyRef.current.pointerId !== e.pointerId) return;
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      resetJoystick();
    },
    [resetJoystick]
  );

  // Clean up any held touch controls if phase exits
  useEffect(() => {
    if (phaseLabel !== 'active') {
      resetJoystick();
      touchHoldRef.current.jetpack = false;
      touchHoldRef.current.descend = false;
      setTouchJetActive(false);
      setTouchDescActive(false);
    }
  }, [phaseLabel, resetJoystick]);

  const isAirborneHud = hudStatus.surface === 'JETPACK' || hudStatus.surface === 'JUMP';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="3D Silicon Explorer"
      data-testid="silicon-walk-fpv-overlay"
      className={`fixed inset-0 h-[100dvh] w-screen z-[95] select-none touch-none overflow-hidden transition-opacity duration-300 ${
        overlayVisible && phaseLabel !== 'exiting' ? 'opacity-100' : phaseLabel === 'exiting' ? 'opacity-95' : 'opacity-0'
      }`}
      style={{
        background:
          'radial-gradient(ellipse 90% 55% at 50% 58%, #0a2545 0%, #041024 48%, #01040b 100%)',
      }}
    >
      {/* Hardware WebGL2 3D Viewport */}
      <canvas ref={glCanvasRef} className="absolute inset-0 w-full h-full block touch-none" />

      {/* Interactive 2D HUD Layer (Mouse Orbit/Inspect + Multi-Touch Orbit / Pinch-Zoom / Tap-Pick!) */}
      <canvas
        ref={hudCanvasRef}
        className={`absolute inset-0 w-full h-full block touch-none ${camMode === '1st' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
        onMouseDown={(e) => {
          if (e.button === 2) {
            e.preventDefault();
            fireGrappleHook();
            return;
          }
          if (e.button !== 0 || camRef.current.phase !== 'active') return;
          dragLookRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, moved: false };
        }}
        onTouchStart={(e) => {
          const c = camRef.current;
          if (c.phase !== 'active') return;
          const touches = e.targetTouches;
          if (touches.length === 1) {
            const t = touches[0];
            touchOrbitRef.current = {
              mode: 'orbit',
              id1: t.identifier,
              id2: null,
              lastX: t.clientX,
              lastY: t.clientY,
              startX: t.clientX,
              startY: t.clientY,
              moved: false,
              lastPinchDist: 0,
            };
            mouseRef.current = { x: t.clientX, y: t.clientY, inside: true };
          } else if (touches.length >= 2) {
            const t1 = touches[0];
            const t2 = touches[1];
            touchOrbitRef.current = {
              mode: 'pinch',
              id1: t1.identifier,
              id2: t2.identifier,
              lastX: (t1.clientX + t2.clientX) * 0.5,
              lastY: (t1.clientY + t2.clientY) * 0.5,
              startX: t1.clientX,
              startY: t1.clientY,
              moved: true,
              lastPinchDist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
            };
          }
        }}
        onTouchMove={(e) => {
          const c = camRef.current;
          if (c.phase !== 'active') return;
          const touches = e.targetTouches;
          const tr = touchOrbitRef.current;
          if (touches.length >= 2) {
            const t1 = touches[0];
            const t2 = touches[1];
            const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            if (tr.mode === 'pinch' && tr.lastPinchDist > 4 && c.camMode !== '1st') {
              const delta = dist - tr.lastPinchDist;
              c.targetCamDist = Math.max(4.5, Math.min(28, c.targetCamDist - delta * 0.045));
            }
            tr.mode = 'pinch';
            tr.lastPinchDist = dist;
            tr.moved = true;
          } else if (touches.length === 1 && tr.mode === 'orbit') {
            const t = touches[0];
            const dx = t.clientX - tr.lastX;
            const dy = t.clientY - tr.lastY;
            if (Math.hypot(t.clientX - tr.startX, t.clientY - tr.startY) > 8) {
              tr.moved = true;
            }
            tr.lastX = t.clientX;
            tr.lastY = t.clientY;
            c.yaw -= dx * 0.0064;
            const maxPitch = c.camMode === '1st' ? 1.32 : -0.05;
            const minPitch = c.camMode === '1st' ? -1.32 : -1.25;
            c.pitch = Math.max(minPitch, Math.min(maxPitch, c.pitch - dy * 0.0052));
          }
        }}
        onTouchEnd={(e) => {
          const tr = touchOrbitRef.current;
          const touches = e.targetTouches;
          if (touches.length === 0) {
            if (tr.mode === 'orbit' && !tr.moved) {
              pickTargetAtScreenPos(tr.startX, tr.startY);
            }
            tr.mode = 'none';
            tr.id1 = null;
            tr.id2 = null;
          } else if (touches.length === 1) {
            const t = touches[0];
            tr.mode = 'orbit';
            tr.id1 = t.identifier;
            tr.id2 = null;
            tr.lastX = t.clientX;
            tr.lastY = t.clientY;
            tr.moved = true;
          }
        }}
        onTouchCancel={() => {
          touchOrbitRef.current.mode = 'none';
        }}
        onClick={() => {
          const c = camRef.current;
          if (c.phase !== 'active') return;
          if (dragLookRef.current.moved) {
            dragLookRef.current.moved = false;
            return;
          }
          if (c.aimedTarget) {
            if (c.aimedTarget.canToggleInput && c.aimedTarget.netName && onToggleSimInput) {
              flipInputTarget(c.aimedTarget);
            } else {
              setPinnedTarget(c.aimedTarget);
              c.actionPulse = 0.85;
              showHudToast(
                lang === 'en'
                  ? `🔬 ${c.aimedTarget.title} — ${c.aimedTarget.subtitle}`
                  : `🔬 ${c.aimedTarget.title} — ${c.aimedTarget.subtitle}`
              );
            }
            return;
          }
          if (c.camMode === '1st' && !viewportInfo.isCoarse && document.pointerLockElement !== hudCanvasRef.current) {
            try {
              hudCanvasRef.current?.requestPointerLock?.();
            } catch {
              /* drag-look fallback works seamlessly */
            }
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
      />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 text-rose-300 font-mono text-sm">
          {webglError}
        </div>
      )}

      {/* Non-Blocking Live % Progress Overlay while building large 3D Silicon Chips */}
      {buildProgress.active && !webglError && (
        <div
          data-testid="silicon-walk-progress-overlay"
          className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/88 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl space-y-3 text-slate-200">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                <span className="text-sm font-semibold text-white truncate">
                  {lang === 'en' ? 'Building 3D Silicon Wafer…' : '3B Silikon Yonga Hazırlanıyor…'}
                </span>
              </div>
              <span className="font-mono text-sm font-bold text-sky-300 tabular-nums shrink-0">
                {buildProgress.pct}%
              </span>
            </div>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-[width] duration-100"
                style={{ width: `${Math.max(4, Math.min(100, buildProgress.pct))}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <span>
                {buildProgress.stage === 'index'
                  ? lang === 'en'
                    ? 'Indexing nets…'
                    : 'Ağlar indeksleniyor…'
                  : buildProgress.stage === 'vias'
                  ? lang === 'en'
                    ? 'Linking via elevators…'
                    : 'Via asansörleri kuruluyor…'
                  : `${buildProgress.done.toLocaleString()} / ${buildProgress.total.toLocaleString()} ${lang === 'en' ? 'shapes' : 'şekil'}`}
              </span>
              <button
                type="button"
                onClick={onExit}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-sans text-xs font-semibold cursor-pointer"
              >
                {lang === 'en' ? 'Cancel' : 'İptal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean Minimalist HUD (shown after cinematic dive-in completes) */}
      {phaseLabel === 'active' && !buildProgress.active && (
        <>
          {/* ================= MOBILE & COMPACT UNIFIED NON-OVERLAPPING TOP HUD ================= */}
          {isCompactHud ? (
            <div
              data-testid="silicon-walk-mobile-hud"
              className="pointer-events-none absolute top-0 inset-x-0 z-20 flex flex-col gap-1.5"
              style={{
                paddingTop: 'max(8px, env(safe-area-inset-top))',
                paddingLeft: 'max(8px, env(safe-area-inset-left))',
                paddingRight: 'max(8px, env(safe-area-inset-right))',
              }}
            >
              {/* Row 1: Compact Die/Surface Toggle Pill + Reset + Exit (ZERO overlap!) */}
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <button
                  type="button"
                  data-testid="silicon-walk-mobile-info-btn"
                  onClick={() => setMobileInfoOpen((v) => !v)}
                  className="pointer-events-auto flex items-center gap-1.5 min-w-0 max-w-[66vw] px-2.5 py-1.5 rounded-xl bg-slate-950/85 border border-cyan-400/40 backdrop-blur-md shadow-lg text-left"
                >
                  <Eye className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="font-mono font-bold text-[10.5px] text-cyan-100 truncate">
                    {cellName}
                  </span>
                  <span
                    data-testid="silicon-walk-surface-pill"
                    className={`px-1.5 py-0.5 rounded-md border font-mono text-[9.5px] font-bold shrink-0 ${surfaceAccent}`}
                  >
                    {hudStatus.surface}
                    {hudStatus.altUm !== '0.00' ? ` +${hudStatus.altUm}µm` : ''}
                  </span>
                  {mobileInfoOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                </button>

                <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="silicon-walk-reset-btn"
                    onClick={resetExplorerPosition}
                    title={lang === 'en' ? 'Reset position (R)' : 'Konumu sıfırla (R)'}
                    className="p-2 rounded-xl bg-slate-950/85 active:bg-slate-800 border border-slate-700 text-slate-200 backdrop-blur-md shadow"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-testid="silicon-walk-exit-btn"
                    onClick={triggerCinematicExit}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-600/95 active:bg-rose-500 border border-rose-400/70 text-white text-[11px] font-bold shadow-lg"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Exit' : 'Çık'}</span>
                  </button>
                </div>
              </div>

              {/* Row 2: Single-Line Horizontally Scrollable Action Ribbon (Cam · Volt · X-Ray · Tour · Flip Pins) */}
              <div
                data-testid="silicon-walk-mobile-toolbar"
                className="pointer-events-auto flex items-center gap-1 overflow-x-auto pb-0.5"
                style={{ scrollbarWidth: 'none' }}
              >
                <div className="flex items-center bg-slate-950/85 rounded-xl p-0.5 border border-cyan-400/30 backdrop-blur-md shrink-0">
                  {(['3rd', 'iso', '1st'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-testid={`silicon-walk-cam-${m}`}
                      onClick={() => applyCameraMode(m)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition ${
                        camMode === m
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="silicon-walk-color-mode-btn"
                  onClick={toggleColorMode}
                  className={`px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold border flex items-center gap-1 shrink-0 whitespace-nowrap backdrop-blur-md ${
                    colorMode === 'voltage'
                      ? 'bg-orange-500/25 border-orange-400/75 text-orange-100'
                      : 'bg-slate-950/85 border-slate-700 text-slate-200'
                  }`}
                >
                  <Zap className={`w-3 h-3 shrink-0 ${colorMode === 'voltage' ? 'text-orange-300' : 'text-cyan-300'}`} />
                  <span>
                    {colorMode === 'voltage'
                      ? lang === 'en' ? 'Volt' : 'Gerilim'
                      : lang === 'en' ? 'Layers' : 'Katman'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="silicon-walk-xray-btn"
                  onClick={cycleXRayMode}
                  className={`px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold border flex items-center gap-1 shrink-0 whitespace-nowrap backdrop-blur-md ${
                    xrayMode !== 'all'
                      ? 'bg-fuchsia-500/30 border-fuchsia-400 text-fuchsia-100'
                      : 'bg-slate-950/85 border-slate-700 text-slate-200'
                  }`}
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  <span>{xrayMode === 'all' ? 'X-Ray' : xrayMode.toUpperCase()}</span>
                </button>

                <button
                  type="button"
                  data-testid="silicon-walk-tour-btn"
                  onClick={cycleLandmarkTour}
                  className="px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold bg-slate-950/85 border border-slate-700 text-cyan-200 shrink-0 whitespace-nowrap backdrop-blur-md"
                >
                  {lang === 'en' ? 'Tour' : 'Tur'}
                </button>

                {tranReplay && (
                  <button
                    type="button"
                    data-testid="silicon-walk-replay-toggle"
                    onClick={() => {
                      setReplayActive((v) => {
                        const next = !v;
                        if (next) setReplayPlaying(true);
                        return next;
                      });
                    }}
                    className={`px-2 py-1.5 rounded-xl text-[11px] font-mono font-semibold border flex items-center gap-1 shrink-0 whitespace-nowrap backdrop-blur-md cursor-pointer ${
                      replayActive
                        ? 'bg-amber-500/20 border-amber-400/75 text-amber-200'
                        : 'bg-slate-950/85 border-slate-700 text-slate-200'
                    }`}
                  >
                    <Activity className={`w-3 h-3 shrink-0 ${replayActive ? 'text-amber-300' : 'text-slate-400'}`} />
                    <span>{lang === 'en' ? 'SPICE' : 'SPICE'}</span>
                  </button>
                )}

                {!replayActive && toggleableInputs.length > 0 && onToggleSimInput &&
                  toggleableInputs.slice(0, 3).map((inp, idx) => {
                    const vddVal = tech.defaultVdd ?? 1.8;
                    const curV = inp.nodeVoltage ?? 0;
                    const isHi = curV >= vddVal * 0.5;
                    return (
                      <button
                        key={inp.id}
                        type="button"
                        data-testid={idx === 0 ? 'silicon-walk-pulse-btn' : `silicon-walk-pulse-${inp.netName}`}
                        onClick={() => flipInputTarget(inp)}
                        className={`px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold border flex items-center gap-1 shrink-0 whitespace-nowrap backdrop-blur-md ${
                          isHi
                            ? 'bg-orange-500/30 border-orange-400 text-orange-100'
                            : 'bg-sky-950/85 border-sky-400/60 text-sky-200'
                        }`}
                      >
                        <Zap className={`w-3 h-3 shrink-0 ${isHi ? 'text-orange-300' : 'text-sky-300'}`} />
                        <span>{inp.netName} {curV.toFixed(1)}V</span>
                      </button>
                    );
                  })}
              </div>

              {/* Optional Expandable Telemetry Drawer (ONLY open when user taps Info pill!) */}
              {mobileInfoOpen && (
                <div
                  data-testid="silicon-walk-mobile-info-card"
                  className="pointer-events-auto w-full max-w-[320px] px-3 py-2 rounded-2xl border border-cyan-400/35 bg-slate-950/92 backdrop-blur-md shadow-2xl space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono font-bold">
                    <span className="text-slate-300">
                      {hudStatus.netName
                        ? `${hudStatus.surface} · ${hudStatus.netName}${
                            replayActive && replayHudSnap.standingNetV !== undefined
                              ? ` (${replayHudSnap.standingNetV.toFixed(2)}V)`
                              : simResult?.nodeVoltages?.[hudStatus.netName] !== undefined
                                ? ` (${simResult.nodeVoltages[hudStatus.netName].toFixed(2)}V)`
                                : ''
                          }`
                        : `${hudStatus.surface} · +${hudStatus.altUm} µm`}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 border border-emerald-500/30">
                        {mosfets.length} MOS
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border ${
                          drcViolations.length === 0
                            ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                            : 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                        }`}
                      >
                        {drcViolations.length === 0 ? '0 DRC ✓' : `${drcViolations.length} DRC`}
                      </span>
                    </div>
                  </div>
                  {colorMode === 'voltage' && (
                    <div data-testid="silicon-walk-voltage-legend" className="space-y-1">
                      <div className="flex items-center justify-between text-[9px] font-mono font-bold">
                        <span className="text-sky-300">0.0V (LOW)</span>
                        <span className="text-amber-300">{((tech.defaultVdd ?? 1.8) * 0.5).toFixed(1)}V</span>
                        <span className="text-orange-400">{(tech.defaultVdd ?? 1.8).toFixed(1)}V (HIGH ⚡)</span>
                      </div>
                      <div
                        className="h-1.5 w-full rounded-full"
                        style={{
                          background:
                            'linear-gradient(90deg, #247ab8 0%, #2eb0c4 32%, #f8c42d 58%, #ff8224 80%, #ff4729 100%)',
                        }}
                      />
                    </div>
                  )}
                  {displayedInspect && (
                    <div className="px-2 py-1 rounded-lg bg-slate-900/90 border border-slate-700/70">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10.5px] font-bold text-white truncate">{displayedInspect.title}</span>
                        <span
                          className="text-[8.5px] font-mono uppercase px-1 py-0.5 rounded bg-slate-950 border shrink-0"
                          style={{ color: displayedInspect.color, borderColor: `${displayedInspect.color}66` }}
                        >
                          {displayedInspect.kind === 'mosfet'
                            ? 'MOSFET'
                            : displayedInspect.kind === 'drc'
                            ? 'DRC'
                            : displayedInspect.layer.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-[9.5px] font-mono text-cyan-200 truncate">
                        {displayedInspect.subtitle}
                      </div>
                    </div>
                  )}
                  <div className="text-[9px] font-mono text-slate-400">
                    {lang === 'en'
                      ? 'Drag sky to orbit · Pinch to zoom · Tap pins to flip'
                      : 'Döndürmek için kaydır · İki parmak yakınlaştır · Pinlere dokun'}
                  </div>
                </div>
              )}

              {/* Compact Mobile 3D SPICE Replay Mini-Bar (sits cleanly under Row 2 — zero overlap with bottom touch controls!) */}
              {replayActive && tranReplay && (
                <div
                  data-testid="silicon-walk-replay-dock"
                  onPointerDown={(e) => e.stopPropagation()}
                  className="pointer-events-auto flex items-center gap-1.5 px-2 py-1 rounded-xl bg-slate-950/90 border border-slate-700/90 backdrop-blur-md text-slate-100"
                >
                  <button
                    type="button"
                    data-testid="silicon-walk-replay-play"
                    onClick={() => {
                      if (!replayPlaying && replayFracRef.current >= 0.995) {
                        replayFracRef.current = 0;
                      }
                      setReplayPlaying((p) => !p);
                    }}
                    aria-label={replayPlaying ? 'Pause' : 'Play'}
                    className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 shrink-0 cursor-pointer"
                  >
                    {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <input
                    type="range"
                    data-testid="silicon-walk-replay-scrubber"
                    aria-label={lang === 'en' ? 'SPICE Replay Time' : 'SPICE Tekrar Zamanı'}
                    min={0}
                    max={1000}
                    value={Math.round(replayHudSnap.frac * 1000)}
                    onChange={(e) => {
                      const f = Number(e.target.value) / 1000;
                      replayFracRef.current = f;
                      setReplayPlaying(false);
                      setReplayHudSnap((prev) => ({
                        ...prev,
                        frac: f,
                        timeNs: tranReplay.summary.tStartNs + f * tranReplay.summary.durationNs,
                      }));
                    }}
                    className="flex-1 min-w-[60px] h-1.5 accent-amber-400 cursor-pointer"
                  />
                  <span
                    data-testid="silicon-walk-replay-time"
                    className="font-mono tabular-nums text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                  >
                    {formatReplayTime(replayHudSnap.timeNs)}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-amber-300 whitespace-nowrap shrink-0">
                    {replayHudSnap.iddUa >= 1000
                      ? `${(replayHudSnap.iddUa / 1000).toFixed(1)}mA`
                      : `${replayHudSnap.iddUa.toFixed(0)}µA`}
                  </span>
                  <button
                    type="button"
                    data-testid="silicon-walk-replay-currents-btn"
                    onClick={() => setReplayShowCurrents((v) => !v)}
                    className={`px-1.5 py-0.5 rounded-md border font-mono text-[11px] font-semibold shrink-0 cursor-pointer ${
                      replayShowCurrents
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    I(t)
                  </button>
                  {tranReplay.summary.spikeFracs.length > 0 && (
                    <button
                      type="button"
                      data-testid="silicon-walk-replay-peak-btn"
                      onClick={() => {
                        const spikes = tranReplay.summary.spikeFracs;
                        const idx = peakSpikeCursorRef.current % spikes.length;
                        peakSpikeCursorRef.current = idx + 1;
                        const targetF = spikes[idx];
                        replayFracRef.current = targetF;
                        setReplayPlaying(false);
                        setReplayHudSnap((prev) => ({
                          ...prev,
                          frac: targetF,
                          timeNs: tranReplay.summary.tStartNs + targetF * tranReplay.summary.durationNs,
                        }));
                      }}
                      title={lang === 'en' ? 'Jump directly to peak switching current' : 'Doğrudan tepe anahtarlama akımına atla'}
                      className="px-1.5 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-amber-500/50 font-mono text-[11px] font-semibold text-amber-300 shrink-0 cursor-pointer"
                    >
                      ⚡
                    </button>
                  )}
                </div>
              )}

              {/* Mobile Non-Blocking Tip when entering 3D Explorer without running SPICE .TRAN yet */}
              {!tranReplay && !noSimHintDismissed && (
                <div
                  data-testid="silicon-walk-nosim-hint"
                  onPointerDown={(e) => e.stopPropagation()}
                  className="pointer-events-auto flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/90 border border-slate-700/90 backdrop-blur-md text-[11px] text-slate-200"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Activity className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">
                      {lang === 'en'
                        ? 'Run SPICE .TRAN for live 3D currents'
                        : 'Canlı 3B akım için .TRAN çalıştırın'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onOpenSpiceSim && (
                      <button
                        type="button"
                        data-testid="silicon-walk-open-sim-btn"
                        onClick={onOpenSpiceSim}
                        className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        {lang === 'en' ? 'Sim' : 'Sim'}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={lang === 'en' ? 'Dismiss tip' : 'İpucunu kapat'}
                      onClick={() => setNoSimHintDismissed(true)}
                      className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* ================= DESKTOP 3-ZONE WIDE HUD (>= 1024px) ================= */}
              {/* Top-Left Sleek Die & Live Standing-Layer Telemetry Card */}
              <div className="absolute top-3.5 left-4 z-10 w-[268px] xl:w-[295px]">
                <div className="px-3 py-2.5 rounded-2xl border border-cyan-400/35 bg-slate-950/78 backdrop-blur-md shadow-2xl space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono font-bold tracking-wider uppercase">
                    <span className="flex items-center gap-1.5 text-cyan-300 whitespace-nowrap">
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      {cellName} · 3D
                    </span>
                    <div className="flex items-center gap-1 text-[9.5px] shrink-0">
                      <span className="px-1.5 py-0.5 rounded bg-slate-800/90 text-emerald-300 border border-emerald-500/30">
                        {mosfets.length} MOS
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border ${
                          drcViolations.length === 0
                            ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                            : 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                        }`}
                      >
                        {drcViolations.length === 0 ? '0 DRC ✓' : `${drcViolations.length} DRC`}
                      </span>
                    </div>
                  </div>

                  {/* Live Standing Surface + Net + Voltage + Altitude Strip */}
                  <div
                    data-testid="silicon-walk-surface-pill"
                    className={`px-2.5 py-1.5 rounded-xl border font-mono text-[10.5px] flex items-center justify-between gap-2 ${surfaceAccent}`}
                  >
                    <span className="font-bold truncate">
                      {hudStatus.surface}
                      {hudStatus.netName ? ` · ${hudStatus.netName}` : ''}
                      {hudStatus.netName && replayActive && replayHudSnap.standingNetV !== undefined
                        ? ` · ${replayHudSnap.standingNetV.toFixed(2)}V`
                        : hudStatus.netName && simResult?.nodeVoltages?.[hudStatus.netName] !== undefined
                          ? ` · ${simResult.nodeVoltages[hudStatus.netName].toFixed(2)}V`
                          : ''}
                    </span>
                    <span className="text-[10px] opacity-80 shrink-0">+{hudStatus.altUm} µm</span>
                  </div>

                  {/* Compact Thermal-Electric Voltage Legend Bar in Live Voltage Mode */}
                  {colorMode === 'voltage' && (
                    <div
                      data-testid="silicon-walk-voltage-legend"
                      className="px-2 py-1 rounded-lg bg-slate-900/80 border border-slate-700/70 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[9px] font-mono font-bold">
                        <span className="text-sky-300">0.0V (LOW)</span>
                        <span className="text-amber-300">{((tech.defaultVdd ?? 1.8) * 0.5).toFixed(1)}V</span>
                        <span className="text-orange-400">{(tech.defaultVdd ?? 1.8).toFixed(1)}V (HIGH ⚡)</span>
                      </div>
                      <div
                        className="h-1.5 w-full rounded-full"
                        style={{
                          background:
                            'linear-gradient(90deg, #247ab8 0%, #2eb0c4 32%, #f8c42d 58%, #ff8224 80%, #ff4729 100%)',
                        }}
                      />
                    </div>
                  )}

                  {/* Compact Pinned / Inspected Device or Port Readout */}
                  {displayedInspect && (
                    <div className="px-2.5 py-1.5 rounded-xl bg-slate-900/75 border border-slate-700/70">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-white truncate">{displayedInspect.title}</span>
                        <span
                          className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-950/80 border shrink-0"
                          style={{ color: displayedInspect.color, borderColor: `${displayedInspect.color}66` }}
                        >
                          {displayedInspect.kind === 'mosfet'
                            ? 'MOSFET'
                            : displayedInspect.kind === 'drc'
                            ? 'DRC'
                            : displayedInspect.layer.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-cyan-200 mt-0.5 truncate">
                        {displayedInspect.subtitle}
                      </div>
                    </div>
                  )}

                  {/* Contextual 1-Click Via Lift Button whenever engineer is right beside a Contact/Via! */}
                  {hudStatus.nearViaLayer && (
                    <button
                      type="button"
                      onClick={triggerViaLift}
                      className="w-full py-1.5 px-2.5 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/70 text-emerald-100 font-mono font-bold text-[10.5px] transition cursor-pointer"
                    >
                      {lang === 'en'
                        ? `▲ Ride Via Lift → ${hudStatus.nearViaLayer} (E)`
                        : `▲ Via Asansörü → ${hudStatus.nearViaLayer} (E)`}
                    </button>
                  )}
                </div>
              </div>

              {/* Top-Center Apple/Nintendo-Clean Pill Toolbar (Camera Modes · X-Ray · Tour · Flip) */}
              <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 px-2 py-1.5 rounded-2xl bg-slate-950/82 border border-cyan-400/35 backdrop-blur-md shadow-2xl">
                {/* Segmented Camera Switcher (V): 3RD / ISO / 1ST */}
                <div className="flex items-center bg-slate-900/90 rounded-xl p-0.5 border border-slate-700/70">
                  <Camera className="w-3.5 h-3.5 text-cyan-400 mx-1.5 shrink-0" />
                  {(['3rd', 'iso', '1st'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-testid={`silicon-walk-cam-${m}`}
                      onClick={() => applyCameraMode(m)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition cursor-pointer ${
                        camMode === m
                          ? 'bg-cyan-500 text-slate-950 shadow'
                          : 'text-slate-300 hover:text-white'
                      }`}
                      title={lang === 'en' ? 'Switch camera mode (V)' : 'Kamera açısını değiştir (V)'}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="silicon-walk-color-mode-btn"
                  onClick={toggleColorMode}
                  className={`px-2.5 py-1.5 rounded-xl text-[10px] font-mono font-bold border transition cursor-pointer flex items-center gap-1 ${
                    colorMode === 'voltage'
                      ? 'bg-orange-500/25 border-orange-400/75 text-orange-100 shadow-[0_0_12px_rgba(255,95,31,0.35)]'
                      : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700 text-slate-200'
                  }`}
                  title={
                    lang === 'en'
                      ? 'Toggle 3D Live Voltage Heatmap vs PDK Layer Colors (H)'
                      : '3B Canlı Gerilim Isı Haritası / PDK Katman Renkleri (H)'
                  }
                >
                  <Zap className={`w-3 h-3 shrink-0 ${colorMode === 'voltage' ? 'text-orange-300' : 'text-cyan-300'}`} />
                  <span>
                    {colorMode === 'voltage'
                      ? lang === 'en'
                        ? 'Volt'
                        : 'Gerilim'
                      : lang === 'en'
                      ? 'Layers'
                      : 'Katman'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="silicon-walk-xray-btn"
                  onClick={cycleXRayMode}
                  className={`px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold border transition cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    xrayMode !== 'all'
                      ? 'bg-fuchsia-500/30 border-fuchsia-400 text-fuchsia-100'
                      : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700 text-slate-200'
                  }`}
                  title={lang === 'en' ? 'X-Ray Stack Slicer: ALL / FEOL / BEOL (X)' : 'X-Ray Katman Kesiti (X)'}
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  <span>{xrayMode === 'all' ? 'X-Ray' : xrayMode.toUpperCase()}</span>
                </button>

                <button
                  type="button"
                  data-testid="silicon-walk-tour-btn"
                  onClick={cycleLandmarkTour}
                  className="px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-cyan-200 transition cursor-pointer whitespace-nowrap shrink-0"
                  title={lang === 'en' ? 'Look toward next MOSFET / Port landmark (Q)' : 'Sonraki Transistör / Porta dön (Q)'}
                >
                  {lang === 'en' ? 'Tour (Q)' : 'Tur (Q)'}
                </button>

                {tranReplay && (
                  <button
                    type="button"
                    data-testid="silicon-walk-replay-toggle"
                    onClick={() => {
                      setReplayActive((v) => {
                        const next = !v;
                        if (next) setReplayPlaying(true);
                        return next;
                      });
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-semibold border transition cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      replayActive
                        ? 'bg-amber-500/20 border-amber-400/75 text-amber-200'
                        : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700 text-slate-200'
                    }`}
                    title={
                      lang === 'en'
                        ? 'Toggle Live 3D SPICE Transient Replay (Voltages + 3D Current Streams) [P]'
                        : 'Canlı 3B SPICE Geçici Rejim Tekrarını Aç/Kapat (Gerilim + 3B Akım Akışları) [P]'
                    }
                  >
                    <Activity className={`w-3.5 h-3.5 shrink-0 ${replayActive ? 'text-amber-300' : 'text-slate-400'}`} />
                    <span>{lang === 'en' ? 'SPICE Live' : 'Canlı SPICE'}</span>
                  </button>
                )}

                {!replayActive && toggleableInputs.length > 0 && onToggleSimInput && (
                  <div className="flex items-center gap-1 shrink-0">
                    {toggleableInputs.slice(0, tranReplay ? 2 : 3).map((inp, idx) => {
                      const vddVal = tech.defaultVdd ?? 1.8;
                      const curV = inp.nodeVoltage ?? 0;
                      const isHi = curV >= vddVal * 0.5;
                      return (
                        <button
                          key={inp.id}
                          type="button"
                          data-testid={idx === 0 ? 'silicon-walk-pulse-btn' : `silicon-walk-pulse-${inp.netName}`}
                          onClick={() => flipInputTarget(inp)}
                          className={`px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold border transition cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                            isHi
                              ? 'bg-orange-500/30 hover:bg-orange-500/45 border-orange-400 text-orange-100'
                              : 'bg-sky-950/85 hover:bg-sky-900/80 border-sky-400/60 text-sky-200'
                          }`}
                          title={
                            lang === 'en'
                              ? `Flip ${inp.netName} (${curV.toFixed(1)}V → ${(isHi ? 0 : vddVal).toFixed(1)}V) [E]`
                              : `${inp.netName} Değiştir (${curV.toFixed(1)}V → ${(isHi ? 0 : vddVal).toFixed(1)}V) [E]`
                          }
                        >
                          <Zap className={`w-3 h-3 shrink-0 ${isHi ? 'text-orange-300' : 'text-sky-300'}`} />
                          <span>
                            {inp.netName} {curV.toFixed(1)}V
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Top-Right Reset & Exit */}
              <div className="absolute top-3.5 right-4 z-10 flex items-center gap-2">
                <button
                  type="button"
                  data-testid="silicon-walk-reset-btn"
                  onClick={resetExplorerPosition}
                  title={lang === 'en' ? 'Reset position (R)' : 'Konumu sıfırla (R)'}
                  className="p-2 rounded-xl bg-slate-950/85 hover:bg-slate-800 border border-slate-700 text-slate-200 transition cursor-pointer backdrop-blur-md"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="silicon-walk-exit-btn"
                  onClick={triggerCinematicExit}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 border border-rose-400/70 text-white text-xs font-bold shadow-lg transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Exit 3D' : '2B’ye Dön'}</span>
                </button>
              </div>
            </>
          )}

          {/* Floating Toast Feedback (cleanly below top bar on both mobile & desktop!) */}
          {missionToast && (
            <div
              className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 max-w-[92vw] px-3.5 py-1.5 rounded-xl bg-slate-950/92 border border-cyan-400/65 text-cyan-100 text-[11px] sm:text-xs font-bold shadow-[0_0_24px_rgba(0,240,255,0.3)] flex items-center gap-1.5 ${
                isCompactHud ? (replayActive && tranReplay ? 'top-[134px]' : 'top-[94px]') : 'top-16'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span className="truncate">{missionToast}</span>
            </div>
          )}

          {/* ================= FLOATING MULTI-TOUCH GAMEPAD (MOBILE / TABLET) ================= */}
          {showTouchControls && (
            <div
              data-testid="silicon-walk-touch-controls"
              className="pointer-events-none absolute bottom-0 inset-x-0 z-20 flex items-end justify-between"
              style={{
                paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
                paddingLeft: 'max(14px, env(safe-area-inset-left))',
                paddingRight: 'max(14px, env(safe-area-inset-right))',
              }}
            >
              {/* Bottom-Left 360° Analog Virtual Thumbstick */}
              <div className="pointer-events-auto flex flex-col items-center gap-1">
                <div
                  data-testid="silicon-walk-joystick"
                  onPointerDown={handleJoystickDown}
                  onPointerMove={handleJoystickMove}
                  onPointerUp={handleJoystickUp}
                  onPointerCancel={handleJoystickUp}
                  onLostPointerCapture={resetJoystick}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`relative rounded-full border border-cyan-400/45 bg-slate-950/62 backdrop-blur-md shadow-[0_0_26px_rgba(0,220,255,0.18)] flex items-center justify-center touch-none select-none ${
                    isShortLandscape ? 'w-[88px] h-[88px]' : 'w-[108px] h-[108px]'
                  }`}
                >
                  {/* Subtle inner deadzone ring + cardinal cues */}
                  <div className="pointer-events-none absolute inset-3 rounded-full border border-cyan-400/20" />
                  <span className="pointer-events-none absolute top-1.5 text-[8px] font-mono font-bold text-cyan-300/60">▲</span>
                  <span className="pointer-events-none absolute bottom-1.5 text-[8px] font-mono font-bold text-cyan-300/60">▼</span>
                  <span className="pointer-events-none absolute left-2 text-[8px] font-mono font-bold text-cyan-300/60">◀</span>
                  <span className="pointer-events-none absolute right-2 text-[8px] font-mono font-bold text-cyan-300/60">▶</span>
                  {/* Draggable Glowing Thumb Puck */}
                  <div
                    ref={joyKnobRef}
                    className={`pointer-events-none rounded-full bg-gradient-to-br from-cyan-300 to-sky-500 border-2 border-white/85 shadow-[0_0_16px_rgba(56,189,248,0.75)] flex items-center justify-center ${
                      isShortLandscape ? 'w-9 h-9' : 'w-11 h-11'
                    }`}
                  >
                    <Navigation className="w-4 h-4 text-slate-950" />
                  </div>
                </div>
                {!isShortLandscape && (
                  <span className="text-[9px] font-mono font-bold tracking-wider uppercase text-cyan-200/80 bg-slate-950/70 px-2 py-0.5 rounded-full border border-cyan-400/25">
                    {lang === 'en' ? 'Move · Drag Sky to Look' : 'Yürü · Kaydırıp Bak'}
                  </span>
                )}
              </div>

              {/* Bottom-Center Contextual Via Lift Prompt on Mobile */}
              {hudStatus.nearViaLayer && (
                <button
                  type="button"
                  data-testid="silicon-walk-touch-vialift"
                  onClick={triggerViaLift}
                  className="pointer-events-auto mb-2 px-3 py-2 rounded-2xl bg-emerald-500/35 active:bg-emerald-500/55 border border-emerald-400 text-emerald-100 font-mono font-bold text-[11px] shadow-xl backdrop-blur-md"
                >
                  ▲ {lang === 'en' ? `Via → ${hudStatus.nearViaLayer}` : `Via → ${hudStatus.nearViaLayer}`}
                </button>
              )}

              {/* Bottom-Right Ergonomic Action Cluster (Grapple · Flip/Down · Big Jetpack Hold) */}
              <div className="pointer-events-auto flex items-end gap-2">
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    data-testid="silicon-walk-touch-grapple"
                    onClick={fireGrappleHook}
                    className={`rounded-2xl bg-emerald-950/80 active:bg-emerald-700/80 border border-emerald-400/65 text-emerald-100 font-mono font-bold shadow-lg backdrop-blur-md flex items-center justify-center gap-1 touch-none ${
                      isShortLandscape ? 'px-2.5 py-2 text-[10px]' : 'px-3 py-2.5 text-[10.5px]'
                    }`}
                  >
                    <span>🪝</span>
                    <span>{lang === 'en' ? 'Hook' : 'Kanca'}</span>
                  </button>

                  {isAirborneHud ? (
                    <button
                      type="button"
                      data-testid="silicon-walk-touch-descend"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                        touchHoldRef.current.descend = true;
                        setTouchDescActive(true);
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        touchHoldRef.current.descend = false;
                        setTouchDescActive(false);
                      }}
                      onPointerCancel={() => {
                        touchHoldRef.current.descend = false;
                        setTouchDescActive(false);
                      }}
                      onLostPointerCapture={() => {
                        touchHoldRef.current.descend = false;
                        setTouchDescActive(false);
                      }}
                      onContextMenu={(e) => e.preventDefault()}
                      className={`rounded-2xl border font-mono font-bold shadow-lg backdrop-blur-md flex items-center justify-center gap-1 touch-none ${
                        touchDescActive
                          ? 'bg-sky-500 border-sky-200 text-slate-950 scale-95'
                          : 'bg-slate-950/80 border-sky-400/60 text-sky-200'
                      } ${isShortLandscape ? 'px-2.5 py-2 text-[10px]' : 'px-3 py-2.5 text-[10.5px]'}`}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                      <span>{lang === 'en' ? 'Down' : 'İn'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="silicon-walk-touch-action"
                      onClick={() => {
                        if (hudStatus.nearViaLayer) triggerViaLift();
                        else triggerSignalFlip();
                      }}
                      className={`rounded-2xl bg-orange-950/80 active:bg-orange-600/70 border border-orange-400/65 text-orange-100 font-mono font-bold shadow-lg backdrop-blur-md flex items-center justify-center gap-1 touch-none ${
                        isShortLandscape ? 'px-2.5 py-2 text-[10px]' : 'px-3 py-2.5 text-[10.5px]'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5 text-orange-300" />
                      <span>{lang === 'en' ? 'Flip' : 'Çevir'}</span>
                    </button>
                  )}
                </div>

                {/* Primary Hero Hold Button: Tap = Jump · Hold = Twin Ion Jetpack! */}
                <button
                  type="button"
                  data-testid="silicon-walk-touch-jetpack"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                    touchHoldRef.current.jetpack = true;
                    setTouchJetActive(true);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    touchHoldRef.current.jetpack = false;
                    setTouchJetActive(false);
                  }}
                  onPointerCancel={() => {
                    touchHoldRef.current.jetpack = false;
                    setTouchJetActive(false);
                  }}
                  onLostPointerCapture={() => {
                    touchHoldRef.current.jetpack = false;
                    setTouchJetActive(false);
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`rounded-full border-2 font-mono font-bold shadow-[0_0_24px_rgba(245,158,11,0.35)] backdrop-blur-md flex flex-col items-center justify-center leading-none transition-transform touch-none select-none ${
                    touchJetActive
                      ? 'bg-amber-400 border-white text-slate-950 scale-95 shadow-[0_0_32px_rgba(251,191,36,0.8)]'
                      : 'bg-gradient-to-b from-amber-500/85 to-orange-600/90 border-amber-300/85 text-white'
                  } ${isShortLandscape ? 'w-[60px] h-[60px]' : 'w-[72px] h-[72px]'}`}
                >
                  {touchJetActive ? (
                    <Flame className="w-6 h-6" />
                  ) : (
                    <ArrowUp className="w-6 h-6" />
                  )}
                  <span className="text-[9px] mt-0.5 uppercase tracking-wide">
                    {lang === 'en' ? 'Jet' : 'Uç'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Desktop Live 3D SPICE Replay Transport Dock (cleanly above keyboard hint bar) */}
          {!showTouchControls && replayActive && tranReplay && (
            <div
              data-testid="silicon-walk-replay-dock"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-12 left-1/2 -translate-x-1/2 z-20 w-[min(680px,calc(100%-32px))] rounded-xl bg-slate-950/92 border border-slate-700/90 backdrop-blur-md px-3 py-2 text-slate-100 shadow-2xl space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    data-testid="silicon-walk-replay-play"
                    onClick={() => {
                      if (!replayPlaying && replayFracRef.current >= 0.995) {
                        replayFracRef.current = 0;
                      }
                      setReplayPlaying((p) => !p);
                    }}
                    className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 text-[11px] font-mono font-semibold flex items-center gap-1 cursor-pointer transition"
                    title={lang === 'en' ? 'Play / Pause 3D SPICE Replay (P)' : '3B SPICE Tekrarını Oynat / Duraklat (P)'}
                  >
                    {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{replayPlaying ? (lang === 'en' ? 'Pause' : 'Duraklat') : (lang === 'en' ? 'Play' : 'Oynat')}</span>
                  </button>

                  <span
                    data-testid="silicon-walk-replay-time"
                    className="font-mono tabular-nums text-[11px] font-semibold text-white whitespace-nowrap"
                  >
                    {formatReplayTime(replayHudSnap.timeNs)}{' '}
                    <span className="text-slate-400 font-normal">
                      / {formatReplayTime(tranReplay.summary.tStartNs + tranReplay.summary.durationNs)}
                    </span>
                  </span>

                  <span className="font-mono tabular-nums text-[11px] text-amber-300 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 whitespace-nowrap">
                    I<sub>DD</sub>=
                    {replayHudSnap.iddUa >= 1000
                      ? `${(replayHudSnap.iddUa / 1000).toFixed(2)} mA`
                      : `${replayHudSnap.iddUa.toFixed(1)} µA`}
                  </span>

                  <span className="hidden xl:inline font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                    {replayHudSnap.activeMosCount} ON
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {replayHudSnap.cycleLabel && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[11px] text-emerald-300 max-w-[200px] truncate">
                      <Terminal className="w-3 h-3 shrink-0 text-slate-400" />
                      <span className="truncate">
                        {replayHudSnap.cycleLabel}
                        {replayHudSnap.busSummary ? ` · ${replayHudSnap.busSummary}` : ''}
                      </span>
                    </span>
                  )}

                  <button
                    type="button"
                    data-testid="silicon-walk-replay-speed-btn"
                    onClick={() => {
                      const speeds: Array<0.15 | 0.5 | 1 | 2> = [0.15, 0.5, 1, 2];
                      const idx = speeds.indexOf(replaySpeed);
                      setReplaySpeed(speeds[(idx + 1) % speeds.length]);
                    }}
                    className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono tabular-nums text-[11px] text-slate-200 cursor-pointer"
                    title={lang === 'en' ? 'Cycle playback speed' : 'Oynatma hızını değiştir'}
                  >
                    {replaySpeed}×
                  </button>

                  <button
                    type="button"
                    onClick={() => setReplayLoop((v) => !v)}
                    className={`p-1 rounded-md border cursor-pointer transition ${
                      replayLoop
                        ? 'bg-slate-800 border-slate-600 text-slate-100'
                        : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                    }`}
                    title={lang === 'en' ? 'Toggle loop' : 'Döngüyü aç/kapat'}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    data-testid="silicon-walk-replay-currents-btn"
                    onClick={() => setReplayShowCurrents((v) => !v)}
                    className={`px-2 py-1 rounded-md border font-mono text-[11px] font-semibold cursor-pointer transition ${
                      replayShowCurrents
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                    title={lang === 'en' ? 'Toggle 3D current carrier streams' : '3B akım parçacık akışlarını aç/kapat'}
                  >
                    I(t)
                  </button>

                  {replayShowCurrents && (
                    <button
                      type="button"
                      data-testid="silicon-walk-replay-flowdir-btn"
                      onClick={() => setReplayElectronFlow((v) => !v)}
                      className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer transition"
                      title={
                        replayElectronFlow
                          ? lang === 'en'
                            ? 'Electron flow (e⁻) — click for Conventional I⁺'
                            : 'Elektron akışı (e⁻) — Geleneksel I⁺ için tıkla'
                          : lang === 'en'
                            ? 'Conventional current (I⁺) — click for Electron flow e⁻'
                            : 'Geleneksel akım (I⁺) — Elektron e⁻ için tıkla'
                      }
                    >
                      <ArrowRightLeft className="w-3 h-3 text-slate-400" />
                      <span>{replayElectronFlow ? 'e⁻' : 'I⁺'}</span>
                    </button>
                  )}

                  {tranReplay.summary.spikeFracs.length > 0 && (
                    <button
                      type="button"
                      data-testid="silicon-walk-replay-peak-btn"
                      onClick={() => {
                        const spikes = tranReplay.summary.spikeFracs;
                        const idx = peakSpikeCursorRef.current % spikes.length;
                        peakSpikeCursorRef.current = idx + 1;
                        const targetF = spikes[idx];
                        replayFracRef.current = targetF;
                        setReplayPlaying(false);
                        setReplayHudSnap((prev) => ({
                          ...prev,
                          frac: targetF,
                          timeNs: tranReplay.summary.tStartNs + targetF * tranReplay.summary.durationNs,
                        }));
                      }}
                      className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-amber-500/50 font-mono text-[11px] font-semibold text-amber-300 flex items-center gap-1 cursor-pointer transition"
                      title={
                        lang === 'en'
                          ? 'Jump straight to peak switching current spike to inspect live 3D current capsules'
                          : 'Canlı 3B akım kapsüllerini incelemek için doğrudan tepe akım anına atla'
                      }
                    >
                      <Zap className="w-3 h-3 text-amber-300 shrink-0" />
                      <span>{lang === 'en' ? 'Peak I' : 'Tepe I'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Time Scrubber with I_DD(t) activity sparkline & peak spike ticks */}
              <div className="relative h-5 flex items-center">
                {tranReplay.summary.iddSparkline.length > 1 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0.5 h-3.5 flex items-end gap-[1px] opacity-45"
                  >
                    {tranReplay.summary.iddSparkline.map((v, i) => (
                      <div
                        key={i}
                        className="flex-1 bg-amber-400/80 rounded-t-[1px]"
                        style={{ height: `${Math.max(10, Math.round(v * 100))}%` }}
                      />
                    ))}
                  </div>
                )}
                {tranReplay.summary.spikeFracs.map((sf, idx) => (
                  <button
                    key={`spk-${idx}`}
                    type="button"
                    onClick={() => {
                      replayFracRef.current = sf;
                      setReplayPlaying(false);
                      setReplayHudSnap((prev) => ({
                        ...prev,
                        frac: sf,
                        timeNs: tranReplay.summary.tStartNs + sf * tranReplay.summary.durationNs,
                      }));
                    }}
                    title={lang === 'en' ? 'Jump to switching current peak' : 'Anahtarlama akım tepesine atla'}
                    className="absolute top-0 -translate-x-1/2 z-20 w-2 h-2 rounded-full bg-rose-400 border border-slate-950 cursor-pointer"
                    style={{ left: `${(sf * 100).toFixed(2)}%` }}
                  />
                ))}
                <input
                  type="range"
                  data-testid="silicon-walk-replay-scrubber"
                  aria-label={lang === 'en' ? 'SPICE Replay Time Scrubber' : 'SPICE Tekrar Zaman Çubuğu'}
                  min={0}
                  max={1000}
                  value={Math.round(replayHudSnap.frac * 1000)}
                  onChange={(e) => {
                    const f = Number(e.target.value) / 1000;
                    replayFracRef.current = f;
                    setReplayPlaying(false);
                    setReplayHudSnap((prev) => ({
                      ...prev,
                      frac: f,
                      timeNs: tranReplay.summary.tStartNs + f * tranReplay.summary.durationNs,
                    }));
                  }}
                  className="relative z-10 w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </div>
            </div>
          )}

          {/* Desktop Non-Blocking Tip when entering 3D Explorer before running SPICE .TRAN */}
          {!showTouchControls && !tranReplay && !noSimHintDismissed && (
            <div
              data-testid="silicon-walk-nosim-hint"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-12 left-1/2 -translate-x-1/2 z-20 max-w-[min(640px,calc(100%-32px))] px-3.5 py-2 rounded-xl bg-slate-950/90 border border-slate-700/90 backdrop-blur-md text-xs text-slate-200 shadow-2xl flex items-center gap-3"
            >
              <Activity className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="leading-snug">
                {lang === 'en'
                  ? 'Run SPICE .TRAN (Sim tab) to see live changing 3D voltages and flowing current streams inside this chip.'
                  : 'Bu çipin içinde canlı değişen 3B gerilimleri ve akan akımları görmek için Sim sekmesinde SPICE .TRAN çalıştırın.'}
              </span>
              {onOpenSpiceSim && (
                <button
                  type="button"
                  data-testid="silicon-walk-open-sim-btn"
                  onClick={onOpenSpiceSim}
                  className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer transition"
                >
                  {lang === 'en' ? 'Open Sim (.TRAN)' : 'Sim (.TRAN) Aç'}
                </button>
              )}
              <button
                type="button"
                aria-label={lang === 'en' ? 'Dismiss tip' : 'İpucunu kapat'}
                onClick={() => setNoSimHintDismissed(true)}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Bottom-Center Desktop Keyboard Hint Pill (strictly desktop >= 1024px without touch controls!) */}
          {!showTouchControls && (
            <div className="pointer-events-none absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 px-4 py-1.5 rounded-full bg-slate-950/76 border border-cyan-400/25 backdrop-blur-md text-[10.5px] font-mono text-slate-300 whitespace-nowrap shadow-xl flex items-center gap-2.5">
              <span><b className="text-cyan-300">WASD</b> {lang === 'en' ? 'Move' : 'Yürü'}</span>
              <span className="opacity-35">·</span>
              <span><b className="text-amber-300">Space</b> {lang === 'en' ? 'Jump / Hold Jetpack' : 'Zıpla / Basılı Jetpack'}</span>
              <span className="opacity-35">·</span>
              <span><b className="text-emerald-300">F / R-Click</b> {lang === 'en' ? 'Grapple' : 'Kanca'}</span>
              <span className="opacity-35">·</span>
              <span><b className="text-emerald-300">E</b> {lang === 'en' ? 'Via Lift / Flip' : 'Via Asansörü / Sinyal'}</span>
              <span className="opacity-35">·</span>
              <span><b className="text-cyan-300">Drag</b> {lang === 'en' ? 'Orbit' : 'Döndür'}</span>
              <span className="opacity-35">·</span>
              <span><b className="text-cyan-300">V</b> {lang === 'en' ? '3RD/ISO/1ST' : 'Kamera'}</span>
              <span className="opacity-35">·</span>
              <span><b className="text-orange-300">H</b> {lang === 'en' ? 'Volt/Layers' : 'Gerilim/Katman'}</span>
              {tranReplay && (
                <>
                  <span className="opacity-35">·</span>
                  <span><b className="text-amber-300">P</b> {lang === 'en' ? 'SPICE Play' : 'SPICE Oynat'}</span>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const _SiliconWalkIcons = { Crosshair, Zap };
