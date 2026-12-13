import React, { useMemo, useRef } from 'react';
import {
  Activity,
  Box,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  GitCompare,
  Sparkles,
  Upload,
  Wand2,
  Waypoints,
  Wrench,
  Zap,
} from 'lucide-react';
import { ExtractionResult, Language, TechFile } from '../types/vlsi';
import {
  LVS_TEMPLATES,
  LvsReport,
  parseSpiceSourcesAndBiases,
  RatsnestFlyline,
  RefMosfet,
  RefPassive,
} from '../engine/lvsEngine';
import { summarizeHierarchicalSpice } from '../engine/hierarchicalSdlEngine';

interface SpiceToLayoutTabProps {
  lang: Language;
  tech: TechFile;
  extraction: ExtractionResult;
  refNetlistText: string;
  onChangeRefNetlistText: (text: string) => void;
  refDevices: RefMosfet[];
  refPassives?: RefPassive[];
  lvsReport: LvsReport;
  flylines: RatsnestFlyline[];
  showFlylines: boolean;
  onToggleShowFlylines: (show: boolean) => void;
  onGenerateSdlLayout: (
    devices: RefMosfet[],
    autoRoute: boolean,
    suggestedCellName?: string,
    passives?: RefPassive[]
  ) => void;
  onHighlightFlyline: (flylineId: string | null) => void;
  onOpenLvsTab: () => void;
  onOpen3DModal: () => void;
  onOpenSimTab: () => void;
}

export const SpiceToLayoutTab: React.FC<SpiceToLayoutTabProps> = ({
  lang,
  tech,
  extraction,
  refNetlistText,
  onChangeRefNetlistText,
  refDevices,
  refPassives = [],
  lvsReport,
  flylines,
  showFlylines,
  onToggleShowFlylines,
  onGenerateSdlLayout,
  onHighlightFlyline,
  onOpenLvsTab,
  onOpen3DModal,
  onOpenSimTab,
}) => {
  const spiceFileInputRef = useRef<HTMLInputElement | null>(null);
  const matchedTemplate = LVS_TEMPLATES.find(
    (t) => t.netlist.trim() === refNetlistText.trim()
  );
  const detectedSources = useMemo(
    () => parseSpiceSourcesAndBiases(refNetlistText),
    [refNetlistText]
  );
  const hierSummary = useMemo(
    () => summarizeHierarchicalSpice(refNetlistText, tech),
    [refNetlistText, tech]
  );

  const handleSpiceFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (text.trim()) {
        onChangeRefNetlistText(text);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const pmosCount = refDevices.filter((d) => d.type === 'pmos').length;
  const nmosCount = refDevices.filter((d) => d.type === 'nmos').length;
  const totalRefCount = refDevices.length + refPassives.length;
  const uniqueNets = new Set<string>();
  for (const d of refDevices) {
    uniqueNets.add(d.gateNet);
    uniqueNets.add(d.sourceNet);
    uniqueNets.add(d.drainNet);
  }
  for (const p of refPassives) {
    uniqueNets.add(p.nodeA);
    uniqueNets.add(p.nodeB);
  }

  const drcCount = extraction.drcViolations.length;
  const isAllConnectedClean =
    totalRefCount > 0 && flylines.length === 0 && lvsReport.status === 'pass';

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      {/* STEP 1: Pick Template or Paste SPICE */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className="font-bold uppercase tracking-wider text-[10px] text-slate-300 flex items-center gap-1.5"
            title={
              lang === 'en'
                ? 'Pick a preset or paste/import SPICE, then auto-route in 1 click or place devices for guided manual routing.'
                : 'Hazır devre seçin veya SPICE yapıştırın; 1 tıkla otomatik bağlayın ya da kılavuzlarla manuel çizin.'
            }
          >
            <span>
              {lang === 'en'
                ? '1. SPICE Netlist'
                : '1. SPICE Netlist'}
            </span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={spiceFileInputRef}
              type="file"
              accept=".cir,.sp,.spice,.net,.txt"
              onChange={handleSpiceFileUpload}
              className="hidden"
            />
            <button
              type="button"
              data-testid="upload-spice-file-btn"
              onClick={() => spiceFileInputRef.current?.click()}
              className="px-2 py-0.5 rounded-md bg-sky-600/20 hover:bg-sky-600/35 border border-sky-400/50 text-sky-200 font-bold text-[10px] flex items-center gap-1 transition cursor-pointer"
              title={
                lang === 'en'
                  ? 'Import a .cir / .sp / .spice file from disk (auto-imports MOSFETs, R/C, .subckt & DC/AC bias sources!)'
                  : 'Diskten .cir / .sp / .spice dosyası yükle (MOSFET, R/C, .subckt ve DC/AC bias kaynakları otomatik okunur!)'
              }
            >
              <Upload className="w-3 h-3 shrink-0" />
              <span>{lang === 'en' ? 'Import .cir/.sp' : '.cir/.sp Yükle'}</span>
            </button>
            {totalRefCount > 0 ? (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-bold">
                {refDevices.length > 0 ? `${refDevices.length}M (${pmosCount}P/${nmosCount}N)` : ''}
                {refDevices.length > 0 && refPassives.length > 0 ? ' + ' : ''}
                {refPassives.length > 0 ? `${refPassives.length}RC` : ''} · {uniqueNets.size}{' '}
                {lang === 'en' ? 'nets' : 'düğ'}
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                {lang === 'en' ? 'No M/R/C lines' : 'M/R/C satırı yok'}
              </span>
            )}
          </div>
        </div>

        {/* One-Click Template Chips */}
        <div className="flex flex-wrap gap-1.5">
          {LVS_TEMPLATES.map((tpl) => {
            const isSelected = matchedTemplate?.id === tpl.id;
            const shortLabel =
              tpl.id === 'inv'
                ? 'Inverter (2T)'
                : tpl.id === 'nand2'
                ? 'NAND2 (4T)'
                : tpl.id === 'nor2'
                ? 'NOR2 (4T)'
                : tpl.id === 'ota5t'
                ? '5T OTA (Op-Amp)'
                : tpl.id === 'cs_res'
                ? 'CS Amp + R'
                : tpl.id === 'rc_lpf'
                ? 'RC Filter'
                : 'CS Amp (3T)';
            return (
              <button
                key={tpl.id}
                onClick={() => onChangeRefNetlistText(tpl.netlist)}
                className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border transition ${
                  isSelected
                    ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200 shadow-sm'
                    : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:border-sky-500/70 hover:text-white'
                }`}
                title={lang === 'en' ? tpl.enTitle : tpl.trTitle}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>

        <textarea
          value={refNetlistText}
          onChange={(e) => onChangeRefNetlistText(e.target.value)}
          rows={5}
          spellCheck={false}
          placeholder="M1 OUT IN VDD VDD PMOS W=8 L=2&#10;M2 OUT IN GND GND NMOS W=6 L=2"
          className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 font-mono text-[11px] text-emerald-300 focus:outline-none focus:border-emerald-500 leading-relaxed resize-y"
        />

        {hierSummary.hasHierarchy && (
          <div
            data-testid="hierarchical-spice-sref-banner"
            className="p-2 rounded-lg bg-violet-950/35 border border-violet-500/40 text-[11px] font-mono text-violet-200 flex items-center gap-1.5"
          >
            <Box className="w-3.5 h-3.5 text-violet-300 shrink-0" />
            <span className="leading-snug">
              {lang === 'en'
                ? `Hierarchical SPICE detected: ${hierSummary.topBlockCount} subcell block(s) (${hierSummary.subcktDefCount} .subckt master) — preserved as SREF subcircuits on Layout.`
                : `Hiyerarşik SPICE algılandı: ${hierSummary.topBlockCount} alt devre bloğu (${hierSummary.subcktDefCount} .subckt tanımı) — Layout’ta gerçek SREF alt devre olarak korunur.`}
            </span>
          </div>
        )}

        {detectedSources.hasAnySources && (
          <div
            data-testid="imported-spice-sources-banner"
            className="p-2 rounded-lg bg-amber-950/35 border border-amber-500/40 text-[10px] font-mono text-amber-200 flex items-start gap-1.5"
          >
            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 leading-snug">
              <span className="font-bold text-amber-300">
                {lang === 'en'
                  ? 'Auto-detected SPICE Bias / AC Sources (loaded into Simulator): '
                  : 'Otomatik Algılanan SPICE Bias / AC Kaynakları (Simülatöre aktarılır): '}
              </span>
              {[
                detectedSources.vddVoltage !== undefined ? `VDD=${detectedSources.vddVoltage}V` : '',
                ...Object.entries(detectedSources.dcBiases).map(
                  ([n, v]) =>
                    `${n}=${v}V${
                      detectedSources.acInput === n
                        ? ' (AC+)'
                        : detectedSources.acRefInput === n
                        ? ' (AC−)'
                        : ''
                    }`
                ),
                ...detectedSources.currentBiases.map(
                  (c) => `${c.node}=${c.currentUa}µA(${c.direction === 'to_gnd' ? '↓GND' : '↑VDD'})`
                ),
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
        )}
      </div>

      {/* STEP 2: Generate Layout Actions (Two Clear Workflows) */}
      <div className="bg-slate-950/75 border border-slate-700/80 rounded-xl p-3 space-y-2">
        <div className="font-bold uppercase tracking-wider text-[10px] text-emerald-400 flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 flex items-center justify-center text-[9.5px] font-bold">
            2
          </span>
          <span>
            {lang === 'en'
              ? 'Build Layout on Canvas'
              : 'Tuvalde Layout Üret'}
          </span>
        </div>

        {/* Option A: 1-Click Auto-Place & Auto-Route */}
        <button
          onClick={() =>
            onGenerateSdlLayout(refDevices, true, matchedTemplate?.cellName, refPassives)
          }
          disabled={totalRefCount === 0}
          className="w-full text-left p-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 disabled:opacity-40 text-white shadow-sm transition group cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-xs flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'en'
                  ? 'Auto-Place & Auto-Route (M1–M4)'
                  : 'Otomatik Yerleştir ve Bağla (M1–M4)'}
              </span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-black/25 text-[9.5px] font-mono font-bold text-emerald-100 shrink-0">
              0 DRC · LVS ✓
            </span>
          </div>
          <p className="text-[10.5px] text-emerald-50/90 mt-1 leading-snug">
            {lang === 'en'
              ? 'Instantly places all MOSFETs, R/C passives, VDD/GND rails, and collision-free interconnects.'
              : 'Tüm MOSFETleri, R/C pasifleri, VDD/GND baralarını ve çakışmasız ara bağlantıları tek tıkla tamamlar.'}
          </p>
        </button>

        {/* Option B: Place Devices Only (Practice Manual Routing) */}
        <button
          onClick={() =>
            onGenerateSdlLayout(refDevices, false, matchedTemplate?.cellName, refPassives)
          }
          disabled={totalRefCount === 0}
          className="w-full text-left p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-800 disabled:opacity-40 border border-fuchsia-500/45 hover:border-fuchsia-400 text-slate-100 transition"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-xs text-fuchsia-200 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
              <span>
                {lang === 'en'
                  ? 'Place Devices Only (Manual Routing)'
                  : 'Sadece Elemanları Koy (Manuel Çizim)'}
              </span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-fuchsia-500/15 text-[9.5px] font-mono font-bold text-fuchsia-300 shrink-0">
              {lang === 'en' ? 'Practice' : 'Pratik'}
            </span>
          </div>
          <p className="text-[10.5px] text-slate-400 mt-1 leading-snug">
            {lang === 'en'
              ? 'Places MOSFETs, R/C passives & rails + live ratsnest guides so you wire them with Wire (W).'
              : 'MOSFET, R/C ve güç baralarını koyar; canlı kılavuz çizgilerini takip ederek Yol (W) ile bağlarsın.'}
          </p>
        </button>
      </div>

      {/* STEP 3: Live Routing Status / Unrouted Connections Checklist */}
      {totalRefCount > 0 && (
        <div className="bg-slate-800/50 border border-slate-700/80 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold uppercase tracking-wider text-[10px] text-amber-400 flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 flex items-center justify-center text-[9.5px] font-bold">
                3
              </span>
              <span>
                {lang === 'en'
                  ? 'Live Connection Checklist'
                  : 'Canlı Bağlantı Listesi'}
              </span>
            </span>

            {flylines.length > 0 && (
              <button
                onClick={() => onToggleShowFlylines(!showFlylines)}
                className={`px-2 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 transition ${
                  showFlylines
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                {showFlylines ? (
                  <Eye className="w-3 h-3" />
                ) : (
                  <EyeOff className="w-3 h-3" />
                )}
                <span>
                  {lang === 'en'
                    ? `Guides: ${showFlylines ? 'ON' : 'OFF'}`
                    : `Kılavuz: ${showFlylines ? 'AÇIK' : 'KAPALI'}`}
                </span>
              </button>
            )}
          </div>

          {flylines.length > 0 ? (
            <>
              <div className="p-2 rounded-lg bg-amber-950/35 border border-amber-500/35 text-[11px] text-amber-100/90 leading-snug flex items-start gap-2">
                <Waypoints className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-amber-300">
                    {flylines.length}{' '}
                    {lang === 'en'
                      ? 'connection(s) remaining:'
                      : 'bağlantı kaldı:'}
                  </span>{' '}
                  {lang === 'en'
                    ? 'Draw metal with Wire (W) between matching dots (PageUp/Down adds Auto-Vias). Hover any row to locate it on canvas.'
                    : 'Yol (W) aracıyla eşleşen noktaları birleştirin (PageUp/Down ile Otomatik Via eklenir). Satırın üzerine gelerek tuvalde görün.'}
                </div>
              </div>

              <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                {flylines.map((fl) => (
                  <div
                    key={fl.id}
                    onMouseEnter={() => {
                      if (!showFlylines) onToggleShowFlylines(true);
                      onHighlightFlyline(fl.id);
                    }}
                    onMouseLeave={() => onHighlightFlyline(null)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700/80 hover:border-amber-400/80 flex items-center justify-between gap-2 font-mono text-[11px] cursor-pointer transition"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: fl.color }}
                      />
                      <span className="font-bold text-white truncate">
                        {fl.netName}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-slate-300 shrink-0">
                      <span className="text-sky-300">{fl.fromPin}</span>
                      <span className="text-slate-500 mx-1">↔</span>
                      <span className="text-sky-300">{fl.toPin}</span>
                    </div>
                  </div>
                ))}
              </div>

              <button
                onClick={() =>
                  onGenerateSdlLayout(refDevices, true, matchedTemplate?.cellName, refPassives)
                }
                className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/50 text-emerald-200 font-bold text-[11px] flex items-center justify-center gap-1.5 transition"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'Auto-Route All Connections Now'
                    : 'Tüm Bağlantıları Şimdi Otomatik Tamamla'}
                </span>
              </button>
            </>
          ) : isAllConnectedClean ? (
            <div className="p-3 rounded-xl bg-emerald-950/45 border border-emerald-500/55 space-y-2.5">
              <div className="flex items-center gap-2 text-emerald-200">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold text-xs">
                    {lang === 'en'
                      ? 'All Nets Connected — LVS CLEAN!'
                      : 'Tüm Bağlantılar Tamam — LVS TEMİZ!'}
                  </div>
                  <div className="text-[10.5px] text-emerald-300/85 font-mono">
                    {lvsReport.matchedCount}/{lvsReport.refDeviceCount}{' '}
                    {lang === 'en' ? 'devices' : 'eleman'} ·{' '}
                    {drcCount === 0
                      ? lang === 'en'
                        ? 'DRC Clean (0)'
                        : 'DRC Temiz (0)'
                      : `DRC: ${drcCount}`}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={onOpenLvsTab}
                  className="py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-[10.5px] flex items-center justify-center gap-1 transition"
                >
                  <GitCompare className="w-3 h-3 text-fuchsia-400" />
                  <span>LVS</span>
                </button>
                <button
                  onClick={onOpen3DModal}
                  className="py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-[10.5px] flex items-center justify-center gap-1 transition"
                >
                  <Box className="w-3 h-3 text-sky-400" />
                  <span>{lang === 'en' ? '3D View' : '3B'}</span>
                </button>
                <button
                  onClick={onOpenSimTab}
                  className="py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-[10.5px] flex items-center justify-center gap-1 transition"
                >
                  <Activity className="w-3 h-3 text-emerald-400" />
                  <span>{lang === 'en' ? 'Simulate' : 'Simüle'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-700/70 text-[11px] text-slate-400 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                {lang === 'en'
                  ? 'Click one of the two build buttons above to generate this circuit on the canvas.'
                  : 'Bu devreyi tuvalde oluşturmak için yukarıdaki iki üretim düğmesinden birine tıklayın.'}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
