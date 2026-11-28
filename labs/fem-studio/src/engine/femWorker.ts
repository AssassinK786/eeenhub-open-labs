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
import { generate3DMesh, solveFem3D } from './fem3dSolver';
import { runConvergenceStudy, solveFem } from './femSolvers';
import { generateMesh } from './mesher';

export type WorkerRequest =
  | {
      id: number;
      type: 'solve';
      scene: FemScene;
      density: MeshDensity;
      order: ElementOrder;
      extraSeedPoints: Point2D[];
      refinementLevel: number;
    }
  | {
      id: number;
      type: 'convergence';
      scene: FemScene;
      order: ElementOrder;
    }
  | {
      id: number;
      type: 'solve3d';
      scene: Fem3DScene;
      resolution: 'coarse' | 'medium' | 'fine';
    };

export type WorkerResponse =
  | {
      id: number;
      type: 'progress';
      pct: number;
      stageEn: string;
      stageTr: string;
    }
  | {
      id: number;
      type: 'solve_done';
      mesh: FemMesh;
      solution: FemSolution;
    }
  | {
      id: number;
      type: 'solve3d_done';
      mesh: Fem3DMesh;
      solution: Fem3DSolution;
    }
  | {
      id: number;
      type: 'convergence_done';
      points: ConvergencePoint[];
      metricLabel: string;
      metricUnit: string;
    }
  | {
      id: number;
      type: 'error';
      message: string;
    };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  const emitProgress = (pct: number, stageEn: string, stageTr: string) => {
    const msg: WorkerResponse = { id: req.id, type: 'progress', pct, stageEn, stageTr };
    self.postMessage(msg);
  };

  try {
    if (req.type === 'solve') {
      const mesh = generateMesh(req.scene, {
        density: req.density,
        order: req.order,
        extraSeedPoints: req.extraSeedPoints,
        refinementLevel: req.refinementLevel,
        onProgress: emitProgress,
      });
      const solution = solveFem(req.scene, mesh, emitProgress);
      emitProgress(100, 'Complete', 'Tamamlandı');
      const done: WorkerResponse = { id: req.id, type: 'solve_done', mesh, solution };
      self.postMessage(done);
    } else if (req.type === 'convergence') {
      const res = runConvergenceStudy(req.scene, req.order, emitProgress);
      const done: WorkerResponse = {
        id: req.id,
        type: 'convergence_done',
        points: res.points,
        metricLabel: res.metricLabel,
        metricUnit: res.metricUnit,
      };
      self.postMessage(done);
    } else if (req.type === 'solve3d') {
      const mesh = generate3DMesh(req.scene, req.resolution, emitProgress);
      const solution = solveFem3D(req.scene, mesh, emitProgress);
      emitProgress(100, 'Complete', 'Tamamlandı');
      const done: WorkerResponse = { id: req.id, type: 'solve3d_done', mesh, solution };
      self.postMessage(done);
    }
  } catch (err) {
    const msg: WorkerResponse = {
      id: req.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(msg);
  }
};
