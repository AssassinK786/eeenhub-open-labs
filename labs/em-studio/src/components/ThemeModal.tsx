import React from 'react';
import { Check, Palette, ShieldCheck, X } from 'lucide-react';
import { APP_THEMES, AppThemeId, CanvasSurfaceMode } from '../data/themes';
import { LangMode, ThemeMode } from '../types/em';

interface ThemeModalProps {
  isOpen: boolean;
  onClose: () => void;
  themeId: AppThemeId;
  canvasMode: CanvasSurfaceMode;
  uiThemeMode: ThemeMode;
  lang: LangMode;
  onSelectTheme: (id: AppThemeId) => void;
  onSelectCanvasMode: (mode: CanvasSurfaceMode) => void;
}

export const ThemeModal: React.FC<ThemeModalProps> = ({
  isOpen,
  onClose,
  themeId,
  canvasMode,
  uiThemeMode,
  lang,
  onSelectTheme,
  onSelectCanvasMode,
}) => {
  if (!isOpen) return null;
  const isLight = uiThemeMode === 'light';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[740px] max-h-[90vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="font-bold text-sm">
                {lang === 'tr' ? 'EEENHUB Suite Tema Motoru (Katman-Güvenli)' : 'EEENHUB Suite Theme Engine (Layer-Safe)'}
              </h2>
              <p className="text-[11px] opacity-70">
                {lang === 'tr'
                  ? 'VLSI Studio ile ortak tema paletleri — Maxwell dalga renk haritaları ve bakır/dielektrik renkleri bozulmaz.'
                  : 'Shared with VLSI Studio — re-skins UI chrome while strictly preserving Maxwell wave colormaps & RF materials.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {/* Layer-safe guarantee strip */}
          <div
            className={`px-3 py-2 rounded-lg border flex items-center gap-2 text-[11px] ${
              isLight ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-emerald-950/35 border-emerald-800/60 text-emerald-300'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
            <span>
              {lang === 'tr'
                ? 'Katman-Güvenli (Layer-Safe): Dracula, Tokyo Night, Catppuccin, Monokai, Nord ve Gruvbox yalnızca arayüzü değiştirir; bilimsel alan renkleri ve RF malzemeleri sabit kalır.'
                : 'Layer-Safe Guarantee: Dracula, Tokyo Night, Catppuccin, Monokai, Nord & Gruvbox skin the workstation chrome only — scientific field colormaps and RF substrate/metal layers remain invariant.'}
            </span>
          </div>

          {/* 9 Theme Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {APP_THEMES.map((t) => {
              const active = t.id === themeId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTheme(t.id)}
                  className={`text-left p-3 rounded-lg border transition cursor-pointer relative ${
                    active
                      ? 'border-sky-400 ring-1 ring-sky-400/50 ' + (isLight ? 'bg-sky-50/70' : 'bg-sky-950/40')
                      : isLight
                      ? 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                      : 'bg-slate-900/70 hover:bg-slate-800 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1">
                      {t.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="w-4 h-4 rounded-sm border border-white/20 shadow-xs"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    {active && <Check className="w-4 h-4 text-sky-400" />}
                  </div>
                  <div className="font-bold text-xs">{lang === 'tr' ? t.nameTr : t.nameEn}</div>
                  <div className="text-[10px] font-mono opacity-60 mt-0.5">{t.family}</div>
                  <p className="text-[10.5px] opacity-75 mt-1 leading-snug">
                    {lang === 'tr' ? t.taglineTr : t.taglineEn}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Canvas Surface Override (matching VLSI Studio!) */}
          <div className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
            <div>
              <div className="font-bold text-xs">
                {lang === 'tr' ? 'EM Tuval Yüzeyi (Canvas Surface)' : 'EM Canvas Surface Override'}
              </div>
              <div className="text-[11px] opacity-70">
                {lang === 'tr'
                  ? 'Temadan bağımsız olarak tam siyah OLED tuval veya sunum beyaz kağıt tuval seçebilirsiniz.'
                  : 'Override the simulation backdrop independently with Pure Black (OLED) or Paper (Print/Projector).'}
              </div>
            </div>
            <div className="inline-flex rounded border border-slate-500/35 overflow-hidden text-[11px] font-mono">
              {(
                [
                  { id: 'auto', label: lang === 'tr' ? 'Tema Uyumlu' : 'Auto' },
                  { id: 'black', label: lang === 'tr' ? 'Saf Siyah' : 'Pure Black' },
                  { id: 'paper', label: lang === 'tr' ? 'Beyaz Kağıt' : 'Paper' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectCanvasMode(m.id)}
                  className={`px-2.5 py-1.5 font-semibold cursor-pointer transition ${
                    canvasMode === m.id
                      ? 'bg-sky-600 text-white'
                      : isLight
                      ? 'bg-white text-slate-700 hover:bg-slate-100'
                      : 'bg-slate-950 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
