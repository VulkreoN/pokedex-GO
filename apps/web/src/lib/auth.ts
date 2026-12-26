import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PublicUser } from '@mydexpogo/shared';
import { disablePush } from './social.js';
import { api, ApiError } from './api.js';
import { clearAccountClientState, getLastUserId, setLastUserId } from './persist.js';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ user: PublicUser | null }>('/auth/me').then((r) => r.user),
    staleTime: 60_000,
    // Retry network blips and transient 5xx/429 during rolling deploys before giving up.
    retry: (count, err) => (!(err instanceof ApiError) || err.status >= 500 || err.status === 429 || err.status === 408) && count < 3,
    retryDelay: (attempt) => Math.min(4000, 600 * 2 ** attempt),
  });
}

export function useAuthMutation(kind: 'login' | 'register') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { username: string; password: string; invite?: string }) => api<{ user: PublicUser }>(`/auth/${kind}`, { body }),
    onSuccess: async (r) => {
      const prevUid = getLastUserId();
      if (prevUid && prevUid !== r.user.id) {
        await clearAccountClientState(qc);
      }
      setLastUserId(r.user.id);
      qc.setQueryData(['me'], r.user);
      qc.invalidateQueries();
    },
  });
}

/** The friend code of the game, in place of the one made at sign-up. */
export function useSetFriendCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (friendCode: string) => api<{ user: PublicUser }>('/auth/friend-code', { method: 'PUT', body: { friendCode } }).then((r) => r.user),
    onSuccess: (user) => qc.setQueryData(['me'], user),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    // This device stops receiving the account's push notifications before the session ends.
    mutationFn: async () => {
      await disablePush().catch(() => {});
      await clearAccountClientState(qc);
      return api<{ ok: true }>('/auth/logout', { method: 'POST' });
    },
    onSuccess: () => {
      qc.setQueryData(['me'], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'dataset' && q.queryKey[0] !== 'me' });
    },
  });
}
