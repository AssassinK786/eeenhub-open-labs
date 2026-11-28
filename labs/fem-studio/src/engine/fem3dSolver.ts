import { MATERIALS } from '../data/materials';
import { EngineeringMetric, MaterialId, UNIT_TO_METERS } from '../types/fem';
import {
  BoundaryCondition3D,
  Fem3DMesh,
  Fem3DScene,
  Fem3DSolution,
  Field3DKey,
  Modal3DEigenmode,
} from '../types/fem3d';
import type { ProgressCallback } from './femSolvers';
import {
  CSRMatrix,
  solveGeneralizedEigenSPD,
  solveLinearSPD,
  SymmetricSparseMatrix,
} from './sparseSolver';
import { voxelizeTriMesh } from './stlImporter';

// Standard right-handed Hex8 corner signs in reference cube [-1, 1]^3
const XI = [-1, 1, 1, -1, -1, 1, 1, -1];
const ETA = [-1, -1, 1, 1, -1, -1, 1, 1];
const ZETA = [-1, -1, -1, -1, 1, 1, 1, 1];
const GP = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];

function formatEng3D(val: number, decimals = 2): { text: string; prefix: string } {
  if (!Number.isFinite(val) || val === 0) return { text: '0', prefix: '' };
  const abs = Math.abs(val);
  const prefixes: Array<[number, string]> = [
    [1e9, 'G'],
    [1e6, 'M'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'μ'],
    [1e-9, 'n'],
    [1e-12, 'p'],
  ];
  for (const [s, p] of prefixes) {
    if (abs >= s * 0.999) return { text: (val / s).toFixed(decimals), prefix: p };
  }
  return { text: val.toExponential(decimals), prefix: '' };
}

/** Builds clean sorted subdivided 1D grid ticks preserving exact CAD coordinates */
function buildAxisGrid(
  breaks: number[],
  targetH: number,
  minPerInterval = 1,
  maxTotalCells = 28
): number[] {
  const sorted = Array.from(new Set(breaks.map((v) => Number(v.toFixed(6))))).sort((a, b) => a - b);
  if (sorted.length < 2) return [0, 1];

  // Estimate divisions per interval
  const counts: number[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const len = sorted[i + 1] - sorted[i];
    if (len <= 1e-8) {
      counts.push(0);
      continue;
    }
    counts.push(Math.max(minPerInterval, Math.round(len / Math.max(targetH, 1e-6))));
  }

  // Softly scale down if total exceeds maxTotalCells (while preserving >= 1 per interval)
  let total = counts.reduce((a, b) => a + b, 0);
  while (total > maxTotalCells) {
    let maxIdx = -1;
    let maxVal = 1;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > maxVal) {
        maxVal = counts[i];
        maxIdx = i;
      }
    }
    if (maxIdx === -1) break;
    counts[maxIdx]--;
    total--;
  }

  const ticks: number[] = [sorted[0]];
  for (let i = 0; i < sorted.length - 1; i++) {
    const n = counts[i];
    if (n <= 0) continue;
    const a = sorted[i];
    const b = sorted[i + 1];
    for (let k = 1; k <= n; k++) {
      ticks.push(a + ((b - a) * k) / n);
    }
  }
  return ticks;
}

/**
 * Generates a conforming 3D Hexahedral (H8-IM) mesh either from parametric CAD boxes
 * (exact zero-staircase alignment to MEMS hinges, mirrors, fins) OR from an imported
 * `.stl` / `.obj` 3D solid via parity ray-voxelization!
 */
export function generate3DMesh(
  scene: Fem3DScene,
  resolution: 'coarse' | 'medium' | 'fine',
  onProgress?: ProgressCallback
): Fem3DMesh {
  const t0 = performance.now();
  onProgress?.(
    10,
    scene.importedMesh ? 'Voxelizing imported 3D STL/OBJ solid...' : 'Building conforming 3D hexahedral mesh...',
    scene.importedMesh ? 'İçe aktarılan 3B STL/OBJ katısı ağlanıyor...' : 'Uyumlu 3B altıgen (H8-IM) ağ oluşturuluyor...'
  );

  const unitScale = UNIT_TO_METERS[scene.unit];

  let xs: number[];
  let ys: number[];
  let zs: number[];
  let occ: Uint8Array;
  let cellMats: MaterialId[];
  let cellRegIds: (string | null)[];

  if (scene.importedMesh) {
    const [sx, sy, sz] = scene.importedMesh.bboxMax;
    const maxSpan = Math.max(sx, sy, sz, 1e-6);
    const maxDivs =
      scene.physics === 'modal3d'
        ? resolution === 'coarse' ? 12 : resolution === 'medium' ? 16 : 19
        : resolution === 'coarse' ? 14 : resolution === 'medium' ? 18 : 23;

    const nx = Math.max(2, Math.round((sx / maxSpan) * maxDivs));
    const ny = Math.max(2, Math.round((sy / maxSpan) * maxDivs));
    const nz = Math.max(2, Math.round((sz / maxSpan) * maxDivs));

    xs = Array.from({ length: nx + 1 }, (_, i) => (sx * i) / nx);
    ys = Array.from({ length: ny + 1 }, (_, i) => (sy * i) / ny);
    zs = Array.from({ length: nz + 1 }, (_, i) => (sz * i) / nz);

    occ = voxelizeTriMesh(scene.importedMesh, nx, ny, nz);
    cellMats = new Array<MaterialId>(nx * ny * nz).fill(scene.defaultMaterial);
    cellRegIds = new Array<string | null>(nx * ny * nz).fill('imported-stl');
  } else {
    // Collect exact CAD coordinate breakpoints from all boxes and custom_box BCs
    const xBreaks: number[] = [];
    const yBreaks: number[] = [];
    const zBreaks: number[] = [];

    for (const b of scene.boxes) {
      xBreaks.push(b.x0, b.x1);
      yBreaks.push(b.y0, b.y1);
      zBreaks.push(b.z0, b.z1);
    }
    for (const bc of scene.bcs) {
      if (bc.selector === 'custom_box' && bc.box) {
        xBreaks.push(bc.box.x0, bc.box.x1);
        yBreaks.push(bc.box.y0, bc.box.y1);
        zBreaks.push(bc.box.z0, bc.box.z1);
      }
    }

    const spanX = Math.max(scene.width, 1e-6);
    const spanY = Math.max(scene.height, 1e-6);
    const spanZ = Math.max(scene.depth, 1e-6);
    const maxPlanar = Math.max(spanX, spanY);

    const divScale = resolution === 'coarse' ? 14 : resolution === 'medium' ? 20 : 26;
    const hPlanar = maxPlanar / divScale;
    const zTargetDiv = spanZ < maxPlanar * 0.12 ? (resolution === 'fine' ? 3 : 2) : Math.max(3, Math.round(spanZ / hPlanar));
    const hZ = spanZ / zTargetDiv;

    const maxXCells = resolution === 'coarse' ? 18 : resolution === 'medium' ? 24 : 30;
    const maxYCells = resolution === 'coarse' ? 14 : resolution === 'medium' ? 19 : 24;
    const maxZCells = resolution === 'coarse' ? 6 : resolution === 'medium' ? 9 : 12;

    xs = buildAxisGrid(xBreaks, hPlanar, 1, maxXCells);
    ys = buildAxisGrid(yBreaks, hPlanar, 1, maxYCells);
    zs = buildAxisGrid(zBreaks, hZ, spanZ < maxPlanar * 0.12 ? 2 : 1, maxZCells);

    const nx = xs.length - 1;
    const ny = ys.length - 1;
    const nz = zs.length - 1;
    occ = new Uint8Array(nx * ny * nz);
    cellMats = new Array<MaterialId>(nx * ny * nz).fill(scene.defaultMaterial);
    cellRegIds = new Array<string | null>(nx * ny * nz).fill(null);

    for (let iz = 0; iz < nz; iz++) {
      const zc = 0.5 * (zs[iz] + zs[iz + 1]);
      for (let iy = 0; iy < ny; iy++) {
        const yc = 0.5 * (ys[iy] + ys[iy + 1]);
        for (let ix = 0; ix < nx; ix++) {
          const xc = 0.5 * (xs[ix] + xs[ix + 1]);
          let inside = false;
          let mat = scene.defaultMaterial;
          let regId: string | null = null;
          for (const b of scene.boxes) {
            if (xc >= b.x0 && xc <= b.x1 && yc >= b.y0 && yc <= b.y1 && zc >= b.z0 && zc <= b.z1) {
              if (b.role === 'solid') {
                inside = true;
                mat = b.material;
                regId = b.id;
              } else {
                inside = false;
                regId = null;
              }
            }
          }
          if (inside) {
            const idx = (iz * ny + iy) * nx + ix;
            occ[idx] = 1;
            cellMats[idx] = mat;
            cellRegIds[idx] = regId;
          }
        }
      }
    }
  }

  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const nz = zs.length - 1;
  const nxp = nx + 1;
  const nyp = ny + 1;
  const gridNodeId = new Int32Array(nxp * nyp * (nz + 1)).fill(-1);

  const nodeX: number[] = [];
  const nodeY: number[] = [];
  const nodeZ: number[] = [];

  const getNode = (ix: number, iy: number, iz: number): number => {
    const key = (iz * nyp + iy) * nxp + ix;
    let id = gridNodeId[key];
    if (id === -1) {
      id = nodeX.length;
      gridNodeId[key] = id;
      nodeX.push(xs[ix] * unitScale);
      nodeY.push(ys[iy] * unitScale);
      nodeZ.push(zs[iz] * unitScale);
    }
    return id;
  };

  const hexList: number[] = [];
  const hexMat: MaterialId[] = [];
  const hexReg: (string | null)[] = [];
  const surfaceQuads: Fem3DMesh['surfaceQuads'] = [];

  const isFilled = (ix: number, iy: number, iz: number) => {
    if (ix < 0 || ix >= nx || iy < 0 || iy >= ny || iz < 0 || iz >= nz) return false;
    return occ[(iz * ny + iy) * nx + ix] === 1;
  };

  for (let iz = 0; iz < nz; iz++) {
    const dzM = (zs[iz + 1] - zs[iz]) * unitScale;
    for (let iy = 0; iy < ny; iy++) {
      const dyM = (ys[iy + 1] - ys[iy]) * unitScale;
      for (let ix = 0; ix < nx; ix++) {
        const cIdx = (iz * ny + iy) * nx + ix;
        if (!occ[cIdx]) continue;
        const dxM = (xs[ix + 1] - xs[ix]) * unitScale;

        const n0 = getNode(ix, iy, iz);
        const n1 = getNode(ix + 1, iy, iz);
        const n2 = getNode(ix + 1, iy + 1, iz);
        const n3 = getNode(ix, iy + 1, iz);
        const n4 = getNode(ix, iy, iz + 1);
        const n5 = getNode(ix + 1, iy, iz + 1);
        const n6 = getNode(ix + 1, iy + 1, iz + 1);
        const n7 = getNode(ix, iy + 1, iz + 1);

        const hIdx = hexMat.length;
        hexList.push(n0, n1, n2, n3, n4, n5, n6, n7);
        hexMat.push(cellMats[cIdx]);
        hexReg.push(cellRegIds[cIdx]);

        // Emit exposed boundary faces with outward CCW orientation
        if (!isFilled(ix, iy, iz - 1)) {
          surfaceQuads.push({ n0: n0, n1: n3, n2: n2, n3: n1, hexIdx: hIdx, nx: 0, ny: 0, nz: -1, areaM2: dxM * dyM });
        }
        if (!isFilled(ix, iy, iz + 1)) {
          surfaceQuads.push({ n0: n4, n1: n5, n2: n6, n3: n7, hexIdx: hIdx, nx: 0, ny: 0, nz: 1, areaM2: dxM * dyM });
        }
        if (!isFilled(ix, iy - 1, iz)) {
          surfaceQuads.push({ n0: n0, n1: n1, n2: n5, n3: n4, hexIdx: hIdx, nx: 0, ny: -1, nz: 0, areaM2: dxM * dzM });
        }
        if (!isFilled(ix, iy + 1, iz)) {
          surfaceQuads.push({ n0: n3, n1: n7, n2: n6, n3: n2, hexIdx: hIdx, nx: 0, ny: 1, nz: 0, areaM2: dxM * dzM });
        }
        if (!isFilled(ix - 1, iy, iz)) {
          surfaceQuads.push({ n0: n0, n1: n4, n2: n7, n3: n3, hexIdx: hIdx, nx: -1, ny: 0, nz: 0, areaM2: dyM * dzM });
        }
        if (!isFilled(ix + 1, iy, iz)) {
          surfaceQuads.push({ n0: n1, n1: n2, n2: n6, n3: n5, hexIdx: hIdx, nx: 1, ny: 0, nz: 0, areaM2: dyM * dzM });
        }
      }
    }
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < nodeX.length; i++) {
    if (nodeX[i] < minX) minX = nodeX[i];
    if (nodeY[i] < minY) minY = nodeY[i];
    if (nodeZ[i] < minZ) minZ = nodeZ[i];
    if (nodeX[i] > maxX) maxX = nodeX[i];
    if (nodeY[i] > maxY) maxY = nodeY[i];
    if (nodeZ[i] > maxZ) maxZ = nodeZ[i];
  }

  return {
    numNodes: nodeX.length,
    numHexes: hexMat.length,
    x: Float64Array.from(nodeX),
    y: Float64Array.from(nodeY),
    z: Float64Array.from(nodeZ),
    unitScale,
    hexNodes: Int32Array.from(hexList),
    hexMaterial: hexMat,
    hexRegionId: hexReg,
    surfaceQuads,
    bboxMinM: [minX, minY, minZ],
    bboxMaxM: [maxX, maxY, maxZ],
    meshTimeMs: performance.now() - t0,
  };
}

// ============================================================================
// WILSON-TAYLOR INCOMPATIBLE-MODE HEX8 (H8-IM) ELEMENT MATRICES
// Eliminates bending shear locking & Poisson locking in thin 3D MEMS structures!
// ============================================================================
interface H8IMCacheEntry {
  Ke: Float64Array; // 24×24 condensed stiffness
  KaaInvKuaT: Float64Array; // 9×24 recovery operator: a = -KaaInvKuaT * u
  c11: number;
  lam: number;
  G: number;
}

/** Exact Cholesky inversion of a small m×m symmetric positive-definite matrix (m = 9) */
function invertSmallSPD(A: Float64Array, m: number): Float64Array {
  const L = new Float64Array(m * m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i * m + j];
      for (let k = 0; k < j; k++) sum -= L[i * m + k] * L[j * m + k];
      if (i === j) L[i * m + j] = Math.sqrt(Math.max(sum, 1e-30));
      else L[i * m + j] = sum / L[j * m + j];
    }
  }
  // Invert L -> Linv
  const Linv = new Float64Array(m * m);
  for (let i = 0; i < m; i++) {
    Linv[i * m + i] = 1 / L[i * m + i];
    for (let j = i + 1; j < m; j++) {
      let sum = 0;
      for (let k = i; k < j; k++) sum -= L[j * m + k] * Linv[k * m + i];
      Linv[j * m + i] = sum / L[j * m + j];
    }
  }
  // Ainv = Linv^T * Linv
  const Ainv = new Float64Array(m * m);
  for (let i = 0; i < m; i++) {
    for (let j = i; j < m; j++) {
      let sum = 0;
      for (let k = j; k < m; k++) sum += Linv[k * m + i] * Linv[k * m + j];
      Ainv[i * m + j] = sum;
      Ainv[j * m + i] = sum;
    }
  }
  return Ainv;
}

function buildH8IMElement(E: number, nu: number, dx: number, dy: number, dz: number): H8IMCacheEntry {
  const lam = (E * nu) / ((1 + nu) * (1 - 2 * nu));
  const G = E / (2 * (1 + nu));
  const c11 = lam + 2 * G;

  const Kuu = new Float64Array(24 * 24);
  const Kua = new Float64Array(24 * 9);
  const Kaa = new Float64Array(9 * 9);

  const invDx = 2 / dx;
  const invDy = 2 / dy;
  const invDz = 2 / dz;
  const wGauss = (dx * dy * dz) / 8;

  // B columns (6 entries per DOF) for 24 nodal DOFs + 9 bubble DOFs
  const Bu = new Float64Array(6 * 24);
  const Ba = new Float64Array(6 * 9);
  const DBu = new Float64Array(6 * 24);
  const DBa = new Float64Array(6 * 9);

  const mulD = (B: Float64Array, DB: Float64Array, cols: number) => {
    for (let c = 0; c < cols; c++) {
      const b0 = B[0 * cols + c];
      const b1 = B[1 * cols + c];
      const b2 = B[2 * cols + c];
      DB[0 * cols + c] = c11 * b0 + lam * b1 + lam * b2;
      DB[1 * cols + c] = lam * b0 + c11 * b1 + lam * b2;
      DB[2 * cols + c] = lam * b0 + lam * b1 + c11 * b2;
      DB[3 * cols + c] = G * B[3 * cols + c];
      DB[4 * cols + c] = G * B[4 * cols + c];
      DB[5 * cols + c] = G * B[5 * cols + c];
    }
  };

  for (let gx = 0; gx < 2; gx++) {
    const xi = GP[gx];
    for (let gy = 0; gy < 2; gy++) {
      const eta = GP[gy];
      for (let gz = 0; gz < 2; gz++) {
        const zeta = GP[gz];

        Bu.fill(0);
        for (let i = 0; i < 8; i++) {
          const dNx = 0.125 * XI[i] * (1 + ETA[i] * eta) * (1 + ZETA[i] * zeta) * invDx;
          const dNy = 0.125 * (1 + XI[i] * xi) * ETA[i] * (1 + ZETA[i] * zeta) * invDy;
          const dNz = 0.125 * (1 + XI[i] * xi) * (1 + ETA[i] * eta) * ZETA[i] * invDz;
          const cx = i * 3;
          const cy = cx + 1;
          const cz = cx + 2;
          // [exx, eyy, ezz, gxy, gyz, gzx]
          Bu[0 * 24 + cx] = dNx;
          Bu[1 * 24 + cy] = dNy;
          Bu[2 * 24 + cz] = dNz;
          Bu[3 * 24 + cx] = dNy; Bu[3 * 24 + cy] = dNx;
          Bu[4 * 24 + cy] = dNz; Bu[4 * 24 + cz] = dNy;
          Bu[5 * 24 + cx] = dNz; Bu[5 * 24 + cz] = dNx;
        }

        // 3 Wilson-Taylor bubble modes M0 = 1-xi^2, M1 = 1-eta^2, M2 = 1-zeta^2
        Ba.fill(0);
        const dm0x = -2 * xi * invDx;
        const dm1y = -2 * eta * invDy;
        const dm2z = -2 * zeta * invDz;
        // Mode 0 (col 0,1,2): d/dx = dm0x
        Ba[0 * 9 + 0] = dm0x; Ba[3 * 9 + 1] = dm0x; Ba[5 * 9 + 2] = dm0x;
        // Mode 1 (col 3,4,5): d/dy = dm1y
        Ba[3 * 9 + 3] = dm1y; Ba[1 * 9 + 4] = dm1y; Ba[4 * 9 + 5] = dm1y;
        // Mode 2 (col 6,7,8): d/dz = dm2z
        Ba[5 * 9 + 6] = dm2z; Ba[4 * 9 + 7] = dm2z; Ba[2 * 9 + 8] = dm2z;

        mulD(Bu, DBu, 24);
        mulD(Ba, DBa, 9);

        // Kuu += w * Bu^T DBu
        for (let r = 0; r < 24; r++) {
          for (let c = r; c < 24; c++) {
            let s = 0;
            for (let k = 0; k < 6; k++) s += Bu[k * 24 + r] * DBu[k * 24 + c];
            const v = wGauss * s;
            Kuu[r * 24 + c] += v;
            if (c !== r) Kuu[c * 24 + r] += v;
          }
          // Kua += w * Bu^T DBa
          for (let c = 0; c < 9; c++) {
            let s = 0;
            for (let k = 0; k < 6; k++) s += Bu[k * 24 + r] * DBa[k * 9 + c];
            Kua[r * 9 + c] += wGauss * s;
          }
        }
        // Kaa += w * Ba^T DBa
        for (let r = 0; r < 9; r++) {
          for (let c = r; c < 9; c++) {
            let s = 0;
            for (let k = 0; k < 6; k++) s += Ba[k * 9 + r] * DBa[k * 9 + c];
            const v = wGauss * s;
            Kaa[r * 9 + c] += v;
            if (c !== r) Kaa[c * 9 + r] += v;
          }
        }
      }
    }
  }

  // Static condensation: K_e* = Kuu - Kua * Kaa^{-1} * Kua^T
  const KaaInv = invertSmallSPD(Kaa, 9);
  // Temp T = KaaInv * Kua^T (9×24)
  const KaaInvKuaT = new Float64Array(9 * 24);
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 24; j++) {
      let s = 0;
      for (let k = 0; k < 9; k++) s += KaaInv[i * 9 + k] * Kua[j * 9 + k];
      KaaInvKuaT[i * 24 + j] = s;
    }
  }

  const Ke = Float64Array.from(Kuu);
  for (let i = 0; i < 24; i++) {
    for (let j = i; j < 24; j++) {
      let s = 0;
      for (let k = 0; k < 9; k++) s += Kua[i * 9 + k] * KaaInvKuaT[k * 24 + j];
      Ke[i * 24 + j] -= s;
      if (j !== i) Ke[j * 24 + i] = Ke[i * 24 + j];
    }
  }

  return { Ke, KaaInvKuaT, c11, lam, G };
}

/** Exact closed-form 24×24 consistent mass matrix for brick (dx, dy, dz) */
function buildHex8Mass(rho: number, dx: number, dy: number, dz: number): Float64Array {
  const Me = new Float64Array(24 * 24);
  const coeff = (rho * dx * dy * dz) / 1728;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const m =
        coeff *
        (3 + XI[i] * XI[j]) *
        (3 + ETA[i] * ETA[j]) *
        (3 + ZETA[i] * ZETA[j]);
      Me[(i * 3) * 24 + j * 3] = m;
      Me[(i * 3 + 1) * 24 + (j * 3 + 1)] = m;
      Me[(i * 3 + 2) * 24 + (j * 3 + 2)] = m;
    }
  }
  return Me;
}

/** Exact 8×8 scalar thermal/Laplace stiffness for brick (dx, dy, dz) */
function buildHex8ScalarStiffness(kCond: number, dx: number, dy: number, dz: number): Float64Array {
  const Ke = new Float64Array(64);
  const invDx = 2 / dx;
  const invDy = 2 / dy;
  const invDz = 2 / dz;
  const wGauss = (dx * dy * dz) / 8;

  for (let gx = 0; gx < 2; gx++) {
    const xi = GP[gx];
    for (let gy = 0; gy < 2; gy++) {
      const eta = GP[gy];
      for (let gz = 0; gz < 2; gz++) {
        const zeta = GP[gz];
        const dNx = new Float64Array(8);
        const dNy = new Float64Array(8);
        const dNz = new Float64Array(8);
        for (let i = 0; i < 8; i++) {
          dNx[i] = 0.125 * XI[i] * (1 + ETA[i] * eta) * (1 + ZETA[i] * zeta) * invDx;
          dNy[i] = 0.125 * (1 + XI[i] * xi) * ETA[i] * (1 + ZETA[i] * zeta) * invDy;
          dNz[i] = 0.125 * (1 + XI[i] * xi) * (1 + ETA[i] * eta) * ZETA[i] * invDz;
        }
        for (let i = 0; i < 8; i++) {
          for (let j = i; j < 8; j++) {
            const v = wGauss * kCond * (dNx[i] * dNx[j] + dNy[i] * dNy[j] + dNz[i] * dNz[j]);
            Ke[i * 8 + j] += v;
            if (j !== i) Ke[j * 8 + i] += v;
          }
        }
      }
    }
  }
  return Ke;
}

/** Matches a node (in display units) against a 3D boundary condition face/box selector */
function matchNodeToBC3D(
  bc: BoundaryCondition3D,
  xDisp: number,
  yDisp: number,
  zDisp: number,
  bboxMin: [number, number, number],
  bboxMax: [number, number, number],
  tol: number
): boolean {
  switch (bc.selector) {
    case 'x_min':
      return xDisp <= bboxMin[0] + tol;
    case 'x_max':
      return xDisp >= bboxMax[0] - tol;
    case 'x_both':
      return xDisp <= bboxMin[0] + tol || xDisp >= bboxMax[0] - tol;
    case 'y_min':
      return yDisp <= bboxMin[1] + tol;
    case 'y_max':
      return yDisp >= bboxMax[1] - tol;
    case 'y_both':
      return yDisp <= bboxMin[1] + tol || yDisp >= bboxMax[1] - tol;
    case 'z_min':
      return zDisp <= bboxMin[2] + tol;
    case 'z_max':
      return zDisp >= bboxMax[2] - tol;
    case 'custom_box': {
      const b = bc.box;
      if (!b) return false;
      return (
        xDisp >= b.x0 - tol &&
        xDisp <= b.x1 + tol &&
        yDisp >= b.y0 - tol &&
        yDisp <= b.y1 + tol &&
        zDisp >= b.z0 - tol &&
        zDisp <= b.z1 + tol
      );
    }
  }
}

function assemble3DStructural(
  scene: Fem3DScene,
  mesh: Fem3DMesh,
  buildMass: boolean,
  onProgress?: ProgressCallback
) {
  const nNodes = mesh.numNodes;
  const totalDofs = nNodes * 3;
  const K = new SymmetricSparseMatrix(totalDofs);
  const M = buildMass ? new SymmetricSparseMatrix(totalDofs) : null;
  const rhs = new Float64Array(totalDofs);

  const keCache = new Map<string, H8IMCacheEntry>();
  const meCache = new Map<string, Float64Array>();
  const dofs = new Int32Array(24);

  onProgress?.(
    36,
    `Assembling ${mesh.numHexes} 3D H8-IM hexahedral elements (${totalDofs} DOFs)...`,
    `${mesh.numHexes} adet 3B H8-IM eleman matrisi kuruluyor (${totalDofs} DOF)...`
  );

  for (let h = 0; h < mesh.numHexes; h++) {
    const base = h * 8;
    const n0 = mesh.hexNodes[base];
    const n1 = mesh.hexNodes[base + 1];
    const n3 = mesh.hexNodes[base + 3];
    const n4 = mesh.hexNodes[base + 4];
    const dx = Math.abs(mesh.x[n1] - mesh.x[n0]);
    const dy = Math.abs(mesh.y[n3] - mesh.y[n0]);
    const dz = Math.abs(mesh.z[n4] - mesh.z[n0]);

    const matId = mesh.hexMaterial[h];
    const mat = MATERIALS[matId];
    const key = `${matId}_${dx.toExponential(4)}_${dy.toExponential(4)}_${dz.toExponential(4)}`;

    let entry = keCache.get(key);
    if (!entry) {
      entry = buildH8IMElement(mat.youngsModulus, mat.poissonRatio, dx, dy, dz);
      keCache.set(key, entry);
    }

    for (let i = 0; i < 8; i++) {
      const ni = mesh.hexNodes[base + i];
      dofs[i * 3] = ni * 3;
      dofs[i * 3 + 1] = ni * 3 + 1;
      dofs[i * 3 + 2] = ni * 3 + 2;
    }

    K.addElementMatrix(dofs, entry.Ke, 24);

    if (M) {
      let me = meCache.get(key);
      if (!me) {
        me = buildHex8Mass(mat.density, dx, dy, dz);
        meCache.set(key, me);
      }
      M.addElementMatrix(dofs, me, 24);
    }
  }

  // Apply 3D boundary constraints & nodal loads
  const invUnit = 1 / mesh.unitScale;
  const bMin: [number, number, number] = [
    mesh.bboxMinM[0] * invUnit,
    mesh.bboxMinM[1] * invUnit,
    mesh.bboxMinM[2] * invUnit,
  ];
  const bMax: [number, number, number] = [
    mesh.bboxMaxM[0] * invUnit,
    mesh.bboxMaxM[1] * invUnit,
    mesh.bboxMaxM[2] * invUnit,
  ];
  const maxSpan = Math.max(bMax[0] - bMin[0], bMax[1] - bMin[1], bMax[2] - bMin[2], 1e-6);
  const tol = maxSpan * 1.5e-3;

  const fixedDofs = new Map<number, number>();

  for (const bc of scene.bcs) {
    if (bc.kind === 'fixed_xyz') {
      for (let i = 0; i < nNodes; i++) {
        if (
          matchNodeToBC3D(
            bc,
            mesh.x[i] * invUnit,
            mesh.y[i] * invUnit,
            mesh.z[i] * invUnit,
            bMin,
            bMax,
            tol
          )
        ) {
          fixedDofs.set(i * 3, 0);
          fixedDofs.set(i * 3 + 1, 0);
          fixedDofs.set(i * 3 + 2, 0);
        }
      }
    } else if (bc.kind === 'force') {
      // Distribute total force consistently over matching exterior faces (or nodes fallback)
      const matchedQuads = mesh.surfaceQuads.filter((q) => {
        const cx = 0.25 * (mesh.x[q.n0] + mesh.x[q.n1] + mesh.x[q.n2] + mesh.x[q.n3]) * invUnit;
        const cy = 0.25 * (mesh.y[q.n0] + mesh.y[q.n1] + mesh.y[q.n2] + mesh.y[q.n3]) * invUnit;
        const cz = 0.25 * (mesh.z[q.n0] + mesh.z[q.n1] + mesh.z[q.n2] + mesh.z[q.n3]) * invUnit;
        return matchNodeToBC3D(bc, cx, cy, cz, bMin, bMax, tol);
      });
      if (matchedQuads.length > 0) {
        const totalArea = matchedQuads.reduce((acc, q) => acc + q.areaM2, 0);
        const fx = bc.fx ?? 0;
        const fy = bc.fy ?? 0;
        const fz = bc.fz ?? 0;
        for (const q of matchedQuads) {
          const share = (q.areaM2 / Math.max(totalArea, 1e-30)) * 0.25;
          for (const ni of [q.n0, q.n1, q.n2, q.n3]) {
            rhs[ni * 3] += fx * share;
            rhs[ni * 3 + 1] += fy * share;
            rhs[ni * 3 + 2] += fz * share;
          }
        }
      } else {
        const nodes: number[] = [];
        for (let i = 0; i < nNodes; i++) {
          if (
            matchNodeToBC3D(
              bc,
              mesh.x[i] * invUnit,
              mesh.y[i] * invUnit,
              mesh.z[i] * invUnit,
              bMin,
              bMax,
              tol
            )
          ) {
            nodes.push(i);
          }
        }
        if (nodes.length > 0) {
          for (const ni of nodes) {
            rhs[ni * 3] += (bc.fx ?? 0) / nodes.length;
            rhs[ni * 3 + 1] += (bc.fy ?? 0) / nodes.length;
            rhs[ni * 3 + 2] += (bc.fz ?? 0) / nodes.length;
          }
        }
      }
    }
  }

  return { K, M, rhs, fixedDofs, keCache };
}

// ============================================================================
// 1. 3D STRUCTURAL ELASTICITY SOLVER (H8-IM)
// ============================================================================
function solveStructural3D(
  scene: Fem3DScene,
  mesh: Fem3DMesh,
  onProgress?: ProgressCallback
): Fem3DSolution {
  const t0 = performance.now();
  const { K, rhs, fixedDofs, keCache } = assemble3DStructural(scene, mesh, false, onProgress);
  const rhsOrig = Float64Array.from(rhs);

  onProgress?.(
    64,
    `Solving ${mesh.numNodes * 3} 3D elasticity DOFs...`,
    `${mesh.numNodes * 3} adet 3B elastisite serbestlik derecesi çözülüyor...`
  );
  K.applyDirichletSymmetric(fixedDofs, rhs);
  const res = solveLinearSPD(K.toCSR(), rhs);
  const U = res.x;

  onProgress?.(88, 'Recovering 3D Cauchy stresses & Von Mises...', '3B Cauchy ve Von Mises gerilmeleri hesaplanıyor...');

  const nNodes = mesh.numNodes;
  const ux = new Float64Array(nNodes);
  const uy = new Float64Array(nNodes);
  const uz = new Float64Array(nNodes);
  const umag = new Float64Array(nNodes);
  const dispZOut = new Float64Array(nNodes);

  let maxDispM = 0;
  let maxAbsZ = 0;
  for (let i = 0; i < nNodes; i++) {
    ux[i] = U[i * 3];
    uy[i] = U[i * 3 + 1];
    uz[i] = U[i * 3 + 2];
    umag[i] = Math.hypot(ux[i], uy[i], uz[i]);
    if (umag[i] > maxDispM) maxDispM = umag[i];
    if (Math.abs(uz[i]) > maxAbsZ) maxAbsZ = Math.abs(uz[i]);
    // Display displacement in same unit as scene (μm for MEMS, mm for macro!)
    dispZOut[i] = uz[i] / mesh.unitScale;
  }

  const umagDisplay = new Float64Array(nNodes);
  for (let i = 0; i < nNodes; i++) umagDisplay[i] = umag[i] / mesh.unitScale;

  // Recover 3D nodal Von Mises stress INCLUDING Wilson-Taylor bubble modes a = -Kaa^{-1} Kua^T u!
  const vmSum = new Float64Array(nNodes);
  const wSum = new Float64Array(nNodes);
  const ue = new Float64Array(24);
  const ae = new Float64Array(9);
  let maxVmPa = 0;
  let minSF = Infinity;

  for (let h = 0; h < mesh.numHexes; h++) {
    const base = h * 8;
    const n0 = mesh.hexNodes[base];
    const n1 = mesh.hexNodes[base + 1];
    const n3 = mesh.hexNodes[base + 3];
    const n4 = mesh.hexNodes[base + 4];
    const dx = Math.abs(mesh.x[n1] - mesh.x[n0]);
    const dy = Math.abs(mesh.y[n3] - mesh.y[n0]);
    const dz = Math.abs(mesh.z[n4] - mesh.z[n0]);
    const vol = dx * dy * dz;

    const matId = mesh.hexMaterial[h];
    const mat = MATERIALS[matId];
    const key = `${matId}_${dx.toExponential(4)}_${dy.toExponential(4)}_${dz.toExponential(4)}`;
    const entry = keCache.get(key)!;

    for (let i = 0; i < 8; i++) {
      const ni = mesh.hexNodes[base + i];
      ue[i * 3] = U[ni * 3];
      ue[i * 3 + 1] = U[ni * 3 + 1];
      ue[i * 3 + 2] = U[ni * 3 + 2];
    }

    // Recover internal bubble amplitudes a = -KaaInvKuaT * ue
    for (let r = 0; r < 9; r++) {
      let s = 0;
      const rOff = r * 24;
      for (let c = 0; c < 24; c++) s += entry.KaaInvKuaT[rOff + c] * ue[c];
      ae[r] = -s;
    }

    const invDx = 2 / dx;
    const invDy = 2 / dy;
    const invDz = 2 / dz;

    // Evaluate stress directly at all 8 corner vertices of the hex (accurate outer-fiber bending stress!)
    for (let c = 0; c < 8; c++) {
      const xi = XI[c];
      const eta = ETA[c];
      const zeta = ZETA[c];

      let exx = 0, eyy = 0, ezz = 0, gxy = 0, gyz = 0, gzx = 0;
      for (let i = 0; i < 8; i++) {
        const dNx = 0.125 * XI[i] * (1 + ETA[i] * eta) * (1 + ZETA[i] * zeta) * invDx;
        const dNy = 0.125 * (1 + XI[i] * xi) * ETA[i] * (1 + ZETA[i] * zeta) * invDy;
        const dNz = 0.125 * (1 + XI[i] * xi) * (1 + ETA[i] * eta) * ZETA[i] * invDz;
        const uix = ue[i * 3], uiy = ue[i * 3 + 1], uiz = ue[i * 3 + 2];
        exx += dNx * uix;
        eyy += dNy * uiy;
        ezz += dNz * uiz;
        gxy += dNy * uix + dNx * uiy;
        gyz += dNz * uiy + dNy * uiz;
        gzx += dNz * uix + dNx * uiz;
      }

      // Add incompatible bubble strain contribution
      const dm0x = -2 * xi * invDx;
      const dm1y = -2 * eta * invDy;
      const dm2z = -2 * zeta * invDz;
      exx += dm0x * ae[0];
      eyy += dm1y * ae[4];
      ezz += dm2z * ae[8];
      gxy += dm0x * ae[1] + dm1y * ae[3];
      gyz += dm1y * ae[5] + dm2z * ae[7];
      gzx += dm0x * ae[2] + dm2z * ae[6];

      const sxx = entry.c11 * exx + entry.lam * (eyy + ezz);
      const syy = entry.c11 * eyy + entry.lam * (exx + ezz);
      const szz = entry.c11 * ezz + entry.lam * (exx + eyy);
      const sxy = entry.G * gxy;
      const syz = entry.G * gyz;
      const szx = entry.G * gzx;

      const vm = Math.sqrt(
        Math.max(
          0,
          0.5 * ((sxx - syy) ** 2 + (syy - szz) ** 2 + (szz - sxx) ** 2) +
            3 * (sxy * sxy + syz * syz + szx * szx)
        )
      );
      const ni = mesh.hexNodes[base + c];
      vmSum[ni] += vm * vol;
      wSum[ni] += vol;
      if (vm > maxVmPa) maxVmPa = vm;
      if (vm > 1e-2) {
        const sf = mat.yieldStrength / vm;
        if (sf < minSF) minSF = sf;
      }
    }
  }

  const vmMpa = new Float64Array(nNodes);
  let maxNodalVmMpa = 0;
  for (let i = 0; i < nNodes; i++) {
    const valMpa = wSum[i] > 1e-35 ? vmSum[i] / wSum[i] / 1e6 : 0;
    vmMpa[i] = valMpa;
    if (valMpa > maxNodalVmMpa) maxNodalVmMpa = valMpa;
  }

  let strainEnergy = 0;
  for (let i = 0; i < U.length; i++) strainEnergy += 0.5 * U[i] * rhsOrig[i];

  const spanM = Math.max(
    mesh.bboxMaxM[0] - mesh.bboxMinM[0],
    mesh.bboxMaxM[1] - mesh.bboxMinM[1],
    mesh.bboxMaxM[2] - mesh.bboxMinM[2],
    1e-9
  );
  const autoDeformScale = maxDispM > 1e-18 ? Math.min(20000, (0.14 * spanM) / maxDispM) : 1;

  const dFmt = formatEng3D(maxDispM, 2);
  const sfDisp = Number.isFinite(minSF) ? Math.min(99.9, minSF) : 99.9;
  const metrics: EngineeringMetric[] = [];
  let primaryVal = maxDispM / mesh.unitScale;
  let primaryLabel = '|u|_max';
  let primaryUnit: string = scene.unit;

  // Optical Micromirror Tilt Angle θ extraction (if tiltProbeBox configured!)
  if (scene.tiltProbeBox) {
    const tb = scene.tiltProbeBox;
    const invUnit = 1 / mesh.unitScale;
    const tol = Math.max(scene.width, scene.height) * 1e-3;
    const xsP: number[] = [];
    const zsP: number[] = [];
    for (let i = 0; i < nNodes; i++) {
      const xd = mesh.x[i] * invUnit;
      const yd = mesh.y[i] * invUnit;
      const zd = mesh.z[i] * invUnit;
      if (
        xd >= tb.x0 - tol && xd <= tb.x1 + tol &&
        yd >= tb.y0 - tol && yd <= tb.y1 + tol &&
        zd >= tb.z0 - tol && zd <= tb.z1 + tol
      ) {
        // Mirror rotates around axis: if torsion beams lie along X, mirror tilts in Y-Z plane (slope duz/dy)!
        const coord = tb.axis === 'x' ? mesh.y[i] : mesh.x[i];
        xsP.push(coord);
        zsP.push(uz[i]);
      }
    }
    let tiltRad = 0;
    if (xsP.length >= 2) {
      const meanC = xsP.reduce((a, b) => a + b, 0) / xsP.length;
      const meanZ = zsP.reduce((a, b) => a + b, 0) / zsP.length;
      let num = 0, den = 0;
      for (let i = 0; i < xsP.length; i++) {
        num += (xsP[i] - meanC) * (zsP[i] - meanZ);
        den += (xsP[i] - meanC) ** 2;
      }
      tiltRad = Math.atan(Math.abs(num / Math.max(den, 1e-30)));
    }
    const tiltDeg = (tiltRad * 180) / Math.PI;
    const optScanDeg = tiltDeg * 2;
    primaryVal = tiltDeg;
    primaryLabel = 'Tilt θ_mech';
    primaryUnit = 'deg';
    metrics.push(
      {
        labelEn: 'Mirror Tilt Angle θ_mech',
        labelTr: 'Ayna Eğim Açısı θ_mek',
        value: tiltDeg.toFixed(2),
        unit: '°',
        accent: 'sky',
        subtext: `Optical 2θ = ${optScanDeg.toFixed(2)}°`,
      },
      {
        labelEn: 'Hinge Von Mises Stress',
        labelTr: 'Menteşe Von Mises Gerilmesi',
        value: maxNodalVmMpa.toFixed(1),
        unit: 'MPa',
        accent: 'rose',
      },
      {
        labelEn: 'Max Deflection |u|_max',
        labelTr: 'Maks. Sapma |u|_max',
        value: dFmt.text,
        unit: `${dFmt.prefix}m`,
        accent: 'emerald',
      },
      {
        labelEn: 'Fracture Safety Factor',
        labelTr: 'Kırılma Güvenlik Katsayısı',
        value: sfDisp >= 99.9 ? '>99' : sfDisp.toFixed(1),
        unit: '×',
        accent: sfDisp < 1.5 ? 'rose' : 'violet',
      }
    );
  } else {
    metrics.push(
      {
        labelEn: 'Max Displacement |u|_max',
        labelTr: 'Maks. Yer Değiştirme |u|',
        value: dFmt.text,
        unit: `${dFmt.prefix}m`,
        accent: 'sky',
      },
      {
        labelEn: 'Peak Von Mises σ_vm',
        labelTr: 'Tepe Von Mises σ_vm',
        value: maxNodalVmMpa.toFixed(2),
        unit: 'MPa',
        accent: 'rose',
      },
      {
        labelEn: 'Yield Safety Factor',
        labelTr: 'Akma Güvenlik Katsayısı',
        value: sfDisp >= 99.9 ? '>99' : sfDisp.toFixed(2),
        unit: '×',
        accent: sfDisp < 1.2 ? 'rose' : sfDisp < 2 ? 'amber' : 'emerald',
      },
      {
        labelEn: 'Elastic Strain Energy U',
        labelTr: 'Elastik Enerji U',
        value: formatEng3D(strainEnergy, 2).text,
        unit: `${formatEng3D(strainEnergy, 2).prefix}J`,
        accent: 'violet',
      }
    );
  }

  return {
    physics: 'structural3d',
    dofs: nNodes * 3,
    solveTimeMs: performance.now() - t0,
    solverUsed: `3D H8-IM · ${res.solverUsed}`,
    converged: res.converged,
    scalars: {
      von_mises_3d: vmMpa,
      disp_mag_3d: umagDisplay,
      disp_z_3d: dispZOut,
    },
    ux,
    uy,
    uz,
    autoDeformScale,
    metrics,
    primaryMetricValue: primaryVal,
    primaryMetricLabel: primaryLabel,
    primaryMetricUnit: primaryUnit,
  };
}

// ============================================================================
// 2. 3D MODAL EIGENFREQUENCY SOLVER (Torsion, Piston, Out-of-Plane & Lateral!)
// ============================================================================
function extractFreeSub3D(
  A: SymmetricSparseMatrix,
  freeOldIdx: Int32Array,
  oldToFree: Int32Array
): CSRMatrix {
  const nf = freeOldIdx.length;
  const sub = new SymmetricSparseMatrix(nf);
  for (let fi = 0; fi < nf; fi++) {
    const oldI = freeOldIdx[fi];
    for (const [oldJ, val] of A.rows[oldI].entries()) {
      const fj = oldToFree[oldJ];
      if (fj >= 0) sub.add(fi, fj, val);
    }
  }
  return sub.toCSR();
}

function classify3DMode(
  mesh: Fem3DMesh,
  ux: Float64Array,
  uy: Float64Array,
  uz: Float64Array
): { en: string; tr: string } {
  let eX = 0, eY = 0, eZ = 0;
  let posZ = 0, negZ = 0;
  const midY = 0.5 * (mesh.bboxMinM[1] + mesh.bboxMaxM[1]);
  let torsionCorr = 0;
  let zNorm = 0;

  for (let i = 0; i < mesh.numNodes; i++) {
    eX += ux[i] * ux[i];
    eY += uy[i] * uy[i];
    eZ += uz[i] * uz[i];
    if (uz[i] > 0) posZ += uz[i];
    else negZ += -uz[i];
    const dy = mesh.y[i] - midY;
    torsionCorr += uz[i] * Math.sign(dy);
    zNorm += Math.abs(uz[i]);
  }
  const total = eX + eY + eZ + 1e-30;
  if (eZ / total > 0.55) {
    const asymRatio = Math.abs(torsionCorr) / Math.max(zNorm, 1e-30);
    const signBalance = Math.min(posZ, negZ) / Math.max(posZ, negZ, 1e-30);
    if (asymRatio > 0.62 && signBalance > 0.55) {
      return { en: 'Torsional Tilt (θ)', tr: 'Burulma Tarama (θ)' };
    }
    if (signBalance < 0.18) {
      return { en: 'Out-of-Plane Flap / Piston', tr: 'Düzlem Dışı Eğilme / Piston' };
    }
    return { en: 'Out-of-Plane Higher Bending', tr: 'Üst Düzlem Dışı Eğilme' };
  }
  if (eY / total > 0.55) return { en: 'In-Plane Lateral Sway', tr: 'Düzlem İçi Yanal Salınım' };
  if (eX / total > 0.55) return { en: 'Axial / Longitudinal', tr: 'Eksenel / Boyuna Mod' };
  return { en: 'Coupled 3D Flexural', tr: 'Eşleşik 3B Eğilme' };
}

function solveModal3D(
  scene: Fem3DScene,
  mesh: Fem3DMesh,
  onProgress?: ProgressCallback
): Fem3DSolution {
  const t0 = performance.now();
  const { K, M, fixedDofs } = assemble3DStructural(scene, mesh, true, onProgress);
  const totalDofs = mesh.numNodes * 3;

  const oldToFree = new Int32Array(totalDofs).fill(-1);
  const freeList: number[] = [];
  for (let i = 0; i < totalDofs; i++) {
    if (!fixedDofs.has(i)) {
      oldToFree[i] = freeList.length;
      freeList.push(i);
    }
  }
  const freeOldIdx = Int32Array.from(freeList);

  onProgress?.(
    60,
    `Solving 3D Shift-Invert Eigenproblem (${freeOldIdx.length} free DOFs, 6 modes)...`,
    `3B Kaydırmalı-Ters Özdeğer Analizi (${freeOldIdx.length} DOF, 6 mod)...`
  );

  const Kff = extractFreeSub3D(K, freeOldIdx, oldToFree);
  const Mff = extractFreeSub3D(M!, freeOldIdx, oldToFree);

  const eig = solveGeneralizedEigenSPD(Kff, Mff, 6);
  const nNodes = mesh.numNodes;
  const modes: Modal3DEigenmode[] = [];

  for (let mIdx = 0; mIdx < eig.eigenvalues.length; mIdx++) {
    const lam = Math.max(0, eig.eigenvalues[mIdx]);
    const omega = Math.sqrt(lam);
    const freqHz = omega / (2 * Math.PI);
    const vf = eig.eigenvectors[mIdx];

    const ux = new Float64Array(nNodes);
    const uy = new Float64Array(nNodes);
    const uz = new Float64Array(nNodes);
    const umag = new Float64Array(nNodes);
    let maxM = 0;

    for (let i = 0; i < nNodes; i++) {
      const fx = oldToFree[i * 3];
      const fy = oldToFree[i * 3 + 1];
      const fz = oldToFree[i * 3 + 2];
      ux[i] = fx >= 0 ? vf[fx] : 0;
      uy[i] = fy >= 0 ? vf[fy] : 0;
      uz[i] = fz >= 0 ? vf[fz] : 0;
      umag[i] = Math.hypot(ux[i], uy[i], uz[i]);
      if (umag[i] > maxM) maxM = umag[i];
    }
    const invM = maxM > 1e-30 ? 1 / maxM : 1;
    for (let i = 0; i < nNodes; i++) {
      ux[i] *= invM;
      uy[i] *= invM;
      uz[i] *= invM;
      umag[i] *= invM;
    }

    const tag = classify3DMode(mesh, ux, uy, uz);
    modes.push({
      modeIndex: mIdx + 1,
      frequencyHz: freqHz,
      omega,
      motionTagEn: tag.en,
      motionTagTr: tag.tr,
      ux,
      uy,
      uz,
      umag,
    });
  }

  const spanM = Math.max(
    mesh.bboxMaxM[0] - mesh.bboxMinM[0],
    mesh.bboxMaxM[1] - mesh.bboxMinM[1],
    mesh.bboxMaxM[2] - mesh.bboxMinM[2],
    1e-9
  );
  const autoDeformScale = 0.16 * spanM;

  const fmtHz = (f: number) =>
    f >= 1e6
      ? { v: (f / 1e6).toFixed(3), u: 'MHz' }
      : f >= 1e3
        ? { v: (f / 1e3).toFixed(2), u: 'kHz' }
        : { v: f.toFixed(1), u: 'Hz' };

  const f1 = modes[0]?.frequencyHz ?? 0;
  const f2 = modes[1]?.frequencyHz ?? 0;
  const f3 = modes[2]?.frequencyHz ?? 0;
  const f1F = fmtHz(f1);
  const f2F = fmtHz(f2);
  const f3F = fmtHz(f3);

  const metrics: EngineeringMetric[] = [
    {
      labelEn: 'Mode 1 Fundamental f₁',
      labelTr: '1. Temel Mod f₁',
      value: f1F.v,
      unit: f1F.u,
      accent: 'sky',
      subtext: modes[0]?.motionTagEn,
    },
    {
      labelEn: 'Mode 2 Frequency f₂',
      labelTr: '2. Mod Frekansı f₂',
      value: f2F.v,
      unit: f2F.u,
      accent: 'emerald',
      subtext: modes[1]?.motionTagEn,
    },
    {
      labelEn: 'Mode 3 Frequency f₃',
      labelTr: '3. Mod Frekansı f₃',
      value: f3F.v,
      unit: f3F.u,
      accent: 'violet',
      subtext: modes[2]?.motionTagEn,
    },
    {
      labelEn: 'Separation f₂ / f₁',
      labelTr: 'Mod Ayrımı f₂ / f₁',
      value: f1 > 1e-6 ? (f2 / f1).toFixed(2) : '—',
      unit: '×',
      accent: 'amber',
    },
  ];

  return {
    physics: 'modal3d',
    dofs: freeOldIdx.length,
    solveTimeMs: performance.now() - t0,
    solverUsed: `3D H8-IM · ${eig.solverUsed}`,
    converged: modes.length > 0,
    scalars: {
      mode_disp_3d: modes[0]?.umag ?? new Float64Array(nNodes),
    },
    ux: modes[0]?.ux,
    uy: modes[0]?.uy,
    uz: modes[0]?.uz,
    autoDeformScale,
    modes,
    metrics,
    primaryMetricValue: f1,
    primaryMetricLabel: 'Mode 1 f₁',
    primaryMetricUnit: 'Hz',
  };
}

// ============================================================================
// 3. 3D STEADY-STATE HEAT TRANSFER + 3D SURFACE ROBIN CONVECTION
// ============================================================================
function solveThermal3D(
  scene: Fem3DScene,
  mesh: Fem3DMesh,
  onProgress?: ProgressCallback
): Fem3DSolution {
  const t0 = performance.now();
  const nNodes = mesh.numNodes;
  const K = new SymmetricSparseMatrix(nNodes);
  const rhs = new Float64Array(nNodes);
  const keCache = new Map<string, Float64Array>();

  // Measure volume per solid region so heatPowerW distributes with exact Watt conservation
  const boxById = new Map(scene.boxes.map((b) => [b.id, b]));
  const regVol = new Map<string, number>();
  for (let h = 0; h < mesh.numHexes; h++) {
    const base = h * 8;
    const dx = Math.abs(mesh.x[mesh.hexNodes[base + 1]] - mesh.x[mesh.hexNodes[base]]);
    const dy = Math.abs(mesh.y[mesh.hexNodes[base + 3]] - mesh.y[mesh.hexNodes[base]]);
    const dz = Math.abs(mesh.z[mesh.hexNodes[base + 4]] - mesh.z[mesh.hexNodes[base]]);
    const rid = mesh.hexRegionId[h];
    if (rid) regVol.set(rid, (regVol.get(rid) ?? 0) + dx * dy * dz);
  }

  onProgress?.(
    45,
    `Assembling 3D Thermal stiffness & convection (${mesh.numHexes} hexes)...`,
    `3B Termal iletim ve konveksiyon matrisi kuruluyor (${mesh.numHexes} eleman)...`
  );

  let totalPowerW = 0;
  const nodesArr = new Int32Array(8);

  for (let h = 0; h < mesh.numHexes; h++) {
    const base = h * 8;
    for (let i = 0; i < 8; i++) nodesArr[i] = mesh.hexNodes[base + i];
    const dx = Math.abs(mesh.x[nodesArr[1]] - mesh.x[nodesArr[0]]);
    const dy = Math.abs(mesh.y[nodesArr[3]] - mesh.y[nodesArr[0]]);
    const dz = Math.abs(mesh.z[nodesArr[4]] - mesh.z[nodesArr[0]]);
    const vol = dx * dy * dz;

    const matId = mesh.hexMaterial[h];
    const kCond = MATERIALS[matId].thermalK;
    const key = `${matId}_${dx.toExponential(4)}_${dy.toExponential(4)}_${dz.toExponential(4)}`;
    let ke = keCache.get(key);
    if (!ke) {
      ke = buildHex8ScalarStiffness(kCond, dx, dy, dz);
      keCache.set(key, ke);
    }
    K.addElementMatrix(nodesArr, ke, 8);

    const rid = mesh.hexRegionId[h];
    const box = rid ? boxById.get(rid) : undefined;
    if (box && box.heatPowerW) {
      const qVol = box.heatPowerW / Math.max(regVol.get(box.id) ?? 1e-18, 1e-18);
      const qShare = (qVol * vol) / 8;
      totalPowerW += qVol * vol;
      for (let i = 0; i < 8; i++) rhs[nodesArr[i]] += qShare;
    }
  }

  // Exact 3D exterior quad Robin convection + heat flux
  const invUnit = 1 / mesh.unitScale;
  const bMin: [number, number, number] = [
    mesh.bboxMinM[0] * invUnit,
    mesh.bboxMinM[1] * invUnit,
    mesh.bboxMinM[2] * invUnit,
  ];
  const bMax: [number, number, number] = [
    mesh.bboxMaxM[0] * invUnit,
    mesh.bboxMaxM[1] * invUnit,
    mesh.bboxMaxM[2] * invUnit,
  ];
  const maxSpan = Math.max(bMax[0] - bMin[0], bMax[1] - bMin[1], bMax[2] - bMin[2], 1e-6);
  const tol = maxSpan * 1.5e-3;

  const qMass = [
    [4, 2, 1, 2],
    [2, 4, 2, 1],
    [1, 2, 4, 2],
    [2, 1, 2, 4],
  ];

  for (const q of mesh.surfaceQuads) {
    const qNodes = [q.n0, q.n1, q.n2, q.n3];
    const cz = 0.25 * (mesh.z[q.n0] + mesh.z[q.n1] + mesh.z[q.n2] + mesh.z[q.n3]) * invUnit;
    const onInsulatedBot = scene.insulateBottomZ && cz <= bMin[2] + tol && q.nz < -0.5;

    if (scene.ambientConvectionH > 0 && !onInsulatedBot) {
      const c = (scene.ambientConvectionH * q.areaM2) / 36;
      const rf = (scene.ambientConvectionH * scene.ambientTempC * q.areaM2) / 4;
      for (let a = 0; a < 4; a++) {
        rhs[qNodes[a]] += rf;
        for (let b = 0; b < 4; b++) {
          K.add(qNodes[a], qNodes[b], c * qMass[a][b]);
        }
      }
    }

    // Optional explicit surface heat_flux BCs (e.g. on imported STL bottom face!)
    const cx = 0.25 * (mesh.x[q.n0] + mesh.x[q.n1] + mesh.x[q.n2] + mesh.x[q.n3]) * invUnit;
    const cy = 0.25 * (mesh.y[q.n0] + mesh.y[q.n1] + mesh.y[q.n2] + mesh.y[q.n3]) * invUnit;
    for (const bc of scene.bcs) {
      if (bc.kind === 'heat_flux' && bc.heatFluxWPerM2 && matchNodeToBC3D(bc, cx, cy, cz, bMin, bMax, tol)) {
        const qIn = bc.heatFluxWPerM2 * q.areaM2;
        totalPowerW += qIn;
        for (const ni of qNodes) rhs[ni] += qIn * 0.25;
      }
    }
  }

  // Fixed temperature BCs
  const fixed = new Map<number, number>();
  for (const bc of scene.bcs) {
    if (bc.kind === 'fixed_temp' && bc.tempC !== undefined) {
      for (let i = 0; i < nNodes; i++) {
        if (
          matchNodeToBC3D(
            bc,
            mesh.x[i] * invUnit,
            mesh.y[i] * invUnit,
            mesh.z[i] * invUnit,
            bMin,
            bMax,
            tol
          )
        ) {
          fixed.set(i, bc.tempC);
        }
      }
    }
  }

  onProgress?.(68, `Solving ${nNodes} 3D thermal DOFs...`, `${nNodes} adet 3B termal düğüm çözülüyor...`);
  K.applyDirichletSymmetric(fixed, rhs);
  const res = solveLinearSPD(K.toCSR(), rhs);
  const T = res.x;

  let tMax = -Infinity;
  let tMin = Infinity;
  for (let i = 0; i < nNodes; i++) {
    if (T[i] > tMax) tMax = T[i];
    if (T[i] < tMin) tMin = T[i];
  }
  const rTheta = totalPowerW > 1e-6 ? (tMax - scene.ambientTempC) / totalPowerW : 0;

  const metrics: EngineeringMetric[] = [
    {
      labelEn: 'Peak Temperature T_max',
      labelTr: 'Tepe Sıcaklık T_max',
      value: tMax.toFixed(2),
      unit: '°C',
      accent: 'rose',
    },
    {
      labelEn: 'Min Surface Temp T_min',
      labelTr: 'En Düşük Sıcaklık T_min',
      value: tMin.toFixed(2),
      unit: '°C',
      accent: 'sky',
    },
    {
      labelEn: '3D Thermal Resistance R_θ',
      labelTr: '3B Termal Direnç R_θ',
      value: rTheta > 0 ? rTheta.toFixed(2) : '—',
      unit: '°C/W',
      accent: 'emerald',
      subtext: `P_in = ${totalPowerW.toFixed(1)} W`,
    },
    {
      labelEn: 'Temperature Span ΔT',
      labelTr: 'Sıcaklık Farkı ΔT',
      value: (tMax - tMin).toFixed(2),
      unit: '°C',
      accent: 'amber',
    },
  ];

  return {
    physics: 'thermal3d',
    dofs: nNodes,
    solveTimeMs: performance.now() - t0,
    solverUsed: `3D Hex8 · ${res.solverUsed}`,
    converged: res.converged,
    scalars: {
      temperature_3d: T,
    },
    metrics,
    primaryMetricValue: tMax,
    primaryMetricLabel: 'T_max',
    primaryMetricUnit: '°C',
  };
}

export function solveFem3D(
  scene: Fem3DScene,
  mesh: Fem3DMesh,
  onProgress?: ProgressCallback
): Fem3DSolution {
  switch (scene.physics) {
    case 'structural3d':
      return solveStructural3D(scene, mesh, onProgress);
    case 'modal3d':
      return solveModal3D(scene, mesh, onProgress);
    case 'thermal3d':
      return solveThermal3D(scene, mesh, onProgress);
  }
}

export function getScalar3DArray(
  sol: Fem3DSolution,
  field: Field3DKey,
  activeModeIdx = 0
): Float64Array | null {
  if (field === 'mode_disp_3d' && sol.modes && sol.modes.length > 0) {
    return sol.modes[Math.max(0, Math.min(sol.modes.length - 1, activeModeIdx))].umag;
  }
  return sol.scalars[field] ?? Object.values(sol.scalars)[0] ?? null;
}

export const FIELD_3D_META: Record<
  Field3DKey,
  { nameEn: string; nameTr: string; unit: string }
> = {
  von_mises_3d: { nameEn: '3D Von Mises Stress σ_vm', nameTr: '3B Von Mises Gerilmesi σ_vm', unit: 'MPa' },
  disp_mag_3d: { nameEn: '3D Displacement |u|', nameTr: '3B Yer Değiştirme |u|', unit: '' },
  disp_z_3d: { nameEn: 'Out-of-Plane Deflection u_z', nameTr: 'Düzlem Dışı Sapma u_z', unit: '' },
  mode_disp_3d: { nameEn: '3D Mode Shape |φ|', nameTr: '3B Titreşim Modu |φ|', unit: 'norm' },
  temperature_3d: { nameEn: '3D Temperature T', nameTr: '3B Sıcaklık T', unit: '°C' },
};

/** Exports true 3D Hexahedral Unstructured Grid (.vtk, VTK_HEXAHEDRON cell type 12) for ParaView! */
export function buildVtk3DExport(
  title: string,
  mesh: Fem3DMesh,
  sol: Fem3DSolution,
  activeModeIdx = 0
): string {
  const lines: string[] = [
    '# vtk DataFile Version 3.0',
    `EEENHUB FEM Studio 3D - ${title.replace(/\s+/g, ' ').slice(0, 120)}`,
    'ASCII',
    'DATASET UNSTRUCTURED_GRID',
    `POINTS ${mesh.numNodes} double`,
  ];

  for (let i = 0; i < mesh.numNodes; i++) {
    lines.push(`${mesh.x[i].toExponential(6)} ${mesh.y[i].toExponential(6)} ${mesh.z[i].toExponential(6)}`);
  }

  lines.push(`CELLS ${mesh.numHexes} ${mesh.numHexes * 9}`);
  for (let h = 0; h < mesh.numHexes; h++) {
    const b = h * 8;
    lines.push(
      `8 ${mesh.hexNodes[b]} ${mesh.hexNodes[b + 1]} ${mesh.hexNodes[b + 2]} ${mesh.hexNodes[b + 3]} ${mesh.hexNodes[b + 4]} ${mesh.hexNodes[b + 5]} ${mesh.hexNodes[b + 6]} ${mesh.hexNodes[b + 7]}`
    );
  }

  lines.push(`CELL_TYPES ${mesh.numHexes}`);
  for (let h = 0; h < mesh.numHexes; h++) lines.push('12'); // VTK_HEXAHEDRON

  lines.push(`POINT_DATA ${mesh.numNodes}`);
  for (const key of Object.keys(sol.scalars) as Field3DKey[]) {
    const arr = getScalar3DArray(sol, key, activeModeIdx);
    if (!arr) continue;
    lines.push(`SCALARS ${key} double 1`, 'LOOKUP_TABLE default');
    for (let i = 0; i < mesh.numNodes; i++) lines.push(arr[i].toExponential(6));
  }

  const ux = sol.physics === 'modal3d' ? sol.modes?.[activeModeIdx]?.ux : sol.ux;
  const uy = sol.physics === 'modal3d' ? sol.modes?.[activeModeIdx]?.uy : sol.uy;
  const uz = sol.physics === 'modal3d' ? sol.modes?.[activeModeIdx]?.uz : sol.uz;
  if (ux && uy && uz) {
    lines.push('VECTORS displacement_3d double');
    for (let i = 0; i < mesh.numNodes; i++) {
      lines.push(`${ux[i].toExponential(6)} ${uy[i].toExponential(6)} ${uz[i].toExponential(6)}`);
    }
  }

  return lines.join('\n') + '\n';
}
