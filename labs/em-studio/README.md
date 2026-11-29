# EM Studio (`v1.3.0`)

Part of **[EEENHUB Open Web Labs](../../README.md)** — developed at the **Department of Electrical & Electronics Engineering, Istanbul Bilgi University** ([eeenhub.com/em](https://eeenhub.com/em/)).

## Quick Start

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run 20 Vitest 2D/3D FDTD, RF & PCB crosstalk benchmarks
npm run build    # Typecheck & build static bundle into dist/
```

## Key Highlights (`v1.3.0`)

- **Scientific PCB Cross-Coupling & Crosstalk Workbench (`v1.3.0`):**
  - **KiCad 7+ / EasyEDA RS-274X Gerber Parser:** Supports `%AMRoundRect` macros, `%LPC/%LPD` copper polarity filtering, and exact Douglas–Peucker `G36/G37` copper pours — automatically flagging the highest-risk parallel microstrip **3W crosstalk hotspots** on a full-board color-coded Risk Map with **Zoom Pair** and 1-click **2D Wave Lab** launch.
  - **Kirschning–Jansen Coupled Microstrip & Exact 1D Telegrapher FDTD Oscilloscope:** Computes even/odd-mode impedances ($Z_{0e}, Z_{0o}$), inductive/capacitive coupling ($k_L, k_C$), and live **Near-End (`NEXT`) / Far-End (`FEXT`)** victim noise waveforms in **mV** for both **Matched ($Z_0$)** and **CMOS High-Z** loads — with 1-click **2-Layer (`1.6 mm`) → 4-Layer (`0.2 mm`)** stackup comparison.
  - **2D Cross-Section Electric Field Streamlines & 4-Port Modal S-Parameters:** Method-of-Images cross-section field visualizer showing aggressor-to-victim coupling flux vs. ground return flux, exact passive 4-port S-parameter curves ($\sum |S_{i1}|^2 = 1.000$), and `.md` engineering report export.
- **4 Real-FDTD Interactive Design Labs & 24/24 Preset Anatomy Guides (`v1.3.0`):** Hands-on missions (**5.8 GHz Patch**, **14 GHz Waveguide Cutoff**, **18 GHz Dielectric Lens**, **4.5 GHz PCB Guard Shield**) verified by real FDTD/VNA sweeps, plus per-preset bilingual Anatomy Cards explaining why each antenna/waveguide has its shape and where to place ports & probes (with 4 visual DIY port-placement schematics).
- **Beginner-Friendly VNA Clarity, Draggable Ports/Probes & Auto-Reset (`v1.3.0`):** Plain-language Power Delivery Bar (`Power Delivered %` vs `Reflected Echo %`), explicit Port-vs-Probe provenance, direct mouse dragging and inline renaming of Ports (`P1`/`P2`) and Probes (`⊕`), and automatic FDTD reset on geometry or frequency-slider edits.
- **WebGL2 GPU 2D & Web-Worker 3D Maxwell FDTD Engine:** Real-time 2D TMz/TEz Yee-grid solver rendered on hardware **WebGL2 GPU** (with Canvas2D fallback), background Web-Worker 3D volumetric FDTD with live `%` progress, unsplit CPML absorbing boundaries, dielectric/PEC media, and Poynting energy-flux vectors.
- **24 Curated Labs, 50 Ω VNA & EM 101 Textbook:** Dipoles, Yagi-Uda, Microstrip Patch, Horn, Parabolic Dish, Beam-Steered Phased Arrays, Rectangular Waveguides, Photonic Crystals, Double-Slit Interference, Stub Matching, live 50 Ω VNA ($S_{11}/S_{21}$, VSWR, Smith Chart, polar far-field gain, Touchstone `.s1p`/`.s2p`), 8-chapter bilingual (EN/TR) textbook, 9 synchronized themes, and **20/20 Vitest 2D/3D physics & SI benchmarks**.

<table>
  <tr>
    <td width="50%">
      <img src="../../docs/screenshots/em-studio-pcb-crosstalk.png" alt="EM Studio v1.3.0 PCB Cross-Coupling Inspector & Telegrapher FDTD Oscilloscope" />
      <p align="center"><sub><b>PCB Cross-Coupling / Crosstalk Workbench & 1D Telegrapher FDTD Scope</b></sub></p>
    </td>
    <td width="50%">
      <img src="../../docs/screenshots/em-studio-pcb-xsection.png" alt="EM Studio v1.3.0 2D PCB Cross-Section Electric Field Streamlines" />
      <p align="center"><sub><b>2D Cross-Section Electric Field Lines (2L FR-4 vs 4L Return Flux)</b></sub></p>
    </td>
  </tr>
</table>

See the root [`LICENSE`](../../LICENSE) and [`NOTICE`](../../NOTICE) for Apache-2.0 licensing and educational verification disclaimers.
