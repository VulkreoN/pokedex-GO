/**
 * The managers' corrections of what the sources say ("trad maison"), applied to every translation and Pokémon reading
 * of the app. Loaded with the app; a component showing translated source texts calls `useHouseFixes()` so it shows
 * a change as soon as it is made.
 */
import { setHouseFixes, type HouseFix } from '@mydexpogo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api.js';

const KEY = ['house-fixes'] as const;
type Reply = { fixes: HouseFix[] };

/** What a fix is about: a text (as the source writes it), or a Pokémon (its picture and name). */
export type FixTarget = { kind: 'text'; source: string; eventId?: string } | { kind: 'mon'; image: string; name: string; eventId?: string };

let applied: HouseFix[] | null = null;
const apply = (fixes: HouseFix[] | undefined) => {
  if (fixes && fixes !== applied) {
    applied = fixes;
    setHouseFixes(fixes);
  }
};

export function useHouseFixes() {
  const q = useQuery({ queryKey: KEY, queryFn: () => api<Reply>('/fixes'), staleTime: 5 * 60_000 });
  // Applied while rendering, so the cached list (restored at start) is in force from the first paint.
  apply(q.data?.fixes);
  return q;
}

export function useFixActions() {
  const qc = useQueryClient();
  const done = (r: Reply) => {
    apply(r.fixes);
    qc.setQueryData(KEY, r);
  };
  return {
    save: async (target: FixTarget, value: string) => done(await api<Reply>('/fixes', { method: 'PUT', body: { target, value } })),
    reset: async (target: FixTarget) => done(await api<Reply>('/fixes', { method: 'DELETE', body: { target } })),
  };
}
