/**
 * Secret medals: counted here from what players did (translations, corrections, reports, friends, visits...) and from
 * their lists (whole collections). What is won is kept in user_medals and never taken back, even when a count goes
 * down later (a friend removed, a Pokémon traded away).
 */
import {
  PIONEER_ACCOUNTS,
  allSecretMedalsMaxed,
  isMaxedTrainer,
  SECRET_EGGS,
  SECRET_MEDALS_TOTAL,
  collectionLevel,
  computeSecretCollections,
  isSecretMedalId,
  makeSecretMedal,
  neutralKey,
  type SecretCollectionId,
  type SecretCountedId,
  type SecretEggId,
  type SecretMedal,
  type SecretMedalId,
} from '@mydexpogo/shared';
import { and, eq, sql } from 'drizzle-orm';
import { dataService } from '../data/service.js';
import { db, schema } from '../db/index.js';
import { env } from '../env.js';

type MarkKind = (typeof schema.userMedalMarks.$inferInsert)['kind'];
type Counted = Record<SecretCountedId, number>;

const DAY_MS = 86_400_000;
const FIRST_WINDOW_MS = DAY_MS;

/** The day and hour in the app's time zone (Paris), where days of visit and night hours are counted. */
function local(at: Date): { day: string; hour: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: env.dataTimeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

async function mark(userId: string, kind: MarkKind, refs: string[]): Promise<void> {
  if (!refs.length) return;
  await db
    .insert(schema.userMedalMarks)
    .values(refs.map((ref) => ({ userId, kind, ref: ref.slice(0, 300) })))
    .onConflictDoNothing();
}

/** A request from a player: notes the day (Loyal). */
export function noteVisit(userId: string): void {
  void mark(userId, 'visit', [local(new Date()).day]).catch(() => {});
}

/** Whether this request must note a visit (a new hour, or a new day since the last one). */
export function visitDue(lastSeenAt: Date | null): boolean {
  if (!lastSeenAt) return true;
  return Date.now() - lastSeenAt.getTime() > 3600_000 || local(lastSeenAt).day !== local(new Date()).day;
}

/**
 * A player updated a list: at night (3–5 a.m.) for Night Owl, and the Pokémon newly caught that came out less than
 * 24 hours ago (a started event, or a manager marking it out) for First on It.
 */
export async function noteListUpdate(userId: string, caught: { variantKey: string; shiny: boolean }[]): Promise<void> {
  const now = new Date();
  const { hour } = local(now);
  if (hour >= 3 && hour < 5) await mark(userId, 'night', ['1']);
  if (!caught.length) return;
  const rows = await db
    .select({ action: schema.auditLog.action, targetId: schema.auditLog.targetId, data: schema.auditLog.data })
    .from(schema.auditLog)
    .where(
      and(
        sql`${schema.auditLog.action} in ('release.event', 'override.set')`,
        sql`${schema.auditLog.createdAt} > ${new Date(now.getTime() - FIRST_WINDOW_MS)}`,
        sql`${schema.auditLog.undoneAt} is null`,
      ),
    );
  const out = new Set<string>();
  const shinyOut = new Set<string>();
  for (const r of rows) {
    if (!r.targetId) continue;
    const k = neutralKey(r.targetId);
    const d = r.data as { kind?: string; before?: { released?: boolean; shinyReleased?: boolean } | null; after?: { released?: boolean; shinyReleased?: boolean } };
    if (r.action === 'release.event') (d.kind === 'shiny' ? shinyOut : out).add(k);
    else {
      if (d.after?.released === true && d.before?.released !== true) out.add(k);
      if (d.after?.shinyReleased === true && d.before?.shinyReleased !== true) shinyOut.add(k);
    }
  }
  if (!out.size && !shinyOut.size) return;
  const refs = new Set<string>();
  for (const e of caught) {
    const k = neutralKey(e.variantKey);
    // A form just out counts caught either way; a shiny just out counts only caught shiny.
    if (out.has(k) || (e.shiny && shinyOut.has(k))) refs.add(`${k}|${e.shiny ? 1 : 0}`);
  }
  await mark(userId, 'first', [...refs]);
}

/** A player found an easter egg (the dated ones only count on their day, in Paris). */
export async function noteEgg(userId: string, id: SecretEggId): Promise<boolean> {
  const today = local(new Date()).day;
  // The dated ones only on their day (in Paris).
  const onDay: Partial<Record<SecretEggId, string>> = { pokemon_day: '02-27', christmas: '12-25', halloween: '10-31' };
  if (onDay[id] && today.slice(5) !== onDay[id]) return false;
  if (id === 'anniversary') {
    const [u] = await db.select({ createdAt: schema.users.createdAt }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    const born = u ? local(u.createdAt).day : null;
    if (!born || born.slice(5) !== today.slice(5) || born.slice(0, 4) >= today.slice(0, 4)) return false;
  }
  await mark(userId, 'egg', [id]);
  return true;
}

/** A player marked "I have it" on a friend's list (Soulmate, once the friend does it back). */
export async function noteOffer(userId: string, ownerId: string): Promise<void> {
  if (userId !== ownerId) await mark(userId, 'offer', [ownerId]);
}

/** A player opened a past event (Retro). */
export async function noteRetro(userId: string, eventId: string): Promise<void> {
  await mark(userId, 'retro', [eventId]);
}

/** Longest run of days in a row among "YYYY-MM-DD" days. */
export function longestStreak(days: string[]): number {
  const t = [...new Set(days)].map((d) => Date.parse(`${d}T00:00:00Z`)).filter(Number.isFinite).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < t.length; i++) {
    run = i > 0 && t[i]! - t[i - 1]! === DAY_MS ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

const num = (v: unknown) => Number(v ?? 0) || 0;

async function countedValues(userId: string): Promise<Counted> {
  const one = async (q: ReturnType<typeof sql>) => num([...(await db.execute<{ n: string }>(q))][0]?.n);
  const [polyglot, corrector, whistleblower, network, earlier, marks, soulmate] = await Promise.all([
    // Each text translated counts once, however often it was reworded.
    one(sql`select count(distinct target_id) as n from audit_log where actor_id = ${userId} and action = 'fix.set' and target_type = 'text' and undone_at is null`),
    // Each Pokémon corrected counts once: its data, or what a picture really is.
    one(sql`select count(distinct target_type || ':' || target_id) as n from audit_log where actor_id = ${userId} and undone_at is null
      and (action = 'override.set' or (action = 'fix.set' and target_type = 'mon'))`),
    one(sql`select count(*) as n from reports where user_id = ${userId} and status = 'resolved'`),
    one(sql`select count(*) as n from friendships where user_id = ${userId}`),
    one(sql`select count(*) as n from users where created_at < (select created_at from users where id = ${userId})`),
    db.select({ kind: schema.userMedalMarks.kind, ref: schema.userMedalMarks.ref }).from(schema.userMedalMarks).where(eq(schema.userMedalMarks.userId, userId)),
    // Friends with "I have it" marks both ways: one the player put on their lists, one they put on the player's.
    // Each mark is noted when put (it goes once the Pokémon is traded); the marks still there count too.
    one(sql`
      with gave as (
        select ref as uid from user_medal_marks where user_id = ${userId} and kind = 'offer'
        union select l.owner_id from list_offers o join lists l on l.id = o.list_id where o.user_id = ${userId}
      ), got as (
        select user_id as uid from user_medal_marks where kind = 'offer' and ref = ${userId}
        union select o.user_id from list_offers o join lists l on l.id = o.list_id where l.owner_id = ${userId}
      )
      select count(*) as n from gave join got using (uid) where uid <> ${userId}`),
  ]);
  const byKind = (k: MarkKind) => marks.filter((m) => m.kind === k).map((m) => m.ref);
  return {
    polyglot,
    corrector,
    whistleblower,
    network,
    loyal: longestStreak(byKind('visit')),
    first_on_it: byKind('first').length,
    soulmate,
    retro: byKind('retro').length,
    pioneer: earlier < PIONEER_ACCOUNTS ? 1 : 0,
    night_owl: byKind('night').length ? 1 : 0,
    ...(Object.fromEntries(SECRET_EGGS.map((id) => [id, byKind('egg').includes(id) ? 1 : 0])) as Record<SecretEggId, number>),
  };
}

/**
 * The secret medals a player has won (only those: the others stay hidden), counted now and kept: a medal or a tier
 * once reached stays, even if the count goes down.
 */
export async function secretMedalsOf(userId: string): Promise<{ medals: SecretMedal[]; total: number; fresh: SecretMedalId[] }> {
  const [who] = await db.select({ username: schema.users.username }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (isMaxedTrainer(who?.username)) return { medals: allSecretMedalsMaxed(), total: SECRET_MEDALS_TOTAL, fresh: [] };
  const [counted, ds, entries, stored] = await Promise.all([
    countedValues(userId),
    dataService.mergedDataset(),
    db
      .select({ variantKey: schema.listEntries.variantKey, shiny: schema.listEntries.shiny, done: schema.listEntries.done })
      .from(schema.listEntries)
      .innerJoin(schema.lists, eq(schema.lists.id, schema.listEntries.listId))
      .where(and(eq(schema.lists.ownerId, userId), eq(schema.listEntries.done, true))),
    db.select().from(schema.userMedals).where(eq(schema.userMedals.userId, userId)),
  ]);
  const collections = ds ? computeSecretCollections(ds, entries) : null;

  const now: SecretMedal[] = [];
  for (const [id, value] of Object.entries(counted) as [SecretCountedId, number][]) now.push(makeSecretMedal(id, value));
  if (collections) {
    for (const [id, p] of Object.entries(collections) as [SecretCollectionId, (typeof collections)[SecretCollectionId]][]) {
      now.push(makeSecretMedal(id, collectionLevel(p), { collection: p }));
    }
  }

  const kept = new Map(stored.filter((r) => isSecretMedalId(r.medal)).map((r) => [r.medal as SecretMedalId, r]));
  const won = now.filter((m) => m.tier > 0 && (!kept.has(m.id) || m.tier > kept.get(m.id)!.tier || m.value > kept.get(m.id)!.value));
  if (won.length) {
    await db
      .insert(schema.userMedals)
      .values(won.map((m) => ({ userId, medal: m.id, tier: m.tier, value: m.value })))
      .onConflictDoUpdate({
        target: [schema.userMedals.userId, schema.userMedals.medal],
        set: {
          tier: sql`greatest(${schema.userMedals.tier}, excluded.tier)`,
          value: sql`greatest(${schema.userMedals.value}, excluded.value)`,
          updatedAt: new Date(),
        },
      });
  }

  const medals: SecretMedal[] = [];
  const unlockedAt = new Map(stored.map((r) => [r.medal, r.unlockedAt.toISOString()]));
  // A medal kept but not counted now (no dataset loaded yet) is still shown.
  const counts = new Set(now.map((m) => m.id));
  for (const [id, k] of kept) if (!counts.has(id)) now.push(makeSecretMedal(id, k.value));
  for (const m of now) {
    const k = kept.get(m.id);
    const value = Math.max(m.value, k?.value ?? 0);
    const best = makeSecretMedal(m.id, value, { ...(m.collection ? { collection: m.collection } : {}), unlockedAt: unlockedAt.get(m.id) ?? new Date().toISOString() });
    if (best.tier > 0) medals.push(best);
  }
  // Won just now (never before): the app celebrates them.
  const fresh = won.filter((m) => !kept.has(m.id)).map((m) => m.id);
  return { medals, total: SECRET_MEDALS_TOTAL, fresh };
}
