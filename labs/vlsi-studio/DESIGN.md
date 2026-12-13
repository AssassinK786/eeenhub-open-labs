# VLSI Studio — Precision EDA Instrument Design System (`DESIGN.md`)

## Aesthetic Direction
- **Mode:** **Operate** — high-density precision engineering instrument (inspired by modern benchtop oscilloscopes, clean CAD tools, and Linear-grade developer chrome).
- **Character:** Calm, crisp, optically aligned surfaces that let the live silicon mask geometry, IEEE schematics, and SPICE waveforms remain the unmistakable hero.

## Typography
- **UI Sans:** `IBM Plex Sans` (`400`, `500`, `600`, `700`) with full Turkish diacritic support (`ğ, ş, ı, İ, ö, ü, ç`) and system fallback (`-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`).
- **Technical Monospace:** `JetBrains Mono` (`400`, `500`, `600`, `700`) with `font-variant-numeric: tabular-nums` enforced on `.font-mono`, `code`, `pre`, `kbd`, cursor coordinates (`xλ, yλ, µm`), zoom readouts, MOSFET `W/L`, and SPICE/RF readouts.
- **Optical Wrapping:** `text-wrap: balance` on `h1, h2, h3`; `text-wrap: pretty` on `p`. Body prose constrained to `<= 68ch` where narrative text appears (e.g., `WelcomeModal`).

## Color, Themes & Surface Ladder
- **12-Theme Layer-Safe Engine (`eeenhub-suite-theme-v1`):** 9 dark themes (`midnight` default, `nebula`, `tokyo-night`, `dracula`, `catppuccin`, `monokai`, `nord`, `gruvbox`, `rose-velvet`) and 3 light themes (`light-paper` Industrial Paper Light for daylight/projector classrooms, `sakura-blush`, `lavender-atelier`).
- **Instant Synchronous Theme Switching:** `html[data-theme-switching="true"]` suppresses CSS transitions for one frame during theme changes so dark ↔ light transitions snap cleanly in 1 frame with zero dark-button lag.
- **Instrument Surface Classes (`src/index.css`):**
  - `.vlsi-chrome-header`: Top toolbar & modal headers with crisp hairline bottom elevation.
  - `.vlsi-tool-group`: Recessed track container for segmented CAD tools and SPICE analysis strips.
  - `.vlsi-instrument-pill`: Floating translucent glass HUD capsules over the canvas (PDK/Die badge, Via/Merge/Zoom/Fit bar) with 1px inner top sheen and neutral depth shadow.
  - `.vlsi-statusbar`: Full-width telemetry footer with `tabular-nums` coordinates, active mask swatch, DRC/LVS pills, and EEENHUB attribution.
  - `.vlsi-kbd-cap`: Tactile keycap badges for keyboard shortcuts (`0–9`, `Q–O`, `P`, `N`).

## Hierarchy & Interaction Rules
- **Calm Neutral Inactive Chrome:** Toolbar buttons, secondary export buttons (`Copy`, `.cir`, `.spice`, `SVG`, `PNG`, `CSV`, `Scope`, `From Layout`), and palette cards use restrained neutral chrome (`bg-slate-800/85 hover:bg-slate-700 border-slate-700/85 text-slate-100`) with semantic color reserved strictly for icons, small indicator dots, and **active/open states**.
- **Single Primary CTA:** Each panel/modal elevates at most one solid high-contrast primary action (e.g. `bg-emerald-700 hover:bg-emerald-600 text-white` for `Run Sim` / `Sync ECO`, `bg-sky-700` for `Enter` / `Layout` return) meeting WCAG AA `>= 4.5:1` in both dark and light modes.
- **Flush Hairline Tabs:** Desktop navigation tabs (`App.tsx` inspector, `TechFileModal.tsx`) use flush `border-b-2` underlines without `rounded-t-*`.
- **Forbidden Visual Patterns:** No decorative multi-color `bg-gradient-to-*` on chrome/headers/CTAs, no colored zero-offset neon `shadow-[0_0_...]` glows, no eyebrow kickers above headings, no `<11px` functional labels or `<12px` body text.

## Accessibility & Responsive Breakpoints
- **Dialogs:** Every modal/overlay carries `role="dialog" aria-modal="true" aria-label="..."`.
- **Keyboard Focus:** Global `:focus-visible` `2px` sky ring, themed `::selection`, and `caret-color`.
- **Motion Respect:** Honors both user `[data-ui-motion="off"]` and `@media (prefers-reduced-motion: reduce)`.
- **Viewport Guarantees:** Zero clipped header controls at `1280×800` and `1440×900`; non-overlapping floating pills (`>= 16px` gap) and touch-friendly controls at mobile `390×844`.
