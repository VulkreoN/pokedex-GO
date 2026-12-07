/**
 * Subtle Gen 1 Cinnabar VRAM glitch ambience for the secret `missingno` theme.
 * Renders strictly behind `#root` (`z-index: -1`, `pointer-events: none`), uses only GPU
 * `transform`/`opacity`/`clip-path` animations, and is hidden under `prefers-reduced-motion`.
 */
import { useTeam } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

const HEX_TOKENS = [
  { text: '0x00', left: 6, top: 22, dur: 15, delay: 2.2 },
  { text: '0xFF', left: 82, top: 18, dur: 17, delay: 9.4 },
  { text: '×128', left: 14, top: 68, dur: 19, delay: 5.1 },
  { text: '№000', left: 74, top: 52, dur: 14, delay: 11.3 },
  { text: '0x7F', left: 42, top: 14, dur: 21, delay: 14.7 },
  { text: 'ERR', left: 86, top: 76, dur: 16, delay: 3.8 },
  { text: '▒', left: 26, top: 44, dur: 13, delay: 8.6 },
];

const PIXEL_BLOCKS = [
  { left: 10, top: 34, w: 14, h: 4, dx: 8, dur: 11, delay: 1.4, alt: false },
  { left: 78, top: 28, w: 7, h: 7, dx: -6, dur: 13, delay: 6.2, alt: true },
  { left: 64, top: 62, w: 18, h: 3, dx: 10, dur: 15, delay: 10.5, alt: false },
  { left: 20, top: 82, w: 6, h: 6, dx: -8, dur: 12, delay: 4.1, alt: true },
  { left: 90, top: 42, w: 12, h: 4, dx: -7, dur: 16, delay: 12.8, alt: false },
  { left: 48, top: 74, w: 8, h: 5, dx: 6, dur: 14, delay: 7.9, alt: true },
];

export function MissingnoAmbience() {
  const team = useTeam();
  const { dark } = useTheme();

  if (team !== 'missingno') return null;

  const colA = dark ? '#a855f7' : '#2dd4bf';
  const colB = dark ? '#f97316' : '#e879f9';

  return (
    <div className="mno-amb" aria-hidden="true">
      {HEX_TOKENS.map((tok, i) => (
        <span
          key={i}
          className="mno-hex"
          style={{
            left: `${tok.left}%`,
            top: `${tok.top}%`,
            ['--dur' as string]: `${tok.dur}s`,
            ['--delay' as string]: `${-tok.delay}s`,
          }}
        >
          {tok.text}
        </span>
      ))}
      {PIXEL_BLOCKS.map((b, i) => (
        <span
          key={i}
          className="mno-blk"
          style={{
            left: `${b.left}%`,
            top: `${b.top}%`,
            width: `${b.w}px`,
            height: `${b.h}px`,
            background: b.alt ? colB : colA,
            ['--dx' as string]: `${b.dx}px`,
            ['--dur' as string]: `${b.dur}s`,
            ['--delay' as string]: `${-b.delay}s`,
          }}
        />
      ))}
      <img className="mno-mini-sprite" src="/icons/missingno.png" alt="" />
    </div>
  );
}
