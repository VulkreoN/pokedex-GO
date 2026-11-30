/**
 * Easter eggs: found here and there in the app (MissingNo. in the search, Arceus three times, the truck in About...),
 * each one a secret medal on the account, some a secret theme on top. Also celebrates any secret medal just won.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SECRET_THEMES, type SecretEggId, type SecretMedalId } from '@mydexpogo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useMe } from '../lib/auth.js';
import { imageUrl, useDataset } from '../lib/dataset.js';
import { useT } from '../lib/i18n.js';
import { useMembership } from '../lib/lists.js';
import { onEgg } from '../lib/eggBus.js';
import { setTeam, unlockTeam, type SecretTeam } from '../lib/team.js';
import { useToast } from './toast.js';
import type { SecretMedalsData } from './Medals.js';

type Effect = 'glitch' | 'gold' | 'mew' | 'magikarp' | 'confetti' | 'gengar' | 'pokeball' | 'kecleon' | 'rotom' | 'mirror' | 'slowpoke' | 'snow' | 'ghosts' | 'shedinja';

const listeners = new Set<(e: Effect) => void>();
/** Plays an effect over the whole app. */
export function playEffect(e: Effect) {
  listeners.forEach((l) => l(e));
}

const EFFECT_OF: Partial<Record<SecretEggId, Effect>> = {
  missingno: 'glitch',
  arceus: 'gold',
  mew_truck: 'mew',
  magikarp: 'magikarp',
  magikarp_team: 'magikarp',
  pokemon_day: 'confetti',
  gengar: 'gengar',
  pokeball: 'pokeball',
  kecleon: 'kecleon',
  rotom: 'rotom',
  mirror: 'mirror',
  slowpoke: 'slowpoke',
  christmas: 'snow',
  halloween: 'ghosts',
  anniversary: 'confetti',
  shedinja_team: 'shedinja',
};
/** How long each effect plays (ms); 3.2 s otherwise. */
const EFFECT_MS: Partial<Record<Effect, number>> = { pokeball: 5200, slowpoke: 7200, snow: 6000, ghosts: 5200 };

const THEME_OF = Object.fromEntries(Object.entries(SECRET_THEMES).map(([theme, egg]) => [egg, theme])) as Partial<Record<SecretEggId, SecretTeam>>;

export const SECRET_MEDALS_KEY = ['me', 'medals'] as const;
const EGG_LINE_MS = 4500;

/** Finds an egg: its effect, its theme (unlocked and put on), and its medal for a signed-in player. */
export function useEasterEgg() {
  const t = useT();
  const toast = useToast();
  const me = useMe();
  const qc = useQueryClient();
  return useCallback(
    async (id: SecretEggId) => {
      const effect = EFFECT_OF[id];
      if (effect) playEffect(effect);
      const theme = THEME_OF[id];
      if (theme) {
        unlockTeam(theme);
        setTeam(theme);
      }
      const line = t.egg_found[id];
      // The egg's line first, long enough to be read; the medal comes after it.
      if (line) toast(line, { duration: EGG_LINE_MS });
      if (!me.data) return;
      try {
        const r = await api<SecretMedalsData & { fresh: SecretMedalId[] }>('/auth/me/eggs', { body: { id } });
        // Celebrated here, after the line: not again by the watcher.
        qc.setQueriesData({ queryKey: SECRET_MEDALS_KEY }, { ...r, fresh: [] });
        if (r.fresh.length) window.setTimeout(() => toast(t.medal_secret_won(r.fresh.map((m) => t.medal_names[m] ?? m).join(', ')), { duration: 3500 }), line ? EGG_LINE_MS + 200 : 0);
      } catch {}
    },
    [t, toast, me.data, qc],
  );
}

/** Counts taps on something; calls back on the n-th one within the time given. */
export function useTapCount(n: number, onDone: () => void, windowMs = 2500) {
  const taps = useRef<number[]>([]);
  return () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((x) => now - x < windowMs), now];
    if (taps.current.length >= n) {
      taps.current = [];
      onDone();
    }
  };
}

/**
 * Mounted once: plays the effects, checks the secret medals after each change of the lists (a collection completed...)
 * to celebrate the ones just won, unlocks the themes the account has, and Pokémon Day.
 */
export function EasterEggs() {
  const t = useT();
  const toast = useToast();
  const me = useMe();
  const membership = useMembership(!!me.data);
  const dataset = useDataset();
  const find = useEasterEgg();
  const [effect, setEffect] = useState<{ e: Effect; id: number; pick: number } | null>(null);

  useEffect(() => {
    const l = (e: Effect) => setEffect({ e, id: Date.now(), pick: Math.random() });
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  useEffect(() => {
    if (!effect) return;
    const timer = window.setTimeout(() => setEffect(null), EFFECT_MS[effect.e] ?? 3200);
    return () => window.clearTimeout(timer);
  }, [effect]);

  const medals = useQuery({
    queryKey: [...SECRET_MEDALS_KEY, membership.dataUpdatedAt],
    queryFn: () => api<SecretMedalsData & { fresh: SecretMedalId[] }>('/auth/me/medals'),
    enabled: !!me.data,
    staleTime: 60_000,
  });
  const celebrated = useRef(new Set<string>());
  useEffect(() => {
    const d = medals.data;
    if (!d) return;
    // Themes won on another device come along.
    for (const [theme, egg] of Object.entries(SECRET_THEMES)) if (d.medals.some((m) => m.id === egg)) unlockTeam(theme as SecretTeam);
    const fresh = (d.fresh ?? []).filter((id) => !celebrated.current.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => celebrated.current.add(id));
    // After the message of what was just done (often the very action that won it): it must stay readable.
    // Not cancelled by a newer reply: these are already marked celebrated.
    window.setTimeout(() => toast(t.medal_secret_won(fresh.map((m) => t.medal_names[m] ?? m).join(', ')), { duration: 3500 }), 2600);
  }, [medals.data, t, toast]);

  // Eggs told from outside a screen (a list named Team Rocket, a team of Magikarp, the theme changed ten times).
  useEffect(() => onEgg((id) => void find(id)), [find]);

  // The page pulled down from its top again and again (finger or wheel): five times in 15 s, the Poké Ball opens.
  useEffect(() => {
    let startY: number | null = null;
    let lastWheel = 0;
    // A pull is from a page already resting at its top: scrolling back up to it (and the swing past it) is no pull.
    let topSince: number | null = window.scrollY <= 0 ? Date.now() : null;
    const REST_MS = 800;
    const resting = () => topSince !== null && Date.now() - topSince >= REST_MS;
    const onScroll = () => {
      if (window.scrollY > 0) topSince = null;
      else if (topSince === null) topSince = Date.now();
    };
    // Kept for the session: a browser that reloads on the pull anyway (older Android) does not lose the count.
    const readPulls = (): number[] => {
      try {
        return JSON.parse(sessionStorage.getItem('egg-pulls') ?? '[]') as number[];
      } catch {
        return [];
      }
    };
    const pulled = () => {
      const now = Date.now();
      const pulls = [...readPulls().filter((x) => now - x < 20_000), now];
      const done = pulls.length >= 5;
      try {
        sessionStorage.setItem('egg-pulls', JSON.stringify(done ? [] : pulls));
      } catch {}
      if (done) void find('pokeball');
    };
    const onStart = (e: TouchEvent) => { startY = window.scrollY <= 0 && resting() ? e.touches[0]!.clientY : null; };
    const onEnd = (e: TouchEvent) => {
      if (startY !== null && e.changedTouches[0]!.clientY - startY > 90) pulled();
      startY = null;
    };
    // Wheel or trackpad: one gesture (a stream of wheel events, a trackpad swipe and its momentum, a spin of the
    // wheel) is one pull at most, once it went 150 px upward on a page resting at its top. A gesture ends after a
    // 300 ms pause, so a swipe's momentum never counts twice. A gesture that started scrolling the page up never counts.
    let gestureUp = 0;
    let gestureDone = false;
    const PULL_PX = 150;
    const GESTURE_GAP_MS = 300;
    const onWheel = (e: WheelEvent) => {
      const now = Date.now();
      if (now - lastWheel > GESTURE_GAP_MS) {
        gestureUp = 0;
        gestureDone = false;
      }
      lastWheel = now;
      if (gestureDone) return;
      if (window.scrollY > 0 || !resting()) {
        gestureDone = true;
        return;
      }
      // Firefox counts in lines (or pages), the others in pixels.
      const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
      if (px >= 0) return;
      gestureUp += -px;
      if (gestureUp >= PULL_PX) {
        gestureDone = true;
        pulled();
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('wheel', onWheel);
    };
  }, [find]);

  // Days of the year (Paris), once a year on this device: Pokémon Day, Halloween, Christmas, the account's birthday.
  const createdAt = (me.data as { createdAt?: string } | undefined)?.createdAt;
  useEffect(() => {
    const paris = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const day = paris(new Date());
    const born = createdAt ? paris(new Date(createdAt)) : null;
    const due: SecretEggId | null =
      day.slice(5) === '02-27' ? 'pokemon_day'
      : day.slice(5) === '10-31' ? 'halloween'
      : day.slice(5) === '12-25' ? 'christmas'
      : born && born.slice(5) === day.slice(5) && born.slice(0, 4) < day.slice(0, 4) ? 'anniversary'
      : null;
    if (!due) return;
    try {
      if (localStorage.getItem(`egg-${due}`) === day) return;
    } catch {
      return;
    }
    // Noted once it plays: the effect re-runs when the account loads, cancelling a timer not yet fired.
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(`egg-${due}`, day);
      } catch {}
      void find(due);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [find, createdAt]);

  // Ten minutes without a touch on a visible page: Slowpoke yawns by (once a session).
  useEffect(() => {
    const IDLE_MS = 10 * 60_000;
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.visibilityState !== 'visible') return arm();
        try {
          if (sessionStorage.getItem('egg-slowpoke')) return;
          sessionStorage.setItem('egg-slowpoke', '1');
        } catch {}
        void find('slowpoke');
      }, IDLE_MS);
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    for (const ev of events) window.addEventListener(ev, arm, { passive: true });
    arm();
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, arm);
    };
  }, [find]);

  if (!effect) return null;
  // What the Poké Ball lets out: any Pokémon, form, costume, regional, Mega… with a picture.
  const pokeballMon = (pick: number) => {
    const idx = dataset.data;
    const all = idx?.ds.variants.filter((v) => v.img) ?? [];
    const v = all[Math.floor(pick * all.length)];
    // One time in twenty, shiny (when it has a shiny picture).
    const shiny = (pick * 997) % 1 < 0.05 && v?.hasShiny;
    return idx && v ? imageUrl(idx, v, !!shiny) : null;
  };
  const sprite = (dex: number) => {
    const idx = dataset.data;
    const v = idx?.ds.variants.find((x) => x.dex === dex && x.kind === 'base') ?? idx?.ds.variants.find((x) => x.dex === dex);
    return idx && v ? imageUrl(idx, v) : null;
  };
  return (
    <div key={effect.id} className="pointer-events-none fixed inset-0 z-[100] overflow-hidden" aria-hidden="true">
      {effect.e === 'gold' && (
        <>
          <div className="egg-gold absolute inset-0" />
          <div className="absolute inset-0 flex items-center justify-center">
            {sprite(493) && <img src={sprite(493)!} alt="" className="egg-alpha h-72 w-72 object-contain drop-shadow-[0_0_30px_rgba(255,215,90,0.9)]" />}
          </div>
        </>
      )}
      {effect.e === 'rotom' && (
        <div className="absolute inset-0">
          {sprite(479) ? <img src={sprite(479)!} alt="" className="egg-zip absolute h-28 w-28 object-contain" /> : <span className="egg-zip absolute text-6xl">⚡</span>}
        </div>
      )}
      {effect.e === 'mirror' && (
        <div className="absolute inset-0 flex items-center justify-center">
          {sprite(122) && <img src={sprite(122)!} alt="" className="egg-mirror h-40 w-40 object-contain" />}
        </div>
      )}
      {effect.e === 'slowpoke' && (
        <div className="absolute inset-x-0 bottom-24">
          {sprite(79) ? <img src={sprite(79)!} alt="" className="egg-slow h-32 w-32 object-contain" /> : <span className="egg-slow text-6xl">🥱</span>}
        </div>
      )}
      {effect.e === 'shedinja' && (
        <div className="absolute inset-0 flex items-center justify-center">
          {sprite(292) && <img src={sprite(292)!} alt="" className="egg-rise h-40 w-40 object-contain" />}
        </div>
      )}
      {effect.e === 'snow' && (
        <>
          {Array.from({ length: 48 }, (_, i) => (
            <span key={i} className="egg-snow absolute top-0 h-2 w-2 rounded-full bg-white shadow" style={{ left: `${(i * 29) % 100}%`, animationDelay: `${(i % 12) * 0.25}s`, ['--fall' as string]: `${3.5 + (i % 5) * 0.4}s` }} />
          ))}
          <div className="absolute inset-x-0 top-1/4">
            {sprite(225) && <img src={sprite(225)!} alt="" className="egg-splash h-28 w-28 object-contain" />}
          </div>
        </>
      )}
      {effect.e === 'ghosts' && (
        <>
          <div className="egg-dark absolute inset-0 bg-[#2a0f3d]/60" />
          {[12, 38, 64, 86].map((left, i) => (
            <span key={left} className="absolute bottom-10" style={{ left: `${left}%` }}>
              {sprite(92) && <img src={sprite(92)!} alt="" className="egg-float h-24 w-24 object-contain" style={{ animationDelay: `${i * 0.35}s` }} />}
            </span>
          ))}
        </>
      )}
      {effect.e === 'glitch' && <div className="egg-glitch absolute inset-0 bg-[repeating-linear-gradient(0deg,rgb(0_0_0/0.12)_0_2px,transparent_2px_5px)] mix-blend-difference" />}
      {effect.e === 'gengar' && (
        <>
          <div className="egg-dark absolute inset-0 bg-black/75" />
          <div className="absolute inset-x-0 top-1/3 flex justify-center">
            {sprite(94) ? <img src={sprite(94)!} alt="" className="egg-splash h-40 w-40" /> : <span className="egg-splash text-7xl">👻</span>}
          </div>
        </>
      )}
      {effect.e === 'kecleon' && (
        <div className="absolute inset-0 flex items-center justify-center">
          {sprite(352) ? <img src={sprite(352)!} alt="" className="egg-hue h-40 w-40" /> : <span className="egg-hue text-7xl">🦎</span>}
        </div>
      )}
      {effect.e === 'pokeball' && (
        <div className="absolute inset-x-0 top-1/3 flex justify-center">
          <span className="egg-ball relative block">
            <svg width="112" height="112" viewBox="0 0 24 24" className="egg-ball-wobble block drop-shadow-lg" aria-hidden="true">
              <circle cx="12" cy="12" r="11" fill="#fff" stroke="#233842" strokeWidth="1.2" />
              <path d="M1 12a11 11 0 0 1 22 0z" fill="#c82c36" stroke="#233842" strokeWidth="1.2" />
              <circle cx="12" cy="12" r="3.2" fill="#fff" stroke="#233842" strokeWidth="1.2" />
            </svg>
          </span>
          <span className="egg-flash absolute top-1/2 h-40 w-40 -translate-y-1/2 rounded-full bg-white" />
          {pokeballMon(effect.pick) && <img src={pokeballMon(effect.pick)!} alt="" className="egg-out absolute h-36 w-36 object-contain" />}
        </div>
      )}
      {(effect.e === 'mew' || effect.e === 'magikarp') && (
        <div className="absolute inset-x-0 bottom-24 flex justify-center">
          {sprite(effect.e === 'mew' ? 151 : 129) ? (
            <img src={sprite(effect.e === 'mew' ? 151 : 129)!} alt="" className={`h-32 w-32 ${effect.e === 'mew' ? 'egg-rise' : 'egg-splash'}`} />
          ) : (
            <span className={`text-6xl ${effect.e === 'mew' ? 'egg-rise' : 'egg-splash'}`}>{effect.e === 'mew' ? '🩷' : '🐟'}</span>
          )}
        </div>
      )}
      {effect.e === 'confetti' && (
        <>
          {Array.from({ length: 36 }, (_, i) => (
            <span
              key={i}
              className="egg-confetti absolute top-0 h-3 w-2 rounded-sm"
              style={{
                left: `${(i * 37) % 100}%`,
                background: ['#e9b20f', '#c82c36', '#1d69bd', '#1f7d47', '#a855f7'][i % 5],
                animationDelay: `${(i % 9) * 0.12}s`,
                ['--fall' as string]: `${2.2 + (i % 5) * 0.3}s`,
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}
