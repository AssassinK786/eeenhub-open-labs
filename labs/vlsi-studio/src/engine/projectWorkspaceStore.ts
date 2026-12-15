import {
  CellDefinition,
  CellInstance,
  Language,
  LayoutBox,
  LayoutLabel,
  LayoutProject,
  SpiceExportOptions,
  TechFile,
} from '../types/vlsi';
import { getLayerDefSafe } from '../data/defaultTech';
import { flattenHierarchy } from './hierarchyEngine';
import type { PersistedSchematicDraft } from './schematicDraftStore';

const DB_NAME = 'vlsi-studio-workspace-v1';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_META = 'meta';
const ACTIVE_PROJECT_KEY = 'activeProjectId';
const ACTIVE_PROJECT_LS_KEY = 'vlsi-studio-active-project-id-v1';

export const WORKSPACE_BUNDLE_FORMAT = 'vlsi-studio-workspace-bundle-v1';
export const MAX_PREVIEW_RECTS = 220;

export type ProjectSaveStatus = 'idle' | 'saving' | 'saved' | 'synced' | 'error';

export interface ProjectPreviewRect {
  x: number;
  y: number;
  w: number;
  h: number;
  c: string;
}

export interface ProjectPreviewBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ProjectCloudSyncMeta {
  provider: 'dropbox' | 'google_drive';
  remoteId?: string;
  remotePath?: string;
  lastSyncedAt?: number;
}

export interface StoredWorkspaceProject {
  id: string;
  name: string;
  cellName: string;
  techId: string;
  techName: string;
  createdAt: number;
  updatedAt: number;
  mosfetCount: number;
  boxCount: number;
  instanceCount: number;
  hasSchematic: boolean;
  hasRtlMacros: boolean;
  previewRects?: ProjectPreviewRect[];
  previewBounds?: ProjectPreviewBounds;
  linkedFileName?: string;
  cloudSync?: ProjectCloudSyncMeta;
  payload: LayoutProject;
}

export interface WorkspaceStorageStats {
  projectCount: number;
  estimatedBytes: number;
}

export interface WorkspaceBundleFile {
  format: typeof WORKSPACE_BUNDLE_FORMAT;
  exportedAt: number;
  appVersion: string;
  projects: StoredWorkspaceProject[];
}

// Lightweight local type definitions for the browser File System Access API
export interface LocalDiskWritableStream {
  write: (data: string | Blob | BufferSource) => Promise<void>;
  close: () => Promise<void>;
}

export interface LocalDiskFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<LocalDiskWritableStream>;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface FilePickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<LocalDiskFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<LocalDiskFileHandle>;
}

// In-memory fallback (for Vitest/Node or restricted private browsing without IndexedDB)
const memoryProjects = new Map<string, StoredWorkspaceProject>();
const memoryMeta = new Map<string, string>();
let dbPromiseCache: Promise<IDBDatabase | null> | null = null;

export function resetMemoryWorkspaceStoreForTests(): void {
  memoryProjects.clear();
  memoryMeta.clear();
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openWorkspaceDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromiseCache) return dbPromiseCache;

  dbPromiseCache = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          const store = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromiseCache = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromiseCache = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromiseCache = null;
        resolve(null);
      };
    } catch {
      dbPromiseCache = null;
      resolve(null);
    }
  });

  return dbPromiseCache;
}

export function generateProjectId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `proj_${Date.now().toString(36)}_${rand}`;
}

export function sanitizeFileSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'vlsi_project';
}

export function buildProjectPreview(
  boxes: LayoutBox[],
  instances: CellInstance[],
  cellLibrary: Record<string, CellDefinition>,
  tech: TechFile
): { rects: ProjectPreviewRect[]; bounds?: ProjectPreviewBounds } {
  const flatBoxes =
    instances.length > 0
      ? flattenHierarchy(boxes, [], instances, cellLibrary).boxes
      : boxes;

  if (flatBoxes.length === 0) {
    return { rects: [] };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < flatBoxes.length; i++) {
    const b = flatBoxes[i];
    const x1 = Math.min(b.x1, b.x2);
    const y1 = Math.min(b.y1, b.y2);
    const x2 = Math.max(b.x1, b.x2);
    const y2 = Math.max(b.y1, b.y2);
    if (x1 < minX) minX = x1;
    if (y1 < minY) minY = y1;
    if (x2 > maxX) maxX = x2;
    if (y2 > maxY) maxY = y2;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    return { rects: [] };
  }

  // Downsample evenly for large designs (e.g. 1,088-MOS CPU) while preserving layer visual balance
  const step = Math.max(1, Math.ceil(flatBoxes.length / MAX_PREVIEW_RECTS));
  const sampled: Array<{ rect: ProjectPreviewRect; z: number }> = [];

  for (let i = 0; i < flatBoxes.length && sampled.length < MAX_PREVIEW_RECTS; i += step) {
    const b = flatBoxes[i];
    const x1 = Math.min(b.x1, b.x2);
    const y1 = Math.min(b.y1, b.y2);
    const w = Math.max(0.5, Math.abs(b.x2 - b.x1));
    const h = Math.max(0.5, Math.abs(b.y2 - b.y1));
    const def = getLayerDefSafe(tech, b.layer);
    sampled.push({
      z: def.zOrder,
      rect: {
        x: Math.round(x1 * 10) / 10,
        y: Math.round(y1 * 10) / 10,
        w: Math.round(w * 10) / 10,
        h: Math.round(h * 10) / 10,
        c: def.color,
      },
    });
  }

  sampled.sort((a, b) => a.z - b.z);

  return {
    rects: sampled.map((s) => s.rect),
    bounds: {
      minX: Math.round(minX * 10) / 10,
      minY: Math.round(minY * 10) / 10,
      maxX: Math.round(maxX * 10) / 10,
      maxY: Math.round(maxY * 10) / 10,
    },
  };
}

export interface BuildWorkspaceProjectInput {
  id: string;
  name: string;
  version: string;
  cellName: string;
  tech: TechFile;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  cellLibrary: Record<string, CellDefinition>;
  mosfetCount: number;
  currentExampleId: string;
  refNetlistText?: string;
  spiceOptions?: SpiceExportOptions;
  schematicDraft?: PersistedSchematicDraft | null;
  createdAt?: number;
  updatedAt?: number;
  linkedFileName?: string;
  cloudSync?: ProjectCloudSyncMeta;
}

export function buildStoredWorkspaceProject(
  input: BuildWorkspaceProjectInput
): StoredWorkspaceProject {
  const now = input.updatedAt ?? Date.now();
  const createdAt = input.createdAt ?? now;
  const cleanName = input.name.trim() || input.cellName || 'UNTITLED_PROJECT';
  const preview = buildProjectPreview(
    input.boxes,
    input.instances,
    input.cellLibrary,
    input.tech
  );

  const hasRtlMacros = Object.values(input.cellLibrary).some((def) => Boolean(def.rtlMeta));
  const hasSchematic = Boolean(
    input.schematicDraft &&
      (input.schematicDraft.comps.length > 0 || input.schematicDraft.wires.length > 0)
  );

  const payload: LayoutProject = {
    version: input.version,
    projectId: input.id,
    projectName: cleanName,
    updatedAt: now,
    cellName: input.cellName,
    techId: input.tech.id,
    customTech: input.tech,
    boxes: input.boxes,
    labels: input.labels,
    instances: input.instances,
    cellLibrary: input.cellLibrary,
    currentExampleId: input.currentExampleId,
    refNetlistText: input.refNetlistText,
    spiceOptions: input.spiceOptions,
    schematicDraft: input.schematicDraft ?? undefined,
  };

  return {
    id: input.id,
    name: cleanName,
    cellName: input.cellName,
    techId: input.tech.id,
    techName: input.tech.name,
    createdAt,
    updatedAt: now,
    mosfetCount: input.mosfetCount,
    boxCount: input.boxes.length,
    instanceCount: input.instances.length,
    hasSchematic,
    hasRtlMacros,
    previewRects: preview.rects,
    previewBounds: preview.bounds,
    linkedFileName: input.linkedFileName,
    cloudSync: input.cloudSync,
    payload,
  };
}

export async function listWorkspaceProjects(): Promise<StoredWorkspaceProject[]> {
  const db = await openWorkspaceDb();
  if (!db) {
    return Array.from(memoryProjects.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  return new Promise<StoredWorkspaceProject[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => {
        const list = (req.result as StoredWorkspaceProject[] | undefined) ?? [];
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getWorkspaceProject(
  id: string
): Promise<StoredWorkspaceProject | null> {
  const db = await openWorkspaceDb();
  if (!db) {
    return memoryProjects.get(id) ?? null;
  }
  return new Promise<StoredWorkspaceProject | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(id);
      req.onsuccess = () => resolve((req.result as StoredWorkspaceProject | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveWorkspaceProject(
  project: StoredWorkspaceProject
): Promise<boolean> {
  const db = await openWorkspaceDb();
  if (!db) {
    memoryProjects.set(project.id, JSON.parse(JSON.stringify(project)));
    return true;
  }
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(project);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function deleteWorkspaceProject(id: string): Promise<boolean> {
  const db = await openWorkspaceDb();
  if (!db) {
    return memoryProjects.delete(id);
  }
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function renameWorkspaceProject(
  id: string,
  newName: string
): Promise<StoredWorkspaceProject | null> {
  const existing = await getWorkspaceProject(id);
  if (!existing) return null;
  const clean = newName.trim();
  if (!clean) return existing;
  const now = Date.now();
  const updated: StoredWorkspaceProject = {
    ...existing,
    name: clean,
    updatedAt: now,
    payload: {
      ...existing.payload,
      projectName: clean,
      updatedAt: now,
    },
  };
  await saveWorkspaceProject(updated);
  return updated;
}

export async function duplicateWorkspaceProject(
  id: string,
  copySuffix = 'Copy'
): Promise<StoredWorkspaceProject | null> {
  const existing = await getWorkspaceProject(id);
  if (!existing) return null;
  const now = Date.now();
  const nextId = generateProjectId();
  const nextName = `${existing.name} (${copySuffix})`;
  const clonedPayload: LayoutProject = JSON.parse(JSON.stringify(existing.payload));
  clonedPayload.projectId = nextId;
  clonedPayload.projectName = nextName;
  clonedPayload.updatedAt = now;

  const copy: StoredWorkspaceProject = {
    ...existing,
    id: nextId,
    name: nextName,
    createdAt: now,
    updatedAt: now,
    linkedFileName: undefined,
    cloudSync: undefined,
    payload: clonedPayload,
  };
  await saveWorkspaceProject(copy);
  return copy;
}

export async function getActiveWorkspaceProjectId(): Promise<string | null> {
  const db = await openWorkspaceDb();
  if (!db) {
    return memoryMeta.get(ACTIVE_PROJECT_KEY) ?? null;
  }
  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(ACTIVE_PROJECT_KEY);
      req.onsuccess = () => {
        const rec = req.result as { key: string; value: string } | undefined;
        if (rec?.value) {
          resolve(rec.value);
          return;
        }
        try {
          resolve(localStorage.getItem(ACTIVE_PROJECT_LS_KEY));
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setActiveWorkspaceProjectId(id: string | null): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      if (id) localStorage.setItem(ACTIVE_PROJECT_LS_KEY, id);
      else localStorage.removeItem(ACTIVE_PROJECT_LS_KEY);
    }
  } catch {
    /* ignore storage errors */
  }
  const db = await openWorkspaceDb();
  if (!db) {
    if (id) memoryMeta.set(ACTIVE_PROJECT_KEY, id);
    else memoryMeta.delete(ACTIVE_PROJECT_KEY);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      const store = tx.objectStore(STORE_META);
      if (id) store.put({ key: ACTIVE_PROJECT_KEY, value: id });
      else store.delete(ACTIVE_PROJECT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function computeWorkspaceStorageStats(
  projects: StoredWorkspaceProject[]
): WorkspaceStorageStats {
  let estimatedBytes = 0;
  for (const p of projects) {
    try {
      estimatedBytes += JSON.stringify(p).length * 2;
    } catch {
      /* ignore */
    }
  }
  return {
    projectCount: projects.length,
    estimatedBytes,
  };
}

export function formatStorageBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTimestamp(ts: number, lang: Language, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 15) return lang === 'en' ? 'Just now' : 'Az önce';
  if (diffSec < 60) return lang === 'en' ? `${diffSec}s ago` : `${diffSec} sn önce`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m ago` : `${diffMin} dk önce`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'en' ? `${diffHr}h ago` : `${diffHr} sa önce`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return lang === 'en' ? `${diffDay}d ago` : `${diffDay} gün önce`;
  return new Date(ts).toLocaleDateString(lang === 'en' ? 'en-US' : 'tr-TR');
}

export type ParsedProjectImport =
  | { kind: 'single'; project: LayoutProject }
  | { kind: 'bundle'; bundle: WorkspaceBundleFile };

export function parseProjectJsonText(text: string): ParsedProjectImport | null {
  try {
    const parsed = JSON.parse(text) as Partial<LayoutProject & WorkspaceBundleFile>;
    if (
      parsed &&
      parsed.format === WORKSPACE_BUNDLE_FORMAT &&
      Array.isArray(parsed.projects)
    ) {
      const validProjects = parsed.projects.filter(
        (p) => p && typeof p.id === 'string' && p.payload && Array.isArray(p.payload.boxes)
      );
      if (validProjects.length > 0) {
        return {
          kind: 'bundle',
          bundle: {
            format: WORKSPACE_BUNDLE_FORMAT,
            exportedAt: typeof parsed.exportedAt === 'number' ? parsed.exportedAt : Date.now(),
            appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : '1.9.5',
            projects: validProjects,
          },
        };
      }
    }
    if (parsed && Array.isArray(parsed.boxes)) {
      return {
        kind: 'single',
        project: parsed as LayoutProject,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function exportAllProjectsBundleJson(appVersion: string): Promise<string> {
  const projects = await listWorkspaceProjects();
  const bundle: WorkspaceBundleFile = {
    format: WORKSPACE_BUNDLE_FORMAT,
    exportedAt: Date.now(),
    appVersion,
    projects,
  };
  return JSON.stringify(bundle, null, 2);
}

export async function importProjectsBundleJson(
  text: string
): Promise<{ importedCount: number; firstProject: StoredWorkspaceProject | null }> {
  const parsed = parseProjectJsonText(text);
  if (!parsed || parsed.kind !== 'bundle') {
    return { importedCount: 0, firstProject: null };
  }
  let importedCount = 0;
  let firstProject: StoredWorkspaceProject | null = null;
  for (const proj of parsed.bundle.projects) {
    const ok = await saveWorkspaceProject(proj);
    if (ok) {
      importedCount += 1;
      if (!firstProject) firstProject = proj;
    }
  }
  return { importedCount, firstProject };
}

// ============================================================================
// File System Access API — Direct Ctrl+S In-Place Local Disk Sync
// (Works seamlessly with local Google Drive, Dropbox, OneDrive & Git folders)
// ============================================================================

export function isFileSystemAccessSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as FilePickerWindow;
  return typeof w.showSaveFilePicker === 'function' && typeof w.showOpenFilePicker === 'function';
}

export async function openLocalDiskProjectFile(): Promise<{
  handle: LocalDiskFileHandle;
  fileName: string;
  text: string;
} | null> {
  if (!isFileSystemAccessSupported()) return null;
  const w = window as FilePickerWindow;
  try {
    const handles = await w.showOpenFilePicker!({
      multiple: false,
      types: [
        {
          description: 'VLSI Studio Project (.vlsi.json)',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });
    const handle = handles?.[0];
    if (!handle) return null;
    const file = await handle.getFile();
    const text = await file.text();
    return { handle, fileName: file.name, text };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    throw err;
  }
}

export async function saveProjectToDiskHandle(
  handle: LocalDiskFileHandle,
  project: LayoutProject
): Promise<boolean> {
  try {
    if (handle.queryPermission && handle.requestPermission) {
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        const req = await handle.requestPermission({ mode: 'readwrite' });
        if (req !== 'granted') return false;
      }
    }
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(project, null, 2));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function saveProjectAsNewDiskFile(
  suggestedBaseName: string,
  project: LayoutProject
): Promise<{ handle: LocalDiskFileHandle; fileName: string } | null> {
  if (!isFileSystemAccessSupported()) return null;
  const w = window as FilePickerWindow;
  const suggestedName = `${sanitizeFileSlug(suggestedBaseName)}.vlsi.json`;
  try {
    const handle = await w.showSaveFilePicker!({
      suggestedName,
      types: [
        {
          description: 'VLSI Studio Project (.vlsi.json)',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });
    const ok = await saveProjectToDiskHandle(handle, project);
    if (!ok) return null;
    return { handle, fileName: handle.name || suggestedName };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    throw err;
  }
}
