import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Compass,
  ExternalLink,
  Github,
  ShieldAlert,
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
  onOpenSchematic,
  onOpenSettings,
}) => {
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onStartLayout(dontShowAgain);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dontShowAgain, onStartLayout]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vlsi-welcome-title"
      data-testid="welcome-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-4"
    >
      <div className="w-full max-w-[540px] max-h-[90dvh] overflow-y-auto bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl text-slate-200 vlsi-safe-bottom">
        {/* Compact Precision CAD Header */}
        <header className="px-5 py-4 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <svg
              viewBox="0 0 40 40"
              className="w-8 h-8 shrink-0"
              aria-hidden="true"
            >
              <rect
                x="5"
                y="13"
                width="30"
                height="14"
                rx="2.5"
                fill="rgba(52,211,153,0.18)"
                stroke="#34d399"
                strokeWidth="1.75"
              />
              <rect
                x="17"
                y="5"
                width="6"
                height="30"
                rx="1.5"
                fill="rgba(244,63,94,0.82)"
                stroke="#fda4af"
                strokeWidth="1.1"
              />
              <rect x="9.5" y="17.5" width="5" height="5" rx="0.8" fill="#38bdf8" />
              <rect x="25.5" y="17.5" width="5" height="5" rx="0.8" fill="#38bdf8" />
            </svg>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <h1
                  id="vlsi-welcome-title"
                  className="text-lg font-bold tracking-[-0.02em] text-white leading-none"
                >
                  VLSI Studio
                </h1>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                {lang === 'en'
                  ? 'Istanbul Bilgi University · EEENHUB Open Web Labs'
                  : 'İstanbul Bilgi Üniversitesi · EEENHUB Açık Web Laboratuvarları'}
              </p>
            </div>
          </div>

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1.5 rounded-md border bg-slate-800/80 hover:bg-slate-700 border-slate-700/85 text-slate-200 hover:text-white text-[11px] font-mono font-medium inline-flex items-center gap-1.5 transition shrink-0 whitespace-nowrap"
          >
            <Github className="w-3.5 h-3.5 text-slate-400" />
            <span>Apache-2.0</span>
            <ExternalLink className="w-3 h-3 text-slate-500" />
          </a>
        </header>

        {/* Core Educational & Verification Notice (Concise, Centered, Calm) */}
        <div className="px-5 py-4 space-y-3.5">
          <div className="px-4 py-3.5 rounded-lg bg-amber-950/25 border border-amber-500/30 text-center space-y-1.5">
            <div className="inline-flex items-center justify-center gap-1.5 font-semibold text-xs text-amber-300">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>
                {lang === 'en'
                  ? 'Educational Open Simulator — Independently Verify Before Tape-Out'
                  : 'Eğitim Amaçlı Açık Simülatör — Üretim Öncesi Bağımsız Doğrulayın'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-300 max-w-[54ch] mx-auto">
              {lang === 'en'
                ? 'We strive for genuine physics-accurate results, yet this is an AI-assisted open-source educational simulator using simplified open PDK models (Sky130A, GF180MCU, IHP SG13G2, SCMOS). Independently verify with certified foundry decks and experts before fabrication.'
                : 'Fiziksel doğruluk hedefliyoruz; ancak bu araç sadeleştirilmiş açık PDK modelleriyle (Sky130A, GF180MCU, IHP SG13G2, SCMOS) çalışan yapay zekâ destekli açık kaynaklı bir eğitim simülatörüdür. Üretim öncesi dökümhane kuralları ve uzmanlarla doğrulayın.'}
            </p>
          </div>

          {/* Quiet 1-Line Quick Actions (No Brochure Cards) */}
          <div className="flex items-center justify-between gap-3 flex-wrap text-[11.5px] text-slate-400 pt-0.5">
            <div className="flex items-center gap-3 flex-wrap">
              {onStartGuidedFlow && (
                <button
                  type="button"
                  data-testid="welcome-start-guide-btn"
                  onClick={() => onStartGuidedFlow(dontShowAgain)}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 text-slate-400" />
                  <span>{lang === 'en' ? 'Guided CPU Flow' : 'CPU Rehberi'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenSchematic(dontShowAgain)}
                className="text-slate-300 hover:text-white transition cursor-pointer"
              >
                {lang === 'en' ? 'Schematic' : 'Şema'}
              </button>
              <button
                type="button"
                onClick={() => onOpenSettings(dontShowAgain)}
                className="text-slate-300 hover:text-white transition cursor-pointer"
              >
                {lang === 'en' ? 'Themes' : 'Temalar'}
              </button>
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
              <a href="../em/" target="_blank" rel="noopener noreferrer" className="hover:text-slate-200 transition">
                EM ↗
              </a>
              <span aria-hidden="true">·</span>
              <a href="../fem/" target="_blank" rel="noopener noreferrer" className="hover:text-slate-200 transition">
                FEM ↗
              </a>
              <span aria-hidden="true">·</span>
              <a href="../" target="_blank" rel="noopener noreferrer" className="hover:text-slate-200 transition">
                EEENHUB ↗
              </a>
            </div>
          </div>
        </div>

        {/* Clean Footer — Remember Checkbox + Single Primary CTA */}
        <footer className="px-5 py-3 bg-slate-950/70 border-t border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <label className="flex items-center gap-2 text-xs text-slate-400 hover:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="rounded accent-sky-600 w-3.5 h-3.5"
            />
            <span>
              {lang === 'en'
                ? 'Remember for this version'
                : 'Bu sürüm için hatırla'}
            </span>
          </label>

          <button
            type="button"
            data-testid="welcome-enter-btn"
            onClick={() => onStartLayout(dontShowAgain)}
            className="px-4 py-1.5 rounded-md bg-sky-700 hover:bg-sky-600 border border-sky-500/40 text-white font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <span>{lang === 'en' ? 'Acknowledge & Enter' : 'Anladım, Devam Et'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </footer>
      </div>
    </div>
  );
};
