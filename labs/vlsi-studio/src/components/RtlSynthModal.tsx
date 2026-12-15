import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FileText,
  Filter,
  HardDriveDownload,
  HelpCircle,
  Loader2,
  PackagePlus,
  Play,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { Language, RtlMacroMeta, RtlPlaceAndRouteOptions, TechFile } from '../types/vlsi';
import {
  DEFAULT_PR_OPTIONS,
  PlacementStrategy,
  placeAndRouteSynthNetlist,
  RoutingStrategy,
  RowCountChoice,
  RowStyle,
  RTL_PRESETS,
  RtlSynthResult,
  synthesizeRtlToHierarchicalLayout,
} from '../engine/rtlSynthesizer';
import { exportGdsFile } from '../engine/gdsExporter';
import {
  isYosysAbortedError,
  yosysClient,
  type YosysStatusEvent,
} from '../engine/yosysClient';
import {
  analyzeMultiFileVerilogProject,
  extractMissingIncludeFromYosysError,
  isVerilogHeaderPath,
  MAX_PHYSICAL_LAYOUT_GATES,
  normalizeVerilogVirtualPath,
  parseVerilogBundle,
  serializeVerilogBundle,
  YOSYS_WASM_DOWNLOAD_INFO,
  type MultiFileVerilogAnalysis,
  type VerilogSanitizeReport,
  type VerilogSourceFile,
  type YosysSynthesisOutput,
} from '../engine/yosysCore';
import {
  buildRtlDesignReportHtml,
  buildRtlDesignReportMarkdown,
  computeRtlCellBreakdown,
} from '../engine/rtlDesignReport';

export interface RtlMacroEditTarget {
  cellId: string;
  cellName: string;
  instanceCount: number;
  rtlMeta: RtlMacroMeta;
}

interface RtlSynthModalProps {
  lang: Language;
  tech: TechFile;
  hasExistingCanvasContent?: boolean;
  editMacroTarget?: RtlMacroEditTarget | null;
  isGuideOpen?: boolean;
  onToggleGuide?: () => void;
  onApplySynthesizedLayout: (result: RtlSynthResult) => void;
  onInsertSynthesizedMacro?: (result: RtlSynthResult, sourceVerilog: string) => void;
  onUpdateMacroInPlace?: (
    targetCellId: string,
    result: RtlSynthResult,
    sourceVerilog: string
  ) => void;
  onClose: () => void;
}

type SynthEngineMode = 'yosys' | 'builtin';
type InspectorTab = 'netlist' | 'verilog' | 'log' | 'report' | 'lint';

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function createStarterVerilogForFile(fileName: string): string {
  const safeName = normalizeVerilogVirtualPath(fileName);
  if (isVerilogHeaderPath(safeName)) {
    return `// Header file: ${safeName}\n// Define shared macros or parameters here\n`;
  }
  const base = safeName.split('/').pop() ?? safeName;
  const stem =
    base
      .replace(/\.(sv|v|txt)$/i, '')
      .replace(/[^A-Za-z0-9_]/g, '_')
      .replace(/^([0-9])/, '_$1') || 'submod';
  return `// Verilog module: ${safeName}\nmodule ${stem} (\n  input  wire a,\n  output wire y\n);\n  assign y = a;\nendmodule\n`;
}

function buildInitialVerilogFiles(editMacroTarget: RtlMacroEditTarget | null): VerilogSourceFile[] {
  if (editMacroTarget?.rtlMeta.sourceVerilog) {
    return parseVerilogBundle(
      editMacroTarget.rtlMeta.sourceVerilog,
      `${editMacroTarget.cellName.toLowerCase()}.v`
    );
  }
  const p0 = RTL_PRESETS[0];
  if (p0.files && p0.files.length > 0) {
    return p0.files.map((f) => ({ ...f }));
  }
  return [{ name: `${p0.cellName.toLowerCase()}.v`, content: p0.code }];
}

export const RtlSynthModal: React.FC<RtlSynthModalProps> = ({
  lang,
  tech,
  hasExistingCanvasContent = false,
  editMacroTarget = null,
  isGuideOpen = false,
  onToggleGuide,
  onApplySynthesizedLayout,
  onInsertSynthesizedMacro,
  onUpdateMacroInPlace,
  onClose,
}) => {
  const [engineMode, setEngineMode] = useState<SynthEngineMode>(
    () => editMacroTarget?.rtlMeta.engine ?? 'yosys'
  );
  const [verilogFiles, setVerilogFiles] = useState<VerilogSourceFile[]>(() =>
    buildInitialVerilogFiles(editMacroTarget)
  );
  const [activeFileName, setActiveFileName] = useState<string>(
    () => buildInitialVerilogFiles(editMacroTarget)[0]?.name ?? 'top.v'
  );
  const [isAddingFile, setIsAddingFile] = useState(false);
  const [newFileNameDraft, setNewFileNameDraft] = useState('');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [customCellName, setCustomCellName] = useState<string>(
    () => editMacroTarget?.cellName ?? RTL_PRESETS[0].cellName
  );
  const [prOptions, setPrOptions] = useState<Required<RtlPlaceAndRouteOptions>>(() => ({
    ...DEFAULT_PR_OPTIONS,
    ...(editMacroTarget?.rtlMeta.prOptions ?? {}),
  }));
  const [activeTab, setActiveTab] = useState<InspectorTab>('netlist');
  const [copiedVerilog, setCopiedVerilog] = useState(false);
  const [showPrGuide, setShowPrGuide] = useState(false);
  const [showPresetsBar, setShowPresetsBar] = useState(
    () => (typeof window === 'undefined' ? true : window.innerWidth >= 1024)
  );
  const [mobilePane, setMobilePane] = useState<'editor' | 'inspector'>('editor');
  const [autoSanitize, setAutoSanitize] = useState(true);
  const [showSanitizedPreview, setShowSanitizedPreview] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  // Yosys WASM lazy worker state (never downloads until user clicks Synthesize)
  const [yosysStatus, setYosysStatus] = useState<YosysStatusEvent>(() =>
    yosysClient.getStatus()
  );
  const [wasmReady, setWasmReady] = useState<boolean>(() => yosysClient.isWasmLoaded());
  const [yosysOutput, setYosysOutput] = useState<YosysSynthesisOutput | null>(null);
  const [yosysSourceSnapshot, setYosysSourceSnapshot] = useState<string>('');
  const [yosysError, setYosysError] = useState<string | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState(false);

  const mountedRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const newFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeFile = useMemo<VerilogSourceFile>(
    () => verilogFiles.find((f) => f.name === activeFileName) ?? verilogFiles[0],
    [verilogFiles, activeFileName]
  );
  const code = activeFile?.content ?? '';

  const setCode = useCallback(
    (nextContent: string) => {
      const targetName = activeFile?.name ?? activeFileName;
      setVerilogFiles((prev) =>
        prev.map((f) => (f.name === targetName ? { ...f, content: nextContent } : f))
      );
    },
    [activeFile?.name, activeFileName]
  );

  const serializedSource = useMemo(
    () => serializeVerilogBundle(verilogFiles),
    [verilogFiles]
  );

  const projectSourceKey = useMemo(
    () =>
      `${autoSanitize ? '1' : '0'}|${verilogFiles
        .map((f) => `${f.name}:${f.content.trim()}`)
        .join('\u0000')}`,
    [autoSanitize, verilogFiles]
  );

  const requestAnimatedClose = useCallback(() => {
    const motionOff =
      document.documentElement.getAttribute('data-ui-motion') === 'off' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (motionOff) {
      onClose();
      return;
    }
    setIsClosing(true);
    window.setTimeout(() => {
      onClose();
    }, 170);
  }, [onClose]);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = yosysClient.subscribeStatus((ev) => {
      if (!mountedRef.current) return;
      setYosysStatus(ev);
      if (ev.state === 'ready') {
        setWasmReady(true);
      }
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isAddingFile) {
          e.preventDefault();
          setIsAddingFile(false);
          setNewFileNameDraft('');
          return;
        }
        e.preventDefault();
        requestAnimatedClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      mountedRef.current = false;
      unsub();
      window.removeEventListener('keydown', onKey);
    };
  }, [requestAnimatedClose, isAddingFile]);

  // Live pre-flight multi-file Verilog analyzer, `include resolver & sanitizer (< 1 ms on every edit!)
  const projectAnalysis = useMemo<MultiFileVerilogAnalysis>(
    () =>
      analyzeMultiFileVerilogProject(verilogFiles, {
        autoStrip: autoSanitize,
        customTopName: customCellName,
      }),
    [verilogFiles, autoSanitize, customCellName]
  );

  const liveSanitize: VerilogSanitizeReport = projectAnalysis.combinedReport;

  const uniqueMissingIncludes = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ display: string; normalized: string }> = [];
    for (const m of projectAnalysis.missingIncludes) {
      const key = m.normalizedPath.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ display: m.includePath, normalized: m.normalizedPath });
    }
    return out;
  }, [projectAnalysis.missingIncludes]);

  const includedFileSet = useMemo(
    () => new Set(projectAnalysis.includedFiles),
    [projectAnalysis.includedFiles]
  );

  const skippedTbFileSet = useMemo(
    () => new Set(projectAnalysis.skippedTestbenchFiles),
    [projectAnalysis.skippedTestbenchFiles]
  );

  const lintLinesMap = useMemo(() => {
    const map = new Map<number, 'ignored' | 'warning'>();
    const curName = activeFile?.name;
    for (const n of liveSanitize.notices) {
      if (n.file && curName && n.file !== curName) continue;
      const prev = map.get(n.line);
      if (n.action === 'warning' || !prev) {
        map.set(n.line, n.action);
      }
    }
    for (const inc of projectAnalysis.missingIncludes) {
      if (curName && inc.fromFile === curName) {
        map.set(inc.line, 'warning');
      }
    }
    return map;
  }, [liveSanitize.notices, projectAnalysis.missingIncludes, activeFile?.name]);

  const editorLineCount = useMemo(() => Math.max(20, code.split('\n').length), [code]);

  // Re-run P&R deterministically in <10 ms whenever Yosys output, PDK tech, cell name, or P&R strategy changes
  const yosysLayoutResult = useMemo<RtlSynthResult | null>(() => {
    if (!yosysOutput) return null;
    return placeAndRouteSynthNetlist(yosysOutput, tech, customCellName, {
      engine: 'yosys',
      yosysVersion: yosysOutput.yosysVersion,
      gateLevelVerilog: yosysOutput.gateLevelVerilog,
      yosysLog: yosysOutput.yosysLog,
      sequentialCellCount: yosysOutput.statSummary.sequentialCellCount,
      maxPhysicalGates: MAX_PHYSICAL_LAYOUT_GATES,
      prOptions,
    });
  }, [yosysOutput, tech, customCellName, prOptions]);

  // Instant 0-MB offline Boolean preview
  const builtinPreview = useMemo<{ result: RtlSynthResult | null; error: string | null }>(() => {
    if (engineMode !== 'builtin') return { result: null, error: null };
    try {
      const cleanSrc = autoSanitize ? liveSanitize.sanitizedVerilog : code;
      const result = synthesizeRtlToHierarchicalLayout(cleanSrc, tech, customCellName, prOptions);
      return { result, error: null };
    } catch (err) {
      return {
        result: null,
        error:
          err instanceof Error
            ? err.message
            : 'Syntax error — switch to Yosys WASM for full behavioral Verilog',
      };
    }
  }, [engineMode, autoSanitize, liveSanitize.sanitizedVerilog, code, tech, customCellName, prOptions]);

  const activeResult: RtlSynthResult | null =
    engineMode === 'yosys' ? yosysLayoutResult : builtinPreview.result;

  // Baseline Topological + Standard + Left-Edge reference for instant HPWL / Area delta comparison
  const baselineStats = useMemo(() => {
    const isBaseline =
      prOptions.placement === 'topological' &&
      prOptions.rowStyle === 'standard' &&
      prOptions.routing === 'left_edge';
    if (isBaseline || !activeResult || activeResult.maxGatesExceeded) return null;
    try {
      const baseOpts: RtlPlaceAndRouteOptions = {
        placement: 'topological',
        rowCount: prOptions.rowCount,
        rowStyle: 'standard',
        routing: 'left_edge',
      };
      const baseRes =
        engineMode === 'yosys' && yosysOutput
          ? placeAndRouteSynthNetlist(yosysOutput, tech, customCellName, {
              engine: 'yosys',
              maxPhysicalGates: MAX_PHYSICAL_LAYOUT_GATES,
              prOptions: baseOpts,
            })
          : synthesizeRtlToHierarchicalLayout(
              autoSanitize ? liveSanitize.sanitizedVerilog : code,
              tech,
              customCellName,
              baseOpts
            );
      return baseRes.stats;
    } catch {
      return null;
    }
  }, [
    prOptions.placement,
    prOptions.rowCount,
    prOptions.rowStyle,
    prOptions.routing,
    activeResult,
    engineMode,
    yosysOutput,
    autoSanitize,
    liveSanitize.sanitizedVerilog,
    code,
    tech,
    customCellName,
  ]);

  const hpwlDeltaPct = useMemo<number | null>(() => {
    if (!baselineStats || !activeResult || baselineStats.hpwlLambda <= 0) return null;
    return Math.round(
      ((activeResult.stats.hpwlLambda - baselineStats.hpwlLambda) / baselineStats.hpwlLambda) * 100
    );
  }, [baselineStats, activeResult]);

  const areaDeltaPct = useMemo<number | null>(() => {
    if (!baselineStats || !activeResult || baselineStats.dieAreaUm2 <= 0) return null;
    return Math.round(
      ((activeResult.stats.dieAreaUm2 - baselineStats.dieAreaUm2) / baselineStats.dieAreaUm2) * 100
    );
  }, [baselineStats, activeResult]);

  const activeError: string | null =
    engineMode === 'yosys' ? yosysError : builtinPreview.error;
  const missingIncludeInError = useMemo(
    () => (activeError ? extractMissingIncludeFromYosysError(activeError) : null),
    [activeError]
  );
  const isYosysStale =
    engineMode === 'yosys' &&
    yosysOutput !== null &&
    yosysSourceSnapshot !== projectSourceKey;
  const hasAnyCode = useMemo(
    () => verilogFiles.some((f) => f.content.trim().length > 0),
    [verilogFiles]
  );

  const handleRunYosys = useCallback(async () => {
    if (isSynthesizing || !hasAnyCode) return;
    setIsSynthesizing(true);
    setYosysError(null);
    try {
      const out = await yosysClient.synthesize(code, customCellName, {
        autoSanitize,
        files: verilogFiles,
      });
      if (!mountedRef.current) return;
      setYosysOutput(out);
      setYosysSourceSnapshot(projectSourceKey);
      setWasmReady(true);
      if (out.gates.length > MAX_PHYSICAL_LAYOUT_GATES) {
        setActiveTab('verilog');
      } else if (activeTab === 'lint') {
        setActiveTab('netlist');
      }
      setMobilePane('inspector');
    } catch (err) {
      if (!mountedRef.current) return;
      if (isYosysAbortedError(err)) {
        setYosysError(null);
      } else {
        setYosysError(err instanceof Error ? err.message : String(err));
        setYosysOutput(null);
      }
    } finally {
      if (mountedRef.current) {
        setIsSynthesizing(false);
      }
    }
  }, [
    code,
    verilogFiles,
    projectSourceKey,
    hasAnyCode,
    customCellName,
    autoSanitize,
    isSynthesizing,
    activeTab,
  ]);

  const handleCancelYosys = useCallback(() => {
    yosysClient.abort();
    setIsSynthesizing(false);
  }, []);

  const handleCreateOrFocusFile = useCallback(
    (rawName: string, starterContent?: string) => {
      const trimmed = rawName.trim();
      if (!trimmed) return;
      const withExt = /\.[A-Za-z0-9]+$/.test(trimmed) ? trimmed : `${trimmed}.v`;
      const normName = normalizeVerilogVirtualPath(withExt);
      const existing = verilogFiles.find(
        (f) => f.name.toLowerCase() === normName.toLowerCase()
      );
      if (existing) {
        setActiveFileName(existing.name);
        setMobilePane('editor');
        window.requestAnimationFrame(() => editorRef.current?.focus());
        return;
      }
      const nextFile: VerilogSourceFile = {
        name: normName,
        content: starterContent ?? createStarterVerilogForFile(normName),
      };
      setVerilogFiles((prev) => [...prev, nextFile]);
      setActiveFileName(normName);
      setEngineMode('yosys');
      setYosysError(null);
      setMobilePane('editor');
      window.requestAnimationFrame(() => editorRef.current?.focus());
    },
    [verilogFiles]
  );

  const handleCloseFile = useCallback(
    (fileName: string) => {
      setVerilogFiles((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((f) => f.name === fileName);
        if (idx < 0) return prev;
        const next = prev.filter((f) => f.name !== fileName);
        if (activeFileName === fileName) {
          const fallback = next[Math.max(0, idx - 1)] ?? next[0];
          if (fallback) setActiveFileName(fallback.name);
        }
        return next;
      });
      setYosysError(null);
    },
    [activeFileName]
  );

  const handleCommitNewFile = useCallback(() => {
    const trimmed = newFileNameDraft.trim();
    if (trimmed) {
      handleCreateOrFocusFile(trimmed);
    }
    setIsAddingFile(false);
    setNewFileNameDraft('');
  }, [newFileNameDraft, handleCreateOrFocusFile]);

  const handleLoadVerilogFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    try {
      const loaded: VerilogSourceFile[] = await Promise.all(
        list.map(async (f) => ({
          name: normalizeVerilogVirtualPath(
            (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
          ),
          content: await f.text(),
        }))
      );
      if (loaded.length === 0) return;

      let nextFiles: VerilogSourceFile[];
      let focusName = loaded[0].name;

      if (loaded.length > 1) {
        // Multi-file selection or multi-file drop replaces current tabs with the uploaded project
        nextFiles = loaded;
      } else {
        // Single file upload: smart-merge if it satisfies a missing `include OR project already has multiple tabs
        const incoming = loaded[0];
        const incBase = (incoming.name.split('/').pop() ?? incoming.name).toLowerCase();
        const matchesMissing = projectAnalysis.missingIncludes.some((m) => {
          const mBase = (m.normalizedPath.split('/').pop() ?? m.normalizedPath).toLowerCase();
          return (
            m.normalizedPath.toLowerCase() === incoming.name.toLowerCase() ||
            mBase === incBase
          );
        });
        const existingIdx = verilogFiles.findIndex(
          (f) => f.name.toLowerCase() === incoming.name.toLowerCase()
        );
        if (matchesMissing || verilogFiles.length > 1) {
          if (existingIdx >= 0) {
            nextFiles = verilogFiles.map((f, i) =>
              i === existingIdx ? { ...f, content: incoming.content } : f
            );
            focusName = verilogFiles[existingIdx].name;
          } else {
            nextFiles = [...verilogFiles, incoming];
            focusName = incoming.name;
          }
        } else {
          nextFiles = [incoming];
          focusName = incoming.name;
        }
      }

      const nextAnalysis = analyzeMultiFileVerilogProject(nextFiles, { autoStrip: true });
      if (loaded.length > 1 && nextAnalysis.entryFiles.length > 0) {
        focusName = nextAnalysis.entryFiles[0];
      }

      setVerilogFiles(nextFiles);
      setActiveFileName(focusName);
      setEngineMode('yosys');
      setYosysError(null);
      setMobilePane('editor');

      if (!editMacroTarget) {
        if (nextAnalysis.detectedTopModule) {
          setCustomCellName(nextAnalysis.detectedTopModule.toUpperCase());
        } else {
          const base = focusName
            .split('/')
            .pop()
            ?.replace(/\.(sv|v|vh|svh|txt)$/i, '')
            .replace(/[^A-Za-z0-9_]/g, '_');
          if (base) setCustomCellName(base.toUpperCase());
        }
      }
    } catch {
      // ignore read failure
    }
  };

  const handleDownloadDirectGds = () => {
    if (!activeResult || activeResult.maxGatesExceeded || activeResult.instances.length === 0) {
      return;
    }
    const r = activeResult;
    const exp = exportGdsFile(
      r.topCellName,
      r.boxes,
      r.labels,
      tech,
      r.instances,
      r.cellLibrary
    );
    const blob = new Blob([exp.bytes.buffer as ArrayBuffer], {
      type: 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exp.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadGateVerilog = () => {
    if (!activeResult?.gateLevelVerilog) return;
    const blob = new Blob([activeResult.gateLevelVerilog], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeResult.topCellName.toLowerCase()}_gates.v`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyGateVerilog = async () => {
    if (!activeResult?.gateLevelVerilog) return;
    try {
      await navigator.clipboard.writeText(activeResult.gateLevelVerilog);
      setCopiedVerilog(true);
      window.setTimeout(() => setCopiedVerilog(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  const handlePrintDesignReport = () => {
    if (!activeResult) return;
    const html = buildRtlDesignReportHtml({
      result: activeResult,
      tech,
      sourceVerilog: serializedSource,
      lang,
      elapsedMs: activeResult.engine === 'yosys' ? yosysOutput?.elapsedMs : null,
      hpwlDeltaPct,
      areaDeltaPct,
    });
    const win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      return;
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeResult.topCellName.toLowerCase()}_design_report.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadMarkdownReport = () => {
    if (!activeResult) return;
    const md = buildRtlDesignReportMarkdown({
      result: activeResult,
      tech,
      sourceVerilog: serializedSource,
      lang,
      elapsedMs: activeResult.engine === 'yosys' ? yosysOutput?.elapsedMs : null,
      hpwlDeltaPct,
      areaDeltaPct,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeResult.topCellName.toLowerCase()}_design_report.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const verilogPresets = useMemo(
    () => RTL_PRESETS.filter((p) => p.category === 'verilog'),
    []
  );
  const booleanPresets = useMemo(
    () => RTL_PRESETS.filter((p) => p.category === 'boolean'),
    []
  );

  const canPlaceLayout = Boolean(
    activeResult &&
      !activeResult.maxGatesExceeded &&
      activeResult.instances.length > 0 &&
      !isSynthesizing
  );
  const needsYosysRun = engineMode === 'yosys' && (!yosysOutput || isYosysStale);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="RTL to GDSII Synthesis Workbench"
      data-testid="rtl-synth-studio"
      className={`fixed inset-0 z-50 bg-slate-950 flex flex-col overflow-hidden text-xs text-slate-200 vlsi-safe-bottom ${
        isClosing ? 'vlsi-fullscreen-exit' : 'vlsi-fullscreen-in'
      }`}
    >
      {/* ==================== FULL-WIDTH PRECISION IDE TOP BAR ==================== */}
      <header className="px-2.5 sm:px-4 py-1.5 sm:py-2 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap shrink-0">
        {/* Left: Studio Identity + Top Cell + PDK */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
            <Cpu className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <h1 className="text-[13px] sm:text-sm font-bold text-white leading-tight whitespace-nowrap">
                {lang === 'en' ? 'RTL → GDSII' : 'RTL → GDSII'}
                <span className="hidden sm:inline">
                  {lang === 'en' ? ' Studio' : ' Stüdyosu'}
                </span>
              </h1>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-emerald-300 border border-slate-700 font-mono font-semibold hidden sm:inline">
                Yosys {YOSYS_WASM_DOWNLOAD_INFO.yosysVersion} · {YOSYS_WASM_DOWNLOAD_INFO.license}
              </span>
              <div className="flex items-center gap-1">
                <span className="hidden sm:inline text-[11px] text-slate-400 font-mono">TOP:</span>
                <input
                  type="text"
                  aria-label={lang === 'en' ? 'Top Cell Name' : 'Üst Hücre Adı'}
                  value={customCellName}
                  onChange={(e) => setCustomCellName(e.target.value)}
                  className="w-24 sm:w-36 bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-md px-1.5 sm:px-2 py-0.5 font-mono text-[11px] text-cyan-300 focus:outline-none"
                  placeholder="TOP_CELL"
                />
              </div>
              <span className="hidden 2xl:inline text-[11px] font-mono text-slate-400 tabular-nums">
                {tech.name}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Engine Switch + Primary Actions + Return to Layout */}
        <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap w-full sm:w-auto justify-between sm:justify-end">
          <div
            role="group"
            aria-label={lang === 'en' ? 'Synthesis Engine' : 'Sentez Motoru'}
            className="vlsi-tool-group inline-flex items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 gap-0.5"
          >
            <button
              type="button"
              onClick={() => setEngineMode('yosys')}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 sm:gap-1.5 transition cursor-pointer ${
                engineMode === 'yosys'
                  ? 'bg-slate-800 text-white border border-emerald-500/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 text-emerald-400" />
              <span>Yosys</span>
              <span className="hidden sm:inline">WASM</span>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums hidden md:inline">
                {wasmReady ? (lang === 'en' ? '· Ready' : '· Hazır') : `· ${YOSYS_WASM_DOWNLOAD_INFO.gzipMb}MB`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEngineMode('builtin');
                setActiveTab('netlist');
              }}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 sm:gap-1.5 transition cursor-pointer ${
                engineMode === 'builtin'
                  ? 'bg-slate-800 text-white border border-sky-500/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-sky-400" />
              <span>Boolean</span>
              <span className="hidden sm:inline">(0MB)</span>
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadDirectGds}
              disabled={!canPlaceLayout}
              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/85 text-[11px] text-slate-100 font-semibold flex items-center gap-1 transition cursor-pointer"
              title={lang === 'en' ? 'Export binary GDSII (.gds)' : 'İkili GDSII (.gds) indir'}
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">.gds</span>
            </button>

            <button
              type="button"
              data-testid="rtl-footer-report-btn"
              onClick={handlePrintDesignReport}
              disabled={!activeResult}
              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/85 text-[11px] text-slate-100 font-semibold flex items-center gap-1.5 transition cursor-pointer"
              title={
                lang === 'en'
                  ? 'Open Printable / PDF Synthesis & Place-and-Route Design Report'
                  : 'Yazdırılabilir / PDF Sentez ve P&R Tasarım Raporunu Aç'
              }
            >
              <FileText className="w-3.5 h-3.5 text-slate-300" />
              <span className="hidden md:inline">{lang === 'en' ? 'Report' : 'Rapor'}</span>
            </button>

            {onToggleGuide && (
              <button
                type="button"
                data-testid="rtl-header-guide-btn"
                aria-pressed={isGuideOpen}
                onClick={onToggleGuide}
                className={`px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                  isGuideOpen
                    ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                    : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700/85 text-slate-100'
                }`}
                title={
                  lang === 'en'
                    ? 'Toggle Step-by-Step Workflow Guide'
                    : 'Adım Adım Çalışma Rehberini Aç / Kapat'
                }
              >
                <Compass className={`w-3.5 h-3.5 ${isGuideOpen ? 'text-sky-300' : 'text-sky-400'}`} />
                <span className="hidden md:inline">{lang === 'en' ? 'Guide' : 'Rehber'}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="rtl-back-to-layout-btn"
              onClick={requestAnimatedClose}
              className="px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 border border-sky-500/50 text-[11px] text-white font-semibold flex items-center gap-1 sm:gap-1.5 transition shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="sm:hidden">{lang === 'en' ? 'Layout' : 'Serim'}</span>
              <span className="hidden sm:inline">
                {lang === 'en' ? 'Switch to Layout View' : 'Serim Görünümüne Dön'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* ==================== STATUS BANNERS (MACRO RE-SPIN / DOWNLOAD / PROGRESS) ==================== */}
      {(editMacroTarget || (engineMode === 'yosys' && !wasmReady && !isSynthesizing) || isSynthesizing) && (
        <div className="px-4 py-2 bg-slate-900/90 border-b border-slate-800 space-y-2 shrink-0">
          {editMacroTarget && (
            <div className="rounded-lg bg-slate-950 border border-emerald-500/45 px-3 py-2 flex items-start gap-2.5">
              <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-300 leading-relaxed">
                <span className="font-semibold text-emerald-200 font-mono">
                  {lang === 'en'
                    ? `Macro Re-Spin: ${editMacroTarget.cellName} (${editMacroTarget.instanceCount} instance${editMacroTarget.instanceCount > 1 ? 's' : ''} on chip)`
                    : `Makro Yeniden Sentez (ECO): ${editMacroTarget.cellName} (çipte ${editMacroTarget.instanceCount} örnek)`}
                </span>
                {' — '}
                {lang === 'en'
                  ? 'Edit your Verilog below and synthesize; updating in place replaces only this macro while keeping the rest of the chip fixed.'
                  : 'Aşağıda Verilog kodunu düzenleyip sentezleyin; yerinde güncelleme çipin geri kalanını sabit tutarak yalnızca bu makroyu günceller.'}
              </div>
            </div>
          )}

          {engineMode === 'yosys' && !wasmReady && !isSynthesizing && (
            <div className="rounded-lg bg-slate-950 border border-amber-500/40 px-2.5 sm:px-3 py-1.5 sm:py-2 flex items-start gap-2">
              <HardDriveDownload className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-[11px] sm:text-xs text-slate-300 leading-snug sm:leading-relaxed">
                <span className="font-semibold text-amber-200">
                  {lang === 'en'
                    ? `One-time WASM download (~${YOSYS_WASM_DOWNLOAD_INFO.gzipMb} MB): `
                    : `Tek seferlik WASM indirmesi (~${YOSYS_WASM_DOWNLOAD_INFO.gzipMb} MB): `}
                </span>
                <span>
                  {lang === 'en'
                    ? 'Yosys 0.57 (ISC) loads on Synthesize and caches locally.'
                    : 'Yosys 0.57 (ISC) Sentezle’ye basınca iner ve önbelleğe alınır.'}
                </span>
                <span className="hidden sm:inline">
                  {lang === 'en'
                    ? ` (~${YOSYS_WASM_DOWNLOAD_INFO.rawMb.toFixed(0)} MB raw · subsequent runs ~1 s.)`
                    : ` (~${YOSYS_WASM_DOWNLOAD_INFO.rawMb.toFixed(0)} MB ham · sonraki sentezler ~1 sn.)`}
                </span>
              </div>
            </div>
          )}

          {isSynthesizing && (
            <div className="rounded-lg bg-slate-950 border border-sky-500/45 px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
                  <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                  <span>
                    {yosysStatus.state === 'loading'
                      ? lang === 'en'
                        ? 'Downloading & compiling Yosys WASM runtime...'
                        : 'Yosys WASM motoru indiriliyor ve derleniyor...'
                      : lang === 'en'
                        ? 'Running Yosys synthesis & ABC technology mapping...'
                        : 'Yosys sentezi ve ABC teknoloji haritalama çalışıyor...'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs text-sky-300 font-bold tabular-nums">
                    {yosysStatus.pct}%
                    {yosysStatus.state === 'loading' &&
                    yosysStatus.totalBytes &&
                    yosysStatus.loadedBytes !== undefined
                      ? ` (${formatMb(yosysStatus.loadedBytes)} / ${formatMb(yosysStatus.totalBytes)} MB)`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelYosys}
                    className="px-2.5 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                  >
                    {lang === 'en' ? 'Cancel' : 'İptal'}
                  </button>
                </div>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-[width] duration-150"
                  style={{ width: `${Math.max(4, Math.min(100, yosysStatus.pct))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== MOBILE / COMPACT PANE SWITCHER (< lg) ==================== */}
      <div
        role="tablist"
        aria-label={lang === 'en' ? 'RTL Studio Views' : 'RTL Stüdyo Görünümleri'}
        className="lg:hidden px-3 bg-slate-950 border-b border-slate-800 flex items-center gap-4 shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'editor'}
          data-testid="rtl-mobile-tab-editor"
          onClick={() => setMobilePane('editor')}
          className={`py-2 text-xs font-semibold border-b-2 -mb-px flex items-center gap-1.5 transition cursor-pointer ${
            mobilePane === 'editor'
              ? 'border-emerald-400 text-white'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <FileCode2 className="w-3.5 h-3.5" />
          <span>{lang === 'en' ? 'Verilog Editor' : 'Verilog Editörü'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'inspector'}
          data-testid="rtl-mobile-tab-inspector"
          onClick={() => setMobilePane('inspector')}
          className={`py-2 text-xs font-semibold border-b-2 -mb-px flex items-center gap-1.5 transition cursor-pointer ${
            mobilePane === 'inspector'
              ? 'border-emerald-400 text-white'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{lang === 'en' ? 'P&R & Output' : 'P&R & Çıktı'}</span>
          {activeResult && (
            <span className="font-mono text-[10.5px] text-emerald-300 tabular-nums">
              {activeResult.stats.mosfetCount}M
            </span>
          )}
        </button>
      </div>

      {/* ==================== MAIN FULL-HEIGHT SPLIT IDE WORKSPACE ==================== */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT PANE: Presets + File Tabs + Pre-Flight Sanitizer + Full-Height Line-Numbered Verilog Editor */}
        <section
          aria-label={lang === 'en' ? 'Verilog RTL Editor' : 'Verilog RTL Editörü'}
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
              if (!isDraggingFiles) setIsDraggingFiles(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsDraggingFiles(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFiles(false);
            if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
              void handleLoadVerilogFiles(e.dataTransfer.files);
            }
          }}
          className={`${
            mobilePane === 'editor' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none lg:w-[52%] min-h-0 flex-col border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950 overflow-hidden relative`}
        >
          {isDraggingFiles && (
            <div className="absolute inset-0 z-20 bg-slate-950/90 border-2 border-dashed border-sky-400 flex items-center justify-center pointer-events-none">
              <div className="px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-2">
                <Upload className="w-4 h-4 text-slate-300" />
                <span>
                  {lang === 'en'
                    ? 'Drop .v / .sv / .vh files to add to RTL workspace'
                    : 'RTL çalışma alanına eklemek için .v / .sv / .vh dosyalarını bırakın'}
                </span>
              </div>
            </div>
          )}

          {/* Presets & File Toolbar */}
          <div className="px-3.5 py-2 bg-slate-900/75 border-b border-slate-800 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowPresetsBar((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                <span>{lang === 'en' ? 'Verilog / RTL Source & Presets' : 'Verilog / RTL Kaynak & Örnekler'}</span>
                {showPresetsBar ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".v,.sv,.vh,.svh,.txt"
                  className="hidden"
                  onChange={(e) => {
                    void handleLoadVerilogFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  data-testid="rtl-open-verilog-btn"
                  onClick={() => fileInputRef.current?.click()}
                  title={
                    lang === 'en'
                      ? 'Open one or more Verilog / header files (.v, .sv, .vh)'
                      : 'Bir veya daha fazla Verilog / başlık dosyası aç (.v, .sv, .vh)'
                  }
                  className="px-2 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-[11px] font-semibold text-slate-200 flex items-center gap-1 transition cursor-pointer"
                >
                  <Upload className="w-3 h-3 text-slate-400" />
                  <span>{lang === 'en' ? 'Open .v (Multi)' : '.v Aç (Çoklu)'}</span>
                </button>

                <button
                  type="button"
                  data-testid="rtl-auto-sanitize-toggle"
                  aria-pressed={autoSanitize}
                  onClick={() => setAutoSanitize((v) => !v)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer ${
                    autoSanitize
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                      : 'bg-slate-800/85 border-slate-700/85 text-slate-400 hover:text-slate-200'
                  }`}
                  title={
                    lang === 'en'
                      ? 'Automatically ignore simulation-only $display, $finish, initial blocks, #delays, and 0-port testbenches before Yosys synthesis'
                      : 'Sentez öncesi simülasyona özel $display, $finish, initial, #gecikme ve 0-portlu testbench bloklarını otomatik yoksay'
                  }
                >
                  <Filter className="w-3 h-3" />
                  <span>
                    {lang === 'en'
                      ? `Auto-Ignore Sim: ${autoSanitize ? 'ON' : 'OFF'}`
                      : `Sim Bloklarını Yoksay: ${autoSanitize ? 'AÇIK' : 'KAPALI'}`}
                  </span>
                </button>
              </div>
            </div>

            {showPresetsBar && (
              <div className="space-y-1.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[11px] font-semibold text-slate-400 mr-1">Verilog:</span>
                  {verilogPresets.map((p) => {
                    const isAct = p.files
                      ? verilogFiles.length === p.files.length &&
                        p.files.every(
                          (pf, i) =>
                            verilogFiles[i]?.name === pf.name &&
                            verilogFiles[i]?.content.trim() === pf.content.trim()
                        )
                      : verilogFiles.length === 1 && code.trim() === p.code.trim();
                    return (
                      <button
                        type="button"
                        key={p.id}
                        data-testid={`rtl-preset-${p.id}`}
                        onClick={() => {
                          const nextFiles: VerilogSourceFile[] = p.files
                            ? p.files.map((f) => ({ ...f }))
                            : [{ name: `${p.cellName.toLowerCase()}.v`, content: p.code }];
                          setVerilogFiles(nextFiles);
                          setActiveFileName(nextFiles[0].name);
                          setCustomCellName(p.cellName);
                          setEngineMode('yosys');
                          setYosysError(null);
                        }}
                        className={`px-2 py-1 rounded-md border text-[11px] font-semibold transition cursor-pointer ${
                          isAct
                            ? 'bg-emerald-600/20 border-emerald-400/70 text-emerald-200'
                            : 'bg-slate-800/85 border-slate-700/85 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        {lang === 'en' ? p.enTitle : p.trTitle}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[11px] font-semibold text-slate-400 mr-1">
                    {lang === 'en' ? 'Boolean:' : 'Boolean:'}
                  </span>
                  {booleanPresets.map((p) => {
                    const isAct = verilogFiles.length === 1 && code.trim() === p.code.trim();
                    return (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => {
                          const fName = `${p.cellName.toLowerCase()}.v`;
                          setVerilogFiles([{ name: fName, content: p.code }]);
                          setActiveFileName(fName);
                          setCustomCellName(p.cellName);
                          setYosysError(null);
                        }}
                        className={`px-2 py-1 rounded-md border text-[11px] font-semibold transition cursor-pointer ${
                          isAct
                            ? 'bg-sky-600/20 border-sky-400/70 text-sky-200'
                            : 'bg-slate-800/85 border-slate-700/85 text-slate-300 hover:bg-slate-700 hover:text-white'
                        }`}
                      >
                        {lang === 'en' ? p.enTitle : p.trTitle}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Monochrome CAD Multi-File Tab Strip (`top.v | alu.v | defs.vh | +`) */}
          <div
            role="tablist"
            aria-label={lang === 'en' ? 'Verilog Project Files' : 'Verilog Proje Dosyaları'}
            data-testid="rtl-file-tabs"
            className="bg-slate-900/90 border-b border-slate-800 flex items-stretch overflow-x-auto vlsi-no-scrollbar shrink-0"
          >
            {verilogFiles.map((f) => {
              const isAct = f.name === activeFile?.name;
              const isInc = includedFileSet.has(f.name);
              const isSkippedTb = skippedTbFileSet.has(f.name);
              const hasMissingInTab = projectAnalysis.missingIncludes.some(
                (m) => m.fromFile === f.name
              );
              return (
                <div
                  key={f.name}
                  className={`flex items-center border-r border-slate-800/90 border-b-2 -mb-px shrink-0 transition ${
                    isAct
                      ? 'bg-slate-950 border-b-emerald-400 text-white'
                      : 'bg-transparent border-b-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/45'
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isAct}
                    data-testid={`rtl-file-tab-${f.name}`}
                    onClick={() => setActiveFileName(f.name)}
                    className="pl-2.5 pr-2 py-1.5 font-mono text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <span>{f.name}</span>
                    {verilogFiles.length > 1 && isSkippedTb && (
                      <span className="text-[11px] text-slate-500">tb</span>
                    )}
                    {verilogFiles.length > 1 && !isSkippedTb && isInc && (
                      <span className="text-[11px] text-slate-500">inc</span>
                    )}
                    {hasMissingInTab && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                        title={lang === 'en' ? 'Unresolved `include' : 'Eksik `include'}
                      />
                    )}
                  </button>
                  {verilogFiles.length > 1 && (
                    <button
                      type="button"
                      aria-label={lang === 'en' ? `Close ${f.name}` : `${f.name} dosyasını kapat`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseFile(f.name);
                      }}
                      className="pr-2 pl-0.5 py-1.5 text-slate-500 hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {isAddingFile ? (
              <div className="flex items-center px-2 py-1 gap-1 shrink-0 bg-slate-950 border-r border-slate-800">
                <input
                  ref={newFileInputRef}
                  type="text"
                  data-testid="rtl-new-file-input"
                  value={newFileNameDraft}
                  onChange={(e) => setNewFileNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCommitNewFile();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsAddingFile(false);
                      setNewFileNameDraft('');
                    }
                  }}
                  onBlur={handleCommitNewFile}
                  placeholder="alu.v"
                  aria-label={lang === 'en' ? 'New Verilog filename' : 'Yeni Verilog dosya adı'}
                  className="w-28 bg-slate-900 border border-slate-700 focus:border-sky-500 rounded px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:outline-none"
                />
              </div>
            ) : (
              <button
                type="button"
                data-testid="rtl-add-file-btn"
                onClick={() => {
                  setIsAddingFile(true);
                  setNewFileNameDraft('');
                  window.requestAnimationFrame(() => newFileInputRef.current?.focus());
                }}
                title={
                  lang === 'en'
                    ? 'Add another Verilog / header file (`include or submodule)'
                    : 'Yeni Verilog / başlık dosyası ekle (`include veya alt modül)'
                }
                className="px-2.5 py-1.5 text-[11px] font-mono text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 flex items-center gap-1 shrink-0 cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {lang === 'en' ? 'Add file' : 'Dosya ekle'}
                </span>
              </button>
            )}

            {verilogFiles.length === 1 && !isAddingFile && (
              <span className="hidden sm:inline-flex items-center ml-auto pr-3 text-[11px] font-mono text-slate-500 whitespace-nowrap select-none">
                {lang === 'en'
                  ? 'Multi-file & `include · Drop .v/.vh'
                  : 'Çoklu .v & `include · Sürükle-bırak'}
              </span>
            )}
          </div>

          {/* Live Missing `include Quick-Add Strip */}
          {uniqueMissingIncludes.length > 0 && (
            <div
              data-testid="rtl-missing-include-banner"
              className="px-3.5 py-1.5 bg-amber-950/35 border-b border-amber-500/40 flex items-center justify-between gap-2 flex-wrap shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0 text-[11px] text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">
                  {lang === 'en' ? 'Missing `include:' : 'Eksik `include:'}{' '}
                  <span className="font-mono font-semibold">
                    {uniqueMissingIncludes.map((m) => m.display).join(', ')}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                {uniqueMissingIncludes.slice(0, 3).map((m) => (
                  <button
                    key={m.normalized}
                    type="button"
                    data-testid={`rtl-quick-add-include-${m.normalized}`}
                    onClick={() => handleCreateOrFocusFile(m.normalized)}
                    className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono text-[11px] font-semibold text-slate-100 flex items-center gap-1 cursor-pointer transition"
                  >
                    <Plus className="w-3 h-3 text-slate-300" />
                    <span>{m.display}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer transition"
                >
                  {lang === 'en' ? 'Load .v' : '.v Yükle'}
                </button>
              </div>
            </div>
          )}

          {/* Live Pre-Flight Non-Synthesizable Sanitizer Strip */}
          {liveSanitize.notices.length > 0 && (
            <div
              data-testid="rtl-sanitize-banner"
              className={`px-3.5 py-2 border-b flex items-center justify-between gap-2 flex-wrap shrink-0 ${
                liveSanitize.warningCount > 0
                  ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                  : 'bg-sky-950/35 border-sky-500/40 text-sky-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    liveSanitize.warningCount > 0 ? 'text-amber-400' : 'text-sky-400'
                  }`}
                />
                <span className="truncate">
                  {lang === 'en'
                    ? `${liveSanitize.ignoredCount} simulation-only construct(s) auto-ignored${
                        liveSanitize.warningCount > 0
                          ? ` · ${liveSanitize.warningCount} non-synthesizable warning(s)`
                          : ''
                      } ($display / initial / #delay / tb)`
                    : `${liveSanitize.ignoredCount} simülasyona özel ifade otomatik yoksayıldı${
                        liveSanitize.warningCount > 0
                          ? ` · ${liveSanitize.warningCount} sentezlenemez uyarısı`
                          : ''
                      } ($display / initial / #gecikme / tb)`}
                </span>
              </div>
              <button
                type="button"
                data-testid="rtl-view-lint-btn"
                onClick={() => {
                  setActiveTab('lint');
                  setMobilePane('inspector');
                }}
                className="px-2 py-0.5 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-100 shrink-0 cursor-pointer"
              >
                {lang === 'en'
                  ? `Inspect (${liveSanitize.notices.length})`
                  : `İncele (${liveSanitize.notices.length})`}
              </button>
            </div>
          )}

          {/* Full-Height Line-Numbered Verilog Code Editor */}
          <div className="flex-1 min-h-0 flex overflow-hidden bg-slate-950 relative">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-11 py-3 bg-slate-900/60 border-r border-slate-800/90 text-right font-mono text-xs leading-6 text-slate-500 select-none overflow-hidden shrink-0 tabular-nums"
            >
              {Array.from({ length: editorLineCount }, (_, idx) => {
                const ln = idx + 1;
                const badge = lintLinesMap.get(ln);
                return (
                  <div
                    key={ln}
                    className={`px-2 ${
                      badge === 'warning'
                        ? 'text-amber-300 bg-amber-500/15 font-bold'
                        : badge === 'ignored'
                          ? 'text-sky-300 bg-sky-500/10'
                          : ''
                    }`}
                  >
                    {ln}
                  </div>
                );
              })}
            </div>
            <textarea
              ref={editorRef}
              id="rtl-verilog-editor"
              data-testid="rtl-verilog-editor"
              value={code}
              onScroll={(e) => {
                if (gutterRef.current) {
                  gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              onChange={(e) => {
                const next = e.target.value;
                setCode(next);
                if (!editMacroTarget) {
                  const targetName = activeFile?.name ?? activeFileName;
                  const nextFiles = verilogFiles.map((f) =>
                    f.name === targetName ? { ...f, content: next } : f
                  );
                  const rep = analyzeMultiFileVerilogProject(nextFiles, { autoStrip: true });
                  if (rep.detectedTopModule) {
                    setCustomCellName(rep.detectedTopModule.toUpperCase());
                  } else if (verilogFiles.length === 1) {
                    const m = next.match(/^\s*module\s+([A-Za-z_][A-Za-z0-9_]*)\b/m);
                    if (m) setCustomCellName(m[1].toUpperCase());
                  }
                }
              }}
              onKeyDown={(e) => {
                if (engineMode === 'yosys' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleRunYosys();
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const s = el.selectionStart;
                  const en = el.selectionEnd;
                  const updated = `${code.slice(0, s)}  ${code.slice(en)}`;
                  setCode(updated);
                  window.requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = s + 2;
                  });
                }
              }}
              spellCheck={false}
              className="flex-1 h-full bg-slate-950 py-3 px-3.5 font-mono text-xs text-emerald-300 focus:outline-none leading-6 resize-none whitespace-pre overflow-auto"
              placeholder="module top(input a, input b, output y); assign y = ~(a & b); endmodule"
            />
          </div>

          {/* Editor Status Strip */}
          <div className="px-3.5 py-1.5 bg-slate-900/80 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-400 shrink-0">
            <span className="truncate">
              {engineMode === 'yosys'
                ? lang === 'en'
                  ? `${verilogFiles.length} file${verilogFiles.length > 1 ? 's' : ''} · \`include & multi-module · Drop .v/.vh files · Ctrl+Enter`
                  : `${verilogFiles.length} dosya · \`include & çoklu modül · .v/.vh sürükle-bırak · Ctrl+Enter`
                : lang === 'en'
                  ? 'Offline Boolean: ~ (NOT), & (AND), | (OR), ^ (XOR), ~& (NAND), ~| (NOR)'
                  : 'Çevrimdışı Boolean: ~ (NOT), & (AND), | (OR), ^ (XOR), ~& (NAND), ~| (NOR)'}
            </span>
            <span className="font-mono tabular-nums shrink-0 text-slate-300">
              {uniqueMissingIncludes.length > 0 ? (
                <span className="text-amber-300">
                  {uniqueMissingIncludes.length}{' '}
                  {lang === 'en' ? 'missing `include' : 'eksik `include'}
                </span>
              ) : liveSanitize.notices.length === 0 ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Synth Clean' : 'Senteze Uygun'}</span>
                </span>
              ) : (
                <span className="text-amber-300">
                  {liveSanitize.notices.length} {lang === 'en' ? 'lint note(s)' : 'uyarı'}
                </span>
              )}
            </span>
          </div>
        </section>

        {/* RIGHT PANE: Place & Route Controls + Full-Height Synthesis Inspector */}
        <section
          aria-label={lang === 'en' ? 'Synthesis and Place-and-Route Inspector' : 'Sentez ve P&R İnceleyici'}
          className={`${
            mobilePane === 'inspector' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none lg:w-[48%] min-h-0 flex-col bg-slate-900/50 overflow-y-auto lg:overflow-hidden`}
        >
          {/* Compact Place & Route Strategy Bar */}
          <div className="px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>
                  {lang === 'en'
                    ? 'Place & Route Strategy (Instant Re-Layout)'
                    : 'Yerleşim & Yönlendirme Stratejisi (Anında P&R)'}
                </span>
              </div>
              <button
                type="button"
                data-testid="rtl-pr-guide-toggle"
                aria-expanded={showPrGuide}
                onClick={() => setShowPrGuide((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold transition cursor-pointer ${
                  showPrGuide
                    ? 'bg-sky-700 border-sky-500 text-white'
                    : 'bg-slate-950 hover:bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'en' ? 'What do these mean?' : 'Bunlar nedir?'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {/* 1. Placement */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">
                  {lang === 'en' ? 'Placement' : 'Yerleşim'}
                </div>
                <div
                  role="group"
                  aria-label={lang === 'en' ? 'Placement Strategy' : 'Yerleşim Stratejisi'}
                  className="inline-flex w-full items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 gap-0.5"
                >
                  {(
                    [
                      { id: 'topological' as PlacementStrategy, en: 'Topo', tr: 'Topo' },
                      { id: 'barycenter' as PlacementStrategy, en: 'Barycenter', tr: 'Barycenter' },
                      { id: 'annealing' as PlacementStrategy, en: 'Annealing', tr: 'Annealing' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPrOptions((prev) => ({ ...prev, placement: opt.id }))}
                      className={`flex-1 px-1.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                        prOptions.placement === opt.id
                          ? 'bg-slate-800 text-white border border-emerald-500/55'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {lang === 'en' ? opt.en : opt.tr}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Standard-Cell Rows */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">
                  {lang === 'en' ? 'Standard-Cell Rows' : 'Standart Hücre Satırı'}
                </div>
                <div
                  role="group"
                  aria-label={lang === 'en' ? 'Row Count' : 'Satır Sayısı'}
                  className="inline-flex w-full items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 gap-0.5"
                >
                  {(['auto', 1, 2, 4, 6, 8] as RowCountChoice[]).map((rc) => (
                    <button
                      key={String(rc)}
                      type="button"
                      onClick={() => setPrOptions((prev) => ({ ...prev, rowCount: rc }))}
                      className={`flex-1 px-1 py-1 rounded-md text-[11px] font-mono font-semibold tabular-nums transition cursor-pointer ${
                        prOptions.rowCount === rc
                          ? 'bg-slate-800 text-white border border-emerald-500/55'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {rc === 'auto' ? (lang === 'en' ? 'Auto' : 'Oto') : rc}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Row Architecture */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">
                  {lang === 'en' ? 'Row Architecture' : 'Satır Mimarisi'}
                </div>
                <div
                  role="group"
                  aria-label={lang === 'en' ? 'Row Architecture' : 'Satır Mimarisi'}
                  className="inline-flex w-full items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 gap-0.5"
                >
                  {(
                    [
                      { id: 'standard' as RowStyle, en: 'Standard', tr: 'Standart' },
                      { id: 'flipped_shared' as RowStyle, en: 'Flipped Rail', tr: 'Ters Ortak Ray' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPrOptions((prev) => ({ ...prev, rowStyle: opt.id }))}
                      className={`flex-1 px-2 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer truncate ${
                        prOptions.rowStyle === opt.id
                          ? 'bg-slate-800 text-white border border-emerald-500/55'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {lang === 'en' ? opt.en : opt.tr}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Metal Router */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">
                  {lang === 'en' ? 'Metal Router' : 'Metal Yönlendirici'}
                </div>
                <div
                  role="group"
                  aria-label={lang === 'en' ? 'Metal Router' : 'Metal Yönlendirici'}
                  className="inline-flex w-full items-center p-0.5 rounded-lg bg-slate-950 border border-slate-800 gap-0.5"
                >
                  {(
                    [
                      { id: 'left_edge' as RoutingStrategy, en: 'Left-Edge', tr: 'Left-Edge' },
                      { id: 'dedicated' as RoutingStrategy, en: 'Dedicated', tr: 'Ayrı Ray' },
                      { id: 'over_the_cell' as RoutingStrategy, en: 'OTC M2–5', tr: 'OTC M2–5' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`rtl-router-${opt.id}`}
                      onClick={() => setPrOptions((prev) => ({ ...prev, routing: opt.id }))}
                      className={`flex-1 px-1.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer truncate ${
                        prOptions.routing === opt.id
                          ? opt.id === 'over_the_cell'
                            ? 'bg-slate-800 text-white border border-amber-500/60'
                            : 'bg-slate-800 text-white border border-emerald-500/55'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {lang === 'en' ? opt.en : opt.tr}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Educational Manhattan Orthogonality & Coupling Warning */}
            {prOptions.routing === 'over_the_cell' && (() => {
              const pdkMaxM = tech.maxMetalLayers ?? 5;
              const effM = pdkMaxM >= 5 ? 5 : pdkMaxM >= 4 ? 4 : 3;
              return (
                <div
                  data-testid="rtl-otc-education-banner"
                  className="rounded-lg bg-slate-950 border border-amber-500/45 px-3 py-2 text-xs text-slate-300 leading-relaxed flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-amber-300">
                      {effM <= 3
                        ? lang === 'en'
                          ? `3-Metal PDK Limit (${tech.name}): `
                          : `3-Metal PDK Sınırı (${tech.name}): `
                        : lang === 'en'
                          ? `Manhattan OTC (M2 H · M3 V · M4 H${effM >= 5 ? ' · M5 V' : ''}): `
                          : `Manhattan OTC (M2 Y · M3 D · M4 Y${effM >= 5 ? ' · M5 D' : ''}): `}
                    </span>
                    {effM <= 3
                      ? lang === 'en'
                        ? 'Router stays within M1–M3 (0 DRC). Switch to a 5M/6M PDK (Sky130, GF180, SG13G2) for M4–M5 over-the-cell routing.'
                        : 'Yönlendirici M1–M3 içinde kalır (0 DRC). M4–M5 hücre üstü yönlendirme için 5M/6M bir PDK seçin.'
                      : lang === 'en'
                        ? '90° alternating layers cut die area up to ~80% while avoiding parallel-plate crosstalk — watch for vertical inter-layer C_c & via resistance in SPICE!'
                        : '90° dik katmanlar paralel plaka kuplajını önleyerek alanı ~%80 küçültür — SPICE simülasyonunda dikey C_c kuplajını ve via direncini kontrol edin!'}
                  </div>
                </div>
              );
            })()}

            {/* On-Demand P&R Glossary */}
            {showPrGuide && (
              <div
                data-testid="rtl-pr-guide-box"
                className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-300 max-h-48 overflow-y-auto"
              >
                <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="font-semibold text-slate-100">
                    {lang === 'en' ? '1. Placement' : '1. Yerleşim'}
                  </div>
                  <p className="mt-0.5 leading-relaxed">
                    {lang === 'en'
                      ? 'Topo orders by logic depth; Barycenter pulls connected gates together; Annealing minimizes HPWL & row cuts.'
                      : 'Topo mantık derinliğine göre dizer; Barycenter bağlı kapıları yaklaştırır; Annealing HPWL’yi en aza indirir.'}
                  </p>
                </div>
                <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="font-semibold text-slate-100">
                    {lang === 'en' ? '2. Rows & Flipped Rail' : '2. Satırlar & Ters Ray'}
                  </div>
                  <p className="mt-0.5 leading-relaxed">
                    {lang === 'en'
                      ? 'Flipped Rail mirrors alternating rows (flipY) to share merged N-Well & central VDD bus (~15% smaller die).'
                      : 'Ters Ortak Ray çift satırları dikey tersleyip ortak N-Well ve VDD rayı paylaştırır (~%15 daha küçük çip).'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Flush Hairline Output Tabs */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2.5 sm:px-3.5 bg-slate-950/60 shrink-0">
            <div className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto vlsi-no-scrollbar min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('netlist')}
                className={`px-2 sm:px-2.5 py-2 sm:py-2.5 text-[11px] sm:text-xs font-semibold border-b-2 transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'netlist'
                    ? 'border-emerald-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="sm:hidden">{lang === 'en' ? 'Netlist' : 'Netlist'}</span>
                <span className="hidden sm:inline">{lang === 'en' ? 'Netlist & Area' : 'Netlist & Alan'}</span>
              </button>
              <button
                type="button"
                data-testid="rtl-tab-lint"
                onClick={() => setActiveTab('lint')}
                className={`px-2 sm:px-2.5 py-2 sm:py-2.5 text-[11px] sm:text-xs font-semibold border-b-2 transition cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  activeTab === 'lint'
                    ? 'border-amber-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Filter className="w-3.5 h-3.5 hidden sm:inline" />
                <span>{lang === 'en' ? 'Lint' : 'Denetim'}</span>
                {(liveSanitize.notices.length > 0 || uniqueMissingIncludes.length > 0) && (
                  <span
                    className={`px-1 rounded font-mono tabular-nums text-[11px] font-bold ${
                      liveSanitize.warningCount > 0 || uniqueMissingIncludes.length > 0
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-sky-500/20 text-sky-300'
                    }`}
                  >
                    {liveSanitize.notices.length + uniqueMissingIncludes.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('verilog')}
                disabled={!activeResult?.gateLevelVerilog}
                className={`px-2 sm:px-2.5 py-2 sm:py-2.5 text-[11px] sm:text-xs font-semibold border-b-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  activeTab === 'verilog'
                    ? 'border-emerald-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 hidden sm:inline" />
                <span>{lang === 'en' ? 'Gate .v' : 'Kapı .v'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('log')}
                disabled={!activeResult?.yosysLog}
                className={`px-2 sm:px-2.5 py-2 sm:py-2.5 text-[11px] sm:text-xs font-semibold border-b-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  activeTab === 'log'
                    ? 'border-emerald-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Terminal className="w-3.5 h-3.5 hidden sm:inline" />
                <span>{lang === 'en' ? 'Log' : 'Günlük'}</span>
              </button>
              <button
                type="button"
                data-testid="rtl-tab-report"
                onClick={() => setActiveTab('report')}
                disabled={!activeResult}
                className={`px-2 sm:px-2.5 py-2 sm:py-2.5 text-[11px] sm:text-xs font-semibold border-b-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  activeTab === 'report'
                    ? 'border-emerald-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileText className="w-3.5 h-3.5 hidden sm:inline" />
                <span>{lang === 'en' ? 'Report' : 'Rapor'}</span>
              </button>
            </div>

            {activeResult?.engine === 'yosys' && yosysOutput && (
              <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                {yosysOutput.elapsedMs} ms
              </span>
            )}
          </div>

          {/* Full-Height Inspector Content */}
          <div className="flex-1 min-h-0 p-3.5 overflow-y-auto flex flex-col space-y-3">
            {activeTab === 'lint' ? (
              <div data-testid="rtl-lint-panel" className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-xs font-semibold text-slate-100">
                      {lang === 'en'
                        ? 'Pre-Synthesis Verilog Linter & Simulation-Block Sanitizer'
                        : 'Sentez Öncesi Verilog Denetleyici & Simülasyon Bloğu Temizleyici'}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {lang === 'en'
                        ? 'Automatically ignores simulation-only print/control blocks ($display, $monitor, $finish, initial, #delay, 0-port testbenches) and warns on non-synthesizable keywords.'
                        : 'Simülasyona özel yazdırma/kontrol bloklarını ($display, $monitor, $finish, initial, #gecikme, 0-portlu testbench) otomatik yoksayar ve sentezlenemez ifadeler için uyarır.'}
                    </p>
                  </div>
                  {liveSanitize.ignoredCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowSanitizedPreview((v) => !v)}
                      className="px-2.5 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer shrink-0"
                    >
                      {showSanitizedPreview
                        ? lang === 'en'
                          ? 'Hide Cleaned Verilog'
                          : 'Temizlenmiş Kodu Gizle'
                        : lang === 'en'
                          ? 'Preview Cleaned Verilog'
                          : 'Temizlenmiş Kodu Gör'}
                    </button>
                  )}
                </div>

                {projectAnalysis.missingIncludes.length > 0 && (
                  <div className="space-y-2">
                    {projectAnalysis.missingIncludes.map((m) => (
                      <div
                        key={`miss-${m.fromFile}-${m.line}-${m.normalizedPath}`}
                        className="rounded-lg border border-amber-500/45 bg-amber-950/30 p-2.5 flex items-center justify-between gap-2 flex-wrap"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono tabular-nums text-[11px] font-bold text-slate-200 shrink-0">
                              {verilogFiles.length > 1 ? `${m.fromFile}:L${m.line}` : `L${m.line}`}
                            </span>
                            <code className="font-mono text-[11px] text-amber-200 truncate">
                              `include &quot;{m.includePath}&quot;
                            </code>
                          </div>
                          <p className="text-xs text-slate-300">
                            {lang === 'en'
                              ? `Included file "${m.includePath}" is not in the workspace yet. Add a tab or load it from disk.`
                              : `Dahil edilen "${m.includePath}" dosyası henüz çalışma alanında yok. Sekme ekleyin veya diskten yükleyin.`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCreateOrFocusFile(m.normalizedPath)}
                          className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono text-[11px] font-semibold text-slate-100 flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{m.includePath}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {liveSanitize.notices.length === 0 && projectAnalysis.missingIncludes.length === 0 ? (
                  <div className="rounded-xl bg-slate-950 border border-emerald-500/35 p-4 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-emerald-300">
                        {lang === 'en'
                          ? '100% Synthesizable Verilog — No Simulation Constructs Detected'
                          : '%100 Sentezlenebilir Verilog — Simülasyon Bloğu Tespit Edilmedi'}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {lang === 'en'
                          ? 'Ready for direct Yosys + ABC standard-cell technology mapping.'
                          : 'Doğrudan Yosys + ABC standart hücre teknoloji haritalamasına hazır.'}
                      </p>
                    </div>
                  </div>
                ) : liveSanitize.notices.length > 0 ? (
                  <div className="space-y-2">
                    {liveSanitize.notices.map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-lg border p-2.5 space-y-1 ${
                          n.action === 'warning'
                            ? 'bg-amber-950/30 border-amber-500/45'
                            : 'bg-slate-950 border-sky-500/35'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono tabular-nums text-[11px] font-bold text-slate-200 shrink-0">
                              {n.file ? `${n.file}:L${n.line}` : `L${n.line}`}
                            </span>
                            <code className="font-mono text-[11px] text-cyan-300 truncate">
                              {n.snippet}
                            </code>
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold shrink-0 ${
                              n.action === 'ignored'
                                ? 'bg-sky-500/15 border-sky-500/45 text-sky-300'
                                : 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                            }`}
                          >
                            {n.action === 'ignored'
                              ? lang === 'en'
                                ? 'Auto-Ignored'
                                : 'Otomatik Yoksayıldı'
                              : lang === 'en'
                                ? 'Warning'
                                : 'Uyarı'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {lang === 'en' ? n.messageEn : n.messageTr}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}

                {showSanitizedPreview && liveSanitize.ignoredCount > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-800">
                    <div className="text-[11px] font-mono text-slate-400">
                      {lang === 'en'
                        ? 'Exact Verilog forwarded to Yosys WASM:'
                        : 'Yosys WASM’e iletilen temizlenmiş Verilog:'}
                    </div>
                    <pre className="max-h-72 overflow-auto rounded-lg bg-slate-950 border border-slate-800 p-3 font-mono text-[11px] text-emerald-300 leading-relaxed">
                      {serializeVerilogBundle(projectAnalysis.files)}
                    </pre>
                  </div>
                )}
              </div>
            ) : activeError ? (
              <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/50 text-rose-200 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-2">
                  <div>
                    <div className="font-semibold text-xs">
                      {lang === 'en' ? 'Synthesis Error' : 'Sentez Hatası'}
                    </div>
                    <div className="font-mono text-[11px] mt-1 break-words whitespace-pre-wrap">
                      {activeError}
                    </div>
                  </div>
                  {missingIncludeInError && (
                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      <button
                        type="button"
                        onClick={() => handleCreateOrFocusFile(missingIncludeInError)}
                        className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono text-[11px] font-semibold text-slate-100 flex items-center gap-1 cursor-pointer transition"
                      >
                        <Plus className="w-3 h-3" />
                        <span>
                          {lang === 'en'
                            ? `Add ${missingIncludeInError} tab`
                            : `${missingIncludeInError} sekmesi ekle`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer transition"
                      >
                        <Upload className="w-3 h-3" />
                        <span>{lang === 'en' ? 'Load .v from disk' : 'Diskten .v yükle'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : !activeResult ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-3">
                <Cpu className="w-8 h-8 text-slate-500" />
                <div className="text-sm font-semibold text-slate-200">
                  {lang === 'en'
                    ? 'Ready for Yosys WASM Synthesis'
                    : 'Yosys WASM Sentezine Hazır'}
                </div>
                <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                  {lang === 'en'
                    ? 'Write, open, or drop one or multiple .v / .sv / .vh files on the left (`include headers, multi-module hierarchies, and simulation blocks like $display / initial / testbenches are handled automatically), then click Synthesize or press Ctrl+Enter.'
                    : 'Soldaki editöre tek veya birden fazla .v / .sv / .vh dosyası yazın, açın ya da sürükleyip bırakın (`include başlıkları, çoklu modül hiyerarşisi ve $display / initial / testbench blokları otomatik yönetilir); ardından Sentezle’ye veya Ctrl+Enter’a basın.'}
                </p>
              </div>
            ) : activeTab === 'report' ? (
              (() => {
                const brk = computeRtlCellBreakdown(activeResult);
                const dieWUm = (activeResult.stats.rowWidthLambda * tech.lambdaUm).toFixed(1);
                const dieHUm = (activeResult.stats.totalHeightLambda * tech.lambdaUm).toFixed(1);
                const aspect =
                  activeResult.stats.totalHeightLambda > 0
                    ? (activeResult.stats.rowWidthLambda / activeResult.stats.totalHeightLambda).toFixed(2)
                    : '1.00';
                const bars = [
                  { name: 'INV_X1', count: brk.invCount, mos: brk.invMos, color: 'bg-sky-500' },
                  { name: 'NAND2_X1', count: brk.nand2Count, mos: brk.nand2Mos, color: 'bg-emerald-500' },
                  { name: 'NOR2_X1', count: brk.nor2Count, mos: brk.nor2Mos, color: 'bg-amber-500' },
                ];
                return (
                  <div className="space-y-3" data-testid="rtl-report-panel">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-100">
                        {lang === 'en' ? 'Synthesis & P&R Design Report' : 'Sentez & P&R Tasarım Raporu'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="rtl-print-report-btn"
                          onClick={handlePrintDesignReport}
                          className="px-2.5 py-1 rounded-md bg-sky-700 hover:bg-sky-600 border border-sky-500/50 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer transition"
                        >
                          <Printer className="w-3 h-3" />
                          <span>{lang === 'en' ? 'Print / PDF' : 'Yazdır / PDF'}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="rtl-download-md-btn"
                          onClick={handleDownloadMarkdownReport}
                          className="px-2.5 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer transition"
                        >
                          <Download className="w-3 h-3 text-emerald-400" />
                          <span>.md</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                        <span>{lang === 'en' ? 'Standard-Cell Breakdown' : 'Standart Hücre Dağılımı'}</span>
                        <span className="font-mono tabular-nums text-slate-200">
                          {brk.totalCells} {lang === 'en' ? 'cells' : 'hücre'} · {activeResult.stats.mosfetCount} MOS
                        </span>
                      </div>
                      {bars.map((b) => {
                        const pct = brk.totalCells > 0 ? (b.count / brk.totalCells) * 100 : 0;
                        return (
                          <div key={b.name} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                              <span className="text-slate-200">{b.name}</span>
                              <span className="text-slate-400">
                                {b.count} ({pct.toFixed(0)}%) · {b.mos} MOS
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                              <div className={`h-full rounded-full ${b.color}`} style={{ width: `${pct.toFixed(1)}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] font-mono tabular-nums">
                      <div className="text-slate-400">
                        {lang === 'en' ? 'Die:' : 'Çip:'}{' '}
                        <span className="text-slate-100">{dieWUm}×{dieHUm} µm</span>
                      </div>
                      <div className="text-slate-400">
                        W/H: <span className="text-slate-100">{aspect}</span>
                      </div>
                      <div className="text-slate-400">
                        HPWL:{' '}
                        <span className="text-slate-100">
                          {(activeResult.stats.hpwlLambda * tech.lambdaUm).toFixed(1)} µm
                          {hpwlDeltaPct !== null && hpwlDeltaPct !== 0 ? ` (${hpwlDeltaPct > 0 ? '+' : ''}${hpwlDeltaPct}%)` : ''}
                        </span>
                      </div>
                      <div className="text-slate-400">
                        {lang === 'en' ? 'Area:' : 'Alan:'}{' '}
                        <span className="text-slate-100">
                          {activeResult.stats.dieAreaUm2.toFixed(0)} µm²
                          {areaDeltaPct !== null && areaDeltaPct !== 0 ? ` (${areaDeltaPct > 0 ? '+' : ''}${areaDeltaPct}%)` : ''}
                        </span>
                      </div>
                      <div className="text-slate-400">
                        {lang === 'en' ? 'Pins:' : 'Pin:'}{' '}
                        <span className="text-slate-100">{activeResult.primaryInputs.length} IN / {activeResult.primaryOutputs.length} OUT</span>
                      </div>
                      <div className="text-emerald-400 font-semibold">0 DRC · LVS Clean</div>
                    </div>
                  </div>
                );
              })()
            ) : activeTab === 'verilog' && activeResult.gateLevelVerilog ? (
              <div className="flex-1 flex flex-col space-y-2 min-h-0">
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11px] font-mono text-slate-400">
                    {activeResult.topCellName.toLowerCase()}_gates.v
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyGateVerilog()}
                      className="px-2.5 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedVerilog ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>
                        {copiedVerilog
                          ? lang === 'en'
                            ? 'Copied'
                            : 'Kopyalandı'
                          : lang === 'en'
                            ? 'Copy'
                            : 'Kopyala'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadGateVerilog}
                      className="px-2.5 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>.v</span>
                    </button>
                  </div>
                </div>
                <pre className="flex-1 min-h-0 overflow-auto bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] text-slate-200 leading-relaxed">
                  {activeResult.gateLevelVerilog}
                </pre>
              </div>
            ) : activeTab === 'log' && activeResult.yosysLog ? (
              <pre className="flex-1 min-h-0 overflow-auto bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-[11px] text-slate-300 leading-relaxed whitespace-pre-wrap">
                {activeResult.yosysLog}
              </pre>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
                  <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      {activeResult.engine === 'yosys'
                        ? lang === 'en'
                          ? `Yosys ${activeResult.yosysVersion} Synthesis Ready`
                          : `Yosys ${activeResult.yosysVersion} Sentezi Hazır`
                        : lang === 'en'
                          ? 'Offline Boolean Ready'
                          : 'Çevrimdışı Boolean Hazır'}
                    </span>
                  </span>
                  {isYosysStale && (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 font-semibold">
                      {lang === 'en'
                        ? 'Code edited — re-synthesize'
                        : 'Kod değişti — yeniden sentezle'}
                    </span>
                  )}
                </div>

                {activeResult.maxGatesExceeded && (
                  <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/45 text-amber-200 text-xs flex items-start gap-2 shrink-0">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {lang === 'en'
                        ? `Yosys mapped ${activeResult.stats.gateCount} gates (exceeds ${MAX_PHYSICAL_LAYOUT_GATES}-cell interactive canvas P&R cap). Gate-level Verilog (.v) and Yosys log are ready to inspect or download.`
                        : `Yosys ${activeResult.stats.gateCount} kapı haritaladı (${MAX_PHYSICAL_LAYOUT_GATES} hücrelik etkileşimli tuval P&R sınırını aşıyor). Kapı seviyesi Verilog (.v) ve Yosys günlüğü incelenebilir veya indirilebilir.`}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 font-mono text-center tabular-nums shrink-0">
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-[11px] text-slate-400">Cells</div>
                    <div className="text-xs font-bold text-cyan-300 mt-0.5">
                      {activeResult.stats.gateCount}
                    </div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-[11px] text-slate-400">MOS</div>
                    <div className="text-xs font-bold text-emerald-300 mt-0.5">
                      {activeResult.stats.mosfetCount}
                    </div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-[11px] text-slate-400">Rows</div>
                    <div className="text-xs font-bold text-slate-200 mt-0.5">
                      {activeResult.stats.rowCount}
                      {activeResult.prOptions.rowStyle === 'flipped_shared' &&
                      activeResult.stats.rowCount >= 2
                        ? ' ⇅'
                        : ''}
                    </div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-[11px] text-slate-400">HPWL</div>
                    <div className="text-xs font-bold text-sky-300 mt-0.5">
                      {(activeResult.stats.hpwlLambda * tech.lambdaUm).toFixed(1)}µm
                    </div>
                    {hpwlDeltaPct !== null && hpwlDeltaPct !== 0 && (
                      <div
                        className={`text-[11px] font-semibold ${
                          hpwlDeltaPct < 0 ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {hpwlDeltaPct > 0 ? `+${hpwlDeltaPct}%` : `${hpwlDeltaPct}%`}
                      </div>
                    )}
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-[11px] text-slate-400">Area</div>
                    <div className="text-xs font-bold text-amber-300 mt-0.5">
                      {activeResult.stats.dieAreaUm2.toFixed(0)}µm²
                    </div>
                    {areaDeltaPct !== null && areaDeltaPct !== 0 && (
                      <div
                        className={`text-[11px] font-semibold ${
                          areaDeltaPct < 0 ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {areaDeltaPct > 0 ? `+${areaDeltaPct}%` : `${areaDeltaPct}%`}
                      </div>
                    )}
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-[11px] text-slate-400">
                      {(activeResult.stats.effectiveMaxMetal ?? 3) >= 5
                        ? 'M4/M5'
                        : (activeResult.stats.effectiveMaxMetal ?? 3) === 4
                          ? 'M4/M3'
                          : 'M2/M3'}
                    </div>
                    <div className="text-xs font-bold text-slate-200 mt-0.5">
                      {(activeResult.stats.effectiveMaxMetal ?? 3) >= 5
                        ? `${activeResult.stats.m4TrackCount ?? 0}t/${activeResult.stats.m5ColumnCount ?? 0}c`
                        : (activeResult.stats.effectiveMaxMetal ?? 3) === 4
                          ? `${activeResult.stats.m4TrackCount ?? 0}t/${activeResult.stats.interRowNetCount}s`
                          : `${activeResult.stats.totalTrackCount}t/${activeResult.stats.interRowNetCount}s`}
                    </div>
                  </div>
                </div>

                {activeResult.sequentialCellCount ? (
                  <div className="text-[11px] font-mono text-sky-300 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 shrink-0">
                    {lang === 'en'
                      ? `Sequential RTL: ${activeResult.sequentialCellCount} flip-flop(s) lowered into static CMOS Master-Slave NAND/NOR cells.`
                      : `Ardışıl RTL: ${activeResult.sequentialCellCount} flip-flop, statik CMOS Master-Slave NAND/NOR hücrelerine indirgendi.`}
                  </div>
                ) : null}

                <div className="text-[11px] font-mono text-slate-300 break-words shrink-0">
                  <span className="text-slate-400">Inputs:</span>{' '}
                  <b className="text-sky-300">{activeResult.primaryInputs.join(', ') || '—'}</b>
                  {' · '}
                  <span className="text-slate-400">Outputs:</span>{' '}
                  <b className="text-emerald-300">{activeResult.primaryOutputs.join(', ')}</b>
                </div>

                {/* Full-Height Mapped Gate Netlist */}
                <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
                  {activeResult.gates.slice(0, 200).map((g) => (
                    <div
                      key={g.id}
                      className="px-2.5 py-1 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] flex items-center justify-between gap-2 tabular-nums"
                    >
                      <span className="truncate">
                        <b className="text-cyan-300">{g.id}</b>:{' '}
                        <span className="text-amber-300">{g.kind}_X1</span> ({g.inputs.join(', ')})
                      </span>
                      <span className="text-emerald-300 font-semibold shrink-0">→ {g.output}</span>
                    </div>
                  ))}
                  {activeResult.gates.length > 200 && (
                    <div className="text-[11px] font-mono text-slate-400 text-center py-1">
                      +{activeResult.gates.length - 200}{' '}
                      {lang === 'en' ? 'more standard cells' : 'standart hücre daha'}
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-2 border-t border-slate-800 shrink-0">
                  <Boxes className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>
                    {lang === 'en'
                      ? `Die ${(activeResult.stats.rowWidthLambda * tech.lambdaUm).toFixed(1)}×${(activeResult.stats.totalHeightLambda * tech.lambdaUm).toFixed(1)} µm · 0 DRC & LVS Clean · Live SREF standard cells.`
                      : `Çip ${(activeResult.stats.rowWidthLambda * tech.lambdaUm).toFixed(1)}×${(activeResult.stats.totalHeightLambda * tech.lambdaUm).toFixed(1)} µm · 0 DRC & LVS Temiz · Canlı SREF hücreler.`}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* ==================== BOTTOM ACTION DOCK ==================== */}
      <footer className="px-2.5 sm:px-4 py-2 sm:py-2.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="hidden lg:flex items-center gap-2 flex-wrap">
          {activeResult?.gateLevelVerilog && (
            <button
              type="button"
              onClick={handleDownloadGateVerilog}
              className="px-3 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-100 font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
              <span>{lang === 'en' ? 'Export Gate .v' : 'Kapı .v İndir'}</span>
            </button>
          )}
          <span className="text-[11px] font-mono text-slate-400">
            {lang === 'en'
              ? 'Cells: INV_X1 / NAND2_X1 / NOR2_X1 · Open-Source Yosys 0.57 (ISC)'
              : 'Hücreler: INV_X1 / NAND2_X1 / NOR2_X1 · Açık Kaynak Yosys 0.57 (ISC)'}
          </span>
        </div>

        <div className="w-full lg:w-auto grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2">
          {engineMode === 'yosys' && (
            <button
              type="button"
              data-testid="rtl-synthesize-btn"
              onClick={() => void handleRunYosys()}
              disabled={isSynthesizing || !hasAnyCode}
              className={
                needsYosysRun
                  ? 'col-span-2 sm:col-span-1 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-45 border border-sky-500/45 text-white text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer'
                  : 'col-span-2 sm:col-span-1 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 disabled:opacity-45 border border-slate-700/85 text-slate-100 text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer'
              }
            >
              {isSynthesizing ? (
                <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              ) : wasmReady ? (
                <Cpu className={`w-4 h-4 ${needsYosysRun ? 'text-white' : 'text-emerald-400'}`} />
              ) : (
                <HardDriveDownload
                  className={`w-4 h-4 ${needsYosysRun ? 'text-amber-200' : 'text-amber-400'}`}
                />
              )}
              <span>
                {wasmReady
                  ? lang === 'en'
                    ? 'Synthesize'
                    : 'Sentezle'
                  : lang === 'en'
                    ? `Download (~${YOSYS_WASM_DOWNLOAD_INFO.gzipMb} MB) & Synthesize`
                    : `İndir (~${YOSYS_WASM_DOWNLOAD_INFO.gzipMb} MB) & Sentezle`}
              </span>
            </button>
          )}

          {editMacroTarget && onUpdateMacroInPlace ? (
            <>
              {onInsertSynthesizedMacro && (
                <button
                  type="button"
                  onClick={() => {
                    if (!activeResult || !canPlaceLayout) return;
                    onInsertSynthesizedMacro(activeResult, serializedSource);
                  }}
                  disabled={!canPlaceLayout}
                  className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/85 text-slate-100 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <PackagePlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400 shrink-0" />
                  <span className="truncate">{lang === 'en' ? 'New Macro' : 'Yeni Makro'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!activeResult || !canPlaceLayout) return;
                  onUpdateMacroInPlace(editMacroTarget.cellId, activeResult, serializedSource);
                }}
                disabled={!canPlaceLayout}
                className={
                  needsYosysRun
                    ? 'px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 disabled:opacity-40 text-slate-100 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer'
                    : 'px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 disabled:opacity-40 text-white text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer'
                }
              >
                <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate">
                  {lang === 'en' ? 'Update In-Place' : 'Yerinde Güncelle'}
                </span>
              </button>
            </>
          ) : hasExistingCanvasContent && onInsertSynthesizedMacro ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!activeResult || !canPlaceLayout) return;
                  onApplySynthesizedLayout(activeResult);
                }}
                disabled={!canPlaceLayout}
                className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/85 text-slate-100 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-300 shrink-0" />
                <span className="sm:hidden truncate">
                  {lang === 'en' ? 'Replace Canvas' : 'Tuvali Değiştir'}
                </span>
                <span className="hidden sm:inline">
                  {lang === 'en' ? 'Replace Canvas (Top Cell)' : 'Tuvali Değiştir (Ana Hücre)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!activeResult || !canPlaceLayout) return;
                  onInsertSynthesizedMacro(activeResult, serializedSource);
                }}
                disabled={!canPlaceLayout}
                className={
                  needsYosysRun
                    ? 'px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 disabled:opacity-40 text-slate-100 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer'
                    : 'px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 disabled:opacity-40 text-white text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer'
                }
              >
                <PackagePlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="sm:hidden truncate">
                  {lang === 'en' ? 'Hard Macro' : 'Hard Macro'}
                </span>
                <span className="hidden sm:inline">
                  {lang === 'en'
                    ? 'Insert as Hard Macro (Keep Chip)'
                    : 'Çipe Hard Macro (Subcircuit) Ekle'}
                </span>
              </button>
            </>
          ) : (
            <>
              {onInsertSynthesizedMacro && (
                <button
                  type="button"
                  onClick={() => {
                    if (!activeResult || !canPlaceLayout) return;
                    onInsertSynthesizedMacro(activeResult, serializedSource);
                  }}
                  disabled={!canPlaceLayout}
                  className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/85 text-slate-100 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <PackagePlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400 shrink-0" />
                  <span className="truncate">{lang === 'en' ? 'Hard Macro' : 'Hard Macro'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!activeResult || !canPlaceLayout) return;
                  onApplySynthesizedLayout(activeResult);
                }}
                disabled={!canPlaceLayout}
                className={
                  needsYosysRun
                    ? 'px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 disabled:opacity-40 text-slate-100 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer'
                    : 'px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 disabled:opacity-40 text-white text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer'
                }
              >
                <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="sm:hidden truncate">
                  {lang === 'en' ? 'Place on Canvas' : 'Tuvale Yerleştir'}
                </span>
                <span className="hidden sm:inline">
                  {lang === 'en'
                    ? 'Place & Route on Canvas (0 DRC + LVS Clean)'
                    : 'Tuvalde Yerleştir ve Bağla (0 DRC + LVS Temiz)'}
                </span>
              </button>
            </>
          )}
        </div>
      </footer>
    </div>
  );
};
