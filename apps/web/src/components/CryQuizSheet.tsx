/**
 * Secret Pokémon Cry Quiz Arena ("Quiz des cris" — dedicated to Vipezarre).
 * Two sudden-death Survival modes (QCM 4 choices & Expert free-typing), escalating to Mega & Gigantamax
 * cries at streak 10+, with persistent All-players & Friends best-score leaderboards per mode.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useMe } from '../lib/auth.js';
import { playPokemonCry, stopPokemonCry } from '../lib/cry.js';
import {
  buildCryPool,
  CRY_QUIZ_SPECIAL_STREAK,
  isExpertMatch,
  pickCryQuestion,
  readLocalCryBest,
  saveLocalCryBest,
  searchCryCandidates,
  type CryEntry,
  type CryLeaderboardResponse,
  type CryQuestion,
  type CryQuizMode,
  type CryQuizScope,
  type CryScoreResponse,
} from '../lib/cryQuiz.js';
import { useDataset } from '../lib/dataset.js';
import { stopEggSound } from '../lib/eggAudio.js';
import { useLang, useT } from '../lib/i18n.js';
import { Badge, Button, Chip, Sheet, Spinner } from './ui.js';

type Tab = 'play' | 'board';
type RoundPhase = 'playing' | 'correct' | 'gameover';

export function CryQuizSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const me = useMe();
  const dataset = useDataset();
  const qc = useQueryClient();

  const [tab, setTab] = useState<Tab>('play');
  const [mode, setMode] = useState<CryQuizMode>('qcm');
  const [scope, setScope] = useState<CryQuizScope>('all');

  const pool = useMemo(() => (dataset.data ? buildCryPool(dataset.data, lang) : null), [dataset.data, lang]);

  const [streak, setStreak] = useState(0);
  const [phase, setPhase] = useState<RoundPhase>('playing');
  const [question, setQuestion] = useState<CryQuestion | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [cryPlaying, setCryPlaying] = useState(false);
  const [expertInput, setExpertInput] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [lastResult, setLastResult] = useState<{
    score: number;
    bestScore: number;
    isNewBest: boolean;
    rank: number | null;
  } | null>(null);
  const [localBest, setLocalBest] = useState<Record<CryQuizMode, number>>(() => ({
    qcm: readLocalCryBest('qcm'),
    expert: readLocalCryBest('expert'),
  }));

  const recentRef = useRef<string[]>([]);
  const advanceTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const clearAdvance = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  const leaderboard = useQuery({
    queryKey: ['cry-quiz', 'leaderboard', mode, scope],
    queryFn: () => api<CryLeaderboardResponse>(`/cry-quiz/leaderboard?mode=${mode}&scope=${scope}`),
    enabled: open && !!me.data,
    staleTime: 15_000,
  });

  const submitScore = useMutation({
    mutationFn: (payload: { mode: CryQuizMode; score: number }) =>
      api<CryScoreResponse>('/cry-quiz/score', { body: payload }),
    onSuccess: (res) => {
      const mergedBest = saveLocalCryBest(res.mode, res.bestScore);
      setLocalBest((prev) => ({ ...prev, [res.mode]: mergedBest }));
      setLastResult((prev) =>
        prev
          ? { ...prev, bestScore: res.bestScore, isNewBest: res.isNewBest, rank: res.rank }
          : null,
      );
      void qc.invalidateQueries({ queryKey: ['cry-quiz', 'leaderboard'] });
    },
  });

  const playTargetCry = useCallback((entry: CryEntry) => {
    stopEggSound();
    playPokemonCry({
      dex: entry.dex,
      english: entry.english,
      cryId: entry.cryId,
      onState: setCryPlaying,
    });
  }, []);

  const startRound = useCallback(
    (nextStreak: number, autoPlay: boolean) => {
      if (!pool) return;
      clearAdvance();
      const recentSet = new Set(recentRef.current);
      const q = pickCryQuestion(pool, nextStreak, recentSet);
      recentRef.current = [...recentRef.current.slice(-39), q.answer.id];
      setQuestion(q);
      setPickedId(null);
      setPhase('playing');
      setExpertInput('');
      setHighlightIdx(0);
      if (autoPlay) playTargetCry(q.answer);
    },
    [pool, clearAdvance, playTargetCry],
  );

  const startNewRun = useCallback(
    (autoPlay = true) => {
      recentRef.current = [];
      setStreak(0);
      setLastResult(null);
      startRound(0, autoPlay);
    },
    [startRound],
  );

  // Start a fresh round when opened and dataset is ready; stop audio cleanly when closed.
  useEffect(() => {
    if (!open) {
      clearAdvance();
      stopPokemonCry();
      setCryPlaying(false);
      return;
    }
    if (pool && !question) {
      startNewRun(true);
    }
  }, [open, pool, question, startNewRun, clearAdvance]);

  useEffect(() => () => {
    clearAdvance();
    stopPokemonCry();
  }, [clearAdvance]);

  // Focus input on new round in Expert mode.
  useEffect(() => {
    if (open && tab === 'play' && mode === 'expert' && phase === 'playing') {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open, tab, mode, phase, question?.answer.id]);

  // Keyboard shortcut: press R to replay cry (when not typing in Expert input).
  useEffect(() => {
    if (!open || tab !== 'play' || !question) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        playTargetCry(question.answer);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, tab, question, playTargetCry]);

  const switchMode = (nextMode: CryQuizMode) => {
    if (nextMode === mode) return;
    clearAdvance();
    stopPokemonCry();
    setMode(nextMode);
    if (pool) {
      recentRef.current = [];
      setStreak(0);
      setLastResult(null);
      const q = pickCryQuestion(pool, 0, new Set());
      recentRef.current = [q.answer.id];
      setQuestion(q);
      setPickedId(null);
      setPhase('playing');
      setExpertInput('');
      setHighlightIdx(0);
      if (tab === 'play') playTargetCry(q.answer);
    }
  };

  const serverBest = leaderboard.data?.myBest?.bestScore ?? 0;
  const bestForMode = Math.max(serverBest, localBest[mode]);

  const finishRun = useCallback(
    (finalStreak: number) => {
      setPhase('gameover');
      const prevBest = Math.max(serverBest, readLocalCryBest(mode));
      const nextBest = saveLocalCryBest(mode, finalStreak);
      setLocalBest((prev) => ({ ...prev, [mode]: nextBest }));
      setLastResult({
        score: finalStreak,
        bestScore: nextBest,
        isNewBest: finalStreak > 0 && finalStreak > prevBest,
        rank: null,
      });
      if (me.data) {
        submitScore.mutate({ mode, score: finalStreak });
      }
    },
    [me.data, mode, serverBest, submitScore],
  );

  const handleCorrect = useCallback(
    (entryId: string) => {
      const nextStreak = streak + 1;
      setPickedId(entryId);
      setStreak(nextStreak);
      setPhase('correct');
      clearAdvance();
      advanceTimerRef.current = window.setTimeout(() => {
        startRound(nextStreak, true);
      }, 950);
    },
    [streak, clearAdvance, startRound],
  );

  const handlePickChoice = (choice: CryEntry) => {
    if (!question || phase !== 'playing') return;
    if (choice.id === question.answer.id) {
      handleCorrect(choice.id);
    } else {
      setPickedId(choice.id);
      finishRun(streak);
    }
  };

  const suggestions = useMemo(
    () => (pool && mode === 'expert' ? searchCryCandidates(pool, expertInput, streak >= CRY_QUIZ_SPECIAL_STREAK, 6) : []),
    [pool, mode, expertInput, streak],
  );

  const handleExpertSubmit = (selected?: CryEntry) => {
    if (!question || phase !== 'playing') return;
    if (selected) {
      handlePickChoice(selected);
      return;
    }
    if (!expertInput.trim()) return;
    if (isExpertMatch(question.answer, expertInput)) {
      handleCorrect(question.answer.id);
      return;
    }
    const candidate = suggestions[highlightIdx] ?? suggestions[0];
    if (candidate) {
      handlePickChoice(candidate);
    } else {
      setPickedId('_wrong');
      finishRun(streak);
    }
  };

  const handleGiveUp = () => {
    if (!question || phase !== 'playing') return;
    setPickedId('_skip');
    finishRun(streak);
  };

  const megaActive = streak >= CRY_QUIZ_SPECIAL_STREAK;

  return (
    <Sheet open={open} onClose={onClose} title={`🎧 ${t.cry_quiz_title}`}>
      <div className="space-y-3.5">
        {/* Subtle dedication + view tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-ink-3">{t.cry_quiz_dedication}</p>
          <div className="inline-flex rounded-full border border-line bg-paper-2/70 p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTab('play')}
              className={`rounded-full px-3 py-1 transition ${tab === 'play' ? 'bg-go text-white shadow-sm' : 'text-ink-2 hover:text-ink'}`}
            >
              🎮 {t.cry_quiz_tab_play}
            </button>
            <button
              type="button"
              onClick={() => {
                stopPokemonCry();
                setTab('board');
              }}
              className={`rounded-full px-3 py-1 transition ${tab === 'board' ? 'bg-go text-white shadow-sm' : 'text-ink-2 hover:text-ink'}`}
            >
              🏆 {t.cry_quiz_tab_board}
            </button>
          </div>
        </div>

        {/* Mode switcher (shared across Play & Leaderboard so each mode has its own leaderboard!) */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-paper-2/50 p-1">
          {(['qcm', 'expert'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => switchMode(m)}
              className={`min-h-9 rounded-lg px-2.5 text-xs font-bold transition ${
                mode === m ? 'bg-card text-ink shadow-sm ring-1 ring-line' : 'text-ink-3 hover:text-ink'
              }`}
            >
              {m === 'qcm' ? `🎯 ${t.cry_quiz_mode_qcm}` : `🧠 ${t.cry_quiz_mode_expert}`}
            </button>
          ))}
        </div>

        {tab === 'play' ? (
          !pool || !question ? (
            <div className="py-10">
              <Spinner />
            </div>
          ) : (
            <div className="space-y-3">
              {/* Compact live HUD */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-paper-2/40 px-3 py-2 text-xs font-bold">
                <div className="flex items-center gap-2">
                  <span className="tnum inline-flex items-center gap-1 rounded-full bg-go-soft px-2.5 py-0.5 text-go-ink">
                    🔥 {t.cry_quiz_streak} : <span className="text-sm font-black">{streak}</span>
                  </span>
                  <span className="tnum text-ink-2">
                    🏆 {t.cry_quiz_best} : <strong className="text-ink">{Math.max(bestForMode, streak)}</strong>
                  </span>
                </div>
                {megaActive && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-extrabold text-amber-600 dark:text-amber-300">
                    ⚡ {t.cry_quiz_mega_active}
                  </span>
                )}
              </div>

              {/* Audio Arena Stage */}
              <div
                className={`relative overflow-hidden rounded-2xl border p-4 text-center transition-colors ${
                  phase === 'correct'
                    ? 'border-go/60 bg-go-soft/30'
                    : phase === 'gameover'
                      ? 'border-berry/50 bg-berry/10'
                      : 'border-line bg-gradient-to-b from-slate-900/95 via-slate-900/85 to-slate-950/95 text-white'
                }`}
              >
                {phase === 'playing' ? (
                  <div className="flex flex-col items-center gap-3 py-1">
                    {mode === 'expert' && question.answer.isSpecial && (
                      <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-200 ring-1 ring-amber-300/40">
                        ⚡ {t.cry_quiz_special_hint}
                      </span>
                    )}

                    {/* Big tactile sound button + dancing equalizer bars */}
                    <button
                      type="button"
                      onClick={() => playTargetCry(question.answer)}
                      className="group relative flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-[0_0_32px_rgba(56,189,248,0.45)] transition hover:brightness-110 active:scale-95"
                      aria-label={t.cry_quiz_replay}
                    >
                      {cryPlaying && (
                        <span className="pointer-events-none absolute -inset-2 animate-ping rounded-full border-2 border-sky-300/60" />
                      )}
                      {cryPlaying ? (
                        <span className="flex h-10 items-end gap-1" aria-hidden="true">
                          {[0, 0.12, 0.24, 0.1, 0.2].map((d, i) => (
                            <span
                              key={i}
                              className="cry-eq-bar w-1.5 rounded-full bg-white"
                              style={{ height: `${22 + (i % 3) * 8}px`, animationDelay: `${d}s` }}
                            />
                          ))}
                        </span>
                      ) : (
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M11 5 6 9H2v6h4l5 4V5Z" />
                          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                          <path d="M19 5a10 10 0 0 1 0 14" />
                        </svg>
                      )}
                    </button>

                    <div className="space-y-0.5">
                      <p className="text-sm font-extrabold tracking-tight text-white">
                        {cryPlaying ? t.cry_quiz_playing : t.cry_quiz_who}
                      </p>
                      <button
                        type="button"
                        onClick={() => playTargetCry(question.answer)}
                        className="text-xs font-semibold text-sky-300 hover:underline"
                      >
                        🔊 {t.cry_quiz_replay}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Reveal stage (Correct or Game Over) */
                  <div className="flex flex-col items-center gap-2 py-1">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                        phase === 'correct' ? 'bg-go text-white' : 'bg-berry text-on-berry'
                      }`}
                    >
                      {phase === 'correct' ? `✓ ${t.cry_quiz_correct}` : `✕ ${t.cry_quiz_wrong}`}
                    </span>
                    {question.answer.image && (
                      <img
                        src={question.answer.image}
                        alt={question.answer.label}
                        width={112}
                        height={112}
                        className="pop h-28 w-28 object-contain drop-shadow-md"
                      />
                    )}
                    <div className="text-center">
                      <p className="text-lg font-black leading-tight">{question.answer.label}</p>
                      <p className="tnum text-xs font-semibold text-ink-3">#{question.answer.dex}</p>
                    </div>
                    {phase === 'correct' && (
                      <Button tone="primary" className="mt-1 min-h-9 px-4 text-xs" onClick={() => startRound(streak, true)}>
                        {t.cry_quiz_next} →
                      </Button>
                    )}
                    {phase === 'gameover' && (
                      <button
                        type="button"
                        onClick={() => playTargetCry(question.answer)}
                        className="text-xs font-semibold text-sky hover:underline"
                      >
                        🔊 {t.cry_quiz_replay}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Answer controls */}
              {phase !== 'gameover' && mode === 'qcm' && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {question.choices.map((c) => {
                    const isAnswer = c.id === question.answer.id;
                    const isPicked = pickedId === c.id;
                    let toneCls = 'border-line bg-card text-ink hover:border-sky/60 hover:bg-paper-2/60';
                    if (phase === 'correct') {
                      if (isAnswer) toneCls = 'border-go bg-go-soft text-go-ink ring-2 ring-go';
                      else toneCls = 'border-line bg-paper-2/40 text-ink-3 opacity-60';
                    }
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={phase !== 'playing'}
                        onClick={() => handlePickChoice(c)}
                        className={`flex min-h-13 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm font-bold transition active:scale-[0.98] ${toneCls}`}
                      >
                        <span className="min-w-0 flex-1 truncate">{c.label}</span>
                        <span className="tnum shrink-0 text-[11px] font-semibold opacity-60">#{c.dex}</span>
                        {isPicked && phase === 'correct' && <span aria-hidden="true">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              {phase === 'playing' && mode === 'expert' && (
                <div className="space-y-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleExpertSubmit();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      ref={inputRef}
                      type="text"
                      value={expertInput}
                      onChange={(e) => {
                        setExpertInput(e.target.value);
                        setHighlightIdx(0);
                      }}
                      onKeyDown={(e) => {
                        if (!suggestions.length) return;
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setHighlightIdx((i) => (i + 1) % suggestions.length);
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setHighlightIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
                        }
                      }}
                      placeholder={t.cry_quiz_input_ph}
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className="min-h-11 min-w-0 flex-1 rounded-xl border border-field bg-card px-3 text-[16px] font-semibold placeholder:text-ink-3 focus:border-sky"
                    />
                    <Button tone="primary" type="submit" className="min-h-11 shrink-0 px-4 text-sm" disabled={!expertInput.trim()}>
                      {t.cry_quiz_submit}
                    </Button>
                  </form>

                  {suggestions.length > 0 && (
                    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card shadow-sm">
                      {suggestions.map((s, si) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => handleExpertSubmit(s)}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-semibold transition ${
                              si === highlightIdx ? 'bg-go-soft/70 text-go-ink' : 'hover:bg-paper-2/60'
                            }`}
                          >
                            <span className="min-w-0 flex-1 truncate">{s.label}</span>
                            <span className="tnum shrink-0 text-xs text-ink-3">#{s.dex}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="text-right">
                    <button type="button" onClick={handleGiveUp} className="text-xs font-semibold text-ink-3 hover:text-berry hover:underline">
                      {t.cry_quiz_give_up}
                    </button>
                  </div>
                </div>
              )}

              {/* Game Over Summary Card */}
              {phase === 'gameover' && lastResult && (
                <div className="rounded-2xl border border-line bg-paper-2/60 p-3.5 text-center">
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-3">{t.cry_quiz_gameover}</p>
                  <div className="mt-1 flex items-center justify-center gap-2">
                    <span className="tnum text-3xl font-black text-ink">{lastResult.score}</span>
                    {lastResult.isNewBest && (
                      <Badge tone="shiny">👑 {t.cry_quiz_new_best}</Badge>
                    )}
                  </div>
                  {lastResult.rank && (
                    <p className="tnum mt-1 text-xs font-bold text-go-ink">{t.cry_quiz_rank(lastResult.rank)}</p>
                  )}
                  {!me.data && (
                    <p className="mt-1.5 text-xs text-ink-3">{t.cry_quiz_guest_note}</p>
                  )}
                  <div className="mt-3 flex gap-2">
                    <Button tone="primary" className="min-h-10 flex-1 text-sm" onClick={() => startNewRun(true)}>
                      ↻ {t.cry_quiz_play_again}
                    </Button>
                    <Button
                      tone="quiet"
                      className="min-h-10 flex-1 text-sm"
                      onClick={() => {
                        stopPokemonCry();
                        setTab('board');
                      }}
                    >
                      🏆 {t.cry_quiz_see_board}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )
        ) : (
          /* Leaderboard View */
          <div className="space-y-3">
            {!me.data ? (
              <div className="rounded-2xl border border-line bg-paper-2/50 p-5 text-center text-sm text-ink-2">
                <p>{t.cry_quiz_guest_note}</p>
                {localBest[mode] > 0 && (
                  <p className="tnum mt-2 font-bold text-ink">
                    🏆 {t.cry_quiz_best} : {localBest[mode]}
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip active={scope === 'all'} onClick={() => setScope('all')} className="min-h-8 px-3 text-xs">
                    🌍 {t.cry_quiz_scope_all}
                  </Chip>
                  <Chip active={scope === 'friends'} onClick={() => setScope('friends')} className="min-h-8 px-3 text-xs">
                    👥 {t.cry_quiz_scope_friends}
                  </Chip>
                </div>

                {leaderboard.isPending ? (
                  <div className="py-8">
                    <Spinner />
                  </div>
                ) : !leaderboard.data?.entries.length ? (
                  <p className="rounded-2xl border border-dashed border-line p-5 text-center text-sm text-ink-3">
                    {scope === 'friends' ? t.cry_quiz_board_friends_empty : t.cry_quiz_board_empty}
                  </p>
                ) : (
                  <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
                    {leaderboard.data.entries.map((row) => {
                      const medal = row.rank === 1 ? '👑' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`;
                      return (
                        <li
                          key={row.userId}
                          className={`flex items-center gap-3 px-3.5 py-2.5 ${
                            row.isMe ? 'bg-go-soft/55' : row.rank === 1 ? 'bg-amber-400/10' : ''
                          }`}
                        >
                          <span className="tnum w-8 shrink-0 text-center text-sm font-black">
                            {medal}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-bold">{row.username}</span>
                              {row.isMe && <Badge tone="grass">{t.cry_quiz_you_tag}</Badge>}
                              {!row.isMe && row.isFriend && <Badge tone="muted">{t.cry_quiz_friend_tag}</Badge>}
                            </div>
                            <p className="tnum text-[11px] text-ink-3">
                              {t.cry_quiz_games(row.gamesPlayed)} ·{' '}
                              {new Date(row.achievedAt).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
                                day: 'numeric',
                                month: 'short',
                              })}
                            </p>
                          </div>
                          <span className="tnum shrink-0 rounded-full bg-paper-2 px-3 py-1 text-base font-black text-ink">
                            {row.bestScore}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {leaderboard.data?.myBest && !leaderboard.data.entries.some((e) => e.isMe) && (
                  <div className="flex items-center justify-between rounded-xl border border-go/40 bg-go-soft/40 px-3.5 py-2 text-xs font-bold">
                    <span className="tnum text-go-ink">
                      #{leaderboard.data.myBest.rank} · {me.data.username}
                    </span>
                    <span className="tnum text-sm font-black text-ink">{leaderboard.data.myBest.bestScore}</span>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
