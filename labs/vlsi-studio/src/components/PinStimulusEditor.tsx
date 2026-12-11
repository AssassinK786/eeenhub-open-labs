import React, { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  PinStimulusConfig,
  StimulusKind,
  parsePwlSpec,
  resolvePulseParams,
} from '../engine/spiceSimulator';

export interface PinStimulusEditorProps {
  lang: Language;
  pinName: string;
  pinIndex: number;
  cfg: PinStimulusConfig;
  vddVoltage: number;
  durationNs: number;
  basePeriodNs: number;
  riseTimePs: number;
  isFbLocked?: boolean;
  fbOutName?: string;
  compact?: boolean;
  testIdPrefix?: string;
  onChange: (patch: Partial<PinStimulusConfig>) => void;
  onRemove: () => void;
  onAutoScaleY?: () => void;
}

const numOrUndef = (raw: string): number | undefined => {
  if (raw.trim() === '') return undefined;
  const v = parseFloat(raw);
  return Number.isFinite(v) ? v : undefined;
};

export const PinStimulusEditor: React.FC<PinStimulusEditorProps> = ({
  lang,
  pinName,
  pinIndex,
  cfg,
  vddVoltage,
  durationNs,
  basePeriodNs,
  riseTimePs,
  isFbLocked = false,
  fbOutName,
  compact = false,
  testIdPrefix = 'tran',
  onChange,
  onRemove,
  onAutoScaleY,
}) => {
  const [proOpen, setProOpen] = useState<boolean>(false);

  const defaultRiseNs = Math.max(1e-4, riseTimePs * 1e-3);
  const pulse = resolvePulseParams(cfg, pinIndex, vddVoltage, basePeriodNs, defaultRiseNs);
  const dutyPct = Math.round((pulse.pwNs / Math.max(1e-4, pulse.perNs)) * 100);

  const isPulseKind = cfg.kind === 'clock' || cfg.kind === 'invert_clock';
  const isStepKind = cfg.kind === 'unit_step' || cfg.kind === 'fall_step';
  const hasProDrawer =
    !isFbLocked &&
    (isPulseKind ||
      isStepKind ||
      cfg.kind === 'sine' ||
      cfg.kind === 'pwl' ||
      cfg.kind === 'dc' ||
      cfg.kind === 'idc');

  // Compact SPICE source summary badge so engineers see exact values at a glance
  const spiceSummary = (() => {
    if (isPulseKind) {
      return `PULSE(${pulse.v1.toFixed(2)} ${pulse.v2.toFixed(2)} ${pulse.tdNs.toFixed(2)}n ${Math.round(
        pulse.trNs * 1000
      )}p ${Math.round(pulse.tfNs * 1000)}p ${pulse.pwNs.toFixed(2)}n ${pulse.perNs.toFixed(2)}n)`;
    }
    if (isStepKind) {
      const vLow = cfg.vLowV ?? 0;
      const vHigh = cfg.vHighV ?? vddVoltage;
      const td = cfg.stepDelayNs ?? cfg.delayNs ?? 0.2;
      const edgePs =
        cfg.kind === 'unit_step'
          ? cfg.risePs ?? riseTimePs
          : cfg.fallPs ?? cfg.risePs ?? riseTimePs;
      return `${cfg.kind === 'unit_step' ? 'STEP↑' : 'STEP↓'}(${vLow.toFixed(2)}↔${vHigh.toFixed(
        2
      )}V · td=${td.toFixed(2)}n · edge=${edgePs}p)`;
    }
    if (cfg.kind === 'sine') {
      const vo = cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(2));
      const va = cfg.ampMv ?? 20;
      const f = cfg.freqMHz ?? 10;
      const ph = cfg.phaseDeg ?? 0;
      return `SIN(${vo}V ${va}mV ${f}MHz φ=${ph}°)`;
    }
    if (cfg.kind === 'pwl') {
      const pts = parsePwlSpec(cfg.pwlSpec, vddVoltage);
      return `PWL(${pts.length} ${lang === 'en' ? 'pts' : 'nokta'})`;
    }
    return '';
  })();

  return (
    <div className="bg-slate-900/90 px-2 py-1.5 rounded-lg border border-slate-800 space-y-1.5">
      {/* Row 1: Pin Name + Remove + Waveform Type + Pro Gear Toggle */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <span className="font-mono font-bold text-white text-[10.5px] truncate">
            {cfg.kind === 'idc' ? `I(${pinName})` : `V(${pinName})`}
          </span>
          {!isFbLocked && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-undrive-${pinName}`}
              onClick={onRemove}
              title={
                lang === 'en'
                  ? 'Remove source (set pin Hi-Z / probe only)'
                  : 'Kaynağı kaldır (Hi-Z / sadece prob)'
              }
              className="p-0.5 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {isFbLocked ? (
          <span className="px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/40 text-emerald-300 font-mono text-[9.5px] font-bold">
            ⇄ {compact ? 'FB' : lang === 'en' ? `Feedback ← ${fbOutName}` : `Geri Besleme ← ${fbOutName}`}
          </span>
        ) : (
          <div className="flex items-center gap-1 shrink-0">
            <select
              data-testid={`${testIdPrefix}-pin-stim-${pinName}`}
              value={cfg.kind}
              onChange={(e) => {
                const nextKind = e.target.value as StimulusKind;
                if (nextKind === 'none') {
                  onRemove();
                  return;
                }
                onChange({
                  kind: nextKind,
                  ...(nextKind === 'sine'
                    ? {
                        dcV: cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(2)),
                        ampMv: cfg.ampMv ?? 20,
                        freqMHz: cfg.freqMHz ?? 10,
                      }
                    : {}),
                  ...(nextKind === 'dc'
                    ? { dcV: cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(2)) }
                    : {}),
                  ...(nextKind === 'idc' ? { currentUa: cfg.currentUa ?? 40 } : {}),
                  ...(nextKind === 'pwl'
                    ? {
                        pwlSpec:
                          cfg.pwlSpec ??
                          `0n 0, 0.4n 0, 0.42n ${vddVoltage.toFixed(2)}, 1.4n ${vddVoltage.toFixed(2)}, 1.42n 0`,
                      }
                    : {}),
                });
                if (nextKind === 'sine' && onAutoScaleY) onAutoScaleY();
                if (nextKind === 'pwl') setProOpen(true);
              }}
              className={`bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-sky-300 font-mono ${
                compact ? 'max-w-[116px]' : 'max-w-[158px]'
              }`}
            >
              <option value="clock">
                {compact
                  ? lang === 'en'
                    ? 'PULSE'
                    : 'DARBE'
                  : lang === 'en'
                  ? 'PULSE (V1→V2)'
                  : 'DARBE (V1→V2)'}
              </option>
              <option value="unit_step">
                {compact
                  ? lang === 'en'
                    ? 'Step u(t)'
                    : 'Basamak'
                  : lang === 'en'
                  ? 'UNIT STEP u(t)'
                  : 'BİRİM BASAMAK u(t)'}
              </option>
              <option value="fall_step">
                {compact
                  ? lang === 'en'
                    ? 'Fall Step'
                    : 'Düşen'
                  : lang === 'en'
                  ? 'FALL STEP (V2→V1)'
                  : 'DÜŞEN BASAMAK'}
              </option>
              <option value="invert_clock">
                {lang === 'en' ? 'INV PULSE' : 'TERS DARBE'}
              </option>
              <option value="sine">
                {lang === 'en' ? 'SIN (Sine)' : 'SİNÜS'}
              </option>
              <option value="pwl">
                {lang === 'en' ? 'PWL (Custom)' : 'PWL (Parçalı)'}
              </option>
              <option value="dc">DC (V)</option>
              <option value="idc">IDC (µA)</option>
              <option value="high">VDC = {vddVoltage}V</option>
              <option value="low">VDC = 0V</option>
              <option value="none">
                {lang === 'en' ? 'Off (Hi-Z)' : 'Kapalı (Hi-Z)'}
              </option>
            </select>

            {hasProDrawer && (
              <button
                type="button"
                data-testid={`${testIdPrefix}-pro-toggle-${pinName}`}
                onClick={() => setProOpen((v) => !v)}
                title={
                  lang === 'en'
                    ? 'Edit full SPICE waveform parameters (Period, PW, Delay, Tr/Tf, V1/V2, Phase, PWL)'
                    : 'Tüm SPICE sinyal parametrelerini düzenle (Periyot, Darbe Genişliği, Gecikme, Tr/Tf, V1/V2)'
                }
                className={`p-1 rounded border text-[9.5px] font-mono transition cursor-pointer ${
                  proOpen
                    ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-sky-200 hover:border-slate-500'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Live SPICE card summary button (click to open full Pro waveform editor!) */}
      {!isFbLocked && spiceSummary && (
        <button
          type="button"
          onClick={() => setProOpen((v) => !v)}
          className="w-full text-left px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-800/90 hover:border-sky-500/45 font-mono text-[9.2px] text-slate-300 truncate cursor-pointer transition"
          title={
            lang === 'en'
              ? 'Click to customize all SPICE source parameters'
              : 'Tüm SPICE kaynak parametrelerini düzenlemek için tıklayın'
          }
        >
          {spiceSummary}
        </button>
      )}

      {/* Quick Inline Controls for DC / IDC / Sine (always convenient!) */}
      {!isFbLocked && cfg.kind === 'dc' && !proOpen && (
        <div className="flex items-center gap-1.5 text-[10px] font-mono">
          <input
            type="range"
            min={0}
            max={vddVoltage}
            step={0.01}
            value={cfg.dcV ?? vddVoltage * 0.5}
            onChange={(e) => onChange({ dcV: parseFloat(e.target.value) })}
            className="flex-1 accent-amber-500 cursor-pointer"
          />
          <span className="text-amber-300 font-bold w-12 text-right">
            {(cfg.dcV ?? vddVoltage * 0.5).toFixed(3)}V
          </span>
        </div>
      )}

      {!isFbLocked && cfg.kind === 'idc' && !proOpen && (
        <div className="flex items-center gap-1.5 text-[10px] font-mono">
          <input
            type="range"
            min={5}
            max={200}
            step={5}
            value={cfg.currentUa ?? 40}
            onChange={(e) => onChange({ currentUa: parseFloat(e.target.value) })}
            className="flex-1 accent-emerald-500 cursor-pointer"
          />
          <span className="text-emerald-300 font-bold w-13 text-right">
            {cfg.currentUa ?? 40} µA
          </span>
        </div>
      )}

      {/* FULL PRO SPICE WAVEFORM PARAMETER DRAWER */}
      {!isFbLocked && proOpen && (
        <div
          data-testid={`${testIdPrefix}-pro-panel-${pinName}`}
          className="pt-1.5 border-t border-slate-800/90 space-y-1.5 text-[9.5px] font-mono"
        >
          {/* 1. FULL 7-PARAM SPICE PULSE(V1 V2 TD TR TF PW PER) */}
          {isPulseKind && (
            <>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">PER (ns)</span>
                  <input
                    type="number"
                    data-testid={`${testIdPrefix}-pulse-per-${pinName}`}
                    step={0.1}
                    min={0.05}
                    max={100000}
                    value={Number(pulse.perNs.toFixed(4))}
                    onChange={(e) => {
                      const nextPer = numOrUndef(e.target.value);
                      if (nextPer !== undefined && nextPer >= 0.05) {
                        onChange({
                          periodNs: nextPer,
                          // Keep PW valid inside new period if user already set custom PW
                          ...(cfg.pulseWidthNs !== undefined && cfg.pulseWidthNs >= nextPer
                            ? { pulseWidthNs: Number((nextPer * 0.5).toFixed(4)) }
                            : {}),
                        });
                      }
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-sky-300 font-bold"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">
                    PW (ns) <span className="text-emerald-400">{dutyPct}%</span>
                  </span>
                  <input
                    type="number"
                    data-testid={`${testIdPrefix}-pulse-pw-${pinName}`}
                    step={0.05}
                    min={0.005}
                    max={pulse.perNs}
                    value={Number(pulse.pwNs.toFixed(4))}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0.005) onChange({ pulseWidthNs: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-emerald-300 font-bold"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">TD (ns)</span>
                  <input
                    type="number"
                    data-testid={`${testIdPrefix}-pulse-td-${pinName}`}
                    step={0.05}
                    min={0}
                    max={100000}
                    value={Number(pulse.tdNs.toFixed(4))}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0) onChange({ delayNs: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 font-bold"
                  />
                </label>
              </div>
              <div className="grid grid-cols-4 gap-1">
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">TR (ps)</span>
                  <input
                    type="number"
                    data-testid={`${testIdPrefix}-pulse-tr-${pinName}`}
                    step={5}
                    min={0.5}
                    max={100000}
                    value={Math.round(pulse.trNs * 1000)}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0.5) onChange({ risePs: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">TF (ps)</span>
                  <input
                    type="number"
                    data-testid={`${testIdPrefix}-pulse-tf-${pinName}`}
                    step={5}
                    min={0.5}
                    max={100000}
                    value={Math.round(pulse.tfNs * 1000)}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0.5) onChange({ fallPs: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">V1 (V)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={-5}
                    max={10}
                    value={Number(pulse.vLow.toFixed(3))}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined) onChange({ vLowV: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">V2 (V)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={-5}
                    max={10}
                    value={Number(pulse.vHigh.toFixed(3))}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined) onChange({ vHighV: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-fuchsia-300"
                  />
                </label>
              </div>
              {/* Quick Duty Cycle Presets */}
              <div className="flex items-center justify-between gap-1 pt-0.5">
                <span className="text-[9px] text-slate-500">
                  {lang === 'en' ? 'Quick Duty:' : 'Hızlı Doluluk:'}
                </span>
                <div className="flex items-center gap-1">
                  {[20, 25, 50, 75].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() =>
                        onChange({
                          periodNs: pulse.perNs,
                          pulseWidthNs: Number(
                            Math.max(0.01, (pulse.perNs * pct) / 100 - pulse.trNs).toFixed(4)
                          ),
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[9px] text-slate-200 cursor-pointer"
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* 2. FULL STEP PARAMETERS (V1, V2, TD, TR/TF) */}
          {isStepKind && (
            <>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400 shrink-0">TD</span>
                <input
                  type="range"
                  min={0.02}
                  max={Math.max(0.5, Number((durationNs * 0.85).toFixed(2)))}
                  step={0.02}
                  value={cfg.stepDelayNs ?? cfg.delayNs ?? 0.2}
                  onChange={(e) => onChange({ stepDelayNs: parseFloat(e.target.value) })}
                  className="flex-1 accent-emerald-500 cursor-pointer"
                />
                <span className="text-emerald-300 font-bold w-11 text-right">
                  {(cfg.stepDelayNs ?? cfg.delayNs ?? 0.2).toFixed(2)}ns
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">TD (ns)</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={100000}
                    value={Number((cfg.stepDelayNs ?? cfg.delayNs ?? 0.2).toFixed(3))}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0) onChange({ stepDelayNs: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-emerald-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">
                    {cfg.kind === 'unit_step' ? 'TR (ps)' : 'TF (ps)'}
                  </span>
                  <input
                    type="number"
                    step={5}
                    min={0.5}
                    max={100000}
                    value={
                      cfg.kind === 'unit_step'
                        ? cfg.risePs ?? riseTimePs
                        : cfg.fallPs ?? cfg.risePs ?? riseTimePs
                    }
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0.5) {
                        onChange(cfg.kind === 'unit_step' ? { risePs: v } : { fallPs: v });
                      }
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">V1 (V)</span>
                  <input
                    type="number"
                    step={0.1}
                    value={cfg.vLowV ?? 0}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined) onChange({ vLowV: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">V2 (V)</span>
                  <input
                    type="number"
                    step={0.1}
                    value={cfg.vHighV ?? vddVoltage}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined) onChange({ vHighV: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-fuchsia-300"
                  />
                </label>
              </div>
            </>
          )}

          {/* 3. FULL 6-PARAM SPICE SIN(VO VA FREQ TD THETA PHI) */}
          {cfg.kind === 'sine' && (
            <>
              <div className="grid grid-cols-3 gap-1">
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">VO (V)</span>
                  <input
                    type="number"
                    step={0.02}
                    value={cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(2))}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined) onChange({ dcV: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-amber-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">VA (mV)</span>
                  <input
                    type="number"
                    step={1}
                    min={0.1}
                    value={cfg.ampMv ?? 20}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v > 0) onChange({ ampMv: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-fuchsia-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">FREQ (MHz)</span>
                  <input
                    type="number"
                    step={1}
                    min={0.001}
                    value={cfg.freqMHz ?? 10}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v > 0) onChange({ freqMHz: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-emerald-300"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">PHI (°)</span>
                  <input
                    type="number"
                    step={15}
                    min={-360}
                    max={360}
                    value={cfg.phaseDeg ?? 0}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined) onChange({ phaseDeg: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-sky-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">TD (ns)</span>
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    value={cfg.delayNs ?? 0}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0) onChange({ delayNs: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-300"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">θ (1/µs)</span>
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    value={cfg.dampingPerUs ?? 0}
                    onChange={(e) => {
                      const v = numOrUndef(e.target.value);
                      if (v !== undefined && v >= 0) onChange({ dampingPerUs: v });
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-rose-300"
                  />
                </label>
              </div>
            </>
          )}

          {/* 4. CUSTOM PIECEWISE LINEAR PWL(t1 v1 t2 v2 ...) */}
          {cfg.kind === 'pwl' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">
                  {lang === 'en' ? 'PWL pairs (time V, …):' : 'PWL çiftleri (zaman V, …):'}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        pwlSpec: `0n 0, 0.3n 0, 0.32n ${vddVoltage.toFixed(2)}, 0.8n ${vddVoltage.toFixed(2)}, 0.82n 0, 1.4n 0, 1.42n ${vddVoltage.toFixed(2)}, 2.2n ${vddVoltage.toFixed(2)}, 2.22n 0`,
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[8.5px] text-sky-300 cursor-pointer"
                  >
                    {lang === 'en' ? '2-Pulse' : 'Çift Darbe'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        pwlSpec: `0n 0, ${durationNs.toFixed(1)}n ${vddVoltage.toFixed(2)}`,
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[8.5px] text-amber-300 cursor-pointer"
                  >
                    {lang === 'en' ? 'Ramp' : 'Rampa'}
                  </button>
                </div>
              </div>
              <input
                type="text"
                data-testid={`${testIdPrefix}-pwl-input-${pinName}`}
                value={cfg.pwlSpec ?? ''}
                onChange={(e) => onChange({ pwlSpec: e.target.value })}
                placeholder={`0n 0, 0.5n 0, 0.52n ${vddVoltage}, 1.5n ${vddVoltage}, 1.52n 0`}
                className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[9.5px] text-emerald-200 font-mono"
              />
            </div>
          )}

          {/* 5. EXACT NUMERIC DC & IDC */}
          {cfg.kind === 'dc' && (
            <div className="flex items-center gap-2">
              <span className="text-slate-400">V_DC (V)</span>
              <input
                type="number"
                step={0.01}
                min={-5}
                max={10}
                value={cfg.dcV ?? Number((vddVoltage * 0.5).toFixed(3))}
                onChange={(e) => {
                  const v = numOrUndef(e.target.value);
                  if (v !== undefined) onChange({ dcV: v });
                }}
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 font-bold"
              />
            </div>
          )}

          {cfg.kind === 'idc' && (
            <div className="flex items-center gap-2">
              <span className="text-slate-400">I_DC (µA)</span>
              <input
                type="number"
                step={1}
                min={0.1}
                max={5000}
                value={cfg.currentUa ?? 40}
                onChange={(e) => {
                  const v = numOrUndef(e.target.value);
                  if (v !== undefined && v > 0) onChange({ currentUa: v });
                }}
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-emerald-300 font-bold"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
