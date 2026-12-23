import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileCode2,
  Layers,
  Loader2,
  Search,
  Sliders,
  Upload,
  X,
} from 'lucide-react';
import { Language, LayerId, TechFile } from '../types/vlsi';
import { getActiveLayersForTech, getLayerDefSafe, getLayerDisplayName } from '../data/defaultTech';
import {
  GdsImportResult,
  GdsInspectResult,
  GdsProgressEvent,
  getVisualGdsLayerColor,
} from '../engine/gdsExporter';
import {
  gdsClient,
  GdsLoadInspectResult,
  isGdsAbortedError,
} from '../engine/gdsClient';

interface GdsImportModalProps {
  lang: Language;
  sessionId: string;
  file?: File;
  buffer?: ArrayBuffer;
  fileName: string;
  tech: TechFile;
  onConfirmImport: (result: GdsImportResult) => void;
  onClose: () => void;
}

function formatBytesHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 1 : 2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

function describeProgressPhase(phase: GdsProgressEvent['phase'], lang: Language): string {
  switch (phase) {
    case 'read':
      return lang === 'en' ? 'Reading GDSII binary stream…' : 'GDSII ikili akışı okunuyor…';
    case 'decompress':
      return lang === 'en' ? 'Decompressing archive (.gds.gz / .gds.zip)…' : 'Arşiv açılıyor (.gds.gz / .gds.zip)…';
    case 'parse':
      return lang === 'en' ? 'Parsing GDSII structures & geometry…' : 'GDSII hücreleri ve geometrisi ayrıştırılıyor…';
    case 'inspect':
      return lang === 'en' ? 'Analyzing hierarchy & layer histogram…' : 'Hiyerarşi ve katman haritası analiz ediliyor…';
    case 'import':
      return lang === 'en' ? 'Building layout geometry & cell instances…' : 'Çizim geometrisi ve hücre örnekleri oluşturuluyor…';
    case 'export':
      return lang === 'en' ? 'Encoding GDSII binary stream…' : 'GDSII ikili akışı kodlanıyor…';
    case 'compress':
      return lang === 'en' ? 'Compressing .gds.gz stream…' : '.gds.gz akışı sıkıştırılıyor…';
  }
}

const BUDGET_PRESETS = [2500, 5000, 12000, 25000, 50000];

export const GdsImportModal: React.FC<GdsImportModalProps> = ({
  lang,
  sessionId,
  file,
  buffer,
  fileName,
  tech,
  onConfirmImport,
  onClose,
}) => {
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'importing' | 'error'>('loading');
  const [progress, setProgress] = useState<GdsProgressEvent>({
    phase: 'read',
    pct: 2,
    bytesDone: 0,
    bytesTotal: file?.size ?? buffer?.byteLength ?? 0,
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadMeta, setLoadMeta] = useState<Omit<GdsLoadInspectResult, 'inspect'> | null>(null);
  const [inspection, setInspection] = useState<GdsInspectResult | null>(null);
  const [selectedCell, setSelectedCell] = useState<string>('');
  const [cellSearch, setCellSearch] = useState<string>('');
  const [isReinspecting, setIsReinspecting] = useState<boolean>(false);

  const [normalizeOrigin, setNormalizeOrigin] = useState<boolean>(true);
  const [preserveHierarchy, setPreserveHierarchy] = useState<boolean>(true);
  const [includeUnmappedAsVisual, setIncludeUnmappedAsVisual] = useState<boolean>(false);
  const [maxBoxes, setMaxBoxes] = useState<number>(5000);
  const [customLambdaUm, setCustomLambdaUm] = useState<number>(tech.lambdaUm);
  const [layerOverrides, setLayerOverrides] = useState<Record<string, LayerId | 'skip'>>({});

  const mountedRef = useRef(true);
  const initialCellRef = useRef<string>('');

  const handleCancelAndClose = () => {
    if (loadState === 'loading' || loadState === 'importing') {
      gdsClient.cancel('User cancelled GDSII import');
    } else {
      gdsClient.release(sessionId);
    }
    onClose();
  };

  // Stream, decompress, parse ONCE in background Web Worker on mount
  useEffect(() => {
    mountedRef.current = true;
    setLoadState('loading');
    setErrorMessage(null);
    setInspection(null);
    setLoadMeta(null);
    setLayerOverrides({});
    setCellSearch('');
    setProgress({
      phase: 'read',
      pct: 2,
      bytesDone: 0,
      bytesTotal: file?.size ?? buffer?.byteLength ?? 0,
    });

    let active = true;
    gdsClient
      .loadAndInspect(
        { sessionId, file, buffer, fileName, tech },
        (ev) => {
          if (!active || !mountedRef.current) return;
          setProgress(ev);
        }
      )
      .then((res) => {
        if (!active || !mountedRef.current) return;
        setLoadMeta({
          fileByteLength: res.fileByteLength,
          uncompressedByteLength: res.uncompressedByteLength,
          wasGzip: res.wasGzip,
          parseMs: res.parseMs,
        });
        setInspection(res.inspect);
        initialCellRef.current = res.inspect.defaultTopCell;
        setSelectedCell(res.inspect.defaultTopCell);
        // Pick a smart default budget based on chip complexity
        if (res.inspect.totalFlattenedShapes > 100_000) {
          setMaxBoxes(25000);
        } else if (res.inspect.totalFlattenedShapes > 20_000) {
          setMaxBoxes(12000);
        } else {
          setMaxBoxes(5000);
        }
        // Auto-enable visual layer color-coding when opening a GDS whose layer numbers
        // don't match the active PDK (< 60% matched), so bond pads & all metal layers appear immediately!
        const totalLayers = res.inspect.layerStats.length;
        const unmappedLayers = res.inspect.layerStats.filter((l) => l.autoMappedTo === 'skip').length;
        setIncludeUnmappedAsVisual(totalLayers >= 4 && unmappedLayers / totalLayers > 0.4);
        setLoadState('ready');
      })
      .catch((err) => {
        if (!active || !mountedRef.current) return;
        if (isGdsAbortedError(err)) return;
        setErrorMessage(err instanceof Error ? err.message : String(err));
        setLoadState('error');
      });

    return () => {
      active = false;
      mountedRef.current = false;
      gdsClient.release(sessionId);
    };
  }, [sessionId, file, buffer, fileName, tech]);

  // Instant (<5ms) worker-cached reinspect when user switches target cell
  const handleSelectCell = (nextCell: string) => {
    setSelectedCell(nextCell);
    setLayerOverrides({});
    if (!inspection) return;
    setIsReinspecting(true);
    gdsClient
      .reinspect({ sessionId, tech, selectedCellName: nextCell })
      .then((nextInsp) => {
        if (!mountedRef.current) return;
        setInspection(nextInsp);
      })
      .catch((err) => {
        if (!mountedRef.current || isGdsAbortedError(err)) return;
        setErrorMessage(err instanceof Error ? err.message : String(err));
        setLoadState('error');
      })
      .finally(() => {
        if (mountedRef.current) setIsReinspecting(false);
      });
  };

  // Sort cells: top candidates first, then by total flattened polygon count descending
  const sortedFilteredCells = useMemo(() => {
    if (!inspection) return [];
    const q = cellSearch.trim().toLowerCase();
    const list = inspection.cells.filter((c) => !q || c.name.toLowerCase().includes(q));
    list.sort((a, b) => {
      if (a.name === selectedCell && b.name !== selectedCell) return -1;
      if (b.name === selectedCell && a.name !== selectedCell) return 1;
      if (a.isTopCandidate !== b.isTopCandidate) return a.isTopCandidate ? -1 : 1;
      return (b.totalFlattenedShapes ?? b.ownShapes) - (a.totalFlattenedShapes ?? a.ownShapes);
    });
    return list;
  }, [inspection, cellSearch, selectedCell]);

  const dbUnitNm = inspection ? Number((inspection.dbUnitMeters * 1e9).toFixed(4)) : 1;

  const mappedSummary = useMemo(() => {
    if (!inspection) {
      return {
        willImport: 0,
        rawMapped: 0,
        willSkip: 0,
        capped: false,
        unmappedLayerCount: 0,
        matchedLayerCount: 0,
      };
    }
    let willImport = 0;
    let willSkip = 0;
    let unmappedLayerCount = 0;
    let matchedLayerCount = 0;
    for (const ls of inspection.layerStats) {
      if (ls.autoMappedTo === 'skip') unmappedLayerCount++;
      else matchedLayerCount++;

      const ov = layerOverrides[ls.key] as LayerId | 'skip' | undefined;
      const effective: LayerId | 'implant' | 'skip' | 'visual' =
        ov ?? (ls.autoMappedTo === 'skip' && includeUnmappedAsVisual ? 'visual' : ls.autoMappedTo);
      if (effective === 'skip' || effective === 'implant') {
        willSkip += ls.count;
      } else {
        willImport += ls.count;
      }
    }
    return {
      willImport: Math.min(willImport, maxBoxes),
      rawMapped: willImport,
      willSkip,
      capped: willImport > maxBoxes,
      unmappedLayerCount,
      matchedLayerCount,
    };
  }, [inspection, layerOverrides, maxBoxes, includeUnmappedAsVisual]);

  const handleImportNow = async () => {
    if (!inspection || loadState !== 'ready') return;
    setLoadState('importing');
    setProgress({ phase: 'import', pct: 4, shapeCount: 0 });
    try {
      const res = await gdsClient.importCached(
        {
          sessionId,
          tech,
          options: {
            targetCellName: selectedCell,
            customLayerOverrides: layerOverrides,
            maxBoxes,
            normalizeOrigin,
            preserveHierarchy,
            includeUnmappedAsVisual,
            customLambdaUm: Math.max(0.005, customLambdaUm || tech.lambdaUm),
          },
        },
        (ev) => {
          if (mountedRef.current) setProgress(ev);
        }
      );
      if (!mountedRef.current) return;
      gdsClient.release(sessionId);
      onConfirmImport(res);
    } catch (err) {
      if (!mountedRef.current || isGdsAbortedError(err)) return;
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setLoadState('error');
    }
  };

  const hasHierarchy = Boolean(
    inspection && inspection.cells.some((c) => c.srefCount > 0 || c.arefCount > 0)
  );
  const fileSizeLabel = loadMeta
    ? loadMeta.wasGzip
      ? `${formatBytesHuman(loadMeta.fileByteLength)} → ${formatBytesHuman(loadMeta.uncompressedByteLength)}`
      : formatBytesHuman(loadMeta.fileByteLength)
    : file
    ? formatBytesHuman(file.size)
    : buffer
    ? formatBytesHuman(buffer.byteLength)
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="GDSII Stream Import"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[92dvh] sm:max-h-[88dvh] flex flex-col shadow-2xl overflow-hidden text-xs text-slate-200 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <Upload className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="truncate">
                  {lang === 'en'
                    ? 'GDSII Stream Import & Layer Mapper'
                    : 'GDSII Akış İçe Aktarma & Katman Eşleyici'}
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-emerald-300 border border-slate-700 max-w-[200px] sm:max-w-[260px] truncate">
                  {fileName}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 font-mono tabular-nums truncate mt-0.5">
                {inspection
                  ? lang === 'en'
                    ? `${fileSizeLabel} · ${inspection.detectedPdkName} · ${dbUnitNm} nm DB · ${inspection.cells.length.toLocaleString()} cell(s)${
                        loadMeta ? ` · ${(loadMeta.parseMs / 1000).toFixed(2)}s` : ''
                      }`
                    : `${fileSizeLabel} · ${inspection.detectedPdkName} · ${dbUnitNm} nm DB · ${inspection.cells.length.toLocaleString()} hücre${
                        loadMeta ? ` · ${(loadMeta.parseMs / 1000).toFixed(2)} sn` : ''
                      }`
                  : fileSizeLabel
                  ? lang === 'en'
                    ? `${fileSizeLabel} · Background Web Worker streaming parser`
                    : `${fileSizeLabel} · Arka plan Web Worker akış ayrıştırıcısı`
                  : lang === 'en'
                  ? 'Background Web Worker streaming parser'
                  : 'Arka plan Web Worker akış ayrıştırıcısı'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancelAndClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-slate-300 hover:text-white shrink-0 cursor-pointer"
            title={lang === 'en' ? 'Cancel' : 'İptal'}
            aria-label={lang === 'en' ? 'Close' : 'Kapat'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loadState === 'loading' || loadState === 'importing' ? (
            <div
              data-testid="gds-progress-panel"
              className="py-8 px-4 sm:px-6 rounded-xl bg-slate-950/75 border border-slate-800 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                  <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                    {describeProgressPhase(progress.phase, lang)}
                  </span>
                </div>
                <span
                  data-testid="gds-progress-pct"
                  className="font-mono text-sm font-bold text-emerald-300 tabular-nums shrink-0"
                >
                  {Math.max(0, Math.min(100, Math.round(progress.pct)))}%
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden border border-slate-700/70">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-150 ease-out rounded-full"
                  style={{ width: `${Math.max(2, Math.min(100, progress.pct))}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
                <span>
                  {progress.bytesTotal && progress.bytesTotal > 0
                    ? `${formatBytesHuman(progress.bytesDone ?? 0)} / ${formatBytesHuman(progress.bytesTotal)}`
                    : fileSizeLabel || 'GDSII Stream'}
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  {typeof progress.structCount === 'number' && progress.structCount > 0 && (
                    <span>
                      {progress.structCount.toLocaleString()}{' '}
                      {lang === 'en' ? 'cells' : 'hücre'}
                    </span>
                  )}
                  {typeof progress.shapeCount === 'number' && progress.shapeCount > 0 && (
                    <span>
                      {formatCompactCount(progress.shapeCount)}{' '}
                      {lang === 'en' ? 'shapes' : 'şekil'}
                    </span>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'Running in an isolated Web Worker thread with compact 20 B/rect storage so large 70–100+ MB tape-out streams stay responsive.'
                  : '70–100+ MB boyutundaki gerçek çip GDSII dosyalarının arayüzü dondurmaması için ayrıştırma ayrı bir Web Worker iş parçacığında çalışıyor.'}
              </p>
            </div>
          ) : loadState === 'error' ? (
            <div className="p-6 rounded-xl bg-rose-950/40 border border-rose-700/60 text-center space-y-2.5">
              <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
              <div className="text-sm font-bold text-rose-200">
                {lang === 'en' ? 'Could Not Parse GDSII File' : 'GDSII Dosyası Ayrıştırılamadı'}
              </div>
              <p className="text-xs text-slate-300 font-mono break-words">
                {errorMessage ||
                  (lang === 'en'
                    ? 'Invalid or unsupported binary GDSII stream.'
                    : 'Geçersiz veya desteklenmeyen ikili GDSII akışı.')}
              </p>
            </div>
          ) : !inspection || inspection.cells.length === 0 ? (
            <div className="p-6 rounded-xl bg-rose-950/40 border border-rose-700/60 text-center space-y-2">
              <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
              <div className="text-sm font-bold text-rose-200">
                {lang === 'en'
                  ? 'No GDSII Structures Found'
                  : 'GDSII Yapısı (Cell) Bulunamadı'}
              </div>
              <p className="text-slate-300">
                {lang === 'en'
                  ? 'The selected file does not contain valid GDSII stream structures.'
                  : 'Seçilen dosya geçerli GDSII akış yapıları içermiyor.'}
              </p>
            </div>
          ) : (
            <>
              {/* Row 1: Cell Picker & Import Options */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Cell Picker Card */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
                  <div className="font-bold uppercase tracking-wider text-[11px] text-sky-400 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {lang === 'en'
                          ? `Target Cell (${inspection.cells.length.toLocaleString()})`
                          : `Hedef Hücre (${inspection.cells.length.toLocaleString()})`}
                      </span>
                    </span>
                    {isReinspecting && (
                      <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
                    )}
                  </div>

                  {inspection.cells.length > 8 && (
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={cellSearch}
                        onChange={(e) => setCellSearch(e.target.value)}
                        placeholder={
                          lang === 'en'
                            ? `Filter ${inspection.cells.length.toLocaleString()} cells…`
                            : `${inspection.cells.length.toLocaleString()} hücrede ara…`
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-8 pr-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  )}

                  <select
                    aria-label={lang === 'en' ? 'Target Cell' : 'Hedef Hücre'}
                    value={selectedCell}
                    onChange={(e) => handleSelectCell(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-sky-500"
                  >
                    {sortedFilteredCells.slice(0, 500).map((c) => {
                      const tot = c.totalFlattenedShapes ?? c.ownShapes;
                      return (
                        <option key={c.name} value={c.name}>
                          {c.isTopCandidate ? '★ ' : ''}
                          {c.name} ({formatCompactCount(tot)} total
                          {c.srefCount > 0 ? `, ${c.srefCount} SREF` : ''}
                          {c.arefCount > 0 ? `, ${c.arefCount} AREF` : ''})
                        </option>
                      );
                    })}
                  </select>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {lang === 'en'
                      ? `Hierarchical shapes in "${selectedCell}": ${inspection.totalFlattenedShapes.toLocaleString()} · Unique rects in file: ${(inspection.totalRawShapes ?? 0).toLocaleString()}`
                      : `"${selectedCell}" içindeki toplam şekil: ${inspection.totalFlattenedShapes.toLocaleString()} · Dosyadaki benzersiz şekil: ${(inspection.totalRawShapes ?? 0).toLocaleString()}`}
                  </p>
                </div>

                {/* Scale, Origin & Performance Cap Card */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="font-bold uppercase tracking-wider text-[11px] text-amber-400 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'en'
                        ? 'Grid Scale, Origin & Performance Cap'
                        : 'Izgara Ölçeği, Orijin ve Performans Limiti'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400 block">
                        {lang === 'en' ? '1λ Grid (µm)' : '1λ Izgara (µm)'}
                      </span>
                      <input
                        type="number"
                        step="0.005"
                        min="0.005"
                        max="5"
                        value={customLambdaUm}
                        onChange={(e) =>
                          setCustomLambdaUm(
                            Math.max(0.005, parseFloat(e.target.value) || tech.lambdaUm)
                          )
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono tabular-nums text-sky-300"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400 block">
                        {lang === 'en' ? 'Max Polygons Cap' : 'Maks. Poligon Limiti'}
                      </span>
                      <input
                        type="number"
                        step="500"
                        min="100"
                        max="50000"
                        value={maxBoxes}
                        onChange={(e) =>
                          setMaxBoxes(
                            Math.max(100, Math.min(50000, parseInt(e.target.value, 10) || 5000))
                          )
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono tabular-nums text-amber-300"
                      />
                    </label>
                  </div>

                  {/* Quick Polygon Budget Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {BUDGET_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMaxBoxes(preset)}
                        className={`px-2 py-0.5 rounded-md font-mono text-[11px] tabular-nums border transition cursor-pointer ${
                          maxBoxes === preset
                            ? 'bg-sky-500/20 border-sky-400/60 text-sky-200 font-semibold'
                            : 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                        }`}
                      >
                        {preset >= 1000 ? `${preset / 1000}k` : preset}
                      </button>
                    ))}
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                    <input
                      type="checkbox"
                      checked={normalizeOrigin}
                      onChange={(e) => setNormalizeOrigin(e.target.checked)}
                      className="rounded accent-emerald-500"
                    />
                    <span>
                      {lang === 'en'
                        ? 'Normalize cell origin to (0λ, 0λ) & auto-fit'
                        : 'Hücre orijinini (0λ, 0λ) noktasına taşı ve sığdır'}
                    </span>
                  </label>

                  {hasHierarchy && (
                    <label className="flex items-center gap-2 cursor-pointer text-cyan-200">
                      <input
                        type="checkbox"
                        checked={preserveHierarchy}
                        onChange={(e) => setPreserveHierarchy(e.target.checked)}
                        className="rounded accent-cyan-500"
                      />
                      <span className="font-semibold">
                        {lang === 'en'
                          ? 'Preserve Cell Hierarchy (SREF / AREF — Edit-in-Place)'
                          : 'Hücre Hiyerarşisini Koru (SREF / AREF — Yerinde Düzenleme)'}
                      </span>
                    </label>
                  )}
                </div>
              </div>

              {/* Full-Chip Polygon Budget vs. Lossless Subcell Guide */}
              {inspection.totalFlattenedShapes > maxBoxes && (
                <div
                  data-testid="gds-budget-subcell-tip"
                  className="px-3.5 py-2.5 rounded-xl bg-amber-950/35 border border-amber-500/40 text-[11px] text-amber-100/95 flex items-start gap-2.5 leading-relaxed"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-amber-300">
                      {lang === 'en' ? 'Full-chip overview mode: ' : 'Tam çip özet modu: '}
                    </span>
                    {lang === 'en'
                      ? `"${selectedCell}" has ${formatCompactCount(inspection.totalFlattenedShapes)} shapes, so importing at ${formatCompactCount(maxBoxes)} keeps large pads, power rings & buses and skips tiny poly/via details in deep cells. Want 100% lossless transistors & exact SPICE simulation? Pick a smaller subcell in Target Cell above!`
                      : `"${selectedCell}" hücresinde ${formatCompactCount(inspection.totalFlattenedShapes)} şekil var; ${formatCompactCount(maxBoxes)} limiti büyük pad, güç halkası ve metal yolları korurken derin hücrelerdeki ince poly/via detaylarını atlar. Transistörleri %100 eksiksiz görmek ve SPICE simüle etmek için yukarıdaki Hedef Hücre listesinden tek bir alt blok seçin!`}
                  </div>
                </div>
              )}

              {/* Row 2: Layer / Datatype Mapping Table */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold uppercase tracking-wider text-[11px] text-emerald-400 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'en'
                        ? `GDSII Layer / Datatype Mapping (${inspection.layerStats.length} layers)`
                        : `GDSII Katman / Datatype Eşleme (${inspection.layerStats.length} katman)`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {mappedSummary.unmappedLayerCount > 0 && (
                      <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-sky-300 font-medium">
                        <input
                          type="checkbox"
                          checked={includeUnmappedAsVisual}
                          onChange={(e) => setIncludeUnmappedAsVisual(e.target.checked)}
                          className="rounded accent-sky-500"
                        />
                        <span>
                          {lang === 'en'
                            ? `Show ${mappedSummary.unmappedLayerCount} unmapped layer(s) (Visual)`
                            : `Eşlenmeyen ${mappedSummary.unmappedLayerCount} katmanı göster (Görsel)`}
                        </span>
                      </label>
                    )}
                    {Object.keys(layerOverrides).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setLayerOverrides({})}
                        className="text-[11px] text-sky-400 hover:underline cursor-pointer"
                      >
                        {lang === 'en' ? 'Reset Auto Mapping' : 'Otomatik Eşlemeye Dön'}
                      </button>
                    )}
                  </div>
                </div>

                {mappedSummary.unmappedLayerCount > 0 &&
                  mappedSummary.unmappedLayerCount / Math.max(1, inspection.layerStats.length) > 0.4 && (
                    <div className="px-3.5 py-2 bg-sky-950/35 border-b border-slate-800 text-[11px] text-sky-200 flex items-start gap-2">
                      <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                      <span>
                        {lang === 'en'
                          ? `Different process layer map (${mappedSummary.matchedLayerCount}/${inspection.layerStats.length} matched "${tech.name}"). Unmapped layers are auto-colored for Visual Mode inspection — for exact MOSFET extraction, DRC & SPICE, first load your PDK bundle (.tf + .drf + stream.map + .lib/.mdl) via + PDK, then re-open this GDS.`
                          : `Farklı süreç katman haritası (${mappedSummary.matchedLayerCount}/${inspection.layerStats.length} katman "${tech.name}" ile eşleşti). Eşlenmeyen katmanlar Görsel Mod için renklendirildi — gerçek MOSFET çıkarımı, DRC ve SPICE için önce + PDK'dan PDK paketini (.tf + .drf + stream.map + .lib/.mdl) yükleyip bu GDS'i yeniden açın.`}
                      </span>
                    </div>
                  )}

                <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/80">
                  {inspection.layerStats.map((ls) => {
                    const ov = layerOverrides[ls.key] as LayerId | 'skip' | undefined;
                    const isAutoVisual = !ov && ls.autoMappedTo === 'skip' && includeUnmappedAsVisual;
                    const effective: LayerId | 'implant' | 'skip' = ov ?? ls.autoMappedTo;
                    const mappedLayerDef =
                      effective !== 'skip' && effective !== 'implant'
                        ? tech.layers[effective]
                        : null;
                    const visualSwatch = isAutoVisual
                      ? getVisualGdsLayerColor(ls.layer, ls.datatype)
                      : null;

                    return (
                      <div
                        key={ls.key}
                        className="px-3.5 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 hover:bg-slate-900/60"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-sm border shrink-0"
                            style={{
                              backgroundColor: mappedLayerDef
                                ? mappedLayerDef.color
                                : visualSwatch
                                ? visualSwatch.color
                                : effective === 'implant'
                                ? '#a855f7'
                                : '#334155',
                              borderColor: mappedLayerDef
                                ? mappedLayerDef.borderColor
                                : visualSwatch
                                ? visualSwatch.border
                                : '#64748b',
                            }}
                          />
                          <span className="font-mono font-bold text-slate-100 w-16 sm:w-20 shrink-0 tabular-nums">
                            {ls.layer} / {ls.datatype}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                            {formatCompactCount(ls.count)}
                          </span>
                          {ls.autoMappedTo === 'implant' && !ov && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/40 truncate">
                              {lang === 'en' ? 'Implant mask' : 'İmplant maskesi'}
                            </span>
                          )}
                          {isAutoVisual && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35 truncate">
                              {lang === 'en' ? `Visual GDS ${ls.layer}/${ls.datatype}` : `Görsel GDS ${ls.layer}/${ls.datatype}`}
                            </span>
                          )}
                          {ls.autoMappedTo === 'skip' && !ov && !includeUnmappedAsVisual && (
                            <span className="text-[11px] text-slate-500 truncate">
                              {lang === 'en' ? 'Unmapped (skip)' : 'Eşlenmedi (atla)'}
                            </span>
                          )}
                        </div>

                        <select
                          aria-label={`Map GDS layer ${ls.layer}/${ls.datatype}`}
                          value={ov ?? 'auto'}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLayerOverrides((prev) => {
                              const next = { ...prev };
                              if (val === 'auto') {
                                delete next[ls.key];
                              } else {
                                next[ls.key] = val as LayerId | 'skip';
                              }
                              return next;
                            });
                          }}
                          className="w-full sm:w-auto sm:min-w-[180px] bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-sky-500"
                        >
                          <option value="auto">
                            {lang === 'en' ? 'Auto: ' : 'Oto: '}
                            {ls.autoMappedTo === 'skip'
                              ? includeUnmappedAsVisual
                                ? `Visual GDS ${ls.layer}/${ls.datatype}`
                                : lang === 'en'
                                ? 'Skip'
                                : 'Atla'
                              : ls.autoMappedTo === 'implant'
                              ? lang === 'en'
                                ? 'Implant Mask'
                                : 'İmplant Maskesi'
                              : getLayerDisplayName(tech.layers[ls.autoMappedTo], lang)}
                          </option>
                          <option value="skip">
                            {lang === 'en' ? '— Skip Layer —' : '— Katmanı Atla —'}
                          </option>
                          {getActiveLayersForTech(tech).map((lid) => {
                            const lDef = getLayerDefSafe(tech, lid);
                            return (
                              <option key={lid} value={lid}>
                                {getLayerDisplayName(lDef, lang)}
                                {lDef.pdkLayerName ? ` (${lDef.pdkLayerName})` : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Performance / Empty Warnings */}
              {mappedSummary.capped && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-950/40 border border-amber-600/50 text-amber-200 flex items-start gap-2 text-[11px]">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    {lang === 'en'
                      ? `Large chip detected (${mappedSummary.rawMapped.toLocaleString()} mapped shapes). Structural area-priority + fair per-cell budgeting keeps all cells, bond pads & rings intact within ${maxBoxes.toLocaleString()} shapes — raise up to 50k above or pick an individual subcell from Target Cell.`
                      : `Büyük çip algılandı (${mappedSummary.rawMapped.toLocaleString()} eşlenen şekil). Alan öncelikli + hücreler arası adil bütçeleme tüm pad, halka ve alt hücreleri ${maxBoxes.toLocaleString()} şekil içinde korur — limiti 50k'ya kadar artırabilir veya Hedef Hücre'den tek bir blok seçebilirsiniz.`}
                  </span>
                </div>
              )}

              {mappedSummary.willImport === 0 && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-950/40 border border-rose-600/50 text-rose-200 flex items-start gap-2 text-[11px]">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>
                    {lang === 'en'
                      ? 'No layers are currently mapped to VLSI Studio layers. Load a matching PDK tech/layermap file or map custom GDS layer numbers above.'
                      : 'Şu anda eşlenen katman yok. Eşleşen PDK tech/layermap dosyasını yükleyebilir veya yukarıdan katman numaralarını manuel eşleyebilirsiniz.'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-slate-950 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-300 min-w-0 tabular-nums">
            {loadState === 'loading' || loadState === 'importing' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                <span className="truncate">
                  {lang === 'en'
                    ? `Worker active (${Math.round(progress.pct)}%) — UI stays responsive`
                    : `Arka plan iş parçacığı çalışıyor (%${Math.round(progress.pct)})`}
                </span>
              </>
            ) : mappedSummary.willImport > 0 ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate">
                  {lang === 'en'
                    ? `Ready: ${mappedSummary.willImport.toLocaleString()} polygons (${formatCompactCount(mappedSummary.willSkip)} skipped)`
                    : `Hazır: ${mappedSummary.willImport.toLocaleString()} poligon (${formatCompactCount(mappedSummary.willSkip)} atlandı)`}
                </span>
              </>
            ) : (
              <>
                <FileCode2 className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="truncate">
                  {lang === 'en' ? 'Awaiting mapped layers' : 'Eşlenen katman bekleniyor'}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCancelAndClose}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/85 text-slate-200 font-medium cursor-pointer"
            >
              {lang === 'en' ? 'Cancel' : 'İptal'}
            </button>
            <button
              type="button"
              onClick={handleImportNow}
              disabled={loadState !== 'ready' || mappedSummary.willImport === 0}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:pointer-events-none text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {lang === 'en' ? 'Import into Layout' : 'Çizime İçe Aktar'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
