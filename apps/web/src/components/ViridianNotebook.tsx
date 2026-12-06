/**
 * Viridian Forest Scout's Notebook & hidden collectible leaves for the secret Caterpie (#010) quest (9 pages).
 *
 * - `ViridianLeafTrigger`: discreet mysterious leaf tucked at the bottom of #010 Caterpie's page.
 *   Outside Game Boy theme it whispers a cryptic clue about "modern screens"; in Game Boy theme it starts the quest!
 * - `ViridianNotebook`: progress tracker shown on #010 Caterpie once the quest has begun (stages 1 -> 9).
 * - `HiddenLeaf`: hidden Viridian leaf rendered across 5 spots ONLY during stage 6 while wearing the Game Boy theme.
 */
import { useState } from 'react';
import { useMe } from '../lib/auth.js';
import { feedback, useFeedbackPref } from '../lib/feedback.js';
import { useT } from '../lib/i18n.js';
import { isReleasedTeam, useTeam } from '../lib/team.js';
import {
  LEAF_SPOTS,
  QUEST_TOTAL_PAGES,
  VIRIDIAN_DONE_STAGE,
  VIRIDIAN_LEAF_STAGE,
  VIRIDIAN_MAZE_STAGE,
  canEnterViridianMaze,
  collectViridianLeaf,
  isGameBoyActive,
  isLeafVisible,
  noteViridianCry,
  openViridianMaze,
  startViridianQuest,
  useViridianQuest,
  useViridianSubProgress,
  type LeafSpot,
} from '../lib/viridianQuest.js';
import { useToast } from './toast.js';
import { Button } from './ui.js';

let leafAudioCtx: AudioContext | null = null;
export function playViridianChime(enabled: boolean, kind: 'page' | 'leaf' | 'hint' = 'page') {
  if (!enabled || typeof window === 'undefined') return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    leafAudioCtx ??= new Ctor();
    if (leafAudioCtx.state === 'suspended') void leafAudioCtx.resume();
    const ctx = leafAudioCtx;
    const now = ctx.currentTime;
    const notes: [number, number, number][] =
      kind === 'hint'
        ? [[392, 0, 0.08], [330, 0.09, 0.14]]
        : kind === 'leaf'
          ? [[523.25, 0, 0.07], [659.25, 0.07, 0.08], [783.99, 0.15, 0.16]]
          : [[523.25, 0, 0.07], [659.25, 0.07, 0.07], [783.99, 0.14, 0.07], [1046.5, 0.21, 0.22]];
    for (const [freq, delay, dur] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square'; // Authentic 8-bit Game Boy pulse wave
      osc.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.045, now + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    }
  } catch {}
}

function PixelLeafSvg({ size = 18, bright = false }: { size?: number; bright?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={{ imageRendering: 'pixelated' }}>
      <path d="M11 2h3v3h-1v2h-1v2h-2v2H8v1H5v-1H4v-2h1V7h1V5h2V4h2V3h1V2Z" fill={bright ? '#9bbc0f' : '#306230'} />
      <path d="M10 3h2v2h-1v2H9v2H7v1H6V8h1V6h2V4h1V3Z" fill={bright ? '#c8e858' : '#8bac0f'} />
      <path d="M3 13h1v-1h1v-1h1v-1h1V9h1V8h1V7h1V6H9v1H8v1H7v1H6v1H5v1H4v1H3v1Z" fill="#0f380f" />
    </svg>
  );
}

/** Celebrates a quest step cleared away from #010's page (a new notebook page shows up there). */
export function useViridianPageFound() {
  const t = useT();
  const toast = useToast();
  const sounds = useFeedbackPref('sounds');
  return () => {
    feedback('tick');
    playViridianChime(sounds, 'page');
    toast(t.viridian_page_found, { duration: 4500 });
  };
}

/** Handles cry-based quest trials (Page 2 metamorphosis sequence & Page 8 night call). */
export function useViridianCryHandler() {
  const t = useT();
  const toast = useToast();
  const sounds = useFeedbackPref('sounds');
  const team = useTeam();
  return (dex: number) => {
    const res = noteViridianCry(dex, team);
    if (res.kind === 'none') return;
    if (res.kind === 'cry_progress') {
      playViridianChime(sounds, 'leaf');
      toast(t.viridian_cry_step(res.step, res.total), { duration: 2400 });
    } else if (res.kind === 'cry_reset') {
      playViridianChime(sounds, 'hint');
      toast(t.viridian_cry_reset, { duration: 2600 });
    } else if (res.kind === 'cry_done') {
      feedback('tick');
      playViridianChime(sounds, 'page');
      toast(t.viridian_page_found, { duration: 4500 });
    } else if (res.kind === 'night_needs_dark') {
      playViridianChime(sounds, 'hint');
      toast(t.viridian_night_needs_dark, { duration: 3600 });
    } else if (res.kind === 'night_progress') {
      playViridianChime(sounds, 'leaf');
      toast(t.viridian_night_step(res.step, res.total), { duration: 2400 });
    } else if (res.kind === 'night_reset') {
      playViridianChime(sounds, 'hint');
    } else if (res.kind === 'night_done') {
      feedback('tick');
      playViridianChime(sounds, 'page');
      toast(t.viridian_maze_unlocked_toast, {
        duration: 6000,
        action: { label: t.viridian_enter_short, onClick: openViridianMaze },
      });
    }
  };
}

/** Discreet starting leaf tucked at the bottom of #010 Caterpie's species page (like Deoxys's triangle on #386). */
export function ViridianLeafTrigger() {
  const t = useT();
  const toast = useToast();
  const sounds = useFeedbackPref('sounds');
  const team = useTeam();
  const quest = useViridianQuest();
  const me = useMe();

  // Not released yet: only admins find the leaf (and so the whole hunt) for now.
  if (!isReleasedTeam('caterpie') && me.data?.role !== 'admin') return null;
  if (quest.stage >= 1) return null;

  const onTap = () => {
    const res = startViridianQuest(team);
    if (res === 'needs_gameboy') {
      feedback('tick');
      playViridianChime(sounds, 'hint');
      toast(t.viridian_needs_gameboy_hint, { duration: 4200 });
      return;
    }
    if (res === 'started') {
      feedback('tick');
      playViridianChime(sounds, 'page');
      toast(t.viridian_stage1_toast, { duration: 4200 });
    }
  };

  const inGb = isGameBoyActive(team);
  return (
    <button
      type="button"
      onClick={onTap}
      aria-label={t.viridian_leaf_label}
      title={t.viridian_leaf_label}
      className={`group relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition hover:scale-110 active:scale-95 ${
        inGb
          ? 'border-[#8bac0f] bg-[#0f380f] shadow-[0_0_14px_rgba(155,188,15,0.45)]'
          : 'border-emerald-700/35 bg-emerald-950/15 opacity-70 hover:opacity-100 dark:border-emerald-400/30 dark:bg-emerald-950/50'
      }`}
    >
      <span className={inGb ? 'animate-pulse' : ''}>
        <PixelLeafSvg size={20} bright={inGb} />
      </span>
    </button>
  );
}

/** Collectible hidden leaf for Page 7 — only visible during `VIRIDIAN_LEAF_STAGE` while wearing the Game Boy (1989) theme. */
export function HiddenLeaf({ spot, className = '' }: { spot: LeafSpot; className?: string }) {
  const t = useT();
  const toast = useToast();
  const sounds = useFeedbackPref('sounds');
  const team = useTeam();
  const quest = useViridianQuest();
  const [popping, setPopping] = useState(false);

  const visible = isLeafVisible(spot, quest, team);
  if (!visible && !popping) return null;

  const pick = () => {
    if (popping || !visible) return;
    setPopping(true);
    feedback('tick');
    const res = collectViridianLeaf(spot, team);
    playViridianChime(sounds, res.allCollected ? 'page' : 'leaf');
    if (res.allCollected) {
      toast(t.viridian_all_leaves_toast, { duration: 5200 });
    } else if (res.collected) {
      toast(t.viridian_leaf_found(res.count, res.total), { duration: 3500 });
    }
    window.setTimeout(() => setPopping(false), 260);
  };

  return (
    <button
      type="button"
      onClick={pick}
      aria-label={t.viridian_leaf_label}
      title={t.viridian_leaf_label}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#8bac0f]/70 bg-[#0f380f]/90 shadow-[0_0_12px_rgba(155,188,15,0.4)] transition duration-200 hover:scale-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky ${
        popping ? 'scale-150 opacity-0' : 'animate-pulse opacity-90 hover:opacity-100'
      } ${className}`}
    >
      <PixelLeafSvg size={18} bright />
    </button>
  );
}

/** Scout's Notebook shown on #010 Caterpie's page once the quest is active (tracks pages 1 -> 9 + opens the maze). */
export function ViridianNotebook() {
  const t = useT();
  const team = useTeam();
  const sounds = useFeedbackPref('sounds');
  const quest = useViridianQuest();
  const sub = useViridianSubProgress();
  const [open, setOpen] = useState(() => quest.stage < VIRIDIAN_DONE_STAGE);

  if (quest.stage === 0) return null;

  const inGb = isGameBoyActive(team);
  const done = quest.stage >= VIRIDIAN_DONE_STAGE;
  const canMaze = canEnterViridianMaze(quest, team);
  const needsSounds = !sounds && (quest.stage === 1 || quest.stage === 7);
  const stepNum = Math.min(QUEST_TOTAL_PAGES, quest.stage + (done ? 0 : 1));
  const pages: { num: number; done: boolean; unlocked: boolean; text: string }[] = [
    { num: 1, done: true, unlocked: true, text: t.viridian_clue_0 },
    { num: 2, done: quest.stage >= 2, unlocked: quest.stage >= 1, text: t.viridian_clue_1 },
    { num: 3, done: quest.stage >= 3, unlocked: quest.stage >= 2, text: t.viridian_clue_2 },
    { num: 4, done: quest.stage >= 4, unlocked: quest.stage >= 3, text: t.viridian_clue_3 },
    { num: 5, done: quest.stage >= 5, unlocked: quest.stage >= 4, text: t.viridian_clue_4 },
    { num: 6, done: quest.stage >= 6, unlocked: quest.stage >= 5, text: t.viridian_clue_5 },
    { num: 7, done: quest.stage >= 7, unlocked: quest.stage >= 6, text: t.viridian_clue_6 },
    { num: 8, done: quest.stage >= 8, unlocked: quest.stage >= 7, text: t.viridian_clue_7 },
    { num: 9, done: quest.stage >= 9, unlocked: quest.stage >= 8, text: t.viridian_clue_8 },
  ];

  return (
    <section className="card mt-4 overflow-hidden border-[#306230]/50 p-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-paper-2/50"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0f380f] shadow-sm">
          <PixelLeafSvg size={18} bright />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-ink">{t.viridian_notebook_title}</span>
          <span className="tnum block text-xs text-ink-3">
            {done ? t.viridian_notebook_done : t.viridian_notebook_progress(stepNum, QUEST_TOTAL_PAGES)}
          </span>
        </span>
        <span className="tnum rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-bold text-ink-2">
          {done ? `${QUEST_TOTAL_PAGES}/${QUEST_TOTAL_PAGES} ★` : `${quest.stage}/${QUEST_TOTAL_PAGES}`}
        </span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="space-y-3 border-t border-line px-3.5 py-3">
          {!done && !inGb && (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
              📟 {t.viridian_gameboy_reminder}
            </p>
          )}
          {needsSounds && (
            <p className="rounded-xl border border-sky/35 bg-sky/10 px-3 py-2 text-xs font-semibold text-ink">
              🔇 {t.viridian_sounds_reminder}
            </p>
          )}

          <ol className="space-y-2">
            {pages.filter((p) => p.unlocked).map((p) => (
              <li
                key={p.num}
                className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                  p.done
                    ? 'border-go/30 bg-go-soft/50 text-ink-2'
                    : 'border-line bg-paper-2/60 font-medium text-ink'
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2 font-bold">
                  <span>{t.viridian_page_label(p.num)}</span>
                  <span aria-hidden="true">{p.done ? '✓' : '…'}</span>
                </div>
                <p className={p.done ? 'line-through opacity-75' : ''}>{p.text}</p>
                {p.num === 2 && quest.stage === 1 && sub.cryStep > 0 && (
                  <p className="tnum mt-1.5 text-[11px] font-bold text-ink-3">♪ {sub.cryStep}/3</p>
                )}
                {p.num === 7 && quest.stage === VIRIDIAN_LEAF_STAGE && (
                  <p className="tnum mt-1.5 text-[11px] font-bold text-ink-3">🍃 {quest.leaves.length}/{LEAF_SPOTS.length}</p>
                )}
                {p.num === 8 && quest.stage === 7 && sub.nightCalls > 0 && (
                  <p className="tnum mt-1.5 text-[11px] font-bold text-ink-3">🌙 {sub.nightCalls}/3</p>
                )}
              </li>
            ))}
          </ol>

          {quest.stage >= VIRIDIAN_MAZE_STAGE && (
            <div className="pt-1">
              <Button
                tone="primary"
                className="w-full"
                disabled={!canMaze}
                onClick={openViridianMaze}
              >
                🌲 {done ? t.viridian_replay_maze_btn : t.viridian_enter_maze_btn}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
