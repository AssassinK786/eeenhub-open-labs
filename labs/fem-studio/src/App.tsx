import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Box,
  Circle,
  Cpu,
  Crosshair,
  Download,
  ExternalLink,
  Flame,
  Grid3X3,
  Hand,
  HelpCircle,
  Layers,
  Loader2,
  Magnet,
  MinusCircle,
  MousePointer2,
  Palette,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Ruler,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Waves,
  Wrench,
  Zap,
} from 'lucide-react';
import { ConvergenceModal } from './components/ConvergenceModal';
import { Fem3DWorkspace } from './components/Fem3DWorkspace';
import { FemCanvas, PointPin } from './components/FemCanvas';
import { LabReportModal } from './components/LabReportModal';
import { LinePlotPanel } from './components/LinePlotPanel';
import { TextbookDockMode, TextbookModal } from './components/TextbookModal';
import { ThemeModal } from './components/ThemeModal';
import { Viewport3DModal } from './components/Viewport3DModal';
import { WelcomeModal } from './components/WelcomeModal';
import { MATERIAL_LIST, MATERIALS } from './data/materials';
import { cloneScene, FEM_PRESETS } from './data/presets';
import {
  AppThemeId,
  CanvasSurfaceMode,
  FEM_CANVAS_MODE_KEY,
  getThemeDef,
  resolveFemCanvasColors,
  SUITE_THEME_STORAGE_KEY,
} from './data/themes';
import {
  FIELD_META,
  getAvailableFieldsForPhysics,
  getScalarArray,
  sampleLineCut,
  solveFem,
} from './engine/femSolvers';
import { generateMesh, selectAdaptiveSeeds } from './engine/mesher';
import { femWorkerClient, SolveProgressState } from './engine/workerClient';
import {
  CadShape,
  CanvasTool,
  ColormapId,
  ElementOrder,
  FemMesh,
  FemPreset,
  FemScene,
  FemSolution,
  FieldDisplayKey,
  Language,
  LineProbe,
  MaterialId,
  MeshDensity,
  Point2D,
  StructuralConstraint,
} from './types/fem';

const WELCOME_SEEN_KEY = 'fem-studio-splash-seen-v1.0.0';

const ACCENT_CLASSES: Record<string, string> = {
  sky: 'text-sky-400',
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
  rose: 'text-rose-400',
  violet: 'text-violet-400',
};

function loadInitialTheme(): AppThemeId {
  try {
    const saved = localStorage.getItem(SUITE_THEME_STORAGE_KEY);
    if (saved) return saved as AppThemeId;
  } catch {
    // ignore
  }
  return 'midnight';
}

function loadInitialCanvasMode(): CanvasSurfaceMode {
  try {
    const saved = localStorage.getItem(FEM_CANVAS_MODE_KEY);
    if (saved === 'auto' || saved === 'black' || saved === 'paper') return saved;
  } catch {
    // ignore
  }
  return 'auto';
}

export default function App() {
  const defaultPreset = FEM_PRESETS.find((p) => p.id === 'kirsch-plate-hole') ?? FEM_PRESETS[0];

  const [lang, setLang] = useState<Language>('en');
  const [workspaceMode, setWorkspaceMode] = useState<'2d' | '3d'>('2d');
  const [status3D, setStatus3D] = useState({
    active: false,
    pct: 100,
    stage: 'Ready',
    gpuLabel: 'WebGL2 3D GPU',
    summary: '3D H8-IM Ready',
  });
  const [themeId, setThemeId] = useState<AppThemeId>(loadInitialTheme);
  const [canvasMode, setCanvasMode] = useState<CanvasSurfaceMode>(loadInitialCanvasMode);

  const [activePresetId, setActivePresetId] = useState<string>(defaultPreset.id);
  const [scene, setScene] = useState<FemScene>(() => cloneScene(defaultPreset.scene));
  const [committedScene, setCommittedScene] = useState<FemScene>(() => cloneScene(defaultPreset.scene));
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);

  const [meshDensity, setMeshDensity] = useState<MeshDensity>(
    defaultPreset.defaultMeshDensity ?? 'medium'
  );
  const [elementOrder, setElementOrder] = useState<ElementOrder>(
    defaultPreset.defaultElementOrder ?? 'P2'
  );
  const [adaptiveSeeds, setAdaptiveSeeds] = useState<Point2D[]>([]);
  const [refinementLevel, setRefinementLevel] = useState(0);
  const [solveTick, setSolveTick] = useState(0);

  // Instant first-paint baseline, then all subsequent solves run asynchronously in Web Worker!
  const initialData = useMemo(() => {
    const m = generateMesh(defaultPreset.scene, {
      density: defaultPreset.defaultMeshDensity ?? 'medium',
      order: defaultPreset.defaultElementOrder ?? 'P2',
    });
    const s = solveFem(defaultPreset.scene, m);
    return { mesh: m, solution: s };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mesh, setMesh] = useState<FemMesh>(initialData.mesh);
  const [solution, setSolution] = useState<FemSolution>(initialData.solution);
  const [solveProgress, setSolveProgress] = useState<SolveProgressState>({
    active: false,
    pct: 100,
    stageEn: 'Ready',
    stageTr: 'Hazır',
  });
  const [gpuRendererLabel, setGpuRendererLabel] = useState<string>('WebGL GPU');
  const latestJobRef = useRef(0);
  const firstMountRef = useRef(true);

  // Visualization state
  const [activeField, setActiveField] = useState<FieldDisplayKey>(defaultPreset.defaultField);
  const [activeModeIdx, setActiveModeIdx] = useState(0);
  const [colormap, setColormap] = useState<ColormapId>(defaultPreset.defaultColormap);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showMesh, setShowMesh] = useState(true);
  const [showContours, setShowContours] = useState(false);
  const [showVectors, setShowVectors] = useState(false);
  const [showDeformed, setShowDeformed] = useState(true);
  const [deformMultiplier, setDeformMultiplier] = useState(1.0);
  const [animateModal, setAnimateModal] = useState(true);

  // Interactive CAD & Probing state
  const [leftTab, setLeftTab] = useState<'setup' | 'objects'>('setup');
  const [tool, setTool] = useState<CanvasTool>('select');
  const [drawMaterial, setDrawMaterial] = useState<MaterialId>('steel');
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [lineProbe, setLineProbe] = useState<LineProbe | null>(
    defaultPreset.scene.defaultProbe ?? null
  );
  const [pointPins, setPointPins] = useState<PointPin[]>([]);

  // Modals & Drawers
  const [showWelcome, setShowWelcome] = useState<boolean>(() => {
    try {
      return !localStorage.getItem(WELCOME_SEEN_KEY);
    } catch {
      return false;
    }
  });
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [show3DModal, setShow3DModal] = useState(false);
  const [showConvModal, setShowConvModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showTextbook, setShowTextbook] = useState(false);
  const [textbookChapter, setTextbookChapter] = useState(0);
  const [textbookDock, setTextbookDock] = useState<TextbookDockMode>('dock-right');

  // Sync HTML data-theme attribute & shared EEENHUB suite localStorage
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeId);
    try {
      localStorage.setItem(SUITE_THEME_STORAGE_KEY, themeId);
    } catch {
      // ignore
    }
  }, [themeId]);

  useEffect(() => {
    try {
      localStorage.setItem(FEM_CANVAS_MODE_KEY, canvasMode);
    } catch {
      // ignore
    }
  }, [canvasMode]);

  const themeDef = getThemeDef(themeId);
  const isLight = themeDef.isLightUi;
  const canvasColors = resolveFemCanvasColors(themeId, canvasMode);

  const activePreset: FemPreset =
    FEM_PRESETS.find((p) => p.id === activePresetId) ?? FEM_PRESETS[0];

  // Load preset cleanly
  const loadPreset = useCallback((presetId: string) => {
    const p = FEM_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    const cloned = cloneScene(p.scene);
    setActivePresetId(p.id);
    setScene(cloned);
    setCommittedScene(cloned);
    setMeshDensity(p.defaultMeshDensity ?? 'medium');
    setElementOrder(p.defaultElementOrder ?? (p.scene.physics === 'structural' || p.scene.physics === 'modal' ? 'P2' : 'P1'));
    setActiveField(p.defaultField);
    setActiveModeIdx(0);
    setColormap(p.defaultColormap);
    setAdaptiveSeeds([]);
    setRefinementLevel(0);
    setSelectedShapeId(null);
    setPointPins([]);
    setLineProbe(p.scene.defaultProbe ? { ...p.scene.defaultProbe } : null);
    setHasUnsavedEdits(false);
    setDeformMultiplier(1.0);
    setShowContours(p.scene.physics === 'magnetostatics' || p.scene.physics === 'electrostatics');
    setShowVectors(p.scene.physics === 'magnetostatics' || p.scene.physics === 'coupled_joule');
    setShowDeformed(p.scene.physics === 'structural' || p.scene.physics === 'modal');
    setShowMesh(p.scene.physics === 'structural' || p.scene.physics === 'modal');
    setAnimateModal(true);
    setDrawMaterial(
      p.scene.physics === 'electrostatics'
        ? 'copper'
        : p.scene.physics === 'magnetostatics'
          ? 'silicon_steel'
          : p.scene.physics === 'thermal'
            ? 'aluminum'
            : p.scene.physics === 'coupled_joule'
              ? 'copper'
              : 'steel'
    );
  }, []);

  // Run Delaunay Meshing + Sparse/Eigen FEM asynchronously inside Web Worker with live % progress!
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }

    setSolveProgress({
      active: true,
      pct: 5,
      stageEn: 'Preparing CAD geometry & mesh worker...',
      stageTr: 'CAD geometrisi ve ağ çözücü hazırlanıyor...',
    });

    const { jobId, promise } = femWorkerClient.runSolve(
      {
        scene: committedScene,
        density: meshDensity,
        order: elementOrder,
        extraSeedPoints: adaptiveSeeds,
        refinementLevel,
      },
      (p) => {
        if (latestJobRef.current === jobId) {
          setSolveProgress(p);
        }
      }
    );
    latestJobRef.current = jobId;

    promise
      .then((res) => {
        if (latestJobRef.current !== jobId) return;
        setMesh(res.mesh);
        setSolution(res.solution);
        setSolveProgress({ active: false, pct: 100, stageEn: 'Ready', stageTr: 'Hazır' });
      })
      .catch(() => {
        if (latestJobRef.current !== jobId) return;
        // Graceful fallback on main thread if worker fails
        const m = generateMesh(committedScene, {
          density: meshDensity,
          order: elementOrder,
          extraSeedPoints: adaptiveSeeds,
          refinementLevel,
        });
        const s = solveFem(committedScene, m);
        setMesh(m);
        setSolution(s);
        setSolveProgress({ active: false, pct: 100, stageEn: 'Ready', stageTr: 'Hazır' });
      });
  }, [committedScene, meshDensity, elementOrder, adaptiveSeeds, refinementLevel, solveTick]);

  // Keep activeField valid when switching physics
  const availableFields = useMemo(
    () => getAvailableFieldsForPhysics(scene.physics),
    [scene.physics]
  );

  useEffect(() => {
    if (!availableFields.includes(activeField)) {
      setActiveField(availableFields[0]);
    }
  }, [availableFields, activeField]);

  // Sample 1D cross-section along A──B
  const lineSamples = useMemo(() => {
    if (!lineProbe) return [];
    const arr = getScalarArray(solution, activeField, activeModeIdx);
    if (!arr) return [];
    return sampleLineCut(mesh, arr, lineProbe.x1, lineProbe.y1, lineProbe.x2, lineProbe.y2, 120);
  }, [lineProbe, mesh, solution, activeField, activeModeIdx]);

  // Adaptive Z2 refinement click handler
  const handleAdaptiveRefine = () => {
    const newSeeds = selectAdaptiveSeeds(mesh, solution.elementError, 0.22);
    if (newSeeds.length === 0) return;
    setAdaptiveSeeds((prev) => [...prev, ...newSeeds].slice(-420));
    setRefinementLevel((lvl) => lvl + 1);
    setShowMesh(true);
  };

  const handleUpdateShape = useCallback(
    (id: string, patch: Partial<CadShape>, commitSolve: boolean) => {
      setScene((prev) => {
        const next = {
          ...prev,
          shapes: prev.shapes.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        };
        if (commitSolve) setCommittedScene(next);
        return next;
      });
      setHasUnsavedEdits(true);
      if (commitSolve) {
        setAdaptiveSeeds([]);
        setRefinementLevel(0);
      }
    },
    []
  );

  const handleAddShape = useCallback((shape: CadShape) => {
    setScene((prev) => {
      const next = { ...prev, shapes: [...prev.shapes, shape] };
      setCommittedScene(next);
      return next;
    });
    setSelectedShapeId(shape.id);
    setLeftTab('objects');
    setAdaptiveSeeds([]);
    setRefinementLevel(0);
    setHasUnsavedEdits(true);
    setTool('select');
  }, []);

  const handleDeleteShape = (id: string) => {
    setScene((prev) => {
      const next = { ...prev, shapes: prev.shapes.filter((s) => s.id !== id) };
      setCommittedScene(next);
      return next;
    });
    if (selectedShapeId === id) setSelectedShapeId(null);
    setAdaptiveSeeds([]);
    setRefinementLevel(0);
    setHasUnsavedEdits(true);
  };

  const selectedShape = scene.shapes.find((s) => s.id === selectedShapeId) ?? null;

  const physicsIcon =
    scene.physics === 'electrostatics'
      ? Zap
      : scene.physics === 'magnetostatics'
        ? Magnet
        : scene.physics === 'thermal' || scene.physics === 'coupled_joule'
          ? Flame
          : scene.physics === 'modal'
            ? Waves
            : Wrench;
  const PhysicsIcon = physicsIcon;

  const groupedPresets = [
    { key: 'electrostatics', labelEn: 'Electrostatics & RF', labelTr: 'Elektrostatik ve RF' },
    { key: 'magnetostatics', labelEn: 'Magnetostatics', labelTr: 'Manyetostatik' },
    { key: 'thermal', labelEn: 'Thermal & Coupled Joule', labelTr: 'Termal ve Eşleşik Joule' },
    { key: 'structural', labelEn: 'Structural & Modal', labelTr: 'Yapısal ve Modal' },
  ] as const;

  const closeWelcome = () => {
    setShowWelcome(false);
    try {
      localStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${
        isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* ====================================================================
          TOP WORKSTATION HEADER BAR
          ==================================================================== */}
      <header
        className={`h-11 px-3 border-b flex items-center justify-between gap-2 flex-shrink-0 ${
          isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-800'
        }`}
      >
        {/* Left: Brand & Suite Links */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center text-white font-black text-xs shadow-sm flex-shrink-0">
            FE
          </div>
          <div className="leading-tight hidden sm:block">
            <div className="font-extrabold text-xs tracking-tight flex items-center gap-1.5">
              <span>FEM Studio</span>
              <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-400 font-mono text-[9.5px] font-bold">
                v1.0
              </span>
            </div>
            <div className="text-[9.5px] opacity-60 font-mono">EEENHUB Multiphysics</div>
          </div>

          {/* Non-intrusive EEENHUB Suite Switcher */}
          <div
            className={`hidden xl:flex items-center gap-1 ml-1 pl-2 border-l text-[10.5px] font-mono ${
              isLight ? 'border-slate-300' : 'border-slate-700/80'
            }`}
          >
            <a
              href="../"
              className="px-1.5 py-0.5 rounded opacity-70 hover:opacity-100 hover:bg-slate-500/15 transition flex items-center gap-0.5"
              title="EEENHUB Portal"
            >
              Portal
            </a>
            <a
              href="../vlsi/"
              className="px-1.5 py-0.5 rounded opacity-70 hover:opacity-100 hover:bg-slate-500/15 transition flex items-center gap-0.5"
              title="Open VLSI Studio"
            >
              VLSI <ExternalLink className="w-2.5 h-2.5 opacity-60" />
            </a>
            <a
              href="../em/"
              className="px-1.5 py-0.5 rounded opacity-70 hover:opacity-100 hover:bg-slate-500/15 transition flex items-center gap-0.5"
              title="Open EM Studio"
            >
              EM <ExternalLink className="w-2.5 h-2.5 opacity-60" />
            </a>
          </div>
        </div>

        {/* Center: 2D / 3D Studio Switcher + 2D Preset Controls */}
        <div className="flex items-center gap-1.5 min-w-0">
          <div
            className={`inline-flex rounded-md border p-0.5 text-[11px] font-mono font-bold flex-shrink-0 ${
              isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-950 border-slate-700'
            }`}
          >
            <button
              type="button"
              onClick={() => setWorkspaceMode('2d')}
              className={`px-2 py-0.5 rounded cursor-pointer transition ${
                workspaceMode === '2d'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              2D Lab
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('3d')}
              className={`px-2 py-0.5 rounded cursor-pointer transition flex items-center gap-1 ${
                workspaceMode === '3d'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <Box className="w-3 h-3" />
              3D MEMS & STL
            </button>
          </div>

          {workspaceMode === '2d' && (
            <>
              <div className="relative flex items-center min-w-0">
                <PhysicsIcon className="w-3.5 h-3.5 text-sky-400 absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="Select FEM Lab Preset"
                  value={activePresetId}
                  onChange={(e) => loadPreset(e.target.value)}
                  className={`pl-8 pr-2.5 py-1 rounded-md border text-xs font-semibold max-w-[180px] xl:max-w-[205px] 2xl:max-w-[265px] truncate cursor-pointer outline-none ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900'
                      : 'bg-slate-950 border-slate-700 text-slate-100'
                  }`}
                >
                  {groupedPresets.map((grp) => (
                    <optgroup key={grp.key} label={lang === 'tr' ? grp.labelTr : grp.labelEn}>
                      {FEM_PRESETS.filter((p) => p.category === grp.key).map((p) => (
                        <option key={p.id} value={p.id}>
                          {lang === 'tr' ? p.titleTr : p.titleEn}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  setCommittedScene(scene);
                  setSolveTick((t) => t + 1);
                }}
                className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer transition shadow-xs"
                title={lang === 'tr' ? 'Ağı Yeniden Çöz' : 'Re-solve FEM'}
              >
                {solveProgress.active ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span className="hidden md:inline font-mono">
                  {solveProgress.active
                    ? `${Math.round(solveProgress.pct)}%`
                    : lang === 'tr'
                      ? 'Çöz'
                      : 'Solve'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleAdaptiveRefine}
                className="px-2 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/50 text-emerald-400 text-xs font-bold flex items-center gap-1 cursor-pointer transition shrink-0 whitespace-nowrap"
                title={
                  lang === 'tr'
                    ? 'Zienkiewicz-Zhu hata kestiricisiyle kritik bölgeleri adaptif sıklaştır'
                    : 'Adaptive Z² Refinement around high-gradient regions'
                }
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">
                  {lang === 'tr' ? 'Adaptif' : 'Adaptive'}
                  {refinementLevel > 0 ? ` (${refinementLevel})` : ''}
                </span>
              </button>
            </>
          )}
        </div>

        {/* Right: 3D, Convergence, FEM 101 Textbook, Export, Themes, EN/TR, Help */}
        <div className="flex items-center gap-1 flex-shrink-0">
          {workspaceMode === '2d' && (
            <>
              <button
                type="button"
                onClick={() => setShow3DModal(true)}
                className={`px-2 py-1 rounded-md border text-xs font-semibold flex items-center gap-1 cursor-pointer transition ${
                  isLight
                    ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
              >
                <Box className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden lg:inline">3D</span>
              </button>

              <button
                type="button"
                onClick={() => setShowConvModal(true)}
                className={`px-2 py-1 rounded-md border text-xs font-semibold flex items-center gap-1 cursor-pointer transition ${
                  isLight
                    ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
                title={lang === 'tr' ? 'Ağ Yakınsama Grafiği' : 'h-Convergence Study'}
              >
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden lg:inline">{lang === 'tr' ? 'Yakınsama' : 'h-Conv'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowTextbook((v) => !v)}
            className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 cursor-pointer transition ${
              showTextbook
                ? 'bg-rose-600 text-white'
                : 'bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/50 text-rose-400'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>FEM 101</span>
          </button>

          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            className={`p-1.5 rounded-md border cursor-pointer transition ${
              isLight
                ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-700'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
            }`}
            title={lang === 'tr' ? 'Rapor / ParaView VTK İndir' : 'Lab Report & ParaView .vtk Export'}
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowThemeModal(true)}
            className={`p-1.5 rounded-md border cursor-pointer transition ${
              isLight
                ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-700'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
            }`}
            title={lang === 'tr' ? '9 EEENHUB Teması' : 'EEENHUB 9-Theme Studio Switcher'}
          >
            <Palette className="w-3.5 h-3.5 text-sky-400" />
          </button>

          <button
            type="button"
            onClick={() => setLang((l) => (l === 'en' ? 'tr' : 'en'))}
            className={`px-2 py-1 rounded-md border text-[11px] font-mono font-bold cursor-pointer transition ${
              isLight
                ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
          >
            {lang === 'en' ? 'TR' : 'EN'}
          </button>

          <button
            type="button"
            onClick={() => setShowWelcome(true)}
            className={`p-1.5 rounded-md border cursor-pointer transition ${
              isLight
                ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-700'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
            }`}
            title={lang === 'tr' ? 'Hızlı Başlangıç' : 'Welcome & Quick Start'}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Top Slim Indeterminate/Percentage Progress Ribbon */}
      {(workspaceMode === '2d' ? solveProgress.active : status3D.active) && (
        <div className="h-[3px] w-full bg-slate-800/80 overflow-hidden flex-shrink-0">
          <div
            className="h-full bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 transition-all duration-150"
            style={{
              width: `${Math.max(8, Math.min(100, workspaceMode === '2d' ? solveProgress.pct : status3D.pct))}%`,
            }}
          />
        </div>
      )}

      {/* ====================================================================
          MAIN 3-PANE WORKSTATION BODY (2D MULTIPHYSICS OR 3D SOLID & MEMS)
          ==================================================================== */}
      {workspaceMode === '3d' ? (
        <Fem3DWorkspace lang={lang} isLight={isLight} onStatusChange={setStatus3D} />
      ) : (
      <div
        className="flex-1 flex min-h-0 overflow-hidden"
        style={{
          paddingRight: showTextbook && textbookDock === 'dock-right' ? 420 : 0,
          paddingLeft: showTextbook && textbookDock === 'dock-left' ? 420 : 0,
        }}
      >
        {/* LEFT DOCK: Physics Setup, Mesh Controls & CAD Object Inspector */}
        {!(showTextbook && textbookDock === 'dock-left') && (
        <aside
          className={`w-[268px] flex-shrink-0 border-r flex flex-col overflow-hidden ${
            isLight ? 'bg-white border-slate-300' : 'bg-slate-900/95 border-slate-800'
          }`}
        >
          {/* Left Tabs */}
          <div className={`grid grid-cols-2 border-b text-xs font-bold ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
            <button
              type="button"
              onClick={() => setLeftTab('setup')}
              className={`py-2 flex items-center justify-center gap-1.5 cursor-pointer border-b-2 transition ${
                leftTab === 'setup'
                  ? 'border-sky-500 text-sky-400'
                  : 'border-transparent opacity-65 hover:opacity-100'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              {lang === 'tr' ? 'Fizik & Ağ' : 'Physics & Mesh'}
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('objects')}
              className={`py-2 flex items-center justify-center gap-1.5 cursor-pointer border-b-2 transition ${
                leftTab === 'objects'
                  ? 'border-sky-500 text-sky-400'
                  : 'border-transparent opacity-65 hover:opacity-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {lang === 'tr' ? `CAD (${scene.shapes.length})` : `CAD (${scene.shapes.length})`}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3.5 text-xs">
            {leftTab === 'setup' ? (
              <>
                {/* Active Lab Summary Card */}
                <div
                  className={`p-2.5 rounded-lg border space-y-1 ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase tracking-wider text-sky-400 font-bold">
                    {lang === 'tr' ? activePreset.badgeTr : activePreset.badgeEn}
                  </div>
                  <div className="font-bold text-xs">
                    {lang === 'tr' ? activePreset.titleTr : activePreset.titleEn}
                  </div>
                  <p className="text-[11px] opacity-75 leading-relaxed">
                    {lang === 'tr' ? activePreset.descriptionTr : activePreset.descriptionEn}
                  </p>
                </div>

                {/* Mesh Density & Element Order */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider opacity-70">
                    <span>{lang === 'tr' ? 'Ağ Yoğunluğu (Delaunay)' : 'Delaunay Mesh Density'}</span>
                    <span className="font-mono text-sky-400">{mesh.stats.numTris} Δ</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 font-mono text-[10.5px]">
                    {(['coarse', 'medium', 'fine', 'ultra'] as MeshDensity[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setMeshDensity(d);
                          setAdaptiveSeeds([]);
                          setRefinementLevel(0);
                        }}
                        className={`py-1 rounded border font-semibold capitalize cursor-pointer transition ${
                          meshDensity === d
                            ? 'bg-sky-600 border-sky-500 text-white'
                            : isLight
                              ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Element Order P1 vs P2 */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider opacity-70">
                    {lang === 'tr' ? 'Eleman Derecesi' : 'Finite Element Order'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                    <button
                      type="button"
                      onClick={() => setElementOrder('P1')}
                      className={`py-1.5 px-2 rounded border font-bold cursor-pointer transition ${
                        elementOrder === 'P1'
                          ? 'bg-sky-600 border-sky-500 text-white'
                          : isLight
                            ? 'bg-slate-50 border-slate-200 text-slate-700'
                            : 'bg-slate-950 border-slate-800 text-slate-300'
                      }`}
                    >
                      P1 Linear (3-Node)
                    </button>
                    <button
                      type="button"
                      onClick={() => setElementOrder('P2')}
                      className={`py-1.5 px-2 rounded border font-bold cursor-pointer transition ${
                        elementOrder === 'P2'
                          ? 'bg-sky-600 border-sky-500 text-white'
                          : isLight
                            ? 'bg-slate-50 border-slate-200 text-slate-700'
                            : 'bg-slate-950 border-slate-800 text-slate-300'
                      }`}
                    >
                      P2 Quad (6-Node)
                    </button>
                  </div>
                </div>

                {/* Physics-Specific Live Sliders */}
                {(scene.physics === 'thermal' || scene.physics === 'coupled_joule') && (
                  <div
                    className={`p-2.5 rounded-lg border space-y-2.5 ${
                      isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                      {lang === 'tr' ? 'Konveksiyon Soğutma' : 'Convective Cooling (Robin BC)'}
                    </div>
                    <label className="block space-y-1">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span>h (W/m²·K)</span>
                        <span className="font-bold text-sky-400">{scene.ambientConvectionH}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={5}
                        value={scene.ambientConvectionH}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setScene((prev) => {
                            const next = {
                              ...prev,
                              ambientConvectionH: v,
                              planarFaceConvectionH:
                                prev.planarFaceConvectionH !== undefined ? v : undefined,
                            };
                            setCommittedScene(next);
                            return next;
                          });
                          setHasUnsavedEdits(true);
                        }}
                        className="w-full accent-sky-500"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span>T∞ (°C)</span>
                        <span className="font-bold text-sky-400">{scene.ambientTempC} °C</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        step={1}
                        value={scene.ambientTempC}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setScene((prev) => {
                            const next = { ...prev, ambientTempC: v };
                            setCommittedScene(next);
                            return next;
                          });
                          setHasUnsavedEdits(true);
                        }}
                        className="w-full accent-sky-500"
                      />
                    </label>
                  </div>
                )}

                {(scene.physics === 'structural' || scene.physics === 'modal') && (
                  <div
                    className={`p-2.5 rounded-lg border space-y-2.5 ${
                      isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                      {lang === 'tr' ? '2B Elastisite Modeli' : '2D Elasticity Model'}
                    </div>
                    <div className="grid grid-cols-2 gap-1 font-mono text-[10.5px]">
                      {(['plane_stress', 'plane_strain'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setScene((prev) => {
                              const next = { ...prev, structuralModel: m };
                              setCommittedScene(next);
                              return next;
                            });
                            setHasUnsavedEdits(true);
                          }}
                          className={`py-1 rounded border font-semibold cursor-pointer ${
                            scene.structuralModel === m
                              ? 'bg-sky-600 border-sky-500 text-white'
                              : isLight
                                ? 'bg-white border-slate-200 text-slate-700'
                                : 'bg-slate-900 border-slate-800 text-slate-300'
                          }`}
                        >
                          {m === 'plane_stress' ? 'Plane Stress' : 'Plane Strain'}
                        </button>
                      ))}
                    </div>
                    <label className="block space-y-1">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span>{lang === 'tr' ? 'Deformasyon Ölçeği' : 'Deform Scale'}</span>
                        <span className="font-bold text-sky-400">{deformMultiplier.toFixed(1)}×</span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={2.6}
                        step={0.1}
                        value={deformMultiplier}
                        onChange={(e) => setDeformMultiplier(parseFloat(e.target.value))}
                        className="w-full accent-sky-500"
                      />
                    </label>
                  </div>
                )}

                {/* Material Brush for CAD Drawing Tools */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider opacity-70">
                    {lang === 'tr' ? 'Yeni Şekil Malzemesi' : 'CAD Draw Material'}
                  </div>
                  <select
                    value={drawMaterial}
                    onChange={(e) => setDrawMaterial(e.target.value as MaterialId)}
                    className={`w-full px-2.5 py-1.5 rounded border text-xs outline-none cursor-pointer ${
                      isLight
                        ? 'bg-slate-50 border-slate-300 text-slate-900'
                        : 'bg-slate-950 border-slate-700 text-slate-100'
                    }`}
                  >
                    {MATERIAL_LIST.map((m) => (
                      <option key={m.id} value={m.id}>
                        {lang === 'tr' ? m.nameTr : m.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Reset Button */}
                <button
                  type="button"
                  onClick={() => loadPreset(activePresetId)}
                  className={`w-full py-1.5 rounded border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    isLight
                      ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-700'
                      : 'bg-slate-950 hover:bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {lang === 'tr' ? 'Deneyi Sıfırla' : 'Reset Lab Preset'}
                </button>
              </>
            ) : (
              <>
                {/* CAD Object Tree */}
                <div className="space-y-1">
                  {scene.shapes.map((s) => {
                    const mat = MATERIALS[s.material];
                    const active = s.id === selectedShapeId;
                    return (
                      <div
                        key={s.id}
                        onClick={() => setSelectedShapeId(s.id)}
                        className={`px-2 py-1.5 rounded-md border flex items-center justify-between gap-2 cursor-pointer transition ${
                          active
                            ? 'border-sky-500 bg-sky-500/15'
                            : isLight
                              ? 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                              : 'border-slate-800 bg-slate-950/60 hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0 border border-white/30"
                            style={{
                              backgroundColor:
                                s.role === 'hole'
                                  ? '#f43f5e'
                                  : s.role === 'bc_zone'
                                    ? '#22d3ee'
                                    : mat.strokeColor,
                            }}
                          />
                          <div className="truncate">
                            <div className="font-semibold text-[11.5px] truncate">{s.label}</div>
                            <div className="text-[9.5px] font-mono opacity-60">
                              {s.role} · {s.kind}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteShape(s.id);
                          }}
                          className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                          title="Delete shape"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Selected Shape Property Editor */}
                {selectedShape && (
                  <div
                    className={`p-2.5 rounded-lg border space-y-2.5 ${
                      isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'
                    }`}
                  >
                    <div className="text-[11px] font-bold text-sky-400 uppercase tracking-wider">
                      {lang === 'tr' ? 'Seçili Nesne Özellikleri' : 'Selected Object Properties'}
                    </div>

                    {selectedShape.role === 'solid' && (
                      <label className="block space-y-1">
                        <span className="text-[10.5px] opacity-70">
                          {lang === 'tr' ? 'Malzeme' : 'Material'}
                        </span>
                        <select
                          value={selectedShape.material}
                          onChange={(e) =>
                            handleUpdateShape(
                              selectedShape.id,
                              { material: e.target.value as MaterialId },
                              true
                            )
                          }
                          className={`w-full px-2 py-1 rounded border text-xs ${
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
                    )}

                    {/* Geometry dimensions */}
                    {selectedShape.kind === 'rect' && (
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                        {(['x', 'y', 'w', 'h'] as const).map((k) => (
                          <label key={k} className="block">
                            <span className="opacity-60 uppercase">{k} ({scene.unit})</span>
                            <input
                              type="number"
                              step="0.5"
                              value={selectedShape[k] ?? 0}
                              onChange={(e) =>
                                handleUpdateShape(
                                  selectedShape.id,
                                  { [k]: parseFloat(e.target.value) || 0 },
                                  true
                                )
                              }
                              className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                                isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                              }`}
                            />
                          </label>
                        ))}
                      </div>
                    )}

                    {selectedShape.kind === 'circle' && (
                      <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
                        {(['cx', 'cy', 'r'] as const).map((k) => (
                          <label key={k} className="block">
                            <span className="opacity-60 uppercase">{k}</span>
                            <input
                              type="number"
                              step="0.5"
                              value={selectedShape[k] ?? 0}
                              onChange={(e) =>
                                handleUpdateShape(
                                  selectedShape.id,
                                  { [k]: parseFloat(e.target.value) || 0 },
                                  true
                                )
                              }
                              className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                                isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                              }`}
                            />
                          </label>
                        ))}
                      </div>
                    )}

                    {/* Physics-specific BC/Source inputs */}
                    {(scene.physics === 'electrostatics' || scene.physics === 'coupled_joule') && (
                      <label className="block font-mono text-[11px]">
                        <span className="opacity-70">Fixed Voltage V (blank = floating)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={selectedShape.fixedVoltage ?? ''}
                          placeholder="none"
                          onChange={(e) =>
                            handleUpdateShape(
                              selectedShape.id,
                              {
                                fixedVoltage:
                                  e.target.value === '' ? undefined : parseFloat(e.target.value),
                              },
                              true
                            )
                          }
                          className={`w-full mt-0.5 px-2 py-1 rounded border text-xs ${
                            isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                          }`}
                        />
                      </label>
                    )}

                    {scene.physics === 'thermal' && (
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                        <label className="block">
                          <span className="opacity-70">Heat Power (W)</span>
                          <input
                            type="number"
                            step="1"
                            value={selectedShape.heatPowerW ?? ''}
                            placeholder="0"
                            onChange={(e) =>
                              handleUpdateShape(
                                selectedShape.id,
                                {
                                  heatPowerW:
                                    e.target.value === '' ? undefined : parseFloat(e.target.value),
                                },
                                true
                              )
                            }
                            className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                              isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                            }`}
                          />
                        </label>
                        <label className="block">
                          <span className="opacity-70">Fixed T (°C)</span>
                          <input
                            type="number"
                            step="5"
                            value={selectedShape.fixedTempC ?? ''}
                            placeholder="free"
                            onChange={(e) =>
                              handleUpdateShape(
                                selectedShape.id,
                                {
                                  fixedTempC:
                                    e.target.value === '' ? undefined : parseFloat(e.target.value),
                                },
                                true
                              )
                            }
                            className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                              isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                            }`}
                          />
                        </label>
                      </div>
                    )}

                    {scene.physics === 'magnetostatics' && (
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                        <label className="block">
                          <span className="opacity-70">Jz (A/mm²)</span>
                          <input
                            type="number"
                            step="1"
                            value={
                              selectedShape.currentDensityJz
                                ? selectedShape.currentDensityJz / 1e6
                                : ''
                            }
                            placeholder="0"
                            onChange={(e) =>
                              handleUpdateShape(
                                selectedShape.id,
                                {
                                  currentDensityJz:
                                    e.target.value === ''
                                      ? undefined
                                      : parseFloat(e.target.value) * 1e6,
                                },
                                true
                              )
                            }
                            className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                              isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                            }`}
                          />
                        </label>
                        <label className="block">
                          <span className="opacity-70">My (kA/m)</span>
                          <input
                            type="number"
                            step="50"
                            value={
                              selectedShape.magnetizationMy
                                ? selectedShape.magnetizationMy / 1e3
                                : ''
                            }
                            placeholder="0"
                            onChange={(e) =>
                              handleUpdateShape(
                                selectedShape.id,
                                {
                                  magnetizationMy:
                                    e.target.value === ''
                                      ? undefined
                                      : parseFloat(e.target.value) * 1e3,
                                },
                                true
                              )
                            }
                            className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                              isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                            }`}
                          />
                        </label>
                      </div>
                    )}

                    {(scene.physics === 'structural' || scene.physics === 'modal') && (
                      <div className="space-y-2 font-mono text-[11px]">
                        <label className="block">
                          <span className="opacity-70">Constraint</span>
                          <select
                            value={selectedShape.constraint ?? 'none'}
                            onChange={(e) =>
                              handleUpdateShape(
                                selectedShape.id,
                                { constraint: e.target.value as StructuralConstraint },
                                true
                              )
                            }
                            className={`w-full mt-0.5 px-2 py-1 rounded border text-xs ${
                              isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                            }`}
                          >
                            <option value="none">Free</option>
                            <option value="fixed_xy">Fixed Clamp (ux=uy=0)</option>
                            <option value="roller_x">Roller X (ux=0)</option>
                            <option value="roller_y">Roller Y (uy=0)</option>
                          </select>
                        </label>
                        {scene.physics === 'structural' && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="block">
                              <span className="opacity-70">Force Fy (N)</span>
                              <input
                                type="number"
                                step="50"
                                value={selectedShape.forceFy ?? ''}
                                placeholder="0"
                                onChange={(e) =>
                                  handleUpdateShape(
                                    selectedShape.id,
                                    {
                                      forceFy:
                                        e.target.value === ''
                                          ? undefined
                                          : parseFloat(e.target.value),
                                    },
                                    true
                                  )
                                }
                                className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                                }`}
                              />
                            </label>
                            <label className="block">
                              <span className="opacity-70">Traction (MPa)</span>
                              <input
                                type="number"
                                step="5"
                                value={
                                  selectedShape.tractionTx ? selectedShape.tractionTx / 1e6 : ''
                                }
                                placeholder="0"
                                onChange={(e) =>
                                  handleUpdateShape(
                                    selectedShape.id,
                                    {
                                      tractionTx:
                                        e.target.value === ''
                                          ? undefined
                                          : parseFloat(e.target.value) * 1e6,
                                    },
                                    true
                                  )
                                }
                                className={`w-full mt-0.5 px-1.5 py-1 rounded border text-xs ${
                                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                                }`}
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
        )}

        {/* CENTER WORKSPACE: CAD Toolbar + Interactive FEM Canvas */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Secondary Visualization & CAD Tool Strip */}
          <div
            className={`min-h-9 px-2.5 py-1 border-b flex flex-wrap items-center justify-between gap-x-2 gap-y-1 flex-shrink-0 ${
              isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900/75 border-slate-800'
            }`}
          >
            {/* CAD Drawing & Probe Tools */}
            <div className="flex items-center gap-0.5 flex-shrink-0">
              {(
                [
                  { id: 'select', icon: MousePointer2, tip: lang === 'tr' ? 'Seç / Taşı' : 'Select / Drag' },
                  { id: 'pan', icon: Hand, tip: lang === 'tr' ? 'Kaydır' : 'Pan View' },
                  { id: 'rect', icon: Square, tip: lang === 'tr' ? 'Dikdörtgen Ekle' : 'Draw Solid Rect' },
                  { id: 'circle', icon: Circle, tip: lang === 'tr' ? 'Daire Ekle' : 'Draw Solid Circle' },
                  { id: 'hole_circle', icon: MinusCircle, tip: lang === 'tr' ? 'Dairesel Delik Aç' : 'Carve Circular Hole' },
                  { id: 'line_probe', icon: Ruler, tip: lang === 'tr' ? 'Kesit Çizgisi A─B' : 'Line Cut A─B' },
                  { id: 'point_probe', icon: Crosshair, tip: lang === 'tr' ? 'Nokta Probu Bırak' : 'Drop Point Probe' },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    title={t.tip}
                    onClick={() => setTool(t.id)}
                    className={`p-1.5 rounded cursor-pointer transition ${
                      tool === t.id
                        ? 'bg-sky-600 text-white'
                        : isLight
                          ? 'text-slate-600 hover:bg-slate-200'
                          : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            {/* Field Selector & Colormap */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <select
                aria-label="Field Display"
                value={activeField}
                onChange={(e) => setActiveField(e.target.value as FieldDisplayKey)}
                className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold outline-none cursor-pointer max-w-[155px] truncate ${
                  isLight
                    ? 'bg-white border-slate-300 text-slate-900'
                    : 'bg-slate-950 border-slate-700 text-slate-200'
                }`}
              >
                {availableFields.map((fk) => (
                  <option key={fk} value={fk}>
                    {lang === 'tr' ? FIELD_META[fk].nameTr : FIELD_META[fk].nameEn}
                  </option>
                ))}
              </select>

              <select
                aria-label="Colormap"
                value={colormap}
                onChange={(e) => setColormap(e.target.value as ColormapId)}
                className={`px-1.5 py-0.5 rounded border text-[11px] font-mono outline-none cursor-pointer ${
                  isLight
                    ? 'bg-white border-slate-300 text-slate-900'
                    : 'bg-slate-950 border-slate-700 text-slate-200'
                }`}
              >
                <option value="turbo">Turbo</option>
                <option value="viridis">Viridis</option>
                <option value="inferno">Inferno</option>
                <option value="plasma">Plasma</option>
                <option value="rdbu">RdBu</option>
              </select>
            </div>

            {/* Layer Toggle Chips */}
            <div className="flex items-center gap-1 text-[10.5px] font-mono flex-shrink-0">
              {[
                { label: lang === 'tr' ? 'Harita' : 'Field', active: showHeatmap, toggle: () => setShowHeatmap((v) => !v) },
                { label: lang === 'tr' ? 'Ağ' : 'Mesh', active: showMesh, toggle: () => setShowMesh((v) => !v) },
                { label: lang === 'tr' ? 'Kontur' : 'Iso', active: showContours, toggle: () => setShowContours((v) => !v) },
                ...(solution.vectorField
                  ? [{ label: lang === 'tr' ? 'Oklar' : 'Vec', active: showVectors, toggle: () => setShowVectors((v) => !v) }]
                  : []),
                ...(scene.physics === 'structural' || scene.physics === 'modal'
                  ? [{ label: lang === 'tr' ? 'Deforme' : 'Deform', active: showDeformed, toggle: () => setShowDeformed((v) => !v) }]
                  : []),
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={chip.toggle}
                  className={`px-2 py-0.5 rounded border font-semibold cursor-pointer transition ${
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

              {scene.physics === 'modal' && (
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
            </div>
          </div>

          {/* Interactive WebGL FEM Canvas */}
          <div className="flex-1 min-h-0 relative">
            <FemCanvas
              scene={scene}
              mesh={mesh}
              solution={solution}
              solveProgress={solveProgress}
              activeField={activeField}
              activeModeIdx={activeModeIdx}
              colormap={colormap}
              canvasColors={canvasColors}
              lang={lang}
              tool={tool}
              drawMaterial={drawMaterial}
              selectedShapeId={selectedShapeId}
              showHeatmap={showHeatmap}
              showMesh={showMesh}
              showContours={showContours}
              showVectors={showVectors}
              showDeformed={showDeformed}
              deformMultiplier={deformMultiplier}
              animateModal={animateModal}
              lineProbe={lineProbe}
              pointPins={pointPins}
              onRendererReady={setGpuRendererLabel}
              onSelectShape={(id) => {
                setSelectedShapeId(id);
                if (id) setLeftTab('objects');
              }}
              onUpdateShape={handleUpdateShape}
              onAddShape={handleAddShape}
              onUpdateLineProbe={setLineProbe}
              onAddPointPin={(x, y) =>
                setPointPins((prev) => [...prev, { id: `pin-${Date.now()}`, x, y }])
              }
            />
          </div>
        </main>

        {/* RIGHT INSPECTOR: Engineering Metrics, Modal Modes, 1D Cross-Section, Mesh Quality */}
        {!(showTextbook && textbookDock === 'dock-right') && (
        <aside
          className={`w-[292px] flex-shrink-0 border-l overflow-y-auto p-3 space-y-3 text-xs ${
            isLight ? 'bg-white border-slate-300' : 'bg-slate-900/95 border-slate-800'
          }`}
        >
          {/* Key Engineering Metrics Grid */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider opacity-70">
              <span>{lang === 'tr' ? 'Mühendislik Metrikleri' : 'Engineering Metrics'}</span>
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
                    <div className="text-[9.5px] font-mono opacity-55 mt-0.5 truncate">{m.subtext}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Modal Eigenfrequencies Picker (when physics === 'modal') */}
          {solution.physics === 'modal' && solution.modes && solution.modes.length > 0 && (
            <div
              className={`p-2.5 rounded-lg border space-y-1.5 ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/80 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-emerald-400">
                <span>{lang === 'tr' ? 'Doğal Titreşim Modları (f₁–f₆)' : 'Eigenmodes (f₁–f₆)'}</span>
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
                      className={`w-full px-2 py-1 rounded border flex items-center justify-between font-mono text-[11px] cursor-pointer transition ${
                        active
                          ? 'bg-sky-600 border-sky-500 text-white font-bold'
                          : isLight
                            ? 'bg-white border-slate-200 hover:bg-slate-100'
                            : 'bg-slate-900 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <span>Mode {mode.modeIndex}</span>
                      <span>{fStr}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Analytical Benchmark Note */}
          {scene.analyticalNoteEn && (
            <div
              className={`p-2.5 rounded-lg border text-[11px] leading-relaxed ${
                isLight
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-emerald-950/25 border-emerald-800/50 text-emerald-200'
              }`}
            >
              <div className="font-bold text-[10px] uppercase tracking-wider text-emerald-400 mb-0.5">
                {lang === 'tr' ? 'Analitik Doğrulama Referansı' : 'Analytical Benchmark'}
              </div>
              {lang === 'tr' ? scene.analyticalNoteTr : scene.analyticalNoteEn}
            </div>
          )}

          {/* 1D Cross-Section Plot A ── B */}
          <LinePlotPanel
            samples={lineSamples}
            fieldKey={activeField}
            unit={scene.unit}
            lang={lang}
            isLight={isLight}
          />

          {/* Mesh Quality & Solver Telemetry */}
          <div
            className={`p-2.5 rounded-lg border space-y-1.5 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/80 border-slate-800'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-bold">
              <Grid3X3 className="w-3.5 h-3.5 text-sky-400" />
              <span>{lang === 'tr' ? 'Ağ Kalitesi & Çözücü' : 'Mesh Quality & Solver'}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10.5px] font-mono">
              <span className="opacity-60">{lang === 'tr' ? 'Üçgenler' : 'Triangles'}:</span>
              <span className="text-right font-semibold">{mesh.stats.numTris}</span>
              <span className="opacity-60">{lang === 'tr' ? 'Düğümler / DOF' : 'Nodes / DOFs'}:</span>
              <span className="text-right font-semibold">
                {mesh.stats.numNodes} / {solution.dofs}
              </span>
              <span className="opacity-60">{lang === 'tr' ? 'Min İç Açı' : 'Min Angle'}:</span>
              <span className="text-right font-semibold text-emerald-400">
                {mesh.stats.minAngleDeg.toFixed(1)}°
              </span>
              <span className="opacity-60">{lang === 'tr' ? 'Ort. Kalite q' : 'Mean Quality q'}:</span>
              <span className="text-right font-semibold text-sky-400">
                {mesh.stats.meanQuality.toFixed(3)}
              </span>
            </div>
            <div className="text-[10px] font-mono opacity-65 pt-1 border-t border-slate-500/20 truncate">
              {solution.solverUsed}
            </div>
          </div>

          {/* Point Pins Clear Control */}
          {pointPins.length > 0 && (
            <div className="flex items-center justify-between text-[11px]">
              <span className="opacity-70 font-mono">
                {pointPins.length} {lang === 'tr' ? 'nokta probu' : 'point probe(s)'}
              </span>
              <button
                type="button"
                onClick={() => setPointPins([])}
                className="text-rose-400 hover:underline font-semibold cursor-pointer"
              >
                {lang === 'tr' ? 'Probları Temizle' : 'Clear Pins'}
              </button>
            </div>
          )}
        </aside>
        )}
      </div>
      )}

      {/* ====================================================================
          BOTTOM STATUS BAR
          ==================================================================== */}
      <footer
        className={`h-6 px-3 border-t flex items-center justify-between text-[10.5px] font-mono flex-shrink-0 ${
          isLight ? 'bg-slate-50 border-slate-300 text-slate-600' : 'bg-slate-950 border-slate-800 text-slate-400'
        }`}
      >
        <div className="flex items-center gap-3 truncate">
          {workspaceMode === '3d' ? (
            <>
              {status3D.active ? (
                <span className="text-sky-400 font-bold flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {Math.round(status3D.pct)}% · {status3D.stage}
                </span>
              ) : (
                <span className="text-emerald-400 font-bold">● Ready</span>
              )}
              <span className="inline-flex items-center gap-1 text-sky-400/90 font-semibold">
                <Cpu className="w-3 h-3" />
                {status3D.gpuLabel}
              </span>
              <span>{status3D.summary}</span>
            </>
          ) : (
            <>
              {solveProgress.active ? (
                <span className="text-sky-400 font-bold flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {Math.round(solveProgress.pct)}% · {lang === 'tr' ? solveProgress.stageTr : solveProgress.stageEn}
                </span>
              ) : (
                <span className="text-emerald-400 font-bold">● Ready</span>
              )}
              <span className="inline-flex items-center gap-1 text-sky-400/90 font-semibold">
                <Cpu className="w-3 h-3" />
                {gpuRendererLabel}
              </span>
              <span>
                {mesh.order} Delaunay · {mesh.stats.numTris} tris · {solution.dofs} DOFs ·{' '}
                {(mesh.stats.meshTimeMs + solution.solveTimeMs).toFixed(0)} ms
              </span>
            </>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-2.5 opacity-80">
          <span>EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0</span>
          <a
            href="https://github.com/baykalsarioglu/eeenhub-open-labs"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-400 hover:underline font-bold inline-flex items-center gap-0.5"
          >
            GitHub <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      </footer>

      {/* ====================================================================
          STUDIO MODALS & SIDE-BY-SIDE FEM 101 TEXTBOOK DRAWER
          ==================================================================== */}
      <WelcomeModal
        isOpen={showWelcome}
        onClose={closeWelcome}
        onPickPreset={(id) => {
          if (id === '__3d_mems__') {
            setWorkspaceMode('3d');
          } else {
            setWorkspaceMode('2d');
            loadPreset(id);
          }
        }}
        onOpenTextbook={(idx) => {
          setWorkspaceMode('2d');
          setTextbookChapter(idx ?? 0);
          setShowTextbook(true);
        }}
        isLight={isLight}
        lang={lang}
      />

      <ThemeModal
        isOpen={showThemeModal}
        onClose={() => setShowThemeModal(false)}
        themeId={themeId}
        canvasMode={canvasMode}
        isLight={isLight}
        lang={lang}
        onSelectTheme={setThemeId}
        onSelectCanvasMode={setCanvasMode}
      />

      <Viewport3DModal
        isOpen={show3DModal}
        onClose={() => setShow3DModal(false)}
        scene={scene}
        mesh={mesh}
        solution={solution}
        activeField={activeField}
        activeModeIdx={activeModeIdx}
        colormap={colormap}
        lang={lang}
        isLight={isLight}
      />

      <ConvergenceModal
        isOpen={showConvModal}
        onClose={() => setShowConvModal(false)}
        scene={scene}
        order={elementOrder}
        lang={lang}
        isLight={isLight}
      />

      <LabReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        title={lang === 'tr' ? activePreset.titleTr : activePreset.titleEn}
        scene={scene}
        mesh={mesh}
        solution={solution}
        activeField={activeField}
        activeModeIdx={activeModeIdx}
        lineSamples={lineSamples}
        lang={lang}
        isLight={isLight}
      />

      <TextbookModal
        isOpen={showTextbook}
        onClose={() => setShowTextbook(false)}
        activeChapterIdx={textbookChapter}
        onSelectChapter={setTextbookChapter}
        dockMode={textbookDock}
        onChangeDockMode={setTextbookDock}
        hasUnsavedEdits={hasUnsavedEdits}
        onLaunchPreset={(id) => loadPreset(id)}
        lang={lang}
        isLight={isLight}
      />
    </div>
  );
}
