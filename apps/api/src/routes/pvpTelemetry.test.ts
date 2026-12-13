import { describe, expect, it } from 'vitest';
import { summarizeTelemetry, telemetryPayloadSchema } from './pvpTelemetry.js';

describe('pvpTelemetry', () => {
  it('validates anonymous match payloads and rejects invalid tokens', () => {
    const ok = telemetryPayloadSchema.safeParse({
      league: 'great',
      format: '3v3',
      difficulty: 'legend',
      teamA: ['azumarill', 'medicham', 'skarmory'],
      teamB: ['mimikyu', 'cramorant', 'tinkaton'],
      winner: 0,
      turns: 84,
      shieldsUsedA: 2,
      shieldsUsedB: 2,
      usedWasm: true,
      hiddenInfo: true,
      coachMode: false,
    });
    expect(ok.success).toBe(true);

    const bad = telemetryPayloadSchema.safeParse({
      league: 'little',
      format: '3v3',
      difficulty: 'legend',
      teamA: ['bronzor'],
      teamB: ['cottonee'],
      winner: 1,
      turns: 20,
    });
    expect(bad.success).toBe(false);
  });

  it('summarizes bot winrates by difficulty, league and surfaces recent bot losses', () => {
    const now = new Date('2026-12-13T18:00:00Z');
    const summary = summarizeTelemetry([
      {
        id: 'm1',
        league: 'great',
        format: '3v3',
        difficulty: 'legend',
        teamA: ['azumarill', 'medicham', 'skarmory'],
        teamB: ['mimikyu', 'cramorant', 'tinkaton'],
        winner: 0,
        turns: 92,
        shieldsUsedA: 2,
        shieldsUsedB: 1,
        usedWasm: true,
        hiddenInfo: true,
        coachMode: false,
        log: '1.5s (T3) [Vous] Corayon → Étonnement (3t)',
        appVersion: '1.11.4',
        createdAt: now,
      },
      {
        id: 'm2',
        league: 'great',
        format: '3v3',
        difficulty: 'legend',
        teamA: ['altaria'],
        teamB: ['clefable'],
        winner: 1,
        turns: 40,
        shieldsUsedA: 1,
        shieldsUsedB: 1,
        usedWasm: true,
        hiddenInfo: false,
        coachMode: true,
        log: null,
        appVersion: '1.11.4',
        createdAt: now,
      },
      {
        id: 'm3',
        league: 'master',
        format: '1v1',
        difficulty: 'rival',
        teamA: ['palkia_origin'],
        teamB: ['dialga_origin'],
        winner: null,
        turns: 60,
        shieldsUsedA: 2,
        shieldsUsedB: 2,
        usedWasm: true,
        hiddenInfo: false,
        coachMode: false,
        log: null,
        appVersion: '1.11.4',
        createdAt: now,
      },
    ]);

    expect(summary.overall).toEqual({ games: 3, humanWins: 1, botWins: 1, draws: 1, botWinPct: 50 });
    expect(summary.byDifficulty.legend).toEqual({ games: 2, humanWins: 1, botWins: 1, draws: 0, botWinPct: 50 });
    expect(summary.byDifficulty.rival).toEqual({ games: 1, humanWins: 0, botWins: 0, draws: 1, botWinPct: 50 });
    expect(summary.byLeague.master.games).toBe(1);
    expect(summary.recentBotLosses).toHaveLength(1);
    expect(summary.recentBotLosses[0]?.id).toBe('m1');
    expect(summary.recentBotLosses[0]?.log).toContain('Étonnement');
    expect(summary.recentMatches).toHaveLength(3);
  });
});
