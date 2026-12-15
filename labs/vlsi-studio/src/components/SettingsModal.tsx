import React from 'react';
import {
  Check,
  Eye,
  Globe,
  Monitor,
  Palette,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { Language, LayerId, TechFile } from '../types/vlsi';
import {
  APP_THEMES,
  AppThemeId,
  CanvasSurfaceMode,
  resolveCanvasColors,
} from '../data/themes';
import { APP_VERSION } from '../data/releaseNotes';

interface SettingsModalProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  themeId: AppThemeId;
  onChangeTheme: (id: AppThemeId) => void;
  canvasMode: CanvasSurfaceMode;
  onChangeCanvasMode: (mode: CanvasSurfaceMode) => void;
  tech: TechFile;
  showWelcomeOnStartup: boolean;
  onToggleWelcomeOnStartup: (val: boolean) => void;
  uiAnimationsEnabled: boolean;
  onToggleUiAnimations: (val: boolean) => void;
  onOpenWhatsNew: () => void;
  onReplaySplash?: () => void;
  onClose: () => void;
}

const PREVIEW_LAYERS: Array<{ id: LayerId; label: string }> = [
  { id: 'nwell', label: 'N-Well' },
  { id: 'ndiff', label: 'N-Diff' },
  { id: 'pdiff', label: 'P-Diff' },
  { id: 'poly', label: 'Poly' },
  { id: 'contact', label: 'Cont' },
  { id: 'metal1', label: 'M1' },
  { id: 'metal2', label: 'M2' },
  { id: 'metal3', label: 'M3' },
  { id: 'metal4', label: 'M4' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  lang,
  onChangeLang,
  themeId,
  onChangeTheme,
  canvasMode,
  onChangeCanvasMode,
  tech,
  showWelcomeOnStartup,
  onToggleWelcomeOnStartup,
  uiAnimationsEnabled,
  onToggleUiAnimations,
  onOpenWhatsNew,
  onReplaySplash,
  onClose,
}) => {
  const activeCanvas = resolveCanvasColors(themeId, canvasMode);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VLSI Studio Settings"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90dvh] sm:max-h-[88dvh] flex flex-col overflow-hidden text-xs text-slate-200 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-5 py-3.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-700 border border-sky-500/40 flex items-center justify-center shadow-sm">
              <Settings className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white leading-tight">
                {lang === 'en' ? 'Settings & Appearance' : 'Ayarlar ve Görünüm'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'Layer-safe developer themes, canvas contrast guard & workspace preferences'
                  : 'Katman renkleriyle çakışmayan geliştirici temaları, tuval kontrastı ve tercihler'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 1. Color Theme Grid */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[10.5px] text-sky-400">
                <Palette className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'Color Themes (Studio, Atelier & Developer Classics)'
                    : 'Renk Temaları (Stüdyo, Atölye & Geliştirici Klasikleri)'}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-semibold">
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {lang === 'en'
                    ? 'CMOS Layer Colors Protected'
                    : 'CMOS Katman Renkleri Korumalı'}
                </span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {APP_THEMES.map((t) => {
                const isSelected = themeId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onChangeTheme(t.id)}
                    className={`text-left rounded-xl p-3 border transition flex flex-col justify-between gap-2 ${
                      isSelected
                        ? 'bg-slate-800/95 border-sky-400 ring-2 ring-sky-400/30 shadow-lg'
                        : 'bg-slate-950/75 border-slate-800 hover:border-slate-600 hover:bg-slate-800/50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          {t.family}
                        </span>
                        {isSelected && (
                          <span className="w-4 h-4 rounded-full bg-sky-500 text-white flex items-center justify-center shrink-0">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <div className="font-bold text-xs text-white leading-snug">
                        {lang === 'en' ? t.nameEn : t.nameTr}
                      </div>
                      <p className="text-[10px] text-slate-400 leading-snug mt-0.5 line-clamp-2">
                        {lang === 'en' ? t.taglineEn : t.taglineTr}
                      </p>
                    </div>

                    {/* 4-Swatch Live Palette Preview */}
                    <div className="flex items-center gap-1 pt-1.5 border-t border-slate-800/80">
                      {t.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="h-3.5 flex-1 rounded border border-white/15"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Layer-Safe Canvas Surface Mode + Live CMOS Layer Contrast Strip */}
          <section className="bg-slate-950/75 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[10.5px] text-amber-400">
                <Eye className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? 'CAD Canvas Background & Layer Contrast Guard'
                    : 'CAD Tuval Arka Planı & Katman Kontrast Koruması'}
                </span>
              </div>
              <span className="text-[10px] text-slate-400">
                {lang === 'en'
                  ? 'Keeps Poly, Diff, Contacts & Metal1–6 unmistakable'
                  : 'Poly, Difüzyon, Kontak ve Metal1–6 katmanlarını daima net tutar'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'auto' as CanvasSurfaceMode,
                    enTitle: 'Layer-Safe Auto (Recommended)',
                    trTitle: 'Katman-Dostu Otomatik (Önerilen)',
                    enDesc: 'Desaturated dark obsidian matched to your theme (<15% tint).',
                    trDesc: 'Temaya uyumlu, katmanlarla karışmayan nötr koyu tuval.',
                  },
                  {
                    id: 'black' as CanvasSurfaceMode,
                    enTitle: 'Classic Pitch Black (#000)',
                    trTitle: 'Klasik Tam Siyah (#000)',
                    enDesc: 'Traditional IC workstation pure-black OLED canvas.',
                    trDesc: 'Geleneksel IC iş istasyonu tarzı maksimum kontrastlı siyah.',
                  },
                  {
                    id: 'paper' as CanvasSurfaceMode,
                    enTitle: 'Light Drafting Paper (Projector)',
                    trTitle: 'Açık Çizim Kağıdı (Projektör)',
                    enDesc: 'Bright classroom-friendly canvas with auto-darkened contacts.',
                    trDesc: 'Aydınlık sınıf ve sunumlar için otomatik koyu kontaklı açık tuval.',
                  },
                ]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeCanvasMode(opt.id)}
                  className={`text-left p-2.5 rounded-xl border transition ${
                    canvasMode === opt.id
                      ? 'bg-sky-950/50 border-sky-400 text-white'
                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <div className="font-bold text-[11px] flex items-center justify-between gap-1">
                    <span>{lang === 'en' ? opt.enTitle : opt.trTitle}</span>
                    {canvasMode === opt.id && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                    {lang === 'en' ? opt.enDesc : opt.trDesc}
                  </p>
                </button>
              ))}
            </div>

            {/* Live CMOS Layer Readability Preview Strip */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold text-slate-400">
                {lang === 'en'
                  ? 'Live CMOS Layer Contrast Preview on Active Canvas:'
                  : 'Aktif Tuval Üzerinde Canlı CMOS Katman Kontrast Önizlemesi:'}
              </div>
              <div
                className="rounded-lg border p-2.5 grid grid-cols-3 sm:grid-cols-9 gap-1.5"
                style={{
                  backgroundColor: activeCanvas.bg,
                  borderColor: activeCanvas.axis,
                }}
              >
                {PREVIEW_LAYERS.map((pl) => {
                  const lDef = tech.layers[pl.id];
                  const isContact = pl.id === 'contact';
                  const fill =
                    isContact && activeCanvas.isLightPaper
                      ? '#1e293b'
                      : lDef?.color || '#38bdf8';
                  const border =
                    isContact && activeCanvas.isLightPaper
                      ? '#f8fafc'
                      : lDef?.borderColor || '#93c5fd';
                  return (
                    <div
                      key={pl.id}
                      className="flex flex-col items-center gap-1 rounded px-1 py-1.5"
                      style={{ backgroundColor: activeCanvas.minorGrid + '80' }}
                    >
                      <span
                        className="w-7 h-4 rounded-sm border"
                        style={{
                          backgroundColor: fill,
                          borderColor: border,
                          opacity: pl.id === 'nwell' ? 0.55 : 0.9,
                        }}
                      />
                      <span
                        className="text-[9.5px] font-mono font-bold"
                        style={{ color: activeCanvas.isLightPaper ? '#0f172a' : '#e2e8f0' }}
                      >
                        {pl.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 3. General Workspace Preferences */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-400 shrink-0" />
                <div>
                  <div className="font-bold text-white">
                    {lang === 'en' ? 'Interface Language' : 'Arayüz Dili'}
                  </div>
                  <div className="text-[10px] text-slate-400">English / Türkçe</div>
                </div>
              </div>
              <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-700">
                <button
                  type="button"
                  onClick={() => onChangeLang('en')}
                  className={`px-2.5 py-1 rounded-md font-bold transition ${
                    lang === 'en' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLang('tr')}
                  className={`px-2.5 py-1 rounded-md font-bold transition ${
                    lang === 'tr' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  TR
                </button>
              </div>
            </div>

            <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold text-white">
                    {lang === 'en' ? 'Startup Welcome Screen' : 'Açılış Hoş Geldiniz Ekranı'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {lang === 'en' ? 'Show quick overview on launch' : 'Başlangıçta hızlı özeti göster'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleWelcomeOnStartup(!showWelcomeOnStartup)}
                className={`px-3 py-1 rounded-lg font-bold border transition ${
                  showWelcomeOnStartup
                    ? 'bg-emerald-600/25 border-emerald-500/50 text-emerald-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {showWelcomeOnStartup
                  ? lang === 'en'
                    ? 'ON'
                    : 'AÇIK'
                  : lang === 'en'
                  ? 'OFF'
                  : 'KAPALI'}
              </button>
            </div>

            <div className="sm:col-span-2 bg-slate-950/75 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold text-white">
                    {lang === 'en'
                      ? 'Smooth UI Animations & Transitions'
                      : 'Akıcı Arayüz Animasyonları ve Geçişler'}
                  </div>
                  <div className="text-[10px] text-slate-400 leading-snug">
                    {lang === 'en'
                      ? 'Modal & popup motion, Zen choreography and Shannon switch transitions — turn OFF for instant zero-animation performance.'
                      : 'Popup, modal, Zen geçişleri ve Shannon anahtar animasyonları — maksimum performans ve anlık açılış için kapatabilirsiniz.'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleUiAnimations(!uiAnimationsEnabled)}
                className={`px-3 py-1 rounded-lg font-bold border transition shrink-0 ${
                  uiAnimationsEnabled
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {uiAnimationsEnabled
                  ? lang === 'en'
                    ? 'ON'
                    : 'AÇIK'
                  : lang === 'en'
                  ? 'OFF'
                  : 'KAPALI'}
              </button>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWhatsNew();
              }}
              className="text-[11px] text-fuchsia-300 hover:text-fuchsia-200 font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {lang === 'en'
                  ? `What's New in v${APP_VERSION}`
                  : `v${APP_VERSION} Yeniliklerini Gör`}
              </span>
            </button>
            {onReplaySplash && (
              <button
                type="button"
                data-testid="settings-replay-splash-btn"
                onClick={onReplaySplash}
                className="text-[11px] text-sky-300 hover:text-sky-200 font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en' ? 'Preview Launch Splash' : 'Açılış Ekranını İzle'}
                </span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold transition cursor-pointer"
          >
            {lang === 'en' ? 'Done' : 'Tamam'}
          </button>
        </div>
      </div>
    </div>
  );
};
