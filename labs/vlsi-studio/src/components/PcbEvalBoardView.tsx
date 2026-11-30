import React, { useMemo, useState } from 'react';
import { Cpu, Eye, Tag, Zap } from 'lucide-react';
import { Language, TechFile } from '../types/vlsi';
import { APP_VERSION } from '../data/releaseNotes';

export interface PcbPinInfo {
  pinNumber: number;
  name: string;
  role: 'VDD' | 'GND' | 'INPUT' | 'OUTPUT' | 'IO' | 'NC';
  side: 'N' | 'S' | 'W' | 'E';
  voltage: number;
  wireLengthMm: number;
}

export interface PcbPackageInfo {
  id: string;
  name: string;
  jedecCode: string;
  family: 'qfn' | 'soic' | 'dip' | 'tqfp';
  pinCount: number;
  bodyWmm: number;
  bodyHmm: number;
  pitchMm: number;
  pinLayout: 'quad' | 'dual_ns';
  defaultDieWmm: number;
  defaultDieHmm: number;
}

interface PcbEvalBoardViewProps {
  lang: Language;
  cellName: string;
  tech: TechFile;
  pkg: PcbPackageInfo;
  chipPins: PcbPinInfo[];
  mosfetCount: number;
  coreWUm: number;
  coreHUm: number;
  vddVoltage: number;
  selectedPin: number | null;
  onSelectPin: (pinNum: number | null) => void;
  simInputMap?: Record<string, boolean>;
  onToggleSimInput?: (netName: string) => void;
  showLabels: boolean;
  onToggleShowLabels: () => void;
}

type SolderMaskTheme = 'green' | 'black' | 'blue' | 'red';

const MASK_THEMES: Record<
  SolderMaskTheme,
  {
    labelEn: string;
    labelTr: string;
    boardBg: string;
    boardEdge: string;
    pourBg: string;
    traceBase: string;
    swatch: string;
  }
> = {
  green: {
    labelEn: 'Lab Green',
    labelTr: 'Lab Yeşili',
    boardBg: '#0c4a2a',
    boardEdge: '#15803d',
    pourBg: '#0f5c34',
    traceBase: '#22c55e',
    swatch: '#16a34a',
  },
  black: {
    labelEn: 'Matte Black',
    labelTr: 'Mat Siyah',
    boardBg: '#12161f',
    boardEdge: '#334155',
    pourBg: '#1a202d',
    traceBase: '#64748b',
    swatch: '#1e293b',
  },
  blue: {
    labelEn: 'Royal Blue',
    labelTr: 'Kraliyet Mavi',
    boardBg: '#0d2c5a',
    boardEdge: '#1d4ed8',
    pourBg: '#113a75',
    traceBase: '#38bdf8',
    swatch: '#2563eb',
  },
  red: {
    labelEn: 'Proto Red',
    labelTr: 'Kırmızı FR-4',
    boardBg: '#5c111b',
    boardEdge: '#b91c1c',
    pourBg: '#731623',
    traceBase: '#f87171',
    swatch: '#dc2626',
  },
};

export const PcbEvalBoardView: React.FC<PcbEvalBoardViewProps> = ({
  lang,
  cellName,
  tech,
  pkg,
  chipPins,
  mosfetCount,
  coreWUm,
  coreHUm,
  vddVoltage,
  selectedPin,
  onSelectPin,
  simInputMap,
  onToggleSimInput,
  showLabels,
  onToggleShowLabels,
}) => {
  const [maskTheme, setMaskTheme] = useState<SolderMaskTheme>('green');
  const [showXrayDie, setShowXrayDie] = useState<boolean>(true);

  const theme = MASK_THEMES[maskTheme];

  // Board geometry in SVG coordinates (860 x 560 representing a real 75mm x 54mm 4-Layer FR-4 Eval PCB)
  const W = 860;
  const H = 560;
  const BX = 58;
  const BY = 38;
  const BW = 744;
  const BH = 484;
  const CX = BX + BW / 2; // 430
  const CY = BY + BH / 2 + 8; // 288

  // Compute physical IC footprint box on the PCB canvas cleanly for all 6 JEDEC families
  const pkgRect = useMemo(() => {
    if (pkg.pinLayout === 'dual_ns') {
      const w = pkg.family === 'dip' ? 228 : 168;
      const h = pkg.family === 'dip' ? 96 : 104;
      return { x: CX - w / 2, y: CY - h / 2, w, h };
    }
    const side = pkg.pinCount >= 44 ? 196 : pkg.pinCount >= 32 ? 172 : 148;
    return { x: CX - side / 2, y: CY - side / 2, w: side, h: side };
  }, [pkg.pinLayout, pkg.family, pkg.pinCount, CX, CY]);

  // Map every pin of the JEDEC package to an exact SMD/THT landing pad coordinate on the PCB
  const pcbPads = useMemo(() => {
    const bySide: Record<'N' | 'S' | 'W' | 'E', PcbPinInfo[]> = { N: [], S: [], W: [], E: [] };
    for (const p of chipPins) bySide[p.side].push(p);

    const out: Array<{
      pin: PcbPinInfo;
      padX: number;
      padY: number;
      leadEndX: number;
      leadEndY: number;
      isVerticalLead: boolean;
    }> = [];

    const padOut = pkg.family === 'qfn' ? 6 : pkg.family === 'dip' ? 14 : 15;
    const inset = 18;

    (['N', 'S', 'W', 'E'] as const).forEach((side) => {
      const list = bySide[side];
      const count = list.length;
      if (count === 0) return;

      list.forEach((pin, idx) => {
        const t = count === 1 ? 0.5 : idx / (count - 1);
        if (side === 'N') {
          const x = pkgRect.x + inset + t * (pkgRect.w - inset * 2);
          out.push({
            pin,
            padX: x,
            padY: pkgRect.y - padOut,
            leadEndX: x,
            leadEndY: pkgRect.y,
            isVerticalLead: true,
          });
        } else if (side === 'S') {
          const x = pkgRect.x + inset + t * (pkgRect.w - inset * 2);
          out.push({
            pin,
            padX: x,
            padY: pkgRect.y + pkgRect.h + padOut,
            leadEndX: x,
            leadEndY: pkgRect.y + pkgRect.h,
            isVerticalLead: true,
          });
        } else if (side === 'W') {
          const y = pkgRect.y + inset + t * (pkgRect.h - inset * 2);
          out.push({
            pin,
            padX: pkgRect.x - padOut,
            padY: y,
            leadEndX: pkgRect.x,
            leadEndY: y,
            isVerticalLead: false,
          });
        } else {
          const y = pkgRect.y + inset + t * (pkgRect.h - inset * 2);
          out.push({
            pin,
            padX: pkgRect.x + pkgRect.w + padOut,
            padY: y,
            leadEndX: pkgRect.x + pkgRect.w,
            leadEndY: y,
            isVerticalLead: false,
          });
        }
      });
    });

    return out;
  }, [chipPins, pkg.family, pkgRect]);

  // Partition active non-NC pins cleanly between Left Pin Header J1 (Inputs/Power) and Right Pin Header J2 (Outputs/IO)
  // Always prioritize REAL extracted circuit pins (VOUT, VIP, VIN, VBIAS, VDD, GND...) over filler GPIO/NC pins!
  const { leftHeaderPins, rightHeaderPins, primaryOutPin } = useMemo(() => {
    const isFiller = (name: string) => /^(GPIO\d+|NC|VDD_IO|VSS_SUB|VSS_SU)$/i.test(name);
    const active = pcbPads
      .filter((p) => p.pin.role !== 'NC' && !/^NC$/i.test(p.pin.name))
      .sort((a, b) => Number(isFiller(a.pin.name)) - Number(isFiller(b.pin.name)));

    const seenLeft = new Set<string>();
    const seenRight = new Set<string>();
    const left: typeof pcbPads = [];
    const right: typeof pcbPads = [];

    // Put VDD, GND, and real INPUTs on Left Header J1; real OUTPUTs & IOs on Right Header J2
    for (const item of active) {
      const k = item.pin.name;
      if (item.pin.role === 'VDD' || item.pin.role === 'GND' || item.pin.role === 'INPUT') {
        if (!seenLeft.has(k) && left.length < 9) {
          seenLeft.add(k);
          left.push(item);
        }
      } else {
        if (!seenRight.has(k) && right.length < 9) {
          seenRight.add(k);
          right.push(item);
        }
      }
    }
    if (right.length === 0 && active.length > 0) {
      right.push(active[active.length - 1]);
    }
    const primaryOut =
      right.find((r) => /^(VOUT|OUT|Y0|Y|IOUT|Q|CLK_OUT)$/i.test(r.pin.name)) || right[0] || null;
    return { leftHeaderPins: left, rightHeaderPins: right, primaryOutPin: primaryOut };
  }, [pcbPads]);

  const roleTraceColor = (pin: PcbPinInfo, isSelected: boolean): string => {
    if (isSelected) return '#fde047';
    if (pin.role === 'VDD') return '#f59e0b';
    if (pin.role === 'GND') return '#38bdf8';
    if (pin.role === 'INPUT') return pin.voltage > vddVoltage * 0.5 ? '#4ade80' : '#93c5fd';
    if (pin.role === 'OUTPUT') return pin.voltage > vddVoltage * 0.5 ? '#e879f9' : '#c084fc';
    return theme.traceBase;
  };

  // Build crisp 45°-mitred copper PCB trace from IC pad to Left (J1) or Right (J2) 2.54mm header pin
  const buildCopperTrace = (
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    side: 'N' | 'S' | 'W' | 'E',
    laneIdx: number,
    toLeft: boolean
  ): string => {
    // Exit stub radially away from the package edge first
    const exitDist = 16 + (laneIdx % 4) * 9;
    let ex = sx;
    let ey = sy;
    if (side === 'W') ex -= exitDist;
    else if (side === 'E') ex += exitDist;
    else if (side === 'N') ey -= exitDist;
    else ey += exitDist;

    // Intermediate trunk X channel cleanly between IC and Header
    const trunkX = toLeft
      ? BX + 104 + (laneIdx % 5) * 14
      : BX + BW - 104 - (laneIdx % 5) * 14;

    // 45-degree chamfer jog into header Y
    const dy = ty - ey;
    const miter = Math.min(18, Math.abs(dy) * 0.5);
    const dirY = dy >= 0 ? 1 : -1;
    const approachX = toLeft ? trunkX - miter : trunkX + miter;

    if (side === 'N' || side === 'S') {
      return `M ${sx} ${sy} L ${ex} ${ey} L ${trunkX} ${ey} L ${trunkX} ${ty - dirY * miter} L ${approachX} ${ty} L ${tx} ${ty}`;
    }
    return `M ${sx} ${sy} L ${ex} ${ey} L ${trunkX} ${ey} L ${trunkX} ${ty - dirY * miter} L ${approachX} ${ty} L ${tx} ${ty}`;
  };

  const gateLenNm = Math.round(tech.lambdaUm * 2 * 1000);
  const scaleToPcbX = Math.round((75 * 1e6) / Math.max(10, gateLenNm));

  return (
    <div className="flex-1 flex flex-col bg-slate-950 overflow-hidden min-h-0">
      {/* Top Silicon-to-System Scale Ladder & PCB Controls Bar */}
      <div className="px-4 py-2 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap shrink-0 text-[11px]">
        {/* Scale Ladder: Transistor -> Cell -> IC Package -> FR-4 PCB */}
        <div className="flex items-center gap-1.5 flex-wrap font-mono text-[10px]">
          <span className="px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-bold">
            1. MOSFET L={gateLenNm}nm
          </span>
          <span className="text-slate-500">→</span>
          <span className="px-2 py-0.5 rounded bg-sky-950/80 border border-sky-500/40 text-sky-300 font-bold">
            2. {cellName} ({coreWUm.toFixed(0)}×{coreHUm.toFixed(0)}µm)
          </span>
          <span className="text-slate-500">→</span>
          <span className="px-2 py-0.5 rounded bg-amber-950/80 border border-amber-500/40 text-amber-300 font-bold">
            3. {pkg.id} ({pkg.bodyWmm}×{pkg.bodyHmm}mm)
          </span>
          <span className="text-slate-500">→</span>
          <span className="px-2 py-0.5 rounded bg-fuchsia-950/80 border border-fuchsia-500/40 text-fuchsia-200 font-bold">
            4. FR-4 PCB (75×54mm · ~{(scaleToPcbX / 1000).toFixed(0)}k×)
          </span>
        </div>

        {/* PCB Solder Mask Color, X-Ray Die & Silkscreen Labels Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800">
            <span className="text-[10px] text-slate-400 mr-1">
              {lang === 'en' ? 'Mask:' : 'Lehim Maskesi:'}
            </span>
            {(Object.keys(MASK_THEMES) as SolderMaskTheme[]).map((mk) => (
              <button
                key={mk}
                type="button"
                onClick={() => setMaskTheme(mk)}
                className={`w-4 h-4 rounded-full border-2 transition ${
                  maskTheme === mk ? 'border-white scale-110' : 'border-slate-700 opacity-75 hover:opacity-100'
                }`}
                style={{ backgroundColor: MASK_THEMES[mk].swatch }}
                title={lang === 'en' ? MASK_THEMES[mk].labelEn : MASK_THEMES[mk].labelTr}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowXrayDie((v) => !v)}
            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border flex items-center gap-1 transition ${
              showXrayDie
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
            }`}
            title={
              lang === 'en'
                ? 'Peek through the black IC epoxy lid to see your silicon die & Au bond wires soldered onto the PCB'
                : 'Siyah paket kapağını şeffaflaştırıp PCB üzerindeki silisyum zarı ve altın telleri görün'
            }
          >
            <Eye className="w-3 h-3" />
            <span>{lang === 'en' ? 'X-Ray Die' : 'X-Ray Zar'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleShowLabels}
            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border flex items-center gap-1 transition ${
              showLabels
                ? 'bg-sky-600/25 border-sky-400 text-sky-200'
                : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>
              {showLabels
                ? lang === 'en'
                  ? 'Labels: ON'
                  : 'Etiket: AÇIK'
                : lang === 'en'
                ? 'Labels: OFF'
                : 'Etiket: KAPALI'}
            </span>
          </button>
        </div>
      </div>

      {/* Main Interactive FR-4 Evaluation PCB Canvas (always fits 100% cleanly without vertical clipping!) */}
      <div className="flex-1 min-h-0 overflow-hidden p-3 flex items-center justify-center bg-[radial-gradient(circle_at_center,#0f172a_0%,#020617_100%)]">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-full max-w-full max-h-full drop-shadow-[0_24px_55px_rgba(0,0,0,0.85)] select-none"
        >
          <defs>
            {/* Subtle FR-4 woven fiberglass / ground pour hatch */}
            <pattern id="fr4Weave" width="12" height="12" patternUnits="userSpaceOnUse">
              <path d="M 12 0 L 0 0 0 12" fill="none" stroke="rgba(255,255,255,0.035)" strokeWidth="0.7" />
            </pattern>
            <linearGradient id="goldEnig" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fde047" />
              <stop offset="50%" stopColor="#eab308" />
              <stop offset="100%" stopColor="#ca8a04" />
            </linearGradient>
            <linearGradient id="tinLead" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e2e8f0" />
              <stop offset="100%" stopColor="#94a3b8" />
            </linearGradient>
            <linearGradient id="epoxyBody" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#262c38" />
              <stop offset="100%" stopColor="#0f131b" />
            </linearGradient>
            <radialGradient id="ledGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#4ade80" stopOpacity="0.95" />
              <stop offset="60%" stopColor="#22c55e" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Outer Desk Drop Shadow + PCB Substrate Bevel (1.6mm FR-4 Edge) */}
          <rect x={BX + 4} y={BY + 8} width={BW} height={BH} rx={22} fill="rgba(0,0,0,0.55)" />
          <rect
            x={BX}
            y={BY}
            width={BW}
            height={BH}
            rx={20}
            fill={theme.boardBg}
            stroke={theme.boardEdge}
            strokeWidth={3.5}
          />
          {/* Inner Ground-Plane Copper Pour Zone */}
          <rect
            x={BX + 14}
            y={BY + 14}
            width={BW - 28}
            height={BH - 28}
            rx={14}
            fill={theme.pourBg}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1}
          />
          <rect x={BX + 14} y={BY + 14} width={BW - 28} height={BH - 28} rx={14} fill="url(#fr4Weave)" />

          {/* 4 Corner M3 Gold-Plated Mounting Holes */}
          {[
            [BX + 26, BY + 26],
            [BX + BW - 26, BY + 26],
            [BX + 26, BY + BH - 26],
            [BX + BW - 26, BY + BH - 26],
          ].map(([mx, my], idx) => (
            <g key={`mh-${idx}`}>
              <circle cx={mx} cy={my} r={14} fill="url(#goldEnig)" stroke="#854d0e" strokeWidth={1.2} />
              <circle cx={mx} cy={my} r={8.5} fill="#020617" stroke="#475569" strokeWidth={1} />
              {/* Stitching GND vias around mounting pad */}
              {[0, 90, 180, 270].map((ang) => {
                const rad = (ang * Math.PI) / 180;
                return (
                  <circle
                    key={ang}
                    cx={mx + Math.cos(rad) * 11.2}
                    cy={my + Math.sin(rad) * 11.2}
                    r={1.1}
                    fill="#0f172a"
                  />
                );
              })}
            </g>
          ))}

          {/* Top Silkscreen Board Header & Engineering Legend */}
          {showLabels && (
            <g fontFamily="monospace">
              <text x={BX + 58} y={BY + 33} fill="rgba(248,250,252,0.92)" fontSize="13" fontWeight="bold">
                VLSI STUDIO EVB · {cellName}
              </text>
              <text x={BX + 58} y={BY + 48} fill="rgba(203,213,225,0.75)" fontSize="9.5">
                {tech.name} · {pkg.name} ({pkg.jedecCode}) · {mosfetCount} MOS · 4-LAYER FR-4 ENIG
              </text>
              <text x={BX + BW - 58} y={BY + 34} textAnchor="end" fill="rgba(253,224,71,0.9)" fontSize="10" fontWeight="bold">
                VDD = {vddVoltage.toFixed(1)}V · REV {APP_VERSION}
              </text>
              <text x={BX + 58} y={BY + BH - 18} fill="rgba(226,232,240,0.65)" fontSize="9">
                75.0 × 54.0 mm · 1.6mm FR-4 · 1oz Cu · CLICK ANY HEADER PIN OR TRACE TO PROBE / TOGGLE INPUTS
              </text>
            </g>
          )}

          {/* USB-C / 5V->VDD LDO Power Entry Section (Top-Center-Left) */}
          <g transform={`translate(${CX - 165}, ${BY + 62})`}>
            {/* USB-C Metallic Receptacle */}
            <rect x={0} y={0} width={52} height={26} rx={4} fill="#94a3b8" stroke="#e2e8f0" strokeWidth={1.4} />
            <rect x={6} y={4} width={40} height={18} rx={3} fill="#334155" />
            <rect x={12} y={10} width={28} height={6} rx={2} fill="#0f172a" />
            {showLabels && (
              <text x={26} y={37} textAnchor="middle" fill="#f8fafc" fontSize="8.5" fontFamily="monospace" fontWeight="bold">
                J_USB 5V
              </text>
            )}
            {/* SOT-23-5 LDO Regulator U2 (5V -> VDD) */}
            <path d="M 52 13 L 76 13" stroke="#f59e0b" strokeWidth={3} />
            <rect x={76} y={2} width={26} height={22} rx={2} fill="#1e293b" stroke="#94a3b8" strokeWidth={1} />
            {[5, 13, 21].map((py) => (
              <rect key={`ldol-${py}`} x={72} y={py - 1.5} width={4} height={3} fill="url(#goldEnig)" />
            ))}
            {[7, 19].map((py) => (
              <rect key={`ldor-${py}`} x={102} y={py - 1.5} width={4} height={3} fill="url(#goldEnig)" />
            ))}
            {showLabels && (
              <text x={89} y={36} textAnchor="middle" fill="#fde047" fontSize="8" fontFamily="monospace">
                U2 LDO {vddVoltage.toFixed(1)}V
              </text>
            )}
            {/* Copper power bus feeding decoupling caps + Power LED */}
            <path d="M 106 13 L 154 13" stroke="#f59e0b" strokeWidth={2.6} />
            {/* Glowing Green SMD Power LED D1 */}
            <circle cx={154} cy={13} r={14} fill="url(#ledGlow)" />
            <rect x={147} y={8} width={14} height={10} rx={2} fill="#14532d" stroke="#86efac" strokeWidth={1.2} />
            <circle cx={154} cy={13} r={3.5} fill="#4ade80" />
            {showLabels && (
              <text x={154} y={36} textAnchor="middle" fill="#86efac" fontSize="8" fontFamily="monospace" fontWeight="bold">
                D1 PWR
              </text>
            )}
          </g>

          {/* On-Board SMD 0603 Decoupling Capacitors (C1 100nF, C2 10uF) Right Above & Below U1 */}
          {[
            { x: CX + 48, y: BY + 72, ref: 'C1 100nF', capColor: '#a16207' },
            { x: CX + 114, y: BY + 72, ref: 'C2 10µF', capColor: '#92400e' },
            { x: CX - 78, y: BY + BH - 68, ref: 'C3 100nF', capColor: '#a16207' },
            { x: CX + 44, y: BY + BH - 68, ref: 'R1 10kΩ', capColor: '#1e293b' },
          ].map((smd) => (
            <g key={smd.ref} transform={`translate(${smd.x}, ${smd.y})`}>
              {/* ENIG SMD Pads */}
              <rect x={-16} y={-8} width={9} height={16} rx={1.5} fill="url(#goldEnig)" />
              <rect x={7} y={-8} width={9} height={16} rx={1.5} fill="url(#goldEnig)" />
              {/* Ceramic Body */}
              <rect x={-9} y={-6.5} width={18} height={13} rx={1.5} fill={smd.capColor} stroke="#cbd5e1" strokeWidth={0.8} />
              {/* Thermal GND & VDD Via */}
              <circle cx={-23} cy={0} r={3.2} fill="url(#goldEnig)" />
              <circle cx={-23} cy={0} r={1.4} fill="#020617" />
              <circle cx={23} cy={0} r={3.2} fill="url(#goldEnig)" />
              <circle cx={23} cy={0} r={1.4} fill="#020617" />
              {showLabels && (
                <text x={0} y={18} textAnchor="middle" fill="#e2e8f0" fontSize="8" fontFamily="monospace">
                  {smd.ref}
                </text>
              )}
            </g>
          ))}

          {/* ==================== ROUTED COPPER TRACES TO LEFT J1 & RIGHT J2 HEADERS ==================== */}
          {leftHeaderPins.map((item, idx) => {
            const hy = BY + 118 + idx * 34;
            const hx = BX + 44;
            const isSel = selectedPin === item.pin.pinNumber;
            const col = roleTraceColor(item.pin, isSel);
            const pathD = buildCopperTrace(item.padX, item.padY, hx + 16, hy, item.pin.side, idx, true);
            return (
              <g
                key={`tr-l-${item.pin.pinNumber}`}
                onClick={() => onSelectPin(isSel ? null : item.pin.pinNumber)}
                className="cursor-pointer"
              >
                <path
                  d={pathD}
                  fill="none"
                  stroke={col}
                  strokeWidth={isSel ? 4.2 : item.pin.role === 'VDD' || item.pin.role === 'GND' ? 3.2 : 2.3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={isSel ? 1 : 0.88}
                />
                {/* Gold via transition near header */}
                <circle cx={hx + 22} cy={hy} r={2.8} fill="url(#goldEnig)" />
                <circle cx={hx + 22} cy={hy} r={1.1} fill="#020617" />
              </g>
            );
          })}

          {rightHeaderPins.map((item, idx) => {
            const hy = BY + 118 + idx * 34;
            const hx = BX + BW - 44;
            const isSel = selectedPin === item.pin.pinNumber;
            const col = roleTraceColor(item.pin, isSel);
            const pathD = buildCopperTrace(item.padX, item.padY, hx - 16, hy, item.pin.side, idx, false);
            return (
              <g
                key={`tr-r-${item.pin.pinNumber}`}
                onClick={() => onSelectPin(isSel ? null : item.pin.pinNumber)}
                className="cursor-pointer"
              >
                <path
                  d={pathD}
                  fill="none"
                  stroke={col}
                  strokeWidth={isSel ? 4.2 : 2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={isSel ? 1 : 0.9}
                />
                <circle cx={hx - 22} cy={hy} r={2.8} fill="url(#goldEnig)" />
                <circle cx={hx - 22} cy={hy} r={1.1} fill="#020617" />
              </g>
            );
          })}

          {/* Gold Edge-Launch SMA / Oscilloscope Coax Connector (Top-Right Open Bay, wired to Primary Output!) */}
          {primaryOutPin && (
            <g
              transform={`translate(${BX + BW - 22}, ${BY + 56})`}
              onClick={() => onSelectPin(primaryOutPin.pin.pinNumber)}
              className="cursor-pointer"
            >
              {/* 50-Ohm Coplanar Trace from right header top pin to SMA center pin */}
              <path
                d={`M -22 62 L -22 14 L 4 14`}
                fill="none"
                stroke="#e879f9"
                strokeWidth={3}
                strokeDasharray="4 2"
              />
              {/* SMA Brass Launch Body + Threaded Barrel */}
              <rect x={0} y={0} width={28} height={28} rx={2} fill="url(#goldEnig)" stroke="#854d0e" strokeWidth={1.2} />
              <rect x={28} y={5} width={16} height={18} rx={2} fill="#ca8a04" stroke="#fde047" strokeWidth={1} />
              {[31, 35, 39].map((tx) => (
                <line key={tx} x1={tx} y1={5} x2={tx} y2={23} stroke="#713f12" strokeWidth={1.2} />
              ))}
              <circle cx={14} cy={14} r={4.5} fill="#fef08a" stroke="#713f12" strokeWidth={1} />
              {showLabels && (
                <text x={-30} y={18} textAnchor="end" fill="#f0abfc" fontSize="9" fontFamily="monospace" fontWeight="bold">
                  J_SMA 50Ω ({primaryOutPin.pin.name})
                </text>
              )}
            </g>
          )}

          {/* ==================== LEFT 2.54mm PIN HEADER (J1 — INPUTS & POWER) ==================== */}
          <g>
            <rect
              x={BX + 30}
              y={BY + 100}
              width={28}
              height={Math.max(60, leftHeaderPins.length * 34 + 10)}
              rx={4}
              fill="#0f172a"
              stroke="#475569"
              strokeWidth={1.5}
            />
            {showLabels && (
              <text x={BX + 44} y={BY + 92} textAnchor="middle" fill="#f8fafc" fontSize="9.5" fontFamily="monospace" fontWeight="bold">
                J1 IN/PWR
              </text>
            )}
            {leftHeaderPins.map((item, idx) => {
              const hy = BY + 118 + idx * 34;
              const hx = BX + 44;
              const isSel = selectedPin === item.pin.pinNumber;
              const isInput = item.pin.role === 'INPUT';
              const isHigh = isInput
                ? Boolean(simInputMap?.[item.pin.name])
                : item.pin.voltage > vddVoltage * 0.5;
              const col = roleTraceColor(item.pin, isSel);
              return (
                <g
                  key={`j1-${item.pin.pinNumber}`}
                  onClick={() => {
                    onSelectPin(item.pin.pinNumber);
                    if (isInput && onToggleSimInput) onToggleSimInput(item.pin.name);
                  }}
                  className="cursor-pointer"
                >
                  {/* Gold Through-Hole Header Pad + Square Gold Pin */}
                  <circle
                    cx={hx}
                    cy={hy}
                    r={9.5}
                    fill="url(#goldEnig)"
                    stroke={isSel ? '#ffffff' : '#713f12'}
                    strokeWidth={isSel ? 2.2 : 1.2}
                  />
                  <rect x={hx - 3.5} y={hy - 3.5} width={7} height={7} fill="#fef08a" stroke="#854d0e" strokeWidth={0.8} />

                  {/* External Silkscreen / Live Pin Tag to Left of Board Edge */}
                  {showLabels && (
                    <g>
                      <rect
                        x={4}
                        y={hy - 10}
                        width={76}
                        height={20}
                        rx={4}
                        fill={isSel ? '#422006' : '#0f172a'}
                        stroke={col}
                        strokeWidth={isSel ? 1.8 : 1.2}
                      />
                      <text
                        x={10}
                        y={hy + 3.5}
                        fill="#f8fafc"
                        fontSize="9"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {item.pin.name.length > 6 ? item.pin.name.slice(0, 6) : item.pin.name}
                      </text>
                      <text
                        x={75}
                        y={hy + 3.5}
                        textAnchor="end"
                        fill={isHigh ? '#4ade80' : '#38bdf8'}
                        fontSize="8.2"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {isInput ? (isHigh ? '1' : '0') : `${item.pin.voltage.toFixed(1)}V`}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* ==================== RIGHT 2.54mm PIN HEADER (J2 — OUTPUTS & PROBES) ==================== */}
          <g>
            <rect
              x={BX + BW - 58}
              y={BY + 100}
              width={28}
              height={Math.max(60, rightHeaderPins.length * 34 + 10)}
              rx={4}
              fill="#0f172a"
              stroke="#475569"
              strokeWidth={1.5}
            />
            {showLabels && (
              <text x={BX + BW - 44} y={BY + 92} textAnchor="middle" fill="#f8fafc" fontSize="9.5" fontFamily="monospace" fontWeight="bold">
                J2 OUT
              </text>
            )}
            {rightHeaderPins.map((item, idx) => {
              const hy = BY + 118 + idx * 34;
              const hx = BX + BW - 44;
              const isSel = selectedPin === item.pin.pinNumber;
              const isHigh = item.pin.voltage > vddVoltage * 0.5;
              const col = roleTraceColor(item.pin, isSel);
              return (
                <g
                  key={`j2-${item.pin.pinNumber}`}
                  onClick={() => onSelectPin(isSel ? null : item.pin.pinNumber)}
                  className="cursor-pointer"
                >
                  {/* Mini Status LED next to each output pin! */}
                  <circle
                    cx={hx - 32}
                    cy={hy}
                    r={4}
                    fill={isHigh ? '#34d399' : '#1e293b'}
                    stroke={isHigh ? '#a7f3d0' : '#475569'}
                    strokeWidth={1}
                  />
                  {/* Gold Through-Hole Header Pad + Square Gold Pin */}
                  <circle
                    cx={hx}
                    cy={hy}
                    r={9.5}
                    fill="url(#goldEnig)"
                    stroke={isSel ? '#ffffff' : '#713f12'}
                    strokeWidth={isSel ? 2.2 : 1.2}
                  />
                  <rect x={hx - 3.5} y={hy - 3.5} width={7} height={7} fill="#fef08a" stroke="#854d0e" strokeWidth={0.8} />

                  {showLabels && (
                    <g>
                      <rect
                        x={W - 80}
                        y={hy - 10}
                        width={76}
                        height={20}
                        rx={4}
                        fill={isSel ? '#422006' : '#0f172a'}
                        stroke={col}
                        strokeWidth={isSel ? 1.8 : 1.2}
                      />
                      <text
                        x={W - 74}
                        y={hy + 3.5}
                        fill="#f8fafc"
                        fontSize="9"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {item.pin.name.length > 5 ? item.pin.name.slice(0, 5) : item.pin.name}
                      </text>
                      <text
                        x={W - 9}
                        y={hy + 3.5}
                        textAnchor="end"
                        fill={isHigh ? '#34d399' : '#38bdf8'}
                        fontSize="8"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {item.pin.voltage.toFixed(1)}V
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* ==================== CENTER MOUNTED JEDEC IC PACKAGE (U1) ==================== */}
          {/* White Silkscreen Courtyard Outline */}
          <rect
            x={pkgRect.x - 22}
            y={pkgRect.y - 22}
            width={pkgRect.w + 44}
            height={pkgRect.h + 44}
            rx={6}
            fill="none"
            stroke="rgba(248,250,252,0.45)"
            strokeWidth={1.2}
            strokeDasharray="6 3"
          />
          {showLabels && (
            <text
              x={pkgRect.x - 20}
              y={pkgRect.y - 28}
              fill="#f8fafc"
              fontSize="10"
              fontFamily="monospace"
              fontWeight="bold"
            >
              U1 · {pkg.id}
            </text>
          )}

          {/* SMD ENIG Pads & Tin-Plated Package Leads for EVERY Pin of U1 */}
          {pcbPads.map((item) => {
            const isSel = selectedPin === item.pin.pinNumber;
            const isActive = item.pin.role !== 'NC';
            return (
              <g
                key={`pad-${item.pin.pinNumber}`}
                onClick={() => onSelectPin(isSel ? null : item.pin.pinNumber)}
                className="cursor-pointer"
              >
                {/* Gold ENIG PCB Landing Pad */}
                {pkg.family === 'dip' ? (
                  <g>
                    <circle
                      cx={item.padX}
                      cy={item.padY}
                      r={6.5}
                      fill={isSel ? '#fde047' : 'url(#goldEnig)'}
                      stroke={isSel ? '#ffffff' : '#854d0e'}
                      strokeWidth={isSel ? 1.8 : 1}
                    />
                    <circle cx={item.padX} cy={item.padY} r={2.6} fill="#cbd5e1" />
                  </g>
                ) : item.isVerticalLead ? (
                  <rect
                    x={item.padX - 3.5}
                    y={Math.min(item.padY, item.leadEndY) - 4}
                    width={7}
                    height={Math.abs(item.padY - item.leadEndY) + 8}
                    rx={1.5}
                    fill={isSel ? '#fde047' : 'url(#goldEnig)'}
                    stroke={isSel ? '#ffffff' : '#854d0e'}
                    strokeWidth={0.8}
                  />
                ) : (
                  <rect
                    x={Math.min(item.padX, item.leadEndX) - 4}
                    y={item.padY - 3.5}
                    width={Math.abs(item.padX - item.leadEndX) + 8}
                    height={7}
                    rx={1.5}
                    fill={isSel ? '#fde047' : 'url(#goldEnig)'}
                    stroke={isSel ? '#ffffff' : '#854d0e'}
                    strokeWidth={0.8}
                  />
                )}

                {/* Tin-Plated Gull-Wing Lead Foot (SOIC / TQFP) */}
                {(pkg.family === 'soic' || pkg.family === 'tqfp') && (
                  <line
                    x1={item.leadEndX}
                    y1={item.leadEndY}
                    x2={item.padX}
                    y2={item.padY}
                    stroke={isSel ? '#ffffff' : isActive ? '#e2e8f0' : '#94a3b8'}
                    strokeWidth={3.2}
                    strokeLinecap="round"
                  />
                )}
              </g>
            );
          })}

          {/* Matte Black Epoxy IC Package Body */}
          <rect
            x={pkgRect.x}
            y={pkgRect.y}
            width={pkgRect.w}
            height={pkgRect.h}
            rx={pkg.family === 'dip' ? 4 : 8}
            fill="url(#epoxyBody)"
            stroke="#475569"
            strokeWidth={2}
          />
          {/* Pin 1 Orientation Dimple / DIP Notch */}
          {pkg.family === 'dip' ? (
            <path
              d={`M ${pkgRect.x} ${CY - 12} A 12 12 0 0 1 ${pkgRect.x} ${CY + 12}`}
              fill="#020617"
              stroke="#64748b"
              strokeWidth={1.4}
            />
          ) : (
            <circle cx={pkgRect.x + 14} cy={pkgRect.y + 14} r={4.5} fill="#cbd5e1" opacity={0.85} />
          )}

          {/* Optional X-Ray Cutaway Window Showing Real Silicon Die + Gold Bond Wires INSIDE U1! */}
          {showXrayDie ? (
            <g>
              {/* Die Attach Copper Paddle */}
              <rect
                x={CX - pkgRect.w * 0.34}
                y={CY - pkgRect.h * 0.34}
                width={pkgRect.w * 0.68}
                height={pkgRect.h * 0.68}
                rx={4}
                fill="#1e293b"
                stroke="#d97706"
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
              {/* Gold Bond Wires from Package Leads -> Silicon Die */}
              {pcbPads.map((item) => {
                const dieW = pkgRect.w * 0.46;
                const dieH = pkgRect.h * 0.46;
                const dx = Math.max(CX - dieW / 2 + 4, Math.min(CX + dieW / 2 - 4, item.leadEndX));
                const dy = Math.max(CY - dieH / 2 + 4, Math.min(CY + dieH / 2 - 4, item.leadEndY));
                const isSel = selectedPin === item.pin.pinNumber;
                return (
                  <line
                    key={`xray-bw-${item.pin.pinNumber}`}
                    x1={item.leadEndX}
                    y1={item.leadEndY}
                    x2={dx}
                    y2={dy}
                    stroke={isSel ? '#ffffff' : item.pin.role === 'NC' ? 'rgba(250,204,21,0.22)' : '#fbbf24'}
                    strokeWidth={isSel ? 1.8 : 0.9}
                  />
                );
              })}
              {/* Crystalline Silicon Die Cavity */}
              <rect
                x={CX - pkgRect.w * 0.24}
                y={CY - pkgRect.h * 0.24}
                width={pkgRect.w * 0.48}
                height={pkgRect.h * 0.48}
                rx={2}
                fill="#0b132b"
                stroke="#38bdf8"
                strokeWidth={1.6}
              />
              {/* Miniature Stylized CMOS Core Metal Stripes Inside Die */}
              <rect
                x={CX - pkgRect.w * 0.16}
                y={CY - pkgRect.h * 0.15}
                width={pkgRect.w * 0.32}
                height={pkgRect.h * 0.3}
                fill="rgba(56,189,248,0.16)"
                stroke="#34d399"
                strokeWidth={0.9}
              />
              <text
                x={CX}
                y={CY - 2}
                textAnchor="middle"
                fill="#e0f2fe"
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="bold"
              >
                DIE
              </text>
              <text
                x={CX}
                y={CY + 9}
                textAnchor="middle"
                fill="#fde047"
                fontSize="7.2"
                fontFamily="monospace"
              >
                {mosfetCount} MOS
              </text>
            </g>
          ) : (
            /* Solid Matte Epoxy Laser-Etched IC Marking */
            <g fontFamily="monospace" textAnchor="middle">
              <text x={CX} y={CY - 12} fill="#e2e8f0" fontSize="11" fontWeight="bold">
                VLSI STUDIO
              </text>
              <text x={CX} y={CY + 4} fill="#fbbf24" fontSize="9.5" fontWeight="bold">
                {cellName.length > 16 ? cellName.slice(0, 16) : cellName}
              </text>
              <text x={CX} y={CY + 18} fill="#94a3b8" fontSize="8.2">
                {pkg.id} · {tech.id.toUpperCase()}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Bottom Quick Educational Legend Bar */}
      <div className="px-4 py-2 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-3 flex-wrap text-[11px] text-slate-300 shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
            <Cpu className="w-3.5 h-3.5" />
            <span>
              {lang === 'en'
                ? 'Full Hardware Stack: Transistors → Silicon Die → Gold Wirebonds → JEDEC Package → 4-Layer FR-4 PCB'
                : 'Tam Donanım Zinciri: Transistör → Silisyum Zar → Altın Tel → JEDEC Paket → 4-Katmanlı FR-4 PCB'}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-2 text-[10.5px] text-amber-300">
          <Zap className="w-3.5 h-3.5" />
          <span>
            {lang === 'en'
              ? 'Tip: Click any J1 input header pin on the left edge to toggle live logic (0/1) and watch the J2 output LEDs!'
              : 'İpucu: Sol kenardaki J1 giriş pinlerine tıklayarak canlı lojik (0/1) değiştirip sağdaki J2 çıkış LED’lerini izleyin!'}
          </span>
        </div>
      </div>
    </div>
  );
};
