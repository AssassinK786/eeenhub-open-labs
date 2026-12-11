import type {
  GmIdSweepResult,
  NgspiceAcBodeResult,
  NgspiceDcSweepResult,
  NgspiceExecResult,
  NgspiceMonteCarloResult,
  NgspiceNoiseResult,
  NgspicePvtResult,
  NgspiceRfNetworkResult,
  NgspiceTranResult,
  runNgspiceAcBode,
  runNgspiceDcOp,
  runNgspiceDcSweep,
  runNgspiceGmIdSweep,
  runNgspiceMonteCarlo,
  runNgspiceNoise,
  runNgspicePvtCorners,
  runNgspiceRfNetwork,
  runNgspiceTransient,
} from './ngspiceCore';
import type { DcOpResult } from './spiceSimulator';

export type NgspiceWorkerState = 'idle' | 'loading' | 'ready' | 'running' | 'error';

export class NgspiceAbortedError extends Error {
  constructor(message = 'ngspice simulation paused or cancelled') {
    super(message);
    this.name = 'NgspiceAbortedError';
  }
}

export function isNgspiceAbortedError(err: unknown): boolean {
  return err instanceof NgspiceAbortedError || (err instanceof Error && err.name === 'NgspiceAbortedError');
}

export interface NgspiceStatusEvent {
  state: NgspiceWorkerState;
  pct: number;
  error?: string;
}

type PendingResolver = {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
};

class NgspiceWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingResolver>();
  private statusListeners = new Set<(ev: NgspiceStatusEvent) => void>();
  private currentStatus: NgspiceStatusEvent = { state: 'idle', pct: 0 };

  getStatus(): NgspiceStatusEvent {
    return this.currentStatus;
  }

  subscribeStatus(listener: (ev: NgspiceStatusEvent) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.currentStatus);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(ev: NgspiceStatusEvent): void {
    this.currentStatus = ev;
    for (const fn of this.statusListeners) {
      fn(ev);
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not available in this environment.');
    }
    const w = new Worker(new URL('./ngspice.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'status') {
        this.emitStatus({
          state: msg.state as NgspiceWorkerState,
          pct: typeof msg.pct === 'number' ? msg.pct : 0,
          error: msg.error,
        });
        return;
      }
      if (msg.type === 'result' && typeof msg.id === 'number') {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.data);
        else p.reject(new Error(msg.error || 'ngspice-46 simulation error'));
      }
    };
    w.onerror = (err) => {
      const message = err.message || 'ngspice-46 Web Worker failed to load.';
      this.emitStatus({ state: 'error', pct: 0, error: message });
      for (const [, p] of this.pending) {
        p.reject(new Error(message));
      }
      this.pending.clear();
      w.terminate();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  private call<T>(cmd: string, payload?: unknown): Promise<T> {
    const w = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      w.postMessage(payload !== undefined ? { id, cmd, payload } : { id, cmd });
    });
  }

  warmup(): Promise<{ ready: boolean }> {
    if (this.currentStatus.state === 'idle') {
      this.emitStatus({ state: 'loading', pct: 10 });
    }
    return this.call<{ ready: boolean }>('warmup');
  }

  runOp(payload: Parameters<typeof runNgspiceDcOp>[1]): Promise<DcOpResult> {
    return this.call<DcOpResult>('op', payload);
  }

  runDcSweep(payload: Parameters<typeof runNgspiceDcSweep>[1]): Promise<NgspiceDcSweepResult> {
    return this.call<NgspiceDcSweepResult>('dc', payload);
  }

  runAcBode(payload: Parameters<typeof runNgspiceAcBode>[1]): Promise<NgspiceAcBodeResult> {
    return this.call<NgspiceAcBodeResult>('ac', payload);
  }

  runTransient(payload: Parameters<typeof runNgspiceTransient>[1]): Promise<NgspiceTranResult> {
    return this.call<NgspiceTranResult>('tran', payload);
  }

  runNoise(payload: Parameters<typeof runNgspiceNoise>[1]): Promise<NgspiceNoiseResult> {
    return this.call<NgspiceNoiseResult>('noise', payload);
  }

  runGmIdSweep(payload: Parameters<typeof runNgspiceGmIdSweep>[1]): Promise<GmIdSweepResult> {
    return this.call<GmIdSweepResult>('gmid', payload);
  }

  runPvtCorners(
    payload: Omit<Parameters<typeof runNgspicePvtCorners>[1], 'onProgress'>
  ): Promise<NgspicePvtResult> {
    return this.call<NgspicePvtResult>('pvt', payload);
  }

  runMonteCarlo(
    payload: Parameters<typeof runNgspiceMonteCarlo>[1]
  ): Promise<NgspiceMonteCarloResult> {
    return this.call<NgspiceMonteCarloResult>('mc', payload);
  }

  runRfNetwork(
    payload: Parameters<typeof runNgspiceRfNetwork>[1]
  ): Promise<NgspiceRfNetworkResult> {
    return this.call<NgspiceRfNetworkResult>('rf', payload);
  }

  runRaw(netlist: string, outputFiles?: string[]): Promise<NgspiceExecResult> {
    return this.call<NgspiceExecResult>('raw', { netlist, outputFiles });
  }

  /**
   * Immediately terminates any in-flight ngspice-46 Web Worker simulation (e.g. when entering
   * 3D Explorer, 3D Silicon Stack, or another full-screen view) so background WASM solves do not
   * compete with WebGL rendering. If the worker is already warm and idle (zero pending jobs), it is
   * kept ready at 0% CPU.
   */
  abortPendingRuns(reason = 'Paused background SPICE simulation'): boolean {
    const isBusy =
      this.pending.size > 0 ||
      this.currentStatus.state === 'running' ||
      this.currentStatus.state === 'loading';
    if (!isBusy) return false;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    const err = new NgspiceAbortedError(reason);
    for (const [, p] of this.pending) {
      p.reject(err);
    }
    this.pending.clear();
    this.emitStatus({ state: 'idle', pct: 0 });
    return true;
  }
}

export const ngspiceClient = new NgspiceWorkerClient();
