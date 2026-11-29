import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Box,
  Calculator,
  Circle,
  CircuitBoard,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Github,
  GraduationCap,
  Grid,
  HelpCircle,
  Layers,
  MousePointer2,
  Palette,
  Pause,
  Play,
  Radio,
  Redo2,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  Square,
  StepForward,
  Sun,
  Moon,
  Trash2,
  Undo2,
  Upload,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import { DesignStudioPanel } from './components/DesignStudioPanel';
import { EmCanvas } from './components/EmCanvas';
import { LabGuidePanel } from './components/LabGuidePanel';
import { LabReportModal } from './components/LabReportModal';
import { PcbImportModal } from './components/PcbImportModal';
import { ProbeScopePanel } from './components/ProbeScopePanel';
import { RadiationPanel } from './components/RadiationPanel';
import { RfCalcModal } from './components/RfCalcModal';
import { SweepModal } from './components/SweepModal';
import { TextbookModal } from './components/TextbookModal';
import { ThemeModal } from './components/ThemeModal';
import { Viewport3DModal } from './components/Viewport3DModal';
import { VnaPanel } from './components/VnaPanel';
import { WelcomeModal } from './components/WelcomeModal';
import { MATERIAL_LIST, MATERIALS } from './data/materials';
import { EM_PRESETS } from './data/presets';
import {
  APP_THEMES,
  AppThemeId,
  CanvasSurfaceMode,
  EM_CANVAS_MODE_KEY,
  EM_THEME_STORAGE_KEY,
  getThemeDef,
  resolveEmCanvasColors,
  VLSI_THEME_FALLBACK_KEY,
} from './data/themes';
import { emWorkerClient, EmProgressState } from './engine/emWorkerClient';
import { ProjectJsonBundle } from './engine/exporters';
import { C0, Fdtd2DSolver } from './engine/fdtd2d';
import { computeNtffRadiationPattern } from './engine/ntff';
import { PcbCrosstalkSceneMeta } from './engine/pcbCrosstalk';
import { runVnaSweep2D } from './engine/rfAnalytics';
import {
  ColormapId,
  EditorTool,
  EmPort,
  EmPreset,
  EmProbe,
  EmShape,
  Fdtd3DResult,
  FieldQuantity,
  LabAction,
  LangMode,
  MaterialId,
  NtffBox,
  PhasedArrayConfig,
  PresetCategory,
  ProbeHistory,
  RadiationPatternResult,
  SimDomain,
  SubstrateStackup,
  ThemeMode,
  VnaSweepResult,
} from './types/em';

const clone = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));
const EM_SPLASH_SEEN_KEY = 'em-studio-splash-seen-v1.3.0';
const GITHUB_REPO_URL = 'https://github.com/baykalsarioglu/eeenhub-open-labs';

export default function App() {
  const initialPreset = EM_PRESETS[0]; // ESP32 2.4 GHz PCB Inverted-F Antenna (instant relatable WoW!)

  // UI Chrome & Layer-Safe Theme Engine (synced with EEENHUB Suite / VLSI Studio!)
  const [themeId, setThemeId] = useState<AppThemeId>(() => {
    try {
      const saved = localStorage.getItem(EM_THEME_STORAGE_KEY) || localStorage.getItem(VLSI_THEME_FALLBACK_KEY);
      if (saved && APP_THEMES.some((t) => t.id === saved)) return saved as AppThemeId;
    } catch {
      /* ignore */
    }
    return 'midnight';
  });
  const [canvasMode, setCanvasMode] = useState<CanvasSurfaceMode>(() => {
    try {
      const saved = localStorage.getItem(EM_CANVAS_MODE_KEY);
      if (saved === 'auto' || saved === 'black' || saved === 'paper') return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const [showThemeModal, setShowThemeModal] = useState(false);

  const activeThemeDef = useMemo(() => getThemeDef(themeId), [themeId]);
  const theme: ThemeMode = activeThemeDef.isLightUi ? 'light' : 'dark';
  const canvasColors = useMemo(() => resolveEmCanvasColors(themeId, canvasMode), [themeId, canvasMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeId);
    try {
      localStorage.setItem(EM_THEME_STORAGE_KEY, themeId);
    } catch {
      /* ignore */
    }
  }, [themeId]);

  useEffect(() => {
    try {
      localStorage.setItem(EM_CANVAS_MODE_KEY, canvasMode);
    } catch {
      /* ignore */
    }
  }, [canvasMode]);
  const [lang, setLang] = useState<LangMode>(() => {
    try {
      const saved = localStorage.getItem('eeenhub_lang_v2');
      if (saved === 'tr' || saved === 'en') return saved;
    } catch {
      /* ignore */
    }
    return 'en';
  });
  const [leftTab, setLeftTab] = useState<'presets' | 'model'>('presets');
  const [presetFilter, setPresetFilter] = useState<'all' | PresetCategory>('all');
  const [rightTab, setRightTab] = useState<'vna' | 'radiation' | 'scope' | 'design' | 'guide' | 'textbook'>('vna');

  // Active Scene & Physics State
  const [activePreset, setActivePreset] = useState<EmPreset>(initialPreset);
  const [isCustomScene, setIsCustomScene] = useState<boolean>(false);
  const [projectTitle, setProjectTitle] = useState<string>(initialPreset.title);
  const [domain, setDomain] = useState<SimDomain>(() => clone(initialPreset.domain));
  const [stackup, setStackup] = useState<SubstrateStackup>(() => clone(initialPreset.stackup));
  const [shapes, setShapes] = useState<EmShape[]>(() => clone(initialPreset.shapes));
  const [ports, setPorts] = useState<EmPort[]>(() => clone(initialPreset.ports));
  const [probes, setProbes] = useState<EmProbe[]>(() => clone(initialPreset.probes));
  const [ntffBox, setNtffBox] = useState<NtffBox>(() => clone(initialPreset.ntffBox));
  const [phasedArray, setPhasedArray] = useState<PhasedArrayConfig | undefined>(() =>
    initialPreset.phasedArray ? clone(initialPreset.phasedArray) : undefined
  );

  // Undo / Redo history for shapes
  const [history, setHistory] = useState<EmShape[][]>([]);
  const [future, setFuture] = useState<EmShape[][]>([]);

  // Editor & Display Controls
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [activeMaterial, setActiveMaterial] = useState<MaterialId>('copper');
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [fieldQuantity, setFieldQuantity] = useState<FieldQuantity>(initialPreset.defaultField || 'Ez');
  const [colormap, setColormap] = useState<ColormapId>(initialPreset.defaultColormap || 'rdbu');
  const [fieldGain, setFieldGain] = useState<number>(1.8);
  const [showGeometry, setShowGeometry] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showPml, setShowPml] = useState(true);

  // Simulation Playback State
  const [isRunning, setIsRunning] = useState(true);
  const [stepsPerFrame, setStepsPerFrame] = useState(3);
  const [renderTick, setRenderTick] = useState(0);
  const [simInfo, setSimInfo] = useState({ step: 0, timeNs: 0, ntffSamples: 0 });

  // Measured RF Results
  const [vna, setVna] = useState<VnaSweepResult | null>(null);
  const [isSweepingVna, setIsSweepingVna] = useState(false);
  const [vnaProgress, setVnaProgress] = useState<EmProgressState>({
    active: false,
    pct: 0,
    stageEn: '',
    stageTr: '',
  });
  const [rendererLabel, setRendererLabel] = useState<string>('WebGL2 GPU');
  const [radiation, setRadiation] = useState<RadiationPatternResult | null>(null);
  const [probeHistories, setProbeHistories] = useState<ProbeHistory[]>([]);
  const [result3D, setResult3D] = useState<Fdtd3DResult | null>(null);
  const [pcbCrosstalkMeta, setPcbCrosstalkMeta] = useState<PcbCrosstalkSceneMeta | null>(null);

  // Pro Modals
  const [show3DModal, setShow3DModal] = useState(false);
  const [autoRun3DFlag, setAutoRun3DFlag] = useState(false);
  const [showCalcModal, setShowCalcModal] = useState(false);
  const [showSweepModal, setShowSweepModal] = useState(false);
  const [showPcbImportModal, setShowPcbImportModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState<boolean>(() => {
    try {
      return localStorage.getItem(EM_SPLASH_SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const closeWelcomeModal = useCallback(() => {
    setShowWelcomeModal(false);
    try {
      localStorage.setItem(EM_SPLASH_SEEN_KEY, '1');
    } catch {
      /* ignore */
    }
  }, []);
  const [textbookMode, setTextbookMode] = useState<'docked' | 'full'>('docked');
  const [textbookChapterIdx, setTextbookChapterIdx] = useState(0);

  const lastDarkThemeRef = useRef<AppThemeId>(themeId === 'light-paper' ? 'dracula' : themeId);
  useEffect(() => {
    if (themeId !== 'light-paper') {
      lastDarkThemeRef.current = themeId;
    }
  }, [themeId]);

  const solverRef = useRef<Fdtd2DSolver | null>(null);
  const canvasExportRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const vnaJobIdRef = useRef<number>(0);
  const autoVnaTimerRef = useRef<number | null>(null);
  const isLight = theme === 'light';

  // Sync language preference with EEENHUB ecosystem
  const switchLang = (next: LangMode) => {
    setLang(next);
    try {
      localStorage.setItem('eeenhub_lang_v2', next);
    } catch {
      /* ignore */
    }
  };

  // Trigger calibrated 2D VNA S-parameter sweep in background Web Worker with live % progress
  const triggerVnaSweep = useCallback(
    (dom = domain, st = stackup, sh = shapes, pts = ports) => {
      if (autoVnaTimerRef.current !== null) {
        window.clearTimeout(autoVnaTimerRef.current);
        autoVnaTimerRef.current = null;
      }
      setIsSweepingVna(true);
      setVnaProgress({
        active: true,
        pct: 4,
        stageEn: 'VNA Broadband Sweep...',
        stageTr: 'VNA Genişbant Tarama...',
      });
      try {
        const { jobId, promise } = emWorkerClient.runVna(dom, st, sh, pts, 121, 640, (p) => {
          if (vnaJobIdRef.current === jobId) {
            setVnaProgress(p);
          }
        });
        vnaJobIdRef.current = jobId;
        promise
          .then((res) => {
            if (vnaJobIdRef.current !== jobId) return;
            setVna(res);
          })
          .catch(() => {
            if (vnaJobIdRef.current !== jobId) return;
            const res = runVnaSweep2D(dom, st, sh, pts, 121, 640);
            setVna(res);
          })
          .finally(() => {
            if (vnaJobIdRef.current !== jobId) return;
            setIsSweepingVna(false);
            setVnaProgress({ active: false, pct: 100, stageEn: '', stageTr: '' });
          });
      } catch {
        const res = runVnaSweep2D(dom, st, sh, pts, 121, 640);
        setVna(res);
        setIsSweepingVna(false);
        setVnaProgress({ active: false, pct: 100, stageEn: '', stageTr: '' });
      }
    },
    [domain, stackup, shapes, ports]
  );

  // Debounced auto-VNA sweep after interactive geometry / port / stackup edits
  const scheduleAutoVna = useCallback(
    (dom: SimDomain, st: SubstrateStackup, sh: EmShape[], pts: EmPort[]) => {
      if (autoVnaTimerRef.current !== null) {
        window.clearTimeout(autoVnaTimerRef.current);
      }
      autoVnaTimerRef.current = window.setTimeout(() => {
        autoVnaTimerRef.current = null;
        triggerVnaSweep(dom, st, sh, pts);
      }, 240);
    },
    [triggerVnaSweep]
  );

  // Rebuild FDTD 2D solver whenever domain / stackup / shapes / ports / probes / ntffBox changes
  const rebuildSolver = useCallback(
    (
      dom: SimDomain,
      st: SubstrateStackup,
      sh: EmShape[],
      pts: EmPort[],
      prs: EmProbe[],
      nBox: NtffBox,
      prewarmSteps = 85
    ) => {
      const solver = new Fdtd2DSolver(dom, st, sh, pts, prs, nBox);
      if (prewarmSteps > 0) {
        // Pre-warm waves so the canvas is IMMEDIATELY alive with radiating Maxwell waves ("ÇAAAT!" impact!)
        solver.step(prewarmSteps, true);
      }
      solverRef.current = solver;
      const snap = solver.getNtffSnapshot();
      setSimInfo({
        step: solver.stepCount,
        timeNs: solver.stepCount * solver.dt * 1e9,
        ntffSamples: snap.samples,
      });
      setProbeHistories(
        solver.probeCoords.map((pc) => ({
          probeId: pc.probe.id,
          name: pc.probe.name,
          color: pc.probe.color,
          timesNs: [...pc.timesNs],
          values: [...pc.history],
        }))
      );
      if (snap.samples >= 6) {
        const eff = st.enabled && st.materialId === 'fr4' ? 0.78 : 0.91;
        setRadiation(computeNtffRadiationPattern(snap, eff, st.enabled && st.hasGroundPlane));
      } else {
        setRadiation(null);
      }
      setRenderTick((t) => t + 1);
    },
    []
  );

  // Initial mount: pre-warm 2.4 GHz Patch Antenna AND auto-run VNA so the entire workbench is immediately alive!
  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    rebuildSolver(domain, stackup, shapes, ports, probes, ntffBox, 110);
    triggerVnaSweep(domain, stackup, shapes, ports);
  }, []);

  // Load any of the 15 presets cleanly
  const loadPreset = useCallback(
    (presetId: string) => {
      const p = EM_PRESETS.find((x) => x.id === presetId);
      if (!p) return;
      const d = clone(p.domain);
      const st = clone(p.stackup);
      const sh = clone(p.shapes);
      const pts = clone(p.ports);
      const prs = clone(p.probes);
      const nb = clone(p.ntffBox);
      const pa = p.phasedArray ? clone(p.phasedArray) : undefined;

      // Apply initial steering phases if Phased Array preset
      if (pa?.enabled) {
        const dPhi = -360 * pa.spacingLambda * Math.sin((pa.steeringDeg * Math.PI) / 180);
        pa.elementPortIds.forEach((pid, idx) => {
          const target = pts.find((pt) => pt.id === pid);
          if (target) target.phaseDeg = idx * dPhi;
        });
      }

      setActivePreset(p);
      setIsCustomScene(false);
      setPcbCrosstalkMeta(null);
      setProjectTitle(p.title);
      setDomain(d);
      setStackup(st);
      setShapes(sh);
      setPorts(pts);
      setProbes(prs);
      setNtffBox(nb);
      setPhasedArray(pa);
      setHistory([]);
      setFuture([]);
      setSelectedShapeId(null);
      setResult3D(null);
      setFieldQuantity(p.defaultField || 'Ez');
      setColormap(p.defaultColormap || 'rdbu');
      setIsRunning(true);

      rebuildSolver(d, st, sh, pts, prs, nb, 110);
      triggerVnaSweep(d, st, sh, pts);
    },
    [rebuildSolver, triggerVnaSweep]
  );

  // Live 60 FPS Animation Loop
  useEffect(() => {
    if (!isRunning) return;
    let rafId = 0;
    let frameCounter = 0;

    const tick = () => {
      const solver = solverRef.current;
      if (solver) {
        solver.step(stepsPerFrame, true);
        frameCounter++;
        setRenderTick((t) => t + 1);

        // Refresh UI telemetry, oscilloscope & NTFF polar pattern at ~8 Hz to keep React ultra-snappy
        if (frameCounter % 7 === 0) {
          const snap = solver.getNtffSnapshot();
          setSimInfo({
            step: solver.stepCount,
            timeNs: solver.stepCount * solver.dt * 1e9,
            ntffSamples: snap.samples,
          });
          setProbeHistories(
            solver.probeCoords.map((pc) => ({
              probeId: pc.probe.id,
              name: pc.probe.name,
              color: pc.probe.color,
              timesNs: [...pc.timesNs],
              values: [...pc.history],
            }))
          );
          if (snap.samples >= 6 && frameCounter % 21 === 0) {
            const eff = stackup.enabled && stackup.materialId === 'fr4' ? 0.78 : 0.91;
            setRadiation(computeNtffRadiationPattern(snap, eff, stackup.enabled && stackup.hasGroundPlane));
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning, stepsPerFrame, stackup]);

  // Live Frequency Change — cleanly resets stale wavefield so old & new wavelengths NEVER mix!
  const handleFreqChange = useCallback(
    (newFreqGHz: number) => {
      const clamped = Math.max(0.3, Math.min(40, Number(newFreqGHz.toFixed(2))));
      setDomain((prev) => {
        const next = { ...prev, freqGHz: clamped };
        if (solverRef.current) {
          solverRef.current.setFrequencyGHz(clamped);
          solverRef.current.resetFields();
          solverRef.current.step(40, false);
          setSimInfo({
            step: solverRef.current.stepCount,
            timeNs: solverRef.current.stepCount * solverRef.current.dt * 1e9,
            ntffSamples: 0,
          });
          setRenderTick((t) => t + 1);
        }
        return next;
      });
    },
    []
  );

  // Live Phased Array Beam Steering Change
  const handleSteeringChange = useCallback(
    (steeringDeg: number) => {
      if (!phasedArray?.enabled) return;
      const nextPa = { ...phasedArray, steeringDeg };
      setPhasedArray(nextPa);
      const dPhi = -360 * nextPa.spacingLambda * Math.sin((steeringDeg * Math.PI) / 180);
      const nextPorts = ports.map((p) => {
        const idx = nextPa.elementPortIds.indexOf(p.id);
        if (idx >= 0) return { ...p, phaseDeg: idx * dPhi };
        return p;
      });
      setPorts(nextPorts);
      if (solverRef.current) {
        solverRef.current.setPorts(nextPorts);
        solverRef.current.setFrequencyGHz(domain.freqGHz); // reset NTFF DFT so polar lobe updates immediately!
      }
    },
    [phasedArray, ports, domain.freqGHz]
  );

  // Shape CRUD with Undo/Redo & live material re-rasterization
  const pushHistory = (prevShapes: EmShape[]) => {
    setHistory((h) => [...h.slice(-24), clone(prevShapes)]);
    setFuture([]);
  };

  const handleAddShape = useCallback(
    (shape: EmShape) => {
      pushHistory(shapes);
      const next = [...shapes, shape];
      setShapes(next);
      setSelectedShapeId(shape.id);
      setResult3D(null);
      // Auto-reset FDTD fields & schedule VNA recalculation so the user never needs manual Reset!
      rebuildSolver(domain, stackup, next, ports, probes, ntffBox, 75);
      scheduleAutoVna(domain, stackup, next, ports);
    },
    [shapes, domain, stackup, ports, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  const handleUpdateShape = useCallback(
    (id: string, patch: Partial<EmShape>, commitHistory = true) => {
      if (commitHistory) pushHistory(shapes);
      const next = shapes.map((s) => {
        if (s.id !== id) return s;
        // If user switches material on an auto-named shape ("Cu Trace Cylinder" / "Cu Trace Rect" / "Cu Trace Ring"),
        // keep the default name aligned with the new material while preserving custom user names!
        let autoNamePatch: Partial<EmShape> = {};
        if (patch.materialId && patch.name === undefined) {
          const oldShort = MATERIALS[s.materialId]?.shortLabel;
          const newShort = MATERIALS[patch.materialId]?.shortLabel;
          if (oldShort && newShort && s.name.startsWith(`${oldShort} `)) {
            autoNamePatch = { name: `${newShort}${s.name.slice(oldShort.length)}` };
          }
        }
        return { ...s, ...patch, ...autoNamePatch };
      });
      setShapes(next);
      setResult3D(null);
      if (commitHistory) {
        // Committed move / resize / material change -> clean auto-reset + VNA update!
        rebuildSolver(domain, stackup, next, ports, probes, ntffBox, 75);
        scheduleAutoVna(domain, stackup, next, ports);
      } else if (solverRef.current) {
        // Live drag preview: fast in-place material re-rasterization
        solverRef.current.rasterizeMaterials(stackup, next);
      }
    },
    [shapes, domain, stackup, ports, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  const handleDeleteShape = useCallback(
    (id: string) => {
      pushHistory(shapes);
      const next = shapes.filter((s) => s.id !== id);
      setShapes(next);
      if (selectedShapeId === id) setSelectedShapeId(null);
      setResult3D(null);
      rebuildSolver(domain, stackup, next, ports, probes, ntffBox, 75);
      scheduleAutoVna(domain, stackup, next, ports);
    },
    [shapes, selectedShapeId, domain, stackup, ports, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  const handleDuplicateShape = useCallback(
    (id: string) => {
      const orig = shapes.find((s) => s.id === id);
      if (!orig) return;
      pushHistory(shapes);
      const copy: EmShape = {
        ...clone(orig),
        id: `sh-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: `${orig.name} (Copy)`,
        ...(orig.x !== undefined ? { x: orig.x + 6 } : {}),
        ...(orig.y !== undefined ? { y: orig.y + 6 } : {}),
        ...(orig.cx !== undefined ? { cx: orig.cx + 6 } : {}),
        ...(orig.cy !== undefined ? { cy: orig.cy + 6 } : {}),
        ...(orig.points ? { points: orig.points.map((pt) => ({ x: pt.x + 6, y: pt.y + 6 })) } : {}),
      };
      const next = [...shapes, copy];
      setShapes(next);
      setSelectedShapeId(copy.id);
      setResult3D(null);
      rebuildSolver(domain, stackup, next, ports, probes, ntffBox, 75);
      scheduleAutoVna(domain, stackup, next, ports);
    },
    [shapes, domain, stackup, ports, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setFuture((f) => [clone(shapes), ...f]);
    setHistory((h) => h.slice(0, -1));
    setShapes(prev);
    setResult3D(null);
    rebuildSolver(domain, stackup, prev, ports, probes, ntffBox, 75);
    scheduleAutoVna(domain, stackup, prev, ports);
  }, [history, shapes, domain, stackup, ports, probes, ntffBox, rebuildSolver, scheduleAutoVna]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setHistory((h) => [...h, clone(shapes)]);
    setFuture((f) => f.slice(1));
    setShapes(next);
    setResult3D(null);
    rebuildSolver(domain, stackup, next, ports, probes, ntffBox, 75);
    scheduleAutoVna(domain, stackup, next, ports);
  }, [future, shapes, domain, stackup, ports, probes, ntffBox, rebuildSolver, scheduleAutoVna]);

  const handleAddPort = useCallback(
    (port: EmPort) => {
      const next = [...ports, port];
      setPorts(next);
      setResult3D(null);
      rebuildSolver(domain, stackup, shapes, next, probes, ntffBox, 75);
      scheduleAutoVna(domain, stackup, shapes, next);
    },
    [ports, domain, stackup, shapes, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  // Move P1 & P2 cleanly onto the nearest copper traces inside the user's zoomed canvas view
  const handleMovePortsToView = useCallback(
    (vis: { x1: number; y1: number; x2: number; y2: number }) => {
      const vw = Math.max(2, vis.x2 - vis.x1);
      const vh = Math.max(2, vis.y2 - vis.y1);
      const cx = (vis.x1 + vis.x2) * 0.5;
      const cy = (vis.y1 + vis.y2) * 0.5;
      const dxCell = domain.widthMm / Math.max(40, domain.nx);
      const halfP = Number(Math.max(dxCell * 1.2, Math.min(2.0, Math.min(vw, vh) * 0.045)).toFixed(2));

      // Collect non-pour copper traces/pads inside the zoomed viewport
      const cands: Array<{ cx: number; cy: number; span: number; isTrace: boolean }> = [];
      for (const s of shapes) {
        if (s.visible === false || s.materialId !== 'copper' || s.id.startsWith('gbr-pour')) continue;
        let sx1 = 0, sy1 = 0, sx2 = 0, sy2 = 0;
        if (s.type === 'rect') {
          const x = s.x ?? 0, y = s.y ?? 0, w = s.w ?? 0, h = s.h ?? 0;
          sx1 = Math.min(x, x + w); sx2 = Math.max(x, x + w);
          sy1 = Math.min(y, y + h); sy2 = Math.max(y, y + h);
        } else if (s.type === 'circle' || s.type === 'ring') {
          const r = s.r ?? 0;
          sx1 = (s.cx ?? 0) - r; sx2 = (s.cx ?? 0) + r;
          sy1 = (s.cy ?? 0) - r; sy2 = (s.cy ?? 0) + r;
        } else if (s.type === 'polygon' && s.points && s.points.length >= 3) {
          sx1 = Infinity; sx2 = -Infinity; sy1 = Infinity; sy2 = -Infinity;
          for (const pt of s.points) {
            if (pt.x < sx1) sx1 = pt.x;
            if (pt.x > sx2) sx2 = pt.x;
            if (pt.y < sy1) sy1 = pt.y;
            if (pt.y > sy2) sy2 = pt.y;
          }
        } else {
          continue;
        }
        if (sx2 < vis.x1 || sx1 > vis.x2 || sy2 < vis.y1 || sy1 > vis.y2) continue;
        const scx = Math.max(vis.x1 + 1, Math.min(vis.x2 - 1, (sx1 + sx2) * 0.5));
        const scy = Math.max(vis.y1 + 1, Math.min(vis.y2 - 1, (sy1 + sy2) * 0.5));
        cands.push({ cx: scx, cy: scy, span: Math.hypot(sx2 - sx1, sy2 - sy1), isTrace: s.id.startsWith('gbr-tr') });
      }

      const traceCands = cands.filter((c) => c.isTrace);
      const pool = traceCands.length > 0 ? traceCands : cands;
      let p1x = Number((cx - vw * 0.14).toFixed(2));
      let p1y = Number(cy.toFixed(2));
      let p2x = Number((cx + vw * 0.14).toFixed(2));
      let p2y = Number(cy.toFixed(2));

      if (pool.length > 0) {
        // Snap P1 to the copper trace nearest the zoomed viewport center
        pool.sort((a, b) => Math.hypot(a.cx - cx, a.cy - cy) - Math.hypot(b.cx - cx, b.cy - cy));
        p1x = Number(pool[0].cx.toFixed(2));
        p1y = Number(pool[0].cy.toFixed(2));
        // Snap P2 to the nearest distinct neighboring copper trace (at least 0.5 mm away from P1)
        const minSep = Math.max(0.5, dxCell * 2.0);
        const neighbor = pool.find((c) => Math.hypot(c.cx - p1x, c.cy - p1y) >= minSep);
        if (neighbor) {
          p2x = Number(neighbor.cx.toFixed(2));
          p2y = Number(neighbor.cy.toFixed(2));
        } else {
          p2x = Number(Math.min(domain.widthMm - 2, p1x + Math.max(2, vw * 0.16)).toFixed(2));
          p2y = p1y;
        }
      }

      const nextPorts: EmPort[] =
        ports.length >= 2
          ? ports.map((p, idx) =>
              idx === 0
                ? { ...p, x1: p1x, y1: Number((p1y - halfP).toFixed(2)), x2: p1x, y2: Number((p1y + halfP).toFixed(2)) }
                : idx === 1
                ? { ...p, x1: p2x, y1: Number((p2y - halfP).toFixed(2)), x2: p2x, y2: Number((p2y + halfP).toFixed(2)) }
                : p
            )
          : [
              {
                id: 'p1',
                name: 'Port 1 (TX)',
                kind: 'line',
                x1: p1x,
                y1: Number((p1y - halfP).toFixed(2)),
                x2: p1x,
                y2: Number((p1y + halfP).toFixed(2)),
                active: true,
                portNumber: 1,
                z0: 50,
                amplitude: 1.0,
                phaseDeg: 0,
                waveform: 'cw',
                modeProfile: 'uniform',
              },
              {
                id: 'p2',
                name: 'Port 2 (RX)',
                kind: 'line',
                x1: p2x,
                y1: Number((p2y - halfP).toFixed(2)),
                x2: p2x,
                y2: Number((p2y + halfP).toFixed(2)),
                active: false,
                portNumber: 2,
                z0: 50,
                amplitude: 0,
                phaseDeg: 0,
                waveform: 'cw',
                modeProfile: 'uniform',
              },
            ];

      setPorts(nextPorts);
      setResult3D(null);
      rebuildSolver(domain, stackup, shapes, nextPorts, probes, ntffBox, 90);
      scheduleAutoVna(domain, stackup, shapes, nextPorts);
    },
    [ports, domain, stackup, shapes, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  const handleUpdatePort = useCallback(
    (id: string, patch: Partial<EmPort>, commit = true) => {
      const next = ports.map((p) => (p.id === id ? { ...p, ...patch } : p));
      setPorts(next);
      if (commit) {
        setResult3D(null);
        rebuildSolver(domain, stackup, shapes, next, probes, ntffBox, 75);
        scheduleAutoVna(domain, stackup, shapes, next);
      } else if (solverRef.current) {
        solverRef.current.setPorts(next);
        setRenderTick((t) => t + 1);
      }
    },
    [ports, domain, stackup, shapes, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  const handleUpdateProbe = useCallback(
    (id: string, patch: Partial<EmProbe>) => {
      const next = probes.map((pr) => (pr.id === id ? { ...pr, ...patch } : pr));
      setProbes(next);
      if (solverRef.current) {
        solverRef.current.setProbes(next);
        setRenderTick((t) => t + 1);
      }
    },
    [probes]
  );

  const handleDeletePort = useCallback(
    (id: string) => {
      if (ports.length <= 1) return;
      const next = ports.filter((p) => p.id !== id);
      setPorts(next);
      setResult3D(null);
      rebuildSolver(domain, stackup, shapes, next, probes, ntffBox, 75);
      scheduleAutoVna(domain, stackup, shapes, next);
    },
    [ports, domain, stackup, shapes, probes, ntffBox, rebuildSolver, scheduleAutoVna]
  );

  const handleLaunchBlankPcb = useCallback(() => {
    const blankDom: SimDomain = {
      widthMm: 100,
      heightMm: 80,
      nx: 180,
      ny: 144,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 2.45,
      fMinGHz: 1.5,
      fMaxGHz: 4.0,
      courant: 0.98,
    };
    const blankStack: SubstrateStackup = {
      enabled: true,
      materialId: 'fr4',
      thicknessMm: 1.6,
      copperThicknessUm: 35,
      hasGroundPlane: true,
    };
    const blankShapes: EmShape[] = [
      { id: 'sb-fr4', name: 'FR-4 PCB Substrate (1.6 mm)', type: 'rect', materialId: 'fr4', x: 14, y: 12, w: 72, h: 56, zBottomMm: 0, zTopMm: 1.6 },
      { id: 'sb-feed', name: '50 Ω Starter Microstrip Feed', type: 'rect', materialId: 'copper', x: 14, y: 38.5, w: 28, h: 3.05, zBottomMm: 1.6, zTopMm: 1.635 },
    ];
    const blankPorts: EmPort[] = [
      { id: 'p1', name: 'Port 1 (TX 50 Ω Feed)', kind: 'line', x1: 18, y1: 38.5, x2: 18, y2: 41.55, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ];
    const blankProbes: EmProbe[] = [
      { id: 'pr1', name: 'Board Center Probe', x: 58, y: 40, color: '#38bdf8' },
    ];
    const blankNtff: NtffBox = { enabled: true, x: 10, y: 10, w: 80, h: 60 };
    setIsCustomScene(true);
    setProjectTitle(lang === 'tr' ? 'Boş FR-4 50 Ω Çalışma Kartı (Sandbox)' : 'Blank FR-4 50 Ω Starter PCB Sandbox');
    setDomain(blankDom);
    setStackup(blankStack);
    setShapes(blankShapes);
    setPorts(blankPorts);
    setProbes(blankProbes);
    setNtffBox(blankNtff);
    setPhasedArray(undefined);
    setHistory([]);
    setFuture([]);
    setSelectedShapeId(null);
    setResult3D(null);
    setLeftTab('model');
    setFieldQuantity('Ez');
    setColormap('rdbu');
    setIsRunning(true);
    rebuildSolver(blankDom, blankStack, blankShapes, blankPorts, blankProbes, blankNtff, 80);
    triggerVnaSweep(blankDom, blankStack, blankShapes, blankPorts);
  }, [lang, rebuildSolver, triggerVnaSweep]);

  const handleLaunchEm101Ripple = useCallback(() => {
    const dom: SimDomain = {
      widthMm: 180,
      heightMm: 140,
      nx: 180,
      ny: 140,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 5.0,
      fMinGHz: 2.0,
      fMaxGHz: 12.0,
      courant: 0.98,
    };
    const st: SubstrateStackup = { enabled: false, materialId: 'air', thicknessMm: 1.6, copperThicknessUm: 35, hasGroundPlane: false };
    const pts: EmPort[] = [
      { id: 'p1', name: 'TX Wave Source', kind: 'point', x1: 90, y1: 70, x2: 90, y2: 70, active: true, portNumber: 1, z0: 50, amplitude: 1.2, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ];
    const prs: EmProbe[] = [
      { id: 'pr1', name: 'Wave Sensor', x: 135, y: 70, color: '#38bdf8' },
    ];
    const nBox: NtffBox = { enabled: false, x: 18, y: 18, w: 144, h: 104 };
    setIsCustomScene(true);
    setProjectTitle(lang === 'tr' ? 'EM 101: Boş Uzayda Tek Dalga (f₀ Sürgüsünü Oynat!)' : 'EM 101: Single Wave in Open Air (Slide f₀!)');
    setDomain(dom);
    setStackup(st);
    setShapes([]);
    setPorts(pts);
    setProbes(prs);
    setNtffBox(nBox);
    setPhasedArray(undefined);
    setHistory([]);
    setFuture([]);
    setSelectedShapeId(null);
    setResult3D(null);
    setVna(null);
    setRadiation(null);
    setActiveTool('measure');
    setFieldQuantity('Ez');
    setColormap('rdbu');
    setIsRunning(true);
    rebuildSolver(dom, st, [], pts, prs, nBox, 120);
  }, [lang, rebuildSolver]);

  const handleLaunchEm101Mirror = useCallback(() => {
    const dom: SimDomain = {
      widthMm: 200,
      heightMm: 150,
      nx: 200,
      ny: 150,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 6.5,
      fMinGHz: 3.0,
      fMaxGHz: 12.0,
      courant: 0.98,
    };
    const st: SubstrateStackup = { enabled: false, materialId: 'air', thicknessMm: 1.6, copperThicknessUm: 35, hasGroundPlane: false };
    const sh: EmShape[] = [
      { id: 'm101-metal', name: lang === 'tr' ? 'Metal Ayna (Sürükle!)' : 'Metal Mirror (Drag Me!)', type: 'rect', materialId: 'pec', x: 106, y: 24, w: 8, h: 46, zBottomMm: 0, zTopMm: 10 },
      { id: 'm101-glass', name: lang === 'tr' ? 'Cam / Dielektrik Blok (εr=3.9)' : 'Slow Glass Block (εr=3.9)', type: 'rect', materialId: 'glass', x: 100, y: 84, w: 46, h: 42, zBottomMm: 0, zTopMm: 10 },
    ];
    const pts: EmPort[] = [
      { id: 'p1', name: 'TX Source', kind: 'point', x1: 48, y1: 75, x2: 48, y2: 75, active: true, portNumber: 1, z0: 50, amplitude: 1.2, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ];
    const prs: EmProbe[] = [
      { id: 'pr1', name: 'Behind Metal (Shadow)', x: 148, y: 47, color: '#f59e0b' },
      { id: 'pr2', name: 'Inside Glass (Slowed)', x: 124, y: 105, color: '#22d3ee' },
    ];
    const nBox: NtffBox = { enabled: false, x: 18, y: 18, w: 164, h: 114 };
    setIsCustomScene(true);
    setProjectTitle(lang === 'tr' ? 'EM 101: Metal Ayna (Yansıma) & Cam Blok (Yavaşlama)' : 'EM 101: Metal Mirror (Reflect) & Glass Block (Slow)');
    setDomain(dom);
    setStackup(st);
    setShapes(sh);
    setPorts(pts);
    setProbes(prs);
    setNtffBox(nBox);
    setPhasedArray(undefined);
    setHistory([]);
    setFuture([]);
    setSelectedShapeId(null);
    setResult3D(null);
    setVna(null);
    setRadiation(null);
    setActiveTool('select');
    setFieldQuantity('Ez');
    setColormap('rdbu');
    setIsRunning(true);
    rebuildSolver(dom, st, sh, pts, prs, nBox, 145);
  }, [lang, rebuildSolver]);

  const handleAddProbe = useCallback(
    (probe: EmProbe) => {
      const next = [...probes, probe];
      setProbes(next);
      if (solverRef.current) solverRef.current.setProbes(next);
      setRightTab('scope');
    },
    [probes]
  );

  const handleRemoveProbe = useCallback(
    (id: string) => {
      const next = probes.filter((p) => p.id !== id);
      setProbes(next);
      if (solverRef.current) solverRef.current.setProbes(next);
    },
    [probes]
  );

  // Build synthesized patch antenna from RF Synthesizer PCell directly onto canvas!
  const handleBuildSynthesizedPatch = (scene: {
    title: string;
    domain: SimDomain;
    stackup: SubstrateStackup;
    shapes: EmShape[];
    ports: EmPort[];
  }) => {
    const newProbes: EmProbe[] = [
      { id: 'pr-syn-1', name: 'Radiating Edge', x: scene.domain.widthMm * 0.74, y: scene.domain.heightMm * 0.5, color: '#38bdf8' },
    ];
    const newNtff: NtffBox = {
      enabled: true,
      x: 12,
      y: 12,
      w: scene.domain.widthMm - 24,
      h: scene.domain.heightMm - 24,
    };
    setIsCustomScene(true);
    setProjectTitle(scene.title);
    setDomain(scene.domain);
    setStackup(scene.stackup);
    setShapes(scene.shapes);
    setPorts(scene.ports);
    setProbes(newProbes);
    setNtffBox(newNtff);
    setPhasedArray(undefined);
    setResult3D(null);
    setIsRunning(true);
    rebuildSolver(scene.domain, scene.stackup, scene.shapes, scene.ports, newProbes, newNtff, 110);
    triggerVnaSweep(scene.domain, scene.stackup, scene.shapes, scene.ports);
  };

  // Interactive Lab Guide action runner
  const handleLabAction = (action: LabAction) => {
    switch (action.actionType) {
      case 'setFreq':
        if (typeof action.value === 'number') {
          handleFreqChange(action.value);
          setIsRunning(true);
        }
        break;
      case 'setSteering':
        if (typeof action.value === 'number') {
          handleSteeringChange(action.value);
          setIsRunning(true);
        }
        break;
      case 'setField':
        if (typeof action.value === 'string') {
          setFieldQuantity(action.value as FieldQuantity);
          if (action.value === 'Intensity' || action.value === 'Poynting') setColormap('inferno');
          else if (action.value === 'Ez') setColormap('rdbu');
        }
        break;
      case 'runVna':
        setRightTab('vna');
        triggerVnaSweep();
        break;
      case 'open3d':
        setAutoRun3DFlag(false);
        setShow3DModal(true);
        break;
      case 'run3d':
        setAutoRun3DFlag(true);
        setShow3DModal(true);
        break;
      case 'openCalc':
        setShowCalcModal(true);
        break;
      case 'openSweep':
        setShowSweepModal(true);
        break;
      case 'setShapeVisible':
        if (action.shapeId !== undefined && action.visible !== undefined) {
          const nextShapes = shapes.map((s) =>
            s.id === action.shapeId ? { ...s, visible: action.visible } : s
          );
          setShapes(nextShapes);
          setResult3D(null);
          rebuildSolver(domain, stackup, nextShapes, ports, probes, ntffBox, 75);
          setIsRunning(true);
          triggerVnaSweep(domain, stackup, nextShapes, ports);
        }
        break;
    }
  };

  // Load saved JSON project
  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result)) as ProjectJsonBundle;
        if (data.format === 'eeenhub-em-studio-v1' && data.domain && data.shapes) {
          setProjectTitle(data.title || 'Imported EM Project');
          setDomain(data.domain);
          setStackup(data.stackup);
          setShapes(data.shapes);
          setPorts(data.ports || []);
          setProbes(data.probes || []);
          setNtffBox(data.ntffBox || { enabled: false, x: 15, y: 15, w: 60, h: 60 });
          setPhasedArray(undefined);
          setResult3D(null);
          rebuildSolver(data.domain, data.stackup, data.shapes, data.ports || [], data.probes || [], data.ntffBox, 90);
          triggerVnaSweep(data.domain, data.stackup, data.shapes, data.ports || []);
        }
      } catch {
        alert(lang === 'tr' ? 'Geçersiz proje JSON dosyası.' : 'Invalid EM Studio JSON project file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShow3DModal(false);
        setShowCalcModal(false);
        setShowSweepModal(false);
        setShowPcbImportModal(false);
        setShowReportModal(false);
        setShowWelcomeModal(false);
        setShowThemeModal(false);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsRunning((r) => !r);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedShapeId) {
        e.preventDefault();
        handleDeleteShape(selectedShapeId);
      } else if (!e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') setActiveTool('select');
        else if (k === 'r') setActiveTool('rect');
        else if (k === 'c') setActiveTool('circle');
        else if (k === 'o') setActiveTool('ring');
        else if (k === 'p') setActiveTool('port');
        else if (k === 'b') setActiveTool('probe');
        else if (k === 'm') setActiveTool('measure');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo, handleDeleteShape, selectedShapeId]);

  const filteredPresets = useMemo(
    () => (presetFilter === 'all' ? EM_PRESETS : EM_PRESETS.filter((p) => p.category === presetFilter)),
    [presetFilter]
  );

  const selectedShape = useMemo(
    () => shapes.find((s) => s.id === selectedShapeId) || null,
    [shapes, selectedShapeId]
  );

  const lambda0Mm = (C0 / (Math.max(domain.freqGHz, 0.1) * 1e9)) * 1000;

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${
        isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* Top Cardinal Academic Accent Line (EEENHUB Open Suite Signature) */}
      <div className="h-[3px] w-full bg-[#8c1515] flex-shrink-0" />

      {/* =====================================================================
          TOP WORKSTATION BAR (Brand + Transport + Frequency + Pro Tools + Suite)
          ===================================================================== */}
      <header
        className={`h-12 px-3 border-b flex items-center justify-between gap-2 flex-shrink-0 ${
          isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-800'
        }`}
      >
        {/* Brand & Suite Context */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="flex items-center gap-1.5 font-extrabold tracking-wider text-sm flex-shrink-0 whitespace-nowrap">
            <span className="w-2.5 h-2.5 bg-[#8c1515] inline-block flex-shrink-0" />
            <span>EM STUDIO</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 font-bold">
              v1.3.0
            </span>
          </div>
          <span className="hidden 2xl:inline-block h-4 w-[1px] bg-slate-500/30" />
          <div className="hidden 2xl:flex items-center gap-1.5 text-[11px] font-mono opacity-75 whitespace-nowrap">
            <a href="../" className="hover:text-sky-400 transition">EEENHUB</a>
            <span>/</span>
            <a href="../vlsi/" className="hover:text-sky-400 transition">VLSI</a>
            <span>/</span>
            <a href="../fem/" className="hover:text-sky-400 transition">FEM</a>
          </div>
        </div>

        {/* Center: Playback Transport & Live Frequency Tuner */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <div
            className={`flex items-center rounded-md border overflow-hidden ${
              isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900 border-slate-700'
            }`}
          >
            <button
              type="button"
              onClick={() => setIsRunning((r) => !r)}
              className={`px-2 py-1.5 text-xs font-bold flex items-center gap-1 cursor-pointer transition ${
                isRunning
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
              title="Play / Pause (Space)"
            >
              {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{isRunning ? (lang === 'tr' ? 'Duraklat' : 'Pause') : (lang === 'tr' ? 'Başlat' : 'Run')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsRunning(false);
                if (solverRef.current) {
                  solverRef.current.step(5, true);
                  setRenderTick((t) => t + 1);
                }
              }}
              className={`px-1.5 py-1.5 border-l cursor-pointer ${
                isLight ? 'border-slate-300 hover:bg-slate-200' : 'border-slate-700 hover:bg-slate-800'
              }`}
              title={lang === 'tr' ? '+5 Adım İlerle' : 'Step +5'}
            >
              <StepForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => rebuildSolver(domain, stackup, shapes, ports, probes, ntffBox, 0)}
              className={`px-1.5 py-1.5 border-l cursor-pointer ${
                isLight ? 'border-slate-300 hover:bg-slate-200' : 'border-slate-700 hover:bg-slate-800'
              }`}
              title={lang === 'tr' ? 'Alanları Sıfırla' : 'Reset Fields'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Live Frequency Tuner */}
          <div
            className={`hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md border ${
              isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900 border-slate-700'
            }`}
          >
            <span className="text-[10.5px] font-mono font-bold text-sky-500">f₀</span>
            <input
              type="range"
              min={domain.fMinGHz}
              max={domain.fMaxGHz}
              step={0.05}
              value={domain.freqGHz}
              onChange={(e) => handleFreqChange(Number(e.target.value))}
              className="w-16 2xl:w-24 accent-sky-500 cursor-pointer"
            />
            <span className="font-mono text-[11.5px] font-bold min-w-[58px] text-right whitespace-nowrap">
              {domain.freqGHz.toFixed(2)} GHz
            </span>
          </div>
        </div>

        {/* Right: Pro Engineering Modals + Utilities */}
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => setRightTab((cur) => (cur === 'design' ? 'vna' : 'design'))}
            className={`px-2 py-1.5 rounded text-xs font-semibold text-white flex items-center gap-1 shadow-sm cursor-pointer transition whitespace-nowrap ${
              rightTab === 'design'
                ? 'bg-indigo-500 ring-2 ring-indigo-300/80'
                : 'bg-indigo-600 hover:bg-indigo-500'
            }`}
            title={
              lang === 'tr'
                ? 'Etkileşimli Tasarım Görevleri: Örneği anla, sonra kendi antenini / kılavuzunu / merceğini tasarla ve FDTD ile doğrula!'
                : 'Interactive Design Labs: Understand a working example, then design your own antenna / waveguide / lens and verify with real FDTD!'
            }
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>{lang === 'tr' ? 'Tasarla' : 'Design'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (rightTab === 'textbook' && textbookMode === 'docked') {
                setRightTab('vna');
              } else {
                setTextbookMode('docked');
                setRightTab('textbook');
              }
            }}
            className={`px-2 py-1.5 rounded text-xs font-semibold text-white flex items-center gap-1 shadow-sm cursor-pointer transition whitespace-nowrap ${
              rightTab === 'textbook'
                ? 'bg-rose-600 ring-2 ring-rose-400/70'
                : 'bg-rose-700 hover:bg-rose-600'
            }`}
            title={
              lang === 'tr'
                ? '8 Bölümlü EM 101 Ders Kitabı (Simülasyon Yanında Açık Kalır!)'
                : '8-Chapter EM 101 Textbook (Stays Open Side-by-Side!)'
            }
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{lang === 'tr' ? 'Ders Kitabı' : 'Textbook'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRightTab('vna');
              triggerVnaSweep();
            }}
            className="px-2 py-1.5 rounded text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white flex items-center gap-1 shadow-sm cursor-pointer transition whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">VNA</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAutoRun3DFlag(false);
              setShow3DModal(true);
            }}
            className="px-2 py-1.5 rounded text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1 shadow-sm cursor-pointer transition whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{lang === 'tr' ? '3B' : '3D'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCalcModal(true)}
            className="px-2 py-1.5 rounded text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white flex items-center gap-1 shadow-sm cursor-pointer transition whitespace-nowrap"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{lang === 'tr' ? 'Sentez' : 'Synthesize'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSweepModal(true)}
            className="px-2 py-1.5 rounded text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 shadow-sm cursor-pointer transition whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{lang === 'tr' ? 'Tarama' : 'Sweep'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPcbImportModal(true)}
            className="px-2 py-1.5 rounded text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-white flex items-center gap-1 shadow-sm cursor-pointer transition whitespace-nowrap"
            title={lang === 'tr' ? 'KiCad / EasyEDA Gerber (.gtl/.gbr) veya SVG/PNG PCB İçe Aktar' : 'Import KiCad / EasyEDA Gerber (.gtl/.gbr) or SVG/PNG PCB'}
          >
            <CircuitBoard className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">PCB</span>
          </button>

          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            className={`px-2.5 py-1.5 rounded text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
              isLight
                ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">{lang === 'tr' ? 'Rapor' : 'Report'}</span>
          </button>

          <input ref={fileInputRef} type="file" accept=".json" onChange={handleImportJson} className="hidden" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`p-1.5 rounded border cursor-pointer ${
              isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
            }`}
            title={lang === 'tr' ? 'Proje Yükle (.json)' : 'Import Project (.json)'}
          >
            <Upload className="w-3.5 h-3.5" />
          </button>

          {/* EN / TR Switcher */}
          <div className="inline-flex rounded border border-slate-500/40 overflow-hidden text-[10.5px] font-mono">
            <button
              type="button"
              onClick={() => switchLang('en')}
              className={`px-1.5 py-1 font-bold cursor-pointer ${lang === 'en' ? 'bg-sky-600 text-white' : 'opacity-65 hover:opacity-100'}`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => switchLang('tr')}
              className={`px-1.5 py-1 font-bold cursor-pointer ${lang === 'tr' ? 'bg-sky-600 text-white' : 'opacity-65 hover:opacity-100'}`}
            >
              TR
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowThemeModal(true)}
            className={`px-2 py-1.5 rounded border flex items-center gap-1.5 cursor-pointer transition ${
              isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
            }`}
            title={lang === 'tr' ? `Tema: ${activeThemeDef.nameTr} (Dracula, Tokyo Night, vb.)` : `Theme: ${activeThemeDef.nameEn} (Dracula, Tokyo Night, etc.)`}
          >
            <Palette className="w-3.5 h-3.5 text-sky-400" />
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/30"
              style={{ backgroundColor: activeThemeDef.swatches[2] }}
            />
          </button>

          <button
            type="button"
            onClick={() =>
              setThemeId((cur) => (cur === 'light-paper' ? lastDarkThemeRef.current : 'light-paper'))
            }
            className={`p-1.5 rounded border cursor-pointer ${
              isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
            }`}
            title={lang === 'tr' ? 'Hızlı Açık / Koyu Geçişi' : 'Quick Light / Dark Toggle'}
          >
            {isLight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5 text-amber-400" />}
          </button>

          <button
            type="button"
            onClick={() => setShowWelcomeModal(true)}
            className={`p-1.5 rounded border cursor-pointer ${
              isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
            }`}
            title={lang === 'tr' ? 'Hızlı Başlangıç Rehberi' : 'Quick-Start Guide'}
          >
            <HelpCircle className="w-3.5 h-3.5 text-sky-500" />
          </button>
        </div>
      </header>

      {/* =====================================================================
          MAIN WORKSPACE: CAD RAIL + LEFT DOCK + CENTER CANVAS + RIGHT RF DOCK
          ===================================================================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* 1. Slim CAD Drawing Tool Rail */}
        <aside
          className={`w-11 border-r flex flex-col items-center py-2 gap-1 flex-shrink-0 ${
            isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900 border-slate-800'
          }`}
        >
          {[
            { id: 'select', icon: MousePointer2, tip: 'Select / Move / Pan (V)' },
            { id: 'rect', icon: Square, tip: 'Draw Rectangle (R)' },
            { id: 'circle', icon: Circle, tip: 'Draw Cylinder / Rod (C)' },
            { id: 'ring', icon: Radio, tip: 'Draw Split-Ring SRR (O)' },
            { id: 'port', icon: Zap, tip: 'Add Port / Source (P)' },
            { id: 'probe', icon: Crosshair, tip: 'Place Field Probe (B)' },
            { id: 'measure', icon: Ruler, tip: 'Ruler mm / λ₀ (M)' },
          ].map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id as EditorTool)}
                title={tool.tip}
                className={`w-8 h-8 rounded flex items-center justify-center cursor-pointer transition ${
                  active
                    ? 'bg-sky-600 text-white shadow'
                    : isLight
                    ? 'text-slate-600 hover:bg-slate-200'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}

          <div className="w-6 h-[1px] bg-slate-500/30 my-1" />

          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            title="Undo (Ctrl+Z)"
            className="w-8 h-8 rounded flex items-center justify-center disabled:opacity-30 hover:bg-slate-500/20 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={future.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            className="w-8 h-8 rounded flex items-center justify-center disabled:opacity-30 hover:bg-slate-500/20 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => selectedShapeId && handleDeleteShape(selectedShapeId)}
            disabled={!selectedShapeId}
            title="Delete Selected (Del)"
            className="w-8 h-8 rounded flex items-center justify-center disabled:opacity-30 hover:bg-red-500/20 text-red-400 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </aside>

        {/* 2. Left Dock: Guided EM Labs & Model Tree / Material Inspector */}
        <aside
          className={`w-[264px] border-r flex flex-col flex-shrink-0 overflow-hidden ${
            isLight ? 'bg-white border-slate-300' : 'bg-slate-900/95 border-slate-800'
          }`}
        >
          <div className={`flex border-b text-xs font-semibold ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
            <button
              type="button"
              onClick={() => setLeftTab('presets')}
              className={`flex-1 py-2 flex items-center justify-center gap-1.5 border-b-2 cursor-pointer ${
                leftTab === 'presets' ? 'border-sky-500 text-sky-500' : 'border-transparent opacity-65 hover:opacity-100'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              {lang === 'tr' ? `Deneyler (${EM_PRESETS.length})` : `EM Labs (${EM_PRESETS.length})`}
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('model')}
              className={`flex-1 py-2 flex items-center justify-center gap-1.5 border-b-2 cursor-pointer ${
                leftTab === 'model' ? 'border-sky-500 text-sky-500' : 'border-transparent opacity-65 hover:opacity-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {lang === 'tr' ? 'Model & Malzeme' : 'Model Tree'}
            </button>
          </div>

          {leftTab === 'presets' ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Prominent "Start Learning Here" Spotlight for Design Labs & EM 101 Textbook */}
              <div
                className={`p-2 border-b space-y-1.5 ${
                  isLight ? 'bg-indigo-50/60 border-slate-200' : 'bg-indigo-950/25 border-slate-800'
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 flex items-center justify-between">
                  <span>{lang === 'tr' ? '🎓 Konuyu Anlamak İçin Başlayın' : '🎓 New to EM? Start Here'}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRightTab('design')}
                    className={`p-1.5 rounded-lg border text-left transition cursor-pointer ${
                      rightTab === 'design'
                        ? 'bg-indigo-600 border-indigo-400 text-white shadow-sm'
                        : isLight
                        ? 'bg-white border-indigo-200 hover:border-indigo-400 text-slate-800'
                        : 'bg-slate-900/90 border-indigo-700/60 hover:border-indigo-400 text-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold text-[10.5px]">
                      <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{lang === 'tr' ? 'Tasarla (4)' : 'Design (4)'}</span>
                    </div>
                    <div className="text-[9.5px] opacity-75 truncate mt-0.5">
                      {lang === 'tr' ? 'Örnek + Görev' : 'Guided Labs'}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTextbookMode('docked');
                      setRightTab('textbook');
                    }}
                    className={`p-1.5 rounded-lg border text-left transition cursor-pointer ${
                      rightTab === 'textbook'
                        ? 'bg-rose-600 border-rose-400 text-white shadow-sm'
                        : isLight
                        ? 'bg-white border-rose-200 hover:border-rose-400 text-slate-800'
                        : 'bg-slate-900/90 border-rose-700/60 hover:border-rose-400 text-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold text-[10.5px]">
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{lang === 'tr' ? 'Kitap (8 Blm)' : 'EM 101 Book'}</span>
                    </div>
                    <div className="text-[9.5px] opacity-75 truncate mt-0.5">
                      {lang === 'tr' ? 'Sıfırdan Konu' : '8 Chapters'}
                    </div>
                  </button>
                </div>
              </div>

              {/* Category Filter Pills (Crisp 3x2 grid — zero awkward orphan wraps!) */}
              <div className="p-2 grid grid-cols-3 gap-1 border-b border-slate-500/20 text-[10px] font-semibold">
                {(
                  [
                    { id: 'all', label: lang === 'tr' ? 'Tümü' : 'All' },
                    { id: 'iot', label: 'IoT / GSM' },
                    { id: 'emc', label: 'SI / EMC' },
                    { id: 'antenna', label: lang === 'tr' ? 'Anten' : 'Antennas' },
                    { id: 'waveguide', label: lang === 'tr' ? 'Kılavuz' : 'RF / WG' },
                    { id: 'optics', label: lang === 'tr' ? 'Fotonik' : 'Optics' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setPresetFilter(cat.id)}
                    className={`py-1 rounded cursor-pointer transition text-center whitespace-nowrap ${
                      presetFilter === cat.id
                        ? 'bg-sky-600 text-white'
                        : isLight
                        ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Preset Cards */}
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {filteredPresets.map((p) => {
                  const isActive = !isCustomScene && activePreset.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => loadPreset(p.id)}
                      className={`w-full text-left p-2.5 rounded-lg border transition cursor-pointer ${
                        isActive
                          ? isLight
                            ? 'bg-sky-50 border-sky-400 shadow-sm'
                            : 'bg-sky-950/50 border-sky-500/70 shadow-sm'
                          : isLight
                          ? 'bg-slate-50/70 hover:bg-slate-100 border-slate-200'
                          : 'bg-slate-900/50 hover:bg-slate-800/80 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500">
                          {p.badge}
                        </span>
                        <span className="text-[9.5px] font-mono opacity-60">{p.domain.polarization}</span>
                      </div>
                      <div className="font-bold text-[11.5px] leading-snug">
                        {lang === 'tr' ? p.titleTr : p.title}
                      </div>
                      <p className="text-[10.5px] opacity-70 line-clamp-2 mt-0.5 leading-relaxed">
                        {lang === 'tr' ? p.summaryTr : p.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-xs">
              {/* Drawing Material Palette */}
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-65 mb-1.5">
                  {lang === 'tr' ? 'Çizim Malzemesi' : 'Active Draw Material'}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {MATERIAL_LIST.filter((m) => m.id !== 'air').map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMaterial(m.id)}
                      className={`px-2 py-1 rounded border text-left text-[10.5px] flex items-center gap-1.5 cursor-pointer ${
                        activeMaterial === m.id
                          ? 'border-sky-500 bg-sky-500/15 font-bold'
                          : isLight
                          ? 'border-slate-200 hover:bg-slate-100'
                          : 'border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0 border border-white/20" style={{ backgroundColor: m.color3D }} />
                      <span className="truncate">{m.shortLabel}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Selected Shape Numerical Inspector */}
              {selectedShape && (
                <div className={`p-2.5 rounded-lg border space-y-2 ${isLight ? 'bg-sky-50/70 border-sky-300' : 'bg-sky-950/30 border-sky-800'}`}>
                  <div className="flex items-center justify-between gap-1.5">
                    <input
                      type="text"
                      value={selectedShape.name}
                      onChange={(e) => handleUpdateShape(selectedShape.id, { name: e.target.value }, false)}
                      className={`flex-1 min-w-0 px-1.5 py-0.5 rounded border font-bold text-[11px] text-sky-400 ${
                        isLight ? 'bg-white border-sky-200 text-sky-700' : 'bg-slate-900 border-sky-800/80'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => handleDuplicateShape(selectedShape.id)}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title={lang === 'tr' ? 'Kopyala' : 'Duplicate'}
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteShape(selectedShape.id)}
                      className="text-red-400 hover:text-red-300 cursor-pointer"
                      title={lang === 'tr' ? 'Sil' : 'Delete'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div>
                    <label className="block text-[10px] opacity-70 mb-0.5">{lang === 'tr' ? 'Malzeme' : 'Material'}</label>
                    <select
                      value={selectedShape.materialId}
                      onChange={(e) =>
                        handleUpdateShape(selectedShape.id, {
                          materialId: e.target.value as MaterialId,
                          customEpsR: undefined,
                          customSigma: undefined,
                        })
                      }
                      className={`w-full px-2 py-1 rounded border text-[11px] font-mono ${isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'}`}
                    >
                      {MATERIAL_LIST.map((m) => (
                        <option key={m.id} value={m.id}>
                          {lang === 'tr' ? m.nameTr : m.name} {m.isPec ? '(Metal)' : `(εr=${m.epsR})`}
                        </option>
                      ))}
                    </select>
                  </div>
                  {!MATERIALS[selectedShape.materialId]?.isPec && (
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                      <div>
                        <label className="block text-[9.5px] opacity-65">
                          εr (n={Math.sqrt(Math.max(1, selectedShape.customEpsR ?? MATERIALS[selectedShape.materialId]?.epsR ?? 1)).toFixed(2)})
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="100"
                          step="0.1"
                          value={selectedShape.customEpsR ?? MATERIALS[selectedShape.materialId]?.epsR ?? 1}
                          onChange={(e) =>
                            handleUpdateShape(selectedShape.id, {
                              customEpsR: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                            })
                          }
                          className={`w-full px-1.5 py-1 rounded border ${isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'}`}
                        />
                      </div>
                      <div>
                        <label className="block text-[9.5px] opacity-65">σ (S/m)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={selectedShape.customSigma ?? MATERIALS[selectedShape.materialId]?.sigma ?? 0}
                          onChange={(e) =>
                            handleUpdateShape(selectedShape.id, {
                              customSigma: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className={`w-full px-1.5 py-1 rounded border ${isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'}`}
                        />
                      </div>
                    </div>
                  )}
                  {selectedShape.type === 'rect' && (
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                      {(['x', 'y', 'w', 'h'] as const).map((field) => (
                        <div key={field}>
                          <label className="block text-[9.5px] opacity-65 uppercase">{field} (mm)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={selectedShape[field] ?? 0}
                            onChange={(e) => handleUpdateShape(selectedShape.id, { [field]: Number(e.target.value) })}
                            className={`w-full px-1.5 py-1 rounded border ${isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'}`}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  {(selectedShape.type === 'circle' || selectedShape.type === 'ring') && (
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                      {(['cx', 'cy', 'r'] as const).map((field) => (
                        <div key={field}>
                          <label className="block text-[9.5px] opacity-65 uppercase">{field} (mm)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={selectedShape[field] ?? 0}
                            onChange={(e) => handleUpdateShape(selectedShape.id, { [field]: Number(e.target.value) })}
                            className={`w-full px-1.5 py-1 rounded border ${isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'}`}
                          />
                        </div>
                      ))}
                      {selectedShape.type === 'ring' && (
                        <div>
                          <label className="block text-[9.5px] opacity-65 uppercase">Gap Angle°</label>
                          <input
                            type="number"
                            step="15"
                            value={selectedShape.gapAngleDeg ?? 0}
                            onChange={(e) => handleUpdateShape(selectedShape.id, { gapAngleDeg: Number(e.target.value) })}
                            className={`w-full px-1.5 py-1 rounded border ${isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'}`}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* PCB Stackup & Ground (GND) Card */}
              <div className={`p-2.5 rounded-lg border space-y-2 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-70">
                    {lang === 'tr' ? 'PCB Stackup & GND' : 'PCB Stackup & GND'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTextbookChapterIdx(2);
                      setTextbookMode('docked');
                      setRightTab('textbook');
                    }}
                    className="text-[10px] font-semibold text-sky-400 hover:underline cursor-pointer"
                  >
                    {lang === 'tr' ? 'GND Nasıl? (Böl. 3)' : 'How GND? (Ch 3)'}
                  </button>
                </div>
                <label className="flex items-center justify-between gap-2 text-[11px] cursor-pointer">
                  <span className="font-semibold">
                    {lang === 'tr' ? 'Planar PCB (Alt GND Düzlemi)' : 'Planar PCB (Bottom GND)'}
                  </span>
                  <input
                    type="checkbox"
                    checked={stackup.enabled}
                    onChange={(e) => {
                      const nextSt = { ...stackup, enabled: e.target.checked, hasGroundPlane: e.target.checked };
                      setStackup(nextSt);
                      rebuildSolver(domain, nextSt, shapes, ports, probes, ntffBox, 75);
                      scheduleAutoVna(domain, nextSt, shapes, ports);
                    }}
                    className="accent-sky-500 cursor-pointer"
                  />
                </label>
                {stackup.enabled && (
                  <div className="space-y-1.5">
                    <select
                      value={stackup.materialId}
                      onChange={(e) => {
                        const nextSt = { ...stackup, materialId: e.target.value as MaterialId };
                        setStackup(nextSt);
                        rebuildSolver(domain, nextSt, shapes, ports, probes, ntffBox, 75);
                        scheduleAutoVna(domain, nextSt, shapes, ports);
                      }}
                      className={`w-full px-1.5 py-1 rounded border font-mono text-[10.5px] ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                    >
                      <option value="fr4">FR-4 (εr=4.4, tanδ=0.02)</option>
                      <option value="ro4003c">Rogers RO4003C (εr=3.55)</option>
                      <option value="rt5880">RT/duroid 5880 (εr=2.2)</option>
                      <option value="alumina">Alumina Ceramic (εr=9.8)</option>
                    </select>
                    <p className="text-[10px] opacity-65 leading-snug">
                      {lang === 'tr'
                        ? 'Cu Trace = sinyal yolu · PEC/GND = alt GND’ye via/kalkan (V=0)'
                        : 'Cu Trace = signal · PEC/GND = via/shield short to GND (V=0)'}
                    </p>
                  </div>
                )}
              </div>

              {/* Ports & RF Feeds Inspector (TX Driven Source vs 50 Ω RX Load) */}
              <div className={`p-2.5 rounded-lg border space-y-2 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-70">
                    {lang === 'tr' ? `Portlar & Besleme (${ports.length})` : `Ports & RF Feeds (${ports.length})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTool('port')}
                    className="text-[10px] font-semibold text-sky-400 hover:underline cursor-pointer"
                  >
                    + {lang === 'tr' ? 'Port Ekle (P)' : 'Add Port (P)'}
                  </button>
                </div>
                <p className="text-[9.5px] opacity-65 leading-snug">
                  {lang === 'tr'
                    ? '💡 Tuvalde P1/P2 veya ⊕ Probu fareyle sürükleyip taşıyabilir, çift tıklayıp adlandırabilirsiniz.'
                    : '💡 Drag any Port (P1/P2) or Probe (⊕) directly on the canvas, or double-click it to rename.'}
                </p>
                <div className="space-y-1.5">
                  {ports.map((pt) => (
                    <div
                      key={pt.id}
                      className={`p-2 rounded border text-[10.5px] space-y-1.5 ${
                        isLight ? 'bg-white border-slate-200' : 'bg-slate-950/70 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-bold text-sky-400 shrink-0">P{pt.portNumber}</span>
                        <input
                          type="text"
                          aria-label={`Port P${pt.portNumber} name`}
                          value={pt.name}
                          onChange={(e) => handleUpdatePort(pt.id, { name: e.target.value }, false)}
                          className={`flex-1 min-w-0 px-1.5 py-0.5 rounded border text-[10.5px] font-semibold bg-transparent focus:outline-none focus:border-sky-500 ${
                            isLight ? 'border-slate-200' : 'border-slate-800'
                          }`}
                        />
                        {ports.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeletePort(pt.id)}
                            className="text-red-400 hover:text-red-300 cursor-pointer"
                            title={lang === 'tr' ? 'Portu Sil' : 'Delete Port'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdatePort(pt.id, { active: !pt.active })}
                          className={`flex-1 py-0.5 px-1.5 rounded font-mono text-[10px] font-bold cursor-pointer transition ${
                            pt.active
                              ? 'bg-red-600/20 border border-red-500/50 text-red-400'
                              : 'bg-cyan-600/20 border border-cyan-500/50 text-cyan-400'
                          }`}
                        >
                          {pt.active
                            ? lang === 'tr'
                              ? 'TX Kaynak (Aktif)'
                              : 'TX Driven Source'
                            : lang === 'tr'
                            ? 'RX / 50 Ω Yük'
                            : 'RX / 50 Ω Load'}
                        </button>
                        <div className="flex items-center gap-1 font-mono text-[10px]">
                          <span className="opacity-60">φ</span>
                          <input
                            type="number"
                            step="15"
                            value={Math.round(pt.phaseDeg)}
                            onChange={(e) => handleUpdatePort(pt.id, { phaseDeg: Number(e.target.value) })}
                            className={`w-12 px-1 py-0.5 rounded border text-right ${
                              isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                            }`}
                          />
                          <span className="opacity-60">°</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Domain & Polarization Controls */}
              <div className={`p-2.5 rounded-lg border space-y-2 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
                <div className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-65">
                  {lang === 'tr' ? 'Çözücü Ayarları' : 'Solver Configuration'}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="block text-[10px] opacity-70 mb-0.5">Polarization</label>
                    <select
                      value={domain.polarization}
                      onChange={(e) => {
                        const nextDom = { ...domain, polarization: e.target.value as 'TMz' | 'TEz' };
                        setDomain(nextDom);
                        rebuildSolver(nextDom, stackup, shapes, ports, probes, ntffBox, 75);
                        scheduleAutoVna(nextDom, stackup, shapes, ports);
                      }}
                      className={`w-full px-1.5 py-1 rounded border font-mono text-[11px] ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                    >
                      <option value="TMz">TMz (Ez, Hx, Hy)</option>
                      <option value="TEz">TEz (Hz, Ex, Ey)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] opacity-70 mb-0.5">Boundary</label>
                    <select
                      value={domain.boundary}
                      onChange={(e) => {
                        const nextDom = { ...domain, boundary: e.target.value as 'CPML' | 'PEC' | 'PMC' };
                        setDomain(nextDom);
                        rebuildSolver(nextDom, stackup, shapes, ports, probes, ntffBox, 75);
                        scheduleAutoVna(nextDom, stackup, shapes, ports);
                      }}
                      className={`w-full px-1.5 py-1 rounded border font-mono text-[11px] ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
                    >
                      <option value="CPML">CPML Absorber</option>
                      <option value="PEC">PEC Metal Box</option>
                      <option value="PMC">PMC Magnetic</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Geometry Objects List */}
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-65 mb-1.5">
                  {lang === 'tr' ? `Geometri Nesneleri (${shapes.length})` : `Geometry Objects (${shapes.length})`}
                </div>
                <div className="space-y-1 max-h-56 overflow-y-auto">
                  {shapes.slice(0, 30).map((s) => {
                    const mat = MATERIALS[s.materialId] || MATERIALS.air;
                    return (
                      <div
                        key={s.id}
                        onClick={() => setSelectedShapeId(s.id)}
                        className={`flex items-center justify-between px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                          selectedShapeId === s.id
                            ? 'border-sky-500 bg-sky-500/15'
                            : isLight
                            ? 'border-slate-200 hover:bg-slate-100'
                            : 'border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: mat.color3D }} />
                          <span className="truncate">{s.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUpdateShape(s.id, { visible: s.visible === false ? true : false });
                          }}
                          className="opacity-60 hover:opacity-100 cursor-pointer"
                        >
                          {s.visible === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    );
                  })}
                  {shapes.length > 30 && (
                    <div className="text-[10px] font-mono opacity-60 text-center py-1">
                      + {shapes.length - 30} lattice elements
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </aside>

        {/* 3. Center Full-Wave Maxwell Canvas & Field Ribbon */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Field Visualization Control Ribbon */}
          <div
            className={`px-3 py-1.5 border-b flex items-center justify-between gap-2 flex-wrap text-[11px] flex-shrink-0 ${
              isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900 border-slate-800'
            }`}
          >
            {/* Field Quantity Pills */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'Ez', label: domain.polarization === 'TMz' ? 'Ez' : 'Hz' },
                  { id: 'E_mag', label: '|E|' },
                  { id: 'H_mag', label: '|H|' },
                  { id: 'Poynting', label: 'Poynting |S|' },
                  { id: 'Intensity', label: 'RMS |E|' },
                  { id: 'dB', label: 'dB' },
                ] as Array<{ id: FieldQuantity; label: string }>
              ).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setFieldQuantity(q.id);
                    if (q.id === 'Ez') setColormap('rdbu');
                    else if (colormap === 'rdbu') setColormap('turbo');
                  }}
                  className={`px-2 py-0.5 rounded font-mono font-semibold cursor-pointer transition ${
                    fieldQuantity === q.id
                      ? 'bg-sky-600 text-white'
                      : isLight
                      ? 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                      : 'bg-slate-900 border border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* Colormap, Gain & Layer Switches */}
            <div className="flex items-center gap-2.5 font-mono">
              <select
                value={colormap}
                onChange={(e) => setColormap(e.target.value as ColormapId)}
                className={`px-1.5 py-0.5 rounded border text-[11px] ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                }`}
              >
                <option value="rdbu">RdBu (Wave)</option>
                <option value="turbo">Turbo (RF)</option>
                <option value="inferno">Inferno</option>
                <option value="viridis">Viridis</option>
                <option value="plasma">Plasma</option>
              </select>

              <div className="flex items-center gap-1">
                <span className="opacity-65">Gain</span>
                <input
                  type="range"
                  min={0.4}
                  max={6.0}
                  step={0.1}
                  value={fieldGain}
                  onChange={(e) => setFieldGain(Number(e.target.value))}
                  className="w-16 accent-sky-500 cursor-pointer"
                />
              </div>

              <div className="hidden sm:flex items-center gap-1">
                <span className="opacity-65">Speed</span>
                <select
                  value={stepsPerFrame}
                  onChange={(e) => setStepsPerFrame(Number(e.target.value))}
                  className={`px-1 py-0.5 rounded border text-[11px] ${
                    isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                  }`}
                >
                  <option value={1}>1×</option>
                  <option value={3}>3×</option>
                  <option value={6}>6×</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setShowGrid((g) => !g)}
                className={`p-1 rounded border cursor-pointer ${
                  showGrid ? 'border-sky-500/60 text-sky-500' : 'border-slate-600/40 opacity-50'
                }`}
                title="Toggle mm Grid"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowGeometry((g) => !g)}
                className={`p-1 rounded border cursor-pointer ${
                  showGeometry ? 'border-amber-500/60 text-amber-500' : 'border-slate-600/40 opacity-50'
                }`}
                title="Toggle Geometry Overlay"
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowPml((p) => !p)}
                className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                  showPml ? 'border-slate-500 text-slate-300' : 'border-slate-700 opacity-45'
                }`}
                title="Toggle CPML Border"
              >
                PML
              </button>
            </div>
          </div>

          {/* Instant Contextual Material & Shape Property Bar (Visible immediately on shape select OR draw tool!) */}
          {(selectedShape || activeTool === 'rect' || activeTool === 'circle' || activeTool === 'ring') && (
            <div
              className={`px-2.5 py-1.5 border-b flex items-center justify-between gap-2 flex-wrap text-[11px] flex-shrink-0 ${
                isLight
                  ? 'bg-sky-50/95 border-sky-200 text-slate-800'
                  : 'bg-sky-950/45 border-sky-800/70 text-slate-100'
              }`}
            >
              {selectedShape ? (
                <>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="w-3 h-3 rounded-sm border border-white/40 flex-shrink-0"
                      style={{ backgroundColor: MATERIALS[selectedShape.materialId]?.color3D || '#94a3b8' }}
                    />
                    <input
                      type="text"
                      value={selectedShape.name}
                      onChange={(e) => handleUpdateShape(selectedShape.id, { name: e.target.value }, false)}
                      aria-label={lang === 'tr' ? 'Seçili şekil adı' : 'Selected shape name'}
                      className={`w-28 px-1.5 py-0.5 rounded border font-semibold text-[11px] ${
                        isLight ? 'bg-white border-sky-300 text-slate-900' : 'bg-slate-900 border-sky-700/70 text-sky-200'
                      }`}
                    />

                    {/* 1-Click Quick Material Pills */}
                    <div className="flex items-center gap-1 flex-wrap">
                      {(
                        [
                          { id: 'copper', label: lang === 'tr' ? 'Bakır' : 'Cu' },
                          { id: 'pec', label: 'PEC' },
                          { id: 'glass', label: lang === 'tr' ? 'Cam 3.9' : 'Glass 3.9' },
                          { id: 'fr4', label: 'FR-4' },
                          { id: 'silicon', label: 'Si 11.9' },
                          { id: 'air', label: lang === 'tr' ? 'Hava' : 'Air' },
                          { id: 'absorber', label: lang === 'tr' ? 'Soğurucu' : 'Absorb' },
                        ] as Array<{ id: MaterialId; label: string }>
                      ).map((qm) => {
                        const matDef = MATERIALS[qm.id];
                        const isCur = selectedShape.materialId === qm.id;
                        return (
                          <button
                            key={qm.id}
                            type="button"
                            onClick={() =>
                              handleUpdateShape(selectedShape.id, {
                                materialId: qm.id,
                                customEpsR: undefined,
                                customSigma: undefined,
                              })
                            }
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer transition ${
                              isCur
                                ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                                : isLight
                                ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                                : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
                            }`}
                            title={lang === 'tr' ? matDef.descriptionTr : matDef.description}
                          >
                            <span
                              className="w-2 h-2 rounded-full border border-white/30"
                              style={{ backgroundColor: matDef.color3D }}
                            />
                            {qm.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Full Material Selector (All 11 Materials) */}
                    <select
                      value={selectedShape.materialId}
                      onChange={(e) =>
                        handleUpdateShape(selectedShape.id, {
                          materialId: e.target.value as MaterialId,
                          customEpsR: undefined,
                          customSigma: undefined,
                        })
                      }
                      aria-label={lang === 'tr' ? 'Tüm malzemeler' : 'All materials'}
                      className={`px-1.5 py-0.5 rounded border font-mono text-[10.5px] cursor-pointer ${
                        isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                      }`}
                    >
                      {MATERIAL_LIST.map((m) => (
                        <option key={m.id} value={m.id}>
                          {lang === 'tr' ? m.nameTr : m.name} {m.isPec ? '(Metal)' : `(εr=${m.epsR})`}
                        </option>
                      ))}
                    </select>

                    {/* Live Custom Dielectric Constant εr (for any non-PEC shape) */}
                    {!MATERIALS[selectedShape.materialId]?.isPec && (
                      <label className="flex items-center gap-1 font-mono text-[10.5px]">
                        <span className="opacity-75 font-bold">εr</span>
                        <input
                          type="number"
                          min="1"
                          max="100"
                          step="0.2"
                          value={selectedShape.customEpsR ?? MATERIALS[selectedShape.materialId]?.epsR ?? 1}
                          onChange={(e) =>
                            handleUpdateShape(selectedShape.id, {
                              customEpsR: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                            })
                          }
                          className={`w-14 px-1 py-0.5 rounded border text-center ${
                            isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                          }`}
                          title={`n = √εr = ${Math.sqrt(Math.max(1, selectedShape.customEpsR ?? MATERIALS[selectedShape.materialId]?.epsR ?? 1)).toFixed(2)}`}
                        />
                      </label>
                    )}

                    {/* Quick Geometry Dimension Controls */}
                    {(selectedShape.type === 'circle' || selectedShape.type === 'ring') && (
                      <label className="flex items-center gap-1 font-mono text-[10.5px]">
                        <span className="opacity-75">r</span>
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={Number((selectedShape.r ?? 4).toFixed(1))}
                          onChange={(e) =>
                            handleUpdateShape(selectedShape.id, {
                              r: Math.max(0.5, Number(e.target.value) || 0.5),
                            })
                          }
                          className={`w-14 px-1 py-0.5 rounded border text-center ${
                            isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                          }`}
                        />
                        <span className="opacity-60 text-[9.5px]">mm</span>
                      </label>
                    )}
                    {selectedShape.type === 'rect' && (
                      <div className="flex items-center gap-1 font-mono text-[10.5px]">
                        <span className="opacity-75">W</span>
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={Number((selectedShape.w ?? 10).toFixed(1))}
                          onChange={(e) =>
                            handleUpdateShape(selectedShape.id, {
                              w: Math.max(0.5, Number(e.target.value) || 0.5),
                            })
                          }
                          className={`w-12 px-1 py-0.5 rounded border text-center ${
                            isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                          }`}
                        />
                        <span className="opacity-75">×H</span>
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={Number((selectedShape.h ?? 10).toFixed(1))}
                          onChange={(e) =>
                            handleUpdateShape(selectedShape.id, {
                              h: Math.max(0.5, Number(e.target.value) || 0.5),
                            })
                          }
                          className={`w-12 px-1 py-0.5 rounded border text-center ${
                            isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                          }`}
                        />
                      </div>
                    )}
                  </div>

                  {/* Quick Actions: Hide, Duplicate, Delete, Deselect */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateShape(selectedShape.id, {
                          visible: selectedShape.visible === false ? true : false,
                        })
                      }
                      className={`p-1 rounded border cursor-pointer ${
                        isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
                      }`}
                      title={lang === 'tr' ? 'Göster / Gizle' : 'Show / Hide'}
                    >
                      {selectedShape.visible === false ? <EyeOff className="w-3.5 h-3.5 opacity-60" /> : <Eye className="w-3.5 h-3.5 text-sky-400" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateShape(selectedShape.id)}
                      className={`p-1 rounded border cursor-pointer ${
                        isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
                      }`}
                      title={lang === 'tr' ? 'Şekli Kopyala' : 'Duplicate Shape'}
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteShape(selectedShape.id)}
                      className="p-1 rounded border border-red-500/40 bg-red-500/15 hover:bg-red-500/25 text-red-400 cursor-pointer"
                      title={lang === 'tr' ? 'Sil (Del)' : 'Delete (Del)'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedShapeId(null)}
                      className="p-1 rounded hover:bg-slate-500/20 opacity-70 hover:opacity-100 cursor-pointer"
                      title={lang === 'tr' ? 'Seçimi Kaldır' : 'Deselect'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                /* Active Drawing Tool Material Selector (before drawing!) */
                <div className="flex items-center gap-2 flex-wrap w-full">
                  <span className="font-bold text-sky-400 whitespace-nowrap">
                    {lang === 'tr'
                      ? `Çizim Malzemesi (${activeTool === 'circle' ? 'Daire' : activeTool === 'ring' ? 'Halka' : 'Dikdörtgen'}):`
                      : `Draw ${activeTool === 'circle' ? 'Circle' : activeTool === 'ring' ? 'Split-Ring' : 'Rectangle'} as:`}
                  </span>
                  <div className="flex items-center gap-1 flex-wrap">
                    {(
                      [
                        { id: 'copper', label: lang === 'tr' ? 'Bakır (Metal)' : 'Cu (Metal)' },
                        { id: 'pec', label: 'PEC/GND' },
                        { id: 'glass', label: lang === 'tr' ? 'Cam Lens (εr=3.9)' : 'Glass (εr=3.9)' },
                        { id: 'fr4', label: 'FR-4 (4.4)' },
                        { id: 'silicon', label: 'Si (11.9)' },
                        { id: 'air', label: lang === 'tr' ? 'Hava Boşluğu' : 'Air Cutout' },
                        { id: 'absorber', label: lang === 'tr' ? 'RF Soğurucu' : 'Absorber' },
                      ] as Array<{ id: MaterialId; label: string }>
                    ).map((qm) => {
                      const matDef = MATERIALS[qm.id];
                      return (
                        <button
                          key={qm.id}
                          type="button"
                          onClick={() => setActiveMaterial(qm.id)}
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer transition ${
                            activeMaterial === qm.id
                              ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                              : isLight
                              ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                              : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full border border-white/30"
                            style={{ backgroundColor: matDef.color3D }}
                          />
                          {qm.label}
                        </button>
                      );
                    })}
                  </div>
                  <select
                    value={activeMaterial}
                    onChange={(e) => setActiveMaterial(e.target.value as MaterialId)}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10.5px] cursor-pointer ${
                      isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                    }`}
                  >
                    {MATERIAL_LIST.map((m) => (
                      <option key={m.id} value={m.id}>
                        {lang === 'tr' ? m.nameTr : m.name} {m.isPec ? '(Metal)' : `(εr=${m.epsR})`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Interactive 2D Full-Wave Canvas */}
          <EmCanvas
            solverRef={solverRef}
            renderTick={renderTick}
            domain={domain}
            isPlanar={stackup.enabled}
            shapes={shapes}
            ports={ports}
            probes={probes}
            ntffBox={ntffBox}
            phasedArray={phasedArray}
            quickActions={
              isCustomScene
                ? []
                : activePreset.labGuide.experiments
                    .map((ex) => ex.action)
                    .filter(
                      (a): a is LabAction =>
                        Boolean(a) &&
                        ((a!.actionType === 'setShapeVisible' && a!.visible === true) || a!.actionType === 'setFreq')
                    )
                    .slice(0, 3)
            }
            onQuickAction={handleLabAction}
            activeTool={activeTool}
            activeMaterial={activeMaterial}
            selectedShapeId={selectedShapeId}
            fieldQuantity={fieldQuantity}
            colormap={colormap}
            fieldGain={fieldGain}
            showGeometry={showGeometry}
            showGrid={showGrid}
            showPml={showPml}
            theme={theme}
            canvasColors={canvasColors}
            lang={lang}
            onSelectShape={setSelectedShapeId}
            onAddShape={handleAddShape}
            onUpdateShape={handleUpdateShape}
            onAddPort={handleAddPort}
            onUpdatePort={handleUpdatePort}
            onAddProbe={handleAddProbe}
            onUpdateProbe={handleUpdateProbe}
            onMovePortsToView={handleMovePortsToView}
            onSteeringChange={handleSteeringChange}
            canvasExportRef={canvasExportRef}
            vnaProgress={vnaProgress}
            onRendererReady={setRendererLabel}
          />
        </main>

        {/* 4. Right RF Instrument & Live Side-by-Side Textbook Dock */}
        <aside
          className={`${
            rightTab === 'textbook' && textbookMode === 'docked' ? 'w-[408px] xl:w-[438px]' : 'w-[348px]'
          } border-l flex flex-col flex-shrink-0 overflow-hidden transition-[width] duration-150 ${
            isLight ? 'bg-white border-slate-300' : 'bg-slate-900/95 border-slate-800'
          }`}
        >
          <div className={`grid grid-cols-6 border-b text-[10px] font-semibold ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
            {[
              { id: 'vna', icon: Activity, label: 'VNA' },
              { id: 'radiation', icon: Radio, label: lang === 'tr' ? 'Işıma' : 'Pattern' },
              { id: 'scope', icon: Waves, label: lang === 'tr' ? 'Prob' : 'Scope' },
              { id: 'design', icon: GraduationCap, label: lang === 'tr' ? 'Tasarla' : 'Design' },
              { id: 'guide', icon: Layers, label: lang === 'tr' ? 'Deney' : 'Lab' },
              { id: 'textbook', icon: BookOpen, label: lang === 'tr' ? 'Kitap' : 'Book' },
            ].map((t) => {
              const Icon = t.icon;
              const isBook = t.id === 'textbook';
              const isDesign = t.id === 'design';
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (isBook) setTextbookMode('docked');
                    setRightTab(t.id as typeof rightTab);
                  }}
                  className={`py-2 px-0.5 flex flex-col items-center justify-center gap-0.5 border-b-2 cursor-pointer transition ${
                    rightTab === t.id
                      ? isBook
                        ? 'border-rose-500 text-rose-400'
                        : isDesign
                        ? 'border-indigo-500 text-indigo-400'
                        : 'border-sky-500 text-sky-500'
                      : 'border-transparent opacity-65 hover:opacity-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {rightTab === 'vna' && (
              <VnaPanel
                vna={vna}
                isSweeping={isSweepingVna}
                operatingFreqGHz={domain.freqGHz}
                projectTitle={projectTitle}
                ports={ports}
                probes={probes}
                theme={theme}
                lang={lang}
                onRunSweep={() => triggerVnaSweep()}
                onSelectFreq={handleFreqChange}
                onOpenScopeTab={() => setRightTab('scope')}
                onOpenLabTab={() => setRightTab('guide')}
                pcbMeta={pcbCrosstalkMeta}
                onOpenPcbInspector={() => setShowPcbImportModal(true)}
              />
            )}
            {rightTab === 'design' && (
              <DesignStudioPanel
                theme={theme}
                lang={lang}
                onLoadScene={(sc) => {
                  setIsCustomScene(true);
                  setPcbCrosstalkMeta(null);
                  setProjectTitle(sc.title);
                  setDomain(sc.domain);
                  setStackup(sc.stackup);
                  setShapes(sc.shapes);
                  setPorts(sc.ports);
                  setProbes(sc.probes);
                  setNtffBox(sc.ntffBox);
                  setPhasedArray(undefined);
                  setHistory([]);
                  setFuture([]);
                  setSelectedShapeId(null);
                  setResult3D(null);
                  setFieldQuantity(sc.defaultField || 'Ez');
                  setColormap(sc.defaultField === 'E_mag' ? 'turbo' : 'rdbu');
                  setIsRunning(true);
                  rebuildSolver(sc.domain, sc.stackup, sc.shapes, sc.ports, sc.probes, sc.ntffBox, 110);
                  scheduleAutoVna(sc.domain, sc.stackup, sc.shapes, sc.ports);
                }}
              />
            )}
            {rightTab === 'radiation' && (
              <RadiationPanel
                radiation={radiation}
                ntffSamples={simInfo.ntffSamples}
                theme={theme}
                lang={lang}
                onRefresh={() => {
                  if (solverRef.current) {
                    const snap = solverRef.current.getNtffSnapshot();
                    const eff = stackup.enabled && stackup.materialId === 'fr4' ? 0.78 : 0.91;
                    setRadiation(computeNtffRadiationPattern(snap, eff, stackup.enabled && stackup.hasGroundPlane));
                  }
                }}
                onOpen3D={() => {
                  setAutoRun3DFlag(false);
                  setShow3DModal(true);
                }}
              />
            )}
            {rightTab === 'scope' && (
              <ProbeScopePanel
                histories={probeHistories}
                theme={theme}
                lang={lang}
                onRemoveProbe={handleRemoveProbe}
                onRenameProbe={(id, name) => handleUpdateProbe(id, { name })}
                onOpenVnaTab={() => setRightTab('vna')}
              />
            )}
            {rightTab === 'guide' && (
              <LabGuidePanel
                preset={activePreset}
                theme={theme}
                lang={lang}
                onAction={handleLabAction}
                onLaunchBlankPcb={handleLaunchBlankPcb}
              />
            )}
            {rightTab === 'textbook' && textbookMode === 'docked' && (
              <TextbookModal
                isOpen={true}
                mode="docked"
                chapterIdx={textbookChapterIdx}
                onChangeChapter={setTextbookChapterIdx}
                onToggleMode={() => setTextbookMode('full')}
                onClose={() => setRightTab('vna')}
                onLaunchLab={(targetId) => {
                  if (targetId === '__pcb_import__') {
                    setShowPcbImportModal(true);
                  } else if (targetId === '__rf_calc__') {
                    setShowCalcModal(true);
                  } else if (targetId === '__blank_pcb__') {
                    handleLaunchBlankPcb();
                  } else if (targetId === '__em101_ripple__') {
                    handleLaunchEm101Ripple();
                  } else if (targetId === '__em101_mirror__') {
                    handleLaunchEm101Mirror();
                  } else {
                    loadPreset(targetId);
                  }
                }}
                theme={theme}
                lang={lang}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Unified Full-Width EEENHUB Status Footer Strip (zero clipping at 1440px!) */}
      <footer
        className={`h-7 px-3 border-t flex items-center justify-between gap-3 text-[10.5px] font-mono flex-shrink-0 ${
          isLight ? 'bg-white border-slate-300 text-slate-600' : 'bg-slate-900 border-slate-800 text-slate-400'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 overflow-hidden">
          <span className="font-bold text-sky-500 truncate max-w-[290px]">{projectTitle}</span>
          <span className="flex-shrink-0">λ₀={lambda0Mm.toFixed(1)}mm</span>
          <span className="flex-shrink-0 hidden md:inline">Δx={(domain.widthMm / domain.nx).toFixed(2)}mm</span>
          <span className="flex-shrink-0">Step {simInfo.step}</span>
          <span className="text-emerald-500 font-semibold flex-shrink-0">
            {isRunning ? '● LIVE' : '❚❚ PAUSED'}
          </span>
          <span className="px-1.5 py-0.2 rounded bg-sky-500/15 border border-sky-500/30 text-sky-400 font-bold flex-shrink-0">
            {rendererLabel}
          </span>
        </div>
        <div className="flex items-center gap-2.5 flex-shrink-0 pl-2 border-l border-slate-500/25 whitespace-nowrap">
          <span className="opacity-85 hidden lg:inline">
            EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0
          </span>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-sky-400 hover:underline font-bold"
            title="EEENHUB Open Labs on GitHub"
          >
            <Github className="w-3 h-3" />
            GitHub
          </a>
        </div>
      </footer>

      {/* =====================================================================
          PROFESSIONAL ENGINEERING MODALS
          ===================================================================== */}
      <Viewport3DModal
        isOpen={show3DModal}
        onClose={() => setShow3DModal(false)}
        domain={domain}
        stackup={stackup}
        shapes={shapes}
        ports={ports}
        isRadiatingDesign={ntffBox.enabled}
        solver2D={solverRef.current}
        renderTick={renderTick}
        radiation2D={radiation}
        result3D={result3D}
        onResult3D={setResult3D}
        onApply3DVna={(vna3d, rad3d) => {
          setVna(vna3d);
          setRadiation(rad3d);
          setRightTab('vna');
        }}
        autoRun3D={autoRun3DFlag}
        theme={theme}
        lang={lang}
      />

      <RfCalcModal
        isOpen={showCalcModal}
        onClose={() => setShowCalcModal(false)}
        theme={theme}
        lang={lang}
        onBuildSynthesizedPatch={handleBuildSynthesizedPatch}
      />

      <SweepModal
        isOpen={showSweepModal}
        onClose={() => setShowSweepModal(false)}
        domain={domain}
        stackup={stackup}
        shapes={shapes}
        ports={ports}
        theme={theme}
        lang={lang}
        onApplyOptimizedShape={(shapeId, patch) => {
          handleUpdateShape(shapeId, patch, true);
        }}
      />

      <PcbImportModal
        isOpen={showPcbImportModal}
        onClose={() => setShowPcbImportModal(false)}
        theme={theme}
        lang={lang}
        onImportScene={(scene) => {
          setIsCustomScene(true);
          setPcbCrosstalkMeta(scene.pcbMeta ?? null);
          setProjectTitle(scene.title);
          setRightTab('vna');
          setDomain(scene.domain);
          setStackup(scene.stackup);
          setShapes(scene.shapes);
          setPorts(scene.ports);
          setProbes(scene.probes);
          setNtffBox(scene.ntffBox);
          setPhasedArray(undefined);
          setHistory([]);
          setFuture([]);
          setSelectedShapeId(null);
          setResult3D(null);
          // Launch PCB crosstalk hotspots directly in glowing RMS |E| (Inferno) coupling mode!
          setFieldQuantity(scene.pcbMeta?.hotspot ? 'Intensity' : 'Ez');
          setColormap(scene.pcbMeta?.hotspot ? 'inferno' : 'rdbu');
          setIsRunning(true);
          rebuildSolver(scene.domain, scene.stackup, scene.shapes, scene.ports, scene.probes, scene.ntffBox, 110);
          triggerVnaSweep(scene.domain, scene.stackup, scene.shapes, scene.ports);
        }}
      />

      <LabReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        title={projectTitle}
        domain={domain}
        stackup={stackup}
        shapes={shapes}
        ports={ports}
        probes={probes}
        ntffBox={ntffBox}
        vna={vna}
        radiation={radiation}
        canvasExportRef={canvasExportRef}
        theme={theme}
        lang={lang}
      />

      <WelcomeModal
        isOpen={showWelcomeModal}
        onClose={closeWelcomeModal}
        onPickPreset={loadPreset}
        onOpenTextbook={(ch = 0) => {
          setTextbookChapterIdx(ch);
          setTextbookMode('docked');
          setRightTab('textbook');
        }}
        onOpenDesignStudio={() => {
          setRightTab('design');
        }}
        theme={theme}
        lang={lang}
      />

      <TextbookModal
        isOpen={rightTab === 'textbook' && textbookMode === 'full'}
        mode="full"
        chapterIdx={textbookChapterIdx}
        onChangeChapter={setTextbookChapterIdx}
        onToggleMode={() => setTextbookMode('docked')}
        onClose={() => setTextbookMode('docked')}
        onLaunchLab={(targetId) => {
          if (targetId === '__pcb_import__') {
            setShowPcbImportModal(true);
          } else if (targetId === '__rf_calc__') {
            setShowCalcModal(true);
          } else if (targetId === '__blank_pcb__') {
            handleLaunchBlankPcb();
          } else if (targetId === '__em101_ripple__') {
            handleLaunchEm101Ripple();
          } else if (targetId === '__em101_mirror__') {
            handleLaunchEm101Mirror();
          } else {
            loadPreset(targetId);
          }
        }}
        theme={theme}
        lang={lang}
      />

      <ThemeModal
        isOpen={showThemeModal}
        onClose={() => setShowThemeModal(false)}
        themeId={themeId}
        canvasMode={canvasMode}
        uiThemeMode={theme}
        lang={lang}
        onSelectTheme={setThemeId}
        onSelectCanvasMode={setCanvasMode}
      />
    </div>
  );
}
