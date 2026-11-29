import React, { useMemo, useState } from 'react';
import { Activity, BookOpen, ChevronDown, ChevronRight, CircuitBoard, Download, Play, RefreshCw } from 'lucide-react';
import { downloadTextFile, generateTouchstone } from '../engine/exporters';
import { PcbCrosstalkSceneMeta } from '../engine/pcbCrosstalk';
import { EmPort, EmProbe, LangMode, ThemeMode, VnaSweepResult } from '../types/em';
import { InfoTip } from './InfoTip';

interface VnaPanelProps {
  vna: VnaSweepResult | null;
  isSweeping: boolean;
  operatingFreqGHz: number;
  projectTitle: string;
  ports?: EmPort[];
  probes?: EmProbe[];
  theme: ThemeMode;
  lang: LangMode;
  onRunSweep: () => void;
  onSelectFreq: (freqGHz: number) => void;
  onOpenScopeTab?: () => void;
  onOpenLabTab?: () => void;
  pcbMeta?: PcbCrosstalkSceneMeta | null;
  onOpenPcbInspector?: () => void;
}

export const VnaPanel: React.FC<VnaPanelProps> = ({
  vna,
  isSweeping,
  operatingFreqGHz,
  projectTitle,
  ports = [],
  probes = [],
  theme,
  lang,
  onRunSweep,
  onSelectFreq,
  onOpenScopeTab,
  onOpenLabTab,
  pcbMeta,
  onOpenPcbInspector,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [plotMode, setPlotMode] = useState<'mag' | 'vswr' | 'phase'>('mag');
  const [showGlossary, setShowGlossary] = useState<boolean>(false);
  const isLight = theme === 'light';

  const activeIdx = useMemo(() => {
    if (!vna || vna.freqsGHz.length === 0) return 0;
    if (hoverIdx !== null) return Math.max(0, Math.min(vna.freqsGHz.length - 1, hoverIdx));
    // Nearest to current operating frequency
    let best = 0;
    let bestErr = Infinity;
    for (let i = 0; i < vna.freqsGHz.length; i++) {
      const err = Math.abs(vna.freqsGHz[i] - operatingFreqGHz);
      if (err < bestErr) {
        bestErr = err;
        best = i;
      }
    }
    return best;
  }, [vna, hoverIdx, operatingFreqGHz]);

  const handleExportTouchstone = () => {
    if (!vna) return;
    const { filename, content } = generateTouchstone(vna, projectTitle);
    downloadTextFile(filename, content);
  };

  // S-Parameter SVG geometry
  const W = 320;
  const H = 175;
  const padL = 36;
  const padR = 12;
  const padT = 14;
  const padB = 26;

  const mapX = (f: number, fMin: number, fMax: number) =>
    padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * (W - padL - padR);

  const mapYMag = (db: number) => {
    const clamped = Math.max(-45, Math.min(0, db));
    return padT + ((0 - clamped) / 45) * (H - padT - padB);
  };

  const mapYVswr = (v: number) => {
    const clamped = Math.max(1, Math.min(10, v));
    return padT + ((10 - clamped) / 9) * (H - padT - padB);
  };

  const mapYPhase = (deg: number) => {
    const clamped = Math.max(-180, Math.min(180, deg));
    return padT + ((180 - clamped) / 360) * (H - padT - padB);
  };

  // Smith Chart SVG geometry (radius R = 82 centered at 105, 100)
  const smCx = 105;
  const smCy = 100;
  const smR = 82;

  return (
    <div className="flex flex-col gap-3 p-3 text-xs overflow-y-auto h-full">
      {/* PCB Crosstalk Analytical Inspection Card (when an imported PCB is loaded) */}
      {pcbMeta && (
        <div
          className={`p-2.5 rounded-lg border space-y-1.5 ${
            isLight
              ? 'bg-teal-50/70 border-teal-200 text-slate-800'
              : 'bg-teal-950/30 border-teal-800/70 text-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-[11px] text-teal-500">
              <CircuitBoard className="w-3.5 h-3.5" />
              <span>
                {pcbMeta.hotspot
                  ? lang === 'tr'
                    ? `PCB Crosstalk — Nokta #${pcbMeta.hotspot.rank}`
                    : `PCB Crosstalk — Hotspot #${pcbMeta.hotspot.rank}`
                  : lang === 'tr'
                  ? 'İçe Aktarılan PCB İnceleme'
                  : 'Imported PCB Inspector'}
              </span>
            </div>
            {onOpenPcbInspector && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={onOpenPcbInspector}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer transition ${
                    isLight
                      ? 'bg-white border-teal-300 text-teal-700 hover:bg-teal-100'
                      : 'bg-slate-900 border-teal-700 text-teal-300 hover:bg-teal-900/40'
                  }`}
                >
                  {lang === 'tr' ? 'Nokta / Katman Değiştir' : 'Switch Hotspot / Stackup'}
                </button>
                <InfoTip
                  theme={theme}
                  title={lang === 'tr' ? 'Buna Basarsanız Ne Görürsünüz?' : 'What Opens When You Click This?'}
                  text={
                    lang === 'tr'
                      ? 'PCB Crosstalk İnceleyici penceresini tekrar açar: başka bir hat çifti (#1–#8) seçebilir, 2-Katman ↔ 4-Katman karşılaştırabilir, mV Osiloskop ve 2B Kesit elektrik alan çizgilerini inceleyebilirsiniz.'
                      : 'Re-opens the PCB Crosstalk Inspector where you can switch trace pairs (#1–#8), compare 2-Layer vs 4-Layer, and inspect the mV Oscilloscope and 2D Cross-Section field lines.'
                  }
                />
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono opacity-85">
            <span>
              {pcbMeta.boardWidthMm.toFixed(1)}×{pcbMeta.boardHeightMm.toFixed(1)}mm
            </span>
            <span>· h={pcbMeta.thicknessMm}mm</span>
            <span>· Δx={pcbMeta.dxMm.toFixed(3)}mm</span>
            {pcbMeta.hotspot && (
              <span
                className={`px-1 rounded font-bold ${
                  pcbMeta.hotspot.violates3W
                    ? 'bg-rose-500/20 text-rose-400'
                    : 'bg-emerald-500/20 text-emerald-400'
                }`}
              >
                {pcbMeta.hotspot.ratioDW}W {pcbMeta.hotspot.violates3W ? '(<3W)' : '(≥3W)'}
              </span>
            )}
          </div>
          {pcbMeta.hotspot && (
            <div className="grid grid-cols-3 gap-1.5 pt-0.5 font-mono">
              <div
                className={`p-1.5 rounded border ${
                  isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'
                }`}
              >
                <div className="text-[9px] opacity-65">NEXT (tr={pcbMeta.riseTimeNs}ns)</div>
                <div className="text-[11px] font-bold text-rose-400">
                  {pcbMeta.hotspot.metrics.nextTdPct.toFixed(2)}%
                </div>
                <div className="text-[9px] opacity-75">
                  {pcbMeta.hotspot.metrics.nextTdDb.toFixed(1)} dB
                </div>
              </div>
              <div
                className={`p-1.5 rounded border ${
                  isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'
                }`}
              >
                <div className="text-[9px] opacity-65">FEXT (far)</div>
                <div className="text-[11px] font-bold text-amber-400">
                  {pcbMeta.hotspot.metrics.fextTdPct.toFixed(2)}%
                </div>
                <div className="text-[9px] opacity-75">
                  {pcbMeta.hotspot.metrics.fextTdDb.toFixed(1)} dB
                </div>
              </div>
              <div
                className={`p-1.5 rounded border ${
                  isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'
                }`}
              >
                <div className="text-[9px] opacity-65">Z₀e / Z₀o</div>
                <div className="text-[11px] font-bold text-sky-400">
                  {pcbMeta.hotspot.metrics.z0eOhm.toFixed(0)}/{pcbMeta.hotspot.metrics.z0oOhm.toFixed(0)}Ω
                </div>
                <div className="text-[9px] opacity-75">
                  W={pcbMeta.hotspot.wAvgMm} S={pcbMeta.hotspot.gapMm}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Action Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onRunSweep}
          disabled={isSweeping}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded font-semibold text-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white shadow-sm transition cursor-pointer"
        >
          {isSweeping ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          {isSweeping
            ? lang === 'tr'
              ? 'VNA Çözülüyor...'
              : 'Sweeping VNA...'
            : lang === 'tr'
            ? 'VNA S-Parametre Taraması'
            : 'Run VNA S-Parameter Sweep'}
        </button>
        <InfoTip
          theme={theme}
          title={lang === 'tr' ? 'Buna Basarsanız Ne Görürsünüz?' : 'What Happens When You Click This?'}
          text={
            lang === 'tr'
              ? 'P1 portundan geniş bant bir darbe gönderilir; tüm frekanslarda S₁₁ (geri yansıma), S₂₁ (P1→P2 geçiş) ve alttaki Smith Chart empedans eğrisi anında güncellenir.'
              : 'Sends a calibrated broadband pulse from P1 and computes S₁₁ (return loss), S₂₁ (P1→P2 coupling/transmission), and the Smith Chart across frequency.'
          }
        />
        {vna && (
          <button
            type="button"
            onClick={handleExportTouchstone}
            className={`px-2.5 py-2 rounded font-mono text-[11px] font-semibold flex items-center gap-1 border transition cursor-pointer ${
              isLight
                ? 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-600'
            }`}
            title={lang === 'tr' ? 'Touchstone .s1p/.s2p İndir' : 'Export Touchstone .s1p/.s2p'}
          >
            <Download className="w-3.5 h-3.5" />
            {vna.hasPort2 ? '.s2p' : '.s1p'}
          </button>
        )}
      </div>

      {!vna ? (
        <div
          className={`p-5 rounded-lg border text-center ${
            isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-900/60 border-slate-800 text-slate-400'
          }`}
        >
          <Activity className="w-7 h-7 mx-auto mb-2 text-sky-500 opacity-80" />
          <p className="font-semibold mb-1">
            {lang === 'tr' ? 'Kalibre Vektör Ağ Analizörü (VNA)' : 'Calibrated Vector Network Analyzer'}
          </p>
          <p className="text-[11.5px] leading-relaxed">
            {lang === 'tr'
              ? 'Geniş bant Gauss darbesi ile gerçek FDTD S₁₁ / S₂₁, VSWR, -10 dB bant genişliği ve Smith Chart hesaplamak için yukarıdaki butona tıklayın.'
              : 'Click Run VNA Sweep to excite a calibrated broadband Gaussian pulse and extract real FDTD S₁₁ / S₂₁, VSWR, -10 dB bandwidth, and Smith Chart.'}
          </p>
        </div>
      ) : (
        <>
          {/* PLAIN-LANGUAGE "WHAT'S HAPPENING?" POWER DELIVERY CARD (Zero RF jargon required!) */}
          {(() => {
            const curFreq = vna.freqsGHz[activeIdx] ?? operatingFreqGHz;
            const curS11 = vna.s11Db[activeIdx] ?? 0;
            const curVswr = vna.vswr[activeIdx] ?? 99;
            const curS21 = vna.hasPort2 ? vna.s21Db[activeIdx] ?? -60 : null;
            const reflPct = Math.min(100, Math.max(0, Math.pow(10, curS11 / 10) * 100));
            const delivPct = Math.max(0, 100 - reflPct);
            const thruPct = curS21 !== null ? Math.min(100, Math.max(0, Math.pow(10, curS21 / 10) * 100)) : null;

            const isGood = delivPct >= 90;
            const isMid = delivPct >= 50 && delivPct < 90;
            const isShorted = delivPct < 5;

            const statusCls = isGood
              ? isLight
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-emerald-950/30 border-emerald-700/60 text-slate-100'
              : isMid
              ? isLight
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-amber-950/25 border-amber-700/60 text-slate-100'
              : isLight
              ? 'bg-rose-50 border-rose-200 text-rose-950'
              : 'bg-rose-950/30 border-rose-700/60 text-slate-100';

            const badgeText = isGood
              ? lang === 'tr'
                ? '🟢 İYİ UYUM'
                : '🟢 GOOD MATCH'
              : isMid
              ? lang === 'tr'
                ? '🟡 ORTA UYUM'
                : '🟡 FAIR MATCH'
              : isShorted
              ? lang === 'tr'
                ? '🔴 GÜÇ GEÇMİYOR'
                : '🔴 NO POWER IN'
              : lang === 'tr'
              ? '🔴 ZAYIF UYUM'
              : '🔴 POOR MATCH';

            return (
              <div className={`p-2.5 rounded-lg border space-y-2 ${statusCls}`}>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-bold text-[11px]">{badgeText}</span>
                  <span className="font-mono text-[10.5px] opacity-85">
                    @{curFreq.toFixed(2)} GHz · VSWR {curVswr > 30 ? '>30' : curVswr.toFixed(2)}
                  </span>
                </div>

                {/* Visual Power Delivery Bar (everyone understands a % bar!) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-semibold">
                    <span className="text-emerald-500">
                      {lang === 'tr'
                        ? `İleri Giden Güç: %${delivPct.toFixed(0)}`
                        : `Power Delivered: ${delivPct.toFixed(0)}%`}
                    </span>
                    <span className="text-rose-400">
                      {lang === 'tr'
                        ? `Geri Yankı: %${reflPct.toFixed(0)}`
                        : `Reflected Echo: ${reflPct.toFixed(0)}%`}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-rose-500/35 overflow-hidden flex">
                    <div
                      className="h-full bg-emerald-500 transition-[width] duration-200"
                      style={{ width: `${Math.max(0, Math.min(100, delivPct))}%` }}
                    />
                  </div>
                </div>

                {/* 1-Sentence Plain Explanation */}
                <p className="text-[10.5px] leading-snug opacity-90">
                  {isShorted
                    ? lang === 'tr'
                      ? 'Gönderilen enerjinin neredeyse tamamı geri dönüyor — P1 bakır/GND\'ye kısa devre değiyor veya frekans bant dışı olabilir.'
                      : 'Almost 100% of power bounces back — P1 may be shorted to a copper/GND pour or far off-resonance.'
                    : lang === 'tr'
                    ? `P1'den gönderilen gücün %${delivPct.toFixed(0)}'i devreye giriyor${
                        thruPct !== null ? `; P2'ye ulaşan oran %${thruPct < 0.1 ? '<0.1' : thruPct.toFixed(1)} (${curS21!.toFixed(1)} dB)` : ''
                      }.`
                    : `${delivPct.toFixed(0)}% of power from P1 enters the circuit${
                        thruPct !== null ? `; ${thruPct < 0.1 ? '<0.1' : thruPct.toFixed(1)}% (${curS21!.toFixed(1)} dB) reaches P2` : ''
                      }.`}
                </p>

                {/* Explicit Port vs Probe Measurement Provenance Strip */}
                {(() => {
                  const p1Name = ports[0]?.name || 'Port 1 (TX)';
                  const p2Name = ports[1]?.name || 'Port 2 (RX)';
                  return (
                    <div
                      className={`p-2 rounded border text-[10px] space-y-1 ${
                        isLight ? 'bg-white/85 border-slate-200 text-slate-700' : 'bg-slate-950/70 border-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="font-bold text-[10px] text-sky-400">
                        {lang === 'tr'
                          ? '📍 Burada Ölçülen: PORTLAR (Problar Değil!)'
                          : '📍 Measured At: PORTS (Not Field Probes!)'}
                      </div>
                      <div className="space-y-0.5 leading-snug">
                        <div>
                          <span className="font-mono font-bold text-rose-400">S₁₁ · VSWR · Smith</span>
                          {' → '}
                          <span className="font-semibold">{p1Name}</span>
                        </div>
                        {vna.hasPort2 && (
                          <div>
                            <span className="font-mono font-bold text-sky-400">S₂₁</span>
                            {' → '}
                            <span className="font-semibold">
                              P1 → {p2Name}
                            </span>
                          </div>
                        )}
                      </div>
                      {probes.length > 0 && (
                        <div className="pt-1 border-t border-current/10 flex items-center justify-between gap-1.5 flex-wrap">
                          <span className="opacity-75 truncate max-w-[185px]" title={probes.map((p) => p.name).join(', ')}>
                            {lang === 'tr'
                              ? `⊕ Problar (${probes.length}): ${probes.map((p) => p.name).join(', ')}`
                              : `⊕ Probes (${probes.length}): ${probes.map((p) => p.name).join(', ')}`}
                          </span>
                          {onOpenScopeTab && (
                            <button
                              type="button"
                              onClick={onOpenScopeTab}
                              className="text-[10px] font-bold text-teal-400 hover:text-teal-300 underline cursor-pointer shrink-0"
                            >
                              {lang === 'tr' ? 'Prob Sekmesinde Gör →' : 'View in Scope Tab →'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Clean Multi-Port Role Explainer (when circuit has 2, 3, or 4+ ports!) */}
                {ports.length >= 2 && (() => {
                  const activeTxCount = ports.filter((p) => p.active).length;
                  const rxCount = ports.length - activeTxCount;
                  const roleSummary =
                    activeTxCount >= 2
                      ? lang === 'tr'
                        ? `${activeTxCount} eşzamanlı verici (Faz Dizisi): Tüm kırmızı portlar birlikte dalga yayar; faz farkı ışın yönünü çevirir.`
                        : `${activeTxCount} synchronized transmitters (Phased Array): All red ports radiate together; phase shifts steer the beam.`
                      : rxCount >= 2
                      ? lang === 'tr'
                        ? `Güç Bölücü (${ports.length} port): P1'den giren enerji P2 ve diğer mavi çıkışlar arasında paylaşılır (2 kolda ideal ≈ %50 / −3 dB).`
                        : `Power Splitter (${ports.length} ports): Energy entering P1 splits across P2 and other blue outputs (ideal 2-way ≈ 50% / −3 dB each).`
                      : lang === 'tr'
                      ? '2-Portlu Devre: Kırmızı P1 sinyali gönderir, Mavi P2 karşı uca ulaşan (veya sızan) enerjiyi ölçer.'
                      : '2-Port Network: Red P1 launches the signal; Blue P2 measures energy arriving (or coupling) at the other port.';
                  return (
                    <div
                      className={`p-2 rounded border text-[10px] space-y-1 ${
                        isLight ? 'bg-white/80 border-slate-200 text-slate-700' : 'bg-slate-950/60 border-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="font-bold text-[10px] opacity-85">
                        {lang === 'tr' ? `Bu Devredeki Portlar (${ports.length}):` : `Ports in This Circuit (${ports.length}):`}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {ports.slice(0, 4).map((p, i) => (
                          <span
                            key={p.id}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[9.5px] border ${
                              p.active
                                ? 'bg-rose-500/15 border-rose-500/35 text-rose-400'
                                : 'bg-sky-500/15 border-sky-500/35 text-sky-400'
                            }`}
                          >
                            <span>{p.active ? '●' : '○'}</span>
                            <span>
                              P{p.portNumber || i + 1}: {p.active ? (lang === 'tr' ? 'Kaynak' : 'TX') : (lang === 'tr' ? 'Alıcı' : 'RX')}
                            </span>
                          </span>
                        ))}
                      </div>
                      <div className="leading-snug opacity-80">{roleSummary}</div>
                    </div>
                  );
                })()}

                {/* 1-Click Jump to "Why Is This Shaped Like This & Where Do Ports Go?" */}
                {onOpenLabTab && !pcbMeta && (
                  <button
                    type="button"
                    onClick={onOpenLabTab}
                    className={`w-full py-1.5 px-2 rounded border text-[10.5px] font-bold flex items-center justify-between cursor-pointer transition ${
                      isLight
                        ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                        : 'bg-amber-950/35 hover:bg-amber-950/60 border-amber-700/60 text-amber-300'
                    }`}
                  >
                    <span>
                      {lang === 'tr'
                        ? '💡 Bu şekil, port ve prob neden böyle?'
                        : '💡 Why this shape, port & probe layout?'}
                    </span>
                    <span className="shrink-0">{lang === 'tr' ? 'Anatomi →' : 'Guide →'}</span>
                  </button>
                )}

                {/* Expandable 30-Second Beginner Glossary */}
                <button
                  type="button"
                  onClick={() => setShowGlossary((v) => !v)}
                  className="w-full pt-1.5 border-t border-current/10 flex items-center justify-between text-[10.5px] font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  <span className="flex items-center gap-1">
                    <BookOpen className="w-3 h-3" />
                    {lang === 'tr'
                      ? 'Sıfırdan 30 Saniyede: VSWR, S₁₁, S₂₁ Nedir?'
                      : '30-Second Guide: What Are VSWR, S₁₁, S₂₁?'}
                  </span>
                  {showGlossary ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>

                {showGlossary && (
                  <div
                    className={`p-2 rounded border text-[10.5px] leading-relaxed space-y-1.5 ${
                      isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-slate-950/85 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div>
                      <strong className="text-amber-400">VSWR</strong>{' '}
                      {lang === 'tr'
                        ? '(Yankı Ölçer): Su borusundaki geri tepme gibidir. 1.0 mükemmeldir (hiç yankı yok). 2.0 altı iyi sayılır; 10+ demek enerji içeri giremiyor demektir.'
                        : '(Echo Meter): Like water bouncing back in a blocked pipe. 1.0 = perfect (zero bounce), under 2.0 = good, 10+ = blocked/shorted.'}
                    </div>
                    <div>
                      <strong className="text-sky-400">S₁₁ (dB)</strong>{' '}
                      {lang === 'tr'
                        ? '(Geri Dönüş): VSWR\'nin dB cinsidir. -10 dB altı = gücün %90\'ı ileri gidiyor (iyi). 0 dB = tamamı geri sekiyor.'
                        : '(Return Loss): Same echo in dB. Below -10 dB = >90% power delivered (good). 0 dB = 100% bounced back.'}
                    </div>
                    <div>
                      <strong className="text-emerald-400">S₂₁ (dB)</strong>{' '}
                      {lang === 'tr'
                        ? '(P1 → P2 Geçişi): Kablo/filtrede 0 dB\'ye yakın (tam geçiş), yan hatta parazitte (crosstalk) ise -30 dB altı (sessiz) istenir.'
                        : '(P1 → P2 Transfer): Near 0 dB means full signal passes through; below -30 dB means strong isolation (low crosstalk).'}
                    </div>
                    <div>
                      <strong className="text-teal-400">Smith Chart</strong>{' '}
                      {lang === 'tr'
                        ? '(Hedef Tahtası): Turuncu nokta yeşil çemberin içine (tam ortaya = 50 Ω) ne kadar yakınsa, anten/devre o kadar verimlidir.'
                        : '(Bullseye): The closer the orange dot sits to the 50 Ω green center ring, the cleaner the impedance match.'}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* KPI Summary Badges */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase tracking-wider opacity-65 flex items-center gap-1">
                <span>{lang === 'tr' ? 'En İyi Rezonans' : 'Resonance f₀'}</span>
                <InfoTip
                  theme={theme}
                  title={lang === 'tr' ? 'Rezonans Frekansı (f₀)' : 'Resonance Frequency (f₀)'}
                  text={
                    lang === 'tr'
                      ? 'Antenin veya RF devresinin en verimli çalıştığı (enerjiyi en az geri yansıttığı) frekanstır.'
                      : 'Frequency where the antenna or RF circuit matches 50 Ω best (minimum reflected power).'
                  }
                />
              </div>
              <div className="font-mono text-sm font-bold text-sky-500">
                {vna.resonantFreqGHz ? `${vna.resonantFreqGHz.toFixed(3)} GHz` : '—'}
              </div>
            </div>
            <div className={`p-2 rounded border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'}`}>
              <div className="text-[10px] uppercase tracking-wider opacity-65 flex items-center gap-1">
                <span>{lang === 'tr' ? 'Min S₁₁ / Bant' : 'Min S₁₁ / -10dB BW'}</span>
                <InfoTip
                  theme={theme}
                  title={lang === 'tr' ? 'S₁₁ (Geri Yansıma) Nedir?' : 'What is S₁₁ (Return Loss)?'}
                  text={
                    lang === 'tr'
                      ? 'P1 portundan gönderilen enerjinin ne kadarının geri döndüğünü gösterir. -10 dB altı iyi uyum (%90+ güç aktarımı), -20 dB altı mükemmel uyum demektir.'
                      : 'How much energy launched at P1 reflects back. Below -10 dB means good impedance match (>90% power delivered); below -20 dB is excellent.'
                  }
                />
              </div>
              <div className="font-mono text-sm font-bold text-emerald-500">
                {vna.minS11Db.toFixed(1)} dB{' '}
                <span className="text-[10.5px] font-normal opacity-80">
                  ({vna.bw10DbMHz > 0 ? `${vna.bw10DbMHz.toFixed(0)} MHz` : '—'})
                </span>
              </div>
            </div>
          </div>

          {/* Plot Mode Switcher */}
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded border border-slate-500/30 overflow-hidden text-[10.5px] font-mono">
              {(['mag', 'vswr', 'phase'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlotMode(m)}
                  className={`px-2 py-1 font-semibold cursor-pointer transition ${
                    plotMode === m
                      ? 'bg-sky-600 text-white'
                      : isLight
                      ? 'bg-white text-slate-600 hover:bg-slate-100'
                      : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m === 'mag' ? 'dB' : m === 'vswr' ? 'VSWR' : 'Phase'}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono opacity-65">
              {vna.source === 'fdtd3d' ? '3D FDTD' : '2D CPML'} · {vna.elapsedMs} ms
            </span>
          </div>

          {/* Interactive S11 / S21 Plot */}
          <div
            className={`rounded-lg border p-1.5 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-slate-800'
            }`}
          >
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-auto cursor-crosshair"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * W;
                const frac = Math.max(0, Math.min(1, (relX - padL) / (W - padL - padR)));
                setHoverIdx(Math.round(frac * (vna.freqsGHz.length - 1)));
              }}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => {
                if (vna.freqsGHz[activeIdx]) {
                  onSelectFreq(Number(vna.freqsGHz[activeIdx].toFixed(2)));
                }
              }}
            >
              {/* Grid lines */}
              {plotMode === 'mag' &&
                [0, -10, -20, -30, -40].map((db) => {
                  const y = mapYMag(db);
                  return (
                    <g key={db}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={W - padR}
                        y2={y}
                        stroke={db === -10 ? '#f59e0b' : isLight ? '#e2e8f0' : '#1e293b'}
                        strokeDasharray={db === -10 ? '3,3' : undefined}
                      />
                      <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="monospace">
                        {db}
                      </text>
                    </g>
                  );
                })}

              {plotMode === 'vswr' &&
                [1, 2, 4, 6, 8, 10].map((v) => {
                  const y = mapYVswr(v);
                  return (
                    <g key={v}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={W - padR}
                        y2={y}
                        stroke={v === 2 ? '#10b981' : isLight ? '#e2e8f0' : '#1e293b'}
                        strokeDasharray={v === 2 ? '3,3' : undefined}
                      />
                      <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="monospace">
                        {v}:1
                      </text>
                    </g>
                  );
                })}

              {plotMode === 'phase' &&
                [-180, -90, 0, 90, 180].map((deg) => {
                  const y = mapYPhase(deg);
                  return (
                    <g key={deg}>
                      <line x1={padL} y1={y} x2={W - padR} y2={y} stroke={isLight ? '#e2e8f0' : '#1e293b'} />
                      <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b" fontFamily="monospace">
                        {deg}°
                      </text>
                    </g>
                  );
                })}

              {/* S11 Curve */}
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2"
                points={vna.freqsGHz
                  .map((f, i) => {
                    const x = mapX(f, vna.freqsGHz[0], vna.freqsGHz[vna.freqsGHz.length - 1]);
                    const y =
                      plotMode === 'mag'
                        ? mapYMag(vna.s11Db[i])
                        : plotMode === 'vswr'
                        ? mapYVswr(vna.vswr[i])
                        : mapYPhase(vna.s11PhaseDeg[i]);
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(' ')}
              />

              {/* S21 Curve (if Port 2 exists) */}
              {vna.hasPort2 && plotMode !== 'vswr' && (
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2"
                  points={vna.freqsGHz
                    .map((f, i) => {
                      const x = mapX(f, vna.freqsGHz[0], vna.freqsGHz[vna.freqsGHz.length - 1]);
                      const y = plotMode === 'mag' ? mapYMag(vna.s21Db[i]) : mapYPhase(vna.s21PhaseDeg[i]);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              )}

              {/* Active Frequency Marker */}
              {(() => {
                const f = vna.freqsGHz[activeIdx];
                const x = mapX(f, vna.freqsGHz[0], vna.freqsGHz[vna.freqsGHz.length - 1]);
                const y11 =
                  plotMode === 'mag'
                    ? mapYMag(vna.s11Db[activeIdx])
                    : plotMode === 'vswr'
                    ? mapYVswr(vna.vswr[activeIdx])
                    : mapYPhase(vna.s11PhaseDeg[activeIdx]);
                return (
                  <g>
                    <line x1={x} y1={padT} x2={x} y2={H - padB} stroke="#f59e0b" strokeDasharray="2,2" strokeWidth="1" />
                    <circle cx={x} cy={y11} r="3.5" fill="#f59e0b" stroke="#0f172a" strokeWidth="1" />
                  </g>
                );
              })()}

              {/* X-Axis labels */}
              <text x={padL} y={H - 8} fontSize="9.5" fill="#64748b" fontFamily="monospace">
                {vna.freqsGHz[0].toFixed(2)} GHz
              </text>
              <text x={(padL + W - padR) * 0.5} y={H - 8} textAnchor="middle" fontSize="9.5" fill="#94a3b8" fontFamily="monospace">
                {lang === 'tr' ? 'Tıkla → Frekans Seç' : 'Click to Tune f₀'}
              </text>
              <text x={W - padR} y={H - 8} textAnchor="end" fontSize="9.5" fill="#64748b" fontFamily="monospace">
                {vna.freqsGHz[vna.freqsGHz.length - 1].toFixed(2)} GHz
              </text>
            </svg>

            {/* Cursor Readout Strip */}
            <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 pt-1 border-t border-slate-500/20 font-mono text-[10.5px]">
              <span className="text-amber-500 font-bold">{vna.freqsGHz[activeIdx].toFixed(3)} GHz</span>
              <span className="text-sky-500 font-semibold">S₁₁={vna.s11Db[activeIdx].toFixed(1)} dB</span>
              {vna.hasPort2 && (
                <span className="text-emerald-500 font-semibold">S₂₁={vna.s21Db[activeIdx].toFixed(1)} dB</span>
              )}
              <span className="flex items-center gap-0.5">
                VSWR={vna.vswr[activeIdx].toFixed(2)}
                <InfoTip
                  theme={theme}
                  title={lang === 'tr' ? 'S₁₁, S₂₁ ve VSWR Nasıl Okunur?' : 'How to Read S₁₁, S₂₁ & VSWR'}
                  text={
                    lang === 'tr'
                      ? 'S₁₁: P1 portundan geri yansıyan güç (daha eksi = daha iyi). S₂₁: P1\'den P2\'ye geçen güç (filtrede/hatta 0 dB\'ye yakın, kuplaj/parazitte çok eksi istenir). VSWR = 1.0 mükemmel uyum demektir.'
                      : 'S₁₁: Reflected power at P1 (more negative = better match). S₂₁: Power transmitted from P1 to P2 (near 0 dB for thru, very negative for isolation). VSWR = 1.0 is a perfect match.'
                  }
                />
              </span>
            </div>
          </div>

          {/* Interactive Smith Chart */}
          <div
            className={`rounded-lg border p-2 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-[11px] uppercase tracking-wider opacity-80 flex items-center gap-1">
                Smith Chart @ P1 (Z₀ = {vna.z0} Ω)
                <InfoTip
                  theme={theme}
                  title={lang === 'tr' ? 'Smith Abağı (Empedans Haritası)' : 'Smith Chart (Impedance Map)'}
                  text={
                    lang === 'tr'
                      ? 'P1 portunun gördüğü kompleks empedansı (R + jX) gösterir. Eğri tam ortadaki 50 Ω merkezine ne kadar yakınsa, güç kayıpsız aktarılır.'
                      : 'Maps the complex input impedance (R + jX) seen at P1. The closer the curve passes to the 50 Ω center bullseye, the cleaner the impedance match.'
                  }
                />
              </span>
              <span className="font-mono text-[10.5px] text-sky-500">
                Z = {vna.zInRe[activeIdx].toFixed(1)}
                {vna.zInIm[activeIdx] >= 0 ? '+' : '−'}j{Math.abs(vna.zInIm[activeIdx]).toFixed(1)} Ω
              </span>
            </div>
            <svg viewBox="0 0 210 200" className="w-full max-w-[230px] mx-auto block">
              <defs>
                <clipPath id="smithClip">
                  <circle cx={smCx} cy={smCy} r={smR} />
                </clipPath>
              </defs>

              {/* Outer |Gamma|=1 circle */}
              <circle
                cx={smCx}
                cy={smCy}
                r={smR}
                fill={isLight ? '#f8fafc' : '#0b1120'}
                stroke={isLight ? '#94a3b8' : '#475569'}
                strokeWidth="1.2"
              />

              {/* Constant Resistance circles r = 0.2, 0.5, 1, 2, 5 */}
              <g clipPath="url(#smithClip)">
                {[0.2, 0.5, 1, 2, 5].map((r) => {
                  const rad = smR / (1 + r);
                  const cx = smCx + (r / (1 + r)) * smR;
                  return (
                    <circle
                      key={`r-${r}`}
                      cx={cx}
                      cy={smCy}
                      r={rad}
                      fill="none"
                      stroke={r === 1 ? '#f59e0b' : isLight ? '#cbd5e1' : '#1e293b'}
                      strokeWidth={r === 1 ? '1' : '0.8'}
                      strokeOpacity={r === 1 ? 0.65 : 1}
                    />
                  );
                })}

                {/* Constant Reactance arcs x = ±0.5, ±1, ±2 */}
                {[0.5, 1, 2, -0.5, -1, -2].map((x) => {
                  const rad = smR / Math.abs(x);
                  const cy = smCy - (smR / x);
                  return (
                    <circle
                      key={`x-${x}`}
                      cx={smCx + smR}
                      cy={cy}
                      r={rad}
                      fill="none"
                      stroke={isLight ? '#cbd5e1' : '#1e293b'}
                      strokeWidth="0.75"
                    />
                  );
                })}

                {/* Real axis */}
                <line x1={smCx - smR} y1={smCy} x2={smCx + smR} y2={smCy} stroke={isLight ? '#94a3b8' : '#334155'} strokeWidth="0.9" />

                {/* VSWR 2:1 Target Circle (|Gamma| = 1/3) */}
                <circle
                  cx={smCx}
                  cy={smCy}
                  r={smR / 3}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="0.9"
                  strokeDasharray="3,3"
                  strokeOpacity="0.7"
                />

                {/* S11 Gamma Trajectory */}
                <polyline
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="1.8"
                  points={vna.s11Re
                    .map((re, i) => {
                      const px = smCx + re * smR;
                      const py = smCy - vna.s11Im[i] * smR;
                      return `${px.toFixed(1)},${py.toFixed(1)}`;
                    })
                    .join(' ')}
                />

                {/* Active Frequency Dot */}
                <circle
                  cx={smCx + vna.s11Re[activeIdx] * smR}
                  cy={smCy - vna.s11Im[activeIdx] * smR}
                  r="4"
                  fill="#f59e0b"
                  stroke="#0f172a"
                  strokeWidth="1.2"
                />
              </g>

              {/* Center 50 Ohm cross */}
              <circle cx={smCx} cy={smCy} r="2" fill="#10b981" />
              <text x={smCx - smR - 4} y={smCy + 3} textAnchor="end" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                0
              </text>
              <text x={smCx + smR + 4} y={smCy + 3} fontSize="8.5" fill="#64748b" fontFamily="monospace">
                ∞
              </text>
              <text x={smCx} y={smCy - smR - 4} textAnchor="middle" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                +jX (Ind)
              </text>
              <text x={smCx} y={smCy + smR + 11} textAnchor="middle" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                −jX (Cap)
              </text>
            </svg>
            <p className="text-[10px] opacity-75 text-center mt-1 leading-snug">
              {lang === 'tr'
                ? '🎯 Hedef tahtası: Turuncu nokta yeşil çembere (50 Ω merkez) ne kadar yakınsa uyum o kadar iyidir.'
                : '🎯 Bullseye: Closer the orange dot is to the green 50 Ω center ring, the better the match.'}
            </p>
          </div>
        </>
      )}
    </div>
  );
};
