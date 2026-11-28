import React, { useMemo, useState } from 'react';
import { Calculator, Cpu, PlusCircle, Radio, Sliders, Waves, X } from 'lucide-react';
import { MATERIALS } from '../data/materials';
import {
  analyzeRectangularWaveguide,
  buildSynthesizedPatchScene,
  calculateImpedanceMatch,
  synthesizeMicrostripWidth,
  synthesizePatchAntenna,
} from '../engine/rfAnalytics';
import { EmPort, EmShape, LangMode, MaterialId, SimDomain, SubstrateStackup, ThemeMode } from '../types/em';

interface RfCalcModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeMode;
  lang: LangMode;
  onBuildSynthesizedPatch: (scene: {
    title: string;
    domain: SimDomain;
    stackup: SubstrateStackup;
    shapes: EmShape[];
    ports: EmPort[];
  }) => void;
}

const SUBSTRATE_IDS: MaterialId[] = ['fr4', 'ro4003c', 'rt5880', 'alumina', 'silicon'];

export const RfCalcModal: React.FC<RfCalcModalProps> = ({
  isOpen,
  onClose,
  theme,
  lang,
  onBuildSynthesizedPatch,
}) => {
  const [tab, setTab] = useState<'patch' | 'microstrip' | 'waveguide' | 'matching'>('patch');
  const isLight = theme === 'light';

  // Patch Synthesizer State
  const [patchFreq, setPatchFreq] = useState(2.45);
  const [patchSub, setPatchSub] = useState<MaterialId>('ro4003c');
  const [patchH, setPatchH] = useState(1.524);
  const [patchZ0, setPatchZ0] = useState(50);

  // Microstrip Calculator State
  const [msZ0, setMsZ0] = useState(50);
  const [msSub, setMsSub] = useState<MaterialId>('fr4');
  const [msH, setMsH] = useState(1.6);
  const [msFreq, setMsFreq] = useState(2.4);

  // Rectangular Waveguide State (WR-90 default)
  const [wgA, setWgA] = useState(22.86);
  const [wgB, setWgB] = useState(10.16);
  const [wgEps, setWgEps] = useState(1.0);
  const [wgFreq, setWgFreq] = useState(10.0);

  // Matching Calculator State
  const [mRL, setMRL] = useState(120);
  const [mXL, setMXL] = useState(45);
  const [mZ0, setMZ0] = useState(50);

  const patchSubMat = MATERIALS[patchSub];
  const patchRes = useMemo(
    () => synthesizePatchAntenna(Math.max(0.3, patchFreq), patchSubMat.epsR, Math.max(0.1, patchH), Math.max(10, patchZ0)),
    [patchFreq, patchSubMat.epsR, patchH, patchZ0]
  );

  const msSubMat = MATERIALS[msSub];
  const msRes = useMemo(
    () => synthesizeMicrostripWidth(Math.max(5, msZ0), Math.max(0.05, msH), msSubMat.epsR, Math.max(0.1, msFreq), msSubMat.tanDelta),
    [msZ0, msH, msSubMat.epsR, msFreq, msSubMat.tanDelta]
  );

  const wgModes = useMemo(
    () => analyzeRectangularWaveguide(Math.max(1, wgA), Math.max(1, wgB), Math.max(1, wgEps), Math.max(0.5, wgFreq)),
    [wgA, wgB, wgEps, wgFreq]
  );

  const matchRes = useMemo(
    () => calculateImpedanceMatch(Math.max(0.5, mRL), mXL, Math.max(10, mZ0)),
    [mRL, mXL, mZ0]
  );

  if (!isOpen) return null;

  const inputCls = `w-full px-2.5 py-1.5 rounded border text-xs font-mono ${
    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-700 text-slate-100'
  }`;

  const cardCls = `p-3 rounded-lg border ${
    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
  }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[820px] max-h-[90vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-amber-500" />
            <div>
              <h2 className="font-bold text-sm">
                {lang === 'tr' ? 'RF, Anten & Mikrodalga Parametrik Sentezleyici (PCell)' : 'RF, Antenna & Microwave Parametric Synthesizer (PCell)'}
              </h2>
              <p className="text-[11px] opacity-70">
                {lang === 'tr'
                  ? 'Balanis Patch Sentezi · Hammerstad-Jensen Mikroşerit · Dalga Kılavuzu Modları · Stub Uyumlama'
                  : 'Balanis Patch Synthesizer · Hammerstad-Jensen Microstrip · Waveguide Modes · Smith Stub Matching'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className={`flex border-b text-xs font-semibold ${isLight ? 'border-slate-200 bg-slate-50/70' : 'border-slate-800 bg-slate-900/50'}`}>
          {[
            { id: 'patch', icon: Radio, label: lang === 'tr' ? 'Patch Anten Üret' : 'Patch Synthesizer' },
            { id: 'microstrip', icon: Sliders, label: lang === 'tr' ? 'Mikroşerit Z₀' : 'Microstrip Z₀' },
            { id: 'waveguide', icon: Waves, label: lang === 'tr' ? 'Dalga Kılavuzu Modları' : 'Waveguide Modes' },
            { id: 'matching', icon: Cpu, label: lang === 'tr' ? 'Smith / Stub Uyumlama' : 'Stub & λ/4 Matching' },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`flex-1 py-2.5 px-3 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
                  tab === t.id
                    ? 'border-amber-500 text-amber-500'
                    : 'border-transparent opacity-70 hover:opacity-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 text-xs">
          {tab === 'patch' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div className={cardCls + ' space-y-2.5'}>
                  <div className="font-bold text-amber-500 uppercase text-[10.5px] font-mono">
                    {lang === 'tr' ? 'Tasarım Hedefleri' : 'Design Specifications'}
                  </div>
                  <div>
                    <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Hedef Rezonans Frekansı f₀ (GHz)' : 'Target Frequency f₀ (GHz)'}</label>
                    <input type="number" step="0.05" min="0.4" max="30" value={patchFreq} onChange={(e) => setPatchFreq(Number(e.target.value))} className={inputCls} />
                    <div className="flex gap-1.5 mt-1.5">
                      {[1.575, 2.45, 5.8, 10.0, 24.0].map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setPatchFreq(f)}
                          className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-sky-500/15 text-sky-500 hover:bg-sky-500/25 cursor-pointer"
                        >
                          {f} GHz
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block mb-1 font-semibold">{lang === 'tr' ? 'PCB Alttaş Malzemesi' : 'PCB Substrate'}</label>
                    <select value={patchSub} onChange={(e) => setPatchSub(e.target.value as MaterialId)} className={inputCls}>
                      {SUBSTRATE_IDS.map((id) => (
                        <option key={id} value={id}>
                          {MATERIALS[id].name} (εr={MATERIALS[id].epsR}, tanδ={MATERIALS[id].tanDelta})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Kalınlık h (mm)' : 'Thickness h (mm)'}</label>
                      <input type="number" step="0.1" min="0.2" max="6" value={patchH} onChange={(e) => setPatchH(Number(e.target.value))} className={inputCls} />
                    </div>
                    <div>
                      <label className="block mb-1 font-semibold">{lang === 'tr' ? 'Hedef Z₀ (Ω)' : 'Target Z₀ (Ω)'}</label>
                      <input type="number" step="5" min="25" max="100" value={patchZ0} onChange={(e) => setPatchZ0(Number(e.target.value))} className={inputCls} />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const built = buildSynthesizedPatchScene(patchRes, patchSub);
                    onBuildSynthesizedPatch({
                      title: `${patchRes.freqGHz.toFixed(2)} GHz Synthesized Patch (${MATERIALS[patchSub].shortLabel})`,
                      ...built,
                    });
                    onClose();
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center justify-center gap-2 shadow cursor-pointer transition"
                >
                  <PlusCircle className="w-4 h-4" />
                  {lang === 'tr' ? 'Anteni Doğrudan Sahneye Oluştur ve Simüle Et!' : 'Generate Patch Antenna on Canvas & Simulate!'}
                </button>
              </div>

              <div className={cardCls + ' space-y-2'}>
                <div className="font-bold text-sky-500 uppercase text-[10.5px] font-mono">
                  {lang === 'tr' ? 'Hesaplanan Fiziksel Boyutlar (Balanis Kavite Modeli)' : 'Synthesized Geometry (Balanis Cavity Model)'}
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">Patch Length L</div>
                    <div className="text-sm font-bold text-amber-500">{patchRes.patchLengthMm.toFixed(2)} mm</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">Patch Width W</div>
                    <div className="text-sm font-bold text-amber-500">{patchRes.patchWidthMm.toFixed(2)} mm</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">Inset Feed y₀</div>
                    <div className="text-sm font-bold text-sky-400">{patchRes.insetDepthMm.toFixed(2)} mm</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">50 Ω Feed W₅₀</div>
                    <div className="text-sm font-bold text-sky-400">{patchRes.feedWidthMm.toFixed(2)} mm</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">ε_eff / ΔL</div>
                    <div className="font-bold">{patchRes.epsEff.toFixed(2)} / {patchRes.deltaLMm.toFixed(2)}mm</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">Edge R_in(0)</div>
                    <div className="font-bold">{patchRes.edgeResistanceOhm.toFixed(0)} Ω</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">Est. Gain</div>
                    <div className="font-bold text-emerald-500">{patchRes.estGainDbi.toFixed(1)} dBi</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">Est. Bandwidth</div>
                    <div className="font-bold text-emerald-500">{patchRes.estBandwidthPct.toFixed(1)} %</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'microstrip' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className={cardCls + ' space-y-2.5'}>
                <div className="font-bold text-amber-500 uppercase text-[10.5px] font-mono">Hammerstad-Jensen Inputs</div>
                <div>
                  <label className="block mb-1 font-semibold">Target Impedance Z₀ (Ω)</label>
                  <input type="number" step="1" min="10" max="180" value={msZ0} onChange={(e) => setMsZ0(Number(e.target.value))} className={inputCls} />
                  <div className="flex gap-1.5 mt-1">
                    {[35.35, 50, 70.71, 75, 100].map((z) => (
                      <button key={z} type="button" onClick={() => setMsZ0(z)} className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-sky-500/15 text-sky-500 cursor-pointer">
                        {z} Ω
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block mb-1 font-semibold">Substrate Material</label>
                  <select value={msSub} onChange={(e) => setMsSub(e.target.value as MaterialId)} className={inputCls}>
                    {SUBSTRATE_IDS.map((id) => (
                      <option key={id} value={id}>{MATERIALS[id].name} (εr={MATERIALS[id].epsR})</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block mb-1 font-semibold">Thickness h (mm)</label>
                    <input type="number" step="0.1" min="0.1" max="5" value={msH} onChange={(e) => setMsH(Number(e.target.value))} className={inputCls} />
                  </div>
                  <div>
                    <label className="block mb-1 font-semibold">Frequency (GHz)</label>
                    <input type="number" step="0.1" min="0.1" max="40" value={msFreq} onChange={(e) => setMsFreq(Number(e.target.value))} className={inputCls} />
                  </div>
                </div>
              </div>
              <div className={cardCls + ' grid grid-cols-2 gap-2 font-mono content-start'}>
                <div className="p-2.5 rounded bg-black/15 col-span-2">
                  <div className="text-[10px] opacity-65">Synthesized Trace Width W</div>
                  <div className="text-xl font-bold text-amber-500">{msRes.widthMm.toFixed(3)} mm <span className="text-xs opacity-70">(W/h = {msRes.wOverH.toFixed(2)})</span></div>
                </div>
                <div className="p-2 rounded bg-black/15">
                  <div className="text-[10px] opacity-65">Effective ε_eff</div>
                  <div className="text-sm font-bold text-sky-400">{msRes.epsEff.toFixed(3)}</div>
                </div>
                <div className="p-2 rounded bg-black/15">
                  <div className="text-[10px] opacity-65">Phase Vel v_p / c</div>
                  <div className="text-sm font-bold text-sky-400">{msRes.vpOverC.toFixed(3)} c</div>
                </div>
                <div className="p-2 rounded bg-black/15">
                  <div className="text-[10px] opacity-65">Guided λ_g</div>
                  <div className="text-sm font-bold">{msRes.lambdaGmm.toFixed(2)} mm</div>
                </div>
                <div className="p-2 rounded bg-black/15">
                  <div className="text-[10px] opacity-65">Quarter-Wave λ_g/4</div>
                  <div className="text-sm font-bold text-emerald-500">{msRes.quarterWaveMm.toFixed(2)} mm</div>
                </div>
                <div className="p-2 rounded bg-black/15 col-span-2">
                  <div className="text-[10px] opacity-65">Total Attenuation (Dielectric + Copper)</div>
                  <div className="font-bold">{msRes.lossDbPerCm.toFixed(3)} dB / cm</div>
                </div>
              </div>
            </div>
          )}

          {tab === 'waveguide' && (
            <div className="space-y-3">
              <div className={cardCls + ' grid grid-cols-2 md:grid-cols-4 gap-2.5'}>
                <div>
                  <label className="block mb-1 font-semibold">Broad Wall a (mm)</label>
                  <input type="number" step="0.1" value={wgA} onChange={(e) => setWgA(Number(e.target.value))} className={inputCls} />
                </div>
                <div>
                  <label className="block mb-1 font-semibold">Narrow Wall b (mm)</label>
                  <input type="number" step="0.1" value={wgB} onChange={(e) => setWgB(Number(e.target.value))} className={inputCls} />
                </div>
                <div>
                  <label className="block mb-1 font-semibold">Fill εr</label>
                  <input type="number" step="0.1" min="1" value={wgEps} onChange={(e) => setWgEps(Number(e.target.value))} className={inputCls} />
                </div>
                <div>
                  <label className="block mb-1 font-semibold">Operating f (GHz)</label>
                  <input type="number" step="0.2" value={wgFreq} onChange={(e) => setWgFreq(Number(e.target.value))} className={inputCls} />
                </div>
                <div className="col-span-full flex flex-wrap gap-1.5">
                  {[
                    { name: 'WR-90 (X-Band)', a: 22.86, b: 10.16, f: 10 },
                    { name: 'WR-62 (Ku-Band)', a: 15.8, b: 7.9, f: 15 },
                    { name: 'WR-42 (K-Band)', a: 10.67, b: 4.32, f: 22 },
                    { name: 'WR-28 (Ka-Band)', a: 7.11, b: 3.56, f: 32 },
                  ].map((std) => (
                    <button
                      key={std.name}
                      type="button"
                      onClick={() => { setWgA(std.a); setWgB(std.b); setWgFreq(std.f); }}
                      className="px-2 py-0.5 rounded font-mono text-[10.5px] bg-sky-500/15 text-sky-500 hover:bg-sky-500/25 cursor-pointer"
                    >
                      {std.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border overflow-hidden border-slate-500/25">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className={isLight ? 'bg-slate-100 text-slate-600' : 'bg-slate-900 text-slate-400'}>
                    <tr>
                      <th className="px-3 py-2">Mode</th>
                      <th className="px-3 py-2">Cutoff f_c</th>
                      <th className="px-3 py-2">State @ {wgFreq} GHz</th>
                      <th className="px-3 py-2">Guide λ_g</th>
                      <th className="px-3 py-2">Wave Z</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wgModes.map((m) => (
                      <tr key={m.mode} className="border-t border-slate-500/20">
                        <td className="px-3 py-2 font-bold">{m.mode}</td>
                        <td className="px-3 py-2">{m.fcGHz.toFixed(3)} GHz</td>
                        <td className="px-3 py-2">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${m.propagating ? 'bg-emerald-500/20 text-emerald-500' : 'bg-red-500/15 text-red-400'}`}>
                            {m.propagating ? 'PROPAGATING' : 'EVANESCENT (CUTOFF)'}
                          </span>
                        </td>
                        <td className="px-3 py-2">{m.lambdaGmm ? `${m.lambdaGmm.toFixed(2)} mm` : '—'}</td>
                        <td className="px-3 py-2">{m.zWaveOhm ? `${m.zWaveOhm.toFixed(1)} Ω` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'matching' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className={cardCls + ' space-y-2.5'}>
                <div className="font-bold text-amber-500 uppercase text-[10.5px] font-mono">Complex Load Z_L = R_L + jX_L</div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block mb-1 font-semibold">R_L (Ω)</label>
                    <input type="number" step="5" value={mRL} onChange={(e) => setMRL(Number(e.target.value))} className={inputCls} />
                  </div>
                  <div>
                    <label className="block mb-1 font-semibold">X_L (Ω)</label>
                    <input type="number" step="5" value={mXL} onChange={(e) => setMXL(Number(e.target.value))} className={inputCls} />
                  </div>
                  <div>
                    <label className="block mb-1 font-semibold">Line Z₀ (Ω)</label>
                    <input type="number" step="5" value={mZ0} onChange={(e) => setMZ0(Number(e.target.value))} className={inputCls} />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 font-mono">
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">|Γ|</div>
                    <div className="font-bold">{matchRes.gammaMag.toFixed(3)}</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">VSWR</div>
                    <div className="font-bold text-amber-500">{matchRes.vswr.toFixed(2)}:1</div>
                  </div>
                  <div className="p-2 rounded bg-black/15">
                    <div className="text-[10px] opacity-65">Return Loss</div>
                    <div className="font-bold text-sky-400">{matchRes.returnLossDb.toFixed(1)} dB</div>
                  </div>
                </div>
                {matchRes.qWaveZ0 && (
                  <div className="p-2.5 rounded border border-emerald-500/40 bg-emerald-500/10 font-mono text-[11px]">
                    <strong>λ/4 Transformer Match:</strong> Z_m = √(Z₀·R_L) = <strong>{matchRes.qWaveZ0.toFixed(2)} Ω</strong>
                  </div>
                )}
              </div>

              <div className={cardCls + ' space-y-2'}>
                <div className="font-bold text-sky-500 uppercase text-[10.5px] font-mono">
                  Single Shunt-Stub Matching Solutions
                </div>
                {matchRes.shuntSolutions.map((sol, idx) => (
                  <div key={idx} className="p-2.5 rounded border border-slate-500/25 font-mono text-[11px] space-y-1">
                    <div className="font-bold text-emerald-500">Solution {idx + 1}</div>
                    <div>Distance from Load: <strong>d = {sol.dOverLambda.toFixed(4)} λ</strong></div>
                    <div>Open-Circuit Stub: <strong>l_oc = {sol.openStubOverLambda.toFixed(4)} λ</strong></div>
                    <div>Short-Circuit Stub: <strong>l_sc = {sol.shortStubOverLambda.toFixed(4)} λ</strong></div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
