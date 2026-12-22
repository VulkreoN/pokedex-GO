/**
 * Ultra-faithful collapsible Nintendo DS *Pokémon Black & White* C-Gear!
 *
 * Authentic DS bottom-screen architecture:
 * - Chamfered octagonal DS bezel + white inner bevel + jet-black recessed LCD + live clock / ◈ G·E·A·R logo / [███] battery / Wi-Fi bars
 * - Official 256×192 DS pixel-art C-Gear skins (Reshiram, Zekrom, Victini, Keldeo, Munna & dynamic 4-Season Vivaldaim!)
 * - Authentic Home Hub with the iconic vertical trio of colored Hexagonal buttons + diagonal white callouts:
 *     - CRIMSON HEX (`IR`)        -> PÔLES (Auto + 5 Gen 5 Poles)
 *     - BLUE/LIME HEX (`ONLINE`)  -> OST 5G (Persistent 39-track official BW1/BW2 MP3 Jukebox)
 *     - AMBER HEX (`WIRELESS`)    -> SAISON (Caught/Shiny/Lists stats + 4 Unova Seasons)
 * - Authentic bottom DS utility bar: Radar Pie + Now-Playing/Status hex pill + 3 glowing hex buttons (🔧 Skins · ? Quête · ⏻ Power)
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useMe } from '../lib/auth.js';
import { playCgearBeep, playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { useLists, useMembership } from '../lib/lists.js';
import {
  CGEAR_SKIN_LIST,
  CGEAR_SKIN_META,
  SEASON_DEERLING_WALLPAPER,
  UNOVA_POLE_META,
  UNOVA_POLE_PREFS,
  UNOVA_SEASON_PREFS,
  resolveUnovaPole,
  resolveUnovaSeason,
  setCgearSkin,
  setUnovaPolePref,
  setUnovaSeasonPref,
  useCgearSkin,
  useCgearVisible,
  useTeam,
  useUnovaPolePref,
  useUnovaSeasonPref,
  type UnovaPolePref,
  type UnovaSeasonPref,
} from '../lib/team.js';
import {
  UNOVA_JUKEBOX_TRACKS,
  UNOVA_TRACK_BY_ID,
  playUnovaTrack,
  setUnovaVolume,
  stopUnovaMusic,
  useUnovaAudio,
  type UnovaTrackCategory,
  type UnovaTrackId,
} from '../lib/unovaAudio.js';
import {
  BW_SPRITE,
  openUnovaBattle,
  openUnovaFarewell,
  openUnovaFerrisWheel,
  openUnovaNsRoom,
} from '../lib/unovaQuest.js';

type CgearView = 'hub' | 'stats' | 'jukebox' | 'poles' | 'skins' | 'replay';

const POLE_LABELS: Record<UnovaPolePref, { fr: string; en: string }> = {
  auto: { fr: 'Auto (onglets)', en: 'Auto (tabs)' },
  tao: { fr: 'Vérité & Idéal', en: 'Truth & Ideals' },
  plasma: { fr: 'Palais de N & Plasma', en: "N's Castle & Plasma" },
  swords: { fr: 'Lames de la Justice', en: 'Swords of Justice' },
  forces: { fr: 'Forces de la Nature', en: 'Forces of Nature' },
  mythicals: { fr: 'Fabuleux d’Unys', en: 'Unova Mythicals' },
};

const SEASON_LABELS: Record<UnovaSeasonPref, { icon: string; fr: string; en: string }> = {
  auto: { icon: '🔄', fr: 'Auto (5G)', en: 'Auto (Gen 5)' },
  spring: { icon: '🌸', fr: 'Printemps', en: 'Spring' },
  summer: { icon: '☀️', fr: 'Été', en: 'Summer' },
  autumn: { icon: '🍁', fr: 'Automne', en: 'Autumn' },
  winter: { icon: '❄️', fr: 'Hiver', en: 'Winter' },
};

type SkinFilter = 'all' | 'legendary' | 'bw' | 'b2w2';

const SKIN_FILTERS: readonly { id: SkinFilter; fr: string; en: string }[] = [
  { id: 'all', fr: 'Tous', en: 'All' },
  { id: 'legendary', fr: 'Légendes', en: 'Legends' },
  { id: 'bw', fr: 'NB', en: 'BW' },
  { id: 'b2w2', fr: 'N2B2', en: 'B2W2' },
];

type JukeboxFilter = 'all' | UnovaTrackCategory;

const JUKEBOX_FILTERS: readonly { id: JukeboxFilter; fr: string; en: string }[] = [
  { id: 'all', fr: 'Tous', en: 'All' },
  { id: 'boss', fr: 'Boss', en: 'Boss' },
  { id: 'town', fr: 'Villes', en: 'Towns' },
  { id: 'route', fr: 'Routes', en: 'Routes' },
];

/** Authentic Nintendo DS ◈ (G)(E)(A)(R) top-bar logo! */
function CgearLogo({ accent }: { accent: string }) {
  return (
    <span className="inline-flex items-center gap-0.5 select-none" aria-hidden="true">
      <svg viewBox="0 0 24 14" className="h-3 w-5 shrink-0">
        <polygon points="5,3 9,5.5 5,8 1,5.5" fill="#ffffff" />
        <polygon points="10,0.5 14,3 10,5.5 6,3" fill="#ffffff" />
        <polygon points="10,8.5 14,11 10,13.5 6,11" fill="#ffffff" />
        <polygon points="15,4.5 19,7 15,9.5 11,7" fill={accent} />
      </svg>
      {(['G', 'E', 'A', 'R'] as const).map((ch) => (
        <span
          key={ch}
          className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white font-mono text-[8.5px] font-black leading-none text-slate-950"
        >
          {ch}
        </span>
      ))}
    </span>
  );
}

export function CgearWidget() {
  const team = useTeam();
  const visible = useCgearVisible();
  const polePref = useUnovaPolePref();
  const seasonPref = useUnovaSeasonPref();
  const skinId = useCgearSkin();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activePole = resolveUnovaPole(pathname, polePref);
  const activeSeason = resolveUnovaSeason(seasonPref);
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const enabled = !!me.data && team === 'unova';
  const membership = useMembership(enabled);
  const lists = useLists();
  const audio = useUnovaAudio();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<CgearView>('hub');
  const [selectedTrack, setSelectedTrack] = useState<UnovaTrackId>('driftveil-city');
  const [catFilter, setCatFilter] = useState<JukeboxFilter>('all');
  const [skinFilter, setSkinFilter] = useState<SkinFilter>('all');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (team !== 'unova') {
      setOpen(false);
      return;
    }
    const id = window.setInterval(() => setNow(new Date()), open ? 1000 : 15_000);
    return () => window.clearInterval(id);
  }, [team, open]);

  useEffect(() => {
    if (audio.id) setSelectedTrack(audio.id);
  }, [audio.id]);

  const filteredTracks = useMemo(
    () => (catFilter === 'all' ? UNOVA_JUKEBOX_TRACKS : UNOVA_JUKEBOX_TRACKS.filter((t) => t.category === catFilter)),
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
    return { caught: caught.size, shiny: shiny.size, myLists, totalLists: (lists.data ?? []).length };
  }, [membership.data, lists.data]);

  const filteredSkins = useMemo(() => {
    if (skinFilter === 'all') return CGEAR_SKIN_LIST;
    if (skinFilter === 'legendary') return CGEAR_SKIN_LIST.filter((s) => s.legendary);
    return CGEAR_SKIN_LIST.filter((s) => s.category === skinFilter);
  }, [skinFilter]);

  if (team !== 'unova' || !visible) return null;

  const skin = CGEAR_SKIN_META[skinId] ?? CGEAR_SKIN_LIST[0]!;
  const wallpaperUrl =
    skin.wallpaper === 'season' ? SEASON_DEERLING_WALLPAPER[activeSeason] : skin.wallpaper ?? null;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const seasonInfo = SEASON_LABELS[activeSeason];

  const currentTrackMeta = UNOVA_TRACK_BY_ID.get(audio.id ?? selectedTrack) ?? UNOVA_JUKEBOX_TRACKS[0]!;
  const pool = filteredTracks.length > 0 ? filteredTracks : UNOVA_JUKEBOX_TRACKS;
  const currentTrackIdx = Math.max(
    0,
    pool.findIndex((t) => t.id === currentTrackMeta.id),
  );

  const cycleTrack = (delta: number) => {
    const next = pool[(currentTrackIdx + delta + pool.length) % pool.length]!;
    setSelectedTrack(next.id);
    playUnovaTrack(next.id, { force: true });
  };

  const playRandomTrack = () => {
    const candidates = pool.filter((t) => t.id !== currentTrackMeta.id);
    const pick = (candidates.length ? candidates : pool)[Math.floor(Math.random() * (candidates.length || pool.length))]!;
    setSelectedTrack(pick.id);
    playUnovaTrack(pick.id, { force: true });
  };

  const goView = (next: CgearView) => {
    playCgearBeep(next === 'hub' ? 'prev' : 'next');
    setView((cur) => (cur === next ? 'hub' : next));
  };

  /* ── COLLAPSED AUTHENTIC OCTAGONAL MINI C-GEAR LAUNCHER ── */
  if (!open) {
    return (
      <div className="fixed bottom-[4.75rem] right-3 z-40 flex items-center gap-1.5 sm:bottom-5 sm:right-5">
        {audio.playing && audio.id && (
          <div
            className="cgear-oct-sm flex items-center overflow-hidden p-[2px] shadow-lg"
            style={{ backgroundColor: skin.bezel }}
          >
            <div className="cgear-oct-sm flex items-center bg-[#04070b] font-mono text-[10px] font-black text-white">
              <button
                type="button"
                onClick={() => {
                  playCgearBeep('next');
                  setView('jukebox');
                  setOpen(true);
                }}
                aria-label={fr ? 'Ouvrir le Jukebox Unys' : 'Open Unova Jukebox'}
                className="flex cursor-pointer items-center gap-1 px-2.5 py-1.5 hover:bg-white/10"
              >
                <span className="animate-pulse text-emerald-400">♪</span>
                <span className="max-w-[96px] truncate">{fr ? currentTrackMeta.fr : currentTrackMeta.en}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopUnovaMusic();
                  playCgearBeep('prev');
                }}
                aria-label={fr ? 'Arrêter la musique' : 'Stop music'}
                className="cursor-pointer border-l border-white/15 px-2 py-1.5 text-rose-400 hover:bg-rose-500/20"
              >
                ⏹
              </button>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            playCgearBeep('ok');
            setView('hub');
            setOpen(true);
          }}
          aria-label={fr ? 'Ouvrir le C-Gear' : 'Open C-Gear'}
          title="C-Gear · Nintendo DS"
          className="cgear-oct-sm cursor-pointer p-[2.5px] shadow-[0_8px_22px_rgba(0,0,0,0.68)] transition hover:scale-[1.03] active:scale-95"
          style={{ background: `linear-gradient(180deg, ${skin.bezel} 0%, #e2e8f0 50%, ${skin.bezel} 100%)` }}
        >
          <span className="cgear-oct-sm flex items-center gap-2 bg-[#04070b] px-3 py-1.5 text-white">
            <span className="tnum font-mono text-[10px] font-black tracking-tight" style={{ color: skin.accent }}>
              {hh}:{mm}
            </span>
            <CgearLogo accent={skin.accent} />
            <span className="text-[10px]" aria-hidden="true">{seasonInfo.icon}</span>
          </span>
        </button>
      </div>
    );
  }

  /* ── EXPANDED AUTHENTIC NINTENDO DS C-GEAR CONSOLE ── */
  return (
    <aside
      aria-label="C-Gear Unys"
      className="cgear-oct fixed bottom-[4.75rem] right-3 z-40 w-[min(95vw,366px)] p-[5px] text-slate-100 shadow-[0_24px_52px_-8px_rgba(0,0,0,0.9)] sm:bottom-5 sm:right-5"
      style={{
        backgroundColor: skin.bezel,
        boxShadow: `0 22px 48px -8px rgba(0,0,0,0.88), 0 0 28px -10px ${skin.glow}`,
      }}
    >
      {/* Crisp white beveled inner DS trim matching real Pokémon B&W C-Gear */}
      <div className="cgear-oct-in bg-[#eef4f8] p-[2px]">
        <div
          className="cgear-oct-screen relative overflow-hidden"
          style={{ backgroundColor: skin.surface }}
        >
          {/* Official 256×192 DS Pixel-Art C-Gear Skin Backdrop (raw artwork, zero crop needed!) */}
          {wallpaperUrl ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[26px] overflow-hidden" aria-hidden="true">
              <img
                src={wallpaperUrl}
                alt=""
                className="pk-pixel h-full w-full object-cover object-center transition-opacity duration-200"
                style={{ opacity: view === 'hub' ? 0.96 : 0.24 }}
              />
              {/* Subtle dark bottom fade so the DS utility strip stays razor sharp */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    view === 'hub'
                      ? 'linear-gradient(180deg, rgba(3,6,10,0.16) 0%, rgba(3,6,10,0.06) 55%, rgba(3,6,10,0.72) 100%)'
                      : 'linear-gradient(180deg, rgba(4,8,14,0.84) 0%, rgba(4,8,14,0.92) 100%)',
                }}
              />
            </div>
          ) : (
            /* Classic / P2 Lab dark hexagonal honeycomb LCD pattern */
            <div
              className="cgear-hex-mesh pointer-events-none absolute inset-0"
              style={{ ['--cg-mesh' as string]: skin.accent }}
              aria-hidden="true"
            />
          )}

          {/* ── AUTHENTIC TOP DS TELEMETRY BAR: Clock · ◈ (G)(E)(A)(R) · [███] Battery · Wi-Fi ── */}
          <div className="relative z-10 flex items-center justify-between gap-2 bg-[#03060a]/95 px-4 pb-1.5 pt-2">
            <span className="tnum font-mono text-[12px] font-black tracking-wider" style={{ color: skin.accent }}>
              {hh}:{mm}
            </span>
            <CgearLogo accent={skin.accent} />
            <div className="flex items-center gap-2">
              {/* Iconic green [███] DS battery icon */}
              <span className="inline-flex items-center gap-[2px] font-mono text-[10px] font-black" style={{ color: skin.accent }} aria-hidden="true">
                <span>[</span>
                <span className="inline-block h-2 w-1 bg-current" />
                <span className="inline-block h-2 w-1 bg-current" />
                <span className="inline-block h-2 w-1 bg-current" />
                <span>]</span>
              </span>
              {/* Authentic DS Wi-Fi signal bars */}
              <span className="inline-flex items-end gap-[1.5px] rounded-[2px] border border-emerald-400/60 px-1 py-0.5" aria-hidden="true">
                <span className="h-1 w-[2px] bg-white" />
                <span className="h-1.5 w-[2px] bg-white" />
                <span className="h-2.5 w-[2px] bg-white" />
              </span>
            </div>
          </div>

          {/* ── MAIN SCREEN AREA (FIXED DS 4:3 PROPORTION ON HUB, SCROLLABLE PANEL IN SUB-VIEWS) ── */}
          <div className="relative z-10 min-h-[240px] px-3 pb-2 pt-1.5">
            {/* VIEW 0: AUTHENTIC NINTENDO DS C-GEAR HOME HUB */}
            {view === 'hub' && (
              <div className="flex min-h-[224px] flex-col justify-between">
                <div className="flex flex-1 items-center justify-between gap-2 py-1">
                  {/* Left: Unobstructed DS Skin Artwork Window + subtle Season/Pole HUD tag */}
                  <div className="flex flex-col items-start justify-end self-stretch pb-1">
                    <span className="rounded border border-white/15 bg-black/65 px-2 py-0.5 font-mono text-[9px] font-black tracking-wider text-slate-200">
                      {seasonInfo.icon} {fr ? seasonInfo.fr.toUpperCase() : seasonInfo.en.toUpperCase()}
                    </span>
                    {me.data && (
                      <span className="mt-1 rounded border border-white/15 bg-black/65 px-2 py-0.5 font-mono text-[9.5px] font-bold text-slate-200">
                        <span className="tnum font-black" style={{ color: skin.accent }}>{stats.caught}</span>{' '}
                        <span className="text-slate-400">·</span>{' '}
                        <span className="tnum font-black text-amber-300">✦{stats.shiny}</span>
                      </span>
                    )}
                  </div>

                  {/* Right: THE 3 ICONIC COLORED VERTICAL HEXAGONAL BUTTONS + DIAGONAL CALLOUTS! */}
                  <div className="flex flex-col items-end gap-2.5 pr-1">
                    {/* 1. CRIMSON HEX (IR) -> PÔLES */}
                    <button
                      type="button"
                      onClick={() => goView('poles')}
                      className="group flex cursor-pointer items-center gap-1.5 transition hover:scale-105 active:scale-95"
                    >
                      <span className="cgear-hex flex h-11 w-12 items-center justify-center bg-[#dc2626] p-[3px] shadow-[0_0_12px_rgba(220,38,38,0.5)]">
                        <span className="cgear-hex flex h-full w-full items-center justify-center bg-[#5a1620]">
                          <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-white bg-slate-400/70" />
                        </span>
                      </span>
                      <span className="flex flex-col items-start">
                        <span className="font-mono text-[8px] font-bold tracking-widest text-rose-300">IR · PÔLES</span>
                        <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-black tracking-wide text-white group-hover:text-rose-200">
                          {fr ? UNOVA_POLE_META[activePole].zoneFr.split('·')[0]!.trim().slice(0, 12) : activePole.toUpperCase()}
                        </span>
                      </span>
                    </button>

                    {/* 2. BLUE / LIME HEX (ONLINE) -> OST 5G JUKEBOX */}
                    <button
                      type="button"
                      onClick={() => goView('jukebox')}
                      className="group flex cursor-pointer items-center gap-1.5 transition hover:scale-105 active:scale-95"
                    >
                      <span className="cgear-hex flex h-11 w-12 items-center justify-center bg-[#0284c7] p-[3px] shadow-[0_0_14px_rgba(34,211,238,0.55)]">
                        <span
                          className={`cgear-hex flex h-full w-full items-center justify-center ${
                            audio.playing ? 'bg-[#22c55e]' : 'bg-[#15803d]'
                          }`}
                        >
                          <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-white bg-white/30 text-[8px] font-black text-white">
                            {audio.playing ? '♪' : ''}
                          </span>
                        </span>
                      </span>
                      <span className="flex flex-col items-start">
                        <span className="font-mono text-[8px] font-bold tracking-widest text-cyan-300">ONLINE · OST</span>
                        <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-black tracking-wide text-white group-hover:text-cyan-200">
                          {audio.playing ? '▶ JUKEBOX 5G' : '♪ 39 OST 5G'}
                        </span>
                      </span>
                    </button>

                    {/* 3. ORANGE / AMBER HEX (WIRELESS) -> SAISON & STATS */}
                    <button
                      type="button"
                      onClick={() => goView('stats')}
                      className="group flex cursor-pointer items-center gap-1.5 transition hover:scale-105 active:scale-95"
                    >
                      <span className="cgear-hex flex h-11 w-12 items-center justify-center bg-[#f59e0b] p-[3px] shadow-[0_0_12px_rgba(245,158,11,0.5)]">
                        <span className="cgear-hex flex h-full w-full items-center justify-center bg-[#593506]">
                          <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-white bg-amber-300/60" />
                        </span>
                      </span>
                      <span className="flex flex-col items-start">
                        <span className="font-mono text-[8px] font-bold tracking-widest text-amber-300">WIRELESS</span>
                        <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-black tracking-wide text-white group-hover:text-amber-200">
                          {fr ? 'SAISONS & DEX' : 'SEASONS & DEX'}
                        </span>
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* SUB-VIEW HEADER BAR (when inside any module) */}
            {view !== 'hub' && (
              <div className="mb-2 flex items-center justify-between border-b border-white/15 pb-1.5">
                <button
                  type="button"
                  onClick={() => goView('hub')}
                  className="cursor-pointer rounded border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-black text-white hover:bg-white/20"
                >
                  ◂ C-GEAR
                </button>
                <span className="font-mono text-[10px] font-black tracking-widest uppercase" style={{ color: skin.accent }}>
                  {view === 'stats'
                    ? fr ? 'WIRELESS · SAISONS & STATS' : 'WIRELESS · SEASONS & STATS'
                    : view === 'jukebox'
                      ? 'ONLINE · JUKEBOX OST 5G'
                      : view === 'poles'
                        ? fr ? 'IR · 5 PÔLES D’UNYS' : 'IR · 5 UNOVA POLES'
                        : view === 'skins'
                          ? fr ? 'HABILLAGES C-GEAR (DS)' : 'DS C-GEAR SKINS'
                          : fr ? 'QUÊTE · VÉRITÉ OU IDÉAL' : 'QUEST · TRUTH OR IDEAL'}
                </span>
              </div>
            )}

            {/* VIEW 1: STATS & UNOVA 4 SEASONS */}
            {view === 'stats' && (
              <div className="max-h-[214px] space-y-2 overflow-y-auto pr-0.5">
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-lg border border-white/15 bg-black/55 p-1.5">
                    <p className="font-mono text-[8.5px] font-bold uppercase text-slate-400">{fr ? 'Attrapés' : 'Caught'}</p>
                    <p className="tnum font-mono text-sm font-black" style={{ color: skin.accent }}>
                      {me.data ? stats.caught : '—'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/15 bg-black/55 p-1.5">
                    <p className="font-mono text-[8.5px] font-bold uppercase text-slate-400">Shinies</p>
                    <p className="tnum font-mono text-sm font-black text-amber-300">
                      {me.data ? stats.shiny : '—'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/15 bg-black/55 p-1.5">
                    <p className="font-mono text-[8.5px] font-bold uppercase text-slate-400">{fr ? 'Listes' : 'Lists'}</p>
                    <p className="tnum font-mono text-sm font-black text-white">
                      {me.data ? stats.totalLists : '—'}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-white/15 bg-black/55 p-2">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[9.5px] font-black tracking-wider text-slate-300">
                      {fr ? 'SAISON D’UNYS' : 'UNOVA SEASON'}
                    </span>
                    <span className="font-mono text-[9.5px] font-bold" style={{ color: skin.accent }}>
                      {seasonInfo.icon} {fr ? seasonInfo.fr : seasonInfo.en}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {UNOVA_SEASON_PREFS.map((s) => {
                      const active = seasonPref === s;
                      const meta = SEASON_LABELS[s];
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => {
                            playCgearBeep('ok');
                            setUnovaSeasonPref(s);
                          }}
                          title={fr ? meta.fr : meta.en}
                          className="flex cursor-pointer flex-col items-center gap-0.5 rounded border px-1 py-1 text-[9px] font-bold transition"
                          style={
                            active
                              ? { borderColor: skin.accent, backgroundColor: `${skin.accent}2c`, color: '#fff' }
                              : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(226,232,240,0.75)' }
                          }
                        >
                          <span className="text-xs leading-none">{meta.icon}</span>
                          <span className="truncate">{s === 'auto' ? 'Auto' : (fr ? meta.fr : meta.en).slice(0, 4)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {stats.myLists.length > 0 && (
                  <div className="space-y-1">
                    {stats.myLists.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          playCgearBeep('next');
                          navigate(`/lists/${l.id}`);
                          setOpen(false);
                        }}
                        className="block w-full cursor-pointer rounded border border-white/12 bg-black/50 px-2 py-1 text-left hover:bg-white/10"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="truncate font-bold text-slate-100">{l.name}</span>
                          <span className="tnum font-mono font-black" style={{ color: skin.accent }}>{l.pct}%</span>
                        </div>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                          <div className="h-full rounded-full" style={{ width: `${l.pct}%`, background: `linear-gradient(90deg, ${skin.accent}, ${skin.accent2})` }} />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* VIEW 2: GEN 5 JUKEBOX (39 OFFICIAL BW1 & BW2 MP3 OSTs) */}
            {view === 'jukebox' && (
              <div className="space-y-1.5">
                <div className="rounded-lg border border-white/15 bg-black/65 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[10.5px] font-black text-white">
                        {audio.playing ? '▶ ' : '♪ '}
                        {fr ? currentTrackMeta.fr : currentTrackMeta.en}
                      </p>
                      <p className="truncate text-[9.5px] text-slate-400">
                        {fr ? currentTrackMeta.placeFr : currentTrackMeta.placeEn}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button type="button" onClick={() => cycleTrack(-1)} aria-label="Prev" className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-white/15 bg-white/5 text-[10px] hover:bg-white/15">⏮</button>
                      <button
                        type="button"
                        onClick={() => {
                          if (audio.playing && audio.id === currentTrackMeta.id) stopUnovaMusic();
                          else playUnovaTrack(currentTrackMeta.id, { force: true });
                        }}
                        aria-label={audio.playing ? 'Stop' : 'Play'}
                        className="flex h-6 w-7 cursor-pointer items-center justify-center rounded text-[10px] font-black text-slate-950"
                        style={{ backgroundColor: skin.accent }}
                      >
                        {audio.playing ? '⏹' : '▶'}
                      </button>
                      <button type="button" onClick={() => cycleTrack(1)} aria-label="Next" className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-white/15 bg-white/5 text-[10px] hover:bg-white/15">⏭</button>
                      <button type="button" onClick={playRandomTrack} aria-label="Shuffle" className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-white/15 bg-white/5 text-[10px] hover:bg-white/15">🎲</button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="text-[10px] text-slate-400">🔊</span>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={audio.volume}
                      onChange={(e) => setUnovaVolume(Number(e.target.value))}
                      aria-label="Volume"
                      className="h-1 flex-1 cursor-pointer accent-emerald-400"
                    />
                    <span className="tnum w-7 text-right font-mono text-[9px] text-slate-300">
                      {Math.round(audio.volume * 100)}%
                    </span>
                  </div>
                </div>

                <div className="flex gap-1">
                  {JUKEBOX_FILTERS.map((f) => {
                    const active = catFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          playCgearBeep('next');
                          setCatFilter(f.id);
                        }}
                        className="flex-1 cursor-pointer rounded border py-0.5 font-mono text-[9px] font-bold transition"
                        style={
                          active
                            ? { borderColor: skin.accent, backgroundColor: `${skin.accent}28`, color: '#fff' }
                            : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(226,232,240,0.72)' }
                        }
                      >
                        {fr ? f.fr : f.en}
                      </button>
                    );
                  })}
                </div>

                <div className="max-h-[108px] space-y-1 overflow-y-auto pr-0.5">
                  {filteredTracks.map((tr) => {
                    const isNow = audio.playing && audio.id === tr.id;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => {
                          setSelectedTrack(tr.id);
                          if (isNow) stopUnovaMusic();
                          else playUnovaTrack(tr.id, { force: true });
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded border px-2 py-1 text-left transition"
                        style={
                          isNow
                            ? { borderColor: skin.accent, backgroundColor: `${skin.accent}28`, color: '#fff' }
                            : { borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(0,0,0,0.45)', color: 'rgba(226,232,240,0.88)' }
                        }
                      >
                        <span className="truncate text-[10px] font-bold">
                          {isNow ? '▶ ' : '♪ '}
                          {fr ? tr.fr : tr.en}
                        </span>
                        <span className="shrink-0 font-mono text-[8.5px] text-slate-400">
                          {tr.category === 'boss' ? '⚔' : tr.category === 'town' ? '🏙' : '🗺'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* VIEW 3: 5 UNOVA POLES */}
            {view === 'poles' && (
              <div className="grid grid-cols-2 gap-1.5">
                {UNOVA_POLE_PREFS.map((p) => {
                  const active = polePref === p;
                  const isResolved = p !== 'auto' && activePole === p;
                  const meta = p === 'auto' ? null : UNOVA_POLE_META[p];
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setUnovaPolePref(p);
                        if (p === 'auto') playCgearBeep('ok');
                        else playUnovaChime(p, 0.85);
                      }}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left transition"
                      style={
                        active
                          ? { borderColor: skin.accent, backgroundColor: `${skin.accent}2c`, color: '#fff' }
                          : { borderColor: isResolved ? `${skin.accent}60` : 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(0,0,0,0.55)', color: 'rgba(226,232,240,0.9)' }
                      }
                    >
                      {meta ? (
                        <img src={BW_SPRITE(meta.dexLight)} alt="" className="pk-pixel h-7 w-7 shrink-0 object-contain" />
                      ) : (
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white/10 text-xs">⬡</span>
                      )}
                      <span className="min-w-0 truncate text-[10px] font-extrabold">
                        {fr ? POLE_LABELS[p].fr : POLE_LABELS[p].en}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* VIEW 4: ALL 48 OFFICIAL NINTENDO DS C-GEAR SKINS (BW + B2W2) WITH FILTERS & RANDOMIZER! */}
            {view === 'skins' && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1">
                  {SKIN_FILTERS.map((f) => {
                    const active = skinFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          playCgearBeep('next');
                          setSkinFilter(f.id);
                        }}
                        className="flex-1 cursor-pointer rounded border py-0.5 font-mono text-[9px] font-bold transition"
                        style={
                          active
                            ? { borderColor: skin.accent, backgroundColor: `${skin.accent}2c`, color: '#fff' }
                            : { borderColor: 'rgba(255,255,255,0.14)', color: 'rgba(226,232,240,0.75)' }
                        }
                      >
                        {fr ? f.fr : f.en}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    title={fr ? 'Skin aléatoire' : 'Random skin'}
                    aria-label={fr ? 'Skin aléatoire' : 'Random skin'}
                    onClick={() => {
                      playCgearBeep('ok');
                      const pool = filteredSkins.filter((s) => s.id !== skinId);
                      const pick = (pool.length ? pool : filteredSkins)[Math.floor(Math.random() * (pool.length || filteredSkins.length))]!;
                      setCgearSkin(pick.id);
                    }}
                    className="flex h-6 w-7 shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 bg-white/5 text-xs hover:bg-white/15"
                  >
                    🎲
                  </button>
                </div>

                <div className="grid max-h-[186px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                  {filteredSkins.map((m) => {
                    const active = skinId === m.id;
                    const thumb = m.wallpaper === 'season' ? SEASON_DEERLING_WALLPAPER[activeSeason] : m.wallpaper;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          playCgearBeep('ok');
                          setCgearSkin(m.id);
                        }}
                        className="relative flex h-14 cursor-pointer items-end overflow-hidden rounded-lg border-2 p-1 text-left transition hover:scale-[1.02]"
                        style={{
                          backgroundColor: m.surface,
                          borderColor: active ? m.accent : 'rgba(255,255,255,0.18)',
                        }}
                      >
                        {thumb && (
                          <img
                            src={thumb}
                            alt=""
                            loading="lazy"
                            className="pk-pixel pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
                          />
                        )}
                        <span className="relative z-10 max-w-full truncate rounded bg-black/80 px-1.5 py-0.5 font-mono text-[9px] font-black text-white">
                          {active ? '✓ ' : ''}{fr ? m.fr : m.en}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* VIEW 5: QUEST REPLAYS */}
            {view === 'replay' && (
              <div className="space-y-1.5">
                {[
                  { icon: '🎡', fr: 'Acte I — Grande Roue de Méanville', en: 'Act I — Nimbasa Ferris Wheel', fn: () => openUnovaFerrisWheel('replay') },
                  { icon: '🛸', fr: 'Acte II — Frégate Plasma (Infiltration)', en: 'Act II — Plasma Frigate (Stealth)', fn: () => openUnovaNsRoom('replay') },
                  { icon: '⚔️', fr: 'Acte III — Palais de N (N & Ghetis)', en: "Act III — N's Castle (N & Ghetsis)", fn: () => openUnovaBattle('replay') },
                  { icon: '🐉', fr: 'Épilogue — Les Adieux de N', en: "Epilogue — N's Farewell", fn: () => openUnovaFarewell('replay') },
                ].map((item) => (
                  <button
                    key={item.fr}
                    type="button"
                    onClick={() => {
                      playCgearBeep('ok');
                      setOpen(false);
                      item.fn();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-black/55 px-2.5 py-2 text-left text-[10.5px] font-bold text-slate-100 transition hover:bg-white/15"
                  >
                    <span>{item.icon}</span>
                    <span className="truncate">{fr ? item.fr : item.en}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ── AUTHENTIC BOTTOM DS C-GEAR UTILITY BAR: Radar Pie · Hex Ticker Pill · [🔧] [?] [⏻] Hex Buttons ── */}
          <div className="relative z-10 flex items-center justify-between gap-2 bg-black/85 px-3 pb-2.5 pt-1.5">
            {/* Iconic 4-slice C-Gear radar pie button -> Hub/Stats */}
            <button
              type="button"
              onClick={() => goView('hub')}
              title="Hub C-Gear"
              aria-label="C-Gear Hub"
              className="h-7 w-7 shrink-0 cursor-pointer rounded-full border-2 border-white/80 transition hover:scale-105"
              style={{
                background: 'conic-gradient(#ef4444 0 38%, #facc15 38% 64%, #38bdf8 64% 84%, #f8fafc 84% 100%)',
              }}
            />

            {/* Elongated translucent teal-framed C-Gear pill bar (Now Playing / Quick Status) */}
            <button
              type="button"
              onClick={() => goView('jukebox')}
              className="cgear-hex-pill flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border px-2.5 py-1 text-left font-mono text-[9.5px] font-bold text-slate-100 transition hover:bg-white/10"
              style={{ borderColor: skin.accent, backgroundColor: 'rgba(4,12,18,0.85)' }}
            >
              <span className={audio.playing ? 'animate-pulse text-emerald-400' : 'text-slate-400'}>♪</span>
              <span className="truncate">
                {audio.playing
                  ? fr ? currentTrackMeta.fr : currentTrackMeta.en
                  : fr ? 'Jukebox 5G · Prêt' : '5G Jukebox · Ready'}
              </span>
            </button>

            {/* The 3 Iconic Glowing Hexagonal Utility Buttons: 🔧 Skins · ? Quête · ⏻ Power */}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => goView('skins')}
                title={fr ? 'Skins C-Gear (DS)' : 'DS C-Gear Skins'}
                aria-label={fr ? 'Skins C-Gear' : 'C-Gear Skins'}
                className="cgear-hex flex h-7 w-8 cursor-pointer items-center justify-center text-[11px] font-black transition hover:scale-105"
                style={{
                  backgroundColor: view === 'skins' ? skin.accent : 'rgba(16,185,129,0.22)',
                  color: view === 'skins' ? '#04070b' : skin.accent,
                  boxShadow: `inset 0 0 0 1.5px ${skin.accent}`,
                }}
              >
                🔧
              </button>
              <button
                type="button"
                onClick={() => goView('replay')}
                title={fr ? 'Quête d’Unys' : 'Unova Quest'}
                aria-label={fr ? 'Quête d’Unys' : 'Unova Quest'}
                className="cgear-hex flex h-7 w-8 cursor-pointer items-center justify-center font-mono text-[11px] font-black transition hover:scale-105"
                style={{
                  backgroundColor: view === 'replay' ? skin.accent : 'rgba(16,185,129,0.22)',
                  color: view === 'replay' ? '#04070b' : skin.accent,
                  boxShadow: `inset 0 0 0 1.5px ${skin.accent}`,
                }}
              >
                ?
              </button>
              <button
                type="button"
                onClick={() => {
                  playCgearBeep('prev');
                  setOpen(false);
                }}
                title={fr ? 'Fermer le C-Gear' : 'Power off C-Gear'}
                aria-label={fr ? 'Fermer le C-Gear' : 'Close C-Gear'}
                className="cgear-hex flex h-7 w-8 cursor-pointer items-center justify-center text-xs font-black transition hover:scale-105"
                style={{
                  backgroundColor: 'rgba(16,185,129,0.22)',
                  color: skin.accent,
                  boxShadow: `inset 0 0 0 1.5px ${skin.accent}`,
                }}
              >
                ⏻
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
