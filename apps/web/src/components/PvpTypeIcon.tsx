import { useState } from 'react';
import type { PokemonType } from '@mydexpogo/shared';
import { TYPE_COLORS } from './TypeBadge.js';

/**
 * Official Pokémon GO battle assets from PokeMiners/pogo_assets (Workbox CacheFirst in vite.config.ts),
 * with instant inline SVG fallbacks so offline mode and unit tests never show a broken image.
 */

export const POGO_ASSETS_BASE = 'https://raw.githubusercontent.com/PokeMiners/pogo_assets/master';

export const POGO_SHIELD_URL = `${POGO_ASSETS_BASE}/Images/Combat/ShieldButton.png`;
export const POGO_FLEE_URL = `${POGO_ASSETS_BASE}/Images/Menu%20Icons/btn_run_away.png`;
export const POGO_POKEBALL_URL = `${POGO_ASSETS_BASE}/Images/Items/pokeball_sprite.png`;
export const POGO_SHADOW_URL = `${POGO_ASSETS_BASE}/Images/Raids/shadow_icon.png`;

export const POGO_PARKSCENE_BG_URL = `${POGO_ASSETS_BASE}/Images/Backgrounds/Parkscene_Background.png`;
export const POGO_CLOUDS_URL = `${POGO_ASSETS_BASE}/Images/Backgrounds/tx_Clouds_0.png`;
export const POGO_STARS_URL = `${POGO_ASSETS_BASE}/Images/Backgrounds/Sky_Stars.png`;

const VALID_TYPES = new Set([
  'bug', 'dark', 'dragon', 'electric', 'fairy', 'fighting', 'fire', 'flying',
  'ghost', 'grass', 'ground', 'ice', 'normal', 'poison', 'psychic', 'rock', 'steel', 'water',
]);

export function pogoTypeIconUrl(type: PokemonType | string, bordered = false): string {
  const norm = VALID_TYPES.has(type.toLowerCase()) ? type.toUpperCase() : 'NORMAL';
  return `${POGO_ASSETS_BASE}/Images/Types/POKEMON_TYPE_${norm}${bordered ? '_BORDERED' : ''}.png`;
}

function TypeGlyph({ type }: { type: string }) {
  switch (type) {
    case 'fire':
      return (
        <path
          d="M12.5 3.5c.8 3.2-1.9 4.7-1.9 7.2 0 1.4 1.1 2.4 2.4 2.4 1.2 0 2.1-.9 2.3-2.2 1.7 1.3 2.7 3.2 2.7 5.2A6 6 0 0 1 6 16.1c0-3.2 2.2-5.4 3.4-7.5.6-1 .8-2.3.5-3.4 1.1.5 2 1.5 2.6-1.7Z"
          fill="currentColor"
        />
      );
    case 'water':
      return (
        <path
          d="M12 3.5C9.2 7.5 6.5 10.9 6.5 14.3a5.5 5.5 0 0 0 11 0C17.5 10.9 14.8 7.5 12 3.5Zm-1.2 13.6a2.8 2.8 0 0 1-2.3-2.5.7.7 0 0 1 1.4-.1c.1.8.6 1.3 1.4 1.4a.7.7 0 0 1-.5 1.2Z"
          fill="currentColor"
        />
      );
    case 'grass':
      return (
        <path
          d="M18.6 5.4c-5.6-.3-10.3 2.1-12 6.8-.7 2-.4 4.1.6 5.5l1.6-1.6c1.4.8 3.2.8 4.8.1 4-1.7 5.5-6 5-10.8Zm-8.8 9.2 4.9-4.9a.75.75 0 1 1 1.06 1.06l-4.9 4.9a.75.75 0 1 1-1.06-1.06Z"
          fill="currentColor"
        />
      );
    case 'electric':
      return <path d="M13.6 3 6.5 13h4.8l-1 8 7.2-10.2h-4.9L13.6 3Z" fill="currentColor" />;
    case 'ice':
      return (
        <path
          d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M12 6.5 9.8 4.8M12 6.5l2.2-1.7M12 17.5l-2.2 1.7M12 17.5l2.2 1.7M6.8 9l-.6 2.7M17.2 15l.6-2.7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
      );
    case 'fighting':
      return (
        <path
          d="M7.5 10.5V7.8a1.4 1.4 0 0 1 2.8 0v2.2h.4V6.8a1.4 1.4 0 0 1 2.8 0V10h.4V7.8a1.4 1.4 0 0 1 2.8 0v4.8c0 3.7-2.4 6.4-5.9 6.4-3.2 0-5.3-2.2-5.3-5.4v-2.1a1.5 1.5 0 0 1 2-1Z"
          fill="currentColor"
        />
      );
    case 'poison':
      return (
        <>
          <path d="M12 4.2a6.4 6.4 0 0 0-6.4 6.4c0 2.2 1.1 4.1 2.7 5.2v2.4a1.2 1.2 0 0 0 1.2 1.2h5a1.2 1.2 0 0 0 1.2-1.2v-2.4a6.4 6.4 0 0 0-3.7-11.6Z" fill="currentColor" />
          <circle cx="9.6" cy="10.8" r="1.4" fill="rgba(0,0,0,0.42)" />
          <circle cx="14.4" cy="10.8" r="1.4" fill="rgba(0,0,0,0.42)" />
        </>
      );
    case 'ground':
      return (
        <path
          d="M3.5 17.5h17l-4.2-9-3.6 5.2-2.9-3.6-6.3 7.4Zm6.3-9.2 1.9 2.3 2.5-3.6 1.5 1.9-2.8-5.4-3.1 4.8Z"
          fill="currentColor"
        />
      );
    case 'flying':
      return (
        <path
          d="M4 15.5c2.2-5.4 7.7-9.6 15.6-10.2-1.2 2.8-3 4.8-5.5 6.1 1.4.2 2.5.1 3.7-.4-1.8 2.9-4.7 4.7-8.4 5.2 1.1.4 2.1.5 3.2.4-2.2 1.7-5 2.4-8.6 1.8.8-1 1.4-1.9 0-2.9Z"
          fill="currentColor"
        />
      );
    case 'psychic':
      return (
        <path
          d="M12 4.5a7.5 7.5 0 1 0 7.1 9.9 5.5 5.5 0 0 1-7.4 1.9 4.5 4.5 0 1 1 2.9-8.3 2.7 2.7 0 0 0-3.5 2.5 1.8 1.8 0 0 0 3.1 1.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      );
    case 'bug':
      return (
        <path
          d="M9 5 7.4 3.4M15 5l1.6-1.6M12 7c2.8 0 4.8 2.2 4.8 5.2S14.8 18.5 12 18.5 7.2 15.2 7.2 12.2 9.2 7 12 7Zm0 0v11.5M5 10.5h2.2M16.8 10.5H19M4.5 14h2.8M16.7 14h2.8"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      );
    case 'rock':
      return <path d="M5 16.5 7.2 8.2l5.6-3.7 5.7 4.1 1 7.9-7.2 2.8L5 16.5Z" fill="currentColor" />;
    case 'ghost':
      return (
        <>
          <path d="M12 4.2a6.8 6.8 0 0 0-6.8 6.8v7.6l2.3-1.8 2.2 1.8 2.3-1.8 2.3 1.8 2.2-1.8 2.3 1.8V11A6.8 6.8 0 0 0 12 4.2Z" fill="currentColor" />
          <circle cx="9.6" cy="10.8" r="1.3" fill="rgba(0,0,0,0.45)" />
          <circle cx="14.4" cy="10.8" r="1.3" fill="rgba(0,0,0,0.45)" />
        </>
      );
    case 'dragon':
      return (
        <path
          d="M17.2 5.4c-2.6-.7-5.6.4-7.5 2.5-2.6 2.8-2.9 7.2-.8 9.9 1.6 2 4.8 2.4 7 .8 1.8-1.3 2.5-3.8 1.5-5.7-.9-1.6-2.9-2.2-4.6-1.5-1.2.5-1.9 1.9-1.4 3.1.4.9 1.5 1.3 2.3.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
      );
    case 'dark':
      return <path d="M15.6 5.2a7 7 0 1 0 3.2 12.1 5.6 5.6 0 0 1-3.2-12.1Z" fill="currentColor" />;
    case 'steel':
      return (
        <path
          d="M12 4 19 8v8l-7 4-7-4V8l7-4Zm0 4.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Z"
          fill="currentColor"
          fillRule="evenodd"
        />
      );
    case 'fairy':
      return (
        <path
          d="M12 3.4 14.3 9.7 20.6 12l-6.3 2.3L12 20.6l-2.3-6.3L3.4 12l6.3-2.3L12 3.4Z"
          fill="currentColor"
        />
      );
    default:
      return (
        <>
          <circle cx="12" cy="12" r="6.4" fill="none" stroke="currentColor" strokeWidth="2.3" />
          <circle cx="12" cy="12" r="2.4" fill="currentColor" />
        </>
      );
  }
}

/** Official Pokémon GO circular type icon (bordered HUD medallion, solid orb, or bare white glyph fallback). */
export function PvpTypeIcon({
  type,
  size = 18,
  bare = false,
  bordered = true,
  className = '',
}: {
  type: PokemonType | string;
  size?: number;
  /** When true, renders only the white vector glyph. */
  bare?: boolean;
  /** When true, uses the official white-bordered Pokémon GO type medallion (`_BORDERED.png`). */
  bordered?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (bare) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={`shrink-0 text-white ${className}`}
        aria-hidden="true"
      >
        <TypeGlyph type={type} />
      </svg>
    );
  }

  if (!failed) {
    return (
      <img
        src={pogoTypeIconUrl(type, bordered)}
        alt=""
        width={size}
        height={size}
        draggable={false}
        onError={() => setFailed(true)}
        className={`shrink-0 select-none object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)] ${className}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    );
  }

  const color = TYPE_COLORS[type] ?? '#64748b';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.45)] ${
        bordered ? 'ring-1 ring-white/80' : ''
      } ${className}`}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 32% 28%, color-mix(in srgb, ${color} 72%, white), ${color} 72%)`,
      }}
      aria-hidden="true"
    >
      <svg width={Math.round(size * 0.68)} height={Math.round(size * 0.68)} viewBox="0 0 24 24" className="text-white">
        <TypeGlyph type={type} />
      </svg>
    </span>
  );
}

/** Official Pokémon GO HUD Poké Ball indicator (`pokeball_sprite.png`, dimmed when fainted). */
export function PokeballPip({ alive, active = false, size = 15 }: { alive: boolean; active?: boolean; size?: number }) {
  const [failed, setFailed] = useState(false);

  if (!failed) {
    return (
      <img
        src={POGO_POKEBALL_URL}
        alt=""
        width={size}
        height={size}
        draggable={false}
        onError={() => setFailed(true)}
        className={`shrink-0 select-none object-contain transition-transform duration-150 ${
          active && alive ? 'scale-110 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]' : ''
        } ${alive ? 'opacity-100' : 'opacity-40 grayscale brightness-75'}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      className={`shrink-0 transition-transform duration-150 ${active && alive ? 'scale-110' : ''} ${alive ? 'opacity-100' : 'opacity-45'}`}
      aria-hidden="true"
    >
      <circle cx="9" cy="9" r="7.8" fill={alive ? '#f8fafc' : '#64748b'} stroke={alive ? '#1e293b' : '#475569'} strokeWidth="1.2" />
      <path d="M1.2 9A7.8 7.8 0 0 1 16.8 9Z" fill={alive ? '#ef4444' : '#475569'} />
      <line x1="1.2" y1="9" x2="16.8" y2="9" stroke={alive ? '#1e293b' : '#334155'} strokeWidth="1.6" />
      <circle cx="9" cy="9" r="2.6" fill={alive ? '#ffffff' : '#94a3b8'} stroke={alive ? '#1e293b' : '#334155'} strokeWidth="1.3" />
    </svg>
  );
}

/** Official Pokémon GO Protect Shield icon (`ShieldButton.png`), with SVG fallback. */
export function ShieldHexIcon({ active, size = 16, className = '' }: { active: boolean; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);

  if (!failed) {
    return (
      <img
        src={POGO_SHIELD_URL}
        alt=""
        width={size}
        height={size}
        draggable={false}
        onError={() => setFailed(true)}
        className={`shrink-0 select-none object-contain ${
          active ? 'opacity-100 drop-shadow-[0_2px_6px_rgba(236,72,153,0.45)]' : 'opacity-30 grayscale brightness-75'
        } ${className}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      className={`shrink-0 ${active ? 'opacity-100' : 'opacity-35'} ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pogoShieldGrad" x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="#fbcfe8" />
          <stop offset="45%" stopColor="#ec4899" />
          <stop offset="100%" stopColor="#9333ea" />
        </linearGradient>
      </defs>
      <polygon
        points="14,2 24.4,8 24.4,20 14,26 3.6,20 3.6,8"
        fill={active ? 'url(#pogoShieldGrad)' : '#64748b'}
        stroke={active ? '#fdf2f8' : '#94a3b8'}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Official Pokémon GO top-left exit/flee button (`btn_run_away.png`), with SVG fallback. */
export function FleeIcon({ size = 30 }: { size?: number }) {
  const [failed, setFailed] = useState(false);

  if (!failed) {
    return (
      <img
        src={POGO_FLEE_URL}
        alt=""
        width={size}
        height={size}
        draggable={false}
        onError={() => setFailed(true)}
        className="shrink-0 select-none object-contain drop-shadow-[0_2px_5px_rgba(0,0,0,0.45)]"
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    );
  }

  return (
    <span
      className="inline-flex items-center justify-center rounded-full bg-white/95 shadow-md ring-1 ring-white"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="#18a57a"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="15" cy="5.5" r="2" fill="#18a57a" stroke="none" />
        <path d="M9.5 11.2 12.8 9l3.2 2.2 2.5-.8" />
        <path d="m12.8 9-1.6 5.2 3.8 2.4-1.2 3.6" />
        <path d="m10.5 14.5-3.2 1.8-1.8 3" />
      </svg>
    </span>
  );
}

/** Official Pokémon GO Shadow flame icon (`shadow_icon.png`) with an inline purple-flame SVG fallback. */
export function ShadowIcon({ size = 18, className = '' }: { size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={`shrink-0 select-none text-shadow-ink ${className}`}
        aria-hidden="true"
      >
        <path
          d="M12.6 2.5c.6 3.2-1.8 5.2-1.8 7.8 0 1.3.9 2.2 2.1 2.2 1.6 0 2.7-1.6 2.7-3.4 2.5 2 3.9 4.7 3.9 7.4A7.5 7.5 0 0 1 12 24a7.5 7.5 0 0 1-7.5-7.5c0-4.4 3.4-7.6 5.6-10.2 1-1.2 1.8-2.4 2.5-3.8Z"
          fill="currentColor"
          opacity="0.92"
        />
        <path
          d="M12 13.2c1.8 1.5 2.8 3.2 2.8 5a3 3 0 0 1-6 0c0-1.6 1.1-3.3 3.2-5Z"
          fill="#f3e8ff"
          opacity="0.9"
        />
      </svg>
    );
  }
  return (
    <img
      src={POGO_SHADOW_URL}
      alt=""
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className={`shrink-0 select-none object-contain drop-shadow-[0_1px_3px_rgba(88,28,135,0.65)] ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

/** Unified Shadow Pokémon badge using the official purple GO flame icon and `--shadow-ink` theme token. */
export function ShadowBadge({
  label,
  compact = false,
  size = 14,
  className = '',
}: {
  label: string;
  compact?: boolean;
  size?: number;
  className?: string;
}) {
  if (compact) {
    return (
      <span className={`inline-flex shrink-0 items-center align-middle ${className}`} title={label}>
        <ShadowIcon size={size} />
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-md bg-shadow-ink/15 px-1.5 py-0.5 text-[10px] font-bold leading-none text-shadow-ink ${className}`}
    >
      <ShadowIcon size={size} />
      <span>{label}</span>
    </span>
  );
}

/** Circular countdown clock ring matching Pokémon GO's top-right battle timer indicator. */
export function ClockRing({ pctLeft, urgent = false, size = 16 }: { pctLeft: number; urgent?: boolean; size?: number }) {
  const r = 6.5;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, pctLeft));
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" className="shrink-0" aria-hidden="true">
      <circle cx="9" cy="9" r={r} fill="rgba(15,23,42,0.45)" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        stroke={urgent ? '#fb7185' : '#ffffff'}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - clamped)}
        transform="rotate(-90 9 9)"
      />
      <circle cx="9" cy="9" r="1.4" fill={urgent ? '#fb7185' : '#ffffff'} />
    </svg>
  );
}

export function FullscreenIcon({ exit = false, size = 16 }: { exit?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {exit ? (
        <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />
      ) : (
        <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />
      )}
    </svg>
  );
}

export function GearIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export function SoundIcon({ muted = false, size = 16 }: { muted?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fillOpacity="0.18" />
      {muted ? (
        <>
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </>
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6" />
        </>
      )}
    </svg>
  );
}
