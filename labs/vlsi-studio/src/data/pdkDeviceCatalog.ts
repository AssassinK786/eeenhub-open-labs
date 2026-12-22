import { TechFile } from '../types/vlsi';
import { inspectUserPdkDeck } from '../engine/userPdkSpiceAdapter';

export interface PdkResistorModel {
  id: string;
  pdkModelName: string;
  displayName: string;
  layer: 'poly' | 'ndiff' | 'pdiff' | 'nwell';
  /** Authentic foundry implant / salicide-block mask layer defining this resistor on silicon */
  markerLayer?: 'res_high' | 'res_xhigh';
  sheetResOhmPerSq: number;
  contactResOhm: number;
  minWidthUm: number;
  maxRecommendedOhm: number;
  notes: string;
}

export interface PdkCapacitorModel {
  id: string;
  pdkModelName: string;
  displayName: string;
  topology: 'mim' | 'mom';
  /** Area capacitance in fF / µm² (for MIM) */
  areaCapFfPerUm2: number;
  /** Perimeter/fringe capacitance in fF / µm */
  perimCapFfPerUm: number;
  /** Metal levels used for MOM finger cap */
  momMetalLevels?: number;
  notes: string;
}

export interface PdkPassiveCatalog {
  pdkLabel: string;
  resistors: PdkResistorModel[];
  capacitors: PdkCapacitorModel[];
}

/**
 * Open-source PDK passive device catalog derived from public Apache-2.0
 * SkyWater sky130_fd_pr, GlobalFoundries gf180mcu_fd_pr, IHP sg13g2_pr,
 * and academic FreePDK45 / SCMOS educational parameters.
 */
export function getPdkPassiveCatalog(tech: TechFile): PdkPassiveCatalog {
  const id = (tech.id || '').toLowerCase();

  if (id.includes('sky130')) {
    return {
      pdkLabel: 'SkyWater 130nm (sky130_fd_pr)',
      resistors: [
        {
          id: 'sky130_res_generic_po',
          pdkModelName: 'sky130_fd_pr__res_generic_po',
          displayName: 'Salicided Poly (48.2 Ω/□)',
          layer: 'poly',
          sheetResOhmPerSq: 48.2,
          contactResOhm: 15,
          minWidthUm: 0.35,
          maxRecommendedOhm: 1500,
          notes: 'Low-R salicided poly resistor (50 Ω – 1.5 kΩ).',
        },
        {
          id: 'sky130_res_high_po',
          pdkModelName: 'sky130_fd_pr__res_high_po_0p35',
          displayName: 'High-R Poly · rpm (300 Ω/□)',
          layer: 'poly',
          markerLayer: 'res_high',
          sheetResOhmPerSq: 300,
          contactResOhm: 25,
          minWidthUm: 0.35,
          maxRecommendedOhm: 25000,
          notes: 'Unsalicided precision P+ poly with rpm (86/20) mask (1 kΩ – 25 kΩ).',
        },
        {
          id: 'sky130_res_xhigh_po',
          pdkModelName: 'sky130_fd_pr__res_xhigh_po_0p35',
          displayName: 'XHigh-R Poly · urpm (2000 Ω/□)',
          layer: 'poly',
          markerLayer: 'res_xhigh',
          sheetResOhmPerSq: 2000,
          contactResOhm: 40,
          minWidthUm: 0.35,
          maxRecommendedOhm: 500000,
          notes: 'Extra-high-R analog poly with urpm (79/20) mask (10 kΩ – 500 kΩ).',
        },
        {
          id: 'sky130_res_generic_nd',
          pdkModelName: 'sky130_fd_pr__res_generic_nd',
          displayName: 'N+ Diff Resistor (120 Ω/□)',
          layer: 'ndiff',
          markerLayer: 'res_high',
          sheetResOhmPerSq: 120,
          contactResOhm: 18,
          minWidthUm: 0.42,
          maxRecommendedOhm: 4000,
          notes: 'N+ active diffusion resistor with salicide-block marker.',
        },
        {
          id: 'sky130_res_nwell',
          pdkModelName: 'sky130_fd_pr__res_iso_pw',
          displayName: 'N-Well Resistor (900 Ω/□)',
          layer: 'nwell',
          markerLayer: 'res_high',
          sheetResOhmPerSq: 900,
          contactResOhm: 30,
          minWidthUm: 0.84,
          maxRecommendedOhm: 40000,
          notes: 'Classic CMOS N-Well bulk resistor with N-Tap end ties.',
        },
      ],
      capacitors: [
        {
          id: 'sky130_cap_mim_m3',
          pdkModelName: 'sky130_fd_pr__cap_mim_m3_1',
          displayName: 'MIM Cap M3–M4 (2.0 fF/µm²)',
          topology: 'mim',
          areaCapFfPerUm2: 2.0,
          perimCapFfPerUm: 0.19,
          notes: 'Precision Metal3–Metal4 insulator-metal capacitor.',
        },
        {
          id: 'sky130_cap_vpp_mom',
          pdkModelName: 'sky130_fd_pr__cap_vpp_04p4x04p6',
          displayName: 'VPP/MOM Fingers M1–M3',
          topology: 'mom',
          areaCapFfPerUm2: 1.15,
          perimCapFfPerUm: 0.045,
          momMetalLevels: 3,
          notes: 'Interdigitated vertical parallel-plate metal fingers.',
        },
      ],
    };
  }

  if (id.includes('gf180')) {
    return {
      pdkLabel: 'GlobalFoundries 180nm (gf180mcu_fd_pr)',
      resistors: [
        {
          id: 'gf180_nplus_u',
          pdkModelName: 'nplus_u',
          displayName: 'N+ Diff Unsalicided · SAB (60 Ω/□)',
          layer: 'ndiff',
          markerLayer: 'res_high',
          sheetResOhmPerSq: 60,
          contactResOhm: 12,
          minWidthUm: 0.4,
          maxRecommendedOhm: 2000,
          notes: 'Low-value unsalicided N+ diffusion resistor under SAB (49/0) mask.',
        },
        {
          id: 'gf180_ppolyf_u',
          pdkModelName: 'ppolyf_u',
          displayName: 'P+ Poly Unsalicided · SAB (350 Ω/□)',
          layer: 'poly',
          markerLayer: 'res_high',
          sheetResOhmPerSq: 350,
          contactResOhm: 22,
          minWidthUm: 0.8,
          maxRecommendedOhm: 25000,
          notes: 'Standard GF180 analog poly resistor under SAB (49/0) mask.',
        },
        {
          id: 'gf180_ppolyf_u_1k',
          pdkModelName: 'ppolyf_u_1k',
          displayName: 'High-R Poly 1k · RES_MK (1000 Ω/□)',
          layer: 'poly',
          markerLayer: 'res_xhigh',
          sheetResOhmPerSq: 1000,
          contactResOhm: 30,
          minWidthUm: 0.8,
          maxRecommendedOhm: 100000,
          notes: 'High-sheet-resistance 1 kΩ/□ poly resistor with RES_MK.',
        },
        {
          id: 'gf180_ppolyf_u_3k',
          pdkModelName: 'ppolyf_u_3k',
          displayName: 'XHigh-R Poly 3k · RES_MK (3000 Ω/□)',
          layer: 'poly',
          markerLayer: 'res_xhigh',
          sheetResOhmPerSq: 3000,
          contactResOhm: 45,
          minWidthUm: 0.8,
          maxRecommendedOhm: 600000,
          notes: 'Ultra-compact 3 kΩ/□ high-R poly resistor with RES_MK.',
        },
      ],
      capacitors: [
        {
          id: 'gf180_cap_mim_2f0',
          pdkModelName: 'cap_mim_2f0fF',
          displayName: 'MIM Cap 2.0 fF/µm²',
          topology: 'mim',
          areaCapFfPerUm2: 2.0,
          perimCapFfPerUm: 0.16,
          notes: 'GF180MCU high-density 2.0 fF/µm² MIM capacitor.',
        },
        {
          id: 'gf180_cap_mom',
          pdkModelName: 'cap_mom_m1m3',
          displayName: 'MOM Finger Cap M1–M3',
          topology: 'mom',
          areaCapFfPerUm2: 0.95,
          perimCapFfPerUm: 0.045,
          momMetalLevels: 3,
          notes: 'Interdigitated lateral flux metal capacitor.',
        },
      ],
    };
  }

  if (id.includes('ihp') || id.includes('sg13')) {
    return {
      pdkLabel: 'IHP 130nm BiCMOS (sg13g2_pr)',
      resistors: [
        {
          id: 'sg13_rsil',
          pdkModelName: 'rsil',
          displayName: 'Silicided Poly rsil (7.0 Ω/□)',
          layer: 'poly',
          sheetResOhmPerSq: 7.0,
          contactResOhm: 8,
          minWidthUm: 0.5,
          maxRecommendedOhm: 500,
          notes: 'Low-R RF/matching silicided poly resistor.',
        },
        {
          id: 'sg13_rppd',
          pdkModelName: 'rppd',
          displayName: 'P+ Poly rppd · SalBlock (260 Ω/□)',
          layer: 'poly',
          markerLayer: 'res_high',
          sheetResOhmPerSq: 260,
          contactResOhm: 20,
          minWidthUm: 0.5,
          maxRecommendedOhm: 20000,
          notes: 'Precision unsalicided P+ poly resistor under SalBlock (28/0).',
        },
        {
          id: 'sg13_rhigh',
          pdkModelName: 'rhigh',
          displayName: 'High-R Poly rhigh · PolyRes (1360 Ω/□)',
          layer: 'poly',
          markerLayer: 'res_xhigh',
          sheetResOhmPerSq: 1360,
          contactResOhm: 35,
          minWidthUm: 0.5,
          maxRecommendedOhm: 300000,
          notes: 'High-resistance IHP analog poly resistor under PolyRes (128/0).',
        },
      ],
      capacitors: [
        {
          id: 'sg13_cap_cmim',
          pdkModelName: 'cap_cmim',
          displayName: 'MIM Cap cmim (1.5 fF/µm²)',
          topology: 'mim',
          areaCapFfPerUm2: 1.5,
          perimCapFfPerUm: 0.15,
          notes: 'IHP SG13G2 precision RF MIM capacitor.',
        },
        {
          id: 'sg13_cap_mom',
          pdkModelName: 'cap_mom_m1m3',
          displayName: 'MOM Finger Cap M1–M3',
          topology: 'mom',
          areaCapFfPerUm2: 1.1,
          perimCapFfPerUm: 0.045,
          momMetalLevels: 3,
          notes: 'Interdigitated MOM finger capacitor.',
        },
      ],
    };
  }

  // Dynamic User-Uploaded Custom PDK Deck Catalog (populates real resistors & MIM/MOM caps from loaded SPICE/.scs!)
  const hasCustomSpiceDeck = Boolean(tech.rawSpiceModels || (tech.spiceDeckFiles && tech.spiceDeckFiles.length > 0));
  if (hasCustomSpiceDeck) {
    const deckReport = inspectUserPdkDeck(tech);
    if (deckReport.resistorModels.length > 0 || deckReport.capacitorModels.length > 0) {
      const basePolyRsh = Math.max(8, tech.layers.poly.sheetResOhmPerSq || 25);
      const minWUm = Math.max(0.18, tech.layers.poly.minWidthLambda * tech.lambdaUm);

      const userResistors: PdkResistorModel[] = deckReport.resistorModels.slice(0, 8).map((rm) => {
        const low = rm.name.toLowerCase();
        const isXHigh = /hr|1k|2k|3k|xhigh|high_po|urpm/i.test(low) || (rm.sheetResOhmPerSq ?? 0) >= 800;
        const isUnsal = isXHigh || /npo|ppo|unsal|sab|rppd|high/i.test(low) || (rm.sheetResOhmPerSq ?? 0) >= 120;
        const rsh =
          rm.sheetResOhmPerSq ??
          (isXHigh ? 1000 : rm.subtype === 'nwell_res' ? 900 : isUnsal ? 300 : rm.subtype === 'diff_res' ? 80 : basePolyRsh);
        const layer: PdkResistorModel['layer'] =
          rm.subtype === 'nwell_res' ? 'nwell' : rm.subtype === 'diff_res' ? 'ndiff' : 'poly';
        return {
          id: `pdk_res_${low}`,
          pdkModelName: rm.name,
          displayName: `${rm.name} (${Math.round(rsh)} Ω/□)`,
          layer,
          markerLayer: isXHigh ? 'res_xhigh' : isUnsal ? 'res_high' : undefined,
          sheetResOhmPerSq: rsh,
          contactResOhm: isXHigh ? 30 : 18,
          minWidthUm: minWUm,
          maxRecommendedOhm: Math.max(2000, Math.round(rsh * 150)),
          notes: `Loaded PDK ${rm.format === 'subckt' ? '.subckt' : '.model'} (${rm.sourceFile})`,
        };
      });

      const userCaps: PdkCapacitorModel[] = deckReport.capacitorModels.slice(0, 6).map((cm) => {
        const isMom = cm.subtype === 'mom';
        const areaCap = cm.areaCapFfPerUm2 ?? (isMom ? 1.0 : 1.5);
        const perimCap = cm.perimCapFfPerUm ?? (isMom ? 0.045 : 0.16);
        return {
          id: `pdk_cap_${cm.name.toLowerCase()}`,
          pdkModelName: cm.name,
          displayName: `${cm.name} (${areaCap.toFixed(2)} fF/µm²)`,
          topology: isMom ? 'mom' : 'mim',
          areaCapFfPerUm2: areaCap,
          perimCapFfPerUm: perimCap,
          ...(isMom ? { momMetalLevels: Math.min(3, Math.max(2, (tech.maxMetalLayers ?? 5) - 1)) } : {}),
          notes: `Loaded PDK ${cm.format === 'subckt' ? '.subckt' : '.model'} (${cm.sourceFile})`,
        };
      });

      const fallbackRes: PdkResistorModel[] =
        userResistors.length > 0
          ? userResistors
          : [
              {
                id: 'gen_res_hipoly',
                pdkModelName: 'res_high_poly',
                displayName: 'High-R Poly · SalBlock (300 Ω/□)',
                layer: 'poly',
                markerLayer: 'res_high',
                sheetResOhmPerSq: 300,
                contactResOhm: 22,
                minWidthUm: minWUm,
                maxRecommendedOhm: 25000,
                notes: 'Unsalicided high-R polysilicon resistor.',
              },
            ];
      const fallbackCaps: PdkCapacitorModel[] =
        userCaps.length > 0
          ? userCaps
          : [
              {
                id: 'gen_cap_mim',
                pdkModelName: 'cap_mim_m3',
                displayName: 'MIM Cap M3–M4 (1.8 fF/µm²)',
                topology: 'mim',
                areaCapFfPerUm2: 1.8,
                perimCapFfPerUm: 0.16,
                notes: 'Parallel-plate metal-insulator-metal capacitor.',
              },
            ];

      return {
        pdkLabel: tech.name,
        resistors: fallbackRes,
        capacitors: fallbackCaps,
      };
    }
  }

  // FreePDK45 & Generic Educational SCMOS decks
  const basePolyRsh = Math.max(8, tech.layers.poly.sheetResOhmPerSq || 25);
  return {
    pdkLabel: tech.name,
    resistors: [
      {
        id: 'gen_res_poly',
        pdkModelName: 'res_poly_std',
        displayName: `Standard Poly (${basePolyRsh} Ω/□)`,
        layer: 'poly',
        sheetResOhmPerSq: basePolyRsh,
        contactResOhm: 12,
        minWidthUm: tech.layers.poly.minWidthLambda * tech.lambdaUm,
        maxRecommendedOhm: 1500,
        notes: 'Standard gate polysilicon sheet resistance.',
      },
      {
        id: 'gen_res_hipoly',
        pdkModelName: 'res_high_poly',
        displayName: 'High-R Poly · SalBlock (300 Ω/□)',
        layer: 'poly',
        markerLayer: 'res_high',
        sheetResOhmPerSq: 300,
        contactResOhm: 22,
        minWidthUm: tech.layers.poly.minWidthLambda * tech.lambdaUm,
        maxRecommendedOhm: 25000,
        notes: 'Unsalicided high-R polysilicon resistor.',
      },
      {
        id: 'gen_res_xhipoly',
        pdkModelName: 'res_xhigh_poly',
        displayName: 'XHigh-R Poly · XHigh Mask (1500 Ω/□)',
        layer: 'poly',
        markerLayer: 'res_xhigh',
        sheetResOhmPerSq: 1500,
        contactResOhm: 35,
        minWidthUm: tech.layers.poly.minWidthLambda * tech.lambdaUm,
        maxRecommendedOhm: 300000,
        notes: 'Extra-high-R analog poly resistor.',
      },
    ],
    capacitors: [
      {
        id: 'gen_cap_mim',
        pdkModelName: 'cap_mim_m3',
        displayName: 'MIM Cap M3–M4 (1.8 fF/µm²)',
        topology: 'mim',
        areaCapFfPerUm2: 1.8,
        perimCapFfPerUm: 0.16,
        notes: 'Parallel-plate metal-insulator-metal capacitor.',
      },
      {
        id: 'gen_cap_mom',
        pdkModelName: 'cap_mom_fingers',
        displayName: 'MOM Finger Cap M1–M3',
        topology: 'mom',
        areaCapFfPerUm2: 1.0,
        perimCapFfPerUm: 0.045,
        momMetalLevels: Math.min(3, Math.max(2, (tech.maxMetalLayers ?? 5) - 1)),
        notes: 'Interdigitated lateral metal finger capacitor.',
      },
    ],
  };
}

/** Parses SPICE engineering values like '10k', '4.7k', '100', '1.5meg', '50f', '0.2p', '1n'. */
export function parseSpiceEngValue(raw: string, fallback: number): number {
  const m = (raw || '').trim().match(/^([0-9]*\.?[0-9]+)\s*([a-zA-Z]*)/);
  if (!m) return fallback;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const s = (m[2] || '').toLowerCase();
  if (s.startsWith('meg')) return num * 1e6;
  if (s.startsWith('g')) return num * 1e9;
  if (s.startsWith('k')) return num * 1e3;
  if (s.startsWith('m')) return num * 1e-3;
  if (s.startsWith('u')) return num * 1e-6;
  if (s.startsWith('n')) return num * 1e-9;
  if (s.startsWith('p')) return num * 1e-12;
  if (s.startsWith('f')) return num * 1e-15;
  return num;
}

export function pickDefaultResistorModel(
  targetOhms: number,
  tech: TechFile,
  explicitModelName?: string
): PdkResistorModel {
  const cat = getPdkPassiveCatalog(tech);
  if (explicitModelName) {
    const low = explicitModelName.toLowerCase();
    const match = cat.resistors.find(
      (r) => r.pdkModelName.toLowerCase() === low || r.id.toLowerCase() === low
    );
    if (match) return match;
  }
  const polyPool = cat.resistors.filter((r) => r.layer === 'poly');
  const pool = polyPool.length > 0 ? polyPool : cat.resistors;
  for (const r of pool) {
    if (targetOhms <= r.maxRecommendedOhm) return r;
  }
  return pool[pool.length - 1];
}

export function pickDefaultCapacitorModel(
  tech: TechFile,
  explicitModelName?: string
): PdkCapacitorModel {
  const cat = getPdkPassiveCatalog(tech);
  if (explicitModelName) {
    const low = explicitModelName.toLowerCase();
    const match = cat.capacitors.find(
      (c) => c.pdkModelName.toLowerCase() === low || c.id.toLowerCase() === low
    );
    if (match) return match;
    if (/mom|vpp|finger|interdig/i.test(low)) {
      const mom = cat.capacitors.find((c) => c.topology === 'mom');
      if (mom) return mom;
    } else if (/mim|cmim/i.test(low)) {
      const mim = cat.capacitors.find((c) => c.topology === 'mim');
      if (mim) return mim;
    }
  }
  return cat.capacitors[0];
}

export interface SolvedResistorGeometry {
  model: PdkResistorModel;
  targetOhms: number;
  strips: number;
  stripWidthLambda: number;
  stripLengthLambda: number;
  effectiveSquares: number;
  actualOhms: number;
  errorPct: number;
}

/**
 * Analytically solves exact Serpentine Poly Resistor geometry from target Ω and PDK sheet resistance:
 *   R_total = R_sh * [ N * (L / W) + (N - 1) * (S / W + 2 * 0.559) ] + 2 * R_contact
 * Searches compact N ∈ [1..16] strips to minimize |R_actual - R_target| while keeping aspect ratio near square!
 */
export function solveResistorGeometry(
  targetOhms: number,
  model: PdkResistorModel,
  tech: TechFile
): SolvedResistorGeometry {
  const safeTarget = Math.max(20, targetOhms);
  const wLambda = Math.max(
    tech.layers.poly.minWidthLambda || 2,
    Math.ceil(model.minWidthUm / tech.lambdaUm)
  );
  const spLambda = Math.max(4, (tech.layers.poly.minSpacingLambda || 3) + 1);
  const cornerSqPerBend = spLambda / wLambda + 1.118; // 2 * 0.559 conformal corner correction

  const rSh = model.sheetResOhmPerSq;
  const rEnds = 2 * model.contactResOhm;
  const reqSquares = Math.max(1.5, (safeTarget - rEnds) / rSh);

  let best: SolvedResistorGeometry | null = null;
  let bestScore = Infinity;

  for (let strips = 1; strips <= 16; strips++) {
    const bendSq = (strips - 1) * cornerSqPerBend;
    const bodySqNeeded = reqSquares - bendSq;
    if (bodySqNeeded <= 0.5 && strips > 1) continue;

    const rawLen = Math.round(((Math.max(1, bodySqNeeded) / strips) * wLambda));
    const lenLambda = Math.max(8, Math.min(180, rawLen));
    const actualSq = strips * (lenLambda / wLambda) + bendSq;
    const actualOhms = actualSq * rSh + rEnds;
    const relErr = Math.abs(actualOhms - safeTarget) / safeTarget;

    // Prefer near-square compact aspect ratio when resistance accuracy is comparable
    const totalW = strips * wLambda + (strips - 1) * spLambda;
    const aspectPenalty = Math.abs(Math.log(Math.max(0.1, lenLambda / Math.max(1, totalW)))) * 0.035;
    const score = relErr + aspectPenalty;

    if (score < bestScore) {
      bestScore = score;
      best = {
        model,
        targetOhms: safeTarget,
        strips,
        stripWidthLambda: wLambda,
        stripLengthLambda: lenLambda,
        effectiveSquares: Number(actualSq.toFixed(2)),
        actualOhms: Number(actualOhms.toFixed(1)),
        errorPct: Number((((actualOhms - safeTarget) / safeTarget) * 100).toFixed(1)),
      };
    }
  }

  return (
    best || {
      model,
      targetOhms: safeTarget,
      strips: 2,
      stripWidthLambda: wLambda,
      stripLengthLambda: 12,
      effectiveSquares: 12,
      actualOhms: Number((12 * rSh + rEnds).toFixed(1)),
      errorPct: 0,
    }
  );
}

export interface SolvedCapacitorGeometry {
  model: PdkCapacitorModel;
  targetFf: number;
  topology: 'mim' | 'mom';
  // MIM parameters
  widthLambda?: number;
  lengthLambda?: number;
  areaUm2?: number;
  // MOM parameters
  fingers?: number;
  fingerLengthLambda?: number;
  metalLevels?: number;
  actualFf: number;
  errorPct: number;
}

/**
 * Analytically solves exact MIM parallel-plate OR MOM interdigitated finger capacitor dimensions
 * from target capacitance (fF) and PDK dielectric parameters!
 */
export function solveCapacitorGeometry(
  targetFf: number,
  model: PdkCapacitorModel,
  tech: TechFile
): SolvedCapacitorGeometry {
  const safeFf = Math.max(2, targetFf);

  if (model.topology === 'mim') {
    // Solve C = C_a * S^2 + 4 * C_p * S for square plate side S (µm):
    const ca = model.areaCapFfPerUm2;
    const cp = model.perimCapFfPerUm;
    const disc = 16 * cp * cp + 4 * ca * safeFf;
    const sideUm = Math.max(0.8, (-4 * cp + Math.sqrt(disc)) / (2 * ca));

    // Try exact (wLambda, lLambda) near sideUm/lambda to minimize discretization error!
    const baseLam = Math.max(8, Math.min(220, Math.round(sideUm / tech.lambdaUm)));
    let bestW = baseLam;
    let bestL = baseLam;
    let bestActual = 0;
    let bestErr = Infinity;

    for (let dw = -3; dw <= 3; dw++) {
      const wLam = Math.max(8, Math.min(240, baseLam + dw));
      const wUm = wLam * tech.lambdaUm;
      // C = (ca*wUm + 2*cp) * lUm + 2*cp*wUm
      const idealLUm = (safeFf - 2 * cp * wUm) / Math.max(0.01, ca * wUm + 2 * cp);
      const lLam = Math.max(8, Math.min(240, Math.round(idealLUm / tech.lambdaUm)));
      const lUm = lLam * tech.lambdaUm;
      const actFf = ca * wUm * lUm + 2 * cp * (wUm + lUm);
      const err = Math.abs(actFf - safeFf) / safeFf;
      if (err < bestErr) {
        bestErr = err;
        bestW = wLam;
        bestL = lLam;
        bestActual = actFf;
      }
    }

    const areaUm2 = Number((bestW * tech.lambdaUm * bestL * tech.lambdaUm).toFixed(2));
    return {
      model,
      targetFf: safeFf,
      topology: 'mim',
      widthLambda: bestW,
      lengthLambda: bestL,
      areaUm2,
      actualFf: Number(bestActual.toFixed(2)),
      errorPct: Number((((bestActual - safeFf) / safeFf) * 100).toFixed(1)),
    };
  }

  // MOM Interdigitated Finger Capacitor analytical solver:
  const maxLevels = Math.min(
    model.momMetalLevels ?? 3,
    Math.max(1, (tech.maxMetalLayers ?? 5) - 1)
  );
  const fW = Math.max(4, tech.layers.metal2.minWidthLambda || 4);
  const fSp = Math.max(4, tech.layers.metal2.minSpacingLambda || 4);
  const gapUm = Math.max(0.05, fSp * tech.lambdaUm);
  const epsOxFfPerUm = 3.9 * 8.854e-3;
  const cPerUmPerGap = epsOxFfPerUm * (0.55 / gapUm) + model.perimCapFfPerUm;

  let bestFingers = 6;
  let bestLen = 16;
  let bestActual = 10;
  let bestScore = Infinity;

  for (let f = 4; f <= 28; f += 2) {
    const reqOverlapUm = safeFf / Math.max(1e-6, (f - 1) * cPerUmPerGap * maxLevels);
    const reqLenLam = Math.max(12, Math.min(180, Math.round(reqOverlapUm / tech.lambdaUm + fSp)));
    const overlapUm = Math.max(0, (reqLenLam - fSp) * tech.lambdaUm);
    const actFf = (f - 1) * overlapUm * cPerUmPerGap * maxLevels;
    const relErr = Math.abs(actFf - safeFf) / safeFf;
    const totalW = (f - 1) * (fW + fSp) + fW;
    const aspectPenalty = Math.abs(Math.log(Math.max(0.1, reqLenLam / totalW))) * 0.04;
    if (relErr + aspectPenalty < bestScore) {
      bestScore = relErr + aspectPenalty;
      bestFingers = f;
      bestLen = reqLenLam;
      bestActual = actFf;
    }
  }

  return {
    model,
    targetFf: safeFf,
    topology: 'mom',
    fingers: bestFingers,
    fingerLengthLambda: bestLen,
    metalLevels: maxLevels,
    actualFf: Number(bestActual.toFixed(2)),
    errorPct: Number((((bestActual - safeFf) / safeFf) * 100).toFixed(1)),
  };
}
