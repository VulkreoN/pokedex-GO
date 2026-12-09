/**
 * The bridge to the Rust engine (tools/pvp-rust): fighters in its league row format, and the strong bot (the Rust MCTS
 * built as WebAssembly, `pnpm rust:wasm`) playing a side of a 3v3 through `TeamDecider`.
 *
 * The TypeScript and Rust 3v3 engines end every battle the same way under the same decisions (`pnpm rust:verify`
 * checks it), so the bot searches the very battle the TypeScript engine then plays and shows.
 */
import { TYPES } from './typeChart.js';
import { moveBuffDeltas, rawCmpAtk, type BattleMove, type Fighter } from './battle.js';
import type { TeamDecider, TeamDecisionView, TeamTurnChoice } from './battleTeam.js';

const typeIdx = (t?: string) => (t ? TYPES.indexOf(t as (typeof TYPES)[number]) : -1);

/** A move as the Rust engine reads it (12th field: a Super Mega's "+" move multiplier, the game's float32 value). */
export function rustMoveField(m: BattleMove): string {
  const { self, opponent, chance } = moveBuffDeltas(m);
  return [
    m.id,
    typeIdx(m.type),
    m.power,
    m.energy,
    m.energyGain,
    m.turns,
    self?.[0] ?? 0,
    self?.[1] ?? 0,
    opponent?.[0] ?? 0,
    opponent?.[1] ?? 0,
    chance,
    (m.megaMult ?? 1).toPrecision(17),
  ].join(',');
}

/**
 * A fighter's in-battle forms as the Rust engine reads them:
 *   0 = none
 *   1 = mimikyu (Disguise -> mimikyu_busted, protect + permanent -1 DEF)
 *   2 = cramorant (SURF/DIVE -> gulping/gorging, retaliate 15% maxHP + debuff, resetOnSwitch)
 *   3 = aegislash (Shield <-> Blade, activate_charged / activate_shield, resetOnSwitch)
 *   4 = morpeko (Full Belly <-> Hangry, charged_move_toggle after hit, resetOnSwitch)
 *   5 = minior (starts in Meteor via battle_start, hp < 0.5 -> Core)
 */
export function rustFormField(f: Fighter): string {
  if (!f.forms || !f.form) return '0|0|0|0|0';
  if (f.form === 'mimikyu') return '1|0|0|0|0';
  if (f.form === 'cramorant') {
    const gulpMoves = f.forms.cramorant?.change?.gulpMoves?.join(';') ?? 'DIVE;SURF';
    return `2|0|0|0|${gulpMoves}`;
  }
  if (f.form === 'aegislash_shield' && f.forms.aegislash_blade) {
    const alt = f.forms.aegislash_blade;
    return `3|${alt.atk.toPrecision(17)}|${alt.def.toPrecision(17)}|${(alt.cmpAtk ?? alt.atk).toPrecision(17)}|${rustMoveField(alt.fast)}`;
  }
  if (f.form === 'morpeko_full_belly' && f.forms.morpeko_hangry) {
    const alt = f.forms.morpeko_hangry;
    return `4|${alt.atk.toPrecision(17)}|${alt.def.toPrecision(17)}|${(alt.cmpAtk ?? alt.atk).toPrecision(17)}|${alt.charged.map(rustMoveField).join(';')}`;
  }
  if (f.form === 'minior_core' && f.forms.minior_meteor) {
    const alt = f.forms.minior_meteor;
    return `5|${alt.atk.toPrecision(17)}|${alt.def.toPrecision(17)}|${(alt.cmpAtk ?? alt.atk).toPrecision(17)}|0.5`;
  }
  return '0|0|0|0|0';
}

/** One league row (`league-*.tsv`): what the Rust engine needs of a fighter; the ranking columns are optional. */
export function rustLeagueRow(
  f: Fighter,
  row: { idx: number; id?: string; dex?: number; rank?: number; score?: number; isMeta?: boolean },
): string {
  return [
    row.idx,
    row.id ?? f.name,
    row.dex ?? 0,
    row.rank ?? 0,
    (row.score ?? 0).toFixed(1),
    row.isMeta === false ? 0 : 1,
    f.shadow ? 1 : 0,
    f.cp ?? 0,
    typeIdx(f.types[0]),
    typeIdx(f.types[1]),
    f.atk.toPrecision(17),
    f.def.toPrecision(17),
    rawCmpAtk(f).toPrecision(17),
    f.hp,
    rustMoveField(f.fast),
    f.charged.map(rustMoveField).join(';'),
    rustFormField(f),
  ].join('\t');
}

/** The Rust engine's form state of a fighter in battle (see `form_state` in tools/pvp-rust/src/engine.rs). */
function rustFormState(form: string | undefined): number {
  switch (form) {
    case 'mimikyu_busted':
    case 'aegislash_blade':
    case 'morpeko_hangry':
    case 'cramorant_gulping':
    case 'minior_meteor':
      return 1;
    case 'cramorant_gorging':
      return 2;
    default:
      return 0;
  }
}

/** A shield decision in progress, for `wasmBattleState`. */
export interface RustPendingShield {
  attacker: 0 | 1;
  /** Slot of the thrown move among the attacker's charged moves. */
  slot: number;
  energyBefore: number;
  cmp: boolean;
  /** Slot of the move the defender throws right after (CMP), if any. */
  queuedSlot?: number;
}

/** The battle state as `pvp_decide` reads it (layout in tools/pvp-rust/src/wasm.rs). */
export function wasmBattleState(view: TeamDecisionView, pending?: RustPendingShield): Int32Array {
  const out: number[] = [view.turn];
  if (pending) {
    out.push(1, pending.attacker, 1 - pending.attacker, pending.slot, pending.energyBefore, pending.cmp ? 1 : 0, pending.queuedSlot !== undefined ? 1 : 0, pending.queuedSlot ?? 0);
  } else {
    out.push(0, 0, 0, 0, 0, 0, 0, 0);
  }
  for (const t of view.tr) {
    out.push(t.active, t.shields, t.switchCd, Math.min(t.justSwitchedIn, 65535));
    for (let m = 0; m < 3; m++) {
      const s = t.team[m];
      if (!s) {
        out.push(0, 1, 0, 0, 0, 0, 0, 0, 0);
        continue;
      }
      out.push(s.hp, s.hpMax, s.energy, s.atkStage, s.defStage, s.busy, s.shieldsUsed, rustFormState(s.f.form), s.disguiseBroken ? 1 : 0);
    }
  }
  return Int32Array.from(out);
}

/** The strong bot, instantiated from `pvp.wasm`. */
export interface PvpBot {
  loadNet(json: string): void;
  /** The six fighters of the battle: side A's three, then side B's. */
  loadTeams(teamA: Fighter[], teamB: Fighter[]): void;
  /** Both sides' decisions (`Act` codes) for a state: `iters` MCTS iterations, swaps on every turn when `wide`. */
  decide(state: Int32Array, iters: number, wide: boolean, seed: number): [number, number];
  /** Candidates for the opponent's unseen Pokémon (for `decideHidden`). */
  loadPool(fighters: Fighter[]): void;
  /**
   * `side`'s decision (`Act` code) without knowing the opponent's `unseen` slots: `guesses` searches, each filling them
   * with pool candidates drawn by `weights`, `iters` iterations in all.
   */
  decideHidden(state: Int32Array, side: 0 | 1, unseen: [boolean, boolean, boolean], weights: number[], iters: number, wide: boolean, seed: number, guesses: number): number;
  /** The fixed-strategy battle of `scriptedDecider(variant)` between the loaded teams, as the Rust engine plays it. */
  scripted(variant: number): ScriptedOutcome;
}

/** How a fixed-strategy battle ends: what the 3v3 parity checks compare. */
export interface ScriptedOutcome {
  winner: 0 | 1 | null;
  turns: number;
  hp: number[];
  energy: number[];
  shieldsLeft: [number, number];
}

interface PvpBotExports {
  memory: WebAssembly.Memory;
  pvp_io(len: number): number;
  pvp_load_net(len: number): number;
  pvp_load_team(len: number): number;
  pvp_decide(len: number, iters: number, wide: number, seed: number): number;
  pvp_load_pool(len: number): number;
  pvp_decide_hidden(len: number, side: number, iters: number, wide: number, seed: number, guesses: number): number;
  pvp_scripted(variant: number): number;
}

export async function instantiatePvpBot(bytes: BufferSource): Promise<PvpBot> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports as unknown as PvpBotExports;
  const put = (data: Uint8Array) => {
    const ptr = x.pvp_io(data.length);
    new Uint8Array(x.memory.buffer, ptr, data.length).set(data);
    return data.length;
  };
  const enc = new TextEncoder();
  return {
    loadNet: (json) => {
      x.pvp_load_net(put(enc.encode(json)));
    },
    loadTeams: (teamA, teamB) => {
      const rows = [...teamA, ...teamB].map((f, idx) => rustLeagueRow(f, { idx })).join('\n');
      const n = x.pvp_load_team(put(enc.encode(rows)));
      if (n !== 6) throw new Error(`the bot needs six fighters, got ${n}`);
    },
    decide: (state, iters, wide, seed) => {
      const code = x.pvp_decide(put(new Uint8Array(state.buffer, state.byteOffset, state.byteLength)), iters, wide ? 1 : 0, seed >>> 0);
      if (code < 0) throw new Error('the bot has no teams loaded');
      return [code & 0xff, (code >> 8) & 0xff];
    },
    scripted: (variant) => {
      const n = x.pvp_scripted(variant);
      if (n < 0) throw new Error('the bot has no teams loaded');
      const v = new Int32Array(x.memory.buffer.slice(x.pvp_io(n * 4), x.pvp_io(n * 4) + n * 4));
      return { winner: v[0] === 0 ? 0 : v[0] === 1 ? 1 : null, turns: v[1]!, hp: [...v.slice(2, 8)], energy: [...v.slice(8, 14)], shieldsLeft: [v[14]!, v[15]!] };
    },
    loadPool: (fighters) => {
      x.pvp_load_pool(put(enc.encode(fighters.map((f, idx) => rustLeagueRow(f, { idx })).join('\n'))));
    },
    decideHidden: (state, side, unseen, weights, iters, wide, seed, guesses) => {
      // Weights as integers (per 10 000 of the largest), after the state and the unseen flags.
      const top = Math.max(1e-9, ...weights);
      const extra = [...unseen.map((u) => (u ? 1 : 0)), ...weights.map((w) => Math.max(0, Math.round((w / top) * 10000)))];
      const all = Int32Array.from([...state, ...extra]);
      const code = x.pvp_decide_hidden(put(new Uint8Array(all.buffer)), side, iters, wide ? 1 : 0, seed >>> 0, guesses);
      if (code < 0) throw new Error('the bot has no teams loaded');
      return code;
    },
  };
}

/** A Rust `Act` code as a turn choice: 0 fast, 1–3 charged slot, 4–6 swap to slot. */
function choiceOf(code: number): TeamTurnChoice {
  if (code >= 1 && code <= 3) return { kind: 'charged', move: code - 1 };
  if (code >= 4 && code <= 6) return { kind: 'switch', to: code - 4 };
  return { kind: 'fast' };
}

export interface WasmDeciderOptions {
  /** MCTS iterations per decision (default 512). */
  iters?: number;
  /**
   * Hidden information: each side only knows the opponent's Pokémon it has already seen, and guesses the others among
   * `pools[side]` (with `weights[side]`, e.g. meta usage; uniform by default) over `guesses` searches (default 8).
   * Without it, both sides see both teams.
   */
  hidden?: { pools: [Fighter[], Fighter[]]; weights?: [number[], number[]]; guesses?: number };
  /** Swaps considered on every turn, not only in the usual windows (default true: it catches far better). */
  wide?: boolean;
  seed?: number;
}

/**
 * A `TeamDecider` playing with the strong bot. `bot` must have the battle's six fighters loaded (`loadTeams`, in the
 * order the battle uses) and the value net. Both sides' choices come from one search, so a state is searched once.
 */
export function wasmDecider(bot: PvpBot, opts: WasmDeciderOptions = {}): TeamDecider {
  const iters = opts.iters ?? 512;
  const wide = opts.wide ?? true;
  const seed = opts.seed ?? 1;
  let lastKey = '';
  let last: [number, number] = [0, 0];
  // Members each side has shown (been active), so the other side knows them.
  const seen: [Set<number>, Set<number>] = [new Set(), new Set()];
  let poolSide: 0 | 1 | null = null;
  const decideFor = (view: TeamDecisionView, side: 0 | 1, pending?: RustPendingShield): number => {
    seen[0].add(view.tr[0].active);
    seen[1].add(view.tr[1].active);
    const st = wasmBattleState(view, pending);
    const opp = (1 - side) as 0 | 1;
    const oppTeam = view.tr[opp].team;
    const unseen = [0, 1, 2].map((k) => !!oppTeam[k] && oppTeam[k]!.hp > 0 && !seen[opp].has(k)) as [boolean, boolean, boolean];
    if (!opts.hidden || !unseen.some(Boolean)) {
      const key = st.join(',');
      if (key !== lastKey) {
        last = bot.decide(st, iters, wide, seed + view.turn * 7919);
        lastKey = key;
      }
      return last[side];
    }
    const pool = opts.hidden.pools[side];
    if (poolSide !== side) {
      bot.loadPool(pool);
      poolSide = side;
    }
    // A candidate that is one of the opponent's shown Pokémon can't also be one of its unseen ones.
    const shown = new Set([...seen[opp]].map((k) => oppTeam[k]?.f.name));
    const weights = pool.map((f, i) => (shown.has(f.name) ? 0 : (opts.hidden!.weights?.[side]?.[i] ?? 1)));
    lastKey = '';
    return bot.decideHidden(st, side, unseen, weights, iters, wide, seed + view.turn * 7919 + side, opts.hidden.guesses ?? 8);
  };
  const slotOf = (view: TeamDecisionView, side: 0 | 1, move: BattleMove) => {
    const t = view.tr[side];
    return Math.max(0, t.team[t.active]!.f.charged.findIndex((m) => m.id === move.id));
  };
  return {
    turn: (view, side) => {
      const t = view.tr[side];
      if (t.team[t.active]!.busy > 0) return { kind: 'fast' };
      return choiceOf(decideFor(view, side));
    },
    shield: (view, side, move, energyBefore, ctx) => {
      const attacker = (1 - side) as 0 | 1;
      const pending: RustPendingShield = {
        attacker,
        slot: slotOf(view, attacker, move),
        energyBefore,
        cmp: ctx.cmp,
        ...(ctx.queued ? { queuedSlot: slotOf(view, side, ctx.queued) } : {}),
      };
      return decideFor(view, side, pending) === 8;
    },
    forced: (view, side) => {
      const code = decideFor(view, side);
      if (code >= 4 && code <= 6) return code - 4;
      const t = view.tr[side];
      return t.team.findIndex((m, i) => i !== t.active && m.hp > 0);
    },
  };
}

/**
 * The fixed, engine-independent strategy both engines play in the 3v3 parity checks (`verify3v3` and the unit test
 * against `pvpBot.wasm`): throw the first charged move as soon as it is affordable, send the first living bench Pokémon
 * after a faint, never shield into an intact Disguise. Variant 0 never shields, 1 always shields, 2 also swaps to its
 * first living bench Pokémon on turn 10, 3 also throws the last charged move it can afford and swaps again on turn 120,
 * 4 tries to swap every 7 turns from turn 10 (so the swap cooldown and its ticks during charged moves matter).
 * Mirrors `policy` in tools/pvp-rust/src/parity3v3.rs.
 */
export function scriptedDecider(variant: number): TeamDecider {
  return {
    turn: (v, side) => {
      const t = v.tr[side];
      const me = t.team[t.active]!;
      const swapTurn =
        variant === 2 ? v.turn === 10 : variant === 3 ? v.turn === 10 || v.turn === 120 : variant === 4 ? v.turn >= 10 && v.turn % 7 === 0 : false;
      if (swapTurn && t.switchCd === 0 && me.busy === 0) {
        const to = t.team.findIndex((m, i) => i !== t.active && m.hp > 0);
        if (to >= 0) return { kind: 'switch', to };
      }
      if (me.busy !== 0) return { kind: 'fast' };
      if (variant === 3) {
        const last = me.f.charged.map((m, i) => (me.energy >= m.energy ? i : -1)).filter((i) => i >= 0).pop();
        return last !== undefined ? { kind: 'charged', move: last } : { kind: 'fast' };
      }
      const c0 = me.f.charged[0];
      return c0 && me.energy >= c0.energy ? { kind: 'charged', move: 0 } : { kind: 'fast' };
    },
    // Never into an intact Disguise (Mimikyu): it takes the hit, so the Rust engine doesn't even offer the shield.
    shield: (v, side) => {
      const m = v.tr[side].team[v.tr[side].active]!;
      return variant >= 1 && !(m.f.form && m.f.forms?.[m.f.form]?.change?.protect);
    },
    forced: (v, side) => v.tr[side].team.findIndex((m, i) => i !== v.tr[side].active && m.hp > 0),
  };
}

