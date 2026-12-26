/** In-memory fan-out of live events to the app tabs each user has open (single API instance). */
import type { LiveEvent } from '@mydexpogo/shared';

type Listener = (e: LiveEvent) => void;
interface Entry {
  fn: Listener;
  sidHash?: string;
  onClose?: () => void;
}
const listeners = new Map<string, Set<Entry>>();

export const hub = {
  subscribe(userId: string, fn: Listener, opts?: { sidHash?: string; onClose?: () => void }): () => void {
    let set = listeners.get(userId);
    if (!set) listeners.set(userId, (set = new Set()));
    const entry: Entry = { fn, sidHash: opts?.sidHash, onClose: opts?.onClose };
    set.add(entry);
    return () => {
      set!.delete(entry);
      // Called again after a newer tab subscribed into a fresh set: only the emptied set may go, never that one.
      if (!set!.size && listeners.get(userId) === set) listeners.delete(userId);
    };
  },
  emit(userIds: Iterable<string>, e: LiveEvent) {
    for (const id of new Set(userIds)) for (const entry of listeners.get(id) ?? []) entry.fn(e);
  },
  /** Broadcasts an event to every currently connected user tab without a DB lookup. */
  emitAll(e: LiveEvent) {
    for (const set of listeners.values()) for (const entry of set) entry.fn(e);
  },
  /** Immediately terminates all active SSE streams for a user (password change/reset, logout-all, suspension, deletion). */
  disconnectUser(userId: string) {
    const set = listeners.get(userId);
    if (!set) return;
    listeners.delete(userId);
    for (const entry of [...set]) entry.onClose?.();
  },
  /** Immediately terminates all active SSE streams belonging to one revoked session. */
  disconnectSession(sidHash: string) {
    for (const [userId, set] of [...listeners.entries()]) {
      for (const entry of [...set]) {
        if (entry.sidHash === sidHash) {
          set.delete(entry);
          entry.onClose?.();
        }
      }
      if (!set.size && listeners.get(userId) === set) listeners.delete(userId);
    }
  },
  connections: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  countFor: (userId: string) => listeners.get(userId)?.size ?? 0,
};
