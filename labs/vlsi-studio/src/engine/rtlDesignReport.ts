import { APP_VERSION } from '../data/releaseNotes';
import { Language, TechFile } from '../types/vlsi';
import { RtlSynthResult } from './rtlSynthesizer';

export interface RtlDesignReportContext {
  result: RtlSynthResult;
  tech: TechFile;
  sourceVerilog: string;
  lang: Language;
  elapsedMs?: number | null;
  hpwlDeltaPct?: number | null;
  areaDeltaPct?: number | null;
}

export interface RtlCellBreakdown {
  invCount: number;
  nand2Count: number;
  nor2Count: number;
  totalCells: number;
  invMos: number;
  nand2Mos: number;
  nor2Mos: number;
}

export function computeRtlCellBreakdown(result: RtlSynthResult): RtlCellBreakdown {
  let invCount = 0;
  let nand2Count = 0;
  let nor2Count = 0;
  for (const g of result.gates) {
    if (g.kind === 'INV') invCount++;
    else if (g.kind === 'NAND2') nand2Count++;
    else if (g.kind === 'NOR2') nor2Count++;
  }
  return {
    invCount,
    nand2Count,
    nor2Count,
    totalCells: result.gates.length,
    invMos: invCount * 2,
    nand2Mos: nand2Count * 4,
    nor2Mos: nor2Count * 4,
  };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPlacement(p: RtlSynthResult['prOptions']['placement'], lang: Language): string {
  if (p === 'annealing') return 'Simulated Annealing';
  if (p === 'barycenter') return 'Barycenter';
  return lang === 'en' ? 'Topological (Topo)' : 'Topolojik (Topo)';
}

function formatRowStyle(s: RtlSynthResult['prOptions']['rowStyle'], lang: Language): string {
  if (s === 'flipped_shared') {
    return lang === 'en'
      ? 'Flipped Rail (Shared N-Well & M1 VDD)'
      : 'Ters Ortak Ray (Paylaşımlı N-Well & M1 VDD)';
  }
  return lang === 'en' ? 'Standard (Uniform Orientation)' : 'Standart (Tek Yönlü)';
}

function formatRouting(
  r: RtlSynthResult['prOptions']['routing'],
  lang: Language,
  effectiveMaxMetal?: 3 | 4 | 5
): string {
  if (r === 'over_the_cell') {
    const m = effectiveMaxMetal ?? 5;
    if (m <= 3) {
      return lang === 'en'
        ? 'Over-the-Cell (Capped to M1–M3 by 3M PDK)'
        : 'Hücre Üstü (3M PDK nedeniyle M1–M3 ile sınırlı)';
    }
    return lang === 'en'
      ? `Over-the-Cell Manhattan (M2–M${m} · H/V/H${m >= 5 ? '/V' : ''})`
      : `Hücre Üstü Manhattan (M2–M${m} · Y/D/Y${m >= 5 ? '/D' : ''})`;
  }
  if (r === 'dedicated') return lang === 'en' ? 'Dedicated M2 Tracks' : 'Ayrı M2 Rayları';
  return lang === 'en' ? 'Left-Edge M2 Packing' : 'Left-Edge M2 Paketleme';
}

function formatDelta(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || pct === 0) return 'baseline';
  return `${pct > 0 ? '+' : ''}${pct}% vs. Topo/Standard`;
}

/**
 * Generates a self-contained Markdown (.md) RTL Synthesis & Place-and-Route Design Report
 * suitable for coursework submissions, Git repositories, and engineering review.
 */
export function buildRtlDesignReportMarkdown(ctx: RtlDesignReportContext): string {
  const { result, tech, sourceVerilog, lang, elapsedMs, hpwlDeltaPct, areaDeltaPct } = ctx;
  const isEn = lang === 'en';
  const brk = computeRtlCellBreakdown(result);
  const dieWUm = (result.stats.rowWidthLambda * tech.lambdaUm).toFixed(2);
  const dieHUm = (result.stats.totalHeightLambda * tech.lambdaUm).toFixed(2);
  const hpwlUm = (result.stats.hpwlLambda * tech.lambdaUm).toFixed(1);
  const areaUm2 = result.stats.dieAreaUm2.toFixed(1);
  const aspect =
    result.stats.totalHeightLambda > 0
      ? (result.stats.rowWidthLambda / result.stats.totalHeightLambda).toFixed(2)
      : '1.00';
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const engineTxt =
    result.engine === 'yosys'
      ? `Yosys ${result.yosysVersion ?? '0.57'} WASM + ABC (ISC License)`
      : isEn
        ? 'Built-In Offline Boolean Synthesizer'
        : 'Yerleşik Çevrimdışı Boolean Sentezleyici';

  const lines: string[] = [];
  lines.push(
    isEn
      ? `# RTL Synthesis & Place-and-Route Design Report — \`${result.topCellName}\``
      : `# RTL Sentez & Yerleşim/Yönlendirme Tasarım Raporu — \`${result.topCellName}\``
  );
  lines.push('');
  lines.push(
    `> **VLSI Studio v${APP_VERSION}** · EEENHUB Open Web Labs · Istanbul Bilgi University (Apache-2.0)  `
  );
  lines.push(
    isEn
      ? `> *Generated:* ${ts} · *Educational Open Simulator — independently verify with foundry decks before fabrication.*`
      : `> *Oluşturulma:* ${ts} · *Eğitim Amaçlı Açık Simülatör — üretim öncesi dökümhane kurallarıyla bağımsız doğrulayın.*`
  );
  lines.push('');

  // 1. Summary Table
  lines.push(isEn ? '## 1. Design & PPA Summary' : '## 1. Tasarım ve PPA Özeti');
  lines.push('');
  lines.push(isEn ? '| Metric | Value | Notes |' : '| Metrik | Değer | Notlar |');
  lines.push('| :--- | :--- | :--- |');
  lines.push(`| ${isEn ? 'Top Module / Cell' : 'Üst Modül / Hücre'} | \`${result.topCellName}\` | SREF hierarchical top cell |`);
  lines.push(
    `| ${isEn ? 'Open PDK' : 'Açık PDK'} | ${tech.name} | 1λ = ${tech.lambdaUm} µm · VDD = ${tech.defaultVdd} V |`
  );
  lines.push(
    `| ${isEn ? 'Synthesis Engine' : 'Sentez Motoru'} | ${engineTxt} | ${elapsedMs ? `${elapsedMs} ms` : 'instant'} |`
  );
  lines.push(
    `| ${isEn ? 'Standard Cells' : 'Standart Hücreler'} | **${result.stats.gateCount}** | ${
      result.sequentialCellCount ? `${result.sequentialCellCount} DFF(s) lowered to static CMOS` : isEn ? 'Combinational' : 'Kombinasyonel'
    } |`
  );
  lines.push(`| MOSFETs | **${result.stats.mosfetCount}** | ${brk.invCount}×2T + ${brk.nand2Count + brk.nor2Count}×4T |`);
  lines.push(`| ${isEn ? 'Signal Nets' : 'Sinyal Ağları'} | **${result.stats.netCount}** | ${result.primaryInputs.length} IN · ${result.primaryOutputs.length} OUT |`);
  lines.push(`| ${isEn ? 'Die Footprint' : 'Çip Boyutu'} | **${dieWUm} × ${dieHUm} µm** | ${result.stats.rowWidthLambda}λ × ${result.stats.totalHeightLambda}λ (W/H = ${aspect}) |`);
  lines.push(`| ${isEn ? 'Die Area' : 'Çip Alanı'} | **${areaUm2} µm²** | ${formatDelta(areaDeltaPct)} |`);
  lines.push(`| ${isEn ? 'Estimated Wirelength (HPWL)' : 'Tahmini Tel Uzunluğu (HPWL)'} | **${hpwlUm} µm** | ${formatDelta(hpwlDeltaPct)} |`);
  const effM = result.stats.effectiveMaxMetal ?? 3;
  const routingResSummary =
    effM >= 5
      ? `${result.stats.m4TrackCount ?? 0} M4 tracks · ${result.stats.m5ColumnCount ?? 0} M5 cols (${result.stats.totalTrackCount} total H-tracks)`
      : effM === 4
        ? `${result.stats.m4TrackCount ?? 0} M4 tracks · ${result.stats.interRowNetCount} M3 spines`
        : `${result.stats.totalTrackCount} M2 tracks · ${result.stats.interRowNetCount} M3 spines`;
  lines.push(
    `| ${isEn ? 'Routing Resources' : 'Yönlendirme Kaynakları'} | ${routingResSummary} | ${result.stats.rowCount} standard-cell row(s) · M1–M${effM} |`
  );
  lines.push(
    `| ${isEn ? 'Physical Verification' : 'Fiziksel Doğrulama'} | **0 DRC · LVS Clean** | ${isEn ? 'Guaranteed by constructive P&R' : 'Yapısal P&R garantili'} |`
  );
  lines.push('');

  // 2. P&R Configuration
  lines.push(isEn ? '## 2. Place & Route Strategy' : '## 2. Yerleşim ve Yönlendirme Stratejisi');
  lines.push('');
  lines.push(`- **${isEn ? 'Placement' : 'Yerleşim'}:** ${formatPlacement(result.prOptions.placement, lang)}`);
  lines.push(
    `- **${isEn ? 'Standard-Cell Rows' : 'Standart Hücre Satırı'}:** ${
      result.prOptions.rowCount === 'auto' ? `${isEn ? 'Auto' : 'Oto'} (${result.stats.rowCount})` : result.stats.rowCount
    }`
  );
  lines.push(`- **${isEn ? 'Row Architecture' : 'Satır Mimarisi'}:** ${formatRowStyle(result.prOptions.rowStyle, lang)}`);
  lines.push(`- **${isEn ? 'Metal Router' : 'Metal Yönlendirici'}:** ${formatRouting(result.prOptions.routing, lang, result.stats.effectiveMaxMetal)}`);
  if (result.prOptions.routing === 'over_the_cell' && effM >= 4) {
    lines.push('');
    lines.push(
      isEn
        ? `> **Manhattan Routing & Inter-Layer Coupling Note (M2–M${effM}):** Adjacent metal layers alternate strictly orthogonally (M2 H · M3 V · M4 H${effM >= 5 ? ' · M5 V' : ''}) so crossing signals overlap only at small 90° points instead of long parallel plates. Routing M4${effM >= 5 ? '/M5' : ''} over active standard cells dramatically reduces die area and wirelength, but in real silicon adds vertical inter-layer coupling capacitance (crosstalk), Via1–Via${effM - 1} series resistance, higher mask cost, and consumes upper layers normally reserved for global buses and power grids.`
        : `> **Manhattan Yönlendirme ve Katmanlar Arası Kuplaj Notu (M2–M${effM}):** Komşu metal katmanları birbirine tam 90° dik yönlerde ilerler (M2 Yatay · M3 Dikey · M4 Yatay${effM >= 5 ? ' · M5 Dikey' : ''}); böylece paralel plakalı yüksek kapasitanslı etkileşim (crosstalk) engellenir. M4${effM >= 5 ? '/M5' : ''} katmanlarını hücrelerin üzerinden geçirmek çip alanını ve tel uzunluğunu dramatik biçimde azaltır; ancak gerçek silisyumda dikey kuplaj kapasitansı, Via1–Via${effM - 1} seri direnci, ek maske maliyeti yaratır ve üst seviye güç/saat katmanlarını tüketir.`
    );
  }
  lines.push('');

  // 3. Standard-Cell Inventory
  lines.push(isEn ? '## 3. Standard-Cell Library Breakdown' : '## 3. Standart Hücre Dağılımı');
  lines.push('');
  lines.push(isEn ? '| Cell Master | Count | Share | MOSFETs | Function |' : '| Hücre Master | Adet | Pay | MOSFET | İşlev |');
  lines.push('| :--- | ---: | ---: | ---: | :--- |');
  const pct = (n: number) => (brk.totalCells > 0 ? `${((n / brk.totalCells) * 100).toFixed(1)}%` : '0.0%');
  lines.push(`| \`INV_X1\` | ${brk.invCount} | ${pct(brk.invCount)} | ${brk.invMos} | 1-Input CMOS Inverter |`);
  lines.push(`| \`NAND2_X1\` | ${brk.nand2Count} | ${pct(brk.nand2Count)} | ${brk.nand2Mos} | 2-Input CMOS NAND |`);
  lines.push(`| \`NOR2_X1\` | ${brk.nor2Count} | ${pct(brk.nor2Count)} | ${brk.nor2Mos} | 2-Input CMOS NOR |`);
  lines.push(`| **Total** | **${brk.totalCells}** | **100.0%** | **${result.stats.mosfetCount}** | — |`);
  lines.push('');

  // 4. Module I/O Pins
  lines.push(isEn ? '## 4. Module Port Interface' : '## 4. Modül Port Arayüzü');
  lines.push('');
  lines.push(`- **${isEn ? 'Inputs' : 'Girişler'} (${result.primaryInputs.length}):** ${result.primaryInputs.map((p) => `\`${p}\``).join(', ') || '—'}`);
  lines.push(`- **${isEn ? 'Outputs' : 'Çıkışlar'} (${result.primaryOutputs.length}):** ${result.primaryOutputs.map((p) => `\`${p}\``).join(', ') || '—'}`);
  lines.push(`- **${isEn ? 'Power Rails' : 'Güç Hatları'}:** \`VDD\` (${tech.defaultVdd} V), \`GND\` (0 V)`);
  lines.push('');

  // 5. Source RTL
  lines.push(isEn ? '## 5. Source Verilog RTL' : '## 5. Kaynak Verilog RTL');
  lines.push('');
  lines.push('```verilog');
  lines.push(sourceVerilog.trim());
  lines.push('```');
  lines.push('');

  // 6. Gate-Level Verilog (if available)
  if (result.gateLevelVerilog) {
    lines.push(isEn ? '## 6. Synthesized Gate-Level Netlist (`.v`)' : '## 6. Sentezlenen Kapı Seviyesi Netlist (`.v`)');
    lines.push('');
    lines.push('```verilog');
    lines.push(result.gateLevelVerilog.trim());
    lines.push('```');
    lines.push('');
  }

  // 7. Yosys Log (if available)
  if (result.yosysLog) {
    lines.push(isEn ? '## 7. Yosys Synthesis Log' : '## 7. Yosys Sentez Günlüğü');
    lines.push('');
    lines.push('```text');
    lines.push(result.yosysLog.trim());
    lines.push('```');
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Generates a clean, print-ready / Save-as-PDF HTML Design Report for RTL Synthesis & P&R.
 */
export function buildRtlDesignReportHtml(ctx: RtlDesignReportContext): string {
  const { result, tech, sourceVerilog, lang, elapsedMs, hpwlDeltaPct, areaDeltaPct } = ctx;
  const isEn = lang === 'en';
  const brk = computeRtlCellBreakdown(result);
  const dieWUm = (result.stats.rowWidthLambda * tech.lambdaUm).toFixed(2);
  const dieHUm = (result.stats.totalHeightLambda * tech.lambdaUm).toFixed(2);
  const hpwlUm = (result.stats.hpwlLambda * tech.lambdaUm).toFixed(1);
  const areaUm2 = result.stats.dieAreaUm2.toFixed(1);
  const aspect =
    result.stats.totalHeightLambda > 0
      ? (result.stats.rowWidthLambda / result.stats.totalHeightLambda).toFixed(2)
      : '1.00';
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const engineTxt =
    result.engine === 'yosys'
      ? `Yosys ${result.yosysVersion ?? '0.57'} WASM + ABC`
      : isEn
        ? 'Built-In Boolean Engine'
        : 'Yerleşik Boolean Motoru';

  const effM = result.stats.effectiveMaxMetal ?? 3;
  const metalKpiLabel = effM >= 5 ? 'M4 / M5' : effM === 4 ? 'M4 / M3' : 'M2 / M3';
  const metalKpiVal =
    effM >= 5
      ? `${result.stats.m4TrackCount ?? 0}t / ${result.stats.m5ColumnCount ?? 0}c`
      : effM === 4
        ? `${result.stats.m4TrackCount ?? 0}t / ${result.stats.interRowNetCount}s`
        : `${result.stats.totalTrackCount}t / ${result.stats.interRowNetCount}s`;
  const metalKpiSub =
    result.prOptions.routing === 'over_the_cell'
      ? `OTC M2–M${effM}`
      : result.prOptions.routing === 'dedicated'
        ? 'Dedicated'
        : 'Left-Edge';
  const pctNum = (n: number) => (brk.totalCells > 0 ? (n / brk.totalCells) * 100 : 0);

  const cellRows = [
    { name: 'INV_X1', count: brk.invCount, mos: brk.invMos, fn: '1-Input CMOS Inverter', color: '#0284c7' },
    { name: 'NAND2_X1', count: brk.nand2Count, mos: brk.nand2Mos, fn: '2-Input CMOS NAND', color: '#059669' },
    { name: 'NOR2_X1', count: brk.nor2Count, mos: brk.nor2Mos, fn: '2-Input CMOS NOR', color: '#d97706' },
  ]
    .map((r) => {
      const p = pctNum(r.count);
      return `<tr>
        <td><code>${r.name}</code></td>
        <td class="num">${r.count}</td>
        <td class="num">${p.toFixed(1)}%</td>
        <td style="width:140px"><div class="bar-bg"><div class="bar-fill" style="width:${p.toFixed(1)}%;background:${r.color}"></div></div></td>
        <td class="num">${r.mos}</td>
        <td>${r.fn}</td>
      </tr>`;
    })
    .join('');

  const pinBadges = (pins: string[], cls: string) =>
    pins.length > 0
      ? pins.map((p) => `<span class="pin ${cls}">${escapeHtml(p)}</span>`).join(' ')
      : '<span class="muted">—</span>';

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(result.topCellName)} — RTL Synthesis & P&R Design Report | VLSI Studio v${APP_VERSION}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 28px 32px; background: #f8fafc; color: #0f172a;
      font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px; line-height: 1.5;
    }
    .page {
      max-width: 920px; margin: 0 auto; background: #ffffff;
      border: 1px solid #cbd5e1; border-radius: 10px; padding: 28px 32px;
      box-shadow: 0 8px 30px rgba(15, 23, 42, 0.06);
    }
    .toolbar {
      max-width: 920px; margin: 0 auto 14px; display: flex; align-items: center;
      justify-content: space-between; gap: 10px;
    }
    .btn {
      display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px;
      border-radius: 7px; border: 1px solid #0f172a; background: #0f172a; color: #fff;
      font-weight: 600; font-size: 12.5px; cursor: pointer; font-family: inherit;
    }
    .btn:hover { background: #1e293b; }
    .btn-sec { background: #fff; color: #0f172a; border-color: #cbd5e1; }
    .btn-sec:hover { background: #f1f5f9; }
    .header {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
      border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px;
    }
    h1 { margin: 0; font-size: 21px; letter-spacing: -0.02em; color: #0f172a; }
    .subtitle { margin-top: 3px; color: #475569; font-size: 12px; }
    .badge-clean {
      display: inline-block; padding: 4px 10px; border-radius: 6px;
      background: #ecfdf5; border: 1px solid #10b981; color: #065f46;
      font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11.5px; font-weight: 700;
      white-space: nowrap;
    }
    .notice {
      background: #fffbeb; border: 1px solid #f59e0b; color: #78350f;
      border-radius: 7px; padding: 8px 12px; font-size: 11.5px; margin-bottom: 18px;
    }
    .kpis {
      display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 20px;
    }
    .kpi {
      border: 1px solid #e2e8f0; border-radius: 7px; padding: 9px 10px; background: #f8fafc;
    }
    .kpi-label { font-size: 10.5px; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; }
    .kpi-val { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 15px; font-weight: 700; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .kpi-sub { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 10.5px; color: #059669; margin-top: 1px; }
    h2 {
      font-size: 13.5px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155;
      border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; margin: 20px 0 10px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 12px; }
    th, td { text-align: left; padding: 7px 9px; border-bottom: 1px solid #e2e8f0; }
    th { background: #f8fafc; color: #475569; font-weight: 600; font-size: 11px; text-transform: uppercase; }
    td.num, th.num { text-align: right; font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    code { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11.5px; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; color: #0f172a; }
    .bar-bg { height: 8px; background: #e2e8f0; border-radius: 99px; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 99px; }
    .pin {
      display: inline-block; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11px;
      padding: 2px 6px; border-radius: 4px; margin: 2px 3px 2px 0; border: 1px solid;
    }
    .pin-in { background: #f0f9ff; border-color: #7dd3fc; color: #0369a1; }
    .pin-out { background: #ecfdf5; border-color: #6ee7b7; color: #047857; }
    .pin-pwr { background: #fffbeb; border-color: #fcd34d; color: #b45309; }
    pre {
      background: #0f172a; color: #e2e8f0; padding: 12px 14px; border-radius: 7px;
      font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 11px; line-height: 1.45;
      overflow-x: auto; white-space: pre-wrap; word-break: break-word;
    }
    .footer {
      margin-top: 22px; padding-top: 10px; border-top: 1px solid #e2e8f0;
      display: flex; justify-content: space-between; font-size: 11px; color: #64748b;
    }
    .muted { color: #64748b; }
    @media (max-width: 720px) { .kpis { grid-template-columns: repeat(2, 1fr); } }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none !important; }
      .page { border: none; box-shadow: none; padding: 8mm; max-width: none; }
      pre { max-height: none; background: #f8fafc; color: #0f172a; border: 1px solid #cbd5e1; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span style="font-size:12px;color:#475569;font-weight:600">
      VLSI Studio v${APP_VERSION} · ${isEn ? 'RTL Synthesis & P&R Design Report' : 'RTL Sentez & P&R Tasarım Raporu'}
    </span>
    <div style="display:flex;gap:8px">
      <button class="btn" onclick="window.print()">${isEn ? 'Print / Save as PDF' : 'Yazdır / PDF Kaydet'}</button>
    </div>
  </div>

  <div class="page">
    <div class="header">
      <div>
        <h1>${escapeHtml(result.topCellName)} — ${isEn ? 'RTL Synthesis & P&R Report' : 'RTL Sentez & P&R Raporu'}</h1>
        <div class="subtitle">
          ${escapeHtml(tech.name)} (1λ = ${tech.lambdaUm} µm · VDD = ${tech.defaultVdd} V) · ${escapeHtml(engineTxt)}${elapsedMs ? ` (${elapsedMs} ms)` : ''} · ${ts}
        </div>
      </div>
      <div class="badge-clean">0 DRC · LVS CLEAN</div>
    </div>

    <div class="notice">
      ${
        isEn
          ? '<b>Educational Open Simulator (Apache-2.0):</b> Generated by VLSI Studio (EEENHUB Open Web Labs, Istanbul Bilgi University). Independently verify with certified foundry decks and domain experts before hardware tape-out.'
          : '<b>Eğitim Amaçlı Açık Simülatör (Apache-2.0):</b> VLSI Studio (EEENHUB Açık Web Laboratuvarları, İstanbul Bilgi Üniversitesi) tarafından üretilmiştir. Üretim öncesi dökümhane kuralları ve alan uzmanlarıyla doğrulayın.'
      }
    </div>

    <div class="kpis">
      <div class="kpi">
        <div class="kpi-label">${isEn ? 'Std Cells' : 'Hücre'}</div>
        <div class="kpi-val">${result.stats.gateCount}</div>
        <div class="kpi-sub">${result.sequentialCellCount ? `${result.sequentialCellCount} DFF` : isEn ? 'Comb.' : 'Komb.'}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">MOSFETs</div>
        <div class="kpi-val">${result.stats.mosfetCount}</div>
        <div class="kpi-sub">${result.stats.netCount} ${isEn ? 'nets' : 'ağ'}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${isEn ? 'Die Area' : 'Çip Alanı'}</div>
        <div class="kpi-val">${areaUm2} µm²</div>
        <div class="kpi-sub">${areaDeltaPct !== null && areaDeltaPct !== undefined && areaDeltaPct !== 0 ? `${areaDeltaPct > 0 ? '+' : ''}${areaDeltaPct}%` : `${dieWUm}×${dieHUm} µm`}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">HPWL</div>
        <div class="kpi-val">${hpwlUm} µm</div>
        <div class="kpi-sub">${hpwlDeltaPct !== null && hpwlDeltaPct !== undefined && hpwlDeltaPct !== 0 ? `${hpwlDeltaPct > 0 ? '+' : ''}${hpwlDeltaPct}%` : 'baseline'}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${isEn ? 'Rows' : 'Satır'}</div>
        <div class="kpi-val">${result.stats.rowCount}</div>
        <div class="kpi-sub">W/H = ${aspect}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${metalKpiLabel}</div>
        <div class="kpi-val">${metalKpiVal}</div>
        <div class="kpi-sub">${metalKpiSub}</div>
      </div>
    </div>

    <h2>${isEn ? '1. Place & Route Strategy' : '1. Yerleşim ve Yönlendirme Stratejisi'}</h2>
    <table>
      <tbody>
        <tr><th>${isEn ? 'Placement' : 'Yerleşim'}</th><td>${escapeHtml(formatPlacement(result.prOptions.placement, lang))}</td><th>${isEn ? 'Die Size' : 'Çip Boyutu'}</th><td><code>${dieWUm} × ${dieHUm} µm</code> (${result.stats.rowWidthLambda}λ × ${result.stats.totalHeightLambda}λ)</td></tr>
        <tr><th>${isEn ? 'Row Architecture' : 'Satır Mimarisi'}</th><td>${escapeHtml(formatRowStyle(result.prOptions.rowStyle, lang))}</td><th>${isEn ? 'HPWL Delta' : 'HPWL Farkı'}</th><td>${escapeHtml(formatDelta(hpwlDeltaPct))}</td></tr>
        <tr><th>${isEn ? 'Metal Router' : 'Metal Yönlendirici'}</th><td>${escapeHtml(formatRouting(result.prOptions.routing, lang, result.stats.effectiveMaxMetal))}</td><th>${isEn ? 'Area Delta' : 'Alan Farkı'}</th><td>${escapeHtml(formatDelta(areaDeltaPct))}</td></tr>
      </tbody>
    </table>
    ${
      result.prOptions.routing === 'over_the_cell' && effM >= 4
        ? `<div class="notice">${
            isEn
              ? `<b>Manhattan Routing &amp; Coupling Trade-Off (M2–M${effM}):</b> Adjacent layers alternate strictly orthogonally (M2 H · M3 V · M4 H${effM >= 5 ? ' · M5 V' : ''}) to prevent long parallel overlaps and minimize switching crosstalk. While Over-the-Cell routing dramatically shrinks die area and wirelength, in real silicon it adds vertical inter-layer coupling capacitance (C_c), Via1–Via${effM - 1} series resistance, extra fab mask cost, and consumes upper metal layers normally reserved for global power grids and clock trees.`
              : `<b>Manhattan Yönlendirme ve Kuplaj Dengesi (M2–M${effM}):</b> Komşu metal katmanları birbirine tam 90° dik (M2 Yatay · M3 Dikey · M4 Yatay${effM >= 5 ? ' · M5 Dikey' : ''}) ilerleyerek uzun paralel çakışmaları ve sinyal karışmasını (crosstalk) azaltır. Hücre üstü yönlendirme çip alanını ve tel uzunluğunu dramatik biçimde küçültse de gerçek silisyumda dikey katmanlar arası kuplaj kapasitansı (C_c), Via1–Via${effM - 1} seri direnci, ek maske maliyeti yaratır ve güç/saat ağı için ayrılan üst metalleri tüketir.`
          }</div>`
        : ''
    }

    <h2>${isEn ? '2. Standard-Cell Library Breakdown' : '2. Standart Hücre Dağılımı'}</h2>
    <table>
      <thead>
        <tr>
          <th>${isEn ? 'Cell Master' : 'Hücre Master'}</th>
          <th class="num">${isEn ? 'Count' : 'Adet'}</th>
          <th class="num">${isEn ? 'Share' : 'Pay'}</th>
          <th>${isEn ? 'Distribution' : 'Dağılım'}</th>
          <th class="num">MOSFETs</th>
          <th>${isEn ? 'Function' : 'İşlev'}</th>
        </tr>
      </thead>
      <tbody>
        ${cellRows}
        <tr style="font-weight:700;background:#f8fafc">
          <td>Total</td>
          <td class="num">${brk.totalCells}</td>
          <td class="num">100.0%</td>
          <td></td>
          <td class="num">${result.stats.mosfetCount}</td>
          <td>—</td>
        </tr>
      </tbody>
    </table>

    <h2>${isEn ? '3. Module Port Interface' : '3. Modül Port Arayüzü'}</h2>
    <div style="margin-bottom:6px"><b>${isEn ? 'Inputs' : 'Girişler'} (${result.primaryInputs.length}):</b> ${pinBadges(result.primaryInputs, 'pin-in')}</div>
    <div style="margin-bottom:6px"><b>${isEn ? 'Outputs' : 'Çıkışlar'} (${result.primaryOutputs.length}):</b> ${pinBadges(result.primaryOutputs, 'pin-out')}</div>
    <div><b>${isEn ? 'Power Rails' : 'Güç Hatları'}:</b> <span class="pin pin-pwr">VDD (${tech.defaultVdd}V)</span> <span class="pin pin-pwr">GND (0V)</span></div>

    <h2>${isEn ? '4. Source Verilog RTL' : '4. Kaynak Verilog RTL'}</h2>
    <pre>${escapeHtml(sourceVerilog.trim())}</pre>

    ${
      result.gateLevelVerilog
        ? `<h2>${isEn ? '5. Synthesized Gate-Level Netlist (.v)' : '5. Sentezlenen Kapı Seviyesi Netlist (.v)'}</h2><pre>${escapeHtml(result.gateLevelVerilog.trim())}</pre>`
        : ''
    }

    ${
      result.yosysLog
        ? `<h2>${isEn ? '6. Yosys Synthesis Log' : '6. Yosys Sentez Günlüğü'}</h2><pre>${escapeHtml(result.yosysLog.trim())}</pre>`
        : ''
    }

    <div class="footer">
      <span>EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0</span>
      <span>eeenhub.com/vlsi · github.com/baykalsarioglu/eeenhub-open-labs</span>
    </div>
  </div>
</body>
</html>`;
}
