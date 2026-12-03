/// <reference lib="webworker" />
import {
  executeNgspiceBatch,
  NgspiceFactory,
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

type WorkerRequest =
  | { id: number; cmd: 'warmup' }
  | { id: number; cmd: 'op'; payload: Parameters<typeof runNgspiceDcOp>[1] }
  | { id: number; cmd: 'dc'; payload: Parameters<typeof runNgspiceDcSweep>[1] }
  | { id: number; cmd: 'ac'; payload: Parameters<typeof runNgspiceAcBode>[1] }
  | { id: number; cmd: 'tran'; payload: Parameters<typeof runNgspiceTransient>[1] }
  | { id: number; cmd: 'noise'; payload: Parameters<typeof runNgspiceNoise>[1] }
  | { id: number; cmd: 'gmid'; payload: Parameters<typeof runNgspiceGmIdSweep>[1] }
  | { id: number; cmd: 'pvt'; payload: Omit<Parameters<typeof runNgspicePvtCorners>[1], 'onProgress'> }
  | { id: number; cmd: 'mc'; payload: Parameters<typeof runNgspiceMonteCarlo>[1] }
  | { id: number; cmd: 'rf'; payload: Parameters<typeof runNgspiceRfNetwork>[1] }
  | { id: number; cmd: 'raw'; payload: { netlist: string; outputFiles?: string[] } };

let cachedFactory: NgspiceFactory | null = null;
let loadingPromise: Promise<NgspiceFactory> | null = null;

async function ensureNgspiceFactory(): Promise<NgspiceFactory> {
  if (cachedFactory) return cachedFactory;
  if (!loadingPromise) {
    self.postMessage({ type: 'status', state: 'loading', pct: 20 });
    loadingPromise = import('@o.z/ngspice-wasm').then(async (mod) => {
      const factory = (mod.default ?? mod) as unknown as NgspiceFactory;
      self.postMessage({ type: 'status', state: 'loading', pct: 75 });
      // Quick tiny warmup instantiation so V8/SpiderMonkey JIT-compiles the WASM binary once
      await executeNgspiceBatch(factory, '* warmup\nV1 1 0 1\nR1 1 0 1k\n.op\n.end\n');
      cachedFactory = factory;
      self.postMessage({ type: 'status', state: 'ready', pct: 100 });
      return factory;
    });
  }
  return loadingPromise;
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    const factory = await ensureNgspiceFactory();
    if (req.cmd === 'warmup') {
      self.postMessage({ type: 'result', id: req.id, ok: true, data: { ready: true } });
      return;
    }

    self.postMessage({ type: 'status', state: 'running', pct: 55 });
    let data: unknown;
    switch (req.cmd) {
      case 'op':
        data = await runNgspiceDcOp(factory, req.payload);
        break;
      case 'dc':
        data = await runNgspiceDcSweep(factory, req.payload);
        break;
      case 'ac':
        data = await runNgspiceAcBode(factory, req.payload);
        break;
      case 'tran':
        data = await runNgspiceTransient(factory, req.payload);
        break;
      case 'noise':
        data = await runNgspiceNoise(factory, req.payload);
        break;
      case 'gmid':
        data = await runNgspiceGmIdSweep(factory, req.payload);
        break;
      case 'pvt':
        data = await runNgspicePvtCorners(factory, {
          ...req.payload,
          onProgress: (pct) => {
            self.postMessage({ type: 'status', state: 'running', pct });
          },
        });
        break;
      case 'mc':
        data = await runNgspiceMonteCarlo(factory, req.payload);
        break;
      case 'rf':
        data = await runNgspiceRfNetwork(factory, req.payload);
        break;
      case 'raw':
        data = await executeNgspiceBatch(factory, req.payload.netlist, req.payload.outputFiles || []);
        break;
      default:
        throw new Error(`Unknown ngspice worker command`);
    }

    self.postMessage({ type: 'status', state: 'ready', pct: 100 });
    self.postMessage({ type: 'result', id: req.id, ok: true, data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    self.postMessage({ type: 'status', state: 'error', pct: 0, error: msg });
    self.postMessage({ type: 'result', id: req.id, ok: false, error: msg });
  }
};
