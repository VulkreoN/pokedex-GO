import { zValidator } from '@hono/zod-validator';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthEnv } from '../auth.js';
import { db, schema } from '../db/index.js';
import { newId } from '../lib/ids.js';

const MAX_LOGS_PER_USER = 2000;
const speciesToken = z.string().trim().min(1).max(60).regex(/^[a-z0-9_.-]+$/i);

const createBody = z.object({
  league: z.enum(['great', 'ultra', 'master']),
  format: z.enum(['gbl', '3v3', 's6p3']).default('gbl'),
  teamA: z.array(speciesToken).min(1).max(3),
  teamB: z.array(speciesToken).min(1).max(3),
  winner: z.union([z.literal(0), z.literal(1), z.null()]),
  source: z.enum(['live', 's6p3', 'manual']).default('manual'),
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

/** Pure Bayesian-smoothed aggregator for the anonymized "Méta MyDex" community leaderboard. */
export interface CommunitySpeciesStat {
  speciesId: string;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  leadGames: number;
  /** Share of logged games in which this species appeared (0..100 %). */
  usagePct: number;
  /** Raw win rate (0..100 %, draws count as 0.5). */
  winRatePct: number;
  /** Laplace-smoothed win score (prior 3W / 3L) so small samples don't sit artificially at 100 %. */
  smoothedWinPct: number;
}

export function aggregateCommunityMeta(
  rows: { teamA: string[]; teamB: string[]; winner: number | null }[],
): { totalGames: number; species: CommunitySpeciesStat[] } {
  const map = new Map<string, { games: number; wins: number; losses: number; draws: number; leadGames: number }>();
  const bump = (id: string, outcome: 'w' | 'l' | 'd', isLead: boolean) => {
    const k = id.toLowerCase();
    const cur = map.get(k) ?? { games: 0, wins: 0, losses: 0, draws: 0, leadGames: 0 };
    cur.games++;
    if (outcome === 'w') cur.wins++;
    else if (outcome === 'l') cur.losses++;
    else cur.draws++;
    if (isLead) cur.leadGames++;
    map.set(k, cur);
  };

  for (const r of rows) {
    const outA: 'w' | 'l' | 'd' = r.winner === 0 ? 'w' : r.winner === 1 ? 'l' : 'd';
    const outB: 'w' | 'l' | 'd' = r.winner === 1 ? 'w' : r.winner === 0 ? 'l' : 'd';
    const seenA = new Set<string>();
    r.teamA.forEach((id, i) => {
      const k = id.toLowerCase();
      if (seenA.has(k)) return;
      seenA.add(k);
      bump(k, outA, i === 0);
    });
    const seenB = new Set<string>();
    r.teamB.forEach((id, i) => {
      const k = id.toLowerCase();
      if (seenB.has(k)) return;
      seenB.add(k);
      bump(k, outB, i === 0);
    });
  }

  const totalGames = rows.length;
  const totalSlots = Math.max(1, totalGames * 2);
  const PRIOR = 3; // 3 wins + 3 losses Bayesian prior toward 50 %
  const species: CommunitySpeciesStat[] = [...map.entries()]
    .map(([speciesId, s]) => {
      const score = s.wins + s.draws * 0.5;
      return {
        speciesId,
        games: s.games,
        wins: s.wins,
        losses: s.losses,
        draws: s.draws,
        leadGames: s.leadGames,
        usagePct: Math.round((s.games / totalSlots) * 1000) / 10,
        winRatePct: Math.round((score / Math.max(1, s.games)) * 1000) / 10,
        smoothedWinPct: Math.round(((score + PRIOR) / (s.games + PRIOR * 2)) * 1000) / 10,
      };
    })
    .sort((a, b) => b.smoothedWinPct - a.smoothedWinPct || b.games - a.games);

  return { totalGames, species };
}

/** Anonymized last-90-days aggregate across all logged matches for a league. */
export async function getCommunityMeta(league: 'great' | 'ultra' | 'master') {
  const since = new Date(Date.now() - 90 * 24 * 3600_000);
  const rows = await db
    .select({
      teamA: schema.pvpBattleLogs.teamA,
      teamB: schema.pvpBattleLogs.teamB,
      winner: schema.pvpBattleLogs.winner,
    })
    .from(schema.pvpBattleLogs)
    .where(and(eq(schema.pvpBattleLogs.league, league), gte(schema.pvpBattleLogs.createdAt, since)))
    .limit(10_000);
  return { league, windowDays: 90, ...aggregateCommunityMeta(rows) };
}

/** Personal authenticated PvP battle log journal. */
export const pvpLogRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/', async (c) => {
    const rows = await db
      .select()
      .from(schema.pvpBattleLogs)
      .where(eq(schema.pvpBattleLogs.userId, c.get('user').id))
      .orderBy(desc(schema.pvpBattleLogs.createdAt))
      .limit(150);
    return c.json({ logs: rows.map(serialize) });
  })
  .post('/', zValidator('json', createBody), async (c) => {
    const me = c.get('user');
    const [count] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.pvpBattleLogs)
      .where(eq(schema.pvpBattleLogs.userId, me.id));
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
