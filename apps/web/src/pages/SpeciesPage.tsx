import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { AddToListSheet, groupVariants, type VariantGroup } from '../components/AddToList.js';
import { defaultPick, type DexPick } from '../components/BulkAddSheet.js';
import { ManagerSheet } from '../components/ManagerSheet.js';
import { AddPresetsBar } from '../components/QuickAddSheet.js';
import { picksFromSelection } from '../components/SelectionBar.js';
import { buildQuickEntries, useAddPrefs } from '../lib/addPrefs.js';
import { useMe } from '../lib/auth.js';
import { useBulkOverride, useOverrides, type Override } from '../lib/admin.js';
import { Sparkle } from '../components/Sprite.js';
import { VariantCard, type GenderFilter } from '../components/VariantCard.js';
import { Badge, Button, Chip, Empty, Sheet, Spinner, TopBar } from '../components/ui.js';
import { PageTourButton } from '../components/PageTour.js';
import { useToast } from '../components/toast.js';
import { api } from '../lib/api.js';
import { eventTitle, neutralKey } from '@mydexpogo/shared';
import { normalize, useDataset } from '../lib/dataset.js';
import { liveAppearancesOf, suggestListTag } from '../lib/dexSearch.js';
import { errorMessage } from '../lib/errors.js';
import { LeagueIcon } from '../components/PvpTops.js';
import { localized, typeName, useLang, useT } from '../lib/i18n.js';
import { useList, useMembership, useRemoveEntries, useUpsertEntries } from '../lib/lists.js';
import { useEggs, useEvents, useRaids, useResearch } from '../lib/live.js';
import { selection, useSelection } from '../lib/selection.js';
import { rocketName, useRockets } from '../lib/tools.js';
import { TypeBadge } from '../components/TypeBadge.js';
import { EvolutionCard, useEventSpawns } from '../components/GameTools.js';
import { CryButton } from '../components/CryButton.js';
import { hasPerFormCriesOnly } from '../lib/cry.js';
import { useEasterEgg, useTapCount } from '../components/EasterEggs.js';
import { GimmighoulCoinClicker } from '../components/HiddenCoin.js';
import { ViridianLeafTrigger, ViridianNotebook, useViridianCryHandler } from '../components/ViridianNotebook.js';
import { AlcremieMatrix, AlcremieMiniGuide } from '../components/AlcremieMatrix.js';
import { VivillonDexExplorer, VivillonMiniGuide } from '../components/VivillonPostcards.js';
import { JohtoEchoCard } from '../components/JohtoEchoCard.js';
import { JohtoScrollCard, JohtoSpeciesStep, JohtoTabletTrigger, useJohtoCryHandler } from '../components/JohtoQuestScroll.js';
import { SinnohEntrySpark, SinnohQuestCard, SinnohSpeciesStep } from '../components/SinnohQuestUi.js';
import { UnovaEntrySpark, UnovaQuestCard, UnovaSpeciesStep } from '../components/UnovaQuestUi.js';
import { UnownText } from '../components/UnownGlyphs.js';
import { isCreamId, isSweetId } from '../lib/alcremie.js';
import { useTeam } from '../lib/team.js';
import { openBirthIsland } from '../lib/eggBus.js';
import { feedback } from '../lib/feedback.js';
export { showdownId } from '../lib/cry.js';

export function SpeciesPage() {
  const t = useT();
  const { lang } = useLang();
  const dex = Number(useParams().dex);
  const [searchParams] = useSearchParams();
  const targetListId = searchParams.get('to') || undefined;
  const dataset = useDataset();
  const [shiny, setShiny] = useState(false);
  const [gender, setGender] = useState<GenderFilter>('all');
  const [multi, setMulti] = useState(false);
  const [alcremieView, setAlcremieView] = useState<'matrix' | 'grid'>('matrix');
  const [vivillonView, setVivillonView] = useState<'atlas' | 'grid'>('atlas');
  const [unownScript, setUnownScript] = useState(false);
  const team = useTeam();
  const unownPageActive = dex === 201 && team === 'hooh' && unownScript;
  useEffect(() => {
    if (!unownPageActive) return;
    document.documentElement.dataset.unownScript = 'true';
    return () => {
      delete document.documentElement.dataset.unownScript;
    };
  }, [unownPageActive]);
  const selectedItems = useSelection();
  const [adding, setAdding] = useState<VariantGroup | null>(null);
  const [managing, setManaging] = useState<VariantGroup | null>(null);
  const [query, setQuery] = useState('');
  const [reporting, setReporting] = useState(false);
  const [prefs, setPrefs] = useAddPrefs();
  const upsert = useUpsertEntries();
  const remove = useRemoveEntries();
  const me = useMe();
  const isManager = me.data?.role === 'manager' || me.data?.role === 'admin';
  const toast = useToast();
  const findEgg = useEasterEgg();
  const tapSpeciesEgg = useTapCount(
    5,
    () => {
      if (dex === 686) void findEgg('inkay');
      else if (dex === 100 || dex === 101) void findEgg('electrode', String(dex));
      else if (dex === 487) void findEgg('giratina');
      else if (dex === 143) void findEgg('snorlax');
      else if (dex === 778) void findEgg('mimikyu');
      else if (dex === 79) void findEgg('slowpoke');
      else if (dex === 493) void findEgg('arceus');
      else if (dex === 292) void findEgg('shedinja_team');
      else if (dex === 94 && (document.documentElement.classList.contains('dark') || new Date().getHours() < 4)) void findEgg('gengar');
      else if (dex === 386) openBirthIsland();
    },
    4000,
  );
  const hasTitleEgg = dex === 686 || dex === 100 || dex === 101 || dex === 487 || dex === 143 || dex === 778 || dex === 79 || dex === 493 || dex === 94 || dex === 292 || dex === 386;
  const tapDittoCry = useTapCount(5, () => void findEgg('ditto', String(dex)), 6000);
  const tapJigglyCry = useTapCount(3, () => void findEgg('jigglypuff'), 5000);
  const onViridianCry = useViridianCryHandler();
  const onJohtoCry = useJohtoCryHandler();
  const handleCryPlay = () => {
    if (dex === 39) tapJigglyCry();
    else tapDittoCry();
    onViridianCry(dex);
    onJohtoCry(dex);
  };
  // Jirachi awakens if opened on a mirror hour (11:11, 22:22, 00:00…).
  useEffect(() => {
    if (dex !== 385) return;
    const now = new Date();
    if (now.getHours() === now.getMinutes()) void findEgg('jirachi');
  }, [dex, findEgg]);
  const overrides = useOverrides(isManager);
  const bulkOverride = useBulkOverride();
  const idx = dataset.data;
  const picksMap = useMemo(
    () => (idx ? picksFromSelection(idx, selectedItems) : new Map<string, DexPick>()),
    [idx, selectedItems],
  );
  const species = idx?.speciesByDex.get(dex);
  const variants = useMemo(() => idx?.variantsByDex.get(dex) ?? [], [idx, dex]);
  const hiddenGroups = useMemo(() => {
    if (!isManager) return [];
    const grouped = new Map<string, { keys: string[]; sample: Override }>();
    for (const o of overrides.data ?? []) {
      if (o.hidden !== true) continue;
      if (Number(o.variantKey.split('.')[0]) !== dex) continue;
      const nk = neutralKey(o.variantKey);
      const cur = grouped.get(nk);
      if (cur) cur.keys.push(o.variantKey);
      else grouped.set(nk, { keys: [o.variantKey], sample: o });
    }
    return [...grouped.entries()].map(([key, v]) => ({ key, ...v }));
  }, [isManager, overrides.data, dex]);

  const targetQuery = useList(targetListId ?? '', !!targetListId && !!me.data);
  const targetList = targetQuery.data?.access === 'owner' ? targetQuery.data.list : undefined;
  const targetDefaultTag = useMemo(() => (targetList ? suggestListTag(targetList.entries) : ''), [targetList]);
  const oneTapActive = !!targetList && prefs.oneTap && !multi;
  const membership = useMembership(!!me.data && !targetListId);

  const targetEntryMap = useMemo(() => {
    const map = new Map<string, { done: boolean; note: string | null }>();
    if (!targetList) return map;
    for (const e of targetList.entries) {
      map.set(`${neutralKey(e.variantKey)}|${e.gender}|${e.shiny ? 1 : 0}|${e.tag}`, { done: e.done, note: e.note ?? null });
    }
    return map;
  }, [targetList]);

  const effectiveShiny = oneTapActive ? prefs.version === 'shiny' : shiny;
  const variantStatus = useMemo(() => {
    const out = new Map<string, 'caught' | 'present'>();
    const entries = targetList ? targetList.entries : membership.data;
    if (!entries?.length) return out;
    for (const e of entries) {
      if (e.shiny !== effectiveShiny) continue;
      const k = neutralKey(e.variantKey);
      const prev = out.get(k);
      if (e.done) out.set(k, 'caught');
      else if (!prev) out.set(k, 'present');
    }
    return out;
  }, [targetList, membership.data, effectiveShiny]);

  const quickToggleTarget = async (g: VariantGroup) => {
    if (!targetList || !idx) return;
    const tag = targetDefaultTag || prefs.tag;
    const entries = buildQuickEntries(idx, g, {
      version: prefs.version,
      gender: prefs.gender,
      tags: [tag],
      done: prefs.done,
    });
    if (!entries.length) return;
    const name = `${species ? localized(species.name, lang) : ''}${g.label ? ` (${localized(g.label, lang)})` : ''}`.trim();
    const allIn = entries.every((e) => targetEntryMap.has(`${e.variantKey}|${e.gender}|${e.shiny ? 1 : 0}|${e.tag}`));
    try {
      if (allIn) {
        const prevRows = entries.map((e) => {
          const prev = targetEntryMap.get(`${e.variantKey}|${e.gender}|${e.shiny ? 1 : 0}|${e.tag}`);
          return { ...e, done: prev?.done ?? false, note: prev?.note ?? null };
        });
        await remove.mutateAsync({
          id: targetList.id,
          entries: entries.map(({ variantKey, gender: gd, shiny: sh, tag: tg }) => ({ variantKey, gender: gd, shiny: sh, tag: tg })),
        });
        feedback('untick');
        toast(t.quick_add_removed_one(name), {
          action: { label: t.undo, onClick: () => void upsert.mutateAsync({ id: targetList.id, entries: prevRows }) },
        });
      } else {
        await upsert.mutateAsync({ id: targetList.id, entries });
        feedback('tick');
        toast(t.quick_add_added_one(name), {
          action: {
            label: t.undo,
            onClick: () =>
              void remove.mutateAsync({
                id: targetList.id,
                entries: entries.map(({ variantKey, gender: gd, shiny: sh, tag: tg }) => ({ variantKey, gender: gd, shiny: sh, tag: tg })),
              }),
          },
        });
      }
    } catch (e) {
      toast(errorMessage(t, e));
    }
  };

  const hasFemaleArt = useMemo(() => variants.some((v) => v.gender === 'f'), [variants]);
  const perFormCries = useMemo(
    () => (species ? hasPerFormCriesOnly(species, variants) : false),
    [species, variants],
  );

  const sections = useMemo(() => {
    const by = (kinds: string[]) => groupVariants(variants.filter((v) => kinds.includes(v.kind)));
    return [
      [t.normal, by(['base'])],
      [t.filter_regional, by(['regional'])],
      [t.filter_forms, by(['form'])],
      [t.filter_costumes, by(['costume'])],
      [t.kinds.mega, by(['mega'])],
      [t.kinds.gmax, by(['gmax'])],
    ] as [string, VariantGroup[]][];
  }, [variants, t]);
  const total = sections.reduce((n, [, g]) => n + g.length, 0);
  /** Pikachu has over a hundred costumes: past a couple of screens, a search and jumps to each section. */
  const long = total > 24;
  const q = normalize(query);
  const shown = useMemo(
    () => sections.map(([title, groups]) => [title, q ? groups.filter((g) => normalize(`${g.label?.fr ?? ''} ${g.label?.en ?? ''} ${title}`).includes(q)) : groups] as [string, VariantGroup[]]),
    [sections, q],
  );
  const visibleGroups = useMemo(() => shown.flatMap(([, groups]) => groups), [shown]);

  const baseKeyOf = (g: VariantGroup) => neutralKey((g.variants.find((x) => x.gender !== 'f') ?? g.variants[0]!).key);
  const savePick = (g: VariantGroup, p: DexPick) => {
    const bk = baseKeyOf(g);
    selection.replaceVariant(bk, p.combos.map((c) => ({ variantKey: bk, gender: c.sex, shiny: c.shiny, tag: '' })));
  };
  const toggleTick = (g: VariantGroup) => {
    const bk = baseKeyOf(g);
    const was = picksMap.has(bk);
    feedback(was ? 'untick' : 'tick');
    if (was) selection.removeVariant(bk);
    else savePick(g, defaultPick(g, gender, effectiveShiny));
  };
  const toggleBatch = (groups: VariantGroup[]) => {
    const allPicked = groups.every((g) => picksMap.has(baseKeyOf(g)));
    feedback(allPicked ? 'untick' : 'tick');
    if (allPicked) {
      for (const g of groups) selection.removeVariant(baseKeyOf(g));
    } else {
      const batch = groups.flatMap((g) => {
        const bk = baseKeyOf(g);
        if (picksMap.has(bk)) return [];
        return defaultPick(g, gender, effectiveShiny).combos.map((co) => ({ variantKey: bk, gender: co.sex, shiny: co.shiny, tag: '' as const }));
      });
      if (batch.length) selection.add(batch);
    }
  };
  const isAlcremie = dex === 869;
  const isAlcremieMatrix = isAlcremie && alcremieView === 'matrix';
  const isVivillon = dex === 666;
  const isVivillonAtlas = isVivillon && vivillonView === 'atlas';
  const isSpecialExplorer = isAlcremieMatrix || isVivillonAtlas;
  const alcremieGroupsByKey = useMemo(() => {
    const map = new Map<string, VariantGroup>();
    if (dex !== 869 && dex !== 666) return map;
    for (const [, groups] of sections) {
      for (const g of groups) {
        const k = g.variants[0]?.kind;
        if (k === 'base' || k === 'form') map.set(baseKeyOf(g), g);
      }
    }
    return map;
  }, [dex, sections]);
  const selectedKeySet = useMemo(() => new Set(picksMap.keys()), [picksMap]);
  const rawCream = searchParams.get('cream');
  const rawSweet = searchParams.get('sweet');
  const initialCream = isCreamId(rawCream) ? rawCream : undefined;
  const initialSweet = isSweetId(rawSweet) ? rawSweet : undefined;

  if (dataset.isPending) return <Spinner />;
  if (!idx || !species) return <Empty>{t.err_not_found}</Empty>;
  const prev = idx.speciesByDex.get(dex - 1);
  const next = idx.speciesByDex.get(dex + 1);
  const suffix = targetList ? `?to=${targetList.id}` : '';

  return (
    <>
      <TopBar
        title={
          hasTitleEgg ? (
            <button type="button" onClick={tapSpeciesEgg} className="text-left focus-visible:outline-none">
              <span className="tnum mr-2 opacity-60">#{dex}</span>{' '}{localized(species.name, lang)}
            </button>
          ) : (
            <span className="inline-flex items-baseline gap-2">
              <span><span className="tnum mr-2 opacity-60">#{dex}</span>{' '}{localized(species.name, lang)}</span>
              {dex === 201 && team === 'hooh' && !unownScript && (
                <UnownText text={localized(species.name, lang)} size={15} className="hidden opacity-80 sm:inline-block" decorative />
              )}
            </span>
          )
        }
        back
        actions={
          <div className="flex items-center">
            {prev && <Link to={`/dex/${prev.dex}${suffix}`} className="tnum px-2 py-2 text-sm font-semibold text-ink-2" aria-label={localized(prev.name, lang)}>‹ {prev.dex}</Link>}
            {next && <Link to={`/dex/${next.dex}${suffix}`} className="tnum px-2 py-2 text-sm font-semibold text-ink-2" aria-label={localized(next.name, lang)}>{next.dex} ›</Link>}
            <PageTourButton page="dex" />
          </div>
        }
      />
      <main className="mx-auto max-w-6xl px-3 pb-28 sm:px-5">
        {targetList && (
          <div className="mb-3 space-y-1.5 rounded-xl bg-go-soft px-3 py-2 text-xs font-semibold text-go-ink">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{t.adding_to_banner(targetList.name)}</span>
              <button
                type="button"
                aria-pressed={prefs.oneTap}
                onClick={() => setPrefs({ oneTap: !prefs.oneTap })}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition ${prefs.oneTap ? 'bg-go text-white' : 'bg-card/85 text-go-ink'}`}
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" /></svg>
                {t.quick_add_one_tap}
              </button>
              <Link to={`/lists/${targetList.id}`} className="shrink-0 underline">{t.adding_to_back}</Link>
            </div>
            {oneTapActive && (
              <div className="pt-0.5">
                <AddPresetsBar compact />
              </div>
            )}
          </div>
        )}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {species.types.map((ty) => (
            <TypeBadge key={ty} type={ty} />
          ))}
          {species.rarity !== 'normal' && <Badge tone="muted">{t[`rarity_${species.rarity}`]}</Badge>}
          {!species.released && <Badge tone="datamined">{t.unreleased_species}</Badge>}
          {species.shinyReleased === false && <Badge tone="muted">{t.no_shiny}</Badge>}
          {idx.pvpByKey.has(String(dex)) && (
            <Link to={`/pvp/${dex}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-sm font-semibold text-ink-2 hover:border-ink-3">
              <LeagueIcon league="great" size={16} />
              PvP
            </Link>
          )}
          {dex === 201 && team === 'hooh' && (
            <Chip
              active={unownScript}
              onClick={() => setUnownScript((v) => !v)}
              aria-label={lang === 'fr' ? 'Basculer la page en écriture Zarbi' : 'Switch page to Unown script'}
              className="min-h-8 px-2.5 text-xs"
            >
              <UnownText text="AZ" size={14} decorative />
              <span>{lang === 'fr' ? 'Écriture Zarbi' : 'Unown script'}</span>
            </Chip>
          )}
          {/* Right side: cry (unless every form has its own below), optional ♂/♀ art toggle, normal / shiny switch, and multi-select when several variants exist. */}
          <span className="ml-auto flex flex-wrap items-center gap-1.5">
            {!perFormCries && (
              <CryButton
                dex={dex}
                name={localized(species.name, lang)}
                english={species.name.en}
                onPlay={handleCryPlay}
              />
            )}
            {hasFemaleArt && (
              <span className="inline-flex rounded-full bg-paper-2 p-0.5">
                {(['m', 'f'] as const).map((g) => {
                  const active = gender === g || (gender === 'all' && g === 'm');
                  return (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={active}
                      aria-label={g === 'm' ? t.male : t.female}
                      onClick={() => setGender(g)}
                      className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-full px-2 text-sm font-bold transition ${active ? 'jelly-on bg-ink text-paper shadow-sm' : 'text-ink-3 hover:text-ink'}`}
                    >
                      {g === 'm' ? '♂' : '♀'}
                    </button>
                  );
                })}
              </span>
            )}
            <span className="inline-flex rounded-full bg-paper-2 p-0.5">
              {([false, true] as const).map((s) => (
                <button
                  key={String(s)}
                  type="button"
                  aria-pressed={effectiveShiny === s}
                  onClick={() => {
                    if (oneTapActive) setPrefs({ version: s ? 'shiny' : 'normal' });
                    else setShiny(s);
                  }}
                  className={`inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-full px-3 text-sm font-semibold transition ${effectiveShiny === s ? 'jelly-on bg-ink text-paper shadow-sm' : 'text-ink-3 hover:text-ink'}`}
                >
                  {s && <Sparkle className={effectiveShiny ? 'text-shiny' : ''} />}
                  {s ? t.shiny : t.normal}
                </button>
              ))}
            </span>
            {total > 1 && (
              <Chip active={multi} onClick={() => setMulti((m) => !m)} aria-label={t.multi_select} className="min-h-8 px-2.5 text-xs">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="m8 12 3 3 5-6" /></svg>
                {t.multi_short}
                {picksMap.size > 0 && <span className="tnum rounded-full bg-go px-1.5 text-[11px] font-bold leading-4 text-white">{picksMap.size}</span>}
              </Chip>
            )}
          </span>
        </div>

        <LiveNowCard dex={dex} />
        {dex === 686 ? (
          <div onClick={tapSpeciesEgg}>
            <EvolutionCard dex={dex} />
          </div>
        ) : (
          <EvolutionCard dex={dex} />
        )}
        {dex === 868 && <AlcremieMiniGuide idx={idx} shiny={effectiveShiny} targetListId={targetList?.id} />}
        {(dex === 664 || dex === 665) && <VivillonMiniGuide />}
        <JohtoScrollCard dex={dex} />
        <JohtoSpeciesStep dex={dex} />
        <SinnohEntrySpark dex={dex} />
        <SinnohQuestCard dex={dex} compact />
        <SinnohSpeciesStep dex={dex} />
        <UnovaEntrySpark dex={dex} />
        <UnovaQuestCard dex={dex} compact />
        <UnovaSpeciesStep dex={dex} />
        <JohtoEchoCard dex={dex} idx={idx} shiny={effectiveShiny} targetListId={targetList?.id} />

        {multi && visibleGroups.length > 0 && (
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-ink-3">
            <span className="flex-1">{t.multi_hint}</span>
            <button
              type="button"
              className="shrink-0 text-sky"
              onClick={() => {
                const batch = visibleGroups.flatMap((g) => {
                  const bk = baseKeyOf(g);
                  if (picksMap.has(bk)) return [];
                  return defaultPick(g, gender, effectiveShiny).combos.map((co) => ({ variantKey: bk, gender: co.sex, shiny: co.shiny, tag: '' as const }));
                });
                if (batch.length) selection.add(batch);
              }}
            >
              {t.select_all_visible}
            </button>
            <button type="button" className="shrink-0 text-ink-3" onClick={() => selection.clear()}>{t.clear}</button>
          </div>
        )}

        {(long || isAlcremie || isVivillon) && (
          <div className="mb-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {isAlcremie && (
                <span className="inline-flex rounded-full bg-paper-2 p-0.5" role="group" aria-label={t.alcremie_view_label}>
                  {(['matrix', 'grid'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={alcremieView === mode}
                      onClick={() => setAlcremieView(mode)}
                      className={`inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition ${alcremieView === mode ? 'jelly-on bg-ink text-paper shadow-sm' : 'text-ink-3 hover:text-ink'}`}
                    >
                      {mode === 'matrix' ? t.alcremie_view_matrix : t.alcremie_view_grid}
                    </button>
                  ))}
                </span>
              )}
              {isVivillon && (
                <span className="inline-flex rounded-full bg-paper-2 p-0.5" role="group" aria-label={t.vivillon_view_label}>
                  {(['atlas', 'grid'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={vivillonView === mode}
                      onClick={() => setVivillonView(mode)}
                      className={`inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition ${vivillonView === mode ? 'jelly-on bg-ink text-paper shadow-sm' : 'text-ink-3 hover:text-ink'}`}
                    >
                      {mode === 'atlas' ? t.vivillon_view_atlas : t.alcremie_view_grid}
                    </button>
                  ))}
                </span>
              )}
              <input
                type="search"
                placeholder={isAlcremieMatrix ? t.alcremie_search_placeholder : isVivillonAtlas ? t.vivillon_search_pattern : t.variant_search}
                aria-label={isAlcremieMatrix ? t.alcremie_search_placeholder : isVivillonAtlas ? t.vivillon_search_pattern : t.variant_search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-h-11 min-w-[200px] flex-1 rounded-xl border border-field bg-card px-3 text-[16px] placeholder:text-ink-3 focus:border-sky"
              />
            </div>
            {long && !isSpecialExplorer && (
              <nav className="flex gap-2 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:overflow-visible" aria-label={t.sections}>
                {shown.map(([title, groups], i) =>
                  groups.length ? (
                    <a key={title} href={`#section-${i}`} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-line bg-card px-3 text-sm font-semibold text-ink-2">
                      {title} <span className="tnum font-normal text-ink-3">{groups.length}</span>
                    </a>
                  ) : null,
                )}
              </nav>
            )}
          </div>
        )}
        {isAlcremieMatrix && (
          <AlcremieMatrix
            idx={idx}
            groupsByKey={alcremieGroupsByKey}
            shiny={effectiveShiny}
            variantStatus={variantStatus}
            multi={multi}
            selectedKeys={selectedKeySet}
            quickMode={oneTapActive}
            searchQuery={query}
            initialCream={initialCream}
            initialSweet={initialSweet}
            onAdd={(gr) => (multi ? toggleTick(gr) : oneTapActive ? void quickToggleTarget(gr) : setAdding(gr))}
            onToggleBatch={toggleBatch}
            onManage={isManager && !multi ? setManaging : undefined}
          />
        )}
        {isVivillonAtlas && (
          <VivillonDexExplorer
            idx={idx}
            groupsByKey={alcremieGroupsByKey}
            shiny={effectiveShiny}
            variantStatus={variantStatus}
            multi={multi}
            selectedKeys={selectedKeySet}
            searchQuery={query}
            onAdd={(gr) => (multi ? toggleTick(gr) : oneTapActive ? void quickToggleTarget(gr) : setAdding(gr))}
            onManage={isManager && !multi ? setManaging : undefined}
          />
        )}
        {q && !isSpecialExplorer && shown.every(([, g]) => g.length === 0) && <Empty>{t.nothing_here}</Empty>}
        {shown.map(([title, groups], i) =>
          groups.length && (!isSpecialExplorer || (title !== t.normal && title !== t.filter_forms)) ? (
            <section key={title} id={`section-${i}`} className="mb-5 scroll-mt-20">
              <h2 className="mb-2 text-base font-bold">{title} <span className="tnum font-normal text-ink-3">{groups.length}</span></h2>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                {groups.map((g) => {
                  const baseKey = baseKeyOf(g);
                  return (
                    <li key={g.id}>
                      <VariantCard
                        idx={idx}
                        species={species}
                        group={g}
                        shiny={effectiveShiny}
                        gender={gender}
                        showCry
                        forceFormCry={perFormCries}
                        onCryPlay={handleCryPlay}
                        selectable={multi}
                        selected={picksMap.has(baseKey)}
                        pick={picksMap.get(baseKey)}
                        onPick={(p) => savePick(g, p)}
                        inCollection={variantStatus.get(baseKey) ?? false}
                        quickMode={oneTapActive}
                        onAdd={(gr) => (multi ? toggleTick(gr) : oneTapActive ? void quickToggleTarget(gr) : setAdding(gr))}
                        onManage={isManager && !multi ? setManaging : undefined}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null,
        )}
        {variants.some((v) => v.datamined) && <p className="text-xs text-ink-3">{t.datamined_hint}</p>}
        {isManager && hiddenGroups.length > 0 && (
          <details className="card mt-4 border-berry/35 p-3">
            <summary className="cursor-pointer text-sm font-bold text-berry">
              {t.variant_hidden_title(hiddenGroups.length)}
            </summary>
            <ul className="mt-2.5 space-y-2">
              {hiddenGroups.map(({ key, keys, sample }) => {
                const img = sample.meta?.img;
                const src = img ? (/^https?:\/\//.test(img) ? img : `${idx.ds.assetBase}${img}`) : null;
                const label = localized(sample.label ?? sample.meta?.label, lang) || t.normal;
                return (
                  <li key={key} className="flex items-center gap-2.5 rounded-xl border border-line bg-paper/60 p-2">
                    {src && <img src={src} alt="" width={40} height={40} loading="lazy" className="h-10 w-10 shrink-0 object-contain opacity-75" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{label}</p>
                      <p className="truncate font-mono text-[11px] text-ink-3">{key}</p>
                    </div>
                    <Button
                      tone="quiet"
                      className="min-h-8 shrink-0 px-2.5 text-xs"
                      disabled={bulkOverride.isPending}
                      onClick={async () => {
                        await bulkOverride.mutateAsync({ keys, hidden: null });
                        toast(t.variant_restored);
                      }}
                    >
                      {t.variant_restore}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
        {dex === 10 && <ViridianNotebook />}
        <div className="mt-4 flex items-center justify-between gap-2">
          {me.data ? (
            <button type="button" onClick={() => setReporting(true)} className="text-sm font-semibold text-ink-3 underline hover:text-ink-2">{t.report_button}</button>
          ) : (
            <span />
          )}
          {dex === 999 && <GimmighoulCoinClicker />}
          {dex === 10 && <ViridianLeafTrigger />}
          {dex === 201 && <JohtoTabletTrigger dex={dex} />}
          {dex === 386 && (
            <button
              type="button"
              onClick={openBirthIsland}
              aria-label={t.deoxys_triangle_label}
              title={t.deoxys_triangle_label}
              className="group relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-500/40 bg-slate-950/90 shadow-[0_0_14px_rgba(239,68,68,0.3)] transition hover:scale-110 hover:border-red-400 hover:shadow-[0_0_22px_rgba(239,68,68,0.6)] active:scale-95"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="egg-deoxys-tri transition-transform duration-300 group-hover:-translate-y-0.5">
                <polygon points="12,3 22,20 2,20" fill="#18181f" stroke="#ef4444" strokeWidth="1.8" strokeLinejoin="round" />
                <polygon points="12,8 17.5,17.5 6.5,17.5" fill="#7f1d1d" opacity="0.9" />
              </svg>
            </button>
          )}
        </div>
      </main>

      <AddToListSheet
        idx={idx}
        group={adding}
        initialShiny={effectiveShiny}
        targetListId={targetList?.id}
        defaultTag={targetList && targetDefaultTag ? targetDefaultTag : undefined}
        onClose={() => setAdding(null)}
      />
      <ReportSheet open={reporting} onClose={() => setReporting(false)} groups={sections.flatMap(([title, g]) => g.map((x) => ({ key: x.variants[0]!.key, label: x.label ? localized(x.label, lang) : title })))} />
      {isManager && <ManagerSheet idx={idx} group={managing} onClose={() => setManaging(null)} />}
    </>
  );
}

/** Shows where this Pokémon is currently obtainable in Pokémon GO (raids, eggs, research, Team GO Rocket, active events). */
function LiveNowCard({ dex }: { dex: number }) {
  const t = useT();
  const { lang } = useLang();
  const idx = useDataset().data;
  const raids = useRaids();
  const events = useEvents();
  const eggs = useEggs();
  const research = useResearch();
  const rockets = useRockets();
  const eventSpawns = useEventSpawns();

  const items = useMemo(
    () =>
      liveAppearancesOf(dex, {
        raids: raids.data,
        events: events.data,
        eggs: eggs.data,
        research: research.data,
        rockets: rockets.data,
        eventSpawns: eventSpawns.data,
      }),
    [dex, raids.data, events.data, eggs.data, research.data, rockets.data, eventSpawns.data],
  );
  if (!items.length) return null;

  const labelOf = (a: (typeof items)[number]) => {
    if (a.kind === 'raid') return t.live_raid(a.detail);
    if (a.kind === 'egg') return t.live_egg(a.detail);
    if (a.kind === 'research') return t.live_research;
    if (a.kind === 'rocket') return t.live_rocket(rocketName(a.detail, lang, (ty) => typeName(ty, lang)));
    return t.live_event(eventTitle(a.detail, idx?.speciesByDex, lang));
  };

  return (
    <section aria-label={t.live_now_title} className="card mb-4 border-sky/40 bg-sky/5 p-3">
      <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-sky">{t.live_now_title}</h2>
      <div className="flex flex-wrap gap-1.5">
        {items.map((a) => (
          <Link
            key={`${a.kind}|${a.detail}`}
            to={a.to}
            className="inline-flex min-h-8 items-center gap-1 rounded-full bg-card px-2.5 text-xs font-semibold text-ink shadow-sm ring-1 ring-line transition hover:border-sky hover:text-sky"
          >
            {labelOf(a)}
            <span aria-hidden="true" className="opacity-50">›</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** A player tells the managers something is off on this page: which form, what kind of mistake, a few words. */
function ReportSheet({ open, onClose, groups }: { open: boolean; onClose: () => void; groups: { key: string; label: string }[] }) {
  const t = useT();
  const toast = useToast();
  const [key, setKey] = useState('');
  const [kind, setKind] = useState<'name' | 'released' | 'gender' | 'picture' | 'other'>('name');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const chosen = key || groups[0]?.key || '';
  const send = async () => {
    setSending(true);
    try {
      await api('/reports', { body: { variantKey: neutralKey(chosen), kind, message: message.trim() || undefined } });
      toast(t.report_sent);
      setMessage('');
      onClose();
    } catch {
      toast(t.err_generic);
    } finally {
      setSending(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t.report_title}>
      {open && (
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-2">{t.report_variant}</span>
            <select value={chosen} onChange={(e) => setKey(e.target.value)} className="min-h-11 w-full rounded-xl border border-field bg-card px-3 text-[16px] text-ink">
              {groups.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
            </select>
          </label>
          <div>
            <p className="mb-1 text-sm font-medium text-ink-2">{t.report_kind}</p>
            <div className="flex flex-wrap gap-1.5">
              {(['name', 'released', 'gender', 'picture', 'other'] as const).map((k) => <Chip key={k} active={kind === k} onClick={() => setKind(k)}>{t.report_kinds[k]}</Chip>)}
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-2">{t.report_message}</span>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={300} rows={3} className="w-full rounded-xl border border-field bg-card px-3 py-2 text-[16px]" />
          </label>
          <Button tone="primary" className="w-full" disabled={sending || !chosen} onClick={send}>{t.report_send}</Button>
        </div>
      )}
    </Sheet>
  );
}
