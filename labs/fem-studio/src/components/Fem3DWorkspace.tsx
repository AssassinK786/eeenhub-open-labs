import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Cpu,
  Download,
  FileUp,
  Grid3X3,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scissors,
  Sliders,
  Upload,
} from 'lucide-react';
import { MATERIAL_LIST } from '../data/materials';
import { clone3DScene, FEM_3D_PRESETS } from '../data/presets3d';
import { colormapGradientCss } from '../engine/colormaps';
import { downloadTextFile } from '../engine/exporters';
import {
  buildVtk3DExport,
  FIELD_3D_META,
  generate3DMesh,
  getScalar3DArray,
  solveFem3D,
} from '../engine/fem3dSolver';
import { buildSampleMicromirrorStl, parseStlOrObj } from '../engine/stlImporter';
import { ClipAxis3D, WebGL3DSolidRenderer } from '../engine/webgl3dSolid';
import { femWorkerClient, SolveProgressState } from '../engine/workerClient';
import { ColormapId, Language, LengthUnit, MaterialId } from '../types/fem';
import {
  FaceSelector3D,
  Fem3DMesh,
  Fem3DPreset,
  Fem3DScene,
  Fem3DSolution,
  Field3DKey,
  Physics3DMode,
} from '../types/fem3d';

interface Fem3DWorkspaceProps {
  lang: Language;
  isLight: boolean;
  onStatusChange?: (status: {
    active: boolean;
    pct: number;
    stage: string;
    gpuLabel: string;
    summary: string;
  }) => void;
}

const ACCENT_CLASSES: Record<string, string> = {
  sky: 'text-sky-400',
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
  rose: 'text-rose-400',
  violet: 'text-violet-400',
};

function formatTick3D(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '0';
  const a = Math.abs(val);
  if (a >= 1e5 || a < 1e-2) return val.toExponential(2);
  if (a >= 100) return val.toFixed(1);
  return val.toFixed(2);
}

export const Fem3DWorkspace: React.FC<Fem3DWorkspaceProps> = ({
  lang,
  isLight,
  onStatusChange,
}) => {
  const defaultPreset = FEM_3D_PRESETS[0]; // 3D MEMS Torsional Scanning Micromirror!
  const [activePresetId, setActivePresetId] = useState<string>(defaultPreset.id);
  const [scene, setScene] = useState<Fem3DScene>(() => clone3DScene(defaultPreset.scene));
  const [resolution, setResolution] = useState<'coarse' | 'medium' | 'fine'>(
    defaultPreset.defaultResolution
  );
  const [activeField, setActiveField] = useState<Field3DKey>(defaultPreset.defaultField);
  const [activeModeIdx, setActiveModeIdx] = useState(0);
  const [colormap, setColormap] = useState<ColormapId>(defaultPreset.defaultColormap);
  const [solveTick, setSolveTick] = useState(0);

  // Instant initial 3D MEMS Micromirror render, then Web Worker for all updates!
  const initial3D = useMemo(() => {
    const m = generate3DMesh(defaultPreset.scene, defaultPreset.defaultResolution);
    const s = solveFem3D(defaultPreset.scene, m);
    return { mesh: m, solution: s };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mesh, setMesh] = useState<Fem3DMesh>(initial3D.mesh);
  const [solution, setSolution] = useState<Fem3DSolution>(initial3D.solution);
  const [progress, setProgress] = useState<SolveProgressState>({
    active: false,
    pct: 100,
    stageEn: 'Ready',
    stageTr: 'Hazır',
  });
  const [importError, setImportError] = useState<string | null>(null);

  // 3D WebGL Camera & Display controls
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGL3DSolidRenderer | null>(null);
  const [gpuLabel, setGpuLabel] = useState('WebGL2 3D GPU');
  const [yaw, setYaw] = useState(-0.62);
  const [pitch, setPitch] = useState(0.56);
  const [zoom, setZoom] = useState(1.05);
  const [showWire, setShowWire] = useState(true);
  const [showGhost, setShowGhost] = useState(true);
  const [showDeformed, setShowDeformed] = useState(true);
  const [deformScale, setDeformScale] = useState(1.0);
  const [animateModal, setAnimateModal] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [clipAxis, setClipAxis] = useState<ClipAxis3D>('none');
  const [clipFrac, setClipFrac] = useState(1.0);

  const dragRef = useRef<{ x: number; y: number; yaw0: number; pitch0: number } | null>(null);
  const phaseRef = useRef(0);
  const latestJobRef = useRef(0);
  const firstMountRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activePreset: Fem3DPreset | null =
    FEM_3D_PRESETS.find((p) => p.id === activePresetId) ?? null;

  // Report status up to parent App footer bar
  useEffect(() => {
    onStatusChange?.({
      active: progress.active,
      pct: progress.pct,
      stage: lang === 'tr' ? progress.stageTr : progress.stageEn,
      gpuLabel,
      summary: `3D H8-IM · ${mesh.numHexes} hexes · ${solution.dofs} DOFs · ${(mesh.meshTimeMs + solution.solveTimeMs).toFixed(0)} ms`,
    });
  }, [progress, gpuLabel, mesh, solution, lang, onStatusChange]);

  // Initialize WebGL2 3D Solid Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r = WebGL3DSolidRenderer.create(canvas);
    rendererRef.current = r;
    if (r) setGpuLabel(r.rendererLabel);
    else setGpuLabel('WebGL unavailable');
    return () => {
      r?.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Load 3D Preset
  const load3DPreset = useCallback((id: string) => {
    const p = FEM_3D_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setActivePresetId(p.id);
    setScene(clone3DScene(p.scene));
    setResolution(p.defaultResolution);
    setActiveField(p.defaultField);
    setActiveModeIdx(0);
    setColormap(p.defaultColormap);
    setClipAxis('none');
    setClipFrac(1.0);
    setDeformScale(1.0);
    setShowDeformed(p.scene.physics !== 'thermal3d');
    setAnimateModal(true);
    setImportError(null);
  }, []);

  // Async Web Worker 3D Solve whenever scene/resolution/solveTick changes
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }

    setProgress({
      active: true,
      pct: 5,
      stageEn: 'Starting 3D H8-IM solver in Web Worker...',
      stageTr: 'Web Worker içinde 3B H8-IM çözücü başlatılıyor...',
    });

    const { jobId, promise } = femWorkerClient.runSolve3D(scene, resolution, (p) => {
      if (latestJobRef.current === jobId) setProgress(p);
    });
    latestJobRef.current = jobId;

    promise
      .then((res) => {
        if (latestJobRef.current !== jobId) return;
        setMesh(res.mesh);
        setSolution(res.solution);
        setProgress({ active: false, pct: 100, stageEn: 'Ready', stageTr: 'Hazır' });
      })
      .catch(() => {
        if (latestJobRef.current !== jobId) return;
        const m = generate3DMesh(scene, resolution);
        const s = solveFem3D(scene, m);
        setMesh(m);
        setSolution(s);
        setProgress({ active: false, pct: 100, stageEn: 'Ready', stageTr: 'Hazır' });
      });
  }, [scene, resolution, solveTick]);

  // Keep activeField aligned with active 3D physics
  const availableFields: Field3DKey[] = useMemo(() => {
    if (scene.physics === 'modal3d') return ['mode_disp_3d'];
    if (scene.physics === 'thermal3d') return ['temperature_3d'];
    return ['von_mises_3d', 'disp_mag_3d', 'disp_z_3d'];
  }, [scene.physics]);

  useEffect(() => {
    if (!availableFields.includes(activeField)) {
      setActiveField(availableFields[0]);
    }
  }, [availableFields, activeField]);

  const { scalarArr, minVal, maxVal } = useMemo(() => {
    const arr = getScalar3DArray(solution, activeField, activeModeIdx);
    if (!arr || arr.length === 0) return { scalarArr: null, minVal: 0, maxVal: 1 };
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < arr.length; i++) {
      if (!Number.isFinite(arr[i])) continue;
      if (arr[i] < mn) mn = arr[i];
      if (arr[i] > mx) mx = arr[i];
    }
    if (!Number.isFinite(mn) || !Number.isFinite(mx)) return { scalarArr: arr, minVal: 0, maxVal: 1 };
    if (Math.abs(mx - mn) < 1e-18) mx = mn + 1;
    return { scalarArr: arr, minVal: mn, maxVal: mx };
  }, [solution, activeField, activeModeIdx]);

  // Upload 3D solid buffers to GPU VRAM whenever mesh, solution, field, mode, or clip changes
  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !scalarArr) return;
    r.setColormap(colormap, isLight);
    r.uploadMesh({
      mesh,
      solution,
      scalarArr,
      minVal,
      maxVal,
      activeModeIdx,
      clipAxis,
      clipFrac,
    });
  }, [mesh, solution, scalarArr, minVal, maxVal, activeModeIdx, colormap, isLight, clipAxis, clipFrac]);

  // WebGL2 Render / 60 FPS GPU Animation Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (autoOrbit) setYaw((y) => y + dt * 0.45);
      const isModal = solution.physics === 'modal3d';
      if (isModal && animateModal && showDeformed) {
        phaseRef.current += dt * 4.2;
      }

      const r = rendererRef.current;
      const canvas = canvasRef.current;
      if (r && canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const effDeform =
          !showDeformed || solution.physics === 'thermal3d'
            ? 0
            : isModal
              ? (animateModal ? Math.sin(phaseRef.current) : 1.0) * deformScale
              : deformScale;

        r.render({
          widthCss: canvas.clientWidth || 760,
          heightCss: canvas.clientHeight || 540,
          dpr,
          yaw,
          pitch,
          zoom,
          deformFactor: effDeform,
          showWire,
          showGhost,
          isLight,
        });
      }

      if (autoOrbit || (isModal && animateModal && showDeformed)) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [
    yaw,
    pitch,
    zoom,
    showWire,
    showGhost,
    showDeformed,
    deformScale,
    animateModal,
    autoOrbit,
    solution,
    isLight,
    mesh,
    scalarArr,
    clipAxis,
    clipFrac,
  ]);

  // Handle .STL / .OBJ file import
  const loadImportedBuffer = (filename: string, buffer: ArrayBuffer) => {
    try {
      setImportError(null);
      const imported = parseStlOrObj(filename, buffer);
      const [sx, sy, sz] = imported.bboxMax;
      // Heuristic unit: typical MEMS STL coords > 100 with thin Z -> μm; otherwise mm
      const guessedUnit: LengthUnit = sz < Math.max(sx, sy) * 0.06 && Math.max(sx, sy) > 100 ? 'um' : 'mm';
      const newScene: Fem3DScene = {
        width: sx,
        height: sy,
        depth: sz,
        unit: guessedUnit,
        physics: 'structural3d',
        defaultMaterial: guessedUnit === 'um' ? 'silicon' : 'aluminum',
        ambientConvectionH: 45,
        ambientTempC: 25,
        boxes: [],
        importedMesh: imported,
        bcs: [
          {
            id: 'imp-clamp',
            label: 'Clamped Face (X-Min)',
            kind: 'fixed_xyz',
            selector: 'x_min',
          },
          {
            id: 'imp-load',
            label: 'Applied Load (X-Max)',
            kind: 'force',
            selector: 'x_max',
            fz: guessedUnit === 'um' ? -50e-6 : -250,
          },
        ],
      };
      setActivePresetId('__imported__');
      setScene(newScene);
      setResolution('medium');
      setActiveField('von_mises_3d');
      setActiveModeIdx(0);
      setClipAxis('none');
      setClipFrac(1.0);
      setShowDeformed(true);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse 3D file');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.arrayBuffer().then((buf) => loadImportedBuffer(file.name, buf));
    e.target.value = '';
  };

  const handleLoadSampleStl = () => {
    const stl = buildSampleMicromirrorStl();
    const buf = new TextEncoder().encode(stl).buffer;
    loadImportedBuffer('sample_mems_micromirror.stl', buf);
  };

  // Helpers for imported STL / custom 3D BCs
  const clampBc = scene.bcs.find((b) => b.kind === 'fixed_xyz');
  const forceBc = scene.bcs.find((b) => b.kind === 'force');

  const updateClampSelector = (sel: FaceSelector3D) => {
    setScene((prev) => ({
      ...prev,
      bcs: prev.bcs.some((b) => b.kind === 'fixed_xyz')
        ? prev.bcs.map((b) => (b.kind === 'fixed_xyz' ? { ...b, selector: sel } : b))
        : [...prev.bcs, { id: 'clamp-1', label: 'Clamp', kind: 'fixed_xyz', selector: sel }],
    }));
  };

  const updateForceMagnitude = (fz: number) => {
    setScene((prev) => ({
      ...prev,
      bcs: prev.bcs.some((b) => b.kind === 'force')
        ? prev.bcs.map((b) => (b.kind === 'force' ? { ...b, fz } : b))
        : [...prev.bcs, { id: 'force-1', label: 'Load', kind: 'force', selector: 'x_max', fz }],
    }));
  };

  const switch3DPhysics = (phys: Physics3DMode) => {
    setScene((prev) => {
      const next: Fem3DScene = { ...prev, physics: phys };
      if (phys === 'thermal3d') {
        if (next.ambientConvectionH <= 0) next.ambientConvectionH = 55;
        if (!next.bcs.some((b) => b.kind === 'fixed_temp' || b.kind === 'heat_flux') && next.boxes.every((b) => !b.heatPowerW)) {
          next.bcs = [
            ...next.bcs.filter((b) => b.kind !== 'fixed_temp'),
            { id: 'th-hot', label: 'Hot Base (85°C)', kind: 'fixed_temp', selector: 'x_min', tempC: 85 },
          ];
        }
      }
      return next;
    });
    setShowDeformed(phys !== 'thermal3d');
  };

  const fieldMeta = FIELD_3D_META[activeField];
  const displayUnit =
    activeField === 'disp_mag_3d' || activeField === 'disp_z_3d' ? scene.unit : fieldMeta.unit;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* ====================================================================
          LEFT 3D SETUP & STL/OBJ IMPORTER PANEL
          ==================================================================== */}
      <aside
        className={`w-[276px] flex-shrink-0 border-r overflow-y-auto p-3 space-y-3.5 text-xs ${
          isLight ? 'bg-white border-slate-300' : 'bg-slate-900/95 border-slate-800'
        }`}
      >
        {/* 3D Preset Selector */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
            <Box className="w-3.5 h-3.5" />
            {lang === 'tr' ? '3B MEMS & Mühendislik Deneyleri' : '3D MEMS & Solid Labs'}
          </div>
          <select
            aria-label="Select 3D Lab Preset"
            value={activePresetId}
            onChange={(e) => {
              if (e.target.value !== '__imported__') load3DPreset(e.target.value);
            }}
            className={`w-full px-2 py-1.5 rounded-md border text-xs font-semibold cursor-pointer outline-none ${
              isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
            }`}
          >
            {scene.importedMesh && (
              <option value="__imported__">📦 Imported: {scene.importedMesh.name}</option>
            )}
            {FEM_3D_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {lang === 'tr' ? p.titleTr : p.titleEn}
              </option>
            ))}
          </select>

          {activePreset && (
            <p className="text-[11px] opacity-75 leading-relaxed">
              {lang === 'tr' ? activePreset.descriptionTr : activePreset.descriptionEn}
            </p>
          )}
        </div>

        {/* 3D STL / OBJ CAD Importer Card */}
        <div
          className={`p-2.5 rounded-lg border border-dashed space-y-2 ${
            isLight
              ? 'bg-sky-50/60 border-sky-300'
              : 'bg-sky-950/20 border-sky-500/45'
          }`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) file.arrayBuffer().then((buf) => loadImportedBuffer(file.name, buf));
          }}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-[11px] text-sky-400 flex items-center gap-1.5">
              <FileUp className="w-3.5 h-3.5" />
              {lang === 'tr' ? '3B CAD İçe Aktar (.STL / .OBJ)' : 'Import 3D CAD (.STL / .OBJ)'}
            </span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".stl,.obj"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-1.5 px-2.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <Upload className="w-3.5 h-3.5" />
            {lang === 'tr' ? '.STL veya .OBJ Dosyası Seç / Sürükle' : 'Upload or Drop .STL / .OBJ File'}
          </button>
          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
            <button
              type="button"
              onClick={handleLoadSampleStl}
              className={`py-1 px-1.5 rounded border cursor-pointer transition ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {lang === 'tr' ? 'Örnek STL Dene' : 'Test Sample STL'}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile('eeenhub-mems-micromirror.stl', buildSampleMicromirrorStl())
              }
              className={`py-1 px-1.5 rounded border cursor-pointer transition ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {lang === 'tr' ? 'Örnek STL İndir' : 'Download STL'}
            </button>
          </div>
          {importError && <div className="text-[10.5px] text-rose-400 font-semibold">{importError}</div>}
          {scene.importedMesh && (
            <div className="text-[10px] font-mono text-emerald-400">
              ✓ {scene.importedMesh.name} ({scene.importedMesh.numTris} tris ·{' '}
              {scene.width.toFixed(1)}×{scene.height.toFixed(1)}×{scene.depth.toFixed(1)} {scene.unit})
            </div>
          )}
        </div>

        {/* 3D Physics Mode & Resolution */}
        <div className="space-y-2">
          <div className="text-[10.5px] font-bold uppercase tracking-wider opacity-70 flex items-center gap-1">
            <Sliders className="w-3 h-3" />
            {lang === 'tr' ? '3B Fizik & Ağ Çözünürlüğü' : '3D Physics & Resolution'}
          </div>
          <div className="grid grid-cols-3 gap-1 font-mono text-[10.5px]">
            {(
              [
                { id: 'structural3d', label: lang === 'tr' ? 'Yapısal' : 'Struct' },
                { id: 'modal3d', label: 'Modal' },
                { id: 'thermal3d', label: lang === 'tr' ? 'Termal' : 'Thermal' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => switch3DPhysics(m.id)}
                className={`py-1 rounded border font-bold cursor-pointer transition ${
                  scene.physics === m.id
                    ? 'bg-sky-600 border-sky-500 text-white'
                    : isLight
                      ? 'bg-slate-50 border-slate-200 text-slate-700'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1 font-mono text-[10.5px]">
            {(['coarse', 'medium', 'fine'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setResolution(r)}
                className={`py-1 rounded border capitalize font-semibold cursor-pointer ${
                  resolution === r
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : isLight
                      ? 'bg-slate-50 border-slate-200 text-slate-700'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* Material, Units & Quick 3D BCs (Especially handy for Imported STL/OBJ!) */}
        <div
          className={`p-2.5 rounded-lg border space-y-2 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
          }`}
        >
          <div className="grid grid-cols-2 gap-1.5">
            <label className="block space-y-0.5">
              <span className="text-[10px] opacity-65">{lang === 'tr' ? 'Malzeme' : 'Material'}</span>
              <select
                value={scene.defaultMaterial}
                onChange={(e) => {
                  const mat = e.target.value as MaterialId;
                  setScene((prev) => ({
                    ...prev,
                    defaultMaterial: mat,
                    boxes: prev.boxes.map((b) =>
                      prev.boxes.length <= 5 && b.role === 'solid' && prev.physics !== 'thermal3d'
                        ? { ...b, material: mat }
                        : b
                    ),
                  }));
                }}
                className={`w-full px-1.5 py-1 rounded border text-[11px] ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                }`}
              >
                {MATERIAL_LIST.map((m) => (
                  <option key={m.id} value={m.id}>
                    {lang === 'tr' ? m.nameTr : m.nameEn}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-0.5">
              <span className="text-[10px] opacity-65">{lang === 'tr' ? 'Birim' : 'Length Unit'}</span>
              <select
                value={scene.unit}
                onChange={(e) => setScene((prev) => ({ ...prev, unit: e.target.value as LengthUnit }))}
                className={`w-full px-1.5 py-1 rounded border text-[11px] font-mono ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                }`}
              >
                <option value="um">μm (MEMS)</option>
                <option value="mm">mm</option>
                <option value="cm">cm</option>
                <option value="m">m</option>
              </select>
            </label>
          </div>

          {scene.physics !== 'thermal3d' && (
            <label className="block space-y-0.5">
              <span className="text-[10px] opacity-65">{lang === 'tr' ? 'Ankastre Yüzey (Clamp)' : 'Fixed Anchor Face'}</span>
              <select
                value={clampBc?.selector ?? 'x_min'}
                onChange={(e) => updateClampSelector(e.target.value as FaceSelector3D)}
                className={`w-full px-2 py-1 rounded border text-[11px] font-mono ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                }`}
              >
                <option value="x_min">X-Min (Left Anchor)</option>
                <option value="x_both">X-Min & X-Max (Both Ends)</option>
                <option value="x_max">X-Max (Right Anchor)</option>
                <option value="z_min">Z-Min (Bottom Base)</option>
                <option value="y_both">Y-Min & Y-Max</option>
              </select>
            </label>
          )}

          {scene.physics === 'structural3d' && scene.importedMesh && (
            <label className="block space-y-0.5 font-mono text-[10.5px]">
              <span className="opacity-70">Load Fz ({scene.unit === 'um' ? 'μN' : 'N'})</span>
              <input
                type="number"
                step={scene.unit === 'um' ? 10 : 50}
                value={
                  scene.unit === 'um'
                    ? Number(((forceBc?.fz ?? -50e-6) * 1e6).toFixed(1))
                    : Number((forceBc?.fz ?? -250).toFixed(1))
                }
                onChange={(e) => {
                  const v = parseFloat(e.target.value) || 0;
                  updateForceMagnitude(scene.unit === 'um' ? v * 1e-6 : v);
                }}
                className={`w-full px-2 py-1 rounded border text-xs ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                }`}
              />
            </label>
          )}

          {scene.physics === 'thermal3d' && (
            <label className="block space-y-1">
              <div className="flex justify-between font-mono text-[10.5px]">
                <span>Convection h (W/m²K)</span>
                <span className="text-sky-400 font-bold">{scene.ambientConvectionH}</span>
              </div>
              <input
                type="range"
                min={5}
                max={200}
                step={5}
                value={scene.ambientConvectionH}
                onChange={(e) =>
                  setScene((prev) => ({ ...prev, ambientConvectionH: Number(e.target.value) }))
                }
                className="w-full accent-sky-500"
              />
            </label>
          )}
        </div>

        {/* 3D Interactive Section Clip Plane */}
        <div
          className={`p-2.5 rounded-lg border space-y-2 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-amber-400">
            <span className="flex items-center gap-1">
              <Scissors className="w-3 h-3" />
              {lang === 'tr' ? '3B Kesit Düzlemi' : '3D Section Clip Plane'}
            </span>
            {clipAxis !== 'none' && <span className="font-mono">{Math.round(clipFrac * 100)}%</span>}
          </div>
          <div className="grid grid-cols-4 gap-1 font-mono text-[10.5px]">
            {(['none', 'x', 'y', 'z'] as ClipAxis3D[]).map((ax) => (
              <button
                key={ax}
                type="button"
                onClick={() => {
                  setClipAxis(ax);
                  if (ax !== 'none' && clipFrac > 0.92) setClipFrac(0.6);
                  if (ax === 'none') setClipFrac(1.0);
                }}
                className={`py-1 rounded border font-bold uppercase cursor-pointer ${
                  clipAxis === ax
                    ? 'bg-amber-600 border-amber-500 text-white'
                    : isLight
                      ? 'bg-white border-slate-200 text-slate-700'
                      : 'bg-slate-900 border-slate-800 text-slate-300'
                }`}
              >
                {ax === 'none' ? 'Off' : ax}
              </button>
            ))}
          </div>
          {clipAxis !== 'none' && (
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.02}
              value={clipFrac}
              onChange={(e) => setClipFrac(parseFloat(e.target.value))}
              className="w-full accent-amber-500"
            />
          )}
        </div>

        {/* Deformation Scale */}
        {scene.physics !== 'thermal3d' && (
          <label className="block space-y-1">
            <div className="flex justify-between font-mono text-[10.5px]">
              <span className="opacity-70">{lang === 'tr' ? '3B Deformasyon Ölçeği' : '3D Deform Scale'}</span>
              <span className="font-bold text-sky-400">{deformScale.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={2.6}
              step={0.1}
              value={deformScale}
              onChange={(e) => setDeformScale(parseFloat(e.target.value))}
              className="w-full accent-sky-500"
            />
          </label>
        )}

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSolveTick((t) => t + 1)}
            className="flex-1 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${progress.active ? 'animate-spin' : ''}`} />
            {lang === 'tr' ? 'Çöz' : 'Re-Solve'}
          </button>
          {activePreset && (
            <button
              type="button"
              onClick={() => load3DPreset(activePreset.id)}
              className={`px-2.5 py-1.5 rounded border text-xs cursor-pointer ${
                isLight ? 'border-slate-300 hover:bg-slate-100' : 'border-slate-700 hover:bg-slate-800'
              }`}
              title="Reset"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </aside>

      {/* ====================================================================
          CENTER FULL-VIEWPORT WEBGL2 3D CANVAS
          ==================================================================== */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* 3D Visualization Toolbar */}
        <div
          className={`min-h-9 px-2.5 py-1 border-b flex flex-wrap items-center justify-between gap-2 flex-shrink-0 ${
            isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900/75 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <select
              aria-label="3D Field Display"
              value={activeField}
              onChange={(e) => setActiveField(e.target.value as Field3DKey)}
              className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold outline-none cursor-pointer ${
                isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-200'
              }`}
            >
              {availableFields.map((fk) => (
                <option key={fk} value={fk}>
                  {lang === 'tr' ? FIELD_3D_META[fk].nameTr : FIELD_3D_META[fk].nameEn}
                </option>
              ))}
            </select>

            <select
              aria-label="3D Colormap"
              value={colormap}
              onChange={(e) => setColormap(e.target.value as ColormapId)}
              className={`px-1.5 py-0.5 rounded border text-[11px] font-mono outline-none cursor-pointer ${
                isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-200'
              }`}
            >
              <option value="turbo">Turbo</option>
              <option value="viridis">Viridis</option>
              <option value="inferno">Inferno</option>
              <option value="plasma">Plasma</option>
              <option value="rdbu">RdBu</option>
            </select>

            {/* Quick Camera Views */}
            <div className="hidden sm:inline-flex rounded border border-slate-600/40 overflow-hidden text-[10px] font-mono">
              {[
                { lbl: 'Iso', y: -0.62, p: 0.56 },
                { lbl: 'Top', y: 0, p: 1.44 },
                { lbl: 'Front', y: 0, p: 0.08 },
                { lbl: 'Side', y: Math.PI / 2, p: 0.08 },
              ].map((v) => (
                <button
                  key={v.lbl}
                  type="button"
                  onClick={() => {
                    setYaw(v.y);
                    setPitch(v.p);
                    setZoom(1.05);
                  }}
                  className={`px-1.5 py-0.5 cursor-pointer hover:bg-sky-600/25 ${
                    isLight ? 'bg-white text-slate-700' : 'bg-slate-950 text-slate-300'
                  }`}
                >
                  {v.lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 text-[10.5px] font-mono">
            {[
              { label: lang === 'tr' ? 'Ağ' : 'Mesh', active: showWire, toggle: () => setShowWire((v) => !v) },
              ...(scene.physics !== 'thermal3d'
                ? [
                    { label: 'Ghost', active: showGhost, toggle: () => setShowGhost((v) => !v) },
                    { label: lang === 'tr' ? 'Deforme' : 'Deform', active: showDeformed, toggle: () => setShowDeformed((v) => !v) },
                  ]
                : []),
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.toggle}
                className={`px-2 py-0.5 rounded border font-semibold cursor-pointer ${
                  chip.active
                    ? 'bg-sky-600/20 border-sky-500 text-sky-400'
                    : isLight
                      ? 'bg-white border-slate-300 text-slate-500'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                {chip.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setAutoOrbit((v) => !v)}
              className={`px-2 py-0.5 rounded border font-semibold flex items-center gap-1 cursor-pointer ${
                autoOrbit
                  ? 'bg-sky-600/20 border-sky-500 text-sky-400'
                  : 'border-slate-700 text-slate-400'
              }`}
            >
              <RotateCw className="w-3 h-3" />
              Orbit
            </button>

            {scene.physics === 'modal3d' && (
              <button
                type="button"
                onClick={() => setAnimateModal((v) => !v)}
                className={`px-2 py-0.5 rounded border font-semibold flex items-center gap-1 cursor-pointer ${
                  animateModal
                    ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400'
                    : 'border-slate-700 text-slate-400'
                }`}
              >
                {animateModal ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {animateModal ? 'Live' : 'Paused'}
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `fem3d-${activePresetId}.vtk`,
                  buildVtk3DExport(activePreset?.titleEn ?? scene.importedMesh?.name ?? '3D Solid', mesh, solution, activeModeIdx)
                )
              }
              className="px-2 py-0.5 rounded border border-emerald-500/50 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-400 font-bold flex items-center gap-1 cursor-pointer"
              title="Export 3D ParaView Hexahedral VTK"
            >
              <Download className="w-3 h-3" />
              .VTK
            </button>
          </div>
        </div>

        {/* Interactive 3D WebGL2 Canvas Surface */}
        <div className="flex-1 min-h-0 relative">
          <canvas
            ref={canvasRef}
            className={`w-full h-full block cursor-grab active:cursor-grabbing transition-opacity duration-150 ${
              progress.active ? 'opacity-65' : 'opacity-100'
            }`}
            onMouseDown={(e) => {
              dragRef.current = { x: e.clientX, y: e.clientY, yaw0: yaw, pitch0: pitch };
            }}
            onMouseMove={(e) => {
              if (!dragRef.current) return;
              const dx = e.clientX - dragRef.current.x;
              const dy = e.clientY - dragRef.current.y;
              setYaw(dragRef.current.yaw0 - dx * 0.01);
              setPitch(Math.max(-1.44, Math.min(1.44, dragRef.current.pitch0 + dy * 0.01)));
            }}
            onMouseUp={() => {
              dragRef.current = null;
            }}
            onMouseLeave={() => {
              dragRef.current = null;
            }}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => Math.max(0.4, Math.min(4.0, z * (e.deltaY < 0 ? 1.1 : 0.91))));
            }}
          />

          {/* Live Web Worker Progress Overlay */}
          {progress.active && (
            <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
              <div
                className={`w-[330px] max-w-[90%] rounded-xl border p-3.5 shadow-2xl backdrop-blur-md space-y-2 ${
                  isLight
                    ? 'bg-white/95 border-slate-300 text-slate-900'
                    : 'bg-slate-950/92 border-sky-500/50 text-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Loader2 className="w-4 h-4 text-sky-400 animate-spin flex-shrink-0" />
                    <span>{lang === 'tr' ? '3B Sonlu Elemanlar Çözülüyor...' : 'Solving 3D Volumetric FEM...'}</span>
                  </div>
                  <span className="font-mono font-black text-xs text-sky-400">
                    {Math.round(progress.pct)}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-700/40 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-150"
                    style={{ width: `${Math.max(6, Math.min(100, progress.pct))}%` }}
                  />
                </div>
                <div className="text-[10.5px] font-mono opacity-75 truncate">
                  {lang === 'tr' ? progress.stageTr : progress.stageEn}
                </div>
              </div>
            </div>
          )}

          {/* Top-Left 3D Info Pill */}
          <div className="absolute top-2.5 left-3 pointer-events-none flex items-center gap-2 z-20">
            <div
              className={`px-2.5 py-1 rounded-md border backdrop-blur-md text-[11px] font-mono flex items-center gap-2 ${
                isLight
                  ? 'bg-white/90 border-slate-300 text-slate-800'
                  : 'bg-slate-950/80 border-slate-700/80 text-slate-200'
              }`}
            >
              <span className="font-bold text-sky-400">
                {lang === 'tr' ? fieldMeta.nameTr : fieldMeta.nameEn}
              </span>
              <span className="opacity-40">|</span>
              <span className="text-emerald-400 font-bold flex items-center gap-1">
                <Cpu className="w-3 h-3" />
                {gpuLabel}
              </span>
              {solution.physics === 'modal3d' && solution.modes && solution.modes[activeModeIdx] && (
                <>
                  <span className="opacity-40">|</span>
                  <span className="text-amber-400 font-bold">
                    Mode {activeModeIdx + 1}:{' '}
                    {solution.modes[activeModeIdx].frequencyHz >= 1e6
                      ? `${(solution.modes[activeModeIdx].frequencyHz / 1e6).toFixed(2)} MHz`
                      : solution.modes[activeModeIdx].frequencyHz >= 1e3
                        ? `${(solution.modes[activeModeIdx].frequencyHz / 1e3).toFixed(2)} kHz`
                        : `${solution.modes[activeModeIdx].frequencyHz.toFixed(1)} Hz`}
                    {' · '}
                    {lang === 'tr'
                      ? solution.modes[activeModeIdx].motionTagTr
                      : solution.modes[activeModeIdx].motionTagEn}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Right Scientific Colorbar */}
          <div
            className={`absolute top-11 right-2.5 bottom-12 w-12 rounded-lg border backdrop-blur-md flex flex-col items-center py-2 px-1 pointer-events-none z-20 ${
              isLight
                ? 'bg-white/90 border-slate-300 text-slate-800'
                : 'bg-slate-950/85 border-slate-700/80 text-slate-200'
            }`}
          >
            <span className="text-[9px] font-mono font-bold text-sky-400 mb-1 truncate max-w-full">
              {displayUnit}
            </span>
            <span className="text-[9px] font-mono leading-none mb-1">{formatTick3D(maxVal)}</span>
            <div
              className="flex-1 w-3.5 rounded-sm border border-white/20 my-0.5"
              style={{
                background: colormapGradientCss(colormap, isLight).replace('90deg', '0deg'),
              }}
            />
            <span className="text-[9px] font-mono leading-none mt-1">{formatTick3D(minVal)}</span>
          </div>

          {/* Bottom-Left Navigation Hint */}
          <div
            className={`absolute bottom-2.5 left-3 pointer-events-none px-2.5 py-1 rounded-md border backdrop-blur-md text-[10px] font-mono z-20 ${
              isLight
                ? 'bg-white/90 border-slate-300 text-slate-600'
                : 'bg-slate-950/80 border-slate-700/80 text-slate-400'
            }`}
          >
            {lang === 'tr'
              ? `Sol Sürükle: 3B Döndür · Tekerlek: Yakınlaştır · ${scene.width.toFixed(0)}×${scene.height.toFixed(0)}×${scene.depth.toFixed(0)} ${scene.unit}`
              : `Drag: Orbit 3D · Scroll: Zoom · ${scene.width.toFixed(0)}×${scene.height.toFixed(0)}×${scene.depth.toFixed(0)} ${scene.unit}`}
          </div>
        </div>
      </main>

      {/* ====================================================================
          RIGHT 3D ENGINEERING INSPECTOR
          ==================================================================== */}
      <aside
        className={`w-[292px] flex-shrink-0 border-l overflow-y-auto p-3 space-y-3 text-xs ${
          isLight ? 'bg-white border-slate-300' : 'bg-slate-900/95 border-slate-800'
        }`}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider opacity-70">
            <span>{lang === 'tr' ? '3B Mühendislik Metrikleri' : '3D Engineering Metrics'}</span>
            <span className="font-mono text-emerald-400">{solution.solveTimeMs.toFixed(0)} ms</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {solution.metrics.map((m, idx) => (
              <div
                key={idx}
                className={`p-2 rounded-lg border ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/80 border-slate-800'
                }`}
              >
                <div className="text-[10px] opacity-70 leading-snug">
                  {lang === 'tr' ? m.labelTr : m.labelEn}
                </div>
                <div className={`text-sm font-black font-mono mt-0.5 ${ACCENT_CLASSES[m.accent ?? 'sky']}`}>
                  {m.value}{' '}
                  <span className="text-[10px] font-semibold opacity-75">{m.unit}</span>
                </div>
                {m.subtext && (
                  <div className="text-[9.5px] font-mono opacity-60 mt-0.5 truncate">{m.subtext}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 3D Modal Eigenfrequencies List with Motion Classification Tags */}
        {solution.physics === 'modal3d' && solution.modes && solution.modes.length > 0 && (
          <div
            className={`p-2.5 rounded-lg border space-y-1.5 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/80 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-bold text-emerald-400">
              <span>{lang === 'tr' ? '3B Doğal Titreşim Modları' : '3D Vibration Eigenmodes'}</span>
              <button
                type="button"
                onClick={() => setAnimateModal((v) => !v)}
                className="text-[10px] font-mono underline cursor-pointer"
              >
                {animateModal ? 'Pause' : 'Play'}
              </button>
            </div>
            <div className="space-y-1">
              {solution.modes.map((mode, idx) => {
                const active = idx === activeModeIdx;
                const fStr =
                  mode.frequencyHz >= 1e6
                    ? `${(mode.frequencyHz / 1e6).toFixed(3)} MHz`
                    : mode.frequencyHz >= 1e3
                      ? `${(mode.frequencyHz / 1e3).toFixed(2)} kHz`
                      : `${mode.frequencyHz.toFixed(1)} Hz`;
                return (
                  <button
                    key={mode.modeIndex}
                    type="button"
                    onClick={() => setActiveModeIdx(idx)}
                    className={`w-full px-2 py-1.5 rounded border text-left cursor-pointer transition ${
                      active
                        ? 'bg-sky-600 border-sky-500 text-white'
                        : isLight
                          ? 'bg-white border-slate-200 hover:bg-slate-100'
                          : 'bg-slate-900 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[11px] font-bold">
                      <span>Mode {mode.modeIndex}</span>
                      <span>{fStr}</span>
                    </div>
                    <div className={`text-[9.5px] ${active ? 'text-sky-100' : 'opacity-65'}`}>
                      {lang === 'tr' ? mode.motionTagTr : mode.motionTagEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Analytical Reference Note */}
        {scene.analyticalNoteEn && (
          <div
            className={`p-2.5 rounded-lg border text-[11px] leading-relaxed ${
              isLight
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-emerald-950/25 border-emerald-800/50 text-emerald-200'
            }`}
          >
            <div className="font-bold text-[10px] uppercase tracking-wider text-emerald-400 mb-0.5">
              {lang === 'tr' ? '3B Analitik Referans' : '3D Analytical Reference'}
            </div>
            {lang === 'tr' ? scene.analyticalNoteTr : scene.analyticalNoteEn}
          </div>
        )}

        {/* 3D Mesh & Solver Telemetry */}
        <div
          className={`p-2.5 rounded-lg border space-y-1.5 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/80 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold">
            <Grid3X3 className="w-3.5 h-3.5 text-sky-400" />
            <span>{lang === 'tr' ? '3B H8-IM Ağ & Çözücü' : '3D H8-IM Mesh & Solver'}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10.5px] font-mono">
            <span className="opacity-60">{lang === 'tr' ? '3B Eleman (Hex8)' : 'Hex Elements'}:</span>
            <span className="text-right font-semibold">{mesh.numHexes}</span>
            <span className="opacity-60">{lang === 'tr' ? 'Düğümler / DOF' : 'Nodes / DOFs'}:</span>
            <span className="text-right font-semibold">
              {mesh.numNodes} / {solution.dofs}
            </span>
            <span className="opacity-60">{lang === 'tr' ? 'Yüzey Kareleri' : 'Surface Quads'}:</span>
            <span className="text-right font-semibold text-sky-400">{mesh.surfaceQuads.length}</span>
            <span className="opacity-60">{lang === 'tr' ? 'Formülasyon' : 'Element Type'}:</span>
            <span className="text-right font-semibold text-emerald-400">H8-IM (Zero Lock)</span>
          </div>
          <div className="text-[10px] font-mono opacity-65 pt-1 border-t border-slate-500/20 truncate">
            {solution.solverUsed}
          </div>
        </div>
      </aside>
    </div>
  );
};
