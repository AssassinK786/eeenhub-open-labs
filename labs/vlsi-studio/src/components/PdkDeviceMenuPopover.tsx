import React, { useMemo, useState } from 'react';
import {
  Cpu,
  Layers,
  Shield,
  Sliders,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { Language, SubcircuitCell, TechFile } from '../types/vlsi';
import {
  getPdkPassiveCatalog,
  parseSpiceEngValue,
  solveCapacitorGeometry,
  solveResistorGeometry,
} from '../data/pdkDeviceCatalog';
import { generatePCell } from '../engine/pcellGenerator';
import { inspectUserPdkDeck } from '../engine/userPdkSpiceAdapter';

interface PdkDeviceMenuPopoverProps {
  lang: Language;
  tech: TechFile;
  isMobileViewport: boolean;
  anchorClassName?: string;
  onStartPlaceDevice: (cell: SubcircuitCell) => void;
  onOpenFullPCellModal: () => void;
  onClose: () => void;
}

type PdkCategoryTab = 'all' | 'mos' | 'rc' | 'taps';

export const PdkDeviceMenuPopover: React.FC<PdkDeviceMenuPopoverProps> = ({
  lang,
  tech,
  isMobileViewport,
  anchorClassName,
  onStartPlaceDevice,
  onOpenFullPCellModal,
  onClose,
}) => {
  const [tab, setTab] = useState<PdkCategoryTab>('all');
  const [targetResStr, setTargetResStr] = useState<string>('10k');
  const [targetCapStr, setTargetCapStr] = useState<string>('50f');
  const [mosFilter, setMosFilter] = useState<string>('');

  const catalog = useMemo(() => getPdkPassiveCatalog(tech), [tech]);
  const pdkDeckReport = useMemo(() => inspectUserPdkDeck(tech), [tech]);
  const pdkMosLibrary = useMemo(() => {
    if (!pdkDeckReport.hasCustomDeck) return [];
    const combined = [
      ...pdkDeckReport.nmosModels.map((m) => ({ ...m, pol: 'nmos' as const })),
      ...pdkDeckReport.pmosModels.map((m) => ({ ...m, pol: 'pmos' as const })),
    ];
    const q = mosFilter.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter(
      (d) => d.name.toLowerCase().includes(q) || d.pol.includes(q)
    );
  }, [pdkDeckReport, mosFilter]);
  const targetOhms = useMemo(() => parseSpiceEngValue(targetResStr, 10000), [targetResStr]);
  const targetFf = useMemo(() => {
    const raw = parseSpiceEngValue(targetCapStr, 50e-15);
    return raw > 1e-6 ? raw : raw * 1e15;
  }, [targetCapStr]);

  const polyResistors = useMemo(() => {
    const polyOnly = catalog.resistors.filter((r) => r.layer === 'poly');
    return polyOnly.length > 0 ? polyOnly : catalog.resistors;
  }, [catalog.resistors]);

  const minL = Math.max(2, tech.layers.poly.minWidthLambda || 2);
  const nmosModel = tech.models.nmos.modelName || 'NMOS';
  const pmosModel = tech.models.pmos.modelName || 'PMOS';

  const placeAndClose = (cell: SubcircuitCell) => {
    onStartPlaceDevice(cell);
    onClose();
  };

  const formatOhmShort = (ohms: number) =>
    ohms >= 1e6
      ? `${(ohms / 1e6).toFixed(1)}MΩ`
      : ohms >= 1000
      ? `${(ohms / 1000).toFixed(ohms >= 10000 ? 1 : 2)}kΩ`
      : `${Math.round(ohms)}Ω`;

  const containerClass = isMobileViewport
    ? 'fixed inset-x-2 bottom-2 max-h-[74dvh] z-50 rounded-2xl'
    : anchorClassName || 'fixed top-12 left-4 w-[min(372px,calc(100vw-24px))] max-h-[78vh] z-50 rounded-2xl';

  return (
    <>
      {/* Click-outside backdrop (dimmed on mobile bottom-sheet, invisible on desktop popover) */}
      <div
        onMouseDown={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className={`fixed inset-0 z-40 ${
          isMobileViewport ? 'bg-black/55 backdrop-blur-[1px]' : 'bg-transparent'
        }`}
      />

      <div
        data-testid="pdk-device-menu-popover"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          } else {
            e.stopPropagation();
          }
        }}
        className={`${containerClass} bg-slate-900/98 border border-slate-700 shadow-2xl backdrop-blur-xl text-xs text-slate-100 flex flex-col overflow-hidden vlsi-popover-in`}
      >
        {/* Header */}
        <div className="px-3 py-2.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-fuchsia-700 border border-fuchsia-500/40 flex items-center justify-center shrink-0 shadow-sm">
              <Cpu className="w-3.5 h-3.5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-bold text-[12px] text-white leading-tight">
                <span className="truncate">
                  {lang === 'en' ? 'PDK Devices' : 'PDK Elemanları'}
                </span>
                {!isMobileViewport && (
                  <span className="px-1 py-0.2 rounded bg-slate-800 border border-slate-700 text-[9px] font-mono text-fuchsia-300">
                    A
                  </span>
                )}
              </div>
              <div className="text-[10px] text-fuchsia-300/90 font-mono truncate">
                {catalog.pdkLabel}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="pdk-device-menu-close"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
            aria-label={lang === 'en' ? 'Close PDK Menu' : 'PDK Menüsünü Kapat'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Category Filter Pills (zero scroll clutter on mobile & desktop!) */}
        <div className="px-3 py-1.5 bg-slate-950/55 border-b border-slate-800/80 grid grid-cols-4 gap-1 shrink-0">
          {(
            [
              { id: 'all', en: 'All', tr: 'Tümü' },
              { id: 'mos', en: 'MOS', tr: 'MOS' },
              { id: 'rc', en: 'R & C', tr: 'R & C' },
              { id: 'taps', en: 'Taps', tr: 'Tap' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`pdk-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`py-1 rounded-lg text-[10.5px] font-bold transition cursor-pointer ${
                tab === t.id
                  ? 'bg-fuchsia-600 text-white shadow'
                  : 'bg-slate-900/90 text-slate-400 hover:text-slate-100 border border-slate-800'
              }`}
            >
              {lang === 'en' ? t.en : t.tr}
            </button>
          ))}
        </div>

        {/* Scrollable Device Cards */}
        <div className="p-3 overflow-y-auto space-y-3">
          {/* 1. ACTIVE TRANSISTORS & ANALOG PAIRS */}
          {(tab === 'all' || tab === 'mos') && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-300/90 px-0.5">
                <span>{lang === 'en' ? 'Active PDK MOSFETs' : 'Aktif PDK MOSFET’ler'}</span>
                <span className="font-mono text-slate-400">1λ={tech.lambdaUm}µm</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="pdk-add-nmos"
                  onClick={() =>
                    placeAndClose(
                      generatePCell(
                        {
                          kind: 'mosfet',
                          mosType: 'nmos',
                          wPerFingerLambda: 10,
                          lLambda: minL,
                          fingers: 2,
                          dummyGates: false,
                          routeSdMetal: true,
                          guardRing: false,
                          pdkModelName: nmosModel,
                        },
                        tech
                      ).cell
                    )
                  }
                  className="p-2 rounded-xl bg-emerald-950/45 hover:bg-emerald-900/55 border border-emerald-500/40 hover:border-emerald-400 text-left transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1 font-bold text-[11px] text-emerald-200">
                    <span>NMOS</span>
                    <span className="text-[11px] font-mono text-emerald-300/80">2F · 10λ</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 truncate mt-0.5">
                    {nmosModel}
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="pdk-add-pmos"
                  onClick={() =>
                    placeAndClose(
                      generatePCell(
                        {
                          kind: 'mosfet',
                          mosType: 'pmos',
                          wPerFingerLambda: 10,
                          lLambda: minL,
                          fingers: 2,
                          dummyGates: false,
                          routeSdMetal: true,
                          guardRing: false,
                          pdkModelName: pmosModel,
                        },
                        tech
                      ).cell
                    )
                  }
                  className="p-2 rounded-xl bg-amber-950/45 hover:bg-amber-900/55 border border-amber-500/40 hover:border-amber-400 text-left transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1 font-bold text-[11px] text-amber-200">
                    <span>PMOS</span>
                    <span className="text-[11px] font-mono text-amber-300/80">2F · 10λ</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 truncate mt-0.5">
                    {pmosModel}
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="pdk-add-diffpair"
                  onClick={() =>
                    placeAndClose(
                      generatePCell(
                        {
                          kind: 'diff_pair',
                          mosType: 'nmos',
                          wPerFingerLambda: 10,
                          lLambda: minL,
                          pattern: 'abba',
                          dummyGates: true,
                          guardRing: false,
                          pdkModelName: nmosModel,
                        },
                        tech
                      ).cell
                    )
                  }
                  className="p-2 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-fuchsia-400/55 text-left transition cursor-pointer"
                >
                  <div className="font-bold text-[11px] text-slate-100">
                    {lang === 'en' ? 'Diff Pair' : 'Dif. Çift'}
                  </div>
                  <div className="text-[11px] font-mono text-fuchsia-300/85 truncate mt-0.5">
                    ABBA · Common-Centroid
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="pdk-add-mirror"
                  onClick={() =>
                    placeAndClose(
                      generatePCell(
                        {
                          kind: 'current_mirror',
                          mosType: 'nmos',
                          wPerFingerLambda: 10,
                          lLambda: minL,
                          refFingers: 1,
                          outFingers: 4,
                          diodeConnected: true,
                          dummyGates: true,
                          guardRing: false,
                          pdkModelName: nmosModel,
                        },
                        tech
                      ).cell
                    )
                  }
                  className="p-2 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-sky-400/55 text-left transition cursor-pointer"
                >
                  <div className="font-bold text-[11px] text-slate-100">
                    {lang === 'en' ? 'Current Mirror' : 'Akım Aynası'}
                  </div>
                  <div className="text-[11px] font-mono text-sky-300/85 truncate mt-0.5">
                    1:4 · Diode-Tied
                  </div>
                </button>
              </div>

              {/* REAL DISCOVERED PDK MOSFET VARIANTS (Core / IO / LVT / HVT / RVT from loaded SPICE/.scs!) */}
              {pdkDeckReport.hasCustomDeck &&
                pdkDeckReport.nmosModels.length + pdkDeckReport.pmosModels.length > 2 && (
                  <div
                    data-testid="pdk-loaded-mos-library"
                    className="p-2 rounded-xl bg-slate-950/90 border border-sky-500/35 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-sky-300 truncate">
                        {lang === 'en'
                          ? `Loaded PDK Models (${pdkDeckReport.nmosModels.length}N / ${pdkDeckReport.pmosModels.length}P)`
                          : `Yüklenen PDK Modelleri (${pdkDeckReport.nmosModels.length}N / ${pdkDeckReport.pmosModels.length}P)`}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {lang === 'en' ? 'Click to place' : 'Tıkla yerleştir'}
                      </span>
                    </div>
                    {pdkDeckReport.nmosModels.length + pdkDeckReport.pmosModels.length > 6 && (
                      <input
                        type="text"
                        data-testid="pdk-mos-filter-input"
                        value={mosFilter}
                        onChange={(e) => setMosFilter(e.target.value)}
                        placeholder={
                          lang === 'en'
                            ? 'Filter PDK models (e.g. 33, lvt, hvt)...'
                            : 'PDK modeli filtrele (örn. 33, lvt, hvt)...'
                        }
                        className="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 focus:border-sky-400 text-[11px] font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
                      />
                    )}
                    <div className="grid grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-0.5">
                      {pdkMosLibrary.slice(0, 24).map((dev) => {
                        const devMinL = dev.minLUm
                          ? Math.max(minL, Math.ceil(dev.minLUm / Math.max(0.005, tech.lambdaUm)))
                          : minL;
                        return (
                          <button
                            key={`${dev.pol}-${dev.name}`}
                            type="button"
                            data-testid={`pdk-variant-${dev.name}`}
                            onClick={() =>
                              placeAndClose(
                                generatePCell(
                                  {
                                    kind: 'mosfet',
                                    mosType: dev.pol,
                                    wPerFingerLambda: 10,
                                    lLambda: devMinL,
                                    fingers: 2,
                                    dummyGates: false,
                                    routeSdMetal: true,
                                    guardRing: false,
                                    pdkModelName: dev.name,
                                  },
                                  tech
                                ).cell
                              )
                            }
                            title={`${dev.name} (${dev.pol.toUpperCase()}, ${dev.kind === 'subckt' ? '.subckt' : `L${dev.level}`}${dev.vth0 !== undefined ? `, Vth0=${dev.vth0}V` : ''}${dev.minLUm ? `, Lmin=${dev.minLUm}µm` : ''})`}
                            className={`px-2 py-1.5 rounded-lg border text-left transition cursor-pointer ${
                              dev.pol === 'nmos'
                                ? 'bg-emerald-950/35 hover:bg-emerald-900/50 border-emerald-500/35 text-emerald-200'
                                : 'bg-amber-950/35 hover:bg-amber-900/50 border-amber-500/35 text-amber-200'
                            }`}
                          >
                            <div className="font-mono font-bold text-[11px] truncate">
                              {dev.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 truncate tabular-nums">
                              {dev.pol === 'nmos' ? 'N' : 'P'}
                              {dev.vth0 !== undefined ? ` · Vt ${dev.vth0}V` : dev.minLUm ? ` · L≥${dev.minLUm}µ` : ` · ${dev.kind}`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
            </div>
          )}

          {/* 2. PDK RESISTORS (AUTO-SOLVED TO TARGET Ω!) */}
          {(tab === 'all' || tab === 'rc') && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-rose-300/90 flex items-center gap-1">
                  <Zap className="w-3 h-3" />
                  <span>{lang === 'en' ? 'PDK Resistors' : 'PDK Dirençleri'}</span>
                </span>
                <div className="flex items-center gap-1">
                  {(['1k', '10k', '50k'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTargetResStr(preset)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold transition cursor-pointer ${
                        targetResStr.toLowerCase() === preset
                          ? 'bg-rose-500 text-white'
                          : 'bg-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <input
                    type="text"
                    data-testid="pdk-target-res-input"
                    value={targetResStr}
                    onChange={(e) => setTargetResStr(e.target.value)}
                    className="w-12 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 focus:border-rose-400 font-mono text-[10px] text-amber-300 text-center focus:outline-none"
                    title={lang === 'en' ? 'Target resistance (e.g. 500, 4.7k, 10k, 100k)' : 'Hedef direnç (örn. 500, 4.7k, 10k, 100k)'}
                  />
                </div>
              </div>

              <div className="space-y-1">
                {polyResistors.map((rm) => {
                  const solved = solveResistorGeometry(targetOhms, rm, tech);
                  return (
                    <button
                      key={rm.id}
                      type="button"
                      data-testid={`pdk-add-res-${rm.id}`}
                      onClick={() =>
                        placeAndClose(
                          generatePCell(
                            {
                              kind: 'poly_res',
                              strips: solved.strips,
                              stripLengthLambda: solved.stripLengthLambda,
                              stripWidthLambda: solved.stripWidthLambda,
                              dummyStrips: false,
                              sheetResOverrideOhmPerSq: rm.sheetResOhmPerSq,
                              contactResOhm: rm.contactResOhm,
                              pdkModelName: rm.pdkModelName,
                            },
                            tech
                          ).cell
                        )
                      }
                      className="w-full p-2 rounded-xl bg-slate-950/80 hover:bg-rose-950/45 border border-slate-800 hover:border-rose-400/60 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[11px] text-slate-100 truncate">
                          {rm.displayName}
                        </div>
                        <div className="text-[9.5px] font-mono text-slate-400 truncate">
                          {rm.pdkModelName} · {solved.strips}×{solved.stripLengthLambda}λ
                        </div>
                      </div>
                      <span className="shrink-0 px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-400/45 font-mono font-bold text-[10.5px] text-rose-200">
                        {formatOhmShort(solved.actualOhms)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. PDK CAPACITORS (MIM + MOM AUTO-SOLVED TO TARGET fF!) */}
          {(tab === 'all' || tab === 'rc') && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-sky-300/90 flex items-center gap-1">
                  <Layers className="w-3 h-3" />
                  <span>{lang === 'en' ? 'PDK Capacitors' : 'PDK Kapasitörleri'}</span>
                </span>
                <div className="flex items-center gap-1">
                  {(['10f', '50f', '100f'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTargetCapStr(preset)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold transition cursor-pointer ${
                        targetCapStr.toLowerCase() === preset
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <input
                    type="text"
                    data-testid="pdk-target-cap-input"
                    value={targetCapStr}
                    onChange={(e) => setTargetCapStr(e.target.value)}
                    className="w-12 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 focus:border-sky-400 font-mono text-[10px] text-sky-300 text-center focus:outline-none"
                    title={lang === 'en' ? 'Target capacitance (e.g. 10f, 50f, 200f, 1p)' : 'Hedef kapasitans (örn. 10f, 50f, 200f, 1p)'}
                  />
                </div>
              </div>

              <div className="space-y-1">
                {catalog.capacitors.map((cm) => {
                  const solved = solveCapacitorGeometry(targetFf, cm, tech);
                  return (
                    <button
                      key={cm.id}
                      type="button"
                      data-testid={`pdk-add-cap-${cm.topology}`}
                      onClick={() =>
                        placeAndClose(
                          cm.topology === 'mim'
                            ? generatePCell(
                                {
                                  kind: 'mim_cap',
                                  widthLambda: solved.widthLambda ?? 20,
                                  lengthLambda: solved.lengthLambda ?? 20,
                                  areaCapFfPerUm2: cm.areaCapFfPerUm2,
                                  perimCapFfPerUm: cm.perimCapFfPerUm,
                                  pdkModelName: cm.pdkModelName,
                                },
                                tech
                              ).cell
                            : generatePCell(
                                {
                                  kind: 'mom_cap',
                                  fingers: solved.fingers ?? 10,
                                  fingerLengthLambda: solved.fingerLengthLambda ?? 24,
                                  metalLevels: Math.min(3, Math.max(1, solved.metalLevels ?? 3)) as 1 | 2 | 3,
                                },
                                tech
                              ).cell
                        )
                      }
                      className="w-full p-2 rounded-xl bg-slate-950/80 hover:bg-sky-950/45 border border-slate-800 hover:border-sky-400/60 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-bold text-[11px] text-slate-100 truncate">
                          <span className="truncate">{cm.displayName}</span>
                          <span className="px-1 rounded bg-sky-500/20 text-sky-300 text-[9px] font-mono uppercase shrink-0">
                            {cm.topology}
                          </span>
                        </div>
                        <div className="text-[9.5px] font-mono text-slate-400 truncate">
                          {cm.pdkModelName} ·{' '}
                          {cm.topology === 'mim'
                            ? `${solved.widthLambda}×${solved.lengthLambda}λ`
                            : `${solved.fingers}F × ${solved.fingerLengthLambda}λ`}
                        </div>
                      </div>
                      <span className="shrink-0 px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/45 font-mono font-bold text-[10.5px] text-sky-200">
                        {solved.actualFf} fF
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. SUBSTRATE TAPS & GUARD RINGS */}
          {(tab === 'all' || tab === 'taps') && (
            <div className="space-y-1.5">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-amber-300/90 flex items-center gap-1 px-0.5">
                <Shield className="w-3 h-3" />
                <span>{lang === 'en' ? 'Taps & Latch-Up Guards' : 'Alttaş Tap & Koruma'}</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  data-testid="pdk-add-ptap"
                  onClick={() =>
                    placeAndClose(
                      generatePCell(
                        { kind: 'substrate_tap', tapType: 'ptap', cols: 2, rows: 2 },
                        tech
                      ).cell
                    )
                  }
                  className="p-2 rounded-xl bg-slate-950/80 hover:bg-amber-950/45 border border-slate-800 hover:border-amber-400/60 text-left transition cursor-pointer"
                >
                  <div className="font-bold text-[10.5px] text-amber-200">P-Tap</div>
                  <div className="text-[9px] font-mono text-slate-400">GND · 2×2</div>
                </button>
                <button
                  type="button"
                  data-testid="pdk-add-ntap"
                  onClick={() =>
                    placeAndClose(
                      generatePCell(
                        { kind: 'substrate_tap', tapType: 'ntap', cols: 2, rows: 2 },
                        tech
                      ).cell
                    )
                  }
                  className="p-2 rounded-xl bg-slate-950/80 hover:bg-emerald-950/45 border border-slate-800 hover:border-emerald-400/60 text-left transition cursor-pointer"
                >
                  <div className="font-bold text-[10.5px] text-emerald-200">N-Tap</div>
                  <div className="text-[9px] font-mono text-slate-400">VDD · 2×2</div>
                </button>
                <button
                  type="button"
                  data-testid="pdk-add-guardring"
                  onClick={() =>
                    placeAndClose(
                      generatePCell(
                        {
                          kind: 'guard_ring',
                          tapType: 'ptap',
                          innerWidthLambda: 24,
                          innerHeightLambda: 20,
                          ringWidthLambda: 4,
                        },
                        tech
                      ).cell
                    )
                  }
                  className="p-2 rounded-xl bg-slate-950/80 hover:bg-indigo-950/45 border border-slate-800 hover:border-indigo-400/60 text-left transition cursor-pointer"
                >
                  <div className="font-bold text-[10.5px] text-indigo-200">
                    {lang === 'en' ? 'Guard' : 'Halka'}
                  </div>
                  <div className="text-[9px] font-mono text-slate-400">24×20λ</div>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-2 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[10px] text-slate-400 truncate">
            {lang === 'en'
              ? 'Double-click any placed device to edit live!'
              : 'Yerleştirilen her elemana çift tıklayıp canlı düzenleyin!'}
          </span>
          <button
            type="button"
            data-testid="pdk-open-full-pcell-modal"
            onClick={() => {
              onClose();
              onOpenFullPCellModal();
            }}
            className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-fuchsia-600/25 hover:bg-fuchsia-600 border border-fuchsia-400/50 text-fuchsia-200 hover:text-white font-bold text-[10.5px] transition cursor-pointer"
          >
            <Sliders className="w-3 h-3" />
            <span>{lang === 'en' ? 'Customizer' : 'Özelleştir'}</span>
            <Sparkles className="w-2.5 h-2.5 hidden sm:inline" />
          </button>
        </div>
      </div>
    </>
  );
};
