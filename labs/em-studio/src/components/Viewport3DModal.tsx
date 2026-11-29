import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Cpu, Eye, Layers, Loader2, Play, RefreshCw, RotateCcw, Sparkles, Tag, X } from 'lucide-react';
import { MATERIALS } from '../data/materials';
import { colormapGradientCss, sampleColormapCss } from '../engine/colormaps';
import { emWorkerClient, EmProgressState } from '../engine/emWorkerClient';
import { Fdtd2DSolver } from '../engine/fdtd2d';
import { runFdtd3DSolver } from '../engine/fdtd3d';
import {
  EmPort,
  EmShape,
  Fdtd3DResult,
  LangMode,
  RadiationPatternResult,
  SimDomain,
  SubstrateStackup,
  ThemeMode,
  VnaSweepResult,
} from '../types/em';

interface Viewport3DModalProps {
  isOpen: boolean;
  onClose: () => void;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  ports: EmPort[];
  isRadiatingDesign?: boolean;
  solver2D: Fdtd2DSolver | null;
  renderTick?: number;
  radiation2D: RadiationPatternResult | null;
  result3D: Fdtd3DResult | null;
  onResult3D: (res: Fdtd3DResult) => void;
  onApply3DVna: (vna: VnaSweepResult, rad: RadiationPatternResult) => void;
  autoRun3D?: boolean;
  theme: ThemeMode;
  lang: LangMode;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Quad3D {
  pts: Vec3[];
  fill: string;
  stroke?: string;
  lineWidth?: number;
  depth: number;
}

type View3DMode = 'all' | 'structure' | 'lobe';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [148, 163, 184];
}

function shadeHex(hex: string, factor: number, alpha = 1): string {
  const [r, g, b] = hexToRgb(hex);
  const rr = Math.min(255, Math.max(0, Math.round(r * factor)));
  const gg = Math.min(255, Math.max(0, Math.round(g * factor)));
  const bb = Math.min(255, Math.max(0, Math.round(b * factor)));
  return alpha >= 0.99 ? `rgb(${rr},${gg},${bb})` : `rgba(${rr},${gg},${bb},${alpha.toFixed(2)})`;
}

export const Viewport3DModal: React.FC<Viewport3DModalProps> = ({
  isOpen,
  onClose,
  domain,
  stackup,
  shapes,
  ports,
  isRadiatingDesign = true,
  solver2D,
  renderTick = 0,
  radiation2D,
  result3D,
  onResult3D,
  onApply3DVna,
  autoRun3D = false,
  theme,
  lang,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sliceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Right-handed spherical orbit camera:
  // azimuth = angle around +Z from front (-Y) toward +X
  // elevation = angle ABOVE XY plane (+0.56 rad ≈ +32° looking down from above!)
  const [azimuth, setAzimuth] = useState(-0.58);
  const [elevation, setElevation] = useState(0.56);
  const [zoom, setZoom] = useState(1.02);

  const [viewMode, setViewMode] = useState<View3DMode>(isRadiatingDesign ? 'all' : 'structure');
  const [lobeScaleMode, setLobeScaleMode] = useState<'linear' | 'db'>('linear');
  const [showLobe, setShowLobe] = useState(isRadiatingDesign);
  const [showSurfaceWave, setShowSurfaceWave] = useState(true);
  const [showVerticalSlice, setShowVerticalSlice] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [lobeOpacity, setLobeOpacity] = useState(0.54);
  const [sliceView, setSliceView] = useState<'xy' | 'xz' | 'yz'>('xz');
  const [solving3D, setSolving3D] = useState(false);
  const [progress3D, setProgress3D] = useState<EmProgressState>({
    active: false,
    pct: 0,
    stageEn: '',
    stageTr: '',
  });

  // Sync default mode when opening on radiating antenna vs closed waveguide/lens
  useEffect(() => {
    if (isOpen) {
      setShowLobe(isRadiatingDesign);
      setViewMode(isRadiatingDesign ? 'all' : 'structure');
    }
  }, [isOpen, isRadiatingDesign]);

  const applyViewMode = (mode: View3DMode) => {
    setViewMode(mode);
    if (mode === 'all') {
      setShowLobe(true);
      setShowSurfaceWave(true);
    } else if (mode === 'structure') {
      setShowLobe(false);
      setShowSurfaceWave(true);
    } else {
      setShowLobe(true);
      setShowSurfaceWave(false);
    }
  };

  const dragRef = useRef<{ active: boolean; x: number; y: number; az0: number; el0: number }>({
    active: false,
    x: 0,
    y: 0,
    az0: 0,
    el0: 0,
  });

  // Non-passive wheel listener for smooth zoom with zero passive-event console warnings
  useEffect(() => {
    const el = canvasRef.current;
    if (!isOpen || !el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.max(0.55, Math.min(2.6, z * (e.deltaY < 0 ? 1.09 : 0.92))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isOpen]);

  const isLight = theme === 'light';
  const activeRadiation = result3D?.radiation || radiation2D;
  const effectiveTick = Math.floor(renderTick / 3);

  const triggerSolve3D = () => {
    setSolving3D(true);
    setProgress3D({
      active: true,
      pct: 5,
      stageEn: 'Initializing 3D Yee grid...',
      stageTr: '3B Yee ızgarası hazırlanıyor...',
    });
    const opts = { nx: 44, ny: 38, nz: 18, steps: 320 };
    emWorkerClient
      .runFdtd3D(domain, stackup, shapes, ports, opts, (p) => setProgress3D(p))
      .then((res) => {
        onResult3D(res);
        setShowVerticalSlice(true);
      })
      .catch(() => {
        const res = runFdtd3DSolver(domain, stackup, shapes, ports, opts);
        onResult3D(res);
        setShowVerticalSlice(true);
      })
      .finally(() => {
        setSolving3D(false);
        setProgress3D({ active: false, pct: 100, stageEn: '', stageTr: '' });
      });
  };

  useEffect(() => {
    if (isOpen && autoRun3D && !result3D && !solving3D) {
      triggerSolve3D();
    }
  }, [isOpen, autoRun3D]);

  // Draw 2D preview of 3D Volumetric Slice synchronously on mount/update (zero black-frame flash)
  useLayoutEffect(() => {
    if (!isOpen || !result3D || !sliceCanvasRef.current) return;
    const c = sliceCanvasRef.current;
    const { nx, ny, nz, sliceXYCopper, sliceXZMid, sliceYZMid } = result3D;
    const sw = sliceView === 'xy' ? nx : sliceView === 'xz' ? nx : ny;
    const sh = sliceView === 'xy' ? ny : nz;
    const arr = sliceView === 'xy' ? sliceXYCopper : sliceView === 'xz' ? sliceXZMid : sliceYZMid;

    c.width = sw;
    c.height = sh;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    let maxV = 1e-6;
    for (let i = 0; i < arr.length; i++) if (arr[i] > maxV) maxV = arr[i];

    const img = ctx.createImageData(sw, sh);
    for (let j = 0; j < sh; j++) {
      // Flip vertical z for XZ/YZ so GND is at bottom and +Z sky is at top
      const srcRow = sliceView === 'xy' ? j : sh - 1 - j;
      for (let i = 0; i < sw; i++) {
        const v = Math.min(1, Math.pow(arr[srcRow * sw + i] / maxV, 0.55));
        const rgbStr = sampleColormapCss('turbo', v, false);
        const m = rgbStr.match(/\d+/g);
        const p = (j * sw + i) * 4;
        img.data[p] = m ? Number(m[0]) : 0;
        img.data[p + 1] = m ? Number(m[1]) : 0;
        img.data[p + 2] = m ? Number(m[2]) : 0;
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [isOpen, result3D, sliceView]);

  // Main Right-Handed 3D Perspective Viewport Renderer
  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const W = 780;
    const H = 520;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Studio radial background gradient
    const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.44, 40, W * 0.5, H * 0.5, W * 0.68);
    if (isLight) {
      bgGrad.addColorStop(0, '#ffffff');
      bgGrad.addColorStop(1, '#e2e8f0');
    } else {
      bgGrad.addColorStop(0, '#101c34');
      bgGrad.addColorStop(1, '#060a14');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // =========================================================================
    // EXACT RIGHT-HANDED SPHERICAL ORBIT CAMERA
    // World: +X right, +Y back/north (top of 2D canvas), +Z up (out of PCB)
    // Camera sits at:
    //   cam = camDist * (cos(el)*sin(az), -cos(el)*cos(az), sin(el))
    // Looking at origin (0, 0, 0):
    //   fwd   = (-cos(el)*sin(az),  cos(el)*cos(az), -sin(el))
    //   right = ( cos(az),          sin(az),          0      )
    //   up    = (-sin(el)*sin(az),  sin(el)*cos(az),  cos(el))
    // =========================================================================
    const cAz = Math.cos(azimuth);
    const sAz = Math.sin(azimuth);
    const cEl = Math.cos(elevation);
    const sEl = Math.sin(elevation);
    const camDist = 3.55 / zoom;
    const fov = 560;

    const rightV: Vec3 = { x: cAz, y: sAz, z: 0 };
    const upV: Vec3 = { x: -sEl * sAz, y: sEl * cAz, z: cEl };
    const fwdV: Vec3 = { x: -cEl * sAz, y: cEl * cAz, z: -sEl };

    // Key light aligned gently to camera upper-right so shading is clear from any orbit angle
    const lightDir: Vec3 = {
      x: 0.45 * rightV.x + 0.55 * upV.x - 0.70 * fwdV.x,
      y: 0.45 * rightV.y + 0.55 * upV.y - 0.70 * fwdV.y,
      z: 0.45 * rightV.z + 0.55 * upV.z - 0.70 * fwdV.z,
    };
    const lNorm = Math.hypot(lightDir.x, lightDir.y, lightDir.z) || 1;
    lightDir.x /= lNorm;
    lightDir.y /= lNorm;
    lightDir.z /= lNorm;

    const project = (v: Vec3) => {
      const rx = v.x * rightV.x + v.y * rightV.y + v.z * rightV.z;
      const ry = v.x * upV.x + v.y * upV.y + v.z * upV.z;
      const rz = v.x * fwdV.x + v.y * fwdV.y + v.z * fwdV.z;
      const depth = camDist + rz;
      const scale = fov / Math.max(0.42, depth);
      return {
        sx: W * 0.5 + rx * scale,
        sy: H * 0.58 - ry * scale,
        depth,
      };
    };

    // Coordinate normalization: map domain mm -> centered [-0.95, +0.95]
    const maxDim = Math.max(domain.widthMm, domain.heightMm, 20);
    const xSpan = (domain.widthMm / maxDim) * 1.9;
    const ySpan = (domain.heightMm / maxDim) * 1.9;
    const toSceneX = (mmX: number) => ((mmX - domain.widthMm * 0.5) / maxDim) * 1.9;
    const toSceneY = (mmY: number) => -((mmY - domain.heightMm * 0.5) / maxDim) * 1.9;

    const quads: Quad3D[] = [];
    const pushShadedQuad = (pts: Vec3[], baseFill: string, stroke?: string, lineWidth = 0.65) => {
      let d = 0;
      for (const pt of pts) d += project(pt).depth;
      quads.push({ pts, fill: baseFill, stroke, lineWidth, depth: d / pts.length });
    };

    const pushBox = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      topCol: string,
      sideColA: string,
      sideColB: string,
      strokeCol: string
    ) => {
      const p000 = { x: x0, y: y0, z: z0 };
      const p100 = { x: x1, y: y0, z: z0 };
      const p110 = { x: x1, y: y1, z: z0 };
      const p010 = { x: x0, y: y1, z: z0 };
      const p001 = { x: x0, y: y0, z: z1 };
      const p101 = { x: x1, y: y0, z: z1 };
      const p111 = { x: x1, y: y1, z: z1 };
      const p011 = { x: x0, y: y1, z: z1 };

      pushShadedQuad([p001, p101, p111, p011], topCol, strokeCol, 0.85);   // Top (+Z)
      pushShadedQuad([p000, p010, p110, p100], sideColB, strokeCol, 0.5);  // Bottom (-Z)
      pushShadedQuad([p000, p100, p101, p001], sideColA, strokeCol, 0.6);  // Front (-Y)
      pushShadedQuad([p100, p110, p111, p101], sideColB, strokeCol, 0.6);  // Right (+X)
      pushShadedQuad([p110, p010, p011, p111], sideColA, strokeCol, 0.6);  // Back (+Y)
      pushShadedQuad([p010, p000, p001, p011], sideColB, strokeCol, 0.6);  // Left (-X)
    };

    // 1. Reference Floor Grid & Domain Footprint at z = -0.10
    ctx.save();
    const zFloor = -0.10;
    ctx.strokeStyle = isLight ? 'rgba(100,116,139,0.22)' : 'rgba(148,163,184,0.14)';
    ctx.lineWidth = 1;
    for (let g = -5; g <= 5; g++) {
      const c = g * 0.24;
      const a1 = project({ x: c, y: -1.2, z: zFloor });
      const a2 = project({ x: c, y: 1.2, z: zFloor });
      ctx.beginPath();
      ctx.moveTo(a1.sx, a1.sy);
      ctx.lineTo(a2.sx, a2.sy);
      ctx.stroke();

      const b1 = project({ x: -1.2, y: c, z: zFloor });
      const b2 = project({ x: 1.2, y: c, z: zFloor });
      ctx.beginPath();
      ctx.moveTo(b1.sx, b1.sy);
      ctx.lineTo(b2.sx, b2.sy);
      ctx.stroke();
    }

    // Domain bounding rectangle outline on floor
    const dCorners = [
      project({ x: -xSpan * 0.5, y: -ySpan * 0.5, z: zFloor }),
      project({ x: xSpan * 0.5, y: -ySpan * 0.5, z: zFloor }),
      project({ x: xSpan * 0.5, y: ySpan * 0.5, z: zFloor }),
      project({ x: -xSpan * 0.5, y: ySpan * 0.5, z: zFloor }),
    ];
    ctx.strokeStyle = isLight ? 'rgba(14,165,233,0.45)' : 'rgba(56,189,248,0.34)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(dCorners[0].sx, dCorners[0].sy);
    for (let k = 1; k < 4; k++) ctx.lineTo(dCorners[k].sx, dCorners[k].sy);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);

    // Compass / Azimuth Reference Ring around origin (shows 0° +X, 90°, 180° -X, 270° clearly!)
    if (showLobe && activeRadiation) {
      const zCenter = stackup.enabled ? 0.06 : 0.08;
      ctx.strokeStyle = isLight ? 'rgba(71,85,105,0.28)' : 'rgba(148,163,184,0.22)';
      ctx.lineWidth = 0.9;
      ctx.setLineDash([3, 3]);
      for (const ringR of [0.46, 0.92]) {
        ctx.beginPath();
        for (let k = 0; k <= 64; k++) {
          const ang = (k / 64) * Math.PI * 2;
          const p = project({ x: ringR * Math.cos(ang), y: ringR * Math.sin(ang), z: zCenter });
          if (k === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (showLabels) {
        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = isLight ? 'rgba(51,65,85,0.75)' : 'rgba(148,163,184,0.75)';
        const compass = [
          { lbl: '0° (+X)', x: 1.03, y: 0 },
          { lbl: '180° (−X)', x: -1.08, y: 0 },
          { lbl: '90°', x: 0, y: -1.03 },
          { lbl: '270°', x: 0, y: 1.03 },
        ];
        for (const c of compass) {
          const p = project({ x: c.x, y: c.y, z: zCenter });
          ctx.fillText(c.lbl, p.sx - 16, p.sy + 3);
        }
      }
    }
    ctx.restore();

    // 2. Extrude 3D PCB Ground Plane + Dielectric Substrate + Copper / Lens / Metal Shapes
    // Even in "Lobe Only" mode, keep subtle copper reference silhouettes so the user can see the dipole/antenna axis inside the torus!
    const showStructure = viewMode !== 'lobe';
    if (!showStructure) {
      for (const s of shapes) {
        if (s.visible === false) continue;
        const mat = MATERIALS[s.materialId] || MATERIALS.air;
        if (!mat.isPec) continue;
        if (s.type === 'rect') {
          const x0 = toSceneX(Math.min(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0)));
          const x1 = toSceneX(Math.max(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0)));
          const y0 = toSceneY(Math.max(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0)));
          const y1 = toSceneY(Math.min(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0)));
          pushBox(x0, y0, 0.05, x1, y1, 0.10, 'rgba(249,115,22,0.88)', 'rgba(194,65,12,0.88)', 'rgba(154,52,18,0.88)', '#fde68a');
        }
      }
    }
    if (showStructure) {
      if (stackup.enabled && stackup.hasGroundPlane) {
        const subShape = shapes.find((s) => MATERIALS[s.materialId]?.role === 'substrate' && s.type === 'rect');
        const gx0 = subShape ? toSceneX(subShape.x ?? 0) : -xSpan * 0.45;
        const gx1 = subShape ? toSceneX((subShape.x ?? 0) + (subShape.w ?? 20)) : xSpan * 0.45;
        const gy0 = subShape ? toSceneY((subShape.y ?? 0) + (subShape.h ?? 20)) : -ySpan * 0.45;
        const gy1 = subShape ? toSceneY(subShape.y ?? 0) : ySpan * 0.45;
        // Solid copper bottom ground foil
        pushBox(gx0, gy0, -0.09, gx1, gy1, -0.062, '#b45309', '#92400e', '#78350f', 'rgba(251,191,36,0.65)');
      }

      for (const s of shapes) {
        if (s.visible === false) continue;
        const mat = MATERIALS[s.materialId] || MATERIALS.air;
        if (mat.id === 'air') continue;
        const isSub = mat.role === 'substrate';
        const z0 = stackup.enabled ? (isSub ? -0.062 : 0.014) : -0.08;
        const z1 = stackup.enabled ? (isSub ? 0.014 : 0.048) : mat.isPec ? 0.16 : 0.13;

        const alpha = mat.isPec ? 0.98 : isSub ? 0.62 : Math.max(0.54, mat.alpha3D);
        const topCol = shadeHex(mat.color3D, 1.18, alpha);
        const sideA = shadeHex(mat.color3D, 0.82, Math.min(0.95, alpha + 0.12));
        const sideB = shadeHex(mat.color3D, 0.66, Math.min(0.95, alpha + 0.12));
        const strokeCol = mat.isPec ? '#fde68a' : mat.stroke;

        if (s.type === 'rect') {
          const x0 = toSceneX(Math.min(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0)));
          const x1 = toSceneX(Math.max(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0)));
          const y0 = toSceneY(Math.max(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0)));
          const y1 = toSceneY(Math.min(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0)));
          pushBox(x0, y0, z0, x1, y1, z1, topCol, sideA, sideB, strokeCol);
        } else if (s.type === 'circle' || s.type === 'ring') {
          const segs = 20;
          const cx = toSceneX(s.cx ?? 0);
          const cyS = toSceneY(s.cy ?? 0);
          const r = ((s.r ?? 4) / maxDim) * 1.9;
          const topPts: Vec3[] = [];
          for (let k = 0; k < segs; k++) {
            const ang = (k / segs) * Math.PI * 2;
            const angN = ((k + 1) / segs) * Math.PI * 2;
            const xA = cx + r * Math.cos(ang);
            const yA = cyS + r * Math.sin(ang);
            const xB = cx + r * Math.cos(angN);
            const yB = cyS + r * Math.sin(angN);
            topPts.push({ x: xA, y: yA, z: z1 });
            pushShadedQuad(
              [
                { x: xA, y: yA, z: z0 },
                { x: xB, y: yB, z: z0 },
                { x: xB, y: yB, z: z1 },
                { x: xA, y: yA, z: z1 },
              ],
              k % 2 === 0 ? sideA : sideB,
              strokeCol,
              0.45
            );
          }
          pushShadedQuad(topPts, topCol, strokeCol, 0.9);
        } else if (s.type === 'polygon' && s.points && s.points.length >= 3) {
          // Downsample very dense Gerber polygons for crisp 3D frame rate
          const stride = Math.max(1, Math.floor(s.points.length / 48));
          const pts2 = s.points.filter((_, idx) => idx % stride === 0);
          if (pts2.length >= 3) {
            const topPts = pts2.map((pt) => ({ x: toSceneX(pt.x), y: toSceneY(pt.y), z: z1 }));
            for (let k = 0; k < pts2.length; k++) {
              const a = pts2[k];
              const b = pts2[(k + 1) % pts2.length];
              pushShadedQuad(
                [
                  { x: toSceneX(a.x), y: toSceneY(a.y), z: z0 },
                  { x: toSceneX(b.x), y: toSceneY(b.y), z: z0 },
                  { x: toSceneX(b.x), y: toSceneY(b.y), z: z1 },
                  { x: toSceneX(a.x), y: toSceneY(a.y), z: z1 },
                ],
                k % 2 === 0 ? sideA : sideB,
                strokeCol,
                0.45
              );
            }
            pushShadedQuad(topPts, topCol, strokeCol, 0.85);
          }
        }
      }

      // 3D Port Markers (P1 TX red coaxial feed block / pin, P2 RX cyan monitor block)
      for (const p of ports) {
        const px = toSceneX(0.5 * (p.x1 + p.x2));
        const py = toSceneY(0.5 * (p.y1 + p.y2));
        const zLo = stackup.enabled ? -0.062 : -0.07;
        const zHi = stackup.enabled ? 0.085 : 0.18;
        const topC = p.active ? '#ef4444' : '#38bdf8';
        const sideC = p.active ? '#b91c1c' : '#0284c7';
        const strokeC = p.active ? '#fecaca' : '#bae6fd';
        const half = 0.036;
        pushBox(px - half, py - half, zLo, px + half, py + half, zHi, topC, sideC, sideC, strokeC);
      }
    }

    // 3. 3D Surface Wave Relief Mesh (Live 2D FDTD or 3D Copper-Plane RMS)
    if (showSurfaceWave) {
      const gridNx = 46;
      const gridNy = 38;
      const zBase = stackup.enabled ? 0.056 : 0.025;

      let sumSq = 0;
      let cnt = 0;
      if (!result3D && solver2D) {
        for (let idx = 0; idx < solver2D.ez.length; idx += 7) {
          if (solver2D.pecMask[idx] === 0) {
            const v = solver2D.ez[idx];
            sumSq += v * v;
            cnt++;
          }
        }
      }
      const ref2d = Math.max(1e-4, Math.sqrt(sumSq / Math.max(1, cnt)) * 2.2);

      const sampleVal = (gi: number, gj: number): { signed: number; mag: number } => {
        const fx = gi / (gridNx - 1);
        const fy = gj / (gridNy - 1);
        if (result3D) {
          const ii = Math.min(result3D.nx - 1, Math.floor(fx * result3D.nx));
          const jj = Math.min(result3D.ny - 1, Math.floor(fy * result3D.ny));
          const m = Math.min(1, Math.pow(result3D.sliceXYCopper[jj * result3D.nx + ii] / Math.max(result3D.maxField, 1e-6), 0.56));
          return { signed: m, mag: m };
        }
        if (solver2D) {
          const ii = Math.min(solver2D.nx - 1, Math.floor(fx * solver2D.nx));
          const jj = Math.min(solver2D.ny - 1, Math.floor(fy * solver2D.ny));
          const idx = jj * solver2D.nx + ii;
          if (solver2D.pecMask[idx] === 1) return { signed: 0, mag: 0 };
          const s = Math.tanh(solver2D.ez[idx] / ref2d);
          return { signed: s, mag: Math.abs(s) };
        }
        return { signed: 0, mag: 0 };
      };

      const ampScale = showLobe ? 0.13 : 0.22;
      for (let j = 0; j < gridNy - 1; j++) {
        for (let i = 0; i < gridNx - 1; i++) {
          const v00 = sampleVal(i, j);
          const v10 = sampleVal(i + 1, j);
          const v11 = sampleVal(i + 1, j + 1);
          const v01 = sampleVal(i, j + 1);
          const mAvg = 0.25 * (v00.mag + v10.mag + v11.mag + v01.mag);
          if (mAvg < 0.05) continue;

          const sAvg = 0.25 * (v00.signed + v10.signed + v11.signed + v01.signed);
          const mk = (gi: number, gj: number, v: { signed: number; mag: number }): Vec3 => ({
            x: -xSpan * 0.5 + (gi / (gridNx - 1)) * xSpan,
            y: ySpan * 0.5 - (gj / (gridNy - 1)) * ySpan,
            z: zBase + (result3D ? v.mag * ampScale : v.signed * ampScale),
          });
          const pts = [mk(i, j, v00), mk(i + 1, j, v10), mk(i + 1, j + 1, v11), mk(i, j + 1, v01)];
          const col = result3D
            ? sampleColormapCss('turbo', mAvg, false).replace('rgb(', 'rgba(').replace(')', ', 0.72)')
            : sampleColormapCss('rdbu', 0.5 + 0.5 * sAvg, false).replace('rgb(', 'rgba(').replace(')', `, ${(0.34 + 0.5 * mAvg).toFixed(2)})`);
          pushShadedQuad(pts, col, undefined, 0);
        }
      }
    }

    // 4. In-Scene 3D Vertical XZ Volumetric Slice Plane (when True 3D FDTD has run!)
    if (result3D && showVerticalSlice && showStructure) {
      const { nx, nz, sliceXZMid } = result3D;
      let maxS = 1e-6;
      for (let i = 0; i < sliceXZMid.length; i++) if (sliceXZMid[i] > maxS) maxS = sliceXZMid[i];
      const zMinSlice = -0.06;
      const zMaxSlice = 0.72;
      for (let k = 0; k < nz - 1; k++) {
        for (let i = 0; i < nx - 1; i++) {
          const v = Math.min(1, Math.pow(sliceXZMid[k * nx + i] / maxS, 0.55));
          if (v < 0.08) continue;
          const x0 = -xSpan * 0.5 + (i / (nx - 1)) * xSpan;
          const x1 = -xSpan * 0.5 + ((i + 1) / (nx - 1)) * xSpan;
          const z0 = zMinSlice + (k / (nz - 1)) * (zMaxSlice - zMinSlice);
          const z1 = zMinSlice + ((k + 1) / (nz - 1)) * (zMaxSlice - zMinSlice);
          const col = sampleColormapCss('turbo', v, false)
            .replace('rgb(', 'rgba(')
            .replace(')', `, ${(0.22 + 0.52 * v).toFixed(2)})`);
          pushShadedQuad(
            [
              { x: x0, y: 0, z: z0 },
              { x: x1, y: 0, z: z0 },
              { x: x1, y: 0, z: z1 },
              { x: x0, y: 0, z: z1 },
            ],
            col,
            undefined,
            0
          );
        }
      }
    }

    // 5. 3D Spherical Radiation Pattern Balloon G(theta, phi) — UNIFIED in the same depth-sorted queue!
    let peakLobeVec: Vec3 | null = null;
    if (showLobe && activeRadiation) {
      const { nTheta, nPhi, gainLinear } = activeRadiation.grid3D;
      const lobeScale = 0.78;
      const zCenter = stackup.enabled ? 0.06 : 0.08;
      const stepT = 1;
      const stepP = 2;

      let bestR = 0;
      const getSpherePt = (it: number, ip: number): { pt: Vec3; g: number; r: number } => {
        const itC = Math.min(nTheta - 1, it);
        const ipC = ((ip % nPhi) + nPhi) % nPhi;
        const g = Math.max(0, gainLinear[itC * nPhi + ipC]);
        // Standard IEEE / Balanis 3D Pattern scaling:
        // - Linear (|E| = sqrt(g)): shows exact textbook dipole torus nulls & crisp beamwidths!
        // - Log (dB, 24 dB range): emphasizes deep side-lobes down to -24 dB.
        const norm =
          lobeScaleMode === 'linear'
            ? Math.min(1, Math.sqrt(g))
            : Math.max(0.0, Math.min(1, (10 * Math.log10(Math.max(g, 1e-4)) + 24) / 24));
        const r = norm * lobeScale;
        const theta = (itC / (nTheta - 1)) * Math.PI;
        const phi = (ipC / nPhi) * 2 * Math.PI;
        const pt: Vec3 = {
          x: r * Math.sin(theta) * Math.cos(phi),
          y: -r * Math.sin(theta) * Math.sin(phi),
          z: zCenter + r * Math.cos(theta),
        };
        if (r > bestR) {
          bestR = r;
          peakLobeVec = pt;
        }
        return { pt, g: norm, r };
      };

      for (let it = 0; it < nTheta - 1; it += stepT) {
        for (let ip = 0; ip < nPhi; ip += stepP) {
          const a = getSpherePt(it, ip);
          const b = getSpherePt(it + stepT, ip);
          const c = getSpherePt(it + stepT, ip + stepP);
          const d = getSpherePt(it, ip + stepP);
          const gAvg = 0.25 * (a.g + b.g + c.g + d.g);
          const pts = [a.pt, b.pt, c.pt, d.pt];

          // Smooth Lambertian directional shading tied to camera light
          const u1 = { x: b.pt.x - a.pt.x, y: b.pt.y - a.pt.y, z: b.pt.z - a.pt.z };
          const u2 = { x: d.pt.x - a.pt.x, y: d.pt.y - a.pt.y, z: d.pt.z - a.pt.z };
          const nx = u1.y * u2.z - u1.z * u2.y;
          const ny = u1.z * u2.x - u1.x * u2.z;
          const nz = u1.x * u2.y - u1.y * u2.x;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          const ndotl = Math.abs((nx * lightDir.x + ny * lightDir.y + nz * lightDir.z) / nLen);
          const shade = 0.56 + 0.44 * ndotl;

          const rgbRaw = sampleColormapCss('turbo', Math.min(1, gAvg), false);
          const m = rgbRaw.match(/\d+/g);
          const cr = m ? Math.min(255, Math.round(Number(m[0]) * shade)) : 120;
          const cg = m ? Math.min(255, Math.round(Number(m[1]) * shade)) : 120;
          const cb = m ? Math.min(255, Math.round(Number(m[2]) * shade)) : 120;

          const isGridLine = it % 4 === 0 || ip % 6 === 0;
          pushShadedQuad(
            pts,
            `rgba(${cr},${cg},${cb},${lobeOpacity.toFixed(2)})`,
            isGridLine ? `rgba(255,255,255,${Math.min(0.42, lobeOpacity * 0.45).toFixed(2)})` : undefined,
            0.45
          );
        }
      }
    }

    // Unified Painter's Algorithm (Farthest -> Nearest) so back lobe renders BEHIND PCB and front lobe IN FRONT!
    quads.sort((a, b) => b.depth - a.depth);
    for (const q of quads) {
      const sp0 = project(q.pts[0]);
      ctx.beginPath();
      ctx.moveTo(sp0.sx, sp0.sy);
      for (let k = 1; k < q.pts.length; k++) {
        const spk = project(q.pts[k]);
        ctx.lineTo(spk.sx, spk.sy);
      }
      ctx.closePath();
      ctx.fillStyle = q.fill;
      ctx.fill();
      if (q.stroke) {
        ctx.strokeStyle = q.stroke;
        ctx.lineWidth = q.lineWidth ?? 0.6;
        ctx.stroke();
      }
    }

    // 6. Crisp 3D Callout Labels (Ports, Peak Gain Direction Arrow, Ground Plane)
    if (showLabels) {
      ctx.save();
      const drawTag = (sx: number, sy: number, text: string, bg: string, fg = '#ffffff') => {
        ctx.font = '700 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(text).width;
        const padX = 5;
        const cx = Math.max(tw * 0.5 + padX + 6, Math.min(W - tw * 0.5 - padX - 6, sx));
        const cy = Math.max(16, Math.min(H - 16, sy));
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(cx - tw * 0.5 - padX, cy - 9, tw + padX * 2, 16, 4);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.fillText(text, cx - tw * 0.5, cy + 2.5);
      };

      if (showStructure) {
        for (const p of ports) {
          const px = toSceneX(0.5 * (p.x1 + p.x2));
          const py = toSceneY(0.5 * (p.y1 + p.y2));
          const anchor = project({ x: px, y: py, z: stackup.enabled ? 0.14 : 0.24 });
          const base = project({ x: px, y: py, z: stackup.enabled ? 0.08 : 0.17 });
          ctx.strokeStyle = p.active ? '#f87171' : '#38bdf8';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(base.sx, base.sy);
          ctx.lineTo(anchor.sx, anchor.sy);
          ctx.stroke();
          drawTag(
            anchor.sx,
            anchor.sy - 6,
            p.active ? `P${p.portNumber} TX` : `P${p.portNumber} RX`,
            p.active ? 'rgba(220,38,38,0.92)' : 'rgba(2,132,199,0.92)'
          );
        }
      }

      if (showLobe && activeRadiation && peakLobeVec) {
        const pv = peakLobeVec as Vec3;
        const zCenter = stackup.enabled ? 0.06 : 0.08;
        const p0 = project({ x: 0, y: 0, z: zCenter });
        const pTip = project({
          x: pv.x * 1.18,
          y: pv.y * 1.18,
          z: zCenter + (pv.z - zCenter) * 1.18,
        });
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(pTip.sx, pTip.sy);
        ctx.stroke();
        drawTag(
          pTip.sx,
          pTip.sy - 8,
          `${lang === 'tr' ? 'Ana Lob' : 'Peak'} ${activeRadiation.directivityDbi.toFixed(1)} dBi`,
          'rgba(217,119,6,0.94)',
          '#fffbeb'
        );
      }
      ctx.restore();
    }

    // 7. Crisp Fixed-Corner Right-Handed 3D RGB Orientation Triad (bottom-right)
    if (showAxes) {
      const gx = W - 62;
      const gy = H - 56;
      const axisLen = 32;
      const drawCornerAxis = (dir: Vec3, color: string, label: string) => {
        const rx = dir.x * rightV.x + dir.y * rightV.y + dir.z * rightV.z;
        const ry = dir.x * upV.x + dir.y * upV.y + dir.z * upV.z;
        const ex = gx + rx * axisLen;
        const ey = gy - ry * axisLen;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = '700 10.5px "JetBrains Mono", monospace';
        ctx.fillText(label, ex + (rx >= 0 ? 4 : -13), ey + (ry >= 0 ? -3 : 11));
      };
      drawCornerAxis({ x: 1, y: 0, z: 0 }, '#ef4444', '+X');
      drawCornerAxis({ x: 0, y: 1, z: 0 }, '#22c55e', '+Y');
      drawCornerAxis({ x: 0, y: 0, z: 1 }, '#38bdf8', '+Z');
    }

    ctx.restore();
  }, [
    isOpen,
    azimuth,
    elevation,
    zoom,
    viewMode,
    lobeScaleMode,
    showLobe,
    showSurfaceWave,
    showVerticalSlice,
    showLabels,
    showAxes,
    lobeOpacity,
    domain,
    stackup,
    shapes,
    ports,
    solver2D,
    effectiveTick,
    activeRadiation,
    result3D,
    isLight,
    lang,
  ]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[1140px] max-h-[92vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        {/* Modal Header */}
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Box className="w-5 h-5 text-indigo-500" />
            <div>
              <h2 className="font-bold text-sm">
                {lang === 'tr' ? '3B Elektromanyetik Sahne, Işıma Lobu ve Gerçek 3B FDTD' : '3D Electromagnetic Scene, Radiation Pattern & True 3D FDTD'}
              </h2>
              <p className="text-[11px] opacity-70 font-mono">
                {lang === 'tr'
                  ? 'Sol tık sürükle: Döndür · Tekerlek: Yakınlaştır · Sağ-el koordinat sistemi (+Z yukarı)'
                  : 'Drag to orbit naturally · Scroll to zoom · Right-handed coordinates (+Z up out of PCB)'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={triggerSolve3D}
              disabled={solving3D}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded font-semibold text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white shadow transition cursor-pointer"
            >
              {solving3D ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Cpu className="w-3.5 h-3.5" />}
              {solving3D
                ? lang === 'tr'
                  ? `3B Çözülüyor (${Math.round(progress3D.pct)}%)`
                  : `Solving 3D (${Math.round(progress3D.pct)}%)`
                : lang === 'tr'
                ? 'Gerçek 3B FDTD Çöz'
                : 'Run True 3D FDTD Solver'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Body: 3D Canvas + Right 3D Inspector */}
        <div className="flex flex-1 min-h-0 flex-col md:flex-row">
          {/* Interactive 3D Viewport */}
          <div className="relative flex-1 min-h-[340px] flex items-center justify-center bg-slate-950 overflow-hidden select-none">
            <canvas
              ref={canvasRef}
              className="w-full h-full max-w-[780px] max-h-[520px] object-contain cursor-grab active:cursor-grabbing"
              onMouseDown={(e) => {
                dragRef.current = { active: true, x: e.clientX, y: e.clientY, az0: azimuth, el0: elevation };
              }}
              onMouseMove={(e) => {
                if (!dragRef.current.active) return;
                const dx = e.clientX - dragRef.current.x;
                const dy = e.clientY - dragRef.current.y;
                // Natural turntable grab: dragging right moves front surface right; dragging down tilts top toward viewer!
                setAzimuth(dragRef.current.az0 - dx * 0.0085);
                setElevation(Math.max(-1.42, Math.min(1.48, dragRef.current.el0 + dy * 0.0085)));
              }}
              onMouseUp={() => {
                dragRef.current.active = false;
              }}
              onMouseLeave={() => {
                dragRef.current.active = false;
              }}
            />

            {/* Top-Left: Camera Angle Presets + View Mode Switcher */}
            <div className="absolute top-3 left-3 flex flex-col gap-1.5">
              <div className="flex items-center gap-1">
                {[
                  { label: 'Iso', az: -0.58, el: 0.56 },
                  { label: lang === 'tr' ? 'Üst (XY)' : 'Top (XY)', az: 0, el: 1.48 },
                  { label: lang === 'tr' ? 'Yan (XZ)' : 'Side (XZ)', az: 0, el: 0.08 },
                  { label: lang === 'tr' ? 'Ön (YZ)' : 'End (YZ)', az: Math.PI / 2, el: 0.08 },
                ].map((cam) => (
                  <button
                    key={cam.label}
                    type="button"
                    onClick={() => {
                      setAzimuth(cam.az);
                      setElevation(cam.el);
                    }}
                    className="px-2 py-1 rounded text-[10.5px] font-mono font-semibold bg-slate-900/85 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
                  >
                    {cam.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setAzimuth(-0.58);
                    setElevation(0.56);
                    setZoom(1.02);
                  }}
                  className="p-1 rounded bg-slate-900/85 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
                  title={lang === 'tr' ? 'Kamerayı Sıfırla' : 'Reset Camera'}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Quick 3-Mode Clarity Switcher */}
              <div className="inline-flex rounded-md overflow-hidden border border-slate-700 bg-slate-900/88 text-[10px] font-semibold w-fit">
                {(
                  [
                    { id: 'all', label: lang === 'tr' ? 'Tümü (Yapı+Lob)' : 'All (3D+Lobe)' },
                    { id: 'structure', label: lang === 'tr' ? 'Sadece Yapı & Dalga' : 'Structure + Wave' },
                    { id: 'lobe', label: lang === 'tr' ? 'Sadece Işıma Lobu' : 'Lobe Only' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => applyViewMode(m.id)}
                    className={`px-2 py-1 cursor-pointer transition ${
                      viewMode === m.id ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Top-Right Honest Physics Provenance Pill (or Live 3D Worker Progress) */}
            {solving3D ? (
              <div className="absolute top-3 right-3 px-3 py-2 rounded-lg bg-slate-900/92 border border-indigo-500/60 text-slate-100 shadow-lg backdrop-blur-md min-w-[220px] font-mono text-[11px]">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="flex items-center gap-1.5 font-semibold text-indigo-300">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {lang === 'tr' ? progress3D.stageTr || '3B FDTD...' : progress3D.stageEn || '3D FDTD...'}
                  </span>
                  <span className="font-bold text-sky-400">{Math.round(progress3D.pct)}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-[width] duration-100"
                    style={{ width: `${Math.max(6, Math.min(100, progress3D.pct))}%` }}
                  />
                </div>
              </div>
            ) : (
              <div
                className={`absolute top-3 right-3 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono max-w-[250px] leading-snug backdrop-blur-sm ${
                  result3D
                    ? 'bg-emerald-950/88 border-emerald-500/50 text-emerald-200'
                    : 'bg-slate-900/88 border-amber-500/40 text-amber-200'
                }`}
              >
                {result3D ? (
                  <>
                    <div className="font-bold text-emerald-300">
                      ✓ {lang === 'tr' ? 'Gerçek 3B Hacimsel FDTD' : 'True 3D Volumetric FDTD'}
                    </div>
                    <div className="opacity-85">
                      {result3D.nx}×{result3D.ny}×{result3D.nz} · Ex,Ey,Ez,Hx,Hy,Hz
                    </div>
                  </>
                ) : (
                  <>
                    <div className="font-bold text-amber-300">
                      {lang === 'tr' ? '2B → 3B Önizleme Modu' : '2D → 3D Extruded Preview'}
                    </div>
                    <div className="opacity-80">
                      {lang === 'tr'
                        ? 'Tahmini 3B lob + 2B yüzey dalgası. Gerçek 3B Maxwell için sağ üstteki butona basın.'
                        : 'Extruded geometry + 2D wave + estimated 3D shell. Click "Run True 3D FDTD" for full 3D.'}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Bottom-Left: dBi Colorbar + Scene Legend ("What am I looking at?") */}
            <div className="absolute bottom-3 left-3 flex flex-col gap-1.5">
              {activeRadiation && showLobe && (
                <div className="px-2.5 py-1.5 rounded bg-slate-900/88 border border-slate-700 text-slate-200 font-mono text-[10px] w-fit">
                  <div className="flex justify-between gap-4 mb-1">
                    <span>
                      {lobeScaleMode === 'linear'
                        ? lang === 'tr'
                          ? '3B Alan Lobu (Lineer |E|)'
                          : '3D Field Pattern (Linear |E|)'
                        : lang === 'tr'
                        ? '3B Kazanç Lobu (Log dBi)'
                        : '3D Gain Pattern (Log dBi)'}
                    </span>
                    <span className="text-amber-400 font-bold">Max {activeRadiation.directivityDbi.toFixed(2)} dBi</span>
                  </div>
                  <div className="w-44 h-2 rounded-sm" style={{ background: colormapGradientCss('turbo', false) }} />
                  <div className="flex justify-between opacity-70 mt-0.5">
                    {lobeScaleMode === 'linear' ? (
                      <>
                        <span>0.0 (Null)</span>
                        <span>0.5</span>
                        <span>1.0 (Peak)</span>
                      </>
                    ) : (
                      <>
                        <span>{(activeRadiation.directivityDbi - 24).toFixed(0)} dBi</span>
                        <span>{(activeRadiation.directivityDbi - 12).toFixed(0)}</span>
                        <span>{activeRadiation.directivityDbi.toFixed(1)} dBi</span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Compact Visual Legend so every object is unmistakably clear */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1 rounded bg-slate-900/85 border border-slate-700/80 text-slate-200 text-[10px] font-mono">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-orange-500 border border-amber-200/70 inline-block" />
                  {lang === 'tr' ? 'Bakır/Metal' : 'Metal/Cu'}
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600/80 border border-emerald-400 inline-block" />
                  {lang === 'tr' ? 'Alttaş/Lens' : 'Substrate/Lens'}
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-red-500 border border-red-200 inline-block" />
                  P1 TX
                </span>
                {showSurfaceWave && (
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-r from-sky-500 to-rose-500 inline-block" />
                    {lang === 'tr' ? 'Dalga |E|' : 'Wave |E|'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right 3D Control & Volumetric Slice Sidebar */}
          <div
            className={`w-full md:w-[310px] lg:w-[325px] p-3.5 border-t md:border-t-0 md:border-l flex flex-col gap-3 overflow-y-auto text-xs ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/80 border-slate-800'
            }`}
          >
            {/* Plain-Language "What Am I Seeing?" Card */}
            <div className={`p-2.5 rounded-lg border text-[11px] leading-relaxed ${isLight ? 'bg-sky-50 border-sky-200 text-slate-700' : 'bg-sky-950/35 border-sky-800/70 text-slate-200'}`}>
              <div className="font-bold text-sky-400 mb-1">
                {lang === 'tr' ? 'Bu 3B Sahnede Ne Görüyorsunuz?' : 'What Are You Seeing Here?'}
              </div>
              <p className="opacity-85">
                {stackup.enabled
                  ? lang === 'tr'
                    ? 'Alt katmanda bakır GND düzlemi, ortada dielektrik PCB, üstte anten bakırı ve kırmızı P1 besleme portu var. Renkli balon, antenin uzaya (+Z yukarı) hangi yöne daha güçlü ışıma yaptığını (dBi) gösterir.'
                    : 'Bottom copper GND plane, dielectric substrate, top antenna copper, and red P1 feed. The translucent balloon shows where the antenna radiates strongest into +Z sky (dBi).'
                  : lang === 'tr'
                  ? '2B tasarımınızın 3B yükseltilmiş geometrisi, üzerindeki canlı elektrik alan dalgaları ve (antenlerde) ışıma yönünü gösteren 3B kazanç balonu. Yapıyı net görmek için "Sadece Yapı & Dalga"ya tıklayın.'
                  : 'Your 2D geometry extruded into 3D with live E-field wave height-map and (for antennas) a translucent 3D gain shell. Click "Structure + Wave" anytime to inspect the geometry alone.'}
              </p>
            </div>

            {/* Display Layer Toggles */}
            <div className="space-y-2">
              <div className="text-[10.5px] font-mono uppercase tracking-wider font-bold opacity-65 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" />
                {lang === 'tr' ? '3B Görünüm Katmanları' : '3D Viewport Layers'}
              </div>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{lang === 'tr' ? '3B Küresel Işıma Lobu (dBi)' : '3D Radiation Lobe (dBi)'}</span>
                <input
                  type="checkbox"
                  checked={showLobe}
                  onChange={(e) => {
                    setShowLobe(e.target.checked);
                    setViewMode(e.target.checked ? (showSurfaceWave ? 'all' : 'lobe') : 'structure');
                  }}
                  className="accent-indigo-500"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{lang === 'tr' ? '3B Yüzey Dalgası (|E|)' : '3D Surface Wave Relief (|E|)'}</span>
                <input type="checkbox" checked={showSurfaceWave} onChange={(e) => setShowSurfaceWave(e.target.checked)} className="accent-sky-500" />
              </label>
              {result3D && (
                <label className="flex items-center justify-between cursor-pointer">
                  <span>{lang === 'tr' ? '3B Dikey XZ Alan Kesiti' : '3D Vertical XZ Field Slice'}</span>
                  <input type="checkbox" checked={showVerticalSlice} onChange={(e) => setShowVerticalSlice(e.target.checked)} className="accent-emerald-500" />
                </label>
              )}
              <label className="flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-1">
                  <Tag className="w-3 h-3 opacity-70" />
                  {lang === 'tr' ? 'Port & Ana Lob Etiketleri' : 'Port & Peak Gain Labels'}
                </span>
                <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} className="accent-amber-500" />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{lang === 'tr' ? 'XYZ Eksenleri' : 'XYZ Coordinate Triad'}</span>
                <input type="checkbox" checked={showAxes} onChange={(e) => setShowAxes(e.target.checked)} className="accent-sky-500" />
              </label>
              {showLobe && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px]">{lang === 'tr' ? 'Lob Ölçeği' : 'Pattern Scale'}</span>
                    <div className="inline-flex rounded border border-slate-700 overflow-hidden text-[10px] font-mono">
                      <button
                        type="button"
                        onClick={() => setLobeScaleMode('linear')}
                        className={`px-2 py-0.5 cursor-pointer font-semibold ${
                          lobeScaleMode === 'linear' ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        {lang === 'tr' ? 'Lineer |E|' : 'Linear |E|'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setLobeScaleMode('db')}
                        className={`px-2 py-0.5 cursor-pointer font-semibold ${
                          lobeScaleMode === 'db' ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        Log (dB)
                      </button>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span>{lang === 'tr' ? 'Lob Şeffaflığı' : 'Lobe Opacity'}</span>
                      <span className="font-mono">{Math.round(lobeOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={0.9}
                      step={0.05}
                      value={lobeOpacity}
                      onChange={(e) => setLobeOpacity(Number(e.target.value))}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Volumetric 3D FDTD Results */}
            <div className={`p-3 rounded-lg border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-950/70 border-slate-800'}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold flex items-center gap-1.5 text-indigo-400">
                  <Layers className="w-3.5 h-3.5" />
                  {lang === 'tr' ? 'Gerçek 3B Hacimsel FDTD' : 'True 3D Volumetric FDTD'}
                </span>
                {result3D && (
                  <span className="font-mono text-[10px] opacity-70">{result3D.elapsedMs} ms</span>
                )}
              </div>

              {!result3D ? (
                <div className="text-[11px] opacity-80 leading-relaxed space-y-2">
                  <p>
                    {lang === 'tr'
                      ? 'Gerçek 6-bileşenli 3B Yee ızgarasını (44×38×18: alt GND + dielektrik kalınlık + üst bakır + hava hacmi) çalıştırarak dikey XZ/YZ alan kesitlerini ve 3B S₁₁ hesabını görebilirsiniz.'
                      : 'Run the full 6-component 3D Yee grid (44×38×18: PEC ground + substrate height + top copper + air) to inspect vertical XZ/YZ volumetric slices and true 3D S₁₁.'}
                  </p>
                  <button
                    type="button"
                    onClick={triggerSolve3D}
                    disabled={solving3D}
                    className="w-full py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    {lang === 'tr' ? '3B Çözücüyü Başlat (~0.6 sn)' : 'Launch 3D Solver (~0.6s)'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-1 font-mono text-[10.5px]">
                    {(['xy', 'xz', 'yz'] as const).map((sv) => (
                      <button
                        key={sv}
                        type="button"
                        onClick={() => setSliceView(sv)}
                        className={`py-1 rounded font-semibold uppercase cursor-pointer border ${
                          sliceView === sv
                            ? 'bg-indigo-600 text-white border-indigo-500'
                            : isLight
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        {sv === 'xy' ? 'XY (Top)' : sv === 'xz' ? 'XZ (Side)' : 'YZ (End)'}
                      </button>
                    ))}
                  </div>

                  <div className="rounded border border-slate-700 bg-black p-1">
                    <canvas
                      ref={sliceCanvasRef}
                      className="w-full h-32 object-contain"
                      style={{ imageRendering: 'auto' }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                    <div className={`p-1.5 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
                      <div className="opacity-65 text-[9.5px]">3D Grid</div>
                      <div className="font-bold">{result3D.nx}×{result3D.ny}×{result3D.nz}</div>
                    </div>
                    <div className={`p-1.5 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
                      <div className="opacity-65 text-[9.5px]">3D Directivity</div>
                      <div className="font-bold text-indigo-400">{result3D.radiation.directivityDbi.toFixed(2)} dBi</div>
                    </div>
                    <div className={`p-1.5 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
                      <div className="opacity-65 text-[9.5px]">3D Resonance</div>
                      <div className="font-bold text-sky-500">
                        {result3D.vna.resonantFreqGHz ? `${result3D.vna.resonantFreqGHz.toFixed(2)} GHz` : '—'}
                      </div>
                    </div>
                    <div className={`p-1.5 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
                      <div className="opacity-65 text-[9.5px]">3D Min S₁₁</div>
                      <div className="font-bold text-emerald-500">{result3D.vna.minS11Db.toFixed(1)} dB</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onApply3DVna(result3D.vna, result3D.radiation);
                      onClose();
                    }}
                    className="w-full py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {lang === 'tr' ? '3B Sonuçları VNA & Işıma Paneline Aktar' : 'Send 3D S₁₁ & Pattern to Main VNA'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
