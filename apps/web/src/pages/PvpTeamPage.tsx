import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  PLAY_POKEMON_BANNED_DEX,
  TYPES,
  analyzeTeamMeta,
  baseSpeciesKey,
  effectiveness,
  speciesClauseDuplicates,
  suggestTeammates,
  type PokemonType,
  type PvpPokemon,
  type PvpTeamSlot,
  type TeamGrade,
  type WeightMode,
} from '@mydexpogo/shared';
import { useResolvedRoster, type SlotSpec } from '../components/BattleTeamArenaPanel.js';
import { PvpGlossaryButton } from '../components/PvpGlossarySheet.js';
import { PvpHubNav } from '../components/PvpHubNav.js';
import { PickSheet, type PickedPokemon } from '../components/PvpPickSheet.js';
import { PvpokeCsvSheet, SaveTeamSheet, SlotEditorSheet, snapshotTeamSlots } from '../components/PvpSlotEditorSheet.js';
import { LeagueIcon } from '../components/PvpTops.js';
import { ShadowBadge, ShadowIcon } from '../components/PvpTypeIcon.js';
import { Sprite } from '../components/Sprite.js';
import { useToast } from '../components/toast.js';
import { TypeBadge } from '../components/TypeBadge.js';
import { Button, Chip, CopyButton, Empty, HoldButton, Spinner, TopBar } from '../components/ui.js';
import { useViridianPageFound } from '../components/ViridianNotebook.js';
import { useMe } from '../lib/auth.js';
import { normalize } from '../lib/dataset.js';
import { errorMessage } from '../lib/errors.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { teamToSlots, useDeletePvpTeam, usePvpTeams } from '../lib/myPvp.js';
import {
  LEAGUE_LIST,
  buildMetaOpponents,
  buildMetaWeights,
  formOf,
  formatCupLabel,
  formatMegaSpeciesName,
  leagueName,
  moveName,
  usePopularTeams,
  usePvpMeta,
  type League,
} from '../lib/pvpoke.js';
import { readSlots, writeSlots } from '../lib/pvpSlotsUrl.js';
import { noteViridianPatrolTeam } from '../lib/viridianQuest.js';
import { picture, usePvp } from './PvpPage.js';

export { PickSheet };

const GRADE_STYLE: Record<TeamGrade, string> = {
  A: 'bg-go text-white',
  B: 'bg-go-soft text-go-ink',
  C: 'bg-shiny-soft text-shiny-ink',
  D: 'bg-berry/15 text-berry',
  F: 'bg-berry text-white',
};

/** GBL (3) or Play! Pokémon Regional Show-6 (6) team builder with live meta simulation, A–F grades & suggestions. */
export function PvpTeamPage() {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const me = useMe();
  const { ds, pvp, byKey } = usePvp();
  const [params, setParams] = useSearchParams();
  const league: League = LEAGUE_LIST.find((l) => l === params.get('l')) ?? 'great';
  const rawCup = params.get('cup') ?? 'all';

  const rawKeys = (params.get('p') ?? '').split(',').filter((_, i, a) => i < 6 && !(a.length === 1 && a[0] === ''));
  const isShow6 = params.get('fmt') === '6' || rawKeys.filter(Boolean).length > 3;
  const cup = isShow6 ? 'all' : rawCup;
  const slotCount = isShow6 ? 6 : 3;

  const slots: (SlotSpec | null)[] = useMemo(() => {
    const parsed = readSlots(params, 'p', slotCount);
    // Backward compatibility with legacy `/pvp/team?p=...&sh=1,0,0` URLs.
    if (!params.has('psh') && params.has('sh')) {
      const legacySh = (params.get('sh') ?? '').split(',');
      return parsed.map((s, i) => (s ? { ...s, shadow: legacySh[i] === '1' } : null));
    }
    return parsed;
  }, [params, slotCount]);

  const team = useMemo(() => slots.map((s) => (s ? byKey.get(s.key) : undefined)), [slots, byKey]);
  const shadows = useMemo(() => slots.map((s) => !!s?.shadow), [slots]);
  const [picking, setPicking] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [savingOpen, setSavingOpen] = useState(false);
  const [metaShields, setMetaShields] = useState<0 | 1 | 2>(1);
  const [weightMode, setWeightMode] = useState<WeightMode>('equal');
  const [customWeights, setCustomWeights] = useState<Record<string, number>>({});

  const setSlots = (next: (SlotSpec | null)[], forceFmt6?: boolean) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        n.delete('sh');
        writeSlots(n, 'p', next);
        if (forceFmt6 !== undefined) {
          if (forceFmt6) {
            n.set('fmt', '6');
            n.delete('cup');
          } else {
            n.delete('fmt');
          }
        }
        return n;
      },
      { replace: true },
    );

  const members = team.filter((p): p is PvpPokemon => !!p);

  // Viridian Forest hunt, page 6: 3-slot PvP team holding #010 Caterpie, #013 Weedle, and #025 Pikachu (Game Boy theme).
  const viridianPage = useViridianPageFound();
  const patrolSig = members.map((m) => m.dex).join(',');
  useEffect(() => {
    if (noteViridianPatrolTeam(members.map((m) => m.dex))) viridianPage();
  }, [patrolSig, viridianPage]);

  // Real live meta simulation against the league's Top 40 meta!
  const metaQ = usePvpMeta(league, { cup, enabled: members.length > 0 });
  const roster = useResolvedRoster(slots, league, pvp, byKey, ds.data, lang, t.tag_shadow, metaShields, cup, t.tag_mega);
  const validResolved = useMemo(() => roster.resolved.filter((x): x is NonNullable<typeof x> => !!x), [roster.resolved]);
  const { opponents, bySpecies } = useMemo(() => buildMetaOpponents(metaQ.data, pvp, metaShields), [metaQ.data, pvp, metaShields]);

  const weights = useMemo(
    () => buildMetaWeights(metaQ.data?.entries ?? [], weightMode, customWeights),
    [metaQ.data?.entries, weightMode, customWeights],
  );

  const report = useMemo(() => {
    if (!validResolved.length || !opponents.length) return null;
    return analyzeTeamMeta(
      validResolved.map((x) => x.fighter),
      opponents,
      metaShields,
      weights,
    );
  }, [validResolved, opponents, metaShields, weights]);

  const cycleMult = (id: string) =>
    setCustomWeights((prev) => {
      const cur = prev[id] ?? 1;
      const next = cur === 1 ? 2 : cur === 2 ? 3 : cur === 3 ? 0 : 1;
      const copy = { ...prev };
      if (next === 1) delete copy[id];
      else copy[id] = next;
      return copy;
    });

  const suggestions = useMemo(() => {
    if (!report || !opponents.length) return [];
    const exclude = new Set(validResolved.map((x) => x.speciesId));
    const excludeBase = new Set(validResolved.map((x) => baseSpeciesKey(x.speciesId)));
    const pool = opponents.filter((o) => !exclude.has(o.id) && (!isShow6 || !excludeBase.has(baseSpeciesKey(o.id))));
    return suggestTeammates(report, exclude, pool.slice(0, 28), opponents, metaShields, 6);
  }, [report, opponents, validResolved, metaShields, isShow6]);

  const dupDex = useMemo(() => (isShow6 ? speciesClauseDuplicates(members.map((m) => m.dex)) : []), [isShow6, members]);
  const bannedMons = useMemo(
    () => (isShow6 ? validResolved.filter((m) => PLAY_POKEMON_BANNED_DEX.has(m.form.dex) || /_(mega(_[xy])?|primal)$/i.test(m.speciesId)) : []),
    [isShow6, validResolved],
  );

  const exportSheet = useMemo(() => {
    if (!pvp || !validResolved.length) return '';
    return validResolved
      .map((m, i) => {
        const fast = moveName(pvp, { id: m.fighter.fast.id, name: m.data.moves.find((x) => x.moveId === m.fighter.fast.id)?.name ?? m.fighter.fast.id }, lang);
        const ch = m.fighter.charged
          .map((c) => moveName(pvp, { id: c.id, name: m.data.moves.find((x) => x.moveId === c.id)?.name ?? c.id }, lang))
          .join(' / ');
        return `${i + 1}. ${m.name} (${m.fighter.cp ?? '?'} ${lang === 'fr' ? 'PC' : 'CP'}) — ${fast} + ${ch}`;
      })
      .join('\n');
  }, [pvp, validResolved, lang]);

  if (ds.isPending) return <Spinner />;
  if (!pvp || !ds.data) return <Empty>{t.pvp_unavailable}</Empty>;
  const idx = ds.data;

  // Per attacking type: how many members take more damage from it, and how many take less.
  const types = TYPES.map((type) => {
    const mult = members.map((m) => effectiveness(type, m.types));
    return { type, weak: mult.filter((x) => x > 1).length, resist: mult.filter((x) => x < 1).length };
  });
  const shared = types.filter((x) => x.weak >= 2 && x.resist === 0);
  const uncovered = types.filter((x) => x.weak >= 1 && x.resist === 0 && x.weak < 2);

  const battleUrl = (() => {
    const filled = slots.filter((s): s is SlotSpec => !!s);
    if (!isShow6 && filled.length < 2) {
      const s0 = filled[0];
      const q = new URLSearchParams({ l: league });
      if (cup !== 'all') q.set('cup', cup);
      if (s0) {
        q.set('a', s0.key);
        if (s0.shadow && !s0.mega) q.set('ash', '1');
        if (s0.mega && cup === 'mega') q.set('amg', s0.mega);
        if (s0.moves?.length) q.set('am', s0.moves.join(','));
        if (s0.iv) q.set('aiv', `${s0.iv.atk}-${s0.iv.def}-${s0.iv.sta}`);
        if (s0.level) q.set('alv', String(s0.level));
      }
      return `/pvp/battle?${q.toString()}`;
    }
    const q = new URLSearchParams({ mode: isShow6 ? 's6p3' : '3v3', l: league });
    if (!isShow6 && cup !== 'all') q.set('cup', cup);
    writeSlots(q, isShow6 ? 's6a' : 'ta', filled);
    return `/pvp/battle?${q.toString()}`;
  })();

  const addSuggested = (speciesId: string) => {
    const entry = bySpecies.get(speciesId);
    if (!entry) return;
    const f = formOf(pvp, entry);
    if (!f) return;
    const prevSlots = [...slots];
    const nextSlots = [...slots];
    const emptyIdx = nextSlots.findIndex((s) => !s);
    const targetIdx = emptyIdx >= 0 ? emptyIdx : slotCount - 1;
    const replaced = emptyIdx < 0 ? team[targetIdx] : undefined;
    nextSlots[targetIdx] = { key: f.key, shadow: entry.shadow, ...(entry.moveset.length ? { moves: entry.moveset } : {}) };
    setSlots(nextSlots);
    if (replaced) {
      toast(
        lang === 'fr'
          ? `${localized(f.name, lang)} a remplacé ${localized(replaced.name, lang)}`
          : `${localized(f.name, lang)} replaced ${localized(replaced.name, lang)}`,
        { action: { label: t.undo, onClick: () => setSlots(prevSlots) } },
      );
    }
  };

  return (
    <>
      <TopBar title={t.nav_pvp} actions={<PvpGlossaryButton />} />
      <main className="mx-auto max-w-6xl px-3 pb-24 pt-3 sm:px-5">
        <PvpHubNav active="teams" league={league} cup={cup} />
        {/* League chips + Mega Edition toggle + Format toggle (GBL 3 vs Play! Pokémon Show 6) */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {LEAGUE_LIST.map((l) => (
            <Chip
              key={l}
              active={league === l}
              onClick={() =>
                setParams(
                  (prev) => {
                    const n = new URLSearchParams(prev);
                    n.set('l', l);
                    return n;
                  },
                  { replace: true },
                )
              }
            >
              <LeagueIcon league={l} size={16} />
              {leagueName(t, l)}
            </Chip>
          ))}
          {!isShow6 && (
            <Chip
              active={cup === 'mega'}
              onClick={() =>
                setParams(
                  (prev) => {
                    const n = new URLSearchParams(prev);
                    if (cup === 'mega') {
                      n.delete('cup');
                      writeSlots(
                        n,
                        'p',
                        slots.map((s) =>
                          s?.mega ? { ...s, mega: undefined, moves: undefined, iv: undefined, level: undefined } : s,
                        ),
                      );
                    } else {
                      n.set('cup', 'mega');
                    }
                    return n;
                  },
                  { replace: true },
                )
              }
              className="min-h-8 px-2.5 text-xs"
            >
              {formatCupLabel('mega', lang)}
            </Chip>
          )}
          <div
            className="ml-auto flex items-center rounded-full border border-line bg-paper-2 p-0.5 text-xs font-bold"
            role="group"
            aria-label={lang === 'fr' ? 'Format d’équipe' : 'Team format'}
          >
            <button
              type="button"
              aria-pressed={!isShow6}
              onClick={() => setSlots(slots.slice(0, 3), false)}
              className={`rounded-full px-2.5 py-1 transition ${!isShow6 ? 'bg-ink text-card' : 'text-ink-2'}`}
            >
              GBL · 3
            </button>
            <button
              type="button"
              aria-pressed={isShow6}
              onClick={() => setSlots(Array.from({ length: 6 }, (_, i) => slots[i] ?? null), true)}
              className={`rounded-full px-2.5 py-1 transition ${isShow6 ? 'bg-ink text-card' : 'text-ink-2'}`}
            >
              🏆 Show 6
            </button>
          </div>
        </div>

        {/* Species Clause & Play! Pokémon Ban Warnings */}
        {isShow6 && dupDex.length > 0 && (
          <p className="mb-2.5 rounded-xl bg-berry/12 px-3 py-2 text-xs font-semibold text-berry">
            ⚠️ {t.battle_species_clause}
          </p>
        )}
        {isShow6 && bannedMons.length > 0 && (
          <p className="mb-2.5 rounded-xl bg-berry/12 px-3 py-2 text-xs font-semibold text-berry">
            🚫 {t.battle_play_pokemon_banned(bannedMons.map((m) => m.shortName ?? m.name).join(', '))}
          </p>
        )}

        {/* Team Slots (3 or 6) */}
        <ul className={`grid gap-2 ${isShow6 ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-3'}`}>
          {Array.from({ length: slotCount }, (_, i) => {
            const slot = slots[i];
            const m = team[i];
            const sh = shadows[i];
            const megaId = cup === 'mega' ? slot?.mega : undefined;
            const v = m && picture(idx, m, megaId);
            const displayName = m
              ? megaId
                ? formatMegaSpeciesName(localized(m.name, lang).replace(/ \(.*\)$/, ''), megaId, lang, t.tag_mega)
                : localized(m.name, lang).replace(/ \(.*\)$/, '')
              : t.team_add;
            const isDup = !!(isShow6 && m && dupDex.includes(m.dex));
            const resIdx = m ? validResolved.findIndex((r) => r.form.key === m.key && !!r.shadow === !!sh) : -1;
            const isSafeSwap = report && resIdx >= 0 && report.bestSafeSwap === resIdx && validResolved.length >= 2;
            const isCore = report?.bestCoreDuo && resIdx >= 0 && report.bestCoreDuo.pair.includes(resIdx) && validResolved.length >= 3;
            return (
              <li key={i} className="relative">
                <div
                  className={`card flex flex-col items-center px-1 pb-2 pt-1.5 ${
                    m ? (isDup ? 'ring-2 ring-berry' : '') : 'border-2 border-dashed border-line bg-transparent shadow-none'
                  }`}
                >
                  <span className="text-[9px] font-bold text-ink-3">
                    {!isShow6
                      ? i === 0
                        ? 'LEAD'
                        : i === 1
                          ? lang === 'fr'
                            ? 'PIVOT'
                            : 'SWAP'
                          : 'CLOSER'
                      : `#${i + 1}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPicking(i)}
                    className="flex w-full flex-col items-center rounded-lg py-0.5 hover:bg-paper-2"
                    aria-label={m ? `${t.team_change} ${displayName}` : t.team_add}
                  >
                    {m && v ? <Sprite idx={idx} variant={v} size={isShow6 ? 54 : 64} /> : <span className={`flex items-center text-3xl text-ink-3 ${isShow6 ? 'h-[54px]' : 'h-16'}`}>+</span>}
                    <span className="w-full truncate text-center text-[12px] font-semibold">{displayName}</span>
                    {m && (
                      <span className="mt-0.5 flex flex-wrap justify-center gap-0.5">
                        {(validResolved[resIdx]?.fighter.types ?? m.types).map((ty) => (
                          <TypeBadge key={ty} type={ty} small />
                        ))}
                      </span>
                    )}
                  </button>
                  {m && slot && (
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
                      {!megaId && (
                        <button
                          type="button"
                          aria-pressed={sh}
                          onClick={() => {
                            const next = [...slots];
                            next[i] = { ...slot, shadow: !sh, moves: undefined };
                            setSlots(next);
                          }}
                          className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition ${
                            sh ? 'bg-shadow-ink/15 text-shadow-ink' : 'bg-paper-2 text-ink-3 hover:text-ink'
                          }`}
                        >
                          {sh && <ShadowIcon size={13} />}
                          {sh ? t.tag_shadow : t.normal}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditing(i)}
                        className={`inline-flex min-h-8 items-center rounded-lg px-2 text-[11px] font-bold transition ${slot.moves?.length || slot.iv || slot.mega ? 'bg-info-soft text-info-ink' : 'bg-paper-2 text-ink-2 hover:text-ink'}`}
                        title={t.battle_slot_edit}
                        aria-label={t.battle_slot_edit}
                      >
                        {lang === 'fr' ? 'Éditer' : 'Edit'}
                      </button>
                      {isSafeSwap && (
                        <span className="rounded bg-info-soft px-1 text-[9px] font-bold text-info-ink" title={t.team_safeswap_hint}>
                          {lang === 'fr' ? 'Pivot' : 'Swap'}
                        </span>
                      )}
                      {isCore && (
                        <span className="rounded bg-go-soft px-1 text-[9px] font-bold text-go-ink" title={t.team_core_hint}>
                          Core
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {members.length === 0 && <p className="mt-6 text-center text-sm text-ink-2">{isShow6 ? t.team_intro_s6 : t.team_intro}</p>}

        {members.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to={battleUrl}
              className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-paper-2 px-3 text-sm font-semibold hover:brightness-95"
            >
              ⚔️ {isShow6 ? t.team_launch_s6 : members.length >= 2 ? t.team_launch_3v3 : t.battle_open}
            </Link>
            {exportSheet && <CopyButton text={exportSheet} label={t.battle_s6_copy_sheet} className="min-h-11 px-3 text-xs" />}
            <button
              type="button"
              onClick={() => setCsvOpen(true)}
              className="flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-bold hover:bg-paper-2"
            >
              ⇄ CSV
            </button>
            {me.data && (
              <Button
                tone="primary"
                className="shrink-0"
                onClick={() => setSavingOpen(true)}
              >
                {t.pvp_save_team}
              </Button>
            )}
          </div>
        )}

        {/* LIVE META SIMULATION & A–F GRADES */}
        {members.length > 0 && (metaQ.isPending || roster.loading) && !report && (
          <div className="mt-4">
            <Spinner />
          </div>
        )}

        {report && validResolved.length > 0 && (
          <section className="card mt-4 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="mr-auto">
                <h2 className="text-base font-bold">{t.team_grades_title}</h2>
                <p className="tnum text-xs text-ink-3">
                  {t.team_meta_coverage(report.coveredCount, report.totalCount)} · {lang === 'fr' ? 'Score de menace' : 'Threat Score'}{' '}
                  <strong className={report.threatScore < 620 ? 'text-go-ink' : report.threatScore > 740 ? 'text-berry' : 'text-ink'}>
                    {report.threatScore}
                  </strong>
                </p>
              </div>
              {([0, 1, 2] as const).map((sh) => (
                <Chip key={sh} active={metaShields === sh} onClick={() => setMetaShields(sh)} className="tnum min-h-7 px-2 text-xs">
                  🛡️ {sh}–{sh}
                </Chip>
              ))}
            </div>

            {/* Transparent meta weight selector (equal 1× by default — zero circular PvPoke bias!) */}
            <div className="mt-2 flex flex-wrap items-center gap-1 text-xs">
              <span className="mr-0.5 text-[11px] font-semibold text-ink-3">{t.pvp_weight_label} :</span>
              {(['equal', 'usage', 'rank'] as const).map((wm) => (
                <Chip key={wm} active={weightMode === wm} onClick={() => setWeightMode(wm)} className="min-h-7 px-2 text-[11px]">
                  {t.pvp_weight_mode[wm]}
                </Chip>
              ))}
              {Object.keys(customWeights).length > 0 && (
                <button type="button" onClick={() => setCustomWeights({})} className="px-1 text-[11px] font-semibold text-sky hover:underline">
                  ↺ {t.pvp_weight_reset}
                </button>
              )}
            </div>

            {/* 4 PvPoke-style A–F Grade pills */}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(['coverage', 'bulk', 'safety', 'consistency'] as const).map((k) => {
                const g = report.grades[k];
                return (
                  <div key={k} className="flex items-center gap-2.5 rounded-xl bg-paper-2/60 p-2">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-black ${GRADE_STYLE[g.grade]}`}>
                      {g.grade}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold">{t.team_grade_label[k]}</div>
                      <div className="tnum text-[11px] text-ink-3">{g.score} / 100</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Archetype & Competitive Plan (for 3-Pokémon teams) */}
            {report.archetype && (
              <div className="mt-3 rounded-xl border border-line bg-paper-2/40 px-3 py-2 text-xs">
                <span className="mr-1.5 rounded-md bg-ink px-1.5 py-0.5 text-[10px] font-black text-card">
                  {report.archetype}
                </span>
                <span className="font-semibold text-ink">{t.team_archetype_title[report.archetype]}</span>
                <p className="mt-0.5 text-[11px] text-ink-3">{t.team_archetype_tip[report.archetype]}</p>
              </div>
            )}

            {/* Core Duo & Safe Swap Summary */}
            {(report.bestCoreDuo || report.bestSafeSwap !== null) && validResolved.length >= 2 && (
              <div className="mt-2.5 flex flex-wrap gap-2 text-[11px]">
                {report.bestCoreDuo && (
                  <span className="rounded-full bg-go-soft px-2.5 py-1 font-semibold text-go-ink">
                    {lang === 'fr' ? 'Duo central' : 'Core Duo'} : {validResolved[report.bestCoreDuo.pair[0]]?.shortName} + {validResolved[report.bestCoreDuo.pair[1]]?.shortName} ({report.bestCoreDuo.covered}/{report.totalCount})
                  </span>
                )}
                {report.bestSafeSwap !== null && (
                  <span className="rounded-full bg-info-soft px-2.5 py-1 font-semibold text-info-ink">
                    {lang === 'fr' ? 'Pivot sûr' : 'Safe Swap'} : {validResolved[report.bestSafeSwap]?.shortName}
                  </span>
                )}
              </div>
            )}

            {/* Corebreakers & Threats */}
            {report.corebreakers.length > 0 && (
              <div className="mt-3 border-t border-line pt-2.5">
                <h3 className="text-sm font-bold text-berry">
                  ⚠️ {t.team_corebreakers} ({report.corebreakers.length})
                </h3>
                <p className="text-xs text-ink-3">{t.team_corebreakers_hint}</p>
                <div className="mt-2 overflow-x-auto">
                  <div
                    className="grid min-w-[300px] items-center gap-1 text-center text-[11px]"
                    style={{ gridTemplateColumns: `minmax(108px, 1.4fr) repeat(${validResolved.length}, minmax(40px, 1fr))` }}
                  >
                    <span className="text-left text-[10px] font-bold text-ink-3">{t.battle_opponent}</span>
                    {validResolved.map((m, mi) => (
                      <span key={mi} className="truncate text-[10px] font-bold text-ink-2">
                        {m.shortName}
                      </span>
                    ))}
                    {report.corebreakers.slice(0, 10).map((row) => {
                      const entry = bySpecies.get(row.id);
                      const fp = entry ? formOf(pvp, entry) : undefined;
                      const v = fp ? picture(idx, fp) : undefined;
                      const oppName = fp ? localized(fp.name, lang).replace(/ \(.*\)$/, '') : entry?.name ?? row.id;
                      return (
                        <div key={row.id} className="contents">
                          <div className="flex min-w-0 items-center gap-1 text-left">
                            {v && <Sprite idx={idx} variant={v} size={24} />}
                            <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-semibold">
                              <span className="truncate">{oppName}</span>
                              {entry?.shadow && <ShadowBadge compact label={t.tag_shadow} size={13} />}
                            </span>
                          </div>
                          {row.ratings.map((val, mi) => {
                            const mineM = validResolved[mi]!;
                            const qs = new URLSearchParams({
                              l: league,
                              a: mineM.form.key,
                              ...(mineM.shadow ? { ash: '1' } : {}),
                              as: String(metaShields),
                              b: fp?.key ?? String(entry?.dex ?? ''),
                              ...(entry?.shadow ? { bsh: '1' } : {}),
                              bs: String(metaShields),
                            });
                            return (
                              <Link
                                key={mi}
                                to={`/pvp/battle?${qs.toString()}`}
                                className={`tnum rounded py-1 font-bold transition hover:brightness-95 ${
                                  val > 500 ? 'bg-go-soft text-go-ink' : val < 400 ? 'bg-berry text-white' : 'bg-berry/15 text-berry'
                                }`}
                              >
                                {val}
                              </Link>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Full Top 30 Meta Heatmap (collapsible) */}
            <details className="mt-3 border-t border-line pt-2">
              <summary className="cursor-pointer text-xs font-semibold text-sky">
                {t.team_full_matrix(report.totalCount)}
              </summary>
              <div className="mt-2 overflow-x-auto">
                <div
                  className="grid min-w-[320px] items-center gap-1 text-center text-[11px]"
                  style={{ gridTemplateColumns: `minmax(108px, 1.4fr) 34px repeat(${validResolved.length}, minmax(38px, 1fr))` }}
                >
                  <span className="text-left text-[10px] font-bold text-ink-3"># {t.battle_opponent}</span>
                  <span className="text-[9px] font-bold text-ink-3" title={t.pvp_weight_cycle_hint}>×</span>
                  {validResolved.map((m, mi) => (
                    <span key={mi} className="truncate text-[10px] font-bold text-ink-2">
                      {m.shortName}
                    </span>
                  ))}
                  {opponents.map((opp) => {
                    const row = report.rows.find((r) => r.id === opp.id);
                    const entry = bySpecies.get(opp.id);
                    const fp = entry ? formOf(pvp, entry) : undefined;
                    const oppName = fp ? localized(fp.name, lang).replace(/ \(.*\)$/, '') : entry?.name ?? opp.id;
                    const mult = customWeights[opp.id] ?? 1;
                    return (
                      <div key={opp.id} className="contents">
                        <span className={`inline-flex min-w-0 items-center gap-1 truncate text-left text-[10px] font-medium ${mult === 0 ? 'line-through opacity-45' : ''}`}>
                          <span className="truncate">#{opp.rank} {oppName}</span>
                          {entry?.shadow && <ShadowBadge compact label={t.tag_shadow} size={12} />}
                        </span>
                        <button
                          type="button"
                          onClick={() => cycleMult(opp.id)}
                          title={t.pvp_weight_cycle_hint}
                          className={`tnum rounded py-0.5 text-[9px] font-extrabold ring-1 ${
                            mult === 0 ? 'bg-paper-2 text-ink-3 ring-line' : mult > 1 ? 'bg-shiny-soft text-shiny-ink ring-shiny/50' : 'bg-card text-ink-3 ring-line'
                          }`}
                        >
                          ×{mult}
                        </button>
                        {validResolved.map((mineM, mi) => {
                          const val = row?.ratings[mi];
                          if (val === undefined) {
                            return <span key={mi} className="text-[10px] text-ink-3 opacity-45">—</span>;
                          }
                          const qs = new URLSearchParams({
                            l: league,
                            a: mineM.form.key,
                            ...(mineM.shadow ? { ash: '1' } : {}),
                            as: String(metaShields),
                            b: fp?.key ?? String(entry?.dex ?? ''),
                            ...(entry?.shadow ? { bsh: '1' } : {}),
                            bs: String(metaShields),
                          });
                          return (
                            <Link
                              key={mi}
                              to={`/pvp/battle?${qs.toString()}`}
                              className={`tnum rounded py-0.5 text-[10px] font-bold ${
                                val >= 600
                                  ? 'bg-go text-white'
                                  : val > 500
                                    ? 'bg-go-soft text-go-ink'
                                    : val <= 400
                                      ? 'bg-berry text-white'
                                      : 'bg-berry/15 text-berry'
                              }`}
                            >
                              {val}
                            </Link>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </details>
            <p className="mt-2 text-[10px] text-ink-3">{t.team_threat_disclaimer}</p>
          </section>
        )}

        {/* Smart Teammate Suggestions (plugs the team's biggest corebreakers!) */}
        {suggestions.length > 0 && (
          <section className="card mt-3 p-3">
            <h2 className="text-base font-bold">✨ {t.team_suggestions}</h2>
            <p className="mt-0.5 text-xs text-ink-3">{t.team_suggestions_hint}</p>
            <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {suggestions.map((sg) => {
                const entry = bySpecies.get(sg.id);
                const fp = entry ? formOf(pvp, entry) : undefined;
                const v = fp ? picture(idx, fp) : undefined;
                const label = fp ? localized(fp.name, lang).replace(/ \(.*\)$/, '') : entry?.name ?? sg.id;
                return (
                  <li key={sg.id}>
                    <button
                      type="button"
                      onClick={() => addSuggested(sg.id)}
                      className="flex w-full flex-col items-center rounded-xl border border-line bg-paper-2/45 p-2 text-center transition hover:bg-paper-2 active:scale-95"
                    >
                      {v && <Sprite idx={idx} variant={v} size={44} />}
                      <span className="w-full truncate text-xs font-bold">{label}</span>
                      {entry?.shadow && <ShadowBadge label={t.tag_shadow} size={12} className="mt-0.5" />}
                      <span className="tnum mt-0.5 rounded bg-go-soft px-1.5 py-px text-[10px] font-bold text-go-ink">
                        {sg.threatsCovered}/{sg.totalThreats} ✓ · {sg.newCoveredPct} %
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Shared Type Weaknesses (kept clear & intact) */}
        {members.length > 0 && (
          <section className="card mt-3 p-3">
            <h2 className="text-base font-bold">{t.team_weak_title}</h2>
            {shared.length ? (
              <>
                <p className="mt-1 text-xs text-ink-3">{t.team_weak_shared}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {shared.map((x) => (
                    <TypeBadge key={x.type} type={x.type} />
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-1 text-sm text-go-ink">{t.team_weak_none}</p>
            )}
            {uncovered.length > 0 && (
              <>
                <p className="mt-3 text-xs text-ink-3">{t.team_weak_single}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {uncovered.map((x) => (
                    <TypeBadge key={x.type} type={x.type} small />
                  ))}
                </div>
              </>
            )}
            <TypeGrid types={types} size={members.length} />
          </section>
        )}

        {me.data && (
          <SavedTeams
            league={league}
            onLoad={(loadedSlots) => {
              const prevSlots = [...slots];
              const hadTeam = members.length > 0;
              const nextIsShow6 = loadedSlots.length > 3;
              const hasMega = !nextIsShow6 && loadedSlots.some((s) => s.mega);
              setParams(
                (prev) => {
                  const n = new URLSearchParams(prev);
                  n.delete('sh');
                  writeSlots(n, 'p', loadedSlots);
                  if (nextIsShow6) {
                    n.set('fmt', '6');
                    n.delete('cup');
                  } else {
                    n.delete('fmt');
                    if (hasMega) n.set('cup', 'mega');
                  }
                  return n;
                },
                { replace: true },
              );
              if (hadTeam) {
                toast(t.pvp_team_load, { action: { label: t.undo, onClick: () => setSlots(prevSlots, isShow6) } });
              }
            }}
          />
        )}
        <PopularTeams
          league={league}
          onLoad={(keys, shFlags) => {
            const prevSlots = [...slots];
            const hadTeam = members.length > 0;
            if (isShow6) {
              // Fill first 3 slots or append to slots 3..5 if first 3 already filled!
              const nextS = Array.from({ length: 6 }, (_, i) => slots[i] ?? null);
              const offset = nextS.slice(0, 3).some(Boolean) && !nextS.slice(3, 6).some(Boolean) ? 3 : 0;
              keys.slice(0, 3).forEach((k, i) => {
                nextS[offset + i] = { key: k, shadow: shFlags[i] ?? false };
              });
              setSlots(nextS, true);
            } else {
              setSlots(keys.map((k, i) => ({ key: k, shadow: shFlags[i] ?? false })), false);
            }
            if (hadTeam) {
              toast(t.pvp_team_load, { action: { label: t.undo, onClick: () => setSlots(prevSlots, isShow6) } });
            }
          }}
        />
      </main>

      <PickSheet
        open={picking !== null}
        league={league}
        onClose={() => setPicking(null)}
        onPick={(k) => {
          const next = [...slots];
          next[picking!] = { key: k };
          setSlots(next);
          setPicking(null);
        }}
        onPickDetail={(picked: PickedPokemon) => {
          const next = [...slots];
          next[picking!] = {
            key: picked.key,
            shadow: !!picked.shadow,
            ...(picked.iv ? { iv: picked.iv } : {}),
            ...(picked.level ? { level: picked.level } : {}),
          };
          setSlots(next);
          setPicking(null);
        }}
        onClear={
          team[picking ?? -1]
            ? () => {
                const next = [...slots];
                next[picking!] = null;
                setSlots(next);
                setPicking(null);
              }
            : undefined
        }
      />

      <SlotEditorSheet
        open={editing !== null}
        slot={editing !== null ? slots[editing] ?? null : null}
        form={editing !== null ? team[editing] : undefined}
        league={league}
        cup={cup}
        pvp={pvp}
        onClose={() => setEditing(null)}
        onSave={(nextSlot) => {
          if (editing === null) return;
          const next = [...slots];
          next[editing] = nextSlot;
          setSlots(next);
        }}
      />

      <PvpokeCsvSheet
        open={csvOpen}
        maxSlots={isShow6 ? 6 : 3}
        currentResolved={validResolved}
        pvp={pvp}
        onClose={() => setCsvOpen(false)}
        onImport={(imported) => {
          setSlots(imported, imported.filter(Boolean).length > 3 ? true : isShow6);
          toast(t.battle_csv_loaded);
        }}
      />

      <SaveTeamSheet
        open={savingOpen}
        league={league}
        defaultName={members
          .slice(0, 3)
          .map((m) => localized(m.name, lang).replace(/ \(.*\)$/, ''))
          .join(' · ')
          .concat(members.length > 3 ? ` +${members.length - 3}` : '')
          .slice(0, 60)}
        slots={snapshotTeamSlots(slots, roster.resolved, cup)}
        onClose={() => setSavingOpen(false)}
      />
    </>
  );
}

/** Every attacking type, coloured by how the team takes it: red where members are weak and none resists. */
function TypeGrid({ types, size }: { types: { type: PokemonType; weak: number; resist: number }[]; size: number }) {
  const t = useT();
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs font-semibold text-sky">{t.team_all_types}</summary>
      <ul className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3">
        {types.map((x) => (
          <li
            key={x.type}
            className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs ${
              x.weak > x.resist ? 'bg-berry/10' : x.resist > x.weak ? 'bg-go-soft' : 'bg-paper-2'
            }`}
          >
            <TypeBadge type={x.type} small />
            <span className="tnum ml-auto text-ink-2">{t.team_type_counts(x.weak, x.resist, size)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The player's own saved teams (3 or 6 members) for this league, ready to load with IV/moveset/Shadow/Mega in one tap. */
function SavedTeams({ league, onLoad }: { league: League; onLoad: (slots: PvpTeamSlot[]) => void }) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const { ds, byKey } = usePvp();
  const teams = usePvpTeams();
  const remove = useDeletePvpTeam();
  const list = (teams.data ?? []).filter((x) => x.league === league);
  if (!ds.data || list.length === 0) return null;
  const idx = ds.data;
  return (
    <section className="mt-5">
      <h2 className="mb-2 text-base font-bold">
        {t.pvp_saved_teams} <span className="tnum font-normal text-ink-3">{list.length}</span>
      </h2>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {list.map((saved) => {
          const savedSlots = teamToSlots(saved);
          const hasBuild = savedSlots.some((s) => s.iv || s.moves?.length || s.shadow || s.mega);
          return (
            <li key={saved.id} className="card flex items-center gap-2 p-2">
              <button
                type="button"
                onClick={() => onLoad(savedSlots)}
                className="min-w-0 flex-1 text-left"
                aria-label={`${t.pvp_team_load} ${saved.name}`}
              >
                <div className="mb-1 flex items-center gap-1.5 px-1">
                  <span className="truncate text-sm font-bold">{saved.name}</span>
                  {savedSlots.length > 3 && (
                    <span className="shrink-0 rounded bg-shiny-soft px-1.5 text-[10px] font-bold text-shiny-ink">Show 6</span>
                  )}
                  {hasBuild && (
                    <span className="shrink-0 rounded bg-info-soft px-1.5 text-[10px] font-bold text-info-ink">
                      {lang === 'fr' ? 'IV · Att.' : 'IV · Moves'}
                    </span>
                  )}
                </div>
                <div className={`grid gap-1 ${savedSlots.length > 3 ? 'grid-cols-6' : 'grid-cols-3'}`}>
                  {savedSlots.map((slot, i) => {
                    const p = byKey.get(slot.key);
                    const v = p && picture(idx, p, slot.mega);
                    const lbl = p
                      ? slot.mega
                        ? formatMegaSpeciesName(localized(p.name, lang).replace(/ \(.*\)$/, ''), slot.mega, lang, t.tag_mega)
                        : localized(p.name, lang).replace(/ \(.*\)$/, '')
                      : slot.key;
                    return (
                      <span key={`${slot.key}-${i}`} className="flex min-w-0 flex-col items-center">
                        {v && <Sprite idx={idx} variant={v} size={savedSlots.length > 3 ? 32 : 40} />}
                        <span className="w-full truncate text-center text-[10px] font-semibold leading-tight">{lbl}</span>
                        {slot.shadow && !slot.mega && <ShadowBadge compact label={t.tag_shadow} size={11} className="mt-0.5" />}
                      </span>
                    );
                  })}
                </div>
              </button>
              <HoldButton
                small
                ms={700}
                disabled={remove.isPending}
                onConfirm={async () => {
                  try {
                    await remove.mutateAsync(saved.id);
                    toast(t.pvp_team_deleted);
                  } catch (err) {
                    toast(errorMessage(t, err));
                  }
                }}
                className="shrink-0"
              >
                {t.delete}
              </HoldButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The most played teams of the league on PvPoke's training mode, ready to load (preserving Shadow flags!). */
function PopularTeams({ league, onLoad }: { league: League; onLoad: (keys: string[], shadows: boolean[]) => void }) {
  const t = useT();
  const { lang } = useLang();
  const { ds, pvp } = usePvp();
  const q = usePopularTeams(league);
  const [sortBy, setSortBy] = useState<'games' | 'score'>('games');
  const [filter, setFilter] = useState('');
  if (!pvp || !ds.data || !q.data?.teams.length) return null;
  const idx = ds.data;
  const nf = normalize(filter);
  const resolved = q.data.teams
    .map((team) => ({ team, forms: team.members.map((m) => ({ m, p: formOf(pvp, m) })) }))
    .filter((row) => row.forms.every((x) => !!x.p))
    .filter((row) => !nf || row.forms.some(({ m, p }) => normalize(`${p!.name.en} ${p!.name.fr ?? ''} ${m.name}`).includes(nf)))
    .sort((a, b) => (sortBy === 'score' ? b.team.score - a.team.score : b.team.games - a.team.games));
  return (
    <section className="mt-5">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-base font-bold">{t.team_popular}</h2>
        <select
          aria-label={t.team_popular_sort}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'games' | 'score')}
          className="min-h-8 rounded-full border border-field bg-card px-2.5 text-xs font-semibold text-ink"
        >
          <option value="games">{t.team_popular_sort_games}</option>
          <option value="score">{t.team_popular_sort_score}</option>
        </select>
      </div>
      <p className="mt-0.5 text-xs text-ink-3">
        {t.team_popular_hint(
          q.data.updated && !Number.isNaN(Date.parse(q.data.updated))
            ? new Date(q.data.updated).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })
            : q.data.updated,
        )}
      </p>
      <div className="relative mt-2">
        <input
          type="search"
          inputMode="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t.team_popular_search}
          aria-label={t.team_popular_search}
          className="min-h-10 w-full rounded-xl border border-field bg-card px-3 pr-9 text-[16px] placeholder:text-ink-3 focus:border-sky"
        />
        {filter && (
          <button
            type="button"
            onClick={() => setFilter('')}
            aria-label={t.search_clear}
            className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-paper-2"
          >
            ✕
          </button>
        )}
      </div>
      {resolved.length === 0 && <p className="mt-3 text-center text-sm text-ink-3">{t.nothing_here}</p>}
      <ul className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
        {resolved.map(({ team, forms }, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() =>
                onLoad(
                  forms.map((x) => x.p!.key),
                  forms.map((x) => x.m.shadow),
                )
              }
              className="card flex w-full items-center gap-2 p-2 text-left hover:brightness-[0.98]"
            >
              <span className="grid flex-1 grid-cols-3 gap-1">
                {forms.map(({ m, p }) => {
                  const v = picture(idx, p!);
                  return (
                    <span key={m.speciesId} className="flex min-w-0 flex-col items-center">
                      {v && <Sprite idx={idx} variant={v} size={44} />}
                      <span className="w-full truncate text-center text-[11px] font-semibold leading-tight">
                        {localized(p!.name, lang).replace(/ \(.*\)$/, '')}
                      </span>
                      {m.shadow && <ShadowBadge label={t.tag_shadow} size={11} className="mt-0.5" />}
                    </span>
                  );
                })}
              </span>
              <span className="tnum shrink-0 text-right text-xs text-ink-3">
                <span className="block">{t.team_games(team.games)}</span>
                {team.score > 0 && <span className="block text-[11px] font-semibold text-ink-2">{t.team_score(team.score)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
