/** The PvP battle log is a personal journal of real matches logged by hand: no simulated games, no community meta. */
import { beforeAll, describe, expect, it } from 'vitest';
import { name, register } from './client.js';

let a: Awaited<ReturnType<typeof register>>;

beforeAll(async () => {
  a = await register(name('pvplog'));
});

describe('pvp battle log', () => {
  it('keeps the matches a player logs by hand and deletes them', async () => {
    const created = await a.post('/pvp-logs', { league: 'great', teamA: ['azumarill', 'medicham'], teamB: ['skarmory'], winner: 0, note: 'lead win' });
    expect(created.status).toBe(201);
    expect(created.body.log).toMatchObject({ league: 'great', source: 'manual', winner: 0, teamA: ['azumarill', 'medicham'] });

    const list = await a.get('/pvp-logs');
    expect(list.body.logs.map((l: { id: string }) => l.id)).toContain(created.body.log.id);

    expect((await a.del(`/pvp-logs/${created.body.log.id}`)).status).toBe(200);
    expect((await a.get('/pvp-logs')).body.logs).toEqual([]);
  });

  it('refuses Little Cup, which the PvP module does not cover', async () => {
    expect((await a.post('/pvp-logs', { league: 'little', teamA: ['bronzor'], teamB: ['cottonee'], winner: 1 })).status).toBe(400);
  });

  it('refuses simulated or AI games', async () => {
    for (const source of ['live', 's6p3']) {
      expect((await a.post('/pvp-logs', { league: 'great', teamA: ['azumarill'], teamB: ['medicham'], winner: 1, source })).status).toBe(400);
    }
  });

  it('no longer serves a community meta', async () => {
    expect((await a.get('/game/pvp-community-meta/great')).status).toBe(404);
  });
});
