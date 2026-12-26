/**
 * The managers' corrections ("trad maison") kept in memory for the server's own translations and readings (spawn,
 * research and raid alerts): loaded at start, after each change here, and every few minutes for the other replicas.
 */
import { fixModelProblem, fixTagsProblem, setHouseFixes, type HouseFix, type HouseFixKind } from '@mydexpogo/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { audit } from './audit.js';

const RELOAD_MS = 5 * 60_000;
let timer: ReturnType<typeof setInterval> | null = null;

/** Every fix, newest first, with who made it. */
export async function listHouseFixes(): Promise<HouseFix[]> {
  const rows = await db
    .select({ f: schema.houseFixes, by: schema.users.username })
    .from(schema.houseFixes)
    .leftJoin(schema.users, eq(schema.users.id, schema.houseFixes.updatedBy))
    .orderBy(schema.houseFixes.updatedAt);
  return rows
    .map(({ f, by }) => ({ kind: f.kind, source: f.source, eventId: f.eventId, value: f.value, updatedBy: by, updatedAt: f.updatedAt.toISOString() }))
    .reverse();
}

export async function reloadHouseFixes(): Promise<HouseFix[]> {
  const fixes = await listHouseFixes();
  setHouseFixes(fixes);
  return fixes;
}

/** Loads them now and keeps them fresh. Never blocks the start: a failure leaves the rules alone. */
export function startHouseFixes(): void {
  void reloadHouseFixes().catch((e) => console.error('house fixes', e));
  timer ??= setInterval(() => void reloadHouseFixes().catch(() => {}), RELOAD_MS);
  timer.unref?.();
}

const VARIANT_KEY = /^\d{1,4}(?:\.[fcg][A-Za-z0-9_]+)*$/;

export interface FixKey {
  kind: HouseFixKind;
  /** As stored: spaces folded for a text, `<picture>|<name>` for a Pokémon. */
  source: string;
  eventId: string;
}

const whereKey = (k: FixKey) =>
  and(eq(schema.houseFixes.kind, k.kind), eq(schema.houseFixes.source, k.source), eq(schema.houseFixes.eventId, k.eventId));

/** Why a value cannot be saved for this fix (tags the source lacks, a bad variant key), or null. */
export function fixValueProblem(k: FixKey, value: string): { error: string; tags?: string[] } | null {
  if (k.kind === 'text') {
    const modelErr = fixModelProblem(k.source);
    if (modelErr) return { error: `fix_${modelErr}` };
    const missing = fixTagsProblem(k.source, value);
    return missing.length ? { error: 'fix_tags', tags: missing } : null;
  }
  return VARIANT_KEY.test(value) ? null : { error: 'invalid_variant_key' };
}

/**
 * Sets a fix (a value) or removes it (null), and journals it with the full source so any version can be put back:
 * a manager's change (`fix.set` / `fix.reset`), an admin's restore of a version (`fix.restore`), or an undo.
 */
export async function writeFix(actorId: string | null, k: FixKey, value: string | null, action: 'fix.set' | 'fix.reset' | 'fix.restore' | 'fix.undo', extra: Record<string, unknown> = {}): Promise<HouseFix[]> {
  const [before] = await db.select().from(schema.houseFixes).where(whereKey(k)).limit(1);
  if (value === null) {
    if (before) await db.delete(schema.houseFixes).where(whereKey(k));
  } else {
    const now = new Date();
    await db
      .insert(schema.houseFixes)
      .values({ ...k, value, updatedBy: actorId, updatedAt: now })
      .onConflictDoUpdate({ target: [schema.houseFixes.kind, schema.houseFixes.source, schema.houseFixes.eventId], set: { value, updatedBy: actorId, updatedAt: now } });
  }
  if (before || value !== null) {
    await audit(actorId, action, k.kind, k.source.slice(0, 300), { source: k.source, eventId: k.eventId || null, before: before?.value ?? null, after: value, ...extra });
  }
  return reloadHouseFixes();
}

const FIX_ACTIONS = ['fix.set', 'fix.reset', 'fix.restore', 'fix.undo'];

export interface FixVersion {
  id: string;
  action: string;
  /** What the fix became (null: back to the automatic translation). */
  value: string | null;
  by: string | null;
  at: string;
  undone: boolean;
}

/** Every fix ever made (those back to automatic included), with its versions newest first: for the admins. */
export async function fixesWithHistory(q: string): Promise<(FixKey & { value: string | null; by: string | null; at: string; versions: FixVersion[] })[]> {
  const [current, rows] = await Promise.all([
    listHouseFixes(),
    db
      .select({ a: schema.auditLog, by: schema.users.username })
      .from(schema.auditLog)
      .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.actorId))
      .where(inArray(schema.auditLog.action, FIX_ACTIONS))
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(5000),
  ]);
  const keyOf = (kind: string, source: string, eventId: string | null | undefined) => `${kind}\u0000${eventId ?? ''}\u0000${source}`;
  const out = new Map<string, FixKey & { value: string | null; by: string | null; at: string; versions: FixVersion[] }>();
  for (const f of current) out.set(keyOf(f.kind, f.source, f.eventId), { kind: f.kind, source: f.source, eventId: f.eventId, value: f.value, by: f.updatedBy ?? null, at: f.updatedAt ?? '', versions: [] });
  for (const { a, by } of rows) {
    const d = a.data as { source?: string; eventId?: string | null; after?: string | null };
    // Entries made before the full source was journaled only have it cut at 300 characters.
    const source = d.source ?? a.targetId ?? '';
    const k = keyOf(a.targetType, source, d.eventId);
    const entry = out.get(k) ?? out.set(k, { kind: a.targetType as HouseFixKind, source, eventId: d.eventId ?? '', value: null, by, at: a.createdAt.toISOString(), versions: [] }).get(k)!;
    entry.versions.push({ id: a.id, action: a.action, value: a.action === 'fix.reset' ? null : (d.after ?? null), by, at: a.createdAt.toISOString(), undone: !!a.undoneAt });
  }
  const needle = q.trim().toLowerCase();
  return [...out.values()]
    .filter((f) => !needle || `${f.source} ${f.value ?? ''} ${f.versions.map((v) => v.value ?? '').join(' ')}`.toLowerCase().includes(needle))
    .sort((a, b) => (b.versions[0]?.at ?? b.at).localeCompare(a.versions[0]?.at ?? a.at));
}

/** Puts back what a journal entry replaced: its `before` (or the automatic translation when there was none). */
export async function undoFixEntry(entry: typeof schema.auditLog.$inferSelect, actorId: string): Promise<boolean> {
  const d = entry.data as { source?: string; eventId?: string | null; before?: string | null };
  const source = d.source ?? entry.targetId;
  if (!source || (entry.targetType !== 'text' && entry.targetType !== 'mon')) return false;
  await writeFix(actorId, { kind: entry.targetType, source, eventId: d.eventId ?? '' }, d.before ?? null, 'fix.undo', { undoes: entry.id });
  await db.update(schema.auditLog).set({ undoneAt: new Date() }).where(and(eq(schema.auditLog.id, entry.id), sql`${schema.auditLog.undoneAt} is null`));
  return true;
}
