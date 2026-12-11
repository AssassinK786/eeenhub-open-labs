import React, { useEffect, useRef, useState } from 'react';
import { Move, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  FULL_SCOPE_VIEW,
  ScopeViewWindow,
  boxZoomScope,
  getScopeZoomFactorX,
  getScopeZoomFactorY,
  isScopeYZoomed,
  isScopeZoomed,
  panScopeByViewDelta,
  zoomScopeAtPoint,
} from '../engine/scopeViewport';

interface PlotRectFracs {
  /** Left margin fraction of container width [0..1] (padL / svgW) */
  left: number;
  /** Right margin fraction of container width [0..1] (padR / svgW) */
  right: number;
  /** Top margin fraction of container height [0..1] (padT / svgH) */
  top: number;
  /** Bottom margin fraction of container height [0..1] (padB / svgH) */
  bottom: number;
}

interface InteractivePlotSurfaceProps {
  lang: Language;
  view: ScopeViewWindow;
  onChangeView: (next: ScopeViewWindow) => void;
  /** Normalized plot area bounds inside the SVG so cursor anchoring & box-zoom align pixel-for-pixel! */
  plotFracs: PlotRectFracs;
  /** Allow 2D (X+Y) box zoom & Shift+Wheel Y zoom (default true; set false for stacked multi-lane plots) */
  allowYZoom?: boolean;
  /** When true (e.g. Silicon Replay active), left-drag scrubs playhead instead of box-zoom unless Shift/Alt held */
  suppressLeftBoxZoom?: boolean;
  /** Optional range formatter shown live inside the drag-zoom marquee (e.g. `1.20ns → 2.45ns`) */
  formatRangeLabel?: (xView0: number, xView1: number) => string;
  /** Compact inline plot vs large full-screen Pro Scope */
  isLarge?: boolean;
  testId?: string;
  children: React.ReactNode;
}

/**
 * Flagship Oscilloscope Interaction Surface:
 * - Native non-passive Mouse Wheel -> smooth X-zoom anchored strictly under cursor (Shift+Wheel = Y-zoom!)
 * - Left-Click & Drag -> live glowing Box-Zoom marquee (1D X or 2D XY)
 * - Right-Click / Middle-Click / Alt+Drag (or Pan toggle) -> smooth 1:1 grab-pan
 * - Double-Click -> instant 1:1 Reset Zoom
 * - Touch -> 2-finger pinch-to-zoom + 1-finger pan when zoomed!
 */
export const InteractivePlotSurface: React.FC<InteractivePlotSurfaceProps> = ({
  lang,
  view,
  onChangeView,
  plotFracs,
  allowYZoom = true,
  suppressLeftBoxZoom = false,
  formatRangeLabel,
  isLarge = false,
  testId,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const onChangeViewRef = useRef(onChangeView);
  onChangeViewRef.current = onChangeView;
  const plotFracsRef = useRef(plotFracs);
  plotFracsRef.current = plotFracs;
  const allowYZoomRef = useRef(allowYZoom);
  allowYZoomRef.current = allowYZoom;

  const [panToolActive, setPanToolActive] = useState(false);
  const [boxDrag, setBoxDrag] = useState<{
    xStartPx: number;
    yStartPx: number;
    xCurPx: number;
    yCurPx: number;
    xStartFrac: number;
    yStartFrac: number;
    xCurFrac: number;
    yCurFrac: number;
    use2D: boolean;
  } | null>(null);

  const dragModeRef = useRef<
    | null
    | { kind: 'pan'; startClientX: number; startClientY: number; startView: ScopeViewWindow; moved: boolean }
    | {
        kind: 'box';
        startClientX: number;
        startClientY: number;
        startFracX: number;
        startFracY: number;
        rect: DOMRect;
        use2D: boolean;
        moved: boolean;
      }
  >(null);
  const suppressContextMenuRef = useRef(false);
  const touchPinchRef = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    startDist: number;
    startMidFracX: number;
    startClientX: number;
    startClientY: number;
    startView: ScopeViewWindow;
  }>({
    mode: 'none',
    startDist: 0,
    startMidFracX: 0.5,
    startClientX: 0,
    startClientY: 0,
    startView: FULL_SCOPE_VIEW,
  });

  const clientToPlotFrac = (clientX: number, clientY: number, rect: DOMRect) => {
    const pf = plotFracsRef.current;
    const pLeft = rect.left + pf.left * rect.width;
    const pRight = rect.right - pf.right * rect.width;
    const pTop = rect.top + pf.top * rect.height;
    const pBot = rect.bottom - pf.bottom * rect.height;
    const pW = Math.max(10, pRight - pLeft);
    const pH = Math.max(10, pBot - pTop);
    const fx = Math.max(0, Math.min(1, (clientX - pLeft) / pW));
    // fy: 0 = bottom, 1 = top (matches standard mathematical Y axis)
    const fy = Math.max(0, Math.min(1, 1 - (clientY - pTop) / pH));
    return {
      fx,
      fy,
      relX: Math.max(pf.left * rect.width, Math.min((1 - pf.right) * rect.width, clientX - rect.left)),
      relY: Math.max(pf.top * rect.height, Math.min((1 - pf.bottom) * rect.height, clientY - rect.top)),
      pW,
      pH,
    };
  };

  // Attach native non-passive wheel listener so rolling the scroll wheel smoothly zooms the scope
  // WITHOUT fighting page/sidebar scroll!
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 0.5 && Math.abs(e.deltaX) < 0.5) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const { fx, fy } = clientToPlotFrac(e.clientX, e.clientY, rect);
      const cur = viewRef.current;

      // Trackpad horizontal two-finger scroll pans smoothly when zoomed in!
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.4 && isScopeZoomed(cur)) {
        const dFrac = -e.deltaX / Math.max(120, rect.width);
        onChangeViewRef.current(panScopeByViewDelta(cur, dFrac, 0));
        return;
      }

      const zoomIn = e.deltaY < 0;
      const factor = zoomIn ? 1.28 : 1 / 1.28;
      const axis: 'x' | 'y' = (e.shiftKey || e.altKey) && allowYZoomRef.current ? 'y' : 'x';
      onChangeViewRef.current(zoomScopeAtPoint(cur, axis, fx, fy, factor));
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Ignore clicks on floating zoom micro-HUD buttons
    if ((e.target as HTMLElement)?.closest('[data-scope-hud="true"]')) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    // Middle-click, Right-click, Alt+Left-click, or Pan Tool -> Smooth 1:1 Pan!
    if (e.button === 1 || e.button === 2 || (e.button === 0 && (e.altKey || panToolActive))) {
      if (e.button === 1) e.preventDefault();
      dragModeRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startView: viewRef.current,
        moved: false,
      };
      return;
    }

    if (e.button !== 0) return;
    if (suppressLeftBoxZoom && !e.shiftKey) return;

    const pt = clientToPlotFrac(e.clientX, e.clientY, rect);
    const use2D = allowYZoom && e.shiftKey;
    dragModeRef.current = {
      kind: 'box',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startFracX: pt.fx,
      startFracY: pt.fy,
      rect,
      use2D,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const dm = dragModeRef.current;
    if (!dm) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    if (dm.kind === 'pan') {
      const dx = e.clientX - dm.startClientX;
      const dy = e.clientY - dm.startClientY;
      if (Math.hypot(dx, dy) > 3) {
        dm.moved = true;
        suppressContextMenuRef.current = true;
      }
      if (!dm.moved) return;
      const pW = Math.max(10, (1 - plotFracs.left - plotFracs.right) * rect.width);
      const pH = Math.max(10, (1 - plotFracs.top - plotFracs.bottom) * rect.height);
      const dFracX = dx / pW;
      const dFracY = allowYZoom && isScopeYZoomed(dm.startView) ? -dy / pH : 0;
      onChangeView(panScopeByViewDelta(dm.startView, dFracX, dFracY));
      return;
    }

    if (dm.kind === 'box') {
      const dx = e.clientX - dm.startClientX;
      const dy = e.clientY - dm.startClientY;
      if (!dm.moved && Math.hypot(dx, dy) > 7) {
        dm.moved = true;
      }
      if (!dm.moved) return;
      const startPt = clientToPlotFrac(dm.startClientX, dm.startClientY, rect);
      const curPt = clientToPlotFrac(e.clientX, e.clientY, rect);
      setBoxDrag({
        xStartPx: startPt.relX,
        yStartPx: startPt.relY,
        xCurPx: curPt.relX,
        yCurPx: curPt.relY,
        xStartFrac: dm.startFracX,
        yStartFrac: dm.startFracY,
        xCurFrac: curPt.fx,
        yCurFrac: curPt.fy,
        use2D: dm.use2D,
      });
    }
  };

  const finishDrag = () => {
    const dm = dragModeRef.current;
    dragModeRef.current = null;
    if (dm?.kind === 'box' && dm.moved && boxDrag) {
      const next = boxDrag.use2D
        ? boxZoomScope(
            viewRef.current,
            boxDrag.xStartFrac,
            boxDrag.xCurFrac,
            boxDrag.yStartFrac,
            boxDrag.yCurFrac
          )
        : boxZoomScope(viewRef.current, boxDrag.xStartFrac, boxDrag.xCurFrac);
      onChangeView(next);
    }
    setBoxDrag(null);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest('[data-scope-hud="true"]')) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    if (e.touches.length === 2) {
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const midX = (t0.clientX + t1.clientX) * 0.5;
      const midY = (t0.clientY + t1.clientY) * 0.5;
      const { fx } = clientToPlotFrac(midX, midY, rect);
      touchPinchRef.current = {
        mode: 'pinch',
        startDist: dist,
        startMidFracX: fx,
        startClientX: midX,
        startClientY: midY,
        startView: viewRef.current,
      };
      return;
    }

    if (e.touches.length === 1 && isScopeZoomed(viewRef.current)) {
      const t = e.touches[0];
      touchPinchRef.current = {
        mode: 'pan',
        startDist: 0,
        startMidFracX: 0.5,
        startClientX: t.clientX,
        startClientY: t.clientY,
        startView: viewRef.current,
      };
    } else {
      touchPinchRef.current.mode = 'none';
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const g = touchPinchRef.current;

    if (e.touches.length === 2 && g.mode === 'pinch') {
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const factor = dist / Math.max(12, g.startDist);
      onChangeView(zoomScopeAtPoint(g.startView, 'x', g.startMidFracX, 0.5, factor));
      return;
    }

    if (e.touches.length === 1 && g.mode === 'pan') {
      const t = e.touches[0];
      const dx = t.clientX - g.startClientX;
      const dy = t.clientY - g.startClientY;
      if (Math.abs(dx) > 6) {
        const pW = Math.max(10, (1 - plotFracs.left - plotFracs.right) * rect.width);
        const pH = Math.max(10, (1 - plotFracs.top - plotFracs.bottom) * rect.height);
        const dFracY = allowYZoom && isScopeYZoomed(g.startView) ? -dy / pH : 0;
        onChangeView(panScopeByViewDelta(g.startView, dx / pW, dFracY));
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 0) {
      touchPinchRef.current.mode = 'none';
    }
  };

  const zoomed = isScopeZoomed(view);
  const zoomX = getScopeZoomFactorX(view);
  const zoomY = getScopeZoomFactorY(view);
  const zoomBadgeText =
    zoomY > 1.05
      ? `${zoomX >= 10 ? zoomX.toFixed(0) : zoomX.toFixed(1)}× / Y:${zoomY.toFixed(1)}×`
      : `${zoomX >= 10 ? zoomX.toFixed(0) : zoomX.toFixed(1)}×`;

  const rangePillText =
    boxDrag && formatRangeLabel
      ? formatRangeLabel(
          Math.min(boxDrag.xStartFrac, boxDrag.xCurFrac),
          Math.max(boxDrag.xStartFrac, boxDrag.xCurFrac)
        )
      : null;

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      className={`relative group ${panToolActive ? 'cursor-grab active:cursor-grabbing' : ''}`}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={finishDrag}
      onMouseLeave={finishDrag}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement)?.closest('[data-scope-hud="true"]')) return;
        if (isScopeZoomed(viewRef.current)) {
          onChangeView(FULL_SCOPE_VIEW);
        }
      }}
      onContextMenu={(e) => {
        if (suppressContextMenuRef.current) {
          e.preventDefault();
          suppressContextMenuRef.current = false;
        }
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {children}

      {/* Live Box-Zoom Selection Marquee */}
      {boxDrag && containerRef.current && (() => {
        const rect = containerRef.current.getBoundingClientRect();
        const left = Math.min(boxDrag.xStartPx, boxDrag.xCurPx);
        const width = Math.max(2, Math.abs(boxDrag.xCurPx - boxDrag.xStartPx));
        const top = boxDrag.use2D
          ? Math.min(boxDrag.yStartPx, boxDrag.yCurPx)
          : plotFracs.top * rect.height;
        const height = boxDrag.use2D
          ? Math.max(4, Math.abs(boxDrag.yCurPx - boxDrag.yStartPx))
          : Math.max(10, (1 - plotFracs.top - plotFracs.bottom) * rect.height);
        return (
          <div
            className="pointer-events-none absolute z-20 rounded border-2 border-sky-400 bg-sky-400/18 shadow-lg"
            style={{ left, top, width, height }}
          >
            {rangePillText && (
              <div className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-sky-950/95 border border-sky-400/70 text-[9.5px] font-mono font-bold text-sky-200 whitespace-nowrap shadow">
                {rangePillText}
              </div>
            )}
          </div>
        );
      })()}

      {/* Sleek Floating Zoom Micro-HUD (always visible when zoomed, hover-revealed at 1x) */}
      <div
        data-scope-hud="true"
        className={`absolute top-1.5 right-2 z-20 flex items-center gap-1 transition-opacity ${
          zoomed || panToolActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        {zoomed && (
          <span
            data-testid={testId ? `${testId}-zoom-badge` : undefined}
            className="px-1.5 py-0.5 rounded-md bg-sky-950/90 border border-sky-400/60 font-mono text-[9.5px] font-extrabold text-sky-200 shadow backdrop-blur-sm"
          >
            {zoomBadgeText}
          </span>
        )}
        <div className="flex items-center rounded-lg bg-slate-900/90 border border-slate-700/80 p-0.5 shadow-lg backdrop-blur-sm">
          <button
            type="button"
            data-testid={testId ? `${testId}-zoom-in` : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onChangeView(zoomScopeAtPoint(view, 'x', 0.5, 0.5, 1.5));
            }}
            className="p-1 rounded hover:bg-slate-800 text-sky-300 hover:text-white transition cursor-pointer"
            title={lang === 'en' ? 'Zoom In (Mouse Wheel Up)' : 'Yakınlaştır (Fare Tekerleği Yukarı)'}
          >
            <ZoomIn className="w-3 h-3" />
          </button>
          <button
            type="button"
            data-testid={testId ? `${testId}-zoom-out` : undefined}
            disabled={!zoomed}
            onClick={(e) => {
              e.stopPropagation();
              onChangeView(zoomScopeAtPoint(view, 'x', 0.5, 0.5, 1 / 1.5));
            }}
            className="p-1 rounded hover:bg-slate-800 disabled:opacity-35 text-slate-300 hover:text-white transition cursor-pointer"
            title={lang === 'en' ? 'Zoom Out (Mouse Wheel Down)' : 'Uzaklaştır (Fare Tekerleği Aşağı)'}
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          {zoomed && (
            <button
              type="button"
              data-testid={testId ? `${testId}-pan-toggle` : undefined}
              onClick={(e) => {
                e.stopPropagation();
                setPanToolActive((v) => !v);
              }}
              className={`p-1 rounded transition cursor-pointer ${
                panToolActive
                  ? 'bg-sky-600 text-white'
                  : 'hover:bg-slate-800 text-slate-300 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? 'Toggle Drag-Pan Mode (or Right-Drag / Alt+Drag anytime)'
                  : 'Kaydırma Modu (veya her zaman Sağ-Sürükle / Alt+Sürükle)'
              }
            >
              <Move className="w-3 h-3" />
            </button>
          )}
          {zoomed && (
            <button
              type="button"
              data-testid={testId ? `${testId}-zoom-reset` : undefined}
              onClick={(e) => {
                e.stopPropagation();
                setPanToolActive(false);
                onChangeView(FULL_SCOPE_VIEW);
              }}
              className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 font-mono text-[9.5px] font-bold flex items-center gap-0.5 ml-0.5 transition cursor-pointer"
              title={lang === 'en' ? 'Reset Zoom to 1:1 (Double-Click)' : '1:1 Sıfırla (Çift Tık)'}
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>1:1</span>
            </button>
          )}
        </div>
      </div>

      {/* Discreet Non-Overlapping Interactive Hint Strip in Full-Screen Pro Scope */}
      {isLarge && !zoomed && (
        <div className="pointer-events-none mt-1 px-1 text-right text-[9.5px] font-mono text-slate-500/90 hidden md:block">
          {lang === 'en'
            ? `Wheel: Zoom${allowYZoom ? ' (⇧Wheel: Y)' : ''} · Drag: Box-Zoom · Right-Drag: Pan · Dbl-Click: Reset`
            : `Tekerlek: Zoom${allowYZoom ? ' (⇧Tekerlek: Y)' : ''} · Sürükle: Kutu Zoom · Sağ-Sürükle: Kaydır · Çift Tık: Sıfırla`}
        </div>
      )}
    </div>
  );
};
