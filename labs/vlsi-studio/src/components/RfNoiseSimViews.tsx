import React, { useMemo, useState } from 'react';
import {
  Activity,
  Download,
  Info,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Waves,
} from 'lucide-react';
import { ExtractedNet, Language } from '../types/vlsi';
import {
  NoiseAnalysisResult,
  RfNetworkResult,
  generateVlsiTouchstoneS2p,
} from '../engine/rfNoiseEngine';
import {
  FULL_SCOPE_VIEW,
  ScopeViewWindow,
  applyYViewRange,
  formatShortFreqTick,
  generateLogFreqTicks,
} from '../engine/scopeViewport';
import { InteractivePlotSurface } from './InteractivePlotSurface';

// ============================================================================
// FORMATTING HELPERS
// ============================================================================

function formatFreqShort(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) return '—';
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(hz >= 1e10 ? 1 : 2)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(hz >= 1e7 ? 1 : 2)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(hz >= 1e4 ? 1 : 2)} kHz`;
  return `${hz.toFixed(0)} Hz`;
}

function formatOhmCompact(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 1e4 ? 1 : 2)}k`;
  if (abs >= 1) return `${sign}${abs.toFixed(abs >= 100 ? 0 : 1)}`;
  return `${sign}${abs.toFixed(2)}`;
}

function formatComplexZ(re: number, im: number): string {
  const imSign = im >= 0 ? '+' : '-';
  return `${formatOhmCompact(re)} ${imSign} j${formatOhmCompact(Math.abs(im))} Ω`;
}

function formatNoiseDensity(nv: number): string {
  if (!Number.isFinite(nv) || nv <= 0) return '0';
  if (nv >= 1e6) return `${(nv / 1e6).toFixed(2)} mV/√Hz`;
  if (nv >= 1e3) return `${(nv / 1e3).toFixed(2)} µV/√Hz`;
  if (nv >= 10) return `${nv.toFixed(1)} nV/√Hz`;
  return `${nv.toFixed(2)} nV/√Hz`;
}

function formatRmsNoise(uv: number): string {
  if (!Number.isFinite(uv) || uv <= 0) return '0 µV';
  if (uv >= 1e3) return `${(uv / 1e3).toFixed(2)} mV`;
  return `${uv.toFixed(1)} µV`;
}

// ============================================================================
// SHARED PORT SELECTOR BAR
// ============================================================================

const PortSelectorBar: React.FC<{
  lang: Language;
  nets: ExtractedNet[];
  port1: string;
  port2: string;
  onChangePort1: (v: string) => void;
  onChangePort2: (v: string) => void;
}> = ({ lang, nets, port1, port2, onChangePort1, onChangePort2 }) => {
  const selectableNets = useMemo(
    () => nets.filter((n) => !n.isGround && !n.isSupply && n.name !== '0'),
    [nets]
  );

  return (
    <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
      <label className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1">
        <span className="text-slate-400 font-bold shrink-0">
          {lang === 'en' ? 'Port 1 (In):' : 'Port 1 (Giriş):'}
        </span>
        <select
          value={port1}
          onChange={(e) => onChangePort1(e.target.value)}
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-sky-300 font-mono text-[10.5px] font-bold"
        >
          {selectableNets.map((n) => (
            <option key={n.id} value={n.name}>
              {n.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1">
        <span className="text-slate-400 font-bold shrink-0">
          {lang === 'en' ? 'Port 2 (Out):' : 'Port 2 (Çıkış):'}
        </span>
        <select
          value={port2}
          onChange={(e) => onChangePort2(e.target.value)}
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-emerald-300 font-mono text-[10.5px] font-bold"
        >
          {selectableNets.map((n) => (
            <option key={n.id} value={n.name}>
              {n.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
};

export function parseFreqHzInput(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, '').replace(/hz$/i, '');
  if (!s) return null;
  const m = /^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)(meg|k|m|g|t)?$/i.exec(s);
  if (!m) return null;
  const val = parseFloat(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const u = (m[2] || '').toLowerCase();
  if (u === 'k') return val * 1e3;
  if (u === 'm' || u === 'meg') return val * 1e6;
  if (u === 'g') return val * 1e9;
  if (u === 't') return val * 1e12;
  return val;
}

export function formatFreqInput(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) return '10';
  if (hz >= 1e9) return `${Number((hz / 1e9).toFixed(3))}G`;
  if (hz >= 1e6) return `${Number((hz / 1e6).toFixed(3))}M`;
  if (hz >= 1e3) return `${Number((hz / 1e3).toFixed(3))}k`;
  return `${Number(hz.toFixed(2))}`;
}

export const FreqSweepBar: React.FC<{
  lang: Language;
  fStartHz: number;
  fStopHz: number;
  ptsPerDec: number;
  accent?: string;
  testIdPrefix?: string;
  onChange: (next: { fStartHz?: number; fStopHz?: number; ptsPerDec?: number }) => void;
}> = ({
  lang,
  fStartHz,
  fStopHz,
  ptsPerDec,
  accent = 'text-cyan-300',
  testIdPrefix = 'freq',
  onChange,
}) => {
  const [startTxt, setStartTxt] = React.useState(() => formatFreqInput(fStartHz));
  const [stopTxt, setStopTxt] = React.useState(() => formatFreqInput(fStopHz));

  React.useEffect(() => {
    setStartTxt(formatFreqInput(fStartHz));
  }, [fStartHz]);
  React.useEffect(() => {
    setStopTxt(formatFreqInput(fStopHz));
  }, [fStopHz]);

  const commitStart = () => {
    const parsed = parseFreqHzInput(startTxt);
    if (parsed !== null && parsed >= 0.1 && parsed < fStopHz) {
      onChange({ fStartHz: parsed });
    } else {
      setStartTxt(formatFreqInput(fStartHz));
    }
  };
  const commitStop = () => {
    const parsed = parseFreqHzInput(stopTxt);
    if (parsed !== null && parsed > fStartHz && parsed <= 1e12) {
      onChange({ fStopHz: parsed });
    } else {
      setStopTxt(formatFreqInput(fStopHz));
    }
  };

  return (
    <div className="grid grid-cols-3 gap-1.5 bg-slate-900/80 border border-slate-800 rounded-lg px-2 py-1.5 text-[9.5px] font-mono">
      <label className="space-y-0.5">
        <span className="text-slate-400 block font-sans">
          {lang === 'en' ? 'f_start (Hz/k/M/G)' : 'f_başla (Hz/k/M/G)'}
        </span>
        <input
          type="text"
          data-testid={`${testIdPrefix}-fstart-input`}
          value={startTxt}
          onChange={(e) => setStartTxt(e.target.value)}
          onBlur={commitStart}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitStart();
          }}
          className={`w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-bold ${accent}`}
        />
      </label>
      <label className="space-y-0.5">
        <span className="text-slate-400 block font-sans">
          {lang === 'en' ? 'f_stop (Hz/k/M/G)' : 'f_bitiş (Hz/k/M/G)'}
        </span>
        <input
          type="text"
          data-testid={`${testIdPrefix}-fstop-input`}
          value={stopTxt}
          onChange={(e) => setStopTxt(e.target.value)}
          onBlur={commitStop}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitStop();
          }}
          className={`w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-bold ${accent}`}
        />
      </label>
      <label className="space-y-0.5">
        <span className="text-slate-400 block font-sans">
          {lang === 'en' ? 'Pts / Decade' : 'Nokta / Dekad'}
        </span>
        <input
          type="number"
          data-testid={`${testIdPrefix}-pts-input`}
          min={4}
          max={60}
          step={2}
          value={ptsPerDec}
          onChange={(e) => {
            const v = parseInt(e.target.value, 10);
            if (Number.isFinite(v) && v >= 4 && v <= 60) onChange({ ptsPerDec: v });
          }}
          className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-bold text-amber-300"
        />
      </label>
    </div>
  );
};

// ============================================================================
// 1. S-PARAMETER + SMITH CHART + STABILITY VIEW (.SP)
// ============================================================================

export interface SParamViewProps {
  lang: Language;
  cellName: string;
  nets: ExtractedNet[];
  result: RfNetworkResult;
  port1: string;
  port2: string;
  onChangePort1: (v: string) => void;
  onChangePort2: (v: string) => void;
  z0Ohm: number;
  onChangeZ0Ohm: (v: number) => void;
  includeLoadCap: boolean;
  onChangeIncludeLoadCap: (v: boolean) => void;
  showPreLayout: boolean;
  onChangeShowPreLayout: (v: boolean) => void;
  fStartHz?: number;
  fStopHz?: number;
  ptsPerDec?: number;
  onChangeFreqSweep?: (next: { fStartHz?: number; fStopHz?: number; ptsPerDec?: number }) => void;
  isLarge?: boolean;
}

export const SParamView: React.FC<SParamViewProps> = ({
  lang,
  cellName,
  nets,
  result,
  port1,
  port2,
  onChangePort1,
  onChangePort2,
  z0Ohm,
  onChangeZ0Ohm,
  includeLoadCap,
  onChangeIncludeLoadCap,
  showPreLayout,
  onChangeShowPreLayout,
  fStartHz = 1e6,
  fStopHz = 1e11,
  ptsPerDec = 14,
  onChangeFreqSweep,
  isLarge = false,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [sView, setSView] = useState<ScopeViewWindow>(FULL_SCOPE_VIEW);
  const [showTraces, setShowTraces] = useState({
    s21: true,
    s11: true,
    s22: true,
    s12: true,
  });
  const [showPhaseAndGain, setShowPhaseAndGain] = useState<'phase' | 'rfgain'>('rfgain');

  const pts = result.points;
  const prePts = result.prePoints;
  const m = result.metrics;
  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < pts.length
      ? hoverIdx
      : Math.floor(pts.length * 0.45);
  const hoverPt = pts[activeIdx] ?? pts[0];

  const handleDownloadS2p = () => {
    const content = generateVlsiTouchstoneS2p(result, cellName);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cellName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Z${z0Ohm}.s2p`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (pts.length === 0) return null;

  const fullFMinLog = Math.log10(pts[0].freqHz);
  const fullFMaxLog = Math.log10(pts[pts.length - 1].freqHz);
  const fullFSpanLog = Math.max(0.1, fullFMaxLog - fullFMinLog);
  const fMinLog = fullFMinLog + sView.x0 * fullFSpanLog;
  const fMaxLog = fullFMinLog + sView.x1 * fullFSpanLog;
  const fSpanLog = Math.max(1e-4, fMaxLog - fMinLog);

  // Auto-range dB Y-axis smoothly from active traces (with Y-zoom support!)
  let baseDbMin = -40;
  let baseDbMax = 10;
  {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      if (showTraces.s21) { lo = Math.min(lo, p.s21.magDb); hi = Math.max(hi, p.s21.magDb); }
      if (showTraces.s11) { lo = Math.min(lo, p.s11.magDb); hi = Math.max(hi, p.s11.magDb); }
      if (showTraces.s22) { lo = Math.min(lo, p.s22.magDb); hi = Math.max(hi, p.s22.magDb); }
      if (showTraces.s12) { lo = Math.min(lo, p.s12.magDb); hi = Math.max(hi, p.s12.magDb); }
    }
    if (Number.isFinite(lo) && Number.isFinite(hi)) {
      baseDbMin = Math.max(-80, Math.floor((lo - 5) / 10) * 10);
      baseDbMax = Math.min(60, Math.ceil((hi + 5) / 10) * 10);
      if (baseDbMax - baseDbMin < 20) baseDbMax = baseDbMin + 20;
    }
  }
  const [dbMin, dbMax] = applyYViewRange(baseDbMin, baseDbMax, sView);

  // S-param Magnitude Chart Geometry
  const svgW = isLarge ? 680 : 395;
  const svgH = isLarge ? 235 : 175;
  const padL = 36;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const xOfF = (hz: number) => padL + ((Math.log10(hz) - fMinLog) / fSpanLog) * plotW;
  const yOfDb = (db: number) =>
    padT + plotH - ((db - dbMin) / Math.max(1e-4, dbMax - dbMin)) * plotH;

  const buildPath = (arr: typeof pts, getter: (p: (typeof pts)[number]) => number) =>
    arr
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfDb(getter(p)).toFixed(1)}`)
      .join(' ');

  // Dynamic Log-Frequency ticks (adds 2/5 sub-decade ticks automatically when zoomed!)
  const decades = generateLogFreqTicks(Math.pow(10, fMinLog), Math.pow(10, fMaxLog), isLarge ? 8 : 5);
  const sClipId = isLarge ? 'clip-rf-sparam-lg' : 'clip-rf-sparam-sm';
  const sSubClipId = isLarge ? 'clip-rf-sparam-sub-lg' : 'clip-rf-sparam-sub-sm';
  const pickSIdxFromFrac = (frac: number) => {
    const targetLog = fMinLog + frac * fSpanLog;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.abs(Math.log10(Math.max(1, pts[i].freqHz)) - targetLog);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  // Smith Chart Geometry
  const smithSize = isLarge ? 250 : 196;
  const scx = smithSize / 2;
  const scy = smithSize / 2;
  const sr = smithSize / 2 - 16;
  const smX = (re: number) => scx + Math.max(-1.08, Math.min(1.08, re)) * sr;
  const smY = (im: number) => scy - Math.max(-1.08, Math.min(1.08, im)) * sr;

  const s11SmithPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${smX(p.s11.re).toFixed(1)},${smY(p.s11.im).toFixed(1)}`)
    .join(' ');
  const s22SmithPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${smX(p.s22.re).toFixed(1)},${smY(p.s22.im).toFixed(1)}`)
    .join(' ');
  const preS11SmithPath = prePts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${smX(p.s11.re).toFixed(1)},${smY(p.s11.im).toFixed(1)}`)
    .join(' ');

  // Compute exact normalized input impedance & VSWR from hovered S11
  const s11MagH = Math.min(0.9999, hoverPt.s11.mag);
  const vswr11 = (1 + s11MagH) / Math.max(1e-4, 1 - s11MagH);

  // Secondary chart (MSG/MAG & H21 or Phase)
  const subH = isLarge ? 165 : 126;
  const subPlotH = subH - padT - padB;
  const yOfPhase = (deg: number) => padT + subPlotH - ((deg + 180) / 360) * subPlotH;
  const gainMin = -20;
  const gainMax = Math.max(
    40,
    Math.ceil((Math.max(...pts.map((p) => Math.max(p.msgMagDb, p.h21Db))) + 5) / 10) * 10
  );
  const yOfRfGain = (db: number) =>
    padT +
    subPlotH -
    ((Math.max(gainMin, Math.min(gainMax, db)) - gainMin) / (gainMax - gainMin)) * subPlotH;

  return (
    <div className="space-y-2.5">
      {/* Port Pickers */}
      <PortSelectorBar
        lang={lang}
        nets={nets}
        port1={port1}
        port2={port2}
        onChangePort1={onChangePort1}
        onChangePort2={onChangePort2}
      />

      {/* Reference Impedance Z0 + PEX Toggle + Touchstone Export */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap bg-slate-900/90 border border-slate-800 rounded-lg px-2 py-1.5">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[10px] text-slate-400 font-bold">Z₀:</span>
          {[50, 75, 100, 500].map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => onChangeZ0Ohm(val)}
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold border transition cursor-pointer ${
                z0Ohm === val
                  ? 'bg-cyan-600 border-cyan-400 text-white'
                  : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              {val}Ω
            </button>
          ))}
          <input
            type="number"
            data-testid="sparam-z0-input"
            min={1}
            max={100000}
            step={5}
            value={z0Ohm}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (Number.isFinite(v) && v >= 1) onChangeZ0Ohm(v);
            }}
            title={lang === 'en' ? 'Custom reference impedance Z0 (Ω)' : 'Özel referans empedansı Z0 (Ω)'}
            className="w-14 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 font-mono text-[9.5px] font-bold text-cyan-300"
          />
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showPreLayout}
              onChange={(e) => onChangeShowPreLayout(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>Pre-PEX</span>
          </label>
          <label className="flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeLoadCap}
              onChange={(e) => onChangeIncludeLoadCap(e.target.checked)}
              className="accent-amber-500"
            />
            <span>+C_L</span>
          </label>
          <button
            type="button"
            onClick={handleDownloadS2p}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-950/90 hover:bg-cyan-900 border border-cyan-500/50 text-cyan-200 text-[10px] font-mono font-bold transition"
            title={
              lang === 'en'
                ? 'Export IEEE Touchstone v1.1 (.s2p) for scikit-rf / QucsStudio / RF tools'
                : 'scikit-rf / QucsStudio / RF araçları uyumlu Touchstone v1.1 (.s2p) indir'
            }
          >
            <Download className="w-3 h-3" />
            <span>.s2p</span>
          </button>
        </div>
      </div>

      {onChangeFreqSweep && (
        <FreqSweepBar
          lang={lang}
          fStartHz={fStartHz}
          fStopHz={fStopHz}
          ptsPerDec={ptsPerDec}
          accent="text-cyan-300"
          testIdPrefix="rf"
          onChange={onChangeFreqSweep}
        />
      )}

      {/* Warning banner when multi-input digital gate is cut off */}
      {m.s21PeakDb < -35 && (
        <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-950/50 border border-amber-500/40 text-[10px] text-amber-200">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
          <span>
            {lang === 'en'
              ? 'Very low forward transmission (S21 < -35 dB). For multi-input logic gates (like NAND2), set the other input HIGH in .OP/.TRAN so the active stage is biased in saturation.'
              : 'İleri iletim çok düşük (S21 < -35 dB). Çok girişli kapılarda (örn. NAND2) aktif katın doyumda kutuplanması için diğer girişi .OP/.TRAN sekmesinde HIGH yapın.'}
          </span>
        </div>
      )}

      {/* RF Summary Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono">
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="text-[9.5px] text-slate-400 font-sans">Peak S₂₁ ({z0Ohm}Ω)</div>
          <div className="text-xs font-bold text-cyan-300">
            {m.s21PeakDb > 0 ? '+' : ''}
            {m.s21PeakDb} dB
          </div>
          <div className="text-[9px] text-slate-500">@ {formatFreqShort(m.s21PeakFreqMHz * 1e6)}</div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="text-[9.5px] text-slate-400 font-sans">Min S₁₁ (RL)</div>
          <div className="text-xs font-bold text-amber-300">{m.s11MinDb} dB</div>
          <div className="text-[9px] text-slate-500">@ {formatFreqShort(m.s11MinFreqMHz * 1e6)}</div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="text-[9.5px] text-slate-400 font-sans">f_T / f_max</div>
          <div className="text-xs font-bold text-emerald-300">
            {m.ftGHz !== null ? `${m.ftGHz}G` : '—'} / {m.fmaxGHz !== null ? `${m.fmaxGHz}G` : '—'}
          </div>
          <div className="text-[9px] text-slate-500">V_bias={m.biasVinV}V</div>
        </div>
        <div
          className={`border rounded-lg p-2 ${
            m.unconditionallyStable
              ? 'bg-emerald-950/40 border-emerald-500/40'
              : 'bg-amber-950/40 border-amber-500/40'
          }`}
        >
          <div className="text-[9.5px] text-slate-300 font-sans flex items-center gap-1">
            {m.unconditionallyStable ? (
              <ShieldCheck className="w-3 h-3 text-emerald-400" />
            ) : (
              <ShieldAlert className="w-3 h-3 text-amber-400" />
            )}
            <span>Rollett K / μ</span>
          </div>
          <div
            className={`text-xs font-bold ${
              m.unconditionallyStable ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            K={m.minRollettK} · μ={m.minMu}
          </div>
          <div className="text-[9px] text-slate-400">
            {m.unconditionallyStable
              ? lang === 'en'
                ? 'Uncond. Stable'
                : 'Koşulsuz Kararlı'
              : lang === 'en'
              ? 'Cond. Stable'
              : 'Koşullu Kararlı'}
          </div>
        </div>
      </div>

      {/* Trace Filter Pills + Live Cursor Readout */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1">
          {(
            [
              { key: 's21', label: 'S21', color: '#22d3ee' },
              { key: 's11', label: 'S11', color: '#fbbf24' },
              { key: 's22', label: 'S22', color: '#f472b6' },
              { key: 's12', label: 'S12', color: '#a78bfa' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setShowTraces((prev) => ({ ...prev, [t.key]: !prev[t.key] }))}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border transition ${
                showTraces[t.key]
                  ? 'bg-slate-900 border-slate-600 text-white'
                  : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
              }`}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
        <span className="text-[10px] font-mono text-slate-300">
          f={formatFreqShort(hoverPt.freqHz)}
        </span>
      </div>

      {/* Main S-Parameter Magnitude (dB) Plot (Mouse Wheel / Box-Zoom / Pan enabled!) */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-1.5">
        <InteractivePlotSurface
          lang={lang}
          view={sView}
          onChangeView={setSView}
          plotFracs={{ left: padL / svgW, right: padR / svgW, top: padT / svgH, bottom: padB / svgH }}
          allowYZoom
          formatRangeLabel={(fx0, fx1) =>
            `${formatShortFreqTick(Math.pow(10, fMinLog + fx0 * fSpanLog))}Hz → ${formatShortFreqTick(Math.pow(10, fMinLog + fx1 * fSpanLog))}Hz`
          }
          isLarge={isLarge}
          testId={isLarge ? 'scope-sparam-surface' : 'inline-sparam-surface'}
        >
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto block cursor-crosshair select-none"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * svgW;
            const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
            setHoverIdx(pickSIdxFromFrac(frac));
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <clipPath id={sClipId}>
              <rect x={padL} y={padT} width={plotW} height={plotH} />
            </clipPath>
          </defs>
          <rect x={padL} y={padT} width={plotW} height={plotH} fill="#070d1a" stroke="#1e293b" />
          {/* Horizontal dB Grid */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac, i) => {
            const dbVal = dbMax - frac * (dbMax - dbMin);
            const gy = padT + frac * plotH;
            return (
              <g key={i}>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={gy}
                  y2={gy}
                  stroke={Math.abs(dbVal) < 0.5 ? '#334155' : '#1e293b'}
                  strokeDasharray={Math.abs(dbVal) < 0.5 ? undefined : '2 3'}
                />
                <text
                  x={padL - 4}
                  y={gy + 3}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  {dbMax - dbMin < 15 ? dbVal.toFixed(1) : dbVal.toFixed(0)}
                </text>
              </g>
            );
          })}
          {/* Vertical Log-Frequency Grid */}
          {decades.map((f) => {
            const gx = xOfF(f);
            return (
              <g key={f}>
                <line x1={gx} x2={gx} y1={padT} y2={padT + plotH} stroke="#1e293b" strokeDasharray="2 3" />
                <text
                  x={gx}
                  y={svgH - 6}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  {formatShortFreqTick(f)}
                </text>
              </g>
            );
          })}

          <g clipPath={`url(#${sClipId})`}>
          {/* Pre-Layout PEX dashed overlays */}
          {showPreLayout && showTraces.s21 && (
            <path
              d={buildPath(prePts, (p) => p.s21.magDb)}
              fill="none"
              stroke="#22d3ee"
              strokeWidth={1.2}
              strokeDasharray="4 3"
              opacity={0.5}
            />
          )}
          {showPreLayout && showTraces.s11 && (
            <path
              d={buildPath(prePts, (p) => p.s11.magDb)}
              fill="none"
              stroke="#fbbf24"
              strokeWidth={1.1}
              strokeDasharray="4 3"
              opacity={0.45}
            />
          )}

          {/* Post-Layout PEX S-Parameter solid traces */}
          {showTraces.s12 && (
            <path d={buildPath(pts, (p) => p.s12.magDb)} fill="none" stroke="#a78bfa" strokeWidth={1.5} />
          )}
          {showTraces.s22 && (
            <path d={buildPath(pts, (p) => p.s22.magDb)} fill="none" stroke="#f472b6" strokeWidth={1.6} />
          )}
          {showTraces.s11 && (
            <path d={buildPath(pts, (p) => p.s11.magDb)} fill="none" stroke="#fbbf24" strokeWidth={1.8} />
          )}
          {showTraces.s21 && (
            <path d={buildPath(pts, (p) => p.s21.magDb)} fill="none" stroke="#22d3ee" strokeWidth={2.2} />
          )}

          {/* Hover Vertical Crosshair + Dots */}
          <line
            x1={xOfF(hoverPt.freqHz)}
            x2={xOfF(hoverPt.freqHz)}
            y1={padT}
            y2={padT + plotH}
            stroke="#e2e8f0"
            strokeWidth={1}
            strokeDasharray="2 2"
            opacity={0.75}
          />
          {showTraces.s21 && (
            <circle cx={xOfF(hoverPt.freqHz)} cy={yOfDb(hoverPt.s21.magDb)} r={3.2} fill="#22d3ee" stroke="#090d16" />
          )}
          {showTraces.s11 && (
            <circle cx={xOfF(hoverPt.freqHz)} cy={yOfDb(hoverPt.s11.magDb)} r={3} fill="#fbbf24" stroke="#090d16" />
          )}
          {showTraces.s22 && (
            <circle cx={xOfF(hoverPt.freqHz)} cy={yOfDb(hoverPt.s22.magDb)} r={2.8} fill="#f472b6" stroke="#090d16" />
          )}
          {showTraces.s12 && (
            <circle cx={xOfF(hoverPt.freqHz)} cy={yOfDb(hoverPt.s12.magDb)} r={2.6} fill="#a78bfa" stroke="#090d16" />
          )}
          </g>

          <text x={padL + 5} y={padT + 10} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
            |S_ij| (dB) · {port1}→{port2}
          </text>
        </svg>
        </InteractivePlotSurface>

        {/* Live 4-parameter cursor strip */}
        <div className="grid grid-cols-4 gap-1 px-1.5 pt-1 text-[9.5px] font-mono">
          <div className="text-cyan-300">S21: {hoverPt.s21.magDb}dB</div>
          <div className="text-amber-300">S11: {hoverPt.s11.magDb}dB</div>
          <div className="text-pink-300">S22: {hoverPt.s22.magDb}dB</div>
          <div className="text-violet-300">S12: {hoverPt.s12.magDb}dB</div>
        </div>
      </div>

      {/* Interactive Smith Chart (S11 & S22) + Impedance Readout */}
      <div className={`grid ${isLarge ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-2 flex flex-col items-center">
          <div className="w-full flex items-center justify-between text-[10px] mb-1">
            <span className="font-bold text-slate-200 flex items-center gap-1">
              <Radio className="w-3 h-3 text-amber-400" />
              <span>{lang === 'en' ? 'Smith Chart (S₁₁ & S₂₂)' : 'Smith Diyagramı (S₁₁ & S₂₂)'}</span>
            </span>
            <span className="font-mono text-[9.5px] text-slate-400">Z₀={z0Ohm}Ω</span>
          </div>
          <svg viewBox={`0 0 ${smithSize} ${smithSize}`} className="w-full max-w-[230px] h-auto block">
            <defs>
              <clipPath id={`smithClip_${isLarge ? 'lg' : 'sm'}`}>
                <circle cx={scx} cy={scy} r={sr} />
              </clipPath>
            </defs>
            {/* Outer |Gamma|=1 Unit Circle */}
            <circle cx={scx} cy={scy} r={sr} fill="#070d1a" stroke="#475569" strokeWidth={1.3} />
            {/* Real axis */}
            <line x1={scx - sr} y1={scy} x2={scx + sr} y2={scy} stroke="#334155" strokeWidth={0.9} />

            {/* Constant Resistance Circles: r = 0.2, 0.5, 1, 2, 5 */}
            <g clipPath={`url(#smithClip_${isLarge ? 'lg' : 'sm'})`}>
              {[0.2, 0.5, 1, 2, 5].map((r) => {
                const rad = sr / (1 + r);
                const cx = scx + (r / (1 + r)) * sr;
                return (
                  <circle
                    key={`r_${r}`}
                    cx={cx}
                    cy={scy}
                    r={rad}
                    fill="none"
                    stroke={r === 1 ? '#334155' : '#1e293b'}
                    strokeWidth={r === 1 ? 1.1 : 0.75}
                  />
                );
              })}
              {/* Constant Reactance Arcs: x = +-0.5, +-1, +-2 */}
              {[0.5, 1, 2, -0.5, -1, -2].map((x) => {
                const rad = sr / Math.abs(x);
                const cy = scy - (1 / x) * sr;
                return (
                  <circle
                    key={`x_${x}`}
                    cx={scx + sr}
                    cy={cy}
                    r={rad}
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth={0.75}
                  />
                );
              })}
              {/* Pre-Layout S11 dashed */}
              {showPreLayout && (
                <path
                  d={preS11SmithPath}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth={1}
                  strokeDasharray="3 2"
                  opacity={0.45}
                />
              )}
              {/* S22 trajectory (pink) */}
              <path d={s22SmithPath} fill="none" stroke="#f472b6" strokeWidth={1.6} opacity={0.9} />
              {/* S11 trajectory (amber) */}
              <path d={s11SmithPath} fill="none" stroke="#fbbf24" strokeWidth={2.0} />
            </g>

            {/* Start / End markers */}
            <circle cx={smX(pts[0].s11.re)} cy={smY(pts[0].s11.im)} r={2.6} fill="#94a3b8" />
            <circle cx={smX(hoverPt.s22.re)} cy={smY(hoverPt.s22.im)} r={3.4} fill="#f472b6" stroke="#fff" strokeWidth={1} />
            <circle cx={smX(hoverPt.s11.re)} cy={smY(hoverPt.s11.im)} r={4} fill="#fbbf24" stroke="#fff" strokeWidth={1.2} />

            {/* Labels: Short (0), Matched (1), Open (∞) */}
            <text x={scx - sr - 2} y={scy + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
              0
            </text>
            <text x={scx + sr + 3} y={scy + 3} textAnchor="start" fill="#64748b" fontSize="8" fontFamily="monospace">
              ∞
            </text>
            <text x={scx} y={scy - sr - 4} textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">
              +jX (Ind)
            </text>
            <text x={scx} y={scy + sr + 10} textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">
              -jX (Cap)
            </text>
          </svg>
          <div className="w-full flex items-center justify-between text-[9.5px] font-mono text-slate-300 pt-1 border-t border-slate-800/80 mt-1">
            <span>
              <b className="text-amber-300">S₁₁</b> ∠{hoverPt.s11.phaseDeg}° · VSWR {vswr11 > 99 ? '>99' : vswr11.toFixed(1)}
            </span>
            <span>
              <b className="text-pink-300">S₂₂</b> ∠{hoverPt.s22.phaseDeg}°
            </span>
          </div>
        </div>

        {/* Sub-Panel: MSG/MAG & H21 (fT/fmax) OR S-Parameter Phase */}
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-2 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="text-[10px] font-bold text-slate-200">
              {showPhaseAndGain === 'rfgain'
                ? 'MSG / MAG & |H₂₁| (f_T / f_max)'
                : lang === 'en'
                ? 'S-Parameter Phase (°)'
                : 'S-Parametre Fazı (°)'}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setShowPhaseAndGain('rfgain')}
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                  showPhaseAndGain === 'rfgain'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-900 text-slate-400'
                }`}
              >
                MAG/H21
              </button>
              <button
                type="button"
                onClick={() => setShowPhaseAndGain('phase')}
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                  showPhaseAndGain === 'phase'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-900 text-slate-400'
                }`}
              >
                Phase°
              </button>
            </div>
          </div>

          <svg viewBox={`0 0 ${svgW} ${subH}`} className="w-full h-auto block">
            <defs>
              <clipPath id={sSubClipId}>
                <rect x={padL} y={padT} width={plotW} height={subPlotH} />
              </clipPath>
            </defs>
            <rect x={padL} y={padT} width={plotW} height={subPlotH} fill="#070d1a" stroke="#1e293b" />
            {showPhaseAndGain === 'rfgain' ? (
              <>
                {/* 0 dB Unity Gain reference line */}
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={yOfRfGain(0)}
                  y2={yOfRfGain(0)}
                  stroke="#f59e0b"
                  strokeWidth={1}
                  strokeDasharray="3 2"
                />
                <text x={padL - 4} y={yOfRfGain(0) + 3} textAnchor="end" fill="#f59e0b" fontSize="8" fontFamily="monospace">
                  0dB
                </text>
                <text x={padL - 4} y={padT + 8} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
                  {gainMax}
                </text>
                <g clipPath={`url(#${sSubClipId})`}>
                <path
                  d={pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfRfGain(p.msgMagDb).toFixed(1)}`)
                    .join(' ')}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={1.8}
                />
                <path
                  d={pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfRfGain(p.h21Db).toFixed(1)}`)
                    .join(' ')}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={1.7}
                  strokeDasharray="4 2"
                />
                </g>
              </>
            ) : (
              <>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={yOfPhase(0)}
                  y2={yOfPhase(0)}
                  stroke="#334155"
                  strokeDasharray="2 2"
                />
                <text x={padL - 4} y={padT + 7} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
                  +180
                </text>
                <text x={padL - 4} y={padT + subPlotH} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
                  -180
                </text>
                <g clipPath={`url(#${sSubClipId})`}>
                <path
                  d={pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfPhase(p.s21.phaseDeg).toFixed(1)}`)
                    .join(' ')}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={1.7}
                />
                <path
                  d={pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfPhase(p.s11.phaseDeg).toFixed(1)}`)
                    .join(' ')}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth={1.5}
                />
                </g>
              </>
            )}
            <line
              x1={xOfF(hoverPt.freqHz)}
              x2={xOfF(hoverPt.freqHz)}
              y1={padT}
              y2={padT + subPlotH}
              stroke="#e2e8f0"
              strokeDasharray="2 2"
              opacity={0.7}
              clipPath={`url(#${sSubClipId})`}
            />
          </svg>

          <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-300 pt-1">
            {showPhaseAndGain === 'rfgain' ? (
              <>
                <span className="text-emerald-300">
                  {hoverPt.isMag ? 'MAG' : 'MSG'}: {hoverPt.msgMagDb} dB
                </span>
                <span className="text-sky-300">|H₂₁|: {hoverPt.h21Db} dB</span>
                <span className="text-slate-400">K: {hoverPt.rollettK}</span>
              </>
            ) : (
              <>
                <span className="text-cyan-300">∠S₂₁: {hoverPt.s21.phaseDeg}°</span>
                <span className="text-amber-300">∠S₁₁: {hoverPt.s11.phaseDeg}°</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Subtle Companion Link to EEENHUB EM Studio (Full-Wave 2D/3D Antennas & PCB VNA) */}
      <a
        href="../em/"
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-rose-950/30 hover:bg-rose-950/55 border border-rose-500/35 hover:border-rose-400/70 text-[10px] text-rose-100 transition group"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <Radio className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="truncate">
            {lang === 'en'
              ? 'Full-wave 2D/3D antennas, waveguides & PCB S-parameters?'
              : 'Tam-dalga 2B/3B anten, dalga kılavuzu & PCB S-parametreleri?'}
          </span>
        </span>
        <span className="font-mono font-bold text-rose-300 group-hover:text-white shrink-0">
          EM Studio ↗
        </span>
      </a>
    </div>
  );
};

// ============================================================================
// 2. Z-PARAMETER IMPEDANCE MATRIX VIEW (.ZP)
// ============================================================================

export interface ZParamViewProps {
  lang: Language;
  nets: ExtractedNet[];
  result: RfNetworkResult;
  port1: string;
  port2: string;
  onChangePort1: (v: string) => void;
  onChangePort2: (v: string) => void;
  includeLoadCap: boolean;
  onChangeIncludeLoadCap: (v: boolean) => void;
  showPreLayout: boolean;
  onChangeShowPreLayout: (v: boolean) => void;
  fStartHz?: number;
  fStopHz?: number;
  ptsPerDec?: number;
  onChangeFreqSweep?: (next: { fStartHz?: number; fStopHz?: number; ptsPerDec?: number }) => void;
  isLarge?: boolean;
}

export const ZParamView: React.FC<ZParamViewProps> = ({
  lang,
  nets,
  result,
  port1,
  port2,
  onChangePort1,
  onChangePort2,
  includeLoadCap,
  onChangeIncludeLoadCap,
  showPreLayout,
  onChangeShowPreLayout,
  fStartHz = 1e6,
  fStopHz = 1e11,
  ptsPerDec = 14,
  onChangeFreqSweep,
  isLarge = false,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [zView, setZView] = useState<ScopeViewWindow>(FULL_SCOPE_VIEW);
  const [zPlotMode, setZPlotMode] = useState<'mag' | 'reim'>('mag');
  const [showTraces, setShowTraces] = useState({
    z11: true,
    z22: true,
    z21: true,
    z12: false,
  });

  const pts = result.points;
  const prePts = result.prePoints;
  if (pts.length === 0) return null;

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < pts.length
      ? hoverIdx
      : Math.floor(pts.length * 0.4);
  const hoverPt = pts[activeIdx] ?? pts[0];

  const fullFMinLog = Math.log10(pts[0].freqHz);
  const fullFMaxLog = Math.log10(pts[pts.length - 1].freqHz);
  const fullFSpanLog = Math.max(0.1, fullFMaxLog - fullFMinLog);
  const fMinLog = fullFMinLog + zView.x0 * fullFSpanLog;
  const fMaxLog = fullFMinLog + zView.x1 * fullFSpanLog;
  const fSpanLog = Math.max(1e-4, fMaxLog - fMinLog);

  const svgW = isLarge ? 680 : 395;
  const svgH = isLarge ? 235 : 178;
  const padL = 42;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const xOfF = (hz: number) => padL + ((Math.log10(hz) - fMinLog) / fSpanLog) * plotW;
  const zClipId = isLarge ? 'clip-rf-zparam-lg' : 'clip-rf-zparam-sm';
  const zPhClipId = isLarge ? 'clip-rf-zparam-ph-lg' : 'clip-rf-zparam-ph-sm';
  const pickZIdxFromFrac = (frac: number) => {
    const targetLog = fMinLog + frac * fSpanLog;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.abs(Math.log10(Math.max(1, pts[i].freqHz)) - targetLog);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  // Log10(|Z|) bounds
  let zLogMin = 1; // 10 Ohm
  let zLogMax = 7; // 10 MOhm
  {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      if (showTraces.z11) { lo = Math.min(lo, Math.log10(Math.max(1, p.z11.mag))); hi = Math.max(hi, Math.log10(Math.max(1, p.z11.mag))); }
      if (showTraces.z22) { lo = Math.min(lo, Math.log10(Math.max(1, p.z22.mag))); hi = Math.max(hi, Math.log10(Math.max(1, p.z22.mag))); }
      if (showTraces.z21) { lo = Math.min(lo, Math.log10(Math.max(1, p.z21.mag))); hi = Math.max(hi, Math.log10(Math.max(1, p.z21.mag))); }
      if (showTraces.z12) { lo = Math.min(lo, Math.log10(Math.max(1, p.z12.mag))); hi = Math.max(hi, Math.log10(Math.max(1, p.z12.mag))); }
    }
    if (Number.isFinite(lo) && Number.isFinite(hi)) {
      zLogMin = Math.max(0, Math.floor(lo));
      zLogMax = Math.min(9, Math.ceil(hi));
      if (zLogMax <= zLogMin) zLogMax = zLogMin + 2;
    }
  }

  const yOfZLog = (ohm: number) => {
    const lg = Math.log10(Math.max(1, ohm));
    return (
      padT +
      plotH -
      ((Math.max(zLogMin, Math.min(zLogMax, lg)) - zLogMin) / Math.max(1, zLogMax - zLogMin)) *
        plotH
    );
  };

  // Phase chart
  const phH = isLarge ? 140 : 112;
  const phPlotH = phH - padT - padB;
  const yOfPhase = (deg: number) => padT + phPlotH - ((deg + 180) / 360) * phPlotH;

  // Signed log scale for Re/Im reactance display: sign(x) * log10(1 + |x|/10)
  const signedLog = (v: number) => Math.sign(v) * Math.log10(1 + Math.abs(v) / 10);
  const maxSigned = Math.max(
    2,
    ...pts.map((p) =>
      Math.max(
        Math.abs(signedLog(p.z11.re)),
        Math.abs(signedLog(p.z11.im)),
        Math.abs(signedLog(p.z22.re)),
        Math.abs(signedLog(p.z22.im))
      )
    )
  );
  const yOfSigned = (v: number) =>
    padT + plotH * 0.5 - (signedLog(v) / maxSigned) * (plotH * 0.45);

  const decades = generateLogFreqTicks(Math.pow(10, fMinLog), Math.pow(10, fMaxLog), isLarge ? 8 : 5);

  return (
    <div className="space-y-2.5">
      <PortSelectorBar
        lang={lang}
        nets={nets}
        port1={port1}
        port2={port2}
        onChangePort1={onChangePort1}
        onChangePort2={onChangePort2}
      />

      {/* Controls */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap bg-slate-900/90 border border-slate-800 rounded-lg px-2 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZPlotMode('mag')}
            className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
              zPlotMode === 'mag'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-950 text-slate-400 hover:text-white'
            }`}
          >
            |Z| (Ω) & ∠Z
          </button>
          <button
            type="button"
            onClick={() => setZPlotMode('reim')}
            className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
              zPlotMode === 'reim'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-950 text-slate-400 hover:text-white'
            }`}
          >
            Re(Z) / Im(Z)
          </button>
        </div>
        <div className="flex items-center gap-2 text-[10px] text-slate-300">
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={showPreLayout}
              onChange={(e) => onChangeShowPreLayout(e.target.checked)}
              className="accent-indigo-500"
            />
            <span>Pre-PEX</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeLoadCap}
              onChange={(e) => onChangeIncludeLoadCap(e.target.checked)}
              className="accent-amber-500"
            />
            <span>+C_L</span>
          </label>
        </div>
      </div>

      {onChangeFreqSweep && (
        <FreqSweepBar
          lang={lang}
          fStartHz={fStartHz}
          fStopHz={fStopHz}
          ptsPerDec={ptsPerDec}
          accent="text-indigo-300"
          testIdPrefix="zparam"
          onChange={onChangeFreqSweep}
        />
      )}

      {/* Live 4-Element Z-Matrix Cards at Hovered Frequency */}
      <div className="grid grid-cols-2 gap-1.5 font-mono">
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="flex justify-between text-[9.5px] font-sans text-slate-400">
            <span>Z₁₁ ({lang === 'en' ? 'Input' : 'Giriş'})</span>
            <span className="font-mono text-amber-300">∠{hoverPt.z11.phaseDeg}°</span>
          </div>
          <div className="text-[11px] font-bold text-amber-300 truncate">
            {formatComplexZ(hoverPt.z11.re, hoverPt.z11.im)}
          </div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="flex justify-between text-[9.5px] font-sans text-slate-400">
            <span>Z₂₂ ({lang === 'en' ? 'Output' : 'Çıkış'})</span>
            <span className="font-mono text-pink-300">∠{hoverPt.z22.phaseDeg}°</span>
          </div>
          <div className="text-[11px] font-bold text-pink-300 truncate">
            {formatComplexZ(hoverPt.z22.re, hoverPt.z22.im)}
          </div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="flex justify-between text-[9.5px] font-sans text-slate-400">
            <span>Z₂₁ (Transimp.)</span>
            <span className="font-mono text-cyan-300">|{formatOhmCompact(hoverPt.z21.mag)}Ω|</span>
          </div>
          <div className="text-[11px] font-bold text-cyan-300 truncate">
            {formatComplexZ(hoverPt.z21.re, hoverPt.z21.im)}
          </div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="flex justify-between text-[9.5px] font-sans text-slate-400">
            <span>Z₁₂ ({lang === 'en' ? 'Reverse' : 'Ters'})</span>
            <span className="font-mono text-violet-300">|{formatOhmCompact(hoverPt.z12.mag)}Ω|</span>
          </div>
          <div className="text-[11px] font-bold text-violet-300 truncate">
            {formatComplexZ(hoverPt.z12.re, hoverPt.z12.im)}
          </div>
        </div>
      </div>

      {/* Trace toggles + cursor freq */}
      {zPlotMode === 'mag' && (
        <div className="flex items-center justify-between gap-1 flex-wrap">
          <div className="flex items-center gap-1">
            {(
              [
                { key: 'z11', label: 'Z11', color: '#fbbf24' },
                { key: 'z22', label: 'Z22', color: '#f472b6' },
                { key: 'z21', label: 'Z21', color: '#22d3ee' },
                { key: 'z12', label: 'Z12', color: '#a78bfa' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setShowTraces((prev) => ({ ...prev, [t.key]: !prev[t.key] }))}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                  showTraces[t.key]
                    ? 'bg-slate-900 border-slate-600 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-500 opacity-60'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
          <span className="text-[10px] font-mono text-slate-300">
            f={formatFreqShort(hoverPt.freqHz)}
          </span>
        </div>
      )}

      {/* Main Z-Parameter SVG Plot (Mouse Wheel / Box-Zoom / Pan enabled!) */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-1.5">
        <InteractivePlotSurface
          lang={lang}
          view={zView}
          onChangeView={setZView}
          plotFracs={{ left: padL / svgW, right: padR / svgW, top: padT / svgH, bottom: padB / svgH }}
          allowYZoom={false}
          formatRangeLabel={(fx0, fx1) =>
            `${formatShortFreqTick(Math.pow(10, fMinLog + fx0 * fSpanLog))}Hz → ${formatShortFreqTick(Math.pow(10, fMinLog + fx1 * fSpanLog))}Hz`
          }
          isLarge={isLarge}
          testId={isLarge ? 'scope-zparam-surface' : 'inline-zparam-surface'}
        >
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto block cursor-crosshair select-none"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * svgW;
            const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
            setHoverIdx(pickZIdxFromFrac(frac));
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <clipPath id={zClipId}>
              <rect x={padL} y={padT} width={plotW} height={plotH} />
            </clipPath>
          </defs>
          <rect x={padL} y={padT} width={plotW} height={plotH} fill="#070d1a" stroke="#1e293b" />
          {decades.map((f) => {
            const gx = xOfF(f);
            return (
              <g key={f}>
                <line x1={gx} x2={gx} y1={padT} y2={padT + plotH} stroke="#1e293b" strokeDasharray="2 3" />
                <text x={gx} y={svgH - 6} textAnchor="middle" fill="#64748b" fontSize="8.5" fontFamily="monospace">
                  {formatShortFreqTick(f)}
                </text>
              </g>
            );
          })}

          {zPlotMode === 'mag' ? (
            <>
              {Array.from({ length: zLogMax - zLogMin + 1 }, (_, idx) => zLogMin + idx).map((exp) => {
                const ohm = Math.pow(10, exp);
                const gy = yOfZLog(ohm);
                return (
                  <g key={exp}>
                    <line x1={padL} x2={padL + plotW} y1={gy} y2={gy} stroke="#1e293b" strokeDasharray="2 3" />
                    <text x={padL - 4} y={gy + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
                      {formatOhmCompact(ohm)}
                    </text>
                  </g>
                );
              })}

              <g clipPath={`url(#${zClipId})`}>
              {showPreLayout && showTraces.z11 && (
                <path
                  d={prePts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfZLog(p.z11.mag).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth={1.1}
                  strokeDasharray="4 3"
                  opacity={0.45}
                />
              )}
              {showPreLayout && showTraces.z22 && (
                <path
                  d={prePts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfZLog(p.z22.mag).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#f472b6"
                  strokeWidth={1.1}
                  strokeDasharray="4 3"
                  opacity={0.45}
                />
              )}
              {showTraces.z12 && (
                <path
                  d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfZLog(p.z12.mag).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#a78bfa"
                  strokeWidth={1.4}
                />
              )}
              {showTraces.z21 && (
                <path
                  d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfZLog(p.z21.mag).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={1.8}
                />
              )}
              {showTraces.z22 && (
                <path
                  d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfZLog(p.z22.mag).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#f472b6"
                  strokeWidth={1.9}
                />
              )}
              {showTraces.z11 && (
                <path
                  d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfZLog(p.z11.mag).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth={2.0}
                />
              )}
              </g>
              <text x={padL + 5} y={padT + 10} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                |Z_ij(jω)| (Ω, Log)
              </text>
            </>
          ) : (
            <>
              <line
                x1={padL}
                x2={padL + plotW}
                y1={padT + plotH * 0.5}
                y2={padT + plotH * 0.5}
                stroke="#475569"
              />
              <text x={padL - 4} y={padT + plotH * 0.5 + 3} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">
                0Ω
              </text>
              <text x={padL - 4} y={padT + 9} textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                +Ind/R
              </text>
              <text x={padL - 4} y={padT + plotH - 2} textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                -Cap
              </text>
              <g clipPath={`url(#${zClipId})`}>
              <path
                d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfSigned(p.z11.re).toFixed(1)}`).join(' ')}
                fill="none"
                stroke="#fbbf24"
                strokeWidth={1.7}
              />
              <path
                d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfSigned(p.z11.im).toFixed(1)}`).join(' ')}
                fill="none"
                stroke="#fbbf24"
                strokeWidth={1.5}
                strokeDasharray="4 2"
              />
              <path
                d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfSigned(p.z22.re).toFixed(1)}`).join(' ')}
                fill="none"
                stroke="#f472b6"
                strokeWidth={1.7}
              />
              <path
                d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfSigned(p.z22.im).toFixed(1)}`).join(' ')}
                fill="none"
                stroke="#f472b6"
                strokeWidth={1.5}
                strokeDasharray="4 2"
              />
              </g>
              <text x={padL + 5} y={padT + 10} fill="#94a3b8" fontSize="8" fontFamily="monospace">
                Solid=Re(Z) · Dashed=Im(Z) (Z11 amber, Z22 pink)
              </text>
            </>
          )}

          <line
            x1={xOfF(hoverPt.freqHz)}
            x2={xOfF(hoverPt.freqHz)}
            y1={padT}
            y2={padT + plotH}
            stroke="#e2e8f0"
            strokeDasharray="2 2"
            opacity={0.75}
            clipPath={`url(#${zClipId})`}
          />
        </svg>
        </InteractivePlotSurface>
      </div>

      {/* Phase Chart (Z11 & Z22) */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-1.5">
        <svg viewBox={`0 0 ${svgW} ${phH}`} className="w-full h-auto block">
          <defs>
            <clipPath id={zPhClipId}>
              <rect x={padL} y={padT} width={plotW} height={phPlotH} />
            </clipPath>
          </defs>
          <rect x={padL} y={padT} width={plotW} height={phPlotH} fill="#070d1a" stroke="#1e293b" />
          <line x1={padL} x2={padL + plotW} y1={yOfPhase(0)} y2={yOfPhase(0)} stroke="#334155" strokeDasharray="2 2" />
          <line x1={padL} x2={padL + plotW} y1={yOfPhase(-90)} y2={yOfPhase(-90)} stroke="#1e293b" strokeDasharray="2 3" />
          <text x={padL - 4} y={padT + 8} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">+180°</text>
          <text x={padL - 4} y={yOfPhase(0) + 3} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">0°</text>
          <text x={padL - 4} y={yOfPhase(-90) + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">-90°</text>
          <g clipPath={`url(#${zPhClipId})`}>
          <path
            d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfPhase(p.z11.phaseDeg).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#fbbf24"
            strokeWidth={1.6}
          />
          <path
            d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfPhase(p.z22.phaseDeg).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#f472b6"
            strokeWidth={1.6}
          />
          <line
            x1={xOfF(hoverPt.freqHz)}
            x2={xOfF(hoverPt.freqHz)}
            y1={padT}
            y2={padT + phPlotH}
            stroke="#e2e8f0"
            strokeDasharray="2 2"
            opacity={0.7}
          />
          </g>
          <text x={padL + 5} y={padT + 10} fill="#94a3b8" fontSize="8" fontFamily="monospace">
            ∠Z₁₁ (amber) & ∠Z₂₂ (pink) — -90° = Capacitive, 0° = Resistive
          </text>
        </svg>
      </div>
    </div>
  );
};

// ============================================================================
// 3. SPICE .NOISE SPECTRAL DENSITY, NOISE FIGURE & PER-DEVICE BREAKDOWN VIEW
// ============================================================================

export interface NoiseSimViewProps {
  lang: Language;
  nets: ExtractedNet[];
  result: NoiseAnalysisResult;
  port1: string;
  port2: string;
  onChangePort1: (v: string) => void;
  onChangePort2: (v: string) => void;
  sourceResOhm: number;
  onChangeSourceResOhm: (v: number) => void;
  tempC: number;
  onChangeTempC: (v: number) => void;
  fStartHz?: number;
  fStopHz?: number;
  ptsPerDec?: number;
  onChangeFreqSweep?: (next: { fStartHz?: number; fStopHz?: number; ptsPerDec?: number }) => void;
  onSelectMosfet?: (mosfetId: string | null) => void;
  isLarge?: boolean;
}

export const NoiseSimView: React.FC<NoiseSimViewProps> = ({
  lang,
  nets,
  result,
  port1,
  port2,
  onChangePort1,
  onChangePort2,
  sourceResOhm,
  onChangeSourceResOhm,
  tempC,
  onChangeTempC,
  fStartHz = 10,
  fStopHz = 1e9,
  ptsPerDec = 10,
  onChangeFreqSweep,
  onSelectMosfet,
  isLarge = false,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [nView, setNView] = useState<ScopeViewWindow>(FULL_SCOPE_VIEW);
  const [spectrumRef, setSpectrumRef] = useState<'input' | 'output'>('input');

  const pts = result.points;
  const m = result.metrics;
  if (pts.length === 0) return null;

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < pts.length
      ? hoverIdx
      : Math.floor(pts.length * 0.55);
  const hoverPt = pts[activeIdx] ?? pts[0];

  const fullFMinLog = Math.log10(pts[0].freqHz);
  const fullFMaxLog = Math.log10(pts[pts.length - 1].freqHz);
  const fullFSpanLog = Math.max(0.1, fullFMaxLog - fullFMinLog);
  const fMinLog = fullFMinLog + nView.x0 * fullFSpanLog;
  const fMaxLog = fullFMinLog + nView.x1 * fullFSpanLog;
  const fSpanLog = Math.max(1e-4, fMaxLog - fMinLog);

  const svgW = isLarge ? 680 : 395;
  const svgH = isLarge ? 235 : 180;
  const padL = 44;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const xOfF = (hz: number) => padL + ((Math.log10(hz) - fMinLog) / fSpanLog) * plotW;
  const nClipId = isLarge ? 'clip-rf-noise-lg' : 'clip-rf-noise-sm';
  const nfClipId = isLarge ? 'clip-rf-nf-lg' : 'clip-rf-nf-sm';
  const pickNIdxFromFrac = (frac: number) => {
    const targetLog = fMinLog + frac * fSpanLog;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.abs(Math.log10(Math.max(1, pts[i].freqHz)) - targetLog);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  // Pick plotted series (Input-Referred vs Output Noise in nV/rtHz)
  const getMain = (p: (typeof pts)[number]) =>
    spectrumRef === 'input' ? p.vInTotalNvRtHz : p.vOutTotalNvRtHz;
  const getThermal = (p: (typeof pts)[number]) =>
    spectrumRef === 'input'
      ? p.vOutThermalNvRtHz / Math.max(1e-6, p.gainMag)
      : p.vOutThermalNvRtHz;
  const getFlicker = (p: (typeof pts)[number]) =>
    spectrumRef === 'input'
      ? p.vOutFlickerNvRtHz / Math.max(1e-6, p.gainMag)
      : p.vOutFlickerNvRtHz;

  // Compute clean log10 bounds over the main passband (ignore extreme HF blow-up past rolloff for input-referred)
  const sampleVals = pts
    .filter((p) => (spectrumRef === 'input' ? p.gainMag >= 0.05 * Math.max(1e-5, pts[0].gainMag) : true))
    .map((p) => Math.max(0.1, getMain(p)));
  const rawMin = sampleVals.length > 0 ? Math.min(...sampleVals, m.rsThermalFloorNvRtHz) : 0.5;
  const rawMax = sampleVals.length > 0 ? Math.max(...sampleVals) : 1000;
  const nLogMin = Math.floor(Math.log10(Math.max(0.1, rawMin * 0.7)));
  const nLogMax = Math.max(nLogMin + 2, Math.ceil(Math.log10(Math.max(1, rawMax * 1.6))));

  const yOfNv = (nv: number) => {
    const lg = Math.log10(Math.max(Math.pow(10, nLogMin), nv));
    return (
      padT +
      plotH -
      ((Math.max(nLogMin, Math.min(nLogMax, lg)) - nLogMin) / Math.max(1, nLogMax - nLogMin)) *
        plotH
    );
  };

  // Noise Figure subplot bounds
  const nfH = isLarge ? 140 : 112;
  const nfPlotH = nfH - padT - padB;
  const nfMax = Math.min(
    60,
    Math.max(15, Math.ceil((Math.min(55, Math.max(...pts.slice(0, Math.floor(pts.length * 0.75)).map((p) => p.noiseFigureDb))) + 3) / 5) * 5)
  );
  const yOfNf = (nf: number) =>
    padT + nfPlotH - (Math.max(0, Math.min(nfMax, nf)) / nfMax) * nfPlotH;

  const decades = generateLogFreqTicks(Math.pow(10, fMinLog), Math.pow(10, fMaxLog), isLarge ? 8 : 5);

  return (
    <div className="space-y-2.5">
      <PortSelectorBar
        lang={lang}
        nets={nets}
        port1={port1}
        port2={port2}
        onChangePort1={onChangePort1}
        onChangePort2={onChangePort2}
      />

      {/* Source Resistance Rs + Temperature T + Input/Output Reference Toggle */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2 space-y-2">
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] text-slate-400 font-bold">R_s:</span>
            {[50, 200, 1000, 10000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeSourceResOhm(val)}
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold border cursor-pointer ${
                  sourceResOhm === val
                    ? 'bg-teal-600 border-teal-400 text-white'
                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                {val >= 1000 ? `${val / 1000}kΩ` : `${val}Ω`}
              </button>
            ))}
            <input
              type="number"
              data-testid="noise-rs-input"
              min={0}
              max={1000000}
              step={10}
              value={sourceResOhm}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0) onChangeSourceResOhm(v);
              }}
              title={lang === 'en' ? 'Custom source resistance R_s (Ω)' : 'Özel kaynak direnci R_s (Ω)'}
              className="w-16 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 font-mono text-[9.5px] font-bold text-teal-300"
            />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSpectrumRef('input')}
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                spectrumRef === 'input'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-950 text-slate-400 hover:text-white'
              }`}
            >
              V_n,in
            </button>
            <button
              type="button"
              onClick={() => setSpectrumRef('output')}
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                spectrumRef === 'output'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-950 text-slate-400 hover:text-white'
              }`}
            >
              V_n,out
            </button>
          </div>
        </div>
        <label className="flex items-center gap-2 text-[10px]">
          <span className="text-slate-400 font-bold shrink-0">
            {lang === 'en' ? 'Temp (4k_BT):' : 'Sıcaklık (4k_BT):'}
          </span>
          <input
            type="range"
            min={-40}
            max={125}
            step={5}
            value={tempC}
            onChange={(e) => onChangeTempC(parseInt(e.target.value, 10))}
            className="flex-1 accent-teal-500"
          />
          <b className="font-mono text-teal-300 w-16 text-right">
            {tempC}°C ({Math.round(tempC + 273.15)}K)
          </b>
        </label>
      </div>

      {onChangeFreqSweep && (
        <FreqSweepBar
          lang={lang}
          fStartHz={fStartHz}
          fStopHz={fStopHz}
          ptsPerDec={ptsPerDec}
          accent="text-teal-300"
          testIdPrefix="noise"
          onChange={onChangeFreqSweep}
        />
      )}

      {/* Key Noise Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono">
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="text-[9.5px] text-slate-400 font-sans">
            V_n,in @ {formatFreqShort(m.spotFreqHz)}
          </div>
          <div className="text-xs font-bold text-sky-300">
            {formatNoiseDensity(m.spotInNoiseNvRtHz)}
          </div>
          <div className="text-[9px] text-slate-500">R_s={m.rsThermalFloorNvRtHz}nV/√Hz</div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="text-[9.5px] text-slate-400 font-sans">1/f Corner (f_c)</div>
          <div className="text-xs font-bold text-fuchsia-300">
            {m.flickerCornerHz !== null ? formatFreqShort(m.flickerCornerHz) : '—'}
          </div>
          <div className="text-[9px] text-slate-500">Flicker = Thermal</div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="text-[9.5px] text-slate-400 font-sans">Min NF (IEEE)</div>
          <div className="text-xs font-bold text-teal-300">{m.minNfDb} dB</div>
          <div className="text-[9px] text-slate-500">@ {formatFreqShort(m.minNfFreqHz)}</div>
        </div>
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
          <div className="text-[9.5px] text-slate-400 font-sans">Int. Out RMS</div>
          <div className="text-xs font-bold text-amber-300">
            {formatRmsNoise(m.integratedOutNoiseUvRms)}
          </div>
          <div className="text-[9px] text-slate-500">
            In: {formatRmsNoise(m.integratedInNoiseUvRms)}
          </div>
        </div>
      </div>

      {/* Log-Log Noise Spectral Density SVG Plot */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-1.5">
        <div className="flex items-center justify-between px-1 pb-1 text-[10px]">
          <span className="font-bold text-slate-200 flex items-center gap-1">
            <Waves className="w-3 h-3 text-teal-400" />
            <span>
              {spectrumRef === 'input'
                ? lang === 'en'
                  ? 'Input-Referred Noise PSD (nV/√Hz)'
                  : 'Girişe İndirgenmiş Gürültü PSD (nV/√Hz)'
                : lang === 'en'
                ? 'Output Noise PSD (nV/√Hz)'
                : 'Çıkış Gürültü PSD (nV/√Hz)'}
            </span>
          </span>
          <span className="font-mono text-slate-300">f={formatFreqShort(hoverPt.freqHz)}</span>
        </div>

        <InteractivePlotSurface
          lang={lang}
          view={nView}
          onChangeView={setNView}
          plotFracs={{ left: padL / svgW, right: padR / svgW, top: padT / svgH, bottom: padB / svgH }}
          allowYZoom={false}
          formatRangeLabel={(fx0, fx1) =>
            `${formatShortFreqTick(Math.pow(10, fMinLog + fx0 * fSpanLog))}Hz → ${formatShortFreqTick(Math.pow(10, fMinLog + fx1 * fSpanLog))}Hz`
          }
          isLarge={isLarge}
          testId={isLarge ? 'scope-noise-surface' : 'inline-noise-surface'}
        >
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto block cursor-crosshair select-none"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * svgW;
            const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
            setHoverIdx(pickNIdxFromFrac(frac));
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <clipPath id={nClipId}>
              <rect x={padL} y={padT} width={plotW} height={plotH} />
            </clipPath>
          </defs>
          <rect x={padL} y={padT} width={plotW} height={plotH} fill="#070d1a" stroke="#1e293b" />

          {/* Log Y Grid */}
          {Array.from({ length: nLogMax - nLogMin + 1 }, (_, idx) => nLogMin + idx).map((exp) => {
            const nv = Math.pow(10, exp);
            const gy = yOfNv(nv);
            const label =
              nv >= 1e3 ? `${(nv / 1e3).toFixed(0)}µV` : nv >= 1 ? `${nv.toFixed(0)}nV` : `${nv}nV`;
            return (
              <g key={exp}>
                <line x1={padL} x2={padL + plotW} y1={gy} y2={gy} stroke="#1e293b" strokeDasharray="2 3" />
                <text x={padL - 4} y={gy + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
                  {label}
                </text>
              </g>
            );
          })}

          {/* Dynamic Log-Freq X Grid */}
          {decades.map((f) => {
            const gx = xOfF(f);
            return (
              <g key={f}>
                <line x1={gx} x2={gx} y1={padT} y2={padT + plotH} stroke="#1e293b" strokeDasharray="2 3" />
                <text x={gx} y={svgH - 6} textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">
                  {formatShortFreqTick(f)}
                </text>
              </g>
            );
          })}

          <g clipPath={`url(#${nClipId})`}>
          {/* Rs Thermal Floor Line (in Input-Referred mode) */}
          {spectrumRef === 'input' && m.rsThermalFloorNvRtHz > 0 && (
            <line
              x1={padL}
              x2={padL + plotW}
              y1={yOfNv(m.rsThermalFloorNvRtHz)}
              y2={yOfNv(m.rsThermalFloorNvRtHz)}
              stroke="#64748b"
              strokeWidth={1}
              strokeDasharray="2 3"
            />
          )}

          {/* Flicker Corner Vertical Marker f_c */}
          {m.flickerCornerHz !== null &&
            m.flickerCornerHz >= pts[0].freqHz &&
            m.flickerCornerHz <= pts[pts.length - 1].freqHz && (
              <g>
                <line
                  x1={xOfF(m.flickerCornerHz)}
                  x2={xOfF(m.flickerCornerHz)}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="#e879f9"
                  strokeWidth={1.1}
                  strokeDasharray="3 2"
                />
                <text
                  x={Math.min(padL + plotW - 36, xOfF(m.flickerCornerHz) + 4)}
                  y={padT + 11}
                  fill="#e879f9"
                  fontSize="8"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  f_c={formatFreqShort(m.flickerCornerHz)}
                </text>
              </g>
            )}

          {/* 1/f Flicker Component (dashed fuchsia) */}
          <path
            d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfNv(getFlicker(p)).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#e879f9"
            strokeWidth={1.3}
            strokeDasharray="4 2"
            opacity={0.85}
          />
          {/* Thermal Component (dashed emerald) */}
          <path
            d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfNv(getThermal(p)).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#34d399"
            strokeWidth={1.3}
            strokeDasharray="4 2"
            opacity={0.85}
          />
          {/* Total Noise PSD (solid sky / amber) */}
          <path
            d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfNv(getMain(p)).toFixed(1)}`).join(' ')}
            fill="none"
            stroke={spectrumRef === 'input' ? '#38bdf8' : '#fbbf24'}
            strokeWidth={2.2}
          />

          {/* Hover Crosshair */}
          <line
            x1={xOfF(hoverPt.freqHz)}
            x2={xOfF(hoverPt.freqHz)}
            y1={padT}
            y2={padT + plotH}
            stroke="#e2e8f0"
            strokeDasharray="2 2"
            opacity={0.75}
          />
          <circle
            cx={xOfF(hoverPt.freqHz)}
            cy={yOfNv(getMain(hoverPt))}
            r={3.5}
            fill={spectrumRef === 'input' ? '#38bdf8' : '#fbbf24'}
            stroke="#090d16"
          />
          </g>
        </svg>
        </InteractivePlotSurface>

        {/* Live Legend & Hover Readout */}
        <div className="flex items-center justify-between flex-wrap gap-1 px-1.5 pt-1 text-[9.5px] font-mono">
          <span className={spectrumRef === 'input' ? 'text-sky-300 font-bold' : 'text-amber-300 font-bold'}>
            Total: {formatNoiseDensity(getMain(hoverPt))}
          </span>
          <span className="text-emerald-300">Thermal: {formatNoiseDensity(getThermal(hoverPt))}</span>
          <span className="text-fuchsia-300">1/f: {formatNoiseDensity(getFlicker(hoverPt))}</span>
        </div>
      </div>

      {/* IEEE Noise Figure NF(f) Chart */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-1.5">
        <div className="flex items-center justify-between px-1 pb-0.5 text-[10px]">
          <span className="font-bold text-teal-300 flex items-center gap-1">
            <Activity className="w-3 h-3" />
            <span>IEEE Noise Figure NF(f) (R_s={sourceResOhm}Ω, T₀=290K)</span>
          </span>
          <span className="font-mono text-teal-200 font-bold">NF = {hoverPt.noiseFigureDb} dB</span>
        </div>
        <svg viewBox={`0 0 ${svgW} ${nfH}`} className="w-full h-auto block">
          <defs>
            <clipPath id={nfClipId}>
              <rect x={padL} y={padT} width={plotW} height={nfPlotH} />
            </clipPath>
          </defs>
          <rect x={padL} y={padT} width={plotW} height={nfPlotH} fill="#070d1a" stroke="#1e293b" />
          {[0, 0.5, 1].map((frac, i) => {
            const v = nfMax * (1 - frac);
            const gy = padT + frac * nfPlotH;
            return (
              <g key={i}>
                <line x1={padL} x2={padL + plotW} y1={gy} y2={gy} stroke="#1e293b" strokeDasharray="2 3" />
                <text x={padL - 4} y={gy + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
                  {v.toFixed(0)}dB
                </text>
              </g>
            );
          })}
          <g clipPath={`url(#${nfClipId})`}>
          <path
            d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOfF(p.freqHz).toFixed(1)},${yOfNf(p.noiseFigureDb).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#2dd4bf"
            strokeWidth={1.9}
          />
          <line
            x1={xOfF(hoverPt.freqHz)}
            x2={xOfF(hoverPt.freqHz)}
            y1={padT}
            y2={padT + nfPlotH}
            stroke="#e2e8f0"
            strokeDasharray="2 2"
            opacity={0.7}
          />
          <circle cx={xOfF(hoverPt.freqHz)} cy={yOfNf(hoverPt.noiseFigureDb)} r={3.2} fill="#2dd4bf" stroke="#090d16" />
          </g>
        </svg>
      </div>

      {/* Per-Device Ranked Noise Contribution Breakdown Table */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2 space-y-1.5">
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="font-bold text-slate-200">
            {lang === 'en'
              ? 'Per-Device Noise Contribution Breakdown'
              : 'Eleman Bazlı Gürültü Katkı Dağılımı'}
          </span>
          <span className="text-[9.5px] font-mono text-slate-400">
            <span className="text-emerald-400">■ Thermal</span>{' '}
            <span className="text-fuchsia-400">■ 1/f</span>
          </span>
        </div>

        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
          {result.deviceContributions.slice(0, 12).map((dev) => {
            const isMos = dev.kind === 'nmos' || dev.kind === 'pmos';
            return (
              <div
                key={dev.id}
                role={isMos ? 'button' : undefined}
                tabIndex={isMos ? 0 : undefined}
                onClick={() => isMos && onSelectMosfet && onSelectMosfet(dev.id)}
                onKeyDown={(e) => {
                  if (isMos && onSelectMosfet && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectMosfet(dev.id);
                  }
                }}
                className={`p-1.5 rounded-lg bg-slate-900/80 border border-slate-800/90 space-y-1 ${
                  isMos ? 'cursor-pointer hover:border-sky-500/50 transition' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="font-bold text-slate-100 truncate">{dev.label}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-slate-400">{formatRmsNoise(dev.integratedOutUvRms)}</span>
                    <span className="font-bold text-amber-300 w-10 text-right">{dev.totalPct.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-500"
                    style={{ width: `${Math.min(100, dev.thermalPct)}%` }}
                    title={`Thermal: ${dev.thermalPct}%`}
                  />
                  <div
                    className="h-full bg-fuchsia-500"
                    style={{ width: `${Math.min(100 - dev.thermalPct, dev.flickerPct)}%` }}
                    title={`1/f Flicker: ${dev.flickerPct}%`}
                  />
                </div>
                <div className="flex items-center justify-between text-[9px] text-slate-400 font-mono">
                  <span className="truncate">{dev.detail}</span>
                  <span className="shrink-0 ml-2">
                    Th {dev.thermalPct}% · 1/f {dev.flickerPct}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
