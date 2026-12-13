import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Box,
  Boxes,
  Compass,
  ExternalLink,
  Feather,
  Github,
  Layers,
  Palette,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Waypoints,
} from 'lucide-react';
import { APP_VERSION } from '../data/releaseNotes';
import { Language } from '../types/vlsi';

interface WelcomeModalProps {
  lang: Language;
  onStartLayout: (dontShowAgain: boolean) => void;
  onStartGuidedFlow?: (dontShowAgain: boolean) => void;
  onEnterZenMode?: (dontShowAgain: boolean) => void;
  onOpenSchematic: (dontShowAgain: boolean) => void;
  onOpenSettings: (dontShowAgain: boolean) => void;
}

const GITHUB_REPO_URL = 'https://github.com/baykalsarioglu/eeenhub-open-labs';

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  lang,
  onStartLayout,
  onStartGuidedFlow,
  onEnterZenMode,
  onOpenSchematic,
  onOpenSettings,
}) => {
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(true);

  const items =
    lang === 'en'
      ? [
          { icon: Layers, color: 'text-sky-400', title: 'CMOS Mask Layout', sub: 'Polygons, buses, SREF/AREF hierarchy' },
          { icon: Waypoints, color: 'text-emerald-400', title: 'Schematic & ECO', sub: 'Full-screen composer, ERC & layout sync' },
          { icon: ShieldCheck, color: 'text-amber-400', title: 'DRC / LVS Sign-Off', sub: 'Live DRC + Auto-Fix, LVS & heatmaps' },
          { icon: Activity, color: 'text-sky-400', title: 'Pro SPICE & RF', sub: 'BSIM4.8.2 .TRAN, .AC, S/Z & .NOISE' },
          { icon: Boxes, color: 'text-emerald-400', title: 'PCells & RTL→GDS', sub: 'Multi-finger MOS, Verilog synthesis' },
          { icon: Box, color: 'text-amber-400', title: '3D Silicon & PCB', sub: '3D explorer, JEDEC packages & FR-4' },
        ]
      : [
          { icon: Layers, color: 'text-sky-400', title: 'CMOS Maske Serimi', sub: 'Poligonlar, veri yolları, SREF/AREF' },
          { icon: Waypoints, color: 'text-emerald-400', title: 'Şema & ECO', sub: 'Tam ekran editör, ERC ve serim eşitleme' },
          { icon: ShieldCheck, color: 'text-amber-400', title: 'DRC / LVS Sign-Off', sub: 'Canlı DRC + Oto-Düzelt, LVS & ısı haritası' },
          { icon: Activity, color: 'text-sky-400', title: 'Pro SPICE & RF', sub: 'BSIM4.8.2 .TRAN, .AC, S/Z & .NOISE' },
          { icon: Boxes, color: 'text-emerald-400', title: 'PCell & RTL→GDS', sub: 'Çok parmaklı MOS, Verilog sentezi' },
          { icon: Box, color: 'text-amber-400', title: '3B Silikon & PCB', sub: '3B gezgin, JEDEC paketler & FR-4' },
        ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vlsi-welcome-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4"
    >
      <div className="w-full max-w-[700px] max-h-[92dvh] overflow-y-auto bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl text-slate-200 vlsi-safe-bottom">
        {/* Clean Geometric EEENHUB CMOS Studio Header (no kicker eyebrow, no neon glow) */}
        <div className="px-6 py-5 bg-slate-950 border-b border-slate-800">
          <div className="flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-center shrink-0">
                <svg viewBox="0 0 40 40" className="w-8 h-8" aria-hidden="true">
                  <rect x="6" y="13" width="28" height="14" rx="2.5" fill="rgba(52,211,153,0.22)" stroke="#34d399" strokeWidth="2" />
                  <rect x="17" y="5" width="6" height="30" rx="1.5" fill="rgba(244,63,94,0.85)" stroke="#fda4af" strokeWidth="1.2" />
                  <rect x="9.5" y="17.5" width="5" height="5" rx="0.8" fill="#38bdf8" />
                  <rect x="25.5" y="17.5" width="5" height="5" rx="0.8" fill="#38bdf8" />
                  <line x1="12" y1="8" x2="12" y2="17.5" stroke="#38bdf8" strokeWidth="1.8" />
                  <line x1="28" y1="22.5" x2="28" y2="32" stroke="#38bdf8" strokeWidth="1.8" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="flex items-baseline gap-2.5">
                  <h1
                    id="vlsi-welcome-title"
                    className="text-2xl sm:text-3xl font-black tracking-tight text-white"
                  >
                    VLSI STUDIO
                  </h1>
                  <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-sky-300 font-mono text-xs font-bold shrink-0">
                    v{APP_VERSION}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5 font-medium truncate">
                  {lang === 'en'
                    ? 'Istanbul Bilgi University · EEENHUB Open Web Labs · CMOS Layout & BSIM4'
                    : 'İstanbul Bilgi Üniversitesi · EEENHUB Açık Web Laboratuvarları · CMOS & SPICE'}
                </p>
              </div>
            </div>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg border bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200 text-xs font-mono font-bold flex items-center gap-1.5 transition shrink-0 whitespace-nowrap"
            >
              <Github className="w-3.5 h-3.5" />
              GitHub (Apache-2.0)
              <ExternalLink className="w-3 h-3 opacity-60" />
            </a>
          </div>
        </div>

        {/* Flat Hairline-Separated Body (Zero Nested Cards!) */}
        <div className="divide-y divide-slate-800/90">
          {/* Mandatory Clear Educational & Independent Verification Disclaimer */}
          <div className="px-6 py-3.5">
            <div className="px-5 py-3 rounded-lg bg-amber-950/30 border border-amber-500/30 text-center space-y-1.5">
              <div className="inline-flex items-center justify-center gap-2 font-bold text-xs text-amber-300">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  {lang === 'en'
                    ? 'Educational Open Simulator — Independently Verify Before Tape-Out'
                    : 'Eğitim Amaçlı Açık Simülatör — Üretim Öncesi Bağımsız Doğrulayın'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-200 max-w-[64ch] mx-auto">
                {lang === 'en'
                  ? 'We aim for physics-accurate results, yet this is an AI-assisted Apache-2.0 educational simulator using simplified open PDK models (Sky130A, GF180MCU, IHP SG13G2, SCMOS). Independently verify with foundry decks and experts before fabrication.'
                  : 'Fiziksel doğruluk hedefliyoruz; ancak bu araç sadeleştirilmiş açık PDK modelleriyle (Sky130A, GF180MCU, IHP SG13G2, SCMOS) çalışan yapay zekâ destekli Apache-2.0 eğitim simülatörüdür. Üretim öncesi dökümhane kuralları ve uzmanlarla doğrulayın.'}
              </p>
            </div>
          </div>

          {/* Flat 2x3 Capabilities List (No Card-in-Card Boxes) */}
          <div className="px-6 py-4 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
            {items.map((it) => {
              const Icon = it.icon;
              return (
                <div key={it.title} className="flex items-start gap-2 min-w-0">
                  <Icon className={`w-4 h-4 ${it.color} shrink-0 mt-0.5`} aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-100 leading-snug">
                      {it.title}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug mt-0.5">{it.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Guided CPU->Assembly Flow + Zen Mode + Themes Row */}
          <div className="px-6 py-3.5 space-y-2">
            {onStartGuidedFlow && (
              <button
                type="button"
                data-testid="welcome-start-guide-btn"
                onClick={() => onStartGuidedFlow(dontShowAgain)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950/75 hover:bg-slate-800/90 border border-slate-800 hover:border-emerald-500/50 flex items-center justify-between gap-3 text-left transition group cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Compass className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-100 flex items-center gap-1.5 flex-wrap">
                      <span>
                        {lang === 'en'
                          ? '5-Step Guided Flow: Verilog CPU → GDSII → Assembly on Silicon'
                          : '5 Adımlı Rehber: Verilog CPU → GDSII → Silikonda Assembly'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-snug mt-0.5">
                      {lang === 'en'
                        ? 'Synthesize 1,088 Sky130A MOSFETs with Yosys WASM, compare P&R & run Assembly on real BSIM4.8.'
                        : 'Yosys WASM ile 1.088 Sky130A MOSFET sentezle, P&R kıyasla ve gerçek BSIM4.8 üzerinde Assembly koş.'}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-bold text-emerald-400 group-hover:text-emerald-300 whitespace-nowrap shrink-0 flex items-center gap-1">
                  <span>{lang === 'en' ? 'Start Guide' : 'Rehberi Aç'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onEnterZenMode ? onEnterZenMode(dontShowAgain) : onStartLayout(dontShowAgain)
              }
              className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950/75 hover:bg-slate-800/90 border border-slate-800 hover:border-sky-500/50 flex items-center justify-between gap-3 text-left transition group cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Feather className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-100 flex items-center gap-1.5 flex-wrap">
                    <span>{lang === 'en' ? 'Artisan Zen Mode' : 'Sanatçı Zen Modu'}</span>
                    <kbd className="px-1.5 py-0 rounded bg-slate-800 border border-slate-700 text-[11px] font-mono text-sky-300">
                      Z
                    </kbd>
                  </div>
                  <p className="text-xs text-slate-400 leading-snug mt-0.5">
                    {lang === 'en'
                      ? 'Edge-to-edge silicon canvas with floating layer beads & whisper controls.'
                      : 'Yüzen katman boncukları ve sade araç çubuğuyla tam ekran saf çizim tuvali.'}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold text-sky-400 group-hover:text-sky-300 whitespace-nowrap shrink-0 flex items-center gap-1">
                <span>{lang === 'en' ? 'Try Zen' : 'Zen’de Aç'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>

            <div className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-slate-400 pt-0.5">
              <button
                type="button"
                onClick={() => onOpenSettings(dontShowAgain)}
                className="flex items-center gap-1.5 text-slate-300 hover:text-sky-300 transition cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  {lang === 'en' ? '12 Themes (Dark & Paper Light) in ' : '12 Tema (Koyu & Kağıt Açık): '}
                  <span className="text-sky-400 font-semibold underline-offset-2 hover:underline">
                    {lang === 'en' ? 'Settings' : 'Ayarlar'}
                  </span>
                </span>
                <Settings className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-2 font-semibold">
                <span className="text-slate-400">{lang === 'en' ? 'Suite:' : 'Paket:'}</span>
                <a href="../" target="_blank" rel="noopener noreferrer" className="text-slate-300 hover:text-sky-300 transition">
                  EEENHUB ↗
                </a>
                <span className="text-slate-700" aria-hidden="true">·</span>
                <a href="../em/" target="_blank" rel="noopener noreferrer" className="text-rose-300 hover:text-rose-200 transition">
                  EM Studio ↗
                </a>
                <span className="text-slate-700" aria-hidden="true">·</span>
                <a href="../fem/" target="_blank" rel="noopener noreferrer" className="text-emerald-300 hover:text-emerald-200 transition">
                  FEM Studio ↗
                </a>
              </div>
            </div>
          </div>

          {/* Bottom Acknowledge & Enter Action Bar (WCAG AA 5.9:1 bg-sky-700 CTA) */}
          <div className="px-6 py-4 bg-slate-950/60 flex items-center justify-between gap-3 flex-wrap">
            <label className="flex items-center gap-2 text-xs text-slate-300 hover:text-slate-100 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                className="rounded accent-sky-600 w-3.5 h-3.5"
              />
              <span>
                {lang === 'en'
                  ? 'Remember acknowledgment (Apache-2.0)'
                  : 'Onayımı hatırla (Apache-2.0)'}
              </span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenSchematic(dontShowAgain)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition"
              >
                <Waypoints className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Schematic' : 'Şema'}</span>
              </button>
              <button
                type="button"
                onClick={() => onStartLayout(dontShowAgain)}
                className="px-5 py-2 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer transition"
              >
                <span>{lang === 'en' ? 'Acknowledge & Enter VLSI Studio' : 'Anladım, Çalışma Alanına Gir'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
