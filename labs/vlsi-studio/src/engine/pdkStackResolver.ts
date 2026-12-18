/**
 * ============================================================================
 * UNIVERSAL PDK-AWARE PHYSICAL STACK RESOLVER
 * ============================================================================
 * Single source of truth mapping ANY built-in or user-imported Open-PDK layer
 * (Sky130A, GF180MCU, IHP SG13G2, FreePDK45, ASAP7, KLayout .lyp, Tech LEF,
 * Magic .tech — including 400+ custom layers, Metal7–Metal12, TopMetal1/2,
 * Local Interconnect li1, Deep N-Well, HV Thick Oxide, SalBlock, MIM Cap,
 * RF Inductors & Passivation) to its true physical vertical stack order,
 * 3D elevation, fabrication process stage, optical appearance & FIB-SEM profile.
 * ============================================================================
 */

import { LayerId, LayoutBox, TechFile, TechLayerDef, TechLayerRole } from '../types/vlsi';
import { getLayerDefSafe } from '../data/defaultTech';

export type PhysicalDomain = 'feol' | 'beol' | 'packaging' | 'marker';

export type FabStageGroup =
  | 'deep_well'
  | 'well'
  | 'active'
  | 'hv_oxide'
  | 'poly'
  | 'res_salblock'
  | 'contact'
  | 'local_interconnect'
  | 'metal_tier'
  | 'mim_cap'
  | 'inductor'
  | 'passivation'
  | 'custom_feol'
  | 'custom_beol'
  | 'non_physical';

export type SemMaterialKind =
  | 'deep_well'
  | 'well'
  | 'ndiff'
  | 'pdiff'
  | 'hv_oxide'
  | 'poly'
  | 'salblock'
  | 'tungsten_plug'
  | 'metal'
  | 'mim_dielectric'
  | 'passivation'
  | 'custom'
  | 'none';

export interface ResolvedPhysicalLayer {
  id: LayerId;
  def: TechLayerDef;
  /** Real PDK display name (e.g. "met1", "TopMetal2", "capm", "Poly") */
  pdkLabel: string;
  /** GDS stream/datatype tag if known (e.g. "68/20") */
  gdsTag: string;
  role: TechLayerRole;
  domain: PhysicalDomain;
  stageGroup: FabStageGroup;
  /** 1..12 for metals (0.5 for li1/local interconnect), 0 if not a metal */
  metalLevel: number;
  /** 0 for contact/licon/mcon, 1..11 for via1..via11 (connects metal k -> k+1), -1 if not a via */
  viaLevel: number;
  /** True if this layer represents a vertical inter-layer Contact/Via plug */
  isViaOrContact: boolean;
  /** True if this layer is a physical fabricated silicon/dielectric/metal layer (false for prbndry/auxiliary) */
  isPhysical: boolean;
  /** Continuous bottom-up painter/fabrication sort key */
  stackOrder: number;
  /** Continuous 3D world-space elevation band (compatible with Silicon Explorer 3D) */
  worldY1: number;
  worldY2: number;
  /** RGB [0..1] color derived from active PDK palette */
  rgb01: [number, number, number];
  /** 2.5D Isometric top/left/right shading hex colors */
  isoTop: string;
  isoLeft: string;
  isoRight: string;
  /** Brightfield metallurgical optical microscope rendering traits */
  opticalMetallic: boolean;
  opticalRecessed: boolean;
  opticalFill: string;
  opticalBevelLight: string;
  opticalBevelDark: string;
  /** FIB-SEM electron micrograph material class */
  semMaterial: SemMaterialKind;
}

export function hexToRgb255(hex: string): [number, number, number] {
  const clean = (hex || '#38bdf8').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 56,
      parseInt(clean[1] + clean[1], 16) || 189,
      parseInt(clean[2] + clean[2], 16) || 248,
    ];
  }
  if (clean.length !== 6) return [56, 189, 248];
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [56, 189, 248];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  );
}

function scaleHex(hex: string, mul: number, add = 0): string {
  const [r, g, b] = hexToRgb255(hex);
  return rgbToHex(r * mul + add, g * mul + add, b * mul + add);
}

/** Realistic brightfield metal tint progression across M1..M12 / TopMetal */
function metalBrightfieldPalette(level: number): { fill: string; light: string; dark: string } {
  if (level <= 1) return { fill: '#b8c8d8', light: '#f2f7fc', dark: '#526274' };
  if (level === 2) return { fill: '#ccbda4', light: '#fbf2e0', dark: '#6b5b44' };
  if (level === 3) return { fill: '#b6c9c2', light: '#ebf9f4', dark: '#4f655e' };
  if (level === 4) return { fill: '#d6bc8e', light: '#fff3d6', dark: '#735c35' };
  if (level === 5) return { fill: '#c4b8d6', light: '#f4ecff', dark: '#5f5275' };
  // Thick upper global / RF top metals (M6..M12, TopMetal1/2) -> warm copper-gold metallic luster
  return { fill: '#dfb882', light: '#fff1d0', dark: '#7c5628' };
}

/**
 * Resolves ANY layer in ANY PDK (built-in or custom imported) to its exact
 * physical stack metadata, vertical elevation, optical & SEM material profile.
 */
export function resolvePhysicalLayer(layerId: LayerId, tech: TechFile): ResolvedPhysicalLayer {
  const def = getLayerDefSafe(tech, layerId);
  const idLow = String(layerId).toLowerCase();
  const nameLow = `${idLow} ${(def.pdkLayerName || '').toLowerCase()} ${(def.enName || '').toLowerCase()}`;
  const maxMetal = Math.max(3, tech.maxMetalLayers ?? 6);
  const gdsTag =
    def.gdsLayer !== undefined ? `${def.gdsLayer}/${def.gdsDatatype ?? 0}` : '';
  const pdkLabel = def.pdkLayerName || def.enName || String(layerId);

  const [r255, g255, b255] = hexToRgb255(def.color);
  const rgb01: [number, number, number] = [r255 / 255, g255 / 255, b255 / 255];

  // 0. Non-physical boundary / auxiliary annotation layers (never extruded as solid silicon!)
  const isInductorZone = idLow === 'ind_mk' || /\b(ind_mk|inductor|areaid\.rf)\b/.test(nameLow);
  if (
    !isInductorZone &&
    (idLow === 'prbndry' ||
      def.role === 'boundary' ||
      def.role === 'auxiliary' ||
      def.isAuxiliary)
  ) {
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: def.role ?? 'auxiliary',
      domain: 'marker',
      stageGroup: 'non_physical',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: false,
      stackOrder: -100,
      worldY1: 0,
      worldY2: 0.02,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.78),
      isoRight: scaleHex(def.color, 0.6),
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: `rgba(${r255}, ${g255}, ${b255}, 0.18)`,
      opticalBevelLight: scaleHex(def.color, 1.15, 20),
      opticalBevelDark: scaleHex(def.color, 0.55),
      semMaterial: 'none',
    };
  }

  // 1. Deep N-Well / Buried Triple-Well
  if (idLow === 'dnwell' || /deep.*well|dnw|iso.*well/.test(nameLow)) {
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'well',
      domain: 'feol',
      stageGroup: 'deep_well',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 1,
      worldY1: -0.46,
      worldY2: -0.04,
      rgb01,
      isoTop: 'rgba(13, 148, 136, 0.45)',
      isoLeft: '#0f766e',
      isoRight: '#115e59',
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: 'rgba(28, 78, 86, 0.36)',
      opticalBevelLight: 'rgba(105, 195, 205, 0.25)',
      opticalBevelDark: 'rgba(8, 28, 36, 0.40)',
      semMaterial: 'deep_well',
    };
  }

  // 2. N-Well / P-Well
  if (idLow === 'nwell' || idLow === 'pwell' || def.role === 'well' || /\b[np]well\b/.test(nameLow)) {
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'well',
      domain: 'feol',
      stageGroup: 'well',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 2,
      worldY1: -0.22,
      worldY2: 0.04,
      rgb01,
      isoTop: `rgba(${r255}, ${g255}, ${b255}, 0.42)`,
      isoLeft: scaleHex(def.color, 0.72),
      isoRight: scaleHex(def.color, 0.55),
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: 'rgba(42, 102, 84, 0.42)',
      opticalBevelLight: 'rgba(130, 224, 188, 0.32)',
      opticalBevelDark: 'rgba(12, 42, 34, 0.48)',
      semMaterial: 'well',
    };
  }

  // 3. Active Diffusions & Well Taps (ndiff, pdiff, ntap, ptap, active, od)
  if (
    idLow === 'ndiff' ||
    idLow === 'pdiff' ||
    idLow === 'ntap' ||
    idLow === 'ptap' ||
    def.role === 'diff' ||
    def.role === 'tap' ||
    /\b(ndiff|pdiff|active|diff|ntap|ptap|nactive|pactive)\b/.test(nameLow)
  ) {
    const isP = idLow.startsWith('p') || /\bpdiff|ptap|pactive|p\+/.test(nameLow);
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: def.role === 'tap' ? 'tap' : 'diff',
      domain: 'feol',
      stageGroup: 'active',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: isP ? 4 : 3,
      worldY1: 0.02,
      worldY2: 0.48,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.80),
      isoRight: scaleHex(def.color, 0.62),
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: isP ? 'rgba(148, 102, 58, 0.80)' : 'rgba(66, 138, 92, 0.78)',
      opticalBevelLight: isP ? 'rgba(244, 196, 132, 0.58)' : 'rgba(168, 240, 185, 0.58)',
      opticalBevelDark: isP ? 'rgba(58, 32, 14, 0.78)' : 'rgba(18, 52, 32, 0.75)',
      semMaterial: isP ? 'pdiff' : 'ndiff',
    };
  }

  // 4. High-Voltage / Dual-Gate Thick Oxide Mask (hv_ox, thickox, hvi, dualgate)
  if (idLow === 'hv_ox' || /hv_ox|thick.?ox|dualgate|hvi|gate.?ox|tg_ox/.test(nameLow)) {
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'implant',
      domain: 'feol',
      stageGroup: 'hv_oxide',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 5,
      worldY1: 0.46,
      worldY2: 0.64,
      rgb01,
      isoTop: `rgba(${r255}, ${g255}, ${b255}, 0.52)`,
      isoLeft: scaleHex(def.color, 0.78),
      isoRight: scaleHex(def.color, 0.62),
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: 'rgba(120, 196, 232, 0.34)',
      opticalBevelLight: 'rgba(204, 240, 255, 0.55)',
      opticalBevelDark: 'rgba(24, 72, 108, 0.55)',
      semMaterial: 'hv_oxide',
    };
  }

  // 5. Polysilicon Gate (poly, poly1, poly2, gatpoly)
  if (
    idLow === 'poly' ||
    idLow === 'poly2' ||
    def.role === 'poly' ||
    /\b(poly|poly1|poly2|gatpoly|polysilicon)\b/.test(nameLow)
  ) {
    const isPoly2 = idLow.includes('2') || nameLow.includes('poly2');
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'poly',
      domain: 'feol',
      stageGroup: 'poly',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: isPoly2 ? 7 : 6,
      worldY1: isPoly2 ? 1.20 : 0.54,
      worldY2: isPoly2 ? 1.68 : 1.18,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.80),
      isoRight: scaleHex(def.color, 0.58),
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: isPoly2 ? 'rgba(196, 86, 128, 0.85)' : 'rgba(162, 62, 92, 0.88)',
      opticalBevelLight: 'rgba(248, 148, 178, 0.65)',
      opticalBevelDark: 'rgba(64, 16, 34, 0.85)',
      semMaterial: 'poly',
    };
  }

  // 6. Salicide Block / High-R & XHigh-R Poly Resistor Masks (res_high, res_xhigh, salblock, rpm, urpm)
  if (
    idLow === 'res_high' ||
    idLow === 'res_xhigh' ||
    def.role === 'res_marker' ||
    /salblock|res_high|res_xhigh|polyres|hrpoly|rpm|urpm|sab|rpo|sblk/.test(nameLow)
  ) {
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'res_marker',
      domain: 'feol',
      stageGroup: 'res_salblock',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 8,
      worldY1: 1.20,
      worldY2: 1.44,
      rgb01,
      isoTop: `rgba(${r255}, ${g255}, ${b255}, 0.72)`,
      isoLeft: scaleHex(def.color, 0.78),
      isoRight: scaleHex(def.color, 0.60),
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: `rgba(${r255}, ${g255}, ${b255}, 0.42)`,
      opticalBevelLight: scaleHex(def.color, 1.2, 20),
      opticalBevelDark: scaleHex(def.color, 0.55),
      semMaterial: 'salblock',
    };
  }

  // 7. Passivation / Bond Pad Opening (passiv, pad, glass, overglass)
  if (
    idLow === 'passiv' ||
    def.role === 'passivation' ||
    /\b(passiv|passivation|glass|overglass|padopen|pad_open)\b/.test(nameLow)
  ) {
    const topM = maxMetal;
    const topY = 2.42 + (topM - 1) * 2.10 + 1.15;
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'passivation',
      domain: 'packaging',
      stageGroup: 'passivation',
      metalLevel: 0,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 900,
      worldY1: topY,
      worldY2: topY + 0.42,
      rgb01,
      isoTop: `rgba(${r255}, ${g255}, ${b255}, 0.36)`,
      isoLeft: scaleHex(def.color, 0.78),
      isoRight: scaleHex(def.color, 0.60),
      opticalMetallic: false,
      opticalRecessed: true,
      opticalFill: 'rgba(148, 226, 213, 0.24)',
      opticalBevelLight: 'rgba(220, 255, 245, 0.65)',
      opticalBevelDark: 'rgba(18, 66, 58, 0.65)',
      semMaterial: 'passivation',
    };
  }

  // 8. RF Spiral Inductor Marker (ind_mk, inductor) -> rides on Top Metal!
  if (idLow === 'ind_mk' || /\bind_mk|inductor\b/.test(nameLow)) {
    const topY = 2.42 + (maxMetal - 1) * 2.10 + 0.85;
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'custom',
      domain: 'beol',
      stageGroup: 'inductor',
      metalLevel: maxMetal,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 800,
      worldY1: topY,
      worldY2: topY + 0.45,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.80),
      isoRight: scaleHex(def.color, 0.62),
      opticalMetallic: true,
      opticalRecessed: false,
      opticalFill: '#e2bd7e',
      opticalBevelLight: '#fff4d4',
      opticalBevelDark: '#7a5624',
      semMaterial: 'metal',
    };
  }

  // 9. MIM Capacitor Dielectric (mim_cap, cap_mim, capm, cmim, mim)
  if (
    idLow === 'mim_cap' ||
    idLow === 'cap_mim' ||
    def.role === 'cap_dielectric' ||
    /\b(mim_cap|cap_mim|capm|cmim|mimcap|mim|ctm|mmc)\b/.test(nameLow)
  ) {
    // Physically sits between upper metal plates (e.g. M3-M4 on 5M/6M, or top-1/top on 3M-4M)
    const capLevel = Math.max(2, Math.min(maxMetal - 1, 3));
    const yBase = 2.42 + (capLevel - 1) * 2.10 + 0.72;
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'cap_dielectric',
      domain: 'beol',
      stageGroup: 'mim_cap',
      metalLevel: capLevel,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 100 + capLevel * 20 + 6,
      worldY1: yBase,
      worldY2: yBase + 0.55,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.80),
      isoRight: scaleHex(def.color, 0.62),
      opticalMetallic: false,
      opticalRecessed: false,
      opticalFill: 'rgba(34, 211, 238, 0.58)',
      opticalBevelLight: 'rgba(207, 250, 254, 0.78)',
      opticalBevelDark: 'rgba(14, 116, 144, 0.78)',
      semMaterial: 'mim_dielectric',
    };
  }

  // 10. Local Interconnect (Sky130 li1 / locali)
  if (idLow === 'li1' || /\b(li1|locali|local_interconnect)\b/.test(nameLow)) {
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'metal',
      domain: 'beol',
      stageGroup: 'local_interconnect',
      metalLevel: 0.5,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 95,
      worldY1: 1.72,
      worldY2: 2.16,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.80),
      isoRight: scaleHex(def.color, 0.62),
      opticalMetallic: true,
      opticalRecessed: false,
      opticalFill: '#a6b8c9',
      opticalBevelLight: '#e4eef7',
      opticalBevelDark: '#475569',
      semMaterial: 'metal',
    };
  }

  // 11. Contacts & Vias (contact, licon, mcon, via1..via11, vi1..vi9, v1..v9, topvia1/2)
  const topViaMatch = idLow.match(/topvia(\d+)/) || nameLow.match(/topvia\s*(\d+)/);
  const viaNumMatch = idLow.match(/(?:^|[^a-z])(?:via|vi|va|v)_?(\d+)/) || nameLow.match(/\bv(?:ia|i|a)?_?(\d+)\b/);
  if (
    idLow === 'contact' ||
    idLow === 'licon' ||
    idLow === 'mcon' ||
    def.role === 'contact' ||
    def.role === 'via' ||
    Boolean(topViaMatch) ||
    Boolean(viaNumMatch) ||
    /\b(contact|cont|licon|mcon)\b/.test(nameLow)
  ) {
    let vLevel = 0;
    if (topViaMatch) {
      vLevel = Math.max(1, maxMetal - 2 + parseInt(topViaMatch[1], 10));
    } else if (viaNumMatch) {
      vLevel = Math.max(1, parseInt(viaNumMatch[1], 10));
    } else if (idLow === 'mcon' || nameLow.includes('mcon')) {
      vLevel = 0;
    } else if (def.role === 'via') {
      vLevel = 1;
    }
    const y1 = vLevel === 0 ? 0.42 : 2.42 + (vLevel - 1) * 2.10 + 0.65;
    const y2 = vLevel === 0 ? 2.46 : 2.42 + vLevel * 2.10 + 0.05;
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: vLevel === 0 ? 'contact' : 'via',
      domain: vLevel === 0 ? 'feol' : 'beol',
      stageGroup: vLevel === 0 ? 'contact' : 'metal_tier',
      metalLevel: vLevel === 0 ? 0 : vLevel + 1,
      viaLevel: vLevel,
      isViaOrContact: true,
      isPhysical: true,
      stackOrder: vLevel === 0 ? 90 : 100 + (vLevel + 1) * 20 - 5,
      worldY1: y1,
      worldY2: y2,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.82),
      isoRight: scaleHex(def.color, 0.65),
      opticalMetallic: true,
      opticalRecessed: true,
      opticalFill: '#2a2d34',
      opticalBevelLight: 'rgba(235, 244, 255, 0.72)',
      opticalBevelDark: 'rgba(5, 8, 14, 0.92)',
      semMaterial: 'tungsten_plug',
    };
  }

  // 12. Metals (metal1..metal12, met1..met10, me1..me10, mt1..mt10, m1..m10, topmetal1/2)
  const topMetalMatch = idLow.match(/topmetal(\d+)/) || nameLow.match(/topmetal\s*(\d+)/);
  const metalNumMatch = idLow.match(/(?:metal|met|me|mt|m)_?(\d+)/) || nameLow.match(/\b(?:metal|met|me|mt)\s*(\d+)\b/);
  if (def.role === 'metal' || Boolean(topMetalMatch) || Boolean(metalNumMatch)) {
    let mLevel = 1;
    if (topMetalMatch) {
      mLevel = Math.max(maxMetal, 5) + parseInt(topMetalMatch[1], 10) - 1;
    } else if (metalNumMatch) {
      mLevel = Math.max(1, parseInt(metalNumMatch[1], 10));
    }
    const y1 = 2.42 + (mLevel - 1) * 2.10;
    const thickness = mLevel >= 5 ? 0.85 : 0.70;
    const bf = metalBrightfieldPalette(mLevel);
    return {
      id: layerId,
      def,
      pdkLabel,
      gdsTag,
      role: 'metal',
      domain: 'beol',
      stageGroup: 'metal_tier',
      metalLevel: mLevel,
      viaLevel: -1,
      isViaOrContact: false,
      isPhysical: true,
      stackOrder: 100 + mLevel * 20,
      worldY1: y1,
      worldY2: y1 + thickness,
      rgb01,
      isoTop: def.color,
      isoLeft: scaleHex(def.color, 0.78),
      isoRight: scaleHex(def.color, 0.58),
      opticalMetallic: true,
      opticalRecessed: false,
      opticalFill: bf.fill,
      opticalBevelLight: bf.light,
      opticalBevelDark: bf.dark,
      semMaterial: 'metal',
    };
  }

  // 13. Any Other Custom / Uploaded PDK Mask Layer (sorted respectfully by zOrder!)
  const zOrd = def.zOrder ?? 15;
  const isUpperCustom = zOrd >= 12 || def.tier === 'tertiary';
  const yBase = isUpperCustom ? 2.10 + Math.min(12, Math.max(0, zOrd - 10)) * 0.65 : 0.60 + Math.min(8, zOrd) * 0.14;
  return {
    id: layerId,
    def,
    pdkLabel,
    gdsTag,
    role: def.role ?? 'custom',
    domain: isUpperCustom ? 'beol' : 'feol',
    stageGroup: isUpperCustom ? 'custom_beol' : 'custom_feol',
    metalLevel: 0,
    viaLevel: -1,
    isViaOrContact: false,
    isPhysical: true,
    stackOrder: isUpperCustom ? 500 + zOrd : 40 + zOrd,
    worldY1: yBase,
    worldY2: yBase + 0.38,
    rgb01,
    isoTop: def.color,
    isoLeft: scaleHex(def.color, 0.78),
    isoRight: scaleHex(def.color, 0.60),
    opticalMetallic: false,
    opticalRecessed: false,
    opticalFill: `rgba(${r255}, ${g255}, ${b255}, 0.55)`,
    opticalBevelLight: scaleHex(def.color, 1.25, 25),
    opticalBevelDark: scaleHex(def.color, 0.52),
    semMaterial: 'custom',
  };
}

/**
 * Returns all unique physical layers present in `boxes`, sorted in true
 * bottom-up semiconductor fabrication stack order for the active `tech` PDK!
 */
export function getSortedPhysicalLayers(boxes: LayoutBox[], tech: TechFile): ResolvedPhysicalLayer[] {
  const seen = new Set<LayerId>();
  const resolved: ResolvedPhysicalLayer[] = [];
  for (const b of boxes) {
    if (seen.has(b.layer)) continue;
    seen.add(b.layer);
    const r = resolvePhysicalLayer(b.layer, tech);
    if (r.isPhysical) resolved.push(r);
  }
  resolved.sort((a, b) => a.stackOrder - b.stackOrder || a.id.localeCompare(b.id));
  return resolved;
}
