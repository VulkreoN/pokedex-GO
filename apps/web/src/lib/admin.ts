import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Gender, LocalizedText, Role , VariantKind } from '@mydexpogo/shared';
import { api } from './api.js';

export interface SourceFreshness { name: string; label: string; updatedAt: string | null; url: string }
export interface DataStatus {
  generatedAt: string | null;
  version: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  durationMs: number | null;
  nextRunAt: string | null;
  refreshHours: number;
  running: boolean;
  stats: { species?: number; variants?: number; datamined?: number } | null;
  eventsArchived: number;
  sources: SourceFreshness[];
  feed?: { enabled: { discord: string[]; news: string[] }; lastRunAt: string | null; lastError: string | null; running: boolean; pending: number };
}
export interface OverrideMeta {
  dex: number;
  label: LocalizedText | null;
  img: string | null;
  kind: VariantKind;
  released?: boolean;
  shinyReleased?: boolean;
  noEvolve?: boolean;
  noMega?: boolean;
  genders?: Gender[] | null;
}
export type SpeciesAbilities = { lucky?: boolean; shadow?: boolean; dynamax?: boolean };
export interface Override { variantKey: string; released: boolean | null; label: LocalizedText | null; genders: Gender[] | null; shinyReleased: boolean | null; noEvolve: boolean | null; noMega: boolean | null; kind: VariantKind | null; hidden: boolean | null; abilities?: SpeciesAbilities | null; meta?: OverrideMeta | null; updatedBy: string | null; updatedAt: string }
export type OverrideLabelInput = { en?: string; fr?: string } | null;

export const useDataStatus = () => useQuery({ queryKey: ['data-status'], queryFn: () => api<DataStatus>('/data/status'), refetchInterval: (q) => (q.state.data?.running ? 5000 : false) });

export const useOverrides = (enabled: boolean) =>
  useQuery({ queryKey: ['overrides'], queryFn: () => api<{ overrides: Override[] }>('/overrides').then((r) => r.overrides), enabled });

/** The same correction on many variants; a field left undefined is not touched. */
export function useBulkOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { keys: string[]; released?: boolean | null; label?: OverrideLabelInput; shinyReleased?: boolean | null; noEvolve?: boolean | null; noMega?: boolean | null; kind?: VariantKind | null; hidden?: boolean | null }) =>
      api<{ ok: true; count: number; updatedLists?: number; removedEntries?: number }>('/overrides', { method: 'PATCH', body }),
    onSuccess: () => {
      for (const k of [['overrides'], ['dataset'], ['lists'], ['list'], ['lists-membership'], ['postcards-discover']]) void qc.invalidateQueries({ queryKey: k });
    },
  });
}

export function useSetOverride() {
  const qc = useQueryClient();
  return useMutation({
    // A save rewrites the whole correction: callers pass every field, the ones they did not touch included.
    mutationFn: (vars: { variantKey: string; released?: boolean | null; label?: OverrideLabelInput; genders?: Gender[] | null; shinyReleased?: boolean | null; noEvolve?: boolean | null; noMega?: boolean | null; kind?: VariantKind | null; hidden?: boolean | null }) =>
      api<{ ok: true; updatedLists?: number; removedEntries?: number }>(`/overrides/${vars.variantKey}`, {
        method: 'PUT',
        body: { released: vars.released ?? null, label: vars.label ?? null, genders: vars.genders ?? null, shinyReleased: vars.shinyReleased ?? null, noEvolve: vars.noEvolve ?? null, noMega: vars.noMega ?? null, kind: vars.kind ?? null, hidden: vars.hidden ?? null },
      }),
    onSuccess: () => {
      for (const k of [['overrides'], ['dataset'], ['lists'], ['list'], ['lists-membership'], ['postcards-discover']]) void qc.invalidateQueries({ queryKey: k });
    },
  });
}

/** Managers: what the game lets a species be (Lucky, Shadow, Dynamax), each true / false / null for automatic. */
export function useSetAbilities() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { dex: number; lucky: boolean | null; shadow: boolean | null; dynamax: boolean | null }) =>
      api<{ ok: true }>(`/overrides/${vars.dex}/abilities`, { method: 'PUT', body: { lucky: vars.lucky, shadow: vars.shadow, dynamax: vars.dynamax } }),
    onSuccess: () => {
      for (const k of [['overrides'], ['dataset'], ['lists'], ['list']]) void qc.invalidateQueries({ queryKey: k });
    },
  });
}

export function useRefreshData() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api<{ started: boolean }>('/data/refresh', { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['data-status'] }) });
}

export interface AdminUser {
  id: string;
  username: string;
  role: Role;
  friendCode: string;
  createdAt: string;
  lastSeenAt?: string | null;
  suspendedAt?: string | null;
  listsCount?: number;
}
export type AdminUserFilter = 'all' | 'staff' | 'suspended' | 'push';
export type AdminUserSort = 'role' | 'recent' | 'created';
export const useUsers = (q: string, offset: number, enabled: boolean, filter: AdminUserFilter = 'all', sort: AdminUserSort = 'role') =>
  useQuery({
    queryKey: ['users', q, offset, filter, sort],
    queryFn: () =>
      api<{ users: AdminUser[]; total: number; offset: number }>(
        `/users?q=${encodeURIComponent(q)}&offset=${offset}&filter=${filter}&sort=${sort}`,
      ),
    enabled,
    placeholderData: (prev) => prev,
  });
export function useSetRole() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (vars: { id: string; role: Role }) => api<{ ok: true }>(`/users/${vars.id}/role`, { method: 'PATCH', body: { role: vars.role } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }) });
}

export function relativeTime(iso: string | null, lang: string): string {
  if (!iso) return '?';
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400 * 2) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

/* ---------- Admin panel ---------- */

export interface AdminStats {
  users: number;
  active7: number;
  active30: number;
  lists: number;
  entries: number;
  friendships: number;
  luckyFriends?: number;
  pvpTeams?: number;
  pushDevices: number;
  raidAlerts7: number;
  errorsToday: number;
  openReports: number;
  pendingFeed?: number;
  signupsByWeek: { week: string; n: number }[];
}
export interface SourceHealth { okAt: string | null; errorAt: string | null; error: string | null }
export interface AdminHealth {
  version: string;
  startedAt: string;
  dataset: DataStatus;
  sources: Partial<Record<'dataset' | 'research' | 'promo' | 'events' | 'eventPages' | 'fandom' | 'serebii' | 'pvpoke' | 'raids' | 'hunts' | 'feed', SourceHealth>>;
  runtime?: { memoryMb: number; dbSizeMb: number | null; sseConnections: number };
}
export interface AdminSession { createdAt: string; lastUsedAt: string | null; expiresAt: string; userAgent: string | null }
export interface AdminUserDetail {
  sessions: AdminSession[];
  friends: { id: string; username: string }[];
  /** Secret medals the player owns (all of them while 'All achievements' is on). */
  secretMedals?: string[];
  user: AdminUser & { medalsMaxed?: boolean; lastSeenAt: string | null; suspendedAt: string | null; suspendedUntil: string | null; suspendedBy: string | null; suspendReason: string | null };
  counts: { lists: number; entries: number; friends: number; sessions: number; devices: number; pvp: number; pvpTeams?: number };
}
export interface SignupSettings { mode: 'open' | 'invite' | 'closed'; dailyCap: number | null }
export interface Invite { id: string; note: string | null; maxUses: number; uses: number; expiresAt: string | null; createdAt: string }
export interface AuditEntry { id: string; actor: string | null; action: string; targetType: string; targetId: string | null; data: Record<string, unknown>; createdAt: string; undoneAt: string | null; undoable: boolean }
export interface Report { id: string; variantKey: string; kind: 'name' | 'released' | 'gender' | 'picture' | 'other'; message: string | null; status: 'open' | 'resolved' | 'dismissed'; by: string | null; createdAt: string; handledAt: string | null }
export interface Announcement { id: string; message: string; level: 'info' | 'warning'; link: string | null; active: boolean; createdAt: string; pushedAt: string | null; pushCount: number | null }

export const useAdminStats = () => useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api<AdminStats>('/admin/stats') });
export const useAdminHealth = () => useQuery({ queryKey: ['admin', 'health'], queryFn: () => api<AdminHealth>('/admin/health'), refetchInterval: (q) => (q.state.data?.dataset.running ? 5000 : false) });
export const useAdminUser = (id: string | null) => useQuery({ queryKey: ['admin', 'user', id], queryFn: () => api<AdminUserDetail>(`/admin/users/${id}`), enabled: !!id });
export interface AdminList { id: string; name: string; visibility: string; entries: number }
export const useAdminUserLists = (id: string | null) => useQuery({ queryKey: ['admin', 'user-lists', id], queryFn: () => api<{ lists: AdminList[] }>(`/admin/users/${id}/lists`).then((r) => r.lists), enabled: !!id });
export interface TrashedList { id: string; name: string; entries: number; deletedAt: string; purgeAt: string; by: string | null }
export const useAdminUserTrash = (id: string | null) => useQuery({ queryKey: ['admin', 'user-trash', id], queryFn: () => api<{ lists: TrashedList[] }>(`/admin/users/${id}/trash`).then((r) => r.lists), enabled: !!id });
export interface TrashedAccount { id: string; username: string; deletedAt: string; purgeAt: string; by: string | null }
export const useAccountTrash = () => useQuery({ queryKey: ['admin', 'account-trash'], queryFn: () => api<{ accounts: TrashedAccount[] }>('/admin/trash/accounts').then((r) => r.accounts) });
export interface FriendSettings { directory: boolean }
export const useFriendSettings = () => useQuery({ queryKey: ['admin', 'friends-settings'], queryFn: () => api<{ settings: FriendSettings }>('/admin/friends-settings') });
export const useSignups = () => useQuery({ queryKey: ['admin', 'signups'], queryFn: () => api<{ settings: SignupSettings; invites: Invite[] }>('/admin/signups') });
export type AuditKind = 'all' | 'accounts' | 'lists' | 'data' | 'admin';
export const useAudit = (offset: number, kind: AuditKind = 'all', q = '') =>
  useQuery({
    queryKey: ['admin', 'audit', kind, offset, q],
    queryFn: () =>
      api<{ entries: AuditEntry[]; offset: number }>(
        `/admin/audit?offset=${offset}${kind === 'all' ? '' : `&kind=${kind}`}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      ),
    placeholderData: (p) => p,
  });
export const useReports = (status: 'open' | 'handled', enabled = true) => useQuery({ queryKey: ['reports', status], queryFn: () => api<{ reports: Report[] }>(`/reports?status=${status}`).then((r) => r.reports), enabled });
export const useAdminAnnouncements = () => useQuery({ queryKey: ['admin', 'announcements'], queryFn: () => api<{ announcements: Announcement[]; pushAccounts: number }>('/admin/announcements') });

/** Any admin call; refreshes the panel (and the user list) afterwards. */
export function useAdminAction<V>(call: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: () => {
      for (const k of [['admin'], ['users'], ['reports'], ['data-status'], ['announcement'], ['overrides'], ['dataset']]) void qc.invalidateQueries({ queryKey: k });
    },
  });
}
