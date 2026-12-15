import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  analyzeBreakpoints,
  baitScenarios,
  bestUnderCap,
  buildFighter,
  defaultIvs,
  findBestMoveset,
  hasChanceBuffMoves,
  isLegacyMove,
  monteCarlo,
  moveCounts,
  moveDpt,
  moveEpt,
  rankTable,
  shieldMatrix,
  simulate,
  solveNash1v1,
  toBattleMove,
  type BaitScenarios,
  type BattleResult,
  type BotDuelResult,
  type BattleStrategy,
  type BuffMode,
  type CmpTie,
  type Fighter,
  type NashResult,
  type PvpData,
  type PvpPokemon,
  type PvpokeMove,
  type PvpokeSpecies,
  type SandboxOverride,
} from '@mydexpogo/shared';
import { BattleArena, toTeamFrames, type ArenaFighterMeta } from '../components/BattleArena.js';
import { IvMatrixPanel, MultiBattlePanel } from '../components/BattleMetaPanels.js';
import { BattleShow6Panel } from '../components/BattleShow6Panel.js';
import { BattleTeamArenaPanel } from '../components/BattleTeamArenaPanel.js';
import { BattleTimeline } from '../components/BattleTimeline.js';
import { PvpBattleLogPanel } from '../components/PvpBattleLogPanel.js';
import { PickSheet, type PickedPokemon } from '../components/PvpPickSheet.js';
import { PvpGlossaryButton } from '../components/PvpGlossarySheet.js';
import { PvpHubNav } from '../components/PvpHubNav.js';
import { LeagueIcon } from '../components/PvpTops.js';
import { ShadowIcon } from '../components/PvpTypeIcon.js';
import { Sprite } from '../components/Sprite.js';
import { TypeBadge } from '../components/TypeBadge.js';
import { useToast } from '../components/toast.js';
import { Chip, CopyButton, Empty, Pokeball, Spinner, TopBar } from '../components/ui.js';
import { useViridianPageFound } from '../components/ViridianNotebook.js';
import type { DatasetIndex } from '../lib/dataset.js';
import { formChangeText } from '../lib/pvpForms.js';
import { BOT_DUEL_GAMES, useBotDuel } from '../lib/useBotDuel.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import {
  LEAGUE_CP,
  LEAGUE_LIST,
  formatCupLabel,
  formatMegaSpeciesName,
  leagueName,
  maxLevelForSpecies,
  megaOptionLabel,
  megaVariant,
  megasOf,
  moveName,
  resolveSpeciesMoves,
  speciesFor,
  useBattleData,
  usePvpRankings,
  type BattleData,
  type League,
} from '../lib/pvpoke.js';
import { noteViridianRivalBattle } from '../lib/viridianQuest.js';
import { picture, usePvp } from './PvpPage.js';

type SideKey = 'a' | 'b';
type BattleMode = '1v1' | '3v3' | 's6p3' | 'multi' | 'iv' | 'logs';

const MODES: BattleMode[] = ['3v3', '1v1', 's6p3', 'multi', 'iv', 'logs'];
const BATTLE_MODES: BattleMode[] = ['3v3', '1v1', 's6p3'];
const TOOL_MODES: BattleMode[] = ['multi', 'iv', 'logs'];
const BUFF_MODES: BuffMode[] = ['guaranteed', 'always', 'never', 'random'];

/** The URL holds everything (league, mode, both Pokémon, Shadow, moves, IVs, level, shields, strategy, start energy/HP/buffs). */
function useSideParams(side: SideKey) {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(`${side}${k}`);
  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) n.delete(`${side}${k}`);
          else n.set(`${side}${k}`, v);
        }
        return n;
      },
      { replace: true },
    );
  return { get, set };
}

interface Built {
  fighter: Fighter;
  /** The same Pokémon with its usual (recommended) moveset: what the opponent assumes with hidden movesets. */
  usual: Fighter;
  /** Standard default-IV build with recommended moves: what the live AI assumes (0 cheat on IVs/CMP/moves). */
  standard: Fighter;
  species: PvpokeSpecies;
  form: PvpPokemon;
  shadow: boolean;
  /** The Mega form's PvPoke id (GBL Mega Edition only), or null. */
  mega: string | null;
  data: BattleData;
  strategy: BattleStrategy;
  iv: { atk: number; def: number; sta: number };
  level: number;
  startEnergy: number;
  startHpPct: number;
  startBuffs: [number, number];
}

function useFighter(side: SideKey, league: League, pvp: PvpData | undefined, byKey: Map<string, PvpPokemon>, cup: string) {
  const p = useSideParams(side);
  const form = byKey.get(p.get('') ?? '');
  // Megas only battle in GBL's Mega Edition (PvPoke's `mega` cup); a Mega is never Shadow.
  const mega = cup === 'mega' ? (p.get('mg') ?? null) : null;
  const shadow = !mega && p.get('sh') === '1';
  const data = useBattleData(form?.dex);
  const rawMoves = p.get('m');
  const rawIv = p.get('iv');
  const rawLv = p.get('lv');
  const rawS = p.get('s');
  const rawBait = p.get('bait');
  const rawStrat = p.get('st');
  const rawEn = p.get('en');
  const rawHp = p.get('hp');
  const rawBf = p.get('bf');

  const built = useMemo((): Built | null => {
    if (!form || !pvp || !data.data) return null;
    const species = speciesFor(data.data.species, form, shadow, mega);
    if (!species) return null;
    const byId = new Map(data.data.species.map((s) => [s.speciesId, s]));
    const moves = new Map(data.data.moves.map((m) => [m.moveId, m]));
    const rec = data.data.recommended[species.speciesId]?.[league];
    const chosen = rawMoves?.split(',').filter(Boolean);
    const set = resolveSpeciesMoves(species, chosen, rec);
    const [fast, ...charged] = set;
    const cpCap = LEAGUE_CP[league];
    const [dl, da, dd, ds] = defaultIvs(species, cpCap, pvp.cpm);
    const ivParts = rawIv?.split('-').map(Number);
    const parsedIv = ivParts?.length === 3 && ivParts.every((x) => Number.isFinite(x) && x >= 0 && x <= 15)
      ? { atk: ivParts[0]!, def: ivParts[1]!, sta: ivParts[2]! }
      : null;
    const iv = parsedIv ?? { atk: da, def: dd, sta: ds };
    const base = { atk: species.baseStats.atk, def: species.baseStats.def, sta: species.baseStats.hp };
    const maxSelectable = maxLevelForSpecies(species, pvp.maxLevel);
    const capLevel = parsedIv ? bestUnderCap(pvp, base, iv, cpCap >= 10000 ? Infinity : cpCap, Math.min(maxSelectable, pvp.maxLevel)).level : dl;
    const level = Math.max(1, Math.min(maxSelectable, Number(rawLv) || capLevel));
    const strategy: BattleStrategy =
      rawStrat === 'bait' || rawStrat === 'straight' || rawStrat === 'optimal'
        ? rawStrat
        : rawBait === '0'
          ? 'straight'
          : 'optimal';
    const startEnergy = Math.max(0, Math.min(100, Number(rawEn) || 0));
    const startHpPct = rawHp ? Math.max(5, Math.min(100, Number(rawHp) || 100)) : 100;
    const bfParts = rawBf?.split(',').map(Number);
    const startBuffs: [number, number] =
      bfParts?.length === 2 && bfParts.every((x) => Number.isFinite(x))
        ? [Math.max(-4, Math.min(4, bfParts[0]!)), Math.max(-4, Math.min(4, bfParts[1]!))]
        : [0, 0];

    const args = {
      species,
      byId,
      moves,
      cpm: pvp.cpm,
      iv,
      level,
      fast: fast!,
      charged,
      shields: Math.max(0, Math.min(2, Number(rawS ?? 1))),
      bait: strategy !== 'straight',
      strategy,
      ...(startEnergy > 0 ? { startEnergy } : {}),
      ...(startBuffs[0] !== 0 || startBuffs[1] !== 0 ? { startBuffs } : {}),
    };
    const preview = buildFighter(args);
    if (!preview) return null;
    const fighter: Fighter =
      startHpPct < 100 ? { ...preview, startHp: Math.max(1, Math.round((preview.hp * startHpPct) / 100)) } : preview;

    const usualSet = resolveSpeciesMoves(species, undefined, rec);
    const usual = usualSet.join(',') === set.join(',') ? fighter : (buildFighter({ ...args, fast: usualSet[0]!, charged: usualSet.slice(1) }) ?? fighter);
    const stdPreview =
      buildFighter({
        ...args,
        iv: { atk: da, def: dd, sta: ds },
        level: dl,
        fast: usualSet[0]!,
        charged: usualSet.slice(1),
      }) ?? usual;
    const standard: Fighter =
      startHpPct < 100 ? { ...stdPreview, startHp: Math.max(1, Math.round((stdPreview.hp * startHpPct) / 100)) } : stdPreview;

    return { fighter, usual, standard, species, form, shadow, mega: species.tags?.includes('mega') ? species.speciesId : null, data: data.data, strategy, iv, level, startEnergy, startHpPct, startBuffs };
  }, [form, pvp, data.data, shadow, mega, league, rawMoves, rawIv, rawLv, rawS, rawBait, rawStrat, rawEn, rawHp, rawBf]);

  return { built, loading: !!form && data.isPending, form, shadow, set: p.set, get: p.get };
}

export function PvpBattlePage() {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const { ds, pvp, byKey } = usePvp();
  const rankings = usePvpRankings();
  const [params, setParams] = useSearchParams();
  const league: League = LEAGUE_LIST.find((l) => l === params.get('l')) ?? 'great';
  const explicitMode = MODES.find((m) => m === params.get('mode'));
  const mode: BattleMode = explicitMode ?? (params.has('a') || params.has('b') ? '1v1' : '3v3');
  const isToolMode = TOOL_MODES.includes(mode);
  const visibleModes = isToolMode ? TOOL_MODES : BATTLE_MODES;
  const cup = params.get('cup') ?? 'all';
  // Stored under `rng` (never `bm`, which is Side B's custom moveset in 1v1!).
  const buffMode: BuffMode = BUFF_MODES.find((m) => m === params.get('rng')) ?? 'guaranteed';
  // 1v1: each side only learns the other's charged moves once thrown (off by default, as on PvPoke).
  const hiddenMoves = params.get('hm') === '1';
  const [picking, setPicking] = useState<SideKey | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [overrides, setOverrides] = useState<SandboxOverride[]>([]);
  const [nash, setNash] = useState<NashResult | null>(null);
  const [cmpTie, setCmpTie] = useState<CmpTie>('random');

  const a = useFighter('a', league, pvp, byKey, cup);
  const b = useFighter('b', league, pvp, byKey, cup);

  const duelSig = [
    league,
    buffMode,
    a.built?.species.speciesId ?? '',
    a.built?.fighter.fast.id ?? '',
    a.built?.fighter.charged.map((c) => c.id).join(',') ?? '',
    a.built?.fighter.shields ?? '',
    a.built?.level ?? '',
    a.built ? `${a.built.iv.atk}-${a.built.iv.def}-${a.built.iv.sta}` : '',
    a.built?.strategy ?? '',
    a.built?.startEnergy ?? '',
    a.built?.startHpPct ?? '',
    a.built?.startBuffs.join(',') ?? '',
    b.built?.species.speciesId ?? '',
    b.built?.fighter.fast.id ?? '',
    b.built?.fighter.charged.map((c) => c.id).join(',') ?? '',
    b.built?.fighter.shields ?? '',
    b.built?.level ?? '',
    b.built ? `${b.built.iv.atk}-${b.built.iv.def}-${b.built.iv.sta}` : '',
    b.built?.strategy ?? '',
    b.built?.startEnergy ?? '',
    b.built?.startHpPct ?? '',
    b.built?.startBuffs.join(',') ?? '',
  ].join('|');

  useEffect(() => {
    setOverrides([]);
    setNash(null);
    setCmpTie('random');
  }, [duelSig]);

  // The strong bot plays the duel on both sides (several games, with the player's forced actions); the page shows a
  // typical game, replayed move for move by the 1v1 engine. The simple AI only stands in when the bot can't run.
  const bot = useBotDuel(mode === '1v1' ? (a.built?.fighter ?? null) : null, mode === '1v1' ? (b.built?.fighter ?? null) : null, {
    buffMode,
    cmpTie,
    forced: overrides,
    usual: hiddenMoves && a.built && b.built ? [a.built.usual, b.built.usual] : null,
  });
  const replay = useMemo(
    () =>
      bot.duel
        ? { overrides: bot.duel.sample, seed: bot.duel.sampleSeed }
        : bot.failed
          ? overrides.length
            ? { overrides }
            : {}
          : null,
    [bot.duel, bot.failed, overrides],
  );
  const result = useMemo(
    () => (mode === '1v1' && a.built && b.built && replay ? simulate(a.built.fighter, b.built.fighter, { buffMode, cmpTie, ...replay }) : null),
    [mode, a.built, b.built, buffMode, replay, cmpTie],
  );
  // An exact CMP tie is a coin flip in the game: when it changes the outcome, show both sides of the coin.
  const cmpTieOutcomes = useMemo(() => {
    if (!result || !replay || result.cmpWinner !== null || !result.cmpTies || !a.built || !b.built) return null;
    const run = (tie: 0 | 1) => simulate(a.built!.fighter, b.built!.fighter, { buffMode, cmpTie: tie, recordFrames: false, ...replay });
    const both = [run(0), run(1)] as const;
    return both[0].rating[0] === both[1].rating[0] ? null : both;
  }, [result, a.built, b.built, buffMode, replay]);
  const baitCheck = useMemo<BaitScenarios | null>(
    () => (mode === '1v1' && a.built && b.built ? baitScenarios(a.built.fighter, b.built.fighter, { buffMode }) : null),
    [mode, a.built, b.built, buffMode],
  );
  // A's rating by shield scenario: the strong bot's means as they come in (the chosen scenario shows the duel's own
  // mean), or the simple AI's when the bot can't run.
  const matrix = useMemo(() => {
    if (mode !== '1v1' || !a.built || !b.built) return null;
    if (bot.failed) return shieldMatrix(a.built.fighter, b.built.fighter, { buffMode }).map((row) => row.map((r) => r.rating[0] as number | null));
    if (!bot.matrix) return null;
    const m = bot.matrix.map((row) => [...row]);
    if (bot.duel && !overrides.length && cmpTie === 'random') m[a.built.fighter.shields]![b.built.fighter.shields] = bot.duel.mean;
    return m;
  }, [mode, a.built, b.built, buffMode, bot.failed, bot.matrix, bot.duel, overrides, cmpTie]);
  const teamFrames = useMemo(
    () => (result ? toTeamFrames(result.frames, result.hpMax) : []),
    [result],
  );
  const breakpoints = useMemo(
    () => (mode === '1v1' && a.built && b.built ? analyzeBreakpoints(a.built.fighter, b.built.fighter) : null),
    [mode, a.built, b.built],
  );
  const showBuffControl = useMemo(
    () => !!(a.built && hasChanceBuffMoves(a.built.fighter)) || !!(b.built && hasChanceBuffMoves(b.built.fighter)),
    [a.built, b.built],
  );
  const mc = useMemo(
    () => (mode === '1v1' && a.built && b.built && showBuffControl ? monteCarlo(a.built.fighter, b.built.fighter, 400) : null),
    [mode, a.built, b.built, showBuffControl],
  );

  useEffect(() => {
    setFrameIdx(0);
  }, [result]);

  // Viridian Forest hunt, page 4: #010 Caterpie vs #013 Weedle in a 0-shield 1v1 duel (Game Boy theme).
  const viridianPage = useViridianPageFound();
  const aDex = a.form?.dex;
  const bDex = b.form?.dex;
  const aShields = a.built?.fighter.shields ?? -1;
  const bShields = b.built?.fighter.shields ?? -1;
  useEffect(() => {
    if (noteViridianRivalBattle(aDex, bDex, aShields, bShields)) viridianPage();
  }, [aDex, bDex, aShields, bShields, viridianPage]);

  if (ds.isPending) return <Spinner />;
  if (!pvp || !ds.data) return <Empty>{t.pvp_unavailable}</Empty>;
  const idx = ds.data;

  const setRoot = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) n.delete(k);
          else n.set(k, v);
        }
        return n;
      },
      { replace: true },
    );

  const setBuffMode = (bm: BuffMode) => setRoot({ rng: bm === 'guaranteed' ? null : bm });
  // 3v3 and Show 6 have no buff control of their own: a setting carried over from 1v1 stays visible and removable.
  const buffChip =
    buffMode !== 'guaranteed' ? (
      <div className="flex">
        <Chip active onClick={() => setBuffMode('guaranteed')} className="min-h-7 px-2 text-[11px]">
          🎲 {t.battle_buff_rng} : {t.battle_buff_mode[buffMode]} ✕
        </Chip>
      </div>
    ) : null;

  const nameOf = (s: ReturnType<typeof useFighter>) => {
    if (!s.form) return '';
    const base = localized(s.form.name, lang);
    const megaSp = s.built?.mega ? s.built.data.species.find((p) => p.speciesId === s.built!.mega) : undefined;
    if (megaSp) return `${megaSp.speciesId.endsWith('_primal') ? (lang === 'fr' ? 'Primo-' : 'Primal ') : `${t.tag_mega} `}${base}${megaVariant(megaSp) ? ` ${megaVariant(megaSp)}` : ''}`;
    if (!s.shadow) return base;
    return lang === 'fr' ? `${base} ${t.tag_shadow.toLowerCase()}` : `${t.tag_shadow} ${base}`;
  };
  const shortOf = (s: ReturnType<typeof useFighter>) => {
    if (!s.form) return '';
    const base = localized(s.form.name, lang).replace(/ \(.*\)$/, '');
    return s.built?.mega ? formatMegaSpeciesName(base, s.built.mega, lang, t.tag_mega) : base;
  };

  const pvpokeLink =
    a.built && b.built
      ? `https://pvpoke.com/battle/${LEAGUE_CP[league]}/${a.built.species.speciesId}/${b.built.species.speciesId}/${a.built.fighter.shields}${b.built.fighter.shields}/`
      : null;

  const swapSides = () => {
    const suffixKeys = ['', 'sh', 'mg', 'm', 'iv', 'lv', 's', 'bait', 'st', 'en', 'hp', 'bf'];
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const k of suffixKeys) {
          const va = prev.get(`a${k}`);
          const vb = prev.get(`b${k}`);
          if (vb === null) next.delete(`a${k}`);
          else next.set(`a${k}`, vb);
          if (va === null) next.delete(`b${k}`);
          else next.set(`b${k}`, va);
        }
        return next;
      },
      { replace: true },
    );
  };

  const applyBestMoves = (side: SideKey) => {
    const mine = side === 'a' ? a : b;
    const opp = side === 'a' ? b : a;
    if (!mine.built || !opp.built) return;
    const movesMap = new Map(mine.built.data.moves.map((m) => [m.moveId, m]));
    const fastPool = mine.built.species.fastMoves.flatMap((id) => {
      const m = movesMap.get(id);
      return m ? [toBattleMove(m, isLegacyMove(mine.built!.species, id))] : [];
    });
    const chargedPool = mine.built.species.chargedMoves.flatMap((id) => {
      const m = movesMap.get(id);
      return m ? [toBattleMove(m, isLegacyMove(mine.built!.species, id))] : [];
    });
    const best = findBestMoveset(mine.built.fighter, opp.built.fighter, fastPool, chargedPool, 1)[0];
    if (!best) return;
    mine.set({ m: [best.fast, ...best.charged].join(',') });
    toast(t.battle_best_moves_applied(best.rating));
  };

  const moveLabel1v1 = (side: 0 | 1, _slot: number, id: string) => {
    const built = side === 0 ? a.built : b.built;
    const raw = built?.data.moves.find((m) => m.moveId === id);
    const fallback = id.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    return moveName(pvp, { id, name: raw?.name ?? fallback }, lang);
  };

  const rosterA: ArenaFighterMeta[] = a.built
    ? [
        {
          fighter: a.built.fighter,
          standard: a.built.standard,
          name: nameOf(a),
          shortName: shortOf(a),
          variant: picture(idx, a.built.form, a.built.species.speciesId),
          shadow: a.shadow,
          speciesId: a.built.species.speciesId,
        },
      ]
    : [];
  const rosterB: ArenaFighterMeta[] = b.built
    ? [
        {
          fighter: b.built.fighter,
          standard: b.built.standard,
          name: nameOf(b),
          shortName: shortOf(b),
          variant: picture(idx, b.built.form, b.built.species.speciesId),
          shadow: b.shadow,
          speciesId: b.built.species.speciesId,
        },
      ]
    : [];

  const upsertOverride = (ov: SandboxOverride) => {
    setOverrides((prev) => {
      const isShield = ov.shield !== undefined && ov.action === undefined;
      const filtered = prev.filter((item) => {
        if (item.turn !== ov.turn || item.side !== ov.side) return true;
        const itemIsShield = item.shield !== undefined && item.action === undefined;
        return itemIsShield !== isShield;
      });
      return [...filtered, ov].sort((x, y) => x.turn - y.turn || x.side - y.side);
    });
  };

  const modeLabel: Record<BattleMode, string> = {
    '3v3': '3v3 GBL',
    '1v1': '1v1',
    s6p3: 'Show 6',
    multi: t.battle_tab_multi,
    iv: t.battle_tab_iv,
    logs: t.battle_tab_logs,
  };

  return (
    <>
      <TopBar title={t.nav_pvp} actions={<PvpGlossaryButton />} />
      <main className="mx-auto max-w-6xl px-3 pb-24 pt-3 sm:px-5">
        <PvpHubNav active={isToolMode ? 'tools' : 'battle'} league={league} cup={cup} />

        {/* Sub-mode Switcher (3 clear modes per section) */}
        <div className="mb-2.5 flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t.battle_title}>
          {visibleModes.map((m) => (
            <Chip
              key={m}
              role="tab"
              aria-selected={mode === m}
              active={mode === m}
              onClick={() => setRoot({ mode: m })}
              className="min-h-9 shrink-0 px-3 text-xs font-bold"
            >
              {modeLabel[m]}
            </Chip>
          ))}
        </div>

        {/* League Selector + Mega Edition toggle + Quick actions */}
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {LEAGUE_LIST.map((l) => (
            <Chip
              key={l}
              active={league === l}
              onClick={() => setRoot({ l, cup: cup === 'mega' ? 'mega' : null })}
              className="min-h-8 px-2.5 text-xs"
            >
              <LeagueIcon league={l} size={15} />
              {leagueName(t, l)}
            </Chip>
          ))}
          {mode !== 's6p3' && (
            <Chip
              active={cup === 'mega'}
              onClick={() =>
                setRoot(
                  cup === 'mega'
                    ? {
                        cup: null,
                        amg: null,
                        bmg: null,
                        ...(a.built?.mega ? { am: null, aiv: null, alv: null } : {}),
                        ...(b.built?.mega ? { bm: null, biv: null, blv: null } : {}),
                      }
                    : { cup: 'mega' },
                )
              }
              className="min-h-8 px-2.5 text-xs"
            >
              {formatCupLabel('mega', lang)}
            </Chip>
          )}
          {cup !== 'all' && cup !== 'mega' && (
            <Chip active onClick={() => setRoot({ cup: null })} className="min-h-8 px-2.5 text-xs">
              {formatCupLabel(cup, lang, rankings.data?.cups)} ✕
            </Chip>
          )}
          {mode === '1v1' && (a.form || b.form) && (
            <div className="ml-auto flex items-center gap-1.5">
              <Chip onClick={swapSides} className="min-h-8 px-2.5 text-xs">
                ⇄ {t.battle_swap}
              </Chip>
              {a.form && b.form && <CopyButton text={window.location.href} label={t.battle_share} className="min-h-8 px-2.5 text-xs" />}
            </div>
          )}
        </div>

        {/* MODE: 1v1 */}
        {mode === '1v1' && (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {([a, b] as const).map((s, i) => (
                <FighterCard
                  key={i}
                  side={i === 0 ? 'a' : 'b'}
                  league={league}
                  cup={cup}
                  s={s}
                  hasOpponent={i === 0 ? !!b.built : !!a.built}
                  showStrategy={bot.failed}
                  idx={idx}
                  pvp={pvp}
                  name={nameOf(s)}
                  onPick={() => setPicking(i === 0 ? 'a' : 'b')}
                  onAutoMoves={() => applyBestMoves(i === 0 ? 'a' : 'b')}
                />
              ))}
            </div>

            {(a.loading || b.loading) && <Spinner />}
            {!a.form || !b.form ? (
              <div className="card mt-4 p-5 text-center">
                <p className="text-sm text-ink-2">{t.battle_intro}</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRoot({ l: 'great', a: '184', b: '308', as: '1', bs: '1' })}
                    className="rounded-xl bg-paper-2 px-3 py-1.5 text-xs font-bold hover:brightness-95"
                  >
                    ⚔️ {lang === 'fr' ? 'Azumarill vs Médicham' : 'Azumarill vs Medicham'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoot({ l: 'great', a: '260', b: '227', as: '1', bs: '1' })}
                    className="rounded-xl bg-paper-2 px-3 py-1.5 text-xs font-bold hover:brightness-95"
                  >
                    ⚔️ {lang === 'fr' ? 'Laggron vs Airmure' : 'Swampert vs Skarmory'}
                  </button>
                </div>
              </div>
            ) : null}

            {a.built && b.built && !bot.failed && (
              <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                <Chip
                  active={hiddenMoves}
                  onClick={() => setRoot({ hm: hiddenMoves ? null : '1' })}
                  className="min-h-7 px-2 text-[11px]"
                  title={t.battle_hidden_moves_hint}
                >
                  {hiddenMoves ? '✓ ' : ''}
                  {t.battle_hidden_moves}
                </Chip>
              </div>
            )}

            {!result && a.built && b.built && bot.loading && <BotThinking />}

            {result && a.built && b.built && (
              <>
                {bot.duel ? (
                  <BotDuelVerdict duel={bot.duel} names={[shortOf(a), shortOf(b)]} hiddenMoves={hiddenMoves} />
                ) : (
                  bot.failed && <p className="card mt-3 p-3 text-xs text-ink-3">{t.battle_bot_fallback}</p>
                )}

                {/* Live Pokémon GO-style Animated Battle Arena + Interactive Play Mode */}
                <BattleArena
                  league={league}
                  rosterA={rosterA}
                  rosterB={rosterB}
                  frames={teamFrames}
                  winner={result.winner}
                  rating={result.rating}
                  frameIdx={frameIdx}
                  onFrameChange={setFrameIdx}
                  idx={idx}
                  moveLabel={moveLabel1v1}
                  shields={[a.built.fighter.shields, b.built.fighter.shields]}
                  buffMode={buffMode}
                />

                {/* Dual-Rail Interactive Timeline Scrubber */}
                <BattleTimeline
                  frames={teamFrames}
                  frameIdx={frameIdx}
                  onSeek={setFrameIdx}
                  names={[shortOf(a), shortOf(b)]}
                  moveLabel={moveLabel1v1}
                />

                {cmpTieOutcomes && (
                  <section className="card mt-3 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="mr-auto text-sm font-bold">🎲 {t.battle_cmp_tie_title}</h2>
                      {(['random', 0, 1] as const).map((tie) => (
                        <Chip key={tie} active={cmpTie === tie} onClick={() => setCmpTie(tie)} className="min-h-7 px-2 text-[11px]">
                          {tie === 'random' ? t.battle_cmp_tie_coin : t.battle_cmp_tie_first(tie === 0 ? shortOf(a) : shortOf(b))}
                        </Chip>
                      ))}
                    </div>
                    <p className="mt-1 text-ink-3">{t.battle_cmp_tie_hint}</p>
                    <div className="tnum mt-2 grid grid-cols-2 gap-2">
                      {([0, 1] as const).map((side) => {
                        const r = cmpTieOutcomes[side];
                        const tone = r.rating[0] > 500 ? 'text-go-ink' : r.rating[0] < 500 ? 'text-berry' : 'text-ink';
                        return (
                          <div key={side} className="rounded-xl bg-paper-2/60 px-2.5 py-2">
                            <p className="text-ink-2">{t.battle_cmp_tie_if(side === 0 ? shortOf(a) : shortOf(b))}</p>
                            <p className={`mt-0.5 text-sm font-extrabold ${tone}`}>
                              {shortOf(a)} {r.rating[0]}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Result + Interactive 3×3 Shield Matrix (single <table> on 1v1!) */}
                <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,350px)] lg:items-start lg:gap-4">
                  <ResultCard
                    r={result}
                    names={[nameOf(a), nameOf(b)]}
                    shortNames={[shortOf(a), shortOf(b)]}
                    fighters={[a.built.fighter, b.built.fighter]}
                    overrides={overrides}
                    onAddOverride={upsertOverride}
                    onRemoveOverride={(index) => setOverrides((prev) => prev.filter((_, idxRm) => idxRm !== index))}
                    onClearOverrides={() => setOverrides([])}
                    moveLabel={(side, id) => moveLabel1v1(side, 0, id)}
                    onJumpTurn={(trn) => {
                      const found = teamFrames.findIndex((f) => f.turn >= trn);
                      if (found >= 0) setFrameIdx(found);
                    }}
                  />
                  <div className="space-y-3">
                    {matrix && (
                      <Matrix
                        ratings={matrix}
                        names={[shortOf(a), shortOf(b)]}
                        activeShields={[a.built.fighter.shields, b.built.fighter.shields]}
                        onSelect={(sa, sb) => setRoot({ as: String(sa), bs: String(sb) })}
                      />
                    )}
                  </div>
                </div>

                {/* Expert analysis folded cleanly so casual/GBL players aren't overwhelmed */}
                <details className="card mt-3 p-3" open={buffMode !== 'guaranteed'}>
                  <summary className="cursor-pointer text-xs font-bold text-ink-2">
                    {lang === 'fr'
                      ? 'Analyse avancée (Breakpoints, Feintes, Bluffs Nash, Buffs)'
                      : 'Advanced analysis (Breakpoints, Baits, Nash bluffs, Buffs)'}
                  </summary>
                  <div className="mt-3 space-y-3">
                    {breakpoints && (
                      <BreakpointsCard
                        bp={breakpoints}
                        r={result}
                        names={[shortOf(a), shortOf(b)]}
                        fighters={[a.built.fighter, b.built.fighter]}
                        moveLabel={(side, id) => moveLabel1v1(side, 0, id)}
                      />
                    )}

                    <div className={`grid gap-3 ${baitCheck?.applicable ? 'md:grid-cols-2' : ''}`}>
                      {baitCheck?.applicable && <BaitCheckCard check={baitCheck} />}
                      <NashSolverCard
                        nash={nash}
                        names={[shortOf(a), shortOf(b)]}
                        moveLabel={(side, id) => moveLabel1v1(side, 0, id)}
                        onRun={() => setNash(solveNash1v1(a.built!.fighter, b.built!.fighter, { buffMode }))}
                      />
                    </div>

                    {showBuffControl && mc && (
                      <section className="rounded-xl bg-paper-2/50 p-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="mr-auto font-bold text-ink">{t.battle_buff_rng}</span>
                          {(['guaranteed', 'always', 'never', 'random'] as const).map((bm) => (
                            <Chip key={bm} active={buffMode === bm} onClick={() => setBuffMode(bm)} className="min-h-7 px-2 text-[11px]">
                              {t.battle_buff_mode[bm]}
                            </Chip>
                          ))}
                        </div>
                        <div className="tnum mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card px-2.5 py-2 text-xs">
                          <span>
                            <strong>{t.battle_mc_title(mc.runs)}</strong> :{' '}
                            <span className="font-extrabold text-go-ink">{shortOf(a)} {mc.winRate[0]} %</span>
                            {' · '}
                            <span className="font-extrabold text-berry">{shortOf(b)} {mc.winRate[1]} %</span>
                            {mc.drawRate > 0 ? ` · = ${mc.drawRate} %` : ''}
                          </span>
                          <span className="text-ink-3">
                            {t.battle_mc_median} <strong className="text-ink">{mc.medianRating[0]}</strong> ({mc.p10}–{mc.p90})
                          </span>
                        </div>
                      </section>
                    )}
                  </div>
                </details>
              </>
            )}

            {a.built && b.built && (
              <p className="mt-3 text-xs text-ink-3">
                {t.battle_disclaimer}{' '}
                {pvpokeLink && (
                  <a href={pvpokeLink} target="_blank" rel="noreferrer" className="font-semibold text-sky">
                    {t.battle_check_pvpoke}
                  </a>
                )}
              </p>
            )}
          </>
        )}

        {/* MODE: 3v3 */}
        {mode === '3v3' && (
          <>
            {buffChip}
            <BattleTeamArenaPanel league={league} pvp={pvp} byKey={byKey} idx={idx} buffMode={buffMode} cup={cup} />
          </>
        )}

        {/* MODE: Show 6, Pick 3 (Play! Pokémon Regional BO3 / BO5) */}
        {mode === 's6p3' && (
          <>
            {buffChip}
            <BattleShow6Panel league={league} pvp={pvp} byKey={byKey} idx={idx} buffMode={buffMode} cup={cup} />
          </>
        )}

        {/* Direct Fighter switcher bar inside Multi-Meta & IV Matrix so players never get stuck! */}
        {(mode === 'multi' || mode === 'iv') && a.built && a.form && (
          <div className="card mb-3 flex flex-wrap items-center gap-2.5 px-3 py-2">
            {picture(idx, a.form, a.built.species.speciesId) && (
              <Sprite idx={idx} variant={picture(idx, a.form, a.built.species.speciesId)!} size={42} />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-extrabold">{nameOf(a)}</div>
              <div className="tnum text-[11px] text-ink-3">
                {a.built.fighter.cp} {lang === 'fr' ? 'PC' : 'CP'} · {a.built.iv.atk}/{a.built.iv.def}/{a.built.iv.sta} · {lang === 'fr' ? 'N.' : 'Lv.'}{a.built.level}
              </div>
            </div>
            {!a.built.mega && a.built.data.species.some((p) => p.dex === a.form?.dex && p.tags?.includes('shadow')) && (
              <Chip
                active={a.shadow}
                onClick={() => a.set({ sh: a.shadow ? null : '1', m: null })}
                className="min-h-8 px-2.5 text-xs"
              >
                <ShadowIcon size={14} />
                {t.tag_shadow}
              </Chip>
            )}
            <button
              type="button"
              onClick={() => setPicking('a')}
              className="min-h-9 rounded-xl bg-ink px-3 text-xs font-bold text-card"
            >
              {t.team_change}
            </button>
          </div>
        )}

        {/* MODE: Multi-Battle vs Top Meta */}
        {mode === 'multi' && (
          <MultiBattlePanel
            league={league}
            cup={cup}
            built={a.built}
            name={nameOf(a)}
            idx={idx}
            pvp={pvp}
            onPickFighter={() => setPicking('a')}
          />
        )}

        {/* MODE: IV Matrix Comparer */}
        {mode === 'iv' && (
          <IvMatrixPanel
            league={league}
            cup={cup}
            built={a.built}
            name={nameOf(a)}
            idx={idx}
            pvp={pvp}
            onPickFighter={() => setPicking('a')}
          />
        )}

        {/* MODE: Personal Battle Log & Community MyDex Meta */}
        {mode === 'logs' && <PvpBattleLogPanel league={league} pvp={pvp} byKey={byKey} idx={idx} />}
      </main>

      <PickSheet
        open={picking !== null}
        league={league}
        onClose={() => setPicking(null)}
        onPick={(k) => {
          (picking === 'a' ? a : b).set({ '': k, m: null, iv: null, lv: null, sh: null, en: null, hp: null, bf: null });
          setPicking(null);
        }}
        onPickDetail={(picked: PickedPokemon) => {
          const target = picking === 'a' ? a : b;
          target.set({
            '': picked.key,
            sh: picked.shadow ? '1' : null,
            mg: null,
            iv: picked.iv ? `${picked.iv.atk}-${picked.iv.def}-${picked.iv.sta}` : null,
            lv: picked.level ? String(picked.level) : null,
            m: null,
            en: null,
            hp: null,
            bf: null,
          });
          setPicking(null);
        }}
      />
    </>
  );
}

function FighterCard({
  side,
  league,
  cup,
  s,
  hasOpponent,
  showStrategy = false,
  idx,
  pvp,
  name,
  onPick,
  onAutoMoves,
}: {
  side: SideKey;
  league: League;
  cup: string;
  s: ReturnType<typeof useFighter>;
  hasOpponent: boolean;
  showStrategy?: boolean;
  idx: DatasetIndex;
  pvp: PvpData;
  name: string;
  onPick: () => void;
  onAutoMoves: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const v = s.form && picture(idx, s.form, s.built?.species.speciesId);
  const built = s.built;
  const species = built?.species;
  const moves = built ? new Map(built.data.moves.map((m) => [m.moveId, m])) : new Map<string, PvpokeMove>();
  const mv = (id: string) => {
    const raw = moves.get(id);
    const label = raw ? moveName(pvp, { id, name: raw.name }, lang) : id;
    return species && isLegacyMove(species, id) ? `${label} *` : label;
  };
  const current = built ? [built.fighter.fast.id, ...built.fighter.charged.map((c) => c.id)] : [];
  const megaSlot = !!(species?.tags?.includes('mega') && species.extraChargedMoves?.length);
  const setMove = (slot: number, id: string) => {
    const next = current.slice(0, megaSlot ? 4 : 3);
    next[slot] = id;
    s.set({ m: next.filter(Boolean).join(',') });
  };
  const hasShadow = !!(built && !built.mega && built.data.species.some((p) => p.dex === s.form?.dex && p.tags?.includes('shadow')));
  // GBL Mega Edition: this Pokémon's Mega forms, if any (X and Y apart).
  const megas = cup === 'mega' && built && s.form ? megasOf(built.data.species, s.form) : [];
  const cap = LEAGUE_CP[league] >= 10000 ? Infinity : LEAGUE_CP[league];
  const maxSelectableLevel = maxLevelForSpecies(species, pvp.maxLevel);
  const hasAdvanced = !!(built && (s.get('iv') || s.get('lv') || built.startEnergy > 0 || built.startHpPct < 100 || built.startBuffs[0] !== 0 || built.startBuffs[1] !== 0));

  const setIvPreset = (kind: 'default' | 'rank1' | 'hundo') => {
    if (!species) return;
    if (kind === 'default') {
      s.set({ iv: null, lv: null });
      return;
    }
    const base = { atk: species.baseStats.atk, def: species.baseStats.def, sta: species.baseStats.hp };
    if (kind === 'rank1') {
      const r1 = rankTable(pvp, base, cap, pvp.maxLevel)[0]!;
      s.set({ iv: `${r1.ivs.atk}-${r1.ivs.def}-${r1.ivs.sta}`, lv: String(r1.level) });
      return;
    }
    const fit = bestUnderCap(pvp, base, { atk: 15, def: 15, sta: 15 }, cap, pvp.maxLevel);
    s.set({ iv: '15-15-15', lv: String(fit.level) });
  };

  return (
    <section className="card p-2.5" aria-label={side === 'a' ? t.battle_you : t.battle_opponent}>
      <button
        type="button"
        onClick={onPick}
        className="flex w-full flex-col items-center rounded-lg pb-1 transition hover:bg-paper-2 active:scale-[0.98]"
        aria-label={s.form ? `${t.team_change} ${name}` : t.battle_pick}
      >
        <div className="relative">
          {v ? <Sprite idx={idx} variant={v} size={60} /> : <span className="flex h-[60px] items-center text-3xl text-ink-3">+</span>}
          {s.shadow && (
            <span className="absolute -right-1 top-0" title={t.tag_shadow}>
              <ShadowIcon size={16} />
            </span>
          )}
        </div>
        <span className="w-full truncate text-center text-sm font-bold">{s.form ? name : t.battle_pick}</span>
        {s.form && (
          <span className="mt-0.5 flex flex-wrap justify-center gap-0.5">
            {(built?.fighter.types ?? s.form.types).map((ty) => (
              <TypeBadge key={ty} type={ty} small />
            ))}
          </span>
        )}
        {built && (
          <span className="tnum mt-0.5 text-[11px] font-semibold text-ink-3">
            {built.fighter.cp} {lang === 'fr' ? 'PC' : 'CP'} · {lang === 'fr' ? 'N.' : 'Lv.'}{built.level} ({built.iv.atk}/{built.iv.def}/{built.iv.sta})
          </span>
        )}
      </button>

      {built && species && (
        <div className="mt-2 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-1">
            {megas.length > 0 && (
              <label className="inline-flex items-center gap-1 font-medium">
                <span>{t.battle_mega_form}</span>
                <select
                  value={built.mega ?? ''}
                  onChange={(e) => s.set({ mg: e.target.value || null, sh: null, m: null, iv: null, lv: null })}
                  className="rounded-md border border-field bg-card px-1 py-0.5 text-ink"
                >
                  <option value="">{t.battle_mega_normal}</option>
                  {megas.map((m) => (
                    <option key={m.speciesId} value={m.speciesId}>
                      {megaOptionLabel(m, lang, t.tag_mega)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasShadow && (
              <label className="inline-flex items-center gap-1 font-medium text-shadow-ink">
                <input
                  type="checkbox"
                  checked={s.shadow}
                  onChange={(e) => s.set({ sh: e.target.checked ? '1' : null, m: null })}
                  className="h-4 w-4 accent-go"
                />
                <ShadowIcon size={14} />
                {t.tag_shadow}
              </label>
            )}
            {hasOpponent && (
              <button
                type="button"
                onClick={onAutoMoves}
                className="ml-auto rounded-md bg-paper-2 px-1.5 py-0.5 text-[10px] font-bold text-sky hover:brightness-95"
                title={t.battle_best_moves_hint}
              >
                ⚡ {t.battle_best_moves}
              </button>
            )}
          </div>

          <select
            aria-label={t.move_fast}
            value={current[0]}
            onChange={(e) => setMove(0, e.target.value)}
            className="w-full rounded-lg border border-field bg-card px-1.5 py-1 text-ink"
          >
            {species.fastMoves.map((id) => {
              const raw = moves.get(id);
              const bm = raw ? toBattleMove(raw) : null;
              const meta = bm ? ` · ${bm.turns}t` : '';
              return (
                <option key={id} value={id}>
                  {mv(id)}
                  {meta}
                </option>
              );
            })}
          </select>

          {(megaSlot ? [1, 2, 3] : [1, 2]).map((slot) => (
            <select
              key={slot}
              aria-label={slot === 3 ? t.battle_charged_mega : `${t.battle_charged} ${slot}`}
              value={current[slot] ?? ''}
              onChange={(e) => setMove(slot, e.target.value)}
              className="w-full rounded-lg border border-field bg-card px-1.5 py-1 text-ink"
            >
              {slot >= 2 && <option value="">—</option>}
              {(slot === 3 ? (species.extraChargedMoves ?? []) : species.chargedMoves).map((id) => {
                const raw = moves.get(id);
                const cnt = raw ? moveCounts(built.fighter.fast.energyGain, raw.energy, 1)[0] : undefined;
                return (
                  <option key={id} value={id}>
                    {mv(id)} ({raw?.energy}E{cnt ? ` · ${cnt}×` : ''})
                  </option>
                );
              })}
            </select>
          ))}

          {/* Fast move DPT / EPT micro-line */}
          <p className="tnum text-[10px] text-ink-3">
            {moveDpt(built.fighter.fast, built.fighter.types, built.shadow).toFixed(1)} DPT · {moveEpt(built.fighter.fast).toFixed(1)} EPT · {built.fighter.fast.turns}t
          </p>

          {/* Shields */}
          <div className="flex items-center gap-1">
            <span className="truncate text-ink-3">{t.battle_shields}</span>
            {[0, 1, 2].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={built.fighter.shields === n}
                onClick={() => s.set({ s: String(n) })}
                className={`h-8 w-8 shrink-0 rounded-full border text-xs font-bold transition active:scale-95 ${
                  built.fighter.shields === n ? 'border-ink bg-ink text-card' : 'border-line'
                }`}
              >
                {n}
              </button>
            ))}
          </div>

          {/* Strategy pills only apply to the heuristic fallback when the strong WASM bot is unavailable */}
          {showStrategy && (
            <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-paper-2 p-0.5 text-[10px] font-bold">
              {(['optimal', 'bait', 'straight'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  aria-pressed={built.strategy === st}
                  onClick={() => s.set({ st: st === 'optimal' ? null : st, bait: st === 'straight' ? '0' : null })}
                  className={`truncate rounded-md py-1 transition ${built.strategy === st ? 'bg-card text-ink shadow-xs' : 'text-ink-3'}`}
                >
                  {t.battle_strat[st]}
                </button>
              ))}
            </div>
          )}

          {/* Expandable IVs / Level / Safe-Swap Energy Lead / Start HP & Buffs */}
          <details className="rounded-lg bg-paper-2/60 px-2 py-1.5" open={hasAdvanced}>
            <summary className="cursor-pointer text-[11px] font-semibold text-sky">
              {t.battle_advanced_opts}
              {built.startEnergy > 0 ? ` · +${built.startEnergy}E` : ''}
              {built.startHpPct < 100 ? ` · ${built.startHpPct}%` : ''}
            </summary>
            <div className="mt-2 space-y-2 text-[11px]">
              {/* Presets */}
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => setIvPreset('default')} className="rounded bg-card px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-line">
                  {t.battle_iv_default}
                </button>
                <button type="button" onClick={() => setIvPreset('rank1')} className="rounded bg-card px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-line">
                  {t.pvp_rank1_preset}
                </button>
                <button type="button" onClick={() => setIvPreset('hundo')} className="rounded bg-card px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-line">
                  15/15/15
                </button>
              </div>
              {/* A / D / S inputs */}
              <div className="grid grid-cols-3 gap-1">
                {(['atk', 'def', 'sta'] as const).map((k) => (
                  <label key={k} className="block">
                    <span className="block text-[9px] text-ink-3">
                      {k === 'atk' ? t.stat_atk : k === 'def' ? t.stat_def : lang === 'fr' ? 'PV' : 'HP'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      value={built.iv[k]}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(15, Number(e.target.value) || 0));
                        const nextIv = { ...built.iv, [k]: val };
                        const fit = bestUnderCap(pvp, { atk: species.baseStats.atk, def: species.baseStats.def, sta: species.baseStats.hp }, nextIv, cap, Math.min(maxSelectableLevel, pvp.maxLevel));
                        s.set({ iv: `${nextIv.atk}-${nextIv.def}-${nextIv.sta}`, lv: String(fit.level) });
                      }}
                      className="tnum w-full rounded border border-field bg-card px-1 py-0.5 text-center font-bold text-ink"
                    />
                  </label>
                ))}
              </div>
              {/* Level + 1-tap Best Buddy (+1 Lv) toggle */}
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5">
                  <span className="text-ink-3">{t.pvp_level}</span>
                  <input
                    type="number"
                    min={1}
                    max={maxSelectableLevel}
                    step={0.5}
                    value={built.level}
                    onChange={(e) => {
                      const lv = Math.max(1, Math.min(maxSelectableLevel, Number(e.target.value) || built.level));
                      s.set({ lv: String(lv) });
                    }}
                    className="tnum w-14 rounded border border-field bg-card px-1 py-0.5 text-right font-bold text-ink"
                  />
                </label>
                {(() => {
                  const baseStats = { atk: species.baseStats.atk, def: species.baseStats.def, sta: species.baseStats.hp };
                  const bbFit = bestUnderCap(pvp, baseStats, built.iv, cap, pvp.maxLevel + 1);
                  if (bbFit.level <= pvp.maxLevel) return null;
                  const isBb = built.level > pvp.maxLevel;
                  return (
                    <button
                      type="button"
                      aria-pressed={isBb}
                      onClick={() => {
                        const target = isBb ? bestUnderCap(pvp, baseStats, built.iv, cap, pvp.maxLevel).level : bbFit.level;
                        s.set({ lv: String(target) });
                      }}
                      title={`${t.battle_best_buddy} (${lang === 'fr' ? 'N.' : 'Lv.'}${bbFit.level})`}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ring-1 transition ${
                        isBb ? 'bg-shiny-soft text-shiny-ink ring-shiny/60' : 'bg-card text-ink-3 ring-line hover:text-ink'
                      }`}
                    >
                      🏅 BB
                    </button>
                  );
                })()}
              </div>
              {/* Safe-swap fast-move energy advantage presets */}
              <div>
                <div className="flex items-center justify-between text-ink-3">
                  <span>{t.battle_start_energy}</span>
                  <span className="tnum font-bold text-ink">{built.startEnergy} / 100</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {[0, 1, 2, 3].map((fn) => {
                    const targetE = Math.min(100, fn * built.fighter.fast.energyGain);
                    return (
                      <button
                        key={fn}
                        type="button"
                        onClick={() => s.set({ en: targetE > 0 ? String(targetE) : null })}
                        className={`tnum rounded px-1.5 py-0.5 text-[10px] font-bold ring-1 ${
                          built.startEnergy === targetE ? 'bg-ink text-card ring-ink' : 'bg-card text-ink-2 ring-line'
                        }`}
                      >
                        {fn === 0 ? '0' : `+${fn}×`}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={built.startEnergy}
                  onChange={(e) => {
                    const vNum = Number(e.target.value);
                    s.set({ en: vNum > 0 ? String(vNum) : null });
                  }}
                  className="mt-1 h-5 w-full accent-go"
                />
              </div>
              {/* Start HP % */}
              <div>
                <div className="flex items-center justify-between text-ink-3">
                  <span>{t.battle_start_hp}</span>
                  <span className="tnum font-bold text-ink">{built.startHpPct} %</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={built.startHpPct}
                  onChange={(e) => {
                    const vNum = Number(e.target.value);
                    s.set({ hp: vNum < 100 ? String(vNum) : null });
                  }}
                  className="h-5 w-full accent-go"
                />
              </div>
              {/* Starting ATK / DEF stage */}
              <div className="grid grid-cols-2 gap-1">
                {(['atk', 'def'] as const).map((stKey, si) => (
                  <label key={stKey} className="block">
                    <span className="block text-[9px] text-ink-3">
                      {lang === 'fr' ? (stKey === 'atk' ? 'Cran ATK' : 'Cran DEF') : (stKey === 'atk' ? 'ATK Stage' : 'DEF Stage')}
                    </span>
                    <select
                      value={built.startBuffs[si]}
                      onChange={(e) => {
                        const next: [number, number] = [...built.startBuffs];
                        next[si] = Number(e.target.value);
                        s.set({ bf: next[0] === 0 && next[1] === 0 ? null : `${next[0]},${next[1]}` });
                      }}
                      className="tnum w-full rounded border border-field bg-card px-1 py-0.5 text-ink"
                    >
                      {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((vStage) => (
                        <option key={vStage} value={vStage}>
                          {vStage > 0 ? `+${vStage}` : vStage}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          </details>

          <p className="tnum text-[11px] text-ink-3">
            {t.battle_stats(Math.round(built.fighter.atk), Math.round(built.fighter.def), built.fighter.hp)}
          </p>
        </div>
      )}
    </section>
  );
}

function ratingTone(val: number): string {
  if (val >= 600) return 'bg-go text-white';
  if (val > 500) return 'bg-go-soft text-go-ink';
  if (val <= 400) return 'bg-berry text-white';
  if (val < 500) return 'bg-berry/15 text-berry';
  return 'bg-paper-2 text-ink-2';
}

/** Instant 3-scenario bait readout (works / called / straight) replacing PvPoke's binary bait trap. */
function BaitCheckCard({ check }: { check: BaitScenarios }) {
  const t = useT();
  const cols = [
    { label: t.battle_bait_works, val: check.baitWorks },
    { label: t.battle_bait_called, val: check.baitCalled },
    { label: t.battle_bait_straight, val: check.straight },
  ];
  return (
    <section className="card p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="text-sm font-bold">🎭 {t.battle_bait_check_title}</h2>
        {check.baitDependent && (
          <span className="rounded-full bg-shiny-soft px-2 py-0.5 text-[10px] font-extrabold text-shiny-ink">
            ⚠️ {t.battle_bait_dependent}
          </span>
        )}
      </div>
      <div className="tnum mt-2 grid grid-cols-3 gap-1.5 text-center">
        {cols.map((c) => (
          <div key={c.label} className={`rounded-xl px-2 py-2 ${ratingTone(c.val)}`}>
            <div className="text-[10px] font-semibold opacity-90">{c.label}</div>
            <div className="mt-0.5 text-base font-extrabold">{c.val}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Exact Minimax / 2×2 imperfect-information Nash equilibrium 1v1 solver card (uses CSS grid, never <table>). */
function NashSolverCard({
  nash,
  names,
  moveLabel,
  onRun,
}: {
  nash: NashResult | null;
  names: [string, string];
  moveLabel: (side: 0 | 1, id: string) => string;
  onRun: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const spot = nash?.keyBluff ?? null;

  return (
    <section className="card p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold">🧠 {t.battle_nash_title}</h2>
        <button
          type="button"
          onClick={onRun}
          className="rounded-lg bg-ink px-2.5 py-1 text-[11px] font-bold text-card transition hover:brightness-110 active:scale-95"
        >
          {nash ? t.battle_nash_rerun : t.battle_nash_run}
        </button>
      </div>

      {!nash ? (
        <p className="mt-1.5 text-[11px] text-ink-3">{t.battle_nash_hint}</p>
      ) : (
        <div className="mt-2 space-y-2">
          <div className="tnum flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-paper-2/70 px-2.5 py-1.5">
            <span>
              {t.battle_nash_value} :{' '}
              <strong className={nash.rating[0] > 500 ? 'text-go-ink' : nash.rating[0] < 500 ? 'text-berry' : 'text-ink'}>
                {nash.rating[0]}
              </strong>
              {nash.deltaVsHeuristic !== 0 && (
                <span className={`ml-1.5 text-[11px] font-bold ${nash.deltaVsHeuristic > 0 ? 'text-go-ink' : 'text-berry'}`}>
                  ({nash.deltaVsHeuristic > 0 ? `+${nash.deltaVsHeuristic}` : nash.deltaVsHeuristic} vs IA)
                </span>
              )}
            </span>
            <span className="text-[10px] text-ink-3">
              {nash.nodesExplored} {lang === 'fr' ? 'nœuds' : 'nodes'} · {Math.max(1, Math.round(nash.elapsedMs))} ms
            </span>
          </div>

          {spot ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <span className="font-semibold text-ink">
                  {(spot.turn / 2).toFixed(1)} s · {names[spot.attacker]}
                </span>
                <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-bold text-info-ink">
                  {spot.pure ? t.battle_nash_pure : t.battle_nash_mixed}
                </span>
              </div>
              <div className="tnum space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-go-ink">
                    {moveLabel(spot.attacker, spot.cheapMoveId)} {spot.baitPct}%
                  </span>
                  <span className="truncate font-semibold text-sky">
                    {moveLabel(spot.attacker, spot.nukeMoveId)} {spot.nukePct}%
                  </span>
                </div>
                <div className="flex h-2 overflow-hidden rounded-full bg-paper-2">
                  <div className="bg-go transition-all" style={{ width: `${spot.baitPct}%` }} />
                  <div className="bg-sky transition-all" style={{ width: `${spot.nukePct}%` }} />
                </div>
                <p className="text-[10px] text-ink-3">
                  🛡️ {names[spot.attacker === 0 ? 1 : 0]} : <strong>{spot.shieldPct}%</strong> {lang === 'fr' ? 'bouclier' : 'shield'} /{' '}
                  <strong>{100 - spot.shieldPct}%</strong> {lang === 'fr' ? 'encaisse' : 'no shield'}
                </p>
              </div>
              {/* 2×2 payoff matrix rendered as semantic CSS grid (keeps <table> count strictly at 1 on 1v1) */}
              <div className="tnum grid grid-cols-3 gap-1 text-center text-[10px]">
                <div className="p-1 text-left font-semibold text-ink-3">{names[0]}</div>
                <div className="rounded bg-paper-2 px-1 py-0.5 font-bold text-ink-2">🛡️ {lang === 'fr' ? 'Bouclier' : 'Shield'}</div>
                <div className="rounded bg-paper-2 px-1 py-0.5 font-bold text-ink-2">{lang === 'fr' ? 'Encaisse' : 'No shield'}</div>
                <div className="truncate rounded bg-paper-2/60 px-1 py-1 text-left font-semibold text-ink">
                  {moveLabel(spot.attacker, spot.cheapMoveId)}
                </div>
                <div className={`rounded py-1 font-extrabold ${ratingTone(Math.round(spot.matrix.cheapShield))}`}>
                  {Math.round(spot.matrix.cheapShield)}
                </div>
                <div className={`rounded py-1 font-extrabold ${ratingTone(Math.round(spot.matrix.cheapCall))}`}>
                  {Math.round(spot.matrix.cheapCall)}
                </div>
                <div className="truncate rounded bg-paper-2/60 px-1 py-1 text-left font-semibold text-ink">
                  {moveLabel(spot.attacker, spot.nukeMoveId)}
                </div>
                <div className={`rounded py-1 font-extrabold ${ratingTone(Math.round(spot.matrix.nukeShield))}`}>
                  {Math.round(spot.matrix.nukeShield)}
                </div>
                <div className={`rounded py-1 font-extrabold ${ratingTone(Math.round(spot.matrix.nukeCall))}`}>
                  {Math.round(spot.matrix.nukeCall)}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-ink-3">{t.battle_nash_no_bluff}</p>
          )}
        </div>
      )}
    </section>
  );
}

const UNDERCHARGE_STEPS = [1, 0.75, 0.5, 0.25] as const;

function ResultCard({
  r,
  names,
  shortNames,
  fighters,
  overrides,
  onAddOverride,
  onRemoveOverride,
  onClearOverrides,
  moveLabel,
  onJumpTurn,
}: {
  r: BattleResult;
  names: [string, string];
  shortNames: [string, string];
  fighters: [Fighter, Fighter];
  overrides: SandboxOverride[];
  onAddOverride: (ov: SandboxOverride) => void;
  onRemoveOverride: (index: number) => void;
  onClearOverrides: () => void;
  moveLabel: (side: 0 | 1, id: string) => string;
  onJumpTurn: (turn: number) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [sbTurn, setSbTurn] = useState(10);
  const [sbSide, setSbSide] = useState<0 | 1>(0);
  const [sbKind, setSbKind] = useState<'fast' | 'charged' | 'shield_on' | 'shield_off'>('charged');
  const [sbMove, setSbMove] = useState(fighters[0].charged[0]?.id ?? '');
  const [sbCharge, setSbCharge] = useState<number>(1);
  const verdict = r.winner === null ? t.battle_draw : t.battle_wins(names[r.winner]);

  const sideCharged = fighters[sbSide].charged;
  const activeSbMove = sideCharged.some((c) => c.id === sbMove) ? sbMove : (sideCharged[0]?.id ?? '');

  const commitSandbox = () => {
    const turn = Math.max(0, Math.min(480, Math.round(sbTurn)));
    if (sbKind === 'fast') onAddOverride({ turn, side: sbSide, action: 'fast' });
    else if (sbKind === 'shield_on') onAddOverride({ turn, side: sbSide, shield: true });
    else if (sbKind === 'shield_off') onAddOverride({ turn, side: sbSide, shield: false });
    else if (activeSbMove) {
      onAddOverride({
        turn,
        side: sbSide,
        action: 'charged',
        moveId: activeSbMove,
        ...(sbCharge < 1 ? { chargeMult: sbCharge } : {}),
      });
    }
  };

  const describeOv = (ov: SandboxOverride) => {
    const who = shortNames[ov.side];
    const sec = `${(ov.turn / 2).toFixed(1)}s`;
    if (ov.shield !== undefined && ov.action === undefined) {
      return `${sec} · ${who} · ${ov.shield ? '+🛡️' : '✕🛡️'}`;
    }
    if (ov.action === 'fast') return `${sec} · ${who} · ${t.battle_sb_fast}`;
    const mv = ov.moveId ? moveLabel(ov.side, ov.moveId) : t.battle_charged;
    const pct = ov.chargeMult && ov.chargeMult < 1 ? ` ${Math.round(ov.chargeMult * 100)}%` : '';
    return `${sec} · ${who} · ${mv}${pct}`;
  };

  return (
    <section className="card mt-3 p-3" aria-label={t.battle_result}>
      <h2 className={`text-center text-lg font-extrabold ${r.winner === 0 ? 'text-go-ink' : r.winner === 1 ? 'text-berry' : ''}`}>
        {verdict}
      </h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {([0, 1] as const).map((i) => (
          <div key={i}>
            <div className="flex items-baseline justify-between gap-1 text-xs">
              <span className="truncate font-semibold">{names[i]}</span>
              <span className="tnum shrink-0 text-ink-3">
                {r.hp[i]}/{r.hpMax[i]} {lang === 'fr' ? 'PV' : 'HP'}
              </span>
            </div>
            <div className="track mt-1 h-2 overflow-hidden rounded-full bg-paper-2">
              <div
                className={`h-full rounded-full ${r.hp[i] / r.hpMax[i] > 0.5 ? 'bg-go' : r.hp[i] / r.hpMax[i] > 0.2 ? 'bg-shiny' : 'bg-berry'}`}
                style={{ width: `${(100 * r.hp[i]) / r.hpMax[i]}%` }}
              />
            </div>
            <div className="tnum mt-1 flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-ink-2">
              <span>
                {t.battle_rating} <strong className={r.rating[i] > 500 ? 'text-go-ink' : r.rating[i] < 500 ? 'text-berry' : ''}>{r.rating[i]}</strong>
              </span>
              <span className="text-[11px] text-ink-3">
                ⚡ {r.energy[i]} E · 🛡️ {r.shieldsUsed[i]}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-2">{t.battle_timeline}</h3>
        <button
          type="button"
          aria-pressed={sandboxOpen}
          onClick={() => setSandboxOpen((v) => !v)}
          className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
            sandboxOpen || overrides.length > 0 ? 'bg-info-soft text-info-ink' : 'bg-paper-2 text-ink-2 hover:brightness-95'
          }`}
        >
          🧪 Sandbox{overrides.length > 0 ? ` (${overrides.length})` : ''}
        </button>
      </div>

      {overrides.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px]">
          {overrides.map((ov, i) => (
            <button
              key={`${ov.turn}-${ov.side}-${i}`}
              type="button"
              onClick={() => onRemoveOverride(i)}
              className="tnum rounded-full bg-info-soft px-2 py-0.5 font-bold text-info-ink hover:brightness-95"
              title={t.delete}
            >
              {describeOv(ov)} ✕
            </button>
          ))}
          <button
            type="button"
            onClick={onClearOverrides}
            className="rounded-full bg-paper-2 px-2 py-0.5 font-semibold text-ink-3 hover:text-ink"
          >
            {t.pvp_weight_reset}
          </button>
        </div>
      )}

      {sandboxOpen && (
        <div className="mt-2 space-y-2 rounded-xl border border-line bg-paper-2/60 p-2.5 text-[11px]">
          <p className="text-ink-3">{t.battle_sandbox_hint}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="tnum inline-flex items-center gap-1">
              <span className="text-ink-3">T</span>
              <input
                type="number"
                min={0}
                max={480}
                value={sbTurn}
                onChange={(e) => setSbTurn(Math.max(0, Math.min(480, Number(e.target.value) || 0)))}
                className="w-14 rounded border border-field bg-card px-1 py-0.5 text-center font-bold text-ink"
              />
              <span className="text-[10px] text-ink-3">({(sbTurn / 2).toFixed(1)}s)</span>
            </label>
            <select
              aria-label={lang === 'fr' ? 'Pokémon concerné' : 'Fighter'}
              value={sbSide}
              onChange={(e) => setSbSide(Number(e.target.value) as 0 | 1)}
              className="rounded border border-field bg-card px-1.5 py-0.5 font-semibold text-ink"
            >
              <option value={0}>{shortNames[0]}</option>
              <option value={1}>{shortNames[1]}</option>
            </select>
            <select
              aria-label={lang === 'fr' ? 'Action forcée' : 'Forced action'}
              value={sbKind}
              onChange={(e) => setSbKind(e.target.value as 'fast' | 'charged' | 'shield_on' | 'shield_off')}
              className="rounded border border-field bg-card px-1.5 py-0.5 font-semibold text-ink"
            >
              <option value="charged">⚡ {t.battle_charged}</option>
              <option value="fast">👊 {t.battle_sb_fast}</option>
              <option value="shield_on">🛡️ {lang === 'fr' ? 'Forcer bouclier' : 'Force shield'}</option>
              <option value="shield_off">✕🛡️ {lang === 'fr' ? 'Sans bouclier' : 'No shield'}</option>
            </select>
            {sbKind === 'charged' && sideCharged.length > 0 && (
              <>
                <select
                  aria-label={t.battle_charged}
                  value={activeSbMove}
                  onChange={(e) => setSbMove(e.target.value)}
                  className="rounded border border-field bg-card px-1.5 py-0.5 text-ink"
                >
                  {sideCharged.map((c) => (
                    <option key={c.id} value={c.id}>
                      {moveLabel(sbSide, c.id)}
                    </option>
                  ))}
                </select>
                <div className="inline-flex rounded bg-card p-0.5 ring-1 ring-line">
                  {UNDERCHARGE_STEPS.map((mult) => (
                    <button
                      key={mult}
                      type="button"
                      aria-pressed={sbCharge === mult}
                      onClick={() => setSbCharge(mult)}
                      className={`tnum rounded px-1 py-px text-[10px] font-bold ${
                        sbCharge === mult ? 'bg-ink text-card' : 'text-ink-3'
                      }`}
                    >
                      {Math.round(mult * 100)}%
                    </button>
                  ))}
                </div>
              </>
            )}
            <button
              type="button"
              onClick={commitSandbox}
              aria-label={lang === 'fr' ? 'Ajouter l’action forcée' : 'Add forced action'}
              title={lang === 'fr' ? 'Ajouter l’action forcée' : 'Add forced action'}
              className="ml-auto rounded-lg bg-ink px-2.5 py-1 text-[11px] font-bold text-card hover:brightness-110 active:scale-95"
            >
              +
            </button>
          </div>
        </div>
      )}

      <ol className="mt-1 space-y-0.5 text-sm">
        {r.events.map((e, k) => (
          <li key={k} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onJumpTurn(e.turn + 1)}
              className="flex min-w-0 flex-1 items-baseline gap-2 rounded-lg px-1.5 py-1 text-left transition hover:bg-paper-2"
            >
              <span className="tnum w-11 shrink-0 text-right text-xs text-ink-3">
                {(e.turn / 2).toLocaleString(lang, { minimumFractionDigits: 1 })} s
              </span>
              {e.kind === 'charged' ? (
                <span className="min-w-0 flex-1 text-xs sm:text-sm">
                  <span className={`font-semibold ${e.side === 0 ? 'text-go-ink' : 'text-berry'}`}>{names[e.side]}</span> ·{' '}
                  {moveLabel(e.side, e.move)}
                  {e.chargeMult !== undefined && e.chargeMult < 1 && (
                    <span className="tnum ml-1 rounded bg-paper-2 px-1 text-[10px] font-bold text-ink-2">
                      {Math.round(e.chargeMult * 100)}%
                    </span>
                  )}
                  {e.absorbed ? (
                    <span className="text-ink-3"> — {lang === 'fr' ? 'Déguisement' : 'Disguise'}</span>
                  ) : e.shielded ? (
                    <span className="text-ink-3"> — {t.battle_shielded}</span>
                  ) : (
                    <span className="tnum text-ink-3">
                      {' '}
                      — {e.damage} {t.battle_damage}
                      {e.effTag === 'super' ? ' ▲' : e.effTag === 'resisted' ? ' ▼' : ''}
                    </span>
                  )}
                  {e.cmp && <span className="ml-1.5 rounded bg-shiny-soft px-1 text-[10px] font-bold text-shiny-ink">CMP</span>}
                  {e.freeTurns ? (
                    <span className="tnum ml-1.5 rounded bg-paper-2 px-1 text-[10px] font-semibold text-ink-3">
                      +{e.freeTurns}t
                    </span>
                  ) : null}
                  {e.buffs?.map((b, bi) => {
                    const txt = [b.atk ? `A${b.atk > 0 ? `+${b.atk}` : b.atk}` : '', b.def ? `D${b.def > 0 ? `+${b.def}` : b.def}` : '']
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <span key={bi} className="tnum ml-1 rounded bg-info-soft px-1 text-[10px] font-bold text-info-ink">
                        {txt}
                      </span>
                    );
                  })}
                </span>
              ) : e.kind === 'form' ? (
                <span className="text-xs font-semibold text-sky">
                  ✨ {names[e.side]} — {formChangeText(e.from, e.to, lang, e.damage)}
                </span>
              ) : (
                <span className="text-xs font-semibold text-berry sm:text-sm">{t.battle_fainted(names[e.side])}</span>
              )}
            </button>
            {sandboxOpen && e.kind === 'charged' && (
              <div className="flex shrink-0 items-center gap-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => onAddOverride({ turn: e.turn, side: e.side === 0 ? 1 : 0, shield: !e.shielded })}
                  className="rounded bg-paper-2 px-1.5 py-0.5 font-bold hover:brightness-95"
                  title={e.shielded ? (lang === 'fr' ? 'Retirer bouclier' : 'Skip shield') : (lang === 'fr' ? 'Forcer bouclier' : 'Force shield')}
                >
                  {e.shielded ? '✕🛡️' : '+🛡️'}
                </button>
                <button
                  type="button"
                  onClick={() => onAddOverride({ turn: e.turn, side: e.side, action: 'fast' })}
                  className="tnum rounded bg-paper-2 px-1.5 py-0.5 font-bold hover:brightness-95"
                  title={lang === 'fr' ? 'Retarder (immédiate)' : 'Delay (fast move)'}
                >
                  +1t
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <p className="tnum mt-2 text-xs text-ink-3">
        {t.battle_summary(r.turns / 2, r.fastHits[0], r.fastHits[1])}
        {(r.freeTurnsGiven[0] > 0 || r.freeTurnsGiven[1] > 0) && (
          <> · {t.battle_free_turns(r.freeTurnsGiven[0], r.freeTurnsGiven[1])}</>
        )}
      </p>
    </section>
  );
}

/** While the strong bot plays the duel's games (a second or two, a few seconds on a phone). */
function BotThinking() {
  const t = useT();
  return (
    <section className="card mt-3 flex flex-col items-center gap-2 px-4 py-10 text-center" role="status" aria-live="polite">
      <Pokeball className="pokeball-wobble h-10 w-10" />
      <p className="text-sm font-bold">{t.battle_bot_thinking(BOT_DUEL_GAMES)}</p>
      <p className="max-w-sm text-xs text-ink-3">{t.battle_bot_thinking_hint}</p>
    </section>
  );
}

/** The strong bot's games of the duel: A's mean rating, who won how many, and one dot per game. */
function BotDuelVerdict({ duel, names, hiddenMoves }: { duel: BotDuelResult; names: [string, string]; hiddenMoves: boolean }) {
  const t = useT();
  const games = duel.ratings.length;
  return (
    <section className="card mt-3 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="mr-auto text-sm font-bold">{t.battle_bot_title}</h2>
        <span className="text-xs text-ink-3">{t.battle_bot_mean(games)}</span>
        <span className={`tnum rounded-md px-2.5 py-1 text-base font-extrabold ${ratingTone(duel.mean)}`}>{duel.mean}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
        <span className="flex flex-wrap gap-1" aria-hidden="true">
          {duel.ratings.map((r, i) => (
            <span key={i} title={t.battle_bot_game(i + 1, r)} className={`h-2.5 w-2.5 rounded-full ${r > 500 ? 'bg-go' : r < 500 ? 'bg-berry' : 'bg-ink-3'}`} />
          ))}
        </span>
        <span className="text-ink-2">{t.battle_bot_wins(names[0], duel.wins[0], names[1], duel.wins[1], duel.draws)}</span>
      </div>
      <p className="mt-2 text-xs text-ink-3">
        {t.battle_bot_shown(duel.sampleRating)} {t.battle_bot_hint} {hiddenMoves ? t.battle_hidden_moves_on : t.battle_hidden_moves_off}
      </p>
    </section>
  );
}

/** Interactive 3×3 shield matrix — click any cell to switch directly to that scenario. */
function Matrix({
  ratings,
  names,
  activeShields,
  onSelect,
}: {
  /** A's rating per scenario (rows: A's shields); null while the bot is still playing that scenario. */
  ratings: (number | null)[][];
  names: [string, string];
  activeShields: [number, number];
  onSelect: (sa: number, sb: number) => void;
}) {
  const t = useT();
  return (
    <section className="card mt-3 p-3">
      <h2 className="text-sm font-bold">{t.battle_matrix}</h2>
      <p className="mt-0.5 text-xs text-ink-3">{t.battle_matrix_hint(names[0], names[1])}</p>
      <table className="tnum mt-2 w-full table-fixed text-center text-sm">
        <thead>
          <tr>
            <th className="w-16 text-left text-[11px] font-normal text-ink-3">{t.battle_shields}</th>
            {[0, 1, 2].map((sb) => (
              <th key={sb} className="text-xs font-semibold text-ink-2">
                {sb}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ratings.map((row, sa) => (
            <tr key={sa}>
              <th className="text-left text-xs font-semibold text-ink-2">{sa}</th>
              {row.map((r, sb) => {
                const isActive = activeShields[0] === sa && activeShields[1] === sb;
                if (r === null) {
                  return (
                    <td key={sb} className="p-0.5">
                      <span className="block w-full animate-pulse rounded-md bg-paper-2 py-1.5 text-ink-3" aria-label={t.loading}>
                        …
                      </span>
                    </td>
                  );
                }
                return (
                  <td key={sb} className="p-0.5">
                    <button
                      type="button"
                      onClick={() => onSelect(sa, sb)}
                      aria-pressed={isActive}
                      className={`block w-full rounded-md py-1.5 font-bold transition hover:brightness-95 active:scale-95 ${ratingTone(r)} ${
                        isActive ? 'ring-2 ring-ink ring-offset-1 ring-offset-card' : ''
                      }`}
                    >
                      {r}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Semantic non-table card displaying CMP winner, exact Breakpoints/Bulkpoints & fast-move count cadence. */
function BreakpointsCard({
  bp,
  r,
  names,
  fighters,
  moveLabel,
}: {
  bp: ReturnType<typeof analyzeBreakpoints>;
  r: BattleResult;
  names: [string, string];
  fighters: [Fighter, Fighter];
  moveLabel: (side: 0 | 1, id: string) => string;
}) {
  const t = useT();
  const { lang } = useLang();
  return (
    <section className="card p-3 text-xs">
      <h2 className="text-sm font-bold">{t.battle_bp_title}</h2>
      {/* CMP bar */}
      <div className="mt-2 rounded-xl bg-paper-2/70 px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-ink-2">CMP ({t.battle_cmp_raw})</span>
          <span className={`font-extrabold ${bp.cmpWinner === 0 ? 'text-go-ink' : bp.cmpWinner === 1 ? 'text-berry' : 'text-ink'}`}>
            {bp.cmpWinner === null ? `🎲 ${t.battle_cmp_tie_short}` : names[bp.cmpWinner]}
          </span>
        </div>
        <p className="tnum mt-0.5 text-[11px] text-ink-3">
          {names[0]} {bp.cmpAtk[0].toLocaleString(lang, { maximumFractionDigits: 1 })} vs {names[1]}{' '}
          {bp.cmpAtk[1].toLocaleString(lang, { maximumFractionDigits: 1 })}
        </p>
      </div>

      {/* Fast move dmg, breakpoint (+1) & bulkpoint (-1) */}
      <dl className="tnum mt-2 grid grid-cols-2 gap-2">
        {([0, 1] as const).map((i) => (
          <div key={i} className="rounded-xl border border-line/70 p-2">
            <dt className="truncate font-bold text-ink">{names[i]}</dt>
            <dd className="mt-1 space-y-0.5 text-[11px] text-ink-2">
              <div>
                {t.move_fast} : <strong>{bp.fastDmg[i]}</strong> {t.battle_damage}
              </div>
              {bp.nextAtkBreakpoint[i] !== null && (
                <div className="text-ink-3">
                  +1 ATK : <strong>{bp.nextAtkBreakpoint[i]!.toFixed(1)}</strong>{' '}
                  <span className="text-[10px]">(+{Math.max(0, bp.atkDelta[i] ?? 0).toFixed(1)})</span>
                </div>
              )}
              {bp.nextDefBulkpoint[i] !== null && (
                <div className="text-ink-3">
                  −1 DEF : <strong>{bp.nextDefBulkpoint[i]!.toFixed(1)}</strong>{' '}
                  <span className="text-[10px]">(+{Math.max(0, bp.defDelta[i] ?? 0).toFixed(1)})</span>
                </div>
              )}
            </dd>
          </div>
        ))}
      </dl>

      {/* Move count cadences (e.g. 5-4-5) */}
      <div className="mt-2.5 space-y-1 border-t border-line pt-2">
        <p className="text-[11px] font-bold text-ink-2">{t.battle_move_counts}</p>
        {([0, 1] as const).map((i) => (
          <div key={i} className="tnum flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
            <span className="font-semibold text-ink">{names[i]} :</span>
            {fighters[i].charged.map((c) => (
              <span key={c.id} className="rounded bg-paper-2 px-1.5 py-px text-ink-2">
                {moveLabel(i, c.id)} <strong>{moveCounts(fighters[i].fast.energyGain, c.energy, 3).join('-')}</strong>
              </span>
            ))}
          </div>
        ))}
      </div>

      {/* Timing note */}
      <p className="tnum mt-2 text-[10px] text-ink-3">
        {t.battle_timing_summary(r.freeTurnsGiven[0], r.freeTurnsGiven[1])}
      </p>
    </section>
  );
}
