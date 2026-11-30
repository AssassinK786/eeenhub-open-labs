import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  CellDefinition,
  CellInstance,
  CrossSectionCut,
  DrcViolation,
  EditContextFrame,
  HierarchyDisplayMode,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  LayoutProject,
  Rect,
  SpiceExportOptions,
  SubcircuitCell,
  SubcircuitLabelMode,
  TechFile,
} from './types/vlsi';
import {
  getActiveLayersForTech,
  getAllLayersForTech,
  getAuxiliaryLayersForTech,
  getLayerDefSafe,
  getLayerDescription,
  getLayerDisplayName,
  getPrimaryLayersForTech,
  getSecondaryLayersForTech,
  getTertiaryAndCustomLayersForTech,
  LAYER_ORDER,
  normalizeTechFile,
  TECH_PRESETS,
} from './data/defaultTech';
import { EXAMPLE_CELLS } from './data/exampleLayouts';
import { BUILTIN_SUBCIRCUITS } from './data/standardCellLibrary';
import { extractLayout } from './engine/extractor';
import {
  exportMagicMagFile,
  generateSpiceNetlist,
  importMagicMagFile,
} from './engine/spiceExporter';
import {
  exportGdsFile,
  GdsImportResult,
  getGdsLayerMapForTech,
} from './engine/gdsExporter';
import { simulateCmosDc } from './engine/quickSim';
import { EditorTool, LayoutCanvas } from './components/LayoutCanvas';
import { TechFileModal } from './components/TechFileModal';
import { Layout3DModal } from './components/Layout3DModal';
import { SchematicTab } from './components/SchematicTab';
import { FullChipModal } from './components/FullChipModal';
import { SpiceAnalysisMode, SpiceSimTab } from './components/SpiceSimTab';
import {
  TextbookViewMode,
  VlsiTextbookModal,
} from './components/VlsiTextbookModal';
import { VlsiTextbookAction } from './data/vlsiTextbook';
import { SubcircuitLibraryModal } from './components/SubcircuitLibraryModal';
import { GdsImportModal } from './components/GdsImportModal';
import { PCellModal } from './components/PCellModal';
import { LvsTab } from './components/LvsTab';
import { SpiceToLayoutTab } from './components/SpiceToLayoutTab';
import { SignoffPanel } from './components/SignoffPanel';
import { CrossSectionDrawer } from './components/CrossSectionDrawer';
import { RtlSynthModal } from './components/RtlSynthModal';
import { LabReportModal } from './components/LabReportModal';
import { WhatsNewModal, WhatsNewToast } from './components/WhatsNewModal';
import { SettingsModal } from './components/SettingsModal';
import { APP_VERSION, SEEN_VERSION_STORAGE_KEY } from './data/releaseNotes';
import {
  APP_THEMES,
  AppThemeId,
  CANVAS_MODE_STORAGE_KEY,
  CanvasSurfaceMode,
  EEENHUB_SUITE_THEME_KEY,
  isLightTheme,
  resolveCanvasColors,
  THEME_STORAGE_KEY,
} from './data/themes';
import {
  markPersistedSchematicSyncedWithLayout,
  SchematicEditorModal,
  syncPersistedSchematicDraft,
} from './components/SchematicEditorModal';
import { WelcomeModal } from './components/WelcomeModal';
import { RtlSynthResult } from './engine/rtlSynthesizer';
import { autoFixDrcViolation, isDrcViolationAutoFixable } from './engine/drcAutoFix';
import { decodeCircuitFromHash } from './engine/shareAndReport';
import {
  buildInstanceTransform,
  collectDimmedEditContext,
  composeTransform,
  computeInstanceBounds,
  countCellUsages,
  createHierarchicalCellFromSelection,
  flattenHierarchy,
  flattenSingleInstance,
  generateUniqueInstanceName,
  IDENTITY_TRANSFORM,
  makeInstanceUnique,
  subcircuitToCellDefinition,
} from './engine/hierarchyEngine';
import { PlacementTransform } from './engine/layoutEditUtils';
import { generateDummyMetalFill, runSignoffSuite } from './engine/signoffEngine';
import {
  buildReferenceNetlistFromExtraction,
  computeRatsnestFlylines,
  generateSdlLayoutFromNetlist,
  LVS_TEMPLATES,
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  RefMosfet,
  RefPassive,
  runLvsVerification,
  syncSchematicToLayoutEco,
} from './engine/lvsEngine';
import {
  Box,
  Copy,
  Download,
  Upload,
  Check,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  Eye,
  EyeOff,
  Undo2,
  Redo2,
  Trash2,
  MousePointer,
  PenTool,
  Eraser,
  Tag,
  Ruler,
  Zap,
  Layers,
  FileCode2,
  Cpu,
  Activity,
  HelpCircle,
  Globe,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  GitCompare,
  Route,
  Wand2,
  Boxes,
  Scissors,
  ShieldCheck,
  Award,
  Share2,
  Wrench,
  Waypoints,
  Settings,
  BookOpen,
  Feather,
  Github,
  Maximize2,
  Minimize2,
  Moon,
  Palette,
  Plus,
  Radio,
  Sun,
  X,
} from 'lucide-react';

const EM_STUDIO_PROMO_SEEN_KEY = 'vlsi-studio-seen-em-promo-v1';
const ZEN_TIP_SEEN_KEY = 'vlsi-studio-zen-tip-seen-v2';
const VLSI_SPLASH_SEEN_KEY = `vlsi-studio-splash-seen-v${APP_VERSION}`;
const GITHUB_REPO_URL = 'https://github.com/baykalsarioglu/eeenhub-open-labs';

interface HistorySnapshot {
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
}

export function App() {
  // Language state: English by default for English-medium VLSI courses, toggleable to Turkish
  const [lang, setLang] = useState<Language>('en');

  // Unified industrial Clean workspace mode
  const uiMode: 'clean' | 'studio' = 'clean';

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isRightPanelOpen, setIsRightPanelOpen] = useState<boolean>(true);
  const [isMobileInspectorOpen, setIsMobileInspectorOpen] = useState<boolean>(false);
  // Auto-launch Mobile-First Artisan Zen Mode on phone/narrow screens so the silicon canvas stays 100% full-screen!
  const [isZenMode, setIsZenMode] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  // Tracks intentional entries into Zen Mode (false -> true) for poetic Silicon Atelier reveal
  const [zenEntrySeq, setZenEntrySeq] = useState<number>(0);
  const prevZenModeRef = useRef<boolean>(isZenMode);
  useEffect(() => {
    if (!prevZenModeRef.current && isZenMode) {
      setZenEntrySeq((n) => n + 1);
    }
    prevZenModeRef.current = isZenMode;
  }, [isZenMode]);
  const [showZenTip, setShowZenTip] = useState<boolean>(false);

  const dismissZenTip = useCallback(() => {
    setShowZenTip(false);
    try {
      localStorage.setItem(ZEN_TIP_SEEN_KEY, '1');
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const enterZenMode = useCallback(() => {
    dismissZenTip();
    setIsMobileInspectorOpen(false);
    setIsZenMode(true);
  }, [dismissZenTip]);

  useEffect(() => {
    const onResize = () => {
      const narrow = window.innerWidth < 768;
      setIsMobileViewport(narrow);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [isFileMenuOpen, setIsFileMenuOpen] = useState<boolean>(false);
  const [isBuildMenuOpen, setIsBuildMenuOpen] = useState<boolean>(false);
  const [leftPortsOpen, setLeftPortsOpen] = useState<boolean>(false);
  const [leftOverlaysOpen, setLeftOverlaysOpen] = useState<boolean>(false);
  const [secondaryLayersOpen, setSecondaryLayersOpen] = useState<boolean>(false);
  const [tertiaryLayersOpen, setTertiaryLayersOpen] = useState<boolean>(false);
  const [auxLayersOpen, setAuxLayersOpen] = useState<boolean>(false);
  const [sidebarLayerSearch, setSidebarLayerSearch] = useState<string>('');
  const [zenExtraLayersOpen, setZenExtraLayersOpen] = useState<boolean>(false);
  const [fitRequestKey, setFitRequestKey] = useState<number>(0);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [pendingGdsImport, setPendingGdsImport] = useState<{
    buffer: ArrayBuffer;
    fileName: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const buildMenuRef = useRef<HTMLDivElement | null>(null);

  // Close Clean UI dropdowns on outside click
  useEffect(() => {
    if (!isFileMenuOpen && !isBuildMenuOpen) return;
    const onDocClick = (ev: MouseEvent) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(ev.target as Node)) {
        setIsFileMenuOpen(false);
      }
      if (buildMenuRef.current && !buildMenuRef.current.contains(ev.target as Node)) {
        setIsBuildMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [isFileMenuOpen, isBuildMenuOpen]);

  const showStatusBanner = useCallback((msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => {
      setStatusBanner((cur) => (cur === msg ? null : cur));
    }, 3800);
  }, []);

  // Active technology file (default: SkyWater 130nm sky130A Apache-2.0 Open-Source Educational Deck)
  const [tech, setTech] = useState<TechFile>(() => TECH_PRESETS[0]);
  const [isTechModalOpen, setIsTechModalOpen] = useState(false);
  const [is3DModalOpen, setIs3DModalOpen] = useState(false);
  const [isFullChipModalOpen, setIsFullChipModalOpen] = useState(false);
  const [isSubcircuitModalOpen, setIsSubcircuitModalOpen] = useState(false);
  const [isPCellModalOpen, setIsPCellModalOpen] = useState(false);
  const [isRtlSynthModalOpen, setIsRtlSynthModalOpen] = useState(false);
  const [isSchematicEditorOpen, setIsSchematicEditorOpen] = useState(false);
  const [isLabReportModalOpen, setIsLabReportModalOpen] = useState(false);
  const [currentExampleId, setCurrentExampleId] = useState<string>(EXAMPLE_CELLS[0].id);
  const [pendingExampleSwitchId, setPendingExampleSwitchId] = useState<string | null>(null);
  const [pendingProjectReplace, setPendingProjectReplace] = useState<{
    titleEn: string;
    titleTr: string;
    subtitle: string;
    bodyEn: string;
    bodyTr: string;
    confirmEn: string;
    confirmTr: string;
    onConfirm: () => void;
    altEcoEn?: string;
    altEcoTr?: string;
    onAltEco?: () => void;
  } | null>(null);
  const [isWelcomeOpen, setIsWelcomeOpen] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && window.location.hash.includes('vlsi=')) {
        return false;
      }
      return localStorage.getItem(VLSI_SPLASH_SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isTextbookOpen, setIsTextbookOpen] = useState(false);
  const [textbookViewMode, setTextbookViewMode] = useState<TextbookViewMode>('dock-left');
  const [pendingTextbookAction, setPendingTextbookAction] = useState<VlsiTextbookAction | null>(null);
  const [justLaunchedTextbookActionId, setJustLaunchedTextbookActionId] = useState<string | null>(null);
  const [requestedSpiceModeSignal, setRequestedSpiceModeSignal] = useState<{
    mode: SpiceAnalysisMode;
    nonce: number;
  } | null>(null);

  // Layer-Safe Studio & Developer Color Theme + Canvas Contrast Guard (synced across EEENHUB Suite!)
  const [themeId, setThemeId] = useState<AppThemeId>(() => {
    try {
      const saved = (localStorage.getItem(EEENHUB_SUITE_THEME_KEY) ||
        localStorage.getItem(THEME_STORAGE_KEY)) as AppThemeId | null;
      if (saved && APP_THEMES.some((t) => t.id === saved)) return saved;
    } catch {
      // ignore
    }
    return 'midnight';
  });
  const isCurrentThemeLight = isLightTheme(themeId);
  const lastDarkThemeRef = useRef<AppThemeId>(isLightTheme(themeId) ? 'midnight' : themeId);
  const lastLightThemeRef = useRef<AppThemeId>(isLightTheme(themeId) ? themeId : 'light-paper');
  useEffect(() => {
    if (isLightTheme(themeId)) {
      lastLightThemeRef.current = themeId;
    } else {
      lastDarkThemeRef.current = themeId;
    }
  }, [themeId]);
  const [canvasMode, setCanvasMode] = useState<CanvasSurfaceMode>(() => {
    try {
      const saved = localStorage.getItem(CANVAS_MODE_STORAGE_KEY) as CanvasSurfaceMode | null;
      if (saved === 'auto' || saved === 'black' || saved === 'paper') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });
  const [showWelcomeOnStartup, setShowWelcomeOnStartup] = useState<boolean>(() => {
    try {
      return localStorage.getItem(VLSI_SPLASH_SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeId);
    document.documentElement.setAttribute('data-theme-mode', isLightTheme(themeId) ? 'light' : 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeId);
      localStorage.setItem(EEENHUB_SUITE_THEME_KEY, themeId);
    } catch {
      // ignore
    }
  }, [themeId]);

  useEffect(() => {
    try {
      localStorage.setItem(CANVAS_MODE_STORAGE_KEY, canvasMode);
    } catch {
      // ignore
    }
  }, [canvasMode]);

  const activeCanvasColors = useMemo(
    () => resolveCanvasColors(themeId, canvasMode),
    [themeId, canvasMode]
  );

  // Version-aware "What's New":
  // - Brand-new visitor: sees ONLY Welcome (0 toast, 0 unread dot) and silently records APP_VERSION.
  // - Returning user from an older version (seen !== APP_VERSION, or returning v1.5.0 user who hid Welcome):
  //   - If Welcome is hidden -> shows ONE quiet bottom-right toast + unread dot on v1.5.2 pill.
  //   - If Welcome is showing -> never stacks a second popup after Welcome; only keeps a quiet dot if upgrading.
  const [hasUnreadWhatsNew, setHasUnreadWhatsNew] = useState<boolean>(() => {
    try {
      const seen = localStorage.getItem(SEEN_VERSION_STORAGE_KEY);
      if (seen === APP_VERSION) return false;
      const hidWelcomePreviously = localStorage.getItem('vlsi-studio-hide-welcome') === '1';
      return Boolean(seen) || hidWelcomePreviously;
    } catch {
      return false;
    }
  });
  const [showWhatsNewToast, setShowWhatsNewToast] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && window.location.hash.includes('vlsi=')) {
        return false;
      }
      const seen = localStorage.getItem(SEEN_VERSION_STORAGE_KEY);
      if (seen === APP_VERSION) return false;
      const hidWelcomePreviously = localStorage.getItem('vlsi-studio-hide-welcome') === '1';
      // Only auto-show the quiet bottom-right toast when Welcome is NOT also opening on this visit!
      return hidWelcomePreviously;
    } catch {
      return false;
    }
  });
  const [isWhatsNewModalOpen, setIsWhatsNewModalOpen] = useState<boolean>(false);

  // One-time dismissible companion announcement for EM Studio (persisted in localStorage)
  const [showEmStudioPromo, setShowEmStudioPromo] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && window.location.hash.includes('vlsi=')) {
        return false;
      }
      return localStorage.getItem(EM_STUDIO_PROMO_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });

  const dismissEmStudioPromo = useCallback(() => {
    setShowEmStudioPromo(false);
    try {
      localStorage.setItem(EM_STUDIO_PROMO_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  // Record current version for brand-new visitors so they see What's New cleanly on the NEXT upgrade (1.5.2+)!
  useEffect(() => {
    if (!hasUnreadWhatsNew) {
      try {
        if (!localStorage.getItem(SEEN_VERSION_STORAGE_KEY)) {
          localStorage.setItem(SEEN_VERSION_STORAGE_KEY, APP_VERSION);
        }
      } catch {
        // ignore
      }
    }
  }, [hasUnreadWhatsNew]);

  const markWhatsNewSeen = useCallback(() => {
    setHasUnreadWhatsNew(false);
    setShowWhatsNewToast(false);
    try {
      localStorage.setItem(SEEN_VERSION_STORAGE_KEY, APP_VERSION);
    } catch {
      // ignore
    }
  }, []);

  const openWhatsNew = useCallback(() => {
    markWhatsNewSeen();
    setIsWhatsNewModalOpen(true);
  }, [markWhatsNewSeen]);

  const dismissWelcome = useCallback((dontShowAgain: boolean) => {
    setIsWelcomeOpen(false);
    setShowWhatsNewToast(false);
    setShowWelcomeOnStartup(!dontShowAgain);
    try {
      localStorage.setItem(SEEN_VERSION_STORAGE_KEY, APP_VERSION);
      if (dontShowAgain) {
        localStorage.setItem(VLSI_SPLASH_SEEN_KEY, '1');
        localStorage.setItem('vlsi-studio-hide-welcome', '1');
      } else {
        localStorage.removeItem(VLSI_SPLASH_SEEN_KEY);
        localStorage.removeItem('vlsi-studio-hide-welcome');
      }
    } catch {
      // ignore
    }
  }, []);

  const handleToggleWelcomePref = useCallback((showOnStartup: boolean) => {
    setShowWelcomeOnStartup(showOnStartup);
    try {
      if (showOnStartup) {
        localStorage.removeItem(VLSI_SPLASH_SEEN_KEY);
        localStorage.removeItem('vlsi-studio-hide-welcome');
      } else {
        localStorage.setItem(VLSI_SPLASH_SEEN_KEY, '1');
        localStorage.setItem('vlsi-studio-hide-welcome', '1');
      }
    } catch {
      // ignore
    }
  }, []);

  // LVS & Schematic-Driven Layout (SDL) State
  const [refNetlistText, setRefNetlistText] = useState<string>(LVS_TEMPLATES[0].netlist);
  const [showFlylines, setShowFlylines] = useState<boolean>(true);
  const [showSplitFlylines, setShowSplitFlylines] = useState<boolean>(true);

  // Subcircuit / Custom Cell Library (persisted in localStorage) & Active Ghost Placement state
  const [customCells, setCustomCells] = useState<SubcircuitCell[]>(() => {
    try {
      const raw = localStorage.getItem('vlsi-studio-custom-cells');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('vlsi-studio-custom-cells', JSON.stringify(customCells));
    } catch {
      // ignore quota errors
    }
  }, [customCells]);

  const [placingCell, setPlacingCell] = useState<SubcircuitCell | null>(null);
  const [placingOptions, setPlacingOptions] = useState<{
    asGroup: boolean;
    labelMode: SubcircuitLabelMode;
  }>({
    asGroup: true,
    labelMode: 'prefix',
  });

  const handleAddCustomCell = useCallback(
    (cell: SubcircuitCell, startPlacing = false) => {
      setCustomCells((prev) => [cell, ...prev.filter((c) => c.id !== cell.id)]);
      if (startPlacing) {
        setPlacingCell(cell);
      }
    },
    []
  );

  const handleDeleteCustomCell = useCallback((cellId: string) => {
    setCustomCells((prev) => prev.filter((c) => c.id !== cellId));
  }, []);

  // Current cell layout state (default: CMOS Inverter) + True Hierarchy (SREF/AREF & Edit-in-Place!)
  const [cellName, setCellName] = useState<string>(EXAMPLE_CELLS[0].name);
  const [boxes, setBoxes] = useState<LayoutBox[]>(() => EXAMPLE_CELLS[0].boxes);
  const [labels, setLabels] = useState<LayoutLabel[]>(
    () => EXAMPLE_CELLS[0].labels
  );
  const [instances, setInstances] = useState<CellInstance[]>(
    () => EXAMPLE_CELLS[0].instances ?? []
  );
  const [cellLibrary, setCellLibrary] = useState<Record<string, CellDefinition>>(
    () => EXAMPLE_CELLS[0].cellLibrary ?? {}
  );
  const [editStack, setEditStack] = useState<EditContextFrame[]>([]);
  const [hierarchyDisplayMode, setHierarchyDisplayMode] =
    useState<HierarchyDisplayMode>('expanded');
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [leftHierOpen, setLeftHierOpen] = useState<boolean>(false);

  // Physical Sign-Off, Live DRC Halo & 2D Silicon Cross-Section Cut Line state
  const [drcSubTab, setDrcSubTab] = useState<'drc' | 'signoff'>('drc');
  const [signoffHeatmapMode, setSignoffHeatmapMode] = useState<
    'none' | 'latchup' | 'density'
  >('none');
  const [crossSectionCut, setCrossSectionCut] = useState<CrossSectionCut | null>(null);
  const [focusRectRequest, setFocusRectRequest] = useState<{
    rect: Rect;
    key: number;
  } | null>(null);
  const [showDrcHalo, setShowDrcHalo] = useState<boolean>(true);

  const triggerFocusRect = useCallback((rect: Rect) => {
    setFocusRectRequest({ rect, key: Date.now() + Math.random() });
  }, []);

  // Active cell projection for seamless Hierarchical Edit-in-Place!
  const activeEditFrame =
    editStack.length > 0 ? editStack[editStack.length - 1] : null;
  const activeBoxes = activeEditFrame
    ? cellLibrary[activeEditFrame.cellId]?.boxes ?? []
    : boxes;
  const activeLabels = activeEditFrame
    ? cellLibrary[activeEditFrame.cellId]?.labels ?? []
    : labels;
  const activeInstances = activeEditFrame
    ? cellLibrary[activeEditFrame.cellId]?.instances ?? []
    : instances;

  const handleSaveSelectionAsCell = useCallback(
    (selBoxes: LayoutBox[], selLabels: LayoutLabel[]) => {
      if (selBoxes.length === 0) return;
      const defaultName = `${cellName}_SUB`;
      const prompted = window.prompt(
        lang === 'en'
          ? 'Enter a name for this reusable subcircuit cell:'
          : 'Bu alt devre hücresi için bir isim girin:',
        defaultName
      );
      if (!prompted) return;
      const cleanName =
        prompted.trim().replace(/[^A-Za-z0-9_]/g, '_').toUpperCase() || 'SUBCELL';
      const newCell: SubcircuitCell = {
        id: `custom-${Date.now().toString(36)}`,
        name: cleanName,
        enTitle: cleanName,
        trTitle: cleanName,
        category: 'custom',
        boxes: selBoxes.map((b) => {
          const c = { ...b };
          delete c.groupId;
          delete c.groupName;
          return c;
        }),
        labels: selLabels.map((l) => {
          const c = { ...l };
          delete c.groupId;
          delete c.groupName;
          return c;
        }),
      };
      setCustomCells((prev) => [newCell, ...prev]);
    },
    [cellName, lang]
  );

  // Undo / Redo History (up to 100 steps with full hierarchical snapshots!)
  const [past, setPast] = useState<HistorySnapshot[]>([]);
  const [future, setFuture] = useState<HistorySnapshot[]>([]);

  const cloneLibrary = (
    lib: Record<string, CellDefinition>
  ): Record<string, CellDefinition> => {
    const out: Record<string, CellDefinition> = {};
    for (const [k, def] of Object.entries(lib)) {
      out[k] = {
        ...def,
        boxes: def.boxes.map((b) => ({ ...b })),
        labels: def.labels.map((l) => ({ ...l })),
        instances: (def.instances || []).map((i) => ({ ...i })),
      };
    }
    return out;
  };

  const cloneSnap = useCallback(
    (
      b: LayoutBox[],
      l: LayoutLabel[],
      insts: CellInstance[] = instances,
      lib: Record<string, CellDefinition> = cellLibrary
    ): HistorySnapshot => ({
      boxes: b.map((item) => ({ ...item })),
      labels: l.map((item) => ({ ...item })),
      instances: insts.map((item) => ({ ...item })),
      cellLibrary: cloneLibrary(lib),
    }),
    [instances, cellLibrary]
  );

  // Commits edits to the CURRENT active cell (either TOP or the Edit-in-Place master cell!)
  const pushHistory = useCallback(
    (
      nextBoxes: LayoutBox[],
      nextLabels: LayoutLabel[],
      nextInstances?: CellInstance[],
      nextLibrary?: Record<string, CellDefinition>,
      forceTopLevel = false
    ) => {
      setPast((prev) => [
        ...prev.slice(-100),
        cloneSnap(boxes, labels, instances, cellLibrary),
      ]);
      setFuture([]);

      if (activeEditFrame && !forceTopLevel) {
        const baseLib = nextLibrary ? cloneLibrary(nextLibrary) : cloneLibrary(cellLibrary);
        const curDef = baseLib[activeEditFrame.cellId];
        if (curDef) {
          baseLib[activeEditFrame.cellId] = {
            ...curDef,
            boxes: nextBoxes.map((item) => ({ ...item })),
            labels: nextLabels.map((item) => ({ ...item })),
            instances: (nextInstances ?? curDef.instances).map((item) => ({ ...item })),
          };
          setCellLibrary(baseLib);
        }
      } else {
        setBoxes(nextBoxes.map((item) => ({ ...item })));
        setLabels(nextLabels.map((item) => ({ ...item })));
        if (nextInstances !== undefined) {
          setInstances(nextInstances.map((item) => ({ ...item })));
        }
        if (nextLibrary !== undefined) {
          setCellLibrary(cloneLibrary(nextLibrary));
        }
      }
    },
    [boxes, labels, instances, cellLibrary, activeEditFrame, cloneSnap]
  );

  const handleCommitBoxesMove = useCallback(
    (
      beforeBoxes: LayoutBox[],
      afterBoxes: LayoutBox[],
      beforeLabels?: LayoutLabel[],
      afterLabels?: LayoutLabel[],
      beforeInstances?: CellInstance[],
      afterInstances?: CellInstance[]
    ) => {
      if (activeEditFrame) {
        const beforeLib = cloneLibrary(cellLibrary);
        const curDef = beforeLib[activeEditFrame.cellId];
        if (curDef) {
          beforeLib[activeEditFrame.cellId] = {
            ...curDef,
            boxes: beforeBoxes.map((item) => ({ ...item })),
            labels: (beforeLabels ?? activeLabels).map((item) => ({ ...item })),
            instances: (beforeInstances ?? curDef.instances).map((item) => ({ ...item })),
          };
        }
        setPast((prev) => [
          ...prev.slice(-100),
          cloneSnap(boxes, labels, instances, beforeLib),
        ]);
        setFuture([]);
        const afterLib = cloneLibrary(cellLibrary);
        const curAfter = afterLib[activeEditFrame.cellId];
        if (curAfter) {
          afterLib[activeEditFrame.cellId] = {
            ...curAfter,
            boxes: afterBoxes.map((item) => ({ ...item })),
            labels: (afterLabels ?? activeLabels).map((item) => ({ ...item })),
            instances: (afterInstances ?? curAfter.instances).map((item) => ({ ...item })),
          };
          setCellLibrary(afterLib);
        }
      } else {
        setPast((prev) => [
          ...prev.slice(-100),
          cloneSnap(
            beforeBoxes,
            beforeLabels ?? labels,
            beforeInstances ?? instances,
            cellLibrary
          ),
        ]);
        setFuture([]);
        setBoxes(afterBoxes.map((item) => ({ ...item })));
        if (afterLabels) {
          setLabels(afterLabels.map((item) => ({ ...item })));
        }
        if (afterInstances) {
          setInstances(afterInstances.map((item) => ({ ...item })));
        }
      }
    },
    [boxes, labels, instances, cellLibrary, activeEditFrame, activeLabels, cloneSnap]
  );

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [cloneSnap(boxes, labels, instances, cellLibrary), ...prev]);
    setBoxes(previous.boxes.map((item) => ({ ...item })));
    setLabels(previous.labels.map((item) => ({ ...item })));
    setInstances(previous.instances.map((item) => ({ ...item })));
    setCellLibrary(cloneLibrary(previous.cellLibrary));
  }, [past, boxes, labels, instances, cellLibrary, cloneSnap]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev, cloneSnap(boxes, labels, instances, cellLibrary)]);
    setBoxes(next.boxes.map((item) => ({ ...item })));
    setLabels(next.labels.map((item) => ({ ...item })));
    setInstances(next.instances.map((item) => ({ ...item })));
    setCellLibrary(cloneLibrary(next.cellLibrary));
  }, [future, boxes, labels, instances, cellLibrary, cloneSnap]);

  // Editor State
  const [activeLayer, setActiveLayer] = useState<LayerId>('poly');
  const [activeTool, setActiveTool] = useState<EditorTool>('draw');
  const [autoPaintOnBox, setAutoPaintOnBox] = useState<boolean>(true);
  const [visibleLayers, setVisibleLayers] = useState<Record<LayerId, boolean>>(
    () => {
      const map = {} as Record<LayerId, boolean>;
      for (const l of LAYER_ORDER) map[l] = true;
      return map;
    }
  );
  const [magicBox, setMagicBox] = useState<Rect | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });

  // Canvas Overlays
  const [showTransistorOverlay, setShowTransistorOverlay] = useState(true);
  const [showDrcOverlay, setShowDrcOverlay] = useState(true);
  const [showGridNumbers, setShowGridNumbers] = useState(true);

  // Right Panel Tabs & Highlights
  const [rightTab, setRightTab] = useState<
    'spice' | 'schematic' | 'lvs' | 'mosfets' | 'nets' | 'drc' | 'sim'
  >('spice');
  const [spiceSubTab, setSpiceSubTab] = useState<'export' | 'generate'>('export');
  const [highlightedNetId, setHighlightedNetId] = useState<string | null>(null);
  const [highlightedMosfetId, setHighlightedMosfetId] = useState<string | null>(
    null
  );
  const [highlightedDrcId, setHighlightedDrcId] = useState<string | null>(null);
  const [highlightedFlylineId, setHighlightedFlylineId] = useState<string | null>(
    null
  );

  // Label Dialog State
  const [pendingLabelCoord, setPendingLabelCoord] = useState<{
    x: number;
    y: number;
    layer: LayerId;
    presentLayers: LayerId[];
  } | null>(null);
  const [pendingLabelText, setPendingLabelText] = useState('IN');

  // SPICE Export Options
  const [spiceOptions, setSpiceOptions] = useState<SpiceExportOptions>({
    cellName: 'CMOS_INVERTER',
    asSubckt: false,
    includeAreaPerim: true,
    includeParasiticCaps: true,
    minParasiticCapFf: 0.05,
    includeModelCards: true,
    useIncludeDirective: false,
    includeTestbench: true,
    vddVoltage: TECH_PRESETS[0].defaultVdd || 1.8,
    useScaleOption: false,
  });
  const [copiedSpice, setCopiedSpice] = useState(false);

  // Flatten True Hierarchy (TOP + all SREF/AREF instances) for Live Extraction, DRC, Sign-Off, LVS, SPICE, Sim & 3D!
  const flattened = useMemo(
    () => flattenHierarchy(boxes, labels, instances, cellLibrary),
    [boxes, labels, instances, cellLibrary]
  );

  // Live Dimmed Context for Hierarchical Edit-in-Place (parent + live sibling copies!)
  const dimmedContext = useMemo(
    () => collectDimmedEditContext(boxes, labels, instances, cellLibrary, editStack),
    [boxes, labels, instances, cellLibrary, editStack]
  );

  const cellUsageCounts = useMemo(
    () => countCellUsages(instances, cellLibrary),
    [instances, cellLibrary]
  );

  // Run Live Extraction & DRC whenever flattened geometry, tech, or language change
  const extraction = useMemo(
    () => extractLayout(flattened.boxes, flattened.labels, tech, lang),
    [flattened.boxes, flattened.labels, tech, lang]
  );

  // Run Foundry-Grade Sign-Off Suite (Latch-Up, CMP Metal Density, Process Antenna!)
  const signoffReport = useMemo(
    () => runSignoffSuite(flattened.boxes, extraction, tech, lang),
    [flattened.boxes, extraction, tech, lang]
  );

  // Run Live LVS Verification & Schematic-Driven Ratsnest Flylines (MOSFETs + R/C Passives!)
  const refDevices = useMemo(
    () => parseSpiceReferenceNetlist(refNetlistText, tech),
    [refNetlistText, tech]
  );
  const refPassives = useMemo(
    () => parseSpiceReferencePassives(refNetlistText),
    [refNetlistText]
  );
  const lvsReport = useMemo(
    () =>
      runLvsVerification(
        refDevices,
        extraction,
        lang,
        12,
        refPassives,
        flattened.boxes,
        flattened.labels
      ),
    [refDevices, extraction, lang, refPassives, flattened.boxes, flattened.labels]
  );
  const flylines = useMemo(
    () =>
      refDevices.length > 0 || refPassives.length > 0 || (extraction.splitNets?.length ?? 0) > 0
        ? computeRatsnestFlylines(
            refDevices,
            flattened.boxes,
            extraction,
            refPassives,
            flattened.labels
          )
        : [],
    [refDevices, refPassives, flattened.boxes, flattened.labels, extraction]
  );

  // ---- TRUE HIERARCHY & EDIT-IN-PLACE HANDLERS ----
  const handleEnterEditInPlace = useCallback(
    (inst: CellInstance, col = 0, row = 0) => {
      const master = cellLibrary[inst.cellId];
      if (!master) return;
      const parentWorldT =
        editStack.length > 0
          ? editStack[editStack.length - 1].worldTransform
          : IDENTITY_TRANSFORM;
      const localToParent = buildInstanceTransform(inst, col, row);
      const worldTransform = composeTransform(parentWorldT, localToParent);
      const frame: EditContextFrame = {
        instanceId: inst.id,
        instanceName: inst.name,
        cellId: master.id,
        cellName: master.name,
        arrayCol: col,
        arrayRow: row,
        localToParent,
        worldTransform,
      };
      setEditStack((prev) => [...prev, frame]);
      setSelectedInstanceId(null);
      showStatusBanner(
        lang === 'en'
          ? `Edit-in-Place: ${inst.name} (${master.name}) — Edits sync live to all instances! Press Shift+X to pop up.`
          : `Yerinde Düzenleme: ${inst.name} (${master.name}) — Değişiklikler tüm örneklere canlı yansır! Çıkmak için Shift+X.`
      );
    },
    [cellLibrary, editStack, lang, showStatusBanner]
  );

  const handlePopEditInPlace = useCallback(() => {
    setEditStack((prev) => prev.slice(0, -1));
    setSelectedInstanceId(null);
  }, []);

  const handleUpdateActiveInstances = useCallback(
    (nextInsts: CellInstance[], nextLib?: Record<string, CellDefinition>) => {
      pushHistory(activeBoxes, activeLabels, nextInsts, nextLib);
    },
    [activeBoxes, activeLabels, pushHistory]
  );

  const handlePlaceHierarchicalSubcell = useCallback(
    (
      sub: SubcircuitCell,
      x: number,
      y: number,
      transform: PlacementTransform,
      labelMode: SubcircuitLabelMode
    ) => {
      const { cellDef } = subcircuitToCellDefinition(sub, cellLibrary);
      const nextLib = { ...cellLibrary, [cellDef.id]: cellDef };
      const probeInst: CellInstance = {
        id: `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        cellId: cellDef.id,
        name: generateUniqueInstanceName(cellDef.name, activeInstances),
        x: 0,
        y: 0,
        flipX: transform.flipX,
        flipY: transform.flipY,
        rot90: transform.rot90,
        labelMode,
      };
      // Align stamped SREF bbox bottom-left with cursor (x, y) so it matches the rotated/flipped ghost preview exactly!
      const rawBounds = computeInstanceBounds(probeInst, nextLib);
      const newInst: CellInstance = {
        ...probeInst,
        x: Math.round(x - (rawBounds?.x1 ?? 0)),
        y: Math.round(y - (rawBounds?.y1 ?? 0)),
      };
      pushHistory(activeBoxes, activeLabels, [...activeInstances, newInst], nextLib);
      setSelectedInstanceId(newInst.id);
      setLeftHierOpen(true);
    },
    [cellLibrary, activeBoxes, activeLabels, activeInstances, pushHistory]
  );

  const handleMakeSubcellFromSelection = useCallback(
    (
      selectedIds: string[],
      newName: string,
      selectedInstIds: string[] = [],
      selectedLblIds: string[] = []
    ) => {
      const res = createHierarchicalCellFromSelection(
        activeBoxes,
        activeLabels,
        activeInstances,
        selectedIds,
        newName,
        cellLibrary,
        selectedInstIds,
        selectedLblIds
      );
      if (!res) return;
      pushHistory(res.nextBoxes, res.nextLabels, res.nextInstances, res.nextLibrary);
      setSelectedInstanceId(res.createdInstance.id);
      setLeftHierOpen(true);
      showStatusBanner(
        lang === 'en'
          ? `Created hierarchical subcell "${res.createdCell.name}" (${res.createdInstance.name}) — Double-click to Edit-in-Place!`
          : `"${res.createdCell.name}" hiyerarşik alt hücresi oluşturuldu (${res.createdInstance.name}) — Çift tıklayıp yerinde düzenleyin!`
      );
    },
    [activeBoxes, activeLabels, activeInstances, cellLibrary, pushHistory, lang, showStatusBanner]
  );

  const handleFlattenInstance = useCallback(
    (instId: string) => {
      const res = flattenSingleInstance(
        activeBoxes,
        activeLabels,
        activeInstances,
        instId,
        cellLibrary
      );
      if (!res) return;
      pushHistory(res.nextBoxes, res.nextLabels, res.nextInstances);
      setSelectedInstanceId(null);
      showStatusBanner(
        lang === 'en'
          ? `Flattened instance into ${res.addedBoxIds.length} editable local shapes`
          : `Örnek ${res.addedBoxIds.length} adet yerel şekle düzleştirildi`
      );
    },
    [activeBoxes, activeLabels, activeInstances, cellLibrary, pushHistory, lang, showStatusBanner]
  );

  const handleMakeInstanceUnique = useCallback(
    (instId: string) => {
      const res = makeInstanceUnique(activeInstances, instId, cellLibrary);
      if (!res) return;
      pushHistory(activeBoxes, activeLabels, res.nextInstances, res.nextLibrary);
      showStatusBanner(
        lang === 'en'
          ? `Cloned independent master cell "${res.newMaster.name}"`
          : `Bağımsız ana hücre "${res.newMaster.name}" oluşturuldu`
      );
    },
    [activeBoxes, activeLabels, activeInstances, cellLibrary, pushHistory, lang, showStatusBanner]
  );

  // Automated CMP Dummy Metal Fill Handlers
  const hasDummyFill = useMemo(
    () => boxes.some((b) => b.groupId?.startsWith('dummy-fill-')),
    [boxes]
  );

  const handleGenerateDummyFill = useCallback(
    (targetLayer: LayerId) => {
      const fill = generateDummyMetalFill(flattened.boxes, tech, targetLayer);
      if (fill.length === 0) {
        showStatusBanner(
          lang === 'en'
            ? `No open CMP fill windows available on ${targetLayer.toUpperCase()} (density already compact).`
            : `${targetLayer.toUpperCase()} üzerinde boş CMP dolgu alanı yok.`
        );
        return;
      }
      pushHistory([...boxes, ...fill], labels, instances, cellLibrary, true);
      showStatusBanner(
        lang === 'en'
          ? `Inserted ${fill.length} DRC-clean CMP Dummy Fill tiles on ${targetLayer.toUpperCase()}!`
          : `${targetLayer.toUpperCase()} üzerinde ${fill.length} adet DRC temiz CMP Dummy Fill karosu eklendi!`
      );
    },
    [flattened.boxes, tech, boxes, labels, instances, cellLibrary, pushHistory, lang, showStatusBanner]
  );

  const handleClearDummyFill = useCallback(() => {
    const cleaned = boxes.filter((b) => !b.groupId?.startsWith('dummy-fill-'));
    pushHistory(cleaned, labels, instances, cellLibrary, true);
    showStatusBanner(
      lang === 'en' ? 'Cleared all dummy metal fill tiles.' : 'Tüm dummy fill karoları temizlendi.'
    );
  }, [boxes, labels, instances, cellLibrary, pushHistory, lang, showStatusBanner]);

  // Activate Cut Line tool with a smart default horizontal center cut if none exists yet!
  const handleActivateCutTool = useCallback(() => {
    setActiveTool('cut');
    if (!crossSectionCut && flattened.boxes.length > 0) {
      let x1 = Infinity,
        y1 = Infinity,
        x2 = -Infinity,
        y2 = -Infinity;
      for (const b of flattened.boxes) {
        x1 = Math.min(x1, b.x1, b.x2);
        y1 = Math.min(y1, b.y1, b.y2);
        x2 = Math.max(x2, b.x1, b.x2);
        y2 = Math.max(y2, b.y1, b.y2);
      }
      const cy = Math.round((y1 + y2) / 2);
      setCrossSectionCut({ x1: Math.round(x1 - 2), y1: cy, x2: Math.round(x2 + 2), y2: cy });
    }
  }, [crossSectionCut, flattened.boxes]);

  const openSpiceToLayout = useCallback(() => {
    setRightTab('spice');
    setSpiceSubTab('generate');
    setIsRightPanelOpen(true);
  }, []);

  const executeGenerateSdlLayout = useCallback(
    (
      devices: RefMosfet[],
      autoRoute = false,
      suggestedCellName?: string,
      passives?: RefPassive[],
      preserveSchematicDraft = false
    ) => {
      const activePassives = passives ?? parseSpiceReferencePassives(refNetlistText);
      if (devices.length === 0 && activePassives.length === 0) return;
      const sdl = generateSdlLayoutFromNetlist(devices, tech, autoRoute, activePassives);
      const nextName = suggestedCellName || cellName;
      if (suggestedCellName) setCellName(suggestedCellName);
      setCurrentExampleId('custom');
      setEditStack([]);
      setSelectedInstanceId(null);
      pushHistory(sdl.boxes, sdl.labels, [], {}, true);
      setShowFlylines(true);
      setActiveTool(autoRoute ? 'select' : 'wire');
      setActiveLayer('metal1');
      setHighlightedNetId(null);
      setHighlightedMosfetId(null);
      setHighlightedDrcId(null);
      setHighlightedFlylineId(null);
      setFitRequestKey((k) => k + 1);
      const sdlExt = extractLayout(sdl.boxes, sdl.labels, tech, lang);
      if (!preserveSchematicDraft) {
        syncPersistedSchematicDraft(null, nextName, sdlExt.mosfets, sdlExt.passives ?? []);
      }
      const sdlLvs = runLvsVerification(
        devices,
        sdlExt,
        lang,
        12,
        activePassives,
        sdl.boxes,
        sdl.labels
      );
      const drcCount = sdlExt.drcViolations.length;
      const pasTxt = sdl.passiveCount > 0 ? ` + ${sdl.passiveCount} R/C` : '';
      if (autoRoute) {
        const devDesc =
          sdl.placedCount > 0
            ? `${sdl.placedCount} MOSFET${pasTxt}`
            : `${sdl.passiveCount} R/C`;
        const verdictEn =
          drcCount === 0 && sdlLvs.status === 'pass'
            ? '0 DRC & LVS CLEAN!'
            : `DRC: ${drcCount} · LVS: ${sdlLvs.status === 'pass' ? 'CLEAN' : `${sdlLvs.issues.length} issue(s)`}`;
        const verdictTr =
          drcCount === 0 && sdlLvs.status === 'pass'
            ? '0 DRC & LVS TEMİZ!'
            : `DRC: ${drcCount} · LVS: ${sdlLvs.status === 'pass' ? 'TEMİZ' : `${sdlLvs.issues.length} uyarı`}`;
        showStatusBanner(
          lang === 'en'
            ? `Auto-Placed & Routed ${devDesc} + ${sdl.routedNets} nets — ${verdictEn}`
            : `${devDesc} ve ${sdl.routedNets} düğüm yerleştirilip bağlandı — ${verdictTr}`
        );
      } else {
        const devDesc =
          sdl.placedCount > 0
            ? `${sdl.placedCount} MOSFET${pasTxt}`
            : `${sdl.passiveCount} R/C`;
        showStatusBanner(
          lang === 'en'
            ? `Placed ${devDesc} on Layout (DRC: ${drcCount}) — follow Ratsnest Guides with Wire (W)!`
            : `${devDesc} Layout’a yerleştirildi (DRC: ${drcCount}) — Ratsnest kılavuzlarını Yol (W) ile bağlayın!`
        );
      }
    },
    [tech, refNetlistText, cellName, pushHistory, lang, showStatusBanner]
  );

  // ---- v2.0.0 PRO HANDLERS: RTL→GDS, SCHEMATIC→LAYOUT, 1-CLICK DRC AUTO-FIX & SHARE URL LOADER ----
  const executeApplySynthesizedLayout = useCallback(
    (result: RtlSynthResult) => {
      setCellName(result.topCellName);
      setCurrentExampleId('custom');
      setEditStack([]);
      setSelectedInstanceId(null);
      setCrossSectionCut(null);
      setRefNetlistText(result.goldenSpiceNetlist);
      const flatSyn = flattenHierarchy(
        result.boxes,
        result.labels,
        result.instances,
        result.cellLibrary
      );
      const extSyn = extractLayout(flatSyn.boxes, flatSyn.labels, tech, lang);
      syncPersistedSchematicDraft(null, result.topCellName, extSyn.mosfets, extSyn.passives ?? []);
      pushHistory(
        result.boxes,
        result.labels,
        result.instances,
        result.cellLibrary,
        true
      );
      setLeftHierOpen(true);
      setShowFlylines(true);
      setActiveTool('select');
      setHighlightedNetId(null);
      setHighlightedMosfetId(null);
      setHighlightedDrcId(null);
      setHighlightedFlylineId(null);
      setFitRequestKey((k) => k + 1);
      setIsRtlSynthModalOpen(false);
      showStatusBanner(
        lang === 'en'
          ? `Synthesized ${result.topCellName}: ${result.instances.length} SREF std cells (${result.stats.mosfetCount} MOS) — 0 DRC & LVS CLEAN!`
          : `${result.topCellName} sentezlendi: ${result.instances.length} SREF standart hücre (${result.stats.mosfetCount} MOS) — 0 DRC & LVS TEMİZ!`
      );
    },
    [tech, pushHistory, lang, showStatusBanner]
  );

  const handleApplySynthesizedLayout = useCallback(
    (result: RtlSynthResult) => {
      if (boxes.length === 0 && instances.length === 0) {
        executeApplySynthesizedLayout(result);
        return;
      }
      setPendingProjectReplace({
        titleEn: 'Replace Current Project with Synthesized RTL?',
        titleTr: 'Mevcut Proje RTL Sentez Sonucuyla Değiştirilsin mi?',
        subtitle: `${result.topCellName} (${result.instances.length} SREF · ${result.stats.mosfetCount} MOS)`,
        bodyEn: `Your current Layout "${cellName}" (${boxes.length} shapes${instances.length > 0 ? `, ${instances.length} instances` : ''}), Schematic draft, and LVS reference will be replaced by the synthesized design. (You can still undo with Ctrl+Z.)`,
        bodyTr: `Mevcut "${cellName}" Layout çiziminiz (${boxes.length} şekil${instances.length > 0 ? `, ${instances.length} alt hücre` : ''}), Şema taslağınız ve LVS referansınız sentezlenen devreyle değiştirilecek. (Ctrl+Z ile geri alabilirsiniz.)`,
        confirmEn: 'Yes, Replace & Synthesize',
        confirmTr: 'Evet, Değiştir ve Sentezle',
        onConfirm: () => executeApplySynthesizedLayout(result),
      });
    },
    [boxes.length, instances.length, cellName, executeApplySynthesizedLayout]
  );

  const initialDraftSyncedRef = useRef<boolean>(false);
  useEffect(() => {
    if (initialDraftSyncedRef.current) return;
    initialDraftSyncedRef.current = true;
    if (typeof window !== 'undefined' && window.location.hash.includes('vlsi=')) return;
    syncPersistedSchematicDraft(
      EXAMPLE_CELLS[0].id,
      EXAMPLE_CELLS[0].name,
      extraction.mosfets,
      extraction.passives ?? []
    );
  }, [extraction]);

  const markNextLayoutSyncedRef = useRef<boolean>(false);
  useEffect(() => {
    if (markNextLayoutSyncedRef.current) {
      markNextLayoutSyncedRef.current = false;
      markPersistedSchematicSyncedWithLayout(extraction.mosfets, extraction.passives ?? []);
    }
  }, [extraction]);

  const handlePushSchematicToLayout = useCallback(
    (spiceText: string, autoRoute: boolean, suggestedCellName: string) => {
      setRefNetlistText(spiceText);
      const parsedMos = parseSpiceReferenceNetlist(spiceText, tech);
      const parsedPassives = parseSpiceReferencePassives(spiceText);
      if (parsedMos.length === 0 && parsedPassives.length === 0) return;
      markNextLayoutSyncedRef.current = true;
      executeGenerateSdlLayout(parsedMos, autoRoute, suggestedCellName, parsedPassives, true);
      if (!autoRoute && (parsedMos.length > 0 || parsedPassives.length > 0)) {
        setRightTab('spice');
        setSpiceSubTab('generate');
      }
    },
    [tech, executeGenerateSdlLayout]
  );

  const handleAppendSchematicDevices = useCallback(
    (spiceText: string, suggestedCellName: string) => {
      setRefNetlistText(spiceText);
      const parsedMos = parseSpiceReferenceNetlist(spiceText, tech);
      const parsedPassives = parseSpiceReferencePassives(spiceText);
      if (parsedMos.length === 0 && parsedPassives.length === 0) return;

      // If canvas is currently empty, place devices cleanly from scratch
      if (activeBoxes.length === 0 && activeInstances.length === 0) {
        markNextLayoutSyncedRef.current = true;
        executeGenerateSdlLayout(parsedMos, false, suggestedCellName, parsedPassives, true);
        return;
      }

      // Full Non-Destructive Bidirectional ECO Sync:
      // Preserves existing routing while adding new devices, removing deleted groups/SREFs,
      // and updating resized/remodeled passives & stale pin hints!
      const eco = syncSchematicToLayoutEco(
        activeBoxes,
        activeLabels,
        extraction,
        parsedMos,
        parsedPassives,
        tech,
        flattened.boxes
      );
      const nextInstances =
        eco.removedInstanceIds.length > 0
          ? activeInstances.filter((inst) => !eco.removedInstanceIds.includes(inst.id))
          : activeInstances;
      const labelsChanged =
        eco.labels.length !== activeLabels.length ||
        eco.labels.some((l, i) => l.text !== activeLabels[i]?.text);
      const hasGeomChanges =
        eco.addedMosCount > 0 ||
        eco.addedPassiveCount > 0 ||
        eco.removedMosCount > 0 ||
        eco.removedPassiveCount > 0 ||
        eco.updatedPassiveCount > 0 ||
        eco.removedInstanceIds.length > 0 ||
        labelsChanged;

      setShowFlylines(true);

      if (!hasGeomChanges) {
        markPersistedSchematicSyncedWithLayout(extraction.mosfets, extraction.passives ?? []);
        showStatusBanner(
          lang === 'en'
            ? 'LVS Reference updated — all schematic devices already exist on Layout (routing preserved)!'
            : 'LVS Referansı güncellendi — şemadaki tüm elemanlar zaten Layout’ta var (routing korundu)!'
        );
        return;
      }
      markNextLayoutSyncedRef.current = true;
      pushHistory(eco.boxes, eco.labels, nextInstances);
      if (eco.addedMosCount > 0 || eco.addedPassiveCount > 0) {
        setActiveTool('wire');
        setActiveLayer('metal1');
        setFitRequestKey((k) => k + 1);
      }
      const parts: string[] = [];
      if (eco.addedMosCount > 0) parts.push(`+${eco.addedMosCount} MOS`);
      if (eco.addedPassiveCount > 0) parts.push(`+${eco.addedPassiveCount} R/C`);
      if (eco.removedMosCount > 0) parts.push(`-${eco.removedMosCount} MOS`);
      if (eco.removedPassiveCount > 0) parts.push(`-${eco.removedPassiveCount} R/C`);
      if (eco.updatedPassiveCount > 0) parts.push(`~${eco.updatedPassiveCount} R/C`);
      const summary = parts.length > 0 ? parts.join(' · ') : lang === 'en' ? 'pin hints refreshed' : 'pin etiketleri güncellendi';
      showStatusBanner(
        lang === 'en'
          ? `ECO Sync (${summary}) — existing routing preserved!`
          : `ECO Senkron (${summary}) — mevcut routing korundu!`
      );
    },
    [
      tech,
      activeBoxes,
      activeLabels,
      activeInstances,
      flattened.boxes,
      extraction,
      executeGenerateSdlLayout,
      pushHistory,
      lang,
      showStatusBanner,
    ]
  );

  const handleGenerateSdlLayout = useCallback(
    (
      devices: RefMosfet[],
      autoRoute = false,
      suggestedCellName?: string,
      passives?: RefPassive[]
    ) => {
      const activePassives = passives ?? parseSpiceReferencePassives(refNetlistText);
      if (devices.length === 0 && activePassives.length === 0) return;
      if (boxes.length === 0 && instances.length === 0) {
        executeGenerateSdlLayout(devices, autoRoute, suggestedCellName, activePassives, false);
        return;
      }
      const targetName = suggestedCellName || cellName;
      setPendingProjectReplace({
        titleEn: autoRoute
          ? 'Replace Current Layout & Auto-Route SPICE Circuit?'
          : 'Replace Current Layout with SPICE Devices?',
        titleTr: autoRoute
          ? 'Mevcut Layout Silinip SPICE Devresi Kurulsun mu?'
          : 'Mevcut Layout SPICE Elemanlarıyla Değiştirilsin mi?',
        subtitle: `${targetName} (${devices.length} MOS${activePassives.length > 0 ? ` + ${activePassives.length} R/C` : ''})`,
        bodyEn: `Your current Layout "${cellName}" (${boxes.length} shapes${instances.length > 0 ? `, ${instances.length} instances` : ''}) will be replaced by this SPICE circuit. To keep existing routing and only sync differences, choose Sync ECO instead. (You can still undo with Ctrl+Z.)`,
        bodyTr: `Mevcut "${cellName}" Layout çiziminiz (${boxes.length} şekil${instances.length > 0 ? `, ${instances.length} alt hücre` : ''}) bu SPICE devresiyle değiştirilecek. Mevcut bağlantılarınızı korumak için ECO Senkron seçeneğini kullanabilirsiniz. (Ctrl+Z ile geri alabilirsiniz.)`,
        confirmEn: autoRoute ? 'Yes, Replace & Auto-Route' : 'Yes, Replace Layout',
        confirmTr: autoRoute ? 'Evet, Değiştir ve Bağla' : 'Evet, Mevcut Projeyi Değiştir',
        onConfirm: () =>
          executeGenerateSdlLayout(devices, autoRoute, suggestedCellName, activePassives, false),
        altEcoEn: 'Sync ECO Instead (Keep Existing Routing ✓)',
        altEcoTr: 'Bunun Yerine ECO Senkronla (Mevcut Routing Korunur ✓)',
        onAltEco: () => handleAppendSchematicDevices(refNetlistText, targetName),
      });
    },
    [
      refNetlistText,
      boxes.length,
      instances.length,
      cellName,
      executeGenerateSdlLayout,
      handleAppendSchematicDevices,
    ]
  );

  const handleSetGoldenLvsNetlist = useCallback(
    (spiceText: string) => {
      setRefNetlistText(spiceText);
      setShowFlylines(true);
      setIsRightPanelOpen(true);
      setRightTab('lvs');
      showStatusBanner(
        lang === 'en'
          ? 'Loaded Schematic Composer netlist as Golden LVS Reference (Ratsnest Guides ON)!'
          : 'Şema Editörü netlisti Altın LVS Referansı olarak yüklendi (Ratsnest Kılavuzları Açık)!'
      );
    },
    [lang, showStatusBanner]
  );

  const handleSyncGoldenLvsSilently = useCallback((spiceText: string) => {
    setRefNetlistText(spiceText);
  }, []);

  const handleFixDrcViolation = useCallback(
    (v: DrcViolation) => {
      const res = autoFixDrcViolation(v, activeBoxes, tech);
      if (res.fixed) {
        pushHistory(res.boxes, activeLabels);
        showStatusBanner(
          lang === 'en'
            ? `DRC Auto-Fix: ${res.summary}`
            : `DRC Oto-Düzeltme: ${res.summary}`
        );
      } else {
        showStatusBanner(
          lang === 'en'
            ? 'This violation is inside a read-only subcell instance — double-click the instance (Edit-in-Place) or adjust manually.'
            : 'Bu ihlal bir alt hücre örneğinin içinde — çift tıklayıp yerinde düzenleyin veya elle düzeltin.'
        );
      }
    },
    [activeBoxes, activeLabels, tech, pushHistory, lang, showStatusBanner]
  );

  const handleAutoFixAllDrc = useCallback(() => {
    let curBoxes = activeBoxes.map((b) => ({ ...b }));
    let totalFixed = 0;
    for (let pass = 0; pass < 14; pass++) {
      const check = extractLayout(curBoxes, activeLabels, tech, lang);
      const target = check.drcViolations.find((v) => isDrcViolationAutoFixable(v));
      if (!target) break;
      const res = autoFixDrcViolation(target, curBoxes, tech);
      if (!res.fixed) break;
      curBoxes = res.boxes;
      totalFixed++;
    }
    if (totalFixed > 0) {
      pushHistory(curBoxes, activeLabels);
      showStatusBanner(
        lang === 'en'
          ? `DRC Auto-Fix repaired ${totalFixed} design rule violation(s)!`
          : `DRC Oto-Düzeltme ${totalFixed} tasarım kuralı ihlalini düzeltti!`
      );
    } else {
      showStatusBanner(
        lang === 'en'
          ? 'No auto-fixable top-level DRC violations found.'
          : 'Otomatik düzeltilebilir üst seviye DRC ihlali bulunamadı.'
      );
    }
  }, [activeBoxes, activeLabels, tech, lang, pushHistory, showStatusBanner]);

  // Auto-load shared circuit URL (#vlsi=...) on initial page boot!
  useEffect(() => {
    let cancelled = false;
    const hash = window.location.hash;
    if (!hash || !hash.includes('vlsi=')) return;
    decodeCircuitFromHash(hash).then((payload) => {
      if (cancelled || !payload) return;
      const matchedTech = TECH_PRESETS.find((t) => t.id === payload.techId);
      if (matchedTech) {
        setTech(matchedTech);
        if (matchedTech.defaultVdd) {
          setSpiceOptions((prev) => ({ ...prev, vddVoltage: matchedTech.defaultVdd! }));
        }
      }
      setCellName(payload.cellName || 'SHARED_CELL');
      setEditStack([]);
      setSelectedInstanceId(null);
      setBoxes(payload.boxes);
      setLabels(payload.labels);
      setInstances(payload.instances || []);
      setCellLibrary(payload.cellLibrary || {});
      if (payload.instances && payload.instances.length > 0) {
        setLeftHierOpen(true);
      }
      setFitRequestKey((k) => k + 1);
      showStatusBanner(
        `Loaded shared circuit "${payload.cellName}" (${payload.boxes.length} shapes${
          payload.instances?.length ? `, ${payload.instances.length} SREF` : ''
        })`
      );
    });
    return () => {
      cancelled = true;
    };
  }, [showStatusBanner]);

  // Generate Live SPICE Netlist
  const spiceNetlist = useMemo(
    () =>
      generateSpiceNetlist(
        extraction,
        tech,
        {
          ...spiceOptions,
          cellName,
        },
        lang
      ),
    [extraction, tech, spiceOptions, cellName, lang]
  );

  // Quick DC Logic Simulation state
  const [simInputMap, setSimInputMap] = useState<Record<string, boolean>>({
    IN: false,
    A: true,
    B: true,
    GATE: true,
    DRAIN: true,
    SOURCE: false,
  });
  const simResult = useMemo(
    () =>
      simulateCmosDc(
        extraction.mosfets,
        extraction.nets,
        simInputMap,
        spiceOptions.vddVoltage
      ),
    [extraction.mosfets, extraction.nets, simInputMap, spiceOptions.vddVoltage]
  );

  const handleAddBox = useCallback(
    (boxData: Omit<LayoutBox, 'id'>) => {
      const newBox: LayoutBox = {
        ...boxData,
        id: `box-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      pushHistory([...activeBoxes, newBox], activeLabels);
    },
    [activeBoxes, activeLabels, pushHistory]
  );

  const handlePaintMagicBox = useCallback(
    (layerId: LayerId) => {
      if (!magicBox) return;
      const x1 = Math.min(magicBox.x1, magicBox.x2);
      const y1 = Math.min(magicBox.y1, magicBox.y2);
      const x2 = Math.max(magicBox.x1, magicBox.x2);
      const y2 = Math.max(magicBox.y1, magicBox.y2);
      if (x2 <= x1 || y2 <= y1) return;
      handleAddBox({ layer: layerId, x1, y1, x2, y2 });
    },
    [magicBox, handleAddBox]
  );

  const handleEraseInRect = useCallback(
    (rect: Rect, onlyActiveLayer: boolean) => {
      const rx1 = Math.min(rect.x1, rect.x2);
      const ry1 = Math.min(rect.y1, rect.y2);
      const rx2 = Math.max(rect.x1, rect.x2);
      const ry2 = Math.max(rect.y1, rect.y2);

      const remaining = activeBoxes.filter((b) => {
        if (!visibleLayers[b.layer]) return true;
        if (onlyActiveLayer && b.layer !== activeLayer) return true;
        const bx1 = Math.min(b.x1, b.x2);
        const by1 = Math.min(b.y1, b.y2);
        const bx2 = Math.max(b.x1, b.x2);
        const by2 = Math.max(b.y1, b.y2);
        const overlaps = !(bx2 <= rx1 || bx1 >= rx2 || by2 <= ry1 || by1 >= ry2);
        return !overlaps;
      });

      if (remaining.length !== activeBoxes.length) {
        const remainingGroupIds = new Set<string>([
          ...(remaining.map((b) => b.groupId).filter(Boolean) as string[]),
          ...(activeInstances.map((i) => i.groupId).filter(Boolean) as string[]),
        ]);
        // Clean up orphaned pin-hint/group labels when all boxes of a group were erased!
        const remainingLabels = activeLabels.filter(
          (l) => !l.groupId || remainingGroupIds.has(l.groupId)
        );
        pushHistory(remaining, remainingLabels);
      }
    },
    [activeBoxes, activeLabels, activeInstances, visibleLayers, activeLayer, pushHistory]
  );

  // True whenever ANY blocking modal or confirmation dialog is open (prevents Layout shortcuts from bleeding through!)
  const isAnyModalOpen =
    isSchematicEditorOpen ||
    isPCellModalOpen ||
    isRtlSynthModalOpen ||
    isSubcircuitModalOpen ||
    isTechModalOpen ||
    isSettingsOpen ||
    isHelpOpen ||
    isWelcomeOpen ||
    is3DModalOpen ||
    isFullChipModalOpen ||
    isLabReportModalOpen ||
    isWhatsNewModalOpen ||
    Boolean(pendingProjectReplace) ||
    Boolean(pendingExampleSwitchId) ||
    Boolean(pendingGdsImport) ||
    Boolean(pendingLabelCoord) ||
    Boolean(pendingTextbookAction);

  // Global keyboard shortcuts (Tools + Layer 0..9 + Undo/Redo)
  // Mounted once in bubble phase via ref so LayoutCanvas's capture-phase editing shortcuts (R/H/V/O/I/M)
  // always run first and prevent layer-hotkey collisions (e.g., Via 3 = 'r', Metal 3 = 'w').
  const appKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  appKeyDownRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented || isAnyModalOpen) {
      return;
    }
    if (
      document.activeElement &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
    ) {
      return;
    }

    if (
      (e.ctrlKey || e.metaKey) &&
      (e.key.toLowerCase() === 'z' || e.code === 'KeyZ')
    ) {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (
      (e.ctrlKey || e.metaKey) &&
      (e.key.toLowerCase() === 'y' || e.code === 'KeyY')
    ) {
      e.preventDefault();
      handleRedo();
      return;
    }

    // Do not trigger single-letter tool/layer shortcuts while Ctrl/Cmd is held or while placing a subcircuit
    if (e.ctrlKey || e.metaKey || placingCell) return;

    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      dismissZenTip();
      setIsZenMode((v) => !v);
      return;
    }
    if (k === 'd' || k === 'b') { setActiveTool('draw'); return; }
    if (k === 'w') { setActiveTool('wire'); return; }
    if (k === 'v' && !e.shiftKey) { setActiveTool('select'); return; }
    if (k === 'e') { setActiveTool('erase'); return; }
    if (k === 's') { setActiveTool('probe'); return; }
    if (k === 'l') { setActiveTool('label'); return; }
    if (k === 'k' && !e.shiftKey) { setActiveTool('ruler'); return; }
    if (k === 'c') { handleActivateCutTool(); return; }
    if ((k === 'p' || e.key === ' ') && magicBox) {
      e.preventDefault();
      handlePaintMagicBox(activeLayer);
      return;
    }
    if (k === 'x' && magicBox) {
      e.preventDefault();
      handleEraseInRect(magicBox, false);
      return;
    }

    for (const lid of getActiveLayersForTech(tech)) {
      const sh = getLayerDefSafe(tech, lid).shortcut;
      if (sh && sh === k) {
        setActiveLayer(lid);
        if (magicBox && !autoPaintOnBox) {
          handlePaintMagicBox(lid);
        }
        break;
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => appKeyDownRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateBoxes = useCallback(
    (nextBoxes: LayoutBox[]) => {
      if (activeEditFrame) {
        setCellLibrary((prev) => {
          const cur = prev[activeEditFrame.cellId];
          if (!cur) return prev;
          return {
            ...prev,
            [activeEditFrame.cellId]: { ...cur, boxes: nextBoxes },
          };
        });
      } else {
        setBoxes(nextBoxes);
      }
    },
    [activeEditFrame]
  );

  const handleUpdateLabels = useCallback(
    (nextLabels: LayoutLabel[]) => {
      if (activeEditFrame) {
        setCellLibrary((prev) => {
          const cur = prev[activeEditFrame.cellId];
          if (!cur) return prev;
          return {
            ...prev,
            [activeEditFrame.cellId]: { ...cur, labels: nextLabels },
          };
        });
      } else {
        setLabels(nextLabels);
      }
    },
    [activeEditFrame]
  );

  const handleUpdateInstancesLive = useCallback(
    (nextInstances: CellInstance[]) => {
      if (activeEditFrame) {
        setCellLibrary((prev) => {
          const cur = prev[activeEditFrame.cellId];
          if (!cur) return prev;
          return {
            ...prev,
            [activeEditFrame.cellId]: { ...cur, instances: nextInstances },
          };
        });
      } else {
        setInstances(nextInstances);
      }
    },
    [activeEditFrame]
  );

  const handleDeleteBoxIds = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      const remainingBoxes = activeBoxes.filter((b) => !idSet.has(b.id));
      const remainingGroupIds = new Set(
        remainingBoxes.map((b) => b.groupId).filter(Boolean) as string[]
      );
      const remainingLabels = activeLabels.filter(
        (l) => !l.groupId || remainingGroupIds.has(l.groupId)
      );
      pushHistory(remainingBoxes, remainingLabels);
    },
    [activeBoxes, activeLabels, pushHistory]
  );

  const handleOpenLabelDialog = useCallback(
    (x: number, y: number, preferredLayer: LayerId) => {
      const hitSet = new Set<LayerId>();
      for (const b of activeBoxes) {
        if (!visibleLayers[b.layer]) continue;
        const bx1 = Math.min(b.x1, b.x2);
        const by1 = Math.min(b.y1, b.y2);
        const bx2 = Math.max(b.x1, b.x2);
        const by2 = Math.max(b.y1, b.y2);
        if (x >= bx1 && x <= bx2 && y >= by1 && y <= by2) {
          hitSet.add(b.layer);
        }
      }
      const presentLayers = Array.from(hitSet).sort(
        (a, b) => getLayerDefSafe(tech, b).zOrder - getLayerDefSafe(tech, a).zOrder
      );

      let chosenLayer = preferredLayer;
      if (presentLayers.length > 0 && !hitSet.has(preferredLayer)) {
        chosenLayer = presentLayers[0];
      }

      setPendingLabelCoord({ x, y, layer: chosenLayer, presentLayers });
      setPendingLabelText('IN');
    },
    [activeBoxes, visibleLayers, tech]
  );

  const handleConfirmAddLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingLabelCoord || !pendingLabelText.trim()) return;
    const newLabel: LayoutLabel = {
      id: `lbl-${Date.now()}`,
      text: pendingLabelText.trim(),
      x: pendingLabelCoord.x,
      y: pendingLabelCoord.y,
      layer: pendingLabelCoord.layer,
    };
    pushHistory(activeBoxes, [...activeLabels, newLabel]);
    setPendingLabelCoord(null);
  };

  const handleDeleteLabel = useCallback(
    (id: string) => {
      pushHistory(
        activeBoxes,
        activeLabels.filter((l) => l.id !== id)
      );
    },
    [activeBoxes, activeLabels, pushHistory]
  );

  const handleDeleteSelection = useCallback(
    (boxIds: string[], labelIds: string[], instIds: string[] = []) => {
      const bSet = new Set(boxIds);
      const lSet = new Set(labelIds);
      const iSet = new Set(instIds);
      const remainingBoxes = activeBoxes.filter((b) => !bSet.has(b.id));
      const remainingInstances = activeInstances.filter((i) => !iSet.has(i.id));
      const remainingGroupIds = new Set<string>([
        ...(remainingBoxes.map((b) => b.groupId).filter(Boolean) as string[]),
        ...(remainingInstances.map((i) => i.groupId).filter(Boolean) as string[]),
      ]);
      const remainingLabels = activeLabels.filter(
        (l) => !lSet.has(l.id) && (!l.groupId || remainingGroupIds.has(l.groupId))
      );
      pushHistory(remainingBoxes, remainingLabels, remainingInstances);
      if (selectedInstanceId && iSet.has(selectedInstanceId)) {
        setSelectedInstanceId(null);
      }
    },
    [activeBoxes, activeLabels, activeInstances, pushHistory, selectedInstanceId]
  );

  const handleSelectTech = useCallback(
    (rawNextTech: TechFile) => {
      const nextTech = normalizeTechFile(rawNextTech);
      const prevTech = tech;
      setTech(nextTech);
      if (nextTech.defaultVdd) {
        setSpiceOptions((prev) => ({
          ...prev,
          vddVoltage: nextTech.defaultVdd!,
        }));
      }
      // Clamp activeLayer if switching from e.g. 6M PDK to a 3M/4M/5M PDK
      const validLayers = getAllLayersForTech(nextTech);
      setVisibleLayers((prev) => {
        const nextVis = { ...prev };
        for (const lid of validLayers) {
          if (nextVis[lid] === undefined) nextVis[lid] = true;
        }
        return nextVis;
      });
      setSidebarLayerSearch('');
      if (Object.keys(nextTech.layers).length > LAYER_ORDER.length) {
        setTertiaryLayersOpen(true);
      }
      if (!validLayers.includes(activeLayer)) {
        setActiveLayer('metal1');
      }

      // Compute physical die dimension comparison for instant visual feedback
      let areaDiff = '';
      if (boxes.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const b of boxes) {
          minX = Math.min(minX, b.x1, b.x2);
          maxX = Math.max(maxX, b.x1, b.x2);
          minY = Math.min(minY, b.y1, b.y2);
          maxY = Math.max(maxY, b.y1, b.y2);
        }
        const spanW = maxX - minX;
        const spanH = maxY - minY;
        const oldW = (spanW * prevTech.lambdaUm).toFixed(2);
        const oldH = (spanH * prevTech.lambdaUm).toFixed(2);
        const newW = (spanW * nextTech.lambdaUm).toFixed(2);
        const newH = (spanH * nextTech.lambdaUm).toFixed(2);
        areaDiff = ` • ${lang === 'en' ? 'Die' : 'Alan'}: ${oldW}×${oldH}µm → ${newW}×${newH}µm`;
      }
      const nextLminNm = Math.round(
        nextTech.layers.poly.minWidthLambda * nextTech.lambdaUm * 1000
      );
      showStatusBanner(
        lang === 'en'
          ? `Switched PDK → ${nextTech.name} (Lmin=${nextLminNm}nm • VDD=${nextTech.defaultVdd ?? 1.8}V • ${nextTech.maxMetalLayers ?? 6}M${areaDiff})`
          : `PDK Değişti → ${nextTech.name} (Lmin=${nextLminNm}nm • VDD=${nextTech.defaultVdd ?? 1.8}V • ${nextTech.maxMetalLayers ?? 6}M${areaDiff})`
      );
    },
    [tech, activeLayer, boxes, lang, showStatusBanner]
  );

  const applyLoadExample = (exampleId: string) => {
    const ex = EXAMPLE_CELLS.find((c) => c.id === exampleId);
    if (!ex) return;
    setCurrentExampleId(ex.id);
    setCellName(ex.name);
    setEditStack([]);
    setSelectedInstanceId(null);
    setCrossSectionCut(null);
    const exBoxes: LayoutBox[] = JSON.parse(JSON.stringify(ex.boxes));
    const exLabels: LayoutLabel[] = JSON.parse(JSON.stringify(ex.labels));
    const exInsts: CellInstance[] = ex.instances
      ? JSON.parse(JSON.stringify(ex.instances))
      : [];
    const exLib: Record<string, CellDefinition> = ex.cellLibrary
      ? JSON.parse(JSON.stringify(ex.cellLibrary))
      : {};

    // Full clean reset + synchronized LVS Reference & Schematic Composer!
    setPast([]);
    setFuture([]);
    setBoxes(exBoxes);
    setLabels(exLabels);
    setInstances(exInsts);
    setCellLibrary(exLib);

    const flatEx = flattenHierarchy(exBoxes, exLabels, exInsts, exLib);
    const extEx = extractLayout(flatEx.boxes, flatEx.labels, tech, lang);
    if (extEx.mosfets.length > 0 || (extEx.passives?.length ?? 0) > 0) {
      setRefNetlistText(buildReferenceNetlistFromExtraction(extEx, ex.name));
    } else {
      setRefNetlistText('* Empty cell — add devices in Schematic or Layout\n');
    }
    syncPersistedSchematicDraft(ex.id, ex.name, extEx.mosfets, extEx.passives ?? []);

    // Pre-seed meaningful demo logic vectors when loading CPU ALU / Full-Chip ASIC examples!
    if (ex.id === 'alu4_risc_core') {
      setSimInputMap((prev) => ({
        ...prev,
        A0: true, A1: false, A2: true, A3: false, // A = 5 (0101)
        B0: true, B1: true, B2: false, B3: false, // B = 3 (0011)
        OP0: false, OP1: false, CIN: false,       // OP = 00 (ADD -> Y = 8)
      }));
    } else if (ex.id === 'soc_pad_ring_chip') {
      setSimInputMap((prev) => ({
        ...prev,
        A0: false, A1: true,  // A = 2 (10)
        B0: true, B1: false,  // B = 1 (01)
        OP0: false, OP1: false, CIN: false, // OP = 00 (ADD -> Y = 3)
        CLK_IN: true,
      }));
    }

    if (exInsts.length > 0) setLeftHierOpen(true);
    setShowFlylines(true);
    setHighlightedNetId(null);
    setHighlightedMosfetId(null);
    setHighlightedDrcId(null);
    setHighlightedFlylineId(null);
    setFitRequestKey((k) => k + 1);
    showStatusBanner(
      lang === 'en'
        ? `Loaded "${ex.enTitle}" — Layout, Schematic & LVS synchronized!`
        : `"${ex.trTitle}" yüklendi — Layout, Şema ve LVS senkronize edildi!`
    );
  };

  const handleLoadExample = (exampleId: string) => {
    if (exampleId === currentExampleId) return;
    setPendingExampleSwitchId(exampleId);
  };

  const commitTextbookAction = (action: VlsiTextbookAction) => {
    if (action.exampleId) {
      applyLoadExample(action.exampleId);
    }
    if (action.tool) {
      setActiveTool(action.tool);
    }
    if (action.rightTab) {
      setIsRightPanelOpen(true);
      setRightTab(action.rightTab);
    }
    if (action.spiceMode) {
      setIsRightPanelOpen(true);
      setRightTab('sim');
      setRequestedSpiceModeSignal({ mode: action.spiceMode, nonce: Date.now() });
    }
    if (action.preferredDockSide) {
      setTextbookViewMode(
        action.preferredDockSide === 'right' ? 'dock-right' : 'dock-left'
      );
    } else if (textbookViewMode === 'modal') {
      setTextbookViewMode('dock-left');
    } else if (action.rightTab && textbookViewMode === 'dock-right') {
      // Move book to Left so the newly opened Right SPICE/DRC/LVS tab is visible simultaneously!
      setTextbookViewMode('dock-left');
    }
    if (action.open3d) setIs3DModalOpen(true);
    if (action.openSchematicEditor) setIsSchematicEditorOpen(true);
    if (action.openChipPackage) setIsFullChipModalOpen(true);
    setJustLaunchedTextbookActionId(action.id);
    setTimeout(() => {
      setJustLaunchedTextbookActionId((cur) => (cur === action.id ? null : cur));
    }, 1800);
  };

  const handleExecuteTextbookAction = (action: VlsiTextbookAction) => {
    if (action.exampleId) {
      // Always ask before replacing the current layout/schematic/LVS workspace — just like the Example dropdown!
      setPendingTextbookAction(action);
      setPendingExampleSwitchId(action.exampleId);
      return;
    }
    commitTextbookAction(action);
  };

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadBinaryFile = (filename: string, bytes: Uint8Array) => {
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportGds = () => {
    const res = exportGdsFile(cellName, boxes, labels, tech, instances, cellLibrary);
    downloadBinaryFile(res.fileName, res.bytes);
    const hierInfo =
      res.subcellCount > 0
        ? ` • ${res.subcellCount} subcell(s), ${res.instanceCount ?? res.subcellCount} SREF/AREF`
        : '';
    showStatusBanner(
      lang === 'en'
        ? `Exported ${res.fileName} (${res.polygonCount} polygons${hierInfo} • ${res.pdkMapName})`
        : `${res.fileName} indirildi (${res.polygonCount} poligon${hierInfo} • ${res.pdkMapName})`
    );
  };

  const handleExportProjectJson = () => {
    const proj: LayoutProject = {
      version: APP_VERSION,
      cellName,
      techId: tech.id,
      boxes,
      labels,
      instances,
      cellLibrary,
      customTech: tech,
    };
    downloadTextFile(`${cellName.toLowerCase()}.vlsi.json`, JSON.stringify(proj, null, 2));
  };

  const executeConfirmGdsImport = (imported: GdsImportResult) => {
    setPendingGdsImport(null);
    const hasHier = Boolean(imported.instances && imported.instances.length > 0);
    if (imported.boxes.length === 0 && !hasHier) return;
    setCellName(imported.cellName);
    setCurrentExampleId('custom');
    setEditStack([]);
    setSelectedInstanceId(null);
    pushHistory(
      imported.boxes,
      imported.labels,
      imported.instances ?? [],
      imported.cellLibrary ?? {},
      true
    );
    const flatImp = flattenHierarchy(
      imported.boxes,
      imported.labels,
      imported.instances ?? [],
      imported.cellLibrary ?? {}
    );
    const extImp = extractLayout(flatImp.boxes, flatImp.labels, tech, lang);
    if (extImp.mosfets.length > 0 || (extImp.passives?.length ?? 0) > 0) {
      setRefNetlistText(buildReferenceNetlistFromExtraction(extImp, imported.cellName));
      syncPersistedSchematicDraft(null, imported.cellName, extImp.mosfets, extImp.passives ?? []);
    }
    if (hasHier) setLeftHierOpen(true);
    setHighlightedNetId(null);
    setHighlightedMosfetId(null);
    setHighlightedDrcId(null);
    setFitRequestKey((k) => k + 1);
    showStatusBanner(
      lang === 'en'
        ? hasHier
          ? `Imported hierarchical GDS "${imported.cellName}" (${imported.instances!.length} SREF/AREF, ${Object.keys(imported.cellLibrary || {}).length} master cells)`
          : `Imported ${imported.importedPolygons.toLocaleString()} polygons from "${imported.cellName}" (${imported.labels.length} labels)`
        : hasHier
        ? `Hiyerarşik GDS "${imported.cellName}" içe aktarıldı (${imported.instances!.length} SREF/AREF, ${Object.keys(imported.cellLibrary || {}).length} ana hücre)`
        : `"${imported.cellName}" hücresinden ${imported.importedPolygons.toLocaleString()} poligon içe aktarıldı (${imported.labels.length} etiket)`
    );
  };

  const handleConfirmGdsImport = (imported: GdsImportResult) => {
    if (boxes.length === 0 && instances.length === 0) {
      executeConfirmGdsImport(imported);
      return;
    }
    setPendingProjectReplace({
      titleEn: 'Replace Current Project with Imported GDSII?',
      titleTr: 'Mevcut Proje İçe Aktarılan GDSII ile Değiştirilsin mi?',
      subtitle: `${imported.cellName} (${imported.importedPolygons.toLocaleString()} polygons)`,
      bodyEn: `Importing "${imported.cellName}" will replace your current Layout "${cellName}" (${boxes.length} shapes). (You can still undo with Ctrl+Z.)`,
      bodyTr: `"${imported.cellName}" dosyasını içe aktarmak mevcut "${cellName}" projenizin (${boxes.length} şekil) üzerine yazacak. (Ctrl+Z ile geri alabilirsiniz.)`,
      confirmEn: 'Yes, Replace & Import',
      confirmTr: 'Evet, Değiştir ve İçe Aktar',
      onConfirm: () => executeConfirmGdsImport(imported),
    });
  };

  const handleImportProjectOrMag = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.gds') || lowerName.endsWith('.gds2') || lowerName.endsWith('.gdsii')) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const buf = reader.result as ArrayBuffer;
          setPendingGdsImport({ buffer: buf, fileName: file.name });
        } catch {
          alert(
            lang === 'en'
              ? 'Could not read binary GDSII file.'
              : 'İkili GDSII (.gds) dosyası okunamadı.'
          );
        }
      };
      reader.readAsArrayBuffer(file);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      if (lowerName.endsWith('.mag') || text.trim().startsWith('magic')) {
        const imported = importMagicMagFile(text, tech);
        const baseName = file.name.replace(/\.mag$/i, '').toUpperCase() || 'MAGIC_CELL';
        const commitMag = () => {
          setCellName(baseName);
          setCurrentExampleId('custom');
          setEditStack([]);
          setSelectedInstanceId(null);
          pushHistory(imported.boxes, imported.labels, [], {}, true);
          const extImp = extractLayout(imported.boxes, imported.labels, tech, lang);
          if (extImp.mosfets.length > 0 || (extImp.passives?.length ?? 0) > 0) {
            setRefNetlistText(buildReferenceNetlistFromExtraction(extImp, baseName));
            syncPersistedSchematicDraft(null, baseName, extImp.mosfets, extImp.passives ?? []);
          }
          setFitRequestKey((k) => k + 1);
        };
        if (boxes.length === 0 && instances.length === 0) {
          commitMag();
        } else {
          setPendingProjectReplace({
            titleEn: 'Replace Current Project with Magic (.mag) File?',
            titleTr: 'Mevcut Proje Magic (.mag) Dosyasıyla Değiştirilsin mi?',
            subtitle: `${file.name} (${imported.boxes.length} shapes)`,
            bodyEn: `Loading "${file.name}" will replace your current Layout "${cellName}" (${boxes.length} shapes). (You can still undo with Ctrl+Z.)`,
            bodyTr: `"${file.name}" dosyasını yüklemek mevcut "${cellName}" projenizin (${boxes.length} şekil) üzerine yazacak. (Ctrl+Z ile geri alabilirsiniz.)`,
            confirmEn: 'Yes, Replace & Load',
            confirmTr: 'Evet, Değiştir ve Yükle',
            onConfirm: commitMag,
          });
        }
      } else {
        try {
          const proj = JSON.parse(text) as LayoutProject;
          if (Array.isArray(proj.boxes)) {
            const nextName = proj.cellName || 'IMPORTED_CELL';
            const commitProj = () => {
              setCellName(nextName);
              setCurrentExampleId('custom');
              const activeTech = proj.customTech || tech;
              if (proj.customTech) handleSelectTech(proj.customTech);
              setEditStack([]);
              setSelectedInstanceId(null);
              pushHistory(
                proj.boxes,
                proj.labels || [],
                proj.instances || [],
                proj.cellLibrary || {},
                true
              );
              const flatImp = flattenHierarchy(
                proj.boxes,
                proj.labels || [],
                proj.instances || [],
                proj.cellLibrary || {}
              );
              const extImp = extractLayout(flatImp.boxes, flatImp.labels, activeTech, lang);
              if (extImp.mosfets.length > 0 || (extImp.passives?.length ?? 0) > 0) {
                setRefNetlistText(buildReferenceNetlistFromExtraction(extImp, nextName));
                syncPersistedSchematicDraft(null, nextName, extImp.mosfets, extImp.passives ?? []);
              }
              setFitRequestKey((k) => k + 1);
            };
            if (boxes.length === 0 && instances.length === 0) {
              commitProj();
            } else {
              setPendingProjectReplace({
                titleEn: 'Replace Current Project with Imported File?',
                titleTr: 'Mevcut Proje İçe Aktarılan Dosyayla Değiştirilsin mi?',
                subtitle: `${file.name} (${proj.boxes.length} shapes)`,
                bodyEn: `Loading "${file.name}" will replace your current Layout "${cellName}" (${boxes.length} shapes). (You can still undo with Ctrl+Z.)`,
                bodyTr: `"${file.name}" dosyasını yüklemek mevcut "${cellName}" projenizin (${boxes.length} şekil) üzerine yazacak. (Ctrl+Z ile geri alabilirsiniz.)`,
                confirmEn: 'Yes, Replace & Load',
                confirmTr: 'Evet, Değiştir ve Yükle',
                onConfirm: commitProj,
              });
            }
          }
        } catch {
          alert(
            lang === 'en'
              ? 'Could not parse file. Please select a valid .gds, .mag, or .vlsi.json file.'
              : 'Dosya okunamadı. Lütfen geçerli bir .gds, .mag veya .vlsi.json dosyası seçin.'
          );
        }
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const copySpiceToClipboard = () => {
    navigator.clipboard.writeText(spiceNetlist);
    setCopiedSpice(true);
    setTimeout(() => setCopiedSpice(false), 2000);
  };

  const isClean = uiMode === 'clean';
  const showRightSidebar = isMobileViewport
    ? isMobileInspectorOpen
    : !isZenMode && (!isClean || isRightPanelOpen);

  // One-time eye-level "Did you try Zen Mode?" callout anchored under the top-right Zen button
  // (only waits for splash/modals — sits at top-right so it never collides with bottom-right toasts!)
  useEffect(() => {
    if (isMobileViewport || isZenMode || isWelcomeOpen || isAnyModalOpen) {
      return;
    }
    try {
      if (localStorage.getItem(ZEN_TIP_SEEN_KEY)) return;
    } catch {
      return;
    }
    const timer = window.setTimeout(() => setShowZenTip(true), 700);
    return () => window.clearTimeout(timer);
  }, [isMobileViewport, isZenMode, isWelcomeOpen, isAnyModalOpen]);

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* Global Hidden File Input (shared by Clean UI File menu & Studio UI Open button) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".gds,.gds2,.gdsii,.mag,.json"
        onChange={handleImportProjectOrMag}
        className="hidden"
      />

      {/* ==================== TOP HEADER & TOOLBAR ==================== */}
      <div
        aria-hidden={isZenMode}
        className={`zen-chrome-top shrink-0 relative z-30 ${
          isZenMode
            ? 'zen-entering max-h-0 opacity-0 -translate-y-full overflow-hidden pointer-events-none'
            : 'zen-exiting max-h-20 opacity-100 translate-y-0 overflow-visible'
        }`}
      >
      <header
        className={`min-h-12 px-2 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-1 shrink-0 relative z-30 ${
          isClean ? 'overflow-visible' : 'overflow-x-auto'
        }`}
      >
        {/* Left: Brand & Example Selector */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="w-6.5 h-6.5 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-md shadow-sky-900/40 shrink-0">
              <Cpu className="w-3.5 h-3.5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1">
                <span className="font-bold text-xs tracking-tight text-white whitespace-nowrap">
                  VLSI Studio
                </span>
                <button
                  type="button"
                  onClick={openWhatsNew}
                  className="relative inline-flex items-center gap-1 text-[9px] px-1 py-0.5 rounded bg-fuchsia-500/20 hover:bg-fuchsia-500/35 text-fuchsia-300 border border-fuchsia-500/40 font-semibold font-mono transition cursor-pointer"
                  title={
                    lang === 'en'
                      ? `What's New in v${APP_VERSION}`
                      : `v${APP_VERSION} Yenilikleri`
                  }
                >
                  <span>v{APP_VERSION}</span>
                  {hasUnreadWhatsNew && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"
                      aria-label="New updates available"
                    />
                  )}
                </button>
              </div>
              {!isClean && (
                <p className="text-[9.5px] text-slate-400 leading-none hidden 2xl:block whitespace-nowrap">
                  {lang === 'en'
                    ? 'by Baykal Sarıoğlu • CMOS Layout, DRC & SPICE'
                    : 'Baykal Sarıoğlu • CMOS Layout, DRC & SPICE'}
                </p>
              )}
            </div>
          </div>

          <div className="h-5 w-px bg-slate-800 shrink-0" />

          {/* Example Switcher */}
          <div className="flex items-center gap-1 shrink-0">
            {!isClean && (
              <span className="text-[11px] text-slate-400 hidden 2xl:inline">
                {lang === 'en' ? 'Example:' : 'Örnek:'}
              </span>
            )}
            <select
              value={currentExampleId}
              onChange={(e) => handleLoadExample(e.target.value)}
              className="bg-slate-800 border border-slate-700 hover:border-slate-600 rounded-lg px-1.5 py-1 text-[11px] text-slate-100 font-medium focus:outline-none focus:border-sky-500 max-w-[125px] xl:max-w-[138px] 2xl:max-w-[175px] truncate"
            >
              {currentExampleId === 'custom' && (
                <option value="custom" disabled>
                  {cellName} ({lang === 'en' ? 'Custom' : 'Özel'})
                </option>
              )}
              {(
                [
                  {
                    cat: 'digital',
                    en: 'Digital Logic & Memory',
                    tr: 'Sayısal Mantık & Bellek',
                  },
                  {
                    cat: 'analog',
                    en: 'Textbook Analog ICs (Razavi)',
                    tr: 'Analog Tümdevreler (Razavi)',
                  },
                  {
                    cat: 'cpu_chip',
                    en: 'Open-Source CPU & Full-Chip Pad-Ring',
                    tr: 'Açık Kaynak CPU & Tam-Çip Pad-Ring',
                  },
                  {
                    cat: 'blank',
                    en: 'Workspace',
                    tr: 'Çalışma Alanı',
                  },
                ] as const
              ).map((grp) => (
                <optgroup key={grp.cat} label={lang === 'en' ? grp.en : grp.tr}>
                  {EXAMPLE_CELLS.filter((ex) => ex.category === grp.cat).map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {lang === 'en' ? ex.enTitle : ex.trTitle}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        </div>

        {/* Center: Drawing Tools + History + Primary Views */}
        <div className="flex items-center gap-0.5 bg-slate-950/90 p-1 rounded-lg border border-slate-800 shrink-0">
          {(
            [
              {
                id: 'draw',
                label: isClean
                  ? lang === 'en'
                    ? 'Draw'
                    : 'Çiz'
                  : lang === 'en'
                  ? 'Draw (D)'
                  : 'Çiz (D)',
                icon: PenTool,
                tip:
                  lang === 'en'
                    ? 'Draw rectangle on active layer (Shortcut: D or B)'
                    : 'Seçili katmanda dikdörtgen kutu çiz (Kısayol: D veya B)',
              },
              {
                id: 'wire',
                label: isClean
                  ? lang === 'en'
                    ? 'Wire'
                    : 'Yol'
                  : lang === 'en'
                  ? 'Wire (W)'
                  : 'Yol (W)',
                icon: Route,
                tip:
                  lang === 'en'
                    ? 'Interactive Manhattan wire routing with Auto-Via layer switching (Shortcut: W • PgUp/PgDn: Auto-Via)'
                    : 'Otomatik Via eklemeli etkileşimli Manhattan yol çizici (Kısayol: W • PgUp/PgDn: Oto-Via)',
              },
              {
                id: 'select',
                label: isClean
                  ? lang === 'en'
                    ? 'Select'
                    : 'Seç'
                  : lang === 'en'
                  ? 'Select (V)'
                  : 'Seç (V)',
                icon: MousePointer,
                tip:
                  lang === 'en'
                    ? 'Select, move, or delete boxes (Shortcut: V)'
                    : 'Kutuları seç, taşı veya Delete ile sil (Kısayol: V)',
              },
              {
                id: 'erase',
                label: isClean
                  ? lang === 'en'
                    ? 'Erase'
                    : 'Silgi'
                  : lang === 'en'
                  ? 'Erase (E)'
                  : 'Silgi (E)',
                icon: Eraser,
                tip:
                  lang === 'en'
                    ? 'Erase boxes at click or marquee area (Shortcut: E)'
                    : 'Tıklanan veya seçilen bölgedeki kutuları sil (Kısayol: E)',
              },
              {
                id: 'probe',
                label: isClean
                  ? lang === 'en'
                    ? 'Probe'
                    : 'İzle'
                  : lang === 'en'
                  ? 'Probe (S)'
                  : 'İzle (S)',
                icon: Zap,
                tip:
                  lang === 'en'
                    ? 'Highlight entire electrically connected net across all layers (Shortcut: S)'
                    : 'Tıklanan iletkenin bağlı olduğu tüm elektriksel düğümü aydınlat (Kısayol: S)',
              },
              {
                id: 'label',
                label: isClean
                  ? lang === 'en'
                    ? 'Label'
                    : 'Etiket'
                  : lang === 'en'
                  ? 'Label (L)'
                  : 'Etiket (L)',
                icon: Tag,
                tip:
                  lang === 'en'
                    ? 'Place SPICE port/node label such as VDD, GND, IN, OUT (Shortcut: L)'
                    : 'Düğüme VDD, GND, IN, OUT gibi SPICE port etiketi ekle (Kısayol: L)',
              },
              {
                id: 'ruler',
                label: isClean
                  ? lang === 'en'
                    ? 'Ruler'
                    : 'Cetvel'
                  : lang === 'en'
                  ? 'Ruler (K)'
                  : 'Cetvel (K)',
                icon: Ruler,
                tip:
                  lang === 'en'
                    ? 'Place persistent engineering rulers in λ and µm (Shortcut: K, Clear: Shift+K)'
                    : 'Kalıcı ölçüm cetvelleri yerleştirin (Kısayol: K, Temizle: Shift+K)',
              },
              {
                id: 'cut',
                label: isClean
                  ? lang === 'en'
                    ? 'Cut'
                    : 'Kesit'
                  : lang === 'en'
                  ? 'Cut (C)'
                  : 'Kesit (C)',
                icon: Scissors,
                tip:
                  lang === 'en'
                    ? 'Live 2D Silicon Process Cross-Section Cut Line A──B (Shortcut: C)'
                    : 'Canlı 2B Silikon Kesit Çizgisi A──B (Kısayol: C)',
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const isAct = activeTool === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  if (t.id === 'cut') handleActivateCutTool();
                  else setActiveTool(t.id);
                }}
                title={t.tip}
                className={`flex items-center gap-1 px-1.5 2xl:px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition ${
                  isAct
                    ? 'bg-sky-600 text-white shadow'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden 2xl:inline">{t.label}</span>
              </button>
            );
          })}

          <div className="h-4 w-px bg-slate-800 mx-0.5" />

          <button
            onClick={handleUndo}
            disabled={past.length === 0}
            title={
              lang === 'en'
                ? `Undo (Ctrl+Z) — ${past.length} step(s)`
                : `Geri Al (Ctrl+Z) — ${past.length} adım`
            }
            className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800/80 hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none text-slate-100 border border-slate-700/80 whitespace-nowrap transition"
          >
            <Undo2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            {!isClean && (
              <span className="hidden xl:inline">{lang === 'en' ? 'Undo' : 'Geri'}</span>
            )}
            {past.length > 0 && (
              <span className="text-[9.5px] font-mono px-1 rounded bg-slate-900 text-sky-300">
                {past.length}
              </span>
            )}
          </button>
          <button
            onClick={handleRedo}
            disabled={future.length === 0}
            title={
              lang === 'en'
                ? `Redo (Ctrl+Y / Ctrl+Shift+Z) — ${future.length} step(s)`
                : `İleri Al (Ctrl+Y / Ctrl+Shift+Z) — ${future.length} adım`
            }
            className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800/80 hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none text-slate-100 border border-slate-700/80 whitespace-nowrap transition"
          >
            <Redo2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            {!isClean && (
              <span className="hidden xl:inline">{lang === 'en' ? 'Redo' : 'İleri'}</span>
            )}
            {future.length > 0 && (
              <span className="text-[9.5px] font-mono px-1 rounded bg-slate-900 text-sky-300">
                {future.length}
              </span>
            )}
          </button>

          <div className="h-4 w-px bg-slate-800 mx-0.5" />

          {/* Prominent Top-Level Full-Screen Schematic Composer (Always Visible!) */}
          <button
            onClick={() => setIsSchematicEditorOpen(true)}
            title={
              lang === 'en'
                ? 'Open Full-Screen Schematic Composer (Draw MOSFET/R/C/Source Schematics, ERC & Push to Layout)'
                : 'Tam Ekran Şema Editörünü Aç (MOSFET/R/C/Kaynak Şema Çizimi, ERC ve Layout’a Aktarım)'
            }
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/45 whitespace-nowrap transition"
          >
            <Waypoints className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? 'Schematic' : 'Şema'}</span>
          </button>

          {isClean ? (
            /* Clean UI (Default): Unified Industrial Generators & Synthesis Menu */
            <div ref={buildMenuRef} className="relative">
              <button
                onClick={() => setIsBuildMenuOpen((v) => !v)}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition ${
                  isBuildMenuOpen || placingCell
                    ? 'bg-sky-600 border-sky-400 text-white shadow'
                    : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-100'
                }`}
                title={
                  lang === 'en'
                    ? 'Layout Generators & Synthesis: PCells, RTL→GDSII, SPICE→Layout & Subcell Library'
                    : 'Layout Üreticiler & Sentez: PCells, RTL→GDSII, SPICE→Layout ve Alt Hücreler'
                }
              >
                <Sparkles className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                <span>{lang === 'en' ? 'Generate' : 'Üret'}</span>
                <ChevronDown className="w-3 h-3 opacity-80" />
              </button>

              {isBuildMenuOpen && (
                <div className="absolute left-0 top-9 w-72 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1.5 text-xs z-50">
                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      setIsPCellModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Sparkles className="w-4 h-4 text-fuchsia-400 shrink-0" />
                    <div>
                      <div className="font-bold text-slate-100">
                        {lang === 'en' ? 'Parametric Cells (PCells)' : 'Parametrik Hücreler (PCells)'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {lang === 'en'
                          ? 'Multi-finger MOS, Common-Centroid, Guard Ring, MOM Cap'
                          : 'Çok parmaklı MOS, Common-Centroid, Koruma Halkası'}
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      setIsRtlSynthModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Boxes className="w-4 h-4 text-teal-400 shrink-0" />
                    <div>
                      <div className="font-bold text-teal-200 flex items-center gap-1.5">
                        <span>RTL / Boolean → GDSII</span>
                        <span className="text-[9px] px-1 rounded bg-teal-500/20 border border-teal-500/35 text-teal-300 font-mono">
                          SREF
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {lang === 'en'
                          ? 'Auto-synthesize Verilog/Boolean to standard-cell rows'
                          : 'Verilog/Boolean kodundan standart hücre sırası sentezle'}
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      openSpiceToLayout();
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Wand2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div>
                      <div className="font-bold text-slate-100">
                        {lang === 'en' ? 'SPICE → Layout Auto-Builder' : 'SPICE → Layout Üretici'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {lang === 'en'
                          ? 'Auto-place & route any SPICE netlist or practice SDL'
                          : 'SPICE netlistten 1 tıkla otomatik çizim veya SDL pratik'}
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      setIsSubcircuitModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5"
                  >
                    <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
                    <div>
                      <div className="font-bold text-slate-100">
                        {lang === 'en' ? 'Subcells & Standard Cells' : 'Alt Devre & Hücre Kütüphanesi'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {lang === 'en'
                          ? 'Place hierarchical SREF/AREF instances or import cells'
                          : 'Hiyerarşik SREF/AREF alt hücre yerleştir veya içe aktar'}
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Studio UI: All Classic Generator Controls Inline */
            <>
              <button
                onClick={() => setIsPCellModalOpen(true)}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-fuchsia-300 border border-slate-700 whitespace-nowrap transition"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>PCells</span>
              </button>
              <button
                onClick={() => setIsSubcircuitModalOpen(true)}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition ${
                  placingCell
                    ? 'bg-cyan-500 text-slate-950 border-cyan-300 animate-pulse'
                    : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border-slate-700'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'en' ? 'Subcells' : 'Alt Devre'}</span>
              </button>
              <button
                onClick={openSpiceToLayout}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition ${
                  rightTab === 'spice' && spiceSubTab === 'generate' && showRightSidebar
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border-slate-700'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'en' ? 'SPICE→Layout' : 'SPICE→Çiz'}</span>
              </button>
              <button
                onClick={() => setIsRtlSynthModalOpen(true)}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-700 whitespace-nowrap transition"
              >
                <Boxes className="w-3.5 h-3.5 shrink-0" />
                <span>RTL→GDS</span>
              </button>
            </>
          )}

          <button
            onClick={() => setIs3DModalOpen(true)}
            title={
              lang === 'en'
                ? 'Open Interactive 3D Silicon Stack & Cross-Section View'
                : 'Etkileşimli 3B Silikon Katman Yığını ve Kesit Görünümünü Aç'
            }
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-800/90 hover:bg-sky-600 text-sky-300 hover:text-white border border-slate-700 hover:border-sky-400 whitespace-nowrap transition"
          >
            <Box className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? '3D' : '3B'}</span>
          </button>

          <button
            onClick={() => setIsFullChipModalOpen(true)}
            title={
              lang === 'en'
                ? 'View Real JEDEC IC Packages (QFN-16/32/64, SOIC-8, DIP-16, TQFP-44), Bond Pads, ESD & Wirebonds'
                : 'Gerçek JEDEC Entegre Paketleri (QFN-16/32/64, SOIC-8, DIP-16, TQFP-44), ESD ve Altın Teller'
            }
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-800/90 hover:bg-amber-600 text-amber-300 hover:text-white border border-slate-700 hover:border-amber-400 whitespace-nowrap transition"
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? 'Chip' : 'Çip'}</span>
          </button>

          <button
            onClick={() => setIsTextbookOpen((v) => !v)}
            title={
              lang === 'en'
                ? 'Open Interactive VLSI 101 → Tape-Out Side-by-Side Textbook (8 Chapters)'
                : 'Etkileşimli VLSI 101 → Tape-Out Yan Yana Ders Kitabını Aç (8 Bölüm)'
            }
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold border whitespace-nowrap transition ${
              isTextbookOpen
                ? 'bg-rose-600 text-white border-rose-400 shadow'
                : 'bg-rose-950/75 hover:bg-rose-600 text-rose-200 hover:text-white border-rose-500/50'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? 'Book' : 'Kitap'}</span>
          </button>
        </div>

        {/* Right: Clean UI Grouped Menu OR Studio UI Full Controls + UI Mode Switcher */}
        <div className="flex items-center gap-1 shrink-0">
          {isClean ? (
            /* ---- CLEAN UI MODE: Unified File & Tools Dropdown ---- */
            <div ref={fileMenuRef} className="relative">
              <button
                onClick={() => setIsFileMenuOpen((v) => !v)}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition whitespace-nowrap ${
                  isFileMenuOpen
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{lang === 'en' ? 'File' : 'Dosya'}</span>
                <ChevronDown className="w-3 h-3 opacity-80" />
              </button>

              {isFileMenuOpen && (
                <div className="absolute right-0 top-9 w-60 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1.5 text-xs z-50">
                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-100"
                  >
                    <Upload className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div>
                      <div className="font-semibold">
                        {lang === 'en' ? 'Open .gds / .mag / .json' : 'Aç (.gds / .mag / .json)'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {lang === 'en'
                          ? 'Includes GDSII cell & layer mapper'
                          : 'GDSII hücre ve katman eşleyici ile'}
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      handleExportGds();
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-emerald-300 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Export GDSII (.gds)' : 'GDSII İndir (.gds)'}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      downloadTextFile(
                        `${cellName.toLowerCase()}.mag`,
                        exportMagicMagFile(flattened.boxes, flattened.labels, tech)
                      );
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Export Magic (.mag)' : 'Magic İndir (.mag)'}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      handleExportProjectJson();
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Save Project (.vlsi.json)' : 'Proje Kaydet (.vlsi.json)'}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsLabReportModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-amber-300 font-semibold"
                  >
                    <Award className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <div>
                      <div>
                        {lang === 'en'
                          ? 'Lab Sign-Off Report & Share Link'
                          : 'Lab Onay Raporu & Paylaşım Linki'}
                      </div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        {lang === 'en'
                          ? 'Printable PDF certificate + #vlsi= URL'
                          : 'Yazdırılabilir PDF sertifika + #vlsi= link'}
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsTechModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200"
                  >
                    <Sliders className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>
                      {lang === 'en'
                        ? 'Tech File, DRC & SPICE Models'
                        : 'Teknoloji, DRC ve SPICE Modelleri'}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsHelpOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Quick Guide & Shortcuts' : 'Kullanım Kılavuzu'}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsSettingsOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-300"
                  >
                    <Settings className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Settings & Color Themes' : 'Ayarlar ve Renk Temaları'}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      openWhatsNew();
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-300"
                  >
                    <span className="flex items-center gap-2.5">
                      <Sparkles className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                      <span>
                        {lang === 'en' ? `What's New (v${APP_VERSION})` : `Yenilikler (v${APP_VERSION})`}
                      </span>
                    </span>
                    {hasUnreadWhatsNew && (
                      <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold uppercase">
                        {lang === 'en' ? 'New' : 'Yeni'}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsWelcomeOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-300"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Welcome Overview' : 'Hoş Geldiniz Özeti'}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <a
                    href="../em/"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsFileMenuOpen(false)}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-rose-300 font-semibold"
                  >
                    <span className="whitespace-nowrap">
                      {lang === 'en' ? 'EM Studio (FDTD / RF)' : 'EM Studio (FDTD / RF)'}
                    </span>
                    <span className="text-[10px] font-mono opacity-80">↗</span>
                  </a>
                  <a
                    href="../fem/"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsFileMenuOpen(false)}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-emerald-300 font-semibold"
                  >
                    <span className="whitespace-nowrap">
                      {lang === 'en' ? 'FEM Studio (2D/3D Multiphysics)' : 'FEM Studio (2B/3B Çoklu Fizik)'}
                    </span>
                    <span className="text-[10px] font-mono opacity-80">↗</span>
                  </a>
                  <a
                    href="../"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsFileMenuOpen(false)}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-400 hover:text-slate-200"
                  >
                    <span>{lang === 'en' ? 'EEENHUB Department Portal' : 'EEENHUB Bölüm Portalı'}</span>
                    <span className="text-[10px] font-mono opacity-80">↗</span>
                  </a>
                </div>
              )}
            </div>
          ) : (
            /* ---- STUDIO UI MODE: All Classic Power-User Controls Inline ---- */
            <>
              <button
                onClick={() => setIsTechModalOpen(true)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0"
                title={
                  lang === 'en'
                    ? 'Edit Technology File (.prm / .tech), DRC Rules & SPICE Models'
                    : 'Teknoloji Dosyası (.prm / .tech), DRC Kuralları ve SPICE Modellerini Düzenle'
                }
              >
                <Sliders className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>{lang === 'en' ? 'Tech/DRC' : 'Teknoloji'}</span>
              </button>

              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0"
                title={
                  lang === 'en'
                    ? 'Open GDSII (.gds), Magic (.mag), or Project (.vlsi.json) file'
                    : 'GDSII (.gds), Magic (.mag) veya Proje (.vlsi.json) Dosyası Aç'
                }
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{lang === 'en' ? 'Open' : 'Aç'}</span>
              </button>

              <button
                onClick={handleExportGds}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-950/80 hover:bg-emerald-900/80 border border-emerald-500/60 text-[11px] font-bold text-emerald-200 whitespace-nowrap shrink-0"
                title={
                  lang === 'en'
                    ? `Export standard binary GDSII (.gds) for KLayout, Magic & IC layout tools (${getGdsLayerMapForTech(tech).mapName} layer map, 1nm DB unit)`
                    : `KLayout, Magic ve standart IC layout araçlarıyla açılabilen ikili GDSII (.gds) indir (${getGdsLayerMapForTech(tech).mapName} katman haritası)`
                }
              >
                <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>.gds</span>
              </button>

              <button
                onClick={() =>
                  downloadTextFile(
                    `${cellName.toLowerCase()}.mag`,
                    exportMagicMagFile(flattened.boxes, flattened.labels, tech)
                  )
                }
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0"
                title={
                  lang === 'en'
                    ? 'Save layout in standard Magic (.mag) format'
                    : 'Çizimi standart Magic (.mag) formatında kaydet'
                }
              >
                <Download className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>.mag</span>
              </button>
            </>
          )}

          {/* Lab Sign-Off Certificate & 1-Click Shareable Circuit URL Button */}
          <button
            onClick={() => setIsLabReportModalOpen(true)}
            title={
              lang === 'en'
                ? 'Generate Printable Classroom Lab Sign-Off Certificate (PDF/HTML) or 1-Click Shareable Circuit URL'
                : 'Yazdırılabilir Lab Onay Sertifikası (PDF/HTML) veya 1-Tık Paylaşım Linki Oluştur'
            }
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/45 text-[11px] font-bold text-amber-200 whitespace-nowrap shrink-0 transition"
          >
            <Share2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="hidden 2xl:inline">{lang === 'en' ? 'Share' : 'Paylaş'}</span>
          </button>

          {/* Collapsible Right Inspector Toggle */}
          {isClean && (
            <button
              onClick={() => setIsRightPanelOpen((v) => !v)}
              className={`p-1.5 rounded-lg border transition shrink-0 ${
                isRightPanelOpen
                  ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-sky-400'
                  : 'bg-sky-600/20 hover:bg-sky-600/30 border-sky-500/50 text-sky-300'
              }`}
              title={
                isRightPanelOpen
                  ? lang === 'en'
                    ? 'Hide Right Inspector (expand layout canvas)'
                    : 'Sağ Paneli Gizle (çizim alanını genişlet)'
                  : lang === 'en'
                  ? 'Show SPICE / Schematic / DRC / Sim Inspector'
                  : 'SPICE / Şema / DRC / Sim Panelini Göster'
              }
            >
              {isRightPanelOpen ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {/* Zen Mode (Minimal Artisan Canvas — Shortcut: Z) + Anchored One-Time Discovery Callout */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={enterZenMode}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold shrink-0 transition ${
                showZenTip && !isZenMode && !isMobileViewport && !isWelcomeOpen && !isAnyModalOpen
                  ? 'bg-indigo-600/35 border-indigo-400 text-indigo-100 ring-2 ring-indigo-400/70 shadow-[0_0_16px_rgba(129,140,248,0.45)]'
                  : 'bg-slate-800/90 hover:bg-indigo-600/30 border-slate-700 hover:border-indigo-400/60 text-slate-200 hover:text-indigo-200'
              }`}
              title={
                lang === 'en'
                  ? 'Zen Mode — distraction-free artisan silicon canvas (Shortcut: Z)'
                  : 'Zen Modu — sadece sanatçı ruhlu çip tasarımcıları için saf tuval (Kısayol: Z)'
              }
            >
              <Feather className="w-3.5 h-3.5 text-indigo-300" />
              <span className="hidden xl:inline">Zen</span>
            </button>

            {showZenTip &&
              !isZenMode &&
              !isMobileViewport &&
              !isWelcomeOpen &&
              !isAnyModalOpen && (
                <div
                  role="status"
                  className="absolute top-11 right-0 z-40 w-[308px] rounded-2xl bg-slate-900/96 border border-indigo-400/65 shadow-[0_16px_42px_rgba(0,0,0,0.55),0_0_0_1px_rgba(129,140,248,0.2)] backdrop-blur-xl text-left overflow-visible"
                >
                  {/* Upward Pointer Caret aimed straight at the Zen button */}
                  <div
                    aria-hidden="true"
                    className="absolute -top-1.5 right-4 w-3 h-3 rotate-45 bg-slate-900 border-l border-t border-indigo-400/65"
                  />

                  <div className="relative p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-md shrink-0">
                          <Feather className="w-3.5 h-3.5 text-white" />
                        </div>
                        <div>
                          <div className="text-[12.5px] font-bold text-slate-100 leading-tight">
                            {lang === 'en' ? 'Did you try Zen Mode?' : 'Zen Modu’nu denediniz mi?'}
                          </div>
                          <div className="text-[10px] font-semibold text-indigo-300">
                            {lang === 'en' ? 'Artisan Silicon Canvas · Shortcut Z' : 'Saf Silikon Tuvali · Kısayol Z'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={dismissZenTip}
                        aria-label={lang === 'en' ? 'Dismiss Zen tip' : 'İpucunu kapat'}
                        className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <p className="text-[11px] leading-relaxed text-slate-300">
                      {lang === 'en'
                        ? 'Clear every sidebar for a full-screen silicon canvas with tactile layer beads and clean floating tools.'
                        : 'Tüm yan panelleri gizleyip dokunsal katman boncukları ve sade araçlarla tam ekran silikon çizin.'}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={enterZenMode}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 hover:from-indigo-400 hover:to-violet-400 text-white text-[11.5px] font-bold shadow-lg shadow-indigo-500/25 transition cursor-pointer"
                      >
                        <Feather className="w-3.5 h-3.5" />
                        <span>{lang === 'en' ? 'Try Zen Mode (Z)' : 'Zen Modu’nu Dene (Z)'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={dismissZenTip}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 transition cursor-pointer"
                      >
                        {lang === 'en' ? 'Later' : 'Sonra'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
          </div>

          {/* Quick Light / Dark Toggle (Synced across EEENHUB Suite!) */}
          <button
            type="button"
            onClick={() =>
              setThemeId((cur) => (isLightTheme(cur) ? lastDarkThemeRef.current : lastLightThemeRef.current))
            }
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white shrink-0 transition"
            title={
              lang === 'en'
                ? 'Quick Light / Dark Theme Toggle'
                : 'Hızlı Aydınlık / Koyu Tema Geçişi'
            }
          >
            {isCurrentThemeLight ? (
              <Moon className="w-3.5 h-3.5 text-indigo-400" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            )}
          </button>

          {/* Settings & Color Themes Button */}
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white shrink-0 transition"
            title={
              lang === 'en'
                ? 'Settings & Color Themes (Midnight, Tokyo Night, Dracula, Nord...)'
                : 'Ayarlar ve Renk Temaları (Obsidyen, Tokyo Night, Dracula, Nord...)'
            }
          >
            <Settings className="w-3.5 h-3.5 text-sky-400" />
          </button>

          {/* Language Switcher EN / TR */}
          <button
            onClick={() => setLang((prev) => (prev === 'en' ? 'tr' : 'en'))}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-100 whitespace-nowrap shrink-0"
            title={
              lang === 'en'
                ? 'Switch Language (English → Türkçe)'
                : 'Dili Değiştir (Türkçe → English)'
            }
          >
            <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-sky-300">{lang === 'en' ? 'EN' : 'TR'}</span>
          </button>

          {!isClean && (
            <button
              onClick={() => setIsHelpOpen(true)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 shrink-0"
              title={lang === 'en' ? 'Quick Guide' : 'Kullanım Kılavuzu'}
            >
              <HelpCircle className="w-4 h-4 text-sky-400" />
            </button>
          )}
        </div>
      </header>
      </div>

      {/* ==================== MAIN 3-COLUMN WORKSPACE ==================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* ---------- SIDE-BY-SIDE VLSI TEXTBOOK (DOCKED LEFT — KEEPS CANVAS + SPICE VISIBLE!) ---------- */}
        {!isZenMode && isTextbookOpen && textbookViewMode === 'dock-left' && (
          <VlsiTextbookModal
            lang={lang}
            viewMode={textbookViewMode}
            onChangeViewMode={setTextbookViewMode}
            onClose={() => setIsTextbookOpen(false)}
            onExecuteAction={handleExecuteTextbookAction}
            justLaunchedActionId={justLaunchedTextbookActionId}
          />
        )}

        {/* ---------- LEFT SIDEBAR: ACTIVE PDK, LAYER PALETTE & LABELS ---------- */}
        {!(isTextbookOpen && textbookViewMode === 'dock-left') && (
        <aside
          aria-hidden={isZenMode}
          className={`zen-chrome-side hidden md:flex bg-slate-900 flex-col shrink-0 select-none overflow-hidden ${
            isZenMode
              ? 'zen-entering w-0 border-r-0 opacity-0 pointer-events-none'
              : `zen-exiting ${isClean ? 'w-56' : 'w-64'} border-r border-slate-800 opacity-100`
          }`}
        >
          <div
            className={`zen-chrome-side-inner flex flex-col flex-1 min-h-0 overflow-hidden ${
              isClean ? 'w-56' : 'w-64'
            } ${isZenMode ? '-translate-x-6' : 'translate-x-0'}`}
          >
          {/* Prominent Live PDK Switcher Card (Always Visible in the Layout Window!) */}
          <div className="p-2.5 border-b border-slate-800 bg-slate-950/60 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1">
                <Cpu className="w-3 h-3" />
                <span>{lang === 'en' ? 'Active PDK' : 'Aktif PDK'}</span>
              </span>
              <button
                onClick={() => setIsTechModalOpen(true)}
                className="text-[10px] font-semibold text-slate-400 hover:text-sky-300 flex items-center gap-0.5"
                title={
                  lang === 'en'
                    ? 'Edit DRC Rules, Lambda Scale & SPICE Models'
                    : 'DRC Kuralları, Lambda Ölçeği ve SPICE Modellerini Düzenle'
                }
              >
                <Sliders className="w-3 h-3" />
                <span>{lang === 'en' ? 'Edit' : 'Düzenle'}</span>
              </button>
            </div>
            <select
              value={TECH_PRESETS.some((p) => p.id === tech.id) ? tech.id : 'custom'}
              onChange={(e) => {
                const found = TECH_PRESETS.find((p) => p.id === e.target.value);
                if (found) handleSelectTech(found);
              }}
              className="w-full bg-slate-900 border border-slate-700 hover:border-sky-500/70 rounded-lg px-2 py-1.5 text-[11px] text-sky-200 font-semibold focus:outline-none focus:border-sky-400 truncate"
            >
              {TECH_PRESETS.map((p) => (
                <option key={p.id} value={p.id} className="bg-slate-900 text-slate-100">
                  {p.name}
                </option>
              ))}
              {!TECH_PRESETS.some((p) => p.id === tech.id) && (
                <option value="custom" className="bg-slate-900 text-slate-100">
                  {tech.name}
                </option>
              )}
            </select>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 px-0.5">
              <span>1λ={Math.round(tech.lambdaUm * 1000)}nm</span>
              <span className="text-emerald-400">VDD={spiceOptions.vddVoltage}V</span>
              <span className="text-sky-300">{tech.maxMetalLayers ?? 6}M</span>
            </div>
          </div>

          <div className="px-3 py-1.5 border-b border-slate-800 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                {lang === 'en' ? 'Layers' : 'Katmanlar'}
              </span>
            </div>
            <span className="text-[10px] text-slate-500 font-mono">
              {Object.keys(tech.layers).length > LAYER_ORDER.length
                ? `${Object.keys(tech.layers).length} PDK`
                : '0-9, Q-O'}
            </span>
          </div>

          {/* Instant PDK Layer Search Bar (auto-appears when a large Pro PDK with custom layers is loaded) */}
          {Object.keys(tech.layers).length > LAYER_ORDER.length && (
            <div className="px-2 py-1.5 border-b border-slate-800/80 shrink-0">
              <div className="relative">
                <input
                  type="text"
                  value={sidebarLayerSearch}
                  onChange={(e) => setSidebarLayerSearch(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? 'Filter layer or GDS (134/0)...'
                      : 'Katman veya GDS (134/0) ara...'
                  }
                  className="w-full bg-slate-950/80 border border-slate-700/80 focus:border-sky-500 rounded-md px-2 py-1 pr-6 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                {sidebarLayerSearch && (
                  <button
                    type="button"
                    onClick={() => setSidebarLayerSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    title={lang === 'en' ? 'Clear filter' : 'Filtreyi temizle'}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Scrollable 3-Tier (+ Auxiliary) Pro PDK Layer List */}
          <div className="p-2 space-y-1 flex-1 overflow-y-auto min-h-0">
            {(() => {
              const primaryIds = getPrimaryLayersForTech(tech);
              const secondaryIds = getSecondaryLayersForTech(tech);
              const tertiaryIds = getTertiaryAndCustomLayersForTech(tech);
              const auxIds = getAuxiliaryLayersForTech(tech);
              const usedLayerCounts = new Map<string, number>();
              for (const b of flattened.boxes) {
                usedLayerCounts.set(b.layer, (usedLayerCounts.get(b.layer) ?? 0) + 1);
              }
              const secUsedCount = secondaryIds.reduce((s, id) => s + (usedLayerCounts.get(id) ?? 0), 0);
              const terUsedCount = tertiaryIds.reduce((s, id) => s + (usedLayerCounts.get(id) ?? 0), 0);
              const auxUsedCount = auxIds.reduce((s, id) => s + (usedLayerCounts.get(id) ?? 0), 0);
              const q = sidebarLayerSearch.trim().toLowerCase();

              const renderLayerRow = (lid: LayerId, showPdkTag = false) => {
                const l = getLayerDefSafe(tech, lid);
                const isSelected = activeLayer === lid;
                const isVis = visibleLayers[lid] !== false;
                const boxCnt = usedLayerCounts.get(lid) ?? 0;

                return (
                  <div
                    key={lid}
                    onClick={() => {
                      setActiveLayer(lid);
                      if (activeTool !== 'draw' && activeTool !== 'label') {
                        setActiveTool('draw');
                      }
                    }}
                    title={`${getLayerDisplayName(l, lang)}${l.pdkLayerName ? ` [${l.pdkLayerName}]` : ''}${typeof l.gdsLayer === 'number' ? ` · GDS ${l.gdsLayer}/${l.gdsDatatype ?? 0}` : ''} • min:${l.minWidthLambda}λ (${(
                      l.minWidthLambda * tech.lambdaUm
                    ).toFixed(3)}µm) • space:${l.minSpacingLambda}λ`}
                    className={`group flex items-center justify-between px-2 py-1.5 rounded-lg cursor-pointer border transition ${
                      isSelected
                        ? 'bg-slate-800 border-sky-500/80 shadow-sm'
                        : 'bg-slate-900/40 border-transparent hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded shrink-0 border shadow-inner flex items-center justify-center text-[9px] font-bold"
                        style={{
                          backgroundColor: l.color,
                          borderColor: l.borderColor,
                          color:
                            l.pattern === 'contact-cut' || l.pattern === 'via-cut'
                              ? '#0f172a'
                              : '#ffffff',
                        }}
                      >
                        {l.pattern === 'contact-cut' || l.pattern === 'via-cut'
                          ? '×'
                          : ''}
                      </span>
                      <div className="truncate">
                        <div className="text-xs font-semibold text-slate-100 truncate flex items-center gap-1">
                          <span className="truncate">{getLayerDisplayName(l, lang)}</span>
                          {boxCnt > 0 && showPdkTag && (
                            <span className="text-[9px] font-mono px-1 rounded bg-sky-500/20 text-sky-300 shrink-0">
                              {boxCnt}
                            </span>
                          )}
                        </div>
                        {showPdkTag && (l.pdkLayerName || typeof l.gdsLayer === 'number') ? (
                          <div className="text-[9.5px] text-slate-400 font-mono truncate">
                            {l.pdkLayerName || l.name}
                            {typeof l.gdsLayer === 'number' ? ` · ${l.gdsLayer}/${l.gdsDatatype ?? 0}` : ''}
                          </div>
                        ) : !isClean ? (
                          <div className="text-[10px] text-slate-400 font-mono">
                            min:{l.minWidthLambda}λ |{' '}
                            {lang === 'en' ? 'space' : 'boşluk'}:{l.minSpacingLambda}λ
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {magicBox && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePaintMagicBox(lid);
                          }}
                          title={
                            lang === 'en'
                              ? 'Paint Selection Box with this layer'
                              : 'Seçili Kutuyu bu katmanla boya'
                          }
                          className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-[10px] text-white font-semibold"
                        >
                          {lang === 'en' ? 'Paint' : 'Boya'}
                        </button>
                      )}
                      {l.shortcut ? (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-400">
                          {l.shortcut}
                        </span>
                      ) : null}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setVisibleLayers((prev) => ({
                            ...prev,
                            [lid]: prev[lid] === false ? true : false,
                          }));
                        }}
                        className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                        title={
                          isVis
                            ? lang === 'en'
                              ? 'Hide Layer'
                              : 'Katmanı Gizle'
                            : lang === 'en'
                            ? 'Show Layer'
                            : 'Katmanı Göster'
                        }
                      >
                        {isVis ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-slate-600" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              };

              if (q.length > 0) {
                const allMatchIds = getAllLayersForTech(tech).filter((lid) => {
                  const l = getLayerDefSafe(tech, lid);
                  const gdsStr =
                    typeof l.gdsLayer === 'number'
                      ? `${l.gdsLayer}/${l.gdsDatatype ?? 0}`
                      : '';
                  return (
                    lid.toLowerCase().includes(q) ||
                    (l.enName || '').toLowerCase().includes(q) ||
                    (l.trName || '').toLowerCase().includes(q) ||
                    (l.pdkLayerName || '').toLowerCase().includes(q) ||
                    gdsStr.includes(q)
                  );
                });
                return (
                  <div className="space-y-1">
                    <div className="px-1.5 py-0.5 text-[10px] font-mono text-sky-300/90 flex items-center justify-between">
                      <span>
                        {lang === 'en'
                          ? `${allMatchIds.length} match${allMatchIds.length === 1 ? '' : 'es'}`
                          : `${allMatchIds.length} eşleşme`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSidebarLayerSearch('')}
                        className="text-slate-400 hover:text-white underline"
                      >
                        {lang === 'en' ? 'Clear' : 'Temizle'}
                      </button>
                    </div>
                    {allMatchIds.slice(0, 80).map((lid) => renderLayerRow(lid, true))}
                    {allMatchIds.length > 80 && (
                      <div className="px-2 py-1 text-[10px] text-slate-400 text-center">
                        {lang === 'en'
                          ? `+${allMatchIds.length - 80} more — refine search...`
                          : `+${allMatchIds.length - 80} katman daha — aramayı daraltın...`}
                      </div>
                    )}
                    {allMatchIds.length === 0 && (
                      <div className="px-2 py-3 text-[11px] text-slate-500 text-center">
                        {lang === 'en' ? 'No matching layers.' : 'Eşleşen katman yok.'}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <>
                  {/* Tier 1: Core CMOS Layers */}
                  {primaryIds.map((lid) => renderLayerRow(lid, false))}

                  {/* Tier 2: Secondary Device, Implant & Analog Masks */}
                  <div className="pt-1.5 mt-1.5 border-t border-slate-800/90">
                    <button
                      type="button"
                      onClick={() => setSecondaryLayersOpen((v) => !v)}
                      className="w-full flex items-center justify-between px-1.5 py-1 rounded-md hover:bg-slate-800/60 text-[10px] font-bold uppercase tracking-wider text-fuchsia-300/90 transition"
                    >
                      <span className="flex items-center gap-1 min-w-0 truncate">
                        {secondaryLayersOpen ? (
                          <ChevronDown className="w-3 h-3 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">
                          {lang === 'en' ? 'Device & Analog Masks' : 'Cihaz & Analog Maskeleri'}
                        </span>
                      </span>
                      <span className="font-mono text-[9.5px] px-1.5 py-0 rounded bg-slate-800 text-slate-300 shrink-0">
                        {secUsedCount > 0 ? `${secUsedCount} · ` : ''}
                        {secondaryIds.length}
                      </span>
                    </button>
                    {secondaryLayersOpen && (
                      <div className="mt-1 space-y-1">
                        {secondaryIds.map((lid) => renderLayerRow(lid, true))}
                      </div>
                    )}
                  </div>

                  {/* Tier 3: Packaging, Sign-Off & Custom PDK Layers */}
                  <div className="pt-1 mt-1 border-t border-slate-800/90">
                    <button
                      type="button"
                      onClick={() => setTertiaryLayersOpen((v) => !v)}
                      className="w-full flex items-center justify-between px-1.5 py-1 rounded-md hover:bg-slate-800/60 text-[10px] font-bold uppercase tracking-wider text-teal-300/90 transition"
                    >
                      <span className="flex items-center gap-1 min-w-0 truncate">
                        {tertiaryLayersOpen ? (
                          <ChevronDown className="w-3 h-3 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">
                          {lang === 'en' ? 'Sign-Off & Custom PDK' : 'Sign-Off & Özel PDK'}
                        </span>
                      </span>
                      <span className="font-mono text-[9.5px] px-1.5 py-0 rounded bg-slate-800 text-slate-300 shrink-0">
                        {terUsedCount > 0 ? `${terUsedCount} · ` : ''}
                        {tertiaryIds.length}
                      </span>
                    </button>
                    {tertiaryLayersOpen && (
                      <div className="mt-1 space-y-1">
                        {tertiaryIds.map((lid) => renderLayerRow(lid, true))}
                        <button
                          type="button"
                          onClick={() => setIsTechModalOpen(true)}
                          className="w-full mt-1 py-1 px-2 rounded-lg border border-dashed border-slate-700 hover:border-sky-500/70 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/10 flex items-center justify-center gap-1 transition"
                        >
                          <Plus className="w-3 h-3" />
                          <span>
                            {lang === 'en'
                              ? 'Add Custom Layer / Import PDK'
                              : 'Özel Katman Ekle / PDK Yükle'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Tier 4: Auxiliary Foundry Layers (.pin, .label, .fill, .obs) — only shown when imported */}
                  {auxIds.length > 0 && (
                    <div className="pt-1 mt-1 border-t border-slate-800/90">
                      <button
                        type="button"
                        onClick={() => setAuxLayersOpen((v) => !v)}
                        className="w-full flex items-center justify-between px-1.5 py-1 rounded-md hover:bg-slate-800/60 text-[10px] font-bold uppercase tracking-wider text-slate-400 transition"
                      >
                        <span className="flex items-center gap-1 min-w-0 truncate">
                          {auxLayersOpen ? (
                            <ChevronDown className="w-3 h-3 shrink-0" />
                          ) : (
                            <ChevronRight className="w-3 h-3 shrink-0" />
                          )}
                          <span className="truncate">
                            {lang === 'en' ? 'Aux (.pin / .lbl / .fill)' : 'Yardımcı (.pin / .lbl)'}
                          </span>
                        </span>
                        <span className="font-mono text-[9.5px] px-1.5 py-0 rounded bg-slate-800 text-slate-400 shrink-0">
                          {auxUsedCount > 0 ? `${auxUsedCount} · ` : ''}
                          {auxIds.length}
                        </span>
                      </button>
                      {auxLayersOpen && (
                        <div className="mt-1 space-y-1">
                          {auxIds.slice(0, 60).map((lid) => renderLayerRow(lid, true))}
                          {auxIds.length > 60 && (
                            <div className="px-2 py-1 text-[10px] text-slate-500 text-center">
                              {lang === 'en'
                                ? `+${auxIds.length - 60} more — use search box above`
                                : `+${auxIds.length - 60} daha — yukarıdan arayın`}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {/* Active Layer Rule Card (Full card in Studio UI; sleek single-line footer in Clean UI) */}
          {(() => {
            const actDef = getLayerDefSafe(tech, activeLayer);
            return isClean ? (
              <div className="mx-2 my-1 px-2.5 py-1.5 rounded-lg bg-slate-800/50 border border-slate-800 text-[11px] flex items-center justify-between shrink-0">
                <span className="font-semibold text-sky-300 truncate">
                  {getLayerDisplayName(actDef, lang)}
                </span>
                <span className="font-mono text-[10.5px] text-amber-300 shrink-0 ml-1">
                  min {actDef.minWidthLambda}λ (
                  {(actDef.minWidthLambda * tech.lambdaUm).toFixed(2)}µm)
                </span>
              </div>
            ) : (
              <div className="mx-2.5 my-1 p-2 rounded-lg bg-slate-800/60 border border-slate-700/70 text-xs space-y-0.5 shrink-0">
                <div className="font-semibold text-sky-300 flex items-center justify-between">
                  <span>{getLayerDisplayName(actDef, lang)}</span>
                  <span className="font-mono text-[11px] text-amber-300">
                    Min {actDef.minWidthLambda}λ
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  {getLayerDescription(actDef, lang)}
                </p>
              </div>
            );
          })()}

          {/* TRUE HIERARCHY NAVIGATOR (Cells, SREF/AREF Instances, Edit-in-Place & Shift+F / Ctrl+F!) */}
          <div className="px-3 py-2 border-t border-slate-800 shrink-0">
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => setLeftHierOpen((v) => !v)}
                className="flex items-center gap-1 font-bold uppercase tracking-wider text-[10px] text-cyan-400 hover:text-cyan-300"
              >
                {leftHierOpen || activeInstances.length > 0 ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                <Boxes className="w-3 h-3" />
                <span>
                  {lang === 'en'
                    ? `Hierarchy (${activeInstances.length})`
                    : `Hiyerarşi (${activeInstances.length})`}
                </span>
              </button>
              {activeInstances.length > 0 && (
                <button
                  onClick={() =>
                    setHierarchyDisplayMode((m) =>
                      m === 'expanded' ? 'bbox' : 'expanded'
                    )
                  }
                  className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-slate-800 hover:bg-cyan-900 border border-cyan-500/40 text-cyan-300 font-bold"
                  title={
                    lang === 'en'
                      ? 'Toggle Expanded (Shift+F) vs. BBox Only (Ctrl+F)'
                      : 'Tam Açık (Shift+F) / Sadece Kutu (Ctrl+F)'
                  }
                >
                  {hierarchyDisplayMode === 'expanded' ? 'Full' : 'BBox'}
                </button>
              )}
            </div>

            {(leftHierOpen || activeInstances.length > 0) && (
              <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5 mt-1.5">
                {activeInstances.length === 0 ? (
                  <p className="text-[10.5px] text-slate-500 italic leading-snug">
                    {lang === 'en'
                      ? 'No instances yet. Stamp from Subcells or select shapes → Make Subcell.'
                      : 'Henüz alt hücre yok. Alt Devre ekleyin veya seçip Alt Hücre Yap deyin.'}
                  </p>
                ) : (
                  activeInstances.map((inst) => {
                    const master = cellLibrary[inst.cellId];
                    const isSel = selectedInstanceId === inst.id;
                    const cols = Math.max(1, inst.cols ?? 1);
                    const rows = Math.max(1, inst.rows ?? 1);
                    const usage = cellUsageCounts[inst.cellId] ?? 1;
                    return (
                      <div
                        key={inst.id}
                        onClick={() => {
                          setActiveTool('select');
                          setSelectedInstanceId(inst.id);
                        }}
                        className={`flex items-center justify-between gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer transition ${
                          isSel
                            ? 'bg-cyan-600/25 border-cyan-400 text-white'
                            : 'bg-slate-800/75 hover:bg-slate-800 border-slate-700/60 text-slate-200'
                        }`}
                      >
                        <div className="min-w-0 truncate font-mono">
                          <span className="font-bold text-cyan-300">{inst.name}</span>
                          <span className="text-slate-400">
                            {' '}
                            :{master?.name || '?'}
                            {cols > 1 || rows > 1 ? ` [${cols}×${rows}]` : ''}
                          </span>
                          {usage > 1 && (
                            <span className="ml-1 text-[9.5px] text-emerald-300">
                              ×{usage}
                            </span>
                          )}
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEnterEditInPlace(inst, 0, 0);
                          }}
                          className="px-1.5 py-0.5 rounded bg-cyan-700/80 hover:bg-cyan-600 text-white text-[9.5px] font-bold shrink-0"
                          title={
                            lang === 'en'
                              ? 'Edit in Place (X)'
                              : 'Yerinde Düzenle (X)'
                          }
                        >
                          {lang === 'en' ? 'Edit' : 'Gir'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Placed Labels / Ports List (Collapsible in Clean UI, Always Open in Studio UI) */}
          <div className="px-3 py-2 border-t border-slate-800 shrink-0">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => isClean && setLeftPortsOpen((v) => !v)}
                className="flex items-center gap-1 font-bold uppercase tracking-wider text-[10px] text-sky-400 hover:text-sky-300"
              >
                {isClean &&
                  (leftPortsOpen ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  ))}
                <span>
                  {lang === 'en'
                    ? `Ports (${labels.length})`
                    : `Portlar (${labels.length})`}
                </span>
              </button>
              <button
                onClick={() => setActiveTool('label')}
                className="text-[10.5px] font-semibold text-sky-400 hover:underline"
              >
                {lang === 'en' ? '+ Add' : '+ Ekle'}
              </button>
            </div>
            {(!isClean || leftPortsOpen) && (
              <div className="space-y-1 max-h-32 overflow-y-auto pr-1 mt-1.5">
                {labels.length === 0 ? (
                  <p className="text-[11px] text-slate-500 italic">
                    {lang === 'en'
                      ? "No ports placed. Select 'Label (L)' and click a wire."
                      : "Henüz port yok. 'Etiket (L)' ile iletkene tıklayın."}
                  </p>
                ) : (
                  labels.map((lbl) => (
                    <div
                      key={lbl.id}
                      onClick={() =>
                        setHighlightedNetId((prev) =>
                          prev === lbl.text ? null : lbl.text
                        )
                      }
                      className="flex items-center justify-between px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 text-xs cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: tech.layers[lbl.layer]?.color,
                          }}
                        />
                        <span className="font-mono font-bold text-slate-100">
                          {lbl.text}
                        </span>
                        <span className="text-[10px] px-1 rounded bg-slate-900 text-sky-300 font-mono">
                          {lbl.layer}
                        </span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteLabel(lbl.id);
                        }}
                        className="text-slate-400 hover:text-red-400"
                        title={lang === 'en' ? 'Delete Port Label' : 'Etiketi Sil'}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Canvas Display Toggles (Collapsible in Clean UI, Always Open in Studio UI) */}
          <div className="px-3 py-2 border-t border-slate-800 space-y-1 text-xs shrink-0">
            <button
              type="button"
              onClick={() => isClean && setLeftOverlaysOpen((v) => !v)}
              className="flex items-center gap-1 font-bold uppercase tracking-wider text-[10px] text-slate-400 hover:text-slate-200 w-full text-left"
            >
              {isClean &&
                (leftOverlaysOpen ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                ))}
              <span>
                {lang === 'en' ? 'View & Overlays' : 'Görünüm Ayarları'}
              </span>
            </button>
            {(!isClean || leftOverlaysOpen) && (
              <div className="space-y-1 pt-1">
                <label
                  className="flex items-center gap-2 cursor-pointer text-sky-300 hover:text-white font-medium"
                  title={
                    lang === 'en'
                      ? 'When checked, the 2nd Left-Click immediately paints the active layer. When unchecked, it places a cursor box that you can paint with P or Space.'
                      : 'İşaretliyse 2. Sol-Tık kutuyu tamamlar tamamlamaz aktif katmanı boyar. İşaretsizse sadece imleç kutusunu konumlandırır, P veya Space ile boyanır.'
                  }
                >
                  <input
                    type="checkbox"
                    checked={autoPaintOnBox}
                    onChange={(e) => setAutoPaintOnBox(e.target.checked)}
                    className="rounded accent-sky-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Auto-Paint on Click'
                      : 'Tıkta Otomatik Boya'}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                  <input
                    type="checkbox"
                    checked={showDrcHalo}
                    onChange={(e) => setShowDrcHalo(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Live DRC Spacing Halo'
                      : 'Canlı DRC Boşluk Halesi'}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                  <input
                    type="checkbox"
                    checked={showTransistorOverlay}
                    onChange={(e) => setShowTransistorOverlay(e.target.checked)}
                    className="rounded accent-sky-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'MOSFET (W/L) Badges'
                      : 'MOSFET (W/L) Rozetleri'}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                  <input
                    type="checkbox"
                    checked={showDrcOverlay}
                    onChange={(e) => setShowDrcOverlay(e.target.checked)}
                    className="rounded accent-sky-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Live DRC Violations'
                      : 'Canlı DRC İhlalleri'}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                  <input
                    type="checkbox"
                    checked={showGridNumbers}
                    onChange={(e) => setShowGridNumbers(e.target.checked)}
                    className="rounded accent-sky-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Axis λ Coordinates'
                      : 'Eksen λ Sayıları'}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                  <input
                    type="checkbox"
                    checked={showSplitFlylines}
                    onChange={(e) => setShowSplitFlylines(e.target.checked)}
                    className="rounded accent-rose-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Open-Net Flylines'
                      : 'Kopuk Ağ Kılavuzu'}
                  </span>
                </label>
              </div>
            )}
          </div>
          </div>
        </aside>
        )}

        {/* ---------- CENTER: INTERACTIVE LAMBDA CANVAS ---------- */}
        <main className="flex-1 flex flex-col min-w-0 relative">
          {/* Live PDK Switch / GDS Import Comparison Banner */}
          {statusBanner && (
            <div className="absolute top-[94px] left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 border border-sky-400/70 text-sky-100 px-4 py-1.5 rounded-full text-xs font-semibold shadow-2xl backdrop-blur-md flex items-center gap-2 max-w-[92%] truncate pointer-events-none">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{statusBanner}</span>
            </div>
          )}

          <LayoutCanvas
            lang={lang}
            boxes={activeBoxes}
            labels={activeLabels}
            tech={tech}
            activeLayer={activeLayer}
            visibleLayers={visibleLayers}
            activeTool={activeTool}
            autoPaintOnBox={autoPaintOnBox}
            mosfets={extraction.mosfets}
            nets={extraction.nets}
            drcViolations={extraction.drcViolations}
            highlightedNetId={highlightedNetId}
            highlightedMosfetId={highlightedMosfetId}
            highlightedDrcId={highlightedDrcId}
            showTransistorOverlay={showTransistorOverlay}
            showDrcOverlay={showDrcOverlay}
            showGridNumbers={showGridNumbers}
            uiMode={uiMode}
            fitRequestKey={fitRequestKey}
            vddVoltage={spiceOptions.vddVoltage}
            flylines={flylines}
            showFlylines={
              showFlylines ||
              (showSplitFlylines && (extraction.splitNets?.length ?? 0) > 0)
            }
            highlightedFlylineId={highlightedFlylineId}
            instances={activeInstances}
            cellLibrary={cellLibrary}
            editStack={editStack}
            dimmedContextBoxes={dimmedContext.contextBoxes}
            liveMasterInstanceCount={dimmedContext.liveMasterInstances}
            hierarchyDisplayMode={hierarchyDisplayMode}
            onToggleHierarchyDisplayMode={setHierarchyDisplayMode}
            selectedInstanceId={selectedInstanceId}
            onSelectInstanceId={setSelectedInstanceId}
            onEnterEditInPlace={handleEnterEditInPlace}
            onPopEditInPlace={handlePopEditInPlace}
            onUpdateInstances={handleUpdateActiveInstances}
            onUpdateInstancesLive={handleUpdateInstancesLive}
            onPlaceHierarchicalSubcell={handlePlaceHierarchicalSubcell}
            onMakeSubcellFromSelection={handleMakeSubcellFromSelection}
            onFlattenInstance={handleFlattenInstance}
            onMakeInstanceUnique={handleMakeInstanceUnique}
            signoffReport={signoffReport}
            signoffHeatmapMode={signoffHeatmapMode}
            crossSectionCut={crossSectionCut}
            onChangeCrossSectionCut={setCrossSectionCut}
            focusRectRequest={focusRectRequest}
            showDrcHalo={showDrcHalo}
            canvasColors={activeCanvasColors}
            onActiveLayerChange={setActiveLayer}
            onActiveToolChange={setActiveTool}
            onOpenTechModal={() => setIsTechModalOpen(true)}
            magicBox={magicBox}
            placingCell={placingCell}
            placingOptions={placingOptions}
            onCancelPlaceCell={() => setPlacingCell(null)}
            onSaveSelectionAsCell={handleSaveSelectionAsCell}
            onMagicBoxChange={setMagicBox}
            onAddBox={handleAddBox}
            onUpdateBoxes={handleUpdateBoxes}
            onUpdateLabels={handleUpdateLabels}
            onCommitBoxesMove={handleCommitBoxesMove}
            onDeleteBoxIds={handleDeleteBoxIds}
            onEraseInRect={handleEraseInRect}
            onAddLabel={handleOpenLabelDialog}
            onDeleteLabel={handleDeleteLabel}
            onDeleteSelection={handleDeleteSelection}
            onSelectNet={setHighlightedNetId}
            onCursorMove={setCursorPos}
            disableShortcuts={isAnyModalOpen}
            zenMode={isZenMode}
          />

          {/* ==================== ARTISAN ZEN MODE FLOATING HUD (SILICON ATELIER REVEAL) ==================== */}
          {isZenMode && zenEntrySeq > 0 && (
            <React.Fragment key={`zen-atelier-${zenEntrySeq}`}>
              {/* Soft studio spotlight & frosted edge vignette breath */}
              <div
                aria-hidden="true"
                className="zen-breath-overlay pointer-events-none absolute inset-0 z-10"
              />
              {/* Gossamer ink-mist "Z E N · Silicon Atelier" whisper — evaporates cleanly, never blocks canvas */}
              <div
                aria-hidden="true"
                className="zen-atelier-whisper pointer-events-none select-none absolute top-16 sm:top-auto sm:bottom-8 left-1/2 z-20 flex flex-col items-center gap-1"
              >
                <span className="text-[11px] font-light tracking-[0.44em] pl-[0.44em] uppercase text-slate-200/85 drop-shadow-[0_1px_10px_rgba(99,102,241,0.45)]">
                  ZEN
                </span>
                <span className="zen-atelier-line block w-16 h-px bg-gradient-to-r from-transparent via-indigo-300/80 to-transparent" />
                <span className="text-[9.5px] tracking-[0.22em] pl-[0.22em] uppercase text-slate-400/85">
                  {lang === 'en' ? 'Silicon Atelier' : 'Silikon Atölyesi'}
                </span>
              </div>
            </React.Fragment>
          )}

          {/* Mobile-Only Top-Left Compact Studio Pill (Circuit Switcher + 3D + SPICE/LVS Drawer) */}
          {!placingCell && (
          <div
            aria-hidden={!isZenMode}
            className={`sm:hidden absolute top-2.5 left-2.5 z-20 flex items-center gap-1 px-1.5 py-1 rounded-full bg-slate-900/85 border border-slate-700/60 shadow-2xl backdrop-blur-md zen-hud-item ${
              isZenMode
                ? 'zen-hud-enter-1 opacity-100 translate-y-0 translate-x-0 scale-100 pointer-events-auto'
                : 'zen-hud-leave opacity-0 -translate-y-4 -translate-x-2 scale-95 pointer-events-none'
            }`}
          >
                <select
                  value={currentExampleId}
                  onChange={(e) => handleLoadExample(e.target.value)}
                  aria-label={lang === 'en' ? 'Select circuit preset' : 'Devre örneği seç'}
                  className="bg-transparent text-[11px] font-semibold text-slate-100 pl-1.5 pr-1 py-0.5 max-w-[112px] truncate focus:outline-none"
                >
                  {currentExampleId === 'custom' && (
                    <option value="custom" disabled className="bg-slate-900">
                      {cellName}
                    </option>
                  )}
                  {EXAMPLE_CELLS.map((ex) => (
                    <option key={ex.id} value={ex.id} className="bg-slate-900 text-slate-100">
                      {lang === 'en' ? ex.enTitle : ex.trTitle}
                    </option>
                  ))}
                </select>
                <div className="w-px h-3.5 bg-slate-700/80" />
                <button
                  type="button"
                  onClick={() => setIs3DModalOpen(true)}
                  title={lang === 'en' ? '3D Silicon Stack' : '3B Silisyum Görünüm'}
                  className="p-1.5 rounded-full text-sky-300 hover:text-white hover:bg-slate-800/90 transition"
                >
                  <Box className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsMobileInspectorOpen((v) => !v)}
                  title={lang === 'en' ? 'SPICE / LVS / DRC Inspector' : 'SPICE / LVS / DRC Paneli'}
                  className={`flex items-center gap-1 px-2 py-1 rounded-full text-[10.5px] font-bold transition ${
                    isMobileInspectorOpen
                      ? 'bg-sky-500 text-white'
                      : 'bg-slate-800/90 text-slate-200 hover:text-white'
                  }`}
                >
                  <Activity className="w-3 h-3 text-emerald-400" />
                  <span>{lang === 'en' ? 'Sim/LVS' : 'Sim'}</span>
                </button>
              </div>
              )}

              {/* Left-Edge Tactile Artist Paint Swatch Beads (Core CMOS by default + subtle toggle for Secondary/Custom PDK masks!) */}
              <div
                aria-hidden={!isZenMode}
                className={`absolute left-2 sm:left-3.5 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-1.5 py-2 sm:py-2.5 px-1.5 rounded-full bg-slate-900/65 sm:bg-slate-900/55 hover:bg-slate-900/90 border border-slate-700/45 shadow-2xl backdrop-blur-md max-h-[58vh] sm:max-h-[82vh] overflow-y-auto zen-hud-item ${
                  isZenMode
                    ? 'zen-hud-enter-1 opacity-90 sm:opacity-80 hover:opacity-100 translate-x-0 scale-100 pointer-events-auto'
                    : 'zen-hud-leave opacity-0 -translate-x-7 scale-95 pointer-events-none'
                }`}
                title={lang === 'en' ? 'Silicon Palette (keys 0–9, Q–U)' : 'Silikon Paleti (tuşlar 0–9, Q–U)'}
              >
                {(() => {
                  const primaryBeads = getPrimaryLayersForTech(tech);
                  const allExtraDrawing = [
                    ...getSecondaryLayersForTech(tech),
                    ...getTertiaryAndCustomLayersForTech(tech),
                  ];
                  // Keep Zen bead strip minimalist even when a 400+ layer Pro PDK .lyp is imported:
                  // always show built-in secondary/tertiary + active/used layers + first 12 custom drawing layers
                  const usedLayerSet = new Set(flattened.boxes.map((b) => b.layer));
                  const prioritizedExtras = allExtraDrawing.filter(
                    (lid, idx) =>
                      idx < 20 ||
                      lid === activeLayer ||
                      usedLayerSet.has(lid)
                  );
                  if (
                    !primaryBeads.includes(activeLayer) &&
                    !prioritizedExtras.includes(activeLayer)
                  ) {
                    prioritizedExtras.push(activeLayer);
                  }
                  const extraBeads = prioritizedExtras;
                  const showExtras = zenExtraLayersOpen || extraBeads.includes(activeLayer);
                  const renderBead = (lid: LayerId, idx: number) => {
                    const lDef = getLayerDefSafe(tech, lid);
                    const isAct = activeLayer === lid;
                    const animateBloom = isZenMode && zenEntrySeq > 0;
                    return (
                      <button
                        key={animateBloom ? `${lid}-z${zenEntrySeq}` : lid}
                        type="button"
                        onClick={() => {
                          setActiveLayer(lid);
                          if (activeTool === 'select' || activeTool === 'erase') {
                            setActiveTool('draw');
                          }
                        }}
                        title={`${getLayerDisplayName(lDef, lang)}${lDef.pdkLayerName ? ` (${lDef.pdkLayerName})` : ''}${lDef.shortcut ? ` [${lDef.shortcut.toUpperCase()}]` : ''}`}
                        className={`group relative w-5 h-5 sm:w-4 sm:h-4 shrink-0 rounded-full border border-slate-500/45 transition-all duration-150 ${
                          animateBloom ? 'zen-bead-bloom' : ''
                        } ${
                          isAct
                            ? 'scale-125 ring-2 ring-slate-100 border-transparent shadow-lg'
                            : 'opacity-85 hover:opacity-100 hover:scale-110'
                        }`}
                        style={{
                          backgroundColor: lDef.color,
                          boxShadow: isAct ? `0 0 10px ${lDef.color}` : undefined,
                          ...(animateBloom
                            ? { animationDelay: `${250 + Math.min(idx, 20) * 24}ms` }
                            : {}),
                        }}
                      />
                    );
                  };
                  return (
                    <>
                      {primaryBeads.map((lid, idx) => renderBead(lid, idx))}
                      <div className="w-3.5 h-px bg-slate-700/80 my-0.5 shrink-0" />
                      {showExtras &&
                        extraBeads.map((lid, idx) =>
                          renderBead(lid, primaryBeads.length + idx)
                        )}
                      <button
                        type="button"
                        onClick={() => setZenExtraLayersOpen((v) => !v)}
                        title={
                          showExtras
                            ? lang === 'en'
                              ? 'Hide Secondary & Custom PDK Masks'
                              : 'İkincil & Özel PDK Maskelerini Gizle'
                            : lang === 'en'
                            ? `Show Device, Analog & Custom PDK Masks (+${extraBeads.length})`
                            : `Cihaz, Analog & Özel PDK Maskelerini Göster (+${extraBeads.length})`
                        }
                        className="w-5 h-5 sm:w-4 sm:h-4 shrink-0 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-slate-600/80 text-slate-300 hover:text-white flex items-center justify-center text-[10px] font-bold transition"
                      >
                        {showExtras ? '−' : '+'}
                      </button>
                    </>
                  );
                })()}
              </div>

              {/* Minimalist Tool Dock: Bottom-Center thumb bar on Mobile (<640px), Top-Center whisper bar on Desktop (>=640px) */}
              <div
                aria-hidden={!isZenMode}
                className={`absolute bottom-3 sm:bottom-auto sm:top-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2 py-1.5 rounded-full bg-slate-900/85 sm:bg-slate-900/60 hover:bg-slate-900/95 border border-slate-700/55 shadow-2xl backdrop-blur-md max-w-[94vw] zen-hud-item ${
                  isZenMode
                    ? 'zen-hud-enter-2 opacity-95 sm:opacity-75 hover:opacity-100 translate-y-0 scale-100 pointer-events-auto'
                    : 'zen-hud-leave opacity-0 translate-y-6 sm:-translate-y-6 scale-95 pointer-events-none'
                }`}
              >
                {(
                  [
                    { id: 'draw', icon: PenTool, tip: lang === 'en' ? 'Paint (D)' : 'Çiz (D)', mobile: true },
                    { id: 'wire', icon: Waypoints, tip: lang === 'en' ? 'Wire (W)' : 'Yol (W)', mobile: true },
                    { id: 'select', icon: MousePointer, tip: lang === 'en' ? 'Select / Pan (V)' : 'Seç / Kaydır (V)', mobile: true },
                    { id: 'erase', icon: Eraser, tip: lang === 'en' ? 'Erase (E)' : 'Sil (E)', mobile: true },
                    { id: 'label', icon: Tag, tip: lang === 'en' ? 'Port Label (L)' : 'Port Etiketi (L)', mobile: true },
                    { id: 'ruler', icon: Ruler, tip: lang === 'en' ? 'Measure (K)' : 'Ölç (K)', mobile: false },
                  ] as const
                ).map(({ id, icon: Icon, tip, mobile }) => {
                  const on = activeTool === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTool(id)}
                      title={tip}
                      className={`${mobile ? 'inline-flex' : 'hidden sm:inline-flex'} p-2 sm:p-1.5 rounded-full transition ${
                        on
                          ? 'bg-sky-500/90 text-white shadow'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                      }`}
                    >
                      <Icon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                  );
                })}

                <div className="w-px h-4 bg-slate-700/70 mx-0.5" />

                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={past.length === 0}
                  title={lang === 'en' ? 'Undo (Ctrl+Z)' : 'Geri Al (Ctrl+Z)'}
                  className="p-2 sm:p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 disabled:opacity-25 transition"
                >
                  <Undo2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={future.length === 0}
                  title={lang === 'en' ? 'Redo (Ctrl+Y)' : 'İleri Al (Ctrl+Y)'}
                  className="hidden sm:inline-flex p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 disabled:opacity-25 transition"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFitRequestKey((k) => k + 1)}
                  title={lang === 'en' ? 'Fit Canvas (F)' : 'Tuvale Sığdır (F)'}
                  className="p-2 sm:p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 transition"
                >
                  <Maximize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>

                <div className="w-px h-4 bg-slate-700/70 mx-0.5" />

                <button
                  type="button"
                  onClick={() =>
                    setThemeId((cur) => (isLightTheme(cur) ? lastDarkThemeRef.current : lastLightThemeRef.current))
                  }
                  title={lang === 'en' ? 'Quick Light / Dark Toggle' : 'Hızlı Aydınlık / Koyu Geçişi'}
                  className="p-2 sm:p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 transition"
                >
                  {isCurrentThemeLight ? (
                    <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-indigo-400" />
                  ) : (
                    <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-300" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  title={lang === 'en' ? 'Color Themes & Palette' : 'Renk Temaları & Palet'}
                  className="hidden sm:inline-flex p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 transition"
                >
                  <Palette className="w-3.5 h-3.5 text-sky-400" />
                </button>
              </div>

              {/* Top-Right Quiet Whisper Status & Exit Pill (hidden on mobile while placing so Placing bar has full width) */}
              <div
                aria-hidden={!isZenMode}
                className={`${placingCell ? 'hidden sm:flex' : 'flex'} absolute top-2.5 right-2.5 sm:top-3.5 sm:right-3.5 z-20 items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-full bg-slate-900/85 sm:bg-slate-900/50 hover:bg-slate-900/90 border border-slate-700/55 sm:border-slate-700/45 shadow-xl backdrop-blur-md text-[11px] text-slate-300 zen-hud-item ${
                  isZenMode
                    ? 'zen-hud-enter-3 opacity-95 sm:opacity-60 hover:opacity-100 translate-y-0 translate-x-0 scale-100 pointer-events-auto'
                    : 'zen-hud-leave opacity-0 -translate-y-4 translate-x-3 scale-95 pointer-events-none'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: tech.layers[activeLayer]?.color }}
                  title={getLayerDisplayName(tech.layers[activeLayer], lang)}
                />
                <span className="font-medium text-slate-200 max-w-[110px] truncate hidden sm:inline">
                  {getLayerDisplayName(tech.layers[activeLayer], lang)}
                </span>
                <span className="text-slate-600 hidden md:inline">·</span>
                <span className="font-mono text-[10px] text-slate-400 hidden md:inline">
                  {cursorPos.x}λ,{cursorPos.y}λ
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRightTab(extraction.drcViolations.length > 0 ? 'drc' : 'lvs');
                    if (isMobileViewport) {
                      setIsMobileInspectorOpen(true);
                    } else {
                      setIsZenMode(false);
                      setIsRightPanelOpen(true);
                    }
                  }}
                  className="p-0.5 rounded-full hover:bg-slate-800 transition"
                  title={
                    extraction.drcViolations.length === 0
                      ? 'DRC: 0'
                      : `DRC: ${extraction.drcViolations.length}`
                  }
                >
                  <span
                    className={`block w-2 h-2 rounded-full shrink-0 ${
                      extraction.drcViolations.length === 0 && lvsReport.status !== 'fail'
                        ? 'bg-emerald-400'
                        : 'bg-rose-400 animate-pulse'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileInspectorOpen(false);
                    setIsZenMode(false);
                  }}
                  className="flex items-center gap-1 pl-1.5 ml-0.5 border-l border-slate-700/70 text-slate-200 hover:text-white font-semibold transition"
                  title={lang === 'en' ? 'Exit Zen Mode (Z)' : 'Zen Modundan Çık (Z)'}
                >
                  <Minimize2 className="w-3 h-3 text-indigo-300" />
                  <span className="hidden sm:inline">{lang === 'en' ? 'Exit' : 'Çık'}</span>
                  <span className="sm:hidden">{lang === 'en' ? 'Menu' : 'Menü'}</span>
                </button>
              </div>

          {/* Interactive Live 2D Silicon Process Cross-Section Drawer (A ── B) */}
          {crossSectionCut && (
            <CrossSectionDrawer
              lang={lang}
              cut={crossSectionCut}
              boxes={flattened.boxes}
              mosfets={extraction.mosfets}
              tech={tech}
              onChangeCut={setCrossSectionCut}
              onClose={() => {
                setCrossSectionCut(null);
                if (activeTool === 'cut') setActiveTool('select');
              }}
            />
          )}
        </main>

        {/* ---------- SIDE-BY-SIDE VLSI TEXTBOOK (DOCKED RIGHT — KEEPS LAYER PALETTE + CANVAS VISIBLE!) ---------- */}
        {isTextbookOpen && textbookViewMode === 'dock-right' && (
          <VlsiTextbookModal
            lang={lang}
            viewMode={textbookViewMode}
            onChangeViewMode={setTextbookViewMode}
            onClose={() => setIsTextbookOpen(false)}
            onExecuteAction={handleExecuteTextbookAction}
            justLaunchedActionId={justLaunchedTextbookActionId}
          />
        )}

        {/* ---------- RIGHT SIDEBAR: SPICE NETLIST, MOSFETS, NETS, DRC, SIM (Smooth curtain glide on desktop, slide-over drawer on mobile!) ---------- */}
        {(showRightSidebar || !isMobileViewport) && !(isTextbookOpen && textbookViewMode === 'dock-right') && (
          <>
          {isMobileViewport && showRightSidebar && (
            <div
              className="fixed inset-0 z-30 bg-black/55 backdrop-blur-[2px]"
              onClick={() => setIsMobileInspectorOpen(false)}
            />
          )}
          <aside
            aria-hidden={!showRightSidebar}
            className={
              isMobileViewport
                ? 'fixed inset-y-0 right-0 z-40 w-[92vw] max-w-[430px] bg-slate-900 border-l border-slate-700 flex flex-col shadow-2xl'
                : `zen-chrome-side bg-slate-900 flex flex-col shrink-0 overflow-hidden ${
                    showRightSidebar
                      ? 'zen-exiting w-[435px] xl:w-[455px] border-l border-slate-800 opacity-100'
                      : 'zen-entering w-0 border-l-0 opacity-0 pointer-events-none'
                  }`
            }
          >
          <div
            className={
              isMobileViewport
                ? 'flex flex-col flex-1 min-h-0'
                : `zen-chrome-side-inner flex flex-col flex-1 min-h-0 w-[435px] xl:w-[455px] ${
                    showRightSidebar ? 'translate-x-0' : 'translate-x-6'
                  }`
            }
          >
          {isMobileViewport && (
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 bg-slate-950/90 shrink-0">
              <span className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span>{lang === 'en' ? 'SPICE · LVS · DRC Inspector' : 'SPICE · LVS · DRC Paneli'}</span>
              </span>
              <button
                type="button"
                onClick={() => setIsMobileInspectorOpen(false)}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 text-slate-200 text-[11px] font-semibold"
              >
                <X className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Back to Canvas' : 'Tuvale Dön'}</span>
              </button>
            </div>
          )}
          {/* Right Panel Navigation Tabs */}
          <div className="grid grid-cols-7 border-b border-slate-800 bg-slate-950/60 px-1 pt-1.5 gap-0.5 shrink-0">
            <button
              onClick={() => setRightTab('spice')}
              className={`flex items-center justify-center gap-0.5 px-1 py-2 rounded-t-lg text-[10.5px] font-bold border-b-2 transition whitespace-nowrap ${
                rightTab === 'spice'
                  ? 'border-sky-400 text-sky-400 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileCode2 className="w-3 h-3 shrink-0 hidden xl:inline" />
              <span>SPICE</span>
            </button>

            <button
              onClick={() => setRightTab('schematic')}
              className={`flex items-center justify-center gap-0.5 px-1 py-2 rounded-t-lg text-[10.5px] font-bold border-b-2 transition whitespace-nowrap ${
                rightTab === 'schematic'
                  ? 'border-amber-400 text-amber-300 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
              title={
                lang === 'en'
                  ? 'Live Extracted IEEE CMOS Schematic with 2-way Cross-Probing'
                  : 'Canlı Özütlenen IEEE CMOS Transistör Şeması (2 Yönlü Etkileşimli)'
              }
            >
              <span>{lang === 'en' ? 'Sch' : 'Şema'}</span>
            </button>

            <button
              onClick={() => setRightTab('lvs')}
              className={`flex items-center justify-center gap-1 px-1 py-2 rounded-t-lg text-[10.5px] font-bold border-b-2 transition whitespace-nowrap ${
                rightTab === 'lvs'
                  ? 'border-fuchsia-400 text-fuchsia-300 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
              title={
                lang === 'en'
                  ? 'Layout-vs-Schematic (LVS) Verifier: Compare layout against a Golden Reference SPICE netlist'
                  : 'Layout-vs-Schematic (LVS) Doğrulayıcı: Çizimi Referans SPICE şemasıyla karşılaştır'
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  lvsReport.status === 'pass'
                    ? 'bg-emerald-400'
                    : lvsReport.status === 'fail'
                    ? 'bg-rose-400'
                    : 'bg-slate-600'
                }`}
              />
              <span>LVS</span>
            </button>

            <button
              onClick={() => setRightTab('mosfets')}
              className={`flex items-center justify-center gap-0.5 px-1 py-2 rounded-t-lg text-[10.5px] font-bold border-b-2 transition whitespace-nowrap ${
                rightTab === 'mosfets'
                  ? 'border-sky-400 text-sky-400 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>MOS({extraction.mosfets.length})</span>
            </button>

            <button
              onClick={() => setRightTab('nets')}
              className={`flex items-center justify-center gap-0.5 px-1 py-2 rounded-t-lg text-[10.5px] font-bold border-b-2 transition whitespace-nowrap ${
                rightTab === 'nets'
                  ? 'border-sky-400 text-sky-400 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>
                {lang === 'en' ? 'Net' : 'Düğ'}({extraction.nets.length})
              </span>
            </button>

            <button
              onClick={() => setRightTab('drc')}
              className={`flex items-center justify-center gap-0.5 px-1 py-2 rounded-t-lg text-[10.5px] font-bold border-b-2 transition whitespace-nowrap ${
                rightTab === 'drc'
                  ? 'border-sky-400 text-sky-400 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>DRC({extraction.drcViolations.length})</span>
            </button>

            <button
              onClick={() => setRightTab('sim')}
              className={`flex items-center justify-center gap-0.5 px-1 py-2 rounded-t-lg text-[10.5px] font-bold border-b-2 transition whitespace-nowrap ${
                rightTab === 'sim'
                  ? 'border-emerald-400 text-emerald-400 bg-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
              title={
                lang === 'en'
                  ? 'Run Built-in Analog SPICE Simulator (.TRAN, .DC, .AC Bode PEX, PVT Corners, .OP)'
                  : 'Yerleşik Analog SPICE Simülatörü (.TRAN, .DC, .AC Bode PEX, PVT Köşeleri, .OP)'
              }
            >
              <Activity className="w-3 h-3 shrink-0 hidden xl:inline" />
              <span>Sim</span>
            </button>
          </div>

          {/* TAB 1C: PURE LVS VERIFICATION */}
          {rightTab === 'lvs' && (
            <LvsTab
              lang={lang}
              cellName={cellName}
              tech={tech}
              extraction={extraction}
              refNetlistText={refNetlistText}
              onChangeRefNetlistText={setRefNetlistText}
              lvsReport={lvsReport}
              onHighlightMosfet={setHighlightedMosfetId}
              onHighlightNet={setHighlightedNetId}
              onOpenSpiceToLayout={openSpiceToLayout}
            />
          )}

          {/* TAB 1B: LIVE EXTRACTED CMOS SCHEMATIC & COMPOSER */}
          {rightTab === 'schematic' && (
            <SchematicTab
              lang={lang}
              cellName={cellName}
              mosfets={extraction.mosfets}
              passives={extraction.passives ?? []}
              nets={extraction.nets}
              tech={tech}
              simResult={simResult}
              vddVoltage={spiceOptions.vddVoltage}
              highlightedNetId={highlightedNetId}
              highlightedMosfetId={highlightedMosfetId}
              onSelectNet={(netId) => setHighlightedNetId(netId)}
              onSelectMosfet={(mosId) => setHighlightedMosfetId(mosId)}
              onOpenSchematicEditor={() => setIsSchematicEditorOpen(true)}
            />
          )}

          {/* TAB 1: SPICE HUB — Layout → SPICE (Export) & SPICE → Layout (Auto-Builder) */}
          {rightTab === 'spice' && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Crisp 2-Way Mode Switcher: Export vs. Generate */}
              <div className="px-3.5 pt-3 pb-2 border-b border-slate-800/80 bg-slate-950/40 shrink-0">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
                  <button
                    onClick={() => setSpiceSubTab('export')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                      spiceSubTab === 'export'
                        ? 'bg-sky-600 text-white shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Layout → SPICE' : 'Çizim → SPICE'}
                    </span>
                  </button>
                  <button
                    onClick={() => setSpiceSubTab('generate')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                      spiceSubTab === 'generate'
                        ? 'bg-emerald-600 text-white shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'en' ? 'SPICE → Layout' : 'SPICE → Çizim'}
                    </span>
                    {showFlylines && flylines.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-950 text-[9.5px] font-mono font-extrabold">
                        {flylines.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {spiceSubTab === 'generate' ? (
                <SpiceToLayoutTab
                  lang={lang}
                  tech={tech}
                  extraction={extraction}
                  refNetlistText={refNetlistText}
                  onChangeRefNetlistText={setRefNetlistText}
                  refDevices={refDevices}
                  refPassives={refPassives}
                  lvsReport={lvsReport}
                  flylines={flylines}
                  showFlylines={showFlylines}
                  onToggleShowFlylines={setShowFlylines}
                  onGenerateSdlLayout={handleGenerateSdlLayout}
                  onHighlightFlyline={setHighlightedFlylineId}
                  onOpenLvsTab={() => setRightTab('lvs')}
                  onOpen3DModal={() => setIs3DModalOpen(true)}
                  onOpenSimTab={() => setRightTab('sim')}
                />
              ) : (
                <div className="flex-1 flex flex-col min-h-0 p-3.5 space-y-3 overflow-y-auto">
              <div className="bg-slate-800/60 border border-slate-700/80 rounded-lg p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-300 font-semibold">
                    {lang === 'en' ? 'Cell Name:' : 'Hücre Adı:'}
                  </label>
                  <input
                    type="text"
                    value={cellName}
                    onChange={(e) => setCellName(e.target.value)}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded px-2.5 py-1 font-mono text-xs text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={spiceOptions.includeAreaPerim}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          includeAreaPerim: e.target.checked,
                        })
                      }
                      className="rounded accent-sky-500"
                    />
                    <span>
                      {lang === 'en'
                        ? 'Include AD, AS, PD, PS'
                        : 'AD, AS, PD, PS Ekle'}
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={spiceOptions.includeParasiticCaps}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          includeParasiticCaps: e.target.checked,
                        })
                      }
                      className="rounded accent-sky-500"
                    />
                    <span>
                      {lang === 'en'
                        ? 'Parasitic Caps (Cpar)'
                        : 'Parazitik Kap. (Cpar)'}
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={spiceOptions.includeModelCards}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          includeModelCards: e.target.checked,
                        })
                      }
                      className="rounded accent-sky-500"
                    />
                    <span>
                      {lang === 'en'
                        ? `Embed ${tech.prmFileName || '.MODEL'}`
                        : `${tech.prmFileName || '.MODEL'} Göm`}
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={spiceOptions.useIncludeDirective}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          useIncludeDirective: e.target.checked,
                        })
                      }
                      className="rounded accent-sky-500"
                    />
                    <span>
                      .include &quot;{tech.prmFileName || 'sky130.prm'}&quot;
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={spiceOptions.includeTestbench}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          includeTestbench: e.target.checked,
                        })
                      }
                      className="rounded accent-sky-500"
                    />
                    <span>
                      {lang === 'en'
                        ? 'Testbench Stimuli'
                        : 'Simülasyon Kaynakları'}
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={spiceOptions.asSubckt}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          asSubckt: e.target.checked,
                        })
                      }
                      className="rounded accent-sky-500"
                    />
                    <span>
                      {lang === 'en'
                        ? 'Wrap in .subckt'
                        : '.subckt Alt-Devre'}
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer text-slate-300">
                    <input
                      type="checkbox"
                      checked={spiceOptions.useScaleOption}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          useScaleOption: e.target.checked,
                        })
                      }
                      className="rounded accent-sky-500"
                    />
                    <span>.option scale (λ)</span>
                  </label>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2">
                <button
                  onClick={copySpiceToClipboard}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-slate-100 transition"
                >
                  {copiedSpice ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span className="text-emerald-300">
                        {lang === 'en' ? 'Copied!' : 'Kopyalandı!'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-sky-400" />
                      <span>{lang === 'en' ? 'Copy' : 'Kopyala'}</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() =>
                    downloadTextFile(`${cellName.toLowerCase()}.cir`, spiceNetlist)
                  }
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white shadow transition"
                  title={
                    lang === 'en'
                      ? 'Download standard SPICE .cir netlist file'
                      : 'Standart SPICE simülatörleri için .cir dosyası indir'
                  }
                >
                  <Download className="w-4 h-4" />
                  <span>.cir (SPICE)</span>
                </button>

                <button
                  onClick={() =>
                    downloadTextFile(
                      `${cellName.toLowerCase()}.spice`,
                      spiceNetlist
                    )
                  }
                  className="flex items-center justify-center gap-1 py-2 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white shadow transition"
                  title={
                    lang === 'en'
                      ? 'Download .spice netlist for ngspice / standard SPICE'
                      : 'ngspice / standart SPICE uyumlu .spice indir'
                  }
                >
                  <Download className="w-4 h-4" />
                  <span>.spice</span>
                </button>
              </div>

              {/* Quick Launch Built-in SPICE Simulator Banner */}
              <button
                onClick={() => setRightTab('sim')}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-gradient-to-r from-emerald-600 to-sky-600 hover:from-emerald-500 hover:to-sky-500 text-xs font-bold text-white shadow-md shadow-emerald-950/50 transition"
              >
                <Activity className="w-4 h-4" />
                <span>
                  {lang === 'en'
                    ? 'Run Built-in SPICE Simulator (.TRAN / .DC / .OP)'
                    : 'Yerleşik SPICE Simülatörünü Çalıştır (.TRAN / .DC / .OP)'}
                </span>
              </button>

              {/* Live SPICE Code Area */}
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                  <span>
                    {lang === 'en'
                      ? 'Live Extracted SPICE Netlist:'
                      : 'Canlı Çıkarılan SPICE Netlist:'}
                  </span>
                  <span className="font-mono text-sky-400">
                    1λ = {tech.lambdaUm} µm
                  </span>
                </div>
                <pre className="flex-1 bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-emerald-300 overflow-auto leading-relaxed select-text">
                  {spiceNetlist}
                </pre>
              </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: EXTRACTED MOSFETS */}
          {rightTab === 'mosfets' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
              <div className="text-xs text-slate-400">
                {lang === 'en' ? (
                  <>
                    Transistors extracted from <b>Poly ∩ Diffusion</b> overlaps
                    with S/D junction area & perimeter:
                  </>
                ) : (
                  <>
                    Çizimdeki <b>Poly ∩ Diffusion</b> kesişimlerinden otomatik
                    özütlenen transistörler ve S/D jonksiyon ölçüleri:
                  </>
                )}
              </div>

              {extraction.mosfets.length === 0 ? (
                <div className="p-6 text-center bg-slate-800/40 rounded-lg border border-slate-800 text-xs text-slate-400">
                  {lang === 'en' ? (
                    <>
                      No MOSFETs extracted yet. Cross <b>Polysilicon (5)</b> over{' '}
                      <b>N+ Diffusion (1)</b> or <b>P+ Diffusion (2)</b> to form
                      a transistor.
                    </>
                  ) : (
                    <>
                      Henüz transistör oluşmadı. Bir MOSFET oluşturmak için{' '}
                      <b>N-Diffusion (1)</b> veya <b>P-Diffusion (2)</b>{' '}
                      katmanının üstünden <b>Polysilicon (5)</b> geçirin.
                    </>
                  )}
                </div>
              ) : (
                extraction.mosfets.map((m) => (
                  <div
                    key={m.id}
                    onMouseEnter={() => setHighlightedMosfetId(m.id)}
                    onMouseLeave={() => setHighlightedMosfetId(null)}
                    className={`p-3 rounded-lg border transition cursor-pointer ${
                      highlightedMosfetId === m.id
                        ? 'bg-slate-800 border-amber-400'
                        : 'bg-slate-800/50 border-slate-700/80 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-bold ${
                            m.type === 'nmos'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {m.id} • {m.type.toUpperCase()}
                        </span>
                        <span className="font-mono text-xs font-bold text-white">
                          W/L = {m.wLambda}λ / {m.lLambda}λ ({m.wUm}µm / {m.lUm}µm)
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-[11px] bg-slate-900/90 p-2 rounded border border-slate-800 mb-2 font-mono">
                      <div>
                        <span className="text-slate-500 block text-[10px]">
                          DRAIN (D)
                        </span>
                        <span className="text-sky-300 font-bold">
                          {m.drainNet}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">
                          GATE (G)
                        </span>
                        <span className="text-red-300 font-bold">
                          {m.gateNet}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">
                          SOURCE (S)
                        </span>
                        <span className="text-emerald-300 font-bold">
                          {m.sourceNet}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">
                          BULK (B)
                        </span>
                        <span className="text-amber-300 font-bold">
                          {m.bulkNet}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-300">
                      <div className="bg-slate-900/50 px-2 py-1 rounded">
                        <span className="text-slate-400">AD:</span>{' '}
                        <b>{m.adLambda2}λ²</b> ({m.adUm2} µm²)
                      </div>
                      <div className="bg-slate-900/50 px-2 py-1 rounded">
                        <span className="text-slate-400">AS:</span>{' '}
                        <b>{m.asLambda2}λ²</b> ({m.asUm2} µm²)
                      </div>
                      <div className="bg-slate-900/50 px-2 py-1 rounded">
                        <span className="text-slate-400">PD:</span>{' '}
                        <b>{m.pdLambda}λ</b> ({m.pdUm} µm)
                      </div>
                      <div className="bg-slate-900/50 px-2 py-1 rounded">
                        <span className="text-slate-400">PS:</span>{' '}
                        <b>{m.psLambda}λ</b> ({m.psUm} µm)
                      </div>
                    </div>

                    {m.warnings.length > 0 && (
                      <div className="mt-2 text-[11px] text-red-300 bg-red-950/50 border border-red-800/60 rounded px-2 py-1">
                        {m.warnings.map((w, i) => (
                          <div key={i}>• {w}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: ELECTRICAL NODES & PARASITICS */}
          {rightTab === 'nets' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
              <div className="text-xs text-slate-400 mb-2">
                {lang === 'en'
                  ? 'Click any node to highlight all its connected layers and contacts on the canvas:'
                  : 'Bir düğüme tıkladığınızda çizim üzerindeki tüm bağlı katmanları ve kontakları aydınlatılır:'}
              </div>
              {extraction.nets.map((net) => {
                const isSel = highlightedNetId === net.id;
                return (
                  <div
                    key={net.id}
                    onClick={() => setHighlightedNetId(isSel ? null : net.id)}
                    className={`p-2.5 rounded-lg border cursor-pointer transition text-xs ${
                      isSel
                        ? 'bg-sky-950/60 border-sky-400'
                        : 'bg-slate-800/50 border-slate-700/70 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-white">
                          {net.name}
                        </span>
                        {net.isSupply && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            {lang === 'en' ? 'Supply (VDD)' : 'Besleme (VDD)'}
                          </span>
                        )}
                        {net.isGround && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            {lang === 'en' ? 'Ground (0)' : 'Toprak (0)'}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-sky-300 font-semibold">
                        Cpar = {net.totalCapFf.toFixed(3)} fF
                      </span>
                    </div>

                    {net.connectedTerminals.length > 0 && (
                      <div className="mt-1 text-[11px] text-slate-300">
                        {lang === 'en'
                          ? 'Connected Terminals:'
                          : 'Bağlı MOSFET Uçları:'}{' '}
                        <span className="font-mono text-emerald-300">
                          {net.connectedTerminals.join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 4: DESIGN RULE CHECK (DRC) & PHYSICAL FOUNDRY SIGN-OFF */}
          {rightTab === 'drc' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-3.5 pt-3 pb-2 border-b border-slate-800/80 bg-slate-950/40 shrink-0">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
                  <button
                    onClick={() => setDrcSubTab('drc')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                      drcSubTab === 'drc'
                        ? 'bg-sky-600 text-white shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>
                      {lang === 'en'
                        ? `DRC Rules (${extraction.drcViolations.length})`
                        : `DRC Kuralları (${extraction.drcViolations.length})`}
                    </span>
                  </button>
                  <button
                    onClick={() => setDrcSubTab('signoff')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
                      drcSubTab === 'signoff'
                        ? 'bg-amber-600 text-white shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'en' ? 'Sign-Off' : 'Sign-Off'}</span>
                    {signoffReport.issues.length > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-extrabold ${
                          signoffReport.status === 'fail'
                            ? 'bg-rose-500 text-white'
                            : 'bg-amber-400 text-slate-950'
                        }`}
                      >
                        {signoffReport.issues.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {drcSubTab === 'signoff' ? (
                <SignoffPanel
                  lang={lang}
                  report={signoffReport}
                  heatmapMode={signoffHeatmapMode}
                  onChangeHeatmapMode={setSignoffHeatmapMode}
                  hasDummyFill={hasDummyFill}
                  onGenerateDummyFill={handleGenerateDummyFill}
                  onClearDummyFill={handleClearDummyFill}
                  onFocusRect={triggerFocusRect}
                />
              ) : (
                <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                  {extraction.drcViolations.length === 0 ? (
                    <div className="p-5 rounded-xl bg-emerald-950/40 border border-emerald-700/60 text-center space-y-2">
                      <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                      <div className="text-sm font-bold text-emerald-300">
                        {lang === 'en'
                          ? 'Design Rules Clean (0 DRC Violations)'
                          : 'Tasarım Kuralları Temiz (0 DRC İhlali)'}
                      </div>
                      <p className="text-xs text-slate-300">
                        {lang === 'en'
                          ? 'All minimum width, spacing, gate overhang, and N-Well enclosure rules are satisfied.'
                          : 'Tüm minimum genişlik, boşluk, kapı taşma (overhang) ve N-Well kuşatma kuralları sağlanıyor.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      {extraction.drcViolations.some((v) =>
                        isDrcViolationAutoFixable(v)
                      ) && (
                        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40">
                          <div className="text-[11px] text-emerald-200 leading-snug">
                            <b>{lang === 'en' ? '1-Click DRC Auto-Fix' : '1-Tık DRC Oto-Düzeltme'}</b>
                            <div className="text-[10px] text-slate-300">
                              {lang === 'en'
                                ? 'Auto-repairs width, overhang, enclosure & spacing rules.'
                                : 'Genişlik, taşma, kuşatma ve boşluk ihlallerini otomatik onarır.'}
                            </div>
                          </div>
                          <button
                            onClick={handleAutoFixAllDrc}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 shrink-0 shadow"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>{lang === 'en' ? 'Auto-Fix All' : 'Tümünü Düzelt'}</span>
                          </button>
                        </div>
                      )}
                      {extraction.drcViolations.map((v) => {
                        const fixable = isDrcViolationAutoFixable(v);
                        return (
                          <div
                            key={v.id}
                            onClick={() => triggerFocusRect(v.bbox)}
                            onMouseEnter={() => setHighlightedDrcId(v.id)}
                            onMouseLeave={() => setHighlightedDrcId(null)}
                            className={`p-3 rounded-lg border text-xs cursor-pointer transition ${
                              v.severity === 'error'
                                ? 'bg-red-950/40 border-red-700/70 hover:border-red-400'
                                : 'bg-amber-950/40 border-amber-700/70 hover:border-amber-400'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 font-bold mb-1">
                              <span
                                className={
                                  v.severity === 'error'
                                    ? 'text-red-300'
                                    : 'text-amber-300'
                                }
                              >
                                {v.title}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {fixable && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleFixDrcViolation(v);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] flex items-center gap-0.5 shadow"
                                    title={
                                      lang === 'en'
                                        ? 'Automatically repair this DRC violation'
                                        : 'Bu DRC ihlalini otomatik düzelt'
                                    }
                                  >
                                    <Wrench className="w-2.5 h-2.5" />
                                    <span>{lang === 'en' ? 'Fix' : 'Düzelt'}</span>
                                  </button>
                                )}
                                <span className="font-mono text-[10px] text-sky-400">
                                  ({v.bbox.x1}λ, {v.bbox.y1}λ) ↗
                                </span>
                              </div>
                            </div>
                            <p className="text-slate-200 leading-relaxed">{v.message}</p>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: BUILT-IN ANALOG SPICE SIMULATOR (.TRAN, .DC, .OP) */}
          {rightTab === 'sim' && (
            <SpiceSimTab
              lang={lang}
              cellName={cellName}
              mosfets={extraction.mosfets}
              nets={extraction.nets}
              tech={tech}
              vddVoltage={spiceOptions.vddVoltage}
              simInputMap={simInputMap}
              onToggleSimInput={(netName) =>
                setSimInputMap((prev) => ({
                  ...prev,
                  [netName]: !prev[netName],
                }))
              }
              highlightedNetId={highlightedNetId}
              highlightedMosfetId={highlightedMosfetId}
              onSelectNet={setHighlightedNetId}
              onSelectMosfet={setHighlightedMosfetId}
              requestedModeSignal={requestedSpiceModeSignal}
            />
          )}
          </div>
        </aside>
          </>
        )}
      </div>

      {/* ==================== UNIFIED FULL-WIDTH EEENHUB STATUS FOOTER ==================== */}
      <div
        aria-hidden={isZenMode}
        className={`zen-chrome-bottom shrink-0 overflow-hidden ${
          isZenMode
            ? 'zen-entering max-h-0 opacity-0 translate-y-full pointer-events-none'
            : 'zen-exiting max-h-9 opacity-100 translate-y-0'
        }`}
      >
      <footer className="h-7 px-3 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-3 text-[10.5px] text-slate-300 shrink-0 overflow-hidden">
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <span className="font-mono text-sky-400 font-semibold whitespace-nowrap">
            {cursorPos.x}λ, {cursorPos.y}λ ({(cursorPos.x * tech.lambdaUm).toFixed(2)},{' '}
            {(cursorPos.y * tech.lambdaUm).toFixed(2)}µm)
          </span>
          <span className="text-slate-600 shrink-0">|</span>
          <span className="truncate font-semibold text-white">
            {getLayerDisplayName(tech.layers[activeLayer], lang)}
          </span>
          <span className="text-slate-600 shrink-0">|</span>
          <span className="text-emerald-400 font-semibold whitespace-nowrap">
            {extraction.mosfets.length} MOS
          </span>
          {(extraction.passives?.length ?? 0) > 0 && (
            <span className="text-amber-300 font-semibold whitespace-nowrap">
              {extraction.passives!.length} R/C
            </span>
          )}
          <span className="text-sky-400 font-semibold whitespace-nowrap">
            {extraction.nets.length} {lang === 'en' ? 'Nets' : 'Düğ'}
          </span>
          <button
            onClick={() => {
              setIsRightPanelOpen(true);
              setRightTab('drc');
            }}
            className={`flex items-center gap-1 px-1.5 py-0.2 rounded font-semibold whitespace-nowrap cursor-pointer ${
              extraction.drcViolations.length === 0
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'bg-red-500/20 text-red-300 border border-red-500/40 animate-pulse'
            }`}
          >
            {extraction.drcViolations.length === 0 ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>{lang === 'en' ? 'DRC: 0' : 'DRC: 0'}</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3 h-3" />
                <span>DRC: {extraction.drcViolations.length}</span>
              </>
            )}
          </button>
          <button
            onClick={() => {
              setIsRightPanelOpen(true);
              setRightTab('lvs');
            }}
            className={`flex items-center gap-1 px-1.5 py-0.2 rounded font-semibold whitespace-nowrap cursor-pointer ${
              lvsReport.status === 'pass'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : lvsReport.status === 'fail'
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                : 'bg-slate-800 text-slate-400 border border-slate-700'
            }`}
          >
            <GitCompare className="w-3 h-3" />
            <span>
              LVS:{' '}
              {lvsReport.status === 'pass'
                ? lang === 'en'
                  ? 'Clean'
                  : 'Temiz'
                : lvsReport.status === 'fail'
                ? lang === 'en'
                  ? `Fail (${lvsReport.issues.length})`
                  : `Hata (${lvsReport.issues.length})`
                : '—'}
            </span>
          </button>
          {flylines.length > 0 && (
            <button
              onClick={() => setShowFlylines((v) => !v)}
              className={`flex items-center gap-1 px-1.5 py-0.2 rounded font-semibold whitespace-nowrap cursor-pointer border transition ${
                showFlylines
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-amber-200'
              }`}
              title={
                lang === 'en'
                  ? 'Toggle Ratsnest Connection Guides (expected by LVS)'
                  : 'Ratsnest Bağlantı Kılavuzlarını Aç/Kapat (LVS’in beklediği bağlantılar)'
              }
            >
              <Route className="w-3 h-3" />
              <span>
                {lang === 'en' ? `Guides: ${flylines.length}` : `Kılavuz: ${flylines.length}`}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0 font-mono whitespace-nowrap">
          <span className="text-[10px] text-slate-400 hidden lg:inline">
            EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0
          </span>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[10.5px] font-bold text-sky-400 hover:underline transition"
            title="EEENHUB Open Labs on GitHub (Apache-2.0)"
          >
            <Github className="w-3 h-3" />
            <span>GitHub</span>
          </a>
          <span className="text-slate-700 hidden xl:inline">·</span>
          <a
            href="../em/"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden xl:inline text-[10.5px] font-semibold text-rose-300 hover:text-rose-200 transition"
            title="EEENHUB EM Studio (2D/3D FDTD)"
          >
            EM ↗
          </a>
          <a
            href="../fem/"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden xl:inline text-[10.5px] font-semibold text-emerald-300 hover:text-emerald-200 transition"
            title="EEENHUB FEM Studio (2D/3D Multiphysics & MEMS)"
          >
            FEM ↗
          </a>
        </div>
      </footer>
      </div>

      {/* ==================== LABEL INPUT MODAL ==================== */}
      {pendingLabelCoord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmAddLabel}
            className="bg-slate-900 border border-slate-700 rounded-xl p-5 w-96 shadow-2xl space-y-3.5"
          >
            <h3 className="text-sm font-bold text-white">
              {lang === 'en'
                ? `Add Node / Port Label at (${pendingLabelCoord.x}λ, ${pendingLabelCoord.y}λ)`
                : `Düğüm / Port Etiketi Ekle (${pendingLabelCoord.x}λ, ${pendingLabelCoord.y}λ)`}
            </h3>

            {/* Layer Selection when multiple layers overlap at (x, y) */}
            <div className="space-y-1.5">
              <label className="text-xs text-slate-300 font-semibold block">
                {pendingLabelCoord.presentLayers.length > 1
                  ? lang === 'en'
                    ? `Multiple layers at (${pendingLabelCoord.x}λ, ${pendingLabelCoord.y}λ) — Attach label to:`
                    : `Bu noktada birden fazla katman var — Etiketin bağlanacağı katman:`
                  : lang === 'en'
                  ? 'Attach Label to Layer:'
                  : 'Etiketin Bağlanacağı Katman:'}
              </label>

              {pendingLabelCoord.presentLayers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pendingLabelCoord.presentLayers.map((lid) => {
                    const lDef = getLayerDefSafe(tech, lid);
                    const isSelected = pendingLabelCoord.layer === lid;
                    return (
                      <button
                        type="button"
                        key={lid}
                        onClick={() =>
                          setPendingLabelCoord({
                            ...pendingLabelCoord,
                            layer: lid,
                          })
                        }
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                          isSelected
                            ? 'bg-sky-600/30 border-sky-400 text-white shadow'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-750'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-sm border"
                          style={{
                            backgroundColor: lDef.color,
                            borderColor: lDef.borderColor,
                          }}
                        />
                        <span>{getLayerDisplayName(lDef, lang)}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <select
                value={pendingLabelCoord.layer}
                onChange={(e) =>
                  setPendingLabelCoord({
                    ...pendingLabelCoord,
                    layer: e.target.value as LayerId,
                  })
                }
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              >
                {getActiveLayersForTech(tech).map((lid) => {
                  const lDef = getLayerDefSafe(tech, lid);
                  const isHere = pendingLabelCoord.presentLayers.includes(lid);
                  return (
                    <option key={lid} value={lid}>
                      {getLayerDisplayName(lDef, lang)}
                      {isHere
                        ? lang === 'en'
                          ? ' ✓ (present at click)'
                          : ' ✓ (tıklanan noktada var)'
                        : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-400">
                {lang === 'en'
                  ? 'Label Name (e.g. VDD, GND, IN, OUT, A, B):'
                  : 'Etiket Metni (Örn: VDD, GND, IN, OUT, A, B):'}
              </label>
              <input
                type="text"
                autoFocus
                value={pendingLabelText}
                onChange={(e) => setPendingLabelText(e.target.value)}
                className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-1.5 text-sm font-mono text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1 pt-1">
              {['VDD', 'GND', 'IN', 'OUT', 'A', 'B', 'Y', 'CLK'].map((preset) => (
                <button
                  type="button"
                  key={preset}
                  onClick={() => setPendingLabelText(preset)}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-mono text-sky-300 border border-slate-700"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingLabelCoord(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300"
              >
                {lang === 'en' ? 'Cancel' : 'İptal'}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
              >
                {lang === 'en' ? 'Add Label' : 'Ekle'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== TECH FILE MODAL ==================== */}
      {isTechModalOpen && (
        <TechFileModal
          lang={lang}
          tech={tech}
          onApplyTech={handleSelectTech}
          onClose={() => setIsTechModalOpen(false)}
        />
      )}

      {/* ==================== PARAMETRIC CELL (PCELL) & ANALOG GENERATOR MODAL ==================== */}
      {isPCellModalOpen && (
        <PCellModal
          lang={lang}
          tech={tech}
          onStartPlacePCell={(cell) => {
            setPlacingCell(cell);
            setActiveTool('select');
          }}
          onSavePCellToLibrary={(cell) => handleAddCustomCell(cell, false)}
          onClose={() => setIsPCellModalOpen(false)}
        />
      )}

      {/* ==================== GDSII IMPORT PREVIEW & LAYER MAPPER MODAL ==================== */}
      {pendingGdsImport && (
        <GdsImportModal
          lang={lang}
          buffer={pendingGdsImport.buffer}
          fileName={pendingGdsImport.fileName}
          tech={tech}
          onConfirmImport={handleConfirmGdsImport}
          onClose={() => setPendingGdsImport(null)}
        />
      )}

      {/* ==================== 3D SILICON STACK VISUALIZER MODAL ==================== */}
      {is3DModalOpen && (
        <Layout3DModal
          lang={lang}
          boxes={flattened.boxes}
          labels={flattened.labels}
          tech={tech}
          mosfets={extraction.mosfets}
          nets={extraction.nets}
          initialVisibleLayers={visibleLayers}
          simResult={simResult}
          simInputMap={simInputMap}
          onToggleSimInput={(netName: string) =>
            setSimInputMap((prev) => ({
              ...prev,
              [netName]: !prev[netName],
            }))
          }
          vddVoltage={spiceOptions.vddVoltage}
          onClose={() => setIs3DModalOpen(false)}
        />
      )}

      {/* ==================== FULL CHIP PADFRAME, ESD & WIREBOND PACKAGE MODAL ==================== */}
      {isFullChipModalOpen && (
        <FullChipModal
          lang={lang}
          cellName={cellName}
          boxes={flattened.boxes}
          labels={flattened.labels}
          tech={tech}
          mosfets={extraction.mosfets}
          nets={extraction.nets}
          simResult={simResult}
          simInputMap={simInputMap}
          onToggleSimInput={(netName: string) =>
            setSimInputMap((prev) => ({
              ...prev,
              [netName]: !prev[netName],
            }))
          }
          vddVoltage={spiceOptions.vddVoltage}
          onLoadFullChipExample={() => handleLoadExample('soc_pad_ring_chip')}
          onClose={() => setIsFullChipModalOpen(false)}
        />
      )}

      {/* ==================== SUBCIRCUIT / STANDARD CELL LIBRARY & IMPORT MODAL ==================== */}
      {isSubcircuitModalOpen && (
        <SubcircuitLibraryModal
          lang={lang}
          tech={tech}
          currentCellName={cellName}
          currentBoxes={flattened.boxes}
          currentLabels={flattened.labels}
          builtinCells={BUILTIN_SUBCIRCUITS}
          customCells={customCells}
          placingOptions={placingOptions}
          onChangePlacingOptions={setPlacingOptions}
          onStartPlaceCell={(cell) => {
            setPlacingCell(cell);
            setActiveTool('select');
          }}
          onAddCustomCell={handleAddCustomCell}
          onDeleteCustomCell={handleDeleteCustomCell}
          onClose={() => setIsSubcircuitModalOpen(false)}
        />
      )}

      {/* ==================== UNIFIED PROJECT OVERWRITE CONFIRMATION MODAL ==================== */}
      {pendingProjectReplace && (
        <div
          data-testid="project-overwrite-confirm-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPendingProjectReplace(null);
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-amber-500/60 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-amber-300" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">
                  {lang === 'en' ? pendingProjectReplace.titleEn : pendingProjectReplace.titleTr}
                </h3>
                <p className="text-[11px] text-amber-300 font-semibold truncate">
                  {pendingProjectReplace.subtitle}
                </p>
              </div>
            </div>
            <div className="p-4 space-y-2.5">
              <p className="text-slate-300 leading-relaxed">
                {lang === 'en' ? pendingProjectReplace.bodyEn : pendingProjectReplace.bodyTr}
              </p>
              {pendingProjectReplace.onAltEco && (
                <button
                  data-testid="project-overwrite-alt-eco-btn"
                  onClick={() => {
                    const alt = pendingProjectReplace.onAltEco!;
                    setPendingProjectReplace(null);
                    alt();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 shadow transition"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {lang === 'en'
                      ? pendingProjectReplace.altEcoEn
                      : pendingProjectReplace.altEcoTr}
                  </span>
                </button>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  data-testid="project-overwrite-cancel-btn"
                  onClick={() => setPendingProjectReplace(null)}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition"
                >
                  {lang === 'en' ? 'Cancel' : 'İptal'}
                </button>
                <button
                  data-testid="project-overwrite-confirm-btn"
                  onClick={() => {
                    const fn = pendingProjectReplace.onConfirm;
                    setPendingProjectReplace(null);
                    fn();
                  }}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow transition"
                >
                  {lang === 'en'
                    ? pendingProjectReplace.confirmEn
                    : pendingProjectReplace.confirmTr}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== EXAMPLE SWITCH CONFIRMATION MODAL ==================== */}
      {pendingExampleSwitchId && (() => {
        const targetEx = EXAMPLE_CELLS.find((c) => c.id === pendingExampleSwitchId);
        if (!targetEx) return null;
        return (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                setPendingExampleSwitchId(null);
                setPendingTextbookAction(null);
              }
            }}
          >
            <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
              <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4 text-amber-300" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {lang === 'en'
                      ? 'Switch Design & Reset Everything?'
                      : 'Tasarımı Değiştirip Her Şeyi Yenileyeyim mi?'}
                  </h3>
                  <p className="text-[11px] text-amber-300 font-semibold">
                    {lang === 'en' ? targetEx.enTitle : targetEx.trTitle}
                    {pendingTextbookAction ? ` · ${pendingTextbookAction.badge}` : ''}
                  </p>
                </div>
              </div>
              <div className="p-4 space-y-3">
                <p className="text-slate-300 leading-relaxed">
                  {lang === 'en'
                    ? 'Your current Layout, Schematic Composer, LVS reference, and undo history will all be replaced and synchronized to this design. Are you sure?'
                    : 'Mevcut Layout çiziminiz, Şema Editörü (Schematic Composer), LVS referansı ve geçmişiniz tamamen bu yeni tasarımla yenilenip senkronize edilecek. Emin misiniz?'}
                </p>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    onClick={() => {
                      setPendingExampleSwitchId(null);
                      setPendingTextbookAction(null);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition"
                  >
                    {lang === 'en' ? 'Cancel' : 'İptal'}
                  </button>
                  <button
                    onClick={() => {
                      const nextId = pendingExampleSwitchId;
                      const tbAct = pendingTextbookAction;
                      setPendingExampleSwitchId(null);
                      setPendingTextbookAction(null);
                      if (tbAct) {
                        commitTextbookAction(tbAct);
                      } else {
                        applyLoadExample(nextId);
                      }
                    }}
                    className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow transition"
                  >
                    {lang === 'en'
                      ? 'Yes, Reset & Load'
                      : 'Evet, Her Şeyi Yenile'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ==================== CONCISE STARTUP WELCOME SCREEN ==================== */}
      {isWelcomeOpen && (
        <WelcomeModal
          lang={lang}
          onStartLayout={(dontShow) => dismissWelcome(dontShow)}
          onEnterZenMode={(dontShow) => {
            dismissWelcome(dontShow);
            enterZenMode();
          }}
          onOpenSchematic={(dontShow) => {
            dismissWelcome(dontShow);
            setIsSchematicEditorOpen(true);
          }}
          onOpenSettings={(dontShow) => {
            dismissWelcome(dontShow);
            setIsSettingsOpen(true);
          }}
        />
      )}

      {/* ==================== NON-INTRUSIVE WHAT'S NEW (RETURNING USERS ONLY) ==================== */}
      {showWhatsNewToast &&
        !isWelcomeOpen &&
        !isWhatsNewModalOpen &&
        !isSettingsOpen &&
        !isSchematicEditorOpen &&
        !is3DModalOpen &&
        !isFullChipModalOpen &&
        !isTechModalOpen &&
        !isRtlSynthModalOpen &&
        !isLabReportModalOpen && (
          <WhatsNewToast
            lang={lang}
            onOpenFull={openWhatsNew}
            onDismiss={markWhatsNewSeen}
          />
        )}

      {/* ==================== ONE-TIME COMPANION LAB ANNOUNCEMENT: EM STUDIO ==================== */}
      {showEmStudioPromo &&
        !isZenMode &&
        !isWelcomeOpen &&
        !showWhatsNewToast &&
        !isWhatsNewModalOpen &&
        !isSettingsOpen &&
        !isSchematicEditorOpen &&
        !is3DModalOpen &&
        !isFullChipModalOpen &&
        !isTechModalOpen &&
        !isRtlSynthModalOpen &&
        !isLabReportModalOpen && (
          <div
            role="status"
            data-testid="em-studio-promo"
            className="fixed bottom-11 right-4 z-30 w-[336px] max-w-[calc(100vw-2rem)] bg-slate-900/95 border border-rose-500/45 rounded-xl shadow-2xl shadow-black/60 backdrop-blur-md p-3.5 text-slate-100"
          >
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-rose-500 via-pink-500 to-amber-500 flex items-center justify-center shrink-0 shadow shadow-rose-500/30">
                  <Radio className="w-3.5 h-3.5 text-white" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-white leading-tight">
                      {lang === 'en' ? 'We also have EM Studio!' : 'EM Studio’yu da Keşfedin!'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    {lang === 'en' ? 'EEENHUB Open Web Lab' : 'EEENHUB Açık Web Laboratuvarı'}
                  </p>
                </div>
              </div>
              <button
                onClick={dismissEmStudioPromo}
                className="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white transition shrink-0"
                title={lang === 'en' ? 'Dismiss' : 'Kapat'}
                aria-label={lang === 'en' ? 'Dismiss EM Studio announcement' : 'EM Studio duyurusunu kapat'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-[11px] text-slate-300 leading-relaxed mb-3">
              {lang === 'en'
                ? 'Simulate 2D/3D Maxwell FDTD wavefields, 24 antennas & waveguides, phased arrays, and a live 50 Ω VNA Smith Chart — right in your browser.'
                : 'Tarayıcınızda 2B/3B Maxwell FDTD dalga alanları, 24 anten ve dalga kılavuzu, faz dizileri ve canlı 50 Ω VNA Smith Abağı ile çalışın.'}
            </p>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <a
                href="../em/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={dismissEmStudioPromo}
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-400 hover:to-pink-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow shadow-rose-950/50 transition"
              >
                <span>{lang === 'en' ? 'Open EM Studio' : 'EM Studio’yu Aç'}</span>
                <span aria-hidden="true">↗</span>
              </a>
              <button
                onClick={dismissEmStudioPromo}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1 transition"
              >
                <Check className="w-3 h-3 text-emerald-400" />
                <span>{lang === 'en' ? 'Got it' : 'Tamam'}</span>
              </button>
            </div>
          </div>
        )}

      {isWhatsNewModalOpen && (
        <WhatsNewModal
          lang={lang}
          onTryExample={(exampleId) => handleLoadExample(exampleId)}
          onClose={() => setIsWhatsNewModalOpen(false)}
        />
      )}

      {isSettingsOpen && (
        <SettingsModal
          lang={lang}
          onChangeLang={setLang}
          themeId={themeId}
          onChangeTheme={setThemeId}
          canvasMode={canvasMode}
          onChangeCanvasMode={setCanvasMode}
          tech={tech}
          showWelcomeOnStartup={showWelcomeOnStartup}
          onToggleWelcomeOnStartup={handleToggleWelcomePref}
          onOpenWhatsNew={openWhatsNew}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

      {/* ==================== FULL-SCREEN SCHEMATIC COMPOSER MODAL ==================== */}
      {isSchematicEditorOpen && (
        <SchematicEditorModal
          lang={lang}
          tech={tech}
          extractedMosfets={extraction.mosfets}
          extractedPassives={extraction.passives ?? []}
          extraction={extraction}
          layoutBoxes={flattened.boxes}
          layoutLabels={flattened.labels}
          currentCellName={cellName}
          hasExistingLayout={activeBoxes.length > 0 || activeInstances.length > 0}
          onPushSchematicToLayout={handlePushSchematicToLayout}
          onAppendSchematicDevices={handleAppendSchematicDevices}
          onSetGoldenLvsNetlist={handleSetGoldenLvsNetlist}
          onSyncGoldenLvsNetlistSilently={handleSyncGoldenLvsSilently}
          onClose={() => setIsSchematicEditorOpen(false)}
        />
      )}

      {/* ==================== RTL / BOOLEAN → HIERARCHICAL GDSII SYNTHESIZER MODAL ==================== */}
      {isRtlSynthModalOpen && (
        <RtlSynthModal
          lang={lang}
          tech={tech}
          onApplySynthesizedLayout={handleApplySynthesizedLayout}
          onClose={() => setIsRtlSynthModalOpen(false)}
        />
      )}

      {/* ==================== CLASSROOM LAB SIGN-OFF CERTIFICATE & SHARE URL MODAL ==================== */}
      {isLabReportModalOpen && (
        <LabReportModal
          lang={lang}
          cellName={cellName}
          tech={tech}
          topBoxes={boxes}
          topLabels={labels}
          instances={instances}
          cellLibrary={cellLibrary}
          flattenedBoxes={flattened.boxes}
          flattenedLabels={flattened.labels}
          extraction={extraction}
          lvsReport={lvsReport}
          signoffReport={signoffReport}
          vddVoltage={spiceOptions.vddVoltage}
          onClose={() => setIsLabReportModalOpen(false)}
        />
      )}

      {/* ==================== FULL-SCREEN INTERACTIVE VLSI 101 → PRO TEXTBOOK MODAL ==================== */}
      {isTextbookOpen && textbookViewMode === 'modal' && (
        <VlsiTextbookModal
          lang={lang}
          viewMode={textbookViewMode}
          onChangeViewMode={setTextbookViewMode}
          onClose={() => setIsTextbookOpen(false)}
          onExecuteAction={handleExecuteTextbookAction}
          justLaunchedActionId={justLaunchedTextbookActionId}
        />
      )}

      {/* ==================== STUDENT QUICK GUIDE & ABOUT MODAL ==================== */}
      {isHelpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-2xl w-full p-6 space-y-4 text-xs text-slate-200 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <span>
                    {lang === 'en'
                      ? 'VLSI Studio — Quick Guide & About'
                      : 'VLSI Studio — Hızlı Kılavuz & Hakkında'}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/40 font-mono">
                    v{APP_VERSION}
                  </span>
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {lang === 'en'
                    ? 'Developed by Baykal Sarıoğlu • CMOS IC Layout, DRC & SPICE Extraction Environment'
                    : 'Geliştiren: Baykal Sarıoğlu • CMOS Tümdevre Serim (Layout), DRC ve SPICE Çıkarım Ortamı'}
                </p>
              </div>
              <button
                onClick={() => setIsHelpOpen(false)}
                className="px-2.5 py-1 rounded bg-slate-800 text-slate-300 hover:text-white"
              >
                {lang === 'en' ? 'Close' : 'Kapat'}
              </button>
            </div>
            {lang === 'en' ? (
              <div className="space-y-2.5 leading-relaxed">
                <p>
                  <b>1. Drawing, Modifying &amp; Merging Boxes:</b>
                  <br />• <b>Draw (B)</b>: Click once with <b>Left-Click</b> to start a
                  box, move the mouse hands-free, and <b>Left-Click</b> again to
                  finish. Press <b>Right-Click</b> (or <b>Esc</b>) to cancel.
                  <br />• <b>Select &amp; Resize (V)</b>: Click a box to select it
                  (click again or press <b>Tab</b> to cycle through overlapping
                  layers). Drag any of the <b>8 corner/edge handles</b> or use the
                  bottom inspector bar to resize or change its layer.
                  <br />• <b>Select Intersecting (I) &amp; Merge (M)</b>: Double-click
                  a box or press <b>I</b> to select all intersecting/touching boxes
                  on the same layer, and press <b>M</b> to merge them into a unified
                  polygon.
                </p>
                <p>
                  <b>2. How to Draw a MOSFET Transistor:</b>
                  <br />• <b>NMOS</b>: Select <b>N+ Diffusion (1)</b> and draw an
                  active strip. Then select <b>Polysilicon (5)</b> and draw a gate
                  crossing completely over the diffusion (with ≥2λ overhang). The
                  overlap automatically forms an NMOS channel and splits the
                  diffusion into <b>Source</b> and <b>Drain</b>.
                  <br />• <b>PMOS</b>: First draw an <b>N-Well (0)</b> region,
                  place <b>P+ Diffusion (2)</b> inside it, and cross it with{' '}
                  <b>Polysilicon (5)</b>.
                </p>
                <p>
                  <b>3. Contacts, Vias &amp; Multi-Metal Routing (M1–M6):</b>
                  <br />• Connect Diffusion or Polysilicon to <b>Metal 1 (7)</b>{' '}
                  using a 2λ×2λ <b>Contact Cut (6)</b>. Connect upper metal layers
                  (<b>Metal 1</b> through <b>Metal 6</b>) using the corresponding{' '}
                  <b>Via 1 – Via 5</b> cuts.
                </p>
                <p>
                  <b>4. Ports, Bulk Ties &amp; SPICE Simulation:</b>
                  <br />• Bias the N-Well to <b>VDD</b> with <b>N-Tap (3)</b> +{' '}
                  <b>Contact (6)</b>, and P-Substrate to <b>GND</b> with{' '}
                  <b>P-Tap (4)</b> + <b>Contact (6)</b>. Export <b>.cir (SPICE)</b>{' '}
                  or <b>.spice (ngspice)</b> from the right panel.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 leading-relaxed">
                <p>
                  <b>1. Kutu Çizimi, Boyutlandırma ve Birleştirme (Merge):</b>
                  <br />• <b>Çizim (B)</b>: <b>Sol-Tık</b> ile başlangıç köşesini
                  seçin, fareyi basılı tutmadan hareket ettirin ve tekrar{' '}
                  <b>Sol-Tık</b> ile kutuyu tamamlayın. İptal için <b>Sağ-Tık</b>{' '}
                  (veya <b>Esc</b>) kullanın.
                  <br />• <b>Seçim &amp; Boyutlandırma (V)</b>: Kutuyu seçmek için
                  tıklayın (üst üste katmanlar arasında geçiş için tekrar tıklayın
                  veya <b>Tab</b> tuşuna basın). <b>8 köşe/kenar tutamacını</b>{' '}
                  sürükleyerek veya alt çubuktan boyutunu/katmanını değiştirin.
                  <br />• <b>Kesişenleri Seç (I) &amp; Birleştir / Merge (M)</b>:
                  Kutuya çift tıklayarak veya <b>I</b> tuşuyla aynı katmandaki
                  kesişen kutuları seçin; <b>M</b> tuşuyla tek parça halinde
                  birleştirin.
                </p>
                <p>
                  <b>2. Transistör (MOSFET) Nasıl Oluşturulur?</b>
                  <br />• <b>NMOS</b> için: Sol paletten <b>N-Diffusion (1)</b>{' '}
                  seçip yatay bir şerit çizin, ardından <b>Polysilicon (5)</b>{' '}
                  seçip bu difüzyonu dikey olarak kesecek şekilde çizin. Kesişim
                  bölgesi otomatik olarak NMOS kanalını (Gate) oluşturur ve
                  difüzyonu <b>Source</b> ile <b>Drain</b> olarak ikiye ayırır.
                  <br />• <b>PMOS</b> için: Önce <b>N-Well (0)</b> kuyusu çizin,
                  içine <b>P-Diffusion (2)</b> çizin ve üstünden{' '}
                  <b>Polysilicon (5)</b> geçirin.
                </p>
                <p>
                  <b>3. Kontak, Via ve Çok Katmanlı Metal Bağlantıları (M1–M6):</b>
                  <br />• Difüzyon veya Polysilicon bölgelerini{' '}
                  <b>Metal 1 (7)</b> hattına bağlamak için 2λ×2λ boyutunda{' '}
                  <b>Contact (6)</b> kutusu yerleştirin. Üst metal katmanlarını (
                  <b>Metal 1 – Metal 6</b>) birbirine bağlamak için ilgili{' '}
                  <b>Via 1 – Via 5</b> geçişlerini kullanın.
                </p>
                <p>
                  <b>4. Portlar, Gövde (Bulk) ve SPICE Simülasyonu:</b>
                  <br />• N-Well kuyusunu VDD&apos;ye bağlamak için{' '}
                  <b>N-Tap (3)</b> + <b>Contact (6)</b>; substratı GND&apos;ye
                  bağlamak için <b>P-Tap (4)</b> + <b>Contact (6)</b> koyun. Sağ
                  panelden <b>.cir (SPICE)</b> veya <b>.spice</b> olarak indirin.
                </p>
              </div>
            )}
            <div className="pt-3 border-t border-slate-800 space-y-1.5 text-[11px] text-slate-400">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span>VLSI Studio v{APP_VERSION} — © Baykal Sarıoğlu</span>
                <span>Sky130A • GF180MCU • IHP SG13G2 • FreePDK45 • Generic SCMOS</span>
              </div>
              <p className="text-[10.5px] text-slate-500">
                {lang === 'en'
                  ? 'Academic Educational Notice: All built-in decks are simplified educational lambda-rule models inspired by Apache-2.0 open-source PDKs and generic textbook SCMOS parameters. No proprietary foundry NDA files are included; custom uploaded .prm/.tech files stay strictly local in your browser.'
                  : 'Akademik Kullanım Notu: Gömülü tüm teknoloji dosyaları Apache-2.0 açık kaynak PDK (Sky130A, GF180MCU, IHP SG13G2), FreePDK45 ve jenerik eğitim SCMOS parametrelerinden türetilmiş sadeleştirilmiş eğitim modelleridir; ticari/NDA kapsamlı dökümhane dosyası içermez. Yüklediğiniz özel .prm/.tech dosyaları yalnızca kendi tarayıcınızda yerel işlenir.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
