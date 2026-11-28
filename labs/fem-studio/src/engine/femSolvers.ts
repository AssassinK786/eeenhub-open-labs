import { MATERIALS } from '../data/materials';
import {
  CadShape,
  ConvergencePoint,
  EdgeBC,
  ElementOrder,
  EngineeringMetric,
  FemMesh,
  FemScene,
  FemSolution,
  FieldDisplayKey,
  LineSamplePoint,
  MeshDensity,
  ModalEigenmode,
} from '../types/fem';
import { isPointInShape } from './geometry';
import { generateMesh, selectAdaptiveSeeds } from './mesher';
import {
  CSRMatrix,
  solveGeneralizedEigenSPD,
  solveLinearSPD,
  SymmetricSparseMatrix,
} from './sparseSolver';

const EPS0 = 8.8541878128e-12;
const MU0 = 4 * Math.PI * 1e-7;
const C0 = 299792458;

// 3-point Hammer-Gauss quadrature on reference triangle (exact for degree 2)
const GAUSS3: Array<[number, number, number, number]> = [
  [2 / 3, 1 / 6, 1 / 6, 1 / 3],
  [1 / 6, 2 / 3, 1 / 6, 1 / 3],
  [1 / 6, 1 / 6, 2 / 3, 1 / 3],
];

// 6-point Dunavant Gauss quadrature on reference triangle (exact for degree 4 — exact P2 mass)
const A1 = 0.816847572980459;
const B1 = 0.091576213509771;
const W1 = 0.109951743655322;
const A2 = 0.10810301816807;
const B2 = 0.445948490915965;
const W2 = 0.223381589678011;
const GAUSS6: Array<[number, number, number, number]> = [
  [A1, B1, B1, W1],
  [B1, A1, B1, W1],
  [B1, B1, A1, W1],
  [A2, B2, B2, W2],
  [B2, A2, B2, W2],
  [B2, B2, A2, W2],
];

interface TriGeom {
  nodes: number[];
  area: number;
  dLx: [number, number, number];
  dLy: [number, number, number];
}

function getTriGeom(mesh: FemMesh, t: number): TriGeom {
  const n0 = mesh.triCorners[t * 3];
  const n1 = mesh.triCorners[t * 3 + 1];
  const n2 = mesh.triCorners[t * 3 + 2];
  const x0 = mesh.x[n0];
  const y0 = mesh.y[n0];
  const x1 = mesh.x[n1];
  const y1 = mesh.y[n1];
  const x2 = mesh.x[n2];
  const y2 = mesh.y[n2];
  const twoA = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  const invTwoA = 1 / (Math.abs(twoA) > 1e-30 ? twoA : 1e-30);
  const area = Math.abs(twoA) * 0.5;

  const dLx: [number, number, number] = [
    (y1 - y2) * invTwoA,
    (y2 - y0) * invTwoA,
    (y0 - y1) * invTwoA,
  ];
  const dLy: [number, number, number] = [
    (x2 - x1) * invTwoA,
    (x0 - x2) * invTwoA,
    (x1 - x0) * invTwoA,
  ];

  const nodes =
    mesh.order === 'P2'
      ? [
          n0,
          n1,
          n2,
          mesh.triMidNodes[t * 3],
          mesh.triMidNodes[t * 3 + 1],
          mesh.triMidNodes[t * 3 + 2],
        ]
      : [n0, n1, n2];

  return { nodes, area, dLx, dLy };
}

/** Evaluates P1 (m=3) or P2 (m=6) shape functions and physical gradients at barycentric (L1, L2, L3) */
function evalShapeAtBary(
  order: ElementOrder,
  L1: number,
  L2: number,
  L3: number,
  dLx: [number, number, number],
  dLy: [number, number, number],
  N: Float64Array,
  dNx: Float64Array,
  dNy: Float64Array
): number {
  if (order === 'P1') {
    N[0] = L1;
    N[1] = L2;
    N[2] = L3;
    dNx[0] = dLx[0];
    dNx[1] = dLx[1];
    dNx[2] = dLx[2];
    dNy[0] = dLy[0];
    dNy[1] = dLy[1];
    dNy[2] = dLy[2];
    return 3;
  }
  N[0] = L1 * (2 * L1 - 1);
  N[1] = L2 * (2 * L2 - 1);
  N[2] = L3 * (2 * L3 - 1);
  N[3] = 4 * L1 * L2;
  N[4] = 4 * L2 * L3;
  N[5] = 4 * L3 * L1;

  const c0 = 4 * L1 - 1;
  const c1 = 4 * L2 - 1;
  const c2 = 4 * L3 - 1;
  dNx[0] = c0 * dLx[0];
  dNy[0] = c0 * dLy[0];
  dNx[1] = c1 * dLx[1];
  dNy[1] = c1 * dLy[1];
  dNx[2] = c2 * dLx[2];
  dNy[2] = c2 * dLy[2];

  dNx[3] = 4 * (L2 * dLx[0] + L1 * dLx[1]);
  dNy[3] = 4 * (L2 * dLy[0] + L1 * dLy[1]);
  dNx[4] = 4 * (L3 * dLx[1] + L2 * dLx[2]);
  dNy[4] = 4 * (L3 * dLy[1] + L2 * dLy[2]);
  dNx[5] = 4 * (L1 * dLx[2] + L3 * dLx[0]);
  dNy[5] = 4 * (L1 * dLy[2] + L3 * dLy[0]);
  return 6;
}

/** Assemble local scalar stiffness ∫ κ ∇Na·∇Nb dA, optional mass ∫ c Na Nb dA, and RHS ∫ f Na dA */
function assembleScalarElement(
  order: ElementOrder,
  geom: TriGeom,
  kappa: number,
  reactionC: number,
  rhsF: number,
  ke: Float64Array,
  fe: Float64Array
): number {
  const m = order === 'P2' ? 6 : 3;
  ke.fill(0, 0, m * m);
  fe.fill(0, 0, m);

  if (order === 'P1') {
    const { area, dLx, dLy } = geom;
    for (let a = 0; a < 3; a++) {
      fe[a] = (rhsF * area) / 3;
      for (let b = 0; b < 3; b++) {
        let v = kappa * area * (dLx[a] * dLx[b] + dLy[a] * dLy[b]);
        if (reactionC !== 0) {
          v += reactionC * (area / 12) * (a === b ? 2 : 1);
        }
        ke[a * 3 + b] = v;
      }
    }
    return 3;
  }

  const N = new Float64Array(6);
  const dNx = new Float64Array(6);
  const dNy = new Float64Array(6);
  const quad = reactionC !== 0 ? GAUSS6 : GAUSS3;

  for (let q = 0; q < quad.length; q++) {
    const [L1, L2, L3, wFrac] = quad[q];
    const w = wFrac * geom.area;
    evalShapeAtBary('P2', L1, L2, L3, geom.dLx, geom.dLy, N, dNx, dNy);
    for (let a = 0; a < 6; a++) {
      if (rhsF !== 0) fe[a] += w * rhsF * N[a];
      for (let b = 0; b < 6; b++) {
        let v = kappa * (dNx[a] * dNx[b] + dNy[a] * dNy[b]);
        if (reactionC !== 0) v += reactionC * N[a] * N[b];
        ke[a * 6 + b] += w * v;
      }
    }
  }
  return 6;
}

/** Add 1D Robin convection h(T - T_inf) or Neumann flux q_n on an exterior boundary edge */
function addScalarBoundaryEdge(
  K: SymmetricSparseMatrix,
  rhs: Float64Array,
  edge: FemMesh['boundaryEdges'][number],
  hConv: number,
  tInf: number,
  fluxIn: number
): void {
  const L = edge.lengthM;
  if (edge.mid === undefined) {
    // P1 edge
    const { n0, n1 } = edge;
    if (hConv > 0) {
      const c = (hConv * L) / 6;
      K.add(n0, n0, 2 * c);
      K.add(n0, n1, c);
      K.add(n1, n0, c);
      K.add(n1, n1, 2 * c);
      const r = (hConv * tInf * L) / 2;
      rhs[n0] += r;
      rhs[n1] += r;
    }
    if (fluxIn !== 0) {
      const f = (fluxIn * L) / 2;
      rhs[n0] += f;
      rhs[n1] += f;
    }
  } else {
    // P2 Simpson exact 3-node edge
    const nodes = [edge.n0, edge.mid, edge.n1];
    if (hConv > 0) {
      const c = (hConv * L) / 30;
      const mat = [
        [4, 2, -1],
        [2, 16, 2],
        [-1, 2, 4],
      ];
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
          K.add(nodes[a], nodes[b], c * mat[a][b]);
        }
      }
      const w = [1, 4, 1];
      const rf = (hConv * tInf * L) / 6;
      for (let a = 0; a < 3; a++) rhs[nodes[a]] += rf * w[a];
    }
    if (fluxIn !== 0) {
      const w = [1, 4, 1];
      const f = (fluxIn * L) / 6;
      for (let a = 0; a < 3; a++) rhs[nodes[a]] += f * w[a];
    }
  }
}

function getDomainBoxEdgeBC(
  scene: FemScene,
  mxDisp: number,
  myDisp: number,
  tol: number
): EdgeBC | null {
  if (mxDisp <= tol) return scene.domainBC.left;
  if (mxDisp >= scene.width - tol) return scene.domainBC.right;
  if (myDisp <= tol) return scene.domainBC.bottom;
  if (myDisp >= scene.height - tol) return scene.domainBC.top;
  return null;
}

function isNodeOnDomainBoxSide(
  scene: FemScene,
  xDisp: number,
  yDisp: number,
  side: 'left' | 'right' | 'top' | 'bottom',
  tol: number
): boolean {
  if (side === 'left') return xDisp <= tol;
  if (side === 'right') return xDisp >= scene.width - tol;
  if (side === 'bottom') return yDisp <= tol;
  return yDisp >= scene.height - tol;
}

/** Collects scalar Dirichlet BCs from domain box edges + shapes (solid via tri-ownership, bc_zone via containment) */
function collectScalarDirichlet(
  scene: FemScene,
  mesh: FemMesh,
  field: 'voltage' | 'az' | 'temp'
): Map<number, number> {
  const fixed = new Map<number, number>();
  const invScale = 1 / mesh.unitScale;
  const tol = 1e-4 * Math.max(scene.width, scene.height);

  const sides: Array<'left' | 'right' | 'top' | 'bottom'> = ['left', 'right', 'top', 'bottom'];
  for (const side of sides) {
    const bc = scene.domainBC[side];
    if (bc.type === 'dirichlet' && bc.value !== undefined) {
      for (let i = 0; i < mesh.numNodes; i++) {
        if (isNodeOnDomainBoxSide(scene, mesh.x[i] * invScale, mesh.y[i] * invScale, side, tol)) {
          fixed.set(i, bc.value);
        }
      }
    }
  }

  // Build map shapeId -> all mesh nodes belonging to triangles owned by that solid shape
  const solidNodeMap = new Map<string, Set<number>>();
  for (let t = 0; t < mesh.numTris; t++) {
    const sid = mesh.triShapeId[t];
    if (!sid) continue;
    let set = solidNodeMap.get(sid);
    if (!set) {
      set = new Set<number>();
      solidNodeMap.set(sid, set);
    }
    set.add(mesh.triCorners[t * 3]);
    set.add(mesh.triCorners[t * 3 + 1]);
    set.add(mesh.triCorners[t * 3 + 2]);
    if (mesh.order === 'P2') {
      set.add(mesh.triMidNodes[t * 3]);
      set.add(mesh.triMidNodes[t * 3 + 1]);
      set.add(mesh.triMidNodes[t * 3 + 2]);
    }
  }

  for (const s of scene.shapes) {
    if (s.role === 'hole') continue;
    const val =
      field === 'voltage' ? s.fixedVoltage : field === 'az' ? s.fixedAz : s.fixedTempC;
    if (val === undefined) continue;
    if (s.role === 'solid') {
      const owned = solidNodeMap.get(s.id);
      if (owned) {
        for (const ni of owned) fixed.set(ni, val);
      }
    } else {
      for (let i = 0; i < mesh.numNodes; i++) {
        if (isPointInShape(s, mesh.x[i] * invScale, mesh.y[i] * invScale, tol)) {
          fixed.set(i, val);
        }
      }
    }
  }

  return fixed;
}

/** Computes corner-node area-weighted scalar gradient recovery + Z2 element error indicator */
function recoverScalarGradient(
  mesh: FemMesh,
  u: Float64Array,
  skipTriMask?: Uint8Array
): {
  gxNode: Float64Array;
  gyNode: Float64Array;
  gMagNode: Float64Array;
  triGx: Float64Array;
  triGy: Float64Array;
  elementError: Float64Array;
} {
  const nC = mesh.numCornerNodes;
  const gxSum = new Float64Array(nC);
  const gySum = new Float64Array(nC);
  const wSum = new Float64Array(nC);
  const triGx = new Float64Array(mesh.numTris);
  const triGy = new Float64Array(mesh.numTris);

  const N = new Float64Array(6);
  const dNx = new Float64Array(6);
  const dNy = new Float64Array(6);
  const cornerBary: [number, number, number][] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  for (let t = 0; t < mesh.numTris; t++) {
    const geom = getTriGeom(mesh, t);
    const m = evalShapeAtBary(mesh.order, 1 / 3, 1 / 3, 1 / 3, geom.dLx, geom.dLy, N, dNx, dNy);
    let cgx = 0;
    let cgy = 0;
    for (let a = 0; a < m; a++) {
      const uv = u[geom.nodes[a]];
      cgx += dNx[a] * uv;
      cgy += dNy[a] * uv;
    }
    triGx[t] = cgx;
    triGy[t] = cgy;

    if (skipTriMask && skipTriMask[t]) continue;

    for (let k = 0; k < 3; k++) {
      const cn = mesh.triCorners[t * 3 + k];
      let gx = cgx;
      let gy = cgy;
      if (mesh.order === 'P2') {
        const [L1, L2, L3] = cornerBary[k];
        evalShapeAtBary('P2', L1, L2, L3, geom.dLx, geom.dLy, N, dNx, dNy);
        gx = 0;
        gy = 0;
        for (let a = 0; a < 6; a++) {
          const uv = u[geom.nodes[a]];
          gx += dNx[a] * uv;
          gy += dNy[a] * uv;
        }
      }
      gxSum[cn] += gx * geom.area;
      gySum[cn] += gy * geom.area;
      wSum[cn] += geom.area;
    }
  }

  const gxNode = new Float64Array(nC);
  const gyNode = new Float64Array(nC);
  const gMagNode = new Float64Array(nC);
  for (let i = 0; i < nC; i++) {
    if (wSum[i] > 1e-30) {
      gxNode[i] = gxSum[i] / wSum[i];
      gyNode[i] = gySum[i] / wSum[i];
      gMagNode[i] = Math.hypot(gxNode[i], gyNode[i]);
    }
  }

  const elementError = new Float64Array(mesh.numTris);
  for (let t = 0; t < mesh.numTris; t++) {
    if (skipTriMask && skipTriMask[t]) continue;
    const a = mesh.triCorners[t * 3];
    const b = mesh.triCorners[t * 3 + 1];
    const c = mesh.triCorners[t * 3 + 2];
    const recGx = (gxNode[a] + gxNode[b] + gxNode[c]) / 3;
    const recGy = (gyNode[a] + gyNode[b] + gyNode[c]) / 3;
    const diff = Math.hypot(triGx[t] - recGx, triGy[t] - recGy);
    elementError[t] = Math.sqrt(mesh.triArea[t]) * diff;
  }

  return { gxNode, gyNode, gMagNode, triGx, triGy, elementError };
}

function formatEng(val: number, decimals = 2): { text: string; prefix: string; scaled: number } {
  if (!Number.isFinite(val)) return { text: '0', prefix: '', scaled: 0 };
  const abs = Math.abs(val);
  if (abs === 0) return { text: '0', prefix: '', scaled: 0 };
  const prefixes: Array<[number, string]> = [
    [1e9, 'G'],
    [1e6, 'M'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'μ'],
    [1e-9, 'n'],
    [1e-12, 'p'],
    [1e-15, 'f'],
  ];
  for (const [scale, prefix] of prefixes) {
    if (abs >= scale * 0.999) {
      const s = val / scale;
      return { text: s.toFixed(decimals), prefix, scaled: s };
    }
  }
  return { text: val.toExponential(decimals), prefix: '', scaled: val };
}

// ============================================================================
// 1. ELECTROSTATICS SOLVER: -∇·(ε ∇V) = ρ_v
// ============================================================================
function solveElectrostaticsCore(
  scene: FemScene,
  mesh: FemMesh,
  vacuumOverride = false
): {
  V: Float64Array;
  ExNode: Float64Array;
  EyNode: Float64Array;
  EmagNode: Float64Array;
  energyWe: number;
  maxE: number;
  elementError: Float64Array;
  solverUsed: string;
  converged: boolean;
} {
  const n = mesh.numNodes;
  const K = new SymmetricSparseMatrix(n);
  const rhs = new Float64Array(n);
  const shapeById = new Map(scene.shapes.map((s) => [s.id, s]));
  const ke = new Float64Array(36);
  const fe = new Float64Array(6);

  const fixed = collectScalarDirichlet(scene, mesh, 'voltage');
  // Identify triangles completely inside a fixed-voltage conductor
  const conductorTri = new Uint8Array(mesh.numTris);

  for (let t = 0; t < mesh.numTris; t++) {
    const geom = getTriGeom(mesh, t);
    const sid = mesh.triShapeId[t];
    const shape = sid ? shapeById.get(sid) : undefined;
    const mat = MATERIALS[mesh.triMaterial[t]];
    const eps = EPS0 * (vacuumOverride ? 1.0 : mat.epsR);
    const rho = shape?.chargeDensity ?? 0;

    if (shape && shape.fixedVoltage !== undefined) {
      conductorTri[t] = 1;
    }

    const m = assembleScalarElement(mesh.order, geom, eps, 0, rho, ke, fe);
    K.addElementMatrix(geom.nodes, ke, m);
    for (let a = 0; a < m; a++) rhs[geom.nodes[a]] += fe[a];
  }

  K.applyDirichletSymmetric(fixed, rhs);
  const res = solveLinearSPD(K.toCSR(), rhs);
  const V = res.x;

  // Recover E = -∇V (negate gradient) excluding interior of fixed-voltage conductors
  const rec = recoverScalarGradient(mesh, V, conductorTri);
  const nC = mesh.numCornerNodes;
  const ExNode = new Float64Array(nC);
  const EyNode = new Float64Array(nC);
  const EmagNode = new Float64Array(nC);
  for (let i = 0; i < nC; i++) {
    ExNode[i] = -rec.gxNode[i];
    EyNode[i] = -rec.gyNode[i];
    EmagNode[i] = rec.gMagNode[i];
  }

  // Exact electrostatic energy W_e = 1/2 ∫ ε |∇V|² dA (exact Gauss quadrature for P2 too!)
  let energyWe = 0;
  let maxE = 0;
  const N = new Float64Array(6);
  const dNx = new Float64Array(6);
  const dNy = new Float64Array(6);

  for (let t = 0; t < mesh.numTris; t++) {
    if (conductorTri[t]) continue;
    const geom = getTriGeom(mesh, t);
    const mat = MATERIALS[mesh.triMaterial[t]];
    const eps = EPS0 * (vacuumOverride ? 1.0 : mat.epsR);

    if (mesh.order === 'P1') {
      const e2 = rec.triGx[t] * rec.triGx[t] + rec.triGy[t] * rec.triGy[t];
      energyWe += 0.5 * eps * e2 * geom.area;
      const em = Math.sqrt(e2);
      if (em > maxE) maxE = em;
    } else {
      for (let q = 0; q < GAUSS3.length; q++) {
        const [L1, L2, L3, wFrac] = GAUSS3[q];
        evalShapeAtBary('P2', L1, L2, L3, geom.dLx, geom.dLy, N, dNx, dNy);
        let gx = 0;
        let gy = 0;
        for (let a = 0; a < 6; a++) {
          const uv = V[geom.nodes[a]];
          gx += dNx[a] * uv;
          gy += dNy[a] * uv;
        }
        const e2 = gx * gx + gy * gy;
        energyWe += 0.5 * eps * e2 * wFrac * geom.area;
        const em = Math.sqrt(e2);
        if (em > maxE) maxE = em;
      }
    }
  }

  // Also check nodal recovered maxE
  for (let i = 0; i < nC; i++) {
    if (EmagNode[i] > maxE) maxE = EmagNode[i];
  }

  return {
    V,
    ExNode,
    EyNode,
    EmagNode,
    energyWe,
    maxE,
    elementError: rec.elementError,
    solverUsed: res.solverUsed,
    converged: res.converged,
  };
}

function solveElectrostatics(scene: FemScene, mesh: FemMesh): FemSolution {
  const t0 = performance.now();
  const main = solveElectrostaticsCore(scene, mesh, false);

  // Determine ΔV from fixed voltages or referenceDeltaV
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < mesh.numCornerNodes; i++) {
    const v = main.V[i];
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const deltaV = scene.referenceDeltaV ?? Math.max(maxV - minV, 1e-12);
  const capPerM = (2 * main.energyWe) / (deltaV * deltaV);
  const capPfPerM = capPerM * 1e12;

  const metrics: EngineeringMetric[] = [];
  let primaryVal = capPfPerM;
  let primaryLabel = "Capacitance C'";
  let primaryUnit = 'pF/m';

  if (scene.computeMicrostripZ0) {
    const vac = solveElectrostaticsCore(scene, mesh, true);
    const cap0PerM = (2 * vac.energyWe) / (deltaV * deltaV);
    const epsEff = capPerM / Math.max(cap0PerM, 1e-30);
    const z0 = 1 / (C0 * Math.sqrt(Math.max(capPerM * cap0PerM, 1e-40)));
    primaryVal = z0;
    primaryLabel = 'Impedance Z₀';
    primaryUnit = 'Ω';

    metrics.push(
      {
        labelEn: 'Characteristic Impedance Z₀',
        labelTr: 'Karakteristik Empedans Z₀',
        value: z0.toFixed(2),
        unit: 'Ω',
        accent: 'sky',
      },
      {
        labelEn: 'Effective Permittivity ε_eff',
        labelTr: 'Etkin Dielektrik Sabiti ε_eff',
        value: epsEff.toFixed(3),
        unit: '',
        accent: 'violet',
      },
      {
        labelEn: "Capacitance C'",
        labelTr: "Kapasitans C'",
        value: capPfPerM.toFixed(2),
        unit: 'pF/m',
        accent: 'emerald',
      }
    );
  } else {
    metrics.push(
      {
        labelEn: "Capacitance per Length C'",
        labelTr: "Birim Uzunluk Kapasitansı C'",
        value: capPfPerM.toFixed(2),
        unit: 'pF/m',
        accent: 'sky',
      },
      {
        labelEn: 'Stored Electric Energy Wₑ',
        labelTr: 'Depolanan Elektrik Enerjisi Wₑ',
        value: formatEng(main.energyWe, 3).text,
        unit: `${formatEng(main.energyWe, 3).prefix}J/m`,
        accent: 'emerald',
      }
    );
  }

  const eFmt = formatEng(main.maxE, 2);
  metrics.push({
    labelEn: 'Peak Electric Field |E|_max',
    labelTr: 'Tepe Elektrik Alanı |E|_max',
    value: eFmt.text,
    unit: `${eFmt.prefix}V/m`,
    accent: 'amber',
  });
  if (!scene.computeMicrostripZ0) {
    metrics.push({
      labelEn: 'Potential Span ΔV',
      labelTr: 'Potansiyel Farkı ΔV',
      value: (maxV - minV).toFixed(2),
      unit: 'V',
      accent: 'violet',
    });
  }

  return {
    physics: 'electrostatics',
    order: mesh.order,
    dofs: mesh.numNodes,
    solveTimeMs: performance.now() - t0,
    solverUsed: main.solverUsed,
    converged: main.converged,
    scalars: {
      voltage: main.V.subarray(0, mesh.numCornerNodes),
      efield_mag: main.EmagNode,
    },
    elementError: main.elementError,
    vectorField: {
      label: 'E',
      unit: 'V/m',
      vx: main.ExNode,
      vy: main.EyNode,
    },
    metrics,
    primaryMetricValue: primaryVal,
    primaryMetricLabel: primaryLabel,
    primaryMetricUnit: primaryUnit,
  };
}

// ============================================================================
// 2. MAGNETOSTATICS SOLVER: -∇·((1/μ) ∇Az) = Jz + ∇×M
// ============================================================================
function solveMagnetostatics(scene: FemScene, mesh: FemMesh): FemSolution {
  const t0 = performance.now();
  const n = mesh.numNodes;
  const K = new SymmetricSparseMatrix(n);
  const rhs = new Float64Array(n);
  const shapeById = new Map(scene.shapes.map((s) => [s.id, s]));
  const ke = new Float64Array(36);
  const fe = new Float64Array(6);

  const N = new Float64Array(6);
  const dNx = new Float64Array(6);
  const dNy = new Float64Array(6);

  let totalCoilCurrent = 0;

  for (let t = 0; t < mesh.numTris; t++) {
    const geom = getTriGeom(mesh, t);
    const sid = mesh.triShapeId[t];
    const shape = sid ? shapeById.get(sid) : undefined;
    const mat = MATERIALS[mesh.triMaterial[t]];
    const nu = 1 / (MU0 * mat.muR);
    const jz = shape?.currentDensityJz ?? 0;
    if (jz > 0) totalCoilCurrent += jz * geom.area;

    const m = assembleScalarElement(mesh.order, geom, nu, 0, jz, ke, fe);
    K.addElementMatrix(geom.nodes, ke, m);
    for (let a = 0; a < m; a++) rhs[geom.nodes[a]] += fe[a];

    // Permanent magnet magnetization M = (Mx, My): ∫ (1/μr) (Mx ∂y Na - My ∂x Na) dA
    const mx = shape?.magnetizationMx ?? 0;
    const my = shape?.magnetizationMy ?? 0;
    if (mx !== 0 || my !== 0) {
      const invMuR = 1 / mat.muR;
      const quad = mesh.order === 'P2' ? GAUSS3 : [[1 / 3, 1 / 3, 1 / 3, 1] as [number, number, number, number]];
      for (let q = 0; q < quad.length; q++) {
        const [L1, L2, L3, wFrac] = quad[q];
        const w = wFrac * geom.area * invMuR;
        const mn = evalShapeAtBary(mesh.order, L1, L2, L3, geom.dLx, geom.dLy, N, dNx, dNy);
        for (let a = 0; a < mn; a++) {
          rhs[geom.nodes[a]] += w * (mx * dNy[a] - my * dNx[a]);
        }
      }
    }
  }

  const fixed = collectScalarDirichlet(scene, mesh, 'az');
  // Ensure at least one reference Az = 0 node if user left all walls natural
  if (fixed.size === 0 && n > 0) fixed.set(0, 0);
  K.applyDirichletSymmetric(fixed, rhs);

  const res = solveLinearSPD(K.toCSR(), rhs);
  const Az = res.x;

  // Recover B = (∂y Az, -∂x Az)
  const rec = recoverScalarGradient(mesh, Az);
  const nC = mesh.numCornerNodes;
  const BxNode = new Float64Array(nC);
  const ByNode = new Float64Array(nC);
  const BmagNode = new Float64Array(nC);
  let maxB = 0;

  for (let i = 0; i < nC; i++) {
    BxNode[i] = rec.gyNode[i];
    ByNode[i] = -rec.gxNode[i];
    BmagNode[i] = rec.gMagNode[i];
    if (BmagNode[i] > maxB) maxB = BmagNode[i];
  }

  // Exact magnetic energy W_m = 1/2 ∫ (1/μ) |B|² dA
  let energyWm = 0;
  for (let t = 0; t < mesh.numTris; t++) {
    const geom = getTriGeom(mesh, t);
    const mat = MATERIALS[mesh.triMaterial[t]];
    const nu = 1 / (MU0 * mat.muR);
    const b2 = rec.triGx[t] * rec.triGx[t] + rec.triGy[t] * rec.triGy[t];
    energyWm += 0.5 * nu * b2 * geom.area;
    const bm = Math.sqrt(b2);
    if (bm > maxB) maxB = bm;
  }

  const Iref = scene.referenceCurrentA ?? Math.max(totalCoilCurrent, 0);
  const metrics: EngineeringMetric[] = [];
  let primaryVal = maxB * 1e3; // mT default
  let primaryLabel = 'Peak |B|';
  let primaryUnit = 'mT';

  const bFmt = formatEng(maxB, 2);
  metrics.push({
    labelEn: 'Peak Flux Density |B|_max',
    labelTr: 'Tepe Manyetik Akı |B|_max',
    value: bFmt.text,
    unit: `${bFmt.prefix}T`,
    accent: 'sky',
  });

  if (Iref > 1e-6) {
    const LperM = (2 * energyWm) / (Iref * Iref);
    const lFmt = formatEng(LperM, 2);
    primaryVal = LperM * 1e6; // μH/m
    primaryLabel = "Inductance L'";
    primaryUnit = 'μH/m';
    metrics.push({
      labelEn: "Inductance per Length L'",
      labelTr: "Birim Uzunluk İndüktansı L'",
      value: lFmt.text,
      unit: `${lFmt.prefix}H/m`,
      accent: 'emerald',
    });
  }

  const wFmt = formatEng(energyWm, 3);
  metrics.push(
    {
      labelEn: 'Magnetic Energy Wₘ',
      labelTr: 'Manyetik Enerji Wₘ',
      value: wFmt.text,
      unit: `${wFmt.prefix}J/m`,
      accent: 'violet',
    },
    {
      labelEn: 'Coil Excitation Current',
      labelTr: 'Bobin Uyarma Akımı',
      value: Iref > 0 ? Iref.toFixed(2) : 'PM',
      unit: Iref > 0 ? 'A' : 'NdFeB',
      accent: 'amber',
    }
  );

  return {
    physics: 'magnetostatics',
    order: mesh.order,
    dofs: n,
    solveTimeMs: performance.now() - t0,
    solverUsed: res.solverUsed,
    converged: res.converged,
    scalars: {
      az: Az.subarray(0, nC),
      bfield_mag: BmagNode,
    },
    elementError: rec.elementError,
    vectorField: {
      label: 'B',
      unit: 'T',
      vx: BxNode,
      vy: ByNode,
    },
    metrics,
    primaryMetricValue: primaryVal,
    primaryMetricLabel: primaryLabel,
    primaryMetricUnit: primaryUnit,
  };
}

// ============================================================================
// 3. THERMAL HEAT TRANSFER SOLVER: -∇·(k ∇T) = Q + Robin Convection h(T - T∞)
// ============================================================================
function solveThermalCore(
  scene: FemScene,
  mesh: FemMesh,
  extraTriHeatGen?: Float64Array
): {
  T: Float64Array;
  qxNode: Float64Array;
  qyNode: Float64Array;
  qMagNode: Float64Array;
  tMax: number;
  tMin: number;
  totalHeatInW: number;
  totalConvOutW: number;
  elementError: Float64Array;
  solverUsed: string;
  converged: boolean;
} {
  const n = mesh.numNodes;
  const K = new SymmetricSparseMatrix(n);
  const rhs = new Float64Array(n);
  const shapeById = new Map(scene.shapes.map((s) => [s.id, s]));
  const ke = new Float64Array(36);
  const fe = new Float64Array(6);

  // Pre-compute actual meshed area per solid shape so heatPowerW distributes EXACTLY!
  const shapeMeshedArea = new Map<string, number>();
  for (let t = 0; t < mesh.numTris; t++) {
    const sid = mesh.triShapeId[t];
    if (sid) {
      shapeMeshedArea.set(sid, (shapeMeshedArea.get(sid) ?? 0) + mesh.triArea[t]);
    }
  }

  const thickness = Math.max(scene.thicknessM, 1e-9);
  const planarH = scene.planarFaceConvectionH ?? 0;
  const faceReactionC = planarH > 0 ? (2 * planarH) / thickness : 0;
  const faceRhsBase = faceReactionC * scene.ambientTempC;

  let totalHeatInW = 0;

  for (let t = 0; t < mesh.numTris; t++) {
    const geom = getTriGeom(mesh, t);
    const sid = mesh.triShapeId[t];
    const shape = sid ? shapeById.get(sid) : undefined;
    const mat = MATERIALS[mesh.triMaterial[t]];
    const k = mat.thermalK;

    let Q = shape?.heatGenWPerM3 ?? 0;
    if (shape && shape.heatPowerW && shape.heatPowerW !== 0) {
      const aShape = shapeMeshedArea.get(shape.id) ?? 1e-12;
      Q += shape.heatPowerW / (aShape * thickness);
    }
    if (extraTriHeatGen) {
      Q += extraTriHeatGen[t];
    }
    totalHeatInW += Q * geom.area * thickness;

    const m = assembleScalarElement(
      mesh.order,
      geom,
      k,
      faceReactionC,
      Q + faceRhsBase,
      ke,
      fe
    );
    K.addElementMatrix(geom.nodes, ke, m);
    for (let a = 0; a < m; a++) rhs[geom.nodes[a]] += fe[a];
  }

  // Apply Robin convection & heat flux along exterior boundary edges
  const invScale = 1 / mesh.unitScale;
  const tol = 1e-4 * Math.max(scene.width, scene.height);
  const bcZones = scene.shapes.filter((s) => s.role === 'bc_zone');
  const convEdges: Array<{ edge: FemMesh['boundaryEdges'][number]; h: number; tInf: number }> = [];

  for (const edge of mesh.boundaryEdges) {
    const mx = 0.5 * (mesh.x[edge.n0] + mesh.x[edge.n1]) * invScale;
    const my = 0.5 * (mesh.y[edge.n0] + mesh.y[edge.n1]) * invScale;

    let h = 0;
    let tInf = scene.ambientTempC;
    let fluxIn = 0;

    // 1. Default ambient convection on exposed exterior edges (if enabled)
    if (scene.ambientConvectionH > 0) {
      const onInsulatedBottom = scene.insulateBottomEdge && my <= tol;
      if (!onInsulatedBottom) {
        h = scene.ambientConvectionH;
        tInf = scene.ambientTempC;
      }
    }

    // 2. Domain box edge overrides
    const boxBc = getDomainBoxEdgeBC(scene, mx, my, tol);
    if (boxBc) {
      if (boxBc.type === 'robin') {
        h = boxBc.h ?? scene.ambientConvectionH;
        tInf = boxBc.tInf ?? scene.ambientTempC;
      } else if (boxBc.type === 'flux') {
        h = 0;
        fluxIn = boxBc.value ?? 0;
      } else if (boxBc.type === 'natural' && scene.domainMode === 'full_box') {
        h = 0;
      }
    }

    // 3. Explicit bc_zone overrides
    for (const z of bcZones) {
      if (isPointInShape(z, mx, my, tol)) {
        if (z.convectionH !== undefined) {
          h = z.convectionH;
          tInf = z.convectionTinf ?? scene.ambientTempC;
        }
        if (z.heatFluxWPerM2 !== undefined) {
          fluxIn += z.heatFluxWPerM2;
        }
      }
    }

    if (h > 0 || fluxIn !== 0) {
      addScalarBoundaryEdge(K, rhs, edge, h, tInf, fluxIn);
      if (h > 0) convEdges.push({ edge, h, tInf });
    }
  }

  const fixed = collectScalarDirichlet(scene, mesh, 'temp');
  K.applyDirichletSymmetric(fixed, rhs);

  const res = solveLinearSPD(K.toCSR(), rhs);
  const T = res.x;

  // Recover heat flux q = -k ∇T
  const rec = recoverScalarGradient(mesh, T);
  const nC = mesh.numCornerNodes;
  const qxNode = new Float64Array(nC);
  const qyNode = new Float64Array(nC);
  const qMagNode = new Float64Array(nC);

  // Area-weighted thermal flux recovery respecting local thermal conductivity k
  const qxSum = new Float64Array(nC);
  const qySum = new Float64Array(nC);
  const wSum = new Float64Array(nC);
  for (let t = 0; t < mesh.numTris; t++) {
    const k = MATERIALS[mesh.triMaterial[t]].thermalK;
    const area = mesh.triArea[t];
    const qx = -k * rec.triGx[t];
    const qy = -k * rec.triGy[t];
    for (let c = 0; c < 3; c++) {
      const cn = mesh.triCorners[t * 3 + c];
      qxSum[cn] += qx * area;
      qySum[cn] += qy * area;
      wSum[cn] += area;
    }
  }
  for (let i = 0; i < nC; i++) {
    if (wSum[i] > 1e-30) {
      qxNode[i] = qxSum[i] / wSum[i];
      qyNode[i] = qySum[i] / wSum[i];
      qMagNode[i] = Math.hypot(qxNode[i], qyNode[i]);
    }
  }

  let tMax = -Infinity;
  let tMin = Infinity;
  for (let i = 0; i < nC; i++) {
    if (T[i] > tMax) tMax = T[i];
    if (T[i] < tMin) tMin = T[i];
  }

  // Compute total convective heat rejection (edge + planar faces) for energy balance verification
  let totalConvOutW = 0;
  for (const ce of convEdges) {
    const tAvg =
      ce.edge.mid !== undefined
        ? (T[ce.edge.n0] + 4 * T[ce.edge.mid] + T[ce.edge.n1]) / 6
        : 0.5 * (T[ce.edge.n0] + T[ce.edge.n1]);
    totalConvOutW += ce.h * (tAvg - ce.tInf) * ce.edge.lengthM * thickness;
  }
  if (planarH > 0) {
    for (let t = 0; t < mesh.numTris; t++) {
      const a = mesh.triCorners[t * 3];
      const b = mesh.triCorners[t * 3 + 1];
      const c = mesh.triCorners[t * 3 + 2];
      const tAvg = (T[a] + T[b] + T[c]) / 3;
      totalConvOutW += 2 * planarH * (tAvg - scene.ambientTempC) * mesh.triArea[t];
    }
  }

  return {
    T,
    qxNode,
    qyNode,
    qMagNode,
    tMax,
    tMin,
    totalHeatInW,
    totalConvOutW,
    elementError: rec.elementError,
    solverUsed: res.solverUsed,
    converged: res.converged,
  };
}

function solveThermal(scene: FemScene, mesh: FemMesh): FemSolution {
  const t0 = performance.now();
  const th = solveThermalCore(scene, mesh);
  const deltaT = th.tMax - scene.ambientTempC;
  const rTheta = th.totalHeatInW > 1e-6 ? deltaT / th.totalHeatInW : 0;

  let maxQ = 0;
  for (let i = 0; i < th.qMagNode.length; i++) {
    if (th.qMagNode[i] > maxQ) maxQ = th.qMagNode[i];
  }
  const qFmt = formatEng(maxQ, 2);

  const metrics: EngineeringMetric[] = [
    {
      labelEn: 'Peak Temperature T_max',
      labelTr: 'Tepe Sıcaklık T_max',
      value: th.tMax.toFixed(2),
      unit: '°C',
      accent: 'rose',
    },
    {
      labelEn: 'Minimum Temperature T_min',
      labelTr: 'En Düşük Sıcaklık T_min',
      value: th.tMin.toFixed(2),
      unit: '°C',
      accent: 'sky',
    },
    {
      labelEn: 'Peak Heat Flux |q|_max',
      labelTr: 'Tepe Isı Akısı |q|_max',
      value: qFmt.text,
      unit: `${qFmt.prefix}W/m²`,
      accent: 'amber',
    },
  ];

  if (th.totalHeatInW > 1e-6) {
    metrics.push({
      labelEn: 'Thermal Resistance R_θ',
      labelTr: 'Termal Direnç R_θ',
      value: rTheta.toFixed(2),
      unit: '°C/W',
      accent: 'emerald',
      subtext: `P_in = ${th.totalHeatInW.toFixed(2)} W`,
    });
  } else {
    metrics.push({
      labelEn: 'Convective Heat Loss',
      labelTr: 'Konveksiyon Isı Kaybı',
      value: th.totalConvOutW.toFixed(2),
      unit: 'W',
      accent: 'emerald',
    });
  }

  return {
    physics: 'thermal',
    order: mesh.order,
    dofs: mesh.numNodes,
    solveTimeMs: performance.now() - t0,
    solverUsed: th.solverUsed,
    converged: th.converged,
    scalars: {
      temperature: th.T.subarray(0, mesh.numCornerNodes),
      heat_flux: th.qMagNode,
    },
    elementError: th.elementError,
    vectorField: {
      label: 'q',
      unit: 'W/m²',
      vx: th.qxNode,
      vy: th.qyNode,
    },
    metrics,
    primaryMetricValue: th.tMax,
    primaryMetricLabel: 'T_max',
    primaryMetricUnit: '°C',
  };
}

// ============================================================================
// 4. COUPLED ELECTRO-THERMAL JOULE HEATING:
//    -∇·(σ(T) ∇V) = 0  <==>  -∇·(k ∇T) = σ(T)|∇V|²
// ============================================================================
function solveCoupledJoule(scene: FemScene, mesh: FemMesh): FemSolution {
  const t0 = performance.now();
  const n = mesh.numNodes;
  const nC = mesh.numCornerNodes;
  const fixedV = collectScalarDirichlet(scene, mesh, 'voltage');
  const thickness = Math.max(scene.thicknessM, 1e-9);
  const ke = new Float64Array(36);
  const fe = new Float64Array(6);

  const triTemp = new Float64Array(mesh.numTris).fill(scene.ambientTempC);
  const triQ = new Float64Array(mesh.numTris);
  let latestV = new Float64Array(n);
  let latestT = new Float64Array(n).fill(scene.ambientTempC);
  let latestSolver = '';
  let iters = 0;

  let totalJoulePowerW = 0;
  let maxJ = 0;
  const jxNode = new Float64Array(nC);
  const jyNode = new Float64Array(nC);
  const jMagNode = new Float64Array(nC);
  const qJouleNode = new Float64Array(nC);
  let thermalOut!: ReturnType<typeof solveThermalCore>;

  for (let iter = 0; iter < 10; iter++) {
    iters = iter + 1;

    // Step A: Solve DC Conduction with temperature-dependent σ(T)
    const Ke = new SymmetricSparseMatrix(n);
    const rhsE = new Float64Array(n);
    for (let t = 0; t < mesh.numTris; t++) {
      const geom = getTriGeom(mesh, t);
      const mat = MATERIALS[mesh.triMaterial[t]];
      const denom = Math.max(0.15, 1 + mat.alphaTemp * (triTemp[t] - 20));
      const sigmaT = mat.sigma / denom;
      const m = assembleScalarElement(mesh.order, geom, sigmaT, 0, 0, ke, fe);
      Ke.addElementMatrix(geom.nodes, ke, m);
    }
    Ke.applyDirichletSymmetric(fixedV, rhsE);
    const vRes = solveLinearSPD(Ke.toCSR(), rhsE);
    latestV = vRes.x;
    latestSolver = vRes.solverUsed;

    // Step B: Compute J = -σ(T)∇V and Joule heating Q = σ(T)|∇V|²
    const recV = recoverScalarGradient(mesh, latestV);
    totalJoulePowerW = 0;
    maxJ = 0;
    const jxSum = new Float64Array(nC);
    const jySum = new Float64Array(nC);
    const qSum = new Float64Array(nC);
    const wSum = new Float64Array(nC);

    for (let t = 0; t < mesh.numTris; t++) {
      const mat = MATERIALS[mesh.triMaterial[t]];
      const denom = Math.max(0.15, 1 + mat.alphaTemp * (triTemp[t] - 20));
      const sigmaT = mat.sigma / denom;
      const ex = -recV.triGx[t];
      const ey = -recV.triGy[t];
      const e2 = ex * ex + ey * ey;
      const qVol = sigmaT * e2;
      triQ[t] = qVol;
      totalJoulePowerW += qVol * mesh.triArea[t] * thickness;

      const jx = sigmaT * ex;
      const jy = sigmaT * ey;
      const jm = Math.hypot(jx, jy);
      if (jm > maxJ) maxJ = jm;

      const area = mesh.triArea[t];
      for (let c = 0; c < 3; c++) {
        const cn = mesh.triCorners[t * 3 + c];
        jxSum[cn] += jx * area;
        jySum[cn] += jy * area;
        qSum[cn] += qVol * area;
        wSum[cn] += area;
      }
    }

    for (let i = 0; i < nC; i++) {
      if (wSum[i] > 1e-30) {
        jxNode[i] = jxSum[i] / wSum[i];
        jyNode[i] = jySum[i] / wSum[i];
        jMagNode[i] = Math.hypot(jxNode[i], jyNode[i]);
        qJouleNode[i] = qSum[i] / wSum[i];
      }
    }

    // Step C: Solve Thermal field with volumetric Joule heating Q
    thermalOut = solveThermalCore(scene, mesh, triQ);
    let maxDiff = 0;
    for (let i = 0; i < n; i++) {
      const diff = Math.abs(thermalOut.T[i] - latestT[i]);
      if (diff > maxDiff) maxDiff = diff;
      latestT[i] = 0.25 * latestT[i] + 0.75 * thermalOut.T[i];
    }
    for (let t = 0; t < mesh.numTris; t++) {
      const a = mesh.triCorners[t * 3];
      const b = mesh.triCorners[t * 3 + 1];
      const c = mesh.triCorners[t * 3 + 2];
      triTemp[t] = (latestT[a] + latestT[b] + latestT[c]) / 3;
    }

    if (iter > 0 && maxDiff < 1e-3) break;
  }

  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < nC; i++) {
    if (latestV[i] < minV) minV = latestV[i];
    if (latestV[i] > maxV) maxV = latestV[i];
  }
  const deltaV = Math.max(maxV - minV, 1e-12);
  const currentA = totalJoulePowerW / deltaV;
  const effResOhm = (deltaV * deltaV) / Math.max(totalJoulePowerW, 1e-30);
  const rFmt = formatEng(effResOhm, 3);
  const jAmm2 = maxJ / 1e6;

  const metrics: EngineeringMetric[] = [
    {
      labelEn: 'Hotspot Temperature T_max',
      labelTr: 'Sıcak Nokta T_max',
      value: thermalOut.tMax.toFixed(1),
      unit: '°C',
      accent: 'rose',
      subtext: `ΔT = +${(thermalOut.tMax - scene.ambientTempC).toFixed(1)} °C`,
    },
    {
      labelEn: 'Joule Power P = V·I',
      labelTr: 'Joule Gücü P = V·I',
      value: formatEng(totalJoulePowerW, 2).text,
      unit: `${formatEng(totalJoulePowerW, 2).prefix}W`,
      accent: 'amber',
    },
    {
      labelEn: 'Total DC Current I',
      labelTr: 'Toplam DC Akım I',
      value: currentA.toFixed(2),
      unit: 'A',
      accent: 'sky',
      subtext: `R(T) = ${rFmt.text} ${rFmt.prefix}Ω`,
    },
    {
      labelEn: 'Peak Current Density |J|_max',
      labelTr: 'Tepe Akım Yoğunluğu |J|_max',
      value: jAmm2.toFixed(1),
      unit: 'A/mm²',
      accent: 'violet',
    },
  ];

  return {
    physics: 'coupled_joule',
    order: mesh.order,
    dofs: n * 2,
    solveTimeMs: performance.now() - t0,
    solverUsed: `2-Way Coupled σ(T) (${iters} it · ${latestSolver})`,
    converged: thermalOut.converged,
    iterations: iters,
    scalars: {
      temperature: thermalOut.T.subarray(0, nC),
      voltage: latestV.subarray(0, nC),
      current_density: jMagNode,
      joule_heat: qJouleNode,
      heat_flux: thermalOut.qMagNode,
    },
    elementError: thermalOut.elementError,
    vectorField: {
      label: 'J',
      unit: 'A/m²',
      vx: jxNode,
      vy: jyNode,
    },
    metrics,
    primaryMetricValue: thermalOut.tMax,
    primaryMetricLabel: 'T_max',
    primaryMetricUnit: '°C',
  };
}

// ============================================================================
// 5. STRUCTURAL MECHANICS (2D Plane Stress / Plane Strain, P1 & P2 LST!)
// ============================================================================
function getElasticityD(
  E: number,
  nu: number,
  model: 'plane_stress' | 'plane_strain'
): [number, number, number] {
  // Returns [D11, D12, D33] since D is isotropic: [[D11, D12, 0], [D12, D11, 0], [0, 0, D33]]
  if (model === 'plane_strain') {
    const c = E / ((1 + nu) * (1 - 2 * nu));
    return [c * (1 - nu), c * nu, c * ((1 - 2 * nu) / 2)];
  }
  const c = E / (1 - nu * nu);
  return [c, c * nu, c * ((1 - nu) / 2)];
}

function assembleStructuralMatrices(
  scene: FemScene,
  mesh: FemMesh,
  buildMass: boolean
): {
  K: SymmetricSparseMatrix;
  M: SymmetricSparseMatrix | null;
  rhs: Float64Array;
  fixedDofs: Map<number, number>;
} {
  const n = mesh.numNodes;
  const totalDofs = n * 2;
  const K = new SymmetricSparseMatrix(totalDofs);
  const M = buildMass ? new SymmetricSparseMatrix(totalDofs) : null;
  const rhs = new Float64Array(totalDofs);

  const thickness = Math.max(scene.thicknessM, 1e-9);
  const shapeById = new Map(scene.shapes.map((s) => [s.id, s]));

  const mNodes = mesh.order === 'P2' ? 6 : 3;
  const mDofs = mNodes * 2;
  const ke = new Float64Array(mDofs * mDofs);
  const me = new Float64Array(mDofs * mDofs);
  const dofs = new Int32Array(mDofs);

  const N = new Float64Array(6);
  const dNx = new Float64Array(6);
  const dNy = new Float64Array(6);
  const stiffQuad =
    mesh.order === 'P2'
      ? GAUSS3
      : ([[1 / 3, 1 / 3, 1 / 3, 1]] as Array<[number, number, number, number]>);

  for (let t = 0; t < mesh.numTris; t++) {
    const geom = getTriGeom(mesh, t);
    const sid = mesh.triShapeId[t];
    const shape = sid ? shapeById.get(sid) : undefined;
    const mat = MATERIALS[mesh.triMaterial[t]];
    const [d11, d12, d33] = getElasticityD(
      mat.youngsModulus,
      mat.poissonRatio,
      scene.structuralModel
    );

    for (let a = 0; a < mNodes; a++) {
      dofs[a * 2] = geom.nodes[a] * 2;
      dofs[a * 2 + 1] = geom.nodes[a] * 2 + 1;
    }

    ke.fill(0);
    const bx = shape?.bodyForceX ?? 0;
    const by = shape?.bodyForceY ?? 0;

    for (let q = 0; q < stiffQuad.length; q++) {
      const [L1, L2, L3, wFrac] = stiffQuad[q];
      const w = wFrac * geom.area * thickness;
      evalShapeAtBary(mesh.order, L1, L2, L3, geom.dLx, geom.dLy, N, dNx, dNy);

      // Accumulate K_e = ∫ t B^T D B dA
      for (let a = 0; a < mNodes; a++) {
        const ax = dNx[a];
        const ay = dNy[a];
        const r0 = a * 2;
        const r1 = r0 + 1;
        if (bx !== 0) rhs[dofs[r0]] += w * bx * N[a];
        if (by !== 0) rhs[dofs[r1]] += w * by * N[a];

        // D * B_a rows:
        // col 0 (ux): [d11*ax, d12*ax, d33*ay]
        // col 1 (uy): [d12*ay, d11*ay, d33*ax]
        const db00 = d11 * ax;
        const db10 = d12 * ax;
        const db20 = d33 * ay;
        const db01 = d12 * ay;
        const db11 = d11 * ay;
        const db21 = d33 * ax;

        for (let b = 0; b < mNodes; b++) {
          const bxN = dNx[b];
          const byN = dNy[b];
          const c0 = b * 2;
          const c1 = c0 + 1;

          ke[r0 * mDofs + c0] += w * (bxN * db00 + byN * db20);
          ke[r0 * mDofs + c1] += w * (byN * db10 + bxN * db20);
          ke[r1 * mDofs + c0] += w * (bxN * db01 + byN * db21);
          ke[r1 * mDofs + c1] += w * (byN * db11 + bxN * db21);
        }
      }
    }

    K.addElementMatrix(dofs, ke, mDofs);

    if (M) {
      me.fill(0);
      const massQuad = mesh.order === 'P2' ? GAUSS6 : GAUSS3;
      const rhoT = mat.density * thickness;
      for (let q = 0; q < massQuad.length; q++) {
        const [L1, L2, L3, wFrac] = massQuad[q];
        const w = wFrac * geom.area * rhoT;
        evalShapeAtBary(mesh.order, L1, L2, L3, geom.dLx, geom.dLy, N, dNx, dNy);
        for (let a = 0; a < mNodes; a++) {
          const na = N[a];
          for (let b = 0; b < mNodes; b++) {
            const v = w * na * N[b];
            me[(a * 2) * mDofs + b * 2] += v;
            me[(a * 2 + 1) * mDofs + (b * 2 + 1)] += v;
          }
        }
      }
      M.addElementMatrix(dofs, me, mDofs);
    }
  }

  // Apply boundary tractions & forces from bc_zones (consistent P1/P2 edge integration!)
  const invScale = 1 / mesh.unitScale;
  const tol = 1e-4 * Math.max(scene.width, scene.height);

  for (const s of scene.shapes) {
    if (s.role === 'hole') continue;
    const hasForce = (s.forceFx && s.forceFx !== 0) || (s.forceFy && s.forceFy !== 0);
    const hasTraction = (s.tractionTx && s.tractionTx !== 0) || (s.tractionTy && s.tractionTy !== 0);
    if (!hasForce && !hasTraction) continue;

    // Find all exterior boundary edges whose midpoint falls inside this shape/bc_zone
    const matchedEdges = mesh.boundaryEdges.filter((e) => {
      const mx = 0.5 * (mesh.x[e.n0] + mesh.x[e.n1]) * invScale;
      const my = 0.5 * (mesh.y[e.n0] + mesh.y[e.n1]) * invScale;
      return isPointInShape(s, mx, my, tol);
    });

    if (matchedEdges.length > 0) {
      const totalLen = matchedEdges.reduce((acc, e) => acc + e.lengthM, 0);
      const tx = (s.tractionTx ?? 0) + (s.forceFx ?? 0) / Math.max(totalLen * thickness, 1e-18);
      const ty = (s.tractionTy ?? 0) + (s.forceFy ?? 0) / Math.max(totalLen * thickness, 1e-18);

      for (const e of matchedEdges) {
        const areaEdge = e.lengthM * thickness;
        if (e.mid === undefined) {
          rhs[e.n0 * 2] += 0.5 * tx * areaEdge;
          rhs[e.n0 * 2 + 1] += 0.5 * ty * areaEdge;
          rhs[e.n1 * 2] += 0.5 * tx * areaEdge;
          rhs[e.n1 * 2 + 1] += 0.5 * ty * areaEdge;
        } else {
          // Simpson 1/6, 4/6, 1/6 exact consistent P2 edge load!
          rhs[e.n0 * 2] += (tx * areaEdge) / 6;
          rhs[e.n0 * 2 + 1] += (ty * areaEdge) / 6;
          rhs[e.mid * 2] += (4 * tx * areaEdge) / 6;
          rhs[e.mid * 2 + 1] += (4 * ty * areaEdge) / 6;
          rhs[e.n1 * 2] += (tx * areaEdge) / 6;
          rhs[e.n1 * 2 + 1] += (ty * areaEdge) / 6;
        }
      }
    } else if (hasForce) {
      // Fallback: distribute directly onto interior nodes inside bc_zone (point load pad)
      const matchedNodes: number[] = [];
      for (let i = 0; i < mesh.numCornerNodes; i++) {
        if (isPointInShape(s, mesh.x[i] * invScale, mesh.y[i] * invScale, tol)) {
          matchedNodes.push(i);
        }
      }
      if (matchedNodes.length > 0) {
        const fxEach = (s.forceFx ?? 0) / matchedNodes.length;
        const fyEach = (s.forceFy ?? 0) / matchedNodes.length;
        for (const ni of matchedNodes) {
          rhs[ni * 2] += fxEach;
          rhs[ni * 2 + 1] += fyEach;
        }
      }
    }
  }

  // Collect kinematic displacement constraints
  const fixedDofs = new Map<number, number>();
  for (const s of scene.shapes) {
    if (s.role === 'hole' || !s.constraint || s.constraint === 'none') continue;
    for (let i = 0; i < n; i++) {
      if (isPointInShape(s, mesh.x[i] * invScale, mesh.y[i] * invScale, tol)) {
        if (s.constraint === 'fixed_xy') {
          fixedDofs.set(i * 2, 0);
          fixedDofs.set(i * 2 + 1, 0);
        } else if (s.constraint === 'roller_x') {
          fixedDofs.set(i * 2, 0);
        } else if (s.constraint === 'roller_y') {
          fixedDofs.set(i * 2 + 1, 0);
        }
      }
    }
  }

  // Also check outer domain box constraints if specified as dirichlet
  const sides: Array<'left' | 'right' | 'top' | 'bottom'> = ['left', 'right', 'top', 'bottom'];
  for (const side of sides) {
    if (scene.domainBC[side].type === 'dirichlet') {
      for (let i = 0; i < n; i++) {
        if (isNodeOnDomainBoxSide(scene, mesh.x[i] * invScale, mesh.y[i] * invScale, side, tol)) {
          fixedDofs.set(i * 2, 0);
          fixedDofs.set(i * 2 + 1, 0);
        }
      }
    }
  }

  return { K, M, rhs, fixedDofs };
}

function solveStructural(scene: FemScene, mesh: FemMesh): FemSolution {
  const t0 = performance.now();
  const { K, rhs, fixedDofs } = assembleStructuralMatrices(scene, mesh, false);
  const rhsOrig = Float64Array.from(rhs);

  K.applyDirichletSymmetric(fixedDofs, rhs);
  const res = solveLinearSPD(K.toCSR(), rhs);
  const U = res.x;

  const nC = mesh.numCornerNodes;
  const ux = new Float64Array(nC);
  const uy = new Float64Array(nC);
  const umag = new Float64Array(nC);
  let maxDisp = 0;

  for (let i = 0; i < nC; i++) {
    ux[i] = U[i * 2];
    uy[i] = U[i * 2 + 1];
    umag[i] = Math.hypot(ux[i], uy[i]);
    if (umag[i] > maxDisp) maxDisp = umag[i];
  }

  // Stress recovery (exact evaluation at corner vertices for P2, area-weighted nodal average)
  const sxxSum = new Float64Array(nC);
  const syySum = new Float64Array(nC);
  const sxySum = new Float64Array(nC);
  const wSum = new Float64Array(nC);

  const triSxx = new Float64Array(mesh.numTris);
  const triSyy = new Float64Array(mesh.numTris);
  const triSxy = new Float64Array(mesh.numTris);
  const triVm = new Float64Array(mesh.numTris);

  const N = new Float64Array(6);
  const dNx = new Float64Array(6);
  const dNy = new Float64Array(6);
  const cornerBary: [number, number, number][] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  let minSafetyFactor = Infinity;
  let maxVonMises = 0;
  let maxSigmaXX = -Infinity;

  const evalStressAt = (
    geom: TriGeom,
    d11: number,
    d12: number,
    d33: number,
    nu: number,
    L1: number,
    L2: number,
    L3: number
  ) => {
    const m = evalShapeAtBary(mesh.order, L1, L2, L3, geom.dLx, geom.dLy, N, dNx, dNy);
    let exx = 0;
    let eyy = 0;
    let gxy = 0;
    for (let a = 0; a < m; a++) {
      const ui = U[geom.nodes[a] * 2];
      const vi = U[geom.nodes[a] * 2 + 1];
      exx += dNx[a] * ui;
      eyy += dNy[a] * vi;
      gxy += dNy[a] * ui + dNx[a] * vi;
    }
    const sxx = d11 * exx + d12 * eyy;
    const syy = d12 * exx + d11 * eyy;
    const sxy = d33 * gxy;
    let vm: number;
    if (scene.structuralModel === 'plane_strain') {
      const szz = nu * (sxx + syy);
      vm = Math.sqrt(
        0.5 * ((sxx - syy) ** 2 + (syy - szz) ** 2 + (szz - sxx) ** 2) + 3 * sxy * sxy
      );
    } else {
      vm = Math.sqrt(Math.max(0, sxx * sxx - sxx * syy + syy * syy + 3 * sxy * sxy));
    }
    return { sxx, syy, sxy, vm };
  };

  for (let t = 0; t < mesh.numTris; t++) {
    const geom = getTriGeom(mesh, t);
    const mat = MATERIALS[mesh.triMaterial[t]];
    const [d11, d12, d33] = getElasticityD(
      mat.youngsModulus,
      mat.poissonRatio,
      scene.structuralModel
    );

    const ctr = evalStressAt(geom, d11, d12, d33, mat.poissonRatio, 1 / 3, 1 / 3, 1 / 3);
    triSxx[t] = ctr.sxx;
    triSyy[t] = ctr.syy;
    triSxy[t] = ctr.sxy;
    triVm[t] = ctr.vm;

    for (let k = 0; k < 3; k++) {
      const cn = mesh.triCorners[t * 3 + k];
      const st =
        mesh.order === 'P2'
          ? evalStressAt(
              geom,
              d11,
              d12,
              d33,
              mat.poissonRatio,
              cornerBary[k][0],
              cornerBary[k][1],
              cornerBary[k][2]
            )
          : ctr;
      sxxSum[cn] += st.sxx * geom.area;
      syySum[cn] += st.syy * geom.area;
      sxySum[cn] += st.sxy * geom.area;
      wSum[cn] += geom.area;
    }
  }

  const sigmaXX = new Float64Array(nC);
  const sigmaYY = new Float64Array(nC);
  const vonMises = new Float64Array(nC);

  for (let i = 0; i < nC; i++) {
    if (wSum[i] > 1e-30) {
      const sxx = sxxSum[i] / wSum[i];
      const syy = syySum[i] / wSum[i];
      const sxy = sxySum[i] / wSum[i];
      sigmaXX[i] = sxx;
      sigmaYY[i] = syy;
      const vm = Math.sqrt(Math.max(0, sxx * sxx - sxx * syy + syy * syy + 3 * sxy * sxy));
      vonMises[i] = vm;
      if (vm > maxVonMises) maxVonMises = vm;
      if (sxx > maxSigmaXX) maxSigmaXX = sxx;
    }
  }

  // Z2 stress error indicator & safety factor
  const elementError = new Float64Array(mesh.numTris);
  for (let t = 0; t < mesh.numTris; t++) {
    const a = mesh.triCorners[t * 3];
    const b = mesh.triCorners[t * 3 + 1];
    const c = mesh.triCorners[t * 3 + 2];
    const recVm = (vonMises[a] + vonMises[b] + vonMises[c]) / 3;
    elementError[t] = Math.sqrt(mesh.triArea[t]) * Math.abs(triVm[t] - recVm);

    const mat = MATERIALS[mesh.triMaterial[t]];
    const peakVm = Math.max(triVm[t], vonMises[a], vonMises[b], vonMises[c]);
    if (peakVm > 1e-3) {
      const sf = mat.yieldStrength / peakVm;
      if (sf < minSafetyFactor) minSafetyFactor = sf;
    }
  }

  // Strain energy U = 1/2 u^T f
  let strainEnergy = 0;
  for (let i = 0; i < U.length; i++) strainEnergy += 0.5 * U[i] * rhsOrig[i];

  // Auto deformation scale: ~10% of smaller domain span
  const spanM = Math.min(scene.width, scene.height) * mesh.unitScale;
  const autoDeformScale = maxDisp > 1e-18 ? Math.min(5000, (0.12 * spanM) / maxDisp) : 1;

  const dFmt = formatEng(maxDisp, 2);
  const vmMpa = maxVonMises / 1e6;
  const sfDisplay = Number.isFinite(minSafetyFactor) ? Math.min(99.9, minSafetyFactor) : 99.9;

  const metrics: EngineeringMetric[] = [
    {
      labelEn: 'Peak Von Mises Stress',
      labelTr: 'Tepe Von Mises Gerilmesi',
      value: vmMpa.toFixed(2),
      unit: 'MPa',
      accent: 'rose',
    },
    {
      labelEn: 'Max Displacement |u|_max',
      labelTr: 'Maks. Yer Değiştirme |u|_max',
      value: dFmt.text,
      unit: `${dFmt.prefix}m`,
      accent: 'sky',
    },
    {
      labelEn: 'Yield Safety Factor (SF)',
      labelTr: 'Akma Güvenlik Katsayısı (SF)',
      value: sfDisplay >= 99.9 ? '>99' : sfDisplay.toFixed(2),
      unit: '×',
      accent: sfDisplay < 1.2 ? 'rose' : sfDisplay < 2.0 ? 'amber' : 'emerald',
    },
    {
      labelEn: 'Elastic Strain Energy U',
      labelTr: 'Elastik Şekil Değiştirme Enerjisi',
      value: formatEng(strainEnergy, 2).text,
      unit: `${formatEng(strainEnergy, 2).prefix}J`,
      accent: 'violet',
    },
  ];

  // Convert Von Mises / σxx / σyy to MPa for intuitive display!
  const vmMpaArr = new Float64Array(nC);
  const sxxMpaArr = new Float64Array(nC);
  const syyMpaArr = new Float64Array(nC);
  const umagMmArr = new Float64Array(nC);
  for (let i = 0; i < nC; i++) {
    vmMpaArr[i] = vonMises[i] / 1e6;
    sxxMpaArr[i] = sigmaXX[i] / 1e6;
    syyMpaArr[i] = sigmaYY[i] / 1e6;
    umagMmArr[i] = umag[i] * 1e3; // mm
  }

  return {
    physics: 'structural',
    order: mesh.order,
    dofs: mesh.numNodes * 2,
    solveTimeMs: performance.now() - t0,
    solverUsed: res.solverUsed,
    converged: res.converged,
    scalars: {
      von_mises: vmMpaArr,
      disp_mag: umagMmArr,
      sigma_xx: sxxMpaArr,
      sigma_yy: syyMpaArr,
    },
    elementError,
    vectorField: {
      label: 'u',
      unit: 'm',
      vx: ux,
      vy: uy,
    },
    ux,
    uy,
    autoDeformScale,
    metrics,
    primaryMetricValue: vmMpa,
    primaryMetricLabel: 'σ_vm,max',
    primaryMetricUnit: 'MPa',
  };
}

// ============================================================================
// 6. MODAL EIGENFREQUENCY SOLVER: K φ = ω² M φ (First 6 Natural Modes!)
// ============================================================================
function extractFreeSubmatrix(
  A: SymmetricSparseMatrix,
  freeOldIdx: Int32Array,
  oldToFree: Int32Array
): CSRMatrix {
  const nf = freeOldIdx.length;
  const sub = new SymmetricSparseMatrix(nf);
  for (let fi = 0; fi < nf; fi++) {
    const oldI = freeOldIdx[fi];
    const row = A.rows[oldI];
    for (const [oldJ, val] of row.entries()) {
      const fj = oldToFree[oldJ];
      if (fj >= 0) {
        sub.add(fi, fj, val);
      }
    }
  }
  return sub.toCSR();
}

function solveModal(scene: FemScene, mesh: FemMesh): FemSolution {
  const t0 = performance.now();
  const { K, M, fixedDofs } = assembleStructuralMatrices(scene, mesh, true);
  const totalDofs = mesh.numNodes * 2;
  const nC = mesh.numCornerNodes;

  // Build free-DOF mapping
  const oldToFree = new Int32Array(totalDofs).fill(-1);
  const freeList: number[] = [];
  for (let i = 0; i < totalDofs; i++) {
    if (!fixedDofs.has(i)) {
      oldToFree[i] = freeList.length;
      freeList.push(i);
    }
  }
  const freeOldIdx = Int32Array.from(freeList);

  const Kff = extractFreeSubmatrix(K, freeOldIdx, oldToFree);
  const Mff = extractFreeSubmatrix(M!, freeOldIdx, oldToFree);

  const eig = solveGeneralizedEigenSPD(Kff, Mff, 6);

  const modes: ModalEigenmode[] = [];
  for (let mIdx = 0; mIdx < eig.eigenvalues.length; mIdx++) {
    const lam = Math.max(0, eig.eigenvalues[mIdx]);
    const omega = Math.sqrt(lam);
    const freqHz = omega / (2 * Math.PI);
    const vecFree = eig.eigenvectors[mIdx];

    const ux = new Float64Array(nC);
    const uy = new Float64Array(nC);
    const umag = new Float64Array(nC);
    let maxMag = 0;

    for (let i = 0; i < nC; i++) {
      const fx = oldToFree[i * 2];
      const fy = oldToFree[i * 2 + 1];
      ux[i] = fx >= 0 ? vecFree[fx] : 0;
      uy[i] = fy >= 0 ? vecFree[fy] : 0;
      umag[i] = Math.hypot(ux[i], uy[i]);
      if (umag[i] > maxMag) maxMag = umag[i];
    }
    const invMax = maxMag > 1e-30 ? 1 / maxMag : 1;
    for (let i = 0; i < nC; i++) {
      ux[i] *= invMax;
      uy[i] *= invMax;
      umag[i] *= invMax;
    }

    modes.push({
      modeIndex: mIdx + 1,
      frequencyHz: freqHz,
      omega,
      ux,
      uy,
      umag,
    });
  }

  const f1 = modes[0]?.frequencyHz ?? 0;
  const f2 = modes[1]?.frequencyHz ?? 0;
  const f3 = modes[2]?.frequencyHz ?? 0;
  const spanM = Math.min(scene.width, scene.height) * mesh.unitScale;
  const autoDeformScale = 0.14 * spanM;

  const fmtHz = (f: number) =>
    f >= 1e6
      ? { v: (f / 1e6).toFixed(3), u: 'MHz' }
      : f >= 1e3
        ? { v: (f / 1e3).toFixed(2), u: 'kHz' }
        : { v: f.toFixed(1), u: 'Hz' };

  const f1F = fmtHz(f1);
  const f2F = fmtHz(f2);
  const f3F = fmtHz(f3);

  const metrics: EngineeringMetric[] = [
    {
      labelEn: 'Mode 1 Fundamental f₁',
      labelTr: '1. Temel Doğal Frekans f₁',
      value: f1F.v,
      unit: f1F.u,
      accent: 'sky',
    },
    {
      labelEn: 'Mode 2 Frequency f₂',
      labelTr: '2. Mod Frekansı f₂',
      value: f2F.v,
      unit: f2F.u,
      accent: 'emerald',
    },
    {
      labelEn: 'Mode 3 Frequency f₃',
      labelTr: '3. Mod Frekansı f₃',
      value: f3F.v,
      unit: f3F.u,
      accent: 'violet',
    },
    {
      labelEn: 'Mode Ratio f₂ / f₁',
      labelTr: 'Mod Oranı f₂ / f₁',
      value: f1 > 1e-6 ? (f2 / f1).toFixed(2) : '—',
      unit: '×',
      accent: 'amber',
    },
  ];

  // Mode 1 displacement gradient as adaptive error proxy
  const elemErr = new Float64Array(mesh.numTris);
  if (modes[0]) {
    const m0 = modes[0].umag;
    for (let t = 0; t < mesh.numTris; t++) {
      const a = mesh.triCorners[t * 3];
      const b = mesh.triCorners[t * 3 + 1];
      const c = mesh.triCorners[t * 3 + 2];
      const spread = Math.max(m0[a], m0[b], m0[c]) - Math.min(m0[a], m0[b], m0[c]);
      elemErr[t] = Math.sqrt(mesh.triArea[t]) * spread;
    }
  }

  return {
    physics: 'modal',
    order: mesh.order,
    dofs: freeOldIdx.length,
    solveTimeMs: performance.now() - t0,
    solverUsed: eig.solverUsed,
    converged: modes.length > 0,
    scalars: {
      mode_disp: modes[0]?.umag ?? new Float64Array(nC),
    },
    elementError: elemErr,
    ux: modes[0]?.ux,
    uy: modes[0]?.uy,
    autoDeformScale,
    modes,
    metrics,
    primaryMetricValue: f1,
    primaryMetricLabel: 'Mode 1 f₁',
    primaryMetricUnit: 'Hz',
  };
}

// ============================================================================
// PUBLIC DISPATCHER & POST-PROCESSING UTILITIES
// ============================================================================

export type ProgressCallback = (pct: number, stageEn: string, stageTr: string) => void;

export function solveFem(
  scene: FemScene,
  mesh: FemMesh,
  onProgress?: ProgressCallback
): FemSolution {
  onProgress?.(
    48,
    `Assembling ${mesh.order} finite element matrices (${mesh.numTris} Δ)...`,
    `${mesh.order} sonlu eleman matrisleri kuruluyor (${mesh.numTris} Δ)...`
  );
  let sol: FemSolution;
  switch (scene.physics) {
    case 'electrostatics':
      sol = solveElectrostatics(scene, mesh);
      break;
    case 'magnetostatics':
      sol = solveMagnetostatics(scene, mesh);
      break;
    case 'thermal':
      sol = solveThermal(scene, mesh);
      break;
    case 'coupled_joule':
      onProgress?.(
        58,
        'Iterating 2-way coupled electro-thermal σ(T)...',
        '2 yönlü eşleşik elektro-termal σ(T) çözülüyor...'
      );
      sol = solveCoupledJoule(scene, mesh);
      break;
    case 'structural':
      onProgress?.(
        62,
        `Solving ${mesh.numNodes * 2} elasticity DOFs...`,
        `${mesh.numNodes * 2} elastisite serbestlik derecesi çözülüyor...`
      );
      sol = solveStructural(scene, mesh);
      break;
    case 'modal':
      onProgress?.(
        60,
        'Running Shift-Invert Subspace Iteration (6 modes)...',
        'Kaydırmalı-Ters Altuzay özdeğer analizi (6 mod)...'
      );
      sol = solveModal(scene, mesh);
      break;
  }
  onProgress?.(94, 'Recovering nodal gradients & engineering metrics...', 'Düğüm alanları ve metrikler hesaplanıyor...');
  return sol;
}

export function getScalarArray(
  sol: FemSolution,
  field: FieldDisplayKey,
  activeModeIdx = 0
): Float64Array | null {
  if (field === 'mode_disp' && sol.modes && sol.modes.length > 0) {
    const idx = Math.max(0, Math.min(sol.modes.length - 1, activeModeIdx));
    return sol.modes[idx].umag;
  }
  return sol.scalars[field] ?? Object.values(sol.scalars)[0] ?? null;
}

/** Exact barycentric interpolation of a corner-node scalar field at display coords (xDisp, yDisp) */
export function sampleFieldAtPoint(
  mesh: FemMesh,
  values: Float64Array,
  xDisp: number,
  yDisp: number
): { valid: boolean; value: number; triIdx: number } {
  const xm = xDisp * mesh.unitScale;
  const ym = yDisp * mesh.unitScale;
  const eps = -1e-5;

  for (let t = 0; t < mesh.numTris; t++) {
    const a = mesh.triCorners[t * 3];
    const b = mesh.triCorners[t * 3 + 1];
    const c = mesh.triCorners[t * 3 + 2];
    const x1 = mesh.x[a];
    const y1 = mesh.y[a];
    const x2 = mesh.x[b];
    const y2 = mesh.y[b];
    const x3 = mesh.x[c];
    const y3 = mesh.y[c];

    if (
      xm < Math.min(x1, x2, x3) - 1e-9 ||
      xm > Math.max(x1, x2, x3) + 1e-9 ||
      ym < Math.min(y1, y2, y3) - 1e-9 ||
      ym > Math.max(y1, y2, y3) + 1e-9
    ) {
      continue;
    }

    const denom = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
    if (Math.abs(denom) < 1e-28) continue;
    const l1 = ((y2 - y3) * (xm - x3) + (x3 - x2) * (ym - y3)) / denom;
    if (l1 < eps) continue;
    const l2 = ((y3 - y1) * (xm - x3) + (x1 - x3) * (ym - y3)) / denom;
    if (l2 < eps) continue;
    const l3 = 1 - l1 - l2;
    if (l3 < eps) continue;

    return {
      valid: true,
      value: l1 * values[a] + l2 * values[b] + l3 * values[c],
      triIdx: t,
    };
  }
  return { valid: false, value: 0, triIdx: -1 };
}

export function sampleLineCut(
  mesh: FemMesh,
  values: Float64Array,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  numSamples = 120
): LineSamplePoint[] {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const pts: LineSamplePoint[] = [];
  for (let i = 0; i < numSamples; i++) {
    const f = numSamples > 1 ? i / (numSamples - 1) : 0;
    const x = x1 + f * (x2 - x1);
    const y = y1 + f * (y2 - y1);
    const hit = sampleFieldAtPoint(mesh, values, x, y);
    pts.push({
      s: f * len,
      x,
      y,
      value: hit.valid ? hit.value : NaN,
      valid: hit.valid,
    });
  }
  return pts;
}

/** Runs live h-Convergence study: Coarse -> Medium -> Fine -> Adaptive Z2 */
export function runConvergenceStudy(
  scene: FemScene,
  order: ElementOrder,
  onProgress?: ProgressCallback
): { points: ConvergencePoint[]; metricLabel: string; metricUnit: string } {
  const levels: Array<{ label: string; density: MeshDensity }> = [
    { label: 'Coarse', density: 'coarse' },
    { label: 'Medium', density: 'medium' },
    { label: 'Fine', density: 'fine' },
  ];

  const points: ConvergencePoint[] = [];
  let lastMesh!: FemMesh;
  let lastSol!: FemSolution;

  for (let idx = 0; idx < levels.length; idx++) {
    const lvl = levels[idx];
    const basePct = 5 + idx * 24;
    onProgress?.(
      basePct,
      `h-Convergence (${idx + 1}/4): Meshing ${lvl.label}...`,
      `h-Yakınsama (${idx + 1}/4): ${lvl.label} ağı oluşturuluyor...`
    );
    const mesh = generateMesh(scene, { density: lvl.density, order });
    onProgress?.(
      basePct + 12,
      `h-Convergence (${idx + 1}/4): Solving ${lvl.label} (${mesh.numTris} Δ)...`,
      `h-Yakınsama (${idx + 1}/4): ${lvl.label} çözülüyor (${mesh.numTris} Δ)...`
    );
    const sol = solveFem(scene, mesh);
    const prev = points.length > 0 ? points[points.length - 1].metricValue : undefined;
    const rel =
      prev !== undefined && Math.abs(sol.primaryMetricValue) > 1e-12
        ? (Math.abs(sol.primaryMetricValue - prev) / Math.abs(sol.primaryMetricValue)) * 100
        : undefined;
    points.push({
      label: lvl.label,
      dofs: sol.dofs,
      numTris: mesh.numTris,
      metricValue: sol.primaryMetricValue,
      solveMs: sol.solveTimeMs + mesh.stats.meshTimeMs,
      relativeChangePct: rel,
    });
    lastMesh = mesh;
    lastSol = sol;
  }

  // Adaptive Z2 step on top of Fine
  onProgress?.(
    78,
    'h-Convergence (4/4): Adaptive Z² refinement & solve...',
    'h-Yakınsama (4/4): Adaptif Z² sıklaştırma ve çözüm...'
  );
  const seeds = selectAdaptiveSeeds(lastMesh, lastSol.elementError, 0.25);
  const adaptMesh = generateMesh(scene, {
    density: 'fine',
    order,
    extraSeedPoints: seeds,
    refinementLevel: 1,
  });
  const adaptSol = solveFem(scene, adaptMesh);
  const prev = points[points.length - 1].metricValue;
  points.push({
    label: 'Adaptive Z²',
    dofs: adaptSol.dofs,
    numTris: adaptMesh.numTris,
    metricValue: adaptSol.primaryMetricValue,
    solveMs: adaptSol.solveTimeMs + adaptMesh.stats.meshTimeMs,
    relativeChangePct:
      Math.abs(adaptSol.primaryMetricValue) > 1e-12
        ? (Math.abs(adaptSol.primaryMetricValue - prev) / Math.abs(adaptSol.primaryMetricValue)) *
          100
        : 0,
  });

  onProgress?.(100, 'Convergence study complete', 'Yakınsama çalışması tamamlandı');
  return {
    points,
    metricLabel: adaptSol.primaryMetricLabel,
    metricUnit: adaptSol.primaryMetricUnit,
  };
}

export const FIELD_META: Record<
  FieldDisplayKey,
  { nameEn: string; nameTr: string; short: string; unit: string }
> = {
  voltage: { nameEn: 'Electric Potential V', nameTr: 'Elektrik Potansiyeli V', short: 'V', unit: 'V' },
  efield_mag: { nameEn: 'Electric Field |E|', nameTr: 'Elektrik Alanı |E|', short: '|E|', unit: 'V/m' },
  az: { nameEn: 'Vector Potential Az', nameTr: 'Vektör Potansiyel Az', short: 'Az', unit: 'Wb/m' },
  bfield_mag: { nameEn: 'Magnetic Flux |B|', nameTr: 'Manyetik Akı |B|', short: '|B|', unit: 'T' },
  temperature: { nameEn: 'Temperature T', nameTr: 'Sıcaklık T', short: 'T', unit: '°C' },
  heat_flux: { nameEn: 'Heat Flux |q|', nameTr: 'Isı Akısı |q|', short: '|q|', unit: 'W/m²' },
  current_density: {
    nameEn: 'Current Density |J|',
    nameTr: 'Akım Yoğunluğu |J|',
    short: '|J|',
    unit: 'A/m²',
  },
  joule_heat: {
    nameEn: 'Joule Heating Q',
    nameTr: 'Joule Isı Üretimi Q',
    short: 'Q',
    unit: 'W/m³',
  },
  von_mises: {
    nameEn: 'Von Mises Stress σ_vm',
    nameTr: 'Von Mises Gerilmesi σ_vm',
    short: 'σ_vm',
    unit: 'MPa',
  },
  disp_mag: {
    nameEn: 'Displacement |u|',
    nameTr: 'Yer Değiştirme |u|',
    short: '|u|',
    unit: 'mm',
  },
  sigma_xx: {
    nameEn: 'Normal Stress σ_xx',
    nameTr: 'Normal Gerilme σ_xx',
    short: 'σ_xx',
    unit: 'MPa',
  },
  sigma_yy: {
    nameEn: 'Normal Stress σ_yy',
    nameTr: 'Normal Gerilme σ_yy',
    short: 'σ_yy',
    unit: 'MPa',
  },
  mode_disp: {
    nameEn: 'Modal Shape |φ|',
    nameTr: 'Mod Şekli |φ|',
    short: '|φ|',
    unit: 'norm',
  },
};

export function getAvailableFieldsForPhysics(physics: FemScene['physics']): FieldDisplayKey[] {
  switch (physics) {
    case 'electrostatics':
      return ['voltage', 'efield_mag'];
    case 'magnetostatics':
      return ['bfield_mag', 'az'];
    case 'thermal':
      return ['temperature', 'heat_flux'];
    case 'coupled_joule':
      return ['temperature', 'voltage', 'current_density', 'joule_heat'];
    case 'structural':
      return ['von_mises', 'disp_mag', 'sigma_xx', 'sigma_yy'];
    case 'modal':
      return ['mode_disp'];
  }
}
