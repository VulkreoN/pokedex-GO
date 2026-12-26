import { zValidator } from '@hono/zod-validator';
import { desc, eq, lt, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { requireRole, type AuthEnv } from '../auth.js';
import { db, schema } from '../db/index.js';
import { rateLimit } from '../lib/ratelimit.js';

/** Kept for a month; the same error seen again only bumps its count and date. */
const KEEP_DAYS = 30;
/** Hard cap on distinct stored error fingerprints to prevent unauthenticated DB bloat or log blinding. */
const MAX_ERROR_ROWS = 500;

const report = z.object({
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  url: z.string().max(500).optional(),
  appVersion: z.string().max(64).optional(),
});

/** Redacts share tokens and query strings that may appear inside error messages or stack traces. */
export function scrubErrorText(text: string): string {
  return text
    .replace(/\/s\/[A-Za-z0-9_-]+/g, '/s/…')
    .replace(/(https?:\/\/[^\s"'<>?#]+)\?[^\s"'<>#)]+/gi, '$1?…');
}

/** Same bug, same row: message and the first stack frame without its line/column (they move with each build). */
export function errorId(message: string, stack?: string): string {
  const frame = (stack ?? '').split('\n').find((l) => /\bat\b|@/.test(l))?.replace(/:\d+:\d+\)?$/, '').replace(/-[A-Za-z0-9_-]{8}\.js/, '.js') ?? '';
  return createHash('sha256').update(`${message}\n${frame.trim()}`).digest('hex').slice(0, 24);
}

/** Known search/AI crawlers whose JS errors shouldn't clutter the real-player error log (never matches Playwright). */
const BOT_UA_RE = /\b(bot|crawler|spider|slurp|bingpreview|facebookexternalhit|reflectionbot|gptbot|claudebot|bytespider|ahrefsbot|semrushbot|yandex|baiduspider|duckduckbot|googlebot|bingbot|applebot|petalbot)\b/i;

export function isBotUserAgent(ua: string | undefined): boolean {
  return !!ua && BOT_UA_RE.test(ua);
}

export async function pruneClientErrors(): Promise<void> {
  await db.delete(schema.clientErrors).where(lt(schema.clientErrors.lastSeen, new Date(Date.now() - KEEP_DAYS * 86_400_000)));
}

/** JavaScript errors from players' browsers: anyone can report (rate-limited), admins read and clear. */
export const clientErrorRoutes = new Hono<AuthEnv>()
  .post('/', rateLimit({ windowMs: 10 * 60_000, max: 20 }), zValidator('json', report), async (c) => {
    const ua = c.req.header('user-agent');
    if (isBotUserAgent(ua)) return c.json({ ok: true });
    const r = c.req.valid('json');
    // Only the path: a query string or a share token has no place in an error log.
    let url: string | null = null;
    try {
      url = r.url ? new URL(r.url, 'https://local.invalid').pathname.replace(/^\/s\/[^/]+/, '/s/…') : null;
    } catch {}
    const cleanMessage = scrubErrorText(r.message);
    const cleanStack = r.stack ? scrubErrorText(r.stack) : null;
    const id = errorId(cleanMessage, cleanStack ?? undefined);
    const [existing] = await db.select({ id: schema.clientErrors.id }).from(schema.clientErrors).where(eq(schema.clientErrors.id, id)).limit(1);
    if (existing) {
      // Preserve the original fingerprint metadata (url/userAgent/appVersion); only bump count & recency.
      await db
        .update(schema.clientErrors)
        .set({ count: sql`${schema.clientErrors.count} + 1`, lastSeen: sql`now()` })
        .where(eq(schema.clientErrors.id, id));
      return c.json({ ok: true });
    }
    const [total] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.clientErrors);
    if ((total?.n ?? 0) >= MAX_ERROR_ROWS) {
      await pruneClientErrors();
      const [after] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.clientErrors);
      if ((after?.n ?? 0) >= MAX_ERROR_ROWS) return c.json({ ok: true });
    }
    const values = {
      id,
      message: cleanMessage,
      stack: cleanStack,
      url,
      userAgent: ua?.slice(0, 300) ?? null,
      appVersion: r.appVersion ?? null,
    };
    await db
      .insert(schema.clientErrors)
      .values(values)
      .onConflictDoUpdate({ target: schema.clientErrors.id, set: { count: sql`${schema.clientErrors.count} + 1`, lastSeen: sql`now()` } });
    return c.json({ ok: true });
  })
  .get('/', requireRole('admin'), async (c) => {
    await pruneClientErrors();
    const rows = await db.select().from(schema.clientErrors).orderBy(desc(schema.clientErrors.lastSeen)).limit(50);
    return c.json({ errors: rows.map((e) => ({ ...e, firstSeen: e.firstSeen.toISOString(), lastSeen: e.lastSeen.toISOString() })) });
  })
  .delete('/:id', requireRole('admin'), async (c) => {
    await db.delete(schema.clientErrors).where(eq(schema.clientErrors.id, c.req.param('id')));
    return c.json({ ok: true });
  })
  .delete('/', requireRole('admin'), async (c) => {
    await db.delete(schema.clientErrors);
    return c.json({ ok: true });
  });
