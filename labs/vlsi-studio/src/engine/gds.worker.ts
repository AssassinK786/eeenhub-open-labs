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
  extractGdsFromZipBuffer,
  GdsExportResult,
  GdsImportOptions,
  GdsImportResult,
  GdsInspectResult,
  GdsProgressEvent,
  importGdsStream,
  inspectGdsStream,
  isGzipBuffer,
  isZipBuffer,
  ParsedGdsStream,
  parseGdsStream,
} from './gdsExporter';

interface WorkerRequestBase {
  id: number;
}

type WorkerRequest =
  | (WorkerRequestBase & {
      cmd: 'load_and_inspect';
      sessionId: string;
      file?: File;
      buffer?: ArrayBuffer;
      fileName: string;
      tech: TechFile;
      selectedCellName?: string;
    })
  | (WorkerRequestBase & {
      cmd: 'reinspect';
      sessionId: string;
      tech: TechFile;
      selectedCellName?: string;
    })
  | (WorkerRequestBase & {
      cmd: 'import';
      sessionId: string;
      tech: TechFile;
      options: GdsImportOptions;
    })
  | (WorkerRequestBase & {
      cmd: 'export';
      cellName: string;
      boxes: LayoutBox[];
      labels: LayoutLabel[];
      tech: TechFile;
      instances?: CellInstance[];
      cellLibrary?: Record<string, CellDefinition>;
      gzip?: boolean;
    })
  | (WorkerRequestBase & {
      cmd: 'release';
      sessionId?: string;
    });

let cachedSessionId: string | null = null;
let cachedParsed: ParsedGdsStream | null = null;

function stripGdsExt(fileName: string): string {
  return (
    fileName
      .replace(/\.(gds2?|gdsii)(\.(gz|zip))?$/i, '')
      .replace(/\.(gz|zip)$/i, '')
      .replace(/[^A-Za-z0-9_]/g, '_') || 'GDS_CELL'
  );
}

function postProgress(id: number, ev: GdsProgressEvent) {
  (self as unknown as Worker).postMessage({ type: 'progress', id, event: ev });
}

function postResult(id: number, ok: true, data: unknown, transfer?: Transferable[]): void;
function postResult(id: number, ok: false, error: string): void;
function postResult(id: number, ok: boolean, payload: unknown, transfer?: Transferable[]) {
  if (ok) {
    if (transfer && transfer.length > 0) {
      (self as unknown as Worker).postMessage({ type: 'result', id, ok: true, data: payload }, transfer);
    } else {
      (self as unknown as Worker).postMessage({ type: 'result', id, ok: true, data: payload });
    }
  } else {
    (self as unknown as Worker).postMessage({ type: 'result', id, ok: false, error: String(payload) });
  }
}

async function readFileWithProgress(
  file: File,
  onChunk: (done: number, total: number) => void
): Promise<ArrayBuffer> {
  const total = file.size;
  if (typeof file.stream !== 'function' || total <= 262_144) {
    onChunk(0, total);
    const buf = await file.arrayBuffer();
    onChunk(buf.byteLength, Math.max(total, buf.byteLength));
    return buf;
  }

  onChunk(0, total);
  const reader = file.stream().getReader();
  const out = new Uint8Array(total);
  let offset = 0;
  let lastReportAt = 0;
  let overflowChunks: Uint8Array[] | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;

    if (!overflowChunks && offset + value.byteLength <= out.byteLength) {
      out.set(value, offset);
      offset += value.byteLength;
    } else {
      if (!overflowChunks) {
        overflowChunks = [out.subarray(0, offset)];
      }
      overflowChunks.push(value);
      offset += value.byteLength;
    }

    const now = performance.now();
    if (now - lastReportAt >= 32 || offset >= total) {
      lastReportAt = now;
      onChunk(offset, Math.max(total, offset));
    }
  }

  onChunk(offset, Math.max(total, offset));

  if (!overflowChunks) {
    return offset === out.byteLength ? out.buffer : out.slice(0, offset).buffer;
  }
  const merged = new Uint8Array(offset);
  let pos = 0;
  for (let i = 0; i < overflowChunks.length; i++) {
    merged.set(overflowChunks[i], pos);
    pos += overflowChunks[i].byteLength;
  }
  return merged.buffer;
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (!msg || typeof msg.id !== 'number') return;

  try {
    if (msg.cmd === 'release') {
      if (!msg.sessionId || cachedSessionId === msg.sessionId) {
        cachedParsed = null;
        cachedSessionId = null;
      }
      postResult(msg.id, true, { released: true });
      return;
    }

    if (msg.cmd === 'load_and_inspect') {
      const tStart = performance.now();
      // Drop any previous large GDS cache BEFORE allocating the new file buffer
      cachedParsed = null;
      cachedSessionId = null;

      let rawBuf: ArrayBuffer;
      const fileSize = msg.file ? msg.file.size : msg.buffer?.byteLength ?? 0;

      if (msg.file) {
        rawBuf = await readFileWithProgress(msg.file, (done, total) => {
          const frac = total > 0 ? done / total : 1;
          postProgress(msg.id, {
            phase: 'read',
            pct: Math.round(frac * 20),
            bytesDone: done,
            bytesTotal: total,
          });
        });
      } else if (msg.buffer) {
        rawBuf = msg.buffer;
        postProgress(msg.id, {
          phase: 'read',
          pct: 20,
          bytesDone: rawBuf.byteLength,
          bytesTotal: rawBuf.byteLength,
        });
      } else {
        throw new Error('No GDSII file or buffer provided.');
      }

      const wasGzip = isGzipBuffer(rawBuf);
      const wasZip = !wasGzip && isZipBuffer(rawBuf);
      let gdsBuf = rawBuf;
      let effectiveName = msg.fileName;
      if (wasGzip) {
        gdsBuf = await decompressGdsBufferIfGzip(rawBuf, (ev) => {
          postProgress(msg.id, {
            ...ev,
            phase: 'decompress',
            pct: 20 + Math.round((ev.pct / 100) * 24),
          });
        });
        // Release compressed buffer immediately to minimize peak memory on 70-100MB files
        rawBuf = new ArrayBuffer(0);
      } else if (wasZip) {
        const extracted = await extractGdsFromZipBuffer(rawBuf, (ev) => {
          postProgress(msg.id, {
            ...ev,
            phase: 'decompress',
            pct: 20 + Math.round((ev.pct / 100) * 24),
          });
        });
        gdsBuf = extracted.buffer;
        effectiveName = extracted.entryName || msg.fileName;
        rawBuf = new ArrayBuffer(0);
      }

      const uncompressedByteLength = gdsBuf.byteLength;
      const parseStartPct = wasGzip || wasZip ? 44 : 20;
      const parseSpanPct = 92 - parseStartPct;
      const baseName = stripGdsExt(effectiveName);

      const parsed = parseGdsStream(gdsBuf, baseName, (ev) => {
        postProgress(msg.id, {
          ...ev,
          phase: 'parse',
          pct: parseStartPct + Math.round((ev.pct / 100) * parseSpanPct),
        });
      });

      // Release raw binary ArrayBuffer immediately — only compact Int32RectStore stays cached!
      gdsBuf = new ArrayBuffer(0);
      cachedSessionId = msg.sessionId;
      cachedParsed = parsed;

      const inspect: GdsInspectResult = inspectGdsStream(
        parsed,
        msg.tech,
        msg.selectedCellName,
        (ev) => {
          postProgress(msg.id, {
            ...ev,
            phase: 'inspect',
            pct: 92 + Math.round((ev.pct / 100) * 8),
          });
        }
      );

      postResult(msg.id, true, {
        inspect,
        fileByteLength: fileSize,
        uncompressedByteLength,
        wasGzip: wasGzip || wasZip,
        parseMs: Math.round(performance.now() - tStart),
      });
      return;
    }

    if (msg.cmd === 'reinspect') {
      if (!cachedParsed || cachedSessionId !== msg.sessionId) {
        throw new Error('GDSII session expired — please reopen the file.');
      }
      const inspect = inspectGdsStream(cachedParsed, msg.tech, msg.selectedCellName);
      postResult(msg.id, true, inspect);
      return;
    }

    if (msg.cmd === 'import') {
      if (!cachedParsed || cachedSessionId !== msg.sessionId) {
        throw new Error('GDSII session expired — please reopen the file.');
      }
      const res: GdsImportResult = importGdsStream(
        cachedParsed,
        msg.tech,
        msg.options,
        (ev) => postProgress(msg.id, ev)
      );
      postResult(msg.id, true, res);
      return;
    }

    if (msg.cmd === 'export') {
      const wantGzip = !!msg.gzip;
      const exportWeight = wantGzip ? 68 : 100;
      const res: GdsExportResult = exportGdsFile(
        msg.cellName,
        msg.boxes,
        msg.labels,
        msg.tech,
        msg.instances,
        msg.cellLibrary,
        (ev) => {
          postProgress(msg.id, {
            ...ev,
            phase: 'export',
            pct: Math.round((ev.pct / 100) * exportWeight),
          });
        }
      );

      let outBytes = res.bytes;
      let outFileName = res.fileName;
      if (wantGzip) {
        outBytes = await compressGdsBufferToGzip(res.bytes, (ev) => {
          postProgress(msg.id, {
            ...ev,
            phase: 'compress',
            pct: 68 + Math.round((ev.pct / 100) * 32),
          });
        });
        outFileName = `${res.fileName}.gz`;
      }

      // Ensure tight buffer for zero-copy transfer back to main thread
      const transferable =
        outBytes.byteOffset === 0 && outBytes.byteLength === outBytes.buffer.byteLength
          ? outBytes
          : outBytes.slice();

      postResult(
        msg.id,
        true,
        {
          ...res,
          bytes: transferable,
          fileName: outFileName,
        },
        [transferable.buffer]
      );
      return;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    postResult(msg.id, false, message);
  }
};
