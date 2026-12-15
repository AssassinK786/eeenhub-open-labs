import {
  CellDefinition,
  CellInstance,
  ExtractedMosfet,
  ExtractedNet,
  ExtractedPassive,
  Language,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import { EXAMPLE_CELLS } from '../data/exampleLayouts';
import { TECH_PRESETS } from '../data/defaultTech';
import { extractLayout } from './extractor';
import { flattenHierarchy } from './hierarchyEngine';
import {
  buildReferenceNetlistFromExtraction,
  parseSpiceReferenceNetlist,
  parseSpiceReferencePassives,
  runLvsVerification,
} from './lvsEngine';
import { runSignoffSuite } from './signoffEngine';
import { analyzeAnalogSense, AnalogSenseReport } from './analogSenseEngine';
import type {
  AnalogMnaOptions,
  DcOpResult,
  TranSimConfig,
} from './spiceSimulator';
import type {
  NgspiceAcBodeResult,
  NgspiceDcSweepResult,
  NgspiceTranResult,
} from './ngspiceCore';

export type ArenaTier = 'foundation' | 'analog' | 'master';
export type ArenaMedal = 'none' | 'bronze' | 'silver' | 'gold' | 'grandmaster';
export type ArenaCraftMode = 'pure_manual' | 'assisted';
export type ArenaSimKind = 'dc_inv' | 'tran_nand' | 'op_mirror' | 'sense_diffpair' | 'ac_ota_xtalk' | 'ac_ota' | 'ac_miller';

export interface ArenaGateResult {
  id: string;
  labelEn: string;
  labelTr: string;
  passed: boolean;
  required: boolean;
  measured: string;
  target: string;
}

export interface ArenaVerificationResult {
  challengeId: string;
  passed: boolean;
  medal: ArenaMedal;
  score: number; // 0..1000 deterministic composite score
  dieAreaLambda2: number;
  dieAreaUm2: number;
  mosCount: number;
  drcCount: number;
  hardSignoffCount: number;
  lvsStatus: string;
  artistryScore: number;
  criticalCcFf: number;
  craftMode: ArenaCraftMode;
  /** Official elapsed solve time in seconds (frozen on BSIM4 pass) */
  elapsedSec?: number;
  simVerified: boolean;
  gates: ArenaGateResult[];
  metrics: {
    vmV?: number;
    tpdPs?: number | null;
    mirrorRatio?: number;
    centroidDistUm?: number;
    dummyScore?: number;
    deltaCapFf?: number;
    criticalCcFf?: number;
    dcGainDb?: number;
    ugbMhz?: number;
    phaseMarginDeg?: number;
    iddUa?: number;
  };
  verifiedAtIso: string;
}

export interface ArenaChallengeDef {
  id: string;
  level: number;
  tier: ArenaTier;
  cellName: string;
  titleEn: string;
  titleTr: string;
  subtitleEn: string;
  subtitleTr: string;
  briefEn: string;
  briefTr: string;
  hintEn: string;
  hintTr: string;
  autoAnalogSense: boolean;
  simKind: ArenaSimKind;
  lvsSizeTolPercent: number;
  /** Benchmark die area (lambda^2) for Bronze / Silver / Gold / Grandmaster area bonus */
  refAreaLambda2: number;
  goldAreaLambda2: number;
  /** Target thresholds shown in UI & enforced by referee */
  targets: {
    vmMinV?: number;
    vmMaxV?: number;
    maxTpdPs?: number;
    maxAreaLambda2?: number;
    mirrorRatioMin?: number;
    mirrorRatioMax?: number;
    maxCentroidUm?: number;
    minDummyScore?: number;
    maxDeltaCapFf?: number;
    maxCriticalCcFf?: number;
    minGainDb?: number;
    minUgbMhz?: number;
    minPhaseMarginDeg?: number;
    minArtistryScore?: number;
  };
  buildStarter: () => {
    boxes: LayoutBox[];
    labels: LayoutLabel[];
    goldenSpiceNetlist: string;
  };
}

export interface ArenaBsim4Runner {
  runDcSweep: (payload: {
    mosfets: ExtractedMosfet[];
    nets: ExtractedNet[];
    passives?: ExtractedPassive[];
    tech: TechFile;
    sweepInput: string;
    primaryOutput: string;
    fixedInputs: Record<string, number>;
    vddVoltage: number;
    steps?: number;
    mnaOpts?: AnalogMnaOptions;
  }) => Promise<NgspiceDcSweepResult>;
  runTransient: (payload: {
    mosfets: ExtractedMosfet[];
    nets: ExtractedNet[];
    passives?: ExtractedPassive[];
    tech: TechFile;
    config: TranSimConfig;
  }) => Promise<NgspiceTranResult>;
  runOp: (payload: {
    mosfets: ExtractedMosfet[];
    nets: ExtractedNet[];
    passives?: ExtractedPassive[];
    tech: TechFile;
    fixedInputs: Record<string, number>;
    vddVoltage: number;
    loadCapFf: number;
    primaryOutNet?: string;
    mnaOpts?: AnalogMnaOptions;
  }) => Promise<DcOpResult>;
  runAcBode: (payload: {
    mosfets: ExtractedMosfet[];
    nets: ExtractedNet[];
    passives?: ExtractedPassive[];
    tech: TechFile;
    acInput: string;
    acOutput: string;
    fixedInputs: Record<string, number>;
    vddVoltage: number;
    loadCapFf: number;
    isDifferential?: boolean;
    invInputNet?: string;
    fStartHz?: number;
    fStopHz?: number;
    ptsPerDec?: number;
    mnaOpts?: AnalogMnaOptions;
  }) => Promise<NgspiceAcBodeResult>;
}

export interface ArenaSubmissionFile {
  schema: 'vlsi-studio-arena-v1';
  challengeId: string;
  playerName: string;
  affiliation: string;
  submittedAtIso: string;
  techId: string;
  craftMode: ArenaCraftMode;
  elapsedSec?: number;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
  claimedResult: {
    passed: boolean;
    medal: ArenaMedal;
    score: number;
    dieAreaUm2: number;
    artistryScore: number;
  };
}

export interface JudgeEntry {
  id: string;
  fileName: string;
  playerName: string;
  affiliation: string;
  challengeId: string;
  submittedAtIso: string;
  craftMode: ArenaCraftMode;
  elapsedSec?: number;
  claimedScore: number;
  claimedMedal: ArenaMedal;
  verified: ArenaVerificationResult | null;
  tampered: boolean;
  error?: string;
}

export interface ArenaLevelRecord {
  bestMedal: ArenaMedal;
  bestScore: number;
  bestAreaUm2: number;
  bestTimeSec?: number;
  bestCraftMode: ArenaCraftMode;
  completedAtIso: string;
}

/** Format elapsed seconds cleanly as MM:SS (or MM:SS.d for official verified finishes) */
export function formatArenaTime(sec?: number | null, showTenths = false): string {
  if (sec === undefined || sec === null || !Number.isFinite(sec) || sec < 0) return '—';
  const totalTenths = Math.round(sec * 10);
  const mins = Math.floor(totalTenths / 600);
  const remTenths = totalTenths % 600;
  const wholeSecs = Math.floor(remTenths / 10);
  const tenths = remTenths % 10;
  const mm = String(mins).padStart(2, '0');
  const ss = String(wholeSecs).padStart(2, '0');
  return showTenths ? `${mm}:${ss}.${tenths}` : `${mm}:${ss}`;
}

export interface ArenaProgressStore {
  playerName: string;
  affiliation: string;
  records: Record<string, ArenaLevelRecord>;
}

export const ARENA_STORAGE_KEY = 'vlsi-studio-arena-v1';

const MEDAL_RANK: Record<ArenaMedal, number> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
  grandmaster: 4,
};

function cloneBoxes(boxes: LayoutBox[]): LayoutBox[] {
  return boxes.map((b) => ({ ...b }));
}

function cloneLabels(labels: LayoutLabel[]): LayoutLabel[] {
  return labels.map((l) => ({ ...l }));
}

function getExampleOrThrow(id: string) {
  const found = EXAMPLE_CELLS.find((e) => e.id === id);
  if (!found) throw new Error(`Missing built-in example ${id}`);
  return found;
}

/** Compute exact physical silicon bounding-box area in lambda^2 (ignores decorative empty space). */
export function computeDieAreaLambda2(boxes: LayoutBox[]): number {
  if (boxes.length === 0) return 0;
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
  if (!Number.isFinite(minX)) return 0;
  return Math.max(1, Math.round((maxX - minX) * (maxY - minY)));
}

export function computeDieAreaUm2(boxes: LayoutBox[], tech: TechFile): number {
  const l2 = computeDieAreaLambda2(boxes);
  return Number((l2 * tech.lambdaUm * tech.lambdaUm).toFixed(2));
}

// ---- STARTER LAYOUT BUILDERS FOR ALL 7 CHALLENGES ----

function buildLv1StarterInverter() {
  // Intentionally skewed & oversized CMOS inverter (strong NMOS W=12λ vs weak PMOS W=4λ -> VM ~ 0.65V < 0.78V!)
  // Player must rebalance PMOS/NMOS sizing to center VM ~ 0.90V AND compact die area!
  const boxes: LayoutBox[] = [
    { id: 'a1-nw', layer: 'nwell', x1: 0, y1: 22, x2: 34, y2: 46 },
    { id: 'a1-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 34, y2: 4 },
    { id: 'a1-vdd', layer: 'metal1', x1: 0, y1: 40, x2: 34, y2: 44 },
    { id: 'a1-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
    { id: 'a1-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
    { id: 'a1-ntap', layer: 'ntap', x1: 2, y1: 40, x2: 6, y2: 44 },
    { id: 'a1-ntap-c', layer: 'contact', x1: 3, y1: 41, x2: 5, y2: 43 },
    // Oversized NMOS (W = 12λ: y=6..18) vs tiny PMOS (W = 4λ: y=30..34)
    { id: 'a1-ndiff', layer: 'ndiff', x1: 10, y1: 6, x2: 24, y2: 18 },
    { id: 'a1-pdiff', layer: 'pdiff', x1: 10, y1: 30, x2: 24, y2: 34 },
    { id: 'a1-poly-g', layer: 'poly', x1: 16, y1: 4, x2: 18, y2: 36 },
    { id: 'a1-poly-in', layer: 'poly', x1: 4, y1: 21, x2: 18, y2: 25 },
    { id: 'a1-in-c', layer: 'contact', x1: 5, y1: 22, x2: 7, y2: 24 },
    { id: 'a1-in-m1', layer: 'metal1', x1: 4, y1: 21, x2: 8, y2: 25 },
    { id: 'a1-ns-c', layer: 'contact', x1: 11, y1: 11, x2: 13, y2: 13 },
    { id: 'a1-ns-m1', layer: 'metal1', x1: 10, y1: 0, x2: 14, y2: 14 },
    { id: 'a1-ps-c', layer: 'contact', x1: 11, y1: 31, x2: 13, y2: 33 },
    { id: 'a1-ps-m1', layer: 'metal1', x1: 10, y1: 30, x2: 14, y2: 44 },
    { id: 'a1-nd-c', layer: 'contact', x1: 21, y1: 11, x2: 23, y2: 13 },
    { id: 'a1-pd-c', layer: 'contact', x1: 21, y1: 31, x2: 23, y2: 33 },
    { id: 'a1-out-m1', layer: 'metal1', x1: 20, y1: 10, x2: 26, y2: 34 },
  ];
  const labels: LayoutLabel[] = [
    { id: 'a1-l-vdd', text: 'VDD', x: 4, y: 42, layer: 'metal1' },
    { id: 'a1-l-gnd', text: 'GND', x: 4, y: 2, layer: 'metal1' },
    { id: 'a1-l-in', text: 'IN', x: 6, y: 23, layer: 'metal1' },
    { id: 'a1-l-out', text: 'OUT', x: 23, y: 22, layer: 'metal1' },
  ];
  const goldenSpiceNetlist = [
    '* Silicon Arena Lv1 — CMOS Inverter Golden Reference',
    'M1 OUT IN GND GND NMOS W=6 L=2',
    'M2 OUT IN VDD VDD PMOS W=12 L=2',
  ].join('\n');
  return { boxes, labels, goldenSpiceNetlist };
}

function buildLv2StarterNand2() {
  // Clean 0-DRC NAND2 stretched slightly wide so player can optimize compact area & speed!
  const ex = getExampleOrThrow('cmos_nand2');
  const boxes = cloneBoxes(ex.boxes);
  // Add an intentional loose long output metal tail to stretch area + add extra output cap
  boxes.push({ id: 'a2-loose-stub', layer: 'metal1', x1: 26, y1: 16, x2: 44, y2: 19 });
  const labels = cloneLabels(ex.labels);
  const goldenSpiceNetlist = [
    '* Silicon Arena Lv2 — 2-Input CMOS NAND Golden Reference',
    'M1 N1 A GND GND NMOS W=6 L=2',
    'M2 Y B N1 GND NMOS W=6 L=2',
    'M3 Y A VDD VDD PMOS W=8 L=2',
    'M4 Y B VDD VDD PMOS W=8 L=2',
  ].join('\n');
  return { boxes, labels, goldenSpiceNetlist };
}

function buildLv3StarterMirror() {
  const ex = getExampleOrThrow('current_mirror_1to2');
  const tech = TECH_PRESETS[0];
  const ext = extractLayout(ex.boxes, ex.labels, tech, 'en');
  return {
    boxes: cloneBoxes(ex.boxes),
    labels: cloneLabels(ex.labels),
    goldenSpiceNetlist: buildReferenceNetlistFromExtraction(ext, 'ARENA_LV3_MIRROR'),
  };
}

function buildLv4StarterDiffPair() {
  // Side-by-side non-interdigitated NMOS diff pair (Δ = 1.35 µm, Dummy = 0).
  // Player converts to ABBA / 2D Quad Common-Centroid + adds flanking Dummy Poly gates!
  const boxes: LayoutBox[] = [
    { id: 'dp-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 52, y2: 4 },
    { id: 'dp-ptap', layer: 'ptap', x1: 24, y1: 0, x2: 28, y2: 4 },
    { id: 'dp-ptap-c', layer: 'contact', x1: 25, y1: 1, x2: 27, y2: 3 },
    // Shared-tail NMOS diff pair: M1 (left, gate=VIP, drain=D1) & M2 (right, gate=VIN, drain=D2)
    { id: 'dp-ndiff', layer: 'ndiff', x1: 8, y1: 14, x2: 44, y2: 24 },
    { id: 'dp-g1', layer: 'poly', x1: 16, y1: 8, x2: 18, y2: 26 },
    { id: 'dp-g2', layer: 'poly', x1: 34, y1: 8, x2: 36, y2: 26 },
    // VIP contact (left — cleanly 4λ above GND rail for 0 DRC)
    { id: 'dp-vip-p', layer: 'poly', x1: 4, y1: 8, x2: 18, y2: 12 },
    { id: 'dp-vip-c', layer: 'contact', x1: 5, y1: 9, x2: 7, y2: 11 },
    { id: 'dp-vip-m1', layer: 'metal1', x1: 4, y1: 8, x2: 8, y2: 12 },
    // VIN contact (right — cleanly 4λ above GND rail for 0 DRC)
    { id: 'dp-vin-p', layer: 'poly', x1: 34, y1: 8, x2: 48, y2: 12 },
    { id: 'dp-vin-c', layer: 'contact', x1: 45, y1: 9, x2: 47, y2: 11 },
    { id: 'dp-vin-m1', layer: 'metal1', x1: 44, y1: 8, x2: 48, y2: 12 },
    // Shared center TAIL contact
    { id: 'dp-tail-c', layer: 'contact', x1: 25, y1: 18, x2: 27, y2: 20 },
    { id: 'dp-tail-m1', layer: 'metal1', x1: 24, y1: 17, x2: 28, y2: 30 },
    // Outer drains D1 & D2
    { id: 'dp-d1-c', layer: 'contact', x1: 10, y1: 18, x2: 12, y2: 20 },
    { id: 'dp-d1-m1', layer: 'metal1', x1: 9, y1: 17, x2: 13, y2: 30 },
    { id: 'dp-d2-c', layer: 'contact', x1: 40, y1: 18, x2: 42, y2: 20 },
    { id: 'dp-d2-m1', layer: 'metal1', x1: 39, y1: 17, x2: 43, y2: 30 },
  ];
  const labels: LayoutLabel[] = [
    { id: 'dp-l-gnd', text: 'GND', x: 26, y: 2, layer: 'metal1' },
    { id: 'dp-l-vip', text: 'VIP', x: 6, y: 10, layer: 'metal1' },
    { id: 'dp-l-vin', text: 'VIN', x: 46, y: 10, layer: 'metal1' },
    { id: 'dp-l-tail', text: 'TAIL', x: 26, y: 28, layer: 'metal1' },
    { id: 'dp-l-d1', text: 'D1', x: 11, y: 28, layer: 'metal1' },
    { id: 'dp-l-d2', text: 'D2', x: 41, y: 28, layer: 'metal1' },
  ];
  const goldenSpiceNetlist = [
    '* Silicon Arena Lv4 — Matched NMOS Differential Pair Golden Reference',
    'M1 D1 VIP TAIL GND NMOS W=10 L=2',
    'M2 D2 VIN TAIL GND NMOS W=10 L=2',
  ].join('\n');
  return { boxes, labels, goldenSpiceNetlist };
}

function buildLv5StarterCrosstalkOta() {
  // 5T Diff OTA with an aggressive parallel digital CLK bus running right next to VIP & VOUT on M2 (huge C_c!)
  const ex = getExampleOrThrow('ota_5t_diff');
  const tech = TECH_PRESETS[0];
  const boxes = cloneBoxes(ex.boxes);
  const labels = cloneLabels(ex.labels);
  // Add long M2 CLK aggressor overlapping VIP & VOUT horizontally (massive vertical + lateral C_c!)
  boxes.push(
    { id: 'a5-clk-m2-top', layer: 'metal2', x1: 6, y1: 26, x2: 58, y2: 30 },
    { id: 'a5-clk-m2-r', layer: 'metal2', x1: 45, y1: 26, x2: 49, y2: 63 }
  );
  labels.push({ id: 'a5-l-clk', text: 'CLK', x: 32, y: 28, layer: 'metal2' });
  const otaBaseExt = extractLayout(ex.boxes, ex.labels, tech, 'en');
  return {
    boxes,
    labels,
    goldenSpiceNetlist: buildReferenceNetlistFromExtraction(otaBaseExt, 'ARENA_LV5_SILENT_OTA'),
  };
}

function buildLv6StarterOta() {
  const ex = getExampleOrThrow('ota_5t_diff');
  const tech = TECH_PRESETS[0];
  const ext = extractLayout(ex.boxes, ex.labels, tech, 'en');
  return {
    boxes: cloneBoxes(ex.boxes),
    labels: cloneLabels(ex.labels),
    goldenSpiceNetlist: buildReferenceNetlistFromExtraction(ext, 'ARENA_LV6_5T_OTA'),
  };
}

function buildLv7StarterMiller() {
  const ex = getExampleOrThrow('miller_opamp_2stg');
  const tech = TECH_PRESETS[0];
  const ext = extractLayout(ex.boxes, ex.labels, tech, 'en');
  return {
    boxes: cloneBoxes(ex.boxes),
    labels: cloneLabels(ex.labels),
    goldenSpiceNetlist: buildReferenceNetlistFromExtraction(ext, 'ARENA_LV7_MILLER_OPAMP'),
  };
}

export const ARENA_CHALLENGES: ArenaChallengeDef[] = [
  {
    id: 'lv1_first_silicon',
    level: 1,
    tier: 'foundation',
    cellName: 'ARENA_LV1_INVERTER',
    titleEn: 'First Silicon: Balanced Inverter',
    titleTr: 'İlk Silikon: Dengeli Evirici',
    subtitleEn: 'Center switching threshold VM ≈ VDD/2 & shrink die area',
    subtitleTr: 'Anahtarlama eşiğini VM ≈ VDD/2 yap ve çip alanını küçült',
    briefEn:
      'This starter CMOS Inverter is badly skewed (Wn=12λ vs Wp=4λ → VM ≈ 0.68V) and oversized. Resize the PMOS/NMOS active widths so BSIM4 .DC measures VM between 0.78V and 1.02V while keeping 0 DRC & LVS Clean, then compact the cell area for Gold!',
    briefTr:
      'Başlangıç CMOS Eviricisi dengesiz (Wn=12λ, Wp=4λ → VM ≈ 0.68V) ve gereksiz büyük. BSIM4 .DC ölçümünde VM değerini 0.78V–1.02V aralığına çekmek için PMOS/NMOS genişliklerini dengeleyin (0 DRC, LVS Temiz) ve Altın madalya için alanı sıkıştırın!',
    hintEn:
      'Widen the orange P+ Diffusion (Wp ≈ 10–14λ) and trim the green N+ Diffusion (Wn ≈ 6λ), then pull the VDD rail and right edge closer while respecting 0 DRC.',
    hintTr:
      'Turuncu P+ Difüzyonu genişletin (Wp ≈ 10–14λ), yeşil N+ Difüzyonu daraltın (Wn ≈ 6λ) ve 0 DRC koruyarak VDD hattını ile sağ kenarı yaklaştırın.',
    autoAnalogSense: false,
    simKind: 'dc_inv',
    lvsSizeTolPercent: 400,
    refAreaLambda2: 1564,
    goldAreaLambda2: 1080,
    targets: {
      vmMinV: 0.78,
      vmMaxV: 1.02,
    },
    buildStarter: buildLv1StarterInverter,
  },
  {
    id: 'lv2_compact_nand',
    level: 2,
    tier: 'foundation',
    cellName: 'ARENA_LV2_NAND2',
    titleEn: 'Compact Logic: High-Speed NAND2',
    titleTr: 'Kompakt Mantık: Hızlı NAND2',
    subtitleEn: 'Trim parasitic routing stub & beat BSIM4 propagation delay',
    subtitleTr: 'Parazitik tel uzantısını temizle ve BSIM4 gecikme hedefini geç',
    briefEn:
      'A stray output routing tail inflates this 2-input NAND gate to 1,848 λ² (above the 1,500 λ² die budget) and adds parasitic load. Trim the loose stub & compact the cell below 1,500 λ² while keeping 0 DRC, LVS Clean, and BSIM4 .TRAN t_pd ≤ 120 ps!',
    briefTr:
      'Gereksiz bir çıkış uzantısı bu 2-girişli NAND kapısının alanını 1,848 λ²’ye şişiriyor (hedef ≤ 1,500 λ²). Fazla Metal1 kuyruğunu temizleyip alanı 1,500 λ² altına çekin, 0 DRC, LVS Temiz ve BSIM4 .TRAN gecikmesi ≤ 120 ps hedefini geçin!',
    hintEn:
      'Delete or shrink the loose right-hand Metal1 tail on Y (x=26..44) to drop Die Area from 1,848 λ² down to ≤ 1,428 λ², then tighten rails for an even higher Gold/Grandmaster score!',
    hintTr:
      'Y çıkışındaki sağa uzanan fazla Metal1 kuyruğunu (x=26..44) silip alanı 1,848 λ²’den 1,428 λ²’ye indirin; daha yüksek Altın/Büyükusta puanı için hücreyi iyice sıkıştırın!',
    autoAnalogSense: false,
    simKind: 'tran_nand',
    lvsSizeTolPercent: 250,
    refAreaLambda2: 1850,
    goldAreaLambda2: 1440,
    targets: {
      maxAreaLambda2: 1500,
      maxTpdPs: 120,
    },
    buildStarter: buildLv2StarterNand2,
  },
  {
    id: 'lv3_precision_mirror',
    level: 3,
    tier: 'analog',
    cellName: 'ARENA_LV3_MIRROR',
    titleEn: 'Precision Ratio: 1:2 Current Mirror',
    titleTr: 'Hassas Oran: 1:2 Akım Aynası',
    subtitleEn: 'Protect outer diffusion edges with Dummy Poly & verify BSIM4 ratio',
    subtitleTr: 'Dış difüzyon kenarlarını Dummy Poly ile koru ve BSIM4 oranını doğrula',
    briefEn:
      'Outer fingers on this 1:2 current mirror suffer from lithographic microloading & STI (LOD) edge shift (Dummy = 0%). Add flanking Dummy Poly gates (Dummy ≥ 60%, Gold 100%) while keeping BSIM4 .OP I_out / I_ref ratio within 1.80–2.20, 0 DRC & LVS Clean!',
    briefTr:
      'Bu 1:2 akım aynasının dış parmakları aşındırma ve STI (LOD) kenar kaymasına açık (Dummy = %0). BSIM4 .OP I_out / I_ref oranını 1.80–2.20 arasında, 0 DRC & LVS Temiz koruyarak iki yana Dummy Poly kapılar ekleyin (Dummy ≥ 60%, Altın 100%)!',
    hintEn:
      'Place off-state Poly strips (2λ wide) flanking the left and right sides of the mirror array (within 10λ of the outer gates, tied to GND or cleanly outside active). Watch the amber [ ] brackets in Analog Sense disappear!',
    hintTr:
      'Ayna dizisinin sol ve sağ dışına (dış kapılara 10λ mesafede, 2λ genişliğinde) Dummy Poly şeritleri yerleştirin. Analog Sense içindeki kehribar [ ] kenar uyarılarının kaybolduğunu izleyin!',
    autoAnalogSense: true,
    simKind: 'op_mirror',
    lvsSizeTolPercent: 100,
    refAreaLambda2: 2400,
    goldAreaLambda2: 2100,
    targets: {
      mirrorRatioMin: 1.8,
      mirrorRatioMax: 2.2,
      minDummyScore: 60,
    },
    buildStarter: buildLv3StarterMirror,
  },
  {
    id: 'lv4_common_centroid',
    level: 4,
    tier: 'analog',
    cellName: 'ARENA_LV4_DIFFPAIR',
    titleEn: 'Cancel the Gradient: Common-Centroid',
    titleTr: 'Gradyanı Sıfırla: Common-Centroid',
    subtitleEn: 'Achieve CC Lock (Δ ≤ 0.25 µm) & Dummy Poly LOD protection',
    subtitleTr: 'CC Kilit (Δ ≤ 0.25 µm) ve Dummy Poly LOD korumasına ulaş',
    briefEn:
      'Side-by-side differential pairs suffer from cross-die thermal & oxide gradients (Δ = 1.35 µm). Split & interdigitate the pair into an ABBA or 2D Quad Common-Centroid array (Δ ≤ 0.25 µm, Dummy ≥ 80%, ΔC ≤ 0.35 fF) with 0 DRC & LVS Clean!',
    briefTr:
      'Yan yana dizili fark çiftleri çip üstü sıcaklık ve oksit gradyanlarından ofset yer (Δ = 1.35 µm). Çifti ABBA veya 2B Quad Common-Centroid dizilimine çevirin (Δ ≤ 0.25 µm, Dummy ≥ 80%, ΔC ≤ 0.35 fF, 0 DRC & LVS Temiz)!',
    hintEn:
      'You can draw ABBA fingers manually (VIP – VIN – VIN – VIP with shared TAIL) OR explore + PDK → Diff Pair (ABBA) with Dummy Gates enabled and wire D1, D2, VIP, VIN, TAIL, GND cleanly!',
    hintTr:
      'Parmakları elle ABBA (VIP – VIN – VIN – VIP, ortak TAIL) dizebilir ya da + PDK → Diff Pair (ABBA, Dummy Gates açık) yerleştirip D1, D2, VIP, VIN, TAIL, GND etiketlerini bağlayabilirsiniz!',
    autoAnalogSense: true,
    simKind: 'sense_diffpair',
    lvsSizeTolPercent: 300,
    refAreaLambda2: 3600,
    goldAreaLambda2: 2600,
    targets: {
      maxCentroidUm: 0.25,
      minDummyScore: 80,
      maxDeltaCapFf: 0.35,
    },
    buildStarter: buildLv4StarterDiffPair,
  },
  {
    id: 'lv5_silent_routing',
    level: 5,
    tier: 'analog',
    cellName: 'ARENA_LV5_SILENT_OTA',
    titleEn: 'Silent Routing: Crosstalk Shielding',
    titleTr: 'Sessiz Yollar: Crosstalk Zırhlama',
    subtitleEn: 'Eliminate noisy CLK coupling onto sensitive analog VIP/VOUT nodes',
    subtitleTr: 'Gürültülü CLK hattının hassas VIP/VOUT düğümlerine kuplajını kes',
    briefEn:
      'A digital CLK bus on Metal2 runs directly over the sensitive VIP gate and VOUT drain of this 5T OTA (critical C_c ≈ 0.55 fF glowing pink in Analog Sense!). Reroute CLK cleanly outside the analog core (keeping the CLK label on metal) to slash critical C_c ≤ 0.25 fF while preserving BSIM4 Gain ≥ 22 dB, 0 DRC & LVS Clean!',
    briefTr:
      'Metal2 üzerindeki dijital CLK hattı bu 5T OTA’nın hassas VIP ve VOUT düğümlerinin tam üstünden geçiyor (Analog Sense’te kritik C_c ≈ 0.55 fF!). CLK etiketini koruyarak hattı analog çekirdek dışına taşıyın: kritik C_c ≤ 0.25 fF, BSIM4 Kazanç ≥ 22 dB, 0 DRC & LVS Temiz!',
    hintEn:
      'Select the purple Metal2 CLK aggressor bars overlapping VIP & VOUT and move/reroute CLK along a quiet margin away from VIP, VIN, and VOUT (watch the pink C_c arcs drop live!).',
    hintTr:
      'VIP ve VOUT üstünden geçen mor Metal2 CLK yollarını seçip analog çekirdekten uzağa (ör. üst veya alt kenara) taşıyın — pembe C_c yaylarının anında düştüğünü göreceksiniz!',
    autoAnalogSense: true,
    simKind: 'ac_ota_xtalk',
    lvsSizeTolPercent: 200,
    refAreaLambda2: 5600,
    goldAreaLambda2: 5000,
    targets: {
      maxCriticalCcFf: 0.25,
      minGainDb: 22,
    },
    buildStarter: buildLv5StarterCrosstalkOta,
  },
  {
    id: 'lv6_ota_gain_arena',
    level: 6,
    tier: 'analog',
    cellName: 'ARENA_LV6_5T_OTA',
    titleEn: 'Analog Gain Arena: 5T Diff-Pair OTA',
    titleTr: 'Analog Kazanç Arenası: 5T Fark OTA',
    subtitleEn: 'Master symmetry, dummy edges & BSIM4 .AC gain-bandwidth',
    subtitleTr: 'Simetri, dummy kenarlar ve BSIM4 .AC kazanç-bant genişliğini fethet',
    briefEn:
      'Upgrade this 5-Transistor CMOS OTA from baseline (Artistry 68/100, Dummy 0%) to tape-out artistry: achieve Analog Sense ≥ 78 (Gold ≥ 88), BSIM4 .AC DC Gain ≥ 24 dB, UGB ≥ 30 MHz with inter-net C_c PEX active, 0 DRC & LVS Clean!',
    briefTr:
      'Bu 5-Transistörlü CMOS OTA’yı başlangıç seviyesinden (68/100, Dummy %0) ustalık düzeyine çıkarın: Analog Sense ≥ 78 (Altın ≥ 88), hatlar arası C_c PEX aktifken BSIM4 .AC DC Kazanç ≥ 24 dB, UGB ≥ 30 MHz, 0 DRC & LVS Temiz!',
    hintEn:
      'Add flanking Dummy Poly strips on the left & right sides of both the PMOS mirror and NMOS diff pair to jump Dummy score toward 100%, and balance the VOUT / diode routes!',
    hintTr:
      'Hem PMOS aynası hem NMOS fark çiftinin dış kenarlarına Dummy Poly şeritleri ekleyerek Dummy puanını 100’e yaklaştırın ve simetrik hatlarla ΔC dengesini iyileştirin!',
    autoAnalogSense: true,
    simKind: 'ac_ota',
    lvsSizeTolPercent: 200,
    refAreaLambda2: 5400,
    goldAreaLambda2: 4950,
    targets: {
      minGainDb: 24,
      minUgbMhz: 30,
      minArtistryScore: 78,
    },
    buildStarter: buildLv6StarterOta,
  },
  {
    id: 'lv7_miller_grandmaster',
    level: 7,
    tier: 'master',
    cellName: 'ARENA_LV7_MILLER_OPAMP',
    titleEn: 'Grandmaster: 2-Stage Miller Op-Amp',
    titleTr: 'Büyükusta: 2-Katlı Miller Op-Amp',
    subtitleEn: '50+ dB gain, ≥50° phase margin & high Analog Artistry under C_c PEX',
    subtitleTr: 'C_c PEX altında 45+ dB kazanç, ≥50° faz payı ve yüksek Analog Artistry',
    briefEn:
      'The ultimate analog craft test. Elevate this Two-Stage Miller CMOS Op-Amp (OTA + CS + MIM C_c + Poly R_z) to Analog Sense ≥ 76 (Gold ≥ 86) while verifying BSIM4 .AC DC Gain ≥ 45 dB and Phase Margin ≥ 50° under full inter-net C_c PEX, 0 DRC & LVS Clean!',
    briefTr:
      'Nihai analog zanaat sınavı. Bu İki Katlı Miller CMOS Op-Amp’i (OTA + CS + MIM C_c + Poly R_z) tam C_c PEX altında BSIM4 .AC Kazanç ≥ 45 dB, Faz Payı ≥ 50°, Analog Sense ≥ 76 (Altın ≥ 86), 0 DRC & LVS Temiz seviyesine taşıyın!',
    hintEn:
      'Protect outer transistor edges across Stage 1 and Stage 2 with flanking Dummy Poly strips, keep the VBIAS mirror tidy, and keep MIM C_c / R_z routing intact for clean pole splitting!',
    hintTr:
      '1. ve 2. kattaki dış transistör kenarlarını Dummy Poly şeritlerle koruyun, VBIAS aynasını ve MIM C_c / R_z kompanzasyon yollarını temiz tutun!',
    autoAnalogSense: true,
    simKind: 'ac_miller',
    lvsSizeTolPercent: 200,
    refAreaLambda2: 11200,
    goldAreaLambda2: 10200,
    targets: {
      minGainDb: 45,
      minPhaseMarginDeg: 50,
      minArtistryScore: 76,
    },
    buildStarter: buildLv7StarterMiller,
  },
];

export function getArenaChallenge(id: string): ArenaChallengeDef | undefined {
  return ARENA_CHALLENGES.find((c) => c.id === id);
}

/** Instant 0ms local pre-check (DRC + Sign-Off + LVS + Analog Sense + Die Area) while drawing */
export function evaluateChallengeLocal(params: {
  challenge: ArenaChallengeDef;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances?: CellInstance[];
  cellLibrary?: Record<string, CellDefinition>;
  tech: TechFile;
  lang?: Language;
  craftMode?: ArenaCraftMode;
}): {
  extraction: ReturnType<typeof extractLayout>;
  analogSense: AnalogSenseReport;
  lvsStatus: string;
  drcCount: number;
  hardSignoffCount: number;
  dieAreaLambda2: number;
  dieAreaUm2: number;
  localGates: ArenaGateResult[];
  allLocalGatesPass: boolean;
} {
  const {
    challenge,
    boxes,
    labels,
    instances = [],
    cellLibrary = {},
    tech,
    lang = 'en',
  } = params;

  const flat = flattenHierarchy(boxes, labels, instances, cellLibrary);
  const extraction = extractLayout(flat.boxes, flat.labels, tech, lang);
  const signoff = runSignoffSuite(flat.boxes, extraction, tech, lang);
  const hardSignoffCount = signoff.issues.filter((i) => i.severity === 'error').length;
  const starter = challenge.buildStarter();
  const refDevices = parseSpiceReferenceNetlist(starter.goldenSpiceNetlist, tech);
  const refPassives = parseSpiceReferencePassives(starter.goldenSpiceNetlist);
  const lvs = runLvsVerification(
    refDevices,
    extraction,
    lang,
    challenge.lvsSizeTolPercent,
    refPassives,
    flat.boxes,
    flat.labels
  );
  const analogSense = analyzeAnalogSense(flat.boxes, extraction.mosfets, extraction.nets, tech);
  const dieAreaLambda2 = computeDieAreaLambda2(flat.boxes);
  const dieAreaUm2 = computeDieAreaUm2(flat.boxes, tech);

  const localGates: ArenaGateResult[] = [
    {
      id: 'drc',
      labelEn: 'Design Rules (DRC)',
      labelTr: 'Tasarım Kuralları (DRC)',
      passed: extraction.drcViolations.length === 0,
      required: true,
      measured: `${extraction.drcViolations.length} err`,
      target: '0 err',
    },
    {
      id: 'signoff',
      labelEn: 'Substrate & Tap ERC',
      labelTr: 'Substrat & Tap ERC',
      passed: hardSignoffCount === 0,
      required: true,
      measured: `${hardSignoffCount} err`,
      target: '0 err',
    },
    {
      id: 'lvs',
      labelEn: 'Schematic Match (LVS)',
      labelTr: 'Şematik Eşleşmesi (LVS)',
      passed: lvs.status === 'pass',
      required: true,
      measured: lvs.status === 'pass' ? 'CLEAN' : `${lvs.issues.length} issue`,
      target: 'CLEAN',
    },
  ];

  const t = challenge.targets;
  if (t.maxAreaLambda2 !== undefined) {
    localGates.push({
      id: 'area_budget',
      labelEn: 'Compact Die Area',
      labelTr: 'Kompakt Çip Alanı',
      passed: dieAreaLambda2 > 0 && dieAreaLambda2 <= t.maxAreaLambda2,
      required: true,
      measured: `${dieAreaLambda2} λ²`,
      target: `≤ ${t.maxAreaLambda2} λ²`,
    });
  }
  if (t.maxCentroidUm !== undefined) {
    const diffPair =
      analogSense.matchedPairs.find((p) => p.kind === 'diff_pair') ?? analogSense.matchedPairs[0];
    const distUm = diffPair ? diffPair.centroidDistUm : 99.9;
    localGates.push({
      id: 'centroid',
      labelEn: 'Common-Centroid Lock',
      labelTr: 'Common-Centroid Kilidi',
      passed: Boolean(diffPair) && distUm <= t.maxCentroidUm,
      required: true,
      measured: diffPair ? `Δ=${distUm.toFixed(2)} µm` : 'No pair',
      target: `≤ ${t.maxCentroidUm.toFixed(2)} µm`,
    });
  }
  if (t.minDummyScore !== undefined) {
    localGates.push({
      id: 'dummy',
      labelEn: 'Dummy Poly / LOD Edges',
      labelTr: 'Dummy Poly / LOD Kenarlar',
      passed: analogSense.dummyScore >= t.minDummyScore,
      required: true,
      measured: `${analogSense.dummyScore}%`,
      target: `≥ ${t.minDummyScore}%`,
    });
  }
  if (t.maxDeltaCapFf !== undefined) {
    const pair =
      analogSense.matchedPairs.find((p) => p.kind === 'diff_pair') ?? analogSense.matchedPairs[0];
    const dc = pair ? pair.deltaCapFf : 99.9;
    localGates.push({
      id: 'deltac',
      labelEn: 'Twin-Net ΔC Balance',
      labelTr: 'İkiz Hat ΔC Dengesi',
      passed: Boolean(pair) && dc <= t.maxDeltaCapFf,
      required: true,
      measured: pair ? `${dc.toFixed(2)} fF` : 'N/A',
      target: `≤ ${t.maxDeltaCapFf.toFixed(2)} fF`,
    });
  }
  if (t.maxCriticalCcFf !== undefined) {
    // Also verify CLK net still exists on Lv 5 so player cannot delete CLK to cheat!
    const hasClkNet = extraction.nets.some((n) => n.name.toUpperCase() === 'CLK');
    localGates.push({
      id: 'clk_present',
      labelEn: 'CLK Trace Preserved',
      labelTr: 'CLK Hattı Korundu',
      passed: hasClkNet,
      required: true,
      measured: hasClkNet ? 'Present' : 'Missing',
      target: 'Present',
    });
    localGates.push({
      id: 'xtalk',
      labelEn: 'Critical Coupling C_c',
      labelTr: 'Kritik Kuplaj C_c',
      passed: hasClkNet && analogSense.criticalCouplingCapFf <= t.maxCriticalCcFf,
      required: true,
      measured: `${analogSense.criticalCouplingCapFf.toFixed(2)} fF`,
      target: `≤ ${t.maxCriticalCcFf.toFixed(2)} fF`,
    });
  }
  if (t.minArtistryScore !== undefined) {
    localGates.push({
      id: 'artistry',
      labelEn: 'Analog Sense Artistry',
      labelTr: 'Analog Sense Skoru',
      passed: analogSense.artistryScore >= t.minArtistryScore,
      required: true,
      measured: `${analogSense.artistryScore}/100`,
      target: `≥ ${t.minArtistryScore}/100`,
    });
  }

  return {
    extraction,
    analogSense,
    lvsStatus: lvs.status,
    drcCount: extraction.drcViolations.length,
    hardSignoffCount,
    dieAreaLambda2,
    dieAreaUm2,
    localGates,
    allLocalGatesPass: localGates.every((g) => !g.required || g.passed),
  };
}

function assignMedal(score: number, passed: boolean): ArenaMedal {
  if (!passed) return 'none';
  if (score >= 920) return 'grandmaster';
  if (score >= 820) return 'gold';
  if (score >= 700) return 'silver';
  return 'bronze';
}

/** Official deterministic referee combining DRC + Sign-Off + LVS + Analog Sense + REAL ngspice-46 BSIM4.8! */
export async function evaluateChallengeWithBsim4(params: {
  challenge: ArenaChallengeDef;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances?: CellInstance[];
  cellLibrary?: Record<string, CellDefinition>;
  tech: TechFile;
  runner: ArenaBsim4Runner;
  lang?: Language;
  craftMode?: ArenaCraftMode;
  elapsedSec?: number;
}): Promise<ArenaVerificationResult> {
  const {
    challenge,
    boxes,
    labels,
    instances = [],
    cellLibrary = {},
    tech,
    runner,
    lang = 'en',
    craftMode = 'pure_manual',
    elapsedSec,
  } = params;

  const local = evaluateChallengeLocal({
    challenge,
    boxes,
    labels,
    instances,
    cellLibrary,
    tech,
    lang,
    craftMode,
  });

  const gates: ArenaGateResult[] = [...local.localGates];
  const metrics: ArenaVerificationResult['metrics'] = {
    dummyScore: local.analogSense.dummyScore,
    criticalCcFf: local.analogSense.criticalCouplingCapFf,
  };
  const firstPair =
    local.analogSense.matchedPairs.find((p) => p.kind === 'diff_pair') ??
    local.analogSense.matchedPairs[0];
  if (firstPair) {
    metrics.centroidDistUm = firstPair.centroidDistUm;
    metrics.deltaCapFf = firstPair.deltaCapFf;
  }

  const vdd = tech.defaultVdd || 1.8;
  const mosfets = local.extraction.mosfets;
  const nets = local.extraction.nets;
  const passives = local.extraction.passives ?? [];
  let simVerified = false;
  let perfBonus = 0; // 0..250 electrical performance margin bonus

  if (mosfets.length > 0) {
    if (challenge.simKind === 'dc_inv') {
      const dc = await runner.runDcSweep({
        mosfets,
        nets,
        passives,
        tech,
        sweepInput: 'IN',
        primaryOutput: 'OUT',
        fixedInputs: {},
        vddVoltage: vdd,
        steps: 61,
      });
      simVerified = dc.points.length >= 10;
      const vm = dc.metrics.vm;
      metrics.vmV = Number(vm.toFixed(3));
      const minV = challenge.targets.vmMinV ?? 0.78;
      const maxV = challenge.targets.vmMaxV ?? 1.02;
      const vmPass = simVerified && vm >= minV && vm <= maxV;
      gates.push({
        id: 'bsim4_vm',
        labelEn: 'BSIM4 .DC Threshold VM',
        labelTr: 'BSIM4 .DC Eşik VM',
        passed: vmPass,
        required: true,
        measured: `${vm.toFixed(3)} V`,
        target: `${minV.toFixed(2)}–${maxV.toFixed(2)} V`,
      });
      const errMv = Math.abs(vm - vdd * 0.5) * 1000;
      perfBonus = Math.max(0, Math.round(250 - errMv * 1.4));
    } else if (challenge.simKind === 'tran_nand') {
      const tran = await runner.runTransient({
        mosfets,
        nets,
        passives,
        tech,
        config: {
          supplyVdd: vdd,
          basePeriodNs: 1.0,
          durationNs: 2.0,
          stepPs: 10,
          riseTimePs: 40,
          loadCapFf: 15,
          primaryInputOverride: 'A',
          primaryOutputOverride: 'Y',
          pinStimuli: {
            A: { kind: 'unit_step', stepDelayNs: 0.4 },
            B: { kind: 'high' },
          },
          integrationMethod: 'trapezoidal',
        },
      });
      simVerified = tran.points.length >= 10;
      const tpd = tran.metrics.tpdPs ?? tran.metrics.tpHLPs ?? tran.metrics.tpLHPs;
      metrics.tpdPs = tpd !== null ? Number(tpd.toFixed(1)) : null;
      const maxTpd = challenge.targets.maxTpdPs ?? 120;
      const tpdPass = simVerified && tpd !== null && tpd > 0 && tpd <= maxTpd;
      gates.push({
        id: 'bsim4_tpd',
        labelEn: 'BSIM4 .TRAN Delay t_pd',
        labelTr: 'BSIM4 .TRAN Gecikme t_pd',
        passed: tpdPass,
        required: true,
        measured: tpd !== null ? `${tpd.toFixed(1)} ps` : 'No transition',
        target: `≤ ${maxTpd} ps`,
      });
      perfBonus = tpd !== null ? Math.max(0, Math.min(250, Math.round((maxTpd - tpd) * 2.5 + 100))) : 0;
    } else if (challenge.simKind === 'op_mirror') {
      const op = await runner.runOp({
        mosfets,
        nets,
        passives,
        tech,
        fixedInputs: {},
        vddVoltage: vdd,
        loadCapFf: 10,
        primaryOutNet: 'IOUT',
        mnaOpts: {
          currentSources: [{ node: 'IREF', currentAmps: 40e-6, direction: 'from_vdd' }],
          externalVddLoads: [{ node: 'IOUT', resOhm: 5000 }],
        },
      });
      simVerified = Object.keys(op.mosfetOps).length >= 2;
      let iRefUa = 0;
      let iOutUa = 0;
      for (const m of mosfets) {
        const mop = op.mosfetOps[m.id];
        if (!mop) continue;
        const dU = m.drainNet.toUpperCase();
        const sU = m.sourceNet.toUpperCase();
        if (dU === 'IREF' || sU === 'IREF') iRefUa += Math.abs(mop.idUa);
        else if (dU === 'IOUT' || sU === 'IOUT') iOutUa += Math.abs(mop.idUa);
      }
      const ratio = iRefUa > 0.1 ? iOutUa / iRefUa : 0;
      metrics.mirrorRatio = Number(ratio.toFixed(3));
      metrics.iddUa = Number(op.iddUa.toFixed(1));
      const rMin = challenge.targets.mirrorRatioMin ?? 1.8;
      const rMax = challenge.targets.mirrorRatioMax ?? 2.2;
      const ratioPass = simVerified && ratio >= rMin && ratio <= rMax;
      gates.push({
        id: 'bsim4_mirror',
        labelEn: 'BSIM4 .OP Ratio Iout/Iref',
        labelTr: 'BSIM4 .OP Oran Iout/Iref',
        passed: ratioPass,
        required: true,
        measured: ratio > 0 ? `${ratio.toFixed(2)}×` : 'No current',
        target: `${rMin.toFixed(2)}–${rMax.toFixed(2)}×`,
      });
      const err = Math.abs(ratio - 2.0);
      perfBonus = Math.max(0, Math.round(250 - err * 600));
    } else if (challenge.simKind === 'sense_diffpair') {
      // Verify symmetry + electrical DC operating balance via BSIM4 .OP (matched drain currents under identical bias!)
      const op = await runner.runOp({
        mosfets,
        nets,
        passives,
        tech,
        fixedInputs: { VIP: 0.9, VIN: 0.9 },
        vddVoltage: vdd,
        loadCapFf: 10,
        mnaOpts: {
          currentSources: [{ node: 'TAIL', currentAmps: 40e-6, direction: 'to_gnd' }],
          externalVddLoads: [
            { node: 'D1', resOhm: 10000 },
            { node: 'D2', resOhm: 10000 },
          ],
        },
      });
      simVerified = Object.keys(op.mosfetOps).length >= 2;
      const vD1 = op.nodeVoltages['D1'] ?? op.nodeVoltages['d1'] ?? 0;
      const vD2 = op.nodeVoltages['D2'] ?? op.nodeVoltages['d2'] ?? 0;
      const dDiffMv = Math.abs(vD1 - vD2) * 1000;
      gates.push({
        id: 'bsim4_dp_bal',
        labelEn: 'BSIM4 .OP Drain Balance',
        labelTr: 'BSIM4 .OP Drain Dengesi',
        passed: simVerified && dDiffMv <= 25,
        required: true,
        measured: `ΔVd=${dDiffMv.toFixed(1)} mV`,
        target: '≤ 25 mV',
      });
      perfBonus = Math.max(0, Math.round(250 - (metrics.centroidDistUm ?? 2) * 200));
    } else if (challenge.simKind === 'ac_ota_xtalk' || challenge.simKind === 'ac_ota') {
      const ac = await runner.runAcBode({
        mosfets,
        nets,
        passives,
        tech,
        acInput: 'VIP',
        invInputNet: 'VIN',
        isDifferential: true,
        acOutput: 'VOUT',
        fixedInputs: { VIP: 0.9, VIN: 0.9, VBIAS: 0.65 },
        vddVoltage: vdd,
        loadCapFf: 20,
        fStartHz: 1e3,
        fStopHz: 1e9,
        ptsPerDec: 8,
        mnaOpts: {
          couplingCaps: local.analogSense.couplingCaps,
        },
      });
      simVerified = ac.points.length >= 15;
      const gainDb = ac.metrics.dcGainDb;
      const ugbMhz = ac.metrics.postUgbwMHz ?? ac.metrics.preUgbwMHz ?? 0;
      metrics.dcGainDb = Number(gainDb.toFixed(1));
      metrics.ugbMhz = Number(ugbMhz.toFixed(1));
      metrics.iddUa = Number(ac.opResult.iddUa.toFixed(1));
      if (challenge.targets.minGainDb !== undefined) {
        gates.push({
          id: 'bsim4_gain',
          labelEn: 'BSIM4 .AC DC Gain (C_c PEX)',
          labelTr: 'BSIM4 .AC DC Kazanç (C_c PEX)',
          passed: simVerified && gainDb >= challenge.targets.minGainDb,
          required: true,
          measured: `${gainDb.toFixed(1)} dB`,
          target: `≥ ${challenge.targets.minGainDb} dB`,
        });
      }
      if (challenge.targets.minUgbMhz !== undefined) {
        gates.push({
          id: 'bsim4_ugb',
          labelEn: 'BSIM4 .AC Unity-Gain BW',
          labelTr: 'BSIM4 .AC Birim Kazanç Bant Gen.',
          passed: simVerified && ugbMhz >= challenge.targets.minUgbMhz,
          required: true,
          measured: `${ugbMhz.toFixed(1)} MHz`,
          target: `≥ ${challenge.targets.minUgbMhz} MHz`,
        });
      }
      perfBonus = Math.max(
        0,
        Math.min(250, Math.round((gainDb - 18) * 8 + Math.min(100, ugbMhz)))
      );
    } else if (challenge.simKind === 'ac_miller') {
      const ac = await runner.runAcBode({
        mosfets,
        nets,
        passives,
        tech,
        acInput: 'VIP',
        invInputNet: 'VIN',
        isDifferential: true,
        acOutput: 'VOUT',
        fixedInputs: { VIP: 0.9, VIN: 0.9, VBIAS: 0.65 },
        vddVoltage: vdd,
        loadCapFf: 50,
        fStartHz: 1e2,
        fStopHz: 1e9,
        ptsPerDec: 8,
        mnaOpts: {
          couplingCaps: local.analogSense.couplingCaps,
        },
      });
      simVerified = ac.points.length >= 15;
      const gainDb = ac.metrics.dcGainDb;
      const pmDeg = ac.metrics.postPhaseMarginDeg ?? ac.metrics.prePhaseMarginDeg ?? 0;
      const ugbMhz = ac.metrics.postUgbwMHz ?? ac.metrics.preUgbwMHz ?? 0;
      metrics.dcGainDb = Number(gainDb.toFixed(1));
      metrics.phaseMarginDeg = Number(pmDeg.toFixed(1));
      metrics.ugbMhz = Number(ugbMhz.toFixed(1));
      metrics.iddUa = Number(ac.opResult.iddUa.toFixed(1));
      if (challenge.targets.minGainDb !== undefined) {
        gates.push({
          id: 'bsim4_gain',
          labelEn: 'BSIM4 .AC DC Gain (C_c PEX)',
          labelTr: 'BSIM4 .AC DC Kazanç (C_c PEX)',
          passed: simVerified && gainDb >= challenge.targets.minGainDb,
          required: true,
          measured: `${gainDb.toFixed(1)} dB`,
          target: `≥ ${challenge.targets.minGainDb} dB`,
        });
      }
      if (challenge.targets.minPhaseMarginDeg !== undefined) {
        gates.push({
          id: 'bsim4_pm',
          labelEn: 'BSIM4 .AC Phase Margin',
          labelTr: 'BSIM4 .AC Faz Payı',
          passed: simVerified && pmDeg >= challenge.targets.minPhaseMarginDeg,
          required: true,
          measured: `${pmDeg.toFixed(1)}°`,
          target: `≥ ${challenge.targets.minPhaseMarginDeg}°`,
        });
      }
      perfBonus = Math.max(
        0,
        Math.min(250, Math.round((gainDb - 40) * 5 + Math.min(120, pmDeg * 1.6)))
      );
    }
  }

  const passed = simVerified && gates.every((g) => !g.required || g.passed);

  // Deterministic 0..1000 Composite Score:
  //   - Base Gate Clearance: 400 pts (when all required gates pass, else partial credit capped < 450)
  //   - Die Area Efficiency: 0..200 pts (100% at <= goldAreaLambda2)
  //   - Analog Sense Artistry: 0..150 pts (scaled from 0..100 artistryScore)
  //   - Electrical BSIM4 Spec Margin: 0..250 pts
  const passedRatio = gates.length > 0 ? gates.filter((g) => g.passed).length / gates.length : 0;
  const basePts = passed ? 400 : Math.round(passedRatio * 340);
  const areaSpan = Math.max(100, challenge.refAreaLambda2 - challenge.goldAreaLambda2);
  const areaNorm = Math.max(
    0,
    Math.min(1.15, (challenge.refAreaLambda2 - local.dieAreaLambda2) / areaSpan)
  );
  const areaPts = Math.min(200, Math.round(60 + areaNorm * 140));
  const artistryPts = Math.round((local.analogSense.artistryScore / 100) * 150);
  const score = passed
    ? Math.min(1000, basePts + areaPts + artistryPts + perfBonus)
    : Math.min(490, basePts + Math.round((areaPts + artistryPts) * 0.35));

  const medal = assignMedal(score, passed);

  return {
    challengeId: challenge.id,
    passed,
    medal,
    score,
    dieAreaLambda2: local.dieAreaLambda2,
    dieAreaUm2: local.dieAreaUm2,
    mosCount: mosfets.length,
    drcCount: local.drcCount,
    hardSignoffCount: local.hardSignoffCount,
    lvsStatus: local.lvsStatus,
    artistryScore: local.analogSense.artistryScore,
    criticalCcFf: local.analogSense.criticalCouplingCapFf,
    craftMode,
    elapsedSec:
      elapsedSec !== undefined && Number.isFinite(elapsedSec)
        ? Number(Math.max(0, elapsedSec).toFixed(1))
        : undefined,
    simVerified,
    gates,
    metrics,
    verifiedAtIso: new Date().toISOString(),
  };
}

// ---- TAMPER-EVIDENT VERIFIABLE SUBMISSIONS & JUDGE RE-VERIFICATION ----

export function buildChallengeSubmission(params: {
  challengeId: string;
  playerName: string;
  affiliation: string;
  techId: string;
  craftMode: ArenaCraftMode;
  elapsedSec?: number;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
  result: ArenaVerificationResult;
}): ArenaSubmissionFile {
  return {
    schema: 'vlsi-studio-arena-v1',
    challengeId: params.challengeId,
    playerName: params.playerName.trim() || 'Anonymous Designer',
    affiliation: params.affiliation.trim() || 'EEENHUB Open Labs',
    submittedAtIso: params.result.verifiedAtIso,
    techId: params.techId,
    craftMode: params.craftMode,
    elapsedSec: params.result.elapsedSec,
    boxes: cloneBoxes(params.boxes),
    labels: cloneLabels(params.labels),
    instances: params.instances.map((i) => ({ ...i })),
    cellLibrary: params.cellLibrary,
    claimedResult: {
      passed: params.result.passed,
      medal: params.result.medal,
      score: params.result.score,
      dieAreaUm2: params.result.dieAreaUm2,
      artistryScore: params.result.artistryScore,
    },
  };
}

export function parseChallengeSubmission(rawJson: string): ArenaSubmissionFile {
  const parsed = JSON.parse(rawJson) as Partial<ArenaSubmissionFile>;
  if (parsed.schema !== 'vlsi-studio-arena-v1') {
    throw new Error('Invalid submission schema (expected vlsi-studio-arena-v1)');
  }
  if (!parsed.challengeId || !getArenaChallenge(parsed.challengeId)) {
    throw new Error(`Unknown Silicon Arena challenge ID: ${String(parsed.challengeId)}`);
  }
  if (!Array.isArray(parsed.boxes) || !Array.isArray(parsed.labels)) {
    throw new Error('Submission file is missing layout boxes/labels');
  }
  return {
    schema: 'vlsi-studio-arena-v1',
    challengeId: parsed.challengeId,
    playerName: String(parsed.playerName || 'Anonymous Designer').slice(0, 64),
    affiliation: String(parsed.affiliation || 'Independent').slice(0, 80),
    submittedAtIso: String(parsed.submittedAtIso || new Date().toISOString()),
    techId: String(parsed.techId || TECH_PRESETS[0].id),
    craftMode: parsed.craftMode === 'assisted' ? 'assisted' : 'pure_manual',
    elapsedSec:
      typeof parsed.elapsedSec === 'number' && Number.isFinite(parsed.elapsedSec)
        ? Math.max(0, parsed.elapsedSec)
        : undefined,
    boxes: parsed.boxes,
    labels: parsed.labels,
    instances: Array.isArray(parsed.instances) ? parsed.instances : [],
    cellLibrary:
      parsed.cellLibrary && typeof parsed.cellLibrary === 'object' ? parsed.cellLibrary : {},
    claimedResult: {
      passed: Boolean(parsed.claimedResult?.passed),
      medal: parsed.claimedResult?.medal ?? 'none',
      score: Number(parsed.claimedResult?.score ?? 0),
      dieAreaUm2: Number(parsed.claimedResult?.dieAreaUm2 ?? 0),
      artistryScore: Number(parsed.claimedResult?.artistryScore ?? 0),
    },
  };
}

/** Re-verifies a student/competitor submission from scratch via real DRC+LVS+BSIM4.8 and flags tampered claims! */
export async function verifyChallengeSubmissionWithBsim4(
  sub: ArenaSubmissionFile,
  fileName: string,
  runner: ArenaBsim4Runner,
  lang: Language = 'en'
): Promise<JudgeEntry> {
  const challenge = getArenaChallenge(sub.challengeId);
  if (!challenge) {
    return {
      id: `${fileName}-${Date.now()}`,
      fileName,
      playerName: sub.playerName,
      affiliation: sub.affiliation,
      challengeId: sub.challengeId,
      submittedAtIso: sub.submittedAtIso,
      craftMode: sub.craftMode,
      claimedScore: sub.claimedResult.score,
      claimedMedal: sub.claimedResult.medal,
      verified: null,
      tampered: true,
      error: `Unknown challenge: ${sub.challengeId}`,
    };
  }
  const tech = TECH_PRESETS.find((t) => t.id === sub.techId) ?? TECH_PRESETS[0];
  const verified = await evaluateChallengeWithBsim4({
    challenge,
    boxes: sub.boxes,
    labels: sub.labels,
    instances: sub.instances,
    cellLibrary: sub.cellLibrary,
    tech,
    runner,
    lang,
    craftMode: sub.craftMode,
    elapsedSec: sub.elapsedSec,
  });

  // Flag tampering if claimed score inflates beyond tiny rounding margin or claimed pass when failed
  const tampered =
    (sub.claimedResult.passed && !verified.passed) ||
    Math.abs(sub.claimedResult.score - verified.score) > 15;

  return {
    id: `${fileName}-${sub.playerName}-${sub.submittedAtIso}`,
    fileName,
    playerName: sub.playerName,
    affiliation: sub.affiliation,
    challengeId: sub.challengeId,
    submittedAtIso: sub.submittedAtIso,
    craftMode: sub.craftMode,
    elapsedSec: sub.elapsedSec,
    claimedScore: sub.claimedResult.score,
    claimedMedal: sub.claimedResult.medal,
    verified,
    tampered,
  };
}

// ---- LOCAL PROGRESS & CHESS-INSPIRED SILICON RATING (800 -> 2400 ELO) ----

export function loadArenaProgress(): ArenaProgressStore {
  try {
    const raw = localStorage.getItem(ARENA_STORAGE_KEY);
    if (!raw) {
      return { playerName: '', affiliation: '', records: {} };
    }
    const parsed = JSON.parse(raw) as Partial<ArenaProgressStore>;
    return {
      playerName: typeof parsed.playerName === 'string' ? parsed.playerName : '',
      affiliation: typeof parsed.affiliation === 'string' ? parsed.affiliation : '',
      records: parsed.records && typeof parsed.records === 'object' ? parsed.records : {},
    };
  } catch {
    return { playerName: '', affiliation: '', records: {} };
  }
}

export function saveArenaProgress(store: ArenaProgressStore): void {
  try {
    localStorage.setItem(ARENA_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota failures
  }
}

export function recordArenaResult(
  store: ArenaProgressStore,
  res: ArenaVerificationResult
): ArenaProgressStore {
  if (!res.passed) return store;
  const prev = store.records[res.challengeId];
  const isBetter =
    !prev ||
    res.score > prev.bestScore ||
    MEDAL_RANK[res.medal] > MEDAL_RANK[prev.bestMedal];
  const bestTimeSec =
    res.elapsedSec !== undefined
      ? prev?.bestTimeSec !== undefined
        ? Math.min(prev.bestTimeSec, res.elapsedSec)
        : res.elapsedSec
      : prev?.bestTimeSec;
  const nextRec: ArenaLevelRecord = isBetter
    ? {
        bestMedal: res.medal,
        bestScore: res.score,
        bestAreaUm2: res.dieAreaUm2,
        bestTimeSec,
        bestCraftMode: res.craftMode,
        completedAtIso: res.verifiedAtIso,
      }
    : {
        ...prev,
        bestAreaUm2: Math.min(prev.bestAreaUm2, res.dieAreaUm2),
        bestTimeSec,
      };
  const updated: ArenaProgressStore = {
    ...store,
    records: {
      ...store.records,
      [res.challengeId]: nextRec,
    },
  };
  saveArenaProgress(updated);
  return updated;
}

/** Computes a Chess-inspired Silicon Rating (800 beginner -> 2400 Grandmaster) across solved Arena levels */
export function computeSiliconElo(store: ArenaProgressStore): {
  elo: number;
  titleEn: string;
  titleTr: string;
  solvedCount: number;
} {
  let elo = 800;
  let solvedCount = 0;
  for (const ch of ARENA_CHALLENGES) {
    const rec = store.records[ch.id];
    if (!rec || rec.bestMedal === 'none') continue;
    solvedCount++;
    const weight = 140 + ch.level * 22; // Higher levels award bigger rating gains
    const medalMult =
      rec.bestMedal === 'grandmaster'
        ? 1.0
        : rec.bestMedal === 'gold'
          ? 0.85
          : rec.bestMedal === 'silver'
            ? 0.65
            : 0.45;
    elo += Math.round(weight * medalMult);
  }
  const clamped = Math.min(2400, elo);
  let titleEn = 'Silicon Apprentice';
  let titleTr = 'Silikon Çırağı';
  if (clamped >= 2150) {
    titleEn = 'Silicon Grandmaster';
    titleTr = 'Silikon Büyükustası';
  } else if (clamped >= 1800) {
    titleEn = 'Analog Master';
    titleTr = 'Analog Usta';
  } else if (clamped >= 1450) {
    titleEn = 'Layout Craftsman';
    titleTr = 'Serim Zanaatkârı';
  } else if (clamped >= 1100) {
    titleEn = 'Mask Engineer';
    titleTr = 'Maske Mühendisi';
  }
  return { elo: clamped, titleEn, titleTr, solvedCount };
}
