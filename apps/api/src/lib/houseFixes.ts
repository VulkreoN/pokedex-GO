/**
 * The managers' corrections ("trad maison") kept in memory for the server's own translations and readings (spawn,
 * research and raid alerts): loaded at start, after each change here, and every few minutes for the other replicas.
 */
import { setHouseFixes, type HouseFix } from '@mydexpogo/shared';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/index.js';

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
