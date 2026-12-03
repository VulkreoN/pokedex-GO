import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App, reloadOnceForChunkError } from './App.js';
import './styles.css';
import { installErrorReporting } from './lib/errorReport.js';
import { markSwUpdateAvailable } from './lib/swUpdate.js';

installErrorReporting();
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault();
  reloadOnceForChunkError();
});
// An installed app on iPhone is woken up rather than started again, and only looks for a new version when started:
// it also looks each time it comes back to the screen, and every half hour while open.
const APP_COMMIT = (import.meta.env.VITE_APP_COMMIT as string | undefined) || '';

const reloadFresh = async (resetStuckSw: boolean) => {
  if (resetStuckSw) {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) await reg.unregister();
      const names = await window.caches?.keys();
      await Promise.all((names ?? []).filter((n) => n.startsWith('workbox-precache')).map((n) => window.caches.delete(n)));
    } catch {}
  }
  window.location.reload();
};

let lastVersionCheck = 0;
const checkServerVersion = () => {
  if (!APP_COMMIT || APP_COMMIT === 'dev') return;
  const now = Date.now();
  if (now - lastVersionCheck < 60_000) return;
  lastVersionCheck = now;
  void fetch('/api/health', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data: { commit?: string } | null) => {
      if (data?.commit && data.commit !== 'dev' && data.commit !== APP_COMMIT) {
        // Server is ahead of this bundle: nudge the SW first, and if the user taps Reload,
        // clear any stuck SW/precache so one click always lands on the latest build.
        void navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
        markSwUpdateAvailable(() => void reloadFresh(true));
      }
    })
    .catch(() => {});
};

// With registerType: 'autoUpdate', the new SW skips waiting & claims clients immediately, so onNeedRefresh
// rarely fires — watching controllerchange ensures open tabs & installed PWAs still get the Reload banner.
if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) markSwUpdateAvailable(() => void reloadFresh(false));
    else hadController = true;
  });
}

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    markSwUpdateAvailable(() => void updateSW(true));
  },
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    const check = () => void registration.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    setInterval(check, 30 * 60_000);
  },
});

// Works even in private/incognito windows where service workers are disabled.
if (APP_COMMIT && APP_COMMIT !== 'dev') {
  window.setTimeout(checkServerVersion, 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkServerVersion();
  });
  setInterval(checkServerVersion, 30 * 60_000);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
