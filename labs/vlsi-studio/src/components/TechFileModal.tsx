import React, { useState } from 'react';
import { Language, LayerId, TechFile } from '../types/vlsi';
import {
  exportMagicTechFormat,
  getActiveLayersForTech,
  getLayerDisplayName,
  parseTechFileInput,
  TECH_PRESETS,
} from '../data/defaultTech';
import { Download, Upload, X, Check, FileCode, Sliders, Cpu } from 'lucide-react';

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
    JSON.parse(JSON.stringify(tech))
  );
  const [activeTab, setActiveTab] = useState<
    'layers' | 'drc' | 'models' | 'magic_raw'
  >('layers');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const handlePresetChange = (presetId: string) => {
    const found = TECH_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setDraft(JSON.parse(JSON.stringify(found)));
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
      | 'sheetResOhmPerSq',
    value: number
  ) => {
    setDraft((prev) => ({
      ...prev,
      layers: {
        ...prev.layers,
        [layerId]: {
          ...prev.layers[layerId],
          [field]: isNaN(value) ? 0 : value,
        },
      },
    }));
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const parsed = parseTechFileInput(text, draft, file.name);
        setDraft(parsed);
        setImportStatus(
          lang === 'en'
            ? `Successfully imported "${file.name}" (Models: ${parsed.models.nmos.modelName} / ${parsed.models.pmos.modelName}, 1λ=${parsed.lambdaUm}µm).`
            : `"${file.name}" başarıyla okundu (Modeller: ${parsed.models.nmos.modelName} / ${parsed.models.pmos.modelName}, 1λ=${parsed.lambdaUm}µm).`
        );
      } catch (err) {
        setImportStatus(
          lang === 'en'
            ? `Error parsing technology file: ${(err as Error).message}`
            : `Hata: Teknoloji dosyası okunamadı (${(err as Error).message}).`
        );
      }
    };
    reader.readAsText(file);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-800/80 border-b border-slate-700">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                {lang === 'en'
                  ? 'Technology File Manager (.tech / .json)'
                  : 'Teknoloji Dosyası Yöneticisi (.tech / .json)'}
              </h2>
              <p className="text-xs text-slate-400">
                {lang === 'en'
                  ? 'Lambda (λ) scaling, layer capacitances, DRC rules, and SPICE MOSFET models'
                  : 'Lambda (λ) ölçeği, katman kapasitansları, DRC tasarım kuralları ve SPICE MOSFET modelleri'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Preset & Scale Bar */}
        <div className="px-5 py-3 bg-slate-850 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <label className="text-xs font-semibold text-slate-300">
              {lang === 'en' ? 'Process Preset:' : 'Hazır Teknoloji:'}
            </label>
            <select
              value={
                TECH_PRESETS.some((p) => p.id === draft.id) ? draft.id : 'custom'
              }
              onChange={(e) => handlePresetChange(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
            >
              {TECH_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-1">
              <span className="text-xs text-slate-300 font-medium">
                {lang === 'en' ? '1λ Scale (µm):' : '1λ Uzunluğu (µm):'}
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={draft.lambdaUm}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    lambdaUm: Math.max(0.005, parseFloat(e.target.value) || 0.25),
                  })
                }
                className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-xs font-mono text-sky-400"
              />
              <span className="text-xs text-slate-400">
                (Min L = 2λ = {(draft.lambdaUm * 2).toFixed(2)} µm)
              </span>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-1">
              <span className="text-xs text-slate-300 font-medium">
                {lang === 'en' ? 'Metal Stack:' : 'Metal Sayısı:'}
              </span>
              <select
                value={draft.maxMetalLayers ?? 6}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    maxMetalLayers: parseInt(e.target.value, 10) || 6,
                  })
                }
                className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-xs font-mono text-sky-400"
              >
                {[2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}M (M1–M{n})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/50 text-xs font-semibold text-sky-300">
              <Upload className="w-3.5 h-3.5 text-sky-400" />
              <span>
                {lang === 'en'
                  ? 'Upload .prm / .tech / .mod'
                  : '.prm / .tech / .mod Yükle'}
              </span>
              <input
                type="file"
                accept=".prm,.mod,.sp,.lib,.tech,.json,.txt"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-emerald-300"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>{draft.prmFileName || 'sky130.prm'}</span>
              </button>
            )}
            <button
              onClick={() =>
                downloadFile(
                  `${draft.id || 'scmos'}.tech`,
                  exportMagicTechFormat(draft, lang)
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-slate-200"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>{lang === 'en' ? 'Export .tech' : '.tech İndir'}</span>
            </button>
          </div>
        </div>

        <div className="px-5 py-1.5 bg-emerald-950/50 border-b border-emerald-800/50 text-[11px] text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
          <span>
            {lang === 'en'
              ? 'Open-Source & Academic Educational Decks Only (Apache-2.0 Sky130A, GF180MCU, IHP SG13G2, FreePDK45 & Generic SCMOS — no proprietary foundry NDA files). Custom .prm/.tech uploads stay 100% local in your browser.'
              : 'Yalnızca Açık Kaynak ve Akademik Eğitim Profilleri (Apache-2.0 Sky130A, GF180MCU, IHP SG13G2, FreePDK45 ve Jenerik SCMOS — ticari/NDA dökümhane dosyası içermez). Yüklediğiniz özel .prm/.tech dosyaları %100 yerel tarayıcıda kalır.'}
          </span>
        </div>

        {importStatus && (
          <div className="px-5 py-1.5 bg-sky-950/60 border-b border-sky-800/60 text-xs text-sky-300">
            {importStatus}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-900 px-5 pt-2 gap-2">
          <button
            onClick={() => setActiveTab('layers')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition ${
              activeTab === 'layers'
                ? 'border-sky-400 text-sky-400 bg-slate-800/60'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {lang === 'en'
              ? 'Layer Parameters & Parasitics'
              : 'Katman Parametreleri & Parazitikler'}
          </button>
          <button
            onClick={() => setActiveTab('drc')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition ${
              activeTab === 'drc'
                ? 'border-sky-400 text-sky-400 bg-slate-800/60'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {lang === 'en' ? 'DRC Design Rules (λ)' : 'DRC Tasarım Kuralları (λ)'}
          </button>
          <button
            onClick={() => setActiveTab('models')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition flex items-center gap-1.5 ${
              activeTab === 'models'
                ? 'border-sky-400 text-sky-400 bg-slate-800/60'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            {lang === 'en'
              ? 'SPICE MOSFET Models (.model)'
              : 'SPICE MOSFET Modelleri (.model)'}
          </button>
          <button
            onClick={() => setActiveTab('magic_raw')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition flex items-center gap-1.5 ${
              activeTab === 'magic_raw'
                ? 'border-sky-400 text-sky-400 bg-slate-800/60'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileCode className="w-3.5 h-3.5" />
            {lang === 'en' ? 'Tech Deck (.tech) Preview' : 'Teknoloji (.tech) Önizleme'}
          </button>
        </div>

        {/* Body Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'layers' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-700 text-slate-400">
                    <th className="py-2 px-2">
                      {lang === 'en' ? 'Layer' : 'Katman'}
                    </th>
                    <th className="py-2 px-2">
                      {lang === 'en' ? 'Min Width (λ)' : 'Min Genişlik (λ)'}
                    </th>
                    <th className="py-2 px-2">
                      {lang === 'en' ? 'Min Spacing (λ)' : 'Min Boşluk (λ)'}
                    </th>
                    <th className="py-2 px-2">
                      {lang === 'en' ? 'Area Cap (aF/µm²)' : 'Alan Kap. (aF/µm²)'}
                    </th>
                    <th className="py-2 px-2">
                      {lang === 'en' ? 'Perim Cap (aF/µm)' : 'Çevre Kap. (aF/µm)'}
                    </th>
                    <th className="py-2 px-2">
                      {lang === 'en' ? 'Sheet Res (Ω/□)' : 'Yüzey Direnci (Ω/□)'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {getActiveLayersForTech(draft).map((lid) => {
                    const l = draft.layers[lid];
                    return (
                      <tr key={lid} className="hover:bg-slate-800/40">
                        <td className="py-2 px-2 flex items-center gap-2 font-medium">
                          <span
                            className="w-3.5 h-3.5 rounded inline-block border"
                            style={{
                              backgroundColor: l.color,
                              borderColor: l.borderColor,
                            }}
                          />
                          <span>{getLayerDisplayName(l, lang)}</span>
                        </td>
                        <td className="py-2 px-2">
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
                            className="w-16 bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="py-2 px-2">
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
                            className="w-16 bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="py-2 px-2">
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
                            className="w-20 bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="py-2 px-2">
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
                            className="w-20 bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="py-2 px-2">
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
                            className="w-20 bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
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

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-400">
                    {lang === 'en'
                      ? `Full SPICE Parameter Deck (${draft.prmFileName || 'sky130.prm'} — BSIM3v3 / LEVEL=49):`
                      : `Tam SPICE Parametre Dosyası (${draft.prmFileName || 'sky130.prm'} — BSIM3v3 / LEVEL=49):`}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {lang === 'en'
                      ? 'Local client-side only — paste or upload your own .prm / .mod deck safely'
                      : 'Sadece tarayıcınızda yerel çalışır — kendi .prm / .mod dosyanızı güvenle yükleyebilirsiniz'}
                  </span>
                </div>
                <textarea
                  rows={10}
                  value={draft.rawSpiceModels || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, rawSpiceModels: e.target.value })
                  }
                  placeholder=".MODEL CMOSN NMOS ( LEVEL=49 ... )"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-xs text-emerald-300 focus:outline-none focus:border-sky-500"
                />
              </div>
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
