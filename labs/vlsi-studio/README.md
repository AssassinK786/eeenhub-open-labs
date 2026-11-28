# VLSI Studio (`v1.6.0`)

Part of **[EEENHUB Open Web Labs](../../README.md)** — developed at the **Department of Electrical & Electronics Engineering, Istanbul Bilgi University** ([eeenhub.com/vlsi](https://eeenhub.com/vlsi/)).

## Quick Start

```bash
npm install
npm run dev      # Start local dev server
npm run build    # Typecheck & build static bundle into dist/
```

## Key Highlights

- **Mask Layout & Hierarchy:** Full multi-layer CMOS canvas, live `SREF`/`AREF` instances, Edit-in-Place, smart wide-bus routing (`Shift+Scroll`, `[` / `]`, `PgUp` / `PgDn` auto-vias), partial-edge stretch, and binary GDSII (`.gds`) import/export.
- **Bidirectional Layout ↔ Schematic Composer (ECO):** Orthogonal wire-segment dragging, live ERC, topology-aware Auto-Tidy, multi-finger folding (`m=N`), off-state lithography dummy filtering, and physical Poly Resistor / MIM & MOM Capacitor extraction.
- **Verification & Simulation:** Real-time DRC (+ 1-click Auto-Fix), graph LVS + flylines, Latch-Up / CMP Metal Density sign-off heatmaps, 2D Silicon Cross-Section, `.TRAN` / `.DC` / `.AC` / PVT / Monte Carlo SPICE, 2-Port S-Parameters + Smith Chart + Touchstone `.s2p`, Z-Matrix, and Adjoint-MNA `.NOISE`.
- **3D Packaging, PCB & Textbook:** 3D silicon & JEDEC wirebond package viewer, 4-layer FR-4 PCB view, RTL → GDS demo, and an 8-chapter bilingual (EN/TR) interactive textbook.

See the root [`LICENSE`](../../LICENSE) and [`NOTICE`](../../NOTICE) for Apache-2.0 licensing and educational disclaimers.
