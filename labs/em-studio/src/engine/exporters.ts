/* ============================================================================
   EEENHUB EM Studio — Professional RF & Lab Exporters
   - Industry-standard Touchstone .s1p / .s2p exporter (scikit-rf / QucsStudio / NanoVNA)
   - Vector SVG geometry & PCB mask exporter
   - Project JSON save/load serializer
   - Publication-grade printable HTML/PDF Lab Report generator
   ============================================================================ */

import { MATERIALS } from '../data/materials';
import {
  EmPort,
  EmProbe,
  EmShape,
  NtffBox,
  RadiationPatternResult,
  SimDomain,
  SubstrateStackup,
  VnaSweepResult,
} from '../types/em';

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Generate standard Touchstone 1.1 .s1p or .s2p file (DB/Angle format in GHz) */
export function generateTouchstone(vna: VnaSweepResult, projectTitle: string): { filename: string; content: string } {
  const isTwoPort = vna.hasPort2;
  const ext = isTwoPort ? 's2p' : 's1p';
  const safeName = projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'em_studio';
  const lines: string[] = [
    `! EEENHUB EM Studio v1.0 — Touchstone ${ext.toUpperCase()} Export`,
    `! Design: ${projectTitle}`,
    `! Solver: ${vna.source === 'fdtd3d' ? '3D Full-Wave Maxwell FDTD' : '2D Full-Wave CPML FDTD'} (${vna.stepsRun} steps)`,
    `! Date: ${new Date().toISOString()}`,
    `# GHz S DB R ${vna.z0.toFixed(1)}`,
  ];

  if (isTwoPort) {
    lines.push('! Freq(GHz)   S11(dB)   S11(deg)  S21(dB)   S21(deg)  S12(dB)   S12(deg)  S22(dB)   S22(deg)');
    for (let i = 0; i < vna.freqsGHz.length; i++) {
      const f = vna.freqsGHz[i].toFixed(5);
      const s11d = vna.s11Db[i].toFixed(3);
      const s11p = vna.s11PhaseDeg[i].toFixed(2);
      const s21d = vna.s21Db[i].toFixed(3);
      const s21p = vna.s21PhaseDeg[i].toFixed(2);
      // Reciprocal network: S12 = S21, S22 ≈ S11
      lines.push(`${f.padStart(10)} ${s11d.padStart(9)} ${s11p.padStart(9)} ${s21d.padStart(9)} ${s21p.padStart(9)} ${s21d.padStart(9)} ${s21p.padStart(9)} ${s11d.padStart(9)} ${s11p.padStart(9)}`);
    }
  } else {
    lines.push('! Freq(GHz)   S11(dB)   S11(deg)');
    for (let i = 0; i < vna.freqsGHz.length; i++) {
      const f = vna.freqsGHz[i].toFixed(5);
      const s11d = vna.s11Db[i].toFixed(3);
      const s11p = vna.s11PhaseDeg[i].toFixed(2);
      lines.push(`${f.padStart(10)} ${s11d.padStart(9)} ${s11p.padStart(9)}`);
    }
  }

  return {
    filename: `${safeName}.${ext}`,
    content: lines.join('\n') + '\n',
  };
}

/** Generate clean 1:1 millimeter-scale vector SVG of the planar copper/dielectric geometry */
export function generateGeometrySvg(
  domain: SimDomain,
  shapes: EmShape[],
  ports: EmPort[],
  title: string
): string {
  const w = domain.widthMm;
  const h = domain.heightMm;
  const body: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">`,
    `  <title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>`,
    `  <rect x="0" y="0" width="${w}" height="${h}" fill="#0f172a" />`,
  ];

  for (const s of shapes) {
    if (s.visible === false) continue;
    const mat = MATERIALS[s.materialId] || MATERIALS.air;
    const fill = mat.color3D;
    const opacity = mat.alpha3D.toFixed(2);
    if (s.type === 'rect') {
      body.push(`  <rect x="${s.x ?? 0}" y="${s.y ?? 0}" width="${s.w ?? 0}" height="${s.h ?? 0}" fill="${fill}" fill-opacity="${opacity}" stroke="${mat.stroke}" stroke-width="0.3" />`);
    } else if (s.type === 'circle') {
      body.push(`  <circle cx="${s.cx ?? 0}" cy="${s.cy ?? 0}" r="${s.r ?? 0}" fill="${fill}" fill-opacity="${opacity}" stroke="${mat.stroke}" stroke-width="0.3" />`);
    } else if (s.type === 'ring') {
      const rMid = 0.5 * ((s.r ?? 5) + (s.innerR ?? 3));
      const sw = Math.max(0.2, (s.r ?? 5) - (s.innerR ?? 3));
      body.push(`  <circle cx="${s.cx ?? 0}" cy="${s.cy ?? 0}" r="${rMid}" fill="none" stroke="${fill}" stroke-width="${sw}" />`);
    } else if (s.type === 'polygon' && s.points && s.points.length >= 3) {
      const pts = s.points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
      body.push(`  <polygon points="${pts}" fill="${fill}" fill-opacity="${opacity}" stroke="${mat.stroke}" stroke-width="0.3" />`);
    }
  }

  for (const p of ports) {
    const col = p.active ? '#ef4444' : '#38bdf8';
    body.push(`  <line x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}" stroke="${col}" stroke-width="0.8" />`);
  }

  body.push('</svg>');
  return body.join('\n');
}

export interface ProjectJsonBundle {
  format: 'eeenhub-em-studio-v1';
  savedAt: string;
  title: string;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  ports: EmPort[];
  probes: EmProbe[];
  ntffBox: NtffBox;
}

export function generateLabReportHtml(params: {
  title: string;
  studentName: string;
  courseCode: string;
  notes: string;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  vna: VnaSweepResult | null;
  radiation: RadiationPatternResult | null;
  canvasDataUrl: string | null;
}): string {
  const esc = (s: string) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const { title, studentName, courseCode, notes, domain, stackup, shapes, vna, radiation, canvasDataUrl } = params;
  const subMat = MATERIALS[stackup.materialId] || MATERIALS.fr4;

  // Build inline SVG for S11/S21 curve if VNA exists
  let sParamSvg = '<p style="color:#64748b;font-size:13px;">Run a VNA Sweep before generating report to embed S-parameter curves.</p>';
  if (vna && vna.freqsGHz.length > 2) {
    const W = 580, H = 200, padL = 44, padR = 16, padT = 16, padB = 30;
    const fMin = vna.freqsGHz[0], fMax = vna.freqsGHz[vna.freqsGHz.length - 1];
    const mapX = (f: number) => padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * (W - padL - padR);
    const mapY = (db: number) => padT + ((0 - Math.max(-45, Math.min(0, db))) / 45) * (H - padT - padB);
    const p11 = vna.freqsGHz.map((f, i) => `${mapX(f).toFixed(1)},${mapY(vna.s11Db[i]).toFixed(1)}`).join(' ');
    const p21 = vna.hasPort2
      ? vna.freqsGHz.map((f, i) => `${mapX(f).toFixed(1)},${mapY(vna.s21Db[i]).toFixed(1)}`).join(' ')
      : '';
    sParamSvg = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:620px;border:1px solid #e2e8f0;border-radius:6px;background:#fff;">
        ${[0, -10, -20, -30, -40].map((db) => {
          const y = mapY(db);
          return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${db === -10 ? '#f59e0b' : '#e2e8f0'}" stroke-dasharray="${db === -10 ? '4,3' : ''}" />
                  <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${db} dB</text>`;
        }).join('')}
        <polyline fill="none" stroke="#2563eb" stroke-width="2" points="${p11}" />
        ${p21 ? `<polyline fill="none" stroke="#059669" stroke-width="2" points="${p21}" />` : ''}
        <text x="${padL}" y="${H - 8}" font-size="10" fill="#475569">${fMin.toFixed(2)} GHz</text>
        <text x="${W - padR}" y="${H - 8}" text-anchor="end" font-size="10" fill="#475569">${fMax.toFixed(2)} GHz</text>
      </svg>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>EM Studio Lab Report — ${esc(title)}</title>
<style>
  body { font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #fafaf8; line-height: 1.55; }
  .sheet { max-width: 840px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-top: 4px solid #8c1515; padding: 34px 40px; border-radius: 6px; }
  h1 { margin: 0 0 4px; font-size: 24px; }
  .meta { color: #475569; font-size: 13px; margin-bottom: 22px; display: flex; flex-wrap: wrap; gap: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 14px; }
  h2 { font-size: 15px; text-transform: uppercase; letter-spacing: 0.06em; color: #8c1515; margin: 24px 0 10px; border-bottom: 1px solid #f1f5f9; padding-bottom: 4px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 12px 0; }
  .kpi { border: 1px solid #e2e8f0; border-radius: 5px; padding: 10px 12px; background: #f8fafc; }
  .kpi-l { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600; }
  .kpi-v { font-size: 18px; font-weight: 700; font-family: monospace; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid #e2e8f0; }
  th { background: #f8fafc; color: #475569; font-size: 11.5px; text-transform: uppercase; }
  .img-box { border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; margin: 10px 0; background: #0b1120; text-align: center; }
  .img-box img { max-width: 100%; max-height: 360px; display: block; margin: 0 auto; }
  @media print { body { background: #fff; padding: 0; } .sheet { border: none; padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
<div class="sheet">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
    <div>
      <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;color:#8c1515;text-transform:uppercase;">EEENHUB Open Engineering Suite · EM &amp; RF Studio v1.0</div>
      <h1>${esc(title)}</h1>
    </div>
    <button class="no-print" onclick="window.print()" style="padding:8px 14px;background:#0f172a;color:#fff;border:none;border-radius:4px;font-weight:600;cursor:pointer;">Print / Save PDF</button>
  </div>
  <div class="meta">
    <span><strong>Author:</strong> ${esc(studentName || 'Student / Researcher')}</span>
    <span><strong>Course:</strong> ${esc(courseCode || 'EEEN Electromagnetics / RF Lab')}</span>
    <span><strong>Date:</strong> ${new Date().toLocaleDateString()}</span>
    <span><strong>Solver:</strong> Maxwell FDTD (${domain.nx}×${domain.ny}, ${domain.polarization}, ${domain.boundary})</span>
  </div>

  <h2>1. Simulation Domain &amp; Substrate Setup</h2>
  <div class="kpis">
    <div class="kpi"><div class="kpi-l">Operating Freq</div><div class="kpi-v">${domain.freqGHz.toFixed(2)} GHz</div></div>
    <div class="kpi"><div class="kpi-l">Sweep Band</div><div class="kpi-v">${domain.fMinGHz}–${domain.fMaxGHz} GHz</div></div>
    <div class="kpi"><div class="kpi-l">Domain Size</div><div class="kpi-v">${domain.widthMm}×${domain.heightMm} mm</div></div>
    <div class="kpi"><div class="kpi-l">Substrate</div><div class="kpi-v">${stackup.enabled ? esc(subMat.shortLabel) + ' (' + stackup.thicknessMm + 'mm)' : 'Free Space'}</div></div>
  </div>

  ${canvasDataUrl ? `<h2>2. Full-Wave Electromagnetic Field Distribution</h2><div class="img-box"><img src="${canvasDataUrl}" alt="FDTD Field Map" /></div>` : ''}

  <h2>3. Vector Network Analyzer (S-Parameters)</h2>
  ${vna ? `
  <div class="kpis">
    <div class="kpi"><div class="kpi-l">Resonance f₀</div><div class="kpi-v">${vna.resonantFreqGHz ? vna.resonantFreqGHz.toFixed(3) + ' GHz' : '—'}</div></div>
    <div class="kpi"><div class="kpi-l">Min S₁₁</div><div class="kpi-v">${vna.minS11Db.toFixed(2)} dB</div></div>
    <div class="kpi"><div class="kpi-l">-10 dB BW</div><div class="kpi-v">${vna.bw10DbMHz.toFixed(0)} MHz</div></div>
    <div class="kpi"><div class="kpi-l">Max S₂₁</div><div class="kpi-v">${vna.hasPort2 && vna.maxS21Db !== null ? vna.maxS21Db.toFixed(2) + ' dB' : '1-Port'}</div></div>
  </div>
  ${sParamSvg}` : sParamSvg}

  ${radiation ? `
  <h2>4. Far-Field Radiation Pattern Metrics (NTFF @ ${radiation.freqGHz.toFixed(2)} GHz)</h2>
  <div class="kpis">
    <div class="kpi"><div class="kpi-l">Directivity</div><div class="kpi-v">${radiation.directivityDbi.toFixed(2)} dBi</div></div>
    <div class="kpi"><div class="kpi-l">Realized Gain</div><div class="kpi-v">${radiation.realizedGainDbi.toFixed(2)} dBi</div></div>
    <div class="kpi"><div class="kpi-l">HPBW (-3 dB)</div><div class="kpi-v">${radiation.hpbwDeg.toFixed(1)}°</div></div>
    <div class="kpi"><div class="kpi-l">F/B Ratio</div><div class="kpi-v">${radiation.fbRatioDb.toFixed(1)} dB</div></div>
  </div>` : ''}

  <h2>5. Geometry Objects (${shapes.length})</h2>
  <table>
    <thead><tr><th>Name</th><th>Type</th><th>Material</th><th>εr</th></tr></thead>
    <tbody>
      ${shapes.slice(0, 20).map((s) => {
        const m = MATERIALS[s.materialId] || MATERIALS.air;
        return `<tr><td>${esc(s.name)}</td><td>${esc(s.type)}</td><td>${esc(m.name)}</td><td>${(s.customEpsR ?? m.epsR).toFixed(2)}</td></tr>`;
      }).join('')}
    </tbody>
  </table>

  ${notes ? `<h2>6. Lab Observations &amp; Discussion</h2><p style="white-space:pre-line;font-size:13.5px;">${esc(notes)}</p>` : ''}
</div>
</body>
</html>`;
}
