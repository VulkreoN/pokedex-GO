import { hash, verify } from '@node-rs/argon2';
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { noteVisit, visitDue } from './lib/secretMedals.js';
import { db, schema } from './db/index.js';
import { env } from './env.js';
import { audit } from './lib/audit.js';
import { hashToken, newId, newSessionToken } from './lib/ids.js';
import { hub } from './notify/hub.js';

export const SESSION_COOKIE = 'sid';
const SESSION_DAYS = 90;
const STAFF_SESSION_DAYS = 14;
const MAX_SESSION_DAYS = 365;
const STAFF_MAX_SESSION_DAYS = 30;
/** Active sessions are extended (DB + cookie) at most once a day so regular players never get logged out. */
const SESSION_RENEW_AFTER_MS = 24 * 3600_000;
const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

export type Role = 'user' | 'manager' | 'admin';
export type AuthUser = {
  id: string;
  username: string;
  friendCode: string;
  role: Role;
  createdAt: Date;
  onboardedAt?: Date | null;
  medalsMaxed?: boolean;
  medalsResetAt?: Date | null;
  /** Internal SHA-256 hash of the active session token (never serialized in `publicUser`). */
  sidHash?: string;
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  return verify(stored, password).catch(() => false);
}

const sessionDaysFor = (role: Role) => (role === 'user' ? SESSION_DAYS : STAFF_SESSION_DAYS);
const maxSessionDaysFor = (role: Role) => (role === 'user' ? MAX_SESSION_DAYS : STAFF_MAX_SESSION_DAYS);

function setSessionCookie(c: Context, token: string, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: env.cookieSecure,
    path: '/',
    expires: expiresAt,
  });
}

export async function createSession(c: Context, userId: string, role: Role = 'user'): Promise<void> {
  const prev = getCookie(c, SESSION_COOKIE);
  if (prev && SESSION_TOKEN_RE.test(prev)) {
    const prevHash = hashToken(prev);
    await db.delete(schema.sessions).where(eq(schema.sessions.id, prevHash)).catch(() => {});
    hub.disconnectSession(prevHash);
  }
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + sessionDaysFor(role) * 86_400_000);
  await db.insert(schema.sessions).values({
    id: hashToken(token),
    userId,
    expiresAt,
    userAgent: c.req.header('user-agent')?.slice(0, 300) ?? null,
    lastUsedAt: new Date(),
  });
  setSessionCookie(c, token, expiresAt);
}

export async function destroySession(c: Context): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token && SESSION_TOKEN_RE.test(token)) {
    const sidHash = hashToken(token);
    await db.delete(schema.sessions).where(eq(schema.sessions.id, sidHash));
    hub.disconnectSession(sidHash);
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'Lax', secure: env.cookieSecure });
}

export async function userFromRequest(c: Context): Promise<AuthUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token || !SESSION_TOKEN_RE.test(token)) return null;
  const rows = await db
    .select({
      user: schema.users,
      expiresAt: schema.sessions.expiresAt,
      sessionCreatedAt: schema.sessions.createdAt,
      sid: schema.sessions.id,
      lastUsedAt: schema.sessions.lastUsedAt,
      userAgent: schema.sessions.userAgent,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(eq(schema.sessions.id, hashToken(token)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const now = Date.now();
  const maxLifetimeMs = maxSessionDaysFor(row.user.role) * 86_400_000;
  if (row.expiresAt.getTime() < now || now - row.sessionCreatedAt.getTime() > maxLifetimeMs) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, row.sid));
    hub.disconnectSession(row.sid);
    return null;
  }
  // A suspended account's sessions stop working at once (a suspension for a set time ends on its own).
  if (row.user.suspendedAt && !(await liftEndedSuspension(row.user))) return null;
  // Sessions opened before devices were recorded learn theirs on their next request.
  const ua = !row.userAgent ? c.req.header('user-agent')?.slice(0, 300) : undefined;
  const windowMs = sessionDaysFor(row.user.role) * 86_400_000;
  const absCap = row.sessionCreatedAt.getTime() + maxLifetimeMs;
  const targetExpiresMs = Math.min(now + windowMs, absCap);
  const needsRenew = targetExpiresMs - row.expiresAt.getTime() >= SESSION_RENEW_AFTER_MS;
  if (needsRenew) {
    const nextExpires = new Date(targetExpiresMs);
    let renewed = false;
    try {
      await db
        .update(schema.sessions)
        .set({ expiresAt: nextExpires, lastUsedAt: new Date(now), ...(ua ? { userAgent: ua } : {}) })
        .where(eq(schema.sessions.id, row.sid));
      renewed = true;
    } catch {}
    if (renewed) setSessionCookie(c, token, nextExpires);
  } else if (ua || !row.lastUsedAt || now - row.lastUsedAt.getTime() > 3600_000) {
    void db.update(schema.sessions).set({ lastUsedAt: new Date(now), ...(ua ? { userAgent: ua } : {}) }).where(eq(schema.sessions.id, row.sid)).catch(() => {});
  }
  const { id, username, friendCode, role, createdAt, lastSeenAt, onboardedAt, medalsMaxed, medalsResetAt } = row.user;
  // Hourly, and at the first request of a new day, so every day of visit is noted (Loyal medal).
  if (visitDue(lastSeenAt)) {
    void db.update(schema.users).set({ lastSeenAt: new Date() }).where(eq(schema.users.id, id)).catch(() => {});
    noteVisit(id);
  }
  return { id, username, friendCode, role, createdAt, onboardedAt, medalsMaxed, medalsResetAt, sidHash: row.sid };
}

/** Checks whether a specific session hash is still valid and its owner is not suspended (used to re-check long-lived SSE streams). */
export async function isSessionActive(sidHash: string): Promise<boolean> {
  const [row] = await db
    .select({ expiresAt: schema.sessions.expiresAt, sessionCreatedAt: schema.sessions.createdAt, role: schema.users.role, suspendedAt: schema.users.suspendedAt, suspendedUntil: schema.users.suspendedUntil })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(eq(schema.sessions.id, sidHash))
    .limit(1);
  if (!row) return false;
  const now = Date.now();
  if (row.expiresAt.getTime() < now || now - row.sessionCreatedAt.getTime() > maxSessionDaysFor(row.role) * 86_400_000) return false;
  if (row.suspendedAt && (!row.suspendedUntil || row.suspendedUntil.getTime() > now)) return false;
  return true;
}

/** Removes expired sessions from PostgreSQL so abandoned rows do not accumulate. */
export async function pruneExpiredSessions(): Promise<void> {
  await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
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
  if ((RANK[user.role] ?? -1) < RANK[role]) return c.json({ error: 'forbidden' }, 403);
  c.set('user', user);
  await next();
};

export { newId };
