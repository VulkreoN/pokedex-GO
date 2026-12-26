import { zValidator } from '@hono/zod-validator';
import { desc, lt, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireRole, type AuthEnv } from '../auth.js';
import { db, schema } from '../db/index.js';
import { newId } from '../lib/ids.js';
import { rateLimit } from '../lib/ratelimit.js';

/** Retain anonymous Human-vs-Bot match telemetry for 90 days (hard-capped to prevent unbounded DB growth). */
const KEEP_DAYS = 90;
const MAX_TELEMETRY_ROWS = 20_000;
const speciesToken = z.string().trim().min(1).max(60).regex(/^[a-z0-9_.-]+$/i);

export async function prunePvpTelemetry(): Promise<void> {
  await db.delete(schema.pvpBotMatches).where(lt(schema.pvpBotMatches.createdAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)));
}

export const telemetryPayloadSchema = z.object({
  league: z.enum(['great', 'ultra', 'master']),
  format: z.enum(['1v1', '3v3', 's6p3']),
  difficulty: z.enum(['rival', 'veteran', 'legend']),
  teamA: z.array(speciesToken).min(1).max(3),
  teamB: z.array(speciesToken).min(1).max(3),
  winner: z.union([z.literal(0), z.literal(1), z.null()]),
  turns: z.number().int().min(1).max(2000),
  shieldsUsedA: z.number().int().min(0).max(2).default(0),
  shieldsUsedB: z.number().int().min(0).max(2).default(0),
  usedWasm: z.boolean().default(true),
  hiddenInfo: z.boolean().default(false),
  coachMode: z.boolean().default(false),
  log: z.string().max(8000).optional(),
  appVersion: z.string().trim().max(64).optional(),
});

interface BucketStats {
  games: number;
  humanWins: number;
  botWins: number;
  draws: number;
  botWinPct: number;
}

export function summarizeTelemetry(rows: (typeof schema.pvpBotMatches.$inferSelect)[]) {
  const empty = (): BucketStats => ({ games: 0, humanWins: 0, botWins: 0, draws: 0, botWinPct: 0 });
  const bump = (b: BucketStats, winner: number | null) => {
    b.games++;
    if (winner === 0) b.humanWins++;
    else if (winner === 1) b.botWins++;
    else b.draws++;
  };
  const finish = (b: BucketStats): BucketStats => ({
    ...b,
    botWinPct: b.games ? Math.round(((b.botWins + b.draws * 0.5) / b.games) * 1000) / 10 : 0,
  });

  const overall = empty();
  const byDifficulty: Record<'rival' | 'veteran' | 'legend', BucketStats> = {
    legend: empty(),
    veteran: empty(),
    rival: empty(),
  };
  const byLeague: Record<'great' | 'ultra' | 'master', BucketStats> = {
    great: empty(),
    ultra: empty(),
    master: empty(),
  };

  for (const r of rows) {
    bump(overall, r.winner);
    bump(byDifficulty[r.difficulty], r.winner);
    bump(byLeague[r.league], r.winner);
  }

  const serializeMatch = (r: typeof schema.pvpBotMatches.$inferSelect) => ({
    id: r.id,
    league: r.league,
    format: r.format,
    difficulty: r.difficulty,
    teamA: r.teamA,
    teamB: r.teamB,
    winner: r.winner === 0 || r.winner === 1 ? r.winner : null,
    turns: r.turns,
    shieldsUsedA: r.shieldsUsedA,
    shieldsUsedB: r.shieldsUsedB,
    hiddenInfo: r.hiddenInfo,
    coachMode: r.coachMode,
    log: r.log ?? null,
    appVersion: r.appVersion,
    createdAt: r.createdAt.toISOString(),
  });

  const recentBotLosses = rows.filter((r) => r.winner === 0).slice(0, 25).map(serializeMatch);
  const recentMatches = rows.slice(0, 25).map(serializeMatch);

  return {
    overall: finish(overall),
    byDifficulty: {
      legend: finish(byDifficulty.legend),
      veteran: finish(byDifficulty.veteran),
      rival: finish(byDifficulty.rival),
    },
    byLeague: {
      great: finish(byLeague.great),
      ultra: finish(byLeague.ultra),
      master: finish(byLeague.master),
    },
    recentBotLosses,
    recentMatches,
  };
}

/** Anonymous Human-vs-Bot live arena telemetry: anyone can post (rate-limited), admins read and clear. */
export const pvpTelemetryRoutes = new Hono<AuthEnv>()
  .post('/', rateLimit({ windowMs: 10 * 60_000, max: 60 }), zValidator('json', telemetryPayloadSchema), async (c) => {
    const [total] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.pvpBotMatches);
    if ((total?.n ?? 0) >= MAX_TELEMETRY_ROWS) {
      await prunePvpTelemetry();
      const [after] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.pvpBotMatches);
      if ((after?.n ?? 0) >= MAX_TELEMETRY_ROWS) return c.json({ ok: true }, 202);
    }
    const b = c.req.valid('json');
    await db.insert(schema.pvpBotMatches).values({
      id: newId(),
      league: b.league,
      format: b.format,
      difficulty: b.difficulty,
      teamA: b.teamA.map((s) => s.toLowerCase()),
      teamB: b.teamB.map((s) => s.toLowerCase()),
      winner: b.winner,
      turns: b.turns,
      shieldsUsedA: b.shieldsUsedA,
      shieldsUsedB: b.shieldsUsedB,
      usedWasm: b.usedWasm,
      hiddenInfo: b.hiddenInfo,
      coachMode: b.coachMode,
      log: b.log ?? null,
      appVersion: b.appVersion ?? null,
    });
    return c.json({ ok: true }, 201);
  })
  .get('/', requireRole('admin'), async (c) => {
    await prunePvpTelemetry();
    const rows = await db
      .select()
      .from(schema.pvpBotMatches)
      .orderBy(desc(schema.pvpBotMatches.createdAt))
      .limit(2000);
    return c.json(summarizeTelemetry(rows));
  })
  .delete('/', requireRole('admin'), async (c) => {
    await db.delete(schema.pvpBotMatches);
    return c.json({ ok: true });
  });
