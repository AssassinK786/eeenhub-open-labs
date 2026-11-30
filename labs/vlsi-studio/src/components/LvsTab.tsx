import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  GitCompare,
  Wand2,
  XCircle,
} from 'lucide-react';
import { ExtractionResult, Language, TechFile } from '../types/vlsi';
import {
  buildReferenceNetlistFromExtraction,
  LVS_TEMPLATES,
  LvsReport,
} from '../engine/lvsEngine';

interface LvsTabProps {
  lang: Language;
  cellName: string;
  tech: TechFile;
  extraction: ExtractionResult;
  refNetlistText: string;
  onChangeRefNetlistText: (text: string) => void;
  lvsReport: LvsReport;
  onHighlightMosfet: (mosId: string | null) => void;
  onHighlightNet: (netName: string | null) => void;
  onOpenSpiceToLayout: () => void;
}

export const LvsTab: React.FC<LvsTabProps> = ({
  lang,
  cellName,
  extraction,
  refNetlistText,
  onChangeRefNetlistText,
  lvsReport,
  onHighlightMosfet,
  onHighlightNet,
  onOpenSpiceToLayout,
}) => {
  const handleSelectTemplate = (templateId: string) => {
    const tpl = LVS_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    onChangeRefNetlistText(tpl.netlist);
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      {/* LVS Verdict Hero Card */}
      <div
        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
          lvsReport.status === 'pass'
            ? 'bg-emerald-950/50 border-emerald-500/60 text-emerald-200'
            : lvsReport.status === 'fail'
            ? 'bg-rose-950/50 border-rose-500/60 text-rose-200'
            : 'bg-slate-800/60 border-slate-700 text-slate-300'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {lvsReport.status === 'pass' ? (
            <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
          ) : lvsReport.status === 'fail' ? (
            <XCircle className="w-6 h-6 text-rose-400 shrink-0" />
          ) : (
            <GitCompare className="w-6 h-6 text-sky-400 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="font-bold text-sm leading-tight">
              {lvsReport.status === 'pass'
                ? lang === 'en'
                  ? 'LVS CLEAN — Schematic Matches Layout!'
                  : 'LVS TEMİZ — Şema ve Layout %100 Eşleşti!'
                : lvsReport.status === 'fail'
                ? lang === 'en'
                  ? `LVS MISMATCH (${lvsReport.issues.length} issue${
                      lvsReport.issues.length === 1 ? '' : 's'
                    })`
                  : `LVS UYUMSUZ (${lvsReport.issues.length} hata/uyarı)`
                : lang === 'en'
                ? 'Load or Paste a Golden SPICE Netlist'
                : 'Referans SPICE Netlist Yükleyin veya Yapıştırın'}
            </div>
            <div className="text-[11px] opacity-85 font-mono mt-0.5">
              {(() => {
                const hasPas = lvsReport.refPassiveCount > 0 || lvsReport.layoutPassiveCount > 0;
                const refTxt = hasPas
                  ? `${lvsReport.refMosCount}M + ${lvsReport.refPassiveCount}RC`
                  : `${lvsReport.refMosCount} MOS`;
                const layTxt = hasPas
                  ? `${lvsReport.layoutMosCount}M + ${lvsReport.layoutPassiveCount}RC`
                  : `${lvsReport.layoutMosCount} (${lvsReport.layoutRawDeviceCount} ${
                      lang === 'en' ? 'raw' : 'ham'
                    })`;
                return lang === 'en'
                  ? `Ref: ${refTxt} | Layout: ${layTxt} | Matched: ${lvsReport.matchedCount}/${lvsReport.refDeviceCount}`
                  : `Ref: ${refTxt} | Çizim: ${layTxt} | Eşleşen: ${lvsReport.matchedCount}/${lvsReport.refDeviceCount}`;
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* Golden SPICE Reference Netlist Editor (Pure Verification) */}
      <div className="bg-slate-800/50 border border-slate-700/80 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold uppercase tracking-wider text-[10px] text-sky-400">
            {lang === 'en'
              ? 'Golden Reference Schematic (SPICE)'
              : 'Altın Referans Şema (SPICE)'}
          </span>
          <button
            onClick={() =>
              onChangeRefNetlistText(
                buildReferenceNetlistFromExtraction(extraction, cellName)
              )
            }
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-700 border border-slate-700 text-[10.5px] font-semibold text-sky-300"
            title={
              lang === 'en'
                ? 'Capture the current extracted layout netlist as your Golden LVS Reference'
                : 'Mevcut çizimin netlistini Altın Referans olarak yakala'
            }
          >
            <Camera className="w-3 h-3" />
            <span>{lang === 'en' ? 'Capture Current' : 'Mevcudu Yakala'}</span>
          </button>
        </div>

        <p className="text-[10.5px] text-slate-400 leading-snug">
          {lang === 'en'
            ? 'Compares your current canvas layout against this reference SPICE netlist (checks topology, pins, shorts/opens & W/L).'
            : 'Tuvaldeki mevcut çiziminizi bu referans SPICE netlist ile karşılaştırır (topoloji, pinler, kısa/açık devre ve W/L kontrolü).'}
        </p>

        <select
          defaultValue=""
          onChange={(e) => {
            if (e.target.value) handleSelectTemplate(e.target.value);
          }}
          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-sky-500"
        >
          <option value="" disabled>
            {lang === 'en'
              ? '— Load Built-in Golden Reference Template —'
              : '— Hazır Referans Şema Şablonu Yükle —'}
          </option>
          {LVS_TEMPLATES.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {lang === 'en' ? tpl.enTitle : tpl.trTitle}
            </option>
          ))}
        </select>

        <textarea
          value={refNetlistText}
          onChange={(e) => onChangeRefNetlistText(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder="M1 OUT IN VDD VDD PMOS W=8 L=2&#10;M2 OUT IN GND GND NMOS W=6 L=2"
          className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 font-mono text-[11px] text-emerald-300 focus:outline-none focus:border-sky-500 leading-relaxed resize-y"
        />
      </div>

      {/* LVS Issues List */}
      {lvsReport.issues.length > 0 && (
        <div className="space-y-1.5">
          <div className="font-bold uppercase tracking-wider text-[10px] text-rose-400">
            {lang === 'en'
              ? `LVS Diagnostics (${lvsReport.issues.length})`
              : `LVS Hata / Uyarıları (${lvsReport.issues.length})`}
          </div>
          {lvsReport.issues.map((iss) => (
            <div
              key={iss.id}
              onMouseEnter={() => {
                if (iss.highlightMosfetId) onHighlightMosfet(iss.highlightMosfetId);
                if (iss.highlightNetName) onHighlightNet(iss.highlightNetName);
              }}
              onMouseLeave={() => {
                onHighlightMosfet(null);
                onHighlightNet(null);
              }}
              className={`p-2.5 rounded-lg border cursor-pointer transition ${
                iss.severity === 'error'
                  ? 'bg-rose-950/40 border-rose-700/70 hover:border-rose-400'
                  : 'bg-amber-950/40 border-amber-700/70 hover:border-amber-400'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold mb-0.5">
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 ${
                    iss.severity === 'error' ? 'text-rose-400' : 'text-amber-400'
                  }`}
                />
                <span
                  className={
                    iss.severity === 'error' ? 'text-rose-200' : 'text-amber-200'
                  }
                >
                  {iss.title}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">{iss.message}</p>
            </div>
          ))}
        </div>
      )}

      {/* Device-to-Device Matching Table (MOSFETs + R/C Passives!) */}
      {(lvsReport.matchedPairs.length > 0 || lvsReport.matchedPassives.length > 0) && (
        <div className="space-y-1.5">
          <div className="font-bold uppercase tracking-wider text-[10px] text-sky-400">
            {lang === 'en'
              ? 'Device Correspondence (Parallel Folding + R/C)'
              : 'Cihaz Eşleşmeleri (Paralel Parmak + R/C)'}
          </div>
          <div className="space-y-1">
            {lvsReport.matchedPairs.map((mp, i) => (
              <div
                key={`${mp.ref.id}-${i}`}
                onMouseEnter={() => onHighlightMosfet(mp.layout.primaryMosfet.id)}
                onMouseLeave={() => onHighlightMosfet(null)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800/60 border border-slate-700/70 hover:border-sky-500/70 flex items-center justify-between gap-2 font-mono text-[11px] cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <span className="font-bold text-white">{mp.ref.id}</span>
                  <span className="text-slate-500">↔</span>
                  <span className="text-sky-300">{mp.layout.id}</span>
                  <span className="text-[10px] text-slate-400">
                    ({mp.ref.type.toUpperCase()})
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                      mp.pinMatch
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {mp.pinMatch ? 'PIN ✓' : 'PIN ✗'}
                  </span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                      mp.wMatch && mp.lMatch
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {mp.wMatch && mp.lMatch ? 'W/L ✓' : 'W/L !'}
                  </span>
                </div>
              </div>
            ))}
            {lvsReport.matchedPassives.map((mp, i) => (
              <div
                key={`pas-${mp.ref.id}-${i}`}
                onMouseEnter={() => onHighlightNet(mp.layout.netA)}
                onMouseLeave={() => onHighlightNet(null)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800/60 border border-slate-700/70 hover:border-amber-500/70 flex items-center justify-between gap-2 font-mono text-[11px] cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <span className="font-bold text-white">{mp.ref.id}</span>
                  <span className="text-slate-500">↔</span>
                  <span className={mp.ref.kind === 'res' ? 'text-amber-300' : 'text-cyan-300'}>
                    {mp.layout.id}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    ({mp.ref.kind === 'res' ? 'RES' : mp.layout.topology.toUpperCase()} {mp.layout.valueText})
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                      mp.pinMatch
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {mp.pinMatch ? 'PIN ✓' : 'PIN ✗'}
                  </span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                      mp.valueMatch
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {mp.valueMatch ? 'VAL ✓' : 'VAL !'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Net Equivalence Badges */}
      {lvsReport.netSummaries.length > 0 && (
        <div className="space-y-1.5">
          <div className="font-bold uppercase tracking-wider text-[10px] text-slate-400">
            {lang === 'en' ? 'Net Equivalence' : 'Düğüm Eşleşmeleri'}
          </div>
          <div className="flex flex-wrap gap-1">
            {lvsReport.netSummaries.map((ns) => (
              <span
                key={ns.refNet}
                onClick={() =>
                  ns.layoutNets[0] && onHighlightNet(ns.layoutNets[0])
                }
                className={`px-2 py-0.5 rounded font-mono text-[10.5px] border cursor-pointer ${
                  ns.status === 'matched'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : ns.status === 'open' || ns.status === 'short'
                    ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {ns.refNet}
                {ns.layoutNets.length > 0 && ns.layoutNets[0] !== ns.refNet
                  ? ` → ${ns.layoutNets.join(',')}`
                  : ''}
                {ns.status === 'matched'
                  ? ' ✓'
                  : ns.status === 'open'
                  ? ' (OPEN)'
                  : ns.status === 'short'
                  ? ' (SHORT)'
                  : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Clean Cross-Link Footer to SPICE → Layout Builder */}
      <div className="pt-1">
        <button
          onClick={onOpenSpiceToLayout}
          className="w-full p-2.5 rounded-xl bg-slate-950/70 hover:bg-slate-800/80 border border-slate-800 hover:border-emerald-500/45 flex items-center justify-between gap-2 text-left transition group"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Wand2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[11px] text-slate-300 group-hover:text-white truncate">
              {lang === 'en'
                ? 'Want to build a layout from SPICE instead?'
                : 'Bunun yerine SPICE netlistten devre mi üretmek istiyorsunuz?'}
            </span>
          </div>
          <span className="text-[10.5px] font-bold text-emerald-400 flex items-center gap-0.5 shrink-0">
            <span>{lang === 'en' ? 'SPICE → Layout' : 'SPICE → Çizim'}</span>
            <ArrowRight className="w-3 h-3" />
          </span>
        </button>
      </div>
    </div>
  );
};
