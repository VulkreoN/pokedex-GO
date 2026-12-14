/**
 * PvP roster slots in the URL, so a shared 3v3 or Show 6 link replays exactly the same battle.
 * One roster under a prefix `p` (`ta`, `tb`, `s6a`, `s6b`), one comma-separated entry per slot:
 * - `p`: form keys; `psh`: shadow flags (`1`/`0`);
 * - `pm`: moves, `FAST+CHARGED1+CHARGED2`;
 * - `piv`: IVs `atk-def-sta`, optionally `@level`;
 * - `pmg`: the Mega form's PvPoke id (GBL Mega Edition), empty when none.
 * The extra parameters are only written when some slot needs them, and older links without them still load.
 */
export interface SlotSpec {
  key: string;
  shadow?: boolean;
  iv?: { atk: number; def: number; sta: number };
  level?: number;
  moves?: string[];
  /** The Mega form's PvPoke id (e.g. `charizard_mega_y`), used in GBL's Mega Edition only. */
  mega?: string;
}

const ivOk = (n: number) => Number.isInteger(n) && n >= 0 && n <= 15;

function parseIv(raw: string | undefined): Pick<SlotSpec, 'iv' | 'level'> {
  const m = raw?.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{1,2})(?:@(\d{1,2}(?:\.5)?))?$/);
  if (!m) return {};
  const [atk, def, sta] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (![atk, def, sta].every(ivOk)) return {};
  const level = m[4] ? Number(m[4]) : undefined;
  return { iv: { atk, def, sta }, ...(level && level >= 1 && level <= 52 ? { level } : {}) };
}

export function readSlots(params: URLSearchParams, prefix: string, max: number): (SlotSpec | null)[] {
  const split = (k: string) => params.get(k)?.split(',').slice(0, max) ?? [];
  const keys = split(prefix);
  const shs = split(`${prefix}sh`);
  const moves = split(`${prefix}m`);
  const ivs = split(`${prefix}iv`);
  const megas = split(`${prefix}mg`);
  return Array.from({ length: max }, (_, i) => {
    const key = keys[i]?.trim();
    if (!key) return null;
    const mv = moves[i]?.split('+').filter((x) => /^[A-Z0-9_]+$/.test(x)) ?? [];
    const mega = megas[i]?.trim();
    return {
      key,
      shadow: shs[i] === '1',
      ...(mv.length >= 2 ? { moves: mv } : {}),
      ...parseIv(ivs[i]),
      ...(mega && /^[a-z0-9_]+_(mega(_[xy])?|primal)$/.test(mega) ? { mega } : {}),
    };
  });
}

/** Writes one roster into `n` in place, removing the parameters it no longer needs. */
export function writeSlots(n: URLSearchParams, prefix: string, slots: (SlotSpec | null)[]): void {
  const put = (k: string, on: boolean, v: string) => (on ? n.set(k, v) : n.delete(k));
  const keys = slots.map((s) => s?.key ?? '').join(',').replace(/,+$/, '');
  put(prefix, !!keys, keys);
  put(`${prefix}sh`, slots.some((s) => s?.shadow), slots.map((s) => (s?.shadow ? '1' : '0')).join(','));
  put(`${prefix}m`, slots.some((s) => s?.moves?.length), slots.map((s) => s?.moves?.join('+') ?? '').join(','));
  put(`${prefix}mg`, slots.some((s) => s?.mega), slots.map((s) => s?.mega ?? '').join(','));
  put(
    `${prefix}iv`,
    slots.some((s) => s?.iv),
    slots.map((s) => (s?.iv ? `${s.iv.atk}-${s.iv.def}-${s.iv.sta}${s.level ? `@${s.level}` : ''}` : '')).join(','),
  );
}
