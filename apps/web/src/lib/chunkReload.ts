import { lazy, type ComponentType } from 'react';

const CHUNK_RELOAD_KEY = 'chunk-reload-at';
const RELOAD_COOLDOWN_MS = 30_000;
const HEALTH_CHECK_TIMEOUT_MS = 1_500;
const APP_COMMIT = (import.meta.env.VITE_APP_COMMIT as string | undefined) || '';

let reloading = false;

/** True when a dynamic import or lazy route failed because a newer deploy replaced its hashed asset. */
export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /is not a valid JavaScript MIME type|Expected a JavaScript-or-Wasm module script|Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(msg);
}

/** True once this tab has already started a chunk-error reload (keeps Suspense/ErrorBoundary calm until unload). */
export function isChunkReloading(): boolean {
  return reloading;
}

/** Clears any stuck Service Worker / Workbox precache (when requested) and reloads the current page. */
export async function reloadFresh(resetStuckSw: boolean): Promise<void> {
  if (resetStuckSw) {
    try {
      const reg = await globalThis.navigator?.serviceWorker?.getRegistration();
      if (reg) await reg.unregister();
      const names = await globalThis.caches?.keys();
      await Promise.all((names ?? []).filter((n) => n.startsWith('workbox-precache')).map((n) => globalThis.caches.delete(n)));
    } catch {}
  }
  globalThis.location.reload();
}

/** True when the server is reachable and serving a different commit than this bundle. */
async function isServerAhead(appCommit: string): Promise<boolean> {
  if (!appCommit || appCommit === 'dev') return false;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), HEALTH_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch('/api/health', { cache: 'no-store', signal: ac.signal });
    if (!res.ok) return false;
    const data = (await res.json()) as { commit?: string } | null;
    return Boolean(data?.commit && data.commit !== 'dev' && data.commit !== appCommit);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reloads the page at most once per 30 s so a stale tab seamlessly picks up the newly deployed bundle.
 * If the server is ahead of this bundle, clears any stuck SW precache first so the reload doesn't loop on stale HTML.
 */
export function reloadOnceForChunkError(appCommit = APP_COMMIT): boolean {
  if (reloading) return true;
  if (typeof globalThis.navigator !== 'undefined' && globalThis.navigator.onLine === false) return false;
  try {
    const last = Number(globalThis.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0');
    if (Date.now() - last < RELOAD_COOLDOWN_MS) return false;
    globalThis.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {}
  reloading = true;
  void isServerAhead(appCommit)
    .then((ahead) => reloadFresh(ahead))
    .catch(() => globalThis.location.reload());
  return true;
}

/**
 * Resolves a lazy module factory with stale-deploy resilience:
 * - Guards against empty/undefined modules (which would otherwise crash React inside `e._result.default`).
 * - Triggers a one-shot reload on chunk load failure and returns a pending promise until the page unloads.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadLazyModule<T extends { default: ComponentType<any> }>(loader: () => Promise<T>): Promise<T> {
  return loader()
    .then((mod) => {
      if (!mod || !mod.default) throw new Error('ChunkLoadError: empty lazy module');
      return mod;
    })
    .catch((err) => {
      if (isChunkLoadError(err) && reloadOnceForChunkError()) {
        return new Promise<T>(() => {});
      }
      throw err;
    });
}

/** React.lazy wrapper using `loadLazyModule`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyRoute<T extends { default: ComponentType<any> }>(loader: () => Promise<T>) {
  return lazy(() => loadLazyModule(loader));
}

/** Test-only reset for the in-memory reloading flag. */
export function _resetChunkReloadStateForTests() {
  reloading = false;
}
