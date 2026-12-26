/**
 * Ultra-faithful collapsible Nintendo DS *Pokémon Black & White* C-Gear!
 *
 * Authentic DS bottom-screen architecture:
 * - Chamfered octagonal DS bezel + white inner bevel + jet-black recessed LCD + live clock / ◈ G·E·A·R logo / [███] battery / Wi-Fi bars
 * - All 48 official 256×192 DS pixel-art C-Gear skins (BW + B2W2) with Fixed / Per-Session / Per-Tab randomizer!
 * - Authentic Home Hub with the iconic vertical trio of colored Hexagonal buttons:
 *     - CRIMSON HEX (`IR`)        -> AMIS & QR (Friend Code copy + instant QR code + pending friend requests & friends list)
 *     - BLUE/LIME HEX (`ONLINE`)  -> OST 5G (Persistent 39-track official BW1/BW2 MP3 Jukebox)
 *     - AMBER HEX (`WIRELESS`)    -> PÔLES & SAISONS (5 Gen 5 Poles + 4 Unova Seasons + Dex/Lists stats)
 * - Authentic bottom DS utility bar:
 *     - Dynamic 4-slice Radar Pie -> RADAR LIVE (Notifications, « Je l'ai » friend offers, live Raids & active Events!)
 *     - Elongated central LED ticker pill (Now Playing / Live Unread Alerts / Status)
 *     - 3 glowing hex buttons (🔧 48 Skins + Random · ? Quête · ⏻ Power)
 */
import { buildHuntMatcher, type AppNotification } from '@mydexpogo/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { copyText } from '../lib/api.js';
import { useMe } from '../lib/auth.js';
import { useDataset } from '../lib/dataset.js';
import { fmtCode } from '../lib/errors.js';
import { playCgearBeep, playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { useFriendRequests, useFriends, useLists, useMembership } from '../lib/lists.js';
import { currentRaidBosses, eventStatus, eventTitle, liveName, useEvents, useRaids, type RaidTier } from '../lib/live.js';
import { useNotifications } from '../lib/social.js';
import {
  CGEAR_SKIN_LIST,
  CGEAR_SKIN_META,
  SEASON_DEERLING_WALLPAPER,
  UNOVA_POLE_META,
  UNOVA_POLE_PREFS,
  UNOVA_SEASON_PREFS,
  ensureRandomCgearSkinForSession,
  resolveUnovaPole,
  resolveUnovaSeason,
  rollRandomCgearSkin,
  setCgearSkin,
  setCgearSkinRandomMode,
  setUnovaPolePref,
  setUnovaSeasonPref,
  useCgearSkin,
  useCgearSkinRandomMode,
  useCgearVisible,
  useTeam,
  useUnovaPolePref,
  useUnovaSeasonPref,
  type CgearSkinRandomMode,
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
import { FriendQr } from './FriendQr.js';

type CgearView = 'hub' | 'ir' | 'radar' | 'wireless' | 'jukebox' | 'skins' | 'replay';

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

const RANDOM_SKIN_MODES: readonly { id: CgearSkinRandomMode; fr: string; en: string }[] = [
  { id: 'off', fr: 'Fixe', en: 'Fixed' },
  { id: 'session', fr: 'Session', en: 'Session' },
  { id: 'tab', fr: 'Onglets', en: 'Tabs' },
];

type JukeboxFilter = 'all' | UnovaTrackCategory;

const JUKEBOX_FILTERS: readonly { id: JukeboxFilter; fr: string; en: string }[] = [
  { id: 'all', fr: 'Tous', en: 'All' },
  { id: 'boss', fr: 'Boss', en: 'Boss' },
  { id: 'town', fr: 'Villes', en: 'Towns' },
  { id: 'route', fr: 'Routes', en: 'Routes' },
];

function bossHuntSource(tier: RaidTier) {
  return tier === 'mega' ? 'megaRaid' : tier.startsWith('shadow') ? 'shadowRaid' : 'raid';
}

function notifLine(n: AppNotification, fr: boolean): { icon: string; text: string; to: string } {
  const who = n.actor?.username ?? (fr ? 'Un ami' : 'A friend');
  const list = n.list?.name;
  const count = typeof n.data.count === 'number' ? n.data.count : 1;
  switch (n.type) {
    case 'offer':
      return {
        icon: '🤝',
        text: fr ? `${who} a ${count > 1 ? `${count} Pokémon` : 'un Pokémon'}${list ? ` · ${list}` : ''}` : `${who} has ${count} Pokémon${list ? ` · ${list}` : ''}`,
        to: n.list ? `/lists/${n.list.id}` : '/notifications',
      };
    case 'offer_caught':
      return {
        icon: '✓',
        text: fr ? `${who} a attrapé ton offre${list ? ` (${list})` : ''}` : `${who} caught your offer${list ? ` (${list})` : ''}`,
        to: '/notifications',
      };
    case 'friend_request':
      return { icon: '📨', text: fr ? `${who} veut être ton ami` : `${who} sent a friend request`, to: '/friends' };
    case 'friend_accepted':
      return { icon: '✨', text: fr ? `${who} a accepté ta demande` : `${who} accepted your request`, to: '/friends' };
    case 'raid':
      return { icon: '⚔️', text: fr ? 'Pokémon recherché en Raid !' : 'Wanted Pokémon in Raids!', to: '/game?tab=hunts' };
    case 'spawn':
      return { icon: '🌿', text: fr ? 'Pokémon recherché en événement !' : 'Wanted Pokémon in an event!', to: '/game?tab=hunts' };
    case 'quest':
      return { icon: '📋', text: fr ? 'Pokémon recherché en quête !' : 'Wanted Pokémon in research!', to: '/game?tab=hunts' };
    default:
      return { icon: '🔔', text: fr ? 'Nouvelle notification' : 'New notification', to: '/notifications' };
  }
}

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
  const skinRandomMode = useCgearSkinRandomMode();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activePole = resolveUnovaPole(pathname, polePref);
  const activeSeason = resolveUnovaSeason(seasonPref);
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const enabled = !!me.data && team === 'unova';
  const membership = useMembership(enabled);
  const lists = useLists(enabled);
  const notifications = useNotifications(enabled);
  const audio = useUnovaAudio();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<CgearView>('hub');
  const [wirelessTab, setWirelessTab] = useState<'poles' | 'stats'>('poles');
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<UnovaTrackId>('driftveil-city');
  const [catFilter, setCatFilter] = useState<JukeboxFilter>('all');
  const [skinFilter, setSkinFilter] = useState<SkinFilter>('all');
  const [now, setNow] = useState(() => new Date());

  // Lazy social & live feeds: only fetched when the corresponding C-Gear panel is actually opened.
  const irOpen = open && view === 'ir';
  const radarOpen = open && view === 'radar';
  const friends = useFriends(enabled && (irOpen || radarOpen));
  const friendRequests = useFriendRequests(enabled && irOpen);
  const dataset = useDataset();
  const raids = useRaids(radarOpen);
  const events = useEvents(radarOpen);

  // Automatic DS C-Gear skin randomizer (per-session on startup, or per main tab switch)
  const prevTabRef = useRef<string | null>(null);
  useEffect(() => {
    if (team !== 'unova') return;
    ensureRandomCgearSkinForSession();
  }, [team]);

  useEffect(() => {
    const tab = pathname.split('/')[1] || 'dex';
    if (prevTabRef.current === null) {
      prevTabRef.current = tab;
      return;
    }
    if (prevTabRef.current !== tab) {
      prevTabRef.current = tab;
      if (team === 'unova' && skinRandomMode === 'tab') {
        rollRandomCgearSkin();
      }
    }
  }, [pathname, team, skinRandomMode]);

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

  const sortedFriends = useMemo(() => {
    return [...(friends.data ?? [])]
      .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || Number(!!b.lucky) - Number(!!a.lucky) || a.username.localeCompare(b.username))
      .slice(0, 4);
  }, [friends.data]);

  const radarData = useMemo(() => {
    if (!radarOpen) return null;
    const nowMs = now.getTime();
    const idx = dataset.data;
    const matcher = me.data && membership.data?.length
      ? buildHuntMatcher(idx?.hunt ?? null, membership.data)
      : null;
    const activeEvents = (events.data ?? [])
      .filter((e) => eventStatus(e, nowMs) === 'current')
      .slice(0, 2)
      .map((e) => ({ id: e.eventID, title: eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID }) }));
    const bosses = currentRaidBosses(raids.data ?? [], events.data ?? [], nowMs).map((b) => ({
      name: liveName(b.name, b.image, idx, lang),
      tier: b.tier,
      wanted: !!matcher?.isWanted(b.image, b.name, bossHuntSource(b.tier), b.canBeShiny),
    }));
    const dedupBosses: typeof bosses = [];
    const seen = new Set<string>();
    for (const b of bosses.sort((a, b2) => Number(b2.wanted) - Number(a.wanted))) {
      if (seen.has(b.name)) continue;
      seen.add(b.name);
      dedupBosses.push(b);
      if (dedupBosses.length >= 4) break;
    }
    const wantedCount = bosses.filter((b) => b.wanted).length;
    return { activeEvents, bosses: dedupBosses, wantedCount, loading: raids.isPending && events.isPending };
  }, [radarOpen, now, dataset.data, me.data, membership.data, raids.data, raids.isPending, events.data, events.isPending, lang]);

  if (team !== 'unova' || !visible) return null;

  const skin = CGEAR_SKIN_META[skinId] ?? CGEAR_SKIN_LIST[0]!;
  const wallpaperUrl =
    skin.wallpaper === 'season' ? SEASON_DEERLING_WALLPAPER[activeSeason] : skin.wallpaper ?? null;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const seasonInfo = SEASON_LABELS[activeSeason];

  const unreadCount = notifications.data?.unread ?? 0;
  const recentNotifs = (notifications.data?.items ?? []).slice(0, 3);
  const unreadSocial = (notifications.data?.items ?? []).filter(
    (n) => !n.readAt && (n.type === 'offer' || n.type === 'friend_request' || n.type === 'friend_accepted'),
  ).length;
  const pendingReqCount = friendRequests.data?.length ?? 0;

  // Dynamic 4-slice C-Gear Radar Pie proportions (Alerts/Offers · Friends/Lists · Live/Shinies · Dex)
  const pieW1 = Math.max(12, Math.min(45, 16 + unreadCount * 7));
  const pieW2 = Math.max(16, Math.min(34, 18 + Math.min(16, (stats.totalLists || 1) * 3)));
  const pieW3 = Math.max(16, Math.min(34, 18 + Math.min(16, Math.round(stats.shiny / 10))));
  const pieStop1 = pieW1;
  const pieStop2 = pieStop1 + pieW2;
  const pieStop3 = Math.min(88, pieStop2 + pieW3);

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

  const handleCopyCode = async () => {
    if (!me.data?.friendCode) return;
    const ok = await copyText(me.data.friendCode);
    if (ok) {
      playCgearBeep('ok');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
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
          className="cgear-oct-sm relative cursor-pointer p-[2.5px] shadow-[0_8px_22px_rgba(0,0,0,0.68)] transition hover:scale-[1.03] active:scale-95"
          style={{ background: `linear-gradient(180deg, ${skin.bezel} 0%, #e2e8f0 50%, ${skin.bezel} 100%)` }}
        >
          <span className="cgear-oct-sm flex items-center gap-2 bg-[#04070b] px-3 py-1.5 text-white">
            <span className="tnum font-mono text-[10px] font-black tracking-tight" style={{ color: skin.accent }}>
              {hh}:{mm}
            </span>
            <CgearLogo accent={skin.accent} />
            {unreadCount > 0 ? (
              <span className="tnum rounded-full bg-rose-500 px-1.5 py-0.5 font-mono text-[9px] font-black leading-none text-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            ) : (
              <span className="text-[10px]" aria-hidden="true">{seasonInfo.icon}</span>
            )}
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
          {/* Official 256×192 DS Pixel-Art C-Gear Skin Backdrop */}
          {wallpaperUrl ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[26px] overflow-hidden" aria-hidden="true">
              <img
                src={wallpaperUrl}
                alt=""
                className="pk-pixel h-full w-full object-cover object-center transition-opacity duration-200"
                style={{ opacity: view === 'hub' ? 0.96 : 0.24 }}
              />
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
              <span className="inline-flex items-center gap-[2px] font-mono text-[10px] font-black" style={{ color: skin.accent }} aria-hidden="true">
                <span>[</span>
                <span className="inline-block h-2 w-1 bg-current" />
                <span className="inline-block h-2 w-1 bg-current" />
                <span className="inline-block h-2 w-1 bg-current" />
                <span>]</span>
              </span>
              <span className="inline-flex items-end gap-[1.5px] rounded-[2px] border border-emerald-400/60 px-1 py-0.5" aria-hidden="true">
                <span className="h-1 w-[2px] bg-white" />
                <span className="h-1.5 w-[2px] bg-white" />
                <span className="h-2.5 w-[2px] bg-white" />
              </span>
            </div>
          </div>

          {/* ── MAIN SCREEN AREA ── */}
          <div className="relative z-10 min-h-[240px] px-3 pb-2 pt-1.5">
            {/* VIEW 0: AUTHENTIC NINTENDO DS C-GEAR HOME HUB */}
            {view === 'hub' && (
              <div className="flex min-h-[224px] flex-col justify-between">
                <div className="flex flex-1 items-center justify-between gap-2 py-1">
                  {/* Left: Unobstructed DS Skin Artwork Window + Season/Dex HUD tags */}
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

                  {/* Right: THE 3 ICONIC COLORED VERTICAL HEXAGONAL BUTTONS (IR / ONLINE / WIRELESS) */}
                  <div className="flex flex-col items-end gap-2.5 pr-1">
                    {/* 1. CRIMSON HEX (IR) -> CODE AMI, QR & ÉCHANGES */}
                    <button
                      type="button"
                      onClick={() => goView('ir')}
                      className="group flex cursor-pointer items-center gap-1.5 transition hover:scale-105 active:scale-95"
                    >
                      <span className="relative">
                        <span className="cgear-hex flex h-11 w-12 items-center justify-center bg-[#dc2626] p-[3px] shadow-[0_0_12px_rgba(220,38,38,0.5)]">
                          <span className="cgear-hex flex h-full w-full items-center justify-center bg-[#5a1620]">
                            <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-white bg-slate-400/70" />
                          </span>
                        </span>
                        {unreadSocial > 0 && (
                          <span className="tnum absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[8.5px] font-black text-white ring-1 ring-black">
                            {unreadSocial}
                          </span>
                        )}
                      </span>
                      <span className="flex flex-col items-start">
                        <span className="font-mono text-[8px] font-bold tracking-widest text-rose-300">IR · ÉCHANGE</span>
                        <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-black tracking-wide text-white group-hover:text-rose-200">
                          {fr ? 'AMIS & QR' : 'FRIENDS & QR'}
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

                    {/* 3. ORANGE / AMBER HEX (WIRELESS) -> PÔLES, SAISONS & DEX */}
                    <button
                      type="button"
                      onClick={() => goView('wireless')}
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
                          {fr ? 'PÔLES & SAISONS' : 'POLES & SEASONS'}
                        </span>
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* SUB-VIEW HEADER BAR */}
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
                  {view === 'ir'
                    ? fr ? 'IR · CODE AMI & ÉCHANGES' : 'IR · FRIEND CODE & TRADES'
                    : view === 'radar'
                      ? fr ? 'RADAR LIVE · PASSANTS' : 'LIVE RADAR · PASSERBY'
                      : view === 'jukebox'
                        ? 'ONLINE · JUKEBOX OST 5G'
                        : view === 'wireless'
                          ? fr ? 'WIRELESS · PÔLES & SAISONS' : 'WIRELESS · POLES & SEASONS'
                          : view === 'skins'
                            ? fr ? 'HABILLAGES C-GEAR (DS)' : 'DS C-GEAR SKINS'
                            : fr ? 'QUÊTE · VÉRITÉ OU IDÉAL' : 'QUEST · TRUTH OR IDEAL'}
                </span>
              </div>
            )}

            {/* VIEW 1: IR · FRIEND CODE, QR CODE & QUICK FRIENDS / OFFERS */}
            {view === 'ir' && (
              <div className="max-h-[214px] space-y-2 overflow-y-auto pr-0.5">
                {me.data ? (
                  <>
                    <div className="rounded-lg border border-rose-400/35 bg-black/60 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-[8.5px] font-bold uppercase tracking-wider text-rose-300">
                            {fr ? 'MON CODE AMI (IR)' : 'MY FRIEND CODE (IR)'}
                          </p>
                          <p className="tnum truncate font-mono text-xs font-black text-white">
                            {fmtCode(me.data.friendCode)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleCopyCode()}
                            className="cursor-pointer rounded border border-white/20 bg-white/10 px-2 py-1 font-mono text-[9.5px] font-black text-white hover:bg-white/20 active:scale-95"
                          >
                            {copied ? '✓' : fr ? 'Copier' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            aria-pressed={showQr}
                            onClick={() => {
                              playCgearBeep('ok');
                              setShowQr((v) => !v);
                            }}
                            className="cursor-pointer rounded border px-2 py-1 font-mono text-[9.5px] font-black transition active:scale-95"
                            style={
                              showQr
                                ? { borderColor: skin.accent, backgroundColor: skin.accent, color: '#04070b' }
                                : { borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(255,255,255,0.08)', color: '#fff' }
                            }
                          >
                            QR
                          </button>
                        </div>
                      </div>
                      {showQr && (
                        <div className="mt-2 flex flex-col items-center rounded-lg bg-white p-2">
                          <FriendQr code={me.data.friendCode} size={108} />
                        </div>
                      )}
                    </div>

                    {pendingReqCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          playCgearBeep('ok');
                          setOpen(false);
                          void navigate('/friends');
                        }}
                        className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-rose-400/50 bg-rose-500/20 px-2.5 py-1.5 font-mono text-[10px] font-black text-rose-100 hover:bg-rose-500/30"
                      >
                        <span>📨 {fr ? `${pendingReqCount} demande${pendingReqCount > 1 ? 's' : ''} d’ami en attente` : `${pendingReqCount} pending friend request${pendingReqCount > 1 ? 's' : ''}`}</span>
                        <span>▶</span>
                      </button>
                    )}

                    <div className="space-y-1">
                      <div className="flex items-center justify-between px-0.5 font-mono text-[9px] font-bold text-slate-400">
                        <span>{fr ? `MES AMIS (${friends.data?.length ?? 0})` : `MY FRIENDS (${friends.data?.length ?? 0})`}</span>
                        <button
                          type="button"
                          onClick={() => {
                            playCgearBeep('next');
                            setOpen(false);
                            void navigate('/friends');
                          }}
                          className="cursor-pointer font-black hover:underline"
                          style={{ color: skin.accent }}
                        >
                          {fr ? 'Ouvrir →' : 'Open →'}
                        </button>
                      </div>
                      {sortedFriends.length > 0 ? (
                        <div className="grid grid-cols-2 gap-1">
                          {sortedFriends.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => {
                                playCgearBeep('next');
                                setOpen(false);
                                void navigate(`/friends/${f.id}`);
                              }}
                              className="flex cursor-pointer items-center justify-between gap-1 rounded border border-white/15 bg-black/55 px-2 py-1.5 text-left transition hover:bg-white/12"
                            >
                              <span className="truncate text-[10px] font-bold text-slate-100">
                                {f.favorite ? '★ ' : ''}
                                {f.username}
                              </span>
                              <span className="shrink-0 text-[9px] text-amber-300">
                                {f.lucky ? '🍀' : `${f.lists ?? 0}`}
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="rounded border border-white/10 bg-black/45 px-2 py-2 text-center font-mono text-[9.5px] text-slate-400">
                          {friends.isPending
                            ? '…'
                            : fr ? 'Aucun ami enregistré — partage ton QR !' : 'No friends yet — share your QR!'}
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="rounded-lg border border-white/15 bg-black/55 p-3 text-center font-mono text-[10px] text-slate-300">
                    {fr ? 'Connecte-toi pour accéder à ton Code Ami, QR et échanges.' : 'Sign in to access your Friend Code, QR, and trades.'}
                  </p>
                )}
              </div>
            )}

            {/* VIEW 2: RADAR LIVE · 4-COLOR PASSERBY RADAR, NOTIFICATIONS & LIVE RAIDS/EVENTS */}
            {view === 'radar' && (
              <div className="max-h-[214px] space-y-2 overflow-y-auto pr-0.5">
                {/* 4-color legend strip mirroring the C-Gear Radar Pie */}
                <div className="grid grid-cols-4 gap-1 text-center font-mono text-[8.5px] font-black">
                  <div className="rounded border border-rose-400/35 bg-black/55 py-1 text-rose-300">
                    <div>● {fr ? 'NOTIFS' : 'ALERTS'}</div>
                    <div className="tnum text-[11px] text-white">{unreadCount}</div>
                  </div>
                  <div className="rounded border border-amber-400/35 bg-black/55 py-1 text-amber-300">
                    <div>● {fr ? 'AMIS' : 'FRIENDS'}</div>
                    <div className="tnum text-[11px] text-white">{me.data ? (friends.data?.length ?? '—') : '—'}</div>
                  </div>
                  <div className="rounded border border-sky-400/35 bg-black/55 py-1 text-sky-300">
                    <div>● RAIDS</div>
                    <div className="tnum text-[11px] text-white">{radarData ? radarData.bosses.length : '…'}</div>
                  </div>
                  <div className="rounded border border-white/25 bg-black/55 py-1 text-slate-200">
                    <div>● {fr ? 'CHASSES' : 'HUNTS'}</div>
                    <div className="tnum text-[11px] text-emerald-300">{radarData ? radarData.wantedCount : '…'}</div>
                  </div>
                </div>

                {/* Recent Notifications & Friend "I have it" Offers */}
                {me.data && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between px-0.5 font-mono text-[9px] font-bold text-slate-400">
                      <span>{fr ? 'PASSANTS & OFFRES' : 'PASSERBY & OFFERS'}</span>
                      <button
                        type="button"
                        onClick={() => {
                          playCgearBeep('next');
                          setOpen(false);
                          void navigate('/notifications');
                        }}
                        className="cursor-pointer font-black hover:underline"
                        style={{ color: skin.accent }}
                      >
                        {fr ? 'Tout voir →' : 'See all →'}
                      </button>
                    </div>
                    {recentNotifs.length > 0 ? (
                      recentNotifs.map((n) => {
                        const row = notifLine(n, fr);
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              playCgearBeep('next');
                              setOpen(false);
                              void navigate(row.to);
                            }}
                            className="flex w-full cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-left text-[9.5px] transition hover:bg-white/12"
                            style={{
                              borderColor: !n.readAt ? `${skin.accent}88` : 'rgba(255,255,255,0.12)',
                              backgroundColor: !n.readAt ? `${skin.accent}1c` : 'rgba(0,0,0,0.5)',
                            }}
                          >
                            <span>{row.icon}</span>
                            <span className="min-w-0 flex-1 truncate font-bold text-slate-100">{row.text}</span>
                            {!n.readAt && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />}
                          </button>
                        );
                      })
                    ) : (
                      <p className="rounded border border-white/10 bg-black/45 px-2 py-1.5 font-mono text-[9px] text-slate-400">
                        {fr ? 'Aucune alerte récente.' : 'No recent alerts.'}
                      </p>
                    )}
                  </div>
                )}

                {/* Unova Gate Live Ticker: Active Events & Raid Bosses right now */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between px-0.5 font-mono text-[9px] font-bold text-slate-400">
                    <span>{fr ? 'EN DIRECT · RAIDS & EVENTS' : 'LIVE · RAIDS & EVENTS'}</span>
                    <button
                      type="button"
                      onClick={() => {
                        playCgearBeep('next');
                        setOpen(false);
                        void navigate(radarData && radarData.wantedCount > 0 ? '/game?tab=hunts' : '/game');
                      }}
                      className="cursor-pointer font-black hover:underline"
                      style={{ color: skin.accent }}
                    >
                      {fr ? 'Jeu →' : 'Game →'}
                    </button>
                  </div>
                  {radarData?.loading ? (
                    <p className="rounded border border-white/10 bg-black/45 px-2 py-1.5 font-mono text-[9px] text-slate-400">
                      {fr ? 'Réception du signal…' : 'Receiving signal…'}
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {radarData?.activeEvents.map((ev) => (
                        <div key={ev.id} className="truncate rounded border border-white/12 bg-black/50 px-2 py-1 text-[9.5px] font-bold text-amber-200">
                          📅 {ev.title}
                        </div>
                      ))}
                      {radarData && radarData.bosses.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {radarData.bosses.map((b) => (
                            <span
                              key={b.name}
                              className="rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold"
                              style={
                                b.wanted
                                  ? { borderColor: skin.accent, backgroundColor: `${skin.accent}28`, color: '#fff' }
                                  : { borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(0,0,0,0.45)', color: '#cbd5e1' }
                              }
                            >
                              {b.wanted ? '★ ' : '⚔ '}
                              {b.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* VIEW 3: WIRELESS · 5 UNOVA POLES + 4 SEASONS & STATS */}
            {view === 'wireless' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1">
                  {([
                    { id: 'poles', fr: '5 Pôles d’Unys', en: '5 Unova Poles' },
                    { id: 'stats', fr: 'Saisons & Dex', en: 'Seasons & Dex' },
                  ] as const).map((tab) => {
                    const active = wirelessTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          playCgearBeep('next');
                          setWirelessTab(tab.id);
                        }}
                        className="cursor-pointer rounded border py-1 font-mono text-[9.5px] font-black transition"
                        style={
                          active
                            ? { borderColor: skin.accent, backgroundColor: `${skin.accent}2c`, color: '#fff' }
                            : { borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(0,0,0,0.45)', color: 'rgba(226,232,240,0.75)' }
                        }
                      >
                        {fr ? tab.fr : tab.en}
                      </button>
                    );
                  })}
                </div>

                {wirelessTab === 'poles' ? (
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
                ) : (
                  <div className="max-h-[180px] space-y-2 overflow-y-auto pr-0.5">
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
              </div>
            )}

            {/* VIEW 4: GEN 5 JUKEBOX (39 OFFICIAL BW1 & BW2 MP3 OSTs) */}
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

            {/* VIEW 5: ALL 48 OFFICIAL NINTENDO DS C-GEAR SKINS (BW + B2W2) + RANDOMIZER MODE */}
            {view === 'skins' && (
              <div className="space-y-1.5">
                {/* Random Skin Mode Selector (Fixed / Per-Session / Per-Tab) + instant Reroll */}
                <div className="flex items-center gap-1 rounded-lg border border-white/12 bg-black/50 p-1">
                  <span className="px-1 font-mono text-[8.5px] font-black text-slate-300" aria-hidden="true">🎲</span>
                  {RANDOM_SKIN_MODES.map((m) => {
                    const active = skinRandomMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          playCgearBeep('ok');
                          setCgearSkinRandomMode(m.id);
                        }}
                        className="flex-1 cursor-pointer rounded border py-0.5 font-mono text-[8.5px] font-black transition"
                        style={
                          active
                            ? { borderColor: skin.accent, backgroundColor: `${skin.accent}2c`, color: '#fff' }
                            : { borderColor: 'transparent', color: 'rgba(226,232,240,0.7)' }
                        }
                      >
                        {fr ? m.fr : m.en}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    title={fr ? 'Tirer un autre skin' : 'Roll another skin'}
                    aria-label={fr ? 'Tirer un autre skin' : 'Roll another skin'}
                    onClick={() => {
                      playCgearBeep('ok');
                      rollRandomCgearSkin(filteredSkins.map((s) => s.id));
                    }}
                    className="flex h-5 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-white/15 bg-white/10 font-mono text-[10px] font-black text-white hover:bg-white/20"
                  >
                    ↻
                  </button>
                </div>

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
                </div>

                <div className="grid max-h-[152px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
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
                          {active ? (skinRandomMode !== 'off' ? '🎲 ' : '✓ ') : ''}{fr ? m.fr : m.en}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* VIEW 6: QUEST REPLAYS */}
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

          {/* ── AUTHENTIC BOTTOM DS C-GEAR UTILITY BAR: Dynamic 4-Slice Radar Pie · LED Ticker Pill · [🔧] [?] [⏻] ── */}
          <div className="relative z-10 flex items-center justify-between gap-2 bg-black/85 px-3 pb-2.5 pt-1.5">
            {/* Iconic 4-slice C-Gear radar pie button -> Live Radar & Passerby Notifications */}
            <button
              type="button"
              onClick={() => goView('radar')}
              title={fr ? 'Radar Live & Passants' : 'Live Radar & Passerby'}
              aria-label={fr ? 'Radar Live & Passants' : 'Live Radar & Passerby'}
              aria-pressed={view === 'radar'}
              className={`relative h-7 w-7 shrink-0 cursor-pointer rounded-full border-2 transition hover:scale-105 ${
                view === 'radar' ? 'scale-105 border-white ring-2 ring-white/50' : 'border-white/80'
              }`}
              style={{
                background: `conic-gradient(#ef4444 0 ${pieStop1}%, #facc15 ${pieStop1}% ${pieStop2}%, #38bdf8 ${pieStop2}% ${pieStop3}%, #f8fafc ${pieStop3}% 100%)`,
              }}
            >
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500 ring-1 ring-black" aria-hidden="true" />
              )}
            </button>

            {/* Elongated Unova Gate LED Ticker Pill (Now Playing / Live Unread Alerts / Status) */}
            <button
              type="button"
              onClick={() => goView(!audio.playing && unreadCount > 0 ? 'radar' : 'jukebox')}
              className="cgear-hex-pill flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border px-2.5 py-1 text-left font-mono text-[9.5px] font-bold text-slate-100 transition hover:bg-white/10"
              style={{ borderColor: skin.accent, backgroundColor: 'rgba(4,12,18,0.85)' }}
            >
              {audio.playing ? (
                <>
                  <span className="animate-pulse text-emerald-400">♪</span>
                  <span className="truncate">{fr ? currentTrackMeta.fr : currentTrackMeta.en}</span>
                </>
              ) : unreadCount > 0 ? (
                <>
                  <span className="text-rose-400">●</span>
                  <span className="truncate">
                    {fr ? `${unreadCount} alerte${unreadCount > 1 ? 's' : ''} · Radar` : `${unreadCount} alert${unreadCount > 1 ? 's' : ''} · Radar`}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-slate-400">♪</span>
                  <span className="truncate">{fr ? 'Jukebox 5G · Prêt' : '5G Jukebox · Ready'}</span>
                </>
              )}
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
