/**
 * Easter eggs: found here and there in the app (MissingNo. in the search, Arceus three times, the truck in About...),
 * each one a secret medal on the account, some a secret theme on top. Also celebrates any secret medal just won,
 * and allows replaying any unlocked secret medal's animation on demand.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SECRET_THEMES, type SecretEggId, type SecretMedalId } from '@mydexpogo/shared';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useMe } from '../lib/auth.js';
import { imageUrl, useDataset } from '../lib/dataset.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { useMembership } from '../lib/lists.js';
import { markCryQuizUnlocked, markGholdengoDone, resetLocalEggs, onEgg, onOpenBirthIsland, onOpenCryQuiz } from '../lib/eggBus.js';
import { playEggSound, stopEggSound } from '../lib/eggAudio.js';
import { getTeam, isReleasedTeam, lockTeam, relockSecretTeams, setTeam, unlockTeam, type SecretTeam } from '../lib/team.js';
import { VIRIDIAN_DONE_STAGE, canEnterViridianMaze, getViridianQuest, onOpenViridianMaze, resetViridianLocal, syncViridianFromMedal, syncViridianWithAccount } from '../lib/viridianQuest.js';
import { JOHTO_DONE_STAGE, getJohtoQuest, onOpenJohtoTrial, resetJohtoLocal, syncJohtoFromMedal, syncJohtoWithAccount, type JohtoTrialMode } from '../lib/johtoQuest.js';
import { DPPT_SPRITE, ITEM_SPRITE, SINNOH_DONE_STAGE, getSinnohQuest, onOpenCynthiaBattle, onOpenSinnohDistortion, onOpenSinnohSpearPillar, onOpenSinnohUnderground, resetSinnohLocal, syncSinnohFromMedal, syncSinnohWithAccount, type SinnohCynthiaMode, type SinnohDigMode, type SinnohDistortionMode, type SinnohEpilogueMode } from '../lib/sinnohQuest.js';
import { BW_SPRITE, UNOVA_DONE_STAGE, UNOVA_ITEM_SPRITE, getUnovaQuest, onOpenUnovaBattle, onOpenUnovaFarewell, onOpenUnovaFerrisWheel, onOpenUnovaNsRoom, resetUnovaLocal, syncUnovaFromMedal, syncUnovaWithAccount, type UnovaActMode } from '../lib/unovaQuest.js';
import { playSinnohFlute, playSuzu, playUnovaChime } from '../lib/feedback.js';
import { UnownText } from './UnownGlyphs.js';
import { useToast } from './toast.js';
import type { SecretMedalsData } from './Medals.js';
import { ShootingStars } from './ShootingStars.js';
import { CaterpieMunch } from './CaterpieMunch.js';
import { lazyRoute } from '../lib/chunkReload.js';

export type Effect =
  | 'glitch'
  | 'gold'
  | 'mew'
  | 'magikarp'
  | 'confetti'
  | 'gengar'
  | 'pokeball'
  | 'kecleon'
  | 'rotom'
  | 'mirror'
  | 'slowpoke'
  | 'snow'
  | 'ghosts'
  | 'shedinja'
  | 'ditto'
  | 'inkay'
  | 'jigglypuff'
  | 'eevee'
  | 'electrode'
  | 'bidoof'
  | 'giratina'
  | 'snorlax'
  | 'gholdengo'
  | 'jirachi'
  | 'mimikyu'
  | 'rocket'
  | 'cry_quiz'
  | 'deoxys'
  | 'caterpie'
  | 'johto'
  | 'sinnoh'
  | 'unova';

const CryQuizSheet = lazyRoute(() => import('./CryQuizSheet.js').then((m) => ({ default: m.CryQuizSheet })));
const BirthIslandSheet = lazyRoute(() => import('./BirthIslandSheet.js').then((m) => ({ default: m.BirthIslandSheet })));
const ViridianMazeSheet = lazyRoute(() => import('./ViridianMazeSheet.js').then((m) => ({ default: m.ViridianMazeSheet })));
const JohtoTrialSheet = lazyRoute(() => import('./JohtoTrialSheet.js').then((m) => ({ default: m.JohtoTrialSheet })));
const SinnohUndergroundSheet = lazyRoute(() => import('./SinnohUndergroundSheet.js').then((m) => ({ default: m.SinnohUndergroundSheet })));
const CynthiaBattleSheet = lazyRoute(() => import('./CynthiaBattleSheet.js').then((m) => ({ default: m.CynthiaBattleSheet })));
const SinnohDistortionSheet = lazyRoute(() => import('./SinnohDistortionSheet.js').then((m) => ({ default: m.SinnohDistortionSheet })));
const SinnohSpearPillarSheet = lazyRoute(() => import('./SinnohSpearPillarSheet.js').then((m) => ({ default: m.SinnohSpearPillarSheet })));
const UnovaFerrisWheelSheet = lazyRoute(() => import('./UnovaFerrisWheelSheet.js').then((m) => ({ default: m.UnovaFerrisWheelSheet })));
const UnovaNsRoomSheet = lazyRoute(() => import('./UnovaNsRoomSheet.js').then((m) => ({ default: m.UnovaNsRoomSheet })));
const UnovaRotationBattleSheet = lazyRoute(() => import('./UnovaRotationBattleSheet.js').then((m) => ({ default: m.UnovaRotationBattleSheet })));
const UnovaFarewellSheet = lazyRoute(() => import('./UnovaFarewellSheet.js').then((m) => ({ default: m.UnovaFarewellSheet })));

const listeners = new Set<(e: Effect, detail?: string) => void>();
/** Plays an effect over the whole app (optional `detail` selects a variant, e.g. an Eevee nickname). */
export function playEffect(e: Effect, detail?: string) {
  stopEggSound();
  playEggSound(e);
  listeners.forEach((l) => l(e, detail));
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
  ditto: 'ditto',
  inkay: 'inkay',
  jigglypuff: 'jigglypuff',
  eevee_names: 'eevee',
  team_rocket: 'rocket',
  electrode: 'electrode',
  bidoof: 'bidoof',
  giratina: 'giratina',
  snorlax: 'snorlax',
  gholdengo: 'gholdengo',
  jirachi: 'jirachi',
  mimikyu: 'mimikyu',
  cry_quiz: 'cry_quiz',
  deoxys: 'deoxys',
  caterpie: 'caterpie',
  johto: 'johto',
  sinnoh: 'sinnoh',
  unova: 'unova',
};

/** Returns the replayable visual effect associated with a medal id, if any. */
export function effectForMedal(id: string): Effect | null {
  return EFFECT_OF[id as SecretEggId] ?? null;
}

/** How long each effect plays (ms); 3.5 s otherwise. */
const EFFECT_MS: Partial<Record<Effect, number>> = {
  pokeball: 5200,
  slowpoke: 6800,
  snow: 5600,
  ghosts: 5200,
  shedinja: 4000,
  ditto: 4000,
  inkay: 4100,
  jigglypuff: 7700,
  eevee: 4400,
  mew: 3800,
  electrode: 3800,
  bidoof: 4400,
  giratina: 4400,
  snorlax: 7000,
  gholdengo: 4000,
  jirachi: 4800,
  mimikyu: 4000,
  rocket: 3600,
  cry_quiz: 3200,
  deoxys: 5400,
  caterpie: 6200,
  johto: 5600,
  sinnoh: 5600,
  unova: 5600,
};

/** Pokémon GO Eevee nickname trick -> target Eeveelution dex & type-tinted evolution aura. */
export const EEVEE_NICKNAMES: Record<string, { dex: number; color: string; glow: string }> = {
  rainer: { dex: 134, color: '#38bdf8', glow: 'rgba(56,189,248,0.85)' }, // Vaporeon
  sparky: { dex: 135, color: '#facc15', glow: 'rgba(250,204,21,0.88)' }, // Jolteon
  pyro: { dex: 136, color: '#fb923c', glow: 'rgba(251,146,60,0.88)' }, // Flareon
  sakura: { dex: 196, color: '#e879f9', glow: 'rgba(232,121,249,0.85)' }, // Espeon
  tamao: { dex: 197, color: '#818cf8', glow: 'rgba(129,140,248,0.85)' }, // Umbreon
  linnea: { dex: 470, color: '#4ade80', glow: 'rgba(74,222,128,0.85)' }, // Leafeon
  rea: { dex: 471, color: '#67e8f9', glow: 'rgba(103,232,249,0.88)' }, // Glaceon
  kira: { dex: 700, color: '#f472b6', glow: 'rgba(244,114,182,0.88)' }, // Sylveon
};
export const EEVEE_RING_WORDS = new Set(['eevolution', 'eevolutions', 'eeveelution', 'eeveelutions', 'evolition', 'evolitions']);
const EEVEE_LIST = Object.values(EEVEE_NICKNAMES);

const THEME_OF = Object.fromEntries(Object.entries(SECRET_THEMES).map(([theme, egg]) => [egg, theme])) as Partial<Record<SecretEggId, SecretTeam>>;

export const SECRET_MEDALS_KEY = ['me', 'medals'] as const;
const EGG_LINE_MS = 4500;

/** Finds an egg: its effect, its theme (unlocked and put on), and its medal for a signed-in player. */
export function useEasterEgg() {
  const t = useT();
  const { lang } = useLang();
  const dataset = useDataset();
  const toast = useToast();
  const me = useMe();
  const qc = useQueryClient();
  return useCallback(
    async (id: SecretEggId, detail?: string) => {
      const effect = EFFECT_OF[id];
      if (effect) playEffect(effect, detail);
      const theme = THEME_OF[id];
      if (theme && (me.data?.role === 'admin' || isReleasedTeam(theme))) {
        unlockTeam(theme);
        setTeam(theme);
      }
      const eeveeEvo = id === 'eevee_names' && detail ? EEVEE_NICKNAMES[detail] : undefined;
      const eeveeSp = eeveeEvo ? dataset.data?.speciesByDex.get(eeveeEvo.dex) : undefined;
      const line = eeveeSp
        ? lang === 'fr'
          ? `Évoli évolue en ${localized(eeveeSp.name, lang)} ! ✨`
          : `Eevee evolved into ${localized(eeveeSp.name, lang)}! ✨`
        : t.egg_found[id];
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
    [t, lang, dataset.data, toast, me.data, qc],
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
  const [effect, setEffect] = useState<{ e: Effect; id: number; pick: number; detail?: string } | null>(null);
  const [slowpokeSnoozing, setSlowpokeSnoozing] = useState(false);

  useEffect(() => {
    const l = (e: Effect, detail?: string) => setEffect({ e, id: Date.now(), pick: Math.random(), detail });
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  useEffect(() => {
    if (!effect) return;
    const timer = window.setTimeout(() => setEffect(null), EFFECT_MS[effect.e] ?? 3500);
    return () => window.clearTimeout(timer);
  }, [effect]);

  // Inkay flips the entire app upside down around the center of the current viewport!
  useEffect(() => {
    if (effect?.e !== 'inkay') return;
    const root = document.getElementById('root');
    if (!root) return;
    const pivotY = Math.round(window.scrollY + window.innerHeight / 2);
    root.style.transformOrigin = `50% ${pivotY}px`;
    root.classList.add('egg-world-flip');
    const clean = () => {
      root.classList.remove('egg-world-flip');
      root.style.transformOrigin = '';
    };
    const timer = window.setTimeout(clean, 3700);
    return () => {
      window.clearTimeout(timer);
      clean();
    };
  }, [effect]);

  // Electrode Explosion, Snorlax thud & Deoxys FNAF-2 jumpscare shake #root at impact!
  useEffect(() => {
    if (effect?.e !== 'electrode' && effect?.e !== 'snorlax' && effect?.e !== 'deoxys') return;
    const root = document.getElementById('root');
    if (!root) return;
    const isDeoxys = effect.e === 'deoxys';
    const cls = isDeoxys ? 'egg-jumpscare-shake' : 'egg-screen-shake';
    const delayMs = effect.e === 'electrode' ? 1560 : effect.e === 'snorlax' ? 740 : 180;
    const durMs = isDeoxys ? 1150 : 600;
    let endTimer = 0;
    const startTimer = window.setTimeout(() => {
      root.classList.add(cls);
      endTimer = window.setTimeout(() => root.classList.remove(cls), durMs);
    }, delayMs);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
      root.classList.remove(cls);
    };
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
    // Themes follow the account's medals strictly (same rule for admins and players): medal owned = unlocked, otherwise locked.
    const admin = me.data?.role === 'admin';
    // A theme not released yet is never worn by a player (only admins try them).
    if (me.data && !admin && !isReleasedTeam(getTeam())) setTeam('none');
    for (const [theme, egg] of Object.entries(SECRET_THEMES)) {
      const secret = theme as SecretTeam;
      const hasMedal = d.medals.some((m) => m.id === egg);
      if (hasMedal && (admin || isReleasedTeam(secret))) unlockTeam(secret);
      else if (!hasMedal && isReleasedTeam(secret)) lockTeam(secret, true);
    }
    if (d.medals.some((m) => m.id === 'cry_quiz')) markCryQuizUnlocked();
    if (d.medals.some((m) => m.id === 'gholdengo')) markGholdengoDone();
    if (d.medals.some((m) => m.id === 'caterpie')) syncViridianFromMedal();
    else if (getViridianQuest().stage >= VIRIDIAN_DONE_STAGE) void syncViridianWithAccount(true, admin);
    if (d.medals.some((m) => m.id === 'johto')) syncJohtoFromMedal();
    else if (getJohtoQuest().stage >= JOHTO_DONE_STAGE) void syncJohtoWithAccount(true, admin);
    if (d.medals.some((m) => m.id === 'sinnoh')) syncSinnohFromMedal();
    else if (getSinnohQuest().stage >= SINNOH_DONE_STAGE) void syncSinnohWithAccount(true, admin);
    if (d.medals.some((m) => m.id === 'unova')) syncUnovaFromMedal();
    else if (getUnovaQuest().stage >= UNOVA_DONE_STAGE) void syncUnovaWithAccount(true, admin);
    const fresh = (d.fresh ?? []).filter((id) => !celebrated.current.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => celebrated.current.add(id));
    window.setTimeout(() => toast(t.medal_secret_won(fresh.map((m) => t.medal_names[m] ?? m).join(', ')), { duration: 3500 }), 2600);
  }, [medals.data, me.data, t, toast]);

  // Secret Cry Quiz arena & Birth Island puzzle open states (lazy-loaded on demand).
  const [cryQuizOpen, setCryQuizOpen] = useState(false);
  useEffect(() => onOpenCryQuiz(() => setCryQuizOpen(true)), []);
  const [birthIslandOpen, setBirthIslandOpen] = useState(false);
  useEffect(() => onOpenBirthIsland(() => setBirthIslandOpen(true)), []);
  const [mazeOpen, setMazeOpen] = useState(false);
  const [johtoTrial, setJohtoTrial] = useState<JohtoTrialMode | null>(null);
  useEffect(() => onOpenJohtoTrial((mode) => setJohtoTrial(mode)), []);
  const [sinnohDig, setSinnohDig] = useState<SinnohDigMode | null>(null);
  useEffect(() => onOpenSinnohUnderground((mode) => setSinnohDig(mode)), []);
  const [sinnohCynthia, setSinnohCynthia] = useState<SinnohCynthiaMode | null>(null);
  useEffect(() => onOpenCynthiaBattle((mode) => setSinnohCynthia(mode)), []);
  const [sinnohDistortion, setSinnohDistortion] = useState<SinnohDistortionMode | null>(null);
  useEffect(() => onOpenSinnohDistortion((mode) => setSinnohDistortion(mode)), []);
  const [sinnohSpearPillar, setSinnohSpearPillar] = useState<SinnohEpilogueMode | null>(null);
  useEffect(() => onOpenSinnohSpearPillar((mode) => setSinnohSpearPillar(mode)), []);
  const [unovaFerris, setUnovaFerris] = useState<UnovaActMode | null>(null);
  useEffect(() => onOpenUnovaFerrisWheel((mode) => setUnovaFerris(mode)), []);
  const [unovaRoom, setUnovaRoom] = useState<UnovaActMode | null>(null);
  useEffect(() => onOpenUnovaNsRoom((mode) => setUnovaRoom(mode)), []);
  const [unovaBattle, setUnovaBattle] = useState<UnovaActMode | null>(null);
  useEffect(() => onOpenUnovaBattle((mode) => setUnovaBattle(mode)), []);
  const [unovaFarewell, setUnovaFarewell] = useState<UnovaActMode | null>(null);
  useEffect(() => onOpenUnovaFarewell((mode) => setUnovaFarewell(mode)), []);
  useEffect(() => {
    if (effect?.e !== 'unova') return;
    const notes: [string, number][] = [['tao', 100], ['plasma', 400], ['swords', 700], ['mythicals', 1000]];
    const ids = notes.map(([p, ms]) => window.setTimeout(() => playUnovaChime(p), ms));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [effect]);
  useEffect(() => {
    if (effect?.e !== 'sinnoh') return;
    const notes: [string, number][] = [['creation', 100], ['aura', 440], ['eclipse', 780], ['distortion', 1140]];
    const ids = notes.map(([sc, ms]) => window.setTimeout(() => playSinnohFlute(sc), ms));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [effect]);
  useEffect(() => {
    if (effect?.e !== 'johto') return;
    const notes: [string, number][] = [['raikou', 120], ['entei', 340], ['suicune', 560], ['hooh', 820], ['lugia', 1060]];
    const ids = notes.map(([g, ms]) => window.setTimeout(() => playSuzu(g), ms));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [effect]);
  const meId = me.data?.id;
  const resetAt = me.data?.medalsResetAt;
  useEffect(() => {
    // An admin reset this account's achievements since this device last looked: drop what it kept, before syncing.
    if (meId && resetAt) {
      const seenKey = `medals-reset-seen:${meId}`;
      let seen: string | null = null;
      try {
        seen = localStorage.getItem(seenKey);
      } catch {}
      if (seen !== resetAt) {
        relockSecretTeams();
        resetLocalEggs();
        resetViridianLocal();
        resetJohtoLocal();
        resetSinnohLocal();
        resetUnovaLocal();
        try {
          localStorage.setItem(seenKey, resetAt);
        } catch {}
      }
    }
    void syncViridianWithAccount(!!meId, me.data?.role === 'admin');
    void syncJohtoWithAccount(!!meId, me.data?.role === 'admin');
    void syncSinnohWithAccount(!!meId, me.data?.role === 'admin');
    void syncUnovaWithAccount(!!meId, me.data?.role === 'admin');
  }, [meId, me.data?.role, resetAt]);
  useEffect(() => onOpenViridianMaze(() => { if (canEnterViridianMaze()) setMazeOpen(true); }), []);

  // Eggs told from outside a screen (a list named Team Rocket, a team of Magikarp, the theme changed ten times).
  useEffect(() => onEgg((id) => void find(id)), [find]);

  // The page pulled down from its top again and again (finger or wheel): five times in 20 s, the Poké Ball opens.
  useEffect(() => {
    let startY: number | null = null;
    let lastWheel = 0;
    let topSince: number | null = window.scrollY <= 0 ? Date.now() : null;
    const REST_MS = 800;
    const resting = () => topSince !== null && Date.now() - topSince >= REST_MS;
    const onScroll = () => {
      if (window.scrollY > 0) topSince = null;
      else if (topSince === null) topSince = Date.now();
    };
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
    let gestureUp = 0;
    let lastCountedAt = 0;
    const PULL_PX = 80;
    const WHEEL_COOLDOWN_MS = 350;
    const GESTURE_GAP_MS = 300;
    const onWheel = (e: WheelEvent) => {
      const now = Date.now();
      if (now - lastWheel > GESTURE_GAP_MS) gestureUp = 0;
      lastWheel = now;
      if (window.scrollY > 0 || !resting()) {
        gestureUp = 0;
        return;
      }
      const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
      if (px >= 0) return;
      if (now - lastCountedAt < WHEEL_COOLDOWN_MS) return;
      gestureUp += -px;
      if (gestureUp >= PULL_PX) {
        gestureUp = 0;
        lastCountedAt = now;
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
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(`egg-${due}`, day);
      } catch {}
      void find(due);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [find, createdAt]);

  // Unmissable Slowpoke: after 10 minutes idle (or returning to the tab after 10+ minutes away),
  // Slowpoke curls up snoozing in the corner and waits patiently until the player comes back!
  const wakeSlowpoke = useCallback(() => {
    setSlowpokeSnoozing((waiting) => {
      if (!waiting) return false;
      try {
        sessionStorage.setItem('egg-slowpoke', '1');
      } catch {}
      void find('slowpoke');
      return false;
    });
  }, [find]);

  useEffect(() => {
    const IDLE_MS = 3 * 60_000;
    let timer = 0;
    let lastActive = Date.now();
    let isSnoozing = false;
    let lastMovePos: { x: number; y: number } | null = null;

    const alreadyDone = () => {
      try {
        return !!sessionStorage.getItem('egg-slowpoke');
      } catch {
        return false;
      }
    };

    const startSnooze = () => {
      if (isSnoozing || alreadyDone()) return;
      isSnoozing = true;
      lastMovePos = null;
      setSlowpokeSnoozing(true);
    };

    const arm = () => {
      if (isSnoozing) {
        isSnoozing = false;
        wakeSlowpoke();
        return;
      }
      lastActive = Date.now();
      window.clearTimeout(timer);
      if (alreadyDone()) return;
      timer = window.setTimeout(() => {
        if (document.visibilityState === 'visible') startSnooze();
      }, IDLE_MS);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isSnoozing) return;
      if (!lastMovePos) {
        lastMovePos = { x: e.clientX, y: e.clientY };
        return;
      }
      if (Math.hypot(e.clientX - lastMovePos.x, e.clientY - lastMovePos.y) >= 36) {
        isSnoozing = false;
        wakeSlowpoke();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (!isSnoozing && !alreadyDone() && Date.now() - lastActive >= IDLE_MS) {
        startSnooze();
      }
    };

    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    for (const ev of events) window.addEventListener(ev, arm, { passive: true });
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    arm();
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, arm);
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [wakeSlowpoke]);

  const pokeballMon = (pick: number) => {
    const idx = dataset.data;
    const all = idx?.ds.variants.filter((v) => v.img) ?? [];
    const v = all[Math.floor(pick * all.length)];
    const shiny = (pick * 997) % 1 < 0.05 && v?.hasShiny;
    return idx && v ? imageUrl(idx, v, !!shiny) : null;
  };
  const sprite = (dex: number) => {
    const idx = dataset.data;
    const v = idx?.ds.variants.find((x) => x.dex === dex && x.kind === 'base') ?? idx?.ds.variants.find((x) => x.dex === dex);
    return idx && v ? imageUrl(idx, v) : null;
  };
  const variantSprite = (key: string, fallbackDex: number) => {
    const idx = dataset.data;
    const v = idx?.variantByKey.get(key);
    return idx && v ? imageUrl(idx, v) : sprite(fallbackDex);
  };

  if (!effect && !slowpokeSnoozing && !cryQuizOpen && !birthIslandOpen && !mazeOpen && !johtoTrial && !sinnohDig && !sinnohCynthia && !sinnohDistortion && !sinnohSpearPillar && !unovaFerris && !unovaRoom && !unovaBattle && !unovaFarewell) return null;

  return (
    <>
      {unovaFerris && (
        <Suspense fallback={null}>
          <UnovaFerrisWheelSheet open mode={unovaFerris} onClose={() => setUnovaFerris(null)} />
        </Suspense>
      )}
      {unovaRoom && (
        <Suspense fallback={null}>
          <UnovaNsRoomSheet open mode={unovaRoom} onClose={() => setUnovaRoom(null)} />
        </Suspense>
      )}
      {unovaBattle && (
        <Suspense fallback={null}>
          <UnovaRotationBattleSheet open mode={unovaBattle} onClose={() => setUnovaBattle(null)} />
        </Suspense>
      )}
      {unovaFarewell && (
        <Suspense fallback={null}>
          <UnovaFarewellSheet open mode={unovaFarewell} onClose={() => setUnovaFarewell(null)} />
        </Suspense>
      )}
      {sinnohDig && (
        <Suspense fallback={null}>
          <SinnohUndergroundSheet open initialMode={sinnohDig} onClose={() => setSinnohDig(null)} />
        </Suspense>
      )}
      {sinnohCynthia && (
        <Suspense fallback={null}>
          <CynthiaBattleSheet open mode={sinnohCynthia} onClose={() => setSinnohCynthia(null)} />
        </Suspense>
      )}
      {sinnohDistortion && (
        <Suspense fallback={null}>
          <SinnohDistortionSheet open mode={sinnohDistortion} onClose={() => setSinnohDistortion(null)} />
        </Suspense>
      )}
      {sinnohSpearPillar && (
        <Suspense fallback={null}>
          <SinnohSpearPillarSheet open mode={sinnohSpearPillar} onClose={() => setSinnohSpearPillar(null)} />
        </Suspense>
      )}
      {johtoTrial && (
        <Suspense fallback={null}>
          <JohtoTrialSheet open mode={johtoTrial} onClose={() => setJohtoTrial(null)} />
        </Suspense>
      )}
      {cryQuizOpen && (
        <Suspense fallback={null}>
          <CryQuizSheet open={cryQuizOpen} onClose={() => setCryQuizOpen(false)} />
        </Suspense>
      )}
      {birthIslandOpen && (
        <Suspense fallback={null}>
          <BirthIslandSheet open={birthIslandOpen} onClose={() => setBirthIslandOpen(false)} />
        </Suspense>
      )}
      {mazeOpen && (
        <Suspense fallback={null}>
          <ViridianMazeSheet open={mazeOpen} onClose={() => setMazeOpen(false)} />
        </Suspense>
      )}
      {/* Unmissable snoozing Slowpoke waiting quietly in the corner until the player comes back */}
      {slowpokeSnoozing && !effect && (
        <button
          type="button"
          onClick={wakeSlowpoke}
          aria-label="Slowpoke"
          className="fixed bottom-20 right-4 z-[95] flex flex-col items-center rounded-full p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky"
        >
          <span className="pointer-events-none relative mb-0.5 block h-8 w-16" aria-hidden="true">
            <span className="egg-zzz absolute bottom-0 left-5 text-sm font-black text-pink-400 drop-shadow">Z</span>
            <span className="egg-zzz absolute bottom-0 left-8 text-xs font-black text-pink-300 drop-shadow" style={{ animationDelay: '0.8s' }}>z</span>
            <span className="egg-zzz absolute bottom-0 left-11 text-[10px] font-black text-pink-200 drop-shadow" style={{ animationDelay: '1.6s' }}>z</span>
          </span>
          {sprite(79) ? (
            <img src={sprite(79)!} alt="" className="egg-snooze-bob h-20 w-20 object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)]" />
          ) : (
            <span className="egg-snooze-bob text-5xl">🥱</span>
          )}
        </button>
      )}

      {effect && (
        <div key={effect.id} className="pointer-events-none fixed inset-0 z-[100] overflow-hidden" aria-hidden="true">
          {/* Arceus: rotating golden god-rays, expanding halo ring, celestial descent */}
          {effect.e === 'gold' && (
            <>
              <div className="egg-gold absolute inset-0" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="egg-rays absolute h-[140vmax] w-[140vmax] rounded-full" />
                <div className="egg-halo-ring absolute h-48 w-48 rounded-full border-4 border-amber-200/80 shadow-[0_0_40px_rgba(251,191,36,0.85)]" />
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <span
                    key={i}
                    className="egg-sparkle-pop absolute text-2xl text-amber-100 drop-shadow-[0_0_10px_rgba(251,191,36,0.95)]"
                    style={{
                      left: `${18 + ((i * 19) % 66)}%`,
                      top: `${22 + ((i * 23) % 52)}%`,
                      animationDelay: `${0.15 + i * 0.18}s`,
                    }}
                  >
                    ✦
                  </span>
                ))}
                {sprite(493) && (
                  <img
                    src={sprite(493)!}
                    alt=""
                    className="egg-alpha relative h-72 w-72 object-contain drop-shadow-[0_0_36px_rgba(255,215,90,0.95)]"
                  />
                )}
              </div>
            </>
          )}

          {/* Rotom: electric flash + crackling SVG lightning bolts + 3-layer plasma zip */}
          {effect.e === 'rotom' && (
            <div className="absolute inset-0">
              <div className="egg-rotom-flash absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(56,189,248,0.45),rgba(249,115,22,0.22)_50%,transparent_80%)]" />
              <svg className="egg-bolt absolute left-[12%] top-[14%] h-40 w-40 text-cyan-300 drop-shadow-[0_0_12px_rgba(56,189,248,0.95)]" viewBox="0 0 64 64" fill="none">
                <path d="M36 4L14 34h16l-6 26 26-34H34L36 4Z" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" fill="rgba(255,255,255,0.45)" />
              </svg>
              <svg className="egg-bolt absolute right-[10%] top-[52%] h-36 w-36 text-orange-400 drop-shadow-[0_0_12px_rgba(249,115,22,0.95)]" style={{ animationDelay: '0.35s' }} viewBox="0 0 64 64" fill="none">
                <path d="M38 6L16 32h14l-8 26 28-32H34L38 6Z" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" fill="rgba(255,237,213,0.4)" />
              </svg>
              {[0.14, 0.07, 0].map((delay, idxTrail) => {
                const isMain = idxTrail === 2;
                return sprite(479) ? (
                  <img
                    key={delay}
                    src={sprite(479)!}
                    alt=""
                    style={{ animationDelay: `${delay}s` }}
                    className={`egg-rotom-zip absolute left-0 top-0 h-28 w-28 object-contain ${
                      isMain
                        ? 'drop-shadow-[0_0_18px_rgba(255,140,40,0.95)]'
                        : idxTrail === 1
                          ? 'opacity-45 brightness-150 saturate-200 drop-shadow-[0_0_16px_rgba(56,189,248,0.9)]'
                          : 'opacity-25 brightness-150 hue-rotate-180'
                    }`}
                  />
                ) : isMain ? (
                  <span key={delay} className="egg-rotom-zip absolute left-0 top-0 text-6xl">⚡</span>
                ) : null;
              })}
            </div>
          )}

          {/* Mr. Mime: invisible shimmering glass wall + mirrored reflection + expanding glass-tap ripples */}
          {effect.e === 'mirror' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="egg-wall relative h-[64vh] w-2 rounded-full bg-gradient-to-b from-transparent via-cyan-200/80 to-transparent shadow-[0_0_24px_rgba(125,211,252,0.8)]" />
              <span
                className="egg-ripple absolute h-20 w-20 rounded-full border-2 border-cyan-200/85"
                style={{ animationDelay: '0.85s' }}
              />
              <span
                className="egg-ripple absolute h-20 w-20 rounded-full border-2 border-pink-200/80"
                style={{ animationDelay: '1.75s' }}
              />
              {sprite(122) && (
                <>
                  <img src={sprite(122)!} alt="" className="egg-mime-l absolute mr-36 h-36 w-36 object-contain drop-shadow-lg" />
                  <img src={sprite(122)!} alt="" className="egg-mime-r absolute ml-36 h-36 w-36 object-contain drop-shadow-lg" />
                </>
              )}
            </div>
          )}

          {/* Slowpoke: iconic 1-second delayed "?" + expanding pink psychic yawn wave + waddling walk */}
          {effect.e === 'slowpoke' && (
            <div className="absolute inset-x-0 bottom-24">
              <div className="egg-slow-stroll relative inline-flex items-end">
                <span className="egg-qmark absolute -top-9 left-1/2 -translate-x-1/2 rounded-full bg-pink-500 px-3 py-0.5 text-2xl font-black text-white shadow-lg">
                  ?
                </span>
                <span className="egg-yawn-wave absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-pink-300/75 bg-pink-400/15" />
                {sprite(79) ? (
                  <img src={sprite(79)!} alt="" className="relative h-32 w-32 object-contain drop-shadow-lg" />
                ) : (
                  <span className="relative text-6xl">🥱</span>
                )}
              </div>
            </div>
          )}

          {/* Shedinja: hushed twilight veil, glowing golden halo lighting up above head, rising soul wisps */}
          {effect.e === 'shedinja' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[#0d1024]/70" />
              <div className="absolute inset-0 flex items-center justify-center">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <span
                    key={i}
                    className="egg-wisp absolute h-4 w-4 rounded-full bg-cyan-200/75 blur-[2px]"
                    style={{
                      left: `${34 + i * 6.5}%`,
                      top: `${54 + (i % 3) * 8}%`,
                      animationDelay: `${0.3 + i * 0.28}s`,
                      ['--dx' as string]: `${(i % 2 === 0 ? 1 : -1) * (16 + i * 4)}px`,
                    }}
                  />
                ))}
                <div className="egg-shedinja relative flex flex-col items-center">
                  <span className="egg-halo-glow mb-1 block h-4 w-20 rounded-full border-4 border-amber-200 shadow-[0_0_24px_rgba(253,224,71,0.95)]" />
                  {sprite(292) && (
                    <img src={sprite(292)!} alt="" className="h-44 w-44 object-contain drop-shadow-[0_0_22px_rgba(253,224,71,0.45)]" />
                  )}
                </div>
              </div>
            </>
          )}

          {/* Delibird & Snow */}
          {effect.e === 'snow' && (
            <>
              {Array.from({ length: 48 }, (_, i) => (
                <span
                  key={i}
                  className="egg-snow absolute top-0 rounded-full bg-white shadow"
                  style={{
                    left: `${(i * 29) % 100}%`,
                    width: `${4 + (i % 4) * 2}px`,
                    height: `${4 + (i % 4) * 2}px`,
                    animationDelay: `${(i % 12) * 0.25}s`,
                    ['--fall' as string]: `${3.2 + (i % 5) * 0.45}s`,
                  }}
                />
              ))}
              <div className="absolute inset-x-0 top-1/4">
                {sprite(225) && <img src={sprite(225)!} alt="" className="egg-delibird h-32 w-32 object-contain drop-shadow-lg" />}
              </div>
            </>
          )}

          {/* Halloween Gastly swarm */}
          {effect.e === 'ghosts' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[#220a33]/65" />
              {[12, 34, 58, 82].map((left, i) => (
                <span key={left} className="absolute bottom-10" style={{ left: `${left}%` }}>
                  {sprite(92) && (
                    <img
                      src={sprite(92)!}
                      alt=""
                      className="egg-float h-28 w-28 object-contain drop-shadow-[0_0_18px_rgba(168,85,247,0.75)]"
                      style={{ animationDelay: `${i * 0.35}s` }}
                    />
                  )}
                </span>
              ))}
            </>
          )}

          {/* MissingNo. glitch scanlines + 4 TOKIYA artworks scattered visibly across the screen + pixel-art L-block */}
          {effect.e === 'glitch' && (
            <div className="egg-glitch absolute inset-0">
              <div className="absolute inset-0 bg-[#090712]/55" />
              <div className="absolute inset-0 bg-[repeating-linear-gradient(0deg,rgb(0_0_0/0.22)_0_2px,transparent_2px_5px)] mix-blend-difference" />
              <div className="egg-glitch-band absolute inset-x-0 h-8 bg-teal-400/30 mix-blend-screen" />
              <div className="egg-glitch-band absolute inset-x-0 h-5 bg-fuchsia-500/30 mix-blend-screen" style={{ animationDelay: '0.35s' }} />
              <div className="egg-glitch-band absolute inset-x-0 h-3 bg-orange-400/35 mix-blend-screen" style={{ animationDelay: '0.72s' }} />

              {/* All 4 official TOKIYA artworks actively roaming & glitch-teleporting around the viewport */}
              {[
                {
                  src: '/icons/team-missingno.png',
                  anim: 'egg-missingno-roam-a',
                  pos: 'left-[2%] top-[6%] sm:left-[7%] sm:top-[8%] h-32 w-32 sm:h-48 sm:w-48 md:h-56 md:w-56',
                  glow: '[filter:drop-shadow(-6px_0_0_rgba(45,212,191,0.85))_drop-shadow(6px_0_0_rgba(232,121,249,0.85))]',
                  delay: '0.04s',
                },
                {
                  src: '/icons/team-missingno-spectre.png',
                  anim: 'egg-missingno-roam-b',
                  pos: 'right-[2%] top-[8%] sm:right-[7%] sm:top-[9%] h-32 w-32 sm:h-48 sm:w-48 md:h-56 md:w-56',
                  glow: '[filter:drop-shadow(-6px_0_0_rgba(168,85,247,0.85))_drop-shadow(6px_0_0_rgba(249,115,22,0.85))]',
                  delay: '0.16s',
                },
                {
                  src: '/icons/team-missingno-kabutops.png',
                  anim: 'egg-missingno-roam-c',
                  pos: 'left-[2%] bottom-[10%] sm:left-[8%] sm:bottom-[9%] h-32 w-32 sm:h-48 sm:w-48 md:h-56 md:w-56',
                  glow: '[filter:drop-shadow(-6px_0_0_rgba(45,212,191,0.85))_drop-shadow(6px_0_0_rgba(232,121,249,0.85))]',
                  delay: '0.28s',
                },
                {
                  src: '/icons/team-missingno-ptera.png',
                  anim: 'egg-missingno-roam-d',
                  pos: 'right-[2%] bottom-[8%] sm:right-[7%] sm:bottom-[8%] h-36 w-36 sm:h-52 sm:w-52 md:h-60 md:w-60',
                  glow: '[filter:drop-shadow(-6px_0_0_rgba(168,85,247,0.85))_drop-shadow(6px_0_0_rgba(249,115,22,0.85))]',
                  delay: '0.40s',
                },
              ].map((f) => (
                <img
                  key={f.src}
                  src={f.src}
                  alt=""
                  style={{ animationDelay: f.delay }}
                  className={`${f.anim} pointer-events-none absolute object-contain ${f.pos} ${f.glow}`}
                />
              ))}

              {/* Scattered corrupt VRAM hex fragments & RGB pixel bars */}
              {[
                { text: '0x8F · ERR_000', pos: 'left-[4%] top-[33%] sm:left-[12%] sm:top-[36%] inline-block', tone: 'bg-teal-300 text-zinc-950 shadow-[2px_2px_0_#e879f9]', delay: '0.18s' },
                { text: 'ITEM#6 ×128', pos: 'right-[4%] top-[36%] sm:right-[11%] sm:top-[40%] inline-block', tone: 'bg-fuchsia-400 text-zinc-950 shadow-[2px_2px_0_#2dd4bf]', delay: '0.42s' },
                { text: 'VRAM_CORRUPT', pos: 'left-[8%] bottom-[34%] sm:left-[14%] hidden sm:inline-block', tone: 'bg-purple-400 text-zinc-950 shadow-[2px_2px_0_#f97316]', delay: '0.62s' },
                { text: 'BIRD / NORMAL', pos: 'right-[6%] bottom-[35%] sm:right-[13%] hidden sm:inline-block', tone: 'bg-orange-400 text-zinc-950 shadow-[2px_2px_0_#a855f7]', delay: '0.30s' },
              ].map((tag) => (
                <span
                  key={tag.text}
                  style={{ animationDelay: tag.delay }}
                  className={`egg-missingno-hex pointer-events-none absolute border border-zinc-950 px-1.5 py-0.5 font-mono text-[10px] font-black tracking-wider sm:px-2 sm:text-xs ${tag.pos} ${tag.tone}`}
                >
                  {tag.text}
                </span>
              ))}

              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <div className="egg-missingno relative flex flex-col items-center">
                  <img
                    src="/icons/missingno.png"
                    alt=""
                    style={{ imageRendering: 'pixelated' }}
                    className="relative h-44 w-auto sm:h-56 [filter:drop-shadow(-6px_0_0_rgba(45,212,191,0.85))_drop-shadow(6px_0_0_rgba(232,121,249,0.85))]"
                  />
                  <span className="relative mt-3 border-2 border-zinc-900 bg-[#ccfbf1] px-3 py-0.5 font-mono text-sm font-black tracking-widest text-[#0b0d12] shadow-[3px_3px_0_#e879f9,-2px_-2px_0_#2dd4bf]">
                    MISSINGNO. #000 · Lv.80 · ×128
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Gengar: deep purple blackout -> glowing crimson eyes & jagged grin in the dark -> spectral lunge! */}
          {effect.e === 'gengar' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[#120420]/85" />
              <div className="absolute inset-0 flex items-center justify-center">
                <svg className="egg-gengar-eyes absolute h-44 w-56 drop-shadow-[0_0_16px_rgba(239,68,68,0.95)]" viewBox="0 0 200 140" fill="none">
                  {/* Menacing slanted crimson eyes */}
                  <path d="M26 36 L82 54 C74 70 46 72 26 36 Z" fill="#ef4444" />
                  <path d="M174 36 L118 54 C126 70 154 72 174 36 Z" fill="#ef4444" />
                  <circle cx="58" cy="54" r="3.5" fill="#180520" />
                  <circle cx="142" cy="54" r="3.5" fill="#180520" />
                  {/* Wide mischievous white grin */}
                  <path d="M36 86 Q100 128 164 86 Q100 104 36 86 Z" fill="#f8fafc" stroke="#180520" strokeWidth="2.5" />
                  <path d="M62 94 L62 108 M84 98 L84 114 M100 100 L100 116 M116 98 L116 114 M138 94 L138 108" stroke="#180520" strokeWidth="2.5" />
                </svg>
                {sprite(94) ? (
                  <img
                    src={sprite(94)!}
                    alt=""
                    className="egg-gengar-lunge relative h-48 w-48 object-contain drop-shadow-[0_0_32px_rgba(168,85,247,0.95)]"
                  />
                ) : (
                  <span className="egg-gengar-lunge relative text-7xl">👻</span>
                )}
              </div>
            </>
          )}

          {/* Kecleon: optical camouflage scan reveal & re-cloak */}
          {effect.e === 'kecleon' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="relative flex h-48 w-48 items-center justify-center">
                {sprite(352) ? (
                  <img
                    src={sprite(352)!}
                    alt=""
                    className="egg-kecleon-cloak h-44 w-44 object-contain drop-shadow-[0_0_20px_rgba(244,63,94,0.65)]"
                  />
                ) : (
                  <span className="egg-kecleon-cloak text-7xl">🦎</span>
                )}
                <span className="egg-scan-bar absolute inset-x-0 h-1.5 rounded-full bg-gradient-to-r from-transparent via-rose-400 to-transparent shadow-[0_0_16px_rgba(244,63,94,0.95)]" />
              </div>
            </div>
          )}

          {/* Poké Ball wobble & pop-out */}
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
              {pokeballMon(effect.pick) && <img src={pokeballMon(effect.pick)!} alt="" className="egg-out absolute h-36 w-36 object-contain drop-shadow-lg" />}
            </div>
          )}

          {/* Mew: iridescent pink psychic bubble floating playfully + trailing stars */}
          {effect.e === 'mew' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="egg-mew-arc relative flex h-44 w-44 items-center justify-center rounded-full border-2 border-pink-200/80 bg-[radial-gradient(circle_at_30%_28%,rgba(255,255,255,0.65),rgba(244,114,182,0.22)_52%,rgba(192,132,252,0.30)_100%)] shadow-[0_0_36px_rgba(244,114,182,0.65)]">
                {sprite(151) ? (
                  <img src={sprite(151)!} alt="" className="h-32 w-32 object-contain drop-shadow-[0_0_16px_rgba(244,114,182,0.75)]" />
                ) : (
                  <span className="text-6xl">🩷</span>
                )}
                <span className="egg-sparkle-pop absolute -right-4 top-2 text-2xl text-pink-200" style={{ animationDelay: '0.4s' }}>✦</span>
                <span className="egg-sparkle-pop absolute -left-5 bottom-4 text-xl text-amber-200" style={{ animationDelay: '1.1s' }}>✦</span>
                <span className="egg-sparkle-pop absolute right-4 -bottom-4 text-lg text-pink-300" style={{ animationDelay: '1.8s' }}>✦</span>
              </div>
            </div>
          )}

          {/* Magikarp: 3-hop squash-and-stretch Splash + blue water droplets on each landing */}
          {effect.e === 'magikarp' && (
            <div className="absolute inset-x-0 bottom-20 flex justify-center">
              <div className="relative flex items-end justify-center">
                {[
                  { left: '-28vw', delay: '0.24s' },
                  { left: '0vw', delay: '1.05s' },
                  { left: '30vw', delay: '1.9s' },
                ].map((spot, si) =>
                  [-34, -12, 14, 34].map((dx, di) => (
                    <span
                      key={`${si}-${di}`}
                      className="egg-drop absolute bottom-2 h-3 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]"
                      style={{
                        left: `calc(50% + ${spot.left})`,
                        animationDelay: spot.delay,
                        ['--dx' as string]: `${dx}px`,
                        ['--dy' as string]: `${-54 - (di % 2) * 28}px`,
                      }}
                    />
                  )),
                )}
                {sprite(129) ? (
                  <img src={sprite(129)!} alt="" className="egg-karp-hop h-32 w-32 object-contain drop-shadow-lg" />
                ) : (
                  <span className="egg-karp-hop text-6xl">🐟</span>
                )}
              </div>
            </div>
          )}

          {/* Ditto ("Oh ?"): Pokémon GO purple transformation veil (disguised Pokémon if known -> flash -> smiling Ditto) */}
          {effect.e === 'ditto' && (() => {
            const disguiseDex = effect.detail ? Number(effect.detail) : 0;
            const disguiseSrc = disguiseDex && disguiseDex !== 132 ? sprite(disguiseDex) : null;
            return (
              <>
                <div className="egg-dark absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(192,132,252,0.75),rgba(88,28,135,0.88)_65%,rgba(30,10,50,0.92)_100%)]" />
                <div className="egg-ditto-flash absolute inset-0 bg-white" />
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  {disguiseSrc && (
                    <img src={disguiseSrc} alt="" className="egg-evo-before absolute h-40 w-40 object-contain" />
                  )}
                  <span className={`egg-ditto-oh absolute select-none text-7xl font-black tracking-tight text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.45)] sm:text-8xl ${disguiseSrc ? 'top-[18%]' : ''}`}>
                    Oh ?
                  </span>
                  <div className="egg-ditto-pop relative flex flex-col items-center">
                    {sprite(132) ? (
                      <img src={sprite(132)!} alt="" className="h-44 w-44 object-contain drop-shadow-[0_0_28px_rgba(232,121,249,0.95)]" />
                    ) : (
                      <span className="text-7xl">🟣</span>
                    )}
                  </div>
                </div>
              </>
            );
          })()}

          {/* Inkay ("La tête en bas"): app flips 180°, Malamar emerges in psychic aura */}
          {effect.e === 'inkay' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(168,85,247,0.35),rgba(15,23,42,0.58)_70%)]" />
              <div className="absolute inset-0 flex items-center justify-center">
                {sprite(687) ? (
                  <img
                    src={sprite(687)!}
                    alt=""
                    className="egg-malamar h-48 w-48 object-contain drop-shadow-[0_0_32px_rgba(232,121,249,0.9)]"
                  />
                ) : (
                  <span className="egg-malamar text-7xl">🦑</span>
                )}
              </div>
            </>
          )}

          {/* Jigglypuff ("Micro-feutre"): real anime lullaby + floating music notes + animated SVG black-marker scribbles + puffy Jigglypuff */}
          {effect.e === 'jigglypuff' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[#3b1c4a]/45" style={{ ['--egg-dur' as string]: '7.4s' }} />
              {[
                { ch: '♪', left: '14%', delay: '0.15s', dx: '22px' },
                { ch: '♫', left: '34%', delay: '0.85s', dx: '-18px' },
                { ch: '♪', left: '62%', delay: '1.45s', dx: '26px' },
                { ch: '♫', left: '80%', delay: '2.2s', dx: '-24px' },
                { ch: '♪', left: '24%', delay: '3.05s', dx: '20px' },
                { ch: '♫', left: '52%', delay: '3.85s', dx: '-20px' },
                { ch: '♪', left: '74%', delay: '4.6s', dx: '18px' },
              ].map((n, ni) => (
                <span
                  key={ni}
                  className="egg-note absolute bottom-1/3 text-4xl font-black text-pink-200 drop-shadow-[0_2px_10px_rgba(244,114,182,0.9)]"
                  style={{ left: n.left, animationDelay: n.delay, ['--dx' as string]: n.dx }}
                >
                  {n.ch}
                </span>
              ))}
              {/* Iconic anime black-marker scribbles drawn across the screen */}
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 400" preserveAspectRatio="xMidYMid meet" fill="none">
                {/* Cheek spiral */}
                <path
                  className="egg-scribble"
                  d="M115 170 C115 154 137 154 137 170 C137 188 106 188 106 168 C106 144 148 144 148 172 C148 198 96 198 96 166"
                  stroke="#18181b"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                {/* Curly anime mustache */}
                <path
                  className="egg-scribble"
                  style={{ animationDelay: '0.3s' }}
                  d="M200 225 C182 206 156 212 146 226 C138 236 122 232 126 218 M200 225 C218 206 244 212 254 226 C262 236 278 232 274 218"
                  stroke="#18181b"
                  strokeWidth="7"
                  strokeLinecap="round"
                />
                {/* Cheek glasses loop */}
                <path
                  className="egg-scribble"
                  style={{ animationDelay: '0.55s' }}
                  d="M260 155 C282 148 298 164 290 182 C282 198 256 194 254 176 C252 162 264 152 278 156"
                  stroke="#18181b"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-x-0 bottom-20 flex justify-center">
                {sprite(39) ? (
                  <img src={sprite(39)!} alt="" className="egg-puff h-36 w-36 object-contain drop-shadow-[0_0_20px_rgba(244,114,182,0.85)]" />
                ) : (
                  <span className="egg-puff text-7xl">🎤</span>
                )}
              </div>
            </>
          )}

          {/* Eevee Brothers: rainbow orbit ring (`ring`) OR targeted evolution sequence for a specific Eevee nickname */}
          {effect.e === 'eevee' && (() => {
            if (effect.detail === 'ring') {
              return (
                <>
                  <div className="egg-dark absolute inset-0 bg-[#0b132b]/55" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="egg-eevee-orbit relative flex h-72 w-72 items-center justify-center sm:h-80 sm:w-80">
                      {EEVEE_LIST.map((evo, i) => {
                        const angle = (i / EEVEE_LIST.length) * Math.PI * 2 - Math.PI / 2;
                        const r = 122;
                        const x = Math.cos(angle) * r;
                        const y = Math.sin(angle) * r;
                        const src = sprite(evo.dex);
                        return (
                          <span
                            key={evo.dex}
                            className="absolute flex h-16 w-16 items-center justify-center rounded-full"
                            style={{
                              transform: `translate(${x}px, ${y}px)`,
                              boxShadow: `0 0 22px ${evo.color}`,
                              background: `${evo.color}28`,
                            }}
                          >
                            {src && <img src={src} alt="" className="egg-eevee-counter h-16 w-16 object-contain" />}
                          </span>
                        );
                      })}
                    </div>
                    {sprite(133) && (
                      <img
                        src={sprite(133)!}
                        alt=""
                        className="egg-alpha absolute h-32 w-32 object-contain drop-shadow-[0_0_24px_rgba(251,191,36,0.9)]"
                      />
                    )}
                  </div>
                </>
              );
            }
            const target = (effect.detail ? EEVEE_NICKNAMES[effect.detail] : undefined) ?? EEVEE_LIST[Math.floor(effect.pick * EEVEE_LIST.length)]!;
            return (
              <>
                <div
                  className="egg-dark absolute inset-0"
                  style={{ background: `radial-gradient(circle at 50% 48%, ${target.color}48, rgba(9,16,38,0.82) 68%)` }}
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  {/* Type-tinted shockwave ring & white evolution flash */}
                  <span
                    className="egg-evo-ring absolute h-40 w-40 rounded-full border-4"
                    style={{ borderColor: target.color, boxShadow: `0 0 36px ${target.glow}` }}
                  />
                  <span
                    className="egg-evo-flash absolute h-56 w-56 rounded-full"
                    style={{ background: `radial-gradient(circle, #ffffff 30%, ${target.color} 72%, transparent 100%)` }}
                  />
                  {/* Sparkle burst around the evolved Eeveelution */}
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
                    const angle = (i / 8) * Math.PI * 2;
                    const dist = 104 + (i % 2) * 28;
                    return (
                      <span
                        key={i}
                        className="egg-sparkle-pop absolute text-2xl"
                        style={{
                          color: i % 2 === 0 ? '#ffffff' : target.color,
                          marginLeft: `${Math.round(Math.cos(angle) * dist)}px`,
                          marginTop: `${Math.round(Math.sin(angle) * dist)}px`,
                          animationDelay: `${1.85 + (i % 4) * 0.14}s`,
                          textShadow: `0 0 12px ${target.glow}`,
                        }}
                      >
                        ✦
                      </span>
                    );
                  })}
                  {/* Stage 1: Eevee glowing before evolution */}
                  {sprite(133) && (
                    <img
                      src={sprite(133)!}
                      alt=""
                      className="egg-evo-before absolute h-40 w-40 object-contain"
                    />
                  )}
                  {/* Stage 2: Target Eeveelution emerging in its type aura */}
                  {sprite(target.dex) && (
                    <img
                      src={sprite(target.dex)!}
                      alt=""
                      className="egg-evo-after absolute h-52 w-52 object-contain"
                      style={{ ['--evo-glow' as string]: target.glow }}
                    />
                  )}
                </div>
              </>
            );
          })()}

          {/* Electrode ("Destruction !"): swells crimson & shakes -> blinding flash -> shockwave + cartoon smoke clouds! */}
          {effect.e === 'electrode' && (
            <>
              <div className="egg-boom-flash absolute inset-0 bg-white" />
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="egg-evo-ring absolute h-40 w-40 rounded-full border-4 border-orange-400 shadow-[0_0_40px_rgba(249,115,22,0.95)]" />
                {[
                  { dx: '-90px', dy: '-70px', sz: 'h-24 w-24' },
                  { dx: '92px', dy: '-60px', sz: 'h-28 w-28' },
                  { dx: '-108px', dy: '44px', sz: 'h-28 w-28' },
                  { dx: '100px', dy: '56px', sz: 'h-24 w-24' },
                  { dx: '0px', dy: '-96px', sz: 'h-32 w-32' },
                  { dx: '0px', dy: '20px', sz: 'h-36 w-36' },
                ].map((p, pi) => (
                  <span
                    key={pi}
                    className={`egg-smoke absolute rounded-full bg-zinc-700/85 blur-[4px] ${p.sz}`}
                    style={{ ['--dx' as string]: p.dx, ['--dy' as string]: p.dy }}
                  />
                ))}
                {sprite(effect.detail === '100' ? 100 : 101) ? (
                  <img src={sprite(effect.detail === '100' ? 100 : 101)!} alt="" className="egg-boom-charge relative h-44 w-44 object-contain" />
                ) : (
                  <span className="egg-boom-charge relative text-7xl">💥</span>
                )}
              </div>
            </>
          )}

          {/* Bidoof ("Le vrai Dieu"): dramatic heavenly beam + crowned Bidoof + NUNDO / GOD banner! */}
          {effect.e === 'bidoof' && (
            <>
              <div className="egg-gold absolute inset-0" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="egg-bidoof-beam absolute inset-y-0 w-56 bg-[linear-gradient(90deg,transparent,rgba(254,240,138,0.55)_35%,rgba(255,255,255,0.85)_50%,rgba(254,240,138,0.55)_65%,transparent)]" />
                <div className="egg-rays absolute h-[130vmax] w-[130vmax] rounded-full" />
                <div className="egg-bidoof-descend relative flex flex-col items-center">
                  <span className="mb-1 text-5xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)]">👑</span>
                  {sprite(399) ? (
                    <img src={sprite(399)!} alt="" className="h-48 w-48 object-contain drop-shadow-[0_0_36px_rgba(250,204,21,0.95)]" />
                  ) : (
                    <span className="text-7xl">🦫</span>
                  )}
                  <span className="mt-2 rounded-full border-2 border-amber-200 bg-amber-950/90 px-4 py-1 text-lg font-black tracking-wider text-amber-200 shadow-xl">
                    {effect.detail === 'hundo' ? '100% · DIEU KEUNOTOR' : '0% · NUNDO'}
                  </span>
                </div>
              </div>
            </>
          )}

          {/* Giratina ("Monde Distorsion"): dimensional crimson/violet rift tears open + Giratina Origin emerges! */}
          {effect.e === 'giratina' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(159,18,57,0.55),rgba(12,4,22,0.92)_70%)]" />
              <div className="absolute inset-0 flex items-center justify-center">
                <svg className="egg-rift absolute h-[76vh] w-64 drop-shadow-[0_0_32px_rgba(225,29,72,0.95)]" viewBox="0 0 120 320" fill="none">
                  <path d="M60 4 L78 72 L106 132 L86 196 L100 256 L60 316 L20 256 L34 196 L14 132 L42 72 Z" fill="#090312" stroke="#e11d48" strokeWidth="5" />
                  <path d="M60 22 L70 86 L86 146 L72 204 L80 256 L60 298 L40 256 L48 204 L34 146 L50 86 Z" fill="#1d0626" stroke="#fbbf24" strokeWidth="2.5" opacity="0.85" />
                </svg>
                {variantSprite('487.fORIGIN', 487) ? (
                  <img
                    src={variantSprite('487.fORIGIN', 487)!}
                    alt=""
                    className="egg-giratina relative h-64 w-64 object-contain drop-shadow-[0_0_36px_rgba(225,29,72,0.95)]"
                  />
                ) : (
                  <span className="egg-giratina relative text-7xl">🌌</span>
                )}
              </div>
            </>
          )}

          {/* Snorlax ("Pokéflûte"): heavy drop thud -> snooze -> real Poké Flute notes -> startled wake-up! */}
          {effect.e === 'snorlax' && (
            <>
              <div className="egg-dark absolute inset-0 bg-indigo-950/35" style={{ ['--egg-dur' as string]: '6.8s' }} />
              {[
                { ch: '♪', left: '20%', delay: '0.6s', dx: '26px' },
                { ch: '♫', left: '44%', delay: '1.35s', dx: '-18px' },
                { ch: '♪', left: '68%', delay: '2.1s', dx: '22px' },
                { ch: '♫', left: '28%', delay: '2.95s', dx: '-22px' },
                { ch: '♪', left: '56%', delay: '3.75s', dx: '20px' },
                { ch: '♫', left: '74%', delay: '4.45s', dx: '-16px' },
              ].map((n, ni) => (
                <span
                  key={ni}
                  className="egg-note absolute bottom-1/3 text-4xl font-black text-amber-300 drop-shadow-[0_2px_12px_rgba(251,191,36,0.95)]"
                  style={{ left: n.left, animationDelay: n.delay, ['--dx' as string]: n.dx }}
                >
                  {n.ch}
                </span>
              ))}
              <div className="absolute inset-x-0 bottom-16 flex justify-center">
                {sprite(143) ? (
                  <img src={sprite(143)!} alt="" className="egg-snorlax-drop h-56 w-56 object-contain drop-shadow-[0_14px_24px_rgba(0,0,0,0.55)]" />
                ) : (
                  <span className="egg-snorlax-drop text-8xl">💤</span>
                )}
              </div>
            </>
          )}

          {/* Gholdengo ("999 Pièces !"): spinning gold coins shower + Gholdengo surfs across screen! */}
          {effect.e === 'gholdengo' && (
            <>
              {Array.from({ length: 34 }, (_, i) => (
                <span
                  key={i}
                  className="egg-coin absolute top-0 flex h-6 w-6 items-center justify-center rounded-full border-2 border-amber-200 bg-amber-400 text-[11px] font-black text-amber-950 shadow-[0_0_10px_rgba(251,191,36,0.85)]"
                  style={{
                    left: `${(i * 31) % 96}%`,
                    animationDelay: `${(i % 10) * 0.14}s`,
                    ['--fall' as string]: `${2.0 + (i % 5) * 0.3}s`,
                    ['--dx' as string]: `${((i % 5) - 2) * 14}px`,
                  }}
                >
                  ¢
                </span>
              ))}
              <div className="absolute inset-x-0 top-1/3">
                {sprite(1000) ? (
                  <img src={sprite(1000)!} alt="" className="egg-surf h-40 w-40 object-contain drop-shadow-[0_0_24px_rgba(251,191,36,0.95)]" />
                ) : (
                  <span className="egg-surf text-7xl">🪙</span>
                )}
              </div>
            </>
          )}

          {/* Jirachi ("Fais un vœu"): Animata shooting stars night sky + golden wish sparkles + Jirachi awakens! */}
          {effect.e === 'jirachi' && (
            <div className="egg-dark absolute inset-0" style={{ ['--egg-dur' as string]: '4.8s' }}>
              <ShootingStars>
                <div className="flex h-full w-full items-center justify-center">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <span
                      key={i}
                      className="egg-sparkle-pop absolute text-2xl text-amber-200"
                      style={{
                        left: `${22 + ((i * 15) % 58)}%`,
                        top: `${26 + ((i * 19) % 44)}%`,
                        animationDelay: `${0.7 + i * 0.22}s`,
                      }}
                    >
                      ✦
                    </span>
                  ))}
                  {sprite(385) ? (
                    <img src={sprite(385)!} alt="" className="egg-jirachi relative h-44 w-44 object-contain drop-shadow-[0_0_32px_rgba(253,224,71,0.95)]" />
                  ) : (
                    <span className="egg-jirachi relative text-7xl">🌠</span>
                  )}
                </div>
              </ShootingStars>
            </div>
          )}

          {/* Mimikyu ("Sous le déguisement"): pitch black + eerie glowing eyes + shadow claws -> cute Mimikyu! */}
          {effect.e === 'mimikyu' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[#0b0612]/90" />
              <div className="absolute inset-0 flex items-center justify-center">
                {/* Eerie eyes + shadowy claws rising from below */}
                <svg className="egg-claws absolute h-64 w-64 drop-shadow-[0_0_24px_rgba(168,85,247,0.85)]" viewBox="0 0 200 200" fill="none">
                  <ellipse cx="78" cy="76" rx="7" ry="11" fill="#fde047" />
                  <ellipse cx="122" cy="76" rx="7" ry="11" fill="#fde047" />
                  <path d="M36 196 C40 144 62 122 72 108 C76 132 66 154 62 196 Z" fill="#1e0b2e" stroke="#a855f7" strokeWidth="2.5" />
                  <path d="M164 196 C160 144 138 122 128 108 C124 132 134 154 138 196 Z" fill="#1e0b2e" stroke="#a855f7" strokeWidth="2.5" />
                </svg>
                {sprite(778) ? (
                  <img src={sprite(778)!} alt="" className="egg-mimikyu-peek relative h-40 w-40 object-contain drop-shadow-[0_0_22px_rgba(192,132,252,0.8)]" />
                ) : (
                  <span className="egg-mimikyu-peek relative text-7xl">👻</span>
                )}
              </div>
            </>
          )}

          {/* Team GO Rocket: crimson R emblem flash + Meowth pop! */}
          {effect.e === 'rocket' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(220,38,38,0.45),rgba(14,11,19,0.86)_70%)]" />
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="egg-ditto-oh absolute select-none text-[11rem] font-black leading-none text-red-600 drop-shadow-[0_0_36px_rgba(220,38,38,0.95)]">
                  R
                </span>
                {sprite(52) && (
                  <img src={sprite(52)!} alt="" className="egg-ditto-pop relative h-40 w-40 object-contain drop-shadow-[0_0_26px_rgba(239,68,68,0.9)]" />
                )}
              </div>
            </>
          )}

          {/* Secret Cry Quiz ("Oreille absolue"): sonic rings + Kricketune & Chatot + musical notes */}
          {effect.e === 'cry_quiz' && (
            <>
              <div className="egg-dark absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(56,189,248,0.34),rgba(15,23,42,0.82)_70%)]" />
              <div className="absolute inset-0 flex items-center justify-center">
                {[0, 0.35, 0.7].map((delay) => (
                  <span
                    key={delay}
                    className="egg-ripple absolute h-32 w-32 rounded-full border-2 border-sky-300/80 shadow-[0_0_24px_rgba(56,189,248,0.65)]"
                    style={{ animationDelay: `${delay}s` }}
                  />
                ))}
                {['♪', '♫', '🎧', '♩', '♪', '♫'].map((n, i) => (
                  <span
                    key={i}
                    className="egg-note absolute text-2xl font-black text-amber-300 drop-shadow-[0_0_12px_rgba(251,191,36,0.9)]"
                    style={{
                      left: `${24 + i * 10}%`,
                      top: `${42 + (i % 2 ? -10 : 10)}%`,
                      animationDelay: `${i * 0.16}s`,
                    }}
                  >
                    {n}
                  </span>
                ))}
                <div className="egg-ditto-pop relative flex items-center gap-4">
                  {sprite(402) && (
                    <img src={sprite(402)!} alt="" className="h-32 w-32 object-contain drop-shadow-[0_0_22px_rgba(56,189,248,0.85)]" />
                  )}
                  {sprite(441) && (
                    <img src={sprite(441)!} alt="" className="h-28 w-28 object-contain drop-shadow-[0_0_22px_rgba(251,191,36,0.85)]" />
                  )}
                </div>
              </div>
            </>
          )}

          {/* Caterpie ("Chenipan a faim"): the screen becomes a leaf that a Caterpie eats in a spiral, then the leaf falls away */}
          {effect.e === 'caterpie' && (
            <>
              <CaterpieMunch />
              <div className="cat-munch-chip pointer-events-none absolute inset-x-0 bottom-[16%] flex justify-center">
                <span className="rounded-full border border-[#9bbc0f]/70 bg-[#0f380f]/90 px-3.5 py-1 font-mono text-xs font-black tracking-widest text-[#e0f8a8] shadow-[0_0_20px_rgba(155,188,15,0.7)]">
                  🍃 FORÊT DE JADE · #010 🍃
                </span>
              </div>
            </>
          )}

          {/* Deoxys ("Île Aurore"): FNAF 2 Foxy-style full-face lunge jumpscare -> cosmic DNA helix + all 4 Formes! */}
          {effect.e === 'deoxys' && (() => {
            const isDarkNow = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
            const suf = isDarkNow ? '' : '-shiny';
            const strandA = isDarkNow ? '#ea580c' : '#eab308';
            const strandB = isDarkNow ? '#38bdf8' : '#10b981';
            const glowA = isDarkNow ? 'rgba(234,88,12,0.85)' : 'rgba(234,179,8,0.85)';
            const glowB = isDarkNow ? 'rgba(56,189,248,0.85)' : 'rgba(16,185,129,0.85)';
            return (
              <>
                {/* Act 1 (0–1.45s): Pitch-black hallway + horror strobe + Deoxys Attack lunging straight at your face like Foxy in FNAF 2! */}
                <div className="egg-deoxys-strobe absolute inset-0" />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                  <img
                    src={`/icons/team-deoxys-attack${suf}.png`}
                    alt=""
                    style={{ filter: `drop-shadow(0 0 36px #ef4444) drop-shadow(0 0 18px ${glowA})` }}
                    className="egg-deoxys-jumpscare h-[56vmin] w-[56vmin] object-contain"
                  />
                </div>

                {/* Act 2 (1.35–5.4s): Cosmic Aurora Borealis + DNA Double-Helix + all 4 Deoxys Formes in Birth Island constellation! */}
                <div
                  className="egg-deoxys-reveal-bg absolute inset-0"
                  style={{
                    background: isDarkNow
                      ? 'radial-gradient(ellipse at 50% 44%, rgba(14,79,99,0.74), rgba(154,52,18,0.44) 48%, rgba(5,8,16,0.92) 82%)'
                      : 'radial-gradient(ellipse at 50% 44%, rgba(16,185,129,0.60), rgba(234,179,8,0.36) 48%, rgba(6,36,28,0.88) 82%)',
                  }}
                />
                <svg
                  className="egg-deoxys-helix pointer-events-none absolute inset-0 h-full w-full opacity-55"
                  style={{ animationDelay: '1.35s' }}
                  viewBox="0 0 800 600"
                  preserveAspectRatio="none"
                >
                  <path d="M-40,260 Q100,120 240,260 T520,260 T840,260" fill="none" stroke={strandA} strokeWidth="6" strokeLinecap="round" />
                  <path d="M-40,340 Q100,480 240,340 T520,340 T840,340" fill="none" stroke={strandB} strokeWidth="6" strokeLinecap="round" />
                  {[80, 160, 240, 320, 400, 480, 560, 640, 720].map((x) => (
                    <line key={x} x1={x} y1="220" x2={x} y2="380" stroke="#c084fc" strokeWidth="2.5" strokeDasharray="6 6" opacity="0.55" />
                  ))}
                </svg>

                <div className="absolute inset-0 flex items-center justify-center">
                  <span
                    className="egg-halo-ring absolute h-40 w-40 rounded-full border-4 border-purple-300/90"
                    style={{ animationDelay: '1.35s', boxShadow: `0 0 42px ${glowA}, 0 0 72px ${glowB}` }}
                  />
                </div>

                {/* Triangle Constellation of Attaque, Défense & Vitesse orbiting Center Normale */}
                <img
                  src={`/icons/team-deoxys-attack${suf}.png`}
                  alt=""
                  style={{ animationDelay: '1.48s', filter: `drop-shadow(0 0 22px ${glowA})` }}
                  className="egg-deoxys-orbit pointer-events-none absolute left-[4%] top-[8%] h-28 w-28 object-contain sm:left-[12%] sm:top-[10%] sm:h-44 sm:w-44"
                />
                <img
                  src={`/icons/team-deoxys-defense${suf}.png`}
                  alt=""
                  style={{ animationDelay: '1.62s', filter: `drop-shadow(0 0 22px ${glowB})` }}
                  className="egg-deoxys-orbit pointer-events-none absolute right-[4%] top-[8%] h-28 w-28 object-contain sm:right-[12%] sm:top-[10%] sm:h-44 sm:w-44"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-[7%] flex justify-center">
                  <img
                    src={`/icons/team-deoxys-speed${suf}.png`}
                    alt=""
                    style={{ animationDelay: '1.76s', filter: `drop-shadow(0 0 24px ${glowA})` }}
                    className="egg-deoxys-orbit h-28 w-28 object-contain sm:h-44 sm:w-44"
                  />
                </div>

                {/* Centerpiece: Deoxys Normal Forme + Chest Crystal Core */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pb-8">
                  <img
                    src={`/icons/team-deoxys-normal${suf}.png`}
                    alt=""
                    style={{ animationDelay: '1.38s', filter: `drop-shadow(0 0 28px rgba(168,85,247,0.95)) drop-shadow(0 0 18px ${glowB})` }}
                    className="egg-deoxys-hero h-44 w-44 object-contain sm:h-56 sm:w-56"
                  />
                  <span
                    className="egg-deoxys-hero mt-1 rounded-full border border-purple-300/70 bg-slate-950/85 px-3.5 py-1 font-mono text-xs font-black tracking-widest text-white shadow-[0_0_20px_rgba(168,85,247,0.75)]"
                    style={{ animationDelay: '1.52s' }}
                  >
                    ▲ DEOXYS #386 · DNA ▲
                  </span>
                </div>
              </>
            );
          })()}

          {/* Johto Legends unlock: Ho-Oh (Gold) & Lugia (Silver) crossing an Edo sky with the 6 hanko seals */}
          {effect.e === 'johto' && (
            <div className="pointer-events-none fixed inset-0 overflow-hidden bg-gradient-to-br from-[#090f24]/92 via-[#1c1428]/88 to-[#060d1c]/92">
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'radial-gradient(50% 45% at 24% 38%, rgb(245 196 84 / 0.34), transparent 70%), radial-gradient(50% 45% at 76% 42%, rgb(203 213 225 / 0.32), transparent 70%)',
                }}
              />
              <svg viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" className="johto-bokashi-ltr absolute inset-0 h-full w-full">
                <defs>
                  <radialGradient id="ju-rain" gradientUnits="userSpaceOnUse" cx="720" cy="1020" r="900">
                    <stop offset="72%" stopColor="#c084fc" stopOpacity="0" />
                    <stop offset="76.5%" stopColor="#b388ff" stopOpacity="0.34" />
                    <stop offset="80%" stopColor="#4fc3f7" stopOpacity="0.38" />
                    <stop offset="83.5%" stopColor="#52d1a0" stopOpacity="0.38" />
                    <stop offset="87%" stopColor="#fcd36a" stopOpacity="0.5" />
                    <stop offset="90.5%" stopColor="#f87171" stopOpacity="0.42" />
                    <stop offset="95%" stopColor="#f87171" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="ju-rfade" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="2%" stopColor="white" stopOpacity="0" />
                    <stop offset="22%" stopColor="white" stopOpacity="0.78" />
                    <stop offset="56%" stopColor="white" stopOpacity="1" />
                    <stop offset="84%" stopColor="white" stopOpacity="0.65" />
                    <stop offset="99%" stopColor="white" stopOpacity="0" />
                  </linearGradient>
                  <mask id="ju-rmask"><rect width="1200" height="600" fill="url(#ju-rfade)" /></mask>
                </defs>
                <rect width="1200" height="600" fill="url(#ju-rain)" mask="url(#ju-rmask)" />
              </svg>
              <svg viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" className="johto-bokashi-rtl absolute inset-0 h-full w-full">
                <defs>
                  <radialGradient id="ju-silver" gradientUnits="userSpaceOnUse" cx="480" cy="1030" r="895">
                    <stop offset="77%" stopColor="#6489c4" stopOpacity="0" />
                    <stop offset="81.5%" stopColor="#6489c4" stopOpacity="0.3" />
                    <stop offset="85%" stopColor="#93c5fd" stopOpacity="0.36" />
                    <stop offset="88.5%" stopColor="#f1f5f9" stopOpacity="0.48" />
                    <stop offset="91.5%" stopColor="#cbd5e1" stopOpacity="0.32" />
                    <stop offset="95.5%" stopColor="#cbd5e1" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="ju-sfade" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="1%" stopColor="white" stopOpacity="0" />
                    <stop offset="18%" stopColor="white" stopOpacity="0.65" />
                    <stop offset="46%" stopColor="white" stopOpacity="1" />
                    <stop offset="78%" stopColor="white" stopOpacity="0.78" />
                    <stop offset="98%" stopColor="white" stopOpacity="0" />
                  </linearGradient>
                  <mask id="ju-smask"><rect width="1200" height="600" fill="url(#ju-sfade)" /></mask>
                </defs>
                <rect width="1200" height="600" fill="url(#ju-silver)" mask="url(#ju-smask)" />
              </svg>
              <img
                src="/icons/team-hooh.png"
                alt=""
                className="johto-unlock-hooh absolute left-1/2 top-[28%] h-40 w-40 -ml-20 object-contain drop-shadow-[0_0_28px_rgba(245,196,84,0.85)] sm:h-52 sm:w-52 sm:-ml-26"
              />
              <img
                src="/icons/team-lugia.png"
                alt=""
                className="johto-unlock-lugia absolute left-1/2 top-[30%] h-44 w-44 -ml-22 object-contain drop-shadow-[0_0_28px_rgba(226,232,240,0.85)] sm:h-56 sm:w-56 sm:-ml-28"
              />
              <div className="johto-unlock-crest absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <div className="mb-3 flex items-center gap-2">
                  {[
                    ['鳳', '#c43b27', '#faf2e0'],
                    ['雷', '#eab308', '#1a1200'],
                    ['炎', '#dc3b26', '#fff6ec'],
                    ['水', '#2aa4db', '#061526'],
                    ['時', '#e07aa0', '#1b0a12'],
                    ['海', '#cbd5e1', '#07101f'],
                  ].map(([k, bg, fg]) => (
                    <span
                      key={k}
                      className="grid h-8 w-8 place-items-center rounded-xs text-sm font-black shadow-lg sm:h-10 sm:w-10 sm:text-base"
                      style={{ background: bg, color: fg, fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', serif" }}
                    >
                      {k}
                    </span>
                  ))}
                </div>
                <UnownText text="JOHTO!" size={24} className="text-amber-200 drop-shadow-[0_2px_12px_rgba(245,196,84,0.65)]" decorative />
                <p
                  className="mt-1.5 rounded-full border border-amber-300/60 bg-slate-950/80 px-4 py-1 text-xs font-bold tracking-widest text-amber-100 shadow-lg sm:text-sm"
                  style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', Georgia, serif" }}
                >
                  {t.team_names.hooh}
                </p>
              </div>
            </div>
          )}

          {/* Sinnoh Legends unlock: Gen 4 Platinum Pantheon cutscene with official DPPt sprites & real Orbs */}
          {effect.e === 'sinnoh' && (
            <div className="pointer-events-none fixed inset-0 overflow-hidden bg-gradient-to-b from-[#070d1f]/96 via-[#161a3c]/95 to-[#1f0b26]/96">
              <svg viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
                <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <circle className="sn-cel-stroke" pathLength="1" cx="400" cy="215" r="154" stroke="#fbbf24" strokeWidth="2.8" />
                  <circle className="sn-cel-stroke" pathLength="1" cx="400" cy="215" r="118" stroke="#60a5fa" strokeWidth="1.6" strokeDasharray="8 6" />
                  <path className="sn-cel-stroke" pathLength="1" d="M400 38 L418 194 L574 215 L418 236 L400 392 L382 236 L226 215 L382 194 Z" stroke="#fbbf24" strokeWidth="2.2" />
                </g>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
                <div className="mb-2 flex items-end justify-center gap-2 sm:gap-5">
                  <img src={DPPT_SPRITE(483)} alt="" className="pk-pixel h-20 w-20 object-contain drop-shadow-[0_0_18px_rgba(96,165,250,0.8)] sm:h-28 sm:w-28" />
                  <img src={DPPT_SPRITE(493)} alt="" className="pk-pixel h-28 w-28 object-contain drop-shadow-[0_0_28px_rgba(251,191,36,0.95)] sm:h-36 sm:w-36" />
                  <img src={DPPT_SPRITE(484)} alt="" className="pk-pixel h-20 w-20 object-contain drop-shadow-[0_0_18px_rgba(232,121,249,0.8)] sm:h-28 sm:w-28" />
                </div>
                <div className="mb-3 flex items-center justify-center gap-2 sm:gap-4">
                  {[487, 491, 488, 448, 445].map((d) => (
                    <img key={d} src={DPPT_SPRITE(d)} alt="" className="pk-pixel h-14 w-14 object-contain opacity-95 drop-shadow-[0_0_12px_rgba(255,255,255,0.45)] sm:h-16 sm:w-16" />
                  ))}
                </div>
                <div className="mb-3 flex items-center justify-center gap-2">
                  {(['adamant-orb', 'lustrous-orb', 'griseous-orb', 'azure-flute'] as const).map((slug) => (
                    <img key={slug} src={ITEM_SPRITE(slug)} alt="" className="pk-pixel h-7 w-7 object-contain drop-shadow-[0_0_10px_rgba(251,191,36,0.85)]" />
                  ))}
                </div>
                <p className="rounded-lg border-2 border-amber-300 bg-slate-950/92 px-5 py-1.5 font-mono text-sm font-black tracking-widest text-amber-200 shadow-[0_0_24px_rgba(251,191,36,0.5)] sm:text-base">
                  ✦ {t.team_names.sinnoh} ✦
                </p>
              </div>
            </div>
          )}

          {/* Unova Legends unlock: Black & White Tao Dragon & C-Gear hexagonal cutscene */}
          {effect.e === 'unova' && (
            <div className="pointer-events-none fixed inset-0 overflow-hidden bg-gradient-to-b from-[#040710]/96 via-[#0c1a2e]/95 to-[#120b18]/96">
              <svg viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
                <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <polygon className="sn-cel-stroke" pathLength="1" points="400,45 550,132 550,305 400,392 250,305 250,132" stroke="#22d3ee" strokeWidth="2.8" />
                  <polygon className="sn-cel-stroke" pathLength="1" points="400,82 518,150 518,286 400,354 282,286 282,150" stroke="#fb923c" strokeWidth="1.8" strokeDasharray="8 6" />
                </g>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
                <div className="mb-2 flex items-end justify-center gap-3 sm:gap-6">
                  <img src={BW_SPRITE(643)} alt="" className="pk-pixel h-24 w-24 object-contain drop-shadow-[0_0_22px_rgba(251,146,60,0.85)] sm:h-32 sm:w-32" />
                  <img src={BW_SPRITE(646)} alt="" className="pk-pixel h-20 w-20 object-contain drop-shadow-[0_0_20px_rgba(103,232,249,0.8)] sm:h-28 sm:w-28" />
                  <img src={BW_SPRITE(644)} alt="" className="pk-pixel h-24 w-24 object-contain drop-shadow-[0_0_22px_rgba(56,189,248,0.85)] sm:h-32 sm:w-32" />
                </div>
                <div className="mb-3 flex items-center justify-center gap-2 sm:gap-4">
                  {[571, 638, 647, 645, 494, 648, 649].map((d) => (
                    <img key={d} src={BW_SPRITE(d)} alt="" className="pk-pixel h-12 w-12 object-contain opacity-95 sm:h-14 sm:w-14" />
                  ))}
                </div>
                <div className="mb-3 flex items-center justify-center gap-2.5">
                  {(['light-stone', 'dark-stone', 'dna-splicers'] as const).map((slug) => (
                    <img key={slug} src={UNOVA_ITEM_SPRITE(slug)} alt="" className="pk-pixel h-7 w-7 object-contain" />
                  ))}
                </div>
                <p className="rounded-lg border-2 border-cyan-300 bg-slate-950/92 px-5 py-1.5 font-mono text-sm font-black tracking-widest text-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.5)] sm:text-base">
                  ⬡ {t.team_names.unova} ⬡
                </p>
              </div>
            </div>
          )}

          {/* Celebration Confetti */}
          {effect.e === 'confetti' && (
            <>
              {Array.from({ length: 42 }, (_, i) => (
                <span
                  key={i}
                  className="egg-confetti absolute top-0 h-3 w-2 rounded-sm"
                  style={{
                    left: `${(i * 37) % 100}%`,
                    background: ['#e9b20f', '#c82c36', '#1d69bd', '#1f7d47', '#a855f7', '#38bdf8'][i % 6],
                    animationDelay: `${(i % 10) * 0.11}s`,
                    ['--fall' as string]: `${2.1 + (i % 5) * 0.32}s`,
                    ['--dx' as string]: `${((i % 7) - 3) * 18}px`,
                  }}
                />
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
