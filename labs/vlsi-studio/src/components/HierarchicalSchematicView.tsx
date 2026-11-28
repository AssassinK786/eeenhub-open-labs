import React from 'react';
import { ExtractedMosfet, Language } from '../types/vlsi';
import { GateRecognitionResult, RecognizedGate } from '../engine/gateRecognizer';
import { SimResult } from '../engine/quickSim';

interface HierarchicalSchematicViewProps {
  lang: Language;
  cellName: string;
  recognition: GateRecognitionResult;
  mosfets: ExtractedMosfet[];
  simResult?: SimResult;
  vddVoltage: number;
  showLiveVoltages: boolean;
  highlightedNetName: string | null;
  highlightedMosfetId: string | null;
  onClickNetName: (netName: string) => void;
  onClickMosfetId: (mosfetId: string) => void;
  zoom: number;
  svgRef?: React.RefObject<SVGSVGElement>;
}

/** Format a live net logic color based on DC simulation voltage */
function netLiveColor(
  netName: string,
  simResult: SimResult | undefined,
  vddVoltage: number,
  showLiveVoltages: boolean,
  highlightedNetName: string | null
): { stroke: string; text: string; bit: '1' | '0' | '?' } {
  const isHi = highlightedNetName === netName;
  const v = simResult?.nodeVoltages[netName];
  let bit: '1' | '0' | '?' = '?';
  if (v !== undefined) {
    if (v > vddVoltage * 0.65) bit = '1';
    else if (v < vddVoltage * 0.35) bit = '0';
  }
  if (isHi) return { stroke: '#fde047', text: '#fef08a', bit };
  if (!showLiveVoltages || v === undefined) {
    return { stroke: '#38bdf8', text: '#bae6fd', bit };
  }
  if (bit === '1') return { stroke: '#34d399', text: '#a7f3d0', bit };
  if (bit === '0') return { stroke: '#60a5fa', text: '#bfdbfe', bit };
  return { stroke: '#f59e0b', text: '#fde68a', bit };
}

function readBusInt(
  names: string[],
  simResult: SimResult | undefined,
  vdd: number
): { val: number | null; bitsStr: string } {
  let acc = 0;
  let valid = true;
  const chars: string[] = [];
  for (let i = names.length - 1; i >= 0; i--) {
    const v = simResult?.nodeVoltages[names[i]];
    if (v === undefined) {
      valid = false;
      chars.push('?');
    } else if (v > vdd * 0.65) {
      acc |= 1 << i;
      chars.push('1');
    } else if (v < vdd * 0.35) {
      chars.push('0');
    } else {
      valid = false;
      chars.push('X');
    }
  }
  return { val: valid ? acc : null, bitsStr: chars.join('') };
}

/**
 * 1. Architectural Block Diagram View for Large Chips:
 *    - ALU4_RISC_CORE (4-Bit Ripple-Carry RISC ALU + Live Binary Math Readout!)
 *    - SOC_PAD_RING_CHIP (16-Pad Perimeter Pad-Ring + ESD Clamps + 2-Bit RISC ALU + CLK_BUF!)
 *    - CMOS_RING_OSC_3STG (3-Stage Ring Oscillator Feedback Loop!)
 */
export const ArchitecturalBlockSchematic: React.FC<HierarchicalSchematicViewProps> = ({
  lang,
  recognition,
  simResult,
  vddVoltage,
  showLiveVoltages,
  highlightedNetName,
  onClickNetName,
  zoom,
  svgRef,
}) => {
  const { archKind, gates } = recognition;

  const nc = (net: string) =>
    netLiveColor(net, simResult, vddVoltage, showLiveVoltages, highlightedNetName);

  // ---------------- A. 4-BIT RISC CPU ALU CORE ARCHITECTURE ----------------
  if (archKind === 'alu4_risc') {
    const aBus = readBusInt(['A0', 'A1', 'A2', 'A3'], simResult, vddVoltage);
    const bBus = readBusInt(['B0', 'B1', 'B2', 'B3'], simResult, vddVoltage);
    const yBus = readBusInt(['Y0', 'Y1', 'Y2', 'Y3'], simResult, vddVoltage);
    const opBus = readBusInt(['OP0', 'OP1'], simResult, vddVoltage);
    const opNames = ['ADD', 'AND', 'OR', 'XOR'];
    const opLabel = opBus.val !== null ? `${opNames[opBus.val]} (${opBus.bitsStr})` : 'OP[1:0]';
    const coutBit = nc('COUT').bit;
    const zeroBit = nc('ZERO').bit;

    const W = 740;
    const H = 620;

    return (
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: `${Math.round(W * zoom)}px`, height: `${Math.round(H * zoom)}px` }}
        className="select-none shrink-0"
      >
        <rect x={0} y={0} width={W} height={H} fill="#070b14" rx={12} />

        {/* Live ALU Math Readout Banner */}
        <rect x={16} y={14} width={W - 32} height={46} rx={10} fill="#0f172a" stroke="#334155" strokeWidth={1.4} />
        <text x={30} y={33} fill="#38bdf8" fontSize="11.5" fontWeight="bold" fontFamily="monospace">
          4-BIT RISC CPU ALU CORE · 90 GATES · 338 MOSFETS (HIERARCHICAL)
        </text>
        <text x={30} y={50} fill="#a7f3d0" fontSize="11.5" fontWeight="bold" fontFamily="monospace">
          {`OP=${opLabel}  |  A=${aBus.bitsStr}${aBus.val !== null ? ` (${aBus.val})` : ''}  B=${bBus.bitsStr}${bBus.val !== null ? ` (${bBus.val})` : ''}  →  Y=${yBus.bitsStr}${yBus.val !== null ? ` (${yBus.val})` : ''}  COUT=${coutBit}  ZERO=${zeroBit}`}
        </text>

        {/* Opcode Bus Spine (OP0, OP1) entering from Left-Bottom into all 4 ALU Bit Slices */}
        {(['OP0', 'OP1'] as const).map((opNet, oi) => {
          const st = nc(opNet);
          const bx = 132 + oi * 22;
          return (
            <g key={opNet} onClick={() => onClickNetName(opNet)} className="cursor-pointer">
              <line x1={bx} y1={108} x2={bx} y2={528} stroke={st.stroke} strokeWidth={2} strokeDasharray="5 3" />
              <rect x={bx - 18} y={534} width={36} height={20} rx={5} fill="#0f172a" stroke={st.stroke} strokeWidth={1.5} />
              <text x={bx} y={547.5} textAnchor="middle" fill={st.text} fontSize="10" fontWeight="bold" fontFamily="monospace">
                {opNet}={st.bit}
              </text>
            </g>
          );
        })}

        {/* CIN entering top of Bit-Slice 0 */}
        {(() => {
          const cinSt = nc('CIN');
          return (
            <g onClick={() => onClickNetName('CIN')} className="cursor-pointer">
              <rect x={315} y={70} width={86} height={22} rx={6} fill="#0f172a" stroke={cinSt.stroke} strokeWidth={1.6} />
              <text x={358} y={84.5} textAnchor="middle" fill={cinSt.text} fontSize="10.5" fontWeight="bold" fontFamily="monospace">
                CIN = {cinSt.bit}
              </text>
              <line x1={358} y1={92} x2={358} y2={112} stroke={cinSt.stroke} strokeWidth={2.2} />
            </g>
          );
        })()}

        {/* 4 Stacked 1-Bit RISC ALU Bit-Slice Sub-Blocks (Bit 0 -> Bit 3) */}
        {[0, 1, 2, 3].map((bit) => {
          const yTop = 112 + bit * 96;
          const aNet = `A${bit}`;
          const bNet = `B${bit}`;
          const yNet = `Y${bit}`;
          const coutNext = bit < 3 ? `C${bit + 1}` : 'COUT';
          const aSt = nc(aNet);
          const bSt = nc(bNet);
          const ySt = nc(yNet);
          const cSt = nc(coutNext);

          return (
            <g key={`slice-${bit}`}>
              {/* Input A[bit] & B[bit] Port Flags */}
              <g onClick={() => onClickNetName(aNet)} className="cursor-pointer">
                <rect x={18} y={yTop + 12} width={72} height={22} rx={5} fill="#0c4a6e" stroke={aSt.stroke} strokeWidth={1.5} />
                <text x={54} y={yTop + 26.5} textAnchor="middle" fill={aSt.text} fontSize="10.5" fontWeight="bold" fontFamily="monospace">
                  {aNet} = {aSt.bit}
                </text>
                <line x1={90} y1={yTop + 23} x2={196} y2={yTop + 23} stroke={aSt.stroke} strokeWidth={2} />
              </g>
              <g onClick={() => onClickNetName(bNet)} className="cursor-pointer">
                <rect x={18} y={yTop + 42} width={72} height={22} rx={5} fill="#0c4a6e" stroke={bSt.stroke} strokeWidth={1.5} />
                <text x={54} y={yTop + 56.5} textAnchor="middle" fill={bSt.text} fontSize="10.5" fontWeight="bold" fontFamily="monospace">
                  {bNet} = {bSt.bit}
                </text>
                <line x1={90} y1={yTop + 53} x2={196} y2={yTop + 53} stroke={bSt.stroke} strokeWidth={2} />
              </g>

              {/* OP0/OP1 Taps into Bit-Slice */}
              <line x1={132} y1={yTop + 34} x2={196} y2={yTop + 34} stroke={nc('OP0').stroke} strokeWidth={1.4} />
              <circle cx={132} cy={yTop + 34} r={3} fill={nc('OP0').stroke} />
              <line x1={154} y1={yTop + 44} x2={196} y2={yTop + 44} stroke={nc('OP1').stroke} strokeWidth={1.4} />
              <circle cx={154} cy={yTop + 44} r={3} fill={nc('OP1').stroke} />

              {/* Bit-Slice Functional Block */}
              <rect
                x={196}
                y={yTop}
                width={324}
                height={74}
                rx={10}
                fill="#0f172a"
                stroke="#38bdf8"
                strokeWidth={1.8}
              />
              <text x={212} y={yTop + 21} fill="#f8fafc" fontSize="12" fontWeight="bold" fontFamily="monospace">
                ALU_SLICE_{bit}
              </text>
              <text x={506} y={yTop + 21} textAnchor="end" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                21 Gates · 80 MOS
              </text>

              {/* Internal Mini Sub-Block Pills inside each Bit-Slice */}
              {['FULL ADDER', 'AND', 'OR', 'XOR', '4:1 MUX'].map((blk, bi) => (
                <g key={blk}>
                  <rect
                    x={210 + bi * 60}
                    y={yTop + 32}
                    width={54}
                    height={28}
                    rx={5}
                    fill={bi === 4 ? '#1e1b4b' : '#1e293b'}
                    stroke={bi === 4 ? '#a78bfa' : '#475569'}
                    strokeWidth={1}
                  />
                  <text
                    x={237 + bi * 60}
                    y={yTop + 49}
                    textAnchor="middle"
                    fill={bi === 4 ? '#ddd6fe' : '#cbd5e1'}
                    fontSize="8.5"
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {blk === 'FULL ADDER' ? 'FA' : blk}
                  </text>
                </g>
              ))}

              {/* Ripple Carry Chain Arrow downwards */}
              <g onClick={() => onClickNetName(coutNext)} className="cursor-pointer">
                <line x1={358} y1={yTop + 74} x2={358} y2={yTop + 96} stroke={cSt.stroke} strokeWidth={2.4} />
                <text x={368} y={yTop + 89} fill={cSt.text} fontSize="9.5" fontWeight="bold" fontFamily="monospace">
                  {coutNext} ({cSt.bit})
                </text>
              </g>

              {/* Output Y[bit] Port Flag + Branch down to ZERO NOR Tree */}
              <g onClick={() => onClickNetName(yNet)} className="cursor-pointer">
                <line x1={520} y1={yTop + 37} x2={618} y2={yTop + 37} stroke={ySt.stroke} strokeWidth={2.4} />
                <rect x={618} y={yTop + 25} width={104} height={24} rx={6} fill="#1e1b4b" stroke={ySt.stroke} strokeWidth={1.8} />
                <text x={670} y={yTop + 40.5} textAnchor="middle" fill={ySt.text} fontSize="11" fontWeight="bold" fontFamily="monospace">
                  {yNet} = {ySt.bit}
                </text>
                {/* Tap to vertical ZERO Flag bus */}
                <circle cx={562 + bit * 11} cy={yTop + 37} r={3} fill={ySt.stroke} />
                <line x1={562 + bit * 11} y1={yTop + 37} x2={562 + bit * 11} y2={522} stroke={ySt.stroke} strokeWidth={1.3} strokeDasharray="3 3" />
              </g>
            </g>
          );
        })}

        {/* COUT Flag Output Box at Bottom of Carry Chain */}
        {(() => {
          const coutSt = nc('COUT');
          return (
            <g onClick={() => onClickNetName('COUT')} className="cursor-pointer">
              <rect x={306} y={498} width={104} height={26} rx={6} fill="#3b0764" stroke={coutSt.stroke} strokeWidth={1.8} />
              <text x={358} y={515} textAnchor="middle" fill={coutSt.text} fontSize="11" fontWeight="bold" fontFamily="monospace">
                COUT = {coutSt.bit}
              </text>
            </g>
          );
        })()}

        {/* ZERO Flag 4-Input NOR Detector Block */}
        {(() => {
          const zSt = nc('ZERO');
          return (
            <g onClick={() => onClickNetName('ZERO')} className="cursor-pointer">
              <rect x={542} y={522} width={180} height={54} rx={10} fill="#0f172a" stroke={zSt.stroke} strokeWidth={1.8} />
              <text x={632} y={543} textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="bold" fontFamily="monospace">
                ZERO FLAG (NOR4)
              </text>
              <text x={632} y={563} textAnchor="middle" fill={zSt.text} fontSize="11" fontWeight="bold" fontFamily="monospace">
                ~(Y3|Y2|Y1|Y0) = {zSt.bit}
              </text>
            </g>
          );
        })()}

        <text x={18} y={H - 12} fill="#64748b" fontSize="10" fontFamily="monospace">
          {lang === 'en'
            ? 'Click any signal bus to cross-probe on 2D silicon • Switch to "Gates (90)" above to inspect every NAND2/NOR2/INV.'
            : '2B silisyumda vurgulamak için herhangi bir hata tıklayın • Tüm kapılar için yukarıdan "Kapılar (90)" sekmesine geçin.'}
        </text>
      </svg>
    );
  }

  // ---------------- B. 16-PAD FULL-CHIP PAD-RING ASIC ARCHITECTURE ----------------
  if (archKind === 'soc_pad_ring') {
    const aBus = readBusInt(['A0', 'A1'], simResult, vddVoltage);
    const bBus = readBusInt(['B0', 'B1'], simResult, vddVoltage);
    const yBus = readBusInt(['Y0', 'Y1'], simResult, vddVoltage);
    const opBus = readBusInt(['OP0', 'OP1'], simResult, vddVoltage);
    const opNames = ['ADD', 'AND', 'OR', 'XOR'];
    const opLabel = opBus.val !== null ? `${opNames[opBus.val]}` : 'OP';

    const W = 780;
    const H = 610;
    const leftPads = ['A0', 'A1', 'B0', 'B1', 'OP0', 'OP1', 'CIN', 'CLK_IN'];
    const rightPads = ['Y0', 'Y1', 'COUT', 'ZERO', 'CLK_OUT'];

    return (
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: `${Math.round(W * zoom)}px`, height: `${Math.round(H * zoom)}px` }}
        className="select-none shrink-0"
      >
        <rect x={0} y={0} width={W} height={H} fill="#070b14" rx={12} />

        {/* Live Full-Chip Telemetry Banner */}
        <rect x={16} y={14} width={W - 32} height={46} rx={10} fill="#0f172a" stroke="#334155" strokeWidth={1.4} />
        <text x={30} y={33} fill="#38bdf8" fontSize="11.5" fontWeight="bold" fontFamily="monospace">
          SOC_PAD_RING_CHIP · 16 BOND PADS · DUAL-DIODE ESD · 47 GATES · 172 MOSFETS
        </text>
        <text x={30} y={50} fill="#a7f3d0" fontSize="11" fontWeight="bold" fontFamily="monospace">
          {`${opLabel}  A=${aBus.bitsStr}(${aBus.val ?? '?'})  B=${bBus.bitsStr}(${bBus.val ?? '?'})  →  Y=${yBus.bitsStr}(${yBus.val ?? '?'})  COUT=${nc('COUT').bit}  ZERO=${nc('ZERO').bit}  |  CLK: ${nc('CLK_IN').bit}→${nc('CLK_OUT').bit}`}
        </text>

        {/* Outer Die Pad-Ring Power Frame: VDD Ring (Red) + GND Ring (Blue) */}
        <rect x={24} y={76} width={W - 48} height={492} rx={14} fill="none" stroke="#ef4444" strokeWidth={2.2} strokeDasharray="8 4" />
        <text x={38} y={92} fill="#fca5a5" fontSize="9.5" fontWeight="bold" fontFamily="monospace">
          OUTER VDD POWER RING ({vddVoltage.toFixed(1)}V · M3)
        </text>
        <rect x={36} y={98} width={W - 72} height={458} rx={12} fill="none" stroke="#3b82f6" strokeWidth={1.8} strokeDasharray="6 4" />
        <text x={50} y={548} fill="#93c5fd" fontSize="9.5" fontWeight="bold" fontFamily="monospace">
          INNER GND POWER RING (0.0V · M2) · 4 CORNER STITCH CELLS
        </text>

        {/* Core Cavity Box */}
        <rect x={228} y={118} width={324} height={412} rx={12} fill="#0b1220" stroke="#38bdf8" strokeWidth={2} />
        <text x={390} y={139} textAnchor="middle" fill="#e0f2fe" fontSize="11.5" fontWeight="bold" fontFamily="monospace">
          SILICON CORE CAVITY (47 SREF CELLS)
        </text>

        {/* Internal Core Functional Blocks */}
        {[
          { y: 156, h: 86, title: 'ALU_BIT0 (21 Gates · 80 MOS)', sub: 'A0, B0, CIN, OP[1:0] → Y0, C1', accent: '#38bdf8' },
          { y: 262, h: 86, title: 'ALU_BIT1 (21 Gates · 80 MOS)', sub: 'A1, B1, C1, OP[1:0] → Y1, COUT', accent: '#38bdf8' },
          { y: 368, h: 66, title: 'OPCODE DECODER & ZERO NOR2', sub: 'OP0B=~OP0 · OP1B=~OP1 · ZERO=~(Y0|Y1)', accent: '#a78bfa' },
          { y: 452, h: 60, title: '2-STAGE CMOS CLOCK BUFFER', sub: 'CLK_IN → INV → INV → CLK_OUT', accent: '#34d399' },
        ].map((blk) => (
          <g key={blk.title}>
            <rect x={246} y={blk.y} width={288} height={blk.h} rx={9} fill="#0f172a" stroke={blk.accent} strokeWidth={1.6} />
            <text x={390} y={blk.y + 28} textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="bold" fontFamily="monospace">
              {blk.title}
            </text>
            <text x={390} y={blk.y + 48} textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
              {blk.sub}
            </text>
          </g>
        ))}

        {/* Carry C1 arrow between Bit0 and Bit1 */}
        <line x1={390} y1={242} x2={390} y2={262} stroke="#fbbf24" strokeWidth={2.2} />
        <text x={400} y={256} fill="#fde047" fontSize="9.5" fontWeight="bold" fontFamily="monospace">
          C1 (Carry)
        </text>

        {/* Left Input Bond Pads + ESD Clamp Symbols */}
        {leftPads.map((net, i) => {
          const py = 128 + i * 50;
          const st = nc(net);
          return (
            <g key={`lpad-${net}`} onClick={() => onClickNetName(net)} className="cursor-pointer">
              {/* Outer Bond Pad Square */}
              <rect x={48} y={py} width={76} height={28} rx={5} fill="#1e293b" stroke={st.stroke} strokeWidth={1.8} />
              <text x={86} y={py + 17.5} textAnchor="middle" fill={st.text} fontSize="10" fontWeight="bold" fontFamily="monospace">
                {net}={st.bit}
              </text>
              {/* Dual-Diode ESD Clamp Mini Badge */}
              <rect x={136} y={py + 4} width={44} height={20} rx={4} fill="#172554" stroke="#60a5fa" strokeWidth={1.2} />
              <text x={158} y={py + 17} textAnchor="middle" fill="#93c5fd" fontSize="8.5" fontWeight="bold" fontFamily="monospace">
                ESD
              </text>
              <line x1={124} y1={py + 14} x2={136} y2={py + 14} stroke={st.stroke} strokeWidth={1.8} />
              <line x1={180} y1={py + 14} x2={228} y2={py + 14} stroke={st.stroke} strokeWidth={1.8} />
            </g>
          );
        })}

        {/* Right Output Bond Pads + ESD Clamp Symbols */}
        {rightPads.map((net, i) => {
          const py = 166 + i * 74;
          const st = nc(net);
          return (
            <g key={`rpad-${net}`} onClick={() => onClickNetName(net)} className="cursor-pointer">
              <line x1={552} y1={py + 14} x2={600} y2={py + 14} stroke={st.stroke} strokeWidth={2} />
              <rect x={600} y={py + 4} width={44} height={20} rx={4} fill="#172554" stroke="#60a5fa" strokeWidth={1.2} />
              <text x={622} y={py + 17} textAnchor="middle" fill="#93c5fd" fontSize="8.5" fontWeight="bold" fontFamily="monospace">
                ESD
              </text>
              <line x1={644} y1={py + 14} x2={656} y2={py + 14} stroke={st.stroke} strokeWidth={2} />
              <rect x={656} y={py} width={76} height={28} rx={5} fill="#3b0764" stroke={st.stroke} strokeWidth={1.8} />
              <text x={694} y={py + 17.5} textAnchor="middle" fill={st.text} fontSize="10" fontWeight="bold" fontFamily="monospace">
                {net}={st.bit}
              </text>
            </g>
          );
        })}

        <text x={24} y={H - 12} fill="#64748b" fontSize="10" fontFamily="monospace">
          {lang === 'en'
            ? 'Click any pad/signal to highlight on 2D chip • Switch to "Gates (47)" above to inspect every individual logic gate.'
            : '2B çipte vurgulamak için herhangi bir pade tıklayın • Tüm kapılar için "Kapılar (47)" görünümüne geçin.'}
        </text>
      </svg>
    );
  }

  // ---------------- C. RING OSCILLATOR FEEDBACK LOOP ----------------
  const W = Math.max(460, 120 + gates.length * 145);
  const H = 260;
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: `${Math.round(W * zoom)}px`, height: `${Math.round(H * zoom)}px` }}
      className="select-none shrink-0"
    >
      <rect x={0} y={0} width={W} height={H} fill="#070b14" rx={12} />
      <text x={20} y={28} fill="#38bdf8" fontSize="12" fontWeight="bold" fontFamily="monospace">
        {gates.length}-STAGE CMOS RING OSCILLATOR (CLOSED FEEDBACK LOOP)
      </text>
      {/* Feedback Loop Overhead Wire */}
      <path
        d={`M ${80 + (gates.length - 1) * 145 + 72} 135 L ${80 + (gates.length - 1) * 145 + 98} 135 L ${80 + (gates.length - 1) * 145 + 98} 68 L 52 68 L 52 135 L 80 135`}
        fill="none"
        stroke="#e879f9"
        strokeWidth={2.2}
      />
      {gates.map((g, idx) => {
        const gx = 80 + idx * 145;
        const outSt = nc(g.output);
        return (
          <g key={g.id} onClick={() => onClickNetName(g.output)} className="cursor-pointer">
            {/* IEEE Inverter Triangle + Bubble */}
            <polygon
              points={`${gx},105 ${gx + 54},135 ${gx},165`}
              fill="#0f172a"
              stroke="#38bdf8"
              strokeWidth={2.2}
            />
            <circle cx={gx + 60} cy={135} r={6} fill="#070b14" stroke="#38bdf8" strokeWidth={2.2} />
            <text x={gx + 20} y={139} textAnchor="middle" fill="#e0f2fe" fontSize="10" fontWeight="bold" fontFamily="monospace">
              {g.id}
            </text>
            <text x={gx + 28} y={185} textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
              INV_X1
            </text>
            {idx < gates.length - 1 && (
              <line x1={gx + 66} y1={135} x2={gx + 145} y2={135} stroke={outSt.stroke} strokeWidth={2.2} />
            )}
            <text x={gx + 102} y={124} textAnchor="middle" fill={outSt.text} fontSize="10" fontWeight="bold" fontFamily="monospace">
              {g.output}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

/**
 * 2. Clean Zero-Overlap IEEE Gate-Level Schematic (INV / NAND2 / NOR2 Cards Organized by Logic Level!)
 *    Works on ANY multi-gate CMOS circuit (Ring Osc, RTL→GDS Full Adder, 4-Bit RISC ALU, 16-Pad ASIC)!
 */
export const GateLevelSchematic: React.FC<HierarchicalSchematicViewProps> = ({
  lang,
  cellName,
  recognition,
  simResult,
  vddVoltage,
  showLiveVoltages,
  highlightedNetName,
  onClickNetName,
  onClickMosfetId,
  zoom,
  svgRef,
}) => {
  const { gates } = recognition;
  const cols = gates.length <= 4 ? gates.length : gates.length <= 12 ? 3 : 4;
  const cardW = 196;
  const cardH = 92;
  const gapX = 18;
  const gapY = 16;
  const padX = 20;
  const padY = 54;

  const rowsCount = Math.max(1, Math.ceil(gates.length / cols));
  const W = Math.max(440, padX * 2 + cols * cardW + (cols - 1) * gapX);
  const H = padY + rowsCount * cardH + (rowsCount - 1) * gapY + 24;

  const drawIeeeGateBody = (g: RecognizedGate, x: number, y: number, stroke: string) => {
    if (g.kind === 'INV') {
      return (
        <g>
          <polygon
            points={`${x},${y - 16} ${x + 34},${y} ${x},${y + 16}`}
            fill="#0f172a"
            stroke={stroke}
            strokeWidth={2}
          />
          <circle cx={x + 39} cy={y} r={4.5} fill="#070b14" stroke={stroke} strokeWidth={2} />
        </g>
      );
    }
    if (g.kind === 'NAND2') {
      return (
        <g>
          <path
            d={`M ${x} ${y - 17} L ${x + 18} ${y - 17} A 17 17 0 0 1 ${x + 18} ${y + 17} L ${x} ${y + 17} Z`}
            fill="#0f172a"
            stroke={stroke}
            strokeWidth={2}
          />
          <circle cx={x + 40} cy={y} r={4.5} fill="#070b14" stroke={stroke} strokeWidth={2} />
        </g>
      );
    }
    // NOR2
    return (
      <g>
        <path
          d={`M ${x - 2} ${y - 17} Q ${x + 8} ${y} ${x - 2} ${y + 17} Q ${x + 22} ${y + 17} ${x + 35} ${y} Q ${x + 22} ${y - 17} ${x - 2} ${y - 17} Z`}
          fill="#0f172a"
          stroke={stroke}
          strokeWidth={2}
        />
        <circle cx={x + 40} cy={y} r={4.5} fill="#070b14" stroke={stroke} strokeWidth={2} />
      </g>
    );
  };

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: `${Math.round(W * zoom)}px`, height: `${Math.round(H * zoom)}px` }}
      className="select-none shrink-0"
    >
      <rect x={0} y={0} width={W} height={H} fill="#070b14" rx={12} />
      <text x={padX} y={24} fill="#38bdf8" fontSize="12" fontWeight="bold" fontFamily="monospace">
        {cellName} — {lang === 'en' ? `EXTRACTED IEEE GATE-LEVEL VIEW (${gates.length} GATES)` : `ÖZÜTLENEN IEEE KAPI SEVİYESİ (${gates.length} KAPI)`}
      </text>
      <text x={padX} y={40} fill="#64748b" fontSize="9.5" fontFamily="monospace">
        {lang === 'en'
          ? 'Sorted by logic depth (L0 → out) • Click any pin or gate to cross-probe on the silicon layout'
          : 'Mantık derinliğine göre sıralı (L0 → çıkış) • Silisyumda vurgulamak için herhangi bir kapı/pine tıklayın'}
      </text>

      {gates.map((g, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = padX + col * (cardW + gapX);
        const cy = padY + row * (cardH + gapY);
        const outSt = netLiveColor(g.output, simResult, vddVoltage, showLiveVoltages, highlightedNetName);
        const isHiOut = highlightedNetName === g.output;
        const symX = cx + 74;
        const symY = cy + 52;

        return (
          <g key={g.id}>
            <rect
              x={cx}
              y={cy}
              width={cardW}
              height={cardH}
              rx={9}
              fill="#0f172a"
              stroke={isHiOut ? '#fde047' : '#1e293b'}
              strokeWidth={isHiOut ? 2 : 1.3}
            />
            {/* Top Header Strip */}
            <text x={cx + 10} y={cy + 16} fill="#94a3b8" fontSize="9.5" fontWeight="bold" fontFamily="monospace">
              {g.id} · {g.kind}
            </text>
            <text x={cx + cardW - 10} y={cy + 16} textAnchor="end" fill="#64748b" fontSize="9" fontFamily="monospace">
              L{g.level} · {g.mosfets.length}M
            </text>

            {/* Input Net Pins */}
            {g.inputs.map((inp, ii) => {
              const iy = g.inputs.length === 1 ? symY : symY + (ii === 0 ? -10 : 10);
              const inSt = netLiveColor(inp, simResult, vddVoltage, showLiveVoltages, highlightedNetName);
              const shortIn = inp.length > 7 ? inp.slice(0, 7) : inp;
              return (
                <g key={`${g.id}-in-${ii}`} onClick={() => onClickNetName(inp)} className="cursor-pointer">
                  <line x1={cx + 56} y1={iy} x2={symX} y2={iy} stroke={inSt.stroke} strokeWidth={1.8} />
                  <rect x={cx + 6} y={iy - 8} width={50} height={16} rx={4} fill="#020617" stroke={inSt.stroke} strokeWidth={1.1} />
                  <text x={cx + 31} y={iy + 3} textAnchor="middle" fill={inSt.text} fontSize="8.5" fontWeight="bold" fontFamily="monospace">
                    {shortIn}
                  </text>
                </g>
              );
            })}

            {/* IEEE Gate Body (Click to cross-probe primary MOSFET of this gate!) */}
            <g
              onClick={() => {
                onClickNetName(g.output);
                if (g.mosfets[0]) onClickMosfetId(g.mosfets[0].id);
              }}
              className="cursor-pointer"
            >
              {drawIeeeGateBody(
                g,
                symX,
                symY,
                g.kind === 'INV' ? '#38bdf8' : g.kind === 'NAND2' ? '#34d399' : '#fb923c'
              )}
            </g>

            {/* Output Net Pin */}
            <g onClick={() => onClickNetName(g.output)} className="cursor-pointer">
              <line x1={symX + 45} y1={symY} x2={cx + 136} y2={symY} stroke={outSt.stroke} strokeWidth={2} />
              <rect x={cx + 136} y={symY - 9} width={54} height={18} rx={4} fill="#020617" stroke={outSt.stroke} strokeWidth={1.3} />
              <text x={cx + 163} y={symY + 3.5} textAnchor="middle" fill={outSt.text} fontSize="8.8" fontWeight="bold" fontFamily="monospace">
                {g.output.length > 7 ? g.output.slice(0, 7) : g.output}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
};

/**
 * 3. Clean Zero-Overlap Grouped Transistor-Level View for Large Chips (> 16 MOSFETs):
 *    Instead of crushing 169 PMOS into a 25,000px overlapping single row, renders each
 *    recognized CMOS gate (or unmatched MOSFET) as a crisp, self-contained transistor-level card
 *    with IEEE PMOS/NMOS symbols, live ON/OFF status, W/L sizing, and clickable cross-probing!
 */
export const GroupedTransistorSchematic: React.FC<HierarchicalSchematicViewProps> = ({
  lang,
  cellName,
  recognition,
  mosfets,
  simResult,
  vddVoltage,
  showLiveVoltages,
  highlightedNetName,
  highlightedMosfetId,
  onClickNetName,
  onClickMosfetId,
  zoom,
  svgRef,
}) => {
  const { gates, unmatchedMosfets } = recognition;

  const isOn = (m: ExtractedMosfet): boolean | null => {
    if (!showLiveVoltages || !simResult) return null;
    const vg = simResult.nodeVoltages[m.gateNet];
    const vs = simResult.nodeVoltages[m.sourceNet];
    const vd = simResult.nodeVoltages[m.drainNet];
    if (vg === undefined) return null;
    if (m.type === 'nmos') {
      const lowRail = Math.min(vs ?? 0, vd ?? 0);
      return vg - lowRail > vddVoltage * 0.35;
    }
    const highRail = Math.max(vs ?? vddVoltage, vd ?? vddVoltage);
    return highRail - vg > vddVoltage * 0.35;
  };

  // Draw a crisp compact IEEE MOSFET glyph centered at (mx, my)
  const renderMiniFet = (m: ExtractedMosfet, mx: number, my: number) => {
    const isP = m.type === 'pmos';
    const conducting = isOn(m);
    const isHi = highlightedMosfetId === m.id;
    const stroke = isHi
      ? '#fde047'
      : conducting === true
      ? '#34d399'
      : isP
      ? '#fb923c'
      : '#38bdf8';
    const gSt = netLiveColor(m.gateNet, simResult, vddVoltage, showLiveVoltages, highlightedNetName);
    const shortG = m.gateNet.length > 6 ? m.gateNet.slice(0, 6) : m.gateNet;

    return (
      <g
        key={m.id}
        onClick={(e) => {
          e.stopPropagation();
          onClickMosfetId(m.id);
        }}
        className="cursor-pointer"
      >
        <rect x={mx - 26} y={my - 20} width={52} height={40} fill="transparent" />
        {isHi && (
          <rect
            x={mx - 22}
            y={my - 18}
            width={44}
            height={36}
            rx={5}
            fill="rgba(250,204,21,0.12)"
            stroke="#fde047"
            strokeWidth={1.2}
          />
        )}
        {/* Top & bottom leads */}
        <line x1={mx} y1={my - 18} x2={mx} y2={my - 8} stroke={stroke} strokeWidth={1.6} />
        <line x1={mx} y1={my + 8} x2={mx} y2={my + 18} stroke={stroke} strokeWidth={1.6} />
        {/* Channel vertical bar */}
        <line x1={mx - 4} y1={my - 9} x2={mx - 4} y2={my + 9} stroke={stroke} strokeWidth={2} />
        <line x1={mx - 4} y1={my - 8} x2={mx} y2={my - 8} stroke={stroke} strokeWidth={1.6} />
        <line x1={mx - 4} y1={my + 8} x2={mx} y2={my + 8} stroke={stroke} strokeWidth={1.6} />
        {/* Gate plate */}
        <line x1={mx - 9} y1={my - 8} x2={mx - 9} y2={my + 8} stroke={stroke} strokeWidth={1.8} />
        {isP ? (
          <>
            <circle cx={mx - 12.5} cy={my} r={2.8} fill="#070b14" stroke={stroke} strokeWidth={1.5} />
            <line x1={mx - 22} y1={my} x2={mx - 15.5} y2={my} stroke={gSt.stroke} strokeWidth={1.5} />
          </>
        ) : (
          <line x1={mx - 22} y1={my} x2={mx - 9} y2={my} stroke={gSt.stroke} strokeWidth={1.5} />
        )}
        {/* Gate net pill */}
        <text
          x={mx - 24}
          y={my + 3}
          textAnchor="end"
          fill={gSt.text}
          fontSize="7.8"
          fontWeight="bold"
          fontFamily="monospace"
          onClick={(e) => {
            e.stopPropagation();
            onClickNetName(m.gateNet);
          }}
        >
          {shortG}
        </text>
        {/* Device label */}
        <text
          x={mx + 5}
          y={my + 3}
          textAnchor="start"
          fill={isHi ? '#fef08a' : '#94a3b8'}
          fontSize="7.5"
          fontFamily="monospace"
        >
          {m.id}
        </text>
      </g>
    );
  };

  // Build uniform tile list: each recognized gate becomes a transistor-level tile; unmatched become individual cards
  type TileItem =
    | { kind: 'gate'; gate: RecognizedGate }
    | { kind: 'single'; mosfet: ExtractedMosfet };

  const tiles: TileItem[] = [
    ...gates.map((gate) => ({ kind: 'gate' as const, gate })),
    ...unmatchedMosfets.map((mosfet) => ({ kind: 'single' as const, mosfet })),
  ];

  const cols = tiles.length <= 6 ? 2 : tiles.length <= 24 ? 3 : 4;
  const cardW = 216;
  const cardH = 148;
  const gapX = 16;
  const gapY = 16;
  const padX = 20;
  const padY = 56;
  const rowsCount = Math.max(1, Math.ceil(tiles.length / cols));
  const W = Math.max(460, padX * 2 + cols * cardW + (cols - 1) * gapX);
  const H = padY + rowsCount * cardH + (rowsCount - 1) * gapY + 24;

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: `${Math.round(W * zoom)}px`, height: `${Math.round(H * zoom)}px` }}
      className="select-none shrink-0"
    >
      <rect x={0} y={0} width={W} height={H} fill="#070b14" rx={12} />
      <text x={padX} y={24} fill="#e879f9" fontSize="12" fontWeight="bold" fontFamily="monospace">
        {cellName} — {lang === 'en' ? `TRANSISTOR-LEVEL TILED VIEW (${mosfets.length} MOSFETS)` : `TRANSİSTÖR SEVİYESİ KART GÖRÜNÜMÜ (${mosfets.length} MOSFET)`}
      </text>
      <text x={padX} y={40} fill="#64748b" fontSize="9.5" fontFamily="monospace">
        {lang === 'en'
          ? 'Grouped by CMOS gate topology for zero overlap • Click any MOSFET or net to cross-probe on layout'
          : 'Çakışmasız görünüm için CMOS kapılarına göre gruplandı • Layout’ta vurgulamak için MOSFET/nete tıklayın'}
      </text>

      {tiles.map((tile, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = padX + col * (cardW + gapX);
        const cy = padY + row * (cardH + gapY);

        if (tile.kind === 'gate') {
          const g = tile.gate;
          const pmos = g.mosfets.filter((m) => m.type === 'pmos');
          const nmos = g.mosfets.filter((m) => m.type === 'nmos');
          const outSt = netLiveColor(g.output, simResult, vddVoltage, showLiveVoltages, highlightedNetName);
          const isHiOut = highlightedNetName === g.output;
          const midY = cy + 84;
          const vddY = cy + 32;
          const gndY = cy + 134;

          return (
            <g key={`mtile-${g.id}`}>
              <rect
                x={cx}
                y={cy}
                width={cardW}
                height={cardH}
                rx={9}
                fill="#0f172a"
                stroke={isHiOut ? '#fde047' : '#1e293b'}
                strokeWidth={isHiOut ? 1.8 : 1.2}
              />
              <text x={cx + 10} y={cy + 16} fill="#e2e8f0" fontSize="9.5" fontWeight="bold" fontFamily="monospace">
                {g.id} · {g.kind}
              </text>
              <text
                x={cx + cardW - 10}
                y={cy + 16}
                textAnchor="end"
                fill={outSt.text}
                fontSize="9"
                fontWeight="bold"
                fontFamily="monospace"
                onClick={() => onClickNetName(g.output)}
                className="cursor-pointer"
              >
                OUT: {g.output}
              </text>

              {/* Top VDD bar & bottom GND bar */}
              <line x1={cx + 42} y1={vddY} x2={cx + 168} y2={vddY} stroke="#f87171" strokeWidth={2} />
              <text x={cx + 16} y={vddY + 3} fill="#fca5a5" fontSize="8" fontWeight="bold" fontFamily="monospace">
                VDD
              </text>
              <line x1={cx + 42} y1={gndY} x2={cx + 168} y2={gndY} stroke="#60a5fa" strokeWidth={2} />
              <text x={cx + 16} y={gndY + 3} fill="#93c5fd" fontSize="8" fontWeight="bold" fontFamily="monospace">
                GND
              </text>

              {/* Mid output bus */}
              <line x1={cx + 58} y1={midY} x2={cx + 172} y2={midY} stroke={outSt.stroke} strokeWidth={1.8} />
              <circle cx={cx + 172} cy={midY} r={3} fill={outSt.stroke} />

              {/* PMOS row(s) */}
              {pmos.length === 1 ? (
                <>
                  <line x1={cx + 106} y1={vddY} x2={cx + 106} y2={cy + 40} stroke="#f87171" strokeWidth={1.4} />
                  <line x1={cx + 106} y1={cy + 76} x2={cx + 106} y2={midY} stroke={outSt.stroke} strokeWidth={1.4} />
                  {renderMiniFet(pmos[0], cx + 106, cy + 58)}
                </>
              ) : (
                pmos.slice(0, 2).map((pm, pi) => {
                  const fx = cx + (pi === 0 ? 74 : 146);
                  return (
                    <g key={pm.id}>
                      <line x1={fx} y1={vddY} x2={fx} y2={cy + 40} stroke="#f87171" strokeWidth={1.3} />
                      <line x1={fx} y1={cy + 76} x2={fx} y2={midY} stroke={outSt.stroke} strokeWidth={1.3} />
                      {renderMiniFet(pm, fx, cy + 58)}
                    </g>
                  );
                })
              )}

              {/* NMOS row(s) */}
              {nmos.length === 1 ? (
                <>
                  <line x1={cx + 106} y1={midY} x2={cx + 106} y2={cy + 92} stroke={outSt.stroke} strokeWidth={1.4} />
                  <line x1={cx + 106} y1={cy + 128} x2={cx + 106} y2={gndY} stroke="#60a5fa" strokeWidth={1.4} />
                  {renderMiniFet(nmos[0], cx + 106, cy + 110)}
                </>
              ) : (
                nmos.slice(0, 2).map((nm, ni) => {
                  const fx = cx + (ni === 0 ? 74 : 146);
                  return (
                    <g key={nm.id}>
                      <line x1={fx} y1={midY} x2={fx} y2={cy + 92} stroke={outSt.stroke} strokeWidth={1.3} />
                      <line x1={fx} y1={cy + 128} x2={fx} y2={gndY} stroke="#60a5fa" strokeWidth={1.3} />
                      {renderMiniFet(nm, fx, cy + 110)}
                    </g>
                  );
                })
              )}
            </g>
          );
        }

        // Single unmatched MOSFET card
        const m = tile.mosfet;
        const topNet = m.type === 'pmos' ? m.sourceNet : m.drainNet;
        const botNet = m.type === 'pmos' ? m.drainNet : m.sourceNet;
        return (
          <g key={`msingle-${m.id}`}>
            <rect x={cx} y={cy} width={cardW} height={cardH} rx={9} fill="#0f172a" stroke="#1e293b" strokeWidth={1.2} />
            <text x={cx + 10} y={cy + 16} fill={m.type === 'pmos' ? '#fdba74' : '#6ee7b7'} fontSize="9.5" fontWeight="bold" fontFamily="monospace">
              {m.id} · {m.type.toUpperCase()} ({m.wLambda}/{m.lLambda}λ)
            </text>
            <text x={cx + 108} y={cy + 44} textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">
              {topNet}
            </text>
            {renderMiniFet(m, cx + 108, cy + 78)}
            <text x={cx + 108} y={cy + 120} textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">
              {botNet}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
