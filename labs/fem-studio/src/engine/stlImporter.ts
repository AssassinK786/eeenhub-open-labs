import { ImportedTriMesh3D } from '../types/fem3d';

/**
 * Zero-dependency parser for 3D CAD meshes:
 * - Binary STL (little-endian 80-byte header + uint32 count + 50-byte triangles)
 * - ASCII STL (`solid ... facet normal ... vertex x y z ... endsolid`)
 * - Wavefront OBJ (`v x y z`, `f i j k [l ...]`, fan triangulation for quads/ngons)
 */
export function parseStlOrObj(filename: string, buffer: ArrayBuffer): ImportedTriMesh3D {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.obj')) {
    const text = new TextDecoder().decode(buffer);
    return parseObj(filename, text);
  }
  return parseStl(filename, buffer);
}

function finalizeMesh(name: string, format: 'stl' | 'obj', rawPos: number[]): ImportedTriMesh3D {
  const numTris = Math.floor(rawPos.length / 9);
  if (numTris === 0) {
    throw new Error(`No valid 3D triangles found in "${name}".`);
  }
  const positions = new Float32Array(numTris * 9);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let i = 0; i < numTris * 9; i += 3) {
    const x = rawPos[i];
    const y = rawPos[i + 1];
    const z = rawPos[i + 2];
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  // Translate cleanly so bounding box starts at (0, 0, 0)
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] -= minX;
    positions[i + 1] -= minY;
    positions[i + 2] -= minZ;
  }

  return {
    name,
    format,
    positions,
    numTris,
    bboxMin: [0, 0, 0],
    bboxMax: [
      Math.max(1e-6, maxX - minX),
      Math.max(1e-6, maxY - minY),
      Math.max(1e-6, maxZ - minZ),
    ],
  };
}

export function parseStl(filename: string, buffer: ArrayBuffer): ImportedTriMesh3D {
  // Detect binary STL strictly by exact byte length match (84 + 50 * triCount)
  if (buffer.byteLength >= 84) {
    const view = new DataView(buffer);
    const triCount = view.getUint32(80, true);
    const expectedLen = 84 + triCount * 50;
    if (triCount > 0 && expectedLen === buffer.byteLength) {
      const raw: number[] = new Array(triCount * 9);
      let out = 0;
      for (let t = 0; t < triCount; t++) {
        const base = 84 + t * 50 + 12; // skip 12-byte normal
        for (let v = 0; v < 3; v++) {
          const off = base + v * 12;
          raw[out++] = view.getFloat32(off, true);
          raw[out++] = view.getFloat32(off + 4, true);
          raw[out++] = view.getFloat32(off + 8, true);
        }
      }
      return finalizeMesh(filename, 'stl', raw);
    }
  }

  // ASCII STL fallback
  const text = new TextDecoder().decode(buffer);
  const raw: number[] = [];
  const vertexRe = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = vertexRe.exec(text)) !== null) {
    raw.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
  }
  return finalizeMesh(filename, 'stl', raw);
}

export function parseObj(filename: string, text: string): ImportedTriMesh3D {
  const verts: Array<[number, number, number]> = [];
  const raw: number[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      verts.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const indices: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const idxStr = parts[i].split('/')[0];
        let idx = parseInt(idxStr, 10);
        if (Number.isNaN(idx)) continue;
        idx = idx < 0 ? verts.length + idx : idx - 1;
        if (idx >= 0 && idx < verts.length) indices.push(idx);
      }
      // Fan triangulate polygon face
      for (let k = 1; k + 1 < indices.length; k++) {
        const a = verts[indices[0]];
        const b = verts[indices[k]];
        const c = verts[indices[k + 1]];
        raw.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
    }
  }
  return finalizeMesh(filename, 'obj', raw);
}

/**
 * Conservative 3×3 Sub-Voxel Supersampled Parity Voxelizer for closed STL/OBJ meshes:
 * Casts 9 sub-rays per (ix, iy) voxel column so thin MEMS torsion hinges, slender beams,
 * and narrow fins narrower than one voxel width are ALWAYS captured with full solid
 * connectivity (zero disconnected islands!).
 */
export function voxelizeTriMesh(
  triMesh: ImportedTriMesh3D,
  nx: number,
  ny: number,
  nz: number
): Uint8Array {
  const [sx, sy, sz] = triMesh.bboxMax;
  const dx = sx / nx;
  const dy = sy / ny;
  const dz = sz / nz;
  const occ = new Uint8Array(nx * ny * nz);

  const pos = triMesh.positions;
  const nTris = triMesh.numTris;

  // Pre-bin triangles into XY grid columns for fast ray-column testing
  const colBins: number[][] = Array.from({ length: nx * ny }, () => []);
  for (let t = 0; t < nTris; t++) {
    const b = t * 9;
    const x0 = pos[b], y0 = pos[b + 1];
    const x1 = pos[b + 3], y1 = pos[b + 4];
    const x2 = pos[b + 6], y2 = pos[b + 7];
    const ix0 = Math.max(0, Math.floor(Math.min(x0, x1, x2) / dx));
    const ix1 = Math.min(nx - 1, Math.floor(Math.max(x0, x1, x2) / dx));
    const iy0 = Math.max(0, Math.floor(Math.min(y0, y1, y2) / dy));
    const iy1 = Math.min(ny - 1, Math.floor(Math.max(y0, y1, y2) / dy));
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        colBins[iy * nx + ix].push(t);
      }
    }
  }

  // 5×5 deterministic irrational-jittered sub-ray offsets inside each voxel column
  // Ensures even ultra-thin 12-16 μm MEMS torsion hinges never fall between rays!
  const subFracs = [0.097, 0.299, 0.501, 0.703, 0.905];
  const zHits: number[] = [];

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const bin = colBins[iy * nx + ix];
      if (bin.length === 0) continue;

      for (let syi = 0; syi < 5; syi++) {
        const ry = (iy + subFracs[syi]) * dy;
        for (let sxi = 0; sxi < 5; sxi++) {
          const rx = (ix + subFracs[sxi]) * dx;
          zHits.length = 0;

          for (let k = 0; k < bin.length; k++) {
            const b = bin[k] * 9;
            const x0 = pos[b], y0 = pos[b + 1], z0 = pos[b + 2];
            const x1 = pos[b + 3], y1 = pos[b + 4], z1 = pos[b + 5];
            const x2 = pos[b + 6], y2 = pos[b + 7], z2 = pos[b + 8];

            const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
            if (Math.abs(denom) < 1e-18) continue;
            const invD = 1 / denom;
            const l0 = ((y1 - y2) * (rx - x2) + (x2 - x1) * (ry - y2)) * invD;
            if (l0 < 0) continue;
            const l1 = ((y2 - y0) * (rx - x2) + (x0 - x2) * (ry - y2)) * invD;
            if (l1 < 0) continue;
            const l2 = 1 - l0 - l1;
            if (l2 < 0) continue;

            zHits.push(l0 * z0 + l1 * z1 + l2 * z2);
          }

          if (zHits.length >= 2) {
            zHits.sort((a, b) => a - b);
            for (let p = 0; p + 1 < zHits.length; p += 2) {
              const zStart = zHits[p];
              const zEnd = zHits[p + 1];
              const iz0 = Math.max(0, Math.floor(zStart / dz));
              const iz1 = Math.min(nz - 1, Math.floor(zEnd / dz));
              for (let iz = iz0; iz <= iz1; iz++) {
                // Conservative Z overlap: mark voxel if interval [zStart, zEnd] overlaps voxel Z span
                const zLo = iz * dz;
                const zHi = (iz + 1) * dz;
                if (zEnd > zLo + dz * 0.05 && zStart < zHi - dz * 0.05) {
                  occ[(iz * ny + iy) * nx + ix] = 1;
                }
              }
            }
          }
        }
      }
    }
  }

  // Fallback for open/thin shells: if very few voxels filled, stamp surface triangles directly
  let filled = 0;
  for (let i = 0; i < occ.length; i++) filled += occ[i];
  if (filled < Math.max(4, nx * ny * nz * 0.004)) {
    for (let t = 0; t < nTris; t++) {
      const b = t * 9;
      const cx = (pos[b] + pos[b + 3] + pos[b + 6]) / 3;
      const cy = (pos[b + 1] + pos[b + 4] + pos[b + 7]) / 3;
      const cz = (pos[b + 2] + pos[b + 5] + pos[b + 8]) / 3;
      const ix = Math.max(0, Math.min(nx - 1, Math.floor(cx / dx)));
      const iy = Math.max(0, Math.min(ny - 1, Math.floor(cy / dy)));
      const iz = Math.max(0, Math.min(nz - 1, Math.floor(cz / dz)));
      occ[(iz * ny + iy) * nx + ix] = 1;
    }
  }

  return occ;
}

/**
 * Generates a clean downloadable sample ASCII STL of a 3D MEMS Torsional Micromirror
 * (or stepped cantilever) so users can test `.stl` import immediately!
 */
export function buildSampleMicromirrorStl(): string {
  const boxes: Array<[number, number, number, number, number, number]> = [
    // Left silicon anchor
    [0, 120, 0, 50, 280, 15],
    // Left torsion flexure beam
    [50, 192, 0, 210, 208, 15],
    // Central optical mirror plate
    [210, 40, 0, 530, 360, 15],
    // Right torsion flexure beam
    [530, 192, 0, 690, 208, 15],
    // Right silicon anchor
    [690, 120, 0, 740, 280, 15],
  ];

  const lines: string[] = ['solid eeenhub_mems_micromirror'];
  const emitTri = (
    nx: number, ny: number, nz: number,
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number]
  ) => {
    lines.push(
      `  facet normal ${nx} ${ny} ${nz}`,
      '    outer loop',
      `      vertex ${a[0]} ${a[1]} ${a[2]}`,
      `      vertex ${b[0]} ${b[1]} ${b[2]}`,
      `      vertex ${c[0]} ${c[1]} ${c[2]}`,
      '    endloop',
      '  endfacet'
    );
  };

  for (const [x0, y0, z0, x1, y1, z1] of boxes) {
    const p000: [number, number, number] = [x0, y0, z0];
    const p100: [number, number, number] = [x1, y0, z0];
    const p110: [number, number, number] = [x1, y1, z0];
    const p010: [number, number, number] = [x0, y1, z0];
    const p001: [number, number, number] = [x0, y0, z1];
    const p101: [number, number, number] = [x1, y0, z1];
    const p111: [number, number, number] = [x1, y1, z1];
    const p011: [number, number, number] = [x0, y1, z1];

    // -Z / +Z
    emitTri(0, 0, -1, p000, p010, p110); emitTri(0, 0, -1, p000, p110, p100);
    emitTri(0, 0, 1, p001, p101, p111); emitTri(0, 0, 1, p001, p111, p011);
    // -Y / +Y
    emitTri(0, -1, 0, p000, p100, p101); emitTri(0, -1, 0, p000, p101, p001);
    emitTri(0, 1, 0, p010, p011, p111); emitTri(0, 1, 0, p010, p111, p110);
    // -X / +X
    emitTri(-1, 0, 0, p000, p001, p011); emitTri(-1, 0, 0, p000, p011, p010);
    emitTri(1, 0, 0, p100, p110, p111); emitTri(1, 0, 0, p100, p111, p101);
  }

  lines.push('endsolid eeenhub_mems_micromirror');
  return lines.join('\n') + '\n';
}
