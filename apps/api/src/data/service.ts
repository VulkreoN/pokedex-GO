/**
 * Dataset job: builds the Pokédex dataset from PokeMiners & co on a schedule, keeps the event
 * archive, and serves everything from memory with manager overrides merged in.
 */
import { recordSource } from '../lib/health.js';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FIRST_SEEN_BEFORE_TRACKING, PIPELINE_VERSION, applyManualOverrides, repairFirstSeen, buildDataset, fetchLiveEvents, mergeEvents, type ArchivedEvent, type ManualOverrides } from '@mydexpogo/data';
import { buildHuntIndex, makeTagRules, type Dataset, type TagRules, type Gender, type HuntIndex, type LocalizedText, type Variant, type VariantKind } from '@mydexpogo/shared';
import { db, schema } from '../db/index.js';
import { lastSlot, nextSlot } from '../lib/slots.js';
import { env } from '../env.js';

export interface SourceFreshness {
  name: string;
  label: string;
  /** Last change upstream (commit date or Last-Modified), when known. */
  updatedAt: string | null;
  url: string;
}

export interface DataStatus {
  generatedAt: string | null;
  version: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  durationMs: number | null;
  nextRunAt: string | null;
  refreshHours: number;
  running: boolean;
  stats: Record<string, unknown> | null;
  eventsArchived: number;
  sources: SourceFreshness[];
  /** Pipeline version that produced the dataset on disk. */
  pipelineVersion?: number;
}

const FILES = { dataset: 'pokedex.json', tools: 'tools.json', events: 'events-archive.json', status: 'status.json', seen: 'seen-species.json', firstSeen: 'first-seen.json', seenInEvents: 'seen-in-events.json' };
const SCRAPEDDUCK = 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/';

const SOURCE_REPOS: { name: string; label: string; repo: string; branch?: string }[] = [
  { name: 'gameMaster', label: 'Game master (PokeMiners)', repo: 'PokeMiners/game_masters' },
  { name: 'assets', label: 'Textes & images Méga (PokeMiners)', repo: 'PokeMiners/pogo_assets' },
  { name: 'costumes', label: 'Noms de costumes (WatWowMap)', repo: 'WatWowMap/pogo-data-api' },
  { name: 'leekduck', label: 'Raids, événements, études (Leek Duck via ScrapedDuck)', repo: 'bigfoott/ScrapedDuck', branch: 'data' },
  { name: 'pokeapi', label: 'Images des formes pas encore dans GO, shinies HOME (PokeAPI)', repo: 'PokeAPI/sprites' },
  { name: 'cries', label: 'Cris des Pokémon (PokeAPI)', repo: 'PokeAPI/cries' },
  { name: 'pvpoke', label: 'Classements PvP (PvPoke)', repo: 'pvpoke/pvpoke' },
];

const MAX_TIMEOUT_MS = 2 ** 31 - 1;

class DataService {
  private raw: Dataset | null = null;
  private served: { etag: string; body: string } | null = null;
  private events: ArchivedEvent[] = [];
  private eventsBody = '[]';
  private status: DataStatus = {
    generatedAt: null, version: null, lastAttemptAt: null, lastError: null, durationMs: null, nextRunAt: null,
    refreshHours: env.dataRefreshHours, running: false, stats: null, eventsArchived: 0, sources: [],
  };
  private timer: NodeJS.Timeout | null = null;
  private overridesCache: ManualOverrides | null = null;
  /** Dex numbers ever seen on Leek Duck (raids, eggs, research, events): proof a species is in the game. */
  private seenSpecies = new Set<number>();
  /** Forms (and shinies) seen in an event that has started: out in the game, whatever the game master says yet. */
  private seenInEvents = { released: new Set<string>(), shiny: new Set<string>() };
  /** Variant key -> first date it appeared in a build (estimated on the baseline run). */
  private firstSeen: Record<string, string> | null = null;
  /** Unknown keys get estimates instead of "today" on the next run (first run, or after a repair). */
  private reestimate = false;

  get ready() { return this.raw !== null; }
  /** Raw generated dataset (no manager overrides), for matching jobs. */
  get rawDataset(): Dataset | null { return this.raw; }
  getStatus(): DataStatus { return { ...this.status, eventsArchived: this.events.length }; }
  getEventsBody() { return this.eventsBody; }
  findArchivedEvent(eventID: string): ArchivedEvent | undefined {
    return this.events.find((e) => e.eventID === eventID);
  }

  private readyListeners: (() => Promise<void> | void)[] = [];
  /** Runs after the dataset is loaded from disk and after every successful refresh. */
  onDataset(fn: () => Promise<void> | void) {
    this.readyListeners.push(fn);
  }
  private failureListeners: ((error: string) => Promise<void> | void)[] = [];
  /** Runs when a refresh fails after one that worked (not again while it keeps failing). */
  onFailure(fn: (error: string) => Promise<void> | void) {
    this.failureListeners.push(fn);
  }
  private async notifyDataset() {
    for (const fn of this.readyListeners) await Promise.resolve(fn()).catch((e) => console.error('dataset listener', e));
  }

  /** Variant keys the dataset folded into others. */
  aliases(): Record<string, string> | undefined {
    return this.raw?.aliases;
  }

  /** Which of the game's tags each Pokémon can carry (Lucky, Shadow, Purified, Dynamax), managers' corrections included. */
  async tagRules(): Promise<TagRules | null> {
    return (await this.ensureVariantIndex())?.tagRules ?? null;
  }

  /** Species names by dex number (null until a dataset is loaded). */
  speciesNames(): Map<number, LocalizedText> | null {
    return this.raw ? new Map(this.raw.species.map((s) => [s.dex, s.name])) : null;
  }

  private variantIndex: { version: string; manual: ManualOverrides; merged: Dataset; byKey: Map<string, Variant>; hunt: HuntIndex; tagRules: TagRules } | null = null;
  /** What players see for a variant right now (corrections included), for the admin journal's before / after. */
  async shownState(key: string): Promise<{ released: boolean; label: LocalizedText | null; genders: Gender[] | null; shinyReleased: boolean; noEvolve: boolean; noMega: boolean; kind: VariantKind; hidden: boolean } | null> {
    const manual = await this.loadOverrides();
    const v = (await this.variants())?.get(key);
    if (v) return { released: !v.datamined, label: v.label, genders: v.genders ?? null, shinyReleased: v.hasShiny && v.shinyReleased !== false, noEvolve: !!v.noEvolve, noMega: !!v.noMega, kind: v.kind, hidden: false };
    const raw = this.raw?.variants.find((x) => x.key === key);
    if (raw && manual[key]?.hidden === true) {
      return { released: !raw.datamined, label: raw.label, genders: raw.genders ?? null, shinyReleased: raw.hasShiny && raw.shinyReleased !== false, noEvolve: !!raw.noEvolve, noMega: !!raw.noMega, kind: raw.kind, hidden: true };
    }
    return null;
  }

  /** Original dataset metadata for a variant (even when hidden by a manager override), for manager & restore UIs. */
  rawVariantMeta(key: string): {
    dex: number;
    label: LocalizedText | null;
    img: string | null;
    kind: VariantKind;
    released: boolean;
    shinyReleased: boolean;
    noEvolve: boolean;
    noMega: boolean;
    genders: Gender[] | null;
  } | null {
    const v = this.raw?.variants.find((x) => x.key === key);
    return v
      ? {
          dex: v.dex,
          label: v.label,
          img: v.img,
          kind: v.kind,
          released: !v.datamined,
          shinyReleased: v.hasShiny && v.shinyReleased !== false,
          noEvolve: !!v.noEvolve,
          noMega: !!v.noMega,
          genders: v.genders ?? null,
        }
      : null;
  }

  /** "Pikachu · Casquette d'Ash" for messages; the key when the dataset does not know it. */
  variantName(key: string): string {
    const v = this.raw?.variants.find((x) => x.key === key);
    const sp = this.raw?.species.find((s) => s.dex === (v?.dex ?? Number(key.split('.')[0])));
    if (!sp) return key;
    const label = v?.label?.fr ?? v?.label?.en;
    return [sp.name.fr ?? sp.name.en, label].filter(Boolean).join(' · ');
  }

  private async ensureVariantIndex() {
    if (!this.raw) return null;
    const manual = await this.loadOverrides();
    if (this.variantIndex?.version !== this.raw.version || this.variantIndex.manual !== manual) {
      const merged = applyManualOverrides(this.raw, manual);
      this.variantIndex = {
        version: this.raw.version,
        manual,
        merged,
        byKey: new Map(merged.variants.map((v) => [v.key, v])),
        hunt: buildHuntIndex(merged),
        // Managers' "can be Lucky / Shadow / Dynamax" included.
        tagRules: makeTagRules(merged.species),
      };
    }
    return this.variantIndex;
  }

  /** Variants of the current dataset by key, managers' corrections included (null until a dataset is loaded). */
  async variants(): Promise<Map<string, Variant> | null> {
    // Datasets built before pipeline v8 have no genders: treat them as unknown rather than "every gender".
    if (!this.raw || !this.raw.variants.some((v) => v.genders)) return null;
    return (await this.ensureVariantIndex())?.byKey ?? null;
  }

  /** The dataset with the managers' corrections applied (null until one is loaded). */
  async mergedDataset(): Promise<Pick<Dataset, 'species' | 'variants'> | null> {
    return (await this.ensureVariantIndex())?.merged ?? null;
  }

  /** Strict hunt & evolution index (managers' overrides applied), for raid/spawn/quest alerts. */
  async huntIndex(): Promise<HuntIndex | null> {
    return (await this.ensureVariantIndex())?.hunt ?? null;
  }

  async start() {
    await mkdir(env.dataDir, { recursive: true });
    await this.loadFromDisk();
    await this.notifyDataset();
    const outdated = this.status.pipelineVersion !== PIPELINE_VERSION;
    let delay: number;
    if (env.dataRefreshAt.length) {
      // A slot passed while the server was down: catch up now; otherwise wait for the next one.
      const built = this.status.generatedAt ? new Date(this.status.generatedAt).getTime() : 0;
      delay = outdated || built < lastSlot(new Date(), env.dataRefreshAt, env.dataTimeZone).getTime() ? 0 : this.untilNextSlot();
    } else {
      const ageMs = this.status.generatedAt ? Date.now() - new Date(this.status.generatedAt).getTime() : Infinity;
      delay = outdated ? 0 : Math.max(0, env.dataRefreshHours * 3600_000 - ageMs);
    }
    // refresh() schedules the next run itself when it ends.
    if (delay === 0) void this.refresh(outdated ? `pipeline v${this.status.pipelineVersion ?? '?'} -> v${PIPELINE_VERSION}` : 'startup');
    else this.schedule(delay);
  }

  /** Time until the next fixed update, or the usual interval when no fixed times are set. */
  private untilNextSlot(): number {
    if (!env.dataRefreshAt.length) return env.dataRefreshHours * 3600_000;
    return nextSlot(new Date(), env.dataRefreshAt, env.dataTimeZone).getTime() - Date.now();
  }

  private schedule(delayMs: number) {
    if (this.timer) clearTimeout(this.timer);
    const at = Date.now() + delayMs;
    this.status.nextRunAt = new Date(at).toISOString();
    // Node fires timeouts over ~24.8 days immediately: wait in steps instead.
    const tick = () => {
      const left = at - Date.now();
      if (left > MAX_TIMEOUT_MS) this.timer = setTimeout(tick, MAX_TIMEOUT_MS);
      else this.timer = setTimeout(() => void this.refresh('scheduled').catch((e) => console.error('refresh failed', e)), Math.max(0, left));
      this.timer.unref();
    };
    tick();
  }

  private async loadFromDisk() {
    try {
      this.raw = JSON.parse(await readFile(path.join(env.dataDir, FILES.dataset), 'utf8')) as Dataset;
      this.status.generatedAt = this.raw.generatedAt;
      this.status.version = this.raw.version;
      this.served = null;
    } catch {}
    try {
      this.events = JSON.parse(await readFile(path.join(env.dataDir, FILES.events), 'utf8')) as ArchivedEvent[];
      this.eventsBody = JSON.stringify(this.events);
    } catch {}
    try {
      this.seenSpecies = new Set(JSON.parse(await readFile(path.join(env.dataDir, FILES.seen), 'utf8')) as number[]);
    } catch {}
    try {
      const seen = JSON.parse(await readFile(path.join(env.dataDir, FILES.seenInEvents), 'utf8')) as { released?: string[]; shiny?: string[] };
      this.seenInEvents = { released: new Set(seen.released ?? []), shiny: new Set(seen.shiny ?? []) };
    } catch {}
    try {
      this.firstSeen = JSON.parse(await readFile(path.join(env.dataDir, FILES.firstSeen), 'utf8')) as Record<string, string>;
      const dropped = repairFirstSeen(this.firstSeen);
      if (dropped) {
        console.log(`first-seen: ${dropped} keys shared one date (tracking artefact), re-estimating them`);
        this.reestimate = true;
      }
    } catch {}
    try {
      const saved = JSON.parse(await readFile(path.join(env.dataDir, FILES.status), 'utf8')) as Partial<DataStatus>;
      this.status = { ...this.status, ...saved, running: false, refreshHours: env.dataRefreshHours };
    } catch {}
    if (this.raw) console.log(`dataset loaded from disk: v${this.raw.version} (${this.raw.variants.length} variants)`);
  }

  /** Rebuilds everything. Safe to call concurrently: a second call while running is ignored. */
  async refresh(reason: string): Promise<boolean> {
    if (this.status.running) return false;
    this.status.running = true;
    this.status.lastAttemptAt = new Date().toISOString();
    const started = Date.now();
    console.log(`dataset refresh (${reason})`);
    try {
      if (env.githubToken) process.env.GITHUB_TOKEN = env.githubToken;
      const liveEvents = await fetchLiveEvents().catch((e: Error) => (console.log(`  events unavailable: ${e.message}`), [] as Awaited<ReturnType<typeof fetchLiveEvents>>));
      const merged = mergeEvents(this.events, liveEvents);
      await this.collectSeenSpecies(merged.all);
      const { dataset, stats, tools } = await buildDataset({
        fetch: { cacheDir: path.join(env.dataDir, 'cache'), maxAgeHours: 0, offline: false },
        extraReleased: this.seenSpecies,
        knownSince: this.firstSeen ?? {},
        baseline: this.firstSeen === null || this.reestimate,
        log: (m) => console.log(`  ${m}`),
      });
      const next: Record<string, string> = { ...(this.firstSeen ?? {}) };
      let added = 0;
      // Every key is recorded, dated or not: an undated key left out would look brand new on the next run.
      for (const v of dataset.variants) if (!(v.key in next)) { next[v.key] = v.firstSeen ?? FIRST_SEEN_BEFORE_TRACKING; added++; }
      this.firstSeen = next;
      this.reestimate = false;
      await writeFile(path.join(env.dataDir, FILES.firstSeen), JSON.stringify(next)).catch(() => {});
      console.log(`  first-seen: ${Object.keys(next).length} keys (+${added})`);
      this.raw = dataset;
      this.served = null;
      if (tools) {
        this.tools = { etag: `"${tools.version}"`, body: JSON.stringify(tools) };
        await writeFile(path.join(env.dataDir, FILES.tools), this.tools.body);
      }
      this.events = merged.all;
      this.eventsBody = JSON.stringify(this.events);
      this.status.generatedAt = dataset.generatedAt;
      this.status.version = dataset.version;
      this.status.stats = stats;
      this.status.pipelineVersion = PIPELINE_VERSION;
      this.status.lastError = null;
      recordSource('dataset');
      this.status.sources = await this.probeSources();
      await writeFile(path.join(env.dataDir, FILES.dataset), JSON.stringify(dataset));
      await writeFile(path.join(env.dataDir, FILES.events), this.eventsBody);
      console.log(`dataset refreshed in ${((Date.now() - started) / 1000).toFixed(1)}s, ${merged.added} new events`);
      await this.notifyDataset();
      return true;
    } catch (e) {
      const firstFailure = !this.status.lastError;
      this.status.lastError = (e as Error).message;
      recordSource('dataset', e);
      if (firstFailure) for (const fn of this.failureListeners) await Promise.resolve(fn(this.status.lastError)).catch((err) => console.error('failure listener', err));
      console.error('dataset refresh failed:', e);
      return false;
    } finally {
      this.status.durationMs = Date.now() - started;
      this.status.running = false;
      // After a failure, try again within the hour rather than waiting for the next slot.
      this.schedule(this.status.lastError ? Math.min(3600_000, this.untilNextSlot()) : this.untilNextSlot());
      await writeFile(path.join(env.dataDir, FILES.status), JSON.stringify({ ...this.status, running: false })).catch(() => {});
    }
  }

  /** Every Pokémon picture Leek Duck references proves the species is catchable: remember its dex number for good. */
  private async collectSeenSpecies(events: ArchivedEvent[]) {
    const before = this.seenSpecies.size;
    const texts: string[] = [JSON.stringify(events)];
    for (const f of ['raids.json', 'research.json', 'eggs.json']) {
      texts.push(await fetch(SCRAPEDDUCK + f, { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.text() : '')).catch(() => ''));
    }
    for (const t of texts) {
      for (const m of t.matchAll(/\/(?:pm(\d{1,4})\.|pokemon_icon_(\d{3})_)/g)) this.seenSpecies.add(Number(m[1] ?? m[2]));
    }
    if (this.seenSpecies.size !== before) await writeFile(path.join(env.dataDir, FILES.seen), JSON.stringify([...this.seenSpecies].sort((a, b) => a - b))).catch(() => {});
    console.log(`  species seen on Leek Duck: ${this.seenSpecies.size} (+${this.seenSpecies.size - before})`);
  }

  /** Asks GitHub when each upstream repo last changed; best effort, never blocks the dataset. */
  private async probeSources(): Promise<SourceFreshness[]> {
    const headers: Record<string, string> = { 'user-agent': 'mydexpogo', accept: 'application/vnd.github+json' };
    if (env.githubToken) headers.authorization = `Bearer ${env.githubToken}`;
    const out: SourceFreshness[] = [];
    for (const s of SOURCE_REPOS) {
      const url = `https://api.github.com/repos/${s.repo}/commits?per_page=1${s.branch ? `&sha=${s.branch}` : ''}`;
      const updatedAt = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (Array.isArray(j) && j[0] ? (j[0].commit?.committer?.date as string) : null))
        .catch(() => null);
      out.push({ name: s.name, label: s.label, updatedAt, url: `https://github.com/${s.repo}` });
    }
    const pictures = await fetch('https://trade.pokemongopro.com/assets/pokemon_images.txt', { method: 'HEAD', headers: { 'user-agent': 'mydexpogo' }, signal: AbortSignal.timeout(10_000) })
      .then((r) => r.headers.get('last-modified'))
      .catch(() => null);
    out.push({ name: 'pictures', label: 'Images (pokemongopro, miroir PokeMiners)', updatedAt: pictures ? new Date(pictures).toISOString() : null, url: 'https://trade.pokemongopro.com' });
    // Leek Duck's checklist has no date of its own: the latest shiny it lists as out.
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
    const lastShiny = await fetch('https://leekduck.com/shiny/pms.json', { headers: { 'user-agent': 'mydexpogo' }, signal: AbortSignal.timeout(10_000) })
      .then((r) => (r.ok ? (r.json() as Promise<{ released_date?: string }[]>) : []))
      .then((list) => list.map((x) => x.released_date ?? '').filter((d) => d && d <= today).sort().pop() ?? null)
      .catch(() => null);
    out.push({ name: 'shiny', label: 'Shinies sortis (Leek Duck, dernier ajouté)', updatedAt: lastShiny ? new Date(lastShiny.replace(/\//g, '-')).toISOString() : null, url: 'https://leekduck.com/shiny/' });
    const released = await fetch('https://pogoapi.net/api/v1/released_pokemon.json', { method: 'HEAD', headers: { 'user-agent': 'mydexpogo' }, signal: AbortSignal.timeout(10_000) })
      .then((r) => r.headers.get('last-modified'))
      .catch(() => null);
    out.push({ name: 'released', label: 'Pokémon sortis (pogoapi.net, complété par Leek Duck)', updatedAt: released ? new Date(released).toISOString() : null, url: 'https://pogoapi.net' });
    return out;
  }

  /** Dataset with manager overrides merged, cached until the next change. */
  private tools: { etag: string; body: string } | null = null;
  /** The Tools tab's data (raid moves, evolution costs, buddy distances), kept on disk between restarts. */
  async getTools(): Promise<{ etag: string; body: string } | null> {
    if (this.tools) return this.tools;
    const body = await readFile(path.join(env.dataDir, FILES.tools), 'utf8').catch(() => null);
    if (!body) return null;
    this.tools = { etag: `"${(JSON.parse(body) as { version: string }).version}"`, body };
    return this.tools;
  }

  async getServed(): Promise<{ etag: string; body: string } | null> {
    if (!this.raw) return null;
    if (this.served) return this.served;
    const manual = await this.loadOverrides();
    const body = JSON.stringify(applyManualOverrides(this.raw, manual));
    const etag = `"${this.raw.version}-${Object.keys(manual).length}-${hashShort(body)}"`;
    this.served = { etag, body };
    return this.served;
  }

  invalidateOverrides() {
    this.overridesCache = null;
    this.served = null;
  }

  async loadOverrides(): Promise<ManualOverrides> {
    if (this.overridesCache) return this.overridesCache;
    const rows = await db.select().from(schema.variantOverrides);
    const manual: ManualOverrides = {};
    for (const r of rows) {
      manual[r.variantKey] = {
        released: r.released,
        label: r.labelEn || r.labelFr ? { en: r.labelEn ?? '', ...(r.labelFr ? { fr: r.labelFr } : {}) } : null,
        genders: r.genders ?? null,
        shinyReleased: r.shinyReleased,
        noEvolve: r.noEvolve,
        noMega: r.noMega,
        kind: r.kind as VariantKind | null,
        hidden: r.hidden,
        abilities: r.abilities,
      };
    }
    // Seen in an event that has started: out (and its shiny, when the event offers it), unless a manager said otherwise.
    for (const k of this.seenInEvents.released) {
      const m = manual[k];
      if (!m) manual[k] = { released: true };
      else if (m.released === null || m.released === undefined) manual[k] = { ...m, released: true };
    }
    for (const k of this.seenInEvents.shiny) {
      const m = manual[k];
      if (!m) manual[k] = { shinyReleased: true };
      else if (m.shinyReleased === null || m.shinyReleased === undefined) manual[k] = { ...m, shinyReleased: true };
    }
    this.overridesCache = manual;
    return manual;
  }

  /** Notes forms and shinies seen in started events; returns the new ones. They count as out from now on. */
  async noteSeenInEvents(released: Iterable<string>, shiny: Iterable<string>): Promise<{ released: string[]; shiny: string[] }> {
    const added = { released: [] as string[], shiny: [] as string[] };
    for (const k of released) if (!this.seenInEvents.released.has(k)) (this.seenInEvents.released.add(k), added.released.push(k));
    for (const k of shiny) if (!this.seenInEvents.shiny.has(k)) (this.seenInEvents.shiny.add(k), added.shiny.push(k));
    if (added.released.length || added.shiny.length) await this.saveSeenInEvents();
    return added;
  }

  /** A manager put this form back to automatic: what events showed of it is forgotten too (noted again if still shown). */
  async forgetSeenInEvents(key: string): Promise<void> {
    const out = this.seenInEvents.released.delete(key);
    const shiny = this.seenInEvents.shiny.delete(key);
    if (out || shiny) await this.saveSeenInEvents();
  }

  private async saveSeenInEvents() {
    await writeFile(path.join(env.dataDir, FILES.seenInEvents), JSON.stringify({ released: [...this.seenInEvents.released].sort(), shiny: [...this.seenInEvents.shiny].sort() })).catch(() => {});
    this.invalidateOverrides();
  }
}

function hashShort(s: string): string {
  return createHash('sha256').update(s).digest('hex').slice(0, 12);
}

export const dataService = new DataService();
