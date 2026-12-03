import { zValidator } from '@hono/zod-validator';
import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthEnv } from '../auth.js';
import { db, schema } from '../db/index.js';
import { rateLimit } from '../lib/ratelimit.js';

const modeSchema = z.enum(['qcm', 'expert']);
const scopeSchema = z.enum(['all', 'friends']);

const scoreBody = z.object({
  mode: modeSchema,
  score: z.number().int().min(0).max(5000),
});

/** Secret Pokémon Cry Quiz: per-player best scores and All / Friends leaderboards for QCM & Expert modes. */
export const cryQuizRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/leaderboard', async (c) => {
    const me = c.get('user');
    const modeParsed = modeSchema.safeParse(c.req.query('mode') ?? 'qcm');
    const scopeParsed = scopeSchema.safeParse(c.req.query('scope') ?? 'all');
    const mode = modeParsed.success ? modeParsed.data : 'qcm';
    const scope = scopeParsed.success ? scopeParsed.data : 'all';

    const friendRows = await db
      .select({ friendId: schema.friendships.friendId })
      .from(schema.friendships)
      .where(eq(schema.friendships.userId, me.id));
    const friendSet = new Set(friendRows.map((r) => r.friendId));

    const where = and(
      eq(schema.cryQuizScores.mode, mode),
      gt(schema.cryQuizScores.bestScore, 0),
      isNull(schema.users.suspendedAt),
      ...(scope === 'friends' ? [inArray(schema.cryQuizScores.userId, [me.id, ...friendSet])] : []),
    );

    const rows = await db
      .select({
        userId: schema.cryQuizScores.userId,
        username: schema.users.username,
        bestScore: schema.cryQuizScores.bestScore,
        gamesPlayed: schema.cryQuizScores.gamesPlayed,
        achievedAt: schema.cryQuizScores.achievedAt,
      })
      .from(schema.cryQuizScores)
      .innerJoin(schema.users, eq(schema.users.id, schema.cryQuizScores.userId))
      .where(where)
      .orderBy(desc(schema.cryQuizScores.bestScore), asc(schema.cryQuizScores.achievedAt));

    let myBest: { rank: number; bestScore: number; gamesPlayed: number; achievedAt: string } | null = null;
    const entries = rows.slice(0, 50).map((r, i) => ({
      rank: i + 1,
      userId: r.userId,
      username: r.username,
      bestScore: r.bestScore,
      gamesPlayed: r.gamesPlayed,
      achievedAt: r.achievedAt.toISOString(),
      isMe: r.userId === me.id,
      isFriend: friendSet.has(r.userId),
    }));

    const myIdx = rows.findIndex((r) => r.userId === me.id);
    if (myIdx >= 0) {
      const r = rows[myIdx]!;
      myBest = {
        rank: myIdx + 1,
        bestScore: r.bestScore,
        gamesPlayed: r.gamesPlayed,
        achievedAt: r.achievedAt.toISOString(),
      };
    }

    return c.json({ mode, scope, total: rows.length, entries, myBest });
  })
  .post('/score', rateLimit({ windowMs: 60_000, max: 30 }), zValidator('json', scoreBody), async (c) => {
    const me = c.get('user');
    const { mode, score } = c.req.valid('json');
    const now = new Date();

    const [existing] = await db
      .select()
      .from(schema.cryQuizScores)
      .where(and(eq(schema.cryQuizScores.userId, me.id), eq(schema.cryQuizScores.mode, mode)))
      .limit(1);

    let bestScore: number;
    let gamesPlayed: number;
    let achievedAt: Date;
    let isNewBest: boolean;

    if (!existing) {
      bestScore = score;
      gamesPlayed = 1;
      achievedAt = now;
      isNewBest = score > 0;
      await db.insert(schema.cryQuizScores).values({
        userId: me.id,
        mode,
        bestScore,
        gamesPlayed,
        achievedAt,
        updatedAt: now,
      });
    } else {
      isNewBest = score > existing.bestScore;
      bestScore = isNewBest ? score : existing.bestScore;
      gamesPlayed = existing.gamesPlayed + 1;
      achievedAt = isNewBest ? now : existing.achievedAt;
      await db
        .update(schema.cryQuizScores)
        .set({
          bestScore,
          gamesPlayed,
          achievedAt,
          updatedAt: now,
        })
        .where(and(eq(schema.cryQuizScores.userId, me.id), eq(schema.cryQuizScores.mode, mode)));
    }

    let rank: number | null = null;
    if (bestScore > 0) {
      const [ahead] = await db
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(schema.cryQuizScores)
        .innerJoin(schema.users, eq(schema.users.id, schema.cryQuizScores.userId))
        .where(
          and(
            eq(schema.cryQuizScores.mode, mode),
            gt(schema.cryQuizScores.bestScore, 0),
            isNull(schema.users.suspendedAt),
            or(
              gt(schema.cryQuizScores.bestScore, bestScore),
              and(eq(schema.cryQuizScores.bestScore, bestScore), lt(schema.cryQuizScores.achievedAt, achievedAt)),
            ),
          ),
        );
      rank = (ahead?.n ?? 0) + 1;
    }

    return c.json({
      mode,
      bestScore,
      isNewBest,
      gamesPlayed,
      rank,
      achievedAt: achievedAt.toISOString(),
    });
  });
