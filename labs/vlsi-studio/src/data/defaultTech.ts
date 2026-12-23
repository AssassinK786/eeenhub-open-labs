import {
  BuiltinLayerId,
  Language,
  LayerId,
  LayerPattern,
  PdkBundleIntakeReport,
  PdkEcosystemId,
  PdkIntakeFileEntry,
  PdkIntakeGuidanceItem,
  PdkIntakeSkippedEntry,
  PdkSpiceSourceFile,
  PrimaryLayerId,
  SecondaryLayerId,
  TechFile,
  TechImportResult,
  TechLayerDef,
  TechLayerRole,
  TechLayerTier,
  TertiaryLayerId,
} from '../types/vlsi';
import {
  inspectUserPdkDeck,
  isSpectreModelSyntax,
  normalizePdkVirtualPath,
  transpileSpectreToSpice,
} from '../engine/userPdkSpiceAdapter';

export const PRIMARY_LAYER_ORDER: PrimaryLayerId[] = [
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

export const SECONDARY_LAYER_ORDER: SecondaryLayerId[] = [
  'dnwell',
  'hv_ox',
  'res_high',
  'res_xhigh',
  'mim_cap',
];

export const TERTIARY_LAYER_ORDER: TertiaryLayerId[] = [
  'passiv',
  'prbndry',
  'ind_mk',
];

export const LAYER_ORDER: BuiltinLayerId[] = [
  ...PRIMARY_LAYER_ORDER,
  ...SECONDARY_LAYER_ORDER,
  ...TERTIARY_LAYER_ORDER,
];

const BUILTIN_LAYER_SET = new Set<string>(LAYER_ORDER);

/** Core CMOS routing & active layers (Tier 1 — always visible in sidebar & Zen Mode) */
export function getPrimaryLayersForTech(tech: TechFile): LayerId[] {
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
  const beolPairs: Array<[PrimaryLayerId, PrimaryLayerId]> = [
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

/** Device, Implant & Analog Mask Layers (Tier 2 — Deep N-Well, ThickOx HV, SalBlock/High-R, XHigh-R, MIM CAPM) */
export function getSecondaryLayersForTech(tech: TechFile): LayerId[] {
  const list: LayerId[] = [];
  for (const lid of SECONDARY_LAYER_ORDER) {
    if (tech.layers[lid]) list.push(lid);
  }
  for (const lid of Object.keys(tech.layers)) {
    const def = tech.layers[lid];
    if (!BUILTIN_LAYER_SET.has(lid) && def && !def.isAuxiliary && def.tier === 'secondary') {
      list.push(lid);
    }
  }
  return list;
}

/** Packaging, Sign-Off & User/PDK-Imported Custom Drawing Layers (Tier 3 — Passivation/Pad, PR Boundary, RF Marker, Custom .lyp) */
export function getTertiaryAndCustomLayersForTech(tech: TechFile): LayerId[] {
  const list: LayerId[] = [];
  for (const lid of TERTIARY_LAYER_ORDER) {
    if (tech.layers[lid]) list.push(lid);
  }
  for (const lid of Object.keys(tech.layers)) {
    const def = tech.layers[lid];
    if (!BUILTIN_LAYER_SET.has(lid) && def && !def.isAuxiliary && def.tier !== 'secondary') {
      list.push(lid);
    }
  }
  return list;
}

/** Non-drawing Auxiliary Foundry Layers (.pin, .label, .text, .fill, .nofill, .obs, .opc) preserved for GDSII & search */
export function getAuxiliaryLayersForTech(tech: TechFile): LayerId[] {
  const list: LayerId[] = [];
  for (const lid of Object.keys(tech.layers)) {
    if (!BUILTIN_LAYER_SET.has(lid) && tech.layers[lid]?.isAuxiliary) {
      list.push(lid);
    }
  }
  return list;
}

/** All layers including Primary, Secondary, Tertiary, Custom Drawing, AND Auxiliary (lossless full stack for GDSII & search) */
export function getAllLayersForTech(tech: TechFile): LayerId[] {
  return [
    ...getPrimaryLayersForTech(tech),
    ...getSecondaryLayersForTech(tech),
    ...getTertiaryAndCustomLayersForTech(tech),
    ...getAuxiliaryLayersForTech(tech),
  ];
}

/** Active physical drawing layers (Primary + Secondary + Tertiary + Custom Drawing; excludes .pin/.lbl/.fill clutter from dropdowns & 3D toggles) */
export function getActiveLayersForTech(tech: TechFile): LayerId[] {
  return [
    ...getPrimaryLayersForTech(tech),
    ...getSecondaryLayersForTech(tech),
    ...getTertiaryAndCustomLayersForTech(tech),
  ];
}

/** Safe layer definition lookup that never crashes on custom/imported layers */
export function getLayerDefSafe(tech: TechFile, lid: LayerId): TechLayerDef {
  const found = tech.layers[lid] ?? (BASE_LAYERS as Record<string, TechLayerDef>)[lid];
  if (found) return found;
  return {
    id: lid,
    name: String(lid),
    enName: String(lid),
    trName: String(lid),
    magicAliases: [String(lid).toLowerCase()],
    color: '#94a3b8',
    borderColor: '#cbd5e1',
    pattern: 'diag-right',
    opacity: 0.45,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 0,
    minWidthLambda: 2,
    minSpacingLambda: 2,
    shortcut: '',
    zOrder: 20,
    tier: 'custom',
    role: 'custom',
    pdkLayerName: String(lid),
    gdsLayer: 200,
    gdsDatatype: 0,
    enDescription: 'Custom PDK mask layer.',
    description: 'Özel PDK maske katmanı.',
  };
}

/** Backfills newly introduced Secondary/Tertiary layers onto saved older v1.6.x TechFiles while preserving all custom layers */
export function normalizeTechFile(raw: TechFile): TechFile {
  const preset = TECH_PRESETS.find((t) => t.id === raw.id);
  const baseLayers = preset ? preset.layers : BASE_LAYERS;
  const mergedLayers: Record<string, TechLayerDef> = {};
  for (const lid of LAYER_ORDER) {
    const defBase = baseLayers[lid] ?? BASE_LAYERS[lid];
    const existing = raw.layers?.[lid];
    if (existing) {
      const baseClean = preset
        ? defBase
        : { ...defBase, gdsLayer: undefined, gdsDatatype: undefined, pdkLayerName: undefined };
      mergedLayers[lid] = { ...baseClean, ...existing };
    } else {
      mergedLayers[lid] = JSON.parse(JSON.stringify(defBase));
    }
  }
  if (raw.layers) {
    for (const lid of Object.keys(raw.layers)) {
      if (!mergedLayers[lid]) {
        const cur = raw.layers[lid];
        mergedLayers[lid] = {
          tier: cur.tier ?? 'custom',
          role: cur.role ?? 'custom',
          ...cur,
          shortcut: cur.shortcut ?? '',
          zOrder: cur.zOrder ?? 20,
          id: lid,
        };
      }
    }
  }
  return { ...raw, layers: mergedLayers };
}

export function createCustomLayerDef(opts: {
  id: string;
  enName: string;
  trName?: string;
  pdkLayerName?: string;
  gdsLayer: number;
  gdsDatatype: number;
  color?: string;
  borderColor?: string;
  pattern?: LayerPattern;
  tier?: TechLayerTier;
  role?: TechLayerRole;
  purpose?: string;
  isAuxiliary?: boolean;
  minWidthLambda?: number;
  minSpacingLambda?: number;
  sheetResOhmPerSq?: number;
  areaCapAfPerUm2?: number;
  perimCapAfPerUm?: number;
  zOrder?: number;
}): TechLayerDef {
  const cleanId = opts.id.toLowerCase().replace(/[^a-z0-9_]/g, '_') || `custom_${opts.gdsLayer}_${opts.gdsDatatype}`;
  const color = opts.color || '#38bdf8';
  return {
    id: cleanId,
    name: cleanId,
    enName: opts.enName || cleanId,
    trName: opts.trName || opts.enName || cleanId,
    magicAliases: [cleanId, (opts.pdkLayerName || cleanId).toLowerCase()],
    color,
    borderColor: opts.borderColor || color,
    pattern: opts.pattern || 'diag-right',
    opacity:
      opts.isAuxiliary || opts.role === 'auxiliary'
        ? 0.24
        : opts.role === 'boundary' || opts.role === 'well' || opts.role === 'implant'
        ? 0.28
        : 0.55,
    areaCapAfPerUm2: opts.areaCapAfPerUm2 ?? 0,
    perimCapAfPerUm: opts.perimCapAfPerUm ?? 0,
    sheetResOhmPerSq: opts.sheetResOhmPerSq ?? 0,
    minWidthLambda: opts.minWidthLambda ?? 2,
    minSpacingLambda: opts.minSpacingLambda ?? 2,
    shortcut: '',
    zOrder: opts.zOrder ?? 20,
    tier: opts.tier ?? 'custom',
    role: opts.role ?? (opts.isAuxiliary ? 'auxiliary' : 'custom'),
    pdkLayerName: opts.pdkLayerName || opts.enName || cleanId,
    gdsLayer: opts.gdsLayer,
    gdsDatatype: opts.gdsDatatype,
    purpose: opts.purpose,
    isAuxiliary: opts.isAuxiliary,
    enDescription: `Custom PDK layer (${opts.pdkLayerName || cleanId}, GDS ${opts.gdsLayer}/${opts.gdsDatatype}).`,
    description: `Özel PDK katmanı (${opts.pdkLayerName || cleanId}, GDS ${opts.gdsLayer}/${opts.gdsDatatype}).`,
  };
}

export function getLayerDisplayName(layer: TechLayerDef | undefined, lang: Language): string {
  if (!layer) return '';
  return lang === 'en' ? layer.enName || layer.trName : layer.trName;
}

export function getLayerDescription(layer: TechLayerDef | undefined, lang: Language): string {
  if (!layer) return '';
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

// ============================================================================
// 8. FP5A 0.5um 5V research PDK (fp5_tt.prm — Apache-2.0, AssassinK786/fp5-pdk)
// ============================================================================
export const FP5_PRM_CONTENT = `* ====================================================================
* fp5_tt.prm — FP5A free 0.5 um 5 V research PDK, typical (tt) corner
* Source: https://github.com/AssassinK786/fp5-pdk  fp5A/libs.tech/ngspice/fp5_tt_cards.sp (v1.2, verbatim)
* Copyright AssassinK786. Licensed under the Apache License, Version 2.0.
* BSIM3v3.1 (ngspice LEVEL 8 = HSPICE 49) fitted to public MOSIS C5 lot data.
* Research PDK: not a foundry deliverable, not fabricable as-is.
* ====================================================================
.MODEL fp5n NMOS (                                LEVEL   = 8
+VERSION = 3.1            TNOM    = 27             TOX     = 1.41e-08
+XJ      = 1.5E-7         NCH     = 1.7E17         VTH0    = 0.6490078
+K1      = 0.8791883      K2      = -0.0987192     K3      = 30.3743151
+K3B     = -8.9028418     W0      = 1E-8           NLX     = 1E-9
+DVT0W   = 0              DVT1W   = 0              DVT2W   = 0
+DVT0    = 0.7760383      DVT1    = 0.3617427      DVT2    = -0.4947423
+U0      = 448.0056882    UA      = 1E-13          UB      = 1.232756E-18
+UC      = 1.919293E-12   VSAT    = 1.853447E5     A0      = 0.6608042
+AGS     = 0.1481249      B0      = 2.156839E-6    B1      = 5E-6
+KETA    = -5.124492E-3   A1      = 2.16677E-6     A2      = 0.3
+RDSW    = 1038.18     PRWG    = 0.1064777      PRWB    = 0.0440597
+WR      = 1              WINT    = 2.288199E-7    LINT    = 4.63908e-08
+DWG     = -1.520128E-9
+DWB     = 4.808525E-8    VOFF    = 0              NFACTOR = 1.230707
+CIT     = 0              CDSC    = 2.4E-4         CDSCD   = 0
+CDSCB   = 0              ETA0    = 7.012161E-3    ETAB    = 4.092429E-4
+DSUB    = 0.2049812      PCLM    = 2.8412194      PDIBLC1 = 9.256485E-4
+PDIBLC2 = 2.355065E-3    PDIBLCB = -2.620257E-3   DROUT   = 0.0454337
+PSCBE1  = 6.464275E8     PSCBE2  = 2.427079E-4    PVAG    = 0
+DELTA   = 0.01           RSH     = 0           MOBMOD  = 1
+PRT     = 0              UTE     = -1.5           KT1     = -0.11
+KT1L    = 0              KT2     = 0.022          UA1     = 4.31E-9
+UB1     = -7.61E-18      UC1     = -5.6E-11       AT      = 3.3E4
+WL      = 0              WLN     = 1              WW      = 0
+WWN     = 1              WWL     = 0              LL      = 0
+LLN     = 1              LW      = 0              LWN     = 1
+LWL     = 0              CAPMOD  = 2              XPART   = 0.5
+CGDO    = 1.79E-10       CGSO    = 1.79E-10       CGBO    = 1E-9
+CJ      = 4.136412E-4    PB      = 0.8475328      MJ      = 0.4294826
+CJSW    = 3.231457E-10   PBSW    = 0.8            MJSW    = 0.1846141
+CJSWG   = 1.64E-10       PBSWG   = 0.8            MJSWG   = 0.1846141
+CF      = 0              PVTH0   = -0.0466277     PRDSW   = 500
+PK2     = -0.0737963     WKETA   = -0.0147458     LKETA   = -2.029778E-3    )
.MODEL fp5p PMOS (                                LEVEL   = 8
+VERSION = 3.1            TNOM    = 27             TOX     = 1.41e-08
+XJ      = 1.5E-7         NCH     = 1.7E17         VTH0    = -0.9152268
+K1      = 0.553472       K2      = 7.871921E-3    K3      = 22.5354609
+K3B     = -1.1112458     W0      = 2.03458E-6     NLX     = 1.722913E-7
+DVT0W   = 0              DVT1W   = 0              DVT2W   = 0
+DVT0    = 1.2139827      DVT1    = 0.3310703      DVT2    = -0.0693525
+U0      = 201.3603195    UA      = 2.408572E-9    UB      = 1E-21
+UC      = -1E-10         VSAT    = 8.995975E4     A0      = 0.8936587
+AGS     = 0.0900735      B0      = 7.860659E-8    B1      = 3.278183E-9
+KETA    = -4.865785E-3   A1      = 2.887338E-4    A2      = 0.6177492
+RDSW    = 2352.16            PRWG    = -0.0301252     PRWB    = -0.0443005
+WR      = 1              WINT    = 2.76783E-7     LINT    = 6.84609e-08
+DWG     = 6.999518E-10
+DWB     = -8.293887E-9   VOFF    = -0.0727048     NFACTOR = 1.0504728
+CIT     = 0              CDSC    = 2.4E-4         CDSCD   = 0
+CDSCB   = 0              ETA0    = 3.502584E-4    ETAB    = -0.2
+DSUB    = 1              PCLM    = 2.3553185      PDIBLC1 = 0.0614112
+PDIBLC2 = 2.759101E-3    PDIBLCB = -0.0320372     DROUT   = 0.2875724
+PSCBE1  = 1E8            PSCBE2  = 3.337278E-9    PVAG    = 9.077394E-4
+DELTA   = 0.01           RSH     = 0          MOBMOD  = 1
+PRT     = 0              UTE     = -1.5           KT1     = -0.11
+KT1L    = 0              KT2     = 0.022          UA1     = 4.31E-9
+UB1     = -7.61E-18      UC1     = -5.6E-11       AT      = 3.3E4
+WL      = 0              WLN     = 1              WW      = 0
+WWN     = 1              WWL     = 0              LL      = 0
+LLN     = 1              LW      = 0              LWN     = 1
+LWL     = 0              CAPMOD  = 2              XPART   = 0.5
+CGDO    = 2.1E-10        CGSO    = 2.1E-10        CGBO    = 1E-9
+CJ      = 7.174866E-4    PB      = 0.9112434      MJ      = 0.4943334
+CJSW    = 2.179589E-10   PBSW    = 0.99           MJSW    = 0.2586376
+CJSWG   = 6.4E-11        PBSWG   = 0.99           MJSWG   = 0.2586376
+CF      = 0              PVTH0   = 5.98016E-3     PRDSW   = 14.8598424
+PK2     = 3.73981E-3     WKETA   = 0.0119588      LKETA   = -0.0101021      )`;

// ============================================================================
// 9. FB5 0.5um SiGe BiCMOS research PDK, CMOS subset (fb5_tt.prm — Apache-2.0)
// ============================================================================
export const FB5_PRM_CONTENT = `* ====================================================================
* fb5_tt.prm — FB5 0.5 um SiGe BiCMOS research PDK, CMOS devices, tt corner
* Source: https://github.com/AssassinK786/fb5-pdk  models/fb5_tt_cards.sp (verbatim)
* Copyright AssassinK786. Licensed under the Apache License, Version 2.0.
* BSIM3v3.1 (ngspice LEVEL 8 = HSPICE 49) fitted to public MOSIS IBM SIGE05 lot data.
* SiGe HBT models (models/fb5_hbt*.lib) are not included: VLSI Studio has no BJT device.
* Research PDK: not an IBM product, not endorsed by IBM, not fabricable.
* ====================================================================
.MODEL fb5n NMOS (                                LEVEL   = 8
+VERSION = 3.1            TNOM    = 27             TOX     = 9.2e-09
+XJ      = 1.5E-7         NCH     = 1.7E17         VTH0    = 0.5556315
+K1      = 0.865769       K2      = -0.0580417     K3      = -0.782236
+K3B     = 0.9898713      W0      = 1E-8           NLX     = 2.117799E-7
+DVT0W   = 0              DVT1W   = 0              DVT2W   = 0
+DVT0    = 0.6261938      DVT1    = 0.2502471      DVT2    = -0.235482
+U0      = 431.9377049    UA      = 1E-13          UB      = 1.481395E-18
+UC      = 3.101649E-11   VSAT    = 1.399533E5     A0      = 0.8552245
+AGS     = 0.0267926      B0      = -5.904962E-8   B1      = -1E-7
+KETA    = -9.763284E-3   A1      = 0              A2      = 0.761884
+RDSW    = 776.7365317    PRWG    = 7.798535E-15   PRWB    = -0.0589874
+WR      = 1              WINT    = 1.096124E-7    LINT    = 9.55341E-8
+DWG     = -6.103026E-9   DWB     = -6.0937E-11    VOFF    = -0.15
+NFACTOR = 2.5            CIT     = 0              CDSC    = 2.4E-4
+CDSCD   = 0              CDSCB   = 0              ETA0    = 0.1176851
+ETAB    = -0.0395387     DSUB    = 0.6866075      PCLM    = 0.6757643
+PDIBLC1 = 7.074225E-4    PDIBLC2 = 5.322194E-3    PDIBLCB = -0.0338804
+DROUT   = 0.0500404      PSCBE1  = 2.838035E8     PSCBE2  = 1.355446E-6
+PVAG    = 0.0278533      DELTA   = 0.01           RSH     = 4.3
+MOBMOD  = 1              PRT     = 0              UTE     = -1.5
+KT1     = -0.11          KT1L    = 0              KT2     = 0.022
+UA1     = 4.31E-9        UB1     = -7.61E-18      UC1     = -5.6E-11
+AT      = 3.3E4          WL      = 0              WLN     = 1
+WW      = 0              WWN     = 1              WWL     = 0
+LL      = 0              LLN     = 1              LW      = 0
+LWN     = 1              LWL     = 0              CAPMOD  = 2
+XPART   = 0.5            CGDO    = 3.64E-10       CGSO    = 3.64E-10
+CGBO    = 8E-9           CJ      = 8.700482E-4    PB      = 0.8
+MJ      = 0.3806649      CJSW    = 1E-12          PBSW    = 0.8
+MJSW    = 0.9100091      CJSWG   = 1.64E-10       PBSWG   = 0.8
+MJSWG   = 0.9100091      CF      = 0              PVTH0   = 5.370633E-3
+PRDSW   = -43.2446245    PK2     = -8.783863E-3   WKETA   = 2.270552E-3
+LKETA   = -0.018535       )
.MODEL fb5p PMOS (                                LEVEL   = 8
+VERSION = 3.1            TNOM    = 27             TOX     = 9.2e-09
+XJ      = 1.5E-7         NCH     = 1.7E17         VTH0    = -0.5082065
+K1      = 0.8428316      K2      = -0.1           K3      = 0
+K3B     = 3.1591048      W0      = 1E-8           NLX     = 1E-9
+DVT0W   = 0              DVT1W   = 0              DVT2W   = 0
+DVT0    = 1.3079566      DVT1    = 0.4634001      DVT2    = -0.3
+U0      = 136.4163088    UA      = 1.744302E-9    UB      = 1E-21
+UC      = 1.65585E-11    VSAT    = 2E5            A0      = 0.5275486
+AGS     = 0.2026321      B0      = 2.109466E-6    B1      = 5E-6
+KETA    = -0.0180195     A1      = 4.724181E-5    A2      = 0.3869462
+RDSW    = 3E3            PRWG    = -0.074635      PRWB    = -0.0891685
+WR      = 1              WINT    = 1.028485E-7    LINT    = 1.118864E-7
+DWG     = -1.521946E-8   DWB     = 1.107491E-8    VOFF    = -0.0361606
+NFACTOR = 0.8753188      CIT     = 0              CDSC    = 2.4E-4
+CDSCD   = 0              CDSCB   = 0              ETA0    = 0.0299072
+ETAB    = -0.0661291     DSUB    = 1              PCLM    = 1.3341225
+PDIBLC1 = 0.0223303      PDIBLC2 = 4.041788E-3    PDIBLCB = -0.1
+DROUT   = 0.2094794      PSCBE1  = 1.417479E10    PSCBE2  = 1.305666E-9
+PVAG    = 0.0331204      DELTA   = 0.01           RSH     = 2.9
+MOBMOD  = 1              PRT     = 0              UTE     = -1.5
+KT1     = -0.11          KT1L    = 0              KT2     = 0.022
+UA1     = 4.31E-9        UB1     = -7.61E-18      UC1     = -5.6E-11
+AT      = 3.3E4          WL      = 0              WLN     = 1
+WW      = 0              WWN     = 1              WWL     = 0
+LL      = 0              LLN     = 1              LW      = 0
+LWN     = 1              LWL     = 0              CAPMOD  = 2
+XPART   = 0.5            CGDO    = 3.59E-10       CGSO    = 3.59E-10
+CGBO    = 8E-9           CJ      = 8.735808E-4    PB      = 0.7
+MJ      = 0.2177696      CJSW    = 1E-14          PBSW    = 0.7
+MJSW    = 0.9900099      CJSWG   = 6.4E-11        PBSWG   = 0.7
+MJSWG   = 0.9900099      CF      = 0              PVTH0   = 5.98016E-3
+PRDSW   = 14.8598424     PK2     = 3.73981E-3     WKETA   = 1.814211E-3
+LKETA   = -9.548374E-4    )`;

// ============================================================================
// 10. ETRI050 0.5um CMOS MPW design kit (GoodKook/ETRI-0.5um-CMOS-MPW-Std-Cell-DK)
// The ETRI kit is GPL-3.0, so its model cards are NOT embedded in this Apache-2.0
// project. The netlist gets an .include pointer to a local clone of the kit instead.
// ============================================================================
export const ETRI050_MODEL_POINTER = `* ====================================================================
* ETRI050 0.5 um CMOS (ETRI NSPL MPW) models: NOT embedded (kit is GPL-3.0).
* Clone https://github.com/GoodKook/ETRI-0.5um-CMOS-MPW-Std-Cell-DK next to
* this netlist (or edit the path). tech/05cmos_model_240201.lib defines the
* typical nfet / pfet (BSIM3v3.2, LEVEL 49). For corners use
*   .lib ".../tech/05cmos_mosfet_corner.lib" TT|FF|SS|FS|SF (models nmos4 / pmos4).
* ====================================================================
.include "ETRI-0.5um-CMOS-MPW-Std-Cell-DK/tech/05cmos_model_240201.lib"`;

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
    magicAliases: ['metal1', 'm1', 'met1', 'allm1'],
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
    tier: 'primary',
    role: 'metal',
    pdkLayerName: 'met6',
    gdsLayer: 18,
    gdsDatatype: 0,
    enDescription: 'Sixth-level thick top metal layer for low-resistance power/clock routing and inductors.',
    description: 'Altıncı seviye kalın üst metal (TopMetal) katmanı; düşük dirençli güç/saat hatları için kullanılır.',
  },

  // ==================== TIER 2: SECONDARY DEVICE, IMPLANT & ANALOG MASKS ====================
  dnwell: {
    id: 'dnwell',
    name: 'dnwell',
    enName: 'Deep N-Well (DNW)',
    trName: 'Derin N-Kuyu (DNW)',
    magicAliases: ['dnwell', 'dnw', 'nbulay', 'deepnwell'],
    color: '#06b6d4',
    borderColor: '#22d3ee',
    pattern: 'well',
    opacity: 0.22,
    areaCapAfPerUm2: 18,
    perimCapAfPerUm: 12,
    sheetResOhmPerSq: 900,
    minWidthLambda: 14,
    minSpacingLambda: 10,
    shortcut: '',
    zOrder: 0,
    tier: 'secondary',
    role: 'well',
    pdkLayerName: 'dnwell.drawing',
    gdsLayer: 19,
    gdsDatatype: 0,
    enDescription: 'Triple-well buried N-layer isolating enclosed P-well / analog RF NMOS bulk from noisy digital substrate.',
    description: 'Analog/RF NMOS gövdesini gürültülü sayısal P-alttaştan izole eden üçlü-kuyu gömülü Derin N-Kuyu maskesi.',
  },
  hv_ox: {
    id: 'hv_ox',
    name: 'hv_ox',
    enName: 'Thick Gate Oxide (HV)',
    trName: 'Kalın Oksit (HV / I/O)',
    magicAliases: ['hv_ox', 'hvi', 'dualgate', 'thickgateox', 'mv_ox'],
    color: '#f59e0b',
    borderColor: '#fbbf24',
    pattern: 'dots',
    opacity: 0.24,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 0,
    minWidthLambda: 6,
    minSpacingLambda: 4,
    shortcut: '',
    zOrder: 5.5,
    tier: 'secondary',
    role: 'implant',
    pdkLayerName: 'hvi.drawing',
    gdsLayer: 20,
    gdsDatatype: 0,
    enDescription: 'Thick gate-oxide / high-voltage implant marker converting enclosed MOSFETs to 3.3V–5V I/O transistors.',
    description: 'İçindeki MOSFET’leri yüksek voltajlı (3.3V–5V I/O) kalın kapı oksitli transistörlere dönüştüren implant maskesi.',
  },
  res_high: {
    id: 'res_high',
    name: 'res_high',
    enName: 'SalBlock / High-R',
    trName: 'Salicide Blok / Yüksek-R',
    magicAliases: ['res_high', 'rpm', 'sab', 'salblock', 'rppd', 'polyres'],
    color: '#d946ef',
    borderColor: '#f0abfc',
    pattern: 'cross',
    opacity: 0.44,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 300,
    minWidthLambda: 2,
    minSpacingLambda: 2,
    shortcut: '',
    zOrder: 6.2,
    tier: 'secondary',
    role: 'res_marker',
    pdkLayerName: 'rpm.drawing',
    gdsLayer: 21,
    gdsDatatype: 0,
    enDescription: 'Salicide-block / precision high-R mask. Over Poly: High-R Poly resistor (~300 Ω/□). Over N+/P+ Diff or N-Well: unsalicided diffusion / well resistor.',
    description: 'Salicide engel / hassas direnç maskesi. Poly üzerinde Yüksek-R Poly (~300 Ω/□), Diff veya N-Well üzerinde difüzyon/kuyu direnci oluşturur.',
  },
  res_xhigh: {
    id: 'res_xhigh',
    name: 'res_xhigh',
    enName: 'XHigh-R Poly Mask',
    trName: 'Çok Yüksek-R Poly Maskesi',
    magicAliases: ['res_xhigh', 'urpm', 'rhigh', 'res_mk', 'xhpoly'],
    color: '#fb7185',
    borderColor: '#fda4af',
    pattern: 'diag-left',
    opacity: 0.48,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 1500,
    minWidthLambda: 2,
    minSpacingLambda: 2,
    shortcut: '',
    zOrder: 6.4,
    tier: 'secondary',
    role: 'res_marker',
    pdkLayerName: 'urpm.drawing',
    gdsLayer: 22,
    gdsDatatype: 0,
    enDescription: 'Extra-high-resistance unsalicided poly implant mask (1.3–3 kΩ/□) for compact mega-ohm analog bias & feedback resistors.',
    description: 'Kompakt analog öngerilim dirençleri için çok yüksek yüzey dirençli (1.3–3 kΩ/□) katkılı poly maskesi.',
  },
  mim_cap: {
    id: 'mim_cap',
    name: 'mim_cap',
    enName: 'MIM Dielectric (CAPM)',
    trName: 'MIM Dielektrik (CAPM)',
    magicAliases: ['mim_cap', 'capm', 'cap2m', 'cmim', 'mim', 'mim_l_mk'],
    color: '#14b8a6',
    borderColor: '#5eead4',
    pattern: 'cross',
    opacity: 0.52,
    areaCapAfPerUm2: 1800,
    perimCapAfPerUm: 160,
    sheetResOhmPerSq: 0,
    minWidthLambda: 6,
    minSpacingLambda: 4,
    shortcut: '',
    zOrder: 12.5,
    tier: 'secondary',
    role: 'cap_dielectric',
    pdkLayerName: 'capm.drawing',
    gdsLayer: 23,
    gdsDatatype: 0,
    enDescription: 'High-k thin insulator / top-plate mask defining physical Metal-Insulator-Metal (MIM) capacitors between upper metal layers.',
    description: 'Üst metal katmanları arasında gerçek fiziksel MIM kapasitör tanımlayan ince yüksek-k dielektrik maskesi.',
  },

  // ==================== TIER 3: PACKAGING, SIGN-OFF & BOUNDARY LAYERS ====================
  passiv: {
    id: 'passiv',
    name: 'passiv',
    enName: 'Passivation / Pad',
    trName: 'Pasivasyon / Pad Penceresi',
    magicAliases: ['passiv', 'pad', 'glass', 'cbm', 'padopen'],
    color: '#38bdf8',
    borderColor: '#bae6fd',
    pattern: 'well',
    opacity: 0.28,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 0,
    minWidthLambda: 10,
    minSpacingLambda: 6,
    shortcut: '',
    zOrder: 18,
    tier: 'tertiary',
    role: 'passivation',
    pdkLayerName: 'pad.drawing',
    gdsLayer: 24,
    gdsDatatype: 0,
    enDescription: 'Top SiN/SiO2 passivation glass opening exposing thick top metal for Au wirebonding or flip-chip bumps.',
    description: 'Altın tel bağlama (wirebond) veya lehim topu için üst metali açığa çıkaran pasivasyon camı penceresi.',
  },
  prbndry: {
    id: 'prbndry',
    name: 'prbndry',
    enName: 'PR Cell Boundary',
    trName: 'Hücre Sınırı (PRBoundary)',
    magicAliases: ['prbndry', 'prboundary', 'pr_bndry', 'boundary', 'outline'],
    color: '#94a3b8',
    borderColor: '#e2e8f0',
    pattern: 'well',
    opacity: 0.14,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 0,
    minWidthLambda: 4,
    minSpacingLambda: 0,
    shortcut: '',
    zOrder: 19,
    tier: 'tertiary',
    role: 'boundary',
    pdkLayerName: 'prBoundary',
    gdsLayer: 25,
    gdsDatatype: 0,
    enDescription: 'Non-printed Place & Route cell abutment outline defining standard-cell pitch & macro footprint.',
    description: 'Standart hücre ve makro yerleşim (Place & Route) hizalama sınır çerçevesi (silikona basılmaz).',
  },
  ind_mk: {
    id: 'ind_mk',
    name: 'ind_mk',
    enName: 'RF Inductor / Block',
    trName: 'RF İndüktör / Fill Blok',
    magicAliases: ['ind_mk', 'ind', 'areaid', 'nofill', 'dum_ex'],
    color: '#c084fc',
    borderColor: '#e9d5ff',
    pattern: 'dots',
    opacity: 0.22,
    areaCapAfPerUm2: 0,
    perimCapAfPerUm: 0,
    sheetResOhmPerSq: 0,
    minWidthLambda: 6,
    minSpacingLambda: 4,
    shortcut: '',
    zOrder: 17,
    tier: 'tertiary',
    role: 'boundary',
    pdkLayerName: 'ind_mk',
    gdsLayer: 26,
    gdsDatatype: 0,
    enDescription: 'RF planar spiral inductor recognition & dummy metal fill keep-out exclusion zone.',
    description: 'RF spiral indüktör tanıma ve yapay metal dolgu (dummy fill) yasaklama bölgesi.',
  },
};

function buildCustomLayers(
  overrides: Partial<Record<BuiltinLayerId, Partial<TechLayerDef>>>
): Record<string, TechLayerDef> {
  const copy: Record<string, TechLayerDef> = JSON.parse(JSON.stringify(BASE_LAYERS));
  for (const k of Object.keys(overrides) as BuiltinLayerId[]) {
    if (copy[k]) {
      copy[k] = { ...copy[k], ...overrides[k] };
    }
  }
  return copy;
}

export const TECH_PRESETS: TechFile[] = [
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
      ndiff: { areaCapAfPerUm2: 930, perimCapAfPerUm: 215, sheetResOhmPerSq: 120, pdkLayerName: 'diff+nsdm', gdsLayer: 65, gdsDatatype: 20 },
      pdiff: { areaCapAfPerUm2: 1150, perimCapAfPerUm: 205, sheetResOhmPerSq: 197, pdkLayerName: 'diff+psdm', gdsLayer: 65, gdsDatatype: 20 },
      poly: { areaCapAfPerUm2: 106, perimCapAfPerUm: 55, sheetResOhmPerSq: 48.2, pdkLayerName: 'poly.drawing', gdsLayer: 66, gdsDatatype: 20 },
      metal1: { areaCapAfPerUm2: 37, perimCapAfPerUm: 41, sheetResOhmPerSq: 0.125, pdkLayerName: 'met1.drawing', gdsLayer: 68, gdsDatatype: 20 },
      metal2: { areaCapAfPerUm2: 17, perimCapAfPerUm: 35, sheetResOhmPerSq: 0.047, pdkLayerName: 'met2.drawing', gdsLayer: 69, gdsDatatype: 20 },
      dnwell: { pdkLayerName: 'dnwell.drawing', gdsLayer: 64, gdsDatatype: 18 },
      hv_ox: { pdkLayerName: 'hvi.drawing', gdsLayer: 75, gdsDatatype: 20 },
      res_high: { pdkLayerName: 'rpm.drawing', gdsLayer: 86, gdsDatatype: 20, sheetResOhmPerSq: 300 },
      res_xhigh: { pdkLayerName: 'urpm.drawing', gdsLayer: 79, gdsDatatype: 20, sheetResOhmPerSq: 2000 },
      mim_cap: { pdkLayerName: 'capm.drawing', gdsLayer: 89, gdsDatatype: 44, areaCapAfPerUm2: 2000, perimCapAfPerUm: 190 },
      passiv: { pdkLayerName: 'pad.drawing', gdsLayer: 76, gdsDatatype: 20 },
      prbndry: { pdkLayerName: 'prBoundary.boundary', gdsLayer: 235, gdsDatatype: 4 },
      ind_mk: { pdkLayerName: 'areaid.rf', gdsLayer: 81, gdsDatatype: 14 },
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
      ndiff: { areaCapAfPerUm2: 780, perimCapAfPerUm: 240, sheetResOhmPerSq: 60, pdkLayerName: 'COMP+Nplus', gdsLayer: 22, gdsDatatype: 0 },
      pdiff: { areaCapAfPerUm2: 920, perimCapAfPerUm: 220, sheetResOhmPerSq: 185, pdkLayerName: 'COMP+Pplus', gdsLayer: 22, gdsDatatype: 0 },
      poly: { areaCapAfPerUm2: 92, perimCapAfPerUm: 52, sheetResOhmPerSq: 8.0, pdkLayerName: 'Poly2', gdsLayer: 30, gdsDatatype: 0 },
      metal1: { areaCapAfPerUm2: 34, perimCapAfPerUm: 43, sheetResOhmPerSq: 0.09, pdkLayerName: 'Metal1', gdsLayer: 34, gdsDatatype: 0 },
      metal2: { areaCapAfPerUm2: 16, perimCapAfPerUm: 36, sheetResOhmPerSq: 0.06, pdkLayerName: 'Metal2', gdsLayer: 36, gdsDatatype: 0 },
      dnwell: { pdkLayerName: 'DNWELL', gdsLayer: 12, gdsDatatype: 0 },
      hv_ox: { pdkLayerName: 'Dualgate', gdsLayer: 55, gdsDatatype: 0 },
      res_high: { pdkLayerName: 'SAB', gdsLayer: 49, gdsDatatype: 0, sheetResOhmPerSq: 350 },
      res_xhigh: { pdkLayerName: 'RES_MK', gdsLayer: 110, gdsDatatype: 5, sheetResOhmPerSq: 3000 },
      mim_cap: { pdkLayerName: 'MIM_L_MK', gdsLayer: 117, gdsDatatype: 5, areaCapAfPerUm2: 2000, perimCapAfPerUm: 160 },
      passiv: { pdkLayerName: 'PAD', gdsLayer: 37, gdsDatatype: 0 },
      prbndry: { pdkLayerName: 'PR_bndry', gdsLayer: 0, gdsDatatype: 0 },
      ind_mk: { pdkLayerName: 'IND_MK', gdsLayer: 151, gdsDatatype: 5 },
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
      ndiff: { areaCapAfPerUm2: 1250, perimCapAfPerUm: 210, sheetResOhmPerSq: 75, pdkLayerName: 'Activ+nSD', gdsLayer: 1, gdsDatatype: 0 },
      pdiff: { areaCapAfPerUm2: 1380, perimCapAfPerUm: 195, sheetResOhmPerSq: 150, pdkLayerName: 'Activ+pSD', gdsLayer: 1, gdsDatatype: 0 },
      poly: { areaCapAfPerUm2: 118, perimCapAfPerUm: 58, sheetResOhmPerSq: 7.0, pdkLayerName: 'GatPoly', gdsLayer: 5, gdsDatatype: 0 },
      metal1: { areaCapAfPerUm2: 42, perimCapAfPerUm: 45, sheetResOhmPerSq: 0.095, pdkLayerName: 'Metal1', gdsLayer: 8, gdsDatatype: 0 },
      metal2: { areaCapAfPerUm2: 21, perimCapAfPerUm: 38, sheetResOhmPerSq: 0.065, pdkLayerName: 'Metal2', gdsLayer: 10, gdsDatatype: 0 },
      dnwell: { pdkLayerName: 'nBuLay', gdsLayer: 32, gdsDatatype: 0 },
      hv_ox: { pdkLayerName: 'ThickGateOx', gdsLayer: 44, gdsDatatype: 0 },
      res_high: { pdkLayerName: 'SalBlock', gdsLayer: 28, gdsDatatype: 0, sheetResOhmPerSq: 260 },
      res_xhigh: { pdkLayerName: 'PolyRes', gdsLayer: 128, gdsDatatype: 0, sheetResOhmPerSq: 1360 },
      mim_cap: { pdkLayerName: 'MIM', gdsLayer: 36, gdsDatatype: 0, areaCapAfPerUm2: 1500, perimCapAfPerUm: 150 },
      passiv: { pdkLayerName: 'Passiv', gdsLayer: 9, gdsDatatype: 0 },
      prbndry: { pdkLayerName: 'prBoundary', gdsLayer: 189, gdsDatatype: 0 },
      ind_mk: { pdkLayerName: 'IND', gdsLayer: 27, gdsDatatype: 0 },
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
    id: 'fp5a_pdk',
    name: 'FP5A 0.5um (3M) — Open Research PDK (λ=0.30µm, 5.0V)',
    processNode: 'FP5A 0.5 µm 5 V Open Research PDK (C5 class, 3 Metals, Apache-2.0)',
    lambdaUm: 0.3,
    maxMetalLayers: 3,
    defaultVdd: 5.0,
    prmFileName: 'fp5_tt.prm',
    rawSpiceModels: FP5_PRM_CONTENT,
    enDescription:
      'FP5A free 0.5um 5V research PDK (github.com/AssassinK786/fp5-pdk, Apache-2.0): fp5n/fp5p BSIM3v3 tt models from public MOSIS C5 lot data, MOSIS SCMOS SUBM lambda rules (1λ=0.30µm, Lmin=2λ=0.6µm, VDD=5V), SCMOS GDS numbering. Not fabricable.',
    description:
      'FP5A açık 0.5µm 5V araştırma PDK (github.com/AssassinK786/fp5-pdk, Apache-2.0): halka açık MOSIS C5 verisinden fp5n/fp5p BSIM3v3 tt modelleri, MOSIS SCMOS SUBM lambda kuralları (1λ=0.30µm, Lmin=0.6µm, VDD=5V). Üretime uygun değildir.',
    layers: buildCustomLayers({
      nwell: { pdkLayerName: 'nwell', gdsLayer: 42, gdsDatatype: 0, minWidthLambda: 12, minSpacingLambda: 6 },
      ndiff: { pdkLayerName: 'active+nselect', gdsLayer: 43, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 414, perimCapAfPerUm: 323, sheetResOhmPerSq: 84 },
      pdiff: { pdkLayerName: 'active+pselect', gdsLayer: 43, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 717, perimCapAfPerUm: 218, sheetResOhmPerSq: 106 },
      ntap: { pdkLayerName: 'active+nselect (tap)', gdsLayer: 43, gdsDatatype: 0 },
      ptap: { pdkLayerName: 'active+pselect (tap)', gdsLayer: 43, gdsDatatype: 0 },
      poly: { pdkLayerName: 'poly', gdsLayer: 46, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3, areaCapAfPerUm2: 88, perimCapAfPerUm: 54, sheetResOhmPerSq: 22.4 },
      contact: { pdkLayerName: 'active_contact', gdsLayer: 48, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal1: { pdkLayerName: 'metal1', gdsLayer: 49, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 31, perimCapAfPerUm: 44, sheetResOhmPerSq: 0.09 },
      via1: { pdkLayerName: 'via1', gdsLayer: 50, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal2: { pdkLayerName: 'metal2', gdsLayer: 51, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 14, perimCapAfPerUm: 36, sheetResOhmPerSq: 0.09 },
      via2: { pdkLayerName: 'via2', gdsLayer: 61, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal3: { pdkLayerName: 'metal3', gdsLayer: 62, gdsDatatype: 0, minWidthLambda: 5, minSpacingLambda: 3, areaCapAfPerUm2: 9, perimCapAfPerUm: 30, sheetResOhmPerSq: 0.05 },
      res_high: { pdkLayerName: 'hires (hi-res implant)', gdsLayer: 34, gdsDatatype: 0, sheetResOhmPerSq: 1030 },
      // poly1-poly2 cap (GDS 56) is not mapped to mim_cap: the foundry MIM.PLATES_MISSING rule expects metal plates.
      passiv: { pdkLayerName: 'glass', gdsLayer: 52, gdsDatatype: 0 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 6,
      nwellSpacingNdiffLambda: 6,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 12,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'fp5n',
        type: 'NMOS',
        level: 49,
        vto: 0.649,
        kp: '110u',
        gamma: 0.879,
        phi: 0.84,
        lambda: 0.03,
        tox: '1.41E-8',
        cj: '4.14E-4',
        cjsw: '3.23E-10',
        cgso: '1.79E-10',
        cgdo: '1.79E-10',
      },
      pmos: {
        modelName: 'fp5p',
        type: 'PMOS',
        level: 49,
        vto: -0.915,
        kp: '49u',
        gamma: 0.553,
        phi: 0.84,
        lambda: 0.04,
        tox: '1.41E-8',
        cj: '7.17E-4',
        cjsw: '2.18E-10',
        cgso: '2.1E-10',
        cgdo: '2.1E-10',
      },
    },
  },
  // FB5 0.5um SiGe BiCMOS (3M, CMOS subset) — Open Research PDK (λ=0.30µm, 3.3V)
  {
    id: 'fb5_pdk',
    name: 'FB5 0.5um SiGe BiCMOS (3M, CMOS subset) — Open Research PDK (λ=0.30µm, 3.3V)',
    processNode: 'FB5 0.5 µm SiGe BiCMOS Open Research PDK — CMOS devices (3 Metals shown, Apache-2.0)',
    lambdaUm: 0.3,
    maxMetalLayers: 3,
    defaultVdd: 3.3,
    prmFileName: 'fb5_tt.prm',
    rawSpiceModels: FB5_PRM_CONTENT,
    enDescription:
      'FB5 0.5um SiGe BiCMOS research PDK (github.com/AssassinK786/fb5-pdk, Apache-2.0), CMOS subset: fb5n/fb5p BSIM3v3 tt models from public MOSIS IBM SIGE05 lot data, MOSIS SCMOS SUBM lambda rules (1λ=0.30µm, Lmin=0.6µm, VDD=3.3V). SiGe HBTs and metal4 are not represented. Not an IBM product; not fabricable.',
    description:
      'FB5 0.5µm SiGe BiCMOS araştırma PDK (github.com/AssassinK786/fb5-pdk, Apache-2.0), CMOS alt kümesi: halka açık MOSIS IBM SIGE05 verisinden fb5n/fb5p BSIM3v3 tt modelleri, MOSIS SCMOS SUBM lambda kuralları (1λ=0.30µm, Lmin=0.6µm, VDD=3.3V). SiGe HBT ve metal4 dahil değildir.',
    layers: buildCustomLayers({
      nwell: { pdkLayerName: 'nwell', gdsLayer: 42, gdsDatatype: 0, minWidthLambda: 12, minSpacingLambda: 6 },
      ndiff: { pdkLayerName: 'active+nselect', gdsLayer: 43, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 870, perimCapAfPerUm: 1, sheetResOhmPerSq: 20.2 },
      pdiff: { pdkLayerName: 'active+pselect', gdsLayer: 43, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 874, perimCapAfPerUm: 0.01, sheetResOhmPerSq: 75 },
      ntap: { pdkLayerName: 'active+nselect (tap)', gdsLayer: 43, gdsDatatype: 0 },
      ptap: { pdkLayerName: 'active+pselect (tap)', gdsLayer: 43, gdsDatatype: 0 },
      poly: { pdkLayerName: 'poly', gdsLayer: 46, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3, areaCapAfPerUm2: 95, perimCapAfPerUm: 54, sheetResOhmPerSq: 2.9 },
      contact: { pdkLayerName: 'active_contact', gdsLayer: 48, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal1: { pdkLayerName: 'metal1', gdsLayer: 49, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 31, perimCapAfPerUm: 44, sheetResOhmPerSq: 0.08 },
      via1: { pdkLayerName: 'via1', gdsLayer: 50, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal2: { pdkLayerName: 'metal2', gdsLayer: 51, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3, areaCapAfPerUm2: 14, perimCapAfPerUm: 36, sheetResOhmPerSq: 0.05 },
      via2: { pdkLayerName: 'via2', gdsLayer: 61, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal3: { pdkLayerName: 'metal3', gdsLayer: 62, gdsDatatype: 0, minWidthLambda: 5, minSpacingLambda: 3, areaCapAfPerUm2: 9, perimCapAfPerUm: 30, sheetResOhmPerSq: 0.04 },
      res_high: { pdkLayerName: 'hires (RI hi-res implant)', gdsLayer: 34, gdsDatatype: 0, sheetResOhmPerSq: 1593 },
      mim_cap: { pdkLayerName: 'mim_top', gdsLayer: 88, gdsDatatype: 0, areaCapAfPerUm2: 1270, perimCapAfPerUm: 80 },
      passiv: { pdkLayerName: 'glass', gdsLayer: 52, gdsDatatype: 0 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 6,
      nwellSpacingNdiffLambda: 6,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 12,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'fb5n',
        type: 'NMOS',
        level: 49,
        vto: 0.556,
        kp: '162u',
        gamma: 0.866,
        phi: 0.84,
        lambda: 0.05,
        tox: '9.2E-9',
        cj: '8.70E-4',
        cjsw: '1E-12',
        cgso: '3.64E-10',
        cgdo: '3.64E-10',
      },
      pmos: {
        modelName: 'fb5p',
        type: 'PMOS',
        level: 49,
        vto: -0.508,
        kp: '51u',
        gamma: 0.843,
        phi: 0.84,
        lambda: 0.06,
        tox: '9.2E-9',
        cj: '8.74E-4',
        cjsw: '1E-14',
        cgso: '3.59E-10',
        cgdo: '3.59E-10',
      },
    },
  },
  // ETRI050 0.5um (3M) — ETRI CMOS MPW design kit (λ=0.30µm, 5.0V)
  {
    id: 'etri050',
    name: 'ETRI050 0.5um (3M) — ETRI CMOS MPW DK (λ=0.30µm, 5.0V)',
    processNode: 'ETRI 0.5 µm CMOS MPW (SCN3ME_SUBM-style lambda rules, 3 Metals; models referenced, not embedded)',
    lambdaUm: 0.3,
    maxMetalLayers: 3,
    defaultVdd: 5.0,
    prmFileName: 'ETRI-0.5um-CMOS-MPW-Std-Cell-DK/tech/05cmos_model_240201.lib',
    rawSpiceModels: ETRI050_MODEL_POINTER,
    enDescription:
      'ETRI 0.5um CMOS MPW process as packaged by the open-source design kit github.com/GoodKook/ETRI-0.5um-CMOS-MPW-Std-Cell-DK (GPL-3.0). Rule values from its Magic SCN3ME_SUBM.30.ETRI deck (1λ=0.30µm, Lmin=2λ=0.6µm, VDD=5V) and GDS numbers from its ETRI CIF style. Model cards are not embedded: exported netlists .include tech/05cmos_model_240201.lib (nfet/pfet) from a local clone of the kit.',
    description:
      'Açık kaynak tasarım kiti github.com/GoodKook/ETRI-0.5um-CMOS-MPW-Std-Cell-DK (GPL-3.0) ile ETRI 0.5µm CMOS MPW süreci. Kural değerleri Magic SCN3ME_SUBM.30.ETRI destesinden (1λ=0.30µm, Lmin=0.6µm, VDD=5V). Model kartları gömülü değildir: netlist, kitin yerel kopyasındaki tech/05cmos_model_240201.lib dosyasını .include ile kullanır.',
    layers: buildCustomLayers({
      nwell: { pdkLayerName: 'NWELL', gdsLayer: 2, gdsDatatype: 0, minWidthLambda: 9, minSpacingLambda: 5 },
      ndiff: { pdkLayerName: 'ACT+NSD', gdsLayer: 11, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3 },
      pdiff: { pdkLayerName: 'ACT+PSD', gdsLayer: 11, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3 },
      ntap: { pdkLayerName: 'ACT+NSD (tap)', gdsLayer: 11, gdsDatatype: 0 },
      ptap: { pdkLayerName: 'ACT+PSD (tap)', gdsLayer: 11, gdsDatatype: 0 },
      poly: { pdkLayerName: 'POLY1', gdsLayer: 12, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 2 },
      contact: { pdkLayerName: 'CONT', gdsLayer: 31, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal1: { pdkLayerName: 'MET1', gdsLayer: 32, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3 },
      // Via cuts kept at the SCMOS 2λ size used by VLSI Studio's generators (ETRI Magic draws 3λ, ETRI KLayout requires 0.8 µm).
      via1: { pdkLayerName: 'VIA1', gdsLayer: 33, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal2: { pdkLayerName: 'MET2', gdsLayer: 34, gdsDatatype: 0, minWidthLambda: 3, minSpacingLambda: 3 },
      via2: { pdkLayerName: 'VIA2', gdsLayer: 35, gdsDatatype: 0, minWidthLambda: 2, minSpacingLambda: 3 },
      metal3: { pdkLayerName: 'MET3', gdsLayer: 36, gdsDatatype: 0, minWidthLambda: 4, minSpacingLambda: 3 },
      // POLY2 PIP cap (GDS 13) is not mapped to mim_cap: the foundry MIM.PLATES_MISSING rule expects metal plates.
      passiv: { pdkLayerName: 'PAD opening', gdsLayer: 37, gdsDatatype: 0 },
    }),
    drcRules: {
      polyOverhangDiffLambda: 2,
      diffOverhangPolyLambda: 3,
      nwellEnclosurePdiffLambda: 6,
      nwellSpacingNdiffLambda: 6,
      contactMinSizeLambda: 2,
      contactMaxSizeLambda: 2,
      contactEnclosureDiffLambda: 1,
      contactEnclosurePolyLambda: 1,
      contactEnclosureMetal1Lambda: 1,
      via1SizeLambda: 2,
      via1EnclosureMetal1Lambda: 1,
      via1EnclosureMetal2Lambda: 1,
      ndiffToPdiffSpacingLambda: 12,
      polyToDiffSpacingLambda: 1,
    },
    models: {
      nmos: {
        modelName: 'nfet',
        type: 'NMOS',
        level: 49,
        vto: 0.685,
        kp: '165u',
        gamma: 0.716,
        phi: 0.84,
        lambda: 0.03,
        tox: '1.05E-8',
        cj: '6.83E-4',
        cjsw: '3.29E-10',
        cgso: '3.37E-10',
        cgdo: '3.37E-10',
      },
      pmos: {
        modelName: 'pfet',
        type: 'PMOS',
        level: 49,
        vto: -0.956,
        kp: '88u',
        gamma: 0.507,
        phi: 0.84,
        lambda: 0.04,
        tox: '1.05E-8',
        cj: '7.88E-4',
        cjsw: '2.42E-10',
        cgso: '2.25E-10',
        cgdo: '2.25E-10',
      },
    },
  },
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
  // FP5A 0.5um (3M) — Open Research PDK (λ=0.30µm, 5.0V)
];

// ============================================================================
// UNIVERSAL PRO OPEN-PDK PARSER SUITE
// Supports: KLayout (.lyp / .lyt), Technology LEF (.tlef / .lef),
//           Stream Layer Map (.layermap / .map), Standard S-Expr (.tf),
//           Magic (.tech), and SPICE MOSFET Models (.prm / .lib / .spice / .mdl)
// ============================================================================

const AUXILIARY_PURPOSE_RE =
  /^(pin|label|lbl|text|txt|net|fill|filler|nofill|fillopc|viafill|viafillopc|obs|lefobs|blk|block|blockage|opc|iopc|lvs|drc|mask|maskadd|maskdrop|dummy|odummy|slit|slot|norcx|short|err|error|check|probe|prob|port|comment|doc|info|debug|pass|fail|violation|rule|case|lefpin|spnet|via_pin|res|cap|hv|marker|bdoma)$/i;

const AUXILIARY_PURPOSE_SUBSTR_RE =
  /(?:dummy|odummy|fill|opc|slot|slit|block|symbol|probe|bdoma|^size\d+$|^m\dp\dvto\dp\dv$|(?:^|_)mk$|(?:frame|bound|macro|pad)mk$)/i;

const PHYSICAL_RECOGNITION_MK_RE =
  /^(ind_mk|res_mk|mim_l_mk|cap_mk|esd_mk|bjt_mk|diode_mk|hv_mk|mos_mk|fuse_mk|polyres|salblock)$/i;

/** Canonical name -> built-in layer ID map spanning open-source & industry-standard PDK naming conventions */
const CANONICAL_BUILTIN_ALIAS_MAP: Record<string, BuiltinLayerId> = {
  // Tier 1: Core CMOS FEOL & BEOL
  nwell: 'nwell',
  nwel: 'nwell',
  nwl: 'nwell',
  nw: 'nwell',
  well: 'nwell',
  allnwell: 'nwell',
  ndiff: 'ndiff',
  ndiffusion: 'ndiff',
  activ: 'ndiff',
  active: 'ndiff',
  act: 'ndiff',
  aa: 'ndiff',
  diff: 'ndiff',
  comp: 'ndiff',
  od: 'ndiff',
  rx: 'ndiff',
  allnactive: 'ndiff',
  pdiff: 'pdiff',
  pdiffusion: 'pdiff',
  allpactive: 'pdiff',
  ntap: 'ntap',
  nsc: 'ntap',
  nsubdiff: 'ntap',
  ptap: 'ptap',
  psc: 'ptap',
  psubdiff: 'ptap',
  poly: 'poly',
  poly1: 'poly',
  poly2: 'poly',
  polysilicon: 'poly',
  gatpoly: 'poly',
  gate: 'poly',
  gt: 'poly',
  po: 'poly',
  po1: 'poly',
  allpoly: 'poly',
  contact: 'contact',
  cont: 'contact',
  cnt: 'contact',
  con: 'contact',
  licon1: 'contact',
  licon: 'contact',
  ca: 'contact',
  co: 'contact',
  ct: 'contact',
  v0: 'contact',
  m1c: 'contact',
  sdcon: 'contact',
  ndc: 'contact',
  pdc: 'contact',
  pc: 'contact',
  metal1: 'metal1',
  met1: 'metal1',
  me1: 'metal1',
  mt1: 'metal1',
  m1: 'metal1',
  allm1: 'metal1',
  via1: 'via1',
  via: 'via1',
  vi1: 'via1',
  va1: 'via1',
  v1: 'via1',
  m2c: 'via1',
  m2contact: 'via1',
  metal2: 'metal2',
  met2: 'metal2',
  me2: 'metal2',
  mt2: 'metal2',
  m2: 'metal2',
  allm2: 'metal2',
  via2: 'via2',
  vi2: 'via2',
  va2: 'via2',
  v2: 'via2',
  m3c: 'via2',
  metal3: 'metal3',
  met3: 'metal3',
  me3: 'metal3',
  mt3: 'metal3',
  m3: 'metal3',
  allm3: 'metal3',
  via3: 'via3',
  vi3: 'via3',
  va3: 'via3',
  v3: 'via3',
  m4c: 'via3',
  metal4: 'metal4',
  met4: 'metal4',
  me4: 'metal4',
  mt4: 'metal4',
  m4: 'metal4',
  allm4: 'metal4',
  via4: 'via4',
  vi4: 'via4',
  va4: 'via4',
  v4: 'via4',
  m5c: 'via4',
  metal5: 'metal5',
  met5: 'metal5',
  me5: 'metal5',
  mt5: 'metal5',
  m5: 'metal5',
  allm5: 'metal5',
  via5: 'via5',
  vi5: 'via5',
  va5: 'via5',
  v5: 'via5',
  tv1: 'via5',
  topvia1: 'via5',
  m6c: 'via5',
  metal6: 'metal6',
  met6: 'metal6',
  me6: 'metal6',
  mt6: 'metal6',
  m6: 'metal6',
  tm1: 'metal6',
  topmetal1: 'metal6',
  metaltop: 'metal6',
  ap: 'metal6',
  allm6: 'metal6',
  // Tier 2: Secondary Device, Implant & Analog Masks
  dnwell: 'dnwell',
  dnwel: 'dnwell',
  dnwl: 'dnwell',
  dnw: 'dnwell',
  deepnw: 'dnwell',
  nbulay: 'dnwell',
  deepnwell: 'dnwell',
  deep_nwell: 'dnwell',
  hv_ox: 'hv_ox',
  hvi: 'hv_ox',
  od2: 'hv_ox',
  tg: 'hv_ox',
  dg: 'hv_ox',
  dualgate: 'hv_ox',
  thickgateox: 'hv_ox',
  mv_ox: 'hv_ox',
  res_high: 'res_high',
  rpm: 'res_high',
  rpo: 'res_high',
  op: 'res_high',
  sblk: 'res_high',
  sab: 'res_high',
  salblock: 'res_high',
  rppd: 'res_high',
  res_xhigh: 'res_xhigh',
  urpm: 'res_xhigh',
  hrp: 'res_xhigh',
  polyres: 'res_xhigh',
  rhigh: 'res_xhigh',
  res_mk: 'res_xhigh',
  xhpoly: 'res_xhigh',
  mim_cap: 'mim_cap',
  capm: 'mim_cap',
  ctm: 'mim_cap',
  mmc: 'mim_cap',
  mimcap: 'mim_cap',
  mim: 'mim_cap',
  cmim: 'mim_cap',
  mim_l_mk: 'mim_cap',
  cap2m: 'mim_cap',
  // Tier 3: Packaging, Sign-Off & Boundaries
  passiv: 'passiv',
  pad: 'passiv',
  glass: 'passiv',
  cb: 'passiv',
  cb2: 'passiv',
  cbm: 'passiv',
  pv: 'passiv',
  padopen: 'passiv',
  passivation: 'passiv',
  prbndry: 'prbndry',
  prboundary: 'prbndry',
  pr_bndry: 'prbndry',
  outline: 'prbndry',
  cellbound: 'prbndry',
  bound: 'prbndry',
  ind_mk: 'ind_mk',
  ind: 'ind_mk',
  inductor: 'ind_mk',
};

interface ParsedFoundryLayerIdentity {
  layerBase: string;
  purpose: string;
  displayName: string;
  isAuxiliary: boolean;
}

/**
 * Normalizes layer names from all major real-world KLayout .lyp / .layermap / .tf conventions:
 * - Sky130:    "met1.drawing - 68/20"
 * - IHP:       "Activ.drawing", "Metal1.filler"
 * - GF180:     <name/> empty, <source>COMP 22/0@1</source>
 * - ASAP7/GT2: "19   / 0     M1 drawing", "1 / 251 NWELL pin"
 */
function parseFoundryLayerIdentity(
  rawName: string,
  rawSource: string,
  gdsLayer: number,
  gdsDatatype: number,
  explicitPurpose?: string
): ParsedFoundryLayerIdentity {
  let working = rawName.trim();
  // Fallback: extract embedded name prefix from KLayout <source>, e.g. "COMP 22/0@1" or "'met1.drawing' 68/20@1"
  if (!working && rawSource) {
    const srcPrefix = rawSource
      .replace(/\d+\s*\/\s*\d+(?:@\S+)?/g, '')
      .replace(/['"]/g, '')
      .trim();
    if (srcPrefix) working = srcPrefix;
  }

  // Strip trailing "- 68/20" or "(68/20)" and leading "19 / 0  " (ASAP7/GT2N style)
  working = working
    .replace(/^\s*\d+\s*\/\s*\d+\s+/g, '')
    .replace(/\s*[-–]\s*\d+\s*\/\s*\d+.*$/g, '')
    .replace(/\s*\(\s*\d+\s*\/\s*\d+\s*\)\s*$/g, '')
    .trim();

  if (!working) {
    working = `L${gdsLayer}_${gdsDatatype}`;
  }

  let layerBase = working;
  let purpose = (explicitPurpose || '').trim();

  if (!purpose) {
    // Pattern A: "met1.drawing", "Activ.OPC", "prBoundary.boundary", "areaid.rf"
    const dotIdx = working.indexOf('.');
    if (dotIdx > 0 && dotIdx < working.length - 1) {
      layerBase = working.slice(0, dotIdx).trim();
      purpose = working.slice(dotIdx + 1).trim();
    } else {
      // Pattern B: space-separated "M1 drawing", "NWELL pin", "Gate label", "M1 obs"
      const spParts = working.split(/\s+/);
      if (spParts.length >= 2) {
        const last = spParts[spParts.length - 1];
        if (
          /^(drawing|drw|dg|boundary|rf|stdcell|core|frame)$/i.test(last) ||
          AUXILIARY_PURPOSE_RE.test(last)
        ) {
          purpose = last;
          layerBase = spParts.slice(0, -1).join('_');
        }
      }
    }
  }

  const baseLower = layerBase.toLowerCase();
  const purpLower = purpose.toLowerCase();
  const fullLower = purpose ? `${baseLower}.${purpLower}` : baseLower;

  // Special non-auxiliary recognition exceptions
  const isSpecialBuiltin =
    fullLower === 'prboundary.boundary' ||
    fullLower === 'areaid.rf' ||
    baseLower === 'prboundary' ||
    baseLower === 'pr_bndry';

  let isAuxiliary = false;
  if (!isSpecialBuiltin) {
    if (
      purpLower &&
      (AUXILIARY_PURPOSE_RE.test(purpLower) ||
        AUXILIARY_PURPOSE_SUBSTR_RE.test(purpLower) ||
        (purpLower === 'rf' && /^(?:m|me|mt|met|metal|v|vi|va|via)\d+$/i.test(baseLower)))
    ) {
      isAuxiliary = true;
    } else if (purpLower === 'boundary' && baseLower !== 'prboundary') {
      isAuxiliary = true;
    } else if (
      gdsDatatype === 222 || // DRC verification marker datatype
      (/(?:_mk|_txt|_lbl|_pin|_obs|_blk|_fill|_nofill|_drc|_lvs|_opc)$/i.test(baseLower) &&
        !PHYSICAL_RECOGNITION_MK_RE.test(baseLower)) ||
      /^(pass|fail|violation|polygon|rule_txt|case_txt)_mk$/i.test(baseLower) ||
      /^(fillblock|text|comment|err|drc_|lvs_|obs)/i.test(baseLower)
    ) {
      isAuxiliary = true;
    }
  }

  const displayName =
    purpose && purpLower !== 'drawing' && purpLower !== 'drw'
      ? `${layerBase}.${purpose}`
      : purpose
      ? `${layerBase}.${purpose}`
      : layerBase;

  return {
    layerBase,
    purpose: purpose || 'drawing',
    displayName,
    isAuxiliary,
  };
}

function mapKLayoutDitherToPattern(dither: string, role: TechLayerRole): LayerPattern {
  const d = dither.trim().toUpperCase();
  if (role === 'via' || role === 'contact') return 'via-cut';
  if (role === 'well' || role === 'boundary' || role === 'passivation') return 'well';
  if (d === 'I0' || d === 'C0') return 'solid';
  if (d === 'I1') return 'well';
  if (d === 'I2' || d === 'I3') return 'dots';
  if (d === 'I4' || d === 'I5') return 'diag-left';
  if (d === 'I6' || d === 'I7') return 'diag-right';
  if (d === 'I8' || d === 'I9') return 'cross';
  if (role === 'res_marker' || role === 'cap_dielectric') return 'cross';
  if (role === 'implant') return 'dots';
  return 'diag-right';
}

function classifyCustomLayerRoleAndTier(
  layerBase: string,
  purpose: string,
  isAuxiliary: boolean
): { role: TechLayerRole; tier: TechLayerTier } {
  if (isAuxiliary) {
    return { role: 'auxiliary', tier: 'custom' };
  }
  const lower = layerBase.toLowerCase();
  const full = `${lower}.${purpose.toLowerCase()}`;
  if (full === 'areaid.rf') return { role: 'boundary', tier: 'tertiary' };

  const role: TechLayerRole = /^(v\d+|vi\d+|va\d+|via\d*|tv\d+|topvia\d*|mcon|licon\d*|v0|vbpr|vsd|vg|cont|co|cnt)/i.test(lower) ||
    /(?:via|con|cut)$/i.test(lower)
    ? 'via'
    : /^(m\d+|me\d+|mt\d+|met\d*|metal\d*|tm\d+|topmetal\d*|li1|lig|lisd|bpr|rdl|ap|al\d*|cu\d*)$/i.test(lower)
    ? 'metal'
    : /(?:res|sab|rpo|sblk|rpm|urpm|sal|rppd|rhigh|heatres)/i.test(lower)
    ? 'res_marker'
    : /(?:cap|mim|cmim|cmm|ctm|mmc)/i.test(lower)
    ? 'cap_dielectric'
    : /^(?:pwell|pwel|pw|lvpwell|twel|twell|dnw|dnwell|nwell|nwel|substrate)$/i.test(lower) ||
      /(?:well|wel|bulay|iso|dnw|sub)/i.test(lower)
    ? 'well'
    : /(?:pad|passiv|glass|cbm|cb2?|pv|bump|ubm)/i.test(lower)
    ? 'passivation'
    : /(?:bndry|bound|prb|areaid|ind|seal|ring|frame|outline|keepout)/i.test(lower)
    ? 'boundary'
    : /^(?:np|pp|nimp|pimp|nt_n|pt_p)$/.test(lower) ||
      /(?:imp|hv|dual|thick|nplus|pplus|nsd|psd|nsel|psel|nselect|pselect|slvt|lvt|hvt|rvt|sramvt|bjt|esd|emit|coll|base|npc|fin|fom|poly)/i.test(
        lower
      )
    ? 'implant'
    : 'custom';

  const tier: TechLayerTier =
    role === 'res_marker' || role === 'cap_dielectric' || role === 'implant' || role === 'well'
      ? 'secondary'
      : 'custom';

  return { role, tier };
}

function matchCanonicalBuiltinLayer(
  idInfo: ParsedFoundryLayerIdentity,
  alreadyMatched: Set<string>
): BuiltinLayerId | undefined {
  const baseLower = idInfo.layerBase.toLowerCase();
  const fullLower = `${baseLower}.${idInfo.purpose.toLowerCase()}`;

  if (fullLower === 'areaid.rf' && !alreadyMatched.has('ind_mk')) return 'ind_mk';
  if ((fullLower === 'prboundary.boundary' || baseLower === 'prboundary' || baseLower === 'pr_bndry') && !alreadyMatched.has('prbndry')) {
    return 'prbndry';
  }
  if (idInfo.isAuxiliary) return undefined;

  // Reject non-primary purposes like ".net" or ".short" from overwriting core drawing masks
  const p = idInfo.purpose.toLowerCase();
  if (p && p !== 'drawing' && p !== 'drw' && p !== 'dg' && p !== 'default' && p !== 'net' && p !== 'via' && p !== 'comp') {
    return undefined;
  }

  const direct = CANONICAL_BUILTIN_ALIAS_MAP[baseLower];
  if (direct && !alreadyMatched.has(direct)) return direct;
  return undefined;
}

interface RawLypEntry {
  rawName: string;
  rawSource: string;
  fillColor: string;
  frameColor: string;
  ditherPattern: string;
  visible: boolean;
  groupName?: string;
}

/**
 * Stack-based balanced XML extractor for KLayout .lyp files.
 * Properly handles both flat <properties> AND nested <group-members><properties>...</properties></group-members>!
 */
function extractKLayoutLypLeafProperties(xmlText: string): RawLypEntry[] {
  const cleaned = xmlText.replace(/<!--[\s\S]*?-->/g, '');
  const tagRe = /<(\/?)([a-zA-Z0-9_-]+)(?:\s[^>]*)?(\/?)>/g;
  const entries: RawLypEntry[] = [];

  interface Frame {
    startIdx: number;
    innerStart: number;
    hasChildProps: boolean;
    groupName: string;
    visible: boolean;
  }
  const propStack: Frame[] = [];

  const readDirectTag = (snippet: string, tag: string): string => {
    // Strip nested <group-members>...</group-members> before reading own tags
    const own = snippet.replace(/<group-members\b[\s\S]*<\/group-members>/gi, '');
    const m = own.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? m[1].trim() : '';
  };

  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(cleaned)) !== null) {
    const isClose = match[1] === '/';
    const tagName = match[2].toLowerCase();
    const isSelfClose = match[3] === '/';
    if (isSelfClose) continue;

    if (tagName === 'properties') {
      if (!isClose) {
        if (propStack.length > 0) {
          propStack[propStack.length - 1].hasChildProps = true;
        }
        propStack.push({
          startIdx: match.index,
          innerStart: tagRe.lastIndex,
          hasChildProps: false,
          groupName: '',
          visible: true,
        });
      } else if (propStack.length > 0) {
        const frame = propStack.pop()!;
        const inner = cleaned.slice(frame.innerStart, match.index);
        const rawSource = readDirectTag(inner, 'source');
        const rawName = readDirectTag(inner, 'name');
        const visStr = readDirectTag(inner, 'visible');
        const selfVis = visStr.toLowerCase() !== 'false';
        const parentFrame = propStack.length > 0 ? propStack[propStack.length - 1] : undefined;

        if (!frame.hasChildProps && rawSource) {
          entries.push({
            rawName,
            rawSource,
            fillColor: readDirectTag(inner, 'fill-color'),
            frameColor: readDirectTag(inner, 'frame-color'),
            ditherPattern: readDirectTag(inner, 'dither-pattern'),
            visible: selfVis && (parentFrame ? parentFrame.visible : true),
            groupName: parentFrame?.groupName || undefined,
          });
        } else if (frame.hasChildProps && rawName) {
          frame.groupName = rawName;
          frame.visible = selfVis;
        }
      }
    }
  }

  return entries;
}

/**
 * Registers or updates a single parsed foundry layer onto a normalized TechFile.
 */
function upsertFoundryLayer(
  updated: TechFile,
  alreadyMatchedBuiltinIds: Set<string>,
  seenGdsStreams: Set<string>,
  opts: {
    rawName: string;
    rawSource?: string;
    explicitPurpose?: string;
    gdsLayer: number;
    gdsDatatype: number;
    hexColor?: string;
    borderHex?: string;
    ditherPattern?: string;
    minWidthLambda?: number;
    minSpacingLambda?: number;
    sheetResOhmPerSq?: number;
    areaCapAfPerUm2?: number;
    nextCustomZ: { value: number };
  }
): 'matched' | 'drawing' | 'auxiliary' | 'skipped' {
  const { gdsLayer, gdsDatatype } = opts;
  const idInfo = parseFoundryLayerIdentity(
    opts.rawName,
    opts.rawSource || '',
    gdsLayer,
    gdsDatatype,
    opts.explicitPurpose
  );

  // 1. Name-first canonical built-in matching (immune to cross-PDK GDS collisions!)
  const builtinMatch = matchCanonicalBuiltinLayer(idInfo, alreadyMatchedBuiltinIds);
  if (builtinMatch && updated.layers[builtinMatch]) {
    const cur = updated.layers[builtinMatch];
    updated.layers[builtinMatch] = {
      ...cur,
      gdsLayer,
      gdsDatatype,
      pdkLayerName: idInfo.displayName || cur.pdkLayerName,
      purpose: idInfo.purpose,
      isAuxiliary: false,
      ...(opts.hexColor ? { color: opts.hexColor, borderColor: opts.borderHex || opts.hexColor } : {}),
      ...(typeof opts.minWidthLambda === 'number' && opts.minWidthLambda > 0
        ? { minWidthLambda: opts.minWidthLambda }
        : {}),
      ...(typeof opts.minSpacingLambda === 'number' && opts.minSpacingLambda > 0
        ? { minSpacingLambda: opts.minSpacingLambda }
        : {}),
      ...(typeof opts.sheetResOhmPerSq === 'number' && opts.sheetResOhmPerSq > 0
        ? { sheetResOhmPerSq: opts.sheetResOhmPerSq }
        : {}),
      ...(typeof opts.areaCapAfPerUm2 === 'number' && opts.areaCapAfPerUm2 > 0
        ? { areaCapAfPerUm2: opts.areaCapAfPerUm2 }
        : {}),
    };
    alreadyMatchedBuiltinIds.add(builtinMatch);
    seenGdsStreams.add(`${gdsLayer}/${gdsDatatype}`);
    if (builtinMatch === 'metal6' || builtinMatch === 'via5') {
      updated.maxMetalLayers = 6;
    }
    return 'matched';
  }

  // Deduplicate identical (layer/datatype + displayName) rows (common in P&R .layermap files)
  const dedupeKey = `${gdsLayer}/${gdsDatatype}:${idInfo.displayName.toLowerCase()}`;
  if (seenGdsStreams.has(dedupeKey)) return 'skipped';
  seenGdsStreams.add(dedupeKey);

  // 2. Register as a first-class Custom Drawing or Auxiliary Foundry Layer
  const safeIdBase = idInfo.displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  const customId =
    safeIdBase && !updated.layers[safeIdBase]
      ? safeIdBase
      : `${safeIdBase || 'gds'}_${gdsLayer}_${gdsDatatype}`;
  if (updated.layers[customId]) return 'skipped';

  const { role, tier } = classifyCustomLayerRoleAndTier(
    idInfo.layerBase,
    idInfo.purpose,
    idInfo.isAuxiliary
  );
  const pattern = mapKLayoutDitherToPattern(opts.ditherPattern || '', role);

  updated.layers[customId] = createCustomLayerDef({
    id: customId,
    enName: idInfo.displayName,
    trName: idInfo.displayName,
    pdkLayerName: idInfo.displayName,
    gdsLayer,
    gdsDatatype,
    color: opts.hexColor || (idInfo.isAuxiliary ? '#64748b' : '#38bdf8'),
    borderColor: opts.borderHex || opts.hexColor || (idInfo.isAuxiliary ? '#94a3b8' : '#38bdf8'),
    pattern,
    tier,
    role,
    purpose: idInfo.purpose,
    isAuxiliary: idInfo.isAuxiliary,
    minWidthLambda: opts.minWidthLambda,
    minSpacingLambda: opts.minSpacingLambda,
    sheetResOhmPerSq: opts.sheetResOhmPerSq,
    areaCapAfPerUm2: opts.areaCapAfPerUm2,
    zOrder: idInfo.isAuxiliary ? 200 + opts.nextCustomZ.value++ : 20 + opts.nextCustomZ.value++,
  });

  return idInfo.isAuxiliary ? 'auxiliary' : 'drawing';
}

/**
 * Finalizes an imported foundry layer stack (.tf / .layermap / .lyp):
 *  1. Clears stale base-preset GDS numbers on built-in layers not matched by the imported PDK
 *  2. Auto-wires single-active-layer + dual-implant processes (e.g. DIFF/OD/AA + NPLUS/PPLUS)
 *     so ndiff, pdiff, ntap, ptap share the active GDS stream with exact N/P implant masks
 *  3. Bumps `maxMetalLayers` dynamically for advanced-node M7..M12 BEOL stacks
 */
function finalizeImportedFoundryStack(
  updated: TechFile,
  matchedBuiltins: Set<string>,
  clearUnmatchedBaseGds = true
): void {
  // 1. Clear stale base-preset GDS metadata on unmatched built-in layers so old preset numbers
  //    (e.g. 65/20, 79/20) never leak into an unrelated custom PDK!
  if (clearUnmatchedBaseGds && matchedBuiltins.size >= 4) {
    for (const lid of Object.keys(updated.layers)) {
      if (!BUILTIN_LAYER_SET.has(lid) || matchedBuiltins.has(lid)) continue;
      const cur = updated.layers[lid];
      if (!cur) continue;
      updated.layers[lid] = {
        ...cur,
        pdkLayerName: undefined,
        gdsLayer: undefined,
        gdsDatatype: undefined,
        implantGdsLayer: undefined,
        implantGdsDatatype: undefined,
        textGdsLayer: undefined,
        textGdsDatatype: undefined,
        drfPacketName: undefined,
      };
    }
  }

  // 2. Auto-wire unified active diffusion + N/P implant masks when PDK defines one active layer
  const ndiffDef = updated.layers.ndiff;
  const pdiffDef = updated.layers.pdiff;
  if (
    ndiffDef &&
    typeof ndiffDef.gdsLayer === 'number' &&
    (!pdiffDef || typeof pdiffDef.gdsLayer !== 'number' || !matchedBuiltins.has('pdiff'))
  ) {
    const findImplant = (rx: RegExp) => {
      let best: { layer: number; datatype: number; base: string; rank: number } | null = null;
      for (const l of Object.values(updated.layers)) {
        if (!l || l.isAuxiliary || typeof l.gdsLayer !== 'number') continue;
        const base = (l.pdkLayerName || l.name || l.id).split('.')[0].trim();
        if (!rx.test(base)) continue;
        const purp = (l.purpose || 'drawing').toLowerCase();
        const isDraw = purp === 'drawing' || purp === 'drw' || purp === 'dg';
        const rank = (isDraw ? 0 : 100) + (l.gdsDatatype ?? 0);
        if (!best || rank < best.rank) {
          best = { layer: l.gdsLayer, datatype: l.gdsDatatype ?? 0, base, rank };
        }
      }
      return best;
    };

    const nImp = findImplant(/^(?:nplus|nimp|np|nsdm|sn|nselect|nsel|nact|n_plus|n_imp)$/i);
    const pImp = findImplant(/^(?:pplus|pimp|pp|psdm|sp|pselect|psel|pact|p_plus|p_imp)$/i);
    const activeLayer = ndiffDef.gdsLayer;
    const activeDt = ndiffDef.gdsDatatype ?? 0;
    const activeBase = (ndiffDef.pdkLayerName || 'DIFF').split('.')[0];

    if (nImp) {
      updated.layers.ndiff = {
        ...ndiffDef,
        implantGdsLayer: nImp.layer,
        implantGdsDatatype: nImp.datatype,
      };
    }
    if (pdiffDef) {
      updated.layers.pdiff = {
        ...pdiffDef,
        gdsLayer: activeLayer,
        gdsDatatype: activeDt,
        pdkLayerName: pImp ? `${activeBase}+${pImp.base}` : ndiffDef.pdkLayerName,
        ...(pImp ? { implantGdsLayer: pImp.layer, implantGdsDatatype: pImp.datatype } : {}),
      };
    }
    if (updated.layers.ntap && (!matchedBuiltins.has('ntap') || typeof updated.layers.ntap.gdsLayer !== 'number')) {
      updated.layers.ntap = {
        ...updated.layers.ntap,
        gdsLayer: activeLayer,
        gdsDatatype: activeDt,
        pdkLayerName: nImp ? `${activeBase}+${nImp.base}` : ndiffDef.pdkLayerName,
        ...(nImp ? { implantGdsLayer: nImp.layer, implantGdsDatatype: nImp.datatype } : {}),
      };
    }
    if (updated.layers.ptap && (!matchedBuiltins.has('ptap') || typeof updated.layers.ptap.gdsLayer !== 'number')) {
      updated.layers.ptap = {
        ...updated.layers.ptap,
        gdsLayer: activeLayer,
        gdsDatatype: activeDt,
        pdkLayerName: pImp ? `${activeBase}+${pImp.base}` : ndiffDef.pdkLayerName,
        ...(pImp ? { implantGdsLayer: pImp.layer, implantGdsDatatype: pImp.datatype } : {}),
      };
    }
  }

  // 3. Dynamically bump maxMetalLayers when PDK defines M7..M15 drawing metals
  let highestMetal = updated.maxMetalLayers ?? 4;
  for (const l of Object.values(updated.layers)) {
    if (!l || l.isAuxiliary || l.role !== 'metal') continue;
    const base = (l.pdkLayerName || l.name || l.id).split('.')[0].trim();
    const m = base.match(/^(?:metal|met|me|mt|m)(\d+)$/i);
    if (m) {
      const idx = parseInt(m[1], 10);
      if (Number.isFinite(idx) && idx >= 2 && idx <= 15 && idx > highestMetal) {
        highestMetal = idx;
      }
    }
  }
  updated.maxMetalLayers = highestMetal;

  // 4. Auto-wire foundry text/label/pin auxiliary streams onto conducting built-in layers
  //    (e.g. M1_CAD.TEXT, PO1_CAD.TEXT, met1.label, metal1.pin) so GDS TEXT records attach
  //    to their exact conductor rather than colliding custom layers or falling back top-down!
  const textCandidates = new Map<string, { layer: number; datatype: number; rank: number }>();
  for (const l of Object.values(updated.layers)) {
    if (!l || typeof l.gdsLayer !== 'number') continue;
    const rawPdk = (l.pdkLayerName || l.name || l.id).trim();
    const parts = rawPdk.split('.');
    const base = (parts[0] || '').trim().toLowerCase();
    const purp = (l.purpose || parts[1] || '').trim().toLowerCase();
    const isTextLikePurpose = /^(?:text|txt|label|lbl|pin|port|net)$/.test(purp);
    const isTextLikeName = /(?:^|_)(?:text|txt|label|lbl|pin)$/.test(base);
    if (!l.isAuxiliary && !isTextLikePurpose && !isTextLikeName) continue;
    if (!isTextLikePurpose && !isTextLikeName) continue;

    let targetBuiltin: string | null = null;
    const metalM = base.match(/^(?:metal|met|me|mt|m)([1-6])(?:_cad|_txt|_text|_pin|_lbl|_label)?$/);
    if (metalM) {
      targetBuiltin = `metal${metalM[1]}`;
    } else if (/^(?:poly|poly1|po|po1|pc|gatpoly)(?:_cad|_txt|_text|_pin|_lbl|_label)?$/.test(base)) {
      targetBuiltin = 'poly';
    }
    if (!targetBuiltin || !updated.layers[targetBuiltin]) continue;

    // Prefer explicit text/label over pin/port, and lower datatype when tied
    const rank =
      (/^(?:text|txt|label|lbl)$/.test(purp) ? 0 : 10) +
      (base.includes('_cad') ? 0 : 1) +
      (l.gdsDatatype ?? 0) * 0.001;
    const prev = textCandidates.get(targetBuiltin);
    if (!prev || rank < prev.rank) {
      textCandidates.set(targetBuiltin, {
        layer: l.gdsLayer,
        datatype: l.gdsDatatype ?? 0,
        rank,
      });
    }
  }
  for (const [lid, tc] of textCandidates.entries()) {
    updated.layers[lid] = {
      ...updated.layers[lid],
      textGdsLayer: tc.layer,
      textGdsDatatype: tc.datatype,
    };
  }

  // 5. Quantization-safe generic DRC floor when an imported layer stack (.tf/.layermap/.lyp)
  //    did NOT supply explicit foundry DRC rules: real commercial processes legally draw
  //    sub-3λ active/metal widths (e.g. 2.2λ–2.7λ) that integer-λ GDS snapping rounds to 2λ,
  //    so inherited educational 3λ/4λ/5λ defaults would otherwise flood clean tape-outs with false errors.
  if (updated.drcRuleSource === 'generic-fallback') {
    const genericMaxMinW: Record<string, number> = {
      nwell: 6,
      ndiff: 2,
      pdiff: 2,
      ntap: 2,
      ptap: 2,
      poly: 2,
      contact: 2,
      metal1: 2,
      via1: 2,
      metal2: 2,
      via2: 2,
      metal3: 2,
      via3: 2,
      metal4: 2,
      via4: 2,
      metal5: 3,
      via5: 2,
      metal6: 3,
    };
    for (const [lid, capW] of Object.entries(genericMaxMinW)) {
      const cur = updated.layers[lid];
      if (cur && cur.minWidthLambda > capW) {
        updated.layers[lid] = { ...cur, minWidthLambda: capW };
      }
    }
  }
}

/**
 * Parses a standard KLayout Layer Properties (.lyp) XML file from ANY open or custom PDK
 * (Sky130A, GF180MCU, IHP SG13G2, FreePDK45, ASAP7, GT2N, or custom foundry decks):
 * - Stack-based XML parser supporting nested <group-members><properties>...</properties></group-members>.
 * - Name-first 2-pass matching across all 4 real foundry naming conventions (zero cross-PDK GDS collisions).
 * - Cleanly separates physical drawing layers from auxiliary (.pin, .label, .fill, .opc, .obs) layers
 *   while preserving 100% of layers in tech.layers for lossless GDSII export/import & instant search!
 */
export function parseKLayoutLypXml(
  xmlText: string,
  baseTech: TechFile,
  fileName = 'foundry.lyp'
): {
  tech: TechFile;
  matchedCount: number;
  addedCustomCount: number;
  addedDrawingCount: number;
  addedAuxiliaryCount: number;
} {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  // Clear previously imported custom layers from earlier .lyp imports so switching PDK .lyp files stays clean
  for (const lid of Object.keys(updated.layers)) {
    if (!BUILTIN_LAYER_SET.has(lid)) {
      delete updated.layers[lid];
    }
  }

  let matchedCount = 0;
  let addedDrawingCount = 0;
  let addedAuxiliaryCount = 0;

  const rawEntries = extractKLayoutLypLeafProperties(xmlText);
  const alreadyMatchedBuiltinIds = new Set<string>();
  const seenGdsStreams = new Set<string>();
  const nextCustomZ = { value: 0 };

  interface ParsedEntry {
    entry: RawLypEntry;
    gdsLayer: number;
    gdsDatatype: number;
    idInfo: ParsedFoundryLayerIdentity;
    hexColor?: string;
    borderHex?: string;
  }

  const parsedEntries: ParsedEntry[] = [];
  for (const entry of rawEntries) {
    const srcMatch = entry.rawSource.match(/(\d+)\s*\/\s*(\d+)/);
    if (!srcMatch) continue;
    const gdsLayer = parseInt(srcMatch[1], 10);
    const gdsDatatype = parseInt(srcMatch[2], 10);
    if (!Number.isFinite(gdsLayer) || !Number.isFinite(gdsDatatype)) continue;

    const hexColor =
      /^#[0-9a-f]{6}$/i.test(entry.fillColor)
        ? entry.fillColor
        : /^#[0-9a-f]{6}$/i.test(entry.frameColor)
        ? entry.frameColor
        : undefined;
    const borderHex = /^#[0-9a-f]{6}$/i.test(entry.frameColor) ? entry.frameColor : hexColor;
    const idInfo = parseFoundryLayerIdentity(entry.rawName, entry.rawSource, gdsLayer, gdsDatatype);
    parsedEntries.push({ entry, gdsLayer, gdsDatatype, idInfo, hexColor, borderHex });
  }

  // Pass 1: Match drawing built-in layers FIRST (so primary .drawing always claims its slot before any other entry!)
  const claimedIdx = new Set<number>();
  for (let i = 0; i < parsedEntries.length; i++) {
    const pe = parsedEntries[i];
    const builtinMatch = matchCanonicalBuiltinLayer(pe.idInfo, alreadyMatchedBuiltinIds);
    if (builtinMatch) {
      const res = upsertFoundryLayer(updated, alreadyMatchedBuiltinIds, seenGdsStreams, {
        rawName: pe.entry.rawName,
        rawSource: pe.entry.rawSource,
        gdsLayer: pe.gdsLayer,
        gdsDatatype: pe.gdsDatatype,
        hexColor: pe.hexColor,
        borderHex: pe.borderHex,
        ditherPattern: pe.entry.ditherPattern,
        nextCustomZ,
      });
      if (res === 'matched') {
        matchedCount++;
        claimedIdx.add(i);
      }
    }
  }

  // Pass 2: Register ALL remaining drawing and auxiliary foundry layers without dropping a single one!
  for (let i = 0; i < parsedEntries.length; i++) {
    if (claimedIdx.has(i)) continue;
    const pe = parsedEntries[i];
    const res = upsertFoundryLayer(updated, alreadyMatchedBuiltinIds, seenGdsStreams, {
      rawName: pe.entry.rawName,
      rawSource: pe.entry.rawSource,
      gdsLayer: pe.gdsLayer,
      gdsDatatype: pe.gdsDatatype,
      hexColor: pe.hexColor,
      borderHex: pe.borderHex,
      ditherPattern: pe.entry.ditherPattern,
      nextCustomZ,
    });
    if (res === 'drawing') addedDrawingCount++;
    else if (res === 'auxiliary') addedAuxiliaryCount++;
    else if (res === 'matched') matchedCount++;
  }

  updated.drcRuleSource = 'generic-fallback';
  finalizeImportedFoundryStack(updated, alreadyMatchedBuiltinIds, true);

  const addedCustomCount = addedDrawingCount + addedAuxiliaryCount;
  const slug = fileName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  updated.id = `imported_${slug || 'lyp'}`;
  updated.name = `${fileName} (${matchedCount + addedCustomCount} layers)`;
  if (/sg13g2|ihp/i.test(fileName)) {
    updated.lambdaUm = 0.065;
    updated.defaultVdd = 1.2;
  } else if (/gf180/i.test(fileName)) {
    updated.lambdaUm = 0.1;
    updated.defaultVdd = 3.3;
  } else if (/asap7/i.test(fileName)) {
    updated.lambdaUm = 0.014;
    updated.defaultVdd = 0.7;
  } else if (/freepdk45|nangate45/i.test(fileName)) {
    updated.lambdaUm = 0.025;
    updated.defaultVdd = 1.1;
  } else if (/sky130/i.test(fileName)) {
    updated.lambdaUm = 0.075;
    updated.defaultVdd = 1.8;
  }
  return { tech: updated, matchedCount, addedCustomCount, addedDrawingCount, addedAuxiliaryCount };
}

/**
 * Parses a KLayout Technology (.lyt) XML file (<dbu>, <name>, <description>, <connectivity>).
 */
function parseKLayoutLytXml(
  xmlText: string,
  baseTech: TechFile,
  fileName: string
): TechImportResult {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  const getTag = (tag: string): string => {
    const m = xmlText.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? m[1].trim() : '';
  };
  const techName = getTag('name') || fileName.replace(/\.lyt$/i, '');
  const desc = getTag('description');
  const dbuStr = getTag('dbu');
  const dbu = parseFloat(dbuStr);

  let matchedCoreCount = 0;
  let addedDrawingCount = 0;
  const connMatches = xmlText.match(/<connection>([\s\S]*?)<\/connection>/gi) || [];
  const alreadyMatched = new Set<string>();
  const seen = new Set<string>();
  const nextCustomZ = { value: 0 };
  let synthGds = 190;

  for (const c of connMatches) {
    const body = c.replace(/<\/?connection>/gi, '').trim();
    const parts = body
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      const idInfo = parseFoundryLayerIdentity(part, '', synthGds, 0);
      const bm = matchCanonicalBuiltinLayer(idInfo, alreadyMatched);
      if (bm && updated.layers[bm]) {
        updated.layers[bm] = {
          ...updated.layers[bm],
          pdkLayerName: part,
        };
        alreadyMatched.add(bm);
        matchedCoreCount++;
        if (bm === 'metal6' || bm === 'via5') updated.maxMetalLayers = 6;
      } else {
        const cleanId = part.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        if (cleanId && !updated.layers[cleanId] && !seen.has(cleanId)) {
          seen.add(cleanId);
          const { role, tier } = classifyCustomLayerRoleAndTier(part, 'drawing', false);
          updated.layers[cleanId] = createCustomLayerDef({
            id: cleanId,
            enName: part,
            trName: part,
            pdkLayerName: part,
            gdsLayer: synthGds++,
            gdsDatatype: 0,
            role,
            tier,
            zOrder: 20 + nextCustomZ.value++,
          });
          addedDrawingCount++;
        }
      }
    }
  }

  updated.name = `${techName} (.lyt${Number.isFinite(dbu) ? `, dbu=${dbu}µm` : ''})`;
  if (desc) {
    updated.enDescription = desc;
    updated.description = desc;
  }

  return {
    tech: updated,
    format: 'klayout-lyt',
    matchedCoreCount,
    addedDrawingCount,
    addedAuxiliaryCount: 0,
    updatedRulesCount: connMatches.length,
    summaryEn: `Imported KLayout .lyt "${fileName}": ${connMatches.length} stack connections, matched ${matchedCoreCount} core layers + ${addedDrawingCount} extra stack layers${Number.isFinite(dbu) ? ` (DBU=${dbu}µm)` : ''}.`,
    summaryTr: `KLayout .lyt "${fileName}" okundu: ${connMatches.length} yığın bağlantısı, ${matchedCoreCount} temel katman + ${addedDrawingCount} ek yığın katmanı${Number.isFinite(dbu) ? ` (DBU=${dbu}µm)` : ''}.`,
  };
}

/**
 * Parses a standard Technology LEF (.tlef / .lef) file:
 * Extracts MANUFACTURINGGRID, routing/cut LAYER blocks, WIDTH, SPACING / SPACINGTABLE,
 * RESISTANCE RPERSQ, CAPACITANCE CPERSQDIST, and registers extra BEOL layers (li1, mcon, TopMetal2, M7..M9).
 */
function parseTechLef(
  content: string,
  baseTech: TechFile,
  fileName: string
): TechImportResult {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  let matchedCoreCount = 0;
  let addedDrawingCount = 0;
  let updatedRulesCount = 0;

  // Strip # line comments
  const noComments = content.replace(/#[^\r\n]*/g, '');

  const gridMatch = noComments.match(/\bMANUFACTURINGGRID\s+([0-9.eE+-]+)/i);
  const mfgGrid = gridMatch ? parseFloat(gridMatch[1]) : NaN;
  if (Number.isFinite(mfgGrid) && mfgGrid > 0 && mfgGrid <= 0.002) {
    // Ultra-scaled sub-10nm LEF (e.g. ASAP7 0.001µm grid) -> sensible educational lambda
    updated.lambdaUm = Math.min(updated.lambdaUm, 0.014);
  }

  const layerBlockRe = /\bLAYER\s+([A-Za-z0-9_.-]+)\s+([\s\S]*?)\bEND\s+\1\b/gi;
  const alreadyMatched = new Set<string>();
  const seen = new Set<string>();
  const nextCustomZ = { value: 0 };
  let synthGds = 170;

  let m: RegExpExecArray | null;
  while ((m = layerBlockRe.exec(noComments)) !== null) {
    const layerName = m[1].trim();
    const body = m[2];
    const typeMatch = body.match(/\bTYPE\s+(ROUTING|CUT|MASTERSLICE|OVERLAP|IMPLANT)\b/i);
    if (!typeMatch) continue;
    const lefType = typeMatch[1].toUpperCase();

    const widthMatch = body.match(/\bWIDTH\s+([0-9.eE+-]+)\s*;/i);
    const spacingDirect = body.match(/\bSPACING\s+([0-9.eE+-]+)\s*(?:;|RANGE)/i);
    const spacingTable = body.match(/\bSPACINGTABLE\b[\s\S]*?\bWIDTH\s+[0-9.eE+-]+\s+([0-9.eE+-]+)/i);
    const resMatch = body.match(/\bRESISTANCE\s+RPERSQ\s+([0-9.eE+-]+)/i);
    const capMatch = body.match(/\bCAPACITANCE\s+CPERSQDIST\s+([0-9.eE+-]+)/i);
    const edgeCapMatch = body.match(/\bEDGECAPACITANCE\s+([0-9.eE+-]+)/i);

    const widthUm = widthMatch ? parseFloat(widthMatch[1]) : NaN;
    const spacingUm = spacingDirect
      ? parseFloat(spacingDirect[1])
      : spacingTable
      ? parseFloat(spacingTable[1])
      : NaN;
    const rPerSq = resMatch ? parseFloat(resMatch[1]) : NaN;
    // LEF CPERSQDIST is typically in pF/µm² -> convert to aF/µm² (× 1e6); EDGECAPACITANCE in pF/µm -> aF/µm (× 1e6)
    const cPerSqUm = capMatch ? parseFloat(capMatch[1]) : NaN;
    const edgeCapUm = edgeCapMatch ? parseFloat(edgeCapMatch[1]) : NaN;

    const minWLambda =
      Number.isFinite(widthUm) && widthUm > 0
        ? Math.max(1, Math.round(widthUm / updated.lambdaUm))
        : undefined;
    const minSLambda =
      Number.isFinite(spacingUm) && spacingUm > 0
        ? Math.max(1, Math.round(spacingUm / updated.lambdaUm))
        : undefined;
    const areaCapAf =
      Number.isFinite(cPerSqUm) && cPerSqUm > 0
        ? Math.round(cPerSqUm < 0.01 ? cPerSqUm * 1e6 : cPerSqUm)
        : undefined;
    const perimCapAf =
      Number.isFinite(edgeCapUm) && edgeCapUm > 0
        ? Math.round(edgeCapUm < 0.01 ? edgeCapUm * 1e6 : edgeCapUm)
        : undefined;

    if (minWLambda) updatedRulesCount++;
    if (minSLambda) updatedRulesCount++;
    if (Number.isFinite(rPerSq)) updatedRulesCount++;
    if (perimCapAf) updatedRulesCount++;

    const idInfo = parseFoundryLayerIdentity(layerName, '', synthGds, 0);
    const bm = matchCanonicalBuiltinLayer(idInfo, alreadyMatched);
    if (bm && updated.layers[bm]) {
      const cur = updated.layers[bm];
      updated.layers[bm] = {
        ...cur,
        pdkLayerName: layerName,
        ...(minWLambda ? { minWidthLambda: minWLambda } : {}),
        ...(minSLambda ? { minSpacingLambda: minSLambda } : {}),
        ...(Number.isFinite(rPerSq) && rPerSq > 0 ? { sheetResOhmPerSq: rPerSq } : {}),
        ...(areaCapAf && areaCapAf > 0 ? { areaCapAfPerUm2: areaCapAf } : {}),
        ...(perimCapAf && perimCapAf > 0 ? { perimCapAfPerUm: perimCapAf } : {}),
      };
      alreadyMatched.add(bm);
      matchedCoreCount++;
      const mNum = bm.match(/^metal(\d+)$/);
      if (mNum) {
        updated.maxMetalLayers = Math.max(updated.maxMetalLayers ?? 4, Number(mNum[1]));
      }
      if (bm === 'metal6' || bm === 'via5') updated.maxMetalLayers = 6;
    } else if (lefType === 'ROUTING' || lefType === 'CUT') {
      const cleanId = layerName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      if (cleanId && !updated.layers[cleanId] && !seen.has(cleanId)) {
        seen.add(cleanId);
        const role: TechLayerRole = lefType === 'CUT' ? 'via' : 'metal';
        updated.layers[cleanId] = createCustomLayerDef({
          id: cleanId,
          enName: layerName,
          trName: layerName,
          pdkLayerName: layerName,
          gdsLayer: synthGds++,
          gdsDatatype: 0,
          color: lefType === 'CUT' ? '#e879f9' : '#38bdf8',
          pattern: lefType === 'CUT' ? 'via-cut' : 'diag-right',
          role,
          tier: 'custom',
          minWidthLambda: minWLambda ?? 2,
          minSpacingLambda: minSLambda ?? 2,
          sheetResOhmPerSq: Number.isFinite(rPerSq) ? rPerSq : 0,
          areaCapAfPerUm2: areaCapAf ?? 0,
          zOrder: 20 + nextCustomZ.value++,
        });
        addedDrawingCount++;
      }
    }
  }

  if (updatedRulesCount > 0) {
    updated.drcRuleSource = 'imported-pdk';
  }
  updated.id = `imported_${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'lef'}`;
  updated.name = `${fileName} (LEF: ${matchedCoreCount + addedDrawingCount} layers)`;
  return {
    tech: updated,
    format: 'tech-lef',
    matchedCoreCount,
    addedDrawingCount,
    addedAuxiliaryCount: 0,
    updatedRulesCount,
    summaryEn: `Imported Tech LEF "${fileName}": matched ${matchedCoreCount} core layers + added ${addedDrawingCount} extra routing/via layers (${updatedRulesCount} physical rules applied).`,
    summaryTr: `Tech LEF "${fileName}" okundu: ${matchedCoreCount} temel katman eşlendi + ${addedDrawingCount} ek metal/via katmanı eklendi (${updatedRulesCount} fiziksel kural uygulandı).`,
  };
}

/**
 * Parses universal Stream Layer Map (.layermap / .map) files:
 * Supports both 4-column standard ("NWELL drawing 1 0") AND EDI/P&R multi-type tables
 * ("Metal1 NET,SPNET,PIN,LEFPIN,VIA 8 0" / "NAME Metal1/PIN 8 25").
 */
function parseStreamLayerMap(
  content: string,
  baseTech: TechFile,
  fileName: string,
  preserveCustomLayers = false
): TechImportResult {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  if (!preserveCustomLayers) {
    for (const lid of Object.keys(updated.layers)) {
      if (!BUILTIN_LAYER_SET.has(lid)) delete updated.layers[lid];
    }
  }

  interface MapRow {
    layerName: string;
    purpose: string;
    gdsLayer: number;
    gdsDatatype: number;
  }
  const rows: MapRow[] = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/[#;].*$/, '').trim();
    if (!line) continue;
    const tokens = line.split(/\s+/);
    if (tokens.length < 4) continue;
    const gdsLayer = parseInt(tokens[tokens.length - 2], 10);
    const gdsDatatype = parseInt(tokens[tokens.length - 1], 10);
    if (!Number.isFinite(gdsLayer) || !Number.isFinite(gdsDatatype)) continue;

    let layerName = tokens[0];
    let rawPurpose = tokens[1];

    // EDI "NAME Metal1/PIN 8 25" -> layerName="Metal1", purpose="label"
    if (layerName.toUpperCase() === 'NAME' && rawPurpose.includes('/')) {
      const [ln, p] = rawPurpose.split('/');
      layerName = ln;
      rawPurpose = p ? p.toLowerCase() : 'label';
    } else if (layerName.toUpperCase() === 'NAME') {
      // EDI "NAME COMP 63 0" -> text label layer
      layerName = `${rawPurpose}_text`;
      rawPurpose = 'text';
    } else if ((layerName.toUpperCase() === 'COMP' || layerName.toUpperCase() === 'DIEAREA') && rawPurpose.toUpperCase() === 'ALL') {
      // EDI "COMP ALL 189 0" / "DIEAREA ALL 189 4" = cell/die boundary (NOT GF180 active COMP!)
      layerName = layerName.toUpperCase() === 'COMP' ? 'prBoundary' : 'DIEAREA';
      rawPurpose = 'boundary';
    } else if (rawPurpose.includes(',')) {
      // EDI "NET,SPNET,PIN,LEFPIN,VIA" -> primary drawing if contains NET/SPNET/VIA/COMP
      const parts = rawPurpose.split(',').map((s) => s.trim().toUpperCase());
      rawPurpose = parts.some((p) => p === 'NET' || p === 'SPNET' || p === 'VIA' || p === 'DRAWING')
        ? 'drawing'
        : parts[0].toLowerCase();
    } else if (/^(NET|SPNET|VIA|ALL|COMP)$/i.test(rawPurpose)) {
      rawPurpose = 'drawing';
    }

    rows.push({ layerName, purpose: rawPurpose, gdsLayer, gdsDatatype });
  }

  // Deduplicate same (layerName, gdsLayer, gdsDatatype) keeping 'drawing' ahead of 'pin'/'obs'
  const bestByStream = new Map<string, MapRow>();
  for (const r of rows) {
    const key = `${r.layerName.toLowerCase()}:${r.gdsLayer}/${r.gdsDatatype}`;
    const existing = bestByStream.get(key);
    if (!existing || (existing.purpose !== 'drawing' && r.purpose === 'drawing')) {
      bestByStream.set(key, r);
    }
  }

  const deduped = Array.from(bestByStream.values());
  const alreadyMatched = new Set<string>();
  const seen = new Set<string>();
  const nextCustomZ = { value: 0 };
  let matchedCoreCount = 0;
  let addedDrawingCount = 0;
  let addedAuxiliaryCount = 0;

  // Pass 1: drawing core matches
  const claimed = new Set<number>();
  for (let i = 0; i < deduped.length; i++) {
    const r = deduped[i];
    const idInfo = parseFoundryLayerIdentity(r.layerName, '', r.gdsLayer, r.gdsDatatype, r.purpose);
    if (matchCanonicalBuiltinLayer(idInfo, alreadyMatched)) {
      const res = upsertFoundryLayer(updated, alreadyMatched, seen, {
        rawName: r.layerName,
        explicitPurpose: r.purpose,
        gdsLayer: r.gdsLayer,
        gdsDatatype: r.gdsDatatype,
        nextCustomZ,
      });
      if (res === 'matched') {
        matchedCoreCount++;
        claimed.add(i);
      }
    }
  }
  // Pass 2: remaining layers
  for (let i = 0; i < deduped.length; i++) {
    if (claimed.has(i)) continue;
    const r = deduped[i];
    const res = upsertFoundryLayer(updated, alreadyMatched, seen, {
      rawName: r.layerName,
      explicitPurpose: r.purpose,
      gdsLayer: r.gdsLayer,
      gdsDatatype: r.gdsDatatype,
      nextCustomZ,
    });
    if (res === 'drawing') addedDrawingCount++;
    else if (res === 'auxiliary') addedAuxiliaryCount++;
    else if (res === 'matched') matchedCoreCount++;
  }

  if (!preserveCustomLayers || updated.drcRuleSource !== 'imported-pdk') {
    updated.drcRuleSource = 'generic-fallback';
  }
  finalizeImportedFoundryStack(updated, alreadyMatched, !preserveCustomLayers);

  updated.id = `imported_${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'map'}`;
  updated.name = `${fileName} (${matchedCoreCount + addedDrawingCount + addedAuxiliaryCount} layers)`;
  return {
    tech: updated,
    format: 'stream-layermap',
    matchedCoreCount,
    addedDrawingCount,
    addedAuxiliaryCount,
    updatedRulesCount: 0,
    summaryEn: `Imported Stream Layer Map "${fileName}": matched ${matchedCoreCount} core layers + added ${addedDrawingCount} drawing & ${addedAuxiliaryCount} auxiliary layers.`,
    summaryTr: `Stream Layer Map "${fileName}" okundu: ${matchedCoreCount} temel katman eşlendi + ${addedDrawingCount} çizim ve ${addedAuxiliaryCount} yardımcı katman eklendi.`,
  };
}

export interface ParsedDisplayDrf {
  colors: Record<string, string>;
  packets: Record<
    string,
    {
      fillHex: string;
      outlineHex: string;
      stippleName: string;
      pattern: LayerPattern;
    }
  >;
}

const STANDARD_DRF_NAMED_COLORS: Record<string, string> = {
  red: '#ef4444',
  crimson: '#dc2626',
  green: '#22c55e',
  lime: '#84cc16',
  forest: '#15803d',
  blue: '#3b82f6',
  navy: '#1d4ed8',
  cyan: '#06b6d4',
  aqua: '#22d3ee',
  teal: '#14b8a6',
  yellow: '#eab308',
  gold: '#f59e0b',
  orange: '#f97316',
  magenta: '#d946ef',
  purple: '#a855f7',
  violet: '#8b5cf6',
  pink: '#ec4899',
  brown: '#b45309',
  tan: '#d6a272',
  gray: '#94a3b8',
  grey: '#94a3b8',
  silver: '#cbd5e1',
  white: '#f8fafc',
  coral: '#fb7185',
  salmon: '#f87171',
  olive: '#65a30d',
};

function drfStippleToPattern(stippleName: string, fillStyle?: string): LayerPattern {
  const s = `${stippleName} ${fillStyle || ''}`.toLowerCase();
  if (/solid/.test(s) && !/outline/.test(s)) return 'solid';
  if (/cross|x\b|diagx|grid|mesh/.test(s)) return 'cross';
  if (/backslash|lslash|left/.test(s)) return 'diag-left';
  if (/slash|rslash|right|diag|hlines|vlines|brick/.test(s)) return 'diag-right';
  if (/dot|stipple|speck/.test(s)) return 'dots';
  if (/blank|none|outline/.test(s)) return 'well';
  return 'diag-right';
}

function rgbTripletToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  );
}

/**
 * Clean-room parser for standard S-expression Display Resource Files (`display.drf`):
 * Reads `drDefineColor(...)` RGB palettes and `drDefinePacket(...)` fill/outline/stipple definitions.
 */
export function parseDisplayDrf(content: string): ParsedDisplayDrf {
  const noComments = content.replace(/;[^\r\n]*/g, '');
  const colors: Record<string, string> = { ...STANDARD_DRF_NAMED_COLORS };
  const packets: ParsedDisplayDrf['packets'] = {};

  // 1. drDefineColor( ( display colorName R G B [blink] ) ... )
  const colorBlockRe = /drDefineColor\s*\(([\s\S]*?)\)\s*(?:;|$|\n\s*drDefine|\n\s*\))/gi;
  let cb: RegExpExecArray | null;
  while ((cb = colorBlockRe.exec(noComments)) !== null) {
    const entryRe = /\(\s*"?([A-Za-z0-9_.-]+)"?\s+"?([A-Za-z0-9_.-]+)"?\s+(\d+)\s+(\d+)\s+(\d+)\b/g;
    let em: RegExpExecArray | null;
    while ((em = entryRe.exec(cb[1])) !== null) {
      const cName = em[2].toLowerCase();
      const r = parseInt(em[3], 10);
      const g = parseInt(em[4], 10);
      const b = parseInt(em[5], 10);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        colors[cName] = rgbTripletToHex(r, g, b);
      }
    }
  }

  // Fallback global scan if nested parens clipped a color block
  if (Object.keys(colors).length <= Object.keys(STANDARD_DRF_NAMED_COLORS).length) {
    const flatColorRe = /\(\s*"?display"?\s+"?([A-Za-z0-9_.-]+)"?\s+(\d+)\s+(\d+)\s+(\d+)\b/gi;
    let fm: RegExpExecArray | null;
    while ((fm = flatColorRe.exec(noComments)) !== null) {
      colors[fm[1].toLowerCase()] = rgbTripletToHex(
        parseInt(fm[2], 10),
        parseInt(fm[3], 10),
        parseInt(fm[4], 10)
      );
    }
  }

  const resolveColor = (rawName: string): string | undefined => {
    const key = rawName.trim().toLowerCase();
    if (!key || key === 'blank' || key === 'none' || key === 'background') return undefined;
    if (/^#[0-9a-f]{6}$/i.test(key)) return key;
    if (colors[key]) return colors[key];
    // Strip trailing digit suffix like `red2`, `cyan4`, `yellow1`
    const stem = key.replace(/\d+$/, '');
    if (colors[stem]) return colors[stem];
    return undefined;
  };

  // 2. drDefinePacket( ( display packetName stippleName lineStyle fillColor outlineColor [fillStyle] ) ... )
  const pktRe =
    /\(\s*"?display"?\s+"?([A-Za-z0-9_./-]+)"?\s+"?([A-Za-z0-9_./-]+)"?\s+"?([A-Za-z0-9_./-]+)"?\s+"?([A-Za-z0-9_#.-]+)"?\s+"?([A-Za-z0-9_#.-]+)"?(?:\s+"?([A-Za-z0-9_.-]+)"?)?\s*\)/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pktRe.exec(noComments)) !== null) {
    const pktName = pm[1].trim().toLowerCase();
    const stippleName = pm[2].trim();
    const fillHex = resolveColor(pm[4]) || resolveColor(pm[5]);
    const outlineHex = resolveColor(pm[5]) || fillHex;
    if (!fillHex) continue;
    packets[pktName] = {
      fillHex,
      outlineHex: outlineHex || fillHex,
      stippleName,
      pattern: drfStippleToPattern(stippleName, pm[6]),
    };
  }

  return { colors, packets };
}

export function applyDisplayDrfToTech(
  drf: ParsedDisplayDrf,
  baseTech: TechFile,
  fileName = 'display.drf'
): TechImportResult {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  let styledCount = 0;

  for (const lid of Object.keys(updated.layers)) {
    const def = updated.layers[lid];
    const candidates = [
      def.drfPacketName,
      def.pdkLayerName,
      def.pdkLayerName ? `${def.pdkLayerName}_drw` : undefined,
      def.pdkLayerName ? `${def.pdkLayerName}_drawing` : undefined,
      lid,
      `${lid}_drw`,
    ].filter((c): c is string => Boolean(c));

    let hit: ParsedDisplayDrf['packets'][string] | undefined;
    for (const cand of candidates) {
      const low = cand.toLowerCase();
      if (drf.packets[low]) {
        hit = drf.packets[low];
        break;
      }
    }
    if (!hit && def.pdkLayerName) {
      const baseLow = def.pdkLayerName.split('.')[0].toLowerCase();
      hit =
        drf.packets[baseLow] ||
        drf.packets[`${baseLow}_drw`] ||
        drf.packets[`${baseLow}drw`] ||
        drf.packets[`${baseLow}_drawing`];
    }
    if (hit) {
      updated.layers[lid] = {
        ...def,
        color: hit.fillHex,
        borderColor: hit.outlineHex,
        pattern:
          def.role === 'via' || def.role === 'contact'
            ? 'via-cut'
            : def.role === 'well' || def.role === 'boundary'
            ? 'well'
            : hit.pattern,
      };
      styledCount++;
    }
  }

  return {
    tech: updated,
    format: 'display-drf',
    matchedCoreCount: styledCount,
    addedDrawingCount: 0,
    addedAuxiliaryCount: 0,
    updatedRulesCount: styledCount,
    summaryEn: `Applied Display Resource File "${fileName}": styled ${styledCount} layer(s) from ${Object.keys(drf.packets).length} display packets & ${Object.keys(drf.colors).length} palette colors.`,
    summaryTr: `Görüntü Kaynak Dosyası "${fileName}" uygulandı: ${Object.keys(drf.packets).length} paket ve ${Object.keys(drf.colors).length} renkten ${styledCount} katman renklendirildi.`,
  };
}

/**
 * Parses standard parenthesized S-expression open-PDK technology files (.tf):
 * Extracts streamLayers, techLayers, techDisplays (display.drf packet bindings),
 * mfgGridResolution / techParams, spacingRules & orderedSpacingRules.
 */
function parseSexpTechFile(
  content: string,
  baseTech: TechFile,
  fileName: string,
  preserveCustomLayers = false,
  drf?: ParsedDisplayDrf
): TechImportResult {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  if (!preserveCustomLayers) {
    for (const lid of Object.keys(updated.layers)) {
      if (!BUILTIN_LAYER_SET.has(lid)) delete updated.layers[lid];
    }
  }

  // Strip semicolon comments
  const noComments = content.replace(/;[^\r\n]*/g, '');
  const alreadyMatched = new Set<string>();
  const seen = new Set<string>();
  const nextCustomZ = { value: 0 };
  let matchedCoreCount = 0;
  let addedDrawingCount = 0;
  let addedAuxiliaryCount = 0;
  let updatedRulesCount = 0;

  // 0. Parse mfgGridResolution( ( 0.005 ) ) and techParams( ( lambda 0.09 ) )
  const mfgMatch = noComments.match(/mfgGridResolution\s*\(\s*\(\s*([0-9.eE+-]+)\s*\)/i);
  if (mfgMatch) {
    const gridUm = parseFloat(mfgMatch[1]);
    if (Number.isFinite(gridUm) && gridUm > 0 && gridUm <= 0.002) {
      updated.lambdaUm = Math.min(updated.lambdaUm, 0.014);
      updatedRulesCount++;
    }
  }
  const lambdaParamMatch = noComments.match(/\(\s*"?lambda"?\s+([0-9.eE+-]+)\s*\)/i);
  if (lambdaParamMatch) {
    const lVal = parseFloat(lambdaParamMatch[1]);
    if (Number.isFinite(lVal) && lVal >= 0.005 && lVal <= 2.0) {
      updated.lambdaUm = lVal;
      updatedRulesCount++;
    }
  }

  // 0B. Parse techDisplays( ( layerName purpose packetName ... ) ... ) for display.drf packet binding
  const displayPacketMap = new Map<string, string>();
  const tdBlockMatch = noComments.match(/techDisplays\s*\(([\s\S]*?)\)\s*(?:;|$|\n\s*[a-zA-Z]+\s*\()/i);
  const tdScanSource = tdBlockMatch ? tdBlockMatch[1] : '';
  if (tdScanSource) {
    const tdRowRe = /\(\s*"?([A-Za-z0-9_.-]+)"?\s+"?([A-Za-z0-9_.-]+)"?\s+"?([A-Za-z0-9_./-]+)"?/g;
    let tm: RegExpExecArray | null;
    while ((tm = tdRowRe.exec(tdScanSource)) !== null) {
      const k = `${tm[1].toLowerCase()}:${tm[2].toLowerCase()}`;
      displayPacketMap.set(k, tm[3].trim());
      if (tm[2].toLowerCase() === 'drawing') {
        displayPacketMap.set(tm[1].toLowerCase(), tm[3].trim());
      }
    }
  }

  interface TfRow {
    layerName: string;
    purpose: string;
    gdsLayer: number;
    gdsDatatype: number;
    packetName?: string;
  }
  const rows: TfRow[] = [];

  // 1. Parse streamLayers entries: ( ("met1" "drawing") 68 20 t ) or ( (met1 drawing) 68 20 )
  const streamRowRe =
    /\(\s*\(\s*"?([A-Za-z0-9_.-]+)"?\s+"?([A-Za-z0-9_.-]+)"?\s*\)\s+(\d+)\s+(\d+)\b/g;
  let sm: RegExpExecArray | null;
  while ((sm = streamRowRe.exec(noComments)) !== null) {
    const lName = sm[1];
    const purp = sm[2];
    rows.push({
      layerName: lName,
      purpose: purp,
      gdsLayer: parseInt(sm[3], 10),
      gdsDatatype: parseInt(sm[4], 10),
      packetName:
        displayPacketMap.get(`${lName.toLowerCase()}:${purp.toLowerCase()}`) ||
        displayPacketMap.get(lName.toLowerCase()),
    });
  }

  // 2. Fallback: techLayers entries if no streamLayers table: ( layerName layerNum ... )
  if (rows.length === 0) {
    const tlMatch = noComments.match(/techLayers\s*\(([\s\S]*?)\)\s*;/i) || noComments.match(/techLayers\s*\(([\s\S]*?)\n\s*\)/i);
    if (tlMatch) {
      const pairRe = /\(\s*"?([A-Za-z][A-Za-z0-9_.-]*)"?\s+(\d+)\b/g;
      let pm: RegExpExecArray | null;
      while ((pm = pairRe.exec(tlMatch[1])) !== null) {
        const lName = pm[1];
        rows.push({
          layerName: lName,
          purpose: 'drawing',
          gdsLayer: parseInt(pm[2], 10),
          gdsDatatype: 0,
          packetName: displayPacketMap.get(`${lName.toLowerCase()}:drawing`) || displayPacketMap.get(lName.toLowerCase()),
        });
      }
    }
  }

  const getDrfStyleForRow = (r: TfRow) => {
    if (!drf) return undefined;
    const keys = [
      r.packetName?.toLowerCase(),
      r.layerName.toLowerCase(),
      `${r.layerName.toLowerCase()}_drw`,
      `${r.layerName.toLowerCase()}_${r.purpose.toLowerCase()}`,
    ].filter((k): k is string => Boolean(k));
    for (const k of keys) {
      if (drf.packets[k]) return drf.packets[k];
    }
    return undefined;
  };

  const claimed = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const idInfo = parseFoundryLayerIdentity(r.layerName, '', r.gdsLayer, r.gdsDatatype, r.purpose);
    const bm = matchCanonicalBuiltinLayer(idInfo, alreadyMatched);
    if (bm) {
      const drfHit = getDrfStyleForRow(r);
      const res = upsertFoundryLayer(updated, alreadyMatched, seen, {
        rawName: r.layerName,
        explicitPurpose: r.purpose,
        gdsLayer: r.gdsLayer,
        gdsDatatype: r.gdsDatatype,
        hexColor: drfHit?.fillHex,
        borderHex: drfHit?.outlineHex,
        nextCustomZ,
      });
      if (res === 'matched') {
        if (r.packetName) updated.layers[bm].drfPacketName = r.packetName;
        if (drfHit && updated.layers[bm].role !== 'via' && updated.layers[bm].role !== 'contact') {
          updated.layers[bm].pattern = drfHit.pattern;
        }
        matchedCoreCount++;
        claimed.add(i);
      }
    }
  }
  for (let i = 0; i < rows.length; i++) {
    if (claimed.has(i)) continue;
    const r = rows[i];
    const drfHit = getDrfStyleForRow(r);
    const beforeKeys = new Set(Object.keys(updated.layers));
    const res = upsertFoundryLayer(updated, alreadyMatched, seen, {
      rawName: r.layerName,
      explicitPurpose: r.purpose,
      gdsLayer: r.gdsLayer,
      gdsDatatype: r.gdsDatatype,
      hexColor: drfHit?.fillHex,
      borderHex: drfHit?.outlineHex,
      nextCustomZ,
    });
    if (r.packetName || drfHit) {
      for (const k of Object.keys(updated.layers)) {
        if (!beforeKeys.has(k)) {
          if (r.packetName) updated.layers[k].drfPacketName = r.packetName;
          if (drfHit && updated.layers[k].role !== 'via' && updated.layers[k].role !== 'contact') {
            updated.layers[k].pattern = drfHit.pattern;
          }
        }
      }
    }
    if (res === 'drawing') addedDrawingCount++;
    else if (res === 'auxiliary') addedAuxiliaryCount++;
    else if (res === 'matched') matchedCoreCount++;
  }

  // 3. Parse physical minWidth / minSpacing / minSameNetSpacing / minEnclosure / minExtension rules
  let explicitDrcRulesCount = 0;
  const ruleRe = /\(\s*(minWidth|minSpacing|minSameNetSpacing|minEnclosure|minExtension|minEndCap)\s+"?([A-Za-z0-9_.-]+)"?(?:\s+"?([A-Za-z0-9_.-]+)"?)?\s+([0-9.eE+-]+)\s*\)/gi;
  let rm: RegExpExecArray | null;
  while ((rm = ruleRe.exec(noComments)) !== null) {
    const kind = rm[1].toLowerCase();
    const lName1 = rm[2].toLowerCase();
    const lName2 = (rm[3] || '').toLowerCase();
    const valUm = parseFloat(rm[4]);
    if (!Number.isFinite(valUm) || valUm <= 0) continue;
    const id1 = CANONICAL_BUILTIN_ALIAS_MAP[lName1] || (updated.layers[lName1] ? lName1 : undefined);
    const id2 = lName2 ? (CANONICAL_BUILTIN_ALIAS_MAP[lName2] || (updated.layers[lName2] ? lName2 : undefined)) : undefined;
    const valLambda = Math.max(1, Math.round(valUm / updated.lambdaUm));
    if (kind === 'minwidth' && id1 && updated.layers[id1]) {
      updated.layers[id1].minWidthLambda = valLambda;
      updatedRulesCount++;
      explicitDrcRulesCount++;
    } else if ((kind === 'minspacing' || kind === 'minsamenetspacing') && id1 && updated.layers[id1] && (!id2 || id1 === id2)) {
      updated.layers[id1].minSpacingLambda = valLambda;
      updatedRulesCount++;
      explicitDrcRulesCount++;
    } else if (kind === 'minenclosure' && id1 && id2) {
      if (id1 === 'nwell' && id2 === 'pdiff') {
        updated.drcRules.nwellEnclosurePdiffLambda = valLambda;
        updatedRulesCount++;
        explicitDrcRulesCount++;
      } else if (id1 === 'metal1' && id2 === 'contact') {
        updated.drcRules.contactEnclosureMetal1Lambda = valLambda;
        updatedRulesCount++;
        explicitDrcRulesCount++;
      } else if ((id1 === 'ndiff' || id1 === 'pdiff') && id2 === 'contact') {
        updated.drcRules.contactEnclosureDiffLambda = valLambda;
        updatedRulesCount++;
        explicitDrcRulesCount++;
      }
    } else if ((kind === 'minextension' || kind === 'minendcap') && id1 === 'poly') {
      updated.drcRules.polyOverhangDiffLambda = valLambda;
      updatedRulesCount++;
      explicitDrcRulesCount++;
    }
  }

  if (explicitDrcRulesCount > 0) {
    updated.drcRuleSource = 'imported-pdk';
  } else if (!preserveCustomLayers || updated.drcRuleSource !== 'imported-pdk') {
    updated.drcRuleSource = 'generic-fallback';
  }

  finalizeImportedFoundryStack(updated, alreadyMatched, !preserveCustomLayers);

  updated.id = `imported_${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'map'}`;
  updated.name = `${fileName} (${matchedCoreCount + addedDrawingCount + addedAuxiliaryCount} layers)`;
  return {
    tech: updated,
    format: 'sexp-tf',
    matchedCoreCount,
    addedDrawingCount,
    addedAuxiliaryCount,
    updatedRulesCount,
    summaryEn: `Imported S-Expr Tech File "${fileName}": matched ${matchedCoreCount} core layers + added ${addedDrawingCount} drawing & ${addedAuxiliaryCount} auxiliary layers (${updatedRulesCount} rules${drf ? ', display.drf colors applied' : ''}).`,
    summaryTr: `Teknoloji Dosyası (.tf) "${fileName}" okundu: ${matchedCoreCount} temel katman + ${addedDrawingCount} çizim ve ${addedAuxiliaryCount} yardımcı katman (${updatedRulesCount} kural${drf ? ', display.drf renkleri uygulandı' : ''}).`,
  };
}

/**
 * Detects standard SVRF rule & layer-map decks (.cal, .drc, .svrf, or extensionless).
 */
export function isSvrfRuleContent(trimmed: string, fileName = ''): boolean {
  if (/^\s*LAYER\s+MAP\s+\d+\s+(?:DATATYPE|TEXTTYPE)\s+\d+\s+\d+/im.test(trimmed)) return true;
  if (
    /\b(?:LAYOUT\s+SYSTEM\s+(?:GDSII|OASIS)|DRC\s+RESULTS\s+DATABASE|DRC\s+SUMMARY\s+REPORT|LAYOUT\s+TOP\s+LAYER)\b/i.test(trimmed)
  ) {
    return true;
  }
  if (
    /^\s*LAYER\s+[A-Za-z_][A-Za-z0-9_]*\s+\d+/im.test(trimmed) &&
    /\b(?:INTERNAL|INT|EXTERNAL|EXT|ENCLOSURE|ENC|TEXT\s+LAYER)\b/i.test(trimmed)
  ) {
    return true;
  }
  if (
    /\.(cal|svrf|drc)$/i.test(fileName) &&
    /\b(?:INTERNAL|INT|EXTERNAL|EXT|ENCLOSURE|ENC)\s+[A-Za-z_][A-Za-z0-9_]*\s*</i.test(trimmed)
  ) {
    return true;
  }
  return false;
}

/**
 * Detects S-expression DRC rule decks (.rul) by standard drcExtractRules / drc() syntax.
 */
export function isRulDrcContent(trimmed: string, fileName = ''): boolean {
  if (/\bdrcExtractRules\s*\(/i.test(trimmed)) return true;
  if (
    /\.rul$/i.test(fileName) &&
    /\bdrc\s*\(\s*[A-Za-z_][A-Za-z0-9_]*\s+(?:width|sep|enc)\s*</i.test(trimmed)
  ) {
    return true;
  }
  return /\bdrc\s*\(\s*[A-Za-z_][A-Za-z0-9_]*\s+(?:width|sep)\s*<\s*[0-9.]+/i.test(trimmed);
}

/**
 * Quantization-safe µm → λ converter for physical DRC rules: exact integer multiples (e.g. 2.0λ, 3.0λ)
 * stay exact while fractional-λ foundry rules (e.g. 2.55λ) floor safely so integer-λ GDS snapping never
 * false-flags DRC-clean silicon.
 */
function umRuleToSafeLambda(valUm: number, lambdaUm: number): number {
  if (!Number.isFinite(valUm) || valUm <= 0 || lambdaUm <= 0) return 1;
  return Math.max(1, Math.floor(valUm / lambdaUm + 0.15));
}

/**
 * Universal clean-room SVRF rule-deck parser:
 * Extracts LAYER MAP / LAYER stream tables, TEXT LAYER attachments, and single-layer
 * INT/INTERNAL (minWidth), EXT/EXTERNAL (minSpacing), and ENC/ENCLOSURE physical DRC rules.
 */
export function parseSvrfRuleDeck(
  content: string,
  baseTech: TechFile,
  fileName = 'foundry.cal',
  preserveCustomLayers = false
): TechImportResult {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  // Strip C/SVRF block and line comments cleanly
  const noComments = content
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');

  let matchedCoreCount = 0;
  let addedDrawingCount = 0;
  let addedAuxiliaryCount = 0;
  let updatedRulesCount = 0;
  let explicitDrcRulesCount = 0;

  // 1. Parse LAYER MAP <gdsL> (DATATYPE|TEXTTYPE) <gdsDt> <internalNum>
  const mapByInternal = new Map<number, { gdsLayer: number; gdsDatatype: number; isText: boolean }>();
  const layerMapRe = /^\s*LAYER\s+MAP\s+(\d+)\s+(DATATYPE|TEXTTYPE)\s+(\d+)\s+(\d+)\b/gim;
  let lm: RegExpExecArray | null;
  while ((lm = layerMapRe.exec(noComments)) !== null) {
    const gdsLayer = parseInt(lm[1], 10);
    const isText = lm[2].toUpperCase() === 'TEXTTYPE';
    const gdsDatatype = parseInt(lm[3], 10);
    const internalId = parseInt(lm[4], 10);
    if (Number.isFinite(gdsLayer) && Number.isFinite(gdsDatatype) && Number.isFinite(internalId)) {
      mapByInternal.set(internalId, { gdsLayer, gdsDatatype, isText });
    }
  }

  // 2. Parse LAYER <name> <num> [num2 ...]
  const layerDeclRe = /^\s*LAYER\s+([A-Za-z][A-Za-z0-9_.-]*)\s+(\d+)\b/gim;
  const svrfLayerRows: Array<{ name: string; gdsLayer: number; gdsDatatype: number; isText: boolean }> = [];
  let ld: RegExpExecArray | null;
  while ((ld = layerDeclRe.exec(noComments)) !== null) {
    const name = ld[1].trim();
    if (/^(?:MAP|DIRECTORY|RESOLUTION)$/i.test(name)) continue;
    const rawNum = parseInt(ld[2], 10);
    if (!Number.isFinite(rawNum)) continue;
    const mapped = mapByInternal.get(rawNum);
    svrfLayerRows.push({
      name,
      gdsLayer: mapped ? mapped.gdsLayer : rawNum,
      gdsDatatype: mapped ? mapped.gdsDatatype : 0,
      isText: mapped ? mapped.isText : /(?:^|_)(?:text|txt|lbl|label|pin)$/i.test(name),
    });
  }

  if (svrfLayerRows.length > 0) {
    const alreadyMatched = new Set<string>();
    const seen = new Set<string>();
    if (preserveCustomLayers) {
      for (const lid of Object.keys(updated.layers)) {
        if (BUILTIN_LAYER_SET.has(lid) && typeof updated.layers[lid]?.gdsLayer === 'number') {
          alreadyMatched.add(lid);
        }
      }
    }
    const nextCustomZ = { value: Object.keys(updated.layers).length };
    const claimed = new Set<number>();

    for (let i = 0; i < svrfLayerRows.length; i++) {
      const r = svrfLayerRows[i];
      const purp = r.isText ? 'text' : 'drawing';
      const idInfo = parseFoundryLayerIdentity(r.name, '', r.gdsLayer, r.gdsDatatype, purp);
      if (matchCanonicalBuiltinLayer(idInfo, alreadyMatched)) {
        const res = upsertFoundryLayer(updated, alreadyMatched, seen, {
          rawName: r.name,
          explicitPurpose: purp,
          gdsLayer: r.gdsLayer,
          gdsDatatype: r.gdsDatatype,
          nextCustomZ,
        });
        if (res === 'matched') {
          matchedCoreCount++;
          claimed.add(i);
        }
      }
    }
    for (let i = 0; i < svrfLayerRows.length; i++) {
      if (claimed.has(i)) continue;
      const r = svrfLayerRows[i];
      const purp = r.isText ? 'text' : 'drawing';
      const res = upsertFoundryLayer(updated, alreadyMatched, seen, {
        rawName: r.name,
        explicitPurpose: purp,
        gdsLayer: r.gdsLayer,
        gdsDatatype: r.gdsDatatype,
        nextCustomZ,
      });
      if (res === 'drawing') addedDrawingCount++;
      else if (res === 'auxiliary') addedAuxiliaryCount++;
      else if (res === 'matched') matchedCoreCount++;
    }
    finalizeImportedFoundryStack(updated, alreadyMatched, !preserveCustomLayers && matchedCoreCount >= 4);
  }

  // 3. Parse single-layer INT/INTERNAL (minWidth), EXT/EXTERNAL (minSpacing), ENC/ENCLOSURE rules
  const resolveSvrfCanonical = (raw: string): string | undefined => {
    const clean = raw.trim().toLowerCase();
    if (CANONICAL_BUILTIN_ALIAS_MAP[clean]) return CANONICAL_BUILTIN_ALIAS_MAP[clean];
    const stripped = clean.replace(/_(?:drw|drawing|all|core|logic|18|1v8|33|3v3|dig|ana)$/i, '');
    if (CANONICAL_BUILTIN_ALIAS_MAP[stripped]) return CANONICAL_BUILTIN_ALIAS_MAP[stripped];
    return updated.layers[clean] ? clean : undefined;
  };

  // Ignore tiny off-grid/notch/sliver checks (< 1.4*lambdaUm) so only genuine minimum width/spacing rules apply
  const minPlausibleUm = Math.max(0.015, updated.lambdaUm * 1.4);

  const minWidthByLayer = new Map<string, number>();
  const intRe = /\b(?:INT|INTERNAL)\s+([A-Za-z][A-Za-z0-9_]*)\s*<\s*([0-9]+(?:\.[0-9]+)?)\b/gi;
  let im: RegExpExecArray | null;
  while ((im = intRe.exec(noComments)) !== null) {
    const cid = resolveSvrfCanonical(im[1]);
    const valUm = parseFloat(im[2]);
    if (!cid || !updated.layers[cid] || !Number.isFinite(valUm) || valUm < minPlausibleUm || valUm > 5.0) continue;
    const prev = minWidthByLayer.get(cid);
    if (prev === undefined || valUm < prev) minWidthByLayer.set(cid, valUm);
  }

  const minSpaceByLayer = new Map<string, number>();
  const extRe = /\b(?:EXT|EXTERNAL)\s+([A-Za-z][A-Za-z0-9_]*)\s*<\s*([0-9]+(?:\.[0-9]+)?)\b/gi;
  let em: RegExpExecArray | null;
  while ((em = extRe.exec(noComments)) !== null) {
    const cid = resolveSvrfCanonical(em[1]);
    const valUm = parseFloat(em[2]);
    if (!cid || !updated.layers[cid] || !Number.isFinite(valUm) || valUm < minPlausibleUm || valUm > 5.0) continue;
    const prev = minSpaceByLayer.get(cid);
    if (prev === undefined || valUm < prev) minSpaceByLayer.set(cid, valUm);
  }

  for (const [cid, valUm] of minWidthByLayer.entries()) {
    updated.layers[cid].minWidthLambda = umRuleToSafeLambda(valUm, updated.lambdaUm);
    updatedRulesCount++;
    explicitDrcRulesCount++;
  }
  for (const [cid, valUm] of minSpaceByLayer.entries()) {
    updated.layers[cid].minSpacingLambda = umRuleToSafeLambda(valUm, updated.lambdaUm);
    updatedRulesCount++;
    explicitDrcRulesCount++;
  }

  const encRe = /\b(?:ENC|ENCLOSURE)\s+([A-Za-z][A-Za-z0-9_]*)\s+([A-Za-z][A-Za-z0-9_]*)\s*<\s*([0-9]+(?:\.[0-9]+)?)\b/gi;
  let cm: RegExpExecArray | null;
  let bestNwEnc: number | undefined;
  let bestM1ContEnc: number | undefined;
  let bestDiffContEnc: number | undefined;
  while ((cm = encRe.exec(noComments)) !== null) {
    const id1 = resolveSvrfCanonical(cm[1]);
    const id2 = resolveSvrfCanonical(cm[2]);
    const valUm = parseFloat(cm[3]);
    if (!id1 || !id2 || !Number.isFinite(valUm) || valUm < 0.005 || valUm > 3.0) continue;
    if ((id1 === 'pdiff' && id2 === 'nwell') || (id1 === 'nwell' && id2 === 'pdiff')) {
      if (bestNwEnc === undefined || valUm < bestNwEnc) bestNwEnc = valUm;
    } else if ((id1 === 'contact' && id2 === 'metal1') || (id1 === 'metal1' && id2 === 'contact')) {
      if (bestM1ContEnc === undefined || valUm < bestM1ContEnc) bestM1ContEnc = valUm;
    } else if (
      (id1 === 'contact' && (id2 === 'ndiff' || id2 === 'pdiff')) ||
      ((id1 === 'ndiff' || id1 === 'pdiff') && id2 === 'contact')
    ) {
      if (bestDiffContEnc === undefined || valUm < bestDiffContEnc) bestDiffContEnc = valUm;
    }
  }
  if (bestNwEnc !== undefined) {
    updated.drcRules.nwellEnclosurePdiffLambda = umRuleToSafeLambda(bestNwEnc, updated.lambdaUm);
    updatedRulesCount++;
    explicitDrcRulesCount++;
  }
  if (bestM1ContEnc !== undefined) {
    updated.drcRules.contactEnclosureMetal1Lambda = umRuleToSafeLambda(bestM1ContEnc, updated.lambdaUm);
    updatedRulesCount++;
    explicitDrcRulesCount++;
  }
  if (bestDiffContEnc !== undefined) {
    updated.drcRules.contactEnclosureDiffLambda = umRuleToSafeLambda(bestDiffContEnc, updated.lambdaUm);
    updatedRulesCount++;
    explicitDrcRulesCount++;
  }

  if (explicitDrcRulesCount > 0) {
    updated.drcRuleSource = 'imported-pdk';
  } else if (!preserveCustomLayers && svrfLayerRows.length > 0 && updated.drcRuleSource !== 'imported-pdk') {
    updated.drcRuleSource = 'generic-fallback';
  }

  if (!preserveCustomLayers && svrfLayerRows.length > 0) {
    updated.id = `imported_${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'svrf'}`;
    updated.name = `${fileName} (SVRF · ${matchedCoreCount + addedDrawingCount + addedAuxiliaryCount} layers)`;
  }

  return {
    tech: updated,
    format: 'svrf-drc',
    matchedCoreCount,
    addedDrawingCount,
    addedAuxiliaryCount,
    updatedRulesCount,
    summaryEn: `Imported SVRF Deck "${fileName}": ${explicitDrcRulesCount} physical DRC rule(s)${svrfLayerRows.length > 0 ? ` & ${matchedCoreCount} core + ${addedDrawingCount + addedAuxiliaryCount} extra layers` : ''}.`,
    summaryTr: `SVRF Kural Dosyası "${fileName}" okundu: ${explicitDrcRulesCount} fiziksel DRC kuralı${svrfLayerRows.length > 0 ? ` ve ${matchedCoreCount} temel + ${addedDrawingCount + addedAuxiliaryCount} ek katman` : ''}.`,
  };
}

/**
 * Universal clean-room S-expression (.rul) DRC rule parser:
 * Extracts drc( <layer> width < val ), drc( <layer> sep < val ), and drc( <outer> <inner> enc < val ).
 */
export function parseRulDrcDeck(
  content: string,
  baseTech: TechFile,
  fileName = 'foundry.rul'
): TechImportResult {
  const updated = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  const noComments = content.replace(/;[^\r\n]*/g, '');

  const resolveRulCanonical = (raw: string): string | undefined => {
    const clean = raw.trim().toLowerCase();
    if (CANONICAL_BUILTIN_ALIAS_MAP[clean]) return CANONICAL_BUILTIN_ALIAS_MAP[clean];
    const stripped = clean.replace(/_(?:drw|drawing|all|core|logic|1|18|33|dig|ana)$/i, '');
    if (CANONICAL_BUILTIN_ALIAS_MAP[stripped]) return CANONICAL_BUILTIN_ALIAS_MAP[stripped];
    return updated.layers[clean] ? clean : undefined;
  };

  const minPlausibleUm = Math.max(0.015, updated.lambdaUm * 1.4);
  const minWidthByLayer = new Map<string, number>();
  const minSpaceByLayer = new Map<string, number>();
  const widthRe = /\bdrc\s*\(\s*([A-Za-z][A-Za-z0-9_]*)\s+width\s*<\s*([0-9]+(?:\.[0-9]+)?)\b/gi;
  let wm: RegExpExecArray | null;
  while ((wm = widthRe.exec(noComments)) !== null) {
    const cid = resolveRulCanonical(wm[1]);
    const valUm = parseFloat(wm[2]);
    if (!cid || !updated.layers[cid] || !Number.isFinite(valUm) || valUm < minPlausibleUm || valUm > 5.0) continue;
    const prev = minWidthByLayer.get(cid);
    if (prev === undefined || valUm < prev) minWidthByLayer.set(cid, valUm);
  }
  const sepRe = /\bdrc\s*\(\s*([A-Za-z][A-Za-z0-9_]*)\s+sep\s*<\s*([0-9]+(?:\.[0-9]+)?)\b/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sepRe.exec(noComments)) !== null) {
    const cid = resolveRulCanonical(sm[1]);
    const valUm = parseFloat(sm[2]);
    if (!cid || !updated.layers[cid] || !Number.isFinite(valUm) || valUm < minPlausibleUm || valUm > 5.0) continue;
    const prev = minSpaceByLayer.get(cid);
    if (prev === undefined || valUm < prev) minSpaceByLayer.set(cid, valUm);
  }

  let updatedRulesCount = 0;
  for (const [cid, valUm] of minWidthByLayer.entries()) {
    updated.layers[cid].minWidthLambda = umRuleToSafeLambda(valUm, updated.lambdaUm);
    updatedRulesCount++;
  }
  for (const [cid, valUm] of minSpaceByLayer.entries()) {
    updated.layers[cid].minSpacingLambda = umRuleToSafeLambda(valUm, updated.lambdaUm);
    updatedRulesCount++;
  }

  const encRe = /\bdrc\s*\(\s*([A-Za-z][A-Za-z0-9_]*)\s+([A-Za-z][A-Za-z0-9_]*)\s+enc\s*<\s*([0-9]+(?:\.[0-9]+)?)\b/gi;
  let em: RegExpExecArray | null;
  let bestNwEnc: number | undefined;
  let bestM1ContEnc: number | undefined;
  let bestDiffContEnc: number | undefined;
  while ((em = encRe.exec(noComments)) !== null) {
    const id1 = resolveRulCanonical(em[1]);
    const id2 = resolveRulCanonical(em[2]);
    const valUm = parseFloat(em[3]);
    if (!id1 || !id2 || !Number.isFinite(valUm) || valUm < 0.005 || valUm > 3.0) continue;
    if ((id1 === 'nwell' && id2 === 'pdiff') || (id1 === 'pdiff' && id2 === 'nwell')) {
      if (bestNwEnc === undefined || valUm < bestNwEnc) bestNwEnc = valUm;
    } else if ((id1 === 'metal1' && id2 === 'contact') || (id1 === 'contact' && id2 === 'metal1')) {
      if (bestM1ContEnc === undefined || valUm < bestM1ContEnc) bestM1ContEnc = valUm;
    } else if (
      ((id1 === 'ndiff' || id1 === 'pdiff') && id2 === 'contact') ||
      (id1 === 'contact' && (id2 === 'ndiff' || id2 === 'pdiff'))
    ) {
      if (bestDiffContEnc === undefined || valUm < bestDiffContEnc) bestDiffContEnc = valUm;
    }
  }
  if (bestNwEnc !== undefined) {
    updated.drcRules.nwellEnclosurePdiffLambda = umRuleToSafeLambda(bestNwEnc, updated.lambdaUm);
    updatedRulesCount++;
  }
  if (bestM1ContEnc !== undefined) {
    updated.drcRules.contactEnclosureMetal1Lambda = umRuleToSafeLambda(bestM1ContEnc, updated.lambdaUm);
    updatedRulesCount++;
  }
  if (bestDiffContEnc !== undefined) {
    updated.drcRules.contactEnclosureDiffLambda = umRuleToSafeLambda(bestDiffContEnc, updated.lambdaUm);
    updatedRulesCount++;
  }

  if (updatedRulesCount > 0) {
    updated.drcRuleSource = 'imported-pdk';
  }

  return {
    tech: updated,
    format: 'rul-drc',
    matchedCoreCount: 0,
    addedDrawingCount: 0,
    addedAuxiliaryCount: 0,
    updatedRulesCount,
    summaryEn: `Imported DRC Rule Deck "${fileName}": applied ${updatedRulesCount} physical design rule(s).`,
    summaryTr: `DRC Kural Dosyası "${fileName}" okundu: ${updatedRulesCount} fiziksel tasarım kuralı uygulandı.`,
  };
}

/** Extracts a leading numeric constant from SPICE values including braced expressions like "{0.519+...}" */
function parseSpiceNumericConstant(raw: string | undefined): number {
  if (!raw) return NaN;
  const m = raw.match(/^[{'"]*\s*([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)([fpnumkMgT]?)/);
  if (!m) return NaN;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return NaN;
  const suffix = m[2];
  const scale: Record<string, number> = {
    f: 1e-15,
    p: 1e-12,
    n: 1e-9,
    u: 1e-6,
    m: 1e-3,
    k: 1e3,
    M: 1e6,
    g: 1e9,
    T: 1e12,
  };
  return suffix && scale[suffix] ? num * scale[suffix] : num;
}

/**
 * Full diagnostic multi-format open-PDK parser used by TechFileModal and parseTechFileInput.
 */
export function parseTechFileDetailed(
  content: string,
  baseTech: TechFile,
  fileName = 'custom.prm'
): TechImportResult {
  const trimmed = content.trim();

  // 1. JSON TechFile
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as Partial<TechFile>;
    const tech = normalizeTechFile({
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
    });
    return {
      tech,
      format: 'json',
      matchedCoreCount: getPrimaryLayersForTech(tech).length,
      addedDrawingCount: getTertiaryAndCustomLayersForTech(tech).length,
      addedAuxiliaryCount: getAuxiliaryLayersForTech(tech).length,
      updatedRulesCount: 0,
      summaryEn: `Imported JSON technology "${fileName}" (${getAllLayersForTech(tech).length} layers, 1λ=${tech.lambdaUm}µm).`,
      summaryTr: `JSON teknoloji dosyası "${fileName}" okundu (${getAllLayersForTech(tech).length} katman, 1λ=${tech.lambdaUm}µm).`,
    };
  }

  // 2. KLayout Layer Properties XML (.lyp)
  if (
    /<layer-properties\b/i.test(trimmed) ||
    (/<properties\b/i.test(trimmed) && /<source>/i.test(trimmed))
  ) {
    const res = parseKLayoutLypXml(trimmed, baseTech, fileName);
    return {
      tech: res.tech,
      format: 'klayout-lyp',
      matchedCoreCount: res.matchedCount,
      addedDrawingCount: res.addedDrawingCount,
      addedAuxiliaryCount: res.addedAuxiliaryCount,
      updatedRulesCount: 0,
      summaryEn: `Imported KLayout .lyp "${fileName}": matched ${res.matchedCount} core layers + added ${res.addedDrawingCount} drawing & ${res.addedAuxiliaryCount} auxiliary (.pin/.lbl/.fill) layers.`,
      summaryTr: `KLayout .lyp "${fileName}" okundu: ${res.matchedCount} temel katman eşlendi + ${res.addedDrawingCount} çizim ve ${res.addedAuxiliaryCount} yardımcı (.pin/.lbl/.fill) katman eklendi.`,
    };
  }

  // 3. KLayout Technology XML (.lyt)
  if (/<technology\b/i.test(trimmed) && /<dbu>/i.test(trimmed)) {
    return parseKLayoutLytXml(trimmed, baseTech, fileName);
  }

  // 4. Technology LEF (.tlef / .lef)
  if (
    /\bLAYER\s+\S+[\s\S]{0,200}\bTYPE\s+(ROUTING|CUT|MASTERSLICE)\b/i.test(trimmed) ||
    (/\bMANUFACTURINGGRID\b/i.test(trimmed) && /\bEND\s+UNITS\b/i.test(trimmed))
  ) {
    return parseTechLef(trimmed, baseTech, fileName);
  }

  // 5. Standard S-Expression Display Resource File (.drf)
  if (
    /\.drf$/i.test(fileName) ||
    /\b(drDefineColor|drDefinePacket|drDefineStipple)\s*\(/i.test(trimmed)
  ) {
    const drf = parseDisplayDrf(trimmed);
    return applyDisplayDrfToTech(drf, baseTech, fileName);
  }

  // 5B. Standard S-Expression Tech File (.tf)
  if (
    /\b(techLayers|streamLayers|techDisplays|layerRules|physicalRules|spacingRules|orderedSpacingRules)\s*\(/i.test(trimmed)
  ) {
    return parseSexpTechFile(trimmed, baseTech, fileName);
  }

  // 5C. Standard SVRF Layer Map & DRC Rule Deck (.cal / .drc / .svrf)
  if (isSvrfRuleContent(trimmed, fileName)) {
    return parseSvrfRuleDeck(trimmed, baseTech, fileName, false);
  }

  // 5D. Standard S-Expr DRC Rule Deck (.rul)
  if (isRulDrcContent(trimmed, fileName)) {
    return parseRulDrcDeck(trimmed, baseTech, fileName);
  }

  // 6. Universal Stream Layer Map (.layermap / .map / stream.map_*)
  if (
    /\.(layermap|map)$/i.test(fileName) ||
    /(?:^|[/\\])stream\.map(?:[_.-][A-Za-z0-9_.-]+)?$/i.test(fileName) ||
    (/^(?:[A-Za-z0-9_./-]+\s+[A-Za-z0-9_,./-]+\s+\d+\s+\d+\s*)$/m.test(trimmed) &&
      !/^\s*(tech|planes|types|drc|extract|cifoutput)\b/m.test(trimmed) &&
      !/\.model\s+/i.test(trimmed))
  ) {
    return parseStreamLayerMap(trimmed, baseTech, fileName);
  }

  // 7. SPICE / .scs MOSFET Model / Corner Library (.prm / .lib / .l / .inc / .spice / .sp / .mod / .mdl / .scs)
  if (
    /\.model\s+/i.test(trimmed) ||
    isSpectreModelSyntax(trimmed, fileName) ||
    (/\.(lib|subckt|param|include|inc)\s+/i.test(trimmed) &&
      /\.(lib|l|inc|spice|sp|prm|mod|mdl|scs|eldo|pm3|txt|\d+)$/i.test(fileName))
  ) {
    const updated: TechFile = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
    const normPath = normalizePdkVirtualPath(fileName);
    const transpiled = transpileSpectreToSpice(trimmed, normPath);
    const spiceView = transpiled.spiceText;

    // Merge into multi-file spiceDeckFiles bundle if baseTech already holds custom PDK files,
    // replacing same path or appending new companion `.l`/`.inc`/`.scs` files cleanly!
    const existingBundle: PdkSpiceSourceFile[] =
      baseTech.isCustom && baseTech.spiceDeckFiles && baseTech.spiceDeckFiles.length > 0
        ? baseTech.spiceDeckFiles.map((f) => ({ ...f }))
        : baseTech.isCustom && baseTech.rawSpiceModels && baseTech.prmFileName
        ? [{ path: normalizePdkVirtualPath(baseTech.prmFileName), content: baseTech.rawSpiceModels }]
        : [];
    const existingIdx = existingBundle.findIndex(
      (f) => f.path.toLowerCase() === normPath.toLowerCase()
    );
    if (existingIdx >= 0) {
      existingBundle[existingIdx] = { path: normPath, content: trimmed };
    } else {
      existingBundle.push({ path: normPath, content: trimmed });
    }

    updated.spiceDeckFiles = existingBundle;
    updated.rawSpiceModels = existingBundle[0]?.content ?? trimmed;
    updated.prmFileName = existingBundle[0]?.path ?? normPath;
    updated.isCustom = true;
    if (!baseTech.isCustom || TECH_PRESETS.some((p) => p.id === updated.id)) {
      const slug = (updated.prmFileName || 'spice')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      updated.id = `custom_pdk_${slug || 'spice'}`;
    }
    updated.name =
      existingBundle.length > 1
        ? `${updated.prmFileName} (+${existingBundle.length - 1} files · ${updated.lambdaUm}µm λ)`
        : `${fileName} (${updated.lambdaUm}µm λ)`;

    // Unfold '+' continuation lines across the transpiled SPICE view to extract representative MOSFET parameters
    const unfolded = spiceView
      .split(/\r?\n/)
      .filter((l) => {
        const s = l.trim();
        return s.length > 0 && !s.startsWith('*') && !s.startsWith('//');
      })
      .join('\n')
      .replace(/\n\s*\+/g, ' ');

    const seenNmos = { done: false };
    const seenPmos = { done: false };
    let updatedRulesCount = 0;

    // Match both `.model name nmos ( ... )` AND unparenthesized `.model name nmos level=54 ...` until next line
    const modelRegex = /\.model\s+(\S+)\s+(nmos|pmos|psp103[np]?|bsim\S*)\s*(?:\(([^)]*)\)|([^\n]*))/gi;
    let match: RegExpExecArray | null;
    while ((match = modelRegex.exec(unfolded)) !== null) {
      const rawModelName = match[1];
      const rawKind = match[2].toLowerCase();
      const body = match[3] || match[4] || '';
      const isPmos =
        rawKind === 'pmos' ||
        rawKind.endsWith('p') ||
        /(pmos|pfet|pch)/i.test(rawModelName);
      const mType: 'NMOS' | 'PMOS' = isPmos ? 'PMOS' : 'NMOS';

      // For multi-bin foundry files (e.g. .model ...0 .. .179), lock onto the FIRST nominal bin!
      if (mType === 'NMOS' && seenNmos.done) continue;
      if (mType === 'PMOS' && seenPmos.done) continue;

      const getParam = (key: string): string | undefined => {
        const r = new RegExp(`\\b${key}\\s*=\\s*(\\{[^}]*\\}|'[^']*'|[^\\s)]+)`, 'i');
        const pm = body.match(r);
        return pm ? pm[1] : undefined;
      };

      const target = mType === 'NMOS' ? updated.models.nmos : updated.models.pmos;
      // Clean binned suffix like "__model.0" or ".1" -> keep readable model card name
      target.modelName = rawModelName.replace(/__model\.\d+$/i, '').replace(/\.\d+$/, '');

      const lvl = parseSpiceNumericConstant(getParam('LEVEL'));
      if (Number.isFinite(lvl)) {
        target.level = Math.round(lvl);
        updatedRulesCount++;
      }

      const vth = parseSpiceNumericConstant(getParam('VTH0') || getParam('VTO'));
      if (Number.isFinite(vth)) {
        target.vto = Number(vth.toFixed(4));
        updatedRulesCount++;
      }

      const toxRaw = getParam('TOXE') || getParam('TOX');
      const toxVal = parseSpiceNumericConstant(toxRaw);
      if (Number.isFinite(toxVal) && toxVal > 0) {
        target.tox = toxVal.toExponential(3);
        updatedRulesCount++;
      }

      // Derive KP = u0 * eps_ox / tox if U0 is present (handles both BSIM4 m²/Vs and BSIM3 cm²/Vs!)
      const u0Val = parseSpiceNumericConstant(getParam('U0'));
      if (Number.isFinite(u0Val) && u0Val > 0 && Number.isFinite(toxVal) && toxVal > 0) {
        const u0Si = u0Val > 1 ? u0Val * 1e-4 : u0Val;
        const epsOx = 3.9 * 8.8541878e-12;
        const kpSi = (u0Si * epsOx) / toxVal;
        if (kpSi > 1e-6 && kpSi < 1e-1) {
          target.kp = `${Math.round(kpSi * 1e6)}u`;
          updatedRulesCount++;
        }
      }

      const cjVal = parseSpiceNumericConstant(getParam('CJ'));
      if (Number.isFinite(cjVal) && cjVal > 0) {
        target.cj = cjVal.toExponential(2);
        updated.layers[mType === 'NMOS' ? 'ndiff' : 'pdiff'].areaCapAfPerUm2 = Math.round(
          cjVal * 1e6
        );
        updatedRulesCount++;
      }

      const cjswVal = parseSpiceNumericConstant(getParam('CJSW'));
      if (Number.isFinite(cjswVal) && cjswVal > 0) {
        target.cjsw = cjswVal.toExponential(2);
        updated.layers[mType === 'NMOS' ? 'ndiff' : 'pdiff'].perimCapAfPerUm = Math.round(
          cjswVal * 1e12
        );
        updatedRulesCount++;
      }

      const cgsoVal = parseSpiceNumericConstant(getParam('CGSO'));
      if (Number.isFinite(cgsoVal) && cgsoVal > 0) {
        target.cgso = cgsoVal.toExponential(2);
        updatedRulesCount++;
      }
      const cgdoVal = parseSpiceNumericConstant(getParam('CGDO'));
      if (Number.isFinite(cgdoVal) && cgdoVal > 0) {
        target.cgdo = cgdoVal.toExponential(2);
        updatedRulesCount++;
      }

      const rshVal = parseSpiceNumericConstant(getParam('RSH'));
      if (Number.isFinite(rshVal) && rshVal > 0) {
        updated.layers[mType === 'NMOS' ? 'ndiff' : 'pdiff'].sheetResOhmPerSq = rshVal;
        updatedRulesCount++;
      }

      if (mType === 'NMOS') seenNmos.done = true;
      else seenPmos.done = true;
    }

    // Run full multi-file deck inspection to sync recommended defaults (models & corner)
    const report = inspectUserPdkDeck(updated);
    if (!updated.selectedSpiceCornerSection && report.recommendedCorner) {
      updated.selectedSpiceCornerSection = report.recommendedCorner;
    }
    if (!seenNmos.done && report.recommendedNmos) {
      updated.models.nmos.modelName = report.recommendedNmos;
      const nInfo = report.nmosModels[0];
      if (nInfo?.vth0 !== undefined) updated.models.nmos.vto = nInfo.vth0;
      if (nInfo?.tox) updated.models.nmos.tox = nInfo.tox;
      if (nInfo?.level) updated.models.nmos.level = nInfo.level;
    }
    if (!seenPmos.done && report.recommendedPmos) {
      updated.models.pmos.modelName = report.recommendedPmos;
      const pInfo = report.pmosModels[0];
      if (pInfo?.vth0 !== undefined) updated.models.pmos.vto = pInfo.vth0;
      if (pInfo?.tox) updated.models.pmos.tox = pInfo.tox;
      if (pInfo?.level) updated.models.pmos.level = pInfo.level;
    }
    if (!updated.selectedNmosModel && report.recommendedNmos) {
      updated.selectedNmosModel = report.recommendedNmos;
    }
    if (!updated.selectedPmosModel && report.recommendedPmos) {
      updated.selectedPmosModel = report.recommendedPmos;
    }

    // Infer reasonable nominal λ & VDD from filename or discovered Lmin when creating a fresh custom deck
    if (!baseTech.isCustom) {
      const lminHint = report.nmosModels[0]?.minLUm ?? report.pmosModels[0]?.minLUm;
      if (/65nm|065|_65\b|l65/i.test(fileName) || (lminHint !== undefined && lminHint <= 0.075)) {
        updated.lambdaUm = 0.035;
        updated.defaultVdd = 1.2;
        updated.processNode = `65 nm CMOS (${fileName})`;
      } else if (/90nm|090|_90\b/i.test(fileName) || (lminHint !== undefined && lminHint <= 0.105)) {
        updated.lambdaUm = 0.05;
        updated.defaultVdd = 1.2;
        updated.processNode = `90 nm CMOS (${fileName})`;
      } else if (/sg13/i.test(fileName)) {
        updated.lambdaUm = 0.065;
        updated.defaultVdd = 1.2;
        updated.processNode = `130 nm BiCMOS (${fileName})`;
      } else if (/sky130|130nm|013|_130\b/i.test(fileName) || (lminHint !== undefined && lminHint <= 0.155)) {
        updated.lambdaUm = 0.075;
        updated.defaultVdd = 1.5;
        if (/sky130/i.test(fileName)) updated.defaultVdd = 1.8;
        updated.processNode = `130 nm CMOS (${fileName})`;
      } else if (/180|0\.18|018|scmos180/i.test(fileName) || (lminHint !== undefined && lminHint <= 0.21)) {
        updated.lambdaUm = 0.09;
        updated.defaultVdd = 1.8;
        updated.processNode = `180 nm CMOS (${fileName})`;
      } else if (/250|0\.25|025/i.test(fileName) || (lminHint !== undefined && lminHint <= 0.29)) {
        updated.lambdaUm = 0.125;
        updated.defaultVdd = 2.5;
        updated.processNode = `250 nm CMOS (${fileName})`;
      } else if (/350|0\.35|035/i.test(fileName)) {
        updated.lambdaUm = 0.175;
        updated.defaultVdd = 3.3;
        updated.processNode = `350 nm CMOS (${fileName})`;
      }
      updated.name =
        existingBundle.length > 1
          ? `${updated.prmFileName} (+${existingBundle.length - 1} files · ${updated.lambdaUm}µm λ)`
          : `${fileName} (${updated.lambdaUm}µm λ)`;
    }

    const fmtLabelEn = transpiled.wasSpectre ? '.scs → SPICE' : 'SPICE Model';
    const fmtLabelTr = transpiled.wasSpectre ? '.scs → SPICE' : 'SPICE Modeli';
    const missingNoteEn =
      report.missingIncludes.length > 0
        ? ` — missing ${report.missingIncludes.length} include(s): ${report.missingIncludes.slice(0, 3).join(', ')}`
        : '';
    const missingNoteTr =
      report.missingIncludes.length > 0
        ? ` — eksik ${report.missingIncludes.length} include: ${report.missingIncludes.slice(0, 3).join(', ')}`
        : '';

    return {
      tech: updated,
      format: 'spice-model',
      matchedCoreCount: (report.nmosModels.length > 0 ? 1 : 0) + (report.pmosModels.length > 0 ? 1 : 0),
      addedDrawingCount: 0,
      addedAuxiliaryCount: 0,
      updatedRulesCount,
      summaryEn: `Imported ${fmtLabelEn} "${fileName}": NMOS=${updated.models.nmos.modelName} (${report.nmosModels.length} found), PMOS=${updated.models.pmos.modelName} (${report.pmosModels.length} found)${report.cornerSections.length > 0 ? `, ${report.cornerSections.length} corners` : ''}${missingNoteEn}.`,
      summaryTr: `${fmtLabelTr} "${fileName}" okundu: NMOS=${updated.models.nmos.modelName} (${report.nmosModels.length} adet), PMOS=${updated.models.pmos.modelName} (${report.pmosModels.length} adet)${report.cornerSections.length > 0 ? `, ${report.cornerSections.length} köşe` : ''}${missingNoteTr}.`,
    };
  }

  // 8. Production Magic Technology File (.tech) — supports scalefactor, units microns, cifoutput/calma, drc, extract!
  const updated: TechFile = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  const lines = trimmed.split(/\r?\n/);

  const aliasToLayer = new Map<string, LayerId>();
  for (const [alias, lid] of Object.entries(CANONICAL_BUILTIN_ALIAS_MAP)) {
    aliasToLayer.set(alias, lid);
  }
  for (const layerId of LAYER_ORDER) {
    const def = updated.layers[layerId];
    aliasToLayer.set(layerId.toLowerCase(), layerId);
    for (const alias of def.magicAliases) {
      aliasToLayer.set(alias.toLowerCase(), layerId);
    }
  }

  const hasUnitsMicrons = /^\s*units\s+microns\b/im.test(trimmed);
  let activeSection = '';
  let drcScaleNm = 0; // Magic `scalefactor 10` in modern PDK DRC -> values in nanometers!
  let currentCifLayerName = '';
  const alreadyMatchedCif = new Set<string>();
  const seenCif = new Set<string>();
  const nextCustomZ = { value: 0 };
  let matchedCoreCount = 0;
  let addedDrawingCount = 0;
  let addedAuxiliaryCount = 0;
  let updatedRulesCount = 0;

  const resolveMagicTokens = (rawSpec: string): LayerId[] => {
    // Handles "(allm1)/metal1", "ndc/m1", "ndiff,pdiff"
    const cleaned = rawSpec.replace(/[()]/g, '');
    const out = new Set<LayerId>();
    for (const part of cleaned.split(/[,/]+/)) {
      const lId = aliasToLayer.get(part.trim().toLowerCase());
      if (lId) out.add(lId);
    }
    return Array.from(out);
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/[#;].*$/, '').trim();
    if (!line) continue;
    const tokens = line.split(/\s+/);
    const cmd = tokens[0].toLowerCase();

    if (/^(tech|version|planes|types|contact|styles|compose|connect|cifoutput|cifinput|mzrouter|drc|extract|wiring|router|plowing|plot)$/.test(cmd) && tokens.length === 1) {
      activeSection = cmd;
      currentCifLayerName = '';
      continue;
    }
    if (cmd === 'end' && tokens.length === 1) {
      activeSection = '';
      currentCifLayerName = '';
      continue;
    }
    if (cmd === 'format' || cmd === 'version') continue;

    if (cmd === 'scalefactor' && tokens.length >= 2) {
      const sf = parseFloat(tokens[1]);
      if (Number.isFinite(sf) && sf > 0) {
        drcScaleNm = sf;
      }
      continue;
    }

    // Parse cifoutput `layer <NAME>` + `calma <L> <DT>` for real Magic GDS stream tables!
    if (activeSection === 'cifoutput' || !activeSection) {
      if (cmd === 'layer' && tokens.length >= 2) {
        currentCifLayerName = tokens[1];
        continue;
      }
      if (cmd === 'calma' && tokens.length >= 3 && currentCifLayerName) {
        const gdsL = parseInt(tokens[1], 10);
        const gdsD = parseInt(tokens[2], 10);
        if (Number.isFinite(gdsL) && Number.isFinite(gdsD)) {
          const res = upsertFoundryLayer(updated, alreadyMatchedCif, seenCif, {
            rawName: currentCifLayerName,
            gdsLayer: gdsL,
            gdsDatatype: gdsD,
            nextCustomZ,
          });
          if (res === 'matched') matchedCoreCount++;
          else if (res === 'drawing') addedDrawingCount++;
          else if (res === 'auxiliary') addedAuxiliaryCount++;
        }
        continue;
      }
    }

    if (cmd === 'lambda' && tokens.length >= 2) {
      if (tokens.length >= 3) {
        const num = parseFloat(tokens[1]);
        const den = parseFloat(tokens[2]);
        if (!isNaN(num) && !isNaN(den) && num > 0) {
          updated.lambdaUm = (den / num) * 0.01;
          updatedRulesCount++;
        }
      } else {
        const val = parseFloat(tokens[1]);
        // Guard: modern Magic `units microns` + `lambda 1.0` does NOT mean 1λ = 1.0µm!
        if (!isNaN(val) && val > 0 && !(hasUnitsMicrons && Math.abs(val - 1.0) < 1e-6)) {
          updated.lambdaUm = val;
          updatedRulesCount++;
        }
      }
    } else if (cmd === 'width' && tokens.length >= 3) {
      const val = parseFloat(tokens[2]);
      if (!isNaN(val) && val > 0) {
        // Modern Magic DRC files with scalefactor 10 express dimensions in nanometers (e.g. 160 -> 0.16µm)
        const valLambda =
          drcScaleNm >= 5 && val >= 20
            ? Math.max(1, Math.round((val / 1000) / updated.lambdaUm))
            : val;
        for (const lId of resolveMagicTokens(tokens[1])) {
          updated.layers[lId].minWidthLambda = valLambda;
          updatedRulesCount++;
        }
      }
    } else if (cmd === 'spacing' && tokens.length >= 4) {
      const s1 = resolveMagicTokens(tokens[1]);
      const s2 = resolveMagicTokens(tokens[2]);
      const val = parseFloat(tokens[3]);
      if (!isNaN(val) && val > 0 && s1.length > 0 && s2.length > 0 && s1[0] === s2[0]) {
        const valLambda =
          drcScaleNm >= 5 && val >= 20
            ? Math.max(1, Math.round((val / 1000) / updated.lambdaUm))
            : val;
        updated.layers[s1[0]].minSpacingLambda = valLambda;
        updatedRulesCount++;
      }
    } else if (cmd === 'areacap' && tokens.length >= 3) {
      const val = parseFloat(tokens[2]);
      if (!isNaN(val) && val >= 0) {
        for (const lId of resolveMagicTokens(tokens[1])) {
          updated.layers[lId].areaCapAfPerUm2 = val;
          updatedRulesCount++;
        }
      }
    } else if (cmd === 'perimcap' && tokens.length >= 3) {
      const val = parseFloat(tokens[2]);
      if (!isNaN(val) && val >= 0) {
        for (const lId of resolveMagicTokens(tokens[1])) {
          updated.layers[lId].perimCapAfPerUm = val;
          updatedRulesCount++;
        }
      }
    } else if (cmd === 'resist' && tokens.length >= 3) {
      const val = parseFloat(tokens[2]);
      if (!isNaN(val) && val > 0) {
        for (const lId of resolveMagicTokens(tokens[1])) {
          // Only overwrite first nominal corner (don't let later high-R corner variants clobber typ!)
          updated.layers[lId].sheetResOhmPerSq = val / 1000;
          updatedRulesCount++;
        }
      }
    }
  }

  if (updatedRulesCount > 0) {
    updated.drcRuleSource = 'imported-pdk';
  }
  updated.name = `${fileName} (Magic .tech)`;
  return {
    tech: updated,
    format: 'magic-tech',
    matchedCoreCount,
    addedDrawingCount,
    addedAuxiliaryCount,
    updatedRulesCount,
    summaryEn: `Imported Magic .tech "${fileName}": updated ${updatedRulesCount} DRC/extraction rules${matchedCoreCount + addedDrawingCount > 0 ? `, mapped ${matchedCoreCount} core + ${addedDrawingCount} custom GDS layers` : ''} (1λ=${updated.lambdaUm}µm).`,
    summaryTr: `Magic .tech "${fileName}" okundu: ${updatedRulesCount} DRC/çıkarım kuralı güncellendi${matchedCoreCount + addedDrawingCount > 0 ? `, ${matchedCoreCount} temel + ${addedDrawingCount} özel GDS katmanı eşlendi` : ''} (1λ=${updated.lambdaUm}µm).`,
  };
}

export function parseTechFileInput(
  content: string,
  baseTech: TechFile,
  fileName = 'custom.prm'
): TechFile {
  return parseTechFileDetailed(content, baseTech, fileName).tech;
}

/**
 * Updates user-selected active corner section, NMOS model, or PMOS model on a custom TechFile
 * and keeps `tech.models.nmos` / `tech.models.pmos` summary parameters synchronized.
 */
export function applySelectedPdkModelToTech(
  tech: TechFile,
  patch: {
    cornerSection?: string;
    nmosModel?: string;
    pmosModel?: string;
  }
): TechFile {
  const next: TechFile = normalizeTechFile(JSON.parse(JSON.stringify(tech)) as TechFile);
  if (patch.cornerSection !== undefined) {
    next.selectedSpiceCornerSection = patch.cornerSection || undefined;
  }
  const report = inspectUserPdkDeck(next);
  if (patch.nmosModel !== undefined) {
    next.selectedNmosModel = patch.nmosModel || undefined;
    const hit = report.nmosModels.find(
      (d) => d.name.toLowerCase() === patch.nmosModel!.toLowerCase()
    );
    if (hit) {
      next.models.nmos.modelName = hit.name;
      next.models.nmos.level = hit.level;
      if (hit.vth0 !== undefined) next.models.nmos.vto = hit.vth0;
      if (hit.tox) next.models.nmos.tox = hit.tox;
    }
  }
  if (patch.pmosModel !== undefined) {
    next.selectedPmosModel = patch.pmosModel || undefined;
    const hit = report.pmosModels.find(
      (d) => d.name.toLowerCase() === patch.pmosModel!.toLowerCase()
    );
    if (hit) {
      next.models.pmos.modelName = hit.name;
      next.models.pmos.level = hit.level;
      if (hit.vth0 !== undefined) next.models.pmos.vto = hit.vth0;
      if (hit.tox) next.models.pmos.tox = hit.tox;
    }
  }
  return next;
}

type BundleFileClass =
  | { kind: 'drf'; formatLabel: string }
  | { kind: 'stack'; subKind: 'tf' | 'stream-map' | 'lyp' | 'lyt' | 'json' | 'svrf-layers'; formatLabel: string }
  | { kind: 'rules'; subKind: 'tlef' | 'svrf-drc' | 'rul-drc' | 'magic-tech'; formatLabel: string }
  | { kind: 'spice'; subKind: 'spice-std' | 'scs-model' | 'spice-alt'; formatLabel: string }
  | { kind: 'skip'; category: PdkIntakeSkippedEntry['category']; reasonEn: string; reasonTr: string };

function inspectBundleCandidateFile(fileName: string, content: string): BundleFileClass {
  const leaf = fileName.split(/[/\\]/).pop() || fileName;
  const low = leaf.toLowerCase();

  // 1. Reject binary / non-UTF8 content cleanly
  const sample = content.slice(0, 4096);
  if (sample.includes('\0')) {
    return {
      kind: 'skip',
      category: 'binary',
      reasonEn: 'Binary / compiled file (not a plain-text PDK config)',
      reasonTr: 'İkili / derlenmiş dosya (düz metin PDK yapılandırması değil)',
    };
  }
  const trimmed = content.trim();
  if (!trimmed) {
    return {
      kind: 'skip',
      category: 'unsupported',
      reasonEn: 'Empty file',
      reasonTr: 'Boş dosya',
    };
  }

  // 2. Reject known non-PDK documentation, scripts, databases, and netlists by extension/name
  if (
    /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|png|jpg|jpeg|gif|svg|bmp|zip|gz|tgz|tar|bz2|xz|7z|oa|cdb|db|gds|gds2|oas|so|dll|exe|bin|il|ile|cxt|tcl|sh|csh|bash|py|pl|rb|v|sv|vhd|vhdl|sdf|spef|edif|desc|html|htm|md|rsf|list|log|rpt)$/i.test(low) ||
    /^(readme|release_notes?|history|changelog|check[_.]?list|version_mapping|libraries\.list)$/i.test(low.replace(/\.txt$/i, ''))
  ) {
    const isDoc = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|desc|html|htm|md|list|log|rpt)$/i.test(low) || /^(readme|release_notes?|history|changelog|check[_.]?list|version_mapping)/i.test(low);
    return {
      kind: 'skip',
      category: isDoc ? 'doc' : 'unsupported',
      reasonEn: isDoc ? 'Documentation / release note (not needed for layout/sim)' : 'Tool script / database file (not needed in browser)',
      reasonTr: isDoc ? 'Doküman / sürüm notu (çizim/simülasyon için gerekmez)' : 'Araç betiği / veritabanı dosyası (tarayıcıda gerekmez)',
    };
  }

  // 3. Reject encrypted foundry model/rule decks that have zero readable definitions
  const looksEncrypted =
    /(?:^\s*\.prot(?:ect)?\b|pragma\s+protect\s+begin|begin_protected|\*+\s*ENCRYPTED)/im.test(trimmed.slice(0, 8192)) &&
    !/^\s*\.model\s+\S+\s+(?:nmos|pmos)\b/im.test(trimmed) &&
    !/^\s*model\s+\S+\s+(?:bsim|mos|psp)/im.test(trimmed);
  if (looksEncrypted) {
    return {
      kind: 'skip',
      category: 'encrypted',
      reasonEn: 'Encrypted foundry file (cannot be parsed in open browser simulator)',
      reasonTr: 'Şifrelenmiş dökümhane dosyası (tarayıcı simülatöründe çözülemez)',
    };
  }

  // 4. Display Resource File (.drf)
  if (
    /\.drf$/i.test(low) ||
    /\b(drDefineColor|drDefinePacket|drDefineStipple)\s*\(/i.test(trimmed)
  ) {
    return { kind: 'drf', formatLabel: 'Display Resource (.drf)' };
  }

  // 5. JSON TechFile
  if (trimmed.startsWith('{') && /"layers"\s*:|"lambdaUm"\s*:|"drcRules"\s*:/i.test(trimmed.slice(0, 4096))) {
    return { kind: 'stack', subKind: 'json', formatLabel: 'VLSI Studio JSON' };
  }

  // 6. KLayout .lyp / .lyt
  if (/<layer-properties\b/i.test(trimmed) || (/<properties\b/i.test(trimmed) && /<source>/i.test(trimmed))) {
    return { kind: 'stack', subKind: 'lyp', formatLabel: 'KLayout (.lyp)' };
  }
  if (/<technology\b/i.test(trimmed) && /<dbu>/i.test(trimmed)) {
    return { kind: 'stack', subKind: 'lyt', formatLabel: 'KLayout Tech (.lyt)' };
  }

  // 7. Tech LEF (.tlef / .lef)
  if (
    /\.(tlef|lef)$/i.test(low) ||
    /\bLAYER\s+\S+[\s\S]{0,200}\bTYPE\s+(ROUTING|CUT|MASTERSLICE)\b/i.test(trimmed)
  ) {
    return { kind: 'rules', subKind: 'tlef', formatLabel: 'Tech LEF (.tlef)' };
  }

  // 8. S-Expression Tech File (.tf / techfile*)
  if (
    /\.tf$/i.test(low) ||
    /^techfile(?:[_.-][A-Za-z0-9_.-]+)?$/i.test(low) ||
    /\b(techLayers|streamLayers|techDisplays|layerRules|physicalRules|spacingRules|orderedSpacingRules)\s*\(/i.test(trimmed)
  ) {
    return { kind: 'stack', subKind: 'tf', formatLabel: 'Tech File (.tf)' };
  }

  // 9. Standard SVRF (split layer-map-only vs DRC rules deck!)
  if (isSvrfRuleContent(trimmed, fileName)) {
    const hasDrcOps = /\b(?:INT|INTERNAL|EXT|EXTERNAL|ENC|ENCLOSURE)\s+[A-Za-z_][A-Za-z0-9_]*\s*</i.test(trimmed);
    if (hasDrcOps) {
      return { kind: 'rules', subKind: 'svrf-drc', formatLabel: 'SVRF DRC Deck' };
    }
    return { kind: 'stack', subKind: 'svrf-layers', formatLabel: 'SVRF Layer Map (.cal)' };
  }

  // 10. S-Expr DRC Rule Deck (.rul)
  if (isRulDrcContent(trimmed, fileName)) {
    return { kind: 'rules', subKind: 'rul-drc', formatLabel: 'DRC Rule Deck (.rul)' };
  }

  // 11. Universal Stream Layer Map (.layermap / .map / stream.map_*)
  if (
    /\.(layermap|map)$/i.test(low) ||
    /^stream\.map(?:[_.-][A-Za-z0-9_.-]+)?$/i.test(low) ||
    (/^(?:[A-Za-z0-9_./-]+\s+[A-Za-z0-9_,./-]+\s+\d+\s+\d+\s*)$/m.test(trimmed) &&
      !/^\s*(tech|planes|types|drc|extract|cifoutput)\b/m.test(trimmed) &&
      !/\.model\s+/i.test(trimmed))
  ) {
    // Guard against non-stream model.map / lookup tables that lack valid layer-map 4-col rows
    const validRows = (trimmed.match(/^[A-Za-z0-9_./-]+\s+[A-Za-z0-9_,./-]+\s+\d+\s+\d+\s*$/gm) || []).length;
    if (validRows >= 3) {
      return { kind: 'stack', subKind: 'stream-map', formatLabel: 'Stream Map (.map)' };
    }
    return {
      kind: 'skip',
      category: 'unsupported',
      reasonEn: 'Not a 4-column GDS stream layer map',
      reasonTr: '4 sütunlu GDS katman haritası değil',
    };
  }

  // 12. Magic VLSI .tech
  if (
    /\.tech$/i.test(low) ||
    (/^\s*(planes|cifoutput|extract)\s*$/m.test(trimmed) && /^\s*tech\s*$/m.test(trimmed))
  ) {
    return { kind: 'rules', subKind: 'magic-tech', formatLabel: 'Magic (.tech)' };
  }

  // 13. SPICE / .scs Models
  const isAltSpiceExt = /\.eldo$/i.test(low) || /[/\\]eldo[/\\]/i.test(fileName);
  const isScsModel = /\.scs$/i.test(low) || isSpectreModelSyntax(trimmed, fileName);
  if (
    isScsModel ||
    /\.model\s+/i.test(trimmed) ||
    (/\.(lib|l|inc|spice|sp|prm|mod|mdl|eldo|pm3)$/i.test(low) &&
      /^\s*\.(lib|subckt|param|include|inc|model|option)/im.test(trimmed))
  ) {
    return {
      kind: 'spice',
      subKind: isScsModel ? 'scs-model' : isAltSpiceExt ? 'spice-alt' : 'spice-std',
      formatLabel: isScsModel ? 'Model Deck (.scs)' : isAltSpiceExt ? 'Alt SPICE Model' : 'SPICE Model Deck',
    };
  }

  return {
    kind: 'skip',
    category: 'unsupported',
    reasonEn: 'Unrecognized file format (not a layer map, DRC rule deck, or SPICE model)',
    reasonTr: 'Tanınmayan dosya biçimi (katman haritası, DRC kuralı veya SPICE modeli değil)',
  };
}

/** Scores metal-stack variants like 1P9M > 1P8M > 1P6M > 1P3M, preferring thicker top metal & OA techfiles. */
function scoreMetalStackVariant(fileName: string, contentLength: number): number {
  const low = fileName.toLowerCase();
  let score = 0;
  const mMatch = low.match(/1p(\d+)m|\b(\d+)m\b/);
  if (mMatch) {
    const mCnt = parseInt(mMatch[1] || mMatch[2], 10);
    if (Number.isFinite(mCnt)) score += mCnt * 100;
  }
  const kMatch = low.match(/(\d+)k\b/);
  if (kMatch) score += parseInt(kMatch[1], 10);
  if (/oa/i.test(low)) score += 15;
  if (/logo|slot|dummy|memory|fuse|boac|esd|pad|ant/i.test(low)) score -= 500;
  score += Math.min(20, Math.floor(contentLength / 10000));
  return score;
}

function inferNodeLambdaFromNames(namesJoined: string): { lambdaUm: number; defaultVdd: number } | null {
  if (/(?:^|[^0-9])28n|28nm|(?:_|core)28(?:\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.015, defaultVdd: 0.9 };
  if (/(?:^|[^0-9])40n|40nm|(?:_|core)40(?:\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.02, defaultVdd: 1.1 };
  if (/(?:^|[^0-9])55n|55nm|65n|65nm|(?:_|n|l|core)(?:55|65)(?:\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.035, defaultVdd: 1.2 };
  if (/(?:^|[^0-9])90n|90nm|(?:_|core)90(?:\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.05, defaultVdd: 1.2 };
  if (/(?:^|[^0-9])110n|110nm|(?:_|l|core)110(?:\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.055, defaultVdd: 1.2 };
  if (/(?:^|[^0-9])130n|130nm|0\.13|(?:_|core)130(?:\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.075, defaultVdd: 1.5 };
  if (/(?:^|[^0-9])0\.18|180n|180nm|180(?=\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.09, defaultVdd: 1.8 };
  if (/(?:^|[^0-9])0\.25|250n|250nm|250(?=\b|_|\.)/i.test(namesJoined)) return { lambdaUm: 0.125, defaultVdd: 2.5 };
  return null;
}

/**
 * Multi-file & Whole-Folder Pro PDK bundle importer:
 * Accepts individual files OR an entire dropped PDK folder (.tf, .drf, stream.map, SVRF .cal/.drc,
 * .rul, .tlef/.lef, .lyp/.lyt, .tech, SPICE/.scs). Automatically separates valid PDK files from
 * binaries/docs/encrypted files, resolves multi-stack variants (e.g. 1P6M over 1P3M) and
 * duplicate simulator model mirrors, and returns a full PdkBundleIntakeReport for max user guidance!
 */
export function parseTechFileBundleDetailed(
  files: Array<{ name: string; content: string }>,
  baseTech: TechFile,
  preSkipped: PdkIntakeSkippedEntry[] = []
): TechImportResult {
  const valid = files.filter((f) => f && f.name && typeof f.content === 'string');
  const skippedFiles: PdkIntakeSkippedEntry[] = [...preSkipped];

  if (valid.length === 0) {
    const emptyReport: PdkBundleIntakeReport = {
      ecosystem: 'generic-pdk',
      ecosystemLabelEn: 'No Compatible PDK Files Found',
      ecosystemLabelTr: 'Uyumlu PDK Dosyası Bulunamadı',
      totalInputFiles: preSkipped.length,
      usedFiles: [],
      skippedFiles,
      guidance: [
        {
          severity: 'warning',
          code: 'no_valid_files',
          msgEn: 'None of the dropped files were plain-text PDK files (.tf, .drf, stream.map, .lyp, .tlef, .cal/.drc, .rul, or SPICE .lib/.mdl/.l/.scs).',
          msgTr: 'Bırakılan dosyalar arasında düz metin PDK dosyası (.tf, .drf, stream.map, .lyp, .tlef, .cal/.drc, .rul veya SPICE .lib/.mdl/.l/.scs) bulunamadı.',
        },
      ],
      ready: {
        layers: Object.keys(baseTech.layers || {}).length > 26,
        colors: false,
        drc: baseTech.drcRuleSource === 'imported-pdk',
        spice: Boolean(baseTech.rawSpiceModels || baseTech.spiceDeckFiles?.length),
      },
    };
    return {
      tech: baseTech,
      format: 'pdk-bundle',
      matchedCoreCount: 0,
      addedDrawingCount: 0,
      addedAuxiliaryCount: 0,
      updatedRulesCount: 0,
      summaryEn: 'No readable PDK files selected.',
      summaryTr: 'Okunabilir PDK dosyası seçilmedi.',
      intakeReport: emptyReport,
    };
  }

  interface ClassifiedInput {
    name: string;
    content: string;
    cls: Exclude<BundleFileClass, { kind: 'skip' }>;
  }
  const drfFiles: ClassifiedInput[] = [];
  const rawStackFiles: ClassifiedInput[] = [];
  const rawRulesFiles: ClassifiedInput[] = [];
  const rawSpiceFiles: ClassifiedInput[] = [];

  for (const f of valid) {
    const cls = inspectBundleCandidateFile(f.name, f.content);
    if (cls.kind === 'skip') {
      skippedFiles.push({
        name: f.name,
        category: cls.category,
        reasonEn: cls.reasonEn,
        reasonTr: cls.reasonTr,
      });
    } else if (cls.kind === 'drf') {
      drfFiles.push({ ...f, cls });
    } else if (cls.kind === 'stack') {
      rawStackFiles.push({ ...f, cls });
    } else if (cls.kind === 'rules') {
      rawRulesFiles.push({ ...f, cls });
    } else {
      rawSpiceFiles.push({ ...f, cls });
    }
  }

  // Smart Variant Deduplication #1: when a dropped folder contains many metal-stack variants
  // (e.g. techfile_1P3M..techfile_1P6M or stream.map_1P3M..1P6M), keep the top-ranked stack per subKind!
  const stackFiles: ClassifiedInput[] = [];
  const stackBySubKind = new Map<string, ClassifiedInput[]>();
  for (const sf of rawStackFiles) {
    const sk = sf.cls.kind === 'stack' ? sf.cls.subKind : 'other';
    const arr = stackBySubKind.get(sk) || [];
    arr.push(sf);
    stackBySubKind.set(sk, arr);
  }
  // Ensure deterministic order: tf first, then stream-map, then lyp/lyt/json, then svrf-layers
  for (const sk of ['tf', 'stream-map', 'lyp', 'lyt', 'json', 'svrf-layers']) {
    const list = stackBySubKind.get(sk);
    if (!list || list.length === 0) continue;
    if (list.length === 1) {
      stackFiles.push(list[0]);
      continue;
    }
    const sorted = [...list].sort(
      (a, b) => scoreMetalStackVariant(b.name, b.content.length) - scoreMetalStackVariant(a.name, a.content.length)
    );
    // Keep the top-ranked variant; keep a second .tf ONLY if it's a pure rules-only companion (like generic180_rules.tf)
    stackFiles.push(sorted[0]);
    for (let i = 1; i < sorted.length; i++) {
      const cand = sorted[i];
      const isPureRulesCompanion =
        sk === 'tf' &&
        !/streamLayers\s*\(/i.test(cand.content) &&
        /\b(physicalRules|spacingRules|orderedSpacingRules)\s*\(/i.test(cand.content);
      if (isPureRulesCompanion) {
        stackFiles.push(cand);
      } else {
        const winLeaf = sorted[0].name.split(/[/\\]/).pop() || sorted[0].name;
        skippedFiles.push({
          name: cand.name,
          category: 'alternate-variant',
          reasonEn: `Alternate stack variant (auto-selected "${winLeaf}")`,
          reasonTr: `Alternatif metal katman varyantı ("${winLeaf}" otomatik seçildi)`,
        });
      }
    }
  }

  // Smart Variant Deduplication #2: multiple SVRF / .rul DRC decks in a dropped folder
  const rulesFiles: ClassifiedInput[] = [];
  const rulesBySubKind = new Map<string, ClassifiedInput[]>();
  for (const rf of rawRulesFiles) {
    const sk = rf.cls.kind === 'rules' ? rf.cls.subKind : 'other';
    const arr = rulesBySubKind.get(sk) || [];
    arr.push(rf);
    rulesBySubKind.set(sk, arr);
  }
  for (const [sk, list] of rulesBySubKind.entries()) {
    if (list.length <= 1 || sk === 'tlef' || sk === 'magic-tech') {
      rulesFiles.push(...list);
      continue;
    }
    const sorted = [...list].sort(
      (a, b) => scoreMetalStackVariant(b.name, b.content.length) - scoreMetalStackVariant(a.name, a.content.length)
    );
    rulesFiles.push(sorted[0]);
    const winLeaf = sorted[0].name.split(/[/\\]/).pop() || sorted[0].name;
    for (let i = 1; i < sorted.length; i++) {
      skippedFiles.push({
        name: sorted[i].name,
        category: 'alternate-variant',
        reasonEn: `Alternate/auxiliary DRC deck (auto-selected "${winLeaf}")`,
        reasonTr: `Alternatif/yardımcı DRC dosyası ("${winLeaf}" otomatik seçildi)`,
      });
    }
  }

  // Smart Variant Deduplication #3: when a dropped PDK folder includes BOTH native SPICE (.lib/.mdl/.l)
  // and mirror .scs / alternate model folders, prefer native SPICE (fastest in ngspice) and explain cleanly!
  let spiceFiles: ClassifiedInput[] = rawSpiceFiles;
  const stdSpiceSet = rawSpiceFiles.filter((f) => f.cls.kind === 'spice' && f.cls.subKind === 'spice-std');
  const scsSet = rawSpiceFiles.filter((f) => f.cls.kind === 'spice' && f.cls.subKind === 'scs-model');
  const altSpiceSet = rawSpiceFiles.filter((f) => f.cls.kind === 'spice' && f.cls.subKind === 'spice-alt');
  if (stdSpiceSet.length > 0 && (scsSet.length > 0 || altSpiceSet.length > 0)) {
    const stdHasMos = stdSpiceSet.some((f) => /\.model\s+\S+\s+(?:nmos|pmos)\b/i.test(f.content));
    if (stdHasMos) {
      spiceFiles = stdSpiceSet;
      for (const alt of [...scsSet, ...altSpiceSet]) {
        skippedFiles.push({
          name: alt.name,
          category: 'alternate-variant',
          reasonEn: `${alt.cls.formatLabel} mirror skipped (native SPICE models already selected)`,
          reasonTr: `${alt.cls.formatLabel} kopyası atlandı (yerel SPICE modelleri zaten seçildi)`,
        });
      }
    }
  } else if (scsSet.length > 0 && altSpiceSet.length > 0) {
    spiceFiles = scsSet;
    for (const alt of altSpiceSet) {
      skippedFiles.push({
        name: alt.name,
        category: 'alternate-variant',
        reasonEn: 'Alternate SPICE mirror skipped (.scs models already selected)',
        reasonTr: 'Alternatif SPICE kopyası atlandı (.scs modelleri zaten seçildi)',
      });
    }
  }

  const usedFiles: PdkIntakeFileEntry[] = [];

  // Pre-parse any bundled display.drf color/stipple packets (deduplicating identical mirror copies)
  let mergedDrf: ParsedDisplayDrf | undefined;
  const seenDrfSigs = new Set<string>();
  for (const df of drfFiles) {
    const sig = `${df.content.length}:${df.content.slice(0, 256)}:${df.content.slice(-256)}`;
    if (seenDrfSigs.has(sig)) {
      skippedFiles.push({
        name: df.name,
        category: 'alternate-variant',
        reasonEn: 'Duplicate display.drf copy (already loaded)',
        reasonTr: 'Yinelenen display.drf kopyası (zaten yüklendi)',
      });
      continue;
    }
    seenDrfSigs.add(sig);
    const parsed = parseDisplayDrf(df.content);
    if (!mergedDrf) {
      mergedDrf = parsed;
    } else {
      mergedDrf = {
        colors: { ...mergedDrf.colors, ...parsed.colors },
        packets: { ...mergedDrf.packets, ...parsed.packets },
      };
    }
    usedFiles.push({
      name: df.name,
      role: 'drf',
      formatLabel: df.cls.formatLabel,
      detailEn: `${Object.keys(parsed.packets).length} packets · ${Object.keys(parsed.colors).length} palette colors`,
      detailTr: `${Object.keys(parsed.packets).length} stil paketi · ${Object.keys(parsed.colors).length} renk`,
    });
  }

  let curTech = normalizeTechFile(JSON.parse(JSON.stringify(baseTech)) as TechFile);
  let matchedCoreCount = 0;
  let addedDrawingCount = 0;
  let addedAuxiliaryCount = 0;
  let updatedRulesCount = 0;
  let hasAppliedStack = false;
  let singleFormat: TechImportResult['format'] = 'pdk-bundle';

  // Infer node lambda early from filenames when starting from a built-in preset so DRC µm→λ conversion is exact!
  const allSelectedNames = [...stackFiles, ...rulesFiles, ...spiceFiles].map((f) => f.name).join(' ');
  const inferredNode = !baseTech.isCustom ? inferNodeLambdaFromNames(allSelectedNames) : null;
  if (inferredNode && stackFiles.length + rulesFiles.length > 0) {
    curTech.lambdaUm = inferredNode.lambdaUm;
    curTech.defaultVdd = inferredNode.defaultVdd;
  }

  // 1. Apply layer stack / GDS map / .tf / SVRF layer files first (injecting mergedDrf colors directly into .tf!)
  for (const sf of stackFiles) {
    const trimmed = sf.content.trim();
    const sk = sf.cls.kind === 'stack' ? sf.cls.subKind : 'stream-map';
    const res =
      sk === 'tf'
        ? parseSexpTechFile(trimmed, curTech, sf.name, hasAppliedStack, mergedDrf)
        : sk === 'stream-map'
        ? parseStreamLayerMap(sf.content, curTech, sf.name, hasAppliedStack)
        : sk === 'svrf-layers'
        ? parseSvrfRuleDeck(trimmed, curTech, sf.name, hasAppliedStack)
        : parseTechFileDetailed(sf.content, curTech, sf.name);
    curTech = res.tech;
    singleFormat = res.format;
    matchedCoreCount += res.matchedCoreCount;
    addedDrawingCount += res.addedDrawingCount;
    addedAuxiliaryCount += res.addedAuxiliaryCount;
    updatedRulesCount += res.updatedRulesCount;
    hasAppliedStack = true;
    usedFiles.push({
      name: sf.name,
      role: 'stack',
      formatLabel: sf.cls.formatLabel,
      detailEn: `${res.matchedCoreCount} core + ${res.addedDrawingCount + res.addedAuxiliaryCount} extra layers`,
      detailTr: `${res.matchedCoreCount} temel + ${res.addedDrawingCount + res.addedAuxiliaryCount} ek katman`,
    });
  }

  // Re-run unified active/implant, text-layer, & maxMetalLayers finalization across merged stack files
  if (hasAppliedStack) {
    const matchedIds = new Set<string>();
    for (const lid of Object.keys(curTech.layers)) {
      if (BUILTIN_LAYER_SET.has(lid) && typeof curTech.layers[lid]?.gdsLayer === 'number') {
        matchedIds.add(lid);
      }
    }
    finalizeImportedFoundryStack(curTech, matchedIds, false);
    if (!baseTech.isCustom && inferredNode && !stackFiles.some((sf) => /\(\s*"?lambda"?\s+[0-9.]+/i.test(sf.content))) {
      curTech.lambdaUm = inferredNode.lambdaUm;
      curTech.defaultVdd = inferredNode.defaultVdd;
    }
  }

  // 1B. If display.drf was included alongside layermap/.lyp (or standalone), apply colors now!
  if (mergedDrf) {
    const drfRes = applyDisplayDrfToTech(mergedDrf, curTech, drfFiles[0].name);
    curTech = drfRes.tech;
    if (usedFiles.length === 1) singleFormat = 'display-drf';
    updatedRulesCount += drfRes.updatedRulesCount;
  }

  // 2. Merge physical rule / SVRF / .rul / LEF / Magic .tech files on top of the stack
  for (const rf of rulesFiles) {
    const sk = rf.cls.kind === 'rules' ? rf.cls.subKind : 'tlef';
    const res =
      sk === 'svrf-drc'
        ? parseSvrfRuleDeck(rf.content, curTech, rf.name, hasAppliedStack)
        : sk === 'rul-drc'
        ? parseRulDrcDeck(rf.content, curTech, rf.name)
        : parseTechFileDetailed(rf.content, curTech, rf.name);
    curTech = res.tech;
    if (usedFiles.length === 0) singleFormat = res.format;
    matchedCoreCount = Math.max(matchedCoreCount, res.matchedCoreCount);
    addedDrawingCount += res.addedDrawingCount;
    updatedRulesCount += res.updatedRulesCount;
    usedFiles.push({
      name: rf.name,
      role: 'drc',
      formatLabel: rf.cls.formatLabel,
      detailEn: `${res.updatedRulesCount} physical rule(s) applied`,
      detailTr: `${res.updatedRulesCount} fiziksel kural uygulandı`,
    });
  }

  // 3. Bundle all SPICE / .scs model files together so cross-file .lib / .include resolves in MEMFS
  if (spiceFiles.length > 0) {
    const sortedSpice = [...spiceFiles].sort((a, b) => {
      const score = (c: string) =>
        (/^\s*\.lib\s+\S+\s*$/im.test(c) || /^\s*section\s+\S+/im.test(c) ? 2 : 0) +
        (/^\s*\.(?:lib|include|inc)\s+['"]?\S+['"]?/im.test(c) || /^\s*include\s+/im.test(c) ? 3 : 0);
      return score(b.content) - score(a.content);
    });
    if (stackFiles.length > 0 && curTech.isCustom) {
      curTech.spiceDeckFiles = [];
    }
    for (const mf of sortedSpice) {
      const res = parseTechFileDetailed(mf.content, curTech, mf.name);
      curTech = res.tech;
      if (usedFiles.length === 0) singleFormat = res.format;
      updatedRulesCount += res.updatedRulesCount;
      usedFiles.push({
        name: mf.name,
        role: 'spice',
        formatLabel: mf.cls.formatLabel,
        detailEn:
          mf.cls.kind === 'spice' && mf.cls.subKind === 'scs-model'
            ? '.scs → ngspice transpiled'
            : 'Mounted in ngspice deck',
        detailTr:
          mf.cls.kind === 'spice' && mf.cls.subKind === 'scs-model'
            ? '.scs → ngspice dönüştürüldü'
            : 'ngspice paketine eklendi',
      });
    }
    const report = inspectUserPdkDeck(curTech);
    if (!baseTech.isCustom && stackFiles.length === 0) {
      const lminHint = report.nmosModels[0]?.minLUm ?? report.pmosModels[0]?.minLUm;
      const allNames = spiceFiles.map((s) => s.name).join(' ');
      if (/65nm|065|_65\b|l65/i.test(allNames) || (lminHint !== undefined && lminHint <= 0.075)) {
        curTech.lambdaUm = 0.035;
        curTech.defaultVdd = 1.2;
        curTech.processNode = `65 nm CMOS (${curTech.prmFileName})`;
      } else if (/90nm|090|_90\b/i.test(allNames) || (lminHint !== undefined && lminHint <= 0.105)) {
        curTech.lambdaUm = 0.05;
        curTech.defaultVdd = 1.2;
        curTech.processNode = `90 nm CMOS (${curTech.prmFileName})`;
      } else if (/130nm|013|_130\b/i.test(allNames) || (lminHint !== undefined && lminHint <= 0.155)) {
        curTech.lambdaUm = 0.075;
        curTech.defaultVdd = 1.5;
        curTech.processNode = `130 nm CMOS (${curTech.prmFileName})`;
      } else if (/180|0\.18|018/i.test(allNames) || (lminHint !== undefined && lminHint <= 0.21)) {
        curTech.lambdaUm = 0.09;
        curTech.defaultVdd = 1.8;
        curTech.processNode = `180 nm CMOS (${curTech.prmFileName})`;
      } else if (/250|0\.25|025/i.test(allNames) || (lminHint !== undefined && lminHint <= 0.29)) {
        curTech.lambdaUm = 0.125;
        curTech.defaultVdd = 2.5;
        curTech.processNode = `250 nm CMOS (${curTech.prmFileName})`;
      }
      if (curTech.spiceDeckFiles && curTech.spiceDeckFiles.length > 1) {
        curTech.name = `${curTech.prmFileName} (+${curTech.spiceDeckFiles.length - 1} files · ${curTech.lambdaUm}µm λ)`;
      }
    }
    curTech = applySelectedPdkModelToTech(curTech, {
      cornerSection: report.recommendedCorner || curTech.selectedSpiceCornerSection,
      nmosModel: report.recommendedNmos || curTech.selectedNmosModel,
      pmosModel: report.recommendedPmos || curTech.selectedPmosModel,
    });
  }

  // 4. Detect PDK Format Family & Build Actionable Intake Guidance Report (100% vendor-neutral)
  const hasTf = stackFiles.some((f) => f.cls.kind === 'stack' && f.cls.subKind === 'tf');
  const hasDrf = drfFiles.length > 0;
  const hasStreamMap = stackFiles.some((f) => f.cls.kind === 'stack' && f.cls.subKind === 'stream-map');
  const hasSvrf =
    rulesFiles.some((f) => f.cls.kind === 'rules' && f.cls.subKind === 'svrf-drc') ||
    stackFiles.some((f) => f.cls.kind === 'stack' && f.cls.subKind === 'svrf-layers');
  const hasRul = rulesFiles.some((f) => f.cls.kind === 'rules' && f.cls.subKind === 'rul-drc');
  const hasKlayout = stackFiles.some((f) => f.cls.kind === 'stack' && (f.cls.subKind === 'lyp' || f.cls.subKind === 'lyt'));
  const hasLef = rulesFiles.some((f) => f.cls.kind === 'rules' && f.cls.subKind === 'tlef');
  const hasMagic = rulesFiles.some((f) => f.cls.kind === 'rules' && f.cls.subKind === 'magic-tech');

  let ecosystem: PdkEcosystemId = 'generic-pdk';
  let ecosystemLabelEn = 'Custom Foundry PDK';
  let ecosystemLabelTr = 'Özel Foundry PDK';
  if ((hasTf || hasDrf) && hasSvrf) {
    ecosystem = 'oa-techfile';
    ecosystemLabelEn = 'Techfile PDK + SVRF Rules (.tf / .drf / .cal)';
    ecosystemLabelTr = 'Techfile PDK + SVRF Kuralları (.tf / .drf / .cal)';
  } else if (hasTf || hasDrf || (hasStreamMap && !hasSvrf && !hasKlayout)) {
    ecosystem = 'oa-techfile';
    ecosystemLabelEn = 'Standard Techfile PDK (.tf / .drf / stream.map)';
    ecosystemLabelTr = 'Standart Techfile PDK (.tf / .drf / stream.map)';
  } else if (hasSvrf) {
    ecosystem = 'svrf-rules';
    ecosystemLabelEn = 'SVRF Rule & Layer Deck (.cal / .drc)';
    ecosystemLabelTr = 'SVRF Kural & Katman Paketi (.cal / .drc)';
  } else if (hasRul) {
    ecosystem = 'rul-rules';
    ecosystemLabelEn = 'DRC Rule Deck (.rul)';
    ecosystemLabelTr = 'DRC Kural Paketi (.rul)';
  } else if (hasKlayout) {
    ecosystem = 'klayout';
    ecosystemLabelEn = 'KLayout Open-PDK (.lyp / .lyt)';
    ecosystemLabelTr = 'KLayout Açık-PDK (.lyp / .lyt)';
  } else if (hasLef) {
    ecosystem = 'tech-lef';
    ecosystemLabelEn = 'Standard Tech LEF (.tlef / .lef)';
    ecosystemLabelTr = 'Standart Tech LEF (.tlef / .lef)';
  } else if (hasMagic) {
    ecosystem = 'magic';
    ecosystemLabelEn = 'Magic VLSI Technology (.tech)';
    ecosystemLabelTr = 'Magic VLSI Teknoloji (.tech)';
  } else if (spiceFiles.length > 0) {
    ecosystem = 'spice-models';
    ecosystemLabelEn = 'SPICE / .scs Model Library';
    ecosystemLabelTr = 'SPICE / .scs Model Kütüphanesi';
  }

  const report = inspectUserPdkDeck(curTech);
  const ready = {
    layers: hasAppliedStack || Object.keys(curTech.layers || {}).length > 26,
    colors: hasDrf || hasKlayout,
    drc: curTech.drcRuleSource === 'imported-pdk',
    spice: Boolean(curTech.rawSpiceModels || (curTech.spiceDeckFiles?.length ?? 0) > 0),
  };

  const guidance: PdkIntakeGuidanceItem[] = [];
  if (!ready.layers) {
    guidance.push({
      severity: 'warning',
      code: 'missing_layers',
      msgEn: 'No GDS layer map found yet — drop .tf, stream.map, .lyp, or .cal if you will import a .gds chip.',
      msgTr: 'Henüz GDS katman haritası yok — bir .gds çip dosyası açacaksanız .tf, stream.map, .lyp veya .cal dosyasını da bırakın.',
    });
  }
  if (!ready.spice) {
    guidance.push({
      severity: 'info',
      code: 'missing_spice',
      msgEn: 'No SPICE / .scs model files included — calibrated built-in BSIM4 will be used until you add .lib/.mdl, .l, or .scs.',
      msgTr: 'SPICE / .scs model dosyası seçilmedi — .lib/.mdl, .l veya .scs ekleyene kadar yerleşik kalibre BSIM4 kullanılacak.',
    });
  }
  if (ready.layers && !ready.drc) {
    guidance.push({
      severity: 'info',
      code: 'generic_drc',
      msgEn: 'No DRC rule file found (.tf/.map defines layers only) — quantization-safe generic λ DRC rules are active. Drop a .drc/.cal, .rul, or .tlef for exact rules.',
      msgTr: 'DRC kural dosyası bulunamadı (.tf/.map yalnızca katmanları tanımlar) — güvenli genel λ DRC kuralları aktif. Kesin kurallar için .drc/.cal, .rul veya .tlef bırakabilirsiniz.',
    });
  }
  if (report.missingIncludes.length > 0) {
    guidance.push({
      severity: 'warning',
      code: 'missing_includes',
      msgEn: `SPICE deck references missing include file(s): ${report.missingIncludes.slice(0, 4).join(', ')} — drop them here so ngspice can resolve them.`,
      msgTr: `SPICE paketi eksik include dosyası istiyor: ${report.missingIncludes.slice(0, 4).join(', ')} — ngspice'ın bulabilmesi için bu dosyaları da bırakın.`,
    });
  }
  const encryptedCount = skippedFiles.filter((s) => s.category === 'encrypted').length;
  if (encryptedCount > 0) {
    guidance.push({
      severity: 'warning',
      code: 'encrypted_skipped',
      msgEn: `Skipped ${encryptedCount} encrypted file(s) — only plain-text SPICE / .scs decks can run in browser ngspice.`,
      msgTr: `${encryptedCount} şifrelenmiş dosya atlandı — tarayıcı ngspice simülatörü yalnızca düz metin SPICE / .scs modellerini çalıştırabilir.`,
    });
  }

  const intakeReport: PdkBundleIntakeReport = {
    ecosystem,
    ecosystemLabelEn,
    ecosystemLabelTr,
    totalInputFiles: valid.length + preSkipped.length,
    usedFiles,
    skippedFiles,
    guidance,
    ready,
  };

  const partsEn: string[] = [];
  const partsTr: string[] = [];
  if (stackFiles.length + rulesFiles.length + drfFiles.length > 0) {
    partsEn.push(
      `${stackFiles.length + rulesFiles.length + drfFiles.length} tech/layer/DRC file(s) (${matchedCoreCount} core, ${updatedRulesCount} rules)`
    );
    partsTr.push(
      `${stackFiles.length + rulesFiles.length + drfFiles.length} teknoloji/katman/DRC dosyası (${matchedCoreCount} temel, ${updatedRulesCount} kural)`
    );
  }
  if (spiceFiles.length > 0) {
    partsEn.push(
      `${spiceFiles.length} model file(s): ${report.nmosModels.length} NMOS, ${report.pmosModels.length} PMOS${report.cornerSections.length > 0 ? `, ${report.cornerSections.length} corners` : ''}`
    );
    partsTr.push(
      `${spiceFiles.length} model dosyası: ${report.nmosModels.length} NMOS, ${report.pmosModels.length} PMOS${report.cornerSections.length > 0 ? `, ${report.cornerSections.length} köşe` : ''}`
    );
  }
  if (skippedFiles.length > 0) {
    partsEn.push(`${skippedFiles.length} auto-skipped`);
    partsTr.push(`${skippedFiles.length} otomatik atlandı`);
  }
  if (report.missingIncludes.length > 0) {
    partsEn.push(`missing include: ${report.missingIncludes.slice(0, 3).join(', ')}`);
    partsTr.push(`eksik include: ${report.missingIncludes.slice(0, 3).join(', ')}`);
  }

  const finalFormat: TechImportResult['format'] =
    usedFiles.length === 1 && preSkipped.length === 0 && skippedFiles.length === 0
      ? singleFormat
      : 'pdk-bundle';

  return {
    tech: curTech,
    format: finalFormat,
    matchedCoreCount,
    addedDrawingCount,
    addedAuxiliaryCount,
    updatedRulesCount,
    summaryEn:
      usedFiles.length > 0
        ? `${ecosystemLabelEn}: used ${usedFiles.length} file(s)${partsEn.length > 0 ? ` — ${partsEn.join(' · ')}` : ''}.`
        : 'No compatible PDK files found in selection.',
    summaryTr:
      usedFiles.length > 0
        ? `${ecosystemLabelTr}: ${usedFiles.length} dosya kullanıldı${partsTr.length > 0 ? ` — ${partsTr.join(' · ')}` : ''}.`
        : 'Seçilen dosyalar arasında uyumlu PDK dosyası bulunamadı.',
    intakeReport,
  };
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
