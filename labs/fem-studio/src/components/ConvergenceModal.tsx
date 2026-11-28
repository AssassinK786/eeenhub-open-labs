import React, { useEffect, useState } from 'react';
import { Activity, Loader2, RefreshCw, X } from 'lucide-react';
import { femWorkerClient, SolveProgressState } from '../engine/workerClient';
import { ConvergencePoint, ElementOrder, FemScene, Language } from '../types/fem';

interface ConvergenceModalProps {
  isOpen: boolean;
  onClose: () => void;
  scene: FemScene;
  order: ElementOrder;
  lang: Language;
  isLight: boolean;
}

export const ConvergenceModal: React.FC<ConvergenceModalProps> = ({
  isOpen,
  onClose,
  scene,
  order,
  lang,
  isLight,
}) => {
  const [progress, setProgress] = useState<SolveProgressState>({
    active: false,
    pct: 0,
    stageEn: '',
    stageTr: '',
  });
  const [data, setData] = useState<{
    points: ConvergencePoint[];
    metricLabel: string;
    metricUnit: string;
  } | null>(null);

  const runStudy = () => {
    setProgress({
      active: true,
      pct: 5,
      stageEn: 'Starting 4-stage h-Convergence study in Web Worker...',
      stageTr: 'Web Worker içinde 4 aşamalı h-Yakınsama başlatılıyor...',
    });
    femWorkerClient
      .runConvergence(scene, order, (p) => setProgress(p))
      .then((res) => {
        setData(res);
        setProgress({ active: false, pct: 100, stageEn: 'Done', stageTr: 'Tamamlandı' });
      })
      .catch(() => {
        setProgress({ active: false, pct: 0, stageEn: 'Error', stageTr: 'Hata' });
      });
  };

  useEffect(() => {
    if (isOpen) {
      runStudy();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, order]);

  if (!isOpen) return null;

  const pts = data?.points ?? [];
  const allVals = pts.map((p) => p.metricValue);
  if (scene.analyticalRefValue !== undefined && data?.metricUnit === scene.analyticalRefUnit) {
    allVals.push(scene.analyticalRefValue);
  }
  const minV = allVals.length ? Math.min(...allVals) : 0;
  const maxV = allVals.length ? Math.max(...allVals) : 1;
  const pad = Math.max((maxV - minV) * 0.25, Math.abs(maxV) * 0.03, 1e-6);
  const yLo = minV - pad;
  const yHi = maxV + pad;
  const minDof = pts.length ? pts[0].dofs : 10;
  const maxDof = pts.length ? Math.max(...pts.map((p) => p.dofs), minDof + 10) : 100;

  const mapX = (dof: number) => 62 + ((dof - minDof) / Math.max(maxDof - minDof, 1)) * 448;
  const mapY = (val: number) => 176 - ((val - yLo) / Math.max(yHi - yLo, 1e-12)) * 144;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[680px] rounded-xl border shadow-2xl overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <Activity className="w-4.5 h-4.5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-bold">
                {lang === 'tr'
                  ? 'Ağ Yakınsama Çalışması (h-Refinement & Adaptif Z²)'
                  : 'Mesh h-Convergence & Adaptive Z² Study'}
              </h2>
              <p className="text-[11px] opacity-70 font-mono">
                {order} Conforming Delaunay · Web Worker · Coarse → Medium → Fine → Adaptive Z²
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={progress.active}
              onClick={runStudy}
              className="px-2 py-1 rounded border border-slate-600/50 text-[11px] font-mono flex items-center gap-1 hover:bg-slate-500/15 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${progress.active ? 'animate-spin' : ''}`} />
              {lang === 'tr' ? 'Yenile' : 'Re-run'}
            </button>
            <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4">
          {progress.active || !data ? (
            <div className="py-10 px-6 space-y-3 max-w-md mx-auto">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 text-sky-400 animate-spin" />
                  {lang === 'tr' ? 'Ardışık Ağ Çözümleri Çalışıyor...' : 'Running Multi-Mesh Convergence...'}
                </span>
                <span className="font-mono text-sky-400">{Math.round(progress.pct)}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-700/40 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-150"
                  style={{ width: `${Math.max(5, progress.pct)}%` }}
                />
              </div>
              <div className="text-[11px] font-mono opacity-75 text-center">
                {lang === 'tr' ? progress.stageTr : progress.stageEn}
              </div>
            </div>
          ) : (
            <>
              <div
                className={`rounded-lg border p-3 ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
                }`}
              >
                <svg viewBox="0 0 580 205" className="w-full h-[200px]">
                  <rect
                    x="56"
                    y="18"
                    width="498"
                    height="158"
                    rx="3"
                    fill={isLight ? '#ffffff' : '#020617'}
                    stroke={isLight ? '#cbd5e1' : '#334155'}
                  />
                  {scene.analyticalRefValue !== undefined &&
                    data.metricUnit === scene.analyticalRefUnit && (
                      <>
                        <line
                          x1="56"
                          x2="554"
                          y1={mapY(scene.analyticalRefValue)}
                          y2={mapY(scene.analyticalRefValue)}
                          stroke="#10b981"
                          strokeWidth="1.5"
                          strokeDasharray="6 4"
                        />
                        <text
                          x="552"
                          y="12"
                          textAnchor="end"
                          fontSize="10"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#10b981"
                        >
                          ── {scene.analyticalRefLabel}: {scene.analyticalRefValue} {scene.analyticalRefUnit}
                        </text>
                      </>
                    )}

                  <polyline
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.4"
                    points={pts.map((p) => `${mapX(p.dofs).toFixed(1)},${mapY(p.metricValue).toFixed(1)}`).join(' ')}
                  />

                  {pts.map((p, idx) => {
                    const cx = mapX(p.dofs);
                    const cy = mapY(p.metricValue);
                    return (
                      <g key={p.label}>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={idx === 3 ? 5.5 : 4.5}
                          fill={idx === 3 ? '#f59e0b' : '#38bdf8'}
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                        <text
                          x={cx}
                          y={cy - 10}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontFamily="JetBrains Mono, monospace"
                          fill={isLight ? '#0f172a' : '#e2e8f0'}
                        >
                          {p.metricValue.toFixed(2)}
                        </text>
                        <text
                          x={cx}
                          y="194"
                          textAnchor="middle"
                          fontSize="9.5"
                          fontFamily="JetBrains Mono, monospace"
                          fill={isLight ? '#475569' : '#94a3b8'}
                        >
                          {p.label} ({p.dofs})
                        </text>
                      </g>
                    );
                  })}

                  <text
                    x="50"
                    y="28"
                    textAnchor="end"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                    fill={isLight ? '#475569' : '#94a3b8'}
                  >
                    {yHi.toFixed(1)}
                  </text>
                  <text
                    x="50"
                    y="175"
                    textAnchor="end"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                    fill={isLight ? '#475569' : '#94a3b8'}
                  >
                    {yLo.toFixed(1)}
                  </text>
                </svg>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono border-collapse">
                  <thead>
                    <tr className={`border-b ${isLight ? 'border-slate-200 text-slate-600' : 'border-slate-800 text-slate-400'}`}>
                      <th className="text-left py-1.5 px-2">{lang === 'tr' ? 'Ağ Düzeyi' : 'Mesh Level'}</th>
                      <th className="text-right py-1.5 px-2">{lang === 'tr' ? 'Üçgenler' : 'Triangles'}</th>
                      <th className="text-right py-1.5 px-2">DOFs</th>
                      <th className="text-right py-1.5 px-2">
                        {data.metricLabel} ({data.metricUnit})
                      </th>
                      <th className="text-right py-1.5 px-2">Δ %</th>
                      <th className="text-right py-1.5 px-2">{lang === 'tr' ? 'Süre' : 'Time'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pts.map((p) => (
                      <tr
                        key={p.label}
                        className={`border-b ${isLight ? 'border-slate-100' : 'border-slate-800/60'}`}
                      >
                        <td className="py-1.5 px-2 font-bold">{p.label}</td>
                        <td className="py-1.5 px-2 text-right">{p.numTris}</td>
                        <td className="py-1.5 px-2 text-right">{p.dofs}</td>
                        <td className="py-1.5 px-2 text-right text-sky-400 font-bold">
                          {p.metricValue.toFixed(3)}
                        </td>
                        <td className="py-1.5 px-2 text-right opacity-80">
                          {p.relativeChangePct !== undefined ? `${p.relativeChangePct.toFixed(2)}%` : '—'}
                        </td>
                        <td className="py-1.5 px-2 text-right opacity-75">{p.solveMs.toFixed(0)} ms</td>
                      </tr>
                    ))}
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
