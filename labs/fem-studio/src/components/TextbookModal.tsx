import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  PanelLeft,
  PanelRight,
  Play,
  X,
} from 'lucide-react';
import { FEM_TEXTBOOK_CHAPTERS } from '../data/textbook';
import { FemTextbookChapter, Language } from '../types/fem';

export type TextbookDockMode = 'dock-right' | 'dock-left' | 'expanded';

interface TextbookModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeChapterIdx: number;
  onSelectChapter: (idx: number) => void;
  dockMode: TextbookDockMode;
  onChangeDockMode: (mode: TextbookDockMode) => void;
  hasUnsavedEdits: boolean;
  onLaunchPreset: (presetId: string) => void;
  lang: Language;
  isLight: boolean;
}

const ChapterDiagram: React.FC<{ diagramKey: FemTextbookChapter['diagramKey']; isLight: boolean }> = ({
  diagramKey,
  isLight,
}) => {
  const bg = isLight ? '#f8fafc' : '#0b1120';
  const stroke = isLight ? '#334155' : '#94a3b8';
  const accent = '#38bdf8';

  return (
    <svg
      viewBox="0 0 360 118"
      className="w-full h-[112px] rounded-lg border border-slate-500/25"
      style={{ background: bg }}
    >
      {diagramKey === 'weak_form' && (
        <>
          <polygon points="35,92 105,22 145,92" fill="rgba(56,189,248,0.18)" stroke={accent} strokeWidth="1.6" />
          <polygon points="105,22 185,34 145,92" fill="rgba(16,185,129,0.15)" stroke="#10b981" strokeWidth="1.6" />
          <circle cx="105" cy="22" r="4" fill="#f59e0b" />
          <text x="112" y="20" fontSize="10" fill={stroke} fontFamily="JetBrains Mono, monospace">N_i = 1</text>
          <text x="200" y="45" fontSize="10.5" fill={accent} fontFamily="JetBrains Mono, monospace">∫ κ ∇w·∇u dA = ∫ w f dA</text>
          <text x="200" y="68" fontSize="9.5" fill={stroke} fontFamily="JetBrains Mono, monospace">Local 3×3 → Global K u = b</text>
          <text x="200" y="88" fontSize="9.5" fill="#10b981" fontFamily="JetBrains Mono, monospace">SPD Banded LDLᵀ Solver</text>
        </>
      )}
      {diagramKey === 'delaunay' && (
        <>
          <circle cx="95" cy="60" r="38" fill="none" stroke="#f59e0b" strokeDasharray="4 3" strokeWidth="1.3" />
          <polygon points="62,78 95,22 132,68" fill="rgba(56,189,248,0.18)" stroke={accent} strokeWidth="1.7" />
          <circle cx="62" cy="78" r="3.5" fill={accent} />
          <circle cx="95" cy="22" r="3.5" fill={accent} />
          <circle cx="132" cy="68" r="3.5" fill={accent} />
          <circle cx="78" cy="50" r="3" fill="#f43f5e" />
          <circle cx="113" cy="45" r="3" fill="#f43f5e" />
          <circle cx="97" cy="73" r="3" fill="#f43f5e" />
          <text x="165" y="40" fontSize="10.5" fill={accent} fontFamily="JetBrains Mono, monospace">Empty Circumcircle</text>
          <text x="165" y="62" fontSize="9.5" fill="#f43f5e" fontFamily="JetBrains Mono, monospace">● Red: P2 Midside Nodes</text>
          <text x="165" y="82" fontSize="9.5" fill={stroke} fontFamily="JetBrains Mono, monospace">Maximizes min interior angle</text>
        </>
      )}
      {diagramKey === 'electrostatics' && (
        <>
          <rect x="30" y="76" width="150" height="24" fill="rgba(16,185,129,0.28)" stroke="#10b981" strokeWidth="1.4" />
          <rect x="82" y="68" width="46" height="8" fill="rgba(245,158,11,0.7)" stroke="#f59e0b" strokeWidth="1.4" />
          <path d="M88,68 Q70,40 50,76 M105,68 L105,100 M122,68 Q140,40 160,76" fill="none" stroke={accent} strokeWidth="1.5" />
          <line x1="25" y1="100" x2="185" y2="100" stroke={stroke} strokeWidth="2.4" />
          <text x="198" y="42" fontSize="10" fill={accent} fontFamily="JetBrains Mono, monospace">FR-4 (εr=4.4) + Air</text>
          <text x="198" y="64" fontSize="10" fill="#f59e0b" fontFamily="JetBrains Mono, monospace">ε_eff = C′ / C₀′</text>
          <text x="198" y="86" fontSize="10" fill="#10b981" fontFamily="JetBrains Mono, monospace">Z₀ = 1 / (c₀ √(C′C₀′))</text>
        </>
      )}
      {diagramKey === 'magnetostatics' && (
        <>
          <path d="M40,24 H135 V48 H115 V40 H60 V78 H115 V70 H135 V94 H40 Z" fill="rgba(99,102,241,0.35)" stroke="#818cf8" strokeWidth="1.6" />
          <rect x="24" y="42" width="14" height="34" fill="rgba(245,158,11,0.5)" stroke="#f59e0b" />
          <rect x="62" y="42" width="14" height="34" fill="rgba(245,158,11,0.5)" stroke="#f59e0b" />
          <path d="M50,58 V32 H125 V86 H50 Z" fill="none" stroke={accent} strokeWidth="1.4" strokeDasharray="4 2" />
          <text x="155" y="44" fontSize="10" fill="#818cf8" fontFamily="JetBrains Mono, monospace">Core μr = 2000</text>
          <text x="155" y="64" fontSize="10" fill={accent} fontFamily="JetBrains Mono, monospace">Gap stores &gt;95% W_m</text>
          <text x="155" y="84" fontSize="9.5" fill={stroke} fontFamily="JetBrains Mono, monospace">Iso-Az = Flux Lines</text>
        </>
      )}
      {diagramKey === 'thermal' && (
        <>
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={34 + i * 24} y="18" width="10" height="46" fill="rgba(148,163,184,0.35)" stroke="#94a3b8" />
          ))}
          <rect x="30" y="64" width="114" height="12" fill="rgba(148,163,184,0.45)" stroke="#94a3b8" />
          <rect x="52" y="76" width="70" height="9" fill="rgba(245,158,11,0.6)" stroke="#f59e0b" />
          <rect x="70" y="85" width="34" height="10" fill="rgba(244,63,94,0.75)" stroke="#f43f5e" />
          <text x="165" y="38" fontSize="10" fill={accent} fontFamily="JetBrains Mono, monospace">Convection h(T−T∞)</text>
          <text x="165" y="62" fontSize="10" fill="#f59e0b" fontFamily="JetBrains Mono, monospace">Cu Spreader (k=401)</text>
          <text x="165" y="86" fontSize="10" fill="#f43f5e" fontFamily="JetBrains Mono, monospace">Si Die Power P_in</text>
        </>
      )}
      {diagramKey === 'joule' && (
        <>
          <path d="M24,30 H72 V48 H132 V30 H180 V88 H132 V70 H72 V88 H24 Z" fill="rgba(245,158,11,0.3)" stroke="#f59e0b" strokeWidth="1.6" />
          <ellipse cx="102" cy="59" rx="22" ry="12" fill="rgba(244,63,94,0.55)" />
          <text x="196" y="40" fontSize="10" fill="#f43f5e" fontFamily="JetBrains Mono, monospace">Q = σ(T) |∇V|²</text>
          <text x="196" y="62" fontSize="10" fill="#f59e0b" fontFamily="JetBrains Mono, monospace">σ(T) = σ₀/[1+αΔT]</text>
          <text x="196" y="84" fontSize="9.5" fill={accent} fontFamily="JetBrains Mono, monospace">2-Way Iterative Loop</text>
        </>
      )}
      {diagramKey === 'structural' && (
        <>
          <rect x="30" y="24" width="132" height="70" fill="rgba(56,189,248,0.16)" stroke={accent} strokeWidth="1.6" />
          <circle cx="96" cy="59" r="16" fill={bg} stroke="#f43f5e" strokeWidth="1.8" />
          <circle cx="96" cy="43" r="4" fill="#f43f5e" />
          <circle cx="96" cy="75" r="4" fill="#f43f5e" />
          <text x="176" y="40" fontSize="10" fill="#f43f5e" fontFamily="JetBrains Mono, monospace">Pole Peak σ ≈ 3 σ₀</text>
          <text x="176" y="62" fontSize="10" fill={accent} fontFamily="JetBrains Mono, monospace">P2 LST: Zero Locking</text>
          <text x="176" y="84" fontSize="9.5" fill="#10b981" fontFamily="JetBrains Mono, monospace">SF = σ_yield / σ_vm</text>
        </>
      )}
      {diagramKey === 'modal' && (
        <>
          <line x1="34" y1="22" x2="34" y2="96" stroke={stroke} strokeWidth="3" />
          <path d="M34,59 Q95,59 168,26" fill="none" stroke={accent} strokeWidth="2.4" />
          <path d="M34,59 Q85,22 124,78 T168,42" fill="none" stroke="#10b981" strokeWidth="1.8" strokeDasharray="4 3" />
          <text x="182" y="40" fontSize="10" fill={accent} fontFamily="JetBrains Mono, monospace">Mode 1 (f₁): Bending</text>
          <text x="182" y="62" fontSize="10" fill="#10b981" fontFamily="JetBrains Mono, monospace">Mode 2 (6.27·f₁)</text>
          <text x="182" y="84" fontSize="9.5" fill="#f59e0b" fontFamily="JetBrains Mono, monospace">K φ_k = (2πf_k)² M φ_k</text>
        </>
      )}
    </svg>
  );
};

export const TextbookModal: React.FC<TextbookModalProps> = ({
  isOpen,
  onClose,
  activeChapterIdx,
  onSelectChapter,
  dockMode,
  onChangeDockMode,
  hasUnsavedEdits,
  onLaunchPreset,
  lang,
  isLight,
}) => {
  const [quizSelection, setQuizSelection] = useState<Record<string, number>>({});
  const [pendingLaunchPreset, setPendingLaunchPreset] = useState<string | null>(null);

  if (!isOpen) return null;

  const ch = FEM_TEXTBOOK_CHAPTERS[activeChapterIdx] ?? FEM_TEXTBOOK_CHAPTERS[0];
  const pickedQuiz = quizSelection[ch.id];

  const requestLaunch = (presetId: string) => {
    if (hasUnsavedEdits) {
      setPendingLaunchPreset(presetId);
    } else {
      onLaunchPreset(presetId);
    }
  };

  const containerClass =
    dockMode === 'expanded'
      ? 'fixed inset-4 z-50 rounded-xl shadow-2xl'
      : dockMode === 'dock-left'
        ? 'fixed top-11 bottom-6 left-0 w-[420px] max-w-[92vw] z-40 border-r shadow-2xl'
        : 'fixed top-11 bottom-6 right-0 w-[420px] max-w-[92vw] z-40 border-l shadow-2xl';

  return (
    <>
      {dockMode === 'expanded' && (
        <div className="fixed inset-0 z-40 bg-black/65 backdrop-blur-xs" onClick={onClose} />
      )}

      <div
        className={`${containerClass} flex flex-col border overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-3.5 py-2.5 border-b flex-shrink-0 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-rose-500 flex-shrink-0" />
            <div className="truncate">
              <div className="text-xs font-extrabold truncate">
                {lang === 'tr' ? 'FEM 101 Etkileşimli Ders Kitabı' : 'FEM 101 Interactive Textbook'}
              </div>
              <div className="text-[10px] font-mono opacity-65">
                {lang === 'tr' ? `Bölüm ${ch.number} / 8 · ${ch.readTimeMin} dk` : `Chapter ${ch.number} / 8 · ${ch.readTimeMin} min`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              title="Dock Left"
              onClick={() => onChangeDockMode('dock-left')}
              className={`p-1 rounded cursor-pointer ${dockMode === 'dock-left' ? 'bg-sky-600 text-white' : 'hover:bg-slate-500/20'}`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Dock Right"
              onClick={() => onChangeDockMode('dock-right')}
              className={`p-1 rounded cursor-pointer ${dockMode === 'dock-right' ? 'bg-sky-600 text-white' : 'hover:bg-slate-500/20'}`}
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Expand Full View"
              onClick={() => onChangeDockMode(dockMode === 'expanded' ? 'dock-right' : 'expanded')}
              className={`p-1 rounded cursor-pointer ${dockMode === 'expanded' ? 'bg-sky-600 text-white' : 'hover:bg-slate-500/20'}`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-500/20 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Chapter Pill Bar */}
        <div
          className={`flex items-center gap-1 px-3 py-1.5 border-b overflow-x-auto flex-shrink-0 ${
            isLight ? 'bg-slate-100/80 border-slate-200' : 'bg-slate-900/60 border-slate-800'
          }`}
        >
          {FEM_TEXTBOOK_CHAPTERS.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectChapter(idx)}
              className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold flex-shrink-0 cursor-pointer transition ${
                idx === activeChapterIdx
                  ? 'bg-sky-600 text-white'
                  : isLight
                    ? 'bg-white text-slate-700 hover:bg-slate-200'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Ch.{item.number}
            </button>
          ))}
        </div>

        {/* Chapter Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div>
            <h3 className="text-base font-extrabold tracking-tight">
              {ch.number}. {lang === 'tr' ? ch.titleTr : ch.titleEn}
            </h3>
            <p className="text-[11.5px] opacity-75 mt-0.5">
              {lang === 'tr' ? ch.subtitleTr : ch.subtitleEn}
            </p>
          </div>

          <ChapterDiagram diagramKey={ch.diagramKey} isLight={isLight} />

          {/* Launch Lab CTA */}
          <button
            type="button"
            onClick={() => requestLaunch(ch.presetId)}
            className="w-full py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer transition"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {lang === 'tr'
              ? 'Bu Bölümün Canlı FEM Deneyini Tuvalde Başlat'
              : 'Launch Interactive FEM Lab for This Chapter'}
          </button>

          {/* Key Equations */}
          <div className="space-y-1.5">
            {ch.equations.map((eq, i) => (
              <div
                key={i}
                className={`px-3 py-2 rounded-lg border font-mono ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="text-[11.5px] font-bold text-sky-400">{eq.latex}</div>
                <div className="text-[10px] opacity-65 mt-0.5 font-sans">
                  {lang === 'tr' ? eq.labelTr : eq.labelEn}
                </div>
              </div>
            ))}
          </div>

          {/* Prose Sections */}
          {ch.sections.map((sec, idx) => (
            <div key={idx} className="space-y-1.5">
              <h4 className="font-bold text-xs text-sky-400">
                {lang === 'tr' ? sec.headingTr : sec.headingEn}
              </h4>
              {(lang === 'tr' ? sec.bodyTr : sec.bodyEn).map((para, pIdx) => (
                <p key={pIdx} className="leading-relaxed opacity-90 text-[12px]">
                  {para}
                </p>
              ))}
            </div>
          ))}

          {/* Hands-on Steps */}
          <div
            className={`p-3 rounded-lg border space-y-1.5 ${
              isLight ? 'bg-emerald-50/70 border-emerald-200' : 'bg-emerald-950/25 border-emerald-800/50'
            }`}
          >
            <div className="font-bold text-[11px] uppercase tracking-wider text-emerald-400">
              {lang === 'tr' ? 'Uygulamalı Deney Adımları' : 'Hands-On Lab Steps'}
            </div>
            <ol className="list-decimal list-inside space-y-1 text-[11.5px] opacity-90">
              {(lang === 'tr' ? ch.experimentStepsTr : ch.experimentStepsEn).map((st, i) => (
                <li key={i}>{st}</li>
              ))}
            </ol>
          </div>

          {/* Self-Check Quiz */}
          <div
            className={`p-3 rounded-lg border space-y-2 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/75 border-slate-800'
            }`}
          >
            <div className="font-bold text-[11px] uppercase tracking-wider text-amber-400">
              {lang === 'tr' ? 'Kendini Test Et' : 'Self-Check Concept Quiz'}
            </div>
            <p className="font-semibold text-xs">
              {lang === 'tr' ? ch.quiz.questionTr : ch.quiz.questionEn}
            </p>
            <div className="space-y-1.5">
              {(lang === 'tr' ? ch.quiz.optionsTr : ch.quiz.optionsEn).map((opt, idx) => {
                const isSelected = pickedQuiz === idx;
                const isRight = idx === ch.quiz.correctIdx;
                let cls = isLight
                  ? 'bg-white border-slate-200 hover:border-sky-400'
                  : 'bg-slate-950 border-slate-800 hover:border-sky-500';
                if (pickedQuiz !== undefined) {
                  if (isRight) cls = 'bg-emerald-600/20 border-emerald-500 text-emerald-300';
                  else if (isSelected) cls = 'bg-rose-600/20 border-rose-500 text-rose-300';
                }
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setQuizSelection((prev) => ({ ...prev, [ch.id]: idx }))}
                    className={`w-full text-left px-2.5 py-1.5 rounded border text-[11.5px] transition cursor-pointer ${cls}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
            {pickedQuiz !== undefined && (
              <div className="flex items-start gap-1.5 text-[11px] pt-1 text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                <span>{lang === 'tr' ? ch.quiz.explanationTr : ch.quiz.explanationEn}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Prev / Next */}
        <div
          className={`flex items-center justify-between px-3.5 py-2 border-t flex-shrink-0 text-xs ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <button
            type="button"
            disabled={activeChapterIdx === 0}
            onClick={() => onSelectChapter(Math.max(0, activeChapterIdx - 1))}
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-500/20 disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            {lang === 'tr' ? 'Önceki' : 'Previous'}
          </button>
          <span className="font-mono text-[10.5px] opacity-60">
            {activeChapterIdx + 1} / {FEM_TEXTBOOK_CHAPTERS.length}
          </span>
          <button
            type="button"
            disabled={activeChapterIdx === FEM_TEXTBOOK_CHAPTERS.length - 1}
            onClick={() =>
              onSelectChapter(Math.min(FEM_TEXTBOOK_CHAPTERS.length - 1, activeChapterIdx + 1))
            }
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-500/20 disabled:opacity-30 cursor-pointer"
          >
            {lang === 'tr' ? 'Sonraki' : 'Next'}
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Safe Reset Confirmation Modal if user modified CAD scene */}
      {pendingLaunchPreset && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4">
          <div
            className={`w-full max-w-[420px] rounded-xl border p-4 space-y-3 shadow-2xl ${
              isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
            }`}
          >
            <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
              <AlertTriangle className="w-4.5 h-4.5" />
              {lang === 'tr' ? 'Mevcut CAD Değişiklikleri Sıfırlansın mı?' : 'Replace Current CAD Edits?'}
            </div>
            <p className="text-xs opacity-80 leading-relaxed">
              {lang === 'tr'
                ? 'Bu bölümün deneyini başlatmak tuvaldeki özel düzenlemelerinizi bu hazır laboratuvarla değiştirecektir.'
                : 'Launching this chapter lab will replace your custom CAD edits on the canvas with the chapter preset.'}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingLaunchPreset(null)}
                className="px-3 py-1.5 rounded border border-slate-500/40 text-xs cursor-pointer"
              >
                {lang === 'tr' ? 'Vazgeç' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingLaunchPreset;
                  setPendingLaunchPreset(null);
                  onLaunchPreset(id);
                }}
                className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs cursor-pointer"
              >
                {lang === 'tr' ? 'Evet, Başlat' : 'Yes, Launch Lab'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
