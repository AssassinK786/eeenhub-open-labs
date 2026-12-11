/**
 * ============================================================================
 * VLSI Studio — Interactive Oscilloscope Viewport Engine
 * ============================================================================
 *
 * Pure, mathematically exact zoom/pan/box-zoom/log-tick engine powering ALL
 * waveform, transfer-curve, Bode, RF S/Z-Parameter, and Noise plots (both
 * inline and in the Full-Screen Pro Scope, on Desktop mouse & Mobile touch).
 */

export interface ScopeViewWindow {
  /** Normalized horizontal start in [0, 1] */
  x0: number;
  /** Normalized horizontal end in [0, 1], with x1 - x0 >= MIN_X_SPAN */
  x1: number;
  /** Normalized vertical bottom in [0, 1] (0 = bottom of axis, 1 = top) */
  y0: number;
  /** Normalized vertical top in [0, 1], with y1 - y0 >= MIN_Y_SPAN */
  y1: number;
}

export const FULL_SCOPE_VIEW: ScopeViewWindow = {
  x0: 0,
  x1: 1,
  y0: 0,
  y1: 1,
};

export const MIN_SCOPE_X_SPAN = 0.002; // Up to 500x smooth horizontal zoom
export const MIN_SCOPE_Y_SPAN = 0.02;  // Up to 50x smooth vertical zoom

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeScopeView(v: ScopeViewWindow): ScopeViewWindow {
  let xSpan = clamp(v.x1 - v.x0, MIN_SCOPE_X_SPAN, 1);
  let x0 = clamp(v.x0, 0, 1 - xSpan);
  let x1 = x0 + xSpan;
  if (xSpan > 0.992) {
    x0 = 0;
    x1 = 1;
    xSpan = 1;
  }

  let ySpan = clamp(v.y1 - v.y0, MIN_SCOPE_Y_SPAN, 1);
  let y0 = clamp(v.y0, 0, 1 - ySpan);
  let y1 = y0 + ySpan;
  if (ySpan > 0.992) {
    y0 = 0;
    y1 = 1;
    ySpan = 1;
  }

  return {
    x0: Number(x0.toFixed(6)),
    x1: Number(x1.toFixed(6)),
    y0: Number(y0.toFixed(6)),
    y1: Number(y1.toFixed(6)),
  };
}

export function isScopeZoomed(v: ScopeViewWindow): boolean {
  return (
    v.x0 > 1e-4 ||
    v.x1 < 1 - 1e-4 ||
    v.y0 > 1e-4 ||
    v.y1 < 1 - 1e-4
  );
}

export function isScopeYZoomed(v: ScopeViewWindow): boolean {
  return v.y0 > 1e-4 || v.y1 < 1 - 1e-4;
}

export function getScopeZoomFactorX(v: ScopeViewWindow): number {
  return 1 / Math.max(MIN_SCOPE_X_SPAN, v.x1 - v.x0);
}

export function getScopeZoomFactorY(v: ScopeViewWindow): number {
  return 1 / Math.max(MIN_SCOPE_Y_SPAN, v.y1 - v.y0);
}

/**
 * Returns pan progress in [0, 1] along X for syncing legacy pan sliders.
 */
export function getScopePanFracX(v: ScopeViewWindow): number {
  const span = v.x1 - v.x0;
  const slack = 1 - span;
  if (slack <= 1e-6) return 0;
  return clamp(v.x0 / slack, 0, 1);
}

/**
 * Sets horizontal zoom factor (e.g., 1x, 2x, 4x, 8x) preserving either the
 * current center point or an explicit panFrac in [0, 1].
 */
export function setScopeZoomX(
  v: ScopeViewWindow,
  targetZoomX: number,
  explicitPanFrac?: number
): ScopeViewWindow {
  const z = clamp(targetZoomX, 1, 1 / MIN_SCOPE_X_SPAN);
  if (z <= 1.001) {
    return normalizeScopeView({ ...v, x0: 0, x1: 1 });
  }
  const nextSpan = 1 / z;
  const slack = 1 - nextSpan;
  let nextX0: number;
  if (explicitPanFrac !== undefined) {
    nextX0 = clamp(explicitPanFrac, 0, 1) * slack;
  } else {
    const center = (v.x0 + v.x1) * 0.5;
    nextX0 = clamp(center - nextSpan * 0.5, 0, slack);
  }
  return normalizeScopeView({ ...v, x0: nextX0, x1: nextX0 + nextSpan });
}

/**
 * Zooms strictly anchored to the data coordinate under `(anchorViewX, anchorViewY)`
 * where `anchorViewX ∈ [0, 1]` (left -> right of current visible plot) and
 * `anchorViewY ∈ [0, 1]` (bottom -> top of current visible plot).
 * `zoomFactor > 1` zooms IN (narrower span); `zoomFactor < 1` zooms OUT.
 */
export function zoomScopeAtPoint(
  v: ScopeViewWindow,
  axis: 'x' | 'y' | 'xy',
  anchorViewX: number,
  anchorViewY: number,
  zoomFactor: number
): ScopeViewWindow {
  const ax = clamp(anchorViewX, 0, 1);
  const ay = clamp(anchorViewY, 0, 1);
  const f = Math.max(0.1, Math.min(10, zoomFactor));

  let { x0, x1, y0, y1 } = v;
  if (axis === 'x' || axis === 'xy') {
    const oldSpan = x1 - x0;
    const worldAnchor = x0 + ax * oldSpan;
    const newSpan = clamp(oldSpan / f, MIN_SCOPE_X_SPAN, 1);
    x0 = worldAnchor - ax * newSpan;
    x1 = x0 + newSpan;
    if (x0 < 0) {
      x1 -= x0;
      x0 = 0;
    }
    if (x1 > 1) {
      x0 -= x1 - 1;
      x1 = 1;
    }
  }

  if (axis === 'y' || axis === 'xy') {
    const oldSpan = y1 - y0;
    const worldAnchor = y0 + ay * oldSpan;
    const newSpan = clamp(oldSpan / f, MIN_SCOPE_Y_SPAN, 1);
    y0 = worldAnchor - ay * newSpan;
    y1 = y0 + newSpan;
    if (y0 < 0) {
      y1 -= y0;
      y0 = 0;
    }
    if (y1 > 1) {
      y0 -= y1 - 1;
      y1 = 1;
    }
  }

  return normalizeScopeView({ x0, x1, y0, y1 });
}

/**
 * Pans the current zoomed window by `(dViewFracX, dViewFracY)` where positive
 * `dViewFracX` corresponds to dragging the mouse RIGHT (moving the window LEFT
 * so earlier data slides into view, matching standard grab-pan physics!).
 */
export function panScopeByViewDelta(
  v: ScopeViewWindow,
  dViewFracX: number,
  dViewFracY = 0
): ScopeViewWindow {
  const xSpan = v.x1 - v.x0;
  const ySpan = v.y1 - v.y0;
  const nextX0 = clamp(v.x0 - dViewFracX * xSpan, 0, 1 - xSpan);
  const nextY0 = clamp(v.y0 - dViewFracY * ySpan, 0, 1 - ySpan);
  return normalizeScopeView({
    x0: nextX0,
    x1: nextX0 + xSpan,
    y0: nextY0,
    y1: nextY0 + ySpan,
  });
}

/**
 * Zooms directly into a user-dragged box `[boxViewX0..boxViewX1]` (and optional
 * vertical `[boxViewY0..boxViewY1]`, where 0 = bottom, 1 = top) expressed in
 * fractions of the CURRENT visible plot area.
 */
export function boxZoomScope(
  v: ScopeViewWindow,
  boxViewX0: number,
  boxViewX1: number,
  boxViewY0?: number,
  boxViewY1?: number
): ScopeViewWindow {
  const bx0 = clamp(Math.min(boxViewX0, boxViewX1), 0, 1);
  const bx1 = clamp(Math.max(boxViewX0, boxViewX1), 0, 1);
  const xSpan = v.x1 - v.x0;
  let nextX0 = v.x0;
  let nextX1 = v.x1;
  if (bx1 - bx0 >= 0.01) {
    nextX0 = v.x0 + bx0 * xSpan;
    nextX1 = v.x0 + bx1 * xSpan;
  }

  let nextY0 = v.y0;
  let nextY1 = v.y1;
  if (boxViewY0 !== undefined && boxViewY1 !== undefined) {
    const by0 = clamp(Math.min(boxViewY0, boxViewY1), 0, 1);
    const by1 = clamp(Math.max(boxViewY0, boxViewY1), 0, 1);
    if (by1 - by0 >= 0.04) {
      const ySpan = v.y1 - v.y0;
      nextY0 = v.y0 + by0 * ySpan;
      nextY1 = v.y0 + by1 * ySpan;
    }
  }

  return normalizeScopeView({ x0: nextX0, x1: nextX1, y0: nextY0, y1: nextY1 });
}

/**
 * Applies a normalized vertical zoom `[v.y0..v.y1]` onto a base `[baseMin, baseMax]` Y range.
 */
export function applyYViewRange(
  baseMin: number,
  baseMax: number,
  v: ScopeViewWindow
): [number, number] {
  const span = Math.max(1e-9, baseMax - baseMin);
  return [baseMin + v.y0 * span, baseMin + v.y1 * span];
}

/**
 * Generates clean engineering frequency ticks inside `[fMinHz, fMaxHz]` on a log10 axis.
 * Automatically switches from decade ticks (`10, 100, 1k, ...`) to 1-2-5 sub-decade ticks
 * (`100M, 200M, 500M, 1G`) when zoomed into narrow frequency bands!
 */
export function generateLogFreqTicks(
  fMinHz: number,
  fMaxHz: number,
  maxTicks = 9
): number[] {
  const lo = Math.max(1e-6, fMinHz);
  const hi = Math.max(lo * 1.05, fMaxHz);
  const logLo = Math.log10(lo);
  const logHi = Math.log10(hi);
  const decades = logHi - logLo;

  const minExp = Math.floor(logLo);
  const maxExp = Math.ceil(logHi);

  // Choose candidate mantissas based on how tightly zoomed we are
  const mantissas =
    decades <= 0.45
      ? [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8]
      : decades <= 1.25
      ? [1, 1.5, 2, 3, 5, 7]
      : decades <= 2.4
      ? [1, 2, 5]
      : [1];

  const ticks: number[] = [];
  for (let exp = minExp; exp <= maxExp; exp++) {
    const base = Math.pow(10, exp);
    for (const m of mantissas) {
      const f = m * base;
      if (f >= lo * 0.999 && f <= hi * 1.001) {
        ticks.push(f);
      }
    }
  }

  if (ticks.length <= maxTicks && ticks.length >= 2) {
    return ticks;
  }
  if (ticks.length > maxTicks) {
    const stride = Math.ceil(ticks.length / maxTicks);
    return ticks.filter((_, i) => i % stride === 0);
  }

  // Ultra-tight zoom (< 15% of a decade): emit clean linear-in-log evenly spaced ticks
  const count = Math.min(maxTicks, 5);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    out.push(Math.pow(10, logLo + t * decades));
  }
  return out;
}

export function formatShortFreqTick(freqHz: number): string {
  if (!Number.isFinite(freqHz) || freqHz <= 0) return '0';
  const fmt = (val: number, suffix: string) => {
    const rounded = val >= 100 ? val.toFixed(0) : val >= 10 ? Number(val.toFixed(1)).toString() : Number(val.toFixed(2)).toString();
    return `${rounded}${suffix}`;
  };
  if (freqHz >= 1e9) return fmt(freqHz / 1e9, 'G');
  if (freqHz >= 1e6) return fmt(freqHz / 1e6, 'M');
  if (freqHz >= 1e3) return fmt(freqHz / 1e3, 'k');
  return fmt(freqHz, '');
}
