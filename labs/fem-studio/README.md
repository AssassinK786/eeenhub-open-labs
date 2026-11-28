# FEM Studio (`v1.0.0`)

Part of **[EEENHUB Open Web Labs](../../README.md)** — developed at the **Department of Electrical & Electronics Engineering, Istanbul Bilgi University** ([eeenhub.com/fem](https://eeenhub.com/fem/)).

## Quick Start

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run 20 Vitest 2D/3D analytical FEM & MEMS benchmarks
npm run build    # Typecheck & build static bundle into dist/
```

## Key Highlights (`v1.0.0`)

- **Boundary-Conforming Bowyer–Watson Delaunay P1 / P2 Mesher:** Unstructured triangular meshing with linear **P1** and 6-node quadratic **P2 (LST)** elements, **Zienkiewicz–Zhu (`ZZ`) adaptive mesh refinement**, and automated $h$-convergence analysis.
- **6 Coupled 2D Multiphysics Solvers:** Electrostatics (+ dual-FEM microstrip $Z_0$), Magnetostatics ($\mu_r = 2000$–$20000$ & NdFeB magnets), Thermal (+ Robin convective fins), 2-Way Coupled $\sigma(T)$ Joule Heating, 2D Structural Mechanics (plane stress/strain, Von Mises), and Shift-Invert Modal Eigenfrequency (6 animated modes).
- **True 3D Volumetric `H8-IM` MEMS & `.STL` / `.OBJ` Lab:** 8-node Incompatible-Mode hexahedral continuum solver with 5×5 conservative sub-ray voxelizer, custom user **`.STL` / `.OBJ` import**, built-in **2-Axis Torsional Micromirror**, **AFM Cantilever**, and **3×3 Pin-Fin Heatsink** benchmarks, watertight clip plane, WebGL2 GPU visualization, and Web Worker `%` progress.
- **16 Curated Labs, ParaView Export & FEM 101 Textbook:** 8-chapter bilingual (EN/TR) interactive textbook, ParaView `.vtk` / `.csv` / `.md` export, 9 synchronized themes (including Industrial Paper Light), and unified EEENHUB splash gate.

See the root [`LICENSE`](../../LICENSE) and [`NOTICE`](../../NOTICE) for Apache-2.0 licensing and educational verification disclaimers.
