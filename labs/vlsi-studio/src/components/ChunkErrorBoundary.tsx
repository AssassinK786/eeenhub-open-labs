import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import type { Language } from '../types/vlsi';

interface ChunkErrorBoundaryProps {
  lang: Language;
  /** Compact inline fallback (e.g. inside SPICE tab / docked pane) vs centered modal overlay */
  variant?: 'inline' | 'modal';
  onDismiss?: () => void;
  children: React.ReactNode;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  message: string;
}

function isDynamicImportFailure(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? '');
  return (
    /Failed to fetch dynamically imported module/i.test(text) ||
    /Importing a module script failed/i.test(text) ||
    /ChunkLoadError/i.test(text) ||
    /Loading chunk .* failed/i.test(text) ||
    /error loading dynamically imported module/i.test(text)
  );
}

/**
 * Bulletproof ErrorBoundary around React.lazy() studio chunks.
 * Prevents white-screen crashes when a cPanel deploy replaces hashed asset files
 * while a user still has an older tab open, or during transient Wi-Fi dropouts.
 */
export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  state: ChunkErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    message: '',
  };

  static getDerivedStateFromError(error: unknown): ChunkErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isDynamicImportFailure(error),
      message: error instanceof Error ? error.message : String(error ?? 'Unknown error'),
    };
  }

  componentDidCatch(error: unknown) {
    // Log silently for debugging without breaking the main canvas workspace
    console.warn('[VLSI Studio] Module load error caught by ChunkErrorBoundary:', error);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, isChunkError: false, message: '' });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { lang, variant = 'inline', onDismiss } = this.props;
    const { isChunkError } = this.state;

    const title = isChunkError
      ? lang === 'en'
        ? 'Studio Updated or Module Offline'
        : 'Yeni Sürüm Yüklendi veya Bağlantı Koptu'
      : lang === 'en'
      ? 'Module Failed to Open'
      : 'Modül Açılamadı';

    const description = isChunkError
      ? lang === 'en'
        ? 'A newer version of VLSI Studio may have been deployed while this tab was open, or the network dropped. Your layout is auto-saved locally — reload to fetch the latest module.'
        : 'Bu sekme açıkken VLSI Studio’nun yeni bir sürümü yüklenmiş veya internet bağlantısı kesilmiş olabilir. Çiziminiz yerel olarak otomatik kaydedildi — güncel modülü yüklemek için sayfayı yenileyin.'
      : lang === 'en'
      ? 'An unexpected error occurred while opening this tool. Your layout canvas is still safe.'
      : 'Bu araç açılırken beklenmeyen bir hata oluştu. Çizim tuvaliniz güvende.';

    const card = (
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 sm:p-5 max-w-md w-full shadow-2xl space-y-3 text-xs text-slate-200">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-600 border border-amber-400/40 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-bold text-white leading-tight">{title}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">{description}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          {onDismiss && (
            <button
              type="button"
              onClick={() => {
                this.handleRetry();
                onDismiss();
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition cursor-pointer"
            >
              {lang === 'en' ? 'Close' : 'Kapat'}
            </button>
          )}
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
            <span>{lang === 'en' ? 'Retry' : 'Tekrar Dene'}</span>
          </button>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 border border-sky-500/40 text-white font-bold shadow-sm transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Reload Studio' : 'Sayfayı Yenile'}</span>
          </button>
        </div>
      </div>
    );

    if (variant === 'modal') {
      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          {card}
        </div>
      );
    }

    return (
      <div className="flex-1 flex items-center justify-center p-4 bg-slate-950/50">
        {card}
      </div>
    );
  }
}
