import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/retro-diner.css';
import { App } from './ui/App';
import { initInstallCapture } from './pwa/installManager';
import { shouldRegisterServiceWorker } from './pwa/installGate';

// Capture `beforeinstallprompt` before React mounts so it is never missed.
initInstallCapture();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found in index.html');
}

const root = createRoot(rootEl);
if (new URLSearchParams(window.location.search).has('home')) {
  // Standalone preview with its own wallet. Never mount the career or cloud provider here.
  void import('./home/Apartment').then(({ default: Apartment }) => {
    root.render(<StrictMode><Apartment /></StrictMode>);
  });
} else {
  root.render(<StrictMode><App /></StrictMode>);
}

// Offline-capable service worker (production builds only).
if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  shouldRegisterServiceWorker(window.location.search, navigator.webdriver === true)
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => {
        // Registration failure (private mode, blocked) is non-fatal: the game still runs online.
      });
  });
}
