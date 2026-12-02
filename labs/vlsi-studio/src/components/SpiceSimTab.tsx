import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  Download,
  Gauge,
  Loader2,
  Maximize2,
  Play,
  Plus,
  Search,
  Sliders,
  Sparkles,
  Table,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  ExtractedMosfet,
  ExtractedNet,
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
import { NoiseSimView, SParamView, ZParamView } from './RfNoiseSimViews';

export type SpiceAnalysisMode =
  | 'tran'
  | 'dc'
  | 'ac'
  | 'sparam'
  | 'zparam'
  | 'noise'
  | 'pvt'
  | 'mc'
  | 'op';

interface SpiceSimTabProps {
  lang: Language;
  cellName: string;
  mosfets: ExtractedMosfet[];
  nets: ExtractedNet[];
  tech: TechFile;
  vddVoltage: number;
  simInputMap: Record<string, boolean>;
  onToggleSimInput: (netName: string) => void;
  highlightedNetId: string | null;
  highlightedMosfetId: string | null;
  onSelectNet: (netId: string | null) => void;
  onSelectMosfet: (mosfetId: string | null) => void;
  requestedModeSignal?: { mode: SpiceAnalysisMode; nonce: number } | null;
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
  tech: TechFile;
  vddVoltage: number;
  simInputMap: Record<string, boolean>;
  cellName: string;
  fingerprint: string;
  rev: number;
}

function computeCircuitFingerprint(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  tech: TechFile,
  vddVoltage: number
): string {
  let s = `${tech.id}|${vddVoltage}|M${mosfets.length}|N${nets.length}|`;
  for (let i = 0; i < mosfets.length; i++) {
    const m = mosfets[i];
    s += `${m.id}:${m.type}:${m.gateNet}:${m.drainNet}:${m.sourceNet}:${m.bulkNet}:${m.wUm}:${m.lUm}:${m.adUm2.toFixed(3)}:${m.asUm2.toFixed(3)};`;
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
  tech,
  vddVoltage,
  simInputMap,
  onToggleSimInput,
  highlightedNetId,
  highlightedMosfetId,
  onSelectNet,
  onSelectMosfet,
  requestedModeSignal,
}) => {
  const [analysisMode, setAnalysisMode] = useState<SpiceAnalysisMode>('tran');
  const [isFullModalOpen, setIsFullModalOpen] = useState<boolean>(false);
  const [pvtTempC, setPvtTempC] = useState<number>(27);
  const [pvtVoltMarginPct, setPvtVoltMarginPct] = useState<number>(10);
  const [showPreLayoutBode, setShowPreLayoutBode] = useState<boolean>(true);
  const [showTranCursors, setShowTranCursors] = useState<boolean>(false);
  const [cursor1Frac, setCursor1Frac] = useState<number>(0.25);
  const [cursor2Frac, setCursor2Frac] = useState<number>(0.55);
  const [mcRuns, setMcRuns] = useState<number>(100);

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
  const [stepPsChoice, setStepPsChoice] = useState<'auto' | number>(2);
  const [integrationMethod, setIntegrationMethod] = useState<TranIntegrationMethod>('trapezoidal');
  const [tranRunNonce, setTranRunNonce] = useState<number>(0);
  const [isSimulatingTran, setIsSimulatingTran] = useState<boolean>(false);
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

  // Interactive Node / Pin Probe Picker state
  const [probedNets, setProbedNets] = useState<string[]>([]);
  const [showProbePicker, setShowProbePicker] = useState<boolean>(false);
  const [probeSearch, setProbeSearch] = useState<string>('');
  const [hoverIndexTran, setHoverIndexTran] = useState<number | null>(null);

  // DC Sweep (.DC) & AC Bode (.AC) Input/Output selectors
  const [selectedSweepInput, setSelectedSweepInput] = useState<string>('');
  const [selectedDcOutput, setSelectedDcOutput] = useState<string>('');
  const [selectedAcInput, setSelectedAcInput] = useState<string>('');
  const [selectedAcOutput, setSelectedAcOutput] = useState<string>('');
  const [hoverIndexDc, setHoverIndexDc] = useState<number | null>(null);

  // ---- ON-DEMAND SIMULATION SNAPSHOT (Zero auto-re-sim lag during layout edits!) ----
  const liveFingerprint = useMemo(
    () => computeCircuitFingerprint(mosfets, nets, tech, vddVoltage),
    [mosfets, nets, tech, vddVoltage]
  );

  const [simSnapshot, setSimSnapshot] = useState<SimCircuitSnapshot>(() => ({
    mosfets,
    nets,
    tech,
    vddVoltage,
    simInputMap,
    cellName,
    fingerprint: liveFingerprint,
    rev: 0,
  }));

  // Keep latest live props in a ref so explicit Run Sim / cell-switch hooks always grab freshest extraction
  const latestLiveRef = useRef({
    mosfets,
    nets,
    tech,
    vddVoltage,
    simInputMap,
    cellName,
    fingerprint: liveFingerprint,
  });
  latestLiveRef.current = {
    mosfets,
    nets,
    tech,
    vddVoltage,
    simInputMap,
    cellName,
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
      tech: cur.tech,
      vddVoltage: cur.vddVoltage,
      simInputMap: cur.simInputMap,
      cellName: cur.cellName,
      fingerprint: cur.fingerprint,
      rev: prev.rev + 1,
    }));
    setTranRunNonce((n) => n + 1);
  }, []);

  // Auto-sync snapshot ONLY when loading a completely different cell or via Textbook Launch signal (never on box moves/edits!)
  const prevAutoSyncRef = useRef({ cellName, reqNonce: requestedModeSignal?.nonce ?? 0 });
  useEffect(() => {
    const reqNonce = requestedModeSignal?.nonce ?? 0;
    if (
      cellName !== prevAutoSyncRef.current.cellName ||
      reqNonce !== prevAutoSyncRef.current.reqNonce
    ) {
      prevAutoSyncRef.current = { cellName, reqNonce };
      const cur = latestLiveRef.current;
      setSimSnapshot((prev) => ({
        mosfets: cur.mosfets,
        nets: cur.nets,
        tech: cur.tech,
        vddVoltage: cur.vddVoltage,
        simInputMap: cur.simInputMap,
        cellName: cur.cellName,
        fingerprint: cur.fingerprint,
        rev: prev.rev + 1,
      }));
    }
  }, [cellName, requestedModeSignal?.nonce]);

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
  const simTech = simSnapshot.tech;
  const simVdd = simSnapshot.vddVoltage;
  const simInputs = simSnapshot.simInputMap;
  const simCellName = simSnapshot.cellName;
  const simRev = simSnapshot.rev;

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
  const presetSignature = `${simCellName}|${analogPreset.kind}|${analogPreset.primaryIn}|${analogPreset.primaryOut}`;
  useEffect(() => {
    setPinStimuli(analogPreset.defaultStimuli);
    setProbedNets(analogPreset.defaultProbes);
    setAnalogDurationNs(analogPreset.defaultDurationNs);
    setDigitalStopNs(null);
    setStepPsChoice(analogPreset.kind === 'digital' ? 2 : 'auto');
    setUnityGainFeedback(false);
    setMillerCcFf(200);
    setMillerRzOhm(2000);
    setMirrorLoadKOhm(8);
    setAutoScaleY(analogPreset.kind !== 'digital');
    setSelectedSweepInput(analogPreset.primaryIn);
    setSelectedDcOutput(analogPreset.primaryOut);
    setSelectedAcInput(analogPreset.primaryIn);
    setSelectedAcOutput(analogPreset.primaryOut);
    setShowProbePicker(false);
    setProbeSearch('');
    if (analogPreset.kind === 'miller_opamp' || analogPreset.kind === 'ota_5t') {
      setLoadCapFf(50);
    } else {
      setLoadCapFf(10);
    }
  }, [presetSignature]);

  // Build active Full-MNA analog options (Miller RZ/CC, Current Mirror load, Unity-Gain Feedback, IDC sources)
  const activeMnaOpts = useMemo<AnalogMnaOptions>(() => {
    const passives: AnalogPassive[] = [];
    if (analogPreset.kind === 'miller_opamp') {
      const v1 = simNets.find((n) => n.name.toUpperCase() === 'V1')?.name;
      const vmid = simNets.find((n) => n.name.toUpperCase() === 'VMID')?.name;
      const vout = analogPreset.primaryOut;
      if (v1 && vout && millerCcFf > 0) {
        if (vmid && millerRzOhm > 0) {
          passives.push({ id: 'RZ', kind: 'res', nodeA: v1, nodeB: vmid, value: millerRzOhm });
          passives.push({ id: 'CC', kind: 'cap', nodeA: vmid, nodeB: vout, value: millerCcFf * 1e-15 });
        } else {
          passives.push({ id: 'CC', kind: 'cap', nodeA: v1, nodeB: vout, value: millerCcFf * 1e-15 });
        }
      }
    }
    const externalVddLoads =
      analogPreset.kind === 'current_mirror' && analogPreset.primaryOut
        ? [{ node: analogPreset.primaryOut, resOhm: Math.max(500, mirrorLoadKOhm * 1000) }]
        : [];
    const currentSources = Object.entries(pinStimuli)
      .filter(([, cfg]) => cfg.kind === 'idc')
      .map(([node, cfg]) => ({ node, currentAmps: Math.max(0, cfg.currentUa ?? 40) * 1e-6 }));
    const feedbackPair =
      unityGainFeedback && analogPreset.invFeedbackInput && analogPreset.primaryOut
        ? { outNode: analogPreset.primaryOut, fbInNode: analogPreset.invFeedbackInput }
        : null;
    return { passives, externalVddLoads, currentSources, feedbackPair };
  }, [
    analogPreset,
    simNets,
    millerCcFf,
    millerRzOhm,
    mirrorLoadKOhm,
    pinStimuli,
    unityGainFeedback,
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

  // Active sweep / AC input & output ports
  const activeSweepInput = useMemo(() => {
    if (selectedSweepInput && simNets.some((n) => n.name === selectedSweepInput)) {
      return selectedSweepInput;
    }
    return classified.inputNets[0] || simNets[0]?.name || 'IN';
  }, [selectedSweepInput, classified.inputNets, simNets]);

  const activeDcOutput = useMemo(() => {
    if (selectedDcOutput && simNets.some((n) => n.name === selectedDcOutput)) {
      return selectedDcOutput;
    }
    return classified.outputNets[0] || simNets[0]?.name || 'OUT';
  }, [selectedDcOutput, classified.outputNets, simNets]);

  const activeAcInput = useMemo(() => {
    if (selectedAcInput && simNets.some((n) => n.name === selectedAcInput)) {
      return selectedAcInput;
    }
    return analogPreset.primaryIn || classified.inputNets[0] || 'IN';
  }, [selectedAcInput, analogPreset.primaryIn, classified.inputNets, simNets]);

  const activeAcOutput = useMemo(() => {
    if (selectedAcOutput && simNets.some((n) => n.name === selectedAcOutput)) {
      return selectedAcOutput;
    }
    return analogPreset.primaryOut || classified.outputNets[0] || 'OUT';
  }, [selectedAcOutput, analogPreset.primaryOut, classified.outputNets, simNets]);

  // Compute total duration (analog sine duration vs digital step/clock stop time)
  const durationNs = useMemo(() => {
    if (hasAnyAnalogStim) {
      return Math.max(10, analogDurationNs);
    }
    if (digitalStopNs !== null && Number.isFinite(digitalStopNs) && digitalStopNs >= 0.2) {
      return Number(digitalStopNs.toFixed(2));
    }
    const anyStep = Object.values(pinStimuli).some(
      (s) => s.kind === 'unit_step' || s.kind === 'fall_step'
    );
    if (anyStep) {
      return 1.2;
    }
    const numClocked = Math.max(
      1,
      Math.min(
        3,
        classified.inputNets.filter(
          (n) => (pinStimuli[n]?.kind ?? 'clock') === 'clock'
        ).length
      )
    );
    return Number((basePeriodNs * Math.pow(2, numClocked - 1) * 1.25).toFixed(2));
  }, [hasAnyAnalogStim, analogDurationNs, digitalStopNs, basePeriodNs, classified.inputNets, pinStimuli]);

  const effectiveStepPs = useMemo(() => {
    if (stepPsChoice === 'auto') {
      return Math.max(2, Math.round((durationNs * 1000) / 520));
    }
    // Keep within 2400-step cap gracefully if user picks a huge T_stop with 1ps dt
    return Math.max(stepPsChoice, Number(((durationNs * 1000) / 2400).toFixed(2)));
  }, [stepPsChoice, durationNs]);

  const tranConfigObj = useMemo(
    () => ({
      durationNs,
      stepPs: effectiveStepPs,
      basePeriodNs,
      riseTimePs,
      loadCapFf,
      supplyVdd: simVdd,
      integrationMethod,
      pinStimuli,
      mnaOpts: {
        passives: activeMnaOpts.passives,
        externalVddLoads: activeMnaOpts.externalVddLoads,
        feedbackPair: activeMnaOpts.feedbackPair,
      },
      primaryInputOverride: analogPreset.primaryIn,
      primaryOutputOverride: activeDcOutput || analogPreset.primaryOut,
    }),
    [
      durationNs,
      effectiveStepPs,
      basePeriodNs,
      riseTimePs,
      loadCapFf,
      simVdd,
      integrationMethod,
      pinStimuli,
      activeMnaOpts,
      analogPreset.primaryIn,
      analogPreset.primaryOut,
      activeDcOutput,
    ]
  );

  // 1. Run Full-MNA Transient (.TRAN) Simulation strictly when .TRAN (or Scope Lab) is active — chunked async with live % progress!
  const [tranResult, setTranResult] = useState<TranSimResult>(EMPTY_TRAN_RESULT);

  useEffect(() => {
    if (analysisMode !== 'tran' && !isFullModalOpen) return;
    if (simMosfets.length === 0) {
      setTranResult(EMPTY_TRAN_RESULT);
      setIsSimulatingTran(false);
      setTranProgress(null);
      return;
    }
    const signal = { cancelled: false };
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
        if (!signal.cancelled) setTranProgress(prog);
      },
      signal
    ).then((res) => {
      if (signal.cancelled) return;
      setTranResult(res);
      setIsSimulatingTran(false);
    });

    return () => {
      signal.cancelled = true;
    };
  }, [analysisMode, isFullModalOpen, simMosfets, simNets, simTech, tranConfigObj, tranRunNonce, simRev]);

  // Quick 1-click Digital Stimulus Mode helper (Pulse Clock / Unit Step u(t) / Fall Step)
  const applyDigitalStimPreset = (mode: 'clock' | 'unit_step' | 'fall_step') => {
    // Also snapshot any pending layout edits when the user explicitly clicks a stimulus preset!
    const cur = latestLiveRef.current;
    const curClassified = classifyCircuitNets(cur.mosfets, cur.nets);
    const primaryIn =
      (cur.fingerprint === simSnapshot.fingerprint ? analogPreset.primaryIn : '') ||
      curClassified.inputNets[0] ||
      classified.inputNets[0];
    if (!primaryIn) return;
    setPinStimuli((prev) => {
      const next = { ...prev };
      curClassified.inputNets.forEach((inNet, idx) => {
        if (inNet === primaryIn) {
          next[inNet] = {
            kind: mode,
            stepDelayNs: mode === 'clock' ? undefined : 0.2,
          };
        } else if (mode === 'unit_step' || mode === 'fall_step') {
          // Hold secondary inputs at active enable level so NAND/NOR/XOR gates respond cleanly to step!
          next[inNet] = { kind: idx % 2 === 0 ? 'high' : 'high' };
        } else {
          next[inNet] = { kind: 'clock' };
        }
      });
      return next;
    });
    if (mode === 'unit_step' || mode === 'fall_step') {
      setDigitalStopNs(1.2);
      setStepPsChoice(2);
      setRiseTimePs(15);
    } else {
      setDigitalStopNs(null);
      setStepPsChoice(2);
      setRiseTimePs(20);
    }
    setAutoScaleY(false);
    handleRunSimulation();
  };

  const activeDigitalPresetKind: 'clock' | 'unit_step' | 'fall_step' | 'custom' = useMemo(() => {
    const pIn = analogPreset.primaryIn || classified.inputNets[0];
    const k = pIn ? pinStimuli[pIn]?.kind ?? 'clock' : 'clock';
    if (k === 'unit_step' || k === 'fall_step' || k === 'clock') return k;
    return 'custom';
  }, [analogPreset.primaryIn, classified.inputNets, pinStimuli]);

  // 2. Run Full-MNA DC Sweep (.DC) Simulation strictly when .DC or Scope Lab is active
  const dcSweepResult = useMemo(() => {
    if ((analysisMode !== 'dc' && !isFullModalOpen) || simMosfets.length === 0) {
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
      activeMnaOpts
    );
  }, [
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
    simRev,
  ]);

  // 2B. Run Pelgrom Monte Carlo Mismatch + Coupled Lateral/Inter-Layer PEX (.MC)
  const monteCarloResult = useMemo(() => {
    if (analysisMode !== 'mc' || simMosfets.length === 0) return null;
    return runMonteCarloMismatch(
      simMosfets,
      simNets,
      simTech,
      activeSweepInput,
      simInputs,
      simVdd,
      mcRuns
    );
  }, [analysisMode, simMosfets, simNets, simTech, activeSweepInput, simInputs, simVdd, mcRuns, simRev]);

  const coupledPex = useMemo(() => {
    if (analysisMode !== 'mc' || simNets.length === 0) return null;
    return extractCoupledPexReport(simNets, simTech);
  }, [analysisMode, simNets, simTech, simRev]);

  // 3. Run Full-MNA Analog Operating Point (.OP) & Truth Table strictly when needed
  const needsOpResult =
    analysisMode === 'op' ||
    showProbePicker ||
    (analysisMode === 'tran' && analogPreset.kind === 'current_mirror');

  const opResult = useMemo(() => {
    if (!needsOpResult || simMosfets.length === 0) return EMPTY_DC_OP;
    const fixed: Record<string, number> = {};
    for (const inNet of classified.inputNets) {
      if (pinStimuli[inNet]?.kind === 'idc') continue;
      if (hasAnyAnalogStim && inNet in analogFixedBias) {
        fixed[inNet] = analogFixedBias[inNet];
      } else {
        fixed[inNet] = simInputs[inNet] ? simVdd : 0;
      }
    }
    return solveAnalogDcOp(
      simMosfets,
      simNets,
      simTech,
      fixed,
      simVdd,
      loadCapFf,
      undefined,
      activeMnaOpts
    );
  }, [
    needsOpResult,
    simMosfets,
    simNets,
    simTech,
    classified.inputNets,
    pinStimuli,
    hasAnyAnalogStim,
    analogFixedBias,
    simInputs,
    simVdd,
    loadCapFf,
    activeMnaOpts,
    simRev,
  ]);

  const truthTable = useMemo(() => {
    if (analysisMode !== 'op' || isAnalogCircuit || simMosfets.length === 0) {
      return { inputNets: [], outputNets: [], rows: [] };
    }
    return generateSpiceTruthTable(simMosfets, simNets, simTech, simVdd);
  }, [analysisMode, isAnalogCircuit, simMosfets, simNets, simTech, simVdd, simRev]);

  // 4. Run Full-MNA Small-Signal .AC Bode Analysis (with Miller RZ/CC & Analog Bias!) on demand
  const acBodeResult = useMemo(() => {
    if (analysisMode !== 'ac' || simMosfets.length === 0) return null;
    // In .AC Bode we always analyze the Open-Loop transfer function (unless user explicitly checks closed-loop feedback)
    return runSpiceAcBodeAnalysis(
      simMosfets,
      simNets,
      simTech,
      activeAcInput,
      simInputs,
      simVdd,
      loadCapFf,
      76,
      hasAnyAnalogStim ? analogFixedBias : undefined,
      activeAcOutput,
      activeMnaOpts
    );
  }, [
    analysisMode,
    simMosfets,
    simNets,
    simTech,
    activeAcInput,
    activeAcOutput,
    simInputs,
    simVdd,
    loadCapFf,
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
  ]);

  // 5. Run 5-Corner PVT Sign-Off Sweep (TT / FF / SS / SF / FS) on demand
  const pvtResults = useMemo(() => {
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
      pvtVoltMarginPct
    );
  }, [
    analysisMode,
    simMosfets,
    simNets,
    simTech,
    activeSweepInput,
    simInputs,
    simVdd,
    loadCapFf,
    pvtTempC,
    pvtVoltMarginPct,
    simRev,
  ]);

  // 6. Run True 2-Port Complex MNA S-Parameter & Z-Parameter Extraction on demand
  const rfNetworkResult = useMemo(() => {
    if ((analysisMode !== 'sparam' && analysisMode !== 'zparam') || simMosfets.length === 0) {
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
      activeMnaOpts
    );
  }, [
    analysisMode,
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
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
  ]);

  // 7. Run True Adjoint-MNA SPICE .NOISE Analysis (Thermal + 1/f + Poly Gate + Wire + IEEE NF) on demand
  const noiseResult = useMemo(() => {
    if (analysisMode !== 'noise' || simMosfets.length === 0) return null;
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
      activeMnaOpts
    );
  }, [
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
    hasAnyAnalogStim,
    analogFixedBias,
    activeMnaOpts,
    simRev,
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

  // Interactive SVG Oscilloscope Renderer for Transient (.TRAN)
  const renderTransientChart = (isLarge = false) => {
    const pts = tranResult.points;
    if (isSimulatingTran && pts.length === 0) {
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
    if (pts.length === 0 || visibleSignals.length === 0) {
      return (
        <div className="p-6 text-center text-xs text-slate-400 bg-slate-950 rounded-xl border border-slate-800">
          {lang === 'en'
            ? 'No active signals selected for oscilloscope display.'
            : 'Osiloskopta gösterilecek aktif sinyal seçilmedi.'}
        </div>
      );
    }

    const width = isLarge ? 860 : 395;
    const padL = 44;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const plotW = width - padL - padR;

    const maxTime = Math.max(0.1, pts[pts.length - 1].timeNs);
    const maxIdd = Math.max(
      10,
      ...pts.map((p) => p.iddUa)
    );

    const xOf = (tNs: number) => padL + (tNs / maxTime) * plotW;

    const activeHoverIdx =
      hoverIndexTran !== null && hoverIndexTran < pts.length
        ? hoverIndexTran
        : pts.length - 1;
    const hoverPt = pts[activeHoverIdx];

    if (plotDisplayMode === 'stacked') {
      const rowH = isLarge ? 68 : 48;
      const iddRowH = isLarge ? 56 : 42;
      const gap = 8;
      const height =
        padT +
        visibleSignals.length * (rowH + gap) +
        iddRowH +
        padB;

      return (
        <div className="space-y-1.5">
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
              const idx = Math.round(frac * (pts.length - 1));
              setHoverIndexTran(idx);
            }}
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (!t) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
              const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
              setHoverIndexTran(Math.round(frac * (pts.length - 1)));
            }}
            onTouchMove={(e) => {
              const t = e.touches[0];
              if (!t) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
              const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
              setHoverIndexTran(Math.round(frac * (pts.length - 1)));
            }}
            onMouseLeave={() => setHoverIndexTran(null)}
          >
            {/* Vertical Time Grid Lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((f, gi) => {
              const gx = padL + f * plotW;
              const gt = (f * maxTime).toFixed(2);
              return (
                <g key={gi}>
                  <line
                    x1={gx}
                    y1={padT}
                    x2={gx}
                    y2={height - padB}
                    stroke="#1e293b"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={gx}
                    y={height - 8}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize={9.5}
                    fontFamily="monospace"
                  >
                    {gt}ns
                  </text>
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
                    x={padL - 4}
                    y={topY + 11}
                    textAnchor="end"
                    fill={sig.color}
                    fontSize={9.5}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {sig.name.length > 6 ? sig.name.slice(0, 6) : sig.name}
                  </text>
                  <text
                    x={padL - 4}
                    y={botY - 3}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize={7.8}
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
                    strokeWidth={2}
                  />

                  {/* Live value pill at right of lane */}
                  <text
                    x={padL + plotW - 6}
                    y={topY + 12}
                    textAnchor="end"
                    fill={sig.color}
                    fontSize={9.5}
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
                      r={3.5}
                      fill={sig.color}
                      stroke="#0f172a"
                      strokeWidth={1.2}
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
                    x={padL - 4}
                    y={topY + 12}
                    textAnchor="end"
                    fill="#f43f5e"
                    fontSize={9.5}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    I(VDD)
                  </text>
                  <text
                    x={padL - 4}
                    y={botY - 3}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize={8}
                    fontFamily="monospace"
                  >
                    µA
                  </text>
                  <path
                    d={pathI}
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth={1.6}
                  />
                  <text
                    x={padL + plotW - 6}
                    y={topY + 12}
                    textAnchor="end"
                    fill="#fb7185"
                    fontSize={9.5}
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

            {/* Pro Dual Measurement Cursors C1 (Cyan) & C2 (Amber) */}
            {showTranCursors && pts.length > 1 && (() => {
              const i1 = Math.min(pts.length - 1, Math.max(0, Math.round(cursor1Frac * (pts.length - 1))));
              const i2 = Math.min(pts.length - 1, Math.max(0, Math.round(cursor2Frac * (pts.length - 1))));
              const x1 = xOf(pts[i1].timeNs);
              const x2 = xOf(pts[i2].timeNs);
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
                  <line x1={x1} y1={padT} x2={x1} y2={height - padB} stroke="#22d3ee" strokeWidth={1.6} />
                  <rect x={x1 - 10} y={padT - 12} width={20} height={11} rx={2} fill="#0891b2" />
                  <text x={x1} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={8} fontWeight="bold" fontFamily="monospace">
                    C1
                  </text>
                  <line x1={x2} y1={padT} x2={x2} y2={height - padB} stroke="#fbbf24" strokeWidth={1.6} />
                  <rect x={x2 - 10} y={padT - 12} width={20} height={11} rx={2} fill="#d97706" />
                  <text x={x2} y={padT - 4} textAnchor="middle" fill="#fff" fontSize={8} fontWeight="bold" fontFamily="monospace">
                    C2
                  </text>
                </g>
              );
            })()}
          </svg>
        </div>
      );
    }

    // OVERLAY MODE: All voltages superimposed on [-14% .. +114% VDD] axis to preserve Miller overshoot/undershoot!
    const mainH = isLarge ? 250 : 170;
    const iddH = isLarge ? 70 : 50;
    const gap = 12;
    const height = padT + mainH + gap + iddH + padB;
    const ovMin = -0.14 * Math.max(0.1, simVdd);
    const ovMax = 1.14 * Math.max(0.1, simVdd);
    const yOfV = (v: number) =>
      padT +
      mainH -
      ((Math.max(ovMin, Math.min(ovMax, v)) - ovMin) / Math.max(0.1, ovMax - ovMin)) *
        mainH;

    return (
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
          const idx = Math.round(frac * (pts.length - 1));
          setHoverIndexTran(idx);
        }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (!t) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
          setHoverIndexTran(Math.round(frac * (pts.length - 1)));
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (!t) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
          setHoverIndexTran(Math.round(frac * (pts.length - 1)));
        }}
        onMouseLeave={() => setHoverIndexTran(null)}
      >
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={mainH}
          fill="#090d16"
          stroke="#1e293b"
          rx={4}
        />

        {/* Horizontal Voltage Grid */}
        {[0, 0.5, 1].map((f, idx) => {
          const vy = yOfV(f * simVdd);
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
                {(f * simVdd).toFixed(1)}V
              </text>
            </g>
          );
        })}

        {/* Vertical Time Grid */}
        {[0, 0.25, 0.5, 0.75, 1].map((f, gi) => {
          const gx = padL + f * plotW;
          return (
            <g key={gi}>
              <line
                x1={gx}
                y1={padT}
                x2={gx}
                y2={height - padB}
                stroke="#1e293b"
                strokeDasharray="3 3"
              />
              <text
                x={gx}
                y={height - 8}
                textAnchor="middle"
                fill="#64748b"
                fontSize={9.5}
                fontFamily="monospace"
              >
                {(f * maxTime).toFixed(2)}ns
              </text>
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
            <path
              key={sig.name}
              d={pathD}
              fill="none"
              stroke={sig.color}
              strokeWidth={2.2}
            />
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
      </svg>
    );
  };

  // Interactive SVG Chart for DC Voltage Transfer Characteristic (.DC VTC & Crowbar I_DD)
  const renderDcSweepChart = (isLarge = false) => {
    const pts = dcSweepResult.points;
    if (pts.length === 0) return null;

    const width = isLarge ? 860 : 395;
    const vtcH = isLarge ? 250 : 175;
    const iddH = isLarge ? 75 : 52;
    const padL = 44;
    const padR = 14;
    const padT = 16;
    const padB = 28;
    const gap = 12;
    const plotW = width - padL - padR;
    const height = padT + vtcH + gap + iddH + padB;

    const xOf = (vIn: number) =>
      padL + (vIn / Math.max(0.1, simVdd)) * plotW;
    const yOfV = (vOut: number) =>
      padT +
      vtcH -
      (Math.max(0, Math.min(simVdd, vOut)) / Math.max(0.1, simVdd)) *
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

    const activeIdx =
      hoverIndexDc !== null && hoverIndexDc < pts.length
        ? hoverIndexDc
        : Math.floor(pts.length / 2);
    const hoverPt = pts[activeIdx];
    const hoverVout = hoverPt.nodeVoltages[outName] ?? 0;

    return (
      <div className="space-y-1.5">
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
            setHoverIndexDc(Math.round(frac * (pts.length - 1)));
          }}
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (!t) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
            const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
            setHoverIndexDc(Math.round(frac * (pts.length - 1)));
          }}
          onTouchMove={(e) => {
            const t = e.touches[0];
            if (!t) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((t.clientX - rect.left) / Math.max(1, rect.width)) * width;
            const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
            setHoverIndexDc(Math.round(frac * (pts.length - 1)));
          }}
          onMouseLeave={() => setHoverIndexDc(null)}
        >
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
            const vVal = (f * simVdd).toFixed(2);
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
                  {vVal}V
                </text>
                <text
                  x={gx}
                  y={height - 8}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize={9}
                  fontFamily="monospace"
                >
                  {vVal}V
                </text>
              </g>
            );
          })}

          {/* Diagonal Unity Line Vout = Vin */}
          <line
            x1={padL}
            y1={padT + vtcH}
            x2={padL + plotW}
            y2={padT}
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
          />

          {/* Active Hover Cursor */}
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
          />
        </svg>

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

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
      {/* Top SPICE Simulator Mode Switcher Bar */}
      <div className="p-2.5 bg-slate-950/80 border-b border-slate-800 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="w-6 h-6 rounded-md bg-gradient-to-br from-emerald-500 to-sky-600 flex items-center justify-center shadow shrink-0">
              <Activity className="w-3.5 h-3.5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-white text-xs flex items-center gap-1.5">
                <span className="truncate">
                  {lang === 'en' ? 'SPICE Simulator' : 'SPICE Simülatörü'}
                </span>
                <span className="text-[9.5px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono shrink-0">
                  VDD={simVdd}V
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleRunSimulation}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-bold shadow transition cursor-pointer ${
                isLayoutDirty
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 ring-2 ring-amber-400/50'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
              title={
                lang === 'en'
                  ? 'Run SPICE simulation on current layout'
                  : 'Mevcut serim üzerinde SPICE simülasyonunu çalıştır'
              }
            >
              {isSimulatingTran ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span>{lang === 'en' ? 'Run Sim' : 'Simüle Et'}</span>
            </button>
            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-semibold text-slate-200"
              title={
                lang === 'en'
                  ? 'Export simulated SPICE waveforms to CSV'
                  : 'Simülasyon dalga şekillerini CSV olarak indir'
              }
            >
              <Download className="w-3 h-3 text-emerald-400" />
              <span>CSV</span>
            </button>
            <button
              onClick={() => setIsFullModalOpen(true)}
              className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-[10px] font-bold text-white shadow"
              title={
                lang === 'en'
                  ? 'Open Full-Screen SPICE Oscilloscope & Analysis Lab'
                  : 'Tam Ekran SPICE Osiloskop ve Analiz Laboratuvarını Aç'
              }
            >
              <Maximize2 className="w-3 h-3" />
              <span>{lang === 'en' ? 'Scope' : 'Ekran'}</span>
            </button>
          </div>
        </div>

        {/* 9 SPICE Analysis Mode Buttons (Row 1: Time/Freq/RF, Row 2: Noise/Sign-Off/OP) */}
        <div className="space-y-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
          <div className="grid grid-cols-5 gap-1">
            <button
              onClick={() => setAnalysisMode('tran')}
              className={`flex items-center justify-center py-1.5 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'tran'
                  ? 'bg-sky-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span>.TRAN</span>
            </button>
            <button
              onClick={() => setAnalysisMode('dc')}
              className={`flex items-center justify-center py-1.5 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'dc'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span>.DC</span>
            </button>
            <button
              onClick={() => setAnalysisMode('ac')}
              className={`flex items-center justify-center py-1.5 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'ac'
                  ? 'bg-fuchsia-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? '.AC Small-Signal Bode Plot (Gain dB, Phase Margin, Pre vs. Post-Layout R+C PEX)'
                  : '.AC Küçük Sinyal Bode Diyagramı (Kazanç dB, Faz Payı, Pre/Post-Layout RC PEX)'
              }
            >
              <span>.AC</span>
            </button>
            <button
              onClick={() => setAnalysisMode('sparam')}
              className={`flex items-center justify-center py-1.5 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'sparam'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? '2-Port RF S-Parameters (S11, S21, S12, S22), Smith Chart, Rollett K, fT/fmax & .s2p Export'
                  : '2-Port RF S-Parametreleri (S11, S21, S12, S22), Smith Diyagramı, Rollett K, fT/fmax & .s2p'
              }
            >
              <span>S-Param</span>
            </button>
            <button
              onClick={() => setAnalysisMode('zparam')}
              className={`flex items-center justify-center py-1.5 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'zparam'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? '2-Port Open-Circuit Impedance Matrix Z(jω) — Z11, Z21, Z12, Z22 Magnitude, Phase, R & X'
                  : '2-Port Açık Devre Empedans Matrisi Z(jω) — Z11, Z21, Z12, Z22 Genlik, Faz, R ve X'
              }
            >
              <span>Z-Param</span>
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            <button
              onClick={() => setAnalysisMode('noise')}
              className={`flex items-center justify-center py-1 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'noise'
                  ? 'bg-teal-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? 'Adjoint-MNA SPICE .NOISE: Channel Thermal, 1/f Flicker, Poly Gate & Wire Noise, IEEE Noise Figure & Per-Device Breakdown'
                  : 'Adjoint-MNA SPICE .NOISE: Termal, 1/f Kırpışma, Gate & Hat Gürültüsü, IEEE NF ve Eleman Bazlı Dağılım'
              }
            >
              <span>.NOISE</span>
            </button>
            <button
              onClick={() => setAnalysisMode('pvt')}
              className={`flex items-center justify-center py-1 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'pvt'
                  ? 'bg-rose-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? 'PVT Process / Voltage / Temperature Corner Sign-Off (TT, FF, SS, SF, FS)'
                  : 'PVT Köşe Analizi (TT, FF, SS, SF, FS + Sıcaklık & Gerilim Marjı)'
              }
            >
              <span>PVT</span>
            </button>
            <button
              onClick={() => setAnalysisMode('mc')}
              className={`flex items-center justify-center py-1 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'mc'
                  ? 'bg-violet-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? 'Pelgrom Monte Carlo Mismatch Analysis + Coupled Lateral Wire Capacitance (Ccc) PEX'
                  : 'Pelgrom Monte Carlo Uyumsuzluk Analizi + Kuplaj Kapasitansı (Ccc) RC PEX'
              }
            >
              <span>.MC</span>
            </button>
            <button
              onClick={() => setAnalysisMode('op')}
              className={`flex items-center justify-center py-1 px-1 rounded-md text-[10px] font-bold transition ${
                analysisMode === 'op'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span>.OP</span>
            </button>
          </div>
        </div>

        {/* On-Demand Dirty Layout Notice Banner (No background auto-sim lag!) */}
        {isLayoutDirty && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-[10.5px]">
            <span className="truncate font-medium">
              {lang === 'en'
                ? 'Layout modified — click Run Sim to update results'
                : 'Serim değişti — güncellemek için Simüle Et’e basın'}
            </span>
            <button
              type="button"
              onClick={handleRunSimulation}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[10px] transition cursor-pointer"
            >
              <Play className="w-2.5 h-2.5 fill-current" />
              <span>{lang === 'en' ? 'Run Sim' : 'Simüle Et'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Scrollable Analysis Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {simMosfets.length === 0 && mosfets.length === 0 ? (
          <div className="p-6 text-center bg-slate-800/40 rounded-xl border border-slate-800 text-slate-400 space-y-2">
            <Cpu className="w-7 h-7 text-sky-400 mx-auto opacity-80" />
            <div className="font-bold text-slate-200">
              {lang === 'en'
                ? 'No Extracted MOSFETs to Simulate'
                : 'Simüle Edilecek MOSFET Bulunamadı'}
            </div>
            <p className="text-[11px]">
              {lang === 'en'
                ? 'Draw Polysilicon over N+ or P+ Diffusion, add port labels (VDD, GND, IN, OUT), then click Run Sim.'
                : 'N+ veya P+ Difüzyon üzerinden Polysilicon geçirin, port etiketlerini (VDD, GND, IN, OUT) ekleyin ve Simüle Et’e basın.'}
            </p>
          </div>
        ) : simMosfets.length === 0 && mosfets.length > 0 ? (
          <div className="p-6 text-center bg-emerald-950/30 rounded-xl border border-emerald-500/40 text-slate-300 space-y-3">
            <Cpu className="w-7 h-7 text-emerald-400 mx-auto" />
            <div className="font-bold text-white">
              {lang === 'en'
                ? `Circuit Ready (${mosfets.length} MOSFETs extracted)`
                : `Devre Hazır (${mosfets.length} MOSFET çıkarıldı)`}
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
              <div className="space-y-3">
                {/* Smart Analog MNA Testbench Banner (OTA / Miller Op-Amp / Current Mirror) */}
                {isAnalogCircuit && (
                  <div className="bg-gradient-to-r from-fuchsia-950/60 via-slate-900 to-sky-950/60 border border-fuchsia-500/40 rounded-xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-bold text-fuchsia-200 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-fuchsia-400" />
                        <span>
                          {lang === 'en' ? analogPreset.titleEn : analogPreset.titleTr}
                        </span>
                      </span>
                      <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300">
                        Full-MNA · SIN/DC/IDC
                      </span>
                    </div>

                    {/* OTA / Miller Op-Amp Open-Loop vs Unity-Gain Feedback Mode */}
                    {(analogPreset.kind === 'ota_5t' || analogPreset.kind === 'miller_opamp') &&
                      analogPreset.invFeedbackInput && (
                        <div className="flex items-center gap-1.5 bg-slate-950/80 p-1 rounded-lg border border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleToggleUnityGainFeedback(false)}
                            className={`flex-1 py-1 px-2 rounded text-[10.5px] font-bold transition ${
                              !unityGainFeedback
                                ? 'bg-fuchsia-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en'
                              ? 'Open-Loop (Small-Signal SIN)'
                              : 'Açık Çevrim (Küçük Sinyal SIN)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleUnityGainFeedback(true)}
                            className={`flex-1 py-1 px-2 rounded text-[10.5px] font-bold transition ${
                              unityGainFeedback
                                ? 'bg-emerald-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lang === 'en'
                              ? `Unity-Gain Buffer (${analogPreset.primaryOut}→${analogPreset.invFeedbackInput})`
                              : `Birim Kazanç Tampon (${analogPreset.primaryOut}→${analogPreset.invFeedbackInput})`}
                          </button>
                        </div>
                      )}

                    {/* Miller Op-Amp Live CC / RZ Compensation Sliders */}
                    {analogPreset.kind === 'miller_opamp' && (
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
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

                    {/* Current Mirror Live Ratio & Load Control */}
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
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px]">
                            <div className="bg-slate-950/90 border border-slate-800 rounded p-1.5">
                              <span className="text-[9.5px] text-slate-400 block font-sans">I_REF</span>
                              <b className="text-amber-300">{iRefUa.toFixed(1)} µA</b>
                            </div>
                            <div className="bg-slate-950/90 border border-slate-800 rounded p-1.5">
                              <span className="text-[9.5px] text-slate-400 block font-sans">I_OUT</span>
                              <b className="text-emerald-300">{iOutUa.toFixed(1)} µA</b>
                            </div>
                            <div className="bg-slate-950/90 border border-slate-800 rounded p-1.5">
                              <span className="text-[9.5px] text-slate-400 block font-sans">
                                {lang === 'en' ? 'Ratio' : 'Oran'}
                              </span>
                              <b className="text-sky-300">{ratio.toFixed(2)}×</b>
                            </div>
                          </div>
                          <label className="block space-y-0.5">
                            <div className="flex justify-between text-[10px]">
                              <span className="text-slate-300">
                                {lang === 'en' ? 'IOUT Pull-Up Load (R_L → VDD):' : 'IOUT Yük Direnci (R_L → VDD):'}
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
                          </label>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Interactive Active Probes Bar + "+ Probe Pin / Node" Picker + Oscilloscope Display Controls */}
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
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${
                          showProbePicker
                            ? 'bg-emerald-600 border-emerald-400 text-white shadow'
                            : 'bg-emerald-950/70 hover:bg-emerald-900/70 border-emerald-500/50 text-emerald-300'
                        }`}
                        title={
                          lang === 'en'
                            ? 'Add or remove any circuit pin or internal node to plot on the oscilloscope'
                            : 'Osiloskopta görmek istediğiniz herhangi bir pin veya iç düğümü seçip ekleyin'
                        }
                      >
                        <Plus className="w-3 h-3" />
                        <span>{lang === 'en' ? 'Add Pin / Node' : 'Pin / Düğüm Ekle'}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                      <button
                        type="button"
                        onClick={() => setAutoScaleY((v) => !v)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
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
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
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
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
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
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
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

                {/* Pro SPICE .TRAN Setup Bar: Unit Step u(t) / Pulse, T_stop, Δt, tr/tf, Trapezoidal/BE & Live Time-Progress */}
                <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-2 space-y-2">
                  {/* Top Row: Quick Stimulus Mode + Run Button + Solver Spec Pill */}
                  <div className="flex items-center justify-between gap-1.5 flex-wrap">
                    {!hasAnyAnalogStim ? (
                      <div className="inline-flex items-center rounded-lg bg-slate-900 p-0.5 border border-slate-800 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => applyDigitalStimPreset('clock')}
                          className={`px-2 py-0.5 rounded transition ${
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
                          className={`px-2 py-0.5 rounded transition ${
                            activeDigitalPresetKind === 'unit_step'
                              ? 'bg-emerald-600 text-white shadow'
                              : 'text-slate-400 hover:text-white'
                          }`}
                          title={
                            lang === 'en'
                              ? 'Apply crisp 0 → VDD Unit Step u(t-td) to measure step response & Miller Cgd overshoot'
                              : 'Basamak tepkisi ve Miller Cgd aşımını ölçmek için 0 → VDD Birim Basamak u(t-td) uygula'
                          }
                        >
                          {lang === 'en' ? 'Unit Step u(t)' : 'Birim Basamak u(t)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => applyDigitalStimPreset('fall_step')}
                          className={`px-2 py-0.5 rounded transition ${
                            activeDigitalPresetKind === 'fall_step'
                              ? 'bg-amber-600 text-white shadow'
                              : 'text-slate-400 hover:text-white'
                          }`}
                          title={
                            lang === 'en'
                              ? 'Apply VDD → 0 Falling Step to inspect pull-up rise time & Miller undershoot'
                              : 'Yükselme süresi ve Miller alt aşımı için VDD → 0 Düşen Basamak uygula'
                          }
                        >
                          {lang === 'en' ? 'Fall Step' : 'Düşen Basamak'}
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] font-mono font-bold text-sky-400">
                        .TRAN {effectiveStepPs}ps {durationNs}ns ({integrationMethod === 'trapezoidal' ? 'TRAP' : 'BE'})
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={handleRunSimulation}
                      className="px-2 py-0.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] inline-flex items-center gap-1 shadow-sm transition cursor-pointer"
                      title={lang === 'en' ? 'Snapshot latest layout & run transient integration' : 'Güncel serimi al ve geçici hal simülasyonunu çalıştır'}
                    >
                      {isSimulatingTran ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      <span>{lang === 'en' ? 'Run .TRAN' : 'Çalıştır'}</span>
                    </button>
                  </div>

                  {/* Second Row: Pro T_stop, Δt, Edge tr/tf, Integration Method */}
                  <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono">
                    <label className="space-y-0.5">
                      <span className="text-slate-400 block font-sans text-[9.5px]">T_stop (ns)</span>
                      <input
                        type="number"
                        step={hasAnyAnalogStim ? 10 : 0.2}
                        min={hasAnyAnalogStim ? 10 : 0.2}
                        max={hasAnyAnalogStim ? 500 : 20}
                        value={hasAnyAnalogStim ? analogDurationNs : durationNs}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v) || v <= 0) return;
                          if (hasAnyAnalogStim) setAnalogDurationNs(Math.max(10, Math.min(500, v)));
                          else setDigitalStopNs(Math.max(0.2, Math.min(20, v)));
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-sky-300 font-bold"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-slate-400 block font-sans text-[9.5px]">Step Δt</span>
                      <select
                        value={String(stepPsChoice)}
                        onChange={(e) =>
                          setStepPsChoice(e.target.value === 'auto' ? 'auto' : Number(e.target.value))
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-emerald-300 font-bold"
                      >
                        <option value="auto">Auto</option>
                        <option value="1">1 ps</option>
                        <option value="2">2 ps</option>
                        <option value="5">5 ps</option>
                        <option value="10">10 ps</option>
                        <option value="25">25 ps</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-slate-400 block font-sans text-[9.5px]">Edge tr/tf</span>
                      <select
                        value={riseTimePs}
                        onChange={(e) => setRiseTimePs(Number(e.target.value))}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-amber-300 font-bold"
                      >
                        <option value={5}>5 ps</option>
                        <option value={10}>10 ps</option>
                        <option value={15}>15 ps</option>
                        <option value={20}>20 ps</option>
                        <option value={40}>40 ps</option>
                        <option value={60}>60 ps</option>
                        <option value={100}>100 ps</option>
                        <option value={200}>200 ps</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-slate-400 block font-sans text-[9.5px]">
                        {lang === 'en' ? 'Method' : 'Yöntem'}
                      </span>
                      <select
                        value={integrationMethod}
                        onChange={(e) => setIntegrationMethod(e.target.value as TranIntegrationMethod)}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-fuchsia-300 font-bold"
                      >
                        <option value="trapezoidal">Trap (2nd)</option>
                        <option value="backward_euler">BE (1st)</option>
                      </select>
                    </label>
                  </div>

                  {/* Live Time-Progress Strip (always displays current progress during solve OR completed run stats) */}
                  <div className="space-y-0.5 pt-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400">
                      <span>
                        {isSimulatingTran && tranProgress
                          ? lang === 'en'
                            ? `Integrating .TRAN · t = ${tranProgress.timeNs.toFixed(2)} / ${tranProgress.durationNs.toFixed(2)} ns`
                            : `Çözülüyor .TRAN · t = ${tranProgress.timeNs.toFixed(2)} / ${tranProgress.durationNs.toFixed(2)} ns`
                          : `SPICE .TRAN · ${tranResult.metrics.totalSteps ?? tranResult.points.length} pts · Δt=${tranResult.metrics.actualStepPs ?? effectiveStepPs}ps · ${
                              integrationMethod === 'trapezoidal' ? 'Trapezoidal + Miller Cgd' : 'Backward Euler + Miller Cgd'
                            }`}
                      </span>
                      <span className={`font-bold ${isSimulatingTran ? 'text-sky-400' : 'text-emerald-400'}`}>
                        {isSimulatingTran && tranProgress ? `${tranProgress.pct}%` : '100%'}
                      </span>
                    </div>
                    <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-[width] duration-75 ${
                          isSimulatingTran
                            ? 'bg-gradient-to-r from-sky-500 to-cyan-400'
                            : 'bg-emerald-500/80'
                        }`}
                        style={{
                          width: `${isSimulatingTran && tranProgress ? Math.max(5, tranProgress.pct) : 100}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Main Transient Waveform SVG */}
                {renderTransientChart(false)}

                {/* Pro Dual Cursor Measurement Readout & Sliders */}
                {showTranCursors && tranResult.points.length > 1 && (() => {
                  const pts = tranResult.points;
                  const i1 = Math.min(pts.length - 1, Math.max(0, Math.round(cursor1Frac * (pts.length - 1))));
                  const i2 = Math.min(pts.length - 1, Math.max(0, Math.round(cursor2Frac * (pts.length - 1))));
                  const p1 = pts[i1];
                  const p2 = pts[i2];
                  const dtNs = Math.abs(p2.timeNs - p1.timeNs);
                  const dtPs = dtNs * 1000;
                  const freqMhz = dtNs > 1e-6 ? 1000 / dtNs : 0;
                  const probeNet =
                    classified.outputNets[0] || classified.inputNets[0] || '';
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

                {/* Extracted Analog (Gain/Swing/Slew) OR Digital (Delay/Rise/Fall) & Power Metrics */}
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
                        {lang === 'en' ? 'Power / Miller OS' : 'Güç / Miller Aşım'}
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
                        {lang === 'en' ? 'Power / Miller OS' : 'Güç / Miller Aşım'}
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

                {/* Transient SPICE Testbench Controls (Cload, Analog Duration or Clock Period, Per-Pin SIN/DC/IDC/PULSE) */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
                  <div className="font-bold text-sky-400 uppercase tracking-wider text-[10px] flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'en'
                          ? '.TRAN Testbench & Load Capacitance'
                          : '.TRAN Testbench & Yük Kapasitansı'}
                      </span>
                    </span>
                    <span className="font-mono text-slate-400">
                      0 .. {durationNs} ns
                    </span>
                  </div>

                  {/* Output Load Capacitance Slider */}
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="text-slate-300">
                        {lang === 'en'
                          ? 'External Output Load (C_load):'
                          : 'Çıkış Yük Kapasitansı (C_load):'}
                      </span>
                      <span className="font-mono font-bold text-amber-300">
                        {loadCapFf} fF
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      step={5}
                      value={loadCapFf}
                      onChange={(e) => setLoadCapFf(parseInt(e.target.value, 10))}
                      className="w-full accent-amber-500"
                    />
                  </div>

                  {/* Analog Time Window Slider OR Digital Clock Period & Slew Sliders */}
                  {hasAnyAnalogStim ? (
                    <div>
                      <div className="flex justify-between text-[10.5px] mb-0.5">
                        <span className="text-slate-300">
                          {lang === 'en'
                            ? 'Transient Window (T_stop):'
                            : 'Simülasyon Süresi (T_stop):'}
                        </span>
                        <span className="font-mono font-bold text-sky-300">
                          {analogDurationNs} ns
                        </span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={500}
                        step={10}
                        value={analogDurationNs}
                        onChange={(e) => setAnalogDurationNs(parseInt(e.target.value, 10))}
                        className="w-full accent-sky-500"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <div className="flex justify-between text-[10.5px] mb-0.5">
                          <span className="text-slate-300">
                            {lang === 'en' ? 'Clock Period:' : 'Saat Periyodu:'}
                          </span>
                          <span className="font-mono text-sky-300">
                            {basePeriodNs} ns
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.5}
                          max={8.0}
                          step={0.5}
                          value={basePeriodNs}
                          onChange={(e) =>
                            setBasePeriodNs(parseFloat(e.target.value))
                          }
                          className="w-full accent-sky-500"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[10.5px] mb-0.5">
                          <span className="text-slate-300">
                            {lang === 'en' ? 'Input Slew (tr/tf):' : 'Giriş Eğimi:'}
                          </span>
                          <span className="font-mono text-emerald-300">
                            {riseTimePs} ps
                          </span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={300}
                          step={10}
                          value={riseTimePs}
                          onChange={(e) =>
                            setRiseTimePs(parseInt(e.target.value, 10))
                          }
                          className="w-full accent-emerald-500"
                        />
                      </div>
                    </div>
                  )}

                  {/* Per-Input Full Analog/Digital Stimulus Sources (SIN / DC / IDC / VPULSE) */}
                  {classified.inputNets.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                      <div className="text-[10px] font-semibold text-slate-400">
                        {lang === 'en'
                          ? 'Input Stimulus Sources (SIN / DC / IDC / PULSE):'
                          : 'Giriş Kaynakları (SİNÜS / DC / IDC / DARBE):'}
                      </div>
                      <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                        {classified.inputNets.map((inName) => {
                          const isFbLocked =
                            unityGainFeedback && analogPreset.invFeedbackInput === inName;
                          const cfg: PinStimulusConfig = pinStimuli[inName] ?? { kind: 'clock' };
                          return (
                            <div
                              key={inName}
                              className="bg-slate-900/90 px-2 py-1.5 rounded-lg border border-slate-800 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-bold text-white text-[11px]">
                                  {cfg.kind === 'idc' ? `I(${inName})` : `V(${inName})`}
                                </span>
                                {isFbLocked ? (
                                  <span className="px-2 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-bold">
                                    ⇄ {lang === 'en' ? `Feedback ← ${analogPreset.primaryOut}` : `Geri Besleme ← ${analogPreset.primaryOut}`}
                                  </span>
                                ) : (
                                  <select
                                    value={cfg.kind}
                                    onChange={(e) => {
                                      const nextKind = e.target.value as StimulusKind;
                                      updatePinStimulus(inName, {
                                        kind: nextKind,
                                        ...(nextKind === 'sine'
                                          ? {
                                              dcV: cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(2)),
                                              ampMv: cfg.ampMv ?? 20,
                                              freqMHz: cfg.freqMHz ?? 10,
                                            }
                                          : {}),
                                        ...(nextKind === 'dc'
                                          ? {
                                              dcV: cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(2)),
                                            }
                                          : {}),
                                        ...(nextKind === 'idc'
                                          ? { currentUa: cfg.currentUa ?? 40 }
                                          : {}),
                                      });
                                      if (nextKind === 'sine') setAutoScaleY(true);
                                    }}
                                    className="bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10.5px] text-sky-300 font-mono"
                                  >
                                    <option value="sine">
                                      {lang === 'en' ? 'SIN (Analog Sine)' : 'SİNÜS (Analog)'}
                                    </option>
                                    <option value="dc">
                                      {lang === 'en' ? 'DC (Analog Bias V)' : 'DC (Analog Voltaj)'}
                                    </option>
                                    <option value="idc">
                                      {lang === 'en' ? 'IDC (Current µA)' : 'IDC (Akım Kaynağı µA)'}
                                    </option>
                                    <option value="unit_step">
                                      {lang === 'en' ? 'UNIT STEP u(t) (0→VDD)' : 'BİRİM BASAMAK u(t) (0→VDD)'}
                                    </option>
                                    <option value="fall_step">
                                      {lang === 'en' ? 'FALL STEP (VDD→0)' : 'DÜŞEN BASAMAK (VDD→0)'}
                                    </option>
                                    <option value="clock">
                                      {lang === 'en' ? 'PULSE (0→VDD)' : 'DARBE (0→VDD)'}
                                    </option>
                                    <option value="invert_clock">
                                      {lang === 'en' ? 'INV PULSE (VDD→0)' : 'TERS DARBE'}
                                    </option>
                                    <option value="high">VDC = {vddVoltage}V (1)</option>
                                    <option value="low">VDC = 0.0V (0)</option>
                                  </select>
                                )}
                              </div>

                              {/* Inline Unit Step / Fall Step Delay Control */}
                              {!isFbLocked && (cfg.kind === 'unit_step' || cfg.kind === 'fall_step') && (
                                <div className="flex items-center gap-2 text-[10px] font-mono">
                                  <span className="text-slate-400 shrink-0">t_delay (ns)</span>
                                  <input
                                    type="range"
                                    min={0.05}
                                    max={Math.max(0.5, Number((durationNs * 0.7).toFixed(2)))}
                                    step={0.05}
                                    value={cfg.stepDelayNs ?? 0.2}
                                    onChange={(e) =>
                                      updatePinStimulus(inName, {
                                        stepDelayNs: parseFloat(e.target.value),
                                      })
                                    }
                                    className="flex-1 accent-emerald-500"
                                  />
                                  <span className="text-emerald-300 font-bold w-12 text-right">
                                    {(cfg.stepDelayNs ?? 0.2).toFixed(2)}ns
                                  </span>
                                </div>
                              )}

                              {/* Inline Analog SIN Controls (DC Offset V, Amplitude mV, Freq MHz) */}
                              {!isFbLocked && cfg.kind === 'sine' && (
                                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                                  <label className="space-y-0.5">
                                    <span className="text-slate-400 block">V_dc (V)</span>
                                    <input
                                      type="number"
                                      step={0.02}
                                      min={0}
                                      max={vddVoltage}
                                      value={cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(2))}
                                      onChange={(e) =>
                                        updatePinStimulus(inName, {
                                          dcV: Math.max(0, Math.min(vddVoltage, parseFloat(e.target.value) || 0)),
                                        })
                                      }
                                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300"
                                    />
                                  </label>
                                  <label className="space-y-0.5">
                                    <span className="text-slate-400 block">Amp (mV)</span>
                                    <input
                                      type="number"
                                      step={1}
                                      min={0.5}
                                      max={Math.round(vddVoltage * 500)}
                                      value={cfg.ampMv ?? 20}
                                      onChange={(e) =>
                                        updatePinStimulus(inName, {
                                          ampMv: Math.max(0.2, parseFloat(e.target.value) || 1),
                                        })
                                      }
                                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-fuchsia-300"
                                    />
                                  </label>
                                  <label className="space-y-0.5">
                                    <span className="text-slate-400 block">Freq (MHz)</span>
                                    <input
                                      type="number"
                                      step={1}
                                      min={0.5}
                                      max={500}
                                      value={cfg.freqMHz ?? 10}
                                      onChange={(e) =>
                                        updatePinStimulus(inName, {
                                          freqMHz: Math.max(0.2, parseFloat(e.target.value) || 1),
                                        })
                                      }
                                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-emerald-300"
                                    />
                                  </label>
                                </div>
                              )}

                              {/* Inline Analog DC Bias Slider + Numeric */}
                              {!isFbLocked && cfg.kind === 'dc' && (
                                <div className="flex items-center gap-2">
                                  <input
                                    type="range"
                                    min={0}
                                    max={vddVoltage}
                                    step={0.01}
                                    value={cfg.dcV ?? vddVoltage * 0.5}
                                    onChange={(e) =>
                                      updatePinStimulus(inName, { dcV: parseFloat(e.target.value) })
                                    }
                                    className="flex-1 accent-amber-500"
                                  />
                                  <span className="font-mono text-[10.5px] font-bold text-amber-300 w-14 text-right">
                                    {(cfg.dcV ?? vddVoltage * 0.5).toFixed(3)}V
                                  </span>
                                </div>
                              )}

                              {/* Inline Constant DC Current Source (IDC uA) */}
                              {!isFbLocked && cfg.kind === 'idc' && (
                                <div className="flex items-center gap-2">
                                  <input
                                    type="range"
                                    min={5}
                                    max={200}
                                    step={5}
                                    value={cfg.currentUa ?? 40}
                                    onChange={(e) =>
                                      updatePinStimulus(inName, {
                                        currentUa: parseInt(e.target.value, 10),
                                      })
                                    }
                                    className="flex-1 accent-emerald-500"
                                  />
                                  <span className="font-mono text-[10.5px] font-bold text-emerald-300 w-14 text-right">
                                    {cfg.currentUa ?? 40} µA
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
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
                        {allProbeCandidates
                          .filter((p) => p.role !== 'PWR')
                          .map((p) => (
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
                        {allProbeCandidates
                          .filter((p) => p.role !== 'PWR')
                          .map((p) => (
                            <option key={p.name} value={p.name}>
                              V({p.name}) [{p.role}]
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>

                  {/* Secondary Input Bias toggles for multi-input gates (e.g. NAND2, NOR2, XOR2) */}
                  {classified.inputNets.length > 1 && (
                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-800 flex-wrap">
                      <span className="text-[10.5px] text-slate-400">
                        {lang === 'en'
                          ? 'Other Input Bias (click to toggle):'
                          : 'Diğer Girişlerin Sabit Gerilimi:'}
                      </span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {classified.inputNets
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
                {/* Interactive Input Port Voltage Switches */}
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-400 uppercase text-[10px] flex items-center justify-between">
                    <span>
                      {lang === 'en'
                        ? 'Interactive DC Input Sources'
                        : 'Etkileşimli DC Giriş Kaynakları'}
                    </span>
                    <span className="font-mono text-emerald-300">
                      Idd = {opResult.iddUa} µA • P = {opResult.staticPowerUw} µW
                    </span>
                  </div>
                  {classified.inputNets.map((inName) => {
                    const isHigh = !!simInputs[inName];
                    return (
                      <div
                        key={inName}
                        className="flex items-center justify-between p-2 rounded-lg bg-slate-800/90 border border-slate-700"
                      >
                        <span className="font-mono font-bold text-xs text-white">
                          V({inName})
                        </span>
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
                      </div>
                    );
                  })}
                </div>

                {/* Analog Node Voltages & Total Node Capacitances */}
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-400 uppercase text-[10px]">
                    {lang === 'en'
                      ? 'SPICE .OP Node Voltages & Extracted Total Capacitance'
                      : 'SPICE .OP Düğüm Gerilimleri ve Toplam Kapasitans'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {simNets.map((n) => {
                      const v = opResult.nodeVoltages[n.name] ?? 0;
                      const cTot = opResult.nodeCapsFf[n.name] ?? n.totalCapFf;
                      const isSel = highlightedNetId === n.id;
                      return (
                        <div
                          key={n.id}
                          onClick={() => onSelectNet(isSel ? null : n.id)}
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
                  <div className="font-bold text-slate-400 uppercase text-[10px]">
                    {lang === 'en'
                      ? 'MOSFET Operating Regions, Id, gm & Vth'
                      : 'MOSFET Çalışma Bölgeleri (Kesim / Triyot / Doyum), Id & gm'}
                  </div>
                  <div className="space-y-1.5">
                    {simMosfets.map((m) => {
                      const mop = opResult.mosfetOps[m.id];
                      if (!mop) return null;
                      const isSel = highlightedMosfetId === m.id;
                      return (
                        <div
                          key={m.id}
                          onClick={() => onSelectMosfet(isSel ? null : m.id)}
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
                                  : mop.region === 'LINEAR'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}
                            >
                              {mop.region === 'SATURATION'
                                ? lang === 'en'
                                  ? 'SATURATION'
                                  : 'DOYUM (SAT)'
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
                            <span>Cg: {mop.cGateFf}fF</span>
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

            {/* ==================== MODE 4: .AC BODE PLOT (PRE vs POST-LAYOUT R+C PEX) ==================== */}
            {analysisMode === 'ac' && acBodeResult && (() => {
              const pts = acBodeResult.points;
              const m = acBodeResult.metrics;
              const svgW = 390;
              const svgH = 225;
              const padL = 40;
              const padR = 14;
              const padT = 16;
              const magH = 95;
              const gapH = 18;
              const phTop = padT + magH + gapH;
              const phH = 74;
              const plotW = svgW - padL - padR;

              const logMin = Math.log10(pts[0]?.freqMHz || 0.1);
              const logMax = Math.log10(pts[pts.length - 1]?.freqMHz || 100000);
              const xOf = (fMHz: number) =>
                padL + ((Math.log10(Math.max(1e-3, fMHz)) - logMin) / Math.max(1, logMax - logMin)) * plotW;

              const allMags = pts.flatMap((p) => [p.postMagDb, p.preMagDb]);
              const maxDb = Math.ceil(Math.max(20, ...allMags) / 10) * 10;
              const minDb = Math.floor(Math.min(-40, ...allMags) / 10) * 10;
              const yMag = (db: number) =>
                padT + ((maxDb - Math.max(minDb, Math.min(maxDb, db))) / Math.max(10, maxDb - minDb)) * magH;
              const yPh = (deg: number) =>
                phTop + ((180 - Math.max(-180, Math.min(180, deg))) / 360) * phH;

              const postMagPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.freqMHz).toFixed(1)},${yMag(p.postMagDb).toFixed(1)}`).join(' ');
              const preMagPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.freqMHz).toFixed(1)},${yMag(p.preMagDb).toFixed(1)}`).join(' ');
              const postPhPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.freqMHz).toFixed(1)},${yPh(p.postPhaseDeg).toFixed(1)}`).join(' ');
              const prePhPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.freqMHz).toFixed(1)},${yPh(p.prePhaseDeg).toFixed(1)}`).join(' ');

              const fmtFreq = (f: number | null) =>
                f === null
                  ? '—'
                  : f >= 1000
                  ? `${(f / 1000).toFixed(2)} GHz`
                  : f < 1
                  ? `${(f * 1000).toFixed(0)} kHz`
                  : `${f.toFixed(1)} MHz`;

              return (
                <div className="space-y-2.5">
                  <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5">
                        <span className="text-[9.5px] font-semibold text-slate-400 block">
                          {lang === 'en' ? 'AC Input Pin:' : 'AC Giriş Pini:'}
                        </span>
                        <select
                          value={activeAcInput}
                          onChange={(e) => setSelectedAcInput(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-[11px] font-mono font-bold text-amber-300"
                        >
                          {allProbeCandidates
                            .filter((p) => p.role !== 'PWR')
                            .map((p) => (
                              <option key={p.name} value={p.name}>
                                {p.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[9.5px] font-semibold text-slate-400 block">
                          {lang === 'en' ? 'AC Output Probe:' : 'AC Çıkış Probu:'}
                        </span>
                        <select
                          value={activeAcOutput}
                          onChange={(e) => setSelectedAcOutput(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-[11px] font-mono font-bold text-fuchsia-300"
                        >
                          {allProbeCandidates
                            .filter((p) => p.role !== 'PWR')
                            .map((p) => (
                              <option key={p.name} value={p.name}>
                                V({p.name}) [{p.role}]
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                    {analogPreset.kind === 'miller_opamp' && (
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/80">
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
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                      <span className="text-[10.5px] font-bold text-fuchsia-300 font-mono">
                        {acBodeResult.acInput} → {acBodeResult.acOutput} @ DC={m.biasVinV}V
                      </span>
                      <label className="flex items-center gap-1.5 text-[10.5px] text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showPreLayoutBode}
                          onChange={(e) => setShowPreLayoutBode(e.target.checked)}
                          className="rounded accent-fuchsia-500"
                        />
                        <span>{lang === 'en' ? 'Overlay Pre-Layout' : 'Pre-Layout Karşılaştır'}</span>
                      </label>
                    </div>
                  </div>

                  {/* Dual Bode SVG: Magnitude (dB) + Phase (deg) */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2">
                    <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto block">
                      {/* Magnitude Grid */}
                      <rect x={padL} y={padT} width={plotW} height={magH} fill="#070d1a" stroke="#1e293b" />
                      {[maxDb, 0, minDb].map((dbTick) => (
                        <g key={dbTick}>
                          <line
                            x1={padL}
                            x2={padL + plotW}
                            y1={yMag(dbTick)}
                            y2={yMag(dbTick)}
                            stroke={dbTick === 0 ? '#475569' : '#1e293b'}
                            strokeDasharray={dbTick === 0 ? '3,3' : undefined}
                          />
                          <text x={padL - 4} y={yMag(dbTick) + 3} textAnchor="end" fontSize="8.5" fill="#94a3b8" fontFamily="monospace">
                            {dbTick}dB
                          </text>
                        </g>
                      ))}

                      {/* Decade vertical grid lines */}
                      {(logMin < -1.5
                        ? [0.01, 0.1, 1, 10, 100, 1000, 10000, 100000]
                        : [0.1, 1, 10, 100, 1000, 10000, 100000]
                      ).map((fDec) => {
                        const x = xOf(fDec);
                        const lbl =
                          fDec >= 1000
                            ? `${fDec / 1000}G`
                            : fDec < 1
                            ? `${Math.round(fDec * 1000)}k`
                            : `${fDec}M`;
                        return (
                          <g key={fDec}>
                            <line x1={x} x2={x} y1={padT} y2={padT + magH} stroke="#1e293b" strokeWidth="0.7" />
                            <line x1={x} x2={x} y1={phTop} y2={phTop + phH} stroke="#1e293b" strokeWidth="0.7" />
                            <text x={x} y={phTop + phH + 12} textAnchor="middle" fontSize="7.8" fill="#64748b" fontFamily="monospace">
                              {lbl}
                            </text>
                          </g>
                        );
                      })}

                      {showPreLayoutBode && (
                        <path d={preMagPath} fill="none" stroke="#94a3b8" strokeWidth="1.4" strokeDasharray="4,3" />
                      )}
                      <path d={postMagPath} fill="none" stroke="#e879f9" strokeWidth="2.2" />

                      {/* Phase Grid */}
                      <rect x={padL} y={phTop} width={plotW} height={phH} fill="#070d1a" stroke="#1e293b" />
                      {[180, 0, -180].map((phTick) => (
                        <g key={phTick}>
                          <line x1={padL} x2={padL + plotW} y1={yPh(phTick)} y2={yPh(phTick)} stroke="#1e293b" />
                          <text x={padL - 4} y={yPh(phTick) + 3} textAnchor="end" fontSize="8.5" fill="#94a3b8" fontFamily="monospace">
                            {phTick}°
                          </text>
                        </g>
                      ))}
                      {showPreLayoutBode && (
                        <path d={prePhPath} fill="none" stroke="#94a3b8" strokeWidth="1.3" strokeDasharray="4,3" />
                      )}
                      <path d={postPhPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
                    </svg>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 px-1 pt-1">
                      <span className="flex items-center gap-2">
                        <span className="text-fuchsia-300 font-bold">━ Post-Layout (R+C PEX)</span>
                        {showPreLayoutBode && <span className="text-slate-400">┄ Pre-Layout Ideal</span>}
                      </span>
                      <span className="font-mono text-sky-300">
                        PEX: R={m.outputRwireOhm}Ω, Cpar={m.outputCparFf}fF
                      </span>
                    </div>
                  </div>

                  {/* AC Metrics Grid */}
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
                        UGBW f_T (Post / Pre)
                      </span>
                      <b className="text-amber-300 text-[11px]">
                        {fmtFreq(m.postUgbwMHz)} / {fmtFreq(m.preUgbwMHz)}
                      </b>
                    </div>
                  </div>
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
              />
            )}

            {/* ==================== MODE 8: 2-PORT OPEN-CIRCUIT Z-PARAMETERS ==================== */}
            {analysisMode === 'zparam' && rfNetworkResult && (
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
              />
            )}

            {/* ==================== MODE 9: ADJOINT-MNA SPICE .NOISE ANALYSIS ==================== */}
            {analysisMode === 'noise' && noiseResult && (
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
                onSelectMosfet={(mid) =>
                  onSelectMosfet(highlightedMosfetId === mid ? null : mid)
                }
              />
            )}
          </>
        )}
      </div>

      {/* ==================== FULL-SCREEN SPICE OSCILLOSCOPE & LAB MODAL ==================== */}
      {isFullModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-1.5 sm:p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-6xl h-[94dvh] sm:h-[88dvh] flex flex-col shadow-2xl overflow-hidden vlsi-safe-bottom">
            {/* Responsive Modal Header */}
            <div className="px-3 sm:px-4 py-2.5 sm:py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-sky-600 flex items-center justify-center shadow shrink-0">
                  <Activity className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
                    <span className="truncate">
                      {lang === 'en'
                        ? `SPICE Oscilloscope — ${simCellName}`
                        : `SPICE Osiloskop — ${simCellName}`}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono whitespace-nowrap">
                      VDD={simVdd}V
                    </span>
                  </h2>
                  <p className="hidden md:block text-[11px] text-slate-400">
                    {lang === 'en'
                      ? 'On-demand Level-1 Shichman-Hodges + Subthreshold CMOS Solver with extracted Gate Oxide (Cox), Overlap (Cov), Junction (Cj/Cjsw) & Interconnect (Cpar) capacitances'
                      : 'Özütlenen Gate Oksit (Cox), Örtüşme (Cov), Jonksiyon (Cj/Cjsw) ve Hat (Cpar) kapasitanslarıyla isteğe bağlı Shichman-Hodges CMOS SPICE çözücü'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full sm:w-auto justify-between sm:justify-end">
                <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800 overflow-x-auto vlsi-no-scrollbar max-w-full">
                  <button
                    onClick={() => setAnalysisMode('tran')}
                    className={`shrink-0 px-2 py-1 rounded text-[11px] sm:text-xs font-bold ${
                      analysisMode === 'tran'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    .TRAN
                  </button>
                  <button
                    onClick={() => setAnalysisMode('dc')}
                    className={`shrink-0 px-2 py-1 rounded text-[11px] sm:text-xs font-bold ${
                      analysisMode === 'dc'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    .DC
                  </button>
                  <button
                    onClick={() => setAnalysisMode('sparam')}
                    className={`shrink-0 px-2 py-1 rounded text-[11px] sm:text-xs font-bold ${
                      analysisMode === 'sparam'
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    S-Param
                  </button>
                  <button
                    onClick={() => setAnalysisMode('zparam')}
                    className={`shrink-0 px-2 py-1 rounded text-[11px] sm:text-xs font-bold ${
                      analysisMode === 'zparam'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Z-Param
                  </button>
                  <button
                    onClick={() => setAnalysisMode('noise')}
                    className={`shrink-0 px-2 py-1 rounded text-[11px] sm:text-xs font-bold ${
                      analysisMode === 'noise'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    .NOISE
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleRunSimulation}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold shadow transition cursor-pointer ${
                      isLayoutDirty
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    {isSimulatingTran ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    )}
                    <span>{lang === 'en' ? 'Run' : 'Çalıştır'}</span>
                  </button>
                  <button
                    onClick={handleExportCsv}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] sm:text-xs font-bold text-emerald-300 flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{lang === 'en' ? 'CSV' : 'CSV'}</span>
                  </button>
                  <button
                    onClick={() => setIsFullModalOpen(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-[11px] sm:text-xs font-bold text-white flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Modal Body: Stacks Vertically on Phone/Tablet (100% full-width waveforms!), Side-by-Side on Desktop! */}
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
              <div className="flex-none lg:flex-1 p-2.5 sm:p-4 lg:overflow-y-auto space-y-3 bg-slate-950/60">
                {analysisMode === 'sparam' && rfNetworkResult ? (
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
                    isLarge
                  />
                ) : analysisMode === 'zparam' && rfNetworkResult ? (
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
                    isLarge
                  />
                ) : analysisMode === 'noise' && noiseResult ? (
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
                    onSelectMosfet={(mid) =>
                      onSelectMosfet(highlightedMosfetId === mid ? null : mid)
                    }
                    isLarge
                  />
                ) : analysisMode === 'dc' ? (
                  renderDcSweepChart(true)
                ) : (
                  renderTransientChart(true)
                )}
              </div>

              {/* Right Parameter & Measurement Sidebar inside Modal (stacks cleanly below waveform on mobile!) */}
              <aside className="w-full lg:w-80 bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 p-3 sm:p-4 lg:overflow-y-auto space-y-3 sm:space-y-4 shrink-0">
                <div className="space-y-2 bg-slate-950/80 p-3 rounded-xl border border-slate-800">
                  <div className="font-bold text-sky-400 uppercase text-[10px] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'en'
                        ? 'Extracted Timing & VTC Measurements'
                        : 'Simülasyon Ölçüm Sonuçları'}
                    </span>
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">tpHL (50%):</span>
                      <b className="text-sky-300">
                        {tranResult.metrics.tpHLPs !== null
                          ? `${tranResult.metrics.tpHLPs} ps`
                          : '—'}
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">tpLH (50%):</span>
                      <b className="text-sky-300">
                        {tranResult.metrics.tpLHPs !== null
                          ? `${tranResult.metrics.tpLHPs} ps`
                          : '—'}
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">tpd (Avg):</span>
                      <b className="text-emerald-300">
                        {tranResult.metrics.tpdPs !== null
                          ? `${tranResult.metrics.tpdPs} ps`
                          : '—'}
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">tr / tf (10-90%):</span>
                      <b className="text-emerald-300">
                        {tranResult.metrics.trPs ?? '—'} /{' '}
                        {tranResult.metrics.tfPs ?? '—'} ps
                      </b>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-slate-800">
                      <span className="text-slate-400">VM (Vout=Vin):</span>
                      <b className="text-amber-300">
                        {dcSweepResult.metrics.vm} V
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">NML / NMH:</span>
                      <b className="text-amber-300">
                        {dcSweepResult.metrics.nml}V / {dcSweepResult.metrics.nmh}V
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">P_avg / E_cycle:</span>
                      <b className="text-rose-300">
                        {tranResult.metrics.avgPowerUw}µW /{' '}
                        {tranResult.metrics.energyPerCycleFj}fJ
                      </b>
                    </div>
                  </div>
                </div>

                {/* Controls inside modal */}
                <div className="space-y-3 bg-slate-950/80 p-3 rounded-xl border border-slate-800">
                  <div className="font-bold text-amber-400 uppercase text-[10px]">
                    {lang === 'en'
                      ? 'Simulation Parameters'
                      : 'Simülasyon Parametreleri'}
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span>C_load:</span>
                      <b className="font-mono text-amber-300">{loadCapFf} fF</b>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      step={5}
                      value={loadCapFf}
                      onChange={(e) => setLoadCapFf(parseInt(e.target.value, 10))}
                      className="w-full accent-amber-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span>
                        {lang === 'en' ? 'Clock Period:' : 'Saat Periyodu:'}
                      </span>
                      <b className="font-mono text-sky-300">{basePeriodNs} ns</b>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={8.0}
                      step={0.5}
                      value={basePeriodNs}
                      onChange={(e) => setBasePeriodNs(parseFloat(e.target.value))}
                      className="w-full accent-sky-500"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span>{lang === 'en' ? 'Trace Layout:' : 'Grafik Tipi:'}</span>
                    <div className="flex gap-1">
                      <button
                        onClick={() => setPlotDisplayMode('stacked')}
                        className={`px-2 py-1 rounded text-[10.5px] font-bold ${
                          plotDisplayMode === 'stacked'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {lang === 'en' ? 'Stacked' : 'Ayrı'}
                      </button>
                      <button
                        onClick={() => setPlotDisplayMode('overlay')}
                        className={`px-2 py-1 rounded text-[10.5px] font-bold ${
                          plotDisplayMode === 'overlay'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {lang === 'en' ? 'Overlay' : 'Üst Üste'}
                      </button>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
