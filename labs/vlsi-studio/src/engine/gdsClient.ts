import {
  CellDefinition,
  CellInstance,
  LayoutBox,
  LayoutLabel,
  TechFile,
} from '../types/vlsi';
import {
  compressGdsBufferToGzip,
  decompressGdsBufferIfGzip,
  exportGdsFile,
  GdsExportResult,
  GdsImportOptions,
  GdsImportResult,
  GdsInspectResult,
  GdsProgressCallback,
  GdsProgressEvent,
  importGdsStream,
  inspectGdsStream,
  isGzipBuffer,
  ParsedGdsStream,
  parseGdsStream,
} from './gdsExporter';

export interface GdsLoadInspectResult {
  inspect: GdsInspectResult;
  fileByteLength: number;
  uncompressedByteLength: number;
  wasGzip: boolean;
  parseMs: number;
}

export class GdsAbortedError extends Error {
  constructor(message = 'GDSII operation cancelled') {
    super(message);
    this.name = 'GdsAbortedError';
  }
}

export function isGdsAbortedError(err: unknown): boolean {
  return (
    err instanceof GdsAbortedError ||
    (err instanceof Error && err.name === 'GdsAbortedError')
  );
}

interface PendingJob {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: GdsProgressCallback;
}

class GdsWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingJob>();

  // Main-thread fallback cache when Web Workers are unavailable (e.g., SSR/Node)
  private fallbackSessionId: string | null = null;
  private fallbackParsed: ParsedGdsStream | null = null;

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;

    const w = new Worker(new URL('./gds.worker.ts', import.meta.url), {
      type: 'module',
    });

    w.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || typeof msg.id !== 'number') return;
      const job = this.pending.get(msg.id);
      if (!job) return;

      if (msg.type === 'progress') {
        job.onProgress?.(msg.event as GdsProgressEvent);
        return;
      }

      if (msg.type === 'result') {
        this.pending.delete(msg.id);
        if (msg.ok) {
          job.resolve(msg.data);
        } else {
          job.reject(new Error(msg.error || 'GDSII worker error'));
        }
      }
    };

    w.onerror = (err) => {
      const message = err.message || 'GDSII Web Worker encountered an unexpected error.';
      for (const [, job] of this.pending) {
        job.reject(new Error(message));
      }
      this.pending.clear();
      w.terminate();
      if (this.worker === w) {
        this.worker = null;
      }
    };

    this.worker = w;
    return w;
  }

  private callWorker<T>(
    payload: Record<string, unknown>,
    onProgress?: GdsProgressCallback
  ): Promise<T> {
    const w = this.ensureWorker();
    if (!w) {
      return Promise.reject(new Error('Web Worker unavailable'));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        onProgress,
      });
      w.postMessage({ id, ...payload });
    });
  }

  async loadAndInspect(
    params: {
      sessionId: string;
      file?: File;
      buffer?: ArrayBuffer;
      fileName: string;
      tech: TechFile;
      selectedCellName?: string;
    },
    onProgress?: GdsProgressCallback
  ): Promise<GdsLoadInspectResult> {
    if (typeof Worker !== 'undefined') {
      return this.callWorker<GdsLoadInspectResult>(
        {
          cmd: 'load_and_inspect',
          sessionId: params.sessionId,
          file: params.file,
          buffer: params.buffer,
          fileName: params.fileName,
          tech: params.tech,
          selectedCellName: params.selectedCellName,
        },
        onProgress
      );
    }

    // Fallback when Worker is unavailable
    const t0 = performance.now();
    const rawBuf = params.file ? await params.file.arrayBuffer() : params.buffer!;
    const fileByteLength = rawBuf.byteLength;
    const wasGzip = isGzipBuffer(rawBuf);
    const gdsBuf = wasGzip ? await decompressGdsBufferIfGzip(rawBuf, onProgress) : rawBuf;
    const baseName =
      params.fileName
        .replace(/\.(gds2?|gdsii)(\.gz)?$/i, '')
        .replace(/\.gz$/i, '')
        .replace(/[^A-Za-z0-9_]/g, '_') || 'GDS_CELL';
    const parsed = parseGdsStream(gdsBuf, baseName, onProgress);
    this.fallbackSessionId = params.sessionId;
    this.fallbackParsed = parsed;
    const inspect = inspectGdsStream(parsed, params.tech, params.selectedCellName, onProgress);
    return {
      inspect,
      fileByteLength,
      uncompressedByteLength: gdsBuf.byteLength,
      wasGzip,
      parseMs: Math.round(performance.now() - t0),
    };
  }

  async reinspect(params: {
    sessionId: string;
    tech: TechFile;
    selectedCellName?: string;
  }): Promise<GdsInspectResult> {
    if (typeof Worker !== 'undefined') {
      return this.callWorker<GdsInspectResult>({
        cmd: 'reinspect',
        sessionId: params.sessionId,
        tech: params.tech,
        selectedCellName: params.selectedCellName,
      });
    }
    if (!this.fallbackParsed || this.fallbackSessionId !== params.sessionId) {
      throw new Error('GDSII session expired — please reopen the file.');
    }
    return inspectGdsStream(this.fallbackParsed, params.tech, params.selectedCellName);
  }

  async importCached(
    params: {
      sessionId: string;
      tech: TechFile;
      options: GdsImportOptions;
    },
    onProgress?: GdsProgressCallback
  ): Promise<GdsImportResult> {
    if (typeof Worker !== 'undefined') {
      return this.callWorker<GdsImportResult>(
        {
          cmd: 'import',
          sessionId: params.sessionId,
          tech: params.tech,
          options: params.options,
        },
        onProgress
      );
    }
    if (!this.fallbackParsed || this.fallbackSessionId !== params.sessionId) {
      throw new Error('GDSII session expired — please reopen the file.');
    }
    return importGdsStream(this.fallbackParsed, params.tech, params.options, onProgress);
  }

  async exportGds(
    params: {
      cellName: string;
      boxes: LayoutBox[];
      labels: LayoutLabel[];
      tech: TechFile;
      instances?: CellInstance[];
      cellLibrary?: Record<string, CellDefinition>;
      gzip?: boolean;
    },
    onProgress?: GdsProgressCallback
  ): Promise<GdsExportResult> {
    if (typeof Worker !== 'undefined') {
      return this.callWorker<GdsExportResult>(
        {
          cmd: 'export',
          cellName: params.cellName,
          boxes: params.boxes,
          labels: params.labels,
          tech: params.tech,
          instances: params.instances,
          cellLibrary: params.cellLibrary,
          gzip: params.gzip,
        },
        onProgress
      );
    }

    const res = exportGdsFile(
      params.cellName,
      params.boxes,
      params.labels,
      params.tech,
      params.instances,
      params.cellLibrary,
      onProgress
    );
    if (params.gzip) {
      const gzBytes = await compressGdsBufferToGzip(res.bytes, onProgress);
      return { ...res, bytes: gzBytes, fileName: `${res.fileName}.gz` };
    }
    return res;
  }

  release(sessionId?: string): void {
    if (!sessionId || this.fallbackSessionId === sessionId) {
      this.fallbackParsed = null;
      this.fallbackSessionId = null;
    }
    if (!this.worker) return;
    const id = this.nextId++;
    this.worker.postMessage({ id, cmd: 'release', sessionId });
  }

  /** Immediately terminates any running GDSII worker task (instant Cancel even on 100+ MB files). */
  cancel(reason?: string): void {
    const abortErr = new GdsAbortedError(reason);
    for (const [, job] of this.pending) {
      job.reject(abortErr);
    }
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.fallbackParsed = null;
    this.fallbackSessionId = null;
  }
}

export const gdsClient = new GdsWorkerClient();
