import type { VerilogSourceFile, YosysSynthesisOutput } from './yosysCore';

export type YosysWorkerState = 'idle' | 'loading' | 'ready' | 'running' | 'error';

export interface YosysStatusEvent {
  state: YosysWorkerState;
  pct: number;
  stage?: string;
  loadedBytes?: number;
  totalBytes?: number;
  error?: string;
}

export class YosysAbortedError extends Error {
  constructor(message = 'Yosys synthesis cancelled') {
    super(message);
    this.name = 'YosysAbortedError';
  }
}

export function isYosysAbortedError(err: unknown): boolean {
  return (
    err instanceof YosysAbortedError ||
    (err instanceof Error && err.name === 'YosysAbortedError')
  );
}

type PendingResolver = {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
};

class YosysWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingResolver>();
  private statusListeners = new Set<(ev: YosysStatusEvent) => void>();
  private currentStatus: YosysStatusEvent = { state: 'idle', pct: 0 };
  private hasLoadedOnce = false;

  getStatus(): YosysStatusEvent {
    return this.currentStatus;
  }

  isWasmLoaded(): boolean {
    return this.hasLoadedOnce && this.worker !== null;
  }

  subscribeStatus(listener: (ev: YosysStatusEvent) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.currentStatus);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(ev: YosysStatusEvent): void {
    this.currentStatus = ev;
    if (ev.state === 'ready') {
      this.hasLoadedOnce = true;
    }
    for (const fn of this.statusListeners) {
      fn(ev);
    }
  }

  private resolveAssetBaseUrl(): string {
    if (typeof window !== 'undefined' && window.location?.href) {
      return new URL('./', window.location.href).href;
    }
    return './';
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not available in this environment.');
    }
    const w = new Worker(new URL('./yosys.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'status') {
        this.emitStatus({
          state: msg.state as YosysWorkerState,
          pct: typeof msg.pct === 'number' ? msg.pct : 0,
          stage: msg.stage,
          loadedBytes: msg.loadedBytes,
          totalBytes: msg.totalBytes,
          error: msg.error,
        });
        return;
      }
      if (msg.type === 'result' && typeof msg.id === 'number') {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.ok) {
          p.resolve(msg.data);
        } else {
          // If WASM runtime failed before becoming ready, reset worker so user retries cleanly
          if (!this.hasLoadedOnce && this.worker) {
            this.worker.terminate();
            this.worker = null;
          }
          p.reject(new Error(msg.error || 'Yosys WASM synthesis error'));
        }
      }
    };
    w.onerror = (err) => {
      const message = err.message || 'Yosys WASM Web Worker failed to load.';
      this.emitStatus({ state: 'error', pct: 0, error: message });
      for (const [, p] of this.pending) {
        p.reject(new Error(message));
      }
      this.pending.clear();
      w.terminate();
      this.worker = null;
      this.hasLoadedOnce = false;
    };
    this.worker = w;
    return w;
  }

  private call<T>(cmd: string, payload: Record<string, unknown>): Promise<T> {
    const w = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      w.postMessage({ id, cmd, payload });
    });
  }

  warmup(): Promise<{ ready: boolean }> {
    if (!this.hasLoadedOnce) {
      this.emitStatus({
        state: 'loading',
        pct: 1,
        stage: 'Initializing Yosys WASM worker',
      });
    }
    return this.call<{ ready: boolean }>('warmup', {
      assetBaseUrl: this.resolveAssetBaseUrl(),
    });
  }

  synthesize(
    code: string,
    customTopName?: string,
    options?: { autoSanitize?: boolean; files?: VerilogSourceFile[] }
  ): Promise<YosysSynthesisOutput> {
    if (!this.hasLoadedOnce) {
      this.emitStatus({
        state: 'loading',
        pct: 1,
        stage: 'Downloading Yosys WASM binary',
      });
    } else {
      this.emitStatus({
        state: 'running',
        pct: 20,
        stage: 'Running Yosys synthesis',
      });
    }
    return this.call<YosysSynthesisOutput>('synthesize', {
      assetBaseUrl: this.resolveAssetBaseUrl(),
      code,
      files: options?.files,
      customTopName,
      autoSanitize: options?.autoSanitize ?? true,
    });
  }

  abort(reason = 'Cancelled Yosys synthesis'): boolean {
    const isBusy =
      this.pending.size > 0 ||
      this.currentStatus.state === 'running' ||
      this.currentStatus.state === 'loading';
    if (!isBusy) return false;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.hasLoadedOnce = false;
    const err = new YosysAbortedError(reason);
    for (const [, p] of this.pending) {
      p.reject(err);
    }
    this.pending.clear();
    this.emitStatus({ state: 'idle', pct: 0 });
    return true;
  }
}

export const yosysClient = new YosysWorkerClient();
