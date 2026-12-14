import { useEffect, useMemo, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import {
  buildFighter,
  defaultIvs,
  simulateTeam,
  type BuffMode,
  type Fighter,
  type PvpData,
  type PvpPokemon,
  type TeamBattleResult,
} from '@mydexpogo/shared';
import type { DatasetIndex } from '../lib/dataset.js';
import { useMe } from '../lib/auth.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { usePvpTeams } from '../lib/myPvp.js';
import {
  LEAGUE_CP,
  battleDataQuery,
  buildMetaOpponents,
  formOf,
  formatMegaSpeciesName,
  isMegaOrPrimalId,
  moveName,
  resolveSpeciesMoves,
  speciesFor,
  usePopularTeams,
  usePvpMeta,
  type BattleData,
  type League,
} from '../lib/pvpoke.js';
import { readSlots, writeSlots, type SlotSpec } from '../lib/pvpSlotsUrl.js';
import { useBotBattle } from '../lib/useBotBattle.js';
import { picture } from '../pages/PvpPage.js';
import { BattleArena, type ArenaFighterMeta } from './BattleArena.js';
import { BattleTimeline } from './BattleTimeline.js';
import { PickSheet, type PickedPokemon } from './PvpPickSheet.js';
import { PvpokeCsvSheet, SaveTeamSheet, SavedTeamBar, SlotEditorSheet, snapshotTeamSlots } from './PvpSlotEditorSheet.js';
import { ShadowIcon } from './PvpTypeIcon.js';
import { Sprite } from './Sprite.js';
import { useToast } from './toast.js';
import { Spinner } from './ui.js';

export type { SlotSpec };

/** Shared hook that resolves an array of PvP team slots into battle-ready `ArenaFighterMeta` fighters. */
export function useResolvedRoster(
  slots: (SlotSpec | null)[],
  league: League,
  pvp: PvpData | undefined,
  byKey: Map<string, PvpPokemon>,
  idx: DatasetIndex | undefined,
  lang: 'fr' | 'en',
  shadowLabel: string,
  shields = 2,
  /** The cup: in GBL's Mega Edition (`mega`) a slot may battle as its Mega form. */
  cup = 'all',
  megaLabel = 'Mega',
  /** Open Team Sheet (Show 6): standard opponent-facing build keeps sheet moves while still hiding custom IVs/level. */
  openMovesets = false,
) {
  const dexList = useMemo(() => {
    const out = new Set<number>();
    for (const s of slots) {
      const f = s ? byKey.get(s.key) : undefined;
      if (f) out.add(f.dex);
    }
    return [...out];
  }, [slots, byKey]);

  const queries = useQueries({ queries: dexList.map((dex) => battleDataQuery(dex)) });

  // A family whose data failed to load just leaves its slot empty instead of blocking the whole roster.
  const loading = queries.some((q) => q.isPending);
  const byDex = useMemo(() => {
    const m = new Map<number, BattleData>();
    dexList.forEach((dex, i) => {
      const d = queries[i]?.data;
      if (d) m.set(dex, d);
    });
    return m;
  }, [dexList, queries]);

  const resolved = useMemo(() => {
    if (!pvp || !idx) return slots.map(() => null);
    const recLeague: League = league;
    return slots.map((s): (ArenaFighterMeta & { form: PvpPokemon; data: BattleData }) | null => {
      if (!s) return null;
      const form = byKey.get(s.key);
      if (!form) return null;
      const data = byDex.get(form.dex);
      if (!data) return null;
      const mega = cup === 'mega' ? s.mega : undefined;
      const sp = speciesFor(data.species, form, !!s.shadow && !mega, mega);
      if (!sp) return null;
      const byId = new Map(data.species.map((x) => [x.speciesId, x]));
      const movesMap = new Map(data.moves.map((x) => [x.moveId, x]));
      const rec = data.recommended[sp.speciesId]?.[recLeague];
      const set = resolveSpeciesMoves(sp, s.moves, rec);
      const [fast, ...charged] = set;
      if (!fast || !charged.length) return null;
      const [dl, da, dd, ds] = defaultIvs(sp, LEAGUE_CP[league], pvp.cpm);
      const fighter = buildFighter({
        species: sp,
        byId,
        moves: movesMap,
        cpm: pvp.cpm,
        iv: s.iv ?? { atk: da, def: dd, sta: ds },
        level: s.level ?? dl,
        fast,
        charged,
        shields,
        bait: true,
        strategy: 'optimal',
      });
      if (!fighter) return null;
      const stdSet = openMovesets ? set : resolveSpeciesMoves(sp, undefined, rec);
      const standard =
        buildFighter({
          species: sp,
          byId,
          moves: movesMap,
          cpm: pvp.cpm,
          iv: { atk: da, def: dd, sta: ds },
          level: dl,
          fast: stdSet[0]!,
          charged: stdSet.slice(1),
          shields,
          bait: true,
          strategy: 'optimal',
        }) ?? fighter;
      const baseName = localized(form.name, lang);
      const shortBase = baseName.replace(/ \(.*\)$/, '');
      const isMega = !!sp.tags?.includes('mega');
      const shortName = isMega ? formatMegaSpeciesName(shortBase, sp.speciesId, lang, megaLabel) : shortBase;
      const fullName = isMega
        ? formatMegaSpeciesName(baseName, sp.speciesId, lang, megaLabel)
        : s.shadow
          ? lang === 'fr'
            ? `${baseName} ${shadowLabel.toLowerCase()}`
            : `${shadowLabel} ${baseName}`
          : baseName;
      return {
        fighter,
        standard,
        name: fullName,
        shortName,
        variant: picture(idx, form, sp.speciesId),
        shadow: !!s.shadow && !isMega,
        speciesId: sp.speciesId,
        form,
        data,
      };
    });
  }, [slots, league, pvp, byKey, idx, byDex, lang, shadowLabel, shields, cup, megaLabel, openMovesets]);

  return { resolved, loading };
}


/** Full 3v3 auto-battle & interactive play panel. */
export function BattleTeamArenaPanel({
  league,
  pvp,
  byKey,
  idx,
  buffMode,
  cup = 'all',
}: {
  league: League;
  pvp: PvpData;
  byKey: Map<string, PvpPokemon>;
  idx: DatasetIndex;
  buffMode: BuffMode;
  /** The cup the simulator is set to: random rosters and the meta come from it, not from the open league. */
  cup?: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const [teamA, setTeamA] = useState<(SlotSpec | null)[]>(() => readSlots(params, 'ta', 3));
  const [teamB, setTeamB] = useState<(SlotSpec | null)[]>(() => readSlots(params, 'tb', 3));
  const [shields, setShields] = useState<[number, number]>([2, 2]);
  const [picking, setPicking] = useState<{ side: 0 | 1; slot: number } | null>(null);
  const [editing, setEditing] = useState<{ side: 0 | 1; slot: number } | null>(null);
  const [csvSide, setCsvSide] = useState<0 | 1 | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [frameIdx, setFrameIdx] = useState(0);
  const toast = useToast();

  const popLeague: League = league;
  const popular = usePopularTeams(popLeague);
  const savedTeams = usePvpTeams();
  const metaQ = usePvpMeta(league, { cup });

  // When leaving Mega Edition, drop Mega forms and their Mega-only moves/IVs/levels from active slots.
  useEffect(() => {
    if (cup === 'mega') return;
    const strip = (arr: (SlotSpec | null)[]) =>
      arr.some((s) => s?.mega)
        ? arr.map((s) => (s?.mega ? { ...s, mega: undefined, moves: undefined, iv: undefined, level: undefined } : s))
        : arr;
    setTeamA(strip);
    setTeamB(strip);
  }, [cup]);

  // Sync URL params softly when slots change so 3v3 battles are shareable.
  useEffect(() => {
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        writeSlots(n, 'ta', teamA);
        writeSlots(n, 'tb', teamB);
        return n;
      },
      { replace: true },
    );
  }, [teamA, teamB, setParams]);

  const resA = useResolvedRoster(teamA, league, pvp, byKey, idx, lang, t.tag_shadow, shields[0], cup, t.tag_mega);
  const resB = useResolvedRoster(teamB, league, pvp, byKey, idx, lang, t.tag_shadow, shields[1], cup, t.tag_mega);

  const validA = useMemo(() => resA.resolved.filter((x): x is NonNullable<typeof x> => !!x), [resA.resolved]);
  const validB = useMemo(() => resB.resolved.filter((x): x is NonNullable<typeof x> => !!x), [resB.resolved]);

  // The battle is played by the strong bot (Rust MCTS in WebAssembly, in a worker) when both sides have three.
  const fightersA = useMemo(() => (validA.length ? validA.map((x) => x.fighter) : null), [validA]);
  const fightersB = useMemo(() => (validB.length ? validB.map((x) => x.fighter) : null), [validB]);
  // Hidden information: each side only knows the other's Pokémon once seen, and guesses the rest among the meta
  // (weighted by rank, like the field the 3v3 meta is computed on).
  const metaPool = useMemo(() => {
    const { opponents } = buildMetaOpponents(metaQ.data, pvp, 2);
    if (opponents.length < 3) return null;
    return { fighters: opponents.map((o) => o.fighter), weights: opponents.map((o) => 1 / Math.pow(o.rank + 7, 0.85)) };
  }, [metaQ.data, pvp]);
  const hidden = useMemo(
    () =>
      metaPool || validA.length || validB.length
        ? {
            pools: [metaPool?.fighters ?? [], metaPool?.fighters ?? []] as [Fighter[], Fighter[]],
            weights: [metaPool?.weights ?? [], metaPool?.weights ?? []] as [number[], number[]],
            assumed: [validB.map((x) => x.standard ?? x.fighter), validA.map((x) => x.standard ?? x.fighter)] as [Fighter[], Fighter[]],
          }
        : undefined,
    [metaPool, validA, validB],
  );
  const botBattle = useBotBattle(fightersA, fightersB, shields, buffMode, hidden);
  const result = botBattle.result;

  useEffect(() => {
    setFrameIdx(0);
  }, [result]);

  const fillRandom = (side: 0 | 1) => {
    const popList = cup === 'all' ? (popular.data?.teams ?? []) : [];
    if (popList.length) {
      const pick = popList[Math.floor(Math.random() * Math.min(18, popList.length))]!;
      const next = pick.members.slice(0, 3).map((m): SlotSpec | null => {
        const f = formOf(pvp, m);
        return f ? { key: f.key, shadow: m.shadow, moves: [m.fast, ...m.charged] } : null;
      });
      if (next.every(Boolean)) {
        (side === 0 ? setTeamA : setTeamB)(next);
        return;
      }
    }
    const entries = metaQ.data?.entries ?? [];
    if (entries.length >= 3) {
      const pool = [...entries].sort(() => Math.random() - 0.5);
      const chosen: SlotSpec[] = [];
      const seenDex = new Set<number>();
      for (const e of pool) {
        if (seenDex.has(e.dex)) continue;
        const f = formOf(pvp, e);
        if (!f) continue;
        seenDex.add(e.dex);
        // A Mega or Primal from the Mega Edition meta keeps its form (our forms only know the base one).
        const mega = isMegaOrPrimalId(e.speciesId) ? e.speciesId : undefined;
        chosen.push({ key: f.key, shadow: e.shadow && !mega, moves: e.moveset, ...(mega ? { mega } : {}) });
        if (chosen.length === 3) break;
      }
      if (chosen.length === 3) (side === 0 ? setTeamA : setTeamB)(chosen);
    }
  };

  const moveLabel = (side: 0 | 1, slot: number, id: string) => {
    const meta = (side === 0 ? validA : validB)[slot];
    const found = meta?.data.moves.find((m) => m.moveId === id);
    const fb = id.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    return moveName(pvp, { id, name: found?.name ?? fb }, lang);
  };

  const myLeagueTeams = (savedTeams.data ?? []).filter((x) => x.league === popLeague && x.members.length <= 3);
  const savedSnapshotA = useMemo(() => snapshotTeamSlots(teamA, resA.resolved, cup), [teamA, resA.resolved, cup]);
  const defaultTeamNameA = useMemo(
    () =>
      validA
        .slice(0, 3)
        .map((m) => m.shortName ?? m.name)
        .join(' · ')
        .slice(0, 60),
    [validA],
  );

  const renderTeamBox = (side: 0 | 1, slots: (SlotSpec | null)[], setSlots: (fn: (SlotSpec | null)[]) => void, label: string) => (
    <section className="card p-2.5">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <h2 className="mr-auto text-xs font-extrabold sm:text-sm">{label}</h2>
        {side === 0 && me.data && savedSnapshotA.length > 0 && (
          <button
            type="button"
            onClick={() => setSaveOpen(true)}
            className="rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-semibold hover:brightness-95"
            title={t.pvp_save_team}
          >
            💾 {t.save}
          </button>
        )}
        <button
          type="button"
          onClick={() => setCsvSide(side)}
          className="rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-semibold hover:brightness-95"
        >
          ⇄ CSV
        </button>
        <button
          type="button"
          onClick={() => fillRandom(side)}
          className="rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-semibold hover:brightness-95"
        >
          🎲 {t.battle_random_meta}
        </button>
        <div className="flex items-center gap-1 text-xs" role="group" aria-label={t.battle_shields}>
          <span className="text-ink-3" aria-hidden="true">🛡️</span>
          {[0, 1, 2].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={shields[side] === n}
              onClick={() => setShields((prev) => (side === 0 ? [n, prev[1]] : [prev[0], n]))}
              className={`h-8 w-8 rounded-full border text-xs font-bold transition active:scale-95 ${shields[side] === n ? 'border-ink bg-ink text-card' : 'border-line'}`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {slots.map((s, i) => {
          const form = s ? byKey.get(s.key) : undefined;
          const megaId = cup === 'mega' ? s?.mega : undefined;
          const v = form ? picture(idx, form, megaId) : undefined;
          const slotName = form
            ? megaId
              ? formatMegaSpeciesName(localized(form.name, lang).replace(/ \(.*\)$/, ''), megaId, lang, t.tag_mega)
              : localized(form.name, lang).replace(/ \(.*\)$/, '')
            : t.team_add;
          return (
            <div key={i} className="relative flex flex-col items-center rounded-xl border border-line/80 bg-paper-2/40 p-1.5">
              <span className="text-[9px] font-bold text-ink-3">{i === 0 ? 'LEAD' : `#${i + 1}`}</span>
              <button
                type="button"
                onClick={() => setPicking({ side, slot: i })}
                className="flex w-full flex-col items-center rounded-lg py-0.5 hover:bg-paper-2"
              >
                {v ? <Sprite idx={idx} variant={v} size={48} /> : <span className="flex h-12 items-center text-2xl text-ink-3">+</span>}
                <span className="w-full truncate text-center text-[11px] font-semibold">{slotName}</span>
              </button>
              {s && (
                <div className="mt-1 flex w-full flex-wrap items-center justify-center gap-1">
                  {!megaId && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...slots];
                        next[i] = { ...s, shadow: !s.shadow, mega: undefined };
                        setSlots(next);
                      }}
                      className={`inline-flex min-h-8 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-bold transition ${s.shadow ? 'bg-shadow-ink/15 text-shadow-ink' : 'bg-card/80 text-ink-3 hover:bg-paper-2'}`}
                      title={t.tag_shadow}
                      aria-label={t.tag_shadow}
                      aria-pressed={!!s.shadow}
                    >
                      <ShadowIcon size={13} className={s.shadow ? '' : 'opacity-40 grayscale'} />
                      <span className="hidden sm:inline">{s.shadow ? t.tag_shadow : t.normal}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditing({ side, slot: i })}
                    className={`inline-flex min-h-8 items-center justify-center rounded-lg px-2 text-[11px] font-bold transition hover:bg-paper-2 ${s.moves?.length || s.iv || s.mega ? 'bg-info-soft text-info-ink' : 'bg-card/80 text-ink-2'}`}
                    title={t.battle_slot_edit}
                    aria-label={t.battle_slot_edit}
                  >
                    {lang === 'fr' ? 'Éditer' : 'Edit'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <SavedTeamBar
        teams={myLeagueTeams}
        onPick={(loadedSlots) => {
          setSlots([0, 1, 2].map((i) => loadedSlots[i] ?? null));
          if (loadedSlots.some((s) => s.mega) && cup !== 'mega') {
            setParams(
              (prev) => {
                const n = new URLSearchParams(prev);
                n.set('cup', 'mega');
                return n;
              },
              { replace: true },
            );
          }
        }}
      />
    </section>
  );

  return (
    <div className="mt-3 space-y-3">
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {renderTeamBox(0, teamA, setTeamA, t.battle_team_a)}
        {renderTeamBox(1, teamB, setTeamB, t.battle_team_b)}
      </div>

      {(resA.loading || resB.loading) && <Spinner />}

      {(!validA.length || !validB.length) && !resA.loading && !resB.loading && (
        <div className="card p-5 text-center">
          <p className="text-sm text-ink-2">{t.battle_3v3_intro}</p>
          <button
            type="button"
            onClick={() => {
              fillRandom(0);
              fillRandom(1);
            }}
            className="mt-3 rounded-xl bg-ink px-4 py-2 text-xs font-bold text-card"
          >
            🎲 {t.battle_load_demo_3v3}
          </button>
        </div>
      )}

      {botBattle.loading && !result && <Spinner />}
      {result && validA.length > 0 && validB.length > 0 && (
        <>
          <BattleArena
            league={league}
            battleFormat="3v3"
            rosterA={validA}
            rosterB={validB}
            aiGuessPool={metaPool ?? undefined}
            frames={result.frames}
            winner={result.winner}
            rating={result.rating}
            frameIdx={frameIdx}
            onFrameChange={setFrameIdx}
            idx={idx}
            moveLabel={moveLabel}
            shields={shields}
            buffMode={buffMode}
          />
          <BattleTimeline
            frames={result.frames}
            frameIdx={frameIdx}
            onSeek={setFrameIdx}
            names={[
              validA[result.frames[frameIdx]?.active[0] ?? 0]?.shortName ?? t.battle_team_a,
              validB[result.frames[frameIdx]?.active[1] ?? 0]?.shortName ?? t.battle_team_b,
            ]}
            moveLabel={moveLabel}
          />
          <TeamResultSummary result={result} validA={validA} validB={validB} moveLabel={moveLabel} onJumpTurn={(trn) => {
            const found = result.frames.findIndex((f) => f.turn >= trn);
            if (found >= 0) setFrameIdx(found);
          }} />
        </>
      )}

      <PickSheet
        open={picking !== null}
        league={league}
        onClose={() => setPicking(null)}
        onPick={() => {}}
        onPickDetail={(picked: PickedPokemon) => {
          if (!picking) return;
          const setFn = picking.side === 0 ? setTeamA : setTeamB;
          const cur = picking.side === 0 ? teamA : teamB;
          const next = [...cur];
          next[picking.slot] = { key: picked.key, shadow: picked.shadow, iv: picked.iv, level: picked.level ?? undefined };
          setFn(next);
          setPicking(null);
        }}
        onClear={
          picking && (picking.side === 0 ? teamA : teamB)[picking.slot]
            ? () => {
                const setFn = picking.side === 0 ? setTeamA : setTeamB;
                const cur = picking.side === 0 ? teamA : teamB;
                const next = [...cur];
                next[picking.slot] = null;
                setFn(next);
                setPicking(null);
              }
            : undefined
        }
      />

      <SaveTeamSheet
        open={saveOpen}
        league={league}
        defaultName={defaultTeamNameA}
        slots={savedSnapshotA}
        onClose={() => setSaveOpen(false)}
      />

      <SlotEditorSheet
        open={editing !== null}
        slot={editing ? (editing.side === 0 ? teamA : teamB)[editing.slot] ?? null : null}
        form={editing ? byKey.get((editing.side === 0 ? teamA : teamB)[editing.slot]?.key ?? '') : undefined}
        league={league}
        cup={cup}
        pvp={pvp}
        onClose={() => setEditing(null)}
        onSave={(nextSlot) => {
          if (!editing) return;
          const setFn = editing.side === 0 ? setTeamA : setTeamB;
          const cur = editing.side === 0 ? teamA : teamB;
          const next = [...cur];
          next[editing.slot] = nextSlot;
          setFn(next);
        }}
      />

      <PvpokeCsvSheet
        open={csvSide !== null}
        maxSlots={3}
        currentResolved={csvSide === 1 ? validB : validA}
        pvp={pvp}
        onClose={() => setCsvSide(null)}
        onImport={(imported) => {
          if (csvSide === 1) setTeamB(imported);
          else setTeamA(imported);
          toast(t.battle_csv_loaded);
        }}
      />
    </div>
  );
}

export function TeamResultSummary({
  result,
  validA,
  validB,
  moveLabel,
  onJumpTurn,
}: {
  result: ReturnType<typeof simulateTeam>;
  validA: ArenaFighterMeta[];
  validB: ArenaFighterMeta[];
  moveLabel: (side: 0 | 1, slot: number, id: string) => string;
  onJumpTurn: (turn: number) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  return (
    <section className="card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={`text-base font-extrabold ${result.winner === 0 ? 'text-go-ink' : result.winner === 1 ? 'text-berry' : ''}`}>
          {result.winner === 0 ? t.battle_victory : result.winner === 1 ? t.battle_defeat : t.battle_draw}
        </h3>
        <span className="tnum text-xs text-ink-3">
          {t.battle_rating} <strong>{result.rating[0]}</strong> – <strong>{result.rating[1]}</strong> · {(result.turns / 2).toLocaleString(lang)} s ·{' '}
          {result.alive[0]} vs {result.alive[1]} {lang === 'fr' ? 'debout' : 'left'}
        </span>
      </div>
      <div className="tnum mt-2 grid grid-cols-2 gap-2 text-xs text-ink-2">
        <div className="rounded-lg bg-paper-2/60 px-2.5 py-1.5">
          <div className="font-bold text-ink">{t.battle_team_a}</div>
          <div>
            {result.hpPercent[0]} % PV · 🛡️ {result.shieldsLeft[0]} · ⇄ {result.switches[0]}
          </div>
        </div>
        <div className="rounded-lg bg-paper-2/60 px-2.5 py-1.5 text-right">
          <div className="font-bold text-ink">{t.battle_team_b}</div>
          <div>
            {result.hpPercent[1]} % PV · 🛡️ {result.shieldsLeft[1]} · ⇄ {result.switches[1]}
          </div>
        </div>
      </div>
      <details className="mt-2.5">
        <summary className="cursor-pointer text-xs font-semibold text-sky">
          {t.battle_timeline} ({result.events.length})
        </summary>
        <ol className="mt-1.5 max-h-60 space-y-1 overflow-y-auto text-xs">
          {result.events.map((e, k) => {
            const roster = e.side === 0 ? validA : validB;
            const who = roster[e.slot]?.shortName ?? roster[e.slot]?.name ?? '?';
            return (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => onJumpTurn(e.turn)}
                  className="flex w-full items-baseline gap-2 rounded-md px-1 py-0.5 text-left hover:bg-paper-2"
                >
                  <span className="tnum w-10 shrink-0 text-right text-[11px] text-ink-3">
                    {(e.turn / 2).toLocaleString(lang, { minimumFractionDigits: 1 })}s
                  </span>
                  {e.kind === 'charged' ? (
                    <span>
                      <strong className={e.side === 0 ? 'text-go-ink' : 'text-berry'}>{who}</strong> · {moveLabel(e.side, e.slot, e.move)}{' '}
                      <span className="text-ink-3">
                        — {e.shielded ? t.battle_shielded : `${e.damage} ${t.battle_damage}`}
                        {e.cmp ? ' · CMP' : ''}
                      </span>
                    </span>
                  ) : e.kind === 'switch' ? (
                    <span className="text-sky">
                      ⇄ <strong>{who}</strong> ({e.forced ? (lang === 'fr' ? 'après K.O.' : 'after KO') : (lang === 'fr' ? 'relève' : 'swap')})
                    </span>
                  ) : e.kind === 'form' ? (
                    <span className="text-ink-2">✨ {who}</span>
                  ) : (
                    <span className="font-bold text-berry">✕ {t.battle_fainted(who)}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </details>
    </section>
  );
}
