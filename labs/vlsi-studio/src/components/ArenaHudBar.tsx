import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileJson,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  ARENA_CHALLENGES,
  ArenaChallengeDef,
  ArenaCraftMode,
  ArenaGateResult,
  ArenaMedal,
  ArenaVerificationResult,
  formatArenaTime,
} from '../engine/challengeArenaEngine';

interface ArenaHudBarProps {
  lang: Language;
  challenge: ArenaChallengeDef;
  runNonce: number;
  elapsedSecRef: React.MutableRefObject<number>;
  isExternallyPaused?: boolean;
  localGates: ArenaGateResult[];
  dieAreaUm2: number;
  dieAreaLambda2: number;
  craftMode: ArenaCraftMode;
  lastVerified: ArenaVerificationResult | null;
  verifying: boolean;
  verifyError: string | null;
  elo: number;
  onVerifyWithBsim4: () => void;
  onRestartLevel: () => void;
  onDownloadTrophyPng: () => void;
  onExportSubmissionJson: () => void;
  onOpenArenaModal: () => void;
  onStartNextLevel?: (next: ArenaChallengeDef) => void;
  onExitChallenge: () => void;
  isCompactMobile?: boolean;
}

function medalLabel(medal: ArenaMedal, lang: Language): { cls: string; txt: string } {
  switch (medal) {
    case 'grandmaster':
      return {
        cls: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300',
        txt: lang === 'en' ? 'GRANDMASTER' : 'BÜYÜKUSTA',
      };
    case 'gold':
      return {
        cls: 'bg-amber-500/15 border-amber-500/50 text-amber-300',
        txt: lang === 'en' ? 'GOLD' : 'ALTIN',
      };
    case 'silver':
      return {
        cls: 'bg-slate-400/15 border-slate-400/50 text-slate-200',
        txt: lang === 'en' ? 'SILVER' : 'GÜMÜŞ',
      };
    case 'bronze':
      return {
        cls: 'bg-orange-500/15 border-orange-500/50 text-orange-300',
        txt: lang === 'en' ? 'BRONZE' : 'BRONZ',
      };
    default:
      return {
        cls: 'bg-slate-800 border-slate-700 text-slate-300',
        txt: lang === 'en' ? 'NOT PASSED' : 'GEÇMEDİ',
      };
  }
}

export const ArenaHudBar: React.FC<ArenaHudBarProps> = ({
  lang,
  challenge,
  runNonce,
  elapsedSecRef,
  isExternallyPaused = false,
  localGates,
  dieAreaUm2,
  dieAreaLambda2,
  craftMode,
  lastVerified,
  verifying,
  verifyError,
  elo,
  onVerifyWithBsim4,
  onRestartLevel,
  onDownloadTrophyPng,
  onExportSubmissionJson,
  onOpenArenaModal,
  onStartNextLevel,
  onExitChallenge,
  isCompactMobile = false,
}) => {
  const [collapsed, setCollapsed] = useState(isCompactMobile);
  const [showHint, setShowHint] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [displaySec, setDisplaySec] = useState(0);
  const lastTickRef = useRef<number>(performance.now());

  const isClockFrozen = Boolean(lastVerified?.passed);
  const isClockRunning = !userPaused && !isExternallyPaused && !isClockFrozen;

  // Reset official run clock cleanly whenever a new level or restart begins
  useEffect(() => {
    elapsedSecRef.current = 0;
    setDisplaySec(0);
    setUserPaused(false);
    lastTickRef.current = performance.now();
  }, [challenge.id, runNonce, elapsedSecRef]);

  // Drift-free local timer loop (zero parent / canvas re-renders!)
  useEffect(() => {
    if (!isClockRunning) return;
    lastTickRef.current = performance.now();

    const flushElapsed = () => {
      const now = performance.now();
      const dt = Math.max(0, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        elapsedSecRef.current += dt;
        setDisplaySec(elapsedSecRef.current);
      }
    };

    const id = window.setInterval(flushElapsed, 100);
    const onVis = () => {
      lastTickRef.current = performance.now();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isClockRunning, elapsedSecRef]);

  const displayedGates = lastVerified ? lastVerified.gates : localGates;
  const nextLevel = ARENA_CHALLENGES.find((c) => c.level === challenge.level + 1);
  const medalInfo = lastVerified ? medalLabel(lastVerified.medal, lang) : null;
  const clockText = isClockFrozen
    ? formatArenaTime(lastVerified?.elapsedSec ?? displaySec, true)
    : formatArenaTime(displaySec, true);

  return (
    <>
      {/* BOLD FLOATING TOP-CENTER TOURNAMENT CHRONO (CHESS-CLOCK STYLE) */}
      <div
        data-testid="arena-floating-chrono"
        role="timer"
        aria-live="off"
        aria-label={lang === 'en' ? 'Silicon Arena Competition Clock' : 'Silikon Arenası Yarışma Kronometresi'}
        className={`pointer-events-auto absolute z-30 left-1/2 -translate-x-1/2 ${
          isCompactMobile ? 'top-14' : 'top-2.5'
        } flex items-center gap-3 px-4 py-2 rounded-2xl border shadow-2xl backdrop-blur-md transition-colors ${
          isClockFrozen
            ? 'bg-slate-900/95 border-emerald-500/75 text-slate-100'
            : userPaused
              ? 'bg-slate-900/95 border-amber-500/65 text-slate-100'
              : 'bg-slate-900/95 border-slate-700/90 text-slate-100'
        }`}
      >
        {/* Left: Status Indicator + Level & State Label */}
        <div className="flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
              isClockFrozen
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400'
                : userPaused
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                  : 'bg-sky-500/15 border-sky-500/40 text-sky-400'
            }`}
          >
            {isClockFrozen ? (
              <Trophy className="w-4 h-4" />
            ) : (
              <Clock className="w-4 h-4" />
            )}
          </div>
          <div className="leading-none">
            <div className="flex items-center gap-1.5">
              <span className="font-mono tabular-nums text-[11px] font-bold text-slate-400">
                LV {challenge.level}
              </span>
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isClockFrozen
                    ? 'bg-emerald-400'
                    : userPaused
                      ? 'bg-amber-400'
                      : 'bg-sky-400'
                }`}
              />
              <span className="text-[11px] font-semibold text-slate-300">
                {isClockFrozen && medalInfo
                  ? medalInfo.txt
                  : userPaused
                    ? lang === 'en'
                      ? 'PAUSED'
                      : 'DURAKLATILDI'
                    : lang === 'en'
                      ? 'LIVE RUN'
                      : 'CANLI SÜRE'}
              </span>
            </div>
            <div
              data-testid="arena-live-timer"
              className={`mt-1 font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-tight leading-none ${
                isClockFrozen
                  ? 'text-emerald-300'
                  : userPaused
                    ? 'text-amber-300'
                    : 'text-slate-100'
              }`}
            >
              {clockText}
            </div>
          </div>
        </div>

        {/* Right: Tactile Chrono Controls (Pause/Resume + Restart 00:00) */}
        <div className="flex items-center gap-1.5 pl-2 border-l border-slate-800">
          {!isClockFrozen && (
            <button
              type="button"
              data-testid="arena-timer-pause-btn"
              onClick={() => setUserPaused((v) => !v)}
              aria-label={
                userPaused
                  ? lang === 'en'
                    ? 'Resume timer'
                    : 'Kronometreyi devam ettir'
                  : lang === 'en'
                    ? 'Pause timer'
                    : 'Kronometreyi duraklat'
              }
              title={
                userPaused
                  ? lang === 'en'
                    ? 'Resume timer'
                    : 'Devam ettir'
                  : lang === 'en'
                    ? 'Pause timer'
                    : 'Duraklat'
              }
              className="p-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-100 transition cursor-pointer"
            >
              {userPaused ? (
                <Play className="w-4 h-4 text-emerald-400" />
              ) : (
                <Pause className="w-4 h-4" />
              )}
            </button>
          )}
          <button
            type="button"
            data-testid="arena-restart-btn"
            onClick={onRestartLevel}
            aria-label={lang === 'en' ? 'Restart level and timer' : 'Seviyeyi ve kronometreyi sıfırla'}
            title={lang === 'en' ? 'Restart level (reset clock to 00:00.0)' : 'Seviyeyi sıfırla (00:00.0)'}
            className="p-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-200 hover:text-white transition cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* LEFT-HAND ARENA REFEREE CHECKLIST CARD */}
      <aside
        data-testid="arena-active-hud"
        role="region"
        aria-label={lang === 'en' ? 'Active Silicon Arena Challenge' : 'Aktif Silikon Arenası Görevi'}
        className={`pointer-events-auto absolute z-30 ${
          isCompactMobile
            ? 'left-2 right-2 top-32 max-w-none'
            : 'left-3 top-12 w-[312px]'
        } rounded-xl bg-slate-900/95 border border-slate-700/90 text-slate-100 shadow-2xl backdrop-blur-md overflow-hidden`}
      >
      {/* Header */}
      <div className="vlsi-chrome-header flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-800">
        <button
          type="button"
          onClick={onOpenArenaModal}
          className="flex items-center gap-2 min-w-0 text-left hover:opacity-90 cursor-pointer"
          title={lang === 'en' ? 'Open Silicon Arena Ladder' : 'Silikon Arenası Ligini Aç'}
        >
          <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="font-mono tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-100 shrink-0">
            LV {challenge.level}
          </span>
          <span className="text-xs font-semibold text-slate-100 truncate">
            {lang === 'en' ? challenge.titleEn : challenge.titleTr}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={
              collapsed
                ? lang === 'en'
                  ? 'Expand challenge panel'
                  : 'Görev panelini aç'
                : lang === 'en'
                  ? 'Collapse challenge panel'
                  : 'Görev panelini küçült'
            }
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onExitChallenge}
            aria-label={lang === 'en' ? 'Exit Silicon Arena challenge' : 'Silikon Arenası görevinden çık'}
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="p-2.5 space-y-2 max-h-[50vh] overflow-y-auto">
            {/* Compact Brief + Area & Craft Telemetry */}
            <p className="text-xs text-slate-300 leading-relaxed">
              {lang === 'en' ? challenge.briefEn : challenge.briefTr}
            </p>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/75 border border-slate-800 px-2.5 py-1.5 font-mono tabular-nums text-[11px]">
              <span className="text-slate-300 truncate">
                {lang === 'en' ? 'Area:' : 'Alan:'}{' '}
                <strong className="text-slate-100">{dieAreaUm2.toFixed(2)} µm²</strong>{' '}
                <span className="text-slate-500">({dieAreaLambda2}λ²)</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold shrink-0 ${
                  craftMode === 'pure_manual'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                {craftMode === 'pure_manual'
                  ? lang === 'en'
                    ? 'Manual'
                    : 'Manuel'
                  : lang === 'en'
                    ? 'Assisted'
                    : 'Destekli'}
              </span>
            </div>

            {/* Gate Checklist */}
            <div className="space-y-1">
              {displayedGates.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-2 rounded-md bg-slate-950/70 border border-slate-800 px-2 py-1"
                >
                  <span className="flex items-center gap-1.5 text-[11px] text-slate-200 min-w-0">
                    {g.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span className="truncate">{lang === 'en' ? g.labelEn : g.labelTr}</span>
                  </span>
                  <span
                    className={`font-mono tabular-nums text-[11px] shrink-0 ${
                      g.passed ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {g.measured}
                  </span>
                </div>
              ))}
            </div>

            {/* Optional Hint Accordion */}
            <div>
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>
                  {showHint
                    ? lang === 'en'
                      ? 'Hide Designer Hint'
                      : 'Tasarımcı İpucunu Gizle'
                    : lang === 'en'
                      ? 'Show Designer Hint'
                      : 'Tasarımcı İpucunu Göster'}
                </span>
              </button>
              {showHint && (
                <p className="mt-1 rounded-md bg-slate-950/75 border border-slate-800 px-2.5 py-1.5 text-xs text-slate-300 leading-relaxed">
                  {lang === 'en' ? challenge.hintEn : challenge.hintTr}
                </p>
              )}
            </div>
          </div>

          {/* Pinned Verified Result Banner (Always visible immediately without scrolling!) */}
          {(lastVerified && medalInfo) || verifyError ? (
            <div className="px-2.5 pt-2 pb-1 border-t border-slate-800 bg-slate-950/40 space-y-1.5">
              {lastVerified && medalInfo && (
                <div
                  data-testid="arena-verified-banner"
                  className={`rounded-lg border px-2.5 py-2 space-y-1.5 ${
                    lastVerified.passed
                      ? 'bg-emerald-950/40 border-emerald-500/50'
                      : 'bg-amber-950/35 border-amber-500/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                      <Award
                        className={`w-4 h-4 ${
                          lastVerified.passed ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      />
                      <span>
                        {lastVerified.passed
                          ? lang === 'en'
                            ? 'BSIM4.8 Verified!'
                            : 'BSIM4.8 Onaylandı!'
                          : lang === 'en'
                            ? 'Needs Tuning'
                            : 'İyileştirme Gerekli'}
                      </span>
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border font-mono tabular-nums text-[11px] font-bold ${medalInfo.cls}`}
                    >
                      {medalInfo.txt} · {lastVerified.score}
                    </span>
                  </div>
                  {lastVerified.passed && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        data-testid="arena-download-trophy-btn"
                        onClick={onDownloadTrophyPng}
                        className="px-2 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-100 flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-amber-400" />
                        <span>Trophy .PNG</span>
                      </button>
                      <button
                        type="button"
                        data-testid="arena-export-sub-btn"
                        onClick={onExportSubmissionJson}
                        className="px-2 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-100 flex items-center gap-1 cursor-pointer"
                      >
                        <FileJson className="w-3 h-3 text-sky-400" />
                        <span>Submit .JSON</span>
                      </button>
                      {nextLevel && onStartNextLevel && (
                        <button
                          type="button"
                          onClick={() => onStartNextLevel(nextLevel)}
                          className="px-2 py-1 rounded-md bg-sky-700 hover:bg-sky-600 border border-sky-500 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
                        >
                          <span>{lang === 'en' ? `Lv ${nextLevel.level}` : `Sv ${nextLevel.level}`}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {verifyError && (
                <div className="rounded-md bg-rose-950/60 border border-rose-500/50 px-2.5 py-1.5 text-xs text-rose-200">
                  {verifyError}
                </div>
              )}
            </div>
          ) : null}

          {/* Pinned Official Referee Footer */}
          <div className="px-2.5 py-2 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="arena-verify-bsim4-btn"
              disabled={verifying}
              onClick={onVerifyWithBsim4}
              className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 border border-emerald-500 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              {verifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>
                {verifying
                  ? lang === 'en'
                    ? 'Running BSIM4.8…'
                    : 'BSIM4.8 Ölçülüyor…'
                  : lang === 'en'
                    ? 'Verify with BSIM4'
                    : 'BSIM4 ile Doğrula'}
              </span>
            </button>
            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-300 shrink-0">
              {elo} ELO
            </span>
          </div>
        </>
      )}
      </aside>
    </>
  );
};
