import React, { useState } from 'react';
import {
  BookmarkPlus,
  Cpu,
  Download,
  Layers,
  Loader2,
  MousePointerClick,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Language,
  LayoutBox,
  LayoutLabel,
  LayoutProject,
  SubcircuitCell,
  SubcircuitLabelMode,
  TechFile,
} from '../types/vlsi';
import { importMagicMagFile } from '../engine/spiceExporter';
import { gdsClient, isGdsAbortedError } from '../engine/gdsClient';
import { computeBoxesBounds } from '../engine/layoutEditUtils';

interface SubcircuitLibraryModalProps {
  lang: Language;
  tech: TechFile;
  currentCellName: string;
  currentBoxes: LayoutBox[];
  currentLabels: LayoutLabel[];
  builtinCells: SubcircuitCell[];
  customCells: SubcircuitCell[];
  placingOptions: { asGroup: boolean; labelMode: SubcircuitLabelMode };
  onChangePlacingOptions: (opts: {
    asGroup: boolean;
    labelMode: SubcircuitLabelMode;
  }) => void;
  onStartPlaceCell: (cell: SubcircuitCell) => void;
  onAddCustomCell: (cell: SubcircuitCell, startPlacing?: boolean) => void;
  onDeleteCustomCell: (cellId: string) => void;
  onClose: () => void;
}

const CellThumbnailSvg: React.FC<{ cell: SubcircuitCell; tech: TechFile }> = ({
  cell,
  tech,
}) => {
  const bbox = computeBoxesBounds(cell.boxes) || { x1: 0, y1: 0, x2: 20, y2: 20 };
  const w = Math.max(4, bbox.x2 - bbox.x1);
  const h = Math.max(4, bbox.y2 - bbox.y1);
  const pad = Math.max(2, Math.max(w, h) * 0.08);
  const vbW = w + pad * 2;
  const vbH = h + pad * 2;

  const sortedBoxes = [...cell.boxes].sort(
    (a, b) => (tech.layers[a.layer]?.zOrder ?? 0) - (tech.layers[b.layer]?.zOrder ?? 0)
  );

  return (
    <svg
      viewBox={`0 0 ${vbW} ${vbH}`}
      className="w-full h-24 bg-slate-950 rounded-lg border border-slate-800"
      preserveAspectRatio="xMidYMid meet"
    >
      {sortedBoxes.map((b, idx) => {
        const lDef = tech.layers[b.layer];
        const x1 = Math.min(b.x1, b.x2) - bbox.x1 + pad;
        const x2 = Math.max(b.x1, b.x2) - bbox.x1 + pad;
        const y1 = Math.min(b.y1, b.y2) - bbox.y1;
        const y2 = Math.max(b.y1, b.y2) - bbox.y1;
        // Invert Y for SVG coordinate space
        const svgY = pad + (h - y2);
        return (
          <rect
            key={b.id || idx}
            x={x1}
            y={svgY}
            width={Math.max(0.5, x2 - x1)}
            height={Math.max(0.5, y2 - y1)}
            fill={lDef?.color || '#38bdf8'}
            fillOpacity={b.layer === 'nwell' ? 0.25 : 0.78}
            stroke={lDef?.borderColor || '#94a3b8'}
            strokeWidth={0.25}
          />
        );
      })}
    </svg>
  );
};

export const SubcircuitLibraryModal: React.FC<SubcircuitLibraryModalProps> = ({
  lang,
  tech,
  currentCellName,
  currentBoxes,
  currentLabels,
  builtinCells,
  customCells,
  placingOptions,
  onChangePlacingOptions,
  onStartPlaceCell,
  onAddCustomCell,
  onDeleteCustomCell,
  onClose,
}) => {
  const [saveName, setSaveName] = useState<string>(currentCellName || 'MY_SUBCELL');
  const [importError, setImportError] = useState<string | null>(null);
  const [subcellProgress, setSubcellProgress] = useState<{
    pct: number;
    label: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'all' | 'builtin' | 'custom'>('all');

  const handleImportSubcircuitFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const lowerName = file.name.toLowerCase();

    const finishImport = (name: string, boxes: LayoutBox[], labels: LayoutLabel[]) => {
      if (boxes.length === 0) {
        setImportError(
          lang === 'en'
            ? 'The selected file contains no recognized CMOS layout rectangles.'
            : 'Seçilen dosyada tanınan hiç CMOS çizim kutusu bulunamadı.'
        );
        return;
      }

      const newCell: SubcircuitCell = {
        id: `imp-${Date.now().toString(36)}`,
        name: name || 'IMPORTED_SUBCELL',
        enTitle: `${name} (Imported)`,
        trTitle: `${name} (İçe Aktarıldı)`,
        category: 'imported',
        boxes: boxes.map((b) => {
          const c = { ...b };
          delete c.groupId;
          delete c.groupName;
          return c;
        }),
        labels: labels.map((l) => {
          const c = { ...l };
          delete c.groupId;
          delete c.groupName;
          return c;
        }),
      };

      onAddCustomCell(newCell, true);
      onClose();
    };

    if (
      lowerName.endsWith('.gds') ||
      lowerName.endsWith('.gds2') ||
      lowerName.endsWith('.gdsii') ||
      lowerName.endsWith('.gds.gz') ||
      lowerName.endsWith('.gds2.gz') ||
      lowerName.endsWith('.gdsii.gz') ||
      lowerName.endsWith('.gz')
    ) {
      const sid = `subcell-gds-${Date.now().toString(36)}`;
      setSubcellProgress({
        pct: 5,
        label: lang === 'en' ? `Streaming ${file.name}…` : `${file.name} okunuyor…`,
      });
      void (async () => {
        try {
          await gdsClient.loadAndInspect(
            { sessionId: sid, file, fileName: file.name, tech },
            (ev) =>
              setSubcellProgress({
                pct: Math.round(ev.pct * 0.6),
                label:
                  lang === 'en'
                    ? `Parsing ${file.name}…`
                    : `${file.name} ayrıştırılıyor…`,
              })
          );
          const imported = await gdsClient.importCached(
            {
              sessionId: sid,
              tech,
              options: { maxBoxes: 5000, normalizeOrigin: true, preserveHierarchy: false },
            },
            (ev) =>
              setSubcellProgress({
                pct: 60 + Math.round(ev.pct * 0.4),
                label:
                  lang === 'en'
                    ? `Importing ${file.name}…`
                    : `${file.name} içe aktarılıyor…`,
              })
          );
          gdsClient.release(sid);
          setSubcellProgress(null);
          finishImport(imported.cellName, imported.boxes, imported.labels);
        } catch (err) {
          gdsClient.release(sid);
          setSubcellProgress(null);
          if (isGdsAbortedError(err)) return;
          setImportError(
            lang === 'en'
              ? 'Could not parse binary GDSII (.gds / .gds.gz) file.'
              : 'İkili GDSII (.gds / .gds.gz) dosyası okunamadı.'
          );
        }
      })();
      e.target.value = '';
      return;
    }

    const showTextBar = file.size > 100_000;
    if (showTextBar) {
      setSubcellProgress({
        pct: 10,
        label: lang === 'en' ? `Reading ${file.name}…` : `${file.name} okunuyor…`,
      });
    }
    const reader = new FileReader();
    reader.onprogress = (ev) => {
      if (!showTextBar || !ev.lengthComputable || ev.total <= 0) return;
      setSubcellProgress({
        pct: Math.min(85, 10 + Math.round((ev.loaded / ev.total) * 75)),
        label: lang === 'en' ? `Reading ${file.name}…` : `${file.name} okunuyor…`,
      });
    };
    reader.onerror = () => setSubcellProgress(null);
    reader.onload = () => {
      setSubcellProgress(null);
      const text = String(reader.result || '');
      let boxes: LayoutBox[] = [];
      let labels: LayoutLabel[] = [];
      let name = file.name.replace(/\.(mag|vlsi\.json|json)$/i, '').toUpperCase();

      if (lowerName.endsWith('.mag') || text.trim().startsWith('magic')) {
        const imported = importMagicMagFile(text, tech);
        boxes = imported.boxes;
        labels = imported.labels;
      } else {
        try {
          const proj = JSON.parse(text) as LayoutProject;
          if (Array.isArray(proj.boxes)) {
            boxes = proj.boxes;
            labels = proj.labels || [];
            if (proj.cellName) name = proj.cellName;
          }
        } catch {
          setImportError(
            lang === 'en'
              ? 'Could not parse file. Select a valid .gds, .mag, or .vlsi.json layout file.'
              : 'Dosya okunamadı. Geçerli bir .gds, .mag veya .vlsi.json dosyası seçin.'
          );
          return;
        }
      }

      finishImport(name, boxes, labels);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSaveCurrentLayout = () => {
    if (currentBoxes.length === 0) return;
    const cleanName =
      saveName.trim().replace(/[^A-Za-z0-9_]/g, '_').toUpperCase() || 'MY_CELL';
    const newCell: SubcircuitCell = {
      id: `custom-${Date.now().toString(36)}`,
      name: cleanName,
      enTitle: cleanName,
      trTitle: cleanName,
      category: 'custom',
      boxes: currentBoxes.map((b) => {
        const c = { ...b };
        delete c.groupId;
        delete c.groupName;
        return c;
      }),
      labels: currentLabels.map((l) => {
        const c = { ...l };
        delete c.groupId;
        delete c.groupName;
        return c;
      }),
    };
    onAddCustomCell(newCell, false);
    setActiveTab('custom');
  };

  const handleExportCellJson = (cell: SubcircuitCell) => {
    const proj: LayoutProject = {
      version: '1.2.0',
      cellName: cell.name,
      techId: tech.id,
      boxes: cell.boxes,
      labels: cell.labels,
    };
    const blob = new Blob([JSON.stringify(proj, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cell.name.toLowerCase()}.vlsi.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const displayedCells =
    activeTab === 'builtin'
      ? builtinCells
      : activeTab === 'custom'
      ? customCells
      : [...customCells, ...builtinCells];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Subcircuit Cell Library" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90dvh] sm:max-h-[88dvh] flex flex-col shadow-2xl overflow-hidden text-xs text-slate-200 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-4 py-3 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-700 border border-sky-500/40 flex items-center justify-center shadow-sm">
              <Layers className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>
                  {lang === 'en'
                    ? 'Subcircuit / Standard Cell Library & Importer'
                    : 'Alt Devre / Standart Hücre Kütüphanesi & İçe Aktarıcı'}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-mono">
                  {builtinCells.length + customCells.length}{' '}
                  {lang === 'en' ? 'Cells' : 'Hücre'}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'Stamp reusable standard cells or import external .mag / .vlsi.json files into your current layout for bottom-up hierarchical design.'
                  : 'Mevcut çizimi silmeden hazır standart hücreleri veya .mag / .vlsi.json dosyalarını alt devre olarak yerleştirip çok katlı devreler kurun.'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
          </button>
        </div>

        {/* Top Action Strip: Import File + Save Current Layout + Placement Options */}
        <div className="p-3.5 bg-slate-900/90 border-b border-slate-800 space-y-2.5 shrink-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {/* Import external .mag / .vlsi.json as Subcircuit */}
            <label className="cursor-pointer flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-cyan-950/60 hover:bg-cyan-900/60 border border-cyan-500/50 transition">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-cyan-300 shrink-0" />
                <div>
                  <div className="font-bold text-cyan-200">
                    {lang === 'en'
                      ? 'Import Subcircuit File (.gds / .mag / .vlsi.json)'
                      : 'Dosyadan Alt Devre İçe Aktar (.gds / .mag / .vlsi.json)'}
                  </div>
                  <div className="text-[10.5px] text-cyan-300/80">
                    {lang === 'en'
                      ? 'Adds to library & places onto current canvas without overwriting'
                      : 'Mevcut çizimi silmeden kütüphaneye ekler ve tuvale yerleştirir'}
                  </div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-cyan-600 text-white font-bold text-[11px] shrink-0">
                {lang === 'en' ? 'Browse...' : 'Dosya Seç...'}
              </span>
              <input
                type="file"
                accept=".gds,.gds2,.gdsii,.gds.gz,.gz,.mag,.json"
                onChange={handleImportSubcircuitFile}
                className="hidden"
              />
            </label>

            {/* Save Current Canvas as Reusable Subcircuit */}
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-700/80">
              <BookmarkPlus className="w-4 h-4 text-amber-400 shrink-0" />
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="MY_SUBCELL"
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <button
                onClick={handleSaveCurrentLayout}
                disabled={currentBoxes.length === 0}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold text-[11px] whitespace-nowrap flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en' ? 'Save Current Layout' : 'Mevcut Çizimi Kaydet'}
                </span>
              </button>
            </div>
          </div>

          {subcellProgress && (
            <div
              data-testid="subcell-import-progress"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-200">
                <span className="flex items-center gap-1.5 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                  <span className="truncate font-medium">{subcellProgress.label}</span>
                </span>
                <span className="font-mono font-bold text-emerald-300 tabular-nums shrink-0">
                  {subcellProgress.pct}%
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-150 ease-out rounded-full"
                  style={{ width: `${Math.max(4, Math.min(100, subcellProgress.pct))}%` }}
                />
              </div>
            </div>
          )}

          {importError && (
            <div className="px-3 py-1.5 rounded-lg bg-rose-950/70 border border-rose-500/50 text-rose-200 text-[11px]">
              {importError}
            </div>
          )}

          {/* Placement Options Row */}
          <div className="flex items-center justify-between gap-3 flex-wrap bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
            <div className="flex items-center gap-4 flex-wrap">
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={placingOptions.asGroup}
                  onChange={(e) =>
                    onChangePlacingOptions({
                      ...placingOptions,
                      asGroup: e.target.checked,
                    })
                  }
                  className="rounded accent-cyan-500"
                />
                <span className="font-semibold text-cyan-200">
                  {lang === 'en'
                    ? 'Place as True Hierarchical Instance (SREF — Edit-in-Place & live updates!)'
                    : 'Gerçek Hiyerarşik Örnek (SREF — Yerinde Düzenleme & canlı senkron!)'}
                </span>
              </label>

              <label className="flex items-center gap-1.5 text-slate-300">
                <span className="font-semibold">
                  {lang === 'en' ? 'Port Labels:' : 'Port Etiketleri:'}
                </span>
                <select
                  value={placingOptions.labelMode}
                  onChange={(e) =>
                    onChangePlacingOptions({
                      ...placingOptions,
                      labelMode: e.target.value as SubcircuitLabelMode,
                    })
                  }
                  className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-cyan-300 font-medium"
                >
                  <option value="prefix">
                    {lang === 'en'
                      ? 'Prefix signals (U1_IN, U1_OUT) & merge VDD/GND'
                      : 'Sinyallere önek ekle (U1_IN, U1_OUT), VDD/GND birleşsin'}
                  </option>
                  <option value="keep">
                    {lang === 'en'
                      ? 'Keep original labels (IN, OUT)'
                      : 'Orijinal etiket adlarını koru (IN, OUT)'}
                  </option>
                  <option value="none">
                    {lang === 'en'
                      ? 'Geometry only (no labels)'
                      : 'Yalnızca geometri (etiketsiz)'}
                  </option>
                </select>
              </label>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
              {(
                [
                  { id: 'all', en: 'All', tr: 'Tümü' },
                  { id: 'builtin', en: 'Standard Cells', tr: 'Standart' },
                  { id: 'custom', en: `My Cells (${customCells.length})`, tr: `Kayıtlı (${customCells.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-bold transition ${
                    activeTab === tab.id
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? tab.en : tab.tr}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Cell Cards Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {displayedCells.length === 0 ? (
            <div className="p-8 text-center bg-slate-950/60 border border-slate-800 rounded-xl text-slate-400 space-y-1.5">
              <Cpu className="w-7 h-7 text-slate-500 mx-auto" />
              <div className="font-semibold text-slate-300">
                {lang === 'en'
                  ? 'No custom or imported cells yet.'
                  : 'Henüz kayıtlı veya içe aktarılmış özel hücre yok.'}
              </div>
              <p className="text-[11px]">
                {lang === 'en'
                  ? 'Use "Save Current Layout" or "Import Subcircuit File" above to build your own library.'
                  : 'Yukarıdan mevcut çiziminizi kaydedebilir veya .mag / .vlsi.json dosyası içe aktarabilirsiniz.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {displayedCells.map((cell) => {
                const bbox = computeBoxesBounds(cell.boxes) || {
                  x1: 0,
                  y1: 0,
                  x2: 0,
                  y2: 0,
                };
                const wLam = bbox.x2 - bbox.x1;
                const hLam = bbox.y2 - bbox.y1;
                return (
                  <div
                    key={cell.id}
                    className="bg-slate-950/80 border border-slate-800 hover:border-cyan-500/60 rounded-xl p-3 flex flex-col gap-2 transition shadow"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-white text-xs flex items-center gap-1.5">
                          <span>{lang === 'en' ? cell.enTitle : cell.trTitle}</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {cell.name} • {wLam}λ × {hLam}λ • {cell.boxes.length}{' '}
                          {lang === 'en' ? 'boxes' : 'kutu'}
                        </div>
                      </div>
                      <span
                        className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold uppercase ${
                          cell.category === 'builtin'
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                            : cell.category === 'imported'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        {cell.category === 'builtin'
                          ? 'STD'
                          : cell.category === 'imported'
                          ? 'IMP'
                          : 'USER'}
                      </span>
                    </div>

                    <CellThumbnailSvg cell={cell} tech={tech} />

                    {cell.labels.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {cell.labels.slice(0, 6).map((l, idx) => (
                          <span
                            key={l.id || idx}
                            className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-slate-900 border border-slate-700 text-slate-300"
                          >
                            {l.text}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 mt-auto pt-1">
                      <button
                        onClick={() => {
                          onStartPlaceCell(cell);
                          onClose();
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-sky-700 hover:bg-sky-600 border border-sky-500/40 text-white font-bold text-[11px] shadow-sm transition cursor-pointer"
                      >
                        <MousePointerClick className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'en' ? 'Place on Canvas' : 'Tuvale Yerleştir'}
                        </span>
                      </button>

                      {cell.category !== 'builtin' && (
                        <>
                          <button
                            onClick={() => handleExportCellJson(cell)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
                            title={
                              lang === 'en'
                                ? 'Download cell as .vlsi.json'
                                : 'Hücreyi .vlsi.json olarak indir'
                            }
                          >
                            <Download className="w-3.5 h-3.5 text-amber-400" />
                          </button>
                          <button
                            onClick={() => onDeleteCustomCell(cell.id)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/70 border border-slate-700 text-rose-400"
                            title={lang === 'en' ? 'Remove from library' : 'Kütüphaneden sil'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
