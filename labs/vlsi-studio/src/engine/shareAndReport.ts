import {
  CellDefinition,
  CellInstance,
  ExtractionResult,
  Language,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import { LvsReport } from './lvsEngine';
import { SignoffReport } from './signoffEngine';
import { computeBoxesBounds, normalizeBoxCoords } from './layoutEditUtils';
import { APP_VERSION } from '../data/releaseNotes';
import { runSpiceDcSweep, runSpiceTransient } from './spiceSimulator';

export interface SharedCircuitPayload {
  v: string;
  n: string; // cellName
  t: string; // techId
  b: Array<[string, number, number, number, number]>; // compact [layer, x1, y1, x2, y2]
  l: Array<[string, string, number, number]>; // compact [layer, text, x, y]
  i?: CellInstance[];
  c?: Record<string, CellDefinition>;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Encodes a complete VLSI Studio design (including hierarchy!) into a compact URL hash `#vlsi=...`
 * using browser-native DEFLATE compression when available.
 */
export async function encodeCircuitShareUrl(
  cellName: string,
  techId: string,
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  instances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>
): Promise<string> {
  const payload: SharedCircuitPayload = {
    v: '1.5',
    n: cellName,
    t: techId,
    b: boxes.map((b) => [b.layer, Math.round(b.x1), Math.round(b.y1), Math.round(b.x2), Math.round(b.y2)]),
    l: labels.map((l) => [l.layer, l.text, Math.round(l.x), Math.round(l.y)]),
    ...(instances.length > 0 ? { i: instances, c: cellLibrary } : {}),
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  let prefix = 'j:';
  let encodedBytes = jsonBytes;

  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(jsonBytes);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      encodedBytes = new Uint8Array(buf);
      prefix = 'z:';
    } catch {
      // Fallback to raw base64url JSON
    }
  }

  const base =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://eeenhub.com/vlsi';
  return `${base}#vlsi=${prefix}${bytesToBase64Url(encodedBytes)}`;
}

/** Decodes a `#vlsi=...` URL hash back into layout boxes, labels, instances & cellLibrary. */
export async function decodeCircuitFromHash(hash: string): Promise<{
  cellName: string;
  techId: string;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
} | null> {
  const match = hash.match(/#?vlsi=([jz]:)?([A-Za-z0-9_-]+)/);
  if (!match) return null;
  const mode = match[1] || 'j:';
  const rawBytes = base64UrlToBytes(match[2]);

  let jsonStr = '';
  if (mode === 'z:' && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(new Uint8Array(rawBytes));
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    jsonStr = new TextDecoder().decode(buf);
  } else {
    jsonStr = new TextDecoder().decode(rawBytes);
  }

  const payload = JSON.parse(jsonStr) as SharedCircuitPayload;
  if (!Array.isArray(payload.b)) return null;

  const ts = Date.now().toString(36);
  const boxes: LayoutBox[] = payload.b.map((t, idx) => ({
    id: `sh-b-${ts}-${idx}`,
    layer: t[0] as LayoutBox['layer'],
    x1: t[1],
    y1: t[2],
    x2: t[3],
    y2: t[4],
  }));
  const labels: LayoutLabel[] = (payload.l || []).map((t, idx) => ({
    id: `sh-l-${ts}-${idx}`,
    layer: t[0] as LayoutLabel['layer'],
    text: t[1],
    x: t[2],
    y: t[3],
  }));

  return {
    cellName: payload.n || 'SHARED_CELL',
    techId: payload.t || 'sky130_pdk',
    boxes,
    labels,
    instances: payload.i || [],
    cellLibrary: payload.c || {},
  };
}

/** Deterministic hex verification digest for Classroom Lab Sign-Off Certificates */
export function computeDesignVerificationHash(
  cellName: string,
  techId: string,
  boxes: LayoutBox[],
  drcCount: number,
  lvsStatus: string
): string {
  const str = `${cellName}|${techId}|B=${boxes.length}|DRC=${drcCount}|LVS=${lvsStatus}|${boxes
    .slice(0, 80)
    .map((b) => `${b.layer}:${b.x1},${b.y1},${b.x2},${b.y2}`)
    .join(';')}`;
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}-${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`.toUpperCase();
}

/** Builds a crisp standalone vector SVG thumbnail of the flattened CMOS layout */
export function buildLayoutSvgSnapshot(
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  tech: TechFile
): string {
  const bbox = computeBoxesBounds(boxes) || { x1: 0, y1: 0, x2: 30, y2: 30 };
  const w = Math.max(8, bbox.x2 - bbox.x1);
  const h = Math.max(8, bbox.y2 - bbox.y1);
  const pad = Math.max(3, Math.max(w, h) * 0.08);
  const vbW = w + pad * 2;
  const vbH = h + pad * 2;

  const sorted = [...boxes].sort(
    (a, b) => (tech.layers[a.layer]?.zOrder ?? 0) - (tech.layers[b.layer]?.zOrder ?? 0)
  );

  const rectsSvg = sorted
    .map((b) => {
      const nb = normalizeBoxCoords(b);
      const lDef = tech.layers[b.layer];
      const rx = nb.x1 - bbox.x1 + pad;
      const ry = pad + (h - (nb.y2 - bbox.y1));
      const rw = Math.max(0.4, nb.x2 - nb.x1);
      const rh = Math.max(0.4, nb.y2 - nb.y1);
      const op = b.layer === 'nwell' ? 0.25 : 0.78;
      return `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(
        1
      )}" height="${rh.toFixed(1)}" fill="${lDef?.color || '#38bdf8'}" fill-opacity="${op}" stroke="${
        lDef?.borderColor || '#94a3b8'
      }" stroke-width="0.25"/>`;
    })
    .join('');

  const labelsSvg = labels
    .slice(0, 40)
    .map((l) => {
      const lx = l.x - bbox.x1 + pad;
      const ly = pad + (h - (l.y - bbox.y1));
      const safe = l.text.replace(/[<>&"]/g, '');
      return `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="0.6" fill="#fff"/><text x="${(
        lx + 1
      ).toFixed(1)}" y="${(ly + 0.5).toFixed(
        1
      )}" fill="#f8fafc" font-size="2.2" font-family="monospace" font-weight="bold">${safe}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW.toFixed(1)} ${vbH.toFixed(
    1
  )}" style="width:100%;height:260px;background:#090d16;border-radius:10px;border:1px solid #334155;">${rectsSvg}${labelsSvg}</svg>`;
}

export type SignoffReportMode = 'academic' | 'professional';
export type SignoffReportAccent = 'blue' | 'emerald' | 'slate' | 'indigo';

export interface SignoffReportSections {
  includeScorecard: boolean;
  includeElectrical: boolean;
  includeLayoutSvg: boolean;
  includeMosfetTable: boolean;
  includeSignatureBlock: boolean;
}

export interface LabCertificateMeta {
  mode: SignoffReportMode;
  reportTitle: string;
  /** Student Name (Academic) OR Designer / Engineer Name (Professional) */
  authorName: string;
  /** Student ID (Academic) OR Revision / Document ID (Professional) */
  authorIdOrRev: string;
  /** Instructor / Professor (Academic) OR Reviewer / Approver (Professional) */
  reviewerName: string;
  /** University / Dept (Academic) OR Company / Organization (Professional) */
  organization: string;
  /** Course Title (Academic) OR Project / Block Name (Professional) */
  courseOrProject: string;
  /** Lab / Assignment (Academic) OR Milestone / Tape-Out Stage (Professional) */
  assignmentOrMilestone: string;
  /** Optional engineering / lab notes printed inside the report */
  notes?: string;
  accent?: SignoffReportAccent;
  sections?: Partial<SignoffReportSections>;
}

/**
 * Generates a print-ready HTML/PDF Sign-Off Report supporting BOTH Academic Lab Submissions
 * (Student, ID, Instructor/Professor, University, Course, Lab) AND Professional Engineering
 * Sign-Offs (Designer, Reviewer/Approver, Company, Project, Rev, Notes, Signature Block),
 * with user-selectable sections and print accent palette.
 */
export function generateLabSignoffReportHtml(
  meta: LabCertificateMeta,
  cellName: string,
  tech: TechFile,
  flattenedBoxes: LayoutBox[],
  flattenedLabels: LayoutLabel[],
  instanceCount: number,
  extraction: ExtractionResult,
  lvsReport: LvsReport,
  signoffReport: SignoffReport,
  vddVoltage: number,
  lang: Language
): string {
  const isPro = meta.mode === 'professional';
  const sec: SignoffReportSections = {
    includeScorecard: meta.sections?.includeScorecard ?? true,
    includeElectrical: meta.sections?.includeElectrical ?? true,
    includeLayoutSvg: meta.sections?.includeLayoutSvg ?? true,
    includeMosfetTable: meta.sections?.includeMosfetTable ?? true,
    includeSignatureBlock: meta.sections?.includeSignatureBlock ?? true,
  };

  const accentPalette: Record<SignoffReportAccent, { primary: string; heading: string }> = {
    blue: { primary: '#0284c7', heading: '#0369a1' },
    emerald: { primary: '#059669', heading: '#047857' },
    slate: { primary: '#334155', heading: '#1e293b' },
    indigo: { primary: '#4f46e5', heading: '#4338ca' },
  };
  const pal = accentPalette[meta.accent ?? 'blue'];

  const bbox = computeBoxesBounds(flattenedBoxes);
  const dieW = bbox ? ((bbox.x2 - bbox.x1) * tech.lambdaUm).toFixed(2) : '0.00';
  const dieH = bbox ? ((bbox.y2 - bbox.y1) * tech.lambdaUm).toFixed(2) : '0.00';
  const dieArea = bbox
    ? ((bbox.x2 - bbox.x1) * (bbox.y2 - bbox.y1) * tech.lambdaUm * tech.lambdaUm).toFixed(2)
    : '0.00';

  const hash = computeDesignVerificationHash(
    cellName,
    tech.id,
    flattenedBoxes,
    extraction.drcViolations.length,
    lvsReport.status
  );

  // Quick electrical summary (.TRAN & .DC) — run only when electrical section is enabled
  let tpdStr = '—';
  let pwrStr = '—';
  let vmStr = '—';
  if (sec.includeElectrical && extraction.mosfets.length > 0 && extraction.mosfets.length <= 64) {
    try {
      const tr = runSpiceTransient(extraction.mosfets, extraction.nets, tech, {
        durationNs: 3.0,
        stepPs: 20,
        basePeriodNs: 2.0,
        riseTimePs: 60,
        loadCapFf: 10,
        supplyVdd: vddVoltage,
      });
      if (tr.metrics.tpdPs !== null) tpdStr = `${tr.metrics.tpdPs} ps`;
      pwrStr = `${tr.metrics.avgPowerUw} µW`;
      const inNet = extraction.nets.find((n) => !n.isGround && !n.isSupply)?.name || 'IN';
      const dc = runSpiceDcSweep(extraction.mosfets, extraction.nets, tech, inNet, {}, vddVoltage, 40);
      vmStr = `${dc.metrics.vm} V`;
    } catch {
      // ignore if incomplete circuit
    }
  }

  const svgSnap = sec.includeLayoutSvg
    ? buildLayoutSvgSnapshot(flattenedBoxes, flattenedLabels, tech)
    : '';
  const dateStr = new Date().toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US');
  const drcPass = extraction.drcViolations.length === 0;
  const lvsPass = lvsReport.status === 'pass';
  const latchPass = !signoffReport.latchupMetrics.some((m) => m.status === 'fail');
  const antPass = !signoffReport.antennaMetrics.some((m) => m.status === 'fail');

  const esc = (s: string) =>
    (s || '—').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const mosRows = sec.includeMosfetTable
    ? extraction.mosfets
        .slice(0, 64)
        .map(
          (m) => `<tr>
      <td><b>${esc(m.id)}</b></td>
      <td>${m.type.toUpperCase()}</td>
      <td>${m.wLambda}λ / ${m.lLambda}λ (${m.wUm.toFixed(2)} / ${m.lUm.toFixed(2)} µm)</td>
      <td>D:${esc(m.drainNet)} · G:${esc(m.gateNet)} · S:${esc(m.sourceNet)}</td>
      <td>${m.adUm2.toFixed(3)} / ${m.asUm2.toFixed(3)} µm²</td>
    </tr>`
        )
        .join('')
    : '';

  const authorLabel = isPro
    ? lang === 'en'
      ? 'Designer / Engineer'
      : 'Tasarımcı / Mühendis'
    : lang === 'en'
    ? 'Student'
    : 'Öğrenci';
  const reviewerLabel = isPro
    ? lang === 'en'
      ? 'Reviewer / Approver'
      : 'Onaylayan / Lider'
    : lang === 'en'
    ? 'Instructor / Professor'
    : 'Ders Hocası / Öğr. Üyesi';
  const orgLabel = isPro
    ? lang === 'en'
      ? 'Company / Organization'
      : 'Şirket / Kurum'
    : lang === 'en'
    ? 'University / Department'
    : 'Üniversite / Bölüm';
  const idLabel = isPro
    ? lang === 'en'
      ? 'Doc ID / Rev'
      : 'Doküman / Rev'
    : lang === 'en'
    ? 'Student ID'
    : 'Öğrenci No';

  const subtitleParts = [meta.organization, meta.courseOrProject, meta.assignmentOrMilestone]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  const reportHeadline =
    meta.reportTitle.trim() ||
    (isPro
      ? lang === 'en'
        ? 'IC Physical Verification & Sign-Off Report'
        : 'IC Fiziksel Doğrulama ve Sign-Off Raporu'
      : lang === 'en'
      ? 'IC Layout Lab Sign-Off Certificate'
      : 'IC Layout Laboratuvar Sign-Off Sertifikası');

  const notesBlock =
    meta.notes && meta.notes.trim().length > 0
      ? `<h3>${isPro ? (lang === 'en' ? 'Engineering Notes & Waivers' : 'Mühendislik Notları & Değerlendirme') : lang === 'en' ? 'Lab Notes & Observations' : 'Laboratuvar Notları & Yorumlar'}</h3>
  <div class="notes">${esc(meta.notes.trim()).replace(/\n/g, '<br/>')}</div>`
      : '';

  const scorecardBlock = sec.includeScorecard
    ? `<div class="grid4">
    <div class="card ${drcPass ? 'pass' : 'fail'}">
      <div class="k">DRC Verification</div>
      <div class="v">${drcPass ? 'CLEAN (0)' : `${extraction.drcViolations.length} ERRORS`}</div>
    </div>
    <div class="card ${lvsPass ? 'pass' : lvsReport.status === 'empty' ? 'warn' : 'fail'}">
      <div class="k">LVS Sign-Off</div>
      <div class="v">${lvsPass ? `CLEAN (${lvsReport.matchedCount}/${lvsReport.refDeviceCount})` : lvsReport.status.toUpperCase()}</div>
    </div>
    <div class="card ${latchPass ? 'pass' : 'fail'}">
      <div class="k">Latch-Up Tap Rule</div>
      <div class="v">${latchPass ? `PASS (${signoffReport.maxObservedTapDistUm.toFixed(1)}µm)` : 'VIOLATION'}</div>
    </div>
    <div class="card ${antPass ? 'pass' : 'fail'}">
      <div class="k">Process Antenna</div>
      <div class="v">${antPass ? `PASS (${signoffReport.maxObservedAntennaRatio.toFixed(1)}:1)` : 'VIOLATION'}</div>
    </div>
  </div>`
    : '';

  const electricalBlock = sec.includeElectrical
    ? `<div class="grid4">
    <div class="card"><div class="k">Propagation Delay</div><div class="v">${tpdStr}</div></div>
    <div class="card"><div class="k">Avg Dynamic Power</div><div class="v">${pwrStr}</div></div>
    <div class="card"><div class="k">Switching VM</div><div class="v">${vmStr}</div></div>
    <div class="card"><div class="k">Metal 1 Density</div><div class="v">${
      signoffReport.densitySummaries[0]
        ? `${signoffReport.densitySummaries[0].globalDensityPct.toFixed(1)}%`
        : '—'
    }</div></div>
  </div>`
    : '';

  const svgBlock = sec.includeLayoutSvg
    ? `<h3>${lang === 'en' ? 'Layout Geometry Snapshot' : 'Layout Geometri Görüntüsü'}</h3>
  ${svgSnap}`
    : '';

  const mosTableBlock = sec.includeMosfetTable
    ? `<h3>${lang === 'en' ? `Extracted MOSFET Device Table (${extraction.mosfets.length} Devices)` : `Çıkarılan MOSFET Eleman Tablosu (${extraction.mosfets.length} Eleman)`}</h3>
  <table>
    <thead><tr><th>Device</th><th>Type</th><th>W / L</th><th>Connectivity</th><th>AD / AS</th></tr></thead>
    <tbody>${mosRows || '<tr><td colspan="5">No MOSFETs extracted</td></tr>'}</tbody>
  </table>${
    extraction.mosfets.length > 64
      ? `<p style="font-size:10.5px;color:#64748b;margin-top:6px;">Showing first 64 of ${extraction.mosfets.length} extracted MOSFETs.</p>`
      : ''
  }`
    : '';

  const signatureBlock = sec.includeSignatureBlock
    ? `<div class="sig-grid">
    <div class="sig-box">
      <div class="sig-role">${esc(authorLabel)}</div>
      <div class="sig-name">${esc(meta.authorName || '______________________')}</div>
      <div class="sig-line"></div>
      <div class="sig-caption">${lang === 'en' ? 'Signature & Date' : 'İmza ve Tarih'}</div>
    </div>
    <div class="sig-box">
      <div class="sig-role">${esc(reviewerLabel)}</div>
      <div class="sig-name">${esc(meta.reviewerName || '______________________')}</div>
      <div class="sig-line"></div>
      <div class="sig-caption">${lang === 'en' ? 'Approval Signature & Date' : 'Onay İmzası ve Tarih'}</div>
    </div>
  </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8" />
<title>${esc(reportHeadline)} — ${esc(cellName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 28px auto; max-width: 900px; padding: 0 20px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid ${pal.primary}; padding-bottom: 14px; margin-bottom: 18px; gap: 16px; }
  .badge { display: inline-block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; padding: 2px 8px; border-radius: 999px; background: #f1f5f9; color: ${pal.heading}; border: 1px solid #cbd5e1; margin-bottom: 6px; }
  .title { font-size: 21px; font-weight: 800; color: #0f172a; margin: 0; }
  .sub { font-size: 12px; color: #475569; margin-top: 4px; }
  .digest { font-family: monospace; font-size: 11px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px; text-align: right; white-space: nowrap; }
  .grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 14px 0; }
  .card { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 12px; background: #f8fafc; }
  .card .k { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; font-weight: 700; }
  .card .v { font-size: 15px; font-weight: 800; margin-top: 3px; font-family: monospace; }
  .pass { color: #059669; border-color: #6ee7b7; background: #ecfdf5; }
  .fail { color: #dc2626; border-color: #fca5a5; background: #fef2f2; }
  .warn { color: #d97706; border-color: #fcd34d; background: #fffbeb; }
  .meta { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 14px; font-size: 12px; margin-bottom: 14px; background: #f8fafc; padding: 12px 14px; border-radius: 10px; border: 1px solid #e2e8f0; }
  .notes { font-size: 12px; line-height: 1.55; background: #f8fafc; border-left: 3px solid ${pal.primary}; padding: 10px 14px; border-radius: 0 8px 8px 0; color: #334155; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; font-family: monospace; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 700; }
  h3 { font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.04em; color: ${pal.heading}; margin: 18px 0 6px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
  .sig-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; margin-top: 24px; page-break-inside: avoid; }
  .sig-box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px 14px; background: #fafafa; }
  .sig-role { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; font-weight: 700; }
  .sig-name { font-size: 13px; font-weight: 700; color: #0f172a; margin-top: 3px; }
  .sig-line { border-bottom: 1px dashed #94a3b8; height: 28px; margin-top: 8px; }
  .sig-caption { font-size: 10px; color: #64748b; margin-top: 4px; }
  .footer { margin-top: 22px; font-size: 10.5px; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 10px; }
  @media print { body { margin: 8mm; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="badge">${isPro ? (lang === 'en' ? 'Engineering Sign-Off' : 'Mühendislik Sign-Off') : lang === 'en' ? 'Academic Lab Sign-Off' : 'Akademik Lab Sign-Off'}</div>
      <h1 class="title">${esc(reportHeadline)}</h1>
      <div class="sub">${esc(subtitleParts.join(' · ') || cellName)}</div>
    </div>
    <div class="digest">
      <div><b>Verify Hash:</b> ${hash}</div>
      <div>${esc(dateStr)}</div>
    </div>
  </div>

  <div class="meta">
    <div><b>${esc(authorLabel)}:</b> ${esc(meta.authorName)} ${meta.authorIdOrRev.trim() ? `(${esc(idLabel)}: ${esc(meta.authorIdOrRev)})` : ''}</div>
    <div><b>${esc(reviewerLabel)}:</b> ${esc(meta.reviewerName || '—')}</div>
    ${meta.organization.trim() ? `<div><b>${esc(orgLabel)}:</b> ${esc(meta.organization)}</div>` : ''}
    <div><b>Cell Name:</b> <code>${esc(cellName)}</code> ${instanceCount > 0 ? `(${instanceCount} SREF/AREF)` : ''}</div>
    <div><b>Process PDK:</b> ${esc(tech.name)} (1λ = ${Math.round(tech.lambdaUm * 1000)}nm, VDD = ${vddVoltage}V)</div>
    <div><b>Die Footprint:</b> ${dieW} × ${dieH} µm (${dieArea} µm²) · ${extraction.mosfets.length} MOSFETs, ${extraction.nets.length} Nets</div>
  </div>

  ${scorecardBlock}
  ${electricalBlock}
  ${notesBlock}
  ${svgBlock}
  ${mosTableBlock}
  ${signatureBlock}

  <div class="footer">
    <span>Generated with VLSI Studio v${APP_VERSION}${meta.organization.trim() ? ` · ${esc(meta.organization)}` : ''}</span>
    <span>Integrity Digest: <b>${hash}</b></span>
  </div>
</body>
</html>`;
}
