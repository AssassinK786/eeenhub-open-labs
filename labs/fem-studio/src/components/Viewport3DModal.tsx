import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Cpu, Pause, Play, RotateCw, X } from 'lucide-react';
import { FIELD_META, getScalarArray } from '../engine/femSolvers';
import { WebGL3DFemRenderer } from '../engine/webgl3d';
import {
  ColormapId,
  FemMesh,
  FemScene,
  FemSolution,
  FieldDisplayKey,
  Language,
} from '../types/fem';

interface Viewport3DModalProps {
  isOpen: boolean;
  onClose: () => void;
  scene: FemScene;
  mesh: FemMesh;
  solution: FemSolution;
  activeField: FieldDisplayKey;
  activeModeIdx: number;
  colormap: ColormapId;
  lang: Language;
  isLight: boolean;
}

export const Viewport3DModal: React.FC<Viewport3DModalProps> = ({
  isOpen,
  onClose,
  scene,
  mesh,
  solution,
  activeField,
  activeModeIdx,
  colormap,
  lang,
  isLight,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGL3DFemRenderer | null>(null);
  const [gpuLabel, setGpuLabel] = useState('WebGL 3D GPU');

  const [yaw, setYaw] = useState(-0.62);
  const [pitch, setPitch] = useState(0.58);
  const [zoom, setZoom] = useState(1.0);
  const [showWire, setShowWire] = useState(true);
  const [autoSpin, setAutoSpin] = useState(false);
  const [heightScale, setHeightScale] = useState(0.44);
  const [animateVib, setAnimateVib] = useState(true);

  const dragRef = useRef<{ x: number; y: number; yaw0: number; pitch0: number } | null>(null);
  const phaseRef = useRef(0);

  const isSolidMode = solution.physics === 'structural' || solution.physics === 'modal';

  const { scalarArr, minVal, maxVal } = useMemo(() => {
    const arr = getScalarArray(solution, activeField, activeModeIdx);
    if (!arr || arr.length === 0) return { scalarArr: null, minVal: 0, maxVal: 1 };
    let mn = Infinity;
    let mx = -Infinity;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] < mn) mn = arr[i];
      if (arr[i] > mx) mx = arr[i];
    }
    if (Math.abs(mx - mn) < 1e-18) mx = mn + 1;
    return { scalarArr: arr, minVal: mn, maxVal: mx };
  }, [solution, activeField, activeModeIdx]);

  // Initialize WebGL 3D GPU renderer whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r = WebGL3DFemRenderer.create(canvas);
    rendererRef.current = r;
    if (r) setGpuLabel(r.rendererLabel);
    else setGpuLabel('WebGL unavailable');
    return () => {
      r?.dispose();
      rendererRef.current = null;
    };
  }, [isOpen]);

  // Upload 3D mesh buffers & colormap to GPU VRAM when geometry / field / heightScale changes
  useEffect(() => {
    const r = rendererRef.current;
    if (!isOpen || !r || !scalarArr) return;
    r.setColormap(colormap, isLight);
    r.uploadScene({
      scene,
      mesh,
      solution,
      scalarArr,
      minVal,
      maxVal,
      activeModeIdx,
      heightScale,
    });
  }, [isOpen, scene, mesh, solution, scalarArr, minVal, maxVal, activeModeIdx, heightScale, colormap, isLight]);

  // Render 3D scene (static or locked 60 FPS GPU animation loop)
  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (autoSpin) setYaw((y) => y + dt * 0.48);
      if (solution.physics === 'modal' && animateVib) {
        phaseRef.current += dt * 4.2;
      }

      const r = rendererRef.current;
      const canvas = canvasRef.current;
      if (r && canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const isModal = solution.physics === 'modal';
        const deformPhase = isModal ? (animateVib ? Math.sin(phaseRef.current) : 1.0) : 1.0;

        r.render({
          widthCss: canvas.clientWidth || 760,
          heightCss: canvas.clientHeight || 480,
          dpr,
          yaw,
          pitch,
          zoom,
          deformPhase,
          showWire,
          isLight,
        });
      }

      if (autoSpin || (solution.physics === 'modal' && animateVib)) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, yaw, pitch, zoom, showWire, autoSpin, animateVib, solution.physics, isLight, heightScale, colormap, mesh, scalarArr]);

  if (!isOpen) return null;
  const meta = FIELD_META[activeField];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[920px] rounded-xl border shadow-2xl overflow-hidden flex flex-col ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <Box className="w-4.5 h-4.5 text-sky-400" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold">
                  {isSolidMode
                    ? lang === 'tr'
                      ? '3B WebGL Deforme Katı & Modal Titreşim'
                      : '3D WebGL Extruded Deformed Solid & Modal Viewer'
                    : lang === 'tr'
                      ? '3B WebGL Skaler Alan Yüzey Haritası'
                      : '3D WebGL Scalar Field Height-Surface Viewer'}
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 font-mono text-[10px] font-bold flex items-center gap-1">
                  <Cpu className="w-2.5 h-2.5" />
                  {gpuLabel}
                </span>
              </div>
              <p className="text-[11px] opacity-70 font-mono">
                {lang === 'tr' ? meta.nameTr : meta.nameEn} ({meta.unit}) · Hardware Z-Buffer + Blinn-Phong · Drag to Orbit · Scroll to Zoom
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative h-[480px] w-full">
          <canvas
            ref={canvasRef}
            className="w-full h-full block cursor-grab active:cursor-grabbing"
            onMouseDown={(e) => {
              dragRef.current = { x: e.clientX, y: e.clientY, yaw0: yaw, pitch0: pitch };
            }}
            onMouseMove={(e) => {
              if (!dragRef.current) return;
              const dx = e.clientX - dragRef.current.x;
              const dy = e.clientY - dragRef.current.y;
              setYaw(dragRef.current.yaw0 - dx * 0.01);
              setPitch(Math.max(-1.4, Math.min(1.4, dragRef.current.pitch0 + dy * 0.01)));
            }}
            onMouseUp={() => {
              dragRef.current = null;
            }}
            onMouseLeave={() => {
              dragRef.current = null;
            }}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => Math.max(0.45, Math.min(3.2, z * (e.deltaY < 0 ? 1.1 : 0.91))));
            }}
          />
        </div>

        <div
          className={`px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-3 text-xs ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex items-center gap-2 font-mono text-[11px]">
              <span className="opacity-75">
                {isSolidMode ? (lang === 'tr' ? 'Genlik' : 'Scale') : lang === 'tr' ? 'Yükseklik' : 'Z-Relief'}
              </span>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={heightScale}
                onChange={(e) => setHeightScale(parseFloat(e.target.value))}
                className="w-24 accent-sky-500"
              />
            </label>

            <button
              type="button"
              onClick={() => setShowWire((w) => !w)}
              className={`px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                showWire
                  ? 'bg-sky-600/20 border-sky-500 text-sky-400'
                  : 'border-slate-600/50 opacity-75'
              }`}
            >
              {lang === 'tr' ? 'Üçgen Ağı' : 'Mesh Edges'}
            </button>

            <button
              type="button"
              onClick={() => setAutoSpin((s) => !s)}
              className={`px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                autoSpin
                  ? 'bg-sky-600/20 border-sky-500 text-sky-400'
                  : 'border-slate-600/50 opacity-75'
              }`}
            >
              <RotateCw className="w-3 h-3" />
              {lang === 'tr' ? 'Döndür' : 'Auto-Orbit'}
            </button>

            {solution.physics === 'modal' && (
              <button
                type="button"
                onClick={() => setAnimateVib((v) => !v)}
                className={`px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                  animateVib
                    ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400'
                    : 'border-slate-600/50 opacity-75'
                }`}
              >
                {animateVib ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {lang === 'tr' ? 'Mod Titreşimi' : 'Vibrate Mode'}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setYaw(-0.62);
              setPitch(0.58);
              setZoom(1.0);
            }}
            className="px-2.5 py-1 rounded border border-slate-500/40 text-[11px] font-mono hover:bg-slate-500/15 cursor-pointer"
          >
            {lang === 'tr' ? 'Kamerayı Sıfırla' : 'Reset Camera'}
          </button>
        </div>
      </div>
    </div>
  );
};
