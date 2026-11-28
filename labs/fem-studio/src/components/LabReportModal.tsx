import React from 'react';
import { Download, FileCode2, FileSpreadsheet, FileText, X } from 'lucide-react';
import {
  buildLabReportMarkdown,
  buildLineCutCsv,
  buildVtkExport,
  downloadTextFile,
} from '../engine/exporters';
import {
  FemMesh,
  FemScene,
  FemSolution,
  FieldDisplayKey,
  Language,
  LineSamplePoint,
} from '../types/fem';

interface LabReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  scene: FemScene;
  mesh: FemMesh;
  solution: FemSolution;
  activeField: FieldDisplayKey;
  activeModeIdx: number;
  lineSamples: LineSamplePoint[];
  lang: Language;
  isLight: boolean;
}

export const LabReportModal: React.FC<LabReportModalProps> = ({
  isOpen,
  onClose,
  title,
  scene,
  mesh,
  solution,
  activeField,
  activeModeIdx,
  lineSamples,
  lang,
  isLight,
}) => {
  if (!isOpen) return null;

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36);
  const reportMd = buildLabReportMarkdown(title, scene, mesh, solution);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[700px] max-h-[88vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <FileText className="w-4.5 h-4.5 text-sky-400" />
            <div>
              <h2 className="text-sm font-bold">
                {lang === 'tr' ? 'Laboratuvar Raporu & ParaView VTK Dışa Aktarım' : 'Lab Report & ParaView VTK Export'}
              </h2>
              <p className="text-[11px] opacity-70 font-mono">
                {mesh.stats.numTris} Δ · {solution.dofs} DOFs · {solution.solverUsed}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `${slug}.vtk`,
                  buildVtkExport(title, mesh, solution, activeModeIdx),
                  'text/plain'
                )
              }
              className="p-3 rounded-lg border border-sky-500/50 bg-sky-600/15 hover:bg-sky-600/25 text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-1.5 font-bold text-xs text-sky-400">
                <FileCode2 className="w-4 h-4" />
                ParaView (.vtk)
              </div>
              <p className="text-[10.5px] opacity-75 mt-1">
                {lang === 'tr'
                  ? 'Tüm skaler ve vektör alanlarıyla tam UNSTRUCTURED_GRID.'
                  : 'Full unstructured mesh + all nodal scalar & vector fields.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `${slug}-linecut.csv`,
                  buildLineCutCsv(lineSamples, scene.unit, activeField),
                  'text/csv'
                )
              }
              className="p-3 rounded-lg border border-emerald-500/50 bg-emerald-600/15 hover:bg-emerald-600/25 text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-1.5 font-bold text-xs text-emerald-400">
                <FileSpreadsheet className="w-4 h-4" />
                Line Cut (.csv)
              </div>
              <p className="text-[10.5px] opacity-75 mt-1">
                {lang === 'tr'
                  ? 'A─B kesit profili koordinatları ve alan değerleri.'
                  : 'Sampled A─B cross-section coordinates & field profile.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => downloadTextFile(`${slug}-report.md`, reportMd, 'text/markdown')}
              className="p-3 rounded-lg border border-amber-500/50 bg-amber-600/15 hover:bg-amber-600/25 text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-1.5 font-bold text-xs text-amber-400">
                <Download className="w-4 h-4" />
                Lab Report (.md)
              </div>
              <p className="text-[10.5px] opacity-75 mt-1">
                {lang === 'tr'
                  ? 'Özet metrik tablosu ve doğrulama notlarıyla rapor.'
                  : 'Structured engineering summary table & verification notes.'}
              </p>
            </button>
          </div>

          <pre
            className={`p-3 rounded-lg border text-[11px] font-mono whitespace-pre-wrap overflow-x-auto max-h-[300px] ${
              isLight ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-900/90 border-slate-800 text-slate-300'
            }`}
          >
            {reportMd}
          </pre>
        </div>
      </div>
    </div>
  );
};
