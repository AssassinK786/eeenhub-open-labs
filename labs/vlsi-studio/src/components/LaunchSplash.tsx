import React, { useEffect, useState, useCallback, useRef } from 'react';
import { APP_VERSION } from '../data/releaseNotes';
import { Language } from '../types/vlsi';

interface LaunchSplashProps {
  lang?: Language;
  techName?: string;
  /** True when replayed manually from Settings (uses translucent blurred fade-in); false on cold boot (instant opaque veil, zero workspace flash). */
  isReplay?: boolean;
  onFinish: () => void;
}

/**
 * Serene, minimalist desktop-IDE-inspired pure-vector launch splash (~6 KB SVG + CSS, zero raster bloat).
 * Quiet obsidian monolith, subtle twilight silicon prisms, zero clutter, slow velvet fade-out, click/Esc skips.
 */
export const LaunchSplash: React.FC<LaunchSplashProps> = ({
  lang = 'en',
  isReplay = false,
  onFinish,
}) => {
  const [phase, setPhase] = useState<'enter' | 'exit' | 'fast-exit'>('enter');
  const [progress, setProgress] = useState(8);
  const finishedRef = useRef(false);
  const exitingRef = useRef(false);
  const mountedAtRef = useRef(Date.now());
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const triggerExit = useCallback((fast = false) => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setProgress(100);
    setPhase(fast ? 'fast-exit' : 'exit');
    window.setTimeout(() => {
      if (!finishedRef.current) {
        finishedRef.current = true;
        onFinishRef.current();
      }
    }, fast ? 340 : 980);
  }, []);

  useEffect(() => {
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 || (window.innerHeight < 520 && window.innerWidth < 960));
    const motionOff =
      document.documentElement.getAttribute('data-ui-motion') === 'off' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (motionOff) {
      const tProg = window.setTimeout(() => setProgress(100), 220);
      const tQuickExit = window.setTimeout(() => triggerExit(true), isMobile ? 1850 : 1200);
      return () => {
        window.clearTimeout(tProg);
        window.clearTimeout(tQuickExit);
      };
    }

    // Desktop keeps the crisp 1.65s dwell; mobile gets a calmer 2.2s breath before the 980ms velvet fade
    const t1 = window.setTimeout(() => setProgress(44), 100);
    const t2 = window.setTimeout(() => setProgress(84), isMobile ? 960 : 780);
    const t3 = window.setTimeout(() => setProgress(100), isMobile ? 1760 : 1320);
    const tExit = window.setTimeout(() => triggerExit(false), isMobile ? 2200 : 1650);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerExit(true);
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(tExit);
      window.removeEventListener('keydown', onKey);
    };
  }, [triggerExit]);

  const isExiting = phase !== 'enter';
  const isFast = phase === 'fast-exit';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VLSI Studio"
      data-testid="vlsi-launch-splash"
      onClick={() => {
        if (Date.now() - mountedAtRef.current < 450) return;
        triggerExit(true);
      }}
      style={isReplay ? undefined : { backgroundColor: '#050810' }}
      className={`fixed inset-0 z-[100] flex items-center justify-center p-4 cursor-pointer select-none vlsi-splash-backdrop ${
        isReplay ? 'vlsi-splash-backdrop-replay' : ''
      } ${isFast ? 'vlsi-splash-backdrop-fast' : ''} ${
        isExiting ? 'vlsi-splash-backdrop-exit' : ''
      }`}
    >
      {/* Calm, Razor-Sharp Floating Obsidian Monolith (600x350px) — strictly theme-invariant brand palette */}
      <div
        className={`relative w-full max-w-[600px] aspect-[12/7] min-h-[290px] rounded-2xl overflow-hidden flex flex-col justify-between vlsi-splash-card ${
          isReplay ? 'vlsi-splash-card-replay' : ''
        } ${isFast ? 'vlsi-splash-card-fast' : ''} ${
          isExiting ? 'vlsi-splash-card-exit' : ''
        }`}
        style={{
          backgroundColor: '#060912',
          border: '1px solid rgba(255, 255, 255, 0.13)',
          boxShadow:
            '0 32px 90px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(148, 163, 184, 0.08)',
        }}
      >
        {/* Serene Deep Twilight Silicon Prism Artwork (Pure 4K-Crisp Vector SVG, ~4 KB) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 350"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <radialGradient id="vs-calm-bg" cx="78%" cy="35%" r="72%">
              <stop offset="0%" stopColor="#111d3a" stopOpacity="1" />
              <stop offset="52%" stopColor="#080d1b" stopOpacity="1" />
              <stop offset="100%" stopColor="#050810" stopOpacity="1" />
            </radialGradient>
            <linearGradient id="vs-calm-cobalt" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
              <stop offset="55%" stopColor="#4f46e5" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#1e1b4b" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="vs-calm-teal" x1="10%" y1="100%" x2="90%" y2="0%">
              <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.34" />
              <stop offset="55%" stopColor="#0284c7" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#060912" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="vs-calm-rose" x1="0%" y1="10%" x2="100%" y2="90%">
              <stop offset="0%" stopColor="#818cf8" stopOpacity="0.45" />
              <stop offset="55%" stopColor="#e11d48" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#060912" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="vs-calm-scrim" x1="0%" y1="0%" x2="62%" y2="0%">
              <stop offset="0%" stopColor="#050810" stopOpacity="0.94" />
              <stop offset="65%" stopColor="#060912" stopOpacity="0.68" />
              <stop offset="100%" stopColor="#060912" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="vs-calm-bottom" x1="0%" y1="76%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#050810" stopOpacity="0" />
              <stop offset="100%" stopColor="#050810" stopOpacity="0.72" />
            </linearGradient>
            <pattern id="vs-calm-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <path
                d="M 28 0 L 0 0 0 28"
                fill="none"
                stroke="#94a3b8"
                strokeOpacity="0.045"
                strokeWidth="0.75"
              />
            </pattern>
            <linearGradient id="vs-calm-top-edge" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="35%" stopColor="#7dd3fc" stopOpacity="0.32" />
              <stop offset="70%" stopColor="#a5b4fc" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>

          <rect width="600" height="350" fill="url(#vs-calm-bg)" />
          <rect width="600" height="350" fill="url(#vs-calm-grid)" />

          {/* Whisper-fine silicon wafer geometry */}
          <g opacity="0.14" stroke="#93c5fd" strokeWidth="0.8" fill="none">
            <rect x="352" y="48" width="204" height="204" rx="4" />
            <rect x="368" y="64" width="172" height="172" rx="2" strokeDasharray="3 5" />
            <path d="M 340 48 L 348 48 M 344 44 L 344 52" strokeOpacity="0.7" />
            <path d="M 560 252 L 568 252 M 564 248 L 564 256" strokeOpacity="0.7" />
          </g>

          {/* Calm diagonal twilight glass prisms */}
          <g className="vlsi-splash-prisms">
            <polygon points="310,0 520,0 600,110 600,245 430,350 250,350" fill="url(#vs-calm-cobalt)" />
            <polygon points="365,350 538,128 600,178 600,350" fill="url(#vs-calm-teal)" />
            <polygon points="435,0 502,0 374,350 314,350" fill="url(#vs-calm-rose)" />
            <line x1="435" y1="0" x2="314" y2="350" stroke="#c7d2fe" strokeOpacity="0.26" strokeWidth="0.9" />
            <line x1="502" y1="0" x2="374" y2="350" stroke="#7dd3fc" strokeOpacity="0.22" strokeWidth="0.9" />
            <line x1="365" y1="350" x2="538" y2="128" stroke="#5eead4" strokeOpacity="0.24" strokeWidth="0.9" />
          </g>

          {/* Minimalist etched CMOS gate motif */}
          <g transform="translate(446, 122)" opacity="0.72">
            <rect
              x="0"
              y="32"
              width="104"
              height="34"
              rx="4"
              fill="rgba(45, 212, 191, 0.14)"
              stroke="#5eead4"
              strokeWidth="1.25"
            />
            <rect
              x="43"
              y="2"
              width="18"
              height="94"
              rx="3"
              fill="rgba(244, 63, 94, 0.52)"
              stroke="#fda4af"
              strokeOpacity="0.7"
              strokeWidth="1.1"
            />
            <rect x="14" y="42" width="14" height="14" rx="2" fill="rgba(56, 189, 248, 0.65)" stroke="#bae6fd" strokeWidth="1" />
            <rect x="76" y="42" width="14" height="14" rx="2" fill="rgba(165, 180, 252, 0.65)" stroke="#e0e7ff" strokeWidth="1" />
          </g>

          <rect width="600" height="350" fill="url(#vs-calm-scrim)" />
          <rect width="600" height="350" fill="url(#vs-calm-bottom)" />
          <rect x="0" y="0" width="600" height="1" fill="url(#vs-calm-top-edge)" />
        </svg>

        {/* Quiet, Breathing Swiss Typography (hardcoded brand colors — 100% immune to light/dark UI themes) */}
        <div className="relative z-10 flex-1 flex flex-col justify-between p-8 sm:p-10">
          {/* Center-Left: Subtle Family Overline + Sculptural Title + Calm 1-Line Reassurance */}
          <div className="my-auto">
            <div
              className="text-[11px] font-mono font-semibold uppercase tracking-[0.24em] mb-2"
              style={{ color: 'rgba(125, 211, 252, 0.82)' }}
            >
              EEENHUB OPEN LABS
            </div>
            <h1
              className="text-[44px] sm:text-[50px] font-black tracking-[-0.04em] leading-none"
              style={{ color: '#ffffff' }}
            >
              VLSI Studio
            </h1>
            <p
              className="mt-3 text-[12px] font-medium tracking-[0.02em]"
              style={{ color: 'rgba(203, 213, 225, 0.86)' }}
            >
              {lang === 'tr'
                ? '%100 tarayıcıda · Sunucusuz · Kurulumsuz'
                : '100% in-browser · No server · No install'}
            </p>
          </div>

          {/* Bottom: Hair-thin Serene Progress Line + Balanced Footnote Row */}
          <div className="space-y-2.5">
            <div
              className="w-full h-[2px] rounded-full overflow-hidden"
              style={{ backgroundColor: 'rgba(255, 255, 255, 0.12)' }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-500 ease-out"
                style={{
                  width: `${progress}%`,
                  background:
                    'linear-gradient(90deg, rgba(56, 189, 248, 0.95), rgba(165, 180, 252, 0.95), rgba(94, 234, 212, 0.95))',
                }}
              />
            </div>
            <div
              className="flex items-center justify-between gap-3 text-[11px] font-mono tracking-[0.12em]"
              style={{ color: 'rgba(148, 163, 184, 0.88)' }}
            >
              <span>v{APP_VERSION}</span>
              <span className="uppercase">Istanbul Bilgi University</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
