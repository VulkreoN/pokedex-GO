/** The Viridian Forest quest (Caterpie theme) follows the account and only moves forward. */
import { beforeAll, describe, expect, it } from 'vitest';
import { name, register } from './client.js';

let a: Awaited<ReturnType<typeof register>>;

beforeAll(async () => {
  a = await register(name('quest'));
});

describe('viridian quest progress', () => {
  it('starts empty', async () => {
    const r = await a.get('/auth/me/quests/viridian');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ stage: 0, leaves: [] });
  });

  it('keeps the furthest step and adds up leaves from two devices', async () => {
    expect((await a.put('/auth/me/quests/viridian', { stage: 6, leaves: ['eggs', 'buddy'] })).body).toEqual({
      stage: 6,
      leaves: ['eggs', 'buddy'],
    });
    // An older device that is behind does not set it back.
    expect((await a.put('/auth/me/quests/viridian', { stage: 2, leaves: [] })).body.stage).toBe(6);
    // Another device found the remaining three leaves: page 8 unlocks (stage 7).
    expect((await a.put('/auth/me/quests/viridian', { stage: 6, leaves: ['friends', 'pvp_top100', 'about'] })).body).toEqual({
      stage: 7,
      leaves: ['eggs', 'pvp_top100', 'friends', 'buddy', 'about'],
    });
    expect((await a.get('/auth/me/quests/viridian')).body.stage).toBe(7);
  });

  it('refuses bad data', async () => {
    expect((await a.put('/auth/me/quests/viridian', { stage: 12, leaves: [] })).status).toBe(400);
    expect((await a.put('/auth/me/quests/viridian', { stage: 2, leaves: ['nope'] })).status).toBe(400);
  });
});
