/**
 * Ultra-faithful collapsible Nintendo DS *Pokémon Platinum* Pokémontre (Pokétch) widget!
 *
 * Designed strictly around high-utility, authentic Gen 4 apps (zero filler):
 *   01. Horloge & Mes Collections : Platinum digital clock + live Caught / Shiny stats + live personal collection progress bars
 *   02. Jukebox OST DPPt          : Persistent background OST player (keeps playing when Pokétch is closed & across tabs!)
 *                                   with 33 genuine full-length official DPPt OST tracks across Boss, Towns & Routes
 *   03. Cherch'Objet (App #13)    : Authentic LCD Dowsing Machine sonar that scans live Raids, Events, Research & Eggs
 *                                   for Pokémon missing from your own collections!
 *   04. Pile ou Face (App #15)    : Authentic monochrome LCD Magikarp / Poké Ball animated Coin Toss with session tally
 *   05. Pôles 4G                  : Live sub-theme switcher (Auto per tab + Creation, Distortion, Eclipse, Aura & League, 3 Lakes)
 *   06. Couleur LCD               : Authentic Pokémon Platinum Pokétch Color Changer (8 classic LCD phosphor colors)
 *   07. Expéditions               : Instant launcher for Grand Underground Free-Dig, Cynthia 6v6 Rematch, 3D Distortion & Spear Pillar
 */
import { buildHuntMatcher } from '@mydexpogo/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useMe } from '../lib/auth.js';
import {
  SINNOH_JUKEBOX_TRACKS,
  TRACK_BY_ID,
  playSinnohTrack,
  setSinnohVolume,
  stopSinnohMusic,
  useSinnohAudio,
  type SinnohTrackCategory,
  type SinnohTrackId,
} from '../lib/cynthiaAudio.js';
import { useDataset } from '../lib/dataset.js';
import { playPoketchBeep, playSinnohFlute } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { useLists, useMembership } from '../lib/lists.js';
import {
  currentRaidBosses,
  eventStatus,
  liveName,
  useEggs,
  useEvents,
  useRaids,
  useResearch,
  useRichEvents,
  type RaidTier,
} from '../lib/live.js';
import {
  DPPT_SPRITE,
  openCynthiaBattle,
  openSinnohDistortion,
  openSinnohSpearPillar,
  openSinnohUnderground,
} from '../lib/sinnohQuest.js';
import {
  POKETCH_COLORS,
  POKETCH_COLOR_META,
  SINNOH_POLE_META,
  SINNOH_POLE_PREFS,
  resolveSinnohPole,
  setPoketchColor,
  setSinnohPolePref,
  usePoketchColor,
  usePoketchVisible,
  useSinnohPolePref,
  useTeam,
  type SinnohPolePref,
} from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

const POLE_LABELS: Record<SinnohPolePref, { fr: string; en: string }> = {
  auto: { fr: 'Auto (onglets)', en: 'Auto (tabs)' },
  creation: { fr: 'Création', en: 'Creation' },
  distortion: { fr: 'Distorsion', en: 'Distortion' },
  eclipse: { fr: 'Éclipse', en: 'Eclipse' },
  aura: { fr: 'Aura & Ligue', en: 'Aura & League' },
  lakes: { fr: 'Les 3 Lacs', en: 'The 3 Lakes' },
};

const APP_TITLES = [
  { fr: 'COLLECTIONS', en: 'COLLECTIONS' },
  { fr: 'JUKEBOX DPPt', en: 'DPPt JUKEBOX' },
  { fr: 'CHERCH’OBJET', en: 'DOWSING RADAR' },
  { fr: 'PILE OU FACE', en: 'COIN TOSS' },
  { fr: 'PÔLES 4G', en: 'GEN 4 POLES' },
  { fr: 'COULEUR LCD', en: 'LCD COLOR' },
  { fr: 'EXPÉDITIONS', en: 'EXPEDITIONS' },
] as const;

type JukeboxFilter = 'all' | SinnohTrackCategory;

const JUKEBOX_FILTERS: readonly { id: JukeboxFilter; fr: string; en: string }[] = [
  { id: 'all', fr: 'Tous', en: 'All' },
  { id: 'boss', fr: 'Boss', en: 'Boss' },
  { id: 'town', fr: 'Villes', en: 'Towns' },
  { id: 'route', fr: 'Routes', en: 'Routes' },
];

function bossHuntSource(tier: RaidTier) {
  return tier === 'mega' ? 'megaRaid' : tier.startsWith('shadow') ? 'shadowRaid' : 'raid';
}

/** Authentic monochrome LCD Coin Toss SVG (Magikarp Heads vs Poké Ball Tails — DPPt Pokétch App #15!). */
function PoketchCoinSvg({ side }: { side: 'heads' | 'tails' }) {
  return (
    <svg viewBox="0 0 36 36" className="pk-pixel h-16 w-16" aria-hidden="true">
      {/* Outer beveled coin rim */}
      <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="18" cy="18" r="13" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 1.5" opacity="0.65" />
      {side === 'heads' ? (
        /* Pixel-art Magikarp profile (iconic DPPt Coin Toss Heads face!) */
        <g fill="currentColor">
          {/* Iconic 3-point dorsal crown fin */}
          <rect x="14" y="7" width="2" height="3" />
          <rect x="17" y="6" width="2" height="4" />
          <rect x="20" y="7" width="2" height="3" />
          {/* Fish body */}
          <rect x="11" y="11" width="12" height="10" rx="2" />
          <rect x="9" y="13" width="3" height="6" />
          {/* Mouth / snout */}
          <rect x="7" y="15" width="2" height="3" />
          {/* Whisker barbel */}
          <rect x="8" y="19" width="2" height="4" />
          <rect x="6" y="22" width="2" height="2" />
          {/* Tail fin */}
          <rect x="23" y="13" width="2" height="6" />
          <rect x="25" y="11" width="3" height="3" />
          <rect x="25" y="18" width="3" height="3" />
          {/* Ventral fin */}
          <rect x="15" y="21" width="5" height="2" />
          {/* Wide blank Magikarp eye cutout */}
          <rect x="12" y="13" width="4" height="4" fill="var(--pk-lcd-bg, #95b86c)" />
          <rect x="13" y="14" width="2" height="2" />
          {/* Gill & side fin line */}
          <rect x="17" y="13" width="1.5" height="6" fill="var(--pk-lcd-bg, #95b86c)" opacity="0.85" />
          <rect x="19" y="16" width="3" height="2" fill="var(--pk-lcd-bg, #95b86c)" opacity="0.85" />
        </g>
      ) : (
        /* Iconic monochrome LCD Poké Ball (Tails face!) */
        <g>
          <path d="M8 18 A10 10 0 0 1 28 18 Z" fill="currentColor" opacity="0.85" />
          <circle cx="18" cy="18" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
          <line x1="8" y1="18" x2="28" y2="18" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="18" cy="18" r="3.4" fill="var(--pk-lcd-bg, #95b86c)" stroke="currentColor" strokeWidth="2" />
          <circle cx="18" cy="18" r="1.2" fill="currentColor" />
        </g>
      )}
    </svg>
  );
}

export function PoketchWidget() {
  const team = useTeam();
  const visible = usePoketchVisible();
  const polePref = useSinnohPolePref();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activePole = resolveSinnohPole(pathname, polePref);
  const lcdColor = usePoketchColor();
  const { dark } = useTheme();
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const enabled = !!me.data && team === 'sinnoh';
  const membership = useMembership(enabled);
  const lists = useLists(enabled);
  const audio = useSinnohAudio();

  const [open, setOpen] = useState(false);
  const [appIdx, setAppIdx] = useState(0);
  const [selectedTrack, setSelectedTrack] = useState<SinnohTrackId>('lake');
  const [catFilter, setCatFilter] = useState<JukeboxFilter>('all');
  const [now, setNow] = useState(() => new Date());

  // App #03 Dowsing Machine / Hunt Radar state (lazy-loads live feeds ONLY while this app is open!)
  const radarOpen = open && appIdx === 2;
  const [sonarPing, setSonarPing] = useState<{ seq: number; x: number; y: number } | null>(null);
  const dataset = useDataset();
  const raids = useRaids(radarOpen);
  const events = useEvents(radarOpen);
  const richEvents = useRichEvents(radarOpen);
  const research = useResearch(radarOpen);
  const eggs = useEggs(radarOpen);

  // App #04 Coin Toss state (authentic Magikarp Heads vs Poké Ball Tails)
  const [coinSide, setCoinSide] = useState<'heads' | 'tails'>('heads');
  const [coinFlipping, setCoinFlipping] = useState(false);
  const [coinFlipKey, setCoinFlipKey] = useState(0);
  const [coinCounts, setCoinCounts] = useState({ heads: 0, tails: 0 });
  const coinTimer = useRef<number | null>(null);

  // Stop clock & collapse only when switching away from Sinnoh theme (NEVER stop Jukebox when closing Pokétch!)
  useEffect(() => {
    if (team !== 'sinnoh') {
      setOpen(false);
      return;
    }
    const id = window.setInterval(() => setNow(new Date()), open ? 1000 : 15_000);
    return () => window.clearInterval(id);
  }, [team, open]);

  useEffect(() => {
    return () => {
      if (coinTimer.current) window.clearTimeout(coinTimer.current);
    };
  }, []);

  useEffect(() => {
    if (audio.id) setSelectedTrack(audio.id);
  }, [audio.id]);

  const filteredTracks = useMemo(
    () => (catFilter === 'all' ? SINNOH_JUKEBOX_TRACKS : SINNOH_JUKEBOX_TRACKS.filter((t) => t.category === catFilter)),
    [catFilter],
  );

  const stats = useMemo(() => {
    const entries = membership.data ?? [];
    const caught = new Set<string>();
    const shiny = new Set<string>();
    for (const e of entries) {
      if (!e.done) continue;
      const dex = e.variantKey.split('.')[0] ?? e.variantKey;
      caught.add(dex);
      if (e.shiny) shiny.add(e.variantKey);
    }
    const myLists = (lists.data ?? [])
      .filter((l) => l.entryCount > 0)
      .slice(0, 3)
      .map((l) => {
        const total = Math.max(1, l.entryCount - (l.waitingCount ?? 0));
        const pct = Math.min(100, Math.round((l.doneCount / total) * 100));
        return { id: l.id, name: l.name, done: l.doneCount, total, pct };
      });
    const completedLists = (lists.data ?? []).filter(
      (l) => l.entryCount > 0 && l.doneCount >= Math.max(1, l.entryCount - (l.waitingCount ?? 0)),
    ).length;
    return { caught: caught.size, shiny: shiny.size, myLists, totalLists: (lists.data ?? []).length, completedLists };
  }, [membership.data, lists.data]);

  const radar = useMemo(() => {
    if (!radarOpen) return null;
    const nowMs = now.getTime();
    const idx = dataset.data;
    const matcher = me.data && membership.data?.length
      ? buildHuntMatcher(idx?.hunt ?? null, membership.data)
      : null;
    const activeBosses = currentRaidBosses(raids.data ?? [], events.data ?? [], nowMs);
    const activeEvents = (events.data ?? []).filter((e) => eventStatus(e, nowMs) === 'current');
    const activeRich = (richEvents.data ?? []).filter((e) => eventStatus(e, nowMs) === 'current');

    const raidHits: string[] = [];
    const eventHits = new Set<string>();
    const researchHits = new Set<string>();
    const eggHits = new Set<string>();

    if (matcher?.hasMissing) {
      for (const b of activeBosses) {
        if (matcher.isWanted(b.image, b.name, bossHuntSource(b.tier), b.canBeShiny)) {
          const label = liveName(b.name, b.image, idx, lang);
          if (!raidHits.includes(label)) raidHits.push(label);
        }
      }
      for (const ev of activeRich) {
        const mons = [
          ...ev.featured,
          ...ev.spawnGroups.flatMap((g) => g.mons),
          ...(ev.incenseGroups ?? []).flatMap((g) => g.mons),
        ];
        for (const m of mons) {
          if (matcher.isWanted(m.image, m.name, 'wild', m.canBeShiny)) {
            eventHits.add(liveName(m.name, m.image, idx, lang));
          }
        }
      }
      for (const cat of research.data ?? []) {
        for (const task of cat.tasks) {
          for (const rw of task.rewards) {
            if (rw.kind === 'encounter' && matcher.isWanted(rw.image, rw.name, 'research', rw.canBeShiny)) {
              researchHits.add(liveName(rw.name, rw.image, idx, lang));
            }
          }
        }
      }
      for (const egg of eggs.data ?? []) {
        if (matcher.isWanted(egg.image, egg.name, 'egg', egg.canBeShiny)) {
          eggHits.add(liveName(egg.name, egg.image, idx, lang));
        }
      }
    }

    const totalHits = raidHits.length + eventHits.size + researchHits.size + eggHits.size;
    const sampleNames = [...new Set([...raidHits, ...eventHits, ...researchHits, ...eggHits])].slice(0, 3);
    const loading = raids.isPending || events.isPending;

    return {
      hasMissing: !!matcher?.hasMissing,
      raids: raidHits.length,
      events: eventHits.size,
      research: researchHits.size,
      eggs: eggHits.size,
      totalHits,
      activeRaidsTotal: activeBosses.length,
      activeEventsTotal: activeEvents.length,
      sampleNames,
      loading,
    };
  }, [radarOpen, now, dataset.data, me.data, membership.data, raids.data, raids.isPending, events.data, events.isPending, richEvents.data, research.data, eggs.data, lang]);

  if (team !== 'sinnoh' || !visible) return null;

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  const colorMeta = POKETCH_COLOR_META[lcdColor];
  const lcdBg = dark ? colorMeta.darkBg : colorMeta.bg;
  const lcdStyle: React.CSSProperties = {
    backgroundColor: lcdBg,
    color: dark ? colorMeta.darkInk : colorMeta.ink,
    ['--pk-lcd-bg' as string]: lcdBg,
    boxShadow: dark
      ? `inset 0 2px 8px rgba(0,0,0,0.72), inset 0 0 0 2px ${colorMeta.darkBorder}, 0 0 12px -4px ${colorMeta.darkInk}44`
      : `inset 0 2px 6px rgba(15,28,8,0.34), inset 0 0 0 2px ${colorMeta.border}`,
  };

  const switchApp = (delta: number) => {
    // Switching apps or closing NEVER stops Jukebox music!
    playPoketchBeep(delta > 0 ? 'next' : 'prev');
    setAppIdx((i) => (i + delta + APP_TITLES.length) % APP_TITLES.length);
  };

  const triggerSonar = (x = 50, y = 50) => {
    playPoketchBeep('tap');
    setSonarPing((p) => ({ seq: (p?.seq ?? 0) + 1, x, y }));
    if (radar && radar.totalHits > 0) {
      window.setTimeout(() => playPoketchBeep('next'), 160);
    }
  };

  const flipCoin = () => {
    if (coinFlipping) return;
    playPoketchBeep('next');
    const next: 'heads' | 'tails' = Math.random() < 0.5 ? 'heads' : 'tails';
    setCoinFlipping(true);
    setCoinFlipKey((k) => k + 1);
    if (coinTimer.current) window.clearTimeout(coinTimer.current);
    coinTimer.current = window.setTimeout(() => {
      setCoinSide(next);
      setCoinCounts((c) => ({ ...c, [next]: c[next] + 1 }));
      setCoinFlipping(false);
      playPoketchBeep('tap');
    }, 680);
  };

  const currentTrackMeta = TRACK_BY_ID.get(audio.id ?? selectedTrack) ?? SINNOH_JUKEBOX_TRACKS[0]!;
  const pool = filteredTracks.length > 0 ? filteredTracks : SINNOH_JUKEBOX_TRACKS;
  const currentTrackIdx = Math.max(
    0,
    pool.findIndex((t) => t.id === currentTrackMeta.id),
  );

  const cycleTrack = (delta: number) => {
    const next = pool[(currentTrackIdx + delta + pool.length) % pool.length]!;
    setSelectedTrack(next.id);
    playSinnohTrack(next.id, { force: true });
  };

  const playRandomTrack = () => {
    const candidates = pool.filter((t) => t.id !== currentTrackMeta.id);
    const pick = (candidates.length ? candidates : pool)[Math.floor(Math.random() * (candidates.length || pool.length))]!;
    setSelectedTrack(pick.id);
    playSinnohTrack(pick.id, { force: true });
  };

  if (!open) {
    return (
      <div className="fixed bottom-[4.75rem] right-3 z-40 flex items-center gap-1 sm:bottom-5 sm:right-5">
        {audio.playing && audio.id && (
          <div className="flex items-center overflow-hidden rounded-xl border-2 border-slate-500/80 bg-slate-900/95 font-mono text-[10px] font-black text-amber-300 shadow-lg">
            <button
              type="button"
              onClick={() => {
                playPoketchBeep('next');
                setAppIdx(1);
                setOpen(true);
              }}
              aria-label={fr ? 'Ouvrir le Jukebox DPPt' : 'Open DPPt Jukebox'}
              className="flex cursor-pointer items-center gap-1 px-2 py-1.5 hover:bg-white/10"
            >
              <span className="animate-pulse">♪</span>
              <span className="max-w-[96px] truncate">{fr ? currentTrackMeta.fr : currentTrackMeta.en}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopSinnohMusic();
                playPoketchBeep('prev');
              }}
              aria-label={fr ? 'Arrêter la musique du Jukebox' : 'Stop Jukebox music'}
              title={fr ? 'Stopper le Jukebox' : 'Stop Jukebox'}
              className="cursor-pointer border-l border-slate-700 px-2 py-1.5 text-rose-400 hover:bg-rose-500/20 active:scale-95"
            >
              ⏹
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            playPoketchBeep('next');
            setOpen(true);
          }}
          aria-label={fr ? 'Ouvrir la Pokémontre' : 'Open Pokétch'}
          title={fr ? 'Pokémontre (Platine)' : 'Pokétch (Platinum)'}
          className="flex cursor-pointer items-center gap-1.5 rounded-xl border-2 border-slate-400/85 bg-gradient-to-b from-slate-700 via-slate-800 to-slate-950 px-2.5 py-1.5 text-white shadow-[0_6px_18px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] transition hover:scale-[1.03] active:scale-95"
        >
          <span
            className="pk-lcd flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] font-black tracking-tight"
            style={lcdStyle}
          >
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-current opacity-85" aria-hidden="true" />
            <span className="tnum">{hh}:{mm}</span>
          </span>
          <span className="text-[10px] font-extrabold tracking-wider text-amber-300">
            {fr ? 'MONTRE' : 'POKÉTCH'}
          </span>
        </button>
      </div>
    );
  }

  const appTitle = APP_TITLES[appIdx]!;

  return (
    <aside
      aria-label={fr ? 'Pokémontre Platine' : 'Platinum Pokétch'}
      className="fixed bottom-[4.75rem] right-3 z-40 w-[min(94vw,334px)] rounded-2xl border-2 border-slate-400/85 bg-gradient-to-b from-slate-700 via-slate-800 to-slate-950 p-2.5 text-slate-100 shadow-[0_20px_44px_-8px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.3)] sm:bottom-5 sm:right-5"
    >
      {/* Top Platinum metallic bezel bar */}
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5">
          <span
            className={`h-2 w-2 rounded-full ${
              audio.playing
                ? 'animate-pulse bg-amber-300 shadow-[0_0_8px_#fcd34d]'
                : 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
            }`}
            aria-hidden="true"
          />
          <span className="font-mono text-[10px] font-extrabold tracking-widest text-slate-200">
            {fr ? 'POKÉMONTRE' : 'POKÉTCH'} · {String(appIdx + 1).padStart(2, '0')}/{String(APP_TITLES.length).padStart(2, '0')}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            // Closing the Pokétch intentionally KEEPS Jukebox music playing!
            playPoketchBeep('prev');
            setOpen(false);
          }}
          aria-label={fr ? 'Replier la Pokémontre' : 'Minimize Pokétch'}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-500/60 bg-slate-800 text-xs font-bold text-slate-300 hover:bg-slate-700 hover:text-white active:scale-95"
        >
          ✕
        </button>
      </div>

      {/* Main LCD Screen + iconic Platinum physical UP / DOWN side buttons */}
      <div className="flex items-stretch gap-2">
        <div
          className="pk-lcd flex min-h-[228px] flex-1 flex-col justify-between rounded-lg p-2.5 font-mono"
          style={lcdStyle}
        >
          <div className="flex items-center justify-between border-b border-current/25 pb-1 text-[10px] font-black tracking-wider">
            <span>{fr ? appTitle.fr : appTitle.en}</span>
            <span className="tnum opacity-80">{hh}:{mm}</span>
          </div>

          {/* APP 01: Digital Clock & Live Collection Stats */}
          {appIdx === 0 && (
            <div className="my-1.5 space-y-2">
              <div className="flex items-baseline justify-between">
                <div className="tnum text-[26px] font-black leading-none tracking-tight">
                  {hh}:{mm}
                  <span className="ml-0.5 text-xs opacity-75">:{ss}</span>
                </div>
                <span className="text-[9.5px] font-bold uppercase opacity-75">
                  {now.toLocaleDateString(lang, { weekday: 'short', day: '2-digit', month: 'short' })}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 border-t border-current/20 pt-1.5 text-center text-[9px] font-bold">
                <div className="rounded border border-current/25 bg-black/5 px-1 py-1">
                  <div className="opacity-70">DEX</div>
                  <div className="tnum text-xs font-black">{me.data ? stats.caught : '—'}</div>
                </div>
                <div className="rounded border border-current/25 bg-black/5 px-1 py-1">
                  <div className="opacity-70">SHINY ★</div>
                  <div className="tnum text-xs font-black">{me.data ? stats.shiny : '—'}</div>
                </div>
                <div className="rounded border border-current/25 bg-black/5 px-1 py-1">
                  <div className="opacity-70">{fr ? 'LISTES' : 'LISTS'}</div>
                  <div className="tnum text-xs font-black">
                    {me.data ? `${stats.completedLists}/${stats.totalLists}` : '—'}
                  </div>
                </div>
              </div>

              {stats.myLists.length > 0 ? (
                <div className="space-y-1 border-t border-current/20 pt-1.5">
                  {stats.myLists.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        playPoketchBeep('tap');
                        setOpen(false);
                        void navigate(`/lists/${l.id}`);
                      }}
                      className="block w-full cursor-pointer rounded px-1 py-0.5 text-left transition hover:bg-current/12"
                    >
                      <div className="flex items-center justify-between gap-1 text-[9.5px] font-bold">
                        <span className="truncate">{l.name}</span>
                        <span className="tnum shrink-0 font-black">{l.pct}%</span>
                      </div>
                      <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-sm border border-current/35 bg-black/10">
                        <div className="h-full bg-current transition-all" style={{ width: `${l.pct}%` }} />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="border-t border-current/20 pt-1.5 text-center text-[9.5px] font-bold opacity-75">
                  {me.data
                    ? fr
                      ? 'Aucune collection active.'
                      : 'No active collections yet.'
                    : fr
                      ? 'Connecte-toi pour voir tes collections.'
                      : 'Sign in to view your collections.'}
                </p>
              )}
            </div>
          )}

          {/* APP 02: Persistent Official DPPt OST Jukebox (33 Full-Length Tracks!) */}
          {appIdx === 1 && (
            <div className="my-1.5 space-y-1.5">
              {/* Now Playing Transport Bar */}
              <div className="rounded border border-current/35 bg-black/10 p-1.5">
                <div className="flex items-center justify-between gap-1">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-black leading-tight">
                      {audio.playing ? '♪ ' : ''}
                      {fr ? currentTrackMeta.fr : currentTrackMeta.en}
                    </p>
                    <p className="truncate text-[8.5px] font-bold opacity-75">
                      {fr ? currentTrackMeta.placeFr : currentTrackMeta.placeEn}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => cycleTrack(-1)}
                      aria-label={fr ? 'Piste précédente' : 'Previous track'}
                      className="cursor-pointer rounded border border-current/35 px-1 py-0.5 text-[9.5px] font-black hover:bg-current/15 active:scale-95"
                    >
                      ⏮
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (audio.playing && audio.id === currentTrackMeta.id) {
                          stopSinnohMusic();
                        } else {
                          playSinnohTrack(currentTrackMeta.id, { force: true });
                        }
                      }}
                      aria-label={audio.playing ? 'Stop' : 'Play'}
                      className="cursor-pointer rounded border border-current/45 bg-current/15 px-1.5 py-0.5 text-[9.5px] font-black hover:bg-current/25 active:scale-95"
                    >
                      {audio.playing ? '⏹' : '▶'}
                    </button>
                    <button
                      type="button"
                      onClick={() => cycleTrack(1)}
                      aria-label={fr ? 'Piste suivante' : 'Next track'}
                      className="cursor-pointer rounded border border-current/35 px-1 py-0.5 text-[9.5px] font-black hover:bg-current/15 active:scale-95"
                    >
                      ⏭
                    </button>
                    <button
                      type="button"
                      onClick={playRandomTrack}
                      aria-label={fr ? 'Piste aléatoire' : 'Random track'}
                      title={fr ? 'Aléatoire' : 'Shuffle'}
                      className="cursor-pointer rounded border border-current/35 px-1 py-0.5 text-[9.5px] font-black hover:bg-current/15 active:scale-95"
                    >
                      🎲
                    </button>
                  </div>
                </div>
                {/* Volume slider */}
                <div className="mt-1 flex items-center gap-1.5 text-[8.5px] font-bold">
                  <span>🔊</span>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(audio.volume * 100)}
                    onChange={(e) => setSinnohVolume(Number(e.target.value) / 100)}
                    aria-label={fr ? 'Volume Jukebox' : 'Jukebox volume'}
                    className="h-1 flex-1 accent-current"
                  />
                  <span className="tnum w-7 text-right">{Math.round(audio.volume * 100)}%</span>
                </div>
              </div>

              {/* Category Filter Strip */}
              <div className="grid grid-cols-4 gap-1">
                {JUKEBOX_FILTERS.map((f) => {
                  const active = catFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        playPoketchBeep('tap');
                        setCatFilter(f.id);
                      }}
                      className={`cursor-pointer rounded border py-0.5 text-[8.5px] font-black transition active:scale-95 ${
                        active ? 'border-current bg-current/25' : 'border-current/25 bg-black/5 opacity-80 hover:opacity-100'
                      }`}
                    >
                      {fr ? f.fr : f.en}
                    </button>
                  );
                })}
              </div>

              {/* Scrollable Real Official DPPt OST Tracklist */}
              <div className="max-h-[96px] space-y-1 overflow-y-auto pr-0.5">
                {filteredTracks.map((tr) => {
                  const isActive = audio.id === tr.id && audio.playing;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => {
                        setSelectedTrack(tr.id);
                        playSinnohTrack(tr.id, { force: true });
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-1 rounded border px-1.5 py-1 text-left text-[9.5px] font-bold transition ${
                        isActive
                          ? 'border-current bg-current/25 font-black'
                          : 'border-current/25 bg-black/5 hover:bg-current/15'
                      }`}
                    >
                      <span className="truncate">
                        {isActive ? '♪ ' : '▸ '}
                        {fr ? tr.fr : tr.en}
                      </span>
                      <span className="shrink-0 text-[7.5px] font-bold opacity-65">
                        {tr.category === 'boss' ? '⚔' : tr.category === 'town' ? '⌂' : '✦'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* APP 03: Authentic DPPt #13 Cherch'Objet (Dowsing Machine Live Hunt Sonar!) */}
          {appIdx === 2 && (
            <div className="my-1.5 space-y-1.5">
              <button
                type="button"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100);
                  const y = Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100);
                  triggerSonar(x || 50, y || 50);
                }}
                aria-label={fr ? 'Scanner le radar des chasses' : 'Scan hunt radar'}
                className="relative block h-[82px] w-full cursor-pointer overflow-hidden rounded border-2 border-current/45 bg-black/8 text-left transition active:scale-[0.99]"
              >
                {/* Authentic LCD crosshairs & concentric sonar grid */}
                <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-current/30" aria-hidden="true" />
                <span className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-current/30" aria-hidden="true" />
                <span className="pointer-events-none absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full border border-current/25" aria-hidden="true" />
                <span className="pointer-events-none absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-current/25" aria-hidden="true" />

                {/* Expanding sonar rings on tap */}
                {sonarPing && (
                  <>
                    <span
                      key={`a-${sonarPing.seq}`}
                      className="pk-sonar-ring pointer-events-none absolute h-16 w-16 rounded-full border-2 border-current"
                      style={{ left: `${sonarPing.x}%`, top: `${sonarPing.y}%` }}
                    />
                    <span
                      key={`b-${sonarPing.seq}`}
                      className="pk-sonar-ring pointer-events-none absolute h-16 w-16 rounded-full border border-current"
                      style={{ left: `${sonarPing.x}%`, top: `${sonarPing.y}%`, animationDelay: '0.16s' }}
                    />
                  </>
                )}

                {/* Detected live hunt target blips on radar */}
                {radar && radar.raids > 0 && (
                  <span className="pointer-events-none absolute left-[24%] top-[28%] h-2.5 w-2.5 animate-ping rounded-full bg-current" aria-hidden="true" />
                )}
                {radar && radar.events > 0 && (
                  <span className="pointer-events-none absolute left-[72%] top-[30%] h-2.5 w-2.5 animate-ping rounded-full bg-current" style={{ animationDelay: '0.3s' }} aria-hidden="true" />
                )}
                {radar && radar.research > 0 && (
                  <span className="pointer-events-none absolute left-[32%] top-[72%] h-2.5 w-2.5 animate-ping rounded-full bg-current" style={{ animationDelay: '0.6s' }} aria-hidden="true" />
                )}
                {radar && radar.eggs > 0 && (
                  <span className="pointer-events-none absolute left-[76%] top-[68%] h-2.5 w-2.5 animate-ping rounded-full bg-current" style={{ animationDelay: '0.9s' }} aria-hidden="true" />
                )}

                <span className="pointer-events-none absolute left-1.5 top-1 text-[8px] font-black opacity-80">
                  {radar?.loading
                    ? fr ? 'SCAN EN COURS…' : 'SCANNING…'
                    : radar?.hasMissing
                      ? radar.totalHits > 0
                        ? fr ? `● ${radar.totalHits} CIBLE${radar.totalHits > 1 ? 'S' : ''} DÉTECTÉE${radar.totalHits > 1 ? 'S' : ''}` : `● ${radar.totalHits} TARGET${radar.totalHits > 1 ? 'S' : ''} FOUND`
                        : fr ? '○ AUCUNE CHASSE ACTIVE' : '○ NO ACTIVE HUNTS'
                      : fr ? `📡 ${radar?.activeRaidsTotal ?? 0} RAIDS · ${radar?.activeEventsTotal ?? 0} EVENTS` : `📡 ${radar?.activeRaidsTotal ?? 0} RAIDS · ${radar?.activeEventsTotal ?? 0} EVENTS`}
                </span>
                <span className="pointer-events-none absolute bottom-1 right-1.5 rounded border border-current/35 bg-black/10 px-1 text-[7.5px] font-black">
                  {fr ? 'TOUCHER = SONAR' : 'TAP = SONAR'}
                </span>
              </button>

              {/* 4 clickable LCD category counters -> direct jump to Game Hunts */}
              <div className="grid grid-cols-4 gap-1 text-center text-[8.5px] font-black">
                {[
                  { tab: 'raids', icon: '⚔', label: 'RAID', count: radar?.hasMissing ? radar.raids : (radar?.activeRaidsTotal ?? 0) },
                  { tab: 'events', icon: '★', label: 'EVNT', count: radar?.hasMissing ? radar.events : (radar?.activeEventsTotal ?? 0) },
                  { tab: 'research', icon: '📋', label: fr ? 'QUÊT' : 'TASK', count: radar?.research ?? 0 },
                  { tab: 'eggs', icon: '🥚', label: fr ? 'ŒUF' : 'EGG', count: radar?.eggs ?? 0 },
                ].map((c) => (
                  <button
                    key={c.tab}
                    type="button"
                    onClick={() => {
                      playPoketchBeep('next');
                      setOpen(false);
                      void navigate(radar?.hasMissing && radar.totalHits > 0 ? '/game?tab=hunts' : `/game?tab=${c.tab}`);
                    }}
                    className={`cursor-pointer rounded border px-1 py-1 transition active:scale-95 ${
                      c.count > 0 ? 'border-current bg-current/20' : 'border-current/25 bg-black/5 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <div className="leading-none">{c.icon}</div>
                    <div className="tnum mt-0.5 text-[10px] leading-none">{c.count}</div>
                    <div className="mt-0.5 text-[7px] opacity-75">{c.label}</div>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-1 text-[8.5px] font-bold">
                <span className="truncate opacity-85">
                  {radar?.sampleNames.length
                    ? `▸ ${radar.sampleNames.join(' · ')}`
                    : me.data
                      ? fr ? 'Ouvre Jeu → Pour moi' : 'Open Game → For me'
                      : fr ? 'Connecte-toi pour tes chasses' : 'Sign in to scan your lists'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playPoketchBeep('next');
                    setOpen(false);
                    void navigate(radar?.hasMissing ? '/game?tab=hunts' : '/game');
                  }}
                  className="shrink-0 cursor-pointer rounded border border-current/40 px-1.5 py-0.5 text-[8px] font-black hover:bg-current/15"
                >
                  {fr ? 'VOIR ▶' : 'VIEW ▶'}
                </button>
              </div>
            </div>
          )}

          {/* APP 04: Authentic DPPt #15 Pile ou Face (Magikarp / Poké Ball Coin Toss!) */}
          {appIdx === 3 && (
            <div className="my-1.5 flex flex-1 flex-col items-center justify-between py-0.5">
              <button
                type="button"
                onClick={flipCoin}
                disabled={coinFlipping}
                aria-label={fr ? 'Lancer la pièce Magicarpe' : 'Toss Magikarp coin'}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl px-4 py-1 transition hover:bg-current/10 active:scale-95 disabled:cursor-wait"
              >
                <div key={coinFlipKey} className={coinFlipping ? 'pk-coin-toss' : ''}>
                  <PoketchCoinSvg side={coinSide} />
                </div>
                <span className="mt-1 text-[10px] font-black tracking-wider">
                  {coinFlipping
                    ? fr ? 'LANCER…' : 'FLIPPING…'
                    : coinSide === 'heads'
                      ? fr ? 'FACE · MAGICARPE !' : 'HEADS · MAGIKARP!'
                      : fr ? 'PILE · POKÉ BALL !' : 'TAILS · POKÉ BALL!'}
                </span>
              </button>

              <div className="flex w-full items-center justify-between gap-1 border-t border-current/20 pt-1.5 text-[9px] font-black">
                <span className="tnum">
                  {fr ? 'FACE' : 'H'}:{coinCounts.heads} · {fr ? 'PILE' : 'T'}:{coinCounts.tails}
                </span>
                <div className="flex items-center gap-1">
                  {(coinCounts.heads > 0 || coinCounts.tails > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('prev');
                        setCoinCounts({ heads: 0, tails: 0 });
                      }}
                      aria-label={fr ? 'Réinitialiser le compteur' : 'Reset tally'}
                      className="cursor-pointer rounded border border-current/30 px-1.5 py-0.5 text-[8.5px] hover:bg-current/15"
                    >
                      ↺
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={flipCoin}
                    disabled={coinFlipping}
                    className="cursor-pointer rounded border border-current/45 bg-current/15 px-2 py-0.5 text-[9px] hover:bg-current/25 active:scale-95"
                  >
                    🪙 {fr ? 'LANCER' : 'TOSS'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* APP 05: 5 Gen 4 Poles Sub-Theme Switcher (Auto + 5 Poles) */}
          {appIdx === 4 && (
            <div className="my-1.5 space-y-1">
              <button
                type="button"
                aria-pressed={polePref === 'auto'}
                onClick={() => {
                  setSinnohPolePref('auto');
                  playPoketchBeep('tap');
                }}
                className={`flex w-full cursor-pointer items-center justify-between rounded border px-2 py-1 text-[9.5px] font-black transition active:scale-95 ${
                  polePref === 'auto'
                    ? 'border-current bg-current/25'
                    : 'border-current/25 bg-black/5 hover:bg-current/12'
                }`}
              >
                <span>✦ {fr ? POLE_LABELS.auto.fr : POLE_LABELS.auto.en}</span>
                <span className="truncate text-[8.5px] opacity-80">
                  {polePref === 'auto' ? `(${fr ? POLE_LABELS[activePole].fr : POLE_LABELS[activePole].en})` : ''}
                </span>
              </button>
              <div className="grid grid-cols-2 gap-1">
                {SINNOH_POLE_PREFS.filter((p) => p !== 'auto').map((p, idx) => {
                  const active = polePref === p;
                  const dex = dark ? SINNOH_POLE_META[p].dexDark : SINNOH_POLE_META[p].dexLight;
                  const fullSpan = idx === 4;
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSinnohPolePref(p);
                        playPoketchBeep('tap');
                        playSinnohFlute(p, 0.78);
                      }}
                      className={`flex cursor-pointer items-center gap-1 rounded border px-1.5 py-1 text-left transition active:scale-95 ${
                        fullSpan ? 'col-span-2 justify-center' : ''
                      } ${
                        active
                          ? 'border-current bg-current/25 shadow-inner'
                          : 'border-current/25 bg-black/5 hover:bg-current/12'
                      }`}
                    >
                      <img
                        src={DPPT_SPRITE(dex)}
                        alt=""
                        width={26}
                        height={26}
                        className="pk-pixel h-6 w-6 shrink-0 object-contain"
                        draggable={false}
                      />
                      <span className="truncate text-[9px] font-black leading-tight">
                        {active ? '▶ ' : ''}
                        {fr ? POLE_LABELS[p].fr : POLE_LABELS[p].en}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* APP 06: Authentic Pokémon Platinum Pokétch LCD Color Changer (8 colors) */}
          {appIdx === 5 && (
            <div className="my-1.5 space-y-2">
              <p className="text-[9.5px] font-bold opacity-85">
                {fr ? 'Couleur de l’écran LCD Platine :' : 'Platinum LCD screen phosphor:'}
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {POKETCH_COLORS.map((c) => {
                  const m = POKETCH_COLOR_META[c];
                  const active = lcdColor === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={active}
                      title={fr ? m.fr : m.en}
                      onClick={() => {
                        setPoketchColor(c);
                        playPoketchBeep('tap');
                      }}
                      className={`flex h-9 cursor-pointer items-center justify-center rounded border-2 transition active:scale-95 ${
                        active ? 'scale-105 border-current ring-1 ring-current' : 'border-black/35 opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: dark ? m.darkInk : m.bg }}
                    >
                      {active && <span className="text-xs font-black text-slate-950">✓</span>}
                    </button>
                  );
                })}
              </div>
              <p className="text-center text-[10px] font-black">
                {fr ? colorMeta.fr : colorMeta.en}
              </p>
            </div>
          )}

          {/* APP 07: Expeditions Replay Launcher */}
          {appIdx === 6 && (
            <div className="my-1.5 flex flex-col gap-1.5 text-[10px] font-black">
              <button
                type="button"
                onClick={() => {
                  playPoketchBeep('tap');
                  setOpen(false);
                  openSinnohUnderground('free');
                }}
                className="flex cursor-pointer items-center justify-between rounded border border-current/35 bg-black/5 px-2 py-2 hover:bg-current/15 active:scale-95"
              >
                <span>⛏️ {fr ? 'Souterrains (Explorakit)' : 'Grand Underground'}</span>
                <span>▶</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playPoketchBeep('tap');
                  setOpen(false);
                  openCynthiaBattle('rematch');
                }}
                className="flex cursor-pointer items-center justify-between rounded border border-current/35 bg-black/5 px-2 py-2 hover:bg-current/15 active:scale-95"
              >
                <span>⚔️ {fr ? 'Revanche Cynthia (6v6)' : 'Cynthia Rematch (6v6)'}</span>
                <span>▶</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playPoketchBeep('tap');
                  setOpen(false);
                  openSinnohDistortion('replay');
                }}
                className="flex cursor-pointer items-center justify-between rounded border border-current/35 bg-black/5 px-2 py-1.5 hover:bg-current/15 active:scale-95"
              >
                <span>🌀 {fr ? 'Monde Distorsion 3D' : '3D Distortion World'}</span>
                <span>▶</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playPoketchBeep('tap');
                  setOpen(false);
                  openSinnohSpearPillar('replay');
                }}
                className="flex cursor-pointer items-center justify-between rounded border border-current/35 bg-black/5 px-2 py-1.5 hover:bg-current/15 active:scale-95"
              >
                <span>🪈 {fr ? 'Colonnes Lances (Arceus)' : 'Spear Pillar (Arceus)'}</span>
                <span>▶</span>
              </button>
            </div>
          )}

          {/* LCD Footer with clickable app-dot quick switcher */}
          <div className="flex items-center justify-between gap-1 border-t border-current/20 pt-1 text-[9px] font-bold opacity-85">
            <span className="truncate">
              {fr ? SINNOH_POLE_META[activePole].zoneFr : SINNOH_POLE_META[activePole].zoneEn}
            </span>
            <div className="flex shrink-0 items-center gap-1" role="tablist" aria-label="Pokétch apps">
              {APP_TITLES.map((a, idx) => (
                <button
                  key={a.en}
                  type="button"
                  role="tab"
                  aria-selected={appIdx === idx}
                  aria-label={fr ? a.fr : a.en}
                  title={fr ? a.fr : a.en}
                  onClick={() => {
                    playPoketchBeep(idx > appIdx ? 'next' : 'prev');
                    setAppIdx(idx);
                  }}
                  className={`h-2 w-2 cursor-pointer rounded-full border border-current transition ${
                    appIdx === idx ? 'scale-110 bg-current' : 'bg-transparent opacity-55 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Iconic Platinum Pokétch right-side physical UP / DOWN buttons */}
        <div className="flex w-10 shrink-0 flex-col justify-center gap-2">
          <button
            type="button"
            onClick={() => switchApp(-1)}
            aria-label={fr ? 'Application précédente' : 'Previous app'}
            className="flex flex-1 cursor-pointer items-center justify-center rounded-lg border border-slate-400/80 bg-gradient-to-b from-slate-200 to-slate-400 text-sm font-black text-slate-900 shadow-[0_2px_0_#0f172a,inset_0_1px_0_#fff] transition hover:brightness-105 active:translate-y-[1px]"
          >
            ▲
          </button>
          <button
            type="button"
            onClick={() => switchApp(1)}
            aria-label={fr ? 'Application suivante' : 'Next app'}
            className="flex flex-1 cursor-pointer items-center justify-center rounded-lg border border-slate-400/80 bg-gradient-to-b from-slate-200 to-slate-400 text-sm font-black text-slate-900 shadow-[0_2px_0_#0f172a,inset_0_1px_0_#fff] transition hover:brightness-105 active:translate-y-[1px]"
          >
            ▼
          </button>
        </div>
      </div>
    </aside>
  );
}
