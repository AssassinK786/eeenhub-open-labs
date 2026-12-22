import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  AnyPCellParams,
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
  GdsImportResult,
  GdsProgressEvent,
  getGdsLayerMapForTech,
} from './engine/gdsExporter';
import { gdsClient, isGdsAbortedError } from './engine/gdsClient';
import { simulateCmosDc } from './engine/quickSim';
import { classifyCircuitNets, DcOpResult, TranSimResult } from './engine/spiceSimulator';
import { ngspiceClient } from './engine/ngspiceClient';
import {
  regenerateGroupedPCell,
  regeneratePCellInstance,
} from './engine/pcellGenerator';
import {
  buildSpiceReplaySummary,
  sampleSpiceReplayFrame,
} from './engine/spiceReplayEngine';
import { SpiceReplayHud, SpiceReplayOptions } from './components/SpiceReplayHud';
import { AnalogSenseHud } from './components/AnalogSenseHud';
import { ArenaHudBar } from './components/ArenaHudBar';
import { analyzeAnalogSense } from './engine/analogSenseEngine';
import {
  ArenaChallengeDef,
  ArenaCraftMode,
  ArenaProgressStore,
  ArenaSubmissionFile,
  ArenaVerificationResult,
  buildChallengeSubmission,
  computeSiliconElo,
  evaluateChallengeLocal,
  evaluateChallengeWithBsim4,
  getArenaChallenge,
  loadArenaProgress,
  recordArenaResult,
  saveArenaProgress,
} from './engine/challengeArenaEngine';
import {
  browserArenaBsim4Runner,
  downloadArenaTrophyCardPng,
  downloadChallengeSubmissionJson,
} from './engine/arenaTrophyCard';
import { CompiledVectorCycle } from './engine/digitalVectorEngine';
import {
  ArcadeFxSettings,
  DEFAULT_ARCADE_FX_SETTINGS,
} from './engine/arcadeFx';
import { buildDaVinciCodexPosterSvg } from './engine/daVinciCodex';
import { EditorTool, LayoutCanvas } from './components/LayoutCanvas';
import type { SpiceAnalysisMode } from './components/SpiceSimTab';
import type { TextbookViewMode } from './components/VlsiTextbookModal';
import { VlsiTextbookAction } from './data/vlsiTextbook';
import { PdkDeviceMenuPopover } from './components/PdkDeviceMenuPopover';
import { LvsTab } from './components/LvsTab';
import { SpiceToLayoutTab } from './components/SpiceToLayoutTab';
import { SignoffPanel } from './components/SignoffPanel';
import {
  getGuideText,
  GLOSSARY_GUIDE_LIST,
  resolveVerificationGuide,
} from './data/verificationGuides';
import { CrossSectionDrawer } from './components/CrossSectionDrawer';
import { WhatsNewModal, WhatsNewToast } from './components/WhatsNewModal';
import { ChunkErrorBoundary } from './components/ChunkErrorBoundary';
import { inspectUserPdkDeck } from './engine/userPdkSpiceAdapter';

// Code-split heavy on-demand modals & SPICE simulator tab so initial layout boot stays fast & lean
const loadTechFileModal = () =>
  import('./components/TechFileModal').then((m) => ({ default: m.TechFileModal }));
const loadLayout3DModal = () =>
  import('./components/Layout3DModal').then((m) => ({ default: m.Layout3DModal }));
const loadSiliconWalkFpvOverlay = () =>
  import('./components/SiliconWalkFpvOverlay').then((m) => ({ default: m.SiliconWalkFpvOverlay }));
const loadShannonStoryModal = () =>
  import('./components/ShannonStoryModal').then((m) => ({ default: m.ShannonStoryModal }));
const loadLithoSimModal = () =>
  import('./components/LithoSimModal').then((m) => ({ default: m.LithoSimModal }));
const loadMicroscopePhotoModal = () =>
  import('./components/MicroscopePhotoModal').then((m) => ({ default: m.MicroscopePhotoModal }));
const loadFabProcessModal = () =>
  import('./components/FabProcessModal').then((m) => ({ default: m.FabProcessModal }));
const loadFullChipModal = () =>
  import('./components/FullChipModal').then((m) => ({ default: m.FullChipModal }));
const loadSpiceSimTab = () =>
  import('./components/SpiceSimTab').then((m) => ({ default: m.SpiceSimTab }));
const loadVlsiTextbookModal = () =>
  import('./components/VlsiTextbookModal').then((m) => ({ default: m.VlsiTextbookModal }));
const loadSubcircuitLibraryModal = () =>
  import('./components/SubcircuitLibraryModal').then((m) => ({ default: m.SubcircuitLibraryModal }));
const loadGdsImportModal = () =>
  import('./components/GdsImportModal').then((m) => ({ default: m.GdsImportModal }));
const loadPCellModal = () =>
  import('./components/PCellModal').then((m) => ({ default: m.PCellModal }));
const loadRtlSynthModal = () =>
  import('./components/RtlSynthModal').then((m) => ({ default: m.RtlSynthModal }));
const loadLabReportModal = () =>
  import('./components/LabReportModal').then((m) => ({ default: m.LabReportModal }));
const loadSettingsModal = () =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }));
const loadSiliconArenaModal = () =>
  import('./components/SiliconArenaModal').then((m) => ({ default: m.SiliconArenaModal }));
const loadSchematicEditorModal = () =>
  import('./components/SchematicEditorModal').then((m) => ({ default: m.SchematicEditorModal }));
const loadProjectsModal = () =>
  import('./components/ProjectsModal').then((m) => ({ default: m.ProjectsModal }));

// Silent 1-time hover prefetch so frequently used tabs/modals open in ~0ms on click
const prefetchedLoaders = new WeakSet<() => Promise<unknown>>();
function prefetchChunk(loader: () => Promise<unknown>) {
  if (prefetchedLoaders.has(loader)) return;
  prefetchedLoaders.add(loader);
  loader().catch(() => {
    prefetchedLoaders.delete(loader);
  });
}

const TechFileModal = React.lazy(loadTechFileModal);
const Layout3DModal = React.lazy(loadLayout3DModal);
const SiliconWalkFpvOverlay = React.lazy(loadSiliconWalkFpvOverlay);
const ShannonStoryModal = React.lazy(loadShannonStoryModal);
const LithoSimModal = React.lazy(loadLithoSimModal);
const MicroscopePhotoModal = React.lazy(loadMicroscopePhotoModal);
const FabProcessModal = React.lazy(loadFabProcessModal);
const FullChipModal = React.lazy(loadFullChipModal);
const SpiceSimTab = React.lazy(loadSpiceSimTab);
const VlsiTextbookModal = React.lazy(loadVlsiTextbookModal);
const SubcircuitLibraryModal = React.lazy(loadSubcircuitLibraryModal);
const GdsImportModal = React.lazy(loadGdsImportModal);
const PCellModal = React.lazy(loadPCellModal);
const RtlSynthModal = React.lazy(loadRtlSynthModal);
const LabReportModal = React.lazy(loadLabReportModal);
const SettingsModal = React.lazy(loadSettingsModal);
const SiliconArenaModal = React.lazy(loadSiliconArenaModal);
const SchematicEditorModal = React.lazy(loadSchematicEditorModal);
const ProjectsModal = React.lazy(loadProjectsModal);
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
  getPersistedSchematicDraft,
  getPersistedSchematicPinNames,
  invalidatePersistedSchematicSync,
  markPersistedSchematicSyncedWithLayout,
  setPersistedSchematicDraft,
  syncPersistedSchematicDraft,
  type PersistedSchematicDraft,
} from './engine/schematicDraftStore';
import {
  buildStoredWorkspaceProject,
  deleteWorkspaceProject,
  duplicateWorkspaceProject,
  exportAllProjectsBundleJson,
  generateProjectId,
  getActiveWorkspaceProjectId,
  getWorkspaceProject,
  importProjectsBundleJson,
  isFileSystemAccessSupported,
  listWorkspaceProjects,
  openLocalDiskProjectFile,
  parseProjectJsonText,
  renameWorkspaceProject,
  sanitizeFileSlug,
  saveProjectAsNewDiskFile,
  saveProjectToDiskHandle,
  saveWorkspaceProject,
  setActiveWorkspaceProjectId,
  type LocalDiskFileHandle,
  type ProjectSaveStatus,
  type StoredWorkspaceProject,
} from './engine/projectWorkspaceStore';
import {
  clearCloudSession,
  connectDropboxOAuth,
  connectGoogleDriveOAuth,
  getCloudAdapter,
  loadCloudSession,
  syncWorkspaceWithCloud,
  type CloudProviderId,
  type CloudSession,
  type CloudSyncSummary,
} from './engine/cloudSyncEngine';
import { WelcomeModal } from './components/WelcomeModal';
import { LaunchSplash } from './components/LaunchSplash';
import { SmoothPresence } from './components/SmoothPresence';
import { WorkflowGuideId, WorkflowGuidePanel } from './components/WorkflowGuidePanel';
import {
  buildRtlMacroCellDefinition,
  computeNonOverlappingMacroOrigin,
  RtlSynthResult,
} from './engine/rtlSynthesizer';
import { autoFixDrcViolation, isDrcViolationAutoFixable } from './engine/drcAutoFix';
import { decodeCircuitFromHash } from './engine/shareAndReport';
import {
  buildStandaloneLayoutExportSvg,
  downloadSvgAsPng,
  downloadSvgFile,
} from './engine/svgPublicationExport';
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
  computeUnplacedSchematicLabels,
  generateSdlLayoutFromNetlist,
  ImportedSpiceSources,
  LVS_TEMPLATES,
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  parseSpiceSourcesAndBiases,
  RefMosfet,
  RefPassive,
  runLvsVerification,
  syncSchematicToLayoutEco,
} from './engine/lvsEngine';
import {
  generateHierarchicalSdlLayoutFromSpice,
  hasHierarchicalSubcircuits,
  syncHierarchicalSchematicToLayoutEco,
} from './engine/hierarchicalSdlEngine';
import {
  Box,
  CloudLightning,
  Compass,
  Copy,
  Database,
  Download,
  HardDrive,
  Save,
  Upload,
  Check,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  Eye,
  EyeOff,
  Factory,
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
  FilePlus2,
  Cpu,
  Activity,
  HelpCircle,
  Globe,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderOpen,
  Menu,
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
  Loader2,
  Maximize2,
  Microscope,
  Minimize2,
  Moon,
  Palette,
  Pause,
  Play,
  Plus,
  Radio,
  Sun,
  ToggleRight,
  X,
} from 'lucide-react';

const EM_STUDIO_PROMO_SEEN_KEY = 'vlsi-studio-seen-em-promo-v1';
const MODES_TIP_SEEN_KEY = 'vlsi-studio-modes-tip-seen-v1.7.0';
const UI_ANIMATIONS_STORAGE_KEY = 'vlsi-studio-ui-animations-v1';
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

  const isCompactViewportNow = () =>
    typeof window !== 'undefined' &&
    (window.innerWidth < 768 || (window.innerHeight < 520 && window.innerWidth < 960));
  const isLandscapePhoneNow = () =>
    typeof window !== 'undefined' &&
    window.innerHeight < 520 &&
    window.innerWidth < 960 &&
    window.innerWidth > window.innerHeight;

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(isCompactViewportNow);
  const [isLandscapePhone, setIsLandscapePhone] = useState<boolean>(isLandscapePhoneNow);
  const [isRightPanelOpen, setIsRightPanelOpen] = useState<boolean>(true);
  const [isWorkflowGuideOpen, setIsWorkflowGuideOpen] = useState<boolean>(false);
  const [activeWorkflowGuideId, setActiveWorkflowGuideId] = useState<WorkflowGuideId>('cpu_asm');
  const [isMobileInspectorOpen, setIsMobileInspectorOpen] = useState<boolean>(false);
  const [mobileInspectorExpanded, setMobileInspectorExpanded] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isMobileLayersOpen, setIsMobileLayersOpen] = useState<boolean>(false);
  // Auto-launch Mobile-First Artisan Zen Mode on phone/compact screens (portrait OR landscape) so the canvas stays 100% full-screen!
  const [isZenMode, setIsZenMode] = useState<boolean>(isCompactViewportNow);
  // Tracks intentional entries into Zen Mode (false -> true) for poetic Silicon Atelier reveal
  const [zenEntrySeq, setZenEntrySeq] = useState<number>(0);
  const prevZenModeRef = useRef<boolean>(isZenMode);
  useEffect(() => {
    if (!prevZenModeRef.current && isZenMode) {
      setZenEntrySeq((n) => n + 1);
    }
    prevZenModeRef.current = isZenMode;
  }, [isZenMode]);
  const [showModesTip, setShowModesTip] = useState<boolean>(false);

  const dismissModesTip = useCallback(() => {
    setShowModesTip(false);
    try {
      localStorage.setItem(MODES_TIP_SEEN_KEY, '1');
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const enterZenMode = useCallback(() => {
    dismissModesTip();
    setIsModesMenuOpen(false);
    setIsMobileInspectorOpen(false);
    setIsMobileMenuOpen(false);
    setIsMobileLayersOpen(false);
    setIsZenMode(true);
  }, [dismissModesTip]);

  useEffect(() => {
    const onResize = () => {
      const compact = isCompactViewportNow();
      const land = isLandscapePhoneNow();
      setIsMobileViewport(compact);
      setIsLandscapePhone(land);
      if (compact) {
        setIsZenMode(true);
      } else {
        setIsMobileMenuOpen(false);
        setIsMobileLayersOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  const [isFileMenuOpen, setIsFileMenuOpen] = useState<boolean>(false);
  const [isBuildMenuOpen, setIsBuildMenuOpen] = useState<boolean>(false);
  const [isPdkMenuOpen, setIsPdkMenuOpen] = useState<boolean>(false);
  const [is3DMenuOpen, setIs3DMenuOpen] = useState<boolean>(false);
  const [isFabMenuOpen, setIsFabMenuOpen] = useState<boolean>(false);
  const [leftPortsOpen, setLeftPortsOpen] = useState<boolean>(false);
  const [leftOverlaysOpen, setLeftOverlaysOpen] = useState<boolean>(false);
  const [secondaryLayersOpen, setSecondaryLayersOpen] = useState<boolean>(false);
  const [tertiaryLayersOpen, setTertiaryLayersOpen] = useState<boolean>(false);
  const [auxLayersOpen, setAuxLayersOpen] = useState<boolean>(false);
  const [sidebarLayerSearch, setSidebarLayerSearch] = useState<string>('');
  const [zenExtraLayersOpen, setZenExtraLayersOpen] = useState<boolean>(false);
  const [fitRequestKey, setFitRequestKey] = useState<number>(0);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [pdkMismatchDismissed, setPdkMismatchDismissed] = useState<boolean>(false);
  const [deferredLargeProject, setDeferredLargeProject] =
    useState<StoredWorkspaceProject | null>(null);
  const [workspaceProgress, setWorkspaceProgress] = useState<{
    titleEn: string;
    titleTr: string;
    detailEn?: string;
    detailTr?: string;
    pct: number;
  } | null>(null);
  const [pendingGdsImport, setPendingGdsImport] = useState<{
    sessionId: string;
    file?: File;
    buffer?: ArrayBuffer;
    fileName: string;
  } | null>(null);
  const [gdsExportJob, setGdsExportJob] = useState<{
    fileName: string;
    phase: GdsProgressEvent['phase'];
    pct: number;
    shapeCount?: number;
    gzip: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const buildMenuRef = useRef<HTMLDivElement | null>(null);
  const menu3DRef = useRef<HTMLDivElement | null>(null);
  const fabMenuRef = useRef<HTMLDivElement | null>(null);

  // Close top-bar dropdowns on outside click or Escape
  useEffect(() => {
    if (!isFileMenuOpen && !isBuildMenuOpen && !is3DMenuOpen && !isFabMenuOpen) return;
    const onDocClick = (ev: MouseEvent) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(ev.target as Node)) {
        setIsFileMenuOpen(false);
      }
      if (buildMenuRef.current && !buildMenuRef.current.contains(ev.target as Node)) {
        setIsBuildMenuOpen(false);
      }
      if (menu3DRef.current && !menu3DRef.current.contains(ev.target as Node)) {
        setIs3DMenuOpen(false);
      }
      if (fabMenuRef.current && !fabMenuRef.current.contains(ev.target as Node)) {
        setIsFabMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setIsFileMenuOpen(false);
        setIsBuildMenuOpen(false);
        setIs3DMenuOpen(false);
        setIsFabMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFileMenuOpen, isBuildMenuOpen, is3DMenuOpen, isFabMenuOpen]);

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
  const [rtlEditTargetCellId, setRtlEditTargetCellId] = useState<string | null>(null);
  const [isSchematicEditorOpen, setIsSchematicEditorOpen] = useState(false);
  const [isLabReportModalOpen, setIsLabReportModalOpen] = useState(false);
  const [currentExampleId, setCurrentExampleId] = useState<string>(EXAMPLE_CELLS[0].id);
  const [pendingExampleSwitchId, setPendingExampleSwitchId] = useState<string | null>(null);
  const [isApplyingProjectReplace, setIsApplyingProjectReplace] = useState<boolean>(false);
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
  const [isLaunchSplashOpen, setIsLaunchSplashOpen] = useState<boolean>(true);
  const [isLaunchSplashReplay, setIsLaunchSplashReplay] = useState<boolean>(false);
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
    autoSync?: boolean;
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
  const [uiAnimationsEnabled, setUiAnimationsEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(UI_ANIMATIONS_STORAGE_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-ui-motion', uiAnimationsEnabled ? 'on' : 'off');
    try {
      localStorage.setItem(UI_ANIMATIONS_STORAGE_KEY, uiAnimationsEnabled ? '1' : '0');
    } catch {
      // ignore
    }
  }, [uiAnimationsEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme-switching', 'true');
    root.setAttribute('data-theme', themeId);
    root.setAttribute('data-theme-mode', isLightTheme(themeId) ? 'light' : 'dark');
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        root.removeAttribute('data-theme-switching');
      });
    });
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeId);
      localStorage.setItem(EEENHUB_SUITE_THEME_KEY, themeId);
    } catch {
      // ignore
    }
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      root.removeAttribute('data-theme-switching');
    };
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
    // Never stack a second promo card right after the user just acknowledged Welcome on this visit
    setShowEmStudioPromo(false);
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
  const [openDrcHelpId, setOpenDrcHelpId] = useState<string | null>(null);
  const [showDrcGlossary, setShowDrcGlossary] = useState<boolean>(false);
  const [signoffHeatmapMode, setSignoffHeatmapMode] = useState<
    'none' | 'latchup' | 'density'
  >('none');
  const [isAnalogSenseMode, setIsAnalogSenseMode] = useState<boolean>(false);
  const [includeCouplingCaps, setIncludeCouplingCaps] = useState<boolean>(false);
  const [isArenaModalOpen, setIsArenaModalOpen] = useState<boolean>(false);
  const [isProjectsModalOpen, setIsProjectsModalOpen] = useState<boolean>(false);
  const [workspaceProjects, setWorkspaceProjects] = useState<StoredWorkspaceProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => generateProjectId());
  const [activeProjectName, setActiveProjectName] = useState<string>(EXAMPLE_CELLS[0].name);
  const [activeProjectCreatedAt, setActiveProjectCreatedAt] = useState<number>(() => Date.now());
  const [projectSaveStatus, setProjectSaveStatus] = useState<ProjectSaveStatus>('idle');
  const [lastProjectSavedAt, setLastProjectSavedAt] = useState<number | null>(null);
  const [linkedDiskFileName, setLinkedDiskFileName] = useState<string | null>(null);
  const linkedDiskFileHandleRef = useRef<LocalDiskFileHandle | null>(null);
  const [cloudSessions, setCloudSessions] = useState<Record<CloudProviderId, CloudSession | null>>(
    () => ({
      dropbox: loadCloudSession('dropbox'),
      google_drive: loadCloudSession('google_drive'),
    })
  );
  const [cloudBusyProvider, setCloudBusyProvider] = useState<CloudProviderId | null>(null);
  const [cloudLastSummary, setCloudLastSummary] = useState<CloudSyncSummary | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const workspaceHydratedRef = useRef<boolean>(false);
  const skipNextAutoSaveRef = useRef<boolean>(true);
  const [schematicSaveTick, setSchematicSaveTick] = useState<number>(0);
  const [isDragOverFile, setIsDragOverFile] = useState<boolean>(false);
  const dragDepthRef = useRef<number>(0);
  const [arenaProgress, setArenaProgress] = useState<ArenaProgressStore>(() =>
    loadArenaProgress()
  );
  const [activeArenaChallengeId, setActiveArenaChallengeId] = useState<string | null>(null);
  const [arenaCraftMode, setArenaCraftMode] = useState<ArenaCraftMode>('pure_manual');
  const [arenaLastVerified, setArenaLastVerified] = useState<ArenaVerificationResult | null>(null);
  const [arenaVerifying, setArenaVerifying] = useState<boolean>(false);
  const [arenaVerifyError, setArenaVerifyError] = useState<string | null>(null);
  const [arenaRunNonce, setArenaRunNonce] = useState<number>(0);
  const arenaElapsedSecRef = useRef<number>(0);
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
        ...(def.rtlMeta
          ? {
              rtlMeta: {
                ...def.rtlMeta,
                primaryInputs: [...def.rtlMeta.primaryInputs],
                primaryOutputs: [...def.rtlMeta.primaryOutputs],
                ...(def.rtlMeta.prOptions ? { prOptions: { ...def.rtlMeta.prOptions } } : {}),
              },
            }
          : {}),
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
  const [soloLayerId, setSoloLayerId] = useState<LayerId | null>(null);
  const preSoloVisibleRef = useRef<Record<LayerId, boolean> | null>(null);

  const handleSoloLayer = useCallback(
    (lid: LayerId) => {
      const allIds = Array.from(new Set([...LAYER_ORDER, ...getAllLayersForTech(tech)]));
      if (soloLayerId === lid) {
        const restored = preSoloVisibleRef.current;
        const next = {} as Record<LayerId, boolean>;
        for (const id of allIds) next[id] = restored ? restored[id] !== false : true;
        setVisibleLayers(next);
        setSoloLayerId(null);
        preSoloVisibleRef.current = null;
        return;
      }
      if (!soloLayerId) {
        preSoloVisibleRef.current = { ...visibleLayers };
      }
      const next = {} as Record<LayerId, boolean>;
      for (const id of allIds) next[id] = id === lid;
      setVisibleLayers(next);
      setActiveLayer(lid);
      setSoloLayerId(lid);
    },
    [soloLayerId, visibleLayers, tech]
  );

  const handleShowAllLayers = useCallback(() => {
    const allIds = Array.from(new Set([...LAYER_ORDER, ...getAllLayersForTech(tech)]));
    const next = {} as Record<LayerId, boolean>;
    for (const id of allIds) next[id] = true;
    setVisibleLayers(next);
    setSoloLayerId(null);
    preSoloVisibleRef.current = null;
  }, [tech]);

  const hasHiddenLayers = useMemo(
    () =>
      Boolean(soloLayerId) ||
      getAllLayersForTech(tech).some((lid) => visibleLayers[lid] === false),
    [soloLayerId, tech, visibleLayers]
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

  // Right Panel Tabs & Highlights (5 clean desktop tabs: SPICE | LVS | Circuit | DRC | Sim)
  const [rightTab, setRightTab] = useState<
    'spice' | 'lvs' | 'circuit' | 'drc' | 'sim'
  >('spice');
  const [circuitSubTab, setCircuitSubTab] = useState<'mosfets' | 'nets'>('mosfets');
  const [openSpiceOptions, setOpenSpiceOptions] = useState(false);
  const [hasMountedSimTab, setHasMountedSimTab] = useState(false);
  useEffect(() => {
    if (rightTab === 'sim') setHasMountedSimTab(true);
  }, [rightTab]);
  const [spiceSubTab, setSpiceSubTab] = useState<'export' | 'generate'>('export');
  const [highlightedNetId, setHighlightedNetId] = useState<string | null>(null);
  const [highlightedMosfetId, setHighlightedMosfetId] = useState<string | null>(
    null
  );
  const [highlightedDrcId, setHighlightedDrcId] = useState<string | null>(null);
  const [highlightedFlylineId, setHighlightedFlylineId] = useState<string | null>(
    null
  );

  // Label Dialog & Light-Speed Quick-Stamp State
  const [pendingLabelCoord, setPendingLabelCoord] = useState<{
    x: number;
    y: number;
    layer: LayerId;
    presentLayers: LayerId[];
  } | null>(null);
  const [pendingLabelText, setPendingLabelText] = useState('IN');
  const [quickStampLabelMode, setQuickStampLabelMode] = useState<boolean>(false);
  const [activeStampLabel, setActiveStampLabel] = useState<string>('');
  const [importedSpiceSourcesSignal, setImportedSpiceSourcesSignal] = useState<{
    sources: ImportedSpiceSources;
    nonce: number;
  } | null>(null);

  // SPICE Export Options
  const [spiceOptions, setSpiceOptions] = useState<SpiceExportOptions>({
    cellName: 'CMOS_INVERTER',
    asSubckt: false,
    preserveHierarchy: true,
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
  const [showFullSpiceNetlist, setShowFullSpiceNetlist] = useState(false);

  const activePdkDeckReport = useMemo(() => inspectUserPdkDeck(tech), [tech]);

  const handleAssignMosfetPdkModel = useCallback(
    (
      mosType: 'nmos' | 'pmos',
      channelBbox: { x1: number; y1: number; x2: number; y2: number },
      nextModelName: string
    ) => {
      const trimmed = nextModelName.trim();
      const targetDiffLayer = mosType === 'pmos' ? 'pdiff' : 'ndiff';
      let changed = false;
      const nextBoxes = activeBoxes.map((b) => {
        if (b.layer !== targetDiffLayer) return b;
        const bx1 = Math.min(b.x1, b.x2);
        const bx2 = Math.max(b.x1, b.x2);
        const by1 = Math.min(b.y1, b.y2);
        const by2 = Math.max(b.y1, b.y2);
        const overlaps =
          Math.min(bx2, channelBbox.x2) > Math.max(bx1, channelBbox.x1) &&
          Math.min(by2, channelBbox.y2) > Math.max(by1, channelBbox.y1);
        if (!overlaps) return b;
        changed = true;
        if (!trimmed) {
          const copy = { ...b };
          delete copy.pdkModelName;
          return copy;
        }
        return { ...b, pdkModelName: trimmed };
      });
      if (changed) {
        pushHistory(nextBoxes, activeLabels);
      }
    },
    [activeBoxes, activeLabels, pushHistory]
  );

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

  // Detect active-PDK layer mismatches (unmapped GDS visual layers, missing layer definitions,
  // or empty subcells left over from an unmapped PDK import) so the user always gets a clear
  // actionable notice instead of wondering why pads/metals are missing!
  const pdkLayerMismatchInfo = useMemo(() => {
    const visualGdsLayers = new Set<string>();
    const missingInPdkLayers = new Set<string>();
    for (let i = 0; i < flattened.boxes.length; i++) {
      const lid = flattened.boxes[i].layer;
      if (String(lid).startsWith('custom_gds_')) {
        visualGdsLayers.add(lid);
      } else if (!tech.layers[lid]) {
        missingInPdkLayers.add(lid);
      }
    }
    const libValues = Object.values(cellLibrary);
    let emptySubcells = 0;
    for (let i = 0; i < libValues.length; i++) {
      const c = libValues[i];
      if (c.boxes.length === 0 && (c.instances?.length ?? 0) === 0) {
        emptySubcells++;
      }
    }
    const hasPartialOldSnapshot =
      !tech.isCustom &&
      libValues.length >= 5 &&
      emptySubcells >= 3 &&
      emptySubcells / libValues.length >= 0.3;
    return {
      visualGdsCount: visualGdsLayers.size,
      missingLayerCount: missingInPdkLayers.size,
      emptySubcellCount: emptySubcells,
      hasMismatch:
        visualGdsLayers.size > 0 || missingInPdkLayers.size > 0 || hasPartialOldSnapshot,
    };
  }, [flattened.boxes, tech.layers, tech.isCustom, cellLibrary]);

  useEffect(() => {
    setPdkMismatchDismissed(false);
  }, [cellName, tech.id]);

  // Run Live Extraction & DRC whenever flattened geometry, tech, or language change
  const extraction = useMemo(
    () => extractLayout(flattened.boxes, flattened.labels, tech, lang),
    [flattened.boxes, flattened.labels, tech, lang]
  );

  // Live Analog Sense X-Ray Analysis (0 ms cost when both overlay and C_c PEX injection are OFF)
  const analogSenseReport = useMemo(
    () =>
      isAnalogSenseMode || includeCouplingCaps
        ? analyzeAnalogSense(flattened.boxes, extraction.mosfets, extraction.nets, tech)
        : null,
    [isAnalogSenseMode, includeCouplingCaps, flattened.boxes, extraction.mosfets, extraction.nets, tech]
  );

  // Silicon Arena Active Level Live Pre-Check (0 ms cost when not inside an Arena challenge)
  const activeArenaChallenge = useMemo(
    () => (activeArenaChallengeId ? getArenaChallenge(activeArenaChallengeId) ?? null : null),
    [activeArenaChallengeId]
  );
  const arenaLocalEval = useMemo(
    () =>
      activeArenaChallenge
        ? evaluateChallengeLocal({
            challenge: activeArenaChallenge,
            boxes,
            labels,
            instances,
            cellLibrary,
            tech,
            lang,
            craftMode: arenaCraftMode,
          })
        : null,
    [activeArenaChallenge, boxes, labels, instances, cellLibrary, tech, lang, arenaCraftMode]
  );
  const arenaRating = useMemo(() => computeSiliconElo(arenaProgress), [arenaProgress]);

  // Run Foundry-Grade Sign-Off Suite (Latch-Up, CMP Metal Density, Process Antenna!)
  const signoffReport = useMemo(
    () => runSignoffSuite(flattened.boxes, extraction, tech, lang),
    [flattened.boxes, extraction, tech, lang]
  );
  const signoffHardErrorCount = useMemo(
    () => signoffReport.issues.filter((i) => i.severity === 'error').length,
    [signoffReport]
  );
  const signoffWarnCount = useMemo(
    () => signoffReport.issues.filter((i) => i.severity === 'warning').length,
    [signoffReport]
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
      const wasEmpty = activeBoxes.length === 0 && activeInstances.length === 0;
      pushHistory(activeBoxes, activeLabels, [...activeInstances, newInst], nextLib);
      invalidatePersistedSchematicSync();
      setSelectedInstanceId(newInst.id);
      setLeftHierOpen(true);
      if (wasEmpty) {
        setFitRequestKey((k) => k + 1);
      }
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
      if (editStack.length === 0) {
        const flatNext = flattenHierarchy(
          res.nextBoxes,
          res.nextLabels,
          res.nextInstances,
          res.nextLibrary
        );
        const extNext = extractLayout(flatNext.boxes, flatNext.labels, tech, lang);
        const synced = syncPersistedSchematicDraft(
          null,
          cellName,
          extNext.mosfets,
          extNext.passives ?? [],
          {
            topBoxes: res.nextBoxes,
            topLabels: res.nextLabels,
            instances: res.nextInstances,
            cellLibrary: res.nextLibrary,
            extraction: extNext,
            tech,
          }
        );
        if (synced.hierarchicalSpice) {
          setRefNetlistText(synced.hierarchicalSpice);
        }
      } else {
        invalidatePersistedSchematicSync();
      }
      setSelectedInstanceId(res.createdInstance.id);
      setLeftHierOpen(true);
      showStatusBanner(
        lang === 'en'
          ? `Created hierarchical subcell "${res.createdCell.name}" (${res.createdInstance.name}) & synced to Schematic — Double-click to Edit-in-Place!`
          : `"${res.createdCell.name}" hiyerarşik alt hücresi oluşturuldu (${res.createdInstance.name}) ve Şematiğe senkronlandı — Çift tıklayıp yerinde düzenleyin!`
      );
    },
    [
      activeBoxes,
      activeLabels,
      activeInstances,
      cellLibrary,
      editStack.length,
      cellName,
      tech,
      pushHistory,
      lang,
      showStatusBanner,
    ]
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
      if (editStack.length === 0) {
        const flatNext = flattenHierarchy(
          res.nextBoxes,
          res.nextLabels,
          res.nextInstances,
          cellLibrary
        );
        const extNext = extractLayout(flatNext.boxes, flatNext.labels, tech, lang);
        const synced = syncPersistedSchematicDraft(
          null,
          cellName,
          extNext.mosfets,
          extNext.passives ?? [],
          {
            topBoxes: res.nextBoxes,
            topLabels: res.nextLabels,
            instances: res.nextInstances,
            cellLibrary,
            extraction: extNext,
            tech,
          }
        );
        if (synced.hierarchicalSpice) {
          setRefNetlistText(synced.hierarchicalSpice);
        } else if (synced.flatSpice) {
          setRefNetlistText(synced.flatSpice);
        }
      } else {
        invalidatePersistedSchematicSync();
      }
      setSelectedInstanceId(null);
      showStatusBanner(
        lang === 'en'
          ? `Flattened instance into ${res.addedBoxIds.length} editable local shapes & updated Schematic`
          : `Örnek ${res.addedBoxIds.length} adet yerel şekle düzleştirildi ve Şematik güncellendi`
      );
    },
    [
      activeBoxes,
      activeLabels,
      activeInstances,
      cellLibrary,
      editStack.length,
      cellName,
      tech,
      pushHistory,
      lang,
      showStatusBanner,
    ]
  );

  const handleMakeInstanceUnique = useCallback(
    (instId: string) => {
      const res = makeInstanceUnique(activeInstances, instId, cellLibrary);
      if (!res) return;
      pushHistory(activeBoxes, activeLabels, res.nextInstances, res.nextLibrary);
      invalidatePersistedSchematicSync();
      showStatusBanner(
        lang === 'en'
          ? `Cloned independent master cell "${res.newMaster.name}"`
          : `Bağımsız ana hücre "${res.newMaster.name}" oluşturuldu`
      );
    },
    [activeBoxes, activeLabels, activeInstances, cellLibrary, pushHistory, lang, showStatusBanner]
  );

  // Live Post-Placement PCell Re-Parameterization (Hierarchical SREF/AREF & Grouped SDL PCells!)
  const handleUpdatePCellInstance = useCallback(
    (instanceId: string, nextParams: AnyPCellParams, scope: 'this' | 'all') => {
      const res = regeneratePCellInstance(
        instanceId,
        nextParams,
        scope,
        activeInstances,
        cellLibrary,
        tech
      );
      if (!res) return;
      pushHistory(activeBoxes, activeLabels, res.nextInstances, res.nextLibrary);
    },
    [activeBoxes, activeLabels, activeInstances, cellLibrary, tech, pushHistory]
  );

  const handleUpdateGroupedPCell = useCallback(
    (groupId: string, nextParams: AnyPCellParams): string[] | null => {
      const res = regenerateGroupedPCell(groupId, nextParams, activeBoxes, activeLabels, tech);
      if (!res) return null;
      pushHistory(res.nextBoxes, res.nextLabels, activeInstances, cellLibrary);
      return res.newBoxIds;
    },
    [activeBoxes, activeLabels, activeInstances, cellLibrary, tech, pushHistory]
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

  const handleGenerateDummyFillLayers = useCallback(
    (targetLayers: LayerId[]) => {
      if (targetLayers.length === 0) return;
      const allFill: LayoutBox[] = [];
      const summaryParts: string[] = [];
      let workingFlat = flattened.boxes;
      for (const layer of targetLayers) {
        const fill = generateDummyMetalFill(workingFlat, tech, layer);
        if (fill.length > 0) {
          allFill.push(...fill);
          workingFlat = [...workingFlat, ...fill];
          summaryParts.push(`${layer.toUpperCase()} (+${fill.length})`);
        }
      }
      if (allFill.length === 0) {
        showStatusBanner(
          lang === 'en'
            ? 'No open CMP fill windows available on the selected metal layers.'
            : 'Seçili metal katmanlarında boş CMP dolgu alanı yok.'
        );
        return;
      }
      pushHistory([...boxes, ...allFill], labels, instances, cellLibrary, true);
      showStatusBanner(
        lang === 'en'
          ? `Inserted DRC-clean CMP Dummy Fill: ${summaryParts.join(' · ')}!`
          : `DRC-temiz CMP Dummy Fill eklendi: ${summaryParts.join(' · ')}!`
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
      preserveSchematicDraft = false,
      sourceSpiceText?: string
    ) => {
      const effectiveSpice = sourceSpiceText ?? refNetlistText;
      const activePassives = passives ?? parseSpiceReferencePassives(effectiveSpice);
      if (devices.length === 0 && activePassives.length === 0) return;
      // Auto-import any V/I DC bias, VDD, AC excitation & .ac frequency directives from SPICE deck!
      const parsedSources = parseSpiceSourcesAndBiases(effectiveSpice);
      if (parsedSources.hasAnySources || parsedSources.acSweep) {
        if (parsedSources.vddVoltage !== undefined) {
          setSpiceOptions((prev) => ({ ...prev, vddVoltage: parsedSources.vddVoltage! }));
        }
        setImportedSpiceSourcesSignal({ sources: parsedSources, nonce: Date.now() });
      }

      const nextName = suggestedCellName || cellName;
      if (suggestedCellName) setCellName(suggestedCellName);
      setCurrentExampleId('custom');
      setEditStack([]);
      setSelectedInstanceId(null);

      // TRUE HIERARCHICAL SDL: Preserve `.subckt` + `XU...` subcircuits as real Layout SREF instances!
      const hierSdl = hasHierarchicalSubcircuits(effectiveSpice)
        ? generateHierarchicalSdlLayoutFromSpice(effectiveSpice, tech, autoRoute)
        : null;

      if (hierSdl) {
        pushHistory(hierSdl.boxes, hierSdl.labels, hierSdl.instances, hierSdl.cellLibrary, true);
        setLeftHierOpen(true);
        setShowFlylines(true);
        setActiveTool(autoRoute ? 'select' : 'wire');
        setActiveLayer('metal1');
        setHighlightedNetId(null);
        setHighlightedMosfetId(null);
        setHighlightedDrcId(null);
        setHighlightedFlylineId(null);
        setFitRequestKey((k) => k + 1);

        const flatHier = flattenHierarchy(
          hierSdl.boxes,
          hierSdl.labels,
          hierSdl.instances,
          hierSdl.cellLibrary
        );
        const sdlExt = extractLayout(flatHier.boxes, flatHier.labels, tech, lang);
        if (!preserveSchematicDraft) {
          syncPersistedSchematicDraft(
            null,
            nextName,
            sdlExt.mosfets,
            sdlExt.passives ?? [],
            hierSdl.instances.length <= 24
              ? {
                  topBoxes: hierSdl.boxes,
                  topLabels: hierSdl.labels,
                  instances: hierSdl.instances,
                  cellLibrary: hierSdl.cellLibrary,
                  extraction: sdlExt,
                  tech,
                }
              : undefined
          );
        }
        const sdlLvs = runLvsVerification(
          devices,
          sdlExt,
          lang,
          12,
          activePassives,
          flatHier.boxes,
          flatHier.labels
        );
        const drcCount = sdlExt.drcViolations.length;
        const pasTxt = hierSdl.passiveCount > 0 ? ` + ${hierSdl.passiveCount} R/C` : '';
        const blockTagEn = `${hierSdl.instanceCount} SREF subcell(s) (${hierSdl.placedCount} MOS${pasTxt})`;
        const blockTagTr = `${hierSdl.instanceCount} SREF alt devre (${hierSdl.placedCount} MOS${pasTxt})`;
        if (autoRoute) {
        if (activeArenaChallengeId) setArenaCraftMode('assisted');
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
              ? `Hierarchical Layout Built: ${blockTagEn} — ${verdictEn}`
              : `Hiyerarşik Layout Kuruldu: ${blockTagTr} — ${verdictTr}`
          );
        } else {
          showStatusBanner(
            lang === 'en'
              ? `Placed ${blockTagEn} as hierarchical SREFs (DRC: ${drcCount}) — route between blocks with Wire (W)!`
              : `${blockTagTr} hiyerarşik SREF olarak yerleştirildi (DRC: ${drcCount}) — blokları Yol (W) ile bağlayın!`
          );
        }
        return;
      }

      const sdl = generateSdlLayoutFromNetlist(devices, tech, autoRoute, activePassives);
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
        if (activeArenaChallengeId) setArenaCraftMode('assisted');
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
      if (activeArenaChallengeId) setArenaCraftMode('assisted');
      setCellName(result.topCellName);
      setActiveProjectName((cur) =>
        EXAMPLE_CELLS.some((c) => c.name === cur) ? result.topCellName : cur
      );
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
      syncPersistedSchematicDraft(
        null,
        result.topCellName,
        extSyn.mosfets,
        extSyn.passives ?? [],
        result.instances.length > 0 && result.instances.length <= 24
          ? {
              topBoxes: result.boxes,
              topLabels: result.labels,
              instances: result.instances,
              cellLibrary: result.cellLibrary,
              extraction: extSyn,
              tech,
            }
          : undefined
      );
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
      setRtlEditTargetCellId(null);
      const engineTag =
        result.engine === 'yosys'
          ? `Yosys ${result.yosysVersion || '0.57'} · `
          : '';
      showStatusBanner(
        lang === 'en'
          ? `${engineTag}Synthesized ${result.topCellName}: ${result.instances.length} SREF std cells (${result.stats.mosfetCount} MOS) — 0 DRC & LVS CLEAN!`
          : `${engineTag}${result.topCellName} sentezlendi: ${result.instances.length} SREF standart hücre (${result.stats.mosfetCount} MOS) — 0 DRC & LVS TEMİZ!`
      );
    },
    [tech, pushHistory, lang, showStatusBanner]
  );

  const handleInsertSynthesizedMacro = useCallback(
    (result: RtlSynthResult, sourceVerilog: string) => {
      const { macroDef, dependencyLibrary } = buildRtlMacroCellDefinition(result, sourceVerilog);
      const nextLib = cloneLibrary(cellLibrary);
      for (const [depId, depDef] of Object.entries(dependencyLibrary)) {
        if (!nextLib[depId]) {
          nextLib[depId] = depDef;
        }
      }

      // Ensure distinct master name if another unrelated cell already uses it
      const existingNames = new Set(
        Object.values(nextLib).map((c) => c.name.trim().toUpperCase())
      );
      let finalMacroName = macroDef.name;
      let nameIdx = 2;
      while (existingNames.has(finalMacroName.trim().toUpperCase())) {
        finalMacroName = `${macroDef.name}_${nameIdx++}`;
      }
      macroDef.name = finalMacroName;
      nextLib[macroDef.id] = macroDef;

      const origin = computeNonOverlappingMacroOrigin(
        activeBoxes,
        activeInstances,
        cellLibrary,
        24
      );
      const usedInstNames = new Set(activeInstances.map((i) => i.name.toUpperCase()));
      let instIdx = 1;
      let instName = `X_${finalMacroName}_${instIdx}`;
      while (usedInstNames.has(instName.toUpperCase())) {
        instIdx++;
        instName = `X_${finalMacroName}_${instIdx}`;
      }

      const newInst: CellInstance = {
        id: `rtl-inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        cellId: macroDef.id,
        name: instName,
        x: origin.x,
        y: origin.y,
        flipX: false,
        flipY: false,
        rot90: 0,
        labelMode: 'prefix',
      };

      const nextInstances = [...activeInstances, newInst];
      pushHistory(activeBoxes, activeLabels, nextInstances, nextLib);
      if (!activeEditFrame) {
        const flatNext = flattenHierarchy(activeBoxes, activeLabels, nextInstances, nextLib);
        const extNext = extractLayout(flatNext.boxes, flatNext.labels, tech, lang);
        const synced = syncPersistedSchematicDraft(
          null,
          cellName,
          extNext.mosfets,
          extNext.passives ?? [],
          {
            topBoxes: activeBoxes,
            topLabels: activeLabels,
            instances: nextInstances,
            cellLibrary: nextLib,
            extraction: extNext,
            tech,
          }
        );
        if (synced.hierarchicalSpice) {
          setRefNetlistText(synced.hierarchicalSpice);
        }
      }
      setSelectedInstanceId(newInst.id);
      setLeftHierOpen(true);
      setActiveTool('select');
      setHighlightedNetId(null);
      setHighlightedMosfetId(null);
      setHighlightedDrcId(null);
      setFitRequestKey((k) => k + 1);
      setIsRtlSynthModalOpen(false);
      setRtlEditTargetCellId(null);
      const engineTag =
        result.engine === 'yosys' ? `Yosys ${result.yosysVersion || '0.57'} · ` : '';
      showStatusBanner(
        lang === 'en'
          ? `${engineTag}Inserted Hard Macro ${finalMacroName} (${instName} · ${result.instances.length} std cells, ${result.stats.mosfetCount} MOS) — existing chip untouched!`
          : `${engineTag}${finalMacroName} Hard Macro eklendi (${instName} · ${result.instances.length} standart hücre, ${result.stats.mosfetCount} MOS) — mevcut çip korundu!`
      );
    },
    [
      activeBoxes,
      activeLabels,
      activeInstances,
      activeEditFrame,
      cellLibrary,
      cellName,
      tech,
      pushHistory,
      lang,
      showStatusBanner,
    ]
  );

  const handleUpdateSynthesizedMacroInPlace = useCallback(
    (targetCellId: string, result: RtlSynthResult, sourceVerilog: string) => {
      const existingMaster = cellLibrary[targetCellId];
      if (!existingMaster) {
        handleInsertSynthesizedMacro(result, sourceVerilog);
        return;
      }
      const { macroDef, dependencyLibrary } = buildRtlMacroCellDefinition(
        result,
        sourceVerilog,
        targetCellId
      );
      const nextLib = cloneLibrary(cellLibrary);
      for (const [depId, depDef] of Object.entries(dependencyLibrary)) {
        if (!nextLib[depId]) {
          nextLib[depId] = depDef;
        }
      }
      nextLib[targetCellId] = macroDef;

      // Keep every top-level box, label, wire, and instance placement 100% pinned in place!
      pushHistory(activeBoxes, activeLabels, activeInstances, nextLib);
      if (!activeEditFrame) {
        const flatNext = flattenHierarchy(activeBoxes, activeLabels, activeInstances, nextLib);
        const extNext = extractLayout(flatNext.boxes, flatNext.labels, tech, lang);
        const synced = syncPersistedSchematicDraft(
          null,
          cellName,
          extNext.mosfets,
          extNext.passives ?? [],
          {
            topBoxes: activeBoxes,
            topLabels: activeLabels,
            instances: activeInstances,
            cellLibrary: nextLib,
            extraction: extNext,
            tech,
          }
        );
        if (synced.hierarchicalSpice) {
          setRefNetlistText(synced.hierarchicalSpice);
        }
      }
      setLeftHierOpen(true);
      setIsRtlSynthModalOpen(false);
      setRtlEditTargetCellId(null);
      const engineTag =
        result.engine === 'yosys' ? `Yosys ${result.yosysVersion || '0.57'} · ` : '';
      showStatusBanner(
        lang === 'en'
          ? `${engineTag}Updated Hard Macro ${macroDef.name} in place (${result.instances.length} std cells · ${result.stats.mosfetCount} MOS) — rest of chip unchanged!`
          : `${engineTag}${macroDef.name} Hard Macro yerinde güncellendi (${result.instances.length} standart hücre · ${result.stats.mosfetCount} MOS) — çipin kalanı sabit kaldı!`
      );
    },
    [
      activeBoxes,
      activeLabels,
      activeInstances,
      activeEditFrame,
      cellLibrary,
      cellName,
      tech,
      pushHistory,
      handleInsertSynthesizedMacro,
      lang,
      showStatusBanner,
    ]
  );

  const activeRtlMacroTarget = useMemo(() => {
    const candidateCellId =
      rtlEditTargetCellId ||
      (selectedInstanceId
        ? activeInstances.find((i) => i.id === selectedInstanceId)?.cellId ?? null
        : null);
    if (!candidateCellId) return null;
    const master = cellLibrary[candidateCellId];
    if (!master?.rtlMeta) return null;
    const instanceCount = activeInstances.filter((i) => i.cellId === candidateCellId).length;
    return {
      cellId: master.id,
      cellName: master.name,
      instanceCount: Math.max(1, instanceCount),
      rtlMeta: master.rtlMeta,
    };
  }, [rtlEditTargetCellId, selectedInstanceId, activeInstances, cellLibrary]);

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
      executeGenerateSdlLayout(
        parsedMos,
        autoRoute,
        suggestedCellName,
        parsedPassives,
        true,
        spiceText
      );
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

      // If canvas is currently empty, place devices (or hierarchical subcells!) cleanly from scratch
      if (activeBoxes.length === 0 && activeInstances.length === 0) {
        markNextLayoutSyncedRef.current = true;
        executeGenerateSdlLayout(
          parsedMos,
          false,
          suggestedCellName,
          parsedPassives,
          true,
          spiceText
        );
        return;
      }

      // HIERARCHICAL ECO SYNC: Preserve existing SREF subcells & routing, add new subcells as real SREFs!
      if (editStack.length === 0 && hasHierarchicalSubcircuits(spiceText)) {
        const hierEco = syncHierarchicalSchematicToLayoutEco(
          activeBoxes,
          activeLabels,
          activeInstances,
          cellLibrary,
          spiceText,
          tech
        );
        if (hierEco) {
          const hasHierChanges =
            hierEco.addedInstanceCount > 0 ||
            hierEco.removedInstanceCount > 0 ||
            hierEco.updatedMasterCount > 0 ||
            hierEco.addedMosCount > 0 ||
            hierEco.addedPassiveCount > 0 ||
            hierEco.removedMosCount > 0 ||
            hierEco.removedPassiveCount > 0 ||
            hierEco.updatedPassiveCount > 0;
          setShowFlylines(true);
          if (!hasHierChanges) {
            markPersistedSchematicSyncedWithLayout(extraction.mosfets, extraction.passives ?? []);
            showStatusBanner(
              lang === 'en'
                ? 'LVS Reference updated — all hierarchical subcells already exist on Layout (routing preserved)!'
                : 'LVS Referansı güncellendi — şemadaki tüm alt devreler zaten Layout’ta mevcut (routing korundu)!'
            );
            return;
          }
          markNextLayoutSyncedRef.current = true;
          pushHistory(hierEco.boxes, hierEco.labels, hierEco.instances, hierEco.cellLibrary);
          setLeftHierOpen(true);
          if (hierEco.addedInstanceCount > 0 || hierEco.addedMosCount > 0 || hierEco.addedPassiveCount > 0) {
            setActiveTool('wire');
            setActiveLayer('metal1');
            setFitRequestKey((k) => k + 1);
          }
          const parts: string[] = [];
          if (hierEco.addedInstanceCount > 0) parts.push(`+${hierEco.addedInstanceCount} SREF`);
          if (hierEco.removedInstanceCount > 0) parts.push(`-${hierEco.removedInstanceCount} SREF`);
          if (hierEco.updatedMasterCount > 0) parts.push(`~${hierEco.updatedMasterCount} Master`);
          if (hierEco.addedMosCount > 0) parts.push(`+${hierEco.addedMosCount} MOS`);
          if (hierEco.addedPassiveCount > 0) parts.push(`+${hierEco.addedPassiveCount} R/C`);
          if (hierEco.removedMosCount > 0) parts.push(`-${hierEco.removedMosCount} MOS`);
          if (hierEco.removedPassiveCount > 0) parts.push(`-${hierEco.removedPassiveCount} R/C`);
          if (hierEco.updatedPassiveCount > 0) parts.push(`~${hierEco.updatedPassiveCount} R/C`);
          showStatusBanner(
            lang === 'en'
              ? `Hierarchical ECO Sync (${parts.join(' · ')}) — subcells & routing preserved!`
              : `Hiyerarşik ECO Senkron (${parts.join(' · ')}) — alt devreler ve routing korundu!`
          );
          return;
        }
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
      cellLibrary,
      editStack.length,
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

  // Generate Live SPICE Netlist lazily when the SPICE Export tab is visible
  // (preserving Layout SREF/AREF subcells as genuine `.subckt` + `X...` calls!)
  const spiceNetlist = useMemo(() => {
    if (rightTab !== 'spice' || spiceSubTab !== 'export') return '';
    return generateSpiceNetlist(
      extraction,
      tech,
      {
        ...spiceOptions,
        cellName,
      },
      lang,
      instances.length > 0
        ? {
            topBoxes: boxes,
            topLabels: labels,
            instances,
            cellLibrary,
          }
        : undefined
    );
  }, [rightTab, spiceSubTab, extraction, tech, spiceOptions, cellName, lang, boxes, labels, instances, cellLibrary]);

  useEffect(() => {
    setShowFullSpiceNetlist(false);
  }, [cellName, extraction]);

  // Quick DC Logic Simulation & Shannon Switch View (1937) state
  const [simInputMap, setSimInputMap] = useState<Record<string, boolean>>({
    IN: false,
    A: true,
    B: true,
    GATE: true,
    DRAIN: true,
    SOURCE: false,
  });
  const [isShannonMode, setIsShannonMode] = useState(false);
  const [shannonAutoPlay, setShannonAutoPlay] = useState(false);
  /** Da Vinci Codex Mode ("Codex Silicii") — Florentine parchment, mineral glazes & quill ink */
  const [isDaVinciMode, setIsDaVinciMode] = useState(false);
  /** Neon Grid Mode — Cyber-holographic electric laser-grid CMOS canvas & trace pulses */
  const [isNeonGridMode, setIsNeonGridMode] = useState(false);
  /** Storm & Leaves Mode — Gentle rain, surface ripples, occasional lightning & drifting leaves */
  const [isStormMode, setIsStormMode] = useState(false);
  /** Experimental Silicon Walk 3D First-Person Die Explorer (local test prototype) */
  const [isSiliconWalkOpen, setIsSiliconWalkOpen] = useState(false);
  const [siliconWalkStartReplay, setSiliconWalkStartReplay] = useState(false);
  const siliconWalkStartReplayRef = useRef(false);
  siliconWalkStartReplayRef.current = siliconWalkStartReplay;
  const handleOpenSiliconWalk = useCallback((startWithReplay?: boolean) => {
    const shouldReplay = startWithReplay ?? isSpiceReplayActiveRef.current;
    siliconWalkStartReplayRef.current = shouldReplay;
    setSiliconWalkStartReplay(shouldReplay);
    setIsSiliconWalkOpen(true);
  }, []);
  const handleExitSiliconWalk = useCallback(() => {
    setIsSiliconWalkOpen(false);
    if (siliconWalkStartReplayRef.current) {
      siliconWalkStartReplayRef.current = false;
      setSiliconWalkStartReplay(false);
      setIsSpiceReplayActive(true);
    }
  }, []);
  /** Claude E. Shannon (1937) Story & Live Switching Algebra Modal */
  const [isShannonStoryOpen, setIsShannonStoryOpen] = useState(false);
  /** 2D FFT 193nm DUV / EUV Photolithography & Auto-OPC Simulator Modal */
  const [isLithoSimOpen, setIsLithoSimOpen] = useState(false);
  /** Decap Optical Microscope & FIB-SEM Electron Micrograph Photo Studio */
  const [isMicroscopeOpen, setIsMicroscopeOpen] = useState(false);
  /** Cleanroom Fab Time-Machine — Step-by-Step CMOS Fabrication Animation */
  const [isFabProcessOpen, setIsFabProcessOpen] = useState(false);
  /** Live SPICE DC Operating Point Back-Annotation overlay on Layout Canvas */
  const [annotateOpOnLayout, setAnnotateOpOnLayout] = useState(false);
  const [latestOpResult, setLatestOpResult] = useState<DcOpResult | null>(null);
  /** Experimental removable fun toy mode (granular toggles in unified Modes menu) */
  const [arcadeSettings, setArcadeSettings] = useState<ArcadeFxSettings>(
    DEFAULT_ARCADE_FX_SETTINGS
  );

  /** True whenever a heavy full-screen 3D, Fab, Litho, SEM or Schematic workspace covers the 2D canvas */
  const isHeavyFullscreenViewOpen =
    isSiliconWalkOpen ||
    is3DModalOpen ||
    isFullChipModalOpen ||
    isFabProcessOpen ||
    isLithoSimOpen ||
    isMicroscopeOpen ||
    isSchematicEditorOpen ||
    isRtlSynthModalOpen;

  /** Exact live circuit signature (all geometry, labels, subcells, Edit-in-Place defs, PDK & VDD).
   *  Any edit immediately invalidates stale SPICE Replay waveforms and .OP layout annotations! */
  const liveCircuitSignature = useMemo(() => {
    const deckSig = tech.spiceDeckFiles
      ? tech.spiceDeckFiles.map((f) => `${f.path}:${f.content.length}`).join(',')
      : '';
    let h = `${currentExampleId}|${cellName}|${tech.id}|${tech.prmFileName || ''}|${deckSig}|${tech.selectedSpiceCornerSection || ''}|${tech.selectedNmosModel || ''}|${tech.selectedPmosModel || ''}|${tech.lambdaUm}|${spiceOptions.vddVoltage}|B${boxes.length}|L${labels.length}|I${instances.length}|`;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      h += `${b.layer}:${b.x1},${b.y1},${b.x2},${b.y2};`;
    }
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i];
      h += `${l.text}@${l.x},${l.y},${l.layer};`;
    }
    for (let i = 0; i < instances.length; i++) {
      const inst = instances[i];
      h += `${inst.cellId}@${inst.x},${inst.y},${inst.rot90 || 0},${inst.flipX ? 1 : 0},${inst.flipY ? 1 : 0},${inst.cols || 1}x${inst.rows || 1},${inst.pitchX || 0}x${inst.pitchY || 0};`;
    }
    for (const [k, def] of Object.entries(cellLibrary)) {
      h += `C[${k}:`;
      for (let i = 0; i < def.boxes.length; i++) {
        const b = def.boxes[i];
        h += `${b.layer}:${b.x1},${b.y1},${b.x2},${b.y2};`;
      }
      for (let i = 0; i < def.labels.length; i++) {
        const l = def.labels[i];
        h += `${l.text}@${l.x},${l.y},${l.layer};`;
      }
      h += `I${def.instances?.length ?? 0}]`;
    }
    return h;
  }, [
    currentExampleId,
    cellName,
    tech.id,
    tech.prmFileName,
    tech.spiceDeckFiles,
    tech.selectedSpiceCornerSection,
    tech.selectedNmosModel,
    tech.selectedPmosModel,
    tech.lambdaUm,
    spiceOptions.vddVoltage,
    boxes,
    labels,
    instances,
    cellLibrary,
  ]);
  const liveCircuitSignatureRef = useRef(liveCircuitSignature);
  liveCircuitSignatureRef.current = liveCircuitSignature;

  /** Live Replay SPICE on Silicon (.TRAN waveforms animated directly on 2D silicon!) */
  const [latestTranPayload, setLatestTranPayload] = useState<{
    tran: TranSimResult;
    engineLabel: string;
    vdd: number;
    circuitSignature: string;
    programCycles?: CompiledVectorCycle[];
  } | null>(null);
  /** True after user edits/breaks the layout until a fresh .TRAN simulation completes for the new circuit */
  const [hasUserEditedSinceTran, setHasUserEditedSinceTran] = useState(false);
  const [isSpiceReplayActive, setIsSpiceReplayActive] = useState(false);
  const [isSpiceReplayPlaying, setIsSpiceReplayPlaying] = useState(true);
  const [spiceReplayLoop, setSpiceReplayLoop] = useState(true);
  const [spiceReplaySpeed, setSpiceReplaySpeed] = useState<0.15 | 0.5 | 1 | 2>(0.5);
  const [spiceReplayFrac, setSpiceReplayFrac] = useState(0);
  const [spiceReplayOptions, setSpiceReplayOptions] = useState<SpiceReplayOptions>({
    showVoltageTags: true,
    showCurrentParticles: true,
    electronFlow: true,
    acSmallSignalFlow: false,
    boostAnalogContrast: false,
  });
  const pendingStartSiliconReplayRef = useRef(false);
  const isSpiceReplayActiveRef = useRef(isSpiceReplayActive);
  isSpiceReplayActiveRef.current = isSpiceReplayActive;

  // Strict freshness invariant: Replay is NEVER allowed unless latest .TRAN matches the exact live circuit!
  const isTranPayloadFresh = Boolean(
    latestTranPayload &&
      latestTranPayload.tran.points.length > 1 &&
      latestTranPayload.circuitSignature === liveCircuitSignature
  );

  // Cancel all modes & canvas overlays that visually or functionally conflict with Replay SPICE on Silicon
  const clearConflictingModesForReplay = useCallback(() => {
    setIsShannonMode(false);
    setShannonAutoPlay(false);
    setIsAnalogSenseMode(false);
    setSignoffHeatmapMode('none');
    setAnnotateOpOnLayout(false);
    setIsDaVinciMode(false);
    setIsNeonGridMode(false);
    setIsStormMode(false);
    setCrossSectionCut(null);
    setArcadeSettings((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
  }, []);

  const spiceReplaySummary = useMemo(
    () =>
      isTranPayloadFresh && latestTranPayload
        ? buildSpiceReplaySummary(
            latestTranPayload.tran,
            latestTranPayload.vdd,
            extraction.mosfets
          )
        : null,
    [isTranPayloadFresh, latestTranPayload, extraction.mosfets]
  );

  const spiceReplayFrame = useMemo(() => {
    if (!isSpiceReplayActive || !isTranPayloadFresh || !latestTranPayload || !spiceReplaySummary) {
      return null;
    }
    return sampleSpiceReplayFrame(
      latestTranPayload.tran,
      extraction.mosfets,
      tech,
      latestTranPayload.vdd,
      spiceReplayFrac,
      spiceReplaySummary
    );
  }, [
    isSpiceReplayActive,
    isTranPayloadFresh,
    latestTranPayload,
    spiceReplaySummary,
    extraction.mosfets,
    tech,
    spiceReplayFrac,
  ]);

  const handleStartSiliconReplay = useCallback(
    (payload: {
      tran: TranSimResult;
      engineLabel: string;
      vdd: number;
      circuitSignature: string;
      programCycles?: CompiledVectorCycle[];
    }) => {
      if (!payload.tran || payload.tran.points.length < 2) return;
      // Refuse stale payloads whose circuit signature no longer matches the live layout
      if (payload.circuitSignature !== liveCircuitSignatureRef.current) {
        pendingStartSiliconReplayRef.current = false;
        setIsSpiceReplayActive(false);
        setIsSpiceReplayPlaying(false);
        setLatestTranPayload(null);
        showStatusBanner(
          lang === 'en'
            ? 'Circuit changed — click Run in SPICE .TRAN before replaying on silicon.'
            : 'Devre değişti — Silikonda oynatmadan önce SPICE .TRAN’da Çalıştır’a basın.'
        );
        return;
      }
      pendingStartSiliconReplayRef.current = false;
      clearConflictingModesForReplay();
      const summary = buildSpiceReplaySummary(payload.tran, payload.vdd, extraction.mosfets);
      setLatestTranPayload(payload);
      setHasUserEditedSinceTran(false);
      if (!summary.hasDcBiasAcSignal) {
        setSpiceReplayOptions((prev) =>
          prev.acSmallSignalFlow ? { ...prev, acSmallSignalFlow: false } : prev
        );
      }
      setSpiceReplayFrac(0);
      setIsSpiceReplayPlaying(true);
      setIsSpiceReplayActive(true);
      if (isMobileViewport) {
        setIsMobileInspectorOpen(false);
        setIsModesMenuOpen(false);
      }
    },
    [extraction.mosfets, isMobileViewport, clearConflictingModesForReplay, lang, showStatusBanner]
  );

  const handleStopSiliconReplay = useCallback(() => {
    pendingStartSiliconReplayRef.current = false;
    setIsSpiceReplayActive(false);
    setIsSpiceReplayPlaying(false);
  }, []);

  const handleLatestTranResult = useCallback(
    (
      payload: {
        tran: TranSimResult;
        engineLabel: string;
        vdd: number;
        circuitSignature: string;
        programCycles?: CompiledVectorCycle[];
      } | null
    ) => {
      // Discard stale or error-cleared results (e.g. async response arriving after layout was modified)
      if (!payload || payload.tran.points.length < 2 || payload.circuitSignature !== liveCircuitSignatureRef.current) {
        setLatestTranPayload(null);
        return;
      }
      setLatestTranPayload(payload);
      setHasUserEditedSinceTran(false);
      const summary = buildSpiceReplaySummary(payload.tran, payload.vdd, extraction.mosfets);
      if (!summary.hasDcBiasAcSignal) {
        setSpiceReplayOptions((prev) =>
          prev.acSmallSignalFlow ? { ...prev, acSmallSignalFlow: false } : prev
        );
      }
      if (pendingStartSiliconReplayRef.current && !isHeavyFullscreenViewOpen) {
        pendingStartSiliconReplayRef.current = false;
        clearConflictingModesForReplay();
        setSpiceReplayFrac(0);
        setIsSpiceReplayPlaying(true);
        setIsSpiceReplayActive(true);
        if (isMobileViewport) {
          setIsMobileInspectorOpen(false);
          setIsModesMenuOpen(false);
        }
      }
    },
    [extraction.mosfets, isMobileViewport, isHeavyFullscreenViewOpen, clearConflictingModesForReplay]
  );

  const handleSeekSiliconReplayTimeNs = useCallback(
    (timeNs: number) => {
      if (!spiceReplaySummary) return;
      const f = Math.max(
        0,
        Math.min(1, (timeNs - spiceReplaySummary.tStartNs) / Math.max(1e-6, spiceReplaySummary.durationNs))
      );
      setIsSpiceReplayPlaying(false);
      setSpiceReplayFrac(f);
    },
    [spiceReplaySummary]
  );

  const handleStepSiliconReplayFrame = useCallback(
    (delta: -1 | 1) => {
      const n = latestTranPayload?.tran.points.length ?? 60;
      const step = 1 / Math.max(20, Math.min(160, n - 1));
      setIsSpiceReplayPlaying(false);
      setSpiceReplayFrac((prev) => Math.max(0, Math.min(1, prev + delta * step)));
    },
    [latestTranPayload]
  );

  const handleLaunchSiliconReplayFromMenu = useCallback(() => {
    if (isSpiceReplayActive) {
      handleStopSiliconReplay();
      return;
    }
    if (isTranPayloadFresh && latestTranPayload) {
      handleStartSiliconReplay(latestTranPayload);
      return;
    }
    // If the user modified/broke the circuit since last sim, NEVER start Replay without explicit re-simulation!
    if (hasUserEditedSinceTran) {
      pendingStartSiliconReplayRef.current = false;
      setRightTab('sim');
      if (isMobileViewport) {
        setIsMobileInspectorOpen(true);
      } else {
        setIsRightPanelOpen(true);
      }
      setRequestedSpiceModeSignal((prev) => ({
        mode: 'tran',
        nonce: (prev?.nonce ?? 0) + 1,
        autoSync: false,
      }));
      showStatusBanner(
        lang === 'en'
          ? 'Circuit changed — click Run in SPICE .TRAN first before replaying on silicon.'
          : 'Devre değişti — Silikonda oynatmadan önce SPICE .TRAN içinde Çalıştır’a basın.'
      );
      return;
    }
    // Fresh unmodified preset: open Pro SPICE in .TRAN mode and start Replay ONLY once fresh .TRAN finishes cleanly!
    pendingStartSiliconReplayRef.current = true;
    setRightTab('sim');
    if (isMobileViewport) {
      setIsMobileInspectorOpen(true);
    } else {
      setIsRightPanelOpen(true);
    }
    setRequestedSpiceModeSignal((prev) => ({
      mode: 'tran',
      nonce: (prev?.nonce ?? 0) + 1,
      autoSync: true,
    }));
  }, [
    isSpiceReplayActive,
    isTranPayloadFresh,
    latestTranPayload,
    hasUserEditedSinceTran,
    isMobileViewport,
    handleStartSiliconReplay,
    handleStopSiliconReplay,
    lang,
    showStatusBanner,
  ]);

  // Immediately stop & invalidate Replay SPICE on Silicon (and .OP overlay) on ANY circuit/layout/PDK/VDD edit or cell switch!
  const prevCircuitTrackRef = useRef({ sig: liveCircuitSignature, exampleId: currentExampleId });
  useEffect(() => {
    const prev = prevCircuitTrackRef.current;
    if (prev.sig === liveCircuitSignature && prev.exampleId === currentExampleId) return;
    const isCellSwitch = prev.exampleId !== currentExampleId;
    prevCircuitTrackRef.current = { sig: liveCircuitSignature, exampleId: currentExampleId };

    const wasReplayLiveOrPending =
      isSpiceReplayActiveRef.current || pendingStartSiliconReplayRef.current;

    pendingStartSiliconReplayRef.current = false;
    setIsSpiceReplayActive(false);
    setIsSpiceReplayPlaying(false);
    setLatestTranPayload(null);
    setLatestOpResult(null);
    setAnnotateOpOnLayout(false);

    if (isCellSwitch) {
      setHasUserEditedSinceTran(false);
    } else {
      setHasUserEditedSinceTran(true);
      if (wasReplayLiveOrPending) {
        showStatusBanner(
          lang === 'en'
            ? 'Circuit modified — SPICE Replay stopped. Run .TRAN again to replay updated silicon.'
            : 'Devre değiştirildi — Silikon Replay durduruldu. Güncel devreyi izlemek için .TRAN çalıştırın.'
        );
      }
    }
  }, [liveCircuitSignature, currentExampleId, lang, showStatusBanner]);

  // Reverse mutual-exclusion guard: enabling ANY conflicting overlay/mode immediately cancels Replay SPICE on Silicon!
  const prevReplayConflictStateRef = useRef({
    shannon: isShannonMode,
    heatmap: signoffHeatmapMode !== 'none',
    opOverlay: annotateOpOnLayout,
    daVinci: isDaVinciMode,
    neon: isNeonGridMode,
    storm: isStormMode,
    arcade: arcadeSettings.enabled,
    crossSection: crossSectionCut !== null,
  });
  useEffect(() => {
    const prev = prevReplayConflictStateRef.current;
    const cur = {
      shannon: isShannonMode,
      heatmap: signoffHeatmapMode !== 'none',
      opOverlay: annotateOpOnLayout,
      daVinci: isDaVinciMode,
      neon: isNeonGridMode,
      storm: isStormMode,
      arcade: arcadeSettings.enabled,
      crossSection: crossSectionCut !== null,
    };
    const conflictTurnedOn =
      (!prev.shannon && cur.shannon) ||
      (!prev.heatmap && cur.heatmap) ||
      (!prev.opOverlay && cur.opOverlay) ||
      (!prev.daVinci && cur.daVinci) ||
      (!prev.neon && cur.neon) ||
      (!prev.storm && cur.storm) ||
      (!prev.arcade && cur.arcade) ||
      (!prev.crossSection && cur.crossSection);
    prevReplayConflictStateRef.current = cur;
    if (conflictTurnedOn && (isSpiceReplayActiveRef.current || pendingStartSiliconReplayRef.current)) {
      pendingStartSiliconReplayRef.current = false;
      setIsSpiceReplayActive(false);
      setIsSpiceReplayPlaying(false);
    }
  }, [
    isShannonMode,
    signoffHeatmapMode,
    annotateOpOnLayout,
    isDaVinciMode,
    isNeonGridMode,
    isStormMode,
    arcadeSettings.enabled,
    crossSectionCut,
  ]);

  // Entering 3D Explorer, 3D Silicon Stack, Full Chip, Fab, Litho, SEM or Schematic immediately stops all background
  // replays, auto-play timers, popovers & in-flight ngspice-46 Web Worker simulations!
  useEffect(() => {
    if (!isHeavyFullscreenViewOpen) return;
    pendingStartSiliconReplayRef.current = false;
    setIsSpiceReplayActive(false);
    setIsSpiceReplayPlaying(false);
    setShannonAutoPlay(false);
    setIsModesMenuOpen(false);
    setIsPdkMenuOpen(false);
    setIs3DMenuOpen(false);
    setIsFabMenuOpen(false);
    setIsFileMenuOpen(false);
    setIsBuildMenuOpen(false);
    ngspiceClient.abortPendingRuns('Paused background SPICE simulation for 3D / full-screen view');
  }, [isHeavyFullscreenViewOpen]);

  // Smooth 60 FPS Replay Playback Clock (base sweep = 5.5s at 1x -> calm 11s slow-mo at 0.5x!)
  useEffect(() => {
    if (!isSpiceReplayActive || !isSpiceReplayPlaying || isHeavyFullscreenViewOpen) return;
    let rafId = 0;
    let lastNow = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;
      const cycleSec = 5.5 / spiceReplaySpeed;
      setSpiceReplayFrac((prev) => {
        const next = prev + dt / cycleSec;
        if (next >= 1) {
          if (spiceReplayLoop) return next - 1;
          setIsSpiceReplayPlaying(false);
          return 1;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isSpiceReplayActive, isSpiceReplayPlaying, isHeavyFullscreenViewOpen, spiceReplaySpeed, spiceReplayLoop]);

  // Allow Escape to cleanly exit SPICE-on-Silicon Replay
  useEffect(() => {
    if (!isSpiceReplayActive) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setIsSpiceReplayActive(false);
        setIsSpiceReplayPlaying(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSpiceReplayActive]);
  /** User-customizable Lab / University / Designer signature for Da Vinci Codex folio & posters */
  const [daVinciLabName, setDaVinciLabName] = useState<string>(() => {
    try {
      return window.localStorage.getItem('vlsi-studio-codex-lab-v1') || '';
    } catch {
      return '';
    }
  });
  const [daVinciSubtitle, setDaVinciSubtitle] = useState<string>(() => {
    try {
      return window.localStorage.getItem('vlsi-studio-codex-sub-v1') || '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('vlsi-studio-codex-lab-v1', daVinciLabName);
    } catch {
      /* ignore storage quota / private mode */
    }
  }, [daVinciLabName]);
  useEffect(() => {
    try {
      window.localStorage.setItem('vlsi-studio-codex-sub-v1', daVinciSubtitle);
    } catch {
      /* ignore storage quota / private mode */
    }
  }, [daVinciSubtitle]);
  const [isModesMenuOpen, setIsModesMenuOpen] = useState(false);
  const [showArcadeFxDetails, setShowArcadeFxDetails] = useState(false);
  const modesMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isModesMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (
        modesMenuRef.current &&
        !modesMenuRef.current.contains(ev.target as Node)
      ) {
        setIsModesMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setIsModesMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isModesMenuOpen]);

  const toggleArcadeOption = useCallback(
    (
      key:
        | 'critters'
        | 'dustPuffs'
        | 'soundFx'
        | 'mosfetBirth'
        | 'shortSparks'
        | 'celebrations'
    ) => {
      setArcadeSettings((prev) => {
        const nextVal = !prev[key];
        return {
          ...prev,
          [key]: nextVal,
          enabled: nextVal ? true : prev.enabled,
        };
      });
    },
    []
  );
  const shannonStepRef = useRef(0);

  const shannonNets = useMemo(() => {
    const passivesList = extraction.passives ?? [];
    const classified = classifyCircuitNets(extraction.mosfets, extraction.nets);
    const supplySet = new Set(classified.supplyNets);
    const groundSet = new Set(classified.groundNets);
    const labeledNetNames = new Set(
      extraction.nets.filter((n) => n.isLabeled).map((n) => n.name)
    );

    let inputNets = [...classified.inputNets];
    if (inputNets.length === 0) {
      const gateFallback = new Set<string>();
      for (const m of extraction.mosfets) {
        if (!supplySet.has(m.gateNet) && !groundSet.has(m.gateNet)) {
          gateFallback.add(m.gateNet);
        }
      }
      inputNets = Array.from(gateFallback);
    }
    if (inputNets.length === 0 && passivesList.length > 0) {
      const passiveInputNames = new Set(['IN', 'VIN', 'V_IN', 'IN1', 'IN2', 'A', 'B', 'SIG']);
      const pInputs = new Set<string>();
      for (const p of passivesList) {
        for (const n of [p.netA, p.netB]) {
          if (
            n &&
            !supplySet.has(n) &&
            !groundSet.has(n) &&
            labeledNetNames.has(n) &&
            passiveInputNames.has(n.trim().toUpperCase())
          ) {
            pInputs.add(n);
          }
        }
      }
      inputNets = Array.from(pInputs);
    }

    const inputSet = new Set(inputNets);
    const outputSet = new Set(
      classified.outputNets.filter(
        (n) => !supplySet.has(n) && !groundSet.has(n) && !inputSet.has(n)
      )
    );
    if (passivesList.length > 0) {
      for (const p of passivesList) {
        for (const n of [p.netA, p.netB]) {
          if (
            n &&
            !supplySet.has(n) &&
            !groundSet.has(n) &&
            !inputSet.has(n) &&
            labeledNetNames.has(n)
          ) {
            outputSet.add(n);
          }
        }
      }
    }

    return {
      inputNets,
      outputNets: Array.from(outputSet),
      supplyNets: classified.supplyNets,
      groundNets: classified.groundNets,
    };
  }, [extraction.mosfets, extraction.nets, extraction.passives]);

  const effectiveSimInputMap = useMemo(() => {
    const next: Record<string, boolean> = { ...simInputMap };
    for (const netName of shannonNets.inputNets) {
      if (!(netName in next)) {
        next[netName] = false;
      }
    }
    return next;
  }, [simInputMap, shannonNets.inputNets]);

  const simResult = useMemo(
    () =>
      simulateCmosDc(
        extraction.mosfets,
        extraction.nets,
        effectiveSimInputMap,
        spiceOptions.vddVoltage,
        extraction.passives ?? [],
        {
          vthN: tech.models.nmos.vto,
          vthP: Math.abs(tech.models.pmos.vto),
        }
      ),
    [
      extraction.mosfets,
      extraction.nets,
      extraction.passives,
      effectiveSimInputMap,
      spiceOptions.vddVoltage,
      tech.models.nmos.vto,
      tech.models.pmos.vto,
    ]
  );

  const handleToggleSimInput = useCallback((netName: string) => {
    setSimInputMap((prev) => ({
      ...prev,
      [netName]: !Boolean(prev[netName]),
    }));
  }, []);

  // Auto-pause Shannon truth-table sweep when leaving Shannon View or switching circuits
  useEffect(() => {
    if (!isShannonMode) {
      setShannonAutoPlay(false);
    }
  }, [isShannonMode]);

  useEffect(() => {
    setShannonAutoPlay(false);
    shannonStepRef.current = 0;
  }, [currentExampleId]);

  useEffect(() => {
    if (
      !isShannonMode ||
      !shannonAutoPlay ||
      isHeavyFullscreenViewOpen ||
      shannonNets.inputNets.length === 0
    ) {
      return;
    }
    const cycleInputs = shannonNets.inputNets.slice(0, 3);
    const totalStates = 1 << cycleInputs.length;
    const timer = window.setInterval(() => {
      shannonStepRef.current = (shannonStepRef.current + 1) % totalStates;
      const step = shannonStepRef.current;
      setSimInputMap((prev) => {
        const next = { ...prev };
        for (let i = 0; i < cycleInputs.length; i++) {
          const bitIdx = cycleInputs.length - 1 - i;
          next[cycleInputs[i]] = Boolean((step >> bitIdx) & 1);
        }
        return next;
      });
    }, 1450);
    return () => window.clearInterval(timer);
  }, [isShannonMode, shannonAutoPlay, isHeavyFullscreenViewOpen, shannonNets.inputNets]);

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
    isLaunchSplashOpen ||
    isSchematicEditorOpen ||
    isArenaModalOpen ||
    isProjectsModalOpen ||
    isPCellModalOpen ||
    isRtlSynthModalOpen ||
    isSubcircuitModalOpen ||
    isTechModalOpen ||
    isSettingsOpen ||
    isHelpOpen ||
    isWelcomeOpen ||
    is3DModalOpen ||
    isSiliconWalkOpen ||
    isShannonStoryOpen ||
    isLithoSimOpen ||
    isMicroscopeOpen ||
    isFabProcessOpen ||
    isFullChipModalOpen ||
    isLabReportModalOpen ||
    isWhatsNewModalOpen ||
    Boolean(pendingProjectReplace) ||
    Boolean(pendingExampleSwitchId) ||
    Boolean(pendingGdsImport) ||
    Boolean(pendingLabelCoord) ||
    Boolean(pendingTextbookAction);

  // Global keyboard shortcuts (Tools + Layer 0..9 + Undo/Redo + Ctrl+S Save)
  // Mounted once in bubble phase via ref so LayoutCanvas's capture-phase editing shortcuts (R/H/V/O/I/M)
  // always run first and prevent layer-hotkey collisions (e.g., Via 3 = 'r', Metal 3 = 'w').
  const workspaceShortcutRef = useRef<{
    saveNow: () => void;
    saveAsDisk: () => void;
    openProjects: () => void;
  }>({
    saveNow: () => {},
    saveAsDisk: () => {},
    openProjects: () => {},
  });

  const appKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  appKeyDownRef.current = (e: KeyboardEvent) => {
    // Ctrl/Cmd+S works across the workspace (and inside Projects modal) to save instead of browser "Save Page"
    if (
      (e.ctrlKey || e.metaKey) &&
      (e.key.toLowerCase() === 's' || e.code === 'KeyS') &&
      !isRtlSynthModalOpen &&
      !isLaunchSplashOpen
    ) {
      e.preventDefault();
      if (e.shiftKey) {
        workspaceShortcutRef.current.saveAsDisk();
      } else {
        workspaceShortcutRef.current.saveNow();
      }
      return;
    }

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
      e.shiftKey &&
      (e.key.toLowerCase() === 'p' || e.code === 'KeyP')
    ) {
      e.preventDefault();
      workspaceShortcutRef.current.openProjects();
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
      dismissModesTip();
      setIsModesMenuOpen(false);
      setIsZenMode((v) => !v);
      return;
    }
    if (k === 's' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsShannonMode((v) => {
        if (!v) setIsAnalogSenseMode(false);
        return !v;
      });
      return;
    }
    if (k === 'a' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsModesMenuOpen(false);
      setIsAnalogSenseMode((v) => {
        if (!v) setIsShannonMode(false);
        return !v;
      });
      return;
    }
    if (k === 'd' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsDaVinciMode((v) => {
        if (!v) setIsNeonGridMode(false);
        return !v;
      });
      return;
    }
    if (k === 'n' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsNeonGridMode((v) => {
        if (!v) setIsDaVinciMode(false);
        return !v;
      });
      return;
    }
    if (k === 'r' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsStormMode((v) => !v);
      return;
    }
    if (k === 'f' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsModesMenuOpen(false);
      handleOpenSiliconWalk();
      return;
    }
    if (k === 'l' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsModesMenuOpen(false);
      setIsLithoSimOpen(true);
      return;
    }
    if (k === 'm' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsModesMenuOpen(false);
      setIsMicroscopeOpen(true);
      return;
    }
    if (k === 'p' && e.shiftKey) {
      e.preventDefault();
      dismissModesTip();
      setIsModesMenuOpen(false);
      setIsFabProcessOpen(true);
      return;
    }
    if (k === 'a' && !e.shiftKey) {
      e.preventDefault();
      setIsFileMenuOpen(false);
      setIsBuildMenuOpen(false);
      setIs3DMenuOpen(false);
      setIsFabMenuOpen(false);
      setIsModesMenuOpen(false);
      setIsPdkMenuOpen((v) => !v);
      return;
    }
    if ((k === 'd' && !e.shiftKey) || k === 'b') { setActiveTool('draw'); return; }
    if (k === 'w') { setActiveTool('wire'); return; }
    if (k === 'v' && !e.shiftKey) { setActiveTool('select'); return; }
    if (k === 'e') { setActiveTool('erase'); return; }
    if (k === 's' && !e.shiftKey) { setActiveTool('probe'); return; }
    if (k === 'l' && !e.shiftKey) { setActiveTool('label'); return; }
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

  // Live Schematic / Golden-Reference Unplaced Label Resolver (surfaces missing schematic ports right inside Label tool & Ports sidebar!)
  const schematicLabelStatus = useMemo(
    () =>
      computeUnplacedSchematicLabels(
        refDevices,
        refPassives,
        activeLabels,
        extraction.nets,
        getPersistedSchematicPinNames(),
        flylines,
        pendingLabelCoord
      ),
    [refDevices, refPassives, activeLabels, extraction.nets, flylines, pendingLabelCoord, isSchematicEditorOpen]
  );

  const handleOpenLabelDialog = useCallback(
    (x: number, y: number, preferredLayer: LayerId) => {
      const scanBoxes = editStack.length === 0 ? flattened.boxes : activeBoxes;
      const hitSet = new Set<LayerId>();
      for (const b of scanBoxes) {
        if (visibleLayers[b.layer] === false) continue;
        const bx1 = Math.min(b.x1, b.x2);
        const by1 = Math.min(b.y1, b.y2);
        const bx2 = Math.max(b.x1, b.x2);
        const by2 = Math.max(b.y1, b.y2);
        if (x >= bx1 && x <= bx2 && y >= by1 && y <= by2) {
          hitSet.add(b.layer);
        }
      }
      const isMarkerLayer = (lid: LayerId) =>
        lid === 'mim_cap' || lid === 'res_high' || lid === 'res_xhigh' || lid === 'nwell';
      const presentLayers = Array.from(hitSet).sort((a, b) => {
        const ma = isMarkerLayer(a) ? 1 : 0;
        const mb = isMarkerLayer(b) ? 1 : 0;
        if (ma !== mb) return ma - mb;
        return getLayerDefSafe(tech, b).zOrder - getLayerDefSafe(tech, a).zOrder;
      });

      let chosenLayer = preferredLayer;
      if (presentLayers.length > 0 && (!hitSet.has(preferredLayer) || isMarkerLayer(preferredLayer))) {
        chosenLayer = presentLayers[0];
      }

      const clickStatus = computeUnplacedSchematicLabels(
        refDevices,
        refPassives,
        activeLabels,
        extraction.nets,
        getPersistedSchematicPinNames(),
        flylines,
        { x, y }
      );

      // Light-Speed Quick-Stamp Mode: 1 click stamps the active unplaced schematic pin immediately (no modal!)
      // and auto-advances to the next missing pin!
      if (quickStampLabelMode) {
        const chosenStamp =
          (activeStampLabel && clickStatus.unplaced.includes(activeStampLabel)
            ? activeStampLabel
            : clickStatus.suggestedAtPoint ?? clickStatus.unplaced[0]) || '';
        if (chosenStamp) {
          const newLabel: LayoutLabel = {
            id: `lbl-${Date.now()}`,
            text: chosenStamp,
            x,
            y,
            layer: chosenLayer,
          };
          pushHistory(activeBoxes, [...activeLabels, newLabel]);
          const remaining = clickStatus.unplaced.filter((nm) => nm !== chosenStamp);
          setActiveStampLabel(remaining[0] ?? '');
          if (remaining.length === 0) {
            setQuickStampLabelMode(false);
          }
          showStatusBanner(
            lang === 'en'
              ? `Stamped "${chosenStamp}" on ${chosenLayer}${remaining.length > 0 ? ` · Next: ${remaining[0]}` : ' · All schematic ports placed ✓'}`
              : `"${chosenStamp}" (${chosenLayer}) yerleştirildi${remaining.length > 0 ? ` · Sıradaki: ${remaining[0]}` : ' · Tüm şema portları tamam ✓'}`
          );
          return;
        }
      }

      // Smartly pre-fill with flyline-suggested unplaced pin -> first unplaced schematic pin -> IN/OUT/GND/VDD
      const existingUpper = new Set(activeLabels.map((l) => l.text.trim().toUpperCase()));
      const smartDefault =
        clickStatus.suggestedAtPoint ??
        clickStatus.unplaced[0] ??
        (!existingUpper.has('IN')
          ? 'IN'
          : !existingUpper.has('OUT')
          ? 'OUT'
          : !existingUpper.has('GND')
          ? 'GND'
          : !existingUpper.has('VDD')
          ? 'VDD'
          : 'NET1');

      setPendingLabelCoord({ x, y, layer: chosenLayer, presentLayers });
      setPendingLabelText(smartDefault);
    },
    [
      editStack.length,
      flattened.boxes,
      activeBoxes,
      activeLabels,
      visibleLayers,
      tech,
      refDevices,
      refPassives,
      extraction.nets,
      flylines,
      quickStampLabelMode,
      activeStampLabel,
      pushHistory,
      showStatusBanner,
      lang,
    ]
  );

  const commitPendingLabel = useCallback(
    (labelText: string) => {
      if (!pendingLabelCoord || !labelText.trim()) return;
      const newLabel: LayoutLabel = {
        id: `lbl-${Date.now()}`,
        text: labelText.trim(),
        x: pendingLabelCoord.x,
        y: pendingLabelCoord.y,
        layer: pendingLabelCoord.layer,
      };
      pushHistory(activeBoxes, [...activeLabels, newLabel]);
      setPendingLabelCoord(null);
    },
    [pendingLabelCoord, activeBoxes, activeLabels, pushHistory]
  );

  const handleConfirmAddLabel = (e: React.FormEvent) => {
    e.preventDefault();
    commitPendingLabel(pendingLabelText);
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
    // Keep project name aligned when user is on an auto-named example or switching to blank workspace
    if (
      EXAMPLE_CELLS.some((c) => c.name === activeProjectName) ||
      activeProjectName === cellName
    ) {
      setActiveProjectName(ex.name);
    }
    linkedDiskFileHandleRef.current = null;
    setLinkedDiskFileName(null);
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
    setImportedSpiceSourcesSignal(null);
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
    syncPersistedSchematicDraft(
      ex.id,
      ex.name,
      extEx.mosfets,
      extEx.passives ?? [],
      exInsts.length > 0 && exInsts.length <= 24
        ? {
            topBoxes: exBoxes,
            topLabels: exLabels,
            instances: exInsts,
            cellLibrary: exLib,
            extraction: extEx,
            tech,
          }
        : undefined
    );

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

  const handleStartArenaChallenge = useCallback(
    (ch: ArenaChallengeDef) => {
      const starter = ch.buildStarter();
      const refTech = TECH_PRESETS[0];
      setTech(refTech);
      setSpiceOptions((prev) => ({ ...prev, vddVoltage: refTech.defaultVdd || 1.8 }));
      setCellName(ch.cellName);
      setCurrentExampleId('custom');
      setEditStack([]);
      setSelectedInstanceId(null);
      setCrossSectionCut(null);
      setRefNetlistText(starter.goldenSpiceNetlist);
      pushHistory(starter.boxes, starter.labels, [], {});
      setActiveArenaChallengeId(ch.id);
      setArenaCraftMode('pure_manual');
      setArenaLastVerified(null);
      setArenaVerifyError(null);
      arenaElapsedSecRef.current = 0;
      setArenaRunNonce((n) => n + 1);
      setIsArenaModalOpen(false);
      setIsWorkflowGuideOpen(false);
      setIsRightPanelOpen(false);
      if (ch.autoAnalogSense) {
        setIsAnalogSenseMode(true);
        setIncludeCouplingCaps(true);
      }
      setFitRequestKey((k) => k + 1);
      showStatusBanner(
        lang === 'en'
          ? `Silicon Arena Lv ${ch.level}: ${ch.titleEn} — edit layout & click "Verify with BSIM4"!`
          : `Silikon Arenası Sv ${ch.level}: ${ch.titleTr} — serimi düzenleyip "BSIM4 ile Doğrula"ya tıklayın!`
      );
    },
    [pushHistory, lang, showStatusBanner]
  );

  const handleVerifyActiveArenaChallenge = useCallback(async () => {
    if (!activeArenaChallenge || arenaVerifying) return;
    setArenaVerifying(true);
    setArenaVerifyError(null);
    try {
      const res = await evaluateChallengeWithBsim4({
        challenge: activeArenaChallenge,
        boxes,
        labels,
        instances,
        cellLibrary,
        tech,
        runner: browserArenaBsim4Runner,
        lang,
        craftMode: arenaCraftMode,
        elapsedSec: Number(arenaElapsedSecRef.current.toFixed(1)),
      });
      setArenaLastVerified(res);
      if (res.passed) {
        setArenaProgress((prev) => recordArenaResult(prev, res));
        showStatusBanner(
          lang === 'en'
            ? `Lv ${activeArenaChallenge.level} VERIFIED! ${res.medal.toUpperCase()} · ${res.score}/1000 pts (${res.dieAreaUm2} µm²)`
            : `Sv ${activeArenaChallenge.level} ONAYLANDI! ${res.medal.toUpperCase()} · ${res.score}/1000 puan (${res.dieAreaUm2} µm²)`
        );
      }
    } catch (err) {
      setArenaVerifyError(err instanceof Error ? err.message : String(err));
    } finally {
      setArenaVerifying(false);
    }
  }, [
    activeArenaChallenge,
    arenaVerifying,
    boxes,
    labels,
    instances,
    cellLibrary,
    tech,
    lang,
    arenaCraftMode,
    showStatusBanner,
  ]);

  const handleDownloadArenaTrophy = useCallback(() => {
    if (!activeArenaChallenge || !arenaLastVerified) return;
    downloadArenaTrophyCardPng({
      challenge: activeArenaChallenge,
      result: arenaLastVerified,
      playerName: arenaProgress.playerName,
      affiliation: arenaProgress.affiliation,
      elo: arenaRating.elo,
      boxes: flattened.boxes,
      tech,
    });
  }, [
    activeArenaChallenge,
    arenaLastVerified,
    arenaProgress.playerName,
    arenaProgress.affiliation,
    arenaRating.elo,
    flattened.boxes,
    tech,
  ]);

  const handleExportArenaSubmission = useCallback(() => {
    if (!activeArenaChallenge || !arenaLastVerified) return;
    const sub = buildChallengeSubmission({
      challengeId: activeArenaChallenge.id,
      playerName: arenaProgress.playerName,
      affiliation: arenaProgress.affiliation,
      techId: tech.id,
      craftMode: arenaCraftMode,
      boxes,
      labels,
      instances,
      cellLibrary,
      result: arenaLastVerified,
    });
    const slug = (arenaProgress.playerName.trim() || 'designer')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    downloadChallengeSubmissionJson(
      JSON.stringify(sub, null, 2),
      `vlsi-arena-lv${activeArenaChallenge.level}-${slug || 'entry'}.vlsichallenge.json`
    );
  }, [
    activeArenaChallenge,
    arenaLastVerified,
    arenaProgress.playerName,
    arenaProgress.affiliation,
    tech.id,
    arenaCraftMode,
    boxes,
    labels,
    instances,
    cellLibrary,
  ]);

  const handleInspectJudgeSubmission = useCallback(
    (sub: ArenaSubmissionFile) => {
      const ch = getArenaChallenge(sub.challengeId);
      const subTech = TECH_PRESETS.find((t) => t.id === sub.techId) ?? TECH_PRESETS[0];
      setTech(subTech);
      setCellName(`${sub.playerName.replace(/\s+/g, '_').toUpperCase()}_LV${ch?.level ?? 0}`);
      setCurrentExampleId('custom');
      setEditStack([]);
      setSelectedInstanceId(null);
      setCrossSectionCut(null);
      if (ch) {
        setRefNetlistText(ch.buildStarter().goldenSpiceNetlist);
        setActiveArenaChallengeId(ch.id);
        setArenaCraftMode(sub.craftMode);
        if (ch.autoAnalogSense) {
          setIsAnalogSenseMode(true);
          setIncludeCouplingCaps(true);
        }
      }
      pushHistory(sub.boxes, sub.labels, sub.instances, sub.cellLibrary);
      setArenaLastVerified(null);
      setIsArenaModalOpen(false);
      setFitRequestKey((k) => k + 1);
      showStatusBanner(
        lang === 'en'
          ? `Loaded ${sub.playerName}'s submission for inspection — click "Verify with BSIM4" to re-check live.`
          : `${sub.playerName} teslimi inceleme için yüklendi — canlı tekrar kontrol için "BSIM4 ile Doğrula"ya tıklayın.`
      );
    },
    [pushHistory, lang, showStatusBanner]
  );

  // Clear stale Arena BSIM4 verification banner immediately whenever geometry or PDK changes
  useEffect(() => {
    setArenaLastVerified(null);
  }, [liveCircuitSignature]);

  const handleLoadExample = (exampleId: string) => {
    if (exampleId === currentExampleId) return;
    setPendingExampleSwitchId(exampleId);
  };

  const handleNewBlankCircuit = () => {
    const hasContent =
      boxes.length > 0 || labels.length > 0 || instances.length > 0;
    if (!hasContent) {
      applyLoadExample('empty_cell');
      return;
    }
    setPendingExampleSwitchId('empty_cell');
  };

  const commitTextbookAction = (action: VlsiTextbookAction) => {
    if (action.exampleId) {
      applyLoadExample(action.exampleId);
    }
    if (action.tool) {
      setActiveTool(action.tool);
    }
    if (action.rightTab) {
      if (action.rightTab === 'schematic') {
        setIsSchematicEditorOpen(true);
      } else if (action.rightTab === 'mosfets' || action.rightTab === 'nets') {
        setIsRightPanelOpen(true);
        setRightTab('circuit');
        setCircuitSubTab(action.rightTab);
      } else {
        setIsRightPanelOpen(true);
        setRightTab(action.rightTab);
      }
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

  const handleExportGds = async (gzip = false) => {
    if (gdsExportJob) return;
    const safeName = (cellName || 'TOP_CELL').replace(/[^A-Za-z0-9_]/g, '_').toLowerCase();
    const targetFileName = `${safeName}.gds${gzip ? '.gz' : ''}`;
    setGdsExportJob({
      fileName: targetFileName,
      phase: 'export',
      pct: 4,
      shapeCount: 0,
      gzip,
    });
    try {
      const res = await gdsClient.exportGds(
        {
          cellName,
          boxes,
          labels,
          tech,
          instances,
          cellLibrary,
          gzip,
        },
        (ev) => {
          setGdsExportJob({
            fileName: targetFileName,
            phase: ev.phase,
            pct: ev.pct,
            shapeCount: ev.shapeCount,
            gzip,
          });
        }
      );
      setGdsExportJob(null);
      downloadBinaryFile(res.fileName, res.bytes);
      const sizeStr =
        res.bytes.byteLength >= 1024 * 1024
          ? `${(res.bytes.byteLength / (1024 * 1024)).toFixed(2)} MB`
          : `${(res.bytes.byteLength / 1024).toFixed(1)} KB`;
      const hierInfo =
        res.subcellCount > 0
          ? ` • ${res.subcellCount} subcell(s), ${res.instanceCount ?? res.subcellCount} SREF/AREF`
          : '';
      showStatusBanner(
        lang === 'en'
          ? `Exported ${res.fileName} (${sizeStr} • ${res.polygonCount.toLocaleString()} polygons${hierInfo} • ${res.pdkMapName})`
          : `${res.fileName} indirildi (${sizeStr} • ${res.polygonCount.toLocaleString()} poligon${hierInfo} • ${res.pdkMapName})`
      );
    } catch (err) {
      setGdsExportJob(null);
      if (isGdsAbortedError(err)) {
        showStatusBanner(
          lang === 'en' ? 'GDSII export cancelled' : 'GDSII dışa aktarma iptal edildi'
        );
        return;
      }
      showStatusBanner(
        lang === 'en'
          ? `GDSII export failed: ${err instanceof Error ? err.message : String(err)}`
          : `GDSII dışa aktarma hatası: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const buildCurrentWorkspaceSnapshot = useCallback(
    (overrides?: {
      id?: string;
      name?: string;
      createdAt?: number;
      linkedFileName?: string | null;
    }): StoredWorkspaceProject => {
      const targetId = overrides?.id ?? activeProjectId;
      const targetName = overrides?.name ?? (activeProjectName.trim() || cellName || 'UNTITLED');
      const targetCreated = overrides?.createdAt ?? activeProjectCreatedAt;
      const targetLinked =
        overrides && 'linkedFileName' in overrides
          ? overrides.linkedFileName ?? undefined
          : linkedDiskFileName ?? undefined;
      const existingCloudSync = workspaceProjects.find((p) => p.id === targetId)?.cloudSync;
      return buildStoredWorkspaceProject({
        id: targetId,
        name: targetName,
        version: APP_VERSION,
        cellName,
        tech,
        boxes,
        labels,
        instances,
        cellLibrary,
        mosfetCount: extraction.mosfets.length,
        currentExampleId,
        refNetlistText,
        spiceOptions,
        schematicDraft: getPersistedSchematicDraft(),
        createdAt: targetCreated,
        updatedAt: Date.now(),
        linkedFileName: targetLinked,
        cloudSync: existingCloudSync,
      });
    },
    [
      activeProjectId,
      activeProjectName,
      activeProjectCreatedAt,
      linkedDiskFileName,
      workspaceProjects,
      cellName,
      tech,
      boxes,
      labels,
      instances,
      cellLibrary,
      extraction.mosfets.length,
      currentExampleId,
      refNetlistText,
      spiceOptions,
    ]
  );

  const upsertWorkspaceProjectState = useCallback((record: StoredWorkspaceProject) => {
    setWorkspaceProjects((prev) => {
      const next = [record, ...prev.filter((p) => p.id !== record.id)];
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      return next;
    });
  }, []);

  const restoreLayoutProjectPayload = useCallback(
    (
      proj: LayoutProject,
      opts?: {
        projectId?: string;
        projectName?: string;
        createdAt?: number;
        updatedAt?: number;
        preserveUndo?: boolean;
        diskHandle?: LocalDiskFileHandle | null;
        diskFileName?: string | null;
        silent?: boolean;
        autoSaveAfterRestore?: boolean;
      }
    ) => {
      const nextCellName = proj.cellName || 'IMPORTED_CELL';
      const nextProjId = opts?.projectId || proj.projectId || generateProjectId();
      const nextProjName =
        opts?.projectName || proj.projectName || nextCellName;
      const resolvedTech =
        proj.customTech
          ? normalizeTechFile(proj.customTech)
          : TECH_PRESETS.find((t) => t.id === proj.techId) ?? tech;

      skipNextAutoSaveRef.current = !opts?.autoSaveAfterRestore;
      setActiveProjectId(nextProjId);
      setActiveProjectName(nextProjName);
      setActiveProjectCreatedAt(opts?.createdAt ?? proj.updatedAt ?? Date.now());
      setLastProjectSavedAt(opts?.updatedAt ?? proj.updatedAt ?? Date.now());
      setProjectSaveStatus(opts?.diskHandle ? 'synced' : 'saved');
      linkedDiskFileHandleRef.current = opts?.diskHandle ?? null;
      setLinkedDiskFileName(opts?.diskFileName ?? null);

      setCellName(nextCellName);
      setCurrentExampleId(proj.currentExampleId || 'custom');
      setTech(resolvedTech);
      const restoredCustomLayerIds = Object.keys(resolvedTech.layers || {}).filter(
        (lid) => !(LAYER_ORDER as readonly string[]).includes(lid)
      );
      if (restoredCustomLayerIds.length > 0) {
        setVisibleLayers((prev) => {
          const next = { ...prev };
          for (const lid of restoredCustomLayerIds) next[lid] = true;
          return next;
        });
        setTertiaryLayersOpen(true);
      }
      if (proj.spiceOptions) {
        setSpiceOptions(proj.spiceOptions);
      } else if (resolvedTech.defaultVdd) {
        setSpiceOptions((prev) => ({ ...prev, vddVoltage: resolvedTech.defaultVdd! }));
      }
      setEditStack([]);
      setSelectedInstanceId(null);
      setCrossSectionCut(null);
      setHighlightedNetId(null);
      setHighlightedMosfetId(null);
      setHighlightedDrcId(null);

      const nextBoxes = (proj.boxes || []).map((b) => ({ ...b }));
      const nextLabels = (proj.labels || []).map((l) => ({ ...l }));
      const nextInsts = (proj.instances || []).map((i) => ({ ...i }));
      const nextLib = proj.cellLibrary ? cloneLibrary(proj.cellLibrary) : {};

      if (opts?.preserveUndo) {
        pushHistory(nextBoxes, nextLabels, nextInsts, nextLib, true);
      } else {
        setPast([]);
        setFuture([]);
        setBoxes(nextBoxes);
        setLabels(nextLabels);
        setInstances(nextInsts);
        setCellLibrary(nextLib);
      }

      if (nextInsts.length > 0) {
        setLeftHierOpen(true);
      }

      const flatImp = flattenHierarchy(nextBoxes, nextLabels, nextInsts, nextLib);
      // Avoid running heavy synchronous extraction twice on large multi-thousand-polygon chips;
      // the main memoized extraction pipeline already computes it once after state commit.
      let mosCountForToast = 0;
      if (flatImp.boxes.length <= 8000) {
        const extImp = extractLayout(flatImp.boxes, flatImp.labels, resolvedTech, lang);
        mosCountForToast = extImp.mosfets.length;
        const savedDraft = proj.schematicDraft as PersistedSchematicDraft | undefined;
        if (
          savedDraft &&
          Array.isArray(savedDraft.comps) &&
          Array.isArray(savedDraft.wires)
        ) {
          setPersistedSchematicDraft(savedDraft);
          if (proj.refNetlistText) {
            setRefNetlistText(proj.refNetlistText);
          } else if (extImp.mosfets.length > 0 || (extImp.passives?.length ?? 0) > 0) {
            setRefNetlistText(buildReferenceNetlistFromExtraction(extImp, nextCellName));
          }
        } else if (extImp.mosfets.length > 0 || (extImp.passives?.length ?? 0) > 0) {
          const syncedProj = syncPersistedSchematicDraft(
            null,
            nextCellName,
            extImp.mosfets,
            extImp.passives ?? [],
            nextInsts.length > 0
              ? {
                  topBoxes: nextBoxes,
                  topLabels: nextLabels,
                  instances: nextInsts,
                  cellLibrary: nextLib,
                  extraction: extImp,
                  tech: resolvedTech,
                }
              : undefined
          );
          setRefNetlistText(
            proj.refNetlistText ||
              syncedProj.hierarchicalSpice ||
              buildReferenceNetlistFromExtraction(extImp, nextCellName)
          );
        } else {
          setPersistedSchematicDraft({
            cellName: nextCellName,
            comps: [],
            wires: [],
            lastSyncedLayoutSignature: '',
          });
          setRefNetlistText(
            proj.refNetlistText || '* Empty cell — add devices in Schematic or Layout\n'
          );
        }
      } else {
        setPersistedSchematicDraft({
          cellName: nextCellName,
          comps: [],
          wires: [],
          lastSyncedLayoutSignature: '',
        });
        setRefNetlistText(
          proj.refNetlistText || `* Large layout "${nextCellName}" (${flatImp.boxes.length.toLocaleString()} shapes)\n`
        );
      }

      setDeferredLargeProject(null);
      setFitRequestKey((k) => k + 1);
      void setActiveWorkspaceProjectId(nextProjId);

      if (!opts?.silent) {
        showStatusBanner(
          lang === 'en'
            ? `Opened project "${nextProjName}" (${mosCountForToast > 0 ? `${mosCountForToast} MOS, ` : ''}${flatImp.boxes.length.toLocaleString()} shapes)`
            : `"${nextProjName}" projesi açıldı (${mosCountForToast > 0 ? `${mosCountForToast} MOS, ` : ''}${flatImp.boxes.length.toLocaleString()} şekil)`
        );
      }
    },
    [tech, lang, pushHistory, showStatusBanner]
  );

  const nextPaintFrame = useCallback(
    () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => resolve());
        });
      }),
    []
  );

  /**
   * Restores a saved or imported LayoutProject with a guaranteed visible `%` progress bar
   * whenever the payload is non-trivial, yielding animation frames so the UI never freezes silently.
   */
  const runStagedProjectRestore = useCallback(
    async (
      proj: LayoutProject,
      opts: Parameters<typeof restoreLayoutProjectPayload>[1],
      label: string,
      forceProgress = false
    ) => {
      const libBoxes = proj.cellLibrary
        ? Object.values(proj.cellLibrary).reduce((s, c) => s + (c.boxes?.length ?? 0), 0)
        : 0;
      const estShapes = (proj.boxes?.length ?? 0) + libBoxes;
      const isHeavy =
        forceProgress || estShapes > 500 || (proj.instances?.length ?? 0) > 12;

      if (!isHeavy) {
        restoreLayoutProjectPayload(proj, opts);
        return;
      }

      setWorkspaceProgress({
        titleEn: `Loading "${label}"`,
        titleTr: `"${label}" Yükleniyor`,
        detailEn: `Preparing ${estShapes.toLocaleString()} stored shapes & hierarchy…`,
        detailTr: `${estShapes.toLocaleString()} şekil ve hiyerarşi hazırlanıyor…`,
        pct: 22,
      });
      await nextPaintFrame();

      setWorkspaceProgress({
        titleEn: `Loading "${label}"`,
        titleTr: `"${label}" Yükleniyor`,
        detailEn: 'Mounting layers, subcell instances & extraction…',
        detailTr: 'Katmanlar, alt hücreler ve çıkarım yükleniyor…',
        pct: 62,
      });
      await nextPaintFrame();

      try {
        restoreLayoutProjectPayload(proj, opts);
        setWorkspaceProgress({
          titleEn: `Loading "${label}"`,
          titleTr: `"${label}" Yükleniyor`,
          detailEn: 'Rendering canvas & fitting die…',
          detailTr: 'Tuval çiziliyor ve ekrana sığdırılıyor…',
          pct: 100,
        });
        await nextPaintFrame();
        await new Promise<void>((r) => window.setTimeout(r, 140));
      } finally {
        setWorkspaceProgress(null);
      }
    },
    [restoreLayoutProjectPayload, nextPaintFrame]
  );

  // Startup Hydration: Restore last active project from browser IndexedDB (unless opening a #vlsi= share link)
  // Guard: Large full-chip GDS imports (> 4,000 shapes) are NEVER auto-restored on boot so startup stays instant!
  useEffect(() => {
    let cancelled = false;
    const hasShareHash =
      typeof window !== 'undefined' && window.location.hash.includes('vlsi=');
    const LARGE_AUTOLOAD_LIMIT = 4000;

    Promise.all([listWorkspaceProjects(), getActiveWorkspaceProjectId()]).then(
      ([storedList, storedActiveId]) => {
        if (cancelled) return;
        setWorkspaceProjects(storedList);
        if (!hasShareHash && storedList.length > 0) {
          const target =
            (storedActiveId
              ? storedList.find((p) => p.id === storedActiveId)
              : null) ?? storedList[0];
          if (target) {
            const libBoxes = target.payload.cellLibrary
              ? Object.values(target.payload.cellLibrary).reduce(
                  (sum, c) => sum + (c.boxes?.length ?? 0),
                  0
                )
              : 0;
            const estShapes = Math.max(
              target.boxCount || 0,
              (target.payload.boxes?.length ?? 0) + libBoxes
            );
            if (estShapes > LARGE_AUTOLOAD_LIMIT) {
              // Skip heavy auto-load on boot; offer 1-click optional Resume instead!
              setDeferredLargeProject(target);
              skipNextAutoSaveRef.current = true;
            } else {
              restoreLayoutProjectPayload(target.payload, {
                projectId: target.id,
                projectName: target.name,
                createdAt: target.createdAt,
                updatedAt: target.updatedAt,
                preserveUndo: false,
                diskHandle: null,
                diskFileName: null,
                silent: true,
              });
            }
          }
        }
        workspaceHydratedRef.current = true;
      }
    );

    return () => {
      cancelled = true;
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced IndexedDB Auto-Save whenever the active design changes (never blocks 60 FPS editing!)
  // Guard: Skip automatic IndexedDB snapshots for massive imported GDS chips (> 6,000 shapes)
  // so editing stays lag-free and next page reload stays instant.
  useEffect(() => {
    if (!workspaceHydratedRef.current) return;
    if (activeArenaChallengeId) return;
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }

    const totalMasterBoxes =
      boxes.length +
      Object.values(cellLibrary).reduce((sum, c) => sum + (c.boxes?.length ?? 0), 0);
    if (totalMasterBoxes > 6000 || flattened.boxes.length > 6000) {
      setProjectSaveStatus('idle');
      return;
    }

    setProjectSaveStatus('saving');
    const timer = window.setTimeout(() => {
      const record = buildCurrentWorkspaceSnapshot();
      void saveWorkspaceProject(record).then((ok) => {
        if (!ok) {
          setProjectSaveStatus('error');
          return;
        }
        void setActiveWorkspaceProjectId(record.id);
        upsertWorkspaceProjectState(record);
        setLastProjectSavedAt(record.updatedAt);
        setProjectSaveStatus('saved');
      });
    }, 650);

    return () => window.clearTimeout(timer);
  }, [
    boxes,
    labels,
    instances,
    cellLibrary,
    flattened.boxes.length,
    cellName,
    tech,
    refNetlistText,
    spiceOptions,
    activeProjectName,
    currentExampleId,
    schematicSaveTick,
    activeArenaChallengeId,
    buildCurrentWorkspaceSnapshot,
    upsertWorkspaceProjectState,
  ]);

  const handleSyncCloud = useCallback(
    async (provider: CloudProviderId, sessionOverride?: CloudSession) => {
      const session = sessionOverride ?? cloudSessions[provider];
      if (!session) return;
      setCloudBusyProvider(provider);
      setCloudError(null);
      try {
        // Flush active workspace to IndexedDB first if tracked or edited
        let currentList = await listWorkspaceProjects();
        const isTracked = currentList.some((p) => p.id === activeProjectId);
        if (isTracked || past.length > 0) {
          const curRec = buildCurrentWorkspaceSnapshot();
          await saveWorkspaceProject(curRec);
          currentList = [curRec, ...currentList.filter((p) => p.id !== curRec.id)];
        }
        const prevActiveUpdated =
          currentList.find((p) => p.id === activeProjectId)?.updatedAt ?? 0;

        const summary = await syncWorkspaceWithCloud(session, currentList, tech);
        setWorkspaceProjects(summary.updatedProjects);
        setCloudLastSummary(summary);

        // If the currently open project received a newer cloud revision, refresh the canvas
        const updatedActive = summary.updatedProjects.find((p) => p.id === activeProjectId);
        if (updatedActive && updatedActive.updatedAt > prevActiveUpdated + 1000) {
          restoreLayoutProjectPayload(updatedActive.payload, {
            projectId: updatedActive.id,
            projectName: updatedActive.name,
            createdAt: updatedActive.createdAt,
            updatedAt: updatedActive.updatedAt,
            preserveUndo: false,
            silent: true,
          });
        }

        const provLabel = provider === 'dropbox' ? 'Dropbox' : 'Google Drive';
        showStatusBanner(
          lang === 'en'
            ? `Synced ${provLabel}: ${summary.pushed} pushed, ${summary.pulled} pulled`
            : `${provLabel} senkronlandı: ${summary.pushed} yüklendi, ${summary.pulled} indirildi`
        );
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        if (rawMsg.includes('(401)')) {
          clearCloudSession(provider);
          setCloudSessions((prev) => ({ ...prev, [provider]: null }));
          setCloudError(
            lang === 'en'
              ? 'Session expired — please reconnect.'
              : 'Oturum süresi doldu — lütfen yeniden bağlanın.'
          );
        } else {
          setCloudError(rawMsg);
        }
      } finally {
        setCloudBusyProvider(null);
      }
    },
    [
      cloudSessions,
      activeProjectId,
      past.length,
      buildCurrentWorkspaceSnapshot,
      tech,
      restoreLayoutProjectPayload,
      lang,
      showStatusBanner,
    ]
  );

  const handleConnectCloud = useCallback(
    async (provider: CloudProviderId) => {
      setCloudBusyProvider(provider);
      setCloudError(null);
      try {
        const session =
          provider === 'dropbox'
            ? await connectDropboxOAuth()
            : await connectGoogleDriveOAuth();
        setCloudSessions((prev) => ({ ...prev, [provider]: session }));
        await handleSyncCloud(provider, session);
      } catch (err) {
        const code = err instanceof Error ? err.message : String(err);
        if (code === 'AUTH_CANCELLED') {
          setCloudError(null);
        } else if (code === 'POPUP_BLOCKED') {
          setCloudError(
            lang === 'en'
              ? 'Sign-in popup was blocked by your browser. Please allow popups for this site and retry.'
              : 'Giriş penceresi tarayıcı tarafından engellendi. Bu site için açılır pencerelere izin verip tekrar deneyin.'
          );
        } else if (code === 'MISSING_CLIENT_ID') {
          setCloudError(
            lang === 'en'
              ? 'Configure an OAuth Client ID first.'
              : 'Önce bir OAuth Client ID yapılandırın.'
          );
        } else {
          setCloudError(code);
        }
        setCloudBusyProvider(null);
      }
    },
    [handleSyncCloud, lang]
  );

  const handleDisconnectCloud = useCallback(
    (provider: CloudProviderId) => {
      clearCloudSession(provider);
      setCloudSessions((prev) => ({ ...prev, [provider]: null }));
      setCloudError(null);
      const provLabel = provider === 'dropbox' ? 'Dropbox' : 'Google Drive';
      showStatusBanner(
        lang === 'en'
          ? `Disconnected ${provLabel} (local projects remain safely in IndexedDB).`
          : `${provLabel} bağlantısı kesildi (yerel projeleriniz IndexedDB’de güvenle kalır).`
      );
    },
    [lang, showStatusBanner]
  );

  const handleSaveWorkspaceNow = useCallback(async () => {
    setProjectSaveStatus('saving');
    let record = buildCurrentWorkspaceSnapshot();
    const okIdb = await saveWorkspaceProject(record);
    if (okIdb) {
      await setActiveWorkspaceProjectId(record.id);
      upsertWorkspaceProjectState(record);
      setLastProjectSavedAt(record.updatedAt);
    }

    const diskHandle = linkedDiskFileHandleRef.current;
    let diskSynced = false;
    if (diskHandle) {
      diskSynced = await saveProjectToDiskHandle(diskHandle, record.payload);
    }

    // If a cloud provider is connected, automatically push this project on Ctrl+S
    const activeCloudSession = cloudSessions.dropbox ?? cloudSessions.google_drive;
    let cloudSyncedLabel: string | null = null;
    if (activeCloudSession) {
      try {
        const adapter = getCloudAdapter(activeCloudSession.provider);
        const uploaded = await adapter.uploadProject(activeCloudSession, record);
        record = {
          ...record,
          cloudSync: {
            provider: activeCloudSession.provider,
            remoteId: uploaded.remoteId,
            remotePath: uploaded.remotePath,
            lastSyncedAt: Date.now(),
          },
        };
        await saveWorkspaceProject(record);
        upsertWorkspaceProjectState(record);
        cloudSyncedLabel =
          activeCloudSession.provider === 'dropbox' ? 'Dropbox' : 'Google Drive';
      } catch {
        // Non-fatal: local IndexedDB save already succeeded
      }
    }

    if (diskHandle && diskSynced) {
      setProjectSaveStatus('synced');
      showStatusBanner(
        lang === 'en'
          ? `Saved "${record.name}" → ${diskHandle.name}${cloudSyncedLabel ? ` + ${cloudSyncedLabel}` : ''}`
          : `"${record.name}" kaydedildi → ${diskHandle.name}${cloudSyncedLabel ? ` + ${cloudSyncedLabel}` : ''}`
      );
      return;
    }

    if (cloudSyncedLabel) {
      setProjectSaveStatus('synced');
      showStatusBanner(
        lang === 'en'
          ? `Saved "${record.name}" → ${cloudSyncedLabel}`
          : `"${record.name}" kaydedildi → ${cloudSyncedLabel}`
      );
      return;
    }

    if (diskHandle && !diskSynced) {
      setProjectSaveStatus(okIdb ? 'saved' : 'error');
      showStatusBanner(
        lang === 'en'
          ? `Saved locally in browser, but could not write "${diskHandle.name}" — re-link file in Projects.`
          : `Tarayıcıya kaydedildi ancak "${diskHandle.name}" dosyasına yazılamadı — Projeler’den tekrar bağlayın.`
      );
      return;
    }

    setProjectSaveStatus(okIdb ? 'saved' : 'error');
    showStatusBanner(
      lang === 'en'
        ? `Saved "${record.name}" to browser workspace`
        : `"${record.name}" tarayıcı çalışma alanına kaydedildi`
    );
  }, [
    buildCurrentWorkspaceSnapshot,
    upsertWorkspaceProjectState,
    cloudSessions,
    lang,
    showStatusBanner,
  ]);

  const handleSaveAsDiskFile = useCallback(async () => {
    const record = buildCurrentWorkspaceSnapshot();
    if (!isFileSystemAccessSupported()) {
      downloadTextFile(
        `${sanitizeFileSlug(record.name)}.vlsi.json`,
        JSON.stringify(record.payload, null, 2)
      );
      showStatusBanner(
        lang === 'en'
          ? `Downloaded ${sanitizeFileSlug(record.name)}.vlsi.json`
          : `${sanitizeFileSlug(record.name)}.vlsi.json indirildi`
      );
      return;
    }
    try {
      const res = await saveProjectAsNewDiskFile(record.name, record.payload);
      if (!res) return;
      linkedDiskFileHandleRef.current = res.handle;
      setLinkedDiskFileName(res.fileName);
      const updatedRecord: StoredWorkspaceProject = {
        ...record,
        linkedFileName: res.fileName,
      };
      await saveWorkspaceProject(updatedRecord);
      await setActiveWorkspaceProjectId(updatedRecord.id);
      upsertWorkspaceProjectState(updatedRecord);
      setLastProjectSavedAt(updatedRecord.updatedAt);
      setProjectSaveStatus('synced');
      showStatusBanner(
        lang === 'en'
          ? `Linked "${res.fileName}" — Ctrl+S now saves directly to this file!`
          : `"${res.fileName}" bağlandı — artık Ctrl+S doğrudan bu dosyanın üzerine yazar!`
      );
    } catch {
      showStatusBanner(
        lang === 'en'
          ? 'Could not link local disk file. Export .vlsi.json instead.'
          : 'Yerel disk dosyası bağlanamadı. Bunun yerine .vlsi.json indirebilirsiniz.'
      );
    }
  }, [buildCurrentWorkspaceSnapshot, upsertWorkspaceProjectState, lang, showStatusBanner]);

  const handleUnlinkDiskFile = useCallback(() => {
    linkedDiskFileHandleRef.current = null;
    setLinkedDiskFileName(null);
    setProjectSaveStatus('saved');
    showStatusBanner(
      lang === 'en'
        ? 'Unlinked local disk file (browser IndexedDB auto-save remains active).'
        : 'Yerel disk bağlantısı kaldırıldı (tarayıcı IndexedDB otomatik kayıt aktif kalır).'
    );
  }, [lang, showStatusBanner]);

  const handleCreateNewProject = useCallback(
    async (rawName: string) => {
      // Flush current workspace if already tracked or edited so nothing is ever lost
      if (
        workspaceProjects.some((p) => p.id === activeProjectId) ||
        past.length > 0 ||
        boxes.length > 0
      ) {
        const curRecord = buildCurrentWorkspaceSnapshot();
        await saveWorkspaceProject(curRecord);
        upsertWorkspaceProjectState(curRecord);
      }

      const cleanName = rawName.trim() || (lang === 'en' ? 'Untitled_Chip' : 'Yeni_Cip');
      const nextCell =
        cleanName.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase() || 'CUSTOM_CELL';
      const nextId = generateProjectId();
      const now = Date.now();
      const blankPayload: LayoutProject = {
        version: APP_VERSION,
        projectId: nextId,
        projectName: cleanName,
        updatedAt: now,
        cellName: nextCell,
        techId: tech.id,
        customTech: tech,
        boxes: [],
        labels: [],
        instances: [],
        cellLibrary: {},
        currentExampleId: 'empty_cell',
        refNetlistText: '* Empty cell — add devices in Schematic or Layout\n',
        spiceOptions,
        schematicDraft: {
          cellName: nextCell,
          comps: [],
          wires: [],
          lastSyncedLayoutSignature: '',
        },
      };

      const newRecord = buildStoredWorkspaceProject({
        id: nextId,
        name: cleanName,
        version: APP_VERSION,
        cellName: nextCell,
        tech,
        boxes: [],
        labels: [],
        instances: [],
        cellLibrary: {},
        mosfetCount: 0,
        currentExampleId: 'empty_cell',
        refNetlistText: blankPayload.refNetlistText,
        spiceOptions,
        schematicDraft: blankPayload.schematicDraft as PersistedSchematicDraft,
        createdAt: now,
        updatedAt: now,
      });

      await saveWorkspaceProject(newRecord);
      await setActiveWorkspaceProjectId(nextId);
      upsertWorkspaceProjectState(newRecord);

      restoreLayoutProjectPayload(blankPayload, {
        projectId: nextId,
        projectName: cleanName,
        createdAt: now,
        updatedAt: now,
        preserveUndo: false,
        silent: true,
      });
      setIsProjectsModalOpen(false);
      showStatusBanner(
        lang === 'en'
          ? `Created new project "${cleanName}" (Auto-Save enabled)`
          : `"${cleanName}" yeni projesi oluşturuldu (Otomatik Kayıt aktif)`
      );
    },
    [
      workspaceProjects,
      activeProjectId,
      past.length,
      boxes.length,
      buildCurrentWorkspaceSnapshot,
      upsertWorkspaceProjectState,
      lang,
      tech,
      spiceOptions,
      restoreLayoutProjectPayload,
      showStatusBanner,
    ]
  );

  const handleOpenWorkspaceProject = useCallback(
    async (targetId: string) => {
      if (targetId === activeProjectId) {
        setIsProjectsModalOpen(false);
        return;
      }
      const meta = workspaceProjects.find((p) => p.id === targetId);
      const label = meta?.name || meta?.cellName || 'Project';
      const showProgressEarly =
        (meta?.boxCount ?? 0) > 500 || (meta?.instanceCount ?? 0) > 12;
      setIsProjectsModalOpen(false);
      if (showProgressEarly) {
        setWorkspaceProgress({
          titleEn: `Loading "${label}"`,
          titleTr: `"${label}" Yükleniyor`,
          detailEn: 'Reading saved workspace from browser storage…',
          detailTr: 'Kayıtlı çalışma alanı tarayıcı belleğinden okunuyor…',
          pct: 12,
        });
        await nextPaintFrame();
      }
      try {
        // Save active project cleanly before switching (skip auto-saving giant >6k chips)
        const curMasterBoxes =
          boxes.length +
          Object.values(cellLibrary).reduce((s, c) => s + (c.boxes?.length ?? 0), 0);
        if (
          curMasterBoxes <= 6000 &&
          (workspaceProjects.some((p) => p.id === activeProjectId) || past.length > 0)
        ) {
          const curRecord = buildCurrentWorkspaceSnapshot();
          await saveWorkspaceProject(curRecord);
          upsertWorkspaceProjectState(curRecord);
        }
        const target = await getWorkspaceProject(targetId);
        if (!target) {
          setWorkspaceProgress(null);
          return;
        }
        await runStagedProjectRestore(
          target.payload,
          {
            projectId: target.id,
            projectName: target.name,
            createdAt: target.createdAt,
            updatedAt: target.updatedAt,
            preserveUndo: false,
          },
          target.name,
          showProgressEarly
        );
      } catch {
        setWorkspaceProgress(null);
      }
    },
    [
      activeProjectId,
      workspaceProjects,
      boxes.length,
      cellLibrary,
      past.length,
      buildCurrentWorkspaceSnapshot,
      upsertWorkspaceProjectState,
      runStagedProjectRestore,
      nextPaintFrame,
    ]
  );

  const handleRenameWorkspaceProject = useCallback(
    async (projectId: string, newName: string) => {
      const clean = newName.trim();
      if (!clean) return;
      if (projectId === activeProjectId) {
        setActiveProjectName(clean);
        const rec = buildCurrentWorkspaceSnapshot({ name: clean });
        await saveWorkspaceProject(rec);
        await setActiveWorkspaceProjectId(rec.id);
        upsertWorkspaceProjectState(rec);
        setLastProjectSavedAt(rec.updatedAt);
        setProjectSaveStatus('saved');
        return;
      }
      const renamed = await renameWorkspaceProject(projectId, clean);
      if (renamed) {
        upsertWorkspaceProjectState(renamed);
      }
    },
    [activeProjectId, buildCurrentWorkspaceSnapshot, upsertWorkspaceProjectState]
  );

  const handleDuplicateWorkspaceProject = useCallback(
    async (projectId: string) => {
      // Ensure active project is persisted before duplicating it
      if (projectId === activeProjectId) {
        const cur = buildCurrentWorkspaceSnapshot();
        await saveWorkspaceProject(cur);
        upsertWorkspaceProjectState(cur);
      }
      const copy = await duplicateWorkspaceProject(
        projectId,
        lang === 'en' ? 'Copy' : 'Kopya'
      );
      if (copy) {
        upsertWorkspaceProjectState(copy);
        showStatusBanner(
          lang === 'en'
            ? `Duplicated project → "${copy.name}"`
            : `Proje kopyalandı → "${copy.name}"`
        );
      }
    },
    [activeProjectId, buildCurrentWorkspaceSnapshot, upsertWorkspaceProjectState, lang, showStatusBanner]
  );

  const handleDeleteWorkspaceProject = useCallback(
    async (projectId: string) => {
      await deleteWorkspaceProject(projectId);
      const remaining = workspaceProjects.filter((p) => p.id !== projectId);
      setWorkspaceProjects(remaining);
      if (projectId === activeProjectId) {
        linkedDiskFileHandleRef.current = null;
        setLinkedDiskFileName(null);
        if (remaining.length > 0) {
          const next = remaining[0];
          restoreLayoutProjectPayload(next.payload, {
            projectId: next.id,
            projectName: next.name,
            createdAt: next.createdAt,
            updatedAt: next.updatedAt,
            preserveUndo: false,
            silent: true,
          });
        } else {
          const freshId = generateProjectId();
          setActiveProjectId(freshId);
          setLastProjectSavedAt(null);
          setProjectSaveStatus('idle');
          await setActiveWorkspaceProjectId(null);
        }
      }
      showStatusBanner(
        lang === 'en'
          ? 'Deleted project from local browser workspace.'
          : 'Proje yerel tarayıcı çalışma alanından silindi.'
      );
    },
    [workspaceProjects, activeProjectId, restoreLayoutProjectPayload, lang, showStatusBanner]
  );

  const handleExportProjectJson = useCallback(
    (projectId?: string) => {
      if (projectId && projectId !== activeProjectId) {
        const found = workspaceProjects.find((p) => p.id === projectId);
        if (found) {
          downloadTextFile(
            `${sanitizeFileSlug(found.name)}.vlsi.json`,
            JSON.stringify(found.payload, null, 2)
          );
          return;
        }
      }
      const record = buildCurrentWorkspaceSnapshot();
      downloadTextFile(
        `${sanitizeFileSlug(record.name)}.vlsi.json`,
        JSON.stringify(record.payload, null, 2)
      );
      showStatusBanner(
        lang === 'en'
          ? `Exported ${sanitizeFileSlug(record.name)}.vlsi.json (layout + schematic + SPICE)`
          : `${sanitizeFileSlug(record.name)}.vlsi.json indirildi (layout + şema + SPICE)`
      );
    },
    [activeProjectId, workspaceProjects, buildCurrentWorkspaceSnapshot, lang, showStatusBanner]
  );

  const handleExportWorkspaceBundle = useCallback(async () => {
    // Ensure current project is included in bundle if edited
    if (workspaceProjects.some((p) => p.id === activeProjectId) || past.length > 0) {
      const cur = buildCurrentWorkspaceSnapshot();
      await saveWorkspaceProject(cur);
      upsertWorkspaceProjectState(cur);
    }
    const json = await exportAllProjectsBundleJson(APP_VERSION);
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`vlsi-studio-workspace-${dateStamp}.vlsi-workspace.json`, json);
    showStatusBanner(
      lang === 'en'
        ? 'Downloaded full workspace backup (.vlsi-workspace.json)'
        : 'Tüm projelerin yedeği indirildi (.vlsi-workspace.json)'
    );
  }, [
    workspaceProjects,
    activeProjectId,
    past.length,
    buildCurrentWorkspaceSnapshot,
    upsertWorkspaceProjectState,
    lang,
    showStatusBanner,
  ]);

  // Keep global Ctrl+S / Ctrl+Shift+S / Ctrl+Shift+P shortcut refs synced
  workspaceShortcutRef.current = {
    saveNow: () => {
      void handleSaveWorkspaceNow();
    },
    saveAsDisk: () => {
      void handleSaveAsDiskFile();
    },
    openProjects: () => {
      setIsProjectsModalOpen(true);
    },
  };

  const handleExportLayoutSvg = () => {
    if (isDaVinciMode) {
      const svg = buildDaVinciCodexPosterSvg(
        flattened.boxes,
        flattened.labels,
        extraction.mosfets,
        tech,
        cellName,
        { labName: daVinciLabName, subtitle: daVinciSubtitle }
      );
      downloadSvgFile(svg, `${cellName.toLowerCase()}_codex_poster.svg`);
      showStatusBanner(
        lang === 'en'
          ? `Exported ${cellName.toLowerCase()}_codex_poster.svg (Da Vinci Codex vector poster)`
          : `${cellName.toLowerCase()}_codex_poster.svg indirildi (Da Vinci Codex vektör poster)`
      );
      return;
    }
    const bg = activeCanvasColors?.bg ?? '#090d16';
    const svg = buildStandaloneLayoutExportSvg(
      flattened.boxes,
      flattened.labels,
      tech,
      cellName,
      bg
    );
    downloadSvgFile(svg, `${cellName.toLowerCase()}_layout.svg`);
    showStatusBanner(
      lang === 'en'
        ? `Exported ${cellName.toLowerCase()}_layout.svg (vector layout)`
        : `${cellName.toLowerCase()}_layout.svg indirildi (vektör layout)`
    );
  };

  const handleExportLayoutPng = () => {
    if (isDaVinciMode) {
      const svg = buildDaVinciCodexPosterSvg(
        flattened.boxes,
        flattened.labels,
        extraction.mosfets,
        tech,
        cellName,
        { labName: daVinciLabName, subtitle: daVinciSubtitle }
      );
      void downloadSvgAsPng(svg, `${cellName.toLowerCase()}_codex_poster.png`, {
        scale: 3,
        background: '#f2e5cb',
      });
      showStatusBanner(
        lang === 'en'
          ? `Exported ${cellName.toLowerCase()}_codex_poster.png (3× HiDPI Da Vinci Codex poster)`
          : `${cellName.toLowerCase()}_codex_poster.png indirildi (3× HiDPI Da Vinci Codex posteri)`
      );
      return;
    }
    const bg = activeCanvasColors?.bg ?? '#090d16';
    const svg = buildStandaloneLayoutExportSvg(
      flattened.boxes,
      flattened.labels,
      tech,
      cellName,
      bg
    );
    void downloadSvgAsPng(svg, `${cellName.toLowerCase()}_layout.png`, {
      scale: 2.5,
      background: bg,
    });
    showStatusBanner(
      lang === 'en'
        ? `Exported ${cellName.toLowerCase()}_layout.png (HiDPI layout image)`
        : `${cellName.toLowerCase()}_layout.png indirildi (yüksek çözünürlüklü PNG)`
    );
  };

  const executeConfirmGdsImport = (imported: GdsImportResult) => {
    setPendingGdsImport(null);
    const hasHier = Boolean(imported.instances && imported.instances.length > 0);
    if (imported.boxes.length === 0 && !hasHier) return;
    let effectiveTech = tech;
    if (imported.extraTechLayers && Object.keys(imported.extraTechLayers).length > 0) {
      const extra = imported.extraTechLayers;
      effectiveTech = {
        ...tech,
        layers: {
          ...tech.layers,
          ...extra,
        },
      };
      setTech(effectiveTech);
      setVisibleLayers((prev) => {
        const next = { ...prev };
        for (const lid of Object.keys(extra)) next[lid] = true;
        return next;
      });
      setTertiaryLayersOpen(true);
    }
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
    // Avoid doubling extraction cost on large multi-thousand-polygon tape-out imports;
    // the main memoized extraction pipeline already runs once after history commit.
    if (flatImp.boxes.length <= 12000) {
      const extImp = extractLayout(flatImp.boxes, flatImp.labels, effectiveTech, lang);
      if (extImp.mosfets.length > 0 || (extImp.passives?.length ?? 0) > 0) {
        const syncedImp = syncPersistedSchematicDraft(
          null,
          imported.cellName,
          extImp.mosfets,
          extImp.passives ?? [],
          hasHier
            ? {
                topBoxes: imported.boxes,
                topLabels: imported.labels,
                instances: imported.instances ?? [],
                cellLibrary: imported.cellLibrary ?? {},
                extraction: extImp,
                tech: effectiveTech,
              }
            : undefined
        );
        setRefNetlistText(
          syncedImp.hierarchicalSpice ||
            buildReferenceNetlistFromExtraction(extImp, imported.cellName)
        );
      }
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
    const runMounted = () => {
      const totalShapes = imported.importedPolygons;
      if (totalShapes > 500 || (imported.instances?.length ?? 0) > 12) {
        setPendingGdsImport(null);
        setWorkspaceProgress({
          titleEn: `Mounting "${imported.cellName}"`,
          titleTr: `"${imported.cellName}" Çizime Yükleniyor`,
          detailEn: `Applying ${totalShapes.toLocaleString()} polygons, visual layers & fitting die…`,
          detailTr: `${totalShapes.toLocaleString()} poligon, katmanlar ve görünüm hazırlanıyor…`,
          pct: 68,
        });
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            try {
              executeConfirmGdsImport(imported);
              setWorkspaceProgress({
                titleEn: `Mounting "${imported.cellName}"`,
                titleTr: `"${imported.cellName}" Çizime Yükleniyor`,
                detailEn: 'Rendering canvas & fitting die…',
                detailTr: 'Tuval çiziliyor ve ekrana sığdırılıyor…',
                pct: 96,
              });
              window.requestAnimationFrame(() => setWorkspaceProgress(null));
            } catch {
              setWorkspaceProgress(null);
            }
          });
        });
      } else {
        executeConfirmGdsImport(imported);
      }
    };

    if (boxes.length === 0 && instances.length === 0) {
      runMounted();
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

  const processImportedTextFile = useCallback(
    async (
      fileName: string,
      text: string,
      diskHandle?: LocalDiskFileHandle | null
    ) => {
      const lowerName = fileName.toLowerCase();
      if (lowerName.endsWith('.mag') || text.trim().startsWith('magic')) {
        const imported = importMagicMagFile(text, tech);
        const baseName = fileName.replace(/\.mag$/i, '').toUpperCase() || 'MAGIC_CELL';
        const commitMag = () => {
          setCellName(baseName);
          setActiveProjectName(baseName);
          setCurrentExampleId('custom');
          linkedDiskFileHandleRef.current = null;
          setLinkedDiskFileName(null);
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
            subtitle: `${fileName} (${imported.boxes.length} shapes)`,
            bodyEn: `Loading "${fileName}" will replace your current Layout "${cellName}" (${boxes.length} shapes). (You can still undo with Ctrl+Z.)`,
            bodyTr: `"${fileName}" dosyasını yüklemek mevcut "${cellName}" projenizin (${boxes.length} şekil) üzerine yazacak. (Ctrl+Z ile geri alabilirsiniz.)`,
            confirmEn: 'Yes, Replace & Load',
            confirmTr: 'Evet, Değiştir ve Yükle',
            onConfirm: commitMag,
          });
        }
        return;
      }

      const parsed = parseProjectJsonText(text);
      if (!parsed) {
        alert(
          lang === 'en'
            ? 'Could not parse file. Please select a valid .gds, .mag, .vlsi.json, or .vlsi-workspace.json file.'
            : 'Dosya okunamadı. Lütfen geçerli bir .gds, .mag, .vlsi.json veya .vlsi-workspace.json dosyası seçin.'
        );
        return;
      }

      if (parsed.kind === 'bundle') {
        const res = await importProjectsBundleJson(text);
        const refreshed = await listWorkspaceProjects();
        setWorkspaceProjects(refreshed);
        if (res.importedCount > 0) {
          setIsProjectsModalOpen(true);
          showStatusBanner(
            lang === 'en'
              ? `Imported ${res.importedCount} project(s) into My Projects`
              : `${res.importedCount} proje Projelerim’e aktarıldı`
          );
        }
        return;
      }

      const proj = parsed.project;
      const fallbackName =
        proj.projectName ||
        proj.cellName ||
        fileName.replace(/\.vlsi\.json$/i, '').replace(/\.json$/i, '') ||
        'IMPORTED_CELL';

      const commitProj = () => {
        setIsProjectsModalOpen(false);
        void runStagedProjectRestore(
          proj,
          {
            projectId: proj.projectId || generateProjectId(),
            projectName: fallbackName,
            preserveUndo: true,
            diskHandle: diskHandle ?? null,
            diskFileName: diskHandle ? fileName : null,
            autoSaveAfterRestore: true,
          },
          fallbackName
        );
      };

      if (boxes.length === 0 && instances.length === 0) {
        commitProj();
      } else if (diskHandle) {
        // Explicit "Open Local File" from Projects: flush active project to IndexedDB first, then open seamlessly
        if (workspaceProjects.some((p) => p.id === activeProjectId) || past.length > 0) {
          const cur = buildCurrentWorkspaceSnapshot();
          await saveWorkspaceProject(cur);
          upsertWorkspaceProjectState(cur);
        }
        commitProj();
      } else {
        setPendingProjectReplace({
          titleEn: 'Open Imported Project File?',
          titleTr: 'İçe Aktarılan Proje Dosyası Açılsın mı?',
          subtitle: `${fileName} (${proj.boxes.length} shapes)`,
          bodyEn: `Loading "${fileName}" will switch the active canvas from "${cellName}" (${boxes.length} shapes). Your saved projects remain safe in My Projects.`,
          bodyTr: `"${fileName}" dosyasını açmak aktif tuvali "${cellName}" (${boxes.length} şekil) projesinden değiştirecek. Kayıtlı projeleriniz Projelerim altında güvenle kalır.`,
          confirmEn: 'Yes, Open Project',
          confirmTr: 'Evet, Projeyi Aç',
          onConfirm: commitProj,
        });
      }
    },
    [
      tech,
      lang,
      boxes.length,
      instances.length,
      cellName,
      pushHistory,
      showStatusBanner,
      restoreLayoutProjectPayload,
      workspaceProjects,
      activeProjectId,
      past.length,
      buildCurrentWorkspaceSnapshot,
      upsertWorkspaceProjectState,
    ]
  );

  const processImportedFile = useCallback(
    (file: File) => {
      const lowerName = file.name.toLowerCase();
      if (
        lowerName.endsWith('.gds') ||
        lowerName.endsWith('.gds2') ||
        lowerName.endsWith('.gdsii') ||
        lowerName.endsWith('.gds.gz') ||
        lowerName.endsWith('.gds2.gz') ||
        lowerName.endsWith('.gdsii.gz') ||
        lowerName.endsWith('.gz') ||
        lowerName.endsWith('.gds.zip') ||
        lowerName.endsWith('.gds2.zip') ||
        lowerName.endsWith('.gdsii.zip') ||
        lowerName.endsWith('.zip')
      ) {
        // Open the streaming Web Worker import modal immediately (< 16 ms) with live % progress
        setPendingGdsImport({
          sessionId: `gds-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          file,
          fileName: file.name,
        });
        return;
      }

      const isLargeTextFile = file.size > 150_000;
      const sizeMbLabel =
        file.size >= 1024 * 1024
          ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(file.size / 1024))} KB`;
      if (isLargeTextFile) {
        setWorkspaceProgress({
          titleEn: `Opening "${file.name}"`,
          titleTr: `"${file.name}" Açılıyor`,
          detailEn: `Reading file (${sizeMbLabel})…`,
          detailTr: `Dosya okunuyor (${sizeMbLabel})…`,
          pct: 8,
        });
      }

      const reader = new FileReader();
      reader.onprogress = (ev) => {
        if (!isLargeTextFile || !ev.lengthComputable || ev.total <= 0) return;
        const pct = Math.min(72, 8 + Math.round((ev.loaded / ev.total) * 64));
        setWorkspaceProgress({
          titleEn: `Opening "${file.name}"`,
          titleTr: `"${file.name}" Açılıyor`,
          detailEn: `Reading ${(ev.loaded / (1024 * 1024)).toFixed(1)} / ${(ev.total / (1024 * 1024)).toFixed(1)} MB…`,
          detailTr: `Okunuyor: ${(ev.loaded / (1024 * 1024)).toFixed(1)} / ${(ev.total / (1024 * 1024)).toFixed(1)} MB…`,
          pct,
        });
      };
      reader.onerror = () => {
        if (isLargeTextFile) setWorkspaceProgress(null);
      };
      reader.onload = () => {
        const text = String(reader.result || '');
        if (isLargeTextFile) {
          setWorkspaceProgress({
            titleEn: `Opening "${file.name}"`,
            titleTr: `"${file.name}" Açılıyor`,
            detailEn: 'Parsing layout geometry & structures…',
            detailTr: 'Çizim geometrisi ve yapılar ayrıştırılıyor…',
            pct: 84,
          });
          window.requestAnimationFrame(() => {
            void processImportedTextFile(file.name, text, null).finally(() => {
              setWorkspaceProgress(null);
            });
          });
        } else {
          void processImportedTextFile(file.name, text, null);
        }
      };
      reader.readAsText(file);
    },
    [lang, processImportedTextFile]
  );

  const handleOpenLocalDiskFile = useCallback(async () => {
    if (!isFileSystemAccessSupported()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const res = await openLocalDiskProjectFile();
      if (!res) return;
      if (res.text.length > 150_000) {
        setWorkspaceProgress({
          titleEn: `Opening "${res.fileName}"`,
          titleTr: `"${res.fileName}" Açılıyor`,
          detailEn: 'Parsing saved project file…',
          detailTr: 'Proje dosyası ayrıştırılıyor…',
          pct: 55,
        });
        await nextPaintFrame();
      }
      await processImportedTextFile(res.fileName, res.text, res.handle);
      setWorkspaceProgress(null);
    } catch {
      setWorkspaceProgress(null);
      showStatusBanner(
        lang === 'en'
          ? 'Could not open local disk file. Try Import instead.'
          : 'Yerel disk dosyası açılamadı. Bunun yerine İçe Aktar’ı deneyin.'
      );
    }
  }, [lang, processImportedTextFile, showStatusBanner, nextPaintFrame]);

  const handleImportProjectOrMag = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processImportedFile(file);
    e.target.value = '';
  };

  const copySpiceToClipboard = () => {
    navigator.clipboard.writeText(spiceNetlist);
    setCopiedSpice(true);
    setTimeout(() => setCopiedSpice(false), 2000);
  };

  const showRightSidebar = isMobileViewport
    ? isMobileInspectorOpen
    : !isZenMode && isRightPanelOpen;

  // One-time eye-level "Modes menu is right here!" spotlight callout on BOTH Desktop & Mobile
  // right after entering v1.7.0 (waits for splash/welcome/modals so it never clashes!)
  useEffect(() => {
    if (isWelcomeOpen || isAnyModalOpen || isModesMenuOpen) {
      return;
    }
    if (!isMobileViewport && isZenMode) {
      return;
    }
    try {
      if (localStorage.getItem(MODES_TIP_SEEN_KEY)) return;
    } catch {
      return;
    }
    const timer = window.setTimeout(() => setShowModesTip(true), 550);
    return () => window.clearTimeout(timer);
  }, [isMobileViewport, isZenMode, isWelcomeOpen, isAnyModalOpen, isModesMenuOpen]);

  return (
    <div
      className="vlsi-app-shell flex flex-col bg-slate-950 text-slate-100 overflow-hidden font-sans relative"
      onDragEnter={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDragOverFile(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDragOverFile(false);
        }
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDragOverFile(false);
        const droppedFile = e.dataTransfer.files[0];
        if (droppedFile) {
          processImportedFile(droppedFile);
        }
      }}
    >
      {/* Global Drag-and-Drop Overlay (.vlsi.json, .vlsi-workspace.json, .gds, .mag) */}
      {isDragOverFile && (
        <div
          data-testid="global-file-drop-overlay"
          className="fixed inset-0 z-[90] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-6 pointer-events-none"
        >
          <div className="px-8 py-6 rounded-2xl bg-slate-900 border-2 border-dashed border-sky-400/80 text-center space-y-2 shadow-2xl max-w-md">
            <Upload className="w-8 h-8 text-sky-400 mx-auto" />
            <div className="text-sm font-bold text-white">
              {lang === 'en'
                ? 'Drop Project or Mask File to Open'
                : 'Açmak İçin Proje veya Maske Dosyasını Bırakın'}
            </div>
            <div className="text-xs font-mono text-slate-300">
              .vlsi.json · .vlsi-workspace.json · .gds · .gds.gz · .gds.zip · .mag
            </div>
          </div>
        </div>
      )}
      {/* Global Hidden File Input (shared by Clean UI File menu & Studio UI Open button) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".gds,.gds2,.gdsii,.gds.gz,.gz,.gds.zip,.zip,.mag,.json"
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
        className="min-h-12 px-1.5 2xl:px-2 py-1.5 vlsi-chrome-header border-b border-slate-800/90 flex items-center justify-between gap-1 shrink-0 relative z-30 max-w-full overflow-visible"
      >
        {/* Left: Brand & Example Selector */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="w-6.5 h-6.5 rounded-lg bg-sky-700 border border-sky-500/40 flex items-center justify-center shadow-sm shrink-0">
              <Cpu className="w-3.5 h-3.5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1">
                <span className="font-bold text-[12.5px] tracking-tight text-white whitespace-nowrap">
                  VLSI Studio
                </span>
                <button
                  type="button"
                  onClick={openWhatsNew}
                  className="relative hidden 2xl:inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 text-sky-300 border border-slate-700 font-semibold font-mono transition cursor-pointer"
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
            </div>
          </div>

          <div className="h-5 w-px bg-slate-800 shrink-0" />

          {/* Example Switcher */}
          <div className="flex items-center gap-1 shrink-0">
            <select
              value={currentExampleId}
              onChange={(e) => handleLoadExample(e.target.value)}
              className="bg-slate-800 border border-slate-700 hover:border-slate-600 rounded-lg px-1.5 py-1 text-[11px] text-slate-100 font-medium focus:outline-none focus:border-sky-500 max-w-[68px] xl:max-w-[68px] 2xl:max-w-[164px] truncate"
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
            <button
              type="button"
              data-testid="toolbar-new-blank-btn"
              onClick={handleNewBlankCircuit}
              title={
                lang === 'en'
                  ? 'New Blank Circuit — start from an empty canvas'
                  : 'Yeni Boş Devre — boş tuvalden yeni proje başlat'
              }
              aria-label={lang === 'en' ? 'New Blank Circuit' : 'Yeni Boş Devre'}
              className="flex items-center gap-1 bg-slate-800/80 hover:bg-slate-700/90 border border-slate-700/85 hover:border-slate-600 rounded-md px-1.5 py-1 text-[11px] font-semibold text-slate-200 hover:text-white transition shrink-0 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="hidden 2xl:inline">
                {lang === 'en' ? 'New' : 'Yeni'}
              </span>
            </button>
          </div>
        </div>

        {/* Center: Drawing Tools + History + Primary Views */}
        <div className="flex items-center gap-0.5 vlsi-tool-group p-1 rounded-lg shrink-0">
          {(
            [
              {
                id: 'draw',
                label: lang === 'en' ? 'Draw' : 'Çiz',
                icon: PenTool,
                tip:
                  lang === 'en'
                    ? 'Draw rectangle on active layer (Shortcut: D or B)'
                    : 'Seçili katmanda dikdörtgen kutu çiz (Kısayol: D veya B)',
              },
              {
                id: 'wire',
                label: lang === 'en' ? 'Wire' : 'Yol',
                icon: Route,
                tip:
                  lang === 'en'
                    ? 'Interactive Manhattan wire routing with Auto-Via layer switching (Shortcut: W • PgUp/PgDn: Auto-Via)'
                    : 'Otomatik Via eklemeli etkileşimli Manhattan yol çizici (Kısayol: W • PgUp/PgDn: Oto-Via)',
              },
              {
                id: 'select',
                label: lang === 'en' ? 'Select' : 'Seç',
                icon: MousePointer,
                tip:
                  lang === 'en'
                    ? 'Select, move, or delete boxes (Shortcut: V)'
                    : 'Kutuları seç, taşı veya Delete ile sil (Kısayol: V)',
              },
              {
                id: 'erase',
                label: lang === 'en' ? 'Erase' : 'Silgi',
                icon: Eraser,
                tip:
                  lang === 'en'
                    ? 'Erase boxes at click or marquee area (Shortcut: E)'
                    : 'Tıklanan veya seçilen bölgedeki kutuları sil (Kısayol: E)',
              },
              {
                id: 'probe',
                label: lang === 'en' ? 'Probe' : 'İzle',
                icon: Zap,
                tip:
                  lang === 'en'
                    ? 'Highlight entire electrically connected net across all layers (Shortcut: S)'
                    : 'Tıklanan iletkenin bağlı olduğu tüm elektriksel düğümü aydınlat (Kısayol: S)',
              },
              {
                id: 'label',
                label: lang === 'en' ? 'Label' : 'Etiket',
                icon: Tag,
                tip:
                  lang === 'en'
                    ? 'Place SPICE port/node label such as VDD, GND, IN, OUT (Shortcut: L)'
                    : 'Düğüme VDD, GND, IN, OUT gibi SPICE port etiketi ekle (Kısayol: L)',
              },
              {
                id: 'ruler',
                label: lang === 'en' ? 'Ruler' : 'Cetvel',
                icon: Ruler,
                tip:
                  lang === 'en'
                    ? 'Place persistent engineering rulers in λ and µm (Shortcut: K, Clear: Shift+K)'
                    : 'Kalıcı ölçüm cetvelleri yerleştirin (Kısayol: K, Temizle: Shift+K)',
              },
              {
                id: 'cut',
                label: lang === 'en' ? 'Cut' : 'Kesit',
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
                className={`flex items-center gap-1 px-1 2xl:px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition ${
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
            className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800/80 hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none text-slate-100 border border-slate-700/80 hover:border-slate-600 whitespace-nowrap transition cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            {past.length > 0 && (
              <span className="text-[10px] font-mono px-1 rounded bg-slate-900 text-slate-300 tabular-nums">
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
            className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold bg-slate-800/80 hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none text-slate-100 border border-slate-700/80 hover:border-slate-600 whitespace-nowrap transition cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            {future.length > 0 && (
              <span className="text-[10px] font-mono px-1 rounded bg-slate-900 text-slate-300 tabular-nums">
                {future.length}
              </span>
            )}
          </button>

          <div className="h-4 w-px bg-slate-800 mx-0.5" />

          {/* Prominent Top-Level Full-Screen Schematic Composer (Always Visible!) */}
          <button
            onClick={() => setIsSchematicEditorOpen(true)}
            onPointerEnter={() => prefetchChunk(loadSchematicEditorModal)}
            title={
              lang === 'en'
                ? 'Open Full-Screen Schematic Composer (Draw MOSFET/R/C/Source Schematics, ERC & Push to Layout)'
                : 'Tam Ekran Şema Editörünü Aç (MOSFET/R/C/Kaynak Şema Çizimi, ERC ve Layout’a Aktarım)'
            }
            className={`flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition cursor-pointer ${
              isSchematicEditorOpen
                ? 'bg-sky-600 border-sky-400 text-white shadow-sm'
                : 'bg-slate-800/80 hover:bg-slate-700/90 text-slate-100 hover:text-white border-slate-700/85 hover:border-slate-600'
            }`}
          >
            <Waypoints className={`w-3.5 h-3.5 shrink-0 ${isSchematicEditorOpen ? 'text-white' : 'text-slate-400'}`} />
            <span>{lang === 'en' ? 'Schematic' : 'Şema'}</span>
          </button>

          {/* 1-Click Active PDK Device Quick-Insert Menu (MOSFET, High-R Poly, MIM/MOM Cap, Taps — Shortcut: A) */}
          <button
            type="button"
            data-testid="toolbar-pdk-insert-btn"
            aria-haspopup="menu"
            aria-expanded={isPdkMenuOpen}
            onClick={() => {
              setIsFileMenuOpen(false);
              setIsBuildMenuOpen(false);
              setIs3DMenuOpen(false);
              setIsFabMenuOpen(false);
              setIsModesMenuOpen(false);
              setIsPdkMenuOpen((v) => !v);
            }}
            title={
              lang === 'en'
                ? `Quick-Insert Active PDK Devices (${tech.name}): NMOS, PMOS, High-R Poly Resistor, MIM/MOM Cap & Taps (Shortcut: A)`
                : `Aktif PDK Elemanlarını Hızlı Ekle (${tech.name}): NMOS, PMOS, High-R Poly Direnç, MIM/MOM Kapasitör ve Tap (Kısayol: A)`
            }
            className={`flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition cursor-pointer ${
              isPdkMenuOpen || placingCell
                ? 'bg-sky-600 border-sky-400 text-white shadow-sm'
                : 'bg-slate-800/80 hover:bg-slate-700/90 text-slate-100 hover:text-white border-slate-700/85 hover:border-slate-600'
            }`}
          >
            <Plus className={`w-3.5 h-3.5 shrink-0 ${isPdkMenuOpen || placingCell ? 'text-white' : 'text-slate-400'}`} />
            <span>PDK</span>
            <ChevronDown
              className={`w-3 h-3 opacity-75 transition-transform ${
                isPdkMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {/* Unified Industrial Generators & Synthesis Menu */}
          <div ref={buildMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isBuildMenuOpen}
              onClick={() => {
                setIsPdkMenuOpen(false);
                setIsBuildMenuOpen((v) => !v);
              }}
              className={`flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition cursor-pointer ${
                isBuildMenuOpen
                  ? 'bg-sky-600 border-sky-400 text-white shadow-sm'
                  : 'bg-slate-800/80 hover:bg-slate-700/90 border-slate-700/85 hover:border-slate-600 text-slate-100'
              }`}
              title={
                lang === 'en'
                  ? 'Layout Generators & Synthesis: PCells, RTL→GDSII, SPICE→Layout & Subcell Library'
                  : 'Layout Üreticiler & Sentez: PCells, RTL→GDSII, SPICE→Layout ve Alt Hücreler'
              }
            >
              <Sparkles className={`w-3.5 h-3.5 shrink-0 ${isBuildMenuOpen ? 'text-white' : 'text-slate-400'}`} />
              <span>{lang === 'en' ? 'Generate' : 'Üret'}</span>
              <ChevronDown className="w-3 h-3 opacity-80" />
            </button>

            {isBuildMenuOpen && (
              <div className="absolute left-0 top-9 w-64 bg-slate-900 border border-slate-700/90 rounded-lg shadow-2xl py-1 text-xs z-50 origin-top-left vlsi-popover-in">
                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      setIsPCellModalOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium">
                      {lang === 'en' ? 'Parametric Cells (PCells)' : 'Parametrik Hücreler (PCells)'}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      setIsRtlSynthModalOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Boxes className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium">RTL / Boolean → GDSII</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">SREF</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      openSpiceToLayout();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium">
                      {lang === 'en' ? 'SPICE → Layout Auto-Builder' : 'SPICE → Layout Üretici'}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    onClick={() => {
                      setIsBuildMenuOpen(false);
                      setIsSubcircuitModalOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium">
                      {lang === 'en' ? 'Subcells & Standard Cells' : 'Alt Devre & Hücre Kütüphanesi'}
                    </span>
                  </button>
                </div>
              )}
          </div>

          {/* ---- 3D WORLDS DROPDOWN (3D Silicon Stack + Silicon Explorer 3D Jetpack) ---- */}
          <div ref={menu3DRef} className="relative">
            <button
              type="button"
              data-testid="toolbar-3d-menu-btn"
              aria-haspopup="menu"
              aria-expanded={is3DMenuOpen}
              onPointerEnter={() => {
                prefetchChunk(loadLayout3DModal);
                prefetchChunk(loadSiliconWalkFpvOverlay);
              }}
              onClick={() => {
                setIsFileMenuOpen(false);
                setIsBuildMenuOpen(false);
                setIsFabMenuOpen(false);
                setIsModesMenuOpen(false);
                setIs3DMenuOpen((v) => !v);
              }}
              title={
                lang === 'en'
                  ? '3D Silicon Stack & Interactive Silicon Explorer 3D'
                  : '3B Silikon Yığını ve Etkileşimli Silikon Keşfi 3B'
              }
              className={`flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition cursor-pointer ${
                is3DMenuOpen || is3DModalOpen || isSiliconWalkOpen
                  ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                  : 'bg-slate-800/80 hover:bg-slate-700/90 text-slate-100 hover:text-white border-slate-700/85 hover:border-slate-600'
              }`}
            >
              <Box className={`w-3.5 h-3.5 shrink-0 ${is3DMenuOpen || is3DModalOpen || isSiliconWalkOpen ? 'text-white' : 'text-slate-400'}`} />
              <span>{lang === 'en' ? '3D' : '3B'}</span>
              <ChevronDown
                className={`w-3 h-3 opacity-80 transition-transform ${
                  is3DMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {is3DMenuOpen && (
              <div
                data-testid="toolbar-3d-menu-popover"
                className="absolute left-0 top-9 w-72 bg-slate-900 border border-slate-700/90 rounded-lg shadow-2xl p-1.5 text-xs text-slate-100 space-y-1 z-50 origin-top-left vlsi-popover-in"
              >
                <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {lang === 'en' ? '3D Silicon Views' : '3B Silikon Görünümleri'}
                </div>

                <button
                  type="button"
                  data-testid="menu-3d-stack-btn"
                  onClick={() => {
                    setIs3DMenuOpen(false);
                    setIs3DModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-2.5 p-2 rounded-md border border-transparent hover:border-slate-700 hover:bg-slate-800/80 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Layers className="w-4 h-4 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[11.5px] text-slate-100 leading-tight">
                        {lang === 'en' ? '3D Silicon Stack' : '3B Silikon Yığını'}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {lang === 'en'
                          ? 'Inspect all PDK layers & 3D cross-section'
                          : 'Tüm PDK katmanları & etkileşimli 3B kesit'}
                      </div>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="menu-3d-explorer-btn"
                  onClick={() => {
                    setIs3DMenuOpen(false);
                    handleOpenSiliconWalk();
                  }}
                  className="w-full flex items-center justify-between gap-2.5 p-2 rounded-md border border-transparent hover:border-slate-700 hover:bg-slate-800/80 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Box className="w-4 h-4 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-[11.5px] text-slate-100 leading-tight">
                        <span>{lang === 'en' ? 'Silicon Explorer 3D' : 'Silikon Keşfi 3B'}</span>
                        <span className="px-1 rounded bg-slate-800 text-[9px] font-mono text-slate-300">
                          ⇧F
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {lang === 'en'
                          ? '3D walkthrough · ISO, Via Lift & Grapple'
                          : '3B gezinti · ISO, Via Asansörü & Kanca'}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-sky-600 text-white font-semibold text-[10px] shrink-0">
                    {lang === 'en' ? 'Dive' : 'Dal'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* ---- UNIFIED LAB DROPDOWN (Cleanroom Fab, Litho, Microscope, Package & VLSI 101 Textbook) ---- */}
          <div ref={fabMenuRef} className="relative">
            {(() => {
              const isLabBtnActive =
                isFabMenuOpen ||
                isFabProcessOpen ||
                isLithoSimOpen ||
                isMicroscopeOpen ||
                isFullChipModalOpen ||
                isTextbookOpen;
              return (
                <button
                  type="button"
                  data-testid="toolbar-fab-menu-btn"
                  aria-haspopup="menu"
                  aria-expanded={isFabMenuOpen}
                  onPointerEnter={() => {
                    prefetchChunk(loadFabProcessModal);
                    prefetchChunk(loadLithoSimModal);
                    prefetchChunk(loadMicroscopePhotoModal);
                    prefetchChunk(loadFullChipModal);
                    prefetchChunk(loadVlsiTextbookModal);
                  }}
                  onClick={() => {
                    setIsFileMenuOpen(false);
                    setIsBuildMenuOpen(false);
                    setIs3DMenuOpen(false);
                    setIsModesMenuOpen(false);
                    setIsFabMenuOpen((v) => !v);
                  }}
                  title={
                    lang === 'en'
                      ? 'Cleanroom Fab, Lithography, Microscope, Package & VLSI 101 Textbook'
                      : 'Temiz Oda Fabrika, Litografi, Mikroskop, Paket ve VLSI 101 Ders Kitabı'
                  }
                  className={`flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition cursor-pointer ${
                    isLabBtnActive
                      ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                      : 'bg-slate-800/80 hover:bg-slate-700/90 text-slate-100 hover:text-white border-slate-700/85 hover:border-slate-600'
                  }`}
                >
                  <Factory className={`w-3.5 h-3.5 shrink-0 ${isLabBtnActive ? 'text-white' : 'text-slate-400'}`} />
                  <span>{lang === 'en' ? 'Lab' : 'Lab'}</span>
                  <ChevronDown
                    className={`w-3 h-3 opacity-80 transition-transform ${
                      isFabMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              );
            })()}

            {isFabMenuOpen && (
              <div
                data-testid="toolbar-fab-menu-popover"
                className="absolute left-0 top-9 w-76 bg-slate-900 border border-slate-700/90 rounded-lg shadow-2xl p-1.5 text-xs text-slate-100 space-y-1 z-50 origin-top-left vlsi-popover-in"
              >
                <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {lang === 'en' ? 'Cleanroom Fab & Packaging' : 'Temiz Oda Üretim & Paket'}
                </div>

                {/* 1. Fab Time-Machine */}
                <button
                  type="button"
                  data-testid="fab-menu-process-btn"
                  onClick={() => {
                    setIsFabMenuOpen(false);
                    setIsFabProcessOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-slate-800 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Factory className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[11.5px] text-slate-100 leading-tight">
                        {lang === 'en' ? 'Fab Time-Machine' : 'Fabrika Zaman Makinesi'}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {lang === 'en'
                          ? 'Wafer → All PDK layers → Dicing → Package'
                          : 'Wafer → Tüm PDK katmanları → Kesim → Paket'}
                      </div>
                    </div>
                  </div>
                  <span className="px-1 rounded bg-slate-800 text-[9.5px] font-mono text-slate-400 shrink-0">
                    ⇧P
                  </span>
                </button>

                {/* 2. 193nm Litho & OPC */}
                <button
                  type="button"
                  data-testid="fab-menu-litho-btn"
                  onClick={() => {
                    setIsFabMenuOpen(false);
                    setIsLithoSimOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-slate-800 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Sun className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[11.5px] text-slate-100 leading-tight">
                        {lang === 'en' ? '193nm Litho & OPC' : '193nm Litografi & OPC'}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {lang === 'en'
                          ? 'DUV/EUV FFT diffraction, Bridging & MB-OPC'
                          : 'DUV/EUV FFT kırınımı, Köprülenme & OPC'}
                      </div>
                    </div>
                  </div>
                  <span className="px-1 rounded bg-slate-800 text-[9.5px] font-mono text-slate-400 shrink-0">
                    ⇧L
                  </span>
                </button>

                {/* 3. Microscope & FIB-SEM */}
                <button
                  type="button"
                  data-testid="fab-menu-microscope-btn"
                  onClick={() => {
                    setIsFabMenuOpen(false);
                    setIsMicroscopeOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-slate-800 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Microscope className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[11.5px] text-slate-100 leading-tight">
                        {lang === 'en' ? 'Microscope & FIB-SEM' : 'Mikroskop & FIB-SEM'}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {lang === 'en'
                          ? 'Optical decap die photo & SEM cross-section'
                          : 'Optik çip fotoğrafı ve FIB-SEM elektron kesiti'}
                      </div>
                    </div>
                  </div>
                  <span className="px-1 rounded bg-slate-800 text-[9.5px] font-mono text-slate-400 shrink-0">
                    ⇧M
                  </span>
                </button>

                {/* 4. Real JEDEC IC Package & PCB */}
                <button
                  type="button"
                  data-testid="fab-menu-package-btn"
                  onClick={() => {
                    setIsFabMenuOpen(false);
                    setIsFullChipModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-slate-800 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Cpu className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[11.5px] text-slate-100 leading-tight">
                        {lang === 'en' ? 'JEDEC Package & PCB' : 'JEDEC Paket & PCB'}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {lang === 'en'
                          ? 'QFN, SOIC, DIP, TQFP photos, ESD & wirebonds'
                          : 'QFN, SOIC, DIP, TQFP fotoları, ESD & altın tel'}
                      </div>
                    </div>
                  </div>
                </button>

                <div className="my-1 border-t border-slate-800" />
                <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {lang === 'en' ? 'Interactive Course' : 'Etkileşimli Ders'}
                </div>

                {/* 5. VLSI 101 Interactive Textbook */}
                <button
                  type="button"
                  data-testid="lab-menu-textbook-btn"
                  onClick={() => {
                    setIsFabMenuOpen(false);
                    setIsTextbookOpen((v) => !v);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-slate-800 text-left transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BookOpen className={`w-3.5 h-3.5 shrink-0 ${isTextbookOpen ? 'text-sky-400' : 'text-slate-400'}`} />
                    <div className="min-w-0">
                      <div className="font-semibold text-[11.5px] text-slate-100 leading-tight">
                        {lang === 'en' ? 'VLSI 101 Textbook (8 Ch.)' : 'VLSI 101 Ders Kitabı (8 Blm.)'}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {lang === 'en'
                          ? 'Side-by-side interactive CMOS course & labs'
                          : 'Yan yana etkileşimli CMOS dersi ve lablar'}
                      </div>
                    </div>
                  </div>
                  {isTextbookOpen && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-600/20 border border-sky-500/40 text-sky-300 text-[9.5px] font-semibold shrink-0">
                      {lang === 'en' ? 'Open' : 'Açık'}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Step-by-Step Interactive Workflow Guide Button */}
          <button
            type="button"
            data-testid="toolbar-guide-btn"
            aria-pressed={isWorkflowGuideOpen}
            onClick={() => {
              setIsFileMenuOpen(false);
              setIsBuildMenuOpen(false);
              setIs3DMenuOpen(false);
              setIsFabMenuOpen(false);
              setIsModesMenuOpen(false);
              setIsWorkflowGuideOpen((v) => !v);
            }}
            title={
              lang === 'en'
                ? 'Step-by-Step Workflow Guides (Verilog CPU → GDS → Assembly, Schematic → LVS, Macro ECO, Sign-Off & 3D)'
                : 'Adım Adım Çalışma Rehberleri (Verilog CPU → GDS → Assembly, Şema → LVS, Makro ECO, Sign-Off & 3B)'
            }
            className={`flex items-center gap-1 px-1.5 2xl:px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition cursor-pointer ${
              isWorkflowGuideOpen
                ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                : 'bg-slate-800/80 hover:bg-slate-700/90 text-slate-100 hover:text-white border-slate-700/85 hover:border-slate-600'
            }`}
          >
            <Compass className={`w-3.5 h-3.5 shrink-0 ${isWorkflowGuideOpen ? 'text-white' : 'text-slate-400'}`} />
            <span className="hidden xl:inline">{lang === 'en' ? 'Guide' : 'Rehber'}</span>
          </button>

          {/* Dedicated 1-Click Verilog RTL → GDSII Full-Screen Studio Button (Arena temporarily hidden) */}
          <button
            type="button"
            data-testid="toolbar-rtl-btn"
            aria-pressed={isRtlSynthModalOpen}
            onClick={() => {
              setIsFileMenuOpen(false);
              setIsBuildMenuOpen(false);
              setIs3DMenuOpen(false);
              setIsFabMenuOpen(false);
              setIsModesMenuOpen(false);
              setRtlEditTargetCellId(null);
              setIsRtlSynthModalOpen(true);
            }}
            title={
              lang === 'en'
                ? 'Verilog RTL → Standard-Cell Layout (GDSII) Studio — Full-Screen Yosys WASM IDE'
                : 'Verilog RTL → Standart Hücre Serimi (GDSII) Stüdyosu — Tam Sayfa Yosys WASM IDE'
            }
            className={`flex items-center gap-1 px-1.5 2xl:px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap transition cursor-pointer ${
              isRtlSynthModalOpen
                ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                : 'bg-slate-800/80 hover:bg-slate-700/90 text-slate-100 hover:text-white border-slate-700/85 hover:border-slate-600'
            }`}
          >
            <Cpu
              className={`w-3.5 h-3.5 shrink-0 ${
                isRtlSynthModalOpen ? 'text-white' : 'text-slate-400'
              }`}
            />
            <span>RTL</span>
          </button>
        </div>

        {/* Right: File, Share, Inspector Toggle, Theme, Settings & Language */}
        <div className="flex items-center gap-0.5 2xl:gap-1 shrink-0">
          {/* Unified File & Tools Dropdown */}
          <div ref={fileMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isFileMenuOpen}
              onClick={() => setIsFileMenuOpen((v) => !v)}
              className={`flex items-center gap-1 px-1.5 py-1 rounded-md border text-[11px] font-semibold transition whitespace-nowrap cursor-pointer ${
                isFileMenuOpen
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-slate-800/80 hover:bg-slate-700/90 border-slate-700/85 hover:border-slate-600 text-slate-100'
              }`}
            >
              <FolderOpen className={`w-3.5 h-3.5 shrink-0 ${isFileMenuOpen ? 'text-white' : 'text-slate-400'}`} />
              <span>{lang === 'en' ? 'File' : 'Dosya'}</span>
              <ChevronDown className="w-3 h-3 opacity-80" />
            </button>

            {isFileMenuOpen && (
              <div className="absolute right-0 top-9 w-60 bg-slate-900 border border-slate-700/90 rounded-lg shadow-2xl py-1 text-xs z-50 origin-top-right vlsi-popover-in">
                  <button
                    type="button"
                    data-testid="file-projects-btn"
                    onPointerEnter={() => prefetchChunk(loadProjectsModal)}
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsProjectsModalOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-100 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Database className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium truncate">
                        {lang === 'en' ? 'Projects…' : 'Projeler…'}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                      {workspaceProjects.length > 0 && (
                        <span className="px-1 rounded bg-slate-800 text-slate-300">
                          {workspaceProjects.length}
                        </span>
                      )}
                      <span>⌃⇧P</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="file-save-now-btn"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      void handleSaveWorkspaceNow();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Save className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium truncate">
                        {linkedDiskFileName
                          ? `${lang === 'en' ? 'Save' : 'Kaydet'} (${linkedDiskFileName})`
                          : lang === 'en'
                          ? 'Save'
                          : 'Kaydet'}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">⌃S</span>
                  </button>

                  {isFileSystemAccessSupported() && (
                    <button
                      type="button"
                      data-testid="file-link-disk-btn"
                      onClick={() => {
                        setIsFileMenuOpen(false);
                        void handleSaveAsDiskFile();
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-200 hover:text-white transition cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <HardDrive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-medium truncate">
                          {lang === 'en' ? 'Link Local Disk File…' : 'Yerel Dosya Bağla…'}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">⌃⇧S</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    type="button"
                    data-testid="file-new-blank-btn"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      handleNewBlankCircuit();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium">
                      {lang === 'en' ? 'New Blank Circuit' : 'Yeni Boş Devre'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium">
                      {lang === 'en' ? 'Open .gds / .mag / .json…' : 'Aç (.gds / .mag / .json)…'}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      void handleExportGds(false);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium">
                        {lang === 'en' ? 'Export GDSII' : 'GDSII İndir'}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">.gds</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      void handleExportGds(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="font-medium">
                        {lang === 'en' ? 'Export GDSII Compressed' : 'Sıkıştırılmış GDSII İndir'}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">.gds.gz</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      downloadTextFile(
                        `${cellName.toLowerCase()}.mag`,
                        exportMagicMagFile(flattened.boxes, flattened.labels, tech)
                      );
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium">
                        {lang === 'en' ? 'Export Magic' : 'Magic İndir'}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">.mag</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      handleExportProjectJson();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium">
                        {lang === 'en' ? 'Export Project' : 'Proje İndir'}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">.json</span>
                  </button>

                  <div className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-slate-200">
                    <span className="flex items-center gap-2.5 min-w-0 truncate">
                      <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate font-medium">
                        {lang === 'en' ? 'Export Image' : 'Görsel İndir'}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsFileMenuOpen(false);
                          handleExportLayoutSvg();
                        }}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-mono text-[10px] font-medium transition cursor-pointer"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsFileMenuOpen(false);
                          handleExportLayoutPng();
                        }}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-mono text-[10px] font-medium transition cursor-pointer"
                      >
                        PNG
                      </button>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsLabReportModalOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Award className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium">
                      {lang === 'en' ? 'Sign-Off Report & Share…' : 'Onay Raporu & Paylaş…'}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsTechModalOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-300 hover:text-white transition cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Tech File & DRC Rules…' : 'Teknoloji ve DRC Kuralları…'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsSettingsOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-300 hover:text-white transition cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Settings & Themes…' : 'Ayarlar ve Temalar…'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsHelpOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-300 hover:text-white transition cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Shortcuts & Reference…' : 'Kısayollar ve Kılavuz…'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      openWhatsNew();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-300 hover:text-white transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Sparkles className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {lang === 'en' ? `Release Notes (v${APP_VERSION})` : `Sürüm Notları (v${APP_VERSION})`}
                      </span>
                    </span>
                    {hasUnreadWhatsNew && (
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFileMenuOpen(false);
                      setIsWelcomeOpen(true);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2.5 text-slate-300 hover:text-white transition cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      {lang === 'en' ? 'Welcome Screen' : 'Hoş Geldiniz Ekranı'}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-800" />

                  <a
                    href="../em/"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsFileMenuOpen(false)}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-300 hover:text-white transition"
                  >
                    <span className="whitespace-nowrap">EM Studio (FDTD / RF)</span>
                    <span className="text-[10px] font-mono text-slate-500">↗</span>
                  </a>
                  <a
                    href="../fem/"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsFileMenuOpen(false)}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-300 hover:text-white transition"
                  >
                    <span className="whitespace-nowrap">FEM Studio (Multiphysics)</span>
                    <span className="text-[10px] font-mono text-slate-500">↗</span>
                  </a>
                  <a
                    href="../"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsFileMenuOpen(false)}
                    className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center justify-between gap-2 text-slate-400 hover:text-slate-200 transition"
                  >
                    <span>{lang === 'en' ? 'EEENHUB Portal' : 'EEENHUB Portalı'}</span>
                    <span className="text-[10px] font-mono text-slate-500">↗</span>
                  </a>
                </div>
              )}
          </div>

          {/* Lab Sign-Off Certificate & 1-Click Shareable Circuit URL Button */}
          <button
            onClick={() => setIsLabReportModalOpen(true)}
            title={
              lang === 'en'
                ? 'Generate Printable Classroom Lab Sign-Off Certificate (PDF/HTML) or 1-Click Shareable Circuit URL'
                : 'Yazdırılabilir Lab Onay Sertifikası (PDF/HTML) veya 1-Tık Paylaşım Linki Oluştur'
            }
            className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700/90 border border-slate-700/85 hover:border-slate-600 text-[11px] font-semibold text-slate-100 hover:text-white whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="hidden 2xl:inline">{lang === 'en' ? 'Share' : 'Paylaş'}</span>
          </button>

          {/* Collapsible Right Inspector Toggle */}
          <button
            onClick={() => setIsRightPanelOpen((v) => !v)}
            className={`p-1.5 rounded-md border transition shrink-0 cursor-pointer ${
              isRightPanelOpen
                ? 'bg-slate-800/80 hover:bg-slate-700 border-slate-700/85 hover:border-slate-600 text-slate-300'
                : 'bg-sky-600/20 hover:bg-sky-600/30 border-sky-500/50 text-sky-300'
            }`}
            title={
              isRightPanelOpen
                ? lang === 'en'
                  ? 'Hide Right Inspector (expand layout canvas)'
                  : 'Sağ Paneli Gizle (çizim alanını genişlet)'
                : lang === 'en'
                ? 'Show SPICE / LVS / DRC / Sim Inspector'
                : 'SPICE / LVS / DRC / Sim Panelini Göster'
            }
          >
            {isRightPanelOpen ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Studio Modes Menu (Zen · Analog Sense · Shannon · Replay · Da Vinci · Neon · Storm · Arcade) */}
          {(() => {
            const hasActiveMode =
              isAnalogSenseMode ||
              isShannonMode ||
              isSpiceReplayActive ||
              isDaVinciMode ||
              isNeonGridMode ||
              isStormMode ||
              arcadeSettings.enabled;
            return (
              <button
                type="button"
                data-testid="toolbar-modes-menu-btn"
                aria-haspopup="menu"
                aria-expanded={isModesMenuOpen}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  dismissModesTip();
                  setIs3DMenuOpen(false);
                  setIsFabMenuOpen(false);
                  setIsFileMenuOpen(false);
                  setIsBuildMenuOpen(false);
                  setIsPdkMenuOpen(false);
                  setIsModesMenuOpen((v) => !v);
                }}
                className={`flex items-center gap-1 px-1.5 py-1 rounded-md border text-[11px] font-semibold shrink-0 transition cursor-pointer ${
                  isModesMenuOpen || hasActiveMode
                    ? 'bg-sky-600 border-sky-400 text-white shadow-sm'
                    : 'bg-slate-800/80 hover:bg-slate-700/90 border-slate-700/85 hover:border-slate-600 text-slate-200 hover:text-white'
                }`}
                title={
                  lang === 'en'
                    ? 'Studio Modes — Zen (Z), Shannon (Shift+S), Replay SPICE on Silicon, Da Vinci (Shift+D), Neon Grid (Shift+N), Storm (Shift+R), Arcade FX'
                    : 'Stüdyo Modları — Zen (Z), Shannon (Shift+S), Silikon Üzerinde SPICE Oynatma, Da Vinci (Shift+D), Neon Izgara (Shift+N), Yağmur (Shift+R), Arcade FX'
                }
              >
                <Sparkles
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isModesMenuOpen || hasActiveMode ? 'text-white' : 'text-slate-400'
                  }`}
                />
                <span className="hidden 2xl:inline">{lang === 'en' ? 'Modes' : 'Modlar'}</span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${
                    isModesMenuOpen || hasActiveMode ? 'text-white' : 'text-slate-400'
                  } ${isModesMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>
            );
          })()}

          {/* Quick Light / Dark Toggle (Synced across EEENHUB Suite!) */}
          <button
            type="button"
            onClick={() =>
              setThemeId((cur) => (isLightTheme(cur) ? lastDarkThemeRef.current : lastLightThemeRef.current))
            }
            className="p-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/85 hover:border-slate-600 text-slate-400 hover:text-white shrink-0 transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Quick Light / Dark Theme Toggle'
                : 'Hızlı Aydınlık / Koyu Tema Geçişi'
            }
          >
            {isCurrentThemeLight ? (
              <Moon className="w-3.5 h-3.5" />
            ) : (
              <Sun className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Settings & Color Themes Button */}
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="p-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/85 hover:border-slate-600 text-slate-400 hover:text-white shrink-0 transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Settings & Color Themes (Graphite, Tokyo Night, Dracula, Nord, Industrial Paper...)'
                : 'Ayarlar ve Renk Temaları (Grafit, Tokyo Night, Dracula, Nord, Aydınlık Kağıt...)'
            }
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          {/* Language Switcher EN / TR */}
          <button
            onClick={() => setLang((prev) => (prev === 'en' ? 'tr' : 'en'))}
            className="flex items-center gap-1 px-1.5 2xl:px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/85 hover:border-slate-600 text-[11px] font-semibold text-slate-200 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            title={
              lang === 'en'
                ? 'Switch Language (English → Türkçe)'
                : 'Dili Değiştir (Türkçe → English)'
            }
          >
            <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden 2xl:inline" />
            <span className="text-slate-200">{lang === 'en' ? 'EN' : 'TR'}</span>
          </button>
        </div>
      </header>
      </div>

      {/* ==================== MAIN 3-COLUMN WORKSPACE ==================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* ---------- SIDE-BY-SIDE VLSI TEXTBOOK (DOCKED LEFT — KEEPS CANVAS + SPICE VISIBLE!) ---------- */}
        {!isZenMode && isTextbookOpen && textbookViewMode === 'dock-left' && (
          <ChunkErrorBoundary lang={lang} variant="inline" onDismiss={() => setIsTextbookOpen(false)}>
          <React.Suspense
            fallback={
              <div className="w-[430px] shrink-0 bg-slate-900 border-r border-slate-800 flex items-center justify-center text-xs text-slate-400">
                {lang === 'en' ? 'Loading VLSI 101 Textbook…' : 'VLSI 101 Ders Kitabı Yükleniyor…'}
              </div>
            }
          >
            <VlsiTextbookModal
              lang={lang}
              viewMode={textbookViewMode}
              onChangeViewMode={setTextbookViewMode}
              onClose={() => setIsTextbookOpen(false)}
              onExecuteAction={handleExecuteTextbookAction}
              justLaunchedActionId={justLaunchedTextbookActionId}
            />
          </React.Suspense>
          </ChunkErrorBoundary>
        )}

        {/* ---------- LEFT SIDEBAR: ACTIVE PDK, LAYER PALETTE & LABELS ---------- */}
        {!(isTextbookOpen && textbookViewMode === 'dock-left') && (
        <aside
          aria-hidden={isZenMode}
          className={`zen-chrome-side hidden md:flex bg-slate-900 flex-col shrink-0 select-none overflow-hidden ${
            isZenMode
              ? 'zen-entering w-0 border-r-0 opacity-0 pointer-events-none'
              : 'zen-exiting w-56 border-r border-slate-800 opacity-100'
          }`}
        >
          <div
            className={`zen-chrome-side-inner flex flex-col flex-1 min-h-0 overflow-hidden w-56 ${
              isZenMode ? '-translate-x-6' : 'translate-x-0'
            }`}
          >
          {/* Prominent Live PDK Switcher Card (Always Visible in the Layout Window!) */}
          <div className="p-2.5 border-b border-slate-800 bg-slate-950/60 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1">
                <Cpu className="w-3 h-3" />
                <span>{lang === 'en' ? 'Active PDK' : 'Aktif PDK'}</span>
              </span>
              <button
                onClick={() => setIsTechModalOpen(true)}
                className="text-[11px] font-semibold text-slate-400 hover:text-sky-300 flex items-center gap-0.5"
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
            <div className="grid grid-cols-3 gap-1 pt-0.5 text-[11px] font-mono tabular-nums">
              <div className="rounded-md bg-slate-900/90 border border-slate-800 px-1.5 py-0.5 text-center text-slate-300 truncate">
                1λ={Math.round(tech.lambdaUm * 1000)}nm
              </div>
              <div className="rounded-md bg-slate-900/90 border border-slate-800 px-1.5 py-0.5 text-center text-emerald-400 font-semibold truncate">
                {spiceOptions.vddVoltage}V
              </div>
              <div className="rounded-md bg-slate-900/90 border border-slate-800 px-1.5 py-0.5 text-center text-sky-300 font-semibold truncate">
                {tech.maxMetalLayers ?? 6}M
              </div>
            </div>
          </div>

          <div className="px-3 py-1.5 border-b border-slate-800 flex items-center justify-between gap-1.5 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 truncate">
                {lang === 'en' ? 'Layers' : 'Katmanlar'}
              </span>
            </div>
            {hasHiddenLayers ? (
              <button
                type="button"
                onClick={handleShowAllLayers}
                className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-[10px] font-bold text-amber-200 transition shrink-0 cursor-pointer"
                title={
                  lang === 'en'
                    ? 'Restore all hidden layers'
                    : 'Tüm gizli katmanları tekrar göster'
                }
              >
                {lang === 'en' ? 'Show All' : 'Tümü'}
              </button>
            ) : (
              <span className="text-[11px] text-slate-400 font-mono shrink-0">
                {Object.keys(tech.layers).length > LAYER_ORDER.length
                  ? `${Object.keys(tech.layers).length} PDK`
                  : '0-9, Q-O'}
              </span>
            )}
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

                const activateLayerRow = () => {
                  setActiveLayer(lid);
                  if (
                    activeTool !== 'draw' &&
                    activeTool !== 'label' &&
                    !(
                      activeTool === 'wire' &&
                      (lid === 'poly' ||
                        lid === 'ndiff' ||
                        lid === 'pdiff' ||
                        lid.startsWith('metal'))
                    )
                  ) {
                    setActiveTool('draw');
                  }
                };

                return (
                  <div
                    key={lid}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    onClick={activateLayerRow}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        activateLayerRow();
                      }
                    }}
                    title={`${getLayerDisplayName(l, lang)}${l.pdkLayerName ? ` [${l.pdkLayerName}]` : ''}${typeof l.gdsLayer === 'number' ? ` · GDS ${l.gdsLayer}/${l.gdsDatatype ?? 0}` : ''} • min:${l.minWidthLambda}λ (${(
                      l.minWidthLambda * tech.lambdaUm
                    ).toFixed(3)}µm) • space:${l.minSpacingLambda}λ`}
                    className={`group flex items-center justify-between px-2 py-1.5 rounded-lg cursor-pointer border transition ${
                      isSelected
                        ? 'bg-sky-500/12 border-sky-500/70 shadow-xs'
                        : 'bg-slate-900/40 border-transparent hover:bg-slate-800/70 hover:border-slate-700/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-0.5 h-3.5 rounded-full shrink-0 transition-opacity ${
                          isSelected ? 'bg-sky-400 opacity-100' : 'opacity-0'
                        }`}
                      />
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
                        {showPdkTag && (l.pdkLayerName || typeof l.gdsLayer === 'number') && (
                          <div className="text-[9.5px] text-slate-400 font-mono truncate">
                            {l.pdkLayerName || l.name}
                            {typeof l.gdsLayer === 'number' ? ` · ${l.gdsLayer}/${l.gdsDatatype ?? 0}` : ''}
                          </div>
                        )}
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
                      {l.shortcut && soloLayerId !== lid ? (
                        <span
                          className={`w-[18px] h-[18px] inline-flex items-center justify-center text-[10px] vlsi-kbd-cap rounded border group-hover:hidden shrink-0 ${
                            isSelected
                              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                              : 'bg-slate-800/90 border-slate-700/80 text-slate-400'
                          }`}
                        >
                          {l.shortcut}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSoloLayer(lid);
                        }}
                        className={`w-[18px] h-[18px] items-center justify-center rounded text-[10px] font-extrabold font-mono transition cursor-pointer shrink-0 ${
                          soloLayerId === lid
                            ? 'inline-flex bg-amber-500 text-slate-950 shadow-sm'
                            : 'hidden group-hover:inline-flex bg-slate-800 hover:bg-amber-500/30 border border-slate-700 hover:border-amber-400/70 text-amber-300'
                        }`}
                        title={
                          soloLayerId === lid
                            ? lang === 'en'
                              ? 'Solo Active — click to restore all layers'
                              : 'Tek Katman Aktif — tüm katmanları geri getir'
                            : lang === 'en'
                            ? 'Solo: Show ONLY this layer (or Alt+Click eye)'
                            : 'Solo: Sadece bu katmanı göster (veya Alt+Tık göz)'
                        }
                      >
                        S
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (e.altKey) {
                            handleSoloLayer(lid);
                            return;
                          }
                          setSoloLayerId(null);
                          preSoloVisibleRef.current = null;
                          setVisibleLayers((prev) => ({
                            ...prev,
                            [lid]: prev[lid] === false ? true : false,
                          }));
                        }}
                        className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                        title={
                          isVis
                            ? lang === 'en'
                              ? 'Hide Layer (Alt+Click: Show only this layer)'
                              : 'Katmanı Gizle (Alt+Tık: Sadece bu katmanı göster)'
                            : lang === 'en'
                            ? 'Show Layer (Alt+Click: Show only this layer)'
                            : 'Katmanı Göster (Alt+Tık: Sadece bu katmanı göster)'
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
                      aria-expanded={secondaryLayersOpen}
                      className="w-full flex items-center justify-between px-1.5 py-1 rounded-md hover:bg-slate-800/60 text-[11px] font-bold uppercase tracking-wider text-slate-300 transition"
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
                      aria-expanded={tertiaryLayersOpen}
                      className="w-full flex items-center justify-between px-1.5 py-1 rounded-md hover:bg-slate-800/60 text-[11px] font-bold uppercase tracking-wider text-slate-300 transition"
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

          {/* Active Layer Rule Strip */}
          {(() => {
            const actDef = getLayerDefSafe(tech, activeLayer);
            return (
              <div className="mx-2 my-1 px-2.5 py-1.5 rounded-lg bg-slate-800/50 border border-slate-800 text-[11px] flex items-center justify-between shrink-0">
                <span className="font-semibold text-sky-300 truncate">
                  {getLayerDisplayName(actDef, lang)}
                </span>
                <span className="font-mono text-[11px] text-amber-300 shrink-0 ml-1 tabular-nums">
                  min {actDef.minWidthLambda}λ (
                  {(actDef.minWidthLambda * tech.lambdaUm).toFixed(2)}µm)
                </span>
              </div>
            );
          })()}

          {/* TRUE HIERARCHY NAVIGATOR (Cells, SREF/AREF Instances, Edit-in-Place & Shift+F / Ctrl+F!) */}
          <div className="px-3 py-2 border-t border-slate-800 shrink-0">
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => setLeftHierOpen((v) => !v)}
                className="flex items-center gap-1 font-bold uppercase tracking-wider text-[11px] text-cyan-400 hover:text-cyan-300"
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
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSel}
                        onClick={() => {
                          setActiveTool('select');
                          setSelectedInstanceId(inst.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            setActiveTool('select');
                            setSelectedInstanceId(inst.id);
                          }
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
                        <div className="flex items-center gap-1 shrink-0">
                          {master?.rtlMeta && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedInstanceId(inst.id);
                                setRtlEditTargetCellId(master.id);
                                setIsRtlSynthModalOpen(true);
                              }}
                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-emerald-500/50 text-emerald-300 font-mono text-[11px] font-semibold cursor-pointer"
                              title={
                                lang === 'en'
                                  ? 'Edit Verilog & Re-Synthesize Macro In-Place (Rest of Chip Fixed)'
                                  : 'Verilog Düzenle & Makroyu Yerinde Yeniden Sentezle (Çipin Kalanı Sabit)'
                              }
                            >
                              RTL
                            </button>
                          )}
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
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Placed Labels / Ports List (Collapsible) */}
          <div className="px-3 py-2 border-t border-slate-800 shrink-0">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setLeftPortsOpen((v) => !v)}
                className="flex items-center gap-1 font-bold uppercase tracking-wider text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                {leftPortsOpen ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                <span>
                  {lang === 'en'
                    ? `Ports (${labels.length})`
                    : `Portlar (${labels.length})`}
                </span>
                {schematicLabelStatus.unplaced.length > 0 && (
                  <span
                    data-testid="sidebar-unplaced-ports-badge"
                    className="px-1.5 py-0.2 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 font-mono text-[11px] font-bold"
                    title={
                      lang === 'en'
                        ? `${schematicLabelStatus.unplaced.length} schematic port(s) not yet placed on layout`
                        : `Şematikte olup henüz Layout’a yerleşmemiş ${schematicLabelStatus.unplaced.length} port`
                    }
                  >
                    +{schematicLabelStatus.unplaced.length}
                  </span>
                )}
              </button>
              <button
                onClick={() => setActiveTool('label')}
                className="text-[11px] font-semibold text-sky-400 hover:underline"
              >
                {lang === 'en' ? '+ Add' : '+ Ekle'}
              </button>
            </div>
            {leftPortsOpen && (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 mt-1.5">
                {schematicLabelStatus.unplaced.length > 0 && (
                  <div className="p-1.5 rounded-lg bg-amber-950/35 border border-amber-500/35 space-y-1">
                    <div className="text-[9.5px] font-bold text-amber-300 uppercase tracking-wider">
                      {lang === 'en'
                        ? 'Missing from Layout (Click to Stamp):'
                        : 'Layout’ta Eksik Şema Portları:'}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {schematicLabelStatus.unplaced.map((nm) => (
                        <button
                          key={nm}
                          type="button"
                          data-testid={`sidebar-missing-port-${nm}`}
                          onClick={() => {
                            setActiveTool('label');
                            setActiveStampLabel(nm);
                            setQuickStampLabelMode(true);
                          }}
                          className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/40 border border-amber-400/50 text-amber-100 font-mono text-[10px] font-bold transition cursor-pointer"
                          title={
                            lang === 'en'
                              ? `Activate Quick-Stamp for "${nm}" and click any wire/pad`
                              : `"${nm}" hızlı damga modunu aç ve tel/ped üzerine tıkla`
                          }
                        >
                          + {nm}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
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
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setHighlightedNetId((prev) =>
                          prev === lbl.text ? null : lbl.text
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          setHighlightedNetId((prev) =>
                            prev === lbl.text ? null : lbl.text
                          );
                        }
                      }}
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

          {/* Canvas Display Toggles (Collapsible) */}
          <div className="px-3 py-2 border-t border-slate-800 space-y-1 text-xs shrink-0">
            <button
              type="button"
              onClick={() => setLeftOverlaysOpen((v) => !v)}
              className="flex items-center gap-1 font-bold uppercase tracking-wider text-[11px] text-slate-400 hover:text-slate-200 w-full text-left cursor-pointer"
            >
              {leftOverlaysOpen ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
              <span>
                {lang === 'en' ? 'View & Overlays' : 'Görünüm Ayarları'}
              </span>
            </button>
            {leftOverlaysOpen && (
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
            <div className="absolute top-[94px] left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 border border-sky-400/70 text-sky-100 px-4 py-1.5 rounded-full text-xs font-semibold shadow-2xl backdrop-blur-md flex items-center gap-2 max-w-[92%] truncate pointer-events-none vlsi-toast-in">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{statusBanner}</span>
            </div>
          )}

          {/* Active-PDK Missing / Visual GDS Layer Notice (explains hidden pads/metals & 1-click + PDK / Re-Import) */}
          {!deferredLargeProject && !pdkMismatchDismissed && pdkLayerMismatchInfo.hasMismatch && (
            <div
              data-testid="pdk-layer-mismatch-banner"
              className="absolute top-[52px] left-1/2 -translate-x-1/2 z-30 max-w-[min(640px,calc(100%-1rem))] bg-slate-900/95 border border-amber-500/50 rounded-xl px-3 py-2 shadow-2xl backdrop-blur-md flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs text-slate-200 vlsi-toast-in"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">
                  {pdkLayerMismatchInfo.visualGdsCount > 0
                    ? tech.isCustom
                      ? lang === 'en'
                        ? `Visual GDS mode: ${pdkLayerMismatchInfo.visualGdsCount} layer(s) were imported before "${tech.name}" was loaded. Click Re-Import .gds for real DRC & SPICE.`
                        : `Görsel GDS modu: ${pdkLayerMismatchInfo.visualGdsCount} katman "${tech.name}" yüklenmeden önce içe aktarıldı. Gerçek DRC ve SPICE için .gds Yeniden Aç'a tıklayın.`
                      : lang === 'en'
                      ? `Visual GDS mode: ${pdkLayerMismatchInfo.visualGdsCount} layer(s) not in "${tech.name}". Load PDK bundle via + PDK, then click Re-Import .gds.`
                      : `Görsel GDS modu: ${pdkLayerMismatchInfo.visualGdsCount} katman "${tech.name}" PDK’sında yok. + PDK ile PDK yükleyip .gds Yeniden Aç'a tıklayın.`
                    : lang === 'en'
                    ? `${
                        pdkLayerMismatchInfo.missingLayerCount > 0
                          ? `${pdkLayerMismatchInfo.missingLayerCount} layer(s)`
                          : `${pdkLayerMismatchInfo.emptySubcellCount} subcell(s)`
                      } don't match active PDK "${tech.name}" (pads/metals may be missing).`
                    : `${
                        pdkLayerMismatchInfo.missingLayerCount > 0
                          ? `${pdkLayerMismatchInfo.missingLayerCount} katman`
                          : `${pdkLayerMismatchInfo.emptySubcellCount} alt hücre`
                      } aktif "${tech.name}" PDK’sı ile eşleşmiyor (pad/metaller eksik olabilir).`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsTechModalOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-sky-500/50 text-sky-300 font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                >
                  + PDK
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                >
                  {lang === 'en' ? 'Re-Import .gds' : '.gds Yeniden Aç'}
                </button>
                <button
                  type="button"
                  onClick={() => setPdkMismatchDismissed(true)}
                  className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title={lang === 'en' ? 'Dismiss' : 'Kapat'}
                  aria-label={lang === 'en' ? 'Dismiss' : 'Kapat'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Instant-Startup Deferred Large Project Resume Pill (never auto-loads huge GDS chips on reload!) */}
          {deferredLargeProject && (
            <div
              data-testid="deferred-large-project-banner"
              className="absolute top-[52px] left-1/2 -translate-x-1/2 z-30 max-w-[min(560px,calc(100%-1rem))] bg-slate-900/95 border border-slate-700 rounded-xl px-3 py-2 shadow-2xl backdrop-blur-md flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs text-slate-200 vlsi-toast-in"
            >
              <div className="flex items-center gap-2 min-w-0">
                <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">
                  {lang === 'en'
                    ? `Skipped heavy last chip "${deferredLargeProject.cellName}" (${deferredLargeProject.boxCount.toLocaleString()} shapes) for fast startup.`
                    : `Hızlı açılış için büyük "${deferredLargeProject.cellName}" çipi (${deferredLargeProject.boxCount.toLocaleString()} şekil) otomatik yüklenmedi.`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="deferred-large-project-load-btn"
                  onClick={() => {
                    const target = deferredLargeProject;
                    setDeferredLargeProject(null);
                    void runStagedProjectRestore(
                      target.payload,
                      {
                        projectId: target.id,
                        projectName: target.name,
                        createdAt: target.createdAt,
                        updatedAt: target.updatedAt,
                        preserveUndo: false,
                        diskHandle: null,
                        diskFileName: null,
                        silent: false,
                      },
                      target.cellName || target.name,
                      true
                    );
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] cursor-pointer"
                >
                  {lang === 'en' ? 'Load Chip' : 'Çipi Yükle'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeferredLargeProject(null);
                    void setActiveWorkspaceProjectId('');
                  }}
                  className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  title={lang === 'en' ? 'Dismiss' : 'Kapat'}
                  aria-label={lang === 'en' ? 'Dismiss' : 'Kapat'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Non-Blocking Background GDSII Export Progress Card */}
          {gdsExportJob && (
            <div
              data-testid="gds-export-progress"
              className="absolute bottom-4 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-4 z-30 w-[min(320px,calc(100%-1.5rem))] bg-slate-900/95 border border-slate-700 rounded-xl px-3.5 py-2.5 shadow-2xl backdrop-blur-md space-y-2 text-xs text-slate-200 vlsi-toast-in"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                  <span className="font-semibold text-slate-100 truncate">
                    {gdsExportJob.phase === 'compress'
                      ? lang === 'en'
                        ? 'Compressing .gds.gz…'
                        : '.gds.gz sıkıştırılıyor…'
                      : lang === 'en'
                      ? `Exporting ${gdsExportJob.fileName}`
                      : `${gdsExportJob.fileName} dışa aktarılıyor`}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono font-bold text-emerald-300 tabular-nums">
                    {Math.max(0, Math.min(100, Math.round(gdsExportJob.pct)))}%
                  </span>
                  <button
                    type="button"
                    onClick={() => gdsClient.cancel('User cancelled GDSII export')}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                    title={lang === 'en' ? 'Cancel export' : 'Dışa aktarmayı iptal et'}
                    aria-label={lang === 'en' ? 'Cancel export' : 'Dışa aktarmayı iptal et'}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-150 ease-out rounded-full"
                  style={{ width: `${Math.max(4, Math.min(100, gdsExportJob.pct))}%` }}
                />
              </div>
              {typeof gdsExportJob.shapeCount === 'number' && gdsExportJob.shapeCount > 0 && (
                <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {gdsExportJob.shapeCount.toLocaleString()}{' '}
                  {lang === 'en' ? 'polygons encoded' : 'poligon kodlandı'}
                </div>
              )}
            </div>
          )}

          {/* Floating Label Tool Quick-Stamp Bar (surfaces unplaced schematic ports for 1-click contest-speed stamping!) */}
          {activeTool === 'label' && (schematicLabelStatus.unplaced.length > 0 || quickStampLabelMode) && (
            <div
              data-testid="label-quick-stamp-bar"
              className="absolute top-[52px] left-1/2 -translate-x-1/2 z-20 bg-slate-900/95 border border-amber-400/60 rounded-xl px-2.5 py-1.5 shadow-2xl backdrop-blur-md flex items-center gap-2 max-w-[94%] overflow-x-auto no-scrollbar text-[11px]"
            >
              <button
                type="button"
                data-testid="label-quick-stamp-toggle"
                onClick={() => {
                  setQuickStampLabelMode((v) => {
                    const next = !v;
                    if (next && !activeStampLabel && schematicLabelStatus.unplaced[0]) {
                      setActiveStampLabel(schematicLabelStatus.unplaced[0]);
                    }
                    return next;
                  });
                }}
                className={`px-2 py-0.5 rounded-lg font-bold text-[10.5px] border whitespace-nowrap shrink-0 transition cursor-pointer ${
                  quickStampLabelMode
                    ? 'bg-amber-500 border-amber-300 text-slate-950 shadow'
                    : 'bg-slate-800 border-slate-700 text-amber-300 hover:bg-slate-700'
                }`}
                title={
                  lang === 'en'
                    ? 'When ON, clicking any wire stamps the highlighted schematic pin immediately without opening the dialog'
                    : 'AÇIK iken iletkene tıkladığınızda pencere açılmadan seçili şema portu anında yerleştirilir'
                }
              >
                ⚡ {lang === 'en' ? `Quick-Stamp: ${quickStampLabelMode ? 'ON' : 'OFF'}` : `Hızlı Damga: ${quickStampLabelMode ? 'AÇIK' : 'KAPALI'}`}
              </button>

              {schematicLabelStatus.unplaced.length > 0 ? (
                <div className="flex items-center gap-1 min-w-0">
                  <span className="text-[10px] text-slate-400 whitespace-nowrap hidden sm:inline">
                    {lang === 'en' ? 'Unplaced:' : 'Eksik:'}
                  </span>
                  {schematicLabelStatus.unplaced.map((nm) => {
                    const isCur =
                      (activeStampLabel && schematicLabelStatus.unplaced.includes(activeStampLabel)
                        ? activeStampLabel
                        : schematicLabelStatus.unplaced[0]) === nm;
                    return (
                      <button
                        key={nm}
                        type="button"
                        data-testid={`quick-stamp-bar-chip-${nm}`}
                        onClick={() => {
                          setActiveStampLabel(nm);
                          setQuickStampLabelMode(true);
                        }}
                        className={`px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold border whitespace-nowrap shrink-0 transition cursor-pointer ${
                          quickStampLabelMode && isCur
                            ? 'bg-emerald-500 border-emerald-300 text-slate-950 shadow'
                            : 'bg-amber-950/60 hover:bg-amber-900/70 border-amber-500/45 text-amber-200'
                        }`}
                      >
                        {nm}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="text-[10.5px] font-semibold text-emerald-300 whitespace-nowrap">
                  {lang === 'en' ? 'All schematic ports placed ✓' : 'Tüm şema portları yerleşti ✓'}
                </span>
              )}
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
            onEditRtlMacro={(targetId) => {
              setRtlEditTargetCellId(targetId);
              setIsRtlSynthModalOpen(true);
            }}
            onUpdatePCellInstance={handleUpdatePCellInstance}
            onUpdateGroupedPCell={handleUpdateGroupedPCell}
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
            shannonMode={isShannonMode}
            daVinciMode={isDaVinciMode}
            neonGridMode={isNeonGridMode}
            stormMode={isStormMode}
            daVinciLabName={daVinciLabName}
            daVinciSubtitle={daVinciSubtitle}
            showDcOpOverlay={annotateOpOnLayout}
            dcOpOverlay={latestOpResult}
            analogSenseMode={isAnalogSenseMode}
            analogSenseReport={analogSenseReport}
            spiceReplayFrame={spiceReplayFrame}
            spiceReplaySummary={spiceReplaySummary}
            spiceReplayOptions={spiceReplayOptions}
            cellName={cellName}
            passives={extraction.passives ?? []}
            simResult={simResult}
            simInputMap={effectiveSimInputMap}
            shannonInputNets={shannonNets.inputNets}
            onToggleSimInput={handleToggleSimInput}
            arcadeSettings={arcadeSettings}
            lvsStatus={lvsReport.status}
            isCompactMobile={isMobileViewport}
            suspendBackgroundLoops={isHeavyFullscreenViewOpen}
          />

          {/* ==================== FLOATING REPLAY SPICE ON SILICON TRANSPORT HUD ==================== */}
          {isSpiceReplayActive && isTranPayloadFresh && spiceReplayFrame && spiceReplaySummary && latestTranPayload && (
            <SpiceReplayHud
              lang={lang}
              frame={spiceReplayFrame}
              summary={spiceReplaySummary}
              engineLabel={latestTranPayload.engineLabel}
              programCycles={latestTranPayload.programCycles}
              inputNets={latestTranPayload.tran.inputNets}
              outputNets={latestTranPayload.tran.outputNets}
              isPlaying={isSpiceReplayPlaying}
              loop={spiceReplayLoop}
              speed={spiceReplaySpeed}
              options={spiceReplayOptions}
              onTogglePlay={() => {
                if (!isSpiceReplayPlaying && spiceReplayFrac >= 0.995) {
                  setSpiceReplayFrac(0);
                }
                setIsSpiceReplayPlaying((v) => !v);
              }}
              onSeekFrac={(f) => {
                setIsSpiceReplayPlaying(false);
                setSpiceReplayFrac(f);
              }}
              onStepFrame={handleStepSiliconReplayFrame}
              onToggleLoop={() => setSpiceReplayLoop((v) => !v)}
              onChangeSpeed={setSpiceReplaySpeed}
              onChangeOptions={(patch) =>
                setSpiceReplayOptions((prev) => ({ ...prev, ...patch }))
              }
              onOpen3DWalk={() => handleOpenSiliconWalk(true)}
              onClose={handleStopSiliconReplay}
            />
          )}

          {/* ==================== FLOATING ACTIVE SILICON ARENA REFEREE HUD ==================== */}
          {activeArenaChallenge && arenaLocalEval && !isSpiceReplayActive && (
            <ArenaHudBar
              lang={lang}
              challenge={activeArenaChallenge}
              runNonce={arenaRunNonce}
              elapsedSecRef={arenaElapsedSecRef}
              isExternallyPaused={isArenaModalOpen || isAnyModalOpen}
              localGates={arenaLocalEval.localGates}
              dieAreaUm2={arenaLocalEval.dieAreaUm2}
              dieAreaLambda2={arenaLocalEval.dieAreaLambda2}
              craftMode={arenaCraftMode}
              lastVerified={arenaLastVerified}
              verifying={arenaVerifying}
              verifyError={arenaVerifyError}
              elo={arenaRating.elo}
              onVerifyWithBsim4={() => void handleVerifyActiveArenaChallenge()}
              onRestartLevel={() => handleStartArenaChallenge(activeArenaChallenge)}
              onDownloadTrophyPng={handleDownloadArenaTrophy}
              onExportSubmissionJson={handleExportArenaSubmission}
              onOpenArenaModal={() => setIsArenaModalOpen(true)}
              onStartNextLevel={handleStartArenaChallenge}
              onExitChallenge={() => {
                setActiveArenaChallengeId(null);
                setArenaLastVerified(null);
                setArenaVerifyError(null);
              }}
              isCompactMobile={isMobileViewport}
            />
          )}

          {/* ==================== FLOATING ANALOG SENSE X-RAY TELEMETRY HUD ==================== */}
          {isAnalogSenseMode && analogSenseReport && !isSpiceReplayActive && !isShannonMode && (
            <AnalogSenseHud
              lang={lang}
              report={analogSenseReport}
              includeCouplingCaps={includeCouplingCaps}
              onToggleIncludeCouplingCaps={() => setIncludeCouplingCaps((v) => !v)}
              onFocusRect={triggerFocusRect}
              onSelectNetByName={(netName) => {
                const hit = extraction.nets.find(
                  (n) => n.name.toUpperCase() === netName.toUpperCase()
                );
                if (hit) setHighlightedNetId(hit.id);
              }}
              onLoadExample={(exampleId) => handleLoadExample(exampleId)}
              onOpenSpiceSim={() => {
                setIsRightPanelOpen(true);
                setRightTab('sim');
              }}
              onClose={() => setIsAnalogSenseMode(false)}
              isCompactMobile={isMobileViewport}
            />
          )}

          {/* ==================== UNIFIED LAB MODES POPOVER (OPTION A: CLEAN WORKSPACE + COMPACT OVERLAYS) ==================== */}
          {isModesMenuOpen && (() => {
            const hasAnyActiveMode =
              (!isMobileViewport && isZenMode) ||
              isAnalogSenseMode ||
              isShannonMode ||
              isSpiceReplayActive ||
              isDaVinciMode ||
              isNeonGridMode ||
              isStormMode ||
              arcadeSettings.enabled;
            return (
              <>
                {isMobileViewport && (
                  <div
                    className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]"
                    onClick={() => setIsModesMenuOpen(false)}
                  />
                )}
                <div
                  ref={modesMenuRef}
                  onMouseDown={(e) => e.stopPropagation()}
                  className={`fixed z-50 w-[min(324px,calc(100vw-20px))] max-h-[78dvh] overflow-y-auto rounded-lg bg-slate-900 border border-slate-700/90 shadow-2xl p-3 text-xs text-slate-100 space-y-2 vlsi-popover-in ${
                    isMobileViewport
                      ? 'vlsi-bottom-above-dock left-1/2 -translate-x-1/2'
                      : isZenMode
                      ? 'top-16 left-1/2 -translate-x-1/2'
                      : 'top-13 right-4 sm:right-20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-6 h-6 rounded-lg bg-sky-700 border border-sky-500/50 flex items-center justify-center shrink-0 shadow-sm">
                        <Sparkles className="w-3.5 h-3.5 text-white" />
                      </div>
                      <div className="truncate">
                        <div className="font-bold text-slate-100 leading-tight">
                          {lang === 'en' ? 'Lab Modes' : 'Stüdyo Modları'}
                        </div>
                        <div className="text-[10px] text-slate-400 leading-tight">
                          {isMobileViewport
                            ? lang === 'en'
                              ? 'Live interactive circuit overlays'
                              : 'Canlı etkileşimli devre katmanları'
                            : lang === 'en'
                            ? 'Workspace & live circuit overlays'
                            : 'Çalışma alanı ve canlı katmanlar'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {hasAnyActiveMode && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!isMobileViewport) setIsZenMode(false);
                            setIsAnalogSenseMode(false);
                            setIsShannonMode(false);
                            handleStopSiliconReplay();
                            setIsDaVinciMode(false);
                            setIsNeonGridMode(false);
                            setIsStormMode(false);
                            setArcadeSettings((prev) => ({ ...prev, enabled: false }));
                            setShowArcadeFxDetails(false);
                            setIsModesMenuOpen(false);
                          }}
                          className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-semibold text-slate-200 transition cursor-pointer"
                          title={
                            lang === 'en'
                              ? 'Return to classic standard engineering view'
                              : 'Standart mühendislik görünümüne dön'
                          }
                        >
                          {lang === 'en' ? 'Reset' : 'Sıfırla'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsModesMenuOpen(false)}
                        aria-label={lang === 'en' ? 'Close Modes menu' : 'Mod menüsünü kapat'}
                        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Desktop-only Workspace section (Mobile always runs full-screen Zen natively -> no dead row!) */}
                  {!isMobileViewport && (
                    <div className="space-y-1">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 px-0.5">
                        {lang === 'en' ? 'Workspace' : 'Çalışma Alanı'}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsModesMenuOpen(false);
                          if (isZenMode) {
                            setIsZenMode(false);
                          } else {
                            enterZenMode();
                          }
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition cursor-pointer ${
                          isZenMode
                            ? 'bg-indigo-500/18 border-indigo-400/60'
                            : 'bg-slate-950/70 border-slate-800 hover:border-indigo-400/45 hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              isZenMode
                                ? 'bg-indigo-500 text-white shadow'
                                : 'bg-indigo-500/15 text-indigo-300'
                            }`}
                          >
                            <Feather className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                              <span>{lang === 'en' ? 'Zen Mode' : 'Zen Modu'}</span>
                              <span className="px-1 py-0.2 rounded bg-slate-800 text-[9px] font-mono text-indigo-300">
                                Z
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {lang === 'en'
                                ? 'Distraction-free artisan silicon canvas'
                                : 'Panelsiz, saf silikon çizim tuvali'}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 ${
                            isZenMode ? 'bg-indigo-500 justify-end' : 'bg-slate-700 justify-start'
                          }`}
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                        </span>
                      </button>
                    </div>
                  )}

                  {/* Live Circuit Overlays (combinable on BOTH Desktop & Mobile!) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-0.5">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                        {lang === 'en' ? 'Live Overlays' : 'Canlı Katmanlar'}
                      </span>
                      <span className="text-[9.5px] text-slate-500">
                        {lang === 'en' ? 'Combine freely' : 'Birlikte açılabilir'}
                      </span>
                    </div>

                    {/* Analog Sense — Live Analog Layout X-Ray (Symmetry, Coupling C_c, Dummy/LOD) */}
                    <button
                      type="button"
                      data-testid="modes-analog-sense-btn"
                      onClick={() => {
                        dismissModesTip();
                        setIsModesMenuOpen(false);
                        setIsAnalogSenseMode((v) => {
                          if (!v) setIsShannonMode(false);
                          return !v;
                        });
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition cursor-pointer ${
                        isAnalogSenseMode
                          ? 'bg-emerald-500/15 border-emerald-400/65'
                          : 'bg-slate-950/70 border-slate-800 hover:border-emerald-400/45 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isAnalogSenseMode
                              ? 'bg-emerald-600 text-white'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          <Eye className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                            <span>{lang === 'en' ? 'Analog Sense X-Ray' : 'Analog Sense Röntgen'}</span>
                            {!isMobileViewport && (
                              <span className="px-1 py-0.2 rounded bg-slate-800 text-[11px] font-mono text-emerald-300">
                                ⇧A
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {lang === 'en'
                              ? 'Live centroids, C_c arcs & dummy/LOD audit'
                              : 'Canlı simetri, C_c kuplaj & dummy/LOD analizi'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 ${
                          isAnalogSenseMode ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                      </span>
                    </button>

                    {/* Shannon Switch View (1937) */}
                    <button
                      type="button"
                      onClick={() => {
                        dismissModesTip();
                        setIsShannonMode((v) => !v);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition cursor-pointer ${
                        isShannonMode
                          ? 'bg-amber-500/18 border-amber-400/65'
                          : 'bg-slate-950/70 border-slate-800 hover:border-amber-400/45 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isShannonMode
                              ? 'bg-amber-500 text-slate-950 shadow'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          <ToggleRight className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                            <span>{lang === 'en' ? 'Shannon Switch View' : 'Shannon Anahtar Modu'}</span>
                            {!isMobileViewport && (
                              <span className="px-1 py-0.2 rounded bg-slate-800 text-[9px] font-mono text-amber-300">
                                ⇧S
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {lang === 'en'
                              ? '1937 live relay switches on MOSFETs'
                              : 'Her transistörde 1937 canlı anahtar'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 ${
                          isShannonMode ? 'bg-amber-500 justify-end' : 'bg-slate-700 justify-start'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                      </span>
                    </button>

                    {/* Replay SPICE on Silicon — Animate Real BSIM4 / .TRAN Waveforms on Physical Silicon! */}
                    <button
                      type="button"
                      data-testid="modes-spice-replay-btn"
                      onClick={() => {
                        dismissModesTip();
                        setIsModesMenuOpen(false);
                        handleLaunchSiliconReplayFromMenu();
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition cursor-pointer ${
                        isSpiceReplayActive
                          ? 'bg-gradient-to-r from-amber-500/25 via-orange-500/20 to-rose-500/20 border-amber-400/80 shadow-[0_0_14px_rgba(251,191,36,0.22)]'
                          : hasUserEditedSinceTran && !isTranPayloadFresh
                          ? 'bg-slate-950/85 border-amber-500/35 hover:border-amber-400/70 opacity-90'
                          : 'bg-gradient-to-r from-amber-950/60 via-slate-950/90 to-rose-950/45 border-amber-400/45 hover:border-amber-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isSpiceReplayActive
                              ? 'bg-amber-400 text-slate-950 shadow'
                              : hasUserEditedSinceTran && !isTranPayloadFresh
                              ? 'bg-slate-800 text-amber-300/80 border border-amber-500/35'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-400/35'
                          }`}
                        >
                          <Activity className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                            <span>
                              {lang === 'en' ? 'Replay SPICE on Silicon' : 'Silikonda SPICE Oynat'}
                            </span>
                            {hasUserEditedSinceTran && !isTranPayloadFresh ? (
                              <span className="px-1 rounded bg-amber-500/25 border border-amber-400/60 text-[8.5px] font-mono text-amber-200">
                                {lang === 'en' ? 'Run .TRAN' : 'Önce .TRAN'}
                              </span>
                            ) : (
                              <span className="px-1 rounded bg-amber-500/25 border border-amber-400/45 text-[8.5px] font-mono text-amber-200">
                                .TRAN
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {hasUserEditedSinceTran && !isTranPayloadFresh
                              ? lang === 'en'
                                ? 'Circuit modified — re-run .TRAN first'
                                : 'Devre değişti — önce .TRAN çalıştırın'
                              : lang === 'en'
                              ? 'Color = V(t) · Drude e⁻ drift (auto-clears overlays)'
                              : 'Renk = V(t) · Drude e⁻ akışı (çakışanları kapatır)'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 ${
                          isSpiceReplayActive ? 'bg-amber-400 justify-end' : 'bg-slate-700 justify-start'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                      </span>
                    </button>

                    {/* Da Vinci Codex Mode ("Codex Silicii" — Florentine Parchment, Mineral Pigments & Quill Ink) */}
                    <div
                      className={`rounded-xl border transition ${
                        isDaVinciMode
                          ? 'bg-amber-900/28 border-amber-400/70'
                          : 'bg-slate-950/70 border-slate-800 hover:border-amber-400/45'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid="modes-davinci-toggle"
                        onClick={() => {
                          dismissModesTip();
                          setIsDaVinciMode((v) => {
                            if (!v) setIsNeonGridMode(false);
                            return !v;
                          });
                        }}
                        className="w-full flex items-center justify-between gap-2.5 p-2 text-left transition cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              isDaVinciMode
                                ? 'bg-amber-600 text-amber-50 shadow'
                                : 'bg-amber-600/20 text-amber-300'
                            }`}
                          >
                            <Compass className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                              <span>{lang === 'en' ? 'Da Vinci Codex' : 'Da Vinci Codex'}</span>
                              {!isMobileViewport && (
                                <span className="px-1 py-0.2 rounded bg-slate-800 text-[9px] font-mono text-amber-300">
                                  ⇧D
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {lang === 'en'
                                ? '1490 parchment, quill ink & poster'
                                : '1490 parşömen, divit kalem & poster'}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 ${
                            isDaVinciMode ? 'bg-amber-500 justify-end' : 'bg-slate-700 justify-start'
                          }`}
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                        </span>
                      </button>

                      {isDaVinciMode && (
                        <div className="px-2 pb-2 pt-1.5 space-y-1.5 border-t border-amber-500/20">
                          {/* Customizable Lab / University / Designer Signature (live on parchment + Poster exports) */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[9.5px] font-semibold text-amber-300/90 px-0.5">
                              <span>
                                {lang === 'en'
                                  ? 'Folio & Poster Signature (optional)'
                                  : 'Folio ve Poster İmzası (isteğe bağlı)'}
                              </span>
                              {(daVinciLabName || daVinciSubtitle) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDaVinciLabName('');
                                    setDaVinciSubtitle('');
                                  }}
                                  className="text-[9px] text-amber-400/80 hover:text-amber-200 underline cursor-pointer"
                                >
                                  {lang === 'en' ? 'Clear' : 'Temizle'}
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              data-testid="davinci-lab-name-input"
                              maxLength={56}
                              value={daVinciLabName}
                              onChange={(e) => setDaVinciLabName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.currentTarget.blur();
                                } else {
                                  e.stopPropagation();
                                }
                              }}
                              placeholder={
                                lang === 'en'
                                  ? 'Lab / University / Designer name...'
                                  : 'Laboratuvar / Üniversite / Tasarımcı...'
                              }
                              className="w-full rounded-lg bg-slate-950/90 border border-amber-500/30 focus:border-amber-400 px-2 py-1 text-[10.5px] text-amber-50 placeholder:text-slate-500 focus:outline-none"
                            />
                            <input
                              type="text"
                              data-testid="davinci-subtitle-input"
                              maxLength={64}
                              value={daVinciSubtitle}
                              onChange={(e) => setDaVinciSubtitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.currentTarget.blur();
                                } else {
                                  e.stopPropagation();
                                }
                              }}
                              placeholder={
                                lang === 'en'
                                  ? 'Course / Project note (e.g. EE 412 · Rev 1.0)'
                                  : 'Ders / Proje notu (örn. EE 412 · Rev 1.0)'
                              }
                              className="w-full rounded-lg bg-slate-950/90 border border-amber-500/25 focus:border-amber-400 px-2 py-1 text-[10px] text-amber-100/90 placeholder:text-slate-500 focus:outline-none"
                            />
                          </div>

                          <div className="flex items-center gap-1.5 pt-0.5">
                            <button
                              type="button"
                              data-testid="davinci-export-poster-png"
                              onClick={() => {
                                setIsModesMenuOpen(false);
                                handleExportLayoutPng();
                              }}
                              className="flex-1 py-1 px-2 rounded-lg bg-amber-600/30 hover:bg-amber-600/50 border border-amber-400/50 text-amber-100 font-bold text-[10px] flex items-center justify-center gap-1 transition cursor-pointer"
                            >
                              <Download className="w-3 h-3 shrink-0" />
                              <span>{lang === 'en' ? 'Poster PNG (3×)' : 'Poster PNG (3×)'}</span>
                            </button>
                            <button
                              type="button"
                              data-testid="davinci-export-poster-svg"
                              onClick={() => {
                                setIsModesMenuOpen(false);
                                handleExportLayoutSvg();
                              }}
                              className="flex-1 py-1 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/35 text-amber-200 font-bold text-[10px] flex items-center justify-center gap-1 transition cursor-pointer"
                            >
                              <Download className="w-3 h-3 shrink-0" />
                              <span>{lang === 'en' ? 'Poster SVG' : 'Poster SVG'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Neon Grid Mode — Cyber-Holographic Electric Laser-Grid Canvas + Optical Trace Pulses */}
                    <button
                      type="button"
                      data-testid="modes-neongrid-toggle"
                      onClick={() => {
                        dismissModesTip();
                        setIsNeonGridMode((v) => {
                          if (!v) setIsDaVinciMode(false);
                          return !v;
                        });
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition cursor-pointer ${
                        isNeonGridMode
                          ? 'bg-cyan-500/16 border-cyan-400/70'
                          : 'bg-slate-950/70 border-slate-800 hover:border-cyan-400/45 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isNeonGridMode
                              ? 'bg-cyan-400 text-slate-950 shadow-[0_0_12px_rgba(0,240,255,0.5)]'
                              : 'bg-cyan-500/15 text-cyan-300'
                          }`}
                        >
                          <Zap className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                            <span>{lang === 'en' ? 'Neon Grid' : 'Neon Izgara'}</span>
                            {!isMobileViewport && (
                              <span className="px-1 py-0.2 rounded bg-slate-800 text-[9px] font-mono text-cyan-300">
                                ⇧N
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {lang === 'en'
                              ? 'Electric laser-grid & trace light pulses'
                              : 'Elektrik lazer ızgara & hat ışıkları'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 ${
                          isNeonGridMode ? 'bg-cyan-400 justify-end' : 'bg-slate-700 justify-start'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                      </span>
                    </button>

                    {/* Storm & Leaves Ambient Mode — Gentle Rain, Occasional Sky Lightning & Drifting Autumn Leaves */}
                    <button
                      type="button"
                      data-testid="modes-storm-toggle"
                      onClick={() => {
                        dismissModesTip();
                        setIsStormMode((v) => !v);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition cursor-pointer ${
                        isStormMode
                          ? 'bg-sky-500/16 border-sky-400/70'
                          : 'bg-slate-950/70 border-slate-800 hover:border-sky-400/45 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isStormMode
                              ? 'bg-sky-400 text-slate-950 shadow'
                              : 'bg-sky-500/15 text-sky-300'
                          }`}
                        >
                          <CloudLightning className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                            <span>{lang === 'en' ? 'Storm & Leaves' : 'Yağmur & Fırtına'}</span>
                            {!isMobileViewport && (
                              <span className="px-1 py-0.2 rounded bg-slate-800 text-[9px] font-mono text-sky-300">
                                ⇧R
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {lang === 'en'
                              ? 'Gentle rain, lightning & drifting leaves'
                              : 'Hafif yağmur, şimşek & uçuşan yapraklar'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 ${
                          isStormMode ? 'bg-sky-400 justify-end' : 'bg-slate-700 justify-start'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                      </span>
                    </button>

                    {/* Arcade Lab FX + Compact 2×3 Pill Grid (zero scroll even on landscape phones!) */}
                    <div
                      className={`rounded-xl border transition ${
                        arcadeSettings.enabled
                          ? 'bg-fuchsia-500/12 border-fuchsia-400/60'
                          : 'bg-slate-950/70 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 p-2">
                        <button
                          type="button"
                          onClick={() => {
                            dismissModesTip();
                            setArcadeSettings((prev) => {
                              const nextEnabled = !prev.enabled;
                              if (nextEnabled) setShowArcadeFxDetails(true);
                              return { ...prev, enabled: nextEnabled };
                            });
                          }}
                          className="flex-1 flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                        >
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              arcadeSettings.enabled
                                ? 'bg-fuchsia-500 text-white shadow'
                                : 'bg-fuchsia-500/15 text-fuchsia-300'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-[11.5px] text-slate-100 leading-tight">
                              <span>{lang === 'en' ? 'Arcade Lab FX' : 'Arcade Lab Efektleri'}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {lang === 'en'
                                ? 'Charge critters, puffs, sparks & audio'
                                : 'Karakterler, duman, kıvılcım ve ses'}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            dismissModesTip();
                            setArcadeSettings((prev) => {
                              const nextEnabled = !prev.enabled;
                              if (nextEnabled) setShowArcadeFxDetails(true);
                              return { ...prev, enabled: nextEnabled };
                            });
                          }}
                          className={`w-8 h-4.5 rounded-full p-0.5 flex items-center transition shrink-0 cursor-pointer ${
                            arcadeSettings.enabled
                              ? 'bg-fuchsia-500 justify-end'
                              : 'bg-slate-700 justify-start'
                          }`}
                          aria-label={lang === 'en' ? 'Toggle Arcade Lab FX' : 'Arcade efektlerini aç/kapat'}
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                        </button>
                      </div>

                      {/* Compact expand toggle when Arcade is OFF */}
                      {!arcadeSettings.enabled && (
                        <button
                          type="button"
                          onClick={() => setShowArcadeFxDetails((v) => !v)}
                          className="w-full px-2.5 py-1 border-t border-slate-800/80 flex items-center justify-between text-[10px] font-semibold text-fuchsia-300/90 hover:text-fuchsia-200 hover:bg-slate-800/40 transition cursor-pointer"
                        >
                          <span>
                            {lang === 'en' ? 'Customize 6 FX' : '6 Efekti Seç'}
                          </span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform ${
                              showArcadeFxDetails ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      )}

                      {(arcadeSettings.enabled || showArcadeFxDetails) && (
                        <div className="px-2 pb-2 pt-1.5 space-y-1.5 border-t border-slate-800/70">
                          <div className="grid grid-cols-2 gap-1.5">
                            {(
                              [
                                {
                                  key: 'critters',
                                  icon: '👷',
                                  en: 'Critters',
                                  tr: 'Karakterler',
                                },
                                {
                                  key: 'dustPuffs',
                                  icon: '☁️',
                                  en: 'Dust Puffs',
                                  tr: 'Duman',
                                },
                                {
                                  key: 'mosfetBirth',
                                  icon: '⚡',
                                  en: '+NMOS/PMOS',
                                  tr: '+NMOS/PMOS',
                                },
                                {
                                  key: 'shortSparks',
                                  icon: '🔥',
                                  en: 'Short Smoke',
                                  tr: 'Kısa Devre',
                                },
                                {
                                  key: 'celebrations',
                                  icon: '🎊',
                                  en: 'Confetti',
                                  tr: 'Konfeti',
                                },
                                {
                                  key: 'soundFx',
                                  icon: '🔊',
                                  en: 'Sound FX',
                                  tr: 'Ses Efekti',
                                },
                              ] as const
                            ).map((item) => {
                              const isOn = arcadeSettings.enabled && arcadeSettings[item.key];
                              return (
                                <button
                                  key={item.key}
                                  type="button"
                                  onClick={() => toggleArcadeOption(item.key)}
                                  className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-left transition cursor-pointer ${
                                    isOn
                                      ? 'bg-fuchsia-500/22 border-fuchsia-400/60 text-fuchsia-100 font-semibold'
                                      : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                                  }`}
                                >
                                  <span className="flex items-center gap-1 min-w-0 truncate text-[10.5px]">
                                    <span className="shrink-0">{item.icon}</span>
                                    <span className="truncate">{lang === 'en' ? item.en : item.tr}</span>
                                  </span>
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 transition ${
                                      isOn ? 'bg-fuchsia-400 shadow-[0_0_6px_#e879f9]' : 'bg-slate-700'
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setArcadeSettings({
                                    enabled: true,
                                    critters: true,
                                    dustPuffs: true,
                                    soundFx: true,
                                    mosfetBirth: true,
                                    shortSparks: true,
                                    celebrations: true,
                                  })
                                }
                                className="px-2 py-0.5 rounded-md bg-fuchsia-500/20 hover:bg-fuchsia-500/35 text-fuchsia-200 font-semibold transition cursor-pointer"
                              >
                                {lang === 'en' ? 'All On' : 'Hepsini Aç'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setArcadeSettings((prev) => ({ ...prev, enabled: false }))
                                }
                                className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold transition cursor-pointer"
                              >
                                {lang === 'en' ? 'All Off' : 'Hepsini Kapat'}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="pt-1.5 border-t border-slate-800 flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-slate-400 truncate">
                      {isMobileViewport
                        ? lang === 'en'
                          ? 'Mix Shannon, Da Vinci & Arcade freely'
                          : 'Shannon, Da Vinci ve Arcade birlikte çalışır'
                        : lang === 'en'
                        ? 'Z (Zen) · ⇧S (Shannon) · ⇧D (Da Vinci)'
                        : 'Z (Zen) · ⇧S (Shannon) · ⇧D (Da Vinci)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsModesMenuOpen(false)}
                      className="text-slate-200 hover:text-white font-semibold cursor-pointer shrink-0"
                    >
                      {lang === 'en' ? 'Done' : 'Tamam'}
                    </button>
                  </div>
                </div>
              </>
            );
          })()}

          {/* ==================== SHANNON SWITCH VIEW (1937) INTERACTIVE SWITCHBOARD HUD ==================== */}
          {isShannonMode && (() => {
            const vddRef = spiceOptions.vddVoltage ?? tech.defaultVdd ?? 1.8;
            const supplyVals = simResult.supplyVoltages
              ? Array.from(new Set(Object.values(simResult.supplyVoltages).map((v) => Number(v.toFixed(2))))).sort((a, b) => a - b)
              : [];
            const minSupplyRef = supplyVals.length > 0 ? Math.min(vddRef, ...supplyVals) : vddRef;
            const highThresh = minSupplyRef * 0.68;
            const lowThresh = minSupplyRef * 0.32;
            const vddLabel =
              supplyVals.length > 1
                ? supplyVals.map((v) => `${v}V`).join('·')
                : `${Number((supplyVals[0] ?? vddRef).toFixed(2))}V`;
            const vthNDisp = Math.abs(tech.models.nmos.vto).toFixed(2);
            const vthPDisp = Math.abs(tech.models.pmos.vto).toFixed(2);
            const pmosList = extraction.mosfets.filter((m) => m.type === 'pmos');
            const nmosList = extraction.mosfets.filter((m) => m.type === 'nmos');
            const pmosOn = pmosList.filter((m) => simResult.mosfetStates[m.id] === 'ON').length;
            const nmosOn = nmosList.filter((m) => simResult.mosfetStates[m.id] === 'ON').length;
            const passivesList = extraction.passives ?? [];
            const resCount = passivesList.filter((p) => p.kind === 'res').length;
            const capCount = passivesList.filter((p) => p.kind === 'cap').length;
            const hasDiodeConnectedMos = extraction.mosfets.some(
              (m) => m.gateNet === m.drainNet || m.gateNet === m.sourceNet
            );
            const isAnalogTopology = resCount > 0 || capCount > 0 || hasDiodeConnectedMos;

            let storyText = '';
            if (extraction.mosfets.length === 0 && (resCount > 0 || capCount > 0)) {
              storyText =
                lang === 'en'
                  ? `Solved ${resCount} resistor(s)${capCount > 0 ? ` & ${capCount} cap(s) (DC open)` : ''} — DC divider voltages shown live.`
                  : `${resCount} direnç${capCount > 0 ? ` ve ${capCount} kapasitör (DC açık)` : ''} çözüldü — DC düğüm gerilimleri canlı gösteriliyor.`;
            } else if (extraction.mosfets.length === 0) {
              storyText =
                lang === 'en'
                  ? 'No transistors detected yet — load CMOS Inverter or NAND2, or cross Poly over Diffusion.'
                  : 'Henüz transistör yok — CMOS Evirici / NAND2 seçin veya Poly + Difüzyon çizin.';
            } else if (pmosOn > 0 && nmosOn === 0) {
              storyText =
                lang === 'en'
                  ? `${pmosOn} PMOS switch closed (connected to VDD), NMOS open → Output pulled HIGH (1)!`
                  : `Üstteki ${pmosOn} PMOS anahtar iletimde (VDD bağlı), NMOS kesimde → Çıkış VDD (1)!`;
            } else if (nmosOn > 0 && pmosOn === 0) {
              storyText =
                lang === 'en'
                  ? `${nmosOn} NMOS switch closed (connected to GND), PMOS open → Output pulled LOW (0)!`
                  : `Alttaki ${nmosOn} NMOS anahtar iletimde (GND bağlı), PMOS kesimde → Çıkış GND (0)!`;
            } else if (pmosOn > 0 && nmosOn > 0) {
              storyText =
                lang === 'en'
                  ? `${pmosOn}/${pmosList.length} PMOS & ${nmosOn}/${nmosList.length} NMOS closed — trace the glowing series/parallel path!`
                  : `${pmosOn}/${pmosList.length} PMOS ve ${nmosOn}/${nmosList.length} NMOS iletimde — seri/paralel anahtar yolunu takip edin!`;
            } else {
              storyText =
                lang === 'en'
                  ? 'All switches are open — flip any input 0↔1 below or directly on the layout!'
                  : 'Tüm anahtarlar kesimde — aşağıdaki veya tuvaldeki girişleri 0↔1 değiştirin!';
            }

            return (
              <div
                className={`absolute ${
                  isMobileViewport
                    ? 'vlsi-bottom-above-dock'
                    : isZenMode
                    ? 'bottom-2.5'
                    : 'bottom-2'
                } left-1/2 -translate-x-1/2 z-20 w-max max-w-[calc(100%-16px)] rounded-xl bg-slate-950/92 border border-amber-400/45 shadow-[0_10px_32px_rgba(0,0,0,0.55),0_0_20px_rgba(251,191,36,0.16)] backdrop-blur-xl px-2 sm:px-2.5 py-1 sm:py-1.5 text-slate-100 vlsi-dock-in`}
              >
                <div className="flex items-center justify-between gap-2 flex-nowrap overflow-x-auto vlsi-no-scrollbar">
                  {/* Left: Compact Brand Badge + Interactive Input Toggle Pills */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex items-center gap-1.5 pr-2 border-r border-slate-700/80">
                      <span className="w-5 h-5 rounded-md bg-gradient-to-br from-amber-400 to-emerald-500 text-slate-950 flex items-center justify-center shadow shrink-0">
                        <ToggleRight className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-[10.5px] font-extrabold tracking-wide text-amber-300 whitespace-nowrap">
                        SHANNON
                      </span>
                      <button
                        type="button"
                        data-testid="shannon-story-btn"
                        onClick={() => setIsShannonStoryOpen(true)}
                        className="px-1.5 py-0.5 rounded bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/50 text-[9.5px] font-mono font-bold text-amber-200 whitespace-nowrap transition cursor-pointer"
                        title={
                          lang === 'en'
                            ? 'Why “Shannon (1937)”? View Claude Shannon’s story & live Boolean switching equation'
                            : 'Neden “Shannon (1937)”? Claude Shannon’ın hikayesi ve canlı Boole anahtarlama denklemi'
                        }
                      >
                        ⓘ 1937
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsTechModalOpen(true)}
                        className="px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-600/70 text-[9.5px] font-mono font-bold text-emerald-300 whitespace-nowrap transition"
                        title={`${tech.name} · VDD=${vddLabel} · Vthn=${vthNDisp}V · |Vthp|=${vthPDisp}V (${
                          lang === 'en' ? 'Click to switch PDK / VDD' : 'PDK / VDD değiştirmek için tıklayın'
                        })`}
                      >
                        {vddLabel}
                      </button>
                    </div>

                    {shannonNets.inputNets.length > 0 ? (
                      <div className="flex items-center gap-1">
                        {shannonNets.inputNets.slice(0, 6).map((netName) => {
                          const isHigh = Boolean(effectiveSimInputMap[netName]);
                          return (
                            <button
                              key={netName}
                              type="button"
                              onClick={() => handleToggleSimInput(netName)}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-mono font-extrabold transition-all active:scale-95 whitespace-nowrap ${
                                isHigh
                                  ? 'bg-amber-400/20 border-amber-400 text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.28)] hover:bg-amber-400/30'
                                  : 'bg-sky-500/15 border-sky-400/75 text-sky-200 shadow-[0_0_8px_rgba(56,189,248,0.2)] hover:bg-sky-500/25'
                              }`}
                              title={
                                lang === 'en'
                                  ? `Click to toggle ${netName} between 0 and 1`
                                  : `${netName} girişini 0 ↔ 1 değiştirmek için tıklayın`
                              }
                            >
                              <span>{netName}</span>
                              <span
                                className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-full text-[9.5px] font-black ${
                                  isHigh
                                    ? 'bg-amber-400 text-slate-950'
                                    : 'bg-sky-400 text-slate-950'
                                }`}
                              >
                                {isHigh ? '1' : '0'}
                              </span>
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setShannonAutoPlay((v) => !v)}
                          className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-bold transition whitespace-nowrap ${
                            shannonAutoPlay
                              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(52,211,153,0.3)]'
                              : 'bg-slate-800/90 hover:bg-slate-700 border-slate-600/80 text-slate-200'
                          }`}
                          title={
                            lang === 'en'
                              ? 'Auto-cycle all input combinations (Truth Table Animation)'
                              : 'Tüm giriş kombinasyonlarını otomatik sırayla oynat (Doğruluk Tablosu)'
                          }
                        >
                          {shannonAutoPlay ? (
                            <Pause className="w-3 h-3 text-emerald-300" />
                          ) : (
                            <Play className="w-3 h-3 text-emerald-300" />
                          )}
                          <span className="hidden sm:inline">
                            {shannonAutoPlay
                              ? lang === 'en'
                                ? 'Pause'
                                : 'Durdur'
                              : lang === 'en'
                              ? 'Auto'
                              : 'Oto'}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10.5px] text-slate-400 italic whitespace-nowrap">
                        {isAnalogTopology
                          ? lang === 'en'
                            ? 'DC Bias / Passive Network'
                            : 'DC Öngerilim / Pasif Ağ'
                          : lang === 'en'
                          ? 'No input ports'
                          : 'Giriş portu yok'}
                      </span>
                    )}
                  </div>

                  {/* Right: Output Logic LEDs + Exit Button */}
                  <div className="flex items-center gap-1 shrink-0">
                    {shannonNets.outputNets.slice(0, 4).map((outNet) => {
                      const v = simResult.nodeVoltages[outNet];
                      const nodeKind = simResult.nodeKinds?.[outNet];
                      const state =
                        v === undefined
                          ? 'FLOAT'
                          : v >= highThresh
                          ? 'HIGH'
                          : v <= lowThresh
                          ? 'LOW'
                          : nodeKind === 'analog'
                          ? 'ANALOG'
                          : nodeKind === 'contend'
                          ? 'CONTEND'
                          : 'FLOAT';
                      const badgeCls =
                        state === 'HIGH'
                          ? 'bg-amber-400/20 border-amber-400 text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.3)]'
                          : state === 'LOW'
                          ? 'bg-sky-500/15 border-sky-400 text-sky-200 shadow-[0_0_8px_rgba(56,189,248,0.22)]'
                          : state === 'ANALOG'
                          ? 'bg-purple-500/20 border-purple-400 text-purple-200 shadow-[0_0_8px_rgba(192,132,252,0.25)]'
                          : state === 'CONTEND'
                          ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                          : 'bg-slate-800 border-slate-600 text-slate-300';
                      const dotCls =
                        state === 'HIGH'
                          ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                          : state === 'LOW'
                          ? 'bg-sky-400 shadow-[0_0_8px_#38bdf8]'
                          : state === 'ANALOG'
                          ? 'bg-purple-400 shadow-[0_0_8px_#c084fc]'
                          : state === 'CONTEND'
                          ? 'bg-rose-400'
                          : 'bg-slate-500';
                      const valLabel =
                        state === 'HIGH'
                          ? simResult.isMultiVdd && v !== undefined
                            ? `${Number(v.toFixed(2))}V`
                            : '1'
                          : state === 'LOW'
                          ? '0'
                          : state === 'ANALOG' && v !== undefined
                          ? `${v.toFixed(2)}V`
                          : state === 'CONTEND'
                          ? '!'
                          : 'Z';
                      return (
                        <div
                          key={outNet}
                          className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-mono font-extrabold whitespace-nowrap ${badgeCls}`}
                          title={`${outNet}: ${v !== undefined ? `${v.toFixed(2)}V` : 'Z'}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
                          <span>
                            {outNet}={valLabel}
                          </span>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setIsShannonMode(false)}
                      className="ml-0.5 p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition"
                      title={lang === 'en' ? 'Exit Shannon View (Shift+S)' : 'Shannon Görünümünden Çık (Shift+S)'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Bottom row: Slim 1-line live explanation + compact legend (hidden on tiny landscape phones to preserve canvas height) */}
                {!isLandscapePhone && (
                  <div className="mt-1 pt-1 border-t border-slate-800/90 flex items-center justify-between gap-2.5 text-[10px]">
                    <span className="text-slate-200 font-medium truncate max-w-[260px] sm:max-w-[360px] xl:max-w-[480px]" title={storyText}>
                      {storyText}
                    </span>
                    <div className="hidden md:flex items-center gap-2 text-[9.5px] font-mono text-slate-400 shrink-0">
                      <span>
                        <span className="text-amber-300 font-bold">○P</span>:0→ON
                      </span>
                      <span>
                        <span className="text-emerald-300 font-bold">●N</span>:1→ON
                      </span>
                    </div>
                  </div>
                )}

                {/* Honest Educational Notice whenever analog/passive topologies (R, C, Current Mirror, Op-Amp) are present */}
                {isAnalogTopology && (
                  <div className="mt-1 pt-1 border-t border-purple-500/25 flex items-center justify-between gap-2 text-[10px] text-purple-200/95">
                    <span className="flex items-center gap-1.5 truncate max-w-[430px] xl:max-w-[540px]">
                      <AlertTriangle className="w-3 h-3 text-purple-300 shrink-0" />
                      <span className="truncate">
                        {lang === 'en'
                          ? 'Analog / passive circuit — simplified DC switch view; use SPICE for bias, gain & AC.'
                          : 'Analog / pasif devre — basitleştirilmiş DC görünüm; bias, kazanç ve AC için SPICE açın.'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRightTab('sim');
                        if (isMobileViewport) {
                          setIsMobileInspectorOpen(true);
                        } else {
                          setIsZenMode(false);
                          setIsRightPanelOpen(true);
                        }
                      }}
                      className="px-2 py-0.5 rounded-md bg-purple-500/25 hover:bg-purple-500/40 border border-purple-400/50 text-purple-100 font-bold whitespace-nowrap transition shrink-0"
                    >
                      {lang === 'en' ? 'Open SPICE' : "SPICE'ı Aç"}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ==================== ARTISAN ZEN MODE FLOATING HUD (SILICON ATELIER REVEAL) ==================== */}
          {isZenMode && zenEntrySeq > 0 && (
            <React.Fragment key={`zen-atelier-${zenEntrySeq}`}>
              {/* Soft studio spotlight & frosted edge vignette breath */}
              <div
                aria-hidden="true"
                className="zen-breath-overlay pointer-events-none absolute inset-0 z-10"
              />
              {/* Gossamer ink-mist "Z E N · Silicon Atelier" whisper — evaporates cleanly, hidden when Shannon HUD owns bottom center */}
              {!isShannonMode && (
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
              )}
            </React.Fragment>
          )}

          {/* Mobile/Compact Top-Left Studio Pill (Circuit Switcher + Layers Sheet + SPICE/Sim Drawer — works in Portrait & Landscape!) */}
          {isMobileViewport && !placingCell && (
          <div
            aria-hidden={!isZenMode}
            className={`absolute vlsi-top-safe left-2 z-20 flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-slate-900/90 border border-slate-700/65 shadow-2xl backdrop-blur-md max-w-[calc(100vw-118px)] zen-hud-item ${
              isZenMode
                ? 'zen-hud-enter-1 opacity-100 translate-y-0 translate-x-0 scale-100 pointer-events-auto'
                : 'zen-hud-leave opacity-0 -translate-y-4 -translate-x-2 scale-95 pointer-events-none'
            }`}
          >
                <select
                  value={currentExampleId}
                  onChange={(e) => handleLoadExample(e.target.value)}
                  aria-label={lang === 'en' ? 'Select circuit preset' : 'Devre örneği seç'}
                  className="bg-transparent text-[11px] font-semibold text-slate-100 pl-1.5 pr-0.5 py-1 min-h-[30px] min-w-0 flex-1 max-w-[96px] sm:max-w-[148px] truncate rounded-full focus-visible:ring-2 focus-visible:ring-sky-400"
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
                <button
                  type="button"
                  onClick={handleNewBlankCircuit}
                  title={lang === 'en' ? 'New Blank Circuit' : 'Yeni Boş Devre'}
                  aria-label={lang === 'en' ? 'New Blank Circuit' : 'Yeni Boş Devre'}
                  className="min-w-[30px] min-h-[30px] inline-flex items-center justify-center rounded-full text-emerald-300 hover:text-white hover:bg-slate-800/90 transition shrink-0"
                >
                  <FilePlus2 className="w-4 h-4" />
                </button>
                <div className="w-px h-3.5 bg-slate-700/80 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsMobileInspectorOpen(false);
                    setIsMobileLayersOpen((v) => !v);
                  }}
                  title={lang === 'en' ? 'Layers & Active PDK' : 'Katmanlar & Aktif PDK'}
                  aria-label={lang === 'en' ? 'Layers & Active PDK' : 'Katmanlar & Aktif PDK'}
                  aria-expanded={isMobileLayersOpen}
                  className={`min-w-[30px] min-h-[30px] inline-flex items-center justify-center rounded-full transition shrink-0 ${
                    isMobileLayersOpen
                      ? 'bg-sky-600 text-white'
                      : 'text-sky-300 hover:text-white hover:bg-slate-800/90'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsMobileLayersOpen(false);
                    if (!isMobileInspectorOpen) {
                      setRightTab('sim');
                    }
                    setIsMobileInspectorOpen((v) => !v);
                  }}
                  title={lang === 'en' ? 'SPICE Simulator / LVS / DRC' : 'SPICE Simülatör / LVS / DRC'}
                  aria-expanded={isMobileInspectorOpen}
                  className={`flex items-center gap-1 px-2.5 min-h-[30px] rounded-full text-[11px] font-bold transition shrink-0 ${
                    isMobileInspectorOpen
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800/90 text-slate-100 hover:text-white'
                  }`}
                >
                  <Activity className={`w-3.5 h-3.5 ${isMobileInspectorOpen ? 'text-slate-950' : 'text-emerald-400'}`} />
                  <span>SPICE</span>
                </button>
              </div>
              )}

              {/* Left-Edge Tactile Artist Paint Swatch Beads (Core CMOS by default + subtle toggle for Secondary/Custom PDK masks!) */}
              <div
                aria-hidden={!isZenMode}
                className={`absolute left-1.5 sm:left-3.5 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-1.5 py-2 sm:py-2.5 pb-2.5 px-1.5 rounded-full bg-slate-900/75 sm:bg-slate-900/55 hover:bg-slate-900/90 border border-slate-700/45 shadow-2xl backdrop-blur-md ${
                  isLandscapePhone
                    ? 'max-h-[48dvh]'
                    : isMobileViewport
                    ? isSpiceReplayActive
                      ? 'max-h-[46dvh]'
                      : 'max-h-[60dvh]'
                    : 'max-h-[82dvh]'
                } overflow-y-auto vlsi-no-scrollbar zen-hud-item ${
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
                    const isSolo = soloLayerId === lid;
                    const isVis = visibleLayers[lid] !== false;
                    const animateBloom = isZenMode && zenEntrySeq > 0;
                    return (
                      <button
                        key={animateBloom ? `${lid}-z${zenEntrySeq}` : lid}
                        type="button"
                        onClick={(e) => {
                          if (e.altKey) {
                            handleSoloLayer(lid);
                            return;
                          }
                          setActiveLayer(lid);
                          if (activeTool === 'select' || activeTool === 'erase') {
                            setActiveTool('draw');
                          }
                        }}
                        onDoubleClick={() => handleSoloLayer(lid)}
                        aria-label={getLayerDisplayName(lDef, lang)}
                        aria-pressed={isAct}
                        title={`${getLayerDisplayName(lDef, lang)}${lDef.pdkLayerName ? ` (${lDef.pdkLayerName})` : ''}${lDef.shortcut ? ` [${lDef.shortcut.toUpperCase()}]` : ''} · ${lang === 'en' ? 'Double-click: Solo layer' : 'Çift tık: Sadece bu katman'}`}
                        className={`group relative w-7 h-7 sm:w-5 sm:h-5 shrink-0 rounded-full inline-flex items-center justify-center transition-transform duration-150 ${
                          animateBloom ? 'zen-bead-bloom' : ''
                        }`}
                        style={
                          animateBloom
                            ? { animationDelay: `${250 + Math.min(idx, 20) * 24}ms` }
                            : undefined
                        }
                      >
                        <span
                          className={`block w-4 h-4 sm:w-3.5 sm:h-3.5 rounded-full border border-slate-500/45 transition-all duration-150 ${
                            isSolo
                              ? 'scale-125 ring-2 ring-amber-400 border-transparent shadow-lg'
                              : isAct
                              ? 'scale-125 ring-2 ring-slate-100 border-transparent shadow-lg'
                              : isVis
                              ? 'opacity-85 group-hover:opacity-100 group-hover:scale-110'
                              : 'opacity-25 group-hover:opacity-75'
                          }`}
                          style={{
                            backgroundColor: lDef.color,
                            boxShadow: isAct ? `0 0 10px ${lDef.color}` : undefined,
                          }}
                        />
                      </button>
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
                        aria-label={
                          showExtras
                            ? lang === 'en'
                              ? 'Hide Secondary & Custom PDK Masks'
                              : 'İkincil & Özel PDK Maskelerini Gizle'
                            : lang === 'en'
                            ? `Show Device, Analog & Custom PDK Masks (+${extraBeads.length})`
                            : `Cihaz, Analog & Özel PDK Maskelerini Göster (+${extraBeads.length})`
                        }
                        title={
                          showExtras
                            ? lang === 'en'
                              ? 'Hide Secondary & Custom PDK Masks'
                              : 'İkincil & Özel PDK Maskelerini Gizle'
                            : lang === 'en'
                            ? `Show Device, Analog & Custom PDK Masks (+${extraBeads.length})`
                            : `Cihaz, Analog & Özel PDK Maskelerini Göster (+${extraBeads.length})`
                        }
                        className="w-7 h-7 sm:w-5 sm:h-5 shrink-0 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-slate-600/80 text-slate-300 hover:text-white flex items-center justify-center text-xs font-bold transition"
                      >
                        {showExtras ? '−' : '+'}
                      </button>
                    </>
                  );
                })()}
              </div>

              {/* Minimalist Tool Dock: Safe-area Bottom-Center thumb bar on Mobile/Compact, Top-Center whisper bar on Desktop
                  (Auto-hides cleanly on mobile while Replay SPICE on Silicon HUD owns the bottom slot -> zero overlap!) */}
              <div
                aria-hidden={!isZenMode || (isMobileViewport && isSpiceReplayActive)}
                className={`absolute ${
                  isMobileViewport
                    ? 'vlsi-bottom-dock max-w-[calc(100vw-14px)] overflow-x-auto vlsi-no-scrollbar'
                    : 'top-3.5 max-w-[94vw]'
                } left-1/2 -translate-x-1/2 z-20 flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-2 py-1.5 rounded-full bg-slate-900/90 sm:bg-slate-900/60 hover:bg-slate-900/95 border border-slate-700/60 shadow-2xl backdrop-blur-md zen-hud-item ${
                  isZenMode && !(isMobileViewport && isSpiceReplayActive)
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
                      className={`${mobile ? 'inline-flex' : 'hidden sm:inline-flex'} min-w-[34px] min-h-[36px] sm:min-w-0 sm:min-h-0 items-center justify-center p-2 sm:p-1.5 rounded-full transition ${
                        on
                          ? 'bg-sky-600 text-white shadow'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                      }`}
                    >
                      <Icon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                  );
                })}

                <button
                  type="button"
                  data-testid="dock-pdk-insert-btn"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsModesMenuOpen(false);
                    setIsPdkMenuOpen((v) => !v);
                  }}
                  title={
                    lang === 'en'
                      ? 'Add PDK Device (NMOS, PMOS, High-R Resistor, MIM/MOM Cap, Tap — Shortcut: A)'
                      : 'PDK Elemanı Ekle (NMOS, PMOS, Direnç, MIM/MOM Kapasitör, Tap — Kısayol: A)'
                  }
                  className={`inline-flex items-center justify-center gap-1 min-w-[34px] min-h-[36px] sm:min-w-0 sm:min-h-0 p-2 sm:px-2 sm:py-1 rounded-full transition cursor-pointer ${
                    isPdkMenuOpen || placingCell
                      ? 'bg-sky-600 text-white shadow'
                      : 'bg-sky-600/20 text-sky-200 hover:bg-sky-600 hover:text-white border border-sky-400/45'
                  }`}
                >
                  <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span className="hidden sm:inline text-[10.5px] font-bold">PDK</span>
                </button>

                <div className="w-px h-4 bg-slate-700/70 mx-0.5" />

                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={past.length === 0}
                  title={lang === 'en' ? 'Undo (Ctrl+Z)' : 'Geri Al (Ctrl+Z)'}
                  className="min-w-[34px] min-h-[36px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center p-2 sm:p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 disabled:opacity-25 transition"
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
                  data-testid="zen-modes-menu-btn"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissModesTip();
                    setIs3DMenuOpen(false);
                    setIsFabMenuOpen(false);
                    setIsFileMenuOpen(false);
                    setIsBuildMenuOpen(false);
                    setIsModesMenuOpen((v) => !v);
                  }}
                  title={
                    lang === 'en'
                      ? 'Lab Modes — Zen, Shannon, Da Vinci, Neon Grid, Storm & Leaves, Arcade FX'
                      : 'Stüdyo Modları — Zen, Shannon, Da Vinci, Neon Izgara, Yağmur & Fırtına, Arcade FX'
                  }
                  className={`flex items-center justify-center gap-1 min-w-[34px] min-h-[36px] sm:min-w-0 sm:min-h-0 px-2 py-1.5 sm:px-2 sm:py-1 rounded-full transition ${
                    isModesMenuOpen ||
                    isAnalogSenseMode ||
                    isShannonMode ||
                    isDaVinciMode ||
                    isNeonGridMode ||
                    isStormMode ||
                    arcadeSettings.enabled
                      ? 'bg-sky-700 text-white ring-1 ring-sky-400/65 shadow'
                      : isMobileViewport && showModesTip && !isWelcomeOpen && !isAnyModalOpen
                      ? 'bg-sky-700/45 text-white ring-2 ring-sky-400/80 animate-pulse'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                  }`}
                >
                  <Sparkles
                    className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${
                      isNeonGridMode
                        ? 'text-cyan-300'
                        : isStormMode
                        ? 'text-sky-300'
                        : arcadeSettings.enabled
                        ? 'text-fuchsia-300'
                        : isDaVinciMode
                        ? 'text-amber-200'
                        : isShannonMode
                        ? 'text-amber-300'
                        : 'text-indigo-300'
                    }`}
                  />
                  <span className="hidden sm:inline text-[10.5px] font-semibold">
                    {lang === 'en' ? 'Modes' : 'Modlar'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setFitRequestKey((k) => k + 1)}
                  title={lang === 'en' ? 'Fit Canvas (F)' : 'Tuvale Sığdır (F)'}
                  className="min-w-[34px] min-h-[36px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center p-2 sm:p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 transition"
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
                  className="min-w-[34px] min-h-[36px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center p-2 sm:p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800/80 transition"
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

              {/* Top-Right Quiet Whisper Status & Menu/Exit Pill (hidden on mobile while placing so Placing bar has full width) */}
              <div
                aria-hidden={!isZenMode}
                className={`${placingCell && isMobileViewport ? 'hidden' : 'flex'} absolute vlsi-top-safe right-2 sm:top-3.5 sm:right-3.5 z-20 items-center gap-1 sm:gap-2 px-1.5 sm:px-2.5 py-1 rounded-full bg-slate-900/90 sm:bg-slate-900/50 hover:bg-slate-900/90 border border-slate-700/60 sm:border-slate-700/45 shadow-xl backdrop-blur-md text-[11px] text-slate-300 zen-hud-item ${
                  isZenMode
                    ? 'zen-hud-enter-3 opacity-95 sm:opacity-60 hover:opacity-100 translate-y-0 translate-x-0 scale-100 pointer-events-auto'
                    : 'zen-hud-leave opacity-0 -translate-y-4 translate-x-3 scale-95 pointer-events-none'
                }`}
              >
                <span
                  className="hidden sm:block w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: tech.layers[activeLayer]?.color }}
                  title={getLayerDisplayName(tech.layers[activeLayer], lang)}
                />
                <span className="font-medium text-slate-200 max-w-[110px] truncate hidden md:inline">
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
                      setIsMobileMenuOpen(false);
                      setIsMobileLayersOpen(false);
                      setIsMobileInspectorOpen(true);
                    } else {
                      setIsZenMode(false);
                      setIsRightPanelOpen(true);
                    }
                  }}
                  aria-label={
                    extraction.drcViolations.length === 0
                      ? 'DRC: 0'
                      : `DRC: ${extraction.drcViolations.length}`
                  }
                  className="min-w-[28px] min-h-[30px] inline-flex items-center justify-center rounded-full hover:bg-slate-800 transition"
                  title={
                    extraction.drcViolations.length === 0
                      ? 'DRC: 0'
                      : `DRC: ${extraction.drcViolations.length}`
                  }
                >
                  <span
                    className={`block w-2.5 h-2.5 rounded-full shrink-0 ${
                      extraction.drcViolations.length === 0 &&
                      signoffHardErrorCount === 0 &&
                      lvsReport.status !== 'fail'
                        ? signoffWarnCount > 0
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                        : 'bg-rose-400 animate-pulse'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isMobileViewport) {
                      setIsMobileInspectorOpen(false);
                      setIsMobileLayersOpen(false);
                      setIsModesMenuOpen(false);
                      setIsMobileMenuOpen((v) => !v);
                    } else {
                      setIsMobileInspectorOpen(false);
                      setIsZenMode(false);
                    }
                  }}
                  aria-expanded={isMobileViewport ? isMobileMenuOpen : undefined}
                  className="flex items-center gap-1 pl-1.5 pr-1 min-h-[30px] border-l border-slate-700/70 text-slate-100 hover:text-white font-semibold transition"
                  title={
                    isMobileViewport
                      ? lang === 'en'
                        ? 'Open Compact Studio Menu'
                        : 'Kompakt Stüdyo Menüsü'
                      : lang === 'en'
                      ? 'Exit Zen Mode (Z)'
                      : 'Zen Modundan Çık (Z)'
                  }
                >
                  {isMobileViewport ? (
                    <>
                      <Menu className="w-3.5 h-3.5 text-sky-300" />
                      <span>{lang === 'en' ? 'Menu' : 'Menü'}</span>
                    </>
                  ) : (
                    <>
                      <Minimize2 className="w-3 h-3 text-indigo-300" />
                      <span>{lang === 'en' ? 'Exit' : 'Çık'}</span>
                    </>
                  )}
                </button>
              </div>

          {/* ==================== COMPACT MOBILE QUICK MENU SHEET (Never covers whole screen!) ==================== */}
          {isMobileViewport && isMobileMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]"
                onClick={() => setIsMobileMenuOpen(false)}
              />
              <div className="fixed top-12 right-2 z-50 w-[min(308px,calc(100vw-16px))] max-h-[78dvh] overflow-y-auto rounded-xl bg-slate-900/96 border border-slate-700/90 shadow-2xl backdrop-blur-xl p-3 space-y-3 text-xs text-slate-100 vlsi-popover-in">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-sky-700 border border-sky-500/40 flex items-center justify-center shrink-0">
                      <Cpu className="w-3.5 h-3.5 text-white" />
                    </div>
                    <div className="truncate">
                      <div className="font-bold text-white leading-tight">
                        VLSI Studio <span className="text-[10px] font-mono text-fuchsia-300">v{APP_VERSION}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {tech.name} · 1λ={Math.round(tech.lambdaUm * 1000)}nm
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
                    aria-label="Close Menu"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Live Health Strip */}
                <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setRightTab('circuit');
                      setCircuitSubTab('mosfets');
                      setIsMobileInspectorOpen(true);
                    }}
                    className="py-1.5 px-1 rounded-lg bg-slate-950/90 border border-slate-800 text-emerald-300 font-bold"
                  >
                    {extraction.mosfets.length} MOS
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setRightTab('drc');
                      setIsMobileInspectorOpen(true);
                    }}
                    className={`py-1.5 px-1 rounded-lg border font-bold ${
                      extraction.drcViolations.length === 0
                        ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-950/50 border-rose-500/50 text-rose-300'
                    }`}
                  >
                    DRC: {extraction.drcViolations.length}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setRightTab('lvs');
                      setIsMobileInspectorOpen(true);
                    }}
                    className={`py-1.5 px-1 rounded-lg border font-bold ${
                      lvsReport.status === 'pass'
                        ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                        : lvsReport.status === 'fail'
                        ? 'bg-rose-950/50 border-rose-500/50 text-rose-300'
                        : 'bg-slate-950/90 border-slate-800 text-slate-300'
                    }`}
                  >
                    LVS: {lvsReport.status === 'pass' ? 'OK' : lvsReport.status === 'fail' ? 'ERR' : '—'}
                  </button>
                </div>

                {/* Primary Labs & Simulation */}
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {lang === 'en' ? 'Simulation & Views' : 'Simülasyon & Görünümler'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setRightTab('sim');
                        setMobileInspectorExpanded(true);
                        setIsMobileInspectorOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-200 font-bold text-left"
                    >
                      <Activity className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>SPICE Sim</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsSchematicEditorOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-200 font-semibold text-left"
                    >
                      <Waypoints className="w-4 h-4 text-slate-300 shrink-0" />
                      <span>{lang === 'en' ? 'Schematic' : 'Şema'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIs3DModalOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-sky-200 font-semibold text-left"
                    >
                      <Box className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>{lang === 'en' ? '3D Silicon' : '3B Silikon'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="mobile-menu-explorer-3d-btn"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        handleOpenSiliconWalk();
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-cyan-950/65 border border-cyan-500/45 text-cyan-200 font-semibold text-left"
                    >
                      <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>{lang === 'en' ? 'Explorer 3D' : 'Keşif 3B'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsFabProcessOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-amber-950/60 border border-amber-500/45 text-amber-200 font-semibold text-left"
                    >
                      <Factory className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>{lang === 'en' ? 'Fab Anim.' : 'Fabrika'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsLithoSimOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-fuchsia-950/60 border border-fuchsia-500/45 text-fuchsia-200 font-semibold text-left"
                    >
                      <Sun className="w-4 h-4 text-fuchsia-400 shrink-0" />
                      <span>{lang === 'en' ? 'Litho & OPC' : 'Litografi'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsMicroscopeOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-emerald-950/60 border border-emerald-500/45 text-emerald-200 font-semibold text-left"
                    >
                      <Microscope className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{lang === 'en' ? 'FIB-SEM' : 'Mikroskop'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsFullChipModalOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-amber-200 font-semibold text-left"
                    >
                      <Cpu className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>{lang === 'en' ? 'IC Package' : 'Çip Paketi'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setTextbookViewMode('modal');
                        setIsTextbookOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 font-semibold text-left"
                    >
                      <BookOpen className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{lang === 'en' ? 'VLSI 101' : 'Ders Kitabı'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setActiveTool('cut');
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-cyan-200 font-semibold text-left"
                    >
                      <Scissors className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>{lang === 'en' ? '2D Cut' : '2B Kesit'}</span>
                    </button>
                  </div>
                </div>

                {/* Design & Generators */}
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {lang === 'en' ? 'Design & Generators' : 'Tasarım & Üreticiler'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="mobile-menu-projects-btn"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsProjectsModalOpen(true);
                      }}
                      className="col-span-2 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-100 hover:bg-slate-700/90 font-semibold text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Database className="w-4 h-4 text-sky-400 shrink-0" />
                        <span className="truncate">
                          {lang === 'en' ? 'My Projects & Auto-Save' : 'Projelerim & Otomatik Kayıt'}
                        </span>
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[11px] text-sky-300 tabular-nums shrink-0">
                        {workspaceProjects.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="mobile-menu-guide-btn"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsWorkflowGuideOpen((v) => !v);
                      }}
                      className={`col-span-2 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border font-semibold text-left cursor-pointer ${
                        isWorkflowGuideOpen
                          ? 'bg-sky-700 border-sky-500 text-white'
                          : 'bg-slate-800/90 border-slate-700 text-slate-100 hover:bg-slate-700/90'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Compass className={`w-4 h-4 shrink-0 ${isWorkflowGuideOpen ? 'text-white' : 'text-sky-400'}`} />
                        <span>{lang === 'en' ? 'Workflow Guides (Step-by-Step)' : 'Adım Adım Rehberler'}</span>
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 opacity-75 shrink-0" />
                    </button>
                    <button
                      type="button"
                      data-testid="mobile-menu-rtl-btn"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setRtlEditTargetCellId(null);
                        setIsRtlSynthModalOpen(true);
                      }}
                      className={`col-span-2 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border font-semibold text-left cursor-pointer ${
                        isRtlSynthModalOpen
                          ? 'bg-emerald-700 border-emerald-500 text-white'
                          : 'bg-slate-800/90 border-slate-700 text-slate-100 hover:bg-slate-700/90'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Cpu className={`w-4 h-4 shrink-0 ${isRtlSynthModalOpen ? 'text-white' : 'text-emerald-400'}`} />
                        <span>{lang === 'en' ? 'Verilog RTL → GDSII Studio' : 'Verilog RTL → GDSII Stüdyosu'}</span>
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 opacity-75 shrink-0" />
                    </button>
                    <button
                      type="button"
                      data-testid="mobile-menu-pdk-insert-btn"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsPdkMenuOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold text-left"
                    >
                      <Plus className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>{lang === 'en' ? 'PDK Devices' : 'PDK Ekle'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsMobileLayersOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold text-left"
                    >
                      <Layers className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>{lang === 'en' ? 'Layers & PDK' : 'Katman & PDK'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsPCellModalOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-fuchsia-200 font-semibold text-left"
                    >
                      <Sparkles className="w-4 h-4 text-fuchsia-400 shrink-0" />
                      <span>PCells</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsSubcircuitModalOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-cyan-200 font-semibold text-left"
                    >
                      <Boxes className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>{lang === 'en' ? 'Subcells' : 'Alt Hücreler'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsRtlSynthModalOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-teal-200 font-semibold text-left"
                    >
                      <Wand2 className="w-4 h-4 text-teal-400 shrink-0" />
                      <span>RTL→GDS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsSchematicEditorOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-amber-200 font-semibold text-left"
                    >
                      <FileCode2 className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>{lang === 'en' ? 'Sch Editor' : 'Şema Çiz'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsTechModalOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-200 font-semibold text-left"
                    >
                      <Sliders className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>{lang === 'en' ? 'Tech / DRC' : 'PDK / DRC'}</span>
                    </button>
                  </div>
                </div>

                {/* File, Export & Preferences */}
                <div className="pt-2 border-t border-slate-800 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      handleNewBlankCircuit();
                    }}
                    className="col-span-2 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/45 text-emerald-200 font-bold"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{lang === 'en' ? 'New Blank Circuit' : 'Yeni Boş Devre'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 font-semibold"
                  >
                    <Upload className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{lang === 'en' ? 'Open File' : 'Dosya Aç'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      void handleExportGds(false);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-emerald-300 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Export GDS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsSettingsOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 font-semibold"
                  >
                    <Settings className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{lang === 'en' ? 'Settings' : 'Ayarlar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang((prev) => (prev === 'en' ? 'tr' : 'en'))}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sky-300 font-bold"
                  >
                    <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{lang === 'en' ? 'Türkçe (TR)' : 'English (EN)'}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* ==================== COMPACT MOBILE LAYERS & ACTIVE PDK DRAWER ==================== */}
          {isMobileViewport && isMobileLayersOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]"
                onClick={() => setIsMobileLayersOpen(false)}
              />
              <div className="fixed inset-y-0 left-0 z-50 w-[min(290px,82vw)] bg-slate-900 border-r border-slate-700 flex flex-col shadow-2xl vlsi-safe-bottom">
                <div className="px-3 py-2.5 border-b border-slate-800 bg-slate-950/90 flex items-center justify-between gap-2 shrink-0">
                  <span className="text-xs font-bold text-sky-300 flex items-center gap-1.5 min-w-0 truncate">
                    <Layers className="w-4 h-4 shrink-0" />
                    <span className="truncate">{lang === 'en' ? 'Layers & Active PDK' : 'Katmanlar & Aktif PDK'}</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {hasHiddenLayers && (
                      <button
                        type="button"
                        onClick={handleShowAllLayers}
                        className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[10.5px] font-bold"
                      >
                        {lang === 'en' ? 'Show All' : 'Tümü'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsMobileLayersOpen(false)}
                      className="p-1.5 rounded-lg bg-slate-800 text-slate-200"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="p-2.5 border-b border-slate-800 bg-slate-950/50 space-y-1.5 shrink-0">
                  <select
                    value={TECH_PRESETS.some((p) => p.id === tech.id) ? tech.id : 'custom'}
                    onChange={(e) => {
                      const found = TECH_PRESETS.find((p) => p.id === e.target.value);
                      if (found) handleSelectTech(found);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-sky-200 font-semibold"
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
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span>1λ={Math.round(tech.lambdaUm * 1000)}nm</span>
                    <span className="text-emerald-400">VDD={spiceOptions.vddVoltage}V</span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileLayersOpen(false);
                        setIsTechModalOpen(true);
                      }}
                      className="text-sky-300 underline font-sans font-semibold"
                    >
                      {lang === 'en' ? 'Edit PDK' : 'PDK Düzenle'}
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                  {getActiveLayersForTech(tech).map((lid) => {
                    const l = getLayerDefSafe(tech, lid);
                    const isSel = activeLayer === lid;
                    const isVis = visibleLayers[lid] !== false;
                    return (
                      <div
                        key={lid}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSel}
                        onClick={() => {
                          setActiveLayer(lid);
                          if (activeTool === 'select' || activeTool === 'erase') {
                            setActiveTool('draw');
                          }
                          setIsMobileLayersOpen(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            setActiveLayer(lid);
                            if (activeTool === 'select' || activeTool === 'erase') {
                              setActiveTool('draw');
                            }
                            setIsMobileLayersOpen(false);
                          }
                        }}
                        className={`flex items-center justify-between px-2.5 py-2 rounded-xl border transition ${
                          isSel
                            ? 'bg-sky-500/20 border-sky-400/80 text-white'
                            : 'bg-slate-950/60 border-slate-800/80 text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-4 h-4 rounded shrink-0 border"
                            style={{ backgroundColor: l.color, borderColor: l.borderColor }}
                          />
                          <div className="truncate">
                            <div className="text-xs font-semibold truncate">
                              {getLayerDisplayName(l, lang)}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              min:{l.minWidthLambda}λ · sp:{l.minSpacingLambda}λ
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSoloLayer(lid);
                            }}
                            title={
                              soloLayerId === lid
                                ? lang === 'en'
                                  ? 'Exit Solo — show all layers'
                                  : 'Tek katmandan çık'
                                : lang === 'en'
                                ? 'Solo: Show ONLY this layer'
                                : 'Solo: Sadece bu katmanı göster'
                            }
                            className={`w-7 h-7 inline-flex items-center justify-center rounded-lg text-[11px] font-extrabold font-mono border transition ${
                              soloLayerId === lid
                                ? 'bg-amber-500 border-amber-400 text-slate-950 shadow'
                                : 'bg-slate-800/80 border-slate-700 text-amber-300/90'
                            }`}
                          >
                            S
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSoloLayerId(null);
                              preSoloVisibleRef.current = null;
                              setVisibleLayers((prev) => ({
                                ...prev,
                                [lid]: prev[lid] === false ? true : false,
                              }));
                            }}
                            className="p-1.5 rounded-lg bg-slate-800/80 text-slate-300 shrink-0"
                          >
                            {isVis ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-500" />}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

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
          <ChunkErrorBoundary lang={lang} variant="inline" onDismiss={() => setIsTextbookOpen(false)}>
          <React.Suspense
            fallback={
              <div className="w-[430px] shrink-0 bg-slate-900 border-l border-slate-800 flex items-center justify-center text-xs text-slate-400">
                {lang === 'en' ? 'Loading VLSI 101 Textbook…' : 'VLSI 101 Ders Kitabı Yükleniyor…'}
              </div>
            }
          >
            <VlsiTextbookModal
              lang={lang}
              viewMode={textbookViewMode}
              onChangeViewMode={setTextbookViewMode}
              onClose={() => setIsTextbookOpen(false)}
              onExecuteAction={handleExecuteTextbookAction}
              justLaunchedActionId={justLaunchedTextbookActionId}
            />
          </React.Suspense>
          </ChunkErrorBoundary>
        )}

        {/* ---------- RIGHT SIDEBAR: SPICE NETLIST, MOSFETS, NETS, DRC, SIM (Desktop curtain; 2-Stage Bottom Sheet on Portrait Phone; Right Sheet on Landscape Phone!) ---------- */}
        {(showRightSidebar || !isMobileViewport) && !(isTextbookOpen && textbookViewMode === 'dock-right') && (
          <>
          {isMobileViewport && showRightSidebar && (
            <div
              className="fixed inset-0 z-30 bg-black/45 backdrop-blur-[1px]"
              onClick={() => setIsMobileInspectorOpen(false)}
            />
          )}
          <aside
            aria-hidden={!showRightSidebar}
            className={
              isMobileViewport
                ? isLandscapePhone
                  ? 'fixed inset-y-0 right-0 z-40 w-[64vw] max-w-[460px] bg-slate-900 border-l border-slate-700 flex flex-col shadow-2xl vlsi-drawer-right-in vlsi-safe-bottom'
                  : `fixed inset-x-0 bottom-0 z-40 ${
                      mobileInspectorExpanded ? 'h-[92dvh]' : 'h-[62dvh]'
                    } bg-slate-900 border-t border-slate-700 rounded-t-2xl flex flex-col shadow-[0_-18px_50px_rgba(0,0,0,0.75)] transition-[height] duration-200 ease-out vlsi-sheet-up-in vlsi-safe-bottom`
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
            <div className="bg-slate-950/90 border-b border-slate-800 rounded-t-2xl shrink-0">
              {!isLandscapePhone && (
                <div className="flex justify-center pt-1.5">
                  <span className="w-9 h-1 rounded-full bg-slate-600/80" aria-hidden="true" />
                </div>
              )}
              <div className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="text-xs font-bold text-slate-100 flex items-center gap-1.5 truncate">
                <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">
                  {lang === 'en' ? 'SPICE · LVS · DRC' : 'SPICE · LVS · DRC'}
                </span>
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {!isLandscapePhone && (
                  <button
                    type="button"
                    onClick={() => setMobileInspectorExpanded((v) => !v)}
                    className="flex items-center gap-1 px-2.5 min-h-[30px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-[11px] font-bold"
                    title={mobileInspectorExpanded ? 'Split View' : 'Full Height'}
                  >
                    {mobileInspectorExpanded ? (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        <span>{lang === 'en' ? 'Split' : 'Böl'}</span>
                      </>
                    ) : (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>{lang === 'en' ? 'Full' : 'Tam'}</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsMobileInspectorOpen(false)}
                  className="flex items-center gap-1 px-2.5 min-h-[30px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
                </button>
              </div>
              </div>
            </div>
          )}
          {/* Right Panel Navigation Tabs (Horizontally scrollable pills on Mobile; 5 spacious flush hairline tabs on Desktop!) */}
          <div
            className={
              isMobileViewport
                ? 'flex items-center gap-1 overflow-x-auto vlsi-no-scrollbar vlsi-tab-fade-r border-b border-slate-800 bg-slate-950/75 px-2 pr-6 py-1.5 shrink-0'
                : 'grid grid-cols-5 border-b border-slate-800 bg-slate-950/70 shrink-0'
            }
          >
            <button
              onClick={() => setRightTab('spice')}
              className={
                isMobileViewport
                  ? `shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                      rightTab === 'spice'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`
                  : `flex items-center justify-center gap-1 px-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                      rightTab === 'spice'
                        ? 'border-sky-400 text-white bg-slate-900'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/45'
                    }`
              }
            >
              <span>{isMobileViewport ? 'Netlist' : 'SPICE'}</span>
            </button>

            <button
              onPointerEnter={() => prefetchChunk(loadSpiceSimTab)}
              onClick={() => setRightTab('sim')}
              className={
                isMobileViewport
                  ? `order-first shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                      rightTab === 'sim'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-slate-900 border-slate-800 text-slate-300'
                    }`
                  : `order-last flex items-center justify-center gap-1 px-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                      rightTab === 'sim'
                        ? 'border-sky-400 text-white bg-slate-900'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/45'
                    }`
              }
              title={
                lang === 'en'
                  ? 'Run Built-in Analog/Digital SPICE Simulator (.TRAN, .DC, .AC, .OP, PVT, .NOISE)'
                  : 'Yerleşik Analog/Sayısal SPICE Simülatörü (.TRAN, .DC, .AC, .OP, PVT, .NOISE)'
              }
            >
              <span>{isMobileViewport ? 'SPICE Sim' : 'Sim'}</span>
            </button>

            <button
              onClick={() => setRightTab('lvs')}
              className={
                isMobileViewport
                  ? `shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                      rightTab === 'lvs'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`
                  : `flex items-center justify-center gap-1.5 px-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                      rightTab === 'lvs'
                        ? 'border-sky-400 text-white bg-slate-900'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/45'
                    }`
              }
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
              onClick={() => setRightTab('circuit')}
              className={
                isMobileViewport
                  ? `shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                      rightTab === 'circuit'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`
                  : `flex items-center justify-center gap-1 px-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition whitespace-nowrap cursor-pointer tabular-nums ${
                      rightTab === 'circuit'
                        ? 'border-sky-400 text-white bg-slate-900'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/45'
                    }`
              }
              title={
                lang === 'en'
                  ? `Extracted Devices (${extraction.mosfets.length} MOSFETs) & Electrical Nets (${extraction.nets.length})`
                  : `Özütlenen Elemanlar (${extraction.mosfets.length} MOSFET) ve Elektriksel Ağlar (${extraction.nets.length})`
              }
            >
              <span>{lang === 'en' ? 'Circuit' : 'Devre'}</span>
            </button>

            <button
              onClick={() => setRightTab('drc')}
              className={
                isMobileViewport
                  ? `shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition whitespace-nowrap flex items-center gap-1 ${
                      rightTab === 'drc'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : signoffHardErrorCount > 0 || extraction.drcViolations.length > 0
                        ? 'bg-rose-950/60 border-rose-500/60 text-rose-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`
                  : `flex items-center justify-center gap-1 px-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition whitespace-nowrap cursor-pointer tabular-nums ${
                      rightTab === 'drc'
                        ? 'border-sky-400 text-white bg-slate-900'
                        : extraction.drcViolations.length > 0 || signoffHardErrorCount > 0
                        ? 'border-transparent text-rose-300 hover:text-rose-200 hover:bg-slate-900/45'
                        : signoffWarnCount > 0
                        ? 'border-transparent text-amber-300 hover:text-amber-200 hover:bg-slate-900/45'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/45'
                    }`
              }
            >
              {(extraction.drcViolations.length > 0 || signoffHardErrorCount > 0) && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
              )}
              {extraction.drcViolations.length === 0 &&
                signoffHardErrorCount === 0 &&
                signoffWarnCount > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                )}
              <span>
                DRC({extraction.drcViolations.length + signoffHardErrorCount})
              </span>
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

          {/* TAB 1: SPICE HUB — Layout → SPICE (Export) & SPICE → Layout (Auto-Builder) */}
          {rightTab === 'spice' && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Crisp 2-Way Mode Switcher: Export vs. Generate */}
              <div className="px-3.5 pt-3 pb-2.5 border-b border-slate-800/80 bg-slate-950/35 shrink-0">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg vlsi-tool-group">
                  <button
                    onClick={() => setSpiceSubTab('export')}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      spiceSubTab === 'export'
                        ? 'bg-slate-800 text-white border border-slate-600'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    <span>
                      {lang === 'en' ? 'Layout → SPICE' : 'Çizim → SPICE'}
                    </span>
                  </button>
                  <button
                    onClick={() => setSpiceSubTab('generate')}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      spiceSubTab === 'generate'
                        ? 'bg-slate-800 text-white border border-slate-600'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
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
              <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-2.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-400 font-semibold text-[11px] shrink-0">
                    {lang === 'en' ? 'Cell:' : 'Hücre:'}
                  </label>
                  <input
                    type="text"
                    value={cellName}
                    onChange={(e) => setCellName(e.target.value)}
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-md px-2 py-1 font-mono text-xs text-white"
                  />
                  <button
                    type="button"
                    data-testid="spice-options-toggle"
                    onClick={() => setOpenSpiceOptions((v) => !v)}
                    className={`px-2 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1 transition shrink-0 cursor-pointer ${
                      openSpiceOptions
                        ? 'bg-slate-800 border-slate-600 text-white'
                        : 'bg-slate-900 border-slate-700/85 text-slate-300 hover:text-white'
                    }`}
                  >
                    <Settings className="w-3 h-3 text-slate-400" />
                    <span>{lang === 'en' ? 'Options' : 'Ayarlar'}</span>
                  </button>
                </div>

                {openSpiceOptions && (
                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-800">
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
                      checked={spiceOptions.preserveHierarchy !== false}
                      onChange={(e) =>
                        setSpiceOptions({
                          ...spiceOptions,
                          preserveHierarchy: e.target.checked,
                        })
                      }
                      className="rounded accent-violet-500"
                      data-testid="spice-preserve-hierarchy-toggle"
                    />
                    <span>
                      {lang === 'en'
                        ? 'Hierarchical (.subckt)'
                        : 'Hiyerarşik (.subckt)'}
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
                        ? 'Wrap Top in .subckt'
                        : 'Üstü .subckt Sar'}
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
                )}
              </div>

              {/* Action Buttons (Secondary export strip so Run SPICE Simulator owns primary CTA focus) */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={copySpiceToClipboard}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/90 text-xs font-semibold text-slate-100 transition cursor-pointer"
                >
                  {copiedSpice ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-300">
                        {lang === 'en' ? 'Copied!' : 'Kopyalandı!'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-sky-400" />
                      <span>{lang === 'en' ? 'Copy' : 'Kopyala'}</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() =>
                    downloadTextFile(`${cellName.toLowerCase()}.cir`, spiceNetlist)
                  }
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/90 text-xs font-semibold text-slate-100 transition cursor-pointer"
                  title={
                    lang === 'en'
                      ? 'Download standard SPICE .cir netlist file'
                      : 'Standart SPICE simülatörleri için .cir dosyası indir'
                  }
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" />
                  <span>.cir</span>
                </button>

                <button
                  onClick={() =>
                    downloadTextFile(
                      `${cellName.toLowerCase()}.spice`,
                      spiceNetlist
                    )
                  }
                  className="flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/90 text-xs font-semibold text-slate-100 transition cursor-pointer"
                  title={
                    lang === 'en'
                      ? 'Download .spice netlist for ngspice / standard SPICE'
                      : 'ngspice / standart SPICE uyumlu .spice indir'
                  }
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span>.spice</span>
                </button>
              </div>

              {/* Primary CTA: Launch Built-in SPICE Simulator */}
              <button
                onPointerEnter={() => prefetchChunk(loadSpiceSimTab)}
                onClick={() => setRightTab('sim')}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 text-xs font-bold text-white shadow-sm transition cursor-pointer"
              >
                <Activity className="w-4 h-4 shrink-0" />
                <span>
                  {lang === 'en'
                    ? 'Run Built-in SPICE Simulator (.TRAN / .DC / .OP)'
                    : 'Yerleşik SPICE Simülatörünü Çalıştır (.TRAN / .DC / .OP)'}
                </span>
              </button>

              {/* Live SPICE Code Area */}
              <div className="flex-1 flex flex-col min-h-0 rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-1.5 bg-slate-900/75 border-b border-slate-800 text-xs text-slate-400 shrink-0">
                  <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                    <span>
                      {lang === 'en'
                        ? 'Live Extracted SPICE Netlist'
                        : 'Canlı Çıkarılan SPICE Netlist'}
                    </span>
                    {instances.length > 0 && spiceOptions.preserveHierarchy !== false && (
                      <span
                        data-testid="spice-hier-mode-badge"
                        className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-400/35 text-violet-300 font-mono text-[11px] leading-none"
                      >
                        .subckt
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-sky-400 tabular-nums">
                    1λ = {tech.lambdaUm} µm
                  </span>
                </div>
                <pre className="flex-1 p-3 text-xs font-mono text-emerald-300 overflow-auto leading-relaxed select-text">
                  {!showFullSpiceNetlist && spiceNetlist.length > 120_000
                    ? `${spiceNetlist.slice(0, 120_000)}\n\n* ... (${(spiceNetlist.length / 1024).toFixed(0)} KB total — truncated preview for smooth scrolling; Copy / .cir / .spice export the full netlist) ...`
                    : spiceNetlist}
                </pre>
                {!showFullSpiceNetlist && spiceNetlist.length > 120_000 && (
                  <div className="px-3 py-1.5 bg-slate-900/90 border-t border-slate-800 flex items-center justify-between text-[11px] shrink-0">
                    <span className="text-slate-400">
                      {lang === 'en'
                        ? `Showing first 120 KB of ${(spiceNetlist.length / 1024).toFixed(0)} KB`
                        : `Toplam ${(spiceNetlist.length / 1024).toFixed(0)} KB netlistin ilk 120 KB bölümü gösteriliyor`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowFullSpiceNetlist(true)}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-semibold cursor-pointer"
                    >
                      {lang === 'en' ? 'Show Full Netlist' : 'Tamamını Göster'}
                    </button>
                  </div>
                )}
              </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CIRCUIT INSPECTOR (Unified Extracted MOSFETs + Electrical Nets) */}
          {rightTab === 'circuit' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-3.5 pt-3 pb-2.5 border-b border-slate-800/80 bg-slate-950/35 shrink-0">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg vlsi-tool-group">
                  <button
                    type="button"
                    onClick={() => setCircuitSubTab('mosfets')}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold font-mono tabular-nums transition cursor-pointer ${
                      circuitSubTab === 'mosfets'
                        ? 'bg-slate-800 text-white border border-slate-600'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    MOSFETs ({extraction.mosfets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCircuitSubTab('nets')}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold font-mono tabular-nums transition cursor-pointer ${
                      circuitSubTab === 'nets'
                        ? 'bg-slate-800 text-white border border-slate-600'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {lang === 'en' ? 'Nets' : 'Ağlar'} ({extraction.nets.length})
                  </button>
                </div>
              </div>

              {circuitSubTab === 'mosfets' ? (
                <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
                  {extraction.mosfets.length === 0 ? (
                    <div className="p-6 text-center bg-slate-950/60 rounded-lg border border-slate-800 text-xs text-slate-400">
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
                    <>
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/75 border border-slate-800 text-[11px] text-slate-400 flex items-center justify-between gap-2">
                        <span>
                          {lang === 'en'
                            ? 'Click any transistor to zoom straight to it in full LOD 0 detail.'
                            : 'Herhangi bir transistöre tıklayarak doğrudan LOD 0 detayda üzerine odaklanın.'}
                        </span>
                      </div>
                      {extraction.mosfets.slice(0, 120).map((m) => (
                        <div
                          key={m.id}
                          onMouseEnter={() => setHighlightedMosfetId(m.id)}
                          onMouseLeave={() => setHighlightedMosfetId(null)}
                          onClick={() => {
                            setHighlightedMosfetId(m.id);
                            triggerFocusRect(m.channelBbox);
                          }}
                          title={
                            lang === 'en'
                              ? `Click to zoom to ${m.id} (${m.type.toUpperCase()}) in LOD 0`
                              : `${m.id} (${m.type.toUpperCase()}) üzerine LOD 0 yakınlaşmak için tıklayın`
                          }
                          className={`p-2.5 rounded-lg border transition cursor-pointer ${
                            highlightedMosfetId === m.id
                              ? 'bg-slate-800 border-sky-400'
                              : 'bg-slate-950/65 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold shrink-0 ${
                                  m.type === 'nmos'
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                                }`}
                              >
                                {m.id} · {m.type.toUpperCase()}
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-slate-900 text-sky-300 border border-slate-700/80 truncate"
                                title={m.modelName}
                              >
                                {m.modelName}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] font-semibold text-slate-200 tabular-nums shrink-0">
                              W/L {m.wUm}µm / {m.lUm}µm
                            </span>
                          </div>

                          {activePdkDeckReport.hasCustomDeck &&
                            (m.type === 'nmos'
                              ? activePdkDeckReport.nmosModels.length
                              : activePdkDeckReport.pmosModels.length) > 1 && (
                              <div
                                className="mb-1.5 flex items-center gap-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="text-[11px] text-slate-400 font-semibold shrink-0">
                                  {lang === 'en' ? 'PDK Model:' : 'PDK Modeli:'}
                                </span>
                                <select
                                  data-testid={`circuit-mos-model-${m.id}`}
                                  value={m.modelName}
                                  onChange={(e) =>
                                    handleAssignMosfetPdkModel(m.type, m.channelBbox, e.target.value)
                                  }
                                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 hover:border-sky-500/70 rounded px-1.5 py-0.5 text-[11px] font-mono text-sky-200 focus:outline-none focus:border-sky-400"
                                >
                                  {(m.type === 'nmos'
                                    ? activePdkDeckReport.nmosModels
                                    : activePdkDeckReport.pmosModels
                                  ).map((dm) => (
                                    <option key={dm.name} value={dm.name} className="bg-slate-900 text-slate-100">
                                      {dm.name}
                                      {dm.vth0 !== undefined ? ` (Vt ${dm.vth0}V)` : ''}
                                      {dm.minLUm ? ` [L≥${dm.minLUm}µm]` : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                          <div className="grid grid-cols-4 gap-1 text-[11px] bg-slate-900/90 p-1.5 rounded border border-slate-800 mb-1.5 font-mono">
                            <div>
                              <span className="text-slate-400 block text-[11px]">D</span>
                              <span className="text-sky-300 font-semibold truncate block">{m.drainNet}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[11px]">G</span>
                              <span className="text-rose-300 font-semibold truncate block">{m.gateNet}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[11px]">S</span>
                              <span className="text-emerald-300 font-semibold truncate block">{m.sourceNet}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[11px]">B</span>
                              <span className="text-amber-300 font-semibold truncate block">{m.bulkNet}</span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-slate-400 tabular-nums">
                            <div>AD: <b className="text-slate-200">{m.adUm2} µm²</b></div>
                            <div>AS: <b className="text-slate-200">{m.asUm2} µm²</b></div>
                            <div>PD: <b className="text-slate-200">{m.pdUm} µm</b></div>
                            <div>PS: <b className="text-slate-200">{m.psUm} µm</b></div>
                          </div>

                          {m.warnings.length > 0 && (
                            <div className="mt-1.5 text-[11px] text-rose-300 bg-rose-950/40 border border-rose-800/50 rounded px-2 py-1">
                              {m.warnings.map((w, i) => (
                                <div key={i}>• {w}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                      {extraction.mosfets.length > 120 && (
                        <div className="text-center font-mono text-[11px] text-slate-400 py-1.5">
                          +{extraction.mosfets.length - 120} {lang === 'en' ? 'more MOSFETs (inspect in SPICE / .OP)' : 'MOSFET daha (SPICE / .OP sekmesinde inceleyin)'}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto p-3.5 space-y-1.5">
                  {extraction.nets.slice(0, 150).map((net) => {
                    const isSel = highlightedNetId === net.id;
                    return (
                      <div
                        key={net.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSel}
                        onClick={() => setHighlightedNetId(isSel ? null : net.id)}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            setHighlightedNetId(isSel ? null : net.id);
                          }
                        }}
                        className={`p-2 rounded-lg border cursor-pointer transition text-xs ${
                          isSel
                            ? 'bg-sky-950/60 border-sky-400'
                            : 'bg-slate-950/65 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono font-semibold text-xs text-white truncate">
                              {net.name}
                            </span>
                            {net.isSupply && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35 shrink-0">
                                VDD
                              </span>
                            )}
                            {net.isGround && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 shrink-0">
                                GND
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-sky-300 font-semibold tabular-nums shrink-0">
                            {net.totalCapFf.toFixed(2)} fF
                          </span>
                        </div>

                        {net.connectedTerminals.length > 0 && (
                          <div className="mt-1 text-[11px] font-mono text-slate-400 truncate">
                            {net.connectedTerminals.join(', ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {extraction.nets.length > 150 && (
                    <div className="text-center font-mono text-[11px] text-slate-400 py-1.5">
                      +{extraction.nets.length - 150} {lang === 'en' ? 'more nets' : 'düğüm daha'}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: DESIGN RULE CHECK (DRC) & PHYSICAL FOUNDRY SIGN-OFF */}
          {rightTab === 'drc' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-3.5 pt-3 pb-2 border-b border-slate-800/80 bg-slate-950/40 shrink-0 space-y-2">
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 grid grid-cols-2 gap-1 p-1 rounded-lg vlsi-tool-group">
                    <button
                      onClick={() => {
                        setDrcSubTab('drc');
                        setShowDrcGlossary(false);
                      }}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        drcSubTab === 'drc' && !showDrcGlossary
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <span>
                        {lang === 'en'
                          ? `DRC Rules (${extraction.drcViolations.length})`
                          : `DRC Kuralları (${extraction.drcViolations.length})`}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        setDrcSubTab('signoff');
                        setShowDrcGlossary(false);
                      }}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        drcSubTab === 'signoff' && !showDrcGlossary
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-slate-400" />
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
                  <button
                    type="button"
                    onClick={() => setShowDrcGlossary((v) => !v)}
                    data-testid="drc-glossary-btn"
                    className={`p-2 rounded-md border transition shrink-0 cursor-pointer ${
                      showDrcGlossary
                        ? 'bg-sky-600 border-sky-400 text-white shadow'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-white'
                    }`}
                    title={
                      lang === 'en'
                        ? 'Beginner’s Guide: What do DRC, ERC, Latch-Up, CMP Dummy Fill & Antenna mean?'
                        : 'Başlangıç Rehberi: DRC, ERC, Latch-Up, CMP Dummy Fill ve Anten nedir?'
                    }
                  >
                    <HelpCircle className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {showDrcGlossary ? (
                <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-sky-950/40 border border-sky-500/50 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-sky-200 flex items-center gap-1.5">
                        <HelpCircle className="w-4 h-4 text-sky-400" />
                        <span>
                          {lang === 'en'
                            ? 'Foundry DRC, Sign-Off & ERC Guide'
                            : 'Dökümhane DRC, Sign-Off ve ERC Rehberi'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowDrcGlossary(false)}
                        className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-300 hover:text-white"
                      >
                        {lang === 'en' ? 'Back' : 'Geri'}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {lang === 'en'
                        ? 'Every rule below reflects real CMOS silicon fabrication physics — why a chip fails in the fab and how to fix it.'
                        : 'Aşağıdaki her kural gerçek CMOS silisyum üretim fiziğini açıklar — çipin fabrikada neden bozulacağını ve nasıl düzeltileceğini gösterir.'}
                    </p>
                  </div>
                  {GLOSSARY_GUIDE_LIST.map((g) => {
                    const txt = getGuideText(g, lang);
                    return (
                      <div
                        key={g.id}
                        className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-bold text-sky-200">{txt.title}</span>
                          <span className="px-1.5 py-0.2 rounded bg-sky-500/20 border border-sky-400/35 text-[9px] font-mono font-bold text-sky-200 shrink-0">
                            {g.badge}
                          </span>
                        </div>
                        <p className="text-slate-300 leading-relaxed">
                          <b className="text-slate-100">
                            {lang === 'en' ? 'What: ' : 'Nedir: '}
                          </b>
                          {txt.what}
                        </p>
                        <p className="text-slate-300 leading-relaxed">
                          <b className="text-amber-300">
                            {lang === 'en' ? 'Why it fails: ' : 'Neden hata: '}
                          </b>
                          {txt.why}
                        </p>
                        <p className="text-emerald-200/95 leading-relaxed">
                          <b className="text-emerald-300">
                            {lang === 'en' ? 'Fix: ' : 'Çözüm: '}
                          </b>
                          {txt.fix}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : drcSubTab === 'signoff' ? (
                <SignoffPanel
                  lang={lang}
                  report={signoffReport}
                  heatmapMode={signoffHeatmapMode}
                  onChangeHeatmapMode={setSignoffHeatmapMode}
                  hasDummyFill={hasDummyFill}
                  onGenerateDummyFill={handleGenerateDummyFill}
                  onGenerateDummyFillLayers={handleGenerateDummyFillLayers}
                  onClearDummyFill={handleClearDummyFill}
                  onFocusRect={triggerFocusRect}
                />
              ) : (
                <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                  {tech.drcRuleSource === 'generic-fallback' && (
                    <div
                      data-testid="drc-generic-fallback-banner"
                      className="p-2.5 rounded-xl bg-sky-950/45 border border-sky-500/45 text-[11px] text-sky-100 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sky-300">
                          {lang === 'en'
                            ? 'Generic λ DRC Rules Active (Layer Map Only)'
                            : 'Genel λ DRC Kuralları Aktif (Yalnızca Katman Haritası)'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsTechModalOpen(true)}
                          className="px-2 py-0.5 rounded-md bg-sky-600/80 hover:bg-sky-500 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                        >
                          {lang === 'en' ? '+ Add DRC Deck' : '+ DRC Dosyası Ekle'}
                        </button>
                      </div>
                      <p className="text-[10.5px] text-slate-300 leading-snug">
                        {lang === 'en'
                          ? 'Imported .tf / stream.map defines GDS layers only (no DRC rule deck). Quantization-safe generic λ rules are applied; drop a .drc/.cal, .rul, or .tlef in + PDK for exact rules.'
                          : 'Yüklenen .tf / stream.map yalnızca GDS katmanlarını tanımlar (DRC kural dosyası içermez). Güvenli genel λ kuralları uygulanıyor; kesin kurallar için + PDK içine .drc/.cal, .rul veya .tlef bırakabilirsiniz.'}
                      </p>
                    </div>
                  )}
                  {extraction.drcViolations.length === 0 ? (
                    <div className="space-y-2.5">
                      {signoffHardErrorCount > 0 ? (
                        <div className="p-4 rounded-xl bg-rose-950/45 border border-rose-500/70 space-y-2">
                          <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
                            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                            <span>
                              {lang === 'en'
                                ? `Foundry Latch-Up / Sign-Off FAILED (${signoffHardErrorCount} Err)`
                                : `Dökümhane Latch-Up / Sign-Off HATASI (${signoffHardErrorCount} Hata)`}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {lang === 'en'
                              ? 'Geometry DRC: 0 · Latch-Up / Well / Antenna failed'
                              : 'Geometri DRC: 0 · Latch-Up / Kuyu / Anten ihlali'}
                          </div>
                          <div className="space-y-1.5">
                            {signoffReport.issues
                              .filter((i) => i.severity === 'error')
                              .slice(0, 6)
                              .map((iss) => {
                                const hKey = `drc-so-err-${iss.id}`;
                                const gTxt = getGuideText(
                                  resolveVerificationGuide(iss.ruleCode, iss.message),
                                  lang
                                );
                                return (
                                  <div
                                    key={iss.id}
                                    className="rounded-lg bg-slate-950/85 border border-rose-500/50 overflow-hidden"
                                  >
                                    <div className="p-2 flex items-start justify-between gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => triggerFocusRect(iss.bbox)}
                                        className="flex-1 text-left space-y-0.5 hover:opacity-90 min-w-0"
                                      >
                                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-rose-200">
                                          <span className="truncate">{iss.title}</span>
                                          <span className="font-mono text-[9.5px] text-rose-400 shrink-0">
                                            {iss.ruleCode} ↗
                                          </span>
                                        </div>
                                        <div className="text-[10.5px] text-slate-300 leading-snug">
                                          {iss.message}
                                        </div>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenDrcHelpId((cur) => (cur === hKey ? null : hKey))
                                        }
                                        className={`p-1 rounded-md border shrink-0 transition ${
                                          openDrcHelpId === hKey
                                            ? 'bg-sky-600 border-sky-400 text-white'
                                            : 'bg-slate-900 border-slate-700 text-sky-300 hover:border-sky-400'
                                        }`}
                                        title={
                                          lang === 'en'
                                            ? 'Why is this a silicon error & how to fix?'
                                            : 'Bu neden hata ve nasıl düzeltilir?'
                                        }
                                      >
                                        <HelpCircle className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    {openDrcHelpId === hKey && (
                                      <div className="px-2.5 pb-2.5 pt-1 border-t border-rose-500/30 bg-slate-950 text-[10.5px] space-y-1 text-slate-300 leading-relaxed">
                                        <div>
                                          <b className="text-sky-300">{gTxt.title}</b>
                                        </div>
                                        <div>
                                          <b className="text-amber-300">
                                            {lang === 'en' ? 'Why: ' : 'Neden: '}
                                          </b>
                                          {gTxt.why}
                                        </div>
                                        <div>
                                          <b className="text-emerald-300">
                                            {lang === 'en' ? 'Fix: ' : 'Çözüm: '}
                                          </b>
                                          {gTxt.fix}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDrcSubTab('signoff');
                              setSignoffHeatmapMode('latchup');
                            }}
                            className="w-full py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] transition shadow"
                          >
                            {lang === 'en'
                              ? `Open Sign-Off & Latch-Up Heatmap (${signoffReport.issues.length}) →`
                              : `Sign-Off ve Latch-Up Isı Haritasını Aç (${signoffReport.issues.length}) →`}
                          </button>
                        </div>
                      ) : signoffWarnCount > 0 ? (
                        <div className="p-4 rounded-xl bg-amber-950/35 border border-amber-500/60 space-y-2">
                          <div className="flex items-center gap-2 text-amber-200 font-bold text-sm">
                            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                            <span>
                              {lang === 'en'
                                ? `Geometry DRC Clean — ${signoffWarnCount} ERC / Sign-Off Warning(s)`
                                : `Geometri DRC Temiz — ${signoffWarnCount} ERC / Sign-Off Uyarısı`}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {lang === 'en'
                              ? 'Geometry DRC: 0 · Foundry ERC / CMP warnings below'
                              : 'Geometri DRC: 0 · Aşağıda ERC / CMP uyarıları var'}
                          </div>
                          <div className="space-y-1.5">
                            {signoffReport.issues.slice(0, 4).map((iss) => {
                              const hKey = `drc-so-warn-${iss.id}`;
                              const gTxt = getGuideText(
                                resolveVerificationGuide(iss.ruleCode, iss.message),
                                lang
                              );
                              const dm = /^DENSITY\.MIN\.(METAL[1-6])$/i.exec(iss.ruleCode);
                              const fillLayer = dm ? (dm[1].toLowerCase() as LayerId) : null;
                              return (
                                <div
                                  key={iss.id}
                                  className="rounded-lg bg-slate-950/85 border border-amber-500/45 overflow-hidden"
                                >
                                  <div className="p-2 flex items-start justify-between gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => triggerFocusRect(iss.bbox)}
                                      className="flex-1 text-left space-y-0.5 hover:opacity-90 min-w-0"
                                    >
                                      <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-amber-200">
                                        <span className="truncate">{iss.title}</span>
                                        <span className="font-mono text-[9.5px] text-amber-400 shrink-0">
                                          {iss.ruleCode} ↗
                                        </span>
                                      </div>
                                      <div className="text-[10.5px] text-slate-300 leading-snug">
                                        {iss.message}
                                      </div>
                                    </button>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {fillLayer && (
                                        <button
                                          type="button"
                                          onClick={() => handleGenerateDummyFill(fillLayer)}
                                          className="px-1.5 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-[9.5px] transition"
                                        >
                                          + Fill {fillLayer.replace('metal', 'M')}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenDrcHelpId((cur) => (cur === hKey ? null : hKey))
                                        }
                                        className={`p-1 rounded-md border transition ${
                                          openDrcHelpId === hKey
                                            ? 'bg-sky-600 border-sky-400 text-white'
                                            : 'bg-slate-900 border-slate-700 text-sky-300 hover:border-sky-400'
                                        }`}
                                        title={
                                          lang === 'en'
                                            ? 'Why is this a warning & how to fix?'
                                            : 'Bu neden uyarı ve nasıl düzeltilir?'
                                        }
                                      >
                                        <HelpCircle className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  {openDrcHelpId === hKey && (
                                    <div className="px-2.5 pb-2.5 pt-1 border-t border-amber-500/30 bg-slate-950 text-[10.5px] space-y-1 text-slate-300 leading-relaxed">
                                      <div>
                                        <b className="text-sky-300">{gTxt.title}</b>
                                      </div>
                                      <div>
                                        <b className="text-amber-300">
                                          {lang === 'en' ? 'Why: ' : 'Neden: '}
                                        </b>
                                        {gTxt.why}
                                      </div>
                                      <div>
                                        <b className="text-emerald-300">
                                          {lang === 'en' ? 'Fix: ' : 'Çözüm: '}
                                        </b>
                                        {gTxt.fix}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => setDrcSubTab('signoff')}
                            className="w-full py-1.5 px-3 rounded-lg bg-amber-600/80 hover:bg-amber-500 text-white font-bold text-[11px] transition"
                          >
                            {lang === 'en'
                              ? `Inspect Sign-Off & Layout ERC (${signoffReport.issues.length}) →`
                              : `Sign-Off ve Layout ERC Detaylarını Gör (${signoffReport.issues.length}) →`}
                          </button>
                        </div>
                      ) : (
                        <div className="p-5 rounded-xl bg-emerald-950/40 border border-emerald-700/60 text-center space-y-2">
                          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                          <div className="text-sm font-bold text-emerald-300">
                            {lang === 'en'
                              ? 'DRC & Foundry Sign-Off Clean (0 Violations)'
                              : 'DRC ve Dökümhane Sign-Off Temiz (0 İhlal)'}
                          </div>
                          <div className="text-xs font-mono text-slate-400">
                            {lang === 'en'
                              ? 'Geometry · Latch-Up · CMP Density · Antenna · ERC'
                              : 'Geometri · Latch-Up · CMP Yoğunluk · Anten · ERC'}
                          </div>
                        </div>
                      )}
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
                        const hKey = `drc-v-${v.id}`;
                        const gTxt = getGuideText(
                          resolveVerificationGuide(v.ruleCode, v.message),
                          lang
                        );
                        return (
                          <div
                            key={v.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => triggerFocusRect(v.bbox)}
                            onKeyDown={(e) => {
                              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                                e.preventDefault();
                                triggerFocusRect(v.bbox);
                              }
                            }}
                            onMouseEnter={() => setHighlightedDrcId(v.id)}
                            onMouseLeave={() => setHighlightedDrcId(null)}
                            className={`p-3 rounded-lg border text-xs cursor-pointer transition space-y-1.5 ${
                              v.severity === 'error'
                                ? 'bg-red-950/40 border-red-700/70 hover:border-red-400'
                                : 'bg-amber-950/40 border-amber-700/70 hover:border-amber-400'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 font-bold">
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
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenDrcHelpId((cur) => (cur === hKey ? null : hKey));
                                  }}
                                  className={`p-0.5 rounded-md border transition ${
                                    openDrcHelpId === hKey
                                      ? 'bg-sky-600 border-sky-400 text-white'
                                      : 'bg-slate-900/90 border-slate-700 text-sky-300 hover:border-sky-400'
                                  }`}
                                  title={
                                    lang === 'en'
                                      ? 'Why is this a DRC violation?'
                                      : 'Bu neden DRC ihlali?'
                                  }
                                >
                                  <HelpCircle className="w-3.5 h-3.5" />
                                </button>
                                <span className="font-mono text-[10px] text-sky-400">
                                  ({v.bbox.x1}λ, {v.bbox.y1}λ) ↗
                                </span>
                              </div>
                            </div>
                            <p className="text-slate-200 leading-relaxed">{v.message}</p>
                            {openDrcHelpId === hKey && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="p-2 rounded-lg bg-slate-950/95 border border-sky-500/45 text-[10.5px] space-y-1 text-slate-300 leading-relaxed"
                              >
                                <div className="font-bold text-sky-300">{gTxt.title}</div>
                                <div>
                                  <b className="text-amber-300">
                                    {lang === 'en' ? 'Why: ' : 'Neden: '}
                                  </b>
                                  {gTxt.why}
                                </div>
                                <div>
                                  <b className="text-emerald-300">
                                    {lang === 'en' ? 'Fix: ' : 'Çözüm: '}
                                  </b>
                                  {gTxt.fix}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: BUILT-IN ANALOG SPICE SIMULATOR (.TRAN, .DC, .OP) — kept mounted once opened so Period/T_stop/DC stimuli survive tab switches! */}
          {hasMountedSimTab && (
            <div className={rightTab === 'sim' ? 'flex-1 min-h-0 flex flex-col overflow-hidden' : 'hidden'}>
            <ChunkErrorBoundary lang={lang} variant="inline" onDismiss={() => setRightTab('spice')}>
            <React.Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center p-6 text-xs text-slate-400">
                  {lang === 'en' ? 'Loading Pro SPICE Workbench…' : 'Pro SPICE Laboratuvarı Yükleniyor…'}
                </div>
              }
            >
              <SpiceSimTab
                lang={lang}
                cellName={cellName}
                mosfets={extraction.mosfets}
                nets={extraction.nets}
                passives={extraction.passives}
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
                importedSpiceSourcesSignal={importedSpiceSourcesSignal}
                circuitSignature={liveCircuitSignature}
                suspendSimulations={
                  isHeavyFullscreenViewOpen ||
                  (!annotateOpOnLayout &&
                    (rightTab !== 'sim' ||
                      (isMobileViewport ? !isMobileInspectorOpen : !isRightPanelOpen)))
                }
                annotateOpOnLayout={annotateOpOnLayout}
                onToggleAnnotateOpOnLayout={() => setAnnotateOpOnLayout((v) => !v)}
                onLatestOpResult={setLatestOpResult}
                isSiliconReplayActive={isSpiceReplayActive}
                couplingCaps={includeCouplingCaps ? analogSenseReport?.couplingCaps : undefined}
                siliconReplayTimeNs={spiceReplayFrame?.timeNs ?? null}
                onStartSiliconReplay={handleStartSiliconReplay}
                onStopSiliconReplay={handleStopSiliconReplay}
                onSeekSiliconReplayTimeNs={handleSeekSiliconReplayTimeNs}
                onLatestTranResult={handleLatestTranResult}
              />
            </React.Suspense>
            </ChunkErrorBoundary>
            </div>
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
      <footer className="h-7.5 px-3 vlsi-statusbar border-t border-slate-800/90 flex items-center justify-between gap-3 text-[11px] text-slate-300 shrink-0 overflow-hidden">
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <span className="font-mono tabular-nums text-sky-400 font-semibold whitespace-nowrap">
            {cursorPos.x}λ, {cursorPos.y}λ ({(cursorPos.x * tech.lambdaUm).toFixed(2)},{' '}
            {(cursorPos.y * tech.lambdaUm).toFixed(2)}µm)
          </span>
          <span className="h-3 w-px bg-slate-700/80 shrink-0" aria-hidden="true" />
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-[3px] border shrink-0"
              style={{
                backgroundColor: tech.layers[activeLayer]?.color,
                borderColor: tech.layers[activeLayer]?.borderColor,
              }}
              aria-hidden="true"
            />
            <span className="truncate font-semibold text-white">
              {getLayerDisplayName(tech.layers[activeLayer], lang)}
            </span>
          </span>
          <span className="h-3 w-px bg-slate-700/80 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums text-emerald-400 font-semibold whitespace-nowrap">
            {extraction.mosfets.length} MOS
          </span>
          {(extraction.passives?.length ?? 0) > 0 && (
            <span className="font-mono tabular-nums text-amber-300 font-semibold whitespace-nowrap">
              {extraction.passives!.length} R/C
            </span>
          )}
          <span className="font-mono tabular-nums text-sky-400 font-semibold whitespace-nowrap">
            {extraction.nets.length} {lang === 'en' ? 'Nets' : 'Düğ'}
          </span>
          <button
            onClick={() => {
              setIsRightPanelOpen(true);
              setRightTab('drc');
              setDrcSubTab(
                extraction.drcViolations.length === 0 && signoffHardErrorCount > 0
                  ? 'signoff'
                  : 'drc'
              );
            }}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap cursor-pointer transition ${
              extraction.drcViolations.length === 0 && signoffHardErrorCount === 0
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/25'
                : 'bg-red-500/20 text-red-300 border border-red-500/40 animate-pulse'
            }`}
          >
            {extraction.drcViolations.length === 0 && signoffHardErrorCount === 0 ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>DRC: 0</span>
              </>
            ) : extraction.drcViolations.length > 0 ? (
              <>
                <AlertTriangle className="w-3 h-3" />
                <span>DRC: {extraction.drcViolations.length}</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3 h-3" />
                <span>
                  {lang === 'en'
                    ? `LU/SO: ${signoffHardErrorCount} Err`
                    : `LU/SO: ${signoffHardErrorCount} Hata`}
                </span>
              </>
            )}
          </button>
          {signoffReport.issues.length > 0 &&
            !(extraction.drcViolations.length === 0 && signoffHardErrorCount > 0) && (
              <button
                onClick={() => {
                  setIsRightPanelOpen(true);
                  setRightTab('drc');
                  setDrcSubTab('signoff');
                  if (signoffHardErrorCount > 0) setSignoffHeatmapMode('latchup');
                }}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap cursor-pointer transition ${
                  signoffHardErrorCount > 0
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse'
                    : 'bg-amber-500/15 text-amber-200 border border-amber-500/40 hover:bg-amber-500/25'
                }`}
                title={
                  lang === 'en'
                    ? 'Foundry Sign-Off (Latch-Up, CMP Density, Antenna) & Layout ERC'
                    : 'Dökümhane Sign-Off (Latch-Up, CMP Yoğunluk, Anten) ve Layout ERC'
                }
              >
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {signoffHardErrorCount > 0
                    ? lang === 'en'
                      ? `SO: ${signoffHardErrorCount} Err`
                      : `SO: ${signoffHardErrorCount} Hata`
                    : lang === 'en'
                    ? `ERC/SO: ${signoffWarnCount}`
                    : `ERC/SO: ${signoffWarnCount}`}
                </span>
              </button>
            )}
          <button
            onClick={() => {
              setIsRightPanelOpen(true);
              setRightTab('lvs');
            }}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap cursor-pointer transition ${
              lvsReport.status === 'pass'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/25'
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
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap cursor-pointer border transition ${
                showFlylines
                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/50'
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
          <span className="h-3 w-px bg-slate-700/80 shrink-0 hidden md:inline" aria-hidden="true" />
          <button
            type="button"
            data-testid="statusbar-project-btn"
            onPointerEnter={() => prefetchChunk(loadProjectsModal)}
            onClick={() => setIsProjectsModalOpen(true)}
            className="hidden md:inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded hover:bg-slate-800/90 text-[11px] font-mono text-slate-300 hover:text-white whitespace-nowrap cursor-pointer transition min-w-0 max-w-[190px]"
            title={
              lang === 'en'
                ? 'Projects & Local Auto-Save (Ctrl+S to save, Ctrl+Shift+P to switch)'
                : 'Projeler ve Yerel Otomatik Kayıt (Kaydet: Ctrl+S, Değiştir: Ctrl+Shift+P)'
            }
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                projectSaveStatus === 'saving'
                  ? 'bg-sky-400 animate-pulse'
                  : projectSaveStatus === 'synced' || projectSaveStatus === 'saved'
                  ? 'bg-emerald-400'
                  : 'bg-slate-500'
              }`}
              aria-hidden="true"
            />
            <span className="truncate font-medium">{activeProjectName}</span>
            {linkedDiskFileName ? (
              <span className="text-slate-400 shrink-0">· Disk</span>
            ) : cloudSessions.dropbox || cloudSessions.google_drive ? (
              <span className="text-slate-400 shrink-0">
                · {cloudSessions.dropbox ? 'Dropbox' : 'Drive'}
              </span>
            ) : null}
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 font-mono whitespace-nowrap">
          <span className="text-[11px] text-slate-400 hidden lg:inline">
            EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0
          </span>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-400 hover:underline transition"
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
            className="hidden xl:inline text-[11px] font-semibold text-rose-300 hover:text-rose-200 transition"
            title="EEENHUB EM Studio (2D/3D FDTD)"
          >
            EM ↗
          </a>
          <a
            href="../fem/"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden xl:inline text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 transition"
            title="EEENHUB FEM Studio (2D/3D Multiphysics & MEMS)"
          >
            FEM ↗
          </a>
        </div>
      </footer>
      </div>

      {/* ==================== UNIFIED PDK DEVICE QUICK-INSERT MENU (DESKTOP POPOVER + MOBILE SHEET) ==================== */}
      {isPdkMenuOpen && (
        <PdkDeviceMenuPopover
          lang={lang}
          tech={tech}
          isMobileViewport={isMobileViewport}
          anchorClassName={
            isZenMode
              ? 'fixed top-14 left-1/2 -translate-x-1/2 w-[min(372px,calc(100vw-24px))] max-h-[76vh] z-50 rounded-2xl'
              : 'fixed top-11 left-[360px] w-[min(372px,calc(100vw-24px))] max-h-[78vh] z-50 rounded-2xl'
          }
          onStartPlaceDevice={(cell) => {
            setPlacingCell(cell);
            setActiveTool('select');
          }}
          onOpenFullPCellModal={() => setIsPCellModalOpen(true)}
          onClose={() => setIsPdkMenuOpen(false)}
        />
      )}

      {/* ==================== LABEL INPUT MODAL ==================== */}
      {pendingLabelCoord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3">
          <form
            onSubmit={handleConfirmAddLabel}
            className="bg-slate-900 border border-slate-700 rounded-xl p-4 sm:p-5 w-[min(384px,calc(100vw-24px))] shadow-2xl space-y-3.5"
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
            {schematicLabelStatus.unplaced.length > 0 && (
              <div
                data-testid="label-modal-unplaced-section"
                className="space-y-1.5 p-2.5 rounded-lg bg-amber-950/35 border border-amber-500/45"
              >
                <div className="flex items-center justify-between text-[10px] font-bold text-amber-300 uppercase tracking-wider">
                  <span>
                    {lang === 'en'
                      ? `From Schematic — Not Yet on Layout (${schematicLabelStatus.unplaced.length})`
                      : `Şematikte Olup Layout’a Yerleşmeyenler (${schematicLabelStatus.unplaced.length})`}
                  </span>
                  {schematicLabelStatus.suggestedAtPoint && (
                    <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-mono text-[9.5px] normal-case">
                      ★ {schematicLabelStatus.suggestedAtPoint}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {schematicLabelStatus.unplaced.map((pinNm) => {
                    const isSuggested = schematicLabelStatus.suggestedAtPoint === pinNm;
                    const isTyped = pendingLabelText.trim().toUpperCase() === pinNm;
                    return (
                      <button
                        type="button"
                        data-testid={`unplaced-label-chip-${pinNm}`}
                        key={pinNm}
                        onClick={() => commitPendingLabel(pinNm)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border transition cursor-pointer flex items-center gap-1 ${
                          isSuggested
                            ? 'bg-emerald-600 border-emerald-300 text-white shadow-md shadow-emerald-950/60'
                            : isTyped
                            ? 'bg-amber-500 border-amber-300 text-slate-950 shadow'
                            : 'bg-amber-950/65 hover:bg-amber-500/30 text-amber-200 hover:text-white border-amber-500/50 hover:border-amber-300'
                        }`}
                        title={
                          isSuggested
                            ? lang === 'en'
                              ? `Matches active Ratsnest flyline here — click to stamp "${pinNm}"`
                              : `Buradaki Ratsnest kılavuzuyla eşleşiyor — "${pinNm}" koymak için tıklayın`
                            : lang === 'en'
                            ? `Instantly stamp unplaced schematic port "${pinNm}"`
                            : `Yerleşmemiş şema portu "${pinNm}" etiketini tek tıkla ekle`
                        }
                      >
                        {isSuggested && <span className="text-amber-200">★</span>}
                        <span>{pinNm}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {schematicLabelStatus.placed.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] text-slate-400">
                  {lang === 'en'
                    ? 'Already on Layout (tap to add 2nd tie-off label):'
                    : 'Layout’ta Mevcut (2. etiket eklemek için tıklayın):'}
                </div>
                <div className="flex flex-wrap gap-1">
                  {schematicLabelStatus.placed.map((pinNm) => (
                    <button
                      type="button"
                      key={pinNm}
                      onClick={() => commitPendingLabel(pinNm)}
                      className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-slate-800/80 hover:bg-slate-700 text-emerald-300/85 border border-emerald-500/30 transition cursor-pointer"
                    >
                      ✓ {pinNm}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {schematicLabelStatus.standardFallback.length > 0 && (
              <div className="space-y-1 pt-0.5">
                <div className="text-[10px] text-slate-400">
                  {lang === 'en'
                    ? '1-Click Standard Ports:'
                    : 'Tek Tıkla Standart Portlar:'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {schematicLabelStatus.standardFallback.map((preset) => (
                    <button
                      type="button"
                      data-testid={`quick-label-chip-${preset}`}
                      key={preset}
                      onClick={() => commitPendingLabel(preset)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border transition cursor-pointer ${
                        pendingLabelText.trim().toUpperCase() === preset
                          ? 'bg-sky-600 border-sky-400 text-white shadow'
                          : 'bg-slate-800 hover:bg-sky-600/35 text-sky-300 hover:text-white border-slate-700 hover:border-sky-400/70'
                      }`}
                      title={
                        lang === 'en'
                          ? `Instantly place "${preset}" port label`
                          : `"${preset}" port etiketini tek tıkla yerleştir`
                      }
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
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

      {/* ==================== LAZY-LOADED ON-DEMAND STUDIO MODALS ==================== */}
      <ChunkErrorBoundary
        lang={lang}
        variant="modal"
        onDismiss={() => {
          setIsTechModalOpen(false);
          setIsPCellModalOpen(false);
          setPendingGdsImport(null);
          setIsSubcircuitModalOpen(false);
          setIsRtlSynthModalOpen(false);
          setIsLabReportModalOpen(false);
          setIs3DModalOpen(false);
          setIsSiliconWalkOpen(false);
          setIsShannonStoryOpen(false);
          setIsLithoSimOpen(false);
          setIsMicroscopeOpen(false);
          setIsFabProcessOpen(false);
          setIsFullChipModalOpen(false);
          setIsSettingsOpen(false);
          setIsProjectsModalOpen(false);
          setIsSchematicEditorOpen(false);
          setIsTextbookOpen(false);
        }}
      >
      <React.Suspense
        fallback={
          <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm pointer-events-none">
            <div className="px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 shadow-2xl">
              {lang === 'en' ? 'Loading studio module…' : 'Stüdyo modülü yükleniyor…'}
            </div>
          </div>
        }
      >
      {/* ==================== TECH FILE MODAL ==================== */}
      <SmoothPresence
        open={isTechModalOpen}
        variant="modal"
        render={() => (
          <TechFileModal
            lang={lang}
            tech={tech}
            onApplyTech={handleSelectTech}
            onClose={() => setIsTechModalOpen(false)}
          />
        )}
      />

      {/* ==================== PARAMETRIC CELL (PCELL) & ANALOG GENERATOR MODAL ==================== */}
      <SmoothPresence
        open={isPCellModalOpen}
        variant="modal"
        render={() => (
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
      />

      {/* ==================== GDSII IMPORT PREVIEW & LAYER MAPPER MODAL ==================== */}
      <SmoothPresence
        open={Boolean(pendingGdsImport)}
        variant="modal"
        render={() =>
          pendingGdsImport ? (
            <GdsImportModal
              lang={lang}
              sessionId={pendingGdsImport.sessionId}
              file={pendingGdsImport.file}
              buffer={pendingGdsImport.buffer}
              fileName={pendingGdsImport.fileName}
              tech={tech}
              onConfirmImport={handleConfirmGdsImport}
              onClose={() => setPendingGdsImport(null)}
            />
          ) : null
        }
      />

      {/* ==================== 3D SILICON STACK VISUALIZER MODAL ==================== */}
      {isSiliconWalkOpen && (
        <React.Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-sm text-slate-200 text-xs">
              <div className="px-5 py-3.5 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl flex items-center gap-3 font-mono">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-sky-400 border-t-transparent animate-spin" />
                <span>
                  {lang === 'en'
                    ? 'Loading 3D Silicon Explorer…'
                    : '3B Silikon Gezgini Yükleniyor…'}
                </span>
              </div>
            </div>
          }
        >
          <SiliconWalkFpvOverlay
            lang={lang}
            cellName={cellName}
            boxes={flattened.boxes}
            labels={flattened.labels}
            mosfets={extraction.mosfets}
            nets={extraction.nets}
            flylines={flylines}
            drcViolations={extraction.drcViolations}
            tech={tech}
            simResult={simResult}
            simInputMap={effectiveSimInputMap}
            onToggleSimInput={handleToggleSimInput}
            tranReplay={
              isTranPayloadFresh && latestTranPayload && spiceReplaySummary
                ? {
                    tran: latestTranPayload.tran,
                    vdd: latestTranPayload.vdd,
                    engineLabel: latestTranPayload.engineLabel,
                    summary: spiceReplaySummary,
                    programCycles: latestTranPayload.programCycles,
                    initialActive: siliconWalkStartReplay,
                    initialPlaying: siliconWalkStartReplay ? true : isSpiceReplayPlaying,
                    initialFrac: spiceReplayFrac,
                    initialSpeed: spiceReplaySpeed,
                    initialLoop: spiceReplayLoop,
                    initialElectronFlow: spiceReplayOptions.electronFlow,
                    initialBoostAnalogContrast: spiceReplayOptions.boostAnalogContrast,
                    onSyncFrac: (frac: number) => setSpiceReplayFrac(frac),
                  }
                : null
            }
            onOpenSpiceSim={() => {
              setSiliconWalkStartReplay(false);
              setIsSiliconWalkOpen(false);
              setRightTab('sim');
              if (isMobileViewport) {
                setIsMobileInspectorOpen(true);
              } else {
                setIsRightPanelOpen(true);
              }
              setRequestedSpiceModeSignal((prev) => ({
                mode: 'tran',
                nonce: (prev?.nonce ?? 0) + 1,
                autoSync: false,
              }));
            }}
            onExit={handleExitSiliconWalk}
          />
        </React.Suspense>
      )}

      {/* ==================== CLAUDE SHANNON (1937) STORY & LIVE SWITCHING ALGEBRA ==================== */}
      <SmoothPresence
        open={isShannonStoryOpen}
        variant="modal"
        render={() => (
          <ShannonStoryModal
            lang={lang}
            cellName={cellName}
            mosfets={extraction.mosfets}
            inputNets={shannonNets.inputNets}
            outputNets={shannonNets.outputNets}
            activeInputs={effectiveSimInputMap}
            onApplyInputVector={(vec) => {
              setSimInputMap((prev) => ({ ...prev, ...vec }));
            }}
            onClose={() => setIsShannonStoryOpen(false)}
          />
        )}
      />

      {/* ==================== 2D FFT 193nm DUV / EUV PHOTOLITHOGRAPHY & AUTO-OPC LAB ==================== */}
      <SmoothPresence
        open={isLithoSimOpen}
        variant="modal"
        render={() => (
          <LithoSimModal
            lang={lang}
            cellName={cellName}
            boxes={flattened.boxes}
            tech={tech}
            onClose={() => setIsLithoSimOpen(false)}
          />
        )}
      />

      {/* ==================== DECAP OPTICAL MICROSCOPE & FIB-SEM PHOTO STUDIO ==================== */}
      <SmoothPresence
        open={isMicroscopeOpen}
        variant="modal"
        render={() => (
          <MicroscopePhotoModal
            lang={lang}
            cellName={cellName}
            boxes={flattened.boxes}
            tech={tech}
            onClose={() => setIsMicroscopeOpen(false)}
          />
        )}
      />

      {/* ==================== CLEANROOM FAB TIME-MACHINE ANIMATION ==================== */}
      <SmoothPresence
        open={isFabProcessOpen}
        variant="modal"
        render={() => (
          <FabProcessModal
            lang={lang}
            cellName={cellName}
            boxes={flattened.boxes}
            tech={tech}
            onOpenFullChip={() => setIsFullChipModalOpen(true)}
            onClose={() => setIsFabProcessOpen(false)}
          />
        )}
      />

      {is3DModalOpen && (
        <React.Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm text-slate-200 text-xs">
              <div className="px-5 py-3.5 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl flex items-center gap-3 font-mono">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-sky-400 border-t-transparent animate-spin" />
                <span>
                  {lang === 'en'
                    ? 'Building 3D Silicon Stack…'
                    : '3B Silikon Yığını Hazırlanıyor…'}
                </span>
              </div>
            </div>
          }
        >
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
        </React.Suspense>
      )}

      {/* ==================== FULL CHIP PADFRAME, ESD & WIREBOND PACKAGE MODAL ==================== */}
      <SmoothPresence
        open={isFullChipModalOpen}
        variant="modal"
        render={() => (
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
      />

      {/* ==================== SUBCIRCUIT / STANDARD CELL LIBRARY & IMPORT MODAL ==================== */}
      <SmoothPresence
        open={isSubcircuitModalOpen}
        variant="modal"
        render={() => (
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
      />

      {/* ==================== GLOBAL WORKSPACE LOAD / MOUNT PROGRESS OVERLAY ==================== */}
      {workspaceProgress && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Loading Workspace"
          data-testid="workspace-load-progress-modal"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-4 py-3 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-white truncate">
                  {lang === 'en' ? workspaceProgress.titleEn : workspaceProgress.titleTr}
                </span>
              </div>
              <span
                data-testid="workspace-load-progress-pct"
                className="font-mono text-sm font-bold text-emerald-300 tabular-nums shrink-0"
              >
                {Math.max(0, Math.min(100, Math.round(workspaceProgress.pct)))}%
              </span>
            </div>
            <div className="p-4 space-y-2.5">
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700/70">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-150 ease-out rounded-full"
                  style={{ width: `${Math.max(4, Math.min(100, workspaceProgress.pct))}%` }}
                />
              </div>
              {(workspaceProgress.detailEn || workspaceProgress.detailTr) && (
                <p className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
                  {lang === 'en' ? workspaceProgress.detailEn : workspaceProgress.detailTr}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== UNIFIED PROJECT OVERWRITE CONFIRMATION MODAL ==================== */}
      {pendingProjectReplace && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Project Replace"
          data-testid="project-overwrite-confirm-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (!isApplyingProjectReplace && e.target === e.currentTarget) {
              setPendingProjectReplace(null);
            }
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-amber-500/60 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 vlsi-chrome-header border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                {isApplyingProjectReplace ? (
                  <Loader2 className="w-4 h-4 text-amber-300 animate-spin" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-300" />
                )}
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
            <div className="p-4 space-y-3">
              {isApplyingProjectReplace ? (
                <div data-testid="project-overwrite-progress" className="space-y-2.5 py-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-200">
                    <span className="font-semibold">
                      {lang === 'en'
                        ? 'Mounting layout geometry, layers & fitting die…'
                        : 'Çizim geometrisi, katmanlar ve görünüm yükleniyor…'}
                    </span>
                    <span className="font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                      72%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700/70">
                    <div className="h-full w-3/4 bg-amber-400 rounded-full transition-[width] duration-150" />
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-slate-300 leading-relaxed">
                    {lang === 'en' ? pendingProjectReplace.bodyEn : pendingProjectReplace.bodyTr}
                  </p>
                  {pendingProjectReplace.onAltEco && (
                    <button
                      type="button"
                      data-testid="project-overwrite-alt-eco-btn"
                      onClick={() => {
                        const alt = pendingProjectReplace.onAltEco!;
                        setPendingProjectReplace(null);
                        alt();
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 shadow transition cursor-pointer"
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
                      type="button"
                      data-testid="project-overwrite-cancel-btn"
                      onClick={() => setPendingProjectReplace(null)}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition cursor-pointer"
                    >
                      {lang === 'en' ? 'Cancel' : 'İptal'}
                    </button>
                    <button
                      type="button"
                      data-testid="project-overwrite-confirm-btn"
                      onClick={() => {
                        const fn = pendingProjectReplace.onConfirm;
                        setIsApplyingProjectReplace(true);
                        // Paint the live progress bar first, then commit layout state on next frame
                        window.requestAnimationFrame(() => {
                          window.requestAnimationFrame(() => {
                            try {
                              fn();
                            } finally {
                              setIsApplyingProjectReplace(false);
                              setPendingProjectReplace(null);
                            }
                          });
                        });
                      }}
                      className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow transition cursor-pointer"
                    >
                      {lang === 'en'
                        ? pendingProjectReplace.confirmEn
                        : pendingProjectReplace.confirmTr}
                    </button>
                  </div>
                </>
              )}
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

      {/* ==================== SILICON ARENA MODAL (7 LEVELS & ZERO-SERVER JUDGE LEADERBOARD) ==================== */}
      {isArenaModalOpen && (
        <ChunkErrorBoundary lang={lang} onDismiss={() => setIsArenaModalOpen(false)}>
          <React.Suspense fallback={null}>
            <SiliconArenaModal
              lang={lang}
              isOpen={isArenaModalOpen}
              activeChallengeId={activeArenaChallengeId}
              progress={arenaProgress}
              onUpdateIdentity={(playerName, affiliation) => {
                setArenaProgress((prev) => {
                  const next = { ...prev, playerName, affiliation };
                  saveArenaProgress(next);
                  return next;
                });
              }}
              onStartChallenge={handleStartArenaChallenge}
              onInspectSubmission={handleInspectJudgeSubmission}
              onClose={() => setIsArenaModalOpen(false)}
            />
          </React.Suspense>
        </ChunkErrorBoundary>
      )}

      {/* ==================== FLOATING STEP-BY-STEP WORKFLOW GUIDE ==================== */}
      {isWorkflowGuideOpen && !isLaunchSplashOpen && (!isZenMode || isMobileViewport) && (
        <WorkflowGuidePanel
          lang={lang}
          activeGuideId={activeWorkflowGuideId}
          onChangeGuideId={setActiveWorkflowGuideId}
          mosfetCount={extraction.mosfets.length}
          hasReplayReady={Boolean(isTranPayloadFresh && latestTranPayload)}
          isAnyModalOpen={
            isAnyModalOpen ||
            (isMobileViewport && (isMobileInspectorOpen || isMobileMenuOpen || isMobileLayersOpen))
          }
          isRtlStudioOpen={isRtlSynthModalOpen}
          isSchematicOpen={isSchematicEditorOpen}
          isMobileViewport={isMobileViewport}
          onAction={(actionId) => {
            if (actionId === 'open_rtl') {
              setIsRtlSynthModalOpen(true);
            } else if (actionId === 'open_sim') {
              setIsRightPanelOpen(true);
              if (isMobileViewport) setIsMobileInspectorOpen(true);
              setRightTab('sim');
            } else if (actionId === 'start_replay') {
              handleLaunchSiliconReplayFromMenu();
            } else if (actionId === 'open_3d_walk') {
              handleOpenSiliconWalk();
            } else if (actionId === 'open_schematic') {
              setIsSchematicEditorOpen(true);
            } else if (actionId === 'open_lvs') {
              setIsRightPanelOpen(true);
              if (isMobileViewport) setIsMobileInspectorOpen(true);
              setRightTab('lvs');
            } else if (actionId === 'open_drc') {
              setIsRightPanelOpen(true);
              if (isMobileViewport) setIsMobileInspectorOpen(true);
              setRightTab('drc');
            } else if (actionId === 'open_litho') {
              setIsLithoSimOpen(true);
            } else if (actionId === 'open_microscope') {
              setIsMicroscopeOpen(true);
            }
          }}
          onClose={() => setIsWorkflowGuideOpen(false)}
        />
      )}

      {/* ==================== MINIMALIST VECTOR LAUNCH SPLASH ==================== */}
      {isLaunchSplashOpen && (
        <LaunchSplash
          lang={lang}
          techName={tech.name}
          isReplay={isLaunchSplashReplay}
          onFinish={() => {
            setIsLaunchSplashOpen(false);
            setIsLaunchSplashReplay(false);
          }}
        />
      )}

      {/* ==================== CONCISE STARTUP WELCOME SCREEN ==================== */}
      <SmoothPresence
        open={isWelcomeOpen && !isLaunchSplashOpen}
        variant="modal"
        render={() => (
          <WelcomeModal
            lang={lang}
            onStartLayout={(dontShow) => dismissWelcome(dontShow)}
            onStartGuidedFlow={(dontShow) => {
              dismissWelcome(dontShow);
              setActiveWorkflowGuideId('cpu_asm');
              setIsWorkflowGuideOpen(true);
            }}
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
      />

      {/* ==================== NON-INTRUSIVE WHAT'S NEW (RETURNING USERS ONLY) ==================== */}
      {showWhatsNewToast &&
        !isLaunchSplashOpen &&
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
        !isLaunchSplashOpen &&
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

      <SmoothPresence
        open={isWhatsNewModalOpen}
        variant="modal"
        render={() => (
          <WhatsNewModal
            lang={lang}
            onTryExample={(exampleId) => handleLoadExample(exampleId)}
            onClose={() => setIsWhatsNewModalOpen(false)}
          />
        )}
      />

      <SmoothPresence
        open={isSettingsOpen}
        variant="modal"
        render={() => (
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
            uiAnimationsEnabled={uiAnimationsEnabled}
            onToggleUiAnimations={setUiAnimationsEnabled}
            onOpenWhatsNew={openWhatsNew}
            onReplaySplash={() => {
              setIsSettingsOpen(false);
              setIsLaunchSplashReplay(true);
              setIsLaunchSplashOpen(true);
            }}
            onClose={() => setIsSettingsOpen(false)}
          />
        )}
      />

      {/* ==================== FULL-SCREEN SCHEMATIC COMPOSER MODAL ==================== */}
      <SmoothPresence
        open={isSchematicEditorOpen}
        variant="fullscreen"
        render={() => (
          <SchematicEditorModal
            lang={lang}
            tech={tech}
            extractedMosfets={extraction.mosfets}
            extractedPassives={extraction.passives ?? []}
            extraction={extraction}
            layoutBoxes={flattened.boxes}
            layoutLabels={flattened.labels}
            layoutTopBoxes={activeBoxes}
            layoutTopLabels={activeLabels}
            layoutInstances={activeInstances}
            layoutCellLibrary={cellLibrary}
            currentCellName={cellName}
            hasExistingLayout={activeBoxes.length > 0 || activeInstances.length > 0}
            onPushSchematicToLayout={handlePushSchematicToLayout}
            onAppendSchematicDevices={handleAppendSchematicDevices}
            onSetGoldenLvsNetlist={handleSetGoldenLvsNetlist}
            onSyncGoldenLvsNetlistSilently={handleSyncGoldenLvsSilently}
            onClose={() => {
              setIsSchematicEditorOpen(false);
              setSchematicSaveTick((n) => n + 1);
            }}
          />
        )}
      />

      {/* ==================== MY PROJECTS, AUTO-SAVE & DISK SYNC MODAL ==================== */}
      <SmoothPresence
        open={isProjectsModalOpen}
        variant="modal"
        render={() => (
          <ProjectsModal
            lang={lang}
            projects={workspaceProjects}
            activeProjectId={activeProjectId}
            activeProjectName={activeProjectName}
            activeCellName={cellName}
            activeTechName={tech.name}
            activeMosfetCount={extraction.mosfets.length}
            activeBoxCount={boxes.length}
            saveStatus={projectSaveStatus}
            lastSavedAt={lastProjectSavedAt}
            linkedDiskFileName={linkedDiskFileName}
            cloudSessions={cloudSessions}
            cloudBusyProvider={cloudBusyProvider}
            cloudLastSummary={cloudLastSummary}
            cloudError={cloudError}
            onSelectProject={(id) => {
              void handleOpenWorkspaceProject(id);
            }}
            onCreateNewProject={(name) => {
              void handleCreateNewProject(name);
            }}
            onRenameProject={(id, nextName) => {
              void handleRenameWorkspaceProject(id, nextName);
            }}
            onDuplicateProject={(id) => {
              void handleDuplicateWorkspaceProject(id);
            }}
            onDeleteProject={(id) => {
              void handleDeleteWorkspaceProject(id);
            }}
            onExportProjectJson={(id) => handleExportProjectJson(id)}
            onExportWorkspaceBundle={() => {
              void handleExportWorkspaceBundle();
            }}
            onSaveNow={() => {
              void handleSaveWorkspaceNow();
            }}
            onOpenDiskFile={() => {
              void handleOpenLocalDiskFile();
            }}
            onSaveAsDiskFile={() => {
              void handleSaveAsDiskFile();
            }}
            onUnlinkDiskFile={handleUnlinkDiskFile}
            onImportFromUpload={() => {
              fileInputRef.current?.click();
            }}
            onConnectCloud={(provider) => {
              void handleConnectCloud(provider);
            }}
            onDisconnectCloud={handleDisconnectCloud}
            onSyncCloud={(provider) => {
              void handleSyncCloud(provider);
            }}
            onClose={() => setIsProjectsModalOpen(false)}
          />
        )}
      />

      {/* ==================== FULL-SCREEN RTL / BOOLEAN → HIERARCHICAL GDSII STUDIO ==================== */}
      {isRtlSynthModalOpen && (
        <RtlSynthModal
          lang={lang}
          tech={tech}
          hasExistingCanvasContent={activeBoxes.length > 0 || activeInstances.length > 0}
          editMacroTarget={activeRtlMacroTarget}
          isGuideOpen={isWorkflowGuideOpen}
          onToggleGuide={() => setIsWorkflowGuideOpen((v) => !v)}
          onApplySynthesizedLayout={handleApplySynthesizedLayout}
          onInsertSynthesizedMacro={handleInsertSynthesizedMacro}
          onUpdateMacroInPlace={handleUpdateSynthesizedMacroInPlace}
          onClose={() => {
            setIsRtlSynthModalOpen(false);
            setRtlEditTargetCellId(null);
          }}
        />
      )}

      {/* ==================== CLASSROOM LAB SIGN-OFF CERTIFICATE & SHARE URL MODAL ==================== */}
      <SmoothPresence
        open={isLabReportModalOpen}
        variant="modal"
        render={() => (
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
      />

      {/* ==================== FULL-SCREEN INTERACTIVE VLSI 101 → PRO TEXTBOOK MODAL ==================== */}
      <SmoothPresence
        open={isTextbookOpen && textbookViewMode === 'modal'}
        variant="modal"
        render={() => (
          <VlsiTextbookModal
            lang={lang}
            viewMode={textbookViewMode}
            onChangeViewMode={setTextbookViewMode}
            onClose={() => setIsTextbookOpen(false)}
            onExecuteAction={handleExecuteTextbookAction}
            justLaunchedActionId={justLaunchedTextbookActionId}
          />
        )}
      />
      </React.Suspense>
      </ChunkErrorBoundary>

      {/* ==================== STUDENT QUICK GUIDE & ABOUT MODAL ==================== */}
      {isHelpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="VLSI Studio Quick Guide & About"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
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
                  <b>3. Smart Wire Routing, Auto-Via &amp; Multi-Metal Stack (M1–M6):</b>
                  <br />• Press <b>W</b> for interactive <b>Wire</b> routing: click an
                  existing bus to continue at its exact width (<b>Wire Continue</b>),
                  or route onto any open subcell/PCell pin or wide metal surface —{' '}
                  <b>Smart Pin Magnet</b> automatically inserts Zero-DRC{' '}
                  <b>Contact / Via 1–5</b> staircases (<b>Tab</b> to accept, hold{' '}
                  <b>Alt</b> to bypass, <b>PgUp / PgDn</b> for manual vias,{' '}
                  <b>Shift+Scroll</b> or <b>[ / ]</b> for width).
                </p>
                <p>
                  <b>4. Ports, Bulk Ties &amp; Pro SPICE / Oscilloscope:</b>
                  <br />• Bias the N-Well to <b>VDD</b> with <b>N-Tap (3)</b> +{' '}
                  <b>Contact (6)</b>, and P-Substrate to <b>GND</b> with{' '}
                  <b>P-Tap (4)</b> + <b>Contact (6)</b>. Open <b>Sim → Scope</b> to
                  drive or un-drive (<b>Hi-Z</b>) any pin, switch{' '}
                  <b>Pulse / Step u(t) / SIN / DC</b>, and tune <b>T_stop</b> &amp;{' '}
                  <b>Period</b> live, or export <b>.cir / .spice / CSV</b>.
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
                  <b>3. Akıllı Hat Çizimi, Auto-Via &amp; Çok Katmanlı Metal (M1–M6):</b>
                  <br />• <b>W</b> ile <b>Hat (Wire)</b> aracında mevcut bir baraya
                  tıklayıp aynı genişlikle devam edebilir (<b>Wire Continue</b>),
                  açık pinlere veya geniş metal yüzeylere yaklaştığınızda{' '}
                  <b>Akıllı Pin Mıknatısı</b> ile sıfır-DRC{' '}
                  <b>Contact / Via 1–5</b> merdivenini otomatik ekleyebilirsiniz (
                  <b>Tab</b>: kabul, <b>Alt</b>: serbest çizim,{' '}
                  <b>PgUp / PgDn</b>: manuel via, <b>Shift+Tekerlek</b>: genişlik).
                </p>
                <p>
                  <b>4. Portlar, Gövde (Bulk) ve Pro SPICE / Osiloskop:</b>
                  <br />• N-Well kuyusunu VDD&apos;ye bağlamak için{' '}
                  <b>N-Tap (3)</b> + <b>Contact (6)</b>; substratı GND&apos;ye
                  bağlamak için <b>P-Tap (4)</b> + <b>Contact (6)</b> koyun.{' '}
                  <b>Sim → Scope</b> ekranından her pini sürüp kapatabilir (
                  <b>Hi-Z</b>), <b>Darbe / Basamak u(t) / SIN / DC</b>,{' '}
                  <b>T_stop</b> ve <b>Periyot</b> ayarlarını canlı değiştirip{' '}
                  <b>.cir / .spice / CSV</b> indirebilirsiniz.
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
