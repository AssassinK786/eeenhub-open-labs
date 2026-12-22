import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Cpu,
  Crosshair,
  Download,
  Eye,
  FileCode2,
  Gauge,
  HelpCircle,
  Loader2,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Table,
  Terminal,
  TrendingUp,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ExtractedMosfet,
  ExtractedNet,
  ExtractedPassive,
  Language,
  TechFile,
} from '../types/vlsi';
import {
  AnalogMnaOptions,
  AnalogPassive,
  DcOpResult,
  DcSweepResult,
  PinStimulusConfig,
  StimulusKind,
  TranIntegrationMethod,
  TranProgressInfo,
  TranSimResult,
  classifyCircuitNets,
  detectAnalogTestbenchPreset,
  extractCoupledPexReport,
  generateSpiceTruthTable,
  parsePwlSpec,
  runMonteCarloMismatch,
  runPvtCornerAnalysis,
  runSpiceAcBodeAnalysis,
  runSpiceDcSweep,
  runSpiceTransientAsync,
  solveAnalogDcOp,
} from '../engine/spiceSimulator';
import {
  runSpiceNoiseAnalysis,
  runSpiceRfNetworkAnalysis,
} from '../engine/rfNoiseEngine';
import { FreqSweepBar, NoiseSimView, SParamView, ZParamView } from './RfNoiseSimViews';
import { GmIdLabView } from './GmIdLabView';
import { PinStimulusEditor } from './PinStimulusEditor';
import { SpiceSimGuideModal } from './SpiceSimGuideModal';
import { InteractivePlotSurface } from './InteractivePlotSurface';
import { Bsim4Corner } from '../engine/bsim4Models';
import { ImportedSpiceSources } from '../engine/lvsEngine';
import {
  CompiledVectorCycle,
  compileDigitalVectorProgram,
  generateDefaultVectorProgram,
  groupSignalBuses,
  isBilgiCpu4Interface,
  sampleCycleExecutionTrace,
} from '../engine/digitalVectorEngine';
import {
  FULL_SCOPE_VIEW,
  ScopeViewWindow,
  applyYViewRange,
  formatShortFreqTick,
  generateLogFreqTicks,
  getScopePanFracX,
  getScopeZoomFactorX,
  isScopeZoomed,
  setScopeZoomX,
} from '../engine/scopeViewport';
import {
  NgspiceAcBodeResult,
  NgspiceDcSweepResult,
  NgspiceMonteCarloResult,
  NgspiceNoiseResult,
  NgspicePvtResult,
  NgspiceRfNetworkResult,
  NgspiceTranResult,
} from '../engine/ngspiceCore';
import { isNgspiceAbortedError, ngspiceClient, NgspiceStatusEvent } from '../engine/ngspiceClient';

export type SpiceAnalysisMode =
  | 'tran'
  | 'dc'
  | 'ac'
  | 'sparam'
  | 'zparam'
  | 'noise'
  | 'pvt'
  | 'mc'
  | 'op'
  | 'gmid';

export type SpiceEngineMode = 'fast' | 'ngspice';

interface SpiceSimTabProps {
  lang: Language;
  cellName: string;
  mosfets: ExtractedMosfet[];
  nets: ExtractedNet[];
  passives?: ExtractedPassive[];
  tech: TechFile;
  vddVoltage: number;
  simInputMap: Record<string, boolean>;
  onToggleSimInput: (netName: string) => void;
  highlightedNetId: string | null;
  highlightedMosfetId: string | null;
  onSelectNet: (netId: string | null) => void;
  onSelectMosfet: (mosfetId: string | null) => void;
  requestedModeSignal?: { mode: SpiceAnalysisMode; nonce: number; autoSync?: boolean } | null;
  /** Optional SPICE bias/AC/current sources parsed from an uploaded or pasted .cir/.sp deck */
  importedSpiceSourcesSignal?: { sources: ImportedSpiceSources; nonce: number } | null;
  /** Exact live layout/PDK/VDD circuit signature so ANY geometry edit immediately invalidates Replay & marks layout dirty */
  circuitSignature?: string;
  /** True while 3D Explorer / 3D Silicon Stack / heavy full-screen modal is open — stops/suspends background simulations */
  suspendSimulations?: boolean;
  /** Live DC OP Back-Annotation overlay toggle on Layout Canvas */
  annotateOpOnLayout?: boolean;
  onToggleAnnotateOpOnLayout?: () => void;
  onLatestOpResult?: (op: DcOpResult | null) => void;
  /** Live Replay SPICE on Silicon synchronization hooks */
  isSiliconReplayActive?: boolean;
  /** Optional inter-net coupling capacitors (Analog Sense C_c PEX injection) */
  couplingCaps?: Array<{ netA: string; netB: string; capFf: number }>;
  siliconReplayTimeNs?: number | null;
  onStartSiliconReplay?: (payload: {
    tran: TranSimResult;
    engineLabel: string;
    vdd: number;
    circuitSignature: string;
    programCycles?: CompiledVectorCycle[];
  }) => void;
  onStopSiliconReplay?: () => void;
  onSeekSiliconReplayTimeNs?: (timeNs: number) => void;
  onLatestTranResult?: (
    payload: {
      tran: TranSimResult;
      engineLabel: string;
      vdd: number;
      circuitSignature: string;
      programCycles?: CompiledVectorCycle[];
    } | null
  ) => void;
}

const TRACE_COLORS = [
  '#38bdf8', // sky-400
  '#34d399', // emerald-400
  '#fbbf24', // amber-400
  '#f472b6', // pink-400
  '#a78bfa', // violet-400
  '#fb7185', // rose-400
  '#2dd4bf', // teal-400
  '#facc15', // yellow-400
];

interface SimCircuitSnapshot {
  mosfets: ExtractedMosfet[];
  nets: ExtractedNet[];
  passives: ExtractedPassive[];
  tech: TechFile;
  vddVoltage: number;
  simInputMap: Record<string, boolean>;
  cellName: string;
  circuitSignature: string;
  fingerprint: string;
  rev: number;
}

function computeCircuitFingerprint(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  passives: ExtractedPassive[],
  tech: TechFile,
  vddVoltage: number
): string {
  const deckFilesSig = tech.spiceDeckFiles
    ? tech.spiceDeckFiles.map((f) => `${f.path}:${f.content.length}`).join(',')
    : '';
  let s = `${tech.id}|${tech.prmFileName || ''}|${tech.rawSpiceModels?.length ?? 0}|${deckFilesSig}|${tech.selectedSpiceCornerSection || ''}|${tech.selectedNmosModel || ''}|${tech.selectedPmosModel || ''}|${vddVoltage}|M${mosfets.length}|P${passives.length}|N${nets.length}|`;
  for (let i = 0; i < mosfets.length; i++) {
    const m = mosfets[i];
    s += `${m.id}:${m.type}:${m.gateNet}:${m.drainNet}:${m.sourceNet}:${m.bulkNet}:${m.wUm}:${m.lUm}:${m.adUm2.toFixed(3)}:${m.asUm2.toFixed(3)};`;
  }
  for (let i = 0; i < passives.length; i++) {
    const p = passives[i];
    s += `${p.id}:${p.kind}:${p.netA}:${p.netB}:${p.valueSi};`;
  }
  for (let i = 0; i < nets.length; i++) {
    const n = nets[i];
    s += `${n.name}:${n.totalCapFf.toFixed(2)}:${n.tiles.length}:${n.connectedTerminals.length};`;
  }
  return s;
}

const EMPTY_TRAN_RESULT: TranSimResult = {
  points: [],
  inputNets: [],
  outputNets: [],
  internalNets: [],
  nodeCapsFf: {},
  metrics: {
    tpHLPs: null,
    tpLHPs: null,
    tpdPs: null,
    trPs: null,
    tfPs: null,
    avgPowerUw: 0,
    peakCurrentUa: 0,
    energyPerCycleFj: 0,
  },
};

const EMPTY_DC_SWEEP: DcSweepResult = {
  sweepInput: 'IN',
  primaryOutput: 'OUT',
  points: [],
  metrics: {
    vm: 0,
    vil: 0,
    vih: 0,
    vol: 0,
    voh: 0,
    nml: 0,
    nmh: 0,
    maxGain: 0,
    peakIddUa: 0,
  },
};

const EMPTY_DC_OP: DcOpResult = {
  nodeVoltages: {},
  nodeCapsFf: {},
  mosfetOps: {},
  iddUa: 0,
  staticPowerUw: 0,
};

export const SpiceSimTab: React.FC<SpiceSimTabProps> = ({
  lang,
  cellName,
  mosfets,
  nets,
  passives = [],
  tech,
  vddVoltage,
  simInputMap,
  onToggleSimInput,
  highlightedNetId,
  highlightedMosfetId,
  onSelectNet,
  onSelectMosfet,
  requestedModeSignal,
  importedSpiceSourcesSignal = null,
  circuitSignature = '',
  suspendSimulations = false,
  annotateOpOnLayout = false,
  onToggleAnnotateOpOnLayout,
  onLatestOpResult,
  isSiliconReplayActive = false,
  couplingCaps,
  siliconReplayTimeNs = null,
  onStartSiliconReplay,
  onStopSiliconReplay,
  onSeekSiliconReplayTimeNs,
  onLatestTranResult,
}) => {
  const [analysisMode, setAnalysisMode] = useState<SpiceAnalysisMode>('tran');
  const [simEngine, setSimEngine] = useState<SpiceEngineMode>('ngspice');
  const [ngCorner, setNgCorner] = useState<Bsim4Corner>('TT');
  const [ngTempC, setNgTempC] = useState<number>(27);
  const [ngWorkerStatus, setNgWorkerStatus] = useState<NgspiceStatusEvent>(() =>
    ngspiceClient.getStatus()
  );
  const [ngRunning, setNgRunning] = useState<boolean>(false);
  const [ngError, setNgError] = useState<string | null>(null);
  const [showNgConsole, setShowNgConsole] = useState<boolean>(false);
  const [showMoreModesMenu, setShowMoreModesMenu] = useState<boolean>(false);
  const [showEnginePopover, setShowEnginePopover] = useState<boolean>(false);
  const [openSourcesDrawer, setOpenSourcesDrawer] = useState<boolean>(false);
  const [openSetupDrawer, setOpenSetupDrawer] = useState<boolean>(false);
  const [openAcBiasDrawer, setOpenAcBiasDrawer] = useState<boolean>(true);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const enginePopoverRef = useRef<HTMLDivElement | null>(null);
  const [ngOpResult, setNgOpResult] = useState<DcOpResult | null>(null);
  const [ngDcResult, setNgDcResult] = useState<NgspiceDcSweepResult | null>(null);
  const [ngAcResult, setNgAcResult] = useState<NgspiceAcBodeResult | null>(null);
  const [ngTranResult, setNgTranResult] = useState<NgspiceTranResult | null>(null);
  const [ngNoiseResult, setNgNoiseResult] = useState<NgspiceNoiseResult | null>(null);
  const [ngPvtResult, setNgPvtResult] = useState<NgspicePvtResult | null>(null);
  const [ngMcResult, setNgMcResult] = useState<NgspiceMonteCarloResult | null>(null);
  const [ngRfResult, setNgRfResult] = useState<NgspiceRfNetworkResult | null>(null);

  // Interactive Oscilloscope Zoom/Pan Viewport Windows (Mouse Wheel, Drag Box-Zoom, Pan & Touch Pinch across ALL plots!)
  const [tranView, setTranView] = useState<ScopeViewWindow>(FULL_SCOPE_VIEW);
  const [dcView, setDcView] = useState<ScopeViewWindow>(FULL_SCOPE_VIEW);
  const [acView, setAcView] = useState<ScopeViewWindow>(FULL_SCOPE_VIEW);
  const scopeZoom = getScopeZoomFactorX(tranView);
  const scopePanFrac = getScopePanFracX(tranView);
  const [showScopeInspector, setShowScopeInspector] = useState<boolean>(true);
  const [mobileScopeTab, setMobileScopeTab] = useState<'measures' | 'controls' | 'probes'>('measures');

  const suspendSimulationsRef = useRef(suspendSimulations);
  suspendSimulationsRef.current = suspendSimulations;
  const activeFastTranSignalRef = useRef<{ cancelled: boolean } | null>(null);
  const simAbortGenRef = useRef<number>(0);
  const ngRunningRef = useRef(false);
  const isSimulatingTranRef = useRef(false);
  const wasInterruptedBySuspendRef = useRef(false);
  ngRunningRef.current = ngRunning;

  useEffect(() => ngspiceClient.subscribeStatus(setNgWorkerStatus), []);

  // Immediately stop/cancel any running JS or ngspice-46 Web Worker simulation when hidden or entering 3D / full-screen modals.
  // If a simulation was interrupted mid-flight by hiding the tab, resume it cleanly when returning to Sim!
  useEffect(() => {
    if (suspendSimulations) {
      if (ngRunningRef.current || isSimulatingTranRef.current) {
        wasInterruptedBySuspendRef.current = true;
      }
      simAbortGenRef.current += 1;
      if (activeFastTranSignalRef.current) {
        activeFastTranSignalRef.current.cancelled = true;
        activeFastTranSignalRef.current = null;
      }
      ngspiceClient.abortPendingRuns('Background SPICE simulation paused while Sim tab is hidden or in 3D view');
      setNgRunning(false);
      setIsSimulatingTran(false);
      setTranProgress(null);
      return;
    }
    if (wasInterruptedBySuspendRef.current) {
      wasInterruptedBySuspendRef.current = false;
      setTranRunNonce((n) => n + 1);
    }
  }, [suspendSimulations]);

  // Warm up ngspice-46 WASM worker as soon as SPICE tab mounts in default BSIM4 mode
  useEffect(() => {
    if (suspendSimulationsRef.current) return;
    if (simEngine === 'ngspice' && ngWorkerStatus.state === 'idle') {
      void ngspiceClient.warmup().catch((err: unknown) => {
        if (isNgspiceAbortedError(err)) return;
        setNgError(err instanceof Error ? err.message : String(err));
      });
    }
  }, [simEngine]);

  // Close compact header popovers on outside click or Escape
  useEffect(() => {
    if (!showMoreModesMenu && !showEnginePopover) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showMoreModesMenu && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setShowMoreModesMenu(false);
      }
      if (showEnginePopover && enginePopoverRef.current && !enginePopoverRef.current.contains(target)) {
        setShowEnginePopover(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMoreModesMenu(false);
        setShowEnginePopover(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [showMoreModesMenu, showEnginePopover]);

  const handleSelectEngine = useCallback((next: SpiceEngineMode) => {
    setSimEngine(next);
    setNgError(null);
    if (next === 'ngspice' && !suspendSimulationsRef.current) {
      void ngspiceClient.warmup().catch((err: unknown) => {
        if (isNgspiceAbortedError(err)) return;
        setNgError(err instanceof Error ? err.message : String(err));
      });
    }
  }, []);

  const [isFullModalOpen, setIsFullModalOpen] = useState<boolean>(false);
  const [pvtTempC, setPvtTempC] = useState<number>(27);
  const [pvtVoltMarginPct, setPvtVoltMarginPct] = useState<number>(10);
  const [showPreLayoutBode, setShowPreLayoutBode] = useState<boolean>(true);
  const [showTranCursors, setShowTranCursors] = useState<boolean>(false);
  const [cursor1Frac, setCursor1Frac] = useState<number>(0.25);
  const [cursor2Frac, setCursor2Frac] = useState<number>(0.55);
  const [showAcCursors, setShowAcCursors] = useState<boolean>(false);
  const [acCursor1Frac, setAcCursor1Frac] = useState<number>(0.22);
  const [acCursor2Frac, setAcCursor2Frac] = useState<number>(0.65);
  const [hoverIndexAc, setHoverIndexAc] = useState<number | null>(null);
  const [mcRuns, setMcRuns] = useState<number>(100);

  // Discreet corner Beginner/Pro Simulation Guide Modal state
  const [showSimGuide, setShowSimGuide] = useState<boolean>(false);

  // Pro Sweep Controls (.TRAN T_start, .DC V_start/V_stop/V_step, .AC / RF / .NOISE freq bands!)
  const [tranStartNs, setTranStartNs] = useState<number>(0);
  const [dcVStart, setDcVStart] = useState<number | null>(null);
  const [dcVStop, setDcVStop] = useState<number | null>(null);
  const [dcVStepMv, setDcVStepMv] = useState<number>(20);
  const [acFStartHz, setAcFStartHz] = useState<number>(10);
  const [acFStopHz, setAcFStopHz] = useState<number>(1e10);
  const [acPtsPerDec, setAcPtsPerDec] = useState<number>(14);
  const [rfFStartHz, setRfFStartHz] = useState<number>(1e6);
  const [rfFStopHz, setRfFStopHz] = useState<number>(1e11);
  const [rfPtsPerDec, setRfPtsPerDec] = useState<number>(14);
  const [noiseFStartHz, setNoiseFStartHz] = useState<number>(10);
  const [noiseFStopHz, setNoiseFStopHz] = useState<number>(1e9);
  const [noisePtsPerDec, setNoisePtsPerDec] = useState<number>(10);

  // RF 2-Port S/Z-Parameter & Adjoint-MNA .NOISE Controls
  const [rfZ0Ohm, setRfZ0Ohm] = useState<number>(50);
  const [rfIncludeLoadCap, setRfIncludeLoadCap] = useState<boolean>(false);
  const [rfShowPreLayout, setRfShowPreLayout] = useState<boolean>(true);
  const [noiseSourceResOhm, setNoiseSourceResOhm] = useState<number>(50);
  const [noiseTempC, setNoiseTempC] = useState<number>(27);

  useEffect(() => {
    if (requestedModeSignal?.mode) {
      setAnalysisMode(requestedModeSignal.mode);
    }
  }, [requestedModeSignal?.nonce]);

  // Transient (.TRAN) & Analog MNA Testbench parameters (Pro SPICE Defaults: 2nd-order Trap, sharp 20ps edge, step/dt/Tstop controls)
  const [basePeriodNs, setBasePeriodNs] = useState<number>(2.0);
  const [riseTimePs, setRiseTimePs] = useState<number>(20);
  const [loadCapFf, setLoadCapFf] = useState<number>(15);
  const [digitalStopNs, setDigitalStopNs] = useState<number | null>(null);
  const [stepPsChoice, setStepPsChoice] = useState<'auto' | number>(() =>
    mosfets.length > 120 ? 'auto' : 2
  );
  const [showAllOpNodes, setShowAllOpNodes] = useState<boolean>(false);
  const [showAllOpMos, setShowAllOpMos] = useState<boolean>(false);
  const [showAllDrivenPins, setShowAllDrivenPins] = useState<boolean>(false);
  const [integrationMethod, setIntegrationMethod] = useState<TranIntegrationMethod>('trapezoidal');
  const [tranRunNonce, setTranRunNonce] = useState<number>(0);
  const [isSimulatingTran, setIsSimulatingTran] = useState<boolean>(false);
  isSimulatingTranRef.current = isSimulatingTran;
  const [tranProgress, setTranProgress] = useState<TranProgressInfo | null>(null);
  const [plotDisplayMode, setPlotDisplayMode] = useState<'stacked' | 'overlay'>(
    'stacked'
  );
  const [autoScaleY, setAutoScaleY] = useState<boolean>(false);
  const [analogDurationNs, setAnalogDurationNs] = useState<number>(100);
  const [unityGainFeedback, setUnityGainFeedback] = useState<boolean>(false);
  const [millerCcFf, setMillerCcFf] = useState<number>(200);
  const [millerRzOhm, setMillerRzOhm] = useState<number>(2000);
  const [mirrorLoadKOhm, setMirrorLoadKOhm] = useState<number>(8);
  const [pinStimuli, setPinStimuli] = useState<Record<string, PinStimulusConfig>>({});

  // Assembly / Digital Bus Vector Testbench state (compiles directly to SPICE PWL for real BSIM4.8 + Replay on Silicon!)
  const [openVectorDrawer, setOpenVectorDrawer] = useState<boolean>(false);
  const [vectorProgramText, setVectorProgramText] = useState<string>('');
  const [vectorCycleNs, setVectorCycleNs] = useState<number>(8.0);
  const [vectorCompileErrors, setVectorCompileErrors] = useState<string[]>([]);
  const [activeVectorCycles, setActiveVectorCycles] = useState<CompiledVectorCycle[]>([]);

  // Interactive Node / Pin Probe Picker state
  const [probedNets, setProbedNets] = useState<string[]>([]);
  const [showProbePicker, setShowProbePicker] = useState<boolean>(false);
  const [probeSearch, setProbeSearch] = useState<string>('');
  const [hoverIndexTran, setHoverIndexTran] = useState<number | null>(null);

  // Universal Input/Output/Reference port selectors & custom user-driven pins (zero hardcoded lock-in!)
  const [selectedSweepInput, setSelectedSweepInput] = useState<string>('');
  const [selectedDcOutput, setSelectedDcOutput] = useState<string>('');
  const [selectedAcInput, setSelectedAcInput] = useState<string>('');
  const [selectedAcRefInput, setSelectedAcRefInput] = useState<string>('single');
  const [selectedAcOutput, setSelectedAcOutput] = useState<string>('');
  const [selectedTranInput, setSelectedTranInput] = useState<string>('');
  const [selectedTranOutput, setSelectedTranOutput] = useState<string>('');
  const [customDrivenNets, setCustomDrivenNets] = useState<string[]>([]);
  const [hoverIndexDc, setHoverIndexDc] = useState<number | null>(null);

  // ---- ON-DEMAND SIMULATION SNAPSHOT (Zero auto-re-sim lag during layout edits!) ----
  const liveFingerprint = useMemo(
    () =>
      `${circuitSignature}::${computeCircuitFingerprint(mosfets, nets, passives, tech, vddVoltage)}`,
    [circuitSignature, mosfets, nets, passives, tech, vddVoltage]
  );

  const [simSnapshot, setSimSnapshot] = useState<SimCircuitSnapshot>(() => ({
    mosfets,
    nets,
    passives,
    tech,
    vddVoltage,
    simInputMap,
    cellName,
    circuitSignature,
    fingerprint: liveFingerprint,
    rev: 0,
  }));

  // Keep latest live props in a ref so explicit Run Sim / cell-switch hooks always grab freshest extraction
  const latestLiveRef = useRef({
    mosfets,
    nets,
    passives,
    tech,
    vddVoltage,
    simInputMap,
    cellName,
    circuitSignature,
    fingerprint: liveFingerprint,
  });
  latestLiveRef.current = {
    mosfets,
    nets,
    passives,
    tech,
    vddVoltage,
    simInputMap,
    cellName,
    circuitSignature,
    fingerprint: liveFingerprint,
  };

  // True whenever layout geometry, connectivity, parasitics, tech, or VDD changed since last Run Sim
  const isLayoutDirty = liveFingerprint !== simSnapshot.fingerprint;

  // Explicit "Run Sim" handler: snapshots latest layout and triggers the active SPICE analysis
  const handleRunSimulation = useCallback(() => {
    const cur = latestLiveRef.current;
    setSimSnapshot((prev) => ({
      mosfets: cur.mosfets,
      nets: cur.nets,
      passives: cur.passives,
      tech: cur.tech,
      vddVoltage: cur.vddVoltage,
      simInputMap: cur.simInputMap,
      cellName: cur.cellName,
      circuitSignature: cur.circuitSignature,
      fingerprint: cur.fingerprint,
      rev: prev.rev + 1,
    }));
    setTranRunNonce((n) => n + 1);
  }, []);

  // Auto-sync snapshot ONLY when Sim tab is active and loading a different cell, explicit autoSync signal, or new imported SPICE deck!
  // Never run hidden background SPICE simulations while the user is working in Layout / RTL / DRC / 3D tabs.
  const prevAutoSyncRef = useRef({
    cellName,
    reqNonce: requestedModeSignal?.nonce ?? 0,
    impNonce: importedSpiceSourcesSignal?.nonce ?? 0,
  });
  useEffect(() => {
    if (suspendSimulations) return;
    const reqNonce = requestedModeSignal?.nonce ?? 0;
    const impNonce = importedSpiceSourcesSignal?.nonce ?? 0;
    const cellChanged = cellName !== prevAutoSyncRef.current.cellName;
    const reqChanged = reqNonce !== prevAutoSyncRef.current.reqNonce;
    const impChanged = impNonce !== prevAutoSyncRef.current.impNonce && impNonce > 0;
    if (cellChanged || reqChanged || impChanged) {
      prevAutoSyncRef.current = { cellName, reqNonce, impNonce };
      if (!cellChanged && !impChanged && requestedModeSignal?.autoSync === false) {
        return;
      }
      wasInterruptedBySuspendRef.current = false;
      const cur = latestLiveRef.current;
      setSimSnapshot((prev) => ({
        mosfets: cur.mosfets,
        nets: cur.nets,
        passives: cur.passives,
        tech: cur.tech,
        vddVoltage: cur.vddVoltage,
        simInputMap: cur.simInputMap,
        cellName: cur.cellName,
        circuitSignature: cur.circuitSignature,
        fingerprint: cur.fingerprint,
        rev: prev.rev + 1,
      }));
    }
  }, [suspendSimulations, cellName, requestedModeSignal?.nonce, requestedModeSignal?.autoSync, importedSpiceSourcesSignal?.nonce]);

  // Interactive logic input toggle inside .OP / .DC updates both parent and current snapshot immediately
  const handleToggleSimInput = useCallback(
    (netName: string) => {
      onToggleSimInput(netName);
      setSimSnapshot((prev) => ({
        ...prev,
        simInputMap: {
          ...prev.simInputMap,
          [netName]: !prev.simInputMap[netName],
        },
        rev: prev.rev + 1,
      }));
    },
    [onToggleSimInput]
  );

  // Shorthand aliases for the frozen simulation snapshot used by ALL SPICE solvers below
  const simMosfets = simSnapshot.mosfets;
  const simNets = simSnapshot.nets;
  const simPassives = simSnapshot.passives;
  const simTech = simSnapshot.tech;
  const simVdd = simSnapshot.vddVoltage;
  const simInputs = simSnapshot.simInputMap;
  const simCellName = simSnapshot.cellName;
  const simRev = simSnapshot.rev;
  const hasSimDevices = simMosfets.length > 0 || simPassives.length > 0;
  const hasLiveDevices = mosfets.length > 0 || passives.length > 0;

  const classified = useMemo(
    () => classifyCircuitNets(simMosfets, simNets),
    [simMosfets, simNets]
  );

  // Auto-detect analog testbench preset (2-Stage Miller Op-Amp, 5T OTA, Current Mirror, or Digital)
  const analogPreset = useMemo(
    () => detectAnalogTestbenchPreset(simMosfets, simNets, simTech, simVdd),
    [simMosfets, simNets, simTech, simVdd]
  );

  const isAnalogCircuit = analogPreset.kind !== 'digital';

  // Reset testbench defaults & active probes cleanly whenever cell or topology changes
  const lastAppliedImportedNonceRef = useRef<number>(0);
  const skipNextPresetResetRef = useRef<boolean>(false);
  const presetSignature = `${simCellName}|${analogPreset.kind}|${analogPreset.primaryIn}|${analogPreset.primaryOut}`;
  useEffect(() => {
    if (skipNextPresetResetRef.current) {
      skipNextPresetResetRef.current = false;
      return;
    }
    setPinStimuli(analogPreset.defaultStimuli);
    setProbedNets(analogPreset.defaultProbes);
    setAnalogDurationNs(analogPreset.defaultDurationNs);
    setDigitalStopNs(null);
    setStepPsChoice(analogPreset.kind === 'digital' && simMosfets.length <= 120 ? 2 : 'auto');
    setShowAllOpNodes(false);
    setShowAllOpMos(false);
    setShowAllDrivenPins(false);
    const starterVec = generateDefaultVectorProgram(classified.inputNets, classified.outputNets);
    setVectorProgramText(starterVec.program);
    setVectorCycleNs(starterVec.cyclePeriodNs);
    setVectorCompileErrors([]);
    setActiveVectorCycles([]);
    setOpenVectorDrawer(starterVec.isCpuAsm);
    setUnityGainFeedback(false);
    setMillerCcFf(200);
    setMillerRzOhm(2000);
    setMirrorLoadKOhm(8);
    setAutoScaleY(analogPreset.kind !== 'digital');
    setSelectedSweepInput(analogPreset.primaryIn);
    setSelectedDcOutput(analogPreset.primaryOut);
    setSelectedAcInput(analogPreset.nonInvInput || analogPreset.primaryIn);
    setSelectedAcRefInput(analogPreset.invFeedbackInput || 'single');
    setSelectedAcOutput(analogPreset.primaryOut);
    setSelectedTranInput(analogPreset.primaryIn);
    setSelectedTranOutput(analogPreset.primaryOut);
    setCustomDrivenNets([]);
    setHoverIndexAc(null);
    setShowProbePicker(false);
    setProbeSearch('');
    setTranView(FULL_SCOPE_VIEW);
    setDcView(FULL_SCOPE_VIEW);
    setAcView(FULL_SCOPE_VIEW);
    // Allow imported SPICE bias effect right below to re-apply cleanly after any preset reset (including React StrictMode double-mount!)
    lastAppliedImportedNonceRef.current = 0;
    if (analogPreset.kind === 'miller_opamp' || analogPreset.kind === 'ota_5t') {
      setLoadCapFf(50);
    } else if (simMosfets.length === 0 && simPassives.length > 0) {
      // Pure passive R/C network: default external C_L to 0 fF so the user's drawn capacitor sets exact f_c / tau!
      setLoadCapFf(0);
    } else {
      setLoadCapFf(10);
    }
  }, [presetSignature]);

  // Auto-apply V/I DC biases, AC excitation & .ac frequency directives imported from a SPICE .cir/.sp file!
  useEffect(() => {
    if (!importedSpiceSourcesSignal) return;
    if (importedSpiceSourcesSignal.nonce === lastAppliedImportedNonceRef.current) return;
    const { sources } = importedSpiceSourcesSignal;
    if (!sources.hasAnySources && !sources.acSweep) return;
    lastAppliedImportedNonceRef.current = importedSpiceSourcesSignal.nonce;

    // Resolve case-insensitively against actual extracted layout net names
    const netByUpper = new Map<string, string>();
    for (const n of simNets) {
      if (!n.isGround && !n.isSupply && n.name !== '0') {
        netByUpper.set(n.name.trim().toUpperCase(), n.name);
      }
    }
    const resolveNet = (raw: string): string | null =>
      netByUpper.get(raw.trim().toUpperCase()) ?? null;

    const nextStim: Record<string, PinStimulusConfig> = {};
    const extraDriven: string[] = [];

    for (const [rawPin, dcV] of Object.entries(sources.dcBiases)) {
      const matched = resolveNet(rawPin);
      if (!matched) continue;
      const sine = sources.sineSources[rawPin];
      nextStim[matched] = sine
        ? {
            kind: 'sine',
            dcV: sine.dcV,
            ampMv: sine.ampMv,
            freqMHz: sine.freqMHz,
            phaseDeg: sine.phaseDeg,
          }
        : { kind: 'dc', dcV };
      extraDriven.push(matched);
    }
    for (const cb of sources.currentBiases) {
      const matched = resolveNet(cb.node);
      if (!matched) continue;
      nextStim[matched] = {
        kind: 'idc',
        currentUa: cb.currentUa,
        idcDirection: cb.direction,
      };
      extraDriven.push(matched);
    }

    if (Object.keys(nextStim).length > 0) {
      setPinStimuli((prev) => ({ ...prev, ...nextStim }));
    }
    if (extraDriven.length > 0) {
      setCustomDrivenNets((prev) => Array.from(new Set([...prev, ...extraDriven])));
      setAutoScaleY(true);
    }
    if (sources.acInput) {
      const mIn = resolveNet(sources.acInput);
      if (mIn) {
        setSelectedAcInput(mIn);
        setSelectedSweepInput(mIn);
        setSelectedTranInput(mIn);
      }
    }
    if (sources.acRefInput) {
      const mRef = resolveNet(sources.acRefInput);
      if (mRef) setSelectedAcRefInput(mRef);
    }
    if (sources.acSweep) {
      setAcFStartHz(sources.acSweep.fStartHz);
      setAcFStopHz(sources.acSweep.fStopHz);
      setAcPtsPerDec(sources.acSweep.ptsPerDec);
    }
    setOpenAcBiasDrawer(true);
  }, [importedSpiceSourcesSignal, simNets]);

  // Build active Full-MNA analog options (Miller RZ/CC, Current Mirror load, Unity-Gain Feedback, IDC sources)
  const activeMnaOpts = useMemo<AnalogMnaOptions>(() => {
    const passives: AnalogPassive[] = [];
    const overridePairs = new Set<string>();
    const pKey = (kind: string, a: string, b: string) => {
      const na = a.toUpperCase();
      const nb = b.toUpperCase();
      return `${kind}:${na < nb ? `${na}|${nb}` : `${nb}|${na}`}`;
    };
    if (analogPreset.kind === 'miller_opamp') {
      const v1 = simNets.find((n) => n.name.toUpperCase() === 'V1')?.name;
      const vmid = simNets.find((n) => n.name.toUpperCase() === 'VMID')?.name;
      const vout = analogPreset.primaryOut;
      if (v1 && vout && millerCcFf > 0) {
        if (vmid && millerRzOhm > 0) {
          passives.push({ id: 'RZ', kind: 'res', nodeA: v1, nodeB: vmid, value: millerRzOhm });
          passives.push({ id: 'CC', kind: 'cap', nodeA: vmid, nodeB: vout, value: millerCcFf * 1e-15 });
          overridePairs.add(pKey('res', v1, vmid));
          overridePairs.add(pKey('cap', vmid, vout));
        } else {
          passives.push({ id: 'CC', kind: 'cap', nodeA: v1, nodeB: vout, value: millerCcFf * 1e-15 });
          overridePairs.add(pKey('cap', v1, vout));
        }
      }
    }
    // Always merge non-overridden physical drawn passives (Poly Resistors, MIM/MOM Caps) into Fast TS too!
    if (simPassives.length > 0) {
      for (const p of simPassives) {
        if (overridePairs.has(pKey(p.kind, p.netA, p.netB))) continue;
        passives.push({
          id: p.id,
          kind: p.kind,
          nodeA: p.netA,
          nodeB: p.netB,
          value: p.valueSi,
        });
      }
    }
    const externalVddLoads =
      analogPreset.kind === 'current_mirror' && analogPreset.primaryOut
        ? [{ node: analogPreset.primaryOut, resOhm: Math.max(500, mirrorLoadKOhm * 1000) }]
        : [];
    const currentSources = Object.entries(pinStimuli)
      .filter(([, cfg]) => cfg.kind === 'idc')
      .map(([node, cfg]) => ({
        node,
        currentAmps: Math.max(0, cfg.currentUa ?? 40) * 1e-6,
        direction: cfg.idcDirection ?? 'from_vdd',
      }));
    const feedbackPair =
      unityGainFeedback && analogPreset.invFeedbackInput && analogPreset.primaryOut
        ? { outNode: analogPreset.primaryOut, fbInNode: analogPreset.invFeedbackInput }
        : null;
    return {
      passives,
      externalVddLoads,
      currentSources,
      feedbackPair,
      ...(couplingCaps && couplingCaps.length > 0 ? { couplingCaps } : {}),
    };
  }, [
    analogPreset,
    simMosfets.length,
    simPassives,
    simNets,
    millerCcFf,
    millerRzOhm,
    mirrorLoadKOhm,
    pinStimuli,
    unityGainFeedback,
    couplingCaps,
  ]);

  // Extract analog fixed DC biases (VBIAS, VCM, etc.) for .OP, .DC, and .AC
  const analogFixedBias = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const [pin, cfg] of Object.entries(pinStimuli)) {
      if (cfg.kind === 'dc' || cfg.kind === 'sine') {
        map[pin] = cfg.dcV ?? simVdd * 0.5;
      } else if (cfg.kind === 'high') {
        map[pin] = simVdd;
      } else if (cfg.kind === 'low') {
        map[pin] = 0;
      }
    }
    return map;
  }, [pinStimuli, simVdd]);

  const hasAnyAnalogStim = useMemo(
    () =>
      isAnalogCircuit ||
      Object.values(pinStimuli).some(
        (s) => s.kind === 'sine' || s.kind === 'dc' || s.kind === 'idc'
      ),
    [isAnalogCircuit, pinStimuli]
  );

  // Separate sine/analog-preset timing from plain DC bias pins on digital/mixed circuits so
  // editing a DC voltage on one pin NEVER hides Default Period or resets T_stop to 100ns!
  const hasAnySineStim = useMemo(
    () =>
      isAnalogCircuit ||
      Object.values(pinStimuli).some((s) => s.kind === 'sine'),
    [isAnalogCircuit, pinStimuli]
  );

  // All active stimulus-driven pins (auto-classified inputs + any custom user-added non-rail pin, excluding Hi-Z 'none'!)
  const activeDrivenNets = useMemo(() => {
    const validNonRail = new Set(
      simNets
        .filter((n) => !n.isGround && !n.isSupply && n.name !== '0')
        .map((n) => n.name)
    );
    return Array.from(new Set([...classified.inputNets, ...customDrivenNets])).filter(
      (nm) => validNonRail.has(nm) && pinStimuli[nm]?.kind !== 'none'
    );
  }, [classified.inputNets, customDrivenNets, simNets, pinStimuli]);

  const firstSignalNet = useMemo(
    () =>
      simNets.find((n) => !n.isGround && !n.isSupply && n.name !== '0')?.name ||
      simNets[0]?.name ||
      'IN',
    [simNets]
  );

  // Active .TRAN / .DC / .AC / PVT / .MC input, reference & output ports (100% user-selectable!)
  const activeSweepInput = useMemo(() => {
    if (selectedSweepInput && simNets.some((n) => n.name === selectedSweepInput)) {
      return selectedSweepInput;
    }
    return activeDrivenNets[0] || firstSignalNet;
  }, [selectedSweepInput, activeDrivenNets, firstSignalNet, simNets]);

  const activeDcOutput = useMemo(() => {
    if (selectedDcOutput && simNets.some((n) => n.name === selectedDcOutput)) {
      return selectedDcOutput;
    }
    return classified.outputNets[0] || firstSignalNet;
  }, [selectedDcOutput, classified.outputNets, firstSignalNet, simNets]);

  const activeAcInput = useMemo(() => {
    if (selectedAcInput && simNets.some((n) => n.name === selectedAcInput)) {
      return selectedAcInput;
    }
    return analogPreset.nonInvInput || analogPreset.primaryIn || activeDrivenNets[0] || firstSignalNet;
  }, [selectedAcInput, analogPreset.nonInvInput, analogPreset.primaryIn, activeDrivenNets, firstSignalNet, simNets]);

  const activeAcRefInput = useMemo(() => {
    if (selectedAcRefInput === 'single') return 'single';
    if (
      selectedAcRefInput &&
      selectedAcRefInput !== activeAcInput &&
      simNets.some((n) => n.name === selectedAcRefInput && !n.isGround && !n.isSupply)
    ) {
      return selectedAcRefInput;
    }
    return 'single';
  }, [selectedAcRefInput, activeAcInput, simNets]);

  const activeAcOutput = useMemo(() => {
    if (selectedAcOutput && simNets.some((n) => n.name === selectedAcOutput)) {
      return selectedAcOutput;
    }
    return analogPreset.primaryOut || classified.outputNets[0] || firstSignalNet;
  }, [selectedAcOutput, analogPreset.primaryOut, classified.outputNets, firstSignalNet, simNets]);

  const activeTranInput = useMemo(() => {
    if (selectedTranInput && simNets.some((n) => n.name === selectedTranInput)) {
      return selectedTranInput;
    }
    return analogPreset.primaryIn || activeDrivenNets[0] || firstSignalNet;
  }, [selectedTranInput, analogPreset.primaryIn, activeDrivenNets, firstSignalNet, simNets]);

  const activeTranOutput = useMemo(() => {
    if (selectedTranOutput && simNets.some((n) => n.name === selectedTranOutput)) {
      return selectedTranOutput;
    }
    return analogPreset.primaryOut || classified.outputNets[0] || firstSignalNet;
  }, [selectedTranOutput, analogPreset.primaryOut, classified.outputNets, firstSignalNet, simNets]);

  const hasAnyClockedStim = useMemo(
    () =>
      !hasAnySineStim ||
      activeDrivenNets.some((n) => {
        const k = pinStimuli[n]?.kind ?? 'clock';
        return k === 'clock' || k === 'invert_clock';
      }),
    [hasAnySineStim, activeDrivenNets, pinStimuli]
  );

  // Compute total duration (always honor explicit user T_stop first, then analog sine vs digital period/step/PWL)
  const durationNs = useMemo(() => {
    if (digitalStopNs !== null && Number.isFinite(digitalStopNs) && digitalStopNs >= 0.1) {
      return Number(digitalStopNs.toFixed(3));
    }
    if (hasAnySineStim) {
      return Math.max(0.5, analogDurationNs);
    }
    let maxPwlT = 0;
    let maxCustomPer = 0;
    let maxStepDelay = 0;
    let anyStep = false;
    for (const n of activeDrivenNets) {
      const s = pinStimuli[n];
      if (!s) continue;
      if (s.kind === 'pwl') {
        const pts = parsePwlSpec(s.pwlSpec, simVdd);
        const lastT = pts[pts.length - 1]?.tNs ?? 0;
        if (lastT > maxPwlT) maxPwlT = lastT;
      }
      if ((s.kind === 'clock' || s.kind === 'invert_clock') && s.periodNs && s.periodNs > maxCustomPer) {
        maxCustomPer = s.periodNs;
      }
      if (s.kind === 'unit_step' || s.kind === 'fall_step') {
        anyStep = true;
        const td = s.stepDelayNs ?? s.delayNs ?? 0.2;
        if (td > maxStepDelay) maxStepDelay = td;
      }
    }
    if (maxPwlT > 0) {
      return Number(Math.max(1.2, maxPwlT * 1.15).toFixed(2));
    }
    if (anyStep && maxCustomPer === 0) {
      return Number(Math.max(1.2, maxStepDelay + 1.0).toFixed(2));
    }
    const numClocked = Math.max(
      1,
      Math.min(
        3,
        activeDrivenNets.filter(
          (n) => (pinStimuli[n]?.kind ?? 'clock') === 'clock' || pinStimuli[n]?.kind === 'invert_clock'
        ).length
      )
    );
    const effPer = Math.max(basePeriodNs * Math.pow(2, numClocked - 1), maxCustomPer);
    return Number((effPer * 1.25).toFixed(2));
  }, [hasAnySineStim, analogDurationNs, digitalStopNs, basePeriodNs, activeDrivenNets, pinStimuli, simVdd]);

  const effectiveStepPs = useMemo(() => {
    const tStartSafe = Math.max(0, Math.min(durationNs * 0.9, tranStartNs));
    const windowNs = Math.max(0.01, durationNs - tStartSafe);
    const mosCount = simMosfets.length;
    const targetAutoPts = mosCount > 400 ? 180 : mosCount > 120 ? 280 : 520;
    const minAutoPs = mosCount > 400 ? 30 : mosCount > 120 ? 12 : 2;
    const maxPtsCap = mosCount > 400 ? 450 : mosCount > 120 ? 900 : 2500;
    if (stepPsChoice === 'auto') {
      return Math.max(minAutoPs, Math.round((windowNs * 1000) / targetAutoPts));
    }
    // Keep within safe WASM/memory step cap gracefully on huge VLSI circuits (1,000+ MOSFETs)
    return Math.max(stepPsChoice, Number(((windowNs * 1000) / maxPtsCap).toFixed(2)));
  }, [stepPsChoice, durationNs, tranStartNs, simMosfets.length]);

  const tranConfigObj = useMemo(
    () => ({
      durationNs,
      tStartNs: Math.max(0, Math.min(durationNs * 0.9, tranStartNs)),
      stepPs: effectiveStepPs,
      basePeriodNs,
      riseTimePs,
      loadCapFf,
      supplyVdd: simVdd,
      integrationMethod,
      pinStimuli,
      mnaOpts: activeMnaOpts,
      primaryInputOverride: activeTranInput,
      primaryOutputOverride: activeTranOutput,
    }),
    [
      durationNs,
      tranStartNs,
      effectiveStepPs,
      basePeriodNs,
      riseTimePs,
      loadCapFf,
      simVdd,
      integrationMethod,
      pinStimuli,
      activeMnaOpts,
      activeTranInput,
      activeTranOutput,
    ]
  );

  // 1. Run Full-MNA Transient (.TRAN) Simulation strictly when .TRAN (or Scope Lab) is active — chunked async with live % progress!
  const [fastTranResult, setFastTranResult] = useState<TranSimResult>(EMPTY_TRAN_RESULT);
  /** Exact circuitSignature that produced the current tranResult — guarantees .DC/.AC Run never validates a stale .TRAN! */
  const [tranResultCircuitSig, setTranResultCircuitSig] = useState<string>('');

  useEffect(() => {
    if (simEngine === 'ngspice') return;
    if (analysisMode !== 'tran' && !isFullModalOpen) return;
    if (suspendSimulationsRef.current) return;
    const runCircuitSig = simSnapshot.circuitSignature;
    if (!hasSimDevices) {
      setFastTranResult(EMPTY_TRAN_RESULT);
      setTranResultCircuitSig('');
      setIsSimulatingTran(false);
      setTranProgress(null);
      return;
    }
    const signal = { cancelled: false };
    const abortGen = simAbortGenRef.current;
    activeFastTranSignalRef.current = signal;
    setFastTranResult(EMPTY_TRAN_RESULT);
    setTranResultCircuitSig('');
    setIsSimulatingTran(true);
    setTranProgress({
      pct: 5,
      timeNs: 0,
      durationNs: tranConfigObj.durationNs,
      step: 0,
      totalSteps: Math.min(2400, Math.max(80, Math.round((tranConfigObj.durationNs * 1000) / Math.max(0.5, tranConfigObj.stepPs)))),
    });

    runSpiceTransientAsync(
      simMosfets,
      simNets,
      simTech,
      tranConfigObj,
      (prog) => {
        if (!signal.cancelled && abortGen === simAbortGenRef.current) setTranProgress(prog);
      },
      signal
    ).then((res) => {
      if (signal.cancelled || abortGen !== simAbortGenRef.current) return;
      setFastTranResult(res);
      setTranResultCircuitSig(res.points.length > 1 ? runCircuitSig : '');
      setIsSimulatingTran(false);
    });

    return () => {
      signal.cancelled = true;
      if (activeFastTranSignalRef.current === signal) {
        activeFastTranSignalRef.current = null;
      }
    };
  }, [simEngine, analysisMode, isFullModalOpen, simMosfets, simNets, simTech, simSnapshot.circuitSignature, tranConfigObj, tranRunNonce, simRev]);

  // 1B. NGSPICE-46 + KLU + BSIM4.8.2 Transient Worker Runner
  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (analysisMode !== 'tran' && !isFullModalOpen) return;
    if (suspendSimulationsRef.current) return;
    const runCircuitSig = simSnapshot.circuitSignature;
    if (!hasSimDevices) {
      setNgTranResult(null);
      setTranResultCircuitSig('');
      setNgRunning(false);
      setIsSimulatingTran(false);
      return;
    }
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgTranResult(null);
    setTranResultCircuitSig('');
    setNgRunning(true);
    setIsSimulatingTran(true);
    setNgError(null);
    ngspiceClient
      .runTransient({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        config: tranConfigObj,
        corner: ngCorner,
        tempC: ngTempC,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgTranResult(res);
        setTranResultCircuitSig(res.points.length > 1 ? runCircuitSig : '');
        setNgRunning(false);
        setIsSimulatingTran(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          setIsSimulatingTran(false);
          return;
        }
        setNgTranResult(null);
        setTranResultCircuitSig('');
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
        setIsSimulatingTran(false);
      });
    return () => {
      cancelled = true;
    };
  }, [simEngine, analysisMode, isFullModalOpen, simMosfets, simNets, simPassives, simTech, simSnapshot.circuitSignature, tranConfigObj, ngCorner, ngTempC, tranRunNonce, simRev]);

  const tranResult: TranSimResult =
    simEngine === 'ngspice'
      ? (ngTranResult ?? EMPTY_TRAN_RESULT)
      : fastTranResult;

  const activeTranEngineLabel =
    simEngine === 'ngspice' && ngTranResult
      ? ngTranResult.engineLabel || 'ngspice-46 BSIM4'
      : 'SPICE Trapezoidal MNA';

  const hasValidFreshTran =
    !isLayoutDirty &&
    !suspendSimulations &&
    !isSimulatingTran &&
    !(simEngine === 'ngspice' && (ngRunning || Boolean(ngError))) &&
    hasLiveDevices &&
    hasSimDevices &&
    tranResult.points.length > 1 &&
    tranResultCircuitSig === circuitSignature;

  // Publish latest .TRAN waveform snapshot upward ONLY when it freshly matches the exact live circuit!
  // While suspended (e.g. inside 3D Silicon Explorer), preserve the already-published fresh .TRAN payload!
  useEffect(() => {
    if (!onLatestTranResult || suspendSimulations) return;
    if (hasValidFreshTran) {
      onLatestTranResult({
        tran: tranResult,
        engineLabel: activeTranEngineLabel,
        vdd: simVdd,
        circuitSignature: simSnapshot.circuitSignature,
        programCycles: activeVectorCycles.length > 0 ? activeVectorCycles : undefined,
      });
    } else {
      onLatestTranResult(null);
    }
  }, [
    suspendSimulations,
    hasValidFreshTran,
    tranResult,
    activeTranEngineLabel,
    simVdd,
    simSnapshot.circuitSignature,
    activeVectorCycles,
    onLatestTranResult,
  ]);

  // Detected digital input/output bus groups for the Assembly / Vector Testbench
  const signalBusGroups = useMemo(
    () => groupSignalBuses(classified.inputNets, classified.outputNets),
    [classified.inputNets, classified.outputNets]
  );
  const isCpuAsmCircuit = useMemo(
    () => isBilgiCpu4Interface(classified.inputNets, classified.outputNets),
    [classified.inputNets, classified.outputNets]
  );

  // Transistor-verified execution trace sampled at the end of every Assembly / Vector cycle!
  const vectorExecutionTrace = useMemo(() => {
    if (activeVectorCycles.length === 0 || !hasValidFreshTran) return [];
    return sampleCycleExecutionTrace(
      activeVectorCycles,
      tranResult.points,
      simVdd,
      classified.inputNets,
      classified.outputNets
    );
  }, [activeVectorCycles, hasValidFreshTran, tranResult.points, simVdd, classified.inputNets, classified.outputNets]);

  // Compile Assembly / Bus Vector Program -> exact setup/hold-safe SPICE PWL stimuli and launch BSIM4 .TRAN!
  const handleRunVectorProgram = useCallback(() => {
    const cur = latestLiveRef.current;
    const curClassified = classifyCircuitNets(cur.mosfets, cur.nets);
    const compiled = compileDigitalVectorProgram(
      vectorProgramText,
      curClassified.inputNets,
      curClassified.outputNets,
      {
        vdd: cur.vddVoltage,
        cyclePeriodNs: vectorCycleNs,
        edgePs: Math.max(20, Math.min(80, riseTimePs)),
      }
    );
    if (compiled.errors.length > 0) {
      setVectorCompileErrors(compiled.errors);
      return;
    }
    setVectorCompileErrors([]);
    setPinStimuli(compiled.pinStimuli);
    setDigitalStopNs(compiled.totalDurationNs);
    setTranStartNs(0);
    setStepPsChoice('auto');
    setAutoScaleY(false);
    if (compiled.recommendedProbes.length > 0) {
      setProbedNets(compiled.recommendedProbes);
    }
    setActiveVectorCycles(compiled.cycles);
    handleRunSimulation();
  }, [vectorProgramText, vectorCycleNs, riseTimePs, handleRunSimulation]);

  // Quick 1-click Digital Stimulus Mode helper (Pulse Clock / Unit Step u(t) / Fall Step)
  const applyDigitalStimPreset = (mode: 'clock' | 'unit_step' | 'fall_step') => {
    setActiveVectorCycles([]);
    // Also snapshot any pending layout edits when the user explicitly clicks a stimulus preset!
    const cur = latestLiveRef.current;
    const curClassified = classifyCircuitNets(cur.mosfets, cur.nets);
    const drivenPool = Array.from(new Set([...curClassified.inputNets, ...customDrivenNets]));
    const primaryIn =
      (activeTranInput && cur.nets.some((n) => n.name === activeTranInput) ? activeTranInput : '') ||
      (cur.fingerprint === simSnapshot.fingerprint ? analogPreset.primaryIn : '') ||
      drivenPool[0] ||
      activeDrivenNets[0];
    if (!primaryIn) return;
    setPinStimuli((prev) => {
      const next = { ...prev };
      const pins = drivenPool.includes(primaryIn) ? drivenPool : [primaryIn, ...drivenPool];
      pins.forEach((inNet) => {
        const curCfg = prev[inNet];
        // Respect any pin the user explicitly disabled (Hi-Z / None) or set as DC/IDC bias unless it is the primary input
        if (
          inNet !== primaryIn &&
          (curCfg?.kind === 'none' || curCfg?.kind === 'dc' || curCfg?.kind === 'idc')
        ) {
          return;
        }
        if (inNet === primaryIn) {
          next[inNet] = {
            ...(curCfg || {}),
            kind: mode,
            stepDelayNs: mode === 'clock' ? curCfg?.stepDelayNs : curCfg?.stepDelayNs ?? 0.2,
          };
        } else if (mode === 'unit_step' || mode === 'fall_step') {
          // Hold secondary inputs at active enable level so NAND/NOR/XOR gates respond cleanly to step!
          next[inNet] = { ...(curCfg || {}), kind: 'high' };
        } else {
          next[inNet] = { ...(curCfg || {}), kind: 'clock' };
        }
      });
      return next;
    });
    if (mode === 'unit_step' || mode === 'fall_step') {
      const isPassiveOnly = cur.mosfets.length === 0 && (cur.passives?.length ?? 0) > 0;
      setDigitalStopNs((prev) => (prev && prev > 1.2 ? prev : isPassiveOnly ? 5.0 : 1.2));
      setStepPsChoice((prev) => (isPassiveOnly ? 'auto' : prev));
    }
    setAutoScaleY(false);
    if (cur.fingerprint !== simSnapshot.fingerprint) {
      skipNextPresetResetRef.current = true;
    }
    handleRunSimulation();
  };

  const activeDigitalPresetKind: 'clock' | 'unit_step' | 'fall_step' | 'custom' = useMemo(() => {
    const pIn = activeTranInput || activeDrivenNets[0];
    const k = pIn ? pinStimuli[pIn]?.kind ?? 'clock' : 'clock';
    if (k === 'unit_step' || k === 'fall_step' || k === 'clock') return k;
    return 'custom';
  }, [activeTranInput, activeDrivenNets, pinStimuli]);

  // 2. Run Full-MNA DC Sweep (.DC) Simulation strictly when .DC or Scope Lab is active
  const effectiveDcStartV = dcVStart !== null ? dcVStart : 0;
  const effectiveDcStopV = dcVStop !== null ? dcVStop : simVdd;
  const effectiveDcStepV = Math.max(0.001, dcVStepMv * 1e-3);

  const fastDcSweepResult = useMemo(() => {
    if (simEngine === 'ngspice') return EMPTY_DC_SWEEP;
    if ((analysisMode !== 'dc' && !isFullModalOpen) || !hasSimDevices) {
      return EMPTY_DC_SWEEP;
    }
    return runSpiceDcSweep(
      simMosfets,
      simNets,
      simTech,
      activeSweepInput,
      simInputs,
      simVdd,
      80,
      hasAnyAnalogStim ? analogFixedBias : undefined,
      activeDcOutput,
      activeMnaOpts,
      {
        vStartV: effectiveDcStartV,
        vStopV: effectiveDcStopV,
        vStepV: effectiveDcStepV,
      }
    );
  }, [
    simEngine,
    analysisMode,
    isFullModalOpen,
    simMosfets,
    simNets,
    simTech,
    activeSweepInput,
    simInputs,
    simVdd,
    hasAnyAnalogStim,
    analogFixedBias,
    activeDcOutput,
    activeMnaOpts,
    effectiveDcStartV,
    effectiveDcStopV,
    effectiveDcStepV,
    simRev,
  ]);

  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (suspendSimulationsRef.current) return;
    if ((analysisMode !== 'dc' && !isFullModalOpen) || !hasSimDevices) return;
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgRunning(true);
    setNgError(null);
    const fixed: Record<string, number> = {};
    for (const inNet of activeDrivenNets) {
      if (inNet === activeSweepInput || pinStimuli[inNet]?.kind === 'idc') continue;
      fixed[inNet] =
        hasAnyAnalogStim && inNet in analogFixedBias
          ? analogFixedBias[inNet]
          : simInputs[inNet]
          ? simVdd
          : 0;
    }
    ngspiceClient
      .runDcSweep({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        sweepInput: activeSweepInput,
        primaryOutput: activeDcOutput,
        fixedInputs: fixed,
        vddVoltage: simVdd,
        steps: 80,
        vStartV: effectiveDcStartV,
        vStopV: effectiveDcStopV,
        vStepV: effectiveDcStepV,
        mnaOpts: activeMnaOpts,
        corner: ngCorner,
        tempC: ngTempC,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgDcResult(res);
        setNgRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          return;
        }
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    simEngine,
    analysisMode,
    isFullModalOpen,
    simMosfets,
    simNets,
    simPassives,
    simTech,
    activeSweepInput,
    activeDcOutput,
    activeDrivenNets,
    pinStimuli,
    hasAnyAnalogStim,
    analogFixedBias,
    simInputs,
    simVdd,
    effectiveDcStartV,
    effectiveDcStopV,
    effectiveDcStepV,
    activeMnaOpts,
    ngCorner,
    ngTempC,
    simRev,
  ]);

  const dcSweepResult: DcSweepResult =
    simEngine === 'ngspice' && ngDcResult ? ngDcResult : fastDcSweepResult;

  // 2B. Run Pelgrom Monte Carlo Mismatch + Coupled Lateral/Inter-Layer PEX (.MC) — Fast TS or Native ngspice-46 BSIM4!
  const isMcDiffMode =
    activeAcRefInput !== 'single' && activeAcRefInput !== activeSweepInput;

  const fastMonteCarloResult = useMemo(() => {
    if (simEngine === 'ngspice') return null;
    if (analysisMode !== 'mc' || simMosfets.length === 0) return null;
    return runMonteCarloMismatch(
      simMosfets,
      simNets,
      simTech,
      activeSweepInput,
      simInputs,
      simVdd,
      mcRuns,
      activeDcOutput,
      isMcDiffMode
        ? { posNet: activeSweepInput, negNet: activeAcRefInput }
        : 'single',
      hasAnyAnalogStim ? analogFixedBias : undefined,
      activeMnaOpts
    );
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simTech,
    activeSweepInput,
    activeDcOutput,
    activeAcRefInput,
    isMcDiffMode,
    simInputs,
    simVdd,
    mcRuns,
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
  ]);

  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (suspendSimulationsRef.current) return;
    if (analysisMode !== 'mc' || simMosfets.length === 0) return;
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgRunning(true);
    setNgError(null);
    const fixed: Record<string, number> = {};
    for (const inNet of activeDrivenNets) {
      if (pinStimuli[inNet]?.kind === 'idc') continue;
      fixed[inNet] =
        hasAnyAnalogStim && inNet in analogFixedBias
          ? analogFixedBias[inNet]
          : simInputs[inNet]
          ? simVdd
          : 0;
    }
    ngspiceClient
      .runMonteCarlo({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        sweepInput: activeSweepInput,
        primaryOutput: activeDcOutput,
        fixedInputs: fixed,
        vddVoltage: simVdd,
        numRuns: mcRuns,
        nonInvInput: isMcDiffMode ? activeSweepInput : undefined,
        invFeedbackInput: isMcDiffMode ? activeAcRefInput : undefined,
        forceSingleEnded: !isMcDiffMode,
        mnaOpts: activeMnaOpts,
        corner: ngCorner,
        tempC: ngTempC,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgMcResult(res);
        setNgRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          return;
        }
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simPassives,
    simTech,
    activeSweepInput,
    activeDcOutput,
    activeAcRefInput,
    isMcDiffMode,
    activeDrivenNets,
    pinStimuli,
    hasAnyAnalogStim,
    analogFixedBias,
    simInputs,
    simVdd,
    mcRuns,
    activeMnaOpts,
    ngCorner,
    ngTempC,
    simRev,
  ]);

  const monteCarloResult =
    simEngine === 'ngspice' ? ngMcResult : fastMonteCarloResult;

  const coupledPex = useMemo(() => {
    if (analysisMode !== 'mc' || simNets.length === 0) return null;
    return extractCoupledPexReport(simNets, simTech);
  }, [analysisMode, simNets, simTech, simRev]);

  // 3. Run Full-MNA Analog Operating Point (.OP) & Truth Table strictly when needed (or when Layout OP Back-Annotation is ON!)
  const needsOpResult =
    analysisMode === 'op' ||
    annotateOpOnLayout ||
    showProbePicker ||
    (analysisMode === 'tran' && analogPreset.kind === 'current_mirror');

  const resolvedOpFixedInputs = useMemo(() => {
    const fixed: Record<string, number> = {};
    for (const inNet of activeDrivenNets) {
      if (pinStimuli[inNet]?.kind === 'idc') continue;
      if (hasAnyAnalogStim && inNet in analogFixedBias) {
        fixed[inNet] = analogFixedBias[inNet];
      } else {
        fixed[inNet] = simInputs[inNet] ? simVdd : 0;
      }
    }
    return fixed;
  }, [activeDrivenNets, pinStimuli, hasAnyAnalogStim, analogFixedBias, simInputs, simVdd]);

  const fastOpResult = useMemo(() => {
    if (simEngine === 'ngspice') return EMPTY_DC_OP;
    if (!needsOpResult || !hasSimDevices) return EMPTY_DC_OP;
    return solveAnalogDcOp(
      simMosfets,
      simNets,
      simTech,
      resolvedOpFixedInputs,
      simVdd,
      loadCapFf,
      undefined,
      activeMnaOpts
    );
  }, [
    simEngine,
    needsOpResult,
    simMosfets,
    simNets,
    simTech,
    resolvedOpFixedInputs,
    simVdd,
    loadCapFf,
    activeMnaOpts,
    simRev,
  ]);

  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (suspendSimulationsRef.current) return;
    if (!needsOpResult || !hasSimDevices) return;
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgRunning(true);
    setNgError(null);
    ngspiceClient
      .runOp({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        fixedInputs: resolvedOpFixedInputs,
        vddVoltage: simVdd,
        loadCapFf,
        primaryOutNet: activeTranOutput,
        mnaOpts: activeMnaOpts,
        corner: ngCorner,
        tempC: ngTempC,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgOpResult(res);
        setNgRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          return;
        }
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    simEngine,
    needsOpResult,
    simMosfets,
    simNets,
    simPassives,
    simTech,
    resolvedOpFixedInputs,
    simVdd,
    loadCapFf,
    activeTranOutput,
    activeMnaOpts,
    ngCorner,
    ngTempC,
    simRev,
  ]);

  const opResult: DcOpResult =
    simEngine === 'ngspice' && ngOpResult ? ngOpResult : fastOpResult;

  const truthTable = useMemo(() => {
    if (
      analysisMode !== 'op' ||
      isAnalogCircuit ||
      simMosfets.length === 0 ||
      simMosfets.length > 120
    ) {
      return { inputNets: [], outputNets: [], rows: [] };
    }
    return generateSpiceTruthTable(simMosfets, simNets, simTech, simVdd);
  }, [analysisMode, isAnalogCircuit, simMosfets, simNets, simTech, simVdd, simRev]);

  // 4. Run Full-MNA Small-Signal .AC Bode Analysis (User-selected Single-Ended OR Differential In+ / In- → Out!)
  const isAcDiffMode =
    activeAcRefInput !== 'single' && activeAcRefInput !== activeAcInput;

  const fastAcBodeResult = useMemo(() => {
    if (simEngine === 'ngspice') return null;
    if (analysisMode !== 'ac' || !hasSimDevices) return null;
    return runSpiceAcBodeAnalysis(
      simMosfets,
      simNets,
      simTech,
      activeAcInput,
      simInputs,
      simVdd,
      loadCapFf,
      84,
      hasAnyAnalogStim ? analogFixedBias : undefined,
      activeAcOutput,
      activeMnaOpts,
      isAcDiffMode ? activeAcRefInput : undefined,
      { fStartHz: acFStartHz, fStopHz: acFStopHz, ptsPerDec: acPtsPerDec }
    );
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simTech,
    activeAcInput,
    activeAcRefInput,
    isAcDiffMode,
    activeAcOutput,
    simInputs,
    simVdd,
    loadCapFf,
    acFStartHz,
    acFStopHz,
    acPtsPerDec,
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
  ]);

  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (suspendSimulationsRef.current) return;
    if (analysisMode !== 'ac' || !hasSimDevices) return;
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgRunning(true);
    setNgError(null);
    const acFixed: Record<string, number> = {};
    for (const inNet of activeDrivenNets) {
      if (pinStimuli[inNet]?.kind === 'idc') continue;
      if (hasAnyAnalogStim && inNet in analogFixedBias) {
        acFixed[inNet] = analogFixedBias[inNet];
      } else if (inNet !== activeAcInput && (!isAcDiffMode || inNet !== activeAcRefInput)) {
        acFixed[inNet] = simInputs[inNet] ? simVdd : 0;
      }
    }
    if (hasAnyAnalogStim) {
      for (const [k, v] of Object.entries(analogFixedBias)) {
        acFixed[k] = v;
      }
    }
    ngspiceClient
      .runAcBode({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        acInput: activeAcInput,
        acOutput: activeAcOutput,
        invInputNet: isAcDiffMode ? activeAcRefInput : undefined,
        isDifferential: isAcDiffMode,
        fixedInputs: acFixed,
        vddVoltage: simVdd,
        loadCapFf,
        fStartHz: acFStartHz,
        fStopHz: acFStopHz,
        ptsPerDec: acPtsPerDec,
        mnaOpts: activeMnaOpts,
        corner: ngCorner,
        tempC: ngTempC,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgAcResult(res);
        setNgOpResult(res.opResult);
        setNgRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          return;
        }
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simPassives,
    simTech,
    activeDrivenNets,
    pinStimuli,
    simInputs,
    activeAcInput,
    activeAcRefInput,
    isAcDiffMode,
    activeAcOutput,
    hasAnyAnalogStim,
    analogFixedBias,
    simVdd,
    loadCapFf,
    acFStartHz,
    acFStopHz,
    acPtsPerDec,
    activeMnaOpts,
    ngCorner,
    ngTempC,
    simRev,
  ]);

  const acBodeResult =
    simEngine === 'ngspice' && ngAcResult ? ngAcResult : fastAcBodeResult;

  // Broadcast latest OP result to parent ONLY when it freshly matches the live circuit!
  useEffect(() => {
    if (!onLatestOpResult) return;
    if (isLayoutDirty || !hasLiveDevices) {
      onLatestOpResult(null);
      return;
    }
    const latest =
      simEngine === 'ngspice'
        ? ngOpResult ?? ngAcResult?.opResult ?? null
        : Object.keys(fastOpResult.mosfetOps).length > 0
        ? fastOpResult
        : null;
    onLatestOpResult(latest);
  }, [onLatestOpResult, isLayoutDirty, hasLiveDevices, simEngine, ngOpResult, ngAcResult, fastOpResult]);

  // 5. Run 5-Corner PVT Sign-Off Sweep (TT / FF / SS / SF / FS) — Fast TS or Native ngspice-46 BSIM4!
  const fastPvtResults = useMemo(() => {
    if (simEngine === 'ngspice') return null;
    if (analysisMode !== 'pvt' || simMosfets.length === 0) return null;
    return runPvtCornerAnalysis(
      simMosfets,
      simNets,
      simTech,
      activeSweepInput,
      simInputs,
      simVdd,
      loadCapFf,
      pvtTempC,
      pvtVoltMarginPct,
      activeDcOutput,
      hasAnyAnalogStim ? analogFixedBias : undefined,
      activeMnaOpts
    );
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simTech,
    activeSweepInput,
    activeDcOutput,
    simInputs,
    simVdd,
    loadCapFf,
    pvtTempC,
    pvtVoltMarginPct,
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
  ]);

  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (suspendSimulationsRef.current) return;
    if (analysisMode !== 'pvt' || simMosfets.length === 0) return;
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgRunning(true);
    setNgError(null);
    const fixed: Record<string, number> = {};
    for (const inNet of activeDrivenNets) {
      if (inNet === activeSweepInput || pinStimuli[inNet]?.kind === 'idc') continue;
      fixed[inNet] =
        hasAnyAnalogStim && inNet in analogFixedBias
          ? analogFixedBias[inNet]
          : simInputs[inNet]
          ? simVdd
          : 0;
    }
    ngspiceClient
      .runPvtCorners({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        sweepInput: activeSweepInput,
        primaryOutput: activeDcOutput,
        fixedInputs: fixed,
        nominalVdd: simVdd,
        loadCapFf,
        tempC: pvtTempC,
        voltageMarginPct: pvtVoltMarginPct,
        mnaOpts: activeMnaOpts,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgPvtResult(res);
        setNgRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          return;
        }
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simPassives,
    simTech,
    activeSweepInput,
    activeDcOutput,
    activeDrivenNets,
    pinStimuli,
    hasAnyAnalogStim,
    analogFixedBias,
    simInputs,
    simVdd,
    loadCapFf,
    pvtTempC,
    pvtVoltMarginPct,
    activeMnaOpts,
    simRev,
  ]);

  const pvtResults = simEngine === 'ngspice' ? ngPvtResult?.corners ?? null : fastPvtResults;

  // 6. Run True 2-Port Complex MNA S-Parameter & Z-Parameter Extraction — Fast TS or Native ngspice-46 BSIM4!
  const fastRfNetworkResult = useMemo(() => {
    if (simEngine === 'ngspice') return null;
    if ((analysisMode !== 'sparam' && analysisMode !== 'zparam') || !hasSimDevices) {
      return null;
    }
    return runSpiceRfNetworkAnalysis(
      simMosfets,
      simNets,
      simTech,
      activeAcInput,
      activeAcOutput,
      simInputs,
      simVdd,
      rfZ0Ohm,
      loadCapFf,
      rfIncludeLoadCap,
      72,
      hasAnyAnalogStim ? analogFixedBias : undefined,
      activeMnaOpts,
      { fStartHz: rfFStartHz, fStopHz: rfFStopHz, ptsPerDec: rfPtsPerDec }
    );
  }, [
    simEngine,
    analysisMode,
    hasSimDevices,
    simMosfets,
    simNets,
    simTech,
    activeAcInput,
    activeAcOutput,
    simInputs,
    simVdd,
    rfZ0Ohm,
    loadCapFf,
    rfIncludeLoadCap,
    rfFStartHz,
    rfFStopHz,
    rfPtsPerDec,
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
  ]);

  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (suspendSimulationsRef.current) return;
    if ((analysisMode !== 'sparam' && analysisMode !== 'zparam') || !hasSimDevices) return;
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgRunning(true);
    setNgError(null);
    const rfFixed: Record<string, number> = {};
    for (const inNet of activeDrivenNets) {
      if (pinStimuli[inNet]?.kind === 'idc') continue;
      if (hasAnyAnalogStim && inNet in analogFixedBias) {
        rfFixed[inNet] = analogFixedBias[inNet];
      } else if (inNet !== activeAcInput) {
        rfFixed[inNet] = simInputs[inNet] ? simVdd : 0;
      }
    }
    if (hasAnyAnalogStim) {
      for (const [k, v] of Object.entries(analogFixedBias)) rfFixed[k] = v;
    }
    ngspiceClient
      .runRfNetwork({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        port1: activeAcInput,
        port2: activeAcOutput,
        fixedInputs: rfFixed,
        vddVoltage: simVdd,
        z0Ohm: rfZ0Ohm,
        loadCapFf,
        includeLoadCap: rfIncludeLoadCap,
        fStartHz: rfFStartHz,
        fStopHz: rfFStopHz,
        ptsPerDec: rfPtsPerDec,
        mnaOpts: activeMnaOpts,
        corner: ngCorner,
        tempC: ngTempC,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgRfResult(res);
        setNgRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          return;
        }
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    simEngine,
    analysisMode,
    hasSimDevices,
    simMosfets,
    simNets,
    simPassives,
    simTech,
    activeAcInput,
    activeAcOutput,
    activeDrivenNets,
    pinStimuli,
    simInputs,
    hasAnyAnalogStim,
    analogFixedBias,
    simVdd,
    rfZ0Ohm,
    loadCapFf,
    rfIncludeLoadCap,
    rfFStartHz,
    rfFStopHz,
    rfPtsPerDec,
    activeMnaOpts,
    ngCorner,
    ngTempC,
    simRev,
  ]);

  const rfNetworkResult =
    simEngine === 'ngspice' ? ngRfResult : fastRfNetworkResult;

  // 7. Run True Adjoint-MNA SPICE .NOISE Analysis (Fast TS) or Native ngspice-46 BSIM4 .NOISE
  const fastNoiseResult = useMemo(() => {
    if (simEngine === 'ngspice') return null;
    if (analysisMode !== 'noise' || !hasSimDevices) return null;
    return runSpiceNoiseAnalysis(
      simMosfets,
      simNets,
      simTech,
      activeAcInput,
      activeAcOutput,
      simInputs,
      simVdd,
      noiseSourceResOhm,
      noiseTempC,
      loadCapFf,
      72,
      hasAnyAnalogStim ? analogFixedBias : undefined,
      activeMnaOpts,
      { fStartHz: noiseFStartHz, fStopHz: noiseFStopHz, ptsPerDec: noisePtsPerDec }
    );
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simTech,
    activeAcInput,
    activeAcOutput,
    simInputs,
    simVdd,
    noiseSourceResOhm,
    noiseTempC,
    loadCapFf,
    noiseFStartHz,
    noiseFStopHz,
    noisePtsPerDec,
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
  ]);

  useEffect(() => {
    if (simEngine !== 'ngspice') return;
    if (suspendSimulationsRef.current) return;
    if (analysisMode !== 'noise' || !hasSimDevices) return;
    let cancelled = false;
    const abortGen = simAbortGenRef.current;
    setNgRunning(true);
    setNgError(null);
    const noiseFixed: Record<string, number> = {};
    for (const inNet of activeDrivenNets) {
      if (pinStimuli[inNet]?.kind === 'idc') continue;
      if (hasAnyAnalogStim && inNet in analogFixedBias) {
        noiseFixed[inNet] = analogFixedBias[inNet];
      } else if (inNet !== activeAcInput) {
        noiseFixed[inNet] = simInputs[inNet] ? simVdd : 0;
      }
    }
    if (hasAnyAnalogStim) {
      for (const [k, v] of Object.entries(analogFixedBias)) noiseFixed[k] = v;
    }
    ngspiceClient
      .runNoise({
        mosfets: simMosfets,
        nets: simNets,
        passives: simPassives,
        tech: simTech,
        port1: activeAcInput,
        port2: activeAcOutput,
        fixedInputs: noiseFixed,
        vddVoltage: simVdd,
        sourceResOhm: noiseSourceResOhm,
        tempC: noiseTempC,
        loadCapFf,
        fStartHz: noiseFStartHz,
        fStopHz: noiseFStopHz,
        ptsPerDec: noisePtsPerDec,
        mnaOpts: activeMnaOpts,
        corner: ngCorner,
      })
      .then((res) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        setNgNoiseResult(res);
        setNgRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled || abortGen !== simAbortGenRef.current) return;
        if (isNgspiceAbortedError(err)) {
          setNgRunning(false);
          return;
        }
        setNgError(err instanceof Error ? err.message : String(err));
        setNgRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    simEngine,
    analysisMode,
    simMosfets,
    simNets,
    simPassives,
    simTech,
    activeAcInput,
    activeAcOutput,
    activeDrivenNets,
    pinStimuli,
    simInputs,
    hasAnyAnalogStim,
    analogFixedBias,
    simVdd,
    noiseSourceResOhm,
    noiseTempC,
    loadCapFf,
    noiseFStartHz,
    noiseFStopHz,
    noisePtsPerDec,
    activeMnaOpts,
    ngCorner,
    simRev,
  ]);

  const noiseResult =
    simEngine === 'ngspice' && ngNoiseResult ? ngNoiseResult : fastNoiseResult;

  const activeNgArtifact = useMemo(() => {
    if (simEngine !== 'ngspice') return null;
    if (analysisMode === 'tran' && ngTranResult)
      return {
        netlist: ngTranResult.netlist,
        log: ngTranResult.log,
        ms: ngTranResult.solveMs,
        deckLabel: ngTranResult.deckLabel,
        warningEn: ngTranResult.warningEn,
        warningTr: ngTranResult.warningTr,
        engineLabel: ngTranResult.engineLabel,
      };
    if (analysisMode === 'dc' && ngDcResult)
      return {
        netlist: ngDcResult.netlist,
        log: ngDcResult.log,
        ms: ngDcResult.solveMs,
        deckLabel: ngDcResult.deckLabel,
        warningEn: ngDcResult.warningEn,
        warningTr: ngDcResult.warningTr,
        engineLabel: ngDcResult.engineLabel,
      };
    if (analysisMode === 'ac' && ngAcResult)
      return {
        netlist: ngAcResult.netlist,
        log: ngAcResult.log,
        ms: ngAcResult.solveMs,
        deckLabel: ngAcResult.deckLabel,
        warningEn: ngAcResult.warningEn,
        warningTr: ngAcResult.warningTr,
        engineLabel: ngAcResult.engineLabel,
      };
    if (analysisMode === 'noise' && ngNoiseResult)
      return {
        netlist: ngNoiseResult.netlist,
        log: ngNoiseResult.log,
        ms: ngNoiseResult.solveMs,
        deckLabel: ngNoiseResult.deckLabel,
        warningEn: ngNoiseResult.warningEn,
        warningTr: ngNoiseResult.warningTr,
        engineLabel: ngNoiseResult.engineLabel,
      };
    if (analysisMode === 'op' && ngOpResult?.netlist)
      return {
        netlist: ngOpResult.netlist,
        log: ngOpResult.log || '',
        ms: ngOpResult.solveMs || 0,
        deckLabel: ngOpResult.deckLabel,
        warningEn: ngOpResult.warningEn,
        warningTr: ngOpResult.warningTr,
        engineLabel: ngOpResult.engineLabel,
      };
    if (analysisMode === 'pvt' && ngPvtResult)
      return {
        netlist: ngPvtResult.netlist,
        log: ngPvtResult.log,
        ms: ngPvtResult.solveMs,
        deckLabel: ngPvtResult.deckLabel,
        warningEn: ngPvtResult.warningEn,
        warningTr: ngPvtResult.warningTr,
        engineLabel: ngPvtResult.engineLabel,
      };
    if (analysisMode === 'mc' && ngMcResult)
      return {
        netlist: ngMcResult.netlist,
        log: ngMcResult.log,
        ms: ngMcResult.solveMs,
        deckLabel: ngMcResult.deckLabel,
        warningEn: ngMcResult.warningEn,
        warningTr: ngMcResult.warningTr,
        engineLabel: ngMcResult.engineLabel,
      };
    if ((analysisMode === 'sparam' || analysisMode === 'zparam') && ngRfResult)
      return {
        netlist: ngRfResult.netlist,
        log: ngRfResult.log,
        ms: ngRfResult.solveMs,
        deckLabel: ngRfResult.deckLabel,
        warningEn: ngRfResult.warningEn,
        warningTr: ngRfResult.warningTr,
        engineLabel: ngRfResult.engineLabel,
      };
    return null;
  }, [
    simEngine,
    analysisMode,
    ngTranResult,
    ngDcResult,
    ngAcResult,
    ngNoiseResult,
    ngOpResult,
    ngPvtResult,
    ngMcResult,
    ngRfResult,
  ]);

  // Complete catalog of EVERY node/pin in the circuit (Inputs, Outputs, Internal, Rails) for Probe Picker!
  const allProbeCandidates = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string; role: 'OUT' | 'IN' | 'INT' | 'PWR'; color: string }> = [];
    let cIdx = 0;
    const add = (name: string, role: 'OUT' | 'IN' | 'INT' | 'PWR') => {
      if (seen.has(name)) return;
      seen.add(name);
      list.push({
        name,
        role,
        color: role === 'PWR' ? '#f87171' : TRACE_COLORS[cIdx++ % TRACE_COLORS.length],
      });
    };
    for (const n of tranResult.outputNets) add(n, 'OUT');
    for (const n of tranResult.inputNets) add(n, 'IN');
    for (const n of tranResult.internalNets) add(n, 'INT');
    for (const n of simNets) {
      if (n.isSupply || n.isGround || n.name === '0') add(n.name, 'PWR');
      else add(n.name, 'INT');
    }
    return list;
  }, [tranResult.outputNets, tranResult.inputNets, tranResult.internalNets, simNets]);

  const probeCandidateMap = useMemo(
    () => new Map(allProbeCandidates.map((p) => [p.name, p])),
    [allProbeCandidates]
  );

  const activeDrivenSet = useMemo(() => new Set(activeDrivenNets), [activeDrivenNets]);

  // Bounded non-rail option list for `<select>` dropdowns so 8,000-net full chips never create 40,000 `<option>` DOM nodes!
  const selectSignalCandidates = useMemo(() => {
    const nonPwr = allProbeCandidates.filter((p) => p.role !== 'PWR');
    if (nonPwr.length <= 200) return nonPwr;
    const mustKeep = new Set(
      [
        activeTranInput,
        activeTranOutput,
        activeSweepInput,
        activeDcOutput,
        activeAcInput,
        activeAcRefInput,
        activeAcOutput,
        ...probedNets,
      ].filter(Boolean)
    );
    const out: typeof nonPwr = [];
    const seen = new Set<string>();
    for (const p of nonPwr) {
      if (mustKeep.has(p.name) && !seen.has(p.name)) {
        seen.add(p.name);
        out.push(p);
      }
    }
    for (const p of nonPwr) {
      if (out.length >= 200) break;
      if (!seen.has(p.name)) {
        seen.add(p.name);
        out.push(p);
      }
    }
    return out;
  }, [
    allProbeCandidates,
    activeTranInput,
    activeTranOutput,
    activeSweepInput,
    activeDcOutput,
    activeAcInput,
    activeAcRefInput,
    activeAcOutput,
    probedNets,
  ]);

  const addableDriveCandidates = useMemo(
    () => selectSignalCandidates.filter((p) => !activeDrivenSet.has(p.name)).slice(0, 150),
    [selectSignalCandidates, activeDrivenSet]
  );

  // Active traces plotted on the oscilloscope (driven directly by probedNets!)
  const visibleSignals = useMemo(() => {
    const valid = probedNets
      .map((nm) => probeCandidateMap.get(nm))
      .filter((x): x is { name: string; role: 'OUT' | 'IN' | 'INT' | 'PWR'; color: string } => Boolean(x));
    if (valid.length > 0) return valid;
    return allProbeCandidates.slice(0, 4);
  }, [probedNets, probeCandidateMap, allProbeCandidates]);

  const plottableSignals = visibleSignals;

  const toggleProbeNet = (netName: string) => {
    setProbedNets((prev) =>
      prev.includes(netName) ? prev.filter((n) => n !== netName) : [...prev, netName]
    );
  };

  const updatePinStimulus = (pinName: string, patch: Partial<PinStimulusConfig>) => {
    setPinStimuli((prev) => ({
      ...prev,
      [pinName]: { ...(prev[pinName] ?? { kind: 'clock' }), ...patch },
    }));
  };

  // Switch between Open-Loop small-signal SIN vs Unity-Gain Buffer large-signal SIN seamlessly!
  const handleToggleUnityGainFeedback = (enable: boolean) => {
    setUnityGainFeedback(enable);
    if (analogPreset.nonInvInput) {
      const targetPin = analogPreset.nonInvInput;
      const vcm = Number((simVdd * 0.52).toFixed(2));
      updatePinStimulus(targetPin, {
        kind: 'sine',
        dcV: vcm,
        ampMv: enable ? 250 : analogPreset.kind === 'miller_opamp' ? 5 : 15,
        freqMHz: analogPreset.kind === 'miller_opamp' ? 10 : 25,
        phaseDeg: 0,
      });
    }
  };

  // CSV Export helper
  const handleExportCsv = () => {
    if (analysisMode === 'tran') {
      const sigNames = plottableSignals.map((s) => `V(${s.name})[V]`);
      const header = ['time_ns', ...sigNames, 'Idd_uA', 'Power_uW'].join(',');
      const lines = tranResult.points.map((pt) => {
        const vals = plottableSignals.map((s) =>
          (pt.nodeVoltages[s.name] ?? 0).toFixed(4)
        );
        return [
          pt.timeNs.toFixed(4),
          ...vals,
          pt.iddUa.toFixed(3),
          pt.powerUw.toFixed(3),
        ].join(',');
      });
      const blob = new Blob([[header, ...lines].join('\n')], {
        type: 'text/csv;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cellName.toLowerCase()}_spice_tran.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else if (analysisMode === 'sparam' && rfNetworkResult) {
      const header = [
        'freq_MHz',
        'S11_dB',
        'S11_deg',
        'S21_dB',
        'S21_deg',
        'S12_dB',
        'S12_deg',
        'S22_dB',
        'S22_deg',
        'Rollett_K',
        'MSG_MAG_dB',
        'H21_dB',
      ].join(',');
      const lines = rfNetworkResult.points.map((p) =>
        [
          p.freqMHz.toExponential(4),
          p.s11.magDb,
          p.s11.phaseDeg,
          p.s21.magDb,
          p.s21.phaseDeg,
          p.s12.magDb,
          p.s12.phaseDeg,
          p.s22.magDb,
          p.s22.phaseDeg,
          p.rollettK,
          p.msgMagDb,
          p.h21Db,
        ].join(',')
      );
      const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cellName.toLowerCase()}_sparam_Z${rfZ0Ohm}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else if (analysisMode === 'zparam' && rfNetworkResult) {
      const header = [
        'freq_MHz',
        'Z11_re_ohm',
        'Z11_im_ohm',
        'Z21_re_ohm',
        'Z21_im_ohm',
        'Z12_re_ohm',
        'Z12_im_ohm',
        'Z22_re_ohm',
        'Z22_im_ohm',
      ].join(',');
      const lines = rfNetworkResult.points.map((p) =>
        [
          p.freqMHz.toExponential(4),
          p.z11.re.toFixed(3),
          p.z11.im.toFixed(3),
          p.z21.re.toFixed(3),
          p.z21.im.toFixed(3),
          p.z12.re.toFixed(3),
          p.z12.im.toFixed(3),
          p.z22.re.toFixed(3),
          p.z22.im.toFixed(3),
        ].join(',')
      );
      const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cellName.toLowerCase()}_zparam.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else if (analysisMode === 'noise' && noiseResult) {
      const header = [
        'freq_Hz',
        'Gain_dB',
        'Vout_total_nV_rtHz',
        'Vin_total_nV_rtHz',
        'Vout_thermal_nV_rtHz',
        'Vout_flicker_nV_rtHz',
        'NoiseFigure_dB',
      ].join(',');
      const lines = noiseResult.points.map((p) =>
        [
          p.freqHz.toExponential(4),
          p.gainDb,
          p.vOutTotalNvRtHz,
          p.vInTotalNvRtHz,
          p.vOutThermalNvRtHz,
          p.vOutFlickerNvRtHz,
          p.noiseFigureDb,
        ].join(',')
      );
      const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cellName.toLowerCase()}_spice_noise.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const header = [
        `Vin(${dcSweepResult.sweepInput})[V]`,
        `Vout(${dcSweepResult.primaryOutput})[V]`,
        'Gain_dVout_dVin',
        'Idd_uA',
      ].join(',');
      const lines = dcSweepResult.points.map((pt) =>
        [
          pt.vIn.toFixed(4),
          (pt.nodeVoltages[dcSweepResult.primaryOutput] ?? 0).toFixed(4),
          pt.gain.toFixed(3),
          pt.iddUa.toFixed(3),
        ].join(',')
      );
      const blob = new Blob([[header, ...lines].join('\n')], {
        type: 'text/csv;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cellName.toLowerCase()}_spice_dc_vtc.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  useEffect(() => {
    setTranView(FULL_SCOPE_VIEW);
    setDcView(FULL_SCOPE_VIEW);
    setAcView(FULL_SCOPE_VIEW);
  }, [presetSignature]);

  useEffect(() => {
    if (!isFullModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullModalOpen]);

  // Interactive SVG Oscilloscope Renderer for Transient (.TRAN)
  const renderTransientChart = (isLarge = false) => {
    const allPts = tranResult.points;
    if (isSimulatingTran && allPts.length === 0) {
      return (
        <div className="p-6 text-center text-xs text-sky-300 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span className="font-mono">
            {lang === 'en'
              ? `Running SPICE .TRAN (${tranProgress?.pct ?? 10}%)...`
              : `SPICE .TRAN çözülüyor (%${tranProgress?.pct ?? 10})...`}
          </span>
        </div>
      );
    }
    if (allPts.length === 0 || visibleSignals.length === 0) {
      return (
        <div className="p-6 text-center text-xs text-slate-400 bg-slate-950 rounded-xl border border-slate-800">
          {lang === 'en'
            ? 'No active signals selected for oscilloscope display.'
            : 'Osiloskopta gösterilecek aktif sinyal seçilmedi.'}
        </div>
      );
    }

    const totalMinTime = allPts[0].timeNs;
    const totalMaxTime = Math.max(totalMinTime + 0.1, allPts[allPts.length - 1].timeNs);
    const totalTimeSpan = Math.max(1e-6, totalMaxTime - totalMinTime);
    const winStart = totalMinTime + tranView.x0 * totalTimeSpan;
    const winEnd = totalMinTime + tranView.x1 * totalTimeSpan;
    const winSpan = Math.max(1e-6, winEnd - winStart);
    const isTranZoomed = isScopeZoomed(tranView);

    // Slice visible window (keeping 1 boundary point on either side so edge strokes reach borders cleanly)
    let startIdx = 0;
    let endIdx = allPts.length - 1;
    if (isTranZoomed) {
      while (startIdx < allPts.length - 2 && allPts[startIdx + 1].timeNs < winStart) startIdx++;
      while (endIdx > startIdx + 1 && allPts[endIdx - 1].timeNs > winEnd) endIdx--;
    }
    const pts = allPts.slice(startIdx, endIdx + 1);

    const width = isLarge ? 1160 : 395;
    const padL = isLarge ? 66 : 44;
    const padR = isLarge ? 18 : 14;
    const padT = isLarge ? 22 : 16;
    const padB = isLarge ? 30 : 26;
    const plotW = width - padL - padR;

    const maxIdd = Math.max(
      10,
      ...pts.map((p) => p.iddUa)
    );

    const xOf = (tNs: number) =>
      padL + ((tNs - winStart) / Math.max(1e-6, winSpan)) * plotW;

    const tranClipId = isLarge ? 'clip-scope-tran-large' : 'clip-scope-tran-inline';
    const formatTranRange = (fx0: number, fx1: number) => {
      const tA = winStart + fx0 * winSpan;
      const tB = winStart + fx1 * winSpan;
      const dec = winSpan < 1 ? 3 : 2;
      return `${tA.toFixed(dec)}ns → ${tB.toFixed(dec)}ns`;
    };

    const gridFracs = isLarge
      ? [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
      : [0, 0.25, 0.5, 0.75, 1];
    const axisFont = isLarge ? 11 : 9.5;
    const subFont = isLarge ? 9.5 : 7.8;

    const pickTranIdxFromFrac = (frac: number) => {
      const targetT = winStart + frac * winSpan;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.abs(pts[i].timeNs - targetT);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const activeHoverIdx =
      hoverIndexTran !== null && hoverIndexTran < pts.length
        ? hoverIndexTran
        : pts.length - 1;
    const hoverPt = pts[activeHoverIdx] ?? pts[pts.length - 1];

    if (plotDisplayMode === 'stacked') {
      const rowH = isLarge ? 104 : 48;
      const iddRowH = isLarge ? 82 : 42;
      const gap = isLarge ? 10 : 8;
      const height =
        padT +
        visibleSignals.length * (rowH + gap) +
        iddRowH +
        padB;

      return (
        <div className="space-y-1.5">
          <InteractivePlotSurface
            lang={lang}
            view={tranView}
            onChangeView={setTranView}
            plotFracs={{
              left: padL / width,
              right: padR / width,
              top: padT / height,
              bottom: padB / height,
            }}
            allowYZoom={false}
            suppressLeftBoxZoom={isSiliconReplayActive}
            formatRangeLabel={formatTranRange}
            isLarge={isLarge}
            testId={isLarge ? 'scope-tran-surface' : 'inline-tran-surface'}
          >
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl select-none cursor-crosshair shadow-inner touch-pan-y"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX =
                ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
              const frac = Math.max(
                0,
                Math.min(1, (relX - padL) / Math.max(1, plotW))
              );
              const idx = pickTranIdxFromFrac(frac);
              setHoverIndexTran(idx);
              if (isSiliconReplayActive && onSeekSiliconReplayTimeNs && e.buttons === 1) {
                onSeekSiliconReplayTimeNs(winStart + frac * winSpan);
              }
            }}
            onClick={(e) => {
              if (!isSiliconReplayActive || !onSeekSiliconReplayTimeNs) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
              const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
              onSeekSiliconReplayTimeNs(winStart + frac * winSpan);
            }}
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              const t = e.touches[0];
              if (!t) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
              const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
              setHoverIndexTran(pickTranIdxFromFrac(frac));
            }}
            onTouchMove={(e) => {
              if (e.touches.length !== 1 || isTranZoomed) return;
              const t = e.touches[0];
              if (!t) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
              const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
              setHoverIndexTran(pickTranIdxFromFrac(frac));
            }}
            onMouseLeave={() => setHoverIndexTran(null)}
          >
            <defs>
              <clipPath id={tranClipId}>
                <rect x={padL} y={padT} width={plotW} height={height - padT - padB} />
              </clipPath>
            </defs>
            {/* Vertical Time Grid Lines */}
            {gridFracs.map((f, gi) => {
              const gx = padL + f * plotW;
              const gt = (winStart + f * winSpan).toFixed(winSpan < 1 ? 3 : 2);
              return (
                <g key={gi}>
                  <line
                    x1={gx}
                    y1={padT}
                    x2={gx}
                    y2={height - padB}
                    stroke={isLarge && gi % 2 === 0 ? '#1e293b' : '#141e30'}
                    strokeDasharray="3 3"
                  />
                  {(!isLarge || gi % 2 === 0) && (
                    <text
                      x={gx}
                      y={height - 8}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize={axisFont}
                      fontFamily="monospace"
                    >
                      {gt}ns
                    </text>
                  )}
                </g>
              );
            })}

            {/* Stacked Signal Channels (supports per-channel Auto-Y zoom for mV-level analog sine waves!) */}
            {visibleSignals.map((sig, sIdx) => {
              const topY = padT + sIdx * (rowH + gap);
              const botY = topY + rowH;
              const midY = topY + rowH * 0.5;

              // Pad digital rails slightly [-14% .. +114% VDD] so genuine Miller Cgd overshoot (>VDD) & undershoot (<0V) spikes render visibly!
              let yMinV = -0.14 * Math.max(0.1, simVdd);
              let yMaxV = 1.14 * Math.max(0.1, simVdd);
              if (autoScaleY) {
                let lo = Infinity;
                let hi = -Infinity;
                for (const pt of pts) {
                  const v = pt.nodeVoltages[sig.name] ?? 0;
                  if (v < lo) lo = v;
                  if (v > hi) hi = v;
                }
                const span = hi - lo;
                if (Number.isFinite(lo) && Number.isFinite(hi)) {
                  const pad = Math.max(0.002, span * 0.18);
                  yMinV = lo - pad;
                  yMaxV = hi + pad;
                  if (yMaxV - yMinV < 0.004) {
                    const c = (lo + hi) * 0.5;
                    yMinV = c - 0.01;
                    yMaxV = c + 0.01;
                  }
                }
              }

              const yOfV = (v: number) =>
                botY -
                3 -
                ((Math.max(yMinV, Math.min(yMaxV, v)) - yMinV) /
                  Math.max(1e-6, yMaxV - yMinV)) *
                  (rowH - 6);

              const pathD = pts
                .map((pt, i) => {
                  const x = xOf(pt.timeNs);
                  const y = yOfV(pt.nodeVoltages[sig.name] ?? 0);
                  return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');

              const hoverV = hoverPt.nodeVoltages[sig.name] ?? 0;
              const spanMv = (yMaxV - yMinV) * 1000;

              return (
                <g key={sig.name}>
                  {/* Channel Lane Background */}
                  <rect
                    x={padL}
                    y={topY}
                    width={plotW}
                    height={rowH}
                    fill="#090d16"
                    stroke="#1e293b"
                    rx={3}
                  />
                  {/* Rail & Center reference lines (0V, VDD/2, VDD — makes Miller overshoot/undershoot immediately clear!) */}
                  {!autoScaleY && (
                    <>
                      <line
                        x1={padL}
                        y1={yOfV(simVdd)}
                        x2={padL + plotW}
                        y2={yOfV(simVdd)}
                        stroke="#334155"
                        strokeWidth={0.75}
                        strokeDasharray="2 3"
                      />
                      <line
                        x1={padL}
                        y1={yOfV(0)}
                        x2={padL + plotW}
                        y2={yOfV(0)}
                        stroke="#334155"
                        strokeWidth={0.75}
                        strokeDasharray="2 3"
                      />
                    </>
                  )}
                  <line
                    x1={padL}
                    y1={midY}
                    x2={padL + plotW}
                    y2={midY}
                    stroke="#1e293b"
                    strokeDasharray="2 2"
                  />
                  {/* Y axis labels */}
                  <text
                    x={padL - 6}
                    y={topY + (isLarge ? 16 : 11)}
                    textAnchor="end"
                    fill={sig.color}
                    fontSize={axisFont}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {sig.name.length > (isLarge ? 9 : 6) ? sig.name.slice(0, isLarge ? 9 : 6) : sig.name}
                  </text>
                  <text
                    x={padL - 6}
                    y={botY - (isLarge ? 6 : 3)}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize={subFont}
                    fontFamily="monospace"
                  >
                    {autoScaleY
                      ? spanMv < 150
                        ? `±${(spanMv / 2).toFixed(0)}mV`
                        : `${yMinV.toFixed(2)}–${yMaxV.toFixed(2)}`
                      : sig.role}
                  </text>

                  {/* Waveform trace */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke={sig.color}
                    strokeWidth={isLarge ? 2.4 : 2}
                    clipPath={`url(#${tranClipId})`}
                  />
                  {pts.length <= 65 && (
                    <g clipPath={`url(#${tranClipId})`}>
                      {pts.map((pt, pIdx) => (
                        <circle
                          key={pIdx}
                          cx={xOf(pt.timeNs)}
                          cy={yOfV(pt.nodeVoltages[sig.name] ?? 0)}
                          r={isLarge ? 2.6 : 2.0}
                          fill={sig.color}
                        />
                      ))}
                    </g>
                  )}

                  {/* Live value pill at right of lane */}
                  <text
                    x={padL + plotW - 8}
                    y={topY + (isLarge ? 16 : 12)}
                    textAnchor="end"
                    fill={sig.color}
                    fontSize={axisFont}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {hoverV.toFixed(3)}V
                  </text>

                  {/* Cursor dot */}
                  {hoverIndexTran !== null && (
                    <circle
                      cx={xOf(hoverPt.timeNs)}
                      cy={yOfV(hoverV)}
                      r={isLarge ? 4.5 : 3.5}
                      fill={sig.color}
                      stroke="#0f172a"
                      strokeWidth={1.4}
                    />
                  )}
                </g>
              );
            })}

            {/* Bottom Channel: Dynamic Supply Current I_DD(t) */}
            {(() => {
              const topY =
                padT + visibleSignals.length * (rowH + gap);
              const botY = topY + iddRowH;
              const yOfI = (iUa: number) =>
                botY -
                4 -
                (Math.max(0, Math.min(maxIdd, iUa)) / maxIdd) * (iddRowH - 8);

              const pathI = pts
                .map((pt, i) => {
                  const x = xOf(pt.timeNs);
                  const y = yOfI(pt.iddUa);
                  return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');

              return (
                <g>
                  <rect
                    x={padL}
                    y={topY}
                    width={plotW}
                    height={iddRowH}
                    fill="#090d16"
                    stroke="#1e293b"
                    rx={3}
                  />
                  <text
                    x={padL - 6}
                    y={topY + (isLarge ? 16 : 12)}
                    textAnchor="end"
                    fill="#f43f5e"
                    fontSize={axisFont}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    I(VDD)
                  </text>
                  <text
                    x={padL - 6}
                    y={botY - (isLarge ? 6 : 3)}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize={subFont}
                    fontFamily="monospace"
                  >
                    µA
                  </text>
                  <path
                    d={pathI}
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth={isLarge ? 2 : 1.6}
                    clipPath={`url(#${tranClipId})`}
                  />
                  <text
                    x={padL + plotW - 8}
                    y={topY + (isLarge ? 16 : 12)}
                    textAnchor="end"
                    fill="#fb7185"
                    fontSize={axisFont}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {hoverPt.iddUa.toFixed(1)} µA
                  </text>
                </g>
              );
            })()}

            {/* Interactive Crosshair Cursor Line */}
            {hoverIndexTran !== null && (
              <line
                x1={xOf(hoverPt.timeNs)}
                y1={padT}
                x2={xOf(hoverPt.timeNs)}
                y2={height - padB}
                stroke="#e2e8f0"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
            )}

            {/* Synchronized SPICE-on-Silicon Live Amber Playhead */}
            {isSiliconReplayActive && siliconReplayTimeNs !== null && (() => {
              const rx = xOf(siliconReplayTimeNs);
              const tTag =
                siliconReplayTimeNs < 1
                  ? `${(siliconReplayTimeNs * 1000).toFixed(0)}ps`
                  : `${siliconReplayTimeNs.toFixed(2)}ns`;
              return (
                <g data-testid="tran-silicon-playhead">
                  <line
                    x1={rx}
                    y1={padT}
                    x2={rx}
                    y2={height - padB}
                    stroke="#fbbf24"
                    strokeWidth={2.2}
                  />
                  <rect
                    x={Math.max(padL, Math.min(width - padR - 46, rx - 23))}
                    y={Math.max(1, padT - 14)}
                    width={46}
                    height={13}
                    rx={3.5}
                    fill="#f59e0b"
                  />
                  <text
                    x={Math.max(padL + 23, Math.min(width - padR - 23, rx))}
                    y={Math.max(10.5, padT - 4.5)}
                    textAnchor="middle"
                    fill="#020617"
                    fontSize={8.5}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    ⚡{tTag}
                  </text>
                </g>
              );
            })()}

            {/* Pro Dual Measurement Cursors C1 (Cyan) & C2 (Amber) */}
            {showTranCursors && allPts.length > 1 && (() => {
              const i1 = Math.min(allPts.length - 1, Math.max(0, Math.round(cursor1Frac * (allPts.length - 1))));
              const i2 = Math.min(allPts.length - 1, Math.max(0, Math.round(cursor2Frac * (allPts.length - 1))));
              const x1 = xOf(allPts[i1].timeNs);
              const x2 = xOf(allPts[i2].timeNs);
              return (
                <g>
                  <rect
                    x={Math.min(x1, x2)}
                    y={padT}
                    width={Math.abs(x2 - x1)}
                    height={height - padT - padB}
                    fill="#38bdf8"
                    fillOpacity={0.07}
                  />
                  <line x1={x1} y1={padT} x2={x1} y2={height - padB} stroke="#22d3ee" strokeWidth={1.7} />
                  <rect x={x1 - 11} y={padT - 14} width={22} height={13} rx={3} fill="#0891b2" />
                  <text x={x1} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={9} fontWeight="bold" fontFamily="monospace">
                    C1
                  </text>
                  <line x1={x2} y1={padT} x2={x2} y2={height - padB} stroke="#fbbf24" strokeWidth={1.7} />
                  <rect x={x2 - 11} y={padT - 14} width={22} height={13} rx={3} fill="#d97706" />
                  <text x={x2} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={9} fontWeight="bold" fontFamily="monospace">
                    C2
                  </text>
                </g>
              );
            })()}
          </svg>
          </InteractivePlotSurface>
        </div>
      );
    }

    // OVERLAY MODE: All voltages superimposed on [-14% .. +114% VDD] axis (supports 2D X+Y mouse zoom!)
    const mainH = isLarge ? 360 : 170;
    const iddH = isLarge ? 96 : 50;
    const gap = isLarge ? 14 : 12;
    const height = padT + mainH + gap + iddH + padB;
    let baseOvMin = -0.14 * Math.max(0.1, simVdd);
    let baseOvMax = 1.14 * Math.max(0.1, simVdd);
    if (autoScaleY && visibleSignals.length > 0) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const pt of pts) {
        for (const sig of visibleSignals) {
          const v = pt.nodeVoltages[sig.name] ?? 0;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      if (Number.isFinite(lo) && Number.isFinite(hi)) {
        const pad = Math.max(0.005, (hi - lo) * 0.15);
        baseOvMin = lo - pad;
        baseOvMax = hi + pad;
      }
    }
    const [ovMin, ovMax] = applyYViewRange(baseOvMin, baseOvMax, tranView);
    const yOfV = (v: number) =>
      padT +
      mainH -
      ((v - ovMin) / Math.max(1e-5, ovMax - ovMin)) *
        mainH;

    return (
      <InteractivePlotSurface
        lang={lang}
        view={tranView}
        onChangeView={setTranView}
        plotFracs={{
          left: padL / width,
          right: padR / width,
          top: padT / height,
          bottom: (gap + iddH + padB) / height,
        }}
        allowYZoom
        suppressLeftBoxZoom={isSiliconReplayActive}
        formatRangeLabel={formatTranRange}
        isLarge={isLarge}
        testId={isLarge ? 'scope-tran-surface' : 'inline-tran-surface'}
      >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full bg-slate-950 border border-slate-800 rounded-xl select-none cursor-crosshair shadow-inner touch-pan-y"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX =
            ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const frac = Math.max(
            0,
            Math.min(1, (relX - padL) / Math.max(1, plotW))
          );
          const idx = pickTranIdxFromFrac(frac);
          setHoverIndexTran(idx);
          if (isSiliconReplayActive && onSeekSiliconReplayTimeNs && e.buttons === 1) {
            onSeekSiliconReplayTimeNs(winStart + frac * winSpan);
          }
        }}
        onClick={(e) => {
          if (!isSiliconReplayActive || !onSeekSiliconReplayTimeNs) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
          onSeekSiliconReplayTimeNs(winStart + frac * winSpan);
        }}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const t = e.touches[0];
          if (!t) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
          setHoverIndexTran(pickTranIdxFromFrac(frac));
        }}
        onTouchMove={(e) => {
          if (e.touches.length !== 1 || isTranZoomed) return;
          const t = e.touches[0];
          if (!t) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
          setHoverIndexTran(pickTranIdxFromFrac(frac));
        }}
        onMouseLeave={() => setHoverIndexTran(null)}
      >
        <defs>
          <clipPath id={`${tranClipId}-ov`}>
            <rect x={padL} y={padT} width={plotW} height={mainH} />
          </clipPath>
          <clipPath id={`${tranClipId}-idd`}>
            <rect x={padL} y={padT + mainH + gap} width={plotW} height={iddH} />
          </clipPath>
        </defs>
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={mainH}
          fill="#090d16"
          stroke="#1e293b"
          rx={4}
        />

        {/* Horizontal Voltage Grid (dynamic for Y-zoom!) */}
        {[0, 0.25, 0.5, 0.75, 1].map((f, idx) => {
          const valV = ovMin + f * (ovMax - ovMin);
          const vy = yOfV(valV);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={vy}
                x2={padL + plotW}
                y2={vy}
                stroke="#1e293b"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 5}
                y={vy + 3}
                textAnchor="end"
                fill="#64748b"
                fontSize={9}
                fontFamily="monospace"
              >
                {valV.toFixed(ovMax - ovMin < 0.3 ? 3 : 2)}V
              </text>
            </g>
          );
        })}

        {/* Vertical Time Grid */}
        {gridFracs.map((f, gi) => {
          const gx = padL + f * plotW;
          return (
            <g key={gi}>
              <line
                x1={gx}
                y1={padT}
                x2={gx}
                y2={height - padB}
                stroke={isLarge && gi % 2 === 0 ? '#1e293b' : '#141e30'}
                strokeDasharray="3 3"
              />
              {(!isLarge || gi % 2 === 0) && (
                <text
                  x={gx}
                  y={height - 8}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize={axisFont}
                  fontFamily="monospace"
                >
                  {(winStart + f * winSpan).toFixed(winSpan < 1 ? 3 : 2)}ns
                </text>
              )}
            </g>
          );
        })}

        {/* Signal Traces */}
        {visibleSignals.map((sig) => {
          const pathD = pts
            .map((pt, i) => {
              const x = xOf(pt.timeNs);
              const y = yOfV(pt.nodeVoltages[sig.name] ?? 0);
              return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <g key={sig.name}>
              <path
                d={pathD}
                fill="none"
                stroke={sig.color}
                strokeWidth={2.2}
                clipPath={`url(#${tranClipId}-ov)`}
              />
              {pts.length <= 65 && (
                <g clipPath={`url(#${tranClipId}-ov)`}>
                  {pts.map((pt, pIdx) => (
                    <circle
                      key={pIdx}
                      cx={xOf(pt.timeNs)}
                      cy={yOfV(pt.nodeVoltages[sig.name] ?? 0)}
                      r={isLarge ? 2.6 : 2.1}
                      fill={sig.color}
                    />
                  ))}
                </g>
              )}
            </g>
          );
        })}

        {/* I_DD Subplot */}
        {(() => {
          const topY = padT + mainH + gap;
          const botY = topY + iddH;
          const yOfI = (iUa: number) =>
            botY -
            4 -
            (Math.max(0, Math.min(maxIdd, iUa)) / maxIdd) * (iddH - 8);
          const pathI = pts
            .map((pt, i) => {
              const x = xOf(pt.timeNs);
              const y = yOfI(pt.iddUa);
              return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <g>
              <rect
                x={padL}
                y={topY}
                width={plotW}
                height={iddH}
                fill="#090d16"
                stroke="#1e293b"
                rx={4}
              />
              <text
                x={padL - 5}
                y={topY + 13}
                textAnchor="end"
                fill="#fb7185"
                fontSize={9}
                fontWeight="bold"
                fontFamily="monospace"
              >
                I_DD
              </text>
              <path
                d={pathI}
                fill="none"
                stroke="#f43f5e"
                strokeWidth={1.8}
                clipPath={`url(#${tranClipId}-idd)`}
              />
            </g>
          );
        })()}

        {hoverIndexTran !== null && (
          <line
            x1={xOf(hoverPt.timeNs)}
            y1={padT}
            x2={xOf(hoverPt.timeNs)}
            y2={height - padB}
            stroke="#e2e8f0"
            strokeWidth={1}
            strokeDasharray="2 2"
          />
        )}

        {/* Synchronized SPICE-on-Silicon Live Amber Playhead (Overlay Mode) */}
        {isSiliconReplayActive && siliconReplayTimeNs !== null && (() => {
          const rx = xOf(siliconReplayTimeNs);
          const tTag =
            siliconReplayTimeNs < 1
              ? `${(siliconReplayTimeNs * 1000).toFixed(0)}ps`
              : `${siliconReplayTimeNs.toFixed(2)}ns`;
          return (
            <g data-testid="tran-silicon-playhead-overlay">
              <line
                x1={rx}
                y1={padT}
                x2={rx}
                y2={height - padB}
                stroke="#fbbf24"
                strokeWidth={2.2}
              />
              <rect
                x={Math.max(padL, Math.min(width - padR - 46, rx - 23))}
                y={Math.max(1, padT - 14)}
                width={46}
                height={13}
                rx={3.5}
                fill="#f59e0b"
              />
              <text
                x={Math.max(padL + 23, Math.min(width - padR - 23, rx))}
                y={Math.max(10.5, padT - 4.5)}
                textAnchor="middle"
                fill="#020617"
                fontSize={8.5}
                fontWeight="bold"
                fontFamily="monospace"
              >
                ⚡{tTag}
              </text>
            </g>
          );
        })()}

        {/* Pro Dual Measurement Cursors C1 (Cyan) & C2 (Amber) in Overlay Mode too! */}
        {showTranCursors && allPts.length > 1 && (() => {
          const i1 = Math.min(allPts.length - 1, Math.max(0, Math.round(cursor1Frac * (allPts.length - 1))));
          const i2 = Math.min(allPts.length - 1, Math.max(0, Math.round(cursor2Frac * (allPts.length - 1))));
          const x1 = xOf(allPts[i1].timeNs);
          const x2 = xOf(allPts[i2].timeNs);
          return (
            <g>
              <rect
                x={Math.min(x1, x2)}
                y={padT}
                width={Math.abs(x2 - x1)}
                height={height - padT - padB}
                fill="#38bdf8"
                fillOpacity={0.07}
              />
              <line x1={x1} y1={padT} x2={x1} y2={height - padB} stroke="#22d3ee" strokeWidth={1.7} />
              <rect x={x1 - 11} y={padT - 14} width={22} height={13} rx={3} fill="#0891b2" />
              <text x={x1} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={9} fontWeight="bold" fontFamily="monospace">
                C1
              </text>
              <line x1={x2} y1={padT} x2={x2} y2={height - padB} stroke="#fbbf24" strokeWidth={1.7} />
              <rect x={x2 - 11} y={padT - 14} width={22} height={13} rx={3} fill="#d97706" />
              <text x={x2} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={9} fontWeight="bold" fontFamily="monospace">
                C2
              </text>
            </g>
          );
        })()}
      </svg>
      </InteractivePlotSurface>
    );
  };

  // Universal list of all biasable DC operating-point pins for .AC / .NOISE / .S-PARAM / .OP
  // (NEVER hidden on unknown/imported SPICE circuits! Includes active AC ports, driven inputs,
  //  explicit DC/IDC pins, and any bias-named / pure-gate nets automatically!)
  const acBiasPinList = useMemo(() => {
    const validNonRail = new Set(
      simNets
        .filter((n) => !n.isGround && !n.isSupply && n.name !== '0')
        .map((n) => n.name)
    );
    const out: string[] = [];
    const add = (nm?: string) => {
      if (!nm || !validNonRail.has(nm) || out.includes(nm)) return;
      out.push(nm);
    };
    add(activeAcInput);
    if (isAcDiffMode) add(activeAcRefInput);
    for (const nm of activeDrivenNets) add(nm);
    for (const [nm, cfg] of Object.entries(pinStimuli)) {
      if (cfg.kind === 'dc' || cfg.kind === 'sine' || cfg.kind === 'idc' || cfg.kind === 'high' || cfg.kind === 'low') {
        add(nm);
      }
    }
    // Also surface any net whose name screams analog bias (VBIAS, VB1, VCASC, VCM, IBIAS, IREF)
    // unless the user explicitly marked it Hi-Z ('none')!
    for (const n of simNets) {
      if (!validNonRail.has(n.name)) continue;
      if (pinStimuli[n.name]?.kind === 'none') continue;
      if (/^(v?bias\d*|vb\d*|vcasc\d*|vcm\d*|vref\d*|ibias\d*|iref\d*)$/i.test(n.name.trim())) {
        add(n.name);
      }
    }
    return out;
  }, [simNets, activeAcInput, isAcDiffMode, activeAcRefInput, activeDrivenNets, pinStimuli]);

  // 1-Click Smart Auto-Bias for .AC / .OP / RF: populates explicit DC bias voltages for ALL bias pins!
  // Uses exact sweet-spot VM for single-ended inverters/CS amps, VDD/2 for diff inputs, and smart Vgs for NMOS/PMOS bias gates!
  const handleAutoBiasAc = useCallback(() => {
    const nextPatch: Record<string, PinStimulusConfig> = {};
    const addDriven: string[] = [];
    const halfVdd = Number((simVdd * 0.5).toFixed(2));
    const singleEndedSweetSpot =
      !isAcDiffMode &&
      acBodeResult?.metrics.biasVinV !== undefined &&
      acBodeResult.metrics.biasVinV > 0.08 &&
      acBodeResult.metrics.biasVinV < simVdd - 0.08
        ? Number(acBodeResult.metrics.biasVinV.toFixed(3))
        : halfVdd;

    for (const pin of acBiasPinList) {
      if (pinStimuli[pin]?.kind === 'idc') continue; // preserve user current source
      addDriven.push(pin);
      if (pin === activeAcInput) {
        nextPatch[pin] = {
          ...(pinStimuli[pin] || {}),
          kind: pinStimuli[pin]?.kind === 'sine' ? 'sine' : 'dc',
          dcV: isAcDiffMode ? halfVdd : singleEndedSweetSpot,
        };
      } else if (isAcDiffMode && pin === activeAcRefInput) {
        nextPatch[pin] = {
          ...(pinStimuli[pin] || {}),
          kind: pinStimuli[pin]?.kind === 'sine' ? 'sine' : 'dc',
          dcV: halfVdd,
        };
      } else {
        // Inspect whether this bias pin drives predominantly PMOS gates or NMOS gates
        const pGateCount = simMosfets.filter((m) => m.type === 'pmos' && m.gateNet === pin).length;
        const nGateCount = simMosfets.filter((m) => m.type === 'nmos' && m.gateNet === pin).length;
        const smartV =
          pGateCount > 0 && nGateCount === 0
            ? Number(Math.max(0.25, simVdd - 0.65).toFixed(2))
            : nGateCount > 0 && pGateCount === 0
            ? Number(Math.min(simVdd - 0.25, 0.65).toFixed(2))
            : halfVdd;
        nextPatch[pin] = {
          ...(pinStimuli[pin] || {}),
          kind: 'dc',
          dcV: smartV,
        };
      }
    }
    if (Object.keys(nextPatch).length > 0) {
      setPinStimuli((prev) => ({ ...prev, ...nextPatch }));
      setCustomDrivenNets((prev) => Array.from(new Set([...prev, ...addDriven])));
    }
  }, [acBiasPinList, pinStimuli, activeAcInput, isAcDiffMode, activeAcRefInput, simVdd, simMosfets, acBodeResult]);

  // Universal Always-Visible DC Bias & Operating Point Sources Workbench (used in inline .AC, RF/Noise & Pro Scope!)
  const renderUniversalAcBiasPanel = (testPrefix: string, alwaysExpanded = false) => {
    const bsimSpec = simEngine === 'ngspice' ? ngAcResult?.specCard ?? null : null;
    const latestOp = simEngine === 'ngspice' ? ngAcResult?.opResult ?? ngOpResult : fastOpResult;
    const outDcV = latestOp?.nodeVoltages?.[activeAcOutput];
    const satOk = bsimSpec ? bsimSpec.satCount === bsimSpec.totalMos && bsimSpec.totalMos > 0 : null;
    const acBiasPinSet = new Set(acBiasPinList);
    const addableNodes = selectSignalCandidates
      .filter((p) => !acBiasPinSet.has(p.name))
      .slice(0, 150);
    const isExpanded = alwaysExpanded || openAcBiasDrawer;

    return (
      <div
        data-testid={`${testPrefix}-dc-bias-panel`}
        className="bg-slate-950/90 border border-amber-500/35 rounded-xl overflow-hidden"
      >
        <div className="px-2.5 py-2 flex items-center justify-between flex-wrap gap-1.5 bg-amber-950/20">
          <button
            type="button"
            data-testid={`${testPrefix}-drawer-bias`}
            onClick={() => {
              if (!alwaysExpanded) setOpenAcBiasDrawer((v) => !v);
            }}
            className={`flex items-center gap-1.5 text-left min-w-0 ${alwaysExpanded ? 'cursor-default' : 'cursor-pointer'}`}
          >
            {!alwaysExpanded &&
              (isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ))}
            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[10.5px] font-bold text-amber-200 whitespace-nowrap">
              {testPrefix === 'scope-ac'
                ? lang === 'en'
                  ? 'DC Bias (OP)'
                  : 'DC Bias (OP)'
                : lang === 'en'
                ? 'DC Bias & Sources (OP)'
                : 'DC Kutuplama (Bias) & Kaynaklar'}
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {bsimSpec && bsimSpec.totalMos > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold border ${
                  satOk
                    ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                    : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                }`}
                title={
                  lang === 'en'
                    ? 'Transistors in Saturation at current DC operating point'
                    : 'Mevcut DC çalışma noktasında Doyum (SAT) bölgesindeki transistörler'
                }
              >
                SAT {bsimSpec.satCount}/{bsimSpec.totalMos}
                {outDcV !== undefined && Number.isFinite(outDcV) ? ` · Vo=${outDcV.toFixed(2)}V` : ''}
              </span>
            )}
            <button
              type="button"
              data-testid={`${testPrefix}-auto-bias-btn`}
              onClick={handleAutoBiasAc}
              className="px-2 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/55 text-amber-200 font-bold text-[9.5px] flex items-center gap-1 transition cursor-pointer"
              title={
                lang === 'en'
                  ? 'Auto-populate smart DC operating-point bias voltages on all input & bias pins'
                  : 'Tüm giriş ve bias pinlerine akıllı DC çalışma noktası voltajlarını tek tıkla doldur'
              }
            >
              <Sparkles className="w-2.5 h-2.5 shrink-0" />
              <span>{lang === 'en' ? 'Auto-Bias' : 'Oto-Bias'}</span>
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="px-2.5 pb-2.5 pt-2 border-t border-slate-800/80 space-y-2">
            {acBiasPinList.length === 0 ? (
              <div className="text-[10px] text-slate-400 italic">
                {lang === 'en'
                  ? 'Select a node below to apply a DC voltage (VDC) or current (IDC) bias.'
                  : 'DC voltaj (VDC) veya akım (IDC) kutuplaması eklemek için aşağıdan düğüm seçin.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {acBiasPinList.map((pinName) => {
                  const cfg = pinStimuli[pinName];
                  const isIdc = cfg?.kind === 'idc';
                  const idcDir = cfg?.idcDirection ?? 'from_vdd';
                  const isAcPos = pinName === activeAcInput;
                  const isAcNeg = isAcDiffMode && pinName === activeAcRefInput;
                  const explicitDc = pinName in analogFixedBias ? analogFixedBias[pinName] : null;
                  const displayDcV =
                    explicitDc !== null
                      ? explicitDc
                      : isAcPos && acBodeResult
                      ? acBodeResult.metrics.biasVinV
                      : Number((simVdd * 0.5).toFixed(2));
                  const displayUa = cfg?.currentUa ?? 20;

                  const cycleBiasType = () => {
                    if (!isIdc) {
                      updatePinStimulus(pinName, { kind: 'idc', currentUa: displayUa, idcDirection: 'to_gnd' });
                      setCustomDrivenNets((prev) => (prev.includes(pinName) ? prev : [...prev, pinName]));
                    } else if (idcDir === 'to_gnd') {
                      updatePinStimulus(pinName, { kind: 'idc', currentUa: displayUa, idcDirection: 'from_vdd' });
                    } else {
                      updatePinStimulus(pinName, {
                        kind: isAcPos || isAcNeg ? 'sine' : 'dc',
                        dcV: Number((simVdd * 0.5).toFixed(2)),
                      });
                    }
                  };

                  return (
                    <div
                      key={pinName}
                      data-testid={`${testPrefix}-bias-row-${pinName}`}
                      className="flex items-center gap-1.5 text-[10px] bg-slate-900/75 border border-slate-800/90 rounded-lg px-2 py-1"
                    >
                      <div className="flex items-center gap-1 w-20 shrink-0 min-w-0">
                        <span className="font-mono font-bold text-slate-100 truncate" title={pinName}>
                          {pinName}
                        </span>
                        {isAcPos && (
                          <span className="px-1 rounded bg-fuchsia-500/25 border border-fuchsia-400/50 text-[8.5px] font-mono font-extrabold text-fuchsia-200 shrink-0">
                            AC+
                          </span>
                        )}
                        {isAcNeg && (
                          <span className="px-1 rounded bg-cyan-500/25 border border-cyan-400/50 text-[8.5px] font-mono font-extrabold text-cyan-200 shrink-0">
                            AC−
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        data-testid={`${testPrefix}-bias-type-${pinName}`}
                        onClick={cycleBiasType}
                        className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold border shrink-0 transition cursor-pointer ${
                          isIdc
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                            : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                        }`}
                        title={
                          lang === 'en'
                            ? 'Click to toggle VDC (Volts) ↔ IDC↓ (Sink to GND µA) ↔ IDC↑ (Inject from VDD µA)'
                            : 'VDC (Volt) ↔ IDC↓ (GND’ye Akım µA) ↔ IDC↑ (VDD’den Akım µA) arası değiştir'
                        }
                      >
                        {isIdc ? (idcDir === 'to_gnd' ? 'IDC↓' : 'IDC↑') : 'VDC'}
                      </button>

                      {isIdc ? (
                        <>
                          <input
                            type="range"
                            min={0}
                            max={200}
                            step={1}
                            value={Math.min(200, displayUa)}
                            aria-label={`DC Current Bias ${pinName}`}
                            onChange={(e) => {
                              const nextUa = Number(e.target.value);
                              if (Number.isFinite(nextUa)) {
                                updatePinStimulus(pinName, {
                                  kind: 'idc',
                                  currentUa: Math.max(0, nextUa),
                                  idcDirection: idcDir,
                                });
                                setCustomDrivenNets((prev) => (prev.includes(pinName) ? prev : [...prev, pinName]));
                              }
                            }}
                            className="flex-1 min-w-[44px] accent-emerald-400 cursor-pointer"
                          />
                          <div className="flex items-center gap-0.5 shrink-0">
                            <input
                              type="number"
                              data-testid={`${testPrefix}-bias-input-${pinName}`}
                              min={0}
                              max={5000}
                              step={1}
                              value={displayUa}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v) && v >= 0) {
                                  updatePinStimulus(pinName, {
                                    kind: 'idc',
                                    currentUa: v,
                                    idcDirection: idcDir,
                                  });
                                  setCustomDrivenNets((prev) => (prev.includes(pinName) ? prev : [...prev, pinName]));
                                }
                              }}
                              className="w-14 bg-slate-950 border border-slate-700 focus:border-emerald-400 rounded px-1 py-0.5 font-mono text-[10px] font-bold text-emerald-200 text-right focus:outline-none"
                            />
                            <span className="text-[9px] font-mono text-slate-400">µA</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <input
                            type="range"
                            min={0}
                            max={simVdd}
                            step={0.01}
                            value={Math.max(0, Math.min(simVdd, displayDcV))}
                            aria-label={`AC DC Bias ${pinName}`}
                            onChange={(e) => {
                              const nextV = Number(e.target.value);
                              if (Number.isFinite(nextV)) {
                                updatePinStimulus(pinName, {
                                  kind: pinStimuli[pinName]?.kind === 'sine' ? 'sine' : 'dc',
                                  dcV: Number(Math.max(0, Math.min(simVdd, nextV)).toFixed(3)),
                                });
                                setCustomDrivenNets((prev) => (prev.includes(pinName) ? prev : [...prev, pinName]));
                              }
                            }}
                            className="flex-1 min-w-[44px] accent-amber-400 cursor-pointer"
                          />
                          <div className="flex items-center gap-0.5 shrink-0">
                            <input
                              type="number"
                              data-testid={`${testPrefix}-bias-input-${pinName}`}
                              min={0}
                              max={Math.max(5, simVdd)}
                              step={0.01}
                              value={Number(displayDcV.toFixed(3))}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v)) {
                                  updatePinStimulus(pinName, {
                                    kind: pinStimuli[pinName]?.kind === 'sine' ? 'sine' : 'dc',
                                    dcV: Number(Math.max(0, Math.min(Math.max(5, simVdd), v)).toFixed(4)),
                                  });
                                  setCustomDrivenNets((prev) => (prev.includes(pinName) ? prev : [...prev, pinName]));
                                }
                              }}
                              className="w-14 bg-slate-950 border border-slate-700 focus:border-amber-400 rounded px-1 py-0.5 font-mono text-[10px] font-bold text-amber-200 text-right focus:outline-none"
                            />
                            <span className="text-[9px] font-mono text-slate-400">V</span>
                          </div>
                        </>
                      )}

                      {!isAcPos && !isAcNeg && (
                        <button
                          type="button"
                          onClick={() => removeCustomDrivenNet(pinName)}
                          className="p-0.5 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-950/50 transition cursor-pointer shrink-0"
                          title={lang === 'en' ? 'Release pin to Hi-Z (remove DC bias)' : 'Pini serbest bırak (Hi-Z)'}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Add Bias Source to ANY non-rail node in 1 click! */}
            {addableNodes.length > 0 && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[9.5px] text-slate-400">
                  {lang === 'en' ? 'Add DC / Current Bias to any node:' : 'Herhangi bir düğüme DC / Akım Bias ekle:'}
                </span>
                <select
                  value=""
                  data-testid={`${testPrefix}-add-bias-pin`}
                  onChange={(e) => {
                    const nm = e.target.value;
                    if (!nm) return;
                    setCustomDrivenNets((prev) => (prev.includes(nm) ? prev : [...prev, nm]));
                    updatePinStimulus(nm, {
                      kind: 'dc',
                      dcV: Number((simVdd * 0.5).toFixed(2)),
                    });
                  }}
                  className="bg-slate-900 border border-amber-500/45 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-200 cursor-pointer"
                >
                  <option value="">{lang === 'en' ? '+ Add Bias Pin…' : '+ Bias Pini Ekle…'}</option>
                  {addableNodes.map((p) => (
                    <option key={p.name} value={p.name}>
                      + {p.name} [{p.role}]
                    </option>
                  ))}
                </select>
              </div>
            )}

            {analogPreset.kind === 'miller_opamp' && (
              <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-800/80">
                <label className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-300">Miller C_C:</span>
                    <b className="font-mono text-sky-300">{millerCcFf} fF</b>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={400}
                    step={20}
                    value={millerCcFf}
                    onChange={(e) => setMillerCcFf(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </label>
                <label className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-300">Nulling R_Z:</span>
                    <b className="font-mono text-amber-300">{(millerRzOhm / 1000).toFixed(1)} kΩ</b>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5000}
                    step={250}
                    value={millerRzOhm}
                    onChange={(e) => setMillerRzOhm(parseInt(e.target.value, 10))}
                    className="w-full accent-amber-500"
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // Interactive SVG Chart for DC Voltage Transfer Characteristic (.DC VTC & Crowbar I_DD — with Mouse Wheel, Box-Zoom & Pan!)
  const renderDcSweepChart = (isLarge = false) => {
    const allPts = dcSweepResult.points;
    if (allPts.length === 0) return null;

    const width = isLarge ? 1160 : 395;
    const vtcH = isLarge ? 350 : 175;
    const iddH = isLarge ? 105 : 52;
    const padL = isLarge ? 58 : 44;
    const padR = isLarge ? 18 : 14;
    const padT = isLarge ? 20 : 16;
    const padB = isLarge ? 30 : 28;
    const gap = isLarge ? 16 : 12;
    const plotW = width - padL - padR;
    const height = padT + vtcH + gap + iddH + padB;

    const fullXMin = Math.min(allPts[0].vIn, allPts[allPts.length - 1].vIn);
    const fullXMax = Math.max(allPts[0].vIn, allPts[allPts.length - 1].vIn);
    const fullXSpan = Math.max(0.01, fullXMax - fullXMin);
    const dcXMin = fullXMin + dcView.x0 * fullXSpan;
    const dcXMax = fullXMin + dcView.x1 * fullXSpan;
    const dcXSpan = Math.max(1e-4, dcXMax - dcXMin);
    const [dcYMin, dcYMax] = applyYViewRange(0, Math.max(0.1, simVdd), dcView);
    const dcYSpan = Math.max(1e-4, dcYMax - dcYMin);

    const pts = allPts;
    const xOf = (vIn: number) =>
      padL + ((vIn - dcXMin) / dcXSpan) * plotW;
    const yOfV = (vOut: number) =>
      padT +
      vtcH -
      ((vOut - dcYMin) / dcYSpan) *
        vtcH;

    const maxIdd = Math.max(10, ...pts.map((p) => p.iddUa));
    const topIddY = padT + vtcH + gap;
    const botIddY = topIddY + iddH;
    const yOfI = (iUa: number) =>
      botIddY - 4 - (Math.max(0, Math.min(maxIdd, iUa)) / maxIdd) * (iddH - 8);

    const outName = dcSweepResult.primaryOutput;
    const vtcPath = pts
      .map((pt, i) => {
        const x = xOf(pt.vIn);
        const y = yOfV(pt.nodeVoltages[outName] ?? 0);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const iddPath = pts
      .map((pt, i) => {
        const x = xOf(pt.vIn);
        const y = yOfI(pt.iddUa);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const pickDcIdxFromClientX = (clientX: number, rect: DOMRect) => {
      const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * width;
      const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
      const targetV = dcXMin + frac * dcXSpan;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.abs(pts[i].vIn - targetV);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const activeIdx =
      hoverIndexDc !== null && hoverIndexDc < pts.length
        ? hoverIndexDc
        : Math.floor(pts.length / 2);
    const hoverPt = pts[activeIdx];
    const hoverVout = hoverPt.nodeVoltages[outName] ?? 0;
    const dcClipVtc = isLarge ? 'clip-scope-dc-vtc-lg' : 'clip-scope-dc-vtc-sm';
    const dcClipIdd = isLarge ? 'clip-scope-dc-idd-lg' : 'clip-scope-dc-idd-sm';

    return (
      <div className="space-y-1.5">
        <InteractivePlotSurface
          lang={lang}
          view={dcView}
          onChangeView={setDcView}
          plotFracs={{
            left: padL / width,
            right: padR / width,
            top: padT / height,
            bottom: (gap + iddH + padB) / height,
          }}
          allowYZoom
          formatRangeLabel={(fx0, fx1) =>
            `${(dcXMin + fx0 * dcXSpan).toFixed(3)}V → ${(dcXMin + fx1 * dcXSpan).toFixed(3)}V`
          }
          isLarge={isLarge}
          testId={isLarge ? 'scope-dc-surface' : 'inline-dc-surface'}
        >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl select-none cursor-crosshair shadow-inner touch-pan-y"
          onMouseMove={(e) => {
            setHoverIndexDc(pickDcIdxFromClientX(e.clientX, e.currentTarget.getBoundingClientRect()));
          }}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return;
            const t = e.touches[0];
            if (!t) return;
            setHoverIndexDc(pickDcIdxFromClientX(t.clientX, e.currentTarget.getBoundingClientRect()));
          }}
          onTouchMove={(e) => {
            if (e.touches.length !== 1 || isScopeZoomed(dcView)) return;
            const t = e.touches[0];
            if (!t) return;
            setHoverIndexDc(pickDcIdxFromClientX(t.clientX, e.currentTarget.getBoundingClientRect()));
          }}
          onMouseLeave={() => setHoverIndexDc(null)}
        >
          <defs>
            <clipPath id={dcClipVtc}>
              <rect x={padL} y={padT} width={plotW} height={vtcH} />
            </clipPath>
            <clipPath id={dcClipIdd}>
              <rect x={padL} y={topIddY} width={plotW} height={iddH} />
            </clipPath>
          </defs>
          {/* Main VTC Plot Box */}
          <rect
            x={padL}
            y={padT}
            width={plotW}
            height={vtcH}
            fill="#090d16"
            stroke="#1e293b"
            rx={4}
          />

          {/* Grid Lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
            const gx = padL + f * plotW;
            const gy = padT + (1 - f) * vtcH;
            const yVal = (dcYMin + f * dcYSpan).toFixed(dcYSpan < 0.5 ? 3 : 2);
            const xVal = (dcXMin + f * dcXSpan).toFixed(dcXSpan < 0.5 ? 3 : 2);
            return (
              <g key={i}>
                <line
                  x1={gx}
                  y1={padT}
                  x2={gx}
                  y2={padT + vtcH}
                  stroke="#1e293b"
                  strokeDasharray="3 3"
                />
                <line
                  x1={padL}
                  y1={gy}
                  x2={padL + plotW}
                  y2={gy}
                  stroke="#1e293b"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 5}
                  y={gy + 3}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize={9}
                  fontFamily="monospace"
                >
                  {yVal}V
                </text>
                <text
                  x={gx}
                  y={height - 8}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize={9}
                  fontFamily="monospace"
                >
                  {xVal}V
                </text>
              </g>
            );
          })}

          <g clipPath={`url(#${dcClipVtc})`}>
          {/* Diagonal Unity Line Vout = Vin */}
          <line
            x1={xOf(Math.max(fullXMin, 0))}
            y1={yOfV(Math.max(fullXMin, 0))}
            x2={xOf(Math.min(fullXMax, simVdd))}
            y2={yOfV(Math.min(fullXMax, simVdd))}
            stroke="#475569"
            strokeWidth={1.2}
            strokeDasharray="4 4"
          />

          {/* VIL and VIH Vertical Markers */}
          <line
            x1={xOf(dcSweepResult.metrics.vil)}
            y1={padT}
            x2={xOf(dcSweepResult.metrics.vil)}
            y2={padT + vtcH}
            stroke="#f59e0b"
            strokeOpacity={0.5}
            strokeDasharray="2 2"
          />
          <line
            x1={xOf(dcSweepResult.metrics.vih)}
            y1={padT}
            x2={xOf(dcSweepResult.metrics.vih)}
            y2={padT + vtcH}
            stroke="#10b981"
            strokeOpacity={0.5}
            strokeDasharray="2 2"
          />

          {/* VTC Curve Vout(Vin) */}
          <path
            d={vtcPath}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={2.6}
          />
          {pts.length <= 65 &&
            pts.map((pt, pIdx) => (
              <circle
                key={pIdx}
                cx={xOf(pt.vIn)}
                cy={yOfV(pt.nodeVoltages[dcSweepResult.primaryOutput] ?? 0)}
                r={isLarge ? 2.8 : 2.2}
                fill="#38bdf8"
              />
            ))}

          {/* Switching Threshold Point VM (Vout = Vin) */}
          <circle
            cx={xOf(dcSweepResult.metrics.vm)}
            cy={yOfV(dcSweepResult.metrics.vm)}
            r={4.5}
            fill="#fbbf24"
            stroke="#0f172a"
            strokeWidth={1.5}
          />
          <text
            x={xOf(dcSweepResult.metrics.vm) + 6}
            y={yOfV(dcSweepResult.metrics.vm) - 6}
            fill="#fde047"
            fontSize={9.5}
            fontWeight="bold"
            fontFamily="monospace"
          >
            VM={dcSweepResult.metrics.vm}V
          </text>
          </g>

          {/* Bottom Subplot: Short-Circuit Supply Current I_DD(Vin) */}
          <rect
            x={padL}
            y={topIddY}
            width={plotW}
            height={iddH}
            fill="#090d16"
            stroke="#1e293b"
            rx={4}
          />
          <text
            x={padL - 5}
            y={topIddY + 13}
            textAnchor="end"
            fill="#fb7185"
            fontSize={9}
            fontWeight="bold"
            fontFamily="monospace"
          >
            I_DD
          </text>
          <path
            d={iddPath}
            fill="none"
            stroke="#f43f5e"
            strokeWidth={2}
            clipPath={`url(#${dcClipIdd})`}
          />

          {/* Active Hover Cursor */}
          {hoverPt.vIn >= dcXMin && hoverPt.vIn <= dcXMax && (
            <>
              <line
                x1={xOf(hoverPt.vIn)}
                y1={padT}
                x2={xOf(hoverPt.vIn)}
                y2={botIddY}
                stroke="#e2e8f0"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle
                cx={xOf(hoverPt.vIn)}
                cy={yOfV(hoverVout)}
                r={4}
                fill="#38bdf8"
                stroke="#ffffff"
                strokeWidth={1.2}
                clipPath={`url(#${dcClipVtc})`}
              />
            </>
          )}
        </svg>
        </InteractivePlotSurface>

        {/* Live Cursor Readout Bar */}
        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[11px]">
          <span className="text-slate-300">
            V({dcSweepResult.sweepInput}) ={' '}
            <b className="text-amber-300">{hoverPt.vIn.toFixed(3)}V</b>
          </span>
          <span className="text-slate-300">
            V({outName}) ={' '}
            <b className="text-sky-300">{hoverVout.toFixed(3)}V</b>
          </span>
          <span className="text-slate-300">
            Av = <b className="text-emerald-300">{hoverPt.gain} V/V</b>
          </span>
          <span className="text-slate-300">
            Idd = <b className="text-rose-300">{hoverPt.iddUa} µA</b>
          </span>
        </div>
      </div>
    );
  };

  // Custom user-driven net add/remove helpers (lets engineers drive or un-drive ANY arbitrary non-rail net in .TRAN & .OP!)
  const addCustomDrivenNet = (netName: string) => {
    if (!netName) return;
    setCustomDrivenNets((prev) => (prev.includes(netName) ? prev : [...prev, netName]));
    setPinStimuli((prev) =>
      prev[netName] && prev[netName].kind !== 'none'
        ? prev
        : {
            ...prev,
            [netName]: hasAnyAnalogStim
              ? { kind: 'dc', dcV: Number((simVdd * 0.5).toFixed(2)) }
              : { kind: 'clock' },
          }
    );
  };

  const removeCustomDrivenNet = (netName: string) => {
    setCustomDrivenNets((prev) => prev.filter((n) => n !== netName));
    setPinStimuli((prev) => {
      if (classified.inputNets.includes(netName)) {
        // Explicitly mark auto-classified input as Hi-Z ('none') so neither TS nor ngspice drives it!
        return { ...prev, [netName]: { kind: 'none' } };
      }
      if (!(netName in prev)) return prev;
      const next = { ...prev };
      delete next[netName];
      return next;
    });
  };

  const formatAcFreqHz = (freqHz: number): string => {
    if (!Number.isFinite(freqHz) || freqHz <= 0) return '—';
    if (freqHz >= 1e9) return `${(freqHz / 1e9).toFixed(freqHz >= 1e10 ? 1 : 2)} GHz`;
    if (freqHz >= 1e6) return `${(freqHz / 1e6).toFixed(freqHz >= 1e7 ? 1 : 2)} MHz`;
    if (freqHz >= 1e3) return `${(freqHz / 1e3).toFixed(freqHz >= 1e4 ? 1 : 2)} kHz`;
    return `${freqHz.toFixed(1)} Hz`;
  };

  // Interactive SVG Chart for .AC Bode Plot (with Hover Crosshair + Dual Measurement Cursors C1/C2 + Roll-off Slope dB/dec!)
  const renderAcBodeChart = (isLarge = false) => {
    if (!acBodeResult || acBodeResult.points.length === 0) return null;
    const pts = acBodeResult.points;
    const m = acBodeResult.metrics;

    const svgW = isLarge ? 1140 : 395;
    const svgH = isLarge ? 445 : 235;
    const padL = isLarge ? 62 : 42;
    const padR = isLarge ? 24 : 14;
    const padT = isLarge ? 24 : 18;
    const magH = isLarge ? 202 : 96;
    const gapH = isLarge ? 30 : 20;
    const phTop = padT + magH + gapH;
    const phH = isLarge ? 148 : 74;
    const plotW = svgW - padL - padR;

    const fullLogMin = Math.log10(Math.max(1e-6, pts[0]?.freqHz || 10));
    const fullLogMax = Math.log10(Math.max(100, pts[pts.length - 1]?.freqHz || 1e10));
    const fullLogSpan = Math.max(1, fullLogMax - fullLogMin);
    const logMin = fullLogMin + acView.x0 * fullLogSpan;
    const logMax = fullLogMin + acView.x1 * fullLogSpan;
    const logSpan = Math.max(0.01, logMax - logMin);
    const xOfHz = (fHz: number) =>
      padL + ((Math.log10(Math.max(1e-6, fHz)) - logMin) / logSpan) * plotW;

    const allMags = pts.flatMap((p) =>
      showPreLayoutBode ? [p.postMagDb, p.preMagDb] : [p.postMagDb]
    );
    const baseMaxDb = Math.ceil(Math.max(20, ...allMags) / 10) * 10;
    const baseMinDb = Math.floor(Math.min(-40, ...allMags) / 10) * 10;
    const [minDb, maxDb] = applyYViewRange(baseMinDb, baseMaxDb, acView);
    const yMag = (db: number) =>
      padT +
      ((maxDb - db) / Math.max(1, maxDb - minDb)) *
        magH;

    const allPh = pts.flatMap((p) =>
      showPreLayoutBode ? [p.postPhaseDeg, p.prePhaseDeg] : [p.postPhaseDeg]
    );
    const phMin = Math.min(-180, Math.floor(Math.min(...allPh) / 90) * 90);
    const phMax = Math.max(180, Math.ceil(Math.max(...allPh) / 90) * 90);
    const yPh = (deg: number) =>
      phTop +
      ((phMax - Math.max(phMin, Math.min(phMax, deg))) /
        Math.max(90, phMax - phMin)) *
        phH;

    const postMagPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfHz(p.freqHz).toFixed(1)},${yMag(p.postMagDb).toFixed(1)}`)
      .join(' ');
    const preMagPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfHz(p.freqHz).toFixed(1)},${yMag(p.preMagDb).toFixed(1)}`)
      .join(' ');
    const postPhPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfHz(p.freqHz).toFixed(1)},${yPh(p.postPhaseDeg).toFixed(1)}`)
      .join(' ');
    const prePhPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfHz(p.freqHz).toFixed(1)},${yPh(p.prePhaseDeg).toFixed(1)}`)
      .join(' ');

    const freqTicksHz = generateLogFreqTicks(
      Math.pow(10, logMin),
      Math.pow(10, logMax),
      isLarge ? 10 : 6
    );
    const acClipMag = isLarge ? 'clip-scope-ac-mag-lg' : 'clip-scope-ac-mag-sm';
    const acClipPh = isLarge ? 'clip-scope-ac-ph-lg' : 'clip-scope-ac-ph-sm';

    const pickIdxFromClientX = (clientX: number, rect: DOMRect) => {
      const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * svgW;
      const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
      const targetLog = logMin + frac * logSpan;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.abs(Math.log10(Math.max(1e-6, pts[i].freqHz)) - targetLog);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const hoverPt =
      hoverIndexAc !== null && hoverIndexAc >= 0 && hoverIndexAc < pts.length
        ? pts[hoverIndexAc]
        : null;

    const c1Idx = Math.min(pts.length - 1, Math.max(0, Math.round(acCursor1Frac * (pts.length - 1))));
    const c2Idx = Math.min(pts.length - 1, Math.max(0, Math.round(acCursor2Frac * (pts.length - 1))));
    const c1Pt = pts[c1Idx];
    const c2Pt = pts[c2Idx];
    const decades =
      c1Pt && c2Pt && c1Pt.freqHz > 0 && c2Pt.freqHz > 0
        ? Math.log10(c2Pt.freqHz / c1Pt.freqHz)
        : 0;
    const dMagDb = c1Pt && c2Pt ? c2Pt.postMagDb - c1Pt.postMagDb : 0;
    const dPhDeg = c1Pt && c2Pt ? c2Pt.postPhaseDeg - c1Pt.postPhaseDeg : 0;
    const slopeDbPerDec = Math.abs(decades) > 0.02 ? dMagDb / decades : null;
    const fmtMHz = (f: number | null) =>
      f === null ? '—' : formatAcFreqHz(f * 1e6);

    const magTicks = isLarge
      ? Array.from({ length: 6 }, (_, i) => minDb + ((maxDb - minDb) * i) / 5)
      : [maxDb, (maxDb + minDb) / 2, minDb];
    const phTicks = isLarge ? [phMax, 90, 0, -90, phMin] : [phMax, 0, phMin];

    return (
      <div className="space-y-1.5">
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-2">
          <InteractivePlotSurface
            lang={lang}
            view={acView}
            onChangeView={setAcView}
            plotFracs={{
              left: padL / svgW,
              right: padR / svgW,
              top: padT / svgH,
              bottom: (svgH - (padT + magH)) / svgH,
            }}
            allowYZoom
            formatRangeLabel={(fx0, fx1) =>
              `${formatShortFreqTick(Math.pow(10, logMin + fx0 * logSpan))}Hz → ${formatShortFreqTick(Math.pow(10, logMin + fx1 * logSpan))}Hz`
            }
            isLarge={isLarge}
            testId={isLarge ? 'scope-ac-surface' : 'inline-ac-surface'}
          >
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            data-testid={isLarge ? 'scope-ac-bode-svg' : 'inline-ac-bode-svg'}
            className="w-full h-auto block select-none cursor-crosshair touch-pan-y"
            onMouseMove={(e) => {
              setHoverIndexAc(pickIdxFromClientX(e.clientX, e.currentTarget.getBoundingClientRect()));
            }}
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              const t = e.touches[0];
              if (!t) return;
              setHoverIndexAc(pickIdxFromClientX(t.clientX, e.currentTarget.getBoundingClientRect()));
            }}
            onTouchMove={(e) => {
              if (e.touches.length !== 1 || isScopeZoomed(acView)) return;
              const t = e.touches[0];
              if (!t) return;
              setHoverIndexAc(pickIdxFromClientX(t.clientX, e.currentTarget.getBoundingClientRect()));
            }}
            onMouseLeave={() => setHoverIndexAc(null)}
          >
            <defs>
              <clipPath id={acClipMag}>
                <rect x={padL} y={padT} width={plotW} height={magH} />
              </clipPath>
              <clipPath id={acClipPh}>
                <rect x={padL} y={phTop} width={plotW} height={phH} />
              </clipPath>
            </defs>
            {/* Magnitude & Phase Plot Frames */}
            <rect x={padL} y={padT} width={plotW} height={magH} fill="#070d1a" stroke="#1e293b" rx={isLarge ? 4 : 2} />
            <rect x={padL} y={phTop} width={plotW} height={phH} fill="#070d1a" stroke="#1e293b" rx={isLarge ? 4 : 2} />

            {/* Magnitude Grid */}
            {magTicks.map((dbTick, idx) => (
              <g key={idx}>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={yMag(dbTick)}
                  y2={yMag(dbTick)}
                  stroke={Math.abs(dbTick) < 1 ? '#475569' : '#1e293b'}
                  strokeDasharray={Math.abs(dbTick) < 1 ? (isLarge ? undefined : '3,3') : '3 3'}
                />
                <text
                  x={padL - (isLarge ? 8 : 4)}
                  y={yMag(dbTick) + (isLarge ? 4 : 3)}
                  textAnchor="end"
                  fontSize={isLarge ? 11 : 8.5}
                  fill="#94a3b8"
                  fontFamily="monospace"
                >
                  {dbTick.toFixed(maxDb - minDb < 15 ? 1 : 0)}dB
                </text>
              </g>
            ))}

            {/* Phase Grid */}
            {phTicks.map((phTick, idx) => (
              <g key={idx}>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={yPh(phTick)}
                  y2={yPh(phTick)}
                  stroke="#1e293b"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - (isLarge ? 8 : 4)}
                  y={yPh(phTick) + (isLarge ? 4 : 3)}
                  textAnchor="end"
                  fontSize={isLarge ? 10.5 : 8.5}
                  fill="#94a3b8"
                  fontFamily="monospace"
                >
                  {phTick}°
                </text>
              </g>
            ))}

            {/* Dynamic Log-Frequency Grid (auto sub-decade ticks when zoomed!) */}
            {freqTicksHz.map((fHz, idx) => {
              const gx = xOfHz(fHz);
              if (gx < padL - 1 || gx > padL + plotW + 1) return null;
              return (
                <g key={`${fHz}_${idx}`}>
                  <line x1={gx} x2={gx} y1={padT} y2={padT + magH} stroke="#1e293b" strokeWidth={0.75} strokeDasharray={isLarge ? '3 3' : undefined} />
                  <line x1={gx} x2={gx} y1={phTop} y2={phTop + phH} stroke="#1e293b" strokeWidth={0.75} strokeDasharray={isLarge ? '3 3' : undefined} />
                  <text
                    x={gx}
                    y={phTop + phH + (isLarge ? 18 : 13)}
                    textAnchor="middle"
                    fontSize={isLarge ? 11 : 7.8}
                    fill="#94a3b8"
                    fontFamily="monospace"
                  >
                    {formatShortFreqTick(fHz)}{isLarge ? 'Hz' : ''}
                  </text>
                </g>
              );
            })}

            {/* Traces (clipped strictly inside Mag & Phase plot frames!) */}
            <g clipPath={`url(#${acClipMag})`}>
              {showPreLayoutBode && (
                <path d={preMagPath} fill="none" stroke="#38bdf8" strokeWidth={isLarge ? 2 : 1.4} strokeDasharray={isLarge ? '6 4' : '4,3'} opacity={0.85} />
              )}
              <path d={postMagPath} fill="none" stroke="#e879f9" strokeWidth={isLarge ? 2.6 : 2.2} />
            </g>
            <g clipPath={`url(#${acClipPh})`}>
              {showPreLayoutBode && (
                <path d={prePhPath} fill="none" stroke="#38bdf8" strokeWidth={isLarge ? 1.8 : 1.3} strokeDasharray={isLarge ? '6 4' : '4,3'} opacity={0.78} />
              )}
              <path d={postPhPath} fill="none" stroke={isLarge ? '#34d399' : '#38bdf8'} strokeWidth={isLarge ? 2.3 : 2.0} />
            </g>

            {/* Subplot Legends */}
            {isLarge && (
              <>
                <text x={padL + 10} y={padT + 16} fill="#e879f9" fontSize="12" fontWeight="bold" fontFamily="monospace">
                  |H(jω)| Magnitude (dB) — {acBodeResult.acInput}{isAcDiffMode ? ` − ${activeAcRefInput}` : ''} → {acBodeResult.acOutput}
                </text>
                <text x={padL + 10} y={phTop + 16} fill="#34d399" fontSize="12" fontWeight="bold" fontFamily="monospace">
                  ∠H(jω) Phase (deg) — PM: {m.postPhaseMarginDeg !== null ? `${m.postPhaseMarginDeg}°` : '—'} · UGBW: {fmtMHz(m.postUgbwMHz)}
                </text>
              </>
            )}

            {/* Pro Dual Measurement Cursors C1 (Cyan) & C2 (Amber) */}
            {showAcCursors && c1Pt && c2Pt && (() => {
              const x1 = xOfHz(c1Pt.freqHz);
              const x2 = xOfHz(c2Pt.freqHz);
              return (
                <g>
                  <rect
                    x={Math.min(x1, x2)}
                    y={padT}
                    width={Math.abs(x2 - x1)}
                    height={magH}
                    fill="#38bdf8"
                    fillOpacity={0.08}
                  />
                  <rect
                    x={Math.min(x1, x2)}
                    y={phTop}
                    width={Math.abs(x2 - x1)}
                    height={phH}
                    fill="#38bdf8"
                    fillOpacity={0.08}
                  />
                  {/* C1 */}
                  <line x1={x1} y1={padT} x2={x1} y2={phTop + phH} stroke="#22d3ee" strokeWidth={isLarge ? 1.8 : 1.4} />
                  <rect x={x1 - 11} y={padT - 14} width={22} height={13} rx={3} fill="#0891b2" />
                  <text x={x1} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={9} fontWeight="bold" fontFamily="monospace">C1</text>
                  <circle cx={x1} cy={yMag(c1Pt.postMagDb)} r={isLarge ? 4.5 : 3.2} fill="#22d3ee" stroke="#0f172a" strokeWidth={1.3} />
                  <circle cx={x1} cy={yPh(c1Pt.postPhaseDeg)} r={isLarge ? 4.5 : 3.2} fill="#22d3ee" stroke="#0f172a" strokeWidth={1.3} />
                  {/* C2 */}
                  <line x1={x2} y1={padT} x2={x2} y2={phTop + phH} stroke="#fbbf24" strokeWidth={isLarge ? 1.8 : 1.4} />
                  <rect x={x2 - 11} y={padT - 14} width={22} height={13} rx={3} fill="#d97706" />
                  <text x={x2} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={9} fontWeight="bold" fontFamily="monospace">C2</text>
                  <circle cx={x2} cy={yMag(c2Pt.postMagDb)} r={isLarge ? 4.5 : 3.2} fill="#fbbf24" stroke="#0f172a" strokeWidth={1.3} />
                  <circle cx={x2} cy={yPh(c2Pt.postPhaseDeg)} r={isLarge ? 4.5 : 3.2} fill="#fbbf24" stroke="#0f172a" strokeWidth={1.3} />
                </g>
              );
            })()}

            {/* Live Hover Crosshair */}
            {hoverPt && (() => {
              const hx = xOfHz(hoverPt.freqHz);
              if (hx < padL - 1 || hx > padL + plotW + 1) return null;
              return (
                <g pointerEvents="none">
                  <line x1={hx} y1={padT} x2={hx} y2={phTop + phH} stroke="#e2e8f0" strokeWidth={1.1} strokeDasharray="3 2" />
                  <circle cx={hx} cy={yMag(hoverPt.postMagDb)} r={isLarge ? 5 : 3.5} fill="#e879f9" stroke="#ffffff" strokeWidth={1.4} clipPath={`url(#${acClipMag})`} />
                  <circle cx={hx} cy={yPh(hoverPt.postPhaseDeg)} r={isLarge ? 5 : 3.5} fill={isLarge ? '#34d399' : '#38bdf8'} stroke="#ffffff" strokeWidth={1.4} clipPath={`url(#${acClipPh})`} />
                </g>
              );
            })()}
          </svg>
          </InteractivePlotSurface>

          {/* Footer Legend + Live Hover Readout Strip */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] text-slate-400 px-1 pt-1.5 font-mono">
            {hoverPt ? (
              <div className="flex items-center gap-2.5 flex-wrap text-[10.5px]" data-testid={isLarge ? 'scope-ac-hover-readout' : 'inline-ac-hover-readout'}>
                <span className="text-white font-bold">f = {formatAcFreqHz(hoverPt.freqHz)}</span>
                <span className="text-fuchsia-300 font-bold">
                  |H| = {hoverPt.postMagDb.toFixed(2)} dB
                  {showPreLayoutBode && (
                    <span className="text-sky-300 font-normal ml-1">
                      (Pre: {hoverPt.preMagDb.toFixed(2)})
                    </span>
                  )}
                </span>
                <span className="text-emerald-300 font-bold">
                  ∠ = {hoverPt.postPhaseDeg.toFixed(1)}°
                </span>
              </div>
            ) : (
              <span className="flex items-center gap-2 font-sans">
                <span className="text-fuchsia-300 font-bold">━ Post-Layout (R+C PEX)</span>
                {showPreLayoutBode && <span className="text-sky-300">┄ Pre-Layout</span>}
                <span className="text-slate-500 hidden sm:inline">
                  · {lang === 'en' ? 'Hover plot to inspect f, dB, ∠' : 'f, dB, ∠ için grafikte gezinin'}
                </span>
              </span>
            )}
            <span className="text-sky-300">
              PEX: R={m.outputRwireOhm}Ω, Cpar={m.outputCparFf}fF
            </span>
          </div>
        </div>

        {/* Pro Dual Measurement Cursors C1/C2 Readout & Sliders */}
        {showAcCursors && c1Pt && c2Pt && (
          <div
            data-testid={isLarge ? 'scope-ac-cursors-readout' : 'inline-ac-cursors-readout'}
            className="bg-slate-950/95 border border-cyan-500/40 rounded-xl p-2.5 space-y-2 text-[10.5px] font-mono"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-cyan-300">
                <b>C1:</b> {formatAcFreqHz(c1Pt.freqHz)} · {c1Pt.postMagDb.toFixed(2)}dB · {c1Pt.postPhaseDeg.toFixed(1)}°
              </span>
              <span className="text-amber-300">
                <b>C2:</b> {formatAcFreqHz(c2Pt.freqHz)} · {c2Pt.postMagDb.toFixed(2)}dB · {c2Pt.postPhaseDeg.toFixed(1)}°
              </span>
              <span className="text-emerald-300 font-bold">
                Δ|H|={dMagDb >= 0 ? '+' : ''}{dMagDb.toFixed(2)}dB · Δ∠={dPhDeg >= 0 ? '+' : ''}{dPhDeg.toFixed(1)}°
                {slopeDbPerDec !== null && (
                  <span className="text-fuchsia-300 ml-1.5">
                    ({slopeDbPerDec.toFixed(1)} dB/dec)
                  </span>
                )}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center gap-2 text-cyan-300">
                <span className="px-1.5 py-0.5 rounded bg-cyan-600 text-white font-bold text-[10px]">C1</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.005}
                  value={acCursor1Frac}
                  aria-label="AC Cursor 1 Frequency"
                  onChange={(e) => setAcCursor1Frac(Number(e.target.value))}
                  className="flex-1 accent-cyan-400 cursor-pointer"
                />
                <span className="w-16 text-right">{formatAcFreqHz(c1Pt.freqHz)}</span>
              </label>
              <label className="flex items-center gap-2 text-amber-300">
                <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white font-bold text-[10px]">C2</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.005}
                  value={acCursor2Frac}
                  aria-label="AC Cursor 2 Frequency"
                  onChange={(e) => setAcCursor2Frac(Number(e.target.value))}
                  className="flex-1 accent-amber-400 cursor-pointer"
                />
                <span className="w-16 text-right">{formatAcFreqHz(c2Pt.freqHz)}</span>
              </label>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
      {/* Calm 2-Row Electronics Bench Header (Row 1: 4 Core Analyses + More ▾ + Run + Scope | Row 2: Engine/Corner/CSV Pill + VDD + OP + .cir) */}
      <div className="px-2.5 py-2 bg-slate-950/80 border-b border-slate-800 space-y-1.5 shrink-0">
        {/* ROW 1: Classic SPICE Modes (.TRAN · .DC · .AC · .OP + Grouped More ▾) & Primary Actions */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-0.5 vlsi-tool-group p-0.5 rounded-lg min-w-0">
            {(
              [
                { id: 'tran', label: '.TRAN', activeCls: 'bg-sky-600 text-white shadow-sm' },
                { id: 'dc', label: '.DC', activeCls: 'bg-amber-500 text-slate-950 shadow-sm' },
                { id: 'ac', label: '.AC', activeCls: 'bg-fuchsia-600 text-white shadow-sm' },
                { id: 'op', label: '.OP', activeCls: 'bg-emerald-700 text-white shadow-sm' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`spice-mode-${tab.id}`}
                onClick={() => {
                  setAnalysisMode(tab.id);
                  setShowMoreModesMenu(false);
                }}
                className={`px-2 py-1 rounded-md text-[10.5px] font-semibold font-mono transition cursor-pointer ${
                  analysisMode === tab.id
                    ? tab.activeCls
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}

            {/* Grouped Advanced Modes Dropdown (RF & Noise · Sign-Off · PDK Device Lab) */}
            {(() => {
              const advMeta: Record<string, { label: string; activeCls: string }> = {
                sparam: { label: 'S-Param', activeCls: 'bg-cyan-600 text-white shadow-sm' },
                zparam: { label: 'Z-Param', activeCls: 'bg-indigo-600 text-white shadow-sm' },
                noise: { label: '.NOISE', activeCls: 'bg-teal-600 text-white shadow-sm' },
                pvt: { label: 'PVT', activeCls: 'bg-rose-600 text-white shadow-sm' },
                mc: { label: '.MC', activeCls: 'bg-violet-600 text-white shadow-sm' },
                gmid: { label: 'gm/Id', activeCls: 'bg-teal-600 text-white shadow-sm' },
              };
              const activeAdv = advMeta[analysisMode];
              return (
                <div className="relative" ref={moreMenuRef}>
                  <button
                    type="button"
                    data-testid="spice-more-modes-btn"
                    onClick={() => {
                      setShowMoreModesMenu((v) => !v);
                      setShowEnginePopover(false);
                    }}
                    className={`inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[10.5px] font-bold transition cursor-pointer ${
                      activeAdv
                        ? activeAdv.activeCls
                        : showMoreModesMenu
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                    }`}
                  >
                    <span>{activeAdv ? activeAdv.label : lang === 'en' ? 'More' : 'Diğer'}</span>
                    <ChevronDown className="w-3 h-3 opacity-80" />
                  </button>

                  {showMoreModesMenu && (
                    <div
                      data-testid="spice-more-modes-menu"
                      className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-40 w-60 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-1.5 space-y-1.5"
                    >
                      {/* Group 1: RF & Noise */}
                      <div className="space-y-0.5">
                        <div className="px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-cyan-400/90">
                          {lang === 'en' ? 'RF & Noise' : 'RF ve Gürültü'}
                        </div>
                        {(
                          [
                            {
                              id: 'sparam',
                              title: 'S-Param',
                              sub: lang === 'en' ? '2-Port S₁₁/S₂₁ & Smith Chart' : '2-Port S₁₁/S₂₁ ve Smith Diyagramı',
                              dot: 'bg-cyan-400',
                            },
                            {
                              id: 'zparam',
                              title: 'Z-Param',
                              sub: lang === 'en' ? '2-Port Impedance Z(jω)' : '2-Port Empedans Z(jω)',
                              dot: 'bg-indigo-400',
                            },
                            {
                              id: 'noise',
                              title: '.NOISE',
                              sub: lang === 'en' ? 'Thermal, 1/f Flicker & NF' : 'Termal, 1/f ve Gürültü Figürü',
                              dot: 'bg-teal-400',
                            },
                          ] as const
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            data-testid={`spice-mode-${item.id}`}
                            onClick={() => {
                              setAnalysisMode(item.id);
                              setShowMoreModesMenu(false);
                            }}
                            className={`w-full text-left px-2 py-1.5 rounded-lg flex items-start gap-2 transition cursor-pointer ${
                              analysisMode === item.id
                                ? 'bg-slate-800 text-white'
                                : 'hover:bg-slate-900 text-slate-200'
                            }`}
                          >
                            <span className={`w-2 h-2 rounded-full mt-1 shrink-0 ${item.dot}`} />
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold font-mono">{item.title}</div>
                              <div className="text-[9.5px] text-slate-400 truncate">{item.sub}</div>
                            </div>
                          </button>
                        ))}
                      </div>

                      {/* Group 2: Sign-Off Corners & Mismatch */}
                      <div className="space-y-0.5 pt-1 border-t border-slate-800">
                        <div className="px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-rose-400/90">
                          {lang === 'en' ? 'Corners & Mismatch' : 'Köşe ve Uyumsuzluk'}
                        </div>
                        {(
                          [
                            {
                              id: 'pvt',
                              title: 'PVT',
                              sub: lang === 'en' ? '5-Corner Process / VDD / Temp' : '5-Köşe Süreç / VDD / Sıcaklık',
                              dot: 'bg-rose-400',
                            },
                            {
                              id: 'mc',
                              title: '.MC',
                              sub: lang === 'en' ? 'Pelgrom Mismatch Monte Carlo' : 'Pelgrom Uyumsuzluk Monte Carlo',
                              dot: 'bg-violet-400',
                            },
                          ] as const
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            data-testid={`spice-mode-${item.id}`}
                            onClick={() => {
                              setAnalysisMode(item.id);
                              setShowMoreModesMenu(false);
                            }}
                            className={`w-full text-left px-2 py-1.5 rounded-lg flex items-start gap-2 transition cursor-pointer ${
                              analysisMode === item.id
                                ? 'bg-slate-800 text-white'
                                : 'hover:bg-slate-900 text-slate-200'
                            }`}
                          >
                            <span className={`w-2 h-2 rounded-full mt-1 shrink-0 ${item.dot}`} />
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold font-mono">{item.title}</div>
                              <div className="text-[9.5px] text-slate-400 truncate">{item.sub}</div>
                            </div>
                          </button>
                        ))}
                      </div>

                      {/* Group 3: Standalone PDK Device Lab */}
                      <div className="space-y-0.5 pt-1 border-t border-slate-800">
                        <div className="px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-emerald-400/90">
                          {lang === 'en' ? 'PDK Device Lab (Standalone)' : 'PDK Cihaz Labı (Bağımsız)'}
                        </div>
                        <button
                          type="button"
                          data-testid="spice-mode-gmid"
                          onClick={() => {
                            setAnalysisMode('gmid');
                            setShowMoreModesMenu(false);
                          }}
                          className={`w-full text-left px-2 py-1.5 rounded-lg flex items-start gap-2 transition cursor-pointer ${
                            analysisMode === 'gmid'
                              ? 'bg-emerald-950/70 border border-emerald-500/40 text-white'
                              : 'hover:bg-slate-900 text-slate-200'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full mt-1 shrink-0 bg-emerald-400" />
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold font-mono text-emerald-300">gm/Id Sizing Lab</div>
                            <div className="text-[9.5px] text-slate-400 truncate">
                              {lang === 'en' ? 'Single-MOSFET PDK curves (gm·ro, fT, W)' : 'Tek-MOSFET PDK eğrileri (gm·ro, fT, W)'}
                            </div>
                          </div>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Primary Actions: Single Run CTA + Neutral Scope & Guide Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="spice-run-btn"
              onClick={handleRunSimulation}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-bold shadow-sm border transition cursor-pointer ${
                isLayoutDirty
                  ? 'bg-amber-500 hover:bg-amber-400 border-amber-300 text-slate-950'
                  : 'bg-emerald-700 hover:bg-emerald-600 border-emerald-500/40 text-white'
              }`}
              title={
                lang === 'en'
                  ? 'Run SPICE simulation on current layout'
                  : 'Mevcut serim üzerinde SPICE simülasyonunu çalıştır'
              }
            >
              {isSimulatingTran || ngRunning ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span>{lang === 'en' ? 'Run' : 'Çalıştır'}</span>
            </button>
            <button
              type="button"
              data-testid="spice-open-scope-btn"
              onClick={() => setIsFullModalOpen(true)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 hover:border-sky-500/50 text-[10.5px] font-semibold text-slate-100 hover:text-white transition cursor-pointer"
              title={
                lang === 'en'
                  ? 'Open Full-Screen SPICE Oscilloscope & Analysis Lab'
                  : 'Tam Ekran SPICE Osiloskop ve Analiz Laboratuvarını Aç'
              }
            >
              <Maximize2 className="w-3 h-3 text-sky-400" />
              <span>{lang === 'en' ? 'Scope' : 'Ekran'}</span>
            </button>
            <button
              type="button"
              data-testid="spice-guide-btn"
              onClick={() => setShowSimGuide(true)}
              className="p-1 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-300 hover:text-sky-300 transition cursor-pointer"
              title={
                lang === 'en'
                  ? 'SPICE & RF Simulation Guide — what each analysis & parameter means'
                  : 'SPICE & RF Simülasyon Rehberi — her simülasyon ve parametre ne anlama gelir'
              }
              aria-label={lang === 'en' ? 'Simulation Guide' : 'Simülasyon Rehberi'}
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* ROW 2: Single Slim Solver/Corner/Export Capsule + VDD + Layout OP Overlay + .cir */}
        <div className="flex items-center justify-between gap-1.5 text-[10px]">
          <div className="relative flex items-center gap-1.5 min-w-0" ref={enginePopoverRef}>
            <button
              type="button"
              data-testid="spice-engine-pill"
              onClick={() => {
                setShowEnginePopover((v) => !v);
                setShowMoreModesMenu(false);
              }}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border font-mono font-bold transition cursor-pointer min-w-0 ${
                simEngine === 'ngspice'
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200 hover:border-emerald-400'
                  : 'bg-sky-950/50 border-sky-500/40 text-sky-200 hover:border-sky-400'
              }`}
              title={
                lang === 'en'
                  ? 'Configure SPICE solver engine, process corner, temperature & CSV export'
                  : 'SPICE çözücü motoru, süreç köşesi, sıcaklık ve CSV dışa aktarma ayarları'
              }
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  simEngine === 'fast'
                    ? 'bg-sky-400'
                    : ngWorkerStatus.state === 'error'
                    ? 'bg-rose-400'
                    : ngWorkerStatus.state === 'loading' || ngRunning
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-emerald-400'
                }`}
              />
              <span className="truncate">
                {simEngine === 'ngspice'
                  ? `BSIM4.8 · ${ngCorner} · ${ngTempC}°C`
                  : lang === 'en'
                  ? 'Quick Preview'
                  : 'Hızlı Önizleme'}
              </span>
              {simEngine === 'ngspice' && activeNgArtifact && !ngRunning && (
                <span className="text-[9px] text-emerald-300/75 hidden sm:inline">
                  {activeNgArtifact.ms}ms
                </span>
              )}
              <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
            </button>

            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300 font-mono shrink-0">
              {simVdd}V
            </span>

            {activeNgArtifact?.deckLabel?.startsWith('User PDK:') && (
              <span
                data-testid="spice-user-pdk-badge"
                className="text-[9px] font-mono text-sky-200 bg-sky-950/70 border border-sky-500/40 rounded px-1.5 py-0.5 truncate max-w-[110px]"
                title={activeNgArtifact.deckLabel}
              >
                PDK
              </span>
            )}

            {/* Compact Solver, Corner, Temperature & Export Popover */}
            {showEnginePopover && (
              <div
                data-testid="spice-engine-popover"
                className="absolute left-0 top-full mt-1.5 z-40 w-72 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl p-2.5 space-y-2.5"
              >
                <div className="space-y-1">
                  <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
                    {lang === 'en' ? 'Simulation Engine' : 'Simülasyon Motoru'}
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    <button
                      type="button"
                      data-testid="spice-engine-ngspice"
                      onClick={() => handleSelectEngine('ngspice')}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition cursor-pointer flex items-start gap-2 ${
                        simEngine === 'ngspice'
                          ? 'bg-emerald-950/70 border-emerald-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-[11px] font-bold">BSIM4.8 · ngspice-46</div>
                        <div className="text-[9.5px] text-slate-400">
                          {lang === 'en'
                            ? 'Standard compact-model SPICE & User PDKs'
                            : 'Standart BSIM4.8.2 SPICE ve Kullanıcı PDK’ları'}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      data-testid="spice-engine-fast"
                      onClick={() => handleSelectEngine('fast')}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition cursor-pointer flex items-start gap-2 ${
                        simEngine === 'fast'
                          ? 'bg-sky-950/70 border-sky-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5 text-sky-400 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-[11px] font-bold">
                          {lang === 'en' ? 'Quick Preview' : 'Hızlı Önizleme'}
                        </div>
                        <div className="text-[9.5px] text-slate-400">
                          {lang === 'en'
                            ? 'Instant analytical solver for rapid sketching'
                            : 'Hızlı eskiz için anlık analitik çözücü'}
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                {simEngine === 'ngspice' && (
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-slate-400 block">
                        {lang === 'en' ? 'Corner' : 'Köşe'}
                      </span>
                      <select
                        value={ngCorner}
                        onChange={(e) => setNgCorner(e.target.value as Bsim4Corner)}
                        className="w-full bg-slate-900 border border-emerald-500/35 rounded px-1.5 py-1 text-[10.5px] font-mono font-bold text-emerald-200"
                      >
                        {(['TT', 'FF', 'SS', 'SF', 'FS'] as Bsim4Corner[]).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-slate-400 block">
                        {lang === 'en' ? 'Temperature' : 'Sıcaklık'}
                      </span>
                      <select
                        value={ngTempC}
                        onChange={(e) => setNgTempC(Number(e.target.value))}
                        className="w-full bg-slate-900 border border-emerald-500/35 rounded px-1.5 py-1 text-[10.5px] font-mono font-bold text-sky-200"
                      >
                        {[-40, 0, 27, 85, 125].map((t) => (
                          <option key={t} value={t}>
                            {t}°C
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onToggleAnnotateOpOnLayout && (
              <button
                type="button"
                data-testid="spice-annotate-op-btn"
                onClick={onToggleAnnotateOpOnLayout}
                className={`flex items-center gap-1 px-1.5 py-1 rounded-md border text-[10px] font-bold transition cursor-pointer ${
                  annotateOpOnLayout
                    ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-600'
                }`}
                title={
                  lang === 'en'
                    ? 'Overlay live DC Operating Point (Id, gm/Id, Vov, SAT) onto MOSFETs in the Layout Canvas'
                    : 'Canlı DC Çalışma Noktasını (Id, gm/Id, Vov, SAT) serim tuvalindeki MOSFET’lerin üzerine yaz'
                }
              >
                <Eye className="w-3 h-3 shrink-0" />
                <span>{lang === 'en' ? 'OP' : 'OP'}</span>
              </button>
            )}
            {simEngine === 'ngspice' && activeNgArtifact && (
              <button
                type="button"
                data-testid="spice-ng-console-btn"
                onClick={() => setShowNgConsole((v) => !v)}
                className={`inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md border text-[10px] font-mono font-bold transition cursor-pointer ${
                  showNgConsole
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white hover:border-slate-600'
                }`}
                title={
                  lang === 'en'
                    ? 'Inspect generated BSIM4 .cir netlist & ngspice-46 solver log'
                    : 'Üretilen BSIM4 .cir netlist ve ngspice-46 çözücü günlüğünü incele'
                }
              >
                <FileCode2 className="w-3 h-3" />
                <span>.cir</span>
              </button>
            )}
            <button
              type="button"
              data-testid="spice-export-csv-btn"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md border bg-slate-900 border-slate-800 hover:border-emerald-500/50 text-emerald-300 hover:text-emerald-200 text-[10px] font-mono font-bold transition cursor-pointer"
              title={
                lang === 'en'
                  ? 'Export simulated SPICE waveforms to CSV'
                  : 'Simülasyon dalga şekillerini CSV olarak indir'
              }
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Conditional Notices & Inspectable .cir Netlist Drawer (Only rendered when active!) */}
        {ngError && (
          <div className="text-[10px] font-mono text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg px-2 py-1">
            {ngError}
          </div>
        )}

        {(activeNgArtifact?.warningEn || activeNgArtifact?.warningTr) && (
          <div
            data-testid="spice-ng-warning"
            className="text-[9.5px] leading-snug text-amber-200 bg-amber-950/50 border border-amber-500/40 rounded-lg px-2 py-1"
          >
            {lang === 'en'
              ? activeNgArtifact.warningEn
              : activeNgArtifact.warningTr || activeNgArtifact.warningEn}
          </div>
        )}

        {showNgConsole && activeNgArtifact && (
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[9.5px] font-mono text-emerald-300">
              <span>ngspice-46 BSIM4.8 Netlist & Log</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([activeNgArtifact.netlist], {
                      type: 'text/plain;charset=utf-8',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${simCellName.toLowerCase()}_bsim4_${analysisMode}.cir`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 underline cursor-pointer"
                >
                  <Download className="w-2.5 h-2.5" />
                  <span>{lang === 'en' ? 'Download .cir' : '.cir İndir'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNgConsole(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
            <pre className="max-h-36 overflow-auto text-[9.5px] leading-relaxed font-mono text-slate-300 bg-slate-900/90 p-1.5 rounded border border-slate-800/80 whitespace-pre-wrap">
              {activeNgArtifact.log.trim().slice(0, 1400)}
              {'\n\n--- NETLIST ---\n'}
              {activeNgArtifact.netlist}
            </pre>
          </div>
        )}

        {isLayoutDirty && (
          <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-[10px]">
            <span className="truncate font-medium">
              {lang === 'en'
                ? 'Layout changed — click Run to update'
                : 'Serim değişti — güncellemek için Çalıştır’a basın'}
            </span>
            <button
              type="button"
              onClick={handleRunSimulation}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[9.5px] cursor-pointer"
            >
              <Play className="w-2.5 h-2.5 fill-current" />
              <span>{lang === 'en' ? 'Run' : 'Çalıştır'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Scrollable Analysis Content */}
      <div className="relative flex-1 overflow-y-auto p-3 space-y-3">
        {/* Unmistakable Live Solving HUD Overlay right over inline Scope plots so users never confuse stale traces with a freeze */}
        {analysisMode !== 'gmid' &&
          (isSimulatingTran ||
            (simEngine === 'ngspice' && (ngRunning || ngWorkerStatus.state === 'loading'))) && (
            <div
              data-testid="sidebar-solving-overlay"
              className="sticky top-0 z-20 -mx-1 px-3 py-2 rounded-xl bg-slate-950/95 border border-emerald-400/60 shadow-lg shadow-emerald-950/60 backdrop-blur-sm space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono font-bold text-emerald-200">
                <span className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {ngWorkerStatus.state === 'loading'
                      ? lang === 'en'
                        ? `Loading ngspice-46 WASM (${ngWorkerStatus.pct}%)...`
                        : `ngspice-46 WASM yükleniyor (%${ngWorkerStatus.pct})...`
                      : simEngine === 'ngspice'
                      ? lang === 'en'
                        ? `Solving BSIM4.8 · ${analysisMode.toUpperCase()} (${ngWorkerStatus.pct || 55}%)...`
                        : `BSIM4.8 · ${analysisMode.toUpperCase()} çözülüyor (%${ngWorkerStatus.pct || 55})...`
                      : lang === 'en'
                      ? `Solving SPICE .TRAN (${tranProgress?.pct ?? 40}%)...`
                      : `SPICE .TRAN çözülüyor (%${tranProgress?.pct ?? 40})...`}
                  </span>
                </span>
                <span className="text-[9.5px] text-amber-300 shrink-0">
                  {lang === 'en' ? 'Updating...' : 'Güncelleniyor...'}
                </span>
              </div>
              <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-200"
                  style={{
                    width: `${Math.max(
                      20,
                      ngWorkerStatus.state === 'loading'
                        ? ngWorkerStatus.pct
                        : simEngine === 'ngspice'
                        ? ngWorkerStatus.pct || 55
                        : tranProgress?.pct ?? 45
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

        {analysisMode === 'gmid' ? (
          <GmIdLabView
            lang={lang}
            tech={simTech}
            vddVoltage={simVdd}
            corner={ngCorner}
            tempC={ngTempC}
            workerStatus={ngWorkerStatus}
            onDownloadNetlist={(filename, text) => {
              const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = filename;
              a.click();
              URL.revokeObjectURL(url);
            }}
          />
        ) : !hasSimDevices && !hasLiveDevices ? (
          <div className="p-6 text-center bg-slate-800/40 rounded-xl border border-slate-800 text-slate-400 space-y-2">
            <Cpu className="w-7 h-7 text-sky-400 mx-auto opacity-80" />
            <div className="font-bold text-slate-200">
              {lang === 'en'
                ? 'No Extracted Devices to Simulate'
                : 'Simüle Edilecek Eleman Bulunamadı'}
            </div>
            <p className="text-[11px]">
              {lang === 'en'
                ? 'Draw MOSFETs (Poly over Diffusion) or Poly Resistors / MIM Caps, add port labels (VDD, GND, IN, OUT), then click Run Sim.'
                : 'MOSFET (Difüzyon üzeri Poly) veya Poly Direnç / MIM Kondansatör çizin, port etiketlerini (VDD, GND, IN, OUT) ekleyin ve Simüle Et’e basın.'}
            </p>
          </div>
        ) : !hasSimDevices && hasLiveDevices ? (
          <div className="p-6 text-center bg-emerald-950/30 rounded-xl border border-emerald-500/40 text-slate-300 space-y-3">
            <Cpu className="w-7 h-7 text-emerald-400 mx-auto" />
            <div className="font-bold text-white">
              {lang === 'en'
                ? `Circuit Ready (${mosfets.length} MOSFETs${passives.length > 0 ? `, ${passives.length} passives` : ''} extracted)`
                : `Devre Hazır (${mosfets.length} MOSFET${passives.length > 0 ? `, ${passives.length} pasif` : ''} çıkarıldı)`}
            </div>
            <button
              type="button"
              onClick={handleRunSimulation}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{lang === 'en' ? 'Run Simulation' : 'Simülasyonu Başlat'}</span>
            </button>
          </div>
        ) : (
          <>
            {/* ==================== MODE 1: .TRAN TIME-DOMAIN OSCILLOSCOPE ==================== */}
            {analysisMode === 'tran' && (
              <div className="space-y-2.5">
                {/* 1. Slim Active Probes Bar + "+ Probe" Picker + Display Controls (Plot sits IMMEDIATELY below!) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1 flex-wrap">
                      {visibleSignals.map((sig) => (
                        <span
                          key={sig.name}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold bg-slate-900 border border-slate-700 text-white"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              const found = simNets.find((n) => n.name === sig.name);
                              if (found) onSelectNet(highlightedNetId === found.id ? null : found.id);
                            }}
                            className="flex items-center gap-1 hover:text-sky-300 transition"
                            title={
                              lang === 'en'
                                ? 'Click to highlight this net on 2D layout'
                                : '2B serimde vurgulamak için tıklayın'
                            }
                          >
                            <span
                              className="w-2 h-2 rounded-full inline-block"
                              style={{ backgroundColor: sig.color }}
                            />
                            <span>{sig.name}</span>
                          </button>
                          {visibleSignals.length > 1 && (
                            <button
                              type="button"
                              onClick={() => toggleProbeNet(sig.name)}
                              className="text-slate-400 hover:text-rose-400 ml-0.5"
                              title={lang === 'en' ? 'Remove probe' : 'Probu kaldır'}
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </span>
                      ))}

                      <button
                        type="button"
                        onClick={() => setShowProbePicker((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition cursor-pointer ${
                          showProbePicker
                            ? 'bg-emerald-700 border-emerald-500 text-white shadow-sm'
                            : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700 hover:border-emerald-500/50 text-emerald-300'
                        }`}
                        title={
                          lang === 'en'
                            ? 'Add or remove any circuit pin or internal node to plot on the oscilloscope'
                            : 'Osiloskopta görmek istediğiniz herhangi bir pin veya iç düğümü seçip ekleyin'
                        }
                      >
                        <Plus className="w-3 h-3" />
                        <span>{lang === 'en' ? 'Probe' : 'Prob'}</span>
                      </button>

                      {onStartSiliconReplay && (tranResult.points.length > 1 || isLayoutDirty || isSiliconReplayActive) && (
                        <button
                          type="button"
                          data-testid="spice-replay-on-silicon-btn"
                          disabled={!isSiliconReplayActive && !hasValidFreshTran}
                          onClick={() => {
                            if (isSiliconReplayActive) {
                              onStopSiliconReplay?.();
                            } else if (hasValidFreshTran) {
                              onStartSiliconReplay({
                                tran: tranResult,
                                engineLabel: activeTranEngineLabel,
                                vdd: simVdd,
                                circuitSignature: simSnapshot.circuitSignature,
                                programCycles:
                                  activeVectorCycles.length > 0 ? activeVectorCycles : undefined,
                              });
                            }
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition ${
                            isSiliconReplayActive
                              ? 'bg-amber-500 border-amber-300 text-slate-950 shadow-sm cursor-pointer'
                              : hasValidFreshTran
                              ? 'bg-slate-800/85 hover:bg-slate-700 border-slate-700 hover:border-amber-400/60 text-amber-300 hover:text-amber-200 cursor-pointer'
                              : 'bg-slate-900/80 border-slate-800 text-slate-500 opacity-65 cursor-not-allowed'
                          }`}
                          title={
                            isLayoutDirty
                              ? lang === 'en'
                                ? 'Circuit modified — click Run to re-simulate .TRAN before replaying on silicon'
                                : 'Devre değişti — Silikonda oynatmadan önce Çalıştır ile .TRAN simüle edin'
                              : !hasValidFreshTran && !isSiliconReplayActive
                              ? lang === 'en'
                                ? 'Run a valid .TRAN simulation first to replay on silicon'
                                : 'Silikonda oynatmak için önce geçerli bir .TRAN simülasyonu çalıştırın'
                              : lang === 'en'
                              ? 'Replay this real SPICE .TRAN waveform directly on the 2D Silicon Layout (glowing wires, MOSFET current flow & heat!)'
                              : 'Bu gerçek SPICE .TRAN dalga formunu doğrudan 2B Silikon Serim üzerinde canlı oynat (parlayan yollar, MOSFET akımı & ısı!)'
                          }
                        >
                          <Zap className="w-3 h-3" />
                          <span>
                            {isSiliconReplayActive
                              ? lang === 'en'
                                ? 'Replaying'
                                : 'Oynatılıyor'
                              : isLayoutDirty
                              ? lang === 'en'
                                ? 'Run .TRAN first'
                                : 'Önce .TRAN'
                              : lang === 'en'
                              ? 'Replay on Silicon'
                              : 'Silikonda Oynat'}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                      <button
                        type="button"
                        onClick={() => setAutoScaleY((v) => !v)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                          autoScaleY
                            ? 'bg-fuchsia-600/30 border-fuchsia-400 text-fuchsia-200'
                            : 'border-transparent text-slate-400 hover:text-white'
                        }`}
                        title={
                          lang === 'en'
                            ? 'Auto-Zoom Y-axis per channel (ideal for mV analog sine waves)'
                            : 'Kanal başına Y eksenini otomatik yakınlaştır (mV analog sinüsler için ideal)'
                        }
                      >
                        Auto-Y
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTranCursors((v) => !v)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                          showTranCursors
                            ? 'bg-cyan-600/30 border-cyan-400 text-cyan-200'
                            : 'border-transparent text-slate-400 hover:text-white'
                        }`}
                        title={
                          lang === 'en'
                            ? 'Toggle Dual Measurement Cursors C1 / C2 (Δt, 1/Δt, ΔV)'
                            : 'Çift Ölçüm İmleci C1 / C2 (Δt, 1/Δt, ΔV)'
                        }
                      >
                        C1/C2
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlotDisplayMode('stacked')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          plotDisplayMode === 'stacked'
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {lang === 'en' ? 'Stacked' : 'Ayrı'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlotDisplayMode('overlay')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          plotDisplayMode === 'overlay'
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {lang === 'en' ? 'Overlay' : 'Üst Üste'}
                      </button>
                    </div>
                  </div>

                  {/* Interactive Searchable Pin / Node Probe Picker Panel */}
                  {showProbePicker && (() => {
                    const q = probeSearch.trim().toLowerCase();
                    const filtered = allProbeCandidates.filter(
                      (p) => !q || p.name.toLowerCase().includes(q)
                    );
                    const groups: Array<{ role: 'OUT' | 'IN' | 'INT' | 'PWR'; label: string }> = [
                      { role: 'OUT', label: lang === 'en' ? 'Output Pins' : 'Çıkış Pinleri' },
                      { role: 'IN', label: lang === 'en' ? 'Input / Bias Pins' : 'Giriş / Bias Pinleri' },
                      { role: 'INT', label: lang === 'en' ? 'Internal Nodes' : 'İç Düğümler' },
                      { role: 'PWR', label: lang === 'en' ? 'Power Rails' : 'Güç Hatları' },
                    ];
                    return (
                      <div className="bg-slate-950 border border-emerald-500/40 rounded-xl p-2.5 space-y-2 shadow-xl">
                        <div className="flex items-center gap-1.5">
                          <div className="relative flex-1">
                            <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={probeSearch}
                              onChange={(e) => setProbeSearch(e.target.value)}
                              placeholder={
                                lang === 'en'
                                  ? `Search ${allProbeCandidates.length} pins/nodes (e.g. V1, TAIL, Y2, COUT)...`
                                  : `${allProbeCandidates.length} pin/düğüm içinde ara (örn. V1, TAIL, Y2)...`
                              }
                              className="w-full bg-slate-900 border border-slate-700 rounded-md pl-6 pr-2 py-1 text-[10.5px] font-mono text-white focus:outline-none focus:border-emerald-400"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setProbedNets(analogPreset.defaultProbes)}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-slate-200"
                          >
                            {lang === 'en' ? 'Default' : 'Varsayılan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowProbePicker(false)}
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>

                        <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                          {groups.map((grp) => {
                            const items = filtered.filter((p) => p.role === grp.role);
                            if (items.length === 0) return null;
                            return (
                              <div key={grp.role} className="space-y-1">
                                <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                  {grp.label} ({items.length})
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {items.slice(0, 60).map((item) => {
                                    const active = probedNets.includes(item.name);
                                    const vOp = opResult.nodeVoltages[item.name];
                                    return (
                                      <button
                                        key={item.name}
                                        type="button"
                                        onClick={() => toggleProbeNet(item.name)}
                                        className={`px-2 py-0.5 rounded font-mono text-[10px] border flex items-center gap-1 transition ${
                                          active
                                            ? 'bg-emerald-600/30 border-emerald-400 text-emerald-100 font-bold'
                                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600'
                                        }`}
                                      >
                                        <span
                                          className="w-1.5 h-1.5 rounded-full"
                                          style={{ backgroundColor: item.color }}
                                        />
                                        <span>{item.name}</span>
                                        {vOp !== undefined && (
                                          <span className="text-[9px] text-slate-400">
                                            {vOp.toFixed(2)}V
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* 2. Main Transient Waveform SVG — Front & Center Above the Fold! */}
                {renderTransientChart(false)}

                {/* 3. Pro Dual Cursor Measurement Readout & Sliders */}
                {showTranCursors && tranResult.points.length > 1 && (() => {
                  const pts = tranResult.points;
                  const i1 = Math.min(pts.length - 1, Math.max(0, Math.round(cursor1Frac * (pts.length - 1))));
                  const i2 = Math.min(pts.length - 1, Math.max(0, Math.round(cursor2Frac * (pts.length - 1))));
                  const p1 = pts[i1];
                  const p2 = pts[i2];
                  const dtNs = Math.abs(p2.timeNs - p1.timeNs);
                  const dtPs = dtNs * 1000;
                  const freqMhz = dtNs > 1e-6 ? 1000 / dtNs : 0;
                  const probeNet = activeTranOutput || activeTranInput || '';
                  const v1 = p1.nodeVoltages[probeNet] ?? 0;
                  const v2 = p2.nodeVoltages[probeNet] ?? 0;
                  const dvMv = (v2 - v1) * 1000;
                  return (
                    <div className="bg-slate-950/90 border border-cyan-500/40 rounded-xl p-2.5 space-y-2 text-[10.5px] font-mono">
                      <div className="flex items-center justify-between flex-wrap gap-1.5">
                        <span className="text-cyan-300">
                          <b>C1:</b> {p1.timeNs.toFixed(3)}ns ({v1.toFixed(2)}V)
                        </span>
                        <span className="text-amber-300">
                          <b>C2:</b> {p2.timeNs.toFixed(3)}ns ({v2.toFixed(2)}V)
                        </span>
                        <span className="text-emerald-300 font-bold">
                          Δt={dtPs >= 1000 ? `${dtNs.toFixed(3)}ns` : `${dtPs.toFixed(0)}ps`}
                          {freqMhz > 0 && ` (${freqMhz >= 1000 ? `${(freqMhz / 1000).toFixed(2)}GHz` : `${freqMhz.toFixed(0)}MHz`})`}
                        </span>
                        <span className="text-slate-200">
                          ΔV({probeNet})={dvMv >= 0 ? '+' : ''}{dvMv.toFixed(0)}mV
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center gap-1.5 text-cyan-300">
                          <span className="font-bold">C1</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.005}
                            value={cursor1Frac}
                            onChange={(e) => setCursor1Frac(Number(e.target.value))}
                            className="flex-1 accent-cyan-400"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-amber-300">
                          <span className="font-bold">C2</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.005}
                            value={cursor2Frac}
                            onChange={(e) => setCursor2Frac(Number(e.target.value))}
                            className="flex-1 accent-amber-400"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Compact Extracted Metrics Strip */}
                {analogPreset.kind === 'current_mirror' && (() => {
                  const refMos = simMosfets.filter(
                    (m) => m.drainNet === analogPreset.primaryIn || m.sourceNet === analogPreset.primaryIn
                  );
                  const outMos = simMosfets.filter(
                    (m) => m.drainNet === analogPreset.primaryOut || m.sourceNet === analogPreset.primaryOut
                  );
                  const iRefUa = refMos.reduce((s, m) => s + (opResult.mosfetOps[m.id]?.idUa ?? 0), 0);
                  const iOutUa = outMos.reduce((s, m) => s + (opResult.mosfetOps[m.id]?.idUa ?? 0), 0);
                  const ratio = iRefUa > 0.05 ? iOutUa / iRefUa : 0;
                  return (
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px]">
                      <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                        <span className="text-[9.5px] text-slate-400 block font-sans">I_REF</span>
                        <b className="text-amber-300">{iRefUa.toFixed(1)} µA</b>
                      </div>
                      <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                        <span className="text-[9.5px] text-slate-400 block font-sans">I_OUT</span>
                        <b className="text-emerald-300">{iOutUa.toFixed(1)} µA</b>
                      </div>
                      <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                        <span className="text-[9.5px] text-slate-400 block font-sans">
                          {lang === 'en' ? 'Mirror Ratio' : 'Ayna Oranı'}
                        </span>
                        <b className="text-sky-300">{ratio.toFixed(2)}×</b>
                      </div>
                    </div>
                  );
                })()}

                {hasAnyAnalogStim ? (
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <span className="text-[10px] text-slate-400 block">
                        {lang === 'en' ? 'Vout Swing (pp)' : 'Vout Salınım (pp)'}
                      </span>
                      <span className="font-mono font-bold text-sky-300 text-xs">
                        {tranResult.metrics.voutP2pMv !== undefined
                          ? tranResult.metrics.voutP2pMv >= 1000
                            ? `${(tranResult.metrics.voutP2pMv / 1000).toFixed(2)} V`
                            : `${tranResult.metrics.voutP2pMv} mV`
                          : '—'}
                      </span>
                    </div>
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <span className="text-[10px] text-slate-400 block">
                        {lang === 'en' ? 'Gain |Av| / Slew' : 'Kazanç |Av| / Slew'}
                      </span>
                      <span className="font-mono font-bold text-emerald-300 text-xs">
                        {tranResult.metrics.tranVoltageGain !== null &&
                        tranResult.metrics.tranVoltageGain !== undefined
                          ? `${tranResult.metrics.tranVoltageGain}×`
                          : '—'}{' '}
                        / {tranResult.metrics.slewRateVPerUs ?? 0} V/µs
                      </span>
                    </div>
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <span className="text-[10px] text-slate-400 block">
                        {lang === 'en' ? 'Power / Peak' : 'Güç / Tepe'}
                      </span>
                      <span className="font-mono font-bold text-rose-300 text-xs">
                        {tranResult.metrics.avgPowerUw}µW
                        {(tranResult.metrics.overshootMv || tranResult.metrics.undershootMv) ? (
                          <span className="text-amber-300 ml-1">
                            +{tranResult.metrics.overshootMv ?? 0}/-{tranResult.metrics.undershootMv ?? 0}mV
                          </span>
                        ) : (
                          ` / ${tranResult.metrics.peakCurrentUa}µA`
                        )}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <span className="text-[10px] text-slate-400 block">
                        {lang === 'en' ? 'Delay tpHL / tpLH' : 'Gecikme tpHL / tpLH'}
                      </span>
                      <span className="font-mono font-bold text-sky-300 text-xs">
                        {tranResult.metrics.tpHLPs !== null
                          ? `${tranResult.metrics.tpHLPs}ps`
                          : '—'}{' '}
                        /{' '}
                        {tranResult.metrics.tpLHPs !== null
                          ? `${tranResult.metrics.tpLHPs}ps`
                          : '—'}
                      </span>
                    </div>
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <span className="text-[10px] text-slate-400 block">
                        {lang === 'en' ? 'Rise / Fall (10-90%)' : 'Yükselme / Düşme'}
                      </span>
                      <span className="font-mono font-bold text-emerald-300 text-xs">
                        {tranResult.metrics.trPs !== null
                          ? `${tranResult.metrics.trPs}ps`
                          : '—'}{' '}
                        /{' '}
                        {tranResult.metrics.tfPs !== null
                          ? `${tranResult.metrics.tfPs}ps`
                          : '—'}
                      </span>
                    </div>
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <span className="text-[10px] text-slate-400 block">
                        {lang === 'en' ? 'Power / Overshoot' : 'Güç / Aşım'}
                      </span>
                      <span className="font-mono font-bold text-rose-300 text-xs">
                        {tranResult.metrics.avgPowerUw}µW
                        {(tranResult.metrics.overshootMv || tranResult.metrics.undershootMv) ? (
                          <span className="text-amber-300 ml-1">
                            +{tranResult.metrics.overshootMv ?? 0}/-{tranResult.metrics.undershootMv ?? 0}mV
                          </span>
                        ) : (
                          ` / ${tranResult.metrics.peakCurrentUa}µA`
                        )}
                      </span>
                    </div>
                  </div>
                )}

                {/* 4B. LIVE TRANSISTOR-VERIFIED EXECUTION TRACE (Assembly / Bus Vector Program) */}
                {vectorExecutionTrace.length > 0 && (
                  <div
                    data-testid="vector-execution-trace"
                    className="bg-slate-950/90 border border-emerald-500/40 rounded-xl overflow-hidden"
                  >
                    <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'en'
                            ? `Transistor-Verified Execution (${vectorExecutionTrace.length} cycles)`
                            : `Transistör Seviyesi Çalışma İzi (${vectorExecutionTrace.length} çevrim)`}
                        </span>
                      </span>
                      {onStartSiliconReplay && hasValidFreshTran && (
                        <button
                          type="button"
                          onClick={() =>
                            onStartSiliconReplay({
                              tran: tranResult,
                              engineLabel: activeTranEngineLabel,
                              vdd: simVdd,
                              circuitSignature: simSnapshot.circuitSignature,
                              programCycles: activeVectorCycles,
                            })
                          }
                          className="px-2 py-0.5 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-amber-400/50 text-amber-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Zap className="w-3 h-3" />
                          <span>
                            {lang === 'en' ? 'Replay on Silicon' : 'Silikonda İzle'}
                          </span>
                        </button>
                      )}
                    </div>
                    <div className="overflow-x-auto max-h-44 overflow-y-auto">
                      <table className="w-full text-left font-mono text-[11px] tabular-nums">
                        <thead className="bg-slate-900 text-slate-400 border-b border-slate-800 sticky top-0">
                          <tr>
                            <th className="py-1 px-2">#</th>
                            <th className="py-1 px-2">
                              {lang === 'en' ? 'Asm / Vector' : 'Komut / Vektör'}
                            </th>
                            {vectorExecutionTrace[0].outputs.slice(0, 6).map((ob) => (
                              <th key={ob.name} className="py-1 px-2 text-sky-300">
                                {ob.name}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {vectorExecutionTrace.map(({ cycle, outputs }) => {
                            const isCurReplay =
                              isSiliconReplayActive &&
                              siliconReplayTimeNs !== null &&
                              siliconReplayTimeNs >= cycle.tStartNs &&
                              siliconReplayTimeNs < cycle.tEndNs;
                            return (
                              <tr
                                key={cycle.index}
                                onClick={() => {
                                  if (!isSiliconReplayActive && onStartSiliconReplay && hasValidFreshTran) {
                                    onStartSiliconReplay({
                                      tran: tranResult,
                                      engineLabel: activeTranEngineLabel,
                                      vdd: simVdd,
                                      circuitSignature: simSnapshot.circuitSignature,
                                      programCycles: activeVectorCycles,
                                    });
                                  }
                                  onSeekSiliconReplayTimeNs?.(cycle.sampleTimeNs);
                                }}
                                title={
                                  lang === 'en'
                                    ? `Click to jump Silicon Replay to Cycle ${cycle.index} (${cycle.sampleTimeNs.toFixed(1)} ns)`
                                    : `Silikon Replay'i Çevrim ${cycle.index} (${cycle.sampleTimeNs.toFixed(1)} ns) anına atlamak için tıklayın`
                                }
                                className={`cursor-pointer transition ${
                                  isCurReplay
                                    ? 'bg-emerald-500/15 text-white'
                                    : 'hover:bg-slate-900/80 text-slate-200'
                                }`}
                              >
                                <td className="py-1 px-2 text-slate-400">C{cycle.index}</td>
                                <td className="py-1 px-2 font-semibold text-amber-300 whitespace-nowrap">
                                  {cycle.label}
                                </td>
                                {outputs.slice(0, 6).map((ob) => (
                                  <td key={ob.name} className="py-1 px-2 whitespace-nowrap">
                                    <span
                                      className={
                                        ob.hasTransition
                                          ? 'text-amber-300'
                                          : ob.value === null
                                          ? 'text-slate-500'
                                          : 'text-emerald-300 font-semibold'
                                      }
                                    >
                                      {ob.hex}
                                    </span>
                                    {ob.width > 1 && ob.value !== null && (
                                      <span className="text-slate-400 ml-1">({ob.value})</span>
                                    )}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 4C. ASSEMBLY / DIGITAL BUS VECTOR PROGRAM (Compiles to real BSIM4 SPICE PWL!) */}
                {!isAnalogCircuit && classified.inputNets.length > 0 && (
                  <div className="bg-slate-950/85 border border-slate-800 rounded-xl overflow-hidden">
                    <button
                      type="button"
                      data-testid="tran-drawer-vector-asm"
                      onClick={() => setOpenVectorDrawer((v) => !v)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-900/70 transition cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                        {openVectorDrawer ? (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>
                          {isCpuAsmCircuit
                            ? lang === 'en'
                              ? 'CPU Assembly Program (BSIM4 PWL)'
                              : 'CPU Assembly Programı (BSIM4 PWL)'
                            : lang === 'en'
                            ? 'Bus / Vector Program (SPICE PWL)'
                            : 'Veri Yolu / Vektör Programı (SPICE PWL)'}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                        {activeVectorCycles.length > 0
                          ? `${activeVectorCycles.length} cyc · ${(activeVectorCycles.length * vectorCycleNs).toFixed(0)}ns`
                          : isCpuAsmCircuit
                          ? 'LDI · ADD · SUB · XOR'
                          : `${signalBusGroups.filter((b) => b.isInput).length} in`}
                      </span>
                    </button>

                    {openVectorDrawer && (
                      <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-2">
                        <div className="text-[11px] font-mono text-slate-400 leading-relaxed break-words">
                          <span className="text-slate-300 font-semibold">IN:</span>{' '}
                          {signalBusGroups
                            .filter((b) => b.isInput)
                            .map((b) => (b.width > 1 ? `${b.name}[${b.width - 1}:0]` : b.name))
                            .join(', ') || '—'}
                          {' · '}
                          <span className="text-slate-300 font-semibold">OUT:</span>{' '}
                          <span className="text-sky-300">
                            {signalBusGroups
                              .filter((b) => !b.isInput)
                              .slice(0, 8)
                              .map((b) => (b.width > 1 ? `${b.name}[${b.width - 1}:0]` : b.name))
                              .join(', ') || '—'}
                          </span>
                        </div>

                        <textarea
                          data-testid="vector-program-editor"
                          aria-label={
                            lang === 'en'
                              ? 'Assembly or Bus Vector Program'
                              : 'Assembly veya Veri Yolu Vektör Programı'
                          }
                          value={vectorProgramText}
                          onChange={(e) => {
                            setVectorProgramText(e.target.value);
                            if (vectorCompileErrors.length > 0) setVectorCompileErrors([]);
                          }}
                          rows={6}
                          spellCheck={false}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 font-mono text-[11px] text-emerald-300 focus:outline-none focus:border-emerald-500 leading-relaxed resize-y"
                          placeholder={
                            isCpuAsmCircuit
                              ? 'RST\nLDI 5\nMOVB\nLDI 3\nADD'
                              : 'A=0x1 B=0x2 ; Cycle 0\nA=0x3 B=0x1 ; Cycle 1'
                          }
                        />

                        {vectorCompileErrors.length > 0 && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 border border-rose-500/50 text-rose-200 font-mono text-[11px] space-y-0.5">
                            {vectorCompileErrors.slice(0, 3).map((e, i) => (
                              <div key={i}>{e}</div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                            <span>{lang === 'en' ? 'Clock T:' : 'Saat T:'}</span>
                            <select
                              data-testid="vector-cycle-period-select"
                              value={vectorCycleNs}
                              onChange={(e) => setVectorCycleNs(Number(e.target.value))}
                              className="bg-slate-900 border border-slate-700 rounded-md px-1.5 py-1 font-mono text-[11px] text-slate-100 tabular-nums cursor-pointer"
                            >
                              <option value={2}>2 ns (500 MHz)</option>
                              <option value={4}>4 ns (250 MHz)</option>
                              <option value={6}>6 ns (167 MHz)</option>
                              <option value={8}>8 ns (125 MHz)</option>
                              <option value={12}>12 ns (83 MHz)</option>
                            </select>
                          </label>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const def = generateDefaultVectorProgram(
                                  classified.inputNets,
                                  classified.outputNets
                                );
                                setVectorProgramText(def.program);
                                setVectorCycleNs(def.cyclePeriodNs);
                                setVectorCompileErrors([]);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-200 text-[11px] font-semibold cursor-pointer"
                            >
                              {lang === 'en' ? 'Reset' : 'Sıfırla'}
                            </button>
                            <button
                              type="button"
                              data-testid="run-vector-program-btn"
                              onClick={handleRunVectorProgram}
                              disabled={ngRunning || isSimulatingTran}
                              className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-45 border border-emerald-500/45 text-white text-[11px] font-semibold flex items-center gap-1.5 transition cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>
                                {lang === 'en' ? 'Run Program (BSIM4)' : 'Programı Çalıştır (BSIM4)'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 5. ACCORDION 1: Sources & Ports (Zero duplicates — single clean place for all inputs, modes & pins!) */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    data-testid="tran-drawer-sources"
                    onClick={() => setOpenSourcesDrawer((v) => !v)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-900/70 transition cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-200">
                      {openSourcesDrawer ? (
                        <ChevronDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span>{lang === 'en' ? 'Sources & Ports' : 'Kaynaklar & Pinler'}</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 truncate">
                      {activeTranInput}→{activeTranOutput}
                      {unityGainFeedback
                        ? ' · Unity-FB'
                        : !hasAnySineStim
                        ? ` · ${activeDigitalPresetKind === 'unit_step' ? 'Step' : activeDigitalPresetKind === 'fall_step' ? 'Fall' : 'Pulse'}`
                        : ` · ${activeDrivenNets.length} pins`}
                    </span>
                  </button>

                  {openSourcesDrawer && (
                    <div className="px-3 pb-3 pt-1.5 border-t border-slate-800/80 space-y-2.5">
                      {/* Quick Topology / Waveform Presets */}
                      {(analogPreset.kind === 'ota_5t' || analogPreset.kind === 'miller_opamp') &&
                      analogPreset.invFeedbackInput ? (
                        <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleToggleUnityGainFeedback(false)}
                            className={`flex-1 py-1 px-2 rounded text-[10px] font-bold transition cursor-pointer ${
                              !unityGainFeedback
                                ? 'bg-fuchsia-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en' ? 'Open-Loop (SIN)' : 'Açık Çevrim (SIN)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleUnityGainFeedback(true)}
                            className={`flex-1 py-1 px-2 rounded text-[10px] font-bold transition cursor-pointer ${
                              unityGainFeedback
                                ? 'bg-emerald-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en'
                              ? `Unity-Gain (${analogPreset.primaryOut}→${analogPreset.invFeedbackInput})`
                              : `Birim Kazanç (${analogPreset.primaryOut}→${analogPreset.invFeedbackInput})`}
                          </button>
                        </div>
                      ) : !hasAnySineStim ? (
                        <div className="grid grid-cols-3 gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800 text-[10px] font-bold">
                          <button
                            type="button"
                            onClick={() => applyDigitalStimPreset('clock')}
                            className={`py-1 rounded transition cursor-pointer ${
                              activeDigitalPresetKind === 'clock'
                                ? 'bg-sky-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en' ? 'Pulse' : 'Darbe'}
                          </button>
                          <button
                            type="button"
                            onClick={() => applyDigitalStimPreset('unit_step')}
                            className={`py-1 rounded transition cursor-pointer ${
                              activeDigitalPresetKind === 'unit_step'
                                ? 'bg-emerald-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en' ? 'Step u(t)' : 'Basamak u(t)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => applyDigitalStimPreset('fall_step')}
                            className={`py-1 rounded transition cursor-pointer ${
                              activeDigitalPresetKind === 'fall_step'
                                ? 'bg-amber-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en' ? 'Fall Step' : 'Düşen Basamak'}
                          </button>
                        </div>
                      ) : null}

                      {/* Explicit .TRAN Measure Input & Output Port Picker */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="space-y-0.5">
                          <span className="text-[9.5px] font-semibold text-slate-400 block">
                            {lang === 'en' ? 'Measure Input:' : 'Ölçüm Girişi:'}
                          </span>
                          <select
                            value={activeTranInput}
                            data-testid="tran-input-select"
                            onChange={(e) => setSelectedTranInput(e.target.value)}
                            className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10.5px] font-mono font-bold text-amber-300"
                          >
                            {selectSignalCandidates.map((p) => (
                              <option key={p.name} value={p.name}>
                                {p.name} [{p.role}]
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[9.5px] font-semibold text-slate-400 block">
                            {lang === 'en' ? 'Measure Output:' : 'Ölçüm Çıkışı:'}
                          </span>
                          <select
                            value={activeTranOutput}
                            data-testid="tran-output-select"
                            onChange={(e) => setSelectedTranOutput(e.target.value)}
                            className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10.5px] font-mono font-bold text-sky-300"
                          >
                            {selectSignalCandidates.map((p) => (
                              <option key={p.name} value={p.name}>
                                {p.name} [{p.role}]
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      {/* Driven Pin Sources + Drive Any Custom Pin */}
                      {selectSignalCandidates.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[10px] font-semibold text-slate-400">
                              {lang === 'en'
                                ? `Driven Pin Sources (${activeDrivenNets.length}):`
                                : `Sürülen Pin Kaynakları (${activeDrivenNets.length}):`}
                            </span>
                            {addableDriveCandidates.length > 0 && (
                              <select
                                value=""
                                data-testid="tran-add-drive-pin"
                                onChange={(e) => {
                                  if (e.target.value) addCustomDrivenNet(e.target.value);
                                }}
                                className="bg-slate-900 border border-emerald-500/45 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold text-emerald-300 cursor-pointer"
                              >
                                <option value="">
                                  {lang === 'en' ? '+ Drive Pin…' : '+ Pin Sür…'}
                                </option>
                                {addableDriveCandidates.map((p) => (
                                  <option key={p.name} value={p.name}>
                                    + {p.name} [{p.role}]
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                            {activeDrivenNets.length === 0 && (
                              <div className="text-[10px] text-slate-400 italic px-2 py-1.5 rounded-lg bg-slate-900/60 border border-dashed border-slate-800">
                                {lang === 'en'
                                  ? 'No driven sources (all pins Hi-Z). Use "+ Drive Pin…" to attach a source.'
                                  : 'Sürülen kaynak yok (tüm pinler Hi-Z). Kaynak bağlamak için "+ Pin Sür…" kullanın.'}
                              </div>
                            )}
                            {(showAllDrivenPins ? activeDrivenNets : activeDrivenNets.slice(0, 24)).map((inName, pIdx) => {
                              const isFbLocked =
                                unityGainFeedback && analogPreset.invFeedbackInput === inName;
                              const cfg: PinStimulusConfig = pinStimuli[inName] ?? { kind: 'clock' };
                              return (
                                <PinStimulusEditor
                                  key={inName}
                                  lang={lang}
                                  pinName={inName}
                                  pinIndex={pIdx}
                                  cfg={cfg}
                                  vddVoltage={vddVoltage}
                                  durationNs={durationNs}
                                  basePeriodNs={basePeriodNs}
                                  riseTimePs={riseTimePs}
                                  isFbLocked={isFbLocked}
                                  fbOutName={analogPreset.primaryOut}
                                  testIdPrefix="tran"
                                  onChange={(patch) => updatePinStimulus(inName, patch)}
                                  onRemove={() => removeCustomDrivenNet(inName)}
                                  onAutoScaleY={() => setAutoScaleY(true)}
                                />
                              );
                            })}
                            {activeDrivenNets.length > 24 && (
                              <button
                                type="button"
                                onClick={() => setShowAllDrivenPins((v) => !v)}
                                className="w-full py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-semibold text-sky-300 cursor-pointer"
                              >
                                {showAllDrivenPins
                                  ? lang === 'en'
                                    ? 'Show fewer pins'
                                    : 'Daha az pin göster'
                                  : lang === 'en'
                                  ? `Show all ${activeDrivenNets.length} driven pins…`
                                  : `Tüm ${activeDrivenNets.length} sürülen pini göster…`}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 6. ACCORDION 2: Simulation & Load Setup (Full Pro Numeric Control!) */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    data-testid="tran-drawer-setup"
                    onClick={() => setOpenSetupDrawer((v) => !v)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-900/70 transition cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-200">
                      {openSetupDrawer ? (
                        <ChevronDown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span>{lang === 'en' ? 'Simulation & Load' : 'Simülasyon & Yük'}</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 truncate">
                      T={durationNs}ns · Δt={stepPsChoice === 'auto' ? 'Auto' : `${stepPsChoice}p`}
                      {tranResult.points.length > 0 ? ` (${tranResult.points.length} pts)` : ''} · C_L={loadCapFf}fF
                      {analogPreset.kind === 'miller_opamp' ? ` · C_C=${millerCcFf}fF` : ''}
                    </span>
                  </button>

                  {openSetupDrawer && (
                    <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-2.5">
                      {/* Time Window (T_stop, T_start), Free Step Size Δt, Edge tr/tf, Integration */}
                      <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
                        <label className="space-y-0.5">
                          <span className="text-slate-400 block font-sans text-[9.5px]">T_stop (ns)</span>
                          <input
                            type="number"
                            data-testid="tran-tstop-input"
                            step={hasAnySineStim ? 10 : 0.5}
                            min={0.1}
                            max={100000}
                            value={durationNs}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (!Number.isFinite(v) || v <= 0) return;
                              const clamped = Math.max(0.1, Math.min(100000, v));
                              setDigitalStopNs(clamped);
                              setAnalogDurationNs(clamped);
                            }}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-sky-300 font-bold"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-slate-400 block font-sans text-[9.5px]">T_start (ns)</span>
                          <input
                            type="number"
                            data-testid="tran-tstart-input"
                            step={0.1}
                            min={0}
                            max={Math.max(0, Number((durationNs * 0.9).toFixed(2)))}
                            value={tranStartNs}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isFinite(v) && v >= 0) setTranStartNs(v);
                            }}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-cyan-300 font-bold"
                          />
                        </label>
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between font-sans text-[9.5px] gap-1">
                            <span className="text-slate-400 truncate">
                              Step Δt (ps)
                              {stepPsChoice !== 'auto' && effectiveStepPs > stepPsChoice + 0.05 && (
                                <span
                                  className="ml-1 font-mono text-[8.5px] text-amber-300"
                                  title={
                                    lang === 'en'
                                      ? `Capped at 2500 points (effective Δt = ${effectiveStepPs} ps)`
                                      : `2500 nokta sınırı (etkin Δt = ${effectiveStepPs} ps)`
                                  }
                                >
                                  →{effectiveStepPs}p
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => setStepPsChoice(stepPsChoice === 'auto' ? 2 : 'auto')}
                              className={`px-1 py-0.2 rounded font-mono text-[8.5px] font-bold border cursor-pointer ${
                                stepPsChoice === 'auto'
                                  ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                              }`}
                            >
                              Auto
                            </button>
                          </div>
                          <input
                            type="number"
                            data-testid="tran-step-input"
                            step={1}
                            min={0.2}
                            max={50000}
                            value={stepPsChoice === 'auto' ? effectiveStepPs : stepPsChoice}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isFinite(v) && v >= 0.2) setStepPsChoice(v);
                            }}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-emerald-300 font-bold"
                          />
                        </div>
                        <label className="space-y-0.5">
                          <span className="text-slate-400 block font-sans text-[9.5px]">Edge tr/tf (ps)</span>
                          <input
                            type="number"
                            data-testid="tran-edge-input"
                            step={5}
                            min={0.5}
                            max={100000}
                            value={riseTimePs}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isFinite(v) && v >= 0.5) setRiseTimePs(v);
                            }}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-amber-300 font-bold"
                          />
                        </label>
                        <label className="col-span-2 space-y-0.5">
                          <span className="text-slate-400 block font-sans text-[9.5px]">
                            {lang === 'en' ? 'Integration Method' : 'Entegrasyon Yöntemi'}
                          </span>
                          <select
                            value={integrationMethod}
                            onChange={(e) => setIntegrationMethod(e.target.value as TranIntegrationMethod)}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-fuchsia-300 font-bold"
                          >
                            <option value="trapezoidal">Trapezoidal (2nd-order)</option>
                            <option value="backward_euler">
                              {simEngine === 'ngspice' ? 'Gear (Stiff)' : 'Backward Euler'}
                            </option>
                          </select>
                        </label>
                      </div>

                      {/* Output Load Capacitance Slider + Exact Numeric Input */}
                      <div>
                        <div className="flex items-center justify-between text-[10.5px] mb-0.5">
                          <span className="text-slate-300">
                            {lang === 'en' ? 'Output Load (C_load):' : 'Çıkış Yükü (C_load):'}
                          </span>
                          <div className="flex items-center gap-1 font-mono">
                            <input
                              type="number"
                              min={0}
                              max={100000}
                              step={5}
                              value={loadCapFf}
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                if (Number.isFinite(v) && v >= 0) setLoadCapFf(v);
                              }}
                              className="w-16 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-right text-[10px] font-bold text-amber-300"
                            />
                            <span className="text-amber-300 text-[10px]">fF</span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={200}
                          step={5}
                          value={Math.min(200, loadCapFf)}
                          onChange={(e) => setLoadCapFf(parseInt(e.target.value, 10))}
                          className="w-full accent-amber-500"
                        />
                      </div>

                      {/* Digital Base Clock Period (Slider + Exact Numeric Input) */}
                      {hasAnyClockedStim && (
                        <div>
                          <div className="flex items-center justify-between text-[10.5px] mb-0.5">
                            <span className="text-slate-300">
                              {lang === 'en' ? 'Default Period:' : 'Varsayılan Periyot:'}
                            </span>
                            <div className="flex items-center gap-1 font-mono">
                              <input
                                type="number"
                                data-testid="tran-period-input"
                                min={0.05}
                                max={10000}
                                step={0.1}
                                value={basePeriodNs}
                                onChange={(e) => {
                                  const nextP = parseFloat(e.target.value);
                                  if (!Number.isFinite(nextP) || nextP < 0.05) return;
                                  setBasePeriodNs(nextP);
                                  if (digitalStopNs !== null && nextP * 1.25 > digitalStopNs) {
                                    setDigitalStopNs(null);
                                  }
                                }}
                                className="w-16 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-right text-[10px] font-bold text-sky-300"
                              />
                              <span className="text-sky-300 text-[10px]">ns</span>
                            </div>
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={20.0}
                            step={0.5}
                            value={Math.min(20, Math.max(0.5, basePeriodNs))}
                            onChange={(e) => {
                              const nextP = parseFloat(e.target.value);
                              setBasePeriodNs(nextP);
                              if (digitalStopNs !== null && nextP * 1.25 > digitalStopNs) {
                                setDigitalStopNs(null);
                              }
                            }}
                            className="w-full accent-sky-500"
                          />
                        </div>
                      )}

                      {/* Miller Op-Amp Compensation Sliders (when Miller Op-Amp is loaded) */}
                      {analogPreset.kind === 'miller_opamp' && (
                        <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-800/80">
                          <label className="space-y-0.5">
                            <div className="flex justify-between text-[10px]">
                              <span className="text-slate-300">Miller C_C:</span>
                              <b className="font-mono text-sky-300">{millerCcFf} fF</b>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={400}
                              step={20}
                              value={millerCcFf}
                              onChange={(e) => setMillerCcFf(parseInt(e.target.value, 10))}
                              className="w-full accent-sky-500"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <div className="flex justify-between text-[10px]">
                              <span className="text-slate-300">Nulling R_Z:</span>
                              <b className="font-mono text-amber-300">{(millerRzOhm / 1000).toFixed(1)} kΩ</b>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={5000}
                              step={250}
                              value={millerRzOhm}
                              onChange={(e) => setMillerRzOhm(parseInt(e.target.value, 10))}
                              className="w-full accent-amber-500"
                            />
                          </label>
                        </div>
                      )}

                      {/* Current Mirror Pull-Up Load (when Current Mirror is loaded) */}
                      {analogPreset.kind === 'current_mirror' && (
                        <div className="pt-1.5 border-t border-slate-800/80">
                          <div className="flex justify-between text-[10px] mb-0.5">
                            <span className="text-slate-300">
                              {lang === 'en' ? 'IOUT Pull-Up Load (R_L):' : 'IOUT Yük Direnci (R_L):'}
                            </span>
                            <b className="font-mono text-sky-300">{mirrorLoadKOhm} kΩ</b>
                          </div>
                          <input
                            type="range"
                            min={1}
                            max={20}
                            step={1}
                            value={mirrorLoadKOhm}
                            onChange={(e) => setMirrorLoadKOhm(parseInt(e.target.value, 10))}
                            className="w-full accent-sky-500"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ==================== MODE 2: .DC VOLTAGE TRANSFER CURVE (VTC) ==================== */}
            {analysisMode === 'dc' && (
              <div className="space-y-3">
                {/* Input Sweep Selector + Output Probe Selector & Other Input Bias */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] font-semibold text-slate-400 block">
                        {lang === 'en' ? 'Sweep Input (X-Axis):' : 'Giriş Tarama (X):'}
                      </span>
                      <select
                        value={activeSweepInput}
                        onChange={(e) => setSelectedSweepInput(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-amber-300"
                      >
                        {selectSignalCandidates.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] font-semibold text-slate-400 block">
                        {lang === 'en' ? 'Output Probe (Y-Axis):' : 'Çıkış Probu (Y):'}
                      </span>
                      <select
                        value={activeDcOutput}
                        onChange={(e) => setSelectedDcOutput(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-sky-300"
                      >
                        {selectSignalCandidates.map((p) => (
                          <option key={p.name} value={p.name}>
                            V({p.name}) [{p.role}]
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Pro DC Sweep Range: V_start, V_stop, V_step (mV) */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-slate-800/90 text-[9.5px] font-mono">
                    <label className="space-y-0.5">
                      <span className="text-slate-400 block font-sans">V_start (V)</span>
                      <input
                        type="number"
                        data-testid="dc-vstart-input"
                        step={0.05}
                        min={-2}
                        max={simVdd}
                        value={Number(effectiveDcStartV.toFixed(3))}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v)) setDcVStart(v);
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 font-bold"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-slate-400 block font-sans">V_stop (V)</span>
                      <input
                        type="number"
                        data-testid="dc-vstop-input"
                        step={0.05}
                        min={0.05}
                        max={Math.max(5, simVdd * 2)}
                        value={Number(effectiveDcStopV.toFixed(3))}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v)) setDcVStop(v);
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 font-bold"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex items-center justify-between font-sans">
                        <span className="text-slate-400">Step (mV)</span>
                        {(dcVStart !== null || dcVStop !== null || dcVStepMv !== 20) && (
                          <button
                            type="button"
                            onClick={() => {
                              setDcVStart(null);
                              setDcVStop(null);
                              setDcVStepMv(20);
                            }}
                            className="text-[8.5px] text-sky-400 hover:text-sky-200 cursor-pointer"
                          >
                            0→VDD
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        data-testid="dc-vstep-input"
                        step={2}
                        min={1}
                        max={500}
                        value={dcVStepMv}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v) && v >= 1) setDcVStepMv(v);
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-emerald-300 font-bold"
                      />
                    </label>
                  </div>

                  {/* Secondary Input Bias toggles for multi-input gates (e.g. NAND2, NOR2, XOR2) */}
                  {activeDrivenNets.length > 1 && (
                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-800 flex-wrap">
                      <span className="text-[10.5px] text-slate-400">
                        {lang === 'en'
                          ? 'Other Input Bias (click to toggle):'
                          : 'Diğer Girişlerin Sabit Gerilimi:'}
                      </span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {activeDrivenNets
                          .filter((n) => n !== activeSweepInput)
                          .map((otherIn) => {
                            const isHigh = !!simInputs[otherIn];
                            return (
                              <button
                                key={otherIn}
                                onClick={() => handleToggleSimInput(otherIn)}
                                className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-bold border ${
                                  isHigh
                                    ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                                    : 'bg-slate-800 border-slate-700 text-slate-300'
                                }`}
                              >
                                {otherIn} = {isHigh ? `${simVdd}V (1)` : '0V (0)'}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* VTC Curve & Short-Circuit Current Chart */}
                {renderDcSweepChart(false)}

                {/* Extracted VTC & Noise Margin Metrics Grid */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-amber-400 uppercase">
                      {lang === 'en'
                        ? 'Switching Threshold & Gain'
                        : 'Anahtarlama Eşiği & Kazanç'}
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-400">VM (Vout = Vin):</span>
                      <b className="text-amber-300">
                        {dcSweepResult.metrics.vm} V
                      </b>
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-400">
                        {lang === 'en' ? 'Max Gain |Av|:' : 'Maks. Kazanç |Av|:'}
                      </span>
                      <b className="text-sky-300">
                        {dcSweepResult.metrics.maxGain} V/V
                      </b>
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-400">
                        {lang === 'en' ? 'Peak Crowbar Idd:' : 'Tepe Kısa-Devre Idd:'}
                      </span>
                      <b className="text-rose-300">
                        {dcSweepResult.metrics.peakIddUa} µA
                      </b>
                    </div>
                  </div>

                  <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-emerald-400 uppercase">
                      {lang === 'en'
                        ? 'Noise Margins (NML / NMH)'
                        : 'Gürültü Marjları (NML / NMH)'}
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-400">VIL / VIH:</span>
                      <b className="text-slate-200">
                        {dcSweepResult.metrics.vil}V / {dcSweepResult.metrics.vih}V
                      </b>
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-400">NML (VIL - VOL):</span>
                      <b className="text-emerald-300">
                        {dcSweepResult.metrics.nml} V
                      </b>
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-400">NMH (VOH - VIH):</span>
                      <b className="text-emerald-300">
                        {dcSweepResult.metrics.nmh} V
                      </b>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== MODE 3: .OP OPERATING POINT & TRUTH TABLE ==================== */}
            {analysisMode === 'op' && (
              <div className="space-y-3">
                {/* Interactive Input Port Voltage Switches + Drive Any Pin */}
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-400 uppercase text-[10px] flex items-center justify-between gap-1.5 flex-wrap">
                    <span>
                      {lang === 'en'
                        ? 'Interactive DC Input Sources'
                        : 'Etkileşimli DC Giriş Kaynakları'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-emerald-300">
                        Idd = {opResult.iddUa} µA • P = {opResult.staticPowerUw} µW
                      </span>
                      {addableDriveCandidates.length > 0 && (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) addCustomDrivenNet(e.target.value);
                          }}
                          className="bg-slate-900 border border-emerald-500/45 rounded px-1 py-0.5 text-[9.5px] font-mono font-bold text-emerald-300 normal-case cursor-pointer"
                        >
                          <option value="">{lang === 'en' ? '+ Drive Pin' : '+ Pin Sür'}</option>
                          {addableDriveCandidates.map((p) => (
                            <option key={p.name} value={p.name}>
                              + {p.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                  {(showAllDrivenPins ? activeDrivenNets : activeDrivenNets.slice(0, 24)).map((inName) => {
                    const isCustomDriven = customDrivenNets.includes(inName) && !classified.inputNets.includes(inName);
                    const isAnalogPin = hasAnyAnalogStim && inName in analogFixedBias;
                    const analogV = analogFixedBias[inName] ?? simVdd * 0.5;
                    const isHigh = !!simInputs[inName];
                    return (
                      <div
                        key={inName}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-800/90 border border-slate-700"
                      >
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="font-mono font-bold text-xs text-white">
                            V({inName})
                          </span>
                          {isCustomDriven && (
                            <button
                              type="button"
                              onClick={() => removeCustomDrivenNet(inName)}
                              className="p-0.5 rounded text-slate-400 hover:text-rose-300 cursor-pointer"
                              title={lang === 'en' ? 'Remove DC source' : 'DC kaynağı kaldır'}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        {isAnalogPin ? (
                          <div className="flex items-center gap-1.5 flex-1 justify-end min-w-0">
                            <input
                              type="range"
                              min={0}
                              max={simVdd}
                              step={0.01}
                              value={analogV}
                              aria-label={`DC Bias ${inName}`}
                              onChange={(e) => {
                                const nextV = Number(e.target.value);
                                if (Number.isFinite(nextV)) {
                                  updatePinStimulus(inName, {
                                    kind: pinStimuli[inName]?.kind === 'sine' ? 'sine' : 'dc',
                                    dcV: Number(Math.max(0, Math.min(simVdd, nextV)).toFixed(3)),
                                  });
                                }
                              }}
                              className="w-24 sm:w-28 accent-amber-400 cursor-pointer"
                            />
                            <div className="flex items-center bg-slate-950 border border-amber-400/40 rounded px-1.5 py-0.5">
                              <input
                                type="number"
                                min={0}
                                max={simVdd}
                                step={0.01}
                                value={Number(analogV.toFixed(3))}
                                data-testid={`op-bias-${inName.toLowerCase()}`}
                                onChange={(e) => {
                                  const nextV = parseFloat(e.target.value);
                                  if (Number.isFinite(nextV)) {
                                    updatePinStimulus(inName, {
                                      kind: pinStimuli[inName]?.kind === 'sine' ? 'sine' : 'dc',
                                      dcV: Number(Math.max(0, Math.min(simVdd, nextV)).toFixed(3)),
                                    });
                                  }
                                }}
                                className="w-12 bg-transparent text-amber-200 font-mono font-bold text-[11px] text-right rounded focus-visible:ring-2 focus-visible:ring-sky-400"
                              />
                              <span className="text-[10px] font-mono text-amber-300/80 ml-0.5">V</span>
                            </div>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleToggleSimInput(inName)}
                            className={`px-3 py-1 rounded-md font-mono font-bold text-xs transition ${
                              isHigh
                                ? 'bg-emerald-600 text-white shadow'
                                : 'bg-slate-700 text-slate-300'
                            }`}
                          >
                            {isHigh
                              ? `${lang === 'en' ? 'Logic 1' : 'Lojik 1'} (${simVdd}V)`
                              : `${lang === 'en' ? 'Logic 0' : 'Lojik 0'} (0.00V)`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Analog Node Voltages & Total Node Capacitances */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-slate-400 uppercase text-[10px]">
                      {lang === 'en'
                        ? `SPICE .OP Node Voltages & Capacitance (${simNets.length})`
                        : `SPICE .OP Düğüm Gerilimleri & Kapasitans (${simNets.length})`}
                    </div>
                    {simNets.length > 60 && (
                      <button
                        type="button"
                        onClick={() => setShowAllOpNodes((v) => !v)}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                      >
                        {showAllOpNodes
                          ? lang === 'en'
                            ? 'Top 60'
                            : 'İlk 60'
                          : lang === 'en'
                            ? `Show all ${simNets.length}`
                            : `Tümünü göster (${simNets.length})`}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(showAllOpNodes
                      ? simNets
                      : [...simNets]
                          .sort((a, b) => {
                            const rank = (n: ExtractedNet) =>
                              n.isSupply || n.isGround
                                ? 0
                                : n.isLabeled && !/^N_(?:Y|INT|W)\d+$/i.test(n.name)
                                  ? 1
                                  : n.isLabeled
                                    ? 2
                                    : 3;
                            return rank(a) - rank(b);
                          })
                          .slice(0, 60)
                    ).map((n) => {
                      const v = opResult.nodeVoltages[n.name] ?? 0;
                      const cTot = opResult.nodeCapsFf[n.name] ?? n.totalCapFf;
                      const isSel = highlightedNetId === n.id;
                      return (
                        <div
                          key={n.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isSel}
                          onClick={() => onSelectNet(isSel ? null : n.id)}
                          onKeyDown={(e) => {
                            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              onSelectNet(isSel ? null : n.id);
                            }
                          }}
                          className={`p-2 rounded-lg border cursor-pointer transition font-mono ${
                            isSel
                              ? 'bg-sky-950/70 border-sky-400'
                              : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-white font-bold">{n.name}</span>
                            <span
                              className={
                                v >= simVdd * 0.7
                                  ? 'text-emerald-400 font-bold'
                                  : v <= simVdd * 0.3
                                  ? 'text-sky-400 font-bold'
                                  : 'text-amber-400 font-bold'
                              }
                            >
                              {v.toFixed(3)}V
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 flex justify-between mt-0.5">
                            <span>C_tot:</span>
                            <span className="text-sky-300">
                              {cTot.toFixed(2)} fF
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* MOSFET Small-Signal & Operating Point Inspector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-slate-400 uppercase text-[10px]">
                      {lang === 'en'
                        ? `MOSFET Operating Regions, Id, gm & Vth (${simMosfets.length})`
                        : `MOSFET Çalışma Bölgeleri, Id & gm (${simMosfets.length})`}
                    </div>
                    {simMosfets.length > 60 && (
                      <button
                        type="button"
                        onClick={() => setShowAllOpMos((v) => !v)}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                      >
                        {showAllOpMos
                          ? lang === 'en'
                            ? 'First 60'
                            : 'İlk 60'
                          : lang === 'en'
                            ? `Show all ${simMosfets.length}`
                            : `Tümünü göster (${simMosfets.length})`}
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {(showAllOpMos ? simMosfets : simMosfets.slice(0, 60)).map((m) => {
                      const mop = opResult.mosfetOps[m.id];
                      if (!mop) return null;
                      const isSel = highlightedMosfetId === m.id;
                      return (
                        <div
                          key={m.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isSel}
                          onClick={() => onSelectMosfet(isSel ? null : m.id)}
                          onKeyDown={(e) => {
                            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              onSelectMosfet(isSel ? null : m.id);
                            }
                          }}
                          className={`p-2.5 rounded-lg border cursor-pointer transition font-mono text-[11px] space-y-1 ${
                            isSel
                              ? 'bg-slate-800 border-amber-400'
                              : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-white">
                              {m.id}{' '}
                              <span
                                className={
                                  m.type === 'nmos'
                                    ? 'text-emerald-400'
                                    : 'text-amber-400'
                                }
                              >
                                ({m.type.toUpperCase()} {m.wUm}µm/{m.lUm}µm)
                              </span>
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                mop.region === 'SATURATION'
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                  : mop.region === 'SUBTHRESHOLD'
                                  ? 'bg-violet-500/20 text-violet-200 border border-violet-400/50'
                                  : mop.region === 'LINEAR'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}
                            >
                              {mop.region === 'SATURATION'
                                ? lang === 'en'
                                  ? 'SATURATION'
                                  : 'DOYUM (SAT)'
                                : mop.region === 'SUBTHRESHOLD'
                                ? lang === 'en'
                                  ? 'SUBTHRESHOLD'
                                  : 'EŞİK ALTI (SUBTH)'
                                : mop.region === 'LINEAR'
                                ? lang === 'en'
                                  ? 'LINEAR (TRIODE)'
                                  : 'DOĞRUSAL (TRİYOT)'
                                : lang === 'en'
                                ? 'CUT-OFF'
                                : 'KESİM (OFF)'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1 text-[10px] text-slate-300 pt-0.5">
                            <span>
                              Id: <b className="text-sky-300">{mop.idUa}µA</b>
                            </span>
                            <span>
                              gm: <b className="text-emerald-300">{mop.gmUs}µS</b>
                            </span>
                            <span>
                              Vth: <b className="text-amber-300">{mop.vth}V</b>
                            </span>
                            <span>Vgs: {mop.vgs}V</span>
                            <span>Vds: {mop.vds}V</span>
                            <span>Cgg: {mop.cGateFf}fF</span>
                            {mop.roKOhm !== undefined && (
                              <>
                                <span>
                                  ro: <b className="text-cyan-300">{mop.roKOhm > 9999 ? '∞' : `${mop.roKOhm}kΩ`}</b>
                                </span>
                                <span>
                                  gm·ro: <b className="text-fuchsia-300">{mop.intrinsicGain}</b>
                                </span>
                                <span>
                                  gm/Id: <b className="text-emerald-300">{mop.gmOverId}V⁻¹</b>
                                </span>
                                <span>
                                  Vov: <b className="text-amber-200">{mop.vov}V</b>
                                </span>
                                <span>Vdsat: {mop.vdsat}V</span>
                                <span>
                                  fT: <b className="text-sky-300">{mop.fTGHz}GHz</b>
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Automatic SPICE-Extracted Truth Table */}
                {truthTable.rows.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="font-bold text-sky-400 uppercase text-[10px] flex items-center gap-1.5">
                      <Table className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'en'
                          ? 'SPICE-Verified DC Logic Truth Table'
                          : 'SPICE ile Doğrulanmış Lojik Doğruluk Tablosu'}
                      </span>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950">
                      <table className="w-full text-center font-mono text-[11px]">
                        <thead className="bg-slate-900 text-slate-300 border-b border-slate-800">
                          <tr>
                            {truthTable.inputNets.map((inName) => (
                              <th key={inName} className="py-1.5 px-2 text-amber-300">
                                {inName}
                              </th>
                            ))}
                            {truthTable.outputNets.map((outName) => (
                              <th key={outName} className="py-1.5 px-2 text-sky-300">
                                {outName} (V)
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {truthTable.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-slate-900/50">
                              {truthTable.inputNets.map((inName) => (
                                <td key={inName} className="py-1 px-2 text-slate-200">
                                  {row.inputs[inName]}
                                </td>
                              ))}
                              {truthTable.outputNets.map((outName) => {
                                const outCell = row.outputs[outName];
                                return (
                                  <td key={outName} className="py-1 px-2">
                                    <span
                                      className={`font-bold ${
                                        outCell?.logic === '1'
                                          ? 'text-emerald-400'
                                          : outCell?.logic === '0'
                                          ? 'text-sky-400'
                                          : 'text-amber-400'
                                      }`}
                                    >
                                      {outCell?.logic}
                                    </span>{' '}
                                    <span className="text-slate-500 text-[10px]">
                                      ({outCell?.voltage.toFixed(2)}V)
                                    </span>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ==================== MODE 4: .AC BODE PLOT (PLOT FIRST, UNIFIED SPEC CARD, COLLAPSIBLE BIAS) ==================== */}
            {analysisMode === 'ac' && acBodeResult && (() => {
              const m = acBodeResult.metrics;
              const fmtFreq = (f: number | null) =>
                f === null ? '—' : formatAcFreqHz(f * 1e6);
              const bsimSpec = simEngine === 'ngspice' ? ngAcResult?.specCard ?? null : null;

              return (
                <div className="space-y-2.5">
                  {/* 1. Compact Port + Cursor Strip directly above Bode Plot */}
                  <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-2 space-y-1.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="text-[9.5px] font-semibold text-slate-400 block">
                          {lang === 'en' ? 'AC In (+):' : 'AC Giriş (+):'}
                        </span>
                        <select
                          value={activeAcInput}
                          data-testid="inline-ac-input-select"
                          onChange={(e) => setSelectedAcInput(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-[10.5px] font-mono font-bold text-amber-300"
                        >
                          {selectSignalCandidates.map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[9.5px] font-semibold text-slate-400 block">
                          {lang === 'en' ? 'In (−) / Mode:' : 'Giriş (−) / Mod:'}
                        </span>
                        <select
                          value={activeAcRefInput}
                          data-testid="inline-ac-ref-select"
                          onChange={(e) => setSelectedAcRefInput(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-[10.5px] font-mono font-bold text-cyan-300"
                        >
                          <option value="single">
                            {lang === 'en' ? 'Single-Ended' : 'Tek Uçlu'}
                          </option>
                          {selectSignalCandidates
                            .filter((p) => p.name !== activeAcInput)
                            .map((p) => (
                              <option key={p.name} value={p.name}>
                                Diff: {p.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[9.5px] font-semibold text-slate-400 block">
                          {lang === 'en' ? 'AC Out:' : 'AC Çıkış:'}
                        </span>
                        <select
                          value={activeAcOutput}
                          data-testid="inline-ac-output-select"
                          onChange={(e) => setSelectedAcOutput(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-[10.5px] font-mono font-bold text-fuchsia-300"
                        >
                          {selectSignalCandidates.map((p) => (
                            <option key={p.name} value={p.name}>
                              V({p.name}) [{p.role}]
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[10px] font-bold text-fuchsia-300 font-mono">
                        {acBodeResult.acInput}{isAcDiffMode ? ` − ${activeAcRefInput}` : ''} → {acBodeResult.acOutput} · DC={m.biasVinV}V
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="inline-ac-cursors-btn"
                          onClick={() => setShowAcCursors((v) => !v)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold transition cursor-pointer ${
                            showAcCursors
                              ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          <Crosshair className="w-3 h-3" />
                          <span>C1/C2</span>
                        </button>
                        <label className="flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={showPreLayoutBode}
                            onChange={(e) => setShowPreLayoutBode(e.target.checked)}
                            className="rounded accent-fuchsia-500"
                          />
                          <span>Pre-Layout</span>
                        </label>
                      </div>
                    </div>
                    <FreqSweepBar
                      lang={lang}
                      fStartHz={acFStartHz}
                      fStopHz={acFStopHz}
                      ptsPerDec={acPtsPerDec}
                      accent="text-fuchsia-300"
                      testIdPrefix="ac"
                      onChange={(patch) => {
                        if (patch.fStartHz !== undefined) setAcFStartHz(patch.fStartHz);
                        if (patch.fStopHz !== undefined) setAcFStopHz(patch.fStopHz);
                        if (patch.ptsPerDec !== undefined) setAcPtsPerDec(patch.ptsPerDec);
                      }}
                    />
                  </div>

                  {/* 2. Interactive Dual Bode SVG — Immediately Visible Above the Fold! */}
                  {renderAcBodeChart(false)}

                  {/* 3. Unified Single Spec / Metrics Card (Zero Duplication!) */}
                  {bsimSpec ? (
                    <div
                      data-testid="bsim4-opamp-spec-card"
                      className="p-2.5 rounded-xl bg-slate-950/90 border border-emerald-500/40 space-y-2 font-mono"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
                          <Sparkles className="w-3 h-3" />
                          <span>{lang === 'en' ? 'AC Summary (BSIM4.8)' : 'AC Özeti (BSIM4.8)'}</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] text-emerald-200">
                          SAT {bsimSpec.satCount}/{bsimSpec.totalMos}
                          {bsimSpec.subthCount > 0 ? ` · SUB ${bsimSpec.subthCount}` : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                        <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[9px] text-slate-400">DC Gain Av0</div>
                          <div className="text-xs font-extrabold text-fuchsia-300">
                            {bsimSpec.dcGainDb.toFixed(1)} dB
                          </div>
                        </div>
                        <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[9px] text-slate-400">UGBW (Post)</div>
                          <div className="text-xs font-extrabold text-sky-300">
                            {fmtFreq(bsimSpec.postUgbwMHz)}
                          </div>
                        </div>
                        <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[9px] text-slate-400">Phase Margin</div>
                          <div
                            className={`text-xs font-extrabold ${
                              (bsimSpec.postPhaseMarginDeg ?? 0) >= 55
                                ? 'text-emerald-300'
                                : (bsimSpec.postPhaseMarginDeg ?? 0) >= 35
                                ? 'text-amber-300'
                                : 'text-rose-300'
                            }`}
                          >
                            {bsimSpec.postPhaseMarginDeg !== null
                              ? `${bsimSpec.postPhaseMarginDeg.toFixed(1)}°`
                              : '—'}
                          </div>
                        </div>
                        <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[9px] text-slate-400">-3dB BW</div>
                          <div className="text-[10.5px] font-bold text-cyan-300">
                            {fmtFreq(m.postBw3dBMHz)}
                          </div>
                        </div>
                        <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[9px] text-slate-400">Gain Margin</div>
                          <div className="text-[10.5px] font-bold text-slate-200">
                            {bsimSpec.gainMarginDb !== null ? `${bsimSpec.gainMarginDb.toFixed(1)} dB` : '> 20 dB'}
                          </div>
                        </div>
                        <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[9px] text-slate-400">Idd / Power</div>
                          <div className="text-[10.5px] font-bold text-amber-200">
                            {bsimSpec.iddUa.toFixed(1)}µA · {bsimSpec.powerUw.toFixed(0)}µW
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5 font-mono">
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                        <span className="text-[10px] text-slate-400 block font-sans">
                          {lang === 'en' ? 'DC Gain (Av0)' : 'DC Kazanç (Av0)'}
                        </span>
                        <b className="text-fuchsia-300 text-xs">{m.dcGainDb} dB</b>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                        <span className="text-[10px] text-slate-400 block font-sans">
                          {lang === 'en' ? 'Phase Margin (PM)' : 'Faz Payı (PM)'}
                        </span>
                        <b className="text-emerald-300 text-xs">
                          {m.postPhaseMarginDeg !== null ? `${m.postPhaseMarginDeg}°` : '—'}
                        </b>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                        <span className="text-[10px] text-slate-400 block font-sans">
                          -3dB BW (Post / Pre)
                        </span>
                        <b className="text-sky-300 text-[11px]">
                          {fmtFreq(m.postBw3dBMHz)} / {fmtFreq(m.preBw3dBMHz)}
                        </b>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                        <span className="text-[10px] text-slate-400 block font-sans">
                          UGBW (Post / Pre)
                        </span>
                        <b className="text-amber-300 text-[11px]">
                          {fmtFreq(m.postUgbwMHz)} / {fmtFreq(m.preUgbwMHz)}
                        </b>
                      </div>
                    </div>
                  )}

                  {/* 4. ALWAYS-VISIBLE Universal DC Operating-Point Bias & AC/IDC Sources Workbench */}
                  {renderUniversalAcBiasPanel('ac')}
                </div>
              );
            })()}

            {/* ==================== MODE 5: PVT CORNER SIGN-OFF (TT/FF/SS/SF/FS) ==================== */}
            {analysisMode === 'pvt' && pvtResults && (() => {
              const svgW = 390;
              const svgH = 165;
              const padL = 36;
              const padR = 12;
              const padT = 12;
              const padB = 24;
              const plotW = svgW - padL - padR;
              const plotH = svgH - padT - padB;
              const maxV = Math.max(vddVoltage * (1 + pvtVoltMarginPct / 100), 0.5);
              const xOf = (v: number) => padL + (v / maxV) * plotW;
              const yOf = (v: number) => padT + ((maxV - v) / maxV) * plotH;

              return (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 bg-slate-950/80 border border-slate-800 rounded-lg p-2">
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] font-semibold text-slate-400 block">
                        {lang === 'en' ? 'PVT Input (Sweep):' : 'PVT Giriş (Tarama):'}
                      </span>
                      <select
                        value={activeSweepInput}
                        data-testid="inline-pvt-input-select"
                        onChange={(e) => setSelectedSweepInput(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10.5px] font-mono font-bold text-amber-300"
                      >
                        {selectSignalCandidates.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] font-semibold text-slate-400 block">
                        {lang === 'en' ? 'PVT Output:' : 'PVT Çıkış:'}
                      </span>
                      <select
                        value={activeDcOutput}
                        data-testid="inline-pvt-output-select"
                        onChange={(e) => setSelectedDcOutput(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10.5px] font-mono font-bold text-sky-300"
                      >
                        {selectSignalCandidates.map((p) => (
                          <option key={p.name} value={p.name}>
                            V({p.name}) [{p.role}]
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2 bg-slate-950/80 border border-slate-800 rounded-lg p-2">
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10.5px]">
                        <span className="text-slate-400">{lang === 'en' ? 'Nominal Temp:' : 'Sıcaklık:'}</span>
                        <b className="font-mono text-amber-300">{pvtTempC}°C</b>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={125}
                        step={5}
                        value={pvtTempC}
                        onChange={(e) => setPvtTempC(parseInt(e.target.value, 10))}
                        className="w-full accent-amber-500"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10.5px]">
                        <span className="text-slate-400">{lang === 'en' ? 'VDD Margin:' : 'VDD Marjı:'}</span>
                        <b className="font-mono text-sky-300">±{pvtVoltMarginPct}%</b>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={15}
                        step={5}
                        value={pvtVoltMarginPct}
                        onChange={(e) => setPvtVoltMarginPct(parseInt(e.target.value, 10))}
                        className="w-full accent-sky-500"
                      />
                    </label>
                  </div>

                  {/* Overlaid 5-Corner VTC Curves */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2">
                    <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block">
                      <rect x={padL} y={padT} width={plotW} height={plotH} fill="#070d1a" stroke="#1e293b" />
                      {[0, 0.5, 1].map((f) => {
                        const v = maxV * f;
                        return (
                          <g key={f}>
                            <line x1={padL} x2={padL + plotW} y1={yOf(v)} y2={yOf(v)} stroke="#1e293b" />
                            <text x={padL - 4} y={yOf(v) + 3} textAnchor="end" fontSize="8.5" fill="#94a3b8" fontFamily="monospace">
                              {v.toFixed(1)}V
                            </text>
                          </g>
                        );
                      })}
                      {/* Vout = Vin diagonal */}
                      <line x1={xOf(0)} y1={yOf(0)} x2={xOf(maxV)} y2={yOf(maxV)} stroke="#334155" strokeDasharray="3,3" />
                      {pvtResults.map((c) => {
                        const d = c.vtcPoints
                          .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xOf(pt.vIn).toFixed(1)},${yOf(pt.vOut).toFixed(1)}`)
                          .join(' ');
                        return (
                          <path key={c.corner} d={d} fill="none" stroke={c.color} strokeWidth={c.corner === 'TT' ? 2.4 : 1.7} />
                        );
                      })}
                    </svg>
                    <div className="flex flex-wrap gap-2 justify-center pt-1 text-[10px] font-mono">
                      {pvtResults.map((c) => (
                        <span key={c.corner} className="flex items-center gap-1">
                          <span className="w-2.5 h-1 rounded inline-block" style={{ backgroundColor: c.color }} />
                          <span style={{ color: c.color }}>{c.corner}</span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* 5-Corner Sign-Off Matrix Table */}
                  <div className="overflow-x-auto bg-slate-950 border border-slate-800 rounded-xl">
                    <table className="w-full text-[10.5px] font-mono text-left">
                      <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="px-2 py-1.5">Corner</th>
                          <th className="px-2 py-1.5">VDD/T</th>
                          <th className="px-2 py-1.5">VM</th>
                          <th className="px-2 py-1.5">tpd</th>
                          <th className="px-2 py-1.5">Pavg</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80">
                        {pvtResults.map((c) => (
                          <tr key={c.corner} className="hover:bg-slate-900/60">
                            <td className="px-2 py-1.5 font-bold" style={{ color: c.color }}>
                              {c.corner}
                            </td>
                            <td className="px-2 py-1.5 text-slate-300">
                              {c.vddV}V / {c.tempC}°C
                            </td>
                            <td className="px-2 py-1.5 text-amber-300">{c.vmV}V</td>
                            <td className="px-2 py-1.5 text-sky-300">
                              {c.tpdPs !== null ? `${c.tpdPs}ps` : '—'}
                            </td>
                            <td className="px-2 py-1.5 text-emerald-300">{c.avgPowerUw}µW</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* ==================== MODE 6: .MC MONTE CARLO MISMATCH & COUPLED RC PEX ==================== */}
            {analysisMode === 'mc' && monteCarloResult && (() => {
              const mc = monteCarloResult;
              const maxBin = Math.max(1, ...mc.bins.map((b) => b.count));
              const svgW = 390;
              const svgH = 155;
              const padL = 32;
              const padR = 12;
              const padT = 16;
              const padB = 26;
              const plotW = svgW - padL - padR;
              const plotH = svgH - padT - padB;
              const barW = plotW / mc.bins.length;

              // Smooth Gaussian envelope overlay
              const gaussPts: string[] = [];
              const span = Math.max(1e-3, mc.max - mc.min);
              for (let s = 0; s <= 60; s++) {
                const frac = s / 60;
                const xv = mc.min + frac * span;
                const z = (xv - mc.mean) / Math.max(0.1, mc.sigma);
                const pdf = Math.exp(-0.5 * z * z);
                const gx = padL + frac * plotW;
                const gy = padT + plotH - pdf * plotH * 0.92;
                gaussPts.push(`${s === 0 ? 'M' : 'L'}${gx.toFixed(1)},${gy.toFixed(1)}`);
              }

              return (
                <div className="space-y-3">
                  {/* Header & Sample Size Picker */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-violet-300">
                      {mc.mode === 'diff_offset'
                        ? lang === 'en'
                          ? 'Pelgrom Input Offset V_OS Monte Carlo'
                          : 'Pelgrom Giriş Ofseti V_OS Monte Carlo'
                        : lang === 'en'
                        ? 'Pelgrom Switching Threshold V_M Monte Carlo'
                        : 'Pelgrom Anahtarlama Eşiği V_M Monte Carlo'}
                    </span>
                    <div className="flex items-center gap-1">
                      {[100, 250, 500].map((n) => (
                        <button
                          key={n}
                          onClick={() => setMcRuns(n)}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                            mcRuns === n
                              ? 'bg-violet-600 border-violet-400 text-white'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          N={n}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Explicit .MC Input / Diff Reference / Output Port Bar */}
                  <div className="grid grid-cols-3 gap-1.5 bg-slate-950/80 border border-slate-800 rounded-lg p-2">
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] font-semibold text-slate-400 block">
                        {lang === 'en' ? 'In (+):' : 'Giriş (+):'}
                      </span>
                      <select
                        value={activeSweepInput}
                        data-testid="inline-mc-input-select"
                        onChange={(e) => setSelectedSweepInput(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-[10.5px] font-mono font-bold text-amber-300"
                      >
                        {selectSignalCandidates.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] font-semibold text-slate-400 block">
                        {lang === 'en' ? 'Ref / Mode:' : 'Ref / Mod:'}
                      </span>
                      <select
                        value={activeAcRefInput}
                        data-testid="inline-mc-ref-select"
                        onChange={(e) => setSelectedAcRefInput(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-[10.5px] font-mono font-bold text-violet-300"
                      >
                        <option value="single">
                          {lang === 'en' ? 'Single (VM)' : 'Tek (VM)'}
                        </option>
                        {selectSignalCandidates
                          .filter((p) => p.name !== activeSweepInput)
                          .map((p) => (
                            <option key={p.name} value={p.name}>
                              Diff: {p.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] font-semibold text-slate-400 block">
                        {lang === 'en' ? 'Out:' : 'Çıkış:'}
                      </span>
                      <select
                        value={activeDcOutput}
                        data-testid="inline-mc-output-select"
                        onChange={(e) => setSelectedDcOutput(e.target.value)}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-[10.5px] font-mono font-bold text-sky-300"
                      >
                        {selectSignalCandidates.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Common-Centroid / Spatial Gradient Detection Banner */}
                  <div
                    className={`p-2.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                      mc.isCommonCentroid
                        ? 'bg-emerald-950/45 border-emerald-500/55 text-emerald-200'
                        : 'bg-slate-950/80 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">{mc.pairSummary}</div>
                      <div className="text-[10px] opacity-85 font-mono">
                        A_VT={mc.pelgromAvtMvUm}mV·µm · Centroid Δr={mc.centroidDistUm.toFixed(2)}µm ·
                        Grad σ={mc.gradientSigmaMv.toFixed(2)}mV
                      </div>
                    </div>
                    {mc.isCommonCentroid && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold text-[10px] shrink-0">
                        Common-Centroid ✓
                      </span>
                    )}
                  </div>

                  {/* Monte Carlo Histogram + Gaussian Curve SVG */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2">
                    <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block">
                      <rect x={padL} y={padT} width={plotW} height={plotH} fill="#070d1a" stroke="#1e293b" />
                      {mc.bins.map((b, bi) => {
                        const bh = (b.count / maxBin) * (plotH - 6);
                        const bx = padL + bi * barW + 1.5;
                        const by = padT + plotH - bh;
                        return (
                          <rect
                            key={bi}
                            x={bx}
                            y={by}
                            width={Math.max(2, barW - 3)}
                            height={Math.max(1, bh)}
                            rx={2}
                            fill="#8b5cf6"
                            fillOpacity={0.65}
                            stroke="#a78bfa"
                            strokeWidth={0.8}
                          />
                        );
                      })}
                      <path
                        d={gaussPts.join(' ')}
                        fill="none"
                        stroke="#34d399"
                        strokeWidth={2}
                      />
                      {/* Mean line */}
                      {(() => {
                        const mx = padL + ((mc.mean - mc.min) / span) * plotW;
                        return (
                          <line
                            x1={mx}
                            x2={mx}
                            y1={padT}
                            y2={padT + plotH}
                            stroke="#fbbf24"
                            strokeWidth={1.3}
                            strokeDasharray="3 2"
                          />
                        );
                      })()}
                      <text x={padL} y={svgH - 7} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                        {mc.min.toFixed(1)}mV
                      </text>
                      <text x={padL + plotW / 2} y={svgH - 7} textAnchor="middle" fill="#fbbf24" fontSize="8.5" fontFamily="monospace" fontWeight="bold">
                        μ = {mc.mean.toFixed(1)}mV
                      </text>
                      <text x={padL + plotW} y={svgH - 7} textAnchor="end" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                        {mc.max.toFixed(1)}mV
                      </text>
                      <text x={padL - 4} y={padT + 8} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">
                        {maxBin}
                      </text>
                    </svg>
                  </div>

                  {/* Statistical Yield Cards */}
                  <div className="grid grid-cols-3 gap-1.5 font-mono">
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <div className="text-[9.5px] text-slate-400">Mean (μ)</div>
                      <div className="text-xs font-bold text-amber-300">
                        {mc.mean.toFixed(2)} mV
                      </div>
                    </div>
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <div className="text-[9.5px] text-slate-400">Std Dev (1σ)</div>
                      <div className="text-xs font-bold text-violet-300">
                        ±{mc.sigma.toFixed(2)} mV
                      </div>
                    </div>
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <div className="text-[9.5px] text-slate-400">3σ Spread</div>
                      <div className="text-xs font-bold text-emerald-300">
                        ±{mc.threeSigma.toFixed(2)} mV
                      </div>
                    </div>
                  </div>

                  {/* Coupled Lateral + Inter-Layer Parasitic RC Extraction (PEX) */}
                  {coupledPex && (
                    <div className="bg-slate-800/45 border border-slate-700/80 rounded-xl p-2.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold uppercase tracking-wider text-[10px] text-sky-400">
                          {lang === 'en'
                            ? 'Post-Layout Coupled RC PEX (Cg + Ccc + Rwire)'
                            : 'Post-Layout Kuplajlı RC PEX (Cg + Ccc + Rtel)'}
                        </span>
                        <span className="font-mono text-[10px] text-amber-300">
                          ΣC_cc = {coupledPex.totalCouplingCapFf.toFixed(3)} fF
                        </span>
                      </div>

                      {coupledPex.netMetrics.length > 0 && (
                        <div className="overflow-x-auto max-h-36 overflow-y-auto">
                          <table className="w-full text-[10px] font-mono text-left">
                            <thead className="text-slate-400 border-b border-slate-700">
                              <tr>
                                <th className="py-1 pr-2">Net</th>
                                <th className="py-1 px-1 text-right">Cg(fF)</th>
                                <th className="py-1 px-1 text-right">Ccc(fF)</th>
                                <th className="py-1 px-1 text-right">R(Ω)</th>
                                <th className="py-1 pl-1 text-right">τ_RC</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {coupledPex.netMetrics.slice(0, 8).map((nm) => (
                                <tr
                                  key={nm.netName}
                                  onClick={() => onSelectNet(nm.netName)}
                                  className="hover:bg-slate-800/80 cursor-pointer"
                                >
                                  <td className="py-1 pr-2 font-bold text-sky-300">
                                    {nm.netName}
                                  </td>
                                  <td className="py-1 px-1 text-right text-slate-300">
                                    {nm.groundCapFf.toFixed(2)}
                                  </td>
                                  <td className="py-1 px-1 text-right text-amber-300">
                                    {nm.couplingCapFf.toFixed(3)}
                                  </td>
                                  <td className="py-1 px-1 text-right text-slate-300">
                                    {nm.wireResOhm.toFixed(1)}
                                  </td>
                                  <td className="py-1 pl-1 text-right text-emerald-300">
                                    {nm.rcDelayPs.toFixed(2)}ps
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {coupledPex.pairs.length > 0 && (
                        <div className="pt-1 border-t border-slate-700/70 space-y-1">
                          <div className="text-[9.5px] font-bold uppercase text-slate-400">
                            {lang === 'en'
                              ? 'Top Crosstalk Coupling Pairs (C_cc):'
                              : 'En Yüksek Kuplaj Çiftleri (C_cc):'}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {coupledPex.pairs.slice(0, 6).map((p, idx) => (
                              <span
                                key={idx}
                                className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[9.5px] text-amber-200"
                              >
                                {p.netA}↔{p.netB} ({p.layer}): {p.capFf.toFixed(3)}fF
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ==================== MODE 7: 2-PORT RF S-PARAMETERS & SMITH CHART ==================== */}
            {analysisMode === 'sparam' && rfNetworkResult && (
              <div className="space-y-2.5">
                <SParamView
                  lang={lang}
                  cellName={simCellName}
                  nets={simNets}
                  result={rfNetworkResult}
                  port1={activeAcInput}
                  port2={activeAcOutput}
                  onChangePort1={setSelectedAcInput}
                  onChangePort2={setSelectedAcOutput}
                  z0Ohm={rfZ0Ohm}
                  onChangeZ0Ohm={setRfZ0Ohm}
                  includeLoadCap={rfIncludeLoadCap}
                  onChangeIncludeLoadCap={setRfIncludeLoadCap}
                  showPreLayout={rfShowPreLayout}
                  onChangeShowPreLayout={setRfShowPreLayout}
                  fStartHz={rfFStartHz}
                  fStopHz={rfFStopHz}
                  ptsPerDec={rfPtsPerDec}
                  onChangeFreqSweep={(patch) => {
                    if (patch.fStartHz !== undefined) setRfFStartHz(patch.fStartHz);
                    if (patch.fStopHz !== undefined) setRfFStopHz(patch.fStopHz);
                    if (patch.ptsPerDec !== undefined) setRfPtsPerDec(patch.ptsPerDec);
                  }}
                />
                {renderUniversalAcBiasPanel('rf')}
              </div>
            )}

            {/* ==================== MODE 8: 2-PORT OPEN-CIRCUIT Z-PARAMETERS ==================== */}
            {analysisMode === 'zparam' && rfNetworkResult && (
              <div className="space-y-2.5">
                <ZParamView
                  lang={lang}
                  nets={simNets}
                  result={rfNetworkResult}
                  port1={activeAcInput}
                  port2={activeAcOutput}
                  onChangePort1={setSelectedAcInput}
                  onChangePort2={setSelectedAcOutput}
                  includeLoadCap={rfIncludeLoadCap}
                  onChangeIncludeLoadCap={setRfIncludeLoadCap}
                  showPreLayout={rfShowPreLayout}
                  onChangeShowPreLayout={setRfShowPreLayout}
                  fStartHz={rfFStartHz}
                  fStopHz={rfFStopHz}
                  ptsPerDec={rfPtsPerDec}
                  onChangeFreqSweep={(patch) => {
                    if (patch.fStartHz !== undefined) setRfFStartHz(patch.fStartHz);
                    if (patch.fStopHz !== undefined) setRfFStopHz(patch.fStopHz);
                    if (patch.ptsPerDec !== undefined) setRfPtsPerDec(patch.ptsPerDec);
                  }}
                />
                {renderUniversalAcBiasPanel('zparam')}
              </div>
            )}

            {/* ==================== MODE 9: ADJOINT-MNA SPICE .NOISE ANALYSIS ==================== */}
            {analysisMode === 'noise' && noiseResult && (
              <div className="space-y-2.5">
                <NoiseSimView
                  lang={lang}
                  nets={simNets}
                  result={noiseResult}
                  port1={activeAcInput}
                  port2={activeAcOutput}
                  onChangePort1={setSelectedAcInput}
                  onChangePort2={setSelectedAcOutput}
                  sourceResOhm={noiseSourceResOhm}
                  onChangeSourceResOhm={setNoiseSourceResOhm}
                  tempC={noiseTempC}
                  onChangeTempC={setNoiseTempC}
                  fStartHz={noiseFStartHz}
                  fStopHz={noiseFStopHz}
                  ptsPerDec={noisePtsPerDec}
                  onChangeFreqSweep={(patch) => {
                    if (patch.fStartHz !== undefined) setNoiseFStartHz(patch.fStartHz);
                    if (patch.fStopHz !== undefined) setNoiseFStopHz(patch.fStopHz);
                    if (patch.ptsPerDec !== undefined) setNoisePtsPerDec(patch.ptsPerDec);
                  }}
                  onSelectMosfet={(mid) =>
                    onSelectMosfet(highlightedMosfetId === mid ? null : mid)
                  }
                />
                {renderUniversalAcBiasPanel('noise')}
              </div>
            )}

            {/* Non-blocking BSIM4 loading placeholder when switching into a BSIM4 mode */}
            {simEngine === 'ngspice' &&
              ngRunning &&
              ((analysisMode === 'ac' && !acBodeResult) ||
                (analysisMode === 'pvt' && !pvtResults) ||
                (analysisMode === 'mc' && !monteCarloResult) ||
                ((analysisMode === 'sparam' || analysisMode === 'zparam') && !rfNetworkResult) ||
                (analysisMode === 'noise' && !noiseResult)) && (
                <div className="p-6 rounded-xl bg-slate-950/90 border border-emerald-500/35 text-center space-y-2.5">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-400 mx-auto" />
                  <div className="text-xs font-bold text-emerald-200 font-mono">
                    {lang === 'en'
                      ? `Running BSIM4.8 (${analysisMode.toUpperCase()}) in ngspice-46 (${ngWorkerStatus.pct || 50}%)...`
                      : `ngspice-46 BSIM4.8 (${analysisMode.toUpperCase()}) çözülüyor (%${ngWorkerStatus.pct || 50})...`}
                  </div>
                  <div className="w-48 mx-auto h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${Math.max(20, ngWorkerStatus.pct || 50)}%` }}
                    />
                  </div>
                </div>
              )}
          </>
        )}
      </div>

      {/* ==================== PRO FULL-SCREEN SPICE OSCILLOSCOPE & ANALYZER (PC + MOBILE) ==================== */}
      {isFullModalOpen && (() => {
        const allTranPts = tranResult.points;
        const c1Idx =
          allTranPts.length > 1
            ? Math.min(allTranPts.length - 1, Math.max(0, Math.round(cursor1Frac * (allTranPts.length - 1))))
            : 0;
        const c2Idx =
          allTranPts.length > 1
            ? Math.min(allTranPts.length - 1, Math.max(0, Math.round(cursor2Frac * (allTranPts.length - 1))))
            : 0;
        const c1Pt = allTranPts[c1Idx];
        const c2Pt = allTranPts[c2Idx];
        const dtNs = c1Pt && c2Pt ? Math.abs(c2Pt.timeNs - c1Pt.timeNs) : 0;
        const invFreqMHz = dtNs > 1e-6 ? 1000 / dtNs : null;

        const scopeModes: Array<{ id: SpiceAnalysisMode; label: string; activeCls: string }> = [
          { id: 'tran', label: '.TRAN', activeCls: 'bg-sky-600 text-white' },
          { id: 'dc', label: '.DC', activeCls: 'bg-amber-500 text-slate-950' },
          { id: 'ac', label: '.AC', activeCls: 'bg-fuchsia-600 text-white' },
          { id: 'sparam', label: 'S-Param', activeCls: 'bg-cyan-600 text-white' },
          { id: 'zparam', label: 'Z-Param', activeCls: 'bg-indigo-600 text-white' },
          { id: 'noise', label: '.NOISE', activeCls: 'bg-teal-600 text-white' },
          { id: 'pvt', label: 'PVT', activeCls: 'bg-rose-600 text-white' },
          { id: 'mc', label: '.MC', activeCls: 'bg-violet-600 text-white' },
          { id: 'op', label: '.OP', activeCls: 'bg-emerald-700 text-white' },
          { id: 'gmid', label: 'gm/Id', activeCls: 'bg-teal-600 text-white' },
        ];

        // Reusable Widescreen Bode Renderer inside Pro Scope (with Port Bar + Hover Crosshair + C1/C2 Dual Cursors!)
        const renderScopeAcBode = () => {
          const acToolbar = (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/95 border border-slate-800 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400">
                    {lang === 'en' ? 'In (+):' : 'Giriş (+):'}
                  </span>
                  <select
                    value={activeAcInput}
                    data-testid="scope-ac-input-select"
                    onChange={(e) => setSelectedAcInput(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-amber-300"
                  >
                    {selectSignalCandidates.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400">
                    {lang === 'en' ? 'In (−):' : 'Giriş (−):'}
                  </span>
                  <select
                    value={activeAcRefInput}
                    data-testid="scope-ac-ref-select"
                    onChange={(e) => setSelectedAcRefInput(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-cyan-300"
                  >
                    <option value="single">
                      {lang === 'en' ? 'Single-Ended' : 'Tek Uçlu'}
                    </option>
                    {selectSignalCandidates
                      .filter((p) => p.name !== activeAcInput)
                      .map((p) => (
                        <option key={p.name} value={p.name}>
                          Diff: {p.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400">
                    {lang === 'en' ? 'Out:' : 'Çıkış:'}
                  </span>
                  <select
                    value={activeAcOutput}
                    data-testid="scope-ac-output-select"
                    onChange={(e) => setSelectedAcOutput(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-fuchsia-300"
                  >
                    {selectSignalCandidates.map((p) => (
                      <option key={p.name} value={p.name}>
                        V({p.name}) [{p.role}]
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-[10.5px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPreLayoutBode}
                    onChange={(e) => setShowPreLayoutBode(e.target.checked)}
                    className="rounded accent-fuchsia-500"
                  />
                  <span>Pre-Layout</span>
                </label>
                <button
                  type="button"
                  data-testid="scope-ac-cursors-btn"
                  onClick={() => setShowAcCursors((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-bold transition cursor-pointer ${
                    showAcCursors
                      ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                      : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                  }`}
                >
                  <Crosshair className="w-3 h-3" />
                  <span>C1/C2</span>
                </button>
              </div>
            </div>
          );

          if (simEngine === 'ngspice' && ngRunning && !acBodeResult) {
            return (
              <div className="space-y-3">
                {acToolbar}
                <div className="p-10 rounded-xl bg-slate-950 border border-emerald-500/35 text-center space-y-2">
                  <Loader2 className="w-7 h-7 animate-spin text-emerald-400 mx-auto" />
                  <div className="text-xs font-mono text-emerald-200">
                    {lang === 'en' ? 'Solving BSIM4.8 .AC Bode...' : 'BSIM4.8 .AC Bode çözülüyor...'}
                  </div>
                </div>
              </div>
            );
          }
          if (!acBodeResult || acBodeResult.points.length === 0) return acToolbar;
          const fmtF = (f: number | null) =>
            f === null ? '—' : formatAcFreqHz(f * 1e6);
          const bsimSpec = simEngine === 'ngspice' ? ngAcResult?.specCard ?? null : null;

          return (
            <div className="space-y-3">
              {acToolbar}
              <FreqSweepBar
                lang={lang}
                fStartHz={acFStartHz}
                fStopHz={acFStopHz}
                ptsPerDec={acPtsPerDec}
                accent="text-fuchsia-300"
                testIdPrefix="scope-ac"
                onChange={(patch) => {
                  if (patch.fStartHz !== undefined) setAcFStartHz(patch.fStartHz);
                  if (patch.fStopHz !== undefined) setAcFStopHz(patch.fStopHz);
                  if (patch.ptsPerDec !== undefined) setAcPtsPerDec(patch.ptsPerDec);
                }}
              />
              {bsimSpec && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono">
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-emerald-500/40">
                    <div className="text-[10px] text-slate-400">DC Gain Av0</div>
                    <div className="text-sm font-extrabold text-fuchsia-300">{bsimSpec.dcGainDb.toFixed(2)} dB</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">UGBW (Post)</div>
                    <div className="text-sm font-extrabold text-sky-300">{fmtF(bsimSpec.postUgbwMHz)}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Phase Margin</div>
                    <div className={`text-sm font-extrabold ${(bsimSpec.postPhaseMarginDeg ?? 0) >= 45 ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {bsimSpec.postPhaseMarginDeg !== null ? `${bsimSpec.postPhaseMarginDeg.toFixed(1)}°` : '—'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Gain Margin</div>
                    <div className="text-sm font-extrabold text-slate-200">
                      {bsimSpec.gainMarginDb !== null ? `${bsimSpec.gainMarginDb.toFixed(1)} dB` : '> 20 dB'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Idd / Power</div>
                    <div className="text-xs font-extrabold text-amber-200">{bsimSpec.iddUa.toFixed(1)}µA · {bsimSpec.powerUw.toFixed(1)}µW</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-emerald-500/35">
                    <div className="text-[10px] text-slate-400">Operating Region</div>
                    <div className="text-xs font-extrabold text-emerald-300">
                      SAT {bsimSpec.satCount}/{bsimSpec.totalMos}{bsimSpec.subthCount > 0 ? ` · SUB ${bsimSpec.subthCount}` : ''}
                    </div>
                  </div>
                </div>
              )}

              {renderAcBodeChart(true)}
            </div>
          );
        };

        // Reusable Widescreen PVT Renderer inside Pro Scope
        const renderScopePvt = () => {
          if (simEngine === 'ngspice' && ngRunning && !pvtResults) {
            return (
              <div className="p-10 rounded-xl bg-slate-950 border border-emerald-500/35 text-center space-y-2">
                <Loader2 className="w-7 h-7 animate-spin text-emerald-400 mx-auto" />
                <div className="text-xs font-mono text-emerald-200">
                  {lang === 'en'
                    ? `Running 5-Corner BSIM4 PVT (TT/FF/SS/SF/FS) — ${ngWorkerStatus.pct || 40}%...`
                    : `5-Köşe BSIM4 PVT (TT/FF/SS/SF/FS) çalışıyor — %${ngWorkerStatus.pct || 40}...`}
                </div>
              </div>
            );
          }
          if (!pvtResults) return null;
          const svgW = 1140;
          const svgH = 340;
          const padL = 58;
          const padR = 24;
          const padT = 20;
          const padB = 34;
          const plotW = svgW - padL - padR;
          const plotH = svgH - padT - padB;
          const maxV = Math.max(simVdd * 1.15, ...pvtResults.map((c) => c.vddV));
          const xOf = (v: number) => padL + (v / maxV) * plotW;
          const yOf = (v: number) => padT + plotH - (v / maxV) * plotH;

          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/95 border border-slate-800 text-[11px]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">
                      {lang === 'en' ? 'Sweep Input:' : 'Tarama Girişi:'}
                    </span>
                    <select
                      value={activeSweepInput}
                      data-testid="scope-pvt-input-select"
                      onChange={(e) => setSelectedSweepInput(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-amber-300"
                    >
                      {selectSignalCandidates.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">
                      {lang === 'en' ? 'Output Probe:' : 'Çıkış Probu:'}
                    </span>
                    <select
                      value={activeDcOutput}
                      data-testid="scope-pvt-output-select"
                      onChange={(e) => setSelectedDcOutput(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-300"
                    >
                      {selectSignalCandidates.map((p) => (
                        <option key={p.name} value={p.name}>
                          V({p.name}) [{p.role}]
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <span className="font-mono text-[10.5px] text-rose-300">
                  TT/FF/SS/SF/FS · {pvtTempC}°C · ±{pvtVoltMarginPct}% VDD
                </span>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block">
                  <rect x={padL} y={padT} width={plotW} height={plotH} fill="#070c17" stroke="#1e293b" rx={4} />
                  {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                    const v = maxV * f;
                    return (
                      <g key={f}>
                        <line x1={padL} x2={padL + plotW} y1={yOf(v)} y2={yOf(v)} stroke="#1e293b" strokeDasharray="3 3" />
                        <line x1={xOf(v)} x2={xOf(v)} y1={padT} y2={padT + plotH} stroke="#1e293b" strokeDasharray="3 3" />
                        <text x={padL - 8} y={yOf(v) + 4} textAnchor="end" fontSize="11" fill="#94a3b8" fontFamily="monospace">{v.toFixed(2)}V</text>
                        <text x={xOf(v)} y={svgH - 10} textAnchor="middle" fontSize="11" fill="#94a3b8" fontFamily="monospace">{v.toFixed(2)}V</text>
                      </g>
                    );
                  })}
                  <line x1={xOf(0)} y1={yOf(0)} x2={xOf(maxV)} y2={yOf(maxV)} stroke="#334155" strokeDasharray="4 4" />
                  {pvtResults.map((c) => {
                    const d = c.vtcPoints.map((pt, i) => `${i === 0 ? 'M' : 'L'}${xOf(pt.vIn).toFixed(1)},${yOf(pt.vOut).toFixed(1)}`).join(' ');
                    return <path key={c.corner} d={d} fill="none" stroke={c.color} strokeWidth={c.corner === 'TT' ? 3 : 2.1} />;
                  })}
                </svg>
                <div className="flex flex-wrap gap-4 justify-center pt-2 text-xs font-mono">
                  {pvtResults.map((c) => (
                    <span key={c.corner} className="flex items-center gap-1.5 font-bold" style={{ color: c.color }}>
                      <span className="w-3.5 h-1.5 rounded inline-block" style={{ backgroundColor: c.color }} />
                      {c.label}
                    </span>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto bg-slate-950 border border-slate-800 rounded-xl">
                <table className="w-full text-xs font-mono text-left">
                  <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-3 py-2">Corner</th>
                      <th className="px-3 py-2">VDD / Temp</th>
                      <th className="px-3 py-2">VM</th>
                      <th className="px-3 py-2">NML / NMH</th>
                      <th className="px-3 py-2">Max Gain</th>
                      <th className="px-3 py-2">tpd</th>
                      <th className="px-3 py-2">P_avg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {pvtResults.map((c) => (
                      <tr key={c.corner} className="hover:bg-slate-900/60">
                        <td className="px-3 py-2 font-bold" style={{ color: c.color }}>{c.label}</td>
                        <td className="px-3 py-2 text-slate-300">{c.vddV}V / {c.tempC}°C</td>
                        <td className="px-3 py-2 text-amber-300 font-bold">{c.vmV}V</td>
                        <td className="px-3 py-2 text-slate-300">{c.nmlV}V / {c.nmhV}V</td>
                        <td className="px-3 py-2 text-fuchsia-300">{c.maxGain} V/V</td>
                        <td className="px-3 py-2 text-sky-300 font-bold">{c.tpdPs !== null ? `${c.tpdPs} ps` : '—'}</td>
                        <td className="px-3 py-2 text-emerald-300">{c.avgPowerUw} µW</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        };

        // Reusable Widescreen Monte Carlo Renderer inside Pro Scope
        const renderScopeMc = () => {
          if (simEngine === 'ngspice' && ngRunning && !monteCarloResult) {
            return (
              <div className="p-10 rounded-xl bg-slate-950 border border-emerald-500/35 text-center space-y-2">
                <Loader2 className="w-7 h-7 animate-spin text-emerald-400 mx-auto" />
                <div className="text-xs font-mono text-emerald-200">
                  {lang === 'en' ? `Running ${mcRuns} BSIM4 Pelgrom Monte Carlo trials...` : `${mcRuns} BSIM4 Pelgrom Monte Carlo koşusu çalışıyor...`}
                </div>
              </div>
            );
          }
          if (!monteCarloResult) return null;
          const mc = monteCarloResult;
          const maxBin = Math.max(1, ...mc.bins.map((b) => b.count));
          const svgW = 1140;
          const svgH = 340;
          const padL = 56;
          const padR = 24;
          const padT = 24;
          const padB = 38;
          const plotW = svgW - padL - padR;
          const plotH = svgH - padT - padB;
          const barW = plotW / mc.bins.length;
          const span = Math.max(1e-3, mc.max - mc.min);
          const gaussPts: string[] = [];
          for (let s = 0; s <= 90; s++) {
            const frac = s / 90;
            const xv = mc.min + frac * span;
            const z = (xv - mc.mean) / Math.max(0.1, mc.sigma);
            const gx = padL + frac * plotW;
            const gy = padT + plotH - Math.exp(-0.5 * z * z) * plotH * 0.92;
            gaussPts.push(`${s === 0 ? 'M' : 'L'}${gx.toFixed(1)},${gy.toFixed(1)}`);
          }
          const mx = padL + ((mc.mean - mc.min) / span) * plotW;

          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/95 border border-slate-800 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">
                      {lang === 'en' ? 'In (+):' : 'Giriş (+):'}
                    </span>
                    <select
                      value={activeSweepInput}
                      data-testid="scope-mc-input-select"
                      onChange={(e) => setSelectedSweepInput(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-amber-300"
                    >
                      {selectSignalCandidates.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">
                      {lang === 'en' ? 'Ref / Mode:' : 'Ref / Mod:'}
                    </span>
                    <select
                      value={activeAcRefInput}
                      data-testid="scope-mc-ref-select"
                      onChange={(e) => setSelectedAcRefInput(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-violet-300"
                    >
                      <option value="single">
                        {lang === 'en' ? 'Single (VM)' : 'Tek (VM)'}
                      </option>
                      {selectSignalCandidates
                        .filter((p) => p.name !== activeSweepInput)
                        .map((p) => (
                          <option key={p.name} value={p.name}>
                            Diff: {p.name} (V_OS)
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">
                      {lang === 'en' ? 'Out:' : 'Çıkış:'}
                    </span>
                    <select
                      value={activeDcOutput}
                      data-testid="scope-mc-output-select"
                      onChange={(e) => setSelectedDcOutput(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-300"
                    >
                      {selectSignalCandidates.map((p) => (
                        <option key={p.name} value={p.name}>
                          V({p.name}) [{p.role}]
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex items-center gap-1">
                  {[100, 250, 500].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMcRuns(n)}
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold cursor-pointer ${
                        mcRuns === n ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      N={n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-400">Mean (μ)</div>
                  <div className="text-base font-extrabold text-amber-300">{mc.mean.toFixed(2)} mV</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-400">Std Dev (1σ)</div>
                  <div className="text-base font-extrabold text-violet-300">±{mc.sigma.toFixed(2)} mV</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-400">3σ Yield Spread</div>
                  <div className="text-base font-extrabold text-emerald-300">±{mc.threeSigma.toFixed(2)} mV</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-400">Trials / Pelgrom A_VT</div>
                  <div className="text-sm font-extrabold text-sky-300">N={mc.numRuns} · {mc.pelgromAvtMvUm} mV·µm</div>
                </div>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block">
                  <rect x={padL} y={padT} width={plotW} height={plotH} fill="#070c17" stroke="#1e293b" rx={4} />
                  {mc.bins.map((b, bi) => {
                    const bh = (b.count / maxBin) * (plotH - 10);
                    return (
                      <rect
                        key={bi}
                        x={padL + bi * barW + 3}
                        y={padT + plotH - bh}
                        width={Math.max(4, barW - 6)}
                        height={Math.max(2, bh)}
                        rx={3}
                        fill="#8b5cf6"
                        fillOpacity={0.65}
                        stroke="#a78bfa"
                        strokeWidth={1.2}
                      />
                    );
                  })}
                  <path d={gaussPts.join(' ')} fill="none" stroke="#34d399" strokeWidth={2.6} />
                  <line x1={mx} x2={mx} y1={padT} y2={padT + plotH} stroke="#fbbf24" strokeWidth={2} strokeDasharray="5 3" />
                  <text x={padL} y={svgH - 12} fill="#94a3b8" fontSize="11.5" fontFamily="monospace">{mc.min.toFixed(1)} mV</text>
                  <text x={padL + plotW / 2} y={svgH - 12} textAnchor="middle" fill="#fbbf24" fontSize="12" fontWeight="bold" fontFamily="monospace">
                    μ = {mc.mean.toFixed(2)} mV · 1σ = ±{mc.sigma.toFixed(2)} mV ({mc.pairSummary})
                  </text>
                  <text x={padL + plotW} y={svgH - 12} textAnchor="end" fill="#94a3b8" fontSize="11.5" fontFamily="monospace">{mc.max.toFixed(1)} mV</text>
                </svg>
              </div>
            </div>
          );
        };

        // Reusable Widescreen DC Operating Point View inside Pro Scope
        const renderScopeOp = () => (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 font-mono">
              {(showAllOpNodes ? simNets : simNets.slice(0, 60)).map((n) => {
                const v = opResult.nodeVoltages[n.name] ?? 0;
                return (
                  <div key={n.id} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400 truncate">{n.name}</div>
                    <div className={`text-sm font-extrabold ${v >= simVdd * 0.7 ? 'text-emerald-400' : v <= simVdd * 0.3 ? 'text-sky-400' : 'text-amber-300'}`}>
                      {v.toFixed(4)} V
                    </div>
                  </div>
                );
              })}
            </div>
            {simNets.length > 60 && (
              <button
                type="button"
                onClick={() => setShowAllOpNodes((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-sky-300 cursor-pointer"
              >
                {showAllOpNodes
                  ? lang === 'en'
                    ? 'Show first 60 nodes'
                    : 'İlk 60 düğümü göster'
                  : lang === 'en'
                  ? `Show all ${simNets.length} nodes…`
                  : `Tüm ${simNets.length} düğümü göster…`}
              </button>
            )}
            <div className="overflow-x-auto bg-slate-950 border border-slate-800 rounded-xl">
              <table className="w-full text-xs font-mono text-left">
                <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-3 py-2">MOSFET</th>
                    <th className="px-3 py-2">Region</th>
                    <th className="px-3 py-2">Id (µA)</th>
                    <th className="px-3 py-2">Vgs / Vds</th>
                    <th className="px-3 py-2">Vth / Vov</th>
                    <th className="px-3 py-2">gm (µS)</th>
                    <th className="px-3 py-2">ro (kΩ)</th>
                    <th className="px-3 py-2">gm·ro</th>
                    <th className="px-3 py-2">gm/Id</th>
                    <th className="px-3 py-2">fT (GHz)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {(showAllOpMos ? simMosfets : simMosfets.slice(0, 60)).map((m) => {
                    const mop = opResult.mosfetOps[m.id];
                    if (!mop) return null;
                    return (
                      <tr key={m.id} className="hover:bg-slate-900/60">
                        <td className="px-3 py-2 font-bold text-white">
                          {m.id} <span className={m.type === 'nmos' ? 'text-emerald-400' : 'text-amber-400'}>({m.type.toUpperCase()} {m.wUm}/{m.lUm}µ)</span>
                        </td>
                        <td className="px-3 py-2">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            mop.region === 'SATURATION' ? 'bg-amber-500/20 text-amber-300' :
                            mop.region === 'SUBTHRESHOLD' ? 'bg-violet-500/20 text-violet-200' :
                            mop.region === 'LINEAR' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                          }`}>{mop.region}</span>
                        </td>
                        <td className="px-3 py-2 text-sky-300 font-bold">{mop.idUa}</td>
                        <td className="px-3 py-2 text-slate-300">{mop.vgs} / {mop.vds}V</td>
                        <td className="px-3 py-2 text-amber-200">{mop.vth}V / {mop.vov ?? '—'}V</td>
                        <td className="px-3 py-2 text-emerald-300">{mop.gmUs}</td>
                        <td className="px-3 py-2 text-cyan-300">{mop.roKOhm !== undefined ? (mop.roKOhm > 9999 ? '∞' : mop.roKOhm) : '—'}</td>
                        <td className="px-3 py-2 text-fuchsia-300 font-bold">{mop.intrinsicGain ?? '—'}</td>
                        <td className="px-3 py-2 text-emerald-300">{mop.gmOverId ?? '—'}</td>
                        <td className="px-3 py-2 text-sky-300">{mop.fTGHz ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );

        // Shared Inspector Sections (used in Desktop collapsible sidebar AND Mobile 3-tab drawer!)
        const renderMeasuresSection = () => (
          <div className="space-y-3">
            {showAcCursors && analysisMode === 'ac' && acBodeResult && acBodeResult.points.length > 1 && (() => {
              const ap = acBodeResult.points;
              const a1 = ap[Math.min(ap.length - 1, Math.max(0, Math.round(acCursor1Frac * (ap.length - 1))))];
              const a2 = ap[Math.min(ap.length - 1, Math.max(0, Math.round(acCursor2Frac * (ap.length - 1))))];
              const dec = a1.freqHz > 0 && a2.freqHz > 0 ? Math.log10(a2.freqHz / a1.freqHz) : 0;
              const dDb = a2.postMagDb - a1.postMagDb;
              const dDeg = a2.postPhaseDeg - a1.postPhaseDeg;
              const slope = Math.abs(dec) > 0.02 ? dDb / dec : null;
              return (
                <div className="space-y-1.5 bg-slate-950 p-2.5 rounded-xl border border-cyan-500/35 font-mono text-[11px]">
                  <div className="font-bold text-cyan-300 uppercase text-[10px] flex items-center justify-between">
                    <span>{lang === 'en' ? 'AC Bode Cursors (C1 ↔ C2)' : 'AC Bode İmleçleri (C1 ↔ C2)'}</span>
                    {slope !== null && <span className="text-fuchsia-300">{slope.toFixed(1)} dB/dec</span>}
                  </div>
                  <div className="flex justify-between text-[10.5px]">
                    <span className="text-cyan-300">C1: {formatAcFreqHz(a1.freqHz)}</span>
                    <span className="text-slate-200">{a1.postMagDb.toFixed(2)} dB · {a1.postPhaseDeg.toFixed(1)}°</span>
                  </div>
                  <div className="flex justify-between text-[10.5px]">
                    <span className="text-amber-300">C2: {formatAcFreqHz(a2.freqHz)}</span>
                    <span className="text-slate-200">{a2.postMagDb.toFixed(2)} dB · {a2.postPhaseDeg.toFixed(1)}°</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-800 text-[10.5px]">
                    <span className="text-slate-400">Δ|H| / Δ∠:</span>
                    <b className="text-emerald-300">
                      {dDb >= 0 ? '+' : ''}{dDb.toFixed(2)} dB / {dDeg >= 0 ? '+' : ''}{dDeg.toFixed(1)}°
                    </b>
                  </div>
                </div>
              );
            })()}
            {showTranCursors && analysisMode === 'tran' && c1Pt && c2Pt && (
              <div className="space-y-1.5 bg-slate-950 p-2.5 rounded-xl border border-cyan-500/35 font-mono text-[11px]">
                <div className="font-bold text-cyan-300 uppercase text-[10px] flex items-center justify-between">
                  <span>{lang === 'en' ? 'Dual Cursor Deltas (C1 ↔ C2)' : 'Çift İmleç Farkları (C1 ↔ C2)'}</span>
                  <span className="text-amber-300">Δt = {dtNs < 1 ? `${(dtNs * 1000).toFixed(1)} ps` : `${dtNs.toFixed(3)} ns`}</span>
                </div>
                <div className="text-[10px] text-slate-400 flex justify-between">
                  <span>C1: {c1Pt.timeNs.toFixed(3)}ns · C2: {c2Pt.timeNs.toFixed(3)}ns</span>
                  <span className="text-sky-300">{invFreqMHz ? `1/Δt = ${invFreqMHz >= 1000 ? `${(invFreqMHz / 1000).toFixed(2)} GHz` : `${invFreqMHz.toFixed(1)} MHz`}` : '—'}</span>
                </div>
                <div className="divide-y divide-slate-800/80 pt-1">
                  {visibleSignals.map((sig) => {
                    const v1 = c1Pt.nodeVoltages[sig.name] ?? 0;
                    const v2 = c2Pt.nodeVoltages[sig.name] ?? 0;
                    const dv = v2 - v1;
                    return (
                      <div key={sig.name} className="flex items-center justify-between py-0.5 text-[10.5px]">
                        <span className="font-bold truncate" style={{ color: sig.color }}>{sig.name}</span>
                        <span className="text-slate-300">
                          {v1.toFixed(3)} → {v2.toFixed(3)}V{' '}
                          <b className={dv >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                            ({dv >= 0 ? '+' : ''}{(dv * 1000).toFixed(1)}mV)
                          </b>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2 bg-slate-950/90 p-3 rounded-xl border border-slate-800">
              <div className="font-bold text-sky-400 uppercase text-[10px] flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Bench Measurements' : 'Ölçüm Sonuçları'}</span>
                </span>
                {activeNgArtifact && (
                  <span className="text-[9.5px] font-mono text-emerald-300">{activeNgArtifact.ms}ms</span>
                )}
              </div>
              <div className="space-y-1 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">tpHL / tpLH:</span>
                  <b className="text-sky-300">
                    {tranResult.metrics.tpHLPs !== null ? `${tranResult.metrics.tpHLPs}` : '—'} / {tranResult.metrics.tpLHPs !== null ? `${tranResult.metrics.tpLHPs}` : '—'} ps
                  </b>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">tpd (Avg):</span>
                  <b className="text-emerald-300">{tranResult.metrics.tpdPs !== null ? `${tranResult.metrics.tpdPs} ps` : '—'}</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">tr / tf (10-90%):</span>
                  <b className="text-emerald-300">{tranResult.metrics.trPs ?? '—'} / {tranResult.metrics.tfPs ?? '—'} ps</b>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-800">
                  <span className="text-slate-400">VM (Vout=Vin):</span>
                  <b className="text-amber-300">{dcSweepResult.metrics.vm} V</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">NML / NMH:</span>
                  <b className="text-amber-300">{dcSweepResult.metrics.nml}V / {dcSweepResult.metrics.nmh}V</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">P_avg / E_cycle:</span>
                  <b className="text-rose-300">{tranResult.metrics.avgPowerUw}µW / {tranResult.metrics.energyPerCycleFj}fJ</b>
                </div>
                {acBodeResult && (
                  <div className="flex justify-between pt-1 border-t border-slate-800">
                    <span className="text-slate-400">AC Av0 / PM:</span>
                    <b className="text-fuchsia-300">
                      {acBodeResult.metrics.dcGainDb} dB / {acBodeResult.metrics.postPhaseMarginDeg ?? '—'}°
                    </b>
                  </div>
                )}
              </div>
            </div>
          </div>
        );

        const renderControlsSection = () => (
          <div
            data-testid="scope-controls-section"
            className="space-y-3 bg-slate-950/90 p-3 rounded-xl border border-slate-800"
          >
            <div className="font-bold text-amber-400 uppercase text-[10px]">
              {lang === 'en' ? 'Stimulus, Timing & Bench Setup' : 'Kaynak, Zamanlama ve Yük'}
            </div>

            {/* 1-Click Waveform Mode Selector right inside Pro Scope */}
            {(analogPreset.kind === 'ota_5t' || analogPreset.kind === 'miller_opamp') &&
            analogPreset.invFeedbackInput ? (
              <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => handleToggleUnityGainFeedback(false)}
                  className={`flex-1 py-1 px-2 rounded text-[10px] font-bold transition cursor-pointer ${
                    !unityGainFeedback
                      ? 'bg-fuchsia-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? 'Open-Loop' : 'Açık Çevrim'}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleUnityGainFeedback(true)}
                  className={`flex-1 py-1 px-2 rounded text-[10px] font-bold transition cursor-pointer ${
                    unityGainFeedback
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? 'Unity-Gain' : 'Birim Kazanç'}
                </button>
              </div>
            ) : !hasAnySineStim ? (
              <div className="grid grid-cols-3 gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800 text-[10px] font-bold">
                <button
                  type="button"
                  data-testid="scope-preset-pulse"
                  onClick={() => applyDigitalStimPreset('clock')}
                  className={`py-1 rounded transition cursor-pointer ${
                    activeDigitalPresetKind === 'clock'
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? 'Pulse' : 'Darbe'}
                </button>
                <button
                  type="button"
                  data-testid="scope-preset-step"
                  onClick={() => applyDigitalStimPreset('unit_step')}
                  className={`py-1 rounded transition cursor-pointer ${
                    activeDigitalPresetKind === 'unit_step'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? 'Step u(t)' : 'Basamak u(t)'}
                </button>
                <button
                  type="button"
                  data-testid="scope-preset-fall"
                  onClick={() => applyDigitalStimPreset('fall_step')}
                  className={`py-1 rounded transition cursor-pointer ${
                    activeDigitalPresetKind === 'fall_step'
                      ? 'bg-amber-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? 'Fall Step' : 'Düşen'}
                </button>
              </div>
            ) : null}

            {/* Full Pro Timing Window (T_stop, T_start), Edge Time & Free Step Size Δt right inside Pro Scope! */}
            <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
              <label className="space-y-0.5">
                <span className="text-slate-400 block font-sans text-[9.5px]">T_stop (ns)</span>
                <input
                  type="number"
                  data-testid="scope-tstop-input"
                  step={hasAnySineStim ? 10 : 0.5}
                  min={0.1}
                  max={100000}
                  value={durationNs}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isFinite(v) || v <= 0) return;
                    const clamped = Math.max(0.1, Math.min(100000, v));
                    setDigitalStopNs(clamped);
                    setAnalogDurationNs(clamped);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-sky-300 font-bold"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-slate-400 block font-sans text-[9.5px]">T_start (ns)</span>
                <input
                  type="number"
                  data-testid="scope-tstart-input"
                  step={0.1}
                  min={0}
                  max={Math.max(0, Number((durationNs * 0.9).toFixed(2)))}
                  value={tranStartNs}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0) setTranStartNs(v);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-cyan-300 font-bold"
                />
              </label>
              <div className="space-y-0.5">
                <div className="flex items-center justify-between font-sans text-[9.5px] gap-1">
                  <span className="text-slate-400 truncate">
                    Step Δt (ps)
                    {stepPsChoice !== 'auto' && effectiveStepPs > stepPsChoice + 0.05 && (
                      <span
                        className="ml-1 font-mono text-[8.5px] text-amber-300"
                        title={
                          lang === 'en'
                            ? `Capped at 2500 points (effective Δt = ${effectiveStepPs} ps)`
                            : `2500 nokta sınırı (etkin Δt = ${effectiveStepPs} ps)`
                        }
                      >
                        →{effectiveStepPs}p
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStepPsChoice(stepPsChoice === 'auto' ? 2 : 'auto')}
                    className={`px-1 rounded font-mono text-[8.5px] font-bold border cursor-pointer ${
                      stepPsChoice === 'auto'
                        ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    Auto
                  </button>
                </div>
                <input
                  type="number"
                  data-testid="scope-step-input"
                  step={1}
                  min={0.2}
                  max={50000}
                  value={stepPsChoice === 'auto' ? effectiveStepPs : stepPsChoice}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0.2) setStepPsChoice(v);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-emerald-300 font-bold"
                />
              </div>
              <label className="space-y-0.5">
                <span className="text-slate-400 block font-sans text-[9.5px]">Edge tr/tf (ps)</span>
                <input
                  type="number"
                  data-testid="scope-edge-input"
                  step={5}
                  min={0.5}
                  max={100000}
                  value={riseTimePs}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0.5) setRiseTimePs(v);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 font-bold"
                />
              </label>
            </div>

            {hasAnyClockedStim && (
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span>{lang === 'en' ? 'Default Period:' : 'Varsayılan Periyot:'}</span>
                  <div className="flex items-center gap-1 font-mono">
                    <input
                      type="number"
                      data-testid="scope-period-input"
                      min={0.05}
                      max={10000}
                      step={0.1}
                      value={basePeriodNs}
                      onChange={(e) => {
                        const nextP = parseFloat(e.target.value);
                        if (!Number.isFinite(nextP) || nextP < 0.05) return;
                        setBasePeriodNs(nextP);
                        if (digitalStopNs !== null && nextP * 1.25 > digitalStopNs) {
                          setDigitalStopNs(null);
                        }
                      }}
                      className="w-16 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-right text-[10px] font-bold text-sky-300"
                    />
                    <span className="text-sky-300 text-[10px]">ns</span>
                  </div>
                </div>
                <input
                  type="range"
                  data-testid="scope-period-slider"
                  min={0.5}
                  max={20.0}
                  step={0.5}
                  value={Math.min(20, Math.max(0.5, basePeriodNs))}
                  onChange={(e) => {
                    const nextP = parseFloat(e.target.value);
                    setBasePeriodNs(nextP);
                    if (digitalStopNs !== null && nextP * 1.25 > digitalStopNs) {
                      setDigitalStopNs(null);
                    }
                  }}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span>C_load:</span>
                <div className="flex items-center gap-1 font-mono">
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    step={5}
                    value={loadCapFf}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v) && v >= 0) setLoadCapFf(v);
                    }}
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-right text-[10px] font-bold text-amber-300"
                  />
                  <span className="text-amber-300 text-[10px]">fF</span>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={Math.min(200, loadCapFf)}
                onChange={(e) => setLoadCapFf(parseInt(e.target.value, 10))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Driven Pin Sources right inside Pro Scope (full Pro PULSE/SIN/STEP/PWL/DC/IDC editor!) */}
            {selectSignalCandidates.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-sky-300">
                    {lang === 'en'
                      ? `Driven Sources (${activeDrivenNets.length})`
                      : `Giriş Kaynakları (${activeDrivenNets.length})`}
                  </span>
                  {addableDriveCandidates.length > 0 && (
                    <select
                      value=""
                      data-testid="scope-add-drive-pin"
                      onChange={(e) => {
                        if (e.target.value) addCustomDrivenNet(e.target.value);
                      }}
                      className="bg-slate-900 border border-emerald-500/45 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold text-emerald-300 cursor-pointer"
                    >
                      <option value="">{lang === 'en' ? '+ Drive Pin…' : '+ Pin Sür…'}</option>
                      {addableDriveCandidates.map((p) => (
                        <option key={p.name} value={p.name}>
                          + {p.name} [{p.role}]
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                  {activeDrivenNets.length === 0 && (
                    <div className="text-[10px] text-slate-400 italic px-2 py-1 rounded bg-slate-900/60 border border-dashed border-slate-800">
                      {lang === 'en' ? 'No active sources (Hi-Z)' : 'Aktif kaynak yok (Hi-Z)'}
                    </div>
                  )}
                  {(showAllDrivenPins ? activeDrivenNets : activeDrivenNets.slice(0, 24)).map((inName, pIdx) => {
                    const isFbLocked =
                      unityGainFeedback && analogPreset.invFeedbackInput === inName;
                    const cfg: PinStimulusConfig = pinStimuli[inName] ?? { kind: 'clock' };
                    return (
                      <PinStimulusEditor
                        key={inName}
                        lang={lang}
                        pinName={inName}
                        pinIndex={pIdx}
                        cfg={cfg}
                        vddVoltage={simVdd}
                        durationNs={durationNs}
                        basePeriodNs={basePeriodNs}
                        riseTimePs={riseTimePs}
                        isFbLocked={isFbLocked}
                        fbOutName={analogPreset.primaryOut}
                        compact
                        testIdPrefix="scope"
                        onChange={(patch) => updatePinStimulus(inName, patch)}
                        onRemove={() => removeCustomDrivenNet(inName)}
                        onAutoScaleY={() => setAutoScaleY(true)}
                      />
                    );
                  })}
                  {activeDrivenNets.length > 24 && (
                    <button
                      type="button"
                      onClick={() => setShowAllDrivenPins((v) => !v)}
                      className="w-full py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-semibold text-sky-300 cursor-pointer"
                    >
                      {showAllDrivenPins
                        ? lang === 'en'
                          ? 'Show fewer pins'
                          : 'Daha az pin göster'
                        : lang === 'en'
                        ? `Show all ${activeDrivenNets.length} driven pins…`
                        : `Tüm ${activeDrivenNets.length} sürülen pini göster…`}
                    </button>
                  )}
                </div>
              </div>
            )}

            {(analysisMode === 'ac' ||
              analysisMode === 'op' ||
              analysisMode === 'dc' ||
              analysisMode === 'sparam' ||
              analysisMode === 'zparam' ||
              analysisMode === 'noise') && (
              <div className="pt-1 border-t border-slate-800">
                {renderUniversalAcBiasPanel('scope-ac', true)}
              </div>
            )}

            {analysisMode === 'mc' && (
              <div className="flex items-center justify-between pt-1 border-t border-slate-800 text-[11px]">
                <span>{lang === 'en' ? 'MC Samples:' : 'MC Örnek:'}</span>
                <div className="flex gap-1">
                  {[100, 250, 500].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMcRuns(n)}
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold cursor-pointer ${mcRuns === n ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-400'}`}
                    >
                      N={n}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {analysisMode === 'pvt' && (
              <div className="space-y-1.5 pt-1 border-t border-slate-800 text-[11px]">
                <div className="flex items-center justify-between">
                  <span>Temp: <b className="font-mono text-rose-300">{pvtTempC}°C</b></span>
                  <span>±VDD: <b className="font-mono text-amber-300">±{pvtVoltMarginPct}%</b></span>
                </div>
                <input type="range" min={-40} max={125} step={5} value={pvtTempC} onChange={(e) => setPvtTempC(Number(e.target.value))} className="w-full accent-rose-400 cursor-pointer" />
              </div>
            )}
          </div>
        );

        const renderProbesSection = () => {
          const visSet = new Set(visibleSignals.map((s) => s.name));
          const q = probeSearch.trim().toLowerCase();
          const filtered = q
            ? allProbeCandidates.filter((c) => c.name.toLowerCase().includes(q))
            : allProbeCandidates;
          const visibleChips = filtered.slice(0, 120);
          return (
            <div className="space-y-2 bg-slate-950/90 p-3 rounded-xl border border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-emerald-400 uppercase text-[10px]">
                  {lang === 'en'
                    ? `Signal Channels & Probes (${allProbeCandidates.length})`
                    : `Sinyal Kanalları ve Problar (${allProbeCandidates.length})`}
                </div>
              </div>
              {allProbeCandidates.length > 40 && (
                <div className="relative">
                  <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={probeSearch}
                    onChange={(e) => setProbeSearch(e.target.value)}
                    placeholder={
                      lang === 'en'
                        ? `Filter ${allProbeCandidates.length} nodes…`
                        : `${allProbeCandidates.length} düğüm içinde ara…`
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded-md pl-6 pr-2 py-1 text-[10.5px] font-mono text-white focus:outline-none focus:border-emerald-400"
                  />
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {visibleChips.map((cand) => {
                  const active = visSet.has(cand.name);
                  return (
                    <button
                      key={cand.name}
                      type="button"
                      onClick={() => toggleProbeNet(cand.name)}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10.5px] font-mono font-bold transition cursor-pointer ${
                        active
                          ? 'bg-slate-800 border-slate-500 text-white shadow'
                          : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: active ? cand.color : '#475569' }} />
                      <span>{cand.name}</span>
                    </button>
                  );
                })}
              </div>
              {filtered.length > 120 && (
                <div className="text-[10px] text-slate-400 italic">
                  {lang === 'en'
                    ? `Showing 120 of ${filtered.length} matching nodes — type above to filter.`
                    : `${filtered.length} düğümden ilk 120 tanesi gösteriliyor — filtrelemek için yukarıya yazın.`}
                </div>
              )}
            </div>
          );
        };

        const isScopeBusy =
          isSimulatingTran ||
          (simEngine === 'ngspice' && (ngRunning || ngWorkerStatus.state === 'loading'));
        const scopeBusyPct =
          ngWorkerStatus.state === 'loading'
            ? ngWorkerStatus.pct
            : simEngine === 'ngspice'
            ? ngWorkerStatus.pct || 55
            : tranProgress?.pct ?? 45;

        const scopeModalNode = (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="SPICE Oscilloscope & Analyzer"
            data-testid="pro-spice-scope-modal"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-2 lg:p-3"
          >
            <div className="bg-slate-900 border-0 sm:border border-slate-700/90 rounded-none sm:rounded-2xl w-screen sm:w-[98vw] max-w-[1880px] h-[100dvh] sm:h-[95dvh] flex flex-col shadow-2xl overflow-hidden vlsi-safe-bottom">
              {/* Pro Benchtop Header Bar (Row 1: Identity + Engine + Corner/Temp + Actions) */}
              <div className="px-2.5 sm:px-4 py-2 vlsi-chrome-header border-b border-slate-800 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {/* Left: Title + VDD + Active Engine Switcher */}
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shadow-sm shrink-0">
                      <Activity className="w-4 h-4 text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h2 className="text-xs sm:text-sm font-bold tracking-tight text-white truncate max-w-[150px] sm:max-w-[260px]">
                          {simCellName}
                        </h2>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-700 font-mono tabular-nums whitespace-nowrap">
                          {simVdd}V
                        </span>
                        {activeNgArtifact?.deckLabel?.startsWith('User PDK:') && (
                          <span className="hidden md:inline text-[10px] px-1.5 py-0.5 rounded bg-sky-950 text-sky-200 border border-sky-500/40 font-mono truncate max-w-[210px]">
                            {activeNgArtifact.deckLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Inline Pro Engine Switcher right inside Scope Header (BSIM4 Primary + Quick Preview) */}
                    <div className="hidden md:flex items-center gap-0.5 p-0.5 rounded-lg vlsi-tool-group ml-1">
                      <button
                        type="button"
                        data-testid="scope-engine-ngspice"
                        onClick={() => handleSelectEngine('ngspice')}
                        className={`flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-semibold transition cursor-pointer ${
                          simEngine === 'ngspice'
                            ? 'bg-emerald-700 text-white shadow-sm'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {simEngine === 'ngspice' && (ngRunning || ngWorkerStatus.state === 'loading') ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className={`w-3 h-3 ${simEngine === 'ngspice' ? 'text-white' : 'text-emerald-400'}`} />
                        )}
                        <span>BSIM4.8 · ngspice-46</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectEngine('fast')}
                        className={`flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-semibold transition cursor-pointer ${
                          simEngine === 'fast' ? 'bg-sky-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Zap className={`w-3 h-3 ${simEngine === 'fast' ? 'text-white' : 'text-sky-400'}`} />
                        <span>{lang === 'en' ? 'Quick Preview' : 'Hızlı'}</span>
                      </button>
                    </div>

                    {simEngine === 'ngspice' && (
                      <div className="hidden xl:flex items-center gap-1">
                        <select
                          value={ngCorner}
                          onChange={(e) => setNgCorner(e.target.value as Bsim4Corner)}
                          className="bg-slate-900 border border-emerald-500/35 rounded px-1.5 py-1 text-[10.5px] font-mono font-bold text-emerald-200"
                        >
                          {(['TT', 'FF', 'SS', 'SF', 'FS'] as Bsim4Corner[]).map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                        <select
                          value={ngTempC}
                          onChange={(e) => setNgTempC(Number(e.target.value))}
                          className="bg-slate-900 border border-emerald-500/35 rounded px-1.5 py-1 text-[10.5px] font-mono font-bold text-sky-200"
                        >
                          {[-40, 0, 27, 85, 125].map((t) => (
                            <option key={t} value={t}>{t}°C</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Right: Action Buttons */}
                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    {/* Compact Mobile Engine Toggle */}
                    <button
                      type="button"
                      onClick={() => handleSelectEngine(simEngine === 'ngspice' ? 'fast' : 'ngspice')}
                      className={`md:hidden px-2 py-1.5 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                        simEngine === 'ngspice'
                          ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200'
                          : 'bg-sky-600/25 border-sky-400/60 text-sky-200'
                      }`}
                    >
                      {simEngine === 'ngspice' ? 'BSIM4.8' : lang === 'en' ? 'Quick' : 'Hızlı'}
                    </button>

                    <button
                      type="button"
                      onClick={handleRunSimulation}
                      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold shadow-sm border transition cursor-pointer ${
                        isLayoutDirty
                          ? 'bg-amber-500 hover:bg-amber-400 border-amber-300 text-slate-950'
                          : 'bg-emerald-700 hover:bg-emerald-600 border-emerald-500/40 text-white'
                      }`}
                    >
                      {isSimulatingTran || ngRunning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span className="hidden sm:inline">{lang === 'en' ? 'Run' : 'Çalıştır'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-[11px] font-semibold text-slate-100 flex items-center gap-1 transition cursor-pointer"
                      title={lang === 'en' ? 'Export CSV' : 'CSV Dışa Aktar'}
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="hidden sm:inline">CSV</span>
                    </button>

                    {/* Desktop Collapsible Inspector Toggle (gives 100% full screen waveform!) */}
                    <button
                      type="button"
                      data-testid="scope-toggle-inspector"
                      onClick={() => setShowScopeInspector((v) => !v)}
                      className={`hidden lg:flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                        showScopeInspector
                          ? 'bg-slate-800/85 border-slate-700/85 text-slate-100 hover:bg-slate-700'
                          : 'bg-sky-600/20 border-sky-400/50 text-sky-200 hover:bg-sky-600/30'
                      }`}
                      title={lang === 'en' ? 'Toggle right measurement inspector (100% full-width plot)' : 'Sağ ölçüm panelini aç/kapat (%100 tam ekran grafik)'}
                    >
                      {showScopeInspector ? <PanelRightClose className="w-3.5 h-3.5 text-sky-400" /> : <PanelRightOpen className="w-3.5 h-3.5 text-sky-400" />}
                      <span>{showScopeInspector ? (lang === 'en' ? 'Wide' : 'Geniş') : (lang === 'en' ? 'Panel' : 'Panel')}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="scope-guide-btn"
                      onClick={() => setShowSimGuide(true)}
                      className="p-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-300 hover:text-sky-300 transition cursor-pointer"
                      title={
                        lang === 'en'
                          ? 'SPICE & RF Simulation Guide — what each analysis & parameter means'
                          : 'SPICE & RF Simülasyon Rehberi — her simülasyon ve parametre ne anlama gelir'
                      }
                      aria-label={lang === 'en' ? 'Simulation Guide' : 'Simülasyon Rehberi'}
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      data-testid="scope-close-btn"
                      onClick={() => setIsFullModalOpen(false)}
                      className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/85 hover:bg-rose-600 border border-slate-700/85 hover:border-rose-500 text-[11px] font-semibold text-slate-100 hover:text-white flex items-center gap-1 transition cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{lang === 'en' ? 'Close' : 'Kapat'}</span>
                    </button>
                  </div>
                </div>

                {/* Row 2: All 10 SPICE Modes Strip (Horizontal Scroll on Phone, Full Bar on PC) */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 vlsi-tool-group p-1 rounded-lg overflow-x-auto vlsi-no-scrollbar w-full">
                    {scopeModes.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`scope-mode-${m.id}`}
                        onClick={() => setAnalysisMode(m.id)}
                        className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold font-mono transition cursor-pointer ${
                          analysisMode === m.id ? `${m.activeCls} shadow-sm` : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Pro Scope Main Body: Full-Width Canvas on Desktop (with Collapsible Inspector) + Touch Canvas + 3-Tab Drawer on Mobile */}
              <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
                <div className="relative flex-none lg:flex-1 p-2 sm:p-3.5 lg:p-4 lg:overflow-y-auto space-y-2.5 bg-slate-950/75 min-w-0">
                  {/* Live Solving HUD Veil over Pro Scope Canvas so users NEVER mistake active BSIM4 solve for a frozen UI */}
                  {isScopeBusy && analysisMode !== 'gmid' && (
                    <div
                      data-testid="scope-solving-overlay"
                      className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
                    >
                      <div className="px-5 py-4 rounded-2xl bg-slate-900/95 border border-emerald-400/60 shadow-2xl max-w-sm w-full text-center space-y-2.5">
                        <div className="flex items-center justify-center gap-2 text-emerald-300 font-mono font-extrabold text-xs sm:text-sm">
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />
                          <span>
                            {ngWorkerStatus.state === 'loading'
                              ? lang === 'en'
                                ? `Loading ngspice-46 WASM (${scopeBusyPct}%)`
                                : `ngspice-46 WASM Yükleniyor (%${scopeBusyPct})`
                              : simEngine === 'ngspice'
                              ? lang === 'en'
                                ? `Solving BSIM4.8 · ${analysisMode.toUpperCase()} (${scopeBusyPct}%)`
                                : `BSIM4.8 · ${analysisMode.toUpperCase()} Çözülüyor (%${scopeBusyPct})`
                              : lang === 'en'
                              ? `Solving SPICE .TRAN (${scopeBusyPct}%)`
                              : `SPICE .TRAN Çözülüyor (%${scopeBusyPct})`}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 transition-all duration-200"
                            style={{ width: `${Math.max(18, scopeBusyPct)}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {lang === 'en'
                            ? 'Computing waveforms in background Web Worker — please wait...'
                            : 'Dalga formları arka plandaki Web Worker’da hesaplanıyor — lütfen bekleyin...'}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Pro Oscilloscope Toolbar for .TRAN: Zoom 1x..8x, Pan, Stacked/Overlay, Auto-Y, Dual Cursors C1/C2 */}
                  {analysisMode === 'tran' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/95 border border-slate-800 text-[11px]">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] font-bold text-slate-400 uppercase mr-0.5 hidden sm:inline">
                          {lang === 'en' ? 'Time Zoom:' : 'Zaman:'}
                        </span>
                        {[1, 2, 4, 8].map((z) => (
                          <button
                            key={z}
                            type="button"
                            data-testid={`scope-zoom-${z}x`}
                            onClick={() => {
                              setTranView((v) =>
                                z === 1 ? FULL_SCOPE_VIEW : setScopeZoomX(v, z)
                              );
                            }}
                            className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-bold transition cursor-pointer ${
                              Math.abs(scopeZoom - z) < 0.08
                                ? 'bg-sky-600 text-white shadow'
                                : 'bg-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            {z}×
                          </button>
                        ))}
                        {isScopeZoomed(tranView) && (
                          <div className="flex items-center gap-1.5 ml-1">
                            <ZoomOut className="w-3 h-3 text-slate-400" />
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.01}
                              value={scopePanFrac}
                              onChange={(e) =>
                                setTranView((v) =>
                                  setScopeZoomX(v, getScopeZoomFactorX(v), Number(e.target.value))
                                )
                              }
                              aria-label="Time Window Pan"
                              className="w-20 sm:w-32 accent-sky-400 cursor-pointer"
                            />
                            <ZoomIn className="w-3 h-3 text-sky-400" />
                            <button
                              type="button"
                              onClick={() => setTranView(FULL_SCOPE_VIEW)}
                              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                              title={lang === 'en' ? 'Reset Zoom (Dbl-Click)' : 'Yakınlaştırmayı Sıfırla (Çift Tık)'}
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <label className="hidden xl:flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg px-1.5 py-0.5 text-[10px]">
                          <span className="text-slate-400 font-bold">In:</span>
                          <select
                            value={activeTranInput}
                            onChange={(e) => setSelectedTranInput(e.target.value)}
                            className="bg-transparent text-amber-300 font-mono font-bold rounded focus-visible:ring-2 focus-visible:ring-sky-400"
                          >
                            {selectSignalCandidates.map((p) => (
                              <option key={p.name} value={p.name} className="bg-slate-900">
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <span className="text-slate-500">→</span>
                          <select
                            value={activeTranOutput}
                            onChange={(e) => setSelectedTranOutput(e.target.value)}
                            className="bg-transparent text-sky-300 font-mono font-bold rounded focus-visible:ring-2 focus-visible:ring-sky-400"
                          >
                            {selectSignalCandidates.map((p) => (
                              <option key={p.name} value={p.name} className="bg-slate-900">
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                          <button
                            type="button"
                            onClick={() => setPlotDisplayMode('stacked')}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-bold cursor-pointer ${
                              plotDisplayMode === 'stacked' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en' ? 'Stacked' : 'Ayrı'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPlotDisplayMode('overlay')}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-bold cursor-pointer ${
                              plotDisplayMode === 'overlay' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en' ? 'Overlay' : 'Üst Üste'}
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setAutoScaleY((v) => !v)}
                          className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold cursor-pointer ${
                            autoScaleY
                              ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                              : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          Auto-Y
                        </button>

                        <button
                          type="button"
                          data-testid="scope-cursors-btn"
                          onClick={() => setShowTranCursors((v) => !v)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-bold cursor-pointer ${
                            showTranCursors
                              ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                              : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          <Crosshair className="w-3 h-3" />
                          <span>C1/C2</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Active Mode Widescreen Plot Canvas */}
                  {analysisMode === 'gmid' ? (
                    <GmIdLabView
                      lang={lang}
                      tech={simTech}
                      vddVoltage={simVdd}
                      corner={ngCorner}
                      tempC={ngTempC}
                      workerStatus={ngWorkerStatus}
                    />
                  ) : analysisMode === 'ac' ? (
                    renderScopeAcBode()
                  ) : analysisMode === 'pvt' ? (
                    renderScopePvt()
                  ) : analysisMode === 'mc' ? (
                    renderScopeMc()
                  ) : analysisMode === 'op' ? (
                    renderScopeOp()
                  ) : analysisMode === 'sparam' ? (
                    rfNetworkResult ? (
                      <SParamView
                        lang={lang}
                        cellName={simCellName}
                        nets={simNets}
                        result={rfNetworkResult}
                        port1={activeAcInput}
                        port2={activeAcOutput}
                        onChangePort1={setSelectedAcInput}
                        onChangePort2={setSelectedAcOutput}
                        z0Ohm={rfZ0Ohm}
                        onChangeZ0Ohm={setRfZ0Ohm}
                        includeLoadCap={rfIncludeLoadCap}
                        onChangeIncludeLoadCap={setRfIncludeLoadCap}
                        showPreLayout={rfShowPreLayout}
                        onChangeShowPreLayout={setRfShowPreLayout}
                        fStartHz={rfFStartHz}
                        fStopHz={rfFStopHz}
                        ptsPerDec={rfPtsPerDec}
                        onChangeFreqSweep={(patch) => {
                          if (patch.fStartHz !== undefined) setRfFStartHz(patch.fStartHz);
                          if (patch.fStopHz !== undefined) setRfFStopHz(patch.fStopHz);
                          if (patch.ptsPerDec !== undefined) setRfPtsPerDec(patch.ptsPerDec);
                        }}
                        isLarge
                      />
                    ) : (
                      <div className="p-10 rounded-xl bg-slate-950 border border-cyan-500/35 text-center space-y-2">
                        <Loader2 className="w-7 h-7 animate-spin text-cyan-400 mx-auto" />
                        <div className="text-xs font-mono text-cyan-200">
                          {lang === 'en' ? 'Solving 2-Port S-Parameters...' : '2-Port S-Parametreleri çözülüyor...'}
                        </div>
                      </div>
                    )
                  ) : analysisMode === 'zparam' ? (
                    rfNetworkResult ? (
                      <ZParamView
                        lang={lang}
                        nets={simNets}
                        result={rfNetworkResult}
                        port1={activeAcInput}
                        port2={activeAcOutput}
                        onChangePort1={setSelectedAcInput}
                        onChangePort2={setSelectedAcOutput}
                        includeLoadCap={rfIncludeLoadCap}
                        onChangeIncludeLoadCap={setRfIncludeLoadCap}
                        showPreLayout={rfShowPreLayout}
                        onChangeShowPreLayout={setRfShowPreLayout}
                        fStartHz={rfFStartHz}
                        fStopHz={rfFStopHz}
                        ptsPerDec={rfPtsPerDec}
                        onChangeFreqSweep={(patch) => {
                          if (patch.fStartHz !== undefined) setRfFStartHz(patch.fStartHz);
                          if (patch.fStopHz !== undefined) setRfFStopHz(patch.fStopHz);
                          if (patch.ptsPerDec !== undefined) setRfPtsPerDec(patch.ptsPerDec);
                        }}
                        isLarge
                      />
                    ) : (
                      <div className="p-10 rounded-xl bg-slate-950 border border-indigo-500/35 text-center space-y-2">
                        <Loader2 className="w-7 h-7 animate-spin text-indigo-400 mx-auto" />
                        <div className="text-xs font-mono text-indigo-200">
                          {lang === 'en' ? 'Solving 2-Port Z-Parameters...' : '2-Port Z-Parametreleri çözülüyor...'}
                        </div>
                      </div>
                    )
                  ) : analysisMode === 'noise' ? (
                    noiseResult ? (
                      <NoiseSimView
                        lang={lang}
                        nets={simNets}
                        result={noiseResult}
                        port1={activeAcInput}
                        port2={activeAcOutput}
                        onChangePort1={setSelectedAcInput}
                        onChangePort2={setSelectedAcOutput}
                        sourceResOhm={noiseSourceResOhm}
                        onChangeSourceResOhm={setNoiseSourceResOhm}
                        tempC={noiseTempC}
                        onChangeTempC={setNoiseTempC}
                        fStartHz={noiseFStartHz}
                        fStopHz={noiseFStopHz}
                        ptsPerDec={noisePtsPerDec}
                        onChangeFreqSweep={(patch) => {
                          if (patch.fStartHz !== undefined) setNoiseFStartHz(patch.fStartHz);
                          if (patch.fStopHz !== undefined) setNoiseFStopHz(patch.fStopHz);
                          if (patch.ptsPerDec !== undefined) setNoisePtsPerDec(patch.ptsPerDec);
                        }}
                        onSelectMosfet={(mid) =>
                          onSelectMosfet(highlightedMosfetId === mid ? null : mid)
                        }
                        isLarge
                      />
                    ) : (
                      <div className="p-10 rounded-xl bg-slate-950 border border-teal-500/35 text-center space-y-2">
                        <Loader2 className="w-7 h-7 animate-spin text-teal-400 mx-auto" />
                        <div className="text-xs font-mono text-teal-200">
                          {lang === 'en' ? 'Solving BSIM4.8 .NOISE PSD & NF...' : 'BSIM4.8 .NOISE PSD ve NF çözülüyor...'}
                        </div>
                      </div>
                    )
                  ) : analysisMode === 'dc' ? (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/95 border border-slate-800 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <label className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-slate-400">
                              {lang === 'en' ? 'Sweep Input (X):' : 'Giriş (X):'}
                            </span>
                            <select
                              value={activeSweepInput}
                              data-testid="scope-dc-input-select"
                              onChange={(e) => setSelectedSweepInput(e.target.value)}
                              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-amber-300"
                            >
                              {selectSignalCandidates.map((p) => (
                                <option key={p.name} value={p.name}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-slate-400">
                              {lang === 'en' ? 'Output Probe (Y):' : 'Çıkış (Y):'}
                            </span>
                            <select
                              value={activeDcOutput}
                              data-testid="scope-dc-output-select"
                              onChange={(e) => setSelectedDcOutput(e.target.value)}
                              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-300"
                            >
                              {selectSignalCandidates.map((p) => (
                                <option key={p.name} value={p.name}>
                                  V({p.name}) [{p.role}]
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="flex items-center gap-1.5 font-mono text-[10px]">
                            <span className="text-slate-400 font-sans">V:</span>
                            <input
                              type="number"
                              step={0.05}
                              min={-2}
                              max={simVdd}
                              value={Number(effectiveDcStartV.toFixed(3))}
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                if (Number.isFinite(v)) setDcVStart(v);
                              }}
                              className="w-14 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-amber-300 font-bold"
                              title="V_start (V)"
                            />
                            <span className="text-slate-500">→</span>
                            <input
                              type="number"
                              step={0.05}
                              min={0.05}
                              max={Math.max(5, simVdd * 2)}
                              value={Number(effectiveDcStopV.toFixed(3))}
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                if (Number.isFinite(v)) setDcVStop(v);
                              }}
                              className="w-14 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-amber-300 font-bold"
                              title="V_stop (V)"
                            />
                            <span className="text-slate-400 font-sans">Δ:</span>
                            <input
                              type="number"
                              step={2}
                              min={1}
                              max={500}
                              value={dcVStepMv}
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                if (Number.isFinite(v) && v >= 1) setDcVStepMv(v);
                              }}
                              className="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-emerald-300 font-bold"
                              title="V_step (mV)"
                            />
                            <span className="text-emerald-300/80">mV</span>
                          </div>
                        </div>
                        {activeDrivenNets.filter((n) => n !== activeSweepInput).length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap">
                            {activeDrivenNets
                              .filter((n) => n !== activeSweepInput)
                              .map((otherIn) => {
                                const isHigh = !!simInputs[otherIn];
                                return (
                                  <button
                                    key={otherIn}
                                    type="button"
                                    onClick={() => handleToggleSimInput(otherIn)}
                                    className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border cursor-pointer ${
                                      isHigh
                                        ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                                        : 'bg-slate-950 border-slate-700 text-slate-300'
                                    }`}
                                  >
                                    {otherIn}={isHigh ? `${simVdd}V` : '0V'}
                                  </button>
                                );
                              })}
                          </div>
                        )}
                      </div>
                      {renderDcSweepChart(true)}
                    </div>
                  ) : (
                    <>
                      {renderTransientChart(true)}
                      {/* Precision C1/C2 Cursor Sliders directly below widescreen waveform */}
                      {showTranCursors && allTranPts.length > 1 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 px-3 py-2 rounded-xl bg-slate-900 border border-cyan-500/30 font-mono text-[11px]">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-cyan-600 text-white font-bold text-[10px]">C1</span>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.002}
                              value={cursor1Frac}
                              onChange={(e) => setCursor1Frac(Number(e.target.value))}
                              className="flex-1 accent-cyan-400 cursor-pointer"
                            />
                            <span className="text-cyan-300 w-16 text-right">{c1Pt?.timeNs.toFixed(3)}ns</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white font-bold text-[10px]">C2</span>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.002}
                              value={cursor2Frac}
                              onChange={(e) => setCursor2Frac(Number(e.target.value))}
                              className="flex-1 accent-amber-400 cursor-pointer"
                            />
                            <span className="text-amber-300 w-16 text-right">{c2Pt?.timeNs.toFixed(3)}ns</span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Desktop Collapsible Right Pro Inspector (hidden when user toggles Wide 100% mode!) */}
                {showScopeInspector && (
                  <aside className="hidden lg:block w-80 xl:w-88 bg-slate-900 border-l border-slate-800 p-3.5 overflow-y-auto space-y-3 shrink-0">
                    {renderMeasuresSection()}
                    {renderControlsSection()}
                    {renderProbesSection()}
                  </aside>
                )}

                {/* Mobile Clean 3-Tab Bottom Drawer (Zero cluttered multi-screen scrolling!) */}
                <div className="lg:hidden bg-slate-900 border-t border-slate-800 p-2.5 space-y-2.5 shrink-0">
                  <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setMobileScopeTab('measures')}
                      className={`py-1.5 rounded-md transition ${mobileScopeTab === 'measures' ? 'bg-sky-600 text-white' : 'text-slate-400'}`}
                    >
                      {lang === 'en' ? 'Measures' : 'Ölçümler'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileScopeTab('controls')}
                      className={`py-1.5 rounded-md transition ${mobileScopeTab === 'controls' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'}`}
                    >
                      {lang === 'en' ? 'Controls' : 'Ayarlar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileScopeTab('probes')}
                      className={`py-1.5 rounded-md transition ${mobileScopeTab === 'probes' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
                    >
                      {lang === 'en' ? 'Probes' : 'Problar'}
                    </button>
                  </div>
                  {mobileScopeTab === 'measures' && renderMeasuresSection()}
                  {mobileScopeTab === 'controls' && renderControlsSection()}
                  {mobileScopeTab === 'probes' && renderProbesSection()}
                </div>
              </div>
            </div>
          </div>
        );

        return typeof document !== 'undefined'
          ? createPortal(scopeModalNode, document.body)
          : scopeModalNode;
      })()}

      {/* Discreet Corner Beginner & Pro SPICE Simulation Pocket Guide Modal */}
      {showSimGuide &&
        (() => {
          const guideNode = (
            <SpiceSimGuideModal
              lang={lang}
              initialMode={analysisMode}
              onSelectMode={(m) => setAnalysisMode(m)}
              onClose={() => setShowSimGuide(false)}
            />
          );
          return typeof document !== 'undefined'
            ? createPortal(guideNode, document.body)
            : guideNode;
        })()}
    </div>
  );
};
