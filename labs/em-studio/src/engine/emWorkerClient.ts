import {
  EmPort,
  EmShape,
  Fdtd3DResult,
  SimDomain,
  SubstrateStackup,
  VnaSweepResult,
} from '../types/em';
import type { EmWorkerRequest, EmWorkerResponse } from './emWorker';

export interface EmProgressState {
  active: boolean;
  pct: number;
  stageEn: string;
  stageTr: string;
}

class EmWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      onProgress?: (p: EmProgressState) => void;
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
    }
  >();

  private ensure(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./emWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<EmWorkerResponse>) => {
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
        } else if (msg.type === 'vna_done' || msg.type === 'fdtd3d_done') {
          this.pending.delete(msg.id);
          entry.resolve(msg.result);
        } else if (msg.type === 'error') {
          this.pending.delete(msg.id);
          entry.reject(new Error(msg.message));
        }
      };
      this.worker.onerror = (err) => {
        for (const entry of this.pending.values()) {
          entry.reject(new Error(err.message || 'EM Worker error'));
        }
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  runVna(
    domain: SimDomain,
    stackup: SubstrateStackup,
    shapes: EmShape[],
    ports: EmPort[],
    numFreqPoints = 121,
    numSteps = 640,
    onProgress?: (p: EmProgressState) => void
  ): { jobId: number; promise: Promise<VnaSweepResult> } {
    const id = this.nextId++;
    const w = this.ensure();
    const promise = new Promise<VnaSweepResult>((resolve, reject) => {
      this.pending.set(id, { onProgress, resolve: resolve as (v: unknown) => void, reject });
    });
    const req: EmWorkerRequest = {
      id,
      type: 'vna',
      domain,
      stackup,
      shapes,
      ports,
      numFreqPoints,
      numSteps,
    };
    w.postMessage(req);
    return { jobId: id, promise };
  }

  runFdtd3D(
    domain: SimDomain,
    stackup: SubstrateStackup,
    shapes: EmShape[],
    ports: EmPort[],
    options: { nx: number; ny: number; nz: number; steps: number },
    onProgress?: (p: EmProgressState) => void
  ): Promise<Fdtd3DResult> {
    const id = this.nextId++;
    const w = this.ensure();
    const promise = new Promise<Fdtd3DResult>((resolve, reject) => {
      this.pending.set(id, { onProgress, resolve: resolve as (v: unknown) => void, reject });
    });
    const req: EmWorkerRequest = { id, type: 'fdtd3d', domain, stackup, shapes, ports, options };
    w.postMessage(req);
    return promise;
  }
}

export const emWorkerClient = new EmWorkerClient();
