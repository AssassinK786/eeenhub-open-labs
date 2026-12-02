import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Box,
  Boxes,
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
  onEnterZenMode?: (dontShowAgain: boolean) => void;
  onOpenSchematic: (dontShowAgain: boolean) => void;
  onOpenSettings: (dontShowAgain: boolean) => void;
}

const GITHUB_REPO_URL = 'https://github.com/baykalsarioglu/eeenhub-open-labs';

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  lang,
  onStartLayout,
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
          { icon: Activity, color: 'text-cyan-400', title: 'Pro SPICE & RF', sub: 'Trapezoidal .TRAN, Miller Cgd, S/Z & .NOISE' },
          { icon: Boxes, color: 'text-fuchsia-400', title: 'PCells & RTL→GDS', sub: 'Multi-finger MOS, Verilog synthesis' },
          { icon: Box, color: 'text-indigo-400', title: '3D Silicon & PCB', sub: '3D stack, JEDEC packages & FR-4 board' },
        ]
      : [
          { icon: Layers, color: 'text-sky-400', title: 'CMOS Maske Serimi', sub: 'Poligonlar, veri yolları, SREF/AREF' },
          { icon: Waypoints, color: 'text-emerald-400', title: 'Şema & ECO', sub: 'Tam ekran editör, ERC ve serim eşitleme' },
          { icon: ShieldCheck, color: 'text-amber-400', title: 'DRC / LVS Sign-Off', sub: 'Canlı DRC + Oto-Düzelt, LVS & ısı haritası' },
          { icon: Activity, color: 'text-cyan-400', title: 'Pro SPICE & RF', sub: 'Trapezoidal .TRAN, Miller Cgd, S/Z & .NOISE' },
          { icon: Boxes, color: 'text-fuchsia-400', title: 'PCell & RTL→GDS', sub: 'Çok parmaklı MOS, Verilog sentezi' },
          { icon: Box, color: 'text-indigo-400', title: '3B Silikon & PCB', sub: '3B yığın, JEDEC paketler & FR-4 kart' },
        ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
      <div className="w-full max-w-[740px] max-h-[92dvh] overflow-y-auto bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl text-slate-200 vlsi-safe-bottom">
        {/* Unified EEENHUB Bold Branded Splash Header */}
        <div className="px-6 py-5 bg-slate-950 border-b border-slate-800 relative overflow-hidden">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-4">
              {/* Bold Geometric EEENHUB CMOS IC Emblem */}
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-500 via-indigo-500 to-fuchsia-500 p-[2px] shadow-lg shadow-sky-500/25 shrink-0">
                <div className="w-full h-full rounded-[14px] bg-slate-950 flex items-center justify-center">
                  <svg viewBox="0 0 40 40" className="w-9 h-9">
                    <rect x="6" y="13" width="28" height="14" rx="2.5" fill="rgba(52,211,153,0.22)" stroke="#34d399" strokeWidth="2" />
                    <rect x="17" y="5" width="6" height="30" rx="1.5" fill="rgba(244,63,94,0.85)" stroke="#fda4af" strokeWidth="1.2" />
                    <rect x="9.5" y="17.5" width="5" height="5" rx="0.8" fill="#38bdf8" />
                    <rect x="25.5" y="17.5" width="5" height="5" rx="0.8" fill="#38bdf8" />
                    <line x1="12" y1="8" x2="12" y2="17.5" stroke="#38bdf8" strokeWidth="1.8" />
                    <line x1="28" y1="22.5" x2="28" y2="32" stroke="#38bdf8" strokeWidth="1.8" />
                  </svg>
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-sky-400">
                  EEENHUB OPEN WEB LABS · ISTANBUL BILGI UNIVERSITY
                </div>
                <div className="flex items-baseline gap-2.5 mt-0.5">
                  <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                    VLSI STUDIO
                  </h1>
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-400 font-mono text-xs font-extrabold">
                    v{APP_VERSION}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5 font-medium">
                  {lang === 'en'
                    ? 'CMOS Mask Layout, Schematic Composer, DRC/LVS, Pro SPICE (.TRAN/RF/.NOISE) & GDSII Lab'
                    : 'CMOS Maske Serimi, Şema Editörü, DRC/LVS, Pro SPICE (.TRAN/RF/.NOISE) & GDSII Laboratuvarı'}
                </p>
              </div>
            </div>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg border bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200 text-xs font-mono font-bold flex items-center gap-1.5 transition"
            >
              <Github className="w-3.5 h-3.5" />
              GitHub (Apache-2.0)
              <ExternalLink className="w-3 h-3 opacity-60" />
            </a>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Mandatory Clear Educational & Independent Verification Disclaimer */}
          <div className="p-3.5 rounded-xl border bg-amber-950/35 border-amber-500/45 text-amber-100 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-[11.5px] leading-relaxed space-y-1">
              <div className="font-extrabold uppercase tracking-wider text-[10.5px] text-amber-400">
                {lang === 'en'
                  ? 'Educational Open Simulator · Please Independently Verify Results'
                  : 'Eğitim Amaçlı Açık Simülatör · Lütfen Sonuçları Kendiniz Doğrulayın'}
              </div>
              <p className="opacity-90 text-slate-200">
                {lang === 'en'
                  ? 'We strive for genuine physics-accurate, professional-grade results, yet this is an AI-assisted open-source (Apache-2.0) educational and preliminary design environment using simplified open PDK models (Sky130A, GF180MCU, IHP SG13G2, SCMOS). Before silicon fabrication or tape-out sign-off, please independently verify with certified foundry decks and domain experts. Engineers are welcome to fork and extend it on GitHub.'
                  : 'Gerçekçi ve profesyonel seviyede fiziksel sonuçlar üretmeyi hedefliyoruz; ancak bu araç sadeleştirilmiş açık kaynak PDK modelleriyle (Sky130A, GF180MCU, IHP SG13G2, SCMOS) çalışan yapay zekâ destekli açık kaynaklı (Apache-2.0) bir eğitim ve ön-tasarım ortamıdır. Silikon üretimi veya tape-out onayı öncesi sonuçları lütfen dökümhane kuralları ve alan uzmanlarıyla doğrulayın. Mühendisler projeyi GitHub üzerinden çatallayıp (fork) geliştirebilir.'}
              </p>
            </div>
          </div>

          {/* 2x3 Capabilities Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {items.map((it) => {
              const Icon = it.icon;
              return (
                <div
                  key={it.title}
                  className="px-2.5 py-2 rounded-xl bg-slate-950/75 border border-slate-800 flex items-start gap-2"
                >
                  <Icon className={`w-3.5 h-3.5 ${it.color} shrink-0 mt-0.5`} />
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-bold text-slate-100 leading-tight">
                      {it.title}
                    </div>
                    <div className="text-[10px] text-slate-400 leading-snug mt-0.5">{it.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Artisan Zen Mode Highlight Banner (1-Click Entry or Z Shortcut) */}
          <button
            type="button"
            onClick={() =>
              onEnterZenMode ? onEnterZenMode(dontShowAgain) : onStartLayout(dontShowAgain)
            }
            className="w-full px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-950/60 via-slate-950/75 to-fuchsia-950/50 hover:from-indigo-900/60 hover:to-fuchsia-900/50 border border-indigo-500/40 hover:border-indigo-400/70 flex items-center justify-between gap-3 text-left transition group cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center shrink-0">
                <Feather className="w-3.5 h-3.5 text-indigo-300" />
              </div>
              <div className="min-w-0">
                <div className="text-[11.5px] font-bold text-slate-100 flex items-center gap-1.5 flex-wrap">
                  <span>{lang === 'en' ? 'Artisan Zen Mode' : 'Sanatçı Zen Modu'}</span>
                  <kbd className="px-1.5 py-0 rounded bg-slate-900/90 border border-indigo-400/50 text-[9.5px] font-mono text-indigo-300">
                    Z
                  </kbd>
                  <span className="text-[9.5px] px-1.5 py-0 rounded-full bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-400/35 font-semibold">
                    {lang === 'en' ? 'NEW' : 'YENİ'}
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-300/90 leading-snug mt-0.5">
                  {lang === 'en'
                    ? '100% edge-to-edge silicon canvas with floating color beads & whisper controls — press Z anytime or click here to start in Zen Mode.'
                    : 'Yüzen renk boncukları ve sade ikon çubuğuyla %100 tam ekran saf çizim tuvali — istediğiniz an Z tuşuna basın veya doğrudan Zen Modunda başlayın.'}
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold text-indigo-300 group-hover:text-indigo-200 whitespace-nowrap shrink-0 flex items-center gap-1">
              <span>{lang === 'en' ? 'Try Zen' : 'Zen’de Aç'}</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </button>

          {/* Themes + Companion EEENHUB Labs Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenSettings(dontShowAgain)}
              className="px-3 py-2 rounded-xl bg-slate-950/60 hover:bg-slate-800/80 border border-slate-800 hover:border-sky-500/40 flex items-center justify-between gap-2 text-left transition group cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Palette className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                <span className="text-[11px] text-slate-300 leading-snug">
                  {lang === 'en' ? (
                    <>
                      12 themes (<b className="text-white">Rosé, Sakura, Lavender, Paper</b>) in{' '}
                      <span className="text-sky-400 font-semibold group-hover:underline">Settings</span>.
                    </>
                  ) : (
                    <>
                      <b className="text-white">Gül, Sakura, Lavanta, Kağıt</b> dahil 12 tema{' '}
                      <span className="text-sky-400 font-semibold group-hover:underline">Ayarlar</span>’da.
                    </>
                  )}
                </span>
              </span>
              <Settings className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            </button>

            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-800 text-[10.5px] text-slate-400">
              <span className="font-semibold shrink-0">
                {lang === 'en' ? 'Suite:' : 'Paket:'}
              </span>
              <div className="flex items-center gap-2 font-bold flex-wrap justify-end">
                <a href="../" target="_blank" rel="noopener noreferrer" className="text-slate-300 hover:text-sky-300 transition">
                  EEENHUB ↗
                </a>
                <span className="text-slate-700">·</span>
                <a href="../em/" target="_blank" rel="noopener noreferrer" className="text-rose-300 hover:text-rose-200 transition">
                  EM Studio ↗
                </a>
                <span className="text-slate-700">·</span>
                <a href="../fem/" target="_blank" rel="noopener noreferrer" className="text-emerald-300 hover:text-emerald-200 transition">
                  FEM Studio ↗
                </a>
              </div>
            </div>
          </div>

          {/* Bottom Acknowledge & Enter Action Bar */}
          <div className="flex items-center justify-between pt-2.5 border-t border-slate-800 gap-3 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-[10.5px] font-mono text-slate-400">
                EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0
              </span>
              <label className="flex items-center gap-1.5 text-[10.5px] text-slate-400 hover:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontShowAgain}
                  onChange={(e) => setDontShowAgain(e.target.checked)}
                  className="rounded accent-sky-500"
                />
                <span>{lang === 'en' ? 'Remember' : 'Hatırla'}</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenSchematic(dontShowAgain)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition"
              >
                <Waypoints className="w-3.5 h-3.5" />
                <span>{lang === 'en' ? 'Schematic' : 'Şema'}</span>
              </button>
              <button
                type="button"
                onClick={() => onStartLayout(dontShowAgain)}
                className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-md shadow-sky-600/20 cursor-pointer transition"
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
