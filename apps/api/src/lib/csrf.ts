import type { Context, MiddlewareHandler } from 'hono';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const SIMPLE_CONTENT_TYPE_RE = /^(?:application\/x-www-form-urlencoded|multipart\/form-data|text\/(?:plain|ping))(?:\s*;|$)/i;

/** Computes the public origin(s) this request targets, accounting for TLS-terminating reverse proxies. */
function requestOrigins(c: Context): Set<string> {
  const out = new Set<string>();
  try {
    out.add(new URL(c.req.url).origin);
  } catch {}
  const host = (c.req.header('x-forwarded-host') || c.req.header('host') || '').split(',')[0]?.trim();
  const proto = (c.req.header('x-forwarded-proto') || '').split(',')[0]?.trim().toLowerCase();
  if (host) {
    if (proto === 'https' || proto === 'http') out.add(`${proto}://${host}`);
    else {
      try {
        out.add(`${new URL(c.req.url).protocol}//${host}`);
      } catch {}
    }
  }
  return out;
}

/**
 * Proxy-aware CSRF protection middleware for state-changing HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`):
 * - Rejects cross-site and same-site (sibling subdomain) browser requests via `Sec-Fetch-Site` unless explicitly allowlisted.
 * - Rejects mismatched `Origin` headers (respecting `X-Forwarded-Proto` + `Host` behind Traefik/Caddy).
 * - Rejects CORS-simple content types (`text/plain`, form-urlencoded, multipart) unless proven same-origin, closing
 *   Hono `zValidator('json')` empty-object parsing on bodyless/default-JSON endpoints.
 * Non-browser clients (integration tests, CLI) that send neither `Origin` nor `Sec-Fetch-Site` with JSON pass cleanly.
 */
export function csrfGuard(allowedOrigins: readonly string[] = []): MiddlewareHandler {
  const allowed = new Set(allowedOrigins);
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method.toUpperCase())) return next();
    const secFetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase();
    const origin = c.req.header('origin')?.trim();
    const expected = requestOrigins(c);
    const originExplicitlyAllowed = !!origin && allowed.has(origin);
    const originMatchesSelf = !!origin && expected.has(origin);

    if (secFetchSite) {
      if (secFetchSite === 'cross-site' || secFetchSite === 'same-site') {
        if (!originExplicitlyAllowed) return c.json({ error: 'csrf_forbidden' }, 403);
      } else if (secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
        return c.json({ error: 'csrf_forbidden' }, 403);
      }
    }

    if (origin && !originMatchesSelf && !originExplicitlyAllowed) {
      return c.json({ error: 'csrf_forbidden' }, 403);
    }

    const ct = c.req.header('content-type')?.trim() ?? '';
    if (ct && SIMPLE_CONTENT_TYPE_RE.test(ct) && secFetchSite !== 'same-origin' && !originMatchesSelf && !originExplicitlyAllowed) {
      return c.json({ error: 'unsupported_media_type' }, 415);
    }

    await next();
  };
}

/** Rejects cross-site or same-site top-level navigation to sensitive GET endpoints (e.g. audit CSV export). */
export function sameOriginGetOnly(): MiddlewareHandler {
  return async (c, next) => {
    const sfs = c.req.header('sec-fetch-site')?.trim().toLowerCase();
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
      return c.json({ error: 'csrf_forbidden' }, 403);
    }
    await next();
  };
}
