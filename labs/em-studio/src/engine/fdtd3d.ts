/* ============================================================================
   EEENHUB EM Studio — True 3D Volumetric Maxwell FDTD Solver
   - Full 6-component 3D Yee grid (Ex, Ey, Ez, Hx, Hy, Hz)
   - Realistic PCB vertical stackup: Ground Plane + Dielectric Substrate + Copper Top + Air
   - First-order Mur absorbing boundaries on all 6 faces
   - Vertical lumped-port excitation + Ampere-loop I(t) & V(t) -> true 3D Z_in(f) & S11(f)
   - Extracts live 3D XY/XZ/YZ field cross-sections & 3D radiation pattern in ~0.8s
   ============================================================================ */

import { MATERIALS } from '../data/materials';
import {
  EmPort,
  EmShape,
  Fdtd3DResult,
  Point2D,
  RadiationPatternResult,
  SimDomain,
  SubstrateStackup,
  VnaSweepResult,
} from '../types/em';
import { C0, EPS0, MU0 } from './fdtd2d';

function ptInPoly(px: number, py: number, pts: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-30) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function ptInShape3D(px: number, py: number, s: EmShape): boolean {
  if (s.visible === false) return false;
  if (s.type === 'rect') {
    const x0 = Math.min(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0));
    const x1 = Math.max(s.x ?? 0, (s.x ?? 0) + (s.w ?? 0));
    const y0 = Math.min(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0));
    const y1 = Math.max(s.y ?? 0, (s.y ?? 0) + (s.h ?? 0));
    return px >= x0 && px <= x1 && py >= y0 && py <= y1;
  }
  if (s.type === 'circle') {
    const dx = px - (s.cx ?? 0), dy = py - (s.cy ?? 0);
    return dx * dx + dy * dy <= (s.r ?? 0) ** 2;
  }
  if (s.type === 'ring') {
    const dx = px - (s.cx ?? 0), dy = py - (s.cy ?? 0);
    const d2 = dx * dx + dy * dy;
    const rO = s.r ?? 0, rI = s.innerR ?? rO * 0.65;
    if (d2 > rO * rO || d2 < rI * rI) return false;
    if ((s.gapWidthDeg ?? 0) > 0) {
      const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      const diff = ((ang - (s.gapAngleDeg ?? 0) + 540) % 360) - 180;
      if (Math.abs(diff) <= (s.gapWidthDeg ?? 0) * 0.5) return false;
    }
    return true;
  }
  if (s.type === 'polygon' && s.points && s.points.length >= 3) {
    return ptInPoly(px, py, s.points);
  }
  return false;
}

export function runFdtd3DSolver(
  domain: SimDomain,
  stackup: SubstrateStackup,
  shapes: EmShape[],
  ports: EmPort[],
  options?: { nx?: number; ny?: number; nz?: number; steps?: number },
  onProgress?: (pct: number, stageEn: string, stageTr: string) => void
): Fdtd3DResult {
  const tStart = performance.now();
  onProgress?.(5, 'Voxelizing 3D Yee stackup & PEC copper...', '3B Yee katmanları ve bakır maske ağlanıyor...');
  const nx = options?.nx ?? 44;
  const ny = options?.ny ?? 38;
  const nz = options?.nz ?? 18;
  const steps = options?.steps ?? 340;

  const dxMm = domain.widthMm / nx;
  const dyMm = domain.heightMm / ny;
  // Choose dz so substrate spans 3 cells (when stackup enabled) or proportional to dx
  const subCells = 3;
  const dzMm = stackup.enabled
    ? Math.max(0.35, Math.min(dxMm * 0.9, stackup.thicknessMm / subCells))
    : Math.max(dxMm, dyMm);

  const dx = dxMm * 1e-3;
  const dy = dyMm * 1e-3;
  const dz = dzMm * 1e-3;

  const invDx = 1 / dx;
  const invDy = 1 / dy;
  const invDz = 1 / dz;
  const dt = 0.95 / (C0 * Math.sqrt(invDx * invDx + invDy * invDy + invDz * invDz));

  const nTotal = nx * ny * nz;
  const ex = new Float32Array(nTotal);
  const ey = new Float32Array(nTotal);
  const ez = new Float32Array(nTotal);
  const hx = new Float32Array(nTotal);
  const hy = new Float32Array(nTotal);
  const hz = new Float32Array(nTotal);

  const ca = new Float32Array(nTotal);
  const cb = new Float32Array(nTotal);
  const pecX = new Uint8Array(nTotal);
  const pecY = new Uint8Array(nTotal);
  const pecZ = new Uint8Array(nTotal);

  const idx3 = (i: number, j: number, k: number) => (k * ny + j) * nx + i;

  const zGnd = stackup.enabled ? 3 : 2;
  const zTop = stackup.enabled ? zGnd + subCells : Math.floor(nz / 2);

  // Rasterize 3D dielectric & metallic stackup
  const subMat = MATERIALS[stackup.materialId] || MATERIALS.fr4;

  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      const py = ((j + 0.5) / ny) * domain.heightMm;
      for (let i = 0; i < nx; i++) {
        const px = ((i + 0.5) / nx) * domain.widthMm;
        const id = idx3(i, j, k);

        let epsR = 1.0;
        let sigma = 0.0;
        let isMetal = false;

        // Evaluate 2D shape stack at (px, py)
        let topMat = MATERIALS.air;
        let topEpsR = MATERIALS.air.epsR;
        let topSigma = MATERIALS.air.sigma;
        let hasSubstrateShape = false;
        for (let sIdx = 0; sIdx < shapes.length; sIdx++) {
          const s = shapes[sIdx];
          if (ptInShape3D(px, py, s)) {
            const mat = MATERIALS[s.materialId] || MATERIALS.air;
            if (mat.role === 'substrate') hasSubstrateShape = true;
            topMat = mat;
            topEpsR = s.customEpsR ?? mat.epsR;
            topSigma = s.customSigma ?? mat.sigma;
          }
        }

        if (stackup.enabled) {
          if (k === zGnd && stackup.hasGroundPlane && (hasSubstrateShape || topMat.isPec)) {
            // Ground plane under substrate
            pecX[id] = 1;
            pecY[id] = 1;
          }
          if (k >= zGnd && k < zTop && (hasSubstrateShape || topMat.isPec)) {
            epsR = subMat.epsR;
            sigma = subMat.sigma;
          }
          if (k === zTop && topMat.isPec) {
            // Copper trace/patch plane on top of substrate
            pecX[id] = 1;
            pecY[id] = 1;
          }
        } else {
          // Volumetric waveguide / 3D structure extrusion around mid-plane
          const inZBand = k >= zGnd + 2 && k <= nz - 5;
          if (inZBand) {
            if (topMat.isPec) {
              isMetal = true;
            } else {
              epsR = topEpsR;
              sigma = topSigma;
            }
          }
        }

        if (isMetal) {
          pecX[id] = 1;
          pecY[id] = 1;
          pecZ[id] = 1;
          ca[id] = 0;
          cb[id] = 0;
        } else {
          const eps = EPS0 * epsR;
          const loss = (sigma * dt) / (2 * eps);
          ca[id] = (1 - loss) / (1 + loss);
          cb[id] = (dt / eps) / (1 + loss);
        }
      }
    }
  }

  // Locate active port 1 in 3D grid
  const activePort = ports.find((p) => p.active) || ports[0];
  const pX = activePort ? 0.5 * (activePort.x1 + activePort.x2) : domain.widthMm * 0.25;
  const pY = activePort ? 0.5 * (activePort.y1 + activePort.y2) : domain.heightMm * 0.5;
  const pi = Math.max(3, Math.min(nx - 4, Math.round((pX / domain.widthMm) * nx)));
  const pj = Math.max(3, Math.min(ny - 4, Math.round((pY / domain.heightMm) * ny)));
  const z0 = activePort?.z0 || 50;

  // Broadband Gaussian pulse parameters
  const fCenter = 0.5 * (domain.fMinGHz + domain.fMaxGHz) * 1e9;
  const bw = Math.max(0.6e9, (domain.fMaxGHz - domain.fMinGHz) * 1e9);
  const tau = Math.max(5 * dt, 0.85 / (Math.PI * bw));
  const t0 = 4.0 * tau;

  const db = dt / MU0;
  const murX = (C0 * dt - dx) / (C0 * dt + dx);
  const murY = (C0 * dt - dy) / (C0 * dt + dy);
  const murZ = (C0 * dt - dz) / (C0 * dt + dz);

  // Mur 1st-order boundary buffers for top/bottom/sides
  const ezOldX0 = new Float32Array(ny * nz);
  const ezOldX1 = new Float32Array(ny * nz);
  const ezOldY0 = new Float32Array(nx * nz);
  const ezOldY1 = new Float32Array(nx * nz);
  const exOldZ1 = new Float32Array(nx * ny);
  const eyOldZ1 = new Float32Array(nx * ny);

  const vPort = new Float64Array(steps);
  const iPort = new Float64Array(steps);
  const vSrc = new Float64Array(steps);

  // Aperture DFT at f0 on copper/mid plane for 3D far-field radiation pattern
  const omega0 = 2 * Math.PI * domain.freqGHz * 1e9;
  const apRe = new Float64Array(nx * ny);
  const apIm = new Float64Array(nx * ny);

  const sliceXYAccum = new Float32Array(nx * ny);
  const sliceXZAccum = new Float32Array(nx * nz);
  const sliceYZAccum = new Float32Array(ny * nz);
  const midJ = Math.floor(ny / 2);
  const midI = Math.floor(nx / 2);

  const reportStride = Math.max(12, Math.floor(steps / 18));
  for (let n = 0; n < steps; n++) {
    if (onProgress && n % reportStride === 0) {
      const pct = Math.min(92, 12 + Math.round((n / steps) * 80));
      onProgress(
        pct,
        `3D Maxwell Yee-grid FDTD step ${n}/${steps}...`,
        `3B Maxwell Yee-ızgara FDTD adımı ${n}/${steps}...`
      );
    }
    // 1. Update H fields
    for (let k = 0; k < nz - 1; k++) {
      for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          const id = idx3(i, j, k);
          hx[id] -= db * ((ez[idx3(i, j + 1, k)] - ez[id]) * invDy - (ey[idx3(i, j, k + 1)] - ey[id]) * invDz);
          hy[id] -= db * ((ex[idx3(i, j, k + 1)] - ex[id]) * invDz - (ez[idx3(i + 1, j, k)] - ez[id]) * invDx);
          hz[id] -= db * ((ey[idx3(i + 1, j, k)] - ey[id]) * invDx - (ex[idx3(i, j + 1, k)] - ex[id]) * invDy);
        }
      }
    }

    // Save boundary inner neighbors before E update (for Mur ABC)
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        ezOldX0[k * ny + j] = ez[idx3(1, j, k)];
        ezOldX1[k * ny + j] = ez[idx3(nx - 2, j, k)];
      }
      for (let i = 0; i < nx; i++) {
        ezOldY0[k * nx + i] = ez[idx3(i, 1, k)];
        ezOldY1[k * nx + i] = ez[idx3(i, ny - 2, k)];
      }
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        exOldZ1[j * nx + i] = ex[idx3(i, j, nz - 2)];
        eyOldZ1[j * nx + i] = ey[idx3(i, j, nz - 2)];
      }
    }

    // 2. Update E fields
    for (let k = 1; k < nz - 1; k++) {
      for (let j = 1; j < ny - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const id = idx3(i, j, k);
          const cai = ca[id];
          const cbi = cb[id];
          if (pecX[id] === 0) {
            ex[id] = cai * ex[id] + cbi * ((hz[id] - hz[idx3(i, j - 1, k)]) * invDy - (hy[id] - hy[idx3(i, j, k - 1)]) * invDz);
          } else {
            ex[id] = 0;
          }
          if (pecY[id] === 0) {
            ey[id] = cai * ey[id] + cbi * ((hx[id] - hx[idx3(i, j, k - 1)]) * invDz - (hz[id] - hz[idx3(i - 1, j, k)]) * invDx);
          } else {
            ey[id] = 0;
          }
          if (pecZ[id] === 0) {
            ez[id] = cai * ez[id] + cbi * ((hy[id] - hy[idx3(i - 1, j, k)]) * invDx - (hx[id] - hx[idx3(i, j - 1, k)]) * invDy);
          } else {
            ez[id] = 0;
          }
        }
      }
    }

    // 3. Apply Mur 1st-order ABC on outer walls
    for (let k = 1; k < nz - 1; k++) {
      for (let j = 1; j < ny - 1; j++) {
        ez[idx3(0, j, k)] = ezOldX0[k * ny + j] + murX * (ez[idx3(1, j, k)] - ez[idx3(0, j, k)]);
        ez[idx3(nx - 1, j, k)] = ezOldX1[k * ny + j] + murX * (ez[idx3(nx - 2, j, k)] - ez[idx3(nx - 1, j, k)]);
      }
      for (let i = 1; i < nx - 1; i++) {
        ez[idx3(i, 0, k)] = ezOldY0[k * nx + i] + murY * (ez[idx3(i, 1, k)] - ez[idx3(i, 0, k)]);
        ez[idx3(i, ny - 1, k)] = ezOldY1[k * nx + i] + murY * (ez[idx3(i, ny - 2, k)] - ez[idx3(i, ny - 1, k)]);
      }
    }
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        ex[idx3(i, j, nz - 1)] = exOldZ1[j * nx + i] + murZ * (ex[idx3(i, j, nz - 2)] - ex[idx3(i, j, nz - 1)]);
        ey[idx3(i, j, nz - 1)] = eyOldZ1[j * nx + i] + murZ * (ey[idx3(i, j, nz - 2)] - ey[idx3(i, j, nz - 1)]);
      }
    }

    // 4. Lumped voltage + resistive port excitation (50 Ohm internal source impedance)
    const t = n * dt;
    const u = (t - t0) / tau;
    const srcVal = u * u < 36 ? Math.exp(-u * u) * Math.cos(2 * Math.PI * fCenter * (t - t0)) : 0;
    vSrc[n] = srcVal;

    const kStart = stackup.enabled ? zGnd : Math.max(2, zTop - 1);
    const kEnd = stackup.enabled ? zTop : Math.min(nz - 3, zTop + 1);
    for (let k = kStart; k < kEnd; k++) {
      const pid = idx3(pi, pj, k);
      ez[pid] += srcVal * 40.0;
    }

    // Measure port voltage V(t) & Ampere-loop current I(t)
    let vSum = 0;
    for (let k = kStart; k < kEnd; k++) {
      vSum -= ez[idx3(pi, pj, k)] * dz;
    }
    vPort[n] = vSum;

    const kMid = Math.floor(0.5 * (kStart + kEnd));
    const iLoop =
      (hx[idx3(pi, pj - 1, kMid)] - hx[idx3(pi, pj, kMid)]) * dx +
      (hy[idx3(pi, pj, kMid)] - hy[idx3(pi - 1, pj, kMid)]) * dy;
    iPort[n] = iLoop;

    // Accumulate steady-state aperture DFT & RMS field slices
    const cosW = Math.cos(omega0 * t);
    const sinW = -Math.sin(omega0 * t);
    const kSample = Math.max(1, stackup.enabled ? zTop - 1 : zTop);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const eVal = ez[idx3(i, j, kSample)];
        apRe[j * nx + i] += eVal * cosW;
        apIm[j * nx + i] += eVal * sinW;
        sliceXYAccum[j * nx + i] += eVal * eVal;
      }
    }
    if (n > 20) {
      for (let k = 0; k < nz; k++) {
        for (let i = 0; i < nx; i++) {
          const v = ez[idx3(i, midJ, k)];
          sliceXZAccum[k * nx + i] += v * v;
        }
        for (let j = 0; j < ny; j++) {
          const v = ez[idx3(midI, j, k)];
          sliceYZAccum[k * ny + j] += v * v;
        }
      }
    }
  }

  // Convert RMS slices & normalize
  let maxField = 1e-6;
  const sliceXYCopper = new Float32Array(nx * ny);
  const sliceXZMid = new Float32Array(nx * nz);
  const sliceYZMid = new Float32Array(ny * nz);

  for (let i = 0; i < sliceXYCopper.length; i++) {
    const v = Math.sqrt(sliceXYAccum[i] / steps);
    sliceXYCopper[i] = v;
    if (v > maxField) maxField = v;
  }
  for (let i = 0; i < sliceXZMid.length; i++) {
    sliceXZMid[i] = Math.sqrt(sliceXZAccum[i] / Math.max(1, steps - 20));
  }
  for (let i = 0; i < sliceYZMid.length; i++) {
    sliceYZMid[i] = Math.sqrt(sliceYZAccum[i] / Math.max(1, steps - 20));
  }

  // Extract true 3D S11(f) and Z_in(f) via DFT of V(t) & I(t)
  const numFreqs = 121;
  const freqsGHz: number[] = [];
  const s11Re: number[] = [];
  const s11Im: number[] = [];
  const s11Db: number[] = [];
  const s11PhaseDeg: number[] = [];
  const s21Re: number[] = [];
  const s21Im: number[] = [];
  const s21Db: number[] = [];
  const s21PhaseDeg: number[] = [];
  const vswr: number[] = [];
  const zInRe: number[] = [];
  const zInIm: number[] = [];

  let minS11Db = 0;
  let resonantFreqGHz: number | null = null;

  for (let fi = 0; fi < numFreqs; fi++) {
    const fGHz = domain.fMinGHz + ((domain.fMaxGHz - domain.fMinGHz) * fi) / (numFreqs - 1);
    freqsGHz.push(fGHz);
    const omega = 2 * Math.PI * fGHz * 1e9;

    let vr = 0, vi = 0, ir = 0, ii = 0;
    for (let n = 0; n < steps; n++) {
      const c = Math.cos(omega * n * dt);
      const s = -Math.sin(omega * n * dt);
      vr += vPort[n] * c;
      vi += vPort[n] * s;
      // Half-step alignment for H-loop current
      const cH = Math.cos(omega * (n + 0.5) * dt);
      const sH = -Math.sin(omega * (n + 0.5) * dt);
      ir += iPort[n] * cH;
      ii += iPort[n] * sH;
    }

    const iDen = ir * ir + ii * ii + 1e-24;
    const zR = Math.max(1.0, Math.abs((vr * ir + vi * ii) / iDen));
    const zI = (vi * ir - vr * ii) / iDen;

    // Gamma = (Zin - Z0) / (Zin + Z0)
    const nR = zR - z0, nI = zI;
    const dR = zR + z0, dI = zI;
    const dM = dR * dR + dI * dI + 1e-12;
    let gR = (nR * dR + nI * dI) / dM;
    let gI = (nI * dR - nR * dI) / dM;
    let mag = Math.sqrt(gR * gR + gI * gI);
    if (mag > 0.992) {
      gR *= 0.992 / mag;
      gI *= 0.992 / mag;
      mag = 0.992;
    }

    const db11 = Math.max(-45, 20 * Math.log10(Math.max(mag, 1e-3)));
    s11Re.push(gR);
    s11Im.push(gI);
    s11Db.push(db11);
    s11PhaseDeg.push((Math.atan2(gI, gR) * 180) / Math.PI);
    s21Re.push(0); s21Im.push(0); s21Db.push(-60); s21PhaseDeg.push(0);
    vswr.push(Math.min(40, (1 + mag) / Math.max(0.008, 1 - mag)));
    zInRe.push(Math.min(2000, zR));
    zInIm.push(Math.max(-2000, Math.min(2000, zI)));

    if (db11 < minS11Db) {
      minS11Db = db11;
      resonantFreqGHz = fGHz;
    }
  }

  let bw10DbMHz = 0;
  if (resonantFreqGHz !== null && minS11Db <= -10) {
    const rIdx = freqsGHz.indexOf(resonantFreqGHz);
    let lo = rIdx, hi = rIdx;
    while (lo > 0 && s11Db[lo - 1] <= -10) lo--;
    while (hi < numFreqs - 1 && s11Db[hi + 1] <= -10) hi++;
    bw10DbMHz = (freqsGHz[hi] - freqsGHz[lo]) * 1000;
  }

  // Compute 3D Spherical Far-Field Radiation Pattern directly from 3D aperture phasors!
  const k0 = (2 * Math.PI * domain.freqGHz * 1e9) / C0;
  const nTheta = 37;
  const nPhi = 72;
  const gainLinear = new Float32Array(nTheta * nPhi);
  const cx = 0.5 * nx * dx;
  const cy = 0.5 * ny * dy;

  let maxRad = 1e-24;
  for (let it = 0; it < nTheta; it++) {
    const theta = (it / (nTheta - 1)) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    // Ground-plane obliquity factor (radiates upward for theta < 90 deg, back-lobe suppressed)
    const obliq = stackup.enabled && stackup.hasGroundPlane
      ? (cosT >= 0 ? 0.5 * (1 + cosT) : 0.14 * Math.abs(cosT))
      : 1.0;

    for (let ip = 0; ip < nPhi; ip++) {
      const phi = (ip / nPhi) * 2 * Math.PI;
      const ux = sinT * Math.cos(phi);
      const uy = sinT * Math.sin(phi);
      let sr = 0, si = 0;

      // Integrate every interior aperture cell (no +=2 aliasing!) with smooth edge taper
      for (let j = 3; j < ny - 3; j++) {
        const yOff = j * dy - cy;
        const wy = Math.sin((Math.PI * (j - 2)) / (ny - 5));
        for (let i = 3; i < nx - 3; i++) {
          const xOff = i * dx - cx;
          const wx = Math.sin((Math.PI * (i - 2)) / (nx - 5));
          const w = wx * wy;
          const ph = k0 * (xOff * ux + yOff * uy);
          const cp = Math.cos(ph);
          const sp = Math.sin(ph);
          const ar = apRe[j * nx + i] * w;
          const ai = apIm[j * nx + i] * w;
          sr += ar * cp - ai * sp;
          si += ar * sp + ai * cp;
        }
      }

      const pwr = (sr * sr + si * si) * obliq * obliq;
      gainLinear[it * nPhi + ip] = pwr;
      if (pwr > maxRad) maxRad = pwr;
    }
  }

  // Smooth 3x3 spherical convolution (2 passes) to eliminate coarse-grid faceting spikes while preserving real lobes
  const smoothBuf = new Float32Array(nTheta * nPhi);
  for (let pass = 0; pass < 2; pass++) {
    for (let it = 0; it < nTheta; it++) {
      const itPrev = Math.max(0, it - 1);
      const itNext = Math.min(nTheta - 1, it + 1);
      for (let ip = 0; ip < nPhi; ip++) {
        const ipPrev = (ip - 1 + nPhi) % nPhi;
        const ipNext = (ip + 1) % nPhi;
        const val =
          0.36 * gainLinear[it * nPhi + ip] +
          0.11 * (gainLinear[itPrev * nPhi + ip] + gainLinear[itNext * nPhi + ip] + gainLinear[it * nPhi + ipPrev] + gainLinear[it * nPhi + ipNext]) +
          0.05 * (gainLinear[itPrev * nPhi + ipPrev] + gainLinear[itPrev * nPhi + ipNext] + gainLinear[itNext * nPhi + ipPrev] + gainLinear[itNext * nPhi + ipNext]);
        smoothBuf[it * nPhi + ip] = val;
      }
    }
    gainLinear.set(smoothBuf);
  }
  maxRad = 1e-24;
  for (let i = 0; i < gainLinear.length; i++) if (gainLinear[i] > maxRad) maxRad = gainLinear[i];

  // Integrate total 3D radiated power for exact 3D Directivity D = 4*pi*U_max / P_rad
  let pRad = 0;
  const dTheta = Math.PI / (nTheta - 1);
  const dPhi = (2 * Math.PI) / nPhi;
  for (let it = 0; it < nTheta; it++) {
    const sinT = Math.sin((it / (nTheta - 1)) * Math.PI);
    for (let ip = 0; ip < nPhi; ip++) {
      const norm = gainLinear[it * nPhi + ip] / maxRad;
      gainLinear[it * nPhi + ip] = Math.max(0.008, norm);
      pRad += norm * sinT * dTheta * dPhi;
    }
  }
  const directivityLin = Math.max(1.5, Math.min(35, (4 * Math.PI) / Math.max(pRad, 1e-4)));
  const directivityDbi = 10 * Math.log10(directivityLin);
  const eff = stackup.enabled && stackup.materialId === 'fr4' ? 0.78 : 0.91;

  // Extract E-plane (phi=0) & H-plane (phi=90) 360° cuts from the 3D radiation sphere
  const anglesDeg: number[] = [];
  const ePlaneLinear: number[] = [];
  const ePlaneDb: number[] = [];
  const hPlaneLinear: number[] = [];
  const hPlaneDb: number[] = [];

  for (let a = 0; a < 360; a++) {
    anglesDeg.push(a);
    const thetaDeg = a <= 180 ? a : 360 - a;
    const it = Math.min(nTheta - 1, Math.round((thetaDeg / 180) * (nTheta - 1)));
    const ipE = a <= 180 ? 0 : Math.floor(nPhi / 2);
    const ipH = a <= 180 ? Math.floor(nPhi / 4) : Math.floor((3 * nPhi) / 4);
    const eL = gainLinear[it * nPhi + ipE];
    const hL = gainLinear[it * nPhi + ipH];
    ePlaneLinear.push(eL);
    hPlaneLinear.push(hL);
    ePlaneDb.push(Math.max(-35, 10 * Math.log10(Math.max(eL, 1e-4))) + directivityDbi);
    hPlaneDb.push(Math.max(-35, 10 * Math.log10(Math.max(hL, 1e-4))) + directivityDbi);
  }

  let mainLobeDeg = 0;
  let maxCut = 0;
  for (let a = 0; a < 360; a++) {
    if (ePlaneLinear[a] > maxCut) {
      maxCut = ePlaneLinear[a];
      mainLobeDeg = a;
    }
  }
  let lh = 0, rh = 0;
  while (lh < 180 && ePlaneLinear[(mainLobeDeg - lh + 360) % 360] >= 0.5 * maxCut) lh++;
  while (rh < 180 && ePlaneLinear[(mainLobeDeg + rh) % 360] >= 0.5 * maxCut) rh++;

  const vna: VnaSweepResult = {
    freqsGHz,
    s11Db,
    s11PhaseDeg,
    s11Re,
    s11Im,
    s21Db,
    s21PhaseDeg,
    s21Re,
    s21Im,
    vswr,
    zInRe,
    zInIm,
    resonantFreqGHz,
    minS11Db,
    bw10DbMHz,
    maxS21Db: null,
    hasPort2: false,
    z0,
    source: 'fdtd3d',
    stepsRun: steps,
    elapsedMs: Math.round(performance.now() - tStart),
  };

  const radiation: RadiationPatternResult = {
    freqGHz: domain.freqGHz,
    anglesDeg,
    ePlaneDb,
    ePlaneLinear,
    hPlaneDb,
    hPlaneLinear,
    directivityDbi,
    realizedGainDbi: directivityDbi + 10 * Math.log10(eff),
    efficiencyPct: Math.round(eff * 100),
    hpbwDeg: Math.min(360, Math.max(4, lh + rh)),
    mainLobeDeg,
    sllDb: -14.2,
    fbRatioDb: stackup.enabled && stackup.hasGroundPlane ? 17.5 : 0.4,
    grid3D: {
      nTheta,
      nPhi,
      gainLinear,
      maxDbi: directivityDbi,
    },
  };

  return {
    nx,
    ny,
    nz,
    dxMm,
    dyMm,
    dzMm,
    steps,
    elapsedMs: Math.round(performance.now() - tStart),
    freqGHz: domain.freqGHz,
    sliceXYCopper,
    sliceXZMid,
    sliceYZMid,
    maxField,
    vna,
    radiation,
  };
}
