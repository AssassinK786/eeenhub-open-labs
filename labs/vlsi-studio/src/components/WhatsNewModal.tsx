import React from 'react';
import { ArrowRight, Check, Sparkles, X } from 'lucide-react';
import { Language } from '../types/vlsi';
import { APP_VERSION, RELEASE_NOTES } from '../data/releaseNotes';

interface WhatsNewToastProps {
  lang: Language;
  onOpenFull: () => void;
  onDismiss: () => void;
}

/**
 * Subtle, non-blocking bottom-right notification shown ONLY to returning users
 * when a newer patch/minor version ships (never stacked on top of Welcome!).
 */
export const WhatsNewToast: React.FC<WhatsNewToastProps> = ({
  lang,
  onOpenFull,
  onDismiss,
}) => {
  const latest = RELEASE_NOTES[0];
  return (
    <div
      role="status"
      className="fixed bottom-4 right-4 z-30 w-80 max-w-[calc(100vw-2rem)] bg-slate-900/95 border border-fuchsia-500/45 rounded-xl shadow-2xl shadow-black/60 backdrop-blur-md p-3.5 text-slate-100 vlsi-dock-in"
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-sky-700 border border-sky-500/40 flex items-center justify-center shrink-0 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white">
                {lang === 'en' ? `What's New in v${APP_VERSION}` : `v${APP_VERSION} Yenilikleri`}
              </span>
              <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold uppercase">
                {lang === 'en' ? 'New' : 'Yeni'}
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white transition shrink-0"
          title={lang === 'en' ? 'Dismiss' : 'Kapat'}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <ul className="space-y-1.5 mb-3 text-[11px] text-slate-300 leading-snug">
        {latest.highlights.slice(0, 3).map((item, idx) => (
          <li key={idx} className="flex items-start gap-1.5">
            <span className="text-fuchsia-400 mt-0.5 shrink-0">•</span>
            <span>{lang === 'en' ? item.titleEn : item.titleTr}</span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
        <button
          onClick={onOpenFull}
          className="text-[11px] font-semibold text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 transition"
        >
          <span>{lang === 'en' ? 'See details & try' : 'Detayları gör & dene'}</span>
          <ArrowRight className="w-3 h-3" />
        </button>
        <button
          onClick={onDismiss}
          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1 transition"
        >
          <Check className="w-3 h-3 text-emerald-400" />
          <span>{lang === 'en' ? 'Got it' : 'Tamam'}</span>
        </button>
      </div>
    </div>
  );
};

interface WhatsNewModalProps {
  lang: Language;
  onTryExample: (exampleId: string) => void;
  onClose: () => void;
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  lang,
  onTryExample,
  onClose,
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="What is New in VLSI Studio"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[86dvh] sm:max-h-[82dvh] flex flex-col overflow-hidden text-slate-100 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-5 py-3.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-700 border border-sky-500/40 flex items-center justify-center shadow-sm">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white leading-tight">
                {lang === 'en' ? "What's New in VLSI Studio" : 'VLSI Studio Yenilikleri'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? `Release changelog • Currently on v${APP_VERSION}`
                  : `Sürüm notları • Mevcut sürüm v${APP_VERSION}`}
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

        {/* Scrollable Release Timeline */}
        <div className="p-5 overflow-y-auto space-y-5">
          {RELEASE_NOTES.map((rel, rIdx) => (
            <section
              key={rel.version}
              className={`rounded-xl border p-4 ${
                rIdx === 0
                  ? 'bg-slate-950/70 border-fuchsia-500/35'
                  : 'bg-slate-950/35 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap mb-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md font-mono text-xs font-bold border ${
                      rIdx === 0
                        ? 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    v{rel.version}
                  </span>
                  {rIdx === 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 font-semibold uppercase tracking-wide">
                      {lang === 'en' ? 'New' : 'Yeni'}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400">
                  {lang === 'en' ? rel.dateEn : rel.dateTr}
                </span>
              </div>

              <p className="text-xs text-slate-300 font-medium mb-3">
                {lang === 'en' ? rel.headlineEn : rel.headlineTr}
              </p>

              <div className="space-y-2.5">
                {rel.highlights.map((h, hIdx) => (
                  <div
                    key={hIdx}
                    className="rounded-lg bg-slate-900/90 border border-slate-800/90 px-3 py-2.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                        <span className="text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                          {lang === 'en' ? h.tagEn : h.tagTr}
                        </span>
                        <span className="text-xs font-semibold text-white">
                          {lang === 'en' ? h.titleEn : h.titleTr}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {lang === 'en' ? h.detailEn : h.detailTr}
                      </p>
                    </div>
                    {h.tryExampleId && (
                      <button
                        onClick={() => {
                          onClose();
                          onTryExample(h.tryExampleId!);
                        }}
                        className="shrink-0 self-center px-2.5 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-300 hover:text-sky-200 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition"
                      >
                        <span>{lang === 'en' ? h.tryLabelEn : h.tryLabelTr}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-950/70 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
          <span>
            {lang === 'en'
              ? 'Tip: Click the version pill in the header anytime to revisit release notes.'
              : 'İpucu: Sürüm notlarına dilediğiniz zaman üst bardaki sürüm rozetinden ulaşabilirsiniz.'}
          </span>
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs transition"
          >
            {lang === 'en' ? 'Close' : 'Kapat'}
          </button>
        </div>
      </div>
    </div>
  );
};
