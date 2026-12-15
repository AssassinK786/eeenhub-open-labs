/// <reference lib="webworker" />
import {
  runYosysSynthesis,
  type RunYosysFn,
  type VerilogSourceFile,
  type YosysSynthesisOutput,
} from './yosysCore';

type WorkerRequest =
  | { id: number; cmd: 'warmup'; payload: { assetBaseUrl: string } }
  | {
      id: number;
      cmd: 'synthesize';
      payload: {
        assetBaseUrl: string;
        code: string;
        files?: VerilogSourceFile[];
        customTopName?: string;
        autoSanitize?: boolean;
      };
    };

let cachedRunYosys: RunYosysFn | null = null;
let loadingPromise: Promise<RunYosysFn> | null = null;

/**
 * Ensures WebAssembly.compileStreaming / instantiateStreaming gracefully fall back
 * to ArrayBuffer compilation whenever a static web host (e.g. shared cPanel/Apache)
 * serves .wasm binaries with Content-Type: application/octet-stream instead of application/wasm.
 */
function installWasmMimeSafeStreaming(): void {
  const wa = globalThis.WebAssembly;
  if (!wa) return;
  const g = wa as unknown as { __vlsiMimeSafePatched?: boolean };
  if (g.__vlsiMimeSafePatched) return;
  g.__vlsiMimeSafePatched = true;

  if (typeof wa.compileStreaming === 'function') {
    const origCompileStreaming = wa.compileStreaming.bind(wa);
    wa.compileStreaming = async (source: Response | PromiseLike<Response>) => {
      const resp = await source;
      if (!resp.ok) {
        throw new Error(`Failed to fetch WebAssembly module (HTTP ${resp.status})`);
      }
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/wasm')) {
        return origCompileStreaming(resp);
      }
      const buf = await resp.arrayBuffer();
      return wa.compile(buf);
    };
  }

  if (typeof wa.instantiateStreaming === 'function') {
    const origInstantiateStreaming = wa.instantiateStreaming.bind(wa);
    wa.instantiateStreaming = async (
      source: Response | PromiseLike<Response>,
      importObject?: WebAssembly.Imports
    ) => {
      const resp = await source;
      if (!resp.ok) {
        throw new Error(`Failed to fetch WebAssembly module (HTTP ${resp.status})`);
      }
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/wasm')) {
        return origInstantiateStreaming(resp, importObject);
      }
      const buf = await resp.arrayBuffer();
      return wa.instantiate(buf, importObject);
    };
  }
}

async function ensureYosysRuntime(assetBaseUrl: string): Promise<RunYosysFn> {
  if (cachedRunYosys) return cachedRunYosys;
  installWasmMimeSafeStreaming();
  if (!loadingPromise) {
    const bundleUrl = new URL('yowasp-yosys/bundle.js', assetBaseUrl).href;
    self.postMessage({
      type: 'status',
      state: 'loading',
      pct: 2,
      stage: 'Downloading Yosys WASM runtime',
      loadedBytes: 0,
      totalBytes: 40_000_000,
    });
    loadingPromise = import(/* @vite-ignore */ bundleUrl)
      .then((mod: { runYosys?: RunYosysFn }) => {
        if (!mod || typeof mod.runYosys !== 'function') {
          throw new Error('Failed to initialize @yowasp/yosys bundle.');
        }
        cachedRunYosys = mod.runYosys;
        return mod.runYosys;
      })
      .catch((err) => {
        loadingPromise = null;
        throw err;
      });
  }
  return loadingPromise;
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    const runYosysFn = await ensureYosysRuntime(req.payload.assetBaseUrl);

    let lastProgressSentAt = 0;
    const handleFetchProgress = (p: { totalLength: number; doneLength: number }) => {
      const now = performance.now();
      const total = p.totalLength || 40_000_000;
      const done = Math.min(p.doneLength || 0, total);
      const pct = Math.min(98, Math.max(3, Math.round((done / total) * 100)));
      if (now - lastProgressSentAt > 60 || pct >= 98) {
        lastProgressSentAt = now;
        self.postMessage({
          type: 'status',
          state: 'loading',
          pct,
          stage: 'Downloading Yosys WASM binary',
          loadedBytes: done,
          totalBytes: total,
        });
      }
    };

    if (req.cmd === 'warmup') {
      await runYosysFn(['-V'], {}, { fetchProgress: handleFetchProgress });
      self.postMessage({ type: 'status', state: 'ready', pct: 100, stage: 'Yosys WASM ready' });
      self.postMessage({ type: 'result', id: req.id, ok: true, data: { ready: true } });
      return;
    }

    if (req.cmd === 'synthesize') {
      const data: YosysSynthesisOutput = await runYosysSynthesis(runYosysFn, req.payload.code, {
        customTopName: req.payload.customTopName,
        autoSanitize: req.payload.autoSanitize ?? true,
        files: req.payload.files,
        fetchProgress: handleFetchProgress,
        onProgress: (pct, stage) => {
          self.postMessage({ type: 'status', state: 'running', pct, stage });
        },
      });
      self.postMessage({ type: 'status', state: 'ready', pct: 100, stage: 'Yosys WASM ready' });
      self.postMessage({ type: 'result', id: req.id, ok: true, data });
      return;
    }

    throw new Error('Unknown Yosys worker command');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    self.postMessage({ type: 'status', state: 'error', pct: 0, error: msg });
    self.postMessage({ type: 'result', id: req.id, ok: false, error: msg });
  }
};
