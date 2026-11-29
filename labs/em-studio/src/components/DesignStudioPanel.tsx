import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Eye,
  GraduationCap,
  Lightbulb,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import {
  ChallengeEvalResult,
  DESIGN_CHALLENGES,
  DesignChallengeDef,
  DesignSceneBundle,
} from '../data/designChallenges';
import { LangMode, ThemeMode } from '../types/em';
import { InfoTip } from './InfoTip';

interface DesignStudioPanelProps {
  theme: ThemeMode;
  lang: LangMode;
  onLoadScene: (scene: DesignSceneBundle) => void;
}

const COMPLETED_STORAGE_KEY = 'eeenhub-em-design-completed-v1';

export const DesignStudioPanel: React.FC<DesignStudioPanelProps> = ({
  theme,
  lang,
  onLoadScene,
}) => {
  const isLight = theme === 'light';
  const tr = lang === 'tr';

  const [activeId, setActiveId] = useState<DesignChallengeDef['id']>(DESIGN_CHALLENGES[0].id);
  const [paramVal, setParamVal] = useState<number>(DESIGN_CHALLENGES[0].startParam);
  const [mode, setMode] = useState<'intro' | 'example' | 'challenge'>('intro');
  const [showHint, setShowHint] = useState<boolean>(false);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [evalResult, setEvalResult] = useState<ChallengeEvalResult | null>(null);
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(COMPLETED_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const challenge =
    DESIGN_CHALLENGES.find((c) => c.id === activeId) ?? DESIGN_CHALLENGES[0];

  const selectChallenge = (id: DesignChallengeDef['id']) => {
    const next = DESIGN_CHALLENGES.find((c) => c.id === id) ?? DESIGN_CHALLENGES[0];
    setActiveId(id);
    setParamVal(next.startParam);
    setMode('intro');
    setShowHint(false);
    setEvalResult(null);
  };

  useEffect(() => {
    try {
      localStorage.setItem(COMPLETED_STORAGE_KEY, JSON.stringify(completedIds));
    } catch {
      /* ignore */
    }
  }, [completedIds]);

  const handleWatchExample = () => {
    setMode('example');
    setEvalResult(null);
    onLoadScene(challenge.buildExampleScene());
  };

  const handleStartChallenge = (customVal?: number) => {
    const val = customVal ?? challenge.startParam;
    setParamVal(val);
    setMode('challenge');
    setEvalResult(null);
    onLoadScene(challenge.buildChallengeScene(val));
  };

  const handleSliderChange = (nextVal: number) => {
    setParamVal(nextVal);
    setMode('challenge');
    setEvalResult(null);
    onLoadScene(challenge.buildChallengeScene(nextVal));
  };

  const handleVerifyWithFdtd = () => {
    setIsChecking(true);
    // Yield one frame so the button spinner paints before the ~300 ms real FDTD run
    setTimeout(() => {
      try {
        const res = challenge.evaluateChallenge(paramVal);
        setEvalResult(res);
        if (res.passed && !completedIds.includes(challenge.id)) {
          setCompletedIds((prev) => [...prev, challenge.id]);
        }
      } finally {
        setIsChecking(false);
      }
    }, 24);
  };

  const isDone = completedIds.includes(challenge.id);

  return (
    <div className="flex flex-col gap-3 p-3 text-xs overflow-y-auto h-full">
      {/* Header & Progress Bar */}
      <div
        className={`p-2.5 rounded-lg border space-y-2 ${
          isLight ? 'bg-indigo-50/70 border-indigo-200' : 'bg-indigo-950/30 border-indigo-800/60'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-xs text-indigo-400">
            <GraduationCap className="w-4 h-4 shrink-0" />
            <span>{tr ? 'Etkileşimli Tasarım Görevleri' : 'Interactive Design Studio'}</span>
            <InfoTip
              theme={theme}
              title={tr ? 'Nasıl Çalışır?' : 'How Does This Work?'}
              text={
                tr
                  ? '1) Önce çalışan bir örneği canlı dalgayla izleyip "neden böyle?" sorusunun mantığını görün. 2) "Göreve Başla" diyerek hedef frekans/kural için kendi tasarımınızı ayarlayın. 3) "Gerçek FDTD ile Kontrol Et" tuşuna basıp Maxwell çözücüsüyle anında doğrulayın!'
                  : '1) First watch a working live example to see WHY it is sized that way. 2) Click Start Challenge to tune your own design for a new target. 3) Click Check With Real FDTD to verify with full-wave Maxwell physics!'
              }
            />
          </div>
          <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
            🏆 {completedIds.length}/{DESIGN_CHALLENGES.length}
          </span>
        </div>

        {/* 4 Mission Selector Pills */}
        <div className="grid grid-cols-4 gap-1">
          {DESIGN_CHALLENGES.map((c) => {
            const active = c.id === activeId;
            const done = completedIds.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => selectChallenge(c.id)}
                className={`px-1.5 py-1.5 rounded text-[10.5px] font-bold border transition cursor-pointer truncate ${
                  active
                    ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                    : isLight
                    ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {done ? '✓ ' : ''}
                {tr ? c.shortTabTr : c.shortTabEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mission Title */}
      <div className="px-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
            {tr ? challenge.domainTagTr : challenge.domainTagEn}
          </span>
          {isDone && (
            <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-1">
              <Award className="w-3.5 h-3.5" />
              {tr ? 'Tamamlandı' : 'Completed'}
            </span>
          )}
        </div>
        <h3 className="text-sm font-extrabold leading-snug mt-0.5">
          {tr ? challenge.titleTr : challenge.titleEn}
        </h3>
      </div>

      {/* STEP 1: FIRST UNDERSTAND WHY (EXAMPLE) */}
      <div
        className={`p-2.5 rounded-lg border space-y-2 ${
          isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-[11px] text-sky-400">
            {tr ? '1. Önce Anla: ' : '1. First Understand: '}
            {tr ? challenge.whyTitleTr : challenge.whyTitleEn}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed opacity-85">
          {tr ? challenge.whyBodyTr : challenge.whyBodyEn}
        </p>
        <div
          className={`px-2.5 py-1.5 rounded border font-mono text-[11px] font-bold text-center ${
            isLight
              ? 'bg-white border-sky-200 text-sky-800'
              : 'bg-slate-950 border-sky-900/60 text-sky-300'
          }`}
        >
          {challenge.formulaText}
        </div>
        <p className="text-[10.5px] opacity-75 leading-snug">
          {tr ? challenge.formulaNoteTr : challenge.formulaNoteEn}
        </p>
        <button
          type="button"
          onClick={handleWatchExample}
          className={`w-full py-1.5 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
            mode === 'example'
              ? 'bg-sky-600 border-sky-500 text-white'
              : isLight
              ? 'bg-white border-sky-300 text-sky-700 hover:bg-sky-50'
              : 'bg-slate-950 border-sky-700/60 text-sky-300 hover:bg-sky-950/40'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          {tr ? 'Çalışan Örneği Tuvalde Gör' : 'Load Working Example on Canvas'}
        </button>
      </div>

      {/* STEP 2: YOUR TURN! INTERACTIVE DESIGN SLIDER */}
      <div
        className={`p-2.5 rounded-lg border space-y-2.5 ${
          isLight ? 'bg-amber-50/60 border-amber-200' : 'bg-amber-950/20 border-amber-800/50'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-[11px] text-amber-400 flex items-center gap-1">
            <Target className="w-3.5 h-3.5" />
            {tr ? '2. Sıra Sende! Şimdi Sen Tasarla' : '2. Your Turn! Design It Yourself'}
          </span>
          <button
            type="button"
            onClick={() => handleStartChallenge(challenge.startParam)}
            className="text-[10px] font-semibold px-2 py-0.5 rounded border border-amber-500/40 text-amber-400 hover:bg-amber-500/15 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            {mode === 'challenge' ? (tr ? 'Sıfırla' : 'Reset') : tr ? 'Göreve Başla' : 'Start Mission'}
          </button>
        </div>

        <p className="text-[11px] leading-relaxed opacity-90">
          {tr ? challenge.missionGoalTr : challenge.missionGoalEn}
        </p>

        {/* Live Design Parameter Slider (updates live 2D FDTD canvas in real time!) */}
        <div
          className={`p-2.5 rounded-lg border space-y-1.5 ${
            isLight ? 'bg-white border-slate-200' : 'bg-slate-950/80 border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold">
              {tr ? challenge.paramLabelTr : challenge.paramLabelEn}
            </span>
            <span className="font-mono font-extrabold text-amber-400 text-xs">
              {paramVal.toFixed(challenge.paramStep < 1 ? 1 : 0)} {challenge.paramUnit}
            </span>
          </div>
          <input
            type="range"
            aria-label={tr ? challenge.paramLabelTr : challenge.paramLabelEn}
            min={challenge.paramMin}
            max={challenge.paramMax}
            step={challenge.paramStep}
            value={paramVal}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[9.5px] font-mono opacity-60">
            <span>
              {challenge.paramMin} {challenge.paramUnit}
            </span>
            <span>
              {tr ? 'Tuval anlık güncellenir' : 'Live FDTD updates instantly'}
            </span>
            <span>
              {challenge.paramMax} {challenge.paramUnit}
            </span>
          </div>
        </div>

        {/* Hint + Sample Solution buttons */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowHint((h) => !h)}
            className="text-[10.5px] font-semibold text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
          >
            <Lightbulb className="w-3.5 h-3.5" />
            {showHint ? (tr ? 'İpucunu Gizle' : 'Hide Hint') : tr ? 'İpucu Göster' : 'Show Hint'}
          </button>
          <button
            type="button"
            onClick={() => handleSliderChange(challenge.solutionParam)}
            className="text-[10.5px] font-semibold text-teal-400 hover:text-teal-300 flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {tr ? 'Örnek Çözümü Uygula' : 'Apply Solution'}
          </button>
        </div>

        {showHint && (
          <div
            className={`p-2 rounded border text-[10.5px] leading-relaxed ${
              isLight
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-amber-950/40 border-amber-700/60 text-amber-200'
            }`}
          >
            💡 {tr ? challenge.hintTr : challenge.hintEn}
          </div>
        )}
      </div>

      {/* STEP 3: VERIFY WITH REAL FULL-WAVE FDTD */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={handleVerifyWithFdtd}
          disabled={isChecking}
          className="w-full py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow cursor-pointer transition"
        >
          <Play className="w-3.5 h-3.5" />
          {isChecking
            ? tr
              ? 'Gerçek FDTD Çözülüyor...'
              : 'Running Real FDTD Check...'
            : tr
            ? '3. Tasarımımı Gerçek FDTD ile Kontrol Et'
            : '3. Verify My Design With Real FDTD'}
        </button>

        {evalResult && (
          <div
            className={`p-3 rounded-lg border space-y-2 ${
              evalResult.passed
                ? isLight
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-emerald-950/35 border-emerald-600/70 text-slate-100'
                : isLight
                ? 'bg-rose-50 border-rose-300 text-rose-950'
                : 'bg-rose-950/30 border-rose-700/60 text-slate-100'
            }`}
          >
            <div className="flex items-center gap-2 font-extrabold text-xs">
              {evalResult.passed ? (
                <>
                  <Award className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-emerald-400">
                    {tr ? '🏆 GÖREV TAMAMLANDI! (FDTD DOĞRULANDI)' : '🏆 MISSION PASSED! (FDTD VERIFIED)'}
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span className="text-rose-400">
                    {tr ? 'HENÜZ HEDEFE ULAŞMADI — TEKRAR AYARLA' : 'NOT YET AT TARGET — KEEP TUNING'}
                  </span>
                </>
              )}
            </div>

            <p className="text-[11px] leading-snug opacity-90">
              {tr ? evalResult.summaryTr : evalResult.summaryEn}
            </p>

            <div className="space-y-1 pt-1 border-t border-current/10">
              {evalResult.checks.map((chk, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                  <span className="flex items-center gap-1 font-sans">
                    {chk.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    )}
                    <span>{tr ? chk.labelTr : chk.labelEn}</span>
                  </span>
                  <span className={chk.passed ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                    {chk.actualText}{' '}
                    <span className="opacity-65 font-normal">({chk.targetText})</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
