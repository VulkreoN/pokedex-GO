/**
 * Revamped Vivillon (Prismillon, #666) regional postcard hub, interactive Leaflet Atlas host,
 * exact 3 / 9 / 15 Scatterbug postcard-pin tracker, and Pokédex `#666` / `#664–665` explorer.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  DEFAULT_VIVILLON_PIN,
  VIVILLON_EVENT_KEYS,
  VIVILLON_META,
  VIVILLON_PATTERNS,
  VIVILLON_PIN_TIERS,
  claimVivillonPin,
  isVivillonPattern,
  parseVivillonPins,
  stepVivillonPin,
  vivillonFranceNote,
  vivillonName,
  vivillonPatternFromKey,
  vivillonRegion,
  type UserPostcard,
  type VivillonPattern,
  type VivillonPinProgress,
  type VivillonPinTier,
  type VivillonPinsMap,
} from '@mydexpogo/shared';
import { useMe } from '../lib/auth.js';
import { normalize, useDataset, type DatasetIndex } from '../lib/dataset.js';
import { errorMessage, fmtCode } from '../lib/errors.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import {
  useDiscoverPostcards,
  useFriends,
  useMembership,
  useMyPostcards,
  useRespondFriendRequest,
  useSavePostcards,
  useSaveVivillonPins,
  useSendFriendRequest,
  useVivillonPins,
} from '../lib/lists.js';
import type { VariantGroup } from './AddToList.js';
import { Sparkle, Sprite } from './Sprite.js';
import { useToast } from './toast.js';
import { Badge, Button, Chip, CopyButton, Empty, Progress, Sheet, Spinner } from './ui.js';

const LazyVivillonMap = lazy(() => import('./VivillonMap.js'));

const PINS_STORAGE_KEY = 'mydexpogo:vivillon-pins:v1';

function readLocalPins(): VivillonPinsMap {
  try {
    const raw = localStorage.getItem(PINS_STORAGE_KEY);
    return raw ? parseVivillonPins(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

function writeLocalPins(pins: VivillonPinsMap) {
  try {
    localStorage.setItem(PINS_STORAGE_KEY, JSON.stringify(pins));
  } catch {
    // Ignore private-browsing / quota errors.
  }
}

/** Syncs the 3 / 9 / 15 Scatterbug pin tracker with `/friends/postcards/pins` when signed in, and localStorage otherwise. */
function useSyncedVivillonPins() {
  const me = useMe();
  const signedIn = !!me.data;
  const serverPins = useVivillonPins(signedIn);
  const savePins = useSaveVivillonPins();
  const [localPins, setLocalPins] = useState<VivillonPinsMap>(() => readLocalPins());
  const pendingRef = useRef<VivillonPinsMap | null>(null);
  const timerRef = useRef<number | null>(null);
  const saveRef = useRef(savePins.mutate);
  saveRef.current = savePins.mutate;

  useEffect(() => {
    if (signedIn && serverPins.data) {
      setLocalPins(serverPins.data);
      writeLocalPins(serverPins.data);
    }
  }, [signedIn, serverPins.data]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        if (signedIn && pendingRef.current) saveRef.current(pendingRef.current);
      }
    };
  }, [signedIn]);

  const updatePattern = useCallback(
    (pattern: VivillonPattern, updater: (cur: VivillonPinProgress) => VivillonPinProgress) => {
      setLocalPins((prev) => {
        const cur = prev[pattern] ?? DEFAULT_VIVILLON_PIN;
        const nextVal = updater(cur);
        const next: VivillonPinsMap = { ...prev };
        if (nextVal.count === 0 && nextVal.tier === 3 && nextVal.encounters === 0) {
          delete next[pattern];
        } else {
          next[pattern] = nextVal;
        }
        writeLocalPins(next);
        if (signedIn) {
          pendingRef.current = next;
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            const payload = pendingRef.current;
            pendingRef.current = null;
            if (payload) saveRef.current(payload);
          }, 350);
        }
        return next;
      });
    },
    [signedIn],
  );

  return { pins: localPins, updatePattern };
}

/** Summarizes the signed-in trainer's Vivillon collection coverage across all collections. */
function useVivillonCollectionStats() {
  const me = useMe();
  const membership = useMembership(!!me.data);
  return useMemo(() => {
    const caught = new Set<VivillonPattern>();
    const shinyCaught = new Set<VivillonPattern>();
    const wanted = new Set<VivillonPattern>();
    let hasAnyEntry = false;
    for (const e of membership.data ?? []) {
      const p = vivillonPatternFromKey(e.variantKey);
      if (!p) continue;
      hasAnyEntry = true;
      if (e.done) {
        caught.add(p);
        if (e.shiny) shinyCaught.add(p);
      } else {
        wanted.add(p);
      }
    }
    // Exact in-game Collector medal tiers: 1 Bronze / 9 Silver / 15 Gold / 18 Platinum (+ 18 shiny Legend).
    const n = caught.size;
    const medalTier = n >= 18 ? (shinyCaught.size >= 18 ? 5 : 4) : n >= 15 ? 3 : n >= 9 ? 2 : n >= 1 ? 1 : 0;
    return { caught, shinyCaught, wanted, hasAnyEntry, medalTier };
  }, [membership.data]);
}

function MapSkeleton({ compact = false }: { compact?: boolean }) {
  const t = useT();
  return (
    <div
      className={`card flex w-full flex-col items-center justify-center gap-2 border border-line bg-paper-2/50 text-xs font-semibold text-ink-3 ${
        compact ? 'h-[390px]' : 'h-[440px]'
      }`}
    >
      <Spinner />
      <span>{t.vivillon_map_loading}</span>
    </div>
  );
}

export function VivillonSprite({
  idx,
  pattern,
  size = 32,
  shiny = false,
}: {
  idx?: DatasetIndex;
  pattern: VivillonPattern;
  size?: number;
  shiny?: boolean;
}) {
  const variant = idx?.variantByKey.get(VIVILLON_META[pattern].variantKey);
  if (!idx || !variant) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-lg bg-paper-2 text-xs font-bold text-ink-3"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        🦋
      </span>
    );
  }
  return <Sprite idx={idx} variant={variant} size={size} shiny={shiny} />;
}

/** Reusable pills displaying a trainer's declared Vivillon gift postcards (highlights wanted patterns in green). */
export function PostcardBadges({
  postcards,
  wantedSet,
  compact = false,
}: {
  postcards: UserPostcard[];
  wantedSet?: ReadonlySet<VivillonPattern>;
  compact?: boolean;
}) {
  const { lang } = useLang();
  const dataset = useDataset();
  const sorted = useMemo(
    () =>
      [...postcards].sort(
        (a, b) =>
          Number(!!wantedSet?.has(b.pattern)) - Number(!!wantedSet?.has(a.pattern)) ||
          vivillonName(a.pattern, lang).localeCompare(vivillonName(b.pattern, lang), lang),
      ),
    [postcards, wantedSet, lang],
  );
  if (!sorted.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {sorted.map((p) => {
        const hit = !!wantedSet?.has(p.pattern);
        const accent = VIVILLON_META[p.pattern].color;
        return (
          <span
            key={p.pattern}
            className={`inline-flex items-center gap-1 rounded-xl border font-semibold ${
              compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
            } ${hit ? 'border-go/60 bg-go-soft/50 text-go-ink' : 'border-line bg-paper/70 text-ink-2'}`}
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
            <VivillonSprite idx={dataset.data} pattern={p.pattern} size={compact ? 18 : 22} />
            <span>{vivillonName(p.pattern, lang)}</span>
            <span className="tnum text-[11px] opacity-80">{p.quantity === null ? '∞' : `×${p.quantity}`}</span>
          </span>
        );
      })}
    </div>
  );
}

/** Full Scatterbug postcard-pin counter control inside the Pattern Inspector (supports 3 / 9 / 15 tier switching). */
function PinTrackerFull({
  pattern,
  progress,
  onChange,
}: {
  pattern: VivillonPattern;
  progress: VivillonPinProgress;
  onChange: (updater: (cur: VivillonPinProgress) => VivillonPinProgress) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const ready = progress.count >= progress.tier;
  const pct = Math.min(100, Math.round((progress.count / progress.tier) * 100));
  const color = VIVILLON_META[pattern].color;

  const setTier = (tier: VivillonPinTier) => {
    onChange((cur) => ({
      tier,
      count: Math.min(cur.count, tier),
      encounters: cur.encounters,
    }));
  };

  const claim = () => {
    onChange((cur) => claimVivillonPin(cur));
    toast(t.vivillon_pin_claimed(vivillonName(pattern, lang)));
  };

  return (
    <div className="rounded-xl border border-line bg-paper/70 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
          <span aria-hidden="true">📌</span>
          <span>{t.vivillon_pins_title}</span>
          {progress.encounters > 0 && (
            <span className="tnum rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-semibold text-ink-2">
              {t.vivillon_pins_encounters(progress.encounters)}
            </span>
          )}
        </div>
        <div className="inline-flex items-center gap-0.5 rounded-lg bg-paper-2 p-0.5" role="group" aria-label={t.vivillon_pins_tier_label}>
          {VIVILLON_PIN_TIERS.map((tier) => (
            <button
              key={tier}
              type="button"
              aria-pressed={progress.tier === tier}
              onClick={() => setTier(tier)}
              className={`tnum rounded-md px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                progress.tier === tier ? 'bg-ink text-paper' : 'text-ink-3 hover:text-ink'
              }`}
            >
              /{tier}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange((cur) => stepVivillonPin(cur, -1))}
          disabled={progress.count <= 0}
          aria-label={`−1 ${vivillonName(pattern, lang)}`}
          className="viv-press flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-sm font-bold text-ink disabled:opacity-35"
        >
          −
        </button>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-baseline justify-between text-xs">
            <span className={`tnum font-bold ${ready ? 'text-go-ink' : 'text-ink'}`}>
              {progress.count} / {progress.tier}
            </span>
            <span className="text-[11px] text-ink-3">
              {ready ? t.vivillon_pin_ready : t.vivillon_pin_left(progress.tier - progress.count)}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-paper-2">
            <div
              className="h-full rounded-full transition-[width,background-color] duration-200 ease-out"
              style={{ width: `${pct}%`, backgroundColor: ready ? 'var(--go)' : color }}
            />
          </div>
        </div>

        {ready ? (
          <button
            type="button"
            onClick={claim}
            className="viv-press h-8 shrink-0 rounded-lg bg-go px-2.5 text-xs font-bold text-white hover:brightness-110"
          >
            {t.vivillon_pin_claim}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onChange((cur) => stepVivillonPin(cur, 1))}
            aria-label={`+1 ${vivillonName(pattern, lang)}`}
            className="viv-press flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-go text-sm font-bold text-white hover:brightness-110"
          >
            +
          </button>
        )}
      </div>
    </div>
  );
}

/** Modal Sheet allowing a trainer to toggle each of the 18 regional Vivillon patterns & set Unlimited vs finite count. */
export function PostcardsEditSheet({
  open,
  onClose,
  initial,
  idx,
}: {
  open: boolean;
  onClose: () => void;
  initial: UserPostcard[];
  idx?: DatasetIndex;
}) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const save = useSavePostcards();
  const [draft, setDraft] = useState<Map<VivillonPattern, number | null>>(() => new Map());
  const [filterQ, setFilterQ] = useState('');

  useEffect(() => {
    if (open) {
      setDraft(new Map(initial.map((p) => [p.pattern, p.quantity])));
      setFilterQ('');
    }
  }, [open, initial]);

  const sortedPatterns = useMemo(() => {
    const q = normalize(filterQ);
    return [...VIVILLON_PATTERNS]
      .filter((p) => {
        if (!q) return true;
        const m = VIVILLON_META[p];
        return normalize(`${m.fr} ${m.en} ${m.regionFr} ${m.regionEn} ${m.franceFr ?? ''}`).includes(q);
      })
      .sort((a, b) => vivillonName(a, lang).localeCompare(vivillonName(b, lang), lang));
  }, [lang, filterQ]);

  const toggle = (pattern: VivillonPattern) => {
    setDraft((prev) => {
      const next = new Map(prev);
      if (next.has(pattern)) next.delete(pattern);
      else next.set(pattern, null);
      return next;
    });
  };

  const setQty = (pattern: VivillonPattern, quantity: number | null) => {
    setDraft((prev) => {
      const next = new Map(prev);
      next.set(pattern, quantity === null ? null : Math.max(1, Math.min(999, quantity)));
      return next;
    });
  };

  const submit = async () => {
    const payload: UserPostcard[] = [...draft.entries()].map(([pattern, quantity]) => ({ pattern, quantity }));
    try {
      await save.mutateAsync(payload);
      toast(t.postcards_saved);
      onClose();
    } catch (err) {
      toast(errorMessage(t, err));
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={`🦋 ${t.postcards_sheet_title}`}>
      {open && (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-ink-2">{t.postcards_sheet_hint}</p>

          <input
            type="search"
            value={filterQ}
            onChange={(e) => setFilterQ(e.target.value)}
            placeholder={t.vivillon_search_pattern}
            aria-label={t.vivillon_search_pattern}
            className="h-10 w-full rounded-xl border border-field bg-paper/70 px-3 text-[16px] text-ink placeholder:text-ink-3 focus:border-go focus:outline-none sm:h-9 sm:text-sm"
          />

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {sortedPatterns.map((pattern) => {
              const selected = draft.has(pattern);
              const qty = draft.get(pattern) ?? null;
              const name = vivillonName(pattern, lang);
              const altName = lang === 'fr' ? VIVILLON_META[pattern].en : VIVILLON_META[pattern].fr;
              const accent = VIVILLON_META[pattern].color;
              return (
                <div
                  key={pattern}
                  className={`rounded-xl border p-2.5 transition-colors ${selected ? 'border-go bg-go-soft/25' : 'border-line bg-card'}`}
                  style={{ borderLeftWidth: 4, borderLeftColor: accent }}
                >
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggle(pattern)}
                    className="flex w-full items-center gap-2 text-left"
                  >
                    <VivillonSprite idx={idx} pattern={pattern} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold leading-tight">
                        {name} <span className="text-[11px] font-normal text-ink-3">({altName})</span>
                      </span>
                      <span className="block truncate text-[11px] text-ink-3">{vivillonRegion(pattern, lang)}</span>
                    </span>
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                        selected ? 'border-go bg-go text-white' : 'border-line bg-paper text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      ✓
                    </span>
                  </button>

                  {selected && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2">
                      <button
                        type="button"
                        aria-pressed={qty === null}
                        onClick={() => setQty(pattern, null)}
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          qty === null ? 'border-go bg-go text-white' : 'border-line bg-card text-ink-2 hover:border-ink-3'
                        }`}
                      >
                        ∞ {t.postcards_unlimited}
                      </button>
                      <button
                        type="button"
                        aria-pressed={qty !== null}
                        onClick={() => setQty(pattern, qty ?? 3)}
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          qty !== null ? 'border-go bg-go text-white' : 'border-line bg-card text-ink-2 hover:border-ink-3'
                        }`}
                      >
                        {t.postcards_limited}
                      </button>
                      {qty !== null && (
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`− ${name}`}
                            onClick={() => setQty(pattern, qty - 1)}
                            disabled={qty <= 1}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-card text-sm font-bold disabled:opacity-40"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={999}
                            aria-label={`${t.postcards_limited} ${name}`}
                            value={qty}
                            onChange={(e) => {
                              const n = parseInt(e.target.value, 10);
                              if (!Number.isNaN(n)) setQty(pattern, n);
                            }}
                            className="tnum h-7 w-12 rounded-lg border border-field bg-card px-1 text-center text-xs font-bold"
                          />
                          <button
                            type="button"
                            aria-label={`+ ${name}`}
                            onClick={() => setQty(pattern, qty + 1)}
                            disabled={qty >= 999}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-card text-sm font-bold disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="sticky bottom-0 -mx-4 border-t border-line bg-card/95 px-4 pb-1 pt-3 backdrop-blur">
            <Button tone="primary" className="w-full" disabled={save.isPending} onClick={submit}>
              {t.save} ({draft.size})
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

type GridFilter = 'all' | 'missing' | 'caught' | 'available' | 'ready';
type GridSort = 'alpha' | 'missing' | 'supply';

/**
 * Complete revamped Vivillon Hub mounted in `Game -> Tools -> Vivillon` (`/game?tab=tools&tool=vivillon`).
 * Unifies: collection/medal progress bar, my postcards strip with instant `−1` travel decrement,
 * interactive Leaflet Atlas, bidirectional 18-pattern stamp grid with inline 3/9/15 Scatterbug pin tracker,
 * and unified Friends + Discover trainers list (atlas & pin tracker also work when signed out).
 */
export function VivillonHub({ initialPattern }: { initialPattern?: string | null }) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const me = useMe();
  const signedIn = !!me.data;
  const dataset = useDataset();
  const idx = dataset.data;

  const mine = useMyPostcards(signedIn);
  const savePostcards = useSavePostcards();
  const friends = useFriends(signedIn);
  const stats = useVivillonCollectionStats();
  const { pins, updatePattern } = useSyncedVivillonPins();

  const [editing, setEditing] = useState(false);
  const [selectedPattern, setSelectedPattern] = useState<VivillonPattern | null>(() => {
    const up = (initialPattern ?? '').toUpperCase();
    return isVivillonPattern(up) ? up : null;
  });
  const [focusTick, setFocusTick] = useState(0);
  const [gridFilter, setGridFilter] = useState<GridFilter>('all');
  const [gridSort, setGridSort] = useState<GridSort>('alpha');
  const [trainerMode, setTrainerMode] = useState<'auto' | 'all' | 'pattern'>(() => {
    const up = (initialPattern ?? '').toUpperCase();
    return isVivillonPattern(up) ? 'pattern' : 'auto';
  });
  const [trainerQuery, setTrainerQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const trainersRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const up = (initialPattern ?? '').toUpperCase();
    if (isVivillonPattern(up)) {
      setSelectedPattern(up);
      setTrainerMode('pattern');
      setFocusTick((n) => n + 1);
    }
  }, [initialPattern]);

  const selectPattern = useCallback((p: VivillonPattern | null, fly = false) => {
    setSelectedPattern(p);
    setTrainerMode(p ? 'pattern' : 'auto');
    if (p && fly) setFocusTick((n) => n + 1);
  }, []);

  const queryOpts = useMemo(() => {
    if (trainerMode === 'pattern' && selectedPattern) return { patterns: [selectedPattern] };
    if (trainerMode === 'all') return { all: true };
    return {};
  }, [trainerMode, selectedPattern]);

  const discover = useDiscoverPostcards(queryOpts, signedIn);
  const sendRequest = useSendFriendRequest();
  const respondRequest = useRespondFriendRequest();

  const myList = mine.data ?? [];
  const sortedMine = useMemo(
    () => [...myList].sort((a, b) => vivillonName(a.pattern, lang).localeCompare(vivillonName(b.pattern, lang), lang)),
    [myList, lang],
  );
  const myPatternMap = useMemo(() => new Map(myList.map((p) => [p.pattern, p.quantity])), [myList]);
  const myPatternSet = useMemo(() => new Set(myList.map((p) => p.pattern)), [myList]);

  const wantedSet = useMemo(() => {
    const s = new Set(stats.wanted);
    for (const p of discover.data?.wantedPatterns ?? []) s.add(p);
    return s;
  }, [stats.wanted, discover.data?.wantedPatterns]);

  // Friend supply counts per pattern from already-loaded friend list.
  const friendCounts = useMemo(() => {
    const map = new Map<VivillonPattern, number>();
    for (const f of friends.data ?? []) {
      for (const p of f.postcards ?? []) {
        map.set(p.pattern, (map.get(p.pattern) ?? 0) + 1);
      }
    }
    return map;
  }, [friends.data]);

  const trainerCounts = discover.data?.patternCounts ?? {};

  const readyCount = useMemo(
    () => VIVILLON_PATTERNS.filter((p) => (pins[p]?.count ?? 0) >= (pins[p]?.tier ?? 3)).length,
    [pins],
  );

  // Instant travel postcard decrement (−1) or 1-tap home declaration (∞).
  const mutateMyPostcards = async (next: UserPostcard[], msg: string) => {
    try {
      await savePostcards.mutateAsync(next);
      toast(msg);
    } catch (err) {
      toast(errorMessage(t, err));
    }
  };

  const decrementTravel = (pattern: VivillonPattern) => {
    const cur = myPatternMap.get(pattern);
    if (cur === undefined || cur === null) return;
    const name = vivillonName(pattern, lang);
    if (cur <= 1) {
      const next = myList.filter((p) => p.pattern !== pattern);
      void mutateMyPostcards(next, t.vivillon_travel_exhausted(name));
    } else {
      const next = myList.map((p) => (p.pattern === pattern ? { ...p, quantity: cur - 1 } : p));
      void mutateMyPostcards(next, t.vivillon_travel_sent(name, cur - 1));
    }
  };

  const declareHome = (pattern: VivillonPattern) => {
    if (myPatternMap.get(pattern) === null) return;
    const next = [...myList.filter((p) => p.pattern !== pattern), { pattern, quantity: null }];
    void mutateMyPostcards(next, t.vivillon_declared_home(vivillonName(pattern, lang)));
  };

  const removeMyPattern = (pattern: VivillonPattern) => {
    const next = myList.filter((p) => p.pattern !== pattern);
    void mutateMyPostcards(next, t.postcards_saved);
  };

  const filteredPatterns = useMemo(() => {
    const list = VIVILLON_PATTERNS.filter((p) => {
      if (gridFilter === 'missing') return wantedSet.has(p) || (!stats.hasAnyEntry && !stats.caught.has(p));
      if (gridFilter === 'caught') return stats.caught.has(p);
      if (gridFilter === 'available') return (friendCounts.get(p) ?? 0) + (trainerCounts[p] ?? 0) > 0;
      if (gridFilter === 'ready') return (pins[p]?.count ?? 0) >= (pins[p]?.tier ?? 3);
      return true;
    });
    return [...list].sort((a, b) => {
      if (gridSort === 'missing') {
        const wa = Number(wantedSet.has(a));
        const wb = Number(wantedSet.has(b));
        if (wb !== wa) return wb - wa;
        const ca = Number(stats.caught.has(a));
        const cb = Number(stats.caught.has(b));
        if (ca !== cb) return ca - cb;
      } else if (gridSort === 'supply') {
        const sa = (friendCounts.get(a) ?? 0) * 2 + (trainerCounts[a] ?? 0);
        const sb = (friendCounts.get(b) ?? 0) * 2 + (trainerCounts[b] ?? 0);
        if (sb !== sa) return sb - sa;
      }
      return vivillonName(a, lang).localeCompare(vivillonName(b, lang), lang);
    });
  }, [gridFilter, gridSort, wantedSet, stats.hasAnyEntry, stats.caught, friendCounts, trainerCounts, pins, lang]);

  // Unified friends matching active trainer filter.
  const activeFilterSet = useMemo(() => {
    if (trainerMode === 'pattern' && selectedPattern) return new Set<VivillonPattern>([selectedPattern]);
    if (trainerMode === 'auto' && wantedSet.size > 0) return wantedSet;
    return null;
  }, [trainerMode, selectedPattern, wantedSet]);

  const normTQ = normalize(trainerQuery);

  const matchingFriends = useMemo(() => {
    const list = (friends.data ?? []).filter((f) => {
      const cards = f.postcards ?? [];
      if (!cards.length) return false;
      if (activeFilterSet && !cards.some((p) => activeFilterSet.has(p.pattern))) return false;
      if (normTQ && !normalize(`${f.username} ${f.friendCode}`).includes(normTQ)) return false;
      return true;
    });
    return list.sort((a, b) => {
      const ha = (a.postcards ?? []).filter((p) => (activeFilterSet ?? wantedSet).has(p.pattern)).length;
      const hb = (b.postcards ?? []).filter((p) => (activeFilterSet ?? wantedSet).has(p.pattern)).length;
      return hb - ha || Number(!!b.lucky) - Number(!!a.lucky) || Number(!!b.favorite) - Number(!!a.favorite) || a.username.localeCompare(b.username);
    });
  }, [friends.data, activeFilterSet, wantedSet, normTQ]);

  const matchingSuggestions = useMemo(() => {
    const raw = discover.data?.suggestions ?? [];
    if (!normTQ) return raw;
    return raw.filter((s) => normalize(`${s.user.username} ${s.user.friendCode}`).includes(normTQ));
  }, [discover.data?.suggestions, normTQ]);

  const addTrainer = async (friendCode: string, userId: string) => {
    setBusyId(userId);
    try {
      const r = await sendRequest.mutateAsync(friendCode);
      toast(r.accepted ? t.now_friends(r.friend!.username) : t.sent_to(r.to!.username));
    } catch (err) {
      toast(errorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  };

  const acceptTrainer = async (requestId: string, username: string, userId: string) => {
    setBusyId(userId);
    try {
      await respondRequest.mutateAsync({ id: requestId, action: 'accept' });
      toast(t.now_friends(username));
    } catch (err) {
      toast(errorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  };

  const medalLabel = t.medals_tiers[stats.medalTier] ?? t.medals_tiers[0];
  const selMeta = selectedPattern ? VIVILLON_META[selectedPattern] : null;
  const selPin = selectedPattern ? (pins[selectedPattern] ?? DEFAULT_VIVILLON_PIN) : DEFAULT_VIVILLON_PIN;
  const selFrance = selectedPattern ? vivillonFranceNote(selectedPattern, lang) : undefined;
  const selMyQty = selectedPattern ? myPatternMap.get(selectedPattern) : undefined;
  const selFriendsN = selectedPattern ? (friendCounts.get(selectedPattern) ?? 0) : 0;
  const selTrainersN = selectedPattern ? (trainerCounts[selectedPattern] ?? 0) : 0;

  return (
    <div className="space-y-4">
      {/* 1. Compact summary & progress header (stacked on phones so text never squishes beside buttons) */}
      <section className="card space-y-3 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold tracking-tight">{t.vivillon_hub_title}</h2>
              {signedIn && (
                <Badge tone={stats.medalTier >= 4 ? 'grass' : stats.medalTier >= 1 ? 'datamined' : 'muted'}>
                  {stats.medalTier === 5 ? '✨ ' : '🏅 '}
                  {medalLabel}
                </Badge>
              )}
              {readyCount > 0 && (
                <button
                  type="button"
                  onClick={() => setGridFilter('ready')}
                  className="viv-press inline-flex items-center gap-1 rounded-full bg-go px-2 py-0.5 text-[11px] font-bold text-white"
                >
                  🐛 {t.vivillon_ready_badge(readyCount)}
                </button>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-ink-2">{t.postcards_intro}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <Link
              to="/dex/666"
              className="viv-press inline-flex min-h-9 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-line bg-paper/75 px-3 text-xs font-semibold text-ink-2 hover:text-ink"
            >
              #666 {t.vivillon_open_dex}
            </Link>
            {signedIn ? (
              <Button tone="primary" className="min-h-9 flex-1 whitespace-nowrap px-3 text-xs sm:flex-none" onClick={() => setEditing(true)}>
                {t.postcards_mine_edit}
              </Button>
            ) : (
              <Link
                to="/login"
                className="viv-press inline-flex min-h-9 flex-1 items-center justify-center whitespace-nowrap rounded-xl bg-go px-3 text-xs font-bold text-white hover:brightness-110 sm:flex-none"
              >
                {t.vivillon_login_cta}
              </Link>
            )}
          </div>
        </div>

        {signedIn ? (
          <>
            {/* Medal progress bar (1 / 9 / 15 / 18) */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                <span className="tnum font-bold text-ink">
                  {t.vivillon_progress_caught(stats.caught.size)}
                  {stats.shinyCaught.size > 0 && (
                    <span className="ml-2 font-semibold text-ink-2">✨ {stats.shinyCaught.size}/18</span>
                  )}
                </span>
                <span className="tnum text-[11px] text-ink-3">
                  {wantedSet.size > 0
                    ? t.postcards_wanted_banner(wantedSet.size)
                    : stats.caught.size === 18
                      ? t.medals_maxed
                      : t.vivillon_medal_thresholds}
                </span>
              </div>
              <Progress done={stats.caught.size} total={18} />
            </div>

            {!stats.hasAnyEntry && (
              <div className="flex flex-col gap-1.5 rounded-xl border border-line/80 bg-paper-2/60 px-3 py-2 text-xs text-ink-2 sm:flex-row sm:items-center sm:justify-between">
                <span>{t.vivillon_no_list_hint}</span>
                <Link to="/lists" className="shrink-0 font-bold text-go-ink underline underline-offset-2">
                  {t.vivillon_no_list_cta}
                </Link>
              </div>
            )}

            {/* My declared postcards inline strip with instant −1 on limited travel cards */}
            <div className="border-t border-line/70 pt-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink-2">{t.postcards_mine_title}</span>
                {sortedMine.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="text-[11px] font-semibold text-sky hover:underline"
                  >
                    {t.edit}
                  </button>
                )}
              </div>
              {mine.isPending ? (
                <Spinner />
              ) : sortedMine.length === 0 ? (
                <p className="text-xs leading-relaxed text-ink-3">{t.vivillon_mine_empty_short}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {sortedMine.map((p) => {
                    const accent = VIVILLON_META[p.pattern].color;
                    const name = vivillonName(p.pattern, lang);
                    return (
                      <span
                        key={p.pattern}
                        className="inline-flex items-center gap-1 rounded-xl border border-line bg-paper/80 py-0.5 pl-2 pr-1 text-xs font-semibold"
                        style={{ borderLeftWidth: 3, borderLeftColor: accent }}
                      >
                        <button
                          type="button"
                          onClick={() => selectPattern(p.pattern, true)}
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          <VivillonSprite idx={idx} pattern={p.pattern} size={22} />
                          <span>{name}</span>
                        </button>
                        {p.quantity === null ? (
                          <span className="tnum rounded-full bg-paper-2 px-1.5 py-0.5 text-[11px] font-bold text-ink-2">∞</span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5">
                            <span className="tnum rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                              ×{p.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={savePostcards.isPending}
                              onClick={() => decrementTravel(p.pattern)}
                              title={t.vivillon_travel_minus_title(name)}
                              aria-label={t.vivillon_travel_minus_title(name)}
                              className="viv-press inline-flex h-5 w-5 items-center justify-center rounded-md border border-line bg-card text-[11px] font-black text-ink hover:border-berry hover:text-berry disabled:opacity-40"
                            >
                              −
                            </button>
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <p className="rounded-xl border border-line/80 bg-paper-2/60 px-3 py-2 text-xs leading-relaxed text-ink-2">
            {t.vivillon_login_hint}
          </p>
        )}
      </section>

      {/* 2. Hero Centerpiece: Interactive Leaflet Vivillon Atlas */}
      <Suspense fallback={<MapSkeleton />}>
        <LazyVivillonMap
          selectedPattern={selectedPattern}
          onSelectPattern={(p) => selectPattern(p, false)}
          wantedSet={wantedSet}
          myPatterns={signedIn ? myPatternSet : undefined}
          onDeclareHome={signedIn ? declareHome : undefined}
          initialView="world"
          focusTick={focusTick}
        />
      </Suspense>

      {/* 3. Selected Pattern Inspector Strip */}
      {selectedPattern && selMeta && (
        <section
          className="card grid grid-cols-1 gap-3 p-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,340px)] lg:items-center"
          style={{ borderLeftWidth: 4, borderLeftColor: selMeta.color }}
        >
          <div className="flex items-start gap-3">
            <div className="relative shrink-0 rounded-2xl border border-line bg-paper/75 p-1.5">
              <VivillonSprite idx={idx} pattern={selectedPattern} size={56} />
              {stats.shinyCaught.has(selectedPattern) && (
                <Sparkle className="absolute -right-1 -top-1 h-4 w-4 text-shiny" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-base font-extrabold leading-tight">{vivillonName(selectedPattern, lang)}</h3>
                <span className="text-xs font-medium text-ink-3">
                  ({lang === 'fr' ? selMeta.en : selMeta.fr})
                </span>
                {stats.caught.has(selectedPattern) ? (
                  <Badge tone="grass">
                    ✓ {stats.shinyCaught.has(selectedPattern) ? `${t.vivillon_status_caught} ✨` : t.vivillon_status_caught}
                  </Badge>
                ) : wantedSet.has(selectedPattern) ? (
                  <Badge tone="datamined">{t.vivillon_status_missing}</Badge>
                ) : null}
              </div>
              <p className="text-xs leading-snug text-ink-2">{vivillonRegion(selectedPattern, lang)}</p>
              {selFrance && (
                <p className="text-[11px] font-medium text-ink">
                  🇫🇷 <span className="text-ink-2">{selFrance}</span>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {signedIn && (
                  <>
                    {selMyQty === undefined ? (
                      <button
                        type="button"
                        disabled={savePostcards.isPending}
                        onClick={() => declareHome(selectedPattern)}
                        className="viv-press rounded-full border border-go/60 bg-go-soft/45 px-2.5 py-1 text-[11px] font-bold text-go-ink hover:border-go"
                      >
                        + {t.vivillon_declare_home_btn}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={savePostcards.isPending}
                        onClick={() => removeMyPattern(selectedPattern)}
                        className="viv-press rounded-full border border-line bg-paper-2 px-2.5 py-1 text-[11px] font-semibold text-ink-2 hover:border-berry hover:text-berry"
                      >
                        ✓ {t.vivillon_in_my_cards(selMyQty)} · ×
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTrainerMode('pattern');
                        trainersRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="viv-press tnum rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-ink-3"
                    >
                      {t.vivillon_supply_btn(selFriendsN, selTrainersN)}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => selectPattern(null)}
                  className="ml-auto rounded-full px-2 py-1 text-[11px] font-semibold text-ink-3 hover:bg-paper-2 hover:text-ink"
                >
                  {t.close}
                </button>
              </div>
            </div>
          </div>

          <PinTrackerFull
            pattern={selectedPattern}
            progress={selPin}
            onChange={(up) => updatePattern(selectedPattern, up)}
          />
        </section>
      )}

      {/* 4. Bidirectional 18-Pattern Stamp Grid */}
      <section className="space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            <Chip active={gridFilter === 'all'} onClick={() => setGridFilter('all')} className="min-h-8 shrink-0 px-2.5 text-xs">
              {t.filter_all} (18)
            </Chip>
            {signedIn && wantedSet.size > 0 && (
              <Chip active={gridFilter === 'missing'} onClick={() => setGridFilter('missing')} className="min-h-8 shrink-0 px-2.5 text-xs">
                {t.vivillon_filter_missing} ({wantedSet.size})
              </Chip>
            )}
            {signedIn && stats.caught.size > 0 && (
              <Chip active={gridFilter === 'caught'} onClick={() => setGridFilter('caught')} className="min-h-8 shrink-0 px-2.5 text-xs">
                {t.vivillon_filter_caught} ({stats.caught.size})
              </Chip>
            )}
            {signedIn && (
              <Chip active={gridFilter === 'available'} onClick={() => setGridFilter('available')} className="min-h-8 shrink-0 px-2.5 text-xs">
                {t.vivillon_filter_available}
              </Chip>
            )}
            {readyCount > 0 && (
              <Chip active={gridFilter === 'ready'} onClick={() => setGridFilter('ready')} className="min-h-8 shrink-0 px-2.5 text-xs">
                🐛 {t.vivillon_filter_ready} ({readyCount})
              </Chip>
            )}
          </div>

          {signedIn && (
            <div className="inline-flex self-start items-center gap-0.5 rounded-xl bg-paper-2 p-0.5 text-[11px] sm:self-auto" role="group" aria-label={t.sort}>
              {(['alpha', 'missing', 'supply'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={gridSort === s}
                  onClick={() => setGridSort(s)}
                  className={`rounded-lg px-2 py-1 font-semibold transition-colors ${
                    gridSort === s ? 'bg-card text-ink shadow-sm' : 'text-ink-3 hover:text-ink'
                  }`}
                >
                  {s === 'alpha' ? 'A–Z' : s === 'missing' ? t.vivillon_sort_missing : t.vivillon_sort_supply}
                </button>
              ))}
            </div>
          )}
        </div>

        {filteredPatterns.length === 0 ? (
          <Empty>{t.nothing_here}</Empty>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {filteredPatterns.map((pattern) => {
              const meta = VIVILLON_META[pattern];
              const name = vivillonName(pattern, lang);
              const alt = lang === 'fr' ? meta.en : meta.fr;
              const isSel = selectedPattern === pattern;
              const isCaught = stats.caught.has(pattern);
              const isShiny = stats.shinyCaught.has(pattern);
              const isWanted = wantedSet.has(pattern);
              const isMine = myPatternSet.has(pattern);
              const fCount = friendCounts.get(pattern) ?? 0;
              const tCount = trainerCounts[pattern] ?? 0;
              const pin = pins[pattern] ?? DEFAULT_VIVILLON_PIN;
              const ready = pin.count >= pin.tier;
              const pct = Math.min(100, Math.round((pin.count / pin.tier) * 100));

              return (
                <li
                  key={pattern}
                  className={`viv-tile card relative flex flex-col overflow-hidden transition-[transform,border-color,box-shadow] duration-150 ${
                    isSel
                      ? 'ring-2 ring-ink shadow-md'
                      : isWanted
                        ? 'border-go/45'
                        : 'border-line'
                  }`}
                >
                  {/* Wing colour stripe */}
                  <span className="block h-1 w-full shrink-0" style={{ backgroundColor: meta.color }} aria-hidden="true" />

                  <button
                    type="button"
                    aria-pressed={isSel}
                    onClick={() => selectPattern(isSel ? null : pattern, !isSel)}
                    className="flex flex-1 flex-col items-center px-2 pb-1.5 pt-2 text-center"
                  >
                    <span className="relative flex items-center justify-center">
                      <VivillonSprite idx={idx} pattern={pattern} size={46} />
                      {isCaught && (
                        <span
                          className="absolute -left-2 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-go text-[9px] font-black text-white"
                          title={t.vivillon_status_caught}
                        >
                          ✓
                        </span>
                      )}
                      {!isCaught && isWanted && (
                        <span
                          className="absolute -left-2 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-card"
                          title={t.vivillon_status_missing}
                        />
                      )}
                      {isShiny && <Sparkle className="absolute -right-2 -top-0.5 h-3.5 w-3.5 text-shiny" />}
                      {isMine && (
                        <span
                          className="absolute -bottom-0.5 -right-2.5 rounded-full bg-paper-2 px-1 text-[9px] font-bold text-ink-2 ring-1 ring-line"
                          title={t.postcards_mine_title}
                        >
                          {myPatternMap.get(pattern) === null ? '∞' : `×${myPatternMap.get(pattern)}`}
                        </span>
                      )}
                    </span>

                    <span className="mt-1 line-clamp-1 text-xs font-bold leading-tight text-ink">{name}</span>
                    <span className="line-clamp-1 text-[10px] leading-tight text-ink-3">{alt}</span>

                    {/* Friends & community supply counts */}
                    {signedIn && (
                      <span className="tnum mt-1 inline-flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-semibold">
                        {fCount > 0 && (
                          <span className="text-go-ink" title={t.vivillon_friends_count(fCount)}>
                            ♥ {fCount}
                          </span>
                        )}
                        {tCount > 0 && (
                          <span className="text-sky" title={t.vivillon_trainers_count(tCount)}>
                            +{tCount}
                          </span>
                        )}
                        {fCount === 0 && tCount === 0 && <span className="text-ink-3/70">0</span>}
                      </span>
                    )}
                  </button>

                  {/* Compact inline 3 / 9 / 15 Scatterbug pin bar */}
                  <div className="flex items-center gap-1.5 border-t border-line/60 bg-paper/55 px-2 py-1">
                    <div className="min-w-0 flex-1">
                      <div className="h-1.5 overflow-hidden rounded-full bg-paper-2">
                        <div
                          className="h-full rounded-full transition-[width,background-color] duration-200 ease-out"
                          style={{ width: `${pct}%`, backgroundColor: ready ? 'var(--go)' : meta.color }}
                        />
                      </div>
                    </div>
                    <span className={`tnum text-[10px] font-bold ${ready ? 'text-go-ink' : 'text-ink-3'}`}>
                      {pin.count}/{pin.tier}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (ready) {
                          updatePattern(pattern, claimVivillonPin);
                          toast(t.vivillon_pin_claimed(name));
                        } else {
                          updatePattern(pattern, (cur) => stepVivillonPin(cur, 1));
                        }
                      }}
                      aria-label={ready ? `${t.vivillon_pin_claim} ${name}` : `+1 pin ${name}`}
                      title={ready ? t.vivillon_pin_claim : `+1 (${pin.count}/${pin.tier})`}
                      className={`viv-press flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-black ${
                        ready
                          ? 'bg-go text-white'
                          : 'border border-line bg-card text-ink hover:border-go hover:text-go-ink'
                      }`}
                    >
                      {ready ? '✓' : '+'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 5. Unified Friends + Discover Trainers Feed (only when signed in) */}
      {signedIn && (
      <section ref={trainersRef} className="space-y-3 scroll-mt-20 pt-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-bold">{t.vivillon_people_title}</h2>
            <p className="text-xs text-ink-3">
              {trainerMode === 'pattern' && selectedPattern
                ? t.vivillon_people_filtered(vivillonName(selectedPattern, lang))
                : trainerMode === 'auto' && wantedSet.size > 0
                  ? t.vivillon_people_wanted(wantedSet.size)
                  : t.vivillon_people_all}
            </p>
          </div>
          <input
            type="search"
            value={trainerQuery}
            onChange={(e) => setTrainerQuery(e.target.value)}
            placeholder={t.vivillon_trainer_search}
            aria-label={t.vivillon_trainer_search}
            className="h-10 w-full rounded-xl border border-field bg-card px-3 text-[16px] font-medium text-ink placeholder:text-ink-3 focus:border-go focus:outline-none sm:h-9 sm:w-56 sm:text-xs"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {wantedSet.size > 0 && (
            <Chip
              active={trainerMode === 'auto'}
              onClick={() => { setTrainerMode('auto'); setSelectedPattern(null); }}
              className="min-h-8 px-2.5 text-xs"
            >
              {t.postcards_filter_wanted}
            </Chip>
          )}
          <Chip
            active={trainerMode === 'all' || (wantedSet.size === 0 && trainerMode === 'auto')}
            onClick={() => { setTrainerMode('all'); setSelectedPattern(null); }}
            className="min-h-8 px-2.5 text-xs"
          >
            {t.postcards_filter_all}
          </Chip>
          {selectedPattern && (
            <Chip
              active={trainerMode === 'pattern'}
              onClick={() => selectPattern(null)}
              className="min-h-8 px-2.5 text-xs"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: VIVILLON_META[selectedPattern].color }} />
              {vivillonName(selectedPattern, lang)} ×
            </Chip>
          )}
        </div>

        {/* 5a. Existing Friends offering matching postcards */}
        {matchingFriends.length > 0 && (
          <div className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-ink-2">
              <span>{t.vivillon_existing_friends}</span>
              <span className="tnum rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px]">{matchingFriends.length}</span>
            </h3>
            <ul className="grid grid-cols-1 gap-2 xl:grid-cols-2">
              {matchingFriends.map((f) => (
                <li key={f.id} className="card flex flex-col gap-2 border-go/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link to={`/friends/${f.id}`} className="truncate text-sm font-bold hover:underline">
                          {f.username}
                        </Link>
                        {f.lucky && <Badge tone="datamined">✨ {t.lucky_friend}</Badge>}
                        <Badge tone="grass">{t.vivillon_friend_badge}</Badge>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                        <span className="tnum font-mono">{fmtCode(f.friendCode)}</span>
                        <CopyButton text={f.friendCode} tone="ghost" className="min-h-6 px-1.5 py-0 text-[11px]" />
                      </div>
                    </div>
                    <Link
                      to={`/friends/${f.id}`}
                      className="viv-press shrink-0 rounded-xl border border-line bg-paper-2 px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink-3"
                    >
                      {t.vivillon_view_profile}
                    </Link>
                  </div>
                  <PostcardBadges postcards={f.postcards ?? []} wantedSet={activeFilterSet ?? wantedSet} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 5b. New trainers to add */}
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-ink-2">
            <span>{t.vivillon_new_trainers}</span>
            {!discover.isPending && (
              <span className="tnum rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px]">{matchingSuggestions.length}</span>
            )}
          </h3>
          {discover.isPending ? (
            <Spinner />
          ) : discover.isError ? (
            <Empty>{t.err_generic}</Empty>
          ) : matchingSuggestions.length === 0 ? (
            matchingFriends.length === 0 ? (
              <Empty>{t.postcards_discover_empty}</Empty>
            ) : (
              <p className="rounded-xl border border-line/70 bg-paper/50 px-3 py-2.5 text-xs text-ink-3">
                {t.vivillon_only_friends_have}
              </p>
            )
          ) : (
            <ul className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
              {matchingSuggestions.map((s) => {
                const matchedSet = new Set(s.matchedPatterns);
                const isBusy = busyId === s.user.id;
                return (
                  <li
                    key={s.user.id}
                    className={`card flex flex-col gap-2.5 p-3 ${s.matchedPatterns.length > 0 ? 'ring-1 ring-go/45' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold">{s.user.username}</span>
                          {s.matchedPatterns.length > 0 && (
                            <Badge tone="grass">{t.postcards_match_badge(s.matchedPatterns.length)}</Badge>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                          <span className="tnum font-mono">{fmtCode(s.user.friendCode)}</span>
                          <CopyButton text={s.user.friendCode} tone="ghost" className="min-h-6 px-1.5 py-0 text-[11px]" />
                        </div>
                      </div>
                      <div className="shrink-0">
                        {s.requestStatus === 'none' && (
                          <Button
                            tone="primary"
                            className="min-h-9 px-3 text-xs"
                            disabled={isBusy}
                            onClick={() => addTrainer(s.user.friendCode, s.user.id)}
                          >
                            {t.postcards_add_btn}
                          </Button>
                        )}
                        {s.requestStatus === 'outgoing' && <Badge tone="muted">{t.postcards_sent_badge}</Badge>}
                        {s.requestStatus === 'incoming' && s.requestId && (
                          <Button
                            tone="primary"
                            className="min-h-9 px-3 text-xs"
                            disabled={isBusy}
                            onClick={() => acceptTrainer(s.requestId!, s.user.username, s.user.id)}
                          >
                            {t.postcards_incoming_btn}
                          </Button>
                        )}
                      </div>
                    </div>

                    <PostcardBadges postcards={s.postcards} wantedSet={matchedSet} />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
      )}

      {signedIn && <PostcardsEditSheet open={editing} onClose={() => setEditing(false)} initial={myList} idx={idx} />}
    </div>
  );
}

/**
 * Interactive `#666` Vivillon Pokédex explorer (mounted inside `SpeciesPage` when viewing `#666` in Atlas mode,
 * mirroring `AlcremieMatrix` on `#869`). Reuses the exact lazy-loaded Leaflet map & 3/9/15 pin tracker.
 */
export function VivillonDexExplorer({
  idx,
  groupsByKey,
  shiny,
  variantStatus,
  multi,
  selectedKeys,
  searchQuery,
  onAdd,
  onManage,
}: {
  idx: DatasetIndex;
  groupsByKey: Map<string, VariantGroup>;
  shiny: boolean;
  variantStatus: Map<string, 'caught' | 'present'>;
  multi: boolean;
  selectedKeys: Set<string>;
  searchQuery: string;
  onAdd: (group: VariantGroup) => void;
  onManage?: (group: VariantGroup) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const me = useMe();
  const toast = useToast();
  const { pins, updatePattern } = useSyncedVivillonPins();
  const [selectedPattern, setSelectedPattern] = useState<VivillonPattern | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  const wantedSet = useMemo(() => {
    const s = new Set<VivillonPattern>();
    for (const p of VIVILLON_PATTERNS) {
      if (variantStatus.get(VIVILLON_META[p].variantKey) === 'present') s.add(p);
    }
    return s;
  }, [variantStatus]);

  const caughtCount = useMemo(
    () => VIVILLON_PATTERNS.filter((p) => variantStatus.get(VIVILLON_META[p].variantKey) === 'caught').length,
    [variantStatus],
  );

  const q = normalize(searchQuery);
  const visiblePatterns = useMemo(
    () =>
      [...VIVILLON_PATTERNS]
        .filter((p) => {
          if (!q) return true;
          const m = VIVILLON_META[p];
          return normalize(`${m.fr} ${m.en} ${m.regionFr} ${m.regionEn} ${m.franceFr ?? ''}`).includes(q);
        })
        .sort((a, b) => vivillonName(a, lang).localeCompare(vivillonName(b, lang), lang)),
    [q, lang],
  );

  const eventGroups = useMemo(
    () =>
      VIVILLON_EVENT_KEYS.map((k) => groupsByKey.get(k)).filter((g): g is VariantGroup => {
        if (!g) return false;
        if (!q) return true;
        const v0 = g.variants[0];
        const lbl = g.label ? `${g.label.fr ?? ''} ${g.label.en}` : (v0?.key ?? '');
        return normalize(lbl).includes(q);
      }),
    [groupsByKey, q],
  );

  const selMeta = selectedPattern ? VIVILLON_META[selectedPattern] : null;
  const selGroup = selectedPattern ? groupsByKey.get(VIVILLON_META[selectedPattern].variantKey) : undefined;
  const selFrance = selectedPattern ? vivillonFranceNote(selectedPattern, lang) : undefined;
  const selPin = selectedPattern ? (pins[selectedPattern] ?? DEFAULT_VIVILLON_PIN) : DEFAULT_VIVILLON_PIN;

  return (
    <div className="mb-6 space-y-4">
      {/* Compact banner linking to the full postcard & trainer hub in Game -> Tools */}
      <div className="card flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold">{t.vivillon_dex_atlas_title}</span>
            {me.data && (
              <span className="tnum rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-bold text-ink-2">
                {caughtCount} / 18
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{t.vivillon_dex_atlas_hint}</p>
        </div>
        <Link
          to={selectedPattern ? `/game?tab=tools&tool=vivillon&pattern=${selectedPattern}` : '/game?tab=tools&tool=vivillon'}
          className="viv-press inline-flex min-h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-go px-3 py-2 text-xs font-bold text-white hover:brightness-110"
        >
          🦋 {t.vivillon_find_trainers}
        </Link>
      </div>

      {/* Interactive Leaflet Atlas */}
      <Suspense fallback={<MapSkeleton compact />}>
        <LazyVivillonMap
          selectedPattern={selectedPattern}
          onSelectPattern={setSelectedPattern}
          wantedSet={wantedSet}
          initialView="world"
          compact
          focusTick={focusTick}
        />
      </Suspense>

      {/* Focused pattern action strip */}
      {selectedPattern && selMeta && (
        <div
          className="card grid grid-cols-1 gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(250px,320px)] lg:items-center"
          style={{ borderLeftWidth: 4, borderLeftColor: selMeta.color }}
        >
          <div className="flex items-start gap-3">
            <div className="shrink-0 rounded-xl border border-line bg-paper/75 p-1">
              <VivillonSprite idx={idx} pattern={selectedPattern} size={52} shiny={shiny} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-sm font-extrabold">{vivillonName(selectedPattern, lang)}</h3>
                <span className="text-xs text-ink-3">({lang === 'fr' ? selMeta.en : selMeta.fr})</span>
              </div>
              <p className="text-xs text-ink-2">{vivillonRegion(selectedPattern, lang)}</p>
              {selFrance && (
                <p className="text-[11px] text-ink-2">🇫🇷 {selFrance}</p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {selGroup && (
                  <Button tone="primary" className="min-h-8 px-2.5 text-xs" onClick={() => onAdd(selGroup)}>
                    {multi ? (selectedKeys.has(selMeta.variantKey) ? t.vivillon_selected : t.vivillon_select) : t.add_to_list}
                  </Button>
                )}
                <Link
                  to={`/game?tab=tools&tool=vivillon&pattern=${selectedPattern}`}
                  className="viv-press inline-flex min-h-8 items-center rounded-xl border border-line bg-paper-2 px-2.5 text-xs font-semibold text-ink hover:border-ink-3"
                >
                  {t.vivillon_find_pattern_trainers}
                </Link>
                {onManage && selGroup && (
                  <button
                    type="button"
                    onClick={() => onManage(selGroup)}
                    className="rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-ink-2 hover:bg-paper-2"
                  >
                    ⚙
                  </button>
                )}
              </div>
            </div>
          </div>
          <PinTrackerFull
            pattern={selectedPattern}
            progress={selPin}
            onChange={(up) => updatePattern(selectedPattern, up)}
          />
        </div>
      )}

      {/* 18 regional stamp cards */}
      <section>
        <h2 className="mb-2 text-sm font-bold text-ink-2">
          {t.vivillon_regional_heading} <span className="tnum font-normal text-ink-3">{visiblePatterns.length}</span>
        </h2>
        {visiblePatterns.length === 0 ? (
          <Empty>{t.nothing_here}</Empty>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {visiblePatterns.map((pattern) => {
              const meta = VIVILLON_META[pattern];
              const group = groupsByKey.get(meta.variantKey);
              const status = variantStatus.get(meta.variantKey);
              const isTicked = multi && selectedKeys.has(meta.variantKey);
              const isSel = selectedPattern === pattern;
              const name = vivillonName(pattern, lang);
              const pin = pins[pattern] ?? DEFAULT_VIVILLON_PIN;
              const ready = pin.count >= pin.tier;
              return (
                <li
                  key={pattern}
                  className={`viv-tile card relative flex flex-col overflow-hidden transition-[transform,border-color] duration-150 ${
                    isTicked
                      ? 'ring-2 ring-sky'
                      : isSel
                        ? 'ring-2 ring-ink'
                        : status === 'caught'
                          ? 'border-go/50'
                          : 'border-line'
                  }`}
                >
                  <span className="block h-1 w-full" style={{ backgroundColor: meta.color }} aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => {
                      if (multi && group) {
                        onAdd(group);
                        return;
                      }
                      setSelectedPattern(pattern);
                      setFocusTick((n) => n + 1);
                    }}
                    className="flex flex-1 flex-col items-center px-2 pb-1.5 pt-2 text-center"
                  >
                    <span className="relative">
                      <VivillonSprite idx={idx} pattern={pattern} size={50} shiny={shiny} />
                      {status === 'caught' && (
                        <span className="absolute -left-2 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-go text-[9px] font-black text-white">✓</span>
                      )}
                      {status === 'present' && (
                        <span className="absolute -left-2 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-card" />
                      )}
                      {isTicked && (
                        <span className="absolute -right-2 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-sky text-[9px] font-black text-white">✓</span>
                      )}
                    </span>
                    <span className="mt-1 line-clamp-1 text-xs font-bold leading-tight">{name}</span>
                    <span className="line-clamp-1 text-[10px] text-ink-3">{lang === 'fr' ? meta.en : meta.fr}</span>
                  </button>
                  <div className="flex items-center justify-between gap-1 border-t border-line/60 bg-paper/55 px-1.5 py-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (ready) {
                          updatePattern(pattern, claimVivillonPin);
                          toast(t.vivillon_pin_claimed(name));
                        } else {
                          updatePattern(pattern, (cur) => stepVivillonPin(cur, 1));
                        }
                      }}
                      title={ready ? t.vivillon_pin_claim : `+1 pin (${pin.count}/${pin.tier})`}
                      className={`tnum rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        ready ? 'bg-go text-white' : 'bg-paper-2 text-ink-2 hover:text-ink'
                      }`}
                    >
                      📌 {pin.count}/{pin.tier}
                    </button>
                    {group && !multi && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdd(group);
                        }}
                        aria-label={`${t.add_to_list} ${name}`}
                        title={t.add_to_list}
                        className="viv-press flex h-5 w-5 items-center justify-center rounded-md border border-line bg-card text-xs font-bold text-ink hover:border-go hover:text-go-ink"
                      >
                        +
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Non-regional patterns (Fancy & Poké Ball — currently unreleased in Pokémon GO) */}
      {eventGroups.length > 0 && (
        <section>
          <h2 className="mb-1 text-sm font-bold text-ink-2">
            {t.vivillon_event_heading} <span className="tnum font-normal text-ink-3">{eventGroups.length}</span>
          </h2>
          <p className="mb-2 text-xs text-ink-3">{t.vivillon_event_hint}</p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {eventGroups.map((g) => {
              const v0 = g.variants[0];
              if (!v0) return null;
              const status = variantStatus.get(v0.key.replace(/\.g2$/, ''));
              const label = g.label ? localized(g.label, lang) : v0.key;
              return (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => onAdd(g)}
                    className={`viv-tile card flex w-full flex-col items-center p-2.5 text-center ${
                      status === 'caught' ? 'border-go/50' : ''
                    }`}
                  >
                    <span className="relative">
                      <Sprite idx={idx} variant={v0} size={50} shiny={shiny} />
                      {status === 'caught' && (
                        <span className="absolute -left-2 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-go text-[9px] font-black text-white">✓</span>
                      )}
                    </span>
                    <span className="mt-1 line-clamp-1 text-xs font-bold">{label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Compact guide shown on `#664` Scatterbug (Lépidonille) & `#665` Spewpa (Pérégrain) linking to the `#666` Atlas. */
export function VivillonMiniGuide() {
  const t = useT();
  return (
    <section className="card mb-4 flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-0.5">
        <h2 className="text-sm font-bold">🦋 {t.vivillon_guide_title}</h2>
        <p className="text-xs leading-relaxed text-ink-2">{t.vivillon_guide_text}</p>
      </div>
      <div className="flex flex-wrap gap-2 sm:shrink-0">
        <Link
          to="/dex/666"
          className="viv-press inline-flex min-h-9 flex-1 items-center justify-center whitespace-nowrap rounded-xl border border-line bg-paper-2 px-3 text-xs font-semibold text-ink hover:border-ink-3 sm:flex-none"
        >
          🗺️ {t.vivillon_guide_map_cta}
        </Link>
        <Link
          to="/game?tab=tools&tool=vivillon"
          className="viv-press inline-flex min-h-9 flex-1 items-center justify-center whitespace-nowrap rounded-xl bg-go px-3 text-xs font-bold text-white hover:brightness-110 sm:flex-none"
        >
          {t.vivillon_find_trainers}
        </Link>
      </div>
    </section>
  );
}
