# EM Studio (`v1.2.1`)

Part of **[EEENHUB Open Web Labs](../../README.md)** — developed at the **Department of Electrical & Electronics Engineering, Istanbul Bilgi University** ([eeenhub.com/em](https://eeenhub.com/em/)).

## Quick Start

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run 15 Vitest FDTD/RF physics benchmarks
npm run build    # Typecheck & build static bundle into dist/
```

## Key Highlights (`v1.2.1`)

- **WebGL2 GPU 2D & Web-Worker 3D Maxwell FDTD Engine:** Real-time 2D TMz/TEz Yee-grid solver rendered on hardware **WebGL2 GPU** (with Canvas2D fallback), background Web-Worker 3D volumetric FDTD with live `%` progress, unsplit CPML absorbing boundaries, dielectric/PEC media, and Poynting energy-flux vectors.
- **Instant Auto-Reset on Edits:** Adding, moving, deleting, or editing shapes, ports, stackup, or polarization automatically resets the FDTD grid and schedules fresh VNA sweeps cleanly.
- **24 Curated Electromagnetics & RF Labs:** Dipoles, Yagi-Uda, Microstrip Patch, Horn, Parabolic Dish, Beam-Steered Phased Arrays, Rectangular Waveguides, Photonic Crystals, Double-Slit Interference, and Stub Matching.
- **50 Ω VNA & Radiation Pattern:** Background Web-Worker broadband $S_{11}/S_{21}$, VSWR, live Smith Chart, polar far-field gain pattern, and Touchstone `.s1p`/`.s2p` export.
- **Interactive EM 101 Textbook & Unified Suite UX:** 8-chapter bilingual (EN/TR) side-by-side textbook, 9 synchronized themes (including Industrial Paper Light), and unified EEENHUB splash gate.

See the root [`LICENSE`](../../LICENSE) and [`NOTICE`](../../NOTICE) for Apache-2.0 licensing and educational verification disclaimers.
