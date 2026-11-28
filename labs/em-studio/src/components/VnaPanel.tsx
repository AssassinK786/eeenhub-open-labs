import React, { useMemo, useState } from 'react';
import { Activity, Download, Play, RefreshCw } from 'lucide-react';
import { downloadTextFile, generateTouchstone } from '../engine/exporters';
import { LangMode, ThemeMode, VnaSweepResult } from '../types/em';

interface VnaPanelProps {
  vna: VnaSweepResult | null;
  isSweeping: boolean;
  operatingFreqGHz: number;
  projectTitle: string;
  theme: ThemeMode;
  lang: LangMode;
  onRunSweep: () => void;
  onSelectFreq: (freqGHz: number) => void;
}

export const VnaPanel: React.FC<VnaPanelProps> = ({
  vna,
  isSweeping,
  operatingFreqGHz,
  projectTitle,
  theme,
  lang,
  onRunSweep,
  onSelectFreq,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [plotMode, setPlotMode] = useState<'mag' | 'vswr' | 'phase'>('mag');
  const isLight = theme === 'light';

  const activeIdx = useMemo(() => {
    if (!vna || vna.freqsGHz.length === 0) return 0;
    if (hoverIdx !== null) return Math.max(0, Math.min(vna.freqsGHz.length - 1, hoverIdx));
    // Nearest to current operating frequency
    let best = 0;
    let bestErr = Infinity;
    for (let i = 0; i < vna.freqsGHz.length; i++) {
      const err = Math.abs(vna.freqsGHz[i] - operatingFreqGHz);
      if (err < bestErr) {
        bestErr = err;
        best = i;
      }
    }
    return best;
  }, [vna, hoverIdx, operatingFreqGHz]);

  const handleExportTouchstone = () => {
    if (!vna) return;
    const { filename, content } = generateTouchstone(vna, projectTitle);
    downloadTextFile(filename, content);
  };

  // S-Parameter SVG geometry
  const W = 320;
  const H = 175;
  const padL = 36;
  const padR = 12;
  const padT = 14;
  const padB = 26;

  const mapX = (f: number, fMin: number, fMax: number) =>
    padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * (W - padL - padR);

  const mapYMag = (db: number) => {
    const clamped = Math.max(-45, Math.min(0, db));
    return padT + ((0 - clamped) / 45) * (H - padT - padB);
  };

  const mapYVswr = (v: number) => {
    const clamped = Math.max(1, Math.min(10, v));
    return padT + ((10 - clamped) / 9) * (H - padT - padB);
  };

  const mapYPhase = (deg: number) => {
    const clamped = Math.max(-180, Math.min(180, deg));
    return padT + ((180 - clamped) / 360) * (H - padT - padB);
  };

  // Smith Chart SVG geometry (radius R = 82 centered at 105, 100)
  const smCx = 105;
  const smCy = 100;
  const smR = 82;

  return (
    <div className="flex flex-col gap-3 p-3 text-xs overflow-y-auto h-full">
      {/* Action Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onRunSweep}
          disabled={isSweeping}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded font-semibold text-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white shadow-sm transition cursor-pointer"
        >
          {isSweeping ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          {isSweeping
            ? lang === 'tr'
              ? 'VNA Çözülüyor...'
              : 'Sweeping VNA...'
            : lang === 'tr'
            ? 'VNA S-Parametre Taraması'
            : 'Run VNA S-Parameter Sweep'}
        </button>
        {vna && (
          <button
            type="button"
            onClick={handleExportTouchstone}
            className={`px-2.5 py-2 rounded font-mono text-[11px] font-semibold flex items-center gap-1 border transition cursor-pointer ${
              isLight
                ? 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-600'
            }`}
            title={lang === 'tr' ? 'Touchstone .s1p/.s2p İndir' : 'Export Touchstone .s1p/.s2p'}
          >
            <Download className="w-3.5 h-3.5" />
            {vna.hasPort2 ? '.s2p' : '.s1p'}
          </button>
        )}
      </div>

      {!vna ? (
        <div
          className={`p-5 rounded-lg border text-center ${
            isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-900/60 border-slate-800 text-slate-400'
          }`}
        >
          <Activity className="w-7 h-7 mx-auto mb-2 text-sky-500 opacity-80" />
          <p className="font-semibold mb-1">
            {lang === 'tr' ? 'Kalibre Vektör Ağ Analizörü (VNA)' : 'Calibrated Vector Network Analyzer'}
          </p>
          <p className="text-[11.5px] leading-relaxed">
            {lang === 'tr'
              ? 'Geniş bant Gauss darbesi ile gerçek FDTD S₁₁ / S₂₁, VSWR, -10 dB bant genişliği ve Smith Chart hesaplamak için yukarıdaki butona tıklayın.'
              : 'Click Run VNA Sweep to excite a calibrated broadband Gaussian pulse and extract real FDTD S₁₁ / S₂₁, VSWR, -10 dB bandwidth, and Smith Chart.'}
          </p>
        </div>
      ) : (
        <>
          {/* KPI Summary Badges */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase tracking-wider opacity-65">
                {lang === 'tr' ? 'En İyi Rezonans' : 'Resonance f₀'}
              </div>
              <div className="font-mono text-sm font-bold text-sky-500">
                {vna.resonantFreqGHz ? `${vna.resonantFreqGHz.toFixed(3)} GHz` : '—'}
              </div>
            </div>
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase tracking-wider opacity-65">
                {lang === 'tr' ? 'Min S₁₁ / Bant' : 'Min S₁₁ / -10dB BW'}
              </div>
              <div className="font-mono text-sm font-bold text-emerald-500">
                {vna.minS11Db.toFixed(1)} dB{' '}
                <span className="text-[10.5px] font-normal opacity-80">
                  ({vna.bw10DbMHz > 0 ? `${vna.bw10DbMHz.toFixed(0)} MHz` : '—'})
                </span>
              </div>
            </div>
          </div>

          {/* Plot Mode Switcher */}
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded border border-slate-500/30 overflow-hidden text-[10.5px] font-mono">
              {(['mag', 'vswr', 'phase'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlotMode(m)}
                  className={`px-2 py-1 font-semibold cursor-pointer transition ${
                    plotMode === m
                      ? 'bg-sky-600 text-white'
                      : isLight
                      ? 'bg-white text-slate-600 hover:bg-slate-100'
                      : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m === 'mag' ? 'dB' : m === 'vswr' ? 'VSWR' : 'Phase'}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono opacity-65">
              {vna.source === 'fdtd3d' ? '3D FDTD' : '2D CPML'} · {vna.elapsedMs} ms
            </span>
          </div>

          {/* Interactive S11 / S21 Plot */}
          <div
            className={`rounded-lg border p-1.5 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-slate-800'
            }`}
          >
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-auto cursor-crosshair"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * W;
                const frac = Math.max(0, Math.min(1, (relX - padL) / (W - padL - padR)));
                setHoverIdx(Math.round(frac * (vna.freqsGHz.length - 1)));
              }}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => {
                if (vna.freqsGHz[activeIdx]) {
                  onSelectFreq(Number(vna.freqsGHz[activeIdx].toFixed(2)));
                }
              }}
            >
              {/* Grid lines */}
              {plotMode === 'mag' &&
                [0, -10, -20, -30, -40].map((db) => {
                  const y = mapYMag(db);
                  return (
                    <g key={db}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={W - padR}
                        y2={y}
                        stroke={db === -10 ? '#f59e0b' : isLight ? '#e2e8f0' : '#1e293b'}
                        strokeDasharray={db === -10 ? '3,3' : undefined}
                      />
                      <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="monospace">
                        {db}
                      </text>
                    </g>
                  );
                })}

              {plotMode === 'vswr' &&
                [1, 2, 4, 6, 8, 10].map((v) => {
                  const y = mapYVswr(v);
                  return (
                    <g key={v}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={W - padR}
                        y2={y}
                        stroke={v === 2 ? '#10b981' : isLight ? '#e2e8f0' : '#1e293b'}
                        strokeDasharray={v === 2 ? '3,3' : undefined}
                      />
                      <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="monospace">
                        {v}:1
                      </text>
                    </g>
                  );
                })}

              {plotMode === 'phase' &&
                [-180, -90, 0, 90, 180].map((deg) => {
                  const y = mapYPhase(deg);
                  return (
                    <g key={deg}>
                      <line x1={padL} y1={y} x2={W - padR} y2={y} stroke={isLight ? '#e2e8f0' : '#1e293b'} />
                      <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="monospace">
                        {deg}°
                      </text>
                    </g>
                  );
                })}

              {/* S11 Curve */}
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2"
                points={vna.freqsGHz
                  .map((f, i) => {
                    const x = mapX(f, vna.freqsGHz[0], vna.freqsGHz[vna.freqsGHz.length - 1]);
                    const y =
                      plotMode === 'mag'
                        ? mapYMag(vna.s11Db[i])
                        : plotMode === 'vswr'
                        ? mapYVswr(vna.vswr[i])
                        : mapYPhase(vna.s11PhaseDeg[i]);
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(' ')}
              />

              {/* S21 Curve (if Port 2 exists) */}
              {vna.hasPort2 && plotMode !== 'vswr' && (
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2"
                  points={vna.freqsGHz
                    .map((f, i) => {
                      const x = mapX(f, vna.freqsGHz[0], vna.freqsGHz[vna.freqsGHz.length - 1]);
                      const y = plotMode === 'mag' ? mapYMag(vna.s21Db[i]) : mapYPhase(vna.s21PhaseDeg[i]);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              )}

              {/* Active Frequency Marker */}
              {(() => {
                const f = vna.freqsGHz[activeIdx];
                const x = mapX(f, vna.freqsGHz[0], vna.freqsGHz[vna.freqsGHz.length - 1]);
                const y11 =
                  plotMode === 'mag'
                    ? mapYMag(vna.s11Db[activeIdx])
                    : plotMode === 'vswr'
                    ? mapYVswr(vna.vswr[activeIdx])
                    : mapYPhase(vna.s11PhaseDeg[activeIdx]);
                return (
                  <g>
                    <line x1={x} y1={padT} x2={x} y2={H - padB} stroke="#f59e0b" strokeDasharray="2,2" strokeWidth="1" />
                    <circle cx={x} cy={y11} r="3.5" fill="#f59e0b" stroke="#0f172a" strokeWidth="1" />
                  </g>
                );
              })()}

              {/* X-Axis labels */}
              <text x={padL} y={H - 8} fontSize="9.5" fill="#64748b" fontFamily="monospace">
                {vna.freqsGHz[0].toFixed(2)} GHz
              </text>
              <text x={(padL + W - padR) * 0.5} y={H - 8} textAnchor="middle" fontSize="9.5" fill="#94a3b8" fontFamily="monospace">
                {lang === 'tr' ? 'Tıkla → Frekans Seç' : 'Click to Tune f₀'}
              </text>
              <text x={W - padR} y={H - 8} textAnchor="end" fontSize="9.5" fill="#64748b" fontFamily="monospace">
                {vna.freqsGHz[vna.freqsGHz.length - 1].toFixed(2)} GHz
              </text>
            </svg>

            {/* Cursor Readout Strip */}
            <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 pt-1 border-t border-slate-500/20 font-mono text-[10.5px]">
              <span className="text-amber-500 font-bold">{vna.freqsGHz[activeIdx].toFixed(3)} GHz</span>
              <span className="text-sky-500 font-semibold">S₁₁={vna.s11Db[activeIdx].toFixed(1)} dB</span>
              {vna.hasPort2 && (
                <span className="text-emerald-500 font-semibold">S₂₁={vna.s21Db[activeIdx].toFixed(1)} dB</span>
              )}
              <span>VSWR={vna.vswr[activeIdx].toFixed(2)}</span>
            </div>
          </div>

          {/* Interactive Smith Chart */}
          <div
            className={`rounded-lg border p-2 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-[11px] uppercase tracking-wider opacity-80">
                Smith Chart (Z₀ = {vna.z0} Ω)
              </span>
              <span className="font-mono text-[10.5px] text-sky-500">
                Z = {vna.zInRe[activeIdx].toFixed(1)}
                {vna.zInIm[activeIdx] >= 0 ? '+' : '−'}j{Math.abs(vna.zInIm[activeIdx]).toFixed(1)} Ω
              </span>
            </div>
            <svg viewBox="0 0 210 200" className="w-full max-w-[230px] mx-auto block">
              <defs>
                <clipPath id="smithClip">
                  <circle cx={smCx} cy={smCy} r={smR} />
                </clipPath>
              </defs>

              {/* Outer |Gamma|=1 circle */}
              <circle
                cx={smCx}
                cy={smCy}
                r={smR}
                fill={isLight ? '#f8fafc' : '#0b1120'}
                stroke={isLight ? '#94a3b8' : '#475569'}
                strokeWidth="1.2"
              />

              {/* Constant Resistance circles r = 0.2, 0.5, 1, 2, 5 */}
              <g clipPath="url(#smithClip)">
                {[0.2, 0.5, 1, 2, 5].map((r) => {
                  const rad = smR / (1 + r);
                  const cx = smCx + (r / (1 + r)) * smR;
                  return (
                    <circle
                      key={`r-${r}`}
                      cx={cx}
                      cy={smCy}
                      r={rad}
                      fill="none"
                      stroke={r === 1 ? '#f59e0b' : isLight ? '#cbd5e1' : '#1e293b'}
                      strokeWidth={r === 1 ? '1' : '0.8'}
                      strokeOpacity={r === 1 ? 0.65 : 1}
                    />
                  );
                })}

                {/* Constant Reactance arcs x = ±0.5, ±1, ±2 */}
                {[0.5, 1, 2, -0.5, -1, -2].map((x) => {
                  const rad = smR / Math.abs(x);
                  const cy = smCy - (smR / x);
                  return (
                    <circle
                      key={`x-${x}`}
                      cx={smCx + smR}
                      cy={cy}
                      r={rad}
                      fill="none"
                      stroke={isLight ? '#cbd5e1' : '#1e293b'}
                      strokeWidth="0.75"
                    />
                  );
                })}

                {/* Real axis */}
                <line x1={smCx - smR} y1={smCy} x2={smCx + smR} y2={smCy} stroke={isLight ? '#94a3b8' : '#334155'} strokeWidth="0.9" />

                {/* VSWR 2:1 Target Circle (|Gamma| = 1/3) */}
                <circle
                  cx={smCx}
                  cy={smCy}
                  r={smR / 3}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="0.9"
                  strokeDasharray="3,3"
                  strokeOpacity="0.7"
                />

                {/* S11 Gamma Trajectory */}
                <polyline
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="1.8"
                  points={vna.s11Re
                    .map((re, i) => {
                      const px = smCx + re * smR;
                      const py = smCy - vna.s11Im[i] * smR;
                      return `${px.toFixed(1)},${py.toFixed(1)}`;
                    })
                    .join(' ')}
                />

                {/* Active Frequency Dot */}
                <circle
                  cx={smCx + vna.s11Re[activeIdx] * smR}
                  cy={smCy - vna.s11Im[activeIdx] * smR}
                  r="4"
                  fill="#f59e0b"
                  stroke="#0f172a"
                  strokeWidth="1.2"
                />
              </g>

              {/* Center 50 Ohm cross */}
              <circle cx={smCx} cy={smCy} r="2" fill="#10b981" />
              <text x={smCx - smR - 4} y={smCy + 3} textAnchor="end" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                0
              </text>
              <text x={smCx + smR + 4} y={smCy + 3} fontSize="8.5" fill="#64748b" fontFamily="monospace">
                ∞
              </text>
              <text x={smCx} y={smCy - smR - 4} textAnchor="middle" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                +jX (Ind)
              </text>
              <text x={smCx} y={smCy + smR + 11} textAnchor="middle" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                −jX (Cap)
              </text>
            </svg>
          </div>
        </>
      )}
    </div>
  );
};
