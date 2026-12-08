import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Waypoints,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ExtractedMosfet,
  ExtractedNet,
  ExtractedPassive,
  Language,
  TechFile,
} from '../types/vlsi';
import { SimResult } from '../engine/quickSim';
import { recognizeCmosGates } from '../engine/gateRecognizer';
import {
  ArchitecturalBlockSchematic,
  GateLevelSchematic,
  GroupedTransistorSchematic,
} from './HierarchicalSchematicView';
import {
  buildSchematicTabPublicationSvg,
  downloadSvgAsPng,
  downloadSvgFile,
} from '../engine/svgPublicationExport';

interface SchematicTabProps {
  lang: Language;
  cellName: string;
  mosfets: ExtractedMosfet[];
  passives?: ExtractedPassive[];
  nets: ExtractedNet[];
  tech: TechFile;
  simResult?: SimResult;
  vddVoltage: number;
  highlightedNetId: string | null;
  highlightedMosfetId: string | null;
  onSelectNet: (netId: string | null) => void;
  onSelectMosfet: (mosfetId: string | null) => void;
  onOpenSchematicEditor?: () => void;
}

interface PlacedMosfet {
  mosfet: ExtractedMosfet;
  cx: number;
  cy: number;
  topNet: string;
  bottomNet: string;
  topRole: 'S' | 'D';
  bottomRole: 'S' | 'D';
  colIdx: number;
  rowIdx: number;
  totalInRow: number;
}

function isSupplyNetName(name: string): boolean {
  const u = name.trim().toUpperCase();
  return u === 'VDD' || u === 'VDD!' || u === 'VCC' || u === 'VCC!';
}

function isGroundNetName(name: string): boolean {
  const u = name.trim().toUpperCase();
  return u === '0' || u === 'GND' || u === 'GND!' || u === 'VSS' || u === 'VSS!';
}

function isOutputPortName(name: string): boolean {
  const u = name.trim().toUpperCase();
  return (
    u === 'OUT' ||
    u === 'Y' ||
    u === 'Z' ||
    u === 'Q' ||
    u === 'QN' ||
    u === 'QB' ||
    u === 'DRAIN' ||
    u.startsWith('OUT')
  );
}

/**
 * Organizes a list of PMOS or NMOS transistors into series/parallel rows & columns
 * between a rail (VDD for PMOS, GND for NMOS) and output/internal nodes.
 */
function arrangeNetwork(
  devices: ExtractedMosfet[],
  isPmos: boolean
): Array<Array<{ m: ExtractedMosfet; topNet: string; bottomNet: string; topRole: 'S' | 'D'; bottomRole: 'S' | 'D' }>> {
  if (devices.length === 0) return [];

  // Orient each device so that:
  // - For PMOS: top terminal is closer to VDD (usually Source), bottom terminal is closer to output (Drain)
  // - For NMOS: bottom terminal is closer to GND (usually Source), top terminal is closer to output (Drain)
  const oriented = devices.map((m) => {
    if (isPmos) {
      const sIsVdd = isSupplyNetName(m.sourceNet);
      const dIsVdd = isSupplyNetName(m.drainNet);
      if (dIsVdd && !sIsVdd) {
        return {
          m,
          topNet: m.drainNet,
          bottomNet: m.sourceNet,
          topRole: 'D' as const,
          bottomRole: 'S' as const,
        };
      }
      return {
        m,
        topNet: m.sourceNet,
        bottomNet: m.drainNet,
        topRole: 'S' as const,
        bottomRole: 'D' as const,
      };
    } else {
      const sIsGnd = isGroundNetName(m.sourceNet);
      const dIsGnd = isGroundNetName(m.drainNet);
      if (dIsGnd && !sIsGnd) {
        return {
          m,
          topNet: m.sourceNet,
          bottomNet: m.drainNet,
          topRole: 'S' as const,
          bottomRole: 'D' as const,
        };
      }
      return {
        m,
        topNet: m.drainNet,
        bottomNet: m.sourceNet,
        topRole: 'D' as const,
        bottomRole: 'S' as const,
      };
    }
  });

  // Check if devices form a series chain (where one device's bottomNet === another's topNet)
  const remaining = [...oriented];
  const rows: typeof oriented[] = [];

  if (isPmos) {
    // Top row: devices connected to VDD (or if none, first device)
    const topRow = remaining.filter((item) => isSupplyNetName(item.topNet));
    if (topRow.length > 0 && topRow.length < remaining.length) {
      rows.push(topRow);
      const usedIds = new Set(topRow.map((x) => x.m.id));
      const rest = remaining.filter((x) => !usedIds.has(x.m.id));
      if (rest.length > 0) rows.push(rest);
      return rows;
    }
  } else {
    // For NMOS: check if some devices touch GND (bottom row) and others are stacked above them (series NAND!)
    const botRow = remaining.filter((item) => isGroundNetName(item.bottomNet));
    if (botRow.length > 0 && botRow.length < remaining.length) {
      const usedIds = new Set(botRow.map((x) => x.m.id));
      const upperRow = remaining.filter((x) => !usedIds.has(x.m.id));
      // Orient upperRow so its bottomNet connects to botRow's topNet
      const botTopNets = new Set(botRow.map((b) => b.topNet));
      for (const u of upperRow) {
        if (botTopNets.has(u.topNet) && !botTopNets.has(u.bottomNet)) {
          const tmpNet = u.topNet;
          u.topNet = u.bottomNet;
          u.bottomNet = tmpNet;
          const tmpRole = u.topRole;
          u.topRole = u.bottomRole;
          u.bottomRole = tmpRole;
        }
      }
      rows.push(upperRow);
      rows.push(botRow);
      return rows;
    }
  }

  // Default: single row (parallel devices side-by-side)
  return [oriented];
}

export const SchematicTab: React.FC<SchematicTabProps> = ({
  lang,
  cellName,
  mosfets,
  passives = [],
  nets,
  simResult,
  vddVoltage,
  highlightedNetId,
  highlightedMosfetId,
  onSelectNet,
  onSelectMosfet,
  onOpenSchematicEditor,
}) => {
  const [showLiveVoltages, setShowLiveVoltages] = useState<boolean>(true);
  const [showBulkTies, setShowBulkTies] = useState<boolean>(true);
  const [isExpandedModal, setIsExpandedModal] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const svgRef = React.useRef<SVGSVGElement | null>(null);

  const recognition = useMemo(() => recognizeCmosGates(mosfets), [mosfets]);
  const hasBlockView = recognition.archKind !== 'generic';
  const hasGateView = recognition.gates.length >= 2;
  const recommendedView: 'block' | 'gates' | 'transistors' = hasBlockView
    ? 'block'
    : hasGateView && mosfets.length >= 8
    ? 'gates'
    : 'transistors';
  const [viewOverride, setViewOverride] = useState<'auto' | 'block' | 'gates' | 'transistors'>('auto');
  const activeView: 'block' | 'gates' | 'transistors' =
    viewOverride === 'auto'
      ? recommendedView
      : viewOverride === 'block' && !hasBlockView
      ? recommendedView
      : viewOverride === 'gates' && !hasGateView
      ? 'transistors'
      : viewOverride;

  // Reset view mode to smart auto-selection whenever the active cell changes
  React.useEffect(() => {
    setViewOverride('auto');
    setZoom(1);
  }, [cellName]);

  const netByName = useMemo(() => {
    const map = new Map<string, ExtractedNet>();
    for (const n of nets) map.set(n.name, n);
    return map;
  }, [nets]);

  const highlightedNetName = useMemo(() => {
    if (!highlightedNetId) return null;
    const found = nets.find((n) => n.id === highlightedNetId);
    return found ? found.name : null;
  }, [nets, highlightedNetId]);

  const handleClickNetName = (netName: string) => {
    const netObj = netByName.get(netName);
    if (!netObj) return;
    onSelectNet(highlightedNetId === netObj.id ? null : netObj.id);
  };

  // Build Schematic Geometry
  const schematic = useMemo(() => {
    const pmosList = mosfets.filter((m) => m.type === 'pmos');
    const nmosList = mosfets.filter((m) => m.type === 'nmos');

    const pmosRows = arrangeNetwork(pmosList, true);
    const nmosRows = arrangeNetwork(nmosList, false);

    const maxCols = Math.max(
      1,
      ...pmosRows.map((r) => r.length),
      ...nmosRows.map((r) => r.length)
    );

    const colSpacing = 148;
    const rowSpacing = 112;
    const leftMargin = 140;
    const rightMargin = 135;

    const pRowCount = Math.max(1, pmosRows.length);
    const nRowCount = Math.max(1, nmosRows.length);

    const vddY = 54;
    const pStartCenterY = vddY + 72;
    const midOutputY =
      pmosList.length > 0
        ? pStartCenterY + (pRowCount - 1) * rowSpacing + 74
        : 100;
    const nStartCenterY = midOutputY + 74;
    const gndY =
      nmosList.length > 0
        ? nStartCenterY + (nRowCount - 1) * rowSpacing + 72
        : midOutputY + 110;

    const pasCols = Math.min(4, Math.max(1, passives.length));
    const pasRows = passives.length > 0 ? Math.ceil(passives.length / pasCols) : 0;
    const maxPasNetLen = passives.reduce(
      (mx, p) => Math.max(mx, (p.netA || '').length, (p.netB || '').length),
      8
    );
    const pasColSpacing = Math.max(155, Math.ceil(maxPasNetLen * 6.2) + 40);
    const pasStartX = Math.max(92, Math.ceil((maxPasNetLen * 6.2) / 2) + 32);
    const pasStartY = mosfets.length > 0 ? gndY + 76 : 64;
    const pasRowH = 112;
    const pasSectionH = pasRows > 0 ? pasRows * pasRowH + 28 : 0;

    const width = Math.max(
      440,
      leftMargin + maxCols * colSpacing + rightMargin,
      passives.length > 0 ? pasStartX * 2 + (pasCols - 1) * pasColSpacing + 40 : 440
    );
    const height = mosfets.length > 0 ? gndY + 62 + pasSectionH : Math.max(240, pasStartY + pasSectionH + 20);
    const centerX = leftMargin + ((maxCols - 1) * colSpacing) / 2 + 30;

    const placedPmos: PlacedMosfet[] = [];
    pmosRows.forEach((row, rIdx) => {
      const cy = pStartCenterY + rIdx * rowSpacing;
      const rowWidth = (row.length - 1) * colSpacing;
      const startX = centerX - rowWidth / 2;
      row.forEach((item, cIdx) => {
        placedPmos.push({
          mosfet: item.m,
          cx: startX + cIdx * colSpacing,
          cy,
          topNet: item.topNet,
          bottomNet: item.bottomNet,
          topRole: item.topRole,
          bottomRole: item.bottomRole,
          colIdx: cIdx,
          rowIdx: rIdx,
          totalInRow: row.length,
        });
      });
    });

    const placedNmos: PlacedMosfet[] = [];
    nmosRows.forEach((row, rIdx) => {
      const cy = nStartCenterY + rIdx * rowSpacing;
      const rowWidth = (row.length - 1) * colSpacing;
      const startX = centerX - rowWidth / 2;
      row.forEach((item, cIdx) => {
        placedNmos.push({
          mosfet: item.m,
          cx: startX + cIdx * colSpacing,
          cy,
          topNet: item.topNet,
          bottomNet: item.bottomNet,
          topRole: item.topRole,
          bottomRole: item.bottomRole,
          colIdx: cIdx,
          rowIdx: rIdx,
          totalInRow: row.length,
        });
      });
    });

    const allPlaced = [...placedPmos, ...placedNmos];

    // Collect distinct gate nets (inputs)
    const gateNetOrder: string[] = [];
    for (const pm of allPlaced) {
      if (!gateNetOrder.includes(pm.mosfet.gateNet)) {
        gateNetOrder.push(pm.mosfet.gateNet);
      }
    }

    // Identify primary output net (shared between PMOS bottom and NMOS top, or labeled OUT/Y)
    let primaryOutNet: string | null = null;
    for (const n of nets) {
      if (isOutputPortName(n.name)) {
        primaryOutNet = n.name;
        break;
      }
    }
    if (!primaryOutNet) {
      const pBotNets = new Set(placedPmos.map((p) => p.bottomNet));
      for (const nm of placedNmos) {
        if (pBotNets.has(nm.topNet)) {
          primaryOutNet = nm.topNet;
          break;
        }
      }
    }
    if (!primaryOutNet && placedNmos.length > 0) {
      primaryOutNet = placedNmos[0].topNet;
    } else if (!primaryOutNet && placedPmos.length > 0) {
      primaryOutNet = placedPmos[0].bottomNet;
    }

    return {
      width,
      height,
      vddY,
      midOutputY,
      gndY,
      centerX,
      placedPmos,
      placedNmos,
      allPlaced,
      gateNetOrder,
      primaryOutNet,
      pasStartY,
      pasCols,
      pasColSpacing,
      pasStartX,
      pasRowH,
    };
  }, [mosfets, passives, nets]);

  const getNetColor = (netName: string): string => {
    if (highlightedNetName === netName) return '#fde047';
    if (!showLiveVoltages || !simResult) {
      if (isSupplyNetName(netName)) return '#f59e0b';
      if (isGroundNetName(netName)) return '#38bdf8';
      return '#94a3b8';
    }
    const v = simResult.nodeVoltages[netName];
    if (v === undefined) return '#94a3b8';
    if (v >= vddVoltage * 0.7) return '#34d399'; // Logic 1 (High)
    if (v <= vddVoltage * 0.3) return '#38bdf8'; // Logic 0 (Low)
    return '#fbbf24'; // Mid / floating
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const source = buildSchematicTabPublicationSvg(svgRef.current);
    downloadSvgFile(source, `${cellName.toLowerCase()}_schematic.svg`);
  };

  const handleDownloadPng = () => {
    if (!svgRef.current) return;
    const source = buildSchematicTabPublicationSvg(svgRef.current);
    void downloadSvgAsPng(source, `${cellName.toLowerCase()}_schematic.png`, {
      scale: 3,
      background: '#ffffff',
    });
  };

  const renderSchematicSvg = () => {
    const {
      width,
      height,
      vddY,
      midOutputY,
      gndY,
      centerX,
      placedPmos,
      placedNmos,
      allPlaced,
      gateNetOrder,
      primaryOutNet,
      pasStartY,
      pasCols,
      pasColSpacing,
      pasStartX,
      pasRowH,
    } = schematic;

    const vddColor = getNetColor('VDD');
    const gndColor = getNetColor('0');
    const outColor = primaryOutNet ? getNetColor(primaryOutNet) : '#94a3b8';

    // Determine horizontal span of VDD and GND rails
    const minDevX =
      allPlaced.length > 0
        ? Math.min(...allPlaced.map((p) => p.cx)) - 45
        : centerX - 70;
    const maxDevX =
      allPlaced.length > 0
        ? Math.max(...allPlaced.map((p) => p.cx)) + 45
        : centerX + 70;

    return (
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        style={{
          width: `${100 * zoom}%`,
          height: 'auto',
          minHeight: isExpandedModal ? '520px' : '360px',
        }}
        className="select-none font-mono"
      >
        <defs>
          <pattern
            id="schem-grid"
            width="20"
            height="20"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r="0.8" fill="rgba(71, 85, 105, 0.32)" />
          </pattern>
        </defs>

        {/* Background */}
        <rect width={width} height={height} fill="#070b14" rx={8} />
        <rect width={width} height={height} fill="url(#schem-grid)" rx={8} />

        {/* ==================== 1. VDD SUPPLY RAIL (TOP) ==================== */}
        {placedPmos.some((p) => isSupplyNetName(p.topNet)) && (
          <g
            onClick={() => handleClickNetName('VDD')}
            className="cursor-pointer"
          >
            <line
              x1={minDevX}
              y1={vddY}
              x2={maxDevX}
              y2={vddY}
              stroke={vddColor}
              strokeWidth={highlightedNetName === 'VDD' ? 3.5 : 2.5}
              data-export-stroke-width="2.5"
              strokeLinecap="round"
            />
            <line
              x1={centerX}
              y1={vddY - 14}
              x2={centerX}
              y2={vddY}
              stroke={vddColor}
              strokeWidth={2.5}
            />
            <line
              x1={centerX - 18}
              y1={vddY - 14}
              x2={centerX + 18}
              y2={vddY - 14}
              stroke={vddColor}
              strokeWidth={3}
              strokeLinecap="round"
            />
            <text
              x={centerX}
              y={vddY - 21}
              textAnchor="middle"
              fill={vddColor}
              fontSize="11"
              fontWeight="bold"
            >
              VDD {showLiveVoltages ? `(${vddVoltage}V)` : ''}
            </text>
          </g>
        )}

        {/* ==================== 2. GND RAIL & IEEE GROUND SYMBOL (BOTTOM) ==================== */}
        {placedNmos.some((n) => isGroundNetName(n.bottomNet)) && (
          <g
            onClick={() => handleClickNetName('0')}
            className="cursor-pointer"
          >
            <line
              x1={minDevX}
              y1={gndY}
              x2={maxDevX}
              y2={gndY}
              stroke={gndColor}
              strokeWidth={highlightedNetName === '0' ? 3.5 : 2.5}
              data-export-stroke-width="2.5"
              strokeLinecap="round"
            />
            {/* IEEE Ground Symbol */}
            <line
              x1={centerX}
              y1={gndY}
              x2={centerX}
              y2={gndY + 12}
              stroke={gndColor}
              strokeWidth={2.2}
            />
            <line
              x1={centerX - 14}
              y1={gndY + 12}
              x2={centerX + 14}
              y2={gndY + 12}
              stroke={gndColor}
              strokeWidth={2.4}
            />
            <line
              x1={centerX - 9}
              y1={gndY + 17}
              x2={centerX + 9}
              y2={gndY + 17}
              stroke={gndColor}
              strokeWidth={2.2}
            />
            <line
              x1={centerX - 4}
              y1={gndY + 22}
              x2={centerX + 4}
              y2={gndY + 22}
              stroke={gndColor}
              strokeWidth={2}
            />
            <text
              x={centerX}
              y={gndY + 35}
              textAnchor="middle"
              fill={gndColor}
              fontSize="10.5"
              fontWeight="bold"
            >
              GND (0V)
            </text>
          </g>
        )}

        {/* ==================== 3. CENTRAL OUTPUT BUS & RIGHT PORT FLAG ==================== */}
        {primaryOutNet && (
          <g
            onClick={() => handleClickNetName(primaryOutNet)}
            className="cursor-pointer"
          >
            {(() => {
              const outTouches = [
                ...placedPmos.filter((p) => p.bottomNet === primaryOutNet),
                ...placedNmos.filter((n) => n.topNet === primaryOutNet),
              ];
              const minOutX =
                outTouches.length > 0
                  ? Math.min(...outTouches.map((t) => t.cx))
                  : centerX;
              const portX = width - 88;
              const vOut = simResult?.nodeVoltages[primaryOutNet];

              return (
                <>
                  <line
                    x1={minOutX}
                    y1={midOutputY}
                    x2={portX}
                    y2={midOutputY}
                    stroke={outColor}
                    strokeWidth={highlightedNetName === primaryOutNet ? 3.5 : 2.3}
                  />
                  {/* Solder dot on output node */}
                  <circle
                    cx={minOutX}
                    cy={midOutputY}
                    r={3.5}
                    fill={outColor}
                  />
                  {/* Output Port Flag on Right */}
                  <polygon
                    points={`${portX},${midOutputY - 10} ${portX + 52},${midOutputY - 10} ${portX + 62},${midOutputY} ${portX + 52},${midOutputY + 10} ${portX},${midOutputY + 10}`}
                    fill="rgba(15, 23, 42, 0.95)"
                    stroke={outColor}
                    strokeWidth={1.8}
                  />
                  <text
                    x={portX + 27}
                    y={midOutputY + 3.5}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="10.5"
                    fontWeight="bold"
                  >
                    {primaryOutNet}
                  </text>
                  {showLiveVoltages && vOut !== undefined && (
                    <text
                      x={portX + 30}
                      y={midOutputY + 23}
                      textAnchor="middle"
                      fill={outColor}
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      {vOut.toFixed(2)}V
                    </text>
                  )}
                </>
              );
            })()}
          </g>
        )}

        {/* ==================== 4. INPUT GATE BUSES & LEFT PORT FLAGS ==================== */}
        {gateNetOrder.map((gNet, gIdx) => {
          const gColor = getNetColor(gNet);
          const isHi = highlightedNetName === gNet;
          const busX = 82 + gIdx * 20;
          const connectedDevs = allPlaced.filter(
            (d) => d.mosfet.gateNet === gNet
          );
          if (connectedDevs.length === 0) return null;

          const minGy = Math.min(...connectedDevs.map((d) => d.cy));
          const maxGy = Math.max(...connectedDevs.map((d) => d.cy));
          const portY =
            connectedDevs.length > 1
              ? (minGy + maxGy) / 2 + (gIdx % 2 === 0 ? -8 : 8)
              : connectedDevs[0].cy;
          const vGate = simResult?.nodeVoltages[gNet];

          return (
            <g
              key={`gate-bus-${gNet}`}
              onClick={() => handleClickNetName(gNet)}
              className="cursor-pointer"
            >
              {/* Input Port Flag on Left */}
              <polygon
                points={`14,${portY - 10} 56,${portY - 10} 66,${portY} 56,${portY + 10} 14,${portY + 10}`}
                fill="rgba(15, 23, 42, 0.95)"
                stroke={gColor}
                strokeWidth={isHi ? 2.4 : 1.8}
              />
              <text
                x={36}
                y={portY + 3.5}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="10.5"
                fontWeight="bold"
              >
                {gNet}
              </text>
              {showLiveVoltages && vGate !== undefined && (
                <text
                  x={38}
                  y={portY + 22}
                  textAnchor="middle"
                  fill={gColor}
                  fontSize="9.5"
                  fontWeight="bold"
                >
                  {vGate.toFixed(1)}V
                </text>
              )}

              {/* Horizontal stub from port flag to vertical gate trunk */}
              <line
                x1={66}
                y1={portY}
                x2={busX}
                y2={portY}
                stroke={gColor}
                strokeWidth={isHi ? 3 : 1.9}
              />

              {/* Vertical gate bus connecting PMOS & NMOS gates */}
              {connectedDevs.length > 1 && (
                <>
                  <line
                    x1={busX}
                    y1={minGy}
                    x2={busX}
                    y2={maxGy}
                    stroke={gColor}
                    strokeWidth={isHi ? 3 : 1.9}
                  />
                  <circle cx={busX} cy={portY} r={3.2} fill={gColor} />
                </>
              )}

              {/* Horizontal branches from vertical gate trunk to each MOSFET gate terminal */}
              {connectedDevs.map((dev) => {
                const gatePinX = dev.cx - 28;
                return (
                  <g key={`gate-branch-${dev.mosfet.id}`}>
                    <line
                      x1={busX}
                      y1={dev.cy}
                      x2={gatePinX}
                      y2={dev.cy}
                      stroke={gColor}
                      strokeWidth={isHi ? 3 : 1.9}
                    />
                    {connectedDevs.length > 1 && (
                      <circle cx={busX} cy={dev.cy} r={2.8} fill={gColor} />
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* ==================== 5. IEEE 4-TERMINAL MOSFET SYMBOLS (PMOS & NMOS) ==================== */}
        {allPlaced.map((item) => {
          const { mosfet: m, cx, cy, topNet, bottomNet, topRole, bottomRole } = item;
          const isPmos = m.type === 'pmos';
          const isSelected = highlightedMosfetId === m.id;
          const isOn = simResult
            ? simResult.mosfetStates[m.id] === 'ON'
            : true;

          const topNetColor = getNetColor(topNet);
          const botNetColor = getNetColor(bottomNet);
          const gateColor = getNetColor(m.gateNet);
          const bulkColor = getNetColor(m.bulkNet);

          const devColor = isSelected
            ? '#fde047'
            : isPmos
            ? '#fbbf24'
            : '#34d399';

          // Vertical wires from transistor top/bottom terminals to rails or intermediate nodes
          let topTargetY = cy - 34;
          if (isPmos && item.rowIdx === 0 && isSupplyNetName(topNet)) {
            topTargetY = vddY;
          } else if (!isPmos && item.rowIdx === 0 && topNet === primaryOutNet) {
            topTargetY = midOutputY;
          } else if (item.rowIdx > 0) {
            topTargetY = cy - 56;
          }

          let botTargetY = cy + 34;
          if (
            !isPmos &&
            item.rowIdx === schematic.placedNmos.reduce((mx, p) => Math.max(mx, p.rowIdx), 0) &&
            isGroundNetName(bottomNet)
          ) {
            botTargetY = gndY;
          } else if (
            isPmos &&
            item.rowIdx === schematic.placedPmos.reduce((mx, p) => Math.max(mx, p.rowIdx), 0) &&
            bottomNet === primaryOutNet
          ) {
            botTargetY = midOutputY;
          } else {
            botTargetY = cy + 56;
          }

          return (
            <g key={m.id}>
              {/* Top Drain/Source Vertical Wire */}
              <g
                onClick={() => handleClickNetName(topNet)}
                className="cursor-pointer"
              >
                <line
                  x1={cx}
                  y1={topTargetY}
                  x2={cx}
                  y2={cy - 18}
                  stroke={topNetColor}
                  strokeWidth={highlightedNetName === topNet ? 3.2 : 2.1}
                />
                {(topTargetY === vddY || topTargetY === midOutputY) && (
                  <circle cx={cx} cy={topTargetY} r={3.2} fill={topNetColor} />
                )}
                {/* Net name label if not connected to VDD or primaryOutNet */}
                {!isSupplyNetName(topNet) && topNet !== primaryOutNet && (
                  <text
                    x={cx + 7}
                    y={topTargetY + 10}
                    fill={topNetColor}
                    fontSize="9.5"
                    fontWeight="bold"
                  >
                    {topNet}
                  </text>
                )}
              </g>

              {/* Bottom Drain/Source Vertical Wire */}
              <g
                onClick={() => handleClickNetName(bottomNet)}
                className="cursor-pointer"
              >
                <line
                  x1={cx}
                  y1={cy + 18}
                  x2={cx}
                  y2={botTargetY}
                  stroke={botNetColor}
                  strokeWidth={highlightedNetName === bottomNet ? 3.2 : 2.1}
                />
                {(botTargetY === gndY || botTargetY === midOutputY) && (
                  <circle cx={cx} cy={botTargetY} r={3.2} fill={botNetColor} />
                )}
                {/* Intermediate series node label (e.g. shared node between series NMOS in NAND2) */}
                {!isGroundNetName(bottomNet) && bottomNet !== primaryOutNet && (
                  <>
                    <circle cx={cx} cy={botTargetY} r={3} fill={botNetColor} />
                    <text
                      x={cx + 8}
                      y={botTargetY + 3}
                      fill={botNetColor}
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      {bottomNet}
                    </text>
                  </>
                )}
              </g>

              {/* Interactive MOSFET Symbol Box */}
              <g
                onClick={() => onSelectMosfet(isSelected ? null : m.id)}
                className="cursor-pointer"
              >
                {/* Selection / Hover Halo */}
                <rect
                  x={cx - 32}
                  y={cy - 26}
                  width={76}
                  height={52}
                  rx={6}
                  fill={
                    isSelected
                      ? 'rgba(253, 224, 71, 0.14)'
                      : 'rgba(15, 23, 42, 0.35)'
                  }
                  stroke={isSelected ? '#fde047' : 'transparent'}
                  strokeWidth={1.6}
                />

                {/* Top horizontal channel finger to vertical drain/source */}
                <line
                  x1={cx - 10}
                  y1={cy - 14}
                  x2={cx}
                  y2={cy - 14}
                  stroke={devColor}
                  strokeWidth={2.2}
                />
                <line
                  x1={cx}
                  y1={cy - 18}
                  x2={cx}
                  y2={cy - 14}
                  stroke={devColor}
                  strokeWidth={2.2}
                />

                {/* Bottom horizontal channel finger to vertical source/drain */}
                <line
                  x1={cx - 10}
                  y1={cy + 14}
                  x2={cx}
                  y2={cy + 14}
                  stroke={devColor}
                  strokeWidth={2.2}
                />
                <line
                  x1={cx}
                  y1={cy + 14}
                  x2={cx}
                  y2={cy + 18}
                  stroke={devColor}
                  strokeWidth={2.2}
                />

                {/* Vertical Oxide-Side Channel Plate */}
                <line
                  x1={cx - 10}
                  y1={cy - 16}
                  x2={cx - 10}
                  y2={cy + 16}
                  stroke={devColor}
                  strokeWidth={2.6}
                />

                {/* Vertical Polysilicon Gate Plate */}
                <line
                  x1={cx - 16}
                  y1={cy - 14}
                  x2={cx - 16}
                  y2={cy + 14}
                  stroke={gateColor}
                  strokeWidth={2.4}
                />

                {/* PMOS Gate Inversion Bubble vs NMOS Direct Gate Lead */}
                {isPmos ? (
                  <>
                    <circle
                      cx={cx - 21}
                      cy={cy}
                      r={4}
                      fill="#070b14"
                      stroke={gateColor}
                      strokeWidth={2}
                    />
                    <line
                      x1={cx - 28}
                      y1={cy}
                      x2={cx - 25}
                      y2={cy}
                      stroke={gateColor}
                      strokeWidth={2}
                    />
                  </>
                ) : (
                  <line
                    x1={cx - 28}
                    y1={cy}
                    x2={cx - 16}
                    y2={cy}
                    stroke={gateColor}
                    strokeWidth={2}
                  />
                )}

                {/* 4th Terminal: Bulk / Body Connection & PN Arrow */}
                {showBulkTies && (
                  <g>
                    <line
                      x1={cx - 10}
                      y1={cy}
                      x2={cx + 12}
                      y2={cy}
                      stroke={bulkColor}
                      strokeWidth={1.5}
                    />
                    {/* Body diode arrow: points inward for NMOS (P-sub -> channel), outward for PMOS (channel -> N-well) */}
                    {isPmos ? (
                      <polygon
                        points={`${cx + 2},${cy} ${cx - 4},${cy - 3} ${cx - 4},${cy + 3}`}
                        fill={bulkColor}
                      />
                    ) : (
                      <polygon
                        points={`${cx - 9},${cy} ${cx - 3},${cy - 3} ${cx - 3},${cy + 3}`}
                        fill={bulkColor}
                      />
                    )}
                    <text
                      x={cx + 15}
                      y={cy + 3}
                      fill={bulkColor}
                      fontSize="8"
                      fontWeight="bold"
                    >
                      B:{m.bulkNet}
                    </text>
                  </g>
                )}

                {/* Terminal Role Mini-Tags (S / D) */}
                <text
                  x={cx - 6}
                  y={cy - 18}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="8"
                >
                  {topRole}
                </text>
                <text
                  x={cx - 6}
                  y={cy + 24}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="8"
                >
                  {bottomRole}
                </text>

                {/* Device Label: ID, Type, W/L & Live Conduction State */}
                <text
                  x={cx + 14}
                  y={cy - 11}
                  fill={devColor}
                  fontSize="10"
                  fontWeight="bold"
                >
                  {m.id} ({m.type.toUpperCase()})
                </text>
                <text
                  x={cx + 14}
                  y={cy + 14}
                  fill="#cbd5e1"
                  fontSize="9"
                >
                  {m.wLambda}λ/{m.lLambda}λ
                </text>
                {showLiveVoltages && (
                  <text
                    x={cx + 14}
                    y={cy + 24}
                    fill={isOn ? '#34d399' : '#f87171'}
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    {isOn ? '● ON' : '○ OFF'}
                  </text>
                )}
              </g>
            </g>
          );
        })}
        {/* ==================== 6. EXTRACTED ON-CHIP PASSIVES (POLY R, MIM & MOM CAPS) ==================== */}
        {passives.length > 0 && (
          <g>
            {mosfets.length > 0 && (
              <line
                x1={28}
                y1={pasStartY - 22}
                x2={width - 28}
                y2={pasStartY - 22}
                stroke="rgba(148,163,184,0.22)"
                strokeWidth={1}
                strokeDasharray="4 4"
              />
            )}
            <text
              x={32}
              y={pasStartY - 7}
              fill="#94a3b8"
              fontSize="9.5"
              fontWeight="bold"
            >
              {lang === 'en'
                ? `ON-CHIP PASSIVES (${passives.length})`
                : `YONGA İÇİ PASİFLER (${passives.length})`}
            </text>
            {passives.map((p, idx) => {
              const col = idx % pasCols;
              const row = Math.floor(idx / pasCols);
              const px = pasStartX + col * pasColSpacing;
              const py = pasStartY + 46 + row * pasRowH;
              const colA = getNetColor(p.netA);
              const colB = getNetColor(p.netB);
              const symColor = p.kind === 'res' ? '#f472b6' : '#38bdf8';
              const hiA = highlightedNetName === p.netA;
              const hiB = highlightedNetName === p.netB;
              return (
                <g key={p.id}>
                  {/* Top terminal wire & clickable net badge */}
                  <g onClick={() => handleClickNetName(p.netA)} className="cursor-pointer">
                    <line
                      x1={px}
                      y1={py - 32}
                      x2={px}
                      y2={py - (p.kind === 'res' ? 16 : 5)}
                      stroke={colA}
                      strokeWidth={hiA ? 3.2 : 2}
                    />
                    <circle cx={px} cy={py - 32} r={3} fill={colA} />
                    <text
                      x={px}
                      y={py - 38}
                      textAnchor="middle"
                      fill={colA}
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      {p.netA === '0' ? 'GND' : p.netA}
                    </text>
                  </g>
                  {/* Bottom terminal wire & clickable net badge */}
                  <g onClick={() => handleClickNetName(p.netB)} className="cursor-pointer">
                    <line
                      x1={px}
                      y1={py + (p.kind === 'res' ? 16 : 5)}
                      x2={px}
                      y2={py + 32}
                      stroke={colB}
                      strokeWidth={hiB ? 3.2 : 2}
                    />
                    <circle cx={px} cy={py + 32} r={3} fill={colB} />
                    <text
                      x={px}
                      y={py + 44}
                      textAnchor="middle"
                      fill={colB}
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      {p.netB === '0' ? 'GND' : p.netB}
                    </text>
                  </g>
                  {/* IEEE Resistor or Capacitor body */}
                  {p.kind === 'res' ? (
                    <polyline
                      points={`${px},${py - 16} ${px + 7},${py - 12} ${px - 7},${py - 6} ${px + 7},${py} ${px - 7},${py + 6} ${px + 7},${py + 12} ${px},${py + 16}`}
                      fill="none"
                      stroke={symColor}
                      strokeWidth={2.2}
                      strokeLinejoin="round"
                    />
                  ) : (
                    <>
                      <line x1={px - 12} y1={py - 5} x2={px + 12} y2={py - 5} stroke={symColor} strokeWidth={2.8} />
                      <line x1={px - 12} y1={py + 5} x2={px + 12} y2={py + 5} stroke={symColor} strokeWidth={2.8} />
                    </>
                  )}
                  <text
                    x={px + 16}
                    y={py - 4}
                    fill={symColor}
                    fontSize="10"
                    fontWeight="bold"
                  >
                    {p.id}
                  </text>
                  <text x={px + 16} y={py + 8} fill="#e2e8f0" fontSize="9.5">
                    {p.valueText}
                  </text>
                  <text x={px + 16} y={py + 19} fill="#64748b" fontSize="8">
                    {p.topology.toUpperCase()}
                  </text>
                </g>
              );
            })}
          </g>
        )}
      </svg>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 p-3.5 space-y-2.5 overflow-y-auto text-xs">
      {/* Prominent Full-Screen Schematic Composer Launch Banner */}
      {onOpenSchematicEditor && (
        <button
          onClick={onOpenSchematicEditor}
          className="w-full p-3 rounded-xl bg-gradient-to-r from-emerald-950/80 via-slate-900 to-teal-950/80 hover:from-emerald-900/80 hover:to-teal-900/80 border border-emerald-500/45 text-left flex items-center justify-between gap-2.5 transition shadow-lg group shrink-0"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0 group-hover:bg-emerald-500/30 transition">
              <Waypoints className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-emerald-200 text-xs flex items-center gap-1.5">
                <span>
                  {lang === 'en'
                    ? 'Open Full-Screen Schematic Composer'
                    : 'Tam Ekran Şema Editörünü Aç'}
                </span>
              </div>
              <div className="text-[10.5px] text-slate-300 truncate">
                {lang === 'en'
                  ? 'Draw CMOS schematics (FET, R, C, Sources, ERC) → Push to Layout'
                  : 'CMOS şema çiz (MOSFET, R, C, Kaynak, ERC) → Layout’a aktar'}
              </div>
            </div>
          </div>
          <Maximize2 className="w-4 h-4 text-emerald-300 shrink-0 group-hover:scale-110 transition" />
        </button>
      )}

      {/* Top Info & Controls Bar */}
      <div className="bg-slate-800/60 border border-slate-700/80 rounded-lg p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-bold text-sky-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {lang === 'en'
                ? 'Live Extracted IEEE CMOS Schematic'
                : 'Canlı Özütlenen IEEE CMOS Devre Şeması'}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
              className="p-1 rounded bg-slate-900 hover:bg-slate-700 text-slate-300 border border-slate-700"
              title={lang === 'en' ? 'Zoom Out' : 'Uzaklaştır'}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setZoom(1)}
              className="p-1 rounded bg-slate-900 hover:bg-slate-700 text-slate-300 border border-slate-700"
              title={lang === 'en' ? 'Reset Zoom' : 'Boyutu Sıfırla'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
              className="p-1 rounded bg-slate-900 hover:bg-slate-700 text-slate-300 border border-slate-700"
              title={lang === 'en' ? 'Zoom In' : 'Yakınlaştır'}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleDownloadSvg}
              className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-700 text-sky-300 border border-slate-700 flex items-center gap-1 font-semibold text-[11px]"
              title={
                lang === 'en'
                  ? 'Export Schematic as SVG vector diagram'
                  : 'Şemayı SVG vektör diyagramı olarak indir'
              }
            >
              <Download className="w-3 h-3" />
              <span>SVG</span>
            </button>
            <button
              onClick={handleDownloadPng}
              className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-700 text-indigo-300 border border-slate-700 flex items-center gap-1 font-semibold text-[11px]"
              title={
                lang === 'en'
                  ? 'Export Schematic as high-res 3× PNG image'
                  : 'Şemayı yüksek çözünürlüklü (3×) PNG görseli olarak indir'
              }
            >
              <Download className="w-3 h-3" />
              <span>PNG</span>
            </button>
            <button
              onClick={() => setIsExpandedModal(true)}
              className="p-1 rounded bg-sky-600/20 hover:bg-sky-600/40 text-sky-300 border border-sky-500/40"
              title={lang === 'en' ? 'Expand Schematic' : 'Tam Ekran Büyüt'}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-300 leading-snug">
          {lang === 'en'
            ? 'Click any MOSFET symbol or wire/port to cross-probe and highlight its physical geometry on the 2D layout.'
            : 'Herhangi bir MOSFET sembolüne veya düğüm hattına tıklayarak 2B serim (layout) üzerindeki fiziksel karşılığını aydınlatın.'}
        </p>

        {/* Smart Hierarchy Level Switcher for Multi-Gate / Big Chips (Block / Gates / Transistors) */}
        {(hasBlockView || hasGateView) && (
          <div className="flex items-center gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-700/80">
            {hasBlockView && (
              <button
                type="button"
                onClick={() => setViewOverride('block')}
                className={`flex-1 px-2 py-1 rounded-md text-[10.5px] font-bold transition ${
                  activeView === 'block'
                    ? 'bg-sky-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lang === 'en' ? 'Block / Arch' : 'Blok Şema'}
              </button>
            )}
            {hasGateView && (
              <button
                type="button"
                onClick={() => setViewOverride('gates')}
                className={`flex-1 px-2 py-1 rounded-md text-[10.5px] font-bold transition ${
                  activeView === 'gates'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lang === 'en'
                  ? `Gates (${recognition.gates.length})`
                  : `Kapılar (${recognition.gates.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewOverride('transistors')}
              className={`flex-1 px-2 py-1 rounded-md text-[10.5px] font-bold transition ${
                activeView === 'transistors'
                  ? 'bg-fuchsia-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {lang === 'en'
                ? `MOS (${mosfets.length})`
                : `MOS (${mosfets.length})`}
            </button>
          </div>
        )}

        <div className="flex items-center gap-4 pt-0.5 text-[11px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white">
            <input
              type="checkbox"
              checked={showLiveVoltages}
              onChange={(e) => setShowLiveVoltages(e.target.checked)}
              className="rounded accent-emerald-500"
            />
            <span>
              {lang === 'en'
                ? 'Live DC Voltages & ON/OFF'
                : 'Canlı DC Gerilim & ON/OFF'}
            </span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white">
            <input
              type="checkbox"
              checked={showBulkTies}
              onChange={(e) => setShowBulkTies(e.target.checked)}
              className="rounded accent-sky-500"
            />
            <span>
              {lang === 'en' ? '4-Terminal Body (B)' : '4-Uçlu Gövde (Bulk)'}
            </span>
          </label>
        </div>
      </div>

      {/* Main Schematic Viewport */}
      {mosfets.length === 0 && passives.length === 0 ? (
        <div className="p-6 text-center bg-slate-800/40 rounded-lg border border-slate-800 text-xs text-slate-400">
          {lang === 'en' ? (
            <>
              No MOSFETs extracted yet. Draw <b>Polysilicon</b> crossing over{' '}
              <b>N+ Diffusion</b> or <b>P+ Diffusion</b> on the layout canvas to
              automatically synthesize the transistor-level schematic.
            </>
          ) : (
            <>
              Henüz transistör özütlenmedi. Otomatik şema sentezi için çizim
              alanında <b>N-Diffusion</b> veya <b>P-Diffusion</b> üstünden{' '}
              <b>Polysilicon</b> geçirin.
            </>
          )}
        </div>
      ) : (
        <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl overflow-auto p-2 flex items-start justify-center min-h-[380px]">
          {activeView === 'block' ? (
            <ArchitecturalBlockSchematic
              lang={lang}
              cellName={cellName}
              recognition={recognition}
              mosfets={mosfets}
              simResult={simResult}
              vddVoltage={vddVoltage}
              showLiveVoltages={showLiveVoltages}
              highlightedNetName={highlightedNetName}
              highlightedMosfetId={highlightedMosfetId}
              onClickNetName={handleClickNetName}
              onClickMosfetId={(id) => onSelectMosfet(highlightedMosfetId === id ? null : id)}
              zoom={zoom}
              svgRef={svgRef}
            />
          ) : activeView === 'gates' ? (
            <GateLevelSchematic
              lang={lang}
              cellName={cellName}
              recognition={recognition}
              mosfets={mosfets}
              simResult={simResult}
              vddVoltage={vddVoltage}
              showLiveVoltages={showLiveVoltages}
              highlightedNetName={highlightedNetName}
              highlightedMosfetId={highlightedMosfetId}
              onClickNetName={handleClickNetName}
              onClickMosfetId={(id) => onSelectMosfet(highlightedMosfetId === id ? null : id)}
              zoom={zoom}
              svgRef={svgRef}
            />
          ) : mosfets.length > 16 ? (
            <GroupedTransistorSchematic
              lang={lang}
              cellName={cellName}
              recognition={recognition}
              mosfets={mosfets}
              simResult={simResult}
              vddVoltage={vddVoltage}
              showLiveVoltages={showLiveVoltages}
              highlightedNetName={highlightedNetName}
              highlightedMosfetId={highlightedMosfetId}
              onClickNetName={handleClickNetName}
              onClickMosfetId={(id) => onSelectMosfet(highlightedMosfetId === id ? null : id)}
              zoom={zoom}
              svgRef={svgRef}
            />
          ) : (
            renderSchematicSvg()
          )}
        </div>
      )}

      {/* Cross-Probe Status Pill */}
      {(highlightedMosfetId || highlightedNetName) && (
        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-[11px]">
          <span className="flex items-center gap-1.5 font-mono font-bold">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>
              {lang === 'en' ? 'Cross-Probing:' : 'Seçili Öğe:'}{' '}
              {highlightedMosfetId
                ? `MOSFET ${highlightedMosfetId}`
                : `Net ${highlightedNetName}`}
            </span>
          </span>
          <button
            onClick={() => {
              onSelectMosfet(null);
              onSelectNet(null);
            }}
            className="text-[10px] underline hover:text-white"
          >
            {lang === 'en' ? 'Clear' : 'Temizle'}
          </button>
        </div>
      )}

      {/* Full-Screen Expanded Schematic Modal (portaled to document.body so sidebar transform never traps fixed inset-0!) */}
      {isExpandedModal &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-6xl h-[92dvh] sm:h-[90dvh] flex flex-col shadow-2xl overflow-hidden vlsi-safe-bottom">
            <div className="px-3 py-2.5 sm:px-4 sm:py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                <span className="font-bold text-xs sm:text-sm text-white truncate">
                  {cellName}
                  <span className="hidden sm:inline">
                    {' '}
                    —{' '}
                    {lang === 'en'
                      ? 'Extracted IEEE CMOS Transistor Schematic'
                      : 'Özütlenen IEEE CMOS Transistör Şeması'}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  onClick={handleDownloadSvg}
                  className="px-2.5 sm:px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">SVG</span>
                  <span className="hidden sm:inline">{lang === 'en' ? 'Download SVG' : 'SVG İndir'}</span>
                </button>
                <button
                  onClick={handleDownloadPng}
                  className="px-2.5 sm:px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">PNG</span>
                  <span className="hidden sm:inline">{lang === 'en' ? 'Download PNG' : 'PNG İndir'}</span>
                </button>
                <button
                  onClick={() => setIsExpandedModal(false)}
                  className="px-2.5 sm:px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs flex items-center gap-1"
                >
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-950 overflow-auto p-3 sm:p-6 flex items-start justify-center">
              {activeView === 'block' ? (
                <ArchitecturalBlockSchematic
                  lang={lang}
                  cellName={cellName}
                  recognition={recognition}
                  mosfets={mosfets}
                  simResult={simResult}
                  vddVoltage={vddVoltage}
                  showLiveVoltages={showLiveVoltages}
                  highlightedNetName={highlightedNetName}
                  highlightedMosfetId={highlightedMosfetId}
                  onClickNetName={handleClickNetName}
                  onClickMosfetId={(id) => onSelectMosfet(highlightedMosfetId === id ? null : id)}
                  zoom={Math.max(1.05, zoom)}
                />
              ) : activeView === 'gates' ? (
                <GateLevelSchematic
                  lang={lang}
                  cellName={cellName}
                  recognition={recognition}
                  mosfets={mosfets}
                  simResult={simResult}
                  vddVoltage={vddVoltage}
                  showLiveVoltages={showLiveVoltages}
                  highlightedNetName={highlightedNetName}
                  highlightedMosfetId={highlightedMosfetId}
                  onClickNetName={handleClickNetName}
                  onClickMosfetId={(id) => onSelectMosfet(highlightedMosfetId === id ? null : id)}
                  zoom={Math.max(1.0, zoom)}
                />
              ) : mosfets.length > 16 ? (
                <GroupedTransistorSchematic
                  lang={lang}
                  cellName={cellName}
                  recognition={recognition}
                  mosfets={mosfets}
                  simResult={simResult}
                  vddVoltage={vddVoltage}
                  showLiveVoltages={showLiveVoltages}
                  highlightedNetName={highlightedNetName}
                  highlightedMosfetId={highlightedMosfetId}
                  onClickNetName={handleClickNetName}
                  onClickMosfetId={(id) => onSelectMosfet(highlightedMosfetId === id ? null : id)}
                  zoom={Math.max(1.0, zoom)}
                />
              ) : (
                renderSchematicSvg()
              )}
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};
