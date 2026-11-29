import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircuitBoard,
  Download,
  FileUp,
  Flame,
  Layers,
  Radio,
  Sparkles,
  Upload,
  Waves,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MATERIALS } from '../data/materials';
import { colormapGradientCss, sampleColormapCss } from '../engine/colormaps';
import { downloadTextFile } from '../engine/exporters';
import {
  CrosstalkHotspot,
  ParsedTraceSegment,
  PcbCrosstalkSceneMeta,
  PcbRoiRect,
  scanPcbCrosstalkHotspots,
} from '../engine/pcbCrosstalk';
import {
  buildImportedPcbScene,
  estimatePcbGridResolution,
  parseCopperImageToShapes,
  parseGerberCopper,
  PourRoleMode,
  SAMPLE_KICAD_MCU_BOARD_GERBER,
  SAMPLE_KICAD_PCB_ANTENNA_GERBER,
} from '../engine/pcbImporter';
import {
  computeCoupledLineFreqSweep,
  computeCrossSectionFields,
  PCB_SIGNAL_PRESETS,
  SignalPreset,
  simulateCoupledLineTimeDomain,
  TerminationPreset,
} from '../engine/pcbMtlSolver';
import {
  EmPort,
  EmProbe,
  EmShape,
  LangMode,
  MaterialId,
  NtffBox,
  SimDomain,
  SubstrateStackup,
  ThemeMode,
} from '../types/em';
import { InfoTip } from './InfoTip';

interface PcbImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeMode;
  lang: LangMode;
  onImportScene: (scene: {
    title: string;
    domain: SimDomain;
    stackup: SubstrateStackup;
    shapes: EmShape[];
    ports: EmPort[];
    probes: EmProbe[];
    ntffBox: NtffBox;
    pcbMeta?: PcbCrosstalkSceneMeta;
  }) => void;
}

type InspectorTab = 'scope' | 'xsection' | 'freq';

export const PcbImportModal: React.FC<PcbImportModalProps> = ({
  isOpen,
  onClose,
  theme,
  lang,
  onImportScene,
}) => {
  const isLight = theme === 'light';
  const tr = lang === 'tr';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Parsed PCB state (preserved while modal stays mounted so users can re-open and inspect other pairs!)
  const [sourceName, setSourceName] = useState<string>('');
  const [sourceKind, setSourceKind] = useState<'none' | 'gerber' | 'image'>('none');
  const [previewShapes, setPreviewShapes] = useState<EmShape[]>([]);
  const [traceShapes, setTraceShapes] = useState<EmShape[]>([]);
  const [padShapes, setPadShapes] = useState<EmShape[]>([]);
  const [pourShapes, setPourShapes] = useState<EmShape[]>([]);
  const [traceSegments, setTraceSegments] = useState<ParsedTraceSegment[]>([]);
  const [boardW, setBoardW] = useState<number>(60);
  const [boardH, setBoardH] = useState<number>(40);
  const [traceCount, setTraceCount] = useState<number>(0);
  const [padCount, setPadCount] = useState<number>(0);
  const [pourCount, setPourCount] = useState<number>(0);
  const [minTraceW, setMinTraceW] = useState<number>(0.25);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Simple, intuitive 3-setting bar
  const [substrateId] = useState<MaterialId>('fr4');
  const [thicknessMm, setThicknessMm] = useState<number>(1.6); // 2L = 1.6mm, 4L = 0.2mm
  const [signalPresetId, setSignalPresetId] = useState<SignalPreset['id']>('med_spi');
  const [vddV, setVddV] = useState<number>(3.3);
  const [termination, setTermination] = useState<TerminationPreset>('matched');
  const [pourRole, setPourRole] = useState<PourRoleMode>('hide');

  // Interactive Inspector controls
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(null);
  const [mapZoomed, setMapZoomed] = useState<boolean>(false);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<InspectorTab>('scope');
  const [showAdvancedRf, setShowAdvancedRf] = useState<boolean>(false);

  const signalPreset = useMemo(
    () => PCB_SIGNAL_PRESETS.find((p) => p.id === signalPresetId) ?? PCB_SIGNAL_PRESETS[1],
    [signalPresetId]
  );
  const subEpsR = MATERIALS[substrateId]?.epsR ?? 4.4;

  // 1. Scan all parallel trace pairs with Kirschning–Jansen coupled microstrip physics
  const hotspots = useMemo<CrosstalkHotspot[]>(() => {
    if (traceSegments.length < 2) return [];
    return scanPcbCrosstalkHotspots({
      segments: traceSegments,
      boardWidthMm: boardW,
      boardHeightMm: boardH,
      hMm: thicknessMm,
      epsR: subEpsR,
      riseTimeNs: signalPreset.riseTimeNs,
      freqGHz: signalPreset.freqHintGHz,
      maxResults: 8,
    });
  }, [traceSegments, boardW, boardH, thicknessMm, subEpsR, signalPreset]);

  // Auto-select top hotspot whenever hotspots update and current selection isn't present
  const selectedHotspot = useMemo<CrosstalkHotspot | null>(() => {
    if (hotspots.length === 0) return null;
    return hotspots.find((h) => h.id === selectedHotspotId) ?? hotspots[0];
  }, [hotspots, selectedHotspotId]);

  // 2. Real 1D Coupled-Transmission-Line Telegrapher FDTD Oscilloscope for the active hotspot!
  const tdSim = useMemo(() => {
    if (!selectedHotspot) return null;
    return simulateCoupledLineTimeDomain({
      wMm: selectedHotspot.wAvgMm,
      sMm: selectedHotspot.gapMm,
      hMm: thicknessMm,
      epsR: subEpsR,
      coupledLenMm: selectedHotspot.coupledLenMm,
      riseTimeNs: signalPreset.riseTimeNs,
      vddV,
      termination,
      metrics: selectedHotspot.metrics,
    });
  }, [selectedHotspot, thicknessMm, subEpsR, signalPreset.riseTimeNs, vddV, termination]);

  // 3. What-If 4-Layer (0.2 mm) comparison so users immediately see how much fixing stackup helps!
  const whatIf4L = useMemo(() => {
    if (!selectedHotspot || thicknessMm <= 0.35) return null;
    return simulateCoupledLineTimeDomain({
      wMm: selectedHotspot.wAvgMm,
      sMm: selectedHotspot.gapMm,
      hMm: 0.2,
      epsR: subEpsR,
      coupledLenMm: selectedHotspot.coupledLenMm,
      riseTimeNs: signalPreset.riseTimeNs,
      vddV,
      termination,
    });
  }, [selectedHotspot, thicknessMm, subEpsR, signalPreset.riseTimeNs, vddV, termination]);

  // 4. Exact 4-Port Modal Coupled-Line Frequency Sweep (100% consistent with Oscilloscope!)
  const freqSweep = useMemo(() => {
    if (!selectedHotspot) return null;
    return computeCoupledLineFreqSweep({
      wMm: selectedHotspot.wAvgMm,
      sMm: selectedHotspot.gapMm,
      hMm: thicknessMm,
      epsR: subEpsR,
      coupledLenMm: selectedHotspot.coupledLenMm,
      fMinGHz: 0.05,
      fMaxGHz: 3.0,
      numPoints: 100,
      metrics: selectedHotspot.metrics,
    });
  }, [selectedHotspot, thicknessMm, subEpsR]);

  // 5. Real 2D Cross-Section Electric Field Lines (Method of Images over GND y=0)
  const crossSection = useMemo(() => {
    if (!selectedHotspot) return null;
    return computeCrossSectionFields({
      wMm: selectedHotspot.wAvgMm,
      sMm: selectedHotspot.gapMm,
      hMm: thicknessMm,
    });
  }, [selectedHotspot, thicknessMm]);

  // Exact mV numbers for each hotspot in the left list (fast!)
  const hotspotPeakMvMap = useMemo(() => {
    const map = new Map<string, { nextMv: number; pct: number }>();
    for (const h of hotspots) {
      const mv = Number((Math.max(h.metrics.nextTdRatio, h.metrics.fextTdRatio) * vddV * 1000).toFixed(0));
      const pct = Number((Math.max(h.metrics.nextTdPct, h.metrics.fextTdPct)).toFixed(1));
      map.set(h.id, { nextMv: mv, pct });
    }
    return map;
  }, [hotspots, vddV]);

  // Real-time board-wide physical RMS Cross-Coupling Risk Heatmap (fixed 0 -> 200 mV scale so 2L -> 4L cools live!)
  const heatmapDataUrl = useMemo(() => {
    if (!showHeatmap || hotspots.length === 0 || boardW <= 0 || boardH <= 0 || typeof document === 'undefined') {
      return null;
    }
    const gw = 180;
    const gh = Math.max(64, Math.min(140, Math.round((boardH / boardW) * gw)));
    const canvas = document.createElement('canvas');
    canvas.width = gw;
    canvas.height = gh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Pre-bake 256-entry Inferno RGB LUT for <2 ms rendering
    const lutR = new Uint8Array(256);
    const lutG = new Uint8Array(256);
    const lutB = new Uint8Array(256);
    for (let k = 0; k < 256; k++) {
      const rgb = sampleColormapCss('inferno', k / 255, false).match(/\d+/g);
      lutR[k] = rgb ? Number(rgb[0]) : 0;
      lutG[k] = rgb ? Number(rgb[1]) : 0;
      lutB[k] = rgb ? Number(rgb[2]) : 0;
    }

    const boardMax = Math.max(boardW, boardH, 20);
    const kernels = hotspots.map((h) => {
      const peakMv = hotspotPeakMvMap.get(h.id)?.nextMv ?? 0;
      const strength = Math.min(1.25, peakMv / 175);
      const ax = 0.5 * (h.aggStart.x + h.vicNear.x);
      const ay = 0.5 * (h.aggStart.y + h.vicNear.y);
      const bx = 0.5 * (h.aggEnd.x + h.vicFar.x);
      const by = 0.5 * (h.aggEnd.y + h.vicFar.y);
      const abx = bx - ax;
      const aby = by - ay;
      const abLen2 = Math.max(1e-6, abx * abx + aby * aby);
      const sigCore = Math.max(0.58 * h.pitchMm, 0.72 * thicknessMm, 0.017 * boardMax);
      const sigHalo = Math.max(1.65 * thicknessMm, 1.25 * h.pitchMm, 0.042 * boardMax);
      return {
        ax,
        ay,
        abx,
        aby,
        abLen2,
        strength,
        inv2Core2: 1 / (2 * sigCore * sigCore),
        inv2Halo2: 1 / (2 * sigHalo * sigHalo),
      };
    });

    const img = ctx.createImageData(gw, gh);
    const data = img.data;
    for (let py = 0; py < gh; py++) {
      const yMm = ((py + 0.5) / gh) * boardH;
      for (let px = 0; px < gw; px++) {
        const xMm = ((px + 0.5) / gw) * boardW;
        let sumSq = 0;
        for (let k = 0; k < kernels.length; k++) {
          const ker = kernels[k];
          if (ker.strength <= 0.01) continue;
          const t = Math.max(0, Math.min(1, ((xMm - ker.ax) * ker.abx + (yMm - ker.ay) * ker.aby) / ker.abLen2));
          const cx = ker.ax + t * ker.abx;
          const cy = ker.ay + t * ker.aby;
          const d2 = (xMm - cx) * (xMm - cx) + (yMm - cy) * (yMm - cy);
          const contrib = ker.strength * (0.72 * Math.exp(-d2 * ker.inv2Core2) + 0.42 * Math.exp(-d2 * ker.inv2Halo2));
          sumSq += contrib * contrib;
        }
        const v = Math.min(1, Math.sqrt(sumSq));
        const off = (py * gw + px) * 4;
        if (v < 0.03) {
          data[off + 3] = 0;
        } else {
          const idx = Math.min(255, Math.round(v * 255));
          data[off] = lutR[idx];
          data[off + 1] = lutG[idx];
          data[off + 2] = lutB[idx];
          data[off + 3] = Math.min(235, Math.round(Math.pow(v, 0.65) * 238));
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  }, [showHeatmap, hotspots, hotspotPeakMvMap, boardW, boardH, thicknessMm]);

  const loadGerberText = (text: string, name: string) => {
    try {
      setErrorMsg(null);
      const parsed = parseGerberCopper(text);
      if (parsed.shapes.length === 0) {
        setErrorMsg(
          tr
            ? 'Bu Gerber dosyasında bakır iz veya pad bulunamadı. Lütfen bir bakır katmanı (.gtl / .gbl / .gbr) seçin.'
            : 'No copper traces or pads found in this Gerber file. Please select a copper layer (.gtl / .gbl / .gbr).'
        );
        return;
      }
      setSourceName(name);
      setSourceKind('gerber');
      setPreviewShapes(parsed.shapes);
      setTraceShapes(parsed.traceShapes);
      setPadShapes(parsed.padShapes);
      setPourShapes(parsed.pourShapes);
      setTraceSegments(parsed.traceSegments);
      setBoardW(parsed.boardWidthMm);
      setBoardH(parsed.boardHeightMm);
      setTraceCount(parsed.traceCount);
      setPadCount(parsed.padCount);
      setPourCount(parsed.pourCount);
      setMinTraceW(parsed.minTraceWidthMm);
      setPourRole(parsed.rawPourVertexCount >= 400 ? 'hide' : 'gnd_pec');
      setSelectedHotspotId(null);
      setMapZoomed(false);
      setActiveTab('scope');
    } catch {
      setErrorMsg(tr ? 'Gerber dosyası okunamadı.' : 'Failed to parse Gerber file.');
    }
  };

  const loadImageUrl = async (url: string, name: string, wMm: number, hMm: number, invert: boolean) => {
    try {
      setErrorMsg(null);
      const parsed = await parseCopperImageToShapes(url, wMm, hMm, invert);
      setSourceName(name);
      setSourceKind('image');
      setPreviewShapes(parsed.shapes);
      setTraceShapes([]);
      setPadShapes([]);
      setPourShapes([]);
      setTraceSegments([]);
      setBoardW(parsed.boardWidthMm);
      setBoardH(parsed.boardHeightMm);
      setTraceCount(parsed.shapes.length);
      setPadCount(0);
      setPourCount(0);
      setMinTraceW(0.5);
      setSelectedHotspotId(null);
      setMapZoomed(false);
    } catch {
      setErrorMsg(tr ? 'SVG/PNG dosyası okunamadı.' : 'Failed to load SVG/PNG file.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    const isGerber = /\.(gbr|gtl|gbl|g1|g2|g3|g4|pho|art|ger|cmp|sol|txt)$/.test(lower);
    if (isGerber) {
      const reader = new FileReader();
      reader.onload = () => loadGerberText(String(reader.result || ''), file.name);
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || '');
        void loadImageUrl(url, file.name, 60, 40, false);
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const handleExportReport = () => {
    if (!sourceName) return;
    const lines: string[] = [
      `# PCB Crosstalk Audit Report — ${sourceName}`,
      `- Board Size: ${boardW.toFixed(1)} x ${boardH.toFixed(1)} mm (${traceCount} traces, ${padCount} pads)`,
      `- Stackup: FR-4 (er = ${subEpsR}), h = ${thicknessMm} mm (${thicknessMm <= 0.4 ? '4-Layer' : '2-Layer'})`,
      `- Test Signal: ${signalPreset.labelEn} (Vdd = ${vddV} V, tr = ${signalPreset.riseTimeNs} ns, ${termination === 'matched' ? 'Matched' : 'CMOS Unterminated'})`,
      '',
      '| # | W (mm) | Gap S (mm) | Length Lc (mm) | 3W Rule | Z0e / Z0o (Ohm) | NEXT (mV / %) | FEXT (mV / %) |',
      '|---|--------|------------|----------------|---------|-----------------|---------------|---------------|',
    ];
    for (const h of hotspots) {
      const sim = simulateCoupledLineTimeDomain({
        wMm: h.wAvgMm,
        sMm: h.gapMm,
        hMm: thicknessMm,
        epsR: subEpsR,
        coupledLenMm: h.coupledLenMm,
        riseTimeNs: signalPreset.riseTimeNs,
        vddV,
        termination,
        metrics: h.metrics,
      });
      lines.push(
        `| #${h.rank} | ${h.wAvgMm} | ${h.gapMm} | ${h.coupledLenMm} | ${h.ratioDW}W (${h.violates3W ? 'FAIL <3W' : 'OK'}) | ${h.metrics.z0eOhm}/${h.metrics.z0oOhm} | ${sim.peakNextMv} mV (${sim.peakNextPct}%) | ${sim.peakFextMv} mV (${sim.peakFextPct}%) |`
      );
    }
    lines.push(
      '',
      '*Generated by EEENHUB EM Studio (Kirschning-Jansen Coupled Microstrip + 1D Telegrapher FDTD). Educational open-source tool — independently verify before fabrication.*'
    );
    downloadTextFile(`${sourceName.replace(/\.[^.]+$/, '')}-crosstalk-report.md`, lines.join('\n'));
  };

  const handleSendToWaveLab = (forceMode?: 'si_planar' | 'emc_radiation') => {
    if (previewShapes.length === 0) return;
    // Whenever a crosstalk hotspot is active, launch in true planar microstrip SI mode
    // and automatically zoom ROI if traces are fine so FDTD resolves both trace width & gap cleanly!
    const hasHotspot = Boolean(selectedHotspot);
    const needsFineRoi = hasHotspot && (mapZoomed || selectedHotspot!.gapMm < boardW / 80);
    const useZoomRoi = forceMode === 'si_planar' || (forceMode !== 'emc_radiation' && needsFineRoi);
    const mode: 'si_planar' | 'emc_radiation' =
      hasHotspot && forceMode !== 'emc_radiation' ? 'si_planar' : forceMode ?? 'emc_radiation';
    const roi: PcbRoiRect | null = useZoomRoi && selectedHotspot ? selectedHotspot.suggestedRoi : null;
    const targetHotspot = selectedHotspot ?? null;
    const est = estimatePcbGridResolution({
      activeWidthMm: roi ? roi.w : boardW,
      activeHeightMm: roi ? roi.h : boardH,
      analysisMode: mode,
      minTraceWidthMm: targetHotspot?.wAvgMm ?? minTraceW,
    });
    const scene = buildImportedPcbScene({
      title:
        useZoomRoi && targetHotspot
          ? `PCB Zoom #${targetHotspot.rank}: ${sourceName}`
          : `PCB: ${sourceName}${targetHotspot ? ` [P1/P2 #${targetHotspot.rank}]` : ''}`,
      copperShapes: previewShapes,
      traceShapes: sourceKind === 'gerber' ? traceShapes : undefined,
      padShapes: sourceKind === 'gerber' ? padShapes : undefined,
      pourShapes: sourceKind === 'gerber' ? pourShapes : undefined,
      pourRole,
      boardWidthMm: boardW,
      boardHeightMm: boardH,
      roi,
      selectedHotspot: targetHotspot,
      substrateId,
      thicknessMm,
      freqGHz: mode === 'emc_radiation' ? 2.45 : Math.max(1.5, signalPreset.freqHintGHz),
      analysisMode: mode,
    });
    const pcbMeta: PcbCrosstalkSceneMeta = {
      fileName: sourceName,
      boardWidthMm: boardW,
      boardHeightMm: boardH,
      roi,
      dxMm: est.dxMm,
      cellsPerTrace: est.cellsPerTrace,
      isCrosstalkResolved: est.isCrosstalkResolved,
      thicknessMm,
      epsR: subEpsR,
      riseTimeNs: signalPreset.riseTimeNs,
      hotspot: targetHotspot,
    };
    onImportScene({ ...scene, pcbMeta });
    onClose();
  };

  // Compute SVG viewBox for Board Map (either full board OR zoomed cleanly into the selected pair!)
  const mapViewBox = useMemo(() => {
    if (mapZoomed && selectedHotspot) {
      const r = selectedHotspot.suggestedRoi;
      const pad = 1.5;
      const vx = Math.max(0, r.x - pad);
      const vy = Math.max(0, r.y - pad);
      const vw = Math.min(boardW - vx, r.w + pad * 2);
      const vh = Math.min(boardH - vy, r.h + pad * 2);
      return { x: vx, y: vy, w: Math.max(6, vw), h: Math.max(6, vh) };
    }
    return { x: -boardW * 0.03, y: -boardH * 0.03, w: boardW * 1.06, h: boardH * 1.06 };
  }, [mapZoomed, selectedHotspot, boardW, boardH]);

  // Plain-language verdict severity based on real FDTD mV peak + 3W rule
  const verdict = useMemo(() => {
    if (!selectedHotspot || !tdSim) return null;
    const peakMv = Math.max(tdSim.peakNextMv, tdSim.peakFextMv);
    const peakPct = Math.max(tdSim.peakNextPct, tdSim.peakFextPct);
    const level: 'safe' | 'warn' | 'danger' =
      peakPct >= 8 || (selectedHotspot.violates3W && peakPct >= 3)
        ? 'danger'
        : peakPct >= 3 || selectedHotspot.violates3W
        ? 'warn'
        : 'safe';
    return { peakMv, peakPct, level };
  }, [selectedHotspot, tdSim]);

  if (!isOpen) return null;

  // Visible shapes in preview
  const previewPours = pourRole === 'hide' ? [] : pourShapes;
  const hasLoadedBoard = previewShapes.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3">
      <div
        className={`w-full max-w-[1100px] max-h-[94vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        {/* 1. CLEAN HEADER */}
        <div
          className={`flex items-center justify-between px-4 py-2.5 border-b shrink-0 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <CircuitBoard className="w-5 h-5 text-teal-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold truncate">
                  {tr ? 'PCB Crosstalk (Parazit) İnceleyici' : 'PCB Crosstalk Inspector'}
                </h2>
                {hasLoadedBoard && (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 rounded border truncate max-w-[240px] ${
                        isLight
                          ? 'bg-teal-50 border-teal-200 text-teal-800'
                          : 'bg-teal-950/50 border-teal-800 text-teal-300'
                      }`}
                    >
                      {sourceName}
                    </span>
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 rounded border shrink-0 font-semibold ${
                        isLight
                          ? 'bg-slate-100 border-slate-300 text-slate-800'
                          : 'bg-slate-800 border-slate-700 text-slate-200'
                      }`}
                    >
                      {boardW.toFixed(1)}×{boardH.toFixed(1)} mm
                    </span>
                  </div>
                )}
              </div>
              <p className="text-[11px] opacity-70 truncate">
                {tr
                  ? 'Gerber dosyanızı yükleyin — paralel izler arasındaki paraziti (mV) osiloskop ve 2B kesit üzerinde net görün.'
                  : 'Upload your KiCad/EasyEDA Gerber — see exact inter-trace noise (mV) on a live oscilloscope and 2D cross-section.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".gbr,.gtl,.gbl,.g1,.g2,.g3,.g4,.pho,.art,.ger,.cmp,.sol,.svg,.png,.jpg,.jpeg"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-white flex items-center gap-1.5 cursor-pointer shadow-sm transition"
            >
              <Upload className="w-3.5 h-3.5" />
              {hasLoadedBoard
                ? tr
                  ? 'Başka Gerber Yükle'
                  : 'Load Another Gerber'
                : tr
                ? 'Gerber / SVG Yükle'
                : 'Upload Gerber / SVG'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-500/20 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2. EMPTY STATE (BEFORE LOADING A PCB) */}
        {!hasLoadedBoard ? (
          <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center gap-5">
            <div
              onClick={() => fileInputRef.current?.click()}
              className={`w-full max-w-xl p-8 rounded-2xl border-2 border-dashed flex flex-col items-center text-center gap-3 cursor-pointer transition ${
                isLight
                  ? 'border-teal-300 bg-teal-50/40 hover:bg-teal-50'
                  : 'border-teal-700/70 bg-teal-950/20 hover:bg-teal-950/35'
              }`}
            >
              <FileUp className="w-10 h-10 text-teal-400" />
              <div>
                <div className="text-base font-bold">
                  {tr ? 'PCB Gerber Dosyanızı Buraya Yükleyin' : 'Upload Your PCB Gerber File'}
                </div>
                <p className="text-xs opacity-75 mt-1 max-w-md">
                  {tr
                    ? 'KiCad / EasyEDA bakır katmanı (.gtl, .gbl, .gbr) veya SVG/PNG maskesi. Tarayıcınızda yerel çalışır, dosyanız hiçbir sunucuya gönderilmez.'
                    : 'KiCad / EasyEDA copper layer (.gtl, .gbl, .gbr) or SVG/PNG mask. Runs 100% locally in your browser — nothing leaves your computer.'}
                </p>
              </div>
              <span className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-bold shadow">
                {tr ? 'Dosya Seç (.gbl / .gtl / .gbr)' : 'Choose File (.gbl / .gtl / .gbr)'}
              </span>
            </div>

            {errorMsg && (
              <div className="px-4 py-2 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-400 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="w-full max-w-xl">
              <div className="text-[11px] font-bold uppercase tracking-wider opacity-60 mb-2 text-center">
                {tr ? 'Veya Tek Tıkla Hazır Örnekle Başlayın' : 'Or Start Instantly With a Built-In Example'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => loadGerberText(SAMPLE_KICAD_MCU_BOARD_GERBER, 'demo_mcu_spi_usb.gtl')}
                  className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 hover:border-teal-400'
                      : 'bg-slate-900 border-slate-800 hover:border-teal-500/60'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs text-amber-400">
                    <Sparkles className="w-4 h-4" />
                    {tr ? 'Örnek: MCU + SPI / USB / I2C Kartı' : 'Demo: MCU + SPI / USB / I2C Board'}
                  </div>
                  <p className="text-[11px] opacity-75 mt-1">
                    {tr
                      ? 'Gerçek çoklu-bus kartta RMS crosstalk ısı haritasını, mV osiloskopu ve 2 katman → 4 katman soğumasını görün.'
                      : 'Inspect a full multi-bus PCB with live RMS crosstalk heatmap, mV oscilloscope & 2-layer vs 4-layer drop.'}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => loadGerberText(SAMPLE_KICAD_PCB_ANTENNA_GERBER, 'sample_2g4_ifa_antenna.gtl')}
                  className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 hover:border-sky-400'
                      : 'bg-slate-900 border-slate-800 hover:border-sky-500/60'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs text-sky-400">
                    <Radio className="w-4 h-4" />
                    {tr ? 'Örnek: 2.4 GHz PCB Anten (IFA)' : 'Demo: 2.4 GHz PCB Antenna (IFA)'}
                  </div>
                  <p className="text-[11px] opacity-75 mt-1">
                    {tr
                      ? '2.4 GHz RF anten kartını yükleyip 2B Dalga Laboratuvarında ışıma desenini inceleyin.'
                      : 'Load a 2.4 GHz PCB antenna and send it to the 2D EM Wave Lab to inspect radiation.'}
                  </p>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* 3. LOADED BOARD — SIMPLE 3-STEP CONTROLS + 2-COLUMN INSPECTOR */
          <>
            {/* SIMPLE 3-CONTROL BAR */}
            <div
              className={`px-4 py-2 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${
                isLight ? 'bg-slate-50/80 border-slate-200' : 'bg-slate-900/70 border-slate-800'
              }`}
            >
              {/* Control 1: 2-Layer vs 4-Layer */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold opacity-75 flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-teal-400" />
                  {tr ? '1. Kart Katmanı:' : '1. Stackup:'}
                  <InfoTip
                    theme={theme}
                    title={tr ? 'Neden Katman Kalınlığı Önemli?' : 'Why Does Layer Thickness Matter?'}
                    text={
                      tr
                        ? 'Sinyal izi ile altındaki GND düzlemi arasındaki FR-4 kalınlığıdır. 2 katmanda (1.6 mm) GND çok uzakta olduğu için elektrik alan yan izlere sızar. 4 katmanda (0.2 mm) GND hemen alttadır ve paraziti %80-95 oranında keser.'
                        : 'Distance from copper trace to the reference GND plane. On 2-layer boards (1.6 mm), GND is far away so electric fields leak sideways into neighbor traces. On 4-layer boards (0.2 mm), GND captures the field and cuts crosstalk by 80-95%.'
                    }
                  />
                </span>
                <div className="inline-flex rounded-lg border overflow-hidden border-slate-700/70">
                  <button
                    type="button"
                    onClick={() => setThicknessMm(1.6)}
                    className={`px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition ${
                      thicknessMm > 0.5
                        ? 'bg-teal-600 text-white'
                        : isLight
                        ? 'bg-white text-slate-700 hover:bg-slate-100'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {tr ? '2-Katman (1.6 mm)' : '2-Layer (1.6 mm)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setThicknessMm(0.2)}
                    className={`px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition ${
                      thicknessMm <= 0.5
                        ? 'bg-emerald-600 text-white'
                        : isLight
                        ? 'bg-white text-slate-700 hover:bg-slate-100'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {tr ? '4-Katman (0.2 mm)' : '4-Layer (0.2 mm)'}
                  </button>
                </div>
              </div>

              {/* Control 2: Signal Speed Preset + Voltage */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold opacity-75 flex items-center gap-1">
                  <Activity className="w-3.5 h-3.5 text-amber-400" />
                  {tr ? '2. Sinyal Tipi:' : '2. Signal Type:'}
                  <InfoTip
                    theme={theme}
                    title={tr ? 'Sinyal Hızı ve Parazit İlişkisi' : 'Signal Speed & Crosstalk'}
                    text={
                      tr
                        ? 'Bir dijital sinyalin 0V → 3.3V geçişi ne kadar ani (kısa tr) olursa, yan izlere o kadar yüksek parazit sıçrar. I2C/UART yavaştır (az parazit); hızlı SPI/Clock/USB çok daha fazla parazit üretir.'
                        : 'The faster a digital signal switches from 0 V to 3.3 V (shorter rise time tr), the stronger the noise coupled onto neighboring traces. Slow I2C/UART rarely causes crosstalk; fast SPI/Clock/USB does.'
                    }
                  />
                </span>
                <div className="inline-flex rounded-lg border overflow-hidden border-slate-700/70">
                  {PCB_SIGNAL_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSignalPresetId(p.id)}
                      className={`px-2 py-1 text-[11px] font-semibold cursor-pointer transition ${
                        signalPresetId === p.id
                          ? 'bg-amber-600 text-white'
                          : isLight
                          ? 'bg-white text-slate-700 hover:bg-slate-100'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {tr ? p.labelTr : p.labelEn}
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Logic voltage"
                  value={vddV}
                  onChange={(e) => setVddV(Number(e.target.value))}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-semibold cursor-pointer ${
                    isLight
                      ? 'bg-white border-slate-300 text-slate-800'
                      : 'bg-slate-900 border-slate-700 text-slate-200'
                  }`}
                >
                  <option value={1.8}>1.8 V</option>
                  <option value={3.3}>3.3 V</option>
                  <option value={5.0}>5.0 V</option>
                </select>
              </div>

              {/* Control 3: Copper Pour Visibility (only if board has pours) */}
              {pourCount > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPourRole((r) => (r === 'hide' ? 'gnd_pec' : 'hide'))}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                      pourRole === 'hide'
                        ? isLight
                          ? 'bg-white border-slate-300 text-slate-700'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                        : 'bg-sky-600 border-sky-500 text-white'
                    }`}
                  >
                    {pourRole === 'hide'
                      ? tr
                        ? 'GND Dolgusu: Gizli'
                        : 'GND Pour: Hidden'
                      : tr
                      ? 'GND Dolgusu: Görünür'
                      : 'GND Pour: Visible'}
                  </button>
                  <InfoTip
                    theme={theme}
                    title={tr ? 'Bakır Dolgu (Copper Pour)' : 'Copper Pour (GND Fill)'}
                    text={
                      tr
                        ? 'Kartınızdaki geniş GND bakır dökümünü önizlemede gizleyip ince sinyal izlerini net görmenizi sağlar.'
                        : 'Hides the large GND copper fill in the preview so individual thin signal traces are easy to inspect.'
                    }
                  />
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="mx-4 mt-2 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-400 text-xs flex items-center gap-2 shrink-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* MAIN 2-COLUMN BODY */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* LEFT COLUMN (5 cols): BOARD RISK MAP + SIMPLE HOTSPOT LIST */}
              <div className="md:col-span-5 flex flex-col gap-3">
                {/* Board Map Card */}
                <div
                  className={`rounded-xl border overflow-hidden flex flex-col ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
                  }`}
                >
                  <div className="px-3 py-2 border-b border-slate-800/40 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <span>{tr ? 'Kart Risk Haritası' : 'PCB Risk Map'}</span>
                      <InfoTip
                        theme={theme}
                        title={tr ? 'Kart Haritası Nasıl Okunur?' : 'How to Read the Board Map'}
                        text={
                          tr
                            ? 'Kartınız gerçek milimetre ölçeğinde çizilir. Birbirine paralel ve yakın izler risk rengiyle (Kırmızı/Sarı/Yeşil) vurgulanır. İncelemek istediğiniz çifte tıklamanız yeterli — P1/P2 portları otomatik yerleşir, elle taşımanız gerekmez.'
                            : 'Your board is rendered at true physical mm scale. Parallel trace pairs are highlighted by risk color (Red/Amber/Green). Simply click any pair to inspect it — ports are placed automatically, nothing to drag.'
                        }
                      />
                    </div>
                    {selectedHotspot && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowHeatmap((v) => !v)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition ${
                            showHeatmap
                              ? 'bg-amber-600/90 border-amber-500 text-white'
                              : isLight
                              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                              : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                          }`}
                          title={
                            tr
                              ? 'Tüm kart genelinde sabit 0–200 mV ölçekli RMS kuplaj ısı haritasını aç/kapat'
                              : 'Toggle board-wide RMS coupling heatmap (fixed 0–200 mV scale so 2L → 4L cooling is visible)'
                          }
                        >
                          <Flame className="w-3 h-3" />
                          {tr ? 'RMS Isı Haritası' : 'RMS Heatmap'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMapZoomed((z) => !z)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition ${
                            mapZoomed
                              ? 'bg-teal-600 border-teal-500 text-white'
                              : isLight
                              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                              : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {mapZoomed ? <ZoomOut className="w-3 h-3" /> : <ZoomIn className="w-3 h-3" />}
                          {mapZoomed
                            ? tr
                              ? 'Tüm Kart'
                              : 'Full Board'
                            : tr
                            ? 'Çifte Yakınlaş'
                            : 'Zoom Pair'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive SVG Board Map */}
                  <div className="relative bg-[#07111a] h-[270px] w-full flex items-center justify-center p-2">
                    <svg
                      viewBox={`${mapViewBox.x} ${mapViewBox.y} ${mapViewBox.w} ${mapViewBox.h}`}
                      className="w-full h-full select-none"
                      preserveAspectRatio="xMidYMid meet"
                    >
                      {/* Board substrate silhouette */}
                      <rect
                        x={0}
                        y={0}
                        width={boardW}
                        height={boardH}
                        fill="#0c261f"
                        stroke="#1f5a4a"
                        strokeWidth={Math.max(0.25, mapViewBox.w * 0.004)}
                      />

                      {/* Optional copper pours (exact even-odd keyhole fill!) */}
                      {previewPours.map((s) =>
                        s.type === 'polygon' && s.points ? (
                          <polygon
                            key={s.id}
                            points={s.points.map((p) => `${p.x},${p.y}`).join(' ')}
                            fill="rgba(56, 189, 248, 0.16)"
                            fillRule="evenodd"
                            stroke="rgba(56, 189, 248, 0.35)"
                            strokeWidth={Math.max(0.08, mapViewBox.w * 0.0015)}
                          />
                        ) : null
                      )}

                      {/* All copper traces & pads (subtle gold so hotspots pop!) */}
                      {sourceKind === 'gerber' ? (
                        <>
                          {padShapes.map((s) => {
                            if (s.type === 'circle') {
                              return (
                                <circle
                                  key={s.id}
                                  cx={s.cx}
                                  cy={s.cy}
                                  r={s.r}
                                  fill="rgba(251, 191, 36, 0.32)"
                                />
                              );
                            }
                            if (s.type === 'rect') {
                              return (
                                <rect
                                  key={s.id}
                                  x={s.x}
                                  y={s.y}
                                  width={s.w}
                                  height={s.h}
                                  fill="rgba(251, 191, 36, 0.32)"
                                />
                              );
                            }
                            return null;
                          })}
                          {traceShapes.map((s) =>
                            s.type === 'polygon' && s.points ? (
                              <polygon
                                key={s.id}
                                points={s.points.map((p) => `${p.x},${p.y}`).join(' ')}
                                fill="rgba(251, 191, 36, 0.58)"
                              />
                            ) : s.type === 'rect' ? (
                              <rect
                                key={s.id}
                                x={s.x}
                                y={s.y}
                                width={s.w}
                                height={s.h}
                                fill="rgba(251, 191, 36, 0.58)"
                              />
                            ) : null
                          )}
                        </>
                      ) : (
                        previewShapes.map((s) =>
                          s.type === 'rect' ? (
                            <rect
                              key={s.id}
                              x={s.x}
                              y={s.y}
                              width={s.w}
                              height={s.h}
                              fill="rgba(251, 191, 36, 0.65)"
                            />
                          ) : null
                        )
                      )}

                      {/* Board-Wide Glowing RMS Cross-Coupling Heatmap Overlay (fixed 0..200 mV scale) */}
                      {showHeatmap && heatmapDataUrl && (
                        <image
                          x={0}
                          y={0}
                          width={boardW}
                          height={boardH}
                          href={heatmapDataUrl}
                          preserveAspectRatio="none"
                          style={{ mixBlendMode: 'screen', pointerEvents: 'none' }}
                        />
                      )}

                      {/* All Hotspots highlighted by Risk Color (clickable!) */}
                      {hotspots.map((h) => {
                        const isSel = selectedHotspot?.id === h.id;
                        const riskColor =
                          h.severity === 'critical'
                            ? '#f43f5e'
                            : h.severity === 'warning'
                            ? '#f59e0b'
                            : '#10b981';
                        const sw = Math.max(h.wAvgMm * 1.4, mapViewBox.w * 0.008);
                        return (
                          <g
                            key={h.id}
                            className="cursor-pointer"
                            onClick={() => setSelectedHotspotId(h.id)}
                          >
                            {/* Halo ring on full board so user can spot & click it easily */}
                            {!mapZoomed && (
                              <circle
                                cx={h.centerX}
                                cy={h.centerY}
                                r={Math.max(2.6, mapViewBox.w * 0.032)}
                                fill={isSel ? 'rgba(244,63,94,0.22)' : 'rgba(255,255,255,0.06)'}
                                stroke={isSel ? '#ffffff' : riskColor}
                                strokeWidth={Math.max(0.35, mapViewBox.w * (isSel ? 0.007 : 0.004))}
                              />
                            )}

                            {/* Aggressor trace (RED) */}
                            <line
                              x1={h.aggStart.x}
                              y1={h.aggStart.y}
                              x2={h.aggEnd.x}
                              y2={h.aggEnd.y}
                              stroke={isSel ? '#fb7185' : riskColor}
                              strokeWidth={isSel ? sw * 1.35 : sw}
                              strokeLinecap="round"
                            />
                            {/* Victim trace (CYAN) */}
                            <line
                              x1={h.vicNear.x}
                              y1={h.vicNear.y}
                              x2={h.vicFar.x}
                              y2={h.vicFar.y}
                              stroke={isSel ? '#38bdf8' : riskColor}
                              strokeWidth={isSel ? sw * 1.35 : sw}
                              strokeLinecap="round"
                            />

                            {/* Clear rank pill */}
                            {!mapZoomed && (
                              <text
                                x={h.centerX}
                                y={h.centerY - Math.max(3.2, mapViewBox.w * 0.038)}
                                textAnchor="middle"
                                fill="#ffffff"
                                fontSize={Math.max(2.6, mapViewBox.w * 0.032)}
                                fontWeight="bold"
                              >
                                #{h.rank}
                              </text>
                            )}
                          </g>
                        );
                      })}

                      {/* Clear Human Labels when Zoomed into Selected Pair */}
                      {mapZoomed && selectedHotspot && (
                        <g>
                          <circle
                            cx={selectedHotspot.aggStart.x}
                            cy={selectedHotspot.aggStart.y}
                            r={Math.max(0.35, mapViewBox.w * 0.02)}
                            fill="#f43f5e"
                            stroke="#fff"
                            strokeWidth={Math.max(0.08, mapViewBox.w * 0.005)}
                          />
                          <circle
                            cx={selectedHotspot.vicNear.x}
                            cy={selectedHotspot.vicNear.y}
                            r={Math.max(0.35, mapViewBox.w * 0.02)}
                            fill="#38bdf8"
                            stroke="#fff"
                            strokeWidth={Math.max(0.08, mapViewBox.w * 0.005)}
                          />
                        </g>
                      )}
                    </svg>

                    {/* Clean corner legend + RMS Heatmap Colorbar */}
                    <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between gap-2 text-[10px] font-medium text-slate-200 bg-slate-950/85 px-2 py-1 rounded border border-slate-800/80 pointer-events-none">
                      <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1">
                          <span className="w-2.5 h-1 rounded bg-rose-400 inline-block" />
                          {tr ? 'Verici' : 'Aggressor'}
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="w-2.5 h-1 rounded bg-sky-400 inline-block" />
                          {tr ? 'Komşu' : 'Victim'}
                        </span>
                      </div>
                      {showHeatmap && hotspots.length > 0 ? (
                        <div className="flex items-center gap-1.5 font-mono text-[9.5px]">
                          <span className="opacity-70">0 mV</span>
                          <span
                            className="w-16 h-2 rounded-sm inline-block border border-white/15"
                            style={{ background: colormapGradientCss('inferno', false) }}
                          />
                          <span className="text-amber-300 font-bold">200+ mV</span>
                        </div>
                      ) : (
                        <span className="font-mono opacity-75">
                          {traceCount} {tr ? 'iz' : 'traces'} · {padCount} pad
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Simple Ranked Hotspots List */}
                <div
                  className={`rounded-xl border p-2.5 flex-1 flex flex-col gap-1.5 ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-bold flex items-center gap-1">
                      {tr
                        ? `En Riskli Paralel Hat Çiftleri (${hotspots.length})`
                        : `Top Parallel Trace Pairs (${hotspots.length})`}
                      <InfoTip
                        theme={theme}
                        title={tr ? '3W Kuralı Nedir?' : 'What is the 3W Rule?'}
                        text={
                          tr
                            ? 'İki paralel bakır iz arasındaki merkez-merkez mesafe, iz genişliğinin en az 3 katı (≥3W) olmalıdır. 3W altındaki izler yüksek crosstalk riski taşır.'
                            : 'Center-to-center spacing between parallel traces should be at least 3× the trace width (≥3W). Closer pairs have higher crosstalk risk.'
                        }
                      />
                    </span>
                    <span className="text-[10px] opacity-65">
                      {tr ? 'İncelemek için tıklayın' : 'Click a pair to inspect'}
                    </span>
                  </div>

                  {hotspots.length === 0 ? (
                    <div className="p-4 text-center text-xs opacity-70">
                      {sourceKind === 'image'
                        ? tr
                          ? 'SVG/PNG görsellerde iz çifti taraması yapılmaz — 2B Dalga Laboratuvarına göndererek anten/ışıma inceleyebilirsiniz.'
                          : 'Image/SVG imports skip trace-pair scanning — send to the 2D Wave Lab for antenna/EMC analysis.'
                        : tr
                        ? 'Bu katmanda uzun paralel iz çifti bulunmadı — crosstalk riski çok düşük!'
                        : 'No closely spaced parallel trace pairs detected on this layer — crosstalk risk is very low!'}
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-[225px] overflow-y-auto pr-0.5">
                      {hotspots.map((h) => {
                        const isSel = selectedHotspot?.id === h.id;
                        const estNoise = hotspotPeakMvMap.get(h.id);
                        const dotCls =
                          h.severity === 'critical'
                            ? 'bg-rose-500'
                            : h.severity === 'warning'
                            ? 'bg-amber-400'
                            : 'bg-emerald-400';
                        return (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => setSelectedHotspotId(h.id)}
                            className={`w-full text-left px-2.5 py-2 rounded-lg border transition cursor-pointer flex items-center justify-between gap-2 ${
                              isSel
                                ? isLight
                                  ? 'bg-teal-50 border-teal-500 ring-1 ring-teal-400'
                                  : 'bg-teal-950/60 border-teal-500 ring-1 ring-teal-500/40'
                                : isLight
                                ? 'bg-white border-slate-200 hover:border-slate-300'
                                : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotCls}`} />
                              <div className="min-w-0">
                                <div className="text-xs font-bold flex items-center gap-1.5">
                                  <span>#{h.rank}</span>
                                  <span className="font-mono text-rose-400">
                                    ~{estNoise?.nextMv ?? 0} mV
                                  </span>
                                  <span className="text-[10px] font-normal opacity-65">
                                    ({estNoise?.pct ?? 0}%)
                                  </span>
                                </div>
                                <div className="text-[10px] opacity-70 truncate">
                                  {tr
                                    ? `Aralık: ${h.gapMm} mm · Yan yana: ${h.coupledLenMm} mm`
                                    : `Gap: ${h.gapMm} mm · Parallel: ${h.coupledLenMm} mm`}
                                </div>
                              </div>
                            </div>

                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                h.violates3W
                                  ? 'bg-rose-500/20 text-rose-400'
                                  : 'bg-emerald-500/15 text-emerald-400'
                              }`}
                            >
                              {h.violates3W
                                ? `${h.ratioDW}W (<3W!)`
                                : `${h.ratioDW}W ✓`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT COLUMN (7 cols): PLAIN VERDICT + 3 VISUAL TABS + COLLAPSIBLE ADVANCED */}
              <div className="md:col-span-7 flex flex-col gap-3">
                {selectedHotspot && tdSim && verdict ? (
                  <>
                    {/* CARD 1: PLAIN-LANGUAGE TRAFFIC-LIGHT VERDICT + WHAT-IF FIX */}
                    <div
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        verdict.level === 'danger'
                          ? isLight
                            ? 'bg-rose-50 border-rose-300'
                            : 'bg-rose-950/30 border-rose-700/70'
                          : verdict.level === 'warn'
                          ? isLight
                            ? 'bg-amber-50 border-amber-300'
                            : 'bg-amber-950/25 border-amber-700/60'
                          : isLight
                          ? 'bg-emerald-50 border-emerald-300'
                          : 'bg-emerald-950/25 border-emerald-700/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          {verdict.level === 'safe' ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle
                              className={`w-5 h-5 shrink-0 mt-0.5 ${
                                verdict.level === 'danger' ? 'text-rose-400' : 'text-amber-400'
                              }`}
                            />
                          )}
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-extrabold uppercase tracking-wide">
                                {verdict.level === 'danger'
                                  ? tr
                                    ? `Nokta #${selectedHotspot.rank}: RİSKLİ CROSSTALK`
                                    : `Pair #${selectedHotspot.rank}: HIGH CROSSTALK RISK`
                                  : verdict.level === 'warn'
                                  ? tr
                                    ? `Nokta #${selectedHotspot.rank}: DİKKAT (${selectedHotspot.violates3W ? '3W İhlali' : 'Orta Parazit'})`
                                    : `Pair #${selectedHotspot.rank}: CAUTION (${selectedHotspot.violates3W ? '3W Violation' : 'Moderate Noise'})`
                                  : tr
                                  ? `Nokta #${selectedHotspot.rank}: GÜVENLİ SEVİYE`
                                  : `Pair #${selectedHotspot.rank}: SAFE LEVEL`}
                              </span>
                              <span className="text-[11px] font-mono opacity-75">
                                (W={selectedHotspot.wAvgMm} mm, S={selectedHotspot.gapMm} mm, L={selectedHotspot.coupledLenMm} mm)
                              </span>
                            </div>
                            <p className="text-xs mt-1 leading-relaxed">
                              {tr ? (
                                <>
                                  Aktif hattan <strong>{vddV} V</strong> ({signalPreset.labelTr}) sinyali geçerken,
                                  yanındaki komşu hatta en fazla{' '}
                                  <strong className="text-rose-400 font-mono">
                                    {verdict.peakMv.toFixed(0)} mV (%{verdict.peakPct.toFixed(1)})
                                  </strong>{' '}
                                  parazit voltajı biniyor.
                                </>
                              ) : (
                                <>
                                  When a <strong>{vddV} V</strong> ({signalPreset.labelEn}) signal switches on the
                                  active trace, up to{' '}
                                  <strong className="text-rose-400 font-mono">
                                    {verdict.peakMv.toFixed(0)} mV ({verdict.peakPct.toFixed(1)}%)
                                  </strong>{' '}
                                  of crosstalk noise couples onto the neighbor trace.
                                </>
                              )}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Instant 1-Click What-If Solution Hint */}
                      {whatIf4L && (
                        <div
                          className={`pt-2 border-t flex items-center justify-between gap-2 flex-wrap text-[11px] ${
                            isLight ? 'border-slate-200/80' : 'border-white/10'
                          }`}
                        >
                          <span>
                            💡{' '}
                            {tr ? (
                              <>
                                <strong>Çözüm Önerisi:</strong> 4-Katman PCB'ye (0.2 mm) geçilirse parazit{' '}
                                <strong className="font-mono">{verdict.peakMv.toFixed(0)} mV</strong> →{' '}
                                <strong className="text-emerald-400 font-mono">
                                  {Math.max(whatIf4L.peakNextMv, whatIf4L.peakFextMv).toFixed(0)} mV
                                </strong>{' '}
                                seviyesine düşer!
                              </>
                            ) : (
                              <>
                                <strong>Quick Fix:</strong> Switching to a 4-Layer board (0.2 mm) drops this noise from{' '}
                                <strong className="font-mono">{verdict.peakMv.toFixed(0)} mV</strong> down to{' '}
                                <strong className="text-emerald-400 font-mono">
                                  {Math.max(whatIf4L.peakNextMv, whatIf4L.peakFextMv).toFixed(0)} mV
                                </strong>!
                              </>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => setThicknessMm(0.2)}
                            className="px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] cursor-pointer transition"
                          >
                            {tr ? '4-Katmanı Dene →' : 'Try 4-Layer →'}
                          </button>
                        </div>
                      )}
                      {!whatIf4L && selectedHotspot.violates3W && (
                        <div
                          className={`pt-2 border-t text-[11px] opacity-90 ${
                            isLight ? 'border-slate-200/80' : 'border-white/10'
                          }`}
                        >
                          💡{' '}
                          {tr
                            ? `Bu iki iz arası (${selectedHotspot.gapMm} mm) 3W kuralının altında. İzler arasına en az ${(selectedHotspot.wAvgMm * 2).toFixed(2)} mm boşluk bırakırsanız parazit yarıdan fazla azalır.`
                            : `Gap (${selectedHotspot.gapMm} mm) is below the 3W rule. Widening the edge-to-edge gap to ≥${(selectedHotspot.wAvgMm * 2).toFixed(2)} mm cuts crosstalk by >50%.`}
                        </div>
                      )}
                    </div>

                    {/* CARD 2: 3-TAB VISUAL ANALYSIS (OSCILLOSCOPE / 2D CROSS-SECTION / FREQUENCY) */}
                    <div
                      className={`rounded-xl border overflow-hidden flex flex-col ${
                        isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
                      }`}
                    >
                      {/* Tab Header */}
                      <div
                        className={`px-3 py-2 border-b flex items-center justify-between gap-2 flex-wrap ${
                          isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
                        }`}
                      >
                        <div className="inline-flex rounded-lg border border-slate-700/60 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setActiveTab('scope')}
                            className={`px-2.5 py-1 text-[11px] font-bold cursor-pointer transition ${
                              activeTab === 'scope'
                                ? 'bg-sky-600 text-white'
                                : isLight
                                ? 'bg-white text-slate-700 hover:bg-slate-100'
                                : 'bg-slate-950 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {tr ? '📈 Osiloskop (mV)' : '📈 Oscilloscope (mV)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('xsection')}
                            className={`px-2.5 py-1 text-[11px] font-bold cursor-pointer transition ${
                              activeTab === 'xsection'
                                ? 'bg-sky-600 text-white'
                                : isLight
                                ? 'bg-white text-slate-700 hover:bg-slate-100'
                                : 'bg-slate-950 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {tr ? '🧱 2B Kesit (Neden Oluyor?)' : '🧱 2D Cross-Section (Why?)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('freq')}
                            className={`px-2.5 py-1 text-[11px] font-bold cursor-pointer transition ${
                              activeTab === 'freq'
                                ? 'bg-sky-600 text-white'
                                : isLight
                                ? 'bg-white text-slate-700 hover:bg-slate-100'
                                : 'bg-slate-950 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {tr ? '📊 Frekans (dB)' : '📊 Frequency (dB)'}
                          </button>
                        </div>

                        {activeTab === 'scope' && (
                          <div className="flex items-center gap-1">
                            <div className="inline-flex rounded border border-slate-700/60 overflow-hidden text-[10px]">
                              <button
                                type="button"
                                onClick={() => setTermination('matched')}
                                className={`px-2 py-0.5 font-semibold cursor-pointer ${
                                  termination === 'matched'
                                    ? 'bg-teal-600 text-white'
                                    : isLight
                                    ? 'bg-white text-slate-600'
                                    : 'bg-slate-950 text-slate-400'
                                }`}
                              >
                                {tr ? 'Uyumlu Hat (Z₀)' : 'Matched (Z₀)'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setTermination('cmos')}
                                className={`px-2 py-0.5 font-semibold cursor-pointer ${
                                  termination === 'cmos'
                                    ? 'bg-amber-600 text-white'
                                    : isLight
                                    ? 'bg-white text-slate-600'
                                    : 'bg-slate-950 text-slate-400'
                                }`}
                              >
                                {tr ? 'CMOS Açık Uç' : 'CMOS High-Z'}
                              </button>
                            </div>
                            <InfoTip
                              theme={theme}
                              title={tr ? 'Hat Sonlandırması (Termination)' : 'Line Termination'}
                              text={
                                tr
                                  ? 'Uyumlu Hat (Z₀): Yansımasız saf crosstalk darbesini gösterir. CMOS Açık Uç: Gerçek mikrodenetleyici pinlerindeki gibi yüksek empedanslı (10 kΩ) alıcı uçtaki yansımaları ve çınlamayı gösterir.'
                                  : 'Matched (Z₀): Shows pure reflection-free crosstalk. CMOS High-Z: Models a real 33 Ω MCU driver feeding a 10 kΩ CMOS input pin, including real ringing and reflections.'
                              }
                            />
                          </div>
                        )}
                      </div>

                      {/* TAB 1: TIME-DOMAIN OSCILLOSCOPE (EXACT 1D TELEGRAPHER FDTD) */}
                      {activeTab === 'scope' && (
                        <div className="p-3 space-y-2">
                          <OscilloscopeSvg
                            td={tdSim}
                            vddV={vddV}
                            tr={tr}
                            isLight={isLight}
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                            <div
                              className={`p-2 rounded-lg border flex items-center justify-between ${
                                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
                              }`}
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 shrink-0" />
                                <span className="font-semibold">
                                  {tr ? 'Yakın Uç Paraziti (NEXT)' : 'Near-End Noise (NEXT)'}
                                </span>
                                <InfoTip
                                  theme={theme}
                                  title="NEXT (Near-End Crosstalk)"
                                  text={
                                    tr
                                      ? 'Sinyali gönderen çipe yakın tarafta, yan hatta geri doğru oluşan parazit voltajıdır. Genellikle en büyük crosstalk bileşenidir.'
                                      : 'Noise induced on the neighbor trace at the driver (near) end. Usually the largest crosstalk component on PCB traces.'
                                  }
                                />
                              </div>
                              <span className="font-mono font-bold text-rose-400">
                                {tdSim.peakNextMv.toFixed(1)} mV
                              </span>
                            </div>

                            <div
                              className={`p-2 rounded-lg border flex items-center justify-between ${
                                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
                              }`}
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 shrink-0" />
                                <span className="font-semibold">
                                  {tr ? 'Uzak Uç Paraziti (FEXT)' : 'Far-End Noise (FEXT)'}
                                </span>
                                <InfoTip
                                  theme={theme}
                                  title="FEXT (Far-End Crosstalk)"
                                  text={
                                    tr
                                      ? 'Yan hattın karşı ucundaki alıcı çipin bacağına ulaşan keskin iğne darbesidir (spike). Hızlı yükselen sinyallerde hatalı tetikleme (glitch) yapabilir.'
                                      : 'Sharp derivative voltage spike arriving at the far-end receiver pin of the neighbor trace. Can cause false logic glitches on fast edges.'
                                  }
                                />
                              </div>
                              <span className="font-mono font-bold text-sky-400">
                                {tdSim.peakFextMv.toFixed(1)} mV
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* TAB 2: 2D PCB CROSS-SECTION (REAL METHOD-OF-IMAGES E-FIELD LINES!) */}
                      {activeTab === 'xsection' && crossSection && (
                        <div className="p-3 space-y-2.5">
                          <CrossSectionSvg cs={crossSection} tr={tr} isLight={isLight} />
                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <div
                              className={`p-2 rounded-lg border flex items-center justify-between ${
                                isLight ? 'bg-rose-50 border-rose-200' : 'bg-rose-950/25 border-rose-800/60'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 font-semibold">
                                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                                {tr ? 'Komşu İze Sızan Alan' : 'Field Reaching Victim'}
                              </span>
                              <span className="font-mono font-bold text-rose-400">
                                %{crossSection.victimFluxPct}
                              </span>
                            </div>
                            <div
                              className={`p-2 rounded-lg border flex items-center justify-between ${
                                isLight ? 'bg-emerald-50 border-emerald-200' : 'bg-emerald-950/25 border-emerald-800/60'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 font-semibold">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                                {tr ? 'GND Düzlemine Kapanan' : 'Safely Captured by GND'}
                              </span>
                              <span className="font-mono font-bold text-emerald-400">
                                %{crossSection.gndFluxPct}
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] opacity-80 leading-relaxed px-0.5">
                            {tr
                              ? 'Yukarıdan "2-Katman (1.6 mm)" ↔ "4-Katman (0.2 mm)" düğmelerine basarak GND düzlemi yaklaştığında kırmızı parazit çizgilerinin nasıl kopup yeşil olarak GND\'ye döndüğünü canlı izleyin.'
                              : 'Toggle "2-Layer (1.6 mm)" ↔ "4-Layer (0.2 mm)" at the top to watch the red crosstalk field lines snap straight down into the green GND plane.'}
                          </p>
                        </div>
                      )}

                      {/* TAB 3: FREQUENCY-DOMAIN COUPLED-LINE S-PARAMETERS (CONSISTENT!) */}
                      {activeTab === 'freq' && freqSweep && (
                        <div className="p-3 space-y-2">
                          <FreqSweepSvg sweep={freqSweep} tr={tr} isLight={isLight} />
                          <div className="flex items-center justify-between text-[11px] px-1">
                            <span className="opacity-80 flex items-center gap-1">
                              {tr
                                ? 'dB değeri ne kadar eksi ise parazit o kadar küçüktür (-40 dB = %1, -20 dB = %10).'
                                : 'More negative dB means cleaner isolation (-40 dB = 1% noise, -20 dB = 10% noise).'}
                              <InfoTip
                                theme={theme}
                                title={tr ? 'Frekans Grafiği Ne Gösterir?' : 'What Does Frequency dB Show?'}
                                text={
                                  tr
                                    ? 'Aynı kuplajlı hat matrisinin 50 MHz – 3 GHz arasındaki tam 4-port S-parametre çözümüdür (Pozar Böl. 7). Osiloskop grafiğiyle %100 tutarlıdır.'
                                    : 'Exact 4-port even/odd-mode S-parameters (50 MHz – 3 GHz) from the exact same coupled-line matrix as the oscilloscope — 100% mathematically consistent.'
                                }
                              />
                            </span>
                            <span className="font-mono font-bold text-rose-400 shrink-0">
                              Max NEXT: {freqSweep.maxNextDb.toFixed(1)} dB
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* CARD 3: COLLAPSIBLE ADVANCED RF DETAILS (HIDDEN BY DEFAULT SO ZERO CLUTTER!) */}
                    <div
                      className={`rounded-xl border overflow-hidden ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/50 border-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setShowAdvancedRf((v) => !v)}
                        className="w-full px-3 py-2 text-left text-[11px] font-semibold flex items-center justify-between cursor-pointer hover:bg-slate-500/10 transition"
                      >
                        <span className="flex items-center gap-1.5 opacity-85">
                          {showAdvancedRf ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          {tr
                            ? 'Gelişmiş RF & Kuplajlı Hat Detayları (Z₀e, Z₀o, Lm, Cm, L_sat)'
                            : 'Advanced RF & Coupled-Line Parameters (Z₀e, Z₀o, Lm, Cm, L_sat)'}
                        </span>
                        <span className="font-mono text-[10px] opacity-65">
                          Kirschning–Jansen (1984)
                        </span>
                      </button>

                      {showAdvancedRf && (
                        <div className="px-3 pb-3 pt-1 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono border-t border-slate-800/40">
                          <div className="p-2 rounded bg-slate-950/40 border border-slate-800/50">
                            <div className="text-[10px] opacity-65 font-sans flex items-center gap-1">
                              Z₀e / Z₀o
                              <InfoTip
                                theme={theme}
                                text={
                                  tr
                                    ? 'Çift-mod (Z₀e) ve tek-mod (Z₀o) empedansları. İkisi birbirine ne kadar yakınsa kuplaj o kadar zayıftır.'
                                    : 'Even-mode (Z₀e) and odd-mode (Z₀o) impedances. The closer they are, the weaker the coupling.'
                                }
                              />
                            </div>
                            <div className="font-bold text-sky-400">
                              {selectedHotspot.metrics.z0eOhm.toFixed(1)} / {selectedHotspot.metrics.z0oOhm.toFixed(1)} Ω
                            </div>
                          </div>

                          <div className="p-2 rounded bg-slate-950/40 border border-slate-800/50">
                            <div className="text-[10px] opacity-65 font-sans flex items-center gap-1">
                              {tr ? 'Kuplaj k' : 'Coupling k'}
                              <InfoTip
                                theme={theme}
                                text={
                                  tr
                                    ? 'Boyutsuz kuplaj katsayısı k = (Z₀e - Z₀o) / (Z₀e + Z₀o). Uzun hatlarda doymuş NEXT = k/2 olur.'
                                    : 'Dimensionless coupling factor k = (Z₀e - Z₀o) / (Z₀e + Z₀o). Saturated NEXT equals k/2.'
                                }
                              />
                            </div>
                            <div className="font-bold text-amber-400">
                              {selectedHotspot.metrics.couplingK.toFixed(3)} (Kb={(selectedHotspot.metrics.kbNextSat * 100).toFixed(1)}%)
                            </div>
                          </div>

                          <div className="p-2 rounded bg-slate-950/40 border border-slate-800/50">
                            <div className="text-[10px] opacity-65 font-sans flex items-center gap-1">
                              Lm / Cm
                              <InfoTip
                                theme={theme}
                                text={
                                  tr
                                    ? 'İki iz arasındaki birim uzunluk başına karşılıklı endüktans (Lm) ve kapasitans (Cm).'
                                    : 'Per-unit-length mutual inductance (Lm) and mutual capacitance (Cm) between the two traces.'
                                }
                              />
                            </div>
                            <div className="font-bold text-teal-400">
                              {tdSim.lMutNhPerCm} nH/cm · {tdSim.cMutPfPerCm} pF/cm
                            </div>
                          </div>

                          <div className="p-2 rounded bg-slate-950/40 border border-slate-800/50">
                            <div className="text-[10px] opacity-65 font-sans flex items-center gap-1">
                              Td / L_sat
                              <InfoTip
                                theme={theme}
                                text={
                                  tr
                                    ? 'Td: Sinyalin paralel bölgeden geçiş gecikmesi. L_sat: NEXT parazitinin maksimum doyuma ulaştığı kritik paralel uzunluk.'
                                    : 'Td: Propagation delay across the parallel run. L_sat: Critical coupled length where NEXT saturates.'
                                }
                              />
                            </div>
                            <div className="font-bold">
                              {(tdSim.tdNs * 1000).toFixed(0)} ps · L_sat={selectedHotspot.metrics.lSatMm.toFixed(0)} mm
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  /* No parallel hotspots (e.g. single PCB antenna or image import) */
                  <div
                    className={`flex-1 rounded-xl border p-6 flex flex-col items-center justify-center text-center gap-3 ${
                      isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-slate-800'
                    }`}
                  >
                    <Radio className="w-10 h-10 text-sky-400" />
                    <div className="text-sm font-bold">
                      {tr
                        ? 'Bu Kartta Riskli Paralel İz Çifti Görünmüyor'
                        : 'No Coupled Parallel Trace Pairs Found'}
                    </div>
                    <p className="text-xs opacity-75 max-w-md leading-relaxed">
                      {tr
                        ? 'Eğer bu bir 2.4 GHz / LoRa PCB anteni veya RF devresi ise, aşağıdaki "2B Dalga Laboratuvarına Gönder (Anten / Işıma)" butonuna basarak ışıma desenini ve S11 empedans uyumunu simüle edebilirsiniz.'
                        : 'If this board is a 2.4 GHz / LoRa PCB antenna or RF radiator, click "Open in 2D Wave Lab (Antenna / EMC)" below to simulate full-wave radiation and S11 return loss.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleSendToWaveLab('emc_radiation')}
                      className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow"
                    >
                      <Waves className="w-4 h-4" />
                      {tr ? '2B Dalga Laboratuvarında Anteni Simüle Et' : 'Simulate Antenna in 2D Wave Lab'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* 4. CLEAN FOOTER */}
            <div
              className={`px-4 py-2.5 border-t flex items-center justify-between gap-2 flex-wrap shrink-0 ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {hotspots.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportReport}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                      isLight
                        ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                        : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    {tr ? 'Crosstalk Raporu (.md)' : 'Export Crosstalk Report (.md)'}
                  </button>
                )}
                <span className="text-[11px] opacity-65 hidden md:inline">
                  {tr
                    ? 'ℹ️ Portları elle taşımanız gerekmez — tüm ölçümler seçili çifte otomatik yapılır.'
                    : 'ℹ️ No manual port dragging needed — measurements attach automatically to the selected pair.'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleSendToWaveLab()}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                      isLight
                        ? 'bg-white border-sky-300 text-sky-700 hover:bg-sky-50'
                        : 'bg-slate-800 border-sky-700/60 text-sky-300 hover:bg-sky-950/40'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    {mapZoomed && selectedHotspot
                      ? tr
                        ? `Çift #${selectedHotspot.rank}'i 2B Dalga Lab'da Aç`
                        : `Open Pair #${selectedHotspot.rank} in 2D Wave Lab`
                      : selectedHotspot
                      ? tr
                        ? `2B Dalga Lab (P1/P2 #${selectedHotspot.rank}'de)`
                        : `2D Wave Lab (P1/P2 on #${selectedHotspot.rank})`
                      : tr
                      ? '2B Dalga Lab (Anten / Işıma)'
                      : '2D Wave Lab (Antenna / EMC)'}
                  </button>
                  <InfoTip
                    theme={theme}
                    title={tr ? 'Buna Basarsanız Ne Görürsünüz?' : 'What Will You See If You Click This?'}
                    text={
                      tr
                        ? 'Kartınız ana 2B EM dalga tuvaline aktarılır ve P1 (kaynak) ile P2 (alıcı) tam seçtiğiniz hat çiftinin üzerine yerleşir. Haritada "Çifte Yakınlaş" açıkken basarsanız sadece o bölge yüksek çözünürlükle açılır; 2B tuvalde zoom yapınca "P1/P2\'yi Buraya Taşı" ile başka izleri de test edebilirsiniz.'
                        : 'Sends your PCB to the 2D full-wave canvas with P1 and P2 snapped directly onto the selected trace pair. If "Zoom Pair" is active, only that zoomed area opens at high resolution; inside the 2D canvas you can also zoom anywhere and click "Move P1/P2 Here".'
                    }
                  />
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold cursor-pointer transition shadow-sm"
                >
                  {tr ? 'Tamam' : 'Done'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
   SUB-COMPONENT 1: CLEAN 2-PANEL TIME-DOMAIN OSCILLOSCOPE SVG
   ============================================================================ */
const OscilloscopeSvg: React.FC<{
  td: ReturnType<typeof simulateCoupledLineTimeDomain>;
  vddV: number;
  tr: boolean;
  isLight: boolean;
}> = ({ td, vddV, tr, isLight }) => {
  const W = 540;
  const H = 225;
  const padL = 52;
  const padR = 14;
  const tMax = Math.max(0.5, td.timesNs[td.timesNs.length - 1] ?? 2);

  // Top lane: Aggressor Signal (0 -> vddV)
  const topY1 = 18;
  const topY2 = 76;
  const vTopMax = Math.max(vddV * 1.25, td.peakAggFarV * 1.15);

  // Bottom lane: Victim Crosstalk NEXT & FEXT (mV, symmetric +/- scale)
  const botY1 = 100;
  const botY2 = 198;
  const botMid = (botY1 + botY2) * 0.5;
  const rawMaxMv = Math.max(td.peakNextMv, td.peakFextMv, 10);
  // Nice rounded vertical scale (e.g. 20, 50, 100, 200, 500 mV)
  const niceSteps = [15, 25, 50, 100, 150, 250, 400, 600, 1000, 2000];
  const scaleMv = niceSteps.find((s) => s >= rawMaxMv * 1.25) ?? Math.ceil(rawMaxMv * 1.3);

  const mapX = (t: number) => padL + (t / tMax) * (W - padL - padR);
  const mapTopY = (v: number) => topY2 - (Math.max(-0.2, Math.min(vTopMax, v)) / vTopMax) * (topY2 - topY1);
  const mapBotY = (mv: number) =>
    botMid - (Math.max(-scaleMv, Math.min(scaleMv, mv)) / scaleMv) * ((botY2 - botY1) * 0.48);

  const buildPath = (ys: number[], mapY: (v: number) => number) =>
    td.timesNs
      .map((t, i) => `${i === 0 ? 'M' : 'L'}${mapX(t).toFixed(1)},${mapY(ys[i]).toFixed(1)}`)
      .join(' ');

  const gridStroke = isLight ? '#e2e8f0' : '#1e293b';
  const labelFill = isLight ? '#475569' : '#94a3b8';

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`w-full h-[225px] rounded-lg border ${
        isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#070d16] border-slate-800'
      }`}
    >
      {/* Vertical time grid */}
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const x = padL + f * (W - padL - padR);
        return (
          <g key={f}>
            <line x1={x} y1={topY1} x2={x} y2={botY2} stroke={gridStroke} strokeDasharray="3 3" />
            <text x={x} y={H - 6} textAnchor="middle" fontSize="9.5" fill={labelFill} fontFamily="monospace">
              {(f * tMax).toFixed(1)} ns
            </text>
          </g>
        );
      })}

      {/* TOP LANE: Aggressor Signal */}
      <text x={padL + 4} y={topY1 - 4} fontSize="10" fontWeight="bold" fill="#34d399">
        {tr ? `GÖNDERİLEN SİNYAL (0 → ${vddV} V)` : `AGGRESSOR SIGNAL (0 → ${vddV} V)`}
      </text>
      <line x1={padL} y1={topY2} x2={W - padR} y2={topY2} stroke={gridStroke} />
      <line x1={padL} y1={mapTopY(vddV)} x2={W - padR} y2={mapTopY(vddV)} stroke={gridStroke} strokeDasharray="2 3" />
      <text x={padL - 5} y={mapTopY(vddV) + 3} textAnchor="end" fontSize="9" fill={labelFill} fontFamily="monospace">
        {vddV}V
      </text>
      <text x={padL - 5} y={topY2 + 3} textAnchor="end" fontSize="9" fill={labelFill} fontFamily="monospace">
        0V
      </text>
      <path d={buildPath(td.vAggFarV, mapTopY)} fill="none" stroke="#34d399" strokeWidth="2" />

      {/* BOTTOM LANE: Victim NEXT (Red) & FEXT (Cyan) in mV */}
      <text x={padL + 4} y={botY1 - 5} fontSize="10" fontWeight="bold" fill="#fb7185">
        {tr ? 'KOMŞU HATTA OLUŞAN PARAZİT (mV)' : 'INDUCED NOISE ON NEIGHBOR TRACE (mV)'}
      </text>
      <line x1={padL} y1={botY1} x2={W - padR} y2={botY1} stroke={gridStroke} strokeDasharray="2 3" />
      <line x1={padL} y1={botMid} x2={W - padR} y2={botMid} stroke={isLight ? '#94a3b8' : '#334155'} />
      <line x1={padL} y1={botY2} x2={W - padR} y2={botY2} stroke={gridStroke} strokeDasharray="2 3" />
      <text x={padL - 5} y={botY1 + 4} textAnchor="end" fontSize="9" fill={labelFill} fontFamily="monospace">
        +{scaleMv}mV
      </text>
      <text x={padL - 5} y={botMid + 3} textAnchor="end" fontSize="9" fill={labelFill} fontFamily="monospace">
        0
      </text>
      <text x={padL - 5} y={botY2 + 3} textAnchor="end" fontSize="9" fill={labelFill} fontFamily="monospace">
        -{scaleMv}mV
      </text>

      {/* FEXT curve (cyan) */}
      <path d={buildPath(td.vFextMv, mapBotY)} fill="none" stroke="#38bdf8" strokeWidth="1.8" />
      {/* NEXT curve (rose/red) */}
      <path d={buildPath(td.vNextMv, mapBotY)} fill="none" stroke="#fb7185" strokeWidth="2.2" />
    </svg>
  );
};

/* ============================================================================
   SUB-COMPONENT 2: 2D PCB CROSS-SECTION WITH REAL ELECTRIC FIELD STREAMLINES
   ============================================================================ */
const CrossSectionSvg: React.FC<{
  cs: ReturnType<typeof computeCrossSectionFields>;
  tr: boolean;
  isLight: boolean;
}> = ({ cs, tr, isLight }) => {
  const W = 540;
  const H = 225;
  const gndY = 186;
  const topPad = 24;
  const usableH = gndY - topPad;

  // Preserve TRUE physical aspect ratio (h vs W & S) so 2L (1.6mm) vs 4L (0.2mm) looks visually dramatic and real!
  const scaleX = (W - 40) / (cs.viewHalfWidthMm * 2);
  const scaleY = usableH / cs.viewHeightMm;
  const sc = Math.min(scaleX, scaleY);
  const cx = W * 0.5;

  const mapX = (xMm: number) => cx + xMm * sc;
  const mapY = (yMm: number) => gndY - yMm * sc;

  const subTopY = mapY(cs.hMm);
  const traceWpx = Math.max(12, cs.wMm * sc);
  const traceHpx = 8;
  const aggX = mapX(cs.aggCenterX) - traceWpx * 0.5;
  const vicX = mapX(cs.vicCenterX) - traceWpx * 0.5;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`w-full h-[225px] rounded-lg border ${
        isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#070d16] border-slate-800'
      }`}
    >
      {/* Air label */}
      <text x={14} y={18} fontSize="10" fill={isLight ? '#64748b' : '#64748b'} fontWeight="600">
        {tr ? 'Hava (εr = 1.0)' : 'Air (εr = 1.0)'}
      </text>

      {/* FR-4 Dielectric Substrate Slab */}
      <rect
        x={12}
        y={subTopY}
        width={W - 24}
        height={Math.max(4, gndY - subTopY)}
        fill={isLight ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.16)'}
        stroke="rgba(16, 185, 129, 0.35)"
      />
      <text
        x={20}
        y={Math.min(gndY - 5, subTopY + Math.max(12, (gndY - subTopY) * 0.55))}
        fontSize="10"
        fill="#34d399"
        fontWeight="600"
      >
        FR-4 (h = {cs.hMm} mm)
      </text>

      {/* Bottom Copper GND Reference Plane */}
      <rect x={12} y={gndY} width={W - 24} height={14} fill="#0d9488" rx={2} />
      <text x={cx} y={gndY + 10.5} textAnchor="middle" fontSize="10" fontWeight="bold" fill="#ffffff">
        {tr ? 'ALT GND DÜZLEMİ (REFERANS TOPRAK — 0 V)' : 'REFERENCE GND PLANE (0 V)'}
      </text>

      {/* REAL Method-of-Images Electric Field Streamlines */}
      {cs.lines.map((line, idx) => (
        <path
          key={idx}
          d={line.points
            .map((p, i) => `${i === 0 ? 'M' : 'L'}${mapX(p.x).toFixed(1)},${mapY(p.y).toFixed(1)}`)
            .join(' ')}
          fill="none"
          stroke={line.hitsVictim ? '#f43f5e' : '#2dd4bf'}
          strokeWidth={line.hitsVictim ? 2.1 : 1.35}
          strokeOpacity={line.hitsVictim ? 0.95 : 0.65}
        />
      ))}

      {/* Aggressor Copper Trace (Left) */}
      <rect
        x={aggX}
        y={subTopY - traceHpx}
        width={traceWpx}
        height={traceHpx}
        rx={2}
        fill="#f43f5e"
        stroke="#fecdd3"
        strokeWidth="1.2"
      />
      <text
        x={Math.min(cx - 10, mapX(cs.aggCenterX))}
        y={Math.max(15, subTopY - traceHpx - 7)}
        textAnchor="end"
        fontSize="10.5"
        fontWeight="bold"
        fill="#fb7185"
      >
        {tr ? 'Gürültü Veren (+V)' : 'Aggressor (+V)'}
      </text>

      {/* Victim Copper Trace (Right) */}
      <rect
        x={vicX}
        y={subTopY - traceHpx}
        width={traceWpx}
        height={traceHpx}
        rx={2}
        fill="#0ea5e9"
        stroke="#bae6fd"
        strokeWidth="1.2"
      />
      <text
        x={Math.max(cx + 10, mapX(cs.vicCenterX))}
        y={Math.max(15, subTopY - traceHpx - 7)}
        textAnchor="start"
        fontSize="10.5"
        fontWeight="bold"
        fill="#38bdf8"
      >
        {tr ? 'Komşu Hat (0 V)' : 'Victim (0 V)'}
      </text>

      {/* Dimension Callout */}
      <text
        x={W - 18}
        y={18}
        textAnchor="end"
        fontSize="10"
        fontFamily="monospace"
        fill={isLight ? '#334155' : '#cbd5e1'}
      >
        W={cs.wMm}mm · S={cs.sMm}mm · h={cs.hMm}mm
      </text>
    </svg>
  );
};

/* ============================================================================
   SUB-COMPONENT 3: FREQUENCY-DOMAIN COUPLED-LINE NEXT/FEXT SWEEP SVG
   ============================================================================ */
const FreqSweepSvg: React.FC<{
  sweep: ReturnType<typeof computeCoupledLineFreqSweep>;
  tr: boolean;
  isLight: boolean;
}> = ({ sweep, tr, isLight }) => {
  const W = 540;
  const H = 225;
  const padL = 48;
  const padR = 16;
  const padT = 22;
  const padB = 26;
  const fMin = sweep.freqsGHz[0] ?? 0.05;
  const fMax = sweep.freqsGHz[sweep.freqsGHz.length - 1] ?? 3.0;

  const mapX = (f: number) => padL + ((f - fMin) / Math.max(0.01, fMax - fMin)) * (W - padL - padR);
  const mapY = (db: number) => {
    const clamped = Math.max(-70, Math.min(0, db));
    return padT + ((0 - clamped) / 70) * (H - padT - padB);
  };

  const buildPath = (arr: number[]) =>
    sweep.freqsGHz
      .map((f, i) => `${i === 0 ? 'M' : 'L'}${mapX(f).toFixed(1)},${mapY(arr[i]).toFixed(1)}`)
      .join(' ');

  const gridStroke = isLight ? '#e2e8f0' : '#1e293b';
  const labelFill = isLight ? '#475569' : '#94a3b8';

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`w-full h-[225px] rounded-lg border ${
        isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#070d16] border-slate-800'
      }`}
    >
      {/* Horizontal dB grid */}
      {[0, -20, -40, -60].map((db) => {
        const y = mapY(db);
        return (
          <g key={db}>
            <line
              x1={padL}
              y1={y}
              x2={W - padR}
              y2={y}
              stroke={db === -20 ? 'rgba(245,158,11,0.4)' : gridStroke}
              strokeDasharray={db === 0 ? undefined : '3 3'}
            />
            <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9.5" fill={labelFill} fontFamily="monospace">
              {db} dB
            </text>
          </g>
        );
      })}

      {/* Frequency ticks */}
      {[0.05, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0].map((f) => {
        const x = mapX(f);
        return (
          <g key={f}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} stroke={gridStroke} strokeDasharray="3 3" />
            <text x={x} y={H - 7} textAnchor="middle" fontSize="9.5" fill={labelFill} fontFamily="monospace">
              {f < 1 ? `${Math.round(f * 1000)}M` : `${f.toFixed(1)}G`}
            </text>
          </g>
        );
      })}

      {/* Curves */}
      <path d={buildPath(sweep.s41FextDb)} fill="none" stroke="#38bdf8" strokeWidth="1.9" />
      <path d={buildPath(sweep.s31NextDb)} fill="none" stroke="#fb7185" strokeWidth="2.3" />

      {/* Top legend */}
      <text x={padL + 6} y={14} fontSize="10" fontWeight="bold" fill="#fb7185">
        {tr ? '— NEXT (Yakın Uç Kuplajı)' : '— NEXT (Near-End Coupling)'}
      </text>
      <text x={padL + 185} y={14} fontSize="10" fontWeight="bold" fill="#38bdf8">
        {tr ? '— FEXT (Uzak Uç Kuplajı)' : '— FEXT (Far-End Coupling)'}
      </text>
    </svg>
  );
};
