/** One event's infographic: bonuses, featured Pokémon, raids, research… with its exports. */

import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { bonusFr, eventLabelFr, eventTextFr, eventTitle, inferRaidTier, promoTextFr, researchTaskFr, type ResearchReward, raidBossSummary, type EventBonusItem, type EventDetailMon, type HuntSource, type RaidDifficultyTier, type RichGameEvent, type ToolPokemon } from '@mydexpogo/shared';
import { useMe } from '../../lib/auth.js';
import { useDataset } from '../../lib/dataset.js';
import { useHouseFixes } from '../../lib/houseFixes.js';
import { exportEventIcs } from '../../lib/eventIcal.js';
import { exportEventInfographicPdf, moveNameLocalized, renderEventInfographicImage, resolveHeroMon } from '../../lib/eventInfographicExport.js';
import { fallbackBonusIcon, resolveBonusIcon } from '../../lib/bonusIcons.js';
import { useLang, useT } from '../../lib/i18n.js';
import { countdownOf, dexFromImage, formatHours, sourceSite, formatLocationBadge, isLocalEvent, liveName, splitLiveLabel } from '../../lib/live.js';
import { canCopyPicture, canSharePictures, copyPicture, downloadBlob, sharePictures } from '../../lib/shareImage.js';
import { safeHttpUrl } from '../../lib/safeUrl.js';
import { useTools } from '../../lib/tools.js';
import { useFromImage, useMissingHunts } from '../GameTools.js';
import { Sparkle } from '../Sprite.js';
import { useToast } from '../toast.js';
import { TypeBadge } from '../TypeBadge.js';
import { Badge, Button, Sheet, buttonClass } from '../ui.js';
import { TEMPLATE_THEMES } from '../EventInfographic.js';
import { DateTiles, raidSourceOf } from './shared.js';
import { FixMonSheet, FixTextSheet, type MonToFix, type TextToFix } from './FixSheets.js';
import { FixGuideLink, FixGuideSheet } from './FixGuide.js';

/** Background pictures shown before "See the N others". */
const PICTURES_SHOWN = 6;

/** Full multi-section visual infographic sheet tailored to the event's template. */
export function EventInfographicSheet({
  event,
  loadingDetails = false,
  now,
  onClose,
  onPickCounter,
}: {
  event: RichGameEvent | null;
  loadingDetails?: boolean;
  now: number;
  onClose: () => void;
  onPickCounter: (m: EventDetailMon, resolved?: ToolPokemon | null, tier?: RaidDifficultyTier) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const idx = useDataset().data;
  const tools = useTools();
  const fromImage = useFromImage(tools.data);
  const { matchOf } = useMissingHunts();
  const [exporting, setExporting] = useState<'image' | 'pdf' | 'copy' | 'share' | null>(null);
  const me = useMe();
  const isManager = me.data?.role === 'manager' || me.data?.role === 'admin';
  const [guideOpen, setGuideOpen] = useState(false);
  // Managers' correction mode: every source text and Pokémon of the sheet can be tapped to fix it.
  const [fixing, setFixing] = useState(false);
  const [textToFix, setTextToFix] = useState<TextToFix | null>(null);
  const [monToFix, setMonToFix] = useState<MonToFix | null>(null);
  // Background groups shown whole (a stamp rally has a picture per Pokémon Center).
  const [allPictures, setAllPictures] = useState<Set<number>>(new Set());
  useHouseFixes();

  // Reset per-sheet UI state whenever another event is opened.
  useEffect(() => {
    setFixing(false);
    setTextToFix(null);
    setMonToFix(null);
    setGuideOpen(false);
    setAllPictures(new Set());
  }, [event?.eventID]);

  if (!event) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const ctx = { eventId: event.eventID };
  const species = idx?.speciesByDex;
  /** A source text as shown (managers' fix, else the rules); in correction mode, a button to fix it. */
  const tx = (raw: string | null | undefined, translate: (raw: string) => string): ReactNode => {
    if (!raw) return null;
    const shown = translate(raw);
    if (!fixing) return shown;
    return (
      <button
        type="button"
        onClick={() => setTextToFix({ raw, eventId: event.eventID, translate })}
        className="rounded-md text-left underline decoration-sky decoration-dashed decoration-2 underline-offset-4 hover:bg-sky/10"
      >
        {shown}
      </button>
    );
  };
  const bonusTx = (raw: string) => tx(raw, (r) => bonusFr(r, species, lang, ctx, moveNames));
  const labelTx = (raw: string) => tx(raw, (r) => eventLabelFr(r, lang, species, moveNames, ctx));
  const textTx = (raw: string | null | undefined) => tx(raw, (r) => eventTextFr(r, species, lang, moveNames, ctx));
  /** A research reward: its picture and words (an encounter by the Pokémon's name, an item in French). */
  const rewardChip = (reward: ResearchReward, key?: number) => {
    const words = reward.mon && reward.image ? splitLiveLabel(liveName(reward.label, reward.image, idx, lang)).main : tx(reward.label, (r) => promoTextFr(r, species, lang, ctx));
    const rewardImg = reward.mon ? reward.image : resolveBonusIcon(reward.image, reward.label);
    return (
      <span key={key} className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${reward.mon ? 'bg-go-soft text-go-ink' : 'bg-card text-ink-2'}`}>
        {rewardImg && <img src={rewardImg} alt="" width={20} height={20} loading="lazy" className="h-5 w-5 object-contain" />}
        {words}
      </span>
    );
  };

  const theme = TEMPLATE_THEMES[event.template];
  const title = eventTitle(event.name, idx?.speciesByDex, lang, ctx);
  const cd = countdownOf(event, lang, now);
  const freeBonuses = event.bonuses.filter((b) => !b.paid);
  const deluxeBonuses = event.bonuses.filter((b) => b.paid);
  const moveNames = tools.data?.moveNames;
  const hasHeroShowcase = (event.template === 'max' || event.template === 'spotlight' || event.template === 'raid_day') && event.featured.length > 0;
  const hasStructured =
    hasHeroShowcase ||
    event.bonuses.length > 0 ||
    event.highlights.length > 0 ||
    event.spawnGroups.length > 0 ||
    !!event.incenseGroups?.length ||
    event.raidGroups.length > 0 ||
    event.eggGroups.length > 0 ||
    event.research.length > 0 ||
    !!event.researchLines?.length ||
    event.moves.length > 0 ||
    !!event.goPass ||
    !!event.ticket;
  const heroImages = new Set(event.featured.map((m) => m.image));
  const hideDuplicateRaidGroup =
    hasHeroShowcase &&
    event.template === 'raid_day' &&
    event.raidGroups.length === 1 &&
    !event.raidGroups[0]!.hours &&
    event.raidGroups[0]!.mons.length > 0 &&
    event.raidGroups[0]!.mons.every((m) => heroImages.has(m.image));
  const hasContentBesidesResearch =
    hasHeroShowcase ||
    event.bonuses.length > 0 ||
    event.spawnGroups.length > 0 ||
    event.raidGroups.length > 0 ||
    event.eggGroups.length > 0;

  const exportEvent = async (kind: 'image' | 'pdf' | 'copy' | 'share') => {
    setExporting(kind);
    try {
      if (kind === 'pdf') {
        await exportEventInfographicPdf(event, idx, lang, t, tools.data);
        toast(t.events_export_saved_pdf);
      } else {
        const { blob, filename } = await renderEventInfographicImage(event, idx, lang, t, tools.data);
        if (kind === 'image') {
          downloadBlob(blob, filename);
          toast(t.events_export_saved_img);
        } else if (kind === 'copy') {
          await copyPicture(blob);
          toast(t.image_copied);
        } else {
          const res = await sharePictures([blob], [filename], title);
          if (res === 'needs-gesture') {
            downloadBlob(blob, filename);
            toast(t.events_export_saved_img);
          }
        }
      }
    } catch {
      toast(t.err_generic);
    } finally {
      setExporting(null);
    }
  };

  const highlightBadge = (kind: RichGameEvent['highlights'][number]['kind']) => {
    switch (kind) {
      case 'debut': return t.events_debut;
      case 'shiny': return `✨ ${t.events_new_shiny}`;
      case 'background': return `🎴 ${t.events_special_bg}`;
      case 'move': return `💥 ${t.events_new_move}`;
      case 'super_max': return `⚡ ${t.events_super_max}`;
      case 'evolution': return `🧬 ${t.events_evo_req}`;
      default: return t.events_highlights;
    }
  };

  const renderMonTile = (m: EventDetailMon, src: HuntSource, asCounter = false, raidTier?: RaidDifficultyTier) => {
    const match = matchOf(m.image, m.name, src, m.canBeShiny);
    const dex = dexFromImage(m.image);
    const label = liveName(m.name, m.image, idx, lang);
    const { main, form } = splitLiveLabel(label);
    const toolMon = asCounter && tools.data ? (fromImage(m.image, m.name) ?? tools.data.pokemon.find((p) => p.dex === dex && !p.mega)) : undefined;
    const raidInfo = asCounter && raidTier && toolMon && tools.data ? raidBossSummary(tools.data, toolMon, raidTier, idx?.ds.pvp?.cpm) : null;
    const widthCls = raidInfo ? 'w-[5.7rem]' : 'w-[4.8rem]';
    const content = (
      <span className="flex flex-col items-center text-center">
        <span className="relative">
          <img src={m.image} alt="" width={52} height={52} loading="lazy" className="h-[52px] w-[52px] object-contain" />
          {m.canBeShiny && <Sparkle className="absolute -right-1 top-0 text-shiny" />}
          {match === 'exact' && <span className="absolute -left-1 top-0 rounded-full bg-go px-1 text-[8px] font-bold leading-3.5 text-white" title={t.game_wanted_badge}>★</span>}
          {match === 'maybe' && <span className="absolute -left-1 top-0 rounded-full bg-amber-500 px-1 text-[9px] font-black leading-3.5 text-slate-950" title={t.game_maybe_badge}>?</span>}
          {asCounter && <span className="absolute -bottom-0.5 -right-1 rounded-full bg-card/90 px-0.5 text-[11px] leading-none shadow-sm" aria-hidden="true">⚔️</span>}
        </span>
        {/* Under the picture, not over it. */}
        {m.newShiny && <span className="mt-0.5 whitespace-nowrap rounded-full bg-amber-400 px-1.5 text-[11px] font-bold leading-4 text-slate-950">✨ {t.new_badge}</span>}
        <span className={`mt-1 line-clamp-1 ${widthCls} text-[11px] font-semibold leading-tight`}>{main}</span>
        {form && <span className={`line-clamp-2 ${widthCls} text-[11px] font-medium leading-tight text-sky`}>{form}</span>}
        {raidInfo && (
          <span className={`tnum mt-0.5 flex flex-col items-center ${widthCls} text-[11px] leading-tight text-ink-2`}>
            <span>
              💯 <strong className="text-ink">{raidInfo.cp20}</strong> · 🌤️{raidInfo.cp25}
            </span>
            <span className="text-ink-3">
              👥 {raidInfo.recommendedPlayers === 1 ? t.raid_players_solo : t.raid_players_range(raidInfo.minPlayers, raidInfo.recommendedPlayers)}
            </span>
          </span>
        )}
      </span>
    );
    const cls = `rounded-xl p-1 transition hover:bg-paper-2 ${
      match === 'exact' ? 'bg-go-soft/55 ring-2 ring-go/70' : match === 'maybe' ? 'bg-amber-500/12 ring-2 ring-amber-500/65' : ''
    }`;
    if (fixing) {
      return (
        <button key={m.image} type="button" onClick={() => setMonToFix({ image: m.image, name: m.name })} className={`${cls} outline-dashed outline-2 outline-sky/60`}>
          {content}
        </button>
      );
    }
    if (asCounter) {
      return (
        <button key={m.image} type="button" onClick={() => onPickCounter(m, toolMon, raidTier)} className={cls} title={t.counters_title(label)}>
          {content}
        </button>
      );
    }
    return dex ? (
      <Link key={m.image} to={`/dex/${dex}`} onClick={onClose} className={cls}>
        {content}
      </Link>
    ) : (
      <span key={m.image} className={cls}>{content}</span>
    );
  };

  const renderBonusList = (items: EventBonusItem[]) => {
    // Group bonuses by optional group label (e.g. "Palier 1 · Rang 10", or extended time window).
    const grouped = new Map<string, EventBonusItem[]>();
    for (const b of items) {
      const k = b.group ?? '';
      (grouped.get(k) ?? grouped.set(k, []).get(k)!).push(b);
    }
    return (
      <div className="space-y-2.5">
        {[...grouped.entries()].map(([group, list]) => (
          <div key={group || '_main'}>
            {group && (
              <div className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-paper-2 px-2 py-0.5 text-[11px] font-bold text-ink-2">
                {labelTx(group)}
              </div>
            )}
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {list.map((b, i) => {
                const iconSrc = resolveBonusIcon(b.image, b.text);
                const fallbackSrc = fallbackBonusIcon(b.text);
                return (
                  <li key={i} className={`flex items-center gap-2 rounded-xl border p-2 text-xs ${b.paid ? 'border-amber-400/50 bg-shiny-soft/25' : 'border-line bg-paper-2/40'}`}>
                    {iconSrc ? (
                      <img
                        src={iconSrc}
                        alt=""
                        width={24}
                        height={24}
                        loading="lazy"
                        className="h-6 w-6 shrink-0 object-contain"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (fallbackSrc && img.getAttribute('src') !== fallbackSrc) {
                            img.src = fallbackSrc;
                          } else {
                            img.style.display = 'none';
                          }
                        }}
                      />
                    ) : (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-go-soft text-xs font-bold text-go-ink">★</span>
                    )}
                    <span className="min-w-0 flex-1 font-medium leading-snug">{bonusTx(b.text)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    );
  };

  return (
    <Sheet open={!!event} onClose={onClose} title={title}>
      <div className="space-y-4">
        {isManager && (
          <div className={`flex items-center gap-2 rounded-xl p-2 ${fixing ? 'bg-sky/10 ring-2 ring-sky/40' : 'bg-paper-2/60'}`}>
            <p className="min-w-0 flex-1 text-xs text-ink-2">
              {fixing ? t.fix_mode_hint : t.fix_mode_offer}
              <FixGuideLink onOpen={() => setGuideOpen(true)} className="mt-0.5 block" />
            </p>
            <Button tone={fixing ? 'primary' : 'quiet'} className="min-h-9 shrink-0 text-sm" aria-pressed={fixing} onClick={() => setFixing((v) => !v)}>
              {fixing ? t.fix_mode_done : `✏️ ${t.fix_mode}`}
            </Button>
          </div>
        )}
        {/* Hero infographic banner */}
        <div className="relative overflow-hidden rounded-2xl p-4 text-white shadow-md" style={{ background: theme.heroBg }}>
          {event.image && !event.image.includes('default') && (
            <img src={event.image} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-luminosity" />
          )}
          <div className="relative flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${theme.pillClass}`}>
                  {event.eventType === 'raid-hour' ? '⏰' : theme.icon}{' '}
                  {event.eventType === 'raid-hour'
                    ? (lang === 'fr' ? 'Heure de Raids' : 'Raid Hour')
                    : (t.events_templates[event.template] ?? event.heading)}
                </span>
                {(event.location || isLocalEvent(event)) && (
                  <span className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full bg-amber-400/25 px-2 py-0.5 text-[11px] font-bold text-amber-100 ring-1 ring-amber-300/45">
                    📍 {formatLocationBadge(event.location, lang) ?? t.weekly_local_badge}
                  </span>
                )}
                {cd && (
                  <span className="tnum rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-bold">
                    {cd.kind === 'ends' ? t.countdown_ends_in(cd.text) : t.countdown_starts_in(cd.text)}
                  </span>
                )}
              </div>
              <h2 className="mt-1.5 text-lg font-black leading-tight">{tx(event.name, (r) => eventTitle(r, species, lang, ctx))}</h2>
              {event.summary && (!hasStructured || fixing) && (
                <p className="mt-1 text-xs leading-relaxed text-white/85">{textTx(event.summary)}</p>
              )}
            </div>
            <DateTiles start={event.start} end={event.end} lang={lang} ongoingLabel={isLocalEvent(event) && !event.end ? t.weekly_ongoing : undefined} />
          </div>

          {/* Max Battle / Spotlight / Raid Day centered hero showcase */}
          {hasHeroShowcase && (
            <div className="relative mt-3 flex flex-wrap items-center justify-center gap-4 rounded-xl bg-black/25 p-3">
              {event.featured.map((m) => {
                const hero = resolveHeroMon(event, m, idx, tools.data, lang);
                const isRaid = event.template === 'raid_day';
                const raidInfo =
                  isRaid && hero.counterTarget && tools.data
                    ? raidBossSummary(tools.data, hero.counterTarget, inferRaidTier(`${event.name} ${hero.label}`), idx?.ds.pvp?.cpm)
                    : null;
                return (
                  <div key={m.image} className="flex flex-col items-center text-center">
                    {fixing ? (
                      <button type="button" onClick={() => setMonToFix({ image: m.image, name: m.name })} className="relative rounded-xl outline-dashed outline-2 outline-white/70" aria-label={t.fix_mon_title}>
                        <img src={hero.image} alt={hero.label} width={96} height={96} className="h-[96px] w-[96px] object-contain drop-shadow-lg" />
                      </button>
                    ) : (
                      <div className="relative">
                        <img src={hero.image} alt={hero.label} width={96} height={96} className="h-[96px] w-[96px] object-contain drop-shadow-lg" />
                        {m.canBeShiny && <Sparkle className="absolute right-0 top-0 h-5 w-5 text-amber-300" />}
                      </div>
                    )}
                    <span className="mt-1 text-sm font-extrabold">{hero.label}</span>
                    {hero.types.length > 0 && (
                      <div className="mt-1 flex flex-wrap justify-center gap-1">
                        {hero.types.map((ty) => <TypeBadge key={ty} type={ty} small />)}
                      </div>
                    )}
                    {raidInfo && (
                      <div className="tnum mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-lg bg-black/35 px-2.5 py-1 text-[11px] font-medium text-white/90">
                        <span>
                          💯 {raidInfo.cpMin20}–<strong className="font-extrabold text-amber-200">{raidInfo.cp20}</strong> PC
                        </span>
                        <span className="text-white/40">·</span>
                        <span>
                          🌤️ {raidInfo.cpMin25}–<strong className="font-extrabold text-sky-200">{raidInfo.cp25}</strong>
                        </span>
                        <span className="text-white/40">·</span>
                        <span>
                          👥 {raidInfo.recommendedPlayers === 1 ? t.raid_players_solo : t.raid_players_range(raidInfo.minPlayers, raidInfo.recommendedPlayers)}
                        </span>
                      </div>
                    )}
                    <div className="mt-1.5 flex flex-wrap justify-center gap-1">
                      {m.newShiny && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-black text-slate-950">✨ {t.events_new_shiny}</span>}
                      {isRaid && (
                        <button
                          type="button"
                          onClick={() => onPickCounter(m, hero.counterTarget, raidInfo?.tier)}
                          className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          ⚔️ {t.tool_counters}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Subtle loading hint when fetching full infographic details for a calendar-only event */}
        {loadingDetails && (
          <p className="text-center text-xs text-ink-3">{t.events_loading_details}</p>
        )}

        {/* Visual highlights with Pokémon / backgrounds (Debut, New Shiny, Special Backgrounds…) */}
        {(() => {
          const visualHighlights = event.highlights
            .map((h, i) => ({ h, i }))
            .filter(({ h }) => (h.mons && h.mons.length > 0) || (h.pictures && h.pictures.length > 0));
          if (!visualHighlights.length) return null;
          return (
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-ink-3">{t.events_highlights}</h3>
              {visualHighlights.map(({ h, i }) => {
                const badgeLabel = highlightBadge(h.kind);
                const plainTitle = eventLabelFr(h.title, lang, species, moveNames, ctx);
                const badgeCore = badgeLabel.replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
                const showTitle = fixing || plainTitle.trim().toLowerCase() !== badgeCore;
                const hasRegionNote = !!h.text && /\b(?:hemisphere|h[eé]misph[eè]re|region|only in|exclusive to)\b/i.test(h.text);
                return (
                <div key={i} className="rounded-xl border border-line bg-paper-2/40 p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={h.kind === 'debut' || h.kind === 'shiny' ? 'shiny' : h.kind === 'super_max' ? 'datamined' : 'grass'}>
                      {badgeLabel}
                    </Badge>
                    {showTitle && <span className="text-xs font-bold">{labelTx(h.title)}</span>}
                  </div>
                  {h.pictures && h.pictures.length > 0 && (
                    // Special backgrounds and the Pokémon that can carry them, in one frame.
                    <div className="mt-2 space-y-2 rounded-xl border border-line bg-card p-2">
                      <div className="flex flex-wrap gap-2">
                        {(allPictures.has(i) ? h.pictures : h.pictures.slice(0, PICTURES_SHOWN)).map((pic) => (
                          <figure key={pic.image} className="w-24">
                            <img src={pic.image} alt="" width={96} height={96} loading="lazy" className="h-24 w-24 rounded-lg object-cover" />
                            {h.pictures!.length > 1 && <figcaption className="mt-0.5 line-clamp-2 text-[11px] font-semibold leading-tight text-ink-2">{pic.name}</figcaption>}
                          </figure>
                        ))}
                      </div>
                      {h.pictures.length > PICTURES_SHOWN && (
                        <button type="button" onClick={() => setAllPictures((s) => new Set(s).add(i))} aria-expanded={allPictures.has(i)} hidden={allPictures.has(i)} className="text-xs font-semibold text-sky underline-offset-2 hover:underline">
                          {t.events_bg_more(h.pictures.length - PICTURES_SHOWN)}
                        </button>
                      )}
                      {h.mons && h.mons.length > 0 && (
                        <div>
                          <p className="text-[11px] font-semibold text-ink-3">{t.events_bg_eligible}</p>
                          <div className="mt-1 flex flex-wrap gap-1.5">{h.mons.map((m) => renderMonTile(m, 'wild'))}</div>
                        </div>
                      )}
                    </div>
                  )}
                  {!h.pictures?.length && h.mons && h.mons.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {h.mons.map((m) => {
                        const ctxText = `${event.name} ${h.title} ${m.name}`;
                        const src: HuntSource =
                          event.template === 'raid_day'
                            ? /\bshadow\b/i.test(ctxText)
                              ? 'shadowRaid'
                              : /\bmega\b|primal/i.test(ctxText)
                                ? 'megaRaid'
                                : 'raid'
                            : 'wild';
                        return renderMonTile(m, src);
                      })}
                    </div>
                  )}
                  {h.text && (fixing || !h.mons?.length || hasRegionNote || !['debut', 'shiny', 'super_max'].includes(h.kind)) && (
                    <p className={`mt-1.5 text-xs leading-snug text-ink-2 ${fixing ? '' : 'line-clamp-2'}`}>{textTx(h.text)}</p>
                  )}
                </div>
                );
              })}
            </section>
          );
        })()}

        {/* Wild spawns & rotating GO Tour habitats (including dated sub-groups, Day 1 / Day 2, or double hours) */}
        {event.spawnGroups.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-ink-3">{t.events_spawns}</h3>
            {event.spawnGroups.map((g, i) => (
              <div key={i} className={`rounded-xl border p-2.5 ${g.paid ? 'border-fuchsia-400/45 bg-fuchsia-500/10' : 'border-line'}`}>
                {(g.label !== 'Spawns' || g.hours || g.paid) && (
                  <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-bold text-ink-2">
                    {g.label !== 'Spawns' && <span>{labelTx(g.label)}</span>}
                    {g.hours && <span className="font-normal text-ink-3">· {formatHours(g.hours, lang)}</span>}
                    {g.paid && <Badge tone="shiny">🎟️ {t.events_ticket_only}</Badge>}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">{g.mons.map((m) => renderMonTile(m, 'wild'))}</div>
              </div>
            ))}
          </section>
        )}

        {/* Incense encounters (GO Tour / GO Fest Unown & Legendary Incense spawns, free & ticket-only) */}
        {!!event.incenseGroups?.length && (
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-3">
              <img src="/icons/incense-icon.png" alt="" width={16} height={16} className="h-4 w-4 object-contain" />
              {t.events_incense}
            </h3>
            {event.incenseGroups.map((g, i) => (
              <div key={i} className={`rounded-xl border p-2.5 ${g.paid ? 'border-fuchsia-400/45 bg-fuchsia-500/10' : 'border-line'}`}>
                {(g.label !== 'Incense' || g.hours || g.paid) && (
                  <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-bold text-ink-2">
                    {g.label !== 'Incense' && <span>{labelTx(g.label)}</span>}
                    {g.hours && <span className="font-normal text-ink-3">· {formatHours(g.hours, lang)}</span>}
                    {g.paid && <Badge tone="shiny">🎟️ {t.events_ticket_only}</Badge>}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">{g.mons.map((m) => renderMonTile(m, 'wild'))}</div>
              </div>
            ))}
          </section>
        )}

        {/* Tiered Raids (1★, 3★, 5★, Mega, Shadow) — tap any boss for raid counters! */}
        {event.raidGroups.length > 0 && !hideDuplicateRaidGroup && (
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-ink-3">{t.events_raids}</h3>
            {event.raidGroups.map((g, i) => (
              <div key={i} className="rounded-xl border border-line p-2.5">
                <p className="mb-1.5 text-xs font-bold text-ink-2">
                  {labelTx(g.label)}
                  {g.hours && <span className="font-normal text-ink-3"> · {formatHours(g.hours, lang)}</span>}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {g.mons.map((m) => renderMonTile(m, raidSourceOf(g.label, m.name), true, inferRaidTier(`${g.label} ${m.name}`)))}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Eggs by distance */}
        {event.eggGroups.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-ink-3">{t.events_eggs}</h3>
            {event.eggGroups.map((g, i) => (
              <div key={i} className="rounded-xl border border-line p-2.5">
                <p className="mb-1.5 text-xs font-bold text-ink-2">{labelTx(g.label)}</p>
                <div className="flex flex-wrap gap-1.5">{g.mons.map((m) => renderMonTile(m, 'egg'))}</div>
              </div>
            ))}
          </section>
        )}

        {/* Field Research, and Timed / Special Research step by step */}
        {(event.research.length > 0 || event.researchNote || event.researchLines?.length) && (
          <section className="space-y-2">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-3">{t.events_research}</h3>
            {(() => {
              // Encounters told in the steps are not listed again below them.
              const inSteps = new Set((event.researchLines ?? []).flatMap((l) => l.steps.flatMap((st) => [...st.tasks.map((x) => x.reward?.image), ...st.rewards.map((r) => r.image)])));
              const loose = event.research.filter((m) => !inSteps.has(m.image));
              return (event.researchNote || loose.length > 0) && (
                <div className="rounded-xl border border-line p-2.5">
                  {loose.length > 0 && <div className="flex flex-wrap gap-1.5">{loose.map((m) => renderMonTile(m, 'research'))}</div>}
                  {event.researchNote && <p className={`${loose.length > 0 ? 'mt-2' : ''} text-xs text-ink-2`}>{textTx(event.researchNote)}</p>}
                </div>
              );
            })()}
            {event.researchLines?.map((line, li) => (
              <details key={li} open={li === 0 && !hasContentBesidesResearch} className="rounded-xl border border-line p-2.5">
                <summary className="flex cursor-pointer items-center gap-2 text-sm font-bold">
                  <span className="min-w-0 flex-1">{labelTx(line.title) || t.events_research}</span>
                  <span className="tnum shrink-0 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-ink-3">
                    {line.steps.length} {lang === 'fr' ? `étape${line.steps.length > 1 ? 's' : ''}` : `step${line.steps.length > 1 ? 's' : ''}`}
                  </span>
                </summary>
                {line.text && fixing && <p className="mt-1 text-xs leading-relaxed text-ink-2">{textTx(line.text)}</p>}
                <ol className="mt-2 space-y-2">
                  {line.steps.map((st, si) => (
                    <li key={si} className="rounded-lg bg-paper-2/40 p-2">
                      {st.name && <p className="mb-1 text-xs font-bold text-ink-2">{labelTx(st.name)}</p>}
                      <ul className="space-y-1">
                        {st.tasks.map((task, ti) => (
                          <li key={ti} className="flex items-center gap-2 text-xs">
                            <span className="min-w-0 flex-1">{tx(task.task, (r) => researchTaskFr(r, species, lang, ctx))}</span>
                            {task.reward && rewardChip(task.reward)}
                          </li>
                        ))}
                      </ul>
                      {st.rewards.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-1.5">
                          <span className="text-[11px] font-semibold text-ink-3">{t.events_step_rewards}</span>
                          {st.rewards.map((r, ri) => rewardChip(r, ri))}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </details>
            ))}
          </section>
        )}

        {/* Community Day / Raid exclusive moves */}
        {event.moves.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-3">{t.events_moves}</h3>
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {event.moves.map((mv, i) => (
                <li key={i} className="flex items-center gap-2 rounded-xl border border-line p-2 text-xs">
                  {mv.mons[0] && <img src={mv.mons[0].image} alt="" width={32} height={32} loading="lazy" className="h-8 w-8 shrink-0 object-contain" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{bonusTx(mv.pokemon)}</div>
                    <div className="truncate text-ink-2">{moveNameLocalized(mv.move, tools.data?.moveNames, lang)}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Free & milestone bonuses (after Pokémon so players see what to catch first) */}
        {freeBonuses.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-3">
              {event.ticket ? t.events_bonuses_free : t.events_bonuses}
            </h3>
            {renderBonusList(freeBonuses)}
          </section>
        )}

        {/* Text-only highlights (Special Background notes, Super Max, Adventure Effects, Moves…) */}
        {(() => {
          const textHighlights = event.highlights
            .map((h, i) => ({ h, i }))
            .filter(({ h }) => !(h.mons && h.mons.length > 0) && !(h.pictures && h.pictures.length > 0));
          if (!textHighlights.length) return null;
          return (
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-ink-3">{t.events_highlights}</h3>
              {textHighlights.map(({ h, i }) => (
                <div key={i} className="rounded-xl border border-line bg-paper-2/40 p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={h.kind === 'debut' || h.kind === 'shiny' ? 'shiny' : h.kind === 'super_max' ? 'datamined' : 'grass'}>
                      {highlightBadge(h.kind)}
                    </Badge>
                    <span className="text-xs font-bold">{labelTx(h.title)}</span>
                  </div>
                  {h.text && (
                    <p className={`mt-1 text-xs leading-snug text-ink-2 ${fixing ? '' : 'line-clamp-2'}`}>{textTx(h.text)}</p>
                  )}
                </div>
              ))}
            </section>
          );
        })()}

        {/* GO Pass & GO Pass Deluxe */}
        {(event.goPass || deluxeBonuses.length > 0) && (
          <section className="rounded-2xl border border-amber-400/50 bg-shiny-soft/20 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold">🎫 {event.goPass?.title ? tx(event.goPass.title, (r) => eventTitle(r, species, lang, ctx)) : t.events_gopass}</span>
              {event.goPass?.price && <Badge tone="shiny">{t.events_gopass_deluxe} · {event.goPass.price}</Badge>}
            </div>
            {deluxeBonuses.length > 0 && <div className="mt-2">{renderBonusList(deluxeBonuses)}</div>}
            {event.goPass && (event.goPass.freeRewards.length > 0 || event.goPass.deluxeRewards.length > 0) && (
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {event.goPass.freeRewards.length > 0 && (
                  <div className="rounded-xl bg-card/80 p-2.5">
                    <p className="mb-1 text-[11px] font-bold uppercase text-ink-3">{t.events_gopass_free}</p>
                    <ul className="space-y-0.5 text-xs text-ink-2">
                      {event.goPass.freeRewards.map((r, i) => <li key={i}>• {bonusTx(r)}</li>)}
                    </ul>
                  </div>
                )}
                {event.goPass.deluxeRewards.length > 0 && (
                  <div className="rounded-xl bg-card/80 p-2.5">
                    <p className="mb-1 text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">👑 {t.events_gopass_deluxe}</p>
                    <ul className="space-y-0.5 text-xs text-ink-2">
                      {event.goPass.deluxeRewards.map((r, i) => <li key={i}>• {bonusTx(r)}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Paid Event Ticket / Timed Research */}
        {event.ticket && (
          <section className="rounded-2xl border border-fuchsia-400/40 bg-fuchsia-500/10 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold">🎟️ {event.ticket.title ? labelTx(event.ticket.title) : t.events_ticket}</span>
              {event.ticket.price && <Badge tone="shiny">{event.ticket.price}</Badge>}
            </div>
            {event.ticket.rewards.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {event.ticket.rewards.map((r, i) => (
                  <span key={i} className="rounded-lg bg-card px-2 py-1 text-xs font-bold shadow-sm">
                    {bonusTx(r)}
                  </span>
                ))}
              </div>
            )}
            {event.ticket.bonuses.length > 0 && (
              <div className="mt-2.5">
                <p className="mb-1 text-[11px] font-bold uppercase text-ink-3">{t.events_bonuses_ticket}</p>
                {renderBonusList(event.ticket.bonuses)}
              </div>
            )}
          </section>
        )}

        {/* Compact Export / Share bar */}
        <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
          <Button tone="quiet" className="min-h-9 flex-1 text-xs" disabled={!!exporting} onClick={() => exportEvent('image')}>
            {exporting === 'image' ? t.events_export_working : `🖼️ ${t.events_export_image}`}
          </Button>
          <Button tone="quiet" className="min-h-9 flex-1 text-xs" disabled={!!exporting} onClick={() => exportEvent('pdf')}>
            {exporting === 'pdf' ? t.events_export_working : `📄 ${t.events_export_pdf}`}
          </Button>
          {event.start && (
            <Button
              tone="quiet"
              className="min-h-9 text-xs"
              onClick={() => {
                if (exportEventIcs(event, idx, lang, tools.data)) toast(t.events_export_saved_ical);
              }}
            >
              📅 {t.events_export_ical}
            </Button>
          )}
          {canCopyPicture() && (
            <Button tone="quiet" className="min-h-9 text-xs" disabled={!!exporting} onClick={() => exportEvent('copy')}>
              {exporting === 'copy' ? t.events_export_working : `📋 ${t.events_export_copy}`}
            </Button>
          )}
          {canSharePictures() && (
            <Button tone="quiet" className="min-h-9 text-xs" disabled={!!exporting} onClick={() => exportEvent('share')}>
              {exporting === 'share' ? t.events_export_working : `↗ ${t.events_export_share}`}
            </Button>
          )}
        </div>

        {/* Optional Leek Duck graphic + MyDexPoGo shortcut & source link */}
        {event.graphicUrl && (
          <details className="rounded-xl border border-line p-2.5">
            <summary className="cursor-pointer text-xs font-semibold text-sky">{t.events_graphic_ld}</summary>
            <img src={event.graphicUrl} alt={title} loading="lazy" className="mt-2 w-full rounded-lg" />
          </details>
        )}
        {(() => {
          const inApp =
            event.eventType === 'raid-battles' || event.eventType === 'raid-hour' || event.template === 'raid_day'
              ? { to: '/game?tab=raids', label: t.events_open_raids }
              : event.template === 'max' || event.eventType === 'max-mondays' || event.eventType === 'max-battles'
                ? { to: '/game?tab=max', label: t.events_open_max }
                : event.eventType === 'go-battle-league'
                  ? { to: '/pvp', label: t.events_open_pvp }
                  : null;
          return (
            <div className="flex flex-wrap gap-2 pt-1">
              {inApp && (
                <Link to={inApp.to} onClick={onClose} className={buttonClass('primary', 'flex-1 text-sm')}>
                  {inApp.label}
                </Link>
              )}
              {safeHttpUrl(event.link) && (
                <a href={safeHttpUrl(event.link)!} target="_blank" rel="noreferrer" className={buttonClass('quiet', `${inApp ? 'shrink-0' : 'flex-1'} text-sm`)}>
                  {t.open_source(sourceSite(event.link!))} ↗
                </a>
              )}
              <Button tone={inApp ? 'quiet' : 'primary'} className="shrink-0 text-sm" onClick={onClose}>{t.close}</Button>
            </div>
          );
        })()}
      </div>
      {isManager && <FixGuideSheet open={guideOpen} onClose={() => setGuideOpen(false)} />}
      {isManager && <FixTextSheet item={textToFix} idx={idx} moveNames={moveNames} onClose={() => setTextToFix(null)} />}
      {isManager && <FixMonSheet item={monToFix} idx={idx} onClose={() => setMonToFix(null)} />}
    </Sheet>
  );
}
