import React, { useState } from 'react';
import { Box, Radio, RefreshCw } from 'lucide-react';
import { LangMode, RadiationPatternResult, ThemeMode } from '../types/em';

interface RadiationPanelProps {
  radiation: RadiationPatternResult | null;
  ntffSamples: number;
  theme: ThemeMode;
  lang: LangMode;
  onRefresh: () => void;
  onOpen3D: () => void;
}

export const RadiationPanel: React.FC<RadiationPanelProps> = ({
  radiation,
  ntffSamples,
  theme,
  lang,
  onRefresh,
  onOpen3D,
}) => {
  const [scaleMode, setScaleMode] = useState<'db' | 'linear'>('db');
  const [showHPlane, setShowHPlane] = useState(true);
  const isLight = theme === 'light';

  const cx = 130;
  const cy = 128;
  const R = 94;

  const toPolarPoints = (vals: number[], isDb: boolean, maxDbi: number) => {
    const floor = maxDbi - 30;
    const pts: string[] = [];
    for (let a = 0; a < vals.length; a += 2) {
      const rad = (a * Math.PI) / 180;
      const rNorm = isDb
        ? Math.max(0.03, Math.min(1, (vals[a] - floor) / 30))
        : Math.max(0.02, Math.min(1, vals[a]));
      const x = cx + rNorm * R * Math.cos(rad);
      const y = cy + rNorm * R * Math.sin(rad);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs overflow-y-auto h-full">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpen3D}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition cursor-pointer"
        >
          <Box className="w-3.5 h-3.5" />
          {lang === 'tr' ? '3B Işıma Lobu & 3B FDTD' : 'Open 3D Radiation Lobe'}
        </button>
        <button
          type="button"
          onClick={onRefresh}
          className={`p-2 rounded border transition cursor-pointer ${
            isLight
              ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
          }`}
          title={lang === 'tr' ? 'NTFF Örüntüsünü Güncelle' : 'Refresh NTFF Pattern'}
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {!radiation || ntffSamples < 6 ? (
        <div
          className={`p-5 rounded-lg border text-center ${
            isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-900/60 border-slate-800 text-slate-400'
          }`}
        >
          <Radio className="w-7 h-7 mx-auto mb-2 text-indigo-500 opacity-80" />
          <p className="font-semibold mb-1">
            {lang === 'tr' ? 'Uzak Alan (NTFF) Hesaplanıyor...' : 'Accumulating Far-Field (NTFF)...'}
          </p>
          <p className="text-[11px]">
            {lang === 'tr'
              ? 'Huygens kutusu üzerinde fazör integrali toplanıyor. Simülasyonun ~100 adım ilerlemesini bekleyin.'
              : 'Integrating tangential E/H phasors around the Huygens box. Let the FDTD wave reach steady state (~100 steps).'}
          </p>
        </div>
      ) : (
        <>
          {/* Antenna Performance Metrics Grid */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase opacity-65">{lang === 'tr' ? 'Yönlülük / Kazanç' : 'Directivity / Gain'}</div>
              <div className="font-mono text-sm font-bold text-indigo-400">
                {radiation.directivityDbi.toFixed(2)} <span className="text-[11px] font-normal">dBi</span>
                <span className="text-[10.5px] opacity-75 ml-1">({radiation.realizedGainDbi.toFixed(1)})</span>
              </div>
            </div>
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase opacity-65">HPBW (−3 dB)</div>
              <div className="font-mono text-sm font-bold text-sky-500">
                {radiation.hpbwDeg.toFixed(0)}°{' '}
                <span className="text-[10.5px] opacity-75 font-normal">@ {radiation.mainLobeDeg}°</span>
              </div>
            </div>
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase opacity-65">{lang === 'tr' ? 'Ön/Arka Oranı (F/B)' : 'Front-to-Back (F/B)'}</div>
              <div className="font-mono text-xs font-bold text-emerald-500">{radiation.fbRatioDb.toFixed(1)} dB</div>
            </div>
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase opacity-65">{lang === 'tr' ? 'Yan Lob (SLL) / Verim' : 'Side Lobe / Eff.'}</div>
              <div className="font-mono text-xs font-bold">
                {radiation.sllDb.toFixed(1)} dB · {radiation.efficiencyPct}%
              </div>
            </div>
          </div>

          {/* Polar Scale & Cut Controls */}
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded border border-slate-500/30 overflow-hidden text-[10.5px] font-mono">
              <button
                type="button"
                onClick={() => setScaleMode('db')}
                className={`px-2 py-1 font-semibold cursor-pointer ${
                  scaleMode === 'db' ? 'bg-indigo-600 text-white' : isLight ? 'bg-white text-slate-600' : 'bg-slate-900 text-slate-400'
                }`}
              >
                dBi (Log)
              </button>
              <button
                type="button"
                onClick={() => setScaleMode('linear')}
                className={`px-2 py-1 font-semibold cursor-pointer ${
                  scaleMode === 'linear' ? 'bg-indigo-600 text-white' : isLight ? 'bg-white text-slate-600' : 'bg-slate-900 text-slate-400'
                }`}
              >
                Linear
              </button>
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
              <input type="checkbox" checked={showHPlane} onChange={(e) => setShowHPlane(e.target.checked)} className="accent-emerald-500" />
              <span>H-Plane</span>
            </label>
          </div>

          {/* 2D Polar Plot SVG */}
          <div className={`rounded-lg border p-2 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-slate-800'}`}>
            <svg viewBox="0 0 260 256" className="w-full max-w-[260px] mx-auto block">
              {/* Concentric dB Rings */}
              {[0.25, 0.5, 0.75, 1.0].map((frac, idx) => (
                <g key={frac}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={R * frac}
                    fill="none"
                    stroke={isLight ? '#cbd5e1' : '#1e293b'}
                    strokeDasharray={idx < 3 ? '2,2' : undefined}
                  />
                  {scaleMode === 'db' && (
                    <text x={cx + 3} y={cy - R * frac + 9} fontSize="8" fill="#64748b" fontFamily="monospace">
                      {(radiation.directivityDbi - 30 * (1 - frac)).toFixed(0)}dBi
                    </text>
                  )}
                </g>
              ))}

              {/* Radial angle spokes every 30 deg */}
              {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
                const rad = (deg * Math.PI) / 180;
                const x2 = cx + R * Math.cos(rad);
                const y2 = cy + R * Math.sin(rad);
                const lx = cx + (R + 14) * Math.cos(rad);
                const ly = cy + (R + 14) * Math.sin(rad) + 3;
                return (
                  <g key={deg}>
                    <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={isLight ? '#e2e8f0' : '#1e293b'} strokeWidth="0.8" />
                    <text x={lx} y={ly} textAnchor="middle" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                      {deg}°
                    </text>
                  </g>
                );
              })}

              {/* Main Lobe Direction Vector */}
              {(() => {
                const rad = (radiation.mainLobeDeg * Math.PI) / 180;
                return (
                  <line
                    x1={cx}
                    y1={cy}
                    x2={cx + R * Math.cos(rad)}
                    y2={cy + R * Math.sin(rad)}
                    stroke="#f59e0b"
                    strokeWidth="1.2"
                    strokeDasharray="3,2"
                  />
                );
              })()}

              {/* H-Plane Overlay */}
              {showHPlane && (
                <polygon
                  points={toPolarPoints(
                    scaleMode === 'db' ? radiation.hPlaneDb : radiation.hPlaneLinear,
                    scaleMode === 'db',
                    radiation.directivityDbi
                  )}
                  fill="rgba(16, 185, 129, 0.12)"
                  stroke="#10b981"
                  strokeWidth="1.4"
                  strokeDasharray="3,2"
                />
              )}

              {/* E-Plane Measured NTFF Polygon */}
              <polygon
                points={toPolarPoints(
                  scaleMode === 'db' ? radiation.ePlaneDb : radiation.ePlaneLinear,
                  scaleMode === 'db',
                  radiation.directivityDbi
                )}
                fill="rgba(56, 189, 248, 0.24)"
                stroke="#38bdf8"
                strokeWidth="2"
              />
            </svg>

            <div className="flex items-center justify-center gap-4 text-[10.5px] font-mono pt-1 border-t border-slate-500/20">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-sky-400 inline-block" /> E-Plane (FDTD NTFF)
              </span>
              {showHPlane && (
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-emerald-500 inline-block" /> H-Plane
                </span>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
