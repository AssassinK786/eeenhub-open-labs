import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { handleOAuthPopupCallbackIfPresent } from './engine/cloudSyncEngine';

// If this window is an OAuth2 popup redirect callback (Dropbox / Google Drive),
// hand the authorization response back to the opener tab and close immediately without booting the full CAD app.
const isOAuthPopupHandled = handleOAuthPopupCallbackIfPresent();

// Auto-recover cleanly if a new deploy replaces hashed lazy chunks while an old tab is open
window.addEventListener('vite:preloadError', (event) => {
  const key = 'vlsi-studio-chunk-reload-ts';
  try {
    const last = Number(sessionStorage.getItem(key) || '0');
    const now = Date.now();
    if (now - last > 15_000) {
      sessionStorage.setItem(key, String(now));
      event.preventDefault();
      window.location.reload();
    }
  } catch {
    // Fallback to ChunkErrorBoundary UI if sessionStorage is unavailable
  }
});

if (!isOAuthPopupHandled) {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
