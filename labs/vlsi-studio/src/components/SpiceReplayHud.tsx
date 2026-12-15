/**
 * ============================================================================
 * REPLAY SPICE ON SILICON — FLOATING TRANSPORT & TELEMETRY HUD
 * ============================================================================
 * Sleek non-blocking playback bar anchored at the bottom-center of the 2D
 * Silicon Layout Canvas while replaying real ngspice-46 BSIM4 / MNA .TRAN
 * waveforms directly on the physical wires, gates, and MOSFET channels.
 * ============================================================================
 */

import React, { useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  Box,
  HelpCircle,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Sparkles,
  Tag,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  formatReplayTime,
  SpiceReplayFrame,
  SpiceReplaySummary,
} from '../engine/spiceReplayEngine';
import {
  CompiledVectorCycle,
  decodeBusValuesFromVoltages,
  findActiveVectorCycle,
} from '../engine/digitalVectorEngine';

export interface SpiceReplayOptions {
  showVoltageTags: boolean;
  showCurrentParticles: boolean;
  electronFlow: boolean;
  acSmallSignalFlow: boolean;
  boostAnalogContrast: boolean;
}

export interface SpiceReplayHudProps {
  lang: Language;
  frame: SpiceReplayFrame;
  summary: SpiceReplaySummary;
  engineLabel: string;
  programCycles?: CompiledVectorCycle[];
  inputNets?: string[];
  outputNets?: string[];
  isPlaying: boolean;
  loop: boolean;
  speed: 0.15 | 0.5 | 1 | 2;
  options: SpiceReplayOptions;
  onTogglePlay: () => void;
  onSeekFrac: (frac: number) => void;
  onStepFrame: (delta: -1 | 1) => void;
  onToggleLoop: () => void;
  onChangeSpeed: (speed: 0.15 | 0.5 | 1 | 2) => void;
  onChangeOptions: (next: Partial<SpiceReplayOptions>) => void;
  onOpen3DWalk?: () => void;
  onClose: () => void;
}

export const SpiceReplayHud: React.FC<SpiceReplayHudProps> = ({
  lang,
  frame,
  summary,
  engineLabel,
  programCycles,
  inputNets = [],
  outputNets = [],
  isPlaying,
  loop,
  speed,
  options,
  onTogglePlay,
  onSeekFrac,
  onStepFrame,
  onToggleLoop,
  onChangeSpeed,
  onChangeOptions,
  onOpen3DWalk,
  onClose,
}) => {
  const [showGuide, setShowGuide] = useState(false);

  const totalEndNs = summary.tStartNs + summary.durationNs;
  const iddStr =
    frame.iddUa >= 1000
      ? `${(frame.iddUa / 1000).toFixed(2)} mA`
      : frame.iddUa >= 10
      ? `${frame.iddUa.toFixed(1)} µA`
      : `${frame.iddUa.toFixed(2)} µA`;
  const powStr =
    frame.powerUw >= 1000
      ? `${(frame.powerUw / 1000).toFixed(2)} mW`
      : `${frame.powerUw.toFixed(1)} µW`;

  const isPowerSpikeNow =
    summary.peakIddUa > 5 && frame.iddUa >= summary.peakIddUa * 0.55;

  const activeCycle = findActiveVectorCycle(programCycles, frame.timeNs);
  const liveOutputBuses = decodeBusValuesFromVoltages(
    frame.nodeVoltages,
    frame.vdd,
    inputNets,
    outputNets
  ).filter((b) => !b.isInput);
  const showBusStrip = Boolean(
    activeCycle || liveOutputBuses.some((b) => b.width >= 2)
  );

  return (
    <div
      data-testid="spice-replay-hud"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-[min(780px,calc(100%-20px))] rounded-2xl bg-slate-950/92 border border-amber-400/50 shadow-[0_18px_55px_rgba(0,0,0,0.78),0_0_24px_rgba(251,191,36,0.16)] backdrop-blur-xl text-slate-100 select-none"
    >
      {/* Optional Beginner Plain-Language Guide Popover */}
      {showGuide && (
        <div
          data-testid="spice-replay-guide-popover"
          className="absolute bottom-full mb-2 right-0 w-[min(420px,92vw)] rounded-2xl bg-slate-900/98 border border-amber-400/50 shadow-2xl p-3.5 text-[11px] leading-relaxed space-y-2 z-40"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
            <span className="font-extrabold text-amber-300 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" />
              {lang === 'en'
                ? 'What Am I Seeing? — Real SPICE on Silicon'
                : 'Ne İzliyorum? — Silikon Üstünde Gerçek SPICE'}
            </span>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <ul className="space-y-1.5 text-slate-300">
            <li>
              <b className="text-sky-300">{lang === 'en' ? 'Color = Voltage V(t):' : 'Renk = Voltaj V(t):'}</b>{' '}
              {lang === 'en'
                ? 'Every real metal, poly & diffusion shape shows its exact SPICE voltage: 0 V (sapphire blue) → VDD/2 (magenta) → VDD (radiant gold).'
                : 'Her metal, poly ve difüzyon yolu tam SPICE voltajını gösterir: 0 V (safir mavi) → VDD/2 (mor) → VDD (parlak altın).'}
            </li>
            <li>
              <b className="text-cyan-300">{lang === 'en' ? 'Standing & Drifting Carriers = Current I(t):' : 'Duran & Akan Yükler = Akım I(t):'}</b>{' '}
              {lang === 'en'
                ? 'Charge carriers rest calmly inside every metal wire when I = 0, glide smoothly forward/back with velocity tails proportional to I(t), stream in straight parallel lanes across full MOSFET width W (with top-down inversion charge density & Drain ΔL pinch-off strip), and induce Maxwell E-field inside MIM capacitors.'
                : 'Akım 0 iken yükler her metal yolda sakince durur; I(t) ile orantılı hız kuyruklarıyla ileri-geri kayar, MOSFET kanal genişliği W boyunca paralel şeritler hâlinde (üstten inversiyon yoğunluk gradyanı ve Drain ΔL pinch-off şeridiyle) akar ve MIM kapasitörlerde Maxwell elektrik alanı oluşturur.'}
            </li>
            <li>
              <b className="text-emerald-300">{lang === 'en' ? 'e⁻ / I⁺ & AC ΔI (Q-Point Subtraction):' : 'e⁻ / I⁺ ve AC ΔI (Küçük-Sinyal Modu):'}</b>{' '}
              {lang === 'en'
                ? 'Toggle Electrons (e⁻) vs Conventional (I⁺) anytime. On DC-biased analog circuits (like Op-Amps), click AC ΔI to subtract DC bias and watch electrons rock purely back-and-forth around Q-point — revealing virtual AC grounds!'
                : 'Elektron (e⁻) ve Geleneksel Akım (I⁺) arasında geçin. Op-Amp gibi DC kutuplanmış analog devrelerde AC ΔI ile DC akımı çıkarıp elektronların sadece ileri-geri salınımını ve sanal AC toprağı görün!'}
            </li>
          </ul>
        </div>
      )}

      <div className="px-2.5 sm:px-3 py-2 sm:py-2.5 space-y-1.5 sm:space-y-2">
        {/* Top Row: Live Status + Telemetry + Legend + Overlay Toggles + Close */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-[9.5px] sm:text-[10px] font-mono font-extrabold text-amber-200 whitespace-nowrap">
              <Zap className="w-3 h-3 text-amber-300 shrink-0" />
              <span className="sm:hidden">SPICE</span>
              <span className="hidden sm:inline">{lang === 'en' ? 'SPICE ON SILICON' : 'SİLİKONDA SPICE'}</span>
            </span>
            <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/80 font-mono text-[9.5px] text-cyan-300 truncate max-w-[160px]">
              {engineLabel}
            </span>
            <span
              data-testid="spice-replay-time-readout"
              className="font-mono text-[10.5px] sm:text-[11px] font-extrabold text-white whitespace-nowrap"
            >
              {formatReplayTime(frame.timeNs)}{' '}
              <span className="text-slate-500 font-normal">/ {formatReplayTime(totalEndNs)}</span>
            </span>
            <span
              className={`font-mono tabular-nums text-[10px] sm:text-[10.5px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap transition ${
                isPowerSpikeNow
                  ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
                  : 'bg-slate-900/90 border-slate-800 text-rose-300'
              }`}
              title={lang === 'en' ? 'Instantaneous supply current & dynamic power' : 'Anlık besleme akımı ve güç'}
            >
              I<sub>DD</sub>={iddStr}
              <span className="hidden sm:inline"> · {powStr}</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Compact Continuous Voltage Colorbar */}
            <div
              className={`hidden md:flex items-center gap-1 px-2 py-0.5 rounded-lg border font-mono text-[9px] ${
                options.boostAnalogContrast
                  ? 'bg-fuchsia-950/60 border-fuchsia-500/50 text-fuchsia-200'
                  : 'bg-slate-900/90 border-slate-800 text-slate-300'
              }`}
              title={
                options.boostAnalogContrast
                  ? lang === 'en'
                    ? 'Relative per-net AC swing colormap (ΔV contrast enabled)'
                    : 'Düğüm başına bağıl AC salınım skalası (ΔV kontrast açık)'
                  : lang === 'en'
                  ? 'Continuous absolute silicon voltage colormap (0V to VDD)'
                  : 'Sürekli mutlak silikon voltaj renk skalası (0V - VDD)'
              }
            >
              <span className="text-sky-300">
                {options.boostAnalogContrast ? 'min' : '0V'}
              </span>
              <span
                className="w-16 h-2 rounded-full inline-block"
                style={{
                  background:
                    'linear-gradient(90deg, #0ea5e9 0%, #6366f1 35%, #d946ef 50%, #f97316 78%, #facc15 100%)',
                }}
              />
              <span className="text-amber-300">
                {options.boostAnalogContrast ? 'max ΔV' : `${frame.vdd.toFixed(1)}V`}
              </span>
            </div>

            {/* Overlay Toggles */}
            <button
              type="button"
              data-testid="spice-replay-toggle-tags"
              onClick={() => onChangeOptions({ showVoltageTags: !options.showVoltageTags })}
              className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition cursor-pointer ${
                options.showVoltageTags
                  ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
              title={lang === 'en' ? 'Toggle floating V(t) voltage probe badges on nets' : 'Düğümlerdeki canlı V(t) etiketlerini aç/kapat'}
            >
              <Tag className="w-3 h-3" />
              <span>V(t)</span>
            </button>

            <button
              type="button"
              data-testid="spice-replay-toggle-particles"
              onClick={() =>
                onChangeOptions({ showCurrentParticles: !options.showCurrentParticles })
              }
              className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition cursor-pointer ${
                options.showCurrentParticles
                  ? options.electronFlow
                    ? 'bg-cyan-500/20 border-cyan-400/65 text-cyan-200'
                    : 'bg-yellow-400/20 border-yellow-400/65 text-yellow-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? 'Toggle Falstad-style moving current particles along silicon wires & MOSFET channels'
                  : 'Silikon yollar ve MOSFET kanallarında hareketli akım parçacıklarını aç/kapat'
              }
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  options.showCurrentParticles
                    ? options.electronFlow
                      ? 'bg-cyan-300'
                      : 'bg-yellow-300'
                    : 'bg-slate-600'
                }`}
              />
              <span>I(t)</span>
            </button>

            {options.showCurrentParticles && (
              <>
                <button
                  type="button"
                  data-testid="spice-replay-toggle-flow-dir"
                  onClick={() => onChangeOptions({ electronFlow: !options.electronFlow })}
                  className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 transition cursor-pointer ${
                    options.electronFlow
                      ? 'bg-cyan-500/20 border-cyan-400/65 text-cyan-200'
                      : 'bg-yellow-500/15 border-yellow-400/50 text-yellow-200'
                  }`}
                  title={
                    options.electronFlow
                      ? lang === 'en'
                        ? 'Showing Electron Flow (e⁻, negative to positive) — click for Conventional I⁺'
                        : 'Elektron Akışı (e⁻, eksiden artıya) — Geleneksel I⁺ için tıklayın'
                      : lang === 'en'
                      ? 'Showing Conventional Current (I⁺, VDD to GND) — click for Electron Flow e⁻'
                      : 'Geleneksel Akım (I⁺, VDD → GND) — Elektron Akışı e⁻ için tıklayın'
                  }
                >
                  <ArrowRightLeft className="w-2.5 h-2.5" />
                  <span>{options.electronFlow ? 'e⁻' : 'I⁺'}</span>
                </button>

                <button
                  type="button"
                  data-testid="spice-replay-toggle-ac-flow"
                  disabled={!summary.hasDcBiasAcSignal}
                  onClick={() => {
                    if (!summary.hasDcBiasAcSignal) return;
                    onChangeOptions({ acSmallSignalFlow: !options.acSmallSignalFlow });
                  }}
                  className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold flex items-center gap-1 transition ${
                    !summary.hasDcBiasAcSignal
                      ? 'bg-slate-900/50 border-slate-800/70 text-slate-600 cursor-not-allowed opacity-60'
                      : options.acSmallSignalFlow
                      ? 'bg-emerald-500/25 border-emerald-400/70 text-emerald-200 cursor-pointer'
                      : 'bg-slate-900 border-emerald-500/40 text-emerald-300/85 hover:text-emerald-200 cursor-pointer'
                  }`}
                  title={
                    !summary.hasDcBiasAcSignal
                      ? lang === 'en'
                        ? 'AC ΔI is for DC-biased analog circuits (Op-Amp / Diff-Pair) — digital CMOS gates already have I_DC = 0 at rest!'
                        : 'AC ΔI, DC kutuplanmış analog devreler (Op-Amp / Fark Yükselteci) içindir — dijital CMOS kapılarda bekleme akımı zaten 0\'dır!'
                      : lang === 'en'
                      ? 'Small-Signal AC Mode (ΔI = I(t) − I_DC): subtract DC bias so electrons stand at Q-point and oscillate purely back-and-forth!'
                      : 'Küçük-Sinyal AC Modu (ΔI = I(t) − I_DC): DC kutuplama akımını çıkarıp elektronların sadece ileri-geri salınımını gösterir!'
                  }
                >
                  <span>AC ΔI</span>
                </button>
              </>
            )}

            <button
              type="button"
              data-testid="spice-replay-toggle-contrast"
              onClick={() =>
                onChangeOptions({ boostAnalogContrast: !options.boostAnalogContrast })
              }
              className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition cursor-pointer ${
                options.boostAnalogContrast
                  ? 'bg-fuchsia-500/25 border-fuchsia-400/70 text-fuchsia-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
              title={
                lang === 'en'
                  ? 'Amplify small-signal AC voltage contrast per net (ideal for Op-Amp / Diff-Pair sine waves!)'
                  : 'Küçük-sinyal AC salınımları vurgula (Op-Amp / Diferansiyel çift sinüs dalgaları için ideal!)'
              }
            >
              <Sparkles className="w-3 h-3" />
              <span>ΔV</span>
            </button>

            {onOpen3DWalk && (
              <button
                type="button"
                data-testid="spice-replay-open-3d-walk"
                onClick={onOpen3DWalk}
                className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-semibold text-slate-100 flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                title={
                  lang === 'en'
                    ? 'Walk inside this live SPICE Replay in 3D Silicon Explorer (60 FPS voltages & 3D current streams)'
                    : 'Bu canlı SPICE tekrarının içinde 3B Silikon Gezgini ile yürü (60 FPS gerilim & 3B akım akışı)'
                }
              >
                <Box className="w-3 h-3 text-slate-300 shrink-0" />
                <span>{lang === 'en' ? '3D Walk' : '3B Gez'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className={`p-1 rounded-lg border transition cursor-pointer ${
                showGuide
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 border-slate-800 text-amber-300 hover:bg-slate-800'
              }`}
              title={lang === 'en' ? 'What am I seeing?' : 'Ne izliyorum?'}
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              data-testid="spice-replay-exit-btn"
              onClick={onClose}
              className="p-1 rounded-lg bg-slate-900 hover:bg-rose-600/85 border border-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
              title={lang === 'en' ? 'Exit SPICE on Silicon Replay (Esc)' : 'Silikonda SPICE Oynatımından Çık (Esc)'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Live Assembly Instruction & Multi-Bit Silicon Bus Telemetry Strip */}
        {showBusStrip && (
          <div
            data-testid="spice-replay-bus-strip"
            className="flex items-center justify-between gap-2 flex-wrap px-2.5 py-1.5 rounded-xl bg-slate-900/95 border border-slate-800 font-mono text-[11px] tabular-nums"
          >
            <div className="flex items-center gap-2 min-w-0">
              {activeCycle ? (
                <>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/45 text-emerald-300 font-semibold shrink-0">
                    <Terminal className="w-3 h-3 shrink-0" />
                    <span>
                      C{activeCycle.index}/{programCycles?.length ?? 1}
                    </span>
                  </span>
                  <span className="font-bold text-amber-300 shrink-0">
                    {activeCycle.label}
                  </span>
                  {activeCycle.comment && (
                    <span className="text-slate-400 truncate hidden md:inline">
                      — {activeCycle.comment}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-slate-400 font-semibold shrink-0">
                  {lang === 'en' ? 'LIVE BUSES' : 'CANLI VERİ YOLLARI'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {liveOutputBuses.slice(0, 6).map((b) => (
                <span
                  key={b.name}
                  title={`${b.name}[${b.width - 1}:0] = 0b${b.bin}`}
                  className={`px-1.5 py-0.5 rounded border whitespace-nowrap ${
                    b.hasTransition
                      ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                      : 'bg-slate-950 border-slate-800 text-slate-200'
                  }`}
                >
                  <span className="text-slate-400">{b.name}:</span>{' '}
                  <b className={b.hasTransition ? 'text-amber-300' : 'text-sky-300'}>
                    {b.hex}
                  </b>
                  {b.width > 1 && b.value !== null && (
                    <span className="text-slate-400 ml-0.5">({b.value})</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Bottom Row: Full-Width Touch Scrubber on Mobile + Transport & Speed Picker cleanly underneath! */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 shrink-0 order-2 sm:order-none">
            <button
              type="button"
              data-testid="spice-replay-play-btn"
              onClick={onTogglePlay}
              className="px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[11px] flex items-center gap-1 shadow transition cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {isPlaying
                  ? lang === 'en'
                    ? 'Pause'
                    : 'Duraklat'
                  : lang === 'en'
                  ? 'Play'
                  : 'Oynat'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onStepFrame(-1)}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
              title={lang === 'en' ? 'Step backward' : 'Önceki adım'}
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onStepFrame(1)}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
              title={lang === 'en' ? 'Step forward' : 'Sonraki adım'}
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleLoop}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                loop
                  ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                  : 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
              }`}
              title={lang === 'en' ? 'Loop playback' : 'Döngüde oynat'}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Interactive I_DD(t) Sparkline-Annotated Scrubber Track (Full 100% thumb width on mobile!) */}
          <div className="relative order-1 sm:order-none w-full sm:w-auto sm:flex-1 h-9 sm:h-8 rounded-xl bg-slate-900/95 border border-slate-800 overflow-hidden flex items-center px-1.5">
            {/* Background subtle I_DD(t) switching current sparkline */}
            {summary.iddSparkline.length > 2 && (
              <svg
                viewBox="0 0 100 24"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none opacity-60"
              >
                <path
                  d={
                    'M0,24 ' +
                    summary.iddSparkline
                      .map((v, idx) => {
                        const x = (idx / (summary.iddSparkline.length - 1)) * 100;
                        const y = 23 - v * 19;
                        return `L${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ') +
                    ' L100,24 Z'
                  }
                  fill="rgba(244, 63, 94, 0.25)"
                />
                <path
                  d={summary.iddSparkline
                    .map((v, idx) => {
                      const x = (idx / (summary.iddSparkline.length - 1)) * 100;
                      const y = 23 - v * 19;
                      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill="none"
                  stroke="rgba(251, 113, 133, 0.65)"
                  strokeWidth="0.9"
                />
              </svg>
            )}

            {/* Assembly / Vector Cycle Boundary Ticks (click to jump straight to any instruction!) */}
            {programCycles &&
              programCycles.length > 1 &&
              summary.durationNs > 0 &&
              programCycles.map((cyc) => {
                const startFrac = Math.max(
                  0,
                  Math.min(1, (cyc.tStartNs - summary.tStartNs) / summary.durationNs)
                );
                return (
                  <span
                    key={`cyc-tick-${cyc.index}`}
                    style={{ left: `${(startFrac * 100).toFixed(2)}%` }}
                    className="absolute top-0 bottom-0 w-px bg-emerald-400/35 pointer-events-none z-10"
                  />
                );
              })}

            {/* Clickable Red Switching-Spike Quick-Jump Markers */}
            {summary.spikeFracs.map((sf, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSeekFrac(sf)}
                style={{ left: `calc(${(sf * 100).toFixed(2)}% - 4px)` }}
                className="absolute top-0.5 z-20 w-2 h-2 rounded-full bg-rose-400 hover:bg-white ring-2 ring-rose-500/40 cursor-pointer transition-transform hover:scale-125"
                title={
                  lang === 'en'
                    ? `Jump to switching current spike (${formatReplayTime(summary.tStartNs + sf * summary.durationNs)})`
                    : `Anahtarlama akım pikine atla (${formatReplayTime(summary.tStartNs + sf * summary.durationNs)})`
                }
              />
            ))}

            <input
              type="range"
              data-testid="spice-replay-scrubber"
              aria-label={lang === 'en' ? 'SPICE transient replay time' : 'SPICE zaman oynatım çubuğu'}
              min={0}
              max={1}
              step={0.002}
              value={frame.frac}
              onChange={(e) => onSeekFrac(Number(e.target.value))}
              className="relative z-10 w-full accent-amber-400 cursor-pointer bg-transparent"
            />
          </div>

          {/* Slow-Motion Picosecond Playback Speed Selector */}
          <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-800 p-0.5 rounded-lg font-mono text-[10px] shrink-0 order-3 sm:order-none">
            {([0.15, 0.5, 1, 2] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onChangeSpeed(spd)}
                className={`px-1.5 py-1 rounded-md font-bold transition cursor-pointer ${
                  speed === spd
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
                title={
                  spd === 0.15
                    ? lang === 'en'
                      ? 'Ultra slow-motion picosecond playback'
                      : 'Ultra ağır çekim pikosaniye oynatımı'
                    : undefined
                }
              >
                {spd}×
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Clean Visual Legend & Active-Device Telemetry Whisper Strip */}
      <div className="px-2.5 sm:px-3 py-1 border-t border-slate-800/80 bg-slate-900/60 rounded-b-2xl flex items-center justify-between gap-2 text-[9px] sm:text-[9.5px] font-mono text-slate-400">
        <span className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap">
          <Activity className="w-3 h-3 text-amber-300 shrink-0" />
          <span className="hidden sm:inline text-slate-300">
            {lang === 'en' ? 'Color = V(t)' : 'Renk = V(t)'}
          </span>
          <span className="hidden sm:inline text-slate-600">·</span>
          <span
            className={
              options.acSmallSignalFlow
                ? 'text-emerald-300'
                : options.electronFlow
                ? 'text-cyan-300'
                : 'text-yellow-300'
            }
          >
            {options.acSmallSignalFlow
              ? lang === 'en'
                ? options.electronFlow
                  ? 'Dots = AC Δe⁻ (Q-pt)'
                  : 'Dots = AC ΔI (Q-pt)'
                : options.electronFlow
                ? 'Noktalar = AC Δe⁻'
                : 'Noktalar = AC ΔI'
              : options.electronFlow
              ? lang === 'en'
                ? 'Dots = e⁻ Drift'
                : 'Noktalar = e⁻ Sürüklenme'
              : lang === 'en'
              ? 'Dots = Current I(t)'
              : 'Noktalar = Akım I(t)'}
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-emerald-300 whitespace-nowrap">
            {frame.activeMosCount} MOS {lang === 'en' ? 'ON' : 'AÇIK'}
          </span>
          <span
            data-testid="spice-replay-current-source-badge"
            className={`px-1.5 py-0.2 rounded border text-[9px] font-bold whitespace-nowrap shrink-0 ${
              frame.isExactSpiceCurrent
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
            title={
              frame.isExactSpiceCurrent
                ? lang === 'en'
                  ? 'Every MOSFET & passive current comes directly from ngspice-46 BSIM4.8.2 (@m[id], @r[i], @c[i])'
                  : 'Her MOSFET ve pasif akımı doğrudan ngspice-46 BSIM4.8.2 (@m[id], @r[i], @c[i]) çıktısıdır'
                : lang === 'en'
                ? 'Fast preview branch currents estimated from transient node voltages'
                : 'Hızlı önizleme dal akımları düğüm voltajlarından hesaplandı'
            }
          >
            {frame.isExactSpiceCurrent
              ? lang === 'en'
                ? 'EXACT BSIM4 I(t)'
                : 'GERÇEK BSIM4 I(t)'
              : lang === 'en'
              ? 'EST. I(t)'
              : 'TAHMİNİ I(t)'}
          </span>
        </span>
        <span className="hidden 2xl:inline text-slate-500 whitespace-nowrap shrink-0">
          {lang === 'en'
            ? 'Click red spikes or scrub .TRAN scope'
            : 'Kırmızı piklere tıklayın veya .TRAN grafiğinde gezinin'}
        </span>
      </div>
    </div>
  );
};
