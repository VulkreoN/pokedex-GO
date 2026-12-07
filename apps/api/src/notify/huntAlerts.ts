/**
 * Hunt alerts, raid alerts' siblings: a Pokémon still missing from one of a player's collections (or a safe
 * pre-evolution when enabled on that list) is part of an event (featured or in the wild, now or within three weeks),
 * or a field research reward right now. Same manners as raid alerts: each Pokémon once per two weeks and per kind, at
 * most one alert a day per kind, listing everything found.
 * And a reminder the day before an event in which a Pokémon a player misses appears (wild, raids, eggs, research,
 * Rocket), once per event, with strict source/tag matching.
 */
import { and, eq, gt, inArray, like } from 'drizzle-orm';
import {
  candidateTargetKeys,
  canonicalHuntAlertKey,
  entryMatchKind,
  eventTitle,
  inferHuntSource,
  isUnknownMiniorKey,
  neutralKey,
  researchTaskFr,
  resolveLiveKey,
  type FixContext,
  type HuntIndex,
  type HuntSource,
  type LiveKnown,
  type LocalizedText,
  type Variant,
} from '@mydexpogo/shared';
import { questFr } from '../lib/gameTexts.js';
import { dataService } from '../data/service.js';
import { db, schema } from '../db/index.js';
import { getEventSpawns, type EventSpawns } from '../game/eventSpawns.js';
import { getResearch } from '../game/research.js';
import { recordSource } from '../lib/health.js';
import { notify } from './service.js';

const SAME_MON_MS = 14 * 86_400_000;
const ONE_A_DAY_MS = 20 * 3600_000;
/** Alerts run every three hours: a reminder comes 21 to 24 hours before the event. */
const REMIND_BEFORE_MS = 24 * 3600_000;
const EVENTS_URL = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json';

interface ScrapedEvent {
  eventID: string;
  name: string;
  eventType: string;
  start: string | null;
  end: string | null;
}

/** Extracts Gigantamax / Dynamax targets from ScrapedDuck's Max Battle events (active or within 3 weeks). */
export function maxBattleFound(
  events: ScrapedEvent[],
  huntIndex: HuntIndex,
  speciesNames: Map<number, LocalizedText>,
  now = Date.now(),
): Found[] {
  const soon = now + 21 * 86_400_000;
  const species = new Map([...speciesNames].map(([dex, name]) => [dex, { name }]));
  const out: Found[] = [];
  for (const e of events) {
    if (!/max-|dynamax|gigantamax/i.test(`${e.eventType} ${e.name}`)) continue;
    const start = e.start ? new Date(e.start).getTime() : now;
    const end = e.end ? new Date(e.end).getTime() : Infinity;
    if (end < now || start > soon) continue;
    const gmax = /gigantamax/i.test(e.name);
    const hay = ` ${e.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
    const started = !e.start || start <= now;
    const whereFr = eventTitle(e.name, species, 'fr', { eventId: e.eventID });
    for (const sp of huntIndex.speciesByDex.values()) {
      if (sp.name.en.length < 3) continue;
      if (!hay.includes(` ${sp.name.en.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `)) continue;
      const gmaxVariant = gmax ? (huntIndex.variantsByDex.get(sp.dex) ?? []).find((v) => v.kind === 'gmax') : undefined;
      const key = gmax ? (gmaxVariant?.key ?? `${sp.dex}.fGIGANTAMAX`) : String(sp.dex);
      const v = huntIndex.variantByKey.get(key) ?? huntIndex.variantByKey.get(String(sp.dex));
      const canBeShiny = !!v && v.hasShiny && v.shinyReleased !== false;
      out.push({ key, source: gmax ? 'gmax' : 'max', canBeShiny, where: e.name, whereFr, from: started ? null : e.start });
    }
  }
  return out;
}

export interface Found {
  /** Variant key of what is caught ("546.cSPRING_2024", "74.fALOLA", "6.fMEGA_X"). */
  key: string;
  canBeShiny: boolean;
  /** Where: the event's name, or the research task (as Leek Duck writes it), and in French. */
  where: string;
  whereFr?: string;
  /** For an event not started yet. */
  from?: string | null;
  /** Live source kind; defaults to 'wild'. */
  source?: HuntSource;
}

/**
 * Strict variant key from a Leek Duck picture + English name: never degrades an explicit costume/form/clone/gmax
 * token back to the plain species when unknown.
 */
export function keyOfPicture(image: string, name: string, known: ((key: string) => boolean) | LiveKnown, ctx?: FixContext): string | null {
  const liveKnown: LiveKnown = typeof known === 'function' ? { has: known } : known;
  return resolveLiveKey(image, name, liveKnown, ctx);
}

export interface MissingEntry {
  userId: string;
  listId: string;
  variantKey: string;
  shiny: boolean;
  tag: string;
  alertPreEvolutions?: boolean;
}

export interface HuntHit {
  mon: Found;
  listIds: string[];
  /** True for hidden-form encounters (e.g. Meteor Form Minior) that may turn out to be a missing variant. */
  maybe?: true;
  /** Distinct missing core keys that triggered a `maybe` match (sorted). */
  wantedKeys?: string[];
}

const foundDedupKey = (mon: Pick<Found, 'key' | 'source'>): string => {
  const isShadow = mon.source === 'rocket' || mon.source === 'shadowRaid';
  return `${canonicalHuntAlertKey(mon.key)}${isShadow ? '|shadow' : ''}`;
};

/**
 * Per player, what they miss among what was found: strict variant & source/tag matching, shiny only when obtainable,
 * safe pre-evolutions only for collections with `alertPreEvolutions` enabled, and soft `'maybe'` matches for
 * unspecified Minior encounters (Meteor Form / plain / unknown fix) when a player is missing at least one Core.
 */
export function matchHunt(
  found: Found[],
  missing: MissingEntry[],
  alreadyAlerted: Set<string>,
  kind: string,
  huntIndex: HuntIndex | null = null,
): Map<string, HuntHit[]> {
  const out = new Map<string, HuntHit[]>();
  const exactTargetsByUser = new Map<string, Set<string>>();
  for (const mon of found) {
    const source = mon.source ?? 'wild';
    const dedupKey = foundDedupKey({ key: mon.key, source });
    for (const e of missing) {
      const mKind = entryMatchKind(huntIndex, e, { key: mon.key, source, canBeShiny: mon.canBeShiny });
      if (!mKind) continue;
      const targetKey = neutralKey(e.variantKey);
      if (mKind === 'exact') {
        (exactTargetsByUser.get(e.userId) ?? exactTargetsByUser.set(e.userId, new Set()).get(e.userId)!).add(targetKey);
      }
      if (alreadyAlerted.has(`${e.userId}|${kind}|${dedupKey}`)) continue;
      const mine = out.get(e.userId) ?? out.set(e.userId, []).get(e.userId)!;
      const hit = mine.find((x) => foundDedupKey(x.mon) === dedupKey);
      if (!hit) {
        mine.push(mKind === 'maybe' ? { mon, listIds: [e.listId], maybe: true, wantedKeys: [targetKey] } : { mon, listIds: [e.listId] });
      } else {
        if (!hit.listIds.includes(e.listId)) hit.listIds.push(e.listId);
        if (mKind === 'maybe' && hit.maybe) {
          if (!hit.wantedKeys) hit.wantedKeys = [];
          if (!hit.wantedKeys.includes(targetKey)) hit.wantedKeys.push(targetKey);
        }
      }
    }
  }
  // Drop redundant uncertain Minior alerts when every wanted core already matched explicitly in the same batch.
  for (const [userId, hits] of out) {
    const exactSet = exactTargetsByUser.get(userId);
    const filtered = hits
      .map((h) => {
        if (!h.maybe || !h.wantedKeys) return h;
        const remaining = exactSet ? h.wantedKeys.filter((k) => !exactSet.has(k)) : h.wantedKeys;
        if (!remaining.length) return null;
        return { ...h, wantedKeys: [...remaining].sort() };
      })
      .filter((h): h is HuntHit => h !== null);
    if (filtered.length) out.set(userId, filtered);
    else out.delete(userId);
  }
  return out;
}

function coreLabelsFr(keys: string[] | undefined, variants: Map<string, Variant> | null): string {
  if (!keys?.length) return '';
  if (keys.length <= 3) {
    const labels = keys
      .map((k) => {
        const raw = variants?.get(k)?.label?.fr ?? variants?.get(k)?.label?.en ?? k.split('.f')[1] ?? '';
        return raw.replace(/^Noyau\s+/i, '').trim();
      })
      .filter(Boolean);
    if (labels.length) return ` (${labels.join(', ')})`;
  }
  return ` (${keys.length} couleurs recherchées)`;
}

function nameOf(mon: Pick<Found, 'key' | 'source'>, names: Map<number, LocalizedText>, variants: Map<string, Variant> | null, maybe = false): string {
  const dex = Number(mon.key.split('.')[0]);
  const sp = names.get(dex);
  const base = sp?.fr ?? sp?.en ?? `#${dex}`;
  const shadow = mon.source === 'rocket' || mon.source === 'shadowRaid';
  if (maybe || isUnknownMiniorKey(mon.key)) {
    return `${base}${shadow ? ' obscur' : ''} (couleur non précisée)`;
  }
  const label = variants?.get(mon.key)?.label;
  return `${base}${mon.key.includes('.') && label ? ` ${label.fr ?? label.en}` : ''}${shadow ? ' obscur' : ''}`;
}

async function alert(kind: 'spawn' | 'quest', found: Found[], huntIndex: HuntIndex | null): Promise<number> {
  if (!found.length) return 0;
  const variants = await dataService.variants();
  const names = dataService.speciesNames();
  if (!names) return 0;
  const targetKeys = candidateTargetKeys(
    huntIndex,
    found.map((f) => ({ key: f.key, source: f.source ?? (kind === 'quest' ? 'research' : 'wild') })),
  );
  if (!targetKeys.length) return 0;
  const missing = await db
    .select({
      userId: schema.lists.ownerId,
      listId: schema.lists.id,
      variantKey: schema.listEntries.variantKey,
      shiny: schema.listEntries.shiny,
      tag: schema.listEntries.tag,
      alertPreEvolutions: schema.lists.alertPreEvolutions,
    })
    .from(schema.listEntries)
    .innerJoin(schema.lists, eq(schema.lists.id, schema.listEntries.listId))
    .where(and(eq(schema.listEntries.done, false), inArray(schema.listEntries.variantKey, targetKeys)));
  if (!missing.length) return 0;
  const users = [...new Set(missing.map((m) => m.userId))];
  // The raid alerts' table keeps these too, as "spawn|<key>" / "quest|<key>".
  const recent = await db
    .select()
    .from(schema.raidAlerts)
    .where(and(inArray(schema.raidAlerts.userId, users), like(schema.raidAlerts.bossId, `${kind}|%`), gt(schema.raidAlerts.alertedAt, new Date(Date.now() - SAME_MON_MS))));
  const alerted = new Set(recent.map((r) => `${r.userId}|${r.bossId}`));
  const last = new Map<string, number>();
  for (const r of recent) last.set(r.userId, Math.max(last.get(r.userId) ?? 0, r.alertedAt.getTime()));

  let sent = 0;
  for (const [userId, hits] of matchHunt(found, missing, alerted, kind, huntIndex)) {
    if (Date.now() - (last.get(userId) ?? 0) < ONE_A_DAY_MS) continue;
    const monNames = hits.map((h) => nameOf(h.mon, names, variants, !!h.maybe));
    const listIds = [...new Set(hits.flatMap((h) => h.listIds))];
    const firstHit = hits[0]!;
    const first = firstHit.mon;
    const singleMaybe = hits.length === 1 && !!firstHit.maybe;
    const singleSpName = names.get(Number(first.key.split('.')[0]))?.fr ?? names.get(Number(first.key.split('.')[0]))?.en ?? monNames[0];
    const when = first.from ? ` à partir du ${new Date(first.from).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : '';
    const coresHint = singleMaybe ? coreLabelsFr(firstHit.wantedKeys, variants) : '';
    await notify({
      userId,
      type: kind,
      actorId: null,
      listId: listIds.length === 1 ? listIds[0]! : null,
      data: {
        mons: hits.map((h) => ({
          key: h.mon.key,
          where: h.mon.where,
          whereFr: h.mon.whereFr ?? null,
          from: h.mon.from ?? null,
          ...(h.maybe ? { maybe: true, wantedKeys: h.wantedKeys ?? [] } : {}),
        })),
        names: monNames,
      },
      push: () => ({
        title:
          kind === 'spawn'
            ? singleMaybe
              ? `${singleSpName} dans un événement (peut-être le tien ?)`
              : monNames.length > 1
                ? `${monNames.length} Pokémon de tes collections dans un événement`
                : `${monNames[0]} dans un événement`
            : singleMaybe
              ? `${singleSpName} en récompense de quête (peut-être le tien ?)`
              : monNames.length > 1
                ? `${monNames.length} Pokémon de tes collections en récompense de quête`
                : `${monNames[0]} en récompense de quête`,
        body: singleMaybe
          ? `${first.whereFr ?? first.where}${kind === 'spawn' ? when : ''}. Couleur non précisée — peut-être celui que tu cherches${coresHint} !`
          : monNames.length > 1
            ? monNames.join(', ')
            : `${first.whereFr ?? first.where}${kind === 'spawn' ? when : ''}. Il manque dans une de tes collections.`,
        url: kind === 'spawn' ? '/game?tab=spawns' : '/game?tab=research',
        tag: kind,
      }),
    });
    await db
      .insert(schema.raidAlerts)
      .values(hits.map((h) => ({ userId, bossId: `${kind}|${foundDedupKey(h.mon)}` })))
      .onConflictDoUpdate({ target: [schema.raidAlerts.userId, schema.raidAlerts.bossId], set: { alertedAt: new Date() } });
    sent++;
  }
  return sent;
}

/** The day before an event: players missing one of its Pokémon, once per event, respecting each section's true source. */
export async function remindUpcoming(
  events: EventSpawns[],
  known: ((k: string) => boolean) | LiveKnown,
  now = Date.now(),
  huntIndex: HuntIndex | null = null,
): Promise<number> {
  const names = dataService.speciesNames();
  if (!names) return 0;
  const variants = await dataService.variants();
  const idx = huntIndex ?? (await dataService.huntIndex());
  const species = new Map([...names].map(([dex, name]) => [dex, { name }]));
  let sent = 0;
  for (const e of events) {
    const start = e.start ? new Date(e.start).getTime() : NaN;
    if (!(start > now && start - now <= REMIND_BEFORE_MS) || e.eventType === 'season') continue;
    const found = new Map<string, Found>();
    const whereFr = eventTitle(e.name, species, 'fr', { eventId: e.eventID });
    const addSection = (mons: EventSpawns['spawns'], baseSource: HuntSource) => {
      for (const m of mons) {
        const key = keyOfPicture(m.image, m.name, known, { eventId: e.eventID });
        if (!key) continue;
        const source = inferHuntSource(baseSource, key, m.name);
        const slot = `${source}|${key}`;
        const hit = found.get(slot);
        if (hit) hit.canBeShiny ||= m.canBeShiny;
        else found.set(slot, { key, source, canBeShiny: m.canBeShiny, where: e.name, whereFr, from: e.start });
      }
    };
    addSection(e.featured, 'wild');
    addSection(e.spawns, 'wild');
    addSection(e.eggs, 'egg');
    addSection(e.research, 'research');
    addSection(e.raids, 'raid');
    addSection(e.rocket, 'rocket');
    if (!found.size) continue;
    const foundList = [...found.values()];
    const targetKeys = candidateTargetKeys(idx, foundList.map((f) => ({ key: f.key, source: f.source ?? 'wild' })));
    if (!targetKeys.length) continue;
    const missing = await db
      .select({
        userId: schema.lists.ownerId,
        listId: schema.lists.id,
        variantKey: schema.listEntries.variantKey,
        shiny: schema.listEntries.shiny,
        tag: schema.listEntries.tag,
        alertPreEvolutions: schema.lists.alertPreEvolutions,
      })
      .from(schema.listEntries)
      .innerJoin(schema.lists, eq(schema.lists.id, schema.listEntries.listId))
      .where(and(eq(schema.listEntries.done, false), inArray(schema.listEntries.variantKey, targetKeys)));
    if (!missing.length) continue;
    const bossId = `remind|${e.eventID}`;
    const done = new Set((await db.select({ userId: schema.raidAlerts.userId }).from(schema.raidAlerts).where(eq(schema.raidAlerts.bossId, bossId))).map((r) => r.userId));
    for (const [userId, hits] of matchHunt(foundList, missing, new Set(), 'remind', idx)) {
      if (done.has(userId)) continue;
      const monNames = hits.map((h) => nameOf(h.mon, names, variants, !!h.maybe));
      const listIds = [...new Set(hits.flatMap((h) => h.listIds))];
      const firstHit = hits[0]!;
      const singleMaybe = hits.length === 1 && !!firstHit.maybe;
      const singleSpName = names.get(Number(firstHit.mon.key.split('.')[0]))?.fr ?? names.get(Number(firstHit.mon.key.split('.')[0]))?.en ?? monNames[0];
      const coresHint = singleMaybe ? coreLabelsFr(firstHit.wantedKeys, variants) : '';
      const title = eventTitle(e.name, species, 'fr', { eventId: e.eventID });
      // Leek Duck times without zone are already local ("10:00"); UTC/offset timestamps are formatted in Europe/Paris.
      const at = /(?:Z|[+-]\d\d:\d\d)$/i.test(e.start!)
        ? new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(e.start!)).replace(':', 'h')
        : e.start!.slice(11, 16).replace(':', 'h');
      await notify({
        userId,
        type: 'spawn',
        actorId: null,
        listId: listIds.length === 1 ? listIds[0]! : null,
        data: {
          remind: true,
          event: e.name,
          eventFr: title,
          start: e.start,
          mons: hits.map((h) => ({
            key: h.mon.key,
            where: e.name,
            whereFr: title,
            from: e.start,
            ...(h.maybe ? { maybe: true, wantedKeys: h.wantedKeys ?? [] } : {}),
          })),
          names: monNames,
        },
        push: () => ({
          title: `Demain : ${title}`,
          body: singleMaybe
            ? `${singleSpName} (couleur non précisée) y sera — peut-être celui que tu cherches${coresHint} ! Début à ${at}.`
            : `${monNames.length > 1 ? `${monNames.length} Pokémon de tes collections y seront : ${monNames.join(', ')}` : `${monNames[0]} y sera, il manque dans une de tes collections`}. Début à ${at}.`,
          url: '/game?tab=spawns',
          tag: `remind-${e.eventID}`,
        }),
      });
      await db.insert(schema.raidAlerts).values({ userId, bossId }).onConflictDoUpdate({ target: [schema.raidAlerts.userId, schema.raidAlerts.bossId], set: { alertedAt: new Date() } });
      sent++;
    }
  }
  return sent;
}

/** Event spawns and research rewards checked against everyone's missing Pokémon; the day-before reminders. */
export async function runHuntAlerts(): Promise<number> {
  const variants = await dataService.variants();
  const huntIndex = await dataService.huntIndex();
  const known: LiveKnown = huntIndex ?? { has: (k) => variants?.has(k) ?? false };
  const species = new Map([...(dataService.speciesNames() ?? new Map<number, LocalizedText>())].map(([dex, name]) => [dex, { name }]));
  let sent = 0;
  const events = await getEventSpawns().catch(() => []);
  const spawns: Found[] = events.flatMap((e) =>
    [...e.featured, ...e.spawns].flatMap((m) => {
      const key = keyOfPicture(m.image, m.name, known, { eventId: e.eventID });
      const started = !e.start || new Date(e.start).getTime() <= Date.now();
      return key ? [{ key, source: 'wild' as const, canBeShiny: m.canBeShiny, where: e.name, whereFr: eventTitle(e.name, species, 'fr', { eventId: e.eventID }), from: started ? null : e.start }] : [];
    }),
  );
  // Also alert for active / upcoming Gigantamax & Dynamax Max Battle events.
  const scrapedEvents = await fetch(EVENTS_URL, { signal: AbortSignal.timeout(15_000) })
    .then((r) => (r.ok ? (r.json() as Promise<ScrapedEvent[]>) : []))
    .catch(() => [] as ScrapedEvent[]);
  if (huntIndex && dataService.speciesNames()) {
    spawns.push(...maxBattleFound(scrapedEvents, huntIndex, dataService.speciesNames()!));
  }
  sent += await alert('spawn', spawns, huntIndex);
  sent += await remindUpcoming(events, known, Date.now(), huntIndex);
  const research = await getResearch().catch(() => []);
  const quests: Found[] = [];
  for (const c of research) {
    for (const task of c.tasks) {
      const whereFr = (await questFr(task.text)) ?? researchTaskFr(task.text, species, 'fr');
      for (const r of task.rewards) {
        const key = r.kind === 'encounter' ? keyOfPicture(r.image, r.name, known) : null;
        if (key) quests.push({ key, source: 'research', canBeShiny: !!r.canBeShiny, where: task.text, whereFr });
      }
    }
  }
  sent += await alert('quest', quests, huntIndex);
  recordSource('hunts');
  return sent;
}
