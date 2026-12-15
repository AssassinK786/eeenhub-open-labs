import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Download,
  Eye,
  FileUp,
  Loader2,
  Play,
  ShieldCheck,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  ARENA_CHALLENGES,
  ArenaChallengeDef,
  ArenaMedal,
  ArenaProgressStore,
  ArenaSubmissionFile,
  computeSiliconElo,
  formatArenaTime,
  getArenaChallenge,
  JudgeEntry,
  parseChallengeSubmission,
  verifyChallengeSubmissionWithBsim4,
} from '../engine/challengeArenaEngine';
import { browserArenaBsim4Runner } from '../engine/arenaTrophyCard';

interface SiliconArenaModalProps {
  lang: Language;
  isOpen: boolean;
  activeChallengeId: string | null;
  progress: ArenaProgressStore;
  onUpdateIdentity: (playerName: string, affiliation: string) => void;
  onStartChallenge: (challenge: ArenaChallengeDef) => void;
  onInspectSubmission: (submission: ArenaSubmissionFile) => void;
  onClose: () => void;
}

function medalBadge(medal: ArenaMedal, lang: Language): { cls: string; text: string } {
  switch (medal) {
    case 'grandmaster':
      return {
        cls: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300',
        text: lang === 'en' ? 'Grandmaster' : 'Büyükusta',
      };
    case 'gold':
      return {
        cls: 'bg-amber-500/15 border-amber-500/50 text-amber-300',
        text: lang === 'en' ? 'Gold' : 'Altın',
      };
    case 'silver':
      return {
        cls: 'bg-slate-400/15 border-slate-400/50 text-slate-200',
        text: lang === 'en' ? 'Silver' : 'Gümüş',
      };
    case 'bronze':
      return {
        cls: 'bg-orange-500/15 border-orange-500/50 text-orange-300',
        text: lang === 'en' ? 'Bronze' : 'Bronz',
      };
    default:
      return {
        cls: 'bg-slate-800 border-slate-700 text-slate-400',
        text: lang === 'en' ? 'Unsolved' : 'Çözülmedi',
      };
  }
}

function tierTag(tier: ArenaChallengeDef['tier'], lang: Language): { cls: string; text: string } {
  if (tier === 'master') {
    return {
      cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
      text: lang === 'en' ? 'Master' : 'Ustalık',
    };
  }
  if (tier === 'analog') {
    return {
      cls: 'bg-sky-500/15 border-sky-500/40 text-sky-300',
      text: lang === 'en' ? 'Analog Craft' : 'Analog Zanaat',
    };
  }
  return {
    cls: 'bg-slate-800 border-slate-700 text-slate-300',
    text: lang === 'en' ? 'Foundation' : 'Temel',
  };
}

export const SiliconArenaModal: React.FC<SiliconArenaModalProps> = ({
  lang,
  isOpen,
  activeChallengeId,
  progress,
  onUpdateIdentity,
  onStartChallenge,
  onInspectSubmission,
  onClose,
}) => {
  const [tab, setTab] = useState<'ladder' | 'judge'>('ladder');
  const [judgeSubs, setJudgeSubs] = useState<Array<{ fileName: string; sub: ArenaSubmissionFile }>>([]);
  const [judgeEntries, setJudgeEntries] = useState<JudgeEntry[]>([]);
  const [judgeFilterId, setJudgeFilterId] = useState<string>('all');
  const [judgeBusy, setJudgeBusy] = useState<boolean>(false);
  const [judgeProgressPct, setJudgeProgressPct] = useState<number>(0);
  const [judgeError, setJudgeError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const rating = useMemo(() => computeSiliconElo(progress), [progress]);

  const rankedJudgeEntries = useMemo(() => {
    const filtered =
      judgeFilterId === 'all'
        ? judgeEntries
        : judgeEntries.filter((e) => e.challengeId === judgeFilterId);
    return [...filtered].sort((a, b) => {
      const aPass = a.verified?.passed ? 1 : 0;
      const bPass = b.verified?.passed ? 1 : 0;
      if (aPass !== bPass) return bPass - aPass;
      const aScore = a.verified?.score ?? -1;
      const bScore = b.verified?.score ?? -1;
      if (aScore !== bScore) return bScore - aScore;
      const aArea = a.verified?.dieAreaUm2 ?? 999999;
      const bArea = b.verified?.dieAreaUm2 ?? 999999;
      if (Math.abs(aArea - bArea) > 0.01) return aArea - bArea;
      const aTime = a.elapsedSec ?? 999999;
      const bTime = b.elapsedSec ?? 999999;
      return aTime - bTime;
    });
  }, [judgeEntries, judgeFilterId]);

  if (!isOpen) return null;

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setJudgeError(null);
    const loaded: Array<{ fileName: string; sub: ArenaSubmissionFile }> = [];
    const errors: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const text = await f.text();
        const parsed = parseChallengeSubmission(text);
        loaded.push({ fileName: f.name, sub: parsed });
      } catch (err) {
        errors.push(`${f.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (loaded.length > 0) {
      setJudgeSubs((prev) => [...prev, ...loaded]);
    }
    if (errors.length > 0) {
      setJudgeError(errors.join(' | '));
    }
  };

  const handleRunJudgeVerification = async () => {
    if (judgeSubs.length === 0 || judgeBusy) return;
    setJudgeBusy(true);
    setJudgeProgressPct(5);
    setJudgeError(null);
    const out: JudgeEntry[] = [];
    try {
      for (let i = 0; i < judgeSubs.length; i++) {
        const item = judgeSubs[i];
        const entry = await verifyChallengeSubmissionWithBsim4(
          item.sub,
          item.fileName,
          browserArenaBsim4Runner,
          lang
        );
        out.push(entry);
        setJudgeProgressPct(Math.round(((i + 1) / judgeSubs.length) * 100));
        setJudgeEntries([...out]);
      }
    } catch (err) {
      setJudgeError(err instanceof Error ? err.message : String(err));
    } finally {
      setJudgeBusy(false);
    }
  };

  const handleExportLeaderboardCsv = () => {
    if (rankedJudgeEntries.length === 0) return;
    const header = [
      'Rank',
      'Player',
      'Affiliation',
      'Challenge',
      'Passed',
      'VerifiedMedal',
      'VerifiedScore',
      'AreaUm2',
      'SolveTime',
      'AnalogSense',
      'CraftMode',
      'Tampered',
      'File',
    ];
    const rows = rankedJudgeEntries.map((e, idx) => [
      String(idx + 1),
      `"${e.playerName.replace(/"/g, '""')}"`,
      `"${e.affiliation.replace(/"/g, '""')}"`,
      e.challengeId,
      e.verified?.passed ? 'PASS' : 'FAIL',
      e.verified?.medal ?? 'none',
      String(e.verified?.score ?? 0),
      String(e.verified?.dieAreaUm2 ?? 0),
      formatArenaTime(e.elapsedSec, true),
      String(e.verified?.artistryScore ?? 0),
      e.craftMode,
      e.tampered ? 'TAMPERED' : 'OK',
      `"${e.fileName.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vlsi-silicon-arena-leaderboard-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'en' ? 'Silicon Arena — IC Layout Challenges' : 'Silikon Arenası — Çip Serim Yarışması'}
        data-testid="silicon-arena-modal"
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl bg-slate-900 border border-slate-700/90 text-slate-100 shadow-2xl overflow-hidden"
      >
        {/* Unified Instrument Header */}
        <div className="vlsi-chrome-header flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100 truncate">
                {lang === 'en'
                  ? 'Silicon Arena — Competitive IC Layout Ladder'
                  : 'Silikon Arenası — Rekabetçi Çip Serim Ligi'}
              </h2>
              <p className="text-xs text-slate-400 truncate">
                {lang === 'en'
                  ? 'Verified by real ngspice-46 BSIM4.8, DRC, LVS & Analog Sense — zero server required'
                  : 'Gerçek ngspice-46 BSIM4.8, DRC, LVS & Analog Sense hakemliği — sunucusuz doğrulama'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              data-testid="arena-elo-badge"
              className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-700/80"
            >
              <Award className="w-4 h-4 text-emerald-400" />
              <span className="font-mono tabular-nums text-xs font-bold text-slate-100">
                {rating.elo} ELO
              </span>
              <span className="text-[11px] text-slate-400">
                · {rating.solvedCount}/{ARENA_CHALLENGES.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'en' ? 'Close Silicon Arena' : 'Silikon Arenası’nı Kapat'}
              className="p-1.5 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Flush Hairline Tabs (No rounded-t with border-b-2) */}
        <div className="flex items-center justify-between gap-2 px-4 border-b border-slate-800 bg-slate-950/40 shrink-0">
          <div className="flex items-center gap-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'ladder'}
              data-testid="arena-tab-ladder"
              onClick={() => setTab('ladder')}
              className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition cursor-pointer ${
                tab === 'ladder'
                  ? 'border-sky-400 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {lang === 'en' ? '7-Level Ladder' : '7 Seviyeli Lig'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'judge'}
              data-testid="arena-tab-judge"
              onClick={() => setTab('judge')}
              className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                tab === 'judge'
                  ? 'border-sky-400 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {lang === 'en' ? 'Judge Leaderboard (Verify Class / Club)' : 'Hakem Sıralaması (Sınıf / Turnuva)'}
              </span>
            </button>
          </div>

          <span className="hidden md:inline text-[11px] font-medium text-slate-400">
            {lang === 'en' ? rating.titleEn : rating.titleTr}
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {tab === 'ladder' ? (
            <>
              {/* Competitor Profile Strip */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[180px]">
                  <label
                    htmlFor="arena-player-name"
                    className="block text-[11px] font-medium text-slate-400 mb-1"
                  >
                    {lang === 'en' ? 'Competitor Name (for Trophy PNG & Submissions)' : 'Yarışmacı Adı (Kupa PNG & Teslim İçin)'}
                  </label>
                  <input
                    id="arena-player-name"
                    type="text"
                    value={progress.playerName}
                    onChange={(e) => onUpdateIdentity(e.target.value, progress.affiliation)}
                    placeholder={lang === 'en' ? 'e.g. Ada Lovelace' : 'örn. Ahmet Yılmaz'}
                    className="w-full rounded-md bg-slate-900 border border-slate-700 focus:border-sky-500 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <div className="flex-1 min-w-[180px]">
                  <label
                    htmlFor="arena-player-aff"
                    className="block text-[11px] font-medium text-slate-400 mb-1"
                  >
                    {lang === 'en' ? 'University / Club / Team' : 'Üniversite / Kulüp / Takım'}
                  </label>
                  <input
                    id="arena-player-aff"
                    type="text"
                    value={progress.affiliation}
                    onChange={(e) => onUpdateIdentity(progress.playerName, e.target.value)}
                    placeholder="Istanbul Bilgi University · EEEN"
                    className="w-full rounded-md bg-slate-900 border border-slate-700 focus:border-sky-500 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* 7-Level Progressive Challenge Ladder */}
              <div className="space-y-2.5">
                {ARENA_CHALLENGES.map((ch) => {
                  const rec = progress.records[ch.id];
                  const mb = medalBadge(rec?.bestMedal ?? 'none', lang);
                  const tt = tierTag(ch.tier, lang);
                  const isActive = activeChallengeId === ch.id;

                  const specPills: string[] = ['0 DRC', 'LVS Clean'];
                  if (ch.targets.vmMinV !== undefined) {
                    specPills.push(`VM ${ch.targets.vmMinV}–${ch.targets.vmMaxV}V`);
                  }
                  if (ch.targets.maxAreaLambda2 !== undefined) {
                    specPills.push(`Area ≤ ${ch.targets.maxAreaLambda2}λ²`);
                  }
                  if (ch.targets.maxTpdPs !== undefined) {
                    specPills.push(`t_pd ≤ ${ch.targets.maxTpdPs}ps`);
                  }
                  if (ch.targets.mirrorRatioMin !== undefined) {
                    specPills.push(`Ratio ${ch.targets.mirrorRatioMin}–${ch.targets.mirrorRatioMax}×`);
                  }
                  if (ch.targets.maxCentroidUm !== undefined) {
                    specPills.push(`CC Lock ≤ ${ch.targets.maxCentroidUm}µm`);
                  }
                  if (ch.targets.minDummyScore !== undefined) {
                    specPills.push(`Dummy ≥ ${ch.targets.minDummyScore}%`);
                  }
                  if (ch.targets.maxCriticalCcFf !== undefined) {
                    specPills.push(`C_c ≤ ${ch.targets.maxCriticalCcFf}fF`);
                  }
                  if (ch.targets.minGainDb !== undefined) {
                    specPills.push(`Gain ≥ ${ch.targets.minGainDb}dB`);
                  }
                  if (ch.targets.minPhaseMarginDeg !== undefined) {
                    specPills.push(`PM ≥ ${ch.targets.minPhaseMarginDeg}°`);
                  }
                  if (ch.targets.minArtistryScore !== undefined) {
                    specPills.push(`Sense ≥ ${ch.targets.minArtistryScore}`);
                  }

                  return (
                    <div
                      key={ch.id}
                      data-testid={`arena-level-card-${ch.level}`}
                      className={`rounded-xl border p-3.5 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isActive
                          ? 'bg-sky-950/35 border-sky-500/70'
                          : 'bg-slate-950/65 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 font-mono tabular-nums text-[11px] font-bold text-slate-100">
                            LV {ch.level}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${tt.cls}`}>
                            {tt.text}
                          </span>
                          <h3 className="text-sm font-semibold text-slate-100">
                            {lang === 'en' ? ch.titleEn : ch.titleTr}
                          </h3>
                          {rec && (
                            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${mb.cls}`}>
                              {mb.text} · {rec.bestScore}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          {lang === 'en' ? ch.subtitleEn : ch.subtitleTr}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {specPills.map((sp) => (
                            <span
                              key={sp}
                              className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono tabular-nums text-[11px] text-slate-300"
                            >
                              {sp}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {rec && (
                          <div className="text-right font-mono tabular-nums text-[11px] text-slate-400 hidden md:block">
                            <div>
                              {rec.bestAreaUm2.toFixed(2)} µm²
                              {rec.bestTimeSec !== undefined
                                ? ` · ${formatArenaTime(rec.bestTimeSec, true)}`
                                : ''}
                            </div>
                            <div>{rec.bestCraftMode === 'pure_manual' ? 'Manual' : 'Assisted'}</div>
                          </div>
                        )}
                        <button
                          type="button"
                          data-testid={`arena-play-lv${ch.level}-btn`}
                          onClick={() => onStartChallenge(ch)}
                          className={`px-3.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                            isActive
                              ? 'bg-emerald-700 hover:bg-emerald-600 border-emerald-500 text-white'
                              : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700/85 text-slate-100'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5 text-emerald-400" />
                          <span>
                            {isActive
                              ? lang === 'en'
                                ? 'Resume'
                                : 'Devam Et'
                              : rec
                                ? lang === 'en'
                                  ? 'Beat Best'
                                  : 'Rekoru Kır'
                                : lang === 'en'
                                  ? 'Start Level'
                                  : 'Başla'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            /* TAB 2: ZERO-SERVER TAMPER-EVIDENT JUDGE LEADERBOARD */
            <div className="space-y-4">
              <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      {lang === 'en'
                        ? 'Independent BSIM4.8 Tournament & Classroom Judge'
                        : 'Bağımsız BSIM4.8 Turnuva & Sınıf Hakemi'}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed max-w-[66ch]">
                      {lang === 'en'
                        ? 'Drop multiple .vlsichallenge.json submissions from students or competition teams. Every file is re-extracted and re-simulated from scratch using real DRC, LVS, Analog Sense, and ngspice-46 BSIM4.8 — any edited score claim is flagged automatically.'
                        : 'Öğrencilerden veya yarışmacılardan gelen .vlsichallenge.json dosyalarını topluca yükleyin. Her dosya gerçek DRC, LVS, Analog Sense ve ngspice-46 BSIM4.8 ile sıfırdan doğrulanır — değiştirilmiş skor iddiaları anında işaretlenir.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,.vlsichallenge.json"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        void handleFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      data-testid="judge-upload-btn"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-2 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-xs font-semibold text-slate-100 flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-sky-400" />
                      <span>
                        {lang === 'en' ? 'Add Submissions (.json)' : 'Teslim Ekle (.json)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid="judge-verify-all-btn"
                      disabled={judgeSubs.length === 0 || judgeBusy}
                      onClick={() => void handleRunJudgeVerification()}
                      className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 border border-emerald-500 text-xs font-semibold text-white flex items-center gap-1.5 transition cursor-pointer"
                    >
                      {judgeBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {judgeBusy
                          ? `${judgeProgressPct}%`
                          : lang === 'en'
                            ? `Verify All (${judgeSubs.length})`
                            : `Hepsini Doğrula (${judgeSubs.length})`}
                      </span>
                    </button>
                  </div>
                </div>

                {judgeError && (
                  <div className="rounded-lg bg-rose-950/60 border border-rose-500/50 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>{judgeError}</span>
                  </div>
                )}

                {judgeSubs.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">
                        {lang === 'en' ? 'Loaded:' : 'Yüklenen:'}{' '}
                        <strong className="font-mono tabular-nums text-slate-100">
                          {judgeSubs.length}
                        </strong>
                      </span>
                      <select
                        value={judgeFilterId}
                        onChange={(e) => setJudgeFilterId(e.target.value)}
                        aria-label={lang === 'en' ? 'Filter by challenge level' : 'Seviyeye göre filtrele'}
                        className="rounded-md bg-slate-900 border border-slate-700 px-2 py-1 text-xs text-slate-100"
                      >
                        <option value="all">
                          {lang === 'en' ? 'All Levels' : 'Tüm Seviyeler'}
                        </option>
                        {ARENA_CHALLENGES.map((c) => (
                          <option key={c.id} value={c.id}>
                            Lv {c.level} · {lang === 'en' ? c.titleEn : c.titleTr}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      {rankedJudgeEntries.length > 0 && (
                        <button
                          type="button"
                          onClick={handleExportLeaderboardCsv}
                          className="px-2.5 py-1.5 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-sky-400" />
                          <span>CSV</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setJudgeSubs([]);
                          setJudgeEntries([]);
                          setJudgeError(null);
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-slate-800/85 hover:bg-slate-700 border border-slate-700/85 text-xs font-medium text-slate-300 cursor-pointer"
                      >
                        {lang === 'en' ? 'Clear' : 'Temizle'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {rankedJudgeEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-8 text-center space-y-2">
                  <FileUp className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-xs text-slate-300 font-medium">
                    {judgeSubs.length > 0
                      ? lang === 'en'
                        ? `${judgeSubs.length} submission(s) queued — click "Verify All" to run BSIM4.8 judging.`
                        : `${judgeSubs.length} teslim hazır — BSIM4.8 hakemliğini başlatmak için "Hepsini Doğrula"ya tıklayın.`
                      : lang === 'en'
                        ? 'No submissions verified yet. Export a .vlsichallenge.json after passing any level, then upload files here to rank competitors.'
                        : 'Henüz doğrulanmış teslim yok. Herhangi bir seviyeyi geçip .vlsichallenge.json indirdikten sonra dosyaları buraya ekleyip sıralama oluşturabilirsiniz.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800 overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                        <th className="py-2 px-3">#</th>
                        <th className="py-2 px-3">{lang === 'en' ? 'Competitor' : 'Yarışmacı'}</th>
                        <th className="py-2 px-3">{lang === 'en' ? 'Level' : 'Seviye'}</th>
                        <th className="py-2 px-3">{lang === 'en' ? 'Medal' : 'Madalya'}</th>
                        <th className="py-2 px-3">{lang === 'en' ? 'Score' : 'Puan'}</th>
                        <th className="py-2 px-3">{lang === 'en' ? 'Area' : 'Alan'}</th>
                        <th className="py-2 px-3">{lang === 'en' ? 'Time' : 'Süre'}</th>
                        <th className="py-2 px-3">{lang === 'en' ? 'Integrity' : 'Doğrulama'}</th>
                        <th className="py-2 px-3 text-right">{lang === 'en' ? 'Inspect' : 'İncele'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 text-xs">
                      {rankedJudgeEntries.map((entry, idx) => {
                        const ch = getArenaChallenge(entry.challengeId);
                        const mb = medalBadge(entry.verified?.medal ?? 'none', lang);
                        const matchSub = judgeSubs.find((s) => s.fileName === entry.fileName);
                        return (
                          <tr key={entry.id} className="bg-slate-900/60 hover:bg-slate-800/50">
                            <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-300">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-100">{entry.playerName}</div>
                              <div className="text-[11px] text-slate-400">{entry.affiliation}</div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300">
                              Lv {ch?.level ?? '?'}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${mb.cls}`}>
                                {entry.verified?.passed ? mb.text : lang === 'en' ? 'Failed' : 'Başarısız'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-100">
                              {entry.verified?.score ?? 0}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300">
                              {entry.verified ? `${entry.verified.dieAreaUm2.toFixed(2)} µm²` : '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300">
                              {formatArenaTime(entry.elapsedSec, true)}
                            </td>
                            <td className="py-2.5 px-3">
                              {entry.tampered ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/50 text-[11px] font-semibold text-rose-300">
                                  <AlertTriangle className="w-3 h-3" />
                                  {lang === 'en' ? 'Tampered' : 'Tutarsız'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300">
                                  <CheckCircle2 className="w-3 h-3" />
                                  {entry.craftMode === 'pure_manual' ? 'Manual ✓' : 'Verified ✓'}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {matchSub && (
                                <button
                                  type="button"
                                  onClick={() => onInspectSubmission(matchSub.sub)}
                                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-100 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3 text-sky-400" />
                                  <span>{lang === 'en' ? 'Load' : 'Aç'}</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
