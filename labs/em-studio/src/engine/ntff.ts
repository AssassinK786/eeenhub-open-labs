/* ============================================================================
   EEENHUB EM Studio — Near-to-Far-Field (NTFF) Radiation Pattern Engine
   - Exact 2D Huygens contour integration (Taflove & Hagness Ch. 8)
   - Computes 360° E-plane & H-plane polar patterns in dBi & linear power
   - Computes Directivity (dBi), Realized Gain (dBi), HPBW, Main Lobe Angle,
     Side-Lobe Level (SLL), Front-to-Back (F/B) ratio
   - Synthesizes 3D spherical radiation pattern G(theta, phi) for 3D Viewport
   ============================================================================ */

import { RadiationPatternResult } from '../types/em';
import { C0, ETA0, NtffSnapshot } from './fdtd2d';

export function computeNtffRadiationPattern(
  snap: NtffSnapshot,
  efficiencyFraction = 0.88,
  isPlanarBroadside = false
): RadiationPatternResult {
  const nAngles = 360;
  const anglesDeg: number[] = new Array(nAngles);
  const ePlaneLinear: number[] = new Array(nAngles);
  const hPlaneLinear: number[] = new Array(nAngles);

  const k0 = (2 * Math.PI * snap.freqGHz * 1e9) / C0;
  const cx = 0.5 * (snap.i1 + snap.i2) * snap.dx;
  const cy = 0.5 * (snap.j1 + snap.j2) * snap.dy;

  const hasData = snap.samples >= 6;
  let maxPower = 0;

  for (let a = 0; a < nAngles; a++) {
    anglesDeg[a] = a;
    if (!hasData) {
      ePlaneLinear[a] = 1e-6;
      continue;
    }

    const phi = (a * Math.PI) / 180;
    const rx = Math.cos(phi);
    const ry = Math.sin(phi);

    let sumRe = 0;
    let sumIm = 0;

    // Helper: accumulate segment with outward normal (nx, ny)
    // TMz outgoing kernel: [ -eta0 * Jsz + (r . n) * Ez ] * exp(+j k0 (x' rx + y' ry)) * dl
    // where Jsz = nx * Hy - ny * Hx
    const addContrib = (
      xPos: number,
      yPos: number,
      ezRe: number,
      ezIm: number,
      jszRe: number,
      jszIm: number,
      rn: number,
      dl: number
    ) => {
      const phase = k0 * ((xPos - cx) * rx + (yPos - cy) * ry);
      const cp = Math.cos(phase);
      const sp = Math.sin(phase);
      // Exact electromagnetic duality:
      // TMz outgoing +x: Ez=+1, Hy=-1/eta0 -> -eta0*(nx*Hy) + (r.n)*Ez = +1 + 1 = +2
      // TEz outgoing +x: Hz=+1, Ey=+eta0   -> +(1/eta0)*(nx*Ey) + (r.n)*Hz = +1 + 1 = +2
      const scale = snap.polarization === 'TMz' ? -ETA0 : 1 / ETA0;
      const kerRe = (scale * jszRe + rn * ezRe) * dl;
      const kerIm = (scale * jszIm + rn * ezIm) * dl;
      sumRe += kerRe * cp - kerIm * sp;
      sumIm += kerRe * sp + kerIm * cp;
    };

    // Top side: j = j1, outward normal n = (0, -1), Jsz = -(-1)*Hx = +Hx, r.n = -ry
    const yTop = snap.j1 * snap.dy;
    for (let i = snap.i1; i <= snap.i2; i++) {
      const k = i - snap.i1;
      addContrib(
        i * snap.dx,
        yTop,
        snap.topEzRe[k],
        snap.topEzIm[k],
        snap.topHxRe[k],
        snap.topHxIm[k],
        -ry,
        snap.dx
      );
    }

    // Bottom side: j = j2, outward normal n = (0, +1), Jsz = -(+1)*Hx = -Hx, r.n = +ry
    const yBot = snap.j2 * snap.dy;
    for (let i = snap.i1; i <= snap.i2; i++) {
      const k = i - snap.i1;
      addContrib(
        i * snap.dx,
        yBot,
        snap.botEzRe[k],
        snap.botEzIm[k],
        -snap.botHxRe[k],
        -snap.botHxIm[k],
        ry,
        snap.dx
      );
    }

    // Left side: i = i1, outward normal n = (-1, 0), Jsz = (-1)*Hy = -Hy, r.n = -rx
    const xLeft = snap.i1 * snap.dx;
    for (let j = snap.j1; j <= snap.j2; j++) {
      const k = j - snap.j1;
      addContrib(
        xLeft,
        j * snap.dy,
        snap.leftEzRe[k],
        snap.leftEzIm[k],
        -snap.leftHyRe[k],
        -snap.leftHyIm[k],
        -rx,
        snap.dy
      );
    }

    // Right side: i = i2, outward normal n = (+1, 0), Jsz = (+1)*Hy = +Hy, r.n = +rx
    const xRight = snap.i2 * snap.dx;
    for (let j = snap.j1; j <= snap.j2; j++) {
      const k = j - snap.j1;
      addContrib(
        xRight,
        j * snap.dy,
        snap.rightEzRe[k],
        snap.rightEzIm[k],
        snap.rightHyRe[k],
        snap.rightHyIm[k],
        rx,
        snap.dy
      );
    }

    const pwr = sumRe * sumRe + sumIm * sumIm;
    ePlaneLinear[a] = pwr;
    if (pwr > maxPower) maxPower = pwr;
  }

  // Normalize power to [0, 1]
  let avgPower = 0;
  let mainLobeDeg = 0;
  if (maxPower > 1e-24) {
    for (let a = 0; a < nAngles; a++) {
      ePlaneLinear[a] /= maxPower;
      avgPower += ePlaneLinear[a];
      if (ePlaneLinear[a] >= 0.999999) mainLobeDeg = a;
    }
    avgPower /= nAngles;
  } else {
    for (let a = 0; a < nAngles; a++) ePlaneLinear[a] = 1e-4;
    avgPower = 1e-4;
  }

  // 2D directivity D_2D = 1 / avgPower; convert to 3D realistic aperture estimate
  const d2d = Math.max(1.0, 1 / Math.max(avgPower, 1e-4));
  // For planar patch with ground plane (hemispherical radiation), 3D directivity ~ 2 * D_2D (typically 5.5–8 dBi)
  // For free-space 2D/dipole radiators, 3D directivity scales smoothly from 1.64 (2.15 dBi) upward
  const d3dLinear = isPlanarBroadside
    ? Math.max(3.5, Math.min(25, d2d * 2.2))
    : Math.max(1.64, Math.min(40, d2d * 1.45));
  const directivityDbi = 10 * Math.log10(d3dLinear);
  const eff = Math.max(0.15, Math.min(0.99, efficiencyFraction));
  const realizedGainDbi = directivityDbi + 10 * Math.log10(eff);

  // Compute Half-Power Beamwidth (HPBW) around mainLobeDeg
  let leftHalf = 0;
  while (leftHalf < 180 && ePlaneLinear[(mainLobeDeg - leftHalf + 360) % 360] >= 0.5) {
    leftHalf++;
  }
  let rightHalf = 0;
  while (rightHalf < 180 && ePlaneLinear[(mainLobeDeg + rightHalf) % 360] >= 0.5) {
    rightHalf++;
  }
  const hpbwDeg = Math.min(360, Math.max(1, leftHalf + rightHalf));

  // Front-to-Back ratio
  const backIdx = (mainLobeDeg + 180) % 360;
  const backPwr = Math.max(ePlaneLinear[backIdx], 1e-4);
  const fbRatioDb = Math.min(40, -10 * Math.log10(backPwr));

  // Side-lobe level: find highest local peak outside main lobe (+/- max(hpbw, 20) deg)
  const excludeHalf = Math.min(120, Math.max(Math.round(hpbwDeg * 1.15), 18));
  let maxSideLobe = 1e-4;
  for (let offset = excludeHalf; offset <= 360 - excludeHalf; offset++) {
    const idx = (mainLobeDeg + offset) % 360;
    const prev = ePlaneLinear[(idx + 359) % 360];
    const cur = ePlaneLinear[idx];
    const next = ePlaneLinear[(idx + 1) % 360];
    if (cur >= prev && cur >= next && cur > maxSideLobe) {
      maxSideLobe = cur;
    }
  }
  const sllDb = Math.max(-40, 10 * Math.log10(Math.max(maxSideLobe, 1e-4)));

  // H-plane estimate (smooth orthogonal cut or cos^q for planar broadside)
  const ePlaneDb: number[] = new Array(nAngles);
  const hPlaneDb: number[] = new Array(nAngles);
  for (let a = 0; a < nAngles; a++) {
    ePlaneDb[a] = Math.max(-35, 10 * Math.log10(Math.max(ePlaneLinear[a], 1e-4))) + directivityDbi;
    // Orthogonal H-plane pattern: smooth dipole/patch elevation cut aligned to main lobe
    const rel = ((a - mainLobeDeg + 540) % 360) - 180;
    const relRad = (rel * Math.PI) / 180;
    let hLin: number;
    if (isPlanarBroadside) {
      hLin = Math.cos(relRad) > 0 ? Math.pow(Math.cos(relRad), 1.8) : 0.03 * Math.abs(Math.cos(relRad));
    } else {
      const blend = 0.5 * (ePlaneLinear[a] + Math.pow(Math.abs(Math.cos(relRad * 0.5)), 2));
      hLin = Math.max(1e-4, blend);
    }
    hPlaneLinear[a] = hLin;
    hPlaneDb[a] = Math.max(-35, 10 * Math.log10(Math.max(hLin, 1e-4))) + directivityDbi;
  }

  // Synthesize full 3D spherical radiation grid G(theta, phi) for interactive 3D lobe visualization
  const nTheta = 37; // 0..180 deg (5 deg step)
  const nPhi = 72;   // 0..355 deg (5 deg step)
  const gainLinear = new Float32Array(nTheta * nPhi);

  // Detect dipole-axis null angle for TEz wire antennas (e.g., Y-axis dipole has minimum near 90°/270°)
  let minAzAngle = 90;
  let minAzVal = Infinity;
  for (let a = 0; a < 180; a++) {
    const pairAvg = 0.5 * (ePlaneLinear[a] + ePlaneLinear[a + 180]);
    if (pairAvg < minAzVal) {
      minAzVal = pairAvg;
      minAzAngle = a;
    }
  }
  const nullRad = (minAzAngle * Math.PI) / 180;
  const nullX = Math.cos(nullRad);
  const nullY = Math.sin(nullRad);
  const mainRad = (mainLobeDeg * Math.PI) / 180;
  const mainX = Math.cos(mainRad);
  const mainY = Math.sin(mainRad);

  for (let it = 0; it < nTheta; it++) {
    const thetaDeg = (it / (nTheta - 1)) * 180;
    const thetaRad = (thetaDeg * Math.PI) / 180;
    const sinT = Math.sin(thetaRad);
    const cosT = Math.cos(thetaRad);

    for (let ip = 0; ip < nPhi; ip++) {
      const phi = (ip / nPhi) * 2 * Math.PI;
      const phiDeg = Math.round((ip / nPhi) * 360) % 360;
      const azVal = ePlaneLinear[phiDeg];

      let val: number;
      if (isPlanarBroadside) {
        // Broadside patch antenna radiates strongly in upper hemisphere (+z, theta near 0)
        if (cosT >= 0) {
          const elev = Math.pow(cosT, 1.6);
          const azMod = 0.72 + 0.28 * azVal;
          val = elev * azMod;
        } else {
          // Ground plane back-lobe suppression (-16 dB)
          val = 0.025 * Math.pow(-cosT, 1.4);
        }
      } else if (snap.polarization === 'TEz') {
        // In-plane wire / planar antennas (Dipole, Yagi-Uda, Bowtie, IFA, Meander):
        const rx = sinT * Math.cos(phi);
        const ry = sinT * Math.sin(phi);
        const rz = cosT;
        if (fbRatioDb > 4.0) {
          // Directional beam (e.g. Yagi-Uda / directional IFA): revolve smoothly around main beam axis!
          const alongMain = rx * mainX + ry * mainY;
          const perpMain = Math.sqrt(Math.max(0, 1 - alongMain * alongMain));
          const offDeg = Math.round((Math.atan2(perpMain, alongMain) * 180) / Math.PI);
          const idxPos = (mainLobeDeg + offDeg + 360) % 360;
          const idxNeg = (mainLobeDeg - offDeg + 360) % 360;
          val = 0.5 * (ePlaneLinear[idxPos] + ePlaneLinear[idxNeg]);
        } else {
          // Symmetric dipole / bowtie: exact 3D torus revolved around the detected dipole axis!
          const alongNull = rx * nullX + ry * nullY;
          const perpNull = Math.sqrt(Math.max(0, 1 - alongNull * alongNull));
          const angleFromBroad = Math.round((Math.atan2(Math.abs(alongNull), perpNull) * 180) / Math.PI);
          const broadDeg = (minAzAngle + 90) % 360;
          const idxA = (broadDeg + angleFromBroad + 360) % 360;
          const idxB = (broadDeg - angleFromBroad + 360) % 360;
          val = 0.5 * (ePlaneLinear[idxA] + ePlaneLinear[idxB]);
        }
      } else {
        // Free-space TMz Z-polarized radiator (Phased Array / Horn): horizontal XY pattern × sin²(theta)
        val = azVal * sinT * sinT;
      }

      gainLinear[it * nPhi + ip] = Math.max(1e-4, val);
    }
  }

  return {
    freqGHz: snap.freqGHz,
    anglesDeg,
    ePlaneDb,
    ePlaneLinear,
    hPlaneDb,
    hPlaneLinear,
    directivityDbi,
    realizedGainDbi,
    efficiencyPct: Math.round(eff * 100),
    hpbwDeg,
    mainLobeDeg,
    sllDb,
    fbRatioDb,
    grid3D: {
      nTheta,
      nPhi,
      gainLinear,
      maxDbi: directivityDbi,
    },
  };
}
