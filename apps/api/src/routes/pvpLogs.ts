import { zValidator } from '@hono/zod-validator';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthEnv } from '../auth.js';
import { db, schema } from '../db/index.js';
import { newId } from '../lib/ids.js';

/** A player's journal holds their real matches, logged by hand; the API returns all of them, so none is ever out of reach. */
const MAX_LOGS_PER_USER = 500;
const speciesToken = z.string().trim().min(1).max(60).regex(/^[a-z0-9_.-]+$/i);

const createBody = z.object({
  league: z.enum(['great', 'ultra', 'master']),
  format: z.enum(['gbl', '3v3', 's6p3']).default('gbl'),
  teamA: z.array(speciesToken).min(1).max(3),
  teamB: z.array(speciesToken).min(1).max(3),
  winner: z.union([z.literal(0), z.literal(1), z.null()]),
  source: z.literal('manual').default('manual'),
  note: z.string().trim().max(160).nullable().optional(),
});

const serialize = (r: typeof schema.pvpBattleLogs.$inferSelect) => ({
  id: r.id,
  league: r.league,
  format: r.format,
  teamA: r.teamA,
  teamB: r.teamB,
  winner: r.winner === 0 || r.winner === 1 ? r.winner : null,
  source: r.source,
  note: r.note,
  createdAt: r.createdAt.toISOString(),
});

/** Personal authenticated PvP battle log journal. */
export const pvpLogRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/', async (c) => {
    const rows = await db
      .select()
      .from(schema.pvpBattleLogs)
      .where(and(eq(schema.pvpBattleLogs.userId, c.get('user').id), eq(schema.pvpBattleLogs.source, 'manual')))
      .orderBy(desc(schema.pvpBattleLogs.createdAt))
      .limit(MAX_LOGS_PER_USER);
    return c.json({ logs: rows.map(serialize) });
  })
  .post('/', zValidator('json', createBody), async (c) => {
    const me = c.get('user');
    const [count] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.pvpBattleLogs)
      .where(and(eq(schema.pvpBattleLogs.userId, me.id), eq(schema.pvpBattleLogs.source, 'manual')));
    if ((count?.n ?? 0) >= MAX_LOGS_PER_USER) return c.json({ error: 'too_many' }, 400);
    const b = c.req.valid('json');
    const [row] = await db
      .insert(schema.pvpBattleLogs)
      .values({
        id: newId(),
        userId: me.id,
        league: b.league,
        format: b.format,
        teamA: b.teamA.map((x) => x.toLowerCase()),
        teamB: b.teamB.map((x) => x.toLowerCase()),
        winner: b.winner,
        source: b.source,
        note: b.note || null,
      })
      .returning();
    return c.json({ log: serialize(row!) }, 201);
  })
  .delete('/:id', async (c) => {
    const rows = await db
      .delete(schema.pvpBattleLogs)
      .where(and(eq(schema.pvpBattleLogs.id, c.req.param('id')), eq(schema.pvpBattleLogs.userId, c.get('user').id)))
      .returning({ id: schema.pvpBattleLogs.id });
    return rows.length ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
  });
