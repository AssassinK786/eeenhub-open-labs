# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Audience
- Undergraduate and graduate electrical/electronics engineering (EEEN) students learning CMOS IC layout, schematic capture, DRC/LVS, and SPICE simulation.
- University instructors running live microelectronics classroom labs on projectors and laptops (requiring both dark workstation themes and a high-contrast daylight projector theme).
- Open-source silicon and IC design learners exploring open PDKs (`Sky130A`, `GF180MCU`, `IHP SG13G2`, `FreePDK45`, `SCMOS`) without commercial EDA license barriers.

## Product Purpose
- **VLSI Studio** (part of **EEENHUB Open Web Labs**, Department of Electrical & Electronics Engineering, Istanbul Bilgi University — Santralİstanbul Campus; author Assoc. Prof. Baykal Sarıoğlu, `baykal.sarioglu@bilgi.edu.tr`) is an Apache-2.0 open-source browser-based CMOS microelectronics EDA simulator (`https://eeenhub.com/vlsi/`).
- Success means a student or instructor can draw real multi-layer CMOS layouts, compose schematics with bidirectional ECO sync, verify DRC/LVS/Foundry Sign-Off, run real `ngspice-46` BSIM4.8 SPICE/RF/Noise simulations, inspect 3D silicon / fab / lithography / microscope views, and learn from an integrated bilingual textbook — all directly in the browser at 60 FPS with zero installation.

## Positioning
- Runs a full end-to-end physical-to-electrical IC flow in a single zero-install browser studio: hierarchical `SREF`/`AREF` CMOS mask layout, live Schematic Composer with topology-exact ECO sync, Foundry Sign-Off (Latch-Up, CMP Metal Density, Process Antenna, Layout ERC), real WebAssembly `ngspice-46` BSIM4.8 simulation + live SPICE Replay on Silicon, 3D Silicon Explorer, 193nm Litho & OPC, Cleanroom Fab Time-Machine, and bilingual (`EN / TR`) VLSI 101 textbook under Apache-2.0.

## Operating Context
- Classroom projectors (`1280×800`, `1440×900` in daylight using `light-paper`), engineering laptops and wide monitors (`1440px–1920px+`), and mobile/tablet touch viewports (`390×844`).
- Integrates with open-source silicon toolchains via binary GDSII (`.gds`), Magic (`.mag`), SPICE (`.cir` / `.spice`), SVG/PNG schematic/layout exports, and printable PDF/HTML lab sign-off certificates.
- Part of the synchronized EEENHUB Open Web Labs suite alongside **EM Studio** (`https://eeenhub.com/em/`), **FEM Studio** (`https://eeenhub.com/fem/`), and the public Apache-2.0 release mirror (`https://github.com/baykalsarioglu/eeenhub-open-labs`).

## Capabilities and Constraints
- **Bilingual EN / TR:** English default with instant 1-click Turkish across all UI chrome, dialogs, and textbook chapters.
- **Zero Commercial Trademarks or Foundry NDA Data:** Strict neutral EDA terminology and open Apache-2.0 PDKs only (`Sky130A`, `GF180MCU`, `IHP SG13G2`, `FreePDK45`, `SCMOS`).
- **Physical Mask Color Integrity:** CMOS physical mask layer colors (`N-Well`, `N+/P+ Diff`, `Poly`, `Contact`, `M1–M6`, `Via`) carry domain-standard meaning and must never be re-colored by UI themes.
- **Honest Educational Positioning:** Explicitly states that it is an AI-assisted open-source educational simulator requiring independent foundry/expert verification before hardware fabrication.

## Brand Commitments
- **Name & Suite Attribution:** `VLSI Studio` · `EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0` + clickable GitHub mirror link in splash and footer.
- **Shared Suite Theme Engine:** Synchronized 12-theme palette (`eeenhub-suite-theme-v1`) including Industrial Paper Light (`light-paper`).

## Evidence on Hand
- Live codebase in `/home/baykal/projects/personal/vlsi/src/` with 10 automated verification suites (`npm run verify:workflows`, `npm run verify:ux-pro`) and curated CMOS/analog/CPU example circuits in `src/data/`.
- Interactive 8-chapter bilingual textbook in `src/components/VlsiTextbookModal.tsx` and real `ngspice-46` BSIM4.8 Web Worker solver in `src/engine/ngspiceClient.ts`.

## Product Principles
1. **Physics and Geometry Stay the Hero:** Chrome stays calm and restrained so silicon masks, IEEE schematics, and SPICE waveforms command visual focus.
2. **Real-Time Verification Over Silent Failure:** Surface DRC, Latch-Up, CMP Density, Antenna, ERC, and LVS issues immediately with plain-language educational explanations.
3. **Zero-Friction Classroom Portability:** Every workflow works identically on dark monitors, daylight classroom projectors (`light-paper`), and touch screens without losing controls.
4. **Honest Open-Source Engineering:** Keep every PDK model, disclaimer, and export standard transparent, vendor-neutral, and Apache-2.0 clean.

## Accessibility & Inclusion
- Full WCAG 2.1 AA contrast (`>= 4.5:1`) across both dark and light (`light-paper`) themes, `role="dialog" aria-modal="true"` on every modal, universal `:focus-visible` keyboard focus rings, and respect for `prefers-reduced-motion` / in-app `[data-ui-motion="off"]`.
