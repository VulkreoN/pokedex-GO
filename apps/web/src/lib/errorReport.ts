/** Sends the app's JavaScript errors to our API, so an admin sees what breaks on players' devices. */

const sent = new Set<string>();
const MAX_PER_PAGE = 10;
/** Not ours: browser extensions, cross-origin scripts we cannot read, a harmless layout warning. */
const IGNORED = /extension:\/\/|^Script error\.?$|ResizeObserver loop/;

function scrub(s: string): string {
  return s
    .replace(/\/s\/[A-Za-z0-9_-]+/g, '/s/…')
    .replace(/(https?:\/\/[^\s"'<>?#]+)\?[^\s"'<>#)]+/gi, '$1?…');
}

export function reportError(error: unknown, context?: string) {
  const err = error instanceof Error ? error : new Error(typeof error === 'string' ? error : String(error));
  const rawMessage = `${context ? `${context}: ` : ''}${err.name && !err.message.startsWith(err.name) ? `${err.name}: ` : ''}${err.message}`;
  const message = scrub(rawMessage).slice(0, 500);
  const stack = err.stack ? scrub(err.stack).slice(0, 4000) : undefined;
  if (!err.message || IGNORED.test(err.message) || IGNORED.test(stack ?? '')) return;
  const key = `${message}\n${stack?.split('\n')[1] ?? ''}`;
  if (sent.has(key) || sent.size >= MAX_PER_PAGE) return;
  sent.add(key);
  try {
    // Only send the pathname (never query strings or share tokens) over the wire.
    const safeUrl = `${location.origin}${location.pathname.replace(/^\/s\/[^/]+/, '/s/…')}`;
    void fetch('/api/client-errors', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, stack, url: safeUrl, appVersion: import.meta.env.VITE_APP_VERSION ? `${import.meta.env.VITE_APP_VERSION}+${String(import.meta.env.VITE_APP_COMMIT ?? '').slice(0, 7)}` : undefined }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

export function installErrorReporting() {
  window.addEventListener('error', (e) => reportError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'unhandled promise'));
}
