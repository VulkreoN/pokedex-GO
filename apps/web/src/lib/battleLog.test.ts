import { describe, expect, it } from 'vitest';
import type { TeamBattleFrame } from '@mydexpogo/shared';
import { compactTelemetryLog, formatBattleLog } from './battleLog.js';

describe('formatBattleLog', () => {
  it('formats fast moves (with turn count), charged moves, shields, switches, and KOs cleanly', () => {
    const mkFrame = (turn: number, actions: TeamBattleFrame['actions']): TeamBattleFrame => ({
      turn,
      clock: turn,
      active: [0, 0],
      hp: [100, 90],
      hpMax: [139, 126],
      energy: [20, 45],
      shields: [2, 1],
      switchCd: [0, 0],
      atkStage: [0, 0],
      defStage: [0, 0],
      busy: [0, 0],
      forms: [undefined, undefined],
      fastHits: [1, 1],
      roster: [[], []],
      actions,
    });

    const res = formatBattleLog({
      league: 'great',
      format: '3v3',
      difficulty: 'legend',
      mode: 'play',
      rosterA: [{ name: 'Corayon de Galar', speciesId: 'corsola_galarian' }],
      rosterB: [{ name: 'Nigosier', speciesId: 'cramorant' }],
      frames: [
        mkFrame(3, [
          {
            side: 0,
            kind: 'fast',
            move: 'ASTONISH',
            moveType: 'ghost',
            damage: 12,
            eff: 1,
            effTag: 'neutral',
            energyGain: 10,
            turns: 3,
          },
        ]),
        mkFrame(11, [
          {
            side: 1,
            kind: 'charged',
            move: 'AQUA_TAIL',
            moveType: 'water',
            damage: 24,
            actualDamage: 24,
            eff: 0.625,
            effTag: 'resisted',
            shielded: false,
          },
        ]),
      ],
      winner: 0,
      moveLabel: (_s, _sl, id) => (id === 'ASTONISH' ? 'Étonnement' : 'Hydro-Queue'),
      lang: 'fr',
    });

    expect(res.entries).toHaveLength(2);
    expect(res.text).toContain('Étonnement (3t)');
    expect(res.text).toContain('⚡ Hydro-Queue');
    expect(res.text).toContain('Pas très efficace');
    expect(res.text).toContain('IA Légende');
    expect(compactTelemetryLog('abc', 10)).toBe('abc');
    expect(compactTelemetryLog('x'.repeat(100), 40).length).toBeLessThanOrEqual(40);
  });

  it('names the fainted Pokémon (not its same-frame forced replacement) on KO frames', () => {
    const res = formatBattleLog({
      league: 'great',
      format: '3v3',
      difficulty: 'legend',
      mode: 'play',
      rosterA: [
        { name: 'Azumarill', speciesId: 'azumarill' },
        { name: 'Charmina', speciesId: 'medicham' },
      ],
      rosterB: [
        { name: 'Lanturn', speciesId: 'lanturn' },
        { name: 'Airmure', speciesId: 'skarmory' },
      ],
      frames: [
        {
          turn: 8,
          clock: 8,
          active: [0, 1],
          hp: [90, 120],
          hpMax: [180, 120],
          energy: [30, 0],
          shields: [2, 2],
          switchCd: [0, 0],
          atkStage: [0, 0],
          defStage: [0, 0],
          busy: [0, 0],
          forms: [undefined, undefined],
          fastHits: [4, 4],
          roster: [[], []],
          actions: [
            { side: 1, kind: 'fainted' },
            { side: 1, kind: 'switch', fromIndex: 0, toIndex: 1, forced: true, name: 'Airmure' },
          ],
        },
      ],
      winner: 0,
      moveLabel: (_s, _sl, id) => id,
      lang: 'fr',
    });
    expect(res.text).toContain('[Bot] Lanturn 💀 KO');
    expect(res.text).not.toContain('[Bot] Airmure 💀 KO');
    expect(res.text).toContain('[Bot] ⇄ Switch (forcé) → Airmure');
  });
});
