/** "My PvP Pokémon" and saved PvP teams: kept server-side per player, private. */
import { checkPvpTeam } from './eggBus.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PvpLeague, PvpTeam, PvpTeamSlot } from '@mydexpogo/shared';
import { api } from './api.js';
import { useMe } from './auth.js';

export interface MyPvpPokemon { id: string; formKey: string; atk: number; def: number; sta: number; level: number | null; shadow: boolean; note: string | null; createdAt: string }
export type MyPvpInput = Pick<MyPvpPokemon, 'formKey' | 'atk' | 'def' | 'sta' | 'level'> & { shadow?: boolean; note?: string | null };

const KEY = ['pvp-pokemon'];
const TEAMS_KEY = ['pvp-teams'];

export function useMyPvp() {
  const me = useMe();
  return useQuery({ queryKey: KEY, queryFn: () => api<{ pokemon: MyPvpPokemon[] }>('/pvp-pokemon').then((r) => r.pokemon), enabled: !!me.data });
}

export function useSaveMyPvp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: MyPvpInput & { id?: string }) =>
      p.id
        ? api<{ pokemon: MyPvpPokemon }>(`/pvp-pokemon/${p.id}`, { method: 'PATCH', body: { atk: p.atk, def: p.def, sta: p.sta, level: p.level, shadow: p.shadow } })
        : api<{ pokemon: MyPvpPokemon }>('/pvp-pokemon', { body: p }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useDeleteMyPvp() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api(`/pvp-pokemon/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}

export function usePvpTeams() {
  const me = useMe();
  return useQuery({ queryKey: TEAMS_KEY, queryFn: () => api<{ teams: PvpTeam[] }>('/pvp-teams').then((r) => r.teams), enabled: !!me.data });
}

/** Resolve a saved team into full `PvpTeamSlot[]` (preserving custom IVs, level, moveset, Shadow & Mega when saved). */
export function teamToSlots(team: PvpTeam): PvpTeamSlot[] {
  if (team.slots?.length) return team.slots.map((s) => ({ ...s }));
  return team.members.map((key) => ({ key }));
}

export function useSavePvpTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; league: PvpLeague; members: string[]; slots?: PvpTeamSlot[] | null; note?: string | null }) =>
      api<{ team: PvpTeam }>('/pvp-teams', { body }).then((r) => (checkPvpTeam(body.members), r)),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEAMS_KEY }),
  });
}

export function useUpdatePvpTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; name?: string; league?: PvpLeague; members?: string[]; slots?: PvpTeamSlot[] | null; note?: string | null }) =>
      api<{ team: PvpTeam }>(`/pvp-teams/${vars.id}`, {
        method: 'PATCH',
        body: { name: vars.name, league: vars.league, members: vars.members, slots: vars.slots, note: vars.note },
      }).then((r) => (checkPvpTeam(vars.members), r)),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEAMS_KEY }),
  });
}

export function useDeletePvpTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ ok: true }>(`/pvp-teams/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEAMS_KEY }),
  });
}

/* ---------- Personal PvP battle log: real matches the player records by hand ---------- */


export interface PvpBattleLog {
  id: string;
  league: PvpLeague;
  format: 'gbl' | '3v3' | 's6p3';
  teamA: string[];
  teamB: string[];
  winner: 0 | 1 | null;
  source: 'manual';
  note: string | null;
  createdAt: string;
}

const LOGS_KEY = ['pvp-logs'];

export function usePvpLogs() {
  const me = useMe();
  return useQuery({
    queryKey: LOGS_KEY,
    queryFn: () => api<{ logs: PvpBattleLog[] }>('/pvp-logs').then((r) => r.logs),
    enabled: !!me.data,
  });
}

export function useLogPvpBattle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      league: PvpLeague;
      format: 'gbl' | '3v3' | 's6p3';
      teamA: string[];
      teamB: string[];
      winner: 0 | 1 | null;
      source: 'manual';
      note?: string | null;
    }) => api<{ log: PvpBattleLog }>('/pvp-logs', { body }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: LOGS_KEY });
      void qc.invalidateQueries({ queryKey: ['game', 'pvp-community-meta', vars.league] });
    },
  });
}

export function useDeletePvpLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ ok: true }>(`/pvp-logs/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LOGS_KEY });
      void qc.invalidateQueries({ queryKey: ['game', 'pvp-community-meta'] });
    },
  });
}
