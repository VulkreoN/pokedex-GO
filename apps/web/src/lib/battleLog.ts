import type { TeamBattleFrame } from '@mydexpogo/shared';
import type { BotDifficulty, LiveBattleFormat } from './pvpTelemetry.js';
import type { League } from './pvpoke.js';

export interface BattleLogActor {
  name: string;
  shortName?: string;
  speciesId: string;
}

export interface BattleLogEntry {
  turn: number;
  timeSec: number;
  side: 0 | 1;
  kind: 'fast' | 'charged' | 'switch' | 'form' | 'fainted';
  text: string;
}

export interface FormatBattleLogParams {
  league: League;
  format: LiveBattleFormat;
  difficulty?: BotDifficulty;
  mode: 'play' | 'auto';
  rosterA: BattleLogActor[];
  rosterB: BattleLogActor[];
  frames: TeamBattleFrame[];
  winner: 0 | 1 | null;
  moveLabel: (side: 0 | 1, slot: number, id: string) => string;
  lang: 'fr' | 'en';
}

const LEAGUE_NAME: Record<League, { fr: string; en: string }> = {
  great: { fr: 'Ligue Super', en: 'Great League' },
  ultra: { fr: 'Ligue Hyper', en: 'Ultra League' },
  master: { fr: 'Ligue Master', en: 'Master League' },
};

const DIFF_NAME: Record<BotDifficulty, { fr: string; en: string }> = {
  rival: { fr: 'Rival', en: 'Rival' },
  veteran: { fr: 'Vétéran', en: 'Veteran' },
  legend: { fr: 'Légende', en: 'Legend' },
};

/**
 * Formats every meaningful action in `TeamBattleFrame[]` into both structured UI entries
 * and a clean copyable plain-text battle log (exact turns, 0.5 s timestamps, moves, damage, shields, energy, HP).
 */
export function formatBattleLog({
  league,
  format,
  difficulty,
  mode,
  rosterA,
  rosterB,
  frames,
  winner,
  moveLabel,
  lang,
}: FormatBattleLogParams): { entries: BattleLogEntry[]; text: string } {
  const entries: BattleLogEntry[] = [];
  const nameOf = (side: 0 | 1, slot: number) => {
    const m = (side === 0 ? rosterA : rosterB)[slot];
    return m?.shortName ?? m?.name ?? `#${slot + 1}`;
  };
  const tagOf = (side: 0 | 1) =>
    mode === 'play'
      ? side === 0
        ? (lang === 'fr' ? 'Vous' : 'You')
        : 'Bot'
      : side === 0
        ? 'A'
        : 'B';

  for (const fr of frames) {
    if (!fr.actions.length) continue;
    const tSec = (fr.clock ?? fr.turn) / 2;
    // Reconstruct the active slot at the start of the frame so KOs & hits preceding a same-frame forced switch
    // name the Pokémon that was actually on the field before the replacement entered.
    const firstSw0 = fr.actions.find((a) => a.kind === 'switch' && a.side === 0);
    const firstSw1 = fr.actions.find((a) => a.kind === 'switch' && a.side === 1);
    const curSlot: [number, number] = [
      firstSw0 && firstSw0.kind === 'switch' ? firstSw0.fromIndex : fr.active[0],
      firstSw1 && firstSw1.kind === 'switch' ? firstSw1.fromIndex : fr.active[1],
    ];
    for (const a of fr.actions) {
      if (a.kind === 'fast_start') continue;
      const side = a.side;
      const opp = (1 - side) as 0 | 1;
      const slot = curSlot[side];
      const oppSlot = curSlot[opp];
      const actor = nameOf(side, slot);
      const target = nameOf(opp, oppSlot);
      const who = `[${tagOf(side)}] ${actor}`;

      if (a.kind === 'fast') {
        const mv = moveLabel(side, slot, a.move);
        const eff =
          a.effTag === 'super'
            ? (lang === 'fr' ? ' SE' : ' SE')
            : a.effTag === 'resisted'
              ? (lang === 'fr' ? ' rés.' : ' res.')
              : '';
        const sneak = a.sneak ? (lang === 'fr' ? ' [sneak]' : ' [sneak]') : '';
        entries.push({
          turn: fr.turn,
          timeSec: tSec,
          side,
          kind: 'fast',
          text: `${who} → ${mv} (${a.turns}t)${sneak} −${a.damage}${eff} · +${a.energyGain}E (E=${fr.energy[side]}, PV=${fr.hp[opp]}/${fr.hpMax[opp]})`,
        });
      } else if (a.kind === 'charged') {
        const mv = moveLabel(side, slot, a.move);
        const flags: string[] = [];
        if (a.cmp) flags.push('CMP');
        if (a.caught) flags.push('CATCH');
        if (a.chargeMult && a.chargeMult < 0.99) flags.push(`${Math.round(a.chargeMult * 100)}%`);
        const flagStr = flags.length ? ` [${flags.join(', ')}]` : '';
        const outcome = a.absorbed
          ? (lang === 'fr' ? 'Déguisement brisé' : 'Disguise busted')
          : a.shielded
            ? (lang === 'fr' ? 'BLOQUÉE 🛡️' : 'SHIELDED 🛡️')
            : `−${a.damage} ${lang === 'fr' ? 'PV' : 'HP'}${
                a.effTag === 'super'
                  ? (lang === 'fr' ? ' (Super efficace)' : ' (Super effective)')
                  : a.effTag === 'resisted'
                    ? (lang === 'fr' ? ' (Pas très efficace)' : ' (Not very effective)')
                    : ''
              }`;
        const buffStr = a.buffs?.length
          ? ` {${a.buffs
              .map((b) => {
                const p: string[] = [];
                if (b.atk) p.push(`Atk${b.atk > 0 ? `+${b.atk}` : b.atk}`);
                if (b.def) p.push(`Def${b.def > 0 ? `+${b.def}` : b.def}`);
                return `${tagOf(b.side)} ${p.join(' ')}`;
              })
              .join(', ')}}`
          : '';
        entries.push({
          turn: fr.turn,
          timeSec: tSec,
          side,
          kind: 'charged',
          text: `${who} ⚡ ${mv}${flagStr} → ${target} : ${outcome}${buffStr} (E=${fr.energy[side]}, 🛡️ ${fr.shields[0]}-${fr.shields[1]}, PV=${fr.hp[opp]}/${fr.hpMax[opp]})`,
        });
      } else if (a.kind === 'switch') {
        const reason = a.forced
          ? (lang === 'fr' ? 'forcé' : 'forced')
          : (lang === 'fr' ? 'volontaire' : 'swap');
        curSlot[side] = a.toIndex;
        entries.push({
          turn: fr.turn,
          timeSec: tSec,
          side,
          kind: 'switch',
          text: `[${tagOf(side)}] ⇄ Switch (${reason}) → ${a.name}`,
        });
      } else if (a.kind === 'form') {
        const dmg = a.damage ? ` (−${a.damage})` : '';
        entries.push({
          turn: fr.turn,
          timeSec: tSec,
          side,
          kind: 'form',
          text: `${who} ✨ ${a.from} → ${a.to}${dmg}`,
        });
      } else if (a.kind === 'fainted') {
        entries.push({
          turn: fr.turn,
          timeSec: tSec,
          side,
          kind: 'fainted',
          text: `${who} 💀 KO`,
        });
      }
    }
  }

  const last = frames[frames.length - 1];
  const durSec = ((last?.clock ?? last?.turn ?? 0) / 2).toFixed(1);
  const verdict =
    winner === 0
      ? mode === 'play'
        ? (lang === 'fr' ? 'Victoire joueur' : 'Player win')
        : (lang === 'fr' ? 'Victoire Équipe A' : 'Team A win')
      : winner === 1
        ? mode === 'play'
          ? (lang === 'fr' ? 'Victoire Bot' : 'Bot win')
          : (lang === 'fr' ? 'Victoire Équipe B' : 'Team B win')
        : (lang === 'fr' ? 'Égalité' : 'Draw');

  const diffTag = mode === 'play' && difficulty ? ` · IA ${DIFF_NAME[difficulty][lang]}` : '';
  const header = [
    `MyDexPoGo PvP · ${LEAGUE_NAME[league][lang]} (${format}${diffTag})`,
    `${tagOf(0)}: ${rosterA.map((r) => r.shortName ?? r.name).join(' / ')}`,
    `${tagOf(1)}: ${rosterB.map((r) => r.shortName ?? r.name).join(' / ')}`,
    `${verdict} · ${durSec}s (T${last?.turn ?? 0})`,
    '---',
  ];
  const body = entries.map((e) => `${e.timeSec.toFixed(1)}s (T${e.turn}) ${e.text}`);
  return { entries, text: [...header, ...body].join('\n') };
}

/** Compact turn log for anonymous telemetry (keeps header + all charged/switch/form/KO + fast counts, <= 7500 chars). */
export function compactTelemetryLog(fullText: string, maxChars = 7500): string {
  if (fullText.length <= maxChars) return fullText;
  return `${fullText.slice(0, maxChars - 20)}\n… [truncated]`;
}
