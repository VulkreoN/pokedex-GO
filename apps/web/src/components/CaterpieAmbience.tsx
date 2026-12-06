/**
 * Gentle Viridian Forest atmosphere for the secret Caterpie theme ("Chenipan a faim"):
 * - Light mode: sunlit golden-lime pollen motes and a few slow-drifting translucent leaf bits.
 * - Dark mode: serene Viridian fireflies twinkling softly across the night canopy.
 * Rendered strictly behind `#root` content (`z-index: -1`, `pointer-events: none`) and hidden for reduced motion.
 */
import { useTeam } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

const FIREFLIES = Array.from({ length: 16 }, (_, i) => {
  const mint = i % 4 === 0;
  const size = 2.6 + (i % 4) * 0.85;
  return {
    left: (i * 23 + 9) % 94 + 3,
    top: (i * 37 + 14) % 82 + 8,
    driftDur: 11 + ((i * 5) % 9),
    pulseDur: 2.8 + ((i * 3) % 4) * 0.75,
    delay: (i * 1.35) % 12,
    dx: ((i % 5) - 2) * 26,
    dy: -18 - (i % 4) * 14,
    size,
    bg: mint ? '#a7f7ad' : '#eaff85',
    glow: mint ? '0 0 10px 3px rgb(120 235 135 / 0.55)' : '0 0 11px 3px rgb(225 255 110 / 0.52)',
  };
});

const POLLEN = Array.from({ length: 10 }, (_, i) => ({
  left: (i * 31 + 6) % 92 + 4,
  dur: 13 + ((i * 4) % 8),
  delay: (i * 1.9) % 14,
  dx: ((i % 5) - 2) * 22,
  size: 2.5 + (i % 3) * 1.1,
}));

const LEAVES = [
  { left: 14, dur: 19, delay: 2, dx: 48, rot: 210, size: 11 },
  { left: 46, dur: 23, delay: 9, dx: -40, rot: -180, size: 9 },
  { left: 76, dur: 17, delay: 14, dx: 36, rot: 250, size: 12 },
  { left: 89, dur: 21, delay: 6, dx: -52, rot: -220, size: 10 },
];

export function CaterpieAmbience() {
  const team = useTeam();
  const { dark } = useTheme();

  if (team !== 'caterpie') return null;

  return (
    <div className="cat-ambience" aria-hidden="true">
      {dark ? (
        FIREFLIES.map((f, i) => (
          <span
            key={i}
            className="cat-firefly"
            style={{
              left: `${f.left}%`,
              top: `${f.top}%`,
              width: `${f.size}px`,
              height: `${f.size}px`,
              background: f.bg,
              boxShadow: f.glow,
              animationDuration: `${f.driftDur}s, ${f.pulseDur}s`,
              animationDelay: `${-f.delay}s, ${-(f.delay * 0.6)}s`,
              ['--dx' as string]: `${f.dx}px`,
              ['--dy' as string]: `${f.dy}px`,
            }}
          />
        ))
      ) : (
        <>
          {POLLEN.map((p, i) => (
            <span
              key={`p-${i}`}
              className="cat-pollen"
              style={{
                left: `${p.left}%`,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDuration: `${p.dur}s`,
                animationDelay: `${-p.delay}s`,
                ['--dx' as string]: `${p.dx}px`,
              }}
            />
          ))}
          {LEAVES.map((l, i) => (
            <span
              key={`l-${i}`}
              className="cat-leaf-bit"
              style={{
                left: `${l.left}%`,
                width: `${l.size}px`,
                height: `${Math.round(l.size * 0.62)}px`,
                animationDuration: `${l.dur}s`,
                animationDelay: `${-l.delay}s`,
                ['--dx' as string]: `${l.dx}px`,
                ['--rot' as string]: `${l.rot}deg`,
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}
