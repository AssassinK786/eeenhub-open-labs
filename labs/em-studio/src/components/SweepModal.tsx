import React, { useMemo, useState } from 'react';
import { Check, Play, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { MATERIALS } from '../data/materials';
import { runVnaSweep2D } from '../engine/rfAnalytics';
import {
  EmPort,
  EmShape,
  LangMode,
  SimDomain,
  SubstrateStackup,
  SweepStepResult,
  ThemeMode,
} from '../types/em';

interface SweepModalProps {
  isOpen: boolean;
  onClose: () => void;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  ports: EmPort[];
  theme: ThemeMode;
  lang: LangMode;
  onApplyOptimizedShape: (shapeId: string, patch: Partial<EmShape>) => void;
}

const SWEEP_COLORS = ['#38bdf8', '#22c55e', '#f59e0b', '#a855f7', '#fb7185', '#14b8a6'];

export const SweepModal: React.FC<SweepModalProps> = ({
  isOpen,
  onClose,
  domain,
  stackup,
  shapes,
  ports,
  theme,
  lang,
  onApplyOptimizedShape,
}) => {
  const sweepableShapes = useMemo(
    () => shapes.filter((s) => s.type === 'rect' || s.type === 'circle' || s.type === 'ring'),
    [shapes]
  );

  const [targetShapeId, setTargetShapeId] = useState<string>(
    () => sweepableShapes.find((s) => MATERIALS[s.materialId]?.isPec)?.id || sweepableShapes[0]?.id || ''
  );
  const [param, setParam] = useState<'w' | 'h' | 'r' | 'epsR'>('w');
  const [stepsCount, setStepsCount] = useState(5);
  const [spanPct, setSpanPct] = useState(16);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<SweepStepResult[]>([]);

  const isLight = theme === 'light';
  const activeShape = sweepableShapes.find((s) => s.id === targetShapeId) || sweepableShapes[0];

  const bestResult = useMemo(() => {
    if (results.length === 0) return null;
    return results.reduce((best, cur) => (cur.s11AtTargetDb < best.s11AtTargetDb ? cur : best), results[0]);
  }, [results]);

  if (!isOpen) return null;

  const baseValue = (() => {
    if (!activeShape) return 10;
    if (param === 'w') return activeShape.w ?? 20;
    if (param === 'h') return activeShape.h ?? 20;
    if (param === 'r') return activeShape.r ?? 10;
    return activeShape.customEpsR ?? (MATERIALS[activeShape.materialId]?.epsR || 4.4);
  })();

  const handleRunSweep = () => {
    if (!activeShape) return;
    setRunning(true);
    setTimeout(() => {
      try {
        const out: SweepStepResult[] = [];
        const minV = baseValue * (1 - spanPct / 100);
        const maxV = baseValue * (1 + spanPct / 100);

        for (let k = 0; k < stepsCount; k++) {
          const val = Number((minV + ((maxV - minV) * k) / Math.max(1, stepsCount - 1)).toFixed(2));
          const modShapes = shapes.map((s) => {
            if (s.id !== activeShape.id) return s;
            if (param === 'w') return { ...s, w: val };
            if (param === 'h') return { ...s, h: val };
            if (param === 'r') return { ...s, r: val };
            return { ...s, customEpsR: val };
          });

          const vna = runVnaSweep2D(domain, stackup, modShapes, ports, 91, 640);
          // Find index nearest target freqGHz
          let bestIdx = 0;
          let bestErr = Infinity;
          for (let i = 0; i < vna.freqsGHz.length; i++) {
            const e = Math.abs(vna.freqsGHz[i] - domain.freqGHz);
            if (e < bestErr) { bestErr = e; bestIdx = i; }
          }
          out.push({
            paramValue: val,
            resonantFreqGHz: vna.resonantFreqGHz,
            minS11Db: vna.minS11Db,
            bw10DbMHz: vna.bw10DbMHz,
            s11AtTargetDb: vna.s11Db[bestIdx],
            s21AtTargetDb: vna.hasPort2 ? vna.s21Db[bestIdx] : null,
            freqsGHz: vna.freqsGHz,
            s11Db: vna.s11Db,
            s21Db: vna.s21Db,
          });
        }
        setResults(out);
      } finally {
        setRunning(false);
      }
    }, 30);
  };

  // SVG overlay plot
  const W = 520, H = 220, padL = 42, padR = 16, padT = 16, padB = 28;
  const fMin = domain.fMinGHz;
  const fMax = domain.fMaxGHz;
  const mapX = (f: number) => padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * (W - padL - padR);
  const mapY = (db: number) => padT + ((0 - Math.max(-45, Math.min(0, db))) / 45) * (H - padT - padB);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[860px] max-h-[90vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-emerald-500" />
            <div>
              <h2 className="font-bold text-sm">
                {lang === 'tr' ? 'Parametrik Tarama & Empedans Optimizasyonu' : 'Parametric Geometry Sweep & Resonance Optimizer'}
              </h2>
              <p className="text-[11px] opacity-70">
                {lang === 'tr'
                  ? 'Seçili geometri boyutunu veya εr değerini birden fazla tam-dalga FDTD koşusu ile tarayıp S₁₁ eğrilerini üst üste karşılaştırın.'
                  : 'Sweep a dimension or permittivity across multiple full-wave FDTD runs, overlay S₁₁ curves, and apply the optimal match.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Controls */}
          <div className={`p-3 rounded-lg border grid grid-cols-1 md:grid-cols-5 gap-2.5 items-end ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
            <div className="md:col-span-2">
              <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Hedef Nesne' : 'Target Geometry'}</label>
              <select
                value={activeShape?.id || ''}
                onChange={(e) => setTargetShapeId(e.target.value)}
                className={`w-full px-2 py-1.5 rounded border font-mono text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
              >
                {sweepableShapes.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Parametre' : 'Parameter'}</label>
              <select
                value={param}
                onChange={(e) => setParam(e.target.value as typeof param)}
                className={`w-full px-2 py-1.5 rounded border font-mono text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}
              >
                {activeShape?.type === 'rect' && <option value="w">Width / Length (W)</option>}
                {activeShape?.type === 'rect' && <option value="h">Height (H)</option>}
                {(activeShape?.type === 'circle' || activeShape?.type === 'ring') && <option value="r">Radius (R)</option>}
                <option value="epsR">Permittivity (εr)</option>
              </select>
            </div>
            <div>
              <label className="block mb-1 font-semibold">±% / Steps</label>
              <div className="flex gap-1">
                <input type="number" min={4} max={40} value={spanPct} onChange={(e) => setSpanPct(Number(e.target.value))} className={`w-1/2 px-2 py-1.5 rounded border font-mono text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`} />
                <select value={stepsCount} onChange={(e) => setStepsCount(Number(e.target.value))} className={`w-1/2 px-1 py-1.5 rounded border font-mono text-xs ${isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'}`}>
                  {[3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} pts</option>)}
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRunSweep}
              disabled={running || !activeShape}
              className="py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              {running ? 'Running...' : lang === 'tr' ? 'Taramayı Başlat' : 'Run Sweep'}
            </button>
          </div>

          {/* Results Plot + Table */}
          {results.length > 0 && (
            <>
              <div className={`p-3 rounded-lg border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto">
                  {[0, -10, -20, -30, -40].map((db) => (
                    <g key={db}>
                      <line x1={padL} y1={mapY(db)} x2={W - padR} y2={mapY(db)} stroke={db === -10 ? '#f59e0b' : isLight ? '#e2e8f0' : '#1e293b'} strokeDasharray={db === -10 ? '4,3' : undefined} />
                      <text x={padL - 5} y={mapY(db) + 3} textAnchor="end" fontSize="9.5" fill="#64748b" fontFamily="monospace">{db} dB</text>
                    </g>
                  ))}
                  {/* Target f0 vertical reference */}
                  <line x1={mapX(domain.freqGHz)} y1={padT} x2={mapX(domain.freqGHz)} y2={H - padB} stroke="#ef4444" strokeDasharray="3,3" strokeWidth="1.2" />
                  <text x={mapX(domain.freqGHz) + 4} y={padT + 10} fontSize="9.5" fill="#ef4444" fontFamily="monospace">Target {domain.freqGHz} GHz</text>

                  {results.map((r, idx) => (
                    <polyline
                      key={r.paramValue}
                      fill="none"
                      stroke={SWEEP_COLORS[idx % SWEEP_COLORS.length]}
                      strokeWidth={bestResult && r.paramValue === bestResult.paramValue ? '2.6' : '1.6'}
                      points={r.freqsGHz.map((f, i) => `${mapX(f).toFixed(1)},${mapY(r.s11Db[i]).toFixed(1)}`).join(' ')}
                    />
                  ))}
                  <text x={padL} y={H - 8} fontSize="9.5" fill="#64748b" fontFamily="monospace">{fMin} GHz</text>
                  <text x={W - padR} y={H - 8} textAnchor="end" fontSize="9.5" fill="#64748b" fontFamily="monospace">{fMax} GHz</text>
                </svg>
              </div>

              <div className="rounded-lg border overflow-hidden border-slate-500/25">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className={isLight ? 'bg-slate-100 text-slate-600' : 'bg-slate-900 text-slate-400'}>
                    <tr>
                      <th className="px-3 py-2">{param.toUpperCase()} Value</th>
                      <th className="px-3 py-2">Resonance f₀</th>
                      <th className="px-3 py-2">Min S₁₁</th>
                      <th className="px-3 py-2">S₁₁ @ {domain.freqGHz} GHz</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r, idx) => {
                      const isBest = bestResult && r.paramValue === bestResult.paramValue;
                      return (
                        <tr key={r.paramValue} className={`border-t border-slate-500/20 ${isBest ? 'bg-emerald-500/10' : ''}`}>
                          <td className="px-3 py-2 font-bold flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: SWEEP_COLORS[idx % SWEEP_COLORS.length] }} />
                            {r.paramValue} {param === 'epsR' ? '' : 'mm'}
                            {isBest && <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-500 text-[9.5px]">BEST</span>}
                          </td>
                          <td className="px-3 py-2">{r.resonantFreqGHz ? `${r.resonantFreqGHz.toFixed(3)} GHz` : '—'}</td>
                          <td className="px-3 py-2">{r.minS11Db.toFixed(2)} dB</td>
                          <td className="px-3 py-2 font-bold">{r.s11AtTargetDb.toFixed(2)} dB</td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (!activeShape) return;
                                const patch: Partial<EmShape> =
                                  param === 'w' ? { w: r.paramValue } : param === 'h' ? { h: r.paramValue } : param === 'r' ? { r: r.paramValue } : { customEpsR: r.paramValue };
                                onApplyOptimizedShape(activeShape.id, patch);
                                onClose();
                              }}
                              className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3 h-3" /> Apply
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
