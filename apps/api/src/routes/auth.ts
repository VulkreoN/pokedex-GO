import { zValidator } from '@hono/zod-validator';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { createSession, destroySession, hashPassword, liftEndedSuspension, publicUser, requireAuth, userFromRequest, verifyPassword, type AuthEnv } from '../auth.js';
import { noteEgg, secretMedalsOf } from '../lib/secretMedals.js';
import { JOHTO_BELLS, JOHTO_DONE_STAGE, SECRET_EGGS, SINNOH_DONE_STAGE, SINNOH_MYSTERIES, UNOVA_CLUES, UNOVA_DONE_STAGE, UNOVA_PATHS, VIRIDIAN_DONE_STAGE, VIRIDIAN_LEAF_SPOTS, mergeJohtoProgress, mergeSinnohProgress, mergeUnovaProgress, mergeViridianProgress, parseJohtoProgress, parseSinnohProgress, parseUnovaProgress, parseViridianProgress } from '@mydexpogo/shared';
import { db, schema } from '../db/index.js';
import { hashToken, newFriendCode, newId, normalizeFriendCode } from '../lib/ids.js';
import { rateLimit } from '../lib/ratelimit.js';
import { env } from '../env.js';
import { getSetting } from '../lib/settings.js';
import { audit } from '../lib/audit.js';
import { trashAccount } from '../lib/accountTrash.js';

const credentials = z.object({
  username: z.string().trim().min(3).max(20).regex(/^[a-zA-Z0-9_]+$/, 'letters, digits and _ only'),
  password: z.string().min(8).max(200),
});
const registration = credentials.extend({ invite: z.string().trim().max(40).optional() });

/** Whether a new account may be created now: sign-up mode, invitation code, daily cap. Admin usernames always can. */
async function signupBlock(username: string, invite: string | undefined): Promise<{ error: string; inviteId?: undefined } | { error: null; inviteId?: string }> {
  if (env.adminUsernames.includes(username.toLowerCase())) return { error: null };
  const [count] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.users);
  if ((count?.n ?? 0) === 0) return { error: null }; // the first account owns the instance
  const s = await getSetting('signups');
  if (s.mode === 'closed') return { error: 'signups_closed' };
  if (s.dailyCap !== null) {
    const [today] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.users).where(sql`${schema.users.createdAt} > now() - interval '1 day'`);
    if ((today?.n ?? 0) >= s.dailyCap) return { error: 'signups_full' };
  }
  if (s.mode === 'invite') {
    if (!invite) return { error: 'invite_required' };
    const [code] = await db
      .select()
      .from(schema.inviteCodes)
      .where(and(eq(schema.inviteCodes.codeHash, hashToken(invite.replace(/[^A-Za-z0-9]/g, '').toUpperCase())), sql`${schema.inviteCodes.uses} < ${schema.inviteCodes.maxUses}`, or(isNull(schema.inviteCodes.expiresAt), gt(schema.inviteCodes.expiresAt, new Date()))))
      .limit(1);
    if (!code) return { error: 'invalid_invite' };
    return { error: null, inviteId: code.id };
  }
  return { error: null };
}

function questResetAt(raw: unknown): string | undefined {
  return raw && typeof raw === 'object' && typeof (raw as { resetAt?: unknown }).resetAt === 'string'
    ? (raw as { resetAt: string }).resetAt
    : undefined;
}

export const authRoutes = new Hono<AuthEnv>()
  /** Public: how sign-ups work right now, for the sign-up form. */
  .get('/signup-mode', async (c) => {
    const s = await getSetting('signups');
    return c.json({ mode: s.mode });
  })
  .post('/register', rateLimit({ windowMs: 60_000, max: 10 }), zValidator('json', registration), async (c) => {
    const { username, password, invite } = c.req.valid('json');
    const gate = await signupBlock(username, invite);
    if (gate.error) return c.json({ error: gate.error }, 403);
    const taken = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.username}) = lower(${username})`).limit(1);
    if (taken.length) return c.json({ error: 'username_taken' }, 409);
    const passwordHash = await hashPassword(password);
    let friendCode = newFriendCode();
    for (let i = 0; i < 5; i++) {
      const clash = await db.select({ id: schema.users.id }).from(schema.users).where(sql`${schema.users.friendCode} = ${friendCode}`).limit(1);
      if (!clash.length) break;
      friendCode = newFriendCode();
    }
    const id = newId();
    const [countRow] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.users);
    const existing = countRow?.n ?? 0;
    const role = existing === 0 || env.adminUsernames.includes(username.toLowerCase()) ? 'admin' : 'user'; // the first account owns the instance
    let user: typeof schema.users.$inferSelect | undefined;
    let inviteNote: string | null = null;
    try {
      const created = await db.transaction(async (tx) => {
        if (gate.inviteId) {
          const [used] = await tx
            .update(schema.inviteCodes)
            .set({ uses: sql`${schema.inviteCodes.uses} + 1` })
            .where(and(eq(schema.inviteCodes.id, gate.inviteId), sql`${schema.inviteCodes.uses} < ${schema.inviteCodes.maxUses}`, or(isNull(schema.inviteCodes.expiresAt), gt(schema.inviteCodes.expiresAt, new Date()))))
            .returning({ note: schema.inviteCodes.note });
          if (!used) return { inviteExhausted: true as const };
          inviteNote = used.note ?? '';
        }
        const [inserted] = await tx.insert(schema.users).values({ id, username, passwordHash, friendCode, role }).returning();
        return { inviteExhausted: false as const, user: inserted };
      });
      if (created.inviteExhausted) return c.json({ error: 'invalid_invite' }, 403);
      user = created.user;
    } catch (e) {
      // Two sign-ups racing for the same name both pass the check above; the unique index settles it.
      if ((e as { code?: string; cause?: { code?: string } }).code === '23505' || (e as { cause?: { code?: string } }).cause?.code === '23505') {
        return c.json({ error: 'username_taken' }, 409);
      }
      throw e;
    }
    await audit(id, 'account.create', 'user', id, { username, role, invite: gate.inviteId ? { id: gate.inviteId, note: inviteNote } : null });
    await createSession(c, id);
    return c.json({ user: publicUser(user!) }, 201);
  })
  .post('/login', rateLimit({ windowMs: 60_000, max: 20 }), zValidator('json', credentials), async (c) => {
    const { username, password } = c.req.valid('json');
    const [user] = await db.select().from(schema.users).where(sql`lower(${schema.users.username}) = lower(${username})`).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, password))) return c.json({ error: 'invalid_credentials' }, 401);
    if (user.suspendedAt && !(await liftEndedSuspension(user))) {
      // Once an hour at most, so a player retrying does not flood the journal.
      const [recent] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, 'account.login_suspended'), eq(schema.auditLog.targetId, user.id), gt(schema.auditLog.createdAt, new Date(Date.now() - 3600_000)))).limit(1);
      if (!recent) await audit(user.id, 'account.login_suspended', 'user', user.id, { username: user.username });
      return c.json({ error: 'suspended', until: user.suspendedUntil?.toISOString() ?? null }, 403);
    }
    if (user.role !== 'admin' && env.adminUsernames.includes(user.username.toLowerCase())) {
      await db.update(schema.users).set({ role: 'admin' }).where(sql`${schema.users.id} = ${user.id}`);
      user.role = 'admin';
    }
    await createSession(c, user.id);
    return c.json({ user: publicUser(user) });
  })
  .post('/logout', async (c) => {
    await destroySession(c);
    return c.json({ ok: true });
  })
  .get('/me', async (c) => {
    const user = await userFromRequest(c);
    return c.json({ user: user ? publicUser(user) : null });
  })
  /** Logged-in: the welcome tour is finished (or skipped); it is not shown again. */
  /** The secret medals the player has won (the others stay hidden). */
  .get('/me/medals', requireAuth, async (c) => c.json(await secretMedalsOf(c.get('user').id)))
  /** An easter egg found: its medal (and a secret theme for some). */
  .post('/me/eggs', requireAuth, zValidator('json', z.object({ id: z.enum(SECRET_EGGS) })), async (c) => {
    const me = c.get('user').id;
    if (!(await noteEgg(me, c.req.valid('json').id))) return c.json({ error: 'not_today' }, 400);
    return c.json(await secretMedalsOf(me));
  })
  /** The Viridian Forest quest (Caterpie theme): where the player is, whatever device they started on. */
  .get('/me/quests/viridian', requireAuth, async (c) => {
    const [row] = await db.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, c.get('user').id)).limit(1);
    const raw = row?.quests.viridian;
    const resetAt = questResetAt(raw);
    return c.json({ ...parseViridianProgress(raw), ...(resetAt ? { resetAt } : {}) });
  })
  /** Saves a step forward; the furthest of this save and the one already kept wins, and it is returned. */
  .put(
    '/me/quests/viridian',
    requireAuth,
    rateLimit({ windowMs: 60_000, max: 30 }),
    zValidator('json', z.object({ stage: z.number().int().min(0).max(VIRIDIAN_DONE_STAGE), leaves: z.array(z.enum(VIRIDIAN_LEAF_SPOTS)).max(VIRIDIAN_LEAF_SPOTS.length) })),
    async (c) => {
      const me = c.get('user').id;
      const merged = await db.transaction(async (tx) => {
        const [row] = await tx.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, me)).for('update').limit(1);
        const raw = row?.quests.viridian;
        const resetAt = questResetAt(raw);
        const next = mergeViridianProgress(parseViridianProgress(raw), parseViridianProgress(c.req.valid('json')));
        const stored = resetAt ? { ...next, resetAt } : next;
        await tx.update(schema.users).set({ quests: sql`${schema.users.quests} || ${JSON.stringify({ viridian: stored })}::jsonb` }).where(eq(schema.users.id, me));
        return stored;
      });
      return c.json(merged);
    },
  )
  /** The Johto Brass Tower Chronicles quest (`hooh` theme): synced monotonically across devices. */
  .get('/me/quests/johto', requireAuth, async (c) => {
    const [row] = await db.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, c.get('user').id)).limit(1);
    const raw = row?.quests.johto;
    const resetAt = questResetAt(raw);
    return c.json({ ...parseJohtoProgress(raw), ...(resetAt ? { resetAt } : {}) });
  })
  .put(
    '/me/quests/johto',
    requireAuth,
    rateLimit({ windowMs: 60_000, max: 30 }),
    zValidator(
      'json',
      z.object({
        stage: z.number().int().min(0).max(JOHTO_DONE_STAGE),
        beastStep: z.number().int().min(0).max(3),
        bells: z.array(z.enum(JOHTO_BELLS)).max(JOHTO_BELLS.length),
        gsBall: z.boolean(),
      }),
    ),
    async (c) => {
      const me = c.get('user').id;
      const merged = await db.transaction(async (tx) => {
        const [row] = await tx.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, me)).for('update').limit(1);
        const raw = row?.quests.johto;
        const resetAt = questResetAt(raw);
        const next = mergeJohtoProgress(parseJohtoProgress(raw), parseJohtoProgress(c.req.valid('json')));
        const stored = resetAt ? { ...next, resetAt } : next;
        await tx.update(schema.users).set({ quests: sql`${schema.users.quests} || ${JSON.stringify({ johto: stored })}::jsonb` }).where(eq(schema.users.id, me));
        return stored;
      });
      return c.json(merged);
    },
  )
  /** The 4-Act Sinnoh Chronicles quest (`sinnoh` theme): synced monotonically across devices. */
  .get('/me/quests/sinnoh', requireAuth, async (c) => {
    const [row] = await db.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, c.get('user').id)).limit(1);
    const raw = row?.quests.sinnoh;
    const resetAt = questResetAt(raw);
    return c.json({ ...parseSinnohProgress(raw), ...(resetAt ? { resetAt } : {}) });
  })
  .put(
    '/me/quests/sinnoh',
    requireAuth,
    rateLimit({ windowMs: 60_000, max: 30 }),
    zValidator(
      'json',
      z.object({
        stage: z.number().int().min(0).max(SINNOH_DONE_STAGE),
        mysteries: z.array(z.enum(SINNOH_MYSTERIES)).max(SINNOH_MYSTERIES.length),
      }),
    ),
    async (c) => {
      const me = c.get('user').id;
      const merged = await db.transaction(async (tx) => {
        const [row] = await tx.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, me)).for('update').limit(1);
        const raw = row?.quests.sinnoh;
        const resetAt = questResetAt(raw);
        const next = mergeSinnohProgress(parseSinnohProgress(raw), parseSinnohProgress(c.req.valid('json')));
        const stored = resetAt ? { ...next, resetAt } : next;
        await tx.update(schema.users).set({ quests: sql`${schema.users.quests} || ${JSON.stringify({ sinnoh: stored })}::jsonb` }).where(eq(schema.users.id, me));
        return stored;
      });
      return c.json(merged);
    },
  )
  /** The 4-Act Unova "Truth or Ideal" quest (`unova` theme): synced monotonically across devices. */
  .get('/me/quests/unova', requireAuth, async (c) => {
    const [row] = await db.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, c.get('user').id)).limit(1);
    const raw = row?.quests.unova;
    const resetAt = questResetAt(raw);
    return c.json({ ...parseUnovaProgress(raw), ...(resetAt ? { resetAt } : {}) });
  })
  .put(
    '/me/quests/unova',
    requireAuth,
    rateLimit({ windowMs: 60_000, max: 30 }),
    zValidator(
      'json',
      z.object({
        stage: z.number().int().min(0).max(UNOVA_DONE_STAGE),
        path: z.enum(UNOVA_PATHS).nullable(),
        clues: z.array(z.enum(UNOVA_CLUES)).max(UNOVA_CLUES.length),
      }),
    ),
    async (c) => {
      const me = c.get('user').id;
      const merged = await db.transaction(async (tx) => {
        const [row] = await tx.select({ quests: schema.users.quests }).from(schema.users).where(eq(schema.users.id, me)).for('update').limit(1);
        const raw = row?.quests.unova;
        const resetAt = questResetAt(raw);
        const next = mergeUnovaProgress(parseUnovaProgress(raw), parseUnovaProgress(c.req.valid('json')));
        const stored = resetAt ? { ...next, resetAt } : next;
        await tx.update(schema.users).set({ quests: sql`${schema.users.quests} || ${JSON.stringify({ unova: stored })}::jsonb` }).where(eq(schema.users.id, me));
        return stored;
      });
      return c.json(merged);
    },
  )
  .post('/onboarded', requireAuth, async (c) => {
    await db.update(schema.users).set({ onboardedAt: new Date() }).where(eq(schema.users.id, c.get('user').id));
    return c.json({ ok: true });
  })
  /**
   * Logged-in: use the friend code of the game instead of the one made at sign-up, so friends add the same code in
   * both. The old code stops working; friends already made stay friends. A code already taken is refused.
   */
  .put('/friend-code', requireAuth, rateLimit({ windowMs: 60_000, max: 10 }), zValidator('json', z.object({ friendCode: z.string().max(40) })), async (c) => {
    const me = c.get('user');
    const code = normalizeFriendCode(c.req.valid('json').friendCode);
    if (!code) return c.json({ error: 'invalid_code' }, 400);
    if (code === me.friendCode) return c.json({ user: publicUser(me) });
    const [clash] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.friendCode, code)).limit(1);
    if (clash) return c.json({ error: 'friend_code_taken' }, 409);
    try {
      await db.update(schema.users).set({ friendCode: code }).where(eq(schema.users.id, me.id));
      await audit(me.id, 'account.friend_code', 'user', me.id, { username: me.username, before: me.friendCode, after: code });
    } catch {
      // Taken between the check and the update.
      return c.json({ error: 'friend_code_taken' }, 409);
    }
    return c.json({ user: publicUser({ ...me, friendCode: code }) });
  })
  /** Logged-in: change the password, every other session is closed. */
  .post('/password', requireAuth, rateLimit({ windowMs: 60_000, max: 10 }), zValidator('json', z.object({ current: z.string(), password: z.string().min(8).max(200) })), async (c) => {
    const me = c.get('user');
    const [user] = await db.select().from(schema.users).where(sql`${schema.users.id} = ${me.id}`).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, c.req.valid('json').current))) return c.json({ error: 'invalid_credentials' }, 401);
    await db.update(schema.users).set({ passwordHash: await hashPassword(c.req.valid('json').password) }).where(sql`${schema.users.id} = ${me.id}`);
    await db.delete(schema.sessions).where(sql`${schema.sessions.userId} = ${me.id}`);
    await createSession(c, me.id);
    // Never the password itself: only that it changed.
    await audit(me.id, 'account.password', 'user', me.id, { username: me.username });
    return c.json({ ok: true });
  })
  /** Logged-out: username + one-time code handed over by an admin + new password. */
  .post('/reset', rateLimit({ windowMs: 60_000, max: 10 }), zValidator('json', z.object({ username: z.string().trim().min(3).max(20), code: z.string().trim().min(6).max(40), password: z.string().min(8).max(200) })), async (c) => {
    const { username, code, password } = c.req.valid('json');
    const [user] = await db.select().from(schema.users).where(sql`lower(${schema.users.username}) = lower(${username})`).limit(1);
    const valid = user?.resetHash && user.resetExpiresAt && user.resetExpiresAt.getTime() > Date.now() && user.resetHash === hashToken(code.toUpperCase().replace(/-/g, ''));
    if (!user || !valid) return c.json({ error: 'invalid_code' }, 401);
    await db.update(schema.users).set({ passwordHash: await hashPassword(password), resetHash: null, resetExpiresAt: null }).where(sql`${schema.users.id} = ${user.id}`);
    // Who handed the code over: the latest reset code made for this account.
    const [issued] = await db
      .select({ by: schema.users.username, at: schema.auditLog.createdAt })
      .from(schema.auditLog)
      .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.actorId))
      .where(and(eq(schema.auditLog.action, 'user.reset_code'), eq(schema.auditLog.targetId, user.id)))
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    await audit(user.id, 'account.password_reset', 'user', user.id, { username: user.username, codeBy: issued?.by ?? null, codeAt: issued?.at?.toISOString() ?? null });
    await db.delete(schema.sessions).where(sql`${schema.sessions.userId} = ${user.id}`);
    await createSession(c, user.id);
    return c.json({ user: publicUser({ ...user, role: user.role }) });
  })
  .delete('/me', requireAuth, rateLimit({ windowMs: 60_000, max: 10 }), zValidator('json', z.object({ password: z.string() })), async (c) => {
    const me = c.get('user');
    const [user] = await db.select().from(schema.users).where(sql`${schema.users.id} = ${me.id}`).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, c.req.valid('json').password))) return c.json({ error: 'invalid_credentials' }, 401);
    // Kept 30 days in the trash (an admin can bring it back), then gone for good.
    await trashAccount(me.id, null);
    // The account is gone, so the entry has no author: the name is kept in it.
    await audit(null, 'account.delete', 'user', me.id, { username: me.username });
    await destroySession(c);
    return c.json({ ok: true });
  });
