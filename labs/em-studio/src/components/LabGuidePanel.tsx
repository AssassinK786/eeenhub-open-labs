import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, FlaskConical, HelpCircle, Play, XCircle } from 'lucide-react';
import { EmPreset, LabAction, LangMode, ThemeMode } from '../types/em';

interface LabGuidePanelProps {
  preset: EmPreset;
  theme: ThemeMode;
  lang: LangMode;
  onAction: (action: LabAction) => void;
}

export const LabGuidePanel: React.FC<LabGuidePanelProps> = ({
  preset,
  theme,
  lang,
  onAction,
}) => {
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const isLight = theme === 'light';
  const guide = preset.labGuide;

  useEffect(() => {
    setSelectedOpt(null);
  }, [preset.id]);

  const quiz = guide.quiz;
  const options = lang === 'tr' ? quiz.optionsTr : quiz.options;

  return (
    <div className="flex flex-col gap-3 p-3 text-xs overflow-y-auto h-full">
      {/* Lab Header Card */}
      <div
        className={`p-3 rounded-lg border ${
          isLight
            ? 'bg-gradient-to-br from-sky-50 to-indigo-50 border-sky-200 text-slate-800'
            : 'bg-gradient-to-br from-sky-950/60 to-indigo-950/50 border-sky-800/60 text-slate-100'
        }`}
      >
        <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-sky-500 mb-1">
          <BookOpen className="w-3.5 h-3.5" />
          {lang === 'tr' ? 'Etkileşimli Mühendislik Laboratuvarı' : 'Interactive Engineering Lab Guide'}
        </div>
        <div className="font-bold text-sm leading-snug mb-1">
          {lang === 'tr' ? preset.titleTr : preset.title}
        </div>
        <p className="text-[11.5px] opacity-85 leading-relaxed">
          {lang === 'tr' ? guide.theoryTr : guide.theoryEn}
        </p>
      </div>

      {/* Governing Equations */}
      <div
        className={`p-2.5 rounded-lg border ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
        }`}
      >
        <div className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-65 mb-2">
          {lang === 'tr' ? 'Temel Fizik Denklemleri' : 'Governing Equations'}
        </div>
        <div className="flex flex-col gap-1.5">
          {guide.formulas.map((f, idx) => (
            <div
              key={idx}
              className={`px-2.5 py-1.5 rounded border ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/80 border-slate-800'
              }`}
            >
              <div className="text-[10px] opacity-65 font-semibold">{f.label}</div>
              <div className="font-mono text-[11px] font-semibold text-sky-500 mt-0.5">{f.expr}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Guided Interactive Experiments */}
      <div
        className={`p-2.5 rounded-lg border ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
        }`}
      >
        <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider font-bold opacity-70 mb-2">
          <FlaskConical className="w-3.5 h-3.5 text-amber-500" />
          {lang === 'tr' ? 'Adım Adım Deney Görevleri' : 'Guided Lab Experiments'}
        </div>
        <div className="flex flex-col gap-2">
          {guide.experiments.map((exp, idx) => (
            <div
              key={idx}
              className={`p-2.5 rounded border ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
              }`}
            >
              <div className="font-semibold text-[11.5px] mb-1">
                {lang === 'tr' ? exp.titleTr : exp.titleEn}
              </div>
              <p className="text-[11px] opacity-80 leading-relaxed mb-2">
                {lang === 'tr' ? exp.descTr : exp.descEn}
              </p>
              {exp.action && (
                <button
                  type="button"
                  onClick={() => onAction(exp.action!)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-sky-600 hover:bg-sky-500 text-white transition cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  {lang === 'tr' ? exp.action.labelTr : exp.action.label}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Self-Check Concept Quiz */}
      <div
        className={`p-2.5 rounded-lg border ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
        }`}
      >
        <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider font-bold text-emerald-500 mb-1.5">
          <HelpCircle className="w-3.5 h-3.5" />
          {lang === 'tr' ? 'Kavram Kontrol Sorusu' : 'Concept Self-Check'}
        </div>
        <p className="font-semibold text-[11.5px] leading-snug mb-2">
          {lang === 'tr' ? quiz.questionTr : quiz.question}
        </p>
        <div className="flex flex-col gap-1.5">
          {options.map((opt, idx) => {
            const isPicked = selectedOpt === idx;
            const isCorrect = idx === quiz.correctIdx;
            let cls = isLight
              ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
              : 'bg-slate-950/60 hover:bg-slate-800 border-slate-800 text-slate-200';
            if (selectedOpt !== null) {
              if (isCorrect) {
                cls = isLight
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                  : 'bg-emerald-950/60 border-emerald-500 text-emerald-200 font-semibold';
              } else if (isPicked && !isCorrect) {
                cls = isLight
                  ? 'bg-red-50 border-red-400 text-red-900'
                  : 'bg-red-950/60 border-red-500 text-red-200';
              }
            }
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedOpt(idx)}
                className={`text-left px-2.5 py-1.5 rounded border text-[11px] flex items-center justify-between gap-2 transition cursor-pointer ${cls}`}
              >
                <span>{opt}</span>
                {selectedOpt !== null && isCorrect && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />}
                {selectedOpt !== null && isPicked && !isCorrect && <XCircle className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />}
              </button>
            );
          })}
        </div>
        {selectedOpt !== null && (
          <div
            className={`mt-2 p-2 rounded text-[11px] leading-relaxed border ${
              selectedOpt === quiz.correctIdx
                ? isLight
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                : isLight
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-amber-950/40 border-amber-800 text-amber-200'
            }`}
          >
            {lang === 'tr' ? quiz.explanationTr : quiz.explanation}
          </div>
        )}
      </div>
    </div>
  );
};
