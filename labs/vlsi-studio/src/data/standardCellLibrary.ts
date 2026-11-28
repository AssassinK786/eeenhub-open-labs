import { SubcircuitCell } from '../types/vlsi';
import { EXAMPLE_CELLS } from './exampleLayouts';

/**
 * Built-in reusable Standard Cell & Primitive Device Subcircuit Library.
 * Standard logic gates share consistent rail heights (GND y=0..4, VDD y=34..38 or 36..40)
 * so students can abut multiple cells horizontally and wire them with Metal1/Metal2.
 */
export const BUILTIN_SUBCIRCUITS: SubcircuitCell[] = [
  // 1. CMOS Inverter (from EXAMPLE_CELLS)
  {
    id: 'std-inv',
    name: 'CMOS_INV',
    enTitle: 'CMOS Inverter (NOT)',
    trTitle: 'CMOS Evirici (NOT)',
    category: 'builtin',
    boxes: EXAMPLE_CELLS[0].boxes.map((b) => ({ ...b })),
    labels: EXAMPLE_CELLS[0].labels.map((l) => ({ ...l })),
  },

  // 2. 2-Input CMOS NAND Gate (aligned to 34..38 VDD rail for clean abutment with INV!)
  {
    id: 'std-nand2',
    name: 'CMOS_NAND2',
    enTitle: '2-Input NAND Gate (NAND2)',
    trTitle: '2-Girişli NAND Kapısı',
    category: 'builtin',
    boxes: [
      { id: 'sn2-nw', layer: 'nwell', x1: 0, y1: 18, x2: 34, y2: 40 },
      { id: 'sn2-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 34, y2: 4 },
      { id: 'sn2-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 34, y2: 38 },
      { id: 'sn2-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'sn2-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'sn2-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
      { id: 'sn2-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
      { id: 'sn2-ndiff', layer: 'ndiff', x1: 8, y1: 7, x2: 28, y2: 13 },
      { id: 'sn2-pdiff', layer: 'pdiff', x1: 8, y1: 24, x2: 28, y2: 32 },
      { id: 'sn2-poly-a', layer: 'poly', x1: 13, y1: 5, x2: 15, y2: 34 },
      { id: 'sn2-poly-b', layer: 'poly', x1: 21, y1: 5, x2: 23, y2: 34 },
      { id: 'sn2-ns-c', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
      { id: 'sn2-ns-m1', layer: 'metal1', x1: 8, y1: 0, x2: 12, y2: 12 },
      { id: 'sn2-ps1-c', layer: 'contact', x1: 9, y1: 27, x2: 11, y2: 29 },
      { id: 'sn2-ps1-m1', layer: 'metal1', x1: 8, y1: 26, x2: 12, y2: 38 },
      { id: 'sn2-ps2-c', layer: 'contact', x1: 25, y1: 27, x2: 27, y2: 29 },
      { id: 'sn2-ps2-m1', layer: 'metal1', x1: 24, y1: 26, x2: 28, y2: 38 },
      { id: 'sn2-pd-c', layer: 'contact', x1: 17, y1: 27, x2: 19, y2: 29 },
      { id: 'sn2-nd-c', layer: 'contact', x1: 25, y1: 9, x2: 27, y2: 11 },
      { id: 'sn2-out-v1', layer: 'metal1', x1: 16, y1: 16, x2: 20, y2: 30 },
      { id: 'sn2-out-h', layer: 'metal1', x1: 16, y1: 16, x2: 28, y2: 19 },
      { id: 'sn2-out-v2', layer: 'metal1', x1: 24, y1: 8, x2: 28, y2: 19 },
    ],
    labels: [
      { id: 'sn2-l-vdd', text: 'VDD', x: 3, y: 36, layer: 'metal1' },
      { id: 'sn2-l-gnd', text: 'GND', x: 3, y: 2, layer: 'metal1' },
      { id: 'sn2-l-a', text: 'A', x: 14, y: 15, layer: 'poly' },
      { id: 'sn2-l-b', text: 'B', x: 22, y: 6, layer: 'poly' },
      { id: 'sn2-l-y', text: 'Y', x: 26, y: 17, layer: 'metal1' },
    ],
  },

  // 3. 2-Input CMOS NOR Gate (2 parallel NMOS + 2 series PMOS, matched rails 0..4 & 34..38)
  {
    id: 'std-nor2',
    name: 'CMOS_NOR2',
    enTitle: '2-Input NOR Gate (NOR2)',
    trTitle: '2-Girişli NOR Kapısı',
    category: 'builtin',
    boxes: [
      { id: 'sr2-nw', layer: 'nwell', x1: 0, y1: 18, x2: 34, y2: 40 },
      { id: 'sr2-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 34, y2: 4 },
      { id: 'sr2-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 34, y2: 38 },
      { id: 'sr2-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'sr2-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'sr2-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
      { id: 'sr2-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
      { id: 'sr2-ndiff', layer: 'ndiff', x1: 8, y1: 7, x2: 28, y2: 13 },
      { id: 'sr2-pdiff', layer: 'pdiff', x1: 8, y1: 24, x2: 28, y2: 32 },
      { id: 'sr2-poly-a', layer: 'poly', x1: 13, y1: 5, x2: 15, y2: 34 },
      { id: 'sr2-poly-b', layer: 'poly', x1: 21, y1: 5, x2: 23, y2: 34 },
      // Parallel NMOS sources tied to GND (left & right ends of ndiff)
      { id: 'sr2-ns1-c', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
      { id: 'sr2-ns1-m1', layer: 'metal1', x1: 8, y1: 0, x2: 12, y2: 12 },
      { id: 'sr2-ns2-c', layer: 'contact', x1: 25, y1: 9, x2: 27, y2: 11 },
      { id: 'sr2-ns2-m1', layer: 'metal1', x1: 24, y1: 0, x2: 28, y2: 12 },
      // Series PMOS source tied to VDD (left end of pdiff)
      { id: 'sr2-ps-c', layer: 'contact', x1: 9, y1: 27, x2: 11, y2: 29 },
      { id: 'sr2-ps-m1', layer: 'metal1', x1: 8, y1: 26, x2: 12, y2: 38 },
      // Shared NMOS drain (center of ndiff) -> Output Y -> Right end of PMOS pdiff
      { id: 'sr2-nd-c', layer: 'contact', x1: 17, y1: 9, x2: 19, y2: 11 },
      { id: 'sr2-pd-c', layer: 'contact', x1: 25, y1: 27, x2: 27, y2: 29 },
      { id: 'sr2-out-v1', layer: 'metal1', x1: 16, y1: 8, x2: 20, y2: 21 },
      { id: 'sr2-out-h', layer: 'metal1', x1: 16, y1: 18, x2: 28, y2: 21 },
      { id: 'sr2-out-v2', layer: 'metal1', x1: 24, y1: 18, x2: 28, y2: 30 },
    ],
    labels: [
      { id: 'sr2-l-vdd', text: 'VDD', x: 3, y: 36, layer: 'metal1' },
      { id: 'sr2-l-gnd', text: 'GND', x: 3, y: 2, layer: 'metal1' },
      { id: 'sr2-l-a', text: 'A', x: 14, y: 15, layer: 'poly' },
      { id: 'sr2-l-b', text: 'B', x: 22, y: 22, layer: 'poly' },
      { id: 'sr2-l-y', text: 'Y', x: 26, y: 19, layer: 'metal1' },
    ],
  },

  // 4. CMOS Transmission Gate (Pass Switch: Parallel NMOS + PMOS with independent EN / ENB gates)
  {
    id: 'std-tgate',
    name: 'CMOS_TGATE',
    enTitle: 'CMOS Transmission Gate (Switch)',
    trTitle: 'CMOS İletim Kapısı (Transmission Gate)',
    category: 'builtin',
    boxes: [
      { id: 'tg-nw', layer: 'nwell', x1: 0, y1: 18, x2: 26, y2: 40 },
      { id: 'tg-gnd', layer: 'metal1', x1: 0, y1: 0, x2: 26, y2: 4 },
      { id: 'tg-vdd', layer: 'metal1', x1: 0, y1: 34, x2: 26, y2: 38 },
      { id: 'tg-ptap', layer: 'ptap', x1: 2, y1: 0, x2: 6, y2: 4 },
      { id: 'tg-ptap-c', layer: 'contact', x1: 3, y1: 1, x2: 5, y2: 3 },
      { id: 'tg-ntap', layer: 'ntap', x1: 2, y1: 34, x2: 6, y2: 38 },
      { id: 'tg-ntap-c', layer: 'contact', x1: 3, y1: 35, x2: 5, y2: 37 },
      { id: 'tg-ndiff', layer: 'ndiff', x1: 8, y1: 7, x2: 20, y2: 13 },
      { id: 'tg-pdiff', layer: 'pdiff', x1: 8, y1: 24, x2: 20, y2: 32 },
      // Separate NMOS gate (EN) and PMOS gate (ENB)
      { id: 'tg-poly-n', layer: 'poly', x1: 13, y1: 5, x2: 15, y2: 15 },
      { id: 'tg-poly-p', layer: 'poly', x1: 13, y1: 22, x2: 15, y2: 34 },
      // Left port A connects NMOS left + PMOS left
      { id: 'tg-al-nc', layer: 'contact', x1: 9, y1: 9, x2: 11, y2: 11 },
      { id: 'tg-al-pc', layer: 'contact', x1: 9, y1: 27, x2: 11, y2: 29 },
      { id: 'tg-al-m1', layer: 'metal1', x1: 8, y1: 8, x2: 12, y2: 30 },
      // Right port B connects NMOS right + PMOS right
      { id: 'tg-br-nc', layer: 'contact', x1: 17, y1: 9, x2: 19, y2: 11 },
      { id: 'tg-br-pc', layer: 'contact', x1: 17, y1: 27, x2: 19, y2: 29 },
      { id: 'tg-br-m1', layer: 'metal1', x1: 16, y1: 8, x2: 20, y2: 30 },
    ],
    labels: [
      { id: 'tg-l-vdd', text: 'VDD', x: 3, y: 36, layer: 'metal1' },
      { id: 'tg-l-gnd', text: 'GND', x: 3, y: 2, layer: 'metal1' },
      { id: 'tg-l-en', text: 'EN', x: 14, y: 6, layer: 'poly' },
      { id: 'tg-l-enb', text: 'ENB', x: 14, y: 23, layer: 'poly' },
      { id: 'tg-l-a', text: 'IN', x: 10, y: 18, layer: 'metal1' },
      { id: 'tg-l-b', text: 'OUT', x: 18, y: 18, layer: 'metal1' },
    ],
  },

  // 5. Unit NMOS Transistor (W=6λ, L=2λ with S/D contacts)
  {
    id: 'std-nmos',
    name: 'NMOS_UNIT',
    enTitle: 'Unit NMOS Device (6λ/2λ)',
    trTitle: 'Birim NMOS Transistör (6λ/2λ)',
    category: 'builtin',
    boxes: [
      { id: 'un-ndiff', layer: 'ndiff', x1: 0, y1: 2, x2: 12, y2: 8 },
      { id: 'un-poly', layer: 'poly', x1: 5, y1: 0, x2: 7, y2: 10 },
      { id: 'un-cs', layer: 'contact', x1: 1, y1: 4, x2: 3, y2: 6 },
      { id: 'un-cd', layer: 'contact', x1: 9, y1: 4, x2: 11, y2: 6 },
      { id: 'un-m1s', layer: 'metal1', x1: 0, y1: 3, x2: 4, y2: 7 },
      { id: 'un-m1d', layer: 'metal1', x1: 8, y1: 3, x2: 12, y2: 7 },
    ],
    labels: [
      { id: 'un-lg', text: 'G', x: 6, y: 9, layer: 'poly' },
      { id: 'un-ls', text: 'S', x: 2, y: 5, layer: 'metal1' },
      { id: 'un-ld', text: 'D', x: 10, y: 5, layer: 'metal1' },
    ],
  },

  // 6. Unit PMOS Transistor in N-Well (W=8λ, L=2λ with S/D contacts)
  {
    id: 'std-pmos',
    name: 'PMOS_UNIT',
    enTitle: 'Unit PMOS Device in N-Well (8λ/2λ)',
    trTitle: 'Birim PMOS Transistör - N-Well (8λ/2λ)',
    category: 'builtin',
    boxes: [
      { id: 'up-nw', layer: 'nwell', x1: 0, y1: 0, x2: 24, y2: 20 },
      { id: 'up-pdiff', layer: 'pdiff', x1: 6, y1: 6, x2: 18, y2: 14 },
      { id: 'up-poly', layer: 'poly', x1: 11, y1: 4, x2: 13, y2: 16 },
      { id: 'up-cs', layer: 'contact', x1: 7, y1: 9, x2: 9, y2: 11 },
      { id: 'up-cd', layer: 'contact', x1: 15, y1: 9, x2: 17, y2: 11 },
      { id: 'up-m1s', layer: 'metal1', x1: 6, y1: 8, x2: 10, y2: 12 },
      { id: 'up-m1d', layer: 'metal1', x1: 14, y1: 8, x2: 18, y2: 12 },
    ],
    labels: [
      { id: 'up-lg', text: 'G', x: 12, y: 15, layer: 'poly' },
      { id: 'up-ls', text: 'S', x: 8, y: 10, layer: 'metal1' },
      { id: 'up-ld', text: 'D', x: 16, y: 10, layer: 'metal1' },
    ],
  },
];
