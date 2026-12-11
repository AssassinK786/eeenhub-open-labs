import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Cpu,
  Download,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { Language, TechFile } from '../types/vlsi';
import {
  RTL_PRESETS,
  RtlSynthResult,
  synthesizeRtlToHierarchicalLayout,
} from '../engine/rtlSynthesizer';
import { exportGdsFile } from '../engine/gdsExporter';

interface RtlSynthModalProps {
  lang: Language;
  tech: TechFile;
  onApplySynthesizedLayout: (result: RtlSynthResult) => void;
  onClose: () => void;
}

export const RtlSynthModal: React.FC<RtlSynthModalProps> = ({
  lang,
  tech,
  onApplySynthesizedLayout,
  onClose,
}) => {
  const [code, setCode] = useState<string>(RTL_PRESETS[0].code);
  const [customCellName, setCustomCellName] = useState<string>(RTL_PRESETS[0].cellName);

  const preview = useMemo<{ result: RtlSynthResult | null; error: string | null }>(() => {
    try {
      const result = synthesizeRtlToHierarchicalLayout(code, tech, customCellName);
      return { result, error: null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Syntax error in Boolean/Verilog expression',
      };
    }
  }, [code, tech, customCellName]);

  const handleDownloadDirectGds = () => {
    if (!preview.result) return;
    const r = preview.result;
    const exp = exportGdsFile(
      r.topCellName,
      r.boxes,
      r.labels,
      tech,
      r.instances,
      r.cellLibrary
    );
    const blob = new Blob([exp.bytes.buffer as ArrayBuffer], {
      type: 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exp.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="RTL to GDSII Synthesis" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[92dvh] sm:max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden text-xs text-slate-200 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-5 py-3.5 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-700 border border-emerald-500/40 flex items-center justify-center shadow-sm">
              <Cpu className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>
                  {lang === 'en'
                    ? 'RTL / Boolean → Hierarchical GDSII Synthesizer (Mini-OpenLane)'
                    : 'RTL / Boolean → Hiyerarşik GDSII Sentezleyici (Mini-OpenLane)'}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono font-bold">
                  0 DRC · LVS ✓ · SREF
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'Type Boolean equations or mini-Verilog assign statements → synthesizes CMOS standard cells, abuts rows, auto-routes M1–M3, and builds hierarchical GDSII!'
                  : 'Boolean denklemler veya mini-Verilog yazın → CMOS standart hücrelere sentezler, hiyerarşik SREF sırası kurar ve M1–M3 yollarını otomatik bağlar!'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Close' : 'Kapat'}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Quick Presets */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              {lang === 'en' ? 'Built-In Digital Logic Presets:' : 'Hazır Sayısal Mantık Şablonları:'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {RTL_PRESETS.map((p) => {
                const isAct = code.trim() === p.code.trim();
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      setCode(p.code);
                      setCustomCellName(p.cellName);
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                      isAct
                        ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                        : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-sky-500 hover:text-white'
                    }`}
                  >
                    {lang === 'en' ? p.enTitle : p.trTitle}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Code Editor + Live Synthesis Summary Split */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Left: RTL / Boolean Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-200">
                  {lang === 'en' ? 'Verilog / Boolean Input' : 'Verilog / Boolean Girişi'}
                </span>
                <input
                  type="text"
                  value={customCellName}
                  onChange={(e) => setCustomCellName(e.target.value)}
                  className="w-40 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 font-mono text-[11px] text-cyan-300"
                  placeholder="TOP_CELL"
                />
              </div>
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                rows={9}
                spellCheck={false}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-xs text-emerald-300 focus:outline-none focus:border-emerald-500 leading-relaxed"
                placeholder="assign Y = ~((A & B) | C);"
              />
              <div className="text-[10.5px] text-slate-400 font-mono">
                {lang === 'en'
                  ? 'Operators: ~ (NOT), & (AND), | (OR), ^ (XOR), ~& (NAND), ~| (NOR), ( )'
                  : 'Operatörler: ~ (NOT), & (AND), | (OR), ^ (XOR), ~& (NAND), ~| (NOR), ( )'}
              </div>
            </div>

            {/* Right: Live Technology Mapping & Gate Netlist Preview */}
            <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-3 flex flex-col justify-between space-y-2.5">
              {preview.error ? (
                <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-500/50 text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{lang === 'en' ? 'Parse Error' : 'Sözdizimi Hatası'}</div>
                    <div className="font-mono text-[11px] mt-0.5">{preview.error}</div>
                  </div>
                </div>
              ) : (
                preview.result && (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span>
                            {lang === 'en' ? 'Synthesis Ready!' : 'Sentez Hazır!'}
                          </span>
                        </span>
                        <span className="font-mono text-[10.5px] text-cyan-300">
                          {tech.name}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 font-mono text-center">
                        <div className="bg-slate-900 border border-slate-800 rounded-lg p-1.5">
                          <div className="text-[9.5px] text-slate-400">Std Cells</div>
                          <div className="text-sm font-bold text-cyan-300">
                            {preview.result.stats.gateCount} SREF
                          </div>
                        </div>
                        <div className="bg-slate-900 border border-slate-800 rounded-lg p-1.5">
                          <div className="text-[9.5px] text-slate-400">Transistors</div>
                          <div className="text-sm font-bold text-emerald-300">
                            {preview.result.stats.mosfetCount} MOS
                          </div>
                        </div>
                        <div className="bg-slate-900 border border-slate-800 rounded-lg p-1.5">
                          <div className="text-[9.5px] text-slate-400">Die Area</div>
                          <div className="text-xs font-bold text-amber-300 pt-0.5">
                            {(preview.result.stats.rowWidthLambda * tech.lambdaUm).toFixed(1)}×
                            {(preview.result.stats.totalHeightLambda * tech.lambdaUm).toFixed(1)}µm
                          </div>
                        </div>
                      </div>

                      <div className="text-[10.5px] font-mono text-slate-300">
                        <span className="text-slate-400">Inputs:</span>{' '}
                        <b className="text-sky-300">{preview.result.primaryInputs.join(', ') || '—'}</b>
                        {' · '}
                        <span className="text-slate-400">Outputs:</span>{' '}
                        <b className="text-emerald-300">{preview.result.primaryOutputs.join(', ')}</b>
                      </div>

                      {/* Mapped Gate Netlist */}
                      <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                        {preview.result.gates.map((g) => (
                          <div
                            key={g.id}
                            className="px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[10.5px] flex items-center justify-between"
                          >
                            <span>
                              <b className="text-cyan-300">{g.id}</b>:{' '}
                              <span className="text-amber-300">{g.kind}_X1</span> (
                              {g.inputs.join(', ')})
                            </span>
                            <span className="text-emerald-300 font-bold">→ {g.output}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="text-[10.5px] text-slate-400 flex items-center gap-1.5 pt-1 border-t border-slate-800">
                      <Boxes className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span>
                        {lang === 'en'
                          ? 'Every gate is placed as a live SREF instance — double-click any gate to Edit-in-Place!'
                          : 'Her kapı canlı SREF örneği olarak yerleştirilir — çift tıklayıp yerinde düzenleyebilirsiniz!'}
                      </span>
                    </div>
                  </>
                )
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-2 flex-wrap shrink-0">
          <button
            onClick={handleDownloadDirectGds}
            disabled={!preview.result}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-emerald-500/45 text-emerald-300 font-bold flex items-center gap-1.5 transition"
          >
            <Download className="w-4 h-4" />
            <span>
              {lang === 'en' ? 'Export Hierarchical .gds Directly' : 'Doğrudan Hiyerarşik .gds İndir'}
            </span>
          </button>

          <button
            onClick={() => {
              if (!preview.result) return;
              onApplySynthesizedLayout(preview.result);
            }}
            disabled={!preview.result}
            className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-500/40 disabled:opacity-40 text-white font-bold flex items-center gap-2 shadow-sm transition cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <Sparkles className="w-4 h-4" />
            <span>
              {lang === 'en'
                ? 'Synthesize, Place & Route on Canvas (0 DRC + LVS Clean)'
                : 'Tuvalde Sentezle, Yerleştir ve Bağla (0 DRC + LVS Temiz)'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
