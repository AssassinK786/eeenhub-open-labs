import React, { useState } from 'react';
import { Download, FileCode2, FileText, Image as ImageIcon, Printer, X } from 'lucide-react';
import {
  downloadTextFile,
  generateGeometrySvg,
  generateLabReportHtml,
  generateTouchstone,
  ProjectJsonBundle,
} from '../engine/exporters';
import {
  EmPort,
  EmProbe,
  EmShape,
  LangMode,
  NtffBox,
  RadiationPatternResult,
  SimDomain,
  SubstrateStackup,
  ThemeMode,
  VnaSweepResult,
} from '../types/em';

interface LabReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  ports: EmPort[];
  probes: EmProbe[];
  ntffBox: NtffBox;
  vna: VnaSweepResult | null;
  radiation: RadiationPatternResult | null;
  canvasExportRef: React.MutableRefObject<HTMLCanvasElement | null>;
  theme: ThemeMode;
  lang: LangMode;
}

export const LabReportModal: React.FC<LabReportModalProps> = ({
  isOpen,
  onClose,
  title,
  domain,
  stackup,
  shapes,
  ports,
  probes,
  ntffBox,
  vna,
  radiation,
  canvasExportRef,
  theme,
  lang,
}) => {
  const [studentName, setStudentName] = useState('');
  const [courseCode, setCourseCode] = useState('EEEN 342 / Electromagnetics & RF Lab');
  const [notes, setNotes] = useState('');
  const isLight = theme === 'light';

  if (!isOpen) return null;

  const getCanvasPng = () => {
    try {
      return canvasExportRef.current ? canvasExportRef.current.toDataURL('image/png') : null;
    } catch {
      return null;
    }
  };

  const handleOpenPrintableReport = () => {
    const html = generateLabReportHtml({
      title,
      studentName,
      courseCode,
      notes,
      domain,
      stackup,
      shapes,
      vna,
      radiation,
      canvasDataUrl: getCanvasPng(),
    });
    const w = window.open('', '_blank');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
    } else {
      downloadTextFile('em_studio_lab_report.html', html, 'text/html;charset=utf-8');
    }
  };

  const handleDownloadJson = () => {
    const bundle: ProjectJsonBundle = {
      format: 'eeenhub-em-studio-v1',
      savedAt: new Date().toISOString(),
      title,
      domain,
      stackup,
      shapes,
      ports,
      probes,
      ntffBox,
    };
    downloadTextFile('em_studio_project.json', JSON.stringify(bundle, null, 2), 'application/json');
  };

  const handleDownloadSvg = () => {
    const svg = generateGeometrySvg(domain, shapes, ports, title);
    downloadTextFile('em_studio_mask.svg', svg, 'image/svg+xml');
  };

  const handleDownloadPng = () => {
    const dataUrl = getCanvasPng();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'em_studio_field.png';
    a.click();
  };

  const handleDownloadTouchstone = () => {
    if (!vna) return;
    const ts = generateTouchstone(vna, title);
    downloadTextFile(ts.filename, ts.content);
  };

  const inputCls = `w-full px-2.5 py-1.5 rounded border text-xs ${
    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-700 text-slate-100'
  }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[600px] rounded-xl border shadow-2xl overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-sky-500" />
            <h2 className="font-bold text-sm">
              {lang === 'tr' ? 'Laboratuvar Raporu & Mühendislik Dışa Aktarma' : 'Printable Lab Report & Engineering Exports'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Öğrenci / Araştırmacı Adı' : 'Student / Researcher Name'}</label>
              <input value={studentName} onChange={(e) => setStudentName(e.target.value)} placeholder="e.g. Amina Diallo / Ali Yılmaz" className={inputCls} />
            </div>
            <div>
              <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Ders Kodu' : 'Course / Lab Code'}</label>
              <input value={courseCode} onChange={(e) => setCourseCode(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div>
            <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Deney Gözlemleri & Yorumlar' : 'Lab Observations & Discussion'}</label>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={lang === 'tr' ? 'Ölçülen rezonans, VSWR ve ışıma yorumlarınız...' : 'Summarize measured resonance, S11/S21, impedance match, and pattern observations...'} className={inputCls} />
          </div>

          <button
            type="button"
            onClick={handleOpenPrintableReport}
            className="w-full py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold flex items-center justify-center gap-2 cursor-pointer shadow"
          >
            <Printer className="w-4 h-4" />
            {lang === 'tr' ? 'Yazdırılabilir Lab Raporu Oluştur (PDF / HTML)' : 'Generate Printable Lab Report (PDF / HTML)'}
          </button>

          <div className="pt-2 border-t border-slate-500/20">
            <div className="text-[10.5px] font-mono uppercase opacity-65 mb-2 font-bold">
              {lang === 'tr' ? 'Standart Mühendislik Dosya Çıktıları' : 'Standard Engineering Exports'}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadTouchstone}
                disabled={!vna}
                className={`py-2 px-3 rounded border font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 ${
                  isLight ? 'bg-slate-50 hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
                }`}
              >
                <Download className="w-3.5 h-3.5 text-sky-500" />
                Touchstone ({vna?.hasPort2 ? '.s2p' : '.s1p'})
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className={`py-2 px-3 rounded border font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  isLight ? 'bg-slate-50 hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 text-amber-500" />
                1:1 mm PCB Mask (.svg)
              </button>
              <button
                type="button"
                onClick={handleDownloadPng}
                className={`py-2 px-3 rounded border font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  isLight ? 'bg-slate-50 hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5 text-emerald-500" />
                Field Snapshot (.png)
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className={`py-2 px-3 rounded border font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  isLight ? 'bg-slate-50 hover:bg-slate-100 border-slate-300' : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
                }`}
              >
                <Download className="w-3.5 h-3.5 text-indigo-400" />
                Save Project (.json)
              </button>
            </div>
          </div>

          <p className="text-[10px] opacity-60 leading-relaxed pt-1 border-t border-slate-500/15">
            {lang === 'tr'
              ? 'Eğitim ve ön tasarım amaçlıdır; FCC/CE EMC sertifikasyonu veya güvenlik-kritik ürün onayı yerine geçmez. Adı geçen standart ve ürün adları ilgili sahiplerine aittir.'
              : 'For educational & preliminary design use only; not a substitute for FCC/CE EMC compliance certification or safety-critical verification. Referenced standard/product names belong to their respective owners.'}
          </p>
        </div>
      </div>
    </div>
  );
};
