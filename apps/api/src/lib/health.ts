/**
 * Last success and failure of each outside source the API reads, for the admin panel; and a word to the admins when
 * one stays down. A source is "down" once it has failed for half an hour without a single success in between (a
 * blip is not worth a message), and says so at most once a day; when it answers again after that, it says so too.
 */
export type SourceName = 'dataset' | 'research' | 'promo' | 'pvpoke' | 'raids' | 'hunts' | 'events' | 'eventPages' | 'fandom' | 'serebii' | 'feed';
export interface SourceHealth { okAt: string | null; errorAt: string | null; error: string | null }

const DOWN_AFTER_MS = 30 * 60_000;
const ONCE_A_DAY_MS = 24 * 3600_000;

const state = new Map<SourceName, SourceHealth>();
const watch = new Map<SourceName, { downSince: number | null; alertedAt: number | null; alerted: boolean }>();
type Listener = (name: SourceName, info: { error?: string; since: Date }) => void;
const downListeners = new Set<Listener>();
const upListeners = new Set<Listener>();

/** Called when a source has been failing long enough, at most once a day per source. */
export const onSourceDown = (l: Listener) => void downListeners.add(l);
/** Called when a source that was reported down answers again. */
export const onSourceUp = (l: Listener) => void upListeners.add(l);

export function recordSource(name: SourceName, error?: unknown, now = Date.now()) {
  const prev = state.get(name) ?? { okAt: null, errorAt: null, error: null };
  const at = new Date(now).toISOString();
  const w = watch.get(name) ?? { downSince: null, alertedAt: null, alerted: false };
  watch.set(name, w);
  if (error === undefined) {
    state.set(name, { ...prev, okAt: at });
    if (w.alerted && w.downSince !== null) upListeners.forEach((l) => l(name, { since: new Date(w.downSince!) }));
    w.downSince = null;
    w.alerted = false;
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  state.set(name, { ...prev, errorAt: at, error: message });
  w.downSince ??= now;
  if (now - w.downSince >= DOWN_AFTER_MS && (w.alertedAt === null || now - w.alertedAt >= ONCE_A_DAY_MS)) {
    w.alertedAt = now;
    w.alerted = true;
    downListeners.forEach((l) => l(name, { error: message, since: new Date(w.downSince!) }));
  }
}

/** Wraps a fetch of a source: records how it went, passes the result or the error on. */
export async function tracked<T>(name: SourceName, run: () => Promise<T>): Promise<T> {
  try {
    const out = await run();
    recordSource(name);
    return out;
  } catch (e) {
    recordSource(name, e);
    throw e;
  }
}

export const sourceHealth = () => Object.fromEntries(state) as Partial<Record<SourceName, SourceHealth>>;

/** Tests: forget everything. */
export function resetHealth() {
  state.clear();
  watch.clear();
}
