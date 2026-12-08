import {
  SchematicComp,
  SchematicWire,
  computeSchematicLabelWidth,
  computeSubcellSymbolGeometry,
  getWorldPins,
} from './schematicAutoLayout';
import { LayoutBox, LayoutLabel, TechFile } from '../types/vlsi';
import { computeBoxesBounds, normalizeBoxCoords } from './layoutEditUtils';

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

    // Lines, paths, polylines: crisp black strokes (never leak interactive selection/hover thickening!)
    if (tag === 'line' || tag === 'path' || tag === 'polyline') {
      const strokeOpacity = parseFloat(el.getAttribute('stroke-opacity') || '1');
      const isHighlightStroke =
        stroke === '#facc15' ||
        stroke === '#fde047' ||
        stroke === '#fef08a' ||
        stroke === '#fbbf24';
      // Strip translucent interactive hover/selection glow overlays
      if (isHighlightStroke && strokeOpacity < 0.85) {
        el.remove();
        continue;
      }
      const exportStrokeW = el.getAttribute('data-export-stroke-width');
      if (exportStrokeW) {
        el.setAttribute('stroke-width', exportStrokeW);
        el.removeAttribute('data-export-stroke-width');
      } else if (isHighlightStroke) {
        // Normalize interactive highlighted/selected wires back to clean uniform print thickness
        const sw = parseFloat(el.getAttribute('stroke-width') || '2.3');
        if (sw > 2.3) {
          el.setAttribute('stroke-width', '2.3');
        }
      }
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
    // Include generous margin for MOSFET W/L labels, subcell blocks, AND dynamic-width hierarchical net/port labels!
    const dynLblHalf =
      c.kind === 'net_label' || c.kind === 'port_in' || c.kind === 'port_out'
        ? Math.max(70, Math.ceil(computeSchematicLabelWidth(c.name) / 2) + 32)
        : 0;
    const subGeom =
      c.kind === 'subcell'
        ? computeSubcellSymbolGeometry(
            c.symbolPins ?? [],
            c.subcellName ?? c.name,
            c.symbolStyle ?? 'ic_block'
          )
        : null;
    const padL = subGeom
      ? subGeom.halfW + 36
      : c.kind === 'pmos' || c.kind === 'nmos'
      ? c.flipX
        ? 115
        : 55
      : Math.max(70, dynLblHalf);
    const padR = subGeom
      ? subGeom.halfW + 36
      : c.kind === 'pmos' || c.kind === 'nmos'
      ? c.flipX
        ? 55
        : 115
      : Math.max(75, dynLblHalf);
    const padY = subGeom ? subGeom.halfH + 40 : 60;
    minX = Math.min(minX, c.x - padL);
    maxX = Math.max(maxX, c.x + padR);
    minY = Math.min(minY, c.y - padY);
    maxY = Math.max(maxY, c.y + padY);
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

/**
 * Builds a clean standalone publication-grade vector SVG of the flattened 2D CMOS mask layout
 * with explicit pixel width/height (ready for direct .svg download OR 3× HiDPI .png rasterization!).
 */
export function buildStandaloneLayoutExportSvg(
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  tech: TechFile,
  cellName: string,
  background = '#090d16'
): string {
  const bbox = computeBoxesBounds(boxes) || { x1: 0, y1: 0, x2: 32, y2: 32 };
  const w = Math.max(8, bbox.x2 - bbox.x1);
  const h = Math.max(8, bbox.y2 - bbox.y1);
  const pad = Math.max(3, Math.max(w, h) * 0.08);
  const vbW = w + pad * 2;
  const vbH = h + pad * 2;

  // Target crisp publication viewport (~1200px longest side) while preserving exact aspect ratio
  const pxScale = Math.max(8, Math.min(28, 1200 / Math.max(vbW, vbH)));
  const outW = Math.max(400, Math.round(vbW * pxScale));
  const outH = Math.max(300, Math.round(vbH * pxScale));

  const isLight =
    background.toLowerCase() === '#ffffff' ||
    background.toLowerCase() === '#f8fafc' ||
    background.toLowerCase() === '#fafaf9';
  const labelTextColor = isLight ? '#0f172a' : '#f8fafc';
  const labelDotColor = isLight ? '#0f172a' : '#ffffff';
  const titleColor = isLight ? '#475569' : '#94a3b8';

  const sorted = [...boxes].sort(
    (a, b) => (tech.layers[a.layer]?.zOrder ?? 0) - (tech.layers[b.layer]?.zOrder ?? 0)
  );

  const rectsSvg = sorted
    .map((b) => {
      const nb = normalizeBoxCoords(b);
      const lDef = tech.layers[b.layer];
      const rx = nb.x1 - bbox.x1 + pad;
      const ry = pad + (h - (nb.y2 - bbox.y1));
      const rw = Math.max(0.4, nb.x2 - nb.x1);
      const rh = Math.max(0.4, nb.y2 - nb.y1);
      const op = b.layer === 'nwell' ? 0.25 : 0.8;
      return `<rect x="${rx.toFixed(2)}" y="${ry.toFixed(2)}" width="${rw.toFixed(
        2
      )}" height="${rh.toFixed(2)}" fill="${lDef?.color || '#38bdf8'}" fill-opacity="${op}" stroke="${
        lDef?.borderColor || '#94a3b8'
      }" stroke-width="0.24"/>`;
    })
    .join('');

  const fontSz = Math.max(1.4, Math.min(2.8, Math.max(vbW, vbH) * 0.026));
  const labelsSvg = labels
    .slice(0, 80)
    .map((l) => {
      const lx = l.x - bbox.x1 + pad;
      const ly = pad + (h - (l.y - bbox.y1));
      const safe = l.text.replace(/[<>&"]/g, '');
      return `<circle cx="${lx.toFixed(2)}" cy="${ly.toFixed(2)}" r="${(fontSz * 0.24).toFixed(
        2
      )}" fill="${labelDotColor}"/><text x="${(lx + fontSz * 0.42).toFixed(2)}" y="${(
        ly + fontSz * 0.22
      ).toFixed(2)}" fill="${labelTextColor}" font-size="${fontSz.toFixed(
        2
      )}" font-family="ui-monospace, Menlo, Consolas, monospace" font-weight="bold">${safe}</text>`;
    })
    .join('');

  const safeTitle = `${cellName} — ${tech.name} (1λ=${tech.lambdaUm}µm)`.replace(/[<>&"]/g, '');
  const titleSz = Math.max(1.1, Math.min(2.1, vbW * 0.02));
  const titleSvg = `<text x="${(pad * 0.35).toFixed(2)}" y="${(pad * 0.55).toFixed(
    2
  )}" fill="${titleColor}" font-size="${titleSz.toFixed(
    2
  )}" font-family="ui-sans-serif, system-ui, sans-serif" font-weight="bold">${safeTitle}</text>`;

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${vbW.toFixed(
      2
    )} ${vbH.toFixed(2)}">` +
    `<rect x="0" y="0" width="${vbW.toFixed(2)}" height="${vbH.toFixed(2)}" fill="${background}"/>` +
    `${rectsSvg}${labelsSvg}${titleSvg}</svg>`
  );
}

/**
 * Triggers a clean browser download of a UTF-8 SVG string.
 */
export function downloadSvgFile(svgString: string, filename: string): void {
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Rasterizes any self-contained standalone SVG string into a razor-sharp HiDPI PNG (default 3× scale,
 * clamped safely to <=4096px for desktop & mobile Safari compatibility) and triggers download.
 */
export function downloadSvgAsPng(
  svgString: string,
  filename: string,
  options?: { scale?: number; background?: string }
): Promise<void> {
  return new Promise((resolve, reject) => {
    // Extract intrinsic width/height from <svg width="..." height="..." viewBox="...">
    const wMatch = svgString.match(/\bwidth="([\d.]+)(?:px)?"/i);
    const hMatch = svgString.match(/\bheight="([\d.]+)(?:px)?"/i);
    const vbMatch = svgString.match(/\bviewBox="([^"]+)"/i);

    let baseW = wMatch ? Number(wMatch[1]) : 0;
    let baseH = hMatch ? Number(hMatch[1]) : 0;
    if ((!baseW || !baseH) && vbMatch) {
      const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        baseW = parts[2];
        baseH = parts[3];
      }
    }
    if (!Number.isFinite(baseW) || baseW <= 0) baseW = 1000;
    if (!Number.isFinite(baseH) || baseH <= 0) baseH = 750;

    const requestedScale = options?.scale ?? 3;
    const maxDim = 4096;
    const safeScale = Math.min(
      requestedScale,
      maxDim / Math.max(baseW, baseH)
    );
    const outW = Math.max(1, Math.round(baseW * safeScale));
    const outH = Math.max(1, Math.round(baseH * safeScale));
    const bg = options?.background ?? '#ffffff';

    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.decoding = 'sync';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(svgUrl);
          reject(new Error('Canvas 2D context unavailable'));
          return;
        }
        if (bg && bg !== 'transparent') {
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, outW, outH);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, outW, outH);
        URL.revokeObjectURL(svgUrl);

        const triggerLink = (href: string, revokeAfter: boolean) => {
          const a = document.createElement('a');
          a.href = href;
          a.download = filename;
          a.click();
          if (revokeAfter) {
            window.setTimeout(() => URL.revokeObjectURL(href), 1500);
          }
          resolve();
        };

        if (canvas.toBlob) {
          canvas.toBlob(
            (pngBlob) => {
              if (pngBlob) {
                triggerLink(URL.createObjectURL(pngBlob), true);
              } else {
                triggerLink(canvas.toDataURL('image/png'), false);
              }
            },
            'image/png'
          );
        } else {
          triggerLink(canvas.toDataURL('image/png'), false);
        }
      } catch (err) {
        URL.revokeObjectURL(svgUrl);
        reject(err);
      }
    };

    img.onerror = (err) => {
      URL.revokeObjectURL(svgUrl);
      reject(err);
    };

    img.src = svgUrl;
  });
}
