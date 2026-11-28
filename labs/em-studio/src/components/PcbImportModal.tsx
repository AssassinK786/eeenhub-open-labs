import React, { useRef, useState } from 'react';
import { CircuitBoard, FileUp, Play, Sparkles, Upload, X } from 'lucide-react';
import { MATERIALS } from '../data/materials';
import {
  buildImportedPcbScene,
  parseCopperImageToShapes,
  parseGerberCopper,
  SAMPLE_KICAD_CROSSTALK_GERBER,
  SAMPLE_KICAD_PCB_ANTENNA_GERBER,
} from '../engine/pcbImporter';
import {
  EmPort,
  EmProbe,
  EmShape,
  LangMode,
  MaterialId,
  NtffBox,
  SimDomain,
  SubstrateStackup,
  ThemeMode,
} from '../types/em';

interface PcbImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeMode;
  lang: LangMode;
  onImportScene: (scene: {
    title: string;
    domain: SimDomain;
    stackup: SubstrateStackup;
    shapes: EmShape[];
    ports: EmPort[];
    probes: EmProbe[];
    ntffBox: NtffBox;
  }) => void;
}

const SUBSTRATES: MaterialId[] = ['fr4', 'ro4003c', 'rt5880', 'alumina'];

export const PcbImportModal: React.FC<PcbImportModalProps> = ({
  isOpen,
  onClose,
  theme,
  lang,
  onImportScene,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const isLight = theme === 'light';

  const [sourceName, setSourceName] = useState<string>('');
  const [sourceKind, setSourceKind] = useState<'none' | 'gerber' | 'image'>('none');
  const [previewShapes, setPreviewShapes] = useState<EmShape[]>([]);
  const [boardW, setBoardW] = useState<number>(80);
  const [boardH, setBoardH] = useState<number>(40);
  const [stats, setStats] = useState<{ traces: number; pads: number; pours: number; units: string }>({
    traces: 0,
    pads: 0,
    pours: 0,
    units: 'mm',
  });
  const [rawImageUrl, setRawImageUrl] = useState<string | null>(null);
  const [invertCopper, setInvertCopper] = useState<boolean>(false);
  const [substrateId, setSubstrateId] = useState<MaterialId>('fr4');
  const [thicknessMm, setThicknessMm] = useState<number>(1.6);
  const [freqGHz, setFreqGHz] = useState<number>(2.45);
  const [analysisMode, setAnalysisMode] = useState<'si_planar' | 'emc_radiation'>('si_planar');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const loadGerberText = (text: string, name: string, defaultMode: 'si_planar' | 'emc_radiation', defaultFreq: number) => {
    setErrorMsg(null);
    const parsed = parseGerberCopper(text);
    if (parsed.shapes.length === 0) {
      setErrorMsg(
        lang === 'tr'
          ? 'Gerber dosyasında bakır yol/pad/dolgu bulunamadı. RS-274X bakır katmanı (.gtl/.gbr) yükleyin.'
          : 'No copper traces, pads, or pours found in Gerber file. Please select an RS-274X copper layer (.gtl/.gbr).'
      );
      return;
    }
    setSourceName(name);
    setSourceKind('gerber');
    setRawImageUrl(null);
    setPreviewShapes(parsed.shapes);
    setBoardW(parsed.boardWidthMm);
    setBoardH(parsed.boardHeightMm);
    setStats({ traces: parsed.traceCount, pads: parsed.padCount, pours: parsed.pourCount, units: parsed.units });
    setAnalysisMode(defaultMode);
    setFreqGHz(defaultFreq);
  };

  const reparseImage = async (url: string, widthMm: number, invert: boolean, name: string) => {
    setErrorMsg(null);
    try {
      const res = await parseCopperImageToShapes(url, widthMm, 130, invert);
      setSourceName(name);
      setSourceKind('image');
      setRawImageUrl(url);
      setPreviewShapes(res.shapes);
      setBoardW(res.boardWidthMm);
      setBoardH(res.boardHeightMm);
      setStats({ traces: res.shapes.length, pads: 0, pours: 0, units: 'mm' });
    } catch {
      setErrorMsg(lang === 'tr' ? 'Görsel / SVG bakır maskesi okunamadı.' : 'Could not parse copper image/SVG.');
    }
  };

  const handleFile = (file: File) => {
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (['gtl', 'gbl', 'gbr', 'pho', 'art', 'txt'].includes(ext)) {
      const reader = new FileReader();
      reader.onload = () => loadGerberText(String(reader.result || ''), file.name, 'si_planar', 2.45);
      reader.readAsText(file);
    } else if (['svg', 'png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || '');
        reparseImage(url, boardW || 60, invertCopper, file.name);
      };
      reader.readAsDataURL(file);
    } else {
      setErrorMsg(
        lang === 'tr'
          ? 'Desteklenen formatlar: KiCad/EasyEDA Gerber (.gtl, .gbl, .gbr) veya bakır maskesi (.svg, .png).'
          : 'Supported formats: KiCad/EasyEDA RS-274X Gerber (.gtl, .gbl, .gbr) or copper mask (.svg, .png).'
      );
    }
  };

  const handleConfirmImport = () => {
    if (previewShapes.length === 0) return;
    const scene = buildImportedPcbScene({
      title: `Imported PCB: ${sourceName}`,
      copperShapes: previewShapes,
      boardWidthMm: boardW,
      boardHeightMm: boardH,
      substrateId,
      thicknessMm,
      freqGHz,
      analysisMode,
    });
    onImportScene(scene);
    onClose();
  };

  const inputCls = `w-full px-2.5 py-1.5 rounded border text-xs font-mono ${
    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-700 text-slate-100'
  }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[860px] max-h-[92vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <CircuitBoard className="w-5 h-5 text-emerald-500" />
            <div>
              <h2 className="font-bold text-sm">
                {lang === 'tr'
                  ? 'PCB İçe Aktar — KiCad / EasyEDA Gerber (.gtl/.gbr) & SVG/PNG SI/EMC Analizi'
                  : 'Import Real PCB — KiCad / EasyEDA Gerber (.gtl/.gbr) & SVG/PNG SI/EMC Lab'}
              </h2>
              <p className="text-[11px] opacity-70">
                {lang === 'tr'
                  ? 'Kendi PCB bakır katmanınızı yükleyip kuplaj (crosstalk), yakın-alan EMI emisyonu ve anten ışımasını test edin.'
                  : 'Drop your own PCB top copper layer to inspect trace crosstalk, near-field EMI hot-spots, and antenna radiation.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Left Column: Dropzone + Sample Gerbers + Settings */}
          <div className="space-y-3">
            {/* Drag & Drop Zone */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handleFile(f);
              }}
              onClick={() => fileRef.current?.click()}
              className={`p-5 rounded-lg border-2 border-dashed text-center cursor-pointer transition ${
                isLight
                  ? 'bg-slate-50 hover:bg-emerald-50/50 border-slate-300 hover:border-emerald-400'
                  : 'bg-slate-900/60 hover:bg-emerald-950/20 border-slate-700 hover:border-emerald-500/60'
              }`}
            >
              <input
                ref={fileRef}
                type="file"
                accept=".gtl,.gbl,.gbr,.pho,.svg,.png,.jpg,.jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <FileUp className="w-7 h-7 mx-auto mb-1.5 text-emerald-500" />
              <div className="font-bold text-xs">
                {lang === 'tr' ? 'Gerber (.gtl / .gbr) veya SVG / PNG Sürükle-Bırak' : 'Drop KiCad/EasyEDA Gerber (.gtl / .gbr) or SVG / PNG'}
              </div>
              <p className="text-[11px] opacity-65 mt-1">
                {lang === 'tr'
                  ? 'RS-274X bakır yolları, SMD pad’ler ve G36/G37 ground pour dolguları tarayıcıda doğrudan okunur.'
                  : 'Parses RS-274X traces, SMD pads & G36/G37 copper pours 100% locally in your browser.'}
              </p>
            </div>

            {/* 1-Click Built-in Sample KiCad Gerbers */}
            <div className={`p-2.5 rounded-lg border space-y-1.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-sky-500 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                {lang === 'tr' ? 'Hemen Dene: Örnek KiCad Gerber Dosyaları' : 'Try Instantly: Built-in Sample KiCad Gerbers'}
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    loadGerberText(
                      SAMPLE_KICAD_CROSSTALK_GERBER,
                      'KiCad_Coupled_SPI_Crosstalk.gtl',
                      'si_planar',
                      4.5
                    )
                  }
                  className={`text-left px-2.5 py-2 rounded border transition cursor-pointer flex items-center justify-between ${
                    isLight
                      ? 'bg-white hover:bg-sky-50 border-slate-200'
                      : 'bg-slate-950 hover:bg-slate-800 border-slate-700'
                  }`}
                >
                  <div>
                    <div className="font-semibold">KiCad_Coupled_SPI_Crosstalk.gtl</div>
                    <div className="text-[10.5px] opacity-65">
                      {lang === 'tr' ? 'Paralel hızlı yollar + SMD pad’ler (SI Kuplaj testi)' : 'Parallel high-speed traces + SMD pads (SI Crosstalk test)'}
                    </div>
                  </div>
                  <Upload className="w-3.5 h-3.5 text-sky-500 flex-shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    loadGerberText(
                      SAMPLE_KICAD_PCB_ANTENNA_GERBER,
                      'KiCad_IoT_Meander_Module.gtl',
                      'emc_radiation',
                      2.45
                    )
                  }
                  className={`text-left px-2.5 py-2 rounded border transition cursor-pointer flex items-center justify-between ${
                    isLight
                      ? 'bg-white hover:bg-emerald-50 border-slate-200'
                      : 'bg-slate-950 hover:bg-slate-800 border-slate-700'
                  }`}
                >
                  <div>
                    <div className="font-semibold">KiCad_IoT_Meander_Module.gtl</div>
                    <div className="text-[10.5px] opacity-65">
                      {lang === 'tr' ? 'G36/G37 Ground Pour + 2.4 GHz Meander Anten (EMC/Işıma)' : 'G36/G37 Ground Pour + 2.4 GHz PCB Antenna (EMC/Radiation)'}
                    </div>
                  </div>
                  <Upload className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded border border-red-500/40 bg-red-500/10 text-red-400 text-[11px]">
                {errorMsg}
              </div>
            )}

            {/* Stackup & Analysis Settings */}
            <div className={`p-3 rounded-lg border space-y-2.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Analiz Modu' : 'Simulation Mode'}</label>
                  <select
                    value={analysisMode}
                    onChange={(e) => setAnalysisMode(e.target.value as 'si_planar' | 'emc_radiation')}
                    className={inputCls}
                  >
                    <option value="si_planar">{lang === 'tr' ? 'SI Kuplaj / Mikroşerit' : 'SI Crosstalk / Microstrip'}</option>
                    <option value="emc_radiation">{lang === 'tr' ? 'EMC Emisyon / PCB Anten' : 'EMC Radiation / Antenna'}</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Frekans f₀ (GHz)' : 'Test Freq f₀ (GHz)'}</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.2"
                    max="24"
                    value={freqGHz}
                    onChange={(e) => setFreqGHz(Number(e.target.value))}
                    className={inputCls}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block mb-1 font-semibold">{lang === 'tr' ? 'PCB Alttaş' : 'PCB Substrate'}</label>
                  <select value={substrateId} onChange={(e) => setSubstrateId(e.target.value as MaterialId)} className={inputCls}>
                    {SUBSTRATES.map((id) => (
                      <option key={id} value={id}>{MATERIALS[id].name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Kart Kalınlığı (mm)' : 'Thickness h (mm)'}</label>
                  <input
                    type="number"
                    step="0.2"
                    min="0.4"
                    max="3.2"
                    value={thicknessMm}
                    onChange={(e) => setThicknessMm(Number(e.target.value))}
                    className={inputCls}
                  />
                </div>
              </div>

              {sourceKind === 'image' && rawImageUrl && (
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-500/20 items-center">
                  <div>
                    <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Kart Genişliği (mm)' : 'Board Width (mm)'}</label>
                    <input
                      type="number"
                      min="15"
                      max="300"
                      value={boardW}
                      onChange={(e) => {
                        const nw = Math.max(15, Number(e.target.value));
                        setBoardW(nw);
                        reparseImage(rawImageUrl, nw, invertCopper, sourceName);
                      }}
                      className={inputCls}
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 pt-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={invertCopper}
                      onChange={(e) => {
                        setInvertCopper(e.target.checked);
                        reparseImage(rawImageUrl, boardW, e.target.checked, sourceName);
                      }}
                      className="accent-emerald-500"
                    />
                    <span>{lang === 'tr' ? 'Bakır Rengini Ters Çevir' : 'Invert Copper Mask'}</span>
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Live Parsed Copper Layer Vector Preview */}
          <div className="flex flex-col gap-3">
            <div
              className={`flex-1 rounded-lg border p-3 flex flex-col ${
                isLight ? 'bg-slate-900 border-slate-300 text-slate-100' : 'bg-[#070c17] border-slate-800 text-slate-100'
              }`}
            >
              <div className="flex items-center justify-between text-[10.5px] font-mono mb-2">
                <span className="text-emerald-400 font-bold truncate">
                  {sourceName || (lang === 'tr' ? 'Bakır Katmanı Önizleme' : 'Copper Layer Preview')}
                </span>
                {previewShapes.length > 0 && (
                  <span className="opacity-75">
                    {boardW.toFixed(1)} × {boardH.toFixed(1)} mm
                  </span>
                )}
              </div>

              <div className="flex-1 flex items-center justify-center min-h-[210px] rounded border border-slate-800 bg-[#0b1322] p-2">
                {previewShapes.length === 0 ? (
                  <div className="text-center opacity-55 text-[11.5px] max-w-[230px]">
                    {lang === 'tr'
                      ? 'Soldan bir KiCad/EasyEDA Gerber dosyası veya örnek PCB seçerek bakır katmanını inceleyin.'
                      : 'Drop a KiCad/EasyEDA Gerber file or click one of the built-in samples on the left to preview.'}
                  </div>
                ) : (
                  <svg
                    viewBox={`${-boardW * 0.08} ${-boardH * 0.08} ${boardW * 1.16} ${boardH * 1.16}`}
                    className="w-full h-full max-h-[240px]"
                  >
                    <rect x={0} y={0} width={boardW} height={boardH} fill="#0f3d28" stroke="#10b981" strokeWidth={Math.max(0.3, boardW * 0.005)} />
                    {previewShapes.map((s) => {
                      if (s.type === 'rect') {
                        return (
                          <rect
                            key={s.id}
                            x={s.x}
                            y={s.y}
                            width={s.w}
                            height={s.h}
                            fill="#f59e0b"
                            fillOpacity={0.88}
                            stroke="#fde68a"
                            strokeWidth={0.12}
                          />
                        );
                      }
                      if (s.type === 'circle') {
                        return <circle key={s.id} cx={s.cx} cy={s.cy} r={s.r} fill="#f59e0b" stroke="#fde68a" strokeWidth={0.12} />;
                      }
                      if (s.type === 'polygon' && s.points) {
                        return (
                          <polygon
                            key={s.id}
                            points={s.points.map((p) => `${p.x},${p.y}`).join(' ')}
                            fill="#f59e0b"
                            fillOpacity={0.88}
                            stroke="#fde68a"
                            strokeWidth={0.12}
                          />
                        );
                      }
                      return null;
                    })}
                  </svg>
                )}
              </div>

              {previewShapes.length > 0 && (
                <div className="grid grid-cols-3 gap-1.5 mt-2 font-mono text-[10.5px] text-center">
                  <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                    <div className="opacity-60 text-[9.5px]">Traces</div>
                    <div className="font-bold text-amber-400">{stats.traces}</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                    <div className="opacity-60 text-[9.5px]">Pads</div>
                    <div className="font-bold text-sky-400">{stats.pads}</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                    <div className="opacity-60 text-[9.5px]">Pours (G36)</div>
                    <div className="font-bold text-emerald-400">{stats.pours}</div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={previewShapes.length === 0}
              className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold flex items-center justify-center gap-2 shadow cursor-pointer transition"
            >
              <Play className="w-4 h-4" />
              {lang === 'tr'
                ? 'PCB’yi Sahneye Aktar ve SI / EMC Simülasyonunu Başlat!'
                : 'Import PCB to Workbench & Run Full-Wave SI / EMC!'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
