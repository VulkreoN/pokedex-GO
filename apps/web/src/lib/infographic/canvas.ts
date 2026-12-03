/** Drawing helpers for the PNG / PDF infographics: rich poster backdrops, podiums, shadows, emblems, sprites and PDF output. */

import { resolveLiveKey, type Lang } from '@mydexpogo/shared';
import { imageUrl, type DatasetIndex } from '../dataset.js';
import { dexFromImage } from '../live.js';
import { fetchSpriteBlob, mapLimit } from '../pdf.js';
import { downloadBlob } from '../shareImage.js';

export const FONT = '"Bricolage Grotesque Variable", system-ui, -apple-system, sans-serif';

export type PosterTheme = 'dark' | 'light';

export interface PosterPalette {
  light?: boolean;
  bgTop: string;
  bgBottom: string;
  heroStart: string;
  heroEnd: string;
  accent: string;
  accentSoft: string;
  ink: string;
  inkMuted: string;
  cardBg: string;
  cardBorder: string;
  pillBg: string;
  pillText: string;
  emblemBg: string;
  emblemFg: string;
  badgeIcon: string;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export function fitText(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > width) s = s.slice(0, -1);
  return `${s}…`;
}

export function wrapWords(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 6): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) {
    const remainingStart = lines.join(' ').length;
    const leftover = text.replace(/\s+/g, ' ').trim().slice(remainingStart).trim();
    lines.push(fitText(ctx, lines.length === maxLines - 1 && leftover.length > current.length ? leftover : current, maxWidth));
  }
  return lines.slice(0, maxLines);
}

export function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color = '#fbbf24') {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fillStyle = color;
  ctx.fill();
}

/** Crisp Pokémon GO 3-star shiny cluster (1 main + 2 accents) placed near a free-floating sprite. */
export function drawShinyCluster(ctx: CanvasRenderingContext2D, x: number, y: number, r = 9, color = '#fbbf24', halo?: string) {
  ctx.save();
  if (halo) {
    ctx.beginPath();
    ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
    ctx.fillStyle = halo;
    ctx.fill();
  }
  sparkle(ctx, x, y, r, color);
  sparkle(ctx, x + r * 0.95, y - r * 0.72, r * 0.52, color);
  sparkle(ctx, x - r * 0.85, y + r * 0.82, r * 0.42, color);
  ctx.restore();
}

export function drawPokeballWatermark(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.09;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx - r * 0.34, cy);
  ctx.moveTo(cx + r * 0.34, cy);
  ctx.lineTo(cx + r, cy);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Atmospheric poster backdrop: gradient + studio spotlight cone + subtle dot-grid texture + faint Poké Ball mark. */
export function drawPosterBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, pal: PosterPalette) {
  const isLight = !!pal.light;
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, pal.bgTop);
  bg.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Diagonal studio spotlight beam sweeping over the hero stage
  ctx.save();
  const beam = ctx.createRadialGradient(w * 0.52, 220, 30, w * 0.52, 260, w * 0.65);
  beam.addColorStop(0, pal.accentSoft);
  beam.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 0, w, Math.min(h, 880));

  // Subtle geometric dot pattern across the canvas so the background feels printed, never flat HTML
  ctx.fillStyle = isLight ? 'rgba(30,41,59,0.035)' : 'rgba(255,255,255,0.028)';
  const step = 36;
  for (let y = 18; y < h; y += step) {
    for (let x = 18; x < w; x += step) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Two subtle large watermark rings at opposite corners
  drawPokeballWatermark(ctx, w - 90, 150, 175, isLight ? 'rgba(15,23,42,0.045)' : 'rgba(255,255,255,0.045)');
  if (h > 900) {
    drawPokeballWatermark(ctx, 85, h - 180, 150, isLight ? 'rgba(15,23,42,0.035)' : 'rgba(255,255,255,0.035)');
  }
  ctx.restore();
}

/** 3D elliptical display podium for Spotlight Hour and single-hero Max / Raid Days. */
export function drawStagePodium(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, accent: string, isLight = false) {
  ctx.save();
  // Soft drop shadow on the floor
  const sh = ctx.createRadialGradient(cx, cy + ry * 2.1, rx * 0.2, cx, cy + ry * 2.1, rx * 1.25);
  sh.addColorStop(0, isLight ? 'rgba(15,23,42,0.22)' : 'rgba(0,0,0,0.62)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(cx, cy + ry * 2.0, rx * 1.25, ry * 1.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cylinder side wall
  const wallH = ry * 1.55;
  const sideGrad = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
  if (isLight) {
    sideGrad.addColorStop(0, '#c8b48e');
    sideGrad.addColorStop(0.35, '#e7d7b8');
    sideGrad.addColorStop(0.7, '#d5c29e');
    sideGrad.addColorStop(1, '#b69f78');
  } else {
    sideGrad.addColorStop(0, '#091529');
    sideGrad.addColorStop(0.35, '#1d375c');
    sideGrad.addColorStop(0.7, '#112545');
    sideGrad.addColorStop(1, '#071020');
  }
  ctx.fillStyle = sideGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy + wallH, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rx, cy);
  ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fill();

  // Top disc with crisp specular rim
  const topGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
  if (isLight) {
    topGrad.addColorStop(0, '#faf3e3');
    topGrad.addColorStop(1, '#e6d6b5');
  } else {
    topGrad.addColorStop(0, '#274978');
    topGrad.addColorStop(1, '#122544');
  }
  ctx.fillStyle = topGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.globalAlpha = isLight ? 0.55 : 0.45;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

/** Soft elliptical contact shadow under a free-floating Pokémon sprite. */
export function drawGroundShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, isLight = false) {
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, rx);
  g.addColorStop(0, isLight ? 'rgba(15,23,42,0.22)' : 'rgba(0,0,0,0.48)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Sleek bento panel with thin glow border and subtle top highlight. */
export function drawBentoPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  pal: PosterPalette,
  radius = 22,
  borderOverride?: string,
  fillOverride?: string,
) {
  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = fillOverride ?? pal.cardBg;
  ctx.fill();
  ctx.strokeStyle = borderOverride ?? pal.cardBorder;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // Subtle top specular line inside the card
  ctx.save();
  roundRect(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(4, radius - 1));
  ctx.clip();
  ctx.fillStyle = pal.light ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.06)';
  ctx.fillRect(x, y, w, 2);
  ctx.restore();
  ctx.restore();
}

export type EmblemKind = 'wild' | 'incense' | 'raid' | 'egg' | 'research' | 'rocket' | 'pass' | 'move' | 'mega' | 'bonus';

/** Crisp rounded-square vector emblem tile (like Paradis Tropical's left section badges). */
export function drawSectionEmblem(
  ctx: CanvasRenderingContext2D,
  kind: EmblemKind,
  x: number,
  y: number,
  size: number,
  bg: string,
  fg: string,
  stars?: number,
  iconImg?: HTMLImageElement,
) {
  ctx.save();
  roundRect(ctx, x, y, size, size, Math.round(size * 0.24));
  ctx.fillStyle = bg;
  ctx.fill();

  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.fillStyle = fg;
  ctx.strokeStyle = fg;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'raid') {
    // Official Pokémon GO Raid boss icon above tier stars (with clean vector fallback)
    if (iconImg && iconImg.naturalWidth > 0 && iconImg.naturalHeight > 0) {
      const box = stars ? size * 0.62 : size * 0.74;
      const sc = Math.min(box / iconImg.naturalWidth, box / iconImg.naturalHeight);
      const dw = iconImg.naturalWidth * sc;
      const dh = iconImg.naturalHeight * sc;
      const iy = stars ? y + size * 0.08 + (box - dh) / 2 : cy - dh / 2;
      ctx.drawImage(iconImg, cx - dw / 2, iy, dw, dh);
    } else {
      const iconY = stars ? cy - size * 0.1 : cy;
      const r = size * 0.22;
      ctx.beginPath();
      ctx.arc(cx, iconY, r, Math.PI * 0.15, Math.PI * 0.85, true);
      ctx.lineTo(cx - r * 0.55, iconY + r * 0.9);
      ctx.lineTo(cx + r * 0.55, iconY + r * 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = Math.max(2, size * 0.065);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.6, iconY - r * 0.5);
      ctx.lineTo(cx - r * 1.15, iconY - r * 1.15);
      ctx.moveTo(cx + r * 0.6, iconY - r * 0.5);
      ctx.lineTo(cx + r * 1.15, iconY - r * 1.15);
      ctx.stroke();
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx - r * 0.35, iconY + r * 0.05, r * 0.2, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.35, iconY + r * 0.05, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (stars) {
      ctx.fillStyle = '#fbbf24';
      const n = Math.min(5, stars);
      const starTxt = '★'.repeat(n);
      ctx.font = `900 ${Math.round(size * (n >= 5 ? 0.17 : 0.21))}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(starTxt, cx, y + size - size * 0.10);
      ctx.textAlign = 'left';
    }
  } else if (iconImg && iconImg.naturalWidth > 0 && iconImg.naturalHeight > 0) {
    // Official Pokémon GO transparent PNG icon for wild grass, mega orb, egg, Team Rocket, etc.
    const box = size * 0.68;
    const sc = Math.min(box / iconImg.naturalWidth, box / iconImg.naturalHeight);
    const dw = iconImg.naturalWidth * sc;
    const dh = iconImg.naturalHeight * sc;
    ctx.drawImage(iconImg, cx - dw / 2, cy - dh / 2, dw, dh);
  } else if (kind === 'wild') {
    // Stylized Pokémon tall grass tuft (5 curved grass blades springing from a ground arc)
    const baseY = cy + size * 0.25;
    const blades: { dx: number; tx: number; ty: number; w: number }[] = [
      { dx: -0.18, tx: -0.30, ty: -0.14, w: 0.085 },
      { dx: -0.09, tx: -0.18, ty: -0.27, w: 0.095 },
      { dx: 0.0,   tx: 0.01,  ty: -0.31, w: 0.105 },
      { dx: 0.09,  tx: 0.19,  ty: -0.26, w: 0.095 },
      { dx: 0.18,  tx: 0.30,  ty: -0.13, w: 0.085 },
    ];
    for (const b of blades) {
      const bx = cx + size * b.dx;
      const tipX = cx + size * b.tx;
      const tipY = cy + size * b.ty;
      const hw = size * b.w * 0.5;
      ctx.beginPath();
      ctx.moveTo(bx - hw, baseY);
      ctx.quadraticCurveTo(bx + (tipX - bx) * 0.45 - hw * 0.5, (baseY + tipY) * 0.5, tipX, tipY);
      ctx.quadraticCurveTo(bx + (tipX - bx) * 0.45 + hw * 0.5, (baseY + tipY) * 0.5, bx + hw, baseY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(cx, baseY + size * 0.01, size * 0.27, size * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'egg') {
    // Egg silhouette with spots
    ctx.beginPath();
    ctx.ellipse(cx, cy + size * 0.03, size * 0.22, size * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx - size * 0.07, cy - size * 0.04, size * 0.055, 0, Math.PI * 2);
    ctx.arc(cx + size * 0.08, cy + size * 0.08, size * 0.045, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'research') {
    // Field research binoculars
    const r = size * 0.13;
    ctx.beginPath();
    ctx.arc(cx - r * 1.15, cy + r * 0.4, r, 0, Math.PI * 2);
    ctx.arc(cx + r * 1.15, cy + r * 0.4, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(2.5, size * 0.08);
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.0, cy - r * 1.2);
    ctx.lineTo(cx - r * 1.15, cy + r * 0.2);
    ctx.moveTo(cx + r * 1.0, cy - r * 1.2);
    ctx.lineTo(cx + r * 1.15, cy + r * 0.2);
    ctx.moveTo(cx - r * 0.8, cy - r * 0.4);
    ctx.lineTo(cx + r * 0.8, cy - r * 0.4);
    ctx.stroke();
  } else if (kind === 'rocket') {
    ctx.fillStyle = '#ef4444';
    ctx.font = `900 ${Math.round(size * 0.56)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('R', cx, cy + size * 0.2);
    ctx.textAlign = 'left';
  } else if (kind === 'mega') {
    // DNA / Mega spiral ribbon
    ctx.lineWidth = Math.max(2.4, size * 0.065);
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.12, cy - size * 0.14);
    ctx.bezierCurveTo(cx + size * 0.14, cy - size * 0.06, cx - size * 0.14, cy + size * 0.06, cx + size * 0.12, cy + size * 0.14);
    ctx.moveTo(cx + size * 0.12, cy - size * 0.14);
    ctx.bezierCurveTo(cx - size * 0.14, cy - size * 0.06, cx + size * 0.14, cy + size * 0.06, cx - size * 0.12, cy + size * 0.14);
    ctx.stroke();
  } else if (kind === 'move') {
    // TM disc
    ctx.lineWidth = Math.max(2.2, size * 0.06);
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.08, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Pass / ticket / star emblem
    sparkle(ctx, cx, cy, size * 0.26, fg);
  }
  ctx.restore();
}

const loadImageElement = (src: string) =>
  new Promise<HTMLImageElement | null>((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });

const PROXY_FIRST_HOSTS = new Set(['cdn.leekduck.com', 'leekduck.com', 'www.leekduck.com']);

const PROXYABLE_HOSTS = new Set([...PROXY_FIRST_HOSTS, 'raw.githubusercontent.com', 'trade.pokemongopro.com', 'www.serebii.net']);

async function fetchProxiedBlob(url: string, timeoutMs: number): Promise<Blob | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`/api/game/asset?url=${encodeURIComponent(url)}`, {
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetches an image blob CORS-safely, using our same-origin `/api/game/asset` proxy for non-CORS hosts like Leek Duck. */
async function fetchCorsSafeBlob(url: string, timeoutMs = 4_500): Promise<Blob | null> {
  let parsed: URL | null = null;
  try {
    parsed = new URL(url, location.origin);
  } catch {}

  if (parsed && parsed.protocol === 'https:' && PROXY_FIRST_HOSTS.has(parsed.hostname)) {
    const proxied = await fetchProxiedBlob(parsed.toString(), timeoutMs + 2_000);
    if (proxied) return proxied;
    return await fetchSpriteBlob(url, timeoutMs);
  }

  const direct = await fetchSpriteBlob(url, timeoutMs);
  if (direct) return direct;
  if (parsed && parsed.protocol === 'https:' && PROXYABLE_HOSTS.has(parsed.hostname)) {
    return await fetchProxiedBlob(parsed.toString(), timeoutMs + 2_000);
  }
  return null;
}

export interface SpriteRequest {
  image: string;
  name?: string;
  /** Optional custom map key (defaults to `image`). Useful for requesting shiny variants alongside normal ones. */
  key?: string;
  shiny?: boolean;
}

/**
 * Resolves each Pokémon image in priority order:
 * 1. Exact matching variant in our CORS-native dataset (when `resolveLiveKey` matched the exact form/costume),
 * 2. Exact page asset `item.image` (fetched via `/api/game/asset` proxy if hosted on Leek Duck — preserves brand-new costumes!),
 * 3. Species cover sprite from our dataset only if both above fail.
 */
export async function loadSprites(
  items: SpriteRequest[],
  idx: DatasetIndex | undefined,
): Promise<{ byKey: Map<string, HTMLImageElement>; cleanup: () => void }> {
  const urlForItem = (item: SpriteRequest): string[] => {
    const candidates: string[] = [];
    let fallbackUrl: string | null = null;
    const shiny = !!item.shiny;
    if (idx) {
      const resolvedKey = resolveLiveKey(item.image, item.name ?? '', idx.hunt);
      const exactVariant = resolvedKey ? idx.variantByKey.get(resolvedKey) : undefined;
      const exactUrl = exactVariant ? imageUrl(idx, exactVariant, shiny && exactVariant.hasShiny) : null;
      if (exactUrl) candidates.push(exactUrl);
      const dex = dexFromImage(item.image);
      const cover = dex ? idx.coverOf.get(dex) : undefined;
      fallbackUrl = cover ? imageUrl(idx, cover, shiny && cover.hasShiny) : null;
    }
    if (!shiny && item.image) candidates.push(item.image);
    if (fallbackUrl) candidates.push(fallbackUrl);
    if (shiny && item.image) candidates.push(item.image);
    return [...new Set(candidates)];
  };

  const itemByKey = new Map<string, SpriteRequest>();
  for (const it of items) {
    const k = it.key ?? it.image;
    if (k && !itemByKey.has(k)) itemByKey.set(k, it);
  }

  const objUrls: string[] = [];
  const byKey = new Map<string, HTMLImageElement>();

  await mapLimit([...itemByKey.keys()], 8, async (mapKey) => {
    const item = itemByKey.get(mapKey)!;
    for (const url of urlForItem(item)) {
      const blob = await fetchCorsSafeBlob(url, 4_500);
      if (!blob) continue;
      const objUrl = URL.createObjectURL(blob);
      objUrls.push(objUrl);
      const el = await loadImageElement(objUrl);
      if (el && el.naturalWidth > 0) {
        byKey.set(mapKey, el);
        return;
      }
    }
  });

  return {
    byKey,
    cleanup: () => objUrls.forEach((u) => URL.revokeObjectURL(u)),
  };
}

/** Loads raw page assets (bonus icons, event hero banner) directly with CORS-safe proxy fallback. */
export async function loadRawAssets(urls: (string | null | undefined)[]): Promise<{ byUrl: Map<string, HTMLImageElement>; cleanup: () => void }> {
  const unique = [...new Set(urls.filter((u): u is string => !!u && !u.includes('default')))];
  const objUrls: string[] = [];
  const byUrl = new Map<string, HTMLImageElement>();

  await mapLimit(unique, 8, async (url) => {
    const blob = await fetchCorsSafeBlob(url, 4_500);
    if (!blob) return;
    const objUrl = URL.createObjectURL(blob);
    objUrls.push(objUrl);
    const el = await loadImageElement(objUrl);
    if (el && el.naturalWidth > 0) byUrl.set(url, el);
  });

  return {
    byUrl,
    cleanup: () => objUrls.forEach((u) => URL.revokeObjectURL(u)),
  };
}

export function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

export function drawSpriteOrFallback(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | undefined,
  x: number,
  y: number,
  size: number,
  isLight = false,
) {
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
    return;
  }
  drawPokeballWatermark(ctx, x + size / 2, y + size / 2, size * 0.34, isLight ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.28)');
}

export function drawDateTiles(
  ctx: CanvasRenderingContext2D,
  start: string | null,
  end: string | null,
  lang: Lang,
  rightX: number,
  topY: number,
  opts: { light?: boolean; showLocalLabel?: boolean; allDayLabel?: string } = {},
) {
  if (!start) return;
  const s = new Date(start);
  const e = end ? new Date(end) : null;
  if (Number.isNaN(s.getTime())) return;
  const monthFmt = new Intl.DateTimeFormat(lang, { month: 'short' });
  const timeFmt = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  const sameDay = !e || s.toDateString() === e.toDateString();
  const isAllDay = sameDay && !!e && s.getHours() === 0 && s.getMinutes() === 0 && e.getHours() === 23 && e.getMinutes() >= 55;
  const inkUnder = opts.light ? '#1e293b' : 'rgba(255,255,255,0.92)';
  const subLabelY = opts.showLocalLabel ? topY + 20 : topY;

  if (opts.showLocalLabel) {
    ctx.save();
    ctx.fillStyle = opts.light ? '#475569' : 'rgba(255,255,255,0.72)';
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'center';
    const blockW = sameDay ? 104 : e ? 190 : 94;
    ctx.fillText(lang === 'fr' ? 'Heure locale' : 'Local time', rightX - blockW / 2, topY + 12);
    ctx.restore();
  }

  const drawOne = (d: Date, x: number, y: number, w: number, sub?: string) => {
    const h = sub ? 102 : 78;
    ctx.save();
    ctx.shadowColor = opts.light ? 'rgba(15,23,42,0.14)' : 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    roundRect(ctx, x, y, w, h, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRect(ctx, x, y, w, h, 14);
    ctx.clip();
    ctx.fillStyle = '#0f172a';
    ctx.font = `900 38px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(d.getDate()), x + w / 2, y + 40);

    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(x, y + 50, w, 28);
    ctx.fillStyle = '#0f172a';
    ctx.font = `900 16px ${FONT}`;
    ctx.fillText(monthFmt.format(d).replace(/\.$/, '').toUpperCase(), x + w / 2, y + 70);

    if (sub) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x, y + 78, w, 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 14px ${FONT}`;
      ctx.fillText(sub, x + w / 2, y + 95);
    }
    ctx.restore();
    ctx.textAlign = 'left';
  };

  if (sameDay) {
    const w = 104;
    drawOne(s, rightX - w, subLabelY, w);
    const windowStr = isAllDay
      ? (opts.allDayLabel ?? (lang === 'fr' ? 'Toute la journée' : 'All day'))
      : `${timeFmt.format(s)}${e ? ` – ${timeFmt.format(e)}` : ''}`;
    ctx.fillStyle = inkUnder;
    ctx.font = `800 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(windowStr, rightX - w / 2, subLabelY + 102);
    ctx.textAlign = 'left';
  } else {
    const w = 90;
    const gap = 10;
    if (e) {
      drawOne(s, rightX - w * 2 - gap, subLabelY, w, timeFmt.format(s));
      drawOne(e, rightX - w, subLabelY, w, timeFmt.format(e));
    } else {
      drawOne(s, rightX - w, subLabelY, w, timeFmt.format(s));
    }
  }
}

export function ctxWidth(ctx: CanvasRenderingContext2D, text: string): number {
  return ctx.measureText(text).width;
}

/**
 * Generates an A4 PDF infographic by slicing the crisp poster canvas across A4 pages with poster bleed.
 * Guarantees 100% French typography, gradients, date tiles and Pokémon sprites without Helvetica font limitations.
 */
export async function canvasToPdf(canvas: HTMLCanvasElement, filename: string, orientation: 'p' | 'l', bgHex: string): Promise<{ blob: Blob; filename: string }> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 5;
  const usableW = pageW - margin * 2;
  const usableH = pageH - margin * 2;

  const pxPerMm = canvas.width / usableW;
  const slicePxH = Math.floor(usableH * pxPerMm);

  const [r, g, b] = [
    parseInt(bgHex.slice(1, 3), 16) || 9,
    parseInt(bgHex.slice(3, 5), 16) || 21,
    parseInt(bgHex.slice(5, 7), 16) || 51,
  ];

  const totalPages = Math.max(1, Math.ceil(canvas.height / slicePxH));
  const slice = document.createElement('canvas');
  try {
    for (let p = 0; p < totalPages; p++) {
      if (p > 0) doc.addPage();
      doc.setFillColor(r, g, b);
      doc.rect(0, 0, pageW, pageH, 'F');

      const sy = p * slicePxH;
      const sh = Math.min(slicePxH, canvas.height - sy);
      slice.width = canvas.width;
      slice.height = sh;
      const sctx = slice.getContext('2d')!;
      sctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);
      const dataUrl = slice.toDataURL('image/png');
      const drawH = (sh / canvas.width) * usableW;
      doc.addImage(dataUrl, 'PNG', margin, margin, usableW, drawH, undefined, 'FAST');
    }
  } finally {
    slice.width = 0;
    slice.height = 0;
  }

  const blob = doc.output('blob');
  downloadBlob(blob, filename);
  return { blob, filename };
}
