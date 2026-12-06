/**
 * Drives the foil of the secret holo theme, card by card, on Pokémon cards (`[data-mon]`):
 * - With a mouse: the hovered card tilts crisply toward the pointer with bright rainbow diffraction & glare,
 *   while nearby cards catch a subtle sympathetic shimmer (without turning the whole grid into jelly).
 * - On phones / while scrolling: a smooth diagonal light wave glides across visible cards.
 * Only visible cards are touched, at most once per animation frame, and only while the theme is active.
 */
import { useEffect } from 'react';
import { useTeam } from '../lib/team.js';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function HoloSheen() {
  const team = useTeam();

  useEffect(() => {
    if (team !== 'holo') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const observed = new WeakSet<HTMLElement>();
    const shown = new Set<HTMLElement>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const el = e.target as HTMLElement;
        if (e.isIntersecting) shown.add(el);
        else {
          shown.delete(el);
          el.removeAttribute('data-holo-active');
        }
      }
      queue();
    });
    const watch = () => {
      document.querySelectorAll<HTMLElement>('[data-mon]').forEach((el) => {
        if (observed.has(el)) return;
        observed.add(el);
        io.observe(el);
      });
    };
    let watchTimer = 0;
    const mo = new MutationObserver(() => {
      if (!watchTimer) watchTimer = window.setTimeout(() => { watchTimer = 0; watch(); }, 150);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    watch();

    let mouse: { x: number; y: number; at: number } | null = null;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const H = window.innerHeight || 1;
      const W = window.innerWidth || 1;
      const byMouse = mouse !== null && Date.now() - mouse.at < 3500;
      for (const el of shown) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        let mx: number;
        let my: number;
        let rx = 0;
        let ry = 0;
        let o = 0.48;
        let active = false;
        const ty = (r.top + r.height / 2) / H;
        const tx = (r.left + r.width / 2) / W;
        const restX = 0.5 + 0.32 * Math.sin((ty * 1.2 + tx * 0.55) * Math.PI * 2);
        const restY = clamp(0.7 - ty * 0.45, 0.18, 0.82);
        if (byMouse && mouse) {
          const lx = (mouse.x - r.left) / r.width;
          const ly = (mouse.y - r.top) / r.height;
          const inside = lx >= 0 && lx <= 1 && ly >= 0 && ly <= 1;
          const dx = Math.max(r.left - mouse.x, 0, mouse.x - r.right);
          const dy = Math.max(r.top - mouse.y, 0, mouse.y - r.bottom);
          const k = clamp(1 - Math.hypot(dx, dy) / 200, 0, 1);
          const sk = k * k * (3 - 2 * k);
          mx = restX + (clamp(lx, -0.25, 1.25) - restX) * sk;
          my = restY + (clamp(ly, -0.25, 1.25) - restY) * sk;
          if (inside) {
            active = true;
            if (!reduce) {
              rx = (0.5 - ly) * 18;
              ry = (lx - 0.5) * 20;
            }
            o = 1;
          } else {
            if (!reduce && sk > 0) {
              rx = (0.5 - clamp(ly, 0, 1)) * 4 * sk;
              ry = (clamp(lx, 0, 1) - 0.5) * 5 * sk;
            }
            o = 0.28 + 0.44 * sk;
          }
        } else {
          // Scrolling / touch: diagonal prism band rolls across the binder.
          mx = 0.5 + 0.42 * Math.sin((ty * 1.45 + tx * 0.65) * Math.PI * 2);
          my = clamp(1 - ty * 0.9, 0.08, 0.92);
          o = 0.38 + 0.28 * Math.max(0, 1 - Math.abs(ty - 0.48) * 1.9);
        }
        if (active) el.setAttribute('data-holo-active', '');
        else el.removeAttribute('data-holo-active');
        el.style.setProperty('--mx', mx.toFixed(3));
        el.style.setProperty('--my', my.toFixed(3));
        el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
        el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
        el.style.setProperty('--o', o.toFixed(3));
      }
    };
    function queue() {
      if (!raf) raf = requestAnimationFrame(paint);
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      mouse = { x: e.clientX, y: e.clientY, at: Date.now() };
      queue();
    };
    const onLeave = () => {
      mouse = null;
      queue();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue, { passive: true });
    return () => {
      io.disconnect();
      mo.disconnect();
      window.clearTimeout(watchTimer);
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      document.querySelectorAll<HTMLElement>('[data-mon]').forEach((el) => {
        el.removeAttribute('data-holo-active');
        for (const v of ['--mx', '--my', '--rx', '--ry', '--o']) el.style.removeProperty(v);
      });
    };
  }, [team]);

  return null;
}
