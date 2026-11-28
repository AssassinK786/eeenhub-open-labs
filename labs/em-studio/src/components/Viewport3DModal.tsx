import React, { useEffect, useRef, useState } from 'react';
import { Box, Cpu, Eye, Layers, Loader2, Play, RefreshCw, RotateCcw, Sparkles, X } from 'lucide-react';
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

export const Viewport3DModal: React.FC<Viewport3DModalProps> = ({
  isOpen,
  onClose,
  domain,
  stackup,
  shapes,
  ports,
  isRadiatingDesign = true,
  solver2D,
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

  const [yaw, setYaw] = useState(-0.68);
  const [pitch, setPitch] = useState(0.54);
  const [zoom, setZoom] = useState(1.0);
  const [showLobe, setShowLobe] = useState(isRadiatingDesign);
  const [showSurfaceWave, setShowSurfaceWave] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [lobeOpacity, setLobeOpacity] = useState(0.74);
  const [sliceView, setSliceView] = useState<'xy' | 'xz' | 'yz'>('xy');
  const [solving3D, setSolving3D] = useState(false);
  const [progress3D, setProgress3D] = useState<EmProgressState>({
    active: false,
    pct: 0,
    stageEn: '',
    stageTr: '',
  });

  // Sync default lobe visibility when switching between antennas vs closed waveguides
  useEffect(() => {
    if (isOpen) {
      setShowLobe(isRadiatingDesign);
    }
  }, [isOpen, isRadiatingDesign]);

  const dragRef = useRef<{ active: boolean; x: number; y: number; yaw0: number; pitch0: number }>({
    active: false,
    x: 0,
    y: 0,
    yaw0: 0,
    pitch0: 0,
  });

  const isLight = theme === 'light';
  const activeRadiation = result3D?.radiation || radiation2D;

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
      })
      .catch(() => {
        // Fallback to direct solver if Web Worker is unavailable
        const res = runFdtd3DSolver(domain, stackup, shapes, ports, opts);
        onResult3D(res);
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

  // Draw 3D Volumetric Slice preview (when 3D FDTD result exists)
  useEffect(() => {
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
      // Flip vertical z for XZ/YZ so ground is at bottom and air is at top!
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

  // Main 3D Perspective Viewport Renderer (Structure Stackup + 3D Surface Waves + 3D Spherical Radiation Lobe)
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

    // Studio background gradient
    const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.45, 40, W * 0.5, H * 0.5, W * 0.65);
    if (isLight) {
      bgGrad.addColorStop(0, '#ffffff');
      bgGrad.addColorStop(1, '#e2e8f0');
    } else {
      bgGrad.addColorStop(0, '#111b33');
      bgGrad.addColorStop(1, '#060a14');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 3D Projection Math (normalized scene coords in [-1, 1])
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const camDist = 3.5 / zoom;
    const fov = 560;

    const rot = (v: Vec3): Vec3 => {
      // Yaw around Z, then Pitch around X
      const x1 = v.x * cy - v.y * sy;
      const y1 = v.x * sy + v.y * cy;
      const z1 = v.z;
      const y2 = y1 * cp - z1 * sp;
      const z2 = y1 * sp + z1 * cp;
      return { x: x1, y: y2, z: z2 };
    };

    const project = (v: Vec3) => {
      const r = rot(v);
      const depth = camDist - r.y;
      const scale = fov / Math.max(0.4, depth);
      return {
        sx: W * 0.5 + r.x * scale,
        sy: H * 0.54 - r.z * scale,
        depth,
      };
    };

    // Coordinate normalization: map domain mm -> [-1, 1]
    const maxDim = Math.max(domain.widthMm, domain.heightMm, 20);
    const toSceneX = (mmX: number) => ((mmX - domain.widthMm * 0.5) / maxDim) * 1.9;
    const toSceneY = (mmY: number) => -((mmY - domain.heightMm * 0.5) / maxDim) * 1.9;

    const quads: Quad3D[] = [];
    const pushBox = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      topCol: string,
      sideCol: string,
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

      const faces: Array<{ pts: Vec3[]; fill: string }> = [
        { pts: [p001, p101, p111, p011], fill: topCol }, // Top
        { pts: [p000, p010, p110, p100], fill: sideCol }, // Bottom
        { pts: [p000, p100, p101, p001], fill: sideCol }, // Front
        { pts: [p100, p110, p111, p101], fill: sideCol }, // Right
        { pts: [p110, p010, p011, p111], fill: sideCol }, // Back
        { pts: [p010, p000, p001, p011], fill: sideCol }, // Left
      ];

      for (const f of faces) {
        let d = 0;
        for (const pt of f.pts) d += project(pt).depth;
        quads.push({ pts: f.pts, fill: f.fill, stroke: strokeCol, lineWidth: 0.7, depth: d / f.pts.length });
      }
    };

    // 1. Reference Floor Grid at z = -0.08
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(100,116,139,0.22)' : 'rgba(148,163,184,0.14)';
    ctx.lineWidth = 1;
    for (let g = -5; g <= 5; g++) {
      const c = g * 0.24;
      const a1 = project({ x: c, y: -1.2, z: -0.09 });
      const a2 = project({ x: c, y: 1.2, z: -0.09 });
      ctx.beginPath();
      ctx.moveTo(a1.sx, a1.sy);
      ctx.lineTo(a2.sx, a2.sy);
      ctx.stroke();

      const b1 = project({ x: -1.2, y: c, z: -0.09 });
      const b2 = project({ x: 1.2, y: c, z: -0.09 });
      ctx.beginPath();
      ctx.moveTo(b1.sx, b1.sy);
      ctx.lineTo(b2.sx, b2.sy);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Extrude 3D PCB Ground Plane + Substrate + Copper/Dielectric Shapes
    if (stackup.enabled && stackup.hasGroundPlane) {
      // Find substrate bounds or use main substrate shape
      const subShape = shapes.find((s) => MATERIALS[s.materialId]?.role === 'substrate' && s.type === 'rect');
      if (subShape) {
        const x0 = toSceneX(subShape.x ?? 0);
        const x1 = toSceneX((subShape.x ?? 0) + (subShape.w ?? 20));
        const y0 = toSceneY((subShape.y ?? 0) + (subShape.h ?? 20));
        const y1 = toSceneY(subShape.y ?? 0);
        // Bottom copper ground foil
        pushBox(x0, y0, -0.08, x1, y1, -0.055, '#b45309', '#92400e', 'rgba(245,158,11,0.5)');
      }
    }

    for (const s of shapes) {
      if (s.visible === false) continue;
      const mat = MATERIALS[s.materialId] || MATERIALS.air;
      const isSub = mat.role === 'substrate';
      const z0 = stackup.enabled ? (isSub ? -0.055 : 0.015) : -0.06;
      const z1 = stackup.enabled ? (isSub ? 0.015 : 0.036) : mat.isPec ? 0.14 : 0.11;

      const fillTop = isSub
        ? `rgba(22, 163, 74, ${mat.alpha3D})`
        : mat.isPec
        ? '#ea580c'
        : mat.color;
      const fillSide = isSub ? 'rgba(21, 128, 61, 0.72)' : mat.isPec ? '#9a3412' : mat.color;

      if (s.type === 'rect') {
        const x0 = toSceneX(s.x ?? 0);
        const x1 = toSceneX((s.x ?? 0) + (s.w ?? 0));
        const y0 = toSceneY((s.y ?? 0) + (s.h ?? 0));
        const y1 = toSceneY(s.y ?? 0);
        pushBox(x0, y0, z0, x1, y1, z1, fillTop, fillSide, mat.stroke);
      } else if (s.type === 'circle' || s.type === 'ring') {
        // Approximate cylinder/ring as 14-gon prism
        const segs = 14;
        const cx = toSceneX(s.cx ?? 0);
        const cyS = toSceneY(s.cy ?? 0);
        const r = ((s.r ?? 4) / maxDim) * 1.9;
        const topPts: Vec3[] = [];
        for (let k = 0; k < segs; k++) {
          const ang = (k / segs) * Math.PI * 2;
          const xA = cx + r * Math.cos(ang);
          const yA = cyS + r * Math.sin(ang);
          const angN = ((k + 1) / segs) * Math.PI * 2;
          const xB = cx + r * Math.cos(angN);
          const yB = cyS + r * Math.sin(angN);
          topPts.push({ x: xA, y: yA, z: z1 });
          const sidePts = [
            { x: xA, y: yA, z: z0 },
            { x: xB, y: yB, z: z0 },
            { x: xB, y: yB, z: z1 },
            { x: xA, y: yA, z: z1 },
          ];
          const depth = sidePts.reduce((acc, p) => acc + project(p).depth, 0) / 4;
          quads.push({ pts: sidePts, fill: fillSide, stroke: mat.stroke, lineWidth: 0.5, depth });
        }
        const topDepth = topPts.reduce((acc, p) => acc + project(p).depth, 0) / topPts.length;
        quads.push({ pts: topPts, fill: fillTop, stroke: mat.stroke, lineWidth: 0.8, depth: topDepth });
      } else if (s.type === 'polygon' && s.points && s.points.length >= 3) {
        const topPts = s.points.map((pt) => ({ x: toSceneX(pt.x), y: toSceneY(pt.y), z: z1 }));
        for (let k = 0; k < s.points.length; k++) {
          const a = s.points[k];
          const b = s.points[(k + 1) % s.points.length];
          const sidePts = [
            { x: toSceneX(a.x), y: toSceneY(a.y), z: z0 },
            { x: toSceneX(b.x), y: toSceneY(b.y), z: z0 },
            { x: toSceneX(b.x), y: toSceneY(b.y), z: z1 },
            { x: toSceneX(a.x), y: toSceneY(a.y), z: z1 },
          ];
          const d = sidePts.reduce((acc, p) => acc + project(p).depth, 0) / 4;
          quads.push({ pts: sidePts, fill: fillSide, stroke: mat.stroke, lineWidth: 0.5, depth: d });
        }
        const td = topPts.reduce((acc, p) => acc + project(p).depth, 0) / topPts.length;
        quads.push({ pts: topPts, fill: fillTop, stroke: mat.stroke, lineWidth: 0.8, depth: td });
      }
    }

    // Gold SMA Coaxial Launch Connector at Port 1 for planar circuits!
    if (stackup.enabled && ports.length > 0) {
      const p1 = ports[0];
      const px = toSceneX(p1.x1);
      const py = toSceneY(0.5 * (p1.y1 + p1.y2));
      pushBox(px - 0.14, py - 0.07, -0.07, px + 0.02, py + 0.07, 0.08, '#f59e0b', '#b45309', '#fde68a');
    }

    // 3. High-Resolution 3D Surface Field Wave Height-Map (50x42 crisp shaded relief!)
    if (showSurfaceWave) {
      const gridNx = 50;
      const gridNy = 42;
      const zBase = stackup.enabled ? 0.042 : 0.012;
      const xSpan = (domain.widthMm / maxDim) * 1.9;
      const ySpan = (domain.heightMm / maxDim) * 1.9;

      // Precompute RMS normalization for vivid wave relief even on low-amplitude dipoles/antennas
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
      const ref2d = Math.max(1e-4, Math.sqrt(sumSq / Math.max(1, cnt)) * 2.4);

      const sampleVal = (gi: number, gj: number): { signed: number; mag: number } => {
        const fx = gi / (gridNx - 1);
        const fy = gj / (gridNy - 1);
        if (result3D) {
          const ii = Math.min(result3D.nx - 1, Math.floor(fx * result3D.nx));
          const jj = Math.min(result3D.ny - 1, Math.floor(fy * result3D.ny));
          const m = Math.min(1, Math.pow(result3D.sliceXYCopper[jj * result3D.nx + ii] / Math.max(result3D.maxField, 1e-6), 0.58));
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
            z: zBase + (result3D ? v.mag * 0.16 : v.signed * 0.12),
          });
          const pts = [mk(i, j, v00), mk(i + 1, j, v10), mk(i + 1, j + 1, v11), mk(i, j + 1, v01)];
          const depth = pts.reduce((a, p) => a + project(p).depth, 0) / 4;
          const col = result3D
            ? sampleColormapCss('turbo', mAvg, false).replace('rgb(', 'rgba(').replace(')', ', 0.72)')
            : sampleColormapCss('rdbu', 0.5 + 0.5 * sAvg, false).replace('rgb(', 'rgba(').replace(')', `, ${(0.35 + 0.5 * mAvg).toFixed(2)})`);
          quads.push({ pts, fill: col, depth });
        }
      }
    }

    // Pass 1: Painter's sort & draw 3D Structure + 3D Surface Wave Field cleanly FIRST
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

    // Pass 2: Smooth, Lambertian-Shaded 3D Spherical Radiation Pattern Balloon G(theta, phi)
    if (showLobe && activeRadiation) {
      const { nTheta, nPhi, gainLinear } = activeRadiation.grid3D;
      const lobeScale = 0.94;
      const zCenter = stackup.enabled ? 0.08 : 0.10;

      // Draw subtle polar reference meridian & elevation rings around radiation sphere
      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(71,85,105,0.22)' : 'rgba(148,163,184,0.18)';
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 3]);
      for (const ringR of [0.48, 0.94]) {
        ctx.beginPath();
        for (let k = 0; k <= 48; k++) {
          const ang = (k / 48) * Math.PI * 2;
          const p = project({ x: ringR * Math.cos(ang), y: ringR * Math.sin(ang), z: zCenter });
          if (k === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      const lobeQuads: Quad3D[] = [];
      const stepT = 1; // Full smooth 36-band resolution in theta!
      const stepP = 2; // Smooth 36-band resolution in phi!

      const getSpherePt = (it: number, ip: number): { pt: Vec3; g: number } => {
        const itC = Math.min(nTheta - 1, it);
        const ipC = ((ip % nPhi) + nPhi) % nPhi;
        const g = gainLinear[itC * nPhi + ipC];
        // Smooth dB-compressed spherical radius (standard full-wave EM radiation balloon scaling)
        const dbNorm = Math.max(0.06, Math.min(1, (10 * Math.log10(Math.max(g, 1e-3)) + 22) / 22));
        const r = Math.pow(dbNorm, 1.35) * lobeScale;
        const theta = (itC / (nTheta - 1)) * Math.PI;
        const phi = (ipC / nPhi) * 2 * Math.PI;
        return {
          pt: {
            x: r * Math.sin(theta) * Math.cos(phi),
            y: -r * Math.sin(theta) * Math.sin(phi),
            z: zCenter + r * Math.cos(theta),
          },
          g: dbNorm,
        };
      };

      // Directional studio light for smooth sculptural 3D shading
      const lightDir = { x: 0.45, y: -0.45, z: 0.77 };

      for (let it = 0; it < nTheta - 1; it += stepT) {
        for (let ip = 0; ip < nPhi; ip += stepP) {
          const a = getSpherePt(it, ip);
          const b = getSpherePt(it + stepT, ip);
          const c = getSpherePt(it + stepT, ip + stepP);
          const d = getSpherePt(it, ip + stepP);
          const gAvg = 0.25 * (a.g + b.g + c.g + d.g);
          const pts = [a.pt, b.pt, c.pt, d.pt];

          // Compute 3D surface normal for smooth Lambertian lighting
          const u1 = { x: b.pt.x - a.pt.x, y: b.pt.y - a.pt.y, z: b.pt.z - a.pt.z };
          const u2 = { x: d.pt.x - a.pt.x, y: d.pt.y - a.pt.y, z: d.pt.z - a.pt.z };
          const nx = u1.y * u2.z - u1.z * u2.y;
          const ny = u1.z * u2.x - u1.x * u2.z;
          const nz = u1.x * u2.y - u1.y * u2.x;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          const ndotl = Math.abs((nx * lightDir.x + ny * lightDir.y + nz * lightDir.z) / nLen);
          const shade = 0.58 + 0.42 * ndotl;

          const rgbRaw = sampleColormapCss('turbo', Math.min(1, gAvg), false);
          const m = rgbRaw.match(/\d+/g);
          const cr = m ? Math.min(255, Math.round(Number(m[0]) * shade)) : 120;
          const cg = m ? Math.min(255, Math.round(Number(m[1]) * shade)) : 120;
          const cb = m ? Math.min(255, Math.round(Number(m[2]) * shade)) : 120;

          const depth = pts.reduce((acc, p) => acc + project(p).depth, 0) / 4;
          const isGridLine = it % 4 === 0 || ip % 6 === 0;
          lobeQuads.push({
            pts,
            fill: `rgba(${cr},${cg},${cb},${lobeOpacity.toFixed(2)})`,
            stroke: isGridLine ? `rgba(255,255,255,${(lobeOpacity * 0.24).toFixed(2)})` : undefined,
            lineWidth: 0.45,
            depth,
          });
        }
      }

      lobeQuads.sort((a, b) => b.depth - a.depth);
      for (const q of lobeQuads) {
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
          ctx.lineWidth = q.lineWidth ?? 0.45;
          ctx.stroke();
        }
      }
    }

    // 5. Crisp Fixed-Corner 3D RGB Orientation Triad (bottom-right of 3D canvas — never overlaps geometry!)
    if (showAxes) {
      const gx = W - 64;
      const gy = H - 54;
      const axisLen = 32;
      const drawCornerAxis = (dir: Vec3, color: string, label: string) => {
        const r = rot(dir);
        const ex = gx + r.x * axisLen;
        const ey = gy - r.z * axisLen;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = '700 10.5px "JetBrains Mono", monospace';
        ctx.fillText(label, ex + (r.x >= 0 ? 4 : -10), ey + (r.z >= 0 ? -3 : 10));
      };
      drawCornerAxis({ x: 1, y: 0, z: 0 }, '#ef4444', 'X');
      drawCornerAxis({ x: 0, y: 1, z: 0 }, '#22c55e', 'Y');
      drawCornerAxis({ x: 0, y: 0, z: 1 }, '#38bdf8', 'Z');
    }

    ctx.restore();
  }, [isOpen, yaw, pitch, zoom, showLobe, showSurfaceWave, showAxes, lobeOpacity, domain, stackup, shapes, ports, solver2D, activeRadiation, result3D, isLight]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[1120px] max-h-[92vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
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
                {lang === 'tr' ? '3B Elektromanyetik Yapı, Işıma Lobu ve 3B Hacimsel FDTD' : '3D Electromagnetic Viewport, Radiation Lobe & Volumetric 3D FDTD'}
              </h2>
              <p className="text-[11px] opacity-70 font-mono">
                {lang === 'tr'
                  ? 'Döndürmek için sürükleyin · Yakınlaştırmak için kaydırın · Gerçek 6-bileşenli 3B Maxwell çözücü'
                  : 'Drag to orbit · Scroll to zoom · Real 6-component 3D Yee-grid Maxwell solver (Ex, Ey, Ez, Hx, Hy, Hz)'}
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
        <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
          {/* Interactive 3D Viewport */}
          <div className="relative flex-1 flex items-center justify-center bg-slate-950 overflow-hidden">
            <canvas
              ref={canvasRef}
              className="w-full h-full max-w-[780px] max-h-[520px] cursor-grab active:cursor-grabbing"
              onMouseDown={(e) => {
                dragRef.current = { active: true, x: e.clientX, y: e.clientY, yaw0: yaw, pitch0: pitch };
              }}
              onMouseMove={(e) => {
                if (!dragRef.current.active) return;
                const dx = e.clientX - dragRef.current.x;
                const dy = e.clientY - dragRef.current.y;
                setYaw(dragRef.current.yaw0 + dx * 0.008);
                setPitch(Math.max(-1.45, Math.min(1.45, dragRef.current.pitch0 + dy * 0.008)));
              }}
              onMouseUp={() => {
                dragRef.current.active = false;
              }}
              onMouseLeave={() => {
                dragRef.current.active = false;
              }}
              onWheel={(e) => {
                e.preventDefault();
                setZoom((z) => Math.max(0.55, Math.min(2.4, z * (e.deltaY < 0 ? 1.08 : 0.92))));
              }}
            />

            {/* Camera Angle Presets */}
            <div className="absolute top-3 left-3 flex items-center gap-1">
              {[
                { label: 'Iso', y: -0.68, p: 0.54 },
                { label: 'Top', y: 0, p: 1.42 },
                { label: 'Side', y: 0, p: 0.08 },
                { label: 'Front', y: -Math.PI / 2, p: 0.14 },
              ].map((cam) => (
                <button
                  key={cam.label}
                  type="button"
                  onClick={() => {
                    setYaw(cam.y);
                    setPitch(cam.p);
                  }}
                  className="px-2 py-1 rounded text-[10.5px] font-mono font-semibold bg-slate-900/80 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  {cam.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setYaw(-0.68);
                  setPitch(0.54);
                  setZoom(1);
                }}
                className="p-1 rounded bg-slate-900/80 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
                title="Reset Camera"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Live 3D Worker Progress Overlay */}
            {solving3D && (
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
            )}

            {/* dBi Colorbar Overlay */}
            {activeRadiation && showLobe && (
              <div className="absolute bottom-3 left-3 px-2.5 py-1.5 rounded bg-slate-900/88 border border-slate-700 text-slate-200 font-mono text-[10px]">
                <div className="flex justify-between gap-4 mb-1">
                  <span>3D Gain (dBi)</span>
                  <span className="text-amber-400 font-bold">Max {activeRadiation.directivityDbi.toFixed(2)} dBi</span>
                </div>
                <div className="w-40 h-2 rounded-sm" style={{ background: colormapGradientCss('turbo', false) }} />
                <div className="flex justify-between opacity-70 mt-0.5">
                  <span>{(activeRadiation.directivityDbi - 25).toFixed(0)}</span>
                  <span>{(activeRadiation.directivityDbi - 12).toFixed(0)}</span>
                  <span>{activeRadiation.directivityDbi.toFixed(1)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Right 3D Control & Volumetric Slice Sidebar */}
          <div
            className={`w-full lg:w-[320px] p-4 border-t lg:border-t-0 lg:border-l flex flex-col gap-3 overflow-y-auto text-xs ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/80 border-slate-800'
            }`}
          >
            {/* Display Layer Toggles */}
            <div className="space-y-2">
              <div className="text-[10.5px] font-mono uppercase tracking-wider font-bold opacity-65 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" />
                {lang === 'tr' ? '3B Görünüm Katmanları' : '3D Viewport Layers'}
              </div>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{lang === 'tr' ? '3B Küresel Işıma Lobu' : '3D Spherical Radiation Lobe'}</span>
                <input type="checkbox" checked={showLobe} onChange={(e) => setShowLobe(e.target.checked)} className="accent-indigo-500" />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{lang === 'tr' ? '3B Yüzey Alanı (|E|)' : '3D Surface Field Mesh (|E|)'}</span>
                <input type="checkbox" checked={showSurfaceWave} onChange={(e) => setShowSurfaceWave(e.target.checked)} className="accent-sky-500" />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{lang === 'tr' ? 'XYZ Eksenleri' : 'XYZ Coordinate Triad'}</span>
                <input type="checkbox" checked={showAxes} onChange={(e) => setShowAxes(e.target.checked)} className="accent-sky-500" />
              </label>
              <div>
                <div className="flex justify-between text-[11px] mb-0.5">
                  <span>{lang === 'tr' ? 'Lob Şeffaflığı' : 'Lobe Opacity'}</span>
                  <span className="font-mono">{Math.round(lobeOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={0.95}
                  step={0.05}
                  value={lobeOpacity}
                  onChange={(e) => setLobeOpacity(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>
            </div>

            {/* Volumetric 3D FDTD Results */}
            <div className={`p-3 rounded-lg border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-950/70 border-slate-800'}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold flex items-center gap-1.5 text-indigo-400">
                  <Layers className="w-3.5 h-3.5" />
                  {lang === 'tr' ? '3B Hacimsel FDTD Kesitleri' : '3D Volumetric FDTD Slices'}
                </span>
                {result3D && (
                  <span className="font-mono text-[10px] opacity-70">{result3D.elapsedMs} ms</span>
                )}
              </div>

              {!result3D ? (
                <div className="text-[11px] opacity-80 leading-relaxed space-y-2">
                  <p>
                    {lang === 'tr'
                      ? 'Gerçek 3B Yee ızgarası (44×38×18, 6 alan bileşeni, toprak düzlemi + dielektrik kalınlık + üst bakır) ile 3B hacimsel alan kesitleri ve 3B S₁₁ hesaplamak için butona tıklayın.'
                      : 'Run the full 6-component 3D Yee grid (44×38×18, PEC ground + dielectric substrate + top copper + lumped port) to inspect volumetric XY/XZ/YZ slices and 3D S₁₁.'}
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
                      className="w-full h-36 object-contain"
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
