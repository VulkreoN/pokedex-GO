/**
 * Keeps the app's data on this device (IndexedDB) between visits, so it opens at once with what it showed last
 * time, then refreshes behind. Nothing admin/manager-only is kept, and logging out / switching accounts wipes it all.
 */
import type { QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';

const KEY = 'app-cache';
const LAST_UID_KEY = 'mydexpogo:last-uid';

export const persister = createAsyncStoragePersister({
  storage: { getItem: (k) => get<string>(k).then((v) => v ?? null), setItem: (k, v) => set(k, v), removeItem: (k) => del(k) },
  key: KEY,
  throttleTime: 2000,
});

/** Kept: the player's own things (account, collections, friends, notifications, game tab). Not kept: staff data, and the Pokédex (stored apart). */
const NOT_KEPT = new Set(['tools', 'dataset', 'admin', 'users', 'audit', 'overrides', 'data-status', 'reports', 'client-errors', 'pvp-telemetry', 'feed']);

export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister,
  maxAge: 7 * 86400_000,
  // A new version of the app starts from fresh data.
  buster: import.meta.env.VITE_APP_VERSION || 'dev',
  // "Nobody logged in" is never kept: read back after signing in, it would send the player to the login page.
  dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && !NOT_KEPT.has(String(q.queryKey[0])) && !(q.queryKey[0] === 'me' && q.state.data == null) },
};

const USER_LOCAL_KEYS = [
  'viridian-quest-v1',
  'viridian-quest-reset-seen',
  'johto-quest-v1',
  'johto-quest-sub-v1',
  'mydexpogo:johto-reset-seen',
  'sinnoh-quest-v4',
  'mydexpogo:sinnoh-reset-seen',
  'unova-quest-v1',
  'mydexpogo:unova-reset-seen',
  'mydexpogo:vivillon-pins:v1',
  'lastList',
  'lastAddLists',
  'cry-quiz-unlocked',
  'cry-heard-dexes',
  'gholdengo-coins',
  'gholdengo-coin-count',
  'gholdengo-done',
  'unlocked-teams',
  LAST_UID_KEY,
];

const SECRET_TEAM_SET = new Set(['rocket', 'gameboy', 'missingno', 'deoxys', 'caterpie', 'holo', 'hooh', 'sinnoh', 'unova']);

export function getLastUserId(): string | null {
  try {
    return localStorage.getItem(LAST_UID_KEY);
  } catch {
    return null;
  }
}

export function setLastUserId(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(LAST_UID_KEY, uid);
    else localStorage.removeItem(LAST_UID_KEY);
  } catch {}
}

/** On logout: nothing of the account stays on the device. */
export async function forgetDeviceCache() {
  await Promise.resolve(persister.removeClient()).catch(() => {});
}

/**
 * Purges all account-scoped local/session storage, IndexedDB query cache, and in-memory React Query data
 * (used on logout, account deletion, remote session expiry, and switching accounts on shared devices).
 */
export async function clearAccountClientState(qc?: QueryClient): Promise<void> {
  await forgetDeviceCache();
  try {
    for (const k of USER_LOCAL_KEYS) localStorage.removeItem(k);
    // Remove per-collection template sync markers without touching unrelated preferences.
    const dynamicKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith('templateSynced:')) dynamicKeys.push(k);
    }
    for (const k of dynamicKeys) localStorage.removeItem(k);
    const activeTeam = localStorage.getItem('team');
    if (activeTeam && SECRET_TEAM_SET.has(activeTeam)) {
      localStorage.removeItem('team');
      if (typeof document !== 'undefined') delete document.documentElement.dataset.team;
    }
  } catch {}
  try {
    sessionStorage.removeItem('selection');
  } catch {}
  if (qc) {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'dataset' && q.queryKey[0] !== 'me' });
  }
}
