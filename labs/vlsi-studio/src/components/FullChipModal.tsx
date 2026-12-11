import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  Box,
  CircuitBoard,
  Compass,
  Cpu,
  Layers,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  ShieldAlert,
  Sparkles,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import {
  ExtractedMosfet,
  ExtractedNet,
  Language,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import { SimResult } from '../engine/quickSim';
import { PcbEvalBoardView } from './PcbEvalBoardView';
import { JedecOutlineSvg } from './JedecOutlineSvg';

interface FullChipModalProps {
  lang: Language;
  cellName: string;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  tech: TechFile;
  mosfets: ExtractedMosfet[];
  nets: ExtractedNet[];
  simResult?: SimResult;
  simInputMap?: Record<string, boolean>;
  onToggleSimInput?: (netName: string) => void;
  vddVoltage: number;
  onLoadFullChipExample: () => void;
  onClose: () => void;
}

type PadRole = 'VDD' | 'GND' | 'INPUT' | 'OUTPUT' | 'IO' | 'NC';
type PackageFamily = 'qfn' | 'soic' | 'dip' | 'tqfp';

interface JedecPackageSpec {
  id: 'QFN16' | 'QFN32' | 'QFN64' | 'SOIC8' | 'DIP16' | 'TQFP44';
  name: string;
  jedecCode: string;
  family: PackageFamily;
  pinCount: number;
  /** Physical body X width (mm) */
  bodyWmm: number;
  /** Physical body Y height/length (mm) */
  bodyHmm: number;
  /** Body thickness Z (mm) */
  bodyTmm: number;
  /** Tip-to-tip lead span across X (mm) */
  leadSpanXmm: number;
  /** Tip-to-tip lead span across Y (mm) */
  leadSpanYmm: number;
  /** Pin-to-pin pitch (mm) */
  pitchMm: number;
  /** Lead width (mm) */
  leadWidthMm: number;
  /** Exposed thermal pad / die attach paddle (mm) */
  paddleWmm: number;
  paddleHmm: number;
  /** Realistic silicon die size housed in this package (mm) */
  defaultDieWmm: number;
  defaultDieHmm: number;
  /** Typical bond pad pitch on die (µm) */
  diePadPitchUm: number;
  /** Pin layout: 'quad' (4 sides) or 'dual_ns' (top & bottom rows along X like classic horizontal DIP/SOIC) */
  pinLayout: 'quad' | 'dual_ns';
  descriptionEn: string;
  descriptionTr: string;
}

const JEDEC_PACKAGES: JedecPackageSpec[] = [
  {
    id: 'QFN16',
    name: 'QFN-16 (3×3 mm)',
    jedecCode: 'JEDEC MO-220',
    family: 'qfn',
    pinCount: 16,
    bodyWmm: 3.0,
    bodyHmm: 3.0,
    bodyTmm: 0.85,
    leadSpanXmm: 3.0,
    leadSpanYmm: 3.0,
    pitchMm: 0.5,
    leadWidthMm: 0.25,
    paddleWmm: 1.7,
    paddleHmm: 1.7,
    defaultDieWmm: 1.1,
    defaultDieHmm: 1.1,
    diePadPitchUm: 95,
    pinLayout: 'quad',
    descriptionEn: 'Ultra-compact 3×3mm quad flat no-lead SMD (IoT sensors, RF front-ends).',
    descriptionTr: 'Ultra kompakt 3×3mm ayaksız SMD paket (IoT sensör ve RF çipleri).',
  },
  {
    id: 'QFN32',
    name: 'QFN-32 (5×5 mm)',
    jedecCode: 'JEDEC MO-220',
    family: 'qfn',
    pinCount: 32,
    bodyWmm: 5.0,
    bodyHmm: 5.0,
    bodyTmm: 0.85,
    leadSpanXmm: 5.0,
    leadSpanYmm: 5.0,
    pitchMm: 0.5,
    leadWidthMm: 0.25,
    paddleWmm: 3.1,
    paddleHmm: 3.1,
    defaultDieWmm: 2.1,
    defaultDieHmm: 2.1,
    diePadPitchUm: 90,
    pinLayout: 'quad',
    descriptionEn: 'Standard 5×5mm educational shuttle & MCU package (0.50mm pitch).',
    descriptionTr: 'Standart 5×5mm üniversite MPW ve mikrodenetleyici paketi (0.50mm adım).',
  },
  {
    id: 'QFN64',
    name: 'QFN-64 (9×9 mm)',
    jedecCode: 'JEDEC MO-220 (MPW)',
    family: 'qfn',
    pinCount: 64,
    bodyWmm: 9.0,
    bodyHmm: 9.0,
    bodyTmm: 0.9,
    leadSpanXmm: 9.0,
    leadSpanYmm: 9.0,
    pitchMm: 0.5,
    leadWidthMm: 0.25,
    paddleWmm: 5.6,
    paddleHmm: 5.6,
    defaultDieWmm: 3.59,
    defaultDieHmm: 5.19,
    diePadPitchUm: 80,
    pinLayout: 'quad',
    descriptionEn: 'Open-source MPW harness class (9×9mm QFN-64 housing 3.59×5.19mm die).',
    descriptionTr: 'Açık kaynak MPW sınıfı (3.59×5.19mm silisyum zar taşıyan 9×9mm QFN-64).',
  },
  {
    id: 'SOIC8',
    name: 'SOIC-8 (4.9×3.9 mm)',
    jedecCode: 'JEDEC MS-012',
    family: 'soic',
    pinCount: 8,
    bodyWmm: 4.9,
    bodyHmm: 3.9,
    bodyTmm: 1.5,
    leadSpanXmm: 4.9,
    leadSpanYmm: 6.0,
    pitchMm: 1.27,
    leadWidthMm: 0.42,
    paddleWmm: 2.2,
    paddleHmm: 2.0,
    defaultDieWmm: 1.3,
    defaultDieHmm: 1.2,
    diePadPitchUm: 110,
    pinLayout: 'dual_ns',
    descriptionEn: 'Classic 8-pin gull-wing SMD analog IC package (op-amps, comparators, 1.27mm pitch).',
    descriptionTr: 'Klasik 8 bacaklı martı-kanat SMD analog paket (op-amp, karşılaştırıcı, 1.27mm adım).',
  },
  {
    id: 'DIP16',
    name: 'DIP-16 (19.3×6.35 mm)',
    jedecCode: 'JEDEC MS-001',
    family: 'dip',
    pinCount: 16,
    bodyWmm: 19.3,
    bodyHmm: 6.35,
    bodyTmm: 3.3,
    leadSpanXmm: 19.3,
    leadSpanYmm: 7.62,
    pitchMm: 2.54,
    leadWidthMm: 0.55,
    paddleWmm: 4.6,
    paddleHmm: 3.6,
    defaultDieWmm: 2.4,
    defaultDieHmm: 2.0,
    diePadPitchUm: 100,
    pinLayout: 'dual_ns',
    descriptionEn: 'Classic breadboard through-hole IC (2.54mm / 100mil pitch, 7.62mm row spacing).',
    descriptionTr: 'Klasik breadboard bacaklı entegre (2.54mm pin aralığı, 7.62mm sıra mesafesi).',
  },
  {
    id: 'TQFP44',
    name: 'TQFP-44 (10×10 mm)',
    jedecCode: 'JEDEC MS-026',
    family: 'tqfp',
    pinCount: 44,
    bodyWmm: 10.0,
    bodyHmm: 10.0,
    bodyTmm: 1.0,
    leadSpanXmm: 12.0,
    leadSpanYmm: 12.0,
    pitchMm: 0.8,
    leadWidthMm: 0.37,
    paddleWmm: 5.2,
    paddleHmm: 5.2,
    defaultDieWmm: 3.4,
    defaultDieHmm: 3.4,
    diePadPitchUm: 85,
    pinLayout: 'quad',
    descriptionEn: 'Thin Quad Flat Package with 44 gull-wing leads (12×12mm tip-to-tip, 0.80mm pitch).',
    descriptionTr: '44 martı-kanat bacaklı ince dörtgen paket (12×12mm uçtan uca, 0.80mm adım).',
  },
];

interface ChipPadPin {
  pinNumber: number;
  name: string;
  role: PadRole;
  side: 'N' | 'S' | 'W' | 'E';
  /** Die bond pad center in real mm */
  padXmm: number;
  padYmm: number;
  /** ESD & I/O cell center in real mm */
  esdXmm: number;
  esdYmm: number;
  /** Leadframe wirebond stitch point (inner lead finger) in real mm */
  leadInnerXmm: number;
  leadInnerYmm: number;
  /** Outer package lead tip (body edge or gull-wing tip) in real mm */
  leadOuterXmm: number;
  leadOuterYmm: number;
  /** Body edge crossing point in real mm */
  bodyEdgeXmm: number;
  bodyEdgeYmm: number;
  voltage: number;
  wireLengthMm: number;
}

export const FullChipModal: React.FC<FullChipModalProps> = ({
  lang,
  cellName,
  boxes,
  tech,
  mosfets,
  nets,
  simResult,
  simInputMap,
  onToggleSimInput,
  vddVoltage,
  onLoadFullChipExample,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [viewMode, setViewMode] = useState<'3d_package' | 'pcb_board' | '2d_floorplan'>(
    '3d_package'
  );
  const [showPcbLabels, setShowPcbLabels] = useState<boolean>(true);
  const [show3DLabels, setShow3DLabels] = useState<boolean>(true);
  const [pkgId, setPkgId] = useState<JedecPackageSpec['id']>('QFN32');
  const [coreScaleMode, setCoreScaleMode] = useState<'magnified' | 'true_scale'>(
    'magnified'
  );
  const [showEpoxyMold, setShowEpoxyMold] = useState<boolean>(true);
  const [showDimensions, setShowDimensions] = useState<boolean>(true);
  const [showPackageLeads, setShowPackageLeads] = useState<boolean>(true);
  const [showBondWires, setShowBondWires] = useState<boolean>(true);
  const [showPassivation, setShowPassivation] = useState<boolean>(true);
  const [showPowerRings, setShowPowerRings] = useState<boolean>(true);
  const [showEsdCells, setShowEsdCells] = useState<boolean>(true);
  const [animateSignals, setAnimateSignals] = useState<boolean>(true);
  const [selectedPin, setSelectedPin] = useState<number | null>(null);

  const pkg = useMemo(
    () => JEDEC_PACKAGES.find((p) => p.id === pkgId) || JEDEC_PACKAGES[1],
    [pkgId]
  );

  // 3D Camera state (zoom is in px per mm! Auto-scales cleanly when switching packages)
  const [yaw, setYaw] = useState<number>(-0.58);
  const [pitch, setPitch] = useState<number>(0.68);
  const [zoomMul, setZoomMul] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 12 });

  const [animPhase, setAnimPhase] = useState<number>(0);

  useEffect(() => {
    if (!animateSignals) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setAnimPhase((prev) => (prev + dt * 0.45) % 1);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animateSignals]);

  // Reset pan & zoomMul cleanly when switching JEDEC package
  const handleSelectPackage = (nextId: JedecPackageSpec['id']) => {
    setPkgId(nextId);
    setZoomMul(1.0);
    setPan({ x: 0, y: 12 });
    setSelectedPin(null);
  };

  // Mouse interaction state
  const [dragMode, setDragMode] = useState<'orbit' | 'pan' | null>(null);
  const [dragStart, setDragStart] = useState<{
    x: number;
    y: number;
    yaw: number;
    pitch: number;
    panX: number;
    panY: number;
  }>({ x: 0, y: 0, yaw: 0, pitch: 0, panX: 0, panY: 0 });

  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({
    w: 920,
    h: 620,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;
    const updateSize = () => {
      if (!canvas.parentElement) return;
      const w = canvas.parentElement.clientWidth;
      const h = canvas.parentElement.clientHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        setCanvasSize({ w, h });
      }
    };
    const ro = new ResizeObserver(updateSize);
    ro.observe(canvas.parentElement);
    updateSize();
    return () => ro.disconnect();
  }, [viewMode]);

  // Compute physical core layout dimensions in µm & mm!
  const physicalMetrics = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, b.x1, b.x2);
      maxX = Math.max(maxX, b.x1, b.x2);
      minY = Math.min(minY, b.y1, b.y2);
      maxY = Math.max(maxY, b.y1, b.y2);
    }
    const spanXLambda = boxes.length > 0 ? Math.max(1, maxX - minX) : 20;
    const spanYLambda = boxes.length > 0 ? Math.max(1, maxY - minY) : 20;
    const coreWUm = spanXLambda * tech.lambdaUm;
    const coreHUm = spanYLambda * tech.lambdaUm;
    const coreAreaUm2 = coreWUm * coreHUm;
    const dieWmm = pkg.defaultDieWmm;
    const dieHmm = pkg.defaultDieHmm;
    const dieAreaMm2 = dieWmm * dieHmm;
    const pkgAreaMm2 = pkg.leadSpanXmm * pkg.leadSpanYmm;
    const dieToPkgPct = (dieAreaMm2 / pkgAreaMm2) * 100;
    const coreAreaMm2 = coreAreaUm2 / 1e6;
    const copiesPerDie = Math.max(
      1,
      Math.floor((dieAreaMm2 * 0.65) / Math.max(1e-9, coreAreaMm2))
    );
    return {
      minX,
      minY,
      maxX,
      maxY,
      spanXLambda,
      spanYLambda,
      coreWUm,
      coreHUm,
      coreAreaUm2,
      dieWmm,
      dieHmm,
      dieAreaMm2,
      pkgAreaMm2,
      dieToPkgPct,
      copiesPerDie,
    };
  }, [boxes, tech.lambdaUm, pkg]);

  // Build JEDEC-accurate Pinout & 3D mm coordinates for the chosen package
  const chipPins = useMemo<ChipPadPin[]>(() => {
    const labeled = nets.filter((n) => n.isLabeled);
    const inputNets = labeled.filter(
      (n) =>
        !n.isGround &&
        !n.isSupply &&
        !['OUT', 'Y', 'Z', 'Q', 'SUM', 'COUT', 'DOUT', 'VOUT', 'DRAIN'].includes(
          n.name.toUpperCase()
        )
    );
    const outputNets = labeled.filter((n) =>
      ['OUT', 'Y', 'Z', 'Q', 'SUM', 'COUT', 'DOUT', 'VOUT', 'DRAIN'].includes(
        n.name.toUpperCase()
      )
    );

    const getV = (name: string, role: PadRole): number => {
      if (role === 'VDD') return vddVoltage;
      if (role === 'GND') return 0;
      if (simResult && name in simResult.nodeVoltages) {
        return simResult.nodeVoltages[name];
      }
      if (simInputMap && name in simInputMap) {
        return simInputMap[name] ? vddVoltage : 0;
      }
      return role === 'OUTPUT' ? vddVoltage : 0;
    };

    const dieHalfW = pkg.defaultDieWmm / 2;
    const dieHalfH = pkg.defaultDieHmm / 2;
    const padInset = Math.min(0.16, Math.min(dieHalfW, dieHalfH) * 0.16);
    const esdInset = Math.min(0.32, Math.min(dieHalfW, dieHalfH) * 0.30);

    const rawPins: Array<{
      pinNumber: number;
      side: 'N' | 'S' | 'W' | 'E';
      padXmm: number;
      padYmm: number;
      esdXmm: number;
      esdYmm: number;
      leadInnerXmm: number;
      leadInnerYmm: number;
      leadOuterXmm: number;
      leadOuterYmm: number;
      bodyEdgeXmm: number;
      bodyEdgeYmm: number;
    }> = [];

    if (pkg.pinLayout === 'dual_ns') {
      // Classic JEDEC Dual-in-line numbering (CCW): Bottom row left->right (1..N/2), Top row right->left (N/2+1..N)
      const perSide = pkg.pinCount / 2;
      const rowSpanX = (perSide - 1) * pkg.pitchMm;
      const bodyHalfH = pkg.bodyHmm / 2;
      const outerHalfH = pkg.leadSpanYmm / 2;
      const innerHalfH = Math.max(dieHalfH + 0.35, pkg.paddleHmm / 2 + 0.28);

      // Bottom (South) row: pins 1..perSide left-to-right
      for (let i = 0; i < perSide; i++) {
        const pinNum = i + 1;
        const t = perSide > 1 ? i / (perSide - 1) - 0.5 : 0; // -0.5..+0.5
        const outerX = t * rowSpanX;
        const padX = t * (dieHalfW * 1.48);
        const leadInnerX = outerX * 0.42 + padX * 0.58;
        rawPins.push({
          pinNumber: pinNum,
          side: 'S',
          padXmm: padX,
          padYmm: -dieHalfH + padInset,
          esdXmm: padX,
          esdYmm: -dieHalfH + esdInset,
          leadInnerXmm: leadInnerX,
          leadInnerYmm: -innerHalfH,
          bodyEdgeXmm: outerX,
          bodyEdgeYmm: -bodyHalfH,
          leadOuterXmm: outerX,
          leadOuterYmm: -outerHalfH,
        });
      }
      // Top (North) row: pins perSide+1..pinCount right-to-left
      for (let i = 0; i < perSide; i++) {
        const pinNum = perSide + i + 1;
        const t = perSide > 1 ? 0.5 - i / (perSide - 1) : 0; // +0.5..-0.5
        const outerX = t * rowSpanX;
        const padX = t * (dieHalfW * 1.48);
        const leadInnerX = outerX * 0.42 + padX * 0.58;
        rawPins.push({
          pinNumber: pinNum,
          side: 'N',
          padXmm: padX,
          padYmm: dieHalfH - padInset,
          esdXmm: padX,
          esdYmm: dieHalfH - esdInset,
          leadInnerXmm: leadInnerX,
          leadInnerYmm: innerHalfH,
          bodyEdgeXmm: outerX,
          bodyEdgeYmm: bodyHalfH,
          leadOuterXmm: outerX,
          leadOuterYmm: outerHalfH,
        });
      }
    } else {
      // Quad JEDEC CCW numbering: West (top->bottom 1..k), South (left->right), East (bottom->top), North (right->left)
      const perSide = pkg.pinCount / 4;
      const sideSpan = (perSide - 1) * pkg.pitchMm;
      const bodyHalfW = pkg.bodyWmm / 2;
      const bodyHalfH = pkg.bodyHmm / 2;
      const outerHalfW = pkg.leadSpanXmm / 2;
      const outerHalfH = pkg.leadSpanYmm / 2;
      const innerHalfW = Math.max(dieHalfW + 0.32, pkg.paddleWmm / 2 + 0.25);
      const innerHalfH = Math.max(dieHalfH + 0.32, pkg.paddleHmm / 2 + 0.25);

      let pNum = 1;
      // West (top -> bottom)
      for (let i = 0; i < perSide; i++) {
        const t = perSide > 1 ? 0.5 - i / (perSide - 1) : 0;
        const outerY = t * sideSpan;
        const padY = t * (dieHalfH * 1.56);
        rawPins.push({
          pinNumber: pNum++,
          side: 'W',
          padXmm: -dieHalfW + padInset,
          padYmm: padY,
          esdXmm: -dieHalfW + esdInset,
          esdYmm: padY,
          leadInnerXmm: -innerHalfW,
          leadInnerYmm: outerY * 0.72 + padY * 0.28,
          bodyEdgeXmm: -bodyHalfW,
          bodyEdgeYmm: outerY,
          leadOuterXmm: -outerHalfW,
          leadOuterYmm: outerY,
        });
      }
      // South (left -> right)
      for (let i = 0; i < perSide; i++) {
        const t = perSide > 1 ? i / (perSide - 1) - 0.5 : 0;
        const outerX = t * sideSpan;
        const padX = t * (dieHalfW * 1.56);
        rawPins.push({
          pinNumber: pNum++,
          side: 'S',
          padXmm: padX,
          padYmm: -dieHalfH + padInset,
          esdXmm: padX,
          esdYmm: -dieHalfH + esdInset,
          leadInnerXmm: outerX * 0.72 + padX * 0.28,
          leadInnerYmm: -innerHalfH,
          bodyEdgeXmm: outerX,
          bodyEdgeYmm: -bodyHalfH,
          leadOuterXmm: outerX,
          leadOuterYmm: -outerHalfH,
        });
      }
      // East (bottom -> top)
      for (let i = 0; i < perSide; i++) {
        const t = perSide > 1 ? i / (perSide - 1) - 0.5 : 0;
        const outerY = t * sideSpan;
        const padY = t * (dieHalfH * 1.56);
        rawPins.push({
          pinNumber: pNum++,
          side: 'E',
          padXmm: dieHalfW - padInset,
          padYmm: padY,
          esdXmm: dieHalfW - esdInset,
          esdYmm: padY,
          leadInnerXmm: innerHalfW,
          leadInnerYmm: outerY * 0.72 + padY * 0.28,
          bodyEdgeXmm: bodyHalfW,
          bodyEdgeYmm: outerY,
          leadOuterXmm: outerHalfW,
          leadOuterYmm: outerY,
        });
      }
      // North (right -> left)
      for (let i = 0; i < perSide; i++) {
        const t = perSide > 1 ? 0.5 - i / (perSide - 1) : 0;
        const outerX = t * sideSpan;
        const padX = t * (dieHalfW * 1.56);
        rawPins.push({
          pinNumber: pNum++,
          side: 'N',
          padXmm: padX,
          padYmm: dieHalfH - padInset,
          esdXmm: padX,
          esdYmm: dieHalfH - esdInset,
          leadInnerXmm: outerX * 0.72 + padX * 0.28,
          leadInnerYmm: innerHalfH,
          bodyEdgeXmm: outerX,
          bodyEdgeYmm: bodyHalfH,
          leadOuterXmm: outerX,
          leadOuterYmm: outerHalfH,
        });
      }
    }

    // Assign electrical functions realistically:
    // VDD & GND power/ground pins at canonical corners/centers, inputs on West/South, outputs on East/North!
    const total = rawPins.length;
    const assigned = new Map<number, { name: string; role: PadRole }>();

    // Power & ground distribution (1 pair for 8-pin, 2 pairs for 16-32 pin, 4 pairs for 44-64 pin)
    assigned.set(1, { name: 'VDD', role: 'VDD' });
    assigned.set(Math.floor(total / 2), { name: 'GND', role: 'GND' });
    if (total >= 16) {
      assigned.set(Math.floor(total / 2) + 1, { name: 'VDD_IO', role: 'VDD' });
      assigned.set(total, { name: 'VSS_SUB', role: 'GND' });
    }
    if (total >= 44) {
      assigned.set(Math.floor(total / 4), { name: 'GND_IO', role: 'GND' });
      assigned.set(Math.floor((total * 3) / 4), { name: 'VDD_CORE', role: 'VDD' });
    }

    // Assign all user inputs
    const inPool = inputNets.length > 0 ? inputNets.map((n) => n.name) : ['IN'];
    let inIdx = 0;
    for (let idx = 1; idx <= total && inIdx < inPool.length; idx++) {
      if (!assigned.has(idx)) {
        assigned.set(idx, { name: inPool[inIdx++], role: 'INPUT' });
      }
    }

    // Assign all user outputs (centered on opposite side, spaced cleanly away from VDD_IO!)
    const outPool = outputNets.length > 0 ? outputNets.map((n) => n.name) : ['OUT'];
    let outIdx = 0;
    const outStart = Math.max(2, Math.floor(total * 0.625));
    for (let k = 0; k < total && outIdx < outPool.length; k++) {
      const idx = ((outStart + k - 1) % total) + 1;
      if (!assigned.has(idx)) {
        assigned.set(idx, { name: outPool[outIdx++], role: 'OUTPUT' });
      }
    }

    // Remaining pins become GPIO_k or NC
    let ioIdx = 0;
    return rawPins.map((rp) => {
      const info = assigned.get(rp.pinNumber) || {
        name: ioIdx < 16 ? `GPIO${ioIdx++}` : 'NC',
        role: (ioIdx <= 16 ? 'IO' : 'NC') as PadRole,
      };
      const wireLengthMm = Math.hypot(
        rp.leadInnerXmm - rp.padXmm,
        rp.leadInnerYmm - rp.padYmm
      );
      return {
        ...rp,
        name: info.name,
        role: info.role,
        voltage: getV(info.name, info.role),
        wireLengthMm,
      };
    });
  }, [pkg, nets, simResult, simInputMap, vddVoltage]);

  // Normalize user's core boxes into real mm coordinates inside the Silicon Die!
  const coreBoxesMm = useMemo(() => {
    if (boxes.length === 0) return [];
    const { minX, minY, maxX, maxY, spanXLambda, spanYLambda, dieWmm, dieHmm } =
      physicalMetrics;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    // Magnified mode fits cleanly inside the inner core cavity (~42% of die); True Scale uses real µm -> mm!
    const coreCavityWmm = dieWmm * 0.42;
    const coreCavityHmm = dieHmm * 0.42;
    const magScale = Math.min(coreCavityWmm / spanXLambda, coreCavityHmm / spanYLambda);
    const trueScale = tech.lambdaUm / 1000; // 1λ in mm!
    const scale = coreScaleMode === 'true_scale' ? trueScale : magScale;

    const zBase = 0.28; // top of silicon wafer (mm)
    const layerZ: Record<string, { z1: number; z2: number }> = {
      nwell: { z1: zBase - 0.04, z2: zBase + 0.005 },
      ndiff: { z1: zBase - 0.02, z2: zBase + 0.01 },
      pdiff: { z1: zBase - 0.02, z2: zBase + 0.01 },
      ntap: { z1: zBase - 0.02, z2: zBase + 0.01 },
      ptap: { z1: zBase - 0.02, z2: zBase + 0.01 },
      poly: { z1: zBase + 0.01, z2: zBase + 0.03 },
      contact: { z1: zBase + 0.01, z2: zBase + 0.05 },
      metal1: { z1: zBase + 0.05, z2: zBase + 0.075 },
      via1: { z1: zBase + 0.075, z2: zBase + 0.095 },
      metal2: { z1: zBase + 0.095, z2: zBase + 0.12 },
      via2: { z1: zBase + 0.12, z2: zBase + 0.14 },
      metal3: { z1: zBase + 0.14, z2: zBase + 0.165 },
      via3: { z1: zBase + 0.165, z2: zBase + 0.185 },
      metal4: { z1: zBase + 0.185, z2: zBase + 0.21 },
      via4: { z1: zBase + 0.21, z2: zBase + 0.23 },
      metal5: { z1: zBase + 0.23, z2: zBase + 0.255 },
      via5: { z1: zBase + 0.255, z2: zBase + 0.275 },
      metal6: { z1: zBase + 0.275, z2: zBase + 0.3 },
    };

    const skipTinyCuts = boxes.length > 600;
    const renderBoxes = skipTinyCuts
      ? boxes.filter(
          (b) =>
            b.layer !== 'contact' &&
            b.layer !== 'via1' &&
            b.layer !== 'via2' &&
            b.layer !== 'via3' &&
            b.layer !== 'via4' &&
            b.layer !== 'via5'
        )
      : boxes;

    return renderBoxes.map((b) => {
      const bx1 = (Math.min(b.x1, b.x2) - cx) * scale;
      const bx2 = (Math.max(b.x1, b.x2) - cx) * scale;
      const by1 = (Math.min(b.y1, b.y2) - cy) * scale;
      const by2 = (Math.max(b.y1, b.y2) - cy) * scale;
      const lz = layerZ[b.layer] || { z1: zBase + 0.05, z2: zBase + 0.08 };
      return {
        id: b.id,
        x1: bx1,
        x2: bx2,
        y1: by1,
        y2: by2,
        z1: lz.z1,
        z2: lz.z2,
        color: tech.layers[b.layer]?.color || '#38bdf8',
        borderColor: tech.layers[b.layer]?.borderColor || '#93c5fd',
      };
    });
  }, [boxes, physicalMetrics, tech.lambdaUm, tech.layers, coreScaleMode]);

  // Dynamic base pixels-per-mm so any JEDEC package (3mm QFN-16 up to 19.3mm DIP-16) fits cleanly!
  const pxPerMm = useMemo(() => {
    const maxSpan = Math.max(pkg.leadSpanXmm, pkg.leadSpanYmm);
    const fitPx = Math.min(canvasSize.w, canvasSize.h) * 0.66;
    return (fitPx / Math.max(2.5, maxSpan)) * zoomMul;
  }, [pkg.leadSpanXmm, pkg.leadSpanYmm, canvasSize.w, canvasSize.h, zoomMul]);

  const project3D = useCallback(
    (xMm: number, yMm: number, zMm: number): { sx: number; sy: number; depth: number } => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const rx = xMm * cosY - yMm * sinY;
      const ry = xMm * sinY + yMm * cosY;

      const sx = rx * pxPerMm + canvasSize.w / 2 + pan.x;
      const sy = (-ry * sinP - zMm * cosP) * pxPerMm + canvasSize.h / 2 + pan.y;
      const depth = ry * cosP - zMm * sinP;
      return { sx, sy, depth };
    },
    [yaw, pitch, pxPerMm, canvasSize, pan]
  );

  // Render Real-Scale 3D JEDEC IC Package + Silicon Die + Wirebonds
  useEffect(() => {
    if (viewMode !== '3d_package') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { w, h } = canvasSize;
    ctx.clearRect(0, 0, w, h);

    // Background Gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#040711');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle 1mm reference grid on PCB floor plane (z = -0.35mm)
    const gridExtent = Math.ceil(Math.max(pkg.leadSpanXmm, pkg.leadSpanYmm) * 0.85);
    ctx.save();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.25)';
    ctx.lineWidth = 1;
    for (let g = -gridExtent; g <= gridExtent; g++) {
      const a = project3D(g, -gridExtent, -0.35);
      const b = project3D(g, gridExtent, -0.35);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
      const c = project3D(-gridExtent, g, -0.35);
      const d = project3D(gridExtent, g, -0.35);
      ctx.beginPath();
      ctx.moveTo(c.sx, c.sy);
      ctx.lineTo(d.sx, d.sy);
      ctx.stroke();
    }
    ctx.restore();

    const drawPrism = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      z1: number,
      z2: number,
      topColor: string,
      sideColor: string,
      strokeColor: string | null = null,
      lineWidth = 1
    ) => {
      const p000 = project3D(x1, y1, z1);
      const p100 = project3D(x2, y1, z1);
      const p110 = project3D(x2, y2, z1);
      const p010 = project3D(x1, y2, z1);

      const p001 = project3D(x1, y1, z2);
      const p101 = project3D(x2, y1, z2);
      const p111 = project3D(x2, y2, z2);
      const p011 = project3D(x1, y2, z2);

      const quad = (
        pts: Array<{ sx: number; sy: number }>,
        fill: string,
        stroke: string | null
      ) => {
        ctx.beginPath();
        ctx.moveTo(pts[0].sx, pts[0].sy);
        ctx.lineTo(pts[1].sx, pts[1].sy);
        ctx.lineTo(pts[2].sx, pts[2].sy);
        ctx.lineTo(pts[3].sx, pts[3].sy);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        }
      };

      const viewDirX = Math.sin(yaw) * Math.cos(pitch);
      const viewDirY = Math.cos(yaw) * Math.cos(pitch);

      if (viewDirX > 0) {
        quad([p000, p010, p011, p001], sideColor, strokeColor);
      } else {
        quad([p100, p110, p111, p101], sideColor, strokeColor);
      }
      if (viewDirY > 0) {
        quad([p000, p100, p101, p001], sideColor, strokeColor);
      } else {
        quad([p010, p110, p111, p011], sideColor, strokeColor);
      }
      quad([p001, p101, p111, p011], topColor, strokeColor);
    };

    const bodyHalfW = pkg.bodyWmm / 2;
    const bodyHalfH = pkg.bodyHmm / 2;
    const padlHalfW = pkg.paddleWmm / 2;
    const padlHalfH = pkg.paddleHmm / 2;
    const dieHalfW = pkg.defaultDieWmm / 2;
    const dieHalfH = pkg.defaultDieHmm / 2;

    // 1. Molded Epoxy Package Lower Substrate / Base
    if (showPackageLeads) {
      drawPrism(
        -bodyHalfW,
        -bodyHalfH,
        bodyHalfW,
        bodyHalfH,
        -0.32,
        -0.06,
        'rgba(15, 23, 42, 0.94)',
        'rgba(30, 41, 59, 0.96)',
        '#475569',
        1.2
      );

      // Pin 1 Reference Dot (bottom-left corner on JEDEC package!)
      const pin1Dot = project3D(-bodyHalfW + 0.35, -bodyHalfH + 0.35, -0.04);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pin1Dot.sx, pin1Dot.sy, Math.max(3, 0.14 * pxPerMm), 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.restore();

      // Copper Die-Attach Thermal Paddle (Exposed Pad)
      drawPrism(
        -padlHalfW,
        -padlHalfH,
        padlHalfW,
        padlHalfH,
        -0.06,
        0.02,
        '#b45309',
        '#78350f',
        '#f59e0b',
        1.0
      );

      // Authentic JEDEC Leadframe Fingers & External Package Legs
      const halfLw = pkg.leadWidthMm / 2;
      for (const pin of chipPins) {
        const isHi = selectedPin === pin.pinNumber;
        const topC = isHi ? '#fde047' : '#cbd5e1';
        const sideC = isHi ? '#eab308' : '#64748b';
        const strC = isHi ? '#ffffff' : '#94a3b8';

        // Inner leadframe finger (from bond stitch point to body edge)
        const pIn = project3D(pin.leadInnerXmm, pin.leadInnerYmm, 0.04);
        const pEdge = project3D(pin.bodyEdgeXmm, pin.bodyEdgeYmm, 0.04);
        ctx.save();
        ctx.strokeStyle = isHi ? '#fde047' : '#cbd5e1';
        ctx.lineWidth = Math.max(1.8, pkg.leadWidthMm * pxPerMm * 0.85);
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(pIn.sx, pIn.sy);
        ctx.lineTo(pEdge.sx, pEdge.sy);
        ctx.stroke();
        ctx.restore();

        // Outer package pad / gull-wing / DIP leg
        if (pkg.family === 'qfn') {
          const isNS = pin.side === 'N' || pin.side === 'S';
          const padLen = 0.38;
          const x1 = isNS ? pin.bodyEdgeXmm - halfLw : pin.side === 'W' ? pin.bodyEdgeXmm : pin.bodyEdgeXmm - padLen;
          const x2 = isNS ? pin.bodyEdgeXmm + halfLw : pin.side === 'W' ? pin.bodyEdgeXmm + padLen : pin.bodyEdgeXmm;
          const y1 = !isNS ? pin.bodyEdgeYmm - halfLw : pin.side === 'S' ? pin.bodyEdgeYmm : pin.bodyEdgeYmm - padLen;
          const y2 = !isNS ? pin.bodyEdgeYmm + halfLw : pin.side === 'S' ? pin.bodyEdgeYmm + padLen : pin.bodyEdgeYmm;
          drawPrism(x1, y1, x2, y2, -0.06, 0.07, topC, sideC, strC, 0.9);
        } else if (pkg.family === 'soic' || pkg.family === 'tqfp') {
          // Real bent gull-wing SMD leg extending beyond mold body!
          const isNS = pin.side === 'N' || pin.side === 'S';
          const x1 = Math.min(pin.bodyEdgeXmm, pin.leadOuterXmm) - (isNS ? halfLw : 0);
          const x2 = Math.max(pin.bodyEdgeXmm, pin.leadOuterXmm) + (isNS ? halfLw : 0);
          const y1 = Math.min(pin.bodyEdgeYmm, pin.leadOuterYmm) - (!isNS ? halfLw : 0);
          const y2 = Math.max(pin.bodyEdgeYmm, pin.leadOuterYmm) + (!isNS ? halfLw : 0);
          // Upper shoulder
          drawPrism(x1, y1, x2, y2, -0.18, 0.04, topC, sideC, strC, 0.8);
          // Downward gull-wing foot at outer tip
          const fx1 = isNS ? pin.leadOuterXmm - halfLw : pin.leadOuterXmm - 0.25;
          const fx2 = isNS ? pin.leadOuterXmm + halfLw : pin.leadOuterXmm + 0.25;
          const fy1 = !isNS ? pin.leadOuterYmm - halfLw : pin.leadOuterYmm - 0.25;
          const fy2 = !isNS ? pin.leadOuterYmm + halfLw : pin.leadOuterYmm + 0.25;
          drawPrism(fx1, fy1, fx2, fy2, -0.35, -0.15, topC, sideC, strC, 0.8);
        } else if (pkg.family === 'dip') {
          // Real through-hole DIP-16 shoulder + downward PCB pin!
          drawPrism(
            pin.leadOuterXmm - halfLw * 1.15,
            Math.min(pin.bodyEdgeYmm, pin.leadOuterYmm),
            pin.leadOuterXmm + halfLw * 1.15,
            Math.max(pin.bodyEdgeYmm, pin.leadOuterYmm),
            -0.1,
            0.12,
            topC,
            sideC,
            strC,
            0.9
          );
          // Vertical through-hole pin leg (3.2mm deep)
          drawPrism(
            pin.leadOuterXmm - halfLw * 0.75,
            pin.leadOuterYmm - 0.16,
            pin.leadOuterXmm + halfLw * 0.75,
            pin.leadOuterYmm + 0.16,
            -2.4,
            0.05,
            topC,
            sideC,
            strC,
            0.8
          );
        }

        // Draw pin labels for active non-GPIO pins (or selected pin) so 64-pin QFN stays uncluttered!
        const shouldLabel =
          show3DLabels &&
          (isHi ||
            pkg.pinCount <= 16 ||
            pin.role === 'VDD' ||
            pin.role === 'GND' ||
            pin.role === 'INPUT' ||
            pin.role === 'OUTPUT');
        if (shouldLabel) {
          const basePush = pkg.family === 'qfn' ? 0.52 : 0.72;
          const outPush = basePush + (pin.pinNumber % 2 === 0 ? 0.45 : 0);
          const lblX =
            pin.side === 'W'
              ? pin.leadOuterXmm - outPush
              : pin.side === 'E'
              ? pin.leadOuterXmm + outPush
              : pin.leadOuterXmm;
          const lblY =
            pin.side === 'S'
              ? pin.leadOuterYmm - outPush
              : pin.side === 'N'
              ? pin.leadOuterYmm + outPush
              : pin.leadOuterYmm;
          const pLbl = project3D(lblX, lblY, 0.08);
          ctx.save();
          ctx.font = 'bold 9.5px monospace';
          const txt =
            pin.role === 'INPUT' || pin.role === 'OUTPUT' || isHi
              ? `#${pin.pinNumber} ${pin.name} (${pin.voltage.toFixed(1)}V)`
              : `#${pin.pinNumber} ${pin.name}`;
          const tw = ctx.measureText(txt).width;
          ctx.fillStyle = isHi ? 'rgba(120, 53, 15, 0.95)' : 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle =
            pin.role === 'VDD'
              ? '#f59e0b'
              : pin.role === 'GND'
              ? '#38bdf8'
              : pin.role === 'INPUT'
              ? '#34d399'
              : pin.role === 'OUTPUT'
              ? '#c084fc'
              : '#475569';
          ctx.lineWidth = isHi ? 1.8 : 1.0;
          ctx.beginPath();
          ctx.roundRect(pLbl.sx - tw / 2 - 4, pLbl.sy - 8, tw + 8, 14, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(txt, pLbl.sx - tw / 2, pLbl.sy + 2);
          ctx.restore();
        }
      }
    }

    // 2. Real-Scale Silicon Die Wafer (thickness ~0.28mm = 280µm back-ground wafer!)
    drawPrism(
      -dieHalfW,
      -dieHalfH,
      dieHalfW,
      dieHalfH,
      0.02,
      0.28,
      '#1e293b',
      '#0f172a',
      '#64748b',
      1.3
    );

    // Metallic Die Seal Ring (Crack Stop)
    const srPad = 0.04;
    const srPts = [
      project3D(-dieHalfW + srPad, -dieHalfH + srPad, 0.29),
      project3D(dieHalfW - srPad, -dieHalfH + srPad, 0.29),
      project3D(dieHalfW - srPad, dieHalfH - srPad, 0.29),
      project3D(-dieHalfW + srPad, dieHalfH - srPad, 0.29),
    ];
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(srPts[0].sx, srPts[0].sy);
    for (let i = 1; i < 4; i++) ctx.lineTo(srPts[i].sx, srPts[i].sy);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // 3. Perimeter VDD (Outer) & GND (Inner) Power Rings
    if (showPowerRings) {
      const rVddW = dieHalfW * 0.56;
      const rVddH = dieHalfH * 0.56;
      const rGndW = dieHalfW * 0.49;
      const rGndH = dieHalfH * 0.49;
      const rw = Math.max(0.025, Math.min(dieHalfW, dieHalfH) * 0.032);

      const drawRectRing = (
        rx: number,
        ry: number,
        z1: number,
        z2: number,
        tC: string,
        sC: string,
        bC: string
      ) => {
        drawPrism(-rx - rw, -ry - rw, rx + rw, -ry + rw, z1, z2, tC, sC, bC, 0.8);
        drawPrism(-rx - rw, ry - rw, rx + rw, ry + rw, z1, z2, tC, sC, bC, 0.8);
        drawPrism(-rx - rw, -ry + rw, -rx + rw, ry - rw, z1, z2, tC, sC, bC, 0.8);
        drawPrism(rx - rw, -ry + rw, rx + rw, ry - rw, z1, z2, tC, sC, bC, 0.8);
      };
      drawRectRing(rVddW, rVddH, 0.30, 0.35, '#f59e0b', '#b45309', '#fde047');
      drawRectRing(rGndW, rGndH, 0.29, 0.33, '#0284c7', '#0369a1', '#7dd3fc');
    }

    // 4. Core CMOS Circuit Geometry
    if (coreScaleMode === 'magnified') {
      for (const cb of coreBoxesMm) {
        drawPrism(cb.x1, cb.y1, cb.x2, cb.y2, cb.z1, cb.z2, cb.color, cb.color, cb.borderColor, 0.6);
      }
    } else {
      // True Silicon 1:1 mm Scale: render actual physical µm reticle + glowing laser callout!
      const cHalfWmm = Math.max(0.008, physicalMetrics.coreWUm / 2000);
      const cHalfHmm = Math.max(0.008, physicalMetrics.coreHUm / 2000);
      drawPrism(
        -cHalfWmm,
        -cHalfHmm,
        cHalfWmm,
        cHalfHmm,
        0.29,
        0.36,
        '#22d3ee',
        '#0284c7',
        '#ffffff',
        1.2
      );
      if (show3DLabels) {
        const pCenter = project3D(0, 0, 0.38);
        ctx.save();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(pCenter.sx, pCenter.sy, 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(pCenter.sx + 10, pCenter.sy + 10);
        ctx.lineTo(pCenter.sx + 42, pCenter.sy + 32);
        ctx.stroke();
        const tag = `Actual Core: ${physicalMetrics.coreWUm.toFixed(1)}×${physicalMetrics.coreHUm.toFixed(1)} µm (${physicalMetrics.copiesPerDie.toLocaleString()}× fit on die!)`;
        ctx.font = 'bold 10.5px monospace';
        const tw = ctx.measureText(tag).width;
        ctx.fillStyle = 'rgba(8, 47, 73, 0.94)';
        ctx.strokeStyle = '#22d3ee';
        ctx.beginPath();
        ctx.roundRect(pCenter.sx + 42, pCenter.sy + 22, tw + 12, 20, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#67e8f9';
        ctx.fillText(tag, pCenter.sx + 48, pCenter.sy + 36);
        ctx.restore();
      }
    }

    // 5. Die Bond Pads (75µm × 75µm = 0.075mm scaled visually to crisp pad ring) + ESD Cells
    const padHalfMm = Math.min(0.09, Math.max(0.045, (pkg.diePadPitchUm / 1000) * 0.42));
    for (const pin of chipPins) {
      // Metal trace from pad -> ESD -> core/ring
      const pPad = project3D(pin.padXmm, pin.padYmm, 0.33);
      const pEsd = project3D(pin.esdXmm, pin.esdYmm, 0.33);
      ctx.save();
      ctx.strokeStyle =
        pin.role === 'VDD'
          ? '#fbbf24'
          : pin.role === 'GND'
          ? '#38bdf8'
          : pin.role === 'INPUT'
          ? '#34d399'
          : pin.role === 'OUTPUT'
          ? '#c084fc'
          : '#475569';
      ctx.lineWidth = pin.role === 'NC' || pin.role === 'IO' ? 1.0 : 2.0;
      ctx.beginPath();
      ctx.moveTo(pPad.sx, pPad.sy);
      ctx.lineTo(pEsd.sx, pEsd.sy);
      ctx.stroke();
      ctx.restore();

      if (showEsdCells) {
        const eh = padHalfMm * 0.72;
        drawPrism(
          pin.esdXmm - eh,
          pin.esdYmm - eh,
          pin.esdXmm + eh,
          pin.esdYmm + eh,
          0.27,
          0.32,
          '#16a34a',
          '#15803d',
          '#4ade80',
          0.6
        );
      }

      // Bond Pad Stack + Shiny Al/Au Glass-Cut Opening
      drawPrism(
        pin.padXmm - padHalfMm,
        pin.padYmm - padHalfMm,
        pin.padXmm + padHalfMm,
        pin.padYmm + padHalfMm,
        0.28,
        0.37,
        '#fde047',
        '#d97706',
        '#ffffff',
        0.8
      );
    }

    // 6. Optional Passivation Overglass
    if (showPassivation) {
      const c00 = project3D(-dieHalfW + 0.02, -dieHalfH + 0.02, 0.37);
      const c10 = project3D(dieHalfW - 0.02, -dieHalfH + 0.02, 0.37);
      const c11 = project3D(dieHalfW - 0.02, dieHalfH - 0.02, 0.37);
      const c01 = project3D(-dieHalfW + 0.02, dieHalfH - 0.02, 0.37);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.07)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(c00.sx, c00.sy);
      ctx.lineTo(c10.sx, c10.sy);
      ctx.lineTo(c11.sx, c11.sy);
      ctx.lineTo(c01.sx, c01.sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 7. 3D Parabolic 25µm Gold Bond Wires (Au) from Silicon Pads -> Leadframe Fingers
    if (showBondWires) {
      const zPad = 0.38;
      const zLead = 0.06;
      const zApex = Math.min(0.65, Math.max(0.35, pkg.bodyTmm * 0.42));

      for (const pin of chipPins) {
        const isHi = selectedPin === pin.pinNumber;
        const pBall = project3D(pin.padXmm, pin.padYmm, zPad);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pBall.sx, pBall.sy, Math.max(2.2, 0.05 * pxPerMm), 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();

        const steps = 18;
        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const wx = pin.padXmm + (pin.leadInnerXmm - pin.padXmm) * t;
          const wy = pin.padYmm + (pin.leadInnerYmm - pin.padYmm) * t;
          const baseZ = zPad + (zLead - zPad) * t;
          const wz = baseZ + 4 * t * (1 - t) * zApex;
          const pt = project3D(wx, wy, wz);
          if (s === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.strokeStyle = isHi ? '#ffffff' : '#fbbf24';
        ctx.lineWidth = isHi ? 3.0 : pkg.pinCount > 32 ? 1.4 : 2.1;
        ctx.stroke();

        // Animated pulses on active pins
        if (
          animateSignals &&
          (pin.role === 'VDD' ||
            pin.role === 'GND' ||
            pin.role === 'INPUT' ||
            pin.role === 'OUTPUT')
        ) {
          const isOut = pin.role === 'OUTPUT';
          const tRaw = (animPhase + pin.pinNumber * 0.11) % 1;
          const tWire = isOut ? tRaw : 1 - tRaw;
          const wx = pin.padXmm + (pin.leadInnerXmm - pin.padXmm) * tWire;
          const wy = pin.padYmm + (pin.leadInnerYmm - pin.padYmm) * tWire;
          const wz = zPad + (zLead - zPad) * tWire + 4 * tWire * (1 - tWire) * zApex;
          const pPulse = project3D(wx, wy, wz);
          ctx.beginPath();
          ctx.arc(pPulse.sx, pPulse.sy, 4.2, 0, Math.PI * 2);
          ctx.fillStyle =
            pin.role === 'VDD'
              ? '#fde047'
              : pin.role === 'GND'
              ? '#38bdf8'
              : pin.voltage > vddVoltage * 0.5
              ? '#34d399'
              : '#60a5fa';
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 8. Semi-Transparent Cutaway Molded Epoxy Cap Outline (Real Package Height `bodyTmm`)
    if (showEpoxyMold) {
      const zCapTop = pkg.bodyTmm - 0.32;
      const topPts = [
        project3D(-bodyHalfW, -bodyHalfH, zCapTop),
        project3D(bodyHalfW, -bodyHalfH, zCapTop),
        project3D(bodyHalfW, bodyHalfH, zCapTop),
        project3D(-bodyHalfW, bodyHalfH, zCapTop),
      ];
      const botPts = [
        project3D(-bodyHalfW, -bodyHalfH, -0.06),
        project3D(bodyHalfW, -bodyHalfH, -0.06),
        project3D(bodyHalfW, bodyHalfH, -0.06),
        project3D(-bodyHalfW, bodyHalfH, -0.06),
      ];
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(topPts[0].sx, topPts[0].sy);
      for (let i = 1; i < 4; i++) ctx.lineTo(topPts[i].sx, topPts[i].sy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(botPts[i].sx, botPts[i].sy);
        ctx.lineTo(topPts[i].sx, topPts[i].sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 9. Engineering Millimeter Dimension Callout Bars (JEDEC Body W × H × T & Die Size)
    if (showDimensions) {
      const drawDimLine = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        z: number,
        label: string,
        color: string
      ) => {
        const pA = project3D(ax, ay, z);
        const pB = project3D(bx, by, z);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pA.sx, pA.sy);
        ctx.lineTo(pB.sx, pB.sy);
        ctx.stroke();
        // End ticks
        for (const p of [pA, pB]) {
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 3, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }
        const mx = (pA.sx + pB.sx) / 2;
        const my = (pA.sy + pB.sy) / 2;
        ctx.font = 'bold 10.5px monospace';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(mx - tw / 2 - 5, my - 9, tw + 10, 17, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillText(label, mx - tw / 2, my + 3);
        ctx.restore();
      };

      const offsetY = pkg.leadSpanYmm / 2 + (pkg.family === 'dip' ? 2.4 : 1.75);
      const offsetX = pkg.leadSpanXmm / 2 + (pkg.family === 'dip' ? 2.2 : 1.75);
      drawDimLine(
        -bodyHalfW,
        -offsetY,
        bodyHalfW,
        -offsetY,
        -0.3,
        `Body W = ${pkg.bodyWmm.toFixed(2)} mm`,
        '#fbbf24'
      );
      drawDimLine(
        offsetX,
        -bodyHalfH,
        offsetX,
        bodyHalfH,
        -0.3,
        `Body L = ${pkg.bodyHmm.toFixed(2)} mm`,
        '#38bdf8'
      );
      drawDimLine(
        -dieHalfW,
        dieHalfH + 0.25,
        dieHalfW,
        dieHalfH + 0.25,
        0.34,
        `Die ${pkg.defaultDieWmm.toFixed(2)}×${pkg.defaultDieHmm.toFixed(2)} mm`,
        '#34d399'
      );
    }

    // 10. Bottom-Left Live 1mm Engineering Scale Bar
    const barPx = Math.max(18, pxPerMm);
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(14, h - 46, Math.max(150, barPx + 28), 32, 8);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(26, h - 22);
    ctx.lineTo(26 + barPx, h - 22);
    ctx.moveTo(26, h - 27);
    ctx.lineTo(26, h - 17);
    ctx.moveTo(26 + barPx, h - 27);
    ctx.lineTo(26 + barPx, h - 17);
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`1.00 mm (${pkg.jedecCode})`, 26, h - 31);
    ctx.restore();
  }, [
    viewMode,
    canvasSize,
    project3D,
    yaw,
    pitch,
    pxPerMm,
    pkg,
    coreScaleMode,
    physicalMetrics,
    showEpoxyMold,
    showDimensions,
    show3DLabels,
    showPackageLeads,
    showBondWires,
    showPassivation,
    showPowerRings,
    showEsdCells,
    animateSignals,
    animPhase,
    chipPins,
    coreBoxesMm,
    selectedPin,
    vddVoltage,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const isPan = e.button === 1 || e.button === 2 || e.shiftKey || e.altKey;
    setDragMode(isPan ? 'pan' : 'orbit');
    setDragStart({
      x: e.clientX,
      y: e.clientY,
      yaw,
      pitch,
      panX: pan.x,
      panY: pan.y,
    });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragMode) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    if (dragMode === 'orbit') {
      setYaw(dragStart.yaw + dx * 0.0085);
      setPitch(
        Math.max(0.06, Math.min(Math.PI / 2 - 0.02, dragStart.pitch + dy * 0.0075))
      );
    } else {
      setPan({ x: dragStart.panX + dx, y: dragStart.panY + dy });
    }
  };

  const handleMouseUp = () => setDragMode(null);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoomMul((z) => Math.max(0.45, Math.min(5.0, Number((z * factor).toFixed(2)))));
  };

  const avgWireMm = useMemo(() => {
    if (chipPins.length === 0) return 0;
    return (
      chipPins.reduce((acc, p) => acc + p.wireLengthMm, 0) / chipPins.length
    );
  }, [chipPins]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full-Chip Packaging & PCB Studio" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-1.5 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-7xl h-[94dvh] sm:h-[93dvh] flex flex-col shadow-2xl overflow-hidden vlsi-safe-bottom">
        {/* Top Header */}
        <div className="px-3 sm:px-4 py-2 sm:py-2.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-2 sm:gap-3 shrink-0 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-amber-600 border border-amber-400/40 flex items-center justify-center shadow-sm shrink-0">
              <Cpu className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
                <span className="truncate">
                  {lang === 'en'
                    ? 'Full-Chip JEDEC Package & PCB Viewer'
                    : 'Tam-Çip JEDEC Paket & PCB Görünümü'}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono">
                  {pkg.name}
                </span>
              </h2>
              <p className="hidden md:block text-[11px] text-slate-400">
                {lang === 'en'
                  ? `Real millimeter proportions: ${pkg.bodyWmm}×${pkg.bodyHmm}mm package • ${pkg.defaultDieWmm}×${pkg.defaultDieHmm}mm silicon die • ${pkg.pitchMm}mm pin pitch • 25µm Au wirebonds`
                  : `Gerçek milimetre ölçek: ${pkg.bodyWmm}×${pkg.bodyHmm}mm paket • ${pkg.defaultDieWmm}×${pkg.defaultDieHmm}mm silisyum zar • ${pkg.pitchMm}mm bacak adımı`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="flex items-center bg-slate-900 p-0.5 rounded-lg border border-slate-700">
              <button
                onClick={() => setViewMode('3d_package')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition ${
                  viewMode === '3d_package'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? '3D JEDEC Package' : '3B JEDEC Paket'}</span>
              </button>
              <button
                onClick={() => setViewMode('pcb_board')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition ${
                  viewMode === 'pcb_board'
                    ? 'bg-emerald-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
                title={
                  lang === 'en'
                    ? 'Mount your packaged IC onto an interactive 4-Layer FR-4 Evaluation PCB (Transistor → Chip → PCB)'
                    : 'Paketlenmiş çipinizi etkileşimli 4-katmanlı FR-4 PCB değerlendirme kartı üzerinde görün (Transistör → Çip → PCB)'
                }
              >
                <CircuitBoard className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'PCB Eval Board' : 'PCB Kartı'}</span>
              </button>
              <button
                onClick={() => setViewMode('2d_floorplan')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition ${
                  viewMode === '2d_floorplan'
                    ? 'bg-sky-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en' ? '2D Spec & ESD Diagram' : '2B Ölçü & ESD Şeması'}
                </span>
              </button>
            </div>

            <button
              onClick={() => {
                onLoadFullChipExample();
                onClose();
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white shadow flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {lang === 'en' ? 'Open Padframe in 2D' : 'Padframe’i 2B’de Aç'}
              </span>
            </button>

            <button
              onClick={() => {
                setYaw(-0.58);
                setPitch(0.68);
                setZoomMul(1.0);
                setPan({ x: 0, y: 12 });
              }}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
              title={lang === 'en' ? 'Reset Camera' : 'Kamerayı Sıfırla'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={onClose}
              className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
            </button>
          </div>
        </div>

        {/* Real JEDEC Package Selector Strip */}
        <div className="px-4 py-2 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap shrink-0 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mr-1 flex items-center gap-1">
              <Ruler className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Real JEDEC Packages:' : 'Gerçek JEDEC Paketler:'}</span>
            </span>
            {JEDEC_PACKAGES.map((p) => (
              <button
                key={p.id}
                onClick={() => handleSelectPackage(p.id)}
                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition ${
                  pkgId === p.id
                    ? 'bg-amber-500 text-slate-950 border-amber-300 shadow'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-amber-500/50 hover:text-white'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>

          {/* Core Scale Mode Switcher */}
          <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-700 text-[10.5px]">
            <button
              onClick={() => setCoreScaleMode('magnified')}
              className={`px-2 py-1 rounded font-bold transition ${
                coreScaleMode === 'magnified'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {lang === 'en' ? 'Magnified Core (Inspect)' : 'Yakın Çekirdek'}
            </button>
            <button
              onClick={() => setCoreScaleMode('true_scale')}
              className={`px-2 py-1 rounded font-bold transition flex items-center gap-1 ${
                coreScaleMode === 'true_scale'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Maximize2 className="w-3 h-3" />
              <span>{lang === 'en' ? '1:1 True Silicon Scale' : '1:1 Gerçek Silisyum Ölçeği'}</span>
            </button>
          </div>

          {/* 3D JEDEC Package Master Labels ON/OFF Toggle */}
          {viewMode === '3d_package' && (() => {
            const anyPkgLabelsOn = show3DLabels || showDimensions;
            return (
              <button
                onClick={() => {
                  const next = !anyPkgLabelsOn;
                  setShow3DLabels(next);
                  setShowDimensions(next);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 transition ${
                  anyPkgLabelsOn
                    ? 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border-sky-500/50'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-400 border-slate-700'
                }`}
                title={
                  lang === 'en'
                    ? 'Toggle all 3D pin labels, die callouts & JEDEC mm dimensions ON / OFF'
                    : '3B paket üzerindeki tüm pin etiketlerini, zar notlarını ve JEDEC mm ölçülerini AÇ / KAPAT'
                }
              >
                <Tag className="w-3 h-3" />
                <span>
                  {lang === 'en'
                    ? `Labels: ${anyPkgLabelsOn ? 'ON' : 'OFF'}`
                    : `Etiket: ${anyPkgLabelsOn ? 'AÇIK' : 'KAPALI'}`}
                </span>
              </button>
            );
          })()}
        </div>

        {/* Main Workspace (stacked cleanly on mobile!) */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
          {viewMode === '3d_package' ? (
            <div className="min-h-[300px] h-[52dvh] lg:h-auto lg:flex-1 relative bg-slate-950 overflow-hidden select-none shrink-0">
              <canvas
                ref={canvasRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                onWheel={handleWheel}
                onContextMenu={(e) => e.preventDefault()}
                className="w-full h-full block cursor-grab active:cursor-grabbing touch-none"
              />

              {/* Physical Dimensions Scorecard Overlay (desktop only so phone 3D view stays unobstructed) */}
              <div className="hidden sm:block absolute top-3 left-3 bg-slate-900/92 border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 shadow-xl backdrop-blur-sm max-w-md pointer-events-none space-y-1.5">
                <div className="font-bold text-amber-400 flex items-center justify-between gap-2">
                  <span>{pkg.name} — {pkg.jedecCode}</span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
                    {pkg.pinCount} Pins · {pkg.pitchMm}mm pitch
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  {lang === 'en' ? pkg.descriptionEn : pkg.descriptionTr}
                </p>
                <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10px] font-mono">
                  <div className="bg-slate-950/90 border border-slate-800 rounded p-1.5">
                    <div className="text-slate-400">PKG BODY</div>
                    <div className="text-amber-300 font-bold">
                      {pkg.bodyWmm}×{pkg.bodyHmm}mm
                    </div>
                    <div className="text-slate-500">H={pkg.bodyTmm}mm</div>
                  </div>
                  <div className="bg-slate-950/90 border border-slate-800 rounded p-1.5">
                    <div className="text-slate-400">SILICON DIE</div>
                    <div className="text-emerald-300 font-bold">
                      {pkg.defaultDieWmm}×{pkg.defaultDieHmm}mm
                    </div>
                    <div className="text-slate-500">{physicalMetrics.dieToPkgPct.toFixed(1)}% of pkg</div>
                  </div>
                  <div className="bg-slate-950/90 border border-slate-800 rounded p-1.5">
                    <div className="text-slate-400">YOUR CELL</div>
                    <div className="text-cyan-300 font-bold">
                      {physicalMetrics.coreWUm.toFixed(1)}×{physicalMetrics.coreHUm.toFixed(1)}µm
                    </div>
                    <div className="text-slate-500">~{physicalMetrics.copiesPerDie.toLocaleString()}×/die</div>
                  </div>
                </div>
              </div>
            </div>
          ) : viewMode === 'pcb_board' ? (
            <PcbEvalBoardView
              lang={lang}
              cellName={cellName}
              tech={tech}
              pkg={pkg}
              chipPins={chipPins}
              mosfetCount={mosfets.length}
              coreWUm={physicalMetrics.coreWUm}
              coreHUm={physicalMetrics.coreHUm}
              vddVoltage={vddVoltage}
              selectedPin={selectedPin}
              onSelectPin={setSelectedPin}
              simInputMap={simInputMap}
              onToggleSimInput={onToggleSimInput}
              showLabels={showPcbLabels}
              onToggleShowLabels={() => setShowPcbLabels((v) => !v)}
            />
          ) : (
            /* 2D Real JEDEC Package Footprint + ESD Architecture Diagram */
            <div className="flex-1 bg-slate-950 overflow-auto p-6 flex flex-col items-center gap-4">
              <div className="max-w-4xl w-full bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      {pkg.name} ({pkg.jedecCode}) —{' '}
                      {lang === 'en'
                        ? 'Mechanical Dimensions & Pad-to-Core ESD Path'
                        : 'Mekanik Ölçüler & Pad-Çekirdek ESD Hattı'}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {lang === 'en'
                        ? `Body: ${pkg.bodyWmm}×${pkg.bodyHmm}×${pkg.bodyTmm} mm • Lead Span: ${pkg.leadSpanXmm}×${pkg.leadSpanYmm} mm • Avg Au Wirebond: ${avgWireMm.toFixed(2)} mm (~${(avgWireMm * 1.0).toFixed(2)} nH inductance)`
                        : `Gövde: ${pkg.bodyWmm}×${pkg.bodyHmm}×${pkg.bodyTmm} mm • Bacak Açıklığı: ${pkg.leadSpanXmm}×${pkg.leadSpanYmm} mm • Ort. Altın Tel: ${avgWireMm.toFixed(2)} mm`}
                    </p>
                  </div>
                </div>

                {/* Real-World Macro Package Gallery (click any package family to switch) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { family: 'qfn' as const, defaultId: 'QFN32' as const, label: 'QFN (No-Lead SMD)', sub: '3×3 to 9×9 mm' },
                      { family: 'soic' as const, defaultId: 'SOIC8' as const, label: 'SOIC-8 (Gull-Wing)', sub: '4.9×3.9 mm' },
                      { family: 'dip' as const, defaultId: 'DIP16' as const, label: 'DIP-16 (Through-Hole)', sub: '19.3×6.4 mm' },
                      { family: 'tqfp' as const, defaultId: 'TQFP44' as const, label: 'TQFP-44 (Fine-Pitch)', sub: '10×10 mm' },
                    ]
                  ).map((card) => {
                    const active = pkg.family === card.family;
                    const cardSpec =
                      JEDEC_PACKAGES.find((p) => p.id === card.defaultId) ?? JEDEC_PACKAGES[0];
                    return (
                      <button
                        key={card.family}
                        type="button"
                        onClick={() => handleSelectPackage(card.defaultId)}
                        className={`group rounded-xl overflow-hidden border text-left transition cursor-pointer ${
                          active
                            ? 'border-amber-400 ring-2 ring-amber-400/35 bg-slate-950'
                            : 'border-slate-800 hover:border-slate-600 bg-slate-950/70'
                        }`}
                      >
                        <div className="aspect-[16/10] overflow-hidden bg-slate-950 relative">
                          <JedecOutlineSvg
                            family={cardSpec.family}
                            name={cardSpec.name}
                            jedecCode={cardSpec.jedecCode}
                            pinCount={cardSpec.pinCount}
                            bodyWmm={cardSpec.bodyWmm}
                            bodyHmm={cardSpec.bodyHmm}
                            bodyTmm={cardSpec.bodyTmm}
                            leadSpanXmm={cardSpec.leadSpanXmm}
                            leadSpanYmm={cardSpec.leadSpanYmm}
                            pitchMm={cardSpec.pitchMm}
                            paddleWmm={cardSpec.paddleWmm}
                            paddleHmm={cardSpec.paddleHmm}
                            cellName={cellName}
                            lang={lang}
                          />
                          {active && (
                            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-mono font-bold text-[9px]">
                              {lang === 'en' ? 'ACTIVE' : 'AKTİF'}
                            </span>
                          )}
                        </div>
                        <div className="p-2">
                          <div className="text-[11px] font-bold text-white truncate">{card.label}</div>
                          <div className="text-[9.5px] font-mono text-slate-400">{card.sub}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Package Mechanical Comparison Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] font-mono border-collapse">
                    <thead>
                      <tr className="bg-slate-950 text-slate-400 border-b border-slate-800">
                        <th className="text-left p-2">Package</th>
                        <th className="text-left p-2">JEDEC</th>
                        <th className="text-right p-2">Pins</th>
                        <th className="text-right p-2">Body (mm)</th>
                        <th className="text-right p-2">Pitch (mm)</th>
                        <th className="text-right p-2">Die Cavity (mm)</th>
                        <th className="text-right p-2">Footprint (mm²)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {JEDEC_PACKAGES.map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => handleSelectPackage(p.id)}
                          className={`border-b border-slate-800/70 cursor-pointer ${
                            p.id === pkgId
                              ? 'bg-amber-500/15 text-amber-200 font-bold'
                              : 'hover:bg-slate-800/50 text-slate-300'
                          }`}
                        >
                          <td className="p-2">{p.name}</td>
                          <td className="p-2">{p.jedecCode}</td>
                          <td className="p-2 text-right">{p.pinCount}</td>
                          <td className="p-2 text-right">{p.bodyWmm} × {p.bodyHmm} × {p.bodyTmm}</td>
                          <td className="p-2 text-right">{p.pitchMm.toFixed(2)}</td>
                          <td className="p-2 text-right">{p.defaultDieWmm} × {p.defaultDieHmm}</td>
                          <td className="p-2 text-right">{(p.leadSpanXmm * p.leadSpanYmm).toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* SVG Diagram of Signal Path & ESD Protection */}
                <svg viewBox="0 0 820 290" className="w-full h-auto bg-slate-950 rounded-xl border border-slate-800 font-mono">
                  <rect x="20" y="110" width="95" height="60" rx="6" fill="#334155" stroke="#94a3b8" strokeWidth="2" />
                  <text x="67" y="137" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="bold">{pkg.id}</text>
                  <text x="67" y="153" textAnchor="middle" fill="#cbd5e1" fontSize="9.5">{pkg.pitchMm}mm pitch</text>

                  <path d="M 115 130 Q 165 40 215 130" fill="none" stroke="#fbbf24" strokeWidth="4" />
                  <circle cx="215" cy="130" r="6" fill="#facc15" stroke="#fef08a" strokeWidth="2" />
                  <text x="165" y="70" textAnchor="middle" fill="#fde047" fontSize="10" fontWeight="bold">
                    {avgWireMm.toFixed(2)}mm Au Wire (~{avgWireMm.toFixed(1)}nH)
                  </text>

                  <rect x="190" y="100" width="95" height="80" rx="6" fill="rgba(245, 158, 11, 0.2)" stroke="#fbbf24" strokeWidth="2.2" />
                  <rect x="202" y="110" width="71" height="60" rx="4" fill="rgba(253, 224, 71, 0.25)" stroke="#fef08a" strokeDasharray="4 3" />
                  <text x="237" y="135" textAnchor="middle" fill="#fef08a" fontSize="10.5" fontWeight="bold">BOND PAD</text>
                  <text x="237" y="149" textAnchor="middle" fill="#cbd5e1" fontSize="9">75×75µm Stack</text>
                  <text x="237" y="162" textAnchor="middle" fill="#38bdf8" fontSize="8.5">Glass-Cut Open</text>

                  <line x1="285" y1="140" x2="540" y2="140" stroke="#34d399" strokeWidth="3" />
                  <line x1="330" y1="35" x2="780" y2="35" stroke="#f59e0b" strokeWidth="3.5" />
                  <text x="415" y="23" fill="#fbbf24" fontSize="11" fontWeight="bold">VDD POWER RING ({vddVoltage}V)</text>
                  <line x1="330" y1="250" x2="780" y2="250" stroke="#38bdf8" strokeWidth="3.5" />
                  <text x="415" y="271" fill="#38bdf8" fontSize="11" fontWeight="bold">GND (VSS) POWER RING (0V)</text>

                  <line x1="395" y1="140" x2="395" y2="100" stroke="#f59e0b" strokeWidth="2.2" />
                  <polygon points="382,100 408,100 395,75" fill="#d97706" stroke="#fde047" strokeWidth="1.8" />
                  <line x1="380" y1="75" x2="410" y2="75" stroke="#fde047" strokeWidth="2.5" />
                  <line x1="395" y1="75" x2="395" y2="35" stroke="#f59e0b" strokeWidth="2.2" />
                  <text x="418" y="88" fill="#fde047" fontSize="10" fontWeight="bold">D_VDD (P+ / N-Well)</text>

                  <line x1="395" y1="250" x2="395" y2="210" stroke="#38bdf8" strokeWidth="2.2" />
                  <polygon points="382,210 408,210 395,185" fill="#16a34a" stroke="#4ade80" strokeWidth="1.8" />
                  <line x1="380" y1="185" x2="410" y2="185" stroke="#4ade80" strokeWidth="2.5" />
                  <line x1="395" y1="185" x2="395" y2="140" stroke="#38bdf8" strokeWidth="2.2" />
                  <text x="418" y="198" fill="#4ade80" fontSize="10" fontWeight="bold">D_VSS (N+ / P-Sub)</text>

                  <rect x="540" y="130" width="56" height="20" rx="3" fill="#1e293b" stroke="#f87171" strokeWidth="2" />
                  <text x="568" y="144" textAnchor="middle" fill="#fca5a5" fontSize="9.5" fontWeight="bold">R_ESD</text>
                  <line x1="596" y1="140" x2="645" y2="140" stroke="#34d399" strokeWidth="3" />

                  <rect x="645" y="70" width="145" height="140" rx="10" fill="rgba(14, 165, 233, 0.14)" stroke="#38bdf8" strokeWidth="2.2" />
                  <text x="717" y="122" textAnchor="middle" fill="#38bdf8" fontSize="12" fontWeight="bold">CORE LOGIC</text>
                  <text x="717" y="140" textAnchor="middle" fill="#f8fafc" fontSize="10.5" fontWeight="bold">{cellName}</text>
                  <text x="717" y="158" textAnchor="middle" fill="#cbd5e1" fontSize="9.5">{mosfets.length} MOSFETs</text>
                  <text x="717" y="176" textAnchor="middle" fill="#fde047" fontSize="9">
                    {physicalMetrics.coreWUm.toFixed(1)}×{physicalMetrics.coreHUm.toFixed(1)} µm
                  </text>
                </svg>

                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="font-bold text-amber-400">
                      1. {lang === 'en' ? 'Wirebond Parasitics' : 'Altın Tel Parazitikleri'}
                    </div>
                    <p className="text-slate-300 text-[11px] leading-relaxed">
                      {lang === 'en'
                        ? `In ${pkg.id}, average gold bond wire length is ~${avgWireMm.toFixed(2)} mm (≈${avgWireMm.toFixed(2)} nH series inductance). Shorter QFN wires offer far cleaner high-speed/RF performance than long DIP-16 leadframes!`
                        : `${pkg.id} paketinde ortalama altın tel uzunluğu ~${avgWireMm.toFixed(2)} mm’dir (≈${avgWireMm.toFixed(2)} nH indüktans). Kısa QFN telleri DIP-16’ya göre çok daha yüksek hız sağlar!`}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="font-bold text-emerald-400 flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>2. {lang === 'en' ? 'ESD Clamp Diodes' : 'ESD Koruma Diyotları'}</span>
                    </div>
                    <p className="text-slate-300 text-[11px] leading-relaxed">
                      {lang === 'en'
                        ? 'Dual reverse-biased diodes (P+/N-Well to VDD and N+/P-Sub to GND) safely shunt kV electrostatic discharge pulses away from thin MOSFET gate oxides.'
                        : 'Ters kutuplu P+/N-Well (VDD) ve N+/P-Sub (GND) diyotları kilovolt düzeyindeki statik darbeleri ince MOSFET kapı oksidinden uzaklaştırır.'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="font-bold text-sky-400">
                      3. {lang === 'en' ? 'Die-to-Package Ratio' : 'Zar / Paket Ölçek Oranı'}
                    </div>
                    <p className="text-slate-300 text-[11px] leading-relaxed">
                      {lang === 'en'
                        ? `Switch to "1:1 True Silicon Scale" above to witness how tiny your ${physicalMetrics.coreWUm.toFixed(1)}×${physicalMetrics.coreHUm.toFixed(1)}µm layout actually is inside a real ${pkg.bodyWmm}×${pkg.bodyHmm}mm IC package!`
                        : `Üstten "1:1 Gerçek Silisyum Ölçeği" moduna geçerek ${physicalMetrics.coreWUm.toFixed(1)}×${physicalMetrics.coreHUm.toFixed(1)}µm hücrenizin gerçek ${pkg.bodyWmm}×${pkg.bodyHmm}mm paket içindeki minicik boyutunu görün!`}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Right Control Panel */}
          <aside className="w-full lg:w-84 bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 p-3 sm:p-3.5 flex flex-col gap-3 lg:overflow-y-auto text-xs text-slate-200 shrink-0">
            {/* Precision JEDEC Mechanical Package Blueprint + Human-Hair Scale Comparator */}
            <div className="shrink-0 rounded-xl overflow-hidden border border-slate-700/80 bg-slate-950/85 shadow-lg">
              <div className="relative aspect-[16/10] bg-slate-950 overflow-hidden" data-testid="fullchip-package-photo">
                <JedecOutlineSvg
                  family={pkg.family}
                  name={pkg.name}
                  jedecCode={pkg.jedecCode}
                  pinCount={pkg.pinCount}
                  bodyWmm={pkg.bodyWmm}
                  bodyHmm={pkg.bodyHmm}
                  bodyTmm={pkg.bodyTmm}
                  leadSpanXmm={pkg.leadSpanXmm}
                  leadSpanYmm={pkg.leadSpanYmm}
                  pitchMm={pkg.pitchMm}
                  paddleWmm={pkg.paddleWmm}
                  paddleHmm={pkg.paddleHmm}
                  cellName={cellName}
                  lang={lang}
                />
              </div>
              {/* Physical Micro-Scale Comparator: Your CMOS Cell vs. 70 µm Human Hair & 8 µm Red Blood Cell */}
              <div className="p-2.5 space-y-1.5 border-t border-slate-800/90">
                <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 uppercase">
                  <span>{lang === 'en' ? 'True Micro-Scale' : 'Gerçek Mikro Ölçek'}</span>
                  <span className="text-cyan-300 font-bold">
                    {physicalMetrics.coreWUm.toFixed(1)} × {physicalMetrics.coreHUm.toFixed(1)} µm
                  </span>
                </div>
                {(() => {
                  const maxDimUm = Math.max(physicalMetrics.coreWUm, physicalMetrics.coreHUm, 0.5);
                  const hairUm = 70;
                  const refMax = Math.max(hairUm, maxDimUm);
                  const cellPct = Math.max(4, Math.min(100, (maxDimUm / refMax) * 100));
                  const hairPct = Math.max(8, Math.min(100, (hairUm / refMax) * 100));
                  const rbcPct = Math.max(3, Math.min(100, (8 / refMax) * 100));
                  const fitsAcrossHair = (hairUm / maxDimUm).toFixed(1);
                  return (
                    <div className="space-y-1 text-[9.5px] font-mono">
                      <div className="flex items-center gap-2">
                        <span className="w-16 text-slate-400 truncate">
                          {lang === 'en' ? 'Human Hair' : 'Saç Teli'}
                        </span>
                        <div className="flex-1 h-2 bg-slate-900 rounded-full overflow-hidden">
                          <div className="h-full bg-amber-400/80 rounded-full" style={{ width: `${hairPct}%` }} />
                        </div>
                        <span className="w-11 text-right text-amber-300">70 µm</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-16 text-cyan-300 font-bold truncate">
                          {lang === 'en' ? 'Your Cell' : 'Hücreniz'}
                        </span>
                        <div className="flex-1 h-2 bg-slate-900 rounded-full overflow-hidden">
                          <div className="h-full bg-cyan-400 rounded-full" style={{ width: `${cellPct}%` }} />
                        </div>
                        <span className="w-11 text-right text-cyan-200">{maxDimUm.toFixed(1)} µm</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-16 text-slate-400 truncate">
                          {lang === 'en' ? 'Blood Cell' : 'Alyuvar'}
                        </span>
                        <div className="flex-1 h-2 bg-slate-900 rounded-full overflow-hidden">
                          <div className="h-full bg-rose-400/80 rounded-full" style={{ width: `${rbcPct}%` }} />
                        </div>
                        <span className="w-11 text-right text-rose-300">8 µm</span>
                      </div>
                      <div className="text-[9.5px] text-slate-400 pt-0.5 leading-snug">
                        {Number(fitsAcrossHair) >= 1
                          ? lang === 'en'
                            ? `≈ ${fitsAcrossHair}× of your circuit fits side-by-side across a single human hair! That’s why microscopic silicon dies are encased in millimeter-scale epoxy packages with gold bond wires so humans & PCBs can solder them.`
                            : `Tek bir insan saç telinin genişliğine devrenizden ≈ ${fitsAcrossHair} adet sığar! Bu yüzden mikroskobik silisyum zar, PCB’ye lehimlenebilsin diye altın tellerle milimetre ölçekli plastik pakete bağlanır.`
                          : lang === 'en'
                          ? `Your circuit spans ${(maxDimUm / hairUm).toFixed(1)}× the width of a human hair — gold wirebonds bridge the die to millimeter-scale package pins.`
                          : `Devreniz bir saç telinin yaklaşık ${(maxDimUm / hairUm).toFixed(1)}× katı genişlikte — altın teller zarı milimetre ölçekli paket bacaklarına bağlar.`}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Camera Presets */}
            <div className="shrink-0 space-y-2 bg-slate-950/75 p-3 rounded-xl border border-amber-500/30">
              <div className="font-bold text-amber-400 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Camera Angles' : 'Kamera Açıları'}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => {
                    setViewMode('3d_package');
                    setYaw(-0.58);
                    setPitch(0.68);
                    setZoomMul(1.0);
                    setPan({ x: 0, y: 12 });
                  }}
                  className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-[11px] font-semibold"
                >
                  {lang === 'en' ? 'Isometric Full Pkg' : 'İzometrik Paket'}
                </button>
                <button
                  onClick={() => {
                    setViewMode('3d_package');
                    setYaw(0);
                    setPitch(1.52);
                    setZoomMul(1.1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 text-[11px] font-semibold"
                >
                  {lang === 'en' ? 'Top-Down JEDEC' : 'Üstten Görünüm'}
                </button>
                <button
                  onClick={() => {
                    setViewMode('3d_package');
                    setYaw(-0.22);
                    setPitch(0.24);
                    setZoomMul(1.35);
                    setPan({ x: 0, y: 20 });
                  }}
                  className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-[11px] font-semibold"
                >
                  {lang === 'en' ? 'Wirebond Profile' : 'Altın Tel Profili'}
                </button>
                <button
                  onClick={() => {
                    setViewMode('3d_package');
                    setYaw(-0.52);
                    setPitch(0.82);
                    setZoomMul(2.6);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-fuchsia-300 border border-slate-700 text-[11px] font-semibold"
                >
                  {lang === 'en' ? 'Zoom Silicon Die' : 'Silisyum Zara Yaklaş'}
                </button>
              </div>
            </div>

            {/* Interactive Package Pin Inspector & Input Toggles */}
            <div className="space-y-2 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <div className="font-bold text-emerald-400 uppercase tracking-wider text-[10px] flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'en'
                      ? `Package Pinout (${pkg.pinCount} Pins)`
                      : `Paket Pin Dizilimi (${pkg.pinCount} Pin)`}
                  </span>
                </span>
              </div>

              <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
                {chipPins.map((pin) => {
                  const canToggle =
                    pin.role === 'INPUT' && Boolean(onToggleSimInput);
                  return (
                    <div
                      key={pin.pinNumber}
                      role="button"
                      tabIndex={0}
                      aria-pressed={selectedPin === pin.pinNumber}
                      onClick={() => {
                        setSelectedPin((prev) =>
                          prev === pin.pinNumber ? null : pin.pinNumber
                        );
                        if (canToggle && onToggleSimInput) {
                          onToggleSimInput(pin.name);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          setSelectedPin((prev) =>
                            prev === pin.pinNumber ? null : pin.pinNumber
                          );
                          if (canToggle && onToggleSimInput) {
                            onToggleSimInput(pin.name);
                          }
                        }
                      }}
                      className={`flex items-center justify-between px-2 py-1.5 rounded-lg border cursor-pointer transition font-mono text-[10.5px] ${
                        selectedPin === pin.pinNumber
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="px-1 py-0.2 rounded bg-slate-800 text-slate-300 font-bold text-[9.5px]">
                          #{pin.pinNumber}
                        </span>
                        <span className="font-bold text-white">{pin.name}</span>
                        <span className="text-[9px] text-slate-500">
                          {pin.wireLengthMm.toFixed(1)}mm
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-bold ${
                            pin.role === 'VDD'
                              ? 'text-amber-300'
                              : pin.role === 'GND'
                              ? 'text-sky-300'
                              : pin.role === 'INPUT' || pin.role === 'OUTPUT'
                              ? pin.voltage > vddVoltage * 0.5
                                ? 'text-emerald-400'
                                : 'text-slate-400'
                              : 'text-slate-600'
                          }`}
                        >
                          {pin.role === 'IO' || pin.role === 'NC'
                            ? pin.role
                            : `${pin.voltage.toFixed(1)}V`}
                        </span>
                        {canToggle && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-[9px]">
                            {lang === 'en' ? 'Toggle' : 'Değiştir'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Layer & Element Visibility */}
            <div className="space-y-1.5 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <div className="font-bold text-sky-400 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Package & Die Layers' : 'Paket & Zar Katmanları'}</span>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input type="checkbox" checked={showDimensions} onChange={(e) => setShowDimensions(e.target.checked)} className="rounded accent-amber-500" />
                <span>{lang === 'en' ? 'JEDEC Dimension Callouts (mm)' : 'JEDEC Milimetre Ölçüleri (mm)'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input type="checkbox" checked={showEpoxyMold} onChange={(e) => setShowEpoxyMold(e.target.checked)} className="rounded accent-sky-500" />
                <span>{lang === 'en' ? 'Epoxy Mold Body Cutaway Outline' : 'Epoksi Gövde Kesit Çerçevesi'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input type="checkbox" checked={showBondWires} onChange={(e) => setShowBondWires(e.target.checked)} className="rounded accent-amber-500" />
                <span>{lang === 'en' ? '25µm Gold Bond Wires (Au)' : '25µm Altın Bond Telleri (Au)'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input type="checkbox" checked={showPackageLeads} onChange={(e) => setShowPackageLeads(e.target.checked)} className="rounded accent-sky-500" />
                <span>{lang === 'en' ? 'Leadframe & External Legs' : 'Kurşun Çerçeve & Bacaklar'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input type="checkbox" checked={showPowerRings} onChange={(e) => setShowPowerRings(e.target.checked)} className="rounded accent-amber-500" />
                <span>{lang === 'en' ? 'VDD & GND Power Rings' : 'VDD & GND Güç Halkaları'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input type="checkbox" checked={showEsdCells} onChange={(e) => setShowEsdCells(e.target.checked)} className="rounded accent-emerald-500" />
                <span>{lang === 'en' ? 'ESD Protection Clamp Cells' : 'ESD Koruma Diyot Hücreleri'}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input type="checkbox" checked={showPassivation} onChange={(e) => setShowPassivation(e.target.checked)} className="rounded accent-sky-500" />
                <span>{lang === 'en' ? 'Si₃N₄ Passivation Glass' : 'Si₃N₄ Pasivasyon Camı'}</span>
              </label>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                  <input type="checkbox" checked={animateSignals} onChange={(e) => setAnimateSignals(e.target.checked)} className="rounded accent-emerald-500" />
                  <span>{lang === 'en' ? 'Animate Signal Pulses' : 'Sinyal Akışını Canlandır'}</span>
                </label>
                <button
                  onClick={() => setAnimateSignals((p) => !p)}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-400"
                >
                  {animateSignals ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
