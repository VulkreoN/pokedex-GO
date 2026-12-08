import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { LEAGUES, LITTLE_CAP, PVP_META_3V3, TYPES, computeUnbiasedRankings, cpOf, cpmAt, gblSeasonFr, ivSearch, levelSteps, levelsForCp, powerUpCost, rankOf, rankTable, type Ivs, type PowerUpKind, type PvpData, type PvpPokemon, type RankInfo, type Variant } from '@mydexpogo/shared';
import { Sprite } from '../components/Sprite.js';
import { useEasterEgg } from '../components/EasterEggs.js';
import { HiddenCoin } from '../components/HiddenCoin.js';
import { BannerSlot } from '../components/BannerSlot.js';
import { cupName, cupsOf } from '../components/GameTools.js';
import { LeagueIcon } from '../components/PvpTops.js';
import { PvpGlossaryButton } from '../components/PvpGlossarySheet.js';
import { matchPvpPokemonBySlug } from '../components/PvpSlotEditorSheet.js';
import { PvpokeCard } from '../components/PvpokeCard.js';
import { LEAGUE_LIST, PVPOKE_URL, ROLES, buildMetaOpponents, formOf, leagueName, moveName, pvpokeCupUrl, pvpokeRanks, pvpokeUrl, resolveGblCup, useCommunityMeta, useCupRankings, usePvpDetails, usePvpMeta, usePvpRankings, type League, type PvpCupInfo, type PvpRole, type RankedDetail, type RankedPokemon, type SimLeague } from '../lib/pvpoke.js';
import { TypeBadge } from '../components/TypeBadge.js';
import { Badge, Button, Chip, CopyButton, Empty, Spinner, TopBar } from '../components/ui.js';
import { PageTourButton } from '../components/PageTour.js';
import { useToast } from '../components/toast.js';
import { savedGameLang } from '../lib/searchString.js';
import { useMe } from '../lib/auth.js';
import { eventStatus, useEvents } from '../lib/live.js';
import { useDeleteMyPvp, useMyPvp, useSaveMyPvp, type MyPvpPokemon } from '../lib/myPvp.js';
import { normalize, useDataset, type DatasetIndex } from '../lib/dataset.js';
import { errorMessage } from '../lib/errors.js';
import { localized, typeName, useLang, useT } from '../lib/i18n.js';
import { noteCaterpiePvp101010 } from '../lib/viridianQuest.js';
import { HiddenLeaf, useViridianPageFound } from '../components/ViridianNotebook.js';

/** IV floors by how the Pokémon was obtained: they shrink the pool a rank is computed against. */
const FLOORS = [0, 4, 5, 10, 12] as const;

export function usePvp() {
  const ds = useDataset();
  const pvp = ds.data?.ds.pvp;
  const byKey = useMemo(() => new Map((pvp?.pokemon ?? []).map((p) => [p.key, p])), [pvp]);
  return { ds, pvp, byKey };
}

export function picture(idx: DatasetIndex, p: PvpPokemon): Variant | undefined {
  return idx.variantByKey.get(p.key) ?? idx.coverOf.get(p.dex);
}

/** Great and Ultra League regulars, offered when PvPoke's rankings cannot be loaded. */
const POPULAR_DEX = [184, 308, 334, 379, 260, 227, 195, 362, 423, 340];
/** Last forms opened on this device, newest first. */
function recentPvp(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem('pvpRecent') ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function setRecentPvp(keys: string[]) {
  try {
    if (keys.length === 0) localStorage.removeItem('pvpRecent');
    else localStorage.setItem('pvpRecent', JSON.stringify(keys.slice(0, 8)));
  } catch {}
}
function rememberPvp(key: string) {
  setRecentPvp([key, ...recentPvp().filter((k) => k !== key)]);
}

export function PvpPage() {
  const { key } = useParams();
  return key ? <PvpDetail pkey={decodeURIComponent(key)} /> : <PvpSearch />;
}

function PvpSearch() {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const { ds, pvp, byKey } = usePvp();
  const [query, setQuery] = useState('');
  const [recentKeys, setRecentKeys] = useState<string[]>(recentPvp);
  const rankings = usePvpRankings();
  const mine = useMyPvp();
  const [league, setLeague] = useState<SimLeague>('great');
  const [activeCup, setActiveCup] = useState<{ slug: string; cp: number; label: string } | null>(null);
  const [season, setSeason] = useState<'current' | 'preview'>('current');
  const [rankMode, setRankMode] = useState<'pvpoke' | 'sim3v3' | 'unbiased' | 'usage' | 'community'>('pvpoke');
  const [spiceOnly, setSpiceOnly] = useState(false);
  const [rrShields, setRrShields] = useState<0 | 1 | 2>(1);
  const [roleFilter, setRoleFilter] = useState<'overall' | PvpRole>('overall');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [shadowFilter, setShadowFilter] = useState<'all' | 'shadow' | 'normal'>('all');
  const [inBoxOnly, setInBoxOnly] = useState(false);
  const [topLimit, setTopLimit] = useState(20);
  const cupQ = useCupRankings(activeCup ? activeCup.slug : null, activeCup ? activeCup.cp : 1500);
  const commQ = useCommunityMeta(league, rankMode === 'community');
  const rrMetaQ = usePvpMeta(league, {
    cup: activeCup ? activeCup.slug : 'all',
    limit: 32,
    enabled: rankMode === 'unbiased',
  });
  const unbiased = useMemo(() => {
    if (rankMode !== 'unbiased' || !rrMetaQ.data || !pvp) return [];
    const { opponents, bySpecies } = buildMetaOpponents(rrMetaQ.data, pvp, rrShields);
    if (!opponents.length) return [];
    return computeUnbiasedRankings(opponents, rrShields).flatMap((row) => {
      const e = bySpecies.get(row.id);
      const p = e ? formOf(pvp, e) : undefined;
      return e && p ? [{ row, entry: e, p }] : [];
    });
  }, [rankMode, rrMetaQ.data, pvp, rrShields]);
  const myKeys = useMemo(() => new Set((mine.data ?? []).map((m) => m.formKey)), [mine.data]);
  const preview = rankings.data?.preview;
  const activeSeason = !activeCup && league !== 'little' && season === 'preview' && preview ? 'preview' : 'current';
  const picks = useMemo(() => {
    if (!pvp) return { recent: [], popular: [], top: [], hasMore: false, maxRank: 0, totalFiltered: 0 };
    const recent = recentKeys.flatMap((k) => byKey.get(k) ?? []);
    const popular = POPULAR_DEX.flatMap((dex) => byKey.get(String(dex)) ?? pvp.pokemon.find((p) => p.dex === dex) ?? []).filter((p) => !recent.includes(p));
    const list = activeCup
      ? cupQ.data?.rankings
      : league === 'little'
        ? cupQ.data?.rankings
        : activeSeason === 'preview' && preview
          ? preview[league]
          : rankings.data?.[league];
    let allTop = (list ?? []).slice(0, 100).flatMap((r) => {
      const p = formOf(pvp, r);
      return p ? [{ p, r }] : [];
    });
    if (typeFilter) allTop = allTop.filter(({ p, r }) => (r.types ?? p.types).includes(typeFilter));
    if (shadowFilter === 'shadow') allTop = allTop.filter(({ r }) => r.shadow);
    else if (shadowFilter === 'normal') allTop = allTop.filter(({ r }) => !r.shadow);
    if (inBoxOnly) allTop = allTop.filter(({ p }) => myKeys.has(p.key));
    if (rankMode === 'usage') {
      allTop = [...allTop].sort((a, b) => (b.r.usage ?? 0) - (a.r.usage ?? 0) || a.r.rank - b.r.rank);
    } else if (roleFilter !== 'overall') {
      allTop = [...allTop].sort((a, b) => (b.r.scores?.[roleFilter] ?? -1) - (a.r.scores?.[roleFilter] ?? -1) || a.r.rank - b.r.rank);
    }
    const filtered = rankMode === 'usage' || roleFilter !== 'overall' || !!typeFilter || shadowFilter !== 'all' || inBoxOnly;
    const top = filtered ? allTop.slice(0, topLimit) : allTop.filter(({ r }) => r.rank <= topLimit);
    const maxRank = allTop[allTop.length - 1]?.r.rank ?? allTop.length;
    return { recent, popular, top, hasMore: allTop.length > top.length, maxRank, totalFiltered: allTop.length };
  }, [pvp, byKey, recentKeys, rankings.data, cupQ.data, activeCup, preview, activeSeason, league, topLimit, rankMode, roleFilter, typeFilter, shadowFilter, inBoxOnly, myKeys]);
  const clearRecent = () => {
    const prev = recentKeys;
    setRecentPvp([]);
    setRecentKeys([]);
    toast(t.pvp_recent_cleared, {
      action: {
        label: t.undo,
        onClick: () => {
          setRecentPvp(prev);
          setRecentKeys(prev);
        },
      },
    });
  };
  const tile = (p: PvpPokemon, r?: RankedPokemon) => {
    const v = ds.data && picture(ds.data, p);
    const delta = activeSeason === 'preview' ? r?.delta : undefined;
    return (
      <li key={r ? r.speciesId : p.key}>
        <Link to={`/pvp/${encodeURIComponent(p.key)}`} data-mon className="card relative flex flex-col items-center px-1 pb-2 pt-1 hover:brightness-[0.98]">
          {r && <span className="tnum absolute left-1.5 top-1 text-[11px] font-bold text-ink-3">#{r.rank}</span>}
          {delta !== undefined && (
            <span
              className={`tnum absolute right-1 top-1 rounded px-1 text-[11px] font-bold leading-3.5 ${
                delta === null ? 'bg-info-soft text-info-ink' : delta > 0 ? 'bg-go-soft text-go-ink' : delta < 0 ? 'bg-berry/15 text-berry' : 'text-ink-3'
              }`}
            >
              {delta === null ? t.pvp_preview_new : delta > 0 ? `▲${delta}` : delta < 0 ? `▼${Math.abs(delta)}` : '–'}
            </span>
          )}
          {v && ds.data && <Sprite idx={ds.data} variant={v} size={60} />}
          {(() => {
            // "Corayon (de Galar)": the form on a line of its own, small tiles cut long names.
            const [, base, form] = /^(.*?)(?: \((.*)\))?$/.exec(localized(p.name, lang))!;
            return (
              <>
                <span className="w-full truncate text-center text-[12px] font-semibold">{base}</span>
                {form && <span className="w-full truncate text-center text-[11px] leading-tight text-ink-3">{form}</span>}
              </>
            );
          })()}
          {r?.shadow && <span className="text-[11px] font-semibold leading-tight text-berry">{t.tag_shadow}</span>}
          {rankMode === 'usage' && r?.usage !== undefined && (
            <span className="tnum mt-0.5 rounded bg-info-soft px-1 text-[10px] font-bold text-info-ink">
              {r.usage.toLocaleString(lang, { maximumFractionDigits: 1 })} %
            </span>
          )}
        </Link>
      </li>
    );
  };
  const results = useMemo(() => {
    const q = normalize(query);
    if (!q || !pvp) return [];
    return pvp.pokemon.filter((p) => normalize(`${p.dex} ${p.name.en} ${p.name.fr ?? ''}`).includes(q)).slice(0, 60);
  }, [query, pvp]);
  return (
    <>
      <TopBar
        title={t.nav_pvp}
        actions={
          <div className="flex items-center gap-1.5">
            <PvpGlossaryButton />
            <PageTourButton page="pvp" />
          </div>
        }
      >
        <div className="mx-auto max-w-6xl px-3 pb-2 sm:px-5">
          <div className="relative">
            <input
              type="search"
              inputMode="search"
              // Ready to type on a computer; on a phone the keyboard would cover the page at once.
              autoFocus={matchMedia('(pointer: fine)').matches}
              placeholder={t.pvp_search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 w-full rounded-xl border px-3 pr-10 text-[16px] shadow-card placeholder:text-ink-3"
              aria-label={t.pvp_search}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t.search_clear}
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </TopBar>
      <main className="mx-auto max-w-6xl px-3 pb-24 pt-3 sm:px-5">
        <BannerSlot page="pvp" />
        {ds.isPending && <Spinner />}
        {ds.data && !pvp && <Empty>{t.pvp_unavailable}</Empty>}
        {pvp && !query && (
          <>
            <p className="mb-4 text-sm text-ink-2">{t.pvp_intro}</p>
            <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Link to="/pvp/battle" className="card flex items-center gap-3 p-3 hover:brightness-[0.98]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-berry/10 text-berry">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 6.5 21 18M5 14l4 4M7 17l-3 3M3 19l2 2M14.5 6.5 18 3h3v3l-3.5 3.5" /></svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{t.battle_open}</span>
                  <span className="block text-xs text-ink-3">{t.battle_open_hint}</span>
                </span>
              </Link>
              <Link to="/pvp/team" className="card flex items-center gap-3 p-3 hover:brightness-[0.98]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-go-soft text-go-ink">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{t.team_open}</span>
                  <span className="block text-xs text-ink-3">{t.team_intro}</span>
                </span>
              </Link>
              <Link to="/pvp/battle?mode=s6p3&l=great" className="card flex items-center gap-3 p-3 hover:brightness-[0.98]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-shiny-soft text-lg text-shiny-ink" aria-hidden="true">
                  🏆
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Show 6, Pick 3</span>
                  <span className="block text-xs text-ink-3">{t.pvp_s6_card_hint}</span>
                </span>
              </Link>
            </div>
            <GblScheduleCard
              cups={rankings.data?.cups}
              onSelectCup={(raw) => {
                const resolved = resolveGblCup(raw, rankings.data?.cups);
                if (!resolved) return;
                if (resolved.cup === 'all') {
                  setActiveCup(null);
                  setLeague(resolved.league);
                } else {
                  setLeague(resolved.league);
                  setActiveCup({ slug: resolved.cup, cp: resolved.cp, label: cupName(raw, lang) });
                }
                setTopLimit(20);
                document.getElementById('pvp-top-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
            {ds.data && <MyPokemon idx={ds.data} pvp={pvp} byKey={byKey} />}
            {picks.recent.length > 0 && (
              <section className="mb-5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold">{t.pvp_recent}</h2>
                  <button
                    type="button"
                    onClick={clearRecent}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-ink-3 transition hover:bg-paper-2 hover:text-berry focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
                    </svg>
                    {t.pvp_recent_clear}
                  </button>
                </div>
                <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8">{picks.recent.map((p) => tile(p))}</ul>
              </section>
            )}
            {(rankings.data?.great?.length || picks.top.length > 0 || activeCup || league === 'little') ? (
              <section id="pvp-top-section">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h2 className="mr-auto text-base font-bold">{t.pvp_top}</h2>
                  {preview && !activeCup && league !== 'little' && (
                    <div className="flex gap-1">
                      <Chip active={activeSeason === 'current'} onClick={() => setSeason('current')} className="min-h-8 px-2.5 text-xs">{t.pvp_season_current}</Chip>
                      <Chip active={activeSeason === 'preview'} onClick={() => setSeason('preview')} className="min-h-8 px-2.5 text-xs">✨ {t.pvp_season_preview}</Chip>
                    </div>
                  )}
                </div>
                {activeSeason === 'preview' && preview && (
                  <p className="mb-2 rounded-xl bg-info-soft px-3 py-1.5 text-xs font-medium text-info-ink">
                    {t.pvp_preview_banner(gblSeasonFr(preview.title, lang))}
                  </p>
                )}
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {LEAGUE_LIST.map((l) => (
                    <Chip
                      key={l}
                      active={!activeCup && league === l}
                      onClick={() => {
                        setActiveCup(null);
                        setLeague(l);
                        setTopLimit(20);
                      }}
                    >
                      <LeagueIcon league={l} size={16} />
                      {leagueName(t, l)}
                    </Chip>
                  ))}
                  {activeCup && (
                    <Chip active onClick={() => setActiveCup(null)} className="text-xs">
                      🏆 {activeCup.label} ✕
                    </Chip>
                  )}
                </div>

                {/* Weighting / Ranking mode (addresses PvPoke's circular weight bias!) */}
                <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                  {(['pvpoke', 'sim3v3', 'unbiased', 'usage', 'community'] as const).map((rm) => (
                    <Chip
                      key={rm}
                      active={rankMode === rm}
                      onClick={() => setRankMode(rm)}
                      className="min-h-7 px-2.5 text-[11px]"
                    >
                      {rm === 'pvpoke'
                        ? 'PvPoke'
                        : rm === 'sim3v3'
                          ? `🤖 ${t.pvp_rank_3v3}`
                          : rm === 'unbiased'
                            ? `⚖️ ${t.pvp_rank_unbiased}`
                            : rm === 'usage'
                              ? `📊 ${t.pvp_rank_usage}`
                              : `🔥 ${t.pvp_rank_mydex}`}
                    </Chip>
                  ))}
                  {rankMode === 'sim3v3' && (
                    <Chip
                      active={spiceOnly}
                      onClick={() => setSpiceOnly((v) => !v)}
                      className="ml-auto min-h-7 px-2.5 text-[11px]"
                    >
                      🌶️ {t.pvp_sim3v3_spice}
                    </Chip>
                  )}
                  {rankMode === 'unbiased' && (
                    <div className="ml-auto flex items-center gap-1">
                      {([0, 1, 2] as const).map((sh) => (
                        <Chip key={sh} active={rrShields === sh} onClick={() => setRrShields(sh)} className="tnum min-h-7 px-2 text-[11px]">
                          🛡️ {sh}–{sh}
                        </Chip>
                      ))}
                    </div>
                  )}
                </div>

                {rankMode === 'sim3v3' && (
                  <p className="mb-2 rounded-xl bg-paper-2/70 px-3 py-1.5 text-xs text-ink-2">
                    {t.pvp_sim3v3_hint(
                      PVP_META_3V3.gamesPerLeague.toLocaleString(lang),
                      PVP_META_3V3.poolSizes[league === 'little' ? 'great' : league],
                    )}
                  </p>
                )}

                {rankMode === 'unbiased' && (
                  <p className="mb-2 rounded-xl bg-paper-2/70 px-3 py-1.5 text-xs text-ink-2">
                    {t.pvp_unbiased_hint}
                  </p>
                )}

                {/* Role, Type, Shadow & In-box filters */}
                {rankMode !== 'sim3v3' && rankMode !== 'unbiased' && rankMode !== 'community' && (
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-xs">
                  <select
                    aria-label={t.pvpoke_roles}
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value as 'overall' | PvpRole)}
                    className="min-h-8 rounded-full border border-field bg-card px-2.5 text-xs font-semibold text-ink"
                  >
                    <option value="overall">{t.pvp_role_overall}</option>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t.pvpoke_role[r]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Type"
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="min-h-8 rounded-full border border-field bg-card px-2.5 text-xs font-semibold text-ink"
                  >
                    <option value="">{t.pvp_all_types}</option>
                    {TYPES.map((ty) => (
                      <option key={ty} value={ty}>
                        {typeName(ty, lang)}
                      </option>
                    ))}
                  </select>
                  <Chip
                    active={shadowFilter !== 'all'}
                    onClick={() => setShadowFilter((s) => (s === 'all' ? 'shadow' : s === 'shadow' ? 'normal' : 'all'))}
                    className="min-h-8 px-2.5 text-xs"
                  >
                    {shadowFilter === 'all' ? `${t.tag_shadow}: ${t.filter_all}` : shadowFilter === 'shadow' ? `🔥 ${t.tag_shadow}` : t.normal}
                  </Chip>
                  {myKeys.size > 0 && (
                    <Chip active={inBoxOnly} onClick={() => setInBoxOnly((v) => !v)} className="min-h-8 px-2.5 text-xs">
                      ★ {t.pvp_in_my_box}
                    </Chip>
                  )}
                  {(roleFilter !== 'overall' || typeFilter || shadowFilter !== 'all' || inBoxOnly) && (
                    <button
                      type="button"
                      onClick={() => {
                        setRoleFilter('overall');
                        setTypeFilter('');
                        setShadowFilter('all');
                        setInBoxOnly(false);
                      }}
                      className="px-1.5 text-xs font-semibold text-sky hover:underline"
                    >
                      ↺
                    </button>
                  )}
                </div>
                )}

                {rankMode === 'sim3v3' ? (
                  <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {PVP_META_3V3.leagues[league === 'little' ? 'great' : league]
                      .filter((s) => !spiceOnly || s.pvpokeRank > 60)
                      .map((s) => {
                      const p = matchPvpPokemonBySlug(pvp, s.id);
                      const v = p && ds.data && picture(ds.data, p);
                      const isSh = s.id.endsWith('_shadow');
                      const isSpice = s.pvpokeRank > 60;
                      const partners = s.partners
                        .map((pid) => {
                          const pp = matchPvpPokemonBySlug(pvp, pid);
                          return pp ? localized(pp.name, lang).replace(/ \(.*\)$/, '') : pid;
                        })
                        .join(', ');
                      return (
                        <li key={s.id}>
                          <Link to={p ? `/pvp/${encodeURIComponent(p.key)}` : '/pvp'} className="card flex items-center gap-2 p-2 hover:brightness-[0.98]">
                            <div className="tnum w-9 shrink-0 text-center">
                              <div className="text-sm font-black">#{s.rank}</div>
                              <div className={`text-[9px] font-bold ${s.delta > 0 ? 'text-go-ink' : s.delta < 0 ? 'text-berry' : 'text-ink-3'}`}>
                                {s.delta > 0 ? `▲${s.delta}` : s.delta < 0 ? `▼${Math.abs(s.delta)}` : '='}
                              </div>
                            </div>
                            {v && ds.data && <Sprite idx={ds.data} variant={v} size={40} />}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold">
                                {p ? localized(p.name, lang).replace(/ \(.*\)$/, '') : s.id}
                                {isSh ? ' 🔥' : ''}
                                {isSpice ? ' 🌶️' : ''}
                              </div>
                              <div className="tnum text-[10px] text-ink-3">
                                Lead {s.leadWr.toFixed(1)}% · Back {s.backWr.toFixed(1)}% · PvPoke #{s.pvpokeRank}
                              </div>
                              {partners && (
                                <div className="truncate text-[10px] text-sky">
                                  🤝 {partners}
                                </div>
                              )}
                            </div>
                            <span className={`tnum shrink-0 rounded px-1.5 py-0.5 text-xs font-extrabold ${s.wr >= 53 ? 'bg-go-soft text-go-ink' : s.wr <= 47 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-2'}`}>
                              {s.wr.toFixed(1)}%
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : rankMode === 'community' ? (
                  commQ.isPending ? (
                    <Spinner />
                  ) : !commQ.data || commQ.data.species.length === 0 ? (
                    <div className="rounded-xl bg-paper-2/60 p-5 text-center text-xs text-ink-2">
                      <p>{t.pvp_mydex_meta_empty}</p>
                      <Link to={`/pvp/battle?mode=logs&l=${league === 'little' ? 'great' : league}`} className="mt-2 inline-block font-bold text-sky hover:underline">
                        📓 {t.battle_log_add} ›
                      </Link>
                    </div>
                  ) : (
                    <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {commQ.data.species.slice(0, 30).map((s, i) => {
                        const p = matchPvpPokemonBySlug(pvp, s.speciesId);
                        const v = p && ds.data && picture(ds.data, p);
                        const isSh = s.speciesId.endsWith('_shadow');
                        return (
                          <li key={s.speciesId}>
                            <Link to={p ? `/pvp/${encodeURIComponent(p.key)}` : '/pvp'} className="card flex items-center gap-2.5 p-2 hover:brightness-[0.98]">
                              <span className="tnum w-7 shrink-0 text-center text-sm font-black">#{i + 1}</span>
                              {v && ds.data && <Sprite idx={ds.data} variant={v} size={40} />}
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-bold">
                                  {p ? localized(p.name, lang).replace(/ \(.*\)$/, '') : s.speciesId}
                                  {isSh ? ' 🔥' : ''}
                                </div>
                                <div className="tnum text-[10px] text-ink-3">
                                  {s.wins}–{s.losses}
                                  {s.draws ? `–${s.draws}` : ''} · {s.usagePct} %
                                </div>
                              </div>
                              <span className={`tnum rounded px-1.5 py-0.5 text-xs font-extrabold ${s.smoothedWinPct >= 52 ? 'bg-go-soft text-go-ink' : s.smoothedWinPct <= 48 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-2'}`}>
                                {s.smoothedWinPct} %
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : rankMode === 'unbiased' ? (
                  rrMetaQ.isPending ? (
                    <Spinner />
                  ) : unbiased.length === 0 ? (
                    <p className="rounded-xl bg-paper-2/60 py-6 text-center text-sm text-ink-3">{t.nothing_here}</p>
                  ) : (
                    <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {unbiased.map(({ row, entry, p }) => {
                        const v = ds.data && picture(ds.data, p);
                        const d = row.deltaVsPvpoke;
                        return (
                          <li key={row.id}>
                            <Link to={`/pvp/${encodeURIComponent(p.key)}`} className="card flex items-center gap-2.5 p-2 hover:brightness-[0.98]">
                              <span className="tnum w-7 shrink-0 text-center text-sm font-black text-ink">#{row.unbiasedRank}</span>
                              {v && ds.data && <Sprite idx={ds.data} variant={v} size={42} />}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1">
                                  <span className="truncate text-xs font-bold">{localized(p.name, lang).replace(/ \(.*\)$/, '')}</span>
                                  {entry.shadow && <span className="text-[10px] font-bold text-berry">🔥</span>}
                                </div>
                                <div className="tnum text-[10px] text-ink-3">
                                  {row.wins}–{row.losses}
                                  {row.draws ? `–${row.draws}` : ''} ({row.winRate} %) · {t.battle_avg_rating} <strong className="text-ink-2">{row.avgRating}</strong>
                                </div>
                              </div>
                              <div className="tnum shrink-0 text-right">
                                <span
                                  className={`block rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                    d > 0 ? 'bg-go-soft text-go-ink' : d < 0 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-3'
                                  }`}
                                  title={`PvPoke #${row.pvpokeRank}`}
                                >
                                  {d > 0 ? `▲ +${d}` : d < 0 ? `▼ ${d}` : '='}
                                </span>
                                <span className="text-[9px] text-ink-3">PvP #{row.pvpokeRank}</span>
                              </div>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : cupQ.isPending && (activeCup || league === 'little') ? (
                  <Spinner />
                ) : picks.top.length === 0 ? (
                  <p className="rounded-xl bg-paper-2/60 py-6 text-center text-sm text-ink-3">{t.nothing_here}</p>
                ) : (
                  <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8">{picks.top.map(({ p, r }) => tile(p, r))}</ul>
                )}
                {rankMode !== 'unbiased' && rankMode !== 'community' && picks.hasMore && (
                  <div className="mt-3 text-center">
                    <Button tone="quiet" className="min-h-9 px-4 text-xs" onClick={() => setTopLimit((n) => (n < 50 ? 50 : 100))}>
                      {t.pvp_show_more(Math.min(picks.maxRank, topLimit < 50 ? 50 : 100))}
                    </Button>
                  </div>
                )}
                {topLimit >= 100 && !picks.hasMore && (
                  <div className="mt-3 flex justify-end">
                    <HiddenLeaf spot="pvp_top100" />
                  </div>
                )}
                <p className="mt-2 text-xs text-ink-3">
                  {t.pvp_source}{' '}
                  <a
                    href={
                      activeCup
                        ? pvpokeCupUrl(activeCup.slug, activeCup.cp)
                        : activeSeason === 'preview' && preview
                          ? preview.url
                          : PVPOKE_URL
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-sky"
                  >
                    {activeCup ? `PvPoke · ${activeCup.label}` : activeSeason === 'preview' && preview ? `PvPoke · ${gblSeasonFr(preview.title, lang)}` : 'PvPoke'}
                  </a>
                </p>
              </section>
            ) : (
              <section>
                <h2 className="mb-2 text-base font-bold">{t.pvp_popular}</h2>
                <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8">{picks.popular.map((p) => tile(p))}</ul>
              </section>
            )}
          </>
        )}
        {pvp && query && results.length === 0 && <Empty>{t.nothing_here}</Empty>}
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ds.data &&
            results.map((p) => {
              const v = picture(ds.data, p);
              return (
                <li key={p.key}>
                  <Link to={`/pvp/${encodeURIComponent(p.key)}`} className="card flex items-center gap-3 p-2 hover:brightness-[0.98]">
                    {v && <Sprite idx={ds.data} variant={v} size={52} />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{localized(p.name, lang)}</div>
                      <div className="mt-1 flex gap-1">{p.types.map((ty) => <TypeBadge key={ty} type={ty} small />)}</div>
                    </div>
                    <div className="tnum shrink-0 text-right text-xs text-ink-3">#{p.dex}</div>
                  </Link>
                </li>
              );
            })}
        </ul>
        <div className="mt-4 flex justify-end">
          <HiddenCoin spot="pvp" />
        </div>
      </main>
    </>
  );
}

/** Current & upcoming GO Battle League cups surfaced directly inside the PvP tab — clickable to view rankings! */
function GblScheduleCard({ cups, onSelectCup }: { cups?: PvpCupInfo[]; onSelectCup?: (rawCup: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const events = useEvents();
  const [expanded, setExpanded] = useState(false);

  const weeks = useMemo(
    () =>
      (events.data ?? [])
        .filter((e) => e.eventType === 'go-battle-league' && eventStatus(e) !== 'past')
        .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')),
    [events.data],
  );
  if (!weeks.length) return null;

  const date = (iso: string | null) => {
    if (!iso) return '?';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '?' : d.toLocaleDateString(lang, { day: 'numeric', month: 'short' });
  };
  const current = weeks.find((w) => eventStatus(w) === 'current') ?? weeks[0]!;
  const upcoming = weeks.filter((w) => w.eventID !== current.eventID);
  const season = current.name.split(' | ')[1];

  return (
    <section className="card mb-5 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">🏆 {t.pvp_gbl_now}</span>
        {eventStatus(current) === 'current' && <Badge tone="grass">{t.league_now}</Badge>}
        <span className="tnum text-xs text-ink-3">{date(current.start)} → {date(current.end)}</span>
        {upcoming.length > 0 && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="ml-auto text-xs font-semibold text-sky hover:underline"
          >
            {expanded ? t.pvp_gbl_hide : `${t.pvp_gbl_schedule} (${upcoming.length})`} {expanded ? '▴' : '▾'}
          </button>
        )}
      </div>
      {season && <p className="mt-0.5 text-xs text-ink-3">{t.league_season(gblSeasonFr(season, lang))}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {cupsOf(current.name).map((c) => {
          const canOpen = !!onSelectCup && !!resolveGblCup(c, cups);
          return canOpen ? (
            <a
              key={c}
              href="#pvp-top-section"
              onClick={(e) => {
                e.preventDefault();
                onSelectCup!(c);
              }}
              className="rounded-full bg-go-soft px-2.5 py-1 text-xs font-semibold text-go-ink transition hover:brightness-95 active:scale-95"
              title={t.pvp_cup_open_hint}
            >
              {cupName(c, lang)} ›
            </a>
          ) : (
            <span key={c} className="rounded-full bg-go-soft px-2.5 py-1 text-xs font-semibold text-go-ink">
              {cupName(c, lang)}
            </span>
          );
        })}
      </div>
      {expanded && upcoming.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-line pt-2.5">
          {upcoming.map((w) => (
            <li key={w.eventID} className="rounded-xl bg-paper-2/50 p-2">
              <p className="tnum text-[11px] font-semibold text-ink-3">{date(w.start)} → {date(w.end)}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {cupsOf(w.name).map((c) =>
                  onSelectCup ? (
                    <a
                      key={c}
                      href="#pvp-top-section"
                      onClick={(e) => {
                        e.preventDefault();
                        onSelectCup(c);
                      }}
                      className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-ink-2 transition hover:bg-go-soft hover:text-go-ink"
                    >
                      {cupName(c, lang)} ›
                    </a>
                  ) : (
                    <span key={c} className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-ink-2">
                      {cupName(c, lang)}
                    </span>
                  ),
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** This form and everything it can evolve into: level carries over when evolving, so one set of IVs covers the line. */
function evolutionLine(start: PvpPokemon, byKey: Map<string, PvpPokemon>): PvpPokemon[] {
  const out: PvpPokemon[] = [];
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length) {
    const p = queue.shift()!;
    if (seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
    for (const k of p.evolutions ?? []) {
      const next = byKey.get(k);
      if (next) queue.push(next);
    }
  }
  return out;
}

const clampIv = (v: string | null) => Math.min(15, Math.max(0, Number(v ?? 0) || 0));

function PvpDetail({ pkey }: { pkey: string }) {
  const t = useT();
  const { lang } = useLang();
  const navigate = useNavigate();
  const { ds, pvp, byKey } = usePvp();
  const rankings = usePvpRankings();
  const [params, setParams] = useSearchParams();
  const [cpInput, setCpInput] = useState('');
  const [chosenEvo, setChosenEvo] = useState<string | null>(null);
  useEffect(() => {
    setChosenEvo(null);
  }, [pkey]);

  const me = byKey.get(pkey);
  const line = useMemo(() => (me ? evolutionLine(me, byKey) : []), [me, byKey]);
  const activeForm = line.find((x) => x.key === chosenEvo) ?? line[line.length - 1] ?? me;

  const hasIvParams = params.has('a') || params.has('d') || params.has('s');
  const defaultIv = useMemo<Ivs>(() => {
    if (!me) return { atk: 0, def: 15, sta: 15 };
    const target = line[line.length - 1] ?? me;
    const top = target.top?.great ?? target.top?.ultra ?? me.top?.great ?? me.top?.ultra;
    return top ? { atk: top[0], def: top[1], sta: top[2] } : { atk: 15, def: 15, sta: 15 };
  }, [me, line]);
  const iv: Ivs = hasIvParams
    ? { atk: clampIv(params.get('a')), def: clampIv(params.get('d')), sta: clampIv(params.get('s')) }
    : defaultIv;
  const level = params.get('l') ? Number(params.get('l')) : null;
  const floor = Number(params.get('f') ?? 0);
  const buddy = params.get('b') === '1';
  const rawKind = params.get('k');
  const costKind: PowerUpKind =
    rawKind === 'shadow' || rawKind === 'purified' || rawKind === 'lucky' || rawKind === 'luckyPurified' ? rawKind : 'normal';
  const set = (patch: Record<string, string | null>) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch)) (v === null ? next.delete(k) : next.set(k, v));
      return next;
    }, { replace: true });
  const setIv = (patch: Partial<Ivs>) =>
    set({
      a: String(patch.atk ?? iv.atk),
      d: String(patch.def ?? iv.def),
      s: String(patch.sta ?? iv.sta),
    });

  const findEgg = useEasterEgg();
  const bidoofHit = useRef('');
  const shedinjaHit = useRef(false);
  useEffect(() => {
    if (me) rememberPvp(me.key);
  }, [me]);
  // Secret medal "Un seul PV": opening Shedinja (#292) in the PvP IV ranker!
  useEffect(() => {
    if (me?.dex !== 292) {
      shedinjaHit.current = false;
      return;
    }
    if (shedinjaHit.current) return;
    shedinjaHit.current = true;
    void findEgg('shedinja_team');
  }, [me?.dex, findEgg]);
  // Secret medal "Le vrai Dieu": 0/0/0 (Nundo) or 15/15/15 (Hundo) on Bidoof (#399) only!
  useEffect(() => {
    if (!me || me.dex !== 399 || !hasIvParams) return;
    const mode =
      iv.atk === 0 && iv.def === 0 && iv.sta === 0 ? 'nundo'
      : iv.atk === 15 && iv.def === 15 && iv.sta === 15 ? 'hundo'
      : '';
    if (!mode) {
      bidoofHit.current = '';
      return;
    }
    const sig = `${me.key}:${mode}`;
    if (bidoofHit.current === sig) return;
    bidoofHit.current = sig;
    void findEgg('bidoof', mode);
  }, [me, hasIvParams, iv.atk, iv.def, iv.sta, findEgg]);
  // Viridian Forest hunt, page 2: Caterpie (#010) at 10/10/10, on the Game Boy theme.
  const viridianPage = useViridianPageFound();
  useEffect(() => {
    if (!me || me.dex !== 10) return;
    if (noteCaterpiePvp101010(me.dex, iv, hasIvParams)) viridianPage();
  }, [me?.dex, hasIvParams, iv.atk, iv.def, iv.sta]);
  if (ds.isPending) return <Spinner />;
  if (!pvp || !me || !ds.data) {
    return (
      <>
        <TopBar title={t.nav_pvp} back />
        <Empty>{t.nothing_here}</Empty>
      </>
    );
  }
  const maxLevel = pvp.maxLevel + (buddy ? 1 : 0);
  const cpLevels = cpInput ? levelsForCp(pvp, me, iv, Number(cpInput), pvp.maxLevel + 1) : [];
  const meVariant = picture(ds.data, me);
  const battleForm = activeForm ?? me;
  const battleLeague: League = battleForm.top?.great ? 'great' : battleForm.top?.ultra ? 'ultra' : 'master';

  return (
    <>
      <TopBar
        title={localized(me.name, lang)}
        back
        actions={
          <div className="flex items-center gap-1.5">
            <PvpGlossaryButton />
            <PageTourButton page="pvp" />
          </div>
        }
      />
      <main className="mx-auto max-w-6xl px-3 pb-24 pt-3 sm:px-5 lg:grid lg:grid-cols-[minmax(0,390px)_minmax(0,1fr)] lg:items-start lg:gap-5">
        <section className="card p-3 lg:sticky lg:top-20">
          <div className="flex items-center gap-3">
            {meVariant && <Sprite idx={ds.data} variant={meVariant} size={80} />}
            <div className="min-w-0 flex-1">
              <div className="flex gap-1">{me.types.map((ty) => <TypeBadge key={ty} type={ty} />)}</div>
              <div className="tnum mt-1 text-xs text-ink-2">
                {t.stat_atk} {me.atk} · {t.stat_def} {me.def} · {t.stat_sta} {me.sta}
              </div>
              {(() => {
                const ranks = pvpokeRanks(pvp, rankings.data, me.key);
                return ranks.length ? (
                  <a href={PVPOKE_URL} target="_blank" rel="noreferrer" className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-2" title={t.pvp_pvpoke_rank}>
                    <span className="font-semibold">PvPoke</span>
                    {ranks.map((r) => (
                      <span key={`${r.league}${r.shadow}`} className="tnum inline-flex items-center gap-1">
                        <LeagueIcon league={r.league} size={13} />
                        {t.pvp_rank_in(leagueName(t, r.league), r.rank, r.shadow)}
                      </span>
                    ))}
                  </a>
                ) : null;
              })()}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <button type="button" onClick={() => navigate('/pvp')} className="text-sm font-semibold text-sky">{t.pvp_change}</button>
              <Link to={`/dex/${me.dex}`} className="text-xs font-semibold text-ink-3 hover:text-sky">{t.pvp_view_dex} ›</Link>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <h2 className="mr-auto text-sm font-semibold text-ink-2">{t.pvp_your_ivs}</h2>
            {(() => {
              const target = line[line.length - 1] ?? me;
              const bestTop = target.top?.great ?? target.top?.ultra ?? me.top?.great ?? me.top?.ultra;
              const presets: { label: string; a: number; d: number; s: number }[] = [
                ...(bestTop ? [{ label: t.pvp_rank1_preset, a: bestTop[0], d: bestTop[1], s: bestTop[2] }] : []),
                { label: '0/15/15', a: 0, d: 15, s: 15 },
                { label: '15/15/15', a: 15, d: 15, s: 15 },
              ];
              return presets.map((pr) => {
                const active = iv.atk === pr.a && iv.def === pr.d && iv.sta === pr.s;
                return (
                  <Chip
                    key={pr.label}
                    active={active}
                    onClick={() => set({ a: String(pr.a), d: String(pr.d), s: String(pr.s) })}
                    className="tnum min-h-7 px-2 text-xs"
                  >
                    {pr.label}
                  </Chip>
                );
              });
            })()}
          </div>
          <div className="mt-2 space-y-2">
            <IvSlider label={t.stat_atk} value={iv.atk} onChange={(v) => setIv({ atk: v })} />
            <IvSlider label={t.stat_def} value={iv.def} onChange={(v) => setIv({ def: v })} />
            <IvSlider label={t.stat_sta} value={iv.sta} onChange={(v) => setIv({ sta: v })} />
          </div>
          {!hasIvParams && <p className="mt-1.5 text-xs text-ink-3">{t.pvp_default_rank1_hint}</p>}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-ink-2">{t.pvp_level_now}</span>
              <select
                value={level ?? ''}
                onChange={(e) => set({ l: e.target.value || null })}
                className="min-h-11 w-full rounded-xl border border-field bg-card px-3 text-[16px] text-ink"
              >
                <option value="">{t.pvp_level_unknown}</option>
                {levelSteps(pvp.maxLevel + 1).map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-ink-2">{t.pvp_or_cp}</span>
              <input
                type="number"
                inputMode="numeric"
                min={10}
                value={cpInput}
                placeholder={lang === 'fr' ? 'PC' : 'CP'}
                onChange={(e) => {
                  setCpInput(e.target.value);
                  const found = e.target.value ? levelsForCp(pvp, me, iv, Number(e.target.value), pvp.maxLevel + 1) : [];
                  if (found.length >= 1) set({ l: String(found[0]) });
                }}
                className="min-h-11 w-full rounded-xl border border-field bg-card px-3 text-[16px] text-ink placeholder:text-ink-3"
              />
            </label>
          </div>
          {cpInput && (
            <p className="mt-1 text-xs text-ink-3">
              {cpLevels.length === 0 ? t.pvp_cp_nomatch : cpLevels.length === 1 ? t.pvp_cp_level(cpLevels[0]!) : t.pvp_cp_levels(cpLevels.join(', '))}
            </p>
          )}

          {/* Rarely changed: folded, with the current choice in view. */}
          <details className="mt-3 rounded-xl bg-paper-2 px-3 py-2" open={floor > 0 || buddy || costKind !== 'normal'}>
            <summary className="cursor-pointer text-sm font-medium text-ink-2">
              {t.pvp_floor} : <span className="font-semibold text-ink">{t[`pvp_floor_${floor as 0}`]}</span>
              {buddy && <span className="font-semibold text-ink"> · {t.pvp_buddy}</span>}
              {costKind !== 'normal' && <span className="font-semibold text-ink"> · {t.costs_kind[costKind]}</span>}
            </summary>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {FLOORS.map((f) => (
                <Chip key={f} active={floor === f} onClick={() => set({ f: f ? String(f) : null })} className="min-h-8 px-2.5 text-xs">{t[`pvp_floor_${f}`]}</Chip>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-ink-3">{t.pvp_floor_hint}</p>
            <div className="mt-2.5">
              <p className="mb-1 text-xs font-medium text-ink-2">{t.pvp_cost_kind}</p>
              <div className="flex flex-wrap gap-1.5">
                {(['normal', 'shadow', 'purified', 'lucky', 'luckyPurified'] as const).map((k) => (
                  <Chip key={k} active={costKind === k} onClick={() => set({ k: k === 'normal' ? null : k })} className="min-h-8 px-2.5 text-xs">
                    {t.costs_kind[k]}
                  </Chip>
                ))}
              </div>
            </div>
            <label className="mt-2.5 flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={buddy} onChange={(e) => set({ b: e.target.checked ? '1' : null })} className="h-5 w-5 accent-go" />
              {t.pvp_buddy}
            </label>
          </details>
          <SaveMine me={me} iv={iv} level={level} shadow={costKind === 'shadow'} mineId={params.get('m')} onSaved={(id) => set({ m: id })} onRemoved={() => set({ m: null })} />
          <Link
            to={`/pvp/battle?l=${battleLeague}&a=${encodeURIComponent(battleForm.key)}&aiv=${iv.atk}-${iv.def}-${iv.sta}${costKind === 'shadow' ? '&ash=1' : ''}`}
            className="mt-2 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-paper-2 text-[15px] font-semibold text-ink hover:brightness-95"
          >
            {t.battle_open}
          </Link>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <Link
              to={`/pvp/battle?mode=multi&l=${battleLeague}&a=${encodeURIComponent(battleForm.key)}&aiv=${iv.atk}-${iv.def}-${iv.sta}${costKind === 'shadow' ? '&ash=1' : ''}`}
              className="flex min-h-9 items-center justify-center gap-1 rounded-xl border border-line bg-card px-2 text-xs font-semibold text-ink-2 hover:bg-paper-2"
            >
              ⚔️ {t.battle_tab_multi}
            </Link>
            <Link
              to={`/pvp/battle?mode=iv&l=${battleLeague}&a=${encodeURIComponent(battleForm.key)}&aiv=${iv.atk}-${iv.def}-${iv.sta}${costKind === 'shadow' ? '&ash=1' : ''}`}
              className="flex min-h-9 items-center justify-center gap-1 rounded-xl border border-line bg-card px-2 text-xs font-semibold text-ink-2 hover:bg-paper-2"
            >
              ⚖️ {t.battle_tab_iv}
            </Link>
          </div>
        </section>

        <div>
          <Results me={me} line={line} chosen={chosenEvo} onChoose={setChosenEvo} idx={ds.data} pvp={pvp} iv={iv} level={level} floor={floor} maxLevel={maxLevel} costKind={costKind} />
          <PvpokeCard idx={ds.data!} pvp={pvp} me={battleForm} />
        </div>
      </main>
    </>
  );
}

function IvSlider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-2">
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <span className="w-16 shrink-0 text-sm font-medium text-ink-2">{label}</span>
        <button
          type="button"
          disabled={value <= 0}
          aria-label={t.pvp_iv_dec(label)}
          onClick={() => onChange(Math.max(0, value - 1))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-base font-bold text-ink transition active:scale-95 disabled:opacity-35"
        >
          −
        </button>
        <input type="range" min={0} max={15} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-8 min-w-0 flex-1 accent-go" />
        <button
          type="button"
          disabled={value >= 15}
          aria-label={t.pvp_iv_inc(label)}
          onClick={() => onChange(Math.min(15, value + 1))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-base font-bold text-ink transition active:scale-95 disabled:opacity-35"
        >
          +
        </button>
      </label>
      <span className={`tnum w-6 shrink-0 text-right text-lg font-bold ${value === 15 ? 'text-go-ink' : ''}`}>{value}</span>
    </div>
  );
}

/** Results for one form of the evolution line at a time: the last one first, as that is what gets played. */
function Results(props: { me: PvpPokemon; line: PvpPokemon[]; chosen: string | null; onChoose: (k: string) => void; idx: DatasetIndex; pvp: PvpData; iv: Ivs; level: number | null; floor: number; maxLevel: number; costKind: PowerUpKind }) {
  const { me, line, chosen, onChoose, idx, pvp, iv, level, maxLevel } = props;
  const t = useT();
  const { lang } = useLang();
  const p = line.find((x) => x.key === chosen) ?? line[line.length - 1] ?? me;
  const details = usePvpDetails(p.dex);
  // PvPoke's view of this form per league (the normal one when Shadow is ranked too): its recommended moves.
  const pvpokeIn = (l: League) => {
    const mine = (details.data?.rankings ?? []).filter((r) => r.league === l && formOf(pvp, r)?.key === p.key);
    return mine.find((r) => !r.shadow) ?? mine[0];
  };
  return (
    <section className="mt-4 lg:mt-0">
      {line.length > 1 && (
        <div className="mb-2 flex gap-2 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:overflow-visible" role="tablist" aria-label={t.pvp_evo_pick}>
          {line.map((x) => {
            const v = picture(idx, x);
            return (
              <Chip key={x.key} role="tab" aria-selected={x.key === p.key} active={x.key === p.key} onClick={() => onChoose(x.key)} className="pl-1.5">
                {v && <Sprite idx={idx} variant={v} size={26} />}
                {localized(x.name, lang)}
              </Chip>
            );
          })}
        </div>
      )}
      {/* Its name again only when it is not the Pokémon of the page. */}
      {line.length > 1 && (
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="text-lg font-bold">{localized(p.name, lang)}</h2>
          {p.key !== me.key && <span className="text-xs font-semibold text-ink-3">{t.pvp_after_evo}</span>}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <LeagueCard league="great" {...props} p={p} pvpoke={pvpokeIn('great')} />
        <LeagueCard league="ultra" {...props} p={p} pvpoke={pvpokeIn('ultra')} />
        <div className="sm:col-span-2">
          <LeagueCard league="master" {...props} p={p} pvpoke={pvpokeIn('master')} />
        </div>
      </div>
      <CompareSavedCopies line={line} target={p} pvp={pvp} maxLevel={maxLevel} />
      {line.length > 1 && <p className="mt-2 text-xs text-ink-3">{t.pvp_evo_note}</p>}
    </section>
  );
}

type Verdict = 'perfect' | 'excellent' | 'great' | 'ok' | 'weak';
/** Out of 4096 combinations: rank 1, top 10, top 100 (~2.5 %), then how close its stats are to rank 1's. */
function verdictOf(r: RankInfo): Verdict {
  if (r.rank === 1) return 'perfect';
  if (r.rank <= 10) return 'excellent';
  if (r.rank <= 100) return 'great';
  if (r.percent >= 97) return 'ok';
  return 'weak';
}
const VERDICT_STYLE: Record<Verdict, string> = {
  perfect: 'bg-shiny-soft text-shiny-ink',
  excellent: 'bg-go-soft text-go-ink',
  great: 'bg-go-soft text-go-ink',
  ok: 'bg-paper-2 text-ink-2',
  weak: 'bg-berry/10 text-berry',
};

function LeagueCard({ league, p, idx, pvp, iv, level, floor, maxLevel, costKind, pvpoke }: { league: SimLeague; p: PvpPokemon; idx: DatasetIndex; pvp: PvpData; iv: Ivs; level: number | null; floor: number; maxLevel: number; costKind: PowerUpKind; pvpoke?: RankedDetail }) {
  const t = useT();
  const { lang } = useLang();
  // Master League has no CP cap: the best is simply the strongest at max level.
  const cap = league === 'master' ? Infinity : league === 'little' ? LITTLE_CAP : LEAGUES[league];
  const title = leagueName(t, league);
  const effFloor = Math.min(floor, iv.atk, iv.def, iv.sta);
  const r = useMemo(() => rankOf(pvp, p, iv, cap, maxLevel, effFloor), [pvp, p, iv.atk, iv.def, iv.sta, cap, maxLevel, effFloor]);
  const head = (
    <div className="flex items-center gap-2">
      <LeagueIcon league={league} size={20} />
      <h3 className="flex-1 text-sm font-bold">{title}</h3>
    </div>
  );
  // Even the best IVs at max level stay under the cap: no ranking to speak of in this league.
  if (league !== 'master' && r.best.level === maxLevel && r.best.cp < cap) {
    return (
      <div className="card p-3">
        {head}
        <p className="mt-2 text-sm text-ink-2">{t.pvp_capped(r.cp)}</p>
      </div>
    );
  }
  const verdict = verdictOf(r);
  const fmt = (x: number) => x.toLocaleString(lang);
  const cpNow = level !== null ? cpOf(p, iv, cpmAt(pvp.cpm, level)) : null;
  const diff = (k: keyof Ivs) => iv[k] - r.best.ivs[k];
  return (
    <div className="card p-3" aria-label={title}>
      <div className="flex items-center gap-2">
        <LeagueIcon league={league} size={20} />
        <h3 className="flex-1 text-sm font-bold">{title}</h3>
        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${VERDICT_STYLE[verdict]}`}>{t.pvp_verdict[verdict]}</span>
      </div>

      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="tnum text-[34px] font-extrabold leading-none">#{fmt(r.rank)}</span>
        <span className="tnum text-xs text-ink-3">/ {fmt(r.of)}</span>
        <span className="tnum ml-auto text-sm font-semibold">{r.percent.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}{'\u00a0'}%</span>
      </div>
      <div className="track mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-2" title={t.pvp_percent_hint}>
        {/* From 90 % (a poor pick) to 100 % (rank 1): the part where IVs make a difference. */}
        <div className="h-full rounded-full bg-go" style={{ width: `${Math.max(3, Math.min(100, (r.percent - 90) * 10))}%` }} />
      </div>
      <p className="mt-1 text-xs text-ink-3">{league === 'master' ? t.pvp_percent_hint_master : t.pvp_percent_hint}</p>

      <dl className="tnum mt-3 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-paper-2 px-2.5 py-1.5">
          <dt className="text-[11px] text-ink-3">{t.pvp_target_level}</dt>
          <dd className="font-bold">{fmt(r.level)}{r.level > pvp.maxLevel ? ' *' : ''}</dd>
        </div>
        <div className="rounded-lg bg-paper-2 px-2.5 py-1.5">
          <dt className="text-[11px] text-ink-3">{t.pvp_target_cp}</dt>
          <dd className="font-bold">{fmt(r.cp)} {lang === 'fr' ? 'PC' : 'CP'}</dd>
        </div>
      </dl>
      {(() => {
        const m = cpmAt(pvp.cpm, r.level);
        const effAtk = (p.atk + iv.atk) * m;
        const effDef = (p.def + iv.def) * m;
        const effHp = Math.max(10, Math.floor((p.sta + iv.sta) * m));
        return (
          <p className="tnum mt-1.5 flex flex-wrap items-center justify-between gap-x-2 text-[11px] text-ink-3">
            <span>
              {t.stat_atk} <strong className="text-ink-2">{effAtk.toFixed(1)}</strong> · {t.stat_def}{' '}
              <strong className="text-ink-2">{effDef.toFixed(1)}</strong> · {lang === 'fr' ? 'PV' : 'HP'}{' '}
              <strong className="text-ink-2">{effHp}</strong>
            </span>
            <span>SP {Math.round(r.product / 1000).toLocaleString(lang)}k</span>
          </p>
        );
      })()}
      {league !== 'master' && r.level === maxLevel && r.cp < cap * 0.93 && <p className="mt-1 text-xs text-ink-3">{t.pvp_under_cap}</p>}

      {/* PvPoke's recommended moves for this league. */}
      {pvpoke && pvpoke.moveset.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 flex items-baseline gap-2">
            <p className="flex-1 text-xs font-semibold text-ink-2">{t.pvpoke_moveset}</p>
            <a href={pvpokeUrl(pvpoke)} target="_blank" rel="noreferrer" className="tnum text-[11px] font-semibold text-sky">PvPoke #{pvpoke.rank}</a>
          </div>
          <ul className="space-y-1">
            {pvpoke.moveset.map((m, i) => (
              <li key={m.id} className="flex items-center gap-2 text-sm">
                <TypeBadge type={m.type} small />
                <span className="min-w-0 flex-1 truncate font-semibold">{moveName(pvp, m, lang)}</span>
                <span className="tnum shrink-0 text-[11px] text-ink-3">{i === 0 ? t.move_fast : t.move_energy(m.energy)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* What it takes from where it is now. */}
      <div className="mt-3">
        {level === null ? (
          <p className="text-xs text-ink-3">{t.pvp_cost_needs_level}</p>
        ) : cpNow !== null && cpNow > cap ? (
          <p className="text-sm font-semibold text-berry">{t.pvp_too_high(cpNow)}</p>
        ) : level >= r.level ? (
          <p className="text-sm font-semibold text-go-ink">{t.pvp_ready}</p>
        ) : (
          <div className="text-sm">
            <span className="text-ink-2">{t.pvp_from(level)}</span>
            <Cost pvp={pvp} from={level} to={r.level} kind={costKind} pokemonKey={p.key} />
          </div>
        )}
      </div>

      {/* Against rank 1 of this league. */}
      <div className="mt-3 border-t border-line pt-2.5">
        <p className="tnum text-xs text-ink-2">
          <span className="font-semibold text-ink">{t.pvp_rank1}</span> {r.best.ivs.atk}/{r.best.ivs.def}/{r.best.ivs.sta} · {t.pvp_level} {fmt(r.best.level)} · {lang === 'fr' ? 'PC' : 'CP'} {r.best.cp}
        </p>
        {r.rank > 1 && (
          <p className="tnum mt-1 flex flex-wrap gap-x-3 text-xs">
            {(['atk', 'def', 'sta'] as const).map((k) => (
              <span key={k} className={diff(k) === 0 ? 'text-ink-3' : 'text-ink-2'}>
                {t[k === 'atk' ? 'stat_atk' : k === 'def' ? 'stat_def' : 'stat_sta']} {diff(k) > 0 ? `+${diff(k)}` : diff(k)}
              </span>
            ))}
          </p>
        )}
      </div>

      {r.rank > 10 && league !== 'little' && <BetterSearch league={league} p={p} idx={idx} pvp={pvp} maxLevel={maxLevel} />}
    </div>
  );
}

/** Quick comparison table when the user has saved 2+ copies of the same evolution line in "My Pokémon". */
function CompareSavedCopies({ line, target, pvp, maxLevel }: { line: PvpPokemon[]; target: PvpPokemon; pvp: PvpData; maxLevel: number }) {
  const t = useT();
  const mine = useMyPvp();
  const keys = useMemo(() => new Set(line.map((x) => x.key)), [line]);
  const copies = useMemo(() => (mine.data ?? []).filter((m) => keys.has(m.formKey)), [mine.data, keys]);
  if (copies.length < 2) return null;
  return (
    <section className="card mt-3 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold">⚖️ {t.pvp_compare_mine} ({copies.length})</h3>
        <Link to={`/pvp/battle?mode=iv&l=great&a=${encodeURIComponent(target.key)}`} className="text-xs font-semibold text-sky">
          {t.battle_tab_iv} ›
        </Link>
      </div>
      <ul className="tnum space-y-1 text-xs">
        {copies.map((c) => {
          const ivs = { atk: c.atk, def: c.def, sta: c.sta };
          const rg = rankOf(pvp, target, ivs, LEAGUES.great, maxLevel);
          const ru = rankOf(pvp, target, ivs, LEAGUES.ultra, maxLevel);
          const qs = new URLSearchParams({ a: String(c.atk), d: String(c.def), s: String(c.sta), m: c.id, ...(c.level ? { l: String(c.level) } : {}), ...(c.shadow ? { k: 'shadow' } : {}) });
          return (
            <li key={c.id}>
              <Link to={`/pvp/${encodeURIComponent(c.formKey)}?${qs}`} className="flex items-center justify-between gap-2 rounded-lg bg-paper-2/60 px-2.5 py-1.5 hover:bg-paper-2">
                <span className="font-bold">
                  {c.atk}/{c.def}/{c.sta}
                  {c.shadow ? ` 🔥` : ''}
                  {c.level ? ` · N.${c.level}` : ''}
                </span>
                <span className="flex items-center gap-3 text-[11px]">
                  <span>GL <strong>#{rg.rank}</strong> ({rg.percent.toFixed(1)}%)</span>
                  <span>UL <strong>#{ru.rank}</strong> ({ru.percent.toFixed(1)}%)</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A search to paste in the game to find a better one in storage. */
function BetterSearch({ league, p, idx, pvp, maxLevel }: { league: League; p: PvpPokemon; idx: DatasetIndex; pvp: PvpData; maxLevel: number }) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const [wide, setWide] = useState(false);
  const gameLang = savedGameLang(lang);
  // The whole family: a better Marill is as good as a better Azumarill.
  let root = idx.speciesByDex.get(p.dex);
  for (let i = 0; root?.parent && i < 3; i++) root = idx.speciesByDex.get(root.parent) ?? root;
  const family = root ? (gameLang === 'fr' ? root.name.fr ?? root.name.en : root.name.en) : undefined;
  const s = useMemo(() => ivSearch(rankTable(pvp, p, league === 'master' ? Infinity : LEAGUES[league], maxLevel), { top: wide ? 41 : 10, family, lang: gameLang }), [pvp, p, league, maxLevel, wide, family, gameLang]);
  if (!s.text) return null;
  return (
    <div className="mt-3 rounded-xl bg-paper-2 p-2.5">
      <div className="flex items-baseline gap-2">
        <p className="flex-1 text-xs font-semibold text-ink-2">{t.pvp_find_better}</p>
        <button type="button" className="text-xs font-semibold text-sky" onClick={() => setWide((w) => !w)}>{wide ? t.pvp_search_strict : t.pvp_search_wide}</button>
      </div>
      <code className="mt-1 block break-all text-[13px]">{s.text}</code>
      <div className="mt-1.5 flex items-center gap-2">
        <p className="tnum flex-1 text-[11px] text-ink-3">{t.pvp_search_scope(s.top, s.matched)}</p>
        <CopyButton className="min-h-8 px-3 text-xs" text={s.text} />
      </div>
    </div>
  );
}

function Cost({ pvp, from, to, kind = 'normal', pokemonKey }: { pvp: PvpData; from: number; to: number; kind?: PowerUpKind; pokemonKey?: string }) {
  const t = useT();
  const { lang } = useLang();
  const c = powerUpCost(pvp, from, to, kind, pokemonKey);
  const n = (x: number) => x.toLocaleString(lang);
  const buddyOnly = to > pvp.maxLevel;
  return (
    <span className="mt-1 block">
      <span className="tnum flex flex-wrap gap-1.5">
        <span className="rounded-md bg-sky/10 px-1.5 py-0.5 text-xs font-semibold text-sky">{n(c.stardust)} {t.stardust}</span>
        {c.candy > 0 && <span className="rounded-md bg-go-soft px-1.5 py-0.5 text-xs font-semibold text-go-ink">{n(c.candy)} {t.candy}</span>}
        {c.xlCandy > 0 && <span className="rounded-md bg-shiny-soft px-1.5 py-0.5 text-xs font-semibold text-shiny-ink">{n(c.xlCandy)} {t.xl_candy}</span>}
      </span>
      {buddyOnly && <span className="mt-1 block text-xs text-ink-3">* {t.pvp_buddy_needed}</span>}
    </span>
  );
}

/** Save the Pokémon as entered to "My Pokémon", or update / remove the saved one this page was opened from. */
function SaveMine({ me, iv, level, shadow, mineId, onSaved, onRemoved }: { me: PvpPokemon; iv: Ivs; level: number | null; shadow: boolean; mineId: string | null; onSaved: (id: string) => void; onRemoved: () => void }) {
  const t = useT();
  const toast = useToast();
  const user = useMe();
  const mine = useMyPvp();
  const save = useSaveMyPvp();
  const del = useDeleteMyPvp();
  if (!user.data) return null;
  const saved = mineId ? mine.data?.find((p) => p.id === mineId) : undefined;
  const same = saved && saved.atk === iv.atk && saved.def === iv.def && saved.sta === iv.sta && saved.level === level && saved.shadow === shadow;
  return (
    <div className="mt-3 flex gap-2">
      <Button
        tone={saved ? 'quiet' : 'primary'}
        className="flex-1"
        disabled={save.isPending || !!same}
        onClick={async () => {
          try {
            const r = await save.mutateAsync({ id: saved?.id, formKey: me.key, atk: iv.atk, def: iv.def, sta: iv.sta, level, shadow });
            toast(saved ? t.pvp_mine_updated : t.pvp_mine_saved);
            if (!saved) onSaved(r.pokemon.id);
          } catch (err) {
            toast(errorMessage(t, err));
          }
        }}
      >
        {saved ? (same ? t.pvp_mine_is_saved : t.pvp_mine_update) : t.pvp_mine_save}
      </Button>
      {saved && (
        <Button
          tone="danger"
          disabled={del.isPending}
          onClick={async () => {
            try {
              await del.mutateAsync(saved.id);
              toast(t.pvp_mine_removed);
              onRemoved();
            } catch (err) {
              toast(errorMessage(t, err));
            }
          }}
        >
          {t.pvp_mine_remove}
        </Button>
      )}
    </div>
  );
}

/** Best league rank of a saved Pokémon over its evolution line: what it is worth once evolved. */
function bestUse(pvp: PvpData, byKey: Map<string, PvpPokemon>, m: MyPvpPokemon) {
  const start = byKey.get(m.formKey);
  if (!start) return null;
  const iv = { atk: m.atk, def: m.def, sta: m.sta };
  const line = evolutionLine(start, byKey);
  let best: { form: PvpPokemon; league: League; r: RankInfo } | null = null;
  for (const form of line) {
    for (const league of ['great', 'ultra'] as const) {
      const r = rankOf(pvp, form, iv, LEAGUES[league], pvp.maxLevel);
      // A league it cannot reach the cap of does not count here.
      if (r.best.level === pvp.maxLevel && r.best.cp < LEAGUES[league]) continue;
      if (!best || r.rank < best.r.rank) best = { form, league, r };
    }
    const master = rankOf(pvp, form, iv, Infinity, pvp.maxLevel);
    // Only consider Master League for species whose max CP exceeds Ultra League (2500).
    if (master.best.cp > LEAGUES.ultra && (!best || master.rank < best.r.rank)) {
      best = { form, league: 'master', r: master };
    }
  }
  // Species capped under 1500 CP (Shuckle, Wobbuffet, Chansey, Smeargle…): still show their Great League rank.
  if (!best) {
    for (const form of line) {
      const r = rankOf(pvp, form, iv, LEAGUES.great, pvp.maxLevel);
      if (!best || r.rank < best.r.rank) best = { form, league: 'great', r };
    }
  }
  return best && { start, ...best };
}

function MyPokemon({ idx, pvp, byKey }: { idx: DatasetIndex; pvp: PvpData; byKey: Map<string, PvpPokemon> }) {
  const t = useT();
  const { lang } = useLang();
  const q = useMyPvp();
  const [all, setAll] = useState(false);
  const [leagueFilter, setLeagueFilter] = useState<'all' | League>('all');
  const rows = useMemo(
    () => (q.data ?? []).flatMap((m) => { const b = bestUse(pvp, byKey, m); return b ? [{ m, ...b }] : []; }).sort((a, b) => a.r.rank - b.r.rank),
    [q.data, pvp, byKey],
  );
  if (!rows.length) return null;
  const presentLeagues = (['great', 'ultra', 'master'] as const).filter((lf) => rows.some((x) => x.league === lf));
  const filtered = leagueFilter === 'all' ? rows : rows.filter((x) => x.league === leagueFilter);
  const shown = all ? filtered : filtered.slice(0, 6);
  return (
    <section className="mb-5">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-bold">{t.pvp_mine_title} <span className="tnum font-normal text-ink-3">{filtered.length}</span></h2>
        {presentLeagues.length > 1 && (
          <div className="flex gap-1">
            {(['all', ...presentLeagues] as const).map((lf) => (
              <Chip key={lf} active={leagueFilter === lf} onClick={() => setLeagueFilter(lf)} className="min-h-7 px-2 text-xs">
                {lf === 'all' ? t.filter_all : leagueName(t, lf)}
              </Chip>
            ))}
          </div>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map(({ m, start, form, league, r }) => {
          const v = picture(idx, start);
          const qs = new URLSearchParams({ a: String(m.atk), d: String(m.def), s: String(m.sta), m: m.id, ...(m.level ? { l: String(m.level) } : {}), ...(m.shadow ? { k: 'shadow' } : {}) });
          return (
            <li key={m.id}>
              <Link to={`/pvp/${encodeURIComponent(start.key)}?${qs}`} className="card flex items-center gap-3 p-2 hover:brightness-[0.98]">
                {v && <Sprite idx={idx} variant={v} size={48} />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-semibold">{localized(start.name, lang)}</span>
                    {m.shadow && <Badge tone="muted">{t.tag_shadow}</Badge>}
                  </div>
                  <div className="tnum text-xs text-ink-3">
                    {m.atk}/{m.def}/{m.sta}{m.level ? ` · ${t.pvp_level} ${m.level.toLocaleString(lang)}` : ''}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="tnum flex items-center justify-end gap-1 text-lg font-extrabold leading-none">
                    <LeagueIcon league={league} size={16} />#{r.rank.toLocaleString(lang)}
                  </div>
                  {form.key !== start.key && <div className="mt-0.5 text-[11px] text-ink-3">{t.pvp_mine_as(localized(form.name, lang))}</div>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
      {filtered.length > 6 && (
        <button type="button" className="mt-2 text-sm font-semibold text-sky" onClick={() => setAll((x) => !x)}>{all ? t.pvp_mine_less : t.pvp_mine_all(filtered.length)}</button>
      )}
    </section>
  );
}
