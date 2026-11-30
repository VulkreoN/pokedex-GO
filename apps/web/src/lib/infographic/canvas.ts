/** Drawing helpers for the PNG / PDF infographics: text that fits, rounded boxes, sprites loaded through the proxy, PDF output. */

import { resolveLiveKey, type Lang } from '@mydexpogo/shared';
import { imageUrl, type DatasetIndex } from '../dataset.js';
import { dexFromImage } from '../live.js';
import { fetchSpriteBlob, mapLimit } from '../pdf.js';
import { downloadBlob } from '../shareImage.js';

export const FONT = '"Bricolage Grotesque Variable", system-ui, -apple-system, sans-serif';

export interface PosterPalette {
  bgTop: string;
  bgBottom: string;
  heroStart: string;
  heroEnd: string;
  accent: string;
  accentSoft: string;
  cardBg: string;
  cardBorder: string;
  pillBg: string;
  pillText: string;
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

export function drawPokeballWatermark(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.1;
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
  ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
  ctx.stroke();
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

/**
 * Resolves each Pokémon image in priority order:
 * 1. Exact matching variant in our CORS-native dataset (when `resolveLiveKey` matched the exact form/costume),
 * 2. Exact page asset `item.image` (fetched via `/api/game/asset` proxy if hosted on Leek Duck — preserves brand-new costumes!),
 * 3. Species cover sprite from our dataset only if both above fail.
 */
export async function loadSprites(
  items: { image: string; name?: string }[],
  idx: DatasetIndex | undefined,
): Promise<{ byKey: Map<string, HTMLImageElement>; cleanup: () => void }> {
  const urlForItem = (item: { image: string; name?: string }): string[] => {
    const candidates: string[] = [];
    let fallbackUrl: string | null = null;
    if (idx) {
      const resolvedKey = resolveLiveKey(item.image, item.name ?? '', idx.hunt);
      const exactVariant = resolvedKey ? idx.variantByKey.get(resolvedKey) : undefined;
      const exactUrl = exactVariant ? imageUrl(idx, exactVariant, false) : null;
      if (exactUrl) candidates.push(exactUrl);
      const dex = dexFromImage(item.image);
      const cover = dex ? idx.coverOf.get(dex) : undefined;
      fallbackUrl = cover ? imageUrl(idx, cover, false) : null;
    }
    if (item.image) candidates.push(item.image);
    if (fallbackUrl) candidates.push(fallbackUrl);
    return [...new Set(candidates)];
  };

  const uniqueKeys = [...new Set(items.map((i) => i.image).filter(Boolean))];
  const itemByImg = new Map<string, { image: string; name?: string }>();
  for (const it of items) if (it.image && !itemByImg.has(it.image)) itemByImg.set(it.image, it);

  const objUrls: string[] = [];
  const byKey = new Map<string, HTMLImageElement>();

  await mapLimit(uniqueKeys, 8, async (imgKey) => {
    const item = itemByImg.get(imgKey)!;
    for (const url of urlForItem(item)) {
      const blob = await fetchCorsSafeBlob(url, 4_500);
      if (!blob) continue;
      const objUrl = URL.createObjectURL(blob);
      objUrls.push(objUrl);
      const el = await loadImageElement(objUrl);
      if (el && el.naturalWidth > 0) {
        byKey.set(imgKey, el);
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
) {
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
    return;
  }
  drawPokeballWatermark(ctx, x + size / 2, y + size / 2, size * 0.34, 'rgba(255,255,255,0.28)');
}

export function drawDateTiles(
  ctx: CanvasRenderingContext2D,
  start: string | null,
  end: string | null,
  lang: Lang,
  rightX: number,
  topY: number,
) {
  if (!start) return;
  const s = new Date(start);
  const e = end ? new Date(end) : null;
  if (Number.isNaN(s.getTime())) return;
  const monthFmt = new Intl.DateTimeFormat(lang, { month: 'short' });
  const timeFmt = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  const sameDay = !e || s.toDateString() === e.toDateString();

  const drawOne = (d: Date, x: number, y: number, w: number, sub?: string) => {
    const h = sub ? 96 : 74;
    roundRect(ctx, x, y, w, h, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = `900 34px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(d.getDate()), x + w / 2, y + 36);

    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(x, y + 46, w, 24);
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillText(monthFmt.format(d).replace(/\.$/, '').toUpperCase(), x + w / 2, y + 63);

    if (sub) {
      ctx.save();
      roundRect(ctx, x, y + 70, w, 26, 0);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 14px ${FONT}`;
      ctx.fillText(sub, x + w / 2, y + 88);
      ctx.restore();
    }
    ctx.textAlign = 'left';
  };

  if (sameDay) {
    const w = 96;
    drawOne(s, rightX - w, topY, w);
    const windowStr = `${timeFmt.format(s)}${e ? ` – ${timeFmt.format(e)}` : ''}`;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = `700 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(windowStr, rightX - w / 2, topY + 96);
    ctx.textAlign = 'left';
  } else {
    const w = 88;
    const gap = 10;
    if (e) {
      drawOne(s, rightX - w * 2 - gap, topY, w, timeFmt.format(s));
      drawOne(e, rightX - w, topY, w, timeFmt.format(e));
    } else {
      drawOne(s, rightX - w, topY, w, timeFmt.format(s));
    }
  }
}

export function ctxWidth(ctx: CanvasRenderingContext2D, text: string): number {
  return ctx.measureText(text).width;
}

/**
 * Generates an A4 PDF infographic by slicing the crisp poster canvas across A4 pages with dark poster bleed.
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
