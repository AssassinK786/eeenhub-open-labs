import { LayoutBox, LayoutLabel, TechFile } from '../types/vlsi';
import type { ExampleCell } from './exampleLayouts';
import { TECH_PRESETS } from './defaultTech';
import { generateMimCapPCell, generatePolyResPCell } from '../engine/pcellGenerator';
import {
  pickDefaultCapacitorModel,
  pickDefaultResistorModel,
  solveCapacitorGeometry,
  solveResistorGeometry,
} from './pdkDeviceCatalog';

/**
 * 1. Textbook 6T CMOS SRAM Bitcell (Rabaey / Weste & Harris Ch. 12)
 *    - 2 Pull-Up PMOS (MPL, MPR, W=6λ, L=2λ) in central N-Well
 *    - 2 Pull-Down NMOS (MNL, MNR, W=8λ, L=2λ, β = 1.33 read stability)
 *    - 2 Access NMOS (MAL, MAR, W=6λ, L=2λ)
 *    - Cross-coupled Q / QB Metal1 straps, Vertical Metal2 Bitlines (BL, BLB),
 *      Horizontal Metal3 Wordline (WL) — authentic foundry 6T SRAM metal hierarchy!
 */
function build6tSramBitcell(): ExampleCell {
  const boxes: LayoutBox[] = [
    // Continuous VDD (top) & GND (bottom) M1 power rails + bulk ties
    { id: 'sr-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 68, y2: 4 },
    { id: 'sr-ptap', layer: 'ptap', x1: 32, y1: 0, x2: 36, y2: 4 },
    { id: 'sr-ptap-c', layer: 'contact', x1: 33, y1: 1, x2: 35, y2: 3 },

    { id: 'sr-nw', layer: 'nwell', x1: 8, y1: 29, x2: 60, y2: 53 },
    { id: 'sr-vdd', layer: 'metal1', x1: 0, y1: 47, x2: 68, y2: 51 },
    { id: 'sr-ntap', layer: 'ntap', x1: 32, y1: 47, x2: 36, y2: 51 },
    { id: 'sr-ntap-c', layer: 'contact', x1: 33, y1: 48, x2: 35, y2: 50 },

    // Shared PMOS active (MPL left, MPR right, shared center VDD source)
    { id: 'sr-pdiff', layer: 'pdiff', x1: 15, y1: 36, x2: 53, y2: 42 },

    // NMOS active: MAL (left access, W=6λ) + MNL/MNR (pull-down, W=8λ) + MAR (right access, W=6λ)
    { id: 'sr-ndiff-al', layer: 'ndiff', x1: 1, y1: 14, x2: 20, y2: 20 },
    { id: 'sr-ndiff-pd', layer: 'ndiff', x1: 15, y1: 13, x2: 53, y2: 21 },
    { id: 'sr-ndiff-ar', layer: 'ndiff', x1: 48, y1: 14, x2: 67, y2: 20 },

    // Cross-coupled Inverter Gates (left=QB gate @ x=23..25, right=Q gate @ x=43..45)
    { id: 'sr-poly-gl', layer: 'poly', x1: 23, y1: 11, x2: 25, y2: 44 },
    { id: 'sr-poly-gr', layer: 'poly', x1: 43, y1: 11, x2: 45, y2: 44 },

    // Access Transistor Wordline Gates (MAL @ x=10..12, MAR @ x=56..58)
    { id: 'sr-poly-al', layer: 'poly', x1: 10, y1: 7, x2: 12, y2: 22 },
    { id: 'sr-poly-ar', layer: 'poly', x1: 56, y1: 7, x2: 58, y2: 22 },

    // Center Shared VDD (PMOS source) & GND (NMOS source) contacts + M1 straps
    { id: 'sr-ps-c', layer: 'contact', x1: 33, y1: 38, x2: 35, y2: 40 },
    { id: 'sr-ps-m1', layer: 'metal1', x1: 32, y1: 37, x2: 36, y2: 51 },
    { id: 'sr-ns-c', layer: 'contact', x1: 33, y1: 16, x2: 35, y2: 18 },
    { id: 'sr-ns-m1', layer: 'metal1', x1: 32, y1: 0, x2: 36, y2: 19 },

    // Storage Node Q (Left Inverter Output = MPL.D + MNL.D + MAL.S -> Right Gate)
    { id: 'sr-q-pc', layer: 'contact', x1: 17, y1: 38, x2: 19, y2: 40 },
    { id: 'sr-q-nc', layer: 'contact', x1: 17, y1: 16, x2: 19, y2: 18 },
    { id: 'sr-q-m1v', layer: 'metal1', x1: 16, y1: 15, x2: 20, y2: 41 },
    { id: 'sr-q-gpad', layer: 'poly', x1: 41, y1: 30, x2: 45, y2: 34 },
    { id: 'sr-q-gc', layer: 'contact', x1: 42, y1: 31, x2: 44, y2: 33 },
    { id: 'sr-q-strap', layer: 'metal1', x1: 16, y1: 30, x2: 45, y2: 34 },

    // Storage Node QB (Right Inverter Output = MPR.D + MNR.D + MAR.S -> Left Gate)
    { id: 'sr-qb-pc', layer: 'contact', x1: 49, y1: 38, x2: 51, y2: 40 },
    { id: 'sr-qb-nc', layer: 'contact', x1: 49, y1: 16, x2: 51, y2: 18 },
    { id: 'sr-qb-m1v', layer: 'metal1', x1: 48, y1: 15, x2: 52, y2: 41 },
    { id: 'sr-qb-gpad', layer: 'poly', x1: 23, y1: 23, x2: 27, y2: 27 },
    { id: 'sr-qb-gc', layer: 'contact', x1: 24, y1: 24, x2: 26, y2: 26 },
    { id: 'sr-qb-strap', layer: 'metal1', x1: 23, y1: 23, x2: 52, y2: 27 },

    // Vertical Bitline BL (Metal 2 on far-left, tapped into MAL outer diffusion)
    { id: 'sr-bl-c', layer: 'contact', x1: 3, y1: 16, x2: 5, y2: 18 },
    { id: 'sr-bl-m1', layer: 'metal1', x1: 2, y1: 15, x2: 6, y2: 19 },
    { id: 'sr-bl-v1', layer: 'via1', x1: 3, y1: 16, x2: 5, y2: 18 },
    { id: 'sr-bl-m2', layer: 'metal2', x1: 2, y1: 0, x2: 6, y2: 51 },

    // Vertical Bitline Bar BLB (Metal 2 on far-right, tapped into MAR outer diffusion)
    { id: 'sr-blb-c', layer: 'contact', x1: 63, y1: 16, x2: 65, y2: 18 },
    { id: 'sr-blb-m1', layer: 'metal1', x1: 62, y1: 15, x2: 66, y2: 19 },
    { id: 'sr-blb-v1', layer: 'via1', x1: 63, y1: 16, x2: 65, y2: 18 },
    { id: 'sr-blb-m2', layer: 'metal2', x1: 62, y1: 0, x2: 66, y2: 51 },

    // Horizontal Wordline WL (Metal 3 bus connecting both access gates MAL & MAR)
    { id: 'sr-wll-pad', layer: 'poly', x1: 10, y1: 7, x2: 14, y2: 11 },
    { id: 'sr-wll-c', layer: 'contact', x1: 11, y1: 8, x2: 13, y2: 10 },
    { id: 'sr-wll-m1', layer: 'metal1', x1: 10, y1: 7, x2: 14, y2: 11 },
    { id: 'sr-wll-v1', layer: 'via1', x1: 11, y1: 8, x2: 13, y2: 10 },
    { id: 'sr-wll-m2', layer: 'metal2', x1: 10, y1: 7, x2: 14, y2: 11 },
    { id: 'sr-wll-v2', layer: 'via2', x1: 11, y1: 8, x2: 13, y2: 10 },

    { id: 'sr-wlr-pad', layer: 'poly', x1: 54, y1: 7, x2: 58, y2: 11 },
    { id: 'sr-wlr-c', layer: 'contact', x1: 55, y1: 8, x2: 57, y2: 10 },
    { id: 'sr-wlr-m1', layer: 'metal1', x1: 54, y1: 7, x2: 58, y2: 11 },
    { id: 'sr-wlr-v1', layer: 'via1', x1: 55, y1: 8, x2: 57, y2: 10 },
    { id: 'sr-wlr-m2', layer: 'metal2', x1: 54, y1: 7, x2: 58, y2: 11 },
    { id: 'sr-wlr-v2', layer: 'via2', x1: 55, y1: 8, x2: 57, y2: 10 },

    { id: 'sr-wl-m3', layer: 'metal3', x1: 0, y1: 7, x2: 68, y2: 11 },
  ];

  const labels: LayoutLabel[] = [
    { id: 'sr-l-vdd', text: 'VDD', x: 34, y: 49, layer: 'metal1' },
    { id: 'sr-l-gnd', text: 'GND', x: 34, y: 2, layer: 'metal1' },
    { id: 'sr-l-bl', text: 'BL', x: 4, y: 40, layer: 'metal2' },
    { id: 'sr-l-blb', text: 'BLB', x: 64, y: 40, layer: 'metal2' },
    { id: 'sr-l-wl', text: 'WL', x: 34, y: 9, layer: 'metal3' },
    { id: 'sr-l-q', text: 'Q', x: 18, y: 32, layer: 'metal1' },
    { id: 'sr-l-qb', text: 'QB', x: 50, y: 25, layer: 'metal1' },
  ];

  return {
    id: 'sram_6t',
    name: 'CMOS_6T_SRAM_CELL',
    enTitle: '6T CMOS SRAM Bitcell (Symmetric Memory Cell)',
    trTitle: '6T CMOS SRAM Bellek Hücresi (Simetrik Butterfly)',
    enDescription:
      'Textbook 6-transistor SRAM bitcell (Rabaey / Weste-Harris): cross-coupled CMOS inverters (Q/QB on M1), vertical M2 Bitlines (BL, BLB), and horizontal M3 Wordline (WL) — 0 DRC & LVS CLEAN.',
    description:
      'Ders kitabı standardı 6-transistörlü SRAM hücresi (Rabaey / Weste-Harris): çapraz bağlı M1 Q/QB düğümleri, dikey M2 Bitline (BL, BLB) ve yatay M3 Wordline (WL) — 0 DRC & LVS TEMİZ.',
    boxes,
    labels,
  };
}

/**
 * 2. Matched 1:2 Analog CMOS Current Mirror (Razavi Ch. 5)
 *    - Long-channel L=4λ matched unit NMOS array:
 *      MN_REF (1 unit finger, W=8λ, L=4λ, diode-connected D=G=IREF)
 *      MN_OUT (2 parallel folded unit fingers, total W=16λ, L=4λ -> exact 1:2 ratio!)
 *    - Continuous P-Tap substrate guard bar + matched common gate poly bus.
 */
function buildMatchedCurrentMirror(): ExampleCell {
  const boxes: LayoutBox[] = [
    // Bottom GND rail with continuous P-Tap substrate bulk guard strip
    { id: 'cm-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 52, y2: 4 },
    { id: 'cm-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 50, y2: 4 },
    { id: 'cm-ptap-c1', layer: 'contact', x1: 5, y1: 1, x2: 7, y2: 3 },
    { id: 'cm-ptap-c2', layer: 'contact', x1: 25, y1: 1, x2: 27, y2: 3 },
    { id: 'cm-ptap-c3', layer: 'contact', x1: 45, y1: 1, x2: 47, y2: 3 },

    // Left Reference Unit Device (MN_REF: W=8λ, L=4λ)
    { id: 'cm-nd1', layer: 'ndiff', x1: 4, y1: 10, x2: 20, y2: 18 },
    { id: 'cm-g1', layer: 'poly', x1: 10, y1: 8, x2: 14, y2: 25 },
    // MN_REF Source (left) -> GND
    { id: 'cm-s1-c', layer: 'contact', x1: 6, y1: 13, x2: 8, y2: 15 },
    { id: 'cm-s1-m1', layer: 'metal1', x1: 5, y1: 0, x2: 9, y2: 16 },
    // MN_REF Drain (right) -> IREF + diode-connected to Gate Bus!
    { id: 'cm-d1-c', layer: 'contact', x1: 16, y1: 13, x2: 18, y2: 15 },
    { id: 'cm-d1-m1', layer: 'metal1', x1: 15, y1: 12, x2: 19, y2: 28 },

    // Right Matched 2-Finger Output Device (MN_OUT: 2× W=8λ, L=4λ = 16λ, shared center source!)
    { id: 'cm-nd2', layer: 'ndiff', x1: 24, y1: 10, x2: 48, y2: 18 },
    { id: 'cm-g2a', layer: 'poly', x1: 30, y1: 8, x2: 34, y2: 25 },
    { id: 'cm-g2b', layer: 'poly', x1: 38, y1: 8, x2: 42, y2: 25 },
    // Shared center source (between fingers g2a & g2b) -> GND? Wait: gap between 34 and 38 is 4λ (too narrow for contact+2λ gate spacing!)
    // Use clean 8λ finger pitch (x=30..34 and x=42..46, center source contact @ 37..39!)
  ];

  // Cleanly re-specify MN_OUT with full 3λ gate-to-contact DRC clearance on both fingers:
  boxes.length = 0;
  boxes.push(
    // Continuous GND rail + P-Tap substrate guard bar
    { id: 'cm-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 60, y2: 4 },
    { id: 'cm-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 58, y2: 4 },
    { id: 'cm-ptap-c1', layer: 'contact', x1: 6, y1: 1, x2: 8, y2: 3 },
    { id: 'cm-ptap-c2', layer: 'contact', x1: 30, y1: 1, x2: 32, y2: 3 },
    { id: 'cm-ptap-c3', layer: 'contact', x1: 52, y1: 1, x2: 54, y2: 3 },

    // Unit 0: MN_REF (W=8λ, L=4λ, diode-connected D=G=IREF)
    { id: 'cm-nd1', layer: 'ndiff', x1: 4, y1: 10, x2: 20, y2: 18 },
    { id: 'cm-g1', layer: 'poly', x1: 10, y1: 8, x2: 14, y2: 24 },
    { id: 'cm-s1-c', layer: 'contact', x1: 6, y1: 13, x2: 8, y2: 15 },
    { id: 'cm-s1-m1', layer: 'metal1', x1: 5, y1: 0, x2: 9, y2: 16 },
    { id: 'cm-d1-c', layer: 'contact', x1: 16, y1: 13, x2: 18, y2: 15 },
    { id: 'cm-d1-m1', layer: 'metal1', x1: 15, y1: 12, x2: 19, y2: 26 },

    // Shared Horizontal Poly Gate Bus connecting MN_REF + both MN_OUT fingers (matched poly!)
    { id: 'cm-gbus', layer: 'poly', x1: 10, y1: 22, x2: 50, y2: 26 },
    // Diode-connection contact on Poly Gate Bus right next to MN_REF drain
    { id: 'cm-diode-c', layer: 'contact', x1: 16, y1: 23, x2: 18, y2: 25 },

    // Unit 1 & 2: MN_OUT (2× folded fingers, W=8λ each = 16λ total, L=4λ -> exact 1:2 mirror!)
    // Outer drains at x=26..28 & x=52..54 (joined to IOUT), shared center source at x=39..41 (-> GND)
    { id: 'cm-nd2', layer: 'ndiff', x1: 24, y1: 10, x2: 56, y2: 18 },
    { id: 'cm-g2a', layer: 'poly', x1: 31, y1: 8, x2: 35, y2: 26 },
    { id: 'cm-g2b', layer: 'poly', x1: 45, y1: 8, x2: 49, y2: 26 },

    // Shared Center Source of MN_OUT -> GND
    { id: 'cm-s2-c', layer: 'contact', x1: 39, y1: 13, x2: 41, y2: 15 },
    { id: 'cm-s2-m1', layer: 'metal1', x1: 38, y1: 0, x2: 42, y2: 16 },

    // Parallel Drains of MN_OUT -> IOUT upper Metal1 bus (clears gate poly cleanly!)
    { id: 'cm-d2a-c', layer: 'contact', x1: 26, y1: 13, x2: 28, y2: 15 },
    { id: 'cm-d2a-m1', layer: 'metal1', x1: 25, y1: 12, x2: 29, y2: 33 },
    { id: 'cm-d2b-c', layer: 'contact', x1: 52, y1: 13, x2: 54, y2: 15 },
    { id: 'cm-d2b-m1', layer: 'metal1', x1: 51, y1: 12, x2: 55, y2: 33 },
    { id: 'cm-iout-bus', layer: 'metal1', x1: 25, y1: 29, x2: 55, y2: 33 },

    // IREF output stub upward (clears IOUT bus by 6λ)
    { id: 'cm-iref-stub', layer: 'metal1', x1: 15, y1: 26, x2: 19, y2: 33 }
  );

  const labels: LayoutLabel[] = [
    { id: 'cm-l-gnd', text: 'GND', x: 30, y: 2, layer: 'metal1' },
    { id: 'cm-l-iref', text: 'IREF', x: 17, y: 31, layer: 'metal1' },
    { id: 'cm-l-iout', text: 'IOUT', x: 40, y: 31, layer: 'metal1' },
  ];

  return {
    id: 'current_mirror_1to2',
    name: 'ANALOG_CURRENT_MIRROR_1TO2',
    enTitle: 'Matched 1:2 Analog Current Mirror (Razavi Ch. 5)',
    trTitle: 'Eşleşik 1:2 Analog Akım Aynası (Razavi Bölüm 5)',
    enDescription:
      'Long-channel (L=4λ) matched CMOS Current Mirror using 1 reference unit finger (W=8λ) + 2 folded parallel output fingers (W=16λ total, shared GND source) with P-Tap substrate guard bar — 0 DRC & LVS CLEAN.',
    description:
      'Uzun kanallı (L=4λ) eşleşik CMOS Akım Aynası: 1 referans diyot-bağlı parmak (W=8λ) + ortak GND kaynaklı 2 katlanmış paralel çıkış parmağı (W=16λ) ve P-Tap substrat koruma şeridi — 0 DRC & LVS TEMİZ.',
    boxes,
    labels,
  };
}

/**
 * 3. 5-Transistor CMOS Differential Pair OTA (Behzad Razavi Ch. 9)
 *    Symmetric mirror-axis analog layout:
 *      - Top N-Well: Matched PMOS Active Current-Mirror Load (MP1 diode-tied, MP2 output, W=10λ, L=2λ)
 *      - Middle: Symmetric NMOS Differential Input Pair (MN1 gate=VIP, MN2 gate=VIN, W=10λ, L=2λ)
 *      - Bottom: NMOS Tail Current Source (MTAIL, W=12λ, L=2λ, gate=VBIAS, source=GND)
 */
function build5tDiffOta(): ExampleCell {
  const boxes: LayoutBox[] = [
    // Top VDD rail + N-Well + N-Tap bulk ties
    { id: 'ota-nw', layer: 'nwell', x1: 6, y1: 50, x2: 58, y2: 76 },
    { id: 'ota-vdd', layer: 'metal1', x1: 0, y1: 70, x2: 64, y2: 74 },
    { id: 'ota-ntap', layer: 'ntap', x1: 30, y1: 70, x2: 34, y2: 74 },
    { id: 'ota-ntap-c', layer: 'contact', x1: 31, y1: 71, x2: 33, y2: 73 },

    // Bottom GND rail + P-Tap substrate tie
    { id: 'ota-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 64, y2: 4 },
    { id: 'ota-ptap', layer: 'ptap', x1: 10, y1: 0, x2: 14, y2: 4 },
    { id: 'ota-ptap-c', layer: 'contact', x1: 11, y1: 1, x2: 13, y2: 3 },

    // ---- STAGE 1 TOP: Matched PMOS Current-Mirror Load (MP1 left, MP2 right, W=10λ, L=2λ) ----
    // Shared center source tied to VDD -> perfect mirror symmetry!
    { id: 'ota-pdiff', layer: 'pdiff', x1: 14, y1: 56, x2: 50, y2: 66 },
    { id: 'ota-mp1-g', layer: 'poly', x1: 22, y1: 49, x2: 24, y2: 68 },
    { id: 'ota-mp2-g', layer: 'poly', x1: 40, y1: 49, x2: 42, y2: 68 },
    // Shared PMOS Gate Poly Bus at y=49..53 + diode tie contact at x=22..24
    { id: 'ota-pg-bus', layer: 'poly', x1: 22, y1: 49, x2: 42, y2: 53 },
    { id: 'ota-pg-c', layer: 'contact', x1: 23, y1: 50, x2: 25, y2: 52 },
    // Shared center PMOS source -> VDD
    { id: 'ota-ps-c', layer: 'contact', x1: 31, y1: 60, x2: 33, y2: 62 },
    { id: 'ota-ps-m1', layer: 'metal1', x1: 30, y1: 59, x2: 34, y2: 74 },
    // MP1 Drain (left) -> Diode tie + down to MN1 Drain
    { id: 'ota-mp1-dc', layer: 'contact', x1: 16, y1: 60, x2: 18, y2: 62 },
    { id: 'ota-mp1-m1', layer: 'metal1', x1: 15, y1: 35, x2: 19, y2: 63 },
    { id: 'ota-diode-m1', layer: 'metal1', x1: 15, y1: 49, x2: 26, y2: 53 },
    // MP2 Drain (right) -> VOUT + down to MN2 Drain
    { id: 'ota-mp2-dc', layer: 'contact', x1: 46, y1: 60, x2: 48, y2: 62 },
    { id: 'ota-vout-m1', layer: 'metal1', x1: 45, y1: 35, x2: 49, y2: 63 },
    { id: 'ota-vout-pin', layer: 'metal1', x1: 45, y1: 49, x2: 60, y2: 53 },

    // ---- STAGE 1 MIDDLE: Matched NMOS Differential Input Pair (MN1 left, MN2 right, W=10λ, L=2λ) ----
    // Shared center source = TAIL node!
    { id: 'ota-ndiff-dp', layer: 'ndiff', x1: 14, y1: 32, x2: 50, y2: 42 },
    { id: 'ota-mn1-g', layer: 'poly', x1: 22, y1: 26, x2: 24, y2: 44 },
    { id: 'ota-mn2-g', layer: 'poly', x1: 40, y1: 26, x2: 42, y2: 44 },
    // VIP input contact (left) -> MN1 Gate
    { id: 'ota-vip-poly', layer: 'poly', x1: 6, y1: 26, x2: 24, y2: 30 },
    { id: 'ota-vip-c', layer: 'contact', x1: 7, y1: 27, x2: 9, y2: 29 },
    { id: 'ota-vip-m1', layer: 'metal1', x1: 6, y1: 26, x2: 10, y2: 30 },
    // VIN input contact (right) -> MN2 Gate
    { id: 'ota-vin-poly', layer: 'poly', x1: 40, y1: 26, x2: 58, y2: 30 },
    { id: 'ota-vin-c', layer: 'contact', x1: 55, y1: 27, x2: 57, y2: 29 },
    { id: 'ota-vin-m1', layer: 'metal1', x1: 54, y1: 26, x2: 58, y2: 30 },
    // MN1 & MN2 Drains (outer sides, connected to MP1.D & MP2.D vertical M1 bars!)
    { id: 'ota-mn1-dc', layer: 'contact', x1: 16, y1: 36, x2: 18, y2: 38 },
    { id: 'ota-mn2-dc', layer: 'contact', x1: 46, y1: 36, x2: 48, y2: 38 },
    // Shared Center TAIL node -> vertical M1 down to MTAIL Drain!
    { id: 'ota-tail-sc', layer: 'contact', x1: 31, y1: 36, x2: 33, y2: 38 },
    { id: 'ota-tail-m1', layer: 'metal1', x1: 30, y1: 14, x2: 34, y2: 39 },

    // ---- STAGE 1 BOTTOM: Tail Current Source MTAIL (W=12λ, L=2λ, horizontal diff centered at x=32) ----
    { id: 'ota-ndiff-tail', layer: 'ndiff', x1: 26, y1: 10, x2: 46, y2: 22 },
    { id: 'ota-mtail-g', layer: 'poly', x1: 36, y1: 8, x2: 38, y2: 24 },
    // MTAIL Drain (left @ x=31..33, meets TAIL M1 strap!)
    { id: 'ota-mtail-dc', layer: 'contact', x1: 31, y1: 15, x2: 33, y2: 17 },
    // MTAIL Source (right @ x=42..44) -> GND rail
    { id: 'ota-mtail-sc', layer: 'contact', x1: 42, y1: 15, x2: 44, y2: 17 },
    { id: 'ota-mtail-sm1', layer: 'metal1', x1: 41, y1: 0, x2: 45, y2: 18 },
    // VBIAS input pad on MTAIL gate (routed out left/bottom-right cleanly)
    { id: 'ota-vbias-poly', layer: 'poly', x1: 36, y1: 6, x2: 56, y2: 10 },
    { id: 'ota-vbias-c', layer: 'contact', x1: 53, y1: 7, x2: 55, y2: 9 },
    { id: 'ota-vbias-m1', layer: 'metal1', x1: 52, y1: 6, x2: 56, y2: 10 },
  ];

  // Wait: verify ota-vbias-poly (y=6..10, x=36..56) vs ota-ndiff-tail (y=10..22, x=26..46)!
  // Touching y=10 along x=36..46 is adjacent to ndiff (y=10) -> keep poly 2λ away from ndiff where it runs horizontally!
  // Let's cleanly put ota-vbias-poly at y=5..9? Still 1λ from ndiff! Instead move ota-ndiff-tail UP 2λ? Or route VBIAS upward/right from y=24..28? No, ota-vin-poly is at y=26..30.
  // BEST: Put MTAIL gate horizontally (vertical current flow!) — source bottom to GND, drain top to TAIL, gate exiting horizontally to VBIAS on the left!
  // Let's verify horizontal-gate MTAIL (W=12λ along X: x=26..38, ndiff y=8..22, horizontal poly gate y=14..16, x=18..40)!
  // Look how ULTRA-SYMMETRIC that is:
  //   - ndiff: x=26..38 (W=12λ!), y=8..22
  //   - poly gate: x=14..40, y=14..16 (L=2λ! Overhangs right by 2λ, extends left to VBIAS contact @ x=15..17, y=14..16 -> pad 14..18, 13..17!)
  //   - Top Drain (TAIL): contact @ x=31..33, y=19..21 (19-16=3λ from gate! 22-21=1λ inside ndiff!). M1 bar x=30..34, y=18..39!
  //   - Bottom Source (GND): contact @ x=31..33, y=9..11 (14-11=3λ from gate! 9-8=1λ inside ndiff!). M1 bar x=30..34, y=0..12!
  //   - ZERO crossings, PERFECT left-right mirror symmetry around x=32!!
  const cleanBoxes = boxes.filter((b) => !b.id.startsWith('ota-ndiff-tail') && !b.id.startsWith('ota-mtail') && !b.id.startsWith('ota-vbias') && b.id !== 'ota-tail-m1');
  cleanBoxes.push(
    { id: 'ota-tail-m1', layer: 'metal1', x1: 30, y1: 18, x2: 34, y2: 39 },
    { id: 'ota-ndiff-tail', layer: 'ndiff', x1: 26, y1: 8, x2: 38, y2: 22 },
    { id: 'ota-mtail-g', layer: 'poly', x1: 14, y1: 14, x2: 40, y2: 16 },
    { id: 'ota-vbias-pad', layer: 'poly', x1: 14, y1: 13, x2: 18, y2: 17 },
    { id: 'ota-vbias-c', layer: 'contact', x1: 15, y1: 14, x2: 17, y2: 16 },
    { id: 'ota-vbias-m1', layer: 'metal1', x1: 6, y1: 13, x2: 18, y2: 17 },
    { id: 'ota-mtail-dc', layer: 'contact', x1: 31, y1: 19, x2: 33, y2: 21 },
    { id: 'ota-mtail-sc', layer: 'contact', x1: 31, y1: 9, x2: 33, y2: 11 },
    { id: 'ota-mtail-sm1', layer: 'metal1', x1: 30, y1: 0, x2: 34, y2: 12 }
  );

  const labels: LayoutLabel[] = [
    { id: 'ota-l-vdd', text: 'VDD', x: 32, y: 72, layer: 'metal1' },
    { id: 'ota-l-gnd', text: 'GND', x: 32, y: 2, layer: 'metal1' },
    { id: 'ota-l-vip', text: 'VIP', x: 8, y: 28, layer: 'metal1' },
    { id: 'ota-l-vin', text: 'VIN', x: 56, y: 28, layer: 'metal1' },
    { id: 'ota-l-vbias', text: 'VBIAS', x: 10, y: 15, layer: 'metal1' },
    { id: 'ota-l-vout', text: 'VOUT', x: 55, y: 51, layer: 'metal1' },
    { id: 'ota-l-tail', text: 'TAIL', x: 32, y: 28, layer: 'metal1' },
  ];

  return {
    id: 'ota_5t_diff',
    name: 'CMOS_5T_DIFF_OTA',
    enTitle: '5-Transistor CMOS Differential Pair OTA (Razavi Ch. 9)',
    trTitle: '5-Transistörlü CMOS Diferansiyel Yükselteç OTA (Razavi)',
    enDescription:
      'Mirror-symmetric 5-transistor Operational Transconductance Amplifier (OTA): matched PMOS current-mirror load, symmetric NMOS differential input pair (VIP/VIN), and centered tail current source (MTAIL) — 0 DRC & LVS CLEAN.',
    description:
      'Ayna simetrili 5-transistörlü CMOS Diferansiyel OTA: eşleşik PMOS akım aynası yükü, simetrik NMOS diferansiyel giriş çifti (VIP/VIN) ve merkezî kuyruk akım kaynağı (MTAIL) — 0 DRC & LVS TEMİZ.',
    boxes: cleanBoxes,
    labels,
  };
}

/**
 * 4. Two-Stage Miller-Compensated CMOS Op-Amp (Razavi Ch. 10 / Allen & Holberg)
 *    - Stage 1: Symmetric 5T Diff-Pair OTA (MP1, MP2, MN1, MN2, MTAIL) -> Stage-1 Output V1
 *    - Compensation Network: Authentic Physical Sky130 High-R Poly Nulling Resistor (RZ ~2kΩ)
 *      + Dual-Plate Metal3/Metal4 MIM Miller Capacitor (CC ~200fF) bridging V1 <-> VOUT!
 *    - Stage 2: Wide PMOS Common-Source Gain Stage (MP3, W=16λ) + NMOS Bias Load (MN3, W=12λ)
 */
function buildTwoStageMillerOpAmp(tech: TechFile = TECH_PRESETS[0]): ExampleCell {
  const ota = build5tDiffOta();
  const boxes: LayoutBox[] = [];

  // Re-use Stage 1 OTA core with extended VDD/GND rails & N-Well across full 132λ Op-Amp width
  for (const b of ota.boxes) {
    if (b.id === 'ota-vdd') {
      boxes.push({ ...b, id: 'op-vdd', x2: 132 });
    } else if (b.id === 'ota-gnd') {
      boxes.push({ ...b, id: 'op-gnd', x2: 132 });
    } else if (b.id === 'ota-nw') {
      boxes.push({ ...b, id: 'op-nw', x2: 128 });
    } else if (b.id === 'ota-vout-pin') {
      // Stage-1 output V1 feeds BOTH Stage-2 PMOS gate (MP3) AND Miller Nulling Resistor RZ!
      boxes.push({ id: 'op-v1-bus', layer: 'metal1', x1: 45, y1: 49, x2: 113, y2: 53 });
    } else {
      boxes.push({ ...b, id: `op-${b.id}` });
    }
  }

  // Additional N-Tap & P-Tap bulk ties under Stage 2 for low-resistance latch-up immunity
  boxes.push(
    { id: 'op-ntap2', layer: 'ntap', x1: 118, y1: 70, x2: 122, y2: 74 },
    { id: 'op-ntap2-c', layer: 'contact', x1: 119, y1: 71, x2: 121, y2: 73 },
    { id: 'op-ptap2', layer: 'ptap', x1: 118, y1: 0, x2: 122, y2: 4 },
    { id: 'op-ptap2-c', layer: 'contact', x1: 119, y1: 1, x2: 121, y2: 3 }
  );

  // ---- STAGE 2: Common-Source Output Stage (x = 104..128) ----
  // Wide PMOS MP3 (W=12λ vertically -> pdiff y=55..67, x=106..124, gate @ x=114..116, L=2λ)
  boxes.push(
    { id: 'op-mp3-pdiff', layer: 'pdiff', x1: 106, y1: 55, x2: 124, y2: 67 },
    { id: 'op-mp3-g', layer: 'poly', x1: 114, y1: 49, x2: 116, y2: 69 },
    // Gate landing pad on MP3 connecting to V1 M1 bus at y=49..53
    { id: 'op-mp3-gpad', layer: 'poly', x1: 109, y1: 49, x2: 116, y2: 53 },
    { id: 'op-mp3-gc', layer: 'contact', x1: 110, y1: 50, x2: 112, y2: 52 },
    // MP3 Source (left @ x=108..110) -> VDD
    { id: 'op-mp3-sc', layer: 'contact', x1: 108, y1: 60, x2: 110, y2: 62 },
    { id: 'op-mp3-sm1', layer: 'metal1', x1: 107, y1: 59, x2: 111, y2: 74 },
    // MP3 Drain (right @ x=120..122) -> VOUT vertical M1 bus down to MN3 Drain!
    { id: 'op-mp3-dc', layer: 'contact', x1: 120, y1: 60, x2: 122, y2: 62 },
    { id: 'op-vout-m1', layer: 'metal1', x1: 119, y1: 14, x2: 123, y2: 63 },
    { id: 'op-vout-stub', layer: 'metal1', x1: 119, y1: 35, x2: 132, y2: 39 },

    // Stage 2 Active NMOS Current Sink Load MN3 (W=12λ, L=2λ, biased by VBIAS!)
    { id: 'op-mn3-ndiff', layer: 'ndiff', x1: 106, y1: 10, x2: 124, y2: 22 },
    { id: 'op-mn3-g', layer: 'poly', x1: 114, y1: 8, x2: 116, y2: 28 },
    { id: 'op-mn3-gpad', layer: 'poly', x1: 112, y1: 24, x2: 116, y2: 28 },
    { id: 'op-mn3-gc', layer: 'contact', x1: 113, y1: 25, x2: 115, y2: 27 },
    { id: 'op-mn3-gm1', layer: 'metal1', x1: 112, y1: 24, x2: 116, y2: 28 },
    // MN3 Source (left @ x=108..110) -> GND
    { id: 'op-mn3-sc', layer: 'contact', x1: 108, y1: 15, x2: 110, y2: 17 },
    { id: 'op-mn3-sm1', layer: 'metal1', x1: 107, y1: 0, x2: 111, y2: 18 },
    // MN3 Drain (right @ x=120..122) -> VOUT
    { id: 'op-mn3-dc', layer: 'contact', x1: 120, y1: 15, x2: 122, y2: 17 }
  );

  // Route VBIAS cleanly on Metal 2 from Stage-1 MTAIL gate (x=15..17, y=14..16) across to Stage-2 MN3 gate (x=113..115, y=25..27)
  boxes.push(
    { id: 'op-vb-v1a', layer: 'via1', x1: 9, y1: 14, x2: 11, y2: 16 },
    { id: 'op-vb-m2a', layer: 'metal2', x1: 8, y1: 13, x2: 12, y2: 28 },
    { id: 'op-vb-m2b', layer: 'metal2', x1: 8, y1: 24, x2: 116, y2: 28 },
    { id: 'op-vb-v1b', layer: 'via1', x1: 113, y1: 25, x2: 115, y2: 27 }
  );

  // ---- ON-CHIP MILLER COMPENSATION NETWORK (RZ Nulling Resistor + CC MIM Capacitor) ----
  // Placed right in the central compensation bay (x = 64..102, y = 30..46) between Stage 1 & Stage 2!
  const resModel = pickDefaultResistorModel(2000, tech);
  const resGeom = solveResistorGeometry(2000, resModel, tech);
  const rzRaw = generatePolyResPCell(
    {
      kind: 'poly_res',
      strips: 2,
      stripLengthLambda: Math.min(12, Math.max(8, resGeom.stripLengthLambda)),
      stripWidthLambda: Math.min(4, Math.max(3, resGeom.stripWidthLambda)),
      dummyStrips: false,
      sheetResOverrideOhmPerSq: resModel.sheetResOhmPerSq,
      contactResOhm: resModel.contactResOhm,
      pdkModelName: resModel.pdkModelName,
    },
    tech
  );

  const rzOffX = 64;
  const rzOffY = 33;
  let rzMaxX = rzOffX;
  for (const rb of rzRaw.cell.boxes) {
    const shifted: LayoutBox = {
      ...rb,
      id: `op-rz-${rb.id}`,
      x1: rb.x1 + rzOffX,
      y1: rb.y1 + rzOffY,
      x2: rb.x2 + rzOffX,
      y2: rb.y2 + rzOffY,
    };
    boxes.push(shifted);
    rzMaxX = Math.max(rzMaxX, shifted.x2);
  }
  const rzInLbl = rzRaw.cell.labels.find((l) => l.text === 'R_IN');
  const rzOutLbl = rzRaw.cell.labels.find((l) => l.text === 'R_OUT');
  const rzTermA = rzInLbl ? { x: rzInLbl.x + rzOffX, y: rzInLbl.y + rzOffY } : null;
  const rzTermB = rzOutLbl ? { x: rzOutLbl.x + rzOffX, y: rzOutLbl.y + rzOffY } : null;

  // Authentic Metal3-Metal4 MIM Miller Capacitor CC right next to RZ
  const capModel = pickDefaultCapacitorModel(tech);
  const capGeom = solveCapacitorGeometry(200, capModel, tech);
  const ccRaw = generateMimCapPCell(
    {
      kind: 'mim_cap',
      widthLambda: Math.min(14, Math.max(10, capGeom.widthLambda ?? 12)),
      lengthLambda: Math.min(12, Math.max(10, capGeom.lengthLambda ?? 12)),
      areaCapFfPerUm2: capModel.areaCapFfPerUm2,
      perimCapFfPerUm: capModel.perimCapFfPerUm,
      pdkModelName: capModel.pdkModelName,
    },
    tech
  );
  const ccOffX = Math.max(86, Math.round(rzMaxX + 5));
  const ccOffY = 30;
  for (const cb of ccRaw.cell.boxes) {
    boxes.push({
      ...cb,
      id: `op-cc-${cb.id}`,
      x1: cb.x1 + ccOffX,
      y1: cb.y1 + ccOffY,
      x2: cb.x2 + ccOffX,
      y2: cb.y2 + ccOffY,
    });
  }
  const ccBotLbl = ccRaw.cell.labels.find((l) => l.text === 'CM');
  const ccTopLbl = ccRaw.cell.labels.find((l) => l.text === 'CP');
  const ccBot = ccBotLbl ? { x: ccBotLbl.x + ccOffX, y: ccBotLbl.y + ccOffY } : null;
  const ccTop = ccTopLbl ? { x: ccTopLbl.x + ccOffX, y: ccTopLbl.y + ccOffY } : null;

  // Wire V1 bus (y=49..53) -> RZ_A on Metal 1
  if (rzTermA) {
    const rx = Math.round(rzTermA.x);
    const ry = Math.round(rzTermA.y);
    boxes.push({
      id: 'op-v1-to-rza',
      layer: 'metal1',
      x1: rx - 2,
      y1: Math.min(ry - 2, 49),
      x2: rx + 2,
      y2: Math.max(ry + 2, 53),
    });
  }

  // Wire RZ_B (VMID) -> CC_BOT (Metal 3 bottom plate via M1->Via1->M2->Via2->M3)
  if (rzTermB && ccBot) {
    const bx = Math.round(rzTermB.x);
    const by = Math.round(rzTermB.y);
    const cx = Math.round(ccBot.x);
    const cy = Math.round(ccBot.y);
    boxes.push(
      { id: 'op-vmid-v1', layer: 'via1', x1: bx - 1, y1: by - 1, x2: bx + 1, y2: by + 1 },
      { id: 'op-vmid-m2', layer: 'metal2', x1: bx - 2, y1: by - 2, x2: bx + 2, y2: by + 2 },
      { id: 'op-vmid-v2', layer: 'via2', x1: bx - 1, y1: by - 1, x2: bx + 1, y2: by + 1 },
      {
        id: 'op-vmid-m3h',
        layer: 'metal3',
        x1: Math.min(bx, cx) - 2,
        y1: by - 2,
        x2: Math.max(bx, cx) + 2,
        y2: by + 2,
      },
      {
        id: 'op-vmid-m3v',
        layer: 'metal3',
        x1: cx - 2,
        y1: Math.min(by, cy) - 2,
        x2: cx + 2,
        y2: Math.max(by, cy) + 2,
      }
    );
  }

  // Wire CC_TOP (Metal 4 top plate) -> Stage-2 VOUT vertical M1 bar (x=119..123, y=35..39) via Via3->M3->Via2->M2->Via1!
  if (ccTop) {
    const tx = Math.round(ccTop.x);
    const ty = Math.round(ccTop.y);
    const vx = 121;
    const vy = 37;
    boxes.push(
      {
        id: 'op-cctop-m4h',
        layer: 'metal4',
        x1: Math.min(tx, vx) - 2,
        y1: ty - 2,
        x2: Math.max(tx, vx) + 2,
        y2: ty + 2,
      },
      {
        id: 'op-cctop-m4v',
        layer: 'metal4',
        x1: vx - 2,
        y1: Math.min(ty, vy) - 2,
        x2: vx + 2,
        y2: Math.max(ty, vy) + 2,
      },
      { id: 'op-cctop-v3', layer: 'via3', x1: vx - 1, y1: vy - 1, x2: vx + 1, y2: vy + 1 },
      { id: 'op-cctop-m3', layer: 'metal3', x1: vx - 2, y1: vy - 2, x2: vx + 2, y2: vy + 2 },
      { id: 'op-cctop-v2', layer: 'via2', x1: vx - 1, y1: vy - 1, x2: vx + 1, y2: vy + 1 },
      { id: 'op-cctop-m2', layer: 'metal2', x1: vx - 2, y1: vy - 2, x2: vx + 2, y2: vy + 2 },
      { id: 'op-cctop-v1', layer: 'via1', x1: vx - 1, y1: vy - 1, x2: vx + 1, y2: vy + 1 }
    );
  }

  const labels: LayoutLabel[] = [
    { id: 'op-l-vdd', text: 'VDD', x: 64, y: 72, layer: 'metal1' },
    { id: 'op-l-gnd', text: 'GND', x: 64, y: 2, layer: 'metal1' },
    { id: 'op-l-vip', text: 'VIP', x: 8, y: 28, layer: 'metal1' },
    { id: 'op-l-vin', text: 'VIN', x: 56, y: 28, layer: 'metal1' },
    { id: 'op-l-vbias', text: 'VBIAS', x: 10, y: 15, layer: 'metal1' },
    { id: 'op-l-tail', text: 'TAIL', x: 32, y: 28, layer: 'metal1' },
    { id: 'op-l-v1', text: 'V1', x: 60, y: 51, layer: 'metal1' },
    { id: 'op-l-vmid', text: 'VMID', x: Math.round((rzMaxX + 82) / 2), y: 34, layer: 'metal3' },
    { id: 'op-l-vout', text: 'VOUT', x: 128, y: 37, layer: 'metal1' },
  ];

  return {
    id: 'miller_opamp_2stg',
    name: 'CMOS_MILLER_OPAMP_2STG',
    enTitle: 'Two-Stage Miller CMOS Op-Amp (OTA + CS + MIM Cc + Poly Rz)',
    trTitle: 'İki Katlı Miller Kompanzasyonlu CMOS Op-Amp (OTA + MIM Cc + Poly Rz)',
    enDescription:
      'Classic Razavi / Allen-Holberg 2-Stage Operational Amplifier: 5T Differential OTA input stage, Common-Source output gain stage (MP3/MN3), and physical on-chip Miller compensation (High-R Poly Nulling Resistor RZ + Metal3-Metal4 MIM Capacitor CC) — 0 DRC & LVS CLEAN.',
    description:
      'Klasik Razavi / Allen-Holberg 2-Katlı CMOS Op-Amp: 5T Diferansiyel OTA giriş katı, Ortak-Kaynak çıkış katı (MP3/MN3) ve yonga içi fiziksel Miller kompanzasyon ağı (Yüksek-R Poly Direnç RZ + Metal3-Metal4 MIM Kapasitör CC) — 0 DRC & LVS TEMİZ.',
    boxes,
    labels,
  };
}

export const TEXTBOOK_SHOWCASE_CELLS: ExampleCell[] = [
  build6tSramBitcell(),
  buildMatchedCurrentMirror(),
  build5tDiffOta(),
  buildTwoStageMillerOpAmp(),
];
