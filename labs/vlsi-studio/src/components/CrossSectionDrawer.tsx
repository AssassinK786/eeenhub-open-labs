import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Layers, Scissors, Sparkles, X } from 'lucide-react';
import {
  CrossSectionCut,
  ExtractedMosfet,
  Language,
  LayerId,
  LayoutBox,
  TechFile,
} from '../types/vlsi';
import { normalizeBoxCoords } from '../engine/layoutEditUtils';

interface CrossSectionDrawerProps {
  lang: Language;
  cut: CrossSectionCut;
  boxes: LayoutBox[];
  mosfets: ExtractedMosfet[];
  tech: TechFile;
  onChangeCut: (cut: CrossSectionCut) => void;
  onClose: () => void;
}

interface CutInterval {
  t1: number; // 0..1 along cut line A -> B
  t2: number;
  layer: LayerId;
}

/** Liang-Barsky exact parametric clipping of segment A(x1,y1)->B(x2,y2) against axis-aligned rect */
function clipSegmentToRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx1: number,
  ry1: number,
  rx2: number,
  ry2: number
): [number, number] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rx1, rx2 - x1, y1 - ry1, ry2 - y1];

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t1 <= t0 + 1e-6) return null;
  return [t0, t1];
}

function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  if (intervals.length <= 1) return intervals;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = merged[merged.length - 1];
    if (cur[0] <= last[1] + 1e-5) {
      last[1] = Math.max(last[1], cur[1]);
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

// Vertical Z-stack band coordinates in SVG Y space (smaller Y = higher in silicon!)
const STACK_BANDS: Record<
  string,
  { yTop: number; yBot: number; label: string; isVia?: boolean }
> = {
  prbndry: { yTop: 4, yBot: 8, label: 'PR' },
  passiv: { yTop: 6, yBot: 14, label: 'Pad' },
  ind_mk: { yTop: 10, yBot: 16, label: 'IND' },
  metal6: { yTop: 14, yBot: 26, label: 'M6' },
  via5: { yTop: 26, yBot: 36, label: 'V5', isVia: true },
  metal5: { yTop: 36, yBot: 47, label: 'M5' },
  via4: { yTop: 47, yBot: 57, label: 'V4', isVia: true },
  metal4: { yTop: 57, yBot: 67, label: 'M4' },
  mim_cap: { yTop: 67, yBot: 77, label: 'CAPM' },
  via3: { yTop: 67, yBot: 77, label: 'V3', isVia: true },
  metal3: { yTop: 77, yBot: 87, label: 'M3' },
  via2: { yTop: 87, yBot: 97, label: 'V2', isVia: true },
  metal2: { yTop: 97, yBot: 107, label: 'M2' },
  via1: { yTop: 107, yBot: 118, label: 'V1', isVia: true },
  metal1: { yTop: 118, yBot: 128, label: 'M1' },
  contact: { yTop: 128, yBot: 151, label: 'CO', isVia: true },
  res_high: { yTop: 133, yBot: 138, label: 'R-Hi' },
  res_xhigh: { yTop: 133, yBot: 138, label: 'R-XHi' },
  hv_ox: { yTop: 148, yBot: 152, label: 'HV-Ox' },
  poly: { yTop: 138, yBot: 149, label: 'Poly' },
  ndiff: { yTop: 152, yBot: 165, label: 'N+' },
  pdiff: { yTop: 152, yBot: 165, label: 'P+' },
  ntap: { yTop: 152, yBot: 165, label: 'N+Tap' },
  ptap: { yTop: 152, yBot: 165, label: 'P+Tap' },
  nwell: { yTop: 152, yBot: 185, label: 'N-Well' },
  dnwell: { yTop: 185, yBot: 198, label: 'DNW' },
};

export const CrossSectionDrawer: React.FC<CrossSectionDrawerProps> = ({
  lang,
  cut,
  boxes,
  mosfets,
  tech,
  onChangeCut,
  onClose,
}) => {
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [showDepletion, setShowDepletion] = useState<boolean>(true);

  const cutLenLambda = Math.hypot(cut.x2 - cut.x1, cut.y2 - cut.y1);
  const cutLenUm = cutLenLambda * tech.lambdaUm;

  // Compute exact clipped intervals per layer along A -> B
  const { intervalsByLayer, cutMosfets, highestMetalIdx } = useMemo(() => {
    const rawMap = new Map<LayerId, Array<[number, number]>>();
    for (const b of boxes) {
      const nb = normalizeBoxCoords(b);
      const hit = clipSegmentToRect(
        cut.x1,
        cut.y1,
        cut.x2,
        cut.y2,
        nb.x1,
        nb.y1,
        nb.x2,
        nb.y2
      );
      if (hit) {
        const arr = rawMap.get(b.layer) || [];
        arr.push(hit);
        rawMap.set(b.layer, arr);
      }
    }

    const mergedMap = new Map<LayerId, Array<[number, number]>>();
    for (const [lid, arr] of rawMap.entries()) {
      mergedMap.set(lid, mergeIntervals(arr));
    }

    // Detect MOSFET channels intersected by the cut line
    const hitMos: Array<{ mos: ExtractedMosfet; t1: number; t2: number }> = [];
    for (const m of mosfets) {
      const hit = clipSegmentToRect(
        cut.x1,
        cut.y1,
        cut.x2,
        cut.y2,
        m.channelBbox.x1,
        m.channelBbox.y1,
        m.channelBbox.x2,
        m.channelBbox.y2
      );
      if (hit) {
        hitMos.push({ mos: m, t1: hit[0], t2: hit[1] });
      }
    }

    // Find highest metal layer present on cut line (or M3 minimum) to crop empty top sky cleanly
    const metalOrder: LayerId[] = ['metal1', 'metal2', 'metal3', 'metal4', 'metal5', 'metal6'];
    let highest = 2; // show up to M3 by default
    metalOrder.forEach((ml, idx) => {
      if ((mergedMap.get(ml)?.length ?? 0) > 0) highest = Math.max(highest, idx);
    });

    return {
      intervalsByLayer: mergedMap,
      cutMosfets: hitMos,
      highestMetalIdx: highest,
    };
  }, [cut, boxes, mosfets]);

  // SVG viewport geometry
  const padL = 56;
  const padR = 24;
  const plotW = 720;
  const svgW = padL + plotW + padR;
  const topMetalLayer: LayerId = (
    ['metal1', 'metal2', 'metal3', 'metal4', 'metal5', 'metal6'] as LayerId[]
  )[highestMetalIdx];
  const minY = Math.max(6, (STACK_BANDS[topMetalLayer]?.yTop ?? 14) - 10);
  const maxY = 208;
  const vbH = maxY - minY;

  const tToX = (t: number) => padL + t * plotW;

  // Determine which layers are present at hovered cursor position
  const hoveredLayers: LayerId[] = useMemo(() => {
    if (hoverT === null) return [];
    const found: LayerId[] = [];
    for (const [lid, arr] of intervalsByLayer.entries()) {
      if (arr.some(([a, b]) => hoverT >= a && hoverT <= b)) {
        found.push(lid);
      }
    }
    return found;
  }, [hoverT, intervalsByLayer]);

  const activeMetals = (
    ['metal1', 'metal2', 'metal3', 'metal4', 'metal5', 'metal6'] as LayerId[]
  ).slice(0, highestMetalIdx + 1);

  const activeVias = (['via1', 'via2', 'via3', 'via4', 'via5'] as LayerId[]).slice(
    0,
    highestMetalIdx
  );

  // Quick preset horizontal / vertical center cut helpers
  const setPresetCut = (orient: 'h' | 'v') => {
    if (boxes.length === 0) return;
    let x1 = Infinity,
      y1 = Infinity,
      x2 = -Infinity,
      y2 = -Infinity;
    for (const b of boxes) {
      const nb = normalizeBoxCoords(b);
      x1 = Math.min(x1, nb.x1);
      y1 = Math.min(y1, nb.y1);
      x2 = Math.max(x2, nb.x2);
      y2 = Math.max(y2, nb.y2);
    }
    const cx = Math.round((x1 + x2) / 2);
    const cy = Math.round((y1 + y2) / 2);
    if (orient === 'h') {
      onChangeCut({ x1: x1 - 2, y1: cy, x2: x2 + 2, y2: cy });
    } else {
      onChangeCut({ x1: cx, y1: y1 - 2, x2: cx, y2: y2 + 2 });
    }
  };

  // Helper to check if a contact lands on poly vs diffusion at a given t interval
  const contactLandsOnPoly = (t1: number, t2: number) => {
    const mid = (t1 + t2) / 2;
    const polys = intervalsByLayer.get('poly') || [];
    return polys.some(([a, b]) => mid >= a && mid <= b);
  };

  // Keep unused CutInterval reference clean
  const _sampleIntervals: CutInterval[] = [];
  void _sampleIntervals;

  return (
    <div className="h-[220px] sm:h-[245px] bg-slate-950 border-t-2 border-cyan-500/70 flex flex-col shrink-0 select-none z-30 shadow-2xl vlsi-dock-in vlsi-safe-bottom">
      {/* Header Strip (horizontally scrollable on phones so Close & Cut buttons stay reachable!) */}
      <div className="px-2.5 sm:px-3 py-1.5 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto vlsi-no-scrollbar">
        <div className="flex items-center gap-2 min-w-0">
          <Scissors className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="font-bold text-cyan-200 whitespace-nowrap">
            {lang === 'en'
              ? 'Live 2D Silicon Process Cross-Section (A ── B)'
              : 'Canlı 2B Silikon Kesit Görünümü (A ── B)'}
          </span>
          <span className="font-mono text-[10.5px] text-slate-300 bg-slate-950 border border-slate-700 px-2 py-0.5 rounded whitespace-nowrap">
            A({cut.x1}λ,{cut.y1}λ) → B({cut.x2}λ,{cut.y2}λ) · L={cutLenLambda.toFixed(1)}λ (
            {cutLenUm.toFixed(2)}µm)
          </span>
          {cutMosfets.length > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-bold whitespace-nowrap">
              {cutMosfets.length} MOSFET{' '}
              {lang === 'en' ? 'Channel(s)' : 'Kanalı'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setPresetCut('h')}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] text-slate-200 font-semibold"
            title={lang === 'en' ? 'Horizontal center cut' : 'Yatay orta kesit'}
          >
            {lang === 'en' ? 'Horiz Cut' : 'Yatay'}
          </button>
          <button
            onClick={() => setPresetCut('v')}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] text-slate-200 font-semibold"
            title={lang === 'en' ? 'Vertical center cut' : 'Dikey orta kesit'}
          >
            {lang === 'en' ? 'Vert Cut' : 'Dikey'}
          </button>
          <button
            onClick={() =>
              onChangeCut({ x1: cut.x2, y1: cut.y2, x2: cut.x1, y2: cut.y1 })
            }
            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] text-slate-200 flex items-center gap-0.5"
            title={lang === 'en' ? 'Swap A ↔ B direction' : 'A ↔ B yönünü ters çevir'}
          >
            <ArrowLeftRight className="w-3 h-3 text-cyan-300" />
          </button>
          <button
            onClick={() => setShowDepletion((v) => !v)}
            className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold flex items-center gap-1 ${
              showDepletion
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>{lang === 'en' ? 'Channels' : 'Kanallar'}</span>
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white transition"
            title={lang === 'en' ? 'Close cross-section view' : 'Kesit görünümünü kapat'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive SVG Fabrication Cross-Section */}
      <div className="flex-1 min-h-0 relative px-2 py-1 flex items-center justify-center overflow-hidden">
        <svg
          viewBox={`0 ${minY} ${svgW} ${vbH}`}
          className="w-full h-full max-h-full"
          preserveAspectRatio="xMidYMid meet"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * svgW;
            const t = (relX - padL) / plotW;
            if (t >= 0 && t <= 1) setHoverT(t);
            else setHoverT(null);
          }}
          onMouseLeave={() => setHoverT(null)}
        >
          <defs>
            {/* Silicon substrate crystal diagonal pattern */}
            <pattern id="psub-hatch" width="8" height="8" patternUnits="userSpaceOnUse">
              <rect width="8" height="8" fill="#1e293b" />
              <path d="M 0 8 L 8 0" stroke="#334155" strokeWidth="0.7" />
            </pattern>
            {/* Oxide / IMD dielectric subtle dot pattern */}
            <pattern id="imd-oxide" width="10" height="10" patternUnits="userSpaceOnUse">
              <rect width="10" height="10" fill="#0f172a" />
              <circle cx="3" cy="3" r="0.6" fill="#334155" opacity="0.65" />
              <circle cx="8" cy="8" r="0.6" fill="#334155" opacity="0.65" />
            </pattern>
          </defs>

          {/* 1. IMD / PMD Inter-Metal Dielectric Oxide Background */}
          <rect
            x={padL}
            y={minY + 2}
            width={plotW}
            height={152 - (minY + 2)}
            fill="url(#imd-oxide)"
            stroke="#1e293b"
            strokeWidth="0.8"
          />

          {/* 2. P-Type Silicon Substrate Base */}
          <rect
            x={padL}
            y={152}
            width={plotW}
            height={44}
            fill="url(#psub-hatch)"
            stroke="#475569"
            strokeWidth="1"
          />
          <text
            x={padL + 6}
            y={191}
            fill="#94a3b8"
            fontSize="8.5"
            fontFamily="monospace"
            fontWeight="bold"
          >
            P-Type Silicon Substrate (P-Sub)
          </text>

          {/* 3. N-Well Diffusion Tubs */}
          {(intervalsByLayer.get('nwell') || []).map(([t1, t2], idx) => (
            <g key={`nw-${idx}`}>
              <rect
                x={tToX(t1)}
                y={152}
                width={Math.max(1.5, tToX(t2) - tToX(t1))}
                height={33}
                rx={5}
                fill="#854d0e"
                fillOpacity={0.55}
                stroke="#facc15"
                strokeWidth="1.2"
                strokeDasharray="3 2"
              />
              {tToX(t2) - tToX(t1) > 36 && (
                <text
                  x={(tToX(t1) + tToX(t2)) / 2}
                  y={179}
                  textAnchor="middle"
                  fill="#fde047"
                  fontSize="8"
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  N-WELL
                </text>
              )}
            </g>
          ))}

          {/* 4. Active Diffusions & Well/Substrate Taps (N+, P+, N-Tap, P-Tap) */}
          {(['ndiff', 'pdiff', 'ntap', 'ptap'] as LayerId[]).map((lid) => {
            const color = tech.layers[lid]?.color || '#22c55e';
            const border = tech.layers[lid]?.borderColor || '#86efac';
            const band = STACK_BANDS[lid]!;
            return (intervalsByLayer.get(lid) || []).map(([t1, t2], idx) => {
              const x = tToX(t1);
              const w = Math.max(1.5, tToX(t2) - x);
              return (
                <g key={`${lid}-${idx}`}>
                  <rect
                    x={x}
                    y={band.yTop}
                    width={w}
                    height={band.yBot - band.yTop}
                    rx={2.5}
                    fill={color}
                    fillOpacity={0.85}
                    stroke={border}
                    strokeWidth="1"
                  />
                  {w > 18 && (
                    <text
                      x={x + w / 2}
                      y={band.yBot - 3.5}
                      textAnchor="middle"
                      fill="#020617"
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {band.label}
                    </text>
                  )}
                </g>
              );
            });
          })}

          {/* 5. MOSFET Gate Oxide (tox) + Channel Inversion & Depletion Pocket! */}
          {cutMosfets.map(({ mos, t1, t2 }, idx) => {
            const x = tToX(t1);
            const w = Math.max(2, tToX(t2) - x);
            const isP = mos.type === 'pmos';
            return (
              <g key={`mos-${idx}`}>
                {/* Channel body cutout (replaces S/D implant directly under gate!) */}
                <rect
                  x={x}
                  y={152}
                  width={w}
                  height={13}
                  fill={isP ? '#713f12' : '#1e293b'}
                  stroke={isP ? '#facc15' : '#64748b'}
                  strokeWidth="0.6"
                />
                {/* Ultra-thin Gate Oxide (SiO2) */}
                <rect
                  x={x}
                  y={149}
                  width={w}
                  height={3}
                  fill="#e0f2fe"
                  stroke="#38bdf8"
                  strokeWidth="0.6"
                />
                {/* Inversion channel & depletion boundary */}
                {showDepletion && (
                  <>
                    <rect
                      x={x}
                      y={152}
                      width={w}
                      height={3.2}
                      fill={isP ? '#f472b6' : '#38bdf8'}
                      opacity={0.9}
                    />
                    <path
                      d={`M ${x} 156 Q ${x + w / 2} 166 ${x + w} 156`}
                      fill="none"
                      stroke={isP ? '#f9a8d4' : '#7dd3fc'}
                      strokeWidth="1"
                      strokeDasharray="2 1.5"
                    />
                  </>
                )}
              </g>
            );
          })}

          {/* 6. Polysilicon Gates (with spacer feel) */}
          {(intervalsByLayer.get('poly') || []).map(([t1, t2], idx) => {
            const x = tToX(t1);
            const w = Math.max(2, tToX(t2) - x);
            return (
              <rect
                key={`poly-${idx}`}
                x={x}
                y={STACK_BANDS.poly.yTop}
                width={w}
                height={STACK_BANDS.poly.yBot - STACK_BANDS.poly.yTop}
                rx={1}
                fill={tech.layers.poly?.color || '#ef4444'}
                stroke={tech.layers.poly?.borderColor || '#fca5a5'}
                strokeWidth="1"
              />
            );
          })}

          {/* 7. Tungsten Contact Plugs (M1 down to Poly or Diffusion!) */}
          {(intervalsByLayer.get('contact') || []).map(([t1, t2], idx) => {
            const x = tToX(t1);
            const w = Math.max(2, tToX(t2) - x);
            const onPoly = contactLandsOnPoly(t1, t2);
            const yBot = onPoly ? STACK_BANDS.poly.yTop : 152;
            return (
              <rect
                key={`co-${idx}`}
                x={x}
                y={STACK_BANDS.metal1.yBot}
                width={w}
                height={yBot - STACK_BANDS.metal1.yBot}
                fill="#e2e8f0"
                stroke="#64748b"
                strokeWidth="0.9"
              />
            );
          })}

          {/* 8. Inter-Metal Via1..Via5 Plugs */}
          {activeVias.map((vid) => {
            const band = STACK_BANDS[vid]!;
            return (intervalsByLayer.get(vid) || []).map(([t1, t2], idx) => {
              const x = tToX(t1);
              const w = Math.max(2, tToX(t2) - x);
              return (
                <rect
                  key={`${vid}-${idx}`}
                  x={x}
                  y={band.yTop}
                  width={w}
                  height={band.yBot - band.yTop}
                  fill="#cbd5e1"
                  stroke="#475569"
                  strokeWidth="0.8"
                />
              );
            });
          })}

          {/* 9. Metal 1 .. Metal 6 Interconnect Cross-Sections */}
          {activeMetals.map((ml) => {
            const band = STACK_BANDS[ml]!;
            const color = tech.layers[ml]?.color || '#3b82f6';
            const border = tech.layers[ml]?.borderColor || '#93c5fd';
            return (intervalsByLayer.get(ml) || []).map(([t1, t2], idx) => {
              const x = tToX(t1);
              const w = Math.max(2, tToX(t2) - x);
              return (
                <rect
                  key={`${ml}-${idx}`}
                  x={x}
                  y={band.yTop}
                  width={w}
                  height={band.yBot - band.yTop}
                  rx={1}
                  fill={color}
                  fillOpacity={0.92}
                  stroke={border}
                  strokeWidth="1"
                />
              );
            });
          })}

          {/* Left Z-Axis Layer Legend Labels */}
          {activeMetals.map((ml) => {
            const band = STACK_BANDS[ml]!;
            return (
              <text
                key={`lbl-${ml}`}
                x={padL - 6}
                y={(band.yTop + band.yBot) / 2 + 3}
                textAnchor="end"
                fill={tech.layers[ml]?.borderColor || '#93c5fd'}
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="bold"
              >
                {band.label}
              </text>
            );
          })}
          <text
            x={padL - 6}
            y={146}
            textAnchor="end"
            fill="#fca5a5"
            fontSize="8.5"
            fontFamily="monospace"
            fontWeight="bold"
          >
            Poly
          </text>
          <text
            x={padL - 6}
            y={161}
            textAnchor="end"
            fill="#86efac"
            fontSize="8.5"
            fontFamily="monospace"
            fontWeight="bold"
          >
            Diff
          </text>
          <text
            x={padL - 6}
            y={180}
            textAnchor="end"
            fill="#fde047"
            fontSize="8.5"
            fontFamily="monospace"
            fontWeight="bold"
          >
            Well
          </text>

          {/* Bottom Physical Distance Ruler (A -> B in µm) */}
          <line
            x1={padL}
            y1={199}
            x2={padL + plotW}
            y2={199}
            stroke="#475569"
            strokeWidth="1"
          />
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
            <g key={frac}>
              <line
                x1={tToX(frac)}
                y1={196}
                x2={tToX(frac)}
                y2={201}
                stroke="#38bdf8"
                strokeWidth="1"
              />
              <text
                x={tToX(frac)}
                y={207}
                textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                fill="#94a3b8"
                fontSize="8"
                fontFamily="monospace"
              >
                {frac === 0
                  ? `A (0µm)`
                  : frac === 1
                  ? `B (${cutLenUm.toFixed(2)}µm)`
                  : `${(frac * cutLenUm).toFixed(2)}µm`}
              </text>
            </g>
          ))}

          {/* Interactive Hover Vertical Probe Cursor */}
          {hoverT !== null && (
            <g>
              <line
                x1={tToX(hoverT)}
                y1={minY + 2}
                x2={tToX(hoverT)}
                y2={198}
                stroke="#22d3ee"
                strokeWidth="1.2"
                strokeDasharray="3 2"
              />
            </g>
          )}
        </svg>

        {/* Floating Live Hover Readout Pill */}
        {hoverT !== null && (
          <div className="absolute top-2 right-3 bg-slate-900/95 border border-cyan-500/60 rounded-lg px-2.5 py-1 text-[10.5px] font-mono text-cyan-200 shadow-lg pointer-events-none flex items-center gap-2">
            <Layers className="w-3 h-3 text-cyan-400" />
            <span>d={(hoverT * cutLenUm).toFixed(2)}µm</span>
            <span className="text-slate-500">|</span>
            <span>
              {hoveredLayers.length > 0
                ? hoveredLayers.map((l) => l.toUpperCase()).join(' + ')
                : 'SiO2 / P-Sub'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
