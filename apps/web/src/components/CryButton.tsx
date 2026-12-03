/** Speaker button to play a Pokémon's base cry or distinct Mega / form cry (hidden when sounds are off). */
import { useState } from 'react';
import { playPokemonCry } from '../lib/cry.js';
import { stopEggSound } from '../lib/eggAudio.js';
import { noteCryHeard } from '../lib/eggBus.js';
import { useFeedbackPref } from '../lib/feedback.js';
import { useT } from '../lib/i18n.js';

export function CryButton({
  dex,
  name,
  english,
  cryId,
  size = 'md',
  onPlay,
}: {
  dex: number;
  name: string;
  english: string;
  /** Optional Showdown stem for a distinct Mega/Primal/form cry (e.g. `"charizard-megax"`). */
  cryId?: string | null;
  /** `'md'` icon button for headers; `'sm'` compact header icon; `'pill'` labeled button under variant cards. */
  size?: 'md' | 'sm' | 'pill';
  onPlay?: () => void;
}) {
  const t = useT();
  const sounds = useFeedbackPref('sounds');
  const [playing, setPlaying] = useState(false);
  if (!sounds) return null;

  const play = () => {
    stopEggSound();
    playPokemonCry({ dex, english, cryId, onState: setPlaying });
    noteCryHeard(dex);
    onPlay?.();
  };

  if (size === 'pill') {
    return (
      <button
        type="button"
        onClick={play}
        aria-label={t.cry(name)}
        title={t.cry(name)}
        className={`mt-0.5 flex min-h-7 w-full touch-manipulation items-center justify-center gap-1 rounded-md py-0.5 text-[11px] font-semibold transition active:scale-[0.96] ${
          playing ? 'bg-sky/15 text-sky' : 'text-ink-3 hover:bg-paper-2 hover:text-ink-2'
        }`}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`pointer-events-none ${playing ? 'pop' : ''}`}>
          <path d="M11 5 6 9H3v6h3l5 4Z" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
        </svg>
        {t.cry_short}
      </button>
    );
  }

  const dim = size === 'sm' ? 'h-8 w-8' : 'h-11 w-11';
  const iconDim = size === 'sm' ? 16 : 20;

  return (
    <button
      type="button"
      onClick={play}
      aria-label={t.cry(name)}
      title={t.cry(name)}
      className={`inline-flex ${dim} shrink-0 touch-manipulation items-center justify-center rounded-full text-ink-2 transition hover:bg-paper-2 active:scale-[0.92] ${playing ? 'bg-sky/15 text-sky' : ''}`}
    >
      <svg width={iconDim} height={iconDim} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`pointer-events-none ${playing ? 'pop' : ''}`}>
        <path d="M11 5 6 9H3v6h3l5 4Z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
      </svg>
    </button>
  );
}
