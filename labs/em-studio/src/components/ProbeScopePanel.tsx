import React from 'react';
import { Trash2, Waves } from 'lucide-react';
import { LangMode, ProbeHistory, ThemeMode } from '../types/em';

interface ProbeScopePanelProps {
  histories: ProbeHistory[];
  theme: ThemeMode;
  lang: LangMode;
  onRemoveProbe: (id: string) => void;
}

export const ProbeScopePanel: React.FC<ProbeScopePanelProps> = ({
  histories,
  theme,
  lang,
  onRemoveProbe,
}) => {
  const isLight = theme === 'light';
  const W = 320;
  const H = 185;
  const padL = 36;
  const padR = 10;
  const padT = 14;
  const padB = 24;

  let maxAbs = 0.05;
  let tMin = 0;
  let tMax = 1;
  for (const h of histories) {
    for (const v of h.values) {
      if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
    }
    if (h.timesNs.length > 1) {
      tMin = h.timesNs[0];
      tMax = h.timesNs[h.timesNs.length - 1];
    }
  }
  if (tMax <= tMin) tMax = tMin + 0.5;

  const mapX = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * (W - padL - padR);
  const mapY = (v: number) => padT + ((maxAbs - v) / (2 * maxAbs)) * (H - padT - padB);

  return (
    <div className="flex flex-col gap-3 p-3 text-xs overflow-y-auto h-full">
      <div className="flex items-center justify-between">
        <span className="font-semibold flex items-center gap-1.5">
          <Waves className="w-3.5 h-3.5 text-sky-500" />
          {lang === 'tr' ? 'Zaman Domeni Osiloskopu' : 'Time-Domain Field Scope'}
        </span>
        <span className="font-mono text-[10px] opacity-65">
          ±{maxAbs.toFixed(2)} V/m
        </span>
      </div>

      {histories.length === 0 ? (
        <div
          className={`p-5 rounded-lg border text-center ${
            isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-900/60 border-slate-800 text-slate-400'
          }`}
        >
          <p className="font-semibold mb-1">
            {lang === 'tr' ? 'Henüz Prob Yerleştirilmedi' : 'No Field Probes Placed'}
          </p>
          <p className="text-[11px]">
            {lang === 'tr'
              ? 'Sol araç çubuğundan Prob aracını seçip sahnede istediğiniz noktaya tıklayın.'
              : 'Select the Probe tool from the toolbar and click anywhere in the simulation domain to monitor E(t).'}
          </p>
        </div>
      ) : (
        <>
          <div className={`rounded-lg border p-1.5 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-slate-800'}`}>
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto">
              {/* Zero line & amplitude guides */}
              {[-1, -0.5, 0, 0.5, 1].map((frac) => {
                const y = mapY(frac * maxAbs);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      stroke={frac === 0 ? (isLight ? '#94a3b8' : '#475569') : isLight ? '#e2e8f0' : '#1e293b'}
                      strokeDasharray={frac === 0 ? undefined : '2,2'}
                    />
                    <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                      {(frac * maxAbs).toFixed(2)}
                    </text>
                  </g>
                );
              })}

              {/* Probe waveforms */}
              {histories.map((h) => {
                if (h.values.length < 2) return null;
                const pts = h.values
                  .map((v, i) => `${mapX(h.timesNs[i]).toFixed(1)},${mapY(v).toFixed(1)}`)
                  .join(' ');
                return (
                  <polyline
                    key={h.probeId}
                    fill="none"
                    stroke={h.color}
                    strokeWidth="1.7"
                    points={pts}
                  />
                );
              })}

              <text x={padL} y={H - 6} fontSize="9" fill="#64748b" fontFamily="monospace">
                {tMin.toFixed(2)} ns
              </text>
              <text x={W - padR} y={H - 6} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="monospace">
                {tMax.toFixed(2)} ns
              </text>
            </svg>
          </div>

          {/* Channel Readout List */}
          <div className="flex flex-col gap-1.5">
            {histories.map((h) => {
              const latest = h.values.length > 0 ? h.values[h.values.length - 1] : 0;
              let peak = 0;
              for (const v of h.values) if (Math.abs(v) > peak) peak = Math.abs(v);
              return (
                <div
                  key={h.probeId}
                  className={`flex items-center justify-between px-2.5 py-2 rounded border ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: h.color }} />
                    <div className="truncate">
                      <div className="font-semibold truncate">{h.name}</div>
                      <div className="font-mono text-[10px] opacity-70">
                        Now: {latest.toFixed(3)} · Peak: {peak.toFixed(3)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveProbe(h.probeId)}
                    className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-400 cursor-pointer"
                    title={lang === 'tr' ? 'Probu Sil' : 'Remove Probe'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
