import {
  EmPort,
  EmShape,
  Fdtd3DResult,
  SimDomain,
  SubstrateStackup,
  VnaSweepResult,
} from '../types/em';
import { runFdtd3DSolver } from './fdtd3d';
import { runVnaSweep2D } from './rfAnalytics';

export type EmWorkerRequest =
  | {
      id: number;
      type: 'vna';
      domain: SimDomain;
      stackup: SubstrateStackup;
      shapes: EmShape[];
      ports: EmPort[];
      numFreqPoints: number;
      numSteps: number;
    }
  | {
      id: number;
      type: 'fdtd3d';
      domain: SimDomain;
      stackup: SubstrateStackup;
      shapes: EmShape[];
      ports: EmPort[];
      options: { nx: number; ny: number; nz: number; steps: number };
    };

export type EmWorkerResponse =
  | { id: number; type: 'progress'; pct: number; stageEn: string; stageTr: string }
  | { id: number; type: 'vna_done'; result: VnaSweepResult }
  | { id: number; type: 'fdtd3d_done'; result: Fdtd3DResult }
  | { id: number; type: 'error'; message: string };

self.onmessage = (e: MessageEvent<EmWorkerRequest>) => {
  const req = e.data;
  const emit = (pct: number, stageEn: string, stageTr: string) => {
    const msg: EmWorkerResponse = { id: req.id, type: 'progress', pct, stageEn, stageTr };
    self.postMessage(msg);
  };

  try {
    if (req.type === 'vna') {
      const result = runVnaSweep2D(
        req.domain,
        req.stackup,
        req.shapes,
        req.ports,
        req.numFreqPoints,
        req.numSteps,
        emit
      );
      self.postMessage({ id: req.id, type: 'vna_done', result } satisfies EmWorkerResponse);
    } else if (req.type === 'fdtd3d') {
      const result = runFdtd3DSolver(
        req.domain,
        req.stackup,
        req.shapes,
        req.ports,
        req.options,
        emit
      );
      self.postMessage({ id: req.id, type: 'fdtd3d_done', result } satisfies EmWorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies EmWorkerResponse);
  }
};
