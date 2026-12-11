import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  Activity,
  Box,
  Compass,
  Cpu,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  Play,
  Pause,
  RotateCcw,
  Scissors,
  Sparkles,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import {
  ExtractedMosfet,
  ExtractedNet,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  Rect,
  TechFile,
} from '../types/vlsi';
import {
  getActiveLayersForTech,
  getLayerDisplayName,
} from '../data/defaultTech';
import { SimResult } from '../engine/quickSim';

interface Layout3DModalProps {
  lang: Language;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  tech: TechFile;
  mosfets: ExtractedMosfet[];
  nets: ExtractedNet[];
  initialVisibleLayers: Record<LayerId, boolean>;
  simResult?: SimResult;
  simInputMap?: Record<string, boolean>;
  onToggleSimInput?: (netName: string) => void;
  vddVoltage?: number;
  onClose: () => void;
}

type VoxelLayerType =
  | LayerId
  | 'substrate'
  | 'gate_oxide'
  | 'channel_n'
  | 'channel_p';

interface VoxelPrism {
  ix: number;
  iy: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  z1: number;
  z2: number;
  layer: VoxelLayerType;
  color: string;
  borderColor: string;
  alpha: number;
  netName: string | null;
  mosfetId?: string;
  isChannelOn?: boolean;
  isBuriedInWell?: boolean;
  isBuriedInSub?: boolean;
  // Neighbor flags to cull interior faces between contiguous same-layer cells
  hidePosX?: boolean;
  hideNegX?: boolean;
  hidePosY?: boolean;
  hideNegY?: boolean;
  // Flags indicating if face lies on user's active cross-section cut plane
  isCutPosX?: boolean;
  isCutNegY?: boolean;
  // Stratified Z-layer rank for exact O(N log N) painter's order in Fast Direct-Box 3D Mode
  zRank?: number;
}

interface BuriedIslandOverlay {
  layer: 'ndiff' | 'pdiff' | 'ntap' | 'ptap';
  inNwell: boolean;
  bbox: Rect;
  zTop: number;
  zBot: number;
  zSurface: number;
  netName: string | null;
}

interface Mosfet3DPhysicsInfo {
  mosfet: ExtractedMosfet;
  isOn: boolean;
  inNwell: boolean;
  flowAxis: 'x' | 'y';
  /** +1 if carriers move from min->max along flowAxis, -1 if max->min */
  carrierDir: 1 | -1;
  sourceExtent: number;
  drainExtent: number;
  toxNm: number;
  coxFfPerUm2: number;
  cGateFf: number;
  cGsOvFf: number;
  cGdOvFf: number;
  cJunctionSourceFf: number;
  cJunctionDrainFf: number;
  vg: number;
  vs: number;
  vd: number;
  vb: number;
}

function parseSpiceNumber(raw: string | number | undefined, fallback: number): number {
  if (typeof raw === 'number') return raw;
  if (!raw) return fallback;
  const s = String(raw).trim().toLowerCase();
  const match = s.match(/^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)$/);
  if (!match) {
    const n = parseFloat(s);
    return Number.isNaN(n) ? fallback : n;
  }
  const val = parseFloat(match[1]);
  const unit = match[2];
  const multMap: Record<string, number> = {
    f: 1e-15,
    p: 1e-12,
    n: 1e-9,
    u: 1e-6,
    m: 1e-3,
    k: 1e3,
    meg: 1e6,
    g: 1e9,
  };
  return val * (multMap[unit] ?? 1);
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').slice(0, 6);
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return { r: 100, g: 160, b: 240 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function shadeColor(hex: string, factor: number, alpha = 1): string {
  const { r, g, b } = hexToRgb(hex);
  const nr = Math.min(255, Math.max(0, Math.round(r * factor)));
  const ng = Math.min(255, Math.max(0, Math.round(g * factor)));
  const nb = Math.min(255, Math.max(0, Math.round(b * factor)));
  return alpha < 1
    ? `rgba(${nr}, ${ng}, ${nb}, ${alpha})`
    : `rgb(${nr}, ${ng}, ${nb})`;
}

export const Layout3DModal: React.FC<Layout3DModalProps> = ({
  lang,
  boxes,
  labels,
  tech,
  mosfets,
  nets,
  initialVisibleLayers,
  simResult,
  simInputMap,
  onToggleSimInput,
  vddVoltage = 1.8,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Detect large designs upfront so initial zoom & overlays stay crisp and responsive
  const isLargeLayout = boxes.length > 65;

  const initialAutoZoom = useMemo(() => {
    if (boxes.length === 0) return 17.5;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
      if (b.x1 < minX) minX = b.x1;
      if (b.x2 < minX) minX = b.x2;
      if (b.x1 > maxX) maxX = b.x1;
      if (b.x2 > maxX) maxX = b.x2;
      if (b.y1 < minY) minY = b.y1;
      if (b.y2 < minY) minY = b.y2;
      if (b.y1 > maxY) maxY = b.y1;
      if (b.y2 > maxY) maxY = b.y2;
    }
    const span = Math.max(20, maxX - minX + 6, maxY - minY + 6);
    return Number(Math.max(2.2, Math.min(18.5, 440 / span)).toFixed(2));
  }, [boxes]);

  // Camera state: yaw (azimuth in radians), pitch (elevation in radians), zoom, pan
  const [yaw, setYaw] = useState<number>(-0.72); // ~ -41 deg
  const [pitch, setPitch] = useState<number>(0.58); // ~ 33 deg isometric
  const [zoom, setZoom] = useState<number>(() => initialAutoZoom);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 28 });

  // 3D Render Engine Mode: 'auto' switches to low-RAM Direct-Box 3D on large GDS layouts
  const [renderMode, setRenderMode] = useState<'auto' | 'detailed' | 'fast'>('auto');

  // Interactive 3D Educational Controls
  const [zScale, setZScale] = useState<number>(1.45);
  const [explodeGap, setExplodeGap] = useState<number>(0);
  const [nwellOpacity, setNwellOpacity] = useState<number>(0.34);
  const [showSubstrate, setShowSubstrate] = useState<boolean>(true);
  const [showBuriedXray, setShowBuriedXray] = useState<boolean>(() => !isLargeLayout);
  const [showCapacitances, setShowCapacitances] = useState<boolean>(() => !isLargeLayout);
  const [showCapLabels, setShowCapLabels] = useState<boolean>(() => !isLargeLayout);
  const [showCapInspectorCard, setShowCapInspectorCard] = useState<boolean>(() => mosfets.length <= 24);
  const [showChannels, setShowChannels] = useState<boolean>(true);
  const [showCarrierFlow, setShowCarrierFlow] = useState<boolean>(() => !isLargeLayout);
  const [physicsMode, setPhysicsMode] = useState<'all_on' | 'live_bias'>('all_on');
  const [showDielectric, setShowDielectric] = useState<boolean>(false);
  const [showLabels3D, setShowLabels3D] = useState<boolean>(() => labels.length <= 40);
  const [showMosfetBadges, setShowMosfetBadges] = useState<boolean>(() => mosfets.length <= 16);
  const [selectedNetName, setSelectedNetName] = useState<string | null>(null);
  const [visibleLayers, setVisibleLayers] =
    useState<Record<LayerId, boolean>>(initialVisibleLayers);
  const [soloLayer3D, setSoloLayer3D] = useState<LayerId | null>(null);
  const preSolo3DRef = useRef<Record<LayerId, boolean> | null>(null);

  const layerIds3D = useMemo(() => {
    const used = new Set<LayerId>();
    for (const b of boxes) used.add(b.layer);
    const active = getActiveLayersForTech(tech);
    return Array.from(new Set([...active, ...Array.from(used)])).filter((id) => Boolean(tech.layers[id]));
  }, [tech, boxes]);

  const handleSoloLayer3D = useCallback(
    (lid: LayerId) => {
      if (soloLayer3D === lid) {
        const restored = preSolo3DRef.current;
        const next = {} as Record<LayerId, boolean>;
        for (const id of layerIds3D) next[id] = restored ? restored[id] !== false : true;
        setVisibleLayers((prev) => ({ ...prev, ...next }));
        setSoloLayer3D(null);
        preSolo3DRef.current = null;
        return;
      }
      if (!soloLayer3D) {
        preSolo3DRef.current = { ...visibleLayers };
      }
      const next = {} as Record<LayerId, boolean>;
      for (const id of layerIds3D) next[id] = id === lid;
      setVisibleLayers((prev) => ({ ...prev, ...next }));
      setSoloLayer3D(lid);
    },
    [soloLayer3D, visibleLayers, layerIds3D]
  );

  const handleShowAllLayers3D = useCallback(() => {
    const next = {} as Record<LayerId, boolean>;
    for (const id of layerIds3D) next[id] = true;
    setVisibleLayers((prev) => ({ ...prev, ...next }));
    setSoloLayer3D(null);
    preSolo3DRef.current = null;
  }, [layerIds3D]);

  const hasHidden3DLayers = useMemo(
    () => Boolean(soloLayer3D) || layerIds3D.some((id) => visibleLayers[id] === false),
    [soloLayer3D, layerIds3D, visibleLayers]
  );

  // Cross-section slicer (15..100% along X and Y)
  const [sliceXPercent, setSliceXPercent] = useState<number>(100);
  const [sliceYPercent, setSliceYPercent] = useState<number>(100);

  // Zero-re-render animation phase ref (0..1) for smooth electron & hole carrier flow
  const animPhaseRef = useRef<number>(0);
  const drawSceneRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!showCarrierFlow || mosfets.length === 0) return;
    let rafId = 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      animPhaseRef.current = (animPhaseRef.current + dt * 0.55) % 1;
      drawSceneRef.current?.();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [showCarrierFlow, mosfets.length]);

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
    w: 900,
    h: 600,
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
  }, []);

  // Compute physical MOSFET parameters (tox, Cox, Cgs0, Cgd0, Cj, Cjsw, carrier direction)
  const mosfetPhysicsList = useMemo<Mosfet3DPhysicsInfo[]>(() => {
    const nwellBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const ndiffBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const pdiffBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (const b of boxes) {
      if (b.layer !== 'nwell' && b.layer !== 'ndiff' && b.layer !== 'pdiff') continue;
      const nb = {
        x1: Math.min(b.x1, b.x2),
        y1: Math.min(b.y1, b.y2),
        x2: Math.max(b.x1, b.x2),
        y2: Math.max(b.y1, b.y2),
      };
      if (b.layer === 'nwell') nwellBoxes.push(nb);
      else if (b.layer === 'ndiff') ndiffBoxes.push(nb);
      else pdiffBoxes.push(nb);
    }

    const diffNetTiles: Record<'ndiff' | 'pdiff', Array<{ x1: number; y1: number; x2: number; y2: number; name: string }>> = {
      ndiff: [],
      pdiff: [],
    };
    for (const n of nets) {
      for (const t of n.tiles) {
        if (t.layer === 'ndiff' || t.layer === 'pdiff') {
          const diffKey: 'ndiff' | 'pdiff' = t.layer === 'ndiff' ? 'ndiff' : 'pdiff';
          diffNetTiles[diffKey].push({
            x1: t.x1,
            y1: t.y1,
            x2: t.x2,
            y2: t.y2,
            name: n.name,
          });
        }
      }
    }

    const findNetAtPoint = (layer: 'ndiff' | 'pdiff', px: number, py: number): string | null => {
      const arr = diffNetTiles[layer];
      for (let i = 0; i < arr.length; i++) {
        const t = arr[i];
        if (px >= t.x1 && px <= t.x2 && py >= t.y1 && py <= t.y2) {
          return t.name;
        }
      }
      return null;
    };

    const eps0 = 8.8541878e-12; // F/m
    const epsOx = 3.9 * eps0; // ~3.453e-11 F/m for SiO2

    return mosfets.map((m) => {
      const model = m.type === 'nmos' ? tech.models.nmos : tech.models.pmos;
      const toxMeters = parseSpiceNumber(model.tox, 4.1e-9);
      const toxNm = Number((toxMeters * 1e9).toFixed(2));
      // 1 F/m^2 = 1e15 fF / 1e12 um^2 = 1000 fF/um^2
      const coxFfPerUm2 = Number(((epsOx / toxMeters) * 1000).toFixed(2));
      const cGateFf = Number((coxFfPerUm2 * m.wUm * m.lUm).toFixed(3));

      const cgsoFPerM = parseSpiceNumber(model.cgso, 2.5e-10);
      const cgdoFPerM = parseSpiceNumber(model.cgdo, 2.5e-10);
      const wMeters = m.wUm * 1e-6;
      const cGsOvFf = Number((cgsoFPerM * wMeters * 1e15).toFixed(3));
      const cGdOvFf = Number((cgdoFPerM * wMeters * 1e15).toFixed(3));

      const cjFPerM2 = parseSpiceNumber(model.cj, 9.5e-4);
      const cjswFPerM = parseSpiceNumber(model.cjsw, 2.5e-10);
      const cJunctionSourceFf = Number(
        ((cjFPerM2 * (m.asUm2 * 1e-12) + cjswFPerM * (m.psUm * 1e-6)) * 1e15).toFixed(3)
      );
      const cJunctionDrainFf = Number(
        ((cjFPerM2 * (m.adUm2 * 1e-12) + cjswFPerM * (m.pdUm * 1e-6)) * 1e15).toFixed(3)
      );

      const cb = m.channelBbox;
      const cx = (cb.x1 + cb.x2) / 2;
      const cy = (cb.y1 + cb.y2) / 2;
      const diffLayer: 'ndiff' | 'pdiff' = m.type === 'nmos' ? 'ndiff' : 'pdiff';
      const targetDiffBoxes = diffLayer === 'ndiff' ? ndiffBoxes : pdiffBoxes;

      const inNwell = nwellBoxes.some(
        (b) => cx >= b.x1 && cx <= b.x2 && cy >= b.y1 && cy <= b.y2
      );

      const hasDiffAt = (px: number, py: number) =>
        targetDiffBoxes.some(
          (b) => px >= b.x1 && px <= b.x2 && py >= b.y1 && py <= b.y2
        );

      const leftHasDiff = hasDiffAt(cb.x1 - 0.35, cy);
      const rightHasDiff = hasDiffAt(cb.x2 + 0.35, cy);
      const botHasDiff = hasDiffAt(cx, cb.y1 - 0.35);
      const topHasDiff = hasDiffAt(cx, cb.y2 + 0.35);

      const flowAxis: 'x' | 'y' =
        leftHasDiff || rightHasDiff || !(botHasDiff || topHasDiff) ? 'x' : 'y';

      let minSideExtent = flowAxis === 'x' ? cb.x1 - 3 : cb.y1 - 3;
      let maxSideExtent = flowAxis === 'x' ? cb.x2 + 3 : cb.y2 + 3;

      for (const b of targetDiffBoxes) {
        if (flowAxis === 'x') {
          if (cy >= b.y1 && cy <= b.y2 && b.x1 <= cb.x1 && b.x2 >= cb.x2) {
            minSideExtent = Math.max(cb.x1 - 6, b.x1 + 0.6);
            maxSideExtent = Math.min(cb.x2 + 6, b.x2 - 0.6);
          }
        } else {
          if (cx >= b.x1 && cx <= b.x2 && b.y1 <= cb.y1 && b.y2 >= cb.y2) {
            minSideExtent = Math.max(cb.y1 - 6, b.y1 + 0.6);
            maxSideExtent = Math.min(cb.y2 + 6, b.y2 - 0.6);
          }
        }
      }

      const netMin =
        flowAxis === 'x'
          ? findNetAtPoint(diffLayer, cb.x1 - 0.4, cy)
          : findNetAtPoint(diffLayer, cx, cb.y1 - 0.4);
      const netMax =
        flowAxis === 'x'
          ? findNetAtPoint(diffLayer, cb.x2 + 0.4, cy)
          : findNetAtPoint(diffLayer, cx, cb.y2 + 0.4);

      const vg =
        simResult?.nodeVoltages[m.gateNet] ??
        (m.type === 'nmos' ? vddVoltage : 0);
      const vs =
        simResult?.nodeVoltages[m.sourceNet] ??
        (m.type === 'nmos' ? 0 : vddVoltage);
      const vd =
        simResult?.nodeVoltages[m.drainNet] ??
        (m.type === 'nmos' ? vddVoltage : 0);
      const vb =
        simResult?.nodeVoltages[m.bulkNet] ??
        (m.type === 'nmos' ? 0 : vddVoltage);

      // Determine whether min side or max side is the physical Source
      let minIsSource = true;
      if (netMin === m.sourceNet && netMax === m.drainNet) {
        minIsSource = true;
      } else if (netMax === m.sourceNet && netMin === m.drainNet) {
        minIsSource = false;
      } else if (simResult && netMin && netMax) {
        const vMin = simResult.nodeVoltages[netMin] ?? 0;
        const vMax = simResult.nodeVoltages[netMax] ?? 0;
        minIsSource = m.type === 'nmos' ? vMin <= vMax : vMin >= vMax;
      }

      const carrierDir: 1 | -1 = minIsSource ? 1 : -1;
      const sourceExtent = minIsSource ? minSideExtent : maxSideExtent;
      const drainExtent = minIsSource ? maxSideExtent : minSideExtent;

      const liveOn = simResult ? simResult.mosfetStates[m.id] === 'ON' : true;
      const isOn = physicsMode === 'all_on' ? true : liveOn;

      return {
        mosfet: m,
        isOn,
        inNwell,
        flowAxis,
        carrierDir,
        sourceExtent,
        drainExtent,
        toxNm,
        coxFfPerUm2,
        cGateFf,
        cGsOvFf,
        cGdOvFf,
        cJunctionSourceFf,
        cJunctionDrainFf,
        vg,
        vs,
        vd,
        vb,
      };
    });
  }, [boxes, nets, mosfets, tech.models, simResult, physicsMode, vddVoltage]);

  // Build 3D physical silicon stack:
  // - Detailed Voxel Mode (small/medium cells): carved N-Well/Substrate pockets & internal-face culling via O(covered cells) bitmask rasterization
  // - Fast Direct-Box Mode (large GDS layouts): zero nx×ny grid allocation, O(N) RAM & 30-60 FPS interactive orbiting!
  const sceneData = useMemo(() => {
    const normBoxes = boxes
      .map((b) => ({
        ...b,
        x1: Math.min(b.x1, b.x2),
        y1: Math.min(b.y1, b.y2),
        x2: Math.max(b.x1, b.x2),
        y2: Math.max(b.y1, b.y2),
      }))
      .filter((b) => b.x2 > b.x1 && b.y2 > b.y1);

    if (normBoxes.length === 0) {
      return {
        voxels: [] as VoxelPrism[],
        buriedIslands: [] as BuriedIslandOverlay[],
        xs: [0, 10],
        ys: [0, 10],
        minX: 0,
        maxX: 10,
        minY: 0,
        maxY: 10,
        cutMaxX: 10,
        cutMinY: 0,
        centerX: 5,
        centerY: 5,
        isFastMode: false,
        gridCells: 0,
      };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of normBoxes) {
      minX = Math.min(minX, b.x1);
      maxX = Math.max(maxX, b.x2);
      minY = Math.min(minY, b.y1);
      maxY = Math.max(maxY, b.y2);
    }

    // Add a 2-lambda margin for the P-Substrate wafer
    const pad = 2;
    const waferX1 = minX - pad;
    const waferX2 = maxX + pad;
    const waferY1 = minY - pad;
    const waferY2 = maxY + pad;

    // Apply interactive X/Y cross-section cut planes:
    // X cuts from +X inward (exposing +X face to default SE camera)
    // Y cuts from -Y inward (exposing -Y front face to default SE & Front camera!)
    const cutMaxX = waferX1 + ((waferX2 - waferX1) * sliceXPercent) / 100;
    const cutMinY = waferY2 - ((waferY2 - waferY1) * sliceYPercent) / 100;

    // Build fast layer-bucketed net tile index once
    const netTilesByLayer = new Map<
      LayerId,
      Array<{ x1: number; y1: number; x2: number; y2: number; netName: string }>
    >();
    if (selectedNetName !== null || normBoxes.length <= 200) {
      for (const n of nets) {
        for (const t of n.tiles) {
          let arr = netTilesByLayer.get(t.layer);
          if (!arr) {
            arr = [];
            netTilesByLayer.set(t.layer, arr);
          }
          arr.push({
            x1: t.x1,
            y1: t.y1,
            x2: t.x2,
            y2: t.y2,
            netName: n.name,
          });
        }
      }
    }

    const findNetAt = (layer: LayerId, cx: number, cy: number): string | null => {
      const arr = netTilesByLayer.get(layer);
      if (!arr) return null;
      for (let i = 0; i < arr.length; i++) {
        const t = arr[i];
        if (cx >= t.x1 && cx <= t.x2 && cy >= t.y1 && cy <= t.y2) {
          return t.netName;
        }
      }
      return null;
    };

    // Vertical elevation helper with optional Explode gap
    const zRange = (
      baseZ1: number,
      baseZ2: number,
      levelIdx: number
    ): [number, number] => {
      const offset = levelIdx * explodeGap * 1.4;
      return [(baseZ1 + offset) * zScale, (baseZ2 + offset) * zScale];
    };

    // Estimate coordinate-compression grid size to decide Fast vs Detailed mode safely
    const xSetEst = new Set<number>([waferX1, Math.min(waferX2, cutMaxX)]);
    const ySetEst = new Set<number>([Math.max(waferY1, cutMinY), waferY2]);
    for (const b of normBoxes) {
      if (b.x1 <= cutMaxX) xSetEst.add(Math.min(b.x1, cutMaxX));
      if (b.x2 <= cutMaxX) xSetEst.add(Math.min(b.x2, cutMaxX));
      if (b.y1 >= cutMinY) ySetEst.add(Math.max(b.y1, cutMinY));
      if (b.y2 >= cutMinY) ySetEst.add(Math.max(b.y2, cutMinY));
    }
    const estGridCells = Math.max(0, (xSetEst.size - 1) * (ySetEst.size - 1));
    const useFastMode =
      renderMode === 'fast' ||
      (renderMode === 'auto' && (normBoxes.length > 65 || estGridCells > 1800)) ||
      // Hard safety guard: never allocate > 25,000 grid cells even if user clicks Detailed
      estGridCells > 25000;

    // =========================================================================
    // FAST DIRECT-BOX 3D MODE: O(N) memory, zero nx*ny voxel explosion!
    // =========================================================================
    if (useFastMode) {
      const fastVoxels: VoxelPrism[] = [];

      if (showSubstrate) {
        const [z1, z2] = zRange(-3.0, -0.05, 0);
        fastVoxels.push({
          ix: 0,
          iy: 0,
          x1: waferX1,
          x2: Math.min(waferX2, cutMaxX),
          y1: Math.max(waferY1, cutMinY),
          y2: waferY2,
          z1,
          z2,
          layer: 'substrate',
          color: '#334155',
          borderColor: '#475569',
          alpha: 0.65,
          netName: '0',
          isCutPosX: sliceXPercent < 100,
          isCutNegY: sliceYPercent < 100,
          zRank: 0,
        });
      }

      const fastLayerSpec: Partial<Record<
        LayerId,
        { bZ1: number; bZ2: number; lvl: number; zRank: number; alpha: number; colorOverride?: string; borderOverride?: string }
      >> = {
        dnwell: { bZ1: -2.5, bZ2: -1.75, lvl: 0.2, zRank: 0.5, alpha: 0.35 },
        nwell: { bZ1: -1.75, bZ2: 0.0, lvl: 0.45, zRank: 1, alpha: nwellOpacity },
        ndiff: { bZ1: -0.88, bZ2: 0.06, lvl: 0.95, zRank: 2, alpha: 0.94 },
        pdiff: { bZ1: -0.88, bZ2: 0.06, lvl: 0.95, zRank: 2, alpha: 0.94 },
        ntap: { bZ1: -0.88, bZ2: 0.06, lvl: 0.95, zRank: 2, alpha: 0.94 },
        ptap: { bZ1: -0.88, bZ2: 0.06, lvl: 0.95, zRank: 2, alpha: 0.94 },
        hv_ox: { bZ1: 0.06, bZ2: 0.22, lvl: 1.5, zRank: 4, alpha: 0.55 },
        poly: { bZ1: 0.2, bZ2: 1.32, lvl: 2.0, zRank: 5, alpha: 0.95 },
        res_high: { bZ1: 1.32, bZ2: 1.56, lvl: 2.15, zRank: 5.5, alpha: 0.72 },
        res_xhigh: { bZ1: 1.32, bZ2: 1.6, lvl: 2.2, zRank: 5.6, alpha: 0.78 },
        contact: {
          bZ1: 0.08,
          bZ2: 2.5,
          lvl: 2.5,
          zRank: 6,
          alpha: 0.98,
          colorOverride: '#e2e8f0',
          borderOverride: '#94a3b8',
        },
        metal1: { bZ1: 2.5, bZ2: 3.45, lvl: 3.0, zRank: 7, alpha: 0.92 },
        via1: { bZ1: 3.45, bZ2: 4.55, lvl: 3.5, zRank: 8, alpha: 0.98 },
        metal2: { bZ1: 4.55, bZ2: 5.5, lvl: 4.0, zRank: 9, alpha: 0.92 },
        via2: { bZ1: 5.5, bZ2: 6.6, lvl: 4.5, zRank: 10, alpha: 0.98 },
        metal3: { bZ1: 6.6, bZ2: 7.55, lvl: 5.0, zRank: 11, alpha: 0.92 },
        mim_cap: { bZ1: 7.55, bZ2: 8.65, lvl: 5.45, zRank: 11.5, alpha: 0.78 },
        via3: { bZ1: 7.55, bZ2: 8.65, lvl: 5.5, zRank: 12, alpha: 0.98 },
        metal4: { bZ1: 8.65, bZ2: 9.6, lvl: 6.0, zRank: 13, alpha: 0.92 },
        via4: { bZ1: 9.6, bZ2: 10.7, lvl: 6.5, zRank: 14, alpha: 0.98 },
        metal5: { bZ1: 10.7, bZ2: 11.65, lvl: 7.0, zRank: 15, alpha: 0.92 },
        via5: { bZ1: 11.65, bZ2: 12.75, lvl: 7.5, zRank: 16, alpha: 0.98 },
        metal6: { bZ1: 12.75, bZ2: 13.85, lvl: 8.0, zRank: 17, alpha: 0.92 },
        ind_mk: { bZ1: 13.9, bZ2: 14.1, lvl: 8.2, zRank: 17.5, alpha: 0.35 },
        passiv: { bZ1: 14.1, bZ2: 14.5, lvl: 8.6, zRank: 18, alpha: 0.4 },
      };

      for (let i = 0; i < normBoxes.length; i++) {
        const b = normBoxes[i];
        if (!visibleLayers[b.layer]) continue;
        const bx1 = Math.max(waferX1, b.x1);
        const bx2 = Math.min(cutMaxX, b.x2);
        const by1 = Math.max(cutMinY, b.y1);
        const by2 = Math.min(waferY2, b.y2);
        if (bx2 - bx1 < 1e-4 || by2 - by1 < 1e-4) continue;

        const spec = fastLayerSpec[b.layer] ?? {
          bZ1: 14.0,
          bZ2: 14.4,
          lvl: 8.4,
          zRank: 18,
          alpha: 0.65,
        };
        const lDef = tech.layers[b.layer];
        if (!lDef) continue;
        const [z1, z2] = zRange(spec.bZ1, spec.bZ2, spec.lvl);
        fastVoxels.push({
          ix: i,
          iy: 0,
          x1: bx1,
          x2: bx2,
          y1: by1,
          y2: by2,
          z1,
          z2,
          layer: b.layer,
          color: spec.colorOverride ?? lDef.color,
          borderColor: spec.borderOverride ?? lDef.borderColor,
          alpha: spec.alpha,
          netName:
            selectedNetName !== null
              ? findNetAt(b.layer, (bx1 + bx2) / 2, (by1 + by2) / 2)
              : null,
          isCutPosX: sliceXPercent < 100 && Math.abs(bx2 - cutMaxX) < 1e-3,
          isCutNegY: sliceYPercent < 100 && Math.abs(by1 - cutMinY) < 1e-3,
          zRank: spec.zRank,
        });
      }

      // Add crisp MOSFET channel & gate oxide prisms in Fast Mode too
      if (showChannels && mosfetPhysicsList.length <= 400) {
        const [chZ1, chZ2] = zRange(-0.38, 0.04, 1.0);
        const [oxZ1, oxZ2] = zRange(0.04, 0.36, 1.45);
        for (let i = 0; i < mosfetPhysicsList.length; i++) {
          const mp = mosfetPhysicsList[i];
          const cb = mp.mosfet.channelBbox;
          const x1 = Math.max(waferX1, cb.x1);
          const x2 = Math.min(cutMaxX, cb.x2);
          const y1 = Math.max(cutMinY, cb.y1);
          const y2 = Math.min(waferY2, cb.y2);
          if (x2 - x1 < 1e-4 || y2 - y1 < 1e-4) continue;

          const isNmos = mp.mosfet.type === 'nmos';
          fastVoxels.push({
            ix: i,
            iy: 1,
            x1,
            x2,
            y1,
            y2,
            z1: chZ1,
            z2: chZ2,
            layer: isNmos ? 'channel_n' : 'channel_p',
            color: isNmos
              ? mp.isOn
                ? '#10b981'
                : '#1e293b'
              : mp.isOn
              ? '#f59e0b'
              : '#365314',
            borderColor: isNmos ? '#6ee7b7' : '#fde047',
            alpha: mp.isOn ? 0.95 : 0.55,
            netName: null,
            mosfetId: mp.mosfet.id,
            isChannelOn: mp.isOn,
            zRank: 3,
          });
          fastVoxels.push({
            ix: i,
            iy: 2,
            x1,
            x2,
            y1,
            y2,
            z1: oxZ1,
            z2: oxZ2,
            layer: 'gate_oxide',
            color: '#38bdf8',
            borderColor: '#e0f2fe',
            alpha: 0.95,
            netName: null,
            mosfetId: mp.mosfet.id,
            zRank: 4,
          });
        }
      }

      // Collect buried diffusion overlays (capped for performance on huge chips)
      const buriedIslands: BuriedIslandOverlay[] = [];
      if (showBuriedXray && normBoxes.length <= 350) {
        const [diffZBot, diffZTop] = zRange(-0.88, 0.06, 0.95);
        const [, nwSurfaceZ] = zRange(-1.75, 0.0, 0.45);
        const [, subSurfaceZ] = zRange(-3.0, 0.0, 0);
        const nwellBoxes = normBoxes.filter((b) => b.layer === 'nwell');
        for (const b of normBoxes) {
          if (
            b.layer !== 'ndiff' &&
            b.layer !== 'pdiff' &&
            b.layer !== 'ntap' &&
            b.layer !== 'ptap'
          ) {
            continue;
          }
          if (!visibleLayers[b.layer]) continue;
          const bx1 = Math.max(waferX1, b.x1);
          const bx2 = Math.min(cutMaxX, b.x2);
          const by1 = Math.max(cutMinY, b.y1);
          const by2 = Math.min(waferY2, b.y2);
          if (bx2 - bx1 < 1e-3 || by2 - by1 < 1e-3) continue;
          const bcx = (bx1 + bx2) / 2;
          const bcy = (by1 + by2) / 2;
          const inNw = nwellBoxes.some(
            (nb) => bcx >= nb.x1 && bcx <= nb.x2 && bcy >= nb.y1 && bcy <= nb.y2
          );
          buriedIslands.push({
            layer: b.layer as 'ndiff' | 'pdiff' | 'ntap' | 'ptap',
            inNwell: inNw,
            bbox: { x1: bx1, y1: by1, x2: bx2, y2: by2 },
            zTop: diffZTop,
            zBot: diffZBot,
            zSurface: inNw ? nwSurfaceZ : subSurfaceZ,
            netName: null,
          });
        }
      }

      return {
        voxels: fastVoxels,
        buriedIslands,
        xs: [waferX1, cutMaxX],
        ys: [cutMinY, waferY2],
        minX: waferX1,
        maxX: waferX2,
        minY: waferY1,
        maxY: waferY2,
        cutMaxX,
        cutMinY,
        centerX: (minX + maxX) / 2,
        centerY: (minY + maxY) / 2,
        isFastMode: true,
        gridCells: estGridCells,
      };
    }

    // =========================================================================
    // DETAILED VOXEL MODE: Fast O(covered cells) Uint32Array bitmask rasterizer
    // =========================================================================
    const xs = Array.from(xSetEst)
      .filter((x) => x <= cutMaxX + 1e-6)
      .sort((a, b) => a - b);
    const ys = Array.from(ySetEst)
      .filter((y) => y >= cutMinY - 1e-6)
      .sort((a, b) => a - b);

    const nx = xs.length - 1;
    const ny = ys.length - 1;

    const layerBitMap: Partial<Record<LayerId, number>> = {
      nwell: 1 << 0,
      ndiff: 1 << 1,
      pdiff: 1 << 2,
      ntap: 1 << 3,
      ptap: 1 << 4,
      poly: 1 << 5,
      contact: 1 << 6,
      metal1: 1 << 7,
      via1: 1 << 8,
      metal2: 1 << 9,
      via2: 1 << 10,
      metal3: 1 << 11,
      via3: 1 << 12,
      metal4: 1 << 13,
      via4: 1 << 14,
      metal5: 1 << 15,
      via5: 1 << 16,
      metal6: 1 << 17,
      dnwell: 1 << 18,
      hv_ox: 1 << 19,
      res_high: 1 << 20,
      res_xhigh: 1 << 21,
      mim_cap: 1 << 22,
      passiv: 1 << 23,
      prbndry: 1 << 24,
      ind_mk: 1 << 25,
    };

    const lowerBound = (arr: number[], val: number): number => {
      let lo = 0;
      let hi = arr.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] < val - 1e-6) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };

    const cellMask = new Uint32Array(nx * ny);
    for (const b of normBoxes) {
      if (visibleLayers[b.layer] === false) continue;
      const bit = layerBitMap[b.layer] ?? 0;
      if (!bit) continue;
      const bx1 = Math.max(waferX1, b.x1);
      const bx2 = Math.min(cutMaxX, b.x2);
      const by1 = Math.max(cutMinY, b.y1);
      const by2 = Math.min(waferY2, b.y2);
      if (bx2 <= bx1 + 1e-5 || by2 <= by1 + 1e-5) continue;

      const ix1 = lowerBound(xs, bx1);
      const ix2 = Math.min(nx, lowerBound(xs, bx2));
      const iy1 = lowerBound(ys, by1);
      const iy2 = Math.min(ny, lowerBound(ys, by2));
      for (let ix = ix1; ix < ix2; ix++) {
        const rowOff = ix * ny;
        for (let iy = iy1; iy < iy2; iy++) {
          cellMask[rowOff + iy] |= bit;
        }
      }
    }

    const findMosfetAt = (cx: number, cy: number): Mosfet3DPhysicsInfo | undefined =>
      mosfetPhysicsList.find(
        (mp) =>
          cx >= mp.mosfet.channelBbox.x1 &&
          cx <= mp.mosfet.channelBbox.x2 &&
          cy >= mp.mosfet.channelBbox.y1 &&
          cy <= mp.mosfet.channelBbox.y2
      );

    // Grid of created voxels per layer key for internal-face culling
    const gridMap = new Map<string, VoxelPrism>();
    const keyOf = (layerKey: string, ix: number, iy: number) =>
      `${layerKey}:${ix}:${iy}`;

    for (let ix = 0; ix < nx; ix++) {
      const x1 = xs[ix];
      const x2 = xs[ix + 1];
      if (x2 - x1 < 1e-4) continue;
      const cx = (x1 + x2) / 2;
      const rowOff = ix * ny;

      for (let iy = 0; iy < ny; iy++) {
        const y1 = ys[iy];
        const y2 = ys[iy + 1];
        if (y2 - y1 < 1e-4) continue;
        const cy = (y1 + y2) / 2;

        const mask = cellMask[rowOff + iy];
        const has = (lid: LayerId): boolean => (mask & (layerBitMap[lid] ?? 0)) !== 0;

        const hasDnwell = has('dnwell');
        const hasNwell = has('nwell');
        const hasNdiff = has('ndiff');
        const hasPdiff = has('pdiff');
        const hasNtap = has('ntap');
        const hasPtap = has('ptap');
        const hasPoly = has('poly');
        const hasHvOx = has('hv_ox');
        const hasResHigh = has('res_high');
        const hasResXHigh = has('res_xhigh');
        const hasMimCap = has('mim_cap');
        const hasPassiv = has('passiv');
        const hasIndMk = has('ind_mk');

        const isNmosChannel = hasNdiff && hasPoly && !hasNwell;
        const isPmosChannel = hasPdiff && hasPoly && hasNwell;
        const hasBuriedInNwell =
          hasNwell && (hasPdiff || hasNtap || hasNdiff || hasPtap);
        const hasBuriedInSub =
          !hasNwell && (hasNdiff || hasPtap || hasPdiff || hasNtap);

        // 0. P-Substrate Base Wafer (z: -3.0 .. 0.0, carved around Deep N-Well, N-Well, and buried diffusions!)
        if (showSubstrate) {
          let subTop = 0.0;
          if (hasDnwell) subTop = -2.55;
          else if (hasNwell) subTop = -1.75;
          else if (isNmosChannel) subTop = -0.38;
          else if (hasBuriedInSub) subTop = -0.88;

          const [z1, z2] = zRange(-3.0, subTop, 0);
          gridMap.set(keyOf('substrate', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1,
            z2,
            layer: 'substrate',
            color: '#334155',
            borderColor: '#475569',
            alpha: 0.68,
            netName: '0',
          });
        }

        // 0b. Deep N-Well (DNW) Buried Isolation Plate (z: -2.55 .. -1.75) + Isolated P-Well pocket above it!
        if (hasDnwell) {
          const dnwDef = tech.layers.dnwell;
          const [dz1, dz2] = zRange(-2.55, -1.75, 0.2);
          gridMap.set(keyOf('dnwell', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1: dz1,
            z2: dz2,
            layer: 'dnwell',
            color: dnwDef?.color ?? '#06b6d4',
            borderColor: dnwDef?.borderColor ?? '#22d3ee',
            alpha: Math.max(0.42, nwellOpacity + 0.14),
            netName: findNetAt('dnwell', cx, cy),
          });
          // Triple-Well Isolated P-Well pocket sitting between DNW floor (-1.75) and silicon surface (0.0)
          if (showSubstrate && !hasNwell) {
            let ipwTop = 0.0;
            if (isNmosChannel) ipwTop = -0.38;
            else if (hasBuriedInSub) ipwTop = -0.88;
            const [pz1, pz2] = zRange(-1.75, ipwTop, 0.45);
            gridMap.set(keyOf('ipwell', ix, iy), {
              ix,
              iy,
              x1,
              x2,
              y1,
              y2,
              z1: pz1,
              z2: pz2,
              layer: 'substrate',
              color: '#475569',
              borderColor: '#64748b',
              alpha: 0.56,
              netName: null,
            });
          }
        }

        // 1. N-Well Tub implanted in top of wafer (z: -1.75 .. 0.0, carved around buried P+/N+ Tap & PMOS Channel!)
        if (hasNwell) {
          let nwTop = 0.0;
          if (isPmosChannel) nwTop = -0.38;
          else if (hasBuriedInNwell) nwTop = -0.88;

          const [z1, z2] = zRange(-1.75, nwTop, 0.45);
          gridMap.set(keyOf('nwell', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1,
            z2,
            layer: 'nwell',
            color: tech.layers.nwell.color,
            borderColor: tech.layers.nwell.borderColor,
            alpha: nwellOpacity,
            netName: findNetAt('nwell', cx, cy),
          });
        }

        // 2. Active Buried Diffusions & Self-Aligned MOSFET Inversion Channel + Gate Oxide (LV thin tox vs HV thick tox!)
        if (isNmosChannel || isPmosChannel) {
          const mp = findMosfetAt(cx, cy);
          const isChanOn = mp ? mp.isOn : true;

          // 2a. Inversion Channel (channel_n in P-Sub/IPW or channel_p buried in N-Well: z: -0.38 .. 0.02)
          if (showChannels) {
            const chanLayer = isNmosChannel ? 'channel_n' : 'channel_p';
            const [chZ1, chZ2] = zRange(-0.38, 0.02, 1.0);
            gridMap.set(keyOf(chanLayer, ix, iy), {
              ix,
              iy,
              x1,
              x2,
              y1,
              y2,
              z1: chZ1,
              z2: chZ2,
              layer: chanLayer,
              color: isNmosChannel
                ? isChanOn
                  ? '#10b981'
                  : '#1e293b'
                : isChanOn
                ? '#f59e0b'
                : '#365314',
              borderColor: isNmosChannel
                ? isChanOn
                  ? '#6ee7b7'
                  : '#475569'
                : isChanOn
                ? '#fde047'
                : '#84cc16',
              alpha: isChanOn ? 0.95 : 0.55,
              netName: null,
              mosfetId: mp?.mosfet.id,
              isChannelOn: isChanOn,
              isBuriedInWell: isPmosChannel,
              isBuriedInSub: isNmosChannel,
            });
          }

          // 2b. Gate Oxide (SiO2): physically thicker golden-amber dielectric under Thick Gate Oxide (hv_ox)!
          const [oxZ1, oxZ2] = zRange(0.02, hasHvOx ? 0.58 : 0.36, 1.45);
          gridMap.set(keyOf('gate_oxide', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1: oxZ1,
            z2: oxZ2,
            layer: 'gate_oxide',
            color: hasHvOx ? '#f59e0b' : '#38bdf8',
            borderColor: hasHvOx ? '#fef08a' : '#e0f2fe',
            alpha: 0.96,
            netName: null,
            mosfetId: mp?.mosfet.id,
          });
        } else {
          // Buried N+ Active Diffusion (implanted from z = -0.88 up to z = 0.06)
          if (hasNdiff) {
            const [z1, z2] = zRange(-0.88, 0.06, 0.95);
            gridMap.set(keyOf('ndiff', ix, iy), {
              ix,
              iy,
              x1,
              x2,
              y1,
              y2,
              z1,
              z2,
              layer: 'ndiff',
              color: tech.layers.ndiff.color,
              borderColor: tech.layers.ndiff.borderColor,
              alpha: 0.94,
              netName: findNetAt('ndiff', cx, cy),
              isBuriedInWell: hasNwell,
              isBuriedInSub: !hasNwell,
            });
          }
          // Buried P+ Active Diffusion inside N-Well (implanted from z = -0.88 up to z = 0.06)
          if (hasPdiff) {
            const [z1, z2] = zRange(-0.88, 0.06, 0.95);
            gridMap.set(keyOf('pdiff', ix, iy), {
              ix,
              iy,
              x1,
              x2,
              y1,
              y2,
              z1,
              z2,
              layer: 'pdiff',
              color: tech.layers.pdiff.color,
              borderColor: tech.layers.pdiff.borderColor,
              alpha: 0.94,
              netName: findNetAt('pdiff', cx, cy),
              isBuriedInWell: hasNwell,
              isBuriedInSub: !hasNwell,
            });
          }
        }

        // Buried N+ Well Tie (N-Tap) inside N-Well (z = -0.88 .. 0.06)
        if (hasNtap) {
          const [z1, z2] = zRange(-0.88, 0.06, 0.95);
          gridMap.set(keyOf('ntap', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1,
            z2,
            layer: 'ntap',
            color: tech.layers.ntap.color,
            borderColor: tech.layers.ntap.borderColor,
            alpha: 0.94,
            netName: findNetAt('ntap', cx, cy),
            isBuriedInWell: hasNwell,
            isBuriedInSub: !hasNwell,
          });
        }

        // Buried P+ Substrate Tie (P-Tap) inside P-Substrate (z = -0.88 .. 0.06)
        if (hasPtap) {
          const [z1, z2] = zRange(-0.88, 0.06, 0.95);
          gridMap.set(keyOf('ptap', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1,
            z2,
            layer: 'ptap',
            color: tech.layers.ptap.color,
            borderColor: tech.layers.ptap.borderColor,
            alpha: 0.94,
            netName: findNetAt('ptap', cx, cy),
            isBuriedInWell: hasNwell,
            isBuriedInSub: !hasNwell,
          });
        }

        // 2c. Thick Gate Oxide (hv_ox) collar outside channel (z: 0.06 .. 0.24)
        if (hasHvOx && !(isNmosChannel || isPmosChannel)) {
          const hvDef = tech.layers.hv_ox;
          const [hz1, hz2] = zRange(0.06, 0.24, 1.45);
          gridMap.set(keyOf('hv_ox', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1: hz1,
            z2: hz2,
            layer: 'hv_ox',
            color: hvDef?.color ?? '#f59e0b',
            borderColor: hvDef?.borderColor ?? '#fbbf24',
            alpha: 0.42,
            netName: null,
          });
        }

        // 3. Polysilicon Gate / Interconnect (steps cleanly up over LV or thicker HV Gate Oxide!)
        if (hasPoly) {
          const baseBottom = isNmosChannel || isPmosChannel ? (hasHvOx ? 0.58 : 0.36) : 0.16;
          const baseTop = isNmosChannel || isPmosChannel ? (hasHvOx ? 1.56 : 1.38) : 1.16;
          const [z1, z2] = zRange(baseBottom, baseTop, 2.0);
          gridMap.set(keyOf('poly', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1,
            z2,
            layer: 'poly',
            color: tech.layers.poly.color,
            borderColor: tech.layers.poly.borderColor,
            alpha: 0.95,
            netName: findNetAt('poly', cx, cy),
          });
        }

        // 3b. Salicide Block / High-R / XHigh-R Insulating Cap Film on top of Poly/Diffusion Resistor
        if (hasResHigh || hasResXHigh) {
          const rLid: LayerId = hasResXHigh ? 'res_xhigh' : 'res_high';
          const rDef = tech.layers[rLid];
          const rBot = hasPoly ? 1.18 : 0.08;
          const [rz1, rz2] = zRange(rBot, rBot + 0.32, 2.2);
          gridMap.set(keyOf(rLid, ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1: rz1,
            z2: rz2,
            layer: rLid,
            color: rDef?.color ?? '#d946ef',
            borderColor: rDef?.borderColor ?? '#f0abfc',
            alpha: 0.68,
            netName: null,
          });
        }

        // 4. Contact Plug (reaches from top of Poly or Buried Diffusion up to Metal 1)
        if (has('contact')) {
          const botBase = hasPoly ? 1.16 : 0.06;
          const [z1, z2] = zRange(botBase, 2.5, 2.5);
          gridMap.set(keyOf('contact', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1,
            z2,
            layer: 'contact',
            color: '#e2e8f0',
            borderColor: '#94a3b8',
            alpha: 0.98,
            netName: findNetAt('contact', cx, cy),
          });
        }

        // 5. Multi-Level Metal & Via Stack (M1..M6, Via1..Via5)
        const metalViaStack: Array<{
          lid: LayerId;
          bZ1: number;
          bZ2: number;
          lvl: number;
          isVia?: boolean;
        }> = [
          { lid: 'metal1', bZ1: 2.5, bZ2: 3.45, lvl: 3.0 },
          { lid: 'via1', bZ1: 3.45, bZ2: 4.55, lvl: 3.5, isVia: true },
          { lid: 'metal2', bZ1: 4.55, bZ2: 5.5, lvl: 4.0 },
          { lid: 'via2', bZ1: 5.5, bZ2: 6.6, lvl: 4.5, isVia: true },
          { lid: 'metal3', bZ1: 6.6, bZ2: 7.55, lvl: 5.0 },
          { lid: 'via3', bZ1: 7.55, bZ2: 8.65, lvl: 5.5, isVia: true },
          { lid: 'metal4', bZ1: 8.65, bZ2: 9.6, lvl: 6.0 },
          { lid: 'via4', bZ1: 9.6, bZ2: 10.7, lvl: 6.5, isVia: true },
          { lid: 'metal5', bZ1: 10.7, bZ2: 11.65, lvl: 7.0 },
          { lid: 'via5', bZ1: 11.65, bZ2: 12.75, lvl: 7.5, isVia: true },
          { lid: 'metal6', bZ1: 12.75, bZ2: 13.85, lvl: 8.0 },
        ];

        for (const mv of metalViaStack) {
          if (has(mv.lid)) {
            const [z1, z2] = zRange(mv.bZ1, mv.bZ2, mv.lvl);
            gridMap.set(keyOf(mv.lid, ix, iy), {
              ix,
              iy,
              x1,
              x2,
              y1,
              y2,
              z1,
              z2,
              layer: mv.lid,
              color: tech.layers[mv.lid].color,
              borderColor: tech.layers[mv.lid].borderColor,
              alpha: mv.isVia ? 0.98 : 0.92,
              netName: findNetAt(mv.lid, cx, cy),
            });
          }
        }

        // 5b. High-k MIM Capacitor Dielectric (CAPM) slab between upper metal plates
        if (hasMimCap) {
          const mimDef = tech.layers.mim_cap;
          const useM2M3 = has('metal2') && has('metal3') && !has('metal4');
          const [mz1, mz2] = useM2M3 ? zRange(5.5, 6.55, 4.45) : zRange(7.55, 8.6, 5.45);
          gridMap.set(keyOf('mim_cap', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1: mz1,
            z2: mz2,
            layer: 'mim_cap',
            color: mimDef?.color ?? '#14b8a6',
            borderColor: mimDef?.borderColor ?? '#5eead4',
            alpha: 0.78,
            netName: null,
          });
        }

        // 5c. RF Inductor Keep-out & Top Passivation Glass / Pad Window
        if (hasIndMk) {
          const indDef = tech.layers.ind_mk;
          const [iz1, iz2] = zRange(13.88, 14.08, 8.2);
          gridMap.set(keyOf('ind_mk', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1: iz1,
            z2: iz2,
            layer: 'ind_mk',
            color: indDef?.color ?? '#22d3ee',
            borderColor: indDef?.borderColor ?? '#67e8f9',
            alpha: 0.32,
            netName: null,
          });
        }
        if (hasPassiv) {
          const pDef = tech.layers.passiv;
          const [pz1, pz2] = zRange(14.1, 14.48, 8.6);
          gridMap.set(keyOf('passiv', ix, iy), {
            ix,
            iy,
            x1,
            x2,
            y1,
            y2,
            z1: pz1,
            z2: pz2,
            layer: 'passiv',
            color: pDef?.color ?? '#38bdf8',
            borderColor: pDef?.borderColor ?? '#bae6fd',
            alpha: 0.38,
            netName: null,
          });
        }
      }
    }

    // Mark internal shared faces between contiguous cells of the same layer.
    // For Deep N-Well, N-Well, and P-Substrate, also cull internal grid seams where they wrap around buried pockets
    // when explodeGap === 0 so the translucent wells look like clean continuous glass tubs!
    for (const [entryKey, v] of gridMap.entries()) {
      const lk = entryKey.slice(0, entryKey.indexOf(':'));
      const isTubLayer =
        v.layer === 'dnwell' ||
        v.layer === 'nwell' ||
        v.layer === 'substrate' ||
        v.layer === 'hv_ox' ||
        v.layer === 'passiv';
      const sameZOrTub = (nb: VoxelPrism | undefined) => {
        if (!nb) return false;
        if (Math.abs(nb.z1 - v.z1) < 1e-3 && Math.abs(nb.z2 - v.z2) < 1e-3) {
          return true;
        }
        if (isTubLayer && explodeGap === 0 && Math.abs(nb.z1 - v.z1) < 1e-3) {
          return true;
        }
        return false;
      };

      const posX = gridMap.get(keyOf(lk, v.ix + 1, v.iy));
      if (sameZOrTub(posX)) v.hidePosX = true;

      const negX = gridMap.get(keyOf(lk, v.ix - 1, v.iy));
      if (sameZOrTub(negX)) v.hideNegX = true;

      const posY = gridMap.get(keyOf(lk, v.ix, v.iy + 1));
      if (sameZOrTub(posY)) v.hidePosY = true;

      const negY = gridMap.get(keyOf(lk, v.ix, v.iy - 1));
      if (sameZOrTub(negY)) v.hideNegY = true;

      if (sliceXPercent < 100 && Math.abs(v.x2 - cutMaxX) < 1e-3) {
        v.isCutPosX = true;
      }
      if (sliceYPercent < 100 && Math.abs(v.y1 - cutMinY) < 1e-3) {
        v.isCutNegY = true;
      }
    }

    // Collect buried diffusion boxes (clipped to current cross-section slice) for X-Ray & PN Depletion overlay
    const buriedIslands: BuriedIslandOverlay[] = [];
    const [diffZBot, diffZTop] = zRange(-0.88, 0.06, 0.95);
    const [, nwSurfaceZ] = zRange(-1.75, 0.0, 0.45);
    const [, subSurfaceZ] = zRange(-3.0, 0.0, 0);

    for (const b of normBoxes) {
      if (
        b.layer !== 'ndiff' &&
        b.layer !== 'pdiff' &&
        b.layer !== 'ntap' &&
        b.layer !== 'ptap'
      ) {
        continue;
      }
      if (!visibleLayers[b.layer]) continue;
      const bx1 = Math.max(waferX1, b.x1);
      const bx2 = Math.min(cutMaxX, b.x2);
      const by1 = Math.max(cutMinY, b.y1);
      const by2 = Math.min(waferY2, b.y2);
      if (bx2 - bx1 < 1e-3 || by2 - by1 < 1e-3) continue;

      const bcx = (bx1 + bx2) / 2;
      const bcy = (by1 + by2) / 2;
      const inNw = normBoxes.some(
        (nb) =>
          nb.layer === 'nwell' &&
          bcx >= nb.x1 &&
          bcx <= nb.x2 &&
          bcy >= nb.y1 &&
          bcy <= nb.y2
      );

      buriedIslands.push({
        layer: b.layer as 'ndiff' | 'pdiff' | 'ntap' | 'ptap',
        inNwell: inNw,
        bbox: { x1: bx1, y1: by1, x2: bx2, y2: by2 },
        zTop: diffZTop,
        zBot: diffZBot,
        zSurface: inNw ? nwSurfaceZ : subSurfaceZ,
        netName: findNetAt(b.layer, bcx, bcy),
      });
    }

    return {
      voxels: Array.from(gridMap.values()),
      buriedIslands,
      xs,
      ys,
      minX: waferX1,
      maxX: waferX2,
      minY: waferY1,
      maxY: waferY2,
      cutMaxX,
      cutMinY,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      isFastMode: false,
      gridCells: nx * ny,
    };
  }, [
    boxes,
    nets,
    tech.layers,
    visibleLayers,
    zScale,
    explodeGap,
    nwellOpacity,
    showSubstrate,
    showChannels,
    showBuriedXray,
    selectedNetName,
    renderMode,
    sliceXPercent,
    sliceYPercent,
    mosfetPhysicsList,
  ]);

  // 3D -> 2D Orthographic/Isometric Projection around (centerX, centerY, z=2)
  const project3D = useCallback(
    (x: number, y: number, z: number): { sx: number; sy: number; depth: number } => {
      const dx = x - sceneData.centerX;
      const dy = y - sceneData.centerY;
      const dz = z - 2.0;

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      // Rotate in XY plane by yaw
      const rx = dx * cosY - dy * sinY;
      const ry = dx * sinY + dy * cosY;

      // Tilt by pitch (Z is vertical up on screen)
      const screenX = rx * zoom + canvasSize.w / 2 + pan.x;
      const screenY =
        (-ry * sinP - dz * cosP) * zoom + canvasSize.h / 2 + pan.y;
      const depth = ry * cosP - dz * sinP;

      return { sx: screenX, sy: screenY, depth };
    },
    [sceneData.centerX, sceneData.centerY, yaw, pitch, zoom, canvasSize, pan]
  );

  // Smart Cross-Section Helpers
  const handleSliceThroughMosfet = (targetType: 'pmos' | 'nmos') => {
    const target =
      mosfets.find((m) => m.type === targetType) || mosfets[0];
    if (!target) {
      setYaw(-0.18);
      setPitch(0.26);
      setSliceYPercent(55);
      return;
    }
    const cy = (target.channelBbox.y1 + target.channelBbox.y2) / 2;
    const spanY = Math.max(1, sceneData.maxY - sceneData.minY);
    const pctY = Math.round(((sceneData.maxY - cy) / spanY) * 100);
    setSliceXPercent(100);
    setSliceYPercent(Math.max(15, Math.min(95, pctY)));
    setYaw(-0.2);
    setPitch(0.28);
    setPan({ x: 0, y: 45 });
  };

  const handleSliceSideGate = () => {
    if (mosfets.length === 0) {
      setYaw(-Math.PI / 2 + 0.22);
      setPitch(0.28);
      setSliceXPercent(55);
      return;
    }
    const avgCx =
      mosfets.reduce(
        (acc, m) => acc + (m.channelBbox.x1 + m.channelBbox.x2) / 2,
        0
      ) / mosfets.length;
    const spanX = Math.max(1, sceneData.maxX - sceneData.minX);
    const pctX = Math.round(((avgCx - sceneData.minX) / spanX) * 100);
    setSliceYPercent(100);
    setSliceXPercent(Math.max(15, Math.min(95, pctX)));
    setYaw(-Math.PI / 2 + 0.25);
    setPitch(0.28);
    setPan({ x: 0, y: 45 });
  };

  // Pre-sort 3D prisms back-to-front ONLY when voxels or camera angles change (not on carrier animation ticks!)
  const sortedVoxels = useMemo(() => {
    const viewDirX = Math.sin(yaw) * Math.cos(pitch);
    const viewDirY = Math.cos(yaw) * Math.cos(pitch);
    const viewDirZ = -Math.sin(pitch);

    if (sceneData.isFastMode) {
      return [...sceneData.voxels].sort((a, b) => {
        const ra = a.zRank ?? 0;
        const rb = b.zRank ?? 0;
        if (ra !== rb) {
          return viewDirZ <= 0 ? ra - rb : rb - ra;
        }
        const depthA = ((a.x1 + a.x2) * 0.5) * viewDirX + ((a.y1 + a.y2) * 0.5) * viewDirY;
        const depthB = ((b.x1 + b.x2) * 0.5) * viewDirX + ((b.y1 + b.y2) * 0.5) * viewDirY;
        return depthB - depthA;
      });
    }

    // Exact rectilinear back-to-front sort order along X, Y, and Z for Detailed Voxel Mode
    return [...sceneData.voxels].sort((a, b) => {
      if (a.ix !== b.ix) {
        return viewDirX >= 0 ? b.ix - a.ix : a.ix - b.ix;
      }
      if (a.iy !== b.iy) {
        return viewDirY >= 0 ? b.iy - a.iy : a.iy - b.iy;
      }
      return viewDirZ >= 0 ? b.z1 - a.z1 : a.z1 - b.z1;
    });
  }, [sceneData.voxels, sceneData.isFastMode, yaw, pitch]);

  // Render 3D Scene (callable from rAF without causing React re-renders!)
  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const animPhase = animPhaseRef.current;
    const { w, h } = canvasSize;
    ctx.clearRect(0, 0, w, h);

    // Deep space / studio gradient background
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#050811');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Draw 3D Wafer Reference Grid at Z = 0 (adaptive spacing for huge GDS layouts)
    ctx.save();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.35)';
    ctx.lineWidth = 1;
    const spanMax = Math.max(sceneData.maxX - sceneData.minX, sceneData.maxY - sceneData.minY);
    const gridStep = spanMax > 400 ? 50 : spanMax > 150 ? 20 : spanMax > 75 ? 10 : 5;
    const gMinX = Math.floor(sceneData.minX / gridStep) * gridStep;
    const gMaxX = Math.ceil(sceneData.maxX / gridStep) * gridStep;
    const gMinY = Math.floor(sceneData.minY / gridStep) * gridStep;
    const gMaxY = Math.ceil(sceneData.maxY / gridStep) * gridStep;

    ctx.beginPath();
    for (let gx = gMinX; gx <= gMaxX; gx += gridStep) {
      const p1 = project3D(gx, gMinY, 0);
      const p2 = project3D(gx, gMaxY, 0);
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
    }
    for (let gy = gMinY; gy <= gMaxY; gy += gridStep) {
      const p1 = project3D(gMinX, gy, 0);
      const p2 = project3D(gMaxX, gy, 0);
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
    }
    ctx.stroke();
    ctx.restore();

    // Camera view vector in world space (points from camera into scene, so larger = further away)
    const viewDirX = Math.sin(yaw) * Math.cos(pitch);
    const viewDirY = Math.cos(yaw) * Math.cos(pitch);
    const viewDirZ = -Math.sin(pitch);

    const drawQuad = (
      pts: Array<{ sx: number; sy: number }>,
      fill: string,
      stroke: string | null,
      lineWidth = 0.8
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

    for (const v of sortedVoxels) {
      const isDimmed =
        selectedNetName !== null &&
        v.netName !== selectedNetName &&
        v.layer !== 'substrate' &&
        v.layer !== 'gate_oxide' &&
        v.layer !== 'channel_n' &&
        v.layer !== 'channel_p';
      const isHighlighted =
        selectedNetName !== null && v.netName === selectedNetName;

      const baseColor = isHighlighted ? '#fde047' : v.color;
      const alpha = isDimmed ? 0.14 : v.alpha;
      const edgeStroke = isHighlighted
        ? '#ffffff'
        : isDimmed
        ? null
        : shadeColor(v.borderColor, 0.9, Math.min(1, alpha + 0.12));

      // 8 vertices of the 3D prism
      const p000 = project3D(v.x1, v.y1, v.z1);
      const p100 = project3D(v.x2, v.y1, v.z1);
      const p110 = project3D(v.x2, v.y2, v.z1);
      const p010 = project3D(v.x1, v.y2, v.z1);

      const p001 = project3D(v.x1, v.y1, v.z2);
      const p101 = project3D(v.x2, v.y1, v.z2);
      const p111 = project3D(v.x2, v.y2, v.z2);
      const p011 = project3D(v.x1, v.y2, v.z2);

      // 1. Bottom (-Z) face
      if (viewDirZ > 0) {
        drawQuad(
          [p000, p100, p110, p010],
          shadeColor(baseColor, 0.52, alpha),
          null
        );
      }

      // 2. X-normal face facing the camera
      if (viewDirX > 0 && !v.hideNegX) {
        drawQuad(
          [p000, p010, p011, p001],
          shadeColor(baseColor, 0.74, alpha),
          edgeStroke
        );
      } else if (viewDirX <= 0 && !v.hidePosX) {
        const isCut = Boolean(v.isCutPosX);
        drawQuad(
          [p100, p110, p111, p101],
          shadeColor(baseColor, isCut ? 1.02 : 0.82, isCut ? Math.min(1, alpha + 0.18) : alpha),
          isCut ? v.borderColor : edgeStroke,
          isCut ? 1.4 : 0.8
        );
      }

      // 3. Y-normal face facing the camera
      if (viewDirY > 0 && !v.hideNegY) {
        const isCut = Boolean(v.isCutNegY);
        drawQuad(
          [p000, p100, p101, p001],
          shadeColor(baseColor, isCut ? 1.04 : 0.88, isCut ? Math.min(1, alpha + 0.18) : alpha),
          isCut ? v.borderColor : edgeStroke,
          isCut ? 1.4 : 0.8
        );
      } else if (viewDirY <= 0 && !v.hidePosY) {
        drawQuad(
          [p010, p110, p111, p011],
          shadeColor(baseColor, 0.68, alpha),
          edgeStroke
        );
      }

      // 4. Top (+Z) face (drawn last when looking from above)
      // Note: When explodeGap === 0, N-Well & Substrate are carved underneath buried diffusions/channels,
      // so we skip drawing the internal pocket floor as a bright top face to keep buried diffusions crystal clear!
      const isCarvedPocketFloor =
        explodeGap === 0 &&
        ((v.layer === 'nwell' && v.z2 < -0.1 * zScale) ||
          (v.layer === 'substrate' && v.z2 < -0.1 * zScale));

      if (viewDirZ <= 0 && !isCarvedPocketFloor) {
        drawQuad(
          [p001, p101, p111, p011],
          shadeColor(baseColor, 1.08, alpha),
          null
        );
        if (edgeStroke) {
          ctx.strokeStyle = edgeStroke;
          ctx.lineWidth = isHighlighted ? 1.8 : 1.0;
          ctx.beginPath();
          if (!v.hideNegY) {
            ctx.moveTo(p001.sx, p001.sy);
            ctx.lineTo(p101.sx, p101.sy);
          }
          if (!v.hidePosX) {
            ctx.moveTo(p101.sx, p101.sy);
            ctx.lineTo(p111.sx, p111.sy);
          }
          if (!v.hidePosY) {
            ctx.moveTo(p111.sx, p111.sy);
            ctx.lineTo(p011.sx, p011.sy);
          }
          if (!v.hideNegX) {
            ctx.moveTo(p011.sx, p011.sy);
            ctx.lineTo(p001.sx, p001.sy);
          }
          ctx.stroke();
        }
      }
    }

    // ========================================================================
    // PASS 2: BURIED DIFFUSION X-RAY DEPTH & PN DEPLETION JUNCTION HALO
    // Shows P+ Diffusion & N-Tap buried deep inside N-Well (and N+ / P-Tap in P-Sub)
    // ========================================================================
    if (showBuriedXray) {
      for (const isl of sceneData.buriedIslands) {
        const { x1, y1, x2, y2 } = isl.bbox;
        const zBot = isl.zBot;
        const zSurf = isl.zSurface;

        // Bottom buried junction corners at depth z = -xj (-0.88)
        const b00 = project3D(x1, y1, zBot);
        const b10 = project3D(x2, y1, zBot);
        const b11 = project3D(x2, y2, zBot);
        const b01 = project3D(x1, y2, zBot);

        // Surface cutout rim corners at z = 0.0 (top of N-Well / P-Substrate)
        const s00 = project3D(x1, y1, zSurf);
        const s10 = project3D(x2, y1, zSurf);
        const s11 = project3D(x2, y2, zSurf);
        const s01 = project3D(x1, y2, zSurf);

        const isPdiffInWell = isl.layer === 'pdiff' && isl.inNwell;
        const isNdiffInSub = isl.layer === 'ndiff' && !isl.inNwell;

        ctx.save();

        // 1. PN Junction Depletion Region Halo at buried floor (z = -xj)
        if (showCapacitances && (isPdiffInWell || isNdiffInSub)) {
          const depPad = 0.28;
          const d00 = project3D(x1 - depPad, y1 - depPad, zBot - 0.08 * zScale);
          const d10 = project3D(x2 + depPad, y1 - depPad, zBot - 0.08 * zScale);
          const d11 = project3D(x2 + depPad, y2 + depPad, zBot - 0.08 * zScale);
          const d01 = project3D(x1 - depPad, y2 + depPad, zBot - 0.08 * zScale);

          ctx.fillStyle = isPdiffInWell
            ? 'rgba(251, 191, 36, 0.14)'
            : 'rgba(56, 189, 248, 0.14)';
          ctx.strokeStyle = isPdiffInWell
            ? 'rgba(253, 224, 71, 0.7)'
            : 'rgba(125, 211, 252, 0.7)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(d00.sx, d00.sy);
          ctx.lineTo(d10.sx, d10.sy);
          ctx.lineTo(d11.sx, d11.sy);
          ctx.lineTo(d01.sx, d01.sy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        // 2. Buried Floor Footprint & Vertical Depth Pillars inside N-Well / P-Sub
        const depthStroke = isl.inNwell
          ? isl.layer === 'pdiff'
            ? '#fbbf24'
            : '#bef264'
          : isl.layer === 'ndiff'
          ? '#4ade80'
          : '#f59e0b';

        ctx.strokeStyle = depthStroke;
        ctx.lineWidth = 1.35;
        ctx.setLineDash([4, 3]);

        // Buried bottom rectangle at depth -xj
        ctx.beginPath();
        ctx.moveTo(b00.sx, b00.sy);
        ctx.lineTo(b10.sx, b10.sy);
        ctx.lineTo(b11.sx, b11.sy);
        ctx.lineTo(b01.sx, b01.sy);
        ctx.closePath();
        // Vertical buried corner pillars from surface down to -xj
        for (const [sPt, bPt] of [
          [s00, b00],
          [s10, b10],
          [s11, b11],
          [s01, b01],
        ]) {
          ctx.moveTo(sPt.sx, sPt.sy);
          ctx.lineTo(bPt.sx, bPt.sy);
        }
        ctx.stroke();

        // 3. Solid Surface Cutout Rim showing where diffusion is implanted into N-Well / P-Sub top surface
        ctx.setLineDash([]);
        ctx.strokeStyle = isl.inNwell ? '#bef264' : '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(s00.sx, s00.sy);
        ctx.lineTo(s10.sx, s10.sy);
        ctx.lineTo(s11.sx, s11.sy);
        ctx.lineTo(s01.sx, s01.sy);
        ctx.closePath();
        ctx.stroke();

        // 4. "Buried in N-Well (xj)" / "Buried in P-Sub" depth callout at front corner
        if (zoom >= 11) {
          const midFrontSurf = project3D((x1 + x2) / 2, y1, zSurf);
          const midFrontBot = project3D((x1 + x2) / 2, y1, zBot);

          // Depth tick arrow
          ctx.strokeStyle = depthStroke;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(midFrontSurf.sx, midFrontSurf.sy);
          ctx.lineTo(midFrontBot.sx, midFrontBot.sy);
          ctx.stroke();

          if (showCapLabels && (isl.layer === 'pdiff' || isl.layer === 'ndiff')) {
            const tag = isl.inNwell
              ? lang === 'en'
                ? 'P+ Buried in N-Well (xj)'
                : 'N-Well İçine Gömülü P+ (xj)'
              : lang === 'en'
              ? 'N+ Buried in P-Sub (xj)'
              : 'P-Sub İçine Gömülü N+ (xj)';
            ctx.font = 'bold 9.5px monospace';
            const tw = ctx.measureText(tag).width;
            const bx = midFrontBot.sx - tw / 2;
            const by = midFrontBot.sy + 11;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
            ctx.strokeStyle = depthStroke;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx - 4, by - 9, tw + 8, 13, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = depthStroke;
            ctx.fillText(tag, bx, by);
          }
        }

        ctx.restore();
      }
    }

    // ========================================================================
    // PASS 3: MOSFET INVERSION CHANNELS, CARRIER FLOW (e- / h+) & CRITICAL CAPACITANCES (tox / Cox / Cgs0 / Cgd0 / Cj)
    // ========================================================================
    const drawCapacitor3D = (
      pTop: { sx: number; sy: number },
      pBot: { sx: number; sy: number },
      color: string,
      plateHalfWidth = 7
    ) => {
      const mx = (pTop.sx + pBot.sx) / 2;
      const my = (pTop.sy + pBot.sy) / 2;
      const gap = 2.6;

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      // Top lead
      ctx.moveTo(pTop.sx, pTop.sy);
      ctx.lineTo(mx, my - gap);
      // Bottom lead
      ctx.moveTo(pBot.sx, pBot.sy);
      ctx.lineTo(mx, my + gap);
      // Top plate
      ctx.moveTo(mx - plateHalfWidth, my - gap);
      ctx.lineTo(mx + plateHalfWidth, my - gap);
      // Bottom plate
      ctx.moveTo(mx - plateHalfWidth, my + gap);
      ctx.lineTo(mx + plateHalfWidth, my + gap);
      ctx.stroke();
      ctx.restore();
    };

    for (const mp of mosfetPhysicsList) {
      const m = mp.mosfet;
      const cb = m.channelBbox;
      // Skip if completely sliced out by cross-section cut planes
      if (cb.x1 >= sceneData.cutMaxX || cb.y2 <= sceneData.cutMinY) continue;

      const cx = (cb.x1 + cb.x2) / 2;
      const cy = (cb.y1 + cb.y2) / 2;

      const zChanMid = (-0.18 + 1.0 * explodeGap * 1.4) * zScale;
      const zOxBot = (0.02 + 1.45 * explodeGap * 1.4) * zScale;
      const zOxTop = (0.36 + 1.45 * explodeGap * 1.4) * zScale;
      const zPolyBot = (0.36 + 2.0 * explodeGap * 1.4) * zScale;
      const zDiffMid = (-0.42 + 0.95 * explodeGap * 1.4) * zScale;
      const zDiffBot = (-0.88 + 0.95 * explodeGap * 1.4) * zScale;
      const zWellBot = (mp.inNwell ? -1.45 + 0.45 * explodeGap * 1.4 : -1.45) * zScale;

      // 3A. Highlight Inversion Channel Bridge under Gate Oxide (tox)
      if (showChannels) {
        const c00 = project3D(cb.x1, cb.y1, zChanMid);
        const c10 = project3D(cb.x2, cb.y1, zChanMid);
        const c11 = project3D(cb.x2, cb.y2, zChanMid);
        const c01 = project3D(cb.x1, cb.y2, zChanMid);

        ctx.save();
        if (mp.isOn) {
          ctx.fillStyle =
            m.type === 'nmos'
              ? 'rgba(16, 185, 129, 0.35)'
              : 'rgba(245, 158, 11, 0.38)';
          ctx.strokeStyle = m.type === 'nmos' ? '#34d399' : '#fde047';
          ctx.lineWidth = 2.0;
        } else {
          ctx.fillStyle = 'rgba(30, 41, 59, 0.35)';
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3, 3]);
        }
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

      // 3B. Critical Capacitances Visualization (tox / Cox, Cgs0 / Cgd0 overlap, Cj / Cjsw buried junction)
      if (showCapacitances) {
        // 1) Gate Oxide Electric Field Lines (Eox) & Parallel-Plate Cox Symbol
        const numFieldLines = 3;
        ctx.save();
        for (let fi = 0; fi < numFieldLines; fi++) {
          const frac = (fi + 1) / (numFieldLines + 1);
          const fx = mp.flowAxis === 'x' ? cx : cb.x1 + (cb.x2 - cb.x1) * frac;
          const fy = mp.flowAxis === 'y' ? cy : cb.y1 + (cb.y2 - cb.y1) * frac;
          const pGate = project3D(fx, fy, zPolyBot);
          const pChan = project3D(fx, fy, zChanMid);

          ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(pGate.sx, pGate.sy);
          ctx.lineTo(pChan.sx, pChan.sy);
          ctx.stroke();
        }
        ctx.restore();

        // Parallel-plate capacitor symbol right at center of Gate Oxide (tox)
        const pOxTopCenter = project3D(cx, cy, zPolyBot + 0.15 * zScale);
        const pOxBotCenter = project3D(cx, cy, zChanMid - 0.08 * zScale);
        drawCapacitor3D(pOxTopCenter, pOxBotCenter, '#38bdf8', 8);

        // Gate-Source & Gate-Drain Overlap Capacitances (Cgs0, Cgd0) at gate edges
        const sEdgeX =
          mp.flowAxis === 'x'
            ? mp.carrierDir === 1
              ? cb.x1
              : cb.x2
            : cx;
        const sEdgeY =
          mp.flowAxis === 'y'
            ? mp.carrierDir === 1
              ? cb.y1
              : cb.y2
            : cy;
        const dEdgeX =
          mp.flowAxis === 'x'
            ? mp.carrierDir === 1
              ? cb.x2
              : cb.x1
            : cx;
        const dEdgeY =
          mp.flowAxis === 'y'
            ? mp.carrierDir === 1
              ? cb.y2
              : cb.y1
            : cy;

        const pGsTop = project3D(sEdgeX, sEdgeY, zOxTop + 0.1 * zScale);
        const pGsBot = project3D(sEdgeX, sEdgeY, zDiffMid);
        drawCapacitor3D(pGsTop, pGsBot, '#e879f9', 5.5);

        const pGdTop = project3D(dEdgeX, dEdgeY, zOxTop + 0.1 * zScale);
        const pGdBot = project3D(dEdgeX, dEdgeY, zDiffMid);
        drawCapacitor3D(pGdTop, pGdBot, '#e879f9', 5.5);

        // Buried Source & Drain PN Junction Capacitances (Cj + Cjsw to N-Well or P-Substrate)
        const sxMid = mp.flowAxis === 'x' ? (sEdgeX + mp.sourceExtent) / 2 : cx;
        const syMid = mp.flowAxis === 'y' ? (sEdgeY + mp.sourceExtent) / 2 : cy;
        const dxMid = mp.flowAxis === 'x' ? (dEdgeX + mp.drainExtent) / 2 : cx;
        const dyMid = mp.flowAxis === 'y' ? (dEdgeY + mp.drainExtent) / 2 : cy;

        const pSjTop = project3D(sxMid, syMid, zDiffBot + 0.12 * zScale);
        const pSjBot = project3D(sxMid, syMid, zWellBot);
        drawCapacitor3D(pSjTop, pSjBot, '#facc15', 6);

        const pDjTop = project3D(dxMid, dyMid, zDiffBot + 0.12 * zScale);
        const pDjBot = project3D(dxMid, dyMid, zWellBot);
        drawCapacitor3D(pDjTop, pDjBot, '#facc15', 6);

        // Callout pill for tox / Cox and Cj (toggleable via showCapLabels)
        if (showCapLabels && zoom >= 10) {
          const oxBadgePt = project3D(
            mp.flowAxis === 'x' ? cx : cb.x2 + 0.6,
            mp.flowAxis === 'y' ? cy : cb.y1,
            (zOxTop + zOxBot) / 2
          );
          const oxText = `tox=${mp.toxNm}nm | Cg=${mp.cGateFf}fF | Cov=${mp.cGdOvFf}fF`;
          ctx.save();
          ctx.font = 'bold 9.5px monospace';
          const tw = ctx.measureText(oxText).width;
          const bx = oxBadgePt.sx + 12;
          const by = oxBadgePt.sy - 4;

          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(oxBadgePt.sx, oxBadgePt.sy);
          ctx.lineTo(bx, by);
          ctx.stroke();

          ctx.fillStyle = 'rgba(8, 47, 73, 0.92)';
          ctx.strokeStyle = '#38bdf8';
          ctx.beginPath();
          ctx.roundRect(bx, by - 10, tw + 10, 15, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#e0f2fe';
          ctx.fillText(oxText, bx + 5, by + 1);

          // Buried Drain Junction Cj + Cjsw Callout
          const cjText = `Cj+Cjsw=${mp.cJunctionDrainFf}fF (${
            mp.inNwell ? 'P+/N-Well' : 'N+/P-Sub'
          })`;
          const cjTw = ctx.measureText(cjText).width;
          const cjPt = project3D(dxMid, dyMid, (zDiffBot + zWellBot) / 2);
          ctx.fillStyle = 'rgba(66, 32, 6, 0.9)';
          ctx.strokeStyle = '#facc15';
          ctx.beginPath();
          ctx.roundRect(cjPt.sx - cjTw / 2 - 4, cjPt.sy + 6, cjTw + 8, 14, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.fillText(cjText, cjPt.sx - cjTw / 2, cjPt.sy + 16);
          ctx.restore();
        }
      }

      // 3C. Animated Electron (e-) and Hole (h+) Flow Through Buried Source -> Inversion Channel -> Buried Drain
      if (showCarrierFlow) {
        const isNmos = m.type === 'nmos';
        const numLanes = 3;
        const particlesPerLane = 4;

        const chanStart =
          mp.flowAxis === 'x'
            ? mp.carrierDir === 1
              ? cb.x1
              : cb.x2
            : mp.carrierDir === 1
            ? cb.y1
            : cb.y2;
        const chanEnd =
          mp.flowAxis === 'x'
            ? mp.carrierDir === 1
              ? cb.x2
              : cb.x1
            : mp.carrierDir === 1
            ? cb.y2
            : cb.y1;

        for (let lane = 0; lane < numLanes; lane++) {
          const wFrac = (lane + 1) / (numLanes + 1);
          const orthoCoord =
            mp.flowAxis === 'x'
              ? cb.y1 + (cb.y2 - cb.y1) * wFrac
              : cb.x1 + (cb.x2 - cb.x1) * wFrac;

          if (mp.isOn) {
            for (let pi = 0; pi < particlesPerLane; pi++) {
              const t = (animPhase + pi / particlesPerLane + lane * 0.08) % 1;

              // 3-segment 3D trajectory:
              // [0.00 .. 0.28]: Buried Source diffusion (z = zDiffMid) rising toward Channel entry (z = zChanMid)
              // [0.28 .. 0.72]: Across Inversion Channel right under tox (z = zChanMid)
              // [0.72 .. 1.00]: Diving from Channel exit (z = zChanMid) into Buried Drain diffusion (z = zDiffMid)
              let alongCoord = 0;
              let zPos = zChanMid;

              if (t < 0.28) {
                const u = t / 0.28;
                alongCoord = mp.sourceExtent + (chanStart - mp.sourceExtent) * u;
                zPos = zDiffMid + (zChanMid - zDiffMid) * Math.pow(u, 0.7);
              } else if (t <= 0.72) {
                const u = (t - 0.28) / 0.44;
                alongCoord = chanStart + (chanEnd - chanStart) * u;
                zPos = zChanMid;
              } else {
                const u = (t - 0.72) / 0.28;
                alongCoord = chanEnd + (mp.drainExtent - chanEnd) * u;
                zPos = zChanMid + (zDiffMid - zChanMid) * Math.pow(u, 1.3);
              }

              const px = mp.flowAxis === 'x' ? alongCoord : orthoCoord;
              const py = mp.flowAxis === 'y' ? alongCoord : orthoCoord;
              if (px > sceneData.cutMaxX || py < sceneData.cutMinY) continue;

              const pt = project3D(px, py, zPos);

              ctx.save();
              // Outer glow
              ctx.beginPath();
              ctx.arc(pt.sx, pt.sy, 6.2, 0, Math.PI * 2);
              ctx.fillStyle = isNmos
                ? 'rgba(56, 189, 248, 0.35)'
                : 'rgba(251, 146, 60, 0.38)';
              ctx.fill();

              // Carrier core sphere
              ctx.beginPath();
              ctx.arc(pt.sx, pt.sy, 4.0, 0, Math.PI * 2);
              ctx.fillStyle = isNmos ? '#0284c7' : '#ea580c';
              ctx.strokeStyle = isNmos ? '#7dd3fc' : '#fde047';
              ctx.lineWidth = 1.2;
              ctx.fill();
              ctx.stroke();

              // Charge sign ('-' for electron in NMOS, '+' for hole in PMOS)
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              ctx.moveTo(pt.sx - 2.2, pt.sy);
              ctx.lineTo(pt.sx + 2.2, pt.sy);
              if (!isNmos) {
                ctx.moveTo(pt.sx, pt.sy - 2.2);
                ctx.lineTo(pt.sx, pt.sy + 2.2);
              }
              ctx.stroke();
              ctx.restore();
            }
          } else {
            // MOSFET is OFF (Depleted): show stationary carriers blocked at the Source-to-Channel barrier
            const alongCoord = (mp.sourceExtent + chanStart) / 2;
            const px = mp.flowAxis === 'x' ? alongCoord : orthoCoord;
            const py = mp.flowAxis === 'y' ? alongCoord : orthoCoord;
            if (px <= sceneData.cutMaxX && py >= sceneData.cutMinY) {
              const pt = project3D(px, py, zDiffMid);
              ctx.save();
              ctx.beginPath();
              ctx.arc(pt.sx, pt.sy, 3.6, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(100, 116, 139, 0.7)';
              ctx.strokeStyle = '#cbd5e1';
              ctx.lineWidth = 1;
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
          }
        }

        // Direction arrow & label above channel showing e- / h+ drift direction
        if (mp.isOn && zoom >= 10) {
          const pStart = project3D(
            mp.flowAxis === 'x' ? chanStart : cx,
            mp.flowAxis === 'y' ? chanStart : cy,
            zChanMid
          );
          const pEnd = project3D(
            mp.flowAxis === 'x' ? chanEnd : cx,
            mp.flowAxis === 'y' ? chanEnd : cy,
            zChanMid
          );
          const angle = Math.atan2(pEnd.sy - pStart.sy, pEnd.sx - pStart.sx);
          ctx.save();
          ctx.strokeStyle = isNmos ? '#38bdf8' : '#fde047';
          ctx.fillStyle = isNmos ? '#38bdf8' : '#fde047';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(pStart.sx, pStart.sy);
          ctx.lineTo(pEnd.sx, pEnd.sy);
          ctx.stroke();

          // Arrowhead at pEnd
          ctx.beginPath();
          ctx.moveTo(pEnd.sx, pEnd.sy);
          ctx.lineTo(
            pEnd.sx - 7 * Math.cos(angle - Math.PI / 6),
            pEnd.sy - 7 * Math.sin(angle - Math.PI / 6)
          );
          ctx.lineTo(
            pEnd.sx - 7 * Math.cos(angle + Math.PI / 6),
            pEnd.sy - 7 * Math.sin(angle + Math.PI / 6)
          );
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Optional translucent Inter-Layer Dielectric (SiO2) bounding box
    if (showDielectric) {
      const zTop = (14.2 + 8 * explodeGap * 1.4) * zScale;
      const c00 = project3D(sceneData.minX, sceneData.minY, 0);
      const c10 = project3D(sceneData.maxX, sceneData.minY, 0);
      const c11 = project3D(sceneData.maxX, sceneData.maxY, 0);
      const c01 = project3D(sceneData.minX, sceneData.maxY, 0);
      const t00 = project3D(sceneData.minX, sceneData.minY, zTop);
      const t10 = project3D(sceneData.maxX, sceneData.minY, zTop);
      const t11 = project3D(sceneData.maxX, sceneData.maxY, zTop);
      const t01 = project3D(sceneData.minX, sceneData.maxY, zTop);

      ctx.save();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.05)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      drawQuad(
        [t00, t10, t11, t01],
        'rgba(56, 189, 248, 0.04)',
        'rgba(125, 211, 252, 0.35)'
      );
      ctx.beginPath();
      for (const [bPt, tPt] of [
        [c00, t00],
        [c10, t10],
        [c11, t11],
        [c01, t01],
      ]) {
        ctx.moveTo(bPt.sx, bPt.sy);
        ctx.lineTo(tPt.sx, tPt.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw 3D MOSFET Gate Badges (with ON/OFF state & carrier type)
    if (showMosfetBadges) {
      for (const mp of mosfetPhysicsList) {
        const m = mp.mosfet;
        const cx = (m.channelBbox.x1 + m.channelBbox.x2) / 2;
        const cy = (m.channelBbox.y1 + m.channelBbox.y2) / 2;
        const gz = (1.65 + 2 * explodeGap * 1.4) * zScale;
        const pt = project3D(cx, cy, gz);

        const carrierTag = m.type === 'nmos' ? 'e⁻ ch' : 'h⁺ ch (in N-Well)';
        const stateTag = mp.isOn ? 'ON' : 'OFF';
        const text = `${m.id} (${m.type.toUpperCase()} ${m.wLambda}λ/${m.lLambda}λ • ${stateTag} • ${carrierTag})`;
        ctx.save();
        ctx.font = 'bold 10.5px sans-serif';
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = mp.isOn
          ? m.type === 'nmos'
            ? '#38bdf8'
            : '#fbbf24'
          : '#64748b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(pt.sx - tw / 2 - 6, pt.sy - 22, tw + 12, 19, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(text, pt.sx - tw / 2, pt.sy - 8);
        ctx.restore();
      }
    }

    // Draw 3D Floating Port / Node Pins
    if (showLabels3D) {
      const layerZMap: Partial<Record<LayerId, { z: number; lvl: number }>> = {
        dnwell: { z: 0.02, lvl: 0.25 },
        nwell: { z: 0.05, lvl: 0.45 },
        ndiff: { z: 0.1, lvl: 0.95 },
        pdiff: { z: 0.1, lvl: 0.95 },
        ntap: { z: 0.1, lvl: 0.95 },
        ptap: { z: 0.1, lvl: 0.95 },
        hv_ox: { z: 0.85, lvl: 1.45 },
        poly: { z: 1.38, lvl: 2.0 },
        res_high: { z: 1.55, lvl: 2.15 },
        res_xhigh: { z: 1.6, lvl: 2.2 },
        contact: { z: 2.5, lvl: 2.5 },
        metal1: { z: 3.5, lvl: 3.0 },
        via1: { z: 4.55, lvl: 3.5 },
        metal2: { z: 5.55, lvl: 4.0 },
        via2: { z: 6.6, lvl: 4.5 },
        metal3: { z: 7.6, lvl: 5.0 },
        mim_cap: { z: 8.65, lvl: 5.45 },
        via3: { z: 8.65, lvl: 5.5 },
        metal4: { z: 9.65, lvl: 6.0 },
        via4: { z: 10.7, lvl: 6.5 },
        metal5: { z: 11.7, lvl: 7.0 },
        via5: { z: 12.75, lvl: 7.5 },
        metal6: { z: 13.9, lvl: 8.0 },
        ind_mk: { z: 14.2, lvl: 8.2 },
        passiv: { z: 14.8, lvl: 8.6 },
        prbndry: { z: 15.0, lvl: 8.8 },
      };

      for (const lbl of labels) {
        const lz = layerZMap[lbl.layer] || { z: 3.5, lvl: 3.0 };
        const baseZ = (lz.z + lz.lvl * explodeGap * 1.4) * zScale;
        const pinTopZ = baseZ + 2.2 * zScale;
        const pBase = project3D(lbl.x, lbl.y, baseZ);
        const pTop = project3D(lbl.x, lbl.y, pinTopZ);
        const lColor = tech.layers[lbl.layer]?.color || '#38bdf8';
        const vVal = simResult?.nodeVoltages[lbl.text.trim()];
        const vStr =
          vVal !== undefined ? ` = ${vVal.toFixed(1)}V` : '';

        ctx.save();
        // Vertical pin stalk
        ctx.strokeStyle = lColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pBase.sx, pBase.sy);
        ctx.lineTo(pTop.sx, pTop.sy);
        ctx.stroke();

        // Anchor dot on layer surface
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pBase.sx, pBase.sy, 3.5, 0, Math.PI * 2);
        ctx.fill();

        // 3D Flag Badge
        ctx.font = 'bold 11px monospace';
        const badgeText = `${lbl.text}${vStr} (${lbl.layer.toUpperCase()})`;
        const tw = ctx.measureText(badgeText).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
        ctx.strokeStyle = lColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(pTop.sx - tw / 2 - 6, pTop.sy - 20, tw + 12, 20, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(badgeText, pTop.sx - tw / 2, pTop.sy - 6);
        ctx.restore();
      }
    }

    // Draw 3D OrientationGizmo (X, Y, Z axes) in bottom-left corner
    const gizmoOrigin = { x: 64, y: h - 58 };
    const axisLen = 30;
    const projectAxis = (ax: number, ay: number, az: number) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      const rx = ax * cosY - ay * sinY;
      const ry = ax * sinY + ay * cosY;
      return {
        x: gizmoOrigin.x + rx * axisLen,
        y: gizmoOrigin.y + (-ry * sinP - az * cosP) * axisLen,
      };
    };

    const axX = projectAxis(1, 0, 0);
    const axY = projectAxis(0, 1, 0);
    const axZ = projectAxis(0, 0, 1);

    ctx.save();
    ctx.font = 'bold 11px monospace';
    for (const axis of [
      { pt: axX, color: '#ef4444', label: 'X' },
      { pt: axY, color: '#22c55e', label: 'Y' },
      { pt: axZ, color: '#38bdf8', label: 'Z' },
    ]) {
      ctx.strokeStyle = axis.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(gizmoOrigin.x, gizmoOrigin.y);
      ctx.lineTo(axis.pt.x, axis.pt.y);
      ctx.stroke();
      ctx.fillStyle = axis.color;
      ctx.fillText(axis.label, axis.pt.x + 4, axis.pt.y + 4);
    }
    ctx.restore();
  }, [
    canvasSize,
    sceneData,
    sortedVoxels,
    project3D,
    yaw,
    pitch,
    zoom,
    zScale,
    explodeGap,
    showBuriedXray,
    showCapacitances,
    showCapLabels,
    showChannels,
    showCarrierFlow,
    showDielectric,
    showLabels3D,
    showMosfetBadges,
    selectedNetName,
    mosfetPhysicsList,
    labels,
    tech.layers,
    simResult,
    lang,
  ]);

  useEffect(() => {
    drawSceneRef.current = drawScene;
    drawScene();
  }, [drawScene]);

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
        Math.max(0.04, Math.min(Math.PI / 2 - 0.02, dragStart.pitch + dy * 0.0075))
      );
    } else {
      setPan({ x: dragStart.panX + dx, y: dragStart.panY + dy });
    }
  };

  const handleMouseUp = () => {
    setDragMode(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(1.2, Math.min(55, Number((z * factor).toFixed(2)))));
  };

  const inputNets = useMemo(
    () =>
      nets.filter(
        (n) =>
          n.isLabeled &&
          !n.isGround &&
          !n.isSupply &&
          !['OUT', 'Y', 'Z', 'Q'].includes(n.name.toUpperCase())
      ),
    [nets]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="3D Silicon Stack Viewer" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-1.5 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-7xl h-[94dvh] sm:h-[92dvh] flex flex-col shadow-2xl overflow-hidden vlsi-safe-bottom">
        {/* Top Header */}
        <div className="px-3 sm:px-4 py-2 sm:py-2.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-2 sm:gap-3 shrink-0 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-sky-700 border border-sky-500/40 flex items-center justify-center shadow-sm shrink-0">
              <Box className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
                <span className="truncate">
                  {lang === 'en'
                    ? '3D Silicon Stack & Carrier Flow'
                    : '3B Silikon Yığını & Akım Akışı'}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono">
                  {tech.name}
                </span>
              </h2>
              <p className="hidden md:block text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'Inspect P+ Diffusion buried in N-Well (xj), Gate Oxide (tox / Cox), Overlap & Junction Caps (Cgs0, Cgd0, Cj, Cjsw), Inversion Channels & Electron/Hole Flow'
                  : 'N-Well içine gömülü P+ difüzyonu (xj), Gate Oksit (tox / Cox), Örtüşme/Eklem Kapasitanslarını, Kanal oluşumunu ve Elektron/Boşluk (e⁻/h⁺) akışını inceleyin'}
              </p>
            </div>
          </div>

          {/* Camera & Cross-Section Preset Buttons */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() =>
                setRenderMode((prev) =>
                  prev === 'auto'
                    ? sceneData.isFastMode
                      ? 'detailed'
                      : 'fast'
                    : prev === 'fast'
                    ? 'detailed'
                    : 'fast'
                )
              }
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition ${
                sceneData.isFastMode
                  ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-500/50'
                  : 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border-indigo-500/50'
              }`}
              title={
                lang === 'en'
                  ? 'Switch between Fast Direct-Box 3D (low RAM, 60 FPS on large GDS) and Detailed Voxel 3D (carved pockets & X-Ray)'
                  : 'Büyük GDS için Hızlı Direkt-Kutu 3B (düşük RAM) ile Detaylı Voksel 3B (oyulmuş N-Well cepleri) arasında geçiş yap'
              }
            >
              <Zap className="w-3.5 h-3.5" />
              <span>
                {sceneData.isFastMode
                  ? lang === 'en'
                    ? `Fast 3D (${sceneData.voxels.length})`
                    : `Hızlı 3B (${sceneData.voxels.length})`
                  : lang === 'en'
                  ? `Detailed 3D (${sceneData.voxels.length})`
                  : `Detaylı 3B (${sceneData.voxels.length})`}
              </span>
            </button>
            {(() => {
              const any3DLabelsOn = showLabels3D || showMosfetBadges || showCapLabels;
              return (
                <button
                  onClick={() => {
                    const next = !any3DLabelsOn;
                    setShowLabels3D(next);
                    setShowMosfetBadges(next);
                    setShowCapLabels(next);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition ${
                    any3DLabelsOn
                      ? 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border-sky-500/50'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-400 border-slate-700'
                  }`}
                  title={
                    lang === 'en'
                      ? 'Toggle all 3D floating labels ON / OFF (Port/Net pins, MOSFET badges, and tox / Cj / xj callouts)'
                      : '3B sahnedeki tüm etiketleri AÇ / KAPAT (Port/Net bayrakları, MOSFET rozetleri ve tox / Cj / xj etiketleri)'
                  }
                >
                  <Tag className={`w-3.5 h-3.5 ${any3DLabelsOn ? 'text-sky-400' : 'text-slate-400'}`} />
                  <span>
                    {lang === 'en'
                      ? `Labels: ${any3DLabelsOn ? 'ON' : 'OFF'}`
                      : `Etiket: ${any3DLabelsOn ? 'AÇIK' : 'KAPALI'}`}
                  </span>
                </button>
              );
            })()}
            <button
              onClick={() => {
                setYaw(-0.72);
                setPitch(0.58);
                setSliceXPercent(100);
                setSliceYPercent(100);
                setPan({ x: 0, y: 28 });
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-sky-300 border border-slate-700 flex items-center gap-1"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Isometric 3D' : 'İzometrik 3B'}</span>
            </button>
            <button
              onClick={() => handleSliceThroughMosfet('pmos')}
              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-xs font-semibold text-amber-300 border border-amber-500/40"
              title={
                lang === 'en'
                  ? 'Slice directly through the PMOS transistor buried inside the N-Well'
                  : 'N-Well içine gömülü PMOS transistörün kanal ve S/D kesitini aç'
              }
            >
              {lang === 'en' ? 'Cut PMOS (in N-Well)' : 'PMOS Kesiti (N-Well)'}
            </button>
            <button
              onClick={() => handleSliceThroughMosfet('nmos')}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-300 border border-emerald-500/40"
              title={
                lang === 'en'
                  ? 'Slice directly through the NMOS transistor buried inside the P-Substrate'
                  : 'P-Substrat içine gömülü NMOS transistörün kanal ve S/D kesitini aç'
              }
            >
              {lang === 'en' ? 'Cut NMOS (in P-Sub)' : 'NMOS Kesiti (P-Sub)'}
            </button>
            <button
              onClick={handleSliceSideGate}
              className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-sky-300 border border-sky-500/40"
              title={
                lang === 'en'
                  ? 'Slice along the Poly Gate showing both N-Well and P-Substrate side-by-side'
                  : 'Poly Gate boyunca kesit alarak N-Well ve P-Substrat bölgelerini yan yana göster'
              }
            >
              {lang === 'en' ? 'Side Gate Cut' : 'Yan Gate Kesiti'}
            </button>
            <button
              onClick={() => {
                setYaw(0);
                setPitch(1.52);
                setPan({ x: 0, y: 0 });
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700"
            >
              {lang === 'en' ? 'Top-Down' : 'Üstten'}
            </button>
            <button
              onClick={() => {
                setYaw(-0.72);
                setPitch(0.58);
                setZoom(initialAutoZoom);
                setPan({ x: 0, y: 28 });
                setZScale(1.45);
                setExplodeGap(0);
                setNwellOpacity(0.34);
                setSliceXPercent(100);
                setSliceYPercent(100);
                setSelectedNetName(null);
              }}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
              title={lang === 'en' ? 'Reset 3D View' : '3B Görünümü Sıfırla'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onClose}
              className="ml-1 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
            </button>
          </div>
        </div>

        {/* Main 3D Content + Right Educational Control Sidebar (stacked cleanly on mobile!) */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
          {/* 3D Viewport */}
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

            {/* Floating Physics & Buried CMOS Legend (desktop only so phone 3D view stays unobstructed) */}
            <div className="hidden sm:block absolute top-3 left-3 bg-slate-900/92 border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 shadow-xl backdrop-blur-sm max-w-md pointer-events-none space-y-1.5">
              <div className="font-bold text-sky-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'Buried CMOS Junctions, Gate Oxide (tox) & Carrier Flow'
                    : 'Gömülü CMOS Eklemleri, Gate Oksit (tox) ve Taşıyıcı Akışı'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] text-slate-300 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500 border border-sky-200 inline-block shrink-0" />
                  <span>
                    {lang === 'en'
                      ? 'e⁻ Electrons (NMOS S→D)'
                      : 'e⁻ Elektron Akışı (NMOS S→D)'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-orange-500 border border-yellow-200 inline-block shrink-0" />
                  <span>
                    {lang === 'en'
                      ? 'h⁺ Holes in N-Well (PMOS S→D)'
                      : 'h⁺ Boşluk Akışı (N-Well PMOS)'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 border border-white inline-block shrink-0" />
                  <span>
                    {lang === 'en'
                      ? 'tox / Cox Gate Oxide Cap'
                      : 'tox / Cox Kapı Oksit Kapasitansı'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-yellow-400/80 border border-yellow-200 inline-block shrink-0" />
                  <span>
                    {lang === 'en'
                      ? 'Cj / Cjsw Buried Depletion'
                      : 'Cj / Cjsw Gömülü Eklem Kap.'}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom-Right Live MOSFET & Capacitance Summary Card */}
            {mosfetPhysicsList.length > 0 && showCapInspectorCard && (
              <div className="absolute bottom-3 right-3 bg-slate-900/92 border border-slate-700/80 rounded-xl p-2.5 text-[11px] text-slate-200 shadow-xl backdrop-blur-sm max-w-md space-y-1">
                <div className="font-bold text-amber-300 uppercase tracking-wider text-[10px] flex items-center justify-between gap-2">
                  <span>
                    {lang === 'en'
                      ? 'Extracted 3D Device & Capacitance Inspector'
                      : '3B Transistör, Kanal ve Kapasitans Özeti'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sky-300">
                      Cox={mosfetPhysicsList[0].coxFfPerUm2} fF/µm²
                    </span>
                    <button
                      onClick={() => setShowCapInspectorCard(false)}
                      className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                      title={lang === 'en' ? 'Hide card' : 'Kartı gizle'}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {mosfetPhysicsList.map((mp) => (
                    <div
                      key={mp.mosfet.id}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-950/80 border border-slate-800 font-mono text-[10.5px]"
                    >
                      <span className="font-bold text-white">
                        {mp.mosfet.id}{' '}
                        <span
                          className={
                            mp.mosfet.type === 'nmos'
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }
                        >
                          ({mp.mosfet.type.toUpperCase()})
                        </span>
                      </span>
                      <span className="text-sky-300">
                        Cg={mp.cGateFf}fF
                      </span>
                      <span className="text-fuchsia-300">
                        Cov={mp.cGdOvFf}fF
                      </span>
                      <span className="text-yellow-300">
                        Cj={mp.cJunctionDrainFf}fF
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded font-bold ${
                          mp.isOn
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        }`}
                      >
                        {mp.isOn ? 'ON' : 'OFF'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Control Panel */}
          <aside className="w-full lg:w-84 bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 p-3 sm:p-3.5 flex flex-col gap-3 lg:overflow-y-auto text-xs text-slate-200 shrink-0">
            {/* 1. Semiconductor Physics, Channels, Carrier Flow & tox Capacitances */}
            <div className="space-y-2 bg-slate-950/75 p-3 rounded-xl border border-sky-500/30">
              <div className="font-bold text-sky-400 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'Device Physics, Channels & Capacitances'
                    : 'Yarıiletken Fiziği, Kanal & Kapasitanslar'}
                </span>
              </div>

              {/* Mode Selector: All Channels ON vs Live DC Bias */}
              <div className="grid grid-cols-2 gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
                <button
                  onClick={() => setPhysicsMode('all_on')}
                  className={`px-2 py-1 rounded text-[10.5px] font-bold transition ${
                    physicsMode === 'all_on'
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? 'All Channels ON' : 'Tüm Kanallar Açık'}
                </button>
                <button
                  onClick={() => setPhysicsMode('live_bias')}
                  className={`px-2 py-1 rounded text-[10.5px] font-bold transition ${
                    physicsMode === 'live_bias'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang === 'en' ? 'Live Logic Bias' : 'Canlı Lojik Bias'}
                </button>
              </div>

              {/* Interactive Input Toggles when present */}
              {inputNets.length > 0 && onToggleSimInput && (
                <div className="pt-1 space-y-1">
                  <div className="text-[10px] text-slate-400 font-semibold">
                    {lang === 'en'
                      ? 'Toggle Input Voltage (switches to Live Bias):'
                      : 'Giriş Gerilimini Değiştir (Canlı Bias):'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {inputNets.map((inNet) => {
                      const isHigh = Boolean(simInputMap?.[inNet.name]);
                      return (
                        <button
                          key={inNet.id}
                          onClick={() => {
                            setPhysicsMode('live_bias');
                            onToggleSimInput(inNet.name);
                          }}
                          className={`px-2.5 py-1 rounded-md font-mono text-[11px] font-bold border transition flex items-center gap-1 ${
                            isHigh
                              ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                              : 'bg-slate-800 border-slate-600 text-slate-300'
                          }`}
                        >
                          <Activity className="w-3 h-3" />
                          <span>
                            {inNet.name}: {isHigh ? `${vddVoltage}V (1)` : '0V (0)'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white pt-1">
                <input
                  type="checkbox"
                  checked={showBuriedXray}
                  onChange={(e) => setShowBuriedXray(e.target.checked)}
                  className="rounded accent-amber-500"
                />
                <span className="font-medium">
                  {lang === 'en'
                    ? 'Show Diffusion Buried in N-Well / P-Sub (xj)'
                    : 'N-Well / P-Sub İçine Gömülü Difüzyonu Göster (xj)'}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input
                  type="checkbox"
                  checked={showCapacitances}
                  onChange={(e) => setShowCapacitances(e.target.checked)}
                  className="rounded accent-sky-500"
                />
                <span className="font-medium">
                  {lang === 'en'
                    ? 'Show Critical Capacitances (tox, Cox, Cov, Cj)'
                    : 'Kritik Kapasitansları Göster (tox, Cox, Cov, Cj)'}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-sky-200 hover:text-white pl-3 border-l-2 border-sky-500/40">
                <input
                  type="checkbox"
                  checked={showCapLabels}
                  onChange={(e) => setShowCapLabels(e.target.checked)}
                  className="rounded accent-sky-400"
                />
                <span className="font-semibold">
                  {lang === 'en'
                    ? 'Show tox / Cj / xj Text Labels in 3D'
                    : '3B Görünümde tox / Cj / xj Etiketlerini Göster'}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                <input
                  type="checkbox"
                  checked={showChannels}
                  onChange={(e) => setShowChannels(e.target.checked)}
                  className="rounded accent-emerald-500"
                />
                <span className="font-medium">
                  {lang === 'en'
                    ? 'Show MOSFET Inversion Channels (N & P)'
                    : 'MOSFET Kanal Oluşumunu (Inversion) Göster'}
                </span>
              </label>

              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer text-slate-200 hover:text-white">
                  <input
                    type="checkbox"
                    checked={showCarrierFlow}
                    onChange={(e) => setShowCarrierFlow(e.target.checked)}
                    className="rounded accent-sky-500"
                  />
                  <span className="font-medium">
                    {lang === 'en'
                      ? 'Animate Electron (e⁻) & Hole (h⁺) Flow'
                      : 'Elektron (e⁻) ve Boşluk (h⁺) Akışını Canlandır'}
                  </span>
                </label>
                <button
                  onClick={() => setShowCarrierFlow((p) => !p)}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-400"
                  title={showCarrierFlow ? 'Pause' : 'Play'}
                >
                  {showCarrierFlow ? (
                    <Pause className="w-3 h-3" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                </button>
              </div>

              {/* N-Well Glass Opacity Slider to inspect buried P+ Diffusion */}
              <div className="pt-1">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">
                    {lang === 'en'
                      ? 'N-Well Tub Opacity (X-Ray Glass)'
                      : 'N-Well Saydamlığı (İçini Gör)'}
                  </span>
                  <span className="font-mono text-lime-300">
                    {Math.round(nwellOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.12}
                  max={0.88}
                  step={0.02}
                  value={nwellOpacity}
                  onChange={(e) => setNwellOpacity(parseFloat(e.target.value))}
                  className="w-full accent-lime-500"
                />
              </div>
            </div>

            {/* 2. Interactive Cross-Section Slicer */}
            <div className="space-y-2 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <div className="font-bold text-emerald-400 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'Cross-Section Cut Planes (X / Y)'
                    : 'Kesit Düzlemi (X / Y Dilimleyici)'}
                </span>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">
                    {lang === 'en'
                      ? 'Slice along X-Axis (Side Cut)'
                      : 'X Ekseni Kesiti (Yan Kesit)'}
                  </span>
                  <span className="font-mono text-emerald-300">{sliceXPercent}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={1}
                  value={sliceXPercent}
                  onChange={(e) => setSliceXPercent(parseInt(e.target.value, 10))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">
                    {lang === 'en'
                      ? 'Slice along Y-Axis (Front Cut)'
                      : 'Y Ekseni Kesiti (Ön Kesit)'}
                  </span>
                  <span className="font-mono text-emerald-300">{sliceYPercent}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={1}
                  value={sliceYPercent}
                  onChange={(e) => setSliceYPercent(parseInt(e.target.value, 10))}
                  className="w-full accent-emerald-500"
                />
              </div>
            </div>

            {/* 3. Vertical Z-Scale & Exploded Stack */}
            <div className="space-y-2 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <div className="font-bold text-sky-400 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <Maximize2 className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'Vertical Stack & Exploded View'
                    : 'Dikey Yığın & Patlatılmış Görünüm'}
                </span>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">
                    {lang === 'en' ? 'Vertical Thickness (Z-Scale)' : 'Katman Kalınlığı (Z)'}
                  </span>
                  <span className="font-mono text-sky-300">{zScale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={3.0}
                  step={0.05}
                  value={zScale}
                  onChange={(e) => setZScale(parseFloat(e.target.value))}
                  className="w-full accent-sky-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">
                    {lang === 'en'
                      ? 'Explode Layers (Separate Z)'
                      : 'Katmanları Ayır (Explode)'}
                  </span>
                  <span className="font-mono text-amber-300">
                    {explodeGap.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={explodeGap}
                  onChange={(e) => setExplodeGap(parseFloat(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>
            </div>

            {/* 4. Highlight Electrical Net in 3D */}
            <div className="space-y-2 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <div className="font-bold text-amber-400 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'Probe 3D Electrical Node (Net)'
                    : '3B Elektriksel Düğüm (Net) Aydınlat'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  onClick={() => setSelectedNetName(null)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                    selectedNetName === null
                      ? 'bg-sky-600 text-white border-sky-400'
                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  {lang === 'en' ? 'All Nets' : 'Tümü'}
                </button>
                {nets.map((n) => (
                  <button
                    key={n.id}
                    onClick={() =>
                      setSelectedNetName((prev) =>
                        prev === n.name ? null : n.name
                      )
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                      selectedNetName === n.name
                        ? 'bg-amber-500 text-slate-950 font-bold border-amber-300'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    {n.name}
                  </button>
                ))}
              </div>
            </div>

            {/* 5. Display Options & Layer Visibility */}
            <div className="space-y-2 bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <div className="font-bold text-slate-300 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                <span>
                  {lang === 'en'
                    ? '3D Elements & Layer Visibility'
                    : '3B Öğeler & Katman Görünürlüğü'}
                </span>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showSubstrate}
                  onChange={(e) => setShowSubstrate(e.target.checked)}
                  className="rounded accent-sky-500"
                />
                <span>
                  {lang === 'en'
                    ? 'Show P-Substrate Wafer'
                    : 'P-Substrat Silikon Tabanı Göster'}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showDielectric}
                  onChange={(e) => setShowDielectric(e.target.checked)}
                  className="rounded accent-sky-500"
                />
                <span>
                  {lang === 'en'
                    ? 'Show SiO₂ Dielectric Box'
                    : 'SiO₂ Dielektrik Hacmini Göster'}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showLabels3D}
                  onChange={(e) => setShowLabels3D(e.target.checked)}
                  className="rounded accent-sky-500"
                />
                <span>
                  {lang === 'en'
                    ? 'Show 3D Port Pins & Voltages'
                    : '3B Port Pinleri ve Gerilimleri Göster'}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showMosfetBadges}
                  onChange={(e) => setShowMosfetBadges(e.target.checked)}
                  className="rounded accent-sky-500"
                />
                <span>
                  {lang === 'en'
                    ? 'Show MOSFET Channel Badges'
                    : 'MOSFET Kanal Etiketlerini Göster'}
                </span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showCapInspectorCard}
                  onChange={(e) => setShowCapInspectorCard(e.target.checked)}
                  className="rounded accent-amber-500"
                />
                <span>
                  {lang === 'en'
                    ? 'Show Capacitance Summary Table'
                    : 'Kapasitans Özet Tablosunu Göster'}
                </span>
              </label>

              <div className="pt-2 border-t border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <span>{lang === 'en' ? '3D Layers' : '3B Katmanlar'}</span>
                  {hasHidden3DLayers && (
                    <button
                      type="button"
                      onClick={handleShowAllLayers3D}
                      className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 normal-case font-bold transition"
                    >
                      {lang === 'en' ? 'Show All' : 'Tümü'}
                    </button>
                  )}
                </div>
                <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                  {layerIds3D.map((lid) => {
                    const l = tech.layers[lid];
                    if (!l) return null;
                    const isVis = visibleLayers[lid] !== false;
                    const isSolo = soloLayer3D === lid;
                    return (
                      <div
                        key={lid}
                        className={`group flex items-center justify-between gap-1 px-2 py-1 rounded transition ${
                          isVis
                            ? 'bg-slate-800/80 text-slate-100'
                            : 'bg-slate-900/40 text-slate-500'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            if (e.altKey) {
                              handleSoloLayer3D(lid);
                              return;
                            }
                            setSoloLayer3D(null);
                            preSolo3DRef.current = null;
                            setVisibleLayers((prev) => ({
                              ...prev,
                              [lid]: prev[lid] === false ? true : false,
                            }));
                          }}
                          className="flex-1 flex items-center gap-2 truncate text-left"
                        >
                          <span
                            className="w-3 h-3 rounded-sm shrink-0 border border-white/30"
                            style={{ backgroundColor: l.color }}
                          />
                          <span className="truncate">
                            {getLayerDisplayName(l, lang)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSoloLayer3D(lid)}
                          className={`w-[18px] h-[18px] items-center justify-center rounded text-[10px] font-extrabold font-mono transition shrink-0 ${
                            isSolo
                              ? 'inline-flex bg-amber-500 text-slate-950 shadow'
                              : 'hidden group-hover:inline-flex bg-slate-900 hover:bg-amber-500/30 text-amber-300 border border-slate-700'
                          }`}
                          title={
                            isSolo
                              ? lang === 'en'
                                ? 'Exit Solo — restore layers'
                                : 'Tek katmandan çık'
                              : lang === 'en'
                              ? 'Solo: Show ONLY this layer in 3D'
                              : 'Solo: 3B’de sadece bu katmanı göster'
                          }
                        >
                          S
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            if (e.altKey) {
                              handleSoloLayer3D(lid);
                              return;
                            }
                            setSoloLayer3D(null);
                            preSolo3DRef.current = null;
                            setVisibleLayers((prev) => ({
                              ...prev,
                              [lid]: prev[lid] === false ? true : false,
                            }));
                          }}
                          className="p-0.5 shrink-0"
                        >
                          {isVis ? (
                            <Eye className="w-3.5 h-3.5 text-sky-400" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5 text-slate-600" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
