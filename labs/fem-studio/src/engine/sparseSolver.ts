/**
 * High-performance Symmetric Sparse Matrix Builder, Reverse Cuthill-McKee (RCM)
 * Bandwidth Minimizer, Exact Direct Banded LDL^T Solver, Jacobi-PCG Fallback,
 * and Shift-Invert Subspace Iteration Generalized Eigensolver (K φ = ω² M φ).
 */

export class SymmetricSparseMatrix {
  readonly n: number;
  /** Row-wise map col -> value (stores FULL symmetric entries for fast row access & elimination) */
  readonly rows: Map<number, number>[];

  constructor(n: number) {
    this.n = n;
    this.rows = Array.from({ length: n }, () => new Map<number, number>());
  }

  add(i: number, j: number, val: number): void {
    if (val === 0) return;
    const row = this.rows[i];
    row.set(j, (row.get(j) ?? 0) + val);
  }

  /** Adds a symmetric local element matrix ke (size m×m) into global DOF indices */
  addElementMatrix(dofs: Int32Array | number[], ke: Float64Array, m: number): void {
    for (let a = 0; a < m; a++) {
      const gi = dofs[a];
      const row = this.rows[gi];
      const base = a * m;
      for (let b = 0; b < m; b++) {
        const val = ke[base + b];
        if (val !== 0) {
          const gj = dofs[b];
          row.set(gj, (row.get(gj) ?? 0) + val);
        }
      }
    }
  }

  /**
   * Applies Dirichlet boundary conditions x[dof] = val while STRICTLY preserving
   * matrix symmetry via symmetric column elimination into RHS!
   */
  applyDirichletSymmetric(
    fixedDofs: Map<number, number>,
    rhs: Float64Array
  ): void {
    if (fixedDofs.size === 0) return;

    // 1. Subtract A[k, i] * val from rhs[k] for all free rows k connected to fixed col i
    for (const [fixedIdx, fixedVal] of fixedDofs.entries()) {
      const row = this.rows[fixedIdx];
      if (fixedVal !== 0) {
        for (const [nbr, aij] of row.entries()) {
          if (!fixedDofs.has(nbr)) {
            rhs[nbr] -= aij * fixedVal;
          }
        }
      }
      // Clear symmetric entries A[nbr, fixedIdx]
      for (const nbr of row.keys()) {
        if (nbr !== fixedIdx) {
          this.rows[nbr].delete(fixedIdx);
        }
      }
      row.clear();
      row.set(fixedIdx, 1.0);
      rhs[fixedIdx] = fixedVal;
    }
  }

  toCSR(): CSRMatrix {
    const n = this.n;
    const rowPtr = new Int32Array(n + 1);
    let nnz = 0;
    for (let i = 0; i < n; i++) {
      nnz += this.rows[i].size;
      rowPtr[i + 1] = nnz;
    }
    const colIdx = new Int32Array(nnz);
    const values = new Float64Array(nnz);
    let ptr = 0;
    for (let i = 0; i < n; i++) {
      const entries = Array.from(this.rows[i].entries()).sort((a, b) => a[0] - b[0]);
      for (let k = 0; k < entries.length; k++) {
        colIdx[ptr] = entries[k][0];
        values[ptr] = entries[k][1];
        ptr++;
      }
    }
    return { n, rowPtr, colIdx, values };
  }
}

export interface CSRMatrix {
  n: number;
  rowPtr: Int32Array;
  colIdx: Int32Array;
  values: Float64Array;
}

export function csrMatVec(A: CSRMatrix, x: Float64Array, out: Float64Array): void {
  const { n, rowPtr, colIdx, values } = A;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const start = rowPtr[i];
    const end = rowPtr[i + 1];
    for (let p = start; p < end; p++) {
      sum += values[p] * x[colIdx[p]];
    }
    out[i] = sum;
  }
}

/**
 * Computes Reverse Cuthill-McKee (RCM) permutation to dramatically shrink matrix bandwidth.
 * Returns perm (newIdx -> oldIdx) and invPerm (oldIdx -> newIdx).
 */
export function computeRCMOrdering(A: CSRMatrix): {
  perm: Int32Array;
  invPerm: Int32Array;
  bandwidth: number;
} {
  const n = A.n;
  const degree = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    degree[i] = A.rowPtr[i + 1] - A.rowPtr[i];
  }

  const visited = new Uint8Array(n);
  const cmOrder = new Int32Array(n);
  let pos = 0;
  const queue = new Int32Array(n);

  // Helper BFS from start node returning farthest node (pseudo-peripheral finder)
  const findPseudoPeripheral = (seed: number): number => {
    let best = seed;
    const dist = new Int32Array(n).fill(-1);
    for (let iter = 0; iter < 3; iter++) {
      dist.fill(-1);
      let head = 0;
      let tail = 0;
      queue[tail++] = best;
      dist[best] = 0;
      let farNode = best;
      let maxD = 0;
      while (head < tail) {
        const u = queue[head++];
        const du = dist[u];
        if (du > maxD || (du === maxD && degree[u] < degree[farNode])) {
          maxD = du;
          farNode = u;
        }
        const s = A.rowPtr[u];
        const e = A.rowPtr[u + 1];
        for (let p = s; p < e; p++) {
          const v = A.colIdx[p];
          if (!visited[v] && dist[v] === -1) {
            dist[v] = du + 1;
            queue[tail++] = v;
          }
        }
      }
      if (farNode === best) break;
      best = farNode;
    }
    return best;
  };

  while (pos < n) {
    // Pick unvisited node with minimum degree
    let start = -1;
    let minDeg = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && degree[i] < minDeg) {
        minDeg = degree[i];
        start = i;
        if (minDeg <= 2) break;
      }
    }
    if (start === -1) break;
    if (minDeg > 1) {
      start = findPseudoPeripheral(start);
    }

    let head = 0;
    let tail = 0;
    visited[start] = 1;
    queue[tail++] = start;

    while (head < tail) {
      const u = queue[head++];
      cmOrder[pos++] = u;
      // Gather unvisited neighbors & sort by ascending degree
      const nbrs: number[] = [];
      const s = A.rowPtr[u];
      const e = A.rowPtr[u + 1];
      for (let p = s; p < e; p++) {
        const v = A.colIdx[p];
        if (!visited[v]) {
          visited[v] = 1;
          nbrs.push(v);
        }
      }
      nbrs.sort((a, b) => degree[a] - degree[b]);
      for (let k = 0; k < nbrs.length; k++) {
        queue[tail++] = nbrs[k];
      }
    }
  }

  // Reverse CM -> RCM
  const perm = new Int32Array(n);
  const invPerm = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const oldNode = cmOrder[n - 1 - i];
    perm[i] = oldNode;
    invPerm[oldNode] = i;
  }

  // Compute resulting half-bandwidth
  let bw = 0;
  for (let newI = 0; newI < n; newI++) {
    const oldI = perm[newI];
    const s = A.rowPtr[oldI];
    const e = A.rowPtr[oldI + 1];
    for (let p = s; p < e; p++) {
      const newJ = invPerm[A.colIdx[p]];
      const diff = Math.abs(newI - newJ);
      if (diff > bw) bw = diff;
    }
  }

  return { perm, invPerm, bandwidth: bw };
}

export interface BandedLDLFactor {
  n: number;
  bw: number;
  stride: number;
  /** Lower-band storage: entry (i, j) with 0 <= i - j <= bw at i*stride + (i - j) */
  L: Float64Array;
  D: Float64Array;
  perm: Int32Array;
  invPerm: Int32Array;
}

/**
 * Exact Symmetric Banded LDL^T Factorization with RCM ordering.
 * Returns null if bandwidth exceeds safe memory threshold (caller falls back to PCG).
 */
export function factorizeBandedLDL(A: CSRMatrix): BandedLDLFactor | null {
  const n = A.n;
  if (n === 0) {
    return {
      n: 0,
      bw: 0,
      stride: 1,
      L: new Float64Array(0),
      D: new Float64Array(0),
      perm: new Int32Array(0),
      invPerm: new Int32Array(0),
    };
  }

  const { perm, invPerm, bandwidth: bw } = computeRCMOrdering(A);
  const stride = bw + 1;

  // Guard RAM (< ~96 MB)
  if (n * stride > 11_000_000) {
    return null;
  }

  const L = new Float64Array(n * stride);
  const D = new Float64Array(n);

  // Scatter lower triangle of P A P^T into band storage
  let maxDiag = 0;
  for (let newI = 0; newI < n; newI++) {
    const oldI = perm[newI];
    const s = A.rowPtr[oldI];
    const e = A.rowPtr[oldI + 1];
    const rowBase = newI * stride;
    for (let p = s; p < e; p++) {
      const newJ = invPerm[A.colIdx[p]];
      if (newJ <= newI) {
        L[rowBase + (newI - newJ)] = A.values[p];
        if (newJ === newI) {
          const av = Math.abs(A.values[p]);
          if (av > maxDiag) maxDiag = av;
        }
      }
    }
  }

  const tinyPivot = Math.max(maxDiag * 1e-15, 1e-30);

  // In-place Banded LDL^T (Row-oriented Crout/Cholesky algorithm)
  for (let i = 0; i < n; i++) {
    const jStart = Math.max(0, i - bw);
    const iBase = i * stride;

    for (let j = jStart; j < i; j++) {
      const jBase = j * stride;
      let sum = L[iBase + (i - j)];
      const kStart = Math.max(0, i - bw);
      for (let k = kStart; k < j; k++) {
        sum -= L[iBase + (i - k)] * L[jBase + (j - k)] * D[k];
      }
      L[iBase + (i - j)] = sum / D[j];
    }

    let diagSum = L[iBase];
    for (let k = jStart; k < i; k++) {
      const lik = L[iBase + (i - k)];
      diagSum -= lik * lik * D[k];
    }
    if (Math.abs(diagSum) < tinyPivot) {
      diagSum = diagSum >= 0 ? tinyPivot : -tinyPivot;
    }
    D[i] = diagSum;
    L[iBase] = 1.0;
  }

  return { n, bw, stride, L, D, perm, invPerm };
}

export function solveWithBandedLDL(factor: BandedLDLFactor, rhs: Float64Array): Float64Array {
  const { n, bw, stride, L, D, perm } = factor;
  const y = new Float64Array(n);

  // Permute RHS: y[newI] = rhs[perm[newI]]
  for (let i = 0; i < n; i++) {
    y[i] = rhs[perm[i]];
  }

  // Forward substitution: L z = y (unit lower triangular)
  for (let i = 0; i < n; i++) {
    let sum = y[i];
    const jStart = Math.max(0, i - bw);
    const iBase = i * stride;
    for (let j = jStart; j < i; j++) {
      sum -= L[iBase + (i - j)] * y[j];
    }
    y[i] = sum;
  }

  // Diagonal scaling: z = D^{-1} z
  for (let i = 0; i < n; i++) {
    y[i] /= D[i];
  }

  // Backward substitution: L^T x_perm = z
  for (let i = n - 1; i >= 0; i--) {
    const xi = y[i];
    if (xi === 0) continue;
    const jStart = Math.max(0, i - bw);
    const iBase = i * stride;
    for (let j = jStart; j < i; j++) {
      y[j] -= L[iBase + (i - j)] * xi;
    }
  }

  // Unpermute back to original DOF order
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[perm[i]] = y[i];
  }
  return x;
}

/**
 * Jacobi-Preconditioned Conjugate Gradient fallback for huge-bandwidth meshes.
 */
export function solvePCG(
  A: CSRMatrix,
  rhs: Float64Array,
  tol = 1e-10,
  maxIter = 4000
): { x: Float64Array; iterations: number; converged: boolean } {
  const n = A.n;
  const x = new Float64Array(n);
  const r = Float64Array.from(rhs);
  const invDiag = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    let d = 1.0;
    for (let p = A.rowPtr[i]; p < A.rowPtr[i + 1]; p++) {
      if (A.colIdx[p] === i) {
        d = A.values[p];
        break;
      }
    }
    invDiag[i] = Math.abs(d) > 1e-25 ? 1.0 / d : 1.0;
  }

  const z = new Float64Array(n);
  const pVec = new Float64Array(n);
  const Ap = new Float64Array(n);

  let rhsNorm2 = 0;
  let rz = 0;
  for (let i = 0; i < n; i++) {
    rhsNorm2 += rhs[i] * rhs[i];
    z[i] = invDiag[i] * r[i];
    pVec[i] = z[i];
    rz += r[i] * z[i];
  }
  const rhsNorm = Math.sqrt(rhsNorm2);
  if (rhsNorm < 1e-30) return { x, iterations: 0, converged: true };

  let iter = 0;
  for (; iter < maxIter; iter++) {
    csrMatVec(A, pVec, Ap);
    let pAp = 0;
    for (let i = 0; i < n; i++) pAp += pVec[i] * Ap[i];
    if (Math.abs(pAp) < 1e-35) break;

    const alpha = rz / pAp;
    let rNorm2 = 0;
    for (let i = 0; i < n; i++) {
      x[i] += alpha * pVec[i];
      r[i] -= alpha * Ap[i];
      rNorm2 += r[i] * r[i];
    }
    if (Math.sqrt(rNorm2) <= tol * rhsNorm) {
      return { x, iterations: iter + 1, converged: true };
    }
    let rzNew = 0;
    for (let i = 0; i < n; i++) {
      z[i] = invDiag[i] * r[i];
      rzNew += r[i] * z[i];
    }
    const beta = rzNew / Math.max(Math.abs(rz), 1e-35);
    for (let i = 0; i < n; i++) {
      pVec[i] = z[i] + beta * pVec[i];
    }
    rz = rzNew;
  }
  return { x, iterations: iter, converged: false };
}

export interface LinearSolveResult {
  x: Float64Array;
  solverUsed: string;
  converged: boolean;
  iterations?: number;
}

export function solveLinearSPD(A: CSRMatrix, rhs: Float64Array): LinearSolveResult {
  const factor = factorizeBandedLDL(A);
  if (factor) {
    const x = solveWithBandedLDL(factor, rhs);
    return {
      x,
      solverUsed: `Direct Banded LDLᵀ (RCM bw=${factor.bw})`,
      converged: true,
    };
  }
  const pcg = solvePCG(A, rhs);
  return {
    x: pcg.x,
    solverUsed: `Jacobi-PCG (${pcg.iterations} it)`,
    converged: pcg.converged,
    iterations: pcg.iterations,
  };
}

/**
 * Dense symmetric Jacobi eigensolver for small m×m Rayleigh-Ritz projected matrices.
 * Returns eigenvalues sorted ascending and corresponding column eigenvectors.
 */
function denseSymmetricJacobi(
  A_in: Float64Array,
  m: number
): { values: Float64Array; vectors: Float64Array } {
  const A = Float64Array.from(A_in);
  const V = new Float64Array(m * m);
  for (let i = 0; i < m; i++) V[i * m + i] = 1.0;

  for (let sweep = 0; sweep < 50; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < m; p++) {
      for (let q = p + 1; q < m; q++) {
        const apq = A[p * m + q];
        if (Math.abs(apq) > maxOff) maxOff = Math.abs(apq);
        if (Math.abs(apq) < 1e-15) continue;

        const app = A[p * m + p];
        const aqq = A[q * m + q];
        const tau = (aqq - app) / (2 * apq);
        const t = tau >= 0 ? 1 / (tau + Math.hypot(1, tau)) : -1 / (-tau + Math.hypot(1, tau));
        const c = 1 / Math.hypot(1, t);
        const s = t * c;

        A[p * m + p] = app - t * apq;
        A[q * m + q] = aqq + t * apq;
        A[p * m + q] = 0;
        A[q * m + p] = 0;

        for (let r = 0; r < m; r++) {
          if (r === p || r === q) continue;
          const arp = A[r * m + p];
          const arq = A[r * m + q];
          A[r * m + p] = c * arp - s * arq;
          A[p * m + r] = A[r * m + p];
          A[r * m + q] = s * arp + c * arq;
          A[q * m + r] = A[r * m + q];
        }
        for (let r = 0; r < m; r++) {
          const vrp = V[r * m + p];
          const vrq = V[r * m + q];
          V[r * m + p] = c * vrp - s * vrq;
          V[r * m + q] = s * vrp + c * vrq;
        }
      }
    }
    if (maxOff < 1e-14) break;
  }

  const pairs = Array.from({ length: m }, (_, i) => ({ val: A[i * m + i], idx: i }));
  pairs.sort((a, b) => a.val - b.val);

  const values = new Float64Array(m);
  const vectors = new Float64Array(m * m);
  for (let col = 0; col < m; col++) {
    values[col] = pairs[col].val;
    const srcCol = pairs[col].idx;
    for (let row = 0; row < m; row++) {
      vectors[row * m + col] = V[row * m + srcCol];
    }
  }
  return { values, vectors };
}

/**
 * Solves generalized symmetric positive-definite eigenproblem K φ = λ M φ
 * for the smallest `numModes` eigenvalues using Bathe Shift-Invert Subspace Iteration
 * powered by a single reusable Banded LDL^T factorization of K!
 */
export function solveGeneralizedEigenSPD(
  K: CSRMatrix,
  M: CSRMatrix,
  numModes = 6
): {
  eigenvalues: number[];
  eigenvectors: Float64Array[];
  solverUsed: string;
} {
  const n = K.n;
  if (n === 0) return { eigenvalues: [], eigenvectors: [], solverUsed: 'Subspace Iteration' };

  // Dimensionless O(1) matrix scaling: guarantees machine precision from picogram MEMS to bridges!
  let maxDiagK = 0;
  let maxDiagM = 0;
  for (let i = 0; i < n; i++) {
    for (let p = K.rowPtr[i]; p < K.rowPtr[i + 1]; p++) {
      if (K.colIdx[p] === i) maxDiagK = Math.max(maxDiagK, Math.abs(K.values[p]));
    }
    for (let p = M.rowPtr[i]; p < M.rowPtr[i + 1]; p++) {
      if (M.colIdx[p] === i) maxDiagM = Math.max(maxDiagM, Math.abs(M.values[p]));
    }
  }
  const scaleK = maxDiagK > 1e-30 ? maxDiagK : 1;
  const scaleM = maxDiagM > 1e-30 ? maxDiagM : 1;

  const Kscaled: CSRMatrix = {
    n,
    rowPtr: K.rowPtr,
    colIdx: K.colIdx,
    values: K.values.map((v) => v / scaleK),
  };
  const Mscaled: CSRMatrix = {
    n,
    rowPtr: M.rowPtr,
    colIdx: M.colIdx,
    values: M.values.map((v) => v / scaleM),
  };

  const kReq = Math.min(numModes, n);
  const p = Math.min(n, Math.max(kReq + 6, Math.min(16, kReq * 2 + 2)));

  const factor = factorizeBandedLDL(Kscaled);
  if (!factor) {
    return { eigenvalues: [], eigenvectors: [], solverUsed: 'Bandwidth limit' };
  }

  // Deterministic pseudo-random well-spread initial subspace vectors Q[0..p-1]
  const Q: Float64Array[] = [];
  for (let j = 0; j < p; j++) {
    const v = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      v[i] = Math.sin((i + 1) * (j + 1.37) * 0.6180339) + 0.35 * Math.cos((i + 3) * (j + 2.71));
    }
    Q.push(v);
  }

  const Mq: Float64Array[] = Array.from({ length: p }, () => new Float64Array(n));
  const Z: Float64Array[] = Array.from({ length: p }, () => new Float64Array(n));

  const mOrthonormalize = (vecs: Float64Array[], mVecs: Float64Array[]) => {
    for (let j = 0; j < vecs.length; j++) {
      const vj = vecs[j];
      for (let i = 0; i < j; i++) {
        let dot = 0;
        const mi = mVecs[i];
        for (let r = 0; r < n; r++) dot += vj[r] * mi[r];
        const vi = vecs[i];
        for (let r = 0; r < n; r++) vj[r] -= dot * vi[r];
      }
      csrMatVec(Mscaled, vj, mVecs[j]);
      let norm2 = 0;
      for (let r = 0; r < n; r++) norm2 += vj[r] * mVecs[j][r];
      const invNorm = norm2 > 1e-40 ? 1 / Math.sqrt(norm2) : 0;
      for (let r = 0; r < n; r++) {
        vj[r] *= invNorm;
        mVecs[j][r] *= invNorm;
      }
    }
  };

  mOrthonormalize(Q, Mq);

  let latestLambdas = new Float64Array(p);
  const maxSubIter = 18;

  for (let iter = 0; iter < maxSubIter; iter++) {
    for (let j = 0; j < p; j++) {
      Z[j] = solveWithBandedLDL(factor, Mq[j]);
    }

    const Mz: Float64Array[] = Array.from({ length: p }, () => new Float64Array(n));
    const Y: Float64Array[] = Mq.map((v) => Float64Array.from(v));

    for (let j = 0; j < p; j++) {
      const zj = Z[j];
      const yj = Y[j];
      for (let i = 0; i < j; i++) {
        let dot = 0;
        const mzi = Mz[i];
        for (let r = 0; r < n; r++) dot += zj[r] * mzi[r];
        const zi = Z[i];
        const yi = Y[i];
        for (let r = 0; r < n; r++) {
          zj[r] -= dot * zi[r];
          yj[r] -= dot * yi[r];
        }
      }
      csrMatVec(Mscaled, zj, Mz[j]);
      let norm2 = 0;
      for (let r = 0; r < n; r++) norm2 += zj[r] * Mz[j][r];
      const invNorm = norm2 > 1e-40 ? 1 / Math.sqrt(norm2) : 0;
      for (let r = 0; r < n; r++) {
        zj[r] *= invNorm;
        yj[r] *= invNorm;
        Mz[j][r] *= invNorm;
      }
    }

    const Kproj = new Float64Array(p * p);
    for (let a = 0; a < p; a++) {
      for (let b = a; b < p; b++) {
        let sum = 0;
        const za = Z[a];
        const yb = Y[b];
        for (let r = 0; r < n; r++) sum += za[r] * yb[r];
        Kproj[a * p + b] = sum;
        Kproj[b * p + a] = sum;
      }
    }

    const { values, vectors } = denseSymmetricJacobi(Kproj, p);

    for (let j = 0; j < p; j++) {
      const qNew = new Float64Array(n);
      const mqNew = new Float64Array(n);
      for (let a = 0; a < p; a++) {
        const coeff = vectors[a * p + j];
        if (coeff === 0) continue;
        const za = Z[a];
        const mza = Mz[a];
        for (let r = 0; r < n; r++) {
          qNew[r] += coeff * za[r];
          mqNew[r] += coeff * mza[r];
        }
      }
      Q[j] = qNew;
      Mq[j] = mqNew;
    }

    let maxRelDiff = 0;
    if (iter > 2) {
      for (let j = 0; j < kReq; j++) {
        const prev = latestLambdas[j];
        const curr = values[j];
        const diff = Math.abs(curr - prev) / Math.max(Math.abs(curr), 1e-12);
        if (diff > maxRelDiff) maxRelDiff = diff;
      }
    }
    latestLambdas = values;
    if (iter > 4 && maxRelDiff < 1e-7) break;
  }

  const lambdaScale = scaleK / scaleM;
  const eigenvalues: number[] = [];
  const eigenvectors: Float64Array[] = [];
  for (let j = 0; j < kReq; j++) {
    eigenvalues.push(Math.max(0, latestLambdas[j] * lambdaScale));
    eigenvectors.push(Q[j]);
  }

  return {
    eigenvalues,
    eigenvectors,
    solverUsed: `Shift-Invert Subspace Iteration (LDLᵀ bw=${factor.bw})`,
  };
}
