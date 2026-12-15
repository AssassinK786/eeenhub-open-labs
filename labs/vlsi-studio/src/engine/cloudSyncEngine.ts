import {
  buildStoredWorkspaceProject,
  parseProjectJsonText,
  sanitizeFileSlug,
  saveWorkspaceProject,
  type StoredWorkspaceProject,
} from './projectWorkspaceStore';
import { normalizeTechFile, TECH_PRESETS } from '../data/defaultTech';
import { flattenHierarchy } from './hierarchyEngine';
import { extractLayout } from './extractor';
import type { LayoutProject, TechFile } from '../types/vlsi';
import type { PersistedSchematicDraft } from './schematicDraftStore';

export type CloudProviderId = 'dropbox' | 'google_drive';

export interface CloudSession {
  provider: CloudProviderId;
  accessToken: string;
  expiresAt: number;
  accountEmail?: string;
  accountName?: string;
  folderId?: string; // Google Drive "VLSI Studio" folder ID
}

export interface CloudRemoteFile {
  provider: CloudProviderId;
  remoteId: string;
  name: string;
  remotePath: string;
  modifiedAt: number;
  sizeBytes?: number;
}

export interface CloudSyncSummary {
  provider: CloudProviderId;
  pushed: number;
  pulled: number;
  unchanged: number;
  errors: string[];
  updatedProjects: StoredWorkspaceProject[];
}

export interface CloudProviderAdapter {
  readonly provider: CloudProviderId;
  listFiles: (session: CloudSession) => Promise<CloudRemoteFile[]>;
  uploadProject: (
    session: CloudSession,
    project: StoredWorkspaceProject
  ) => Promise<CloudRemoteFile>;
  downloadProject: (
    session: CloudSession,
    remoteFile: CloudRemoteFile
  ) => Promise<LayoutProject>;
  deleteFile: (session: CloudSession, remoteFile: CloudRemoteFile) => Promise<boolean>;
}

const SESSION_KEY_PREFIX = 'vlsi-studio-cloud-session-v1:';
const CLIENT_ID_LS_PREFIX = 'vlsi-studio-cloud-client-id-v1:';
const OAUTH_STATE_PREFIX = 'vlsi_cloud_oauth_';
const GDRIVE_FOLDER_NAME = 'VLSI Studio';
const CLOCK_SKEW_TOLERANCE_MS = 3000;

interface ViteEnvLike {
  VITE_DROPBOX_CLIENT_ID?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

function getEnvClientId(provider: CloudProviderId): string {
  try {
    const env = (import.meta as unknown as { env?: ViteEnvLike })?.env;
    if (provider === 'dropbox') return (env?.VITE_DROPBOX_CLIENT_ID ?? '').trim();
    return (env?.VITE_GOOGLE_CLIENT_ID ?? '').trim();
  } catch {
    return '';
  }
}

export function getCloudClientId(provider: CloudProviderId): {
  clientId: string;
  source: 'env' | 'local' | 'none';
} {
  const fromEnv = getEnvClientId(provider);
  if (fromEnv) return { clientId: fromEnv, source: 'env' };
  try {
    if (typeof localStorage !== 'undefined') {
      const fromLs = (localStorage.getItem(`${CLIENT_ID_LS_PREFIX}${provider}`) ?? '').trim();
      if (fromLs) return { clientId: fromLs, source: 'local' };
    }
  } catch {
    /* ignore storage errors */
  }
  return { clientId: '', source: 'none' };
}

export function saveLocalCloudClientId(provider: CloudProviderId, clientId: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = clientId.trim();
    if (clean) localStorage.setItem(`${CLIENT_ID_LS_PREFIX}${provider}`, clean);
    else localStorage.removeItem(`${CLIENT_ID_LS_PREFIX}${provider}`);
  } catch {
    /* ignore storage errors */
  }
}

export function getOAuthRedirectUri(): string {
  if (typeof window === 'undefined') return 'https://eeenhub.com/vlsi/';
  return `${window.location.origin}${window.location.pathname}`;
}

export function loadCloudSession(provider: CloudProviderId): CloudSession | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${SESSION_KEY_PREFIX}${provider}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CloudSession;
    if (!parsed?.accessToken || typeof parsed.expiresAt !== 'number') return null;
    if (Date.now() >= parsed.expiresAt - 30_000) {
      sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${provider}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCloudSession(session: CloudSession): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(`${SESSION_KEY_PREFIX}${session.provider}`, JSON.stringify(session));
  } catch {
    /* ignore storage errors */
  }
}

export function clearCloudSession(provider: CloudProviderId): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${provider}`);
  } catch {
    /* ignore storage errors */
  }
}

// ============================================================================
// Early OAuth Popup Callback Handler (runs before React mounts inside popup!)
// ============================================================================

export function handleOAuthPopupCallbackIfPresent(): boolean {
  if (typeof window === 'undefined' || !window.opener) return false;

  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const state = searchParams.get('state') || hashParams.get('state') || '';
  if (!state.startsWith(OAUTH_STATE_PREFIX)) return false;

  const payload = {
    type: 'vlsi-cloud-oauth-callback',
    state,
    code: searchParams.get('code') || undefined,
    accessToken: hashParams.get('access_token') || undefined,
    expiresIn: hashParams.get('expires_in') ? Number(hashParams.get('expires_in')) : undefined,
    error:
      searchParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error_description') ||
      hashParams.get('error') ||
      undefined,
  };

  try {
    window.opener.postMessage(payload, window.location.origin);
  } catch {
    /* ignore postMessage errors */
  }
  try {
    window.close();
  } catch {
    /* ignore close errors */
  }
  return true;
}

// ============================================================================
// PKCE Helpers (RFC 7636 S256 via Web Crypto API)
// ============================================================================

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generateRandomVerifier(lengthBytes = 32): string {
  const arr = new Uint8Array(lengthBytes);
  crypto.getRandomValues(arr);
  return base64UrlEncode(arr);
}

export async function sha256CodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

interface OAuthCallbackMessage {
  type: 'vlsi-cloud-oauth-callback';
  state: string;
  code?: string;
  accessToken?: string;
  expiresIn?: number;
  error?: string;
}

function openOAuthPopupAndWait(authUrl: string, expectedState: string): Promise<OAuthCallbackMessage> {
  return new Promise((resolve, reject) => {
    const width = 540;
    const height = 680;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const popup = window.open(
      authUrl,
      'vlsi_studio_cloud_auth',
      `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,status=no`
    );
    if (!popup) {
      reject(new Error('POPUP_BLOCKED'));
      return;
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(pollClose);
      window.clearTimeout(timeout);
    };

    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const msg = ev.data as Partial<OAuthCallbackMessage> | null;
      if (!msg || msg.type !== 'vlsi-cloud-oauth-callback' || msg.state !== expectedState) return;
      settled = true;
      cleanup();
      if (msg.error) {
        reject(new Error(msg.error));
      } else {
        resolve(msg as OAuthCallbackMessage);
      }
    };

    const pollClose = window.setInterval(() => {
      if (!settled && popup.closed) {
        settled = true;
        cleanup();
        reject(new Error('AUTH_CANCELLED'));
      }
    }, 450);

    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        try {
          popup.close();
        } catch {
          /* ignore */
        }
        reject(new Error('AUTH_TIMEOUT'));
      }
    }, 180_000);

    window.addEventListener('message', onMessage);
  });
}

// ============================================================================
// Connect Flows — Dropbox (OAuth2 PKCE) & Google Drive (OAuth2 drive.file)
// ============================================================================

export async function connectDropboxOAuth(): Promise<CloudSession> {
  const { clientId } = getCloudClientId('dropbox');
  if (!clientId) throw new Error('MISSING_CLIENT_ID');

  const verifier = generateRandomVerifier(32);
  const challenge = await sha256CodeChallenge(verifier);
  const state = `${OAUTH_STATE_PREFIX}dbx_${generateRandomVerifier(12)}`;
  const redirectUri = getOAuthRedirectUri();

  const authParams = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    token_access_type: 'online',
    redirect_uri: redirectUri,
    state,
  });

  const cb = await openOAuthPopupAndWait(
    `https://www.dropbox.com/oauth2/authorize?${authParams.toString()}`,
    state
  );

  if (!cb.code) throw new Error('MISSING_AUTH_CODE');

  const tokenBody = new URLSearchParams({
    code: cb.code,
    grant_type: 'authorization_code',
    code_verifier: verifier,
    client_id: clientId,
    redirect_uri: redirectUri,
  });

  const tokenResp = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
  });
  if (!tokenResp.ok) {
    throw new Error(`Dropbox token exchange failed (${tokenResp.status})`);
  }
  const tokenJson = (await tokenResp.json()) as {
    access_token: string;
    expires_in?: number;
  };

  let accountEmail: string | undefined;
  let accountName: string | undefined;
  try {
    const accResp = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (accResp.ok) {
      const acc = (await accResp.json()) as {
        email?: string;
        name?: { display_name?: string };
      };
      accountEmail = acc.email;
      accountName = acc.name?.display_name;
    }
  } catch {
    /* non-fatal profile fetch */
  }

  const session: CloudSession = {
    provider: 'dropbox',
    accessToken: tokenJson.access_token,
    expiresAt: Date.now() + (tokenJson.expires_in ?? 14_400) * 1000,
    accountEmail,
    accountName,
  };
  saveCloudSession(session);
  return session;
}

export async function connectGoogleDriveOAuth(): Promise<CloudSession> {
  const { clientId } = getCloudClientId('google_drive');
  if (!clientId) throw new Error('MISSING_CLIENT_ID');

  const state = `${OAUTH_STATE_PREFIX}gdrive_${generateRandomVerifier(12)}`;
  const redirectUri = getOAuthRedirectUri();

  const authParams = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: 'https://www.googleapis.com/auth/drive.file openid email',
    include_granted_scopes: 'true',
    prompt: 'select_account',
    state,
  });

  const cb = await openOAuthPopupAndWait(
    `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`,
    state
  );

  if (!cb.accessToken) throw new Error('MISSING_ACCESS_TOKEN');

  let accountEmail: string | undefined;
  let accountName: string | undefined;
  try {
    const uResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${cb.accessToken}` },
    });
    if (uResp.ok) {
      const info = (await uResp.json()) as { email?: string; name?: string };
      accountEmail = info.email;
      accountName = info.name;
    }
  } catch {
    /* non-fatal profile fetch */
  }

  const session: CloudSession = {
    provider: 'google_drive',
    accessToken: cb.accessToken,
    expiresAt: Date.now() + (cb.expiresIn ?? 3600) * 1000,
    accountEmail,
    accountName,
  };
  saveCloudSession(session);
  return session;
}

// ============================================================================
// Dropbox REST API v2 Adapter (App Folder: /Apps/VLSI Studio/)
// ============================================================================

function toDropboxSafeHeaderJson(obj: unknown): string {
  // Dropbox API-Arg header requires ASCII-safe JSON (\uXXXX escapes for non-ASCII chars)
  return JSON.stringify(obj).replace(/[\u007f-\uffff]/g, (c) => {
    return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
  });
}

export const dropboxCloudAdapter: CloudProviderAdapter = {
  provider: 'dropbox',

  async listFiles(session: CloudSession): Promise<CloudRemoteFile[]> {
    const resp = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path: '', recursive: false }),
    });
    if (!resp.ok) {
      throw new Error(`Dropbox list_folder failed (${resp.status})`);
    }
    const data = (await resp.json()) as {
      entries?: Array<{
        '.tag': string;
        id?: string;
        name: string;
        path_lower?: string;
        path_display?: string;
        server_modified?: string;
        client_modified?: string;
        size?: number;
      }>;
    };
    const out: CloudRemoteFile[] = [];
    for (const entry of data.entries ?? []) {
      if (entry['.tag'] !== 'file') continue;
      if (!entry.name.toLowerCase().endsWith('.vlsi.json')) continue;
      const tsStr = entry.client_modified || entry.server_modified;
      const modifiedAt = tsStr ? Date.parse(tsStr) || Date.now() : Date.now();
      out.push({
        provider: 'dropbox',
        remoteId: entry.id || entry.path_lower || `/${entry.name}`,
        name: entry.name,
        remotePath: entry.path_display || `/${entry.name}`,
        modifiedAt,
        sizeBytes: entry.size,
      });
    }
    return out.sort((a, b) => b.modifiedAt - a.modifiedAt);
  },

  async uploadProject(
    session: CloudSession,
    project: StoredWorkspaceProject
  ): Promise<CloudRemoteFile> {
    const fileName = `${sanitizeFileSlug(project.name)}.vlsi.json`;
    const remotePath =
      project.cloudSync?.provider === 'dropbox' && project.cloudSync.remotePath
        ? project.cloudSync.remotePath
        : `/${fileName}`;

    const resp = await fetch('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': toDropboxSafeHeaderJson({
          path: remotePath,
          mode: 'overwrite',
          autorename: false,
          mute: true,
          client_modified: new Date(project.updatedAt).toISOString().replace(/\.\d{3}Z$/, 'Z'),
        }),
      },
      body: JSON.stringify(project.payload, null, 2),
    });
    if (!resp.ok) {
      throw new Error(`Dropbox upload failed (${resp.status})`);
    }
    const meta = (await resp.json()) as {
      id?: string;
      name: string;
      path_display?: string;
      client_modified?: string;
      server_modified?: string;
      size?: number;
    };
    const tsStr = meta.client_modified || meta.server_modified;
    return {
      provider: 'dropbox',
      remoteId: meta.id || remotePath,
      name: meta.name || fileName,
      remotePath: meta.path_display || remotePath,
      modifiedAt: tsStr ? Date.parse(tsStr) || project.updatedAt : project.updatedAt,
      sizeBytes: meta.size,
    };
  },

  async downloadProject(
    session: CloudSession,
    remoteFile: CloudRemoteFile
  ): Promise<LayoutProject> {
    const resp = await fetch('https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Dropbox-API-Arg': toDropboxSafeHeaderJson({ path: remoteFile.remotePath }),
      },
    });
    if (!resp.ok) {
      throw new Error(`Dropbox download failed (${resp.status})`);
    }
    const text = await resp.text();
    const parsed = parseProjectJsonText(text);
    if (!parsed || parsed.kind !== 'single') {
      throw new Error(`Invalid .vlsi.json format in "${remoteFile.name}"`);
    }
    return parsed.project;
  },

  async deleteFile(session: CloudSession, remoteFile: CloudRemoteFile): Promise<boolean> {
    const resp = await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path: remoteFile.remotePath }),
    });
    return resp.ok;
  },
};

// ============================================================================
// Google Drive REST API v3 Adapter (Dedicated "VLSI Studio" Folder, drive.file)
// ============================================================================

async function ensureGoogleDriveFolderId(session: CloudSession): Promise<string> {
  if (session.folderId) return session.folderId;

  const q = `mimeType='application/vnd.google-apps.folder' and name='${GDRIVE_FOLDER_NAME}' and trashed=false`;
  const searchResp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`,
    { headers: { Authorization: `Bearer ${session.accessToken}` } }
  );
  if (!searchResp.ok) {
    throw new Error(`Google Drive folder search failed (${searchResp.status})`);
  }
  const searchData = (await searchResp.json()) as { files?: Array<{ id: string }> };
  if (searchData.files && searchData.files.length > 0) {
    session.folderId = searchData.files[0].id;
    saveCloudSession(session);
    return session.folderId;
  }

  const createResp = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: GDRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createResp.ok) {
    throw new Error(`Google Drive folder creation failed (${createResp.status})`);
  }
  const created = (await createResp.json()) as { id: string };
  session.folderId = created.id;
  saveCloudSession(session);
  return created.id;
}

export const googleDriveCloudAdapter: CloudProviderAdapter = {
  provider: 'google_drive',

  async listFiles(session: CloudSession): Promise<CloudRemoteFile[]> {
    const folderId = await ensureGoogleDriveFolderId(session);
    const q = `'${folderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime%20desc&pageSize=100`,
      { headers: { Authorization: `Bearer ${session.accessToken}` } }
    );
    if (!resp.ok) {
      throw new Error(`Google Drive list failed (${resp.status})`);
    }
    const data = (await resp.json()) as {
      files?: Array<{ id: string; name: string; modifiedTime?: string; size?: string }>;
    };
    const out: CloudRemoteFile[] = [];
    for (const f of data.files ?? []) {
      if (!f.name.toLowerCase().endsWith('.vlsi.json')) continue;
      out.push({
        provider: 'google_drive',
        remoteId: f.id,
        name: f.name,
        remotePath: `/${GDRIVE_FOLDER_NAME}/${f.name}`,
        modifiedAt: f.modifiedTime ? Date.parse(f.modifiedTime) || Date.now() : Date.now(),
        sizeBytes: f.size ? Number(f.size) : undefined,
      });
    }
    return out;
  },

  async uploadProject(
    session: CloudSession,
    project: StoredWorkspaceProject
  ): Promise<CloudRemoteFile> {
    const folderId = await ensureGoogleDriveFolderId(session);
    const fileName = `${sanitizeFileSlug(project.name)}.vlsi.json`;
    const existingRemoteId =
      project.cloudSync?.provider === 'google_drive' ? project.cloudSync.remoteId : undefined;

    const boundary = `vlsi_boundary_${Date.now().toString(36)}`;
    const metadata: Record<string, unknown> = existingRemoteId
      ? {
          name: fileName,
          modifiedTime: new Date(project.updatedAt).toISOString(),
        }
      : {
          name: fileName,
          parents: [folderId],
          mimeType: 'application/json',
          modifiedTime: new Date(project.updatedAt).toISOString(),
        };

    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(project.payload, null, 2)}\r\n` +
      `--${boundary}--`;

    const url = existingRemoteId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingRemoteId)}?uploadType=multipart&fields=id,name,modifiedTime,size`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size';

    const resp = await fetch(url, {
      method: existingRemoteId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    if (!resp.ok) {
      throw new Error(`Google Drive upload failed (${resp.status})`);
    }
    const meta = (await resp.json()) as {
      id: string;
      name: string;
      modifiedTime?: string;
      size?: string;
    };
    return {
      provider: 'google_drive',
      remoteId: meta.id,
      name: meta.name || fileName,
      remotePath: `/${GDRIVE_FOLDER_NAME}/${meta.name || fileName}`,
      modifiedAt: meta.modifiedTime ? Date.parse(meta.modifiedTime) || project.updatedAt : project.updatedAt,
      sizeBytes: meta.size ? Number(meta.size) : undefined,
    };
  },

  async downloadProject(
    session: CloudSession,
    remoteFile: CloudRemoteFile
  ): Promise<LayoutProject> {
    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(remoteFile.remoteId)}?alt=media`,
      { headers: { Authorization: `Bearer ${session.accessToken}` } }
    );
    if (!resp.ok) {
      throw new Error(`Google Drive download failed (${resp.status})`);
    }
    const text = await resp.text();
    const parsed = parseProjectJsonText(text);
    if (!parsed || parsed.kind !== 'single') {
      throw new Error(`Invalid .vlsi.json format in "${remoteFile.name}"`);
    }
    return parsed.project;
  },

  async deleteFile(session: CloudSession, remoteFile: CloudRemoteFile): Promise<boolean> {
    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(remoteFile.remoteId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.accessToken}` },
      }
    );
    return resp.ok;
  },
};

export function getCloudAdapter(provider: CloudProviderId): CloudProviderAdapter {
  return provider === 'dropbox' ? dropboxCloudAdapter : googleDriveCloudAdapter;
}

// ============================================================================
// Bidirectional Workspace <-> Cloud Reconciler (Pure & Deterministic!)
// ============================================================================

function buildLocalFromRemotePayload(
  payload: LayoutProject,
  remoteFile: CloudRemoteFile,
  fallbackTech: TechFile,
  existingLocal?: StoredWorkspaceProject
): StoredWorkspaceProject {
  const tech = payload.customTech
    ? normalizeTechFile(payload.customTech)
    : TECH_PRESETS.find((t) => t.id === payload.techId) ?? fallbackTech;
  const boxes = payload.boxes ?? [];
  const labels = payload.labels ?? [];
  const instances = payload.instances ?? [];
  const cellLibrary = payload.cellLibrary ?? {};
  const flat = flattenHierarchy(boxes, labels, instances, cellLibrary);
  const ext = extractLayout(flat.boxes, flat.labels, tech, 'en');

  const name =
    payload.projectName ||
    existingLocal?.name ||
    remoteFile.name.replace(/\.vlsi\.json$/i, '') ||
    payload.cellName ||
    'CLOUD_PROJECT';

  const id = existingLocal?.id || payload.projectId || `cloud_${sanitizeFileSlug(name)}_${remoteFile.remoteId.slice(-6)}`;
  const updatedAt = Math.max(payload.updatedAt ?? 0, remoteFile.modifiedAt);

  return buildStoredWorkspaceProject({
    id,
    name,
    version: payload.version || '1.9.5',
    cellName: payload.cellName || name.toUpperCase(),
    tech,
    boxes,
    labels,
    instances,
    cellLibrary,
    mosfetCount: ext.mosfets.length,
    currentExampleId: payload.currentExampleId || 'custom',
    refNetlistText: payload.refNetlistText,
    spiceOptions: payload.spiceOptions,
    schematicDraft: (payload.schematicDraft as PersistedSchematicDraft | undefined) ?? null,
    createdAt: existingLocal?.createdAt ?? updatedAt,
    updatedAt,
    linkedFileName: existingLocal?.linkedFileName,
    cloudSync: {
      provider: remoteFile.provider,
      remoteId: remoteFile.remoteId,
      remotePath: remoteFile.remotePath,
      lastSyncedAt: Date.now(),
    },
  });
}

export async function syncWorkspaceWithCloud(
  session: CloudSession,
  localProjects: StoredWorkspaceProject[],
  fallbackTech: TechFile = TECH_PRESETS[0],
  adapterOverride?: CloudProviderAdapter
): Promise<CloudSyncSummary> {
  const adapter = adapterOverride ?? getCloudAdapter(session.provider);
  const summary: CloudSyncSummary = {
    provider: session.provider,
    pushed: 0,
    pulled: 0,
    unchanged: 0,
    errors: [],
    updatedProjects: [],
  };

  const remoteFiles = await adapter.listFiles(session);
  const matchedRemoteIds = new Set<string>();
  const nextLocalMap = new Map<string, StoredWorkspaceProject>();

  const findMatchingRemote = (local: StoredWorkspaceProject): CloudRemoteFile | undefined => {
    if (local.cloudSync?.provider === session.provider) {
      const byId = remoteFiles.find((r) => r.remoteId === local.cloudSync?.remoteId);
      if (byId) return byId;
      const byPath = remoteFiles.find(
        (r) => r.remotePath.toLowerCase() === local.cloudSync?.remotePath?.toLowerCase()
      );
      if (byPath) return byPath;
    }
    const expectedName = `${sanitizeFileSlug(local.name)}.vlsi.json`;
    return remoteFiles.find((r) => r.name.toLowerCase() === expectedName);
  };

  // 1. Reconcile all local projects against cloud
  for (const local of localProjects) {
    const match = findMatchingRemote(local);
    if (!match) {
      // Local-only -> push to cloud
      try {
        const uploaded = await adapter.uploadProject(session, local);
        const syncedLocal: StoredWorkspaceProject = {
          ...local,
          cloudSync: {
            provider: session.provider,
            remoteId: uploaded.remoteId,
            remotePath: uploaded.remotePath,
            lastSyncedAt: Date.now(),
          },
        };
        await saveWorkspaceProject(syncedLocal);
        nextLocalMap.set(syncedLocal.id, syncedLocal);
        summary.pushed += 1;
      } catch (err) {
        nextLocalMap.set(local.id, local);
        summary.errors.push(`${local.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }

    matchedRemoteIds.add(match.remoteId);
    const diff = local.updatedAt - match.modifiedAt;

    if (diff > CLOCK_SKEW_TOLERANCE_MS) {
      // Local is newer -> push update to cloud
      try {
        const uploaded = await adapter.uploadProject(session, {
          ...local,
          cloudSync: {
            provider: session.provider,
            remoteId: match.remoteId,
            remotePath: match.remotePath,
            lastSyncedAt: local.cloudSync?.lastSyncedAt,
          },
        });
        const syncedLocal: StoredWorkspaceProject = {
          ...local,
          cloudSync: {
            provider: session.provider,
            remoteId: uploaded.remoteId,
            remotePath: uploaded.remotePath,
            lastSyncedAt: Date.now(),
          },
        };
        await saveWorkspaceProject(syncedLocal);
        nextLocalMap.set(syncedLocal.id, syncedLocal);
        summary.pushed += 1;
      } catch (err) {
        nextLocalMap.set(local.id, local);
        summary.errors.push(`${local.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else if (diff < -CLOCK_SKEW_TOLERANCE_MS) {
      // Remote is newer -> pull update from cloud into local IndexedDB
      try {
        const remotePayload = await adapter.downloadProject(session, match);
        const merged = buildLocalFromRemotePayload(remotePayload, match, fallbackTech, local);
        await saveWorkspaceProject(merged);
        nextLocalMap.set(merged.id, merged);
        summary.pulled += 1;
      } catch (err) {
        nextLocalMap.set(local.id, local);
        summary.errors.push(`${match.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      // Already in sync -> refresh cloud metadata if missing
      const tagged: StoredWorkspaceProject = {
        ...local,
        cloudSync: {
          provider: session.provider,
          remoteId: match.remoteId,
          remotePath: match.remotePath,
          lastSyncedAt: Date.now(),
        },
      };
      if (local.cloudSync?.remoteId !== match.remoteId) {
        await saveWorkspaceProject(tagged);
      }
      nextLocalMap.set(tagged.id, tagged);
      summary.unchanged += 1;
    }
  }

  // 2. Pull any remote-only cloud projects down into local IndexedDB
  for (const remote of remoteFiles) {
    if (matchedRemoteIds.has(remote.remoteId)) continue;
    try {
      const payload = await adapter.downloadProject(session, remote);
      const created = buildLocalFromRemotePayload(payload, remote, fallbackTech);
      await saveWorkspaceProject(created);
      nextLocalMap.set(created.id, created);
      summary.pulled += 1;
    } catch (err) {
      summary.errors.push(`${remote.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  summary.updatedProjects = Array.from(nextLocalMap.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt
  );
  return summary;
}
