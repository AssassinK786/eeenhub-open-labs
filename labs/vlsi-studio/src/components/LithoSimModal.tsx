/**
 * ============================================================================
 * 193nm DUV / EUV PHOTOLITHOGRAPHY & AUTO-OPC SIMULATOR MODAL
 * ============================================================================
 * Real 2D FFT partially-coherent Abbe/Hopkins optical projection simulator
 * over the user's live CMOS mask layers. Includes interactive Split-Wipe
 * curtain (Drawn Mask vs. Printed Wafer Aerial Image), 5 scanner wavelengths
 * (365nm i-Line -> 13.5nm EUV), Focus/Defocus wavefront aberration, Dose
 * threshold, real-time Bridging/Pinching/Pullback hotspot detection, and
 * 1-click Auto-OPC (Corner Serifs + Hammerheads + Bias).
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  HelpCircle,
  Layers,
  Sliders,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { Language, LayerId, LayoutBox, TechFile } from '../types/vlsi';
import {
  LITHO_SCANNERS,
  LithoScannerPreset,
  runLithoSimulation,
} from '../engine/lithoPhysicsEngine';
import { getSortedPhysicalLayers, ResolvedPhysicalLayer } from '../engine/pdkStackResolver';

export interface LithoSimModalProps {
  lang: Language;
  cellName: string;
  boxes: LayoutBox[];
  tech: TechFile;
  onClose: () => void;
}

type LithoViewMode = 'split' | 'aerial' | 'resist' | 'opc_mask';

const PREFERRED_LITHO_LAYERS: LayerId[] = [
  'poly',
  'metal1',
  'contact',
  'metal2',
  'ndiff',
  'pdiff',
  'via1',
  'metal3',
];

/** Scientific optical aerial intensity colormap (deep indigo -> violet -> magenta -> fiery amber -> white-gold) */
function aerialColorLut(val: number): [number, number, number] {
  const v = Math.max(0, Math.min(1.15, val)) / 1.15;
  if (v < 0.22) {
    const t = v / 0.22;
    return [Math.round(8 + t * 44), Math.round(10 + t * 14), Math.round(28 + t * 88)];
  }
  if (v < 0.48) {
    const t = (v - 0.22) / 0.26;
    return [Math.round(52 + t * 148), Math.round(24 + t * 22), Math.round(116 + t * 62)];
  }
  if (v < 0.74) {
    const t = (v - 0.48) / 0.26;
    return [Math.round(200 + t * 52), Math.round(46 + t * 124), Math.round(178 - t * 120)];
  }
  const t = (v - 0.74) / 0.26;
  return [
    Math.min(255, Math.round(252 + t * 3)),
    Math.min(255, Math.round(170 + t * 82)),
    Math.min(255, Math.round(58 + t * 170)),
  ];
}

export const LithoSimModal: React.FC<LithoSimModalProps> = ({
  lang,
  cellName,
  boxes,
  tech,
  onClose,
}) => {
  // Dynamically discover ALL physical mask layers drawn in this circuit under the active PDK (including custom PDK layers!)
  const availablePhysicalLayers = useMemo<ResolvedPhysicalLayer[]>(() => {
    const sorted = getSortedPhysicalLayers(boxes, tech);
    if (sorted.length > 0) return sorted;
    return [getSortedPhysicalLayers([{ id: 'fallback', layer: 'poly', x1: 0, y1: 0, x2: 2, y2: 10 }], tech)[0]];
  }, [boxes, tech]);

  const preferredInitialLayer = useMemo<LayerId>(() => {
    for (const pref of PREFERRED_LITHO_LAYERS) {
      if (availablePhysicalLayers.some((l) => l.id === pref)) return pref;
    }
    return availablePhysicalLayers[0]?.id ?? 'poly';
  }, [availablePhysicalLayers]);

  const [selectedLayer, setSelectedLayer] = useState<LayerId>(preferredInitialLayer);
  // Keep selectedLayer valid whenever user switches circuits or PDKs!
  useEffect(() => {
    if (!availablePhysicalLayers.some((l) => l.id === selectedLayer)) {
      setSelectedLayer(preferredInitialLayer);
    }
  }, [availablePhysicalLayers, selectedLayer, preferredInitialLayer]);
  // Default to 248nm KrF for 130nm/180nm PDKs so diffraction rounding & OPC impact look dramatic right on open!
  const defaultScanner = useMemo<LithoScannerPreset>(() => {
    const minCdNm = tech.lambdaUm * 2000;
    if (minCdNm <= 110) return LITHO_SCANNERS[2]; // 193nm ArF Dry
    if (minCdNm <= 240) return LITHO_SCANNERS[1]; // 248nm KrF DUV
    return LITHO_SCANNERS[0]; // 365nm i-Line
  }, [tech.lambdaUm]);

  const [scannerId, setScannerId] = useState<LithoScannerPreset['id']>(defaultScanner.id);
  const [defocusNm, setDefocusNm] = useState<number>(0);
  const [resistThreshold, setResistThreshold] = useState<number>(0.32);
  const [applyOpc, setApplyOpc] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<LithoViewMode>('split');
  const [splitPos, setSplitPos] = useState<number>(0.42);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const [showGuide, setShowGuide] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scanner = useMemo(
    () => LITHO_SCANNERS.find((s) => s.id === scannerId) ?? LITHO_SCANNERS[1],
    [scannerId]
  );

  // Run true 2D FFT optical projection lithography simulation (192->256 grid in ~25ms!)
  const sim = useMemo(
    () =>
      runLithoSimulation({
        boxes,
        tech,
        layer: selectedLayer,
        scanner,
        defocusNm,
        resistThreshold,
        applyOpc,
        gridSize: 256,
      }),
    [boxes, tech, selectedLayer, scanner, defocusNm, resistThreshold, applyOpc]
  );

  // Baseline pre-OPC fidelity comes directly from Pass 1 on the EXACT same 256×256 grid (zero extra FFT cost!)
  const baselineFidelity = sim.baselineFidelityPct;

  // Paint crisp high-res wafer lithography visualization onto Canvas2D
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 640;
    const H = 640;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const N = sim.gridSize;
    const off = document.createElement('canvas');
    off.width = N;
    off.height = N;
    const octx = off.getContext('2d')!;
    const img = octx.createImageData(N, N);
    const data = img.data;
    const splitCol = Math.round(splitPos * N);

    for (let y = 0; y < N; y++) {
      const row = y * N;
      for (let x = 0; x < N; x++) {
        const i = row + x;
        const p4 = i * 4;
        const isTarget = sim.targetMask[i] === 1;
        const isOpc = sim.opcMask[i] === 1;
        const isPrinted = sim.printedResist[i] === 1;
        const I = sim.aerialIntensity[i];

        const isContour =
          isPrinted &&
          x > 0 &&
          x < N - 1 &&
          y > 0 &&
          y < N - 1 &&
          (sim.printedResist[i - 1] === 0 ||
            sim.printedResist[i + 1] === 0 ||
            sim.printedResist[i - N] === 0 ||
            sim.printedResist[i + N] === 0);

        const isTargetEdge =
          isTarget &&
          x > 0 &&
          x < N - 1 &&
          y > 0 &&
          y < N - 1 &&
          (sim.targetMask[i - 1] === 0 ||
            sim.targetMask[i + 1] === 0 ||
            sim.targetMask[i - N] === 0 ||
            sim.targetMask[i + N] === 0);

        let r = 8, g = 14, b = 26;

        const drawMaskPixel = () => {
          // Dark quartz reticle grid with bright chrome drawn polygon + amber positive OPC & rose negative OPC notches
          const gridLine = x % 16 === 0 || y % 16 === 0;
          if (isTarget && isOpc) {
            r = 24; g = 185; b = 225;
            if (isTargetEdge) { r = 140; g = 242; b = 255; }
          } else if (!isTarget && isOpc) {
            // Positive OPC Serif / Hammerhead added to photomask!
            r = 248; g = 178; b = 36;
          } else if (isTarget && !isOpc) {
            // Negative OPC Notch carved at over-bloomed inner corner!
            r = 225; g = 68; b = 118;
          } else {
            r = gridLine ? 22 : 11;
            g = gridLine ? 34 : 18;
            b = gridLine ? 56 : 32;
          }
        };

        const drawAerialPixel = () => {
          const [ar, ag, ab] = aerialColorLut(I);
          r = ar; g = ag; b = ab;
          if (isContour) {
            r = 235; g = 255; b = 248;
          } else if (isTargetEdge && ((x + y) & 3) < 2) {
            r = 56; g = 232; b = 255;
          }
        };

        const drawResistPixel = () => {
          // Realistic silicon wafer substrate + developed emerald-teal photoresist + red/amber EPE mismatch
          if (isPrinted && isTarget) {
            r = 16; g = 152; b = 132; // Accurate wafer print
          } else if (isPrinted && !isTarget) {
            r = 236; g = 72; b = 104; // Overprint / Bridging spill
          } else if (!isPrinted && isTarget) {
            r = 232; g = 155; b = 32; // Underprint / Pullback / Pinching loss
          } else {
            r = 14; g = 22; b = 36;
          }
          if (isContour) {
            r = 220; g = 255; b = 240;
          }
        };

        if (viewMode === 'opc_mask') {
          drawMaskPixel();
        } else if (viewMode === 'aerial') {
          drawAerialPixel();
        } else if (viewMode === 'resist') {
          drawResistPixel();
        } else {
          // Split-Wipe Curtain: Left = Photomask (with OPC), Right = Live 2D FFT Aerial + Printed Contour!
          if (x < splitCol) drawMaskPixel();
          else drawAerialPixel();
        }

        data[p4] = r;
        data[p4 + 1] = g;
        data[p4 + 2] = b;
        data[p4 + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);

    ctx.imageSmoothingEnabled = viewMode !== 'opc_mask';
    ctx.drawImage(off, 0, 0, W, H);

    // Draw Split-Wipe Divider Curtain & Labels
    if (viewMode === 'split') {
      const sx = splitPos * W;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, H);
      ctx.stroke();

      // Drag handle pill in center
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(sx - 14, H * 0.5 - 22, 28, 44, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('⇄', sx, H * 0.5 + 4);

      // Left / Right side badges
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(2, 12, 27, 0.84)';
      ctx.beginPath();
      ctx.roundRect(12, 12, applyOpc ? 178 : 140, 24, 6);
      ctx.fill();
      ctx.fillStyle = applyOpc ? '#fcd34d' : '#67e8f9';
      ctx.fillText(
        applyOpc
          ? lang === 'en'
            ? 'PHOTOMASK + AUTO-OPC'
            : 'FOTOMASKE + AUTO-OPC'
          : lang === 'en'
          ? 'IDEAL DRAWN MASK'
          : 'İDEAL ÇİZİM MASKE',
        20,
        28
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(2, 12, 27, 0.84)';
      ctx.beginPath();
      ctx.roundRect(W - 210, 12, 198, 24, 6);
      ctx.fill();
      ctx.fillStyle = '#f0abfc';
      ctx.fillText(
        `${scanner.wavelengthNm}nm ${lang === 'en' ? 'AERIAL + WAFER' : 'OPTİK + WAFER'}`,
        W - 20,
        28
      );
      ctx.restore();
    }

    // Draw Live Optical Hotspot Callout Markers (Bridging / Pinching / Pullback)
    if (viewMode !== 'opc_mask') {
      for (const hs of sim.hotspots) {
        if (viewMode === 'split' && hs.nx < splitPos) continue;
        const hx = hs.nx * W;
        const hy = hs.ny * H;
        const col = hs.kind === 'bridge' ? '#fb7185' : hs.kind === 'pinch' ? '#f97316' : '#facc15';
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(hx, hy, 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
        const lbl = lang === 'en' ? hs.labelEn : hs.labelTr;
        ctx.font = 'bold 10px monospace';
        const tw = ctx.measureText(lbl).width;
        const lx = Math.max(8, Math.min(W - tw - 16, hx - tw * 0.5 - 5));
        const ly = hy > 36 ? hy - 28 : hy + 18;
        ctx.beginPath();
        ctx.roundRect(lx, ly, tw + 10, 17, 5);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillText(lbl, lx + 5, ly + 11.5);
        ctx.restore();
      }
    }

    // Bottom-Left Physical Optical Scale Bar (nm / µm)
    const targetBarNm = sim.fieldSpanNm > 4000 ? 1000 : sim.fieldSpanNm > 1600 ? 500 : 200;
    const barPx = (targetBarNm / sim.fieldSpanNm) * W;
    ctx.save();
    ctx.fillStyle = 'rgba(2, 10, 24, 0.82)';
    ctx.beginPath();
    ctx.roundRect(12, H - 38, Math.max(96, barPx + 24), 26, 6);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(22, H - 20, barPx, 3);
    ctx.font = 'bold 10.5px monospace';
    ctx.fillText(
      targetBarNm >= 1000 ? `${(targetBarNm / 1000).toFixed(1)} µm` : `${targetBarNm} nm`,
      22,
      H - 25
    );
    ctx.restore();
  }, [sim, viewMode, splitPos, applyOpc, scanner.wavelengthNm, lang]);

  const handlePointerSplit = (clientX: number) => {
    const el = canvasRef.current;
    if (!el || viewMode !== 'split') return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0.06, Math.min(0.94, (clientX - rect.left) / Math.max(1, rect.width)));
    setSplitPos(frac);
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${cellName}_${selectedLayer}_${scanner.id}${applyOpc ? '_OPC' : ''}.png`;
    a.click();
  };

  const totalHotspots = sim.metrics.bridgeCount + sim.metrics.pinchCount + sim.metrics.pullbackCount;

  return (
    <div
      data-testid="litho-sim-modal"
      className="fixed inset-0 z-[92] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[94dvh] rounded-2xl bg-slate-900 border border-cyan-500/40 shadow-[0_24px_70px_rgba(0,0,0,0.78)] flex flex-col overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-gradient-to-r from-indigo-950/75 via-slate-900 to-cyan-950/55 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-fuchsia-500 via-cyan-400 to-amber-400 text-slate-950 flex items-center justify-center shadow-lg shrink-0">
              <Sun className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-white tracking-tight">
                  {lang === 'en'
                    ? 'Optical Photolithography & Auto-OPC Lab'
                    : 'Optik Fotolitografi & Auto-OPC Laboratuvarı'}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-400/45 text-[10px] font-mono font-bold text-fuchsia-200">
                  2D FFT · ABBE OPTICS
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-mono text-cyan-300">
                  {sim.metrics.solveMs.toFixed(1)} ms
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? `Real partially-coherent Fourier diffraction on ${cellName} (${tech.name}, 1λ = ${Math.round(tech.lambdaUm * 1000)} nm)`
                  : `${cellName} üzerinde gerçek kısmi koherent 2B FFT kırınım simülasyonu (${tech.name}, 1λ = ${Math.round(tech.lambdaUm * 1000)} nm)`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="litho-guide-btn"
              onClick={() => setShowGuide((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                showGuide
                  ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/45 text-amber-200'
              }`}
              title={
                lang === 'en'
                  ? 'Beginner Guide: What is Photolithography & OPC?'
                  : 'Başlangıç Rehberi: Fotolitografi ve OPC nedir?'
              }
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'What is this?' : 'Bu Nedir?'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-cyan-200 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              data-testid="litho-sim-close-btn"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600/80 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Body: Left Wafer Optical Viewport + Right Cleanroom Scanner Controls */}
        <div className="relative flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
          {/* Beginner-Friendly Plain-Language Explainer Drawer (toggled via "? What is this?") */}
          {showGuide && (
            <div
              data-testid="litho-guide-panel"
              className="absolute inset-0 z-30 bg-slate-950/96 backdrop-blur-md overflow-y-auto p-4 sm:p-6"
            >
              <div className="max-w-4xl mx-auto space-y-4 text-xs leading-relaxed">
                <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-400/50 text-amber-300 flex items-center justify-center shrink-0">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-extrabold text-white">
                        {lang === 'en'
                          ? 'Beginner’s Guide: How Chips Are Printed With Light (Photolithography & OPC)'
                          : 'Sıfırdan Rehber: Çipler Işıkla Nasıl Basılır? (Fotolitografi & OPC)'}
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        {lang === 'en'
                          ? 'Everything you see in this cleanroom lab, explained step by step in plain English.'
                          : 'Bu temiz oda ekranındaki her şeyin giriş seviyesinde, tane tane açıklaması.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="litho-guide-close-btn"
                    onClick={() => setShowGuide(false)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs transition cursor-pointer shrink-0"
                  >
                    {lang === 'en' ? 'Back to Lab' : 'Laba Dön'}
                  </button>
                </div>

                {/* 3 Core Big Ideas */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-900 border border-cyan-500/35 space-y-1.5">
                    <div className="font-extrabold text-cyan-300 text-xs">
                      1. {lang === 'en' ? 'Photolithography = Stenciling With UV Light' : 'Fotolitografi = UV Işıkla Şablon Basmak'}
                    </div>
                    <p className="text-slate-300">
                      {lang === 'en'
                        ? 'Microchips are NOT drawn with a tiny pen. A semiconductor fab coats a silicon wafer with light-sensitive liquid (photoresist), places your drawn layout mask in front of a deep-UV projector, and flashes light through it — printing millions of transistors at once.'
                        : 'Mikroçipler mikroskobik bir kalemle çizilmez. Çip fabrikası silisyum plakanın üstüne ışığa duyarlı bir sıvı (fotoresist) kaplar, çizdiğiniz devrenin maskesini dev bir UV projektörün önüne koyar ve ışığı çakarak milyonlarca transistörü tek seferde basar.'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-900 border border-fuchsia-500/35 space-y-1.5">
                    <div className="font-extrabold text-fuchsia-300 text-xs">
                      2. {lang === 'en' ? 'Why Corners Round Off (Diffraction)' : 'Köşeler Neden Yuvarlanır? (Işık Kırınımı)'}
                    </div>
                    <p className="text-slate-300">
                      {lang === 'en'
                        ? 'Your transistor gate is only ~150 nm wide — smaller than the wavelength of 248 nm or 365 nm UV light! Trying to print sharp corners with light wider than the shape is like writing tiny letters with a thick marker: edges blur, tips shrink back, and nearby wires can merge into shorts.'
                        : 'Çizdiğiniz transistör kapısı sadece ~150 nm genişliğinde — yani 248 nm veya 365 nm UV ışığın kendi dalga boyundan bile küçük! Kalın uçlu bir keçeli kalemle minik harf yazmaya çalışmak gibidir: köşeler yuvarlanır, uçlar geri çekilir, yakın yollar birbirine yapışabilir.'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-900 border border-amber-500/35 space-y-1.5">
                    <div className="font-extrabold text-amber-300 text-xs">
                      3. {lang === 'en' ? 'Auto-OPC = Pre-Distorting the Mask' : 'Auto-OPC = Maskeyi Bilerek "Kulaklı" Çizmek'}
                    </div>
                    <p className="text-slate-300">
                      {lang === 'en'
                        ? 'Because engineers know light will round every corner, Optical Proximity Correction (OPC) deliberately adds tiny ears (serifs & hammerheads) on corners and carves tiny notches on inner bends. When UV light blurs that weird-looking mask, the result on silicon comes out razor-sharp!'
                        : 'Mühendisler ışığın köşeleri yuvarlayacağını önceden bildiği için maskenin köşelerine minik kulakçıklar (serif ve çekiç uç) ekler, iç köşelerden de azıcık oyar. UV ışık bu "garip" maskeyi yuvarladığında, silisyum üzerinde tam istediğiniz keskin dikdörtgen basılmış olur!'}
                    </p>
                  </div>
                </div>

                {/* Plain-Language Glossary of Every Control & Number */}
                <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2.5">
                  <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
                    {lang === 'en'
                      ? 'What Every Button, Slider & Number Means'
                      : 'Ekrandaki Her Buton, Sürgü ve Sayı Ne Demek?'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11.5px]">
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <span className="font-mono font-bold text-cyan-300">λ (Wavelength) & NA</span>
                      <p className="text-slate-300 mt-0.5">
                        {lang === 'en'
                          ? 'Shorter light wavelength (365nm → 193nm → 13.5nm EUV) and wider lens aperture (NA) act like a sharper brush tip, resolving smaller transistors.'
                          : 'Daha kısa dalga boyu (365nm → 193nm → 13.5nm EUV) ve daha geniş mercek açıklığı (NA) daha ince uçlu kalem demektir; daha küçük transistörleri net basar.'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <span className="font-mono font-bold text-cyan-300">Defocus (Δz) & Resist Threshold</span>
                      <p className="text-slate-300 mt-0.5">
                        {lang === 'en'
                          ? 'Defocus simulates the wafer sitting slightly out of focus (blurring the projection). Resist Threshold is like camera exposure: too low fattens lines into shorts; too high thins lines until they break.'
                          : 'Odak Kayması (Δz), projektörün netliği kaçtığında baskının nasıl bozulduğunu gösterir. Fotoresist Eşiği ise fotoğraf pozlaması gibidir: düşükse çizgiler şişip yapışır, yüksekse incelip kopar.'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <span className="font-mono font-bold text-amber-300">Rayleigh k₁ · EPE (nm) · NILS</span>
                      <p className="text-slate-300 mt-0.5">
                        {lang === 'en'
                          ? 'k₁ tells how hard the print is (below 0.30 is extreme!). EPE is the average edge error in nanometers between your drawing and the wafer. Higher NILS means sharper, more reliable edges.'
                          : 'Rayleigh k₁ baskının zorluk derecesidir (0.30 altı çok zordur!). EPE, çiziminizle basılan kenar arasındaki ortalama nanometre sapmasıdır. NILS ne kadar yüksekse kenar o kadar keskindir.'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
                      <span className="font-mono font-bold text-rose-300">Bridge · Pinch · Pullback</span>
                      <p className="text-slate-300 mt-0.5">
                        {lang === 'en'
                          ? 'Bridge = two separate wires accidentally fuse (short circuit). Pinch = a wire thins and snaps open. Pullback = a gate tip shrinks short, risking transistor leakage.'
                          : 'Köprülenme (Bridge) = ayrı iki telin yapışıp kısa devre olması. Kopma (Pinch) = telin incelip kopması. Geri Çekilme (Pullback) = kapı ucunun kısalıp transistörü bozması.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 3 Interactive 1-Click Experiments! */}
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-cyan-950/60 via-slate-900 to-amber-950/40 border border-cyan-500/35 space-y-2">
                  <div className="font-bold text-cyan-200 text-xs">
                    {lang === 'en'
                      ? 'Try These 3 Instant Fab Experiments:'
                      : 'Hemen Deneyebileceğiniz 3 Canlı Fabrika Deneyi:'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setScannerId('iline_365');
                        setApplyOpc(false);
                        setDefocusNm(0);
                        setShowGuide(false);
                      }}
                      className="p-2.5 rounded-lg bg-slate-950/85 hover:bg-slate-800 border border-purple-400/45 text-left transition cursor-pointer"
                    >
                      <div className="font-bold text-purple-300 text-[11px]">
                        ① {lang === 'en' ? 'Old 365nm Lamp Fails!' : 'Eski 365nm Lamba Yetmez!'}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {lang === 'en'
                          ? 'See why a 1990s scanner cannot print a 130nm transistor.'
                          : '1990’ların tarayıcısının 130nm çipi neden basamadığını görün.'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScannerId('krf_248');
                        setApplyOpc(true);
                        setDefocusNm(0);
                        setViewMode('split');
                        setShowGuide(false);
                      }}
                      className="p-2.5 rounded-lg bg-slate-950/85 hover:bg-slate-800 border border-amber-400/45 text-left transition cursor-pointer"
                    >
                      <div className="font-bold text-amber-300 text-[11px]">
                        ② {lang === 'en' ? 'Auto-OPC Rescues 248nm' : 'Auto-OPC 248nm’yi Kurtarır'}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {lang === 'en'
                          ? 'Watch corner serifs & notches erase Line-End Pullback.'
                          : 'Köşe düzeltmelerinin hat ucu kısalmasını yok edişini izleyin.'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScannerId('euv_13_5');
                        setApplyOpc(false);
                        setDefocusNm(0);
                        setShowGuide(false);
                      }}
                      className="p-2.5 rounded-lg bg-slate-950/85 hover:bg-slate-800 border border-emerald-400/45 text-left transition cursor-pointer"
                    >
                      <div className="font-bold text-emerald-300 text-[11px]">
                        ③ {lang === 'en' ? '13.5nm EUV Laser Sharpness' : '13.5nm EUV Lazer Keskinliği'}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {lang === 'en'
                          ? 'Jump to Extreme UV and watch 99%+ razor-crisp printing.'
                          : 'Aşırı UV ışığa geçip %99+ jilet gibi baskıyı görün.'}
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Optical Wafer Canvas Area */}
          <div className="flex-1 bg-slate-950 p-3 sm:p-4 flex flex-col items-center justify-center gap-2.5 min-h-[340px]">
            {/* Friendly 1-Line Beginner Context Strip */}
            <div className="w-full max-w-[540px] px-3 py-1.5 rounded-xl bg-slate-900/80 border border-slate-800 text-[11px] text-slate-300 flex items-center justify-between gap-2">
              <span className="truncate">
                {lang === 'en'
                  ? '💡 Real UV projection: drag ⇄ to compare your sharp drawing (left) vs what light prints on silicon (right).'
                  : '💡 Gerçek UV pozlama: ⇄ perdeyi sürükleyip keskin çiziminizle (sol) ışığın silisyuma bastığını (sağ) kıyaslayın.'}
              </span>
              <button
                type="button"
                onClick={() => setShowGuide(true)}
                className="text-amber-300 hover:text-amber-200 font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'en' ? 'Guide →' : 'Rehber →'}
              </button>
            </div>
            {/* View Mode Selector Bar */}
            <div className="flex items-center gap-1.5 bg-slate-900/90 border border-slate-800 p-1 rounded-xl flex-wrap justify-center">
              {(
                [
                  { id: 'split' as const, en: 'Split Wipe (Mask | Aerial)', tr: 'Bölünmüş Perde (Maske | Optik)' },
                  { id: 'aerial' as const, en: 'Aerial Intensity I(x,y)', tr: 'Optik Şiddet I(x,y)' },
                  { id: 'resist' as const, en: 'Wafer Resist EPE', tr: 'Wafer Fotoresist EPE' },
                  { id: 'opc_mask' as const, en: 'Photomask / OPC', tr: 'Fotomaske / OPC' },
                ]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`litho-view-${m.id}`}
                  onClick={() => setViewMode(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    viewMode === m.id
                      ? 'bg-cyan-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {lang === 'en' ? m.en : m.tr}
                </button>
              ))}
            </div>

            {/* Interactive Wafer Canvas */}
            <div className="relative w-full max-w-[540px] aspect-square rounded-2xl overflow-hidden border border-cyan-500/35 shadow-[0_0_40px_rgba(6,182,212,0.16)] bg-slate-950">
              <canvas
                ref={canvasRef}
                data-testid="litho-sim-canvas"
                className={`w-full h-full block ${viewMode === 'split' ? 'cursor-ew-resize' : 'cursor-default'}`}
                onMouseDown={(e) => {
                  if (viewMode !== 'split') return;
                  setIsDraggingSplit(true);
                  handlePointerSplit(e.clientX);
                }}
                onMouseMove={(e) => {
                  if (isDraggingSplit) handlePointerSplit(e.clientX);
                }}
                onMouseUp={() => setIsDraggingSplit(false)}
                onMouseLeave={() => setIsDraggingSplit(false)}
              />
            </div>

            {/* Compact Color Legend */}
            <div className="flex items-center gap-4 text-[10.5px] font-mono text-slate-400 flex-wrap justify-center">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-cyan-400 inline-block" />
                {lang === 'en' ? 'Target GDS' : 'Hedef GDS'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" />
                {lang === 'en' ? 'OPC Serifs / Hammerheads' : 'OPC Serif / Çekiç Uçlar'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-100 inline-block" />
                {lang === 'en' ? 'Printed Wafer Contour' : 'Basılan Wafer Konturu'}
              </span>
            </div>
          </div>

          {/* Right Cleanroom Scanner & Metrology Control Panel */}
          <aside className="w-full lg:w-[375px] bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 p-4 flex flex-col gap-3.5 lg:overflow-y-auto shrink-0 text-xs">
            {/* 1. Dynamic PDK Photomask Layer Picker (ALL drawn layers in active PDK with real PDK name + GDS tag!) */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{lang === 'en' ? 'Photomask Layer' : 'Fotomaske Katmanı'}</span>
                </span>
                <span className="text-[9.5px] text-slate-500">
                  {availablePhysicalLayers.length} {lang === 'en' ? 'masks' : 'maske'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-0.5">
                {availablePhysicalLayers.map((rl) => (
                  <button
                    key={rl.id}
                    type="button"
                    onClick={() => setSelectedLayer(rl.id)}
                    title={`${rl.def.enName} (${rl.pdkLabel}${rl.gdsTag ? ` · GDS ${rl.gdsTag}` : ''})`}
                    className={`px-2 py-1 rounded-lg font-mono text-[10.5px] font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                      selectedLayer === rl.id
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: rl.def.color }}
                    />
                    <span className="uppercase">{rl.pdkLabel}</span>
                    {rl.gdsTag && <span className="text-[9px] opacity-60">{rl.gdsTag}</span>}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Exposure Wavelength & NA Scanner Presets */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                {lang === 'en' ? 'Exposure Scanner (λ & NA)' : 'Pozlama Tarayıcısı (λ ve NA)'}
              </div>
              <div className="space-y-1">
                {LITHO_SCANNERS.map((sc) => {
                  const active = sc.id === scanner.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      data-testid={`litho-scanner-${sc.id}`}
                      onClick={() => setScannerId(sc.id)}
                      className={`w-full px-2.5 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                        active
                          ? 'bg-slate-800 border-cyan-400/70 text-white shadow'
                          : 'bg-slate-950/75 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: sc.accent }}
                        />
                        <div className="truncate">
                          <div className="font-bold text-[11px] truncate">
                            {lang === 'en' ? sc.nameEn : sc.nameTr}
                          </div>
                          <div className="text-[9.5px] font-mono text-slate-400">
                            NA = {sc.na.toFixed(2)} · σ = {sc.sigma.toFixed(2)} · {sc.typicalNode}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-[10px] text-cyan-300 shrink-0">
                        {sc.wavelengthNm}nm
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. 1-Click Auto-OPC Toggle (Hero Feature!) */}
            <div className="p-3 rounded-xl bg-gradient-to-br from-amber-500/15 via-slate-950 to-emerald-500/10 border border-amber-400/45 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-amber-300 flex items-center gap-1.5 text-xs">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'en'
                        ? 'Auto-OPC (Optical Proximity Correction)'
                        : 'Auto-OPC (Optik Yakınlık Düzeltmesi)'}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {lang === 'en'
                      ? 'Adds diffraction-scaled corner serifs & line-end hammerheads'
                      : 'Kırınıma göre köşe serifleri ve hat ucu çekiç çıkıntıları ekler'}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="litho-opc-toggle-btn"
                  onClick={() => setApplyOpc((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg font-mono font-extrabold text-[11px] border transition cursor-pointer shrink-0 ${
                    applyOpc
                      ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.45)]'
                      : 'bg-slate-900 text-amber-200 border-amber-500/50 hover:bg-amber-500/20'
                  }`}
                >
                  {applyOpc ? 'OPC ON ✓' : lang === 'en' ? 'Apply OPC' : 'OPC Uygula'}
                </button>
              </div>
              {applyOpc && baselineFidelity !== undefined && (
                <div className="pt-1 border-t border-amber-500/25 flex items-center justify-between font-mono text-[10.5px]">
                  <span className="text-slate-300">
                    {lang === 'en' ? 'MB-OPC tuned:' : 'MB-OPC piksel:'}{' '}
                    <b className="text-amber-300">{sim.opcModifiedPixels ?? 0} px</b>
                  </span>
                  <span className="text-emerald-300 font-bold">
                    {lang === 'en' ? 'Fidelity' : 'Doğruluk'}: {baselineFidelity.toFixed(1)}% →{' '}
                    {sim.metrics.areaFidelityPct.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>

            {/* 4. Defocus & Photoresist Dose Sliders (Real Process Window!) */}
            <div className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 space-y-2.5">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                <span>{lang === 'en' ? 'Focus & Exposure Process Window' : 'Odak & Pozlama Penceresi'}</span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10.5px] font-mono">
                  <span className="text-slate-300">{lang === 'en' ? 'Defocus (Δz)' : 'Odak Kayması (Δz)'}</span>
                  <span className={Math.abs(defocusNm) > 80 ? 'text-amber-300 font-bold' : 'text-cyan-300'}>
                    {defocusNm > 0 ? `+${defocusNm}` : defocusNm} nm
                  </span>
                </div>
                <input
                  type="range"
                  min={-240}
                  max={240}
                  step={10}
                  value={defocusNm}
                  onChange={(e) => setDefocusNm(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10.5px] font-mono">
                  <span className="text-slate-300">
                    {lang === 'en' ? 'Resist Threshold (I_th / Dose)' : 'Fotoresist Eşiği (I_th / Doz)'}
                  </span>
                  <span className="text-fuchsia-300">{resistThreshold.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.16}
                  max={0.58}
                  step={0.02}
                  value={resistThreshold}
                  onChange={(e) => setResistThreshold(Number(e.target.value))}
                  className="w-full accent-fuchsia-400"
                />
              </label>
            </div>

            {/* 5. Live Optical Metrology Scorecard */}
            <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
              <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[9.5px] text-slate-400">RAYLEIGH k₁</div>
                <div
                  className={`text-sm font-extrabold ${
                    sim.metrics.rayleighK1 < 0.28
                      ? 'text-rose-400'
                      : sim.metrics.rayleighK1 < 0.45
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {sim.metrics.rayleighK1.toFixed(2)}
                </div>
                <div className="text-[9px] text-slate-500">
                  CD={Math.round(sim.metrics.minDrawnCdNm)}nm · lim={Math.round(sim.metrics.diffractionLimitNm)}nm
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[9.5px] text-slate-400">
                  {lang === 'en' ? 'PRINT FIDELITY' : 'BASKI DOĞRULUĞU'}
                </div>
                <div
                  className={`text-sm font-extrabold ${
                    sim.metrics.areaFidelityPct >= 82
                      ? 'text-emerald-300'
                      : sim.metrics.areaFidelityPct >= 62
                      ? 'text-amber-300'
                      : 'text-rose-400'
                  }`}
                >
                  {sim.metrics.areaFidelityPct.toFixed(1)}%
                </div>
                <div className="text-[9px] text-slate-500">
                  EPE ≈ {sim.metrics.meanEpeNm.toFixed(1)} nm · NILS {sim.metrics.nils.toFixed(1)}
                </div>
              </div>
            </div>

            {/* Hotspot Summary Banner */}
            <div
              className={`p-2.5 rounded-xl border flex items-start gap-2 text-[11px] ${
                totalHotspots === 0
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-950/55 border-rose-500/45 text-rose-200'
              }`}
            >
              {totalHotspots === 0 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div>
                {totalHotspots === 0 ? (
                  <span>
                    {lang === 'en'
                      ? `Clean optical print at ${scanner.wavelengthNm}nm! Zero bridging or pinching hotspots.`
                      : `${scanner.wavelengthNm}nm tarayıcıda temiz baskı! Köprülenme veya kopma riski yok.`}
                  </span>
                ) : (
                  <span>
                    <b>{totalHotspots}</b>{' '}
                    {lang === 'en'
                      ? `Litho Hotspot(s): ${sim.metrics.bridgeCount} Bridge · ${sim.metrics.pinchCount} Pinch · ${sim.metrics.pullbackCount} Pullback. Try Auto-OPC or shorter λ!`
                      : `Litografi Riski: ${sim.metrics.bridgeCount} Köprü · ${sim.metrics.pinchCount} Kopma · ${sim.metrics.pullbackCount} Geri Çekilme. Auto-OPC veya daha kısa λ deneyin!`}
                  </span>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
