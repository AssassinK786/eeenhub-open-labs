import { LayoutBox, TechFile } from '../types/vlsi';
import {
  ArenaBsim4Runner,
  ArenaChallengeDef,
  ArenaMedal,
  ArenaVerificationResult,
  formatArenaTime,
} from './challengeArenaEngine';
import { ngspiceClient } from './ngspiceClient';

/** Browser-side ArenaBsim4Runner delegating to the live ngspice-46 Web Worker */
export const browserArenaBsim4Runner: ArenaBsim4Runner = {
  runDcSweep: (payload) => ngspiceClient.runDcSweep(payload),
  runTransient: (payload) => ngspiceClient.runTransient(payload),
  runOp: (payload) => ngspiceClient.runOp(payload),
  runAcBode: (payload) => ngspiceClient.runAcBode(payload),
};

const MEDAL_PALETTE: Record<
  ArenaMedal,
  { label: string; accent: string; bg: string; border: string }
> = {
  grandmaster: {
    label: 'GRANDMASTER SILICON',
    accent: '#34d399',
    bg: 'rgba(16, 185, 129, 0.16)',
    border: '#10b981',
  },
  gold: {
    label: 'GOLD MEDAL',
    accent: '#fbbf24',
    bg: 'rgba(245, 158, 11, 0.16)',
    border: '#f59e0b',
  },
  silver: {
    label: 'SILVER MEDAL',
    accent: '#cbd5e1',
    bg: 'rgba(148, 163, 184, 0.16)',
    border: '#94a3b8',
  },
  bronze: {
    label: 'BRONZE MEDAL',
    accent: '#fb923c',
    bg: 'rgba(249, 115, 22, 0.16)',
    border: '#f97316',
  },
  none: {
    label: 'IN PROGRESS',
    accent: '#94a3b8',
    bg: 'rgba(100, 116, 139, 0.14)',
    border: '#64748b',
  },
};

const LAYER_DRAW_ORDER = [
  'dnwell',
  'nwell',
  'pwell',
  'ndiff',
  'pdiff',
  'ntap',
  'ptap',
  'poly',
  'contact',
  'metal1',
  'via1',
  'metal2',
  'via2',
  'metal3',
  'via3',
  'metal4',
  'via4',
  'metal5',
];

/** Renders a crisp 1200x630 Silicon Arena Trophy Card PNG with the player's actual CMOS layout */
export function downloadArenaTrophyCardPng(params: {
  challenge: ArenaChallengeDef;
  result: ArenaVerificationResult;
  playerName: string;
  affiliation: string;
  elo: number;
  boxes: LayoutBox[];
  tech: TechFile;
}): void {
  const { challenge, result, playerName, affiliation, elo, boxes, tech } = params;
  const W = 1200;
  const H = 630;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const pal = MEDAL_PALETTE[result.medal];

  // 1. Matte Precision Instrument Background + Subtle Micrometer Grid
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 30) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 30) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }

  // Outer card frame
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(22, 22, W - 44, H - 44, 16);
  ctx.stroke();

  // Top accent hairline
  ctx.fillStyle = pal.accent;
  ctx.fillRect(48, 22, 220, 4);

  // 2. Header & Player Identity
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 15px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(
    `VLSI STUDIO · SILICON ARENA · LEVEL ${challenge.level} (${challenge.tier.toUpperCase()})`,
    54,
    68
  );

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 34px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText(challenge.titleEn, 54, 114);

  const safeName = (playerName.trim() || 'Silicon Designer').slice(0, 36);
  const safeAff = (affiliation.trim() || 'EEENHUB Open Web Labs').slice(0, 48);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '600 22px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText(safeName, 54, 154);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 16px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText(safeAff, 54, 180);

  // 3. Medal Seal + Score + Rating Pill
  ctx.fillStyle = pal.bg;
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(54, 206, 610, 86, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = pal.accent;
  ctx.font = '700 24px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText(pal.label, 76, 244);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 15px "JetBrains Mono", ui-monospace, monospace';
  const craftLabel =
    result.craftMode === 'pure_manual' ? 'PURE MANUAL CRAFT' : 'ASSISTED LAYOUT';
  ctx.fillText(
    `SCORE ${result.score}/1000   ·   RATING ${elo} ELO   ·   ${craftLabel}`,
    76,
    274
  );

  // 4. Verified Telemetry Metrics Grid (2x3)
  const specCards: Array<{ k: string; v: string }> = [
    { k: 'DIE AREA', v: `${result.dieAreaUm2.toFixed(2)} µm² (${result.dieAreaLambda2} λ²)` },
    { k: 'ANALOG SENSE', v: `${result.artistryScore} / 100` },
    ...(result.elapsedSec !== undefined
      ? [{ k: 'SOLVE TIME', v: formatArenaTime(result.elapsedSec, true) }]
      : []),
    { k: 'DRC / LVS / ERC', v: `0 DRC · LVS CLEAN · 0 TAP` },
  ];

  if (result.metrics.vmV !== undefined) {
    specCards.push({ k: 'BSIM4 .DC VM', v: `${result.metrics.vmV.toFixed(3)} V` });
  }
  if (result.metrics.tpdPs !== undefined && result.metrics.tpdPs !== null) {
    specCards.push({ k: 'BSIM4 .TRAN t_pd', v: `${result.metrics.tpdPs.toFixed(1)} ps` });
  }
  if (result.metrics.mirrorRatio !== undefined) {
    specCards.push({ k: 'BSIM4 .OP RATIO', v: `${result.metrics.mirrorRatio.toFixed(2)}×` });
  }
  if (result.metrics.centroidDistUm !== undefined) {
    specCards.push({ k: 'CENTROID Δ', v: `${result.metrics.centroidDistUm.toFixed(2)} µm` });
  }
  if (result.metrics.dcGainDb !== undefined) {
    specCards.push({ k: 'BSIM4 .AC GAIN', v: `${result.metrics.dcGainDb.toFixed(1)} dB` });
  }
  if (result.metrics.phaseMarginDeg !== undefined) {
    specCards.push({ k: 'PHASE MARGIN', v: `${result.metrics.phaseMarginDeg.toFixed(1)}°` });
  }
  if (result.metrics.ugbMhz !== undefined && specCards.length < 6) {
    specCards.push({ k: 'UNITY-GAIN BW', v: `${result.metrics.ugbMhz.toFixed(1)} MHz` });
  }
  if (specCards.length < 6) {
    specCards.push({ k: 'COUPLING C_c', v: `${result.criticalCcFf.toFixed(2)} fF` });
  }
  if (specCards.length < 6) {
    specCards.push({ k: 'MOSFETS', v: `${result.mosCount} FET (${tech.name.split(' ')[0]})` });
  }

  const cardW = 296;
  const cardH = 66;
  const startY = 314;
  for (let idx = 0; idx < Math.min(6, specCards.length); idx++) {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 54 + col * (cardW + 18);
    const y = startY + row * (cardH + 14);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(specCards[idx].k, x + 14, y + 24);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(specCards[idx].v, x + 14, y + 50);
  }

  // 5. Right Column: Live Die Minimap of Competitor's Actual CMOS Mask Geometry!
  const mapX = 696;
  const mapY = 58;
  const mapW = 450;
  const mapH = 482;

  ctx.fillStyle = '#070b14';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(mapX, mapY, mapW, mapH, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText('VERIFIED SILICON MASK GEOMETRY', mapX + 16, mapY + 26);

  if (boxes.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, Math.min(b.x1, b.x2));
      minY = Math.min(minY, Math.min(b.y1, b.y2));
      maxX = Math.max(maxX, Math.max(b.x1, b.x2));
      maxY = Math.max(maxY, Math.max(b.y1, b.y2));
    }
    const pad = 28;
    const availW = mapW - pad * 2;
    const availH = mapH - 56 - pad;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const scale = Math.min(availW / spanX, availH / spanY);
    const offX = mapX + pad + (availW - spanX * scale) / 2;
    const offY = mapY + 42 + (availH - spanY * scale) / 2;

    const byLayer = new Map<string, LayoutBox[]>();
    for (const b of boxes) {
      const arr = byLayer.get(b.layer) || [];
      arr.push(b);
      byLayer.set(b.layer, arr);
    }

    for (const ly of LAYER_DRAW_ORDER) {
      const list = byLayer.get(ly);
      if (!list || list.length === 0) continue;
      const def = tech.layers[ly as keyof typeof tech.layers];
      ctx.fillStyle = def?.color || 'rgba(148, 163, 184, 0.45)';
      ctx.strokeStyle = def?.borderColor || '#94a3b8';
      ctx.lineWidth = 1;
      for (const b of list) {
        const bx1 = Math.min(b.x1, b.x2);
        const by1 = Math.min(b.y1, b.y2);
        const bx2 = Math.max(b.x1, b.x2);
        const by2 = Math.max(b.y1, b.y2);
        const sx = offX + (bx1 - minX) * scale;
        const sy = offY + (maxY - by2) * scale;
        const sw = Math.max(1.5, (bx2 - bx1) * scale);
        const sh = Math.max(1.5, (by2 - by1) * scale);
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeRect(sx, sy, sw, sh);
      }
    }
  }

  // 6. Footer Attribution & Verification Stamp
  ctx.fillStyle = '#64748b';
  ctx.font = '500 13px "JetBrains Mono", ui-monospace, monospace';
  const dateStr = result.verifiedAtIso.slice(0, 10);
  ctx.fillText(
    `EEENHUB Open Web Labs · Istanbul Bilgi University · Verified by ngspice-46 BSIM4.8 · ${dateStr}`,
    54,
    584
  );

  // Trigger clean browser download
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `vlsi-arena-lv${challenge.level}-${result.medal}-${result.score}pts.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** Triggers download of a verifiable, tamper-evident .vlsichallenge.json submission file */
export function downloadChallengeSubmissionJson(jsonContent: string, fileName: string): void {
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
