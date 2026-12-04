import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetChunkReloadStateForTests,
  isChunkLoadError,
  isChunkReloading,
  loadLazyModule,
  reloadOnceForChunkError,
} from './chunkReload.js';

function makeStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

describe('chunkReload', () => {
  const reload = vi.fn();
  const unregister = vi.fn().mockResolvedValue(true);
  const deleteCache = vi.fn().mockResolvedValue(true);
  let storage: ReturnType<typeof makeStorage>;

  beforeEach(() => {
    _resetChunkReloadStateForTests();
    reload.mockReset();
    unregister.mockReset().mockResolvedValue(true);
    deleteCache.mockReset().mockResolvedValue(true);
    storage = makeStorage();
    vi.stubGlobal('sessionStorage', storage);
    vi.stubGlobal('location', { reload });
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ unregister }) },
    });
    vi.stubGlobal('caches', {
      keys: vi.fn().mockResolvedValue(['workbox-precache-v2-https://pogo.remynln.fr/', 'sprites']),
      delete: deleteCache,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('recognizes chunk load failures across Safari, Chrome, Firefox, and Vite CSS preload', () => {
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://pogo.remynln.fr/assets/GamePage.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://pogo.remynln.fr/assets/GamePage.js'))).toBe(true);
    expect(isChunkLoadError(new Error("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
    expect(isChunkLoadError(new Error('Expected a JavaScript-or-Wasm module script'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/index.css'))).toBe(true);
    expect(isChunkLoadError(new Error('ChunkLoadError: empty lazy module'))).toBe(true);
    expect(isChunkLoadError(new TypeError("undefined is not an object (evaluating 'e._result.default')"))).toBe(false);
  });

  it('skips reload when offline', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(reloadOnceForChunkError('ee697bd')).toBe(false);
    expect(isChunkReloading()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('clears stuck workbox precache before reloading when /api/health reports a newer commit', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ commit: '07a801e' }) }));
    expect(reloadOnceForChunkError('ee697bd')).toBe(true);
    expect(isChunkReloading()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith('workbox-precache-v2-https://pogo.remynln.fr/');
    expect(deleteCache).not.toHaveBeenCalledWith('sprites');
  });

  it('reloads without wiping SW precache when server commit matches', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ commit: 'ee697bd' }) }));
    expect(reloadOnceForChunkError('ee697bd')).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(unregister).not.toHaveBeenCalled();
    expect(deleteCache).not.toHaveBeenCalled();
  });

  it('throttles reload across page loads via 30s cooldown, but stays true while already reloading in-memory', () => {
    storage.setItem('chunk-reload-at', String(Date.now()));
    expect(reloadOnceForChunkError('')).toBe(false);

    storage.clear();
    expect(reloadOnceForChunkError('')).toBe(true);
    // Second call during the same page lifecycle still returns true so Suspense stays calm until unload.
    expect(reloadOnceForChunkError('')).toBe(true);
  });

  it('guards against undefined lazy modules instead of crashing React on _result.default', async () => {
    // Simulate cooldown active so the converted ChunkLoadError surfaces cleanly instead of hanging.
    storage.setItem('chunk-reload-at', String(Date.now()));
    const brokenLoader = () => Promise.resolve(undefined as unknown as { default: () => null });
    await expect(loadLazyModule(brokenLoader)).rejects.toThrow('ChunkLoadError: empty lazy module');
  });

  it('suspends cleanly instead of rejecting when a stale chunk triggers reload', async () => {
    const settled = vi.fn();
    const p = loadLazyModule(() => Promise.reject(new TypeError('Importing a module script failed.')));
    void p.then(settled, settled);
    await new Promise((r) => setTimeout(r, 20));
    expect(isChunkReloading()).toBe(true);
    expect(settled).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });
});
