<div align="center">

# EEENHUB Open Web Labs

### Zero-Install, Browser-Based Engineering & Physics Studios for Microelectronics, RF, Electromagnetics & Multiphysics FEM / MEMS

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![EEENHUB Portal](https://img.shields.io/badge/EEENHUB_Portal-eeenhub.com-8b1e2d)](https://eeenhub.com/)
[![VLSI Studio v1.9.8](https://img.shields.io/badge/VLSI_Studio-v1.9.8_Live-0284c7)](https://eeenhub.com/vlsi/)
[![EM Studio v1.3.0](https://img.shields.io/badge/EM_Studio-v1.3.0_Live-e11d48)](https://eeenhub.com/em/)
[![FEM Studio v1.0.0](https://img.shields.io/badge/FEM_Studio-v1.0.0_Live-7c3aed)](https://eeenhub.com/fem/)
[![100% Client-Side](https://img.shields.io/badge/Runtime-100%25_Client--Side_Browser-10b981)](SECURITY.md)

**Department of Electrical & Electronics Engineering (EEEN)**  
**Istanbul Bilgi University · Santralİstanbul Campus, Istanbul**  
Created by **Assoc. Prof. Baykal Sarıoğlu** · **[eeenhub.com](https://eeenhub.com/)**

</div>

---

## Welcome to Santralİstanbul — Istanbul Bilgi University EEEN

<table>
  <tr>
    <td width="46%" valign="middle">
      <img src="docs/screenshots/santralistanbul-campus.jpg" alt="Historic Santralİstanbul Power Station Control Room — Istanbul Bilgi University" />
      <p align="center"><sub><i>Santralİstanbul — Istanbul's historic 1914 power station, now home to Istanbul Bilgi University's engineering campus.</i></sub></p>
    </td>
    <td width="54%" valign="top">
      <p><b>Welcome to <a href="https://eeenhub.com/">EEENHUB</a></b>, the open educational engineering platform of the <a href="https://www.bilgi.edu.tr/en/academic/faculty-of-engineering-and-natural-sciences/electrical-and-electronics-engineering/"><b>Department of Electrical &amp; Electronics Engineering</b></a> at <b>Istanbul Bilgi University</b>.</p>
      <p>Located at the historic <b>Santralİstanbul Campus</b> — the very power station that first electrified Istanbul over a century ago — our department brings together hands-on teaching laboratories, Senior Design (<code>EEEN 490 / 491 / 492</code>), and <b>eight active faculty research groups</b> spanning integrated circuits, MEMS, RF/antennas, biomedical instrumentation, biosensors, robotics, communications, and power systems.</p>
      <p><b>We warmly welcome students, educators, researchers, and engineers to visit us at Santralİstanbul!</b><br/>
      <i>Herkesi İstanbul Bilgi Üniversitesi <b>Santralİstanbul</b> Kampüsü’ne, Elektrik-Elektronik Mühendisliği Bölümümüze bekliyoruz!</i></p>
      <p>
        <a href="https://eeenhub.com/"><b>EEENHUB Department Portal ↗</b></a> ·
        <a href="https://www.bilgi.edu.tr/en/academic/faculty-of-engineering-and-natural-sciences/electrical-and-electronics-engineering/"><b>Official Department Page ↗</b></a> ·
        <a href="https://www.bilgi.edu.tr/en/academic/faculty-of-engineering-and-natural-sciences/electrical-and-electronics-engineering/academic-staff/"><b>Faculty Directory ↗</b></a>
      </p>
    </td>
  </tr>
</table>

### Our Eight Faculty Research Tracks

| # | Research Group | Focus Areas |
| :-: | :--- | :--- |
| **01** | **MEMS & Microsensors** | Micro-machined transducers, torsional micromirrors, cantilevers, acoustic/inertial devices |
| **02** | **VLSI & Integrated Circuits** | Analog/mixed-signal CMOS IC design, open-source EDA flows, physical verification |
| **03** | **RF, Microwave & Antennas** | Planar antennas, waveguides, phased arrays, computational electromagnetics |
| **04** | **Biomedical Instrumentation** | Physiological signal acquisition, low-noise analog front-ends, wearable sensors |
| **05** | **Biosensors & Bioelectronics** | Electrochemical/optical biosensing, lab-on-a-chip instrumentation |
| **06** | **Control, Robotics & Mechatronics** | Autonomous systems, feedback control, embedded real-time actuation |
| **07** | **Signal Processing & Communications** | Wireless links, DSP, statistical inference, smart sensing |
| **08** | **Power Electronics & Energy Systems** | Power conversion, grid integration, high-efficiency drive electronics |

---

## Educational Mission, AI-Assisted Development & Domain-Expert Review

> [!IMPORTANT]
> **Built primarily for education — domain-expert review is essential for professional accuracy.**
>
> - **Primary Purpose:** **VLSI Studio**, **EM Studio**, and **FEM Studio** are created primarily for **university teaching, interactive visual intuition, and lowering the barrier to entry** in IC design, electromagnetics, and multiphysics finite-element/MEMS modeling — 100% client-side in any browser with zero installs, synchronized Dark & Light themes (including Industrial Paper Light & Atelier palettes), and bilingual (EN / TR) interactive textbooks.
> - **AI-Assisted Engineering & Expert Validation:** These studios were developed rapidly with **AI-assisted software engineering** on top of first-principles physics equations. Because IC design, SPICE/RF modeling, full-wave Maxwell FDTD, and 2D/3D multiphysics FEM are deep professional disciplines, **accurate real-world engineering results always require independent verification, calibration, and feedback from subject-matter experts** prior to hardware fabrication, silicon tape-out, RF compliance, or safety-critical use.
> - **Open Path to Professional Tools:** Nothing stops experienced IC designers, RF engineers, MEMS researchers, or computational physicists from forking this codebase, refining the physical models, and evolving these studios into production-grade engineering tools under the **Apache-2.0** license. We genuinely welcome and encourage that!

---

## Included Open Web Labs

| Lab | Version | Live Browser Demo | Source Directory | Core Capabilities |
| :--- | :---: | :---: | :--- | :--- |
| **VLSI Studio** | `v1.9.8` | [**Launch ↗**](https://eeenhub.com/vlsi/) | [`labs/vlsi-studio/`](labs/vlsi-studio/) | CMOS IC Layout + **Real Multi-Variant PDK Components (Per-Transistor Core/IO/LVT/RVT/HVT & PDK Resistor/MIM Cap `.subckt` Sim in Local `ngspice-46`), Zero-Config PDK Folder Drop (`.tf`/`.drf`/`.cal`/`.rul`/`.lib`/`.scs`), Direct `.gds.zip` & 100× Faster 50k Spatial Full-Chip Extraction**, **70–100+ MB Streaming Web-Worker GDSII (`.gds` / `.gds.gz` / `.gds.zip`, Pad-Preserving Import/Export, 77× Faster Sign-Off & Universal `%` Progress Bars)**, **Live 3D SPICE Replay inside 3D Silicon Explorer (60 FPS WebGL2 GPU Voltage Texture + 3D Channel/Metal/Via Carrier Capsules, `I_DD(t)` Peak Jump & `O(1)` Spatial-Hash Engine)**, **Multi-File Verilog & `` `include `` RTL → GDSII Studio (`Yosys 0.57 WASM`, Non-Synthesizable Verilog Auto-Sanitizer, 7-PDK Verified & Live `<10 ms` P&R: Annealing, Flipped Shared-Rail & `OTC M2–M5` Manhattan `-82% Area / -57% HPWL` + PDF/MD Design Reports)**, **Multi-Project Workspace (IndexedDB Auto-Save, `Ctrl+S` Local Disk Sync & Browser-Native Dropbox PKCE / Google Drive OAuth2)**, **Analog Sense Live X-Ray (Common-Centroid `Vos` + Sakurai–Tamaru `C_c` BSIM4 PEX + Dummy-Poly STI)**, **1,088-MOSFET Harvard RISC CPU Assembly on Real BSIM4.8 (`ngspice-46`) Silicon + Replay on Silicon**, **Substrate & Guard-Ring Soft-Connect DRC/ERC**, **Zero-Flash Launch Splash, Graphite Desktop CAD UI, 3-Tier Schematic LOD & True Hierarchical SPICE `.subckt` Export**, Cleanroom Fab / 193nm DUV Litho+OPC / FIB-SEM, Live PCells, 9-Mode BSIM4 Pro SPICE + `gm/Id` PDK Lab, 12 Themes, GDSII & 8-Ch VLSI 101 Textbook (10,500+ checks across 12 suites) |
| **EM Studio** | `v1.3.0` | [**Launch ↗**](https://eeenhub.com/em/) | [`labs/em-studio/`](labs/em-studio/) | Hardware WebGL2 GPU 2D TMz/TEz & Web-Worker 3D Maxwell FDTD (CPML), **PCB Cross-Coupling / Crosstalk Workbench** (KiCad/EasyEDA Gerber RS-274X, Kirschning–Jansen + 1D Telegrapher FDTD mV `NEXT`/`FEXT` Oscilloscope, 2D Cross-Section E-Field Lines, 4-Port S-Params, 2L vs 4L Compare), 4 Real-FDTD Design Labs, 24/24 Shape/Port/Probe Anatomy Guides, Draggable Ports/Probes, 50 Ω VNA ($S_{11}/S_{21}$ + Smith Chart + `.s1p`/`.s2p`), 8-Ch EM 101 Textbook (20/20 Vitest benchmarks) |
| **FEM Studio** | `v1.0.0` | [**Launch ↗**](https://eeenhub.com/fem/) | [`labs/fem-studio/`](labs/fem-studio/) | Unstructured Bowyer–Watson Delaunay P1/P2 (6-node LST) 2D Multiphysics FEM (6 Modules: Electrostatics, Magnetostatics, Thermal, Coupled $\sigma(T)$ Joule Heating, Structural, Modal Eigenfrequency), Zienkiewicz–Zhu Adaptive Refinement, True 3D Volumetric `H8-IM` MEMS & `.STL`/`.OBJ` Lab (Micromirror, Cantilever, Heatsink), WebGL2 GPU, 16 Curated Labs, ParaView `.vtk` Export, 8-Ch FEM 101 Textbook (20/20 Vitest benchmarks) |

---

## 1. VLSI Studio (`v1.9.8`)

> **Live Demo:** **[eeenhub.com/vlsi](https://eeenhub.com/vlsi/)** · **Source:** [`labs/vlsi-studio/`](labs/vlsi-studio/)

A browser-based CMOS IC layout, RTL-to-GDSII synthesis, schematic, verification, and RF/analog simulation studio built from first principles:

- **Real Multi-Variant PDK Components, Zero-Config PDK Folder Drop, `ngspice-46` Model Sanitizer & 100× Faster 50k Full-Chip Engine (`v1.9.8`):**
  - **Per-Transistor Multi-Vt / Core+IO PDK Components & Real PDK Passive `.subckt` Simulation:** Browse and stamp every discovered MOSFET variant (Core, IO, LVT, RVT, HVT) plus real PDK poly resistor & MIM/MOM capacitor models directly from `+ PDK`, Schematic Composer, or `Circuit → MOSFETs` (polarity-specific `ndiff`/`pdiff` tagging keeps shared-poly NMOS/PMOS models independent), with automatic multi-library corner routing in `ngspice-46`.
  - **Zero-Config Whole-Folder PDK Drop & `ngspice-46` Clean-Room Sanitizer:** Recursive folder drop (`Select PDK Folder`), vendor-neutral SVRF (`.cal`/`.drc`) & `.rul` DRC parsers, `M7–M12` BEOL stacks, unified `DIFF` + `NPLUS`/`PPLUS` implant wiring, collapsible **PDK Intake Report Card**, exact `ngspice-46` parameter allowlists (`LEVEL 1/2/3/8/14/49/54`), `O(N)` `.scs` transpiler, partial `.prot/.unprot` stripping, spaced continuation joining, and 4/5/6-port subckt biasing (`99/99` PDK & GDS stress tests PASS).
  - **Direct `.gds.zip` & 100× Faster 50k-Polygon Full-Chip Engine:** Zero-dependency PKZIP `.gds.zip` extraction, integer-keyed 2D `SpatialRectGrid` extraction (`18.4 s → 112–372 ms`), `O(V²)` Prim MST, lazy 120 KB SPICE preview, clickable `LOD N ?` canvas guidance popover, merged-polygon `MIN_WIDTH` DRC, and S/D diffusion diode antenna relief.

- **70–100+ MB Streaming Web-Worker GDSII (`.gds` / `.gds.gz`), Clean-Room Multi-File PDK Importer & Zero-Freeze Large-Die UX (`v1.9.7`):**
  - **High-Speed Streaming GDSII Engine:** Web-Worker `File.stream()` GDSII & gzip `.gds.gz` import/export with compact `Int32` storage, `O(unique_cells)` DAG inspection, fair water-filling + 64-bin log-area structural priority (preserving every bond pad, power ring, ESD block, and core cell on multi-million-polygon dies), automatic visual layer rendering for unmapped GDS layers, and an active-PDK layer mismatch banner (`+ PDK` / `Re-Import .gds`).
  - **Clean-Room Multi-File PDK Importer:** Select or drop `.tf` + `display.drf` + `.layermap`/`.map` + nested `.lib`/`.l`/`.inc`/`.scs` (BSIM3/BSIM4/PSP103 multi-bin) decks together strictly in local browser memory with live `ngspice-46` MEMFS mounting (`97/97` PDK & 70.8 MiB GDS stress tests PASS).
  - **77× Faster Large-Die Sign-Off & Universal `%` Progress Bars:** Fixed millimeter-die low-zoom frustum culling and CMP tile density overhead (`5,570 ms → 72 ms`), added non-blocking instant startup with 1-click `Load Chip` for `>4,000`-shape saved layouts, and wired live `%` progress bars across every large file/project load, restore, PDK upload, and GDS export.

- **Live 3D SPICE Replay inside 3D Silicon Explorer, Multi-File Verilog / `` `include `` RTL Studio & Large-Chip Performance Overhaul (`v1.9.6`):**
  - **Walk Inside Real BSIM4.8 `.TRAN` Waveforms & 3D Current Streams (`3D Walk` / `P`):** A zero-rebuild WebGL2 `2048×8` GPU palette texture colors every M1–M6 metal bridge, poly gate, diffusion, and tungsten via at 60 FPS while chunky 3D glowing carrier capsules stream along conducting MOSFET channels, camera-local metal traces, and vertical via pillars — with an `I_DD(t)` sparkline dock, `⚡ Peak I` jump, standing-wire `V(t)` / CPU Assembly cycle readout, `Open Sim (.TRAN)` guidance when no simulation exists, and zero-overlap desktop & mobile (`390×844`) replay controls.
  - **Multi-File Verilog / SystemVerilog & `` `include `` Synthesis:** Multi-file picker & drag-and-drop with monochrome CAD file tabs, comment-aware missing `` `include `` quick-add, cross-file `` `define `` / SV `package` ordering, task-aware 0-port testbench auto-skipping, and a built-in **Multi-File ALU (`` `include ``)** preset verified across all 7 Open PDKs (`183/183` Yosys tests PASS).
  - **Large-Chip 3D & SPICE Performance:** `12λ` `O(1)` spatial-hash collision/shadow queries, zero-allocation GPU palette packing, `WeakMap` model-card caching, camera-proximity 3D carrier prioritization, and strict hidden-tab SPICE suspension (zero background `ngspice` CPU usage outside `Sim`).

- **Projects Workspace (IndexedDB Auto-Save + Disk & Dropbox / Google Drive OAuth2), Full-Screen RTL Studio with Verilog Auto-Sanitizer, Analog Sense Live X-Ray & Zero-Flash CAD Polish (`v1.9.5`):**
  - **Projects Workspace & Zero-Backend Cloud Sync:** Automatic IndexedDB persistence with vector silicon thumbnails and seamless `F5` session recovery (Layout + Schematic + Subcells/RTL + LVS + SPICE), File System Access API in-place `Ctrl+S` saving into local Google Drive / Dropbox / OneDrive / Git folders, drag-and-drop import, full workspace bundle export/import, and browser-native bidirectional **Dropbox (OAuth2 PKCE App Folder)** & **Google Drive (`drive.file`)** sync.
  - **Full-Screen RTL → GDSII Studio & Verilog Auto-Sanitizer (`RTL Lint`):** Dedicated full-screen Verilog IDE with line-numbered editor, `.v` upload, 1-click top-bar `RTL` and in-studio `Guide` overlay, and comment/string-aware pre-synthesis sanitization that automatically strips simulation-only `` `timescale ``, `$display`/`$monitor`/`$finish`, `initial`, `#delays` (preserving `#(parameter ...)`), and 0-port testbenches.
  - **Analog Sense Live X-Ray (`Shift+A`):** Real-time common-centroid differential-pair / current-mirror symmetry & `Vos` overlay, tile-coalesced Sakurai–Tamaru inter-net coupling `C_c` arcs with genuine `ngspice-46` BSIM4.8 PEX injection, STI/LOD outer-edge dummy-poly audit, and live operating-region badges.
  - **Precision Desktop CAD Craft:** Zero-flash pure-vector obsidian `LaunchSplash`, velvety modal choreography, streamlined single-focus `Welcome` notice (zero stacked startup popups), monochrome `File`/`Generate` menus, and 3-tier Schematic LOD (`10,300+` automated verification checks across 12 suites).

- **Real Yosys 0.57 WASM Verilog→GDSII, Advanced P&R (`OTC M2–M5` Manhattan), 1,088-MOSFET CPU Assembly on BSIM4.8, Substrate Soft-Connect DRC & Graphite Desktop EDA UI (`v1.9.0`):**
  - **Yosys 0.57 WASM + ABC Synthesis, Hard Macros & Macro Re-Spin ECO:** Lazy-loaded ISC-licensed `@yowasp/yosys` (`0.57`) Web Worker synthesizes combinational & sequential Verilog-2005/SV (buses, `case`, `if/else`, adders, counters, CPUs) into DRC-clean CMOS standard-cell hierarchies (`INV_X1 / NAND2_X1 / NOR2_X1`), with transparent ~10.8 MB one-time download disclosure, 0 MB offline Boolean fallback, non-destructive **Insert as Hard Macro** (clean module-only pins in Schematic & `.subckt`), and 1-click **Edit RTL → Update Macro In-Place** ECO.
  - **Live `<10 ms` Advanced Place & Route + Over-the-Cell Manhattan `M2–M5` + Design Reports:** Switch live without re-running Yosys between **Topological**, **Barycenter**, and **Simulated Annealing** placement, **Standard** vs. **ASIC Flipped Shared-Rail** alternating rows, configurable rows (`Auto / 1–8`), and **Left-Edge (`M2/M3`)**, **Dedicated**, or PDK-aware **Over-the-Cell Manhattan (`OTC M2–5`: `M2 H · M3 V · M4 H · M5 V`)** routing — shrinking the 1,088-MOSFET CPU die area up to **-82%** and HPWL **-57%** (`0 DRC`, `0` false MIM passives, `1088/1088` LVS Clean) alongside a bilingual **Manhattan & Inter-Layer Coupling** educational trade-off guide, `(?)` P&R glossary, and full-tab printable/PDF + `.md` **RTL Design Reports**.
  - **Run Real Assembly & Bus Vectors on 1,088+ BSIM4.8 MOSFETs + Replay on Silicon:** Built-in 294-cell / 1,088-MOSFET 4-Bit Harvard RISC CPU (`bilgi_cpu4`) + universal **Assembly / Bus Vector → SPICE `PWL`** compiler running on real **`ngspice-46 BSIM4.8.2`**, live **Transistor-Verified Execution** traces (`PC`, `ACC`, `REG_B`, `CF`, `ZF`), real setup-time `f_max` probing, and **Replay on Silicon** voltage animation directly on the layout.
  - **Guard-Ring & Substrate Soft-Connect DRC/ERC:** Catches catastrophic real-silicon tape-out bugs that classic RC post-layout extractors miss (`SUBSTRATE.VDD_GND_SHORT`, `SUBSTRATE.SOFT_SHORT`, `WELL.NTAP_TIED_TO_GND`, `TAP.NTAP_OUTSIDE_NWELL`, `TAP.PTAP_INSIDE_NWELL`) while respecting Triple-Well isolated `dnwell` P-Wells and automatically omitting substrate taps on remapped subcircuit `GND` rails (e.g., current-starved `VTAIL`).
  - **Graphite Desktop EDA Redesign, True Hierarchical `.subckt` Export & Step-by-Step Guides:** Matte **Graphite/Carbon** default theme, streamlined 5-tab right inspector (`SPICE | LVS | Circuit | DRC | Sim`), lazy-loaded Schematic Composer (`-193 KB` initial JS), true post-order hierarchical `.subckt`/`X` SPICE export & hierarchical SDL, deep `0.02×` zoom-out + fast `O(1)` 3D Silicon Explorer, interactive bilingual **Workflow Guides** (`Guide` button, desktop & mobile `390×844`), and 1-click `Modes` access (`10,200+` automated verification checks across 11 suites).

- **Precision EDA Instrument UI Overhaul, `IBM Plex Sans` + `JetBrains Mono`, Single-Frame Theme Switching & 43% Lighter Initial Load (`v1.8.2`):**
  - **Unified Precision-Instrument Workspace & All 15 Studio Modals:** Upgraded the entire studio to **IBM Plex Sans + JetBrains Mono** with universal `tabular-nums` (jitter-free coordinates, zoom readouts, MOSFET `W/L`, and SPICE telemetry), calm neutral CAD chrome with focused single primary CTAs, flush hairline inspector tabs, a 3-cell Active PDK spec strip, an active mask swatch in the status footer, redesigned Schematic Composer component cards (`1280px` / `1440px` zero-clipping headers), and cohesive instrument headers across the Pro SPICE Oscilloscope, 3D Stack, Fab Time-Machine, 193nm Litho/OPC, Microscope/FIB-SEM, JEDEC Package, PCell, RTL→GDSII, and Textbook views.
  - **Instant Synchronous Theme Switching & Daylight Accessibility:** Single-frame Dark ↔ Light Paper switching (`0 ms` color-transition lag) with complete WCAG AA contrast tokens across all 12 themes (`light-paper`, `sakura-blush`, `lavender-atelier`) while strictly preserving physical CMOS mask colors, universal modal dialog ARIA (`role="dialog" aria-modal="true"`), and global `:focus-visible` keyboard navigation.
  - **On-Demand Modal Code-Splitting (`-43%` Initial JS):** Lazy-loaded 16 heavy studio modals and the SPICE workbench on demand (`2.57 MB → 1.47 MB`, `438 KB` gzipped initial chunk; `-19 KB` leaner CSS).

- **60 FPS 3-Tier LOD Rendering Engine, Precomputed `O(N)` Geometry Cache, Clean CMP Dummy-Fill Net Isolation & 3D Mobile Gamepad (`v1.8.1`):**
  - **Automatic 3-Tier Level-of-Detail (`LOD 0 / 1 / 2`) & `O(N)` Edge Cache:** Replaces per-frame `O(N²)` seam-cutting, per-frame hierarchy flattening, and per-frame GPU hatch pattern creation with coordinate-hashed `O(N)` seam-free perimeter precomputation, `WeakMap` hatch pattern caching, zero-allocation viewport frustum culling, Macro Cell LOD proxies, adaptive major grid scaling, and `O(1)` batched selection — delivering locked 60 FPS pan, zoom, and 900-shape selection even with **1,800+ CMP dummy fill tiles** on screen.
  - **Clean CMP Dummy-Fill Isolation & `O(N)` Spatial DRC/Sign-Off:** Isolated floating CMP dummy fill tiles no longer bloat the extracted electrical netlist (zero bogus dummy nets while preserving 100% short-circuit detection if any tile bridges active metal/vias), backed by spatial-hashed DRC spacing, CMP union-area sweep-line, and dummy fill generation (`10,041` automated checks across 10 suites).
  - **3D Silicon Explorer Mobile HUD & Multi-Touch Gamepad:** Rebuilt mobile overlay with a zero-overlap 2-row `100dvh` HUD, `360°` virtual analog thumbstick, multi-touch orbit + 2-finger pinch-zoom + tap-to-flip port beacons, and hold-to-Jetpack / Down / Grapple / Flip controls across portrait and landscape phones.

- **3D Silicon Walk Explorer, Replay SPICE on Silicon, Virtual Fab / 193nm Litho+OPC / FIB-SEM, Hierarchical Block Schematics, Live PCells & Foundry Sign-Off Guides (`v1.8.0`):**
  - **3D Silicon Walk (`Shift+F`):** First/third-person & ISO 45° Twin-Ion Jetpack explorer directly on your live 3D CMOS die — click glowing port beacons to flip pin voltages (`0V ↔ VDD`) with electric shockwave rings and golden current sparks racing across active metal traces.
  - **Replay SPICE on Silicon:** Animate real `ngspice-46 + KLU · BSIM4.8.2` branch currents (`0.01%` KCL parity), Manhattan metal electron flow, MOSFET channel pinch-off, and capacitor E-fields directly over the 2D mask synchronized with the `.TRAN` oscilloscope.
  - **Virtual Cleanroom Fab (`Shift+P`), 2D FFT 193nm Litho + Auto-OPC & FIB-SEM Photo Studio:** Watch your layout fabricated step-by-step across the active Open-PDK stack, simulate 2D partially-coherent Abbe diffraction with live serif/hammerhead Auto-OPC, and inspect realistic brightfield/darkfield optical & `54,000×` FIB-SEM micrographs.
  - **Hierarchical Block Schematics, Live Parametric PCells & Internet SPICE Importer:** Double-click enterable schematic subcell blocks (master edit propagation, Fork Master, SREF → Block reconstruction); tweak placed PCells (MOSFET, Diff Pair, Interdigitated Current Mirror, Guard Ring, Poly Res, MIM/MOM Cap) live in place with instance-scoped pins (`:SRC`/`:IREF`/`:IOUT`) and 1st-click LVS-clean `Sync ECO`; import real `.cir`/`.sp`/`.subckt` decks with automatic DC bias extraction, mouse-wheel/drag-box oscilloscope zoom, and zero-dead-knob 4-arg `.TRAN`/`.DC` step fidelity.
  - **Foundry Same-Well Latch-Up, Layout/Sch ERC, Multi-Layer M1–M6 CMP Dummy Fill & `(?)` Physics Guides:** True same-N-Well contacted N-Tap & Deep-N-Well Latch-Up detection with live rose canvas halos, per-layer (`+ Fill M1/M2/…`) & 1-click Auto-Fill Low Layers CMP dummy metal tiling, unmistakable `PASS`/`WARN`/`FAIL` badges, and bilingual `(?)` plain-language physics guides explaining what each rule checks, why silicon fails, and how to fix it (`10,033` automated verification checks across 10 suites).

- **Magnetic Smart Pin Assist, Whole-Net Metal Surface Auto-Via, Fullscreen Pro Scope Stimulus Bench & Procedural Neon Grid / Storm Modes (`v1.7.3`):** Live open-port beacons for SREF/AREF subcells, passive PCells, and bare MOSFET pins; whole-net metal surface magnetic snapping lets you land anywhere along wide metal rails or MIM capacitor plates with automatic PDK-exact Zero-DRC Contact/Via staircases, Intermediate-Layer Via Short Protection, Net-Aware Short-Circuit Guards, 1-click Placement/Drag Quick-Stitch proposals, exact-width `Wire Continue` priority on existing buses, mirrored passive Ratsnest orientation fidelity (`R1:IN`/`R1:OUT`), 1-click **New Blank Circuit** controls, smart prefixed output classification (`R1:OUT`/`C1:OUT` → `[OUT]`, unknown passive nodes Hi-Z), per-pin `Off (Hi-Z)` un-drive, full Stimulus/Timing/Driven-Source controls directly inside the fullscreen Pro Oscilloscope, and two ultra-lightweight (`~3 KB` gzipped, 0 external assets) 60 FPS procedural Canvas2D Lab Modes (**Neon Grid `⇧N`** holographic laser-grid + optical trace pulses, and combinable **Storm & Leaves `⇧R`** gentle rain, occasional lightning & drifting leaves) (`7,043` automated verification checks).
- **Built-In `ngspice-46 + KLU · BSIM4.8.2` Pro SPICE Engine & Standalone `gm/Id` PDK Lab (`v1.7.2`):** Upgraded the default simulator to real **`ngspice-46 + KLU` running BSIM4.8.2** compact models inside a lazy-loaded, non-blocking Web Worker (`0 KB` on initial layout load; ~2.47 MB gzipped on first Sim click & cached thereafter) across all 9 circuit modes (`.TRAN`, `.DC`, `.AC`, `.OP`, `S-Param`, `Z-Param`, `.NOISE`, `PVT`, `.MC`) with native support for uploaded open-PDK SPICE decks, 1-click `Quick Preview` mode, and a standalone **PDK Device Lab (`gm/Id`, `gm·ro`, `fT`, `Id/W`)** across Sky130A, GF180MCU, IHP SG13G2 & FreePDK45.
- **Calm 2-Row SPICE Inspector, Fullscreen Pro Scope, `.AC` Dual Cursors & Adversarial Physics Audit (`v1.7.2`):** Plot-first 2-row SPICE header with Engine/Corner/Temp popover, direct Row-2 `CSV` & `.cir` exports, full-bleed Desktop & Mobile Pro Oscilloscope with live solving banner, `.AC` hover crosshair + dual `C1/C2` Bode delta/roll-off cursors (`dB/dec`), universal selectable Input/Output/Differential ports + custom pin drivers (`+ Drive Pin`), automatic floating-polygon pruning (zero spurious startup transients), signed-`Vgs` deep-triode `.OP` classification for series stacks & transmission gates, PSRR/VDD-sweep safety, Schematic multi-wire marquee/`Ctrl+A`/`Delete` + clean click-empty deselect, and an 8-suite **Adversarial SPICE Physics & Mutation Audit**.

- **Unified Lab Modes — Zen Mode (`Z`), Shannon Switch View (1937, `Shift+S`) & 60 FPS Arcade Lab FX (`v1.7.0`):** Consolidated all interactive studio experiences into one uncluttered **Modes** menu (with first-visit `v1.7.0` spotlight callout and automatic close on Zen toggle):
  - **Silicon Atelier Zen Mode (`Z`):** Choreographed distraction-free full-canvas editing with mist-dissolve panels, atomic `useLayoutEffect` repaint (zero canvas flicker, dead-center circuit lock), staggered watercolor layer paint beads, and automatic full-screen Zen on mobile viewports.
  - **Shannon Switch View (1937, `Shift+S`):** Renders every extracted PMOS/NMOS device as a live mechanical relay switch directly on the mask layout — click any on-canvas `IN` switch pill (or bottom switchboard / `Auto` cycle) to snap switch blades open/closed and watch logic voltage paths light up instantaneously.
  - **Arcade Lab FX (60 FPS Overlay):** Optional toggleable physics-coupled visual & WebAudio engine (6 independent switches) featuring closed-gate-obeying helmeted **Charge Critters**, drop-on-release **dust puffs** (zero mid-drag spam), local channel **`+PMOS` / `+NMOS`** transistor birth callouts, short-circuit sparks, and DRC/LVS celebrations.
- **Mobile-First Overhaul, Luminous Monolithic Probe, Compact Solo Layer (`S`) & 3× HiDPI PNG/SVG Exports (`v1.7.0`):** Full `100dvh` portrait & landscape mobile layout with guaranteed **Mobile Selection Action Bar** (instant Delete), 1-stroke touch drag-to-wire routing + compact Wire HUD, 2-stage Mobile SPICE drawer with touch waveform scrubbing, and `2×3` Mobile Modes popover; seamless electric-gold **Monolithic Net Probe** (zero Hanan tile seams, topmost visible conductor priority); zero-gap `18×18px` **Solo Layer (`S`)** isolation + `Alt+Click` eye across desktop, Zen beads, mobile drawer, and 3D modal; and **3× HiDPI PNG** export alongside every **SVG** export across Schematic Composer, Schematic Inspector, and Layout Image export.
- **True 3D Triple-Well (Deep N-Well), Thick HV Oxide, MIM & SalBlock Voxels + Inter-Layer Foundry DRC (`v1.7.0`):** Detailed 3D Silicon viewer physically carves buried **Deep N-Well (`dnwell`)** + **Isolated P-Well** pockets, thickens gate oxide under **HV-Ox** masks, and renders **Salicide-Block (`res_high`/`res_xhigh`)**, **MIM CAPM dielectric**, **RF Inductor**, and **Passivation Pad** layers — backed by 6 inter-layer DRC checks (`DNW.NO_NWELL_RING`, `DNW.ENCLOSURE_NDIFF`, `HVOX.ENC_GATE`, `SALBLOCK.CONTACT`, `MIM.PLATES_MISSING`, `PASSIV.METAL_ENCLOSURE`) and dynamic **Metal 3/4** Schematic-Driven Layout (SDL) routing.
- **3-Tier Pro Open-PDK Architecture & Universal Foundry File Importer (`v1.6.7`):** Supports Core CMOS layers (Tier 1), Secondary Device & Analog Masks (Tier 2), Packaging/Sign-Off & Unlimited Custom Layers (Tier 3), and preserved Auxiliary layers (Tier 4) with instant layer/GDS search across **400+ layers**. Built-in universal parser handles **KLayout `.lyp` & `.lyt`** (including nested `<group-members>` XML), **Technology LEF (`.tlef`/`.lef`)**, **Stream Layer Maps (`.layermap`/`.map`)**, **Standard S-Expression `.tf`**, **Magic `.tech`**, and **BSIM3/BSIM4 SPICE models** (tested against real public open-PDK decks: **IHP SG13G2**, **Sky130A**, **GF180MCU**, **FreePDK45**, **ASAP7**, and **GT2N**) with lossless binary **GDSII (`.gds`)** round-trip and true mask-driven resistor/MIM/HV extraction.
- **Bidirectional Layout ↔ Schematic Composer (ECO) & Stub-Free Orthogonal Wire Sliding (`v1.7.0`):** Full-screen schematic capture with stub-free collinear T-junction orthogonal wire-segment sliding, Kirchhoff-exact solder dots, live ERC, topology-aware **Auto-Tidy**, multi-finger folding (`m=N`) with topology-exact **in-place multiplier updates**, off-state lithography dummy filtering, and non-destructive incremental sync in **both directions** (MOSFETs, Poly Resistors, MIM & MOM Capacitors).
- **Real-Time Physical Extraction, Unified LVS/Ratsnest, Split-Net & Shorted-Pin DRC & Sign-Off (`v1.6.4`):** True physical Union-Find netlist extraction shared across LVS and Ratsnest flylines (zero label-name virtual-connects — physically disconnected duplicate labels disambiguate to `IN#2..IN#N`, trigger `SPLIT-NET` ERC warnings, fail LVS with `NET_OPEN`, and render automatic MST **Open-Net Ratsnest Flylines**; placing two distinct pin labels such as `VDD ↔ IN` or `IN ↔ OUT` anywhere on the same continuous conductor raises hard `SHORT.LABEL` / `SHORT.VDD_GND` DRC errors boxed on the conflicting pins and fails LVS with `NET_SHORT`), interactive DRC with 1-click Auto-Fix, graph-based LVS, Latch-Up tap-distance & CMP metal density heatmaps, and 2D Silicon Cross-Section slicer.
- **Pro SPICE, RF 2-Port S/Z-Param & Adjoint `.NOISE` Engine (`v1.6.1`):**
  - 2nd-order **Trapezoidal `.TRAN` integration** (switchable vs Backward Euler) with explicit floating MOSFET **$C_{gd}$ / $C_{gs}$ Miller feedthrough** (revealing authentic overshoot/undershoot spikes), 1-click **`Unit Step u(t)` / `Fall Step` / `Pulse`** presets, explicit `T_stop`, `Δt (1–25 ps)`, `Edge tr/tf (5–200 ps)`, live `%` progress, and **On-Demand `Run Sim`** snapshotting so layout editing stays 60 FPS lag-free.
  - `.DC`, `.AC` Bode, PVT Corners, Monte Carlo mismatch, 2-Port MNA **S-Parameters + Smith Chart + $f_T$/$f_{\max}$ + Rollett $K$/$\mu$ + Touchstone `.s2p`**, **Z-Matrix**, and **Adjoint-MNA `.NOISE`** ($4kTR$ thermal + $1/f$ flicker + per-device noise breakdown + IEEE Noise Figure).
- **Parametric Cells (PCells) & Open Educational Tech Decks:** Multi-finger MOSFETs (with DRC-clean dummy ties & guard rings), ABBA / 2D Quad Common-Centroid Differential Pairs, interdigitated Current Mirrors, serpentine Poly Resistors, and MIM/MOM Capacitors — inspired solely by publicly available Apache-2.0 open PDKs (**Sky130A**, **GF180MCU**, **IHP SG13G2**, **FreePDK45**, **SCMOS**).
- **3D Silicon, JEDEC Packaging, PCB, Atelier Themes & Interactive Textbook:** Live 3D die stackup, QFN/TQFP/BGA wirebond package visualizer, 4-layer FR-4 evaluation PCB view, 12 layer-safe themes (including **Rosé Velvet**, **Sakura Blush**, **Lavender Atelier**, and **Industrial Paper Light**), RTL → GDS synthesis demo, and a **side-by-side 8-chapter bilingual (EN/TR) VLSI 101 → Tape-Out Interactive Textbook**.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/vlsi-studio-rf-noise.png" alt="VLSI Studio RF S-Parameters, Smith Chart, Noise & Interactive Textbook" />
      <p align="center"><sub><b>RF S-Parameters, Smith Chart, Adjoint .NOISE & Side-by-Side Textbook</b></sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/vlsi-studio-opamp.png" alt="VLSI Studio Two-Stage Miller Op-Amp Layout & .AC Bode Simulation" />
      <p align="center"><sub><b>Two-Stage Miller CMOS Op-Amp (OTA + Poly Rz + MIM Cc) & Live .AC Bode</b></sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/vlsi-studio-pkg.png" alt="VLSI Studio 3D Silicon & JEDEC Wirebond Package View" />
      <p align="center"><sub><b>3D Silicon Stackup & JEDEC Wirebond Package Visualizer</b></sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/vlsi-studio-pcb.png" alt="VLSI Studio 4-Layer FR-4 Evaluation PCB View" />
      <p align="center"><sub><b>4-Layer FR-4 Evaluation PCB & Signal Integrity View</b></sub></p>
    </td>
  </tr>
</table>

---

## 2. EM Studio (`v1.3.0`)

> **Live Demo:** **[eeenhub.com/em](https://eeenhub.com/em/)** · **Source:** [`labs/em-studio/`](labs/em-studio/)

A real-time full-wave Maxwell electromagnetic simulator, **PCB Cross-Coupling / Signal Integrity workbench**, and RF antenna laboratory running directly in the browser:

- **Scientific PCB Cross-Coupling & Crosstalk Workbench (`v1.3.0`):**
  - **Real Gerber RS-274X Import (KiCad 7+ / EasyEDA):** Parses `%AMRoundRect` macros, `%LPC/%LPD` copper polarity layers, and exact Douglas–Peucker `G36/G37` copper pours — automatically flagging the Top parallel-trace **3W crosstalk hotspots** on a color-coded full-board Risk Map with 1-click **Zoom Pair** and direct **2D Wave Lab** launch.
  - **Coupled-Trace Physics & Exact 1D Telegrapher FDTD Oscilloscope:** Computes Hammerstad–Jensen / Kirschning–Jansen even/odd-mode impedances ($Z_{0e}, Z_{0o}$), coupling factors ($k_L, k_C$), and runs a true coupled transmission-line Telegrapher FDTD transient solver plotting live **Near-End (`NEXT`)** and **Far-End (`FEXT`)** victim noise in **millivolts (mV)** across **Matched ($Z_0$)** and **CMOS High-Z** terminations — with instant **1-click 2-Layer (`1.6 mm`) → 4-Layer (`0.2 mm`)** stackup mitigation comparison (e.g., watching `131 mV` crosstalk plunge to `< 6 mV`).
  - **2D Cross-Section Electric Field Streamlines & 4-Port Modal S-Parameters:** Visualizes Method-of-Images electrostatic field lines above the reference GND plane (making it visually obvious why tall 2-layer boards leak red coupling flux into adjacent victim traces while thin 4-layer stackups lock green return flux into GND), exact passive 4-port S-parameter frequency sweeps ($\sum |S_{i1}|^2 = 1.000$), and downloadable `.md` SI audit reports.
- **4 Real-FDTD Interactive Design Labs & 24/24 Preset Anatomy Guides (`v1.3.0`):** Side-by-side hands-on design missions (**5.8 GHz Microstrip Patch**, **14 GHz Waveguide Cutoff**, **18 GHz Dielectric Lens**, **4.5 GHz PCB Guard Shield**) graded directly by the live FDTD/VNA solver, paired with bilingual Anatomy Cards for all 24 curated presets explaining *why every geometry has its exact shape*, *why ports & probes sit where they do*, and 4 visual DIY port-placement schematics (`Dipole`, `Patch`, `IFA`, `Waveguide`).
- **Beginner-Friendly VNA Clarity, Draggable Ports/Probes & Auto-Reset (`v1.3.0`):** Plain-language **Power Delivery Bar** (`Power Delivered %` vs `Reflected Echo %`), explicit **Port vs. Field Probe** measurement provenance, direct mouse dragging & inline renaming for Ports (`P1`/`P2`) and Field Probes (`⊕`), instant FDTD auto-reset on geometry edits or frequency-slider drags, and a `New to EM? Start Here` launch spotlight.
- **Hardware WebGL2 GPU 2D & True 3D Vector Maxwell FDTD Engine:** Real-time 2D TMz / TEz Yee-grid solver rendered on **WebGL2 GPU** (with automatic Canvas2D fallback) plus background **Web-Worker 3D Volumetric FDTD** with full 6-face dual-tangential Mur ABC, multi-port/phased-array/polarization excitation (`Ex/Ey/Ez/Hz`), exact 3D Maxwell vector far-field integration (producing true 3D dipole tori with axial nulls, directional Yagi/phased-array beams, and broadside patch domes), Linear `|E|` / Log `dB` 3D pattern scaling, live 50 Ω VNA ($S_{11}/S_{21}$, VSWR, Smith Chart, `.s1p`/`.s2p`), 8-chapter bilingual EM 101 Textbook, and **20/20 Vitest physics & PCB-SI benchmarks**.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/em-studio-pcb-crosstalk.png" alt="EM Studio v1.3.0 PCB Cross-Coupling & Crosstalk Inspector with KiCad Gerber Risk Map and 1D Telegrapher FDTD mV Oscilloscope" />
      <p align="center"><sub><b>PCB Cross-Coupling / Crosstalk Workbench — Gerber Risk Map, 1D Telegrapher FDTD mV NEXT/FEXT Scope & 2L→4L Mitigation</b></sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/em-studio-pcb-xsection.png" alt="EM Studio v1.3.0 2D PCB Cross-Section Electric Field Lines showing Aggressor-to-Victim Coupling vs Ground Return" />
      <p align="center"><sub><b>2D PCB Cross-Section Electric Field Streamlines — Why 1.6 mm FR-4 Leaks Red Coupling Flux to Adjacent Victim Traces</b></sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/em-studio-design-lab.png" alt="EM Studio v1.3.0 Real-FDTD Verified 5.8 GHz Microstrip Patch Design Lab" />
      <p align="center"><sub><b>Real-FDTD Verified Design Lab (5.8 GHz Patch, S₁₁ = −38.5 dB, VSWR 1.02) & Guided Anatomy Workflow</b></sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/em-studio-phased.png" alt="EM Studio Beam-Steered Phased Array FDTD & Live VNA" />
      <p align="center"><sub><b>Real-Time WebGL2 Maxwell FDTD Phased Array Beam-Steering & Far-Field Pattern</b></sub></p>
    </td>
  </tr>
</table>

---

## 3. FEM Studio (`v1.0.0`)

> **Live Demo:** **[eeenhub.com/fem](https://eeenhub.com/fem/)** · **Source:** [`labs/fem-studio/`](labs/fem-studio/)

A browser-based unstructured-mesh 2D Multiphysics & 3D Volumetric MEMS Finite Element Method (FEM) laboratory:

- **Boundary-Conforming Bowyer–Watson Delaunay P1 / P2 Mesher:** Generates conforming triangular meshes with selectable **P1 linear** or **P2 6-node quadratic (LST)** elements, interactive **Zienkiewicz–Zhu (`ZZ`) adaptive mesh refinement**, and automated **$h$-convergence verification** plots.
- **Six Coupled 2D Multiphysics Solvers:**
  1. **Electrostatics** — Poisson/Laplace potential, electric field $\mathbf{E}$, energy-derived capacitance, and dual-FEM microstrip characteristic impedance $Z_0$.
  2. **Magnetostatics** — Vector potential $A_z$, flux density $\mathbf{B}$, high-permeability iron cores ($\mu_r = 2000$–$20000$), coil windings, and NdFeB permanent magnets.
  3. **Steady-State Thermal** — Conduction + convective Robin fin boundaries, heat flux vectors, and thermal resistance extraction.
  4. **2-Way Coupled Joule Heating** — Self-consistent electro-thermal iteration with temperature-dependent electrical conductivity $\sigma(T)$.
  5. **2D Structural Mechanics** — Plane stress / plane strain elasticity, deformed shape scaling, principal & Von Mises stress contours.
  6. **Shift-Invert Modal Eigenfrequency** — Extracts and animates the first 6 natural resonant modes and eigenfrequencies.
- **True 3D Volumetric `H8-IM` MEMS & `.STL` / `.OBJ` Import Lab:**
  - 8-node **Incompatible-Mode hexahedral (`H8-IM`)** 3D continuum solver (shear-locking free for thin beams and plates!) coupled to a conservative 5×5 sub-ray voxelizer supporting custom user-uploaded **`.STL` and `.OBJ`** 3D CAD meshes.
  - Built-in MEMS & thermal 3D benchmarks: **2-Axis Torsional Micromirror** (modal eigenfrequencies & electrostatic tilt), **AFM Cantilever Beam**, and **3×3 Pin-Fin Heatsink**, with interactive watertight clip plane, **WebGL2 GPU** surface/solid rendering, and **Web Worker `%` progress**.
- **16 Curated Labs, ParaView Export & FEM 101 Textbook:** Interactive 8-chapter bilingual (EN/TR) FEM 101 textbook, direct **ParaView `.vtk`**, `.csv`, and `.md` engineering report exports, and **20/20 Vitest analytical physics benchmarks** passing.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/fem-studio-2d.png" alt="FEM Studio 2D Unstructured Delaunay Multiphysics FEM & FEM 101 Textbook" />
      <p align="center"><sub><b>2D Unstructured Bowyer–Watson Delaunay P1/P2 Multiphysics FEM & WebGL2 Field View</b></sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/fem-studio-3d-mems.png" alt="FEM Studio True 3D Volumetric H8-IM MEMS Micromirror & STL/OBJ Lab" />
      <p align="center"><sub><b>True 3D Volumetric H8-IM MEMS Lab (Torsional Micromirror, Cantilever & .STL/.OBJ Import)</b></sub></p>
    </td>
  </tr>
</table>

---

## Quick Local Run

Each lab inside `labs/` is a completely self-contained **React + TypeScript + Vite** static web app (requires Node.js 18+):

### Run VLSI Studio (`v1.9.8`) locally
```bash
cd labs/vlsi-studio
npm install
npm run dev
npm run verify:all  # Run 10,400+ workflow, chaos, tapeout, hierarchy, PCell, replay, PDK, UX-Pro, Yosys, workspace/cloud, BSIM4 & SPICE checks (12 suites)
```

### Run EM Studio (`v1.3.0`) locally
```bash
cd labs/em-studio
npm install
npm run dev
npm test         # Run 20 Vitest 2D/3D FDTD, RF & PCB crosstalk benchmarks
```

### Run FEM Studio (`v1.0.0`) locally
```bash
cd labs/fem-studio
npm install
npm run dev
npm test         # Run 20 Vitest 2D/3D analytical FEM & MEMS benchmarks
```

### Build static production bundles (for GitHub Pages, Netlify, Apache/Nginx, or cPanel)
```bash
# Inside any lab directory — outputs standalone static files to dist/
npm run build
```

---

## Repository Structure

```text
eeenhub-open-labs/
├── LICENSE                 # Apache License 2.0 (copyright, patent, trademark & liability terms)
├── NOTICE                  # Educational independence, AI-assisted & expert-review notice
├── CITATION.cff            # Academic citation metadata (GitHub "Cite this repository")
├── CONTRIBUTING.md         # "Open Source, Fork Freely" read-only release mirror policy
├── SECURITY.md             # 100% client-side privacy & zero-telemetry statement
├── docs/screenshots/       # Santralİstanbul campus & VLSI / EM / FEM preview plates
└── labs/
    ├── vlsi-studio/        # VLSI Studio v1.9.8 (Real Multi-Variant PDK Components Core/IO/LVT/RVT/HVT & PDK Passive .subckt Sim, Zero-Config PDK Folder Drop .tf/.drf/.cal/.rul/.lib/.scs, ngspice-46 Model Sanitizer, Direct .gds.zip & 100× Faster 50k Spatial Full-Chip Engine, 70–100+ MB Streaming Web-Worker GDSII/.gds.gz/.gds.zip, 77× Faster Large-Die Sign-Off & Universal % Progress Bars, Live 3D SPICE Replay GPU Voltage Texture + 3D Carrier Streams, Multi-File Verilog & `include RTL→GDSII, O(1) Spatial-Hash 3D Engine, Projects Workspace + IndexedDB Auto-Save + Disk/Dropbox/Google Drive OAuth2 Sync, Analog Sense X-Ray + C_c BSIM4 PEX, Live P&R Annealing/Flipped/OTC M2–M5 Manhattan, 1,088-MOS CPU Assembly on BSIM4.8, Substrate Soft-Connect DRC/ERC, Zero-Flash Splash, Graphite CAD UI & 3-Tier Schematic LOD, 10,500+ checks)
    ├── em-studio/          # EM Studio v1.3.0 (WebGL2 2D & Worker 3D FDTD, PCB Crosstalk / Gerber SI, 4 Design Labs, VNA)
    └── fem-studio/         # FEM Studio v1.0.0 (2D P1/P2 Multiphysics FEM & 3D H8-IM MEMS / .STL/.OBJ Lab)
```

---

## Academic Citation

If you use **VLSI Studio**, **EM Studio**, or **FEM Studio** in your university courses, laboratory manuals, or publications, please cite this project (or click **"Cite this repository"** on GitHub):

```bibtex
@software{sarioglu2026eeenhub,
  author       = {Sar{\i}o{\u{g}}lu, Baykal},
  title        = {{EEENHUB Open Web Labs: Browser-Based VLSI Studio, EM \& RF Studio, and FEM Multiphysics Studio}},
  year         = {2026},
  version      = {2026.11},
  publisher    = {Department of Electrical \& Electronics Engineering, Istanbul Bilgi University},
  url          = {https://eeenhub.com/},
  license      = {Apache-2.0}
}
```

---

## Fork Freely & Zero-Overhead Release Model

We will continue developing and publishing new official milestones right here and at **[eeenhub.com](https://eeenhub.com/)**. However, to keep our focus on teaching, research, and building new labs rather than external PR administration:

- **External Pull Requests are automatically closed:** This repository is published as an academic release mirror — we do not review or merge external Pull Requests (see [`CONTRIBUTING.md`](CONTRIBUTING.md)).
- **Bug reports & suggestions:** Feel free to share feedback or report bugs via **[GitHub Issues](../../issues)** (reviewed on a best-effort academic schedule).
- **Take the code and build freely!** You are completely welcome to fork this repo, add custom PDKs or extensions, adapt it for your courses, or collaborate with domain experts to turn it into a specialized professional tool in your own repository under **Apache-2.0**.

---

## License, Open-PDK & Legal Notice

- Licensed under the **[Apache License, Version 2.0](LICENSE)** (full text in [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE)).
- **Independent Educational Software:** All solvers and editors were developed from first-principles textbooks and publicly available Apache-2.0 open-PDK documentation (SkyWater SKY130, GlobalFoundries GF180MCU, IHP SG13G2, FreePDK45, and generic MOSIS SCMOS). This repository contains **zero proprietary foundry NDA files or confidential design rules**.
- **Third-Party Open-Source Engines:** VLSI Studio bundles lazy-loaded WebAssembly builds of **[Yosys + ABC via YoWASP](https://yowasp.org/)** ([`@yowasp/yosys`](https://github.com/YoWASP/yosys), **ISC License**) for RTL synthesis and **[ngspice](https://ngspice.sourceforge.io/)** ([`@o.z/ngspice-wasm`](https://github.com/z-wasm/ngspice-wasm), **BSD-3-Clause License**) for BSIM4.8 circuit simulation. Full attribution is preserved in [`NOTICE`](NOTICE).
- **No Warranty, No Liability & No Commercial Affiliation:** Provided strictly *"AS IS"* without warranty of any kind (Apache-2.0 Sections 7–8), and not affiliated with or endorsed by any commercial EDA, RF, or FEM software vendor or semiconductor foundry. Anyone modifying or redistributing a fork assumes sole responsibility for their modifications and must clearly mark changed files per Apache-2.0 Section 4(b). Always validate designs with domain experts and certified sign-off tools prior to commercial fabrication, RF compliance, or safety-critical use.

---

<div align="center">
  <sub>Built at <b>Istanbul Bilgi University · Department of Electrical &amp; Electronics Engineering (EEEN)</b> · Santralİstanbul Campus · <a href="https://eeenhub.com/">eeenhub.com</a></sub>
</div>
