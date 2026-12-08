import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Download, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { Language, TechFile } from '../types/vlsi';
import { Bsim4Corner, resolveBsim4ParamsForTech } from '../engine/bsim4Models';
import {
  GmIdCurvePoint,
  GmIdSweepResult,
  solveGmIdSizing,
} from '../engine/ngspiceCore';
import { isNgspiceAbortedError, ngspiceClient, NgspiceStatusEvent } from '../engine/ngspiceClient';

interface GmIdLabViewProps {
  lang: Language;
  tech: TechFile;
  vddVoltage: number;
  corner: Bsim4Corner;
  tempC: number;
  workerStatus: NgspiceStatusEvent;
  onDownloadNetlist?: (filename: string, text: string) => void;
}

export const GmIdLabView: React.FC<GmIdLabViewProps> = ({
  lang,
  tech,
  vddVoltage,
  corner,
  tempC,
  workerStatus,
  onDownloadNetlist,
}) => {
  const bsimParams = useMemo(() => resolveBsim4ParamsForTech(tech), [tech]);
  const lengthChoices = useMemo(() => {
    const l0 = bsimParams.lMinUm;
    return [
      Number(l0.toFixed(3)),
      Number((l0 * 2).toFixed(3)),
      Number((l0 * 4).toFixed(3)),
      Number((l0 * 8).toFixed(3)),
    ];
  }, [bsimParams.lMinUm]);

  const [selectedLUm, setSelectedLUm] = useState<number>(lengthChoices[0]);
  useEffect(() => {
    setSelectedLUm(lengthChoices[0]);
  }, [tech.id, lengthChoices]);

  const [result, setResult] = useState<GmIdSweepResult | null>(null);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [runNonce, setRunNonce] = useState<number>(0);

  // Interactive Jespers-Murmann gm/Id Sizing Calculator state
  const [calcType, setCalcType] = useState<'nmos' | 'pmos'>('nmos');
  const [targetGmId, setTargetGmId] = useState<number>(15);
  const [targetIdUa, setTargetIdUa] = useState<number>(25);
  const [hoverGmIdIdx, setHoverGmIdIdx] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsRunning(true);
    setErrorMsg(null);
    ngspiceClient
      .runGmIdSweep({
        tech,
        lUm: selectedLUm,
        vdsV: vddVoltage * 0.5,
        vddV: vddVoltage,
        corner,
        tempC,
      })
      .then((res) => {
        if (cancelled) return;
        setResult(res);
        setIsRunning(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isNgspiceAbortedError(err)) {
          setIsRunning(false);
          return;
        }
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setIsRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tech, selectedLUm, vddVoltage, corner, tempC, runNonce]);

  const activeCurve = useMemo<GmIdCurvePoint[]>(() => {
    if (!result) return [];
    return calcType === 'nmos' ? result.nmos : result.pmos;
  }, [result, calcType]);

  const sizingSolution = useMemo(() => {
    if (!result) return null;
    return solveGmIdSizing(
      activeCurve,
      calcType,
      targetGmId,
      targetIdUa,
      result.lUm,
      tech.lambdaUm
    );
  }, [result, activeCurve, calcType, targetGmId, targetIdUa, tech.lambdaUm]);

  // Filter monotonic usable points (gm/Id between 2 and 32 V^-1) for clean analog plotting
  const plotNmos = useMemo(
    () => (result?.nmos ?? []).filter((p) => p.gmOverId >= 2 && p.gmOverId <= 32 && p.idPerW_uA_um > 1e-5),
    [result]
  );
  const plotPmos = useMemo(
    () => (result?.pmos ?? []).filter((p) => p.gmOverId >= 2 && p.gmOverId <= 32 && p.idPerW_uA_um > 1e-5),
    [result]
  );

  // Chart 1 geometry: Intrinsic Gain (gm*ro) & fT vs gm/Id
  const W = 320;
  const H = 148;
  const padL = 36;
  const padR = 36;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xMin = 4;
  const xMax = 28;
  const toX = (gmid: number) =>
    padL + ((Math.max(xMin, Math.min(xMax, gmid)) - xMin) / (xMax - xMin)) * plotW;

  const maxGmRo = useMemo(() => {
    const vals = [...plotNmos, ...plotPmos].map((p) => p.gmRo);
    return Math.max(20, Math.ceil((Math.max(10, ...vals) * 1.12) / 10) * 10);
  }, [plotNmos, plotPmos]);

  const maxFt = useMemo(() => {
    const vals = [...plotNmos, ...plotPmos].map((p) => p.fTGHz);
    return Math.max(5, Math.ceil((Math.max(5, ...vals) * 1.12) / 5) * 5);
  }, [plotNmos, plotPmos]);

  const toYGain = (gmRo: number) => padT + plotH - (Math.min(maxGmRo, Math.max(0, gmRo)) / maxGmRo) * plotH;
  const toYFt = (ft: number) => padT + plotH - (Math.min(maxFt, Math.max(0, ft)) / maxFt) * plotH;

  const buildPolyline = (pts: GmIdCurvePoint[], yFn: (p: GmIdCurvePoint) => number) =>
    pts
      .filter((p) => p.gmOverId >= xMin && p.gmOverId <= xMax)
      .sort((a, b) => a.gmOverId - b.gmOverId)
      .map((p) => `${toX(p.gmOverId).toFixed(1)},${yFn(p).toFixed(1)}`)
      .join(' ');

  // Chart 2 geometry: log10(Id/W [uA/um]) vs gm/Id
  const logMin = -3; // 1 nA/um
  const logMax = 2.5; // ~316 uA/um
  const toYLogIdW = (idPerW: number) => {
    const lg = Math.log10(Math.max(1e-4, idPerW));
    const clamped = Math.max(logMin, Math.min(logMax, lg));
    return padT + plotH - ((clamped - logMin) / (logMax - logMin)) * plotH;
  };

  const hoveredPt = useMemo(() => {
    if (hoverGmIdIdx === null) return null;
    const sorted = [...activeCurve]
      .filter((p) => p.gmOverId >= xMin && p.gmOverId <= xMax)
      .sort((a, b) => a.gmOverId - b.gmOverId);
    return sorted[Math.max(0, Math.min(sorted.length - 1, hoverGmIdIdx))] ?? null;
  }, [activeCurve, hoverGmIdIdx]);

  return (
    <div className="space-y-3" data-testid="gmid-lab-view">
      {/* Header Banner */}
      <div className="p-2.5 rounded-xl bg-gradient-to-br from-emerald-950/60 via-slate-900 to-sky-950/60 border border-emerald-500/40 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-extrabold text-emerald-200 truncate">
              {lang === 'en'
                ? 'BSIM4.8 gm/Id Analog Sizing Lab'
                : 'BSIM4.8 gm/Id Analog Boyutlandırma Labı'}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {result && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-mono text-emerald-200">
                ngspice-46 · {result.solveMs}ms
              </span>
            )}
            <button
              type="button"
              onClick={() => setRunNonce((n) => n + 1)}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
              title={lang === 'en' ? 'Re-run BSIM4 sweep' : 'BSIM4 taramasını yenile'}
            >
              <RefreshCw className={`w-3 h-3 ${isRunning ? 'animate-spin text-emerald-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Channel Length Selector (Lmin, 2L, 4L, 8L) */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <span className="text-[10px] font-semibold text-slate-400">
            {lang === 'en' ? 'Channel L:' : 'Kanal L:'}
          </span>
          <div className="flex items-center gap-1">
            {lengthChoices.map((lVal, idx) => (
              <button
                key={lVal}
                type="button"
                onClick={() => setSelectedLUm(lVal)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition cursor-pointer ${
                  Math.abs(selectedLUm - lVal) < 1e-4
                    ? 'bg-emerald-600 text-white shadow'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {lVal}µm{idx === 0 ? ' (min)' : ''}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400">
          <span>
            Vds = {(vddVoltage * 0.5).toFixed(2)}V · {corner} · {tempC}°C
          </span>
          {result && onDownloadNetlist && (
            <button
              type="button"
              onClick={() =>
                onDownloadNetlist(
                  `gmid_${tech.id}_L${selectedLUm}u.cir`,
                  result.netlist
                )
              }
              className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 underline cursor-pointer"
            >
              <Download className="w-2.5 h-2.5" />
              <span>.cir</span>
            </button>
          )}
        </div>

        {result?.deckLabel?.startsWith('User PDK:') && (
          <div className="text-[9.5px] font-mono text-sky-200 bg-sky-950/60 border border-sky-500/40 rounded px-2 py-0.5 truncate">
            {result.deckLabel}
          </div>
        )}

        {(result?.warningEn || result?.warningTr) && (
          <div className="text-[9.5px] leading-snug text-amber-200 bg-amber-950/50 border border-amber-500/40 rounded px-2 py-1">
            {lang === 'en' ? result.warningEn : result.warningTr || result.warningEn}
          </div>
        )}
      </div>

      {/* Loading / Error State */}
      {isRunning && !result && (
        <div className="p-4 rounded-xl bg-slate-900/90 border border-sky-500/40 text-center space-y-2">
          <Loader2 className="w-5 h-5 text-emerald-400 animate-spin mx-auto" />
          <div className="text-[11px] font-bold text-slate-200">
            {workerStatus.state === 'loading'
              ? lang === 'en'
                ? `Loading ngspice-46 + KLU WASM (${workerStatus.pct}%)...`
                : `ngspice-46 + KLU WASM yükleniyor (${workerStatus.pct}%)...`
              : lang === 'en'
              ? 'Sweeping BSIM4.8 NMOS & PMOS curves...'
              : 'BSIM4.8 NMOS & PMOS eğrileri taranıyor...'}
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-all duration-300"
              style={{ width: `${Math.max(25, workerStatus.pct || 55)}%` }}
            />
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/50 text-rose-200 text-[10.5px] font-mono">
          {errorMsg}
        </div>
      )}

      {result && (
        <>
          {/* Interactive Jespers-Murmann Target Sizing Calculator */}
          <div className="p-2.5 rounded-xl bg-slate-950/90 border border-sky-500/35 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-bold text-sky-300 flex items-center gap-1.5">
                <Calculator className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en' ? 'Target MOSFET Sizing Calculator' : 'Hedef MOSFET Boyutlandırma'}
                </span>
              </span>
              <div className="inline-flex rounded-md overflow-hidden border border-slate-700 text-[10px] font-bold">
                <button
                  type="button"
                  data-testid="gmid-calc-nmos"
                  onClick={() => setCalcType('nmos')}
                  className={`px-2 py-0.5 cursor-pointer ${
                    calcType === 'nmos'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-900 text-slate-400 hover:text-white'
                  }`}
                >
                  NMOS
                </button>
                <button
                  type="button"
                  data-testid="gmid-calc-pmos"
                  onClick={() => setCalcType('pmos')}
                  className={`px-2 py-0.5 cursor-pointer ${
                    calcType === 'pmos'
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-900 text-slate-400 hover:text-white'
                  }`}
                >
                  PMOS
                </button>
              </div>
            </div>

            {/* Sliders: Target gm/Id & Target Id */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-slate-400">gm/Id</span>
                  <span className="text-emerald-300 font-bold">{targetGmId} V⁻¹</span>
                </div>
                <input
                  type="range"
                  data-testid="gmid-target-slider"
                  min={5}
                  max={25}
                  step={0.5}
                  value={targetGmId}
                  onChange={(e) => setTargetGmId(Number(e.target.value))}
                  className="w-full accent-emerald-400 h-1.5"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-slate-400">Id</span>
                  <span className="text-sky-300 font-bold">{targetIdUa} µA</span>
                </div>
                <input
                  type="range"
                  data-testid="gmid-id-slider"
                  min={2}
                  max={250}
                  step={1}
                  value={targetIdUa}
                  onChange={(e) => setTargetIdUa(Number(e.target.value))}
                  className="w-full accent-sky-400 h-1.5"
                />
              </div>
            </div>

            {/* Exact BSIM4 Sizing Readout */}
            {sizingSolution && (
              <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800 space-y-1.5 font-mono">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[9.5px] text-slate-400">
                      {lang === 'en' ? 'Required Width W' : 'Gerekli Genişlik W'}
                    </div>
                    <div className="text-sm font-extrabold text-white" data-testid="gmid-required-w">
                      W = <span className="text-emerald-300">{sizingSolution.requiredWUm} µm</span>{' '}
                      <span className="text-[10.5px] text-sky-300 font-semibold">
                        ({sizingSolution.requiredWLambda}λ)
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[9.5px] font-bold border ${
                      sizingSolution.inversionRegime === 'weak'
                        ? 'bg-violet-500/20 text-violet-200 border-violet-400/50'
                        : sizingSolution.inversionRegime === 'moderate'
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                        : 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                    }`}
                  >
                    {sizingSolution.inversionRegime === 'weak'
                      ? lang === 'en'
                        ? 'Weak Inv.'
                        : 'Zayıf Ters.'
                      : sizingSolution.inversionRegime === 'moderate'
                      ? lang === 'en'
                        ? 'Moderate Inv.'
                        : 'Orta Ters.'
                      : lang === 'en'
                      ? 'Strong Inv.'
                      : 'Güçlü Ters.'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-[10px] pt-1 border-t border-slate-800/80">
                  <div>
                    <span className="text-slate-400">gm:</span>{' '}
                    <b className="text-emerald-300">{sizingSolution.gmUs}µS</b>
                  </div>
                  <div>
                    <span className="text-slate-400">ro:</span>{' '}
                    <b className="text-sky-300">{sizingSolution.roKOhm}kΩ</b>
                  </div>
                  <div>
                    <span className="text-slate-400">gm·ro:</span>{' '}
                    <b className="text-amber-300">
                      {sizingSolution.gmRo} ({sizingSolution.gmRoDb}dB)
                    </b>
                  </div>
                  <div>
                    <span className="text-slate-400">fT:</span>{' '}
                    <b className="text-fuchsia-300">{sizingSolution.fTGHz}GHz</b>
                  </div>
                  <div>
                    <span className="text-slate-400">Vov:</span>{' '}
                    <b className="text-slate-200">{sizingSolution.vovV}V</b>
                  </div>
                  <div>
                    <span className="text-slate-400">Cgg:</span>{' '}
                    <b className="text-cyan-300">{sizingSolution.cggFf}fF</b>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Chart 1: Intrinsic Gain gm*ro & Transit Frequency fT vs gm/Id */}
          <div className="p-2 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold text-slate-200">
                {lang === 'en'
                  ? 'Intrinsic Gain gm·ro & Speed fT vs gm/Id'
                  : 'Öz Kazanç gm·ro ve Hız fT — gm/Id'}
              </span>
              <div className="flex items-center gap-2 text-[9px] font-mono">
                <span className="text-emerald-400">━ gm·ro (N)</span>
                <span className="text-amber-400">━ gm·ro (P)</span>
                <span className="text-sky-400">┄ fT (N)</span>
              </div>
            </div>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-auto select-none"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                const svgX = frac * W;
                const gmidVal = xMin + ((svgX - padL) / plotW) * (xMax - xMin);
                const sorted = [...activeCurve]
                  .filter((p) => p.gmOverId >= xMin && p.gmOverId <= xMax)
                  .sort((a, b) => a.gmOverId - b.gmOverId);
                let best = 0;
                let bestDist = Infinity;
                sorted.forEach((p, idx) => {
                  const d = Math.abs(p.gmOverId - gmidVal);
                  if (d < bestDist) {
                    bestDist = d;
                    best = idx;
                  }
                });
                setHoverGmIdIdx(best);
              }}
              onMouseLeave={() => setHoverGmIdIdx(null)}
            >
              {/* Inversion regime shading: Strong (<10), Moderate (10..18), Weak (>18) */}
              <rect x={toX(4)} y={padT} width={toX(10) - toX(4)} height={plotH} fill="rgba(245,158,11,0.06)" />
              <rect x={toX(10)} y={padT} width={toX(18) - toX(10)} height={plotH} fill="rgba(16,185,129,0.08)" />
              <rect x={toX(18)} y={padT} width={toX(28) - toX(18)} height={plotH} fill="rgba(139,92,246,0.07)" />

              {/* Gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + plotH * (1 - frac);
                return (
                  <g key={frac}>
                    <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#1e293b" strokeWidth={0.8} />
                    <text x={padL - 4} y={y + 3} textAnchor="end" fill="#6ee7b7" fontSize={7.5} fontFamily="monospace">
                      {Math.round(maxGmRo * frac)}
                    </text>
                    <text x={W - padR + 4} y={y + 3} textAnchor="start" fill="#7dd3fc" fontSize={7.5} fontFamily="monospace">
                      {Math.round(maxFt * frac)}G
                    </text>
                  </g>
                );
              })}

              {/* X-Axis ticks */}
              {[6, 10, 14, 18, 22, 26].map((gx) => (
                <g key={gx}>
                  <line x1={toX(gx)} y1={padT} x2={toX(gx)} y2={padT + plotH} stroke="#1e293b" strokeDasharray="2 2" strokeWidth={0.7} />
                  <text x={toX(gx)} y={H - 7} textAnchor="middle" fill="#94a3b8" fontSize={7.5} fontFamily="monospace">
                    {gx}
                  </text>
                </g>
              ))}
              <text x={padL + plotW / 2} y={H - 0.5} textAnchor="middle" fill="#64748b" fontSize={7} fontFamily="monospace">
                gm/Id (V⁻¹)  [Strong ← Moderate → Weak]
              </text>

              {/* Curves */}
              <polyline fill="none" stroke="#34d399" strokeWidth={1.8} points={buildPolyline(plotNmos, (p) => toYGain(p.gmRo))} />
              <polyline fill="none" stroke="#fbbf24" strokeWidth={1.5} points={buildPolyline(plotPmos, (p) => toYGain(p.gmRo))} />
              <polyline fill="none" stroke="#38bdf8" strokeWidth={1.5} strokeDasharray="3 2" points={buildPolyline(plotNmos, (p) => toYFt(p.fTGHz))} />

              {/* Target gm/Id marker line */}
              <line
                x1={toX(targetGmId)}
                y1={padT}
                x2={toX(targetGmId)}
                y2={padT + plotH}
                stroke="#f472b6"
                strokeWidth={1.1}
                strokeDasharray="3 2"
              />
              {sizingSolution && (
                <circle
                  cx={toX(sizingSolution.targetGmOverId)}
                  cy={toYGain(sizingSolution.gmRo)}
                  r={3.5}
                  fill="#f472b6"
                  stroke="#fff"
                  strokeWidth={1}
                />
              )}

              {hoveredPt && (
                <line
                  x1={toX(hoveredPt.gmOverId)}
                  y1={padT}
                  x2={toX(hoveredPt.gmOverId)}
                  y2={padT + plotH}
                  stroke="#e2e8f0"
                  strokeOpacity={0.5}
                  strokeWidth={0.9}
                />
              )}
            </svg>
            {hoveredPt && (
              <div className="text-[9.5px] font-mono text-slate-300 flex items-center justify-between px-1 bg-slate-900/90 rounded py-0.5">
                <span>
                  {calcType.toUpperCase()} @ gm/Id={hoveredPt.gmOverId}V⁻¹:
                </span>
                <span className="text-emerald-300">gm·ro={hoveredPt.gmRo}</span>
                <span className="text-sky-300">fT={hoveredPt.fTGHz}GHz</span>
                <span className="text-amber-300">Id/W={hoveredPt.idPerW_uA_um}µA/µm</span>
              </div>
            )}
          </div>

          {/* Chart 2: Current Density Id/W (Log) vs gm/Id */}
          <div className="p-2 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold text-slate-200">
                {lang === 'en'
                  ? 'Current Density Id/W (µA/µm, log) vs gm/Id'
                  : 'Akım Yoğunluğu Id/W (µA/µm, log) — gm/Id'}
              </span>
              <div className="flex items-center gap-2 text-[9px] font-mono">
                <span className="text-emerald-400">━ NMOS</span>
                <span className="text-amber-400">━ PMOS</span>
              </div>
            </div>
            <svg viewBox={`0 0 ${W} ${H - 12}`} className="w-full h-auto select-none">
              {[-2, -1, 0, 1, 2].map((dec) => {
                const y = toYLogIdW(Math.pow(10, dec));
                const lbl = dec === -2 ? '0.01' : dec === -1 ? '0.1' : dec === 0 ? '1' : dec === 1 ? '10' : '100';
                return (
                  <g key={dec}>
                    <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#1e293b" strokeWidth={0.8} />
                    <text x={padL - 4} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize={7.5} fontFamily="monospace">
                      {lbl}
                    </text>
                  </g>
                );
              })}
              {[6, 10, 14, 18, 22, 26].map((gx) => (
                <g key={gx}>
                  <line x1={toX(gx)} y1={padT} x2={toX(gx)} y2={padT + plotH} stroke="#1e293b" strokeDasharray="2 2" strokeWidth={0.7} />
                  <text x={toX(gx)} y={H - 18} textAnchor="middle" fill="#94a3b8" fontSize={7.5} fontFamily="monospace">
                    {gx}
                  </text>
                </g>
              ))}
              <polyline fill="none" stroke="#34d399" strokeWidth={1.8} points={buildPolyline(plotNmos, (p) => toYLogIdW(p.idPerW_uA_um))} />
              <polyline fill="none" stroke="#fbbf24" strokeWidth={1.8} points={buildPolyline(plotPmos, (p) => toYLogIdW(p.idPerW_uA_um))} />
              {sizingSolution && (
                <circle
                  cx={toX(sizingSolution.targetGmOverId)}
                  cy={toYLogIdW(sizingSolution.idPerW_uA_um)}
                  r={3.5}
                  fill="#f472b6"
                  stroke="#fff"
                  strokeWidth={1}
                />
              )}
            </svg>
          </div>
        </>
      )}
    </div>
  );
};
