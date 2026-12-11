import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileCode2,
  Layers,
  Sliders,
  Upload,
  X,
} from 'lucide-react';
import { Language, LayerId, TechFile } from '../types/vlsi';
import { getActiveLayersForTech, getLayerDefSafe, getLayerDisplayName } from '../data/defaultTech';
import {
  GdsImportResult,
  importGdsFile,
  inspectGdsFile,
} from '../engine/gdsExporter';

interface GdsImportModalProps {
  lang: Language;
  buffer: ArrayBuffer;
  fileName: string;
  tech: TechFile;
  onConfirmImport: (result: GdsImportResult) => void;
  onClose: () => void;
}

export const GdsImportModal: React.FC<GdsImportModalProps> = ({
  lang,
  buffer,
  fileName,
  tech,
  onConfirmImport,
  onClose,
}) => {
  const baseName = useMemo(
    () =>
      fileName
        .replace(/\.(gds|gds2|gdsii)$/i, '')
        .trim()
        .replace(/[^A-Za-z0-9_]/g, '_')
        .toUpperCase() || 'GDS_CELL',
    [fileName]
  );

  // Initial inspection to discover cells and default top cell
  const initialInspect = useMemo(
    () => inspectGdsFile(buffer, tech, baseName),
    [buffer, tech, baseName]
  );

  const [selectedCell, setSelectedCell] = useState<string>(
    initialInspect.defaultTopCell
  );
  const [normalizeOrigin, setNormalizeOrigin] = useState<boolean>(true);
  const [preserveHierarchy, setPreserveHierarchy] = useState<boolean>(true);
  const [maxBoxes, setMaxBoxes] = useState<number>(2500);
  const [customLambdaUm, setCustomLambdaUm] = useState<number>(tech.lambdaUm);
  const [layerOverrides, setLayerOverrides] = useState<
    Record<string, LayerId | 'skip'>
  >({});

  // Re-inspect when user picks a different cell in the GDS hierarchy
  const inspection = useMemo(
    () =>
      selectedCell === initialInspect.defaultTopCell
        ? initialInspect
        : inspectGdsFile(buffer, tech, baseName, selectedCell),
    [buffer, tech, baseName, selectedCell, initialInspect]
  );

  const dbUnitNm = Number((inspection.dbUnitMeters * 1e9).toFixed(4));

  const mappedSummary = useMemo(() => {
    let willImport = 0;
    let willSkip = 0;
    for (const ls of inspection.layerStats) {
      const ov = layerOverrides[ls.key] as LayerId | 'skip' | undefined;
      const effective: LayerId | 'implant' | 'skip' = ov ?? ls.autoMappedTo;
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
    };
  }, [inspection.layerStats, layerOverrides, maxBoxes]);

  const handleImportNow = () => {
    const res = importGdsFile(buffer, tech, baseName, {
      targetCellName: selectedCell,
      customLayerOverrides: layerOverrides,
      maxBoxes,
      normalizeOrigin,
      preserveHierarchy,
      customLambdaUm: Math.max(0.005, customLambdaUm || tech.lambdaUm),
    });
    onConfirmImport(res);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="GDSII Stream Import" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[90dvh] sm:max-h-[88dvh] flex flex-col shadow-2xl overflow-hidden text-xs text-slate-200 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-5 py-3.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shadow-sm shrink-0">
              <Upload className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white flex items-center gap-2 truncate">
                <span>
                  {lang === 'en'
                    ? 'GDSII Stream Import & Layer Mapper'
                    : 'GDSII Akış İçe Aktarma & Katman Eşleyici'}
                </span>
                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 truncate">
                  {fileName}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? `Detected map: ${inspection.detectedPdkName} • DB Unit: ${dbUnitNm} nm • ${inspection.cells.length} cell(s)`
                  : `Algılanan harita: ${inspection.detectedPdkName} • DB Birimi: ${dbUnitNm} nm • ${inspection.cells.length} hücre`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
            title={lang === 'en' ? 'Cancel' : 'İptal'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {inspection.cells.length === 0 ? (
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
                  <div className="font-bold uppercase tracking-wider text-[10px] text-sky-400 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'en'
                        ? `Target Cell (${inspection.cells.length} in file)`
                        : `Hedef Hücre (dosyada ${inspection.cells.length} adet)`}
                    </span>
                  </div>
                  <select
                    value={selectedCell}
                    onChange={(e) => {
                      setSelectedCell(e.target.value);
                      setLayerOverrides({});
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-sky-500"
                  >
                    {inspection.cells.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.isTopCandidate ? '★ ' : ''}
                        {c.name} ({c.ownShapes} shapes
                        {c.srefCount > 0 ? `, ${c.srefCount} SREF` : ''}
                        {c.arefCount > 0 ? `, ${c.arefCount} AREF` : ''})
                      </option>
                    ))}
                  </select>
                  <p className="text-[10.5px] text-slate-400">
                    {lang === 'en'
                      ? `Flattened polygons in "${selectedCell}": ${inspection.totalFlattenedShapes.toLocaleString()} (supports BOUNDARY, PATH, BOX, SREF & AREF)`
                      : `"${selectedCell}" içindeki düzleştirilmiş şekil: ${inspection.totalFlattenedShapes.toLocaleString()} (BOUNDARY, PATH, BOX, SREF & AREF destekli)`}
                  </p>
                </div>

                {/* Scale, Origin & Performance Cap Card */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="font-bold uppercase tracking-wider text-[10px] text-amber-400 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'en'
                        ? 'Grid Scale, Origin & Performance Safety'
                        : 'Izgara Ölçeği, Orijin ve Performans Limiti'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10.5px] text-slate-400 block">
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
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-sky-300"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10.5px] text-slate-400 block">
                        {lang === 'en' ? 'Max Polygons Cap' : 'Maks. Poligon Limiti'}
                      </span>
                      <input
                        type="number"
                        step="250"
                        min="100"
                        max="10000"
                        value={maxBoxes}
                        onChange={(e) =>
                          setMaxBoxes(
                            Math.max(100, Math.min(10000, parseInt(e.target.value, 10) || 2500))
                          )
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-amber-300"
                      />
                    </label>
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
                        ? 'Normalize cell origin to (0λ, 0λ) & auto-fit canvas'
                        : 'Hücre orijinini (0λ, 0λ) noktasına taşı ve ekrana sığdır'}
                    </span>
                  </label>

                  {inspection.cells.some((c) => c.srefCount > 0 || c.arefCount > 0) && (
                    <label className="flex items-center gap-2 cursor-pointer text-cyan-200">
                      <input
                        type="checkbox"
                        checked={preserveHierarchy}
                        onChange={(e) => setPreserveHierarchy(e.target.checked)}
                        className="rounded accent-cyan-500"
                      />
                      <span className="font-semibold">
                        {lang === 'en'
                          ? 'Preserve GDSII Cell Hierarchy (SREF / AREF — Edit-in-Place)'
                          : 'GDSII Hücre Hiyerarşisini Koru (SREF / AREF — Yerinde Düzenleme)'}
                      </span>
                    </label>
                  )}
                </div>
              </div>

              {/* Row 2: Layer / Datatype Mapping Table */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
                  <div className="font-bold uppercase tracking-wider text-[10px] text-emerald-400 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'en'
                        ? `GDSII Layer / Datatype Mapping (${inspection.layerStats.length} layers found)`
                        : `GDSII Katman / Datatype Eşleme (${inspection.layerStats.length} katman bulundu)`}
                    </span>
                  </div>
                  {Object.keys(layerOverrides).length > 0 && (
                    <button
                      onClick={() => setLayerOverrides({})}
                      className="text-[11px] text-sky-400 hover:underline"
                    >
                      {lang === 'en' ? 'Reset Auto Mapping' : 'Otomatik Eşlemeye Dön'}
                    </button>
                  )}
                </div>

                <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/80">
                  {inspection.layerStats.map((ls) => {
                    const ov = layerOverrides[ls.key] as LayerId | 'skip' | undefined;
                    const effective: LayerId | 'implant' | 'skip' = ov ?? ls.autoMappedTo;
                    const mappedLayerDef =
                      effective !== 'skip' && effective !== 'implant'
                        ? tech.layers[effective]
                        : null;

                    return (
                      <div
                        key={ls.key}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-900/60"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-sm border shrink-0"
                            style={{
                              backgroundColor: mappedLayerDef
                                ? mappedLayerDef.color
                                : effective === 'implant'
                                ? '#a855f7'
                                : '#334155',
                              borderColor: mappedLayerDef
                                ? mappedLayerDef.borderColor
                                : '#64748b',
                            }}
                          />
                          <span className="font-mono font-bold text-slate-100 w-20 shrink-0">
                            {ls.layer} / {ls.datatype}
                          </span>
                          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                            {ls.count.toLocaleString()}
                          </span>
                          {ls.autoMappedTo === 'implant' && !ov && (
                            <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/40 truncate">
                              {lang === 'en'
                                ? 'Implant mask (auto-classifies N+/P+)'
                                : 'İmplant maskesi (N+/P+ ayrımı için kullanılır)'}
                            </span>
                          )}
                          {ls.autoMappedTo === 'skip' && !ov && (
                            <span className="text-[10.5px] text-slate-500 truncate">
                              {lang === 'en'
                                ? 'Auxiliary / unmapped layer (skipped)'
                                : 'Yardımcı / eşlenmemiş katman (atlanacak)'}
                            </span>
                          )}
                        </div>

                        <select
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
                          className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-sky-500 min-w-[175px]"
                        >
                          <option value="auto">
                            {lang === 'en' ? 'Auto: ' : 'Oto: '}
                            {ls.autoMappedTo === 'skip'
                              ? lang === 'en'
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
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-950/40 border border-amber-600/50 text-amber-200 flex items-center gap-2 text-[11px]">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    {lang === 'en'
                      ? `Large GDS detected (${mappedSummary.rawMapped.toLocaleString()} mapped polygons). Importing the first ${maxBoxes.toLocaleString()} polygons keeps RAM low and 2D/3D fluid. You can raise the cap above or select a smaller subcell.`
                      : `Büyük GDS algılandı (${mappedSummary.rawMapped.toLocaleString()} eşlenen poligon). RAM kullanımını düşük ve 2B/3B görünümü akıcı tutmak için ilk ${maxBoxes.toLocaleString()} poligon alınacak. Limiti artırabilir veya alt hücre seçebilirsiniz.`}
                  </span>
                </div>
              )}

              {mappedSummary.willImport === 0 && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-950/40 border border-rose-600/50 text-rose-200 flex items-center gap-2 text-[11px]">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>
                    {lang === 'en'
                      ? 'No layers are currently mapped to VLSI Studio layers. Use the dropdowns above to map your custom GDS layer numbers (e.g. Metal 1, Poly, Diffusion).'
                      : 'Şu anda VLSI Studio katmanlarına eşlenen katman yok. Özel GDS katman numaralarınızı yukarıdaki menülerden eşleyebilirsiniz.'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-300">
            {mappedSummary.willImport > 0 ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <FileCode2 className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            <span>
              {lang === 'en'
                ? `Ready to import ${mappedSummary.willImport.toLocaleString()} polygon(s) (${mappedSummary.willSkip.toLocaleString()} auxiliary/skipped)`
                : `${mappedSummary.willImport.toLocaleString()} poligon içe aktarılmaya hazır (${mappedSummary.willSkip.toLocaleString()} yardımcı/atlandı)`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium"
            >
              {lang === 'en' ? 'Cancel' : 'İptal'}
            </button>
            <button
              onClick={handleImportNow}
              disabled={mappedSummary.willImport === 0}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:pointer-events-none text-white font-bold shadow flex items-center gap-1.5"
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
