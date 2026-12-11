import React, { useState } from 'react';
import { Language, LayerId, TechFile, TechLayerRole } from '../types/vlsi';
import {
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
  parseTechFileDetailed,
  TECH_PRESETS,
} from '../data/defaultTech';
import { Download, Upload, X, Check, FileCode, Sliders, Cpu, Plus, Trash2, Search } from 'lucide-react';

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
  const [newLayerName, setNewLayerName] = useState<string>('');
  const [newLayerGds, setNewLayerGds] = useState<string>('100');
  const [newLayerDt, setNewLayerDt] = useState<string>('0');
  const [newLayerRole, setNewLayerRole] = useState<TechLayerRole>('custom');
  const [newLayerColor, setNewLayerColor] = useState<string>('#38bdf8');
  const [newLayerRsh, setNewLayerRsh] = useState<string>('0');
  const [layerSearch, setLayerSearch] = useState<string>('');
  const [showAuxLayers, setShowAuxLayers] = useState<boolean>(false);

  const builtinSet = new Set<string>(LAYER_ORDER);

  const handlePresetChange = (presetId: string) => {
    const found = TECH_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setDraft(normalizeTechFile(JSON.parse(JSON.stringify(found)) as TechFile));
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

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const res = parseTechFileDetailed(text, draft, file.name);
        setDraft(res.tech);
        setLayerSearch('');
        setShowAuxLayers(false);
        setImportStatus(lang === 'en' ? res.summaryEn : res.summaryTr);
      } catch (err) {
        setImportStatus(
          lang === 'en'
            ? `Error parsing technology file: ${(err as Error).message}`
            : `Hata: Teknoloji dosyası okunamadı (${(err as Error).message}).`
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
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
      aria-label="Technology & PDK Rules Editor" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl w-full max-w-4xl max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden text-slate-100 vlsi-safe-bottom">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-800/80 border-b border-slate-700">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                {lang === 'en'
                  ? 'Technology & Pro PDK Manager (.lyp / .tlef / .layermap / .tf / .tech / .prm)'
                  : 'Teknoloji & Pro PDK Yöneticisi (.lyp / .tlef / .layermap / .tf / .tech / .prm)'}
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
              {!TECH_PRESETS.some((p) => p.id === draft.id) && (
                <option value="custom">{draft.name}</option>
              )}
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
                  ? 'Import PDK (.lyp / .tlef / .map / .tf / .tech / .prm)'
                  : 'PDK Yükle (.lyp / .tlef / .map / .tf / .tech / .prm)'}
              </span>
              <input
                type="file"
                accept=".lyp,.lyt,.tlef,.lef,.layermap,.map,.tf,.tech,.prm,.mod,.sp,.spice,.lib,.mdl,.xml,.json,.txt"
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
        <div className="flex border-b border-slate-800 bg-slate-950/60 px-5 gap-1">
          <button
            onClick={() => setActiveTab('layers')}
            className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition ${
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
            className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition ${
              activeTab === 'drc'
                ? 'border-sky-400 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            {lang === 'en' ? 'DRC Design Rules (λ)' : 'DRC Tasarım Kuralları (λ)'}
          </button>
          <button
            onClick={() => setActiveTab('models')}
            className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-1.5 ${
              activeTab === 'models'
                ? 'border-sky-400 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            {lang === 'en'
              ? 'SPICE MOSFET Models (.model)'
              : 'SPICE MOSFET Modelleri (.model)'}
          </button>
          <button
            onClick={() => setActiveTab('magic_raw')}
            className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition flex items-center gap-1.5 ${
              activeTab === 'magic_raw'
                ? 'border-sky-400 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            <FileCode className="w-3.5 h-3.5" />
            {lang === 'en' ? 'Tech Deck (.tech) Preview' : 'Teknoloji (.tech) Önizleme'}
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
