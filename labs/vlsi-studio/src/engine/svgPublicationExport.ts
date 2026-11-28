import { SchematicComp, SchematicWire, getWorldPins } from './schematicAutoLayout';

const DARK_BG_COLORS = new Set([
  '#020617',
  '#030712',
  '#070b14',
  '#0b1220',
  '#0f172a',
  '#111827',
  '#1e293b',
  '#0c4a6e',
  '#172554',
  '#1e1b4b',
  '#3b0764',
  '#064e3b',
  '#1e3a8a',
  '#451a03',
  '#4c1d95',
  '#14532d',
  '#7c2d12',
]);

const LIGHT_INK_COLORS = new Set([
  '#ffffff',
  '#f8fafc',
  '#f1f5f9',
  '#e2e8f0',
  '#cbd5e1',
  '#94a3b8',
  '#64748b',
  '#38bdf8',
  '#60a5fa',
  '#93c5fd',
  '#bae6fd',
  '#e0f2fe',
  '#bfdbfe',
  '#34d399',
  '#6ee7b7',
  '#a7f3d0',
  '#fb923c',
  '#fdba74',
  '#f87171',
  '#fca5a5',
  '#ef4444',
  '#facc15',
  '#fde047',
  '#fef08a',
  '#fbbf24',
  '#fde68a',
  '#f59e0b',
  '#e879f9',
  '#c084fc',
  '#a78bfa',
  '#ddd6fe',
  '#e9d5ff',
  '#f472b6',
  '#3b82f6',
]);

function normHex(v: string | null): string {
  return (v || '').trim().toLowerCase();
}

/**
 * Converts a cloned SVG element tree from dark-mode screen styling into a crisp,
 * publication-ready IEEE Black-on-White vector schematic (white paper background,
 * pure black devices/wires/text, clean monospace typography).
 */
function rethemeSvgNodeToPrintBlackOnWhite(root: Element): void {
  const all = [root, ...Array.from(root.querySelectorAll('*'))];

  for (const el of all) {
    const tag = el.tagName.toLowerCase();

    // Remove interactive-only overlays, selection boxes, or background grid patterns
    if (el.getAttribute('data-export-ignore') === 'true') {
      el.remove();
      continue;
    }

    const fill = normHex(el.getAttribute('fill'));
    const stroke = normHex(el.getAttribute('stroke'));

    // Strip dark grid pattern overlays (e.g. url(#schMinorGrid), url(#schem-grid))
    if (tag === 'rect' && fill.startsWith('url(#')) {
      el.remove();
      continue;
    }

    // Strip invisible mouse hit-target rectangles & transparent thick wire hit buffers
    if (fill === 'transparent' && (!stroke || stroke === 'none' || stroke === 'transparent')) {
      el.remove();
      continue;
    }
    if (stroke === 'transparent' && (!fill || fill === 'none' || fill === 'transparent')) {
      el.remove();
      continue;
    }

    // Text elements: jet black primary ink (dark slate for small secondary labels)
    if (tag === 'text' || tag === 'tspan') {
      const fs = parseFloat(el.getAttribute('font-size') || '10');
      const isSecondary =
        fill === '#94a3b8' ||
        fill === '#64748b' ||
        fill === '#cbd5e1' ||
        fs <= 9.2;
      el.setAttribute('fill', isSecondary ? '#334155' : '#0f172a');
      if (stroke && stroke !== 'none') el.setAttribute('stroke', 'none');
      continue;
    }

    // Lines, paths, polylines: crisp black strokes
    if (tag === 'line' || tag === 'path' || tag === 'polyline') {
      if (stroke && stroke !== 'none' && stroke !== 'transparent') {
        el.setAttribute('stroke', '#0f172a');
      }
      if (fill && fill !== 'none' && fill !== 'transparent') {
        el.setAttribute('fill', DARK_BG_COLORS.has(fill) ? '#ffffff' : '#0f172a');
      }
      continue;
    }

    // Circles: solder dots (solid black) vs open bubbles/pin circles (white fill + black outline)
    if (tag === 'circle') {
      const r = parseFloat(el.getAttribute('r') || '4');
      if (DARK_BG_COLORS.has(fill) || fill === 'none' || fill === '#ffffff') {
        el.setAttribute('fill', '#ffffff');
      } else if (fill && fill !== 'transparent') {
        // Solid solder dot / pin indicator
        el.setAttribute('fill', r <= 5 ? '#0f172a' : '#ffffff');
      }
      if (stroke && stroke !== 'none' && stroke !== 'transparent') {
        el.setAttribute('stroke', '#0f172a');
      }
      continue;
    }

    // Rectangles & Polygons (boxes, ports, gate symbols, full-canvas dark backgrounds)
    if (tag === 'rect' || tag === 'polygon') {
      // Remove highlight glow tint fills
      if (fill.startsWith('rgba(')) {
        el.remove();
        continue;
      }
      if (DARK_BG_COLORS.has(fill)) {
        el.setAttribute('fill', '#ffffff');
      } else if (LIGHT_INK_COLORS.has(fill)) {
        el.setAttribute('fill', '#0f172a');
      }
      if (stroke && stroke !== 'none' && stroke !== 'transparent') {
        // Soft card borders stay crisp dark gray; schematic outlines become pure black
        const isSubtleBorder = stroke === '#1e293b' || stroke === '#334155' || stroke === '#475569';
        el.setAttribute('stroke', isSubtleBorder ? '#475569' : '#0f172a');
      }
    }
  }
}

function injectStandaloneSvgStyle(svg: SVGSVGElement): void {
  const ns = 'http://www.w3.org/2000/svg';
  const style = document.createElementNS(ns, 'style');
  style.textContent = `
    text, tspan {
      font-family: ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, 'Liberation Mono', monospace;
    }
  `;
  svg.insertBefore(style, svg.firstChild);
}

/**
 * Exports the Schematic Composer SVG canvas as a clean, auto-cropped,
 * publication-ready BLACK-ON-WHITE vector SVG (independent of live screen pan/zoom!).
 */
export function buildComposerPublicationSvg(
  liveSvg: SVGSVGElement,
  comps: SchematicComp[],
  wires: SchematicWire[],
  cellName: string
): string {
  const ns = 'http://www.w3.org/2000/svg';
  const clone = liveSvg.cloneNode(true) as SVGSVGElement;

  // Remove Tailwind sizing classes & defs grid patterns that aren't needed in print SVG
  clone.removeAttribute('class');
  clone.removeAttribute('style');
  clone.setAttribute('xmlns', ns);

  const defs = clone.querySelector('defs');
  if (defs) defs.remove();

  // Compute tight exact world bounding box across all components, pins, labels, and wires
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const c of comps) {
    // Include generous margin for MOSFET W/L labels (up to 110px left/right) and symbol height
    const padL = c.kind === 'pmos' || c.kind === 'nmos' ? (c.flipX ? 115 : 55) : 70;
    const padR = c.kind === 'pmos' || c.kind === 'nmos' ? (c.flipX ? 55 : 115) : 75;
    minX = Math.min(minX, c.x - padL);
    maxX = Math.max(maxX, c.x + padR);
    minY = Math.min(minY, c.y - 60);
    maxY = Math.max(maxY, c.y + 60);
    for (const wp of getWorldPins(c)) {
      minX = Math.min(minX, wp.x - 16);
      maxX = Math.max(maxX, wp.x + 16);
      minY = Math.min(minY, wp.y - 16);
      maxY = Math.max(maxY, wp.y + 16);
    }
  }
  for (const w of wires) {
    for (const p of w.points) {
      minX = Math.min(minX, p.x - 16);
      maxX = Math.max(maxX, p.x + 16);
      minY = Math.min(minY, p.y - 16);
      maxY = Math.max(maxY, p.y + 16);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 640;
    maxY = 480;
  }

  const margin = 44;
  const vbX = Math.floor(minX - margin);
  const vbY = Math.floor(minY - margin);
  const vbW = Math.max(320, Math.ceil(maxX - minX + margin * 2));
  const vbH = Math.max(240, Math.ceil(maxY - minY + margin * 2));

  // Unwrap the screen pan/zoom transform on the world content group so coordinates are 1:1 world space!
  const worldGroup = clone.querySelector('g[data-schematic-world="true"]') || clone.querySelector('g[transform]');
  if (worldGroup) {
    worldGroup.removeAttribute('transform');
  }

  // Convert all dark-mode strokes/fills/text to crisp black-on-white IEEE ink
  rethemeSvgNodeToPrintBlackOnWhite(clone);

  // Set explicit viewBox, width, height & crisp solid white paper background
  clone.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
  clone.setAttribute('width', String(vbW));
  clone.setAttribute('height', String(vbH));

  const bgRect = document.createElementNS(ns, 'rect');
  bgRect.setAttribute('x', String(vbX));
  bgRect.setAttribute('y', String(vbY));
  bgRect.setAttribute('width', String(vbW));
  bgRect.setAttribute('height', String(vbH));
  bgRect.setAttribute('fill', '#ffffff');
  clone.insertBefore(bgRect, clone.firstChild);

  // Subtle title watermark at top-left of exported sheet
  const titleEl = document.createElementNS(ns, 'text');
  titleEl.setAttribute('x', String(vbX + 16));
  titleEl.setAttribute('y', String(vbY + 20));
  titleEl.setAttribute('fill', '#475569');
  titleEl.setAttribute('font-size', '11');
  titleEl.setAttribute('font-weight', 'bold');
  titleEl.textContent = `${cellName} — VLSI Studio Schematic`;
  clone.appendChild(titleEl);

  injectStandaloneSvgStyle(clone);

  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}

/**
 * Exports any SchematicTab SVG (Transistor view, Architectural Block view, Gate-Level view,
 * or Grouped MOS view) as a crisp, publication-ready BLACK-ON-WHITE vector SVG!
 */
export function buildSchematicTabPublicationSvg(liveSvg: SVGSVGElement): string {
  const ns = 'http://www.w3.org/2000/svg';
  const clone = liveSvg.cloneNode(true) as SVGSVGElement;
  clone.removeAttribute('class');
  clone.removeAttribute('style');
  clone.setAttribute('xmlns', ns);

  const defs = clone.querySelector('defs');
  if (defs) defs.remove();

  // Preserve viewBox and set explicit pixel width/height matching viewBox
  const vb = (clone.getAttribute('viewBox') || '0 0 800 600').trim().split(/\s+/).map(Number);
  const [vbX, vbY, vbW, vbH] = vb.length === 4 ? vb : [0, 0, 800, 600];
  clone.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
  clone.setAttribute('width', String(Math.round(vbW)));
  clone.setAttribute('height', String(Math.round(vbH)));

  rethemeSvgNodeToPrintBlackOnWhite(clone);

  // Ensure pure white paper background behind everything
  const bgRect = document.createElementNS(ns, 'rect');
  bgRect.setAttribute('x', String(vbX));
  bgRect.setAttribute('y', String(vbY));
  bgRect.setAttribute('width', String(vbW));
  bgRect.setAttribute('height', String(vbH));
  bgRect.setAttribute('fill', '#ffffff');
  clone.insertBefore(bgRect, clone.firstChild);

  injectStandaloneSvgStyle(clone);

  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}
