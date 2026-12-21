/**
 * Authentic Gen 4 (Pokémon Diamond / Pearl / Platinum) Persistent OST Jukebox & Battle SFX Engine!
 *
 * - 100% genuine full-length official DPPt soundtrack MP3s stored in `/sounds/sinnoh/*.mp3` (ZERO fake synths!).
 * - Persistent singleton playback: music keeps playing seamlessly across pages even when the Pokétch is closed!
 * - Short crisp Nintendo DS Battle & Distortion World SFX (`playG4BattleSfx`) stay lightweight via Web Audio.
 */
import { useSyncExternalStore } from 'react';

export type SinnohTrackCategory = 'boss' | 'town' | 'route';

export type SinnohJukeboxTrackId =
  // Boss & Combats
  | 'cynthia-piano'
  | 'cynthia-battle'
  | 'giratina-battle'
  | 'dialga-palkia-battle'
  | 'arceus-battle'
  | 'lake-trio-battle'
  | 'galactic-boss'
  | 'elite-four'
  | 'frontier-brain'
  | 'gym-leader'
  | 'rival-battle'
  // Villes & Lacs
  | 'lake'
  | 'twinleaf'
  | 'jubilife'
  | 'floaroma'
  | 'eterna-city'
  | 'hearthome'
  | 'veilstone'
  | 'canalave'
  | 'snowpoint'
  | 'sunyshore'
  | 'pokemon-league'
  // Routes & Lieux mythiques
  | 'route-201'
  | 'route-209'
  | 'route-216'
  | 'route-228'
  | 'eterna-forest'
  | 'old-chateau'
  | 'underground'
  | 'mt-coronet'
  | 'spear-pillar'
  | 'distortion'
  | 'hall-of-fame';

/** Includes special quest-only event tracks (Cynthia Victory & Azure Flute Hall of Origin) not shown in the main Jukebox list. */
export type SinnohTrackId = SinnohJukeboxTrackId | 'cynthia-victory' | 'azure-flute';

export interface SinnohTrackMeta {
  id: SinnohTrackId;
  category: SinnohTrackCategory;
  fr: string;
  en: string;
  placeFr: string;
  placeEn: string;
  file: string;
  loop?: boolean;
  /** True for quest-only event cues (Azure Flute, Champion Victory) omitted from the main Jukebox playlist. */
  questOnly?: boolean;
}

const ALL_SINNOH_TRACKS: readonly SinnohTrackMeta[] = [
  // ── Boss & Combats ──
  {
    id: 'cynthia-piano',
    category: 'boss',
    fr: 'Piano de Cynthia',
    en: 'Champion Cynthia (Piano)',
    placeFr: 'Ligue Sinnoh · Approche',
    placeEn: 'Sinnoh League · Approach',
    file: '/sounds/sinnoh/cynthia-piano.mp3',
  },
  {
    id: 'cynthia-battle',
    category: 'boss',
    fr: 'Combat ! Cynthia',
    en: 'Battle! Champion Cynthia',
    placeFr: 'Maîtresse de la Ligue',
    placeEn: 'Sinnoh League Champion',
    file: '/sounds/sinnoh/cynthia-battle.mp3',
  },
  {
    id: 'giratina-battle',
    category: 'boss',
    fr: 'Combat ! Giratina',
    en: 'Battle! Giratina',
    placeFr: 'Monde Distorsion · Platine',
    placeEn: 'Distortion World · Platinum',
    file: '/sounds/sinnoh/giratina-battle.mp3',
  },
  {
    id: 'dialga-palkia-battle',
    category: 'boss',
    fr: 'Combat ! Dialga / Palkia',
    en: 'Battle! Dialga / Palkia',
    placeFr: 'Colonnes Lances',
    placeEn: 'Spear Pillar',
    file: '/sounds/sinnoh/dialga-palkia-battle.mp3',
  },
  {
    id: 'arceus-battle',
    category: 'boss',
    fr: 'Combat ! Arceus',
    en: 'Battle! Arceus',
    placeFr: 'Salle Originelle',
    placeEn: 'Hall of Origin',
    file: '/sounds/sinnoh/arceus-battle.mp3',
  },
  {
    id: 'lake-trio-battle',
    category: 'boss',
    fr: 'Combat ! Trio des Lacs',
    en: 'Battle! Lake Trio',
    placeFr: 'Créhelf · Créfollet · Créfadet',
    placeEn: 'Uxie · Mesprit · Azelf',
    file: '/sounds/sinnoh/lake-trio-battle.mp3',
  },
  {
    id: 'galactic-boss',
    category: 'boss',
    fr: 'Combat ! Hélio (Galaxie)',
    en: 'Battle! Cyrus (Galactic)',
    placeFr: 'Boss Team Galaxie',
    placeEn: 'Team Galactic Boss',
    file: '/sounds/sinnoh/galactic-boss.mp3',
  },
  {
    id: 'elite-four',
    category: 'boss',
    fr: 'Combat ! Conseil 4',
    en: 'Battle! Elite Four',
    placeFr: 'Ligue Pokémon Sinnoh',
    placeEn: 'Sinnoh Pokémon League',
    file: '/sounds/sinnoh/elite-four.mp3',
  },
  {
    id: 'frontier-brain',
    category: 'boss',
    fr: 'Combat ! Meneur de Zone',
    en: 'Battle! Frontier Brain',
    placeFr: 'Zone de Combat · Platine',
    placeEn: 'Battle Frontier · Platinum',
    file: '/sounds/sinnoh/frontier-brain.mp3',
  },
  {
    id: 'gym-leader',
    category: 'boss',
    fr: 'Combat ! Champion d’Arène',
    en: 'Battle! Gym Leader',
    placeFr: 'Arènes de Sinnoh',
    placeEn: 'Sinnoh Gyms',
    file: '/sounds/sinnoh/gym-leader.mp3',
  },
  {
    id: 'rival-battle',
    category: 'boss',
    fr: 'Combat ! Rival',
    en: 'Battle! Rival',
    placeFr: 'René (Barry)',
    placeEn: 'Barry · Sinnoh Rival',
    file: '/sounds/sinnoh/rival-battle.mp3',
  },

  // ── Villes & Lacs ──
  {
    id: 'lake',
    category: 'town',
    fr: 'Les Lacs (Lake)',
    en: 'Lake',
    placeFr: 'Vérité · Courage · Savoir',
    placeEn: 'Verity · Valor · Acuity',
    file: '/sounds/sinnoh/lake.mp3',
  },
  {
    id: 'twinleaf',
    category: 'town',
    fr: 'Bonaugure',
    en: 'Twinleaf Town',
    placeFr: 'Village natal',
    placeEn: 'Hometown',
    file: '/sounds/sinnoh/twinleaf.mp3',
  },
  {
    id: 'jubilife',
    category: 'town',
    fr: 'Féli-Cité',
    en: 'Jubilife City',
    placeFr: 'Siège Pokémontre',
    placeEn: 'Pokétch HQ',
    file: '/sounds/sinnoh/jubilife.mp3',
  },
  {
    id: 'floaroma',
    category: 'town',
    fr: 'Floraville',
    en: 'Floaroma Town',
    placeFr: 'Prés Fleuris',
    placeEn: 'Floaroma Meadow',
    file: '/sounds/sinnoh/floaroma.mp3',
  },
  {
    id: 'eterna-city',
    category: 'town',
    fr: 'Vestigion',
    en: 'Eterna City',
    placeFr: 'Statue Antique',
    placeEn: 'Ancient Statue',
    file: '/sounds/sinnoh/eterna-city.mp3',
  },
  {
    id: 'hearthome',
    category: 'town',
    fr: 'Unionpolis',
    en: 'Hearthome City',
    placeFr: 'Square Paisible',
    placeEn: 'Amity Square',
    file: '/sounds/sinnoh/hearthome.mp3',
  },
  {
    id: 'veilstone',
    category: 'town',
    fr: 'Voilaroc',
    en: 'Veilstone City',
    placeFr: 'Cratères Météoriques',
    placeEn: 'Meteor Craters',
    file: '/sounds/sinnoh/veilstone.mp3',
  },
  {
    id: 'canalave',
    category: 'town',
    fr: 'Joliberges',
    en: 'Canalave City',
    placeFr: 'Port & Bibliothèque',
    placeEn: 'Harbor & Library',
    file: '/sounds/sinnoh/canalave.mp3',
  },
  {
    id: 'snowpoint',
    category: 'town',
    fr: 'Frimapic',
    en: 'Snowpoint City',
    placeFr: 'Temple de Frimapic',
    placeEn: 'Snowpoint Temple',
    file: '/sounds/sinnoh/snowpoint.mp3',
  },
  {
    id: 'sunyshore',
    category: 'town',
    fr: 'Rivamar',
    en: 'Sunyshore City',
    placeFr: 'Phare & Baie',
    placeEn: 'Vista Lighthouse',
    file: '/sounds/sinnoh/sunyshore.mp3',
  },
  {
    id: 'pokemon-league',
    category: 'town',
    fr: 'Ligue Pokémon (Nuit)',
    en: 'Pokémon League (Night)',
    placeFr: 'Piano nocturne',
    placeEn: 'Midnight Piano',
    file: '/sounds/sinnoh/pokemon-league.mp3',
  },

  // ── Routes & Lieux mythiques ──
  {
    id: 'route-201',
    category: 'route',
    fr: 'Route 201',
    en: 'Route 201',
    placeFr: 'Premiers pas à Sinnoh',
    placeEn: 'First Steps in Sinnoh',
    file: '/sounds/sinnoh/route-201.mp3',
  },
  {
    id: 'route-209',
    category: 'route',
    fr: 'Route 209 (Jour)',
    en: 'Route 209 (Day)',
    placeFr: 'Vers Bonville & Tour Perdue',
    placeEn: 'Road to Solaceon',
    file: '/sounds/sinnoh/route-209.mp3',
  },
  {
    id: 'route-216',
    category: 'route',
    fr: 'Route 216 (Neige)',
    en: 'Route 216 (Snow)',
    placeFr: 'Versant Nord Couronné',
    placeEn: 'Northern Snow Trail',
    file: '/sounds/sinnoh/route-216.mp3',
  },
  {
    id: 'route-228',
    category: 'route',
    fr: 'Route 228 (Nuit)',
    en: 'Route 228 (Night)',
    placeFr: 'Jazz de la Zone Survie',
    placeEn: 'Battle Zone Jazz',
    file: '/sounds/sinnoh/route-228.mp3',
  },
  {
    id: 'eterna-forest',
    category: 'route',
    fr: 'Forêt Vestigion',
    en: 'Eterna Forest',
    placeFr: 'Sous-bois mystérieux',
    placeEn: 'Misty Woods',
    file: '/sounds/sinnoh/eterna-forest.mp3',
  },
  {
    id: 'old-chateau',
    category: 'route',
    fr: 'Vieux Château',
    en: 'Old Chateau',
    placeFr: 'Repaire de Motisma',
    placeEn: 'Rotom’s Haunt',
    file: '/sounds/sinnoh/old-chateau.mp3',
  },
  {
    id: 'underground',
    category: 'route',
    fr: 'Les Souterrains',
    en: 'The Underground',
    placeFr: 'Explorakit · Sinnoh',
    placeEn: 'Grand Underground',
    file: '/sounds/sinnoh/underground.mp3',
  },
  {
    id: 'mt-coronet',
    category: 'route',
    fr: 'Mont Couronné',
    en: 'Mt. Coronet',
    placeFr: 'Ascension du Sommet',
    placeEn: 'Peak Ascent',
    file: '/sounds/sinnoh/mt-coronet.mp3',
  },
  {
    id: 'spear-pillar',
    category: 'route',
    fr: 'Colonnes Lances',
    en: 'Spear Pillar',
    placeFr: 'Sanctuaire de la Création',
    placeEn: 'Creation Sanctuary',
    file: '/sounds/sinnoh/spear-pillar.mp3',
  },
  {
    id: 'distortion',
    category: 'route',
    fr: 'Monde Distorsion',
    en: 'Distortion World',
    placeFr: 'Dimension Giratina · Platine',
    placeEn: 'Giratina’s Realm · Platinum',
    file: '/sounds/sinnoh/distortion.mp3',
  },
  {
    id: 'hall-of-fame',
    category: 'route',
    fr: 'Panthéon',
    en: 'Hall of Fame',
    placeFr: 'Ligue de Sinnoh',
    placeEn: 'Sinnoh League',
    file: '/sounds/sinnoh/hall-of-fame.mp3',
  },

  // ── Quest-only event tracks (never clutter the Jukebox playlist) ──
  {
    id: 'cynthia-victory',
    category: 'boss',
    fr: 'Victoire ! Maîtresse Cynthia',
    en: 'Victory! Champion Cynthia',
    placeFr: 'Salle du Maître',
    placeEn: 'Champion Room',
    file: '/sounds/sinnoh/cynthia-victory.mp3',
    loop: false,
    questOnly: true,
  },
  {
    id: 'azure-flute',
    category: 'route',
    fr: 'Flûte Azur',
    en: 'Azure Flute',
    placeFr: 'Salle Originelle',
    placeEn: 'Hall of Origin',
    file: '/sounds/sinnoh/azure-flute.mp3',
    loop: false,
    questOnly: true,
  },
];

/** Curated full-length official DPPt OST tracks shown in the Pokétch Jukebox (no short jingles!). */
export const SINNOH_JUKEBOX_TRACKS: readonly SinnohTrackMeta[] = ALL_SINNOH_TRACKS.filter((t) => !t.questOnly);

export const TRACK_BY_ID = new Map<SinnohTrackId, SinnohTrackMeta>(ALL_SINNOH_TRACKS.map((t) => [t.id, t]));

export interface SinnohAudioSnapshot {
  id: SinnohTrackId | null;
  playing: boolean;
  volume: number;
}

const VOLUME_KEY = 'sinnoh-jukebox-vol';

function readSavedVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    if (Number.isFinite(v) && v >= 0.05 && v <= 1) return v;
  } catch {}
  return 0.52;
}

let sharedCtx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;
let activeCleanup: (() => void) | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let activeTrackId: SinnohTrackId | null = null;
let playbackSeq = 0;
let snapshot: SinnohAudioSnapshot = {
  id: null,
  playing: false,
  volume: readSavedVolume(),
};

const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((l) => l());
}

function setSnapshot(patch: Partial<SinnohAudioSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

export function getSinnohAudioState(): SinnohAudioSnapshot {
  return snapshot;
}

export function onSinnohAudioChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const SERVER_AUDIO_SNAP: SinnohAudioSnapshot = {
  id: null,
  playing: false,
  volume: 0.52,
};

export function useSinnohAudio(): SinnohAudioSnapshot {
  return useSyncExternalStore(onSinnohAudioChange, getSinnohAudioState, () => SERVER_AUDIO_SNAP);
}

export function setSinnohVolume(vol: number) {
  const clamped = Math.max(0.05, Math.min(1, vol));
  try {
    localStorage.setItem(VOLUME_KEY, String(clamped));
  } catch {}
  if (activeAudioEl) activeAudioEl.volume = clamped;
  setSnapshot({ volume: clamped });
}

function soundsAllowed(): boolean {
  try {
    return localStorage.getItem('fx-sounds') !== '0';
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
    const len = Math.ceil(ctx.sampleRate * 0.15);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
    noiseBuf = buf;
    return buf;
  } catch {
    return null;
  }
}

/** Stops any currently playing Sinnoh Jukebox / Quest OST track cleanly. */
export function stopSinnohMusic() {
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
  window.addEventListener('mydexpogo:stop-ost', (ev: Event) => {
    const src = (ev as CustomEvent<string>).detail;
    if (src !== 'sinnoh') stopSinnohMusic();
  });
}

export function setSinnohPlaybackRate(rate: number) {
  const clamped = Math.max(0.5, Math.min(2, rate));
  if (activeAudioEl && !activeAudioEl.ended) {
    try {
      activeAudioEl.playbackRate = clamped;
    } catch {}
  }
}

/**
 * Plays a genuine DPPt OST MP3 in persistent singleton mode (keeps playing even when Pokétch is closed!).
 * Zero synthetic music fallbacks — pure official MP3 playback only.
 * Pass `keepIfSame: true` so state transitions (like switching Pokémon in battle) never restart the track.
 */
export function playSinnohTrack(
  id: SinnohTrackId,
  opts?: { loop?: boolean; volume?: number; playbackRate?: number; keepIfSame?: boolean; onEnded?: () => void },
): () => void {
  if (!soundsAllowed()) {
    stopSinnohMusic();
  try {
    window.dispatchEvent(new CustomEvent('mydexpogo:stop-ost', { detail: 'sinnoh' }));
  } catch {}
    return () => {};
  }
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return () => {};

  if (opts?.keepIfSame && activeTrackId === id && activeAudioEl && !activeAudioEl.ended) {
    if (opts.volume !== undefined) {
      activeAudioEl.volume = Math.max(0, Math.min(1, opts.volume));
    }
    if (opts.playbackRate !== undefined) {
      try {
        activeAudioEl.playbackRate = opts.playbackRate;
      } catch {}
    }
    if (activeAudioEl.paused) {
      void activeAudioEl.play().catch(() => {});
    }
    const curSeq = playbackSeq;
    return () => {
      if (curSeq === playbackSeq) stopSinnohMusic();
    };
  }

  stopSinnohMusic();
  try {
    window.dispatchEvent(new CustomEvent('mydexpogo:stop-ost', { detail: 'sinnoh' }));
  } catch {}

  const meta = TRACK_BY_ID.get(id);
  if (!meta) return () => {};

  const seq = ++playbackSeq;
  const audio = new Audio();
  audio.preload = 'auto';
  audio.loop = opts?.loop ?? (meta.loop ?? true);
  audio.volume = Math.max(0, Math.min(1, opts?.volume ?? snapshot.volume));
  if (opts?.playbackRate) audio.playbackRate = opts.playbackRate;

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
    if (seq === playbackSeq) stopSinnohMusic();
    else cleanup();
  };
}

/** Plays the real Cynthia Piano encounter theme (`Champion Cynthia.mp3`). Never restarts if already playing. */
export function startCynthiaEncounterMusic(opts?: { tempoScale?: number }): () => void {
  return playSinnohTrack('cynthia-piano', { playbackRate: opts?.tempoScale, keepIfSame: true });
}

/** Plays the real Champion Cynthia battle theme (`Battle! (Champion).mp3`). Never restarts if already playing. */
export function startCynthiaBattleMusic(): () => void {
  return playSinnohTrack('cynthia-battle', { keepIfSame: true });
}

/** Plays the real Champion Victory theme (`Victory! (Champion).mp3`). Never restarts if already playing. */
export function startCynthiaVictoryMusic(): () => void {
  return playSinnohTrack('cynthia-victory', { loop: false, keepIfSame: true });
}

/** Authentic Gen 4 DS Battle & Distortion World SFX (short impact/UI cues only — never music). */
export type G4SfxKind =
  | 'hit'
  | 'super'
  | 'resist'
  | 'crit'
  | 'stat_up'
  | 'stat_down'
  | 'status'
  | 'heal'
  | 'faint'
  | 'ball'
  | 'miss'
  | 'coin'
  | 'warp'
  | 'step';

export function playG4BattleSfx(kind: G4SfxKind) {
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
      case 'hit':
        tone(220, 75, t, 0.11, 0.13, 'triangle');
        burst(t, 0.09, 1200, 0.1);
        break;
      case 'super':
        tone(380, 95, t, 0.14, 0.16, 'sawtooth');
        tone(760, 190, t + 0.02, 0.14, 0.11, 'square');
        burst(t, 0.14, 1900, 0.14);
        break;
      case 'resist':
        tone(140, 88, t, 0.11, 0.09, 'sine');
        break;
      case 'crit':
        tone(520, 110, t, 0.16, 0.17, 'sawtooth');
        tone(1180, 320, t + 0.025, 0.16, 0.12, 'square');
        burst(t, 0.15, 2400, 0.15);
        break;
      case 'stat_up':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, f * 1.04, t + i * 0.05, 0.12, 0.075, 'triangle'));
        break;
      case 'stat_down':
        [622.25, 523.25, 415.3, 311.13].forEach((f, i) => tone(f, f * 0.94, t + i * 0.055, 0.12, 0.075, 'triangle'));
        break;
      case 'status':
        tone(440, 660, t, 0.09, 0.07, 'square');
        tone(660, 390, t + 0.09, 0.14, 0.07, 'square');
        break;
      case 'heal':
        [587.33, 739.99, 880, 1174.66].forEach((f, i) => tone(f, f, t + i * 0.06, 0.2, 0.08, 'sine'));
        break;
      case 'faint':
        tone(340, 62, t, 0.34, 0.13, 'sawtooth');
        tone(220, 48, t + 0.08, 0.32, 0.1, 'triangle');
        break;
      case 'ball':
        tone(420, 960, t, 0.11, 0.08, 'sine');
        tone(960, 1420, t + 0.1, 0.08, 0.06, 'triangle');
        break;
      case 'miss':
        tone(420, 210, t, 0.14, 0.065, 'sine');
        break;
      case 'coin':
        tone(1567.98, 1567.98, t, 0.055, 0.085, 'square');
        tone(2093, 2093, t + 0.055, 0.18, 0.085, 'triangle');
        break;
      case 'warp':
        tone(220, 880, t, 0.28, 0.11, 'sine');
        tone(330, 1320, t + 0.05, 0.28, 0.08, 'triangle');
        break;
      case 'step':
        tone(340, 520, t, 0.055, 0.05, 'triangle');
        break;
    }
  } catch {}
}
