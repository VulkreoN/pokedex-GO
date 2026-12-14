import { zValidator } from '@hono/zod-validator';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthEnv } from '../auth.js';
import { db, schema } from '../db/index.js';
import { newId } from '../lib/ids.js';

const MAX_TEAMS_PER_USER = 50;
const memberKey = z.string().min(1).max(40).regex(/^\d+(\.f[A-Z0-9_]+)?$/);
const slotSpec = z.object({
  key: memberKey,
  shadow: z.boolean().optional(),
  iv: z
    .object({
      atk: z.number().int().min(0).max(15),
      def: z.number().int().min(0).max(15),
      sta: z.number().int().min(0).max(15),
    })
    .optional(),
  level: z
    .number()
    .min(1)
    .max(52)
    .refine((v) => Math.abs(v * 2 - Math.round(v * 2)) < 1e-6)
    .optional(),
  moves: z.array(z.string().min(1).max(60).regex(/^[A-Z0-9_]+$/)).min(1).max(4).optional(),
  mega: z.string().min(1).max(60).regex(/^[a-z0-9_]+_(mega(_[xy])?|primal)$/).optional(),
});
const body = z.object({
  name: z.string().trim().min(1).max(60),
  league: z.enum(['great', 'ultra', 'master']),
  members: z.array(memberKey).min(1).max(6),
  slots: z.array(slotSpec).min(1).max(6).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});

const serialize = (t: typeof schema.pvpTeams.$inferSelect) => ({
  id: t.id,
  name: t.name,
  league: t.league,
  members: t.members,
  slots: t.slots ?? null,
  note: t.note,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

/** Saved teams of up to 6 PvP Pokémon per league (GBL 3 or Show 6) with optional IV/moveset/Shadow/Mega builds. */
export const pvpTeamRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/', async (c) => {
    const rows = await db
      .select()
      .from(schema.pvpTeams)
      .where(eq(schema.pvpTeams.userId, c.get('user').id))
      .orderBy(desc(schema.pvpTeams.updatedAt));
    return c.json({ teams: rows.map(serialize) });
  })
  .post('/', zValidator('json', body), async (c) => {
    const me = c.get('user');
    const [count] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.pvpTeams).where(eq(schema.pvpTeams.userId, me.id));
    if ((count?.n ?? 0) >= MAX_TEAMS_PER_USER) return c.json({ error: 'too_many' }, 400);
    const b = c.req.valid('json');
    const slots = b.slots?.length ? b.slots : null;
    const members = slots ? slots.map((s) => s.key) : b.members;
    const [row] = await db
      .insert(schema.pvpTeams)
      .values({ id: newId(), userId: me.id, name: b.name, league: b.league, members, slots, note: b.note || null })
      .returning();
    return c.json({ team: serialize(row!) }, 201);
  })
  .patch('/:id', zValidator('json', body.partial()), async (c) => {
    const b = c.req.valid('json');
    const [row] = await db
      .update(schema.pvpTeams)
      .set({
        ...(b.name !== undefined ? { name: b.name } : {}),
        ...(b.league !== undefined ? { league: b.league } : {}),
        ...(b.slots !== undefined
          ? { slots: b.slots?.length ? b.slots : null, ...(b.slots?.length ? { members: b.slots.map((s) => s.key) } : {}) }
          : b.members !== undefined
            ? { members: b.members }
            : {}),
        ...(b.note !== undefined ? { note: b.note || null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(schema.pvpTeams.id, c.req.param('id')), eq(schema.pvpTeams.userId, c.get('user').id)))
      .returning();
    return row ? c.json({ team: serialize(row) }) : c.json({ error: 'not_found' }, 404);
  })
  .delete('/:id', async (c) => {
    const rows = await db
      .delete(schema.pvpTeams)
      .where(and(eq(schema.pvpTeams.id, c.req.param('id')), eq(schema.pvpTeams.userId, c.get('user').id)))
      .returning({ id: schema.pvpTeams.id });
    return rows.length ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
  });
