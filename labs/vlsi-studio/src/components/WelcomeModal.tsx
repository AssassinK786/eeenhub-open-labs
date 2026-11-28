import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Box,
  Boxes,
  Cpu,
  Layers,
  Palette,
  Settings,
  ShieldCheck,
  Waypoints,
  X,
} from 'lucide-react';
import { Language } from '../types/vlsi';

interface WelcomeModalProps {
  lang: Language;
  onStartLayout: (dontShowAgain: boolean) => void;
  onOpenSchematic: (dontShowAgain: boolean) => void;
  onOpenSettings: (dontShowAgain: boolean) => void;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  lang,
  onStartLayout,
  onOpenSchematic,
  onOpenSettings,
}) => {
  const [dontShowAgain, setDontShowAgain] = useState<boolean>(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStartLayout(dontShowAgain);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dontShowAgain, onStartLayout]);

  const items =
    lang === 'en'
      ? [
          { icon: Layers, color: 'text-sky-400', title: 'Layout', sub: 'Polygons, wires, hierarchy' },
          { icon: Waypoints, color: 'text-emerald-400', title: 'Schematic', sub: 'Full-screen composer & ERC' },
          { icon: ShieldCheck, color: 'text-amber-400', title: 'Verify', sub: 'Live DRC, auto-fix & LVS' },
          { icon: Activity, color: 'text-cyan-400', title: 'Simulate', sub: '.TRAN, .DC, .AC & Monte Carlo' },
          { icon: Boxes, color: 'text-fuchsia-400', title: 'Generate', sub: 'PCells & RTL → GDSII' },
          { icon: Box, color: 'text-indigo-400', title: '3D & Chip', sub: '3D stack & JEDEC packages' },
        ]
      : [
          { icon: Layers, color: 'text-sky-400', title: 'Serim', sub: 'Poligon, kablo, hiyerarşi' },
          { icon: Waypoints, color: 'text-emerald-400', title: 'Şema', sub: 'Tam ekran editör & ERC' },
          { icon: ShieldCheck, color: 'text-amber-400', title: 'Doğrula', sub: 'Canlı DRC, oto-düzelt & LVS' },
          { icon: Activity, color: 'text-cyan-400', title: 'Simüle Et', sub: '.TRAN, .DC, .AC & MC' },
          { icon: Boxes, color: 'text-fuchsia-400', title: 'Üret', sub: 'PCell & RTL → GDSII' },
          { icon: Box, color: 'text-indigo-400', title: '3B & Çip', sub: '3B kesit & JEDEC paketler' },
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onStartLayout(dontShowAgain);
      }}
    >
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl overflow-hidden text-slate-200">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow shrink-0">
              <Cpu className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold text-white tracking-tight">VLSI Studio</h1>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-sky-300 border border-slate-700 font-mono">
                  v1.6.0
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'CMOS IC design, verification & SPICE in your browser.'
                  : 'Tarayıcıda CMOS tümdevre tasarımı, doğrulama & SPICE.'}
              </p>
            </div>
          </div>
          <button
            onClick={() => onStartLayout(dontShowAgain)}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Ultra-Brief 2x3 Capabilities */}
        <div className="p-4 grid grid-cols-2 gap-2">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <div
                key={it.title}
                className="px-2.5 py-2 rounded-lg bg-slate-950/75 border border-slate-800 flex items-center gap-2"
              >
                <Icon className={`w-3.5 h-3.5 ${it.color} shrink-0`} />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-bold text-slate-100 leading-tight">
                    {it.title}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{it.sub}</div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Subtle Themes & Settings Hint Strip */}
        <div className="px-4 pb-3">
          <button
            type="button"
            onClick={() => onOpenSettings(dontShowAgain)}
            className="w-full px-3 py-2 rounded-lg bg-slate-950/60 hover:bg-slate-800/80 border border-slate-800 hover:border-sky-500/40 flex items-center justify-between gap-2 text-left transition group"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Palette className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
              <span className="text-[11px] text-slate-300 leading-snug">
                {lang === 'en' ? (
                  <>
                    You can switch <b className="text-white">color themes</b> (Midnight, Dracula, Tokyo Night…) in{' '}
                    <span className="text-sky-400 font-semibold group-hover:underline">Settings</span>.
                  </>
                ) : (
                  <>
                    <b className="text-white">Renk temalarını</b> (Obsidyen, Dracula, Tokyo Night…) her zaman{' '}
                    <span className="text-sky-400 font-semibold group-hover:underline">Ayarlar</span>’da bulabilirsiniz.
                  </>
                )}
              </span>
            </span>
            <Settings className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          </button>

          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-950/50 border border-slate-800/80 text-[10.5px] text-slate-400">
            <span>
              {lang === 'en' ? 'EEENHUB Open Web Labs:' : 'EEENHUB Açık Web Laboratuvarları:'}
            </span>
            <div className="flex items-center gap-2.5 font-semibold">
              <a
                href="../"
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-300 hover:text-sky-300 transition"
              >
                EEENHUB ↗
              </a>
              <span className="text-slate-700">·</span>
              <a
                href="../em/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-rose-300 hover:text-rose-200 transition"
              >
                EM Studio (RF / FDTD) ↗
              </a>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-950/80 border-t border-slate-800 flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="rounded accent-sky-500"
            />
            <span>{lang === 'en' ? "Don't show again" : 'Tekrar gösterme'}</span>
          </label>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onOpenSchematic(dontShowAgain)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold text-xs flex items-center gap-1"
            >
              <Waypoints className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'Schematic' : 'Şema'}</span>
            </button>
            <button
              onClick={() => onStartLayout(dontShowAgain)}
              className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center gap-1 shadow"
            >
              <span>{lang === 'en' ? 'Start' : 'Başla'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
