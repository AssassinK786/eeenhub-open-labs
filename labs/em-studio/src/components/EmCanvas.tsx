import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Compass, Crosshair, Loader2 } from 'lucide-react';
import { MATERIALS } from '../data/materials';
import { CanvasSurfaceColors } from '../data/themes';
import { colormapGradientCss, getColormapLut } from '../engine/colormaps';
import { EmProgressState } from '../engine/emWorkerClient';
import { C0, ETA0, Fdtd2DSolver } from '../engine/fdtd2d';
import { WebGLFdtdRenderer } from '../engine/webglFdtd';
import { InfoTip } from './InfoTip';
import {
  ColormapId,
  EditorTool,
  EmPort,
  EmProbe,
  EmShape,
  FieldQuantity,
  LabAction,
  LangMode,
  MaterialId,
  NtffBox,
  PhasedArrayConfig,
  SimDomain,
  ThemeMode,
} from '../types/em';

interface EmCanvasProps {
  solverRef: React.MutableRefObject<Fdtd2DSolver | null>;
  renderTick: number;
  domain: SimDomain;
  isPlanar?: boolean;
  shapes: EmShape[];
  ports: EmPort[];
  probes: EmProbe[];
  ntffBox: NtffBox;
  phasedArray?: PhasedArrayConfig;
  quickActions?: LabAction[];
  onQuickAction?: (action: LabAction) => void;
  activeTool: EditorTool;
  activeMaterial: MaterialId;
  selectedShapeId: string | null;
  fieldQuantity: FieldQuantity;
  colormap: ColormapId;
  fieldGain: number;
  showGeometry: boolean;
  showGrid: boolean;
  showPml: boolean;
  theme: ThemeMode;
  canvasColors?: CanvasSurfaceColors;
  lang: LangMode;
  onSelectShape: (id: string | null) => void;
  onAddShape: (shape: EmShape) => void;
  onUpdateShape: (id: string, patch: Partial<EmShape>, commitHistory?: boolean) => void;
  onAddPort: (port: EmPort) => void;
  onUpdatePort?: (id: string, patch: Partial<EmPort>, commit?: boolean) => void;
  onAddProbe: (probe: EmProbe) => void;
  onUpdateProbe?: (id: string, patch: Partial<EmProbe>) => void;
  onMovePortsToView?: (rect: { x1: number; y1: number; x2: number; y2: number }) => void;
  onSteeringChange: (deg: number) => void;
  canvasExportRef: React.MutableRefObject<HTMLCanvasElement | null>;
  vnaProgress?: EmProgressState;
  onRendererReady?: (label: string) => void;
}

interface ViewTransform {
  zoom: number;
  panX: number;
  panY: number;
}

export const EmCanvas: React.FC<EmCanvasProps> = ({
  solverRef,
  renderTick,
  domain,
  isPlanar = false,
  shapes,
  ports,
  probes,
  ntffBox,
  phasedArray,
  quickActions,
  onQuickAction,
  activeTool,
  activeMaterial,
  selectedShapeId,
  fieldQuantity,
  colormap,
  fieldGain,
  showGeometry,
  showGrid,
  showPml,
  theme,
  canvasColors,
  lang,
  onSelectShape,
  onAddShape,
  onUpdateShape,
  onAddPort,
  onUpdatePort,
  onAddProbe,
  onUpdateProbe,
  onMovePortsToView,
  onSteeringChange,
  canvasExportRef,
  vnaProgress,
  onRendererReady,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const imgDataRef = useRef<ImageData | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRendererRef = useRef<WebGLFdtdRenderer | null>(null);
  const packedFieldRef = useRef<Uint8Array | null>(null);
  const emaPeakRef = useRef<number>(0);
  const lastSolverRef = useRef<Fdtd2DSolver | null>(null);

  // Initialize hardware WebGL2/WebGL1 GPU wavefield renderer (with graceful Canvas 2D fallback)
  useEffect(() => {
    const glCanvas = document.createElement('canvas');
    glCanvasRef.current = glCanvas;
    const renderer = WebGLFdtdRenderer.create(glCanvas);
    glRendererRef.current = renderer;
    onRendererReady?.(renderer ? renderer.rendererLabel : 'Canvas 2D');
    return () => {
      renderer?.dispose();
      glRendererRef.current = null;
      glCanvasRef.current = null;
    };
  }, [onRendererReady]);

  const [size, setSize] = useState({ w: 800, h: 560 });
  const [view, setView] = useState<ViewTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [cursorInfo, setCursorInfo] = useState<{
    xMm: number;
    yMm: number;
    epsR: number;
    isPec: boolean;
    ez: number;
    hMag: number;
    poynting: number;
  } | null>(null);

  // Interactive drag state (draw shape / move shape / move port / move probe / pan / measure)
  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'move' | 'move_port' | 'move_probe' | 'draw' | 'measure' | 'port';
    startScreenX: number;
    startScreenY: number;
    startMmX: number;
    startMmY: number;
    curMmX: number;
    curMmY: number;
    origPanX: number;
    origPanY: number;
    origShape?: EmShape;
    origPort?: EmPort;
    origProbe?: EmProbe;
    didMove?: boolean;
  }>({
    mode: 'none',
    startScreenX: 0,
    startScreenY: 0,
    startMmX: 0,
    startMmY: 0,
    curMmX: 0,
    curMmY: 0,
    origPanX: 0,
    origPanY: 0,
  });

  const [draftOverlay, setDraftOverlay] = useState<{
    mode: 'draw' | 'measure' | 'port';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const isLight = canvasColors ? canvasColors.isLightPaper : theme === 'light';
  const outerBg = canvasColors ? canvasColors.outerBg : isLight ? '#eef2f6' : '#070b14';
  const domainBg = canvasColors ? canvasColors.domainBg : isLight ? '#ffffff' : '#0c1222';
  const gridCol = canvasColors ? canvasColors.grid : isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.11)';
  const borderCol = canvasColors ? canvasColors.border : isLight ? '#94a3b8' : '#334155';
  const lambda0Mm = (C0 / (Math.max(domain.freqGHz, 0.1) * 1e9)) * 1000;

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        if (cr.width > 10 && cr.height > 10) {
          setSize({ w: Math.floor(cr.width), h: Math.floor(cr.height) });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset pan/zoom when domain size changes dramatically
  useEffect(() => {
    setView({ zoom: 1, panX: 0, panY: 0 });
  }, [domain.widthMm, domain.heightMm]);

  // Compute physical domain -> canvas pixel transform
  const getLayoutRect = () => {
    const pad = 28;
    const availW = Math.max(100, size.w - pad * 2);
    const availH = Math.max(100, size.h - pad * 2);
    const baseScale = Math.min(availW / domain.widthMm, availH / domain.heightMm);
    const scale = baseScale * view.zoom;
    const drawW = domain.widthMm * scale;
    const drawH = domain.heightMm * scale;
    const originX = (size.w - drawW) * 0.5 + view.panX;
    const originY = (size.h - drawH) * 0.5 + view.panY;
    return { scale, drawW, drawH, originX, originY };
  };

  const screenToMm = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { scale, originX, originY } = getLayoutRect();
    return {
      x: (sx - originX) / scale,
      y: (sy - originY) / scale,
    };
  };

  const snapMm = (val: number) => {
    const step = domain.widthMm > 180 ? 1.0 : 0.5;
    return Math.round(val / step) * step;
  };

  const hitTestProbe = (xMm: number, yMm: number): EmProbe | null => {
    const { scale } = getLayoutRect();
    const tolMm = Math.max(1.5, 13 / Math.max(0.2, scale));
    for (let i = probes.length - 1; i >= 0; i--) {
      const pr = probes[i];
      if (Math.hypot(xMm - pr.x, yMm - pr.y) <= tolMm) return pr;
    }
    return null;
  };

  const hitTestPort = (xMm: number, yMm: number): EmPort | null => {
    const { scale } = getLayoutRect();
    const tolMm = Math.max(1.5, 11 / Math.max(0.2, scale));
    for (let i = ports.length - 1; i >= 0; i--) {
      const pt = ports[i];
      const dx = pt.x2 - pt.x1;
      const dy = pt.y2 - pt.y1;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq < 1e-6 ? 0 : Math.max(0, Math.min(1, ((xMm - pt.x1) * dx + (yMm - pt.y1) * dy) / lenSq));
      const projX = pt.x1 + t * dx;
      const projY = pt.y1 + t * dy;
      if (Math.hypot(xMm - projX, yMm - projY) <= tolMm) return pt;
      // Also allow grabbing the top P1/P2 badge pill
      const topY = Math.min(pt.y1, pt.y2) - 8 / Math.max(0.2, scale);
      if (Math.hypot(xMm - pt.x1, yMm - topY) <= tolMm * 1.2) return pt;
    }
    return null;
  };

  const hitTestShape = (xMm: number, yMm: number): EmShape | null => {
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i];
      if (s.visible === false || s.locked) continue;
      if (s.type === 'rect') {
        const x0 = Math.min(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0));
        const x1 = Math.max(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0));
        const y0 = Math.min(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0));
        const y1 = Math.max(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0));
        if (xMm >= x0 && xMm <= x1 && yMm >= y0 && yMm <= y1) return s;
      } else if (s.type === 'circle' || s.type === 'ring') {
        const d = Math.hypot(xMm - (s.cx ?? 0), yMm - (s.cy ?? 0));
        if (d <= (s.r ?? 0)) return s;
      } else if (s.type === 'polygon' && s.points && s.points.length >= 3) {
        let inside = false;
        const pts = s.points;
        for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
          if (
            pts[a].y > yMm !== pts[b].y > yMm &&
            xMm < ((pts[b].x - pts[a].x) * (yMm - pts[a].y)) / (pts[b].y - pts[a].y + 1e-12) + pts[a].x
          ) {
            inside = !inside;
          }
        }
        if (inside) return s;
      }
    }
    return null;
  };

  // Main 60 FPS Render Effect
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvasExportRef.current = canvas;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.floor(size.w * dpr) || canvas.height !== Math.floor(size.h * dpr)) {
      canvas.width = Math.floor(size.w * dpr);
      canvas.height = Math.floor(size.h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Layer-Safe Background workspace fill
    ctx.fillStyle = outerBg;
    ctx.fillRect(0, 0, size.w, size.h);

    const { scale, drawW, drawH, originX, originY } = getLayoutRect();

    // Outer domain shadow/frame
    ctx.fillStyle = domainBg;
    ctx.fillRect(originX, originY, drawW, drawH);

    // 2. Render live FDTD field via hardware WebGL2 GPU shader (with Canvas 2D fallback)
    const solver = solverRef.current;
    if (solver) {
      const { nx, ny, ez, hx, hy, avgIntensity, avgPoynting, pecMask, pmlCells } = solver;

      // Smart RMS Auto-Exposure: uses spatial RMS instead of single-pixel feed peak
      // so point/gap-fed antennas (ESP32 IFA, LoRa Meander, Dipole) glow vividly across the whole domain!
      if (lastSolverRef.current !== solver) {
        lastSolverRef.current = solver;
        emaPeakRef.current = 0;
      }
      let sumSq = 0;
      let sampleCount = 0;
      const x0 = Math.min(nx - 2, pmlCells + 2);
      const x1 = Math.max(x0 + 1, nx - pmlCells - 2);
      const y0 = Math.min(ny - 2, pmlCells + 2);
      const y1 = Math.max(y0 + 1, ny - pmlCells - 2);
      for (let jj = y0; jj < y1; jj += 3) {
        const row = jj * nx;
        for (let ii = x0; ii < x1; ii += 3) {
          if (pecMask[row + ii] === 1) continue;
          const v = ez[row + ii];
          sumSq += v * v;
          sampleCount++;
        }
      }
      const rmsVal = sampleCount > 0 ? Math.sqrt(sumSq / sampleCount) : 0;
      const targetRef = rmsVal * 2.6;
      if (targetRef > 1e-6) {
        emaPeakRef.current =
          emaPeakRef.current === 0
            ? targetRef
            : targetRef > emaPeakRef.current
            ? emaPeakRef.current * 0.78 + targetRef * 0.22
            : emaPeakRef.current * 0.96 + targetRef * 0.04;
      }
      const refPeak = Math.max(emaPeakRef.current, 1e-4);
      const normScale = (fieldGain * 0.95) / refPeak;

      const glRenderer = glRendererRef.current;
      const glCanvas = glCanvasRef.current;
      if (glRenderer && glCanvas) {
        const total = nx * ny;
        if (!packedFieldRef.current || packedFieldRef.current.length !== total * 4) {
          packedFieldRef.current = new Uint8Array(total * 4);
        }
        const packed = packedFieldRef.current;
        for (let idx = 0; idx < total; idx++) {
          const p = idx * 4;
          if (pecMask[idx] === 1 && showGeometry) {
            packed[p] = 0;
            packed[p + 1] = 255;
            packed[p + 2] = 0;
            packed[p + 3] = 255;
            continue;
          }
          let norm = 0;
          if (fieldQuantity === 'Ez') {
            norm = 0.5 + 0.5 * Math.tanh(ez[idx] * normScale);
          } else if (fieldQuantity === 'E_mag') {
            norm = Math.min(1, Math.tanh(Math.abs(ez[idx]) * normScale));
          } else if (fieldQuantity === 'H_mag') {
            const hm = Math.sqrt(hx[idx] * hx[idx] + hy[idx] * hy[idx]) * ETA0;
            norm = Math.min(1, Math.tanh(hm * normScale));
          } else if (fieldQuantity === 'Poynting') {
            norm = Math.min(1, Math.tanh(Math.sqrt(Math.max(0, avgPoynting[idx])) * normScale * 1.4));
          } else if (fieldQuantity === 'Intensity') {
            norm = Math.min(1, Math.tanh(Math.sqrt(Math.max(0, avgIntensity[idx])) * normScale * 1.6));
          } else {
            const val = (Math.sqrt(Math.max(0, avgIntensity[idx])) * fieldGain) / refPeak;
            const db = 20 * Math.log10(Math.max(val, 1e-4));
            norm = Math.max(0, Math.min(1, (db + 40) / 40));
          }
          packed[p] = Math.max(0, Math.min(255, Math.round(norm * 255)));
          packed[p + 1] = 0;
          packed[p + 2] = 0;
          packed[p + 3] = 255;
        }
        glRenderer.setColormap(colormap, isLight);
        const outW = Math.min(1280, Math.max(128, Math.round(drawW * dpr)));
        const outH = Math.min(960, Math.max(128, Math.round(drawH * dpr)));
        glRenderer.renderField(nx, ny, packed, outW, outH, isLight);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(glCanvas, originX, originY, drawW, drawH);
      } else {
        if (!offscreenRef.current) {
          offscreenRef.current = document.createElement('canvas');
        }
        const off = offscreenRef.current;
        if (off.width !== nx || off.height !== ny) {
          off.width = nx;
          off.height = ny;
          imgDataRef.current = null;
        }
        const offCtx = off.getContext('2d');
        if (offCtx) {
          if (!imgDataRef.current) {
            imgDataRef.current = offCtx.createImageData(nx, ny);
          }
          const img = imgDataRef.current;
          const data = img.data;
          const lut = getColormapLut(colormap, isLight);
          for (let idx = 0; idx < nx * ny; idx++) {
            const p = idx * 4;
            if (pecMask[idx] === 1 && showGeometry) {
              data[p] = isLight ? 215 : 28;
              data[p + 1] = isLight ? 200 : 34;
              data[p + 2] = isLight ? 175 : 46;
              data[p + 3] = 255;
              continue;
            }
            let norm = 0;
            if (fieldQuantity === 'Ez') {
              norm = 0.5 + 0.5 * Math.tanh(ez[idx] * normScale);
            } else if (fieldQuantity === 'E_mag') {
              norm = Math.min(1, Math.tanh(Math.abs(ez[idx]) * normScale));
            } else if (fieldQuantity === 'H_mag') {
              const hm = Math.sqrt(hx[idx] * hx[idx] + hy[idx] * hy[idx]) * ETA0;
              norm = Math.min(1, Math.tanh(hm * normScale));
            } else if (fieldQuantity === 'Poynting') {
              norm = Math.min(1, Math.tanh(Math.sqrt(Math.max(0, avgPoynting[idx])) * normScale * 1.4));
            } else if (fieldQuantity === 'Intensity') {
              norm = Math.min(1, Math.tanh(Math.sqrt(Math.max(0, avgIntensity[idx])) * normScale * 1.6));
            } else {
              const val = (Math.sqrt(Math.max(0, avgIntensity[idx])) * fieldGain) / refPeak;
              const db = 20 * Math.log10(Math.max(val, 1e-4));
              norm = Math.max(0, Math.min(1, (db + 40) / 40));
            }
            const cIdx = Math.max(0, Math.min(255, Math.round(norm * 255))) * 3;
            data[p] = lut[cIdx];
            data[p + 1] = lut[cIdx + 1];
            data[p + 2] = lut[cIdx + 2];
            data[p + 3] = 255;
          }
          offCtx.putImageData(img, 0, 0);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(off, originX, originY, drawW, drawH);
        }
      }
    }

    // 3. Coordinate mm grid overlay
    if (showGrid) {
      const gridStepMm = domain.widthMm > 180 ? 20 : domain.widthMm > 90 ? 10 : 5;
      ctx.save();
      ctx.beginPath();
      ctx.rect(originX, originY, drawW, drawH);
      ctx.clip();
      ctx.strokeStyle = gridCol;
      ctx.lineWidth = 1;
      for (let x = gridStepMm; x < domain.widthMm; x += gridStepMm) {
        const px = originX + x * scale;
        ctx.beginPath();
        ctx.moveTo(px, originY);
        ctx.lineTo(px, originY + drawH);
        ctx.stroke();
      }
      for (let y = gridStepMm; y < domain.heightMm; y += gridStepMm) {
        const py = originY + y * scale;
        ctx.beginPath();
        ctx.moveTo(originX, py);
        ctx.lineTo(originX + drawW, py);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Vector Geometry Overlay (Substrates, Copper/PEC Metals, Dielectrics, SRRs, Lenses)
    if (showGeometry) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(originX, originY, drawW, drawH);
      ctx.clip();

      for (const s of shapes) {
        if (s.visible === false) continue;
        const mat = MATERIALS[s.materialId] || MATERIALS.air;
        const isSel = s.id === selectedShapeId;

        ctx.fillStyle = mat.isPec
          ? isPlanar
            ? isLight
              ? 'rgba(217, 119, 6, 0.24)'
              : 'rgba(245, 158, 11, 0.22)'
            : isLight
            ? 'rgba(217, 119, 6, 0.78)'
            : 'rgba(245, 158, 11, 0.74)'
          : isPlanar && mat.role === 'substrate'
          ? isLight
            ? 'rgba(16, 185, 129, 0.14)'
            : 'rgba(16, 185, 129, 0.12)'
          : mat.color;
        ctx.strokeStyle = isSel ? '#38bdf8' : mat.isPec && isPlanar ? '#fbbf24' : mat.stroke;
        ctx.lineWidth = isSel ? 2.4 : mat.isPec ? (isPlanar ? 2.0 : 1.5) : 1.2;

        if (s.type === 'rect') {
          const rx = originX + (s.x ?? 0) * scale;
          const ry = originY + (s.y ?? 0) * scale;
          const rw = (s.w ?? 0) * scale;
          const rh = (s.h ?? 0) * scale;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
          if (isSel) {
            ctx.fillStyle = '#38bdf8';
            ctx.fillRect(rx - 3, ry - 3, 6, 6);
            ctx.fillRect(rx + rw - 3, ry + rh - 3, 6, 6);
          }
        } else if (s.type === 'circle') {
          const cx = originX + (s.cx ?? 0) * scale;
          const cy = originY + (s.cy ?? 0) * scale;
          const r = Math.max(1, (s.r ?? 0) * scale);
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (isSel) {
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(cx + r, cy, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (s.type === 'ring') {
          const cx = originX + (s.cx ?? 0) * scale;
          const cy = originY + (s.cy ?? 0) * scale;
          const rO = Math.max(2, (s.r ?? 5) * scale);
          const rI = Math.max(1, (s.innerR ?? (s.r ?? 5) * 0.65) * scale);
          const gapW = ((s.gapWidthDeg ?? 0) * Math.PI) / 180;
          const gapC = ((s.gapAngleDeg ?? 0) * Math.PI) / 180;
          const startA = gapW > 0 ? gapC + gapW * 0.5 : 0;
          const endA = gapW > 0 ? gapC + Math.PI * 2 - gapW * 0.5 : Math.PI * 2;
          ctx.beginPath();
          ctx.arc(cx, cy, rO, startA, endA, false);
          ctx.arc(cx, cy, rI, endA, startA, true);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (s.type === 'polygon' && s.points && s.points.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(originX + s.points[0].x * scale, originY + s.points[0].y * scale);
          for (let k = 1; k < s.points.length; k++) {
            ctx.lineTo(originX + s.points[k].x * scale, originY + s.points[k].y * scale);
          }
          ctx.closePath();
          ctx.fill('evenodd');
          ctx.stroke();
        }

        // Crisp material tag pill above the currently selected shape
        if (isSel) {
          let tagX = originX;
          let tagY = originY;
          if (s.type === 'rect') {
            tagX = originX + ((s.x ?? 0) + (s.w ?? 0) * 0.5) * scale;
            tagY = originY + (s.y ?? 0) * scale - 10;
          } else if (s.type === 'circle' || s.type === 'ring') {
            tagX = originX + (s.cx ?? 0) * scale;
            tagY = originY + ((s.cy ?? 0) - (s.r ?? 4)) * scale - 10;
          } else if (s.type === 'polygon' && s.points && s.points.length > 0) {
            let minY = Infinity;
            let sumX = 0;
            for (const pt of s.points) {
              sumX += pt.x;
              if (pt.y < minY) minY = pt.y;
            }
            tagX = originX + (sumX / s.points.length) * scale;
            tagY = originY + minY * scale - 10;
          }
          const effEps = s.customEpsR ?? mat.epsR;
          const matTag = mat.isPec
            ? `${s.name} · ${mat.shortLabel} (Metal)`
            : `${s.name} · ${mat.shortLabel} (εr=${effEps.toFixed(1)})`;
          ctx.save();
          ctx.font = '700 10px "JetBrains Mono", monospace';
          const tw = ctx.measureText(matTag).width;
          ctx.fillStyle = 'rgba(2, 132, 199, 0.92)';
          ctx.beginPath();
          ctx.roundRect(tagX - tw * 0.5 - 6, Math.max(4, tagY - 12), tw + 12, 16, 4);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(matTag, tagX - tw * 0.5, Math.max(4, tagY - 12) + 11.5);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // 5. CPML Absorbing Boundary Strip Indicator
    if (showPml && domain.boundary === 'CPML' && domain.pmlCells > 0) {
      const pmlW = (domain.pmlCells / domain.nx) * drawW;
      const pmlH = (domain.pmlCells / domain.ny) * drawH;
      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.45)' : 'rgba(148, 163, 184, 0.35)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.strokeRect(originX + pmlW, originY + pmlH, drawW - pmlW * 2, drawH - pmlH * 2);
      ctx.setLineDash([]);
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = isLight ? 'rgba(71, 85, 105, 0.72)' : 'rgba(148, 163, 184, 0.65)';
      ctx.fillText(`CPML (${domain.pmlCells} cells)`, originX + 6, originY + 13);
      ctx.restore();
    }

    // 6. Huygens NTFF Far-Field Box
    if (ntffBox.enabled) {
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.1;
      const bx = originX + ntffBox.x * scale;
      const by = originY + ntffBox.y * scale;
      const bw = ntffBox.w * scale;
      const bh = ntffBox.h * scale;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.setLineDash([]);
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(34, 211, 238, 0.85)';
      ctx.fillText('NTFF HUYGENS BOX', bx + 4, by - 4);
      ctx.restore();
    }

    // 7. Ports & Sources
    for (const p of ports) {
      const x1 = originX + p.x1 * scale;
      const y1 = originY + p.y1 * scale;
      const x2 = originX + p.x2 * scale;
      const y2 = originY + p.y2 * scale;
      const col = p.active ? '#ef4444' : '#38bdf8';

      ctx.save();
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 3;
      if (p.kind === 'point' || Math.hypot(x2 - x1, y2 - y1) < 3) {
        ctx.beginPath();
        ctx.arc(x1, y1, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x1, y1, 3.2, 0, Math.PI * 2);
        ctx.arc(x2, y2, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp Port badge
      const lx = 0.5 * (x1 + x2) + 6;
      const ly = Math.min(y1, y2) - 6;
      const label = p.active
        ? `P${p.portNumber}${p.phaseDeg !== 0 ? ` (${Math.round(p.phaseDeg)}°)` : ''}`
        : `P${p.portNumber} RX`;
      ctx.font = '700 10px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = isLight ? 'rgba(255,255,255,0.9)' : 'rgba(15,23,42,0.88)';
      ctx.fillRect(lx - 3, ly - 10, tw + 6, 14);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.strokeRect(lx - 3, ly - 10, tw + 6, 14);
      ctx.fillStyle = col;
      ctx.fillText(label, lx, ly);
      ctx.restore();
    }

    // 8. Field Probes
    for (const pr of probes) {
      const px = originX + pr.x * scale;
      const py = originY + pr.y * scale;
      ctx.save();
      ctx.strokeStyle = pr.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.moveTo(px - 8, py);
      ctx.lineTo(px + 8, py);
      ctx.moveTo(px, py - 8);
      ctx.lineTo(px, py + 8);
      ctx.stroke();
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(pr.name).width;
      ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.84)' : 'rgba(2, 6, 23, 0.68)';
      ctx.fillRect(px + 7, py - 6.5, tw + 6, 13);
      ctx.fillStyle = pr.color;
      ctx.fillText(pr.name, px + 10, py + 3);
      ctx.restore();
    }

    // 9. Draft drawing / Ruler Measurement overlay
    if (draftOverlay) {
      const x1 = originX + draftOverlay.x1 * scale;
      const y1 = originY + draftOverlay.y1 * scale;
      const x2 = originX + draftOverlay.x2 * scale;
      const y2 = originY + draftOverlay.y2 * scale;
      ctx.save();
      if (draftOverlay.mode === 'measure') {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
        const distMm = Math.hypot(draftOverlay.x2 - draftOverlay.x1, draftOverlay.y2 - draftOverlay.y1);
        const distLam = distMm / lambda0Mm;
        const txt = `${distMm.toFixed(2)} mm (${distLam.toFixed(2)} λ₀)`;
        ctx.font = '700 11px "JetBrains Mono", monospace';
        const tw = ctx.measureText(txt).width;
        const mx = 0.5 * (x1 + x2) - tw * 0.5;
        const my = 0.5 * (y1 + y2) - 10;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fillRect(mx - 6, my - 13, tw + 12, 19);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1;
        ctx.strokeRect(mx - 6, my - 13, tw + 12, 19);
        ctx.fillStyle = '#fde68a';
        ctx.fillText(txt, mx, my);
      } else if (draftOverlay.mode === 'port') {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#38bdf8';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        if (activeTool === 'circle' || activeTool === 'ring') {
          const r = Math.hypot(x2 - x1, y2 - y1);
          ctx.beginPath();
          ctx.arc(x1, y1, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        }
      }
      ctx.restore();
    }

    // 10. Crisp Domain Border & Scale Bar
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(originX, originY, drawW, drawH);

    // Millimeter dimension ticks on top/left edge
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = isLight ? '#475569' : '#94a3b8';
    ctx.fillText(`0 mm`, originX, originY - 7);
    const wLabel = `${domain.widthMm} mm (λ₀ = ${lambda0Mm.toFixed(1)} mm)`;
    ctx.fillText(wLabel, originX + drawW - ctx.measureText(wLabel).width, originY - 7);

    ctx.restore();
  }, [
    renderTick,
    size,
    view,
    domain,
    shapes,
    ports,
    probes,
    ntffBox,
    selectedShapeId,
    fieldQuantity,
    colormap,
    fieldGain,
    showGeometry,
    showGrid,
    showPml,
    isLight,
    outerBg,
    domainBg,
    gridCol,
    borderCol,
    draftOverlay,
    activeTool,
    lambda0Mm,
  ]);

  // Mouse handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const mm = screenToMm(e.clientX, e.clientY);
    const sx = snapMm(mm.x);
    const sy = snapMm(mm.y);

    // Middle click or Alt+click -> Pan
    if (e.button === 1 || e.altKey) {
      dragRef.current = {
        mode: 'pan',
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        startMmX: sx,
        startMmY: sy,
        curMmX: sx,
        curMmY: sy,
        origPanX: view.panX,
        origPanY: view.panY,
      };
      return;
    }

    if (activeTool === 'select') {
      // Priority 1: Dragging a Point Field Probe (⊕)
      const hitPr = hitTestProbe(mm.x, mm.y);
      if (hitPr && onUpdateProbe) {
        dragRef.current = {
          mode: 'move_probe',
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startMmX: mm.x,
          startMmY: mm.y,
          curMmX: mm.x,
          curMmY: mm.y,
          origPanX: view.panX,
          origPanY: view.panY,
          origProbe: { ...hitPr },
          didMove: false,
        };
        return;
      }

      // Priority 2: Dragging a Port (P1, P2...)
      const hitPt = hitTestPort(mm.x, mm.y);
      if (hitPt && onUpdatePort) {
        dragRef.current = {
          mode: 'move_port',
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startMmX: mm.x,
          startMmY: mm.y,
          curMmX: mm.x,
          curMmY: mm.y,
          origPanX: view.panX,
          origPanY: view.panY,
          origPort: { ...hitPt },
          didMove: false,
        };
        return;
      }

      // Priority 3: Dragging a Geometry Shape
      const hit = hitTestShape(mm.x, mm.y);
      onSelectShape(hit ? hit.id : null);
      if (hit) {
        dragRef.current = {
          mode: 'move',
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startMmX: mm.x,
          startMmY: mm.y,
          curMmX: mm.x,
          curMmY: mm.y,
          origPanX: view.panX,
          origPanY: view.panY,
          origShape: JSON.parse(JSON.stringify(hit)),
          didMove: false,
        };
      } else {
        // Dragging empty background pans smoothly
        dragRef.current = {
          mode: 'pan',
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startMmX: sx,
          startMmY: sy,
          curMmX: sx,
          curMmY: sy,
          origPanX: view.panX,
          origPanY: view.panY,
        };
      }
      return;
    }

    if (activeTool === 'probe') {
      const colors = ['#38bdf8', '#f59e0b', '#22c55e', '#a855f7', '#fb7185'];
      onAddProbe({
        id: `pr-${Date.now()}`,
        name: `Probe ${probes.length + 1}`,
        x: Math.max(2, Math.min(domain.widthMm - 2, sx)),
        y: Math.max(2, Math.min(domain.heightMm - 2, sy)),
        color: colors[probes.length % colors.length],
      });
      return;
    }

    if (activeTool === 'measure' || activeTool === 'port' || activeTool === 'rect' || activeTool === 'circle' || activeTool === 'ring') {
      const mode = activeTool === 'measure' ? 'measure' : activeTool === 'port' ? 'port' : 'draw';
      dragRef.current = {
        mode,
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        startMmX: sx,
        startMmY: sy,
        curMmX: sx,
        curMmY: sy,
        origPanX: view.panX,
        origPanY: view.panY,
      };
      setDraftOverlay({ mode, x1: sx, y1: sy, x2: sx, y2: sy });
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const mm = screenToMm(e.clientX, e.clientY);
    if (mm.x >= 0 && mm.x <= domain.widthMm && mm.y >= 0 && mm.y <= domain.heightMm && solverRef.current) {
      const tel = solverRef.current.readInstantTelemetry(mm.x, mm.y);
      setCursorInfo({ xMm: mm.x, yMm: mm.y, ...tel });
    } else {
      setCursorInfo(null);
    }

    const d = dragRef.current;
    if (d.mode === 'none') return;

    if (d.mode === 'pan') {
      setView((v) => ({
        ...v,
        panX: d.origPanX + (e.clientX - d.startScreenX),
        panY: d.origPanY + (e.clientY - d.startScreenY),
      }));
      return;
    }

    if (d.mode === 'move_probe' && d.origProbe && onUpdateProbe) {
      const nx = Math.max(2, Math.min(domain.widthMm - 2, Number((d.origProbe.x + (mm.x - d.startMmX)).toFixed(2))));
      const ny = Math.max(2, Math.min(domain.heightMm - 2, Number((d.origProbe.y + (mm.y - d.startMmY)).toFixed(2))));
      if (Math.hypot(nx - d.origProbe.x, ny - d.origProbe.y) > 0.05) d.didMove = true;
      onUpdateProbe(d.origProbe.id, { x: nx, y: ny });
      return;
    }

    if (d.mode === 'move_port' && d.origPort && onUpdatePort) {
      const dxMm = Number((mm.x - d.startMmX).toFixed(2));
      const dyMm = Number((mm.y - d.startMmY).toFixed(2));
      if (Math.hypot(dxMm, dyMm) > 0.05) d.didMove = true;
      const clampX = (v: number) => Math.max(2, Math.min(domain.widthMm - 2, Number(v.toFixed(2))));
      const clampY = (v: number) => Math.max(2, Math.min(domain.heightMm - 2, Number(v.toFixed(2))));
      onUpdatePort(
        d.origPort.id,
        {
          x1: clampX(d.origPort.x1 + dxMm),
          y1: clampY(d.origPort.y1 + dyMm),
          x2: clampX(d.origPort.x2 + dxMm),
          y2: clampY(d.origPort.y2 + dyMm),
        },
        false
      );
      return;
    }

    if (d.mode === 'move' && d.origShape) {
      const dxMm = snapMm(mm.x - d.startMmX);
      const dyMm = snapMm(mm.y - d.startMmY);
      if (Math.abs(dxMm) > 1e-6 || Math.abs(dyMm) > 1e-6) {
        d.didMove = true;
      }
      const s = d.origShape;
      if (s.type === 'rect') {
        onUpdateShape(s.id, { x: Number(((s.x ?? 0) + dxMm).toFixed(2)), y: Number(((s.y ?? 0) + dyMm).toFixed(2)) }, false);
      } else if (s.type === 'circle' || s.type === 'ring') {
        onUpdateShape(s.id, { cx: Number(((s.cx ?? 0) + dxMm).toFixed(2)), cy: Number(((s.cy ?? 0) + dyMm).toFixed(2)) }, false);
      } else if (s.type === 'polygon' && s.points) {
        onUpdateShape(
          s.id,
          { points: s.points.map((pt) => ({ x: Number((pt.x + dxMm).toFixed(2)), y: Number((pt.y + dyMm).toFixed(2)) })) },
          false
        );
      }
      return;
    }

    if (d.mode === 'draw' || d.mode === 'measure' || d.mode === 'port') {
      const sx = snapMm(mm.x);
      const sy = snapMm(mm.y);
      d.curMmX = sx;
      d.curMmY = sy;
      setDraftOverlay({ mode: d.mode, x1: d.startMmX, y1: d.startMmY, x2: sx, y2: sy });
    }
  };

  const handleMouseUp = () => {
    const d = dragRef.current;
    if (d.mode === 'move_port' && d.origPort && onUpdatePort) {
      if (d.didMove) {
        onUpdatePort(d.origPort.id, {}, true);
      }
    } else if (d.mode === 'move' && d.origShape) {
      // Commit history snapshot & trigger auto-reset only when the shape actually moved!
      if (d.didMove) {
        const cur = shapes.find((s) => s.id === d.origShape!.id);
        if (cur) onUpdateShape(cur.id, {}, true);
      }
    } else if (d.mode === 'draw') {
      const x1 = Math.min(d.startMmX, d.curMmX);
      const y1 = Math.min(d.startMmY, d.curMmY);
      const w = Math.abs(d.curMmX - d.startMmX);
      const h = Math.abs(d.curMmY - d.startMmY);
      const mat = MATERIALS[activeMaterial];
      if (activeTool === 'rect' && w >= 1 && h >= 1) {
        onAddShape({
          id: `sh-${Date.now()}`,
          name: `${mat.shortLabel} Rect`,
          type: 'rect',
          materialId: activeMaterial,
          x: Number(x1.toFixed(2)),
          y: Number(y1.toFixed(2)),
          w: Number(w.toFixed(2)),
          h: Number(h.toFixed(2)),
        });
      } else if ((activeTool === 'circle' || activeTool === 'ring') && Math.hypot(w, h) >= 1.5) {
        const r = Number(Math.hypot(d.curMmX - d.startMmX, d.curMmY - d.startMmY).toFixed(2));
        onAddShape({
          id: `sh-${Date.now()}`,
          name: activeTool === 'ring' ? `${mat.shortLabel} Split Ring` : `${mat.shortLabel} Cylinder`,
          type: activeTool,
          materialId: activeMaterial,
          cx: d.startMmX,
          cy: d.startMmY,
          r,
          innerR: activeTool === 'ring' ? Number((r * 0.72).toFixed(2)) : undefined,
          gapAngleDeg: activeTool === 'ring' ? 0 : undefined,
          gapWidthDeg: activeTool === 'ring' ? 20 : undefined,
        });
      }
    } else if (d.mode === 'port') {
      const isPt = Math.hypot(d.curMmX - d.startMmX, d.curMmY - d.startMmY) < 1.5;
      onAddPort({
        id: `p-${Date.now()}`,
        name: `Port ${ports.length + 1}`,
        kind: isPt ? 'point' : 'line',
        x1: d.startMmX,
        y1: d.startMmY,
        x2: isPt ? d.startMmX : d.curMmX,
        y2: isPt ? d.startMmY : d.curMmY,
        active: ports.length === 0,
        portNumber: ports.length + 1,
        z0: 50,
        amplitude: ports.length === 0 ? 1.0 : 0,
        phaseDeg: 0,
        waveform: 'cw',
        modeProfile: 'uniform',
      });
    }

    dragRef.current.mode = 'none';
    if (d.mode !== 'measure') {
      setDraftOverlay(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const mm = screenToMm(e.clientX, e.clientY);
    const hitPr = hitTestProbe(mm.x, mm.y);
    if (hitPr && onUpdateProbe) {
      const nextName = window.prompt(
        lang === 'tr' ? 'Prob için yeni isim yazın:' : 'Rename field probe:',
        hitPr.name
      );
      if (nextName && nextName.trim()) {
        onUpdateProbe(hitPr.id, { name: nextName.trim() });
      }
      return;
    }
    const hitPt = hitTestPort(mm.x, mm.y);
    if (hitPt && onUpdatePort) {
      const nextName = window.prompt(
        lang === 'tr' ? `Port P${hitPt.portNumber} için yeni isim yazın:` : `Rename Port P${hitPt.portNumber}:`,
        hitPt.name
      );
      if (nextName && nextName.trim()) {
        onUpdatePort(hitPt.id, { name: nextName.trim() }, false);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setView((v) => ({
      ...v,
      zoom: Math.max(0.55, Math.min(4.5, v.zoom * factor)),
    }));
  };

  const fieldLabel: Record<FieldQuantity, string> = {
    Ez: domain.polarization === 'TMz' ? 'Ez (V/m)' : 'Hz (A/m)',
    E_mag: domain.polarization === 'TMz' ? '|Ez| (V/m)' : '|Hz| (A/m)',
    H_mag: domain.polarization === 'TMz' ? 'η₀|H| (V/m)' : '|E| (V/m)',
    Poynting: '⟨|S|⟩ Poynting',
    Intensity: 'RMS |E|',
    dB: 'Power (dB)',
  };

  return (
    <div ref={containerRef} className="relative flex-1 w-full h-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        style={{ width: size.w, height: size.h }}
        className={`block ${
          activeTool === 'select'
            ? 'cursor-default'
            : activeTool === 'measure'
            ? 'cursor-crosshair'
            : 'cursor-crosshair'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onMouseLeave={() => {
          setCursorInfo(null);
          if (dragRef.current.mode !== 'measure') dragRef.current.mode = 'none';
        }}
        onWheel={handleWheel}
      />

      {/* Top-Left Zoom Fit, P1/P2 Guide & Move-Ports-Here Control */}
      <div className="absolute top-3 left-3 flex items-center gap-1.5 flex-wrap max-w-[75%]">
        <button
          type="button"
          onClick={() => setView({ zoom: 1, panX: 0, panY: 0 })}
          className={`px-2 py-1 rounded text-[11px] font-mono font-semibold flex items-center gap-1 border shadow-sm transition cursor-pointer ${
            isLight
              ? 'bg-white/90 hover:bg-white text-slate-700 border-slate-300'
              : 'bg-slate-900/85 hover:bg-slate-800 text-slate-200 border-slate-700'
          }`}
          title={lang === 'tr' ? 'Görünümü Sığdır' : 'Reset Zoom & Pan'}
        >
          <Maximize2 className="w-3 h-3" />
          {Math.round(view.zoom * 100)}%
        </button>
        <span
          className={`px-2 py-1 rounded text-[11px] font-mono border ${
            isLight
              ? 'bg-white/85 text-slate-600 border-slate-300'
              : 'bg-slate-900/80 text-slate-300 border-slate-700/80'
          }`}
        >
          {domain.polarization} · {domain.nx}×{domain.ny} · {domain.boundary}
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-semibold border ${
            isLight
              ? 'bg-white/90 text-slate-700 border-slate-300'
              : 'bg-slate-900/85 text-slate-200 border-slate-700'
          }`}
        >
          <span>{lang === 'tr' ? 'Port vs Prob' : 'Ports vs Probes'}</span>
          <InfoTip
            theme={theme}
            title={lang === 'tr' ? 'Port (P1/P2) ile Prob (⊕) Farkı Nedir?' : 'What Is the Difference Between Ports & Probes?'}
            text={
              lang === 'tr'
                ? 'PORTLAR (Düz çizgiler — P1 kırmızı kaynak, P2 mavi alıcı): 50 Ω RF giriş/çıkış uçlarıdır. Sağdaki VNA sekmesi (GOOD MATCH, VSWR, S₁₁, S₂₁, Smith Chart) her zaman PORTLARDAN ölçülür. PROBLAR (⊕ artı işaretli noktalar): Dalgayı bozmayan pasif alan sensörleridir — onların grafiği "Prob / Scope" sekmesinde görünür.'
                : 'PORTS (Solid lines — Red P1 TX, Blue P2 RX): 50 Ω RF terminals. Everything in the VNA tab (GOOD MATCH, VSWR, S₁₁, S₂₁, Smith Chart) is measured at PORTS. PROBES (⊕ crosshairs): Passive point field sensors whose E(t) waveforms appear in the Scope tab.'
            }
          />
        </span>
        {view.zoom > 1.15 && onMovePortsToView && (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const { scale, originX, originY } = getLayoutRect();
                const x1 = Math.max(0, (0 - originX) / scale);
                const y1 = Math.max(0, (0 - originY) / scale);
                const x2 = Math.min(domain.widthMm, (size.w - originX) / scale);
                const y2 = Math.min(domain.heightMm, (size.h - originY) / scale);
                onMovePortsToView({ x1, y1, x2, y2 });
              }}
              className="px-2.5 py-1 rounded text-[11px] font-bold bg-teal-600 hover:bg-teal-500 text-white border border-teal-400/60 shadow-md flex items-center gap-1 cursor-pointer transition"
            >
              <Crosshair className="w-3.5 h-3.5" />
              {lang === 'tr' ? "P1/P2'yi Buraya Taşı" : 'Move P1/P2 Here'}
            </button>
            <InfoTip
              theme={theme}
              title={lang === 'tr' ? 'Buna Basarsanız Ne Görürsünüz?' : 'What Happens When You Click This?'}
              text={
                lang === 'tr'
                  ? 'P1 (kaynak) ve P2 (alıcı) şu an yakınlaştırdığınız bölgedeki bakır izlerin üzerine otomatik yerleşir; dalga simülasyonu ve sağdaki VNA S-parametre grafiği bu bölge için hemen yeniden hesaplanır.'
                  : 'Snaps P1 (source) and P2 (receiver) directly onto the copper traces inside your zoomed view, then immediately re-runs the wave simulation and VNA sweep for this area.'
              }
            />
          </div>
        )}
      </div>

      {/* Top-Center Live VNA / Worker Progress HUD (Non-blocking!) */}
      {vnaProgress?.active && (
        <div
          className={`absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg border shadow-lg backdrop-blur-md flex items-center gap-2.5 text-[11px] font-mono z-20 pointer-events-none ${
            isLight
              ? 'bg-white/95 border-sky-300 text-slate-800'
              : 'bg-slate-900/92 border-sky-500/50 text-slate-100'
          }`}
        >
          <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin flex-shrink-0" />
          <div className="flex flex-col gap-0.5 min-w-[160px]">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="font-semibold truncate">
                {lang === 'tr' ? vnaProgress.stageTr : vnaProgress.stageEn}
              </span>
              <span className="font-bold text-sky-400">{Math.round(vnaProgress.pct)}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-500/25 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-[width] duration-100"
                style={{ width: `${Math.max(4, Math.min(100, vnaProgress.pct))}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Top-Right Live Cursor Field Telemetry HUD */}
      {cursorInfo && (
        <div
          className={`absolute top-3 right-3 px-2.5 py-1.5 rounded border text-[11px] font-mono shadow-sm pointer-events-none ${
            isLight
              ? 'bg-white/92 text-slate-800 border-slate-300'
              : 'bg-slate-900/88 text-slate-200 border-slate-700'
          }`}
        >
          <span className="text-sky-500 font-semibold">
            ({cursorInfo.xMm.toFixed(1)}, {cursorInfo.yMm.toFixed(1)}) mm
          </span>
          <span className="mx-1.5 opacity-40">|</span>
          <span>{cursorInfo.isPec ? 'PEC' : `εr=${cursorInfo.epsR.toFixed(2)}`}</span>
          <span className="mx-1.5 opacity-40">|</span>
          <span>
            {domain.polarization === 'TMz' ? 'Ez' : 'Hz'}={cursorInfo.ez.toFixed(3)}
          </span>
        </div>
      )}

      {/* Bottom-Left Scientific Colorbar + Plain-Language Legend */}
      <div
        className={`absolute bottom-3 left-3 px-2.5 py-1.5 rounded border shadow-sm backdrop-blur-sm max-w-[245px] ${
          isLight
            ? 'bg-white/90 border-slate-300 text-slate-700'
            : 'bg-slate-900/85 border-slate-700 text-slate-200'
        }`}
      >
        <div className="flex items-center justify-between text-[10px] font-mono mb-1 gap-4">
          <span className="font-semibold">{fieldLabel[fieldQuantity]}</span>
          <span className="opacity-70">
            {fieldQuantity === 'Ez' ? '−  0  +' : fieldQuantity === 'dB' ? '−40 → 0 dB' : '0 → Max'}
          </span>
        </div>
        <div
          className="w-full h-2 rounded-sm border border-black/15"
          style={{ background: colormapGradientCss(colormap, isLight) }}
        />
        <div className="text-[9.5px] opacity-75 mt-1 leading-tight">
          {fieldQuantity === 'Ez'
            ? lang === 'tr'
              ? 'Kırmızı/Mavi = Dalganın anlık tepesi (+) ve çukuru (−)'
              : 'Red/Blue = Instant wave crests (+) & troughs (−)'
            : fieldQuantity === 'E_mag'
            ? lang === 'tr'
              ? 'Parlak alan = Elektrik alanın en güçlü olduğu yerler'
              : 'Bright = Strongest electric field intensity'
            : fieldQuantity === 'H_mag'
            ? lang === 'tr'
              ? 'Parlak alan = Manyetik alan / akım yoğunluğu'
              : 'Bright = Strongest magnetic field / current'
            : fieldQuantity === 'Poynting'
            ? lang === 'tr'
              ? 'Parlak alan = Enerjinin aktığı güç yolu'
              : 'Bright = Direction & strength of energy flow'
            : fieldQuantity === 'Intensity'
            ? lang === 'tr'
              ? 'Zaman ortalaması = Sıcak noktalar (duran dalga)'
              : 'Time-averaged hotspots (standing wave)'
            : lang === 'tr'
            ? 'Logaritmik dB = Zayıf sızıntıları bile görünür yapar'
            : 'Log dB scale = Reveals even faint leakage'}
        </div>
      </div>

      {/* Bottom-Right Live Phased Array Beam-Steering HUD (zero overlap with bottom-left colorbar) */}
      {phasedArray?.enabled && (
        <div
          className={`absolute bottom-3 right-3 px-3 py-1.5 rounded-lg border shadow-lg backdrop-blur-md flex items-center gap-2.5 whitespace-nowrap ${
            isLight
              ? 'bg-white/95 border-sky-300 text-slate-800'
              : 'bg-slate-900/92 border-sky-500/40 text-slate-100'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-500">
            <Compass className="w-3.5 h-3.5" />
            <span>{lang === 'tr' ? 'Huzme' : 'Beam Steer'}</span>
          </div>
          <input
            type="range"
            min={-55}
            max={55}
            step={1}
            value={phasedArray.steeringDeg}
            onChange={(e) => onSteeringChange(Number(e.target.value))}
            className="w-28 accent-sky-500 cursor-pointer"
          />
          <span className="font-mono text-xs font-bold min-w-[38px] text-right">
            {phasedArray.steeringDeg > 0 ? `+${phasedArray.steeringDeg}°` : `${phasedArray.steeringDeg}°`}
          </span>
          <span className="text-[10.5px] font-mono opacity-80 border-l border-slate-500/30 pl-2">
            Δφ={Math.round(-360 * phasedArray.spacingLambda * Math.sin((phasedArray.steeringDeg * Math.PI) / 180))}°
          </span>
        </div>
      )}

      {/* Bottom-Right Quick Real-World Interactive Toggles (ESP32 Keepout, LoRa Hand/Case, GSM Battery, WR-90 Cutoff!) */}
      {!phasedArray?.enabled && quickActions && quickActions.length > 0 && onQuickAction && (
        <div
          className={`absolute bottom-3 right-3 px-2 py-1.5 rounded-lg border shadow-lg backdrop-blur-md flex items-center gap-1.5 flex-wrap justify-end max-w-[68%] ${
            isLight
              ? 'bg-white/94 border-slate-300 text-slate-800'
              : 'bg-slate-900/90 border-slate-700 text-slate-100'
          }`}
        >
          {quickActions.map((act, idx) => {
            const targetShape = act.shapeId ? shapes.find((s) => s.id === act.shapeId) : null;
            const isToggle = act.actionType === 'setShapeVisible' && targetShape;
            const isOn = isToggle ? targetShape.visible !== false : false;
            const isFreqMatch = act.actionType === 'setFreq' && typeof act.value === 'number' && Math.abs(domain.freqGHz - act.value) < 0.03;

            const handleClick = () => {
              if (isToggle && act.shapeId) {
                onQuickAction({ ...act, visible: !isOn });
              } else {
                onQuickAction(act);
              }
            };

            return (
              <button
                key={idx}
                type="button"
                onClick={handleClick}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap border ${
                  isOn
                    ? 'bg-red-600 hover:bg-red-500 text-white border-red-400 shadow-sm'
                    : isFreqMatch
                    ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                    : isLight
                    ? 'bg-slate-100 hover:bg-sky-50 text-slate-800 border-slate-300'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-600'
                }`}
              >
                {isToggle ? (isOn ? '✓ ' : '+ ') : ''}
                {lang === 'tr' ? act.labelTr : act.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
