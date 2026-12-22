import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpLeft,
  Box,
  BoxSelect,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  FlipHorizontal2,
  FolderInput,
  GitCompare,
  GitFork,
  HelpCircle,
  Layers,
  Maximize2,
  MoreHorizontal,
  MousePointer2,
  PackagePlus,
  Plus,
  Redo2,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Ungroup,
  Wand2,
  Waypoints,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  getPdkPassiveCatalog,
  parseSpiceEngValue,
  pickDefaultCapacitorModel,
  pickDefaultResistorModel,
  solveCapacitorGeometry,
  solveResistorGeometry,
} from '../data/pdkDeviceCatalog';
import { inspectUserPdkDeck } from '../engine/userPdkSpiceAdapter';
import {
  AutoLayoutSummary,
  CompKind,
  SchematicComp,
  SchematicSnapshot,
  SchematicSubcellLibrary,
  SchematicWire,
  SubcellPinDef,
  SymbolStyle,
  appendLayoutMosfetsToSchematic,
  autoTidySchematic,
  computeLayoutMosfetSignature,
  computeSchematicLabelWidth,
  computeSubcellSymbolGeometry,
  diffLayoutAgainstSchematic,
  getWorldPins,
  ptKey,
  removeDeletedDevicesFromSchematic,
  transformLocal,
} from '../engine/schematicAutoLayout';
import {
  buildHierarchicalSchematicFromLayoutSrefs,
  countSubcellFlatDevices,
  countSubcellUsage,
  createSubcellFromSheet,
  detectLayoutSchematicHierarchyMismatch,
  detectSubcellCycle,
  extractSelectionIntoSubcell,
  flattenSubcellInstanceInPlace,
  forkSubcellInstanceMaster,
  inferSubcellPinsFromSchematic,
  makeSubcellInstanceComp,
  previewSelectionSubcellPins,
  reattachParentSheetAfterMasterSync,
  sanitizeSpiceSubcktName,
  syncSubcellInstancesInComps,
  updateMasterSubcellAndSync,
} from '../engine/schematicHierarchy';
import {
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  runLvsVerification,
} from '../engine/lvsEngine';
import { getGuideText, VERIFICATION_GUIDES } from '../data/verificationGuides';
import {
  buildComposerPublicationSvg,
  downloadSvgAsPng,
  downloadSvgFile,
} from '../engine/svgPublicationExport';
import {
  buildBatchedSchematicWires,
  buildSubcellRenderMetaCache,
  computeSchematicCompBounds,
  computeSchematicLodTier,
  computeSchematicWireBounds,
  computeSchematicWorldViewport,
  getProxyFillStrokeForComp,
  schematicRectsOverlap,
} from '../engine/schematicLod';
import {
  GRID,
  HIERARCHICAL_SCHEMATIC_TEMPLATES,
  HierarchicalSchematicTemplate,
  HierarchyNavFrame,
  SCHEMATIC_TEMPLATES,
  SchematicEditorModalProps,
  SchematicTemplate,
  analyzeSchematic,
  buildDefaultSubcellLibrary,
  buildFromLayoutMosfets,
  getPersistedSchematicDraft,
  makeManhattanPoints,
  normalizeSchematicWires,
  pointOnOrthoSeg,
  setPersistedSchematicDraft,
  slideSchematicWireSegment,
  snap,
  stretchSchematicWiresForDrag,
} from '../engine/schematicDraftStore';

export * from '../engine/schematicDraftStore';

export const SchematicEditorModal: React.FC<SchematicEditorModalProps> = ({
  lang,
  tech,
  extractedMosfets,
  extractedPassives = [],
  extraction,
  layoutBoxes = [],
  layoutLabels = [],
  layoutTopBoxes = [],
  layoutTopLabels = [],
  layoutInstances = [],
  layoutCellLibrary = {},
  currentCellName,
  hasExistingLayout,
  onPushSchematicToLayout,
  onAppendSchematicDevices,
  onSetGoldenLvsNetlist,
  onSyncGoldenLvsNetlistSilently,
  onClose,
}) => {
  const hasAnyLayoutDevices = extractedMosfets.length > 0 || extractedPassives.length > 0;
  const hasHierarchicalLayoutSrefs = useMemo(
    () =>
      layoutInstances.some((inst) => {
        const def = layoutCellLibrary[inst.cellId];
        if (!def) return false;
        if (
          def.pcellParams &&
          (def.pcellParams.kind === 'mosfet' ||
            def.pcellParams.kind === 'poly_res' ||
            def.pcellParams.kind === 'mim_cap' ||
            def.pcellParams.kind === 'mom_cap' ||
            def.pcellParams.kind === 'guard_ring' ||
            def.pcellParams.kind === 'substrate_tap')
        ) {
          return false;
        }
        return def.boxes.length >= 4 || (def.instances?.length ?? 0) > 0;
      }),
    [layoutInstances, layoutCellLibrary]
  );
  const initialLayoutSignature = useMemo(
    () => computeLayoutMosfetSignature(extractedMosfets, extractedPassives),
    [extractedMosfets, extractedPassives]
  );
  const [initialFallbackSnap] = useState<SchematicSnapshot | null>(() => {
    if (getPersistedSchematicDraft() || !hasAnyLayoutDevices) return null;
    if (hasHierarchicalLayoutSrefs && extraction) {
      const builtHier = buildHierarchicalSchematicFromLayoutSrefs(
        layoutTopBoxes,
        layoutTopLabels,
        layoutInstances,
        layoutCellLibrary,
        extraction,
        tech,
        buildDefaultSubcellLibrary()
      );
      if (builtHier.blockCount > 0) {
        return { comps: builtHier.comps, wires: builtHier.wires, subcells: builtHier.subcells };
      }
    }
    return buildFromLayoutMosfets(extractedMosfets, extractedPassives);
  });
  const [cellName, setCellName] = useState<string>(
    () =>
      getPersistedSchematicDraft()?.cellName ??
      (initialFallbackSnap ? currentCellName || 'SCH_FROM_LAYOUT' : SCHEMATIC_TEMPLATES[0].cellName)
  );
  const [comps, setComps] = useState<SchematicComp[]>(() =>
    JSON.parse(
      JSON.stringify(
        getPersistedSchematicDraft()?.comps ??
          initialFallbackSnap?.comps ??
          SCHEMATIC_TEMPLATES[0].comps
      )
    )
  );
  const [wires, setWires] = useState<SchematicWire[]>(() =>
    JSON.parse(
      JSON.stringify(
        getPersistedSchematicDraft()?.wires ??
          initialFallbackSnap?.wires ??
          SCHEMATIC_TEMPLATES[0].wires
      )
    )
  );
  const [subcells, setSubcells] = useState<SchematicSubcellLibrary>(() => ({
    ...buildDefaultSubcellLibrary(),
    ...(initialFallbackSnap?.subcells
      ? JSON.parse(JSON.stringify(initialFallbackSnap.subcells))
      : {}),
    ...(getPersistedSchematicDraft()?.subcells
      ? JSON.parse(JSON.stringify(getPersistedSchematicDraft()?.subcells))
      : {}),
  }));
  const [hierarchyStack, setHierarchyStack] = useState<HierarchyNavFrame[]>([]);
  const [placingSubcellId, setPlacingSubcellId] = useState<string | null>(null);
  const [showErcHelp, setShowErcHelp] = useState<boolean>(false);
  const [spiceViewMode, setSpiceViewMode] = useState<'hier' | 'flat'>('hier');
  const [createSubcellModal, setCreateSubcellModal] = useState<{
    mode: 'sheet' | 'selection';
    name: string;
    symbolStyle: SymbolStyle;
    wrapSheet: boolean;
    pins: Array<SubcellPinDef & { included: boolean }>;
    error?: string;
  } | null>(null);
  const [lastSyncedLayoutSig, setLastSyncedLayoutSig] = useState<string | undefined>(
    () => getPersistedSchematicDraft()?.lastSyncedLayoutSignature
  );

  const activeSubcellId =
    hierarchyStack.length > 0 ? hierarchyStack[hierarchyStack.length - 1].subcellId : null;

  // Live master library reflecting real-time edits when descended inside a subcell!
  const liveSubcells = useMemo<SchematicSubcellLibrary>(() => {
    if (!activeSubcellId || !subcells[activeSubcellId]) return subcells;
    const { nextSubcells } = updateMasterSubcellAndSync(
      activeSubcellId,
      comps,
      wires,
      [],
      subcells,
      { name: cellName }
    );
    return nextSubcells;
  }, [activeSubcellId, subcells, comps, wires, cellName]);

  // Live top-level sheet (always synced with any live edits inside descended subcells!)
  const rootSheet = useMemo(() => {
    if (hierarchyStack.length === 0) {
      return {
        cellName,
        comps: syncSubcellInstancesInComps(comps, liveSubcells),
        wires,
      };
    }
    const base = hierarchyStack[0];
    return {
      cellName: base.parentCellName,
      comps: syncSubcellInstancesInComps(base.parentComps, liveSubcells),
      wires: base.parentWires,
    };
  }, [hierarchyStack, cellName, comps, wires, liveSubcells]);

  useEffect(() => {
    setPersistedSchematicDraft({
      cellName: rootSheet.cellName,
      comps: JSON.parse(JSON.stringify(rootSheet.comps)),
      wires: JSON.parse(JSON.stringify(rootSheet.wires)),
      subcells: JSON.parse(JSON.stringify(liveSubcells)),
      lastSyncedLayoutSignature: lastSyncedLayoutSig,
    });
  }, [rootSheet, liveSubcells, lastSyncedLayoutSig]);
  const [past, setPast] = useState<SchematicSnapshot[]>([]);
  const [future, setFuture] = useState<SchematicSnapshot[]>([]);

  const [tool, setTool] = useState<'select' | 'wire' | 'place'>('select');
  const [placingKind, setPlacingKind] = useState<CompKind | null>(null);
  const [placeRot, setPlaceRot] = useState<0 | 1 | 2 | 3>(0);
  const [placeFlipX, setPlaceFlipX] = useState<boolean>(false);

  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [selectedWireIds, setSelectedWireIds] = useState<string[]>([]);
  const [highlightedNet, setHighlightedNet] = useState<string | null>(null);

  // Wiring state
  const [wireDraftPts, setWireDraftPts] = useState<Array<{ x: number; y: number }>>([]);
  const [wireBend, setWireBend] = useState<'hv' | 'vh'>('hv');
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number }>({ x: 300, y: 200 });

  // Viewport Pan & Zoom
  const [zoom, setZoom] = useState<number>(1.05);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 40, y: 25 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [panStart, setPanStart] = useState<{ mx: number; my: number; px: number; py: number }>({
    mx: 0,
    my: 0,
    px: 0,
    py: 0,
  });

  // Component Dragging + Orthogonal Rubber-Band Wire Stretching
  const [rubberBandWires, setRubberBandWires] = useState<boolean>(true);
  const [tidyNotice, setTidyNotice] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    startWorld: { x: number; y: number };
    initialComps: SchematicComp[];
    initialWires: SchematicWire[];
    originComps: SchematicComp[];
    originWires: SchematicWire[];
    movingIds: string[];
  } | null>(null);

  // Direct Orthogonal Wire Segment Sliding state (drag vertical wire left/right, horizontal up/down!)
  const [wireDragState, setWireDragState] = useState<{
    wireId: string;
    segIdx: number;
    axis: 'v' | 'h';
    origCoord: number;
    curCoord: number;
    netName: string;
    startWorld: { x: number; y: number };
    initialComps: SchematicComp[];
    initialWires: SchematicWire[];
  } | null>(null);
  const [hoveredWireSeg, setHoveredWireSeg] = useState<{ wireId: string; segIdx: number } | null>(null);

  const [copiedSpice, setCopiedSpice] = useState<boolean>(false);
  const [showSyncPrompt, setShowSyncPrompt] = useState<boolean>(false);
  const [pendingSheetConfirm, setPendingSheetConfirm] = useState<{
    titleEn: string;
    titleTr: string;
    subtitle?: string;
    bodyEn: string;
    bodyTr: string;
    confirmEn: string;
    confirmTr: string;
    onConfirm: () => void;
    altLabelEn?: string;
    altLabelTr?: string;
    onAlt?: () => void;
  } | null>(null);
  const [showLayoutSyncPrompt, setShowLayoutSyncPrompt] = useState<boolean>(() => {
    if (extractedMosfets.length === 0 && extractedPassives.length === 0) return false;
    if (initialFallbackSnap) return false;
    const initComps: SchematicComp[] =
      getPersistedSchematicDraft()?.comps ?? SCHEMATIC_TEMPLATES[0].comps;
    const initWires: SchematicWire[] =
      getPersistedSchematicDraft()?.wires ?? SCHEMATIC_TEMPLATES[0].wires;
    const initCell = getPersistedSchematicDraft()?.cellName ?? SCHEMATIC_TEMPLATES[0].cellName;
    const initSubcells: SchematicSubcellLibrary = {
      ...buildDefaultSubcellLibrary(),
      ...(getPersistedSchematicDraft()?.subcells ?? {}),
    };
    // Hierarchy mismatch check MUST run BEFORE flat LVS: wrapping a flat layout with `Make Subcell`
    // or flattening a subcell leaves flattened MOSFETs identical, so flat LVS would otherwise mask it!
    const initHierCheck = detectLayoutSchematicHierarchyMismatch(
      layoutInstances,
      layoutCellLibrary,
      initComps,
      initSubcells
    );
    if (initHierCheck.mismatch) return true;
    // If Layout is ALREADY 100% LVS-equivalent to this schematic (e.g. user simply finished
    // wiring a newly ECO-appended resistor on Layout!), never pop up a spurious sync prompt!
    let initialLvsFailed = false;
    if (extraction) {
      const initAnalysis = analyzeSchematic(initComps, initWires, initCell, tech, initSubcells);
      const refM = parseSpiceReferenceNetlist(initAnalysis.flatSpiceText, tech);
      const refP = parseSpiceReferencePassives(initAnalysis.flatSpiceText);
      if (refM.length > 0 || refP.length > 0) {
        const lvsCheck = runLvsVerification(
          refM,
          extraction,
          lang,
          12,
          refP,
          layoutBoxes,
          layoutLabels
        );
        if (lvsCheck.status === 'pass') return false;
        initialLvsFailed = true;
      }
    }
    const curSig = computeLayoutMosfetSignature(extractedMosfets, extractedPassives);
    const savedSig = getPersistedSchematicDraft()?.lastSyncedLayoutSignature;
    const diff = diffLayoutAgainstSchematic(
      extractedMosfets,
      initComps,
      extractedPassives,
      undefined,
      initSubcells
    );
    if (savedSig !== undefined) {
      // Prompt whenever Layout devices OR physical connections changed (and LVS is no longer clean!)
      return savedSig !== curSig && (diff.hasDeviceDiff || initialLvsFailed);
    }
    return diff.hasDeviceDiff || initialLvsFailed;
  });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const coordReadoutRef = useRef<HTMLSpanElement | null>(null);
  const lastCursorWorldRef = useRef<{ x: number; y: number }>({ x: 300, y: 200 });
  const [svgViewportSize, setSvgViewportSize] = useState<{ w: number; h: number }>({
    w: 1200,
    h: 800,
  });
  const [forceFullDetailExport, setForceFullDetailExport] = useState<boolean>(false);
  const [showAllNetPills, setShowAllNetPills] = useState<boolean>(false);
  const lastSyncedSpiceRef = useRef<string | null>(null);
  const propUndoArmedRef = useRef<boolean>(false);

  // Track SVG canvas pixel size for exact viewport frustum culling (zero DOM reads during pan/zoom!)
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const syncSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSvgViewportSize((prev) =>
          Math.abs(prev.w - r.width) < 4 && Math.abs(prev.h - r.height) < 4
            ? prev
            : { w: Math.round(r.width), h: Math.round(r.height) }
        );
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Active sheet analysis (what's on screen right now — either Top-Level or descended Subcell)
  const analysis = useMemo(
    () => analyzeSchematic(comps, wires, cellName, tech, liveSubcells),
    [comps, wires, cellName, tech, liveSubcells]
  );

  // 3-Tier Schematic LOD + Precomputed Bounds + Viewport Frustum Culling (60 FPS on 1,088+ MOS CPUs!)
  const subcellMetaCache = useMemo(
    () => buildSubcellRenderMetaCache(liveSubcells),
    [liveSubcells]
  );
  const compBoundsEntries = useMemo(
    () => comps.map((comp) => ({ comp, bounds: computeSchematicCompBounds(comp, subcellMetaCache) })),
    [comps, subcellMetaCache]
  );
  const wireBoundsEntries = useMemo(
    () => wires.map((wire) => ({ wire, bounds: computeSchematicWireBounds(wire) })),
    [wires]
  );
  const selectedCompSet = useMemo(() => new Set(selectedCompIds), [selectedCompIds]);
  const selectedWireSet = useMemo(() => new Set(selectedWireIds), [selectedWireIds]);
  const isLargeSheet = comps.length + wires.length > 160;
  const schematicLodTier = computeSchematicLodTier(
    zoom,
    comps.length,
    wires.length,
    forceFullDetailExport
  );
  const useFrustumCulling = isLargeSheet && !forceFullDetailExport;
  const worldViewport = useMemo(
    () => computeSchematicWorldViewport(pan, zoom, svgViewportSize.w, svgViewportSize.h),
    [pan.x, pan.y, zoom, svgViewportSize.w, svgViewportSize.h]
  );
  const visibleComps = useMemo(() => {
    if (!useFrustumCulling) return comps;
    const out: SchematicComp[] = [];
    for (let i = 0; i < compBoundsEntries.length; i++) {
      const e = compBoundsEntries[i];
      if (selectedCompSet.has(e.comp.id) || schematicRectsOverlap(e.bounds, worldViewport)) {
        out.push(e.comp);
      }
    }
    return out;
  }, [useFrustumCulling, comps, compBoundsEntries, selectedCompSet, worldViewport]);
  const visibleWires = useMemo(() => {
    if (!useFrustumCulling) return wires;
    const out: SchematicWire[] = [];
    for (let i = 0; i < wireBoundsEntries.length; i++) {
      const e = wireBoundsEntries[i];
      if (selectedWireSet.has(e.wire.id) || schematicRectsOverlap(e.bounds, worldViewport)) {
        out.push(e.wire);
      }
    }
    return out;
  }, [useFrustumCulling, wires, wireBoundsEntries, selectedWireSet, worldViewport]);
  const batchUnselectedWires =
    !forceFullDetailExport &&
    (schematicLodTier >= 1 || (isPanning && visibleWires.length > 80));
  const batchedWires = useMemo(
    () =>
      buildBatchedSchematicWires(
        visibleWires,
        analysis.wireNetMap,
        selectedWireSet,
        highlightedNet,
        batchUnselectedWires
      ),
    [visibleWires, analysis.wireNetMap, selectedWireSet, highlightedNet, batchUnselectedWires]
  );
  const visibleJunctionDots = useMemo(() => {
    if (!forceFullDetailExport && (schematicLodTier === 2 || (isLargeSheet && zoom < 0.35))) {
      return [] as typeof analysis.junctionDots;
    }
    if (!useFrustumCulling) return analysis.junctionDots;
    return analysis.junctionDots.filter(
      (dot) =>
        dot.x >= worldViewport.minX &&
        dot.x <= worldViewport.maxX &&
        dot.y >= worldViewport.minY &&
        dot.y <= worldViewport.maxY
    );
  }, [forceFullDetailExport, schematicLodTier, isLargeSheet, zoom, useFrustumCulling, analysis.junctionDots, worldViewport]);

  // Prioritize primary port / rail nets in sidebar and cap pill DOM count on 500+ net CPUs
  const sidebarNetsDisplay = useMemo(() => {
    const all = analysis.distinctNets;
    if (showAllNetPills || all.length <= 60) {
      return { shown: all, hiddenCount: 0 };
    }
    const priority: string[] = [];
    const internal: string[] = [];
    for (const nm of all) {
      if (
        nm === highlightedNet ||
        nm === 'VDD' ||
        nm === 'GND' ||
        !/^N(_Y)?\d+$/i.test(nm)
      ) {
        priority.push(nm);
      } else {
        internal.push(nm);
      }
    }
    const merged = [...priority, ...internal];
    const limit = Math.max(48, Math.min(80, priority.length + 12));
    return {
      shown: merged.slice(0, limit),
      hiddenCount: Math.max(0, all.length - limit),
    };
  }, [analysis.distinctNets, showAllNetPills, highlightedNet]);

  const activeSpiceFullText =
    analysis.hasHierarchy && spiceViewMode === 'flat'
      ? analysis.flatSpiceText
      : analysis.spiceText;
  const activeSpicePreviewText = useMemo(() => {
    const lines = activeSpiceFullText.split('\n');
    if (lines.length <= 220) return activeSpiceFullText;
    return (
      lines.slice(0, 180).join('\n') +
      `\n* ... (+${lines.length - 180} more lines — click Copy or .cir to export full netlist)`
    );
  }, [activeSpiceFullText]);

  // Detect top-level disconnected/unpowered MOSFET islands (e.g. freshly imported unwired PCells)
  const unpoweredIslandNames = useMemo(() => {
    if (hierarchyStack.length > 0) return [] as string[];
    const mosList = parseSpiceReferenceNetlist(analysis.flatSpiceText, tech);
    const pasList = parseSpiceReferencePassives(analysis.flatSpiceText);
    if (mosList.length === 0) return [] as string[];
    const isRail = (n: string) => {
      const u = n.trim().toUpperCase();
      return u === 'VDD' || u === 'VCC' || u === 'GND' || u === 'VSS' || u === '0';
    };
    const total = mosList.length + pasList.length;
    const parent = Array.from({ length: total }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const firstDev = new Map<string, number>();
    const link = (raw: string, idx: number) => {
      const k = raw.trim().toUpperCase();
      if (!k || k === 'NC') return;
      const p = firstDev.get(k);
      if (p === undefined) firstDev.set(k, idx);
      else parent[find(p)] = find(idx);
    };
    mosList.forEach((m, i) => {
      link(m.gateNet, i);
      link(m.drainNet, i);
      link(m.sourceNet, i);
    });
    pasList.forEach((p, idx) => {
      const d = mosList.length + idx;
      link(p.nodeA, d);
      link(p.nodeB, d);
    });
    const clusterHasRail = new Map<number, boolean>();
    const clusterNames = new Map<number, string[]>();
    mosList.forEach((m, i) => {
      const r = find(i);
      const list = clusterNames.get(r) || [];
      list.push(m.id);
      clusterNames.set(r, list);
      if (isRail(m.gateNet) || isRail(m.drainNet) || isRail(m.sourceNet)) {
        clusterHasRail.set(r, true);
      }
    });
    pasList.forEach((p, idx) => {
      const r = find(mosList.length + idx);
      if (isRail(p.nodeA) || isRail(p.nodeB)) clusterHasRail.set(r, true);
    });
    const out: string[] = [];
    for (const [r, names] of clusterNames.entries()) {
      if (!clusterHasRail.get(r)) out.push(...names);
    }
    return out;
  }, [analysis.flatSpiceText, tech, hierarchyStack.length]);

  // Always-top-level analysis (used for chip-wide LVS, Push-to-Layout ECO & Full SDL Rebuild!)
  const topAnalysis = useMemo(
    () =>
      hierarchyStack.length === 0
        ? analysis
        : analyzeSchematic(rootSheet.comps, rootSheet.wires, rootSheet.cellName, tech, liveSubcells),
    [hierarchyStack.length, analysis, rootSheet, tech, liveSubcells]
  );

  const liveLvs = useMemo(() => {
    if (!extraction || topAnalysis.deviceCount === 0) return null;
    const refM = parseSpiceReferenceNetlist(topAnalysis.flatSpiceText, tech);
    const refP = parseSpiceReferencePassives(topAnalysis.flatSpiceText);
    return runLvsVerification(refM, extraction, lang, 12, refP, layoutBoxes, layoutLabels);
  }, [extraction, topAnalysis.flatSpiceText, topAnalysis.deviceCount, tech, lang, layoutBoxes, layoutLabels]);

  const layoutDiff = useMemo(
    () =>
      diffLayoutAgainstSchematic(
        extractedMosfets,
        rootSheet.comps,
        extractedPassives,
        topAnalysis.mosPinNets,
        liveSubcells
      ),
    [extractedMosfets, rootSheet.comps, extractedPassives, topAnalysis.mosPinNets, liveSubcells]
  );
  const layoutHierarchyMismatch = useMemo(
    () =>
      detectLayoutSchematicHierarchyMismatch(
        layoutInstances,
        layoutCellLibrary,
        rootSheet.comps,
        liveSubcells
      ),
    [layoutInstances, layoutCellLibrary, rootSheet.comps, liveSubcells]
  );
  const hasUnsyncedLayoutChanges =
    hasAnyLayoutDevices &&
    (layoutHierarchyMismatch.mismatch ||
      (liveLvs?.status !== 'pass' &&
        (layoutDiff.hasDeviceDiff ||
          (lastSyncedLayoutSig !== undefined && lastSyncedLayoutSig !== initialLayoutSignature))));

  const commitChange = useCallback(
    (nextComps: SchematicComp[], nextWires: SchematicWire[]) => {
      setPast((p) => [
        ...p.slice(-60),
        {
          comps: JSON.parse(JSON.stringify(comps)),
          wires: JSON.parse(JSON.stringify(wires)),
        },
      ]);
      setFuture([]);
      setComps(nextComps);
      setWires(nextWires);
    },
    [comps, wires]
  );

  const pushPropUndoOnce = useCallback(() => {
    if (propUndoArmedRef.current) return;
    propUndoArmedRef.current = true;
    setPast((p) => [
      ...p.slice(-60),
      {
        comps: JSON.parse(JSON.stringify(comps)),
        wires: JSON.parse(JSON.stringify(wires)),
      },
    ]);
    setFuture([]);
  }, [comps, wires]);

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [
      { comps: JSON.parse(JSON.stringify(comps)), wires: JSON.parse(JSON.stringify(wires)) },
      ...f,
    ]);
    setComps(prev.comps);
    setWires(prev.wires);
  }, [past, comps, wires]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const nxt = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [
      ...p,
      { comps: JSON.parse(JSON.stringify(comps)), wires: JSON.parse(JSON.stringify(wires)) },
    ]);
    setComps(nxt.comps);
    setWires(nxt.wires);
  }, [future, comps, wires]);

  // Capture initial top-level SPICE snapshot (preserving hierarchy!) on modal open so we know if user edited devices or blocks!
  useEffect(() => {
    if (lastSyncedSpiceRef.current === null) {
      lastSyncedSpiceRef.current = topAnalysis.spiceText;
    }
  }, [topAnalysis.spiceText]);

  const hasUnsyncedChanges =
    topAnalysis.deviceCount > 0 &&
    lastSyncedSpiceRef.current !== null &&
    topAnalysis.spiceText !== lastSyncedSpiceRef.current;

  const handleRequestSwitchToLayout = () => {
    if (hasUnsyncedChanges) {
      setShowSyncPrompt(true);
    } else {
      onClose();
    }
  };

  const isCompactSchematicNow = () =>
    typeof window !== 'undefined' &&
    (window.innerWidth < 1024 || (window.innerHeight < 540 && window.innerWidth < 1100));
  const isTouchPrimaryNow = () =>
    typeof window !== 'undefined' &&
    (Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
      Boolean(window.matchMedia?.('(hover: none)').matches));
  const [isCompactSchematic, setIsCompactSchematic] = useState<boolean>(isCompactSchematicNow);
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(isTouchPrimaryNow);
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'palette' | 'inspector'>('none');
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);
  const [mobileMultiSelect, setMobileMultiSelect] = useState<boolean>(false);

  useEffect(() => {
    const mqCoarse = window.matchMedia?.('(pointer: coarse)');
    const mqHover = window.matchMedia?.('(hover: none)');
    const syncTouch = () => {
      const touch = isTouchPrimaryNow();
      setIsTouchDevice(touch);
      if (!touch) setMobileMultiSelect(false);
    };
    const onFirstTouch = () => setIsTouchDevice(true);
    mqCoarse?.addEventListener?.('change', syncTouch);
    mqHover?.addEventListener?.('change', syncTouch);
    window.addEventListener('touchstart', onFirstTouch, { passive: true, once: true });
    return () => {
      mqCoarse?.removeEventListener?.('change', syncTouch);
      mqHover?.removeEventListener?.('change', syncTouch);
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, []);

  const showTouchMultiUi = isCompactSchematic && isTouchDevice;
  const [marqueeBox, setMarqueeBox] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    additive: boolean;
  } | null>(null);
  const [longPressRing, setLongPressRing] = useState<{ x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const lastTouchTsRef = useRef<number>(0);
  const touchGestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch' | 'comp' | 'wireSeg' | 'marquee';
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
    pinchDist: number;
    pinchZoom: number;
    pinchMidX: number;
    pinchMidY: number;
    pinchPanX: number;
    pinchPanY: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
    pinchDist: 0,
    pinchZoom: 1,
    pinchMidX: 0,
    pinchMidY: 0,
    pinchPanX: 0,
    pinchPanY: 0,
  });

  const clearSchLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (tool !== 'select') {
      setMobileMultiSelect(false);
      setMarqueeBox(null);
    }
  }, [tool]);

  useEffect(() => () => clearSchLongPress(), [clearSchLongPress]);

  const selectedComp = useMemo(
    () => (selectedCompIds.length === 1 ? comps.find((c) => c.id === selectedCompIds[0]) || null : null),
    [comps, selectedCompIds]
  );

  const liveSubcellsRef = useRef<SchematicSubcellLibrary>(liveSubcells);
  liveSubcellsRef.current = liveSubcells;

  const fitViewFor = useCallback(
    (targetComps: SchematicComp[], subcellLib?: SchematicSubcellLibrary) => {
      if (targetComps.length === 0) {
        setZoom(1.05);
        setPan({ x: 40, y: 25 });
        return;
      }
      const lib = subcellLib ?? liveSubcellsRef.current;
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const c of targetComps) {
        let halfW = 95;
        let halfH = 60;
        if (c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out') {
          halfW = Math.max(75, computeSchematicLabelWidth(c.name) / 2 + 28);
        } else if (c.kind === 'subcell') {
          const master = c.subcellId ? lib[c.subcellId] : undefined;
          const pins = master?.pins ?? c.symbolPins ?? [];
          const geom = computeSubcellSymbolGeometry(
            pins,
            master?.name ?? c.subcellName ?? c.name,
            master?.symbolStyle ?? c.symbolStyle ?? 'ic_block'
          );
          const rotSwap = c.rot90 === 1 || c.rot90 === 3;
          halfW = (rotSwap ? geom.halfH : geom.halfW) + 40;
          halfH = (rotSwap ? geom.halfW : geom.halfH) + 46;
        }
        minX = Math.min(minX, c.x - halfW);
        maxX = Math.max(maxX, c.x + halfW);
        minY = Math.min(minY, c.y - halfH);
        maxY = Math.max(maxY, c.y + halfH);
      }
      const svg = svgRef.current;
      const rect = svg ? svg.getBoundingClientRect() : null;
      const vw = rect && rect.width > 120 ? rect.width : 800;
      const vh = rect && rect.height > 120 ? rect.height : 600;
      const compactDockPad = isCompactSchematicNow() ? 64 : 0;
      const usableH = Math.max(160, vh - compactDockPad);
      const spanX = Math.max(200, maxX - minX);
      const spanY = Math.max(200, maxY - minY);
      const nextZ = Math.max(
        0.03,
        Math.min(1.4, Math.min((vw * 0.86) / spanX, (usableH * 0.86) / spanY))
      );
      setZoom(Number(nextZ.toFixed(3)));
      setPan({
        x: vw / 2 - ((minX + maxX) / 2) * nextZ,
        y: usableH / 2 - ((minY + maxY) / 2) * nextZ,
      });
    },
    []
  );

  useEffect(() => {
    const onResize = () => {
      const compact = isCompactSchematicNow();
      setIsCompactSchematic(compact);
      if (!compact) {
        setMobileDrawer('none');
        setMobileMoreOpen(false);
      }
      window.setTimeout(() => fitViewFor(initialCompsRef.current), 45);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [fitViewFor]);

  // Non-destructive Layout -> Schematic ECO Sync:
  // Updates finger multipliers & passive values/models in-place, removes deleted layout devices,
  // appends only genuinely new devices, AND verifies real LVS status!
  const handleAppendFromLayout = useCallback(() => {
    if (
      layoutDiff.addedDevices.length === 0 &&
      layoutDiff.addedPassives.length === 0 &&
      layoutDiff.multUpdates.length === 0 &&
      layoutDiff.passiveUpdates.length === 0 &&
      layoutDiff.removedCompIds.length === 0
    ) {
      setShowLayoutSyncPrompt(false);
      setLastSyncedLayoutSig(initialLayoutSignature);
      return;
    }
    const baseComps = rootSheet.comps;
    const baseWires = rootSheet.wires;
    const baseCellName = rootSheet.cellName;
    if (hierarchyStack.length > 0) {
      setSubcells(liveSubcells);
      setHierarchyStack([]);
    }
    const multMap = new Map(layoutDiff.multUpdates.map((u) => [u.compId, u.newMult]));
    const pasUpdMap = new Map(layoutDiff.passiveUpdates.map((u) => [u.compId, u]));
    let workComps =
      multMap.size > 0 || pasUpdMap.size > 0
        ? baseComps.map((c) => {
            if (multMap.has(c.id)) return { ...c, mult: multMap.get(c.id)! };
            const pu = pasUpdMap.get(c.id);
            if (pu) {
              return {
                ...c,
                value: pu.newValue || c.value,
                ...(pu.newModel ? { pdkModel: pu.newModel } : {}),
              };
            }
            return c;
          })
        : baseComps;
    let workWires = baseWires;

    if (layoutDiff.removedCompIds.length > 0) {
      const pruned = removeDeletedDevicesFromSchematic(
        workComps,
        workWires,
        layoutDiff.removedCompIds
      );
      workComps = pruned.comps;
      workWires = pruned.wires;
    }

    const eco =
      layoutDiff.addedDevices.length > 0 || layoutDiff.addedPassives.length > 0
        ? appendLayoutMosfetsToSchematic(
            workComps,
            workWires,
            layoutDiff.addedDevices,
            layoutDiff.addedPassives,
            topAnalysis.distinctNets
          )
        : {
            snapshot: { comps: workComps, wires: workWires },
            addedMosIds: [...Array.from(multMap.keys()), ...Array.from(pasUpdMap.keys())],
          };

    const nextCellName = baseComps.length === 0 ? currentCellName || baseCellName : baseCellName;
    if (nextCellName !== cellName) setCellName(nextCellName);
    commitChange(eco.snapshot.comps, eco.snapshot.wires);
    setSelectedCompIds(eco.addedMosIds);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextAnalysis = analyzeSchematic(
      eco.snapshot.comps,
      eco.snapshot.wires,
      nextCellName,
      tech,
      liveSubcells
    );
    const nextSpice = nextAnalysis.flatSpiceText;
    lastSyncedSpiceRef.current = nextSpice;
    onSyncGoldenLvsNetlistSilently?.(nextSpice);
    let ecoLvsStatus: 'pass' | 'fail' | 'unknown' = 'unknown';
    let ecoLvsIssues = 0;
    if (extraction && nextAnalysis.deviceCount > 0) {
      const checkLvs = runLvsVerification(
        parseSpiceReferenceNetlist(nextSpice, tech),
        extraction,
        lang,
        12,
        parseSpiceReferencePassives(nextSpice),
        layoutBoxes,
        layoutLabels
      );
      ecoLvsStatus = checkLvs.status === 'pass' ? 'pass' : 'fail';
      ecoLvsIssues = checkLvs.issues.length;
    }
    const parts: string[] = [];
    if (layoutDiff.multUpdates.length > 0) {
      parts.push(
        layoutDiff.multUpdates.map((u) => `${u.compName} m=${u.oldMult}→${u.newMult}`).join(', ')
      );
    }
    if (layoutDiff.passiveUpdates.length > 0) {
      parts.push(
        layoutDiff.passiveUpdates.map((u) => `${u.compName} ${u.newValue}`).join(', ')
      );
    }
    if (layoutDiff.addedDevices.length > 0) {
      parts.push(
        lang === 'en'
          ? `+${layoutDiff.addedDevices.length} MOS${layoutDiff.addedFingerCount > layoutDiff.addedDevices.length ? ` (${layoutDiff.addedFingerCount}f)` : ''}`
          : `+${layoutDiff.addedDevices.length} MOS${layoutDiff.addedFingerCount > layoutDiff.addedDevices.length ? ` (${layoutDiff.addedFingerCount} parmak)` : ''}`
      );
    }
    if (layoutDiff.addedResCount > 0) parts.push(`+${layoutDiff.addedResCount} R`);
    if (layoutDiff.addedCapCount > 0) parts.push(`+${layoutDiff.addedCapCount} C`);
    if (layoutDiff.removedCompIds.length > 0) {
      parts.push(`-${layoutDiff.removedCompIds.length} ${lang === 'en' ? 'removed' : 'silindi'}`);
    }
    const lvsSuffix =
      ecoLvsStatus === 'pass'
        ? lang === 'en'
          ? 'LVS PASS ✓'
          : 'LVS TEMİZ ✓'
        : ecoLvsStatus === 'fail'
        ? lang === 'en'
          ? `LVS: ${ecoLvsIssues} issue(s)`
          : `LVS: ${ecoLvsIssues} fark`
        : lang === 'en'
        ? 'schematic updated'
        : 'şema güncellendi';
    setTidyNotice(
      lang === 'en'
        ? `Synced from Layout: ${parts.join(' · ')} — ${lvsSuffix}`
        : `Layout’tan senkronlandı: ${parts.join(' · ')} — ${lvsSuffix}`
    );
    window.setTimeout(() => setTidyNotice(null), 5000);
    window.setTimeout(() => fitViewFor(eco.snapshot.comps, liveSubcells), 25);
  }, [
    layoutDiff,
    rootSheet,
    hierarchyStack.length,
    liveSubcells,
    topAnalysis.distinctNets,
    extraction,
    layoutBoxes,
    layoutLabels,
    currentCellName,
    cellName,
    commitChange,
    initialLayoutSignature,
    tech,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  // Full Layout -> Schematic Rebuild (replaces sheet with topology-aware folded schematic + verifies real LVS!)
  const handleRebuildFromLayout = useCallback(() => {
    if (!hasAnyLayoutDevices) {
      setShowLayoutSyncPrompt(false);
      return;
    }
    if (hierarchyStack.length > 0) {
      setSubcells(liveSubcells);
      setHierarchyStack([]);
    }
    const imp = buildFromLayoutMosfets(extractedMosfets, extractedPassives);
    const nextCellName = currentCellName || 'SCH_FROM_LAYOUT';
    setCellName(nextCellName);
    commitChange(imp.comps, imp.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextAnalysis = analyzeSchematic(
      imp.comps,
      imp.wires,
      nextCellName,
      tech,
      liveSubcells
    );
    const nextSpice = nextAnalysis.flatSpiceText;
    lastSyncedSpiceRef.current = nextSpice;
    onSyncGoldenLvsNetlistSilently?.(nextSpice);
    const mosCount = imp.comps.filter((c) => c.kind === 'pmos' || c.kind === 'nmos').length;
    const pasCount = imp.comps.filter((c) => c.kind === 'res' || c.kind === 'cap').length;
    let rebuildLvsSuffix = lang === 'en' ? 'LVS PASS ✓' : 'LVS TEMİZ ✓';
    if (extraction && nextAnalysis.deviceCount > 0) {
      const checkLvs = runLvsVerification(
        parseSpiceReferenceNetlist(nextSpice, tech),
        extraction,
        lang,
        12,
        parseSpiceReferencePassives(nextSpice),
        layoutBoxes,
        layoutLabels
      );
      if (checkLvs.status !== 'pass') {
        rebuildLvsSuffix =
          lang === 'en'
            ? `LVS: ${checkLvs.issues.length} layout issue(s)`
            : `LVS: ${checkLvs.issues.length} layout sorunu`;
      }
    }
    setTidyNotice(
      lang === 'en'
        ? `Rebuilt schematic from Layout: ${mosCount} MOS${pasCount > 0 ? ` + ${pasCount} R/C` : ''} — ${rebuildLvsSuffix}`
        : `Şema Layout’tan sıfırdan kuruldu: ${mosCount} MOS${pasCount > 0 ? ` + ${pasCount} R/C` : ''} — ${rebuildLvsSuffix}`
    );
    window.setTimeout(() => setTidyNotice(null), 5000);
    window.setTimeout(() => fitViewFor(imp.comps, liveSubcells), 25);
  }, [
    hasAnyLayoutDevices,
    hierarchyStack.length,
    liveSubcells,
    extractedMosfets,
    extractedPassives,
    extraction,
    layoutBoxes,
    layoutLabels,
    currentCellName,
    commitChange,
    initialLayoutSignature,
    tech,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  // Hierarchical Layout SREF/AREF -> Block-Diagram Schematic Rebuild (enterable blocks + real LVS check!)
  const handleRebuildHierarchicalFromLayout = useCallback(() => {
    if (!hasAnyLayoutDevices || !extraction || !hasHierarchicalLayoutSrefs) {
      setShowLayoutSyncPrompt(false);
      return;
    }
    const built = buildHierarchicalSchematicFromLayoutSrefs(
      layoutTopBoxes,
      layoutTopLabels,
      layoutInstances,
      layoutCellLibrary,
      extraction,
      tech,
      liveSubcells
    );
    const nextCellName = currentCellName || 'HIER_FROM_LAYOUT';
    setHierarchyStack([]);
    setSubcells(built.subcells);
    setCellName(nextCellName);
    commitChange(built.comps, built.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
    const nextAnalysis = analyzeSchematic(
      built.comps,
      built.wires,
      nextCellName,
      tech,
      built.subcells
    );
    const nextHierSpice = nextAnalysis.spiceText;
    const nextFlatSpice = nextAnalysis.flatSpiceText;
    lastSyncedSpiceRef.current = nextHierSpice;
    onSyncGoldenLvsNetlistSilently?.(nextHierSpice);
    let lvsSuffix = lang === 'en' ? 'LVS PASS ✓' : 'LVS TEMİZ ✓';
    if (nextAnalysis.deviceCount > 0) {
      const checkLvs = runLvsVerification(
        parseSpiceReferenceNetlist(nextFlatSpice, tech),
        extraction,
        lang,
        12,
        parseSpiceReferencePassives(nextFlatSpice),
        layoutBoxes,
        layoutLabels
      );
      if (checkLvs.status !== 'pass') {
        lvsSuffix =
          lang === 'en'
            ? `LVS: ${checkLvs.issues.length} issue(s)`
            : `LVS: ${checkLvs.issues.length} fark`;
      }
    }
    setTidyNotice(
      lang === 'en'
        ? `Built Hierarchical Schematic: ${built.blockCount} block(s) (${nextAnalysis.mosCount}M${nextAnalysis.passiveCount > 0 ? ` + ${nextAnalysis.passiveCount}RC` : ''}) — ${lvsSuffix}`
        : `Hiyerarşik Blok Şema kuruldu: ${built.blockCount} blok (${nextAnalysis.mosCount}M${nextAnalysis.passiveCount > 0 ? ` + ${nextAnalysis.passiveCount}RC` : ''}) — ${lvsSuffix}`
    );
    window.setTimeout(() => setTidyNotice(null), 5500);
    window.setTimeout(() => fitViewFor(built.comps, built.subcells), 25);
  }, [
    hasAnyLayoutDevices,
    hasHierarchicalLayoutSrefs,
    extraction,
    layoutTopBoxes,
    layoutTopLabels,
    layoutInstances,
    layoutCellLibrary,
    layoutBoxes,
    layoutLabels,
    tech,
    liveSubcells,
    currentCellName,
    commitChange,
    initialLayoutSignature,
    lang,
    fitViewFor,
    onSyncGoldenLvsNetlistSilently,
  ]);

  // ==================== HIERARCHICAL NAVIGATION & SUBCELL AUTHORING ====================
  const handleDescendIntoSubcell = useCallback(
    (subcellId: string, instanceId = '', instanceName = '') => {
      const targetMaster = liveSubcells[subcellId];
      if (!targetMaster) return;
      // Flush any unsaved edits of the current level into `subcells` first so multi-level nesting stays 100% consistent
      const flushedLib = liveSubcells;
      setSubcells(flushedLib);
      const frame: HierarchyNavFrame = {
        parentCellName: cellName,
        parentComps: JSON.parse(JSON.stringify(comps)),
        parentWires: JSON.parse(JSON.stringify(wires)),
        parentPast: past,
        parentFuture: future,
        instanceId,
        instanceName: instanceName || targetMaster.name,
        subcellId,
      };
      const childComps: SchematicComp[] = JSON.parse(JSON.stringify(targetMaster.comps));
      const childWires: SchematicWire[] = JSON.parse(JSON.stringify(targetMaster.wires));
      setHierarchyStack((prev) => [...prev, frame]);
      setCellName(targetMaster.name);
      setComps(childComps);
      setWires(childWires);
      setPast([]);
      setFuture([]);
      setTool('select');
      setPlacingKind(null);
      setPlacingSubcellId(null);
      setWireDraftPts([]);
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setHighlightedNet(null);
      setDragState(null);
      setWireDragState(null);
      setMobileDrawer('none');
      setMobileMoreOpen(false);
      window.setTimeout(() => fitViewFor(childComps, flushedLib), 20);
    },
    [liveSubcells, cellName, comps, wires, past, future, fitViewFor]
  );

  const handleAscendToDepth = useCallback(
    (targetDepth: number) => {
      if (hierarchyStack.length === 0 || targetDepth >= hierarchyStack.length || targetDepth < 0) return;
      let workingLib: SchematicSubcellLibrary = { ...subcells };
      let curSubId: string | null = hierarchyStack[hierarchyStack.length - 1].subcellId;
      let curName = cellName;
      let curComps = comps;
      let curWires = wires;
      let curPast = past;
      let curFuture = future;
      const editedMasterName = curName;
      const editedSubId = curSubId;

      for (let idx = hierarchyStack.length - 1; idx >= targetDepth; idx--) {
        const frame = hierarchyStack[idx];
        const prevLibSnap = workingLib;
        let nextParentComps: SchematicComp[];
        if (curSubId && workingLib[curSubId]) {
          const synced = updateMasterSubcellAndSync(
            curSubId,
            curComps,
            curWires,
            frame.parentComps,
            workingLib,
            { name: curName }
          );
          workingLib = synced.nextSubcells;
          nextParentComps = synced.nextTopComps;
        } else {
          nextParentComps = syncSubcellInstancesInComps(frame.parentComps, workingLib);
        }
        // Automatically re-attach any parent wires/labels whose connected subcell pin shifted during master editing!
        const reattached = reattachParentSheetAfterMasterSync(
          frame.parentComps,
          nextParentComps,
          frame.parentWires,
          prevLibSnap,
          workingLib
        );
        curComps = reattached.comps;
        curWires = reattached.wires;
        curName = frame.parentCellName;
        curPast = frame.parentPast;
        curFuture = frame.parentFuture;
        curSubId = idx > 0 ? hierarchyStack[idx - 1].subcellId : null;
      }

      const nextStack = hierarchyStack.slice(0, targetDepth);
      setSubcells(workingLib);
      setHierarchyStack(nextStack);
      setCellName(curName);
      setComps(curComps);
      setWires(curWires);
      setPast(curPast);
      setFuture(curFuture);
      setTool('select');
      setPlacingKind(null);
      setPlacingSubcellId(null);
      setWireDraftPts([]);
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setHighlightedNet(null);
      setDragState(null);
      setWireDragState(null);
      setMobileDrawer('none');
      if (editedSubId) {
        const rootCompsForCount = nextStack.length === 0 ? curComps : nextStack[0].parentComps;
        const uses = countSubcellUsage(editedSubId, rootCompsForCount, workingLib);
        if (uses > 1) {
          setTidyNotice(
            lang === 'en'
              ? `Synced "${editedMasterName}" edits across all ${uses} instances ✓`
              : `"${editedMasterName}" değişiklikleri ${uses} bloğa senkronlandı ✓`
          );
          window.setTimeout(() => setTidyNotice(null), 3500);
        }
      }
      window.setTimeout(() => fitViewFor(curComps, workingLib), 20);
    },
    [hierarchyStack, subcells, cellName, comps, wires, past, future, lang, fitViewFor]
  );

  const startPlaceSubcell = useCallback(
    (subcellId: string) => {
      const def = liveSubcells[subcellId];
      if (!def) return;
      if (activeSubcellId && detectSubcellCycle(activeSubcellId, subcellId, liveSubcells)) {
        setTidyNotice(
          lang === 'en'
            ? `Blocked: cannot place "${def.name}" inside itself (cyclic hierarchy).`
            : `Engellendi: "${def.name}" kendi içine yerleştirilemez (döngüsel hiyerarşi).`
        );
        window.setTimeout(() => setTidyNotice(null), 4000);
        return;
      }
      setTool('place');
      setPlacingKind('subcell');
      setPlacingSubcellId(subcellId);
      setPlaceRot(0);
      setPlaceFlipX(false);
      setWireDraftPts([]);
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setMobileDrawer('none');
      setMobileMoreOpen(false);
    },
    [liveSubcells, activeSubcellId, lang]
  );

  const handleOpenCreateSubcellModal = useCallback(
    (mode: 'sheet' | 'selection') => {
      const baseRaw = mode === 'sheet' ? cellName || 'MY_SUBCELL' : 'SUB_BLOCK';
      const baseClean = sanitizeSpiceSubcktName(baseRaw, 'SUB_BLOCK');
      const existingNames = new Set(Object.values(liveSubcells).map((s) => s.name.toUpperCase()));
      let suggested = baseClean;
      let idx = 2;
      while (existingNames.has(suggested.toUpperCase())) {
        suggested = `${baseClean}_${idx++}`;
      }
      const detectedPins =
        mode === 'selection'
          ? previewSelectionSubcellPins(selectedCompIds, comps, wires, liveSubcells)
          : inferSubcellPinsFromSchematic(comps, wires, liveSubcells);
      setMobileDrawer('none');
      setCreateSubcellModal({
        mode,
        name: suggested,
        symbolStyle: 'ic_block',
        wrapSheet: false,
        pins: detectedPins.map((p) => ({ ...p, included: true })),
      });
    },
    [cellName, liveSubcells, selectedCompIds, comps, wires]
  );

  const handleConfirmCreateSubcell = useCallback(() => {
    if (!createSubcellModal) return;
    const cleanName = sanitizeSpiceSubcktName(createSubcellModal.name, '');
    if (!cleanName) {
      setCreateSubcellModal((prev) =>
        prev
          ? {
              ...prev,
              error: lang === 'en' ? 'Enter a valid block name.' : 'Geçerli bir blok adı girin.',
            }
          : null
      );
      return;
    }

    const chosenPins: SubcellPinDef[] = createSubcellModal.pins
      .filter((p) => p.included)
      .map(({ name, side, role }) => ({ name, side, role }));

    if (createSubcellModal.mode === 'selection') {
      const res = extractSelectionIntoSubcell(
        cleanName,
        selectedCompIds,
        comps,
        wires,
        liveSubcells,
        {
          symbolStyle: createSubcellModal.symbolStyle,
          ...(chosenPins.length > 0 ? { customPins: chosenPins } : {}),
        }
      );
      if (!res) {
        setCreateSubcellModal((prev) =>
          prev
            ? {
                ...prev,
                error:
                  lang === 'en'
                    ? 'Select at least one transistor, passive, or block first.'
                    : 'Önce en az bir transistör, pasif veya blok seçin.',
              }
            : null
        );
        return;
      }
      setSubcells(res.nextSubcells);
      commitChange(res.nextComps, res.nextWires);
      setSelectedCompIds([res.newInstance.id]);
      setSelectedWireIds([]);
      setCreateSubcellModal(null);
      setTidyNotice(
        lang === 'en'
          ? `Extracted "${res.newSubcell.name}" (${res.newSubcell.pins.length} pins) as ${res.newInstance.name} ✓`
          : `"${res.newSubcell.name}" (${res.newSubcell.pins.length} pin) → ${res.newInstance.name} bloğuna dönüştürüldü ✓`
      );
      window.setTimeout(() => setTidyNotice(null), 4500);
      return;
    }

    // Mode === 'sheet': Save current sheet as a reusable subcell master!
    const newDef = createSubcellFromSheet(cleanName, comps, wires, liveSubcells, {
      symbolStyle: createSubcellModal.symbolStyle,
      ...(chosenPins.length > 0 ? { customPins: chosenPins } : {}),
    });
    const nextLib: SchematicSubcellLibrary = {
      ...liveSubcells,
      [newDef.id]: newDef,
    };
    setSubcells(nextLib);

    if (createSubcellModal.wrapSheet && hierarchyStack.length === 0) {
      // Replace top sheet with a cleanly wired U1 instance + matching ports/rails (0 ERC!)
      const u1 = makeSubcellInstanceComp(newDef, 'U1', 380, 240, 0, false);
      const geom = computeSubcellSymbolGeometry(newDef.pins, newDef.name, newDef.symbolStyle);
      const wrapComps: SchematicComp[] = [u1];
      const wrapWires: SchematicWire[] = [];
      geom.pins.forEach((gp, idx) => {
        const px = u1.x + gp.lx;
        const py = u1.y + gp.ly;
        if (gp.name === 'VDD') {
          wrapComps.push({ id: `wr_vdd_${idx}`, kind: 'vdd', name: 'VDD', x: px, y: py - 20, rot90: 0, flipX: false });
        } else if (gp.name === 'GND') {
          wrapComps.push({ id: `wr_gnd_${idx}`, kind: 'gnd', name: 'GND', x: px, y: py + 20, rot90: 0, flipX: false });
        } else if (gp.side === 'right') {
          wrapWires.push({ id: `wr_w_${idx}`, points: [{ x: px, y: py }, { x: px + 40, y: py }] });
          wrapComps.push({ id: `wr_po_${idx}`, kind: 'port_out', name: gp.name, x: px + 80, y: py, rot90: 0, flipX: false });
        } else if (gp.side === 'left') {
          wrapWires.push({ id: `wr_w_${idx}`, points: [{ x: px - 40, y: py }, { x: px, y: py }] });
          wrapComps.push({ id: `wr_pi_${idx}`, kind: 'port_in', name: gp.name, x: px - 80, y: py, rot90: 0, flipX: false });
        } else {
          const dy = gp.side === 'top' ? -40 : 40;
          wrapWires.push({ id: `wr_w_${idx}`, points: [{ x: px, y: py }, { x: px, y: py + dy }] });
          wrapComps.push({ id: `wr_nl_${idx}`, kind: 'net_label', name: gp.name, x: px, y: py + dy, rot90: 0, flipX: false });
        }
      });
      commitChange(wrapComps, wrapWires);
      setSelectedCompIds([u1.id]);
      setSelectedWireIds([]);
      setCellName(`${newDef.name}_TOP`);
      window.setTimeout(() => fitViewFor(wrapComps, nextLib), 25);
    }

    setCreateSubcellModal(null);
    setTidyNotice(
      lang === 'en'
        ? `Saved "${newDef.name}" to Subcell Library (${newDef.pins.length} pins) ✓`
        : `"${newDef.name}" Alt Hücre Kütüphanesine kaydedildi (${newDef.pins.length} pin) ✓`
    );
    window.setTimeout(() => setTidyNotice(null), 4500);
  }, [createSubcellModal, selectedCompIds, comps, wires, liveSubcells, hierarchyStack.length, commitChange, fitViewFor, lang]);

  const handleFlattenSelectedSubcell = useCallback(() => {
    if (!selectedComp || selectedComp.kind !== 'subcell') return;
    const res = flattenSubcellInstanceInPlace(selectedComp.id, comps, wires, liveSubcells);
    if (!res) return;
    const blockName = selectedComp.name;
    commitChange(res.comps, res.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setTidyNotice(
      lang === 'en'
        ? `Flattened block "${blockName}" in place (Ctrl+Z to undo)`
        : `"${blockName}" bloğu yerinde açıldı (Ctrl+Z ile geri alınır)`
    );
    window.setTimeout(() => setTidyNotice(null), 4500);
  }, [selectedComp, comps, wires, liveSubcells, commitChange, lang]);

  const handleForkSelectedSubcell = useCallback(() => {
    if (!selectedComp || selectedComp.kind !== 'subcell') return;
    const res = forkSubcellInstanceMaster(selectedComp.id, comps, liveSubcells);
    if (!res) return;
    setSubcells(res.nextSubcells);
    commitChange(res.nextComps, wires);
    setTidyNotice(
      lang === 'en'
        ? `Created unique copy "${res.newMaster.name}" for ${selectedComp.name} ✓`
        : `${selectedComp.name} için bağımsız kopya "${res.newMaster.name}" oluşturuldu ✓`
    );
    window.setTimeout(() => setTidyNotice(null), 4500);
  }, [selectedComp, comps, wires, liveSubcells, commitChange, lang]);

  const handleDeleteSubcellMaster = useCallback(
    (subcellId: string) => {
      if (activeSubcellId === subcellId) return;
      if (countSubcellUsage(subcellId, rootSheet.comps, liveSubcells) > 0) return;
      setSubcells((prev) => {
        const next = { ...prev };
        delete next[subcellId];
        return next;
      });
      if (placingSubcellId === subcellId) {
        setPlacingSubcellId(null);
        setPlacingKind(null);
        setTool('select');
      }
    },
    [activeSubcellId, rootSheet.comps, liveSubcells, placingSubcellId]
  );

  const handleUpdateSelectedSubcellStyle = useCallback(
    (style: SymbolStyle) => {
      if (!selectedComp || selectedComp.kind !== 'subcell' || !selectedComp.subcellId) return;
      const master = liveSubcells[selectedComp.subcellId];
      if (!master) return;
      const synced = updateMasterSubcellAndSync(
        master.id,
        master.comps,
        master.wires,
        comps,
        liveSubcells,
        { symbolStyle: style }
      );
      setSubcells(synced.nextSubcells);
      commitChange(synced.nextTopComps, wires);
    },
    [selectedComp, liveSubcells, comps, wires, commitChange]
  );

  const handleDismissLayoutSyncPrompt = useCallback(() => {
    setShowLayoutSyncPrompt(false);
    setLastSyncedLayoutSig(initialLayoutSignature);
  }, [initialLayoutSignature]);

  const fitView = useCallback(() => fitViewFor(comps, liveSubcells), [fitViewFor, comps, liveSubcells]);

  const formatAutoTidySummary = (s: AutoLayoutSummary, language: Language): string => {
    const parts: string[] = [];
    if ((s.subcellCount ?? 0) > 0) parts.push(language === 'en' ? `${s.subcellCount} Block(s)` : `${s.subcellCount} Blok`);
    if (s.millerCount > 0) parts.push(language === 'en' ? `${s.millerCount} Miller Op-Amp` : `${s.millerCount} Miller Op-Amp`);
    if (s.otaCount > 0) parts.push(language === 'en' ? `${s.otaCount} 5T OTA` : `${s.otaCount} 5T OTA`);
    if (s.mirrorCount > 0) parts.push(language === 'en' ? `${s.mirrorCount} Current Mirror (facing)` : `${s.mirrorCount} Akım Aynası (karşılıklı)`);
    if (s.diffPairCount > 0) parts.push(language === 'en' ? `${s.diffPairCount} Diff Pair (facing)` : `${s.diffPairCount} Fark Çifti (karşılıklı)`);
    if (s.sramCount > 0) parts.push(language === 'en' ? `${s.sramCount} 6T SRAM Latch` : `${s.sramCount} 6T SRAM Hücresi`);
    if (s.gateCount > 0) parts.push(language === 'en' ? `${s.gateCount} CMOS Gates` : `${s.gateCount} CMOS Kapı`);
    if (s.standaloneCount > 0) parts.push(language === 'en' ? `${s.standaloneCount} Standalone` : `${s.standaloneCount} Tekil Eleman`);
    if (parts.length === 0) return language === 'en' ? 'Sheet already clean' : 'Şema zaten düzenli';
    return `${language === 'en' ? 'Auto-Tidy:' : 'Oto-Düzen:'} ${parts.join(' · ')} (Ctrl+Z)`;
  };

  const handleAutoTidy = useCallback(() => {
    const { snapshot, summary } = autoTidySchematic(comps, wires, analysis.nodeNetMap, liveSubcells);
    commitChange(snapshot.comps, snapshot.wires);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setTidyNotice(formatAutoTidySummary(summary, lang));
    window.setTimeout(() => fitViewFor(snapshot.comps, liveSubcells), 20);
    window.setTimeout(() => setTidyNotice(null), 5500);
  }, [comps, wires, analysis.nodeNetMap, liveSubcells, commitChange, fitViewFor, lang]);

  // Auto-fit active schematic cleanly on initial open (React 18 StrictMode-safe!)
  const initialCompsRef = useRef<SchematicComp[]>(comps);
  initialCompsRef.current = comps;
  useEffect(() => {
    const t = window.setTimeout(() => fitViewFor(initialCompsRef.current), 30);
    return () => window.clearTimeout(t);
  }, [fitViewFor]);

  const startPlaceComponent = (kind: CompKind) => {
    setTool('place');
    setPlacingKind(kind);
    if (kind !== 'subcell') setPlacingSubcellId(null);
    setPlaceRot(0);
    setPlaceFlipX(false);
    setWireDraftPts([]);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setMobileDrawer('none');
    setMobileMoreOpen(false);
  };

  const allocateUniqueCompName = useCallback(
    (kind: CompKind, existingList: SchematicComp[]): string => {
      if (kind === 'vdd') return 'VDD';
      if (kind === 'gnd') return 'GND';
      const used = new Set(existingList.map((c) => c.name.trim().toUpperCase()));
      if (kind === 'port_in') {
        if (!used.has('IN')) return 'IN';
        let n = 2;
        while (used.has(`IN${n}`)) n++;
        return `IN${n}`;
      }
      if (kind === 'port_out') {
        if (!used.has('OUT')) return 'OUT';
        let n = 2;
        while (used.has(`OUT${n}`)) n++;
        return `OUT${n}`;
      }
      const prefixByKind: Record<string, string> = {
        pmos: 'MP',
        nmos: 'MN',
        res: 'R',
        cap: 'C',
        vdc: 'V',
        vpulse: 'VP',
        net_label: 'NET',
        subcell: 'U',
      };
      const pfx = prefixByKind[kind] || 'X';
      let n = 1;
      while (used.has(`${pfx}${n}`)) n++;
      return `${pfx}${n}`;
    },
    []
  );

  const makeNewComp = useCallback(
    (kind: CompKind, x: number, y: number, rot90: 0 | 1 | 2 | 3, flipX: boolean): SchematicComp => {
      const assignedName = allocateUniqueCompName(kind, comps);
      if (kind === 'subcell' && placingSubcellId && liveSubcells[placingSubcellId]) {
        return makeSubcellInstanceComp(
          liveSubcells[placingSubcellId],
          assignedName,
          x,
          y,
          rot90,
          flipX
        );
      }
      return {
        id: `c_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`,
        kind,
        name: assignedName,
        x,
        y,
        rot90,
        flipX,
        ...(kind === 'pmos' ? { wLambda: 8, lLambda: 2, mult: 1, bulkNet: 'VDD' } : {}),
        ...(kind === 'nmos' ? { wLambda: 6, lLambda: 2, mult: 1, bulkNet: 'GND' } : {}),
        ...(kind === 'res'
          ? {
              value: '10k',
              pdkModel: pickDefaultResistorModel(10000, tech).pdkModelName,
            }
          : {}),
        ...(kind === 'cap'
          ? {
              value: '100f',
              pdkModel: pickDefaultCapacitorModel(tech).pdkModelName,
            }
          : {}),
        ...(kind === 'vdc' || kind === 'vpulse' ? { value: String(tech.defaultVdd ?? 1.8) } : {}),
      };
    },
    [comps, tech, placingSubcellId, liveSubcells, allocateUniqueCompName]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedCompIds.length === 0 && selectedWireIds.length === 0) return;
    const compSet = new Set(selectedCompIds);
    const wireSet = new Set(selectedWireIds);
    commitChange(
      compSet.size > 0 ? comps.filter((c) => !compSet.has(c.id)) : comps,
      wireSet.size > 0 ? wires.filter((w) => !wireSet.has(w.id)) : wires
    );
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setHighlightedNet(null);
  }, [selectedCompIds, selectedWireIds, comps, wires, commitChange]);

  const handleRotateSelected = useCallback(() => {
    if (tool === 'place') {
      setPlaceRot((r) => ((r + 1) % 4) as 0 | 1 | 2 | 3);
      return;
    }
    if (selectedCompIds.length === 0) return;
    const s = new Set(selectedCompIds);
    const nextComps = comps.map((c) =>
      s.has(c.id) ? { ...c, rot90: ((c.rot90 + 1) % 4) as 0 | 1 | 2 | 3 } : c
    );
    if (dragState) {
      setComps(nextComps);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              startWorld: cursorWorld,
              initialComps: JSON.parse(JSON.stringify(nextComps)),
              initialWires: JSON.parse(JSON.stringify(wires)),
            }
          : null
      );
    } else {
      commitChange(nextComps, wires);
    }
  }, [tool, selectedCompIds, comps, wires, dragState, cursorWorld, commitChange]);

  const handleFlipSelected = useCallback(() => {
    if (tool === 'place') {
      setPlaceFlipX((f) => !f);
      return;
    }
    if (selectedCompIds.length === 0) return;
    const s = new Set(selectedCompIds);
    const nextComps = comps.map((c) => (s.has(c.id) ? { ...c, flipX: !c.flipX } : c));
    if (dragState) {
      setComps(nextComps);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              startWorld: cursorWorld,
              initialComps: JSON.parse(JSON.stringify(nextComps)),
              initialWires: JSON.parse(JSON.stringify(wires)),
            }
          : null
      );
    } else {
      commitChange(nextComps, wires);
    }
  }, [tool, selectedCompIds, comps, wires, dragState, cursorWorld, commitChange]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedCompIds.length === 0) return;
    const s = new Set(selectedCompIds);
    const working: SchematicComp[] = [...comps];
    const clones: SchematicComp[] = [];
    comps
      .filter((c) => s.has(c.id))
      .forEach((c, idx) => {
        const nextName =
          c.kind === 'vdd' || c.kind === 'gnd'
            ? c.name
            : allocateUniqueCompName(c.kind, working);
        const clone: SchematicComp = {
          ...c,
          id: `c_${Date.now().toString(36)}_${idx}_${Math.floor(Math.random() * 999)}`,
          name: nextName,
          x: c.x + 80,
          y: c.y,
        };
        working.push(clone);
        clones.push(clone);
      });
    commitChange(working, wires);
    setSelectedCompIds(clones.map((c) => c.id));
  }, [selectedCompIds, comps, wires, commitChange, allocateUniqueCompName]);

  // Keyboard shortcuts inside Full-Screen Schematic Composer (ref-backed, mounted once -> zero listener churn!)
  const schKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  schKeyDownRef.current = (e: KeyboardEvent) => {
    if (
      document.activeElement &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
    ) {
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();

    if (mod && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (mod && k === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (mod && k === 'a') {
      e.preventDefault();
      setTool('select');
      setPlacingKind(null);
      setWireDraftPts([]);
      setSelectedCompIds(comps.map((c) => c.id));
      setSelectedWireIds(wires.map((w) => w.id));
      return;
    }
    if (mod && k === 'd') {
      e.preventDefault();
      handleDuplicateSelected();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (createSubcellModal) {
        setCreateSubcellModal(null);
      } else if (wireDraftPts.length > 0) {
        setWireDraftPts([]);
      } else if (tool === 'place') {
        setTool('select');
        setPlacingKind(null);
        setPlacingSubcellId(null);
      } else if (selectedCompIds.length > 0 || selectedWireIds.length > 0 || highlightedNet) {
        setSelectedCompIds([]);
        setSelectedWireIds([]);
        setHighlightedNet(null);
      } else if (hierarchyStack.length > 0) {
        handleAscendToDepth(hierarchyStack.length - 1);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    if (mod) return;
    if (k === 'e') {
      if (selectedComp && selectedComp.kind === 'subcell' && selectedComp.subcellId) {
        e.preventDefault();
        handleDescendIntoSubcell(selectedComp.subcellId, selectedComp.id, selectedComp.name);
      }
      return;
    }
    if (k === 'w') {
      e.preventDefault();
      setTool('wire');
      setPlacingKind(null);
      setPlacingSubcellId(null);
    } else if (k === 'v') {
      e.preventDefault();
      setTool('select');
      setPlacingKind(null);
      setPlacingSubcellId(null);
      setWireDraftPts([]);
    } else if (k === 'r') {
      e.preventDefault();
      handleRotateSelected();
    } else if (k === 'h') {
      e.preventDefault();
      handleFlipSelected();
    } else if (k === 'f') {
      e.preventDefault();
      fitView();
    } else if (k === ' ' && tool === 'wire') {
      e.preventDefault();
      setWireBend((b) => (b === 'hv' ? 'vh' : 'hv'));
    } else if (k === 'p') {
      e.preventDefault();
      startPlaceComponent('pmos');
    } else if (k === 'n') {
      e.preventDefault();
      startPlaceComponent('nmos');
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => schKeyDownRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const wx = (clientX - rect.left - pan.x) / zoom;
    const wy = (clientY - rect.top - pan.y) / zoom;
    return { x: snap(wx), y: snap(wy) };
  };

  // Check if a snapped world point hits a pin or an existing wire segment (auto-finish wire!)
  const isConnectionTarget = (pt: { x: number; y: number }): boolean => {
    for (const c of comps) {
      for (const wp of getWorldPins(c, liveSubcells)) {
        if (wp.x === pt.x && wp.y === pt.y) return true;
      }
    }
    for (const w of wires) {
      for (let i = 0; i < w.points.length - 1; i++) {
        if (
          pointOnOrthoSeg(
            pt.x,
            pt.y,
            w.points[i].x,
            w.points[i].y,
            w.points[i + 1].x,
            w.points[i + 1].y
          )
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (Date.now() - lastTouchTsRef.current < 450) return;
    if (mobileMoreOpen) setMobileMoreOpen(false);
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setIsPanning(true);
      setPanStart({ mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y });
      return;
    }
    if (e.button === 2) {
      e.preventDefault();
      setWireDraftPts([]);
      if (tool === 'place') {
        setTool('select');
        setPlacingKind(null);
        setPlacingSubcellId(null);
      }
      return;
    }
    const pt = screenToWorld(e.clientX, e.clientY);

    if (tool === 'place' && placingKind) {
      const nc = makeNewComp(placingKind, pt.x, pt.y, placeRot, placeFlipX);
      commitChange([...comps, nc], wires);
      setSelectedCompIds([nc.id]);
      return;
    }

    if (tool === 'wire') {
      if (wireDraftPts.length === 0) {
        setWireDraftPts([pt]);
        return;
      }
      const prev = wireDraftPts[wireDraftPts.length - 1];
      if (prev.x === pt.x && prev.y === pt.y) {
        // Double click / same point ends wire if >= 2 pts
        if (wireDraftPts.length >= 2) {
          commitChange(
            comps,
            normalizeSchematicWires(
              comps,
              [...wires, { id: `w_${Date.now().toString(36)}`, points: wireDraftPts }],
              { subcells: liveSubcells }
            )
          );
        }
        setWireDraftPts([]);
        return;
      }
      const seg = makeManhattanPoints(prev, pt, wireBend);
      const nextPts = [...wireDraftPts, ...seg.slice(1)];
      if (isConnectionTarget(pt)) {
        commitChange(
          comps,
          normalizeSchematicWires(
            comps,
            [...wires, { id: `w_${Date.now().toString(36)}`, points: nextPts }],
            { subcells: liveSubcells }
          )
        );
        setWireDraftPts([]);
      } else {
        setWireDraftPts(nextPts);
      }
      return;
    }

    // Select mode clicked empty canvas -> start desktop marquee box (deselects if released without drag)
    if (!e.shiftKey) {
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setHighlightedNet(null);
    }
    setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, additive: e.shiftKey });
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (isPanning) {
      setPan({
        x: panStart.px + (e.clientX - panStart.mx),
        y: panStart.py + (e.clientY - panStart.my),
      });
      return;
    }
    const pt = screenToWorld(e.clientX, e.clientY);
    const prevPt = lastCursorWorldRef.current;
    const ptChanged = pt.x !== prevPt.x || pt.y !== prevPt.y;
    if (ptChanged) {
      lastCursorWorldRef.current = pt;
      if (coordReadoutRef.current) {
        coordReadoutRef.current.textContent = `(${pt.x}, ${pt.y})`;
      }
      // Only trigger React state updates for cursorWorld when live crosshair/ghost actually renders!
      if (tool === 'wire' || tool === 'place') {
        setCursorWorld(pt);
      }
    }

    if ((e.buttons & 1) === 0 && (dragState || wireDragState || marqueeBox)) {
      handleCanvasMouseUp();
      return;
    }

    if (marqueeBox) {
      setMarqueeBox((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }

    if (dragState) {
      const dx = pt.x - dragState.startWorld.x;
      const dy = pt.y - dragState.startWorld.y;
      const s = new Set(dragState.movingIds);
      setComps(
        dragState.initialComps.map((c) =>
          s.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c
        )
      );
      if (rubberBandWires) {
        setWires(
          stretchSchematicWiresForDrag(
            dragState.initialComps,
            dragState.initialWires,
            s,
            dx,
            dy,
            liveSubcells
          )
        );
      }
    } else if (wireDragState) {
      const dx = pt.x - wireDragState.startWorld.x;
      const dy = pt.y - wireDragState.startWorld.y;
      const nextCoord =
        wireDragState.axis === 'v' ? wireDragState.origCoord + dx : wireDragState.origCoord + dy;
      if (nextCoord !== wireDragState.curCoord) {
        setWireDragState((prev) => (prev ? { ...prev, curCoord: nextCoord } : null));
      }
      setWires(
        slideSchematicWireSegment(
          wireDragState.initialComps,
          wireDragState.initialWires,
          wireDragState.wireId,
          wireDragState.segIdx,
          dx,
          dy,
          liveSubcells
        )
      );
    }
  };

  const commitMarqueeSelection = useCallback(
    (mb: { x1: number; y1: number; x2: number; y2: number; additive: boolean }) => {
      const minX = Math.min(mb.x1, mb.x2);
      const maxX = Math.max(mb.x1, mb.x2);
      const minY = Math.min(mb.y1, mb.y2);
      const maxY = Math.max(mb.y1, mb.y2);
      if (maxX - minX >= 10 || maxY - minY >= 10) {
        const hitCompIds = comps
          .filter((c) => {
            if (c.kind === 'subcell') {
              const master = c.subcellId ? liveSubcells[c.subcellId] : undefined;
              const geom = computeSubcellSymbolGeometry(
                master?.pins ?? c.symbolPins ?? [],
                master?.name ?? c.subcellName ?? c.name,
                master?.symbolStyle ?? c.symbolStyle ?? 'ic_block'
              );
              const rotSwap = c.rot90 === 1 || c.rot90 === 3;
              const hw = rotSwap ? geom.halfH : geom.halfW;
              const hh = rotSwap ? geom.halfW : geom.halfH;
              return c.x + hw >= minX && c.x - hw <= maxX && c.y + hh >= minY && c.y - hh <= maxY;
            }
            return c.x + 26 >= minX && c.x - 26 <= maxX && c.y + 26 >= minY && c.y - 26 <= maxY;
          })
          .map((c) => c.id);
        const wireHitsRect = (w: SchematicWire): boolean => {
          for (let i = 0; i < w.points.length - 1; i++) {
            const a = w.points[i];
            const b = w.points[i + 1];
            const segMinX = Math.min(a.x, b.x);
            const segMaxX = Math.max(a.x, b.x);
            const segMinY = Math.min(a.y, b.y);
            const segMaxY = Math.max(a.y, b.y);
            if (segMaxX < minX || segMinX > maxX || segMaxY < minY || segMinY > maxY) continue;
            // Orthogonal segments (horizontal/vertical) or endpoint inside marquee -> exact hit
            if (
              a.x === b.x ||
              a.y === b.y ||
              (a.x >= minX && a.x <= maxX && a.y >= minY && a.y <= maxY) ||
              (b.x >= minX && b.x <= maxX && b.y >= minY && b.y <= maxY)
            ) {
              return true;
            }
            // Diagonal segment Cohen-Sutherland / Liang-Barsky clip
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            let t0 = 0;
            let t1 = 1;
            const checks: Array<[number, number]> = [
              [-dx, a.x - minX],
              [dx, maxX - a.x],
              [-dy, a.y - minY],
              [dy, maxY - a.y],
            ];
            let ok = true;
            for (const [p, q] of checks) {
              if (p === 0) {
                if (q < 0) { ok = false; break; }
              } else {
                const t = q / p;
                if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
                else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
              }
            }
            if (ok && t0 <= t1) return true;
          }
          return false;
        };
        const hitWireIds = wires.filter(wireHitsRect).map((w) => w.id);
        setSelectedCompIds((prev) =>
          mb.additive ? Array.from(new Set([...prev, ...hitCompIds])) : hitCompIds
        );
        setSelectedWireIds((prev) =>
          mb.additive ? Array.from(new Set([...prev, ...hitWireIds])) : hitWireIds
        );
      }
      setMarqueeBox(null);
    },
    [comps, wires, liveSubcells]
  );

  const handleCanvasMouseUp = () => {
    if (marqueeBox) {
      commitMarqueeSelection(marqueeBox);
      return;
    }
    if (isPanning) {
      setIsPanning(false);
      return;
    }
    if (wireDragState) {
      const changed = JSON.stringify(wires) !== JSON.stringify(wireDragState.initialWires);
      if (changed) {
        setPast((p) => [
          ...p.slice(-60),
          {
            comps: wireDragState.initialComps,
            wires: wireDragState.initialWires,
          },
        ]);
        setFuture([]);
        // Prune any stale pre-normalized wire IDs after segment merge
        setSelectedWireIds((cur) => cur.filter((id) => wires.some((w) => w.id === id)));
      }
      setHoveredWireSeg(null);
      setWireDragState(null);
      return;
    }
    if (dragState) {
      const changed = dragState.originComps.some((ic, i) => {
        const cur = comps[i];
        return (
          cur &&
          (cur.x !== ic.x || cur.y !== ic.y || cur.rot90 !== ic.rot90 || cur.flipX !== ic.flipX)
        );
      });
      if (changed) {
        setPast((p) => [
          ...p.slice(-60),
          {
            comps: dragState.originComps,
            wires: dragState.originWires,
          },
        ]);
        setFuture([]);
      }
      setDragState(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZ = Math.max(0.03, Math.min(2.6, Number((zoom * factor).toFixed(3))));
    setPan({
      x: mx - ((mx - pan.x) / zoom) * nextZ,
      y: my - ((my - pan.y) / zoom) * nextZ,
    });
    setZoom(nextZ);
  };

  // Multi-touch support for mobile Schematic Composer:
  // - 2 fingers: smooth pinch-to-zoom + pan anchored at finger midpoint
  // - 1 finger on empty canvas (Select): smooth pan (or tap to deselect)
  // - 1 finger in Place mode: tap to stamp component
  // - 1 finger in Wire mode: tap pins/points to route orthogonal wire
  const handleCanvasTouchStart = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTsRef.current = Date.now();
    if (mobileMoreOpen) setMobileMoreOpen(false);
    const svg = svgRef.current;
    if (!svg) return;

    if (e.touches.length === 2) {
      e.preventDefault();
      clearSchLongPress();
      // Cancel any in-progress 1-finger component, wire-segment, or marquee drag before pinching
      if (dragState) setDragState(null);
      if (wireDragState) setWireDragState(null);
      if (marqueeBox) setMarqueeBox(null);
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = svg.getBoundingClientRect();
      const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
      const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
      touchGestureRef.current = {
        ...touchGestureRef.current,
        mode: 'pinch',
        moved: true,
        pinchDist: dist,
        pinchZoom: zoom,
        pinchMidX: midX,
        pinchMidY: midY,
        pinchPanX: pan.x,
        pinchPanY: pan.y,
      };
      return;
    }

    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const pt = screenToWorld(t.clientX, t.clientY);
    setCursorWorld(pt);

    if (tool === 'place' && placingKind) {
      const nc = makeNewComp(placingKind, pt.x, pt.y, placeRot, placeFlipX);
      commitChange([...comps, nc], wires);
      setSelectedCompIds([nc.id]);
      touchGestureRef.current.mode = 'none';
      return;
    }

    if (tool === 'wire') {
      touchGestureRef.current.mode = 'none';
      if (wireDraftPts.length === 0) {
        setWireDraftPts([pt]);
        return;
      }
      const prev = wireDraftPts[wireDraftPts.length - 1];
      if (prev.x === pt.x && prev.y === pt.y) {
        if (wireDraftPts.length >= 2) {
          commitChange(
            comps,
            normalizeSchematicWires(
              comps,
              [...wires, { id: `w_${Date.now().toString(36)}`, points: wireDraftPts }],
              { subcells: liveSubcells }
            )
          );
        }
        setWireDraftPts([]);
        return;
      }
      const seg = makeManhattanPoints(prev, pt, wireBend);
      const nextPts = [...wireDraftPts, ...seg.slice(1)];
      if (isConnectionTarget(pt)) {
        commitChange(
          comps,
          normalizeSchematicWires(
            comps,
            [...wires, { id: `w_${Date.now().toString(36)}`, points: nextPts }],
            { subcells: liveSubcells }
          )
        );
        setWireDraftPts([]);
      } else {
        setWireDraftPts(nextPts);
      }
      return;
    }

    // Select mode on empty canvas:
    // - If Multi mode is ON: 1-finger drag draws live Marquee Box Select!
    // - If Multi mode is OFF: quick drag pans smoothly; 350ms Long-Press promotes to Marquee Box Select!
    clearSchLongPress();
    if (mobileMultiSelect) {
      touchGestureRef.current = {
        ...touchGestureRef.current,
        mode: 'marquee',
        startX: t.clientX,
        startY: t.clientY,
        moved: false,
      };
      setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, additive: true });
      return;
    }

    touchGestureRef.current = {
      ...touchGestureRef.current,
      mode: 'pan',
      startX: t.clientX,
      startY: t.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
    const downX = t.clientX;
    const downY = t.clientY;
    const startPt = pt;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      const g = touchGestureRef.current;
      if (g.mode !== 'pan' || g.moved) return;
      g.mode = 'marquee';
      g.moved = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // ignore unsupported haptics
      }
      const r = svg.getBoundingClientRect();
      setLongPressRing({ x: downX - r.left, y: downY - r.top });
      window.setTimeout(() => setLongPressRing(null), 460);
      setMarqueeBox({ x1: startPt.x, y1: startPt.y, x2: startPt.x, y2: startPt.y, additive: false });
    }, 350);
  };

  const handleCanvasTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTsRef.current = Date.now();
    const g = touchGestureRef.current;
    const svg = svgRef.current;
    if (!svg) return;

    if (e.touches.length === 2) {
      clearSchLongPress();
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = svg.getBoundingClientRect();
      const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
      const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
      if (g.mode !== 'pinch') {
        touchGestureRef.current = {
          ...g,
          mode: 'pinch',
          moved: true,
          pinchDist: dist,
          pinchZoom: zoom,
          pinchMidX: midX,
          pinchMidY: midY,
          pinchPanX: pan.x,
          pinchPanY: pan.y,
        };
        return;
      }
      const nextZ = Math.max(
        0.03,
        Math.min(2.6, Number((g.pinchZoom * (dist / g.pinchDist)).toFixed(3)))
      );
      const wx = (g.pinchMidX - g.pinchPanX) / g.pinchZoom;
      const wy = (g.pinchMidY - g.pinchPanY) / g.pinchZoom;
      setZoom(nextZ);
      setPan({
        x: midX - wx * nextZ,
        y: midY - wy * nextZ,
      });
      return;
    }

    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const pt = screenToWorld(t.clientX, t.clientY);
    setCursorWorld(pt);

    if (g.mode === 'marquee') {
      g.moved = true;
      setMarqueeBox((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }

    if (g.mode === 'pan') {
      const dxPx = t.clientX - g.startX;
      const dyPx = t.clientY - g.startY;
      if (!g.moved && Math.hypot(dxPx, dyPx) > 7) {
        g.moved = true;
        clearSchLongPress();
      }
      if (g.moved) {
        setPan({ x: g.startPanX + dxPx, y: g.startPanY + dyPx });
      }
      return;
    }

    if (g.mode === 'comp' && dragState) {
      const dx = pt.x - dragState.startWorld.x;
      const dy = pt.y - dragState.startWorld.y;
      if (dx !== 0 || dy !== 0) g.moved = true;
      const s = new Set(dragState.movingIds);
      setComps(
        dragState.initialComps.map((c) =>
          s.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c
        )
      );
      if (rubberBandWires) {
        setWires(
          stretchSchematicWiresForDrag(
            dragState.initialComps,
            dragState.initialWires,
            s,
            dx,
            dy,
            liveSubcells
          )
        );
      }
      return;
    }

    if (g.mode === 'wireSeg' && wireDragState) {
      const dx = pt.x - wireDragState.startWorld.x;
      const dy = pt.y - wireDragState.startWorld.y;
      const nextCoord =
        wireDragState.axis === 'v' ? wireDragState.origCoord + dx : wireDragState.origCoord + dy;
      if (nextCoord !== wireDragState.curCoord) {
        g.moved = true;
        setWireDragState((prev) => (prev ? { ...prev, curCoord: nextCoord } : null));
      }
      setWires(
        slideSchematicWireSegment(
          wireDragState.initialComps,
          wireDragState.initialWires,
          wireDragState.wireId,
          wireDragState.segIdx,
          dx,
          dy,
          liveSubcells
        )
      );
    }
  };

  const handleCanvasTouchEnd = (e: React.TouchEvent<SVGSVGElement>) => {
    lastTouchTsRef.current = Date.now();
    clearSchLongPress();
    const g = touchGestureRef.current;
    if (e.touches.length === 0) {
      if (g.mode === 'marquee' && marqueeBox) {
        commitMarqueeSelection(marqueeBox);
      } else if (g.mode === 'pan' && !g.moved && tool === 'select') {
        setSelectedCompIds([]);
        setSelectedWireIds([]);
        setHighlightedNet(null);
      }
      if (dragState || wireDragState) {
        handleCanvasMouseUp();
      }
      g.mode = 'none';
      g.moved = false;
    }
  };

  const applyLoadTemplate = (tpl: SchematicTemplate) => {
    if (hierarchyStack.length > 0) {
      setSubcells(liveSubcells);
      setHierarchyStack([]);
    }
    const nextComps: SchematicComp[] = JSON.parse(JSON.stringify(tpl.comps));
    commitChange(nextComps, JSON.parse(JSON.stringify(tpl.wires)));
    setCellName(tpl.cellName);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setHighlightedNet(null);
    setMobileDrawer('none');
    setMobileMoreOpen(false);
    fitViewFor(nextComps, liveSubcells);
  };

  const applyLoadHierarchicalTemplate = (htpl: HierarchicalSchematicTemplate) => {
    const built = htpl.build(liveSubcells);
    setHierarchyStack([]);
    setSubcells(built.subcells);
    commitChange(built.comps, built.wires);
    setCellName(htpl.cellName);
    setSelectedCompIds([]);
    setSelectedWireIds([]);
    setWireDraftPts([]);
    setHighlightedNet(null);
    setMobileDrawer('none');
    setMobileMoreOpen(false);
    setSpiceViewMode('hier');
    window.setTimeout(() => fitViewFor(built.comps, built.subcells), 20);
  };

  const handleLoadHierarchicalTemplate = (htpl: HierarchicalSchematicTemplate) => {
    if (comps.length === 0 && wires.length === 0) {
      applyLoadHierarchicalTemplate(htpl);
      return;
    }
    setPendingSheetConfirm({
      titleEn: 'Load Hierarchical Block-Diagram Template?',
      titleTr: 'Hiyerarşik Blok Şema Şablonu Yüklensin mi?',
      subtitle: htpl.label,
      bodyEn: `Your current schematic "${cellName}" will be replaced by the hierarchical block diagram "${htpl.label}". Double-click any block to descend inside it!`,
      bodyTr: `Mevcut "${cellName}" şemanız "${htpl.label}" hiyerarşik blok diyagramı ile değiştirilecek. Herhangi bir bloğa çift tıklayarak içine girebilirsiniz!`,
      confirmEn: 'Yes, Load Hierarchical Template',
      confirmTr: 'Evet, Blok Şablonu Yükle',
      onConfirm: () => applyLoadHierarchicalTemplate(htpl),
    });
  };

  const handleLoadTemplate = (tpl: SchematicTemplate) => {
    if (comps.length === 0 && wires.length === 0) {
      applyLoadTemplate(tpl);
      return;
    }
    setPendingSheetConfirm({
      titleEn: 'Replace Current Schematic with Template?',
      titleTr: 'Mevcut Şema Hazır Şablonla Değiştirilsin mi?',
      subtitle: tpl.label,
      bodyEn: `Your current schematic "${cellName}" (${analysis.mosCount} MOS, ${analysis.passiveCount} R/C, ${wires.length} wires) will be replaced by "${tpl.label}". (You can still undo with Ctrl+Z.)`,
      bodyTr: `Mevcut "${cellName}" şemanız (${analysis.mosCount} MOS, ${analysis.passiveCount} R/C, ${wires.length} kablo) "${tpl.label}" şablonuyla değiştirilecek. (İsterseniz Ctrl+Z ile geri alabilirsiniz.)`,
      confirmEn: 'Yes, Load Template',
      confirmTr: 'Evet, Şablonu Yükle',
      onConfirm: () => applyLoadTemplate(tpl),
    });
  };

  const handleRequestBlankSheet = () => {
    setMobileDrawer('none');
    const clearNow = () => {
      commitChange([], []);
      setCellName('CUSTOM_SCH');
      setSelectedCompIds([]);
      setSelectedWireIds([]);
      setWireDraftPts([]);
      setHighlightedNet(null);
    };
    if (comps.length === 0 && wires.length === 0) {
      clearNow();
      return;
    }
    setPendingSheetConfirm({
      titleEn: 'Clear Entire Schematic Sheet?',
      titleTr: 'Tüm Şema Sayfası Temizlensin mi?',
      subtitle: cellName,
      bodyEn: `All ${comps.length} symbol(s) and ${wires.length} wire(s) on "${cellName}" will be removed to start a blank schematic. (You can still undo with Ctrl+Z.)`,
      bodyTr: `"${cellName}" üzerindeki ${comps.length} sembol ve ${wires.length} kablo temizlenip boş şema açılacak. (Ctrl+Z ile geri alabilirsiniz.)`,
      confirmEn: 'Yes, Clear Sheet',
      confirmTr: 'Evet, Sayfayı Temizle',
      onConfirm: clearNow,
    });
  };

  const handleRequestFullLayoutPush = (autoRoute: boolean) => {
    // Emit hierarchical `.subckt` + `XU...` SPICE whenever subcells exist so Layout preserves true SREF subcircuits!
    const pushSpice = topAnalysis.spiceText;
    const pushCell = rootSheet.cellName;
    const runReplace = () => {
      lastSyncedSpiceRef.current = pushSpice;
      setShowSyncPrompt(false);
      onPushSchematicToLayout(pushSpice, autoRoute, pushCell);
      onClose();
    };
    if (!hasExistingLayout) {
      runReplace();
      return;
    }
    setPendingSheetConfirm({
      titleEn: autoRoute
        ? 'Replace Existing Layout & Auto-Route?'
        : 'Replace Existing Layout with Unrouted Devices?',
      titleTr: autoRoute
        ? 'Mevcut Layout Silinip Sıfırdan Kurulsun mu?'
        : 'Mevcut Layout Silinip Kablosuz Elemanlar Konsun mu?',
      subtitle: `${pushCell} (${topAnalysis.mosCount} MOS${topAnalysis.passiveCount > 0 ? ` + ${topAnalysis.passiveCount} R/C` : ''})`,
      bodyEn:
        'Your current Layout shapes and manual routing on the canvas will be completely replaced by a newly generated layout. To keep your existing routing, choose Sync ECO instead.',
      bodyTr:
        'Tuvaldeki mevcut Layout çiziminiz ve elle yaptığınız bağlantılar tamamen silinip sıfırdan kurulacak. Mevcut bağlantılarınızı korumak için ECO Senkron seçeneğini kullanabilirsiniz.',
      confirmEn: autoRoute ? 'Yes, Replace & Auto-Route' : 'Yes, Replace Layout',
      confirmTr: autoRoute ? 'Evet, Sıfırdan Kur & Bağla' : 'Evet, Mevcut Layout’u Değiştir',
      onConfirm: runReplace,
      altLabelEn: 'Sync Changes Instead (ECO — Keep Existing Routing ✓)',
      altLabelTr: 'Bunun Yerine ECO Senkronla (Mevcut Routing Korunur ✓)',
      onAlt: () => {
        lastSyncedSpiceRef.current = pushSpice;
        setShowSyncPrompt(false);
        onAppendSchematicDevices(pushSpice, pushCell);
        onClose();
      },
    });
  };

  const handleExportSvg = () => {
    if (schematicLodTier > 0 || useFrustumCulling) {
      flushSync(() => setForceFullDetailExport(true));
    }
    try {
      const svg = svgRef.current;
      if (!svg) return;
      const svgString = buildComposerPublicationSvg(svg, comps, wires, cellName);
      downloadSvgFile(svgString, `${cellName.toLowerCase()}_schematic.svg`);
    } finally {
      setForceFullDetailExport(false);
    }
  };

  const handleExportPng = () => {
    if (schematicLodTier > 0 || useFrustumCulling) {
      flushSync(() => setForceFullDetailExport(true));
    }
    try {
      const svg = svgRef.current;
      if (!svg) return;
      const svgString = buildComposerPublicationSvg(svg, comps, wires, cellName);
      void downloadSvgAsPng(svgString, `${cellName.toLowerCase()}_schematic.png`, {
        scale: 3,
        background: '#ffffff',
      });
    } finally {
      setForceFullDetailExport(false);
    }
  };

  const handleExportCir = () => {
    const text =
      analysis.hasHierarchy && spiceViewMode === 'flat'
        ? analysis.flatSpiceText
        : analysis.spiceText;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cellName.toLowerCase()}${analysis.hasHierarchy && spiceViewMode === 'flat' ? '_flat' : ''}.cir`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderComponentSymbol = (c: SchematicComp, isGhost = false) => {
    const isSel = !isGhost && selectedCompSet.has(c.id);
    const subCached = c.kind === 'subcell' && c.subcellId ? subcellMetaCache.get(c.subcellId) : undefined;
    const subMaster = c.kind === 'subcell' && c.subcellId ? liveSubcells[c.subcellId] : undefined;
    const subPins = subMaster?.pins ?? c.symbolPins ?? [];
    const subStyle: SymbolStyle = subCached?.style ?? subMaster?.symbolStyle ?? c.symbolStyle ?? 'ic_block';
    const subTitle = subCached?.title ?? subMaster?.name ?? c.subcellName ?? 'SUBCELL';
    const subAccent = subCached?.accent ?? subMaster?.accentColor ?? c.accentColor ?? '#38bdf8';
    const subGeom =
      c.kind === 'subcell'
        ? subCached?.geom ?? computeSubcellSymbolGeometry(subPins, subTitle, subStyle)
        : null;
    const subFlatCounts =
      c.kind === 'subcell' && c.subcellId
        ? subCached?.flatCounts ?? countSubcellFlatDevices(c.subcellId, liveSubcells)
        : null;

    // LOD 2 Ultra-Fast Overview Proxy (1 crisp color-coded SVG rect per component -> 60 FPS on 1,088-MOS CPUs!)
    if (!isGhost && schematicLodTier === 2) {
      const proxy = getProxyFillStrokeForComp(c, subcellMetaCache, isSel);
      const sw = isSel ? Math.max(2.5, 2 / Math.max(0.05, zoom)) : Math.max(1.5, 1.2 / Math.max(0.05, zoom));
      return (
        <rect
          key={c.id}
          x={c.x - proxy.hw}
          y={c.y - proxy.hh}
          width={proxy.hw * 2}
          height={proxy.hh * 2}
          rx={4}
          fill={proxy.fill}
          stroke={proxy.stroke}
          strokeWidth={sw}
          className={tool === 'select' ? 'cursor-pointer' : ''}
          onDoubleClick={(e) => {
            if (c.kind !== 'subcell' || !c.subcellId) return;
            e.stopPropagation();
            setDragState(null);
            handleDescendIntoSubcell(c.subcellId, c.id, c.name);
          }}
          onMouseDown={(e) => {
            if (Date.now() - lastTouchTsRef.current < 450) return;
            if (tool === 'wire') return;
            e.stopPropagation();
            setSelectedCompIds([c.id]);
            setSelectedWireIds([]);
            setHighlightedNet(null);
          }}
        />
      );
    }

    const transformStr = `translate(${c.x}, ${c.y}) rotate(${c.rot90 * 90}) scale(${c.flipX ? -1 : 1}, 1)`;
    const worldPins = getWorldPins(c, liveSubcells);

    const onCompDoubleClick = (e: React.MouseEvent) => {
      if (isGhost || c.kind !== 'subcell' || !c.subcellId) return;
      e.stopPropagation();
      setDragState(null);
      handleDescendIntoSubcell(c.subcellId, c.id, c.name);
    };

    const onCompMouseDown = (e: React.MouseEvent) => {
      if (Date.now() - lastTouchTsRef.current < 450) return;
      if (isGhost) return;
      if (tool === 'wire') return; // let pin or wire handler fire
      e.stopPropagation();
      const pt = screenToWorld(e.clientX, e.clientY);
      const nextSel = e.shiftKey
        ? selectedCompIds.includes(c.id)
          ? selectedCompIds.filter((id) => id !== c.id)
          : [...selectedCompIds, c.id]
        : selectedCompIds.includes(c.id)
        ? selectedCompIds
        : [c.id];
      setSelectedCompIds(nextSel);
      if (!e.shiftKey && !selectedCompIds.includes(c.id)) {
        setSelectedWireIds([]);
        setHighlightedNet(null);
      }
      const snapComps: SchematicComp[] = JSON.parse(JSON.stringify(comps));
      const snapWires: SchematicWire[] = JSON.parse(JSON.stringify(wires));
      setDragState({
        startWorld: pt,
        initialComps: snapComps,
        initialWires: snapWires,
        originComps: snapComps,
        originWires: snapWires,
        movingIds: nextSel,
      });
    };

    const onCompTouchStart = (e: React.TouchEvent) => {
      if (e.touches.length !== 1 || isGhost || tool === 'wire' || tool === 'place') return;
      lastTouchTsRef.current = Date.now();
      clearSchLongPress();
      if (mobileMoreOpen) setMobileMoreOpen(false);
      e.stopPropagation();
      const t = e.touches[0];
      const pt = screenToWorld(t.clientX, t.clientY);
      setCursorWorld(pt);
      if (mobileMultiSelect) {
        // Canva-style tap-to-add/remove in Multi-Select mode!
        const nextSel = selectedCompIds.includes(c.id)
          ? selectedCompIds.filter((id) => id !== c.id)
          : [...selectedCompIds, c.id];
        setSelectedCompIds(nextSel);
        touchGestureRef.current.mode = 'none';
        return;
      }
      const nextSel = selectedCompIds.includes(c.id) ? selectedCompIds : [c.id];
      setSelectedCompIds(nextSel);
      if (!selectedCompIds.includes(c.id)) {
        setSelectedWireIds([]);
        setHighlightedNet(null);
      }
      const snapComps: SchematicComp[] = JSON.parse(JSON.stringify(comps));
      const snapWires: SchematicWire[] = JSON.parse(JSON.stringify(wires));
      setDragState({
        startWorld: pt,
        initialComps: snapComps,
        initialWires: snapWires,
        originComps: snapComps,
        originWires: snapWires,
        movingIds: nextSel,
      });
      touchGestureRef.current = {
        ...touchGestureRef.current,
        mode: 'comp',
        startX: t.clientX,
        startY: t.clientY,
        moved: false,
      };
    };

    const drawBody = () => {
      if (c.kind === 'pmos' || c.kind === 'nmos') {
        const isP = c.kind === 'pmos';
        const col = isP ? '#fb923c' : '#34d399';
        return (
          <g>
            {/* Gate bar & oxide channel */}
            <line x1={-16} y1={-20} x2={-16} y2={20} stroke={col} strokeWidth={2.6} />
            <line x1={-10} y1={-22} x2={-10} y2={22} stroke={col} strokeWidth={2.2} />
            {/* Drain/Source leads */}
            <line x1={-10} y1={-16} x2={0} y2={-16} stroke={col} strokeWidth={2.2} />
            <line x1={0} y1={-16} x2={0} y2={-40} stroke={col} strokeWidth={2.2} />
            <line x1={-10} y1={16} x2={0} y2={16} stroke={col} strokeWidth={2.2} />
            <line x1={0} y1={16} x2={0} y2={40} stroke={col} strokeWidth={2.2} />
            {/* Body tie arrow */}
            <line x1={-10} y1={0} x2={12} y2={0} stroke="#94a3b8" strokeWidth={1.5} />
            {isP ? (
              <polygon points="4,0 -4,-4 -4,4" fill={col} />
            ) : (
              <polygon points="-9,0 -1,-4 -1,4" fill={col} />
            )}
            {/* Gate lead + PMOS inversion bubble */}
            {isP ? (
              <>
                <circle cx={-21} cy={0} r={4.5} fill="#020617" stroke={col} strokeWidth={2.2} />
                <line x1={-40} y1={0} x2={-25.5} y2={0} stroke={col} strokeWidth={2.2} />
              </>
            ) : (
              <line x1={-40} y1={0} x2={-16} y2={0} stroke={col} strokeWidth={2.2} />
            )}
          </g>
        );
      }
      if (c.kind === 'res') {
        return (
          <g>
            <line x1={0} y1={-40} x2={0} y2={-22} stroke="#f472b6" strokeWidth={2.2} />
            <polyline
              points="0,-22 9,-17 -9,-10 9,-3 -9,4 9,11 -9,17 0,22"
              fill="none"
              stroke="#f472b6"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
            <line x1={0} y1={22} x2={0} y2={40} stroke="#f472b6" strokeWidth={2.2} />
          </g>
        );
      }
      if (c.kind === 'cap') {
        return (
          <g>
            <line x1={0} y1={-40} x2={0} y2={-6} stroke="#38bdf8" strokeWidth={2.2} />
            <line x1={-16} y1={-6} x2={16} y2={-6} stroke="#38bdf8" strokeWidth={3} />
            <line x1={-16} y1={6} x2={16} y2={6} stroke="#38bdf8" strokeWidth={3} />
            <line x1={0} y1={6} x2={0} y2={40} stroke="#38bdf8" strokeWidth={2.2} />
          </g>
        );
      }
      if (c.kind === 'vdc' || c.kind === 'vpulse') {
        return (
          <g>
            <line x1={0} y1={-40} x2={0} y2={-18} stroke="#a78bfa" strokeWidth={2.2} />
            <circle cx={0} cy={0} r={18} fill="#0f172a" stroke="#a78bfa" strokeWidth={2.2} />
            <line x1={0} y1={18} x2={0} y2={40} stroke="#a78bfa" strokeWidth={2.2} />
            {c.kind === 'vdc' ? (
              <>
                <text x={0} y={-4} textAnchor="middle" fill="#e9d5ff" fontSize="12" fontWeight="bold">+</text>
                <text x={0} y={13} textAnchor="middle" fill="#a78bfa" fontSize="13" fontWeight="bold">−</text>
              </>
            ) : (
              <polyline
                points="-10,6 -5,6 -5,-6 5,-6 5,6 10,6"
                fill="none"
                stroke="#e9d5ff"
                strokeWidth={2}
              />
            )}
          </g>
        );
      }
      if (c.kind === 'vdd') {
        return (
          <g>
            <line x1={-18} y1={0} x2={18} y2={0} stroke="#f87171" strokeWidth={3.5} />
            <line x1={0} y1={0} x2={0} y2={20} stroke="#f87171" strokeWidth={2.2} />
          </g>
        );
      }
      if (c.kind === 'gnd') {
        return (
          <g>
            <line x1={0} y1={-20} x2={0} y2={0} stroke="#60a5fa" strokeWidth={2.2} />
            <line x1={-16} y1={0} x2={16} y2={0} stroke="#60a5fa" strokeWidth={2.6} />
            <line x1={-10} y1={6} x2={10} y2={6} stroke="#60a5fa" strokeWidth={2.2} />
            <line x1={-4} y1={12} x2={4} y2={12} stroke="#60a5fa" strokeWidth={1.8} />
          </g>
        );
      }
      if (c.kind === 'port_in') {
        const lblW = computeSchematicLabelWidth(c.name);
        const tailLeft = -Math.max(26, lblW - 14);
        return (
          <polygon
            points={`${tailLeft},-12 24,-12 40,0 24,12 ${tailLeft},12`}
            fill="#0c4a6e"
            stroke="#38bdf8"
            strokeWidth={2}
          />
        );
      }
      if (c.kind === 'port_out') {
        const lblW = computeSchematicLabelWidth(c.name);
        const tailRight = Math.max(26, lblW - 14);
        return (
          <polygon
            points={`-40,0 -24,-12 ${tailRight},-12 ${tailRight},12 -24,12`}
            fill="#3b0764"
            stroke="#c084fc"
            strokeWidth={2}
          />
        );
      }
      if (c.kind === 'subcell' && subGeom) {
        const hw = subGeom.halfW;
        const hh = subGeom.halfH;
        const leftPins = subGeom.pins.filter((p) => p.side === 'left');
        const rightPins = subGeom.pins.filter((p) => p.side === 'right');
        const topPins = subGeom.pins.filter((p) => p.side === 'top');
        const botPins = subGeom.pins.filter((p) => p.side === 'bottom');
        const useInvOrBuf =
          (subStyle === 'inv' || subStyle === 'buf') &&
          leftPins.length <= 1 &&
          rightPins.length <= 1 &&
          topPins.length <= 1 &&
          botPins.length <= 1;
        const useNandOrNor =
          (subStyle === 'nand' || subStyle === 'nor') &&
          leftPins.length <= 2 &&
          rightPins.length <= 1 &&
          topPins.length <= 1 &&
          botPins.length <= 1;
        const useOpAmp =
          subStyle === 'opamp' &&
          leftPins.length <= 3 &&
          rightPins.length <= 1 &&
          topPins.length <= 1 &&
          botPins.length <= 1;

        const pinLeadColor = (nm: string) =>
          nm === 'VDD' ? '#f87171' : nm === 'GND' ? '#60a5fa' : subAccent;

        if (useInvOrBuf) {
          const hasBubble = subStyle === 'inv';
          const triTip = hasBubble ? hw - 12 : hw;
          return (
            <g>
              {/* Supply rail leads into triangle body */}
              {topPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={-16} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {botPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={16} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {leftPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={-hw + 8} y2={p.by} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              {rightPins.map((p) => (
                <line key={p.name} x1={hasBubble ? triTip + 11 : triTip} y1={p.by} x2={p.lx} y2={p.ly} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              <polygon
                points={`${-hw + 8},${-hh + 10} ${triTip},0 ${-hw + 8},${hh - 10}`}
                fill="#0b1224"
                stroke={subAccent}
                strokeWidth={2.4}
                strokeLinejoin="round"
              />
              {hasBubble && (
                <circle cx={triTip + 5.5} cy={0} r={5.5} fill="#020617" stroke={subAccent} strokeWidth={2.2} />
              )}
            </g>
          );
        }

        if (useNandOrNor) {
          const isNor = subStyle === 'nor';
          const bodyRight = hw - 12;
          const gatePath = isNor
            ? `M ${-hw + 4} ${-hh + 10} Q ${-hw + 18} 0 ${-hw + 4} ${hh - 10} L -4 ${hh - 10} Q ${bodyRight} ${hh - 10} ${bodyRight} 0 Q ${bodyRight} ${-hh + 10} -4 ${-hh + 10} Z`
            : `M ${-hw + 6} ${-hh + 10} L 0 ${-hh + 10} A ${bodyRight} ${hh - 10} 0 0 1 0 ${hh - 10} L ${-hw + 6} ${hh - 10} Z`;
          return (
            <g>
              {topPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={-hh + 10} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {botPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={hh - 10} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {leftPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={isNor ? -hw + 12 : -hw + 6} y2={p.by} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              {rightPins.map((p) => (
                <line key={p.name} x1={bodyRight + 11} y1={p.by} x2={p.lx} y2={p.ly} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              <path d={gatePath} fill="#0b1224" stroke={subAccent} strokeWidth={2.4} strokeLinejoin="round" />
              <circle cx={bodyRight + 5.5} cy={0} r={5.5} fill="#020617" stroke={subAccent} strokeWidth={2.2} />
            </g>
          );
        }

        if (useOpAmp) {
          return (
            <g>
              {topPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={-hh * 0.5} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {botPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={p.bx} y2={hh * 0.5} stroke={pinLeadColor(p.name)} strokeWidth={2} />
              ))}
              {leftPins.map((p) => (
                <line key={p.name} x1={p.lx} y1={p.ly} x2={-hw} y2={p.by} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              {rightPins.map((p) => (
                <line key={p.name} x1={hw} y1={p.by} x2={p.lx} y2={p.ly} stroke={pinLeadColor(p.name)} strokeWidth={2.2} />
              ))}
              <polygon
                points={`${-hw},${-hh} ${hw},0 ${-hw},${hh}`}
                fill="#0b1224"
                stroke={subAccent}
                strokeWidth={2.5}
                strokeLinejoin="round"
              />
              {leftPins.map((p, idx) => {
                const sym =
                  /P$|PLUS|\+/i.test(p.name) || (leftPins.length >= 2 && idx === 0 && !/N$|MINUS/i.test(p.name))
                    ? '+'
                    : /N$|MINUS|\-/i.test(p.name) || (leftPins.length >= 2 && idx === 1)
                    ? '−'
                    : p.name.slice(0, 4);
                const isSign = sym === '+' || sym === '−';
                return (
                  <text
                    key={`op_${p.name}`}
                    x={-hw + (isSign ? 12 : 8)}
                    y={p.by + (isSign ? 4.5 : 3.5)}
                    textAnchor={isSign ? 'middle' : 'start'}
                    fill={sym === '+' ? '#6ee7b7' : sym === '−' ? '#fca5a5' : '#cbd5e1'}
                    fontSize={isSign ? '14' : '8.5'}
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {sym}
                  </text>
                );
              })}
            </g>
          );
        }

        // Default Pro Hierarchical IC Block Box (with header bar, double-frame corner & interior pin labels)
        return (
          <g>
            {/* Pin Leads */}
            {subGeom.pins.map((p) => (
              <line
                key={`lead_${p.name}`}
                x1={p.lx}
                y1={p.ly}
                x2={p.bx}
                y2={p.by}
                stroke={pinLeadColor(p.name)}
                strokeWidth={2.2}
              />
            ))}
            {/* Outer IC Block Shell */}
            <rect
              x={-hw}
              y={-hh}
              width={hw * 2}
              height={hh * 2}
              rx={7}
              fill="#0b1224"
              stroke={subAccent}
              strokeWidth={2.3}
            />
            {/* Inner Subtle Technical Border */}
            <rect
              x={-hw + 4}
              y={-hh + 4}
              width={hw * 2 - 8}
              height={hh * 2 - 8}
              rx={4}
              fill="none"
              stroke={subAccent}
              strokeOpacity={0.22}
              strokeWidth={1}
            />
            {/* Top Colored Accent Strip */}
            <rect
              x={-hw + 1}
              y={-hh + 1}
              width={hw * 2 - 2}
              height={7}
              rx={4}
              fill={subAccent}
              fillOpacity={0.28}
            />
            {/* Interior Pin Labels */}
            {subGeom.pins.map((p) => {
              if (p.side === 'left') {
                return (
                  <text
                    key={`pl_${p.name}`}
                    x={-hw + 8}
                    y={p.by + 3.5}
                    textAnchor="start"
                    fill="#cbd5e1"
                    fontSize="9"
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {p.name}
                  </text>
                );
              }
              if (p.side === 'right') {
                return (
                  <text
                    key={`pr_${p.name}`}
                    x={hw - 8}
                    y={p.by + 3.5}
                    textAnchor="end"
                    fill="#cbd5e1"
                    fontSize="9"
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {p.name}
                  </text>
                );
              }
              if (p.side === 'top') {
                return (
                  <text
                    key={`pt_${p.name}`}
                    x={p.bx}
                    y={-hh + 17}
                    textAnchor="middle"
                    fill={p.name === 'VDD' ? '#fca5a5' : '#cbd5e1'}
                    fontSize="8.5"
                    fontWeight="bold"
                    className="font-mono"
                  >
                    {p.name}
                  </text>
                );
              }
              return (
                <text
                  key={`pb_${p.name}`}
                  x={p.bx}
                  y={hh - 7}
                  textAnchor="middle"
                  fill={p.name === 'GND' ? '#93c5fd' : '#cbd5e1'}
                  fontSize="8.5"
                  fontWeight="bold"
                  className="font-mono"
                >
                  {p.name}
                </text>
              );
            })}
          </g>
        );
      }

      // net_label (dynamic pill width so long hierarchical SREF nets never overflow!)
      const lblW = computeSchematicLabelWidth(c.name);
      return (
        <g>
          <rect
            x={-lblW / 2}
            y={-10}
            width={lblW}
            height={20}
            rx={4}
            fill="#064e3b"
            stroke="#34d399"
            strokeWidth={1.6}
          />
        </g>
      );
    };

    const wUm = ((c.wLambda ?? 6) * tech.lambdaUm).toFixed(2);
    const lUm = ((c.lLambda ?? 2) * tech.lambdaUm).toFixed(2);
    const dynLblW =
      c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out'
        ? computeSchematicLabelWidth(c.name)
        : 0;
    const hitX =
      c.kind === 'subcell' && subGeom
        ? -subGeom.halfW - 6
        : c.kind === 'net_label'
        ? -dynLblW / 2 - 6
        : c.kind === 'port_in'
        ? -Math.max(36, dynLblW - 8)
        : -36;
    const hitY = c.kind === 'subcell' && subGeom ? -subGeom.halfH - 6 : -36;
    const hitW =
      c.kind === 'subcell' && subGeom
        ? subGeom.halfW * 2 + 12
        : c.kind === 'net_label'
        ? dynLblW + 12
        : c.kind === 'port_in' || c.kind === 'port_out'
        ? Math.max(76, dynLblW + 32)
        : 72;
    const hitH = c.kind === 'subcell' && subGeom ? subGeom.halfH * 2 + 12 : 72;

    return (
      <g key={c.id} opacity={isGhost ? 0.55 : 1} data-export-ignore={isGhost ? 'true' : undefined}>
        <g
          transform={transformStr}
          onMouseDown={onCompMouseDown}
          onDoubleClick={onCompDoubleClick}
          onTouchStart={onCompTouchStart}
          className={isGhost ? 'pointer-events-none' : tool === 'select' ? 'cursor-move' : ''}
        >
          {/* Invisible hit target */}
          <rect x={hitX} y={hitY} width={hitW} height={hitH} fill="transparent" data-export-ignore="true" />
          {isSel && (
            <rect
              x={hitX - 6}
              y={c.kind === 'net_label' ? -18 : c.kind === 'subcell' && subGeom ? hitY - 6 : -44}
              width={hitW + 12}
              height={c.kind === 'net_label' ? 36 : c.kind === 'subcell' && subGeom ? hitH + 12 : 88}
              rx={8}
              fill="rgba(56,189,248,0.12)"
              stroke="#38bdf8"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              data-export-ignore="true"
            />
          )}
          {drawBody()}
        </g>

        {/* Crisp Upright Text Labels (smart placement for horizontal rotated FETs, Subcell Blocks & mirrored pairs!) */}
        {c.kind === 'subcell' && subGeom ? (() => {
          const rotSwap = c.rot90 === 1 || c.rot90 === 3;
          const effH = rotSwap ? subGeom.halfW : subGeom.halfH;
          const effW = rotSwap ? subGeom.halfH : subGeom.halfW;
          const devSummary = subFlatCounts
            ? `${subFlatCounts.mos}M${subFlatCounts.passives > 0 ? `·${subFlatCounts.passives}RC` : ''}`
            : '';
          const isIconSymbol =
            (subStyle === 'inv' || subStyle === 'buf' || subStyle === 'nand' || subStyle === 'nor' || subStyle === 'opamp') &&
            subGeom.halfW <= 60;
          const maxInstLabelChars = Math.max(5, Math.floor((effW - 10) / 6.2));
          const displayInstName =
            c.name.length > maxInstLabelChars
              ? `${c.name.slice(0, maxInstLabelChars - 1)}…`
              : c.name;
          return (
            <g className="pointer-events-none font-mono">
              {/* Top-left instance badge (strictly clear of center top VDD pin & top-right count badge!) */}
              <text
                x={c.x - effW + 4}
                y={c.y - effH - 7}
                textAnchor="start"
                fill={subAccent}
                fontSize="10.5"
                fontWeight="bold"
              >
                <title>{c.name}</title>
                {displayInstName}
              </text>
              {/* Top-right enter-hierarchy glyph & device count */}
              <text
                x={c.x + effW - 4}
                y={c.y - effH - 7}
                textAnchor="end"
                fill="#94a3b8"
                fontSize="9"
              >
                {devSummary ? `${devSummary} ↳` : '↳'}
              </text>
              {/* Master Cell Name: centered in wide half of Op-Amp, below-left for compact gates, centered in IC block */}
              {isIconSymbol ? (
                subStyle === 'opamp' ? (
                  <text
                    x={c.x - 10}
                    y={c.y + 3}
                    textAnchor="middle"
                    fill="#e2e8f0"
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    {subTitle.length > 10 ? `${subTitle.slice(0, 9)}…` : subTitle}
                  </text>
                ) : (
                  <text
                    x={c.x - effW + 4}
                    y={c.y + effH + 12}
                    textAnchor="start"
                    fill="#cbd5e1"
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    {subTitle.length > 14 ? `${subTitle.slice(0, 13)}…` : subTitle}
                  </text>
                )
              ) : (
                <>
                  <text
                    x={c.x}
                    y={c.y - 3}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="10.5"
                    fontWeight="bold"
                  >
                    {subTitle}
                  </text>
                  {devSummary && (
                    <text
                      x={c.x}
                      y={c.y + 11}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="8.5"
                    >
                      {devSummary} · dbl-click
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })() : c.kind === 'pmos' || c.kind === 'nmos' ? (
          c.rot90 === 1 || c.rot90 === 3 ? (
            <g className="pointer-events-none font-mono">
              <text
                x={c.x}
                y={c.y + 28}
                textAnchor="middle"
                fill={c.kind === 'pmos' ? '#fdba74' : '#6ee7b7'}
                fontSize="10.5"
                fontWeight="bold"
              >
                {c.name}
              </text>
              <text
                x={c.x}
                y={c.y + 40}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="9"
              >
                {c.wLambda}/{c.lLambda}λ ({wUm}/{lUm}µm)
              </text>
            </g>
          ) : (
            <g className="pointer-events-none font-mono">
              <text
                x={c.x + (c.flipX ? -16 : 16)}
                y={c.y - 6}
                textAnchor={c.flipX ? 'end' : 'start'}
                fill={c.kind === 'pmos' ? '#fdba74' : '#6ee7b7'}
                fontSize="10.5"
                fontWeight="bold"
              >
                {c.name}
              </text>
              <text
                x={c.x + (c.flipX ? -16 : 16)}
                y={c.y + 7}
                textAnchor={c.flipX ? 'end' : 'start'}
                fill="#cbd5e1"
                fontSize="9"
              >
                {c.wLambda}/{c.lLambda}λ ({wUm}/{lUm}µm)
              </text>
              {(c.mult ?? 1) > 1 && (
                <text
                  x={c.x + (c.flipX ? -16 : 16)}
                  y={c.y + 19}
                  textAnchor={c.flipX ? 'end' : 'start'}
                  fill="#fde047"
                  fontSize="8.5"
                >
                  m={c.mult}
                </text>
              )}
            </g>
          )
        ) : c.kind === 'vdd' ? (
          <text
            x={c.x}
            y={c.y - 8}
            textAnchor="middle"
            fill="#fca5a5"
            fontSize="11"
            fontWeight="bold"
            className="pointer-events-none font-mono"
          >
            {c.name}
          </text>
        ) : c.kind === 'gnd' ? (
          <text
            x={c.x}
            y={c.y + 25}
            textAnchor="middle"
            fill="#93c5fd"
            fontSize="10"
            fontWeight="bold"
            className="pointer-events-none font-mono"
          >
            GND
          </text>
        ) : c.kind === 'port_in' || c.kind === 'port_out' || c.kind === 'net_label' ? (
          (() => {
            const localCx =
              c.kind === 'port_in'
                ? (-Math.max(26, dynLblW - 14) + 24) / 2
                : c.kind === 'port_out'
                ? (-24 + Math.max(26, dynLblW - 14)) / 2
                : 0;
            const offset = transformLocal(localCx, 0, c.flipX, c.rot90);
            return (
              <text
                x={c.x + offset.dx}
                y={c.y + offset.dy + 4}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="10.5"
                fontWeight="bold"
                className="pointer-events-none font-mono"
              >
                {c.name}
              </text>
            );
          })()
        ) : c.rot90 === 1 || c.rot90 === 3 ? (
          <g className="pointer-events-none font-mono">
            <text
              x={c.x}
              y={c.y - 26}
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="10.5"
              fontWeight="bold"
            >
              {c.name}
            </text>
            <text
              x={c.x}
              y={c.y - 14}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="9.5"
            >
              {c.value}
            </text>
          </g>
        ) : (
          <g className="pointer-events-none font-mono">
            <text x={c.x + 22} y={c.y - 3} fill="#e2e8f0" fontSize="10.5" fontWeight="bold">
              {c.name}
            </text>
            <text x={c.x + 22} y={c.y + 11} fill="#94a3b8" fontSize="9.5">
              {c.value}
            </text>
          </g>
        )}

        {/* World-Transformed Clickable Pin Terminals (hidden in clean print SVG export) */}
        {!isGhost &&
          worldPins.map((wp) => {
            const netNm = analysis.nodeNetMap.get(ptKey(wp.x, wp.y)) || '';
            const isHiNet = highlightedNet && netNm === highlightedNet;
            return (
              <g
                key={wp.id}
                data-export-ignore="true"
                onMouseDown={(e) => {
                  if (Date.now() - lastTouchTsRef.current < 450) return;
                  e.stopPropagation();
                  if (tool !== 'wire') {
                    setTool('wire');
                    setPlacingKind(null);
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                    return;
                  }
                  if (wireDraftPts.length === 0) {
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                  } else {
                    const prev = wireDraftPts[wireDraftPts.length - 1];
                    const seg = makeManhattanPoints(prev, { x: wp.x, y: wp.y }, wireBend);
                    commitChange(
                      comps,
                      normalizeSchematicWires(
                        comps,
                        [
                          ...wires,
                          { id: `w_${Date.now().toString(36)}`, points: [...wireDraftPts, ...seg.slice(1)] },
                        ],
                        { subcells: liveSubcells }
                      )
                    );
                    setWireDraftPts([]);
                  }
                }}
                onTouchStart={(e) => {
                  if (e.touches.length !== 1 || tool === 'place') return;
                  lastTouchTsRef.current = Date.now();
                  if (mobileMoreOpen) setMobileMoreOpen(false);
                  e.stopPropagation();
                  setCursorWorld({ x: wp.x, y: wp.y });
                  if (tool !== 'wire') {
                    setTool('wire');
                    setPlacingKind(null);
                    setPlacingSubcellId(null);
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                    return;
                  }
                  if (wireDraftPts.length === 0) {
                    setWireDraftPts([{ x: wp.x, y: wp.y }]);
                  } else {
                    const prev = wireDraftPts[wireDraftPts.length - 1];
                    const seg = makeManhattanPoints(prev, { x: wp.x, y: wp.y }, wireBend);
                    commitChange(
                      comps,
                      normalizeSchematicWires(
                        comps,
                        [
                          ...wires,
                          { id: `w_${Date.now().toString(36)}`, points: [...wireDraftPts, ...seg.slice(1)] },
                        ],
                        { subcells: liveSubcells }
                      )
                    );
                    setWireDraftPts([]);
                  }
                }}
                className="cursor-crosshair"
              >
                <circle cx={wp.x} cy={wp.y} r={isCompactSchematic ? 16 : 10} fill="transparent" />
                {(c.kind !== 'net_label' || isHiNet) && (
                  <circle
                    cx={wp.x}
                    cy={wp.y}
                    r={isHiNet ? 5.5 : 3.6}
                    fill={isHiNet ? '#fde047' : '#020617'}
                    stroke={isHiNet ? '#ffffff' : '#38bdf8'}
                    strokeWidth={2}
                  />
                )}
                <title>{`${c.name}.${wp.id} (Net: ${netNm})`}</title>
              </g>
            );
          })}
      </g>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CMOS Schematic Composer" className="fixed inset-0 h-[100dvh] z-50 bg-slate-950 flex flex-col text-xs text-slate-200 select-none overflow-hidden">
      {/* ==================== TOP INDUSTRIAL SCHEMATIC TOOLBAR ==================== */}
      {isCompactSchematic ? (
        <header className="min-h-11 px-2 py-1.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-1.5 shrink-0 relative z-30">
          <div className="flex items-center gap-1.5 min-w-0 shrink">
            <div className="w-7 h-7 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shadow-sm shrink-0">
              <Waypoints className="w-3.5 h-3.5 text-white" />
            </div>
            <input
              type="text"
              value={cellName}
              onChange={(e) => setCellName(e.target.value.toUpperCase())}
              className="bg-slate-950 border border-slate-700 rounded-md px-1.5 py-1 font-mono text-[11px] font-bold text-emerald-300 w-[86px] sm:w-32 min-w-0 focus:outline-none focus:border-emerald-400"
              title={lang === 'en' ? 'Schematic Cell Name' : 'Şema Hücre Adı'}
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="mobile-sch-palette-btn"
              onClick={() => {
                setMobileMoreOpen(false);
                setMobileDrawer((cur) => (cur === 'palette' ? 'none' : 'palette'));
              }}
              className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 transition shrink-0 ${
                mobileDrawer === 'palette'
                  ? 'bg-emerald-600 text-white border-emerald-400 shadow'
                  : 'bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 border-emerald-500/45'
              }`}
              title={lang === 'en' ? 'Components & Templates' : 'Elemanlar & Şablonlar'}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'en' ? 'Add' : 'Ekle'}</span>
            </button>

            <button
              type="button"
              data-testid="mobile-sch-inspector-btn"
              onClick={() => {
                setMobileMoreOpen(false);
                setMobileDrawer((cur) => (cur === 'inspector' ? 'none' : 'inspector'));
              }}
              className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 transition shrink-0 relative ${
                mobileDrawer === 'inspector'
                  ? 'bg-sky-600 text-white border-sky-400 shadow'
                  : 'bg-slate-800 hover:bg-slate-700 text-sky-200 border-slate-700'
              }`}
              title={
                lang === 'en'
                  ? 'Inspector, ERC, Live SPICE & Push to Layout'
                  : 'Özellikler, ERC, Canlı SPICE & Layout’a Aktar'
              }
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'en' ? 'SPICE' : 'SPICE'}</span>
              {(selectedComp || hasUnsyncedLayoutChanges) && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    hasUnsyncedLayoutChanges ? 'bg-amber-300 animate-pulse' : 'bg-emerald-400'
                  }`}
                />
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                data-testid="mobile-sch-more-btn"
                onClick={() => {
                  setMobileDrawer('none');
                  setMobileMoreOpen((v) => !v);
                }}
                className={`p-1.5 rounded-lg border transition shrink-0 ${
                  mobileMoreOpen
                    ? 'bg-indigo-600 text-white border-indigo-400'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
                title={lang === 'en' ? 'More Tools & Exports' : 'Diğer Araçlar & Dışa Aktar'}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {mobileMoreOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setMobileMoreOpen(false)}
                  />
                  <div
                    data-testid="mobile-sch-more-menu"
                    className="absolute right-0 top-10 z-50 w-60 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-2 space-y-1.5"
                  >
                    {liveLvs && liveLvs.status !== 'empty' && (
                      <div
                        className={`px-2.5 py-1.5 rounded-lg border font-mono text-[11px] font-bold flex items-center justify-between ${
                          liveLvs.status === 'pass'
                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                            : 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <GitCompare className="w-3.5 h-3.5 shrink-0" />
                          <span>LVS</span>
                        </span>
                        <span>
                          {liveLvs.status === 'pass'
                            ? 'Clean ✓'
                            : `${liveLvs.issues.length} ${lang === 'en' ? 'diff' : 'fark'}`}
                        </span>
                      </div>
                    )}

                    {hasAnyLayoutDevices && (
                      <button
                        type="button"
                        data-testid="sync-from-layout-btn"
                        onClick={() => {
                          setMobileMoreOpen(false);
                          setShowLayoutSyncPrompt(true);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg bg-teal-950/70 hover:bg-teal-900/70 border border-teal-500/45 text-teal-100 font-bold text-[11px] flex items-center justify-between gap-1.5"
                      >
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                          <span>{lang === 'en' ? 'Sync From Layout' : 'Layout’tan Al'}</span>
                        </span>
                        {layoutDiff.totalAddedSymbolCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold font-mono">
                            +{layoutDiff.totalAddedSymbolCount}
                          </span>
                        )}
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={comps.length === 0}
                        onClick={() => {
                          setMobileMoreOpen(false);
                          handleAutoTidy();
                        }}
                        className="px-2 py-1.5 rounded-lg bg-fuchsia-950/70 hover:bg-fuchsia-900/70 border border-fuchsia-500/45 text-fuchsia-200 font-bold text-[11px] flex items-center justify-center gap-1 disabled:opacity-35"
                      >
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>{lang === 'en' ? 'Auto-Tidy' : 'Oto-Düzen'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRubberBandWires((r) => !r)}
                        className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] flex items-center justify-center gap-1 ${
                          rubberBandWires
                            ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        <span>{rubberBandWires ? '⛓ Stretch' : '⛓ Detach'}</span>
                      </button>
                    </div>

                    <div className="border-t border-slate-800 pt-1.5">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1">
                        {lang === 'en' ? 'Export Schematic' : 'Şemayı İndir'}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMoreOpen(false);
                            handleExportSvg();
                          }}
                          className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-bold text-[10.5px] flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3 shrink-0" />
                          <span>SVG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMoreOpen(false);
                            handleExportPng();
                          }}
                          className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 font-bold text-[10.5px] flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3 shrink-0" />
                          <span>PNG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMoreOpen(false);
                            handleExportCir();
                          }}
                          className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[10.5px] flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3 shrink-0" />
                          <span>.cir</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              data-testid="mobile-sch-close-btn"
              onClick={handleRequestSwitchToLayout}
              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 shadow transition"
              title={
                lang === 'en'
                  ? 'Close Schematic Composer and switch back to Layout View'
                  : 'Şema Editörünü kapat ve Layout görünümüne dön'
              }
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Layout</span>
              {hasUnsyncedChanges && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />
              )}
            </button>
          </div>
        </header>
      ) : (
      <header className="h-12 px-2.5 xl:px-4 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shadow-sm shrink-0">
            <Waypoints className="w-4 h-4 text-white" />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden 2xl:inline font-bold text-sm text-white whitespace-nowrap">
              {lang === 'en' ? 'Schematic Composer' : 'Şema Editörü (Composer)'}
            </span>
            <input
              type="text"
              value={cellName}
              onChange={(e) => setCellName(e.target.value.toUpperCase())}
              className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 font-mono text-xs font-bold text-emerald-300 w-28 xl:w-32 2xl:w-36 focus:outline-none focus:border-emerald-400"
              title={lang === 'en' ? 'Schematic Cell Name' : 'Şema Hücre Adı'}
            />
            <span className="hidden 2xl:inline text-[10.5px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800 whitespace-nowrap truncate max-w-[180px]">
              {tech.name} (1λ={tech.lambdaUm}µm)
            </span>
          </div>
        </div>

        {/* Center Editing Tools */}
        <div className="flex items-center gap-1 vlsi-tool-group p-1 rounded-lg shrink-0">
          <button
            onClick={() => {
              setTool('select');
              setPlacingKind(null);
              setWireDraftPts([]);
            }}
            className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
              tool === 'select'
                ? 'bg-sky-600 text-white shadow'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Select & Move (V)"
          >
            <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? 'Select (V)' : 'Seç (V)'}</span>
          </button>
          <button
            onClick={() => {
              setTool('wire');
              setPlacingKind(null);
            }}
            className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
              tool === 'wire'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Orthogonal Wire (W — Space flips bend)"
          >
            <Waypoints className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'en' ? 'Wire (W)' : 'Kablo (W)'}</span>
          </button>
          <button
            onClick={() => setRubberBandWires((r) => !r)}
            className={`px-2 py-1 rounded-md font-semibold text-[10.5px] flex items-center gap-1 whitespace-nowrap shrink-0 transition border cursor-pointer ${
              rubberBandWires
                ? 'bg-slate-800/90 border-emerald-500/55 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title={
              lang === 'en'
                ? 'Rubber-Band Wires (Stretch Mode): connected wires stretch orthogonally when dragging ports/devices'
                : 'Esnek Kablo Takibi (Stretch): port/eleman sürüklerken bağlı kablolar dik açıyla birlikte gelir'
            }
          >
            <span>{rubberBandWires ? '⛓ Stretch' : '⛓ Detach'}</span>
          </button>
          <button
            onClick={handleAutoTidy}
            disabled={comps.length === 0}
            className="px-2 py-1 rounded-md font-semibold text-[10.5px] flex items-center gap-1 whitespace-nowrap shrink-0 transition border bg-slate-800/85 hover:bg-slate-700 border-slate-700 hover:border-fuchsia-500/50 text-slate-100 disabled:opacity-30 cursor-pointer"
            title={
              lang === 'en'
                ? 'Topology-Aware Auto-Tidy: auto-faces Current Mirrors, Diff Pairs, 5T OTA / Miller Op-Amp, 6T SRAM & CMOS Gates cleanly (Undoable with Ctrl+Z)'
                : 'Topoloji Odaklı Oto-Düzen: Akım Aynaları, Fark Çiftleri, 5T OTA / Miller Op-Amp, 6T SRAM ve CMOS Kapılarını karşılıklı ve çakışmasız dizer (Ctrl+Z ile geri alınır)'
            }
          >
            <Sparkles className="w-3 h-3 text-fuchsia-400 shrink-0" />
            <span>{lang === 'en' ? 'Auto-Tidy' : 'Oto-Düzen'}</span>
          </button>

          <div className="w-px h-4 bg-slate-800 mx-0.5" />

          <button
            onClick={handleRotateSelected}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
            title="Rotate 90° (R)"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleFlipSelected}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
            title="Mirror Horizontal (H)"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleDuplicateSelected}
            disabled={selectedCompIds.length === 0}
            className="p-1.5 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-300 hover:text-white"
            title="Duplicate (Ctrl+D)"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleDeleteSelected}
            disabled={selectedCompIds.length === 0 && selectedWireIds.length === 0}
            className="p-1.5 rounded hover:bg-rose-900/60 disabled:opacity-30 text-rose-300"
            title="Delete (Del)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-800 mx-0.5" />

          <button
            onClick={handleUndo}
            disabled={past.length === 0}
            className="p-1.5 rounded hover:bg-slate-800 disabled:opacity-30 text-sky-400"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleRedo}
            disabled={future.length === 0}
            className="p-1.5 rounded hover:bg-slate-800 disabled:opacity-30 text-sky-400"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-800 mx-0.5" />

          <button
            onClick={() => setZoom((z) => Math.max(0.03, Number((z * 0.8).toFixed(3))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={fitView}
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 font-mono text-[10.5px]"
            title="Fit View (F)"
          >
            Fit
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Exports & Close */}
        <div className="flex items-center gap-1.5">
          {liveLvs && liveLvs.status !== 'empty' && (
            <div
              className={`px-2 py-1 rounded-lg border font-mono text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                liveLvs.status === 'pass'
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                  : 'bg-rose-500/15 border-rose-500/45 text-rose-300'
              }`}
              title={
                liveLvs.status === 'pass'
                  ? lang === 'en'
                    ? 'Current schematic matches physical Layout (LVS Clean)'
                    : 'Mevcut şema fiziksel Layout ile birebir eşleşiyor (LVS Temiz)'
                  : lang === 'en'
                  ? `Schematic vs Layout: ${liveLvs.issues.length} LVS difference(s)`
                  : `Şema vs Layout: ${liveLvs.issues.length} LVS farkı`
              }
            >
              <GitCompare className="w-3 h-3 shrink-0" />
              <span>
                {liveLvs.status === 'pass'
                  ? lang === 'en'
                    ? 'LVS ✓'
                    : 'LVS ✓'
                  : `LVS: ${liveLvs.issues.length}`}
              </span>
            </div>
          )}
          {hasAnyLayoutDevices && (
            <button
              onClick={() => setShowLayoutSyncPrompt(true)}
              data-testid="sync-from-layout-btn"
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition cursor-pointer ${
                hasUnsyncedLayoutChanges
                  ? 'bg-teal-700/25 hover:bg-teal-700/40 border-teal-400/70 text-teal-100 shadow-sm'
                  : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700/85 hover:border-teal-500/50 text-slate-100'
              }`}
              title={
                lang === 'en'
                  ? 'Import or ECO-sync MOSFETs, Resistors & Capacitors from Layout into Schematic'
                  : 'Layout’taki MOSFET, Direnç ve Kapasitör değişikliklerini Şematiğe aktar'
              }
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span>{lang === 'en' ? 'From Layout' : 'Layout’tan Al'}</span>
              {layoutDiff.totalAddedSymbolCount > 0 || layoutDiff.removedCompIds.length > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold font-mono tabular-nums leading-tight">
                  {[
                    layoutDiff.totalAddedSymbolCount > 0 ? `+${layoutDiff.totalAddedSymbolCount}` : '',
                    layoutDiff.removedCompIds.length > 0 ? `-${layoutDiff.removedCompIds.length}` : '',
                  ]
                    .filter(Boolean)
                    .join('/')}
                </span>
              ) : hasUnsyncedLayoutChanges ? (
                <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
              ) : null}
            </button>
          )}
          <button
            onClick={handleExportSvg}
            className="px-2 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 hover:border-sky-500/50 text-slate-100 font-semibold flex items-center gap-1 shrink-0 transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Export print-ready Black-on-White IEEE Vector SVG (auto-cropped)'
                : 'Baskıya hazır Beyaz Üzerine Siyah IEEE Vektör SVG indir (otomatik kırpılmış)'
            }
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden 2xl:inline">SVG</span>
          </button>
          <button
            onClick={handleExportPng}
            className="px-2 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 hover:border-indigo-500/50 text-slate-100 font-semibold flex items-center gap-1 shrink-0 transition cursor-pointer"
            title={
              lang === 'en'
                ? 'Export print-ready 3× HiDPI Black-on-White PNG image (auto-cropped)'
                : 'Baskıya hazır yüksek çözünürlüklü (3× HiDPI) PNG görseli indir'
            }
          >
            <Download className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden 2xl:inline">PNG</span>
          </button>
          <button
            onClick={handleExportCir}
            className="px-2 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 hover:border-emerald-500/50 text-slate-100 font-semibold flex items-center gap-1 shrink-0 transition cursor-pointer"
            title={lang === 'en' ? 'Download SPICE .cir netlist' : 'SPICE .cir netlist indir'}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden 2xl:inline">.cir</span>
          </button>
          <button
            onClick={handleRequestSwitchToLayout}
            className="px-2.5 2xl:px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 border border-sky-500/40 text-white font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm transition relative cursor-pointer"
            title={
              lang === 'en'
                ? 'Close Schematic Composer and switch back to Layout View'
                : 'Şema Editörünü kapat ve Layout görünümüne dön'
            }
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden 2xl:inline">
              {lang === 'en' ? 'Switch to Layout View' : 'Layout Görünümüne Dön'}
            </span>
            <span className="2xl:hidden">
              {lang === 'en' ? 'Layout' : 'Layout'}
            </span>
            {hasUnsyncedChanges && (
              <span
                className="w-2 h-2 rounded-full bg-amber-300 animate-pulse"
                title={
                  lang === 'en'
                    ? 'Unsynced schematic changes'
                    : 'Layout’a aktarılmamış şema değişiklikleri var'
                }
              />
            )}
          </button>
        </div>
      </header>
      )}

      {/* ==================== 3-PANE WORKSPACE (RESPONSIVE DRAWERS ON MOBILE) ==================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Mobile Slide-Over Backdrop */}
        {isCompactSchematic && mobileDrawer !== 'none' && (
          <div
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-[2px]"
            onClick={() => setMobileDrawer('none')}
          />
        )}

        {/* LEFT PALETTE: COMPONENTS & TEMPLATES */}
        {(!isCompactSchematic || mobileDrawer === 'palette') && (
        <aside
          data-testid="schematic-left-palette"
          className={
            isCompactSchematic
              ? 'fixed inset-y-0 left-0 z-40 w-[276px] max-w-[86vw] bg-slate-900 border-r border-slate-700 p-3 flex flex-col gap-3 overflow-y-auto shadow-2xl'
              : 'w-60 bg-slate-900 border-r border-slate-800 p-3 flex flex-col gap-3 overflow-y-auto shrink-0'
          }
        >
          {isCompactSchematic && (
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 shrink-0">
              <span className="font-bold text-xs text-white flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                {lang === 'en' ? 'Add Component / Template' : 'Eleman / Şablon Ekle'}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawer('none')}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* Active Devices */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              {lang === 'en' ? 'CMOS Transistors' : 'CMOS Transistörler'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => startPlaceComponent('pmos')}
                className={`p-2 rounded-lg border font-semibold text-left transition cursor-pointer ${
                  tool === 'place' && placingKind === 'pmos'
                    ? 'bg-orange-600 text-white border-orange-300 shadow-sm'
                    : 'bg-slate-950/85 hover:bg-slate-800 text-slate-100 border-slate-800 hover:border-orange-400/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${tool === 'place' && placingKind === 'pmos' ? 'bg-white' : 'bg-orange-400'}`} />
                    <span>PMOS</span>
                  </span>
                  <span className={`w-4 h-4 inline-flex items-center justify-center text-[9.5px] rounded border vlsi-kbd-cap ${
                    tool === 'place' && placingKind === 'pmos'
                      ? 'bg-orange-700 border-orange-300/60 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}>P</span>
                </div>
                <div className={`text-[9.5px] font-mono mt-0.5 ${tool === 'place' && placingKind === 'pmos' ? 'text-orange-100' : 'text-slate-400'}`}>4-Term FET</div>
              </button>
              <button
                onClick={() => startPlaceComponent('nmos')}
                className={`p-2 rounded-lg border font-semibold text-left transition cursor-pointer ${
                  tool === 'place' && placingKind === 'nmos'
                    ? 'bg-emerald-700 text-white border-emerald-400 shadow-sm'
                    : 'bg-slate-950/85 hover:bg-slate-800 text-slate-100 border-slate-800 hover:border-emerald-400/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${tool === 'place' && placingKind === 'nmos' ? 'bg-white' : 'bg-emerald-400'}`} />
                    <span>NMOS</span>
                  </span>
                  <span className={`w-4 h-4 inline-flex items-center justify-center text-[9.5px] rounded border vlsi-kbd-cap ${
                    tool === 'place' && placingKind === 'nmos'
                      ? 'bg-emerald-800 border-emerald-400/60 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}>N</span>
                </div>
                <div className={`text-[9.5px] font-mono mt-0.5 ${tool === 'place' && placingKind === 'nmos' ? 'text-emerald-100' : 'text-slate-400'}`}>4-Term FET</div>
              </button>
            </div>
          </div>

          {/* Passives & Sources */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              {lang === 'en' ? 'Passives & Sources' : 'Pasifler & Kaynaklar'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { kind: 'res', label: 'Resistor', sub: 'R (Ω)' },
                  { kind: 'cap', label: 'Capacitor', sub: 'C (fF)' },
                  { kind: 'vdc', label: 'DC Source', sub: 'VDC' },
                  { kind: 'vpulse', label: 'Pulse Src', sub: 'VPULSE' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  onClick={() => startPlaceComponent(item.kind)}
                  className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                    tool === 'place' && placingKind === item.kind
                      ? 'bg-sky-700 text-white border-sky-400 shadow-sm'
                      : 'bg-slate-950/85 hover:bg-slate-800 text-slate-100 border-slate-800 hover:border-sky-500/50'
                  }`}
                >
                  <div className="font-semibold text-[11px]">{item.label}</div>
                  <div className={`text-[9.5px] font-mono ${tool === 'place' && placingKind === item.kind ? 'text-sky-100' : 'text-slate-400'}`}>{item.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Power Rails & Ports */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
              {lang === 'en' ? 'Power Rails & I/O Ports' : 'Güç Baraları & Portlar'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { kind: 'vdd', label: 'VDD Rail', dot: 'bg-rose-400', hoverBorder: 'hover:border-rose-400/60', span: '' },
                  { kind: 'gnd', label: 'GND', dot: 'bg-sky-400', hoverBorder: 'hover:border-sky-400/60', span: '' },
                  { kind: 'port_in', label: 'Input Port', dot: 'bg-cyan-400', hoverBorder: 'hover:border-cyan-400/60', span: '' },
                  { kind: 'port_out', label: 'Output Port', dot: 'bg-purple-400', hoverBorder: 'hover:border-purple-400/60', span: '' },
                  { kind: 'net_label', label: 'Net Label', dot: 'bg-emerald-400', hoverBorder: 'hover:border-emerald-400/60', span: 'col-span-2' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  onClick={() => startPlaceComponent(item.kind)}
                  className={`px-2 py-1.5 rounded-lg border font-semibold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${item.span} ${
                    tool === 'place' && placingKind === item.kind
                      ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-sm'
                      : `bg-slate-950/85 hover:bg-slate-800 border-slate-800 ${item.hoverBorder} text-slate-100`
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tool === 'place' && placingKind === item.kind ? 'bg-slate-950' : item.dot}`} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Subcells & Hierarchical Blocks Library */}
          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-bold uppercase tracking-wider text-violet-400 flex items-center gap-1">
                <Box className="w-3 h-3" />
                <span>{lang === 'en' ? 'Subcells & Blocks' : 'Alt Hücre & Bloklar'}</span>
              </div>
              <span className="text-[9px] font-mono text-slate-500">
                {Object.keys(liveSubcells).length}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="save-sheet-subcell-btn"
                disabled={comps.length === 0}
                onClick={() => handleOpenCreateSubcellModal('sheet')}
                className="px-2 py-1.5 rounded-lg bg-violet-950/60 hover:bg-violet-900/70 disabled:opacity-35 border border-violet-500/45 text-violet-200 font-bold text-[10px] flex items-center justify-center gap-1 transition"
                title={
                  lang === 'en'
                    ? 'Save the current schematic sheet as a reusable hierarchical block symbol'
                    : 'Mevcut şemayı tekrar kullanılabilir hiyerarşik blok sembolü olarak kaydet'
                }
              >
                <PackagePlus className="w-3 h-3 shrink-0" />
                <span className="truncate">{lang === 'en' ? 'Save Sheet' : 'Blok Yap'}</span>
              </button>
              <button
                type="button"
                data-testid="extract-selection-subcell-btn"
                disabled={selectedCompIds.length === 0}
                onClick={() => handleOpenCreateSubcellModal('selection')}
                className="px-2 py-1.5 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/70 disabled:opacity-35 border border-indigo-500/45 text-indigo-200 font-bold text-[10px] flex items-center justify-center gap-1 transition"
                title={
                  lang === 'en'
                    ? 'Group selected devices into a new hierarchical subcell block'
                    : 'Seçili elemanları yeni bir hiyerarşik alt hücre bloğuna dönüştür'
                }
              >
                <FolderInput className="w-3 h-3 shrink-0" />
                <span className="truncate">{lang === 'en' ? 'Extract Sel' : 'Seçimden'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
              {Object.values(liveSubcells).map((def) => {
                const isCyclic = Boolean(
                  activeSubcellId && detectSubcellCycle(activeSubcellId, def.id, liveSubcells)
                );
                const isActivePlace = tool === 'place' && placingKind === 'subcell' && placingSubcellId === def.id;
                const flatC = countSubcellFlatDevices(def.id, liveSubcells);
                const usage = countSubcellUsage(def.id, rootSheet.comps, liveSubcells);
                const canDelete = !def.id.startsWith('sub_cmos_') && def.id !== 'sub_current_mirror' && def.id !== 'sub_ota_5t' && def.id !== 'sub_miller_opamp' && usage === 0 && activeSubcellId !== def.id;
                return (
                  <div
                    key={def.id}
                    className={`rounded-lg border transition overflow-hidden flex flex-col ${
                      isActivePlace
                        ? 'bg-violet-600/35 border-violet-300 shadow'
                        : isCyclic
                        ? 'bg-slate-950/50 border-slate-800/70 opacity-45'
                        : 'bg-slate-950 hover:bg-slate-800/90 border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`place-subcell-${def.id}`}
                      disabled={isCyclic}
                      onClick={() => startPlaceSubcell(def.id)}
                      className="p-1.5 text-left flex-1 min-w-0 disabled:cursor-not-allowed"
                      title={
                        isCyclic
                          ? lang === 'en'
                            ? 'Cannot place inside itself (cyclic hierarchy)'
                            : 'Kendi içine yerleştirilemez (döngü)'
                          : `${def.name} (${def.pins.length} pins · ${flatC.mos}M${flatC.passives > 0 ? `·${flatC.passives}RC` : ''}) — Click to place`
                      }
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: def.accentColor || '#38bdf8' }}
                        />
                        <span className="font-mono font-bold text-[10px] text-slate-100 truncate">
                          {def.name}
                        </span>
                      </div>
                      <div className="text-[9px] font-mono text-slate-400 mt-0.5 flex items-center justify-between gap-1">
                        <span>
                          {def.pins.length}p · {flatC.mos}M{flatC.passives > 0 ? `+${flatC.passives}RC` : ''}
                        </span>
                        {isCyclic && (
                          <span className="text-rose-400 font-bold">Cycle</span>
                        )}
                      </div>
                    </button>
                    <div className="flex items-center border-t border-slate-800/80 bg-slate-900/70">
                      <button
                        type="button"
                        disabled={activeSubcellId === def.id}
                        onClick={() => handleDescendIntoSubcell(def.id, '', def.name)}
                        className="flex-1 py-0.5 px-1.5 text-[9px] font-bold text-violet-300 hover:text-white hover:bg-violet-900/40 disabled:opacity-40 flex items-center justify-center gap-0.5"
                        title={lang === 'en' ? 'Open & edit master schematic' : 'Ana şemayı aç & düzenle'}
                      >
                        <span>↳ {lang === 'en' ? 'Edit' : 'Aç'}</span>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSubcellMaster(def.id)}
                          className="py-0.5 px-1.5 text-rose-400 hover:bg-rose-950/60"
                          title={lang === 'en' ? 'Delete unused custom subcell' : 'Kullanılmayan alt hücreyi sil'}
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1">
              <Layers className="w-3 h-3" />
              <span>{lang === 'en' ? 'Circuit Templates' : 'Hazır Devre Şemaları'}</span>
            </div>
            <div className="space-y-1">
              {HIERARCHICAL_SCHEMATIC_TEMPLATES.map((htpl) => (
                <button
                  key={htpl.id}
                  type="button"
                  data-testid={`load-hier-tpl-${htpl.id}`}
                  onClick={() => handleLoadHierarchicalTemplate(htpl)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-left font-semibold text-[11px] border transition flex items-center justify-between gap-1.5 ${
                    cellName === htpl.cellName && hierarchyStack.length === 0
                      ? 'bg-violet-600/35 border-violet-400 text-violet-100'
                      : 'bg-violet-950/35 border-violet-500/35 text-violet-200 hover:bg-violet-900/50'
                  }`}
                >
                  <span className="truncate">{htpl.label}</span>
                  <span className="px-1 py-0.2 rounded bg-violet-500/30 border border-violet-400/40 text-[8.5px] font-mono font-extrabold text-violet-200 shrink-0">
                    HIER
                  </span>
                </button>
              ))}
              {SCHEMATIC_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => handleLoadTemplate(tpl)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-left font-semibold text-[11px] border transition ${
                    cellName === tpl.cellName
                      ? 'bg-indigo-600/30 border-indigo-400 text-indigo-100'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {tpl.label}
                </button>
              ))}
              {hasAnyLayoutDevices && (
                <button
                  onClick={() => {
                    setMobileDrawer('none');
                    setShowLayoutSyncPrompt(true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left font-bold text-[11px] bg-teal-950/60 hover:bg-teal-900/70 border border-teal-500/40 text-teal-200 flex items-center justify-between gap-1.5"
                >
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    <Sparkles className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                    <span className="truncate">
                      {lang === 'en'
                        ? `Sync from Layout (${layoutDiff.layoutFoldedCount}M${extractedPassives.length > 0 ? `+${extractedPassives.length}RC` : ''})`
                        : `Layout’tan Aktar (${layoutDiff.layoutFoldedCount}M${extractedPassives.length > 0 ? `+${extractedPassives.length}RC` : ''})`}
                    </span>
                  </span>
                  {layoutDiff.totalAddedSymbolCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-950 text-[9.5px] font-extrabold font-mono shrink-0">
                      +{layoutDiff.totalAddedSymbolCount}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={handleRequestBlankSheet}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-[11px] bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400"
              >
                {lang === 'en' ? 'Blank Schematic Sheet' : 'Boş Şema Sayfası'}
              </button>
            </div>
          </div>
        </aside>
        )}

        {/* CENTER INFINITE DRAFTING CANVAS + HIERARCHY BREADCRUMB BAR */}
        <main className="flex-1 flex flex-col relative bg-[#030712] overflow-hidden min-w-0">
          {(hierarchyStack.length > 0 || analysis.hasHierarchy) && (
            <div
              data-testid="schematic-hierarchy-breadcrumb"
              className={`shrink-0 px-2.5 py-1.5 border-b flex items-center justify-between gap-2 text-[11px] z-20 ${
                hierarchyStack.length > 0
                  ? 'bg-amber-950/55 border-amber-500/45 text-amber-100'
                  : 'bg-slate-900/90 border-slate-800 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
                {hierarchyStack.length > 0 && (
                  <button
                    type="button"
                    data-testid="hierarchy-ascend-btn"
                    onClick={() => handleAscendToDepth(hierarchyStack.length - 1)}
                    className="px-2 py-0.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[10.5px] flex items-center gap-1 shrink-0 shadow transition"
                    title={lang === 'en' ? 'Return to parent sheet (Esc)' : 'Üst şemaya dön (Esc)'}
                  >
                    <ArrowUpLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>{isCompactSchematic ? (lang === 'en' ? 'Back' : 'Geri') : lang === 'en' ? 'Ascend (Esc)' : 'Üste Çık (Esc)'}</span>
                  </button>
                )}

                {isCompactSchematic && hierarchyStack.length > 0 ? (
                  <div className="flex items-center gap-1 min-w-0 font-mono text-[10.5px]">
                    <span className="text-amber-300/80 shrink-0">
                      L{hierarchyStack.length}:
                    </span>
                    <span className="font-bold text-white truncate">
                      {hierarchyStack[hierarchyStack.length - 1].instanceName} ({cellName})
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 min-w-0 font-mono text-[10.5px]">
                    <button
                      type="button"
                      data-testid="breadcrumb-level-0"
                      disabled={hierarchyStack.length === 0}
                      onClick={() => handleAscendToDepth(0)}
                      className={`px-1.5 py-0.5 rounded whitespace-nowrap transition ${
                        hierarchyStack.length === 0
                          ? 'font-bold text-emerald-300 cursor-default'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      TOP: {rootSheet.cellName}
                    </button>
                    {hierarchyStack.map((fr, idx) => {
                      const isLast = idx === hierarchyStack.length - 1;
                      const label = isLast
                        ? `${fr.instanceName} (${cellName})`
                        : `${fr.instanceName} (${hierarchyStack[idx + 1].parentCellName})`;
                      return (
                        <React.Fragment key={`${fr.subcellId}_${idx}`}>
                          <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
                          <button
                            type="button"
                            data-testid={`breadcrumb-level-${idx + 1}`}
                            disabled={isLast}
                            onClick={() => handleAscendToDepth(idx + 1)}
                            className={`px-1.5 py-0.5 rounded whitespace-nowrap transition ${
                              isLast
                                ? 'bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold cursor-default'
                                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hierarchyStack.length > 0 && activeSubcellId ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/45 text-amber-200 font-mono text-[9.5px] font-bold whitespace-nowrap">
                    {(() => {
                      const uses = countSubcellUsage(activeSubcellId, rootSheet.comps, liveSubcells);
                      return isCompactSchematic
                        ? `${uses}×`
                        : lang === 'en'
                        ? `Master · used by ${uses}×`
                        : `Ana Blok · ${uses}× kullanım`;
                    })()}
                  </span>
                ) : (
                  <span className="hidden md:inline text-[10px] text-violet-300/90 font-medium whitespace-nowrap">
                    {lang === 'en'
                      ? `${analysis.subcellCount} block(s) — Double-click any block or press E to descend`
                      : `${analysis.subcellCount} blok — İçine girmek için bloğa çift tıklayın veya E'ye basın`}
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="flex-1 relative min-h-0 overflow-hidden">
          <svg
            ref={svgRef}
            className="w-full h-full block touch-none"
            style={{
              cursor: isPanning
                ? 'grabbing'
                : tool === 'wire' || tool === 'place'
                ? 'crosshair'
                : 'default',
            }}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={handleCanvasMouseUp}
            onTouchStart={handleCanvasTouchStart}
            onTouchMove={handleCanvasTouchMove}
            onTouchEnd={handleCanvasTouchEnd}
            onTouchCancel={handleCanvasTouchEnd}
            onWheel={handleWheel}
            onContextMenu={(e) => e.preventDefault()}
          >
            <defs>
              <pattern
                id="schMinorGrid"
                width={GRID * zoom}
                height={GRID * zoom}
                x={pan.x % (GRID * zoom)}
                y={pan.y % (GRID * zoom)}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${GRID * zoom} 0 L 0 0 0 ${GRID * zoom}`}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="1"
                />
              </pattern>
              <pattern
                id="schMajorGrid"
                width={GRID * 5 * zoom}
                height={GRID * 5 * zoom}
                x={pan.x % (GRID * 5 * zoom)}
                y={pan.y % (GRID * 5 * zoom)}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${GRID * 5 * zoom} 0 L 0 0 0 ${GRID * 5 * zoom}`}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="1.2"
                />
              </pattern>
            </defs>

            {GRID * zoom >= 6 && <rect width="100%" height="100%" fill="url(#schMinorGrid)" />}
            {GRID * 5 * zoom >= 10 && <rect width="100%" height="100%" fill="url(#schMajorGrid)" />}

            <g data-schematic-world="true" transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Batched Unselected Wires (3 merged SVG paths at LOD 1/2 or while panning -> 5,000x fewer DOM nodes!) */}
              {batchedWires.signalD && (
                <path
                  d={batchedWires.signalD}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={schematicLodTier === 2 ? Math.max(2.3, 1.1 / Math.max(0.05, zoom)) : 2.3}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
              )}
              {batchedWires.vddD && (
                <path
                  d={batchedWires.vddD}
                  fill="none"
                  stroke="#f87171"
                  strokeWidth={schematicLodTier === 2 ? Math.max(2.3, 1.1 / Math.max(0.05, zoom)) : 2.3}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
              )}
              {batchedWires.gndD && (
                <path
                  d={batchedWires.gndD}
                  fill="none"
                  stroke="#60a5fa"
                  strokeWidth={schematicLodTier === 2 ? Math.max(2.3, 1.1 / Math.max(0.05, zoom)) : 2.3}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
              )}

              {/* Interactive Drawn Orthogonal Wires (visible frustum-culled at LOD 0, or selected/highlighted at LOD 1/2) */}
              {batchedWires.interactiveWires.map((w) => {
                if (w.points.length < 2) return null;
                const d = w.points
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                  .join(' ');
                const netNm = analysis.wireNetMap.get(w.id) || '';
                const isSel = selectedWireSet.has(w.id);
                const isHi = highlightedNet === netNm;
                const stroke = isSel
                  ? '#facc15'
                  : isHi
                  ? '#fde047'
                  : netNm === 'VDD'
                  ? '#f87171'
                  : netNm === 'GND'
                  ? '#60a5fa'
                  : '#38bdf8';
                return (
                  <g key={w.id}>
                    {/* Visible wire path */}
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={
                        isSel || isHi
                          ? Math.max(3.5, schematicLodTier === 2 ? 2.6 / Math.max(0.05, zoom) : 3.5)
                          : 2.3
                      }
                      data-export-stroke-width="2.3"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      className="pointer-events-none"
                    />
                    {/* Per-Segment Interactive Drag Handles (skipped at LOD 2 or while panning for 60 FPS!) */}
                    {schematicLodTier < 2 && !isPanning && w.points.slice(0, -1).map((pa, sIdx) => {
                      const pb = w.points[sIdx + 1];
                      const isVert = pa.x === pb.x && pa.y !== pb.y;
                      const isHoriz = pa.y === pb.y && pa.x !== pb.x;
                      const isSegDragged =
                        wireDragState !== null &&
                        wireDragState.netName === netNm &&
                        ((wireDragState.axis === 'v' && isVert && pa.x === wireDragState.curCoord) ||
                          (wireDragState.axis === 'h' && isHoriz && pa.y === wireDragState.curCoord));
                      const isSegHovered =
                        tool === 'select' &&
                        ((!wireDragState &&
                          hoveredWireSeg?.wireId === w.id &&
                          hoveredWireSeg?.segIdx === sIdx) ||
                          isSegDragged);
                      const segCursor =
                        tool !== 'select'
                          ? ''
                          : isVert
                          ? 'cursor-ew-resize'
                          : isHoriz
                          ? 'cursor-ns-resize'
                          : 'cursor-pointer';
                      return (
                        <g key={`${w.id}_seg_${sIdx}`}>
                          {isSegHovered && (
                            <line
                              x1={pa.x}
                              y1={pa.y}
                              x2={pb.x}
                              y2={pb.y}
                              stroke="#fde047"
                              strokeWidth={5.5}
                              strokeOpacity={0.55}
                              strokeLinecap="round"
                              className="pointer-events-none"
                              data-export-ignore="true"
                            />
                          )}
                          <line
                            x1={pa.x}
                            y1={pa.y}
                            x2={pb.x}
                            y2={pb.y}
                            stroke="transparent"
                            strokeWidth={isCompactSchematic ? 22 : 14}
                            data-export-ignore="true"
                            className={segCursor}
                            onMouseEnter={() => {
                              if (tool === 'select') setHoveredWireSeg({ wireId: w.id, segIdx: sIdx });
                            }}
                            onMouseLeave={() => {
                              setHoveredWireSeg((cur) =>
                                cur && cur.wireId === w.id && cur.segIdx === sIdx ? null : cur
                              );
                            }}
                            onMouseDown={(e) => {
                              if (Date.now() - lastTouchTsRef.current < 450) return;
                              if (tool === 'wire') return;
                              e.stopPropagation();
                              const pt = screenToWorld(e.clientX, e.clientY);
                              if (e.shiftKey) {
                                setSelectedWireIds((prev) =>
                                  prev.includes(w.id) ? prev.filter((id) => id !== w.id) : [...prev, w.id]
                                );
                                setHighlightedNet(netNm);
                                return;
                              }
                              setSelectedWireIds([w.id]);
                              setSelectedCompIds([]);
                              setHighlightedNet(netNm);
                              if (tool === 'select' && (isVert || isHoriz)) {
                                setWireDragState({
                                  wireId: w.id,
                                  segIdx: sIdx,
                                  axis: isVert ? 'v' : 'h',
                                  origCoord: isVert ? pa.x : pa.y,
                                  curCoord: isVert ? pa.x : pa.y,
                                  netName: netNm,
                                  startWorld: pt,
                                  initialComps: JSON.parse(JSON.stringify(comps)),
                                  initialWires: JSON.parse(JSON.stringify(wires)),
                                });
                              }
                            }}
                            onTouchStart={(e) => {
                              if (e.touches.length !== 1 || tool === 'wire' || tool === 'place') return;
                              lastTouchTsRef.current = Date.now();
                              if (mobileMoreOpen) setMobileMoreOpen(false);
                              e.stopPropagation();
                              const t = e.touches[0];
                              const pt = screenToWorld(t.clientX, t.clientY);
                              setCursorWorld(pt);
                              if (mobileMultiSelect) {
                                setSelectedWireIds((prev) =>
                                  prev.includes(w.id) ? prev.filter((id) => id !== w.id) : [...prev, w.id]
                                );
                                setHighlightedNet(netNm);
                                touchGestureRef.current.mode = 'none';
                                return;
                              }
                              setSelectedWireIds([w.id]);
                              setSelectedCompIds([]);
                              setHighlightedNet(netNm);
                              if (tool === 'select' && (isVert || isHoriz)) {
                                setWireDragState({
                                  wireId: w.id,
                                  segIdx: sIdx,
                                  axis: isVert ? 'v' : 'h',
                                  origCoord: isVert ? pa.x : pa.y,
                                  curCoord: isVert ? pa.x : pa.y,
                                  netName: netNm,
                                  startWorld: pt,
                                  initialComps: JSON.parse(JSON.stringify(comps)),
                                  initialWires: JSON.parse(JSON.stringify(wires)),
                                });
                                touchGestureRef.current = {
                                  ...touchGestureRef.current,
                                  mode: 'wireSeg',
                                  startX: t.clientX,
                                  startY: t.clientY,
                                  moved: false,
                                };
                              }
                            }}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* Solder Junction Dots (3-way / T-junctions — frustum culled & hidden at LOD 2 overview) */}
              {visibleJunctionDots.map((dot, idx) => (
                <circle
                  key={idx}
                  cx={dot.x}
                  cy={dot.y}
                  r={4.2}
                  fill={
                    dot.net === 'VDD'
                      ? '#f87171'
                      : dot.net === 'GND'
                      ? '#60a5fa'
                      : '#38bdf8'
                  }
                  stroke="#020617"
                  strokeWidth={1.2}
                />
              ))}

              {/* Wire Mode Precision Crosshair + Live Pin Alignment Lasers & Target Snap Ring */}
              {tool === 'wire' && (() => {
                const alignedX: Array<{ x: number; y: number; tag: string }> = [];
                const alignedY: Array<{ x: number; y: number; tag: string }> = [];
                let exactPinHit: { x: number; y: number; tag: string } | null = null;

                for (const c of visibleComps) {
                  for (const wp of getWorldPins(c, liveSubcells)) {
                    const tag = wp.label ? `${c.name}.${wp.label}` : c.name;
                    if (wp.x === cursorWorld.x && wp.y === cursorWorld.y) {
                      exactPinHit = { x: wp.x, y: wp.y, tag };
                    } else if (wp.x === cursorWorld.x) {
                      alignedX.push({ x: wp.x, y: wp.y, tag });
                    } else if (wp.y === cursorWorld.y) {
                      alignedY.push({ x: wp.x, y: wp.y, tag });
                    }
                  }
                }
                const onWireOrPin = Boolean(exactPinHit) || isConnectionTarget(cursorWorld);

                return (
                  <g className="pointer-events-none" data-export-ignore="true">
                    {/* Subtle full-sheet hairline crosshair */}
                    <line
                      x1={-4000}
                      y1={cursorWorld.y}
                      x2={4000}
                      y2={cursorWorld.y}
                      stroke="#38bdf8"
                      strokeOpacity={0.22}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                    <line
                      x1={cursorWorld.x}
                      y1={-4000}
                      x2={cursorWorld.x}
                      y2={4000}
                      stroke="#38bdf8"
                      strokeOpacity={0.22}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />

                    {/* Vertical Pin-Alignment Lasers */}
                    {alignedX.map((p, idx) => (
                      <g key={`ax-${idx}`}>
                        <line
                          x1={cursorWorld.x}
                          y1={cursorWorld.y}
                          x2={p.x}
                          y2={p.y}
                          stroke="#e879f9"
                          strokeWidth={1.6}
                          strokeDasharray="4 3"
                        />
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={7}
                          fill="none"
                          stroke="#e879f9"
                          strokeWidth={2}
                        />
                      </g>
                    ))}

                    {/* Horizontal Pin-Alignment Lasers */}
                    {alignedY.map((p, idx) => (
                      <g key={`ay-${idx}`}>
                        <line
                          x1={cursorWorld.x}
                          y1={cursorWorld.y}
                          x2={p.x}
                          y2={p.y}
                          stroke="#22d3ee"
                          strokeWidth={1.6}
                          strokeDasharray="4 3"
                        />
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={7}
                          fill="none"
                          stroke="#22d3ee"
                          strokeWidth={2}
                        />
                      </g>
                    ))}

                    {/* Crisp Cursor Target Marker (Emerald Snap Ring when locked on Pin / Wire!) */}
                    <circle
                      cx={cursorWorld.x}
                      cy={cursorWorld.y}
                      r={onWireOrPin ? 8 : 4.5}
                      fill={onWireOrPin ? 'rgba(52, 211, 153, 0.25)' : 'rgba(56, 189, 248, 0.2)'}
                      stroke={onWireOrPin ? '#34d399' : '#38bdf8'}
                      strokeWidth={onWireOrPin ? 2.2 : 1.4}
                    />
                    {exactPinHit && (
                      <g transform={`translate(${cursorWorld.x + 12}, ${cursorWorld.y - 18})`}>
                        <rect
                          x={0}
                          y={0}
                          width={Math.max(46, exactPinHit.tag.length * 7.2 + 12)}
                          height={18}
                          rx={4}
                          fill="#022c22"
                          stroke="#34d399"
                          strokeWidth={1.2}
                        />
                        <text
                          x={6}
                          y={12.5}
                          fill="#a7f3d0"
                          fontSize="10"
                          fontWeight="bold"
                          className="font-mono"
                        >
                          {exactPinHit.tag} ✓
                        </text>
                      </g>
                    )}
                  </g>
                );
              })()}

              {/* Live Wire Rubber-Band Preview */}
              {tool === 'wire' && wireDraftPts.length > 0 && (() => {
                const last = wireDraftPts[wireDraftPts.length - 1];
                const previewSeg = makeManhattanPoints(last, cursorWorld, wireBend);
                const fullPts = [...wireDraftPts, ...previewSeg.slice(1)];
                const d = fullPts
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                  .join(' ');
                return (
                  <path
                    d={d}
                    fill="none"
                    stroke="#facc15"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    data-export-ignore="true"
                  />
                );
              })()}

              {/* Placed Symbols (Frustum-Culled & 3-Tier LOD accelerated) */}
              {visibleComps.map((c) => renderComponentSymbol(c, false))}

              {/* Live Placement Ghost Symbol */}
              {tool === 'place' &&
                placingKind &&
                renderComponentSymbol(
                  makeNewComp(placingKind, cursorWorld.x, cursorWorld.y, placeRot, placeFlipX),
                  true
                )}

              {/* Marquee Multi-Selection Box (Desktop Drag & Mobile Multi / Long-Press!) */}
              {marqueeBox &&
                (Math.abs(marqueeBox.x2 - marqueeBox.x1) > 4 ||
                  Math.abs(marqueeBox.y2 - marqueeBox.y1) > 4) && (
                  <rect
                    x={Math.min(marqueeBox.x1, marqueeBox.x2)}
                    y={Math.min(marqueeBox.y1, marqueeBox.y2)}
                    width={Math.abs(marqueeBox.x2 - marqueeBox.x1)}
                    height={Math.abs(marqueeBox.y2 - marqueeBox.y1)}
                    fill="rgba(34, 211, 238, 0.14)"
                    stroke="#22d3ee"
                    strokeWidth={1.6 / Math.max(0.4, zoom)}
                    strokeDasharray={`${5 / Math.max(0.4, zoom)} ${3 / Math.max(0.4, zoom)}`}
                    className="pointer-events-none"
                    data-export-ignore="true"
                  />
                )}
            </g>
          </svg>

          {/* Figma/Miro-style Long-Press Marquee Activation Halo */}
          {longPressRing && (
            <div
              className="pointer-events-none absolute z-30 w-12 h-12 -ml-6 -mt-6 rounded-full border-2 border-cyan-300 bg-cyan-400/20 animate-ping"
              style={{ left: longPressRing.x, top: longPressRing.y }}
            />
          )}

          {/* Auto-Tidy Feedback Toast Pill */}
          {tidyNotice && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-fuchsia-950/95 border border-fuchsia-400/60 text-fuchsia-100 rounded-lg px-3.5 py-1.5 text-[11px] font-bold shadow-xl backdrop-blur-sm flex items-center gap-2 z-20">
              <Sparkles className="w-3.5 h-3.5 text-fuchsia-300 shrink-0" />
              <span>{tidyNotice}</span>
            </div>
          )}

          {/* Floating Mode & Shortcut HUD (Desktop) / Compact Touch Dock & Selection Bar (Mobile) */}
          {!isCompactSchematic ? (
            <div className="absolute bottom-3 left-3 bg-slate-900/90 border border-slate-700/80 rounded-lg px-3 py-1.5 text-[10.5px] text-slate-300 backdrop-blur-sm flex items-center gap-3 pointer-events-none">
              <span ref={coordReadoutRef} className="font-mono text-sky-400 font-bold tabular-nums">
                ({cursorWorld.x}, {cursorWorld.y})
              </span>
              {isLargeSheet && (
                <>
                  <span className="text-slate-600">|</span>
                  <span
                    data-testid="schematic-lod-badge"
                    className={`font-mono font-bold tabular-nums px-1.5 py-0.5 rounded border text-[10px] ${
                      schematicLodTier === 2
                        ? 'bg-emerald-950/80 border-emerald-500/45 text-emerald-300'
                        : schematicLodTier === 1
                        ? 'bg-sky-950/80 border-sky-500/45 text-sky-300'
                        : 'bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                  >
                    LOD {schematicLodTier} · {visibleComps.length}/{comps.length}
                  </span>
                </>
              )}
              <span>|</span>
              <span>
                {tool === 'wire'
                  ? lang === 'en'
                    ? 'Wire Mode: Click pin/wire to connect • Space: Flip H-V bend • Right-Click/Esc: Cancel'
                    : 'Kablo Modu: Pine/kabloya tıklayın • Space: Dirsek yönü • Sağ-Tık/Esc: İptal'
                  : tool === 'place'
                  ? lang === 'en'
                    ? 'Place Mode: Left-Click to stamp • R: Rotate 90° • H: Mirror • Esc: Done'
                    : 'Yerleştirme: Sol-Tık ile koyun • R: Döndür • H: Aynala • Esc: Çık'
                  : lang === 'en'
                  ? 'Drag components • Click any blue pin to wire • R: Rotate • H: Mirror • Alt+Drag: Pan • Wheel: Zoom'
                  : 'Elemanları sürükleyin • Kablo için mavi pine tıklayın • R: Döndür • H: Aynala • Alt+Sürükle: Kaydır'}
              </span>
            </div>
          ) : (
            <div className="absolute bottom-2.5 inset-x-2 z-20 flex flex-col items-center gap-1.5 pointer-events-none">
              {/* Contextual Mobile Action Strip: Placing / Wire Drafting / Selected Component / Selected Wire */}
              {tool === 'place' && placingKind && (
                <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-emerald-950/95 border border-emerald-400/60 shadow-xl backdrop-blur-md text-[11px] max-w-full overflow-x-auto">
                  <span className="font-bold text-emerald-200 whitespace-nowrap">
                    {placingKind === 'subcell' && placingSubcellId && liveSubcells[placingSubcellId]
                      ? lang === 'en'
                        ? `Tap to place ${liveSubcells[placingSubcellId].name}`
                        : `${liveSubcells[placingSubcellId].name} için dokun`
                      : lang === 'en'
                      ? `Tap to place ${placingKind.toUpperCase()}`
                      : `${placingKind.toUpperCase()} için dokun`}
                  </span>
                  <button
                    type="button"
                    onClick={handleRotateSelected}
                    className="p-1.5 rounded-full bg-slate-800 text-slate-200 hover:text-white"
                    title="Rotate 90°"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFlipSelected}
                    className="p-1.5 rounded-full bg-slate-800 text-slate-200 hover:text-white"
                    title="Mirror"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTool('select');
                      setPlacingKind(null);
                      setPlacingSubcellId(null);
                    }}
                    className="px-2.5 py-1 rounded-full bg-emerald-500 text-slate-950 font-bold whitespace-nowrap"
                  >
                    {lang === 'en' ? 'Done' : 'Bitti'}
                  </button>
                </div>
              )}

              {tool === 'wire' && wireDraftPts.length > 0 && (
                <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-amber-950/95 border border-amber-400/60 shadow-xl backdrop-blur-md text-[11px]">
                  <span className="font-bold text-amber-200 whitespace-nowrap">
                    {lang === 'en' ? 'Tap next pin' : 'Sonraki pine dokun'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setWireBend((b) => (b === 'hv' ? 'vh' : 'hv'))}
                    className="px-2 py-1 rounded-full bg-slate-800 text-amber-200 font-bold whitespace-nowrap"
                  >
                    {wireBend === 'hv' ? 'H→V' : 'V→H'}
                  </button>
                  {wireDraftPts.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        commitChange(
                          comps,
                          normalizeSchematicWires(
                            comps,
                            [...wires, { id: `w_${Date.now().toString(36)}`, points: wireDraftPts }],
                            { subcells: liveSubcells }
                          )
                        );
                        setWireDraftPts([]);
                      }}
                      className="px-2.5 py-1 rounded-full bg-emerald-500 text-slate-950 font-bold"
                    >
                      {lang === 'en' ? 'Finish' : 'Bitir'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setWireDraftPts([])}
                    className="px-2 py-1 rounded-full bg-rose-600/80 text-white font-bold"
                  >
                    {lang === 'en' ? 'Cancel' : 'İptal'}
                  </button>
                </div>
              )}

              {tool === 'select' && (selectedCompIds.length > 0 || selectedWireIds.length > 0) && (
                <div
                  data-testid="mobile-sch-selection-bar"
                  className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-full bg-slate-900/95 border border-sky-500/50 shadow-2xl backdrop-blur-md text-[11px] max-w-full"
                >
                  <span className="px-1.5 font-mono font-bold text-sky-300 truncate max-w-[92px]">
                    {selectedComp && selectedWireIds.length === 0
                      ? selectedComp.name
                      : selectedCompIds.length > 0 && selectedWireIds.length > 0
                      ? `${selectedCompIds.length}+${selectedWireIds.length}w`
                      : selectedCompIds.length > 1
                      ? `${selectedCompIds.length} sel`
                      : selectedWireIds.length > 1
                      ? `${selectedWireIds.length} ${lang === 'en' ? 'wires' : 'kablo'}`
                      : lang === 'en'
                      ? 'Wire'
                      : 'Kablo'}
                  </span>
                  {selectedCompIds.length > 0 && (
                    <>
                      {selectedComp && selectedComp.kind === 'subcell' && selectedComp.subcellId && (
                        <button
                          type="button"
                          data-testid="mobile-enter-block-btn"
                          onClick={() =>
                            handleDescendIntoSubcell(
                              selectedComp.subcellId!,
                              selectedComp.id,
                              selectedComp.name
                            )
                          }
                          className="px-2 py-1 rounded-full bg-violet-500 hover:bg-violet-400 text-white font-extrabold whitespace-nowrap shadow"
                        >
                          ↳ {lang === 'en' ? 'Enter' : 'İçine Gir'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleRotateSelected}
                        className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
                        title="Rotate 90°"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleFlipSelected}
                        className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
                        title="Mirror"
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDuplicateSelected}
                        className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200"
                        title="Duplicate"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileDrawer('inspector')}
                        className="px-2 py-1 rounded-full bg-sky-600/30 border border-sky-400/50 text-sky-200 font-bold whitespace-nowrap"
                      >
                        {lang === 'en' ? 'Edit' : 'Düzenle'}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    data-testid="mobile-sch-delete-btn"
                    onClick={handleDeleteSelected}
                    className="px-2 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1 shrink-0"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden xs:inline">{lang === 'en' ? 'Del' : 'Sil'}</span>
                  </button>
                </div>
              )}

              {showTouchMultiUi && tool === 'select' && mobileMultiSelect && selectedCompIds.length === 0 && selectedWireIds.length === 0 && (
                <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-950/95 border border-cyan-400/70 shadow-xl backdrop-blur-md text-[11px] text-cyan-100">
                  <BoxSelect className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="font-bold whitespace-nowrap">
                    {lang === 'en' ? 'Drag box or tap items' : 'Kutu çiz veya dokun'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCompIds(comps.map((c) => c.id));
                      setSelectedWireIds(wires.map((w) => w.id));
                    }}
                    className="px-2 py-0.5 rounded-full bg-slate-800 text-cyan-200 font-bold"
                  >
                    {lang === 'en' ? 'All' : 'Tümü'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileMultiSelect(false)}
                    className="px-2 py-0.5 rounded-full bg-cyan-400 text-slate-950 font-bold"
                  >
                    {lang === 'en' ? 'Done' : 'Bitti'}
                  </button>
                </div>
              )}

              {/* Primary Bottom Touch Tool Pill */}
              <div
                data-testid="mobile-sch-bottom-dock"
                className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-full bg-slate-900/95 border border-slate-700/80 shadow-2xl backdrop-blur-md"
              >
                <button
                  type="button"
                  onClick={() => {
                    setTool('select');
                    setPlacingKind(null);
                    setWireDraftPts([]);
                    setMobileMultiSelect(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-full font-bold text-[11px] flex items-center gap-1 transition ${
                    tool === 'select' && !mobileMultiSelect
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Select' : 'Seç'}</span>
                </button>
                {showTouchMultiUi && (
                  <button
                    type="button"
                    data-testid="mobile-sch-multi-btn"
                    onClick={() => {
                      setTool('select');
                      setPlacingKind(null);
                      setWireDraftPts([]);
                      setMobileMultiSelect((v) => !v);
                    }}
                    className={`px-2 py-1.5 rounded-full font-bold text-[11px] flex items-center gap-1 transition ${
                      tool === 'select' && mobileMultiSelect
                        ? 'bg-cyan-400 text-slate-950 shadow shadow-cyan-500/40'
                        : 'text-cyan-300 hover:bg-slate-800'
                    }`}
                    title={
                      lang === 'en'
                        ? 'Multi-Select: drag box or tap multiple symbols'
                        : 'Çoklu Seçim: kutu çiz veya birden fazla elemana dokun'
                    }
                  >
                    <BoxSelect className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Multi' : 'Çoklu'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setTool('wire');
                    setPlacingKind(null);
                    setMobileMultiSelect(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-full font-bold text-[11px] flex items-center gap-1 transition ${
                    tool === 'wire'
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Waypoints className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Wire' : 'Kablo'}</span>
                </button>

                <div className="w-px h-4 bg-slate-700 mx-0.5" />

                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={past.length === 0}
                  className="p-1.5 rounded-full hover:bg-slate-800 disabled:opacity-30 text-sky-400"
                  title="Undo"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={future.length === 0}
                  className="p-1.5 rounded-full hover:bg-slate-800 disabled:opacity-30 text-sky-400"
                  title="Redo"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-slate-700 mx-0.5" />

                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.03, Number((z * 0.8).toFixed(3))))}
                  className="hidden sm:inline-flex p-1.5 rounded-full hover:bg-slate-800 text-slate-300"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={fitView}
                  className="px-2 py-1 rounded-full hover:bg-slate-800 text-slate-200 font-mono text-[10.5px] font-bold"
                  title="Fit View"
                >
                  Fit
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
                  className="hidden sm:inline-flex p-1.5 rounded-full hover:bg-slate-800 text-slate-300"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          </div>
        </main>

        {/* RIGHT INSPECTOR: PROPERTIES, ERC, NETS, LIVE SPICE & PUSH TO LAYOUT */}
        {(!isCompactSchematic || mobileDrawer === 'inspector') && (
        <aside
          data-testid="schematic-right-inspector"
          className={
            isCompactSchematic
              ? 'fixed inset-y-0 right-0 z-40 w-[332px] max-w-[92vw] bg-slate-900 border-l border-slate-700 p-3.5 flex flex-col gap-3 overflow-y-auto shadow-2xl'
              : 'w-88 bg-slate-900 border-l border-slate-800 p-3.5 flex flex-col gap-3 overflow-y-auto shrink-0'
          }
        >
          {isCompactSchematic && (
            <div className="flex items-center justify-between pb-2 border-b border-slate-800 shrink-0">
              <span className="font-bold text-xs text-white flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                {lang === 'en' ? 'Inspector, ERC, SPICE & ECO' : 'Özellikler, ERC, SPICE & ECO'}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawer('none')}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* 1. Selected Component Properties */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              {selectedComp
                ? `${lang === 'en' ? 'Component Inspector' : 'Eleman Özellikleri'} — ${selectedComp.kind.toUpperCase()}`
                : lang === 'en'
                ? 'Schematic Overview'
                : 'Şema Özeti'}
            </div>

            {selectedComp ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-400">Instance / Name</span>
                    <input
                      type="text"
                      value={selectedComp.name}
                      onChange={(e) => {
                        pushPropUndoOnce();
                        setComps((prev) =>
                          prev.map((c) =>
                            c.id === selectedComp.id ? { ...c, name: e.target.value } : c
                          )
                        );
                      }}
                      onBlur={() => {
                        propUndoArmedRef.current = false;
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                    />
                  </label>
                  {(selectedComp.kind === 'pmos' || selectedComp.kind === 'nmos') && (
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">Bulk Node (B)</span>
                      <input
                        type="text"
                        value={selectedComp.bulkNet ?? (selectedComp.kind === 'pmos' ? 'VDD' : 'GND')}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id ? { ...c, bulkNet: e.target.value } : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-amber-300"
                      />
                    </label>
                  )}
                  {(selectedComp.kind === 'res' ||
                    selectedComp.kind === 'cap' ||
                    selectedComp.kind === 'vdc' ||
                    selectedComp.kind === 'vpulse') && (
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">Value</span>
                      <input
                        type="text"
                        value={selectedComp.value ?? ''}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id ? { ...c, value: e.target.value } : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                      />
                    </label>
                  )}
                </div>

                {/* Per-Transistor PDK Model Selector (allows mixing Core + IO / RVT + LVT + HVT in one schematic!) */}
                {(selectedComp.kind === 'nmos' || selectedComp.kind === 'pmos') && (() => {
                  const deckReport = inspectUserPdkDeck(tech);
                  const modelList =
                    selectedComp.kind === 'nmos'
                      ? deckReport.nmosModels
                      : deckReport.pmosModels;
                  const defaultModel =
                    selectedComp.kind === 'nmos'
                      ? tech.models.nmos.modelName || 'NMOS'
                      : tech.models.pmos.modelName || 'PMOS';
                  const curVal = selectedComp.pdkModel || '';
                  if (!deckReport.hasCustomDeck || modelList.length <= 1) {
                    return (
                      <div className="pt-1 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
                        <span>{lang === 'en' ? 'PDK Model:' : 'PDK Modeli:'}</span>
                        <span className="text-emerald-300 font-semibold truncate ml-2">
                          {curVal || defaultModel}
                        </span>
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-1 pt-1 border-t border-slate-800">
                      <label className="space-y-0.5 block">
                        <span className="text-[11px] text-emerald-300 font-semibold">
                          {lang === 'en'
                            ? `PDK ${selectedComp.kind.toUpperCase()} Model Variant`
                            : `PDK ${selectedComp.kind.toUpperCase()} Model Varyantı`}
                        </span>
                        <select
                          data-testid="schematic-mos-pdk-model-select"
                          value={curVal}
                          onChange={(e) =>
                            commitChange(
                              comps.map((c) =>
                                c.id === selectedComp.id
                                  ? { ...c, pdkModel: e.target.value || undefined }
                                  : c
                              ),
                              wires
                            )
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-white"
                        >
                          <option value="">
                            {lang === 'en'
                              ? `Default (${defaultModel})`
                              : `Varsayılan (${defaultModel})`}
                          </option>
                          {modelList.map((dm) => (
                            <option key={dm.name} value={dm.name}>
                              {dm.name}
                              {dm.vth0 !== undefined ? ` (Vth0=${dm.vth0}V)` : ''}
                              {dm.minLUm ? ` [L≥${dm.minLUm}µm]` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  );
                })()}

                {/* Real Open-Source PDK Device Model Selector & Live Physical Geometry Calculation for R / C! */}
                {selectedComp.kind === 'res' && (() => {
                  const catalog = getPdkPassiveCatalog(tech);
                  const targetOhms = parseSpiceEngValue(selectedComp.value || '10k', 10000);
                  const activeModel = pickDefaultResistorModel(targetOhms, tech, selectedComp.pdkModel);
                  const solved = solveResistorGeometry(targetOhms, activeModel, tech);
                  const actTxt =
                    solved.actualOhms >= 1000
                      ? `${(solved.actualOhms / 1000).toFixed(2)} kΩ`
                      : `${Math.round(solved.actualOhms)} Ω`;
                  return (
                    <div className="space-y-1.5 pt-1 border-t border-slate-800">
                      <label className="space-y-0.5 block">
                        <span className="text-[10px] text-amber-300 font-semibold">
                          PDK Resistor Model ({catalog.pdkLabel})
                        </span>
                        <select
                          value={activeModel.pdkModelName}
                          onChange={(e) =>
                            commitChange(
                              comps.map((c) =>
                                c.id === selectedComp.id ? { ...c, pdkModel: e.target.value } : c
                              ),
                              wires
                            )
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10.5px] font-mono text-white"
                        >
                          {catalog.resistors.map((rm) => (
                            <option key={rm.id} value={rm.pdkModelName}>
                              {rm.pdkModelName} — {rm.displayName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800 font-mono text-[10px] space-y-0.5 text-slate-300">
                        <div className="flex justify-between">
                          <span className="text-slate-400">R_sh / R_cnt:</span>
                          <span className="text-amber-300 font-bold">
                            {activeModel.sheetResOhmPerSq} Ω/□ · 2×{activeModel.contactResOhm}Ω
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Geometry:</span>
                          <span className="text-sky-300 font-bold">
                            {solved.strips}×{solved.stripLengthLambda}λ (W={solved.stripWidthLambda}λ · {solved.effectiveSquares}□)
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Solved R_act:</span>
                          <span className="text-emerald-300 font-bold">
                            {actTxt} ({solved.errorPct >= 0 ? '+' : ''}{solved.errorPct}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {selectedComp.kind === 'cap' && (() => {
                  const catalog = getPdkPassiveCatalog(tech);
                  const targetF = parseSpiceEngValue(selectedComp.value || '100f', 100e-15);
                  const targetFf = targetF > 1e-6 ? targetF : targetF * 1e15;
                  const activeModel = pickDefaultCapacitorModel(tech, selectedComp.pdkModel);
                  const solved = solveCapacitorGeometry(targetFf, activeModel, tech);
                  return (
                    <div className="space-y-1.5 pt-1 border-t border-slate-800">
                      <label className="space-y-0.5 block">
                        <span className="text-[10px] text-sky-300 font-semibold">
                          PDK Capacitor Model ({catalog.pdkLabel})
                        </span>
                        <select
                          value={activeModel.pdkModelName}
                          onChange={(e) =>
                            commitChange(
                              comps.map((c) =>
                                c.id === selectedComp.id ? { ...c, pdkModel: e.target.value } : c
                              ),
                              wires
                            )
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10.5px] font-mono text-white"
                        >
                          {catalog.capacitors.map((cm) => (
                            <option key={cm.id} value={cm.pdkModelName}>
                              {cm.pdkModelName} — {cm.displayName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800 font-mono text-[10px] space-y-0.5 text-slate-300">
                        {solved.topology === 'mim' ? (
                          <>
                            <div className="flex justify-between">
                              <span className="text-slate-400">C_area / C_p:</span>
                              <span className="text-sky-300 font-bold">
                                {activeModel.areaCapFfPerUm2} fF/µm² · {activeModel.perimCapFfPerUm} fF/µm
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-400">MIM Plate:</span>
                              <span className="text-amber-300 font-bold">
                                {solved.widthLambda}×{solved.lengthLambda}λ ({solved.areaUm2} µm²)
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="flex justify-between">
                            <span className="text-slate-400">MOM Array:</span>
                            <span className="text-amber-300 font-bold">
                              {solved.fingers}F × {solved.fingerLengthLambda}λ (M1–M{solved.metalLevels})
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-slate-400">Solved C_act:</span>
                          <span className="text-emerald-300 font-bold">
                            {solved.actualFf} fF ({solved.errorPct >= 0 ? '+' : ''}{solved.errorPct}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {(selectedComp.kind === 'pmos' || selectedComp.kind === 'nmos') && (
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">
                        W ({((selectedComp.wLambda ?? 6) * tech.lambdaUm).toFixed(2)}µm)
                      </span>
                      <input
                        type="number"
                        min={2}
                        max={80}
                        value={selectedComp.wLambda ?? 6}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id
                                ? { ...c, wLambda: Math.max(2, Number(e.target.value) || 2) }
                                : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">
                        L ({((selectedComp.lLambda ?? 2) * tech.lambdaUm).toFixed(2)}µm)
                      </span>
                      <input
                        type="number"
                        min={2}
                        max={24}
                        value={selectedComp.lLambda ?? 2}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id
                                ? { ...c, lLambda: Math.max(2, Number(e.target.value) || 2) }
                                : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400">Mult (m)</span>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        value={selectedComp.mult ?? 1}
                        onChange={(e) => {
                          pushPropUndoOnce();
                          setComps((prev) =>
                            prev.map((c) =>
                              c.id === selectedComp.id
                                ? { ...c, mult: Math.max(1, Number(e.target.value) || 1) }
                                : c
                            )
                          );
                        }}
                        onBlur={() => {
                          propUndoArmedRef.current = false;
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                  </div>
                )}

                {selectedComp.kind === 'subcell' && (() => {
                  const master = selectedComp.subcellId ? liveSubcells[selectedComp.subcellId] : undefined;
                  const flatC = selectedComp.subcellId
                    ? countSubcellFlatDevices(selectedComp.subcellId, liveSubcells)
                    : { mos: 0, passives: 0, subcells: 0 };
                  const usage = selectedComp.subcellId
                    ? countSubcellUsage(selectedComp.subcellId, rootSheet.comps, liveSubcells)
                    : 0;
                  const pinNets = analysis.subcellPinNets.get(selectedComp.id) || {};
                  return (
                    <div className="space-y-2 pt-1 border-t border-slate-800">
                      <button
                        type="button"
                        data-testid="inspector-descend-btn"
                        disabled={!master}
                        onClick={() => {
                          if (master) handleDescendIntoSubcell(master.id, selectedComp.id, selectedComp.name);
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 shadow transition"
                      >
                        <Box className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'en'
                            ? `↳ Descend Into ${master?.name || 'Block'} (E)`
                            : `↳ ${master?.name || 'Bloğun'} İçine Gir (E)`}
                        </span>
                      </button>

                      {master && (
                        <>
                          <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800 font-mono text-[10px] space-y-1 text-slate-300">
                            <div className="flex justify-between">
                              <span className="text-slate-400">Master Cell:</span>
                              <span className="text-violet-300 font-bold">{master.name}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-400">Contents:</span>
                              <span className="text-emerald-300 font-bold">
                                {flatC.mos} MOS{flatC.passives > 0 ? ` · ${flatC.passives} R/C` : ''}
                                {flatC.subcells > 0 ? ` · ${flatC.subcells} Sub` : ''}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-400">Instances:</span>
                              <span className="text-amber-300 font-bold">
                                {usage}× {usage > 1 ? (lang === 'en' ? '(shared master)' : '(ortak ana blok)') : ''}
                              </span>
                            </div>
                          </div>

                          <label className="space-y-0.5 block">
                            <span className="text-[10px] text-slate-400">
                              {lang === 'en' ? 'Symbol Style' : 'Sembol Stili'}
                            </span>
                            <select
                              value={master.symbolStyle}
                              onChange={(e) => handleUpdateSelectedSubcellStyle(e.target.value as SymbolStyle)}
                              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10.5px] font-mono text-white"
                            >
                              <option value="ic_block">IC Block Box</option>
                              <option value="inv">Inverter Triangle</option>
                              <option value="buf">Buffer Triangle</option>
                              <option value="nand">NAND Gate</option>
                              <option value="nor">NOR Gate</option>
                              <option value="opamp">Op-Amp / OTA Triangle</option>
                            </select>
                          </label>

                          {master.pins.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                {lang === 'en' ? 'Pin Connections' : 'Pin Bağlantıları'}
                              </div>
                              <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px]">
                                {master.pins.map((p) => {
                                  const net = pinNets[p.name] || 'NC';
                                  return (
                                    <button
                                      key={p.name}
                                      type="button"
                                      onClick={() => setHighlightedNet((cur) => (cur === net ? null : net))}
                                      className="px-1.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-between gap-1 text-left"
                                    >
                                      <span className="text-slate-400 truncate">{p.name}</span>
                                      <span className="text-sky-300 font-bold truncate">{net}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                            <button
                              type="button"
                              data-testid="inspector-fork-btn"
                              onClick={handleForkSelectedSubcell}
                              className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-200 font-semibold text-[10px] flex items-center justify-center gap-1"
                              title={
                                lang === 'en'
                                  ? 'Detach from shared master so edits apply only to this block instance'
                                  : 'Ortak ana bloktan ayır — değişiklikler sadece bu bloğu etkilesin'
                              }
                            >
                              <GitFork className="w-3 h-3 shrink-0" />
                              <span className="truncate">{lang === 'en' ? 'Make Unique' : 'Bağımsız Yap'}</span>
                            </button>
                            <button
                              type="button"
                              data-testid="inspector-flatten-btn"
                              onClick={handleFlattenSelectedSubcell}
                              className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-200 font-semibold text-[10px] flex items-center justify-center gap-1"
                              title={
                                lang === 'en'
                                  ? 'Expand this block directly into its internal transistors & passives here'
                                  : 'Bu bloğu yerinde açarak içindeki transistör ve pasifleri şemaya yerleştir'
                              }
                            >
                              <Ungroup className="w-3 h-3 shrink-0" />
                              <span className="truncate">{lang === 'en' ? 'Flatten Here' : 'Yerinde Aç'}</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    onClick={handleRotateSelected}
                    className="flex-1 py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] font-semibold flex items-center justify-center gap-1"
                  >
                    <RotateCw className="w-3 h-3" /> Rotate (R)
                  </button>
                  <button
                    onClick={handleFlipSelected}
                    className="flex-1 py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] font-semibold flex items-center justify-center gap-1"
                  >
                    <FlipHorizontal2 className="w-3 h-3" /> Mirror (H)
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-1.5 font-mono text-[10.5px]">
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">MOS</div>
                  <div className="text-emerald-300 font-bold text-sm">{analysis.mosCount}</div>
                </div>
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">
                    {analysis.subcellCount > 0 ? 'BLOCKS' : 'R/C'}
                  </div>
                  <div
                    className={`font-bold text-sm ${
                      analysis.subcellCount > 0 ? 'text-violet-300' : 'text-pink-300'
                    }`}
                  >
                    {analysis.subcellCount > 0 ? analysis.subcellCount : analysis.passiveCount}
                  </div>
                </div>
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">NETS</div>
                  <div className="text-sky-300 font-bold text-sm">{analysis.distinctNets.length}</div>
                </div>
                <div className="bg-slate-900 p-2 rounded border border-slate-800">
                  <div className="text-slate-400 text-[9.5px]">WIRES</div>
                  <div className="text-amber-300 font-bold text-sm">{wires.length}</div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Electrical Rule Check (ERC) */}
          <div
            className={`rounded-xl p-2.5 border space-y-1.5 ${
              analysis.ercWarnings.length === 0 && unpoweredIslandNames.length === 0
                ? 'bg-emerald-950/35 border-emerald-500/40'
                : 'bg-amber-950/35 border-amber-500/45'
            }`}
          >
            <div className="font-bold text-[11px] flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {analysis.ercWarnings.length === 0 && unpoweredIslandNames.length === 0 ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300 truncate">
                      {lang === 'en' ? 'ERC CLEAN — All Pins Connected' : 'ERC TEMİZ — Tüm Pinler Bağlı'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-amber-200 truncate">
                      ERC: {analysis.ercWarnings.length + (unpoweredIslandNames.length > 0 ? 1 : 0)}{' '}
                      {lang === 'en' ? 'Warning(s)' : 'Uyarı'}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowErcHelp((v) => !v)}
                data-testid="schematic-erc-help-btn"
                className={`p-0.5 rounded-full transition shrink-0 ${
                  showErcHelp
                    ? 'bg-sky-500 text-white'
                    : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
                }`}
                title={
                  lang === 'en'
                    ? 'What is ERC & why do these warnings appear?'
                    : 'ERC nedir ve bu uyarılar neden çıkar?'
                }
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            </div>
            {showErcHelp &&
              (() => {
                const gTxt = getGuideText(VERIFICATION_GUIDES.schematic_erc, lang);
                return (
                  <div className="p-2 rounded-lg bg-slate-950/95 border border-sky-500/45 text-[10px] space-y-1 text-slate-300 leading-relaxed">
                    <div className="font-bold text-sky-300">{gTxt.title}</div>
                    <div>
                      <b className="text-slate-100">
                        {lang === 'en' ? 'What: ' : 'Nedir: '}
                      </b>
                      {gTxt.what}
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
                );
              })()}
            {unpoweredIslandNames.length > 0 && (
              <div className="text-[10.5px] leading-snug text-amber-200/95">
                •{' '}
                {lang === 'en'
                  ? `Unpowered floating island (${unpoweredIslandNames.slice(0, 4).join(', ')}${unpoweredIslandNames.length > 4 ? ` +${unpoweredIslandNames.length - 4}` : ''}): no DC path to VDD or GND yet.`
                  : `Beslemesiz yüzen ada (${unpoweredIslandNames.slice(0, 4).join(', ')}${unpoweredIslandNames.length > 4 ? ` +${unpoweredIslandNames.length - 4}` : ''}): VDD veya GND’ye DC yolu henüz bağlı değil.`}
              </div>
            )}
            {analysis.ercWarnings.slice(0, 4).map((w, i) => (
              <div
                key={i}
                className={`text-[10.5px] leading-snug ${
                  w.severity === 'error' ? 'text-rose-300 font-bold' : 'text-amber-200/90'
                }`}
              >
                • {w.message}
              </div>
            ))}
          </div>

          {/* 3. Interactive Net Cross-Highlight Pills */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'en' ? 'Nets (Click to Highlight):' : 'Düğümler (Aydınlatmak İçin Tıklayın):'}
            </div>
            <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto pr-0.5">
              {sidebarNetsDisplay.shown.map((nm) => (
                <button
                  key={nm}
                  type="button"
                  onClick={() => setHighlightedNet((cur) => (cur === nm ? null : nm))}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border transition cursor-pointer ${
                    highlightedNet === nm
                      ? 'bg-amber-400 text-slate-950 border-amber-200'
                      : 'bg-slate-950 text-sky-300 border-slate-800 hover:border-sky-500'
                  }`}
                >
                  {nm}
                </button>
              ))}
              {sidebarNetsDisplay.hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllNetPills(true)}
                  className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
                >
                  +{sidebarNetsDisplay.hiddenCount} {lang === 'en' ? 'more' : 'daha'}
                </button>
              )}
              {showAllNetPills && analysis.distinctNets.length > 60 && (
                <button
                  type="button"
                  onClick={() => setShowAllNetPills(false)}
                  className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold border border-slate-700 bg-slate-900 text-slate-400 hover:text-white cursor-pointer"
                >
                  {lang === 'en' ? 'Collapse' : 'Daralt'}
                </button>
              )}
            </div>
          </div>

          {/* 4. Live SPICE Netlist (Hierarchical .subckt/X + Flat Toggle) */}
          <div className="flex-1 flex flex-col min-h-[116px] rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
            <div className="flex items-center justify-between gap-1 px-2.5 py-1.5 bg-slate-900/75 border-b border-slate-800 text-[10px] shrink-0">
              <span className="font-bold uppercase tracking-wider text-emerald-400 truncate">
                {lang === 'en' ? 'Live SPICE Netlist' : 'Canlı SPICE Netlist'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {analysis.hasHierarchy && (
                  <div className="inline-flex rounded-md bg-slate-950 border border-slate-800 p-0.5 text-[9px] font-mono">
                    <button
                      type="button"
                      data-testid="spice-mode-hier"
                      onClick={() => setSpiceViewMode('hier')}
                      className={`px-1.5 py-0.5 rounded font-bold transition cursor-pointer ${
                        spiceViewMode === 'hier'
                          ? 'bg-violet-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      .subckt
                    </button>
                    <button
                      type="button"
                      data-testid="spice-mode-flat"
                      onClick={() => setSpiceViewMode('flat')}
                      className={`px-1.5 py-0.5 rounded font-bold transition cursor-pointer ${
                        spiceViewMode === 'flat'
                          ? 'bg-emerald-700 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Flat
                    </button>
                  </div>
                )}
                <button
                  onClick={() => {
                    const textToCopy =
                      analysis.hasHierarchy && spiceViewMode === 'flat'
                        ? analysis.flatSpiceText
                        : analysis.spiceText;
                    navigator.clipboard?.writeText(textToCopy);
                    setCopiedSpice(true);
                    setTimeout(() => setCopiedSpice(false), 1800);
                  }}
                  className="text-sky-300 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  {copiedSpice ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedSpice ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <pre
              data-testid="live-spice-pre"
              className="flex-1 p-2.5 font-mono text-[10px] text-emerald-200 overflow-auto leading-relaxed select-text"
            >
              {activeSpicePreviewText}
            </pre>
          </div>

          {/* 5. Push-to-Layout Actions (Preserves true `.subckt` -> Layout SREF hierarchy!) */}
          <div className="space-y-2 pt-1 border-t border-slate-800 shrink-0">
            {hasExistingLayout && (
              <button
                disabled={topAnalysis.deviceCount === 0}
                onClick={() => {
                  lastSyncedSpiceRef.current = topAnalysis.spiceText;
                  onAppendSchematicDevices(topAnalysis.spiceText, rootSheet.cellName);
                  onClose();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                title={
                  lang === 'en'
                    ? 'Non-destructive ECO: keeps your existing layout & routing, adds new devices, removes deleted devices, and updates resized passives!'
                    : 'Mevcut layout ve routing’i koruyarak yeni eleman ekler, silinenleri çıkarır ve değişen R/C değerlerini günceller!'
                }
              >
                <Plus className="w-4 h-4" />
                <span>
                  {lang === 'en'
                    ? 'Sync Changes to Layout (ECO — Keep Routing)'
                    : 'Değişiklikleri Layout’a Senkronla (ECO)'}
                </span>
              </button>
            )}
            <button
              disabled={topAnalysis.deviceCount === 0}
              onClick={() => handleRequestFullLayoutPush(true)}
              className={`w-full py-2 px-3 rounded-xl disabled:opacity-40 font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                hasExistingLayout
                  ? 'bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-emerald-500/50 text-emerald-300'
                  : 'bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 text-white shadow-sm'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>
                {hasExistingLayout
                  ? lang === 'en'
                    ? 'Rebuild & Auto-Route Full Layout (Replaces)'
                    : 'Tüm Layout’u Sıfırdan Kur & Otomatik Bağla'
                  : lang === 'en'
                  ? 'Push & Auto-Route to Layout (0 DRC)'
                  : 'Layout’a Aktar & Otomatik Bağla (0 DRC)'}
              </span>
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                disabled={topAnalysis.deviceCount === 0}
                onClick={() => handleRequestFullLayoutPush(false)}
                className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-sky-200 font-semibold text-[10.5px] flex items-center justify-center gap-1"
                title={
                  lang === 'en'
                    ? 'Place devices cleanly without wires so you can route manually using Ratsnest Guides'
                    : 'Elemanları kablosuz yerleştir — Ratsnest kılavuzlarıyla elle bağla'
                }
              >
                <Wrench className="w-3.5 h-3.5 text-sky-400" />
                <span>{lang === 'en' ? 'Place Only (Manual)' : 'Sadece Yerleştir'}</span>
              </button>
              <button
                disabled={topAnalysis.deviceCount === 0}
                onClick={() => {
                  lastSyncedSpiceRef.current = topAnalysis.spiceText;
                  onSetGoldenLvsNetlist(topAnalysis.spiceText);
                  onClose();
                }}
                className="py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-amber-200 font-semibold text-[10.5px] flex items-center justify-center gap-1"
                title={
                  lang === 'en'
                    ? 'Update Golden LVS Reference & show Ratsnest guides without modifying Layout shapes'
                    : 'Layout şekillerine dokunmadan Altın LVS Referansını güncelle ve Ratsnest kılavuzlarını aç'
                }
              >
                <GitCompare className="w-3.5 h-3.5 text-amber-400" />
                <span>{lang === 'en' ? 'Set LVS Golden' : 'LVS Referans Yap'}</span>
              </button>
            </div>
          </div>
        </aside>
        )}
      </div>

      {/* Non-Destructive ECO Layout -> Schematic Sync Confirmation Prompt */}
      {showLayoutSyncPrompt && hasAnyLayoutDevices && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            lang === 'en'
              ? 'Sync Layout Devices to Schematic'
              : 'Layout Elemanlarını Şematiğe Senkronla'
          }
          data-testid="layout-to-schematic-sync-modal"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) handleDismissLayoutSyncPrompt();
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-teal-500/50 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-teal-500/20 border border-teal-400/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-teal-300" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">
                  {layoutHierarchyMismatch.mismatch
                    ? lang === 'en'
                      ? 'Sync Layout Subcircuit Hierarchy to Schematic?'
                      : 'Layout Alt Devre Hiyerarşisi Şematiğe Aktarılsın mı?'
                    : lang === 'en'
                    ? 'Sync Layout Devices to Schematic?'
                    : 'Layout’taki Elemanlar Şematiğe Aktarılsın mı?'}
                </h3>
                <p className="text-xs text-slate-400 leading-snug mt-0.5">
                  {layoutHierarchyMismatch.mismatch
                    ? lang === 'en'
                      ? `Layout has ${layoutHierarchyMismatch.layoutBlockCount} hierarchical subcell block(s) vs Schematic’s ${layoutHierarchyMismatch.schBlockCount} block(s) — rebuild to keep subcircuits aligned.`
                      : `Layout’ta ${layoutHierarchyMismatch.layoutBlockCount} hiyerarşik alt devre bloğu, şematikte ${layoutHierarchyMismatch.schBlockCount} blok var — alt devreleri hizalamak için senkronlayın.`
                    : layoutDiff.totalAddedSymbolCount > 0 || layoutDiff.removedCompIds.length > 0
                    ? lang === 'en'
                      ? `Layout has ${layoutDiff.layoutFoldedCount} MOSFET(s) & ${layoutDiff.layoutPassiveCount} R/C (${[
                          layoutDiff.totalAddedSymbolCount > 0
                            ? `+${layoutDiff.totalAddedSymbolCount} new`
                            : '',
                          layoutDiff.removedCompIds.length > 0
                            ? `-${layoutDiff.removedCompIds.length} removed`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(', ')}).`
                      : `Layout’ta ${layoutDiff.layoutFoldedCount} MOSFET ve ${layoutDiff.layoutPassiveCount} R/C var (${[
                          layoutDiff.totalAddedSymbolCount > 0
                            ? `+${layoutDiff.totalAddedSymbolCount} yeni`
                            : '',
                          layoutDiff.removedCompIds.length > 0
                            ? `-${layoutDiff.removedCompIds.length} silindi`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(', ')}).`
                    : lang === 'en'
                    ? `Layout has ${layoutDiff.layoutFoldedCount} MOSFET(s) & ${layoutDiff.layoutPassiveCount} R/C — connections or labels were updated.`
                    : `Layout’ta ${layoutDiff.layoutFoldedCount} MOSFET ve ${layoutDiff.layoutPassiveCount} R/C var — bağlantılar veya etiketler güncellenmiş.`}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2">
              {hasHierarchicalLayoutSrefs && layoutHierarchyMismatch.mismatch && (
                <button
                  onClick={handleRebuildHierarchicalFromLayout}
                  data-testid="layout-sync-hierarchical-btn"
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
                >
                  <Box className="w-4 h-4 shrink-0 text-emerald-50" />
                  <span>
                    {lang === 'en'
                      ? 'Build Hierarchical Block Schematic (Keep Subcircuits ✓)'
                      : 'Hiyerarşik Blok Şeması Oluştur (Alt Devreleri Koru ✓)'}
                  </span>
                </button>
              )}

              {(layoutDiff.totalAddedSymbolCount > 0 ||
                layoutDiff.multUpdates.length > 0 ||
                layoutDiff.passiveUpdates.length > 0 ||
                layoutDiff.removedCompIds.length > 0) &&
                comps.length > 0 && (
                  <button
                    onClick={handleAppendFromLayout}
                    data-testid="layout-sync-append-btn"
                    className={`w-full py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow transition ${
                      hasHierarchicalLayoutSrefs && layoutHierarchyMismatch.mismatch
                        ? 'bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-100'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>
                      {(() => {
                        const parts: string[] = [];
                        if (layoutDiff.multUpdates.length > 0) {
                          parts.push(
                            lang === 'en'
                              ? `Update ${layoutDiff.multUpdates.length} Mult`
                              : `${layoutDiff.multUpdates.length} Çarpan`
                          );
                        }
                        if (layoutDiff.passiveUpdates.length > 0) {
                          parts.push(
                            lang === 'en'
                              ? `Update ${layoutDiff.passiveUpdates.length} R/C`
                              : `${layoutDiff.passiveUpdates.length} R/C`
                          );
                        }
                        if (layoutDiff.totalAddedSymbolCount > 0) {
                          parts.push(`+${layoutDiff.totalAddedSymbolCount}`);
                        }
                        if (layoutDiff.removedCompIds.length > 0) {
                          parts.push(`-${layoutDiff.removedCompIds.length}`);
                        }
                        return lang === 'en'
                          ? `Yes — Sync ECO (${parts.join(' · ')}, Keep Schematic ✓)`
                          : `Evet — ECO Senkronla (${parts.join(' · ')}, Şema Korunur ✓)`;
                      })()}
                    </span>
                  </button>
                )}

              {hasHierarchicalLayoutSrefs && !layoutHierarchyMismatch.mismatch && (
                <button
                  onClick={handleRebuildHierarchicalFromLayout}
                  data-testid="layout-sync-hierarchical-btn"
                  className="w-full py-2.5 px-3 rounded-xl bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-100 font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Box className="w-4 h-4 shrink-0 text-violet-300" />
                  <span>
                    {lang === 'en'
                      ? 'Build Hierarchical Block Schematic (Keep Subcircuits ✓)'
                      : 'Hiyerarşik Blok Şeması Oluştur (Alt Devreleri Koru ✓)'}
                  </span>
                </button>
              )}

              <button
                onClick={handleRebuildFromLayout}
                data-testid="layout-sync-rebuild-btn"
                className={`w-full py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-2 transition ${
                  !(hasHierarchicalLayoutSrefs && layoutHierarchyMismatch.mismatch) &&
                  (comps.length === 0 ||
                    (layoutDiff.totalAddedSymbolCount === 0 &&
                      layoutDiff.multUpdates.length === 0 &&
                      layoutDiff.passiveUpdates.length === 0 &&
                      layoutDiff.removedCompIds.length === 0))
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow'
                    : 'bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-200 font-semibold'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {comps.length === 0
                    ? lang === 'en'
                      ? `Yes — Build Schematic from Layout (${layoutDiff.layoutFoldedCount + layoutDiff.layoutPassiveCount} devices ✓)`
                      : `Evet — Layout’tan Şematiği Oluştur (${layoutDiff.layoutFoldedCount + layoutDiff.layoutPassiveCount} eleman ✓)`
                    : lang === 'en'
                    ? 'Rebuild Entire Schematic from Layout (Replaces Sheet)'
                    : 'Tüm Şematiği Layout’tan Sıfırdan Kur (Mevcut Sayfa Değişir)'}
                </span>
              </button>

              {(layoutDiff.totalAddedSymbolCount > 0 || layoutDiff.removedCompNames.length > 0) && (
                <div className="px-2.5 py-2 rounded-lg bg-slate-950/90 border border-slate-800 text-[10.5px] text-slate-400 space-y-1.5">
                  {layoutDiff.totalAddedSymbolCount > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-teal-300">
                        {lang === 'en'
                          ? 'New devices detected on Layout:'
                          : 'Layout’ta tespit edilen yeni elemanlar:'}
                      </div>
                      <div className="font-mono text-slate-300 flex flex-wrap gap-1.5">
                        {layoutDiff.addedDevices.slice(0, 6).map((d) => (
                          <span
                            key={d.id}
                            className={`px-1.5 py-0.5 rounded border ${
                              d.type === 'pmos'
                                ? 'bg-orange-950/50 border-orange-500/35 text-orange-200'
                                : 'bg-emerald-950/50 border-emerald-500/35 text-emerald-200'
                            }`}
                          >
                            +{d.type.toUpperCase()} {d.wLambda}λ/{d.lLambda}λ
                            {d.mult > 1 ? ` ×${d.mult}` : ''}
                          </span>
                        ))}
                        {layoutDiff.addedPassives.slice(0, 6).map((p) => (
                          <span
                            key={p.id}
                            className={`px-1.5 py-0.5 rounded border ${
                              p.kind === 'res'
                                ? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
                                : 'bg-cyan-950/50 border-cyan-500/40 text-cyan-200'
                            }`}
                          >
                            +{p.kind === 'res' ? 'RES' : p.topology.toUpperCase()} {p.valueText}
                          </span>
                        ))}
                        {layoutDiff.totalAddedSymbolCount > 12 && (
                          <span className="px-1.5 py-0.5 text-slate-400">
                            +{layoutDiff.totalAddedSymbolCount - 12}…
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                  {layoutDiff.removedCompNames.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-rose-300">
                        {lang === 'en'
                          ? 'Removed from Layout:'
                          : 'Layout’tan silinen elemanlar:'}
                      </div>
                      <div className="font-mono text-rose-200 flex flex-wrap gap-1.5">
                        {layoutDiff.removedCompNames.slice(0, 8).map((nm, idx) => (
                          <span
                            key={`${nm}_${idx}`}
                            className="px-1.5 py-0.5 rounded border bg-rose-950/50 border-rose-500/40"
                          >
                            −{nm}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {layoutDiff.ignoredDummyFingerCount > 0 && (
                    <div className="text-[10px] text-slate-500 pt-0.5">
                      {lang === 'en'
                        ? `• ${layoutDiff.ignoredDummyFingerCount} off-state lithography dummy finger(s) auto-filtered.`
                        : `• ${layoutDiff.ignoredDummyFingerCount} kapalı (off-state) litografi dummy parmağı otomatik filtrelendi.`}
                    </div>
                  )}
                </div>
              )}

              <button
                onClick={handleDismissLayoutSyncPrompt}
                data-testid="layout-sync-keep-btn"
                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold transition"
              >
                {lang === 'en' ? 'No, Keep Current Schematic' : 'Hayır, Mevcut Şemayı Koru'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-Destructive ECO Sync Confirmation Prompt on Switch to Layout View */}
      {showSyncPrompt && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowSyncPrompt(false);
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4 text-emerald-300" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {lang === 'en'
                    ? 'Sync Schematic Changes to Layout?'
                    : 'Şema Değişiklikleri Layout’a Aktarılsın mı?'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {lang === 'en'
                    ? `${topAnalysis.mosCount} MOSFET(s) and ${topAnalysis.passiveCount} R/C passive(s) in "${rootSheet.cellName}".`
                    : `"${rootSheet.cellName}" şemasında ${topAnalysis.mosCount} MOSFET ve ${topAnalysis.passiveCount} R/C eleman var.`}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2">
              <button
                onClick={() => {
                  lastSyncedSpiceRef.current = topAnalysis.spiceText;
                  setShowSyncPrompt(false);
                  onAppendSchematicDevices(topAnalysis.spiceText, rootSheet.cellName);
                  onClose();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 shadow transition"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {hasExistingLayout
                    ? lang === 'en'
                      ? 'Yes — Sync Changes to Layout (ECO, Keep Routing ✓)'
                      : 'Evet — Değişiklikleri Senkronla (ECO, Routing Korunur ✓)'
                    : lang === 'en'
                    ? 'Yes — Place Devices on Layout (0 DRC)'
                    : 'Evet — Elemanları Layout’a Koy (0 DRC)'}
                </span>
              </button>

              <button
                onClick={() => handleRequestFullLayoutPush(true)}
                className="w-full py-2 px-3 rounded-xl bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/45 text-sky-200 font-semibold flex items-center justify-center gap-2 transition"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>
                  {hasExistingLayout
                    ? lang === 'en'
                      ? 'Rebuild & Auto-Route Whole Layout (Replaces Current)'
                      : 'Tüm Layout’u Sıfırdan Kur & Otomatik Bağla (Mevcut Silinir)'
                    : lang === 'en'
                    ? 'Place & Auto-Route Everything (0 DRC)'
                    : 'Yerleştir & Otomatik Bağla (0 DRC)'}
                </span>
              </button>

              {hasExistingLayout && (
                <button
                  onClick={() => {
                    lastSyncedSpiceRef.current = topAnalysis.spiceText;
                    setShowSyncPrompt(false);
                    onSetGoldenLvsNetlist(topAnalysis.spiceText);
                    onClose();
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/45 text-amber-200 font-semibold flex items-center justify-center gap-2 transition"
                >
                  <GitCompare className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'en'
                      ? 'Update LVS Reference Only (Show Ratsnest Guides)'
                      : 'Sadece LVS Referansını Güncelle (Ratsnest Kılavuzları Açık)'}
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => {
                    setShowSyncPrompt(false);
                    onClose();
                  }}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold transition"
                >
                  {lang === 'en' ? 'No, Keep Current Layout' : 'Hayır, Değiştirme'}
                </button>
                <button
                  onClick={() => setShowSyncPrompt(false)}
                  className="py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 font-semibold transition"
                >
                  {lang === 'en' ? 'Cancel (Stay Here)' : 'İptal (Şemada Kal)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Subcell / Extract Selection into Hierarchical Block Modal */}
      {createSubcellModal && (() => {
        const activePinCount = createSubcellModal.pins.filter((p) => p.included).length;
        const cyclePinSide = (side: SubcellPinDef['side']): SubcellPinDef['side'] => {
          const order: SubcellPinDef['side'][] = ['left', 'right', 'top', 'bottom'];
          return order[(order.indexOf(side) + 1) % order.length];
        };
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              createSubcellModal.mode === 'sheet'
                ? 'Save Sheet as Hierarchical Subcell'
                : 'Extract Selection into Hierarchical Subcell'
            }
            data-testid="create-subcell-modal"
            className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setCreateSubcellModal(null);
            }}
          >
            <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
              <div className="vlsi-chrome-header px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-violet-600/20 border border-violet-500/40 flex items-center justify-center shrink-0">
                    <PackagePlus className="w-4 h-4 text-violet-300" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white truncate">
                      {createSubcellModal.mode === 'sheet'
                        ? lang === 'en'
                          ? 'Save Sheet as Hierarchical Subcell'
                          : 'Şemayı Hiyerarşik Alt Hücre Yap'
                        : lang === 'en'
                        ? `Extract ${selectedCompIds.length} Selected Item(s) → Block`
                        : `${selectedCompIds.length} Seçili Elemanı Bloğa Dönüştür`}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      {lang === 'en'
                        ? 'Auto-generates a 20px-grid block symbol, .subckt & Layout SREF.'
                        : '20px ızgaraya hizalı blok sembolü, .subckt ve Layout SREF üretilir.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setCreateSubcellModal(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-300">
                    {lang === 'en' ? 'Subcell / Block Name (.subckt)' : 'Alt Hücre / Blok Adı (.subckt)'}
                  </span>
                  <input
                    type="text"
                    autoFocus
                    data-testid="create-subcell-name-input"
                    value={createSubcellModal.name}
                    onChange={(e) =>
                      setCreateSubcellModal((prev) =>
                        prev ? { ...prev, name: e.target.value.toUpperCase(), error: undefined } : null
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleConfirmCreateSubcell();
                    }}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-violet-400 rounded-lg px-3 py-2 font-mono text-xs font-bold text-violet-200 focus:outline-none"
                  />
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-300">
                    {lang === 'en' ? 'Block Symbol Style' : 'Blok Sembol Stili'}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'ic_block', label: 'IC Block' },
                        { id: 'inv', label: 'Inverter' },
                        { id: 'buf', label: 'Buffer' },
                        { id: 'nand', label: 'NAND' },
                        { id: 'nor', label: 'NOR' },
                        { id: 'opamp', label: 'Op-Amp' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setCreateSubcellModal((prev) =>
                            prev ? { ...prev, symbolStyle: st.id } : null
                          )
                        }
                        className={`py-1.5 px-2 rounded-lg border font-bold text-[11px] transition cursor-pointer ${
                          createSubcellModal.symbolStyle === st.id
                            ? 'bg-violet-600 border-violet-400 text-white'
                            : 'bg-slate-800/85 border-slate-700/85 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Interactive External Pin Verification & Side Selector (BOTH Sheet & Selection modes!) */}
                <div className="space-y-1.5" data-testid="create-subcell-pins-preview">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-300">
                      {lang === 'en'
                        ? `External Pins (${activePinCount}/${createSubcellModal.pins.length})`
                        : `Dış Pinler (${activePinCount}/${createSubcellModal.pins.length})`}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {lang === 'en' ? 'Click L/R/T/B to change side' : 'Kenar için L/R/T/B tıklayın'}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 flex flex-wrap gap-1.5 min-h-[38px] max-h-32 overflow-y-auto">
                    {createSubcellModal.pins.length > 0 ? (
                      createSubcellModal.pins.map((p, pIdx) => (
                        <div
                          key={p.name}
                          className={`inline-flex items-center gap-1 pl-1.5 pr-1 py-0.5 rounded font-mono text-[11px] font-bold border transition ${
                            !p.included
                              ? 'bg-slate-900/60 border-slate-800 text-slate-500 opacity-60'
                              : p.side === 'top'
                              ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                              : p.side === 'bottom'
                              ? 'bg-blue-950/60 border-blue-500/40 text-blue-200'
                              : p.side === 'right'
                              ? 'bg-purple-950/60 border-purple-500/40 text-purple-200'
                              : 'bg-sky-950/60 border-sky-500/40 text-sky-200'
                          }`}
                        >
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={p.included}
                              onChange={() =>
                                setCreateSubcellModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        pins: prev.pins.map((item, idx) =>
                                          idx === pIdx ? { ...item, included: !item.included } : item
                                        ),
                                      }
                                    : null
                                )
                              }
                              className="w-3 h-3 rounded border-slate-600 bg-slate-900 accent-violet-500"
                            />
                            <span>{p.name}</span>
                          </label>
                          <button
                            type="button"
                            title={lang === 'en' ? 'Cycle pin edge (Left / Right / Top / Bottom)' : 'Pin kenarını değiştir (Sol / Sağ / Üst / Alt)'}
                            onClick={() =>
                              setCreateSubcellModal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      pins: prev.pins.map((item, idx) =>
                                        idx === pIdx
                                          ? { ...item, side: cyclePinSide(item.side) }
                                          : item
                                      ),
                                    }
                                  : null
                              )
                            }
                            className="px-1 py-0 rounded bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-[11px] text-slate-200 cursor-pointer"
                          >
                            {p.side[0].toUpperCase()}
                          </button>
                        </div>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        {lang === 'en'
                          ? 'Add Input/Output Ports, Net Labels, or VDD/GND rails to expose pins.'
                          : 'Pin çıkarmak için Giriş/Çıkış Portu, Net Etiketi veya VDD/GND barası ekleyin.'}
                      </span>
                    )}
                  </div>
                </div>

                {createSubcellModal.mode === 'sheet' && hierarchyStack.length === 0 && (
                  <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-950/80 border border-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="create-subcell-wrap-checkbox"
                      checked={createSubcellModal.wrapSheet}
                      onChange={(e) =>
                        setCreateSubcellModal((prev) =>
                          prev ? { ...prev, wrapSheet: e.target.checked } : null
                        )
                      }
                      className="rounded border-slate-600 bg-slate-900 text-violet-500"
                    />
                    <span className="text-[11px] text-slate-200">
                      {lang === 'en'
                        ? 'Replace current sheet with a single U1 block instance'
                        : 'Mevcut sayfayı tek bir U1 blok örneği ile değiştir'}
                    </span>
                  </label>
                )}

                {createSubcellModal.error && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 border border-rose-500/45 text-rose-200 text-[11px] font-semibold">
                    {createSubcellModal.error}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreateSubcellModal(null)}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition cursor-pointer"
                  >
                    {lang === 'en' ? 'Cancel' : 'İptal'}
                  </button>
                  <button
                    type="button"
                    data-testid="create-subcell-confirm-btn"
                    onClick={handleConfirmCreateSubcell}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold shadow-sm transition cursor-pointer"
                  >
                    {lang === 'en' ? 'Create Subcell Block' : 'Alt Hücre Oluştur'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Destructive Overwrite Confirmation Guard (Templates, Blank Sheet, Full Layout Replace) */}
      {pendingSheetConfirm && (
        <div
          data-testid="schematic-overwrite-confirm-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPendingSheetConfirm(null);
          }}
        >
          <div className="w-full max-w-md bg-slate-900 border border-amber-500/60 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-amber-300" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">
                  {lang === 'en' ? pendingSheetConfirm.titleEn : pendingSheetConfirm.titleTr}
                </h3>
                {pendingSheetConfirm.subtitle && (
                  <p className="text-[11px] text-amber-300 font-semibold truncate">
                    {pendingSheetConfirm.subtitle}
                  </p>
                )}
              </div>
            </div>
            <div className="p-4 space-y-2.5">
              <p className="text-slate-300 leading-relaxed">
                {lang === 'en' ? pendingSheetConfirm.bodyEn : pendingSheetConfirm.bodyTr}
              </p>
              {pendingSheetConfirm.onAlt && (
                <button
                  data-testid="schematic-overwrite-alt-eco-btn"
                  onClick={() => {
                    const alt = pendingSheetConfirm.onAlt!;
                    setPendingSheetConfirm(null);
                    alt();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 shadow transition"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'en' ? pendingSheetConfirm.altLabelEn : pendingSheetConfirm.altLabelTr}
                  </span>
                </button>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  data-testid="schematic-overwrite-cancel-btn"
                  onClick={() => setPendingSheetConfirm(null)}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition"
                >
                  {lang === 'en' ? 'Cancel' : 'İptal'}
                </button>
                <button
                  data-testid="schematic-overwrite-confirm-btn"
                  onClick={() => {
                    const fn = pendingSheetConfirm.onConfirm;
                    setPendingSheetConfirm(null);
                    fn();
                  }}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow transition"
                >
                  {lang === 'en' ? pendingSheetConfirm.confirmEn : pendingSheetConfirm.confirmTr}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
