import { zValidator } from '@hono/zod-validator';
import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { canonicalEntryTag, isEntryTag, parseEntryTags, isValidVariantKey, neutralKey, type EntryGender, type EntryTag, type ListDetail, type ListOffer, type ListSummary } from '@mydexpogo/shared';
import { z } from 'zod';
import { requireAuth, userFromRequest, type AuthEnv, type AuthUser } from '../auth.js';
import { db, schema } from '../db/index.js';
import { newId, newShareToken } from '../lib/ids.js';
import { rateLimit } from '../lib/ratelimit.js';
import { hub } from '../notify/hub.js';
import { notify } from '../notify/service.js';
import { GenderError, normalizeEntries } from '../lists/genders.js';
import { dataService } from '../data/service.js';
import { audit } from '../lib/audit.js';
import { trashList } from '../lib/trash.js';
import { listHistory, recordListEvent, undoListEvent } from '../lists/history.js';
import { noteListUpdate, noteOffer } from '../lib/secretMedals.js';

const MAX_LISTS_PER_USER = 150;
const MAX_ENTRIES_PER_LIST = 15_000;
const MAX_TEMPLATE_KEYS = 10_000;
/** Tracks already-notified deferred offers per (listId|userId|entryId) for 30 min to block replay spam. */
const notifiedOffers = new Map<string, number>();
const OFFER_NOTIFY_DEDUPE_MS = 30 * 60_000;
const offerDedupeKey = (listId: string, userId: string, e: { variantKey: string; gender: string; shiny: boolean; tag: string }) =>
  `${listId}|${userId}|${e.variantKey}|${e.shiny ? 1 : 0}|${e.tag}|${e.gender}`;
function pruneOfferDedupe(now: number) {
  if (notifiedOffers.size < 5_000) return;
  for (const [k, exp] of notifiedOffers) if (exp <= now) notifiedOffers.delete(k);
  if (notifiedOffers.size > 20_000) notifiedOffers.clear();
}

export async function friendIdsOf(userId: string): Promise<string[]> {
  const rows = await db.select({ id: schema.friendships.friendId }).from(schema.friendships).where(eq(schema.friendships.userId, userId));
  return rows.map((r) => r.id);
}

/** Tells the owner's other tabs — and friends only when the collection is visible to them — that this list changed. */
async function broadcastList(list: { id: string; ownerId: string; visibility?: string }, deleted = false, notifyFriends = list.visibility !== 'private') {
  const recipients = notifyFriends ? [list.ownerId, ...(await friendIdsOf(list.ownerId))] : [list.ownerId];
  hub.emit(recipients, { type: 'list', listId: list.id, ownerId: list.ownerId, ...(deleted ? { deleted } : {}) });
}

const entryId = (e: { variantKey: string; shiny: boolean; tag: string; gender: string }) => `${e.variantKey}|${e.shiny}|${e.tag}|${e.gender}`;
const gender = z.enum(['', 'm', 'f']);

/** "Anyone with the link" is gone as a visibility; the share link itself still works on lists friends can see. */
const visibility = z.enum(['private', 'friends']);
const listBody = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(500).nullable().optional(),
  visibility: visibility.optional(),
  alertPreEvolutions: z.boolean().optional(),
  /** Made from a template that keeps up with new releases (null stops it). */
  template: z.object({ id: z.string().regex(/^[a-z0-9_]{1,40}$/), tag: z.string().refine(isEntryTag, 'invalid tag') }).nullable().optional(),
});
const entryBody = z.object({
  variantKey: z.string().refine(isValidVariantKey, 'invalid variant key'),
  shiny: z.boolean().default(false),
  tag: z.string().refine(isEntryTag, 'invalid tag').default(''),
  /** Omitted on a Pokémon that has both genders = one entry per gender. */
  gender: gender.optional(),
  done: z.boolean().default(false),
  note: z.string().trim().max(200).nullable().optional(),
});

export async function listSummaries(where: SQL, opts?: { includeShareToken?: boolean }): Promise<ListSummary[]> {
  const includeShareToken = opts?.includeShareToken ?? false;
  // Project only template id/tag (never the potentially large template.keys array) and redact shareToken for non-owners.
  const rows = await db
    .select({
      id: schema.lists.id,
      name: schema.lists.name,
      description: schema.lists.description,
      visibility: schema.lists.visibility,
      ownerId: schema.lists.ownerId,
      createdAt: schema.lists.createdAt,
      updatedAt: schema.lists.updatedAt,
      shareToken: schema.lists.shareToken,
      alertPreEvolutions: schema.lists.alertPreEvolutions,
      templateId: sql<string | null>`${schema.lists.template}->>'id'`,
      templateTag: sql<string | null>`${schema.lists.template}->>'tag'`,
      ownerName: schema.users.username,
      entryCount: sql<number>`(select count(*) from ${schema.listEntries} e where e.list_id = ${schema.lists.id})`.mapWith(Number),
      doneCount: sql<number>`(select count(*) from ${schema.listEntries} e where e.list_id = ${schema.lists.id} and e.done)`.mapWith(Number),
    })
    .from(schema.lists)
    .innerJoin(schema.users, eq(schema.users.id, schema.lists.ownerId))
    .where(where)
    // The owner's order, which friends see too.
    .orderBy(schema.lists.position, desc(schema.lists.updatedAt));
  const waiting = await waitingCounts(rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    visibility: r.visibility,
    ownerId: r.ownerId,
    ownerName: r.ownerName,
    entryCount: r.entryCount,
    doneCount: r.doneCount,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    shareToken: includeShareToken ? r.shareToken : null,
    alertPreEvolutions: r.alertPreEvolutions,
    ...(r.templateId ? { autoTemplate: { id: r.templateId, tag: (r.templateTag ?? '') as EntryTag } } : {}),
    ...(waiting.get(r.id) ? { waitingCount: waiting.get(r.id) } : {}),
  }));
}

/**
 * Per collection, the entries still to catch that wait for the game: a tag it does not allow yet on that Pokémon (a
 * Lucky Mew), a shiny or a form not out yet. The progress leaves them out until it is. Only rows that may wait are read.
 */
async function waitingCounts(listIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const rules = await dataService.tagRules();
  const variants = await dataService.variants();
  if (!listIds.length || !rules || !variants) return out;
  const notOut: string[] = [];
  for (const v of variants.values()) if (v.datamined || v.shinyReleased === false) notOut.push(v.key);
  const rows = await db
    .select({ listId: schema.listEntries.listId, variantKey: schema.listEntries.variantKey, shiny: schema.listEntries.shiny, tag: schema.listEntries.tag })
    .from(schema.listEntries)
    .where(
      and(
        inArray(schema.listEntries.listId, listIds),
        eq(schema.listEntries.done, false),
        or(sql`${schema.listEntries.tag} ~ '(^|[+])(lucky|shadow|purified|dynamax)([+]|$)'`, notOut.length ? inArray(schema.listEntries.variantKey, notOut) : undefined),
      ),
    );
  for (const r of rows) {
    const v = variants.get(r.variantKey);
    if (v && rules.waiting(r.tag, r.shiny, v).length) out.set(r.listId, (out.get(r.listId) ?? 0) + 1);
  }
  return out;
}

/** viewerId: who is looking. The owner sees every friend's "I have it", a friend only their own. */
async function listDetail(id: string, viewerIsOwner: boolean, viewerId: string | null = null): Promise<ListDetail | null> {
  const [summary] = await listSummaries(eq(schema.lists.id, id), { includeShareToken: viewerIsOwner });
  if (!summary) return null;
  const entries = await db
    .select()
    .from(schema.listEntries)
    .where(eq(schema.listEntries.listId, id))
    .orderBy(schema.listEntries.position, schema.listEntries.variantKey, schema.listEntries.shiny, schema.listEntries.tag, schema.listEntries.gender);
  const offers = viewerId
    ? await db
        .select({ o: schema.listOffers, username: schema.users.username })
        .from(schema.listOffers)
        .innerJoin(schema.users, eq(schema.users.id, schema.listOffers.userId))
        .where(and(eq(schema.listOffers.listId, id), viewerIsOwner ? sql`true` : eq(schema.listOffers.userId, viewerId)))
    : [];
  const byEntry = new Map<string, ListOffer[]>();
  for (const { o, username } of offers) {
    const k = entryId(o);
    (byEntry.get(k) ?? byEntry.set(k, []).get(k)!).push({ userId: o.userId, username });
  }
  return {
    ...summary,
    shareToken: viewerIsOwner ? summary.shareToken : null,
    entries: entries.map((e) => {
      const mine = byEntry.get(entryId(e));
      const base = { variantKey: e.variantKey, gender: e.gender as EntryGender, shiny: e.shiny, tag: e.tag as EntryTag, done: e.done, note: e.note, updatedAt: e.updatedAt.toISOString() };
      if (!viewerId) return base;
      return viewerIsOwner ? { ...base, ...(mine?.length ? { offers: mine } : {}) } : { ...base, offeredByMe: !!mine?.length };
    }),
  };
}

type Access = 'owner' | 'friend' | 'none';
async function accessOf(list: typeof schema.lists.$inferSelect, viewer: AuthUser | null): Promise<Access> {
  if (viewer && list.ownerId === viewer.id) return 'owner';
  if (!viewer || list.visibility === 'private') return 'none';
  const rows = await db
    .select({ u: schema.friendships.userId })
    .from(schema.friendships)
    .where(and(eq(schema.friendships.userId, viewer.id), eq(schema.friendships.friendId, list.ownerId)))
    .limit(1);
  return rows.length ? 'friend' : 'none';
}

async function getList(id: string) {
  const [l] = await db.select().from(schema.lists).where(eq(schema.lists.id, id)).limit(1);
  return l ?? null;
}

async function touch(id: string) {
  await db.update(schema.lists).set({ updatedAt: new Date() }).where(eq(schema.lists.id, id));
}

/** A new collection goes on top of its owner's. */
async function topPosition(ownerId: string): Promise<number> {
  const [r] = await db.select({ min: sql<number>`coalesce(min(${schema.lists.position}), 1)`.mapWith(Number) }).from(schema.lists).where(eq(schema.lists.ownerId, ownerId));
  return (r?.min ?? 1) - 1;
}

/** Copies a list (entries reset to "not done") into the viewer's account. */
async function copyList(source: typeof schema.lists.$inferSelect, owner: AuthUser) {
  const [count] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.lists).where(eq(schema.lists.ownerId, owner.id));
  if ((count?.n ?? 0) >= MAX_LISTS_PER_USER) return null;
  const id = newId();
  await db.transaction(async (tx) => {
    await tx.insert(schema.lists).values({ id, ownerId: owner.id, name: source.name.slice(0, 60), description: source.description, visibility: 'friends', alertPreEvolutions: source.ownerId === owner.id ? source.alertPreEvolutions : false, position: await topPosition(owner.id) });
    const entries = await tx.select().from(schema.listEntries).where(eq(schema.listEntries.listId, source.id)).limit(MAX_ENTRIES_PER_LIST);
    if (entries.length) {
      for (const chunk of chunks(entries, 500)) {
        await tx.insert(schema.listEntries).values(chunk.map((e) => ({ listId: id, variantKey: e.variantKey, gender: e.gender, shiny: e.shiny, tag: e.tag, done: false, note: null, position: e.position })));
      }
    }
  });
  await recordListEvent(id, owner.id, 'created', [], { copiedFrom: source.name });
  return listDetail(id, true, owner.id);
}

export const listRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/', async (c) => c.json({ lists: await listSummaries(eq(schema.lists.ownerId, c.get('user').id), { includeShareToken: true }) }))
  /** Compact index of every entry across my collections, for "already in list" badges in the Pokédex. */
  .get('/membership', async (c) => {
    const me = c.get('user');
    const rows = await db
      .select({
        listId: schema.listEntries.listId,
        variantKey: schema.listEntries.variantKey,
        gender: schema.listEntries.gender,
        shiny: schema.listEntries.shiny,
        tag: schema.listEntries.tag,
        done: schema.listEntries.done,
        alertPreEvolutions: schema.lists.alertPreEvolutions,
      })
      .from(schema.listEntries)
      .innerJoin(schema.lists, eq(schema.lists.id, schema.listEntries.listId))
      .where(eq(schema.lists.ownerId, me.id));
    return c.json({ entries: rows });
  })
  /** Lists my friends show, read-only, minus the ones I stopped following. */
  .get('/friends', async (c) => {
    const me = c.get('user');
    const ids = await friendIdsOf(me.id);
    if (!ids.length) return c.json({ lists: [] });
    const unfollowed = db.select({ id: schema.listUnfollows.listId }).from(schema.listUnfollows).where(eq(schema.listUnfollows.userId, me.id));
    const lists = await listSummaries(and(inArray(schema.lists.ownerId, ids), sql`${schema.lists.visibility} <> 'private'`, sql`${schema.lists.id} not in ${unfollowed}`)!);
    // Pinned collections and pinned friends come first (the page groups by friend).
    const favLists = new Set((await db.select({ id: schema.listFavorites.listId }).from(schema.listFavorites).where(eq(schema.listFavorites.userId, me.id))).map((r) => r.id));
    const favFriends = new Set(
      (await db.select({ id: schema.friendships.friendId }).from(schema.friendships).where(and(eq(schema.friendships.userId, me.id), eq(schema.friendships.favorite, true)))).map((r) => r.id),
    );
    return c.json({ lists: lists.map((l) => ({ ...l, favorite: favLists.has(l.id), ownerFavorite: favFriends.has(l.ownerId) })) });
  })
  /** My collections in the order I want them (friends see the same order). */
  .put('/order', rateLimit({ windowMs: 60_000, max: 60 }), zValidator('json', z.object({ ids: z.array(z.string().max(40)).min(1).max(200) })), async (c) => {
    const me = c.get('user');
    const { ids } = c.req.valid('json');
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries()) await tx.update(schema.lists).set({ position: i + 1 }).where(and(eq(schema.lists.id, id), eq(schema.lists.ownerId, me.id)));
    });
    const friends = await friendIdsOf(me.id);
    hub.emit([me.id, ...friends], { type: 'list', listId: ids[0]!, ownerId: me.id });
    return c.json({ lists: await listSummaries(eq(schema.lists.ownerId, me.id), { includeShareToken: true }) });
  })
  /** Pin a friend's collection to the top, or unpin it. */
  .put('/:id/favorite', zValidator('json', z.object({ on: z.boolean() })), async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || (await accessOf(list, me)) !== 'friend') return c.json({ error: 'not_found' }, 404);
    if (c.req.valid('json').on) await db.insert(schema.listFavorites).values({ userId: me.id, listId: list.id }).onConflictDoNothing();
    else await db.delete(schema.listFavorites).where(and(eq(schema.listFavorites.userId, me.id), eq(schema.listFavorites.listId, list.id)));
    return c.json({ ok: true });
  })
  .post('/', rateLimit({ windowMs: 60_000, max: 30 }), zValidator('json', listBody), async (c) => {
    const me = c.get('user');
    const [count] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.lists).where(eq(schema.lists.ownerId, me.id));
    if ((count?.n ?? 0) >= MAX_LISTS_PER_USER) return c.json({ error: 'too_many_lists' }, 400);
    const body = c.req.valid('json');
    const id = newId();
    await db.insert(schema.lists).values({ id, ownerId: me.id, name: body.name, description: body.description ?? null, visibility: body.visibility ?? 'friends', alertPreEvolutions: body.alertPreEvolutions ?? false, template: body.template ? { ...body.template, keys: [] } : null, position: await topPosition(me.id) });
    await recordListEvent(id, me.id, 'created');
    return c.json({ list: await listDetail(id, true, me.id) }, 201);
  })
  .get('/:id', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list) return c.json({ error: 'not_found' }, 404);
    const access = await accessOf(list, me);
    if (access === 'none') return c.json({ error: 'forbidden' }, 403);
    const following = access === 'friend' ? !(await isUnfollowed(me.id, list.id)) : undefined;
    return c.json({ list: await listDetail(list.id, access === 'owner', me.id), access, ...(following !== undefined ? { following } : {}) });
  })
  /** Friends' lists are followed by default; these stop / restart showing one in "Friends' lists". */
  .post('/:id/follow', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || (await accessOf(list, me)) !== 'friend') return c.json({ error: 'not_found' }, 404);
    await db.delete(schema.listUnfollows).where(and(eq(schema.listUnfollows.userId, me.id), eq(schema.listUnfollows.listId, list.id)));
    return c.json({ following: true });
  })
  .delete('/:id/follow', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || (await accessOf(list, me)) !== 'friend') return c.json({ error: 'not_found' }, 404);
    await db.insert(schema.listUnfollows).values({ userId: me.id, listId: list.id }).onConflictDoNothing();
    return c.json({ following: false });
  })
  .patch('/:id', zValidator('json', listBody.partial()), async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    const body = c.req.valid('json');
    await db
      .update(schema.lists)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        // Going private revokes the share link too: "private" means nobody but the owner.
        ...(body.visibility !== undefined ? { visibility: body.visibility, ...(body.visibility === 'private' ? { shareToken: null } : {}) } : {}),
        ...(body.alertPreEvolutions !== undefined ? { alertPreEvolutions: body.alertPreEvolutions } : {}),
        // Stop keeping up (null), or start again from what the collection already has.
        ...(body.template !== undefined ? { template: body.template ? { ...body.template, keys: list.template?.keys ?? [] } : null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(schema.lists.id, list.id));
    if (body.name !== undefined && body.name !== list.name) await recordListEvent(list.id, me.id, 'renamed', [], { from: list.name, to: body.name }, { from: list.name, to: body.name });
    if (body.visibility !== undefined && body.visibility !== list.visibility) await recordListEvent(list.id, me.id, 'visibility', [], { from: list.visibility, to: body.visibility }, { from: list.visibility, to: body.visibility });
    const nextVis = body.visibility ?? list.visibility;
    // Notify friends only if the list is (or just stopped being) visible to them; never broadcast edits on private lists.
    const becamePrivate = list.visibility !== 'private' && nextVis === 'private';
    void broadcastList({ ...list, visibility: nextVis }, becamePrivate, nextVis !== 'private' || becamePrivate);
    return c.json({ list: await listDetail(list.id, true, me.id) });
  })
  /** What happened lately, for whoever can see the collection. */
  .get('/:id/history', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    const access = list ? await accessOf(list, me) : 'none';
    if (!list || access === 'none') return c.json({ error: 'not_found' }, 404);
    const before = Number(c.req.query('before')) || undefined;
    return c.json({ events: await listHistory(list.id, before, 30, access === 'owner') });
  })
  /** Reverses a history operation (owner only). */
  .post('/:id/history/:eventId/undo', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    const eventId = Number(c.req.param('eventId'));
    if (!Number.isInteger(eventId) || eventId <= 0) return c.json({ error: 'not_found' }, 404);
    const res = await undoListEvent(list.id, eventId, await dataService.variants());
    if (!res.ok) return c.json({ error: res.error }, res.error === 'not_found' ? 404 : 400);
    void broadcastList(list);
    return c.json({ ok: true, list: await listDetail(list.id, true, me.id) });
  })
  .delete('/:id', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    // Kept 30 days in the trash, for an admin to bring back if it was a mistake.
    const gone = await trashList(list.id, me.id);
    await audit(me.id, 'list.delete', 'list', list.id, { username: me.username, name: list.name, entries: gone?.entries ?? 0 });
    void broadcastList(list, true);
    return c.json({ ok: true });
  })
  .put('/:id/entries', zValidator('json', z.object({ entries: z.array(entryBody).min(1).max(3000), insertOnly: z.boolean().optional() })), async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    const { entries: rawEntries, insertOnly } = c.req.valid('json');
    let entries;
    try {
      // Keys of forms the dataset folded away (an older page, a saved basket) go to the form that replaced them.
      const aliases = dataService.aliases() ?? {};
      const incoming = rawEntries.map((e) => (aliases[neutralKey(e.variantKey)] ? { ...e, variantKey: aliases[neutralKey(e.variantKey)]! } : e));
      entries = normalizeEntries(incoming, await dataService.variants());
    } catch (e) {
      if (e instanceof GenderError) return c.json({ error: e.code, variantKey: e.variantKey }, 400);
      throw e;
    }
    // One row per target: canonicalize combined tags ("lucky+hundo" -> "hundo+lucky") and keep the last occurrence.
    // Any tag is kept, one the game does not allow yet included: it counts in medals once the game allows it.
    entries = [...new Map(entries.map((e) => {
      const tag = canonicalEntryTag(e.tag as string);
      const norm = { ...e, tag };
      return [entryId(norm), norm];
    })).values()];
    const before = new Map((await db.select().from(schema.listEntries).where(eq(schema.listEntries.listId, list.id))).map((e) => [entryId(e), { done: e.done, note: e.note }]));
    if (insertOnly) {
      entries = entries.filter((e) => !before.has(entryId(e)));
      if (!entries.length) return c.json({ list: await listDetail(list.id, true, me.id) });
    }
    const newCount = entries.filter((e) => !before.has(entryId(e))).length;
    if (before.size + newCount > MAX_ENTRIES_PER_LIST) return c.json({ error: 'too_many_entries' }, 400);
    const [row] = await db.select({ max: sql<number>`coalesce(max(position), 0)`.mapWith(Number) }).from(schema.listEntries).where(eq(schema.listEntries.listId, list.id));
    let position = row?.max ?? 0;
    await db.transaction(async (tx) => {
      for (const chunk of chunks(entries, 500)) {
        await tx
          .insert(schema.listEntries)
          .values(
            chunk.map((e) => ({
              listId: list.id,
              variantKey: e.variantKey,
              gender: e.gender,
              shiny: e.shiny,
              tag: e.tag as string,
              done: e.done,
              note: e.note === undefined ? (before.get(entryId(e))?.note ?? null) : e.note,
              position: ++position,
            })),
          )
          .onConflictDoUpdate({
            target: [schema.listEntries.listId, schema.listEntries.variantKey, schema.listEntries.shiny, schema.listEntries.tag, schema.listEntries.gender],
            set: { done: sql`excluded.done`, note: sql`excluded.note`, updatedAt: new Date() },
          });
      }
      await tx.update(schema.lists).set({ updatedAt: new Date() }).where(eq(schema.lists.id, list.id));
    });
    const caught = entries.filter((e) => e.done && !before.get(entryId(e))?.done);
    if (caught.length) await tellOfferersItIsCaught(list, me, caught);
    void noteListUpdate(me.id, caught).catch((e) => console.error('secret medals', e));
    const added = entries.filter((e) => !before.has(entryId(e)));
    const uncaught = entries.filter((e) => !e.done && before.get(entryId(e))?.done === true);
    // Added already caught counts as added, not as caught as well.
    const caughtBefore = caught.filter((e) => before.has(entryId(e)));
    if (added.length) await recordListEvent(list.id, me.id, 'added', added, undefined, { entries: added.map((e) => ({ variantKey: e.variantKey, gender: e.gender, shiny: e.shiny, tag: e.tag, done: e.done, note: e.note ?? null })) });
    if (caughtBefore.length) await recordListEvent(list.id, me.id, 'caught', caughtBefore, undefined, { entries: caughtBefore.map((e) => ({ variantKey: e.variantKey, gender: e.gender, shiny: e.shiny, tag: e.tag })) });
    if (uncaught.length) await recordListEvent(list.id, me.id, 'uncaught', uncaught, undefined, { entries: uncaught.map((e) => ({ variantKey: e.variantKey, gender: e.gender, shiny: e.shiny, tag: e.tag })) });
    void broadcastList(list);
    return c.json({ list: await listDetail(list.id, true, me.id) });
  })
  .delete('/:id/entries', rateLimit({ windowMs: 60_000, max: 60 }), zValidator('json', z.object({ entries: z.array(z.object({ variantKey: z.string().refine(isValidVariantKey, 'invalid variant key'), shiny: z.boolean(), tag: z.string().refine(isEntryTag, 'invalid tag').default(''), gender: gender.optional() })).min(1).max(3000) })), async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    const { entries } = c.req.valid('json');
    const removedRows: { variantKey: string; gender: string; shiny: boolean; tag: string; done: boolean; note: string | null; position: number }[] = [];
    await db.transaction(async (tx) => {
      for (const e of entries) {
        // Without a gender, every gender of that target goes.
        const deleted = await tx
          .delete(schema.listEntries)
          .where(
            and(
              eq(schema.listEntries.listId, list.id),
              eq(schema.listEntries.variantKey, neutralKey(e.variantKey)),
              eq(schema.listEntries.shiny, e.shiny),
              eq(schema.listEntries.tag, e.tag),
              e.gender !== undefined ? eq(schema.listEntries.gender, e.gender) : sql`true`,
            ),
          )
          .returning({
            variantKey: schema.listEntries.variantKey,
            gender: schema.listEntries.gender,
            shiny: schema.listEntries.shiny,
            tag: schema.listEntries.tag,
            done: schema.listEntries.done,
            note: schema.listEntries.note,
            position: schema.listEntries.position,
          });
        removedRows.push(...deleted);
      }
    });
    if (removedRows.length) {
      await recordListEvent(
        list.id,
        me.id,
        'removed',
        removedRows.map((e) => ({ variantKey: e.variantKey, gender: e.gender as EntryGender, shiny: e.shiny, tag: e.tag })),
        { cards: entries.length },
        { entries: removedRows },
      );
    }
    await touch(list.id);
    void broadcastList(list);
    return c.json({ list: await listDetail(list.id, true, me.id) });
  })
  /**
   * A collection kept up with its template: the app sends every Pokémon the template gives today, the server answers
   * with the ones it never brought before (to add) and remembers them all, so one the player removed stays removed.
   */
  .post('/:id/template/sync', rateLimit({ windowMs: 60_000, max: 30 }), zValidator('json', z.object({ keys: z.array(z.string().refine(isValidVariantKey)).max(5000), baseline: z.boolean().optional() })), async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    if (!list.template) return c.json({ fresh: [] });
    const variants = await dataService.variants();
    const validNeutral = variants ? new Set([...variants.keys()].map(neutralKey)) : null;
    const known = new Set(list.template.keys.slice(0, MAX_TEMPLATE_KEYS));
    const fresh = [...new Set(c.req.valid('json').keys.map(neutralKey))].filter(
      (k) => !known.has(k) && (!validNeutral || validNeutral.has(k)),
    );
    const room = Math.max(0, MAX_TEMPLATE_KEYS - known.size);
    const toStore = fresh.slice(0, room);
    if (toStore.length) {
      await db.update(schema.lists).set({ template: { ...list.template, keys: [...known, ...toStore] } }).where(eq(schema.lists.id, list.id));
    }
    // Baseline: an existing collection starts following a template; what exists today counts as seen, nothing is added.
    return c.json({ fresh: c.req.valid('json').baseline ? [] : toStore });
  })
  /** Retags one or many existing entries in place (merging cleanly when the destination tag already exists). */
  .patch(
    '/:id/entries/tag',
    rateLimit({ windowMs: 60_000, max: 30 }),
    zValidator(
      'json',
      z.object({
        entries: z
          .array(
            z.object({
              variantKey: z.string().refine(isValidVariantKey),
              shiny: z.boolean(),
              tag: z.string().refine(isEntryTag, 'invalid tag').default(''),
              gender: gender.optional(),
            }),
          )
          .min(1)
          .max(3000),
        newTag: z.string().refine(isEntryTag, 'invalid tag'),
      }),
    ),
    async (c) => {
      const me = c.get('user');
      const list = await getList(c.req.param('id'));
      if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
      const { entries, newTag: rawNewTag } = c.req.valid('json');
      const newTag = canonicalEntryTag(rawNewTag);
      const now = new Date();
      let changed = 0;

      await db.transaction(async (tx) => {
        for (const e of entries) {
          const vKey = neutralKey(e.variantKey);
          const rows = await tx
            .select()
            .from(schema.listEntries)
            .where(
              and(
                eq(schema.listEntries.listId, list.id),
                eq(schema.listEntries.variantKey, vKey),
                eq(schema.listEntries.shiny, e.shiny),
                eq(schema.listEntries.tag, e.tag),
                e.gender !== undefined ? eq(schema.listEntries.gender, e.gender) : sql`true`,
              ),
            );
          for (const row of rows) {
            if (row.tag === newTag) continue;
            const [existing] = await tx
              .select()
              .from(schema.listEntries)
              .where(
                and(
                  eq(schema.listEntries.listId, list.id),
                  eq(schema.listEntries.variantKey, row.variantKey),
                  eq(schema.listEntries.gender, row.gender),
                  eq(schema.listEntries.shiny, row.shiny),
                  eq(schema.listEntries.tag, newTag),
                ),
              )
              .limit(1);

            const oldWhere = and(
              eq(schema.listEntries.listId, list.id),
              eq(schema.listEntries.variantKey, row.variantKey),
              eq(schema.listEntries.gender, row.gender),
              eq(schema.listEntries.shiny, row.shiny),
              eq(schema.listEntries.tag, row.tag),
            );
            const oldOffers = await tx
              .select()
              .from(schema.listOffers)
              .where(
                and(
                  eq(schema.listOffers.listId, list.id),
                  eq(schema.listOffers.variantKey, row.variantKey),
                  eq(schema.listOffers.gender, row.gender),
                  eq(schema.listOffers.shiny, row.shiny),
                  eq(schema.listOffers.tag, row.tag),
                ),
              );

            if (existing) {
              await tx
                .update(schema.listEntries)
                .set({
                  done: existing.done || row.done,
                  note: existing.note ?? row.note,
                  updatedAt: now,
                })
                .where(
                  and(
                    eq(schema.listEntries.listId, list.id),
                    eq(schema.listEntries.variantKey, row.variantKey),
                    eq(schema.listEntries.gender, row.gender),
                    eq(schema.listEntries.shiny, row.shiny),
                    eq(schema.listEntries.tag, newTag),
                  ),
                );
              await tx.delete(schema.listEntries).where(oldWhere);
            } else {
              await tx
                .update(schema.listEntries)
                .set({ tag: newTag, updatedAt: now })
                .where(oldWhere);
            }
            if (oldOffers.length) {
              for (const o of oldOffers) {
                await tx
                  .insert(schema.listOffers)
                  .values({ listId: o.listId, variantKey: o.variantKey, gender: o.gender, shiny: o.shiny, tag: newTag, userId: o.userId })
                  .onConflictDoNothing();
                await tx
                  .delete(schema.listOffers)
                  .where(
                    and(
                      eq(schema.listOffers.listId, o.listId),
                      eq(schema.listOffers.variantKey, o.variantKey),
                      eq(schema.listOffers.gender, o.gender),
                      eq(schema.listOffers.shiny, o.shiny),
                      eq(schema.listOffers.tag, o.tag),
                      eq(schema.listOffers.userId, o.userId),
                    ),
                  );
              }
            }
            changed++;
          }
        }
        if (changed > 0) {
          await tx.update(schema.lists).set({ updatedAt: now }).where(eq(schema.lists.id, list.id));
        }
      });

      if (changed > 0) void broadcastList(list);
      return c.json({ list: await listDetail(list.id, true, me.id) });
    },
  )
  /** A friend says they have (or no longer have) one of the entries. */
  .post(
    '/:id/offers',
    zValidator(
      'json',
      z.object({
        variantKey: z.string().refine(isValidVariantKey),
        gender: gender.default(''),
        shiny: z.boolean(),
        tag: z.string().refine(isEntryTag).default(''),
        on: z.boolean(),
        /** When true, saves the mark & broadcasts live UI updates without notifying the owner yet (flushed on page leave). */
        deferNotify: z.boolean().default(false),
      }),
    ),
    async (c) => {
      const me = c.get('user');
      const list = await getList(c.req.param('id'));
      if (!list) return c.json({ error: 'not_found' }, 404);
      if ((await accessOf(list, me)) !== 'friend') return c.json({ error: 'forbidden' }, 403);
      const b = c.req.valid('json');
      const [entry] = await db
        .select()
        .from(schema.listEntries)
        .where(and(eq(schema.listEntries.listId, list.id), eq(schema.listEntries.variantKey, b.variantKey), eq(schema.listEntries.gender, b.gender), eq(schema.listEntries.shiny, b.shiny), eq(schema.listEntries.tag, b.tag)))
        .limit(1);
      if (!entry) return c.json({ error: 'not_found' }, 404);
      if (b.on && entry.done) return c.json({ error: 'already_caught' }, 409);
      const key = { listId: list.id, variantKey: b.variantKey, gender: b.gender, shiny: b.shiny, tag: b.tag, userId: me.id };
      if (b.on) {
        const inserted = await db.insert(schema.listOffers).values(key).onConflictDoNothing().returning();
        if (inserted.length) void noteOffer(me.id, list.ownerId).catch((e) => console.error('secret medals', e));
        if (inserted.length && !b.deferNotify) {
          await recordListEvent(list.id, me.id, 'offer', [{ variantKey: b.variantKey, gender: b.gender, shiny: b.shiny, tag: b.tag }]);
          const variant = { key: b.variantKey, gender: b.gender, shiny: b.shiny, tag: b.tag };
          await notify({
            userId: list.ownerId,
            type: 'offer',
            actorId: me.id,
            listId: list.id,
            data: { count: 1, variants: [variant] },
            // A friend ticking several entries in a row makes one notification, not one per tick.
            merge: (prev) => {
              const variants = [...((prev.variants as unknown[]) ?? []), variant].slice(-20);
              return { count: Number(prev.count ?? 1) + 1, variants };
            },
            push: () => ({ title: `${me.username} a un Pokémon pour toi`, body: `Dans ta collection « ${list.name} »`, url: `/lists/${list.id}`, tag: `offer-${list.id}-${me.id}` }),
          });
        }
      } else {
        notifiedOffers.delete(offerDedupeKey(list.id, me.id, b));
        await db
          .delete(schema.listOffers)
          .where(and(eq(schema.listOffers.listId, list.id), eq(schema.listOffers.variantKey, b.variantKey), eq(schema.listOffers.gender, b.gender), eq(schema.listOffers.shiny, b.shiny), eq(schema.listOffers.tag, b.tag), eq(schema.listOffers.userId, me.id)));
      }
      hub.emit([list.ownerId, me.id], { type: 'list', listId: list.id, ownerId: list.ownerId });
      return c.json({ list: await listDetail(list.id, false, me.id) });
    },
  )
  /** Sends a single batched notification for deferred "I have it" marks still active when the friend leaves the list page. */
  .post(
    '/:id/offers/notify',
    rateLimit({ windowMs: 60_000, max: 30 }),
    zValidator(
      'json',
      z.object({
        variants: z
          .array(
            z.object({
              variantKey: z.string().refine(isValidVariantKey),
              gender: gender.default(''),
              shiny: z.boolean(),
              tag: z.string().refine(isEntryTag).default(''),
            }),
          )
          .min(1)
          .max(1000),
      }),
    ),
    async (c) => {
      const me = c.get('user');
      const list = await getList(c.req.param('id'));
      if (!list) return c.json({ error: 'not_found' }, 404);
      if ((await accessOf(list, me)) !== 'friend') return c.json({ error: 'forbidden' }, 403);
      const b = c.req.valid('json');
      const currentOffers = await db
        .select({
          variantKey: schema.listOffers.variantKey,
          gender: schema.listOffers.gender,
          shiny: schema.listOffers.shiny,
          tag: schema.listOffers.tag,
        })
        .from(schema.listOffers)
        .where(and(eq(schema.listOffers.listId, list.id), eq(schema.listOffers.userId, me.id)));
      const activeSet = new Set(currentOffers.map(entryId));
      const now = Date.now();
      pruneOfferDedupe(now);
      const seen = new Set<string>();
      const active: { variantKey: string; gender: EntryGender; shiny: boolean; tag: EntryTag }[] = [];
      for (const v of b.variants) {
        const k = entryId(v);
        const dk = offerDedupeKey(list.id, me.id, v);
        if (seen.has(k) || !activeSet.has(k) || (notifiedOffers.get(dk) ?? 0) > now) continue;
        seen.add(k);
        notifiedOffers.set(dk, now + OFFER_NOTIFY_DEDUPE_MS);
        active.push({ variantKey: v.variantKey, gender: v.gender, shiny: v.shiny, tag: v.tag as EntryTag });
      }
      if (!active.length) return c.json({ ok: true, notified: 0 });
      await recordListEvent(list.id, me.id, 'offer', active);
      type NotifVariant = { key: string; gender: string; shiny: boolean; tag: string };
      const notifVariants: NotifVariant[] = active.map((v) => ({ key: v.variantKey, gender: v.gender, shiny: v.shiny, tag: v.tag }));
      const nvKey = (v: NotifVariant) => `${v.key}|${v.gender}|${v.shiny}|${v.tag}`;
      await notify({
        userId: list.ownerId,
        type: 'offer',
        actorId: me.id,
        listId: list.id,
        data: { count: notifVariants.length, variants: notifVariants.slice(-20) },
        merge: (prev) => {
          const prevList = Array.isArray(prev.variants) ? (prev.variants as NotifVariant[]) : [];
          const prevSeen = new Set(prevList.map(nvKey));
          const added = notifVariants.filter((v) => !prevSeen.has(nvKey(v)));
          const variants = [...prevList, ...added].slice(-20);
          return { count: Number(prev.count ?? prevList.length) + added.length, variants };
        },
        push: () => ({
          title: notifVariants.length === 1 ? `${me.username} a un Pokémon pour toi` : `${me.username} a ${notifVariants.length} Pokémon pour toi`,
          body: `Dans ta collection « ${list.name} »`,
          url: `/lists/${list.id}`,
          tag: `offer-${list.id}-${me.id}`,
        }),
      });
      return c.json({ ok: true, notified: active.length });
    },
  )
  .post('/:id/share', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    if (list.visibility === 'private') return c.json({ error: 'private_list' }, 409);
    const shareToken = list.shareToken ?? newShareToken();
    await db.update(schema.lists).set({ shareToken }).where(eq(schema.lists.id, list.id));
    return c.json({ shareToken });
  })
  .delete('/:id/share', async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list || list.ownerId !== me.id) return c.json({ error: 'not_found' }, 404);
    await db.update(schema.lists).set({ shareToken: null }).where(eq(schema.lists.id, list.id));
    return c.json({ ok: true });
  })
  .post('/:id/copy', rateLimit({ windowMs: 60_000, max: 20 }), async (c) => {
    const me = c.get('user');
    const list = await getList(c.req.param('id'));
    if (!list) return c.json({ error: 'not_found' }, 404);
    if ((await accessOf(list, me)) === 'none') return c.json({ error: 'forbidden' }, 403);
    const copied = await copyList(list, me);
    if (!copied) return c.json({ error: 'too_many_lists' }, 400);
    return c.json({ list: copied }, 201);
  });

/** Lists reachable through a share link. No login needed to read, login needed to copy. */
export const sharedRoutes = new Hono<AuthEnv>()
  .get('/:token', async (c) => {
    const [list] = await db.select().from(schema.lists).where(eq(schema.lists.shareToken, c.req.param('token'))).limit(1);
    if (!list || list.visibility === 'private') return c.json({ error: 'not_found' }, 404);
    const viewer = await userFromRequest(c);
    return c.json({ list: await listDetail(list.id, viewer?.id === list.ownerId, viewer?.id === list.ownerId ? viewer.id : null), access: viewer?.id === list.ownerId ? 'owner' : 'link' });
  })
  .post('/:token/copy', requireAuth, rateLimit({ windowMs: 60_000, max: 20 }), async (c) => {
    const [list] = await db.select().from(schema.lists).where(eq(schema.lists.shareToken, c.req.param('token'))).limit(1);
    if (!list || list.visibility === 'private') return c.json({ error: 'not_found' }, 404);
    const copied = await copyList(list, c.get('user'));
    if (!copied) return c.json({ error: 'too_many_lists' }, 400);
    return c.json({ list: copied }, 201);
  });

async function isUnfollowed(userId: string, listId: string) {
  const rows = await db.select().from(schema.listUnfollows).where(and(eq(schema.listUnfollows.userId, userId), eq(schema.listUnfollows.listId, listId))).limit(1);
  return rows.length > 0;
}

/**
 * The owner just caught entries some friends said they had: tell each of them (one grouped notification per
 * friend and list) that they no longer need to keep it, then clear those marks.
 */
async function tellOfferersItIsCaught(list: { id: string; name: string; ownerId: string }, owner: { id: string; username: string }, caught: { variantKey: string; gender: string; shiny: boolean; tag: string }[]) {
  const ids = new Set(caught.map(entryId));
  const offers = (await db.select().from(schema.listOffers).where(eq(schema.listOffers.listId, list.id))).filter((o) => ids.has(entryId(o)));
  if (!offers.length) return;
  const byUser = new Map<string, typeof offers>();
  for (const o of offers) (byUser.get(o.userId) ?? byUser.set(o.userId, []).get(o.userId)!).push(o);
  for (const [userId, os] of byUser) {
    const variants = os.map((o) => ({ key: o.variantKey, gender: o.gender, shiny: o.shiny, tag: o.tag }));
    await notify({
      userId,
      type: 'offer_caught',
      actorId: owner.id,
      listId: list.id,
      data: { count: variants.length, variants },
      merge: (prev) => ({ count: Number(prev.count ?? 0) + variants.length, variants: [...((prev.variants as unknown[]) ?? []), ...variants].slice(-20) }),
      push: (d) => ({
        title: `${owner.username} a attrapé ${Number(d.count) > 1 ? `${d.count} Pokémon` : 'un Pokémon'} que tu avais`,
        body: Number(d.count) > 1 ? 'Tu n’as plus besoin de les garder pour lui.' : 'Tu n’as plus besoin de le garder pour lui.',
        url: `/lists/${list.id}`,
        tag: `caught-${list.id}-${owner.id}`,
      }),
    });
  }
  for (const o of offers) {
    await db
      .delete(schema.listOffers)
      .where(and(eq(schema.listOffers.listId, o.listId), eq(schema.listOffers.variantKey, o.variantKey), eq(schema.listOffers.gender, o.gender), eq(schema.listOffers.shiny, o.shiny), eq(schema.listOffers.tag, o.tag), eq(schema.listOffers.userId, o.userId)));
  }
}

function* chunks<T>(arr: T[], size: number): Generator<T[]> {
  for (let i = 0; i < arr.length; i += size) yield arr.slice(i, i + size);
}
