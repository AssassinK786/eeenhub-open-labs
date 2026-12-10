import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
