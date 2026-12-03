/** Secret medals: hidden until won, counted by the server, kept once won. */
import { beforeAll, describe, expect, it } from 'vitest';
import { SECRET_MEDALS_TOTAL } from '@mydexpogo/shared';
import { name, register } from './client.js';

type U = Awaited<ReturnType<typeof register>>;
let a: U;
let b: U;

const entries = (from: number, to: number, done: boolean) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ variantKey: String(from + i), gender: 'm', shiny: false, done }));

const ids = (r: any) => r.body.medals.map((m: any) => m.id);

beforeAll(async () => {
  a = await register(name('meda'));
  b = await register(name('medb'));
  await b.post('/friends/requests', { friendCode: a.user.friendCode });
  const req = (await a.get('/friends/requests')).body.requests[0];
  await a.post(`/friends/requests/${req.id}/accept`);
});

describe('secret medals', () => {
  it('shows only the medals won, out of how many exist', async () => {
    const r = await a.get('/auth/me/medals');
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(SECRET_MEDALS_TOTAL);
    // One of the first accounts of this fresh database.
    expect(r.body.medals.find((m: any) => m.id === 'pioneer')).toMatchObject({ tier: 5, unique: true });
    expect(ids(r)).not.toContain('soulmate');
    expect(ids(r)).not.toContain('network');
  });

  it('makes soulmates of friends with "I have it" marks both ways, and keeps it after the trades', async () => {
    const la = (await a.post('/lists', { name: 'A' })).body.list.id;
    const lb = (await b.post('/lists', { name: 'B' })).body.list.id;
    await a.put(`/lists/${la}/entries`, { entries: entries(1, 1, false) });
    await b.put(`/lists/${lb}/entries`, { entries: entries(4, 4, false) });
    // One way only: not yet.
    expect((await b.post(`/lists/${la}/offers`, { variantKey: '1', gender: 'm', shiny: false, on: true })).status).toBe(200);
    expect(ids(await a.get('/auth/me/medals'))).not.toContain('soulmate');
    expect((await a.post(`/lists/${lb}/offers`, { variantKey: '4', gender: 'm', shiny: false, on: true })).status).toBe(200);
    expect((await a.get('/auth/me/medals')).body.medals.find((m: any) => m.id === 'soulmate')).toMatchObject({ tier: 1, value: 1 });
    // Friends see it on the profile too.
    const prof = (await b.get(`/friends/${a.user.id}/lists`)).body.profile;
    expect(prof.secretMedals.medals.map((m: any) => m.id)).toContain('soulmate');
    // Traded: the marks go, the medal stays (for both).
    await a.put(`/lists/${la}/entries`, { entries: entries(1, 1, true) });
    await b.put(`/lists/${lb}/entries`, { entries: entries(4, 4, true) });
    expect(ids(await a.get('/auth/me/medals'))).toContain('soulmate');
    expect(ids(await b.get('/auth/me/medals'))).toContain('soulmate');
  });

  it('turns an easter egg into a one-of-a-kind medal, celebrated once', async () => {
    const r = await a.post('/auth/me/eggs', { id: 'missingno' });
    expect(r.status).toBe(200);
    expect(r.body.medals.find((m: any) => m.id === 'missingno')).toMatchObject({ tier: 5, unique: true });
    expect(r.body.fresh).toContain('missingno');
    expect((await a.post('/auth/me/eggs', { id: 'missingno' })).body.fresh).not.toContain('missingno');
    // Only the eggs that exist; Pokémon Day only on its day.
    expect((await a.post('/auth/me/eggs', { id: 'pioneer' })).status).toBe(400);
    const isPokemonDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', month: '2-digit', day: '2-digit' }).format(new Date()) === '02-27';
    expect((await a.post('/auth/me/eggs', { id: 'pokemon_day' })).status).toBe(isPokemonDay ? 200 : 400);
    const md = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', month: '2-digit', day: '2-digit' }).format(new Date());
    expect((await a.post('/auth/me/eggs', { id: 'christmas' })).status).toBe(md === '12-25' ? 200 : 400);
    // An account made today has no birthday yet.
    expect((await a.post('/auth/me/eggs', { id: 'anniversary' })).status).toBe(400);
    expect((await a.post('/auth/me/eggs', { id: 'rotom' })).body.medals.map((m: any) => m.id)).toContain('rotom');
  });

  it("shows the author's account with every medal at its top", async () => {
    const vulk = await register('vulk');
    const r = (await vulk.get('/auth/me/medals')).body;
    expect(r.medals).toHaveLength(r.total);
    expect(r.medals.every((m: any) => m.tier === m.thresholds.length)).toBe(true);
    expect(r.fresh).toEqual([]);
  });

  it('needs a session', async () => {
    const anon = await fetch(`${process.env.API_URL ?? 'http://localhost:3100'}/api/auth/me/medals`);
    expect(anon.status).toBe(401);
  });
});
