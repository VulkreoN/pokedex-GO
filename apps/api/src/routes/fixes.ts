/**
 * The managers' corrections of what the sources say ("trad maison"): anyone reads them (the app applies them),
 * managers and admins write them. One journal line per change.
 */
import { zValidator } from '@hono/zod-validator';
import { fixTagsProblem, monFixSource, tagsOf } from '@mydexpogo/shared';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireRole, type AuthEnv } from '../auth.js';
import { db, schema } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { listHouseFixes, reloadHouseFixes } from '../lib/houseFixes.js';

const fold = (s: string) => s.replace(/\s+/g, ' ').trim();
const VARIANT_KEY = /^\d{1,4}(?:\.[fcg][A-Za-z0-9_]+)*$/;

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), source: z.string().min(1).max(2000), eventId: z.string().max(200).optional() }),
  z.object({ kind: z.literal('mon'), image: z.string().url().max(500), name: z.string().min(1).max(200), eventId: z.string().max(200).optional() }),
]);
type Target = z.infer<typeof target>;

const keyOf = (t: Target) => ({ kind: t.kind, source: t.kind === 'text' ? fold(t.source) : monFixSource(t.image, t.name), eventId: t.eventId ?? '' });

const where = (k: ReturnType<typeof keyOf>) =>
  and(eq(schema.houseFixes.kind, k.kind), eq(schema.houseFixes.source, k.source), eq(schema.houseFixes.eventId, k.eventId));

export const fixRoutes = new Hono<AuthEnv>()
  .get('/', async (c) => {
    c.header('cache-control', 'no-cache');
    return c.json({ fixes: await listHouseFixes() });
  })
  /** Managers: sets the French of a text (or sentence model), or what a Pokémon picture really is. */
  .put('/', requireRole('manager'), zValidator('json', z.object({ target, value: z.string().min(1).max(2000) })), async (c) => {
    const { target: t, value: raw } = c.req.valid('json');
    const k = keyOf(t);
    const value = fold(raw);
    if (t.kind === 'text') {
      const missing = fixTagsProblem(k.source, value);
      if (missing.length) return c.json({ error: 'fix_tags', tags: missing }, 400);
    } else if (!VARIANT_KEY.test(value)) return c.json({ error: 'invalid_variant_key' }, 400);
    const me = c.get('user').id;
    const [before] = await db.select().from(schema.houseFixes).where(where(k)).limit(1);
    const row = { ...k, value, updatedBy: me, updatedAt: new Date() };
    await db.insert(schema.houseFixes).values(row).onConflictDoUpdate({ target: [schema.houseFixes.kind, schema.houseFixes.source, schema.houseFixes.eventId], set: { value, updatedBy: me, updatedAt: row.updatedAt } });
    await audit(me, 'fix.set', k.kind, k.source.slice(0, 300), { eventId: k.eventId || null, before: before?.value ?? null, after: value, model: k.kind === 'text' && tagsOf(k.source).length > 0 });
    return c.json({ fixes: await reloadHouseFixes() });
  })
  /** Managers: back to what the rules give. */
  .delete('/', requireRole('manager'), zValidator('json', z.object({ target })), async (c) => {
    const k = keyOf(c.req.valid('json').target);
    const [before] = await db.select().from(schema.houseFixes).where(where(k)).limit(1);
    if (before) {
      await db.delete(schema.houseFixes).where(where(k));
      await audit(c.get('user').id, 'fix.reset', k.kind, k.source.slice(0, 300), { eventId: k.eventId || null, before: before.value });
    }
    return c.json({ fixes: await reloadHouseFixes() });
  });
