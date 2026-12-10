import React, { useEffect, useState } from 'react';
import {
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  Download,
  GraduationCap,
  Printer,
  Share2,
  X,
  XCircle,
} from 'lucide-react';
import {
  CellDefinition,
  CellInstance,
  ExtractionResult,
  Language,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import { LvsReport } from '../engine/lvsEngine';
import { SignoffReport } from '../engine/signoffEngine';
import {
  computeDesignVerificationHash,
  encodeCircuitShareUrl,
  generateLabSignoffReportHtml,
  SignoffReportAccent,
  SignoffReportMode,
  SignoffReportSections,
} from '../engine/shareAndReport';

const REPORT_PREFS_KEY = 'vlsi-studio-report-prefs-v1';

interface SavedReportPrefs {
  mode: SignoffReportMode;
  authorName: string;
  authorIdOrRev: string;
  reviewerName: string;
  organization: string;
  courseOrProject: string;
  accent: SignoffReportAccent;
  sections: SignoffReportSections;
}

function loadSavedPrefs(): Partial<SavedReportPrefs> {
  try {
    const raw = localStorage.getItem(REPORT_PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<SavedReportPrefs>;
  } catch {
    return {};
  }
}

interface LabReportModalProps {
  lang: Language;
  cellName: string;
  tech: TechFile;
  topBoxes: LayoutBox[];
  topLabels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
  flattenedBoxes: LayoutBox[];
  flattenedLabels: LayoutLabel[];
  extraction: ExtractionResult;
  lvsReport: LvsReport;
  signoffReport: SignoffReport;
  vddVoltage: number;
  onClose: () => void;
}

export const LabReportModal: React.FC<LabReportModalProps> = ({
  lang,
  cellName,
  tech,
  topBoxes,
  topLabels,
  instances,
  cellLibrary,
  flattenedBoxes,
  flattenedLabels,
  extraction,
  lvsReport,
  signoffReport,
  vddVoltage,
  onClose,
}) => {
  const saved = loadSavedPrefs();
  const [mode, setMode] = useState<SignoffReportMode>(saved.mode ?? 'academic');
  const [reportTitle, setReportTitle] = useState<string>(() =>
    (saved.mode ?? 'academic') === 'professional'
      ? 'IC Physical Verification & Sign-Off Report'
      : 'IC Layout Lab Sign-Off Certificate'
  );
  const [authorName, setAuthorName] = useState<string>(saved.authorName ?? '');
  const [authorIdOrRev, setAuthorIdOrRev] = useState<string>(saved.authorIdOrRev ?? '');
  const [reviewerName, setReviewerName] = useState<string>(saved.reviewerName ?? '');
  const [organization, setOrganization] = useState<string>(saved.organization ?? '');
  const [courseOrProject, setCourseOrProject] = useState<string>(
    saved.courseOrProject ??
      ((saved.mode ?? 'academic') === 'professional'
        ? 'Custom ASIC Block'
        : 'EEEN 541 — Introduction to VLSI Design')
  );
  const [assignmentOrMilestone, setAssignmentOrMilestone] = useState<string>(
    (saved.mode ?? 'academic') === 'professional'
      ? `Tape-Out Sign-Off: ${cellName}`
      : `Lab Sign-Off: ${cellName}`
  );
  const [notes, setNotes] = useState<string>('');
  const [accent, setAccent] = useState<SignoffReportAccent>(saved.accent ?? 'blue');
  const [sections, setSections] = useState<SignoffReportSections>({
    includeScorecard: saved.sections?.includeScorecard ?? true,
    includeElectrical: saved.sections?.includeElectrical ?? true,
    includeLayoutSvg: saved.sections?.includeLayoutSvg ?? true,
    includeMosfetTable: saved.sections?.includeMosfetTable ?? true,
    includeSignatureBlock: saved.sections?.includeSignatureBlock ?? true,
  });

  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  // Persist reusable profile details (Instructor/Reviewer, University/Company, Course/Project, Sections)
  useEffect(() => {
    try {
      const payload: SavedReportPrefs = {
        mode,
        authorName,
        authorIdOrRev,
        reviewerName,
        organization,
        courseOrProject,
        accent,
        sections,
      };
      localStorage.setItem(REPORT_PREFS_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [mode, authorName, authorIdOrRev, reviewerName, organization, courseOrProject, accent, sections]);

  const handleSwitchMode = (nextMode: SignoffReportMode) => {
    setMode(nextMode);
    if (nextMode === 'professional') {
      if (reportTitle.includes('Lab Sign-Off')) {
        setReportTitle('IC Physical Verification & Sign-Off Report');
      }
      if (courseOrProject.startsWith('EEEN 541')) {
        setCourseOrProject(`${cellName} ASIC Block`);
      }
      if (assignmentOrMilestone.startsWith('Lab Sign-Off:')) {
        setAssignmentOrMilestone(`Tape-Out Review: ${cellName}`);
      }
    } else {
      if (reportTitle.includes('Physical Verification')) {
        setReportTitle('IC Layout Lab Sign-Off Certificate');
      }
      if (courseOrProject.endsWith('ASIC Block')) {
        setCourseOrProject('EEEN 541 — Introduction to VLSI Design');
      }
      if (assignmentOrMilestone.startsWith('Tape-Out Review:')) {
        setAssignmentOrMilestone(`Lab Sign-Off: ${cellName}`);
      }
    }
  };

  const toggleSection = (key: keyof SignoffReportSections) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const drcPass = extraction.drcViolations.length === 0;
  const lvsPass = lvsReport.status === 'pass';
  const latchPass = !signoffReport.latchupMetrics.some((m) => m.status === 'fail');
  const antPass = !signoffReport.antennaMetrics.some((m) => m.status === 'fail');

  const digest = computeDesignVerificationHash(
    cellName,
    tech.id,
    flattenedBoxes,
    extraction.drcViolations.length,
    lvsReport.status
  );

  const isPro = mode === 'professional';

  const buildHtml = () =>
    generateLabSignoffReportHtml(
      {
        mode,
        reportTitle: reportTitle.trim(),
        authorName:
          authorName.trim() ||
          (isPro
            ? lang === 'en'
              ? 'IC Design Engineer'
              : 'IC Tasarım Mühendisi'
            : lang === 'en'
            ? 'Student'
            : 'Öğrenci'),
        authorIdOrRev: authorIdOrRev.trim(),
        reviewerName: reviewerName.trim(),
        organization: organization.trim(),
        courseOrProject: courseOrProject.trim(),
        assignmentOrMilestone: assignmentOrMilestone.trim() || cellName,
        notes: notes.trim(),
        accent,
        sections,
      },
      cellName,
      tech,
      flattenedBoxes,
      flattenedLabels,
      instances.length,
      extraction,
      lvsReport,
      signoffReport,
      vddVoltage,
      lang
    );

  const handlePrintPdf = () => {
    const html = buildHtml();
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    setTimeout(() => win.print(), 250);
  };

  const handleDownloadHtml = () => {
    const html = buildHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cellName.toLowerCase()}_${isPro ? 'engineering' : 'lab'}_signoff_report.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyShareLink = async () => {
    const url = await encodeCircuitShareUrl(
      cellName,
      tech.id,
      topBoxes,
      topLabels,
      instances,
      cellLibrary
    );
    setShareUrl(url);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2600);
    } catch {
      // Fallback: URL is displayed in box to copy manually
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VLSI Lab Report Export" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden text-xs text-slate-200 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-5 py-3.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-600 border border-amber-400/40 flex items-center justify-center shadow-sm shrink-0">
              <Award className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                {lang === 'en'
                  ? 'Sign-Off Report Studio & Shareable Design Link'
                  : 'Sign-Off Rapor Stüdyosu ve Paylaşım Linki'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'Tailor verified PDF/HTML certificates for university courses or professional engineering sign-off.'
                  : 'Üniversite ders ödevleri veya profesyonel mühendislik onayları için özelleştirilebilir PDF/HTML rapor oluşturun.'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Live Sign-Off Verification Scorecard */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              {
                label: 'DRC',
                ok: drcPass,
                val: drcPass ? 'CLEAN (0)' : `${extraction.drcViolations.length} ERR`,
              },
              {
                label: 'LVS',
                ok: lvsPass,
                val: lvsPass ? 'CLEAN ✓' : lvsReport.status.toUpperCase(),
              },
              {
                label: 'Latch-Up',
                ok: latchPass,
                val: latchPass ? 'PASS ✓' : 'FAIL',
              },
              {
                label: 'Antenna',
                ok: antPass,
                val: antPass ? 'PASS ✓' : 'FAIL',
              },
            ].map((item) => (
              <div
                key={item.label}
                className={`p-2.5 rounded-xl border ${
                  item.ok
                    ? 'bg-emerald-950/45 border-emerald-500/50 text-emerald-200'
                    : 'bg-rose-950/45 border-rose-500/50 text-rose-200'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] uppercase font-bold opacity-80">
                  <span>{item.label}</span>
                  {item.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-400" />
                  )}
                </div>
                <div className="font-mono font-bold text-xs mt-1">{item.val}</div>
              </div>
            ))}
          </div>

          {/* 1-Click Shareable Circuit URL Card */}
          <div className="bg-slate-950/85 border border-sky-500/40 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-sky-300 flex items-center gap-1.5">
                <Share2 className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  {lang === 'en'
                    ? '1-Click Shareable Live Circuit URL'
                    : 'Tek Tıkla Canlı Devre Linki'}
                </span>
              </span>
              <button
                onClick={handleCopyShareLink}
                className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold flex items-center gap-1.5 transition shrink-0"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {copiedUrl
                    ? lang === 'en'
                      ? 'Copied URL!'
                      : 'Kopyalandı!'
                    : lang === 'en'
                    ? 'Copy Share Link'
                    : 'Linki Kopyala'}
                </span>
              </button>
            </div>
            {shareUrl && (
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[10.5px] text-emerald-300"
              />
            )}
          </div>

          {/* Academic vs. Professional Mode Selector + Report Fields */}
          <div className="bg-slate-800/50 border border-slate-700/80 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              {/* Segmented Template Profile Switch */}
              <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-700/80">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('academic')}
                  className={`px-3 py-1.5 rounded-md font-bold inline-flex items-center gap-1.5 transition ${
                    !isPro
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Academic / Course Lab' : 'Akademik / Ders Lab'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('professional')}
                  className={`px-3 py-1.5 rounded-md font-bold inline-flex items-center gap-1.5 transition ${
                    isPro
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Professional / Industry' : 'Profesyonel / Mühendislik'}</span>
                </button>
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                Digest: <b className="text-sky-300">{digest}</b>
              </span>
            </div>

            {/* Editable Report Title */}
            <label className="block space-y-1">
              <span className="text-slate-300 font-semibold">
                {lang === 'en' ? 'Report Header Title' : 'Rapor Başlığı'}
              </span>
              <input
                type="text"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-semibold"
              />
            </label>

            {/* 2-Column Metadata Fields (Adapts dynamically to Academic vs Professional!) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-slate-300 font-semibold">
                  {isPro
                    ? lang === 'en'
                      ? 'Designer / Engineer Name'
                      : 'Tasarımcı / IC Mühendisi'
                    : lang === 'en'
                    ? 'Student Name'
                    : 'Öğrenci Adı Soyadı'}
                </span>
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder={
                    isPro
                      ? lang === 'en'
                        ? 'e.g. Dr. Alex Mercer'
                        : 'örn. Dr. Ahmet Kaya'
                      : lang === 'en'
                      ? 'e.g. Jane Doe'
                      : 'örn. Ali Yılmaz'
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300 font-semibold">
                  {isPro
                    ? lang === 'en'
                      ? 'Reviewer / Technical Lead'
                      : 'Onaylayan / Teknik Lider'
                    : lang === 'en'
                    ? 'Instructor / Professor Name'
                    : 'Ders Hocası / Öğretim Üyesi'}
                </span>
                <input
                  type="text"
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  placeholder={
                    isPro
                      ? lang === 'en'
                        ? 'e.g. Principal Physical Design Lead'
                        : 'örn. Kıdemli Fiziksel Tasarım Lideri'
                      : lang === 'en'
                      ? 'e.g. Assoc. Prof. Baykal Sarıoğlu'
                      : 'örn. Doç. Dr. Baykal Sarıoğlu'
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300 font-semibold">
                  {isPro
                    ? lang === 'en'
                      ? 'Company / Organization'
                      : 'Şirket / Kurum'
                    : lang === 'en'
                    ? 'University / Department'
                    : 'Üniversite / Bölüm'}
                </span>
                <input
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder={
                    isPro
                      ? lang === 'en'
                        ? 'e.g. Acme Silicon Labs'
                        : 'örn. XYZ Yarı İletken A.Ş.'
                      : lang === 'en'
                      ? 'e.g. Electrical & Electronics Eng.'
                      : 'örn. Elektrik-Elektronik Müh. Bölümü'
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300 font-semibold">
                  {isPro
                    ? lang === 'en'
                      ? 'Document ID / Revision'
                      : 'Doküman No / Revizyon'
                    : lang === 'en'
                    ? 'Student ID'
                    : 'Öğrenci Numarası'}
                </span>
                <input
                  type="text"
                  value={authorIdOrRev}
                  onChange={(e) => setAuthorIdOrRev(e.target.value)}
                  placeholder={isPro ? 'REV-1.0 / TO-2026' : '202612345'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300 font-semibold">
                  {isPro
                    ? lang === 'en'
                      ? 'Project / IP Block Name'
                      : 'Proje / IP Blok Adı'
                    : lang === 'en'
                    ? 'Course Code & Title'
                    : 'Ders Kodu ve Adı'}
                </span>
                <input
                  type="text"
                  value={courseOrProject}
                  onChange={(e) => setCourseOrProject(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300 font-semibold">
                  {isPro
                    ? lang === 'en'
                      ? 'Milestone / Stage'
                      : 'Aşama / Kilometre Taşı'
                    : lang === 'en'
                    ? 'Lab / Assignment'
                    : 'Ödev / Laboratuvar'}
                </span>
                <input
                  type="text"
                  value={assignmentOrMilestone}
                  onChange={(e) => setAssignmentOrMilestone(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                />
              </label>
            </div>

            {/* Optional Engineering / Lab Notes */}
            <label className="block space-y-1">
              <span className="text-slate-300 font-semibold">
                {isPro
                  ? lang === 'en'
                    ? 'Engineering Notes / DRC Waivers (Optional)'
                    : 'Mühendislik Notları / Onay Açıklamaları (İsteğe Bağlı)'
                  : lang === 'en'
                  ? 'Lab Notes / Observations (Optional)'
                  : 'Laboratuvar Notları / Yorumlar (İsteğe Bağlı)'}
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  isPro
                    ? lang === 'en'
                      ? 'e.g. Verified on Sky130A 5M stack; ready for top-level integration.'
                      : 'örn. Sky130A 5M kurallarında doğrulandı; üst seviye entegrasyona hazır.'
                    : lang === 'en'
                    ? 'e.g. Matched PMOS/NMOS widths to achieve symmetric Vm = VDD/2.'
                    : 'örn. Simetrik Vm = VDD/2 için PMOS/NMOS genişlikleri optimize edildi.'
                }
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white resize-none"
              />
            </label>

            {/* Report Customization: Sections & Printable Accent Style */}
            <div className="pt-2 border-t border-slate-700/70 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                  {lang === 'en' ? 'Customize Report Sections' : 'Rapor Bölümlerini Şekillendir'}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-slate-400">
                    {lang === 'en' ? 'PDF Accent:' : 'PDF Rengi:'}
                  </span>
                  {(
                    [
                      { id: 'blue', dot: '#0284c7', label: 'Ocean' },
                      { id: 'emerald', dot: '#059669', label: 'Emerald' },
                      { id: 'indigo', dot: '#4f46e5', label: 'Indigo' },
                      { id: 'slate', dot: '#475569', label: 'Mono' },
                    ] as const
                  ).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAccent(a.id)}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold inline-flex items-center gap-1 transition ${
                        accent === a.id
                          ? 'bg-slate-950 border-white/60 text-white'
                          : 'bg-slate-900/60 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: a.dot }}
                      />
                      <span>{a.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    {
                      key: 'includeScorecard',
                      en: 'DRC/LVS Scorecard',
                      tr: 'DRC/LVS Skor Kartı',
                    },
                    {
                      key: 'includeElectrical',
                      en: 'Electrical & Density',
                      tr: 'Elektriksel & Yoğunluk',
                    },
                    {
                      key: 'includeLayoutSvg',
                      en: 'Vector Layout SVG',
                      tr: 'Vektör Layout Görseli',
                    },
                    {
                      key: 'includeMosfetTable',
                      en: 'MOSFET Device Table',
                      tr: 'MOSFET Eleman Tablosu',
                    },
                    {
                      key: 'includeSignatureBlock',
                      en: 'Signature & Approval Block',
                      tr: 'İmza & Onay Bloğu',
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer text-[11px] transition ${
                      sections[item.key]
                        ? 'bg-sky-950/50 border-sky-500/50 text-sky-200'
                        : 'bg-slate-950/60 border-slate-700/70 text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={sections[item.key]}
                      onChange={() => toggleSection(item.key)}
                      className="accent-sky-500 rounded"
                    />
                    <span>{lang === 'en' ? item.en : item.tr}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-950 border-t border-slate-800 flex items-center justify-end gap-2 shrink-0">
          <button
            onClick={handleDownloadHtml}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-sky-400" />
            <span>{lang === 'en' ? 'Download .html Report' : '.html Rapor İndir'}</span>
          </button>
          <button
            onClick={handlePrintPdf}
            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 text-white font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{lang === 'en' ? 'Print / Save as PDF' : 'Yazdır / PDF Kaydet'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
