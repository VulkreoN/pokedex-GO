/** Secret medals: hidden until won, counted by the server, kept once won. */
import { beforeAll, describe, expect, it } from 'vitest';
import { SECRET_MEDALS_TOTAL } from '@mydexpogo/shared';
import { Client, PASSWORD, name, register } from './client.js';

type U = Awaited<ReturnType<typeof register>>;
let a: U;
let b: U;

const entries = (from: number, to: number, done: boolean) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ variantKey: String(from + i), gender: 'm', shiny: false, done }));

const ids = (r: any) => r.body.medals.map((m: any) => m.id);

/** ADMIN_USERNAMES has e2eadmin in the test run: signing up (or in) with it makes an admin. */
async function adminClient() {
  const boss = new Client();
  const r = await boss.post('/auth/register', { username: 'e2eadmin', password: PASSWORD });
  if (r.status !== 201) expect((await boss.post('/auth/login', { username: 'e2eadmin', password: PASSWORD })).status).toBe(200);
  return boss;
}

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

  it("shows the author's account with every medal at its top, without leaking unowned secrets to friends", async () => {
    const vulk = await register(name('author'));
    await (await adminClient()).post(`/admin/users/${vulk.user.id}/medals`, { maxed: true });
    const r = (await vulk.get('/auth/me/medals')).body;
    expect(r.medals).toHaveLength(r.total);
    expect(r.medals.every((m: any) => m.tier === m.thresholds.length)).toBe(true);
    expect(r.fresh).toEqual([]);

    // Become friends with b: b must only see secrets b already unlocked, and zero unowned ids anywhere in the payload.
    await b.post('/friends/requests', { friendCode: vulk.user.friendCode });
    const req = (await vulk.get('/friends/requests')).body.requests.find((x: any) => x.from.id === b.user.id);
    await vulk.post(`/friends/requests/${req.id}/accept`);

    const bOwn = new Set<string>((await b.get('/auth/me/medals')).body.medals.map((m: any) => m.id));
    expect(bOwn.has('cry_quiz')).toBe(false);
    expect(bOwn.has('missingno')).toBe(false);

    const profBefore = (await b.get(`/friends/${vulk.user.id}/lists`)).body.profile;
    const shownIds: string[] = profBefore.secretMedals.medals.map((m: any) => m.id);
    expect(shownIds.every((id) => bOwn.has(id))).toBe(true);
    expect(profBefore.secretMedals.medals.length + profBefore.secretMedals.hiddenTiers.length).toBe(SECRET_MEDALS_TOTAL);
    const rawJson = JSON.stringify(profBefore);
    expect(rawJson).not.toContain('cry_quiz');
    expect(rawJson).not.toContain('missingno');
    expect(rawJson).not.toContain('eevee_names');
    expect(rawJson).not.toContain('ditto');

    // Once b unlocks cry_quiz themselves, it is revealed on vulk's profile too.
    await b.post('/auth/me/eggs', { id: 'cry_quiz' });
    const profAfter = (await b.get(`/friends/${vulk.user.id}/lists`)).body.profile;
    expect(profAfter.secretMedals.medals.map((m: any) => m.id)).toContain('cry_quiz');
    expect(profAfter.secretMedals.hiddenTiers).toHaveLength(profBefore.secretMedals.hiddenTiers.length - 1);
  });

  it('needs a session', async () => {
    const anon = await fetch(`${process.env.API_URL ?? 'http://localhost:3100'}/api/auth/me/medals`);
    expect(anon.status).toBe(401);
  });
});

describe('all achievements, given by an admin', () => {
  it('maxes every medal of an account, then resets it all to zero', async () => {
    const boss = await adminClient();
    const target = await register(name('maxd'));
    // Something won for real before: an easter egg and a quest step.
    expect((await target.post('/auth/me/eggs', { id: 'magikarp' })).status).toBe(200);
    await target.put('/auth/me/quests/viridian', { stage: 2, leaves: [] });

    expect((await target.post(`/admin/users/${target.user.id}/medals`, { maxed: true })).status).toBe(403);
    expect((await boss.post(`/admin/users/${target.user.id}/medals`, { maxed: true })).status).toBe(200);
    expect((await target.get('/auth/me')).body.user.medalsMaxed).toBe(true);
    expect((await target.get('/auth/me/medals')).body.medals).toHaveLength(SECRET_MEDALS_TOTAL);
    expect((await boss.get(`/admin/users/${target.user.id}`)).body.user.medalsMaxed).toBe(true);

    expect((await boss.post(`/admin/users/${target.user.id}/medals`, { maxed: false })).status).toBe(200);
    const me = (await target.get('/auth/me')).body.user;
    expect(me.medalsMaxed).toBeUndefined();
    expect(typeof me.medalsResetAt).toBe('string');
    const after = await target.get('/auth/me/medals');
    expect(ids(after)).not.toContain('magikarp');
    expect(after.body.medals.length).toBeLessThan(SECRET_MEDALS_TOTAL);
    expect((await target.get('/auth/me/quests/viridian')).body).toEqual({ stage: 0, leaves: [] });
  });
});

describe('one medal at a time, by an admin', () => {
  it('gives a secret medal at its top tier and takes it back', async () => {
    const boss = await adminClient();
    const p = await register(name('one'));
    expect((await p.post(`/admin/users/${p.user.id}/medals/caterpie`, { won: true })).status).toBe(403);
    expect((await boss.post(`/admin/users/${p.user.id}/medals/nope`, { won: true })).status).toBe(404);

    expect((await boss.post(`/admin/users/${p.user.id}/medals/caterpie`, { won: true })).status).toBe(200);
    const got = (await p.get('/auth/me/medals')).body.medals.find((m: any) => m.id === 'caterpie');
    expect(got).toMatchObject({ tier: 5 });
    expect((await boss.get(`/admin/users/${p.user.id}`)).body.secretMedals).toContain('caterpie');

    expect((await boss.post(`/admin/users/${p.user.id}/medals/caterpie`, { won: false })).status).toBe(200);
    expect(ids(await p.get('/auth/me/medals'))).not.toContain('caterpie');
  });
});
