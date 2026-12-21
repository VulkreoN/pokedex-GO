/**
 * Authentic Gen 5 (Pokémon Black & White / Black 2 & White 2) Persistent OST Jukebox & Battle SFX Engine!
 *
 * - 100% genuine full-length official B&W / B2W2 soundtrack MP3s stored in `/sounds/unova/*.mp3` (ZERO fake synths!).
 * - Persistent singleton playback: music keeps playing seamlessly across pages even when the C-Gear is collapsed!
 * - Mutually exclusive with Sinnoh Jukebox via a lightweight window custom event (`mydexpogo:stop-ost`).
 * - Short crisp Nintendo DS Gen 5 Rotation Battle & C-Gear SFX (`playG5BattleSfx`) stay lightweight via Web Audio.
 */
import { useSyncExternalStore } from 'react';

export type UnovaTrackCategory = 'boss' | 'town' | 'route';

export type UnovaJukeboxTrackId =
  // Boss & Combats (16)
  | 'final-battle-n'
  | 'battle-ghetsis'
  | 'battle-ghetsis-bw2'
  | 'battle-kyurem-fusion'
  | 'battle-reshiram-zekrom'
  | 'battle-kyurem'
  | 'battle-n'
  | 'battle-colress'
  | 'battle-iris'
  | 'battle-plasma-bw'
  | 'battle-plasma-bw2'
  | 'battle-legendary'
  | 'battle-gym-leader'
  | 'battle-last-mon'
  | 'pwt-final'
  | 'battle-rival-hugh'
  // Villes & Émotions (12)
  | 'ferris-wheel'
  | 'unwavering-heart'
  | 'farewell'
  | 'driftveil-city'
  | 'castelia-city'
  | 'nimbasa-city'
  | 'nacrene-city'
  | 'opelucid-black'
  | 'opelucid-white'
  | 'undella-town'
  | 'aspertia-city'
  | 'humilau-city'
  // Routes & Lieux mythiques (11)
  | 'skyarrow-bridge'
  | 'route-10'
  | 'village-bridge'
  | 'dragonspiral-tower'
  | 'ns-castle'
  | 'ns-room'
  | 'relic-castle'
  | 'plasma-frigate'
  | 'marine-tube'
  | 'relic-song'
  | 'route-23';

/** Includes quest-only dramatic cinematic cues omitted from the main Jukebox playlist. */
export type UnovaTrackId = UnovaJukeboxTrackId | 'dragon-awakes' | 'league-besieged';

export interface UnovaTrackMeta {
  id: UnovaTrackId;
  category: UnovaTrackCategory;
  fr: string;
  en: string;
  placeFr: string;
  placeEn: string;
  file: string;
  loop?: boolean;
  questOnly?: boolean;
}

const ALL_UNOVA_TRACKS: readonly UnovaTrackMeta[] = [
  // ── Boss & Combats ──
  {
    id: 'final-battle-n',
    category: 'boss',
    fr: 'Combat Final ! N',
    en: 'Final Battle! N',
    placeFr: 'Palais de N · Salle du Trône',
    placeEn: "N's Castle · Throne Room",
    file: '/sounds/unova/final-battle-n.mp3',
  },
  {
    id: 'battle-ghetsis',
    category: 'boss',
    fr: 'Combat ! Ghetis (N&B)',
    en: 'Battle! Ghetsis (B&W)',
    placeFr: 'Palais de N · Révélation',
    placeEn: "N's Castle · True Face",
    file: '/sounds/unova/battle-ghetsis.mp3',
  },
  {
    id: 'battle-ghetsis-bw2',
    category: 'boss',
    fr: 'Combat ! Ghetis (N2B2)',
    en: 'Battle! Ghetsis (B2W2)',
    placeFr: 'Grotte Cyclopéenne · Néo-Plasma',
    placeEn: 'Giant Chasm · Neo Plasma',
    file: '/sounds/unova/battle-ghetsis-bw2.mp3',
  },
  {
    id: 'battle-kyurem-fusion',
    category: 'boss',
    fr: 'Combat ! Kyurem Noir / Blanc',
    en: 'Battle! Black / White Kyurem',
    placeFr: 'Pointeau ADN · Fusion',
    placeEn: 'DNA Splicers · Fusion',
    file: '/sounds/unova/battle-kyurem-fusion.mp3',
  },
  {
    id: 'battle-reshiram-zekrom',
    category: 'boss',
    fr: 'Combat ! Reshiram / Zekrom',
    en: 'Battle! Reshiram / Zekrom',
    placeFr: 'Dragon de la Vérité & de l’Idéal',
    placeEn: 'Dragon of Truth & Ideals',
    file: '/sounds/unova/battle-reshiram-zekrom.mp3',
  },
  {
    id: 'battle-kyurem',
    category: 'boss',
    fr: 'Combat ! Kyurem',
    en: 'Battle! Kyurem',
    placeFr: 'Grotte Cyclopéenne',
    placeEn: 'Giant Chasm',
    file: '/sounds/unova/battle-kyurem.mp3',
  },
  {
    id: 'battle-n',
    category: 'boss',
    fr: 'Combat ! N',
    en: 'Battle! N',
    placeFr: 'Roi de la Team Plasma',
    placeEn: 'King of Team Plasma',
    file: '/sounds/unova/battle-n.mp3',
  },
  {
    id: 'battle-colress',
    category: 'boss',
    fr: 'Combat ! Nikolaï (Colress)',
    en: 'Battle! Colress',
    placeFr: 'Frégate Plasma · N2B2',
    placeEn: 'Plasma Frigate · B2W2',
    file: '/sounds/unova/battle-colress.mp3',
  },
  {
    id: 'battle-iris',
    category: 'boss',
    fr: 'Combat ! Maîtresse Iris',
    en: 'Battle! Champion Iris',
    placeFr: 'Ligue d’Unys · N2B2',
    placeEn: 'Unova League · B2W2',
    file: '/sounds/unova/battle-iris.mp3',
  },
  {
    id: 'battle-plasma-bw2',
    category: 'boss',
    fr: 'Combat ! Néo-Team Plasma',
    en: 'Battle! Neo Team Plasma',
    placeFr: 'Frégate Plasma · N2B2',
    placeEn: 'Plasma Frigate · B2W2',
    file: '/sounds/unova/battle-plasma-bw2.mp3',
  },
  {
    id: 'battle-plasma-bw',
    category: 'boss',
    fr: 'Combat ! Team Plasma (N&B)',
    en: 'Battle! Team Plasma (B&W)',
    placeFr: 'Chevaliers de Plasma',
    placeEn: 'Plasma Knights',
    file: '/sounds/unova/battle-plasma-bw.mp3',
  },
  {
    id: 'battle-legendary',
    category: 'boss',
    fr: 'Combat ! Légendaires d’Unys',
    en: 'Battle! Unova Legendaries',
    placeFr: 'Lames de la Justice · Forces',
    placeEn: 'Swords of Justice · Forces',
    file: '/sounds/unova/battle-legendary.mp3',
  },
  {
    id: 'pwt-final',
    category: 'boss',
    fr: 'Finale du PWT !',
    en: 'PWT Final Round!',
    placeFr: 'Pokémon World Tournament',
    placeEn: 'Pokémon World Tournament',
    file: '/sounds/unova/pwt-final.mp3',
  },
  {
    id: 'battle-gym-leader',
    category: 'boss',
    fr: 'Combat ! Champion d’Arène',
    en: 'Battle! Gym Leader',
    placeFr: 'Arènes d’Unys',
    placeEn: 'Unova Gyms',
    file: '/sounds/unova/battle-gym-leader.mp3',
  },
  {
    id: 'battle-last-mon',
    category: 'boss',
    fr: 'La Victoire est à Portée !',
    en: 'Victory Lies Before You!',
    placeFr: 'Dernier Pokémon d’Arène',
    placeEn: 'Gym Leader Final Pokémon',
    file: '/sounds/unova/battle-last-mon.mp3',
  },
  {
    id: 'battle-rival-hugh',
    category: 'boss',
    fr: 'Combat ! Matis (Rival)',
    en: 'Battle! Hugh (Rival)',
    placeFr: 'Rival · Noir 2 & Blanc 2',
    placeEn: 'Rival · Black 2 & White 2',
    file: '/sounds/unova/battle-rival-hugh.mp3',
  },

  // ── Villes & Émotions ──
  {
    id: 'driftveil-city',
    category: 'town',
    fr: 'Port Yoneuve',
    en: 'Driftveil City',
    placeFr: 'Port d’Unys · Culte',
    placeEn: 'Unova Harbor · Iconic',
    file: '/sounds/unova/driftveil-city.mp3',
  },
  {
    id: 'unwavering-heart',
    category: 'town',
    fr: 'Un Cœur Inébranlable (Émotion)',
    en: 'An Unwavering Heart',
    placeFr: 'Thème d’Émotion · N&B',
    placeEn: 'Emotion Theme · B&W',
    file: '/sounds/unova/unwavering-heart.mp3',
  },
  {
    id: 'ferris-wheel',
    category: 'town',
    fr: 'La Grande Roue avec N',
    en: 'A Ferris Wheel Ride Together',
    placeFr: 'Parc d’Attractions · Méanville',
    placeEn: 'Nimbasa Amusement Park',
    file: '/sounds/unova/ferris-wheel.mp3',
  },
  {
    id: 'farewell',
    category: 'town',
    fr: 'Les Adieux de N (Farewell)',
    en: "N's Farewell",
    placeFr: 'Brèche du Palais de N',
    placeEn: "N's Castle Breach",
    file: '/sounds/unova/farewell.mp3',
  },
  {
    id: 'castelia-city',
    category: 'town',
    fr: 'Volucité',
    en: 'Castelia City',
    placeFr: 'Métropole d’Unys',
    placeEn: 'Unova Metropolis',
    file: '/sounds/unova/castelia-city.mp3',
  },
  {
    id: 'nimbasa-city',
    category: 'town',
    fr: 'Méanville',
    en: 'Nimbasa City',
    placeFr: 'Cité des Lumières',
    placeEn: 'City of Lights',
    file: '/sounds/unova/nimbasa-city.mp3',
  },
  {
    id: 'nacrene-city',
    category: 'town',
    fr: 'Maillard',
    en: 'Nacrene City',
    placeFr: 'Musée & Galet Ancien',
    placeEn: 'Museum & Ancient Stone',
    file: '/sounds/unova/nacrene-city.mp3',
  },
  {
    id: 'opelucid-black',
    category: 'town',
    fr: 'Janusia (Version Noire)',
    en: 'Opelucid City (Black)',
    placeFr: 'Cité du Futur · Zekrom',
    placeEn: 'City of the Future · Zekrom',
    file: '/sounds/unova/opelucid-black.mp3',
  },
  {
    id: 'opelucid-white',
    category: 'town',
    fr: 'Janusia (Version Blanche)',
    en: 'Opelucid City (White)',
    placeFr: 'Cité des Traditions · Reshiram',
    placeEn: 'City of Tradition · Reshiram',
    file: '/sounds/unova/opelucid-white.mp3',
  },
  {
    id: 'undella-town',
    category: 'town',
    fr: 'Vaguelone',
    en: 'Undella Town',
    placeFr: 'Baie d’Unys (Automne/Hiver)',
    placeEn: 'Unova Bay (Off-Season)',
    file: '/sounds/unova/undella-town.mp3',
  },
  {
    id: 'aspertia-city',
    category: 'town',
    fr: 'Pavonnay',
    en: 'Aspertia City',
    placeFr: 'Ville de Départ · N2B2',
    placeEn: 'Hometown · B2W2',
    file: '/sounds/unova/aspertia-city.mp3',
  },
  {
    id: 'humilau-city',
    category: 'town',
    fr: 'Papeloa',
    en: 'Humilau City',
    placeFr: 'Lagon sur Pilotis · N2B2',
    placeEn: 'Stilt Lagoon · B2W2',
    file: '/sounds/unova/humilau-city.mp3',
  },

  // ── Routes & Lieux Mythiques ──
  {
    id: 'skyarrow-bridge',
    category: 'route',
    fr: 'Pont Sagiciel',
    en: 'Skyarrow Bridge',
    placeFr: 'Vers Volucité',
    placeEn: 'Toward Castelia City',
    file: '/sounds/unova/skyarrow-bridge.mp3',
  },
  {
    id: 'route-10',
    category: 'route',
    fr: 'Route 10',
    en: 'Route 10',
    placeFr: 'Vers la Ligue d’Unys',
    placeEn: 'Road to Unova League',
    file: '/sounds/unova/route-10.mp3',
  },
  {
    id: 'village-bridge',
    category: 'route',
    fr: 'Pont du Hameau',
    en: 'Village Bridge',
    placeFr: 'Mélodie des Musiciens',
    placeEn: 'Musicians’ Bridge',
    file: '/sounds/unova/village-bridge.mp3',
  },
  {
    id: 'dragonspiral-tower',
    category: 'route',
    fr: 'Tour Dragospire',
    en: 'Dragonspiral Tower',
    placeFr: 'Sanctuaire du Dragon Originel',
    placeEn: 'Original Dragon Sanctum',
    file: '/sounds/unova/dragonspiral-tower.mp3',
  },
  {
    id: 'ns-castle',
    category: 'route',
    fr: 'Palais de N',
    en: "N's Castle",
    placeFr: 'Forteresse de la Team Plasma',
    placeEn: 'Team Plasma Fortress',
    file: '/sounds/unova/ns-castle.mp3',
  },
  {
    id: 'ns-room',
    category: 'route',
    fr: 'La Chambre de N',
    en: "N's Room",
    placeFr: 'Boîte à Musique · N2B2',
    placeEn: 'Music Box · B2W2',
    file: '/sounds/unova/ns-room.mp3',
  },
  {
    id: 'relic-castle',
    category: 'route',
    fr: 'Château Enfoui',
    en: 'Relic Castle',
    placeFr: 'Désert Délassant · Pyrax',
    placeEn: 'Desert Resort · Volcarona',
    file: '/sounds/unova/relic-castle.mp3',
  },
  {
    id: 'plasma-frigate',
    category: 'route',
    fr: 'Frégate Plasma (Infiltration)',
    en: 'Infiltrating the Plasma Frigate!',
    placeFr: 'Néo-Team Plasma · N2B2',
    placeEn: 'Neo Team Plasma · B2W2',
    file: '/sounds/unova/plasma-frigate.mp3',
  },
  {
    id: 'marine-tube',
    category: 'route',
    fr: 'Aquatube',
    en: 'Marine Tube',
    placeFr: 'Tunnel Sous-Marin · N2B2',
    placeEn: 'Undersea Tunnel · B2W2',
    file: '/sounds/unova/marine-tube.mp3',
  },
  {
    id: 'relic-song',
    category: 'route',
    fr: 'Chant Antique (Meloetta)',
    en: 'Relic Song (Meloetta)',
    placeFr: 'Café de Volucité',
    placeEn: 'Castelia Café',
    file: '/sounds/unova/relic-song.mp3',
  },
  {
    id: 'route-23',
    category: 'route',
    fr: 'Route 23',
    en: 'Route 23',
    placeFr: 'Route Victoire · N2B2',
    placeEn: 'Victory Road · B2W2',
    file: '/sounds/unova/route-23.mp3',
  },

  // ── Quest-only dramatic cues ──
  {
    id: 'dragon-awakes',
    category: 'boss',
    fr: 'L’Éveil du Dragon',
    en: 'The Dragon Awakes',
    placeFr: 'Galet Blanc / Galet Noir',
    placeEn: 'Light Stone / Dark Stone',
    file: '/sounds/unova/dragon-awakes.mp3',
    loop: false,
    questOnly: true,
  },
  {
    id: 'league-besieged',
    category: 'boss',
    fr: 'L’Éruption du Palais',
    en: 'The Pokémon League Besieged!',
    placeFr: 'Ligue d’Unys',
    placeEn: 'Unova Pokémon League',
    file: '/sounds/unova/league-besieged.mp3',
    loop: true,
    questOnly: true,
  },
];

export const UNOVA_JUKEBOX_TRACKS: readonly UnovaTrackMeta[] = ALL_UNOVA_TRACKS.filter((t) => !t.questOnly);
export const UNOVA_TRACK_BY_ID = new Map<UnovaTrackId, UnovaTrackMeta>(ALL_UNOVA_TRACKS.map((t) => [t.id, t]));

export interface UnovaAudioState {
  id: UnovaTrackId | null;
  playing: boolean;
  volume: number;
}

const VOL_KEY = 'unova-jukebox-vol';
const OST_STOP_EVENT = 'mydexpogo:stop-ost';

function readStoredVol(): number {
  try {
    const v = Number(localStorage.getItem(VOL_KEY));
    if (Number.isFinite(v) && v >= 0.05 && v <= 1) return v;
  } catch {}
  return 0.72;
}

let snapshot: UnovaAudioState = { id: null, playing: false, volume: readStoredVol() };
const listeners = new Set<() => void>();
let activeCleanup: (() => void) | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let activeTrackId: UnovaTrackId | null = null;
let playbackSeq = 0;

let sharedCtx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

function emit() {
  listeners.forEach((l) => l());
}

function setSnapshot(patch: Partial<UnovaAudioState>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

export function getUnovaAudioState(): UnovaAudioState {
  return snapshot;
}

export function useUnovaAudio(): UnovaAudioState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getUnovaAudioState,
    () => ({ id: null, playing: false, volume: 0.72 }),
  );
}

export function setUnovaVolume(vol: number) {
  const clamped = Math.max(0.05, Math.min(1, Math.round(vol * 100) / 100));
  try {
    localStorage.setItem(VOL_KEY, String(clamped));
  } catch {}
  if (activeAudioEl) activeAudioEl.volume = clamped;
  setSnapshot({ volume: clamped });
}

function soundsAllowed(): boolean {
  try {
    return localStorage.getItem('pref:sounds') !== '0';
  } catch {
    return true;
  }
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined' || !soundsAllowed()) return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  if (sharedCtx.state === 'suspended') void sharedCtx.resume().catch(() => {});
  return sharedCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  try {
    const len = Math.ceil(ctx.sampleRate * 0.14);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
    noiseBuf = buf;
    return buf;
  } catch {
    return null;
  }
}

/** Stops any currently playing Unova C-Gear / Quest OST track cleanly. */
export function stopUnovaMusic() {
  playbackSeq += 1;
  activeCleanup?.();
  activeCleanup = null;
  activeAudioEl = null;
  activeTrackId = null;
  if (snapshot.playing || snapshot.id !== null) {
    setSnapshot({ id: null, playing: false });
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener(OST_STOP_EVENT, (ev: Event) => {
    const src = (ev as CustomEvent<string>).detail;
    if (src !== 'unova') stopUnovaMusic();
  });
}

/**
 * Plays a genuine B&W / B2W2 OST MP3 in persistent singleton mode (keeps playing when C-Gear is collapsed!).
 * Pass `keepIfSame: true` so UI state transitions never restart the active track.
 */
export function playUnovaTrack(
  id: UnovaTrackId,
  opts?: { loop?: boolean; volume?: number; keepIfSame?: boolean; onEnded?: () => void },
): () => void {
  if (!soundsAllowed()) {
    stopUnovaMusic();
    return () => {};
  }
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return () => {};

  // Ensure Sinnoh Jukebox pauses cleanly if it was playing
  try {
    window.dispatchEvent(new CustomEvent(OST_STOP_EVENT, { detail: 'unova' }));
  } catch {}

  if (opts?.keepIfSame && activeTrackId === id && activeAudioEl && !activeAudioEl.ended) {
    if (opts.volume !== undefined) activeAudioEl.volume = Math.max(0, Math.min(1, opts.volume));
    if (activeAudioEl.paused) void activeAudioEl.play().catch(() => {});
    const curSeq = playbackSeq;
    return () => {
      if (curSeq === playbackSeq) stopUnovaMusic();
    };
  }

  stopUnovaMusic();

  const meta = UNOVA_TRACK_BY_ID.get(id);
  if (!meta) return () => {};

  const seq = ++playbackSeq;
  const audio = new Audio();
  audio.preload = 'auto';
  audio.loop = opts?.loop ?? (meta.loop ?? true);
  audio.volume = Math.max(0, Math.min(1, opts?.volume ?? snapshot.volume));

  let stopped = false;
  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    audio.onerror = null;
    audio.onended = null;
    try {
      audio.pause();
      audio.src = '';
    } catch {}
  };

  const finishSelf = () => {
    if (seq === playbackSeq) {
      activeCleanup = null;
      activeAudioEl = null;
      activeTrackId = null;
      setSnapshot({ id: null, playing: false });
    }
  };

  audio.onended = () => {
    if (!audio.loop && !stopped) {
      finishSelf();
      opts?.onEnded?.();
    }
  };
  audio.onerror = () => {
    cleanup();
    finishSelf();
  };

  activeCleanup = cleanup;
  activeAudioEl = audio;
  activeTrackId = id;
  audio.src = meta.file;

  const p = audio.play();
  if (p && typeof p.then === 'function') {
    p.then(() => {
      if (stopped || seq !== playbackSeq) {
        cleanup();
        return;
      }
      setSnapshot({ id, playing: true });
    }).catch(() => {
      cleanup();
      finishSelf();
    });
  } else {
    setSnapshot({ id, playing: true });
  }

  return () => {
    if (seq === playbackSeq) stopUnovaMusic();
    else cleanup();
  };
}

/** Crisp Gen 5 DS Rotation Battle & C-Gear UI SFX (short impact/interface cues only — never music). */
export type G5SfxKind =
  | 'rotate'
  | 'hit'
  | 'super'
  | 'resist'
  | 'crit'
  | 'heal'
  | 'faint'
  | 'clue'
  | 'cipher_ok'
  | 'cipher_err'
  | 'awaken';

export function playG5BattleSfx(kind: G5SfxKind) {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const t = ctx.currentTime + 0.004;
    const tone = (f0: number, f1: number, start: number, dur: number, vol: number, type: OscillatorType) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, start);
      o.frequency.exponentialRampToValueAtTime(Math.max(24, f1), start + dur);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(vol, start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g).connect(ctx.destination);
      o.start(start);
      o.stop(start + dur + 0.02);
    };
    const burst = (start: number, dur: number, freq: number, vol: number) => {
      const buf = getNoiseBuffer(ctx);
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, start);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      src.connect(f).connect(g).connect(ctx.destination);
      src.start(start);
      src.stop(start + dur + 0.01);
    };

    switch (kind) {
      case 'rotate':
        // Sleek B&W Rotation Battle arena turntable whoosh + digital lock click
        tone(280, 760, t, 0.13, 0.08, 'sine');
        tone(560, 1120, t + 0.05, 0.09, 0.055, 'triangle');
        burst(t, 0.11, 2100, 0.045);
        break;
      case 'hit':
        tone(240, 78, t, 0.1, 0.12, 'triangle');
        burst(t, 0.08, 1300, 0.09);
        break;
      case 'super':
        tone(420, 110, t, 0.13, 0.15, 'sawtooth');
        tone(840, 220, t + 0.02, 0.13, 0.1, 'square');
        burst(t, 0.13, 2100, 0.13);
        break;
      case 'resist':
        tone(150, 92, t, 0.1, 0.08, 'sine');
        break;
      case 'crit':
        tone(560, 120, t, 0.15, 0.16, 'sawtooth');
        tone(1280, 340, t + 0.02, 0.15, 0.11, 'square');
        burst(t, 0.14, 2600, 0.14);
        break;
      case 'heal':
        [659.25, 880, 1108.73, 1318.51].forEach((f, i) => tone(f, f, t + i * 0.05, 0.18, 0.07, 'sine'));
        break;
      case 'faint':
        tone(340, 58, t, 0.3, 0.12, 'sawtooth');
        tone(210, 46, t + 0.07, 0.28, 0.09, 'triangle');
        break;
      case 'clue':
        tone(880, 1318.51, t, 0.09, 0.07, 'triangle');
        tone(1318.51, 1760, t + 0.08, 0.16, 0.065, 'sine');
        break;
      case 'cipher_ok':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, f, t + i * 0.055, 0.16, 0.08, 'triangle'));
        break;
      case 'cipher_err':
        tone(220, 165, t, 0.11, 0.09, 'sawtooth');
        tone(165, 130, t + 0.1, 0.14, 0.08, 'sawtooth');
        break;
      case 'awaken':
        [392, 587.33, 783.99, 1174.66].forEach((f, i) => tone(f, f * 1.02, t + i * 0.075, 0.36, 0.08, 'sine'));
        break;
    }
  } catch {}
}
