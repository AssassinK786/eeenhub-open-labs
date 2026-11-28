import { ColormapId } from '../types/em';

// Precomputed 256-entry RGB lookup tables for blazing-fast 60 FPS field rendering
const LUT_CACHE: Partial<Record<ColormapId, Uint8Array>> = {};

type RGB = [number, number, number];

const STOPS: Record<ColormapId, RGB[]> = {
  // Diverging Blue -> Dark Slate/White -> Crimson (classic signed Ez wave view)
  rdbu: [
    [14, 116, 224],   // strong negative: electric cobalt
    [56, 189, 248],   // negative: bright cyan
    [12, 18, 34],     // zero: deep dark obsidian (for crisp wave contrast)
    [251, 146, 60],   // positive: warm orange
    [220, 38, 38],    // strong positive: crimson
  ],
  // Google Turbo (high-perceptual-contrast RF magnitude & 3D radiation pattern)
  turbo: [
    [24, 24, 58],
    [40, 120, 238],
    [26, 214, 184],
    [164, 242, 64],
    [251, 166, 26],
    [220, 38, 38],
  ],
  // Inferno (thermal / microwave intensity)
  inferno: [
    [6, 6, 18],
    [66, 10, 104],
    [147, 38, 103],
    [221, 81, 58],
    [252, 165, 10],
    [252, 255, 164],
  ],
  // Viridis (colorblind-safe academic publication standard)
  viridis: [
    [24, 12, 48],
    [59, 82, 139],
    [33, 145, 140],
    [94, 201, 98],
    [253, 231, 37],
  ],
  // Plasma
  plasma: [
    [13, 8, 135],
    [126, 3, 168],
    [204, 71, 120],
    [248, 149, 64],
    [240, 249, 33],
  ],
};

// Light-theme diverging RdBu uses crisp paper-white center instead of obsidian!
let RDBU_LIGHT_LUT: Uint8Array | null = null;

function buildLut(stops: RGB[]): Uint8Array {
  const lut = new Uint8Array(256 * 3);
  const segs = stops.length - 1;
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const pos = t * segs;
    const idx = Math.min(segs - 1, Math.floor(pos));
    const frac = pos - idx;
    const a = stops[idx];
    const b = stops[idx + 1];
    lut[i * 3] = Math.round(a[0] + (b[0] - a[0]) * frac);
    lut[i * 3 + 1] = Math.round(a[1] + (b[1] - a[1]) * frac);
    lut[i * 3 + 2] = Math.round(a[2] + (b[2] - a[2]) * frac);
  }
  return lut;
}

export function getColormapLut(id: ColormapId, lightMode = false): Uint8Array {
  if (id === 'rdbu' && lightMode) {
    if (!RDBU_LIGHT_LUT) {
      RDBU_LIGHT_LUT = buildLut([
        [29, 78, 216],
        [96, 165, 250],
        [248, 250, 252],
        [248, 113, 113],
        [185, 28, 28],
      ]);
    }
    return RDBU_LIGHT_LUT;
  }
  if (!LUT_CACHE[id]) {
    LUT_CACHE[id] = buildLut(STOPS[id]);
  }
  return LUT_CACHE[id]!;
}

export function sampleColormapCss(id: ColormapId, t01: number, lightMode = false): string {
  const lut = getColormapLut(id, lightMode);
  const idx = Math.max(0, Math.min(255, Math.round(t01 * 255))) * 3;
  return `rgb(${lut[idx]}, ${lut[idx + 1]}, ${lut[idx + 2]})`;
}

export function colormapGradientCss(id: ColormapId, lightMode = false): string {
  const samples = [0, 0.25, 0.5, 0.75, 1.0].map((t) => sampleColormapCss(id, t, lightMode));
  return `linear-gradient(90deg, ${samples.join(', ')})`;
}
