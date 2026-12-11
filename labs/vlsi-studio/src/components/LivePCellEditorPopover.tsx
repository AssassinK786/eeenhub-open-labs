import React, { useMemo } from 'react';
import {
  ArrowUpRight,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { AnyPCellParams, Language, TechFile } from '../types/vlsi';
import { generatePCell } from '../engine/pcellGenerator';
import {
  getPdkPassiveCatalog,
  solveCapacitorGeometry,
  solveResistorGeometry,
} from '../data/pdkDeviceCatalog';

interface LivePCellEditorPopoverProps {
  lang: Language;
  tech: TechFile;
  params: AnyPCellParams;
  title: string;
  sharedInstanceCount?: number;
  scope?: 'this' | 'all';
  onChangeScope?: (next: 'this' | 'all') => void;
  onChangeParams: (next: AnyPCellParams) => void;
  onEnterEditInPlace?: () => void;
  onClose: () => void;
  isCompactMobile?: boolean;
}

const KIND_LABELS: Record<AnyPCellParams['kind'], { en: string; tr: string }> = {
  mosfet: { en: 'MOSFET PCell', tr: 'MOSFET PCell' },
  diff_pair: { en: 'Common-Centroid Diff Pair', tr: 'Common-Centroid Dif. Çift' },
  current_mirror: { en: 'Interdigitated Mirror', tr: 'Akım Aynası PCell' },
  guard_ring: { en: 'Guard Ring PCell', tr: 'Koruma Halkası PCell' },
  substrate_tap: { en: 'Substrate Tap PCell', tr: 'Alttaş Bağlantısı PCell' },
  mom_cap: { en: 'MOM Finger Cap PCell', tr: 'MOM Kapasitör PCell' },
  mim_cap: { en: 'MIM Capacitor PCell', tr: 'MIM Kapasitör PCell' },
  poly_res: { en: 'Poly Resistor PCell', tr: 'Poly Direnç PCell' },
};

interface StepperSliderProps {
  label: string;
  sublabel?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  testIdPrefix?: string;
  onChange: (v: number) => void;
}

const StepperSlider: React.FC<StepperSliderProps> = ({
  label,
  sublabel,
  value,
  min,
  max,
  step = 1,
  unit = '',
  testIdPrefix,
  onChange,
}) => {
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-200 truncate">{label}</span>
        <div className="flex items-center gap-1 shrink-0">
          {sublabel && (
            <span className="font-mono text-[10px] text-slate-400 mr-1">{sublabel}</span>
          )}
          <button
            type="button"
            data-testid={testIdPrefix ? `${testIdPrefix}-dec` : undefined}
            onClick={() => onChange(clamp(value - step))}
            disabled={value <= min}
            className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 border border-slate-700 text-slate-200 font-bold flex items-center justify-center cursor-pointer"
          >
            −
          </button>
          <input
            type="number"
            data-testid={testIdPrefix ? `${testIdPrefix}-input` : undefined}
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => {
              const parsed = parseInt(e.target.value, 10);
              if (!Number.isNaN(parsed)) onChange(clamp(parsed));
            }}
            className="w-12 h-6 bg-slate-950 border border-slate-700 focus:border-fuchsia-400 rounded px-1 text-center font-mono font-bold text-amber-300 text-[11px] focus:outline-none"
          />
          <button
            type="button"
            data-testid={testIdPrefix ? `${testIdPrefix}-inc` : undefined}
            onClick={() => onChange(clamp(value + step))}
            disabled={value >= max}
            className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 border border-slate-700 text-slate-200 font-bold flex items-center justify-center cursor-pointer"
          >
            +
          </button>
          {unit && <span className="font-mono text-[10px] text-slate-400 min-w-[12px]">{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(clamp(parseInt(e.target.value, 10) || min))}
        className="w-full h-1.5 accent-fuchsia-400 cursor-pointer"
      />
    </div>
  );
};

interface ToggleChipProps {
  label: string;
  active: boolean;
  accent?: 'fuchsia' | 'emerald' | 'amber' | 'sky';
  testId?: string;
  onClick: () => void;
}

const ToggleChip: React.FC<ToggleChipProps> = ({
  label,
  active,
  accent = 'fuchsia',
  testId,
  onClick,
}) => {
  const activeCls =
    accent === 'emerald'
      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
      : accent === 'amber'
      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
      : accent === 'sky'
      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
      : 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200';
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
        active
          ? activeCls
          : 'bg-slate-950/75 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
      }`}
    >
      <span className="truncate">{label}</span>
      <span
        className={`w-2 h-2 rounded-full shrink-0 ${
          active ? 'bg-current shadow-[0_0_6px_currentColor]' : 'bg-slate-700'
        }`}
      />
    </button>
  );
};

export const LivePCellEditorPopover: React.FC<LivePCellEditorPopoverProps> = ({
  lang,
  tech,
  params,
  title,
  sharedInstanceCount = 1,
  scope = 'this',
  onChangeScope,
  onChangeParams,
  onEnterEditInPlace,
  onClose,
  isCompactMobile = false,
}) => {
  const preview = useMemo(() => generatePCell(params, tech), [params, tech]);
  const pdkCatalog = useMemo(() => getPdkPassiveCatalog(tech), [tech]);
  const pdkPolyModels = useMemo(() => {
    const polyOnly = pdkCatalog.resistors.filter((r) => r.layer === 'poly');
    return polyOnly.length > 0 ? polyOnly : pdkCatalog.resistors;
  }, [pdkCatalog]);
  const minL = Math.max(2, tech.layers.poly.minWidthLambda || 2);
  const kindTitle = KIND_LABELS[params.kind];

  return (
    <div
      data-testid="live-pcell-editor"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
          return;
        }
        // Let Ctrl+Z / Ctrl+Y reach global Undo/Redo cleanly
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
          return;
        }
        e.stopPropagation();
      }}
      className={`absolute ${
        isCompactMobile
          ? 'bottom-[124px] left-2 right-2 max-h-[60dvh] z-40'
          : 'top-14 right-3 w-[min(368px,calc(100%-24px))] max-h-[calc(100%-190px)] z-30'
      } bg-slate-900/98 border-2 border-fuchsia-400/80 rounded-2xl shadow-[0_24px_65px_rgba(0,0,0,0.82)] backdrop-blur-xl text-xs text-slate-100 flex flex-col overflow-hidden vlsi-popover-in`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-fuchsia-500 to-indigo-600 flex items-center justify-center shrink-0 shadow">
            <Sliders className="w-3.5 h-3.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-bold text-[12px] text-white leading-tight">
              <span className="truncate">{lang === 'en' ? kindTitle.en : kindTitle.tr}</span>
              <span className="px-1.5 py-0.2 rounded bg-fuchsia-500/20 border border-fuchsia-400/45 text-[9.5px] font-mono text-fuchsia-200 shrink-0">
                {title}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 font-mono truncate">
              {preview.widthLambda}×{preview.heightLambda}λ ({preview.widthUm}×{preview.heightUm} µm) ·{' '}
              {lang === 'en' ? 'Live in-place update' : 'Canlı yerinde güncelleme'}
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="live-pcell-editor-close"
          onClick={onClose}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
          aria-label={lang === 'en' ? 'Close PCell Editor' : 'PCell Editörünü Kapat'}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Live Summary Badges + Optional Shared-Master Scope Toggle */}
      <div className="px-3.5 py-2 bg-slate-950/50 border-b border-slate-800/80 space-y-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {preview.summaryBadges.map((b, idx) => (
            <span
              key={idx}
              className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700/80 text-[10px] font-mono text-slate-200"
            >
              <span className="text-slate-400">{b.label}: </span>
              <strong className="text-sky-300">{b.value}</strong>
            </span>
          ))}
        </div>

        {sharedInstanceCount > 1 && onChangeScope && (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[10.5px] text-amber-200/90 font-semibold">
              {lang === 'en'
                ? `${sharedInstanceCount} instances share this master:`
                : `${sharedInstanceCount} örnek bu ana hücreyi paylaşıyor:`}
            </span>
            <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              <button
                type="button"
                data-testid="pcell-edit-scope-this"
                onClick={() => onChangeScope('this')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                  scope === 'this'
                    ? 'bg-fuchsia-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lang === 'en' ? 'This only' : 'Sadece bu'}
              </button>
              <button
                type="button"
                data-testid="pcell-edit-scope-all"
                onClick={() => onChangeScope('all')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                  scope === 'all'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lang === 'en' ? `All (${sharedInstanceCount})` : `Tümü (${sharedInstanceCount})`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Parameter Body */}
      <div className="p-3.5 overflow-y-auto space-y-3">
        {/* 1. MULTI-FINGER MOSFET */}
        {params.kind === 'mosfet' && (
          <>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                data-testid="pcell-edit-type-nmos"
                onClick={() => onChangeParams({ ...params, mosType: 'nmos' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.mosType === 'nmos'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                NMOS (P-Sub)
              </button>
              <button
                type="button"
                data-testid="pcell-edit-type-pmos"
                onClick={() => onChangeParams({ ...params, mosType: 'pmos' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.mosType === 'pmos'
                    ? 'bg-amber-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                PMOS (N-Well)
              </button>
            </div>

            <StepperSlider
              label={lang === 'en' ? 'Fingers (NF)' : 'Parmak Sayısı (NF)'}
              sublabel={`W_tot=${(params.wPerFingerLambda * params.fingers * tech.lambdaUm).toFixed(2)}µm`}
              value={params.fingers}
              min={1}
              max={16}
              testIdPrefix="pcell-edit-fingers"
              onChange={(fingers) => onChangeParams({ ...params, fingers })}
            />

            <StepperSlider
              label={lang === 'en' ? 'Width / Finger (W)' : 'Parmak Genişliği (W)'}
              sublabel={`${(params.wPerFingerLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.wPerFingerLambda}
              min={4}
              max={60}
              unit="λ"
              testIdPrefix="pcell-edit-w"
              onChange={(wPerFingerLambda) => onChangeParams({ ...params, wPerFingerLambda })}
            />

            <StepperSlider
              label={lang === 'en' ? 'Gate Length (L)' : 'Kapı Uzunluğu (L)'}
              sublabel={`${(params.lLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.lLambda}
              min={minL}
              max={20}
              unit="λ"
              testIdPrefix="pcell-edit-l"
              onChange={(lLambda) => onChangeParams({ ...params, lLambda })}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-0.5">
              <ToggleChip
                label={lang === 'en' ? 'Dummy Gates' : 'Dummy Kapı'}
                active={params.dummyGates}
                accent="fuchsia"
                testId="pcell-edit-dummy-toggle"
                onClick={() => onChangeParams({ ...params, dummyGates: !params.dummyGates })}
              />
              <ToggleChip
                label={lang === 'en' ? 'Route S/D' : 'S/D Metal'}
                active={params.routeSdMetal}
                accent="sky"
                testId="pcell-edit-routesd-toggle"
                onClick={() => onChangeParams({ ...params, routeSdMetal: !params.routeSdMetal })}
              />
              <ToggleChip
                label={lang === 'en' ? 'Guard Ring' : 'Koruma Halkası'}
                active={params.guardRing}
                accent="emerald"
                testId="pcell-edit-guard-toggle"
                onClick={() => onChangeParams({ ...params, guardRing: !params.guardRing })}
              />
            </div>

            {/* Optional Pin Labels */}
            <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-800/80">
              {(
                [
                  { key: 'gateLabel', title: 'Gate (G)', def: 'G' },
                  { key: 'drainLabel', title: 'Drain (D)', def: 'D' },
                  { key: 'sourceLabel', title: 'Source (S)', def: 'S' },
                ] as const
              ).map((pin) => (
                <label key={pin.key} className="flex flex-col gap-0.5 text-[10px]">
                  <span className="text-slate-400 font-semibold">{pin.title}</span>
                  <input
                    type="text"
                    value={params[pin.key] ?? pin.def}
                    maxLength={18}
                    onChange={(e) =>
                      onChangeParams({
                        ...params,
                        [pin.key]: e.target.value,
                      })
                    }
                    className="bg-slate-950 border border-slate-700 focus:border-fuchsia-400 rounded px-1.5 py-1 font-mono text-[10.5px] text-sky-200 focus:outline-none"
                  />
                </label>
              ))}
            </div>
          </>
        )}

        {/* 2. COMMON-CENTROID DIFF PAIR */}
        {params.kind === 'diff_pair' && (
          <>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, mosType: 'nmos' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.mosType === 'nmos' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                NMOS
              </button>
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, mosType: 'pmos' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.mosType === 'pmos' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                PMOS
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, pattern: 'abba' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.pattern === 'abba' ? 'bg-fuchsia-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                1D ABBA
              </button>
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, pattern: 'quad_2d' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.pattern === 'quad_2d' ? 'bg-fuchsia-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                2D Quad (AB/BA)
              </button>
            </div>

            <StepperSlider
              label={lang === 'en' ? 'Width / Finger (W)' : 'Parmak Genişliği (W)'}
              sublabel={`${(params.wPerFingerLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.wPerFingerLambda}
              min={4}
              max={48}
              unit="λ"
              testIdPrefix="pcell-edit-w"
              onChange={(wPerFingerLambda) => onChangeParams({ ...params, wPerFingerLambda })}
            />

            <StepperSlider
              label={lang === 'en' ? 'Gate Length (L)' : 'Kapı Uzunluğu (L)'}
              sublabel={`${(params.lLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.lLambda}
              min={minL}
              max={16}
              unit="λ"
              testIdPrefix="pcell-edit-l"
              onChange={(lLambda) => onChangeParams({ ...params, lLambda })}
            />

            <div className="grid grid-cols-2 gap-1.5">
              <ToggleChip
                label={lang === 'en' ? 'Dummy Gates' : 'Dummy Kapı'}
                active={params.dummyGates}
                testId="pcell-edit-dummy-toggle"
                onClick={() => onChangeParams({ ...params, dummyGates: !params.dummyGates })}
              />
              <ToggleChip
                label={lang === 'en' ? 'Guard Ring' : 'Koruma Halkası'}
                active={params.guardRing}
                accent="emerald"
                testId="pcell-edit-guard-toggle"
                onClick={() => onChangeParams({ ...params, guardRing: !params.guardRing })}
              />
            </div>
          </>
        )}

        {/* 3. INTERDIGITATED CURRENT MIRROR */}
        {params.kind === 'current_mirror' && (
          <>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, mosType: 'nmos' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.mosType === 'nmos' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                NMOS
              </button>
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, mosType: 'pmos' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.mosType === 'pmos' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                PMOS
              </button>
            </div>

            <StepperSlider
              label={lang === 'en' ? 'Ref Fingers (M)' : 'Ref Parmak (M)'}
              value={params.refFingers}
              min={1}
              max={8}
              testIdPrefix="pcell-edit-ref"
              onChange={(refFingers) => onChangeParams({ ...params, refFingers })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Output Fingers (N)' : 'Çıkış Parmak (N)'}
              sublabel={`${params.refFingers}:${params.outFingers}`}
              value={params.outFingers}
              min={1}
              max={16}
              testIdPrefix="pcell-edit-out"
              onChange={(outFingers) => onChangeParams({ ...params, outFingers })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Width / Finger (W)' : 'Parmak Genişliği (W)'}
              sublabel={`${(params.wPerFingerLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.wPerFingerLambda}
              min={4}
              max={48}
              unit="λ"
              onChange={(wPerFingerLambda) => onChangeParams({ ...params, wPerFingerLambda })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Gate Length (L)' : 'Kapı Uzunluğu (L)'}
              sublabel={`${(params.lLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.lLambda}
              min={minL}
              max={16}
              unit="λ"
              onChange={(lLambda) => onChangeParams({ ...params, lLambda })}
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <ToggleChip
                label={lang === 'en' ? 'Diode Tie' : 'Diyot Bağlı'}
                active={params.diodeConnected}
                accent="sky"
                onClick={() => onChangeParams({ ...params, diodeConnected: !params.diodeConnected })}
              />
              <ToggleChip
                label={lang === 'en' ? 'Dummy Gates' : 'Dummy Kapı'}
                active={params.dummyGates}
                onClick={() => onChangeParams({ ...params, dummyGates: !params.dummyGates })}
              />
              <ToggleChip
                label={lang === 'en' ? 'Guard Ring' : 'Koruma Halkası'}
                active={params.guardRing}
                accent="emerald"
                onClick={() => onChangeParams({ ...params, guardRing: !params.guardRing })}
              />
            </div>
          </>
        )}

        {/* 4. GUARD RING */}
        {params.kind === 'guard_ring' && (
          <>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, tapType: 'ptap' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.tapType === 'ptap' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                P-Tap (GND)
              </button>
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, tapType: 'ntap' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.tapType === 'ntap' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                N-Tap (VDD)
              </button>
            </div>
            <StepperSlider
              label={lang === 'en' ? 'Inner Width' : 'İç Genişlik'}
              value={params.innerWidthLambda}
              min={8}
              max={140}
              step={2}
              unit="λ"
              onChange={(innerWidthLambda) => onChangeParams({ ...params, innerWidthLambda })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Inner Height' : 'İç Yükseklik'}
              value={params.innerHeightLambda}
              min={8}
              max={140}
              step={2}
              unit="λ"
              onChange={(innerHeightLambda) => onChangeParams({ ...params, innerHeightLambda })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Ring Width' : 'Halka Kalınlığı'}
              value={params.ringWidthLambda}
              min={4}
              max={12}
              unit="λ"
              onChange={(ringWidthLambda) => onChangeParams({ ...params, ringWidthLambda })}
            />
          </>
        )}

        {/* 5. SUBSTRATE / N-WELL TAP */}
        {params.kind === 'substrate_tap' && (
          <>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, tapType: 'ptap' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.tapType === 'ptap' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                P-Tap (GND)
              </button>
              <button
                type="button"
                onClick={() => onChangeParams({ ...params, tapType: 'ntap' })}
                className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                  params.tapType === 'ntap' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                N-Tap (VDD)
              </button>
            </div>
            <StepperSlider
              label={lang === 'en' ? 'Contact Columns' : 'Kontak Sütunu'}
              value={params.cols}
              min={1}
              max={4}
              onChange={(cols) => onChangeParams({ ...params, cols })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Contact Rows' : 'Kontak Satırı'}
              value={params.rows}
              min={1}
              max={4}
              onChange={(rows) => onChangeParams({ ...params, rows })}
            />
          </>
        )}

        {/* 6. MOM FINGER CAPACITOR */}
        {params.kind === 'mom_cap' && (
          <>
            <StepperSlider
              label={lang === 'en' ? 'Fingers' : 'Parmak Sayısı'}
              value={params.fingers}
              min={4}
              max={24}
              step={2}
              testIdPrefix="pcell-edit-fingers"
              onChange={(fingers) => onChangeParams({ ...params, fingers })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Finger Length' : 'Parmak Uzunluğu'}
              value={params.fingerLengthLambda}
              min={12}
              max={72}
              step={2}
              unit="λ"
              onChange={(fingerLengthLambda) => onChangeParams({ ...params, fingerLengthLambda })}
            />
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-slate-300">
                {lang === 'en' ? 'Metal Stack Levels' : 'Metal Katman Yığını'}
              </div>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
                {([1, 2, 3] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => onChangeParams({ ...params, metalLevels: lvl })}
                    className={`py-1 rounded-md font-bold text-[11px] transition cursor-pointer ${
                      params.metalLevels === lvl
                        ? 'bg-sky-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {lvl === 1 ? 'M1' : lvl === 2 ? 'M1–M2' : 'M1–M3'}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* 7. MIM CAPACITOR */}
        {params.kind === 'mim_cap' && (
          <>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-slate-400 mr-0.5">
                {lang === 'en' ? 'Target:' : 'Hedef:'}
              </span>
              {[10, 25, 50, 100, 200].map((targetF) => (
                <button
                  key={targetF}
                  type="button"
                  onClick={() => {
                    const model =
                      pdkCatalog.capacitors.find((c) => c.topology === 'mim') ??
                      pdkCatalog.capacitors[0];
                    if (!model) return;
                    const solved = solveCapacitorGeometry(targetF, model, tech);
                    onChangeParams({
                      ...params,
                      widthLambda: solved.widthLambda ?? params.widthLambda,
                      lengthLambda: solved.lengthLambda ?? params.lengthLambda,
                    });
                  }}
                  className="px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500 text-sky-200 hover:text-slate-950 font-mono font-bold text-[10px] transition cursor-pointer"
                >
                  {targetF}fF
                </button>
              ))}
            </div>
            <StepperSlider
              label={lang === 'en' ? 'Plate Width (W)' : 'Plaka Genişliği (W)'}
              sublabel={`${(params.widthLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.widthLambda}
              min={6}
              max={80}
              step={2}
              unit="λ"
              onChange={(widthLambda) => onChangeParams({ ...params, widthLambda })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Plate Length (L)' : 'Plaka Uzunluğu (L)'}
              sublabel={`${(params.lengthLambda * tech.lambdaUm).toFixed(2)}µm`}
              value={params.lengthLambda}
              min={6}
              max={80}
              step={2}
              unit="λ"
              onChange={(lengthLambda) => onChangeParams({ ...params, lengthLambda })}
            />
          </>
        )}

        {/* 8. SERPENTINE POLY RESISTOR */}
        {params.kind === 'poly_res' && (
          <>
            <div className="space-y-1">
              <label className="text-[10px] text-slate-400 font-semibold block">
                {lang === 'en' ? 'PDK Resistor Model' : 'PDK Direnç Modeli'}
              </label>
              <select
                value={
                  pdkPolyModels.find((m) => m.pdkModelName === params.pdkModelName)?.id ??
                  pdkPolyModels[0]?.id ??
                  ''
                }
                onChange={(e) => {
                  const m = pdkPolyModels.find((x) => x.id === e.target.value);
                  if (!m) return;
                  onChangeParams({
                    ...params,
                    sheetResOverrideOhmPerSq: m.sheetResOhmPerSq,
                    contactResOhm: m.contactResOhm,
                    pdkModelName: m.pdkModelName,
                  });
                }}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[10.5px] text-slate-100"
              >
                {pdkPolyModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-slate-400 mr-0.5">
                {lang === 'en' ? 'Target:' : 'Hedef:'}
              </span>
              {[
                { label: '1kΩ', val: 1000 },
                { label: '5kΩ', val: 5000 },
                { label: '10kΩ', val: 10000 },
                { label: '50kΩ', val: 50000 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const m =
                      pdkPolyModels.find((x) => x.pdkModelName === params.pdkModelName) ??
                      pdkPolyModels[0];
                    if (!m) return;
                    const solved = solveResistorGeometry(preset.val, m, tech);
                    onChangeParams({
                      ...params,
                      strips: Math.max(2, Math.min(16, solved.strips)),
                      stripLengthLambda: Math.max(10, Math.min(64, solved.stripLengthLambda)),
                      stripWidthLambda: Math.max(2, Math.min(10, solved.stripWidthLambda)),
                      sheetResOverrideOhmPerSq: m.sheetResOhmPerSq,
                      contactResOhm: m.contactResOhm,
                      pdkModelName: m.pdkModelName,
                    });
                  }}
                  className="px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500 text-rose-200 hover:text-white font-mono font-bold text-[10px] transition cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <StepperSlider
              label={lang === 'en' ? 'Serpentine Strips' : 'Serpantin Şerit Sayısı'}
              value={params.strips}
              min={2}
              max={16}
              testIdPrefix="pcell-edit-strips"
              onChange={(strips) => onChangeParams({ ...params, strips })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Strip Length' : 'Şerit Uzunluğu'}
              value={params.stripLengthLambda}
              min={10}
              max={64}
              step={2}
              unit="λ"
              onChange={(stripLengthLambda) => onChangeParams({ ...params, stripLengthLambda })}
            />
            <StepperSlider
              label={lang === 'en' ? 'Strip Width' : 'Şerit Genişliği'}
              value={params.stripWidthLambda}
              min={2}
              max={10}
              unit="λ"
              onChange={(stripWidthLambda) => onChangeParams({ ...params, stripWidthLambda })}
            />
            <ToggleChip
              label={lang === 'en' ? 'Dummy Poly Strips (OPC Etch Match)' : 'Dummy Poly Şeritleri (Aşındırma Dengesi)'}
              active={params.dummyStrips}
              onClick={() => onChangeParams({ ...params, dummyStrips: !params.dummyStrips })}
            />
          </>
        )}
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 min-w-0">
          <Sparkles className="w-3 h-3 text-fuchsia-400 shrink-0" />
          <span className="truncate">
            {lang === 'en'
              ? 'Center-anchored · Ctrl+Z to undo'
              : 'Merkez sabit · Geri almak için Ctrl+Z'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onEnterEditInPlace && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEnterEditInPlace();
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 font-semibold text-[10.5px] cursor-pointer"
              title={
                lang === 'en'
                  ? 'Open raw polygon Edit-in-Place (X)'
                  : 'Ham poligonları Yerinde Düzenle (X)'
              }
            >
              <ArrowUpRight className="w-3 h-3" />
              <span>{lang === 'en' ? 'Polygons (X)' : 'Poligon (X)'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold text-[11px] shadow cursor-pointer"
          >
            {lang === 'en' ? 'Done' : 'Tamam'}
          </button>
        </div>
      </div>
    </div>
  );
};
