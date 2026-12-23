import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/retro-diner.css';
import './ui/styles/home-base.css';
import { App } from './ui/App';
import { watchForUpdates, checkForUpdates } from './pwa/updates';
import { initInstallCapture } from './pwa/installManager';
import { shouldRegisterServiceWorker } from './pwa/installGate';
import { isAndroidApp } from './native/platform';
import { CrashScreen } from './reports/CrashScreen';
import { startReports } from './reports/reports';

// First, so a fault while starting is caught too.
startReports();

// Capture `beforeinstallprompt` before React mounts so it is never missed.
if (!isAndroidApp) initInstallCapture();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found in index.html');
}

createRoot(rootEl).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </StrictMode>,
);

// Offline-capable service worker (production builds only).
if (
  import.meta.env.PROD &&
  !isAndroidApp &&
  'serviceWorker' in navigator &&
  shouldRegisterServiceWorker(window.location.search, navigator.webdriver === true)
) {
  watchForUpdates(navigator.serviceWorker);
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' })
      .then(registration => {
        // Some restricted browser profiles resolve registration with no worker.
        if (registration) checkForUpdates(registration);
      })
      .catch(() => {
        // Registration failure (private mode, blocked) is non-fatal: the game still runs online.
      });
  });
}
