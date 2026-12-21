import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  analyzeIvDeepDive,
  bestUnderCap,
  buildFighter,
  defaultIvs,
  rankOf,
  rankTable,
  simulateMultiBattle,
  type Fighter,
  type IvDeepDiveResult,
  type IvSpreadTag,
  type IvThreshold,
  type PvpData,
  type PvpPokemon,
  type PvpokeSpecies,
  type WeightMode,
} from '@mydexpogo/shared';
import { normalize, type DatasetIndex } from '../lib/dataset.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { useMyPvp } from '../lib/myPvp.js';
import {
  LEAGUE_CP,
  buildMetaOpponents,
  buildMetaWeights,
  formOf,
  usePvpMeta,
  type BattleData,
  type League,
} from '../lib/pvpoke.js';
import { picture } from '../pages/PvpPage.js';
import { ShadowBadge } from './PvpTypeIcon.js';
import { Sprite } from './Sprite.js';
import { Chip, Empty, Spinner } from './ui.js';

interface BuiltBase {
  fighter: Fighter;
  species: PvpokeSpecies;
  form: PvpPokemon;
  shadow: boolean;
  data: BattleData;
}

/** Multi-Battle: simulate Fighter A against the league's Top 40 meta in one tap. */
export function MultiBattlePanel({
  league,
  cup,
  built,
  name,
  idx,
  pvp,
  onPickFighter,
}: {
  league: League;
  cup: string;
  built: BuiltBase | null;
  name: string;
  idx: DatasetIndex;
  pvp: PvpData;
  onPickFighter: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const metaQ = usePvpMeta(league, { cup });
  const [shields, setShields] = useState<[number, number]>([1, 1]);
  const [energyLeadFasts, setEnergyLeadFasts] = useState<0 | 1 | 2 | 3>(0);
  const [weightMode, setWeightMode] = useState<WeightMode>('equal');
  const [customWeights, setCustomWeights] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<'all' | 'win' | 'loss' | 'close'>('all');
  const [sort, setSort] = useState<'rank' | 'best' | 'worst'>('rank');
  const [q, setQ] = useState('');

  const { opponents, bySpecies } = useMemo(() => buildMetaOpponents(metaQ.data, pvp, shields[1]), [metaQ.data, pvp, shields[1]]);

  const weights = useMemo(
    () => buildMetaWeights(metaQ.data?.entries ?? [], weightMode, customWeights),
    [metaQ.data?.entries, weightMode, customWeights],
  );

  const sim = useMemo(() => {
    if (!built || !opponents.length) return null;
    const bonusE = Math.min(100, (built.fighter.startEnergy ?? 0) + energyLeadFasts * built.fighter.fast.energyGain);
    return simulateMultiBattle({ ...built.fighter, startEnergy: bonusE }, opponents, shields);
  }, [built, opponents, shields, energyLeadFasts]);

  const weightedStats = useMemo(() => {
    if (!sim) return null;
    let wSum = 0;
    let rSum = 0;
    let wWin = 0;
    let activeCount = 0;
    for (const r of sim.rows) {
      const w = weights.get(r.id) ?? 1;
      if (w <= 0) continue;
      activeCount++;
      wSum += w;
      rSum += r.rating * w;
      if (r.winner === 0) wWin += w;
    }
    return {
      activeCount,
      avgRating: wSum > 0 ? Math.round(rSum / wSum) : sim.avgRating,
      winPct: wSum > 0 ? Math.round((100 * wWin) / wSum) : 0,
    };
  }, [sim, weights]);

  const cycleMult = (id: string) =>
    setCustomWeights((prev) => {
      const cur = prev[id] ?? 1;
      const next = cur === 1 ? 2 : cur === 2 ? 3 : cur === 3 ? 0 : 1;
      const copy = { ...prev };
      if (next === 1) delete copy[id];
      else copy[id] = next;
      return copy;
    });

  const rows = useMemo(() => {
    if (!sim) return [];
    const nq = normalize(q);
    return sim.rows
      .filter((r) => {
        if (filter === 'win') return r.winner === 0;
        if (filter === 'loss') return r.winner === 1;
        if (filter === 'close') return r.rating >= 450 && r.rating <= 550;
        return true;
      })
      .filter((r) => {
        if (!nq) return true;
        const e = bySpecies.get(r.id);
        const f = e ? formOf(pvp, e) : undefined;
        return normalize(`${e?.name ?? r.id} ${f?.name.fr ?? ''} ${f?.name.en ?? ''}`).includes(nq);
      })
      .sort((a, b) =>
        sort === 'best' ? b.rating - a.rating : sort === 'worst' ? a.rating - b.rating : a.rank - b.rank,
      );
  }, [sim, filter, sort, q, bySpecies, pvp]);

  if (!built) {
    return (
      <section className="card mt-3 p-6 text-center">
        <p className="text-sm text-ink-2">{t.battle_multi_pick_hint}</p>
        <button type="button" onClick={onPickFighter} className="mt-3 rounded-xl bg-ink px-4 py-2 text-sm font-bold text-card">
          + {t.battle_pick}
        </button>
      </section>
    );
  }

  if (metaQ.isPending) return <Spinner />;
  if (!opponents.length || !sim) return <Empty>{t.pvp_unavailable}</Empty>;

  const total = sim.rows.length || 1;
  const winPct = Math.round((100 * sim.wins) / total);
  const drawPct = Math.round((100 * sim.draws) / total);
  const lossPct = Math.max(0, 100 - winPct - drawPct);
  const baseIv = built.fighter.iv ? `${built.fighter.iv.atk}-${built.fighter.iv.def}-${built.fighter.iv.sta}` : null;
  const baseMoves = [built.fighter.fast.id, ...built.fighter.charged.map((c) => c.id)].join(',');

  const hasSimOptions = energyLeadFasts > 0 || weightMode !== 'equal' || Object.keys(customWeights).length > 0;
  return (
    <section className="mt-3 space-y-3">
      {/* Controls & summary bar (Fighter A identity already shown in top switcher bar) */}
      <div className="card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="tnum mr-auto text-xs text-ink-2">
            {t.battle_multi_subtitle(weightedStats?.activeCount ?? sim.rows.length)} · {t.battle_avg_rating}{' '}
            <strong className={`text-sm ${(weightedStats?.avgRating ?? sim.avgRating) >= 500 ? 'text-go-ink' : 'text-berry'}`}>
              {weightedStats?.avgRating ?? sim.avgRating}
            </strong>
            {weightMode !== 'equal' || Object.keys(customWeights).length > 0 ? ` (${t.pvp_weight_short[weightMode]})` : ''}
          </p>
          <div className="flex flex-wrap gap-1" role="group" aria-label={t.battle_shields}>
            {([
              [0, 0],
              [1, 1],
              [2, 2],
              [1, 0],
              [0, 1],
            ] as const).map(([sa, sb]) => (
              <Chip
                key={`${sa}-${sb}`}
                active={shields[0] === sa && shields[1] === sb}
                onClick={() => setShields([sa, sb])}
                className="tnum min-h-8 px-2.5 text-xs"
              >
                🛡️ {sa}–{sb}
              </Chip>
            ))}
          </div>
        </div>

        {/* Progressive disclosure for Safe-swap energy lead & meta weights */}
        <details className="mt-2 rounded-xl bg-paper-2/50 px-2.5 py-1.5 text-xs" open={hasSimOptions}>
          <summary className="cursor-pointer font-semibold text-ink-2">
            {lang === 'fr' ? 'Options de simulation' : 'Simulation options'}
            {energyLeadFasts > 0 ? ` · +${energyLeadFasts} ${lang === 'fr' ? 'imm.' : 'fast'}` : ''}
            {weightMode !== 'equal' ? ` · ${t.pvp_weight_mode[weightMode]}` : ''}
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-0.5 text-[11px] font-semibold text-ink-3">⚡ {t.battle_energy_lead} :</span>
              {([0, 1, 2, 3] as const).map((n) => (
                <Chip
                  key={n}
                  active={energyLeadFasts === n}
                  onClick={() => setEnergyLeadFasts(n)}
                  className="tnum min-h-7 px-2 text-[11px]"
                >
                  {n === 0 ? '0' : `+${n} ${lang === 'fr' ? 'imm.' : 'fast'}`}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-0.5 text-[11px] font-semibold text-ink-3">{t.pvp_weight_label} :</span>
              {(['equal', 'usage', 'rank'] as const).map((wm) => (
                <Chip key={wm} active={weightMode === wm} onClick={() => setWeightMode(wm)} className="min-h-7 px-2 text-[11px]">
                  {t.pvp_weight_mode[wm]}
                </Chip>
              ))}
              {Object.keys(customWeights).length > 0 && (
                <button
                  type="button"
                  onClick={() => setCustomWeights({})}
                  aria-label={t.pvp_weight_reset}
                  title={t.pvp_weight_reset}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-sky hover:bg-paper-2"
                >
                  ↺
                </button>
              )}
            </div>
          </div>
        </details>

        {/* W / D / L stacked progress bar */}
        <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-paper-2">
          <div className="bg-go transition-all" style={{ width: `${winPct}%` }} />
          <div className="bg-shiny transition-all" style={{ width: `${drawPct}%` }} />
          <div className="bg-berry transition-all" style={{ width: `${lossPct}%` }} />
        </div>
        <div className="tnum mt-1.5 flex items-center justify-between text-xs font-bold">
          <span className="text-go-ink">{sim.wins} {t.battle_wins_short} ({winPct} %)</span>
          {sim.draws > 0 && <span className="text-ink-2">{sim.draws} {t.battle_draws_short}</span>}
          <span className="text-berry">{sim.losses} {t.battle_losses_short} ({lossPct} %)</span>
        </div>

        {/* Filters */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {(['all', 'win', 'loss', 'close'] as const).map((f) => (
            <Chip key={f} active={filter === f} onClick={() => setFilter(f)} className="min-h-7 px-2.5 text-xs">
              {f === 'all' ? t.filter_all : f === 'win' ? t.battle_filter_wins : f === 'loss' ? t.battle_filter_losses : t.battle_filter_close}
            </Chip>
          ))}
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as 'rank' | 'best' | 'worst')}
            aria-label={t.team_popular_sort}
            className="ml-auto min-h-8 rounded-full border border-field bg-card px-2.5 text-xs font-semibold text-ink"
          >
            <option value="rank">{t.battle_sort_meta}</option>
            <option value="best">{t.battle_sort_best}</option>
            <option value="worst">{t.battle_sort_worst}</option>
          </select>
        </div>
        <div className="relative mt-2">
          <input
            type="search"
            inputMode="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.team_popular_search}
            aria-label={t.team_popular_search}
            className="min-h-10 w-full rounded-xl border border-field bg-card px-3 pr-9 text-[16px] placeholder:text-ink-3 sm:text-sm"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              aria-label={t.search_clear}
              className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Matchup grid */}
      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => {
          const entry = bySpecies.get(r.id);
          const f = entry ? formOf(pvp, entry) : undefined;
          const v = f ? picture(idx, f, entry?.speciesId) : undefined;
          const oppName = f ? localized(f.name, lang).replace(/ \(.*\)$/, '') : entry?.name ?? r.id;
          const qs = new URLSearchParams({
            l: league,
            a: built.form.key,
            ...(built.shadow ? { ash: '1' } : {}),
            ...(baseIv ? { aiv: baseIv } : {}),
            am: baseMoves,
            as: String(shields[0]),
            b: f?.key ?? String(entry?.dex ?? ''),
            ...(entry?.shadow ? { bsh: '1' } : {}),
            ...(entry?.moveset.length ? { bm: entry.moveset.join(',') } : {}),
            bs: String(shields[1]),
          });
          const tone =
            r.rating >= 600
              ? 'bg-go-soft text-go-ink'
              : r.rating > 500
                ? 'bg-go-soft/60 text-go-ink'
                : r.rating <= 400
                  ? 'bg-berry/18 text-berry'
                  : r.rating < 500
                    ? 'bg-berry/10 text-berry'
                    : 'bg-paper-2 text-ink-2';
          const mult = customWeights[r.id] ?? 1;
          return (
            <li key={r.id} className={mult === 0 ? 'opacity-45' : ''}>
              <div className="card flex items-center gap-1.5 p-2">
                <Link
                  to={`/pvp/battle?${qs.toString()}`}
                  className="flex min-w-0 flex-1 items-center gap-2 transition hover:opacity-85"
                >
                  <span className="tnum w-6 shrink-0 text-center text-[11px] font-bold text-ink-3">#{r.rank}</span>
                  {v && <Sprite idx={idx} variant={v} size={40} />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-xs font-bold">{oppName}</span>
                      {entry?.shadow && <ShadowBadge compact label={t.tag_shadow} size={13} />}
                    </div>
                    <div className="tnum text-[10px] text-ink-3">
                      {r.winner === 0 ? `${r.hpLeft}/${r.hpMax} ${lang === 'fr' ? 'PV' : 'HP'} · ${r.energyLeft} E` : `${(r.turns / 2).toLocaleString(lang)} s`}
                      {entry?.usage ? ` · ${entry.usage}%` : ''}
                      {r.cmpWinner === 0 ? ' · CMP ✓' : r.cmpWinner === 1 ? ' · CMP ✕' : ' · CMP 🎲'}
                    </div>
                  </div>
                  <span className={`tnum shrink-0 rounded-lg px-2 py-1 text-xs font-extrabold ${tone}`}>{r.rating}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => cycleMult(r.id)}
                  title={t.pvp_weight_cycle_hint}
                  className={`tnum h-7 shrink-0 rounded-md px-1.5 text-[10px] font-extrabold ring-1 transition ${
                    mult === 0
                      ? 'bg-paper-2 text-ink-3 ring-line'
                      : mult > 1
                        ? 'bg-shiny-soft text-shiny-ink ring-shiny/50'
                        : 'bg-card text-ink-3 ring-line hover:text-ink'
                  }`}
                >
                  ×{mult}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface SpreadSlot {
  id: string;
  label: string;
  atk: number;
  def: number;
  sta: number;
  buddy?: boolean;
}

/** IV Matrix Comparer: compare up to 4 IV spreads of the same Pokémon side-by-side against the Top 36 meta! */
export function IvMatrixPanel({
  league,
  cup,
  built,
  name,
  idx,
  pvp,
  onPickFighter,
}: {
  league: League;
  cup: string;
  built: BuiltBase | null;
  name: string;
  idx: DatasetIndex;
  pvp: PvpData;
  onPickFighter: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const mine = useMyPvp();
  const metaQ = usePvpMeta(league, { cup });
  const [shields, setShields] = useState<[number, number]>([1, 1]);
  const [flipsOnly, setFlipsOnly] = useState(false);
  const [customSpreads, setCustomSpreads] = useState<SpreadSlot[]>([]);
  const [draft, setDraft] = useState({ a: 0, d: 15, s: 15, buddy: false });
  const [ddBuddy, setDdBuddy] = useState(false);
  const [deepDive, setDeepDive] = useState<IvDeepDiveResult | null>(null);

  const [ddOpen, setDdOpen] = useState(false);

  const cap = LEAGUE_CP[league] >= 10000 ? Infinity : LEAGUE_CP[league];

  // Reset Deep Dive only when changing Pokémon, league, cup, or moveset; changing shields or Best Buddy re-runs it live!
  const fighterSig = `${league}|${cup}|${built?.species.speciesId ?? ''}|${built?.fighter.fast.id ?? ''}|${built?.fighter.charged.map((c) => c.id).join(',') ?? ''}`;
  useEffect(() => {
    setDdOpen(false);
    setDeepDive(null);
  }, [fighterSig]);

  const spreads = useMemo<SpreadSlot[]>(() => {
    if (!built) return [];
    const base = { atk: built.species.baseStats.atk, def: built.species.baseStats.def, sta: built.species.baseStats.hp };
    const [, da, dd, ds] = defaultIvs(built.species, LEAGUE_CP[league], pvp.cpm);
    const r1 = rankTable(pvp, base, cap, pvp.maxLevel)[0]!;
    const list: SpreadSlot[] = [
      { id: 'def', label: t.battle_iv_default, atk: da, def: dd, sta: ds },
      { id: 'r1', label: t.pvp_rank1_preset, atk: r1.ivs.atk, def: r1.ivs.def, sta: r1.ivs.sta },
    ];
    // Include current fighter IVs if distinct.
    const cur = built.fighter.iv;
    if (cur && !list.some((x) => x.atk === cur.atk && x.def === cur.def && x.sta === cur.sta)) {
      list.push({ id: 'cur', label: `${cur.atk}/${cur.def}/${cur.sta}`, atk: cur.atk, def: cur.def, sta: cur.sta });
    }
    // Include player's own saved copies of this Pokémon (up to 4 total auto slots).
    for (const m of mine.data ?? []) {
      if (m.formKey !== built.form.key) continue;
      if (list.some((x) => x.atk === m.atk && x.def === m.def && x.sta === m.sta)) continue;
      if (list.length >= 4) break;
      list.push({ id: `mine-${m.id}`, label: `★ ${m.atk}/${m.def}/${m.sta}`, atk: m.atk, def: m.def, sta: m.sta });
    }
    for (const c of customSpreads) {
      if (!list.some((x) => x.atk === c.atk && x.def === c.def && x.sta === c.sta && !!x.buddy === !!c.buddy)) {
        list.push(c);
      }
    }
    return list.slice(0, 5);
  }, [built, league, pvp, cap, mine.data, customSpreads, t]);

  const { opponents, bySpecies } = useMemo(() => buildMetaOpponents(metaQ.data, pvp, shields[1]), [metaQ.data, pvp, shields[1]]);

  const computed = useMemo(() => {
    if (!built || !opponents.length || !spreads.length) return [];
    const byId = new Map(built.data.species.map((s) => [s.speciesId, s]));
    const moves = new Map(built.data.moves.map((m) => [m.moveId, m]));
    const base = { atk: built.species.baseStats.atk, def: built.species.baseStats.def, sta: built.species.baseStats.hp };
    return spreads.flatMap((sp) => {
      const maxLv = pvp.maxLevel + (sp.buddy ? 1 : 0);
      const fit = bestUnderCap(pvp, base, { atk: sp.atk, def: sp.def, sta: sp.sta }, cap, maxLv);
      const rk = rankOf(pvp, base, { atk: sp.atk, def: sp.def, sta: sp.sta }, cap, maxLv);
      const fighter = buildFighter({
        species: built.species,
        byId,
        moves,
        cpm: pvp.cpm,
        iv: { atk: sp.atk, def: sp.def, sta: sp.sta },
        level: fit.level,
        fast: built.fighter.fast.id,
        charged: built.fighter.charged.map((c) => c.id),
        shields: shields[0],
        bait: built.fighter.bait,
        strategy: 'optimal',
      });
      if (!fighter) return [];
      const sim = simulateMultiBattle(fighter, opponents, shields);
      return [{ sp, fit, rk, fighter, sim }];
    });
  }, [built, opponents, spreads, pvp, cap, shields]);

  const runDeepDive = () => {
    if (!built || !opponents.length) return;
    const byId = new Map(built.data.species.map((s) => [s.speciesId, s]));
    const moves = new Map(built.data.moves.map((m) => [m.moveId, m]));
    const [, da, dd, ds] = defaultIvs(built.species, LEAGUE_CP[league], pvp.cpm);
    const currentIv = built.fighter.iv ?? { atk: da, def: dd, sta: ds };
    const savedIvs = (mine.data ?? [])
      .filter((m) => m.formKey === built.form.key)
      .slice(0, 6)
      .map((m) => ({ atk: m.atk, def: m.def, sta: m.sta }));
    const res = analyzeIvDeepDive({
      species: built.species,
      byId,
      moves,
      pvp,
      cap,
      maxLevel: pvp.maxLevel + (ddBuddy ? 1 : 0),
      fast: built.fighter.fast.id,
      charged: built.fighter.charged.map((c) => c.id),
      opponents,
      shields,
      currentIv,
      savedIvs,
    });
    setDdOpen(true);
    setDeepDive(res);
  };

  // Keep Deep Dive synced when the user switches shields, Best Buddy, or current IV while Deep Dive is open.
  // Declared unconditionally before early returns to keep hook order stable (avoids React #310 on /pvp/battle).
  const ddRefreshSig = `${shields[0]}-${shields[1]}|${ddBuddy}|${built?.fighter.iv ? `${built.fighter.iv.atk}-${built.fighter.iv.def}-${built.fighter.iv.sta}` : ''}`;
  useEffect(() => {
    if (ddOpen) runDeepDive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ddRefreshSig]);

  if (!built) {
    return (
      <section className="card mt-3 p-6 text-center">
        <p className="text-sm text-ink-2">{t.battle_iv_pick_hint}</p>
        <button type="button" onClick={onPickFighter} className="mt-3 rounded-xl bg-ink px-4 py-2 text-sm font-bold text-card">
          + {t.battle_pick}
        </button>
      </section>
    );
  }

  if (metaQ.isPending) return <Spinner />;
  if (!computed.length) return <Empty>{t.pvp_unavailable}</Empty>;

  const baseline = computed[0]!;
  const oppIds = opponents.map((o, oi) => {
    const ratings = computed.map((c) => c.sim.rows[oi]!.rating);
    const hasFlip = ratings.some((r) => (r > 500) !== (ratings[0]! > 500));
    const maxDiff = Math.max(...ratings) - Math.min(...ratings);
    return { o, oi, ratings, hasFlip, maxDiff };
  });
  const shown = flipsOnly ? oppIds.filter((x) => x.hasFlip) : oppIds;

  const oppNameOf = (id: string) => {
    const e = bySpecies.get(id);
    const f = e ? formOf(pvp, e) : undefined;
    return f ? localized(f.name, lang).replace(/ \(.*\)$/, '') : e?.name ?? id;
  };

  const tagLabel = (tag?: IvSpreadTag) => {
    if (!tag) return '';
    if (tag === 'best_wr') return `🏆 ${t.battle_dd_tag_wr}`;
    if (tag === 'rank1') return `🥇 ${t.pvp_rank1_preset}`;
    if (tag === 'best_rating') return `⭐ ${t.battle_dd_tag_rating}`;
    if (tag === 'atk_cmp') return `⚔️ ${t.battle_dd_tag_atk}`;
    if (tag === 'tank_def') return `🛡️ ${t.battle_dd_tag_def}`;
    return '';
  };

  const renderThresholdList = (label: string, unit: string, list: IvThreshold[]) => {
    if (!list.length) return null;
    return (
      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-wide text-ink-3">{label}</p>
        <ul className="mt-1 space-y-1">
          {list.map((th) => (
            <li
              key={`${th.axis}-${th.opponentId}`}
              className="tnum flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-paper-2/70 px-2 py-1 text-[11px]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span aria-hidden="true">{th.currentHits ? '✅' : '❌'}</span>
                <strong className="text-ink">
                  ≥ {th.axis === 'hp' ? th.value : th.value.toFixed(1)} {unit}
                </strong>
                <span className="truncate text-ink-2">vs {oppNameOf(th.opponentId)}</span>
                {th.deltaText && <span className="rounded bg-card px-1 text-[10px] font-bold text-ink-3 ring-1 ring-line">{th.deltaText}</span>}
              </span>
              <span className="shrink-0 font-bold">
                {th.flips ? (
                  <span className="rounded bg-go-soft px-1.5 py-px text-[10px] text-go-ink">
                    {lang === 'fr' ? 'BASCULE' : 'FLIP'} {th.baseRating}→{th.targetRating}
                  </span>
                ) : (
                  <span className="text-[10px] text-go-ink">+{th.ratingGain}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  const winChar = lang === 'fr' ? 'V' : 'W';
  const lossChar = lang === 'fr' ? 'D' : 'L';
  const lvPrefix = lang === 'fr' ? 'N.' : 'Lv.';
  const cpLabel = lang === 'fr' ? 'PC' : 'CP';
  const hpLabel = lang === 'fr' ? 'PV' : 'HP';

  return (
    <section className="mt-3 space-y-3">
      {/* Shared Shields & Best Buddy toolbar governing both Deep Dive & IV Matrix */}
      <div className="card flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
        <span className="font-bold text-ink-2">{t.battle_shields} :</span>
        {([
          [0, 0],
          [1, 1],
          [2, 2],
        ] as const).map(([sa, sb]) => (
          <Chip
            key={`${sa}${sb}`}
            active={shields[0] === sa && shields[1] === sb}
            onClick={() => setShields([sa, sb])}
            className="tnum min-h-8 px-2.5 text-xs"
          >
            🛡️ {sa}–{sb}
          </Chip>
        ))}
        <label className="ml-auto inline-flex items-center gap-1.5 font-semibold text-ink-2">
          <input
            type="checkbox"
            checked={ddBuddy}
            onChange={(e) => {
              setDdBuddy(e.target.checked);
              setDraft((p) => ({ ...p, buddy: e.target.checked }));
            }}
            className="h-4 w-4 accent-go"
          />
          🏅 {t.battle_best_buddy}
        </label>
      </div>

      {/* Accessible IV Deep Dive card (verdict + real breakpoints/bulkpoints/CMP + top 5 builds) */}
      <div className="card p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-sm font-extrabold">🔬 {t.battle_dd_title}</h3>
          <button
            type="button"
            onClick={runDeepDive}
            className="min-h-8 rounded-lg bg-ink px-3 text-xs font-bold text-card transition hover:brightness-110 active:scale-95"
          >
            {deepDive ? t.battle_nash_rerun : t.battle_dd_run}
          </button>
        </div>

        {!deepDive ? (
          <p className="mt-1.5 text-[11px] text-ink-3">{t.battle_dd_hint}</p>
        ) : (
          <div className="mt-2.5 space-y-3">
            {/* Instant human verdict for player's current IV */}
            <div
              className={`rounded-xl px-3 py-2 ${
                deepDive.verdict.grade === 'great'
                  ? 'bg-go-soft text-go-ink'
                  : deepDive.verdict.grade === 'good'
                    ? 'bg-info-soft text-info-ink'
                    : deepDive.verdict.grade === 'ok'
                      ? 'bg-shiny-soft text-shiny-ink'
                      : 'bg-berry/15 text-berry'
              }`}
            >
              <div className="tnum flex flex-wrap items-baseline justify-between gap-2 font-extrabold">
                <span>
                  {t.battle_dd_verdict[deepDive.verdict.grade]} ·{' '}
                  {deepDive.current.iv.atk}/{deepDive.current.iv.def}/{deepDive.current.iv.sta} (#{deepDive.current.rank})
                </span>
                <span>
                  {deepDive.current.wins}/{deepDive.metaCount} {winChar} ({deepDive.current.avgRating}) ·{' '}
                  {deepDive.verdict.deltaWinsVsRank1 >= 0 ? `+${deepDive.verdict.deltaWinsVsRank1}` : deepDive.verdict.deltaWinsVsRank1} {winChar} vs #1
                </span>
              </div>
              {(deepDive.verdict.gainedVsRank1.length > 0 || deepDive.verdict.lostVsRank1.length > 0) && (
                <p className="mt-1 text-[11px] opacity-90">
                  {deepDive.verdict.gainedVsRank1.length > 0 && (
                    <span className="mr-2">+ {deepDive.verdict.gainedVsRank1.map(oppNameOf).join(', ')}</span>
                  )}
                  {deepDive.verdict.lostVsRank1.length > 0 && (
                    <span>− {deepDive.verdict.lostVsRank1.map(oppNameOf).join(', ')}</span>
                  )}
                </p>
              )}
            </div>

            {/* Key thresholds (ATK / DEF / HP) */}
            {deepDive.thresholds.atk.length || deepDive.thresholds.def.length || deepDive.thresholds.hp.length ? (
              <div className="grid gap-2.5 md:grid-cols-2">
                {renderThresholdList(`⚔️ ${t.battle_dd_atk}`, 'ATK', deepDive.thresholds.atk)}
                {renderThresholdList(`🛡️ ${t.battle_dd_def}`, 'DEF', deepDive.thresholds.def)}
                {renderThresholdList(`❤️ ${t.battle_dd_hp}`, lang === 'fr' ? 'PV' : 'HP', deepDive.thresholds.hp)}
              </div>
            ) : (
              <p className="text-[11px] text-ink-3">{t.battle_dd_no_thresholds}</p>
            )}

            {/* Recommended floor eligibility readout */}
            {(deepDive.recommendedFloor.minAtk !== null ||
              deepDive.recommendedFloor.minDef !== null ||
              deepDive.recommendedFloor.minHp !== null) && (
              <p className="tnum text-[11px] text-ink-2">
                🎯 <strong>{deepDive.eligibleCount}</strong> / {deepDive.totalSpreads} {t.battle_dd_eligible} (
                {[
                  deepDive.recommendedFloor.minAtk !== null ? `ATK ≥ ${deepDive.recommendedFloor.minAtk.toFixed(1)}` : '',
                  deepDive.recommendedFloor.minDef !== null ? `DEF ≥ ${deepDive.recommendedFloor.minDef.toFixed(1)}` : '',
                  deepDive.recommendedFloor.minHp !== null ? `${lang === 'fr' ? 'PV' : 'HP'} ≥ ${deepDive.recommendedFloor.minHp}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                )
              </p>
            )}

            {/* Top 5 standout builds (one-tap "+ Comparer") */}
            <div>
              <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-ink-3">
                {t.battle_dd_top_builds} ({deepDive.sampledCount} {lang === 'fr' ? 'profils simulés' : 'spreads tested'} · {Math.max(1, deepDive.elapsedMs)} ms)
              </p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-5">
                {deepDive.topSpreads.map((sp) => (
                  <div key={`${sp.iv.atk}-${sp.iv.def}-${sp.iv.sta}`} className="tnum flex flex-col justify-between rounded-xl border border-line bg-paper-2/40 p-2">
                    <div>
                      <div className="truncate text-[10px] font-extrabold text-sky">{tagLabel(sp.tag)}</div>
                      <div className="mt-0.5 font-extrabold text-ink">
                        {sp.iv.atk}/{sp.iv.def}/{sp.iv.sta}{' '}
                        <span className="text-[10px] font-semibold text-ink-3">#{sp.rank}</span>
                      </div>
                      <div className="text-[10px] text-ink-3">
                        {sp.cp} {cpLabel} · {lvPrefix}{sp.level}
                      </div>
                      <div className="mt-0.5 text-[10px] text-ink-2">
                        A {sp.cmpAtk.toFixed(1)} · D {sp.def.toFixed(1)} · {sp.hp}
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span className="font-extrabold text-go-ink">
                        {sp.wins}–{sp.losses} ({sp.avgRating})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomSpreads((prev) => [
                            ...prev.slice(-2),
                            {
                              id: `c-${sp.iv.atk}-${sp.iv.def}-${sp.iv.sta}-${ddBuddy ? 1 : 0}`,
                              label: `${sp.iv.atk}/${sp.iv.def}/${sp.iv.sta}${ddBuddy ? ' 🏅' : ''}`,
                              atk: sp.iv.atk,
                              def: sp.iv.def,
                              sta: sp.iv.sta,
                              buddy: ddBuddy,
                            },
                          ])
                        }
                        className="rounded bg-card px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-line hover:bg-paper-2"
                      >
                        + {t.team_add}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="card p-3">
        {/* Add custom IV spread + Flips filter */}
        <form
          className="flex flex-wrap items-center gap-1.5 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            setCustomSpreads((prev) => [
              ...prev.slice(-2),
              {
                id: `c-${Date.now()}`,
                label: `${draft.a}/${draft.d}/${draft.s}${draft.buddy ? ' ★' : ''}`,
                atk: draft.a,
                def: draft.d,
                sta: draft.s,
                buddy: draft.buddy,
              },
            ]);
          }}
        >
          <span className="font-semibold text-ink-2">{t.battle_iv_add} :</span>
          {(['a', 'd', 's'] as const).map((k) => (
            <input
              key={k}
              type="number"
              min={0}
              max={15}
              value={draft[k]}
              onChange={(e) => setDraft((prev) => ({ ...prev, [k]: Math.max(0, Math.min(15, Number(e.target.value) || 0)) }))}
              aria-label={k === 'a' ? t.stat_atk : k === 'd' ? t.stat_def : t.stat_sta}
              className="tnum h-8 w-12 rounded-lg border border-field bg-card px-1.5 text-center font-bold text-ink"
            />
          ))}
          <label className="inline-flex items-center gap-1 text-ink-2">
            <input
              type="checkbox"
              checked={draft.buddy}
              onChange={(e) => setDraft((p) => ({ ...p, buddy: e.target.checked }))}
              className="h-4 w-4 accent-go"
            />
            {lvPrefix}51
          </label>
          <button type="submit" className="min-h-8 rounded-lg bg-ink px-2.5 text-xs font-bold text-card">
            + {t.team_add}
          </button>
          <Chip active={flipsOnly} onClick={() => setFlipsOnly((v) => !v)} className="ml-auto min-h-8 px-2.5 text-xs">
            ⚡ {t.battle_iv_flips_only} ({oppIds.filter((x) => x.hasFlip).length})
          </Chip>
        </form>

        {/* Spread summary cards */}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {computed.map((c, ci) => {
            const gained = ci === 0 ? 0 : c.sim.rows.filter((r, i) => r.winner === 0 && baseline.sim.rows[i]!.winner !== 0).length;
            const lost = ci === 0 ? 0 : c.sim.rows.filter((r, i) => r.winner !== 0 && baseline.sim.rows[i]!.winner === 0).length;
            return (
              <div key={c.sp.id} className="rounded-xl border border-line bg-paper-2/50 p-2 text-xs">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-extrabold">{c.sp.label}</span>
                  {c.sp.id.startsWith('c-') && (
                    <button
                      type="button"
                      onClick={() => setCustomSpreads((p) => p.filter((x) => x.id !== c.sp.id))}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-berry"
                      aria-label={t.delete}
                    >
                      ✕
                    </button>
                  )}
                </div>
                <p className="tnum text-[10px] text-ink-3">
                  {c.sp.atk}/{c.sp.def}/{c.sp.sta} · #{c.rk.rank} · {c.fit.cp} {cpLabel} ({lvPrefix}{c.fit.level})
                </p>
                <p className="tnum mt-1 text-[10px] text-ink-2">
                  A {c.fighter.atk.toFixed(1)} · D {c.fighter.def.toFixed(1)} · {c.fighter.hp} {hpLabel}
                </p>
                <div className="tnum mt-1.5 flex items-baseline justify-between font-extrabold">
                  <span className="text-go-ink">
                    {c.sim.wins}–{c.sim.losses}
                    {c.sim.draws ? `–${c.sim.draws}` : ''}
                  </span>
                  <span className={c.sim.avgRating >= 500 ? 'text-go-ink' : 'text-berry'}>{c.sim.avgRating}</span>
                </div>
                {ci > 0 && (gained > 0 || lost > 0) && (
                  <p className="tnum mt-0.5 text-[10px] font-bold">
                    {gained > 0 && <span className="mr-1.5 text-go-ink">+{gained} {winChar}</span>}
                    {lost > 0 && <span className="text-berry">−{lost} {lossChar}</span>}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Responsive comparison grid (div grid so it stays clean & scrollable on 360px) */}
      <div className="card overflow-x-auto p-2">
        {shown.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-3">{t.battle_iv_no_flips}</p>
        ) : (
          <div className="min-w-[320px] space-y-1 text-xs">
            <div
              className="grid items-center gap-1 px-1.5 py-1 text-[10px] font-bold text-ink-3"
              style={{ gridTemplateColumns: `minmax(115px, 1.4fr) repeat(${computed.length}, minmax(52px, 1fr))` }}
            >
              <span>{t.battle_opponent}</span>
              {computed.map((c) => (
                <span key={c.sp.id} className="truncate text-center">
                  {c.sp.label}
                </span>
              ))}
            </div>
            {shown.map(({ o, ratings, hasFlip }) => {
              const e = bySpecies.get(o.id);
              const f = e ? formOf(pvp, e) : undefined;
              const v = f ? picture(idx, f, e?.speciesId) : undefined;
              const oppName = f ? localized(f.name, lang).replace(/ \(.*\)$/, '') : e?.name ?? o.id;
              return (
                <div
                  key={o.id}
                  className={`grid items-center gap-1 rounded-lg px-1.5 py-1 ${hasFlip ? 'bg-shiny-soft/45 ring-1 ring-shiny/40' : 'hover:bg-paper-2/60'}`}
                  style={{ gridTemplateColumns: `minmax(115px, 1.4fr) repeat(${computed.length}, minmax(52px, 1fr))` }}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {v && <Sprite idx={idx} variant={v} size={24} />}
                    <span className="truncate text-[11px] font-semibold">
                      #{o.rank} {oppName}
                    </span>
                  </div>
                  {ratings.map((val, ci) => {
                    const diff = val - ratings[0]!;
                    const flipped = ci > 0 && (val > 500) !== (ratings[0]! > 500);
                    return (
                      <div
                        key={ci}
                        className={`tnum rounded-md py-1 text-center text-[11px] font-bold ${
                          val > 500 ? 'bg-go-soft text-go-ink' : val < 500 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-2'
                        } ${flipped ? 'ring-2 ring-amber-400' : ''}`}
                        title={ci > 0 && diff !== 0 ? `${diff > 0 ? '+' : ''}${diff}` : undefined}
                      >
                        {val}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
