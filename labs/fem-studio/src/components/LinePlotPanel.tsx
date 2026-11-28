import React, { useMemo } from 'react';
import { Download, TrendingUp } from 'lucide-react';
import { buildLineCutCsv, downloadTextFile } from '../engine/exporters';
import { FIELD_META } from '../engine/femSolvers';
import { FieldDisplayKey, Language, LengthUnit, LineSamplePoint } from '../types/fem';

interface LinePlotPanelProps {
  samples: LineSamplePoint[];
  fieldKey: FieldDisplayKey;
  unit: LengthUnit;
  lang: Language;
  isLight: boolean;
}

function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1e5 || a < 1e-2) return v.toExponential(2);
  if (a >= 100) return v.toFixed(1);
  return v.toFixed(2);
}

export const LinePlotPanel: React.FC<LinePlotPanelProps> = ({
  samples,
  fieldKey,
  unit,
  lang,
  isLight,
}) => {
  const meta = FIELD_META[fieldKey];

  const { validPts, minS, maxS, minV, maxV, avgV, polylinePath } = useMemo(() => {
    const valid = samples.filter((p) => p.valid && Number.isFinite(p.value));
    if (valid.length < 2) {
      return { validPts: valid, minS: 0, maxS: 1, minV: 0, maxV: 1, avgV: 0, polylinePath: '' };
    }
    let mnV = Infinity;
    let mxV = -Infinity;
    let sumV = 0;
    for (const p of valid) {
      if (p.value < mnV) mnV = p.value;
      if (p.value > mxV) mxV = p.value;
      sumV += p.value;
    }
    const mnS = samples[0]?.s ?? 0;
    const mxS = samples[samples.length - 1]?.s ?? 1;
    const padV = Math.max((mxV - mnV) * 0.08, Math.abs(mxV) * 0.02, 1e-9);
    const yLo = mnV - padV;
    const yHi = mxV + padV;

    const W = 260;
    const H = 104;
    const pl = 38;
    const pr = 8;
    const pt = 8;
    const pb = 18;
    const plotW = W - pl - pr;
    const plotH = H - pt - pb;

    const segs: string[] = [];
    let drawing = false;
    for (const p of samples) {
      if (!p.valid || !Number.isFinite(p.value)) {
        drawing = false;
        continue;
      }
      const x = pl + ((p.s - mnS) / Math.max(mxS - mnS, 1e-9)) * plotW;
      const y = pt + plotH - ((p.value - yLo) / Math.max(yHi - yLo, 1e-18)) * plotH;
      segs.push(`${drawing ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`);
      drawing = true;
    }

    return {
      validPts: valid,
      minS: mnS,
      maxS: mxS,
      minV: mnV,
      maxV: mxV,
      avgV: sumV / valid.length,
      polylinePath: segs.join(' '),
    };
  }, [samples]);

  const handleExportCsv = () => {
    const csv = buildLineCutCsv(samples, unit, fieldKey);
    downloadTextFile(`fem-linecut-${fieldKey}.csv`, csv, 'text/csv');
  };

  return (
    <div
      className={`rounded-lg border p-2.5 space-y-2 ${
        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5 text-[11px] font-bold">
          <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
          <span>{lang === 'tr' ? 'Kesit Profili (A ── B)' : 'Cross-Section Plot (A ── B)'}</span>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={validPts.length < 2}
          className={`px-1.5 py-0.5 rounded text-[10px] font-mono flex items-center gap-1 border cursor-pointer disabled:opacity-40 ${
            isLight
              ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
          }`}
        >
          <Download className="w-2.5 h-2.5" />
          CSV
        </button>
      </div>

      {validPts.length < 2 ? (
        <div className="text-[11px] opacity-60 py-4 text-center">
          {lang === 'tr'
            ? 'Kesit grafiği için A─B çizgisini çözüm alanının üzerine sürükleyin.'
            : 'Drag the A─B line across the meshed domain to plot a 1D cross-section.'}
        </div>
      ) : (
        <>
          <svg viewBox="0 0 260 104" className="w-full h-[108px] overflow-visible">
            {/* Plot frame */}
            <rect
              x="38"
              y="8"
              width="214"
              height="78"
              rx="2"
              fill={isLight ? '#ffffff' : '#020617'}
              stroke={isLight ? '#cbd5e1' : '#334155'}
              strokeWidth="1"
            />
            {/* Horizontal guide lines */}
            {[0.25, 0.5, 0.75].map((f) => (
              <line
                key={f}
                x1="38"
                x2="252"
                y1={8 + 78 * f}
                y2={8 + 78 * f}
                stroke={isLight ? '#e2e8f0' : '#1e293b'}
                strokeDasharray="2 2"
              />
            ))}
            {/* Curve */}
            <path d={polylinePath} fill="none" stroke="#38bdf8" strokeWidth="1.9" />
            {/* Y axis ticks */}
            <text
              x="35"
              y="13"
              textAnchor="end"
              fontSize="8"
              fontFamily="JetBrains Mono, monospace"
              fill={isLight ? '#475569' : '#94a3b8'}
            >
              {fmtNum(maxV)}
            </text>
            <text
              x="35"
              y="85"
              textAnchor="end"
              fontSize="8"
              fontFamily="JetBrains Mono, monospace"
              fill={isLight ? '#475569' : '#94a3b8'}
            >
              {fmtNum(minV)}
            </text>
            {/* X axis labels */}
            <text
              x="40"
              y="98"
              fontSize="8"
              fontFamily="JetBrains Mono, monospace"
              fill="#38bdf8"
            >
              A (0)
            </text>
            <text
              x="252"
              y="98"
              textAnchor="end"
              fontSize="8"
              fontFamily="JetBrains Mono, monospace"
              fill="#38bdf8"
            >
              B ({(maxS - minS).toFixed(1)} {unit})
            </text>
          </svg>

          <div className="grid grid-cols-3 gap-1 text-[10px] font-mono text-center">
            <div className={`px-1.5 py-1 rounded ${isLight ? 'bg-white' : 'bg-slate-950/80'}`}>
              <div className="opacity-55">Min</div>
              <div className="font-bold">{fmtNum(minV)}</div>
            </div>
            <div className={`px-1.5 py-1 rounded ${isLight ? 'bg-white' : 'bg-slate-950/80'}`}>
              <div className="opacity-55">{lang === 'tr' ? 'Ort' : 'Avg'}</div>
              <div className="font-bold text-sky-400">{fmtNum(avgV)}</div>
            </div>
            <div className={`px-1.5 py-1 rounded ${isLight ? 'bg-white' : 'bg-slate-950/80'}`}>
              <div className="opacity-55">Max ({meta.unit})</div>
              <div className="font-bold text-amber-400">{fmtNum(maxV)}</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
