import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Cpu,
  AlertTriangle,
  Layers,
  MousePointerClick,
  Shield,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { Language, SubcircuitCell, TechFile } from '../types/vlsi';
import { LAYER_ORDER } from '../data/defaultTech';
import { extractLayout } from '../engine/extractor';
import {
  AnyPCellParams,
  generatePCell,
  PCellKind,
} from '../engine/pcellGenerator';

interface PCellModalProps {
  lang: Language;
  tech: TechFile;
  onStartPlacePCell: (cell: SubcircuitCell) => void;
  onSavePCellToLibrary: (cell: SubcircuitCell) => void;
  onClose: () => void;
}

export const PCellModal: React.FC<PCellModalProps> = ({
  lang,
  tech,
  onStartPlacePCell,
  onSavePCellToLibrary,
  onClose,
}) => {
  const [kind, setKind] = useState<PCellKind>('mosfet');

  // Shared MOSFET / Analog parameters
  const [mosType, setMosType] = useState<'nmos' | 'pmos'>('nmos');
  const [wPerFinger, setWPerFinger] = useState<number>(10);
  const [lLambda, setLLambda] = useState<number>(2);
  const [fingers, setFingers] = useState<number>(4);
  const [dummyGates, setDummyGates] = useState<boolean>(true);
  const [routeSdMetal, setRouteSdMetal] = useState<boolean>(true);
  const [guardRing, setGuardRing] = useState<boolean>(false);

  // Differential Pair parameters
  const [diffPattern, setDiffPattern] = useState<'abba' | 'quad_2d'>('abba');

  // Current Mirror parameters
  const [refFingers, setRefFingers] = useState<number>(1);
  const [outFingers, setOutFingers] = useState<number>(4);
  const [diodeConnected, setDiodeConnected] = useState<boolean>(true);

  // Guard Ring parameters
  const [tapType, setTapType] = useState<'ptap' | 'ntap'>('ptap');
  const [innerW, setInnerW] = useState<number>(24);
  const [innerH, setInnerH] = useState<number>(20);
  const [ringW, setRingW] = useState<number>(4);

  // MOM Cap parameters
  const [capFingers, setCapFingers] = useState<number>(10);
  const [capLen, setCapLen] = useState<number>(24);
  const [capMetals, setCapMetals] = useState<1 | 2 | 3>(2);

  // Poly Resistor parameters
  const [resStrips, setResStrips] = useState<number>(6);
  const [resLen, setResLen] = useState<number>(24);
  const [resWidth, setResWidth] = useState<number>(2);
  const [resDummies, setResDummies] = useState<boolean>(true);

  const [savedNotice, setSavedNotice] = useState<boolean>(false);

  const params: AnyPCellParams = useMemo(() => {
    switch (kind) {
      case 'mosfet':
        return {
          kind: 'mosfet',
          mosType,
          wPerFingerLambda: wPerFinger,
          lLambda,
          fingers,
          dummyGates,
          routeSdMetal,
          guardRing,
        };
      case 'diff_pair':
        return {
          kind: 'diff_pair',
          mosType,
          wPerFingerLambda: wPerFinger,
          lLambda,
          pattern: diffPattern,
          dummyGates,
          guardRing,
        };
      case 'current_mirror':
        return {
          kind: 'current_mirror',
          mosType,
          wPerFingerLambda: wPerFinger,
          lLambda,
          refFingers,
          outFingers,
          diodeConnected,
          dummyGates,
          guardRing,
        };
      case 'guard_ring':
        return {
          kind: 'guard_ring',
          tapType,
          innerWidthLambda: innerW,
          innerHeightLambda: innerH,
          ringWidthLambda: ringW,
        };
      case 'mom_cap':
        return {
          kind: 'mom_cap',
          fingers: capFingers,
          fingerLengthLambda: capLen,
          metalLevels: capMetals,
        };
      case 'poly_res':
        return {
          kind: 'poly_res',
          strips: resStrips,
          stripLengthLambda: resLen,
          stripWidthLambda: resWidth,
          dummyStrips: resDummies,
        };
    }
  }, [
    kind,
    mosType,
    wPerFinger,
    lLambda,
    fingers,
    dummyGates,
    routeSdMetal,
    guardRing,
    diffPattern,
    refFingers,
    outFingers,
    diodeConnected,
    tapType,
    innerW,
    innerH,
    ringW,
    capFingers,
    capLen,
    capMetals,
    resStrips,
    resLen,
    resWidth,
    resDummies,
  ]);

  const result = useMemo(() => generatePCell(params, tech), [params, tech]);

  // Run live DRC verification right inside the PCell generator!
  const previewExtraction = useMemo(
    () => extractLayout(result.cell.boxes, result.cell.labels, tech, lang),
    [result.cell.boxes, result.cell.labels, tech, lang]
  );

  const sortedBoxes = useMemo(() => {
    const order = new Map<string, number>(LAYER_ORDER.map((l, i) => [l, i]));
    return [...result.cell.boxes].sort(
      (a, b) => (order.get(a.layer) ?? 99) - (order.get(b.layer) ?? 99)
    );
  }, [result.cell.boxes]);

  const pad = 4;
  const vbW = Math.max(12, result.widthLambda + pad * 2);
  const vbH = Math.max(12, result.heightLambda + pad * 2);

  const kindTabs: Array<{ id: PCellKind; en: string; tr: string; tag: string }> = [
    { id: 'mosfet', en: 'Multi-Finger MOSFET', tr: 'Çok Parmaklı MOSFET', tag: 'NF + Dummy' },
    { id: 'diff_pair', en: 'Common-Centroid Diff Pair', tr: 'Common-Centroid Dif. Çift', tag: 'ABBA / Quad' },
    { id: 'current_mirror', en: 'Interdigitated Mirror', tr: 'İç İçe Akım Aynası', tag: 'M:N Match' },
    { id: 'guard_ring', en: 'Guard Ring', tr: 'Koruma Halkası', tag: 'P/N-Tap' },
    { id: 'mom_cap', en: 'MOM Finger Cap', tr: 'MOM Kapasitör', tag: 'M1–M3' },
    { id: 'poly_res', en: 'Poly Resistor', tr: 'Poly Direnç', tag: 'Serpentine' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-5xl max-h-[92dvh] sm:max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden text-xs text-slate-200 vlsi-safe-bottom">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-fuchsia-500 to-indigo-600 flex items-center justify-center shadow">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>
                  {lang === 'en'
                    ? 'Parametric Cell (PCell) & Analog Layout Generator'
                    : 'Parametrik Hücre (PCell) & Analog Layout Üretici'}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/40 font-mono">
                  {tech.name}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'en'
                  ? 'Generate DRC-clean multi-finger MOSFETs, common-centroid ABBA/Quad pairs, current mirrors, guard rings, MOM caps & precision poly resistors.'
                  : 'DRC-temiz çok parmaklı MOSFET, common-centroid ABBA/Quad diferansiyel çift, akım aynası, koruma halkası, MOM kapasitör ve serpantin direnç üretin.'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* PCell Kind Tabs */}
        <div className="px-4 py-2 bg-slate-950/70 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {kindTabs.map((t) => {
            const active = kind === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setKind(t.id)}
                className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                  active
                    ? 'bg-fuchsia-600/25 border-fuchsia-400 text-white shadow'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-100 hover:border-slate-700'
                }`}
              >
                <span>{lang === 'en' ? t.en : t.tr}</span>
                <span
                  className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded ${
                    active ? 'bg-fuchsia-500/30 text-fuchsia-200' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {t.tag}
                </span>
              </button>
            );
          })}
        </div>

        {/* Main Content: Left Controls + Right Live SVG Preview */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          {/* Left: Parameter Sliders & Toggles */}
          <div className="w-full md:w-80 bg-slate-900 border-r border-slate-800 p-4 overflow-y-auto space-y-3.5 shrink-0">
            <div className="font-bold uppercase tracking-wider text-[10px] text-sky-400 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'PCell Parameters' : 'PCell Parametreleri'}</span>
            </div>

            {(kind === 'mosfet' || kind === 'diff_pair' || kind === 'current_mirror') && (
              <>
                {/* NMOS / PMOS Toggle */}
                <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
                  <button
                    onClick={() => setMosType('nmos')}
                    className={`py-1.5 rounded-md font-bold text-xs transition ${
                      mosType === 'nmos'
                        ? 'bg-emerald-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    NMOS (P-Sub)
                  </button>
                  <button
                    onClick={() => setMosType('pmos')}
                    className={`py-1.5 rounded-md font-bold text-xs transition ${
                      mosType === 'pmos'
                        ? 'bg-amber-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    PMOS (N-Well)
                  </button>
                </div>

                {/* W per finger */}
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">
                      {lang === 'en' ? 'Finger Width (W_f)' : 'Parmak Genişliği (W_f)'}
                    </span>
                    <span className="font-mono text-sky-300 font-bold">
                      {wPerFinger}λ ({(wPerFinger * tech.lambdaUm).toFixed(2)}µm)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={40}
                    step={2}
                    value={wPerFinger}
                    onChange={(e) => setWPerFinger(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>

                {/* Channel Length L */}
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">
                      {lang === 'en' ? 'Channel Length (L)' : 'Kanal Uzunluğu (L)'}
                    </span>
                    <span className="font-mono text-amber-300 font-bold">
                      {lLambda}λ ({(lLambda * tech.lambdaUm).toFixed(2)}µm)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    step={1}
                    value={lLambda}
                    onChange={(e) => setLLambda(parseInt(e.target.value, 10))}
                    className="w-full accent-amber-500"
                  />
                </div>
              </>
            )}

            {kind === 'mosfet' && (
              <>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">
                      {lang === 'en' ? 'Number of Fingers (NF)' : 'Parmak Sayısı (NF)'}
                    </span>
                    <span className="font-mono text-fuchsia-300 font-bold">
                      {fingers} ({wPerFinger * fingers}λ total)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={1}
                    value={fingers}
                    onChange={(e) => setFingers(parseInt(e.target.value, 10))}
                    className="w-full accent-fuchsia-500"
                  />
                </div>

                <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={routeSdMetal}
                    onChange={(e) => setRouteSdMetal(e.target.checked)}
                    className="rounded accent-sky-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Auto-Route S/D Metal 1 Buses'
                      : 'S/D Metal 1 Baralarını Otomatik Bağla'}
                  </span>
                </label>
              </>
            )}

            {kind === 'diff_pair' && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-300 font-semibold">
                  {lang === 'en' ? 'Common-Centroid Pattern:' : 'Common-Centroid Deseni:'}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => setDiffPattern('abba')}
                    className={`py-2 px-2 rounded-lg border text-[11px] font-bold transition ${
                      diffPattern === 'abba'
                        ? 'bg-sky-600/30 border-sky-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    1D: A-B-B-A
                  </button>
                  <button
                    onClick={() => setDiffPattern('quad_2d')}
                    className={`py-2 px-2 rounded-lg border text-[11px] font-bold transition ${
                      diffPattern === 'quad_2d'
                        ? 'bg-sky-600/30 border-sky-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    2D Quad: AB/BA
                  </button>
                </div>
              </div>
            )}

            {kind === 'current_mirror' && (
              <>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">
                      {lang === 'en' ? 'Reference Fingers (M)' : 'Referans Parmak (M)'}
                    </span>
                    <span className="font-mono text-sky-300 font-bold">{refFingers}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={1}
                    value={refFingers}
                    onChange={(e) => setRefFingers(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">
                      {lang === 'en' ? 'Output Fingers (N)' : 'Çıkış Parmak (N)'}
                    </span>
                    <span className="font-mono text-emerald-300 font-bold">
                      {outFingers} ({(outFingers / refFingers).toFixed(2)}×)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={outFingers}
                    onChange={(e) => setOutFingers(parseInt(e.target.value, 10))}
                    className="w-full accent-emerald-500"
                  />
                </div>
                <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={diodeConnected}
                    onChange={(e) => setDiodeConnected(e.target.checked)}
                    className="rounded accent-emerald-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Diode-Connect Reference (Tie IREF → VBIAS)'
                      : 'Diyot Bağlı Referans (IREF → VBIAS)'}
                  </span>
                </label>
              </>
            )}

            {(kind === 'mosfet' || kind === 'diff_pair' || kind === 'current_mirror') && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={dummyGates}
                    onChange={(e) => setDummyGates(e.target.checked)}
                    className="rounded accent-fuchsia-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Add Flanking Dummy Gates (LOD/Etch Match)'
                      : 'Kenar Dummy Gate Ekle (Eşleştirme)'}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={guardRing}
                    onChange={(e) => setGuardRing(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span className="flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {lang === 'en'
                        ? `Enclose with ${mosType === 'pmos' ? 'N-Tap' : 'P-Tap'} Guard Ring`
                        : `${mosType === 'pmos' ? 'N-Tap' : 'P-Tap'} Koruma Halkası Ekle`}
                    </span>
                  </span>
                </label>
              </div>
            )}

            {kind === 'guard_ring' && (
              <>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
                  <button
                    onClick={() => setTapType('ptap')}
                    className={`py-1.5 rounded-md font-bold text-xs ${
                      tapType === 'ptap' ? 'bg-amber-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    P-Tap (GND)
                  </button>
                  <button
                    onClick={() => setTapType('ntap')}
                    className={`py-1.5 rounded-md font-bold text-xs ${
                      tapType === 'ntap' ? 'bg-lime-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    N-Tap (VDD)
                  </button>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Inner Width' : 'İç Genişlik'}</span>
                    <span className="font-mono text-sky-300">{innerW}λ</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={80}
                    step={2}
                    value={innerW}
                    onChange={(e) => setInnerW(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Inner Height' : 'İç Yükseklik'}</span>
                    <span className="font-mono text-sky-300">{innerH}λ</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={80}
                    step={2}
                    value={innerH}
                    onChange={(e) => setInnerH(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Ring Width' : 'Halka Kalınlığı'}</span>
                    <span className="font-mono text-amber-300">{ringW}λ</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={10}
                    step={1}
                    value={ringW}
                    onChange={(e) => setRingW(parseInt(e.target.value, 10))}
                    className="w-full accent-amber-500"
                  />
                </div>
              </>
            )}

            {kind === 'mom_cap' && (
              <>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Number of Fingers' : 'Parmak Sayısı'}</span>
                    <span className="font-mono text-sky-300">{capFingers}</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={20}
                    step={2}
                    value={capFingers}
                    onChange={(e) => setCapFingers(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Finger Length' : 'Parmak Uzunluğu'}</span>
                    <span className="font-mono text-sky-300">
                      {capLen}λ ({(capLen * tech.lambdaUm).toFixed(2)}µm)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={60}
                    step={2}
                    value={capLen}
                    onChange={(e) => setCapLen(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <div>
                  <div className="text-[11px] text-slate-300 mb-1">
                    {lang === 'en' ? 'Stacked Metal Levels:' : 'Yığılmış Metal Katmanları:'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([1, 2, 3] as const).map((lvl) => (
                      <button
                        key={lvl}
                        onClick={() => setCapMetals(lvl)}
                        className={`py-1.5 rounded-lg border font-mono text-xs font-bold ${
                          capMetals === lvl
                            ? 'bg-sky-600/30 border-sky-400 text-white'
                            : 'bg-slate-950 border-slate-800 text-slate-400'
                        }`}
                      >
                        M1{lvl > 1 ? `–M${lvl}` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {kind === 'poly_res' && (
              <>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Serpentine Strips' : 'Serpantin Şerit Sayısı'}</span>
                    <span className="font-mono text-sky-300">{resStrips}</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    step={1}
                    value={resStrips}
                    onChange={(e) => setResStrips(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Strip Length' : 'Şerit Uzunluğu'}</span>
                    <span className="font-mono text-sky-300">{resLen}λ</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={60}
                    step={2}
                    value={resLen}
                    onChange={(e) => setResLen(parseInt(e.target.value, 10))}
                    className="w-full accent-sky-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span>{lang === 'en' ? 'Strip Width' : 'Şerit Genişliği'}</span>
                    <span className="font-mono text-amber-300">{resWidth}λ</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    step={1}
                    value={resWidth}
                    onChange={(e) => setResWidth(parseInt(e.target.value, 10))}
                    className="w-full accent-amber-500"
                  />
                </div>
                <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={resDummies}
                    onChange={(e) => setResDummies(e.target.checked)}
                    className="rounded accent-fuchsia-500"
                  />
                  <span>
                    {lang === 'en'
                      ? 'Add Flanking Dummy Poly Strips'
                      : 'Kenar Dummy Poly Şeritleri Ekle'}
                  </span>
                </label>
              </>
            )}

            {/* Live PCell Summary Metrics */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {lang === 'en' ? 'Live Generated Specs' : 'Üretilen Hücre Özellikleri'}
              </div>
              {result.summaryBadges.map((sb) => (
                <div key={sb.label} className="flex justify-between text-[11px]">
                  <span className="text-slate-400">{sb.label}:</span>
                  <span className="font-mono font-bold text-slate-100">{sb.value}</span>
                </div>
              ))}
              <div className="flex justify-between text-[11px] pt-1 border-t border-slate-800">
                <span className="text-slate-400">
                  {lang === 'en' ? 'Footprint:' : 'Alan:'}
                </span>
                <span className="font-mono text-sky-300">
                  {result.widthLambda}×{result.heightLambda}λ ({result.widthUm}×{result.heightUm}µm)
                </span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">
                  {lang === 'en' ? 'Extracted MOSFETs:' : 'Özütlenen MOSFET:'}
                </span>
                <span className="font-mono text-emerald-300 font-bold">
                  {previewExtraction.mosfets.length}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Live Interactive Layout SVG Preview */}
          <div className="flex-1 bg-slate-950 flex flex-col min-w-0 relative p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-fuchsia-400" />
                <span className="font-mono font-bold text-white text-xs">
                  {result.cell.name}
                </span>
                <span className="text-[11px] text-slate-400">
                  ({result.cell.boxes.length} {lang === 'en' ? 'shapes' : 'kutu'})
                </span>
              </div>

              {/* Live DRC Verification Pill */}
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  previewExtraction.drcViolations.length === 0
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                {previewExtraction.drcViolations.length === 0 ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'DRC Clean (0 Violations)' : 'DRC Temiz (0 İhlal)'}</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      {previewExtraction.drcViolations.length}{' '}
                      {lang === 'en' ? 'DRC Note(s)' : 'DRC Uyarısı'}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex-1 rounded-xl border border-slate-800 bg-[#070b14] flex items-center justify-center overflow-hidden p-3">
              <svg
                viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
                className="w-full h-full max-h-[54vh]"
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Flip Y so +Y points upward like LayoutCanvas */}
                <g transform={`translate(0, ${result.heightLambda}) scale(1, -1)`}>
                  {sortedBoxes.map((b) => {
                    const lDef = tech.layers[b.layer];
                    return (
                      <rect
                        key={b.id}
                        x={b.x1}
                        y={b.y1}
                        width={b.x2 - b.x1}
                        height={b.y2 - b.y1}
                        fill={lDef.color}
                        fillOpacity={
                          b.layer === 'nwell'
                            ? 0.25
                            : b.layer === 'contact' || b.layer.startsWith('via')
                            ? 0.95
                            : 0.78
                        }
                        stroke={lDef.borderColor}
                        strokeWidth={0.22}
                      />
                    );
                  })}
                </g>

                {/* Labels (unflipped text) */}
                {result.cell.labels.map((l) => {
                  const sy = result.heightLambda - l.y;
                  return (
                    <g key={l.id} transform={`translate(${l.x}, ${sy})`}>
                      <circle r={0.85} fill="#ffffff" stroke="#0f172a" strokeWidth={0.3} />
                      <text
                        x={1.3}
                        y={0.8}
                        fontSize={Math.max(2.1, Math.min(3.8, vbW / 32))}
                        fontFamily="monospace"
                        fontWeight="bold"
                        fill="#f8fafc"
                        stroke="#020617"
                        strokeWidth={0.45}
                        paintOrder="stroke"
                      >
                        {l.text}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <Cpu className="w-4 h-4 text-fuchsia-400" />
            <span>
              {lang === 'en'
                ? 'Places as a movable, rotatable & flattenable subcircuit instance (H: Flip, R: Rotate, Shift+Click: Multi-place).'
                : 'Taşınabilir, döndürülebilir ve çözülebilir alt devre olarak yerleştirilir (H: Aynala, R: Döndür, Shift+Tık: Çoklu).'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onSavePCellToLibrary(result.cell);
                setSavedNotice(true);
                setTimeout(() => setSavedNotice(false), 1800);
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold flex items-center gap-1.5"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {savedNotice
                  ? lang === 'en'
                    ? 'Saved to Library!'
                    : 'Kütüphaneye Kaydedildi!'
                  : lang === 'en'
                  ? 'Save to Library'
                  : 'Kütüphaneye Kaydet'}
              </span>
            </button>

            <button
              onClick={() => {
                onStartPlacePCell(result.cell);
                onClose();
              }}
              className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white font-bold shadow flex items-center gap-1.5"
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>
                {lang === 'en' ? 'Place PCell on Layout' : 'PCell’i Tuvale Yerleştir'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
