import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Loader2, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { MATERIALS } from '../data/materials';
import { CanvasSurfaceColors } from '../data/themes';
import { colormapGradientCss, getColormapLut } from '../engine/colormaps';
import { FIELD_META, getScalarArray, sampleFieldAtPoint } from '../engine/femSolvers';
import { isPointInShape } from '../engine/geometry';
import { WebGL2DFemRenderer } from '../engine/webgl2d';
import type { SolveProgressState } from '../engine/workerClient';
import {
  CadShape,
  CanvasTool,
  ColormapId,
  FemMesh,
  FemScene,
  FemSolution,
  FieldDisplayKey,
  Language,
  LineProbe,
  MaterialId,
} from '../types/fem';

export interface PointPin {
  id: string;
  x: number;
  y: number;
}

interface FemCanvasProps {
  scene: FemScene;
  mesh: FemMesh;
  solution: FemSolution;
  solveProgress: SolveProgressState;
  activeField: FieldDisplayKey;
  activeModeIdx: number;
  colormap: ColormapId;
  canvasColors: CanvasSurfaceColors;
  lang: Language;
  tool: CanvasTool;
  drawMaterial: MaterialId;
  selectedShapeId: string | null;
  showHeatmap: boolean;
  showMesh: boolean;
  showContours: boolean;
  showVectors: boolean;
  showDeformed: boolean;
  deformMultiplier: number;
  animateModal: boolean;
  lineProbe: LineProbe | null;
  pointPins: PointPin[];
  onSelectShape: (id: string | null) => void;
  onUpdateShape: (id: string, patch: Partial<CadShape>, commitSolve: boolean) => void;
  onAddShape: (shape: CadShape) => void;
  onUpdateLineProbe: (probe: LineProbe) => void;
  onAddPointPin: (x: number, y: number) => void;
  onRendererReady?: (label: string) => void;
  onHoverChange?: (info: { x: number; y: number; val: number | null; material: string | null } | null) => void;
}

function formatTick(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const a = Math.abs(val);
  if (a === 0) return '0';
  if (a >= 1e5 || a < 1e-2) return val.toExponential(2);
  if (a >= 100) return val.toFixed(1);
  if (a >= 1) return val.toFixed(2);
  return val.toFixed(3);
}

export const FemCanvas: React.FC<FemCanvasProps> = ({
  scene,
  mesh,
  solution,
  solveProgress,
  activeField,
  activeModeIdx,
  colormap,
  canvasColors,
  lang,
  tool,
  drawMaterial,
  selectedShapeId,
  showHeatmap,
  showMesh,
  showContours,
  showVectors,
  showDeformed,
  deformMultiplier,
  animateModal,
  lineProbe,
  pointPins,
  onSelectShape,
  onUpdateShape,
  onAddShape,
  onUpdateLineProbe,
  onAddPointPin,
  onRendererReady,
  onHoverChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const glRendererRef = useRef<WebGL2DFemRenderer | null>(null);
  const fallbackOffscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [webglReady, setWebglReady] = useState(false);
  const [size, setSize] = useState({ w: 800, h: 560 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; val: number | null; mat: string | null } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  const dragStateRef = useRef<{
    kind: 'pan' | 'move_shape' | 'draw_shape' | 'line_probe' | 'probe_a' | 'probe_b';
    startClientX: number;
    startClientY: number;
    startWorldX: number;
    startWorldY: number;
    startPanX: number;
    startPanY: number;
    shapeId?: string;
    origShape?: CadShape;
  } | null>(null);

  const modalPhaseRef = useRef(0);

  // Initialize hardware WebGL 2D renderer once on mount
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    if (!glCanvas) return;
    const renderer = WebGL2DFemRenderer.create(glCanvas);
    if (renderer) {
      glRendererRef.current = renderer;
      setWebglReady(true);
      onRendererReady?.(renderer.rendererLabel);
    } else {
      setWebglReady(false);
      onRendererReady?.('Canvas 2D');
    }
    return () => {
      renderer?.dispose();
      glRendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset camera on domain change
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [scene.width, scene.height, scene.physics]);

  // Observe viewport size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        const h = Math.max(200, Math.floor(entry.contentRect.height));
        setSize({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute scalar range
  const { scalarArr, minVal, maxVal } = useMemo(() => {
    const arr = getScalarArray(solution, activeField, activeModeIdx);
    if (!arr || arr.length === 0) return { scalarArr: null, minVal: 0, maxVal: 1 };
    let mn = Infinity;
    let mx = -Infinity;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (!Number.isFinite(v)) continue;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    if (!Number.isFinite(mn) || !Number.isFinite(mx)) return { scalarArr: arr, minVal: 0, maxVal: 1 };
    if (Math.abs(mx - mn) < 1e-18) mx = mn + 1;
    if (colormap === 'rdbu' && mn < 0 && mx > 0) {
      const absMax = Math.max(Math.abs(mn), Math.abs(mx));
      mn = -absMax;
      mx = absMax;
    }
    return { scalarArr: arr, minVal: mn, maxVal: mx };
  }, [solution, activeField, activeModeIdx, colormap]);

  // Upload mesh + active scalar/displacement buffers to GPU VRAM whenever mesh/solution/field/mode changes
  useEffect(() => {
    const renderer = glRendererRef.current;
    if (!renderer) return;
    const isModal = solution.physics === 'modal' && solution.modes && solution.modes.length > 0;
    const dispUx = isModal
      ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].ux
      : solution.ux;
    const dispUy = isModal
      ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].uy
      : solution.uy;
    renderer.uploadMesh(mesh, scalarArr, dispUx, dispUy);
  }, [mesh, solution, scalarArr, activeModeIdx, webglReady]);

  // Upload GPU Colormap LUT texture when colormap or theme changes
  useEffect(() => {
    const renderer = glRendererRef.current;
    if (!renderer) return;
    renderer.setColormap(colormap, canvasColors.isLightPaper);
  }, [colormap, canvasColors.isLightPaper, webglReady]);

  const getTransform = useCallback(() => {
    const padX = 56;
    const padY = 42;
    const availW = Math.max(100, size.w - padX * 2 - 58);
    const availH = Math.max(100, size.h - padY * 2);
    const baseScale = Math.min(availW / Math.max(scene.width, 1e-6), availH / Math.max(scene.height, 1e-6));
    const scale = baseScale * zoom;
    const cx = (size.w - 48) * 0.5 + pan.x;
    const cy = size.h * 0.5 + pan.y;
    const ox = cx - scene.width * 0.5 * scale;
    const oy = cy + scene.height * 0.5 * scale;
    return { scale, ox, oy };
  }, [size.w, size.h, scene.width, scene.height, zoom, pan.x, pan.y]);

  const worldToScreen = useCallback(
    (wx: number, wy: number) => {
      const { scale, ox, oy } = getTransform();
      return { sx: ox + wx * scale, sy: oy - wy * scale };
    },
    [getTransform]
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number) => {
      const { scale, ox, oy } = getTransform();
      return { wx: (sx - ox) / scale, wy: (oy - sy) / scale };
    },
    [getTransform]
  );

  const renderFrame = useCallback(
    (phaseSin: number) => {
      const overlay = overlayCanvasRef.current;
      if (!overlay) return;
      const ctx = overlay.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = size.w;
      const ch = size.h;
      if (overlay.width !== Math.floor(cw * dpr) || overlay.height !== Math.floor(ch * dpr)) {
        overlay.width = Math.floor(cw * dpr);
        overlay.height = Math.floor(ch * dpr);
      }

      const { scale, ox, oy } = getTransform();
      const invUnit = 1 / mesh.unitScale;

      const isModal = solution.physics === 'modal' && solution.modes && solution.modes.length > 0;
      const isDeformActive =
        (isModal && showDeformed) ||
        (solution.physics === 'structural' && showDeformed && !!solution.ux && !!solution.uy);

      const dispUx = isModal
        ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].ux
        : solution.ux;
      const dispUy = isModal
        ? solution.modes![Math.min(activeModeIdx, solution.modes!.length - 1)].uy
        : solution.uy;

      const effDeformFactor = isDeformActive
        ? (solution.autoDeformScale ?? 1) * deformMultiplier * (isModal ? phaseSin : 1.0)
        : 0;

      // 1. Hardware WebGL GPU Pass (Scalar Heatmap + Delaunay Wireframe at Native HiDPI!)
      const glRenderer = glRendererRef.current;
      if (glRenderer) {
        glRenderer.render({
          widthCss: cw,
          heightCss: ch,
          dpr,
          originX: ox,
          originY: oy,
          scale,
          deformFactor: effDeformFactor,
          minVal,
          maxVal,
          showHeatmap,
          showMesh,
          isLightPaper: canvasColors.isLightPaper,
        });
      }

      // 2. Crisp Transparent 2D Vector Overlay Pass (Contours, Vectors, CAD Outlines, Badges, A──B)
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      const domLeft = ox;
      const domTop = oy - scene.height * scale;
      const domW = scene.width * scale;
      const domH = scene.height * scale;

      const nC = mesh.numCornerNodes;
      const sxArr = new Float32Array(nC);
      const syArr = new Float32Array(nC);
      const sxOrig = new Float32Array(nC);
      const syOrig = new Float32Array(nC);

      for (let i = 0; i < nC; i++) {
        const wx0 = mesh.x[i] * invUnit;
        const wy0 = mesh.y[i] * invUnit;
        sxOrig[i] = ox + wx0 * scale;
        syOrig[i] = oy - wy0 * scale;
        if (effDeformFactor !== 0 && dispUx && dispUy) {
          sxArr[i] = ox + (wx0 + dispUx[i] * effDeformFactor * invUnit) * scale;
          syArr[i] = oy - (wy0 + dispUy[i] * effDeformFactor * invUnit) * scale;
        } else {
          sxArr[i] = sxOrig[i];
          syArr[i] = syOrig[i];
        }
      }

      // If heatmap is OFF (or WebGL unavailable fallback), paint material shading or fallback heatmap
      if (!showHeatmap) {
        for (let t = 0; t < mesh.numTris; t++) {
          const a = mesh.triCorners[t * 3];
          const b = mesh.triCorners[t * 3 + 1];
          const c = mesh.triCorners[t * 3 + 2];
          ctx.fillStyle = MATERIALS[mesh.triMaterial[t]].color;
          ctx.beginPath();
          ctx.moveTo(sxArr[a], syArr[a]);
          ctx.lineTo(sxArr[b], syArr[b]);
          ctx.lineTo(sxArr[c], syArr[c]);
          ctx.closePath();
          ctx.fill();
        }
      } else if (!glRenderer && scalarArr && mesh.numTris > 0) {
        // Software fallback only if browser has zero WebGL support
        const rw = Math.min(cw, 560);
        const rh = Math.max(120, Math.round((rw * ch) / cw));
        const rxScale = rw / cw;
        const ryScale = rh / ch;
        if (!fallbackOffscreenRef.current) fallbackOffscreenRef.current = document.createElement('canvas');
        const off = fallbackOffscreenRef.current;
        if (off.width !== rw || off.height !== rh) {
          off.width = rw;
          off.height = rh;
        }
        const octx = off.getContext('2d');
        if (octx) {
          const img = octx.createImageData(rw, rh);
          const data = img.data;
          const lut = getColormapLut(colormap, canvasColors.isLightPaper);
          const invRange = 1 / Math.max(maxVal - minVal, 1e-24);
          for (let t = 0; t < mesh.numTris; t++) {
            const a = mesh.triCorners[t * 3];
            const b = mesh.triCorners[t * 3 + 1];
            const c = mesh.triCorners[t * 3 + 2];
            const x0 = sxArr[a] * rxScale, y0 = syArr[a] * ryScale;
            const x1 = sxArr[b] * rxScale, y1 = syArr[b] * ryScale;
            const x2 = sxArr[c] * rxScale, y2 = syArr[c] * ryScale;
            const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
            const maxX = Math.min(rw - 1, Math.ceil(Math.max(x0, x1, x2)));
            const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
            const maxY = Math.min(rh - 1, Math.ceil(Math.max(y0, y1, y2)));
            const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
            if (Math.abs(denom) < 1e-8) continue;
            const invDenom = 1 / denom;
            const v0 = (scalarArr[a] - minVal) * invRange;
            const v1 = (scalarArr[b] - minVal) * invRange;
            const v2 = (scalarArr[c] - minVal) * invRange;
            for (let py = minY; py <= maxY; py++) {
              const pyc = py + 0.5 - y2;
              for (let px = minX; px <= maxX; px++) {
                const pxc = px + 0.5 - x2;
                const l0 = ((y1 - y2) * pxc + (x2 - x1) * pyc) * invDenom;
                if (l0 < -0.002) continue;
                const l1 = ((y2 - y0) * pxc + (x0 - x2) * pyc) * invDenom;
                if (l1 < -0.002) continue;
                const l2 = 1 - l0 - l1;
                if (l2 < -0.002) continue;
                const norm = Math.max(0, Math.min(1, l0 * v0 + l1 * v1 + l2 * v2));
                const ci = ((norm * 255) | 0) * 3;
                const pi = (py * rw + px) * 4;
                data[pi] = lut[ci]; data[pi + 1] = lut[ci + 1]; data[pi + 2] = lut[ci + 2]; data[pi + 3] = 242;
              }
            }
          }
          octx.putImageData(img, 0, 0);
          ctx.drawImage(off, 0, 0, cw, ch);
        }
        if (showMesh) {
          ctx.strokeStyle = canvasColors.isLightPaper ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.18)';
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          for (let t = 0; t < mesh.numTris; t++) {
            const a = mesh.triCorners[t * 3], b = mesh.triCorners[t * 3 + 1], c = mesh.triCorners[t * 3 + 2];
            ctx.moveTo(sxArr[a], syArr[a]); ctx.lineTo(sxArr[b], syArr[b]); ctx.lineTo(sxArr[c], syArr[c]); ctx.closePath();
          }
          ctx.stroke();
        }
      }

      // Undeformed ghost boundary when deformed
      if (isDeformActive && Math.abs(effDeformFactor) > 1e-12) {
        ctx.strokeStyle = canvasColors.isLightPaper
          ? 'rgba(100, 116, 139, 0.38)'
          : 'rgba(148, 163, 184, 0.30)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        for (const e of mesh.boundaryEdges) {
          ctx.moveTo(sxOrig[e.n0], syOrig[e.n0]);
          ctx.lineTo(sxOrig[e.n1], syOrig[e.n1]);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Marching-Triangles Iso-Contours
      if (showContours && scalarArr && mesh.numTris > 0) {
        const numLevels = 14;
        ctx.strokeStyle = canvasColors.isLightPaper
          ? 'rgba(15, 23, 42, 0.55)'
          : 'rgba(255, 255, 255, 0.52)';
        ctx.lineWidth = 1.05;
        ctx.beginPath();

        const contourArr =
          solution.physics === 'magnetostatics' && solution.scalars.az
            ? solution.scalars.az
            : scalarArr;
        let cMin = minVal;
        let cMax = maxVal;
        if (contourArr !== scalarArr) {
          cMin = Infinity;
          cMax = -Infinity;
          for (let i = 0; i < contourArr.length; i++) {
            if (contourArr[i] < cMin) cMin = contourArr[i];
            if (contourArr[i] > cMax) cMax = contourArr[i];
          }
        }
        const spanC = cMax - cMin;
        if (spanC > 1e-22) {
          const ptsX = [0, 0, 0];
          const ptsY = [0, 0, 0];
          for (let lvl = 1; lvl <= numLevels; lvl++) {
            const iso = cMin + (lvl / (numLevels + 1)) * spanC;
            for (let t = 0; t < mesh.numTris; t++) {
              const a = mesh.triCorners[t * 3];
              const b = mesh.triCorners[t * 3 + 1];
              const c = mesh.triCorners[t * 3 + 2];
              const va = contourArr[a], vb = contourArr[b], vc = contourArr[c];
              if ((va < iso && vb < iso && vc < iso) || (va > iso && vb > iso && vc > iso)) continue;
              let cnt = 0;
              const checkEdge = (i1: number, i2: number, v1: number, v2: number) => {
                if ((v1 <= iso && v2 > iso) || (v2 <= iso && v1 > iso)) {
                  const frac = (iso - v1) / (v2 - v1);
                  ptsX[cnt] = sxArr[i1] + frac * (sxArr[i2] - sxArr[i1]);
                  ptsY[cnt] = syArr[i1] + frac * (syArr[i2] - syArr[i1]);
                  cnt++;
                }
              };
              checkEdge(a, b, va, vb);
              checkEdge(b, c, vb, vc);
              checkEdge(c, a, vc, va);
              if (cnt === 2) {
                ctx.moveTo(ptsX[0], ptsY[0]);
                ctx.lineTo(ptsX[1], ptsY[1]);
              }
            }
          }
        }
        ctx.stroke();
      }

      // Vector Field Arrows
      if (showVectors && solution.vectorField) {
        const { vx, vy } = solution.vectorField;
        let maxMag = 0;
        for (let i = 0; i < nC; i++) {
          const m = Math.hypot(vx[i], vy[i]);
          if (m > maxMag) maxMag = m;
        }
        if (maxMag > 1e-24) {
          const spacingPx = 30;
          const occupied = new Set<string>();
          ctx.strokeStyle = canvasColors.isLightPaper
            ? 'rgba(15, 23, 42, 0.78)'
            : 'rgba(248, 250, 252, 0.85)';
          ctx.fillStyle = ctx.strokeStyle;
          ctx.lineWidth = 1.25;

          for (let i = 0; i < nC; i++) {
            const px = sxArr[i];
            const py = syArr[i];
            const key = `${Math.floor(px / spacingPx)}_${Math.floor(py / spacingPx)}`;
            if (occupied.has(key)) continue;
            const mag = Math.hypot(vx[i], vy[i]);
            if (mag < maxMag * 0.03) continue;
            occupied.add(key);

            const ux = vx[i] / mag;
            const uy = -vy[i] / mag;
            const len = 7 + 12 * Math.pow(mag / maxMag, 0.45);
            const x2 = px + ux * len;
            const y2 = py + uy * len;

            ctx.beginPath();
            ctx.moveTo(px - ux * len * 0.3, py - uy * len * 0.3);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            const ah = 4.2;
            const angle = Math.atan2(uy, ux);
            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - ah * Math.cos(angle - 0.5), y2 - ah * Math.sin(angle - 0.5));
            ctx.lineTo(x2 - ah * Math.cos(angle + 0.5), y2 - ah * Math.sin(angle + 0.5));
            ctx.closePath();
            ctx.fill();
          }
        }
      }

      // CAD Geometry Outlines & Badges
      if (!isDeformActive) {
        for (const s of scene.shapes) {
          const isSel = s.id === selectedShapeId;
          const mat = MATERIALS[s.material];

          ctx.save();
          ctx.lineWidth = isSel ? 2.4 : s.role === 'bc_zone' ? 1.4 : 1.3;
          if (s.role === 'hole') {
            ctx.strokeStyle = isSel ? '#38bdf8' : '#f43f5e';
            ctx.setLineDash([5, 3]);
          } else if (s.role === 'bc_zone') {
            ctx.strokeStyle = isSel ? '#38bdf8' : '#22d3ee';
            ctx.setLineDash([4, 3]);
          } else {
            ctx.strokeStyle = isSel ? '#38bdf8' : mat.strokeColor;
          }

          let labelX = 0;
          let labelY = 0;

          if (s.kind === 'rect') {
            const p1 = worldToScreen(s.x ?? 0, (s.y ?? 0) + (s.h ?? 1));
            const rw = (s.w ?? 1) * scale;
            const rh = (s.h ?? 1) * scale;
            ctx.strokeRect(p1.sx, p1.sy, rw, rh);
            if (isSel) {
              ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
              ctx.fillRect(p1.sx, p1.sy, rw, rh);
            }
            labelX = p1.sx + rw * 0.5;
            labelY = p1.sy + rh * 0.5;
          } else if (s.kind === 'circle') {
            const ctr = worldToScreen(s.cx ?? 0, s.cy ?? 0);
            const rad = Math.abs(s.r ?? 1) * scale;
            ctx.beginPath();
            ctx.arc(ctr.sx, ctr.sy, rad, 0, Math.PI * 2);
            ctx.stroke();
            if (isSel) {
              ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
              ctx.fill();
            }
            labelX = ctr.sx;
            labelY = ctr.sy;
          } else if (s.points && s.points.length >= 3) {
            ctx.beginPath();
            let sxSum = 0;
            let sySum = 0;
            s.points.forEach((pt, idx) => {
              const p = worldToScreen(pt.x, pt.y);
              sxSum += p.sx;
              sySum += p.sy;
              if (idx === 0) ctx.moveTo(p.sx, p.sy);
              else ctx.lineTo(p.sx, p.sy);
            });
            ctx.closePath();
            ctx.stroke();
            labelX = sxSum / s.points.length;
            labelY = sySum / s.points.length;
          }

          ctx.setLineDash([]);
          let badge = '';
          if (s.fixedVoltage !== undefined && s.id !== 'outer-shield') badge = `${s.fixedVoltage} V`;
          else if (s.currentDensityJz) badge = s.currentDensityJz > 0 ? '⊕ +Jz' : '⊗ −Jz';
          else if (s.magnetizationMy || s.magnetizationMx) badge = '↑ M';
          else if (s.heatPowerW) badge = `${s.heatPowerW} W`;
          else if (s.constraint === 'fixed_xy') badge = 'Fixed';
          else if (s.constraint === 'roller_x') badge = 'ux=0';
          else if (s.forceFy) badge = `Fy ${s.forceFy}N`;
          else if (s.forceFx) badge = `Fx ${s.forceFx}N`;
          else if (s.tractionTx) badge = `${(s.tractionTx / 1e6).toFixed(0)} MPa →`;

          if (badge) {
            ctx.font = '600 10px "JetBrains Mono", monospace';
            const tw = ctx.measureText(badge).width;
            ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
            ctx.fillRect(labelX - tw * 0.5 - 4, labelY - 7, tw + 8, 14);
            ctx.fillStyle = '#f8fafc';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badge, labelX, labelY);
          }

          ctx.restore();
        }
      }

      // Outer domain bounding border + axis labels
      ctx.strokeStyle = canvasColors.border;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(domLeft, domTop, domW, domH);

      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = canvasColors.isLightPaper ? '#475569' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(`${scene.width} ${scene.unit}`, domLeft + domW * 0.5, oy + 18);
      ctx.save();
      ctx.translate(domLeft - 16, domTop + domH * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(`${scene.height} ${scene.unit}`, 0, 0);
      ctx.restore();

      // Line Probe A ── B
      if (lineProbe) {
        const pA = worldToScreen(lineProbe.x1, lineProbe.y1);
        const pB = worldToScreen(lineProbe.x2, lineProbe.y2);
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(pA.sx, pA.sy);
        ctx.lineTo(pB.sx, pB.sy);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const [pt, lbl] of [
          [pA, 'A'],
          [pB, 'B'],
        ] as const) {
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = '#0284c7';
          ctx.fill();
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 9.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, pt.sx, pt.sy + 0.5);
        }
        ctx.restore();
      }

      // Point Probes
      if (pointPins.length > 0 && scalarArr) {
        const meta = FIELD_META[activeField];
        for (const pin of pointPins) {
          const sp = worldToScreen(pin.x, pin.y);
          const hit = sampleFieldAtPoint(mesh, scalarArr, pin.x, pin.y);
          ctx.save();
          ctx.beginPath();
          ctx.arc(sp.sx, sp.sy, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#f59e0b';
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          const txt = hit.valid ? `${formatTick(hit.value)} ${meta.unit}` : 'out';
          ctx.font = '600 10px "JetBrains Mono", monospace';
          const tw = ctx.measureText(txt).width;
          ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
          ctx.fillRect(sp.sx + 7, sp.sy - 10, tw + 8, 16);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1;
          ctx.strokeRect(sp.sx + 7, sp.sy - 10, tw + 8, 16);
          ctx.fillStyle = '#fef3c7';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, sp.sx + 11, sp.sy - 2);
          ctx.restore();
        }
      }

      // Drag Preview
      if (dragPreview) {
        const p1 = worldToScreen(dragPreview.x1, dragPreview.y1);
        const p2 = worldToScreen(dragPreview.x2, dragPreview.y2);
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        if (tool === 'circle' || tool === 'hole_circle') {
          const rad = Math.hypot(p2.sx - p1.sx, p2.sy - p1.sy);
          ctx.beginPath();
          ctx.arc(p1.sx, p1.sy, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (tool === 'line_probe') {
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();
        } else {
          const rx = Math.min(p1.sx, p2.sx);
          const ry = Math.min(p1.sy, p2.sy);
          ctx.fillRect(rx, ry, Math.abs(p2.sx - p1.sx), Math.abs(p2.sy - p1.sy));
          ctx.strokeRect(rx, ry, Math.abs(p2.sx - p1.sx), Math.abs(p2.sy - p1.sy));
        }
        ctx.restore();
      }

      ctx.restore();
    },
    [
      size,
      canvasColors,
      getTransform,
      mesh,
      scene,
      solution,
      activeField,
      activeModeIdx,
      colormap,
      scalarArr,
      minVal,
      maxVal,
      showHeatmap,
      showMesh,
      showContours,
      showVectors,
      showDeformed,
      deformMultiplier,
      selectedShapeId,
      lineProbe,
      pointPins,
      dragPreview,
      tool,
      worldToScreen,
      webglReady,
    ]
  );

  // Trigger render or 60 FPS GPU-animated modal loop
  useEffect(() => {
    const shouldAnimate =
      solution.physics === 'modal' &&
      animateModal &&
      showDeformed &&
      (solution.modes?.length ?? 0) > 0;

    if (!shouldAnimate) {
      renderFrame(1.0);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      modalPhaseRef.current += dt * 4.2;
      renderFrame(Math.sin(modalPhaseRef.current));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [renderFrame, solution.physics, solution.modes, animateModal, showDeformed]);

  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = overlayCanvasRef.current!.getBoundingClientRect();
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { sx, sy } = getCanvasCoords(e);
    const { wx, wy } = screenToWorld(sx, sy);

    if (e.button === 1 || tool === 'pan') {
      dragStateRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startWorldX: wx,
        startWorldY: wy,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      return;
    }

    if (lineProbe && (tool === 'select' || tool === 'line_probe')) {
      const pA = worldToScreen(lineProbe.x1, lineProbe.y1);
      const pB = worldToScreen(lineProbe.x2, lineProbe.y2);
      if (Math.hypot(sx - pA.sx, sy - pA.sy) <= 12) {
        dragStateRef.current = {
          kind: 'probe_a',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startWorldX: wx,
          startWorldY: wy,
          startPanX: pan.x,
          startPanY: pan.y,
        };
        return;
      }
      if (Math.hypot(sx - pB.sx, sy - pB.sy) <= 12) {
        dragStateRef.current = {
          kind: 'probe_b',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startWorldX: wx,
          startWorldY: wy,
          startPanX: pan.x,
          startPanY: pan.y,
        };
        return;
      }
    }

    if (tool === 'point_probe') {
      onAddPointPin(wx, wy);
      return;
    }

    if (tool === 'line_probe') {
      dragStateRef.current = {
        kind: 'line_probe',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startWorldX: wx,
        startWorldY: wy,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      setDragPreview({ x1: wx, y1: wy, x2: wx, y2: wy });
      return;
    }

    if (tool === 'rect' || tool === 'circle' || tool === 'hole_rect' || tool === 'hole_circle') {
      dragStateRef.current = {
        kind: 'draw_shape',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startWorldX: wx,
        startWorldY: wy,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      setDragPreview({ x1: wx, y1: wy, x2: wx, y2: wy });
      return;
    }

    for (let i = scene.shapes.length - 1; i >= 0; i--) {
      const s = scene.shapes[i];
      if (isPointInShape(s, wx, wy, Math.max(scene.width, scene.height) * 0.015)) {
        onSelectShape(s.id);
        dragStateRef.current = {
          kind: 'move_shape',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startWorldX: wx,
          startWorldY: wy,
          startPanX: pan.x,
          startPanY: pan.y,
          shapeId: s.id,
          origShape: JSON.parse(JSON.stringify(s)),
        };
        return;
      }
    }
    onSelectShape(null);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { sx, sy } = getCanvasCoords(e);
    const { wx, wy } = screenToWorld(sx, sy);

    if (scalarArr) {
      const hit = sampleFieldAtPoint(mesh, scalarArr, wx, wy);
      const mat = hit.valid && hit.triIdx >= 0 ? MATERIALS[mesh.triMaterial[hit.triIdx]].nameEn : null;
      const info = { x: wx, y: wy, val: hit.valid ? hit.value : null, mat };
      setHoverInfo(info);
      onHoverChange?.({ x: wx, y: wy, val: info.val, material: mat });
    }

    const drag = dragStateRef.current;
    if (!drag) return;

    if (drag.kind === 'pan') {
      setPan({
        x: drag.startPanX + (e.clientX - drag.startClientX),
        y: drag.startPanY + (e.clientY - drag.startClientY),
      });
    } else if (drag.kind === 'probe_a' && lineProbe) {
      onUpdateLineProbe({ ...lineProbe, x1: wx, y1: wy });
    } else if (drag.kind === 'probe_b' && lineProbe) {
      onUpdateLineProbe({ ...lineProbe, x2: wx, y2: wy });
    } else if (drag.kind === 'line_probe' || drag.kind === 'draw_shape') {
      setDragPreview({ x1: drag.startWorldX, y1: drag.startWorldY, x2: wx, y2: wy });
    } else if (drag.kind === 'move_shape' && drag.shapeId && drag.origShape) {
      const dx = wx - drag.startWorldX;
      const dy = wy - drag.startWorldY;
      const o = drag.origShape;
      if (o.kind === 'rect') {
        onUpdateShape(drag.shapeId, { x: Number(((o.x ?? 0) + dx).toFixed(2)), y: Number(((o.y ?? 0) + dy).toFixed(2)) }, false);
      } else if (o.kind === 'circle') {
        onUpdateShape(drag.shapeId, { cx: Number(((o.cx ?? 0) + dx).toFixed(2)), cy: Number(((o.cy ?? 0) + dy).toFixed(2)) }, false);
      }
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const { sx, sy } = getCanvasCoords(e);
    const { wx, wy } = screenToWorld(sx, sy);

    if (drag.kind === 'move_shape' && drag.shapeId && drag.origShape) {
      const dx = wx - drag.startWorldX;
      const dy = wy - drag.startWorldY;
      if (Math.hypot(dx, dy) > 1e-4) {
        const o = drag.origShape;
        if (o.kind === 'rect') {
          onUpdateShape(drag.shapeId, { x: Number(((o.x ?? 0) + dx).toFixed(2)), y: Number(((o.y ?? 0) + dy).toFixed(2)) }, true);
        } else if (o.kind === 'circle') {
          onUpdateShape(drag.shapeId, { cx: Number(((o.cx ?? 0) + dx).toFixed(2)), cy: Number(((o.cy ?? 0) + dy).toFixed(2)) }, true);
        }
      }
    } else if (drag.kind === 'line_probe') {
      if (Math.hypot(wx - drag.startWorldX, wy - drag.startWorldY) > Math.max(scene.width, scene.height) * 0.02) {
        onUpdateLineProbe({ x1: drag.startWorldX, y1: drag.startWorldY, x2: wx, y2: wy });
      }
    } else if (drag.kind === 'draw_shape') {
      const minSize = Math.max(scene.width, scene.height) * 0.02;
      const id = `shape-${Date.now().toString(36)}`;
      if (tool === 'circle' || tool === 'hole_circle') {
        const rad = Math.hypot(wx - drag.startWorldX, wy - drag.startWorldY);
        if (rad >= minSize * 0.5) {
          const isHole = tool === 'hole_circle';
          onAddShape({
            id,
            label: isHole ? 'Circular Hole' : `${MATERIALS[drawMaterial].nameEn} Disk`,
            kind: 'circle',
            role: isHole ? 'hole' : 'solid',
            material: isHole ? 'air' : drawMaterial,
            cx: Number(drag.startWorldX.toFixed(2)),
            cy: Number(drag.startWorldY.toFixed(2)),
            r: Number(rad.toFixed(2)),
          });
        }
      } else {
        const rx = Math.min(drag.startWorldX, wx);
        const ry = Math.min(drag.startWorldY, wy);
        const rw = Math.abs(wx - drag.startWorldX);
        const rh = Math.abs(wy - drag.startWorldY);
        if (rw >= minSize && rh >= minSize) {
          const isHole = tool === 'hole_rect';
          onAddShape({
            id,
            label: isHole ? 'Rect Cutout' : `${MATERIALS[drawMaterial].nameEn} Block`,
            kind: 'rect',
            role: isHole ? 'hole' : 'solid',
            material: isHole ? 'air' : drawMaterial,
            x: Number(rx.toFixed(2)),
            y: Number(ry.toFixed(2)),
            w: Number(rw.toFixed(2)),
            h: Number(rh.toFixed(2)),
          });
        }
      }
    }

    dragStateRef.current = null;
    setDragPreview(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.4, Math.min(6, z * factor)));
  };

  const { scale, ox, oy } = getTransform();
  const domLeft = ox;
  const domTop = oy - scene.height * scale;
  const domW = scene.width * scale;
  const domH = scene.height * scale;
  const gridPx = Math.max(14, (Math.max(scene.width, scene.height) / 10) * scale);

  const meta = FIELD_META[activeField];
  const cursorClass =
    tool === 'pan' ? 'cursor-grab' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      style={{ backgroundColor: canvasColors.outerBg }}
      className="relative w-full h-full overflow-hidden select-none"
    >
      {/* Layer 0: Domain Backdrop + Subtle Engineering Grid */}
      <div
        className="absolute pointer-events-none"
        style={{
          left: domLeft,
          top: domTop,
          width: domW,
          height: domH,
          backgroundColor: canvasColors.domainBg,
          backgroundImage: `linear-gradient(to right, ${canvasColors.grid} 1px, transparent 1px), linear-gradient(to bottom, ${canvasColors.grid} 1px, transparent 1px)`,
          backgroundSize: `${gridPx}px ${gridPx}px`,
        }}
      />

      {/* Layer 1: Hardware-Accelerated WebGL GPU Field & Wireframe Canvas */}
      <canvas
        ref={glCanvasRef}
        style={{ width: size.w, height: size.h }}
        className={`absolute inset-0 block pointer-events-none transition-opacity duration-150 ${
          solveProgress.active ? 'opacity-65' : 'opacity-100'
        }`}
      />

      {/* Layer 2: Interactive Transparent 2D Vector Overlay (Contours, Arrows, CAD, Handles) */}
      <canvas
        ref={overlayCanvasRef}
        style={{ width: size.w, height: size.h }}
        className={`absolute inset-0 block ${cursorClass} transition-opacity duration-150 ${
          solveProgress.active ? 'opacity-70' : 'opacity-100'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setHoverInfo(null);
          onHoverChange?.(null);
          if (dragStateRef.current) {
            dragStateRef.current = null;
            setDragPreview(null);
          }
        }}
        onWheel={handleWheel}
      />

      {/* Live Non-Blocking Web Worker Progress / Wait Overlay */}
      {solveProgress.active && (
        <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
          <div
            className={`w-[320px] max-w-[90%] rounded-xl border p-3.5 shadow-2xl backdrop-blur-md space-y-2 ${
              canvasColors.isLightPaper
                ? 'bg-white/95 border-slate-300 text-slate-900'
                : 'bg-slate-950/92 border-sky-500/50 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Loader2 className="w-4 h-4 text-sky-400 animate-spin flex-shrink-0" />
                <span>{lang === 'tr' ? 'Sonlu Elemanlar Çözülüyor...' : 'Solving Finite Elements...'}</span>
              </div>
              <span className="font-mono font-black text-xs text-sky-400">
                {Math.round(solveProgress.pct)}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-700/40 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-150"
                style={{ width: `${Math.max(6, Math.min(100, solveProgress.pct))}%` }}
              />
            </div>
            <div className="text-[10.5px] font-mono opacity-75 truncate">
              {lang === 'tr' ? solveProgress.stageTr : solveProgress.stageEn}
            </div>
          </div>
        </div>
      )}

      {/* Top-Left Field & Solver Badge */}
      <div className="absolute top-2.5 left-3 pointer-events-none flex items-center gap-2 z-20">
        <div
          className={`px-2.5 py-1 rounded-md border backdrop-blur-md text-[11px] font-mono flex items-center gap-2 shadow-sm ${
            canvasColors.isLightPaper
              ? 'bg-white/90 border-slate-300 text-slate-800'
              : 'bg-slate-950/80 border-slate-700/80 text-slate-200'
          }`}
        >
          <span className="font-bold text-sky-400">
            {lang === 'tr' ? meta.nameTr : meta.nameEn}
          </span>
          <span className="opacity-40">|</span>
          <span className="opacity-75">
            {mesh.order} · {mesh.stats.numTris} Δ · {solution.dofs} DOFs
          </span>
          {solution.physics === 'modal' && solution.modes && solution.modes[activeModeIdx] && (
            <>
              <span className="opacity-40">|</span>
              <span className="text-emerald-400 font-bold">
                Mode {activeModeIdx + 1}:{' '}
                {solution.modes[activeModeIdx].frequencyHz >= 1000
                  ? `${(solution.modes[activeModeIdx].frequencyHz / 1000).toFixed(2)} kHz`
                  : `${solution.modes[activeModeIdx].frequencyHz.toFixed(1)} Hz`}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Scientific Colorbar Legend */}
      {showHeatmap && (
        <div
          className={`absolute top-11 right-2.5 bottom-12 w-12 rounded-lg border backdrop-blur-md flex flex-col items-center py-2 px-1 pointer-events-none z-20 ${
            canvasColors.isLightPaper
              ? 'bg-white/90 border-slate-300 text-slate-800'
              : 'bg-slate-950/85 border-slate-700/80 text-slate-200'
          }`}
        >
          <span className="text-[9px] font-mono font-bold text-sky-400 mb-1 truncate max-w-full">
            {meta.unit}
          </span>
          <span className="text-[9px] font-mono leading-none mb-1">{formatTick(maxVal)}</span>
          <div
            className="flex-1 w-3.5 rounded-sm border border-white/20 my-0.5"
            style={{
              background: colormapGradientCss(colormap, canvasColors.isLightPaper).replace(
                '90deg',
                '0deg'
              ),
            }}
          />
          <span className="text-[9px] font-mono leading-none mt-1">{formatTick(minVal)}</span>
        </div>
      )}

      {/* Bottom-Left Live Probe Readout */}
      {hoverInfo && (
        <div
          className={`absolute bottom-2.5 left-3 pointer-events-none px-2.5 py-1 rounded-md border backdrop-blur-md text-[10.5px] font-mono flex items-center gap-2.5 z-20 ${
            canvasColors.isLightPaper
              ? 'bg-white/92 border-slate-300 text-slate-800'
              : 'bg-slate-950/85 border-slate-700/80 text-slate-200'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5 text-sky-400" />
          <span>
            ({hoverInfo.x.toFixed(2)}, {hoverInfo.y.toFixed(2)}) {scene.unit}
          </span>
          {hoverInfo.val !== null && (
            <>
              <span className="opacity-40">|</span>
              <span className="font-bold text-amber-400">
                {meta.short} = {formatTick(hoverInfo.val)} {meta.unit}
              </span>
            </>
          )}
          {hoverInfo.mat && (
            <>
              <span className="opacity-40">|</span>
              <span className="opacity-75">{hoverInfo.mat}</span>
            </>
          )}
        </div>
      )}

      {/* Bottom-Right Zoom HUD */}
      <div className="absolute bottom-2.5 right-3 flex items-center gap-1 z-20">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(6, z * 1.25))}
          title="Zoom In"
          className={`p-1.5 rounded border cursor-pointer transition ${
            canvasColors.isLightPaper
              ? 'bg-white/90 hover:bg-slate-100 border-slate-300 text-slate-700'
              : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
          }`}
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.4, z * 0.8))}
          title="Zoom Out"
          className={`p-1.5 rounded border cursor-pointer transition ${
            canvasColors.isLightPaper
              ? 'bg-white/90 hover:bg-slate-100 border-slate-300 text-slate-700'
              : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
          }`}
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          title="Fit View"
          className={`p-1.5 rounded border cursor-pointer transition ${
            canvasColors.isLightPaper
              ? 'bg-white/90 hover:bg-slate-100 border-slate-300 text-slate-700'
              : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
          }`}
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
