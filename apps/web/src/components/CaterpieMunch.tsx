/**
 * Unlock cutscene of the Caterpie theme ("Chenipan a faim"): the whole screen turns into a leaf and a Caterpie eats it
 * in a spiral, bite by bite, crumbs flying and a crunch now and then, until what is left of the leaf falls away and
 * the theme shows through. Runs inside the easter-egg overlay, which removes it after 6.2 s.
 */
import { useLayoutEffect, useRef } from 'react';
import { playCrunch } from '../lib/feedback.js';

type Pt = { x: number; y: number };

const cubic = (a: Pt, b: Pt, c: Pt, d: Pt, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  };
};

/** A leaf filling the screen: lit from the top left, a midrib from corner to corner and its side veins. */
function drawLeaf(g: CanvasRenderingContext2D, W: number, H: number, dark: boolean) {
  const light = g.createRadialGradient(W * 0.3, H * 0.12, 0, W * 0.45, H * 0.45, Math.hypot(W, H) * 0.75);
  if (dark) {
    light.addColorStop(0, '#4f8f32');
    light.addColorStop(0.48, '#28571e');
    light.addColorStop(1, '#102612');
  } else {
    light.addColorStop(0, '#c2e276');
    light.addColorStop(0.45, '#8dbd45');
    light.addColorStop(1, '#4f7f25');
  }
  g.fillStyle = light;
  g.fillRect(0, 0, W, H);
  const p0 = { x: W * 0.04, y: H * 1.04 };
  const p1 = { x: W * 0.3, y: H * 0.62 };
  const p2 = { x: W * 0.62, y: H * 0.38 };
  const p3 = { x: W * 1.02, y: -H * 0.04 };
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(255, 255, 236, 0.42)';
  g.lineWidth = Math.max(5, W / 70);
  g.beginPath();
  g.moveTo(p0.x, p0.y);
  g.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
  g.stroke();
  g.lineWidth = Math.max(2, W / 180);
  g.strokeStyle = 'rgba(255, 255, 236, 0.3)';
  for (let i = 1; i <= 8; i++) {
    const p = cubic(p0, p1, p2, p3, i / 9);
    g.beginPath();
    g.moveTo(p.x, p.y);
    g.quadraticCurveTo(p.x + W * 0.02, p.y - H * 0.16, p.x - W * 0.15, p.y - H * 0.3);
    g.moveTo(p.x, p.y);
    g.quadraticCurveTo(p.x + W * 0.2, p.y + H * 0.06, p.x + W * 0.45, p.y - H * 0.02);
    g.stroke();
  }
}

export function CaterpieMunch() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const catRef = useRef<HTMLImageElement>(null);

  useLayoutEffect(() => {
    const cv = canvasRef.current;
    const cat = catRef.current;
    const g = cv?.getContext('2d');
    if (!cv || !cat || !g) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    g.scale(dpr, dpr);
    const dark = document.documentElement.classList.contains('dark');
    drawLeaf(g, W, H, dark);

    const size = Math.round(Math.min(150, Math.max(96, Math.min(W, H) / 4.2)));
    cat.style.width = `${size}px`;
    // The official artwork faces left with its mouth about 30% across and 42% down.
    const place = (p: Pt, left: boolean) => {
      cat.style.transform = `translate(${p.x - size * (left ? 0.3 : 0.7)}px, ${p.y - size * 0.42}px) scaleX(${left ? 1 : -1})`;
    };
    const cx = W / 2;
    const cy = H / 2;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      place({ x: cx, y: cy }, false);
      return;
    }

    // An elliptic spiral from the left edge to the middle, three turns: the leaf ends up eaten to a lace.
    const STEPS = 60;
    const TURNS = 3;
    const r = Math.max(22, Math.min(W, H) / 11);
    const at = (k: number): Pt => {
      const t = k / STEPS;
      const a = Math.PI + t * Math.PI * 2 * TURNS;
      return { x: cx + Math.cos(a) * (W * 0.5) * (1 - t), y: cy + Math.sin(a) * (H * 0.45) * (1 - t) };
    };
    const hole = (x: number, y: number, rad: number) => {
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
    };
    const overlay = cv.parentElement;
    const crumbs = (p: Pt) => {
      if (!overlay) return;
      for (let i = 0; i < 4; i++) {
        const d = document.createElement('i');
        d.className = 'cat-crumb';
        d.style.left = `${p.x}px`;
        d.style.top = `${p.y}px`;
        d.style.setProperty('--dx', `${(Math.random() - 0.5) * 70}px`);
        d.style.setProperty('--dy', `${-10 + Math.random() * 60}px`);
        d.style.background = i % 2 ? '#8dbd45' : '#c2e276';
        overlay.appendChild(d);
        window.setTimeout(() => d.remove(), 800);
      }
    };

    place(at(0), false);
    let k = 0;
    let timer = 0;
    const bite = () => {
      const p = at(k);
      const next = at(Math.min(STEPS, k + 1));
      const dx = next.x - p.x;
      const dy = next.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      g.globalCompositeOperation = 'destination-out';
      hole(p.x, p.y, r);
      hole(p.x + nx * r * 0.75, p.y + ny * r * 0.75, r * 0.62);
      hole(p.x - nx * r * 0.75, p.y - ny * r * 0.75, r * 0.58);
      g.globalCompositeOperation = 'source-over';
      place(p, dx < 0);
      crumbs(p);
      if (k % 3 === 0) playCrunch(0.18);
      k += 1;
      if (k <= STEPS) timer = window.setTimeout(bite, 62);
    };
    timer = window.setTimeout(bite, 450);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="cat-munch-leaf" />
      <img ref={catRef} src="/icons/team-caterpie.png" alt="" className="cat-munch-cat" />
    </>
  );
}
