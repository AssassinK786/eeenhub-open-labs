/**
 * ============================================================================
 * CLAUDE E. SHANNON (1937) — HISTORICAL STORY & LIVE SWITCHING ALGEBRA CARD
 * ============================================================================
 * Explains why Shannon Switch View carries Claude Shannon's name (his seminal
 * 1937 MIT Master's Thesis uniting Boolean algebra with electrical switches)
 * and automatically analyzes the user's currently drawn CMOS layout to derive
 * its live switching network truth table & Boolean expression.
 * ============================================================================
 */

import React, { useMemo } from 'react';
import { BookOpen, Cpu, Sparkles, ToggleRight, X } from 'lucide-react';
import { ExtractedMosfet, Language } from '../types/vlsi';

export interface ShannonStoryModalProps {
  lang: Language;
  cellName: string;
  mosfets: ExtractedMosfet[];
  inputNets: string[];
  outputNets: string[];
  activeInputs: Record<string, boolean>;
  onApplyInputVector?: (vec: Record<string, boolean>) => void;
  onClose: () => void;
}

type LogicBit = '0' | '1' | 'X' | 'Z';

/**
 * Pure 1937 ideal-switch network evaluator over the extracted CMOS MOSFET graph:
 *   - PMOS conducts (closed switch) when gate == 0
 *   - NMOS conducts (closed switch) when gate == 1
 * Iterates relaxation to handle multi-stage cascades (buffers, XOR, AOI, etc.).
 */
function evaluateSwitchNetwork(
  mosfets: ExtractedMosfet[],
  inputs: Record<string, boolean>,
  outputNets: string[]
): Record<string, LogicBit> {
  const isVdd = (n: string) => /^(VDD|VCC|AVDD|DVDD)$/i.test(n.trim());
  const isGnd = (n: string) => /^(GND|VSS|0|AGND|DGND)$/i.test(n.trim());

  const nodeState = new Map<string, LogicBit>();
  for (const [k, v] of Object.entries(inputs)) {
    nodeState.set(k, v ? '1' : '0');
  }
  for (const m of mosfets) {
    for (const n of [m.gateNet, m.sourceNet, m.drainNet]) {
      if (isVdd(n)) nodeState.set(n, '1');
      else if (isGnd(n)) nodeState.set(n, '0');
    }
  }

  // Up to 5 stage relaxations (handles multi-stage CMOS cascades cleanly)
  for (let pass = 0; pass < 5; pass++) {
    const adj = new Map<string, string[]>();
    const link = (a: string, b: string) => {
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      adj.get(a)!.push(b);
      adj.get(b)!.push(a);
    };

    for (const m of mosfets) {
      const g = nodeState.get(m.gateNet);
      const closed = (m.type === 'pmos' && g === '0') || (m.type === 'nmos' && g === '1');
      if (closed) {
        link(m.sourceNet, m.drainNet);
      }
    }

    // BFS reachability from all strong '1' sources (VDD or HIGH inputs) and '0' sources (GND or LOW inputs)
    const reach1 = new Set<string>();
    const reach0 = new Set<string>();
    const q1: string[] = [];
    const q0: string[] = [];

    for (const [n, st] of nodeState.entries()) {
      const isDriver = isVdd(n) || isGnd(n) || Object.prototype.hasOwnProperty.call(inputs, n);
      if (!isDriver) continue;
      if (st === '1') {
        reach1.add(n);
        q1.push(n);
      } else if (st === '0') {
        reach0.add(n);
        q0.push(n);
      }
    }

    while (q1.length > 0) {
      const cur = q1.shift()!;
      for (const nb of adj.get(cur) || []) {
        if (!reach1.has(nb)) {
          reach1.add(nb);
          q1.push(nb);
        }
      }
    }
    while (q0.length > 0) {
      const cur = q0.shift()!;
      for (const nb of adj.get(cur) || []) {
        if (!reach0.has(nb)) {
          reach0.add(nb);
          q0.push(nb);
        }
      }
    }

    let changed = false;
    const allNodes = new Set<string>();
    for (const m of mosfets) {
      allNodes.add(m.gateNet);
      allNodes.add(m.sourceNet);
      allNodes.add(m.drainNet);
    }
    for (const n of allNodes) {
      if (isVdd(n) || isGnd(n) || Object.prototype.hasOwnProperty.call(inputs, n)) continue;
      const r1 = reach1.has(n);
      const r0 = reach0.has(n);
      const next: LogicBit = r1 && r0 ? 'X' : r1 ? '1' : r0 ? '0' : 'Z';
      if (nodeState.get(n) !== next) {
        nodeState.set(n, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const out: Record<string, LogicBit> = {};
  for (const on of outputNets) {
    out[on] = nodeState.get(on) ?? 'Z';
  }
  return out;
}

/** Synthesizes a clean readable Boolean switching formula from a truth-table column */
function deriveBooleanFormula(inNames: string[], rows: Array<{ bits: boolean[]; out: LogicBit }>): string {
  if (inNames.length === 0 || rows.length === 0) return '—';
  if (rows.some((r) => r.out === 'X' || r.out === 'Z')) {
    return rows.some((r) => r.out === 'X') ? 'Contention (X)' : 'High-Z / Analog';
  }
  const ones = rows.filter((r) => r.out === '1');
  if (ones.length === 0) return '0';
  if (ones.length === rows.length) return '1';

  // Recognize canonical 1-input & 2-input textbook Boolean gates for instant clarity!
  if (inNames.length === 1) {
    const [a] = inNames;
    if (rows[0].out === '1' && rows[1].out === '0') return `¬${a}  (NOT)`;
    if (rows[0].out === '0' && rows[1].out === '1') return `${a}  (BUF)`;
  }
  if (inNames.length === 2) {
    const [a, b] = inNames;
    const pat = rows.map((r) => r.out).join('');
    if (pat === '1110') return `¬(${a} · ${b})  (NAND)`;
    if (pat === '1000') return `¬(${a} + ${b})  (NOR)`;
    if (pat === '0001') return `${a} · ${b}  (AND)`;
    if (pat === '0111') return `${a} + ${b}  (OR)`;
    if (pat === '0110') return `${a} ⊕ ${b}  (XOR)`;
    if (pat === '1001') return `¬(${a} ⊕ ${b})  (XNOR)`;
  }

  // General Sum-of-Products (Minterms)
  return ones
    .slice(0, 6)
    .map((r) => r.bits.map((b, i) => (b ? inNames[i] : `¬${inNames[i]}`)).join('·'))
    .join(' + ') + (ones.length > 6 ? ' + …' : '');
}

export const ShannonStoryModal: React.FC<ShannonStoryModalProps> = ({
  lang,
  cellName,
  mosfets,
  inputNets,
  outputNets,
  activeInputs,
  onApplyInputVector,
  onClose,
}) => {
  const cappedInputs = useMemo(() => inputNets.slice(0, 4), [inputNets]);
  const primaryOut = outputNets[0] ?? null;

  const truthAnalysis = useMemo(() => {
    if (cappedInputs.length === 0 || !primaryOut || mosfets.length === 0) {
      return { rows: [], formula: null as string | null };
    }
    const count = 1 << cappedInputs.length;
    const rows: Array<{ bits: boolean[]; vec: Record<string, boolean>; out: LogicBit }> = [];
    for (let mask = 0; mask < count; mask++) {
      const bits: boolean[] = [];
      const vec: Record<string, boolean> = {};
      for (let i = 0; i < cappedInputs.length; i++) {
        const bit = Boolean((mask >> (cappedInputs.length - 1 - i)) & 1);
        bits.push(bit);
        vec[cappedInputs[i]] = bit;
      }
      const res = evaluateSwitchNetwork(mosfets, vec, [primaryOut]);
      rows.push({ bits, vec, out: res[primaryOut] ?? 'Z' });
    }
    const formula = deriveBooleanFormula(cappedInputs, rows);
    return { rows, formula };
  }, [cappedInputs, primaryOut, mosfets]);

  const pmosList = useMemo(() => mosfets.filter((m) => m.type === 'pmos'), [mosfets]);
  const nmosList = useMemo(() => mosfets.filter((m) => m.type === 'nmos'), [mosfets]);

  return (
    <div
      data-testid="shannon-story-modal"
      className="fixed inset-0 z-[92] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] overflow-y-auto rounded-2xl bg-slate-900 border border-amber-400/45 shadow-[0_24px_64px_rgba(0,0,0,0.72),0_0_32px_rgba(251,191,36,0.14)] text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — Vintage 1937 MIT Thesis Meets Modern CMOS */}
        <div className="px-5 py-4 border-b border-slate-800 bg-gradient-to-r from-amber-950/55 via-slate-900 to-emerald-950/35 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-emerald-500 text-slate-950 flex items-center justify-center shadow-lg shrink-0 mt-0.5">
              <ToggleRight className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-amber-300 tracking-tight">
                  {lang === 'en'
                    ? 'Claude E. Shannon & The 1937 Switching Revolution'
                    : 'Claude E. Shannon ve 1937 Anahtarlama Devrimi'}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/45 text-[10px] font-mono font-bold text-amber-200">
                  MIT · 1937
                </span>
              </div>
              <p className="text-xs text-slate-300 italic mt-0.5">
                “A Symbolic Analysis of Relay and Switching Circuits” — Claude E. Shannon (age 21)
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="shannon-story-close-btn"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs leading-relaxed">
          {/* 1. Why it's called Shannon Switch View */}
          <div className="p-3.5 rounded-xl bg-slate-950/75 border border-amber-500/25 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <BookOpen className="w-3.5 h-3.5" />
              <span>
                {lang === 'en'
                  ? 'Why Is This Called “Shannon Switch View”?'
                  : 'Neden “Shannon Anahtar Görünümü” Deniyor?'}
              </span>
            </div>
            <p className="text-slate-200">
              {lang === 'en'
                ? 'In 1937, 21-year-old MIT master’s student Claude E. Shannon proved something world-changing: any electrical circuit made of simple OPEN / CLOSED switches obeys George Boole’s 1854 symbolic logic (series switches = AND, parallel switches = OR, inverted relay = NOT). Often called “the most important master’s thesis of the 20th century,” it laid the mathematical foundation for every digital computer, smartphone, and microchip on Earth.'
                : '1937’de henüz 21 yaşındaki MIT yüksek lisans öğrencisi Claude E. Shannon, dijital çağı başlatan o büyük fikri kanıtladı: basit AÇIK / KAPALI elektrik anahtarlarından oluşan her devre, George Boole’un 1854 cebirine birebir uyar (seri anahtar = VE, paralel anahtar = VEYA, ters röle = DEĞİL). “20. yüzyılın en önemli yüksek lisans tezi” olarak anılan bu çalışma, bugün kullandığımız her bilgisayar ve mikroçipin temelini attı.'}
            </p>
            <p className="text-slate-300">
              {lang === 'en'
                ? 'In CMOS VLSI, every microscopic transistor is literally Shannon’s 1937 relay shrunk to nanometers — switching billions of times per second with zero moving parts:'
                : 'CMOS mikroelektronikte çizdiğiniz her mikroskobik transistör, aslında Shannon’ın 1937 rölesinin nanometre ölçeğine küçültülmüş, hareketli parçası olmayan silikon halidir:'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/35">
                <div className="font-mono font-bold text-amber-300">PMOS ○ (Pull-Up → VDD)</div>
                <div className="text-[11px] text-slate-300 mt-0.5">
                  {lang === 'en'
                    ? 'Active-LOW switch: Gate = 0 closes the relay and shorts output to HIGH (1).'
                    : 'Aktif-DÜŞÜK anahtar: Kapı = 0 iken kapanır ve çıkışı VDD (1) hattına kısa devre eder.'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-400/35">
                <div className="font-mono font-bold text-emerald-300">NMOS ● (Pull-Down → GND)</div>
                <div className="text-[11px] text-slate-300 mt-0.5">
                  {lang === 'en'
                    ? 'Active-HIGH switch: Gate = 1 closes the relay and shorts output to LOW (0).'
                    : 'Aktif-YÜKSEK anahtar: Kapı = 1 iken kapanır ve çıkışı GND (0) hattına kısa devre eder.'}
                </div>
              </div>
            </div>
          </div>

          {/* 2. Live Auto-Derived Shannon Algebra of the User's Current Circuit! */}
          <div className="p-3.5 rounded-xl bg-slate-950/85 border border-cyan-500/30 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {lang === 'en'
                    ? `Live Shannon Switching Analysis — ${cellName}`
                    : `Canlı Shannon Anahtarlama Analizi — ${cellName}`}
                </span>
              </div>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                {pmosList.length} PMOS · {nmosList.length} NMOS
              </span>
            </div>

            {primaryOut && truthAnalysis.formula ? (
              <>
                {/* Synthesized Boolean Equation */}
                <div className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-950/70 to-indigo-950/50 border border-cyan-400/40 flex items-center justify-between gap-3 flex-wrap">
                  <div className="text-[10.5px] text-slate-400 uppercase font-mono">
                    {lang === 'en' ? 'Extracted Boolean Function' : 'Çıkarılan Boole Fonksiyonu'}
                  </div>
                  <div
                    data-testid="shannon-derived-formula"
                    className="font-mono text-sm font-extrabold text-amber-200 tracking-wide"
                  >
                    {primaryOut} = {truthAnalysis.formula}
                  </div>
                </div>

                {/* Clickable Live Truth Table */}
                <div className="space-y-1.5">
                  <div className="text-[10.5px] text-slate-400 flex items-center justify-between">
                    <span>
                      {lang === 'en'
                        ? 'Click any row to snap the live silicon switches to that state:'
                        : 'Herhangi bir satıra tıklayarak canlı silikon anahtarları o duruma geçirin:'}
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-800">
                    <table className="w-full font-mono text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-slate-900 text-slate-400 border-b border-slate-800">
                          {cappedInputs.map((n) => (
                            <th key={n} className="py-1.5 px-2.5 text-center">{n}</th>
                          ))}
                          <th className="py-1.5 px-2.5 text-center text-cyan-300 border-l border-slate-800">
                            {primaryOut}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {truthAnalysis.rows.map((r, idx) => {
                          const isCurrent = cappedInputs.every(
                            (n, i) => Boolean(activeInputs[n]) === r.bits[i]
                          );
                          return (
                            <tr
                              key={idx}
                              onClick={() => onApplyInputVector?.(r.vec)}
                              className={`border-b border-slate-800/60 transition ${
                                onApplyInputVector ? 'cursor-pointer' : ''
                              } ${
                                isCurrent
                                  ? 'bg-amber-500/20 text-white font-bold'
                                  : 'hover:bg-slate-800/60 text-slate-300'
                              }`}
                            >
                              {r.bits.map((b, bi) => (
                                <td key={bi} className="py-1.5 px-2.5 text-center">
                                  <span className={b ? 'text-amber-300' : 'text-sky-300'}>
                                    {b ? '1' : '0'}
                                  </span>
                                </td>
                              ))}
                              <td className="py-1.5 px-2.5 text-center border-l border-slate-800">
                                <span
                                  className={`px-2 py-0.5 rounded font-bold ${
                                    r.out === '1'
                                      ? 'bg-amber-400/20 text-amber-300'
                                      : r.out === '0'
                                      ? 'bg-sky-400/20 text-sky-300'
                                      : r.out === 'X'
                                      ? 'bg-rose-500/25 text-rose-300'
                                      : 'bg-slate-800 text-slate-400'
                                  }`}
                                >
                                  {r.out}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 text-slate-400 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>
                  {lang === 'en'
                    ? 'Add logic input/output labels (e.g. IN, OUT, VDD, GND) to automatically derive this circuit’s 1937 Shannon Boolean equation.'
                    : 'Bu devrenin 1937 Shannon Boole denklemini otomatik çıkarmak için giriş/çıkış etiketleri (örn. IN, OUT, VDD, GND) ekleyin.'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
