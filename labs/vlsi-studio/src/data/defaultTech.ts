import { Language, LayerId, TechFile, TechLayerDef } from '../types/vlsi';

export const LAYER_ORDER: LayerId[] = [
  'nwell',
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
  'via5',
  'metal6',
];

export function getActiveLayersForTech(tech: TechFile): LayerId[] {
  const maxM = tech.maxMetalLayers ?? 6;
  const feol: LayerId[] = [
    'nwell',
    'ndiff',
    'pdiff',
    'ntap',
    'ptap',
    'poly',
    'contact',
    'metal1',
  ];
  const beolPairs: Array<[LayerId, LayerId]> = [
    ['via1', 'metal2'],
    ['via2', 'metal3'],
    ['via3', 'metal4'],
    ['via4', 'metal5'],
    ['via5', 'metal6'],
  ];
  for (let m = 2; m <= maxM && m - 2 < beolPairs.length; m++) {
    feol.push(beolPairs[m - 2][0], beolPairs[m - 2][1]);
  }
  return feol;
}

export function getLayerDisplayName(layer: TechLayerDef, lang: Language): string {
  return lang === 'en' ? layer.enName || layer.trName : layer.trName;
}

export function getLayerDescription(layer: TechLayerDef, lang: Language): string {
  return lang === 'en' ? layer.enDescription || layer.description : layer.description;
}

// ============================================================================
// 1. SkyWater 130nm Open-Source PDK (sky130A — Apache-2.0 Educational Deck, 1.8V)
// ============================================================================
export const SKY130_PRM_CONTENT = `* ====================================================================
* sky130.prm — Educational Lambda-Rule Model inspired by SkyWater 130nm OpenPDK
* Open-Source PDK Reference: Google / SkyWater sky130_fd_pr (Apache 2.0 License)
* Devices: nfet_01v8 / pfet_01v8 (1.8V Nominal, 1λ = 0.075um, Lmin = 0.15um)
* Compatible with standard SPICE & ngspice (BSIM3v3.1 LEVEL=49)
* NOTE: Simplified academic teaching deck — NOT for production sign-off.
* ====================================================================
.MODEL nfet_01v8 NMOS (                           LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 4.15E-9
+XJ      = 1.2E-7         NCH     = 2.1E17         VTH0    = 0.425
+K1      = 0.53           K2      = 0.01           K3      = 0
+U0      = 295.0          UA      = 1.1E-9         UB      = 1.8E-18
+VSAT    = 9.8E4          RDSW    = 165.0          RSH     = 120.0
+VOFF    = -0.095         NFACTOR = 1.9            PCLM    = 0.85
+CGDO    = 2.78E-10       CGSO    = 2.78E-10       CGBO    = 1.0E-12
+CJ      = 9.3E-4         PB      = 0.82           MJ      = 0.36
+CJSW    = 2.15E-10       PBSW    = 0.80           MJSW    = 0.21 )

.MODEL pfet_01v8 PMOS (                           LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 4.15E-9
+XJ      = 1.2E-7         NCH     = 3.4E17         VTH0    = -0.455
+K1      = 0.56           K2      = 0.015          K3      = 0
+U0      = 98.0           UA      = 1.4E-9         UB      = 1.2E-18
+VSAT    = 8.2E4          RDSW    = 290.0          RSH     = 197.0
+VOFF    = -0.092         NFACTOR = 1.8            PCLM    = 1.45
+CGDO    = 2.65E-10       CGSO    = 2.65E-10       CGBO    = 1.0E-12
+CJ      = 1.15E-3        PB      = 0.85           MJ      = 0.41
+CJSW    = 2.05E-10       PBSW    = 0.80           MJSW    = 0.26 )`;

// ============================================================================
// 2. GlobalFoundries 180nm MCU Open-Source PDK (gf180mcuD — Apache-2.0, 3.3V)
// ============================================================================
export const GF180MCU_PRM_CONTENT = `* ====================================================================
* gf180mcu.prm — Educational Model inspired by GlobalFoundries 180nm OpenPDK
* Open-Source PDK Reference: Google / GlobalFoundries gf180mcuD (Apache 2.0)
* Devices: nfet_03v3 / pfet_03v3 (3.3V Supply, 1λ = 0.10um)
* ====================================================================
.MODEL nfet_03v3 NMOS (                           LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 7.0E-9
+XJ      = 1.5E-7         NCH     = 1.8E17         VTH0    = 0.58
+K1      = 0.65           K2      = -0.015         U0      = 360.0
+VSAT    = 1.05E5         RDSW    = 190.0          RSH     = 6.5
+VOFF    = -0.085         NFACTOR = 1.6            PCLM    = 0.9
+CGDO    = 3.1E-10        CGSO    = 3.1E-10        CGBO    = 1.0E-12
+CJ      = 7.8E-4         PB      = 0.78           MJ      = 0.35
+CJSW    = 2.4E-10        PBSW    = 0.78           MJSW    = 0.22 )

.MODEL pfet_03v3 PMOS (                           LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 7.2E-9
+XJ      = 1.5E-7         NCH     = 2.2E17         VTH0    = -0.62
+K1      = 0.62           K2      = 0.01           U0      = 125.0
+VSAT    = 8.5E4          RDSW    = 340.0          RSH     = 7.5
+VOFF    = -0.090         NFACTOR = 1.55           PCLM    = 1.3
+CGDO    = 2.9E-10        CGSO    = 2.9E-10        CGBO    = 1.0E-12
+CJ      = 9.2E-4         PB      = 0.82           MJ      = 0.39
+CJSW    = 2.2E-10        PBSW    = 0.80           MJSW    = 0.25 )`;

// ============================================================================
// 3. IHP 130nm Open-Source PDK (ihp-sg13g2 — Apache-2.0, 1.2V)
// ============================================================================
export const IHP130_PRM_CONTENT = `* ====================================================================
* ihp_sg13g2.prm — Educational Model inspired by IHP 130nm OpenPDK (SG13G2)
* Open-Source PDK Reference: IHP-GmbH/IHP-Open-PDK (Apache 2.0 License)
* Devices: sg13_lv_nmos / sg13_lv_pmos (1.2V Nominal, 1λ = 0.065um, Lmin = 0.13um)
* ====================================================================
.MODEL sg13_lv_nmos NMOS (                        LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 2.6E-9
+XJ      = 8.0E-8         NCH     = 3.2E17         VTH0    = 0.34
+K1      = 0.44           K2      = 0.01           U0      = 250.0
+VSAT    = 1.1E5          RDSW    = 140.0          RSH     = 7.5
+VOFF    = -0.09          NFACTOR = 2.1            PCLM    = 0.85
+CGDO    = 3.4E-10        CGSO    = 3.4E-10        CGBO    = 1.0E-12
+CJ      = 1.25E-3        PB      = 0.85           MJ      = 0.38
+CJSW    = 2.1E-10        PBSW    = 0.82           MJSW    = 0.20 )

.MODEL sg13_lv_pmos PMOS (                        LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 2.7E-9
+XJ      = 8.0E-8         NCH     = 3.8E17         VTH0    = -0.35
+K1      = 0.48           K2      = 0.015          U0      = 88.0
+VSAT    = 8.8E4          RDSW    = 260.0          RSH     = 8.5
+VOFF    = -0.095         NFACTOR = 2.0            PCLM    = 1.25
+CGDO    = 3.2E-10        CGSO    = 3.2E-10        CGBO    = 1.0E-12
+CJ      = 1.38E-3        PB      = 0.86           MJ      = 0.40
+CJSW    = 1.95E-10       PBSW    = 0.82           MJSW    = 0.24 )`;

// ============================================================================
// 4. FreePDK45 / ASU PTM 45nm Open Educational PDK (1.1V, lambda=0.025um)
// ============================================================================
export const FREEPDK45_PRM_CONTENT = `* ====================================================================
* freepdk45.prm — FreePDK45 + ASU Predictive Technology Model (PTM 45nm)
* Open Academic Predictive Educational Model (Non-Foundry, No NDA)
* Devices: NMOS_VTL / PMOS_VTL (1.1V Supply, 1λ = 0.025um, Lmin = 2λ = 50nm)
* ====================================================================
.MODEL NMOS_VTL NMOS (                            LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 1.4E-9
+XJ      = 3.5E-8         NCH     = 5.5E17         VTH0    = 0.32
+K1      = 0.38           K2      = 0.01           U0      = 190.0
+VSAT    = 1.25E5         RDSW    = 115.0          RSH     = 12.0
+VOFF    = -0.10          NFACTOR = 2.3            PCLM    = 0.78
+CGDO    = 1.9E-10        CGSO    = 1.9E-10        CGBO    = 1.0E-12
+CJ      = 1.65E-3        PB      = 0.88           MJ      = 0.40
+CJSW    = 1.45E-10       PBSW    = 0.85           MJSW    = 0.22 )

.MODEL PMOS_VTL PMOS (                            LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 1.45E-9
+XJ      = 3.5E-8         NCH     = 6.1E17         VTH0    = -0.31
+K1      = 0.41           K2      = 0.012          U0      = 72.0
+VSAT    = 9.5E4          RDSW    = 210.0          RSH     = 15.0
+VOFF    = -0.105         NFACTOR = 2.2            PCLM    = 1.15
+CGDO    = 1.8E-10        CGSO    = 1.8E-10        CGBO    = 1.0E-12
+CJ      = 1.80E-3        PB      = 0.89           MJ      = 0.42
+CJSW    = 1.35E-10       PBSW    = 0.85           MJSW    = 0.25 )`;

// ============================================================================
// 5. Generic Educational SCMOS 180nm (scmos180.prm — 1.8V, lambda=0.09um)
// ============================================================================
export const SCMOS180_PRM_CONTENT = `* ====================================================================
* scmos180.prm — Generic Textbook 180nm Educational SCMOS Parameters
* Non-proprietary academic teaching model (1.8V Supply, 1λ = 0.09um, Lmin = 0.18um)
* Compatible with standard SPICE / ngspice simulators (BSIM3v3.1 LEVEL=49)
* ====================================================================
.MODEL CMOSN NMOS (                               LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 4.1E-9
+XJ      = 1.0E-7         NCH     = 2.3E17         VTH0    = 0.40
+K1      = 0.58           K2      = 0.002          U0      = 270.0
+VSAT    = 9.5E4          RDSW    = 140.0          RSH     = 7.0
+VOFF    = -0.09          NFACTOR = 2.0            PCLM    = 0.80
+CGDO    = 3.0E-10        CGSO    = 3.0E-10        CGBO    = 1.0E-12
+CJ      = 9.5E-4         PB      = 0.80           MJ      = 0.38
+CJSW    = 2.5E-10        PBSW    = 0.80           MJSW    = 0.20 )

.MODEL CMOSP PMOS (                               LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 4.1E-9
+XJ      = 1.0E-7         NCH     = 4.0E17         VTH0    = -0.42
+K1      = 0.56           K2      = 0.02           U0      = 105.0
+VSAT    = 8.5E4          RDSW    = 260.0          RSH     = 8.0
+VOFF    = -0.09          NFACTOR = 1.9            PCLM    = 1.40
+CGDO    = 2.8E-10        CGSO    = 2.8E-10        CGBO    = 1.0E-12
+CJ      = 1.1E-3         PB      = 0.84           MJ      = 0.40
+CJSW    = 2.3E-10        PBSW    = 0.80           MJSW    = 0.28 )`;

// ============================================================================
// 6. Generic Educational SCMOS 350nm (scmos350.prm — 3.3V, lambda=0.18um)
// ============================================================================
export const SCMOS350_PRM_CONTENT = `* ====================================================================
* scmos350.prm — Generic Textbook 350nm Educational SCMOS Parameters
* Non-proprietary academic teaching model (3.3V Supply, 1λ = 0.18um, Lmin = 0.36um)
* ====================================================================
.MODEL CMOSN NMOS (                               LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 7.7E-9
+XJ      = 1.5E-7         NCH     = 1.7E17         VTH0    = 0.55
+K1      = 0.62           K2      = -0.01          U0      = 400.0
+VSAT    = 1.0E5          RDSW    = 185.0          RSH     = 40.0
+VOFF    = -0.08          NFACTOR = 1.5            PCLM    = 0.95
+CGDO    = 2.1E-10        CGSO    = 2.1E-10        CGBO    = 1.0E-12
+CJ      = 9.0E-4         PB      = 0.76           MJ      = 0.35
+CJSW    = 2.7E-10        PBSW    = 0.76           MJSW    = 0.20 )

.MODEL CMOSP PMOS (                               LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 7.7E-9
+XJ      = 1.5E-7         NCH     = 2.1E17         VTH0    = -0.68
+K1      = 0.58           K2      = 0.01           U0      = 140.0
+VSAT    = 8.5E4          RDSW    = 330.0          RSH     = 70.0
+VOFF    = -0.085         NFACTOR = 1.45           PCLM    = 1.35
+CGDO    = 2.0E-10        CGSO    = 2.0E-10        CGBO    = 1.0E-12
+CJ      = 1.25E-3        PB      = 0.82           MJ      = 0.42
+CJSW    = 2.9E-10        PBSW    = 0.80           MJSW    = 0.28 )`;

// ============================================================================
// 7. Generic Educational SCMOS 500nm (scmos500.prm — 5.0V, lambda=0.25um)
// ============================================================================
export const SCMOS500_PRM_CONTENT = `* ====================================================================
* scmos500.prm — Generic Textbook 500nm Educational SCMOS Parameters
* Non-proprietary academic teaching model (5.0V Supply, 1λ = 0.25um, Lmin = 0.50um)
* ====================================================================
.MODEL CMOSN NMOS (                               LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 1.4E-8
+XJ      = 1.5E-7         NCH     = 1.7E17         VTH0    = 0.70
+K1      = 0.80           K2      = -0.08          U0      = 460.0
+VSAT    = 1.05E5         RDSW    = 250.0          RSH     = 80.0
+VOFF    = -0.075         NFACTOR = 1.25           PCLM    = 1.15
+CGDO    = 2.0E-10        CGSO    = 2.0E-10        CGBO    = 1.0E-12
+CJ      = 4.2E-4         PB      = 0.72           MJ      = 0.44
+CJSW    = 3.1E-10        PBSW    = 0.80           MJSW    = 0.28 )

.MODEL CMOSP PMOS (                               LEVEL   = 49
+VERSION = 3.1            TNOM    = 27             TOX     = 1.4E-8
+XJ      = 1.5E-7         NCH     = 1.7E17         VTH0    = -0.90
+K1      = 0.55           K2      = 0.01           U0      = 210.0
+VSAT    = 9.0E4          RDSW    = 460.0          RSH     = 100.0
+VOFF    = -0.08          NFACTOR = 1.30           PCLM    = 1.55
+CGDO    = 2.1E-10        CGSO    = 2.1E-10        CGBO    = 1.0E-12
+CJ      = 7.3E-4         PB      = 0.85           MJ      = 0.48
+CJSW    = 2.8E-10        PBSW    = 0.85           MJSW    = 0.32 )`;

const BASE_LAYERS: Record<LayerId, TechLayerDef> = {
  nwell: {
    id: 'nwell',
    name: 'nwell',
    enName: 'N-Well',
    trName: 'N-Well (N-Kuyu)',
    magicAliases: ['nwell', 'nw'],
    color: '#6b8e23',
    borderColor: '#9acd32',
    pattern: 'well',
    opacity: 0.28,
    areaCapAfPerUm2: 12,
    perimCapAfPerUm: 45,
    sheetResOhmPerSq: 950,
    minWidthLambda: 12,
    minSpacingLambda: 6,
    shortcut: '0',
    zOrder: 1,
    enDescription: 'N-type well region where PMOS transistors are placed.',
    description: 'PMOS transistörlerin içine yerleştirildiği N-tipi kuyu bölgesi.',
  },
  ndiff: {
    id: 'ndiff',
    name: 'ndiff',
    enName: 'N+ Diffusion (Active)',
    trName: 'N-Diffusion (N+ Aktif)',
    magicAliases: ['ndiff', 'ndiffusion', 'nsd', 'active_n'],
    color: '#22c55e',
    borderColor: '#4ade80',
    pattern: 'solid',
    opacity: 0.72,
    areaCapAfPerUm2: 951,
    perimCapAfPerUm: 260,
    sheetResOhmPerSq: 6.8,
    minWidthLambda: 3,
    minSpacingLambda: 3,
    shortcut: '1',
    zOrder: 2,
    enDescription:
      'NMOS Source/Drain active diffusion. Forms an NMOS transistor channel where crossed by Polysilicon.',
    description:
      'NMOS Source/Drain difüzyon bölgesi. Poly ile kesiştiğinde NMOS kanalını oluşturur.',
  },
  pdiff: {
    id: 'pdiff',
    name: 'pdiff',
    enName: 'P+ Diffusion (Active)',
    trName: 'P-Diffusion (P+ Aktif)',
    magicAliases: ['pdiff', 'pdiffusion', 'psd', 'active_p'],
    color: '#d97706',
    borderColor: '#fbbf24',
    pattern: 'solid',
    opacity: 0.72,
    areaCapAfPerUm2: 1121,
    perimCapAfPerUm: 232,
    sheetResOhmPerSq: 7.5,
    minWidthLambda: 3,
    minSpacingLambda: 3,
    shortcut: '2',
    zOrder: 2,
    enDescription:
      'PMOS Source/Drain active diffusion inside N-Well. Forms a PMOS transistor where crossed by Polysilicon.',
    description:
      'N-Well içine çizilen PMOS Source/Drain difüzyonu. Poly ile kesiştiğinde PMOS oluşturur.',
  },
  ntap: {
    id: 'ntap',
    name: 'ntap',
    enName: 'N-Tap (N-Well Tie)',
    trName: 'N-Tap (N-Well Besleme/Bulk)',
    magicAliases: ['ntap', 'nsc', 'nsubdiff', 'nwelltap'],
    color: '#84cc16',
    borderColor: '#bef264',
    pattern: 'dots',
    opacity: 0.78,
    areaCapAfPerUm2: 120,
    perimCapAfPerUm: 90,
    sheetResOhmPerSq: 8,
    minWidthLambda: 4,
    minSpacingLambda: 3,
    shortcut: '3',
    zOrder: 3,
    enDescription:
      'N+ diffusion tap inside N-Well used to bias the N-Well body (PMOS bulk) to VDD.',
    description:
      'N-Well kuyusunu VDD gerilimine bağlamak için kullanılan N+ kuyu kontağı difüzyonu.',
  },
  ptap: {
    id: 'ptap',
    name: 'ptap',
    enName: 'P-Tap (Substrate Tie)',
    trName: 'P-Tap (Substrat/GND Bulk)',
    magicAliases: ['ptap', 'psc', 'psubdiff', 'pwelltap'],
    color: '#b45309',
    borderColor: '#f59e0b',
    pattern: 'dots',
    opacity: 0.78,
    areaCapAfPerUm2: 120,
    perimCapAfPerUm: 90,
    sheetResOhmPerSq: 8,
    minWidthLambda: 4,
    minSpacingLambda: 3,
    shortcut: '4',
    zOrder: 3,
    enDescription:
      'P+ substrate tap used to tie the P-substrate body (NMOS bulk) to GND (0V).',
    description:
      'P-Substrat (gövde) bölgesini GND (0V) gerilimine bağlamak için kullanılan P+ substrat kontağı.',
  },
  poly: {
    id: 'poly',
    name: 'poly',
    enName: 'Polysilicon (Gate)',
    trName: 'Polysilicon (Kapı/Gate)',
    magicAliases: ['poly', 'polysilicon', 'p1'],
    color: '#ef4444',
    borderColor: '#f87171',
    pattern: 'diag-right',
    opacity: 0.78,
    areaCapAfPerUm2: 105,
    perimCapAfPerUm: 64,
    sheetResOhmPerSq: 7.8,
    minWidthLambda: 2,
    minSpacingLambda: 3,
    shortcut: '5',
    zOrder: 4,
    enDescription:
      'Polysilicon gate and local interconnect layer. Crossing N-Diff or P-Diff creates a MOSFET.',
    description:
      'Transistör kapısını (Gate) oluşturan polisilikon katmanı. Difüzyon üstünden geçince MOSFET üretir.',
  },
  contact: {
    id: 'contact',
    name: 'contact',
    enName: 'Contact Cut',
    trName: 'Contact (Kontak Kesiti)',
    magicAliases: [
      'contact',
      'ndc',
      'pdc',
      'pc',
      'ndcontact',
      'pdcontact',
      'polycontact',
      'nscontact',
      'pscontact',
    ],
    color: '#f8fafc',
    borderColor: '#0f172a',
    pattern: 'contact-cut',
    opacity: 0.92,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 10,
    minWidthLambda: 2,
    minSpacingLambda: 2,
    shortcut: '6',
    zOrder: 6,
    enDescription:
      '2λ×2λ contact cut connecting Metal 1 down to Polysilicon, N-Diff, P-Diff, N-Tap, or P-Tap.',
    description:
      'Metal 1 katmanını Poly, N-Diff, P-Diff, N-Tap veya P-Tap katmanlarına bağlayan 2λ×2λ kontak kesiti.',
  },
  metal1: {
    id: 'metal1',
    name: 'metal1',
    enName: 'Metal 1 (M1)',
    trName: 'Metal 1 (M1 İletken)',
    magicAliases: ['metal1', 'm1', 'met1', 'li1'],
    color: '#3b82f6',
    borderColor: '#60a5fa',
    pattern: 'diag-left',
    opacity: 0.65,
    areaCapAfPerUm2: 39,
    perimCapAfPerUm: 47,
    sheetResOhmPerSq: 0.08,
    minWidthLambda: 3,
    minSpacingLambda: 3,
    shortcut: '7',
    zOrder: 5,
    enDescription: 'First-level metal interconnect layer.',
    description: 'Birinci seviye alüminyum/bakır ara bağlantı metal katmanı.',
  },
  via1: {
    id: 'via1',
    name: 'via1',
    enName: 'Via 1 (M1-M2)',
    trName: 'Via 1 (M1-M2 Geçişi)',
    magicAliases: ['via', 'via1', 'm2c', 'm2contact'],
    color: '#e879f9',
    borderColor: '#f5d0fe',
    pattern: 'via-cut',
    opacity: 0.92,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 5,
    minWidthLambda: 2,
    minSpacingLambda: 3,
    shortcut: '8',
    zOrder: 8,
    enDescription: 'Via cut connecting Metal 1 to Metal 2.',
    description: 'Metal 1 ile Metal 2 katmanlarını birbirine bağlayan geçiş (Via) kesiti.',
  },
  metal2: {
    id: 'metal2',
    name: 'metal2',
    enName: 'Metal 2 (M2)',
    trName: 'Metal 2 (M2 İletken)',
    magicAliases: ['metal2', 'm2', 'met2'],
    color: '#a855f7',
    borderColor: '#c084fc',
    pattern: 'cross',
    opacity: 0.65,
    areaCapAfPerUm2: 19,
    perimCapAfPerUm: 38,
    sheetResOhmPerSq: 0.06,
    minWidthLambda: 3,
    minSpacingLambda: 4,
    shortcut: '9',
    zOrder: 7,
    enDescription: 'Second-level metal interconnect layer connected to Metal 1 through Via 1.',
    description: 'İkinci seviye metal katmanı. Via1 üzerinden Metal 1 ile bağlanır.',
  },
  via2: {
    id: 'via2',
    name: 'via2',
    enName: 'Via 2 (M2-M3)',
    trName: 'Via 2 (M2-M3 Geçişi)',
    magicAliases: ['via2', 'm3c', 'm3contact'],
    color: '#2dd4bf',
    borderColor: '#99f6e4',
    pattern: 'via-cut',
    opacity: 0.92,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 5,
    minWidthLambda: 2,
    minSpacingLambda: 3,
    shortcut: 'q',
    zOrder: 10,
    enDescription: 'Via 2 cut connecting Metal 2 to Metal 3.',
    description: 'Metal 2 ile Metal 3 katmanlarını birbirine bağlayan geçiş (Via 2) kesiti.',
  },
  metal3: {
    id: 'metal3',
    name: 'metal3',
    enName: 'Metal 3 (M3)',
    trName: 'Metal 3 (M3 İletken)',
    magicAliases: ['metal3', 'm3', 'met3'],
    color: '#06b6d4',
    borderColor: '#22d3ee',
    pattern: 'diag-right',
    opacity: 0.62,
    areaCapAfPerUm2: 14,
    perimCapAfPerUm: 33,
    sheetResOhmPerSq: 0.06,
    minWidthLambda: 3,
    minSpacingLambda: 4,
    shortcut: 'w',
    zOrder: 9,
    enDescription: 'Third-level metal interconnect layer connected to Metal 2 through Via 2.',
    description: 'Üçüncü seviye metal ara bağlantı katmanı (Via 2 ile Metal 2 katmanına bağlanır).',
  },
  via3: {
    id: 'via3',
    name: 'via3',
    enName: 'Via 3 (M3-M4)',
    trName: 'Via 3 (M3-M4 Geçişi)',
    magicAliases: ['via3', 'm4c', 'm4contact'],
    color: '#facc15',
    borderColor: '#fef08a',
    pattern: 'via-cut',
    opacity: 0.92,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 4,
    minWidthLambda: 2,
    minSpacingLambda: 3,
    shortcut: 'r',
    zOrder: 12,
    enDescription: 'Via 3 cut connecting Metal 3 to Metal 4.',
    description: 'Metal 3 ile Metal 4 katmanlarını birbirine bağlayan geçiş (Via 3) kesiti.',
  },
  metal4: {
    id: 'metal4',
    name: 'metal4',
    enName: 'Metal 4 (M4)',
    trName: 'Metal 4 (M4 İletken)',
    magicAliases: ['metal4', 'm4', 'met4'],
    color: '#eab308',
    borderColor: '#fde047',
    pattern: 'diag-left',
    opacity: 0.6,
    areaCapAfPerUm2: 11,
    perimCapAfPerUm: 29,
    sheetResOhmPerSq: 0.05,
    minWidthLambda: 3,
    minSpacingLambda: 4,
    shortcut: 't',
    zOrder: 11,
    enDescription: 'Fourth-level metal interconnect layer connected to Metal 3 through Via 3.',
    description: 'Dördüncü seviye metal ara bağlantı katmanı (Via 3 ile Metal 3 katmanına bağlanır).',
  },
  via4: {
    id: 'via4',
    name: 'via4',
    enName: 'Via 4 (M4-M5)',
    trName: 'Via 4 (M4-M5 Geçişi)',
    magicAliases: ['via4', 'm5c', 'm5contact'],
    color: '#fb7185',
    borderColor: '#fecdd3',
    pattern: 'via-cut',
    opacity: 0.92,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 3,
    minWidthLambda: 2,
    minSpacingLambda: 3,
    shortcut: 'y',
    zOrder: 14,
    enDescription: 'Via 4 cut connecting Metal 4 to Metal 5.',
    description: 'Metal 4 ile Metal 5 katmanlarını birbirine bağlayan geçiş (Via 4) kesiti.',
  },
  metal5: {
    id: 'metal5',
    name: 'metal5',
    enName: 'Metal 5 (M5)',
    trName: 'Metal 5 (M5 İletken)',
    magicAliases: ['metal5', 'm5', 'met5'],
    color: '#ec4899',
    borderColor: '#f472b6',
    pattern: 'cross',
    opacity: 0.6,
    areaCapAfPerUm2: 9,
    perimCapAfPerUm: 26,
    sheetResOhmPerSq: 0.04,
    minWidthLambda: 4,
    minSpacingLambda: 4,
    shortcut: 'u',
    zOrder: 13,
    enDescription: 'Fifth-level semi-global metal interconnect layer connected to Metal 4 through Via 4.',
    description: 'Beşinci seviye metal ara bağlantı katmanı (Via 4 ile Metal 4 katmanına bağlanır).',
  },
  via5: {
    id: 'via5',
    name: 'via5',
    enName: 'Via 5 (M5-M6)',
    trName: 'Via 5 (M5-M6 Geçişi)',
    magicAliases: ['via5', 'm6c', 'm6contact', 'topvia1'],
    color: '#fdba74',
    borderColor: '#ffedd5',
    pattern: 'via-cut',
    opacity: 0.92,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 2,
    minWidthLambda: 3,
    minSpacingLambda: 3,
    shortcut: 'i',
    zOrder: 16,
    enDescription: 'Top Via 5 cut connecting Metal 5 to Thick Top Metal 6.',
    description: 'Metal 5 ile Üst Kalın Metal 6 (TopMetal) katmanlarını birbirine bağlayan Via 5 kesiti.',
  },
  metal6: {
    id: 'metal6',
    name: 'metal6',
    enName: 'Metal 6 (Top Metal)',
    trName: 'Metal 6 (Üst Kalın Metal)',
    magicAliases: ['metal6', 'm6', 'met6', 'topmetal1'],
    color: '#f97316',
    borderColor: '#fb923c',
    pattern: 'diag-right',
    opacity: 0.6,
    areaCapAfPerUm2: 6,
    perimCapAfPerUm: 22,
    sheetResOhmPerSq: 0.025,
    minWidthLambda: 5,
    minSpacingLambda: 5,
    shortcut: 'o',
    zOrder: 15,
    enDescription: 'Sixth-level thick top metal layer for low-resistance power/clock routing and inductors.',
    description: 'Altıncı seviye kalın üst metal (TopMetal) katmanı; düşük dirençli güç/saat hatları için kullanılır.',
  },
};

function buildCustomLayers(
  overrides: Partial<Record<LayerId, Partial<TechLayerDef>>>
): Record<LayerId, TechLayerDef> {
  const copy: Record<LayerId, TechLayerDef> = JSON.parse(JSON.stringify(BASE_LAYERS));
  for (const k of Object.keys(overrides) as LayerId[]) {
    copy[k] = { ...copy[k], ...overrides[k] };
  }
  return copy;
}

export const TECH_PRESETS: TechFile[] = [
  // 1. SkyWater 130nm Open-Source PDK (sky130A — Apache 2.0, 5 Metal Layers: M1..M5) [DEFAULT]
  {
    id: 'sky130_pdk',
    name: 'SkyWater 130nm (5M) — sky130A OpenPDK (λ=0.075µm, 1.8V)',
    processNode: 'SkyWater 130 nm Open-Source PDK (Apache 2.0, 5 Metals)',
    lambdaUm: 0.075,
    maxMetalLayers: 5,
    defaultVdd: 1.8,
    prmFileName: 'sky130.prm',
    rawSpiceModels: SKY130_PRM_CONTENT,
    enDescription:
      'Simplified educational model inspired by Google / SkyWater 130nm Open-Source PDK (Apache 2.0) with nfet_01v8 & pfet_01v8 models (1λ=0.075µm, Lmin=0.15µm, VDD=1.8V).',
    description:
      'Google / SkyWater 130nm Açık Kaynak PDK (Apache 2.0) tabanlı eğitim modeli — nfet_01v8 & pfet_01v8 (1λ=0.075µm, Lmin=0.15µm, VDD=1.8V).',
    layers: buildCustomLayers({
      ndiff: { areaCapAfPerUm2: 930, perimCapAfPerUm: 215, sheetResOhmPerSq: 120 },
      pdiff: { areaCapAfPerUm2: 1150, perimCapAfPerUm: 205, sheetResOhmPerSq: 197 },
      poly: { areaCapAfPerUm2: 106, perimCapAfPerUm: 55, sheetResOhmPerSq: 48.2 },
      metal1: { areaCapAfPerUm2: 37, perimCapAfPerUm: 41, sheetResOhmPerSq: 0.125 },
      metal2: { areaCapAfPerUm2: 17, perimCapAfPerUm: 35, sheetResOhmPerSq: 0.047 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 3,
      nwellSpacingNdiffLambda: 4,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 4,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'nfet_01v8',
        type: 'NMOS',
        level: 49,
        vto: 0.425,
        kp: '295u',
        gamma: 0.53,
        phi: 0.7,
        lambda: 0.06,
        tox: '4.15E-9',
        cj: '9.3E-4',
        cjsw: '2.15E-10',
        cgso: '2.78E-10',
        cgdo: '2.78E-10',
      },
      pmos: {
        modelName: 'pfet_01v8',
        type: 'PMOS',
        level: 49,
        vto: -0.455,
        kp: '98u',
        gamma: 0.56,
        phi: 0.7,
        lambda: 0.07,
        tox: '4.15E-9',
        cj: '1.15E-3',
        cjsw: '2.05E-10',
        cgso: '2.65E-10',
        cgdo: '2.65E-10',
      },
    },
  },

  // 3. GlobalFoundries 180nm MCU Open-Source PDK (gf180mcuD — 5 Metal Layers: M1..M5)
  {
    id: 'gf180mcu_pdk',
    name: 'GlobalFoundries 180nm (5M) — gf180mcuD OpenPDK (λ=0.10µm, 3.3V)',
    processNode: 'GlobalFoundries 180 nm MCU Open-Source PDK (5 Metals, 3.3V)',
    lambdaUm: 0.1,
    maxMetalLayers: 5,
    defaultVdd: 3.3,
    prmFileName: 'gf180mcu.prm',
    rawSpiceModels: GF180MCU_PRM_CONTENT,
    enDescription:
      'Google / GlobalFoundries 180nm Open-Source PDK (gf180mcuD) with nfet_03v3 & pfet_03v3 models and GF180 DRC rules (1λ=0.10µm, VDD=3.3V).',
    description:
      'Google / GlobalFoundries 180nm Açık Kaynak PDK (gf180mcuD) nfet_03v3 & pfet_03v3 modelleri ve DRC kuralları (1λ=0.10µm, VDD=3.3V).',
    layers: buildCustomLayers({
      ndiff: { areaCapAfPerUm2: 780, perimCapAfPerUm: 240, sheetResOhmPerSq: 6.5 },
      pdiff: { areaCapAfPerUm2: 920, perimCapAfPerUm: 220, sheetResOhmPerSq: 7.5 },
      poly: { areaCapAfPerUm2: 92, perimCapAfPerUm: 52, sheetResOhmPerSq: 8.0 },
      metal1: { areaCapAfPerUm2: 34, perimCapAfPerUm: 43, sheetResOhmPerSq: 0.09 },
      metal2: { areaCapAfPerUm2: 16, perimCapAfPerUm: 36, sheetResOhmPerSq: 0.06 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 4,
      nwellSpacingNdiffLambda: 4,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 4,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'nfet_03v3',
        type: 'NMOS',
        level: 49,
        vto: 0.58,
        kp: '240u',
        gamma: 0.65,
        phi: 0.7,
        lambda: 0.05,
        tox: '7.0E-9',
        cj: '7.8E-4',
        cjsw: '2.4E-10',
        cgso: '3.1E-10',
        cgdo: '3.1E-10',
      },
      pmos: {
        modelName: 'pfet_03v3',
        type: 'PMOS',
        level: 49,
        vto: -0.62,
        kp: '85u',
        gamma: 0.62,
        phi: 0.7,
        lambda: 0.06,
        tox: '7.2E-9',
        cj: '9.2E-4',
        cjsw: '2.2E-10',
        cgso: '2.9E-10',
        cgdo: '2.9E-10',
      },
    },
  },

  // 4. IHP 130nm SG13G2 Open-Source PDK (6 Metal Layers: M1..M5 + TopMetal)
  {
    id: 'ihp_sg13g2',
    name: 'IHP 130nm (6M) — SG13G2 OpenPDK (λ=0.065µm, 1.2V)',
    processNode: 'IHP SG13G2 130 nm Open-Source BiCMOS PDK (6 Metals, 1.2V)',
    lambdaUm: 0.065,
    maxMetalLayers: 6,
    defaultVdd: 1.2,
    prmFileName: 'ihp_sg13g2.prm',
    rawSpiceModels: IHP130_PRM_CONTENT,
    enDescription:
      'IHP 130nm Open-Source PDK (SG13G2) with sg13_lv_nmos & sg13_lv_pmos models and DRC rules (1λ=0.065µm, Lmin=2λ=0.13µm, VDD=1.2V).',
    description:
      'IHP 130nm Açık Kaynak PDK (SG13G2) sg13_lv_nmos & sg13_lv_pmos modelleri ve DRC kuralları (1λ=0.065µm, Lmin=0.13µm, VDD=1.2V).',
    layers: buildCustomLayers({
      ndiff: { areaCapAfPerUm2: 1250, perimCapAfPerUm: 210, sheetResOhmPerSq: 7.5 },
      pdiff: { areaCapAfPerUm2: 1380, perimCapAfPerUm: 195, sheetResOhmPerSq: 8.5 },
      poly: { areaCapAfPerUm2: 118, perimCapAfPerUm: 58, sheetResOhmPerSq: 7.0 },
      metal1: { areaCapAfPerUm2: 42, perimCapAfPerUm: 45, sheetResOhmPerSq: 0.095 },
      metal2: { areaCapAfPerUm2: 21, perimCapAfPerUm: 38, sheetResOhmPerSq: 0.065 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 4,
      nwellSpacingNdiffLambda: 4,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 4,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'sg13_lv_nmos',
        type: 'NMOS',
        level: 49,
        vto: 0.34,
        kp: '310u',
        gamma: 0.44,
        phi: 0.7,
        lambda: 0.07,
        tox: '2.6E-9',
        cj: '1.25E-3',
        cjsw: '2.1E-10',
        cgso: '3.4E-10',
        cgdo: '3.4E-10',
      },
      pmos: {
        modelName: 'sg13_lv_pmos',
        type: 'PMOS',
        level: 49,
        vto: -0.35,
        kp: '110u',
        gamma: 0.48,
        phi: 0.7,
        lambda: 0.08,
        tox: '2.7E-9',
        cj: '1.38E-3',
        cjsw: '1.95E-10',
        cgso: '3.2E-10',
        cgdo: '3.2E-10',
      },
    },
  },

  // 5. FreePDK45 + ASU PTM 45nm (6 Metal Layers: M1..M6)
  {
    id: 'freepdk45',
    name: 'FreePDK45 / PTM 45nm (6M) (λ=0.025µm, 1.1V)',
    processNode: 'FreePDK45 / ASU PTM 45 nm Open Educational PDK (6 Metals)',
    lambdaUm: 0.025,
    maxMetalLayers: 6,
    defaultVdd: 1.1,
    prmFileName: 'freepdk45.prm',
    rawSpiceModels: FREEPDK45_PRM_CONTENT,
    enDescription:
      'NC State FreePDK45 + ASU Predictive Technology Model (45nm) with NMOS_VTL & PMOS_VTL models and nanoscale DRC rules (1λ=25nm, Lmin=50nm, VDD=1.1V).',
    description:
      'NC State FreePDK45 + ASU PTM 45nm açık eğitim PDK modelleri ve DRC kuralları (1λ=25nm, Lmin=50nm, VDD=1.1V).',
    layers: buildCustomLayers({
      ndiff: { areaCapAfPerUm2: 1650, perimCapAfPerUm: 145, sheetResOhmPerSq: 12.0 },
      pdiff: { areaCapAfPerUm2: 1800, perimCapAfPerUm: 135, sheetResOhmPerSq: 15.0 },
      poly: { areaCapAfPerUm2: 145, perimCapAfPerUm: 62, sheetResOhmPerSq: 11.0 },
      metal1: { areaCapAfPerUm2: 52, perimCapAfPerUm: 48, sheetResOhmPerSq: 0.18 },
      metal2: { areaCapAfPerUm2: 28, perimCapAfPerUm: 40, sheetResOhmPerSq: 0.12 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 4,
      nwellSpacingNdiffLambda: 4,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 4,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'NMOS_VTL',
        type: 'NMOS',
        level: 49,
        vto: 0.32,
        kp: '380u',
        gamma: 0.38,
        phi: 0.7,
        lambda: 0.09,
        tox: '1.4E-9',
        cj: '1.65E-3',
        cjsw: '1.45E-10',
        cgso: '1.9E-10',
        cgdo: '1.9E-10',
      },
      pmos: {
        modelName: 'PMOS_VTL',
        type: 'PMOS',
        level: 49,
        vto: -0.31,
        kp: '140u',
        gamma: 0.41,
        phi: 0.7,
        lambda: 0.1,
        tox: '1.45E-9',
        cj: '1.80E-3',
        cjsw: '1.35E-10',
        cgso: '1.8E-10',
        cgdo: '1.8E-10',
      },
    },
  },

  // 5. Generic Educational SCMOS 180nm (scmos180.prm — 6 Metal Layers: M1..M6)
  {
    id: 'scmos180_edu',
    name: 'Generic SCMOS 180nm (6M) — Educational (λ=0.09µm, 1.8V)',
    processNode: 'Generic 180 nm Educational SCMOS (6 Metals, Non-Foundry)',
    lambdaUm: 0.09,
    maxMetalLayers: 6,
    defaultVdd: 1.8,
    prmFileName: 'scmos180.prm',
    rawSpiceModels: SCMOS180_PRM_CONTENT,
    enDescription:
      'Generic non-proprietary textbook 180nm SCMOS educational model (CMOSN/CMOSP) and classic lambda DRC rules (1λ=0.09µm, Lmin=0.18µm, VDD=1.8V).',
    description:
      'Dökümhane bağımsız, akademik eğitim amaçlı jenerik 180nm SCMOS modeli (CMOSN/CMOSP) ve lambda DRC kuralları (1λ=0.09µm, VDD=1.8V).',
    layers: buildCustomLayers({}),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 6,
      nwellSpacingNdiffLambda: 5,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 4,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'CMOSN',
        type: 'NMOS',
        level: 49,
        vto: 0.4,
        kp: '270u',
        gamma: 0.58,
        phi: 0.7,
        lambda: 0.06,
        tox: '4.1E-9',
        cj: '9.5E-4',
        cjsw: '2.5E-10',
        cgso: '3.0E-10',
        cgdo: '3.0E-10',
      },
      pmos: {
        modelName: 'CMOSP',
        type: 'PMOS',
        level: 49,
        vto: -0.42,
        kp: '95u',
        gamma: 0.56,
        phi: 0.7,
        lambda: 0.07,
        tox: '4.1E-9',
        cj: '1.1E-3',
        cjsw: '2.3E-10',
        cgso: '2.8E-10',
        cgdo: '2.8E-10',
      },
    },
  },

  // 6. Generic Educational SCMOS 350nm (scmos350.prm — 4 Metal Layers: M1..M4)
  {
    id: 'scmos350_edu',
    name: 'Generic SCMOS 350nm (4M) — Educational (λ=0.18µm, 3.3V)',
    processNode: 'Generic 350 nm Educational SCMOS (4 Metals, Non-Foundry)',
    lambdaUm: 0.18,
    maxMetalLayers: 4,
    defaultVdd: 3.3,
    prmFileName: 'scmos350.prm',
    rawSpiceModels: SCMOS350_PRM_CONTENT,
    enDescription:
      'Generic non-proprietary textbook 350nm SCMOS educational model (CMOSN/CMOSP) and lambda DRC rules (1λ=0.18µm, VDD=3.3V).',
    description:
      'Dökümhane bağımsız, akademik eğitim amaçlı jenerik 350nm SCMOS modeli (CMOSN/CMOSP) ve lambda DRC kuralları (1λ=0.18µm, VDD=3.3V).',
    layers: buildCustomLayers({
      ndiff: { areaCapAfPerUm2: 900, perimCapAfPerUm: 270, sheetResOhmPerSq: 40 },
      pdiff: { areaCapAfPerUm2: 1250, perimCapAfPerUm: 290, sheetResOhmPerSq: 70 },
      poly: { areaCapAfPerUm2: 94, perimCapAfPerUm: 54, sheetResOhmPerSq: 12 },
      metal1: { areaCapAfPerUm2: 35, perimCapAfPerUm: 45, sheetResOhmPerSq: 0.07 },
      metal2: { areaCapAfPerUm2: 16, perimCapAfPerUm: 36, sheetResOhmPerSq: 0.05 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 6,
      nwellSpacingNdiffLambda: 5,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 4,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'CMOSN',
        type: 'NMOS',
        level: 49,
        vto: 0.55,
        kp: '190u',
        gamma: 0.62,
        phi: 0.7,
        lambda: 0.04,
        tox: '7.7E-9',
        cj: '9.0E-4',
        cjsw: '2.7E-10',
        cgso: '2.1E-10',
        cgdo: '2.1E-10',
      },
      pmos: {
        modelName: 'CMOSP',
        type: 'PMOS',
        level: 49,
        vto: -0.68,
        kp: '68u',
        gamma: 0.58,
        phi: 0.7,
        lambda: 0.05,
        tox: '7.7E-9',
        cj: '1.25E-3',
        cjsw: '2.9E-10',
        cgso: '2.0E-10',
        cgdo: '2.0E-10',
      },
    },
  },

  // 7. Generic Educational SCMOS 500nm (scmos500.prm — 3 Metal Layers: M1..M3)
  {
    id: 'scmos500_edu',
    name: 'Generic SCMOS 500nm (3M) — Educational (λ=0.25µm, 5.0V)',
    processNode: 'Generic 500 nm Educational SCMOS (3 Metals, Non-Foundry)',
    lambdaUm: 0.25,
    maxMetalLayers: 3,
    defaultVdd: 5.0,
    prmFileName: 'scmos500.prm',
    rawSpiceModels: SCMOS500_PRM_CONTENT,
    enDescription:
      'Generic non-proprietary textbook 500nm SCMOS educational model (CMOSN/CMOSP) and classic lambda DRC rules (1λ=0.25µm, VDD=5.0V).',
    description:
      'Dökümhane bağımsız, akademik eğitim amaçlı klasik 500nm SCMOS modeli (CMOSN/CMOSP) ve lambda DRC kuralları (1λ=0.25µm, VDD=5.0V).',
    layers: buildCustomLayers({
      ndiff: { areaCapAfPerUm2: 420, perimCapAfPerUm: 310, sheetResOhmPerSq: 80 },
      pdiff: { areaCapAfPerUm2: 730, perimCapAfPerUm: 280, sheetResOhmPerSq: 100 },
      poly: { areaCapAfPerUm2: 88, perimCapAfPerUm: 54, sheetResOhmPerSq: 21 },
      metal1: { areaCapAfPerUm2: 34, perimCapAfPerUm: 44, sheetResOhmPerSq: 0.08 },
      metal2: { areaCapAfPerUm2: 16, perimCapAfPerUm: 36, sheetResOhmPerSq: 0.05 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 6,
      nwellSpacingNdiffLambda: 5,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 4,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'CMOSN',
        type: 'NMOS',
        level: 49,
        vto: 0.7,
        kp: '115u',
        gamma: 0.8,
        phi: 0.7,
        lambda: 0.03,
        tox: '1.4E-8',
        cj: '4.2E-4',
        cjsw: '3.1E-10',
        cgso: '2.0E-10',
        cgdo: '2.0E-10',
      },
      pmos: {
        modelName: 'CMOSP',
        type: 'PMOS',
        level: 49,
        vto: -0.9,
        kp: '52u',
        gamma: 0.55,
        phi: 0.7,
        lambda: 0.04,
        tox: '1.4E-8',
        cj: '7.3E-4',
        cjsw: '2.8E-10',
        cgso: '2.1E-10',
        cgdo: '2.1E-10',
      },
    },
  },
];

export function parseTechFileInput(
  content: string,
  baseTech: TechFile,
  fileName = 'custom.prm'
): TechFile {
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as Partial<TechFile>;
    return {
      ...baseTech,
      ...parsed,
      layers: {
        ...baseTech.layers,
        ...(parsed.layers || {}),
      },
      drcRules: {
        ...baseTech.drcRules,
        ...(parsed.drcRules || {}),
      },
      models: {
        ...baseTech.models,
        ...(parsed.models || {}),
      },
    };
  }

  const updated: TechFile = JSON.parse(JSON.stringify(baseTech));

  if (/\.model\s+/i.test(trimmed)) {
    updated.rawSpiceModels = trimmed;
    updated.prmFileName = fileName;
    updated.name = `${fileName} (${updated.lambdaUm}µm λ)`;

    const unfolded = trimmed
      .split(/\r?\n/)
      .filter((l) => !l.trim().startsWith('*'))
      .join('\n')
      .replace(/\n\s*\+/g, ' ');

    const modelRegex = /\.model\s+(\S+)\s+(nmos|pmos)\s*\(?([^)]*)\)?/gi;
    let match: RegExpExecArray | null;
    while ((match = modelRegex.exec(unfolded)) !== null) {
      const mName = match[1];
      const mType = match[2].toUpperCase() as 'NMOS' | 'PMOS';
      const body = match[3];

      const getParam = (key: string): string | undefined => {
        const r = new RegExp(`\\b${key}\\s*=\\s*([^\\s)]+)`, 'i');
        const m = body.match(r);
        return m ? m[1] : undefined;
      };

      const target = mType === 'NMOS' ? updated.models.nmos : updated.models.pmos;
      target.modelName = mName;

      const lvl = getParam('LEVEL');
      if (lvl && !isNaN(parseInt(lvl, 10))) target.level = parseInt(lvl, 10);

      const vth = getParam('VTH0') || getParam('VTO');
      if (vth && !isNaN(parseFloat(vth))) target.vto = parseFloat(vth);

      const tox = getParam('TOX');
      if (tox) target.tox = tox;

      const cj = getParam('CJ');
      if (cj) {
        target.cj = cj;
        const cjVal = parseFloat(cj);
        if (!isNaN(cjVal)) {
          updated.layers[mType === 'NMOS' ? 'ndiff' : 'pdiff'].areaCapAfPerUm2 =
            Math.round(cjVal * 1e6);
        }
      }

      const cjsw = getParam('CJSW');
      if (cjsw) {
        target.cjsw = cjsw;
        const cjswVal = parseFloat(cjsw);
        if (!isNaN(cjswVal)) {
          updated.layers[mType === 'NMOS' ? 'ndiff' : 'pdiff'].perimCapAfPerUm =
            Math.round(cjswVal * 1e12);
        }
      }

      const cgso = getParam('CGSO');
      if (cgso) target.cgso = cgso;
      const cgdo = getParam('CGDO');
      if (cgdo) target.cgdo = cgdo;

      const rsh = getParam('RSH');
      if (rsh && !isNaN(parseFloat(rsh))) {
        updated.layers[mType === 'NMOS' ? 'ndiff' : 'pdiff'].sheetResOhmPerSq =
          parseFloat(rsh);
      }
    }

    if (/180|0\.18|scmos180/i.test(fileName) || /4\.1e-9/i.test(trimmed)) {
      updated.lambdaUm = 0.09;
      updated.defaultVdd = 1.8;
      updated.processNode = `180 nm CMOS (${fileName})`;
    }
    return updated;
  }

  const lines = trimmed.split(/\r?\n/);

  const aliasToLayer = new Map<string, LayerId>();
  for (const layerId of LAYER_ORDER) {
    const def = updated.layers[layerId];
    aliasToLayer.set(layerId.toLowerCase(), layerId);
    for (const alias of def.magicAliases) {
      aliasToLayer.set(alias.toLowerCase(), layerId);
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.replace(/[#;].*$/, '').trim();
    if (!line) continue;
    const tokens = line.split(/\s+/);
    const cmd = tokens[0].toLowerCase();

    if (cmd === 'format' || cmd === 'version') {
      continue;
    }
    if (cmd === 'lambda' && tokens.length >= 2) {
      if (tokens.length >= 3) {
        const num = parseFloat(tokens[1]);
        const den = parseFloat(tokens[2]);
        if (!isNaN(num) && !isNaN(den) && num > 0) {
          updated.lambdaUm = (den / num) * 0.01;
        }
      } else {
        const val = parseFloat(tokens[1]);
        if (!isNaN(val) && val > 0) {
          updated.lambdaUm = val;
        }
      }
    } else if (cmd === 'width' && tokens.length >= 3) {
      const layerList = tokens[1].split(',');
      const val = parseFloat(tokens[2]);
      if (!isNaN(val)) {
        for (const lName of layerList) {
          const lId = aliasToLayer.get(lName.toLowerCase());
          if (lId) {
            updated.layers[lId].minWidthLambda = val;
          }
        }
      }
    } else if (cmd === 'spacing' && tokens.length >= 4) {
      const l1 = aliasToLayer.get(tokens[1].split(',')[0].toLowerCase());
      const l2 = aliasToLayer.get(tokens[2].split(',')[0].toLowerCase());
      const val = parseFloat(tokens[3]);
      if (!isNaN(val) && l1 && l1 === l2) {
        updated.layers[l1].minSpacingLambda = val;
      }
    } else if (cmd === 'areacap' && tokens.length >= 3) {
      const layerList = tokens[1].split('/');
      const val = parseFloat(tokens[2]);
      if (!isNaN(val)) {
        for (const lName of layerList) {
          const lId = aliasToLayer.get(lName.toLowerCase());
          if (lId) {
            updated.layers[lId].areaCapAfPerUm2 = val;
          }
        }
      }
    } else if (cmd === 'perimcap' && tokens.length >= 3) {
      const layerList = tokens[1].split('/');
      const val = parseFloat(tokens[2]);
      if (!isNaN(val)) {
        for (const lName of layerList) {
          const lId = aliasToLayer.get(lName.toLowerCase());
          if (lId) {
            updated.layers[lId].perimCapAfPerUm = val;
          }
        }
      }
    } else if (cmd === 'resist' && tokens.length >= 3) {
      const layerList = tokens[1].split('/');
      const val = parseFloat(tokens[2]);
      if (!isNaN(val)) {
        for (const lName of layerList) {
          const lId = aliasToLayer.get(lName.toLowerCase());
          if (lId) {
            updated.layers[lId].sheetResOhmPerSq = val / 1000;
          }
        }
      }
    }
  }

  updated.name = `${fileName} (Imported)`;
  return updated;
}

export function exportMagicTechFormat(tech: TechFile, lang: Language = 'en'): string {
  const centiMicrons = Math.round(tech.lambdaUm * 100);
  const desc = lang === 'en' ? tech.enDescription || tech.description : tech.description;
  const lines: string[] = [
    `tech`,
    `  format 33`,
    `  ${tech.id}`,
    `end`,
    ``,
    `version`,
    `  version 1.0`,
    `  description "${tech.name} - ${desc}"`,
    `end`,
    ``,
    `planes`,
    `  well,w`,
    `  active,a`,
    `  metal1,m1`,
    `  metal2,m2`,
    `end`,
    ``,
    `types`,
    `  well nwell,nw`,
    `  active ndiffusion,ndiff,nsd`,
    `  active pdiffusion,pdiff,psd`,
    `  active ntap,nsc`,
    `  active ptap,psc`,
    `  active polysilicon,poly,p1`,
    `  active ntransistor,nfet`,
    `  active ptransistor,pfet`,
    `  metal1 contact,ndc,pdc,pc`,
    `  metal1 metal1,m1`,
    `  metal2 via,via1,m2c`,
    `  metal2 metal2,m2`,
    `end`,
    ``,
    `drc`,
  ];

  const activeLayers = getActiveLayersForTech(tech);
  for (const layerId of activeLayers) {
    const l = tech.layers[layerId];
    const lName = getLayerDisplayName(l, lang);
    lines.push(
      lang === 'en'
        ? `  width ${l.name} ${l.minWidthLambda} "${lName} width must be at least ${l.minWidthLambda}λ"`
        : `  width ${l.name} ${l.minWidthLambda} "${lName} genişliği en az ${l.minWidthLambda}λ olmalıdır"`
    );
    lines.push(
      lang === 'en'
        ? `  spacing ${l.name} ${l.name} ${l.minSpacingLambda} touching_ok "${lName} spacing must be at least ${l.minSpacingLambda}λ"`
        : `  spacing ${l.name} ${l.name} ${l.minSpacingLambda} touching_ok "${lName} arası boşluk en az ${l.minSpacingLambda}λ olmalıdır"`
    );
  }
  lines.push(
    `  spacing ndiff pdiff ${tech.drcRules.ndiffToPdiffSpacingLambda} touching_illegal "N+ to P+ diffusion spacing must be >= ${tech.drcRules.ndiffToPdiffSpacingLambda}λ"`,
    `  spacing nwell ndiff ${tech.drcRules.nwellSpacingNdiffLambda} touching_illegal "N-Well to outside N+ diffusion spacing must be >= ${tech.drcRules.nwellSpacingNdiffLambda}λ"`,
    `  spacing poly ndiff,pdiff ${tech.drcRules.polyToDiffSpacingLambda} corner_ok "Field poly to unrelated diffusion spacing must be >= ${tech.drcRules.polyToDiffSpacingLambda}λ"`,
    `  overhang poly ndiff,pdiff ${tech.drcRules.polyOverhangDiffLambda} "Polysilicon gate overhang beyond diffusion must be >= ${tech.drcRules.polyOverhangDiffLambda}λ"`,
    `  overhang ndiff,pdiff poly ${tech.drcRules.diffOverhangPolyLambda} "Source/Drain diffusion extension beyond gate must be >= ${tech.drcRules.diffOverhangPolyLambda}λ"`,
    `  surround pdiff nwell ${tech.drcRules.nwellEnclosurePdiffLambda} absence_illegal "N-Well must enclose P-Diffusion by >= ${tech.drcRules.nwellEnclosurePdiffLambda}λ"`,
    `  surround contact ndiff,pdiff,ntap,ptap ${tech.drcRules.contactEnclosureDiffLambda} "Diffusion must enclose Contact by >= ${tech.drcRules.contactEnclosureDiffLambda}λ"`,
    `  surround contact poly ${tech.drcRules.contactEnclosurePolyLambda} "Poly must enclose Contact by >= ${tech.drcRules.contactEnclosurePolyLambda}λ"`,
    `  surround contact metal1 ${tech.drcRules.contactEnclosureMetal1Lambda} "Metal 1 must enclose Contact by >= ${tech.drcRules.contactEnclosureMetal1Lambda}λ"`
  );
  lines.push(`end`, ``, `extract`, `  style lambda=${tech.lambdaUm}um`, `  lambda 1 ${centiMicrons}`);

  for (const layerId of activeLayers) {
    const l = tech.layers[layerId];
    if (l.areaCapAfPerUm2 > 0) {
      lines.push(`  areacap ${l.name} ${l.areaCapAfPerUm2}`);
    }
    if (l.perimCapAfPerUm > 0) {
      lines.push(`  perimcap ${l.name} ${l.perimCapAfPerUm}`);
    }
    if (l.sheetResOhmPerSq > 0) {
      lines.push(`  resist ${l.name} ${Math.round(l.sheetResOhmPerSq * 1000)}`);
    }
  }
  lines.push(
    `  fet ntransistor ndiff 2 ${tech.models.nmos.modelName} Gnd! nwell 0`,
    `  fet ptransistor pdiff 2 ${tech.models.pmos.modelName} Vdd! nwell 0`,
    `end`
  );

  return lines.join('\n');
}
