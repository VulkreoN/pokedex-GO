import { hash, verify } from '@node-rs/argon2';
import { and, eq, isNotNull } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { noteVisit, visitDue } from './lib/secretMedals.js';
import { db, schema } from './db/index.js';
import { env } from './env.js';
import { audit } from './lib/audit.js';
import { hashToken, newId, newSessionToken } from './lib/ids.js';

export const SESSION_COOKIE = 'sid';
const SESSION_DAYS = 90;
/** Active sessions are extended (DB + cookie) at most once a day so regular players never get logged out. */
const SESSION_RENEW_AFTER_MS = 24 * 3600_000;

export type Role = 'user' | 'manager' | 'admin';
export type AuthUser = { id: string; username: string; friendCode: string; role: Role; createdAt: Date; onboardedAt?: Date | null; medalsMaxed?: boolean; medalsResetAt?: Date | null };

export async function hashPassword(password: string): Promise<string> {
  return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  return verify(stored, password).catch(() => false);
}

function setSessionCookie(c: Context, token: string, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: env.cookieSecure,
    path: '/',
    expires: expiresAt,
  });
}

export async function createSession(c: Context, userId: string): Promise<void> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(schema.sessions).values({ id: hashToken(token), userId, expiresAt, userAgent: c.req.header('user-agent')?.slice(0, 300) ?? null, lastUsedAt: new Date() });
  setSessionCookie(c, token, expiresAt);
}

export async function destroySession(c: Context): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.id, hashToken(token)));
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export async function userFromRequest(c: Context): Promise<AuthUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const rows = await db
    .select({ user: schema.users, expiresAt: schema.sessions.expiresAt, sid: schema.sessions.id, lastUsedAt: schema.sessions.lastUsedAt, userAgent: schema.sessions.userAgent })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(eq(schema.sessions.id, hashToken(token)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const now = Date.now();
  if (row.expiresAt.getTime() < now) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, row.sid));
    return null;
  }
  // A suspended account's sessions stop working at once (a suspension for a set time ends on its own).
  if (row.user.suspendedAt && !(await liftEndedSuspension(row.user))) return null;
  // Sessions opened before devices were recorded learn theirs on their next request.
  const ua = !row.userAgent ? c.req.header('user-agent')?.slice(0, 300) : undefined;
  const needsRenew = row.expiresAt.getTime() - now < SESSION_DAYS * 86_400_000 - SESSION_RENEW_AFTER_MS;
  if (needsRenew) {
    const nextExpires = new Date(now + SESSION_DAYS * 86_400_000);
    await db
      .update(schema.sessions)
      .set({ expiresAt: nextExpires, lastUsedAt: new Date(now), ...(ua ? { userAgent: ua } : {}) })
      .where(eq(schema.sessions.id, row.sid))
      .catch(() => {});
    setSessionCookie(c, token, nextExpires);
  } else if (ua || !row.lastUsedAt || now - row.lastUsedAt.getTime() > 3600_000) {
    void db.update(schema.sessions).set({ lastUsedAt: new Date(now), ...(ua ? { userAgent: ua } : {}) }).where(eq(schema.sessions.id, row.sid)).catch(() => {});
  }
  const { id, username, friendCode, role, createdAt, lastSeenAt, onboardedAt, medalsMaxed, medalsResetAt } = row.user;
  // Hourly, and at the first request of a new day, so every day of visit is noted (Loyal medal).
  if (visitDue(lastSeenAt)) {
    void db.update(schema.users).set({ lastSeenAt: new Date() }).where(eq(schema.users.id, id)).catch(() => {});
    noteVisit(id);
  }
  return { id, username, friendCode, role, createdAt, onboardedAt, medalsMaxed, medalsResetAt };
}

/**
 * A suspension for a set time whose end has passed is lifted (and journaled) when the player comes back.
 * True when the account is free again.
 */
export async function liftEndedSuspension(u: { id: string; username: string; suspendedAt: Date | null; suspendedUntil: Date | null }): Promise<boolean> {
  if (!u.suspendedAt) return true;
  if (!u.suspendedUntil || u.suspendedUntil.getTime() > Date.now()) return false;
  const lifted = await db.update(schema.users).set({ suspendedAt: null, suspendedUntil: null }).where(and(eq(schema.users.id, u.id), isNotNull(schema.users.suspendedAt))).returning({ id: schema.users.id });
  if (lifted.length) await audit(null, 'user.unsuspend', 'user', u.id, { username: u.username, auto: true });
  u.suspendedAt = null;
  return true;
}

export type AuthEnv = { Variables: { user: AuthUser } };

/** Rejects with 401 unless a valid session cookie is present. */
export const requireAuth: MiddlewareHandler<AuthEnv> = async (c, next) => {
  const user = await userFromRequest(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  c.set('user', user);
  await next();
};

export function publicUser(u: AuthUser) {
  return { id: u.id, username: u.username, friendCode: u.friendCode, role: u.role, createdAt: u.createdAt.toISOString(), onboarded: !!u.onboardedAt, ...(u.medalsMaxed ? { medalsMaxed: true } : {}), ...(u.medalsResetAt ? { medalsResetAt: u.medalsResetAt.toISOString() } : {}) };
}

const RANK: Record<Role, number> = { user: 0, manager: 1, admin: 2 };

/** Requires a session and at least the given role. */
export const requireRole = (role: Role): MiddlewareHandler<AuthEnv> => async (c, next) => {
  const user = await userFromRequest(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  if (RANK[user.role] < RANK[role]) return c.json({ error: 'forbidden' }, 403);
  c.set('user', user);
  await next();
};

export { newId };
