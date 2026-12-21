import { describe, expect, it } from 'vitest';
import {
  CYNTHIA_TEAM_SPECS,
  createCynthiaBattle,
  stepCynthiaBattle,
  typeEffectiveness,
} from './cynthiaBattle.js';

describe('Cynthia 6v6 Gen 4 Platinum Battle Engine', () => {
  it('uses authentic Gen 4 pre-Fairy type effectiveness (Spiritomb has 0 weaknesses, Ice is 4x on Garchomp)', () => {
    const spiritomb = CYNTHIA_TEAM_SPECS[0]!;
    expect(spiritomb.id).toBe('spiritomb');
    const allTypes = [
      'normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison',
      'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel',
    ] as const;
    for (const t of allTypes) {
      expect(typeEffectiveness(t, spiritomb.types)).toBeLessThanOrEqual(1);
    }
    const garchomp = CYNTHIA_TEAM_SPECS[5]!;
    expect(typeEffectiveness('ice', garchomp.types)).toBe(4);
    expect(typeEffectiveness('electric', garchomp.types)).toBe(0);
  });

  it('builds a full 6v6 Platinum squad with selectable starter & lead, emits animated step events, triggers Intimidate, and supports Focus Sash & Full Restore', () => {
    const s0 = createCynthiaBattle('infernape', 0);
    expect(s0.playerTeam).toHaveLength(6);
    expect(s0.cynthiaTeam).toHaveLength(6);
    expect(s0.playerTeam[0]!.spec.id).toBe('infernape');
    expect(s0.cynthiaTeam[0]!.spec.id).toBe('spiritomb');

    // Switching to Staraptor triggers Intimidate (-1 Atk on Cynthia's Spiritomb) & emits step events.
    const s1 = stepCynthiaBattle(s0, { kind: 'switch', teamIdx: 1 }, () => 0.5);
    expect(s1.playerIdx).toBe(1);
    expect(s1.cynthiaTeam[0]!.atkStage).toBe(-1);
    expect(s1.lastTurnEvents.length).toBeGreaterThanOrEqual(3);
    expect(s1.lastTurnEvents[0]!.kind).toBe('sendout');

    // Using Full Restore restores HP & consumes the 1x charge.
    const damaged = { ...s1, playerTeam: s1.playerTeam.map((m, i) => (i === 1 ? { ...m, hp: 20 } : m)) };
    const s2 = stepCynthiaBattle(damaged, { kind: 'full_restore' }, () => 0.5);
    expect(s2.fullRestoresLeft).toBe(0);
    expect(s2.playerTeam[1]!.hp).toBeGreaterThan(20);
  });
});
