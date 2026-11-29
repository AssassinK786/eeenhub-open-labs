import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  FlaskConical,
  HelpCircle,
  PencilRuler,
  Play,
  Plug,
  Puzzle,
  XCircle,
} from 'lucide-react';
import { DIY_PORT_PATTERNS, PRESET_ANATOMY } from '../data/presetAnatomy';
import { EmPreset, LabAction, LangMode, ThemeMode } from '../types/em';

interface LabGuidePanelProps {
  preset: EmPreset;
  theme: ThemeMode;
  lang: LangMode;
  onAction: (action: LabAction) => void;
  onLaunchBlankPcb?: () => void;
}

export const LabGuidePanel: React.FC<LabGuidePanelProps> = ({
  preset,
  theme,
  lang,
  onAction,
  onLaunchBlankPcb,
}) => {
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [showDiyGuide, setShowDiyGuide] = useState<boolean>(false);
  const isLight = theme === 'light';
  const tr = lang === 'tr';
  const guide = preset.labGuide;
  const anatomy = PRESET_ANATOMY[preset.id];

  useEffect(() => {
    setSelectedOpt(null);
  }, [preset.id]);

  const quiz = guide.quiz;
  const options = tr ? quiz.optionsTr : quiz.options;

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
          {tr ? 'Etkileşimli Mühendislik Laboratuvarı' : 'Interactive Engineering Lab Guide'}
        </div>
        <div className="font-bold text-sm leading-snug mb-1">
          {tr ? preset.titleTr : preset.title}
        </div>
        <p className="text-[11.5px] opacity-85 leading-relaxed">
          {tr ? guide.theoryTr : guide.theoryEn}
        </p>
      </div>

      {/* NEW: PLAIN-LANGUAGE ANATOMY CARD ("Why is it shaped like this? Why are Ports & Probes there?") */}
      {anatomy && (
        <div
          className={`p-3 rounded-lg border space-y-2.5 ${
            isLight
              ? 'bg-amber-50/60 border-amber-200 text-slate-800'
              : 'bg-amber-950/20 border-amber-700/50 text-slate-100'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-amber-400">
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>
              {tr ? 'Bu Örnek Neden Böyle? (Şekil · Port · Prob)' : 'Why Is This Built Like This? (Shape · Ports · Probes)'}
            </span>
          </div>

          <div className="space-y-2 text-[11px] leading-relaxed">
            <div
              className={`p-2 rounded border ${
                isLight ? 'bg-white border-amber-200/80' : 'bg-slate-950/70 border-slate-800'
              }`}
            >
              <div className="font-bold text-amber-400 flex items-center gap-1 mb-0.5 text-[10.5px]">
                <Puzzle className="w-3 h-3 shrink-0" />
                {tr ? 'Şekil Neden Böyle?' : 'Why This Shape?'}
              </div>
              <p className="opacity-90">{tr ? anatomy.whyShapeTr : anatomy.whyShapeEn}</p>
            </div>

            <div
              className={`p-2 rounded border ${
                isLight ? 'bg-white border-rose-200/80' : 'bg-slate-950/70 border-slate-800'
              }`}
            >
              <div className="font-bold text-rose-400 flex items-center gap-1 mb-0.5 text-[10.5px]">
                <Plug className="w-3 h-3 shrink-0" />
                {tr ? 'Portlar (P1 / P2) Neden Tam Orada?' : 'Why Are Ports (P1 / P2) Placed There?'}
              </div>
              <p className="opacity-90">{tr ? anatomy.whyPortsTr : anatomy.whyPortsEn}</p>
            </div>

            <div
              className={`p-2 rounded border ${
                isLight ? 'bg-white border-sky-200/80' : 'bg-slate-950/70 border-slate-800'
              }`}
            >
              <div className="font-bold text-sky-400 flex items-center gap-1 mb-0.5 text-[10.5px]">
                <Crosshair className="w-3 h-3 shrink-0" />
                {tr ? 'Problar (⊕) Neden Orada?' : 'Why Are Probes (⊕) Placed There?'}
              </div>
              <p className="opacity-90">{tr ? anatomy.whyProbesTr : anatomy.whyProbesEn}</p>
            </div>

            <div
              className={`p-2 rounded border ${
                isLight ? 'bg-emerald-50 border-emerald-200' : 'bg-emerald-950/30 border-emerald-800/60'
              }`}
            >
              <div className="font-bold text-emerald-400 flex items-center gap-1 mb-0.5 text-[10.5px]">
                <PencilRuler className="w-3 h-3 shrink-0" />
                {tr ? 'Kendin Çizerken Port Kuralı:' : 'DIY Port Rule For Your Own Design:'}
              </div>
              <p className="opacity-90">{tr ? anatomy.diyPortRuleTr : anatomy.diyPortRuleEn}</p>
            </div>
          </div>

          {/* Expandable Visual 4-Pattern "Where Do I Put Port P1?" Cheat Sheet */}
          <div className="pt-1 border-t border-current/10">
            <button
              type="button"
              onClick={() => setShowDiyGuide((v) => !v)}
              className="w-full flex items-center justify-between text-[11px] font-bold text-teal-400 hover:text-teal-300 cursor-pointer py-0.5"
            >
              <span className="flex items-center gap-1.5">
                <PencilRuler className="w-3.5 h-3.5" />
                {tr
                  ? 'Kendi Antenimi Çizerken Portu Nereye Koymalıyım? (4 Şema)'
                  : 'Where Do I Put Port P1 on My Own Antenna? (4 Diagrams)'}
              </span>
              {showDiyGuide ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>

            {showDiyGuide && (
              <div className="mt-2 space-y-2">
                <p className="text-[10.5px] opacity-85 leading-snug">
                  {tr
                    ? '💡 Metal dalgayı durdurur ama yüzeyinde ileri-geri sallanan elektronlar hoparlör zarı gibi dalga yayar! Üçgen, dikdörtgen, beşgen — her şekil anten olabilir; yeter ki Port P1\'i doğru besleme noktasına koyun:'
                    : '💡 Metal blocks waves inside, yet oscillating surface electrons radiate like a loudspeaker cone! Triangles, rectangles, pentagons — any shape radiates when Port P1 sits at the right feed point:'}
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {DIY_PORT_PATTERNS.map((pat) => (
                    <div
                      key={pat.id}
                      className={`p-2 rounded border flex items-center gap-2.5 ${
                        isLight ? 'bg-white border-slate-200' : 'bg-slate-950/85 border-slate-800'
                      }`}
                    >
                      <MiniPortDiagram kind={pat.id} />
                      <div className="min-w-0">
                        <div className="font-bold text-[10.5px] text-sky-400">
                          {tr ? pat.titleTr : pat.titleEn}
                        </div>
                        <p className="text-[10px] opacity-80 leading-snug mt-0.5">
                          {tr ? pat.ruleTr : pat.ruleEn}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                {onLaunchBlankPcb && (
                  <button
                    type="button"
                    onClick={onLaunchBlankPcb}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition"
                  >
                    <PencilRuler className="w-3.5 h-3.5" />
                    {tr ? 'Boş Tuval Aç — Kendi Antenimi Çizeyim!' : 'Open Blank Canvas — Draw My Own Antenna!'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Governing Equations */}
      <div
        className={`p-2.5 rounded-lg border ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
        }`}
      >
        <div className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-65 mb-2">
          {tr ? 'Temel Fizik Denklemleri' : 'Governing Equations'}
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
          {tr ? 'Adım Adım Deney Görevleri' : 'Guided Lab Experiments'}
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
                {tr ? exp.titleTr : exp.titleEn}
              </div>
              <p className="text-[11px] opacity-80 leading-relaxed mb-2">
                {tr ? exp.descTr : exp.descEn}
              </p>
              {exp.action && (
                <button
                  type="button"
                  onClick={() => onAction(exp.action!)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-sky-600 hover:bg-sky-500 text-white transition cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  {tr ? exp.action.labelTr : exp.action.label}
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
          {tr ? 'Kavram Kontrol Sorusu' : 'Concept Self-Check'}
        </div>
        <p className="font-semibold text-[11.5px] leading-snug mb-2">
          {tr ? quiz.questionTr : quiz.question}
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
            {tr ? quiz.explanationTr : quiz.explanation}
          </div>
        )}
      </div>
    </div>
  );
};

/** Crisp 64x46 visual mini-schematic showing EXACTLY where Port P1 (red) sits on each topology! */
const MiniPortDiagram: React.FC<{ kind: 'dipole' | 'patch' | 'ifa' | 'waveguide' }> = ({ kind }) => (
  <svg viewBox="0 0 64 46" className="w-16 h-11 rounded border border-slate-700/70 bg-[#070e18] shrink-0">
    {kind === 'dipole' && (
      <>
        <rect x={29} y={4} width={6} height={15} fill="#f59e0b" rx={1} />
        <rect x={29} y={27} width={6} height={15} fill="#f59e0b" rx={1} />
        <line x1={32} y1={19} x2={32} y2={27} stroke="#ef4444" strokeWidth={3} />
        <text x={40} y={26} fontSize="8.5" fontWeight="bold" fill="#fb7185" fontFamily="monospace">P1</text>
      </>
    )}
    {kind === 'patch' && (
      <>
        <rect x={26} y={9} width={30} height={28} fill="#f59e0b" rx={1.5} />
        <rect x={8} y={20} width={22} height={6} fill="#f59e0b" />
        <line x1={9} y1={18} x2={9} y2={28} stroke="#ef4444" strokeWidth={3} />
        <text x={5} y={14} fontSize="8" fontWeight="bold" fill="#fb7185" fontFamily="monospace">P1</text>
      </>
    )}
    {kind === 'ifa' && (
      <>
        <rect x={4} y={6} width={22} height={34} fill="#b45309" rx={1} />
        <text x={15} y={25} textAnchor="middle" fontSize="7" fill="#fef3c7" fontFamily="monospace">GND</text>
        <rect x={26} y={10} width={18} height={3.5} fill="#f59e0b" />
        <rect x={32} y={21} width={12} height={3.5} fill="#f59e0b" />
        <rect x={44} y={10} width={4} height={26} fill="#f59e0b" />
        <line x1={27} y1={22.7} x2={32} y2={22.7} stroke="#ef4444" strokeWidth={3.2} />
        <text x={28} y={34} fontSize="8" fontWeight="bold" fill="#fb7185" fontFamily="monospace">P1</text>
      </>
    )}
    {kind === 'waveguide' && (
      <>
        <rect x={4} y={4} width={56} height={8} fill="#d97706" />
        <rect x={4} y={34} width={56} height={8} fill="#d97706" />
        <line x1={12} y1={12} x2={12} y2={34} stroke="#ef4444" strokeWidth={2.8} />
        <line x1={52} y1={12} x2={52} y2={34} stroke="#38bdf8" strokeWidth={2.8} />
        <text x={15} y={25} fontSize="7.5" fontWeight="bold" fill="#fb7185" fontFamily="monospace">P1</text>
        <text x={38} y={25} fontSize="7.5" fontWeight="bold" fill="#38bdf8" fontFamily="monospace">P2</text>
      </>
    )}
  </svg>
);
