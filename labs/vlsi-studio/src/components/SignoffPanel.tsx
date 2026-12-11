import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Grid3x3,
  HelpCircle,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Language, LayerId, Rect } from '../types/vlsi';
import { SignoffReport } from '../engine/signoffEngine';
import {
  getGuideText,
  resolveVerificationGuide,
  SIGN_OFF_SECTION_GUIDES,
  VerificationRuleGuide,
} from '../data/verificationGuides';

interface SignoffPanelProps {
  lang: Language;
  report: SignoffReport;
  heatmapMode: 'none' | 'latchup' | 'density';
  onChangeHeatmapMode: (mode: 'none' | 'latchup' | 'density') => void;
  hasDummyFill: boolean;
  onGenerateDummyFill: (layer: LayerId) => void;
  onGenerateDummyFillLayers?: (layers: LayerId[]) => void;
  onClearDummyFill: () => void;
  onFocusRect: (rect: Rect) => void;
}

const SHORT_METAL_TAG: Partial<Record<LayerId, string>> = {
  metal1: 'M1',
  metal2: 'M2',
  metal3: 'M3',
  metal4: 'M4',
  metal5: 'M5',
  metal6: 'M6',
};

const GuideInfoBox: React.FC<{
  guide: VerificationRuleGuide;
  lang: Language;
}> = ({ guide, lang }) => {
  const txt = getGuideText(guide, lang);
  return (
    <div className="p-2.5 rounded-lg bg-slate-950/95 border border-sky-500/45 text-[10.5px] space-y-1.5 text-slate-200 leading-relaxed">
      <div className="flex items-center justify-between gap-1.5">
        <span className="font-bold text-sky-300">{txt.title}</span>
        <span className="px-1.5 py-0.2 rounded bg-sky-500/20 border border-sky-400/35 text-[9px] font-mono font-bold text-sky-200 shrink-0">
          {guide.badge}
        </span>
      </div>
      <div>
        <span className="font-bold text-slate-100">
          {lang === 'en' ? 'What is it? ' : 'Nedir? '}
        </span>
        <span className="text-slate-300">{txt.what}</span>
      </div>
      <div>
        <span className="font-bold text-amber-300">
          {lang === 'en' ? 'Why is it an error? ' : 'Neden hata ki? '}
        </span>
        <span className="text-slate-300">{txt.why}</span>
      </div>
      <div>
        <span className="font-bold text-emerald-300">
          {lang === 'en' ? 'How to fix: ' : 'Nasıl düzeltilir: '}
        </span>
        <span className="text-slate-200">{txt.fix}</span>
      </div>
    </div>
  );
};

const SectionStatusPill: React.FC<{
  status: 'pass' | 'warn' | 'fail';
  lang: Language;
  count?: number;
}> = ({ status, lang, count }) => {
  if (status === 'pass') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-emerald-300 text-[9.5px] font-extrabold tracking-wide shrink-0">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>{lang === 'en' ? 'PASS' : 'TEMİZ'}</span>
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[9.5px] font-extrabold tracking-wide shrink-0">
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span>
          {lang === 'en' ? 'WARN' : 'UYARI'}
          {count && count > 0 ? ` (${count})` : ''}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/60 text-rose-200 text-[9.5px] font-extrabold tracking-wide shrink-0">
      <XCircle className="w-3 h-3 shrink-0" />
      <span>
        {lang === 'en' ? 'FAIL' : 'HATA'}
        {count && count > 0 ? ` (${count})` : ''}
      </span>
    </span>
  );
};

export const SignoffPanel: React.FC<SignoffPanelProps> = ({
  lang,
  report,
  heatmapMode,
  onChangeHeatmapMode,
  hasDummyFill,
  onGenerateDummyFill,
  onGenerateDummyFillLayers,
  onClearDummyFill,
  onFocusRect,
}) => {
  const [openHelpId, setOpenHelpId] = useState<string | null>(null);
  const toggleHelp = (id: string) =>
    setOpenHelpId((cur) => (cur === id ? null : id));

  const errCount = report.issues.filter((i) => i.severity === 'error').length;
  const warnCount = report.issues.filter((i) => i.severity === 'warning').length;

  const latchupFailCount = report.latchupMetrics.filter((m) => m.status === 'fail').length;
  const latchupWarnCount = report.latchupMetrics.filter((m) => m.status === 'warn').length;
  const latchupStatus: 'pass' | 'warn' | 'fail' =
    latchupFailCount > 0 ? 'fail' : latchupWarnCount > 0 ? 'warn' : 'pass';

  const lowDensityLayers = report.densitySummaries
    .filter((ds) => ds.globalDensityPct < 20)
    .map((ds) => ds.layer);
  const highDensityLayers = report.densitySummaries
    .filter((ds) => ds.globalDensityPct > 80)
    .map((ds) => ds.layer);
  const densityIssueCount = lowDensityLayers.length + highDensityLayers.length;
  const densityStatus: 'pass' | 'warn' | 'fail' =
    densityIssueCount > 0 ? 'warn' : 'pass';

  const antennaFailCount = report.antennaMetrics.filter((a) => a.status === 'fail').length;
  const antennaWarnCount = report.antennaMetrics.filter((a) => a.status === 'warn').length;
  const antennaStatus: 'pass' | 'warn' | 'fail' =
    antennaFailCount > 0 ? 'fail' : antennaWarnCount > 0 ? 'warn' : 'pass';

  const ercIssues = report.issues.filter((i) => i.category === 'erc');
  const ercStatus: 'pass' | 'warn' | 'fail' =
    ercIssues.some((i) => i.severity === 'error')
      ? 'fail'
      : ercIssues.length > 0
      ? 'warn'
      : 'pass';

  // Quick-fill layer pills: all active metal layers on the die (fallback M1, M2)
  const fillableLayers: LayerId[] =
    report.densitySummaries.length > 0
      ? report.densitySummaries.map((d) => d.layer)
      : ['metal1', 'metal2'];

  const handleFillLowLayers = () => {
    if (lowDensityLayers.length === 0) return;
    if (onGenerateDummyFillLayers) {
      onGenerateDummyFillLayers(lowDensityLayers);
    } else {
      onGenerateDummyFill(lowDensityLayers[0]);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      {/* Verdict Hero */}
      <div
        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
          report.status === 'pass'
            ? 'bg-emerald-950/50 border-emerald-500/60 text-emerald-200'
            : report.status === 'warn'
            ? 'bg-amber-950/50 border-amber-500/60 text-amber-200'
            : 'bg-rose-950/50 border-rose-500/60 text-rose-200'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {report.status === 'pass' ? (
            <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert
              className={`w-6 h-6 shrink-0 ${
                report.status === 'warn' ? 'text-amber-400' : 'text-rose-400'
              }`}
            />
          )}
          <div className="min-w-0">
            <div className="font-bold text-sm leading-tight">
              {report.status === 'pass'
                ? lang === 'en'
                  ? 'Tapeout Sign-Off CLEAN!'
                  : 'Dökümhane Sign-Off TEMİZ!'
                : report.status === 'warn'
                ? lang === 'en'
                  ? `Sign-Off Warnings (${warnCount})`
                  : `Sign-Off Uyarıları (${warnCount})`
                : lang === 'en'
                ? `Sign-Off Violations (${errCount} err, ${warnCount} warn)`
                : `Sign-Off İhlalleri (${errCount} hata, ${warnCount} uyarı)`}
            </div>
            <div className="text-[10.5px] opacity-85 font-mono mt-0.5">
              {lang === 'en'
                ? 'Click any (?) to learn what each rule means & how to fix'
                : 'Her kuralın ne olduğunu görmek için (?) simgesine tıklayın'}
            </div>
          </div>
        </div>
      </div>

      {/* Canvas Heatmap Overlay Controls */}
      <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5 space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          {heatmapMode !== 'none' ? (
            <Eye className="w-3 h-3 text-amber-400" />
          ) : (
            <EyeOff className="w-3 h-3 text-slate-500" />
          )}
          <span>
            {lang === 'en'
              ? 'Live Canvas Sign-Off Heatmap Overlay'
              : 'Canlı Tuval Isı Haritası Katmanı'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            onClick={() => onChangeHeatmapMode('none')}
            className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold border transition ${
              heatmapMode === 'none'
                ? 'bg-slate-700 border-slate-500 text-white'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            {lang === 'en' ? 'Off' : 'Kapalı'}
          </button>
          <button
            onClick={() =>
              onChangeHeatmapMode(heatmapMode === 'latchup' ? 'none' : 'latchup')
            }
            className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold border flex items-center justify-center gap-1 transition ${
              heatmapMode === 'latchup'
                ? 'bg-rose-600/30 border-rose-400 text-rose-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-rose-200'
            }`}
          >
            <Flame className="w-3 h-3" />
            <span>Latch-Up</span>
          </button>
          <button
            onClick={() =>
              onChangeHeatmapMode(heatmapMode === 'density' ? 'none' : 'density')
            }
            className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold border flex items-center justify-center gap-1 transition ${
              heatmapMode === 'density'
                ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-sky-200'
            }`}
          >
            <Grid3x3 className="w-3 h-3" />
            <span>{lang === 'en' ? 'Density' : 'Yoğunluk'}</span>
          </button>
        </div>
      </div>

      {/* 1. Latch-Up Tap-Distance Section */}
      <div
        className={`rounded-xl p-3 space-y-2 border ${
          latchupStatus === 'pass'
            ? 'bg-emerald-950/20 border-emerald-700/45'
            : latchupStatus === 'warn'
            ? 'bg-amber-950/25 border-amber-600/50'
            : 'bg-rose-950/30 border-rose-600/60'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {latchupStatus === 'pass' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Flame
                className={`w-3.5 h-3.5 shrink-0 ${
                  latchupStatus === 'fail' ? 'text-rose-400' : 'text-amber-400'
                }`}
              />
            )}
            <span
              className={`font-bold uppercase tracking-wider text-[10px] truncate ${
                latchupStatus === 'pass'
                  ? 'text-emerald-300'
                  : latchupStatus === 'warn'
                  ? 'text-amber-300'
                  : 'text-rose-300'
              }`}
            >
              {lang === 'en'
                ? 'Latch-Up Well/Sub Tap'
                : 'Latch-Up Kuyu/Alttaş Tap'}
            </span>
            <button
              type="button"
              onClick={() => toggleHelp('sec-latchup')}
              data-testid="help-btn-latchup"
              className={`p-0.5 rounded-full transition shrink-0 ${
                openHelpId === 'sec-latchup'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
              }`}
              title={
                lang === 'en'
                  ? 'What is Latch-Up & why do we need Well/Substrate Taps?'
                  : 'Latch-Up nedir ve neden Kuyu/Alttaş Tap gerekir?'
              }
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <SectionStatusPill
              status={latchupStatus}
              lang={lang}
              count={latchupFailCount || latchupWarnCount}
            />
          </div>
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
          <span>
            {lang === 'en' ? 'Max tap distance:' : 'Maks tap mesafesi:'}
          </span>
          <span>
            <b
              className={
                latchupStatus === 'fail'
                  ? 'text-rose-400'
                  : latchupStatus === 'warn'
                  ? 'text-amber-300'
                  : 'text-emerald-400'
              }
            >
              {report.latchupMetrics.some((m) => !Number.isFinite(m.distanceUm))
                ? lang === 'en'
                  ? 'MISSING TAP'
                  : 'TAP EKSİK'
                : `${report.maxObservedTapDistUm.toFixed(2)}µm`}
            </b>{' '}
            / {report.maxTapDistanceLimitUm}µm
          </span>
        </div>

        {openHelpId === 'sec-latchup' && (
          <GuideInfoBox guide={SIGN_OFF_SECTION_GUIDES.latchup} lang={lang} />
        )}

        {report.latchupMetrics.length === 0 ? (
          <div className="text-[11px] text-slate-400">
            {lang === 'en' ? 'No MOSFETs extracted yet.' : 'Henüz MOSFET yok.'}
          </div>
        ) : (
          <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
            {report.latchupMetrics.map((m) => (
              <button
                key={m.mosId}
                onClick={() => onFocusRect(m.bbox)}
                className="w-full px-2 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 flex items-center justify-between font-mono text-[10.5px] transition"
              >
                <span className="text-slate-200 flex items-center gap-1.5 min-w-0 truncate">
                  {m.status === 'pass' ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : m.status === 'warn' ? (
                    <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
                  )}
                  <span className="truncate">
                    <b>{m.mosId}</b> ({m.mosType.toUpperCase()} → {m.requiredTap.toUpperCase()})
                  </span>
                </span>
                <span
                  className={`font-bold shrink-0 ${
                    m.status === 'pass'
                      ? 'text-emerald-400'
                      : m.status === 'warn'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {Number.isFinite(m.distanceUm)
                    ? `${m.distanceUm.toFixed(2)}µm`
                    : lang === 'en'
                    ? 'NO TAP!'
                    : 'TAP YOK!'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. CMP Metal Density + Per-Layer & All-Layer 1-Click Dummy Metal Fill */}
      <div
        className={`rounded-xl p-3 space-y-2.5 border ${
          densityStatus === 'pass'
            ? 'bg-emerald-950/20 border-emerald-700/45'
            : 'bg-amber-950/20 border-amber-600/50'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {densityStatus === 'pass' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Grid3x3 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            <span
              className={`font-bold uppercase tracking-wider text-[10px] truncate ${
                densityStatus === 'pass' ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {lang === 'en'
                ? 'CMP Metal Density (20%–80%)'
                : 'CMP Metal Yoğunluğu (%20–%80)'}
            </span>
            <button
              type="button"
              onClick={() => toggleHelp('sec-density')}
              data-testid="help-btn-density"
              className={`p-0.5 rounded-full transition shrink-0 ${
                openHelpId === 'sec-density'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
              }`}
              title={
                lang === 'en'
                  ? 'What is CMP Metal Density & Dummy Fill?'
                  : 'CMP Metal Yoğunluğu ve Dummy Fill nedir?'
              }
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>
          <SectionStatusPill
            status={densityStatus}
            lang={lang}
            count={densityIssueCount}
          />
        </div>

        {openHelpId === 'sec-density' && (
          <GuideInfoBox guide={SIGN_OFF_SECTION_GUIDES.density} lang={lang} />
        )}

        {report.densitySummaries.length === 0 ? (
          <div className="text-[11px] text-slate-400">
            {lang === 'en' ? 'No metal layers drawn yet.' : 'Henüz metal katmanı yok.'}
          </div>
        ) : (
          <div className="space-y-2">
            {report.densitySummaries.map((ds) => {
              const isLow = ds.globalDensityPct < 20;
              const isHigh = ds.globalDensityPct > 80;
              const isOk = !isLow && !isHigh;
              const shortTag = SHORT_METAL_TAG[ds.layer] || ds.layer.toUpperCase();
              return (
                <div key={ds.layer} className="space-y-1">
                  <div className="flex items-center justify-between gap-1.5 font-mono text-[10.5px]">
                    <span className="font-bold text-slate-200 flex items-center gap-1">
                      {isOk ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                      )}
                      <span>{ds.layer.toUpperCase()}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          isOk
                            ? 'text-emerald-300 font-bold'
                            : 'text-amber-300 font-bold'
                        }
                      >
                        {ds.globalDensityPct.toFixed(1)}%{' '}
                        <span className="text-slate-500 font-normal">
                          ({ds.minTilePct.toFixed(0)}–{ds.maxTilePct.toFixed(0)}%)
                        </span>
                      </span>
                      {isLow && (
                        <button
                          type="button"
                          onClick={() => onGenerateDummyFill(ds.layer)}
                          data-testid={`dummy-fill-btn-${ds.layer}`}
                          className="px-1.5 py-0.5 rounded bg-sky-600/35 hover:bg-sky-500/50 border border-sky-400/60 text-sky-100 font-sans font-bold text-[9.5px] transition shrink-0"
                          title={
                            lang === 'en'
                              ? `Insert DRC-clean floating ${ds.layer.toUpperCase()} dummy fill tiles`
                              : `${ds.layer.toUpperCase()} için DRC-temiz yüzen dummy dolgu karoları ekle`
                          }
                        >
                          {lang === 'en' ? `+ Fill ${shortTag}` : `+ Dolgu ${shortTag}`}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden relative">
                    <div className="absolute left-[20%] top-0 bottom-0 w-px bg-emerald-400/50" />
                    <div className="absolute left-[80%] top-0 bottom-0 w-px bg-emerald-400/50" />
                    <div
                      className={`h-full rounded-full transition-all ${
                        isOk ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, ds.globalDensityPct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Multi-Layer Dummy Fill Action Bar */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center gap-1.5">
            {lowDensityLayers.length > 0 ? (
              <button
                type="button"
                onClick={handleFillLowLayers}
                data-testid="dummy-fill-all-low-btn"
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 border border-sky-400/70 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 shadow transition"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lang === 'en'
                    ? `Auto-Fill Low Layers (${lowDensityLayers
                        .map((l) => SHORT_METAL_TAG[l] || l.toUpperCase())
                        .join(', ')})`
                    : `Eksik Katmanları Doldur (${lowDensityLayers
                        .map((l) => SHORT_METAL_TAG[l] || l.toUpperCase())
                        .join(', ')})`}
                </span>
              </button>
            ) : (
              <div className="flex-1 flex items-center gap-1 flex-wrap">
                {fillableLayers.map((ml) => {
                  const shortTag = SHORT_METAL_TAG[ml] || ml.toUpperCase();
                  return (
                    <button
                      key={ml}
                      type="button"
                      onClick={() => onGenerateDummyFill(ml)}
                      data-testid={`dummy-fill-pill-${ml}`}
                      className="flex-1 min-w-[68px] py-1 px-2 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/50 text-sky-200 font-bold text-[10.5px] flex items-center justify-center gap-1 transition"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span>{lang === 'en' ? `Fill ${shortTag}` : `${shortTag} Dolgu`}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {hasDummyFill && (
              <button
                type="button"
                onClick={onClearDummyFill}
                data-testid="dummy-fill-clear-btn"
                className="py-1.5 px-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/50 text-rose-200 font-bold text-[11px] flex items-center gap-1 shrink-0"
                title={
                  lang === 'en'
                    ? 'Remove all generated dummy fill tiles'
                    : 'Tüm dummy fill karolarını kaldır'
                }
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. Process Antenna Ratio (PAR) */}
      <div
        className={`rounded-xl p-3 space-y-2 border ${
          antennaStatus === 'pass'
            ? 'bg-emerald-950/20 border-emerald-700/45'
            : antennaStatus === 'warn'
            ? 'bg-amber-950/25 border-amber-600/50'
            : 'bg-rose-950/30 border-rose-600/60'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {antennaStatus === 'pass' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Radio
                className={`w-3.5 h-3.5 shrink-0 ${
                  antennaStatus === 'fail' ? 'text-rose-400' : 'text-amber-400'
                }`}
              />
            )}
            <span
              className={`font-bold uppercase tracking-wider text-[10px] truncate ${
                antennaStatus === 'pass'
                  ? 'text-emerald-300'
                  : antennaStatus === 'warn'
                  ? 'text-amber-300'
                  : 'text-rose-300'
              }`}
            >
              {lang === 'en'
                ? 'Process Antenna (PAR)'
                : 'Proses Anten Oranı (PAR)'}
            </span>
            <button
              type="button"
              onClick={() => toggleHelp('sec-antenna')}
              data-testid="help-btn-antenna"
              className={`p-0.5 rounded-full transition shrink-0 ${
                openHelpId === 'sec-antenna'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
              }`}
              title={
                lang === 'en'
                  ? 'What is the Process Antenna Effect?'
                  : 'Proses Anten Etkisi (PAR) nedir?'
              }
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>
          <SectionStatusPill
            status={antennaStatus}
            lang={lang}
            count={antennaFailCount || antennaWarnCount}
          />
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
          <span>{lang === 'en' ? 'Peak metal/gate ratio:' : 'Tepe metal/kapı oranı:'}</span>
          <span>
            <b
              className={
                antennaStatus === 'fail'
                  ? 'text-rose-400'
                  : antennaStatus === 'warn'
                  ? 'text-amber-300'
                  : 'text-emerald-400'
              }
            >
              {report.maxObservedAntennaRatio.toFixed(1)}:1
            </b>{' '}
            / {report.antennaLimitRatio}:1
          </span>
        </div>

        {openHelpId === 'sec-antenna' && (
          <GuideInfoBox guide={SIGN_OFF_SECTION_GUIDES.antenna} lang={lang} />
        )}

        {report.antennaMetrics.length === 0 ? (
          <div className="text-[11px] text-slate-400">
            {lang === 'en'
              ? 'No metal-driven transistor gates detected.'
              : 'Metalle sürülen transistör kapısı tespit edilmedi.'}
          </div>
        ) : (
          <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
            {report.antennaMetrics.slice(0, 8).map((am) => (
              <button
                key={am.netName}
                onClick={() => onFocusRect(am.bbox)}
                className="w-full px-2 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 flex items-center justify-between font-mono text-[10.5px] transition"
              >
                <span className="text-slate-200 flex items-center gap-1.5 min-w-0 truncate">
                  {am.status === 'pass' ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : am.status === 'warn' ? (
                    <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
                  )}
                  <span className="truncate">
                    <b>{am.netName}</b> ({am.maxLayer.toUpperCase()})
                  </span>
                </span>
                <span
                  className={`font-bold shrink-0 ${
                    am.status === 'pass'
                      ? 'text-emerald-400'
                      : am.status === 'warn'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {am.ratio.toFixed(1)}:1
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4. Layout ERC (Floating Circuit Islands & Untied Well/Sub Taps) */}
      <div
        className={`rounded-xl p-3 space-y-2 border ${
          ercStatus === 'pass'
            ? 'bg-emerald-950/20 border-emerald-700/45'
            : 'bg-amber-950/30 border-amber-500/55'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {ercStatus === 'pass' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            <span
              className={`font-bold uppercase tracking-wider text-[10px] truncate ${
                ercStatus === 'pass' ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {lang === 'en'
                ? 'Layout ERC (Power & Taps)'
                : 'Layout ERC (Besleme & Tap)'}
            </span>
            <button
              type="button"
              onClick={() => toggleHelp('sec-erc')}
              data-testid="help-btn-erc"
              className={`p-0.5 rounded-full transition shrink-0 ${
                openHelpId === 'sec-erc'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
              }`}
              title={
                lang === 'en'
                  ? 'What is Layout ERC (Floating Islands & Untied Taps)?'
                  : 'Layout ERC (Yüzen Adalar ve Bağsız Tap) nedir?'
              }
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>
          <SectionStatusPill
            status={ercStatus}
            lang={lang}
            count={ercIssues.length}
          />
        </div>

        {openHelpId === 'sec-erc' && (
          <GuideInfoBox guide={SIGN_OFF_SECTION_GUIDES.erc} lang={lang} />
        )}

        {ercIssues.length === 0 ? (
          <div className="text-[11px] text-emerald-200/85">
            {lang === 'en'
              ? 'All active blocks have supply/ground paths and all well/substrate taps are properly tied.'
              : 'Tüm aktif bloklar besleme/toprak yoluna sahip ve tüm kuyu/alttaş tap’leri bağlı.'}
          </div>
        ) : (
          <div className="space-y-1.5">
            {ercIssues.map((iss) => {
              const helpKey = `erc-${iss.id}`;
              const guide = resolveVerificationGuide(iss.ruleCode, iss.message);
              return (
                <div
                  key={iss.id}
                  className="rounded-lg bg-slate-900/85 border border-amber-500/40 overflow-hidden"
                >
                  <div className="px-2.5 py-2 flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onFocusRect(iss.bbox)}
                      className="text-left flex-1 min-w-0 space-y-0.5 hover:opacity-90"
                    >
                      <div className="font-bold text-[11px] text-amber-200">
                        {iss.title}
                      </div>
                      <div className="text-[10.5px] text-slate-300 leading-snug">
                        {iss.message}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleHelp(helpKey)}
                      className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold flex items-center gap-0.5 shrink-0 border transition ${
                        openHelpId === helpKey
                          ? 'bg-sky-600 border-sky-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-sky-300 hover:border-sky-400'
                      }`}
                      title={
                        lang === 'en'
                          ? 'Why is this an issue & how to fix?'
                          : 'Bu neden sorun ve nasıl düzeltilir?'
                      }
                    >
                      <HelpCircle className="w-3 h-3" />
                      <span>{lang === 'en' ? 'Why?' : 'Neden?'}</span>
                    </button>
                  </div>
                  {openHelpId === helpKey && (
                    <div className="px-2.5 pb-2.5">
                      <GuideInfoBox guide={guide} lang={lang} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sign-Off Diagnostics & Fix Hints */}
      {report.issues.length > 0 && (
        <div className="space-y-1.5">
          <div className="font-bold uppercase tracking-wider text-[10px] text-rose-400">
            {lang === 'en'
              ? `Sign-Off Diagnostics (${report.issues.length})`
              : `Sign-Off Tanıları (${report.issues.length})`}
          </div>
          {report.issues.map((iss) => {
            const helpKey = `diag-${iss.id}`;
            const guide = resolveVerificationGuide(iss.ruleCode, iss.message);
            const densityLowMatch = /^DENSITY\.MIN\.(METAL[1-6])$/i.exec(iss.ruleCode);
            const fillLayer = densityLowMatch
              ? (densityLowMatch[1].toLowerCase() as LayerId)
              : null;
            return (
              <div
                key={iss.id}
                className={`p-2.5 rounded-lg border transition space-y-1.5 ${
                  iss.severity === 'error'
                    ? 'bg-rose-950/40 border-rose-700/70'
                    : 'bg-amber-950/40 border-amber-700/70'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onFocusRect(iss.bbox)}
                    className="flex items-center gap-1.5 font-bold text-left hover:underline"
                  >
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
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleHelp(helpKey)}
                    className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold flex items-center gap-0.5 shrink-0 border transition ${
                      openHelpId === helpKey
                        ? 'bg-sky-600 border-sky-400 text-white'
                        : 'bg-slate-900/90 border-slate-700 text-sky-300 hover:border-sky-400'
                    }`}
                    title={
                      lang === 'en'
                        ? 'Explain this rule in plain language'
                        : 'Bu kuralı basitçe açıkla'
                    }
                  >
                    <HelpCircle className="w-3 h-3" />
                    <span>{lang === 'en' ? 'Why?' : 'Neden?'}</span>
                  </button>
                </div>
                <p
                  onClick={() => onFocusRect(iss.bbox)}
                  className="text-[11px] text-slate-300 leading-snug cursor-pointer"
                >
                  {iss.message}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10.5px] text-emerald-300/90 leading-snug flex-1">
                    💡 {iss.fixHint}
                  </p>
                  {fillLayer && (
                    <button
                      type="button"
                      onClick={() => onGenerateDummyFill(fillLayer)}
                      data-testid={`diag-fill-${fillLayer}`}
                      className="px-2 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] shrink-0 shadow transition"
                    >
                      {lang === 'en'
                        ? `+ Fill ${SHORT_METAL_TAG[fillLayer] || fillLayer.toUpperCase()}`
                        : `+ ${SHORT_METAL_TAG[fillLayer] || fillLayer.toUpperCase()} Dolgu`}
                    </button>
                  )}
                </div>
                {openHelpId === helpKey && (
                  <GuideInfoBox guide={guide} lang={lang} />
                )}
              </div>
            );
          })}
        </div>
      )}

      {report.issues.length === 0 && (
        <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-emerald-200 flex items-center gap-2 text-[11px]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            {lang === 'en'
              ? 'All Latch-Up tap spacing, CMP metal density, Antenna, and Layout ERC checks passed!'
              : 'Tüm Latch-Up tap mesafesi, CMP yoğunluk, Anten ve Layout ERC kontrolleri temiz!'}
          </span>
        </div>
      )}
    </div>
  );
};
