/**
 * ============================================================================
 * DECAP OPTICAL MICROSCOPE & FIB-SEM PHOTO STUDIO
 * ============================================================================
 * Renders the user's actual CMOS layout into laboratory-grade micrographs:
 *   1. Brightfield Optical Microscope (thin-film SiO2 interference hues,
 *      beveled Al/Cu metal grain, recessed tungsten contact dimples, halogen
 *      vignetting, real µm scale bar)
 *   2. Darkfield Wafer Inspection (oblique edge-scattering darkfield optics)
 *   3. FIB-SEM Electron Microscope Cross-Section (interactive live cut-line
 *      across the user's circuit with bright high-Z Tungsten plugs, tapered
 *      dual-damascene Cu/Al metals, Si3N4 gate sidewall spacers, STI trenches,
 *      secondary-electron edge brightening, subtle FIB curtaining & authentic
 *      SEM telemetry bar)
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Camera, Download, Eye, HelpCircle, Microscope, ScanLine, X } from 'lucide-react';
import { Language, LayerId, LayoutBox, TechFile } from '../types/vlsi';
import {
  getSortedPhysicalLayers,
  resolvePhysicalLayer,
  ResolvedPhysicalLayer,
} from '../engine/pdkStackResolver';

export interface MicroscopePhotoModalProps {
  lang: Language;
  cellName: string;
  boxes: LayoutBox[];
  tech: TechFile;
  onClose: () => void;
}

type ScopeMode = 'brightfield' | 'darkfield' | 'fib_sem';

/** Deterministic fast PRNG for crisp repeatable metal grain & SEM shot noise */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MicroscopePhotoModal: React.FC<MicroscopePhotoModalProps> = ({
  lang,
  cellName,
  boxes,
  tech,
  onClose,
}) => {
  // Dynamically resolve EVERY drawn physical layer in the active PDK (built-in or 400+ layer uploaded PDK!)
  const physicalLayers = useMemo<ResolvedPhysicalLayer[]>(
    () => getSortedPhysicalLayers(boxes, tech),
    [boxes, tech]
  );

  const resolvedMap = useMemo(() => {
    const m = new Map<LayerId, ResolvedPhysicalLayer>();
    for (const rl of physicalLayers) m.set(rl.id, rl);
    return m;
  }, [physicalLayers]);

  // Auto-select the richest default FIB-SEM cut line using semantic PDK layer roles (zero hardcoded names!)
  const bestDefaultSlice = useMemo(() => {
    if (boxes.length === 0) return 0.52;
    let minY = Infinity, maxY = -Infinity;
    for (const b of boxes) {
      minY = Math.min(minY, b.y1, b.y2);
      maxY = Math.max(maxY, b.y1, b.y2);
    }
    const h = Math.max(8, maxY - minY);
    let bestFrac = 0.52;
    let bestScore = -1;
    for (let s = 12; s <= 88; s += 2) {
      const frac = s / 100;
      const y = maxY - frac * h;
      const hitLayers = new Set<LayerId>();
      for (const b of boxes) {
        const by1 = Math.min(b.y1, b.y2), by2 = Math.max(b.y1, b.y2);
        if (y >= by1 && y <= by2) hitLayers.add(b.layer);
      }
      let score = hitLayers.size;
      let hasContact = false;
      let hasPoly = false;
      let hasActive = false;
      let metalHits = 0;
      let viaHits = 0;
      let specialHits = 0;
      for (const lid of hitLayers) {
        const rl = resolvedMap.get(lid) ?? resolvePhysicalLayer(lid, tech);
        if (!rl.isPhysical) continue;
        if (rl.isViaOrContact && rl.viaLevel === 0) hasContact = true;
        else if (rl.isViaOrContact) viaHits++;
        if (rl.stageGroup === 'poly') hasPoly = true;
        if (rl.stageGroup === 'active') hasActive = true;
        if (rl.role === 'metal') metalHits++;
        if (
          rl.stageGroup === 'mim_cap' ||
          rl.stageGroup === 'hv_oxide' ||
          rl.stageGroup === 'res_salblock' ||
          rl.stageGroup === 'inductor'
        ) {
          specialHits++;
        }
      }
      score +=
        (hasContact ? 5 : 0) +
        (hasPoly ? 4 : 0) +
        (hasActive ? 3 : 0) +
        Math.min(8, metalHits * 3) +
        Math.min(6, viaHits * 2) +
        Math.min(6, specialHits * 3);
      if (score > bestScore) {
        bestScore = score;
        bestFrac = frac;
      }
    }
    return bestFrac;
  }, [boxes, resolvedMap, tech]);

  const [mode, setMode] = useState<ScopeMode>('brightfield');
  const [sliceAxis, setSliceAxis] = useState<'horizontal' | 'vertical'>('horizontal');
  const [sliceFrac, setSliceFrac] = useState<number>(bestDefaultSlice);
  const [magLabel, setMagLabel] = useState<'20×' | '50×' | '100×'>('50×');
  const [oxideHueShift, setOxideHueShift] = useState<number>(0);
  const [showGuide, setShowGuide] = useState<boolean>(false);

  // Keep FIB cut position auto-centered on the richest cut whenever the circuit or PDK changes
  useEffect(() => {
    setSliceFrac(bestDefaultSlice);
  }, [bestDefaultSlice]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniRef = useRef<HTMLCanvasElement | null>(null);

  const bounds = useMemo(() => {
    if (boxes.length === 0) {
      return { minX: 0, maxX: 30, minY: 0, maxY: 30, w: 30, h: 30 };
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, b.x1, b.x2);
      maxX = Math.max(maxX, b.x1, b.x2);
      minY = Math.min(minY, b.y1, b.y2);
      maxY = Math.max(maxY, b.y1, b.y2);
    }
    return {
      minX,
      maxX,
      minY,
      maxY,
      w: Math.max(8, maxX - minX),
      h: Math.max(8, maxY - minY),
    };
  }, [boxes]);

  // Layers physically intersected by the current FIB-SEM cut line (shown as live PDK pills in sidebar!)
  const slicedLayers = useMemo<ResolvedPhysicalLayer[]>(() => {
    const sliceCoord =
      sliceAxis === 'horizontal'
        ? bounds.maxY - sliceFrac * bounds.h
        : bounds.minX + sliceFrac * bounds.w;
    const hitSet = new Set<LayerId>();
    for (const b of boxes) {
      const bx1 = Math.min(b.x1, b.x2), bx2 = Math.max(b.x1, b.x2);
      const by1 = Math.min(b.y1, b.y2), by2 = Math.max(b.y1, b.y2);
      if (sliceAxis === 'horizontal') {
        if (sliceCoord >= by1 && sliceCoord <= by2) hitSet.add(b.layer);
      } else {
        if (sliceCoord >= bx1 && sliceCoord <= bx2) hitSet.add(b.layer);
      }
    }
    return physicalLayers.filter((rl) => hitSet.has(rl.id));
  }, [boxes, bounds, physicalLayers, sliceAxis, sliceFrac]);

  // Draw tiny top-down cut-line preview thumbnail in FIB-SEM mode (dynamic PDK colors!)
  useEffect(() => {
    if (mode !== 'fib_sem') return;
    const mc = miniRef.current;
    if (!mc) return;
    const ctx = mc.getContext('2d');
    if (!ctx) return;
    const W = 220, H = 160;
    mc.width = W;
    mc.height = H;
    ctx.fillStyle = '#070c16';
    ctx.fillRect(0, 0, W, H);

    const pad = 16;
    const sc = Math.min((W - pad * 2) / bounds.w, (H - pad * 2) / bounds.h);
    const ox = (W - bounds.w * sc) * 0.5;
    const oy = (H - bounds.h * sc) * 0.5;

    const byLayer = new Map<LayerId, LayoutBox[]>();
    for (const b of boxes) {
      if (!byLayer.has(b.layer)) byLayer.set(b.layer, []);
      byLayer.get(b.layer)!.push(b);
    }

    for (const rl of physicalLayers) {
      if (rl.stageGroup === 'well' || rl.stageGroup === 'deep_well' || rl.stageGroup === 'passivation') continue;
      const list = byLayer.get(rl.id);
      if (!list) continue;
      ctx.save();
      ctx.fillStyle = rl.isViaOrContact ? '#ffffff' : rl.def.color;
      ctx.globalAlpha = rl.isViaOrContact ? 0.88 : rl.role === 'metal' ? 0.58 : 0.65;
      for (const b of list) {
        const x1 = ox + (Math.min(b.x1, b.x2) - bounds.minX) * sc;
        const x2 = ox + (Math.max(b.x1, b.x2) - bounds.minX) * sc;
        const y1 = oy + (bounds.maxY - Math.max(b.y1, b.y2)) * sc;
        const y2 = oy + (bounds.maxY - Math.min(b.y1, b.y2)) * sc;
        ctx.fillRect(x1, y1, Math.max(1.5, x2 - x1), Math.max(1.5, y2 - y1));
      }
      ctx.restore();
    }

    // Glowing FIB Ion-Beam Milling Cut Line
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    if (sliceAxis === 'horizontal') {
      const sy = oy + sliceFrac * bounds.h * sc;
      ctx.moveTo(6, sy);
      ctx.lineTo(W - 6, sy);
    } else {
      const sx = ox + sliceFrac * bounds.w * sc;
      ctx.moveTo(sx, 6);
      ctx.lineTo(sx, H - 6);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }, [mode, boxes, bounds, physicalLayers, sliceAxis, sliceFrac]);

  // Main High-Resolution Laboratory Micrograph Render (1200×780)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1200;
    const H = 780;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const rng = mulberry32(1937 + Math.round(oxideHueShift * 17));

    if (mode === 'brightfield' || mode === 'darkfield') {
      const isDarkfield = mode === 'darkfield';

      // 1. Thin-film SiO2 Silicon Wafer Field Background
      const bgGrad = ctx.createRadialGradient(W * 0.48, H * 0.46, 60, W * 0.5, H * 0.5, W * 0.72);
      if (isDarkfield) {
        bgGrad.addColorStop(0, '#070a10');
        bgGrad.addColorStop(1, '#020306');
      } else {
        // Authentic SiO2 thin-film interference sheen (tunable oxide thickness hue!)
        const h1 = (176 + oxideHueShift) % 360;
        const h2 = (212 + oxideHueShift) % 360;
        bgGrad.addColorStop(0, `hsl(${h1}, 32%, 22%)`);
        bgGrad.addColorStop(0.65, `hsl(${h2}, 30%, 15%)`);
        bgGrad.addColorStop(1, `hsl(${h2}, 35%, 9%)`);
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle wafer-scale optical micro-speckle texture
      ctx.save();
      for (let i = 0; i < (isDarkfield ? 900 : 2200); i++) {
        const sx = rng() * W;
        const sy = rng() * H;
        const a = isDarkfield ? rng() * 0.06 : rng() * 0.045;
        ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
        ctx.fillRect(sx, sy, 1.5, 1.5);
      }
      ctx.restore();

      // Scale layout generously with objective zoom factor
      const zoomMul = magLabel === '100×' ? 1.28 : magLabel === '20×' ? 0.76 : 1.0;
      const padX = 120;
      const padY = 95;
      const baseScale = Math.min((W - padX * 2) / bounds.w, (H - padY * 2) / bounds.h) * zoomMul;
      const cxWorld = (bounds.minX + bounds.maxX) * 0.5;
      const cyWorld = (bounds.minY + bounds.maxY) * 0.5;
      const toScreen = (lx: number, ly: number) => ({
        sx: W * 0.5 + (lx - cxWorld) * baseScale,
        sy: H * 0.5 - (ly - cyWorld) * baseScale,
      });

      // Group boxes by physical fabrication stack order (dynamically resolved for ANY PDK!)
      const byLayer = new Map<LayerId, LayoutBox[]>();
      for (const b of boxes) {
        if (!byLayer.has(b.layer)) byLayer.set(b.layer, []);
        byLayer.get(b.layer)!.push(b);
      }

      for (const rl of physicalLayers) {
        const list = byLayer.get(rl.id);
        if (!list || list.length === 0) continue;

        for (const b of list) {
          const p1 = toScreen(Math.min(b.x1, b.x2), Math.max(b.y1, b.y2));
          const p2 = toScreen(Math.max(b.x1, b.x2), Math.min(b.y1, b.y2));
          const rw = Math.max(2, p2.sx - p1.sx);
          const rh = Math.max(2, p2.sy - p1.sy);

          if (isDarkfield) {
            // Oblique Darkfield Scattering: dark flat interiors, razor-bright scattering step edges using active PDK palette!
            ctx.save();
            ctx.fillStyle = rl.opticalMetallic
              ? 'rgba(20, 28, 38, 0.55)'
              : rl.stageGroup === 'poly'
              ? 'rgba(42, 14, 24, 0.35)'
              : rl.stageGroup === 'mim_cap'
              ? 'rgba(12, 52, 62, 0.42)'
              : 'rgba(10, 24, 20, 0.24)';
            ctx.fillRect(p1.sx, p1.sy, rw, rh);

            const edgeCol = rl.isViaOrContact ? '#ffffff' : rl.def.color;
            ctx.shadowColor = edgeCol;
            ctx.shadowBlur = rl.opticalMetallic ? 8 : 5;
            ctx.strokeStyle = edgeCol;
            ctx.lineWidth = rl.opticalMetallic ? 2.1 : 1.5;
            if (rl.stageGroup === 'res_salblock' || rl.stageGroup === 'hv_oxide') {
              ctx.setLineDash([5, 3]);
            }
            ctx.strokeRect(p1.sx + 0.5, p1.sy + 0.5, rw - 1, rh - 1);
            ctx.setLineDash([]);
            ctx.restore();
            continue;
          }

          // BRIGHTFIELD METALLURGICAL MICROSCOPE RENDER
          ctx.save();
          // Subtle topographic drop-shadow cast by elevated Metal, Poly & MIM steps onto underlying SiO2
          if (rl.opticalMetallic && !rl.opticalRecessed) {
            ctx.shadowColor = 'rgba(0, 6, 16, 0.55)';
            ctx.shadowBlur = 7;
            ctx.shadowOffsetX = 3;
            ctx.shadowOffsetY = 3;
          } else if (rl.stageGroup === 'poly' || rl.stageGroup === 'mim_cap') {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
            ctx.shadowBlur = 4;
            ctx.shadowOffsetX = 1.5;
            ctx.shadowOffsetY = 1.5;
          }

          if (rl.opticalMetallic && !rl.opticalRecessed) {
            // Directional specular metallic sheen across Al/Cu film
            const mGrad = ctx.createLinearGradient(p1.sx, p1.sy, p2.sx, p2.sy);
            mGrad.addColorStop(0, rl.opticalBevelLight);
            mGrad.addColorStop(0.45, rl.opticalFill);
            mGrad.addColorStop(1, rl.opticalBevelDark);
            ctx.fillStyle = mGrad;
          } else {
            ctx.fillStyle = rl.opticalFill;
          }
          ctx.fillRect(p1.sx, p1.sy, rw, rh);
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;

          // Polycrystalline Al/Cu micro-grain texture inside metallic shapes
          if (rl.opticalMetallic && !rl.opticalRecessed && rw > 6 && rh > 6) {
            const dots = Math.min(320, Math.floor((rw * rh) / 38));
            for (let d = 0; d < dots; d++) {
              const gx = p1.sx + rng() * rw;
              const gy = p1.sy + rng() * rh;
              const gw = 1.5 + rng() * 3.5;
              const gh = 1.5 + rng() * 3.5;
              ctx.fillStyle =
                rng() > 0.5
                  ? `rgba(255, 255, 255, ${(rng() * 0.14).toFixed(3)})`
                  : `rgba(18, 28, 42, ${(rng() * 0.16).toFixed(3)})`;
              ctx.fillRect(gx, gy, Math.min(gw, p2.sx - gx), Math.min(gh, p2.sy - gy));
            }
          }

          // Thin-film MIM dielectric optical sheen lines
          if (rl.stageGroup === 'mim_cap' && rw > 8 && rh > 8) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(p1.sx, p1.sy, rw, rh);
            ctx.clip();
            ctx.strokeStyle = 'rgba(207, 250, 254, 0.28)';
            ctx.lineWidth = 1;
            for (let d = -rh; d < rw + rh; d += 10) {
              ctx.beginPath();
              ctx.moveTo(p1.sx + d, p1.sy);
              ctx.lineTo(p1.sx + d - rh, p2.sy);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Realistic 3D optical step bevel (bright top-left rim, dark bottom-right rim!)
          const bw = rl.opticalRecessed ? 1.8 : rl.opticalMetallic ? 2.2 : 1.3;
          ctx.lineWidth = bw;
          ctx.strokeStyle = rl.opticalRecessed ? rl.opticalBevelDark : rl.opticalBevelLight;
          ctx.beginPath();
          ctx.moveTo(p1.sx, p2.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p1.sy);
          ctx.stroke();

          ctx.strokeStyle = rl.opticalRecessed ? rl.opticalBevelLight : rl.opticalBevelDark;
          ctx.beginPath();
          ctx.moveTo(p2.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.lineTo(p1.sx, p2.sy);
          ctx.stroke();

          // Recessed Contact/Via dimple inner tungsten core reflection
          if (rl.opticalRecessed && rl.isViaOrContact && rw >= 5 && rh >= 5) {
            ctx.fillStyle = 'rgba(210, 224, 240, 0.35)';
            ctx.fillRect(p1.sx + rw * 0.28, p1.sy + rh * 0.28, rw * 0.44, rh * 0.44);
          }
          ctx.restore();
        }
      }

      // Subtle CMP Metal Dishing Dimples right over ALL Contact & Via plugs (Contact, licon, mcon, Via1..11, TopVia1/2!)
      if (!isDarkfield) {
        for (const rl of physicalLayers) {
          if (!rl.isViaOrContact) continue;
          const vList = byLayer.get(rl.id);
          if (!vList) continue;
          for (const b of vList) {
            const p1 = toScreen(Math.min(b.x1, b.x2), Math.max(b.y1, b.y2));
            const p2 = toScreen(Math.max(b.x1, b.x2), Math.min(b.y1, b.y2));
            const rw = Math.max(3, p2.sx - p1.sx);
            const rh = Math.max(3, p2.sy - p1.sy);
            ctx.save();
            ctx.fillStyle = 'rgba(22, 30, 42, 0.52)';
            ctx.fillRect(p1.sx + 1, p1.sy + 1, Math.max(1.5, rw - 2), Math.max(1.5, rh - 2));
            ctx.strokeStyle = 'rgba(248, 252, 255, 0.55)';
            ctx.lineWidth = 1.1;
            ctx.strokeRect(p1.sx + 0.5, p1.sy + 0.5, Math.max(2, rw - 1), Math.max(2, rh - 1));
            ctx.restore();
          }
        }
      }

      // Subtle Optical Microscope Objective Vignette
      const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.34, W * 0.5, H * 0.5, W * 0.68);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.52)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);

      // Authentic Laboratory Optical Microscope Stamp + Physical µm Scale Bar
      const umPerPx = tech.lambdaUm / Math.max(0.1, baseScale);
      const rawBarUm = umPerPx * 170;
      const niceSteps = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
      const barUm = niceSteps.find((s) => s >= rawBarUm * 0.65) ?? 5;
      const barPx = barUm / umPerPx;

      ctx.save();
      ctx.fillStyle = 'rgba(4, 8, 16, 0.78)';
      ctx.fillRect(0, H - 48, W, 48);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.beginPath();
      ctx.moveTo(0, H - 48);
      ctx.lineTo(W, H - 48);
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(
        `EEENHUB OPTICAL LAB  ·  ${isDarkfield ? 'DARKFIELD' : 'BRIGHTFIELD'} ${magLabel}  ·  ${cellName.toUpperCase()}  ·  ${tech.name}`,
        22,
        H - 19
      );

      // Crisp right-aligned micrometer scale bar
      const sxBar = W - barPx - 28;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sxBar, H - 20, barPx, 4);
      ctx.fillRect(sxBar, H - 25, 2, 10);
      ctx.fillRect(sxBar + barPx - 2, H - 25, 2, 10);
      ctx.textAlign = 'center';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(`${barUm} µm`, sxBar + barPx * 0.5, H - 28);
      ctx.restore();
    } else {
      // ====================================================================
      // MODE 3: PHOTOREALISTIC FIB-SEM ELECTRON MICROSCOPE CROSS-SECTION!
      // Dynamically auto-scales vertical ILD stack for ANY PDK (1M..12M+,
      // li1, TopMetal1/2, Deep N-Well, HV Oxide, SalBlock, MIM, Passivation!)
      // ====================================================================
      const sliceCoord =
        sliceAxis === 'horizontal'
          ? bounds.maxY - sliceFrac * bounds.h
          : bounds.minX + sliceFrac * bounds.w;

      // Intersect every box with the active FIB cut plane -> 1D physical spans [s1, s2] per layer
      const spansByLayer = new Map<LayerId, Array<[number, number]>>();
      for (const b of boxes) {
        const bx1 = Math.min(b.x1, b.x2), bx2 = Math.max(b.x1, b.x2);
        const by1 = Math.min(b.y1, b.y2), by2 = Math.max(b.y1, b.y2);
        if (sliceAxis === 'horizontal') {
          if (sliceCoord < by1 || sliceCoord > by2) continue;
          if (!spansByLayer.has(b.layer)) spansByLayer.set(b.layer, []);
          spansByLayer.get(b.layer)!.push([bx1, bx2]);
        } else {
          if (sliceCoord < bx1 || sliceCoord > bx2) continue;
          if (!spansByLayer.has(b.layer)) spansByLayer.set(b.layer, []);
          spansByLayer.get(b.layer)!.push([by1, by2]);
        }
      }

      const spanMin = sliceAxis === 'horizontal' ? bounds.minX - 2.5 : bounds.minY - 2.5;
      const spanMax = sliceAxis === 'horizontal' ? bounds.maxX + 2.5 : bounds.maxY + 2.5;
      const spanLen = Math.max(10, spanMax - spanMin);
      const mapX = (u: number) => 40 + ((u - spanMin) / spanLen) * (W - 120);

      const dataBarH = 54;
      const viewH = H - dataBarH;
      const subTopY = viewH * 0.75; // Single-crystal silicon wafer surface
      const ildTopY = viewH * 0.14;
      const availIldH = subTopY - ildTopY - 26;

      // Compute steady circuit-wide elevation ceiling so scrubbing the FIB cut plane never causes metals to jump!
      let highestNonPassivY = 5.4;
      for (const rl of physicalLayers) {
        if (rl.semMaterial !== 'passivation' && rl.worldY2 > highestNonPassivY) {
          highestNonPassivY = rl.worldY2;
        }
      }
      const hasPassivInCircuit = physicalLayers.some((rl) => rl.semMaterial === 'passivation');
      const maxStackWorldY = Math.max(6.8, highestNonPassivY + (hasPassivInCircuit ? 1.5 : 0.8));
      const mapWorldY = (wy: number) => subTopY - 3 - (Math.max(0, wy) / maxStackWorldY) * availIldH;

      // Helper to test whether an X span overlaps any span of a given semMaterial (e.g. SalBlock over Poly, HV-Ox under Poly!)
      const collectSpansByKind = (kind: ResolvedPhysicalLayer['semMaterial']): Array<[number, number]> => {
        const out: Array<[number, number]> = [];
        for (const rl of physicalLayers) {
          if (rl.semMaterial !== kind) continue;
          const sp = spansByLayer.get(rl.id);
          if (sp) out.push(...sp);
        }
        return out;
      };
      const overlapsAny = (s1: number, s2: number, spans: Array<[number, number]>) =>
        spans.some(([a, b]) => Math.min(s2, b) > Math.max(s1, a));

      const hvSpans = collectSpansByKind('hv_oxide');
      const salblockSpans = collectSpansByKind('salblock');
      const polySpans = collectSpansByKind('poly');

      // 1. Dark Vacuum + Protective Platinum (Pt) FIB Strap at Top + SiO2 ILD Dielectric Body
      ctx.fillStyle = '#08090c';
      ctx.fillRect(0, 0, W, viewH);

      // SiO2 Inter-Layer Dielectric (smooth mid-dark charcoal gray in secondary-electron SEM!)
      const ildGrad = ctx.createLinearGradient(0, ildTopY, 0, subTopY);
      ildGrad.addColorStop(0, '#363940');
      ildGrad.addColorStop(0.5, '#2b2e35');
      ildGrad.addColorStop(1, '#25282f');
      ctx.fillStyle = ildGrad;
      ctx.fillRect(0, ildTopY, W, subTopY - ildTopY);

      // Conformal Si3N4 Passivation Armor Layer if passivation exists in the circuit (with etched pad openings!)
      const passivSpans = collectSpansByKind('passivation');
      if (hasPassivInCircuit) {
        const passH = 22;
        ctx.save();
        ctx.fillStyle = '#484e58';
        ctx.fillRect(0, ildTopY, W, passH);
        ctx.strokeStyle = 'rgba(214, 222, 236, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, ildTopY + passH);
        ctx.lineTo(W, ildTopY + passH);
        ctx.stroke();
        // Etch open bond-pad windows where passiv mask is drawn
        for (const [s1, s2] of passivSpans) {
          const x1 = mapX(s1), x2 = mapX(s2);
          ctx.fillStyle = '#2b2e35';
          ctx.fillRect(x1, ildTopY - 1, Math.max(8, x2 - x1), passH + 2);
          ctx.strokeStyle = 'rgba(235, 240, 248, 0.72)';
          ctx.strokeRect(x1, ildTopY, Math.max(8, x2 - x1), passH);
        }
        ctx.restore();
      }

      // Protective bright-gray FIB Platinum capping layer across top of oxide (classic real FIB-SEM signature!)
      const ptGrad = ctx.createLinearGradient(0, ildTopY - 38, 0, ildTopY);
      ptGrad.addColorStop(0, '#7c818a');
      ptGrad.addColorStop(0.7, '#5c6069');
      ptGrad.addColorStop(1, '#9ca2ad');
      ctx.fillStyle = ptGrad;
      ctx.fillRect(0, ildTopY - 38, W, 38);

      // Single-Crystal Silicon Wafer Substrate (slightly brighter uniform crystalline gray below STI line!)
      const siGrad = ctx.createLinearGradient(0, subTopY, 0, viewH);
      siGrad.addColorStop(0, '#444850');
      siGrad.addColorStop(1, '#33363d');
      ctx.fillStyle = siGrad;
      ctx.fillRect(0, subTopY, W, viewH - subTopY);

      // Bright Secondary-Electron Interface Rim along Silicon Surface
      ctx.strokeStyle = 'rgba(220, 226, 236, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, subTopY);
      ctx.lineTo(W, subTopY);
      ctx.stroke();

      // 2. Deep N-Well (deep buried triple-well doping contrast band) & Shallow N-Well/P-Well Halos
      for (const [s1, s2] of collectSpansByKind('deep_well')) {
        const x1 = mapX(s1), x2 = mapX(s2);
        const dwGrad = ctx.createLinearGradient(0, subTopY + 10, 0, viewH - 6);
        dwGrad.addColorStop(0, 'rgba(95, 130, 146, 0.14)');
        dwGrad.addColorStop(0.45, 'rgba(130, 165, 182, 0.26)');
        dwGrad.addColorStop(1, 'rgba(95, 130, 146, 0.04)');
        ctx.fillStyle = dwGrad;
        ctx.fillRect(x1, subTopY + 10, Math.max(6, x2 - x1), Math.max(40, viewH - subTopY - 14));
        ctx.strokeStyle = 'rgba(190, 210, 226, 0.32)';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(x1, subTopY + 34, Math.max(6, x2 - x1), Math.max(30, viewH - subTopY - 52));
        ctx.setLineDash([]);
      }
      for (const [s1, s2] of collectSpansByKind('well')) {
        const x1 = mapX(s1), x2 = mapX(s2);
        const wGrad = ctx.createLinearGradient(0, subTopY, 0, subTopY + 105);
        wGrad.addColorStop(0, 'rgba(135, 145, 162, 0.24)');
        wGrad.addColorStop(1, 'rgba(135, 145, 162, 0.0)');
        ctx.fillStyle = wGrad;
        ctx.fillRect(x1, subTopY + 1, Math.max(4, x2 - x1), 105);
      }

      // 3. Shallow Diffusions (n+ / p+ junctions & taps) with curved implanted pockets & CoSi2/NiSi salicide skin!
      for (const rl of physicalLayers) {
        if (rl.semMaterial !== 'ndiff' && rl.semMaterial !== 'pdiff') continue;
        const bright = rl.semMaterial === 'ndiff' ? 114 : 96;
        for (const [s1, s2] of spansByLayer.get(rl.id) || []) {
          const x1 = mapX(s1), x2 = mapX(s2);
          const rw = Math.max(6, x2 - x1);
          ctx.save();
          ctx.fillStyle = `rgba(${bright}, ${bright + 4}, ${bright + 10}, 0.48)`;
          ctx.beginPath();
          ctx.roundRect(x1, subTopY, rw, 26, [0, 0, 12, 12]);
          ctx.fill();
          if (!overlapsAny(s1, s2, salblockSpans)) {
            ctx.fillStyle = 'rgba(228, 234, 244, 0.72)';
            ctx.fillRect(x1 + 1, subTopY - 3, Math.max(2, rw - 2), 4);
          }
          ctx.restore();
        }
      }

      // 4. High-Voltage Thick Gate Oxide bands (hv_ox / thickox / dualgate)
      for (const [s1, s2] of hvSpans) {
        const x1 = mapX(s1), x2 = mapX(s2);
        const rw = Math.max(8, x2 - x1);
        ctx.save();
        ctx.fillStyle = 'rgba(218, 232, 248, 0.55)';
        ctx.fillRect(x1, subTopY - 9, rw, 8);
        ctx.strokeStyle = 'rgba(245, 250, 255, 0.72)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x1, subTopY - 9, rw, 8);
        ctx.restore();
      }

      // 5. Polysilicon Gates (poly / poly2) with Gate Oxide (thicker under HV!) + curved Si3N4 Spacers + Salicide or SalBlock cap!
      const polyLayers = physicalLayers.filter((rl) => rl.semMaterial === 'poly');
      for (const rl of polyLayers) {
        const pyBotPx = Math.min(subTopY - 5, mapWorldY(rl.worldY1));
        const pyTopPx = Math.min(pyBotPx - 14, mapWorldY(rl.worldY2));
        const isBasePoly = rl.worldY1 < 0.9;
        for (const [s1, s2] of spansByLayer.get(rl.id) || []) {
          const x1 = mapX(s1), x2 = mapX(s2);
          const rw = Math.max(10, x2 - x1);
          const isHv = isBasePoly && overlapsAny(s1, s2, hvSpans);
          const isUnsalicided = overlapsAny(s1, s2, salblockSpans);
          const oxThick = isHv ? 9 : 4;
          const gateBot = isBasePoly ? subTopY - oxThick : pyBotPx;
          const gateTop = Math.min(gateBot - 16, pyTopPx);
          ctx.save();
          // Curved Si3N4 LDD Sidewall Spacers flanking base Poly Gate
          if (isBasePoly) {
            ctx.fillStyle = '#575c66';
            ctx.beginPath();
            ctx.moveTo(x1, gateTop + 6);
            ctx.quadraticCurveTo(x1 - 11, subTopY - 10, x1 - 13, subTopY);
            ctx.lineTo(x1, subTopY);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(x2, gateTop + 6);
            ctx.quadraticCurveTo(x2 + 11, subTopY - 10, x2 + 13, subTopY);
            ctx.lineTo(x2, subTopY);
            ctx.closePath();
            ctx.fill();

            // Gate Oxide (visibly thicker under HV Thick Oxide mask!)
            ctx.fillStyle = isHv ? '#e6eef8' : '#d4dae4';
            ctx.fillRect(x1, gateBot, rw, oxThick);
          }

          // Tapered Polysilicon Gate Body
          ctx.fillStyle = '#7c828f';
          ctx.beginPath();
          ctx.moveTo(x1 + 2, gateTop);
          ctx.lineTo(x2 - 2, gateTop);
          ctx.lineTo(x2, gateBot);
          ctx.lineTo(x1, gateBot);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(235, 240, 248, 0.78)';
          ctx.lineWidth = 1.4;
          ctx.stroke();

          if (isUnsalicided) {
            // Salicide-Block Si3N4 cap over High-R / XHigh-R Poly Resistor (suppresses bright CoSi2!)
            ctx.fillStyle = '#404550';
            ctx.fillRect(x1 - 2, gateTop - 6, rw + 4, 7);
            ctx.strokeStyle = 'rgba(220, 228, 240, 0.65)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x1 - 2, gateTop - 6, rw + 4, 7);
          } else {
            // High-contrast bright silicide cap on top of Poly gate
            ctx.fillStyle = '#dce2ec';
            ctx.fillRect(x1 + 2, gateTop - 4, Math.max(4, rw - 4), 5);
          }
          ctx.restore();
        }
      }

      // 6. Tapered High-Z Tungsten (W) Contact & Via Plugs (ALL Contacts/Vias: contact, licon, mcon, via1..11, TopVia1/2!)
      for (const rl of physicalLayers) {
        if (rl.semMaterial !== 'tungsten_plug') continue;
        const spans = spansByLayer.get(rl.id);
        if (!spans || spans.length === 0) continue;
        const yTop = mapWorldY(rl.worldY2);
        const defaultYBot = rl.viaLevel === 0 ? subTopY - 3 : mapWorldY(rl.worldY1);
        for (const [s1, s2] of spans) {
          const x1 = mapX(s1), x2 = mapX(s2);
          const mid = (x1 + x2) * 0.5;
          const topHalf = Math.max(4.5, (x2 - x1) * 0.48);
          const botHalf = topHalf * 0.72; // Realistic etched taper narrowing toward bottom!
          const hitsPoly = rl.viaLevel === 0 && overlapsAny(s1, s2, polySpans);
          const yBot = hitsPoly ? mapWorldY(1.16) : defaultYBot;
          if (yBot <= yTop + 4) continue;
          ctx.save();
          const wGrad = ctx.createLinearGradient(mid - topHalf, 0, mid + topHalf, 0);
          wGrad.addColorStop(0, '#bfc5d0');
          wGrad.addColorStop(0.35, '#f2f5fa');
          wGrad.addColorStop(0.65, '#ffffff');
          wGrad.addColorStop(1, '#aeb5c0');
          ctx.fillStyle = wGrad;
          ctx.beginPath();
          ctx.moveTo(mid - topHalf, yTop);
          ctx.lineTo(mid + topHalf, yTop);
          ctx.lineTo(mid + botHalf, yBot);
          ctx.lineTo(mid - botHalf, yBot);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7. Dynamic Multi-Tier Dual-Damascene Metals, MIM Dielectric Sandwiches & Custom PDK Layers!
      const tierLabels: Array<{ yMid: number; label: string }> = [];
      for (const rl of physicalLayers) {
        if (
          rl.semMaterial !== 'metal' &&
          rl.semMaterial !== 'mim_dielectric' &&
          rl.semMaterial !== 'custom'
        ) {
          continue;
        }
        const spans = spansByLayer.get(rl.id);
        if (!spans || spans.length === 0) continue;

        const yBot = mapWorldY(rl.worldY1);
        const rawH = Math.max(8, yBot - mapWorldY(rl.worldY2));
        const h = rl.semMaterial === 'mim_dielectric' ? Math.max(10, rawH * 0.85) : Math.min(54, Math.max(11, rawH));
        const yTop = yBot - h;

        tierLabels.push({
          yMid: (yTop + yBot) * 0.5,
          label: rl.pdkLabel.replace(/\s*\([^)]*\)/g, '').trim().slice(0, 11),
        });

        // Faint ILD SiN etch-stop horizon line under each active BEOL tier
        ctx.strokeStyle = 'rgba(180, 188, 202, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, yBot);
        ctx.lineTo(W - 76, yBot);
        ctx.stroke();

        for (const [s1, s2] of spans) {
          const x1 = mapX(s1), x2 = mapX(s2);
          const rw = Math.max(10, x2 - x1);
          ctx.save();

          if (rl.semMaterial === 'mim_dielectric') {
            // Authentic MIM Capacitor Sandwich: thin bright top electrode + dark high-k Al2O3/Si3N4 dielectric + bottom plate!
            ctx.fillStyle = '#dde4ef';
            ctx.fillRect(x1, yTop, rw, Math.max(3, h * 0.34));
            ctx.fillStyle = '#181d25';
            ctx.fillRect(x1, yTop + h * 0.34, rw, Math.max(3, h * 0.32));
            ctx.fillStyle = '#c5cddb';
            ctx.fillRect(x1, yTop + h * 0.66, rw, Math.max(3, h * 0.34));
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.3;
            ctx.strokeRect(x1, yTop, rw, h);
          } else if (rl.semMaterial === 'custom') {
            // Custom uploaded PDK layer cross-section band
            ctx.fillStyle = '#9aa3b2';
            ctx.fillRect(x1, yTop, rw, h);
            ctx.strokeStyle = 'rgba(235, 242, 255, 0.78)';
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 2]);
            ctx.strokeRect(x1, yTop, rw, h);
            ctx.setLineDash([]);
          } else {
            // Dual-Damascene Metal Cross-Section (tapered trapezoid + TaN liner + grain!)
            const taper = Math.min(4, rw * 0.08);
            const mGrad = ctx.createLinearGradient(x1, yTop, x1, yBot);
            mGrad.addColorStop(0, '#cfd5df');
            mGrad.addColorStop(0.45, '#aeb5c2');
            mGrad.addColorStop(1, '#8c93a0');
            ctx.fillStyle = mGrad;
            ctx.beginPath();
            ctx.moveTo(x1, yTop);
            ctx.lineTo(x2, yTop);
            ctx.lineTo(x2 - taper, yBot);
            ctx.lineTo(x1 + taper, yBot);
            ctx.closePath();
            ctx.fill();

            // Polycrystalline Cu/Al SEM grain mottling
            const patches = Math.min(40, Math.floor(rw / 6));
            for (let k = 0; k < patches; k++) {
              const gx = x1 + rng() * (rw - 4);
              const gy = yTop + rng() * Math.max(2, h - 4);
              ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(20,24,30,0.18)';
              ctx.fillRect(gx, gy, 3 + rng() * 6, Math.min(h * 0.6, 3 + rng() * 6));
            }

            // Bright secondary-electron TaN barrier rim
            ctx.strokeStyle = 'rgba(244, 248, 255, 0.85)';
            ctx.lineWidth = 1.7;
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Subtle right-edge PDK layer tier markers (e.g. "met1", "capm", "TopMetal1")
      ctx.save();
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'right';
      let lastLabelY = Infinity;
      for (const tl of tierLabels) {
        if (Math.abs(tl.yMid - lastLabelY) < 13) continue;
        lastLabelY = tl.yMid;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.68)';
        ctx.fillText(tl.label, W - 12, tl.yMid + 3);
      }
      ctx.textAlign = 'left';
      ctx.restore();

      // Authentic Vertical FIB Ga+ Curtaining Streaks + Fine Monochrome SEM Shot Noise
      ctx.save();
      for (let s = 0; s < 55; s++) {
        const sx = rng() * W;
        const sw = 2 + rng() * 7;
        ctx.fillStyle =
          rng() > 0.5
            ? `rgba(255,255,255,${(rng() * 0.028).toFixed(3)})`
            : `rgba(0,0,0,${(rng() * 0.036).toFixed(3)})`;
        ctx.fillRect(sx, ildTopY - 38, sw, viewH - ildTopY + 38);
      }
      for (let n = 0; n < 7500; n++) {
        const nx = rng() * W;
        const ny = rng() * viewH;
        const a = rng() * 0.14;
        ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
        ctx.fillRect(nx, ny, 1.5, 1.5);
      }
      ctx.restore();

      // Authentic Bottom Black Scanning Electron Microscope Instrument Telemetry Bar!
      const hfwUm = spanLen * tech.lambdaUm;
      const barUm = hfwUm > 10 ? 2 : hfwUm > 4 ? 1 : 0.5;
      const barPx = (barUm / hfwUm) * (W - 120);
      const estMag = Math.round((125000 / Math.max(1, hfwUm)) / 500) * 500;

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, viewH, W, dataBarH);
      ctx.strokeStyle = '#333842';
      ctx.beginPath();
      ctx.moveTo(0, viewH);
      ctx.lineTo(W, viewH);
      ctx.stroke();

      ctx.fillStyle = '#e5e7eb';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(`HV 5.00 kV`, 20, viewH + 22);
      ctx.fillText(`Mag ${estMag.toLocaleString()}×`, 145, viewH + 22);
      ctx.fillText(`WD 4.2 mm`, 290, viewH + 22);
      ctx.fillText(`Det ETD (SE)`, 415, viewH + 22);
      ctx.fillText(`HFW ${hfwUm.toFixed(2)} µm`, 565, viewH + 22);
      ctx.fillStyle = '#9ca3af';
      ctx.font = '11.5px monospace';
      ctx.fillText(
        `EEENHUB FIB-SEM  ·  ${cellName.toUpperCase()}  ·  ${tech.name}  ·  SLICE ${sliceAxis === 'horizontal' ? 'Y' : 'X'}=${sliceCoord.toFixed(1)}λ`,
        20,
        viewH + 42
      );

      // Right-aligned classic white SEM scale bar
      const sxBar = W - barPx - 32;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sxBar, viewH + 34, barPx, 4);
      ctx.fillRect(sxBar, viewH + 28, 2, 10);
      ctx.fillRect(sxBar + barPx - 2, viewH + 28, 2, 10);
      ctx.textAlign = 'center';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(barUm >= 1 ? `${barUm} µm` : `${Math.round(barUm * 1000)} nm`, sxBar + barPx * 0.5, viewH + 23);
      ctx.textAlign = 'left';
    }
  }, [mode, boxes, bounds, physicalLayers, tech, cellName, sliceAxis, sliceFrac, magLabel, oxideHueShift]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${cellName}_${mode}.png`;
    a.click();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Optical & FIB-SEM Die Microscope"
      data-testid="microscope-photo-modal"
      className="fixed inset-0 z-[92] bg-slate-950/88 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[94dvh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 vlsi-chrome-header flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-700 border border-emerald-500/40 text-white flex items-center justify-center shadow-sm shrink-0">
              <Microscope className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-white tracking-tight">
                  {lang === 'en'
                    ? 'Decap Optical Microscope & FIB-SEM Photo Studio'
                    : 'Optik Mikroskop & FIB-SEM Fotoğraf Stüdyosu'}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-[10px] font-mono font-bold text-emerald-200">
                  DIE MICROGRAPHY
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? `Photorealistic Brightfield / Darkfield silicon die photography & live FIB-SEM cross-section of ${cellName}`
                  : `${cellName} devrenizin fotogerçekçi Aydınlık/Karanlık Alan mikroskop fotoğrafı ve canlı FIB-SEM elektron mikroskobu kesiti`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="microscope-guide-btn"
              onClick={() => setShowGuide((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                showGuide
                  ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/45 text-amber-200'
              }`}
              title={
                lang === 'en'
                  ? 'Beginner Guide: What are Decap Optical & FIB-SEM Micrographs?'
                  : 'Başlangıç Rehberi: Optik Mikroskop ve FIB-SEM nedir?'
              }
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'What is this?' : 'Bu Nedir?'}</span>
            </button>
            <button
              type="button"
              data-testid="microscope-download-btn"
              onClick={handleDownload}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Save Micrograph PNG' : 'Mikrograf PNG İndir'}</span>
            </button>
            <button
              type="button"
              data-testid="microscope-close-btn"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600/80 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Workspace */}
        <div className="relative flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
          {/* Beginner-Friendly Plain-Language Explainer Drawer (toggled via "? What is this?") */}
          {showGuide && (
            <div
              data-testid="microscope-guide-panel"
              className="absolute inset-0 z-30 bg-slate-950/96 backdrop-blur-md overflow-y-auto p-4 sm:p-6"
            >
              <div className="max-w-4xl mx-auto space-y-4 text-xs leading-relaxed">
                <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 flex items-center justify-center shrink-0">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-extrabold text-white">
                        {lang === 'en'
                          ? 'Beginner’s Guide: How Engineers Inspect Real Silicon Chips (Optical & FIB-SEM)'
                          : 'Sıfırdan Rehber: Gerçek Çipler Mikroskopla Nasıl İncelenir? (Optik & FIB-SEM)'}
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        {lang === 'en'
                          ? 'What happens after a chip comes back from the foundry — explained step by step.'
                          : 'Bir çip fabrikadan döndüğünde kalite kontrol ve hata analizi nasıl yapılır — tane tane anlatım.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="microscope-guide-close-btn"
                    onClick={() => setShowGuide(false)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs transition cursor-pointer shrink-0"
                  >
                    {lang === 'en' ? 'Back to Lab' : 'Stüdyoya Dön'}
                  </button>
                </div>

                {/* 3 Inspection Tools Explained Simply */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-900 border border-emerald-500/35 space-y-1.5">
                    <div className="font-extrabold text-emerald-300 text-xs">
                      1. {lang === 'en' ? 'Brightfield Optical (Top-Down Decap)' : 'Aydınlık Alan Optik (Üstten Çip Fotoğrafı)'}
                    </div>
                    <p className="text-slate-300">
                      {lang === 'en'
                        ? 'Engineers dissolve the black plastic package with acid (“decapping”) to expose the silicon die and photograph it under a lab light microscope. The transparent glass (SiO₂) over silicon reflects rainbow colors like a soap bubble, while Al/Cu metal wires look silvery and grainy with tiny recessed contact dimples.'
                        : 'Mühendisler çipin siyah plastik kapağını asitle açıp (“decap”) içindeki silisyum zarı ışık mikroskobuyla üstten fotoğraflar. Şeffaf SiO₂ cam katmanı sabun köpüğü gibi yanardöner renkler verir; alüminyum/bakır yollar gümüşi dokulu, kontak delikleri ise minik çukurlar halinde görünür.'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-900 border border-cyan-500/35 space-y-1.5">
                    <div className="font-extrabold text-cyan-300 text-xs">
                      2. {lang === 'en' ? 'Darkfield Inspection (Spot Scratches & Edges)' : 'Karanlık Alan (Çizik & Kenar Muayenesi)'}
                    </div>
                    <p className="text-slate-300">
                      {lang === 'en'
                        ? 'Instead of shining light straight down, Darkfield aims light sideways at a grazing angle. Flat surfaces stay pitch black, while every microscopic wire step, via edge, or dust particle lights up brightly — making tiny fab defects jump out instantly.'
                        : 'Işığı dikten değil yandan yatık açıyla verir. Düz yüzeyler simsiyah kalır; yalnızca mikroskobik metal kenarları, via basamakları ve toz kusurları parlakça ışıldar — böylece üretim hataları anında yakalanır.'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-900 border border-amber-500/35 space-y-1.5">
                    <div className="font-extrabold text-amber-300 text-xs">
                      3. {lang === 'en' ? 'FIB-SEM (Nanometer Knife + Electron Camera)' : 'FIB-SEM (Nanometre Bıçağı + Elektron Kamerası)'}
                    </div>
                    <p className="text-slate-300">
                      {lang === 'en'
                        ? 'Visible light waves (~500 nm) are too big to see inside a 130 nm transistor! So labs first lay a protective Platinum strap on top, slice vertically through the chip with a Focused Ion Beam (FIB, Ga⁺ ions), and shoot electrons (SEM) at 50,000× magnification to photograph the side-view cross-section.'
                        : 'Görünür ışığın dalga boyu (~500 nm) 130 nm bir transistörün içini görmeye yetmez! Bu yüzden önce üste koruyucu Platin şeridi kaplanır, Odaklı İyon Demeti (FIB) ile çip dikey olarak kesilir ve ışık yerine elektron demetiyle (SEM) 50.000× büyütülüp yandan fotoğrafı çekilir.'}
                    </p>
                  </div>
                </div>

                {/* Decoding the Black SEM Instrument Bar + Layer Legend */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5">
                    <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
                      {lang === 'en' ? 'What Each SEM Bottom-Bar Code Means' : 'SEM Alt Çubuğundaki Kısaltmalar Ne Demek?'}
                    </div>
                    <ul className="space-y-1 text-[11px] text-slate-300">
                      <li><b className="font-mono text-white">HV 5.00 kV:</b> {lang === 'en' ? 'High Voltage (5,000 V) accelerating the electron beam.' : 'Elektron demetini hızlandıran yüksek voltaj (5.000 V).'}</li>
                      <li><b className="font-mono text-white">Mag 50,000×:</b> {lang === 'en' ? 'Magnification factor (50 thousand times larger than real life!).' : 'Büyütme oranı (gerçek boyutun 50 bin katı!).'}</li>
                      <li><b className="font-mono text-white">WD 4.2 mm:</b> {lang === 'en' ? 'Working Distance between microscope lens and silicon sample.' : 'Mikroskop merceği ile silisyum numune arası mesafe.'}</li>
                      <li><b className="font-mono text-white">Det ETD (SE):</b> {lang === 'en' ? 'Everhart-Thornley Detector capturing Secondary Electrons bounced off edges.' : 'Kenarlardan saçılan İkincil Elektronları (SE) yakalayan dedektör.'}</li>
                      <li><b className="font-mono text-white">HFW (µm):</b> {lang === 'en' ? 'Horizontal Field Width — true physical width of the whole photo.' : 'Yatay Görüş Genişliği — tüm fotoğrafın gerçek mikrometre eni.'}</li>
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5">
                    <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
                      {lang === 'en' ? 'Spotting Materials Inside Your FIB-SEM Slice' : 'FIB-SEM Kesitindeki Katmanları Tanıma'}
                    </div>
                    <ul className="space-y-1 text-[11px] text-slate-300">
                      <li><b className="text-white">{lang === 'en' ? 'Top Bright Strip (Pt):' : 'En Üstteki Gri Şerit (Pt):'}</b> {lang === 'en' ? 'Sacrificial Platinum armor sprayed before FIB milling.' : 'İyon bıçağı keserken çipi korumak için atılan Platin zırh.'}</li>
                      <li><b className="text-white">{lang === 'en' ? 'Brightest White Pillars (W):' : 'En Parlak Beyaz Sütunlar (W):'}</b> {lang === 'en' ? 'Heavy Tungsten contact/via plugs shine brightest in SEM.' : 'Ağır atomlu Tungsten kontak/via sütunları en parlak görünür.'}</li>
                      <li><b className="text-slate-200">{lang === 'en' ? 'Grainy Gray Bars (Cu/Al):' : 'Dokulu Gri Yamuklar (Cu/Al):'}</b> {lang === 'en' ? 'Metal 1–4 wires carrying current horizontally across the chip.' : 'Akımı yatay taşıyan Metal 1–4 bakır/alüminyum yolları.'}</li>
                      <li><b className="text-slate-300">{lang === 'en' ? 'Small Gate Dome + Spacers:' : 'Tabandaki Minik Kubbe (Poly):'}</b> {lang === 'en' ? 'The actual MOSFET Polysilicon gate sitting on thin Gate Oxide!' : 'İnce Kapı Oksidinin üzerinde oturan gerçek MOSFET Poly kapısı!'}</li>
                    </ul>
                  </div>
                </div>

                {/* Quick 1-Click Jump Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => { setMode('brightfield'); setShowGuide(false); }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 font-bold text-xs cursor-pointer"
                  >
                    {lang === 'en' ? 'View Brightfield Photo →' : 'Aydınlık Alan Fotoğrafını Gör →'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMode('darkfield'); setShowGuide(false); }}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 font-bold text-xs cursor-pointer"
                  >
                    {lang === 'en' ? 'View Darkfield Edges →' : 'Karanlık Alan Kenarlarını Gör →'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMode('fib_sem'); setShowGuide(false); }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 font-bold text-xs cursor-pointer"
                  >
                    {lang === 'en' ? 'Slice with FIB-SEM →' : 'FIB-SEM ile Kesit Al →'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Micrograph Viewport */}
          <div className="flex-1 bg-black p-3 sm:p-4 flex flex-col items-center justify-center gap-2.5 min-h-[320px]">
            {/* 3 Imaging Modes */}
            <div className="flex items-center gap-1.5 bg-slate-900/95 border border-slate-800 p-1 rounded-xl flex-wrap justify-center">
              {(
                [
                  { id: 'brightfield' as const, en: 'Brightfield Optical', tr: 'Aydınlık Alan Optik', icon: Camera },
                  { id: 'darkfield' as const, en: 'Darkfield Inspection', tr: 'Karanlık Alan İnceleme', icon: Eye },
                  { id: 'fib_sem' as const, en: 'FIB-SEM Electron Cross-Section', tr: 'FIB-SEM Elektron Kesiti', icon: ScanLine },
                ]
              ).map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`microscope-mode-${m.id}`}
                    onClick={() => setMode(m.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      mode === m.id
                        ? 'bg-emerald-500 text-slate-950 shadow'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? m.en : m.tr}</span>
                  </button>
                );
              })}
            </div>

            {/* Dynamic 1-Line Beginner Explanation of What You're Looking At Right Now */}
            <div className="w-full max-w-[820px] px-3 py-1.5 rounded-xl bg-slate-900/85 border border-slate-800 text-[11px] text-slate-300 flex items-center justify-between gap-2">
              <span className="truncate">
                {mode === 'brightfield'
                  ? lang === 'en'
                    ? '🔬 Top-down light microscope view of a decapped silicon die — silvery Al/Cu traces, crimson Poly & recessed Contact dimples.'
                    : '🔬 Kapağı açılmış (decap) silisyum çipe ışık mikroskobuyla üstten bakış — gümüşi metal yollar, bordo Poly ve gömülü kontak çukurları.'
                  : mode === 'darkfield'
                  ? lang === 'en'
                    ? '✨ Oblique darkfield light hides flat silicon so only microscopic step edges, via rims & defects shine brightly.'
                    : '✨ Yatık karanlık alan ışığı düz yüzeyleri gizler; sadece mikroskobik katman kenarları, via duvarları ve kusurlar parlar.'
                  : lang === 'en'
                  ? '⚡ Side-view electron micrograph: an ion beam sliced vertically across your circuit so you see Tungsten plugs, Poly gate & Metal layers.'
                  : '⚡ Yandan elektron mikroskobu kesiti: iyon bıçağı devrenizi dikey kesti — parlak beyaz Tungsten kontakları, Poly kapıyı ve Metal katmanları görüyorsunuz.'}
              </span>
              <button
                type="button"
                onClick={() => setShowGuide(true)}
                className="text-amber-300 hover:text-amber-200 font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'en' ? 'Guide →' : 'Rehber →'}
              </button>
            </div>

            <div className="w-full max-w-[820px] aspect-[1200/780] rounded-xl overflow-hidden border border-slate-700/80 shadow-[0_0_50px_rgba(0,0,0,0.9)] bg-black">
              <canvas
                ref={canvasRef}
                data-testid="microscope-canvas"
                className="w-full h-full block"
              />
            </div>
          </div>

          {/* Right Instrument Controls */}
          <aside className="w-full lg:w-[300px] bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 p-4 flex flex-col gap-4 lg:overflow-y-auto shrink-0 text-xs">
            {mode !== 'fib_sem' ? (
              <>
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                    {lang === 'en' ? 'Microscope Objective' : 'Mikroskop Objektifi'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['20×', '50×', '100×'] as const).map((mag) => (
                      <button
                        key={mag}
                        type="button"
                        onClick={() => setMagLabel(mag)}
                        className={`py-1.5 rounded-lg font-mono font-bold border transition cursor-pointer ${
                          magLabel === mag
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {mag}
                      </button>
                    ))}
                  </div>
                </div>

                {mode === 'brightfield' && (
                  <label className="block space-y-1.5 p-3 rounded-xl bg-slate-950/75 border border-slate-800">
                    <div className="flex justify-between text-[10.5px] font-mono">
                      <span className="text-slate-300">
                        {lang === 'en' ? 'SiO₂ Oxide Interference Tint' : 'SiO₂ Oksit İnterferans Tonu'}
                      </span>
                      <span className="text-emerald-300">+{oxideHueShift}°</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={180}
                      step={5}
                      value={oxideHueShift}
                      onChange={(e) => setOxideHueShift(Number(e.target.value))}
                      className="w-full accent-emerald-400"
                    />
                  </label>
                )}

                <div className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                    <span>{lang === 'en' ? 'Active PDK Stack' : 'Aktif PDK Katmanları'}</span>
                    <span className="text-emerald-300">{physicalLayers.length}</span>
                  </div>
                  <div className="flex flex-wrap gap-1" data-testid="microscope-pdk-layers">
                    {physicalLayers.map((rl) => (
                      <span
                        key={rl.id}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] text-slate-200"
                        title={rl.gdsTag ? `${rl.pdkLabel} (GDS ${rl.gdsTag})` : rl.pdkLabel}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: rl.def.color }}
                        />
                        <span>{rl.pdkLabel}</span>
                        {rl.gdsTag && <span className="text-[9px] text-slate-500">{rl.gdsTag}</span>}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 space-y-1.5 text-[11px] text-slate-300 leading-relaxed">
                  <div className="font-bold text-emerald-300">
                    {mode === 'brightfield'
                      ? lang === 'en'
                        ? 'Why Do Decapped Chips Glow Rainbow Colors?'
                        : 'Açılmış Çipler Neden Yanardöner Renkli Görünür?'
                      : lang === 'en'
                      ? 'Why Cleanrooms Use Darkfield Optics'
                      : 'Temiz Odalar Neden Karanlık Alan Kullanır?'}
                  </div>
                  <p>
                    {mode === 'brightfield'
                      ? lang === 'en'
                        ? 'Transparent silicon dioxide (SiO₂) passivation acts like a soap bubble: light reflected from the top and bottom of the oxide interferes constructively at specific wavelengths depending on nanometer film thickness!'
                        : 'Şeffaf SiO₂ pasivasyon katmanı sabun köpüğü gibi davranır: oksidin üstünden ve altından yansıyan ışık nanometre kalınlığına göre girişim yaparak çipe özgü o metalik-yanardöner renkleri oluşturur!'
                      : lang === 'en'
                      ? 'Darkfield illumination strikes the wafer at a shallow oblique angle so flat mirrors stay dark, while every microscopic mask edge, via sidewall, or particle scatters bright light straight into the objective.'
                      : 'Karanlık alan aydınlatması ışığı yatık açıyla verir; düz yüzeyler karanlık kalırken her mikroskobik maske kenarı, via duvarı ve kusur ışığı doğrudan objektife saçar.'}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2 p-3 rounded-xl bg-slate-950/85 border border-cyan-500/35">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300">
                    {lang === 'en' ? 'FIB Ion-Beam Cut Plane' : 'FIB İyon Demeti Kesit Düzlemi'}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSliceAxis('horizontal')}
                      className={`py-1.5 rounded-lg font-mono text-[10.5px] font-bold border transition cursor-pointer ${
                        sliceAxis === 'horizontal'
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      {lang === 'en' ? 'Horizontal (X)' : 'Yatay (X)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSliceAxis('vertical')}
                      className={`py-1.5 rounded-lg font-mono text-[10.5px] font-bold border transition cursor-pointer ${
                        sliceAxis === 'vertical'
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      {lang === 'en' ? 'Vertical (Y)' : 'Dikey (Y)'}
                    </button>
                  </div>

                  <canvas
                    ref={miniRef}
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 block"
                  />

                  <label className="block space-y-1">
                    <div className="flex justify-between text-[10.5px] font-mono">
                      <span className="text-slate-300">{lang === 'en' ? 'Cut Position' : 'Kesit Konumu'}</span>
                      <span className="text-cyan-300">{Math.round(sliceFrac * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.08}
                      max={0.92}
                      step={0.01}
                      value={sliceFrac}
                      onChange={(e) => setSliceFrac(Number(e.target.value))}
                      className="w-full accent-cyan-400"
                    />
                  </label>
                </div>

                <div className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                    <span>{lang === 'en' ? 'Cut Layers in Slice' : 'Kesitteki PDK Katmanları'}</span>
                    <span className="text-cyan-300">{slicedLayers.length}</span>
                  </div>
                  <div className="flex flex-wrap gap-1" data-testid="microscope-sliced-layers">
                    {slicedLayers.length > 0 ? (
                      slicedLayers.map((rl) => (
                        <span
                          key={rl.id}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] text-slate-200"
                          title={rl.gdsTag ? `${rl.pdkLabel} (GDS ${rl.gdsTag})` : rl.pdkLabel}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: rl.def.color }}
                          />
                          <span>{rl.pdkLabel}</span>
                          {rl.gdsTag && <span className="text-[9px] text-slate-500">{rl.gdsTag}</span>}
                        </span>
                      ))
                    ) : (
                      <span className="text-[10px] text-slate-500 italic">
                        {lang === 'en' ? 'Bare SiO₂ / Si substrate' : 'Boş SiO₂ / Si taban'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 space-y-1.5 text-[11px] text-slate-300 leading-relaxed">
                  <div className="font-bold text-slate-100">
                    {lang === 'en' ? 'Reading Your FIB-SEM Micrograph' : 'FIB-SEM Görüntüsünü Okuma'}
                  </div>
                  <ul className="space-y-1 text-[10.5px] list-disc pl-4">
                    <li>
                      <b className="text-white">{lang === 'en' ? 'Brightest White Plugs:' : 'En Parlak Beyaz Sütunlar:'}</b>{' '}
                      {lang === 'en'
                        ? 'Tungsten (W, Z=74) contacts & vias emit intense electrons.'
                        : 'Tungsten (W, Z=74) kontak ve via’lar en yoğun elektronu saçar.'}
                    </li>
                    <li>
                      <b className="text-slate-200">{lang === 'en' ? 'Light-Gray Trapezoids:' : 'Açık Gri Yamuklar:'}</b>{' '}
                      {lang === 'en'
                        ? 'Dual-damascene Cu/Al interconnects with bright TaN liners.'
                        : 'TaN bariyerli bakır/alüminyum metal katmanları.'}
                    </li>
                    <li>
                      <b className="text-slate-300">{lang === 'en' ? 'Dark ILD Matrix:' : 'Koyu ILD Matrisi:'}</b>{' '}
                      {lang === 'en'
                        ? 'Insulating SiO₂ oxide separating metal levels & Poly gates.'
                        : 'Metaller ve Poly kapılar arasındaki yalıtkan SiO₂ oksit.'}
                    </li>
                  </ul>
                </div>
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};
