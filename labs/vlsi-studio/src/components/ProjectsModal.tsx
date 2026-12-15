import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Cloud,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  HardDrive,
  KeyRound,
  Link2,
  Link2Off,
  Loader2,
  LogOut,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  computeWorkspaceStorageStats,
  formatRelativeTimestamp,
  formatStorageBytes,
  isFileSystemAccessSupported,
  type ProjectSaveStatus,
  type StoredWorkspaceProject,
} from '../engine/projectWorkspaceStore';
import {
  getCloudClientId,
  getOAuthRedirectUri,
  saveLocalCloudClientId,
  type CloudProviderId,
  type CloudSession,
  type CloudSyncSummary,
} from '../engine/cloudSyncEngine';

interface ProjectsModalProps {
  lang: Language;
  projects: StoredWorkspaceProject[];
  activeProjectId: string;
  activeProjectName: string;
  activeCellName: string;
  activeTechName: string;
  activeMosfetCount: number;
  activeBoxCount: number;
  saveStatus: ProjectSaveStatus;
  lastSavedAt: number | null;
  linkedDiskFileName: string | null;
  cloudSessions: Record<CloudProviderId, CloudSession | null>;
  cloudBusyProvider: CloudProviderId | null;
  cloudLastSummary: CloudSyncSummary | null;
  cloudError: string | null;
  onSelectProject: (projectId: string) => void;
  onCreateNewProject: (name: string) => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onDuplicateProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onExportProjectJson: (projectId?: string) => void;
  onExportWorkspaceBundle: () => void;
  onSaveNow: () => void;
  onOpenDiskFile: () => void;
  onSaveAsDiskFile: () => void;
  onUnlinkDiskFile: () => void;
  onImportFromUpload: () => void;
  onConnectCloud: (provider: CloudProviderId) => void;
  onDisconnectCloud: (provider: CloudProviderId) => void;
  onSyncCloud: (provider: CloudProviderId) => void;
  onClose: () => void;
}

const SiliconThumb: React.FC<{ project: StoredWorkspaceProject }> = ({ project }) => {
  const rects = project.previewRects ?? [];
  const b = project.previewBounds;

  if (rects.length === 0 || !b) {
    return (
      <div
        className="w-[64px] h-[42px] rounded-[4px] border border-slate-700/80 shrink-0 overflow-hidden"
        style={{ backgroundColor: '#090d16' }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 64 42" className="w-full h-full">
          <path
            d="M 16 0 V 42 M 32 0 V 42 M 48 0 V 42 M 0 14 H 64 M 0 28 H 64"
            stroke="#1e293b"
            strokeWidth="0.65"
          />
        </svg>
      </div>
    );
  }

  const spanX = Math.max(1, b.maxX - b.minX);
  const spanY = Math.max(1, b.maxY - b.minY);
  const padX = spanX * 0.1;
  const padY = spanY * 0.1;
  const vbX = b.minX - padX;
  const vbY = b.minY - padY;
  const vbW = spanX + padX * 2;
  const vbH = spanY + padY * 2;

  return (
    <div
      className="w-[64px] h-[42px] rounded-[4px] border border-slate-700/80 shrink-0 overflow-hidden"
      style={{ backgroundColor: '#090d16' }}
      aria-hidden="true"
    >
      <svg
        viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full"
      >
        {rects.map((r, i) => (
          <rect
            key={i}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            fill={r.c}
            fillOpacity={0.82}
          />
        ))}
      </svg>
    </div>
  );
};

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  lang,
  projects,
  activeProjectId,
  activeProjectName,
  activeCellName,
  activeTechName,
  activeMosfetCount,
  activeBoxCount,
  saveStatus,
  lastSavedAt,
  linkedDiskFileName,
  cloudSessions,
  cloudBusyProvider,
  cloudLastSummary,
  cloudError,
  onSelectProject,
  onCreateNewProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onExportProjectJson,
  onExportWorkspaceBundle,
  onSaveNow,
  onOpenDiskFile,
  onSaveAsDiskFile,
  onUnlinkDiskFile,
  onImportFromUpload,
  onConnectCloud,
  onDisconnectCloud,
  onSyncCloud,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'local' | 'cloud'>('local');
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Cloud client-ID local override UI (only shown if no build-time env ID is configured)
  const [configProvider, setConfigProvider] = useState<CloudProviderId | null>(null);
  const [clientIdDraft, setClientIdDraft] = useState('');
  const [configVersion, setConfigVersion] = useState(0);
  const [copiedRedirect, setCopiedRedirect] = useState(false);

  const fsSupported = useMemo(() => isFileSystemAccessSupported(), []);
  const storageStats = useMemo(() => computeWorkspaceStorageStats(projects), [projects]);
  const redirectUri = useMemo(() => getOAuthRedirectUri(), []);

  const dropboxConfig = useMemo(
    () => getCloudClientId('dropbox'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [configVersion]
  );
  const gdriveConfig = useMemo(
    () => getCloudClientId('google_drive'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [configVersion]
  );

  const anyCloudConnected = Boolean(cloudSessions.dropbox || cloudSessions.google_drive);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (renamingId) {
          setRenamingId(null);
          return;
        }
        if (isCreatingNew) {
          setIsCreatingNew(false);
          return;
        }
        if (confirmDeleteId) {
          setConfirmDeleteId(null);
          return;
        }
        if (configProvider) {
          setConfigProvider(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, renamingId, isCreatingNew, confirmDeleteId, configProvider]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.cellName.toLowerCase().includes(q) ||
        p.techName.toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  const isActiveSaved = useMemo(
    () => projects.some((p) => p.id === activeProjectId),
    [projects, activeProjectId]
  );

  const submitNewProject = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newProjectName.trim() || (lang === 'en' ? 'Untitled_Chip' : 'Yeni_Cip');
    onCreateNewProject(clean);
    setNewProjectName('');
    setIsCreatingNew(false);
  };

  const startRename = (id: string, currentName: string) => {
    setConfirmDeleteId(null);
    setRenamingId(id);
    setRenameDraft(currentName);
  };

  const commitRename = (id: string) => {
    const clean = renameDraft.trim();
    if (clean) {
      onRenameProject(id, clean);
    }
    setRenamingId(null);
  };

  const openProviderConfig = (provider: CloudProviderId) => {
    if (configProvider === provider) {
      setConfigProvider(null);
      return;
    }
    const existing = getCloudClientId(provider);
    setClientIdDraft(existing.source === 'local' ? existing.clientId : '');
    setConfigProvider(provider);
  };

  const handleSaveProviderClientId = (e: React.FormEvent, provider: CloudProviderId) => {
    e.preventDefault();
    saveLocalCloudClientId(provider, clientIdDraft);
    setConfigVersion((v) => v + 1);
    setConfigProvider(null);
  };

  const handleCopyRedirectUri = () => {
    navigator.clipboard?.writeText(redirectUri).catch(() => {});
    setCopiedRedirect(true);
    window.setTimeout(() => setCopiedRedirect(false), 1800);
  };

  const providerDefs: Array<{
    id: CloudProviderId;
    title: string;
    scopeEn: string;
    scopeTr: string;
    config: { clientId: string; source: 'env' | 'local' | 'none' };
    session: CloudSession | null;
    placeholder: string;
  }> = [
    {
      id: 'dropbox',
      title: 'Dropbox',
      scopeEn: 'App Folder (/Apps/VLSI Studio/) · OAuth2 PKCE',
      scopeTr: 'Uygulama Klasörü (/Apps/VLSI Studio/) · OAuth2 PKCE',
      config: dropboxConfig,
      session: cloudSessions.dropbox,
      placeholder: lang === 'en' ? 'Dropbox App Key (Client ID)' : 'Dropbox App Key (Client ID)',
    },
    {
      id: 'google_drive',
      title: 'Google Drive',
      scopeEn: 'VLSI Studio folder only (drive.file scope)',
      scopeTr: 'Yalnızca VLSI Studio klasörü (drive.file izni)',
      config: gdriveConfig,
      session: cloudSessions.google_drive,
      placeholder:
        lang === 'en'
          ? 'Google OAuth 2.0 Web Client ID (…apps.googleusercontent.com)'
          : 'Google OAuth 2.0 Web Client ID (…apps.googleusercontent.com)',
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Projects' : 'Projeler'}
      data-testid="projects-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[84dvh] rounded-xl bg-slate-900 border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* ==================== PRECISION CAD DIALOG HEADER ==================== */}
        <header className="px-4 py-3 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-white">
              {lang === 'en' ? 'Projects' : 'Projeler'}
            </h2>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
              {storageStats.projectCount} · {formatStorageBytes(storageStats.estimatedBytes)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="projects-new-btn"
              onClick={() => {
                setActiveTab('local');
                setIsCreatingNew((v) => !v);
                setNewProjectName('');
              }}
              className="px-2.5 py-1.5 rounded-md bg-sky-700 hover:bg-sky-600 border border-sky-500/40 text-[11.5px] font-semibold text-white flex items-center gap-1.5 transition cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'New Project' : 'Yeni Proje'}</span>
            </button>
            <button
              type="button"
              data-testid="projects-close-btn"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              aria-label={lang === 'en' ? 'Close' : 'Kapat'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* ==================== FLUSH HAIRLINE TABS (LOCAL | CLOUD SYNC) ==================== */}
        <div
          role="tablist"
          aria-label={lang === 'en' ? 'Workspace sections' : 'Çalışma alanı sekmeleri'}
          className="px-4 bg-slate-950/60 border-b border-slate-800 flex items-center gap-4 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'local'}
            data-testid="projects-tab-local"
            onClick={() => setActiveTab('local')}
            className={`py-2 text-xs font-medium border-b-2 -mb-px flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'local'
                ? 'border-sky-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>{lang === 'en' ? 'Local Workspace' : 'Yerel Projeler'}</span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {projects.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cloud'}
            data-testid="projects-tab-cloud"
            onClick={() => setActiveTab('cloud')}
            className={`py-2 text-xs font-medium border-b-2 -mb-px flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'cloud'
                ? 'border-sky-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 text-slate-400" />
            <span>{lang === 'en' ? 'Cloud Sync' : 'Bulut Senkronu'}</span>
            {anyCloudConnected && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-400"
                aria-label={lang === 'en' ? 'Connected' : 'Bağlı'}
              />
            )}
          </button>
        </div>

        {/* ==================== TAB 1: LOCAL WORKSPACE ==================== */}
        {activeTab === 'local' && (
          <>
            {isCreatingNew && (
              <form
                onSubmit={submitNewProject}
                className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center gap-2 shrink-0"
              >
                <input
                  id="new-project-name-input"
                  data-testid="projects-new-name-input"
                  type="text"
                  autoFocus
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? 'Project name (e.g. Lab4_Miller_OTA)'
                      : 'Proje adı (örn. Lab4_Miller_OTA)'
                  }
                  aria-label={lang === 'en' ? 'Project name' : 'Proje adı'}
                  className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 focus:border-sky-500 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="projects-create-confirm-btn"
                  className="px-3 py-1.5 rounded-md bg-sky-700 hover:bg-sky-600 text-xs font-semibold text-white cursor-pointer"
                >
                  {lang === 'en' ? 'Create' : 'Oluştur'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreatingNew(false)}
                  className="px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  {lang === 'en' ? 'Cancel' : 'İptal'}
                </button>
              </form>
            )}

            {/* Single Unified Command & Sync Bar */}
            <div className="px-4 py-2 bg-slate-950/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={lang === 'en' ? 'Filter…' : 'Filtrele…'}
                  aria-label={lang === 'en' ? 'Filter projects' : 'Projeleri filtrele'}
                  className="w-full pl-8 pr-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 focus:border-slate-600 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  data-testid="projects-save-now-btn"
                  onClick={onSaveNow}
                  className="px-2.5 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-[11.5px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
                  title={lang === 'en' ? 'Save current workspace (Ctrl+S)' : 'Aktif çalışmayı kaydet (Ctrl+S)'}
                >
                  {saveStatus === 'saving' ? (
                    <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{lang === 'en' ? 'Save' : 'Kaydet'}</span>
                  <span className="font-mono text-[10.5px] text-slate-500">⌃S</span>
                </button>

                {fsSupported &&
                  (linkedDiskFileName ? (
                    <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-200">
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                        aria-hidden="true"
                      />
                      <Link2 className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="max-w-[140px] truncate" title={linkedDiskFileName}>
                        {linkedDiskFileName}
                      </span>
                      <button
                        type="button"
                        onClick={onUnlinkDiskFile}
                        className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
                        title={lang === 'en' ? 'Unlink file' : 'Bağlantıyı kes'}
                        aria-label={lang === 'en' ? 'Unlink file' : 'Bağlantıyı kes'}
                      >
                        <Link2Off className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="projects-link-disk-btn"
                      onClick={onSaveAsDiskFile}
                      className="px-2.5 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-[11.5px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
                      title={
                        lang === 'en'
                          ? 'Bind a .vlsi.json on disk (e.g. local Drive, Dropbox, OneDrive, or Git folder) for direct Ctrl+S saving'
                          : 'Doğrudan Ctrl+S kaydı için diskte (Drive, Dropbox, OneDrive veya Git klasöründe) bir .vlsi.json dosyası bağlayın'
                      }
                    >
                      <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                      <span>{lang === 'en' ? 'Link File…' : 'Dosya Bağla…'}</span>
                    </button>
                  ))}

                {fsSupported && (
                  <button
                    type="button"
                    data-testid="projects-open-disk-btn"
                    onClick={onOpenDiskFile}
                    className="px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-[11.5px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
                    title={lang === 'en' ? 'Open .vlsi.json from disk and keep linked' : 'Diskten .vlsi.json aç ve bağlı tut'}
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
                    <span>{lang === 'en' ? 'Open…' : 'Aç…'}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="projects-import-btn"
                  onClick={onImportFromUpload}
                  className="px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-[11.5px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
                  title={lang === 'en' ? 'Import .vlsi.json, .gds, or .mag' : '.vlsi.json, .gds veya .mag içe aktar'}
                >
                  <Upload className="w-3.5 h-3.5 text-slate-400" />
                  <span>{lang === 'en' ? 'Import' : 'İçe Aktar'}</span>
                </button>

                <button
                  type="button"
                  data-testid="projects-backup-all-btn"
                  onClick={onExportWorkspaceBundle}
                  disabled={projects.length === 0}
                  className="p-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 disabled:opacity-35 border border-slate-700/80 text-slate-300 hover:text-white transition cursor-pointer"
                  title={lang === 'en' ? 'Backup all projects (.vlsi-workspace.json)' : 'Tüm projeleri yedekle (.vlsi-workspace.json)'}
                  aria-label={lang === 'en' ? 'Backup all projects' : 'Tüm projeleri yedekle'}
                >
                  <Archive className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {!isActiveSaved && (
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-slate-500 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {activeProjectName}
                      <span className="ml-2 font-mono text-[11px] font-normal text-slate-400">
                        {lang === 'en' ? 'Current session (not saved yet)' : 'Aktif oturum (henüz kaydedilmedi)'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
                      {activeCellName} · {activeTechName} · {activeMosfetCount} MOS · {activeBoxCount}{' '}
                      {lang === 'en' ? 'shapes' : 'şekil'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSaveNow}
                  className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11.5px] font-medium text-white shrink-0 cursor-pointer"
                >
                  {lang === 'en' ? 'Save to Workspace' : 'Çalışma Alanına Kaydet'}
                </button>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-800/80 bg-slate-900">
              {filteredProjects.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-1.5">
                  <p className="text-[13px] font-medium text-slate-200">
                    {projects.length === 0
                      ? lang === 'en'
                        ? 'No saved projects yet'
                        : 'Henüz kayıtlı proje yok'
                      : lang === 'en'
                      ? 'No matching projects'
                      : 'Eşleşen proje bulunamadı'}
                  </p>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    {projects.length === 0
                      ? lang === 'en'
                        ? 'Edits auto-save locally to IndexedDB. Press Ctrl+S to save the current session immediately.'
                        : 'Düzenlemeler tarayıcıya (IndexedDB) otomatik kaydedilir. Mevcut oturumu hemen kaydetmek için Ctrl+S kullanın.'
                      : lang === 'en'
                      ? 'Clear the filter to list all saved projects.'
                      : 'Tüm projeleri görmek için filtreyi temizleyin.'}
                  </p>
                </div>
              ) : (
                filteredProjects.map((proj) => {
                  const isActive = proj.id === activeProjectId;
                  const isEditing = renamingId === proj.id;
                  const isConfirmingDel = confirmDeleteId === proj.id;
                  const cloudLabel =
                    proj.cloudSync?.provider === 'dropbox'
                      ? 'Dropbox'
                      : proj.cloudSync?.provider === 'google_drive'
                      ? 'Google Drive'
                      : null;
                  const metaParts = [
                    proj.cellName,
                    proj.techName.split('—')[0].trim(),
                    `${proj.mosfetCount} MOS`,
                    proj.hasSchematic ? 'SCH' : null,
                    proj.hasRtlMacros ? 'RTL' : null,
                    cloudLabel,
                  ].filter(Boolean);

                  return (
                    <div
                      key={proj.id}
                      data-testid={`project-row-${proj.id}`}
                      className={`px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 transition ${
                        isActive ? 'bg-slate-800/45' : 'hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1 w-full">
                        <SiliconThumb project={proj} />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 min-w-0">
                            {isActive && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                                title={lang === 'en' ? 'Active project' : 'Aktif proje'}
                              />
                            )}
                            {isEditing ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  commitRename(proj.id);
                                }}
                                className="inline-flex items-center gap-1"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  className="px-2 py-0.5 rounded bg-slate-950 border border-sky-500 text-xs font-medium text-white focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  className="p-1 rounded bg-sky-700 hover:bg-sky-600 text-white cursor-pointer"
                                  aria-label={lang === 'en' ? 'Save name' : 'Adı kaydet'}
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingId(null)}
                                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                                  aria-label={lang === 'en' ? 'Cancel rename' : 'İptal'}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isActive) onSelectProject(proj.id);
                                }}
                                className={`text-[13px] font-semibold truncate text-left ${
                                  isActive
                                    ? 'text-white cursor-default'
                                    : 'text-slate-100 hover:text-sky-300 cursor-pointer'
                                }`}
                              >
                                {proj.name}
                              </button>
                            )}
                            {proj.linkedFileName && (
                              <span
                                className="hidden sm:inline font-mono text-[11px] text-slate-400 truncate max-w-[140px]"
                                title={proj.linkedFileName}
                              >
                                · {proj.linkedFileName}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                            <span className="truncate">{metaParts.join(' · ')}</span>
                          </div>
                        </div>
                      </div>

                      <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-1 pt-1.5 sm:pt-0 border-t border-slate-800/60 sm:border-t-0 shrink-0">
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums sm:hidden md:inline md:mr-2">
                          {formatRelativeTimestamp(proj.updatedAt, lang)}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">

                        {!isActive && (
                          <button
                            type="button"
                            data-testid={`project-open-${proj.id}`}
                            onClick={() => onSelectProject(proj.id)}
                            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11.5px] font-medium text-slate-100 hover:text-white transition cursor-pointer mr-0.5"
                          >
                            {lang === 'en' ? 'Open' : 'Aç'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => startRename(proj.id, proj.name)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                          title={lang === 'en' ? 'Rename' : 'Yeniden adlandır'}
                          aria-label={lang === 'en' ? 'Rename' : 'Yeniden adlandır'}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          data-testid={`project-duplicate-${proj.id}`}
                          onClick={() => onDuplicateProject(proj.id)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                          title={lang === 'en' ? 'Duplicate' : 'Kopyala'}
                          aria-label={lang === 'en' ? 'Duplicate' : 'Kopyala'}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onExportProjectJson(proj.id)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                          title={lang === 'en' ? 'Export .vlsi.json' : '.vlsi.json indir'}
                          aria-label={lang === 'en' ? 'Export .vlsi.json' : '.vlsi.json indir'}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>

                        {isConfirmingDel ? (
                          <div className="inline-flex items-center gap-1 pl-1">
                            <button
                              type="button"
                              data-testid={`project-delete-confirm-${proj.id}`}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteProject(proj.id);
                              }}
                              className="px-2 py-1 rounded bg-rose-700 hover:bg-rose-600 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              {lang === 'en' ? 'Delete' : 'Sil'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded text-[11px] font-medium text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                            >
                              {lang === 'en' ? 'Cancel' : 'İptal'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid={`project-delete-${proj.id}`}
                            onClick={() => setConfirmDeleteId(proj.id)}
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
                            title={lang === 'en' ? 'Delete' : 'Sil'}
                            aria-label={lang === 'en' ? 'Delete' : 'Sil'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* ==================== TAB 2: DIRECT CLOUD SYNC (DROPBOX & GOOGLE DRIVE) ==================== */}
        {activeTab === 'cloud' && (
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-800/80 bg-slate-900">
            {cloudError && (
              <div
                role="alert"
                className="px-4 py-2.5 bg-rose-950/35 border-b border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2"
              >
                <span>{cloudError}</span>
              </div>
            )}

            {cloudLastSummary && (
              <div className="px-4 py-2 bg-slate-950/70 text-[11px] font-mono text-slate-300 tabular-nums flex items-center justify-between gap-2">
                <span>
                  {cloudLastSummary.provider === 'dropbox' ? 'Dropbox' : 'Google Drive'} ·{' '}
                  {lang === 'en'
                    ? `${cloudLastSummary.pushed} pushed · ${cloudLastSummary.pulled} pulled · ${cloudLastSummary.unchanged} up to date`
                    : `${cloudLastSummary.pushed} yüklendi · ${cloudLastSummary.pulled} indirildi · ${cloudLastSummary.unchanged} güncel`}
                </span>
                {cloudLastSummary.errors.length > 0 && (
                  <span className="text-rose-300">
                    {cloudLastSummary.errors.length}{' '}
                    {lang === 'en' ? 'error(s)' : 'hata'}
                  </span>
                )}
              </div>
            )}

            {providerDefs.map((prov) => {
              const isBusy = cloudBusyProvider === prov.id;
              const isConnected = Boolean(prov.session);
              const isConfigured = Boolean(prov.config.clientId);
              const isConfigOpen = configProvider === prov.id;

              return (
                <div key={prov.id} data-testid={`cloud-provider-${prov.id}`}>
                  <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isConnected ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="text-[13px] font-semibold text-white">
                          {prov.title}
                        </span>
                        {prov.session?.accountEmail && (
                          <span className="font-mono text-[11px] text-slate-400 truncate max-w-[240px]">
                            {prov.session.accountEmail}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 pl-3.5">
                        {lang === 'en' ? prov.scopeEn : prov.scopeTr}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 pl-3.5 sm:pl-0">
                      {isConnected ? (
                        <>
                          <button
                            type="button"
                            data-testid={`cloud-sync-${prov.id}`}
                            disabled={isBusy}
                            onClick={() => onSyncCloud(prov.id)}
                            className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-[11.5px] font-medium text-white flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 text-slate-300 ${isBusy ? 'animate-spin' : ''}`}
                            />
                            <span>{lang === 'en' ? 'Sync Now' : 'Şimdi Senkronla'}</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`cloud-disconnect-${prov.id}`}
                            disabled={isBusy}
                            onClick={() => onDisconnectCloud(prov.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                            title={lang === 'en' ? 'Disconnect' : 'Bağlantıyı kes'}
                            aria-label={lang === 'en' ? 'Disconnect' : 'Bağlantıyı kes'}
                          >
                            <LogOut className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : isConfigured ? (
                        <>
                          <button
                            type="button"
                            data-testid={`cloud-connect-${prov.id}`}
                            disabled={isBusy}
                            onClick={() => onConnectCloud(prov.id)}
                            className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-[11.5px] font-semibold text-white flex items-center gap-1.5 transition cursor-pointer"
                          >
                            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>{lang === 'en' ? 'Connect' : 'Bağlan'}</span>
                          </button>
                          {prov.config.source === 'local' && (
                            <button
                              type="button"
                              data-testid={`cloud-config-${prov.id}`}
                              onClick={() => openProviderConfig(prov.id)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                              title={lang === 'en' ? 'Edit Client ID' : 'Client ID düzenle'}
                              aria-label={lang === 'en' ? 'Edit Client ID' : 'Client ID düzenle'}
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          data-testid={`cloud-config-${prov.id}`}
                          onClick={() => openProviderConfig(prov.id)}
                          className="px-2.5 py-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-[11.5px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                          <span>{lang === 'en' ? 'Configure…' : 'Yapılandır…'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Optional Inline Client-ID Setup Drawer (hidden once site env key is set) */}
                  {isConfigOpen && (
                    <form
                      onSubmit={(e) => handleSaveProviderClientId(e, prov.id)}
                      className="px-4 py-3 bg-slate-950 border-t border-slate-800/90 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          autoFocus
                          data-testid={`cloud-clientid-input-${prov.id}`}
                          value={clientIdDraft}
                          onChange={(e) => setClientIdDraft(e.target.value)}
                          placeholder={prov.placeholder}
                          aria-label={prov.placeholder}
                          className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 focus:border-sky-500 font-mono text-[11.5px] text-white placeholder:text-slate-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          data-testid={`cloud-clientid-save-${prov.id}`}
                          className="px-3 py-1.5 rounded-md bg-sky-700 hover:bg-sky-600 text-xs font-semibold text-white cursor-pointer"
                        >
                          {lang === 'en' ? 'Save Key' : 'Kaydet'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfigProvider(null)}
                          className="px-2 py-1.5 rounded-md text-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                        >
                          {lang === 'en' ? 'Cancel' : 'İptal'}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                        <span className="truncate">
                          Redirect URI: <span className="text-slate-200">{redirectUri}</span>
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyRedirectUri}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] text-slate-200 shrink-0 cursor-pointer"
                        >
                          {copiedRedirect
                            ? lang === 'en'
                              ? 'Copied'
                              : 'Kopyalandı'
                            : lang === 'en'
                            ? 'Copy URI'
                            : 'URI Kopyala'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}

            {/* Local Desktop Cloud Folder Alternative (Zero OAuth) */}
            {fsSupported && (
              <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/35">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        linkedDiskFileName ? 'bg-emerald-400' : 'bg-slate-600'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-[13px] font-semibold text-white">
                      {lang === 'en' ? 'Local Synced Folder' : 'Yerel Senkronlu Klasör'}
                    </span>
                    {linkedDiskFileName && (
                      <span className="font-mono text-[11px] text-slate-400 truncate max-w-[200px]">
                        {linkedDiskFileName}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 pl-3.5">
                    {lang === 'en'
                      ? 'Save directly into local Drive, Dropbox, OneDrive, or Git folder via Ctrl+S'
                      : 'Bilgisayardaki Drive, Dropbox, OneDrive veya Git klasörüne doğrudan Ctrl+S ile kaydet'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 pl-3.5 sm:pl-0">
                  {linkedDiskFileName ? (
                    <button
                      type="button"
                      onClick={onUnlinkDiskFile}
                      className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11.5px] font-medium text-slate-200 cursor-pointer"
                    >
                      {lang === 'en' ? 'Unlink' : 'Bağlantıyı Kes'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSaveAsDiskFile}
                      className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11.5px] font-medium text-slate-200 cursor-pointer"
                    >
                      {lang === 'en' ? 'Link File…' : 'Dosya Bağla…'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== MINIMAL QUIET STATUS BAR ==================== */}
        <footer className="px-4 py-2 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-3 text-[11px] font-mono text-slate-400 shrink-0">
          <span className="truncate">
            {activeTab === 'cloud'
              ? lang === 'en'
                ? 'Direct browser-to-cloud OAuth2 · Tokens in session memory only'
                : 'Tarayıcıdan buluta doğrudan OAuth2 · Oturum belirteci yalnızca bellekte'
              : lastSavedAt
              ? lang === 'en'
                ? `Auto-saved ${formatRelativeTimestamp(lastSavedAt, lang)}`
                : `Otomatik kayıt: ${formatRelativeTimestamp(lastSavedAt, lang)}`
              : lang === 'en'
              ? 'Local IndexedDB auto-save'
              : 'Yerel IndexedDB otomatik kayıt'}
          </span>
          <span className="hidden sm:inline truncate text-slate-500">
            {lang === 'en'
              ? 'Drop .vlsi.json / .gds anywhere'
              : '.vlsi.json / .gds sürükleyip bırakın'}
          </span>
        </footer>
      </div>
    </div>
  );
};
