import React, { useMemo, useState } from 'react';
import {
  Language,
  LayerId,
  PdkBundleIntakeReport,
  PdkIntakeSkippedEntry,
  PdkSpiceSourceFile,
  TechFile,
  TechLayerRole,
} from '../types/vlsi';
import {
  applySelectedPdkModelToTech,
  createCustomLayerDef,
  exportMagicTechFormat,
  getAuxiliaryLayersForTech,
  getLayerDefSafe,
  getLayerDisplayName,
  getPrimaryLayersForTech,
  getSecondaryLayersForTech,
  getTertiaryAndCustomLayersForTech,
  LAYER_ORDER,
  normalizeTechFile,
  parseTechFileBundleDetailed,
  TECH_PRESETS,
} from '../data/defaultTech';
import { inspectUserPdkDeck, normalizePdkVirtualPath } from '../engine/userPdkSpiceAdapter';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FolderOpen,
  Info,
  Upload,
  X,
  Check,
  FileCode,
  Sliders,
  Cpu,
  Plus,
  Trash2,
  Search,
  Loader2,
} from 'lucide-react';

const MAX_PDK_TEXT_FILE_BYTES = 20 * 1024 * 1024; // 20 MB per plain-text PDK file

/** Fast pre-read filter so dropping an entire multi-GB PDK folder never reads binaries/PDFs/cell-views into RAM! */
function preFilterPdkFile(
  relPath: string,
  sizeBytes: number
): PdkIntakeSkippedEntry | null {
  const leaf = relPath.split(/[/\\]/).pop() || relPath;
  const low = leaf.toLowerCase();
  if (sizeBytes > MAX_PDK_TEXT_FILE_BYTES) {
    return {
      name: relPath,
      category: 'oversized',
      reasonEn: `Skipped large file (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB > 20 MB limit)`,
      reasonTr: `Büyük dosya atlandı (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB > 20 MB sınırı)`,
    };
  }
  if (
    /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|png|jpg|jpeg|gif|svg|bmp|desc|html|htm|md|list|log|rpt)$/i.test(low) ||
    /^(readme|release_notes?|history|changelog|check[_.]?list|version_mapping|libraries\.list)$/i.test(low.replace(/\.txt$/i, ''))
  ) {
    return {
      name: relPath,
      category: 'doc',
      reasonEn: 'Documentation / report (not needed for layout or simulation)',
      reasonTr: 'Doküman / rapor (çizim veya simülasyon için gerekmez)',
    };
  }
  if (
    /\.(oa|cdb|db|gds|gds2|oas|zip|gz|tgz|tar|bz2|xz|7z|so|dll|exe|bin|il|ile|cxt|tcl|sh|csh|bash|py|pl|rb|v|sv|vhd|vhdl|sdf|spef|edif|rsf|cdslck|tag)$/i.test(low) ||
    /(?:^|[/\\])(?:layout|schematic|symbol|auCdl|spectre_state)[/\\]/i.test(relPath)
  ) {
    return {
      name: relPath,
      category: 'binary',
      reasonEn: 'EDA database, script, or archive (auto-skipped)',
      reasonTr: 'EDA veritabanı, betik veya arşiv (otomatik atlandı)',
    };
  }
  return null;
}

interface WebkitEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitEntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

/** Recursively collects files from a dropped folder or multi-file selection via webkitGetAsEntry. */
async function collectDroppedFiles(
  dataTransfer: DataTransfer
): Promise<Array<{ file: File; relPath: string }>> {
  const items = dataTransfer.items;
  const results: Array<{ file: File; relPath: string }> = [];
  const MAX_SCAN_FILES = 4000;

  if (items && items.length > 0 && typeof (items[0] as unknown as { webkitGetAsEntry?: () => WebkitEntryLike | null }).webkitGetAsEntry === 'function') {
    const readDirAll = (reader: { readEntries: (cb: (e: WebkitEntryLike[]) => void, err?: (e: unknown) => void) => void }) =>
      new Promise<WebkitEntryLike[]>((resolve) => {
        const acc: WebkitEntryLike[] = [];
        const pump = () => {
          reader.readEntries(
            (batch) => {
              if (!batch || batch.length === 0) resolve(acc);
              else {
                acc.push(...batch);
                if (acc.length > MAX_SCAN_FILES) resolve(acc);
                else pump();
              }
            },
            () => resolve(acc)
          );
        };
        pump();
      });

    const walk = async (entry: WebkitEntryLike, prefix: string, depth: number) => {
      if (results.length >= MAX_SCAN_FILES || depth > 8) return;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isFile && entry.file) {
        const f = await new Promise<File | null>((resolve) => {
          entry.file!(
            (file) => resolve(file),
            () => resolve(null)
          );
        });
        if (f) results.push({ file: f, relPath: rel });
      } else if (entry.isDirectory && entry.createReader) {
        // Skip known pure-documentation / binary cell-view directories early for instant scanning!
        if (/^(?:\.git|doc|docs|manual|pdf|manuals|pcell_skill|verilog|vhdl|oa_views)$/i.test(entry.name)) {
          return;
        }
        const children = await readDirAll(entry.createReader());
        for (const ch of children) {
          if (results.length >= MAX_SCAN_FILES) break;
          await walk(ch, rel, depth + 1);
        }
      }
    };

    const roots: WebkitEntryLike[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = (items[i] as unknown as { webkitGetAsEntry?: () => WebkitEntryLike | null }).webkitGetAsEntry?.();
      if (entry) roots.push(entry);
    }
    if (roots.length > 0) {
      for (const r of roots) await walk(r, '', 0);
      return results;
    }
  }

  for (const f of Array.from(dataTransfer.files || [])) {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    results.push({ file: f, relPath: rel });
  }
  return results;
}

interface TechFileModalProps {
  lang: Language;
  tech: TechFile;
  onApplyTech: (nextTech: TechFile) => void;
  onClose: () => void;
}

export const TechFileModal: React.FC<TechFileModalProps> = ({
  lang,
  tech,
  onApplyTech,
  onClose,
}) => {
  const [draft, setDraft] = useState<TechFile>(() =>
    normalizeTechFile(JSON.parse(JSON.stringify(tech)) as TechFile)
  );
  const [activeTab, setActiveTab] = useState<
    'layers' | 'drc' | 'models' | 'magic_raw'
  >('layers');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [intakeReport, setIntakeReport] = useState<PdkBundleIntakeReport | null>(null);
  const [showUsedFiles, setShowUsedFiles] = useState<boolean>(false);
  const [showSkippedFiles, setShowSkippedFiles] = useState<boolean>(false);
  const [pdkLoadProgress, setPdkLoadProgress] = useState<{
    pct: number;
    labelEn: string;
    labelTr: string;
  } | null>(null);
  const [newLayerName, setNewLayerName] = useState<string>('');
  const [newLayerGds, setNewLayerGds] = useState<string>('100');
  const [newLayerDt, setNewLayerDt] = useState<string>('0');
  const [newLayerRole, setNewLayerRole] = useState<TechLayerRole>('custom');
  const [newLayerColor, setNewLayerColor] = useState<string>('#38bdf8');
  const [newLayerRsh, setNewLayerRsh] = useState<string>('0');
  const [layerSearch, setLayerSearch] = useState<string>('');
  const [showAuxLayers, setShowAuxLayers] = useState<boolean>(false);
  const [activeSpiceFileIdx, setActiveSpiceFileIdx] = useState<number>(0);
  const [isDraggingPdk, setIsDraggingPdk] = useState<boolean>(false);

  const pdkReport = useMemo(() => inspectUserPdkDeck(draft), [draft]);

  const builtinSet = new Set<string>(LAYER_ORDER);

  const handlePresetChange = (presetId: string) => {
    const found = TECH_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setDraft(normalizeTechFile(JSON.parse(JSON.stringify(found)) as TechFile));
      setIntakeReport(null);
      setImportStatus(
        lang === 'en'
          ? `Loaded preset "${found.name}".`
          : `"${found.name}" şablonu yüklendi.`
      );
    }
  };

  const handleLayerField = (
    layerId: LayerId,
    field:
      | 'minWidthLambda'
      | 'minSpacingLambda'
      | 'areaCapAfPerUm2'
      | 'perimCapAfPerUm'
      | 'sheetResOhmPerSq'
      | 'gdsLayer'
      | 'gdsDatatype',
    value: number
  ) => {
    setDraft((prev) => ({
      ...prev,
      ...(field === 'minWidthLambda' || field === 'minSpacingLambda'
        ? { drcRuleSource: 'user-edited' as const }
        : {}),
      layers: {
        ...prev.layers,
        [layerId]: {
          ...getLayerDefSafe(prev, layerId),
          [field]: isNaN(value) ? 0 : value,
        },
      },
    }));
  };

  const handleAddCustomLayer = () => {
    const clean = newLayerName.trim();
    if (!clean) return;
    const gdsL = Math.max(0, Math.min(32767, parseInt(newLayerGds, 10) || 100));
    const gdsD = Math.max(0, Math.min(32767, parseInt(newLayerDt, 10) || 0));
    const rsh = Math.max(0, parseFloat(newLayerRsh) || 0);
    const idBase = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const customId =
      idBase && !draft.layers[idBase] ? idBase : `${idBase || 'layer'}_${gdsL}_${gdsD}`;
    const def = createCustomLayerDef({
      id: customId,
      enName: clean,
      trName: clean,
      pdkLayerName: clean,
      gdsLayer: gdsL,
      gdsDatatype: gdsD,
      color: newLayerColor,
      role: newLayerRole,
      tier:
        newLayerRole === 'res_marker' ||
        newLayerRole === 'cap_dielectric' ||
        newLayerRole === 'implant' ||
        newLayerRole === 'well'
          ? 'secondary'
          : 'custom',
      sheetResOhmPerSq: rsh,
      zOrder: 20 + Object.keys(draft.layers).length,
    });
    setDraft((prev) => ({
      ...prev,
      layers: { ...prev.layers, [def.id]: def },
    }));
    setNewLayerName('');
    setNewLayerGds(String(gdsL + 1));
    setImportStatus(
      lang === 'en'
        ? `Added custom PDK layer "${clean}" (GDS ${gdsL}/${gdsD}). Click "Apply Technology" to use it on the canvas.`
        : `"${clean}" özel PDK katmanı eklendi (GDS ${gdsL}/${gdsD}). Tuvalde kullanmak için "Teknolojiyi Uygula"ya basın.`
    );
  };

  const handleDeleteCustomLayer = (layerId: LayerId) => {
    if (builtinSet.has(layerId)) return;
    setDraft((prev) => {
      const next = { ...prev.layers };
      delete next[layerId];
      return { ...prev, layers: next };
    });
  };

  const ingestPdkEntries = async (entries: Array<{ file: File; relPath: string }>) => {
    if (entries.length === 0) return;

    const preSkipped: PdkIntakeSkippedEntry[] = [];
    const readableEntries: Array<{ file: File; relPath: string }> = [];
    for (const item of entries) {
      const skip = preFilterPdkFile(item.relPath, item.file.size || 0);
      if (skip) preSkipped.push(skip);
      else readableEntries.push(item);
    }

    const totalBytes = readableEntries.reduce((sum, f) => sum + (f.file.size || 0), 0);
    let completedBytes = 0;
    const showBar = totalBytes > 80_000 || entries.length > 3;

    try {
      if (showBar) {
        setPdkLoadProgress({
          pct: 6,
          labelEn: `Scanning ${entries.length} file(s) (${readableEntries.length} text candidates, ${preSkipped.length} binaries/docs auto-skipped)…`,
          labelTr: `${entries.length} dosya taranıyor (${readableEntries.length} metin adayı, ${preSkipped.length} ikili/doküman otomatik atlandı)…`,
        });
      }
      const readAll: Array<{ name: string; content: string }> = [];
      for (let i = 0; i < readableEntries.length; i++) {
        const { file, relPath } = readableEntries[i];
        const content = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onprogress = (ev) => {
            if (!showBar || !ev.lengthComputable || totalBytes <= 0) return;
            const pct = Math.min(76, 6 + Math.round(((completedBytes + ev.loaded) / totalBytes) * 70));
            setPdkLoadProgress({
              pct,
              labelEn: `Reading ${file.name} (${i + 1}/${readableEntries.length})…`,
              labelTr: `${file.name} okunuyor (${i + 1}/${readableEntries.length})…`,
            });
          };
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Failed reading ${file.name}`));
          reader.readAsText(file);
        });
        completedBytes += file.size || 0;
        readAll.push({ name: relPath || file.name, content });
      }
      if (showBar) {
        setPdkLoadProgress({
          pct: 84,
          labelEn: 'Auto-detecting PDK layers, DRC rules & SPICE / .scs models…',
          labelTr: 'PDK katmanları, DRC kuralları ve SPICE / .scs modelleri otomatik tanınıyor…',
        });
        await new Promise<void>((r) => window.requestAnimationFrame(() => r()));
      }
      const res = parseTechFileBundleDetailed(readAll, draft, preSkipped);
      setDraft(res.tech);
      setIntakeReport(res.intakeReport ?? null);
      setShowUsedFiles((res.intakeReport?.usedFiles.length ?? 0) <= 6);
      setShowSkippedFiles(false);
      setLayerSearch('');
      setShowAuxLayers(false);
      setActiveSpiceFileIdx(0);
      setImportStatus(lang === 'en' ? res.summaryEn : res.summaryTr);
      if (
        res.format === 'spice-model' ||
        (res.intakeReport &&
          res.intakeReport.usedFiles.length > 0 &&
          res.intakeReport.usedFiles.every((u) => u.role === 'spice'))
      ) {
        setActiveTab('models');
      }
    } catch (err) {
      setImportStatus(
        lang === 'en'
          ? `Error parsing PDK file(s): ${(err as Error).message}`
          : `Hata: PDK dosyası okunamadı (${(err as Error).message}).`
      );
    } finally {
      setPdkLoadProgress(null);
    }
  };

  const ingestPdkFileList = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList).map((file) => ({
      file,
      relPath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    }));
    await ingestPdkEntries(arr);
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void ingestPdkFileList(e.target.files);
    }
    e.target.value = '';
  };

  const handleRemoveSpiceDeckFile = (idx: number) => {
    setDraft((prev) => {
      const curList: PdkSpiceSourceFile[] =
        prev.spiceDeckFiles && prev.spiceDeckFiles.length > 0
          ? prev.spiceDeckFiles
          : prev.isCustom && prev.rawSpiceModels
          ? [{ path: normalizePdkVirtualPath(prev.prmFileName || 'user_pdk.lib'), content: prev.rawSpiceModels }]
          : [];
      const nextList = curList.filter((_, i) => i !== idx);
      if (nextList.length === 0) {
        return {
          ...prev,
          isCustom: false,
          spiceDeckFiles: undefined,
          rawSpiceModels: undefined,
          selectedSpiceCornerSection: undefined,
          selectedNmosModel: undefined,
          selectedPmosModel: undefined,
        };
      }
      const updated: TechFile = {
        ...prev,
        spiceDeckFiles: nextList,
        rawSpiceModels: nextList[0].content,
        prmFileName: nextList[0].path,
      };
      const rep = inspectUserPdkDeck(updated);
      return applySelectedPdkModelToTech(updated, {
        cornerSection:
          updated.selectedSpiceCornerSection &&
          rep.cornerSections.some(
            (s) => s.toLowerCase() === updated.selectedSpiceCornerSection!.toLowerCase()
          )
            ? updated.selectedSpiceCornerSection
            : rep.recommendedCorner,
        nmosModel:
          updated.selectedNmosModel &&
          rep.nmosModels.some((m) => m.name.toLowerCase() === updated.selectedNmosModel!.toLowerCase())
            ? updated.selectedNmosModel
            : rep.recommendedNmos,
        pmosModel:
          updated.selectedPmosModel &&
          rep.pmosModels.some((m) => m.name.toLowerCase() === updated.selectedPmosModel!.toLowerCase())
            ? updated.selectedPmosModel
            : rep.recommendedPmos,
      });
    });
    setActiveSpiceFileIdx((i) => Math.max(0, i - 1));
  };

  const handleClearCustomSpiceDeck = () => {
    const preset = TECH_PRESETS.find((p) => p.id === draft.id) || TECH_PRESETS[0];
    setDraft((prev) => ({
      ...prev,
      isCustom: false,
      spiceDeckFiles: undefined,
      rawSpiceModels: preset.rawSpiceModels,
      prmFileName: preset.prmFileName,
      selectedSpiceCornerSection: undefined,
      selectedNmosModel: undefined,
      selectedPmosModel: undefined,
      models: JSON.parse(JSON.stringify(preset.models)),
    }));
    setActiveSpiceFileIdx(0);
    setImportStatus(
      lang === 'en'
        ? 'Reverted SPICE models to calibrated built-in Open-PDK BSIM4.8.2.'
        : 'SPICE modelleri yerleşik kalibre Açık-PDK BSIM4.8.2 düzeyine döndürüldü.'
    );
  };

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Technology & PDK Rules Editor"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingPdk) setIsDraggingPdk(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingPdk(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingPdk(false);
        void collectDroppedFiles(e.dataTransfer).then((entries) => {
          if (entries.length > 0) void ingestPdkEntries(entries);
        });
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
    >
      <div className={`bg-slate-900 border rounded-xl shadow-2xl w-full max-w-4xl max-h-[94dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden text-slate-100 vlsi-safe-bottom ${isDraggingPdk ? 'border-sky-400' : 'border-slate-700'}`}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 bg-slate-800/80 border-b border-slate-700 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sliders className="w-5 h-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                {lang === 'en'
                  ? 'Technology & Pro PDK Manager (SPICE / .scs / .tf / .drf / .tlef / .lyp)'
                  : 'Teknoloji & Pro PDK Yöneticisi (SPICE / .scs / .tf / .drf / .tlef / .lyp)'}
              </h2>
              <p className="text-xs text-slate-400 truncate">
                {lang === 'en'
                  ? 'Lambda (λ) scaling, layer parasitics, DRC rules, and multi-file BSIM3/BSIM4 SPICE & .scs decks'
                  : 'Lambda (λ) ölçeği, katman parazitikleri, DRC kuralları ve çok dosyalı BSIM3/BSIM4 SPICE & .scs modelleri'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close' : 'Kapat'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Preset & Scale Bar */}
        <div className="px-4 sm:px-5 py-2.5 bg-slate-850 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-xs font-semibold text-slate-300">
              {lang === 'en' ? 'Preset:' : 'Şablon:'}
            </label>
            <select
              value={
                TECH_PRESETS.some((p) => p.id === draft.id) ? draft.id : 'custom'
              }
              onChange={(e) => handlePresetChange(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white max-w-[220px] sm:max-w-none"
            >
              {TECH_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              {!TECH_PRESETS.some((p) => p.id === draft.id) && (
                <option value="custom">{draft.name}</option>
              )}
            </select>

            <div className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700 rounded-lg px-2.5 py-1">
              <span className="text-xs text-slate-300 font-medium">
                {lang === 'en' ? '1λ (µm):' : '1λ (µm):'}
              </span>
              <input
                type="number"
                step="0.005"
                min="0.005"
                value={draft.lambdaUm}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    lambdaUm: Math.max(0.005, parseFloat(e.target.value) || 0.25),
                  })
                }
                className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-sky-400"
              />
              <span className="hidden sm:inline text-xs text-slate-400 tabular-nums">
                (Min L={(draft.lambdaUm * 2).toFixed(3)} µm)
              </span>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700 rounded-lg px-2.5 py-1">
              <span className="text-xs text-slate-300 font-medium">VDD:</span>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="15"
                value={draft.defaultVdd ?? 1.8}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaultVdd: Math.max(0.5, parseFloat(e.target.value) || 1.8),
                  })
                }
                className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-sky-400"
              />
              <span className="text-xs text-slate-400">V</span>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700 rounded-lg px-2.5 py-1">
              <span className="text-xs text-slate-300 font-medium">
                {lang === 'en' ? 'Metals:' : 'Metal:'}
              </span>
              <select
                value={draft.maxMetalLayers ?? 6}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    maxMetalLayers: parseInt(e.target.value, 10) || 6,
                  })
                }
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-sky-400"
              >
                {[2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}M
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <label
              data-testid="pdk-import-folder-label"
              className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-500/55 text-xs font-semibold text-emerald-300"
              title={
                lang === 'en'
                  ? 'Select an entire PDK folder — VLSI Studio auto-picks the right layer map, DRC rules & SPICE files!'
                  : 'Tüm PDK klasörünü seçin — VLSI Studio doğru katman haritası, DRC kuralları ve SPICE dosyalarını otomatik ayıklar!'
              }
            >
              <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {lang === 'en' ? 'Select PDK Folder' : 'PDK Klasörü Seç'}
              </span>
              <input
                type="file"
                multiple
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                data-testid="pdk-import-folder-input"
                onChange={handleFileImport}
                className="hidden"
              />
            </label>
            <label
              data-testid="pdk-import-multi-label"
              className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-sky-500/50 text-xs font-semibold text-sky-300"
            >
              <Upload className="w-3.5 h-3.5 text-sky-400" />
              <span>
                {lang === 'en'
                  ? 'Import Files'
                  : 'Dosya Seç'}
              </span>
              <input
                type="file"
                multiple
                data-testid="pdk-import-file-input"
                onChange={handleFileImport}
                className="hidden"
              />
            </label>
            {draft.rawSpiceModels && (
              <button
                onClick={() =>
                  downloadFile(
                    draft.prmFileName || 'sky130.prm',
                    draft.rawSpiceModels!
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-emerald-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span className="max-w-[130px] truncate">{draft.prmFileName || 'sky130.prm'}</span>
              </button>
            )}
            <button
              onClick={() =>
                downloadFile(
                  `${draft.id || 'scmos'}.tech`,
                  exportMagicTechFormat(draft, lang)
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>{lang === 'en' ? 'Export .tech' : '.tech İndir'}</span>
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-2 bg-emerald-950/45 border-b border-emerald-800/50 text-[11px] text-emerald-100/95 space-y-1 shrink-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
            <span className="font-bold text-emerald-300">
              {lang === 'en'
                ? 'Zero-config PDK Drop (Folder or Multi-File):'
                : 'Otomatik PDK Tanıma (Klasör veya Çoklu Dosya):'}
            </span>
            <span>
              {lang === 'en'
                ? 'Drag an entire PDK folder or Ctrl+A all files here — VLSI Studio automatically selects the right layer map, colors, DRC rules & SPICE models, skips binaries/docs, and tells you if anything is missing.'
                : 'Tüm PDK klasörünü sürükleyip bırakın veya Ctrl+A ile hepsini seçin — VLSI Studio doğru katman haritası, renkler, DRC kuralları ve SPICE modellerini otomatik seçer, gereksiz/ikili dosyaları eler ve eksikleri bildirir.'}
            </span>
          </div>
          <div className="text-[10.5px] text-emerald-200/80 font-mono">
            .tf / techfile · display.drf · stream.map · .cal / .drc / .rul · .tlef / .lef · .lyp · .tech · .lib / .mdl / .l / .scs
          </div>
        </div>

        {pdkLoadProgress && (
          <div
            data-testid="pdk-load-progress"
            className="px-4 sm:px-5 py-2 bg-slate-950 border-b border-slate-800 space-y-1.5 shrink-0"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-slate-200">
              <span className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                <span className="truncate font-medium">
                  {lang === 'en' ? pdkLoadProgress.labelEn : pdkLoadProgress.labelTr}
                </span>
              </span>
              <span className="font-mono font-bold text-emerald-300 tabular-nums shrink-0">
                {pdkLoadProgress.pct}%
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-[width] duration-150 ease-out rounded-full"
                style={{ width: `${Math.max(4, Math.min(100, pdkLoadProgress.pct))}%` }}
              />
            </div>
          </div>
        )}

        {intakeReport ? (
          <div
            data-testid="pdk-intake-report"
            className="px-4 sm:px-5 py-2.5 bg-slate-950/90 border-b border-slate-800 space-y-2 text-[11px] shrink-0 max-h-[220px] overflow-y-auto"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/40 text-sky-200 font-bold text-[10.5px]">
                  {lang === 'en' ? intakeReport.ecosystemLabelEn : intakeReport.ecosystemLabelTr}
                </span>
                <span className="text-slate-400 font-mono text-[10px]">
                  {lang === 'en'
                    ? `${intakeReport.totalInputFiles} scanned → ${intakeReport.usedFiles.length} used · ${intakeReport.skippedFiles.length} skipped`
                    : `${intakeReport.totalInputFiles} tarandı → ${intakeReport.usedFiles.length} kullanıldı · ${intakeReport.skippedFiles.length} atlandı`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-semibold">
                <span
                  className={`px-1.5 py-0.5 rounded border ${
                    intakeReport.ready.layers
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  }`}
                >
                  {intakeReport.ready.layers ? '✓' : '!'} {lang === 'en' ? 'Layers' : 'Katman'}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border ${
                    intakeReport.ready.colors
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                >
                  {intakeReport.ready.colors ? '✓' : '·'} {lang === 'en' ? 'Colors' : 'Renk'}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border ${
                    intakeReport.ready.drc
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                  }`}
                >
                  {intakeReport.ready.drc
                    ? lang === 'en'
                      ? '✓ Foundry DRC'
                      : '✓ Dökümhane DRC'
                    : lang === 'en'
                    ? '~ Generic λ DRC'
                    : '~ Genel λ DRC'}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border ${
                    intakeReport.ready.spice
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  }`}
                >
                  {intakeReport.ready.spice
                    ? '✓ SPICE'
                    : lang === 'en'
                    ? '~ Built-in SPICE'
                    : '~ Yerleşik SPICE'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {intakeReport.usedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowUsedFiles((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-emerald-200 hover:bg-emerald-900/60 text-[10.5px] font-semibold cursor-pointer"
                >
                  {showUsedFiles ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  <span>
                    {lang === 'en'
                      ? `Accepted & Used (${intakeReport.usedFiles.length})`
                      : `Kabul Edilen & Kullanılan (${intakeReport.usedFiles.length})`}
                  </span>
                </button>
              )}
              {intakeReport.skippedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSkippedFiles((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-[10.5px] font-semibold cursor-pointer"
                >
                  {showSkippedFiles ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  <span>
                    {lang === 'en'
                      ? `Auto-Skipped / Not Needed (${intakeReport.skippedFiles.length})`
                      : `Otomatik Elenen / Gereksiz (${intakeReport.skippedFiles.length})`}
                  </span>
                </button>
              )}
            </div>

            {showUsedFiles && intakeReport.usedFiles.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-0.5">
                {intakeReport.usedFiles.slice(0, 24).map((uf, i) => (
                  <div
                    key={`${uf.name}-${i}`}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-emerald-950/35 border border-emerald-800/40 text-[10.5px]"
                  >
                    <span className="truncate font-mono text-emerald-200" title={uf.name}>
                      ✓ {uf.name.split(/[/\\]/).pop()}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0 truncate max-w-[165px]">
                      {uf.formatLabel} · {lang === 'en' ? uf.detailEn : uf.detailTr}
                    </span>
                  </div>
                ))}
                {intakeReport.usedFiles.length > 24 && (
                  <div className="text-[10px] text-slate-400 px-2 py-0.5">
                    +{intakeReport.usedFiles.length - 24} {lang === 'en' ? 'more model/config files' : 'dosya daha'}
                  </div>
                )}
              </div>
            )}

            {showSkippedFiles && intakeReport.skippedFiles.length > 0 && (
              <div className="space-y-1 pt-0.5">
                {intakeReport.skippedFiles.slice(0, 20).map((sf, i) => (
                  <div
                    key={`${sf.name}-${i}`}
                    className="flex items-center justify-between gap-2 px-2 py-0.5 rounded bg-slate-900/90 border border-slate-800 text-[10px]"
                  >
                    <span className="truncate font-mono text-slate-400" title={sf.name}>
                      × {sf.name.split(/[/\\]/).pop()}
                    </span>
                    <span className="text-slate-500 shrink-0 truncate max-w-[260px]">
                      {lang === 'en' ? sf.reasonEn : sf.reasonTr}
                    </span>
                  </div>
                ))}
                {intakeReport.skippedFiles.length > 20 && (
                  <div className="text-[10px] text-slate-500 px-2">
                    +{intakeReport.skippedFiles.length - 20}{' '}
                    {lang === 'en' ? 'more auto-skipped files' : 'otomatik atlanan dosya daha'}
                  </div>
                )}
              </div>
            )}

            {intakeReport.guidance.length > 0 && (
              <div className="space-y-1 pt-0.5">
                {intakeReport.guidance.map((g, idx) => (
                  <div
                    key={`${g.code}-${idx}`}
                    className={`flex items-start gap-1.5 px-2 py-1 rounded border text-[10.5px] leading-snug ${
                      g.severity === 'warning'
                        ? 'bg-amber-950/45 border-amber-700/50 text-amber-200'
                        : 'bg-sky-950/40 border-sky-800/50 text-sky-200'
                    }`}
                  >
                    {g.severity === 'warning' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                    )}
                    <span>{lang === 'en' ? g.msgEn : g.msgTr}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {importStatus && (
              <div
                data-testid="pdk-import-status"
                className="px-4 sm:px-5 py-1.5 bg-sky-950/60 border-b border-sky-800/60 text-xs text-sky-300 shrink-0"
              >
                {importStatus}
              </div>
            )}
            {draft.isCustom &&
              !draft.rawSpiceModels &&
              !(draft.spiceDeckFiles && draft.spiceDeckFiles.length > 0) && (
                <div className="px-4 sm:px-5 py-1.5 bg-amber-950/45 border-b border-amber-700/50 text-[11px] text-amber-200 shrink-0">
                  {lang === 'en'
                    ? 'Tip: Layer stack loaded, no SPICE model files yet — drop .lib/.mdl, .l, or .scs files for foundry transistor simulation (otherwise calibrated BSIM4.8.2 is used).'
                    : 'İpucu: Katman haritası yüklendi, henüz SPICE model dosyası yok — gerçek transistör simülasyonu için .lib/.mdl, .l veya .scs dosyalarını da bırakabilirsiniz (eklemezseniz yerleşik BSIM4.8.2 kullanılır).'}
                </div>
              )}
          </>
        )}

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-950/60 px-4 sm:px-5 gap-1 overflow-x-auto shrink-0">
          <button
            onClick={() => setActiveTab('layers')}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'layers'
                ? 'border-sky-400 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            {lang === 'en'
              ? 'Layer Parameters & Parasitics'
              : 'Katman Parametreleri & Parazitikler'}
          </button>
          <button
            onClick={() => setActiveTab('drc')}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'drc'
                ? 'border-sky-400 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            {lang === 'en' ? 'DRC Design Rules (λ)' : 'DRC Tasarım Kuralları (λ)'}
          </button>
          <button
            data-testid="pdk-tab-models"
            onClick={() => setActiveTab('models')}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'models'
                ? 'border-sky-400 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>
              {lang === 'en'
                ? 'SPICE / .scs Models'
                : 'SPICE / .scs Modelleri'}
            </span>
            {pdkReport.hasCustomDeck && (
              <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-mono tabular-nums text-emerald-300">
                {pdkReport.files.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('magic_raw')}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'magic_raw'
                ? 'border-sky-400 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            <FileCode className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Tech Deck (.tech)' : 'Teknoloji (.tech)'}</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'layers' && (
            <div className="space-y-4">
              {(() => {
                const priIds = getPrimaryLayersForTech(draft);
                const secIds = getSecondaryLayersForTech(draft);
                const terIds = getTertiaryAndCustomLayersForTech(draft);
                const auxIds = getAuxiliaryLayersForTech(draft);
                const q = layerSearch.trim().toLowerCase();
                const matchesQuery = (lid: LayerId): boolean => {
                  if (!q) return true;
                  const l = getLayerDefSafe(draft, lid);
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
                };

                const groups: Array<{
                  key: string;
                  en: string;
                  tr: string;
                  ids: LayerId[];
                  totalCount: number;
                }> = [
                  {
                    key: 'primary',
                    en: 'Tier 1 · Core CMOS Routing & Active',
                    tr: '1. Kademe · Temel CMOS ve Metal Katmanları',
                    ids: priIds.filter(matchesQuery),
                    totalCount: priIds.length,
                  },
                  {
                    key: 'secondary',
                    en: 'Tier 2 · Device, Implant & Analog Masks',
                    tr: '2. Kademe · Cihaz, İmplant & Analog Maskeleri',
                    ids: secIds.filter(matchesQuery),
                    totalCount: secIds.length,
                  },
                  {
                    key: 'tertiary',
                    en: 'Tier 3 · Packaging, Sign-Off & Custom Drawing Layers',
                    tr: '3. Kademe · Paketleme, Sign-Off & Özel Çizim Katmanları',
                    ids: terIds.filter(matchesQuery),
                    totalCount: terIds.length,
                  },
                ];
                if (auxIds.length > 0 && (showAuxLayers || q.length > 0)) {
                  groups.push({
                    key: 'auxiliary',
                    en: 'Tier 4 · Auxiliary Foundry Layers (.pin / .label / .fill / .obs)',
                    tr: '4. Kademe · Yardımcı Dökümhane Katmanları (.pin / .label / .fill / .obs)',
                    ids: auxIds.filter(matchesQuery),
                    totalCount: auxIds.length,
                  });
                }

                const totalLayerCount =
                  priIds.length + secIds.length + terIds.length + auxIds.length;

                return (
                  <>
                    {/* Search & Auxiliary Filter Bar */}
                    <div className="flex items-center justify-between gap-2 flex-wrap bg-slate-800/45 border border-slate-700/70 rounded-xl px-3 py-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={layerSearch}
                          onChange={(e) => setLayerSearch(e.target.value)}
                          placeholder={
                            lang === 'en'
                              ? `Search ${totalLayerCount} layers by name, PDK mask, or GDS (e.g. TopMetal2, li1, 134/0)...`
                              : `${totalLayerCount} katman içinde ad, PDK maskesi veya GDS (örn. TopMetal2, 134/0) ara...`
                          }
                          className="w-full bg-slate-900/90 border border-slate-700 rounded-lg pl-8 pr-7 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                        />
                        {layerSearch && (
                          <button
                            type="button"
                            onClick={() => setLayerSearch('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="font-mono text-slate-400">
                          {lang === 'en'
                            ? `${priIds.length + secIds.length + terIds.length} drawing`
                            : `${priIds.length + secIds.length + terIds.length} çizim`}
                          {auxIds.length > 0 ? ` + ${auxIds.length} aux` : ''}
                        </span>
                        {auxIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowAuxLayers((v) => !v)}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                              showAuxLayers
                                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                                : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            {showAuxLayers
                              ? lang === 'en'
                                ? `Hide Aux (${auxIds.length})`
                                : `Yardımcıları Gizle (${auxIds.length})`
                              : lang === 'en'
                              ? `Show Aux (.pin/.lbl/.fill: ${auxIds.length})`
                              : `Yardımcıları Göster (${auxIds.length})`}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-700 text-slate-400">
                            <th className="py-2 px-2">
                              {lang === 'en' ? 'Layer & PDK Mask' : 'Katman & PDK Maskesi'}
                            </th>
                            <th className="py-2 px-2">
                              {lang === 'en' ? 'GDS (L / DT)' : 'GDS (K / DT)'}
                            </th>
                            <th className="py-2 px-2">
                              {lang === 'en' ? 'Min W (λ)' : 'Min G (λ)'}
                            </th>
                            <th className="py-2 px-2">
                              {lang === 'en' ? 'Min S (λ)' : 'Min B (λ)'}
                            </th>
                            <th className="py-2 px-2">
                              {lang === 'en' ? 'C_area (aF/µm²)' : 'C_alan (aF/µm²)'}
                            </th>
                            <th className="py-2 px-2">
                              {lang === 'en' ? 'C_perim (aF/µm)' : 'C_çevre (aF/µm)'}
                            </th>
                            <th className="py-2 px-2">
                              {lang === 'en' ? 'R_sh (Ω/□)' : 'R_sh (Ω/□)'}
                            </th>
                            <th className="py-2 px-1 w-7" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {groups
                            .filter((g) => g.ids.length > 0)
                            .map((grp) => (
                              <React.Fragment key={grp.key}>
                                <tr className="bg-slate-800/70">
                                  <td
                                    colSpan={8}
                                    className="py-1.5 px-2.5 text-[10.5px] font-bold uppercase tracking-wider text-sky-300"
                                  >
                                    {lang === 'en' ? grp.en : grp.tr} ({grp.ids.length}
                                    {q ? ` / ${grp.totalCount}` : ''})
                                  </td>
                                </tr>
                                {grp.ids.map((lid) => {
                                  const l = getLayerDefSafe(draft, lid);
                                  const isCustom = !builtinSet.has(lid);
                                  return (
                                    <tr key={lid} className="hover:bg-slate-800/40">
                                      <td className="py-1.5 px-2">
                                        <div className="flex items-center gap-2 font-medium">
                                          <span
                                            className="w-3.5 h-3.5 rounded inline-block border shrink-0"
                                            style={{
                                              backgroundColor: l.color,
                                              borderColor: l.borderColor,
                                            }}
                                          />
                                          <div className="min-w-0">
                                            <div className="truncate">
                                              {getLayerDisplayName(l, lang)}
                                            </div>
                                            {l.pdkLayerName && (
                                              <div className="text-[10px] font-mono text-slate-400 truncate">
                                                {l.pdkLayerName}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      </td>
                                      <td className="py-1.5 px-2">
                                        <div className="flex items-center gap-1 font-mono">
                                          <input
                                            type="number"
                                            value={l.gdsLayer ?? 0}
                                            onChange={(e) =>
                                              handleLayerField(
                                                lid,
                                                'gdsLayer',
                                                parseInt(e.target.value, 10)
                                              )
                                            }
                                            className="w-12 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[11px]"
                                          />
                                          <span className="text-slate-500">/</span>
                                          <input
                                            type="number"
                                            value={l.gdsDatatype ?? 0}
                                            onChange={(e) =>
                                              handleLayerField(
                                                lid,
                                                'gdsDatatype',
                                                parseInt(e.target.value, 10)
                                              )
                                            }
                                            className="w-10 bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-[11px]"
                                          />
                                        </div>
                                      </td>
                                      <td className="py-1.5 px-2">
                                        <input
                                          type="number"
                                          value={l.minWidthLambda}
                                          onChange={(e) =>
                                            handleLayerField(
                                              lid,
                                              'minWidthLambda',
                                              parseFloat(e.target.value)
                                            )
                                          }
                                          className="w-14 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 font-mono"
                                        />
                                      </td>
                                      <td className="py-1.5 px-2">
                                        <input
                                          type="number"
                                          value={l.minSpacingLambda}
                                          onChange={(e) =>
                                            handleLayerField(
                                              lid,
                                              'minSpacingLambda',
                                              parseFloat(e.target.value)
                                            )
                                          }
                                          className="w-14 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 font-mono"
                                        />
                                      </td>
                                      <td className="py-1.5 px-2">
                                        <input
                                          type="number"
                                          value={l.areaCapAfPerUm2}
                                          onChange={(e) =>
                                            handleLayerField(
                                              lid,
                                              'areaCapAfPerUm2',
                                              parseFloat(e.target.value)
                                            )
                                          }
                                          className="w-16 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 font-mono"
                                        />
                                      </td>
                                      <td className="py-1.5 px-2">
                                        <input
                                          type="number"
                                          value={l.perimCapAfPerUm}
                                          onChange={(e) =>
                                            handleLayerField(
                                              lid,
                                              'perimCapAfPerUm',
                                              parseFloat(e.target.value)
                                            )
                                          }
                                          className="w-16 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 font-mono"
                                        />
                                      </td>
                                      <td className="py-1.5 px-2">
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={l.sheetResOhmPerSq}
                                          onChange={(e) =>
                                            handleLayerField(
                                              lid,
                                              'sheetResOhmPerSq',
                                              parseFloat(e.target.value)
                                            )
                                          }
                                          className="w-16 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 font-mono"
                                        />
                                      </td>
                                      <td className="py-1.5 px-1 text-right">
                                        {isCustom && (
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteCustomLayer(lid)}
                                            title={
                                              lang === 'en'
                                                ? 'Remove Custom Layer'
                                                : 'Özel Katmanı Sil'
                                            }
                                            className="p-1 rounded text-rose-400 hover:bg-rose-500/20"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </React.Fragment>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}

              {/* Add Custom Pro PDK Layer Bar */}
              <div className="p-3 rounded-xl bg-slate-800/55 border border-slate-700/80 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-[11px] font-bold text-sky-300 flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'en'
                        ? 'Add Custom PDK Mask Layer (or Upload a KLayout .lyp File Above)'
                        : 'Özel PDK Maske Katmanı Ekle (veya Yukarıdan KLayout .lyp Yükle)'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <input
                    type="text"
                    value={newLayerName}
                    onChange={(e) => setNewLayerName(e.target.value)}
                    placeholder={lang === 'en' ? 'Layer name (e.g. TopMetal2, BJT_Col, ESD)' : 'Katman adı (örn. TopMetal2, ESD)'}
                    className="flex-1 min-w-[170px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <div className="flex items-center gap-1 font-mono text-[11px]">
                    <span className="text-slate-400">GDS</span>
                    <input
                      type="number"
                      value={newLayerGds}
                      onChange={(e) => setNewLayerGds(e.target.value)}
                      className="w-14 bg-slate-900 border border-slate-700 rounded-lg px-1.5 py-1.5"
                      title="GDS Layer"
                    />
                    <span className="text-slate-500">/</span>
                    <input
                      type="number"
                      value={newLayerDt}
                      onChange={(e) => setNewLayerDt(e.target.value)}
                      className="w-12 bg-slate-900 border border-slate-700 rounded-lg px-1.5 py-1.5"
                      title="GDS Datatype"
                    />
                  </div>
                  <select
                    value={newLayerRole}
                    onChange={(e) => setNewLayerRole(e.target.value as TechLayerRole)}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                  >
                    <option value="custom">{lang === 'en' ? 'Custom Mask' : 'Özel Maske'}</option>
                    <option value="implant">{lang === 'en' ? 'Implant / Well' : 'İmplant / Kuyu'}</option>
                    <option value="res_marker">{lang === 'en' ? 'Resistor Mask' : 'Direnç Maskesi'}</option>
                    <option value="cap_dielectric">{lang === 'en' ? 'Cap Dielectric' : 'Kapasitör Dielektrik'}</option>
                    <option value="metal">{lang === 'en' ? 'Extra Metal' : 'Ek Metal'}</option>
                    <option value="via">{lang === 'en' ? 'Extra Via' : 'Ek Via'}</option>
                    <option value="boundary">{lang === 'en' ? 'Boundary / Marker' : 'Sınır / İşaretçi'}</option>
                  </select>
                  <input
                    type="number"
                    step="1"
                    value={newLayerRsh}
                    onChange={(e) => setNewLayerRsh(e.target.value)}
                    placeholder="Ω/□"
                    title="Sheet Resistance (Ω/□)"
                    className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 font-mono text-[11px]"
                  />
                  <input
                    type="color"
                    value={newLayerColor}
                    onChange={(e) => setNewLayerColor(e.target.value)}
                    className="w-8 h-8 rounded cursor-pointer bg-transparent border border-slate-700"
                    title={lang === 'en' ? 'Layer Color' : 'Katman Rengi'}
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomLayer}
                    disabled={!newLayerName.trim()}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Add Layer' : 'Katman Ekle'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'drc' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-slate-800/50 border border-slate-700/80 rounded-lg p-4 space-y-3">
                <h3 className="font-bold text-sky-400">
                  {lang === 'en'
                    ? 'Gate & Diffusion Rules (λ)'
                    : 'Kapı ve Difüzyon Kuralları (λ)'}
                </h3>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'Poly Gate Overhang beyond Diffusion (λ):'
                      : 'Poly Kapı Difüzyondan Taşma (Gate Overhang):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.polyOverhangDiffLambda}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          polyOverhangDiffLambda:
                            parseFloat(e.target.value) || 2,
                        },
                      })
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'Source/Drain Diffusion Extension (λ):'
                      : 'Source/Drain Difüzyon Uzantısı (Diff Extension):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.diffOverhangPolyLambda}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          diffOverhangPolyLambda:
                            parseFloat(e.target.value) || 3,
                        },
                      })
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'N+ Diffusion to P+ Diffusion Spacing (λ):'
                      : 'N+ Difüzyon ile P+ Difüzyon Arası Mesafe (λ):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.ndiffToPdiffSpacingLambda}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          ndiffToPdiffSpacingLambda:
                            parseFloat(e.target.value) || 4,
                        },
                      })
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'Field Poly to Diffusion Spacing (λ):'
                      : 'Alan Poly ile Difüzyon Arası Mesafe (λ):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.polyToDiffSpacingLambda}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          polyToDiffSpacingLambda:
                            parseFloat(e.target.value) || 1,
                        },
                      })
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
              </div>

              <div className="bg-slate-800/50 border border-slate-700/80 rounded-lg p-4 space-y-3">
                <h3 className="font-bold text-emerald-400">
                  {lang === 'en'
                    ? 'N-Well & Contact Enclosure Rules (λ)'
                    : 'N-Well (Kuyu) ve Kontak Kuşatma Kuralları (λ)'}
                </h3>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'N-Well Enclosure of P+ Diffusion (λ):'
                      : 'N-Well P-Diff Kuşatma (Surrounding Enclosure):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.nwellEnclosurePdiffLambda}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          nwellEnclosurePdiffLambda:
                            parseFloat(e.target.value) || 6,
                        },
                      })
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'N-Well to Outside N+ Diffusion Spacing (λ):'
                      : 'N-Well ile Dış N+ Difüzyon Arası Mesafe (λ):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.nwellSpacingNdiffLambda}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          nwellSpacingNdiffLambda:
                            parseFloat(e.target.value) || 5,
                        },
                      })
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'Minimum Contact Cut Size (λ):'
                      : 'Kontak (Contact Cut) Minimum Boyutu (λ):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.contactMinSizeLambda}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          contactMinSizeLambda: parseFloat(e.target.value) || 2,
                        },
                      })
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span>
                    {lang === 'en'
                      ? 'Diffusion / Metal 1 Enclosure of Contact (λ):'
                      : 'Difüzyon / Metal 1 Kontak Kuşatma Payı (λ):'}
                  </span>
                  <input
                    type="number"
                    value={draft.drcRules.contactEnclosureDiffLambda}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value) || 1;
                      setDraft({
                        ...draft,
                        drcRules: {
                          ...draft.drcRules,
                          contactEnclosureDiffLambda: val,
                          contactEnclosureMetal1Lambda: val,
                        },
                      });
                    }}
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'models' && (
            <div className="space-y-4 text-xs">
              {/* Pro Multi-File PDK Compatibility Diagnostics, Device Variant & Corner Pickers */}
              <div
                data-testid="pdk-diagnostics-card"
                className="bg-slate-800/50 border border-slate-700 rounded-lg p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    {pdkReport.hasCustomDeck ? (
                      pdkReport.status === 'ready' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      )
                    ) : (
                      <Cpu className="w-4 h-4 text-sky-400 shrink-0" />
                    )}
                    <span className="font-bold text-slate-100">
                      {pdkReport.hasCustomDeck
                        ? lang === 'en'
                          ? 'Pro Custom SPICE / .scs PDK Bundle'
                          : 'Özel Çok Dosyalı SPICE / .scs PDK Paketi'
                        : lang === 'en'
                        ? 'Built-In Calibrated BSIM4.8.2 (Drop or Import .lib / .l / .inc / .scs)'
                        : 'Yerleşik Kalibre BSIM4.8.2 (.lib / .l / .inc / .scs Yükleyebilirsiniz)'}
                    </span>
                    {pdkReport.hasCustomDeck && (
                      <span
                        data-testid="pdk-compat-status"
                        className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold border ${
                          pdkReport.status === 'ready'
                            ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-300'
                            : pdkReport.status === 'partial'
                            ? 'bg-amber-950/70 border-amber-700/70 text-amber-300'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        {pdkReport.status === 'ready'
                          ? lang === 'en'
                            ? 'READY · ngspice-46 HSA'
                            : 'HAZIR · ngspice-46 HSA'
                          : pdkReport.status === 'partial'
                          ? lang === 'en'
                            ? 'PARTIAL · Check Warnings'
                            : 'KISMİ · Uyarıları Kontrol Et'
                          : lang === 'en'
                          ? 'FALLBACK · Calibrated BSIM4'
                          : 'YEDEK · Kalibre BSIM4'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-semibold text-sky-300">
                      <Plus className="w-3.5 h-3.5 text-sky-400" />
                      <span>
                        {lang === 'en' ? 'Add .lib / .l / .inc / .scs' : '.lib / .l / .inc / .scs Ekle'}
                      </span>
                      <input
                        type="file"
                        multiple
                        onChange={handleFileImport}
                        className="hidden"
                      />
                    </label>
                    {pdkReport.hasCustomDeck && (
                      <button
                        type="button"
                        data-testid="pdk-clear-custom-deck"
                        onClick={handleClearCustomSpiceDeck}
                        className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-medium text-slate-300 cursor-pointer"
                      >
                        {lang === 'en' ? 'Reset to Built-In' : 'Yerleşiğe Dön'}
                      </button>
                    )}
                  </div>
                </div>

                {pdkReport.hasCustomDeck ? (
                  <>
                    {/* Mounted File Tabs Strip */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {pdkReport.files.map((f, idx) => (
                        <div
                          key={f.path}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-mono transition ${
                            idx === Math.min(activeSpiceFileIdx, pdkReport.files.length - 1)
                              ? 'bg-slate-900 border-sky-500/70 text-white'
                              : 'bg-slate-900/50 border-slate-700/80 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveSpiceFileIdx(idx)}
                            className="inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <span>{f.path}</span>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {f.format === 'spectre'
                                ? 'SCS→SPICE'
                                : f.format === 'encrypted'
                                ? 'ENC'
                                : `${f.sizeKb}KB`}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${f.path}`}
                            onClick={() => handleRemoveSpiceDeckFile(idx)}
                            className="text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Interactive Corner, NMOS & PMOS Device Variant Pickers */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-slate-300">
                          {lang === 'en'
                            ? `Corner Section (${pdkReport.cornerSections.length})`
                            : `Köşe Bölümü (${pdkReport.cornerSections.length})`}
                        </span>
                        <select
                          data-testid="pdk-corner-select"
                          value={
                            draft.selectedSpiceCornerSection ||
                            pdkReport.recommendedCorner ||
                            ''
                          }
                          disabled={pdkReport.cornerSections.length === 0}
                          onChange={(e) =>
                            setDraft((prev) =>
                              applySelectedPdkModelToTech(prev, {
                                cornerSection: e.target.value,
                              })
                            )
                          }
                          className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-xs font-mono text-white disabled:opacity-50"
                        >
                          {pdkReport.cornerSections.length === 0 ? (
                            <option value="">
                              {lang === 'en' ? 'Flat deck (no .lib sections)' : 'Düz dosya (.lib bölümü yok)'}
                            </option>
                          ) : (
                            pdkReport.cornerSections.map((sec) => (
                              <option key={sec} value={sec}>
                                {sec}
                              </option>
                            ))
                          )}
                        </select>
                      </label>

                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-slate-300">
                          {lang === 'en'
                            ? `Active NMOS Device (${pdkReport.nmosModels.length})`
                            : `Aktif NMOS Aygıtı (${pdkReport.nmosModels.length})`}
                        </span>
                        <select
                          data-testid="pdk-nmos-select"
                          value={
                            draft.selectedNmosModel ||
                            pdkReport.recommendedNmos ||
                            ''
                          }
                          disabled={pdkReport.nmosModels.length === 0}
                          onChange={(e) =>
                            setDraft((prev) =>
                              applySelectedPdkModelToTech(prev, {
                                nmosModel: e.target.value,
                              })
                            )
                          }
                          className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-xs font-mono text-emerald-300 disabled:opacity-50"
                        >
                          {pdkReport.nmosModels.length === 0 ? (
                            <option value="">
                              {lang === 'en' ? 'Fallback BSIM4 NMOS' : 'Yedek BSIM4 NMOS'}
                            </option>
                          ) : (
                            pdkReport.nmosModels.map((m) => (
                              <option key={m.name} value={m.name}>
                                {m.name} ({m.kind === 'subckt' ? 'subckt' : `L${m.level}`}
                                {m.vth0 !== undefined ? ` · Vth=${m.vth0}V` : ''}
                                {m.binCount > 1 ? ` · ${m.binCount} bins` : ''})
                              </option>
                            ))
                          )}
                        </select>
                      </label>

                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-slate-300">
                          {lang === 'en'
                            ? `Active PMOS Device (${pdkReport.pmosModels.length})`
                            : `Aktif PMOS Aygıtı (${pdkReport.pmosModels.length})`}
                        </span>
                        <select
                          data-testid="pdk-pmos-select"
                          value={
                            draft.selectedPmosModel ||
                            pdkReport.recommendedPmos ||
                            ''
                          }
                          disabled={pdkReport.pmosModels.length === 0}
                          onChange={(e) =>
                            setDraft((prev) =>
                              applySelectedPdkModelToTech(prev, {
                                pmosModel: e.target.value,
                              })
                            )
                          }
                          className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-xs font-mono text-amber-300 disabled:opacity-50"
                        >
                          {pdkReport.pmosModels.length === 0 ? (
                            <option value="">
                              {lang === 'en' ? 'Fallback BSIM4 PMOS' : 'Yedek BSIM4 PMOS'}
                            </option>
                          ) : (
                            pdkReport.pmosModels.map((m) => (
                              <option key={m.name} value={m.name}>
                                {m.name} ({m.kind === 'subckt' ? 'subckt' : `L${m.level}`}
                                {m.vth0 !== undefined ? ` · Vth=${m.vth0}V` : ''}
                                {m.binCount > 1 ? ` · ${m.binCount} bins` : ''})
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                    </div>

                    {/* Diagnostic Warnings: Missing Includes, Encrypted Files, OSDI/PSP103, Scale Guard */}
                    {(pdkReport.missingIncludes.length > 0 ||
                      pdkReport.encryptedFiles.length > 0 ||
                      pdkReport.unsupportedPrimitives.length > 0 ||
                      pdkReport.hadScaleOption) && (
                      <div className="space-y-1.5 pt-1 text-[11px]">
                        {pdkReport.missingIncludes.length > 0 && (
                          <div
                            data-testid="pdk-missing-includes"
                            className="px-2.5 py-1.5 rounded-md bg-amber-950/60 border border-amber-700/60 text-amber-200 font-mono"
                          >
                            {lang === 'en'
                              ? `Missing referenced include(s): ${pdkReport.missingIncludes.join(', ')} — click "+ Add .lib / .l / .inc / .scs" to mount them.`
                              : `Eksik harici include dosyaları: ${pdkReport.missingIncludes.join(', ')} — eklemek için "+ .lib / .l / .inc / .scs Ekle"ye tıklayın.`}
                          </div>
                        )}
                        {pdkReport.encryptedFiles.length > 0 && (
                          <div className="px-2.5 py-1.5 rounded-md bg-rose-950/60 border border-rose-700/60 text-rose-200">
                            {lang === 'en'
                              ? `Encrypted file(s) cannot be decrypted by open-source ngspice: ${pdkReport.encryptedFiles.join(', ')}.`
                              : `Şifreli dosyalar açık kaynak ngspice tarafından açılamaz: ${pdkReport.encryptedFiles.join(', ')}.`}
                          </div>
                        )}
                        {pdkReport.unsupportedPrimitives.length > 0 && (
                          <div className="px-2.5 py-1.5 rounded-md bg-amber-950/50 border border-amber-700/50 text-amber-200">
                            {lang === 'en'
                              ? `Unsupported external primitives detected (${pdkReport.unsupportedPrimitives.join(', ')}) — standard BSIM3v3/BSIM4 models in the bundle still run natively.`
                              : `Desteklenmeyen harici primitifler algılandı (${pdkReport.unsupportedPrimitives.join(', ')}) — paketteki standart BSIM3v3/BSIM4 modeller doğal olarak çalışır.`}
                          </div>
                        )}
                        {pdkReport.hadScaleOption && (
                          <div className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-300">
                            {lang === 'en'
                              ? 'Detected `.option scale=1e-6` — automatically neutralized for SI-unit instance W/L with micron bin bounds preserved.'
                              : '`.option scale=1e-6` algılandı — SI birimli W/L örnekleriyle çakışmaması için otomatik normalize edildi (mikron bin sınırları korundu).'}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    {lang === 'en'
                      ? 'Supports single or multi-file SPICE (.lib, .l, .inc, .mod, .sp, .prm) and .scs model decks with nested `.lib`/`.include` trees, BSIM3v3 (LEVEL=49), BSIM4 (LEVEL=54), binned models, and `.subckt` wrappers.'
                      : 'Tekli veya çok dosyalı SPICE (.lib, .l, .inc, .mod, .sp, .prm) ve .scs model paketlerini, iç içe `.lib`/`.include` zincirlerini, BSIM3v3 (LEVEL=49), BSIM4 (LEVEL=54), binned modelleri ve `.subckt` sarmalayıcılarını destekler.'}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(['nmos', 'pmos'] as const).map((mKey) => {
                  const m = draft.models[mKey];
                  return (
                    <div
                      key={mKey}
                      className="bg-slate-800/50 border border-slate-700 rounded-lg p-4 space-y-2.5"
                    >
                      <h3 className="font-bold text-sm text-amber-400">
                        {mKey.toUpperCase()} SPICE Model (.MODEL {m.modelName} LEVEL={m.level})
                      </h3>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-1">
                          <span className="text-slate-400">
                            {lang === 'en' ? 'Model Name:' : 'Model Adı:'}
                          </span>
                          <input
                            type="text"
                            value={m.modelName}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                models: {
                                  ...draft.models,
                                  [mKey]: { ...m, modelName: e.target.value },
                                },
                              })
                            }
                            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-slate-400">VTH0 / VTO (V):</span>
                          <input
                            type="number"
                            step="0.01"
                            value={m.vto}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                models: {
                                  ...draft.models,
                                  [mKey]: {
                                    ...m,
                                    vto: parseFloat(e.target.value) || 0,
                                  },
                                },
                              })
                            }
                            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-slate-400">TOX (m):</span>
                          <input
                            type="text"
                            value={m.tox}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                models: {
                                  ...draft.models,
                                  [mKey]: { ...m, tox: e.target.value },
                                },
                              })
                            }
                            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-slate-400">CJ (F/m²):</span>
                          <input
                            type="text"
                            value={m.cj}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                models: {
                                  ...draft.models,
                                  [mKey]: { ...m, cj: e.target.value },
                                },
                              })
                            }
                            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              {(() => {
                const deckList =
                  draft.spiceDeckFiles && draft.spiceDeckFiles.length > 0
                    ? draft.spiceDeckFiles
                    : null;
                const safeIdx = deckList
                  ? Math.min(activeSpiceFileIdx, deckList.length - 1)
                  : 0;
                const activeFile = deckList ? deckList[safeIdx] : null;
                const editorTitle = activeFile
                  ? activeFile.path
                  : draft.prmFileName || 'sky130.prm';
                const editorValue = activeFile
                  ? activeFile.content
                  : draft.rawSpiceModels || '';
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-sky-400 font-mono">
                        {lang === 'en'
                          ? `Deck Source: ${editorTitle}`
                          : `Model Kaynağı: ${editorTitle}`}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {lang === 'en'
                          ? '100% local in-browser memory — edit or paste SPICE / .scs models directly'
                          : '%100 yerel tarayıcı belleği — SPICE / .scs modellerini doğrudan düzenleyebilirsiniz'}
                      </span>
                    </div>
                    <textarea
                      rows={10}
                      value={editorValue}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (deckList) {
                          const nextList = deckList.map((f, i) =>
                            i === safeIdx ? { ...f, content: val } : f
                          );
                          setDraft({
                            ...draft,
                            isCustom: true,
                            spiceDeckFiles: nextList,
                            rawSpiceModels: nextList[0].content,
                          });
                        } else {
                          setDraft({
                            ...draft,
                            isCustom: true,
                            rawSpiceModels: val,
                          });
                        }
                      }}
                      placeholder=".MODEL CMOSN NMOS ( LEVEL=49 ... )"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-xs text-emerald-300 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                );
              })()}
            </div>
          )}

          {activeTab === 'magic_raw' && (
            <div className="space-y-2">
              <p className="text-xs text-slate-400">
                {lang === 'en'
                  ? 'Generated VLSI Studio (.tech) technology deck representation of the active process:'
                  : 'Mevcut proses ayarlarınızın VLSI Studio (.tech) teknoloji dosyası karşılığı:'}
              </p>
              <pre className="bg-slate-950 border border-slate-800 rounded-lg p-3.5 text-xs font-mono text-emerald-300 overflow-x-auto max-h-80">
                {exportMagicTechFormat(draft, lang)}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-800/80 border-t border-slate-700 flex items-center justify-end gap-2.5">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-medium text-slate-200"
          >
            {lang === 'en' ? 'Cancel' : 'İptal'}
          </button>
          <button
            onClick={() => {
              onApplyTech(draft);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white shadow"
          >
            <Check className="w-4 h-4" />
            <span>
              {lang === 'en'
                ? 'Apply Technology File'
                : 'Teknoloji Dosyasını Uygula'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
