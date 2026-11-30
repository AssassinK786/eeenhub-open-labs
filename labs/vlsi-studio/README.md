# VLSI Studio (`v1.6.5`)

Part of **[EEENHUB Open Web Labs](../../README.md)** — developed at the **Department of Electrical & Electronics Engineering, Istanbul Bilgi University** ([eeenhub.com/vlsi](https://eeenhub.com/vlsi/)).

## Quick Start

```bash
npm install
npm run dev         # Start local dev server
npm run verify:all  # Run 5,920+ workflow & chaotic user regression checks
npm run build       # Typecheck & build static bundle into dist/
```

## Key Highlights (`v1.6.5`)

- **Artisan Zen Mode (`Z`) & 12 Layer-Safe Color Themes (`v1.6.5`):** Toggle a full-viewport distraction-free silicon drafting canvas (`Z` key or top-bar feather button) with floating layer color beads, a whisper-quiet icon dock, and minimal live DRC indicator — paired with 3 new Studio Atelier themes (**Rosé Velvet**, **Sakura Blush**, **Lavender Atelier**) bringing the workspace to 12 layer-safe Dark & Light palettes.
- **Unified LVS ↔ Ratsnest Flylines, Passive (R/C) ECO, Passive-Safe Merge & Overwrite Guards (`v1.6.4`):** LVS and Ratsnest flylines share one canonical MOSFET + R/C passive solver across all 7 PDKs so expected nets never lose flylines; `Merge (M)` preserves resistor bodies, passive metadata, and device group boundaries without creating false shorts; destructive actions across SPICE→Layout, Schematic templates, Blank Sheet, RTL→GDS, and file imports prompt before overwriting (with safe ECO Sync); and capture-phase shortcuts + $D_4$ world-space transforms make `R`/`H`/`Shift+V` rotation/flip (including mid-drag and rotated PCell SREFs) snap-back-free.
- **Hard Shorted-Pin / Multi-Label Conflict Detection (`v1.6.3`):** Placing two or more distinct port/pin labels (e.g., `VDD ↔ IN`, `IN ↔ OUT`, `VDD ↔ GND`) anywhere on the same continuous conductor island immediately flags `SHORT.LABEL` / `SHORT.VDD_GND` in DRC/ERC boxed around the conflicting pins, fails LVS with `NET_SHORT`, and highlights both nets red in LVS Net Equivalence — while permitting valid multi-point power pinning and hierarchical subcell pins.
- **Physical Mask Layout, Smart Array & Hierarchy:** Full multi-layer CMOS canvas, live `SREF`/`AREF` instances, Edit-in-Place, smart wide-bus routing (`Shift+Scroll`, `[` / `]`, `PgUp` / `PgDn` auto-vias), partial-edge stretch, smart Array duplication with automatic signal-label numbering (`IN_2`, `OUT_2…`), and binary GDSII (`.gds`) import/export.
- **True Physical Split-Net Extraction & LVS Open-Net Detection (`v1.6.2`):** Strict physical Union-Find connectivity (never virtually connecting disconnected islands by duplicate label text), deterministic `IN#2..IN#N` disambiguation, `SPLIT-NET` ERC warnings, hard `NET_OPEN` LVS diagnostics, and automatic MST **Open-Net Ratsnest Flylines** on the layout canvas.
- **Bidirectional Layout ↔ Schematic Composer (ECO):** Orthogonal wire-segment dragging, live ERC, topology-aware Auto-Tidy, multi-finger folding (`m=N`) with topology-exact **in-place multiplier updates**, off-state lithography dummy filtering, and physical Poly Resistor / MIM & MOM Capacitor extraction.
- **Pro SPICE & RF/Noise Simulation:**
  - 2nd-order **Trapezoidal `.TRAN`** (switchable vs Backward Euler), explicit floating MOSFET **$C_{gd}$ / $C_{gs}$ Miller coupling**, 1-click **`Unit Step u(t)` / `Fall Step` / `Pulse`**, explicit `T_stop`, `Δt (1–25 ps)`, `Edge tr/tf (5–200 ps)`, live `%` progress, and **On-Demand `Run Sim`** workflow (60 FPS lag-free layout editing).
  - `.DC`, `.AC` Bode, PVT Corners, Monte Carlo mismatch, 2-Port S-Parameters + Smith Chart + Touchstone `.s2p`, Z-Matrix, and Adjoint-MNA `.NOISE`.
- **Verification, 3D Packaging, Atelier Themes & Textbook:** Real-time DRC (+ Auto-Fix), graph LVS + flylines, Latch-Up / CMP Metal Density sign-off, 2D Silicon Cross-Section, 3D silicon & JEDEC wirebond package viewer, 4-layer FR-4 PCB view, 12 layer-safe themes (including **Rosé Velvet**, **Sakura Blush**, **Lavender Atelier**, and **Industrial Paper Light**), unified EEENHUB splash gate with 1-click Zen Mode entry, and an 8-chapter bilingual (EN/TR) interactive textbook.

See the root [`LICENSE`](../../LICENSE) and [`NOTICE`](../../NOTICE) for Apache-2.0 licensing and educational verification disclaimers.
