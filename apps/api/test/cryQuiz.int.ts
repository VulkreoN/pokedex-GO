/** Secret Pokémon Cry Quiz: per-player best scores, QCM & Expert separation, All vs Friends leaderboards. */
import { beforeAll, describe, expect, it } from 'vitest';
import { name, register } from './client.js';

type U = Awaited<ReturnType<typeof register>>;
let a: U;
let b: U;
let c: U;

beforeAll(async () => {
  a = await register(name('crya'));
  b = await register(name('cryb'));
  c = await register(name('cryc'));
  // Make a and b friends; c stays a stranger.
  await b.post('/friends/requests', { friendCode: a.user.friendCode });
  const req = (await a.get('/friends/requests')).body.requests[0];
  await a.post(`/friends/requests/${req.id}/accept`);
});

describe('cry quiz leaderboard', () => {
  it('keeps only the best score per player and mode, and separates QCM from Expert', async () => {
    const r1 = await a.post('/cry-quiz/score', { mode: 'qcm', score: 12 });
    expect(r1.status).toBe(200);
    expect(r1.body).toMatchObject({ mode: 'qcm', bestScore: 12, isNewBest: true, gamesPlayed: 1 });

    // Lower score does not overwrite bestScore, but increments gamesPlayed.
    const r2 = await a.post('/cry-quiz/score', { mode: 'qcm', score: 7 });
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ mode: 'qcm', bestScore: 12, isNewBest: false, gamesPlayed: 2 });

    // Higher score updates bestScore.
    const r3 = await a.post('/cry-quiz/score', { mode: 'qcm', score: 19 });
    expect(r3.status).toBe(200);
    expect(r3.body).toMatchObject({ mode: 'qcm', bestScore: 19, isNewBest: true, gamesPlayed: 3 });

    // Expert mode is tracked independently.
    const rExp = await a.post('/cry-quiz/score', { mode: 'expert', score: 6 });
    expect(rExp.status).toBe(200);
    expect(rExp.body).toMatchObject({ mode: 'expert', bestScore: 6, isNewBest: true, gamesPlayed: 1 });
  });

  it('orders all players by best score and filters Friends leaderboard cleanly', async () => {
    await b.post('/cry-quiz/score', { mode: 'qcm', score: 25 });
    await c.post('/cry-quiz/score', { mode: 'qcm', score: 31 });

    const all = await a.get('/cry-quiz/leaderboard?mode=qcm&scope=all');
    expect(all.status).toBe(200);
    const topIds = all.body.entries.map((e: any) => e.userId);
    expect(topIds.indexOf(c.user.id)).toBeLessThan(topIds.indexOf(b.user.id));
    expect(topIds.indexOf(b.user.id)).toBeLessThan(topIds.indexOf(a.user.id));
    expect(all.body.entries.find((e: any) => e.userId === b.user.id)?.isFriend).toBe(true);
    expect(all.body.entries.find((e: any) => e.userId === c.user.id)?.isFriend).toBe(false);

    const friends = await a.get('/cry-quiz/leaderboard?mode=qcm&scope=friends');
    expect(friends.status).toBe(200);
    expect(friends.body.entries.map((e: any) => [e.userId, e.bestScore])).toEqual([
      [b.user.id, 25],
      [a.user.id, 19],
    ]);
    expect(friends.body.myBest).toMatchObject({ rank: 2, bestScore: 19 });

    // Rejects invalid scores/modes.
    expect((await a.post('/cry-quiz/score', { mode: 'qcm', score: -1 })).status).toBe(400);
    expect((await a.post('/cry-quiz/score', { mode: 'bogus', score: 5 })).status).toBe(400);
  });
});
