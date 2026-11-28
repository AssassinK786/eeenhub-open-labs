import { CellDefinition, CellInstance, LayoutBox, LayoutLabel } from '../types/vlsi';
import { TEXTBOOK_SHOWCASE_CELLS } from './showcaseLayouts';
import { CPU_AND_CHIP_SHOWCASE_CELLS } from './cpuAndChipLayouts';

export interface ExampleCell {
  id: string;
  name: string;
  category?: 'digital' | 'analog' | 'cpu_chip' | 'blank';
  enTitle: string;
  trTitle: string;
  enDescription: string;
  description: string;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  /** Optional true hierarchical instances & cell definitions (Edit-in-Place + SREF/AREF GDSII) */
  instances?: CellInstance[];
  cellLibrary?: Record<string, CellDefinition>;
}

const BASE_EXAMPLE_CELLS: ExampleCell[] = [
  {
    id: 'cmos_inverter',
    name: 'CMOS_INVERTER',
    enTitle: 'CMOS Inverter (NOT Gate)',
    trTitle: 'CMOS Evirici (NOT Kapısı - Inverter)',
    enDescription:
      'Standard CMOS Inverter: Wn=6λ, Wp=8λ, L=2λ. Complete with N-Well, N-Tap (VDD), P-Tap (GND), and input/output contacts (0 DRC errors).',
    description:
      'Klasik CMOS Inverter: Wn=6λ, Wp=8λ, L=2λ. N-Well, N-Tap (VDD), P-Tap (GND) ve giriş/çıkış kontakları tam ve DRC hatasız.',
    boxes: [
      { id: 'inv-nw', layer: 'nwell', x1: 0, y1: 18, x2: 26, y2: 40 },
      { id: 'inv-m1-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 26, y2: 4 },
      { id: 'inv-m1-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 26, y2: 38 },
      { id: 'inv-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'inv-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'inv-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
      { id: 'inv-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
      { id: 'inv-ndiff', layer: 'ndiff', x1: 8, y1: 7, x2: 20, y2: 13 },
      { id: 'inv-pdiff', layer: 'pdiff', x1: 8, y1: 24, x2: 20, y2: 32 },
      { id: 'inv-poly-gate', layer: 'poly', x1: 13, y1: 5, x2: 15, y2: 34 },
      { id: 'inv-poly-in', layer: 'poly', x1: 3, y1: 15, x2: 15, y2: 19 },
      { id: 'inv-in-c', layer: 'contact', x1: 4, y1: 16, x2: 6, y2: 18 },
      { id: 'inv-in-m1', layer: 'metal1', x1: 2, y1: 15, x2: 7, y2: 19 },
      { id: 'inv-ns-c', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
      { id: 'inv-ns-m1', layer: 'metal1', x1: 8, y1: 0, x2: 12, y2: 12 },
      { id: 'inv-ps-c', layer: 'contact', x1: 9, y1: 27, x2: 11, y2: 29 },
      { id: 'inv-ps-m1', layer: 'metal1', x1: 8, y1: 26, x2: 12, y2: 38 },
      { id: 'inv-nd-c', layer: 'contact', x1: 17, y1: 9, x2: 19, y2: 11 },
      { id: 'inv-pd-c', layer: 'contact', x1: 17, y1: 27, x2: 19, y2: 29 },
      { id: 'inv-out-m1', layer: 'metal1', x1: 16, y1: 8, x2: 22, y2: 30 },
    ],
    labels: [
      { id: 'lbl-vdd', text: 'VDD', x: 3, y: 36, layer: 'metal1' },
      { id: 'lbl-gnd', text: 'GND', x: 3, y: 2, layer: 'metal1' },
      { id: 'lbl-in', text: 'IN', x: 4, y: 17, layer: 'metal1' },
      { id: 'lbl-out', text: 'OUT', x: 19, y: 18, layer: 'metal1' },
    ],
  },
  {
    id: 'cmos_nand2',
    name: 'CMOS_NAND2',
    enTitle: '2-Input CMOS NAND Gate (NAND2)',
    trTitle: '2-Girişli CMOS NAND Kapısı (NAND2)',
    enDescription:
      '2-input NAND gate with 2 series NMOS (shared diffusion) and 2 parallel PMOS transistors (Inputs: A, B; Output: Y).',
    description:
      'Seri bağlı 2 NMOS (ortak difüzyonlu) ve paralel bağlı 2 PMOS transistörden oluşan 2-girişli NAND kapısı (Girişler: A, B; Çıkış: Y).',
    boxes: [
      { id: 'n2-nw', layer: 'nwell', x1: 0, y1: 18, x2: 34, y2: 42 },
      { id: 'n2-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 34, y2: 4 },
      { id: 'n2-vdd', layer: 'metal1', x1: 0, y1: 36, x2: 34, y2: 40 },
      { id: 'n2-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'n2-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'n2-ntap', layer: 'ntap', x1: 2, y1: 36, x2: 6, y2: 40 },
      { id: 'n2-ntap-c', layer: 'contact', x1: 3, y1: 37, x2: 5, y2: 39 },
      { id: 'n2-ndiff', layer: 'ndiff', x1: 8, y1: 7, x2: 28, y2: 13 },
      { id: 'n2-pdiff', layer: 'pdiff', x1: 8, y1: 24, x2: 28, y2: 32 },
      { id: 'n2-poly-a', layer: 'poly', x1: 13, y1: 5, x2: 15, y2: 34 },
      { id: 'n2-poly-b', layer: 'poly', x1: 21, y1: 5, x2: 23, y2: 34 },
      { id: 'n2-ns-c', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
      { id: 'n2-ns-m1', layer: 'metal1', x1: 8, y1: 0, x2: 12, y2: 12 },
      { id: 'n2-ps1-c', layer: 'contact', x1: 9, y1: 27, x2: 11, y2: 29 },
      { id: 'n2-ps1-m1', layer: 'metal1', x1: 8, y1: 26, x2: 12, y2: 40 },
      { id: 'n2-ps2-c', layer: 'contact', x1: 25, y1: 27, x2: 27, y2: 29 },
      { id: 'n2-ps2-m1', layer: 'metal1', x1: 24, y1: 26, x2: 28, y2: 40 },
      { id: 'n2-pd-c', layer: 'contact', x1: 17, y1: 27, x2: 19, y2: 29 },
      { id: 'n2-nd-c', layer: 'contact', x1: 25, y1: 9, x2: 27, y2: 11 },
      { id: 'n2-out-m1-v1', layer: 'metal1', x1: 16, y1: 16, x2: 20, y2: 30 },
      { id: 'n2-out-m1-h', layer: 'metal1', x1: 16, y1: 16, x2: 28, y2: 19 },
      { id: 'n2-out-m1-v2', layer: 'metal1', x1: 24, y1: 8, x2: 28, y2: 19 },
    ],
    labels: [
      { id: 'n2-l-vdd', text: 'VDD', x: 3, y: 38, layer: 'metal1' },
      { id: 'n2-l-gnd', text: 'GND', x: 3, y: 2, layer: 'metal1' },
      { id: 'n2-l-a', text: 'A', x: 14, y: 15, layer: 'poly' },
      { id: 'n2-l-b', text: 'B', x: 22, y: 6, layer: 'poly' },
      { id: 'n2-l-y', text: 'Y', x: 26, y: 17, layer: 'metal1' },
    ],
  },
  {
    id: 'single_nmos',
    name: 'NMOS_TEST',
    enTitle: 'Single NMOS (Hand-Calculation Test Cell)',
    trTitle: 'Tekil NMOS Transistör (El Hesabı Doğrulama Hücresi)',
    enDescription:
      'Single NMOS for verifying W, L, AD, AS, PD, PS hand calculations: W=8λ, L=2λ, S/D extensions 5λ×8λ (AD=AS=40λ², PD=PS=18λ).',
    description:
      'El ile W, L, AD, AS, PD, PS hesaplarını doğrulamak için tek bir NMOS: W=8λ, L=2λ, Source ve Drain uzantıları 5λ×8λ (AD=AS=40λ², PD=PS=18λ).',
    boxes: [
      { id: 'sn-ptap', layer: 'ptap', x1: 2, y1: 2, x2: 6, y2: 6 },
      { id: 'sn-ptap-c', layer: 'contact', x1: 3, y1: 3, x2: 5, y2: 5 },
      { id: 'sn-gnd-m1', layer: 'metal1', x1: 2, y1: 2, x2: 6, y2: 6 },
      { id: 'sn-ndiff', layer: 'ndiff', x1: 10, y1: 6, x2: 22, y2: 14 },
      { id: 'sn-poly', layer: 'poly', x1: 15, y1: 3, x2: 17, y2: 18 },
      { id: 'sn-sc', layer: 'contact', x1: 11, y1: 9, x2: 13, y2: 11 },
      { id: 'sn-sm1', layer: 'metal1', x1: 10, y1: 8, x2: 14, y2: 12 },
      { id: 'sn-dc', layer: 'contact', x1: 19, y1: 9, x2: 21, y2: 11 },
      { id: 'sn-dm1', layer: 'metal1', x1: 18, y1: 8, x2: 22, y2: 12 },
    ],
    labels: [
      { id: 'sn-l-gnd', text: 'GND', x: 4, y: 4, layer: 'metal1' },
      { id: 'sn-l-s', text: 'SOURCE', x: 12, y: 10, layer: 'metal1' },
      { id: 'sn-l-g', text: 'GATE', x: 16, y: 17, layer: 'poly' },
      { id: 'sn-l-d', text: 'DRAIN', x: 20, y: 10, layer: 'metal1' },
    ],
  },
  {
    id: 'full_chip_padframe',
    name: 'FULL_CHIP_INVERTER_IC',
    enTitle: 'Mini Full-Chip IC (Bond Pads + ESD Diodes + Power Rings + Core)',
    trTitle: 'Mini Tam-Çip Tümdevre (Bond Pad + ESD Diyotları + Güç Halkaları + Çekirdek)',
    enDescription:
      'Complete miniature IC die with 4 stacked M1-M3 Bond Pads (PAD_VDD, PAD_GND, PAD_IN, PAD_OUT), VDD/GND power distribution rails, input ESD protection diodes (P+/N-Well & N+/P-Sub clamps), and CMOS Inverter core (0 DRC errors).',
    description:
      '4 adet çok katmanlı M1-M3 Bond Pad (PAD_VDD, PAD_GND, PAD_IN, PAD_OUT), VDD/GND güç hatları, giriş ESD koruma diyotları ve CMOS Inverter çekirdeğinden oluşan tam çip yerleşimi (0 DRC hatası).',
    boxes: [
      // N-Well covering PMOS Core + Upper ESD P+/N-Well Clamp Diode
      { id: 'fc-nw', layer: 'nwell', x1: 12, y1: 32, x2: 50, y2: 56 },

      // Top VDD & Bottom GND Power Distribution Rails (Metal 1 + Metal 2 reinforced)
      { id: 'fc-vdd-m1', layer: 'metal1', x1: 14, y1: 48, x2: 52, y2: 52 },
      { id: 'fc-vdd-m2', layer: 'metal2', x1: 14, y1: 48, x2: 52, y2: 52 },
      { id: 'fc-vdd-v1L', layer: 'via1', x1: 16, y1: 49, x2: 18, y2: 51 },
      { id: 'fc-vdd-v1R', layer: 'via1', x1: 48, y1: 49, x2: 50, y2: 51 },

      { id: 'fc-gnd-m1', layer: 'metal1', x1: 14, y1: 14, x2: 52, y2: 18 },
      { id: 'fc-gnd-m2', layer: 'metal2', x1: 14, y1: 14, x2: 52, y2: 18 },
      { id: 'fc-gnd-v1L', layer: 'via1', x1: 16, y1: 15, x2: 18, y2: 17 },
      { id: 'fc-gnd-v1R', layer: 'via1', x1: 48, y1: 15, x2: 50, y2: 17 },

      // Well & Substrate Bulk Ties (N-Tap on VDD rail, P-Tap on GND rail)
      { id: 'fc-ntap', layer: 'ntap', x1: 24, y1: 48, x2: 28, y2: 52 },
      { id: 'fc-ntap-c', layer: 'contact', x1: 25, y1: 49, x2: 27, y2: 51 },
      { id: 'fc-ptap', layer: 'ptap', x1: 24, y1: 14, x2: 28, y2: 18 },
      { id: 'fc-ptap-c', layer: 'contact', x1: 25, y1: 15, x2: 27, y2: 17 },

      // NORTH BOND PAD: PAD_VDD (Multi-Metal M1 + Via1 + M2 + Via2 + M3 Stack)
      { id: 'fc-pad-vdd-m1', layer: 'metal1', x1: 30, y1: 58, x2: 40, y2: 68 },
      { id: 'fc-pad-vdd-v1', layer: 'via1', x1: 33, y1: 61, x2: 37, y2: 65 },
      { id: 'fc-pad-vdd-m2', layer: 'metal2', x1: 30, y1: 58, x2: 40, y2: 68 },
      { id: 'fc-pad-vdd-v2', layer: 'via2', x1: 33, y1: 61, x2: 37, y2: 65 },
      { id: 'fc-pad-vdd-m3', layer: 'metal3', x1: 30, y1: 58, x2: 40, y2: 68 },
      { id: 'fc-pad-vdd-neck', layer: 'metal1', x1: 33, y1: 48, x2: 37, y2: 58 },

      // SOUTH BOND PAD: PAD_GND (Multi-Metal M1 + Via1 + M2 + Via2 + M3 Stack)
      { id: 'fc-pad-gnd-m1', layer: 'metal1', x1: 30, y1: 0, x2: 40, y2: 10 },
      { id: 'fc-pad-gnd-v1', layer: 'via1', x1: 33, y1: 3, x2: 37, y2: 7 },
      { id: 'fc-pad-gnd-m2', layer: 'metal2', x1: 30, y1: 0, x2: 40, y2: 10 },
      { id: 'fc-pad-gnd-v2', layer: 'via2', x1: 33, y1: 3, x2: 37, y2: 7 },
      { id: 'fc-pad-gnd-m3', layer: 'metal3', x1: 30, y1: 0, x2: 40, y2: 10 },
      { id: 'fc-pad-gnd-neck', layer: 'metal1', x1: 33, y1: 10, x2: 37, y2: 18 },

      // WEST BOND PAD: PAD_IN (Multi-Metal M1 + Via1 + M2 + Via2 + M3 Stack)
      { id: 'fc-pad-in-m1', layer: 'metal1', x1: 0, y1: 28, x2: 10, y2: 38 },
      { id: 'fc-pad-in-v1', layer: 'via1', x1: 3, y1: 31, x2: 7, y2: 35 },
      { id: 'fc-pad-in-m2', layer: 'metal2', x1: 0, y1: 28, x2: 10, y2: 38 },
      { id: 'fc-pad-in-v2', layer: 'via2', x1: 3, y1: 31, x2: 7, y2: 35 },
      { id: 'fc-pad-in-m3', layer: 'metal3', x1: 0, y1: 28, x2: 10, y2: 38 },
      { id: 'fc-pad-in-bus', layer: 'metal1', x1: 10, y1: 29, x2: 29, y2: 33 },

      // INPUT ESD CLAMP DIODES (P+/N-Well diode to VDD & N+/P-Sub diode to GND)
      { id: 'fc-esd-pdiff', layer: 'pdiff', x1: 18, y1: 39, x2: 24, y2: 43 },
      { id: 'fc-esd-pc', layer: 'contact', x1: 20, y1: 40, x2: 22, y2: 42 },
      { id: 'fc-esd-pm1', layer: 'metal1', x1: 19, y1: 29, x2: 23, y2: 43 },

      { id: 'fc-esd-ndiff', layer: 'ndiff', x1: 18, y1: 21, x2: 24, y2: 25 },
      { id: 'fc-esd-nc', layer: 'contact', x1: 20, y1: 22, x2: 22, y2: 24 },
      { id: 'fc-esd-nm1', layer: 'metal1', x1: 19, y1: 21, x2: 23, y2: 33 },

      // CORE CMOS INVERTER (NMOS + PMOS in center of die)
      { id: 'fc-core-ndiff', layer: 'ndiff', x1: 30, y1: 21, x2: 42, y2: 27 },
      { id: 'fc-core-pdiff', layer: 'pdiff', x1: 30, y1: 38, x2: 42, y2: 46 },
      { id: 'fc-core-poly-g', layer: 'poly', x1: 35, y1: 19, x2: 37, y2: 48 },
      { id: 'fc-core-poly-in', layer: 'poly', x1: 25, y1: 29, x2: 37, y2: 33 },
      { id: 'fc-core-in-c', layer: 'contact', x1: 26, y1: 30, x2: 28, y2: 32 },
      { id: 'fc-core-ns-c', layer: 'contact', x1: 31, y1: 23, x2: 33, y2: 25 },
      { id: 'fc-core-ns-m1', layer: 'metal1', x1: 30, y1: 14, x2: 34, y2: 26 },
      { id: 'fc-core-ps-c', layer: 'contact', x1: 31, y1: 41, x2: 33, y2: 43 },
      { id: 'fc-core-ps-m1', layer: 'metal1', x1: 30, y1: 40, x2: 34, y2: 52 },
      { id: 'fc-core-nd-c', layer: 'contact', x1: 39, y1: 23, x2: 41, y2: 25 },
      { id: 'fc-core-pd-c', layer: 'contact', x1: 39, y1: 41, x2: 41, y2: 43 },
      { id: 'fc-core-out-m1', layer: 'metal1', x1: 38, y1: 22, x2: 44, y2: 44 },

      // EAST BOND PAD: PAD_OUT (Multi-Metal M1 + Via1 + M2 + Via2 + M3 Stack)
      { id: 'fc-pad-out-neck', layer: 'metal1', x1: 44, y1: 31, x2: 56, y2: 35 },
      { id: 'fc-pad-out-m1', layer: 'metal1', x1: 56, y1: 28, x2: 66, y2: 38 },
      { id: 'fc-pad-out-v1', layer: 'via1', x1: 59, y1: 31, x2: 63, y2: 35 },
      { id: 'fc-pad-out-m2', layer: 'metal2', x1: 56, y1: 28, x2: 66, y2: 38 },
      { id: 'fc-pad-out-v2', layer: 'via2', x1: 59, y1: 31, x2: 63, y2: 35 },
      { id: 'fc-pad-out-m3', layer: 'metal3', x1: 56, y1: 28, x2: 66, y2: 38 },
    ],
    labels: [
      { id: 'fc-l-vdd', text: 'VDD', x: 35, y: 63, layer: 'metal3' },
      { id: 'fc-l-gnd', text: 'GND', x: 35, y: 5, layer: 'metal3' },
      { id: 'fc-l-in', text: 'IN', x: 5, y: 33, layer: 'metal3' },
      { id: 'fc-l-out', text: 'OUT', x: 61, y: 33, layer: 'metal3' },
    ],
  },
  {
    id: 'hier_ring_osc3',
    name: 'CMOS_RING_OSC_3STG',
    enTitle: 'Hierarchical 3-Stage Ring Oscillator (3× INV_X1 — Edit-in-Place!)',
    trTitle: 'Hiyerarşik 3-Katlı Halka Osilatör (3× INV_X1 — Yerinde Düzenleme!)',
    enDescription:
      'True hierarchical layout built from 3 live SREF instances of master cell INV_X1 wired in a closed feedback ring (M1 + M2 + Via1). Double-click ANY inverter to Edit-in-Place and watch all 3 stages update live!',
    description:
      'Tek bir INV_X1 ana hücresinin 3 canlı SREF örneğinden oluşan gerçek hiyerarşik 3-katlı halka osilatör (M1 + M2 + Via1). Herhangi bir invertera çift tıklayıp Yerinde Düzenleme (Edit-in-Place) yaptığınızda 3 kat birden canlı güncellenir!',
    boxes: [
      // Inter-stage M1 signal bridges (Stage 0 OUT -> Stage 1 IN, Stage 1 OUT -> Stage 2 IN)
      { id: 'ro-s01', layer: 'metal1', x1: 22, y1: 15, x2: 28, y2: 19 },
      { id: 'ro-s12', layer: 'metal1', x1: 48, y1: 15, x2: 54, y2: 19 },
      // Overhead Metal 2 Feedback Loop (Stage 2 OUT -> Stage 0 IN) with Via1 drops
      { id: 'ro-fb-v1-out', layer: 'via1', x1: 70, y1: 22, x2: 72, y2: 24 },
      { id: 'ro-fb-m2-bus', layer: 'metal2', x1: 2, y1: 21, x2: 73, y2: 25 },
      { id: 'ro-fb-m2-drop', layer: 'metal2', x1: 2, y1: 15, x2: 6, y2: 25 },
      { id: 'ro-fb-v1-in', layer: 'via1', x1: 3, y1: 16, x2: 5, y2: 18 },
    ],
    labels: [
      { id: 'ro-l-vdd', text: 'VDD', x: 3, y: 36, layer: 'metal1' },
      { id: 'ro-l-gnd', text: 'GND', x: 3, y: 2, layer: 'metal1' },
      { id: 'ro-l-n1', text: 'OSC_N1', x: 25, y: 17, layer: 'metal1' },
      { id: 'ro-l-n2', text: 'OSC_N2', x: 51, y: 17, layer: 'metal1' },
      { id: 'ro-l-out', text: 'OSC_OUT', x: 39, y: 23, layer: 'metal2' },
    ],
    instances: [
      {
        id: 'ro-inst-0',
        cellId: 'master-inv-x1',
        name: 'I_INV_0',
        x: 0,
        y: 0,
        flipX: false,
        flipY: false,
        rot90: 0,
        labelMode: 'prefix',
      },
      {
        id: 'ro-inst-1',
        cellId: 'master-inv-x1',
        name: 'I_INV_1',
        x: 26,
        y: 0,
        flipX: false,
        flipY: false,
        rot90: 0,
        labelMode: 'prefix',
      },
      {
        id: 'ro-inst-2',
        cellId: 'master-inv-x1',
        name: 'I_INV_2',
        x: 52,
        y: 0,
        flipX: false,
        flipY: false,
        rot90: 0,
        labelMode: 'prefix',
      },
    ],
    cellLibrary: {
      'master-inv-x1': {
        id: 'master-inv-x1',
        name: 'INV_X1',
        boxes: [
          { id: 'm-inv-nw', layer: 'nwell', x1: 0, y1: 18, x2: 26, y2: 40 },
          { id: 'm-inv-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 26, y2: 4 },
          { id: 'm-inv-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 26, y2: 38 },
          { id: 'm-inv-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
          { id: 'm-inv-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
          { id: 'm-inv-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
          { id: 'm-inv-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
          { id: 'm-inv-ndiff', layer: 'ndiff', x1: 8, y1: 7, x2: 20, y2: 13 },
          { id: 'm-inv-pdiff', layer: 'pdiff', x1: 8, y1: 24, x2: 20, y2: 32 },
          { id: 'm-inv-poly-g', layer: 'poly', x1: 13, y1: 5, x2: 15, y2: 34 },
          { id: 'm-inv-poly-in', layer: 'poly', x1: 3, y1: 15, x2: 15, y2: 19 },
          { id: 'm-inv-in-c', layer: 'contact', x1: 4, y1: 16, x2: 6, y2: 18 },
          { id: 'm-inv-in-m1', layer: 'metal1', x1: 2, y1: 15, x2: 7, y2: 19 },
          { id: 'm-inv-ns-c', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
          { id: 'm-inv-ns-m1', layer: 'metal1', x1: 8, y1: 0, x2: 12, y2: 12 },
          { id: 'm-inv-ps-c', layer: 'contact', x1: 9, y1: 27, x2: 11, y2: 29 },
          { id: 'm-inv-ps-m1', layer: 'metal1', x1: 8, y1: 26, x2: 12, y2: 38 },
          { id: 'm-inv-nd-c', layer: 'contact', x1: 17, y1: 9, x2: 19, y2: 11 },
          { id: 'm-inv-pd-c', layer: 'contact', x1: 17, y1: 27, x2: 19, y2: 29 },
          { id: 'm-inv-out-m1', layer: 'metal1', x1: 16, y1: 8, x2: 22, y2: 30 },
        ],
        labels: [
          { id: 'm-inv-lvdd', text: 'VDD', x: 3, y: 36, layer: 'metal1' },
          { id: 'm-inv-lgnd', text: 'GND', x: 3, y: 2, layer: 'metal1' },
          { id: 'm-inv-lin', text: 'IN', x: 4, y: 17, layer: 'metal1' },
          { id: 'm-inv-lout', text: 'OUT', x: 19, y: 18, layer: 'metal1' },
        ],
        instances: [],
      },
    },
  },
  {
    id: 'empty_cell',
    name: 'NEW_CELL',
    category: 'blank',
    enTitle: 'Blank Canvas (New Layout)',
    trTitle: 'Boş Çalışma Alanı (Sıfırdan Çizim)',
    enDescription: 'Clean workspace for drawing custom IC layouts from scratch.',
    description: 'Öğrencilerin sıfırdan kendi devrelerini çizebilecekleri temiz tasarım alanı.',
    boxes: [],
    labels: [],
  },
];

// Combine Base, Textbook Analog/Memory, Open-Source 4-Bit RISC CPU ALU & 16-Pad Full-Chip ASIC!
const findBase = (id: string) => BASE_EXAMPLE_CELLS.find((c) => c.id === id)!;
const findBook = (id: string) => TEXTBOOK_SHOWCASE_CELLS.find((c) => c.id === id)!;
const findCpu = (id: string) => CPU_AND_CHIP_SHOWCASE_CELLS.find((c) => c.id === id)!;

export const EXAMPLE_CELLS: ExampleCell[] = [
  // ---- Digital Logic & Memory (Weste-Harris / Rabaey) ----
  { ...findBase('cmos_inverter'), category: 'digital' },
  { ...findBase('cmos_nand2'), category: 'digital' },
  { ...findBase('single_nmos'), category: 'digital' },
  { ...findBook('sram_6t'), category: 'digital' },
  { ...findBase('hier_ring_osc3'), category: 'digital' },

  // ---- Textbook Analog ICs (Razavi / Allen & Holberg) ----
  { ...findBook('current_mirror_1to2'), category: 'analog' },
  { ...findBook('ota_5t_diff'), category: 'analog' },
  { ...findBook('miller_opamp_2stg'), category: 'analog' },

  // ---- Open-Source CPU Core & Full-Chip Pad-Ring ASICs ----
  { ...findCpu('alu4_risc_core'), category: 'cpu_chip' },
  { ...findCpu('soc_pad_ring_chip'), category: 'cpu_chip' },
  { ...findBase('full_chip_padframe'), category: 'cpu_chip' },

  // ---- Blank Workspace ----
  { ...findBase('empty_cell'), category: 'blank' },
];
