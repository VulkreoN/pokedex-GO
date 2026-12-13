/**
 * The bridge to the Rust engine (tools/pvp-rust): fighters in its league row format, and the strong bot (the Rust MCTS
 * built as WebAssembly, `pnpm rust:wasm`) playing a side of a 3v3 through `TeamDecider`.
 *
 * The TypeScript and Rust 3v3 engines end every battle the same way under the same decisions (`pnpm rust:verify`
 * checks it), so the bot searches the very battle the TypeScript engine then plays and shows.
 */
import { TYPES } from './typeChart.js';
import { moveBuffDeltas, rawCmpAtk, type BattleMove, type BuffMode, type CmpTie, type Fighter, type SandboxOverride } from './battle.js';
import { simulateTeam, type TeamDecider, type TeamDecisionView, type TeamTurnChoice } from './battleTeam.js';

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
  const out: number[] = [view.turn, view.clock ?? view.turn, view.afterCharged ? 1 : 0];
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
  /** The policy net (`PVP_POLICY_WEIGHTS`): the bot's searches then explore the likely best options first (PUCT). */
  loadPolicy(json: string): void;
  /** Buff mode the bot searches under (must match the engine's `buffMode`). */
  setBuffMode(mode: BuffMode): void;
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
  pvp_load_policy(len: number): number;
  pvp_set_buff_mode?(mode: number): number;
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
    loadPolicy: (json) => {
      x.pvp_load_policy(put(enc.encode(json)));
    },
    setBuffMode: (mode) => {
      const code = mode === 'random' ? 1 : mode === 'always' ? 2 : mode === 'never' ? 3 : 0;
      x.pvp_set_buff_mode?.(code);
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
   * It doesn't know their charged moves either until they are thrown: until then it assumes the moves of the pool's
   * fighter of the same name (the usual moveset). Without it, both sides see both teams and their moves.
   */
  hidden?: { pools: [Fighter[], Fighter[]]; weights?: [number[], number[]]; guesses?: number };
  /** Swaps considered on every turn, not only in the usual windows (default true: it catches far better). */
  wide?: boolean;
  /** Buff rules the bot searches under (default `'guaranteed'`, matching `simulateTeam`). */
  buffMode?: BuffMode;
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
  bot.setBuffMode(opts.buffMode ?? 'guaranteed');
  let lastKey = '';
  let last: [number, number] = [0, 0];
  // Members each side has shown (been active), so the other side knows them.
  const seen: [Set<number>, Set<number>] = [new Set(), new Set()];
  let poolSide: 0 | 1 | null = null;
  // Hidden movesets: charged moves each member has thrown (by side, slot), read from the battle's events.
  const thrown: [Map<number, Set<string>>, Map<number, Set<string>>] = [new Map(), new Map()];
  let eventsRead = 0;
  // The teams as they started (members' fighters may change form during the battle), and what the bot has loaded.
  let start: [Fighter[], Fighter[]] | null = null;
  let loaded = '';
  const reveal = (side: 0 | 1, slot: number, id: string) => {
    const set = thrown[side].get(slot) ?? new Set<string>();
    set.add(id);
    thrown[side].set(slot, set);
  };
  /** What `side` believes `f` (the opponent's slot `slot`) runs: the moves it threw, then the usual ones. */
  const believed = (side: 0 | 1, slot: number, f: Fighter): Fighter => {
    const usual = opts.hidden?.pools[side].find((p) => p.name === f.name);
    if (!usual || f.forms) return f;
    const known = f.charged.filter((m) => thrown[(1 - side) as 0 | 1].get(slot)?.has(m.id));
    const guess = usual.charged.filter((m) => !known.some((k) => k.id === m.id));
    const charged = [...known, ...guess].slice(0, Math.max(f.charged.length, known.length));
    return charged.length ? { ...f, charged } : f;
  };
  /** Loads the teams as `side` sees them: its own, and the opponent's with believed movesets. */
  const loadFor = (view: TeamDecisionView, side: 0 | 1) => {
    start ??= [view.tr[0].team.map((m) => m.f), view.tr[1].team.map((m) => m.f)];
    if (!opts.hidden) return;
    const ev = view.events ?? [];
    if (ev.length < eventsRead) eventsRead = 0;
    for (let i = eventsRead; i < ev.length; i++) {
      const e = ev[i]!;
      if (e.kind === 'charged') reveal(e.side, e.slot, e.move);
    }
    eventsRead = ev.length;
    const opp = (1 - side) as 0 | 1;
    const teams: [Fighter[], Fighter[]] = [start[0], start[1]];
    teams[opp] = start[opp].map((f, k) => believed(side, k, f));
    const key = `${side}|${teams[opp].map((f) => f.charged.map((m) => m.id).join('+')).join('/')}`;
    if (key !== loaded) {
      bot.loadTeams(teams[0], teams[1]);
      loaded = key;
    }
  };
  const decideFor = (view: TeamDecisionView, side: 0 | 1, pending?: RustPendingShield): number => {
    seen[0].add(view.tr[0].active);
    seen[1].add(view.tr[1].active);
    loadFor(view, side);
    const st = wasmBattleState(view, pending);
    const opp = (1 - side) as 0 | 1;
    const oppTeam = view.tr[opp].team;
    const unseen = [0, 1, 2].map((k) => !!oppTeam[k] && oppTeam[k]!.hp > 0 && !seen[opp].has(k)) as [boolean, boolean, boolean];
    if (!opts.hidden || !unseen.some(Boolean)) {
      // With hidden movesets each side searches its own picture of the battle.
      const key = `${opts.hidden ? `${side}:` : ''}${st.join(',')}`;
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
  /**
   * The move's index as the bot loaded it (`viewer`'s picture: believed moves for the opponent). A move the viewer
   * doesn't know of yet stands in as one it believes affordable: at a shield prompt the bot weighs every move the
   * attacker could afford anyway, so which one is written there doesn't tell it anything.
   */
  const slotOf = (view: TeamDecisionView, side: 0 | 1, move: BattleMove, viewer: 0 | 1, energy = 100) => {
    const t = view.tr[side];
    const f = start && opts.hidden && side !== viewer ? believed(viewer, t.active, start[side][t.active]!) : t.team[t.active]!.f;
    const i = f.charged.findIndex((m) => m.id === move.id);
    return i >= 0 ? i : Math.max(0, f.charged.findIndex((m) => m.energy <= energy));
  };
  return {
    turn: (view, side) => {
      const t = view.tr[side];
      if (t.team[t.active]!.busy > 0) return { kind: 'fast' };
      return choiceOf(decideFor(view, side));
    },
    shield: (view, side, move, energyBefore, ctx) => {
      const attacker = (1 - side) as 0 | 1;
      // The move isn't known at the prompt: it is revealed once it lands (the battle's charged event).
      loadFor(view, side);
      const pending: RustPendingShield = {
        attacker,
        slot: slotOf(view, attacker, move, side, energyBefore),
        energyBefore,
        cmp: ctx.cmp,
        ...(ctx.queued ? { queuedSlot: slotOf(view, side, ctx.queued, side) } : {}),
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

/** Options of `botDuel`. */
export interface BotDuelOptions {
  /** Games played (default 16): the bot mixes some choices (a shield under a bluff), so one game isn't the answer. */
  games?: number;
  /** MCTS iterations per decision (default 2048, as the site's bot). */
  iters?: number;
  /** Game `g` uses `seed + g` (default seed 1) for the bot, chance buffs and CMP coin flips. */
  seed?: number;
  buffMode?: BuffMode;
  cmpTie?: CmpTie;
  /**
   * Actions the player forces (the 1v1 sandbox): the bot plays everything else and adapts to them. A partial charge
   * (`chargeMult`) isn't played by the bot's games; only `simulate` applies it when replaying `sample`.
   */
  forced?: readonly SandboxOverride[];
  /**
   * Hidden movesets, as in the game: `usual[side]` is side's Pokémon with its usual moves, which the other side assumes
   * until each charged move is thrown (as the site's 3v3 bot). Without it both sides know both movesets, as on PvPoke.
   */
  usual?: [Fighter, Fighter];
}

export interface BotDuelResult {
  /** Side A's rating in each game. */
  ratings: number[];
  /** Side A's mean rating, rounded. */
  mean: number;
  /** Games won by A and by B. */
  wins: [number, number];
  draws: number;
  /** A typical game (the median rating): every decision as a 1v1 sandbox override, so `simulate` replays it. */
  sample: SandboxOverride[];
  /** That game's seed (pass it to `simulate` with `sample`) and side A's rating in it. */
  sampleSeed: number;
  sampleRating: number;
}

/**
 * A 1v1 played by the strong bot on both sides, `games` times: a 3v3 engine battle of one Pokémon a side (the bot
 * reads the two missing members as fainted). `bot` needs the value net loaded; `botDuel` loads the fighters itself.
 */
export function botDuel(bot: PvpBot, a: Fighter, b: Fighter, opts: BotDuelOptions = {}): BotDuelResult {
  const games = Math.max(1, Math.round(opts.games ?? 16));
  const base = opts.seed ?? 1;
  const forced = new Map((opts.forced ?? []).map((o) => [`${o.turn}:${o.side}`, o]));
  // The bot always reads three Pokémon a side; the duel's missing two are fainted in the state it is given.
  const pad = (t: Fighter[]) => [t[0]!, t[1] ?? t[0]!, t[2] ?? t[0]!];
  const duelBot: PvpBot = { ...bot, loadTeams: (ta, tb) => bot.loadTeams(pad(ta), pad(tb)) };
  duelBot.loadTeams([a], [b]);
  const hidden = opts.usual ? { pools: [[opts.usual[1]], [opts.usual[0]]] as [Fighter[], Fighter[]], guesses: 1 } : undefined;
  const runs: { rating: number; winner: 0 | 1 | null; log: Map<string, SandboxOverride>; seed: number }[] = [];
  for (let g = 0; g < games; g++) {
    const seed = base + g;
    const d = wasmDecider(duelBot, { iters: opts.iters ?? 2048, seed, ...(opts.buffMode ? { buffMode: opts.buffMode } : {}), ...(hidden ? { hidden } : {}) });
    const log = new Map<string, SandboxOverride>();
    const note = (turn: number, side: 0 | 1, patch: Partial<SandboxOverride>) => {
      const key = `${turn}:${side}`;
      log.set(key, { ...(log.get(key) ?? { turn, side }), ...patch });
    };
    const recorder: TeamDecider = {
      turn: (view, side) => {
        const me = view.tr[side].team[view.tr[side].active]!;
        if (me.busy > 0) return { kind: 'fast' };
        const f = forced.get(`${view.turn}:${side}`);
        let choice: TeamTurnChoice;
        if (f?.action === 'fast') {
          choice = { kind: 'fast' };
        } else if (f?.action === 'charged') {
          const want = me.f.charged.findIndex((c) => c.id === f.moveId && c.energy <= me.energy);
          const any = me.f.charged.findIndex((c) => c.energy <= me.energy);
          const i = want >= 0 ? want : any;
          choice = i >= 0 ? { kind: 'charged', move: i } : { kind: 'fast' };
        } else {
          choice = d.turn(view, side);
        }
        if (choice.kind === 'charged') {
          note(view.turn, side, { action: 'charged', moveId: me.f.charged[choice.move]!.id, ...(f?.chargeMult !== undefined ? { chargeMult: f.chargeMult } : {}) });
        } else {
          note(view.turn, side, { action: 'fast' });
        }
        return choice;
      },
      shield: (view, side, move, energyBefore, ctx) => {
        const v = forced.get(`${view.turn}:${side}`)?.shield ?? d.shield(view, side, move, energyBefore, ctx);
        note(view.turn, side, { shield: v });
        return v;
      },
      forced: (view, side) => d.forced(view, side),
    };
    const r = simulateTeam([a], [b], {
      shields: [a.shields, b.shields],
      buffMode: opts.buffMode ?? 'guaranteed',
      ...(opts.cmpTie !== undefined ? { cmpTie: opts.cmpTie } : {}),
      seed,
      deciders: [recorder, recorder],
      recordFrames: false,
    });
    runs.push({ rating: r.rating[0], winner: r.winner, log, seed });
  }
  const ratings = runs.map((r) => r.rating);
  const median = [...runs].sort((x, y) => x.rating - y.rating || x.seed - y.seed)[Math.floor((games - 1) / 2)]!;
  return {
    ratings,
    mean: Math.round(ratings.reduce((s, x) => s + x, 0) / games),
    wins: [runs.filter((r) => r.winner === 0).length, runs.filter((r) => r.winner === 1).length],
    draws: runs.filter((r) => r.winner === null).length,
    sample: [...median.log.values()],
    sampleSeed: median.seed,
    sampleRating: median.rating,
  };
}

/**
 * The fixed, engine-independent strategy both engines play in the 3v3 parity checks (`verify3v3` and the unit test
 * against `pvpBot.wasm`): throw the first charged move as soon as it is affordable, send the first living bench Pokémon
 * after a faint, never shield into an intact Disguise. Variant 0 never shields, 1 always shields, 2 also swaps to its
 * first living bench Pokémon on turn 10, 3 also throws the last charged move it can afford and swaps again on turn 120,
 * 4 tries to swap every 7 turns from turn 10 (so the swap cooldown and its ticks during charged moves matter),
 * 5 swaps immediately on any 0-turn post-charged switch window.
 * Mirrors `policy` in tools/pvp-rust/src/parity3v3.rs.
 */
export function scriptedDecider(variant: number): TeamDecider {
  return {
    turn: (v, side) => {
      const t = v.tr[side];
      const me = t.team[t.active]!;
      const swapTurn =
        variant === 2
          ? v.turn === 10
          : variant === 3
            ? v.turn === 10 || v.turn === 120
            : variant === 4
              ? v.turn >= 10 && v.turn % 7 === 0
              : variant === 5
                ? Boolean(v.afterCharged)
                : false;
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
    // Never into an intact Disguise (Mimikyu): it takes the hit (`policy` in parity3v3.rs does the same).
    shield: (v, side) => {
      const m = v.tr[side].team[v.tr[side].active]!;
      return variant >= 1 && !(m.f.form && m.f.forms?.[m.f.form]?.change?.protect);
    },
    forced: (v, side) => v.tr[side].team.findIndex((m, i) => i !== v.tr[side].active && m.hp > 0),
  };
}

