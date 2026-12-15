import type { League } from './pvpoke.js';

export type BotDifficulty = 'rival' | 'veteran' | 'legend';
export type LiveBattleFormat = '1v1' | '3v3' | 's6p3';

/**
 * MCTS iterations per live turn in WebAssembly:
 * - `rival`: 0 (dedicated easy casual decider — no neural MCTS, no catch swaps, predictable shields)
 * - `veteran`: 128 (narrow-switch Rust WASM MCTS with restrained catches & slight human looseness)
 * - `legend`: 1024 (full-strength tactical Rust WASM bot with wide switches)
 */
export const BOT_DIFFICULTY_ITERS: Record<BotDifficulty, number> = {
  rival: 0,
  veteran: 128,
  legend: 1024,
};

const DIFF_KEY = 'pvpBotDifficulty';
const TELEM_KEY = 'pvpBotTelemetry';

export function savedBotDifficulty(): BotDifficulty {
  try {
    const v = localStorage.getItem(DIFF_KEY);
    if (v === 'rival' || v === 'veteran' || v === 'legend') return v;
  } catch {}
  return 'veteran';
}

export function setSavedBotDifficulty(d: BotDifficulty) {
  try {
    localStorage.setItem(DIFF_KEY, d);
  } catch {}
}

export function savedBotTelemetry(): boolean {
  try {
    const v = localStorage.getItem(TELEM_KEY);
    if (v === '0' || v === 'false') return false;
  } catch {}
  return true;
}

export function setSavedBotTelemetry(on: boolean) {
  try {
    localStorage.setItem(TELEM_KEY, on ? '1' : '0');
  } catch {}
}

export interface PvpBotMatchReport {
  league: League;
  format: LiveBattleFormat;
  difficulty: BotDifficulty;
  teamA: string[];
  teamB: string[];
  winner: 0 | 1 | null;
  turns: number;
  shieldsUsedA: number;
  shieldsUsedB: number;
  usedWasm: boolean;
  hiddenInfo: boolean;
  coachMode: boolean;
  log?: string;
}

/** Sends one anonymous Human-vs-Bot live arena match summary (zero PII, best-effort, never throws). */
export function reportPvpBotMatch(payload: PvpBotMatchReport) {
  if (!payload.teamA.length || !payload.teamB.length || payload.turns < 1) return;
  try {
    const appVersion = import.meta.env.VITE_APP_VERSION
      ? `${import.meta.env.VITE_APP_VERSION}+${String(import.meta.env.VITE_APP_COMMIT ?? '').slice(0, 7)}`
      : undefined;
    void fetch('/api/pvp-telemetry', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, ...(appVersion ? { appVersion } : {}) }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}
