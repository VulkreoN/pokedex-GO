import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { TeamBattleFrame } from '@mydexpogo/shared';
import { useLang, useT } from '../lib/i18n.js';
import { formChangeText } from '../lib/pvpForms.js';
import { TYPE_COLORS } from './TypeBadge.js';

interface Props {
  frames: TeamBattleFrame[];
  frameIdx: number;
  onSeek: (idx: number) => void;
  names: [string, string];
  moveLabel: (side: 0 | 1, slot: number, id: string) => string;
}

const PX_PER_TURN = 11;
const PAD_LEFT = 12;

/**
 * Interactive PvPoke-style dual-rail timeline synced with `<BattleArena>`:
 * fast-move bars sized by turn duration, colored charged-move diamonds (with shield/CMP rings),
 * buffs, switches, form changes & KO markers. Click or drag to scrub.
 */
export function BattleTimeline({ frames, frameIdx, onSeek, names, moveLabel }: Props) {
  const t = useT();
  const { lang } = useLang();
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const count = frames.length;
  const maxTurn = frames[count - 1]?.turn ?? 1;
  const width = Math.max(320, PAD_LEFT * 2 + (maxTurn + 2) * PX_PER_TURN);
  const activeFrame = frames[Math.max(0, Math.min(count - 1, frameIdx))];
  const playheadX = PAD_LEFT + (activeFrame?.turn ?? 0) * PX_PER_TURN;

  // Keep playhead comfortably in view inside its own horizontal scroller (never moves the page).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || draggingRef.current) return;
    const left = el.scrollLeft;
    const view = el.clientWidth;
    if (playheadX < left + 24) el.scrollLeft = Math.max(0, playheadX - 48);
    else if (playheadX > left + view - 32) el.scrollLeft = playheadX - view + 72;
  }, [playheadX]);

  const seekFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || count <= 1) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left - PAD_LEFT;
    const targetTurn = Math.max(0, Math.min(maxTurn, Math.round(x / PX_PER_TURN)));
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < count; i++) {
      const d = Math.abs(frames[i]!.turn - targetTurn);
      if (d < bestDist) {
        best = i;
        bestDist = d;
      }
    }
    onSeek(best);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    seekFromClientX(e.clientX);
  };
  const onPointerUp = () => {
    draggingRef.current = false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (count <= 1) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onSeek(Math.min(count - 1, frameIdx + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onSeek(Math.max(0, frameIdx - step));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      onSeek(Math.min(count - 1, frameIdx + 10));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      onSeek(Math.max(0, frameIdx - 10));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(count - 1);
    }
  };

  // Summary line for the currently selected turn.
  const activeSummary = (() => {
    if (!activeFrame || activeFrame.actions.length === 0) return t.battle_timeline_start;
    return activeFrame.actions
      .filter((a) => a.kind !== 'fast_start')
      .map((a) => {
        const who = names[a.side];
        const slot = activeFrame.active[a.side];
        if (a.kind === 'charged') {
          const mv = moveLabel(a.side, slot, a.move);
          const detail = a.absorbed
            ? (lang === 'fr' ? 'Déguisement' : 'Disguise')
            : a.shielded
              ? t.battle_shielded
              : `${a.damage} ${t.battle_damage}`;
          const extra = [
            a.cmp ? 'CMP' : '',
            a.freeTurns ? `+${a.freeTurns}t` : '',
            a.buffs?.length ? '↑↓' : '',
          ].filter(Boolean).join(' · ');
          return `${who} · ${mv} (${detail}${extra ? ` · ${extra}` : ''})`;
        }
        if (a.kind === 'fast') {
          return `${who} · ${moveLabel(a.side, slot, a.move)} (−${a.damage}${a.sneak ? ' sneak' : ''})`;
        }
        if (a.kind === 'switch') return `${who} · ${lang === 'fr' ? 'Relève' : 'Switch'}`;
        if (a.kind === 'form') return `${who} · ${formChangeText(a.from, a.to, lang, a.damage)}`;
        if (a.kind === 'fainted') return t.battle_fainted(who);
        return '';
      })
      .filter(Boolean)
      .join('  |  ');
  })();

  const ticks: number[] = [];
  for (let trn = 0; trn <= maxTurn; trn += 10) ticks.push(trn);

  return (
    <div className="mt-2.5 rounded-xl border border-line bg-paper-2/45 p-2">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-ink-2">{t.battle_scrub_hint}</span>
        <span className="flex items-center gap-2 text-[10px] text-ink-3">
          <span className="font-bold text-go-ink">▲ {names[0]}</span>
          <span className="font-bold text-berry">▼ {names[1]}</span>
          <span className="tnum shrink-0 text-[11px] font-bold text-ink">
            {(activeFrame ? activeFrame.turn / 2 : 0).toLocaleString(lang, { minimumFractionDigits: 1 })} s
          </span>
        </span>
      </div>

      <div ref={scrollRef} className="overflow-x-auto rounded-lg bg-card ring-1 ring-line/70 [scrollbar-width:thin]">
        <div
          ref={trackRef}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="relative h-[78px] cursor-ew-resize touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky"
          style={{ width }}
          role="slider"
          aria-label={t.battle_timeline}
          aria-valuemin={0}
          aria-valuemax={Math.max(0, count - 1)}
          aria-valuenow={frameIdx}
          aria-valuetext={`${(activeFrame ? activeFrame.turn / 2 : 0).toLocaleString(lang, { minimumFractionDigits: 1 })} s`}
        >
          {/* Second ticks */}
          {ticks.map((trn) => (
            <div
              key={trn}
              className="pointer-events-none absolute bottom-0 top-0 border-l border-line/50"
              style={{ left: PAD_LEFT + trn * PX_PER_TURN }}
            >
              <span className="tnum ml-1 text-[9px] text-ink-3">{trn / 2}s</span>
            </div>
          ))}

          {/* Center divider between A (top) and B (bottom) */}
          <div className="pointer-events-none absolute inset-x-0 top-[44px] border-t border-line/70" />

          {/* Markers per frame */}
          {frames.map((fr, fi) => {
            const x = PAD_LEFT + fr.turn * PX_PER_TURN;
            return fr.actions.map((a, ai) => {
              const top = a.side === 0 ? 22 : 53;
              if (a.kind === 'fast') {
                const w = Math.max(4, a.turns * PX_PER_TURN - 2);
                const left = Math.max(PAD_LEFT, x - w);
                return (
                  <span
                    key={`${fi}-${ai}`}
                    className="pointer-events-none absolute h-[5px] rounded-full opacity-75"
                    style={{
                      left,
                      top: top + 4,
                      width: w,
                      background: TYPE_COLORS[a.moveType] ?? '#64748b',
                      boxShadow: a.sneak ? '0 0 0 1px #f59e0b' : undefined,
                    }}
                  />
                );
              }
              if (a.kind === 'charged') {
                const bg = TYPE_COLORS[a.moveType] ?? '#3b82f6';
                return (
                  <span
                    key={`${fi}-${ai}`}
                    className="pointer-events-none absolute z-10 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-[4px] rotate-45 shadow-xs"
                    style={{
                      left: x,
                      top: top - 1,
                      background: bg,
                      boxShadow: a.shielded
                        ? '0 0 0 2px #f472b6, 0 0 0 3px #ffffff'
                        : a.cmp
                          ? '0 0 0 2px #facc15'
                          : '0 0 0 1.5px #ffffff',
                    }}
                  >
                    {a.buffs?.length ? <span className="-rotate-45 text-[8px] font-black text-white">★</span> : null}
                  </span>
                );
              }
              if (a.kind === 'switch') {
                return (
                  <span
                    key={`${fi}-${ai}`}
                    className="pointer-events-none absolute z-10 flex h-3.5 w-3.5 -translate-x-1/2 items-center justify-center rounded-full bg-sky text-[8px] font-black text-white"
                    style={{ left: x, top }}
                  >
                    ⇄
                  </span>
                );
              }
              if (a.kind === 'form') {
                return (
                  <span
                    key={`${fi}-${ai}`}
                    className="pointer-events-none absolute z-10 flex h-3.5 w-3.5 -translate-x-1/2 items-center justify-center rounded-full bg-amber-400 text-[8px] font-black text-white ring-1 ring-white"
                    style={{ left: x, top: a.side === 0 ? top - 14 : top + 10 }}
                  >
                    ✦
                  </span>
                );
              }
              if (a.kind === 'fainted') {
                return (
                  <span
                    key={`${fi}-${ai}`}
                    className="pointer-events-none absolute z-10 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full bg-berry text-[9px] font-black text-white"
                    style={{ left: x, top: top - 1 }}
                  >
                    ✕
                  </span>
                );
              }
              return null;
            });
          })}

          {/* Active playhead needle */}
          <div
            className="pointer-events-none absolute bottom-0 top-0 z-20 w-[2px] -translate-x-1/2 bg-ink"
            style={{ left: playheadX }}
          >
            <span className="absolute -left-[4px] top-0 h-2.5 w-2.5 rounded-full bg-ink" />
          </div>
        </div>
      </div>

      {/* Live readout & compact legend */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="min-w-0 flex-1 truncate font-medium text-ink">{activeSummary || '—'}</span>
        <span className="flex shrink-0 items-center gap-2 text-[10px] text-ink-3">
          <span>◆ {t.battle_charged_short}</span>
          <span className="text-pink-500">◈ {t.battle_shielded}</span>
          <span className="text-amber-500">◆ CMP</span>
          <span className="text-amber-500">✦ {t.battle_form_short}</span>
        </span>
      </div>
    </div>
  );
}
