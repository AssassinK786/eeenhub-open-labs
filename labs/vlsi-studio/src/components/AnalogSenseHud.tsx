import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { Language, Rect } from '../types/vlsi';
import { AnalogMatchedPair, AnalogSenseReport } from '../engine/analogSenseEngine';

interface AnalogSenseHudProps {
  lang: Language;
  report: AnalogSenseReport;
  includeCouplingCaps: boolean;
  onToggleIncludeCouplingCaps: () => void;
  onFocusRect: (rect: Rect) => void;
  onSelectNetByName?: (netName: string) => void;
  onLoadExample?: (exampleId: string) => void;
  onOpenSpiceSim?: () => void;
  onClose: () => void;
  isCompactMobile?: boolean;
}

function mergePairBbox(pair: AnalogMatchedPair): Rect {
  const a = pair.legA.bbox;
  const b = pair.legB.bbox;
  const pad = 10;
  return {
    x1: Math.min(a.x1, b.x1) - pad,
    y1: Math.min(a.y1, b.y1) - pad,
    x2: Math.max(a.x2, b.x2) + pad,
    y2: Math.max(a.y2, b.y2) + pad,
  };
}

function scoreToneClass(score: number): { badge: string; bar: string; text: string } {
  if (score >= 85) {
    return {
      badge: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300',
      bar: 'bg-emerald-500',
      text: 'text-emerald-300',
    };
  }
  if (score >= 60) {
    return {
      badge: 'bg-amber-500/15 border-amber-500/50 text-amber-300',
      bar: 'bg-amber-500',
      text: 'text-amber-300',
    };
  }
  return {
    badge: 'bg-rose-500/15 border-rose-500/50 text-rose-300',
    bar: 'bg-rose-500',
    text: 'text-rose-300',
  };
}

export const AnalogSenseHud: React.FC<AnalogSenseHudProps> = ({
  lang,
  report,
  includeCouplingCaps,
  onToggleIncludeCouplingCaps,
  onFocusRect,
  onSelectNetByName,
  onLoadExample,
  onOpenSpiceSim,
  onClose,
  isCompactMobile = false,
}) => {
  const [collapsed, setCollapsed] = useState(isCompactMobile);
  const overallTone = scoreToneClass(report.artistryScore);

  const subMeters = [
    {
      key: 'sym',
      label: lang === 'en' ? 'Sym' : 'Simetri',
      value: report.symmetryScore,
    },
    {
      key: 'lod',
      label: lang === 'en' ? 'Dummy' : 'Dummy',
      value: report.dummyScore,
    },
    {
      key: 'bal',
      label: lang === 'en' ? 'ΔC Bal' : 'ΔC Deng',
      value: report.balanceScore,
    },
    {
      key: 'xtalk',
      label: lang === 'en' ? 'Xtalk' : 'Kuplaj',
      value: report.crosstalkScore,
    },
  ];

  return (
    <aside
      data-testid="analog-sense-hud"
      role="region"
      aria-label={lang === 'en' ? 'Analog Sense Live X-Ray' : 'Analog Sense Canlı Röntgen'}
      className={`pointer-events-auto absolute z-30 ${
        isCompactMobile
          ? 'left-2 right-2 bottom-16 max-w-none'
          : 'right-3 bottom-3 w-[304px]'
      } rounded-xl bg-slate-900/95 border border-slate-700/90 text-slate-100 shadow-2xl backdrop-blur-md overflow-hidden`}
    >
      {/* Instrument Header */}
      <div className="vlsi-chrome-header flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <Eye className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="text-xs font-semibold text-slate-100 truncate">
            {lang === 'en' ? 'Analog Sense' : 'Analog Sense'}
          </h2>
          <span
            data-testid="analog-sense-score-badge"
            className={`px-1.5 py-0.5 rounded-md border font-mono tabular-nums text-[11px] font-bold shrink-0 ${overallTone.badge}`}
          >
            {report.artistryScore}/100
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={
              collapsed
                ? lang === 'en'
                  ? 'Expand Analog Sense panel'
                  : 'Analog Sense panelini genişlet'
                : lang === 'en'
                  ? 'Collapse Analog Sense panel'
                  : 'Analog Sense panelini daralt'
            }
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            {collapsed ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close Analog Sense' : 'Analog Sense’i Kapat'}
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
        <div className="p-2.5 space-y-2 max-h-[46vh] overflow-y-auto">
          {/* 4 Sub-Meters */}
          <div className="grid grid-cols-4 gap-1.5">
            {subMeters.map((m) => {
              const t = scoreToneClass(m.value);
              return (
                <div
                  key={m.key}
                  className="rounded-lg bg-slate-950/75 border border-slate-800 px-2 py-1.5"
                >
                  <div className="text-[11px] text-slate-400 leading-tight truncate">{m.label}</div>
                  <div className={`font-mono tabular-nums text-xs font-bold mt-0.5 ${t.text}`}>
                    {m.value}
                  </div>
                  <div className="mt-1 h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${t.bar}`}
                      style={{ width: `${Math.max(4, Math.min(100, m.value))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Mentor Tip */}
          <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2.5 py-2 flex items-start gap-2">
            <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed text-slate-200">
              {lang === 'en' ? report.mentorTipEn : report.mentorTipTr}
            </p>
          </div>

          {/* Matched Analog Pairs */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
              <span>
                {lang === 'en'
                  ? `Matched Pairs (${report.matchedPairs.length})`
                  : `Eşleşik Çiftler (${report.matchedPairs.length})`}
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                {lang === 'en'
                  ? `Edges: ${report.protectedEdgeCount} ok · ${report.exposedEdgeCount} bare`
                  : `Kenar: ${report.protectedEdgeCount} ok · ${report.exposedEdgeCount} açık`}
              </span>
            </div>

            {report.matchedPairs.length === 0 ? (
              <div className="rounded-lg bg-slate-950/65 border border-slate-800 px-2.5 py-2 space-y-2">
                <p className="text-xs text-slate-400 leading-relaxed">
                  {lang === 'en'
                    ? 'No differential pair or current mirror in this cell yet. Load an analog layout or drag transistors to inspect live symmetry.'
                    : 'Bu hücrede henüz fark çifti veya akım aynası yok. Canlı simetriyi görmek için analog bir devre açın.'}
                </p>
                {onLoadExample && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="analog-sense-load-ota-btn"
                      onClick={() => onLoadExample('ota_5t_diff')}
                      className="px-2 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-[11px] font-medium text-slate-100 transition cursor-pointer"
                    >
                      {lang === 'en' ? '5T Diff OTA' : '5T Fark OTA'}
                    </button>
                    <button
                      type="button"
                      data-testid="analog-sense-load-miller-btn"
                      onClick={() => onLoadExample('miller_opamp_2stg')}
                      className="px-2 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-[11px] font-medium text-slate-100 transition cursor-pointer"
                    >
                      {lang === 'en' ? 'Miller Op-Amp' : 'Miller Op-Amp'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadExample('current_mirror_1to2')}
                      className="px-2 py-1 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-[11px] font-medium text-slate-100 transition cursor-pointer"
                    >
                      {lang === 'en' ? '1:2 Mirror' : '1:2 Ayna'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {report.matchedPairs.slice(0, 6).map((pair) => {
                  const statusBadge =
                    pair.status === 'common_centroid'
                      ? {
                          cls: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300',
                          txt: lang === 'en' ? 'CC Lock' : 'CC Kilit',
                        }
                      : pair.status === 'aligned'
                        ? {
                            cls: 'bg-sky-500/15 border-sky-500/50 text-sky-300',
                            txt: lang === 'en' ? 'Aligned' : 'Hizalı',
                          }
                        : {
                            cls: 'bg-amber-500/15 border-amber-500/50 text-amber-300',
                            txt: lang === 'en' ? 'Offset' : 'Kayık',
                          };
                  return (
                    <button
                      key={pair.id}
                      type="button"
                      onClick={() => onFocusRect(mergePairBbox(pair))}
                      className="w-full text-left rounded-lg bg-slate-950/75 hover:bg-slate-800/80 border border-slate-800 hover:border-sky-500/60 px-2.5 py-2 transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-100 truncate flex items-center gap-1.5">
                          <Crosshair className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="truncate">{pair.label}</span>
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold shrink-0 ${statusBadge.cls}`}
                        >
                          {statusBadge.txt}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums text-[11px] text-slate-300">
                        <span>Δ={pair.centroidDistUm.toFixed(2)}µm</span>
                        <span>Vos≈{pair.estVosMv.toFixed(1)}mV</span>
                        <span>ΔC={pair.deltaCapFf.toFixed(2)}fF</span>
                        {pair.kind === 'current_mirror' && (
                          <span className="text-slate-400">1:{pair.widthRatio.toFixed(2)}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Inter-Net Coupling (C_c) Hotspots & BSIM4 PEX Toggle */}
          <div className="space-y-1.5 pt-1 border-t border-slate-800">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
              <span className="flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                {lang === 'en'
                  ? `Coupling C_c (${report.couplingCaps.length})`
                  : `Kuplaj C_c (${report.couplingCaps.length})`}
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                Σ {report.totalCouplingCapFf.toFixed(2)} fF
              </span>
            </div>

            {report.couplingCaps.length > 0 ? (
              <div className="space-y-1">
                {report.couplingCaps.slice(0, 4).map((cc) => (
                  <button
                    key={`${cc.netA}-${cc.netB}`}
                    type="button"
                    onClick={() => onSelectNetByName?.(cc.netA)}
                    className="w-full flex items-center justify-between gap-2 rounded-md bg-slate-950/70 hover:bg-slate-800/80 border border-slate-800 px-2 py-1 text-left transition cursor-pointer"
                  >
                    <span className="font-mono text-[11px] text-slate-200 truncate flex items-center gap-1.5">
                      {cc.isSensitive ? (
                        <ShieldAlert className="w-3 h-3 text-amber-400 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3 text-sky-400 shrink-0" />
                      )}
                      <span className="truncate">
                        {cc.netA} ↔ {cc.netB}
                      </span>
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[11px] font-semibold shrink-0 ${
                        cc.isSensitive ? 'text-amber-300' : 'text-sky-300'
                      }`}
                    >
                      {cc.capFf.toFixed(2)} fF
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                {lang === 'en'
                  ? 'Minimal inter-net capacitive coupling (< 0.02 fF).'
                  : 'Hatlar arası kapasitif kuplaj ihmal edilebilir (< 0.02 fF).'}
              </p>
            )}
          </div>
        </div>

        {/* Pinned BSIM4 PEX Inter-Net C_c Injection Footer (Always 1-click visible without scrolling!) */}
        <div className="px-2.5 py-2 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="analog-sense-inject-cc-toggle"
            onClick={onToggleIncludeCouplingCaps}
            aria-pressed={includeCouplingCaps}
            className={`flex-1 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition cursor-pointer ${
              includeCouplingCaps
                ? 'bg-emerald-700 hover:bg-emerald-600 border-emerald-500 text-white'
                : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700/85 text-slate-100'
            }`}
          >
            <span className="text-[11px] font-semibold truncate">
              {lang === 'en' ? 'Inject C_c into BSIM4 PEX' : 'C_c’yi BSIM4 PEX’e Ekle'}
            </span>
            <span className="font-mono tabular-nums text-[11px] font-bold shrink-0">
              {includeCouplingCaps
                ? lang === 'en'
                  ? 'ON'
                  : 'AÇIK'
                : lang === 'en'
                  ? 'OFF'
                  : 'KAPALI'}
            </span>
          </button>

          {onOpenSpiceSim && (
            <button
              type="button"
              onClick={onOpenSpiceSim}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-[11px] font-semibold text-slate-100 flex items-center gap-1 shrink-0 transition cursor-pointer"
              title={
                lang === 'en'
                  ? 'Open Pro SPICE (.AC / .TRAN / .NOISE)'
                  : 'Pro SPICE (.AC / .TRAN / .NOISE) Aç'
              }
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>SPICE</span>
            </button>
          )}
        </div>
        </>
      )}
    </aside>
  );
};
