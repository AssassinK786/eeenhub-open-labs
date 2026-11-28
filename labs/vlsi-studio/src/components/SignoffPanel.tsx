import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Grid3x3,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Language, LayerId, Rect } from '../types/vlsi';
import { SignoffReport } from '../engine/signoffEngine';

interface SignoffPanelProps {
  lang: Language;
  report: SignoffReport;
  heatmapMode: 'none' | 'latchup' | 'density';
  onChangeHeatmapMode: (mode: 'none' | 'latchup' | 'density') => void;
  hasDummyFill: boolean;
  onGenerateDummyFill: (layer: LayerId) => void;
  onClearDummyFill: () => void;
  onFocusRect: (rect: Rect) => void;
}

export const SignoffPanel: React.FC<SignoffPanelProps> = ({
  lang,
  report,
  heatmapMode,
  onChangeHeatmapMode,
  hasDummyFill,
  onGenerateDummyFill,
  onClearDummyFill,
  onFocusRect,
}) => {
  const errCount = report.issues.filter((i) => i.severity === 'error').length;
  const warnCount = report.issues.filter((i) => i.severity === 'warning').length;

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
                ? 'Latch-Up Tap · CMP Density · Process Antenna'
                : 'Latch-Up Tap · CMP Yoğunluk · Anten Kuralı'}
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
      <div className="bg-slate-800/50 border border-slate-700/80 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-bold uppercase tracking-wider text-[10px] text-rose-300 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-rose-400" />
            <span>
              {lang === 'en'
                ? 'Latch-Up Well/Sub Tap Rule'
                : 'Latch-Up Kuyu/Alttaş Tap Kuralı'}
            </span>
          </span>
          <span className="font-mono text-[10.5px] text-slate-300">
            Max:{' '}
            <b
              className={
                report.latchupMetrics.some((m) => m.status === 'fail')
                  ? 'text-rose-400'
                  : 'text-emerald-400'
              }
            >
              {report.latchupMetrics.some((m) => !Number.isFinite(m.distanceUm))
                ? 'MISSING'
                : `${report.maxObservedTapDistUm.toFixed(2)}µm`}
            </b>{' '}
            / {report.maxTapDistanceLimitUm}µm
          </span>
        </div>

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
                <span className="text-slate-200">
                  <b>{m.mosId}</b> ({m.mosType.toUpperCase()} → {m.requiredTap.toUpperCase()})
                </span>
                <span
                  className={`font-bold ${
                    m.status === 'pass'
                      ? 'text-emerald-400'
                      : m.status === 'warn'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {Number.isFinite(m.distanceUm)
                    ? `${m.distanceUm.toFixed(2)}µm`
                    : 'NO TAP!'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. CMP Metal Density + 1-Click Dummy Metal Fill */}
      <div className="bg-slate-800/50 border border-slate-700/80 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold uppercase tracking-wider text-[10px] text-sky-300 flex items-center gap-1.5">
            <Grid3x3 className="w-3.5 h-3.5 text-sky-400" />
            <span>
              {lang === 'en'
                ? 'CMP Metal Density (20%–80%)'
                : 'CMP Metal Yoğunluğu (%20–%80)'}
            </span>
          </span>
        </div>

        {report.densitySummaries.length === 0 ? (
          <div className="text-[11px] text-slate-400">
            {lang === 'en' ? 'No metal layers drawn yet.' : 'Henüz metal katmanı yok.'}
          </div>
        ) : (
          <div className="space-y-1.5">
            {report.densitySummaries.map((ds) => {
              const isOk = ds.globalDensityPct >= 20 && ds.globalDensityPct <= 80;
              return (
                <div key={ds.layer} className="space-y-0.5">
                  <div className="flex items-center justify-between font-mono text-[10.5px]">
                    <span className="font-bold text-slate-200">
                      {ds.layer.toUpperCase()}
                    </span>
                    <span className={isOk ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                      {ds.globalDensityPct.toFixed(1)}%{' '}
                      <span className="text-slate-500 font-normal">
                        ({ds.minTilePct.toFixed(0)}–{ds.maxTilePct.toFixed(0)}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden relative">
                    {/* 20% and 80% foundry guide ticks */}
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

        <div className="flex items-center gap-1.5 pt-1">
          <button
            onClick={() => onGenerateDummyFill('metal1')}
            className="flex-1 py-1.5 px-2.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/60 text-sky-200 font-bold text-[11px] flex items-center justify-center gap-1.5 transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {lang === 'en' ? 'Generate Dummy Fill (M1)' : 'Dummy Fill Üret (M1)'}
            </span>
          </button>
          {hasDummyFill && (
            <button
              onClick={onClearDummyFill}
              className="py-1.5 px-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/50 text-rose-200 font-bold text-[11px] flex items-center gap-1"
              title={lang === 'en' ? 'Remove all generated dummy fill tiles' : 'Tüm dummy fill karolarını kaldır'}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 3. Process Antenna Ratio (PAR) */}
      <div className="bg-slate-800/50 border border-slate-700/80 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-bold uppercase tracking-wider text-[10px] text-amber-300 flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-amber-400" />
            <span>
              {lang === 'en'
                ? 'Process Antenna Ratio (PAR)'
                : 'Proses Anten Oranı (PAR)'}
            </span>
          </span>
          <span className="font-mono text-[10.5px] text-slate-300">
            Peak:{' '}
            <b
              className={
                report.maxObservedAntennaRatio > report.antennaLimitRatio
                  ? 'text-rose-400'
                  : 'text-emerald-400'
              }
            >
              {report.maxObservedAntennaRatio.toFixed(1)}:1
            </b>{' '}
            / {report.antennaLimitRatio}:1
          </span>
        </div>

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
                <span className="text-slate-200 truncate">
                  <b>{am.netName}</b> ({am.maxLayer.toUpperCase()})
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

      {/* Sign-Off Diagnostics & Fix Hints */}
      {report.issues.length > 0 && (
        <div className="space-y-1.5">
          <div className="font-bold uppercase tracking-wider text-[10px] text-rose-400">
            {lang === 'en'
              ? `Sign-Off Diagnostics (${report.issues.length})`
              : `Sign-Off Tanıları (${report.issues.length})`}
          </div>
          {report.issues.map((iss) => (
            <div
              key={iss.id}
              onClick={() => onFocusRect(iss.bbox)}
              className={`p-2.5 rounded-lg border cursor-pointer transition space-y-1 ${
                iss.severity === 'error'
                  ? 'bg-rose-950/40 border-rose-700/70 hover:border-rose-400'
                  : 'bg-amber-950/40 border-amber-700/70 hover:border-amber-400'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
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
              <p className="text-[10.5px] text-emerald-300/90 leading-snug">
                💡 {iss.fixHint}
              </p>
            </div>
          ))}
        </div>
      )}

      {report.issues.length === 0 && (
        <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-emerald-200 flex items-center gap-2 text-[11px]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            {lang === 'en'
              ? 'All Latch-Up tap spacing, CMP metal density, and Antenna checks passed!'
              : 'Tüm Latch-Up tap mesafesi, CMP yoğunluk ve Anten kontrolleri temiz!'}
          </span>
        </div>
      )}
    </div>
  );
};
