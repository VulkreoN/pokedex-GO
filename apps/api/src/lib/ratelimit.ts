import type { MiddlewareHandler } from 'hono';

const MAX_KEY_LEN = 64;
const SWEEP_INTERVAL_MS = 5_000;

/**
 * Normalizes a client IP into a rate-limit bucket key:
 * - strips IPv4-mapped IPv6 prefixes (`::ffff:1.2.3.4` -> `1.2.3.4`)
 * - masks IPv6 addresses to their `/64` prefix so a single residential allocation cannot bypass limits by rotating host bits
 * - caps key length to prevent memory abuse via malformed headers.
 */
export function normalizeIpKey(rawHeader: string | undefined): string {
  let raw = rawHeader?.split(',')[0]?.trim().toLowerCase() ?? '';
  if (!raw) return 'local';
  // Strip optional brackets around IPv6 literal (e.g. `[2001:db8::1]:1234`).
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    if (end > 1) raw = raw.slice(1, end);
  }
  // Strip IPv6 zone identifier if any.
  const zone = raw.indexOf('%');
  if (zone > 0) raw = raw.slice(0, zone);
  if (raw.startsWith('::ffff:')) {
    const v4 = raw.slice(7);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v4)) return v4;
  }
  if (raw.includes(':')) {
    const prefix = ipv6Prefix64(raw);
    if (prefix) return prefix;
  }
  return raw.slice(0, MAX_KEY_LEN) || 'local';
}

function ipv6Prefix64(addr: string): string | null {
  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const groups = part.split(':');
    const out: number[] = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!;
      if (i === groups.length - 1 && g.includes('.')) {
        const octets = g.split('.').map(Number);
        if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
        out.push((octets[0]! << 8) | octets[1]!, (octets[2]! << 8) | octets[3]!);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
        out.push(Number.parseInt(g, 16));
      }
    }
    return out;
  };
  const left = parsePart(halves[0]!);
  const right = halves.length === 2 ? parsePart(halves[1]!) : [];
  if (!left || !right) return null;
  let full: number[];
  if (halves.length === 1) {
    if (left.length !== 8) return null;
    full = left;
  } else {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    full = [...left, ...new Array<number>(missing).fill(0), ...right];
  }
  return `${full.slice(0, 4).map((n) => n.toString(16)).join(':')}::/64`;
}

export interface KeyedLimiter {
  /** Checks whether `key` is currently over the limit without incrementing its counter. */
  isLimited(key: string): boolean;
  /** Increments `key` and returns `true` when allowed, `false` when over the limit. */
  consume(key: string): boolean;
  /** Clears `key` (e.g. after a successful authentication). */
  reset(key: string): void;
  /** Current number of tracked keys (for tests/metrics). */
  size(): number;
}

/**
 * Bounded in-memory fixed-window rate limiter with O(1) FIFO eviction and throttled expiry sweeps,
 * preventing O(N²) CPU spikes and unbounded heap growth under high key cardinality.
 */
export function createKeyedLimiter(opts: { windowMs: number; max: number; maxKeys?: number }): KeyedLimiter {
  const maxKeys = opts.maxKeys ?? 20_000;
  const hits = new Map<string, { count: number; reset: number }>();
  let lastSweep = 0;

  const maybeSweep = (now: number) => {
    if (hits.size < maxKeys / 2 || now - lastSweep < SWEEP_INTERVAL_MS) return;
    lastSweep = now;
    for (const [k, v] of hits) {
      if (v.reset <= now) hits.delete(k);
    }
  };

  return {
    isLimited(rawKey: string) {
      const key = rawKey.slice(0, MAX_KEY_LEN);
      const h = hits.get(key);
      if (!h) return false;
      if (h.reset <= Date.now()) {
        hits.delete(key);
        return false;
      }
      return h.count >= opts.max;
    },
    consume(rawKey: string) {
      const key = rawKey.slice(0, MAX_KEY_LEN);
      const now = Date.now();
      maybeSweep(now);
      let h = hits.get(key);
      if (!h || h.reset <= now) {
        if (!h && hits.size >= maxKeys) {
          const oldest = hits.keys().next().value;
          if (oldest !== undefined) hits.delete(oldest);
        }
        h = { count: 0, reset: now + opts.windowMs };
        hits.set(key, h);
      }
      h.count++;
      return h.count <= opts.max;
    },
    reset(rawKey: string) {
      hits.delete(rawKey.slice(0, MAX_KEY_LEN));
    },
    size: () => hits.size,
  };
}

/** Small bounded in-memory limiter, enough for a self-hosted single instance. */
export function rateLimit(opts: { windowMs: number; max: number; maxKeys?: number }): MiddlewareHandler {
  const limiter = createKeyedLimiter(opts);
  return async (c, next) => {
    // Only trust X-Forwarded-For (overwritten with {client_ip} by Caddy); never fall back to unstripped X-Real-Ip.
    const key = normalizeIpKey(c.req.header('x-forwarded-for'));
    if (!limiter.consume(key)) return c.json({ error: 'too_many_requests' }, 429);
    await next();
  };
}
