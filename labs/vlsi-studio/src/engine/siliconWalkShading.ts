/**
 * ============================================================================
 * VLSI Studio — 3D Silicon Walk High-Contrast Voltage & Layer Shading Engine
 * ============================================================================
 *
 * Dual-channel perceptual shading tuned for a charming, vibrant 3D silicon
 * diorama with unmistakable live voltage contrast AND instant layer identity:
 *   1. CHARMING 0V PALETTE: Crisp cool satin-pastel versions of each PDK layer
 *      (never gloomy black, always readable & lively, calm em ~ 0.14-0.18).
 *   2. RADIANT VDD PALETTE: Blazing warm-incandescent energized hues with strong
 *      emissive glow (em ~ 0.92-1.00) + pulsing golden electric rim + live sparks.
 *   3. SAFE SPAWN & ANTI-STUCK GEOMETRY: Computes collision-free south plaza
 *      spawn coordinates for chips of ANY size (from 2T Inverter to 150λ+ arrays).
 */

import { ExtractedNet, LayerId, LayoutBox } from '../types/vlsi';
import { ResolvedPhysicalLayer } from './pdkStackResolver';

export type SiliconWalkColorMode = 'voltage' | 'layer';

export type Rgb01 = [number, number, number];

export interface ShadedConductorResult {
  color: Rgb01;
  emissive: number;
  vNorm: number | null;
}

export interface SimpleAabb2D {
  x1: number;
  x2: number;
  z1: number;
  z2: number;
  y1: number;
  y2: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: Rgb01, b: Rgb01, t: number): Rgb01 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * Relative perceptual luminance (Rec. 709) in [0, 1] for automated contrast verification.
 */
export function rgbLuminance(c: Rgb01): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/**
 * Euclidean RGB color distance in [0, sqrt(3)] for automated contrast verification.
 */
export function rgbDistance(a: Rgb01, b: Rgb01): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Continuous thermal-electric voltage ramp (used for beacons, legend & generic fallback):
 *   0.00 (0V / GND / LOW)  -> Crisp Cool Sapphire-Sky [0.16, 0.48, 0.76]
 *   0.28 (Low-Mid)         -> Bright Aqua-Teal        [0.18, 0.68, 0.78]
 *   0.52 (Mid / Analog OP) -> Radiant Amber-Gold      [0.98, 0.78, 0.18]
 *   0.78 (High-Mid)        -> Vivid Electric Orange   [1.00, 0.50, 0.14]
 *   1.00 (VDD / HIGH)      -> Radiant Solar Flame     [1.00, 0.28, 0.16]
 */
export function voltageNormToThermalRgb(vNormRaw: number): Rgb01 {
  const t = clamp01(vNormRaw);
  const stops: Array<{ p: number; c: Rgb01 }> = [
    { p: 0.0, c: [0.16, 0.48, 0.76] },
    { p: 0.28, c: [0.18, 0.68, 0.78] },
    { p: 0.52, c: [0.98, 0.78, 0.18] },
    { p: 0.78, c: [1.00, 0.50, 0.14] },
    { p: 1.0, c: [1.00, 0.28, 0.16] },
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (t <= s1.p) {
      const local = (t - s0.p) / Math.max(1e-6, s1.p - s0.p);
      return lerpRgb(s0.c, s1.c, local);
    }
  }
  return stops[stops.length - 1].c;
}

/**
 * Per-layer charming Cool-Satin (0V) vs Radiant Warm-Incandescent (VDD) endpoints!
 * Keeps the joyful vibrant Astro-Bot diorama look (no gloomy dark blocks!) while
 * ensuring unmistakable 0V <-> VDD shift AND clear layer-to-layer separation.
 */
function getLayerVoltageEndpoints(
  layer: LayerId | undefined,
  baseColor: Rgb01,
  isViaOrContact: boolean
): { cold: Rgb01; mid: Rgb01; hot: Rgb01 } {
  if (isViaOrContact || layer === 'contact' || layer?.startsWith('via')) {
    return {
      cold: [0.44, 0.54, 0.70],   // Crisp cool silver-steel (0V plug)
      mid: [0.80, 0.82, 0.68],    // Warm champagne silver
      hot: [1.00, 0.96, 0.76],    // Radiant white-gold tungsten spark plug!
    };
  }
  if (layer === 'poly' || layer === 'res_high' || layer === 'res_xhigh') {
    return {
      cold: [0.56, 0.20, 0.38],   // Charming cool berry-plum (0V gate)
      mid: [0.88, 0.34, 0.28],    // Warm ruby
      hot: [1.00, 0.18, 0.24],    // Radiant flame ruby-crimson gate!
    };
  }
  if (layer === 'ndiff' || layer === 'ntap') {
    return {
      cold: [0.14, 0.54, 0.44],   // Charming cool mint-emerald (0V N+ diffusion)
      mid: [0.40, 0.78, 0.36],    // Vibrant emerald-lime
      hot: [0.76, 0.98, 0.22],    // Radiant electric lime-gold!
    };
  }
  if (layer === 'pdiff' || layer === 'ptap') {
    return {
      cold: [0.56, 0.38, 0.22],   // Charming cool copper-bronze (0V P+ diffusion)
      mid: [0.88, 0.52, 0.16],    // Warm amber-copper
      hot: [1.00, 0.50, 0.08],    // Radiant molten tangerine orange!
    };
  }
  if (layer === 'metal1') {
    return {
      cold: [0.14, 0.48, 0.72],   // Charming cool sky-cyan metal (0V M1)
      mid: [0.42, 0.78, 0.56],    // Aqua-gold transition
      hot: [1.00, 0.82, 0.16],    // Radiant solar gold M1!
    };
  }
  if (layer === 'metal2') {
    return {
      cold: [0.42, 0.28, 0.72],   // Charming cool lavender-violet (0V M2)
      mid: [0.80, 0.38, 0.74],    // Vivid orchid
      hot: [1.00, 0.28, 0.64],    // Radiant neon pink-magenta M2!
    };
  }
  if (layer === 'metal3' || layer === 'mim_cap') {
    return {
      cold: [0.20, 0.40, 0.78],   // Charming cool cerulean (0V M3)
      mid: [0.58, 0.68, 0.82],    // Bright sky-gold
      hot: [1.00, 0.76, 0.40],    // Radiant warm peach-gold M3!
    };
  }
  if (layer?.startsWith('metal')) {
    return {
      cold: [
        clamp01(baseColor[0] * 0.55 + 0.08),
        clamp01(baseColor[1] * 0.55 + 0.12),
        clamp01(baseColor[2] * 0.55 + 0.20),
      ],
      mid: [
        clamp01(baseColor[0] * 0.78 + 0.18),
        clamp01(baseColor[1] * 0.78 + 0.16),
        clamp01(baseColor[2] * 0.55 + 0.10),
      ],
      hot: [
        clamp01(0.84 + baseColor[0] * 0.16),
        clamp01(0.50 + baseColor[1] * 0.36),
        clamp01(0.16 + baseColor[2] * 0.24),
      ],
    };
  }
  return {
    cold: [0.16, 0.48, 0.76],
    mid: [0.98, 0.78, 0.18],
    hot: [1.00, 0.28, 0.16],
  };
}

/**
 * Converts a normalized voltage [0..1] to a crisp hex color for 3D Port Beacons & HUD pills.
 */
export function voltageNormToHex(vNormRaw: number): string {
  const t = clamp01(vNormRaw);
  if (t <= 0.15) return '#38bdf8'; // Crisp cool sky-blue for 0V / LOW
  if (t >= 0.85) return '#ff6a24'; // Radiant solar orange-red for VDD / HIGH
  const [r, g, b] = voltageNormToThermalRgb(t);
  const toHex = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Computes the exact 3D vertex color & emissive intensity for a silicon/metal box
 * based on its calibrated PDK layer tone, resolved electrical net voltage, and
 * active color mode ('voltage' vs 'layer').
 */
export function computeConductorShading(params: {
  layer?: LayerId;
  baseColor: Rgb01;
  baseEmissive: number;
  isConductive: boolean;
  isViaOrContact: boolean;
  isSubstrateOrWell: boolean;
  nodeVoltage: number | undefined;
  vddVoltage: number;
  colorMode: SiliconWalkColorMode;
}): ShadedConductorResult {
  const {
    layer,
    baseColor,
    baseEmissive,
    isConductive,
    isViaOrContact,
    isSubstrateOrWell,
    nodeVoltage,
    vddVoltage,
    colorMode,
  } = params;

  const safeVdd = Math.max(0.2, vddVoltage);

  // Wells / oxide keep a charming soft recessed teal-emerald glow (visible & pretty, never overpowering)
  if (isSubstrateOrWell || !isConductive) {
    if (colorMode === 'voltage') {
      return {
        color: [baseColor[0] * 0.65, baseColor[1] * 0.68, baseColor[2] * 0.72],
        emissive: Math.min(0.10, Math.max(0.06, baseEmissive * 0.7)),
        vNorm: null,
      };
    }
    return {
      color: [baseColor[0] * 0.88, baseColor[1] * 0.88, baseColor[2] * 0.88],
      emissive: Math.min(0.12, Math.max(0.08, baseEmissive * 0.85)),
      vNorm: null,
    };
  }

  // Conductive box without a known simulated voltage -> vibrant satin PDK layer tone
  if (nodeVoltage === undefined || !Number.isFinite(nodeVoltage)) {
    return {
      color: baseColor,
      emissive: Math.min(0.20, Math.max(0.14, baseEmissive)),
      vNorm: null,
    };
  }

  const vNorm = clamp01(nodeVoltage / safeVdd);

  if (colorMode === 'voltage') {
    const { cold, mid, hot } = getLayerVoltageEndpoints(layer, baseColor, isViaOrContact);
    const col: Rgb01 =
      vNorm <= 0.5
        ? lerpRgb(cold, mid, vNorm * 2.0)
        : lerpRgb(mid, hot, (vNorm - 0.5) * 2.0);
    // Charming calm satin at 0V (em=0.14-0.18) -> radiant blazing live glow at VDD (em=0.94-1.00)!
    const baseEm = isViaOrContact ? 0.18 : 0.14;
    const emissive = baseEm + Math.pow(vNorm, 1.35) * (isViaOrContact ? 0.82 : 0.80);
    return { color: col, emissive, vNorm };
  }

  // 'layer' mode: charming satin PDK colors at 0V (54%, em=0.14) -> blazing luminous at VDD (100%+, em=0.92)!
  const dimFactor = 0.54 + 0.50 * Math.pow(vNorm, 0.9);
  const hotLift = Math.pow(vNorm, 2.0);
  const col: Rgb01 = [
    clamp01(baseColor[0] * dimFactor + hotLift * 0.24),
    clamp01(baseColor[1] * dimFactor + hotLift * 0.18),
    clamp01(baseColor[2] * dimFactor + hotLift * 0.08),
  ];
  const emissive = 0.14 + Math.pow(vNorm, 1.4) * (isViaOrContact ? 0.82 : 0.78);
  return { color: col, emissive, vNorm };
}

/**
 * Computes a guaranteed collision-free south wafer plaza spawn coordinate for chips of ANY size.
 * Never clamps inside large chips and steps further south if any collider overlaps the spawn footprint.
 */
export function computeSafePlazaSpawn(
  chipBounds: { cy: number; minY: number },
  colliders: SimpleAabb2D[],
  playerRadius = 0.38,
  eyeHeight = 1.62
): { x: number; y: number; z: number } {
  const chipSouthZ = chipBounds.cy - chipBounds.minY;
  let z = Math.max(chipSouthZ + 6.0, 12.0);
  const x = 0;
  const pad = playerRadius + 0.9;

  for (let guard = 0; guard < 32; guard++) {
    let blocked = false;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (b.y2 <= 0.1 || b.y1 >= eyeHeight + 0.4) continue;
      if (x + pad > b.x1 && x - pad < b.x2 && z + pad > b.z1 && z - pad < b.z2) {
        z = Math.max(z + 2.0, b.z2 + pad + 1.0);
        blocked = true;
        break;
      }
    }
    if (!blocked) break;
  }

  return { x, y: eyeHeight, z };
}

interface IndexedNetTile {
  layer: LayerId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  netName: string;
}

export interface NetTileSpatialIndex {
  cellSize: number;
  byLayer: Map<LayerId, Map<string, IndexedNetTile[]>>;
  allBuckets: Map<string, IndexedNetTile[]>;
}

/**
 * Builds an O(T) spatial hash over all extracted net tiles so resolving 3D box net ownership
 * runs in O(1) amortized time even on 1,000+ MOSFET / 10,000+ box RISC-V layouts.
 */
export function createNetTileSpatialIndex(
  nets: ExtractedNet[],
  cellSize = 16
): NetTileSpatialIndex {
  const byLayer = new Map<LayerId, Map<string, IndexedNetTile[]>>();
  const allBuckets = new Map<string, IndexedNetTile[]>();

  for (let ni = 0; ni < nets.length; ni++) {
    const net = nets[ni];
    const netName = net.name;
    for (let ti = 0; ti < net.tiles.length; ti++) {
      const t = net.tiles[ti];
      if (t.layer === 'nwell' || t.layer === 'dnwell') continue;
      const entry: IndexedNetTile = {
        layer: t.layer,
        x1: t.x1,
        y1: t.y1,
        x2: t.x2,
        y2: t.y2,
        netName,
      };
      let layerMap = byLayer.get(t.layer);
      if (!layerMap) {
        layerMap = new Map<string, IndexedNetTile[]>();
        byLayer.set(t.layer, layerMap);
      }
      const gx1 = Math.floor((t.x1 - 0.2) / cellSize);
      const gx2 = Math.floor((t.x2 + 0.2) / cellSize);
      const gy1 = Math.floor((t.y1 - 0.2) / cellSize);
      const gy2 = Math.floor((t.y2 + 0.2) / cellSize);
      for (let gx = gx1; gx <= gx2; gx++) {
        for (let gy = gy1; gy <= gy2; gy++) {
          const key = `${gx},${gy}`;
          let lb = layerMap.get(key);
          if (!lb) {
            lb = [];
            layerMap.set(key, lb);
          }
          lb.push(entry);
          let ab = allBuckets.get(key);
          if (!ab) {
            ab = [];
            allBuckets.set(key, ab);
          }
          ab.push(entry);
        }
      }
    }
  }

  return { cellSize, byLayer, allBuckets };
}

/**
 * O(1) amortized net lookup using a prebuilt NetTileSpatialIndex.
 */
export function resolveBoxNetNameIndexed(
  box: LayoutBox,
  resolved: ResolvedPhysicalLayer,
  index: NetTileSpatialIndex
): string | undefined {
  const bx = (box.x1 + box.x2) * 0.5;
  const by = (box.y1 + box.y2) * 0.5;
  const key = `${Math.floor(bx / index.cellSize)},${Math.floor(by / index.cellSize)}`;

  if (
    resolved.role === 'metal' ||
    resolved.role === 'poly' ||
    resolved.role === 'diff' ||
    resolved.role === 'tap'
  ) {
    const bucket = index.byLayer.get(box.layer)?.get(key);
    if (bucket) {
      for (let i = 0; i < bucket.length; i++) {
        const t = bucket[i];
        if (bx >= t.x1 - 0.05 && bx <= t.x2 + 0.05 && by >= t.y1 - 0.05 && by <= t.y2 + 0.05) {
          return t.netName;
        }
      }
    }
  }

  if (resolved.isViaOrContact) {
    const bucket = index.allBuckets.get(key);
    if (bucket) {
      for (let i = 0; i < bucket.length; i++) {
        const t = bucket[i];
        if (bx >= t.x1 - 0.15 && bx <= t.x2 + 0.15 && by >= t.y1 - 0.15 && by <= t.y2 + 0.15) {
          return t.netName;
        }
      }
    }
  }

  return undefined;
}

/**
 * Resolves which electrical net a 3D layout box belongs to — covering Metals, Poly,
 * Diffusions, Taps, AND vertical Contacts/Vias (by checking overlapping conductor tiles!).
 */
export function resolveBoxNetName(
  box: LayoutBox,
  resolved: ResolvedPhysicalLayer,
  nets: ExtractedNet[]
): string | undefined {
  const bx = (box.x1 + box.x2) * 0.5;
  const by = (box.y1 + box.y2) * 0.5;

  if (
    resolved.role === 'metal' ||
    resolved.role === 'poly' ||
    resolved.role === 'diff' ||
    resolved.role === 'tap'
  ) {
    const exactHit = nets.find((n) =>
      n.tiles.some(
        (t) =>
          t.layer === box.layer &&
          bx >= t.x1 - 0.05 &&
          bx <= t.x2 + 0.05 &&
          by >= t.y1 - 0.05 &&
          by <= t.y2 + 0.05
      )
    );
    if (exactHit) return exactHit.name;
  }

  // Contacts & Vias connect vertically between layers on the same net — inherit that net's voltage!
  if (resolved.isViaOrContact) {
    const viaHit = nets.find((n) =>
      n.tiles.some(
        (t) =>
          bx >= t.x1 - 0.15 &&
          bx <= t.x2 + 0.15 &&
          by >= t.y1 - 0.15 &&
          by <= t.y2 + 0.15
      )
    );
    if (viaHit) return viaHit.name;
  }

  return undefined;
}
