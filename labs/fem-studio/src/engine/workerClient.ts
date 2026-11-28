import {
  ConvergencePoint,
  ElementOrder,
  FemMesh,
  FemScene,
  FemSolution,
  MeshDensity,
  Point2D,
} from '../types/fem';
import { Fem3DMesh, Fem3DScene, Fem3DSolution } from '../types/fem3d';
import type { WorkerRequest, WorkerResponse } from './femWorker';

export interface SolveProgressState {
  active: boolean;
  pct: number;
  stageEn: string;
  stageTr: string;
}

class FemWorkerManager {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      onProgress?: (p: SolveProgressState) => void;
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
    }
  >();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./femWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const msg = e.data;
        const entry = this.pending.get(msg.id);
        if (!entry) return;

        if (msg.type === 'progress') {
          entry.onProgress?.({
            active: msg.pct < 100,
            pct: msg.pct,
            stageEn: msg.stageEn,
            stageTr: msg.stageTr,
          });
        } else if (msg.type === 'solve_done') {
          this.pending.delete(msg.id);
          entry.resolve({ mesh: msg.mesh, solution: msg.solution });
        } else if (msg.type === 'solve3d_done') {
          this.pending.delete(msg.id);
          entry.resolve({ mesh: msg.mesh, solution: msg.solution });
        } else if (msg.type === 'convergence_done') {
          this.pending.delete(msg.id);
          entry.resolve({
            points: msg.points,
            metricLabel: msg.metricLabel,
            metricUnit: msg.metricUnit,
          });
        } else if (msg.type === 'error') {
          this.pending.delete(msg.id);
          entry.reject(new Error(msg.message));
        }
      };
      this.worker.onerror = (err) => {
        for (const entry of this.pending.values()) {
          entry.reject(new Error(err.message || 'FEM Worker error'));
        }
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  runSolve(
    params: {
      scene: FemScene;
      density: MeshDensity;
      order: ElementOrder;
      extraSeedPoints: Point2D[];
      refinementLevel: number;
    },
    onProgress?: (p: SolveProgressState) => void
  ): { jobId: number; promise: Promise<{ mesh: FemMesh; solution: FemSolution }> } {
    const id = this.nextId++;
    const worker = this.ensureWorker();
    const promise = new Promise<{ mesh: FemMesh; solution: FemSolution }>((resolve, reject) => {
      this.pending.set(id, {
        onProgress,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
    });
    const req: WorkerRequest = { id, type: 'solve', ...params };
    worker.postMessage(req);
    return { jobId: id, promise };
  }

  runConvergence(
    scene: FemScene,
    order: ElementOrder,
    onProgress?: (p: SolveProgressState) => void
  ): Promise<{ points: ConvergencePoint[]; metricLabel: string; metricUnit: string }> {
    const id = this.nextId++;
    const worker = this.ensureWorker();
    const promise = new Promise<{
      points: ConvergencePoint[];
      metricLabel: string;
      metricUnit: string;
    }>((resolve, reject) => {
      this.pending.set(id, {
        onProgress,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
    });
    const req: WorkerRequest = { id, type: 'convergence', scene, order };
    worker.postMessage(req);
    return promise;
  }

  runSolve3D(
    scene: Fem3DScene,
    resolution: 'coarse' | 'medium' | 'fine',
    onProgress?: (p: SolveProgressState) => void
  ): { jobId: number; promise: Promise<{ mesh: Fem3DMesh; solution: Fem3DSolution }> } {
    const id = this.nextId++;
    const worker = this.ensureWorker();
    const promise = new Promise<{ mesh: Fem3DMesh; solution: Fem3DSolution }>((resolve, reject) => {
      this.pending.set(id, {
        onProgress,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
    });
    const req: WorkerRequest = { id, type: 'solve3d', scene, resolution };
    worker.postMessage(req);
    return { jobId: id, promise };
  }
}

export const femWorkerClient = new FemWorkerManager();
