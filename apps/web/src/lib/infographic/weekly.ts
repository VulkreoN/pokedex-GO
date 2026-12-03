/** The weekly schedule as a PNG / PDF poster. */

import { eventTitle, type Lang, type RichGameEvent } from '@mydexpogo/shared';
import type { DatasetIndex } from '../dataset.js';
import { DAILY_DISCOVERIES, type GameEvent } from '../live.js';
import { fileSlug } from '../pdf.js';
import type { EventExportLabels } from '../eventInfographicExport.js';
import { FONT, type PosterPalette, canvasToPdf, drawBentoPanel, drawGroundShadow, drawPosterBackdrop, drawSpriteOrFallback, fitText, loadSprites, roundRect, wrapWords } from './canvas.js';

const WEEKLY_PALETTE: PosterPalette = {
  light: false,
  bgTop: '#091736',
  bgBottom: '#050c20',
  heroStart: '#0f2857',
  heroEnd: '#1d4ed8',
  accent: '#38bdf8',
  accentSoft: 'rgba(56,189,248,0.22)',
  ink: '#f8fafc',
  inkMuted: 'rgba(186,230,253,0.78)',
  cardBg: 'rgba(255,255,255,0.055)',
  cardBorder: 'rgba(125,211,252,0.22)',
  pillBg: 'rgba(56,189,248,0.20)',
  pillText: '#e0f2fe',
  emblemBg: '#1e3a8a',
  emblemFg: '#ffffff',
  badgeIcon: '📅',
};

export interface WeeklyExportDay {
  wdShort: string;
  dayNum: number;
  monthShort: string;
  isToday: boolean;
}

export interface WeeklyExportEntry {
  ev: GameEvent;
  rich?: RichGameEvent;
  startMs: number;
  endMs: number;
  sprite: string | null;
}

export interface WeeklyExportMulti extends WeeklyExportEntry {
  startCol: number;
  endCol: number;
  startsBefore: boolean;
  endsAfter: boolean;
  sprites: string[];
}

export interface WeeklyExportAlso {
  ev: GameEvent;
  rich?: RichGameEvent;
  endLabel: string | null;
  ongoing?: boolean;
  locationLabel?: string | null;
  sprite: string | null;
  local: boolean;
}

export interface WeeklyExportPayload {
  rangeLabel: string;
  seasonName?: string | null;
  showDaily?: boolean;
  days: WeeklyExportDay[];
  raidsByDay: WeeklyExportEntry[][];
  dailyByDay: WeeklyExportEntry[][];
  multiDay: WeeklyExportMulti[];
  alsoGlobal?: WeeklyExportAlso[];
  alsoLocal?: WeeklyExportAlso[];
}

function weekAccentHex(ev: GameEvent, rich?: RichGameEvent): { border: string; fill: string; icon: string } {
  const s = `${ev.eventType} ${ev.name}`.toLowerCase();
  if (rich?.template === 'max' || /max-|dynamax|gigantamax/.test(s)) return { border: '#e879f9', fill: 'rgba(134,25,143,0.45)', icon: '⚡' };
  if (rich?.template === 'spotlight' || /spotlight/.test(s)) return { border: '#fbbf24', fill: 'rgba(180,83,9,0.45)', icon: '✨' };
  if (rich?.template === 'community_day' || /community-day/.test(s)) return { border: '#34d399', fill: 'rgba(15,118,110,0.45)', icon: '🌿' };
  if (rich?.template === 'raid_day' || /raid-day|raid-hour/.test(s)) return { border: '#fb7185', fill: 'rgba(153,27,27,0.45)', icon: '⚔️' };
  if (/go-battle-league/.test(s)) return { border: '#818cf8', fill: 'rgba(67,56,202,0.45)', icon: '🏆' };
  return { border: '#38bdf8', fill: 'rgba(23,52,115,0.58)', icon: '🗓️' };
}

async function buildWeeklyCanvas(
  data: WeeklyExportPayload,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
): Promise<HTMLCanvasElement> {
  const W = 1600;
  const PAD = 38;
  const CW = W - 2 * PAD;
  const colGap = 12;
  const colW = (CW - 6 * colGap) / 7;

  // Gather sprites across all 7 columns & multi-day bars
  const spriteRequests: { image: string; name?: string }[] = [];
  for (const list of [...data.raidsByDay, ...data.dailyByDay]) {
    for (const item of list) {
      if (item.sprite) spriteRequests.push({ image: item.sprite, name: item.ev.name });
      for (const b of item.ev.extraData?.raidbattles?.bosses?.slice(0, 2) ?? []) {
        spriteRequests.push({ image: b.image, name: b.name });
      }
    }
  }
  for (const m of data.multiDay) {
    for (const src of m.sprites.slice(0, 3)) spriteRequests.push({ image: src, name: m.ev.name });
  }
  for (const a of [...(data.alsoGlobal ?? []), ...(data.alsoLocal ?? [])]) {
    if (a.sprite) spriteRequests.push({ image: a.sprite, name: a.ev.name });
  }
  const { byKey: sprites, cleanup } = await loadSprites(spriteRequests, idx);

  const timeFmt = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  const maxItemsInCol = Math.max(
    2,
    ...data.days.map((_, i) => (data.raidsByDay[i]?.length ?? 0) + (data.dailyByDay[i]?.length ?? 0)),
  );
  const HEADER_H = 104;
  const dailyStripH = data.showDaily !== false ? 122 : 0;
  const colBodyH = Math.max(360, 68 + maxItemsInCol * 114);
  const multiH = data.multiDay.length ? data.multiDay.length * 58 : 0;
  const globalItems = data.alsoGlobal ?? [];
  const globalRows = globalItems.length ? Math.ceil(Math.min(globalItems.length, 8) / 4) : 0;
  const globalH = globalRows ? globalRows * 66 : 0;
  const localItems = data.alsoLocal ?? [];
  const localRows = localItems.length ? Math.ceil(Math.min(localItems.length, 8) / 4) : 0;
  const localH = localRows ? 36 + localRows * 68 : 0;
  const FOOTER_H = 56;
  const H =
    PAD +
    HEADER_H +
    (dailyStripH ? dailyStripH + 16 : 0) +
    colBodyH +
    (multiH ? 14 + multiH : 0) +
    (globalH ? 12 + globalH : 0) +
    (localH ? 20 + localH : 0) +
    FOOTER_H +
    12;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  try {
    drawPosterBackdrop(ctx, W, H, WEEKLY_PALETTE);

    // Header
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 44px ${FONT}`;
    ctx.fillText(`📅  ${t.weekly_title.toUpperCase()}`, PAD, PAD + 44);
    ctx.restore();
    ctx.fillStyle = '#bae6fd';
    ctx.font = `700 22px ${FONT}`;
    ctx.fillText(data.seasonName ? `${data.rangeLabel}  ·  ${data.seasonName}` : data.rangeLabel, PAD, PAD + 78);

    // Optional Daily Discoveries strip (Mon–Sun recurring bonuses)
    let gridY = PAD + HEADER_H;
    if (dailyStripH) {
      ctx.fillStyle = 'rgba(186,230,253,0.78)';
      ctx.font = `900 13px ${FONT}`;
      ctx.fillText(t.weekly_daily_title.toUpperCase(), PAD, gridY + 13);
      const dy = gridY + 22;
      const dh = dailyStripH - 22;
      DAILY_DISCOVERIES.forEach((dd, i) => {
        const x = PAD + i * (colW + colGap);
        drawBentoPanel(
          ctx,
          x,
          dy,
          colW,
          dh,
          WEEKLY_PALETTE,
          14,
          dd ? 'rgba(125,211,252,0.28)' : 'rgba(255,255,255,0.07)',
          dd ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.02)',
        );
        if (!dd) return;
        const copy = lang === 'fr' ? dd.fr : dd.en;
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 14px ${FONT}`;
        ctx.fillText(fitText(ctx, `${dd.icon} ${copy.title}`, colW - 18), x + 10, dy + 24);
        ctx.fillStyle = 'rgba(224,242,254,0.82)';
        ctx.font = `500 11.5px ${FONT}`;
        const lines = wrapWords(ctx, copy.lines.join(' · '), colW - 18, 4);
        lines.forEach((line, li) => ctx.fillText(line, x + 10, dy + 44 + li * 14));
      });
      gridY += dailyStripH + 16;
    }

    // 7 day columns
    data.days.forEach((d, i) => {
      const x = PAD + i * (colW + colGap);
      drawBentoPanel(
        ctx,
        x,
        gridY,
        colW,
        colBodyH,
        WEEKLY_PALETTE,
        18,
        d.isToday ? 'rgba(251,191,36,0.88)' : 'rgba(255,255,255,0.12)',
        d.isToday ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.05)',
      );

      // Day header
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = `800 17px ${FONT}`;
      ctx.fillText(d.wdShort.toUpperCase(), x + 12, gridY + 32);

      roundRect(ctx, x + colW - 44, gridY + 12, 32, 28, 8);
      ctx.fillStyle = d.isToday ? '#fbbf24' : 'rgba(255,255,255,0.16)';
      ctx.fill();
      ctx.fillStyle = d.isToday ? '#0f172a' : '#ffffff';
      ctx.font = `900 17px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(d.dayNum), x + colW - 28, gridY + 32);
      ctx.textAlign = 'left';

      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 10, gridY + 48);
      ctx.lineTo(x + colW - 10, gridY + 48);
      ctx.stroke();

      let cy = gridY + 58;
      // Raids
      for (const r of data.raidsByDay[i] ?? []) {
        const isMega = /mega/i.test(r.ev.name);
        const isShadow = /shadow/i.test(r.ev.name);
        const cardH = 88;
        if (cy + cardH > gridY + colBodyH - 8) break;
        roundRect(ctx, x + 8, cy, colW - 16, cardH, 12);
        ctx.fillStyle = isMega ? 'rgba(8,145,178,0.42)' : isShadow ? 'rgba(126,34,206,0.42)' : 'rgba(190,18,60,0.40)';
        ctx.fill();
        ctx.strokeStyle = isMega ? '#22d3ee' : isShadow ? '#c084fc' : '#fb7185';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const bossImg = r.ev.extraData?.raidbattles?.bosses?.[0]?.image ?? r.sprite;
        if (bossImg) {
          drawGroundShadow(ctx, x + 38, cy + 64, 18, 5);
          drawSpriteOrFallback(ctx, sprites.get(bossImg), x + 14, cy + 16, 48);
        }
        const tx = bossImg ? x + 66 : x + 16;
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.font = `800 12px ${FONT}`;
        ctx.fillText(`${isMega ? (lang === 'fr' ? 'MÉGA' : 'MEGA') : isShadow ? (lang === 'fr' ? 'OBSCUR' : 'SHADOW') : '5★'} · ${t.weekly_raids_new.toUpperCase()}`, tx, cy + 26);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 14px ${FONT}`;
        const lines = wrapWords(ctx, eventTitle(r.ev.name, idx?.speciesByDex, lang, { eventId: r.ev.eventID }), colW - (tx - x) - 14, 3);
        lines.forEach((line, li) => ctx.fillText(line, tx, cy + 46 + li * 17));
        cy += cardH + 8;
      }

      // Daily events
      for (const item of data.dailyByDay[i] ?? []) {
        const st = weekAccentHex(item.ev, item.rich);
        const cardH = 104;
        if (cy + cardH > gridY + colBodyH - 8) break;
        roundRect(ctx, x + 8, cy, colW - 16, cardH, 12);
        ctx.fillStyle = st.fill;
        ctx.fill();
        ctx.strokeStyle = st.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `800 13px ${FONT}`;
        ctx.fillText(`${st.icon} ${timeFmt.format(new Date(item.startMs))}`, x + 16, cy + 22);

        if (item.sprite) drawSpriteOrFallback(ctx, sprites.get(item.sprite), x + 12, cy + 32, 54);
        const tx = item.sprite ? x + 70 : x + 16;
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 14px ${FONT}`;
        const lines = wrapWords(ctx, eventTitle(item.ev.name, idx?.speciesByDex, lang, { eventId: item.ev.eventID }), colW - (tx - x) - 14, 3);
        lines.forEach((line, li) => ctx.fillText(line, tx, cy + 48 + li * 17));
        cy += cardH + 8;
      }
    });

    // Global multi-day spanning bars + ongoing global events (directly inside Events band)
    let nextY = gridY + colBodyH;
    if (data.multiDay.length > 0) {
      let my = nextY + 14;
      for (const m of data.multiDay) {
        const st = weekAccentHex(m.ev, m.rich);
        const bx = PAD + (m.startCol - 1) * (colW + colGap);
        const bw = (m.endCol - m.startCol + 1) * colW + (m.endCol - m.startCol) * colGap;
        roundRect(ctx, bx, my, bw, 50, 14);
        ctx.fillStyle = st.fill;
        ctx.fill();
        ctx.strokeStyle = st.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const title = `${m.startsBefore ? '‹ ' : ''}${eventTitle(m.ev.name, idx?.speciesByDex, lang, { eventId: m.ev.eventID })}${m.endsAfter ? ' ›' : ''}`;
        const spritesCount = Math.min(3, m.sprites.length);
        const spritesSpace = spritesCount * 38 + (spritesCount ? 16 : 0);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 18px ${FONT}`;
        ctx.fillText(fitText(ctx, title, bw - 32 - spritesSpace), bx + 16, my + 32);

        m.sprites.slice(0, 3).forEach((src, si) => {
          drawSpriteOrFallback(ctx, sprites.get(src), bx + bw - 14 - (spritesCount - si) * 38, my + 5, 40);
        });
        my += 58;
      }
      nextY = my;
    }

    const drawCardGrid = (items: WeeklyExportAlso[], topY: number, rowStep: number) => {
      const cardGap = 12;
      const cardW = (CW - 3 * cardGap) / 4;
      items.slice(0, 8).forEach((a, idxItem) => {
        const col = idxItem % 4;
        const row = Math.floor(idxItem / 4);
        const cx = PAD + col * (cardW + cardGap);
        const cy = topY + row * rowStep;
        roundRect(ctx, cx, cy, cardW, 58, 12);
        ctx.fillStyle = a.local ? 'rgba(251,191,36,0.16)' : 'rgba(56,189,248,0.18)';
        ctx.fill();
        ctx.strokeStyle = a.local ? 'rgba(251,191,36,0.45)' : 'rgba(125,211,252,0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        if (a.sprite) drawSpriteOrFallback(ctx, sprites.get(a.sprite), cx + 8, cy + 7, 44);
        const tx = a.sprite ? cx + 58 : cx + 14;
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 14px ${FONT}`;
        ctx.fillText(fitText(ctx, `${a.local ? '📍 ' : '🌍 '}${eventTitle(a.ev.name, idx?.speciesByDex, lang, { eventId: a.ev.eventID })}`, cardW - (tx - cx) - 10), tx, cy + 25);
        const subParts: string[] = [];
        if (a.locationLabel) subParts.push(a.locationLabel);
        if (a.endLabel) subParts.push(t.weekly_until(a.endLabel));
        else if (a.ongoing) subParts.push(t.weekly_ongoing);
        if (subParts.length > 0) {
          ctx.fillStyle = 'rgba(224,242,254,0.75)';
          ctx.font = `600 12px ${FONT}`;
          ctx.fillText(fitText(ctx, subParts.join(' · '), cardW - (tx - cx) - 10), tx, cy + 44);
        }
      });
    };

    if (globalItems.length > 0) {
      const gy = nextY + 12;
      drawCardGrid(globalItems, gy, 66);
      nextY = gy + globalH;
    }

    // Also happening: local & exclusive events only (omitted when hidden)
    if (localItems.length > 0) {
      const ay = nextY + 20;
      ctx.fillStyle = 'rgba(253,230,138,0.85)';
      ctx.font = `800 14px ${FONT}`;
      ctx.fillText(`📍  ${t.weekly_also_local.toUpperCase()}`, PAD, ay + 14);
      drawCardGrid(localItems, ay + 24, 68);
    }

    // Footer
    const fy = H - 20;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = `800 20px ${FONT}`;
    ctx.fillText('MyDexPoGo', PAD, fy);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `500 16px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(t.events_export_footer('Leek Duck'), W - PAD, fy);
    ctx.textAlign = 'left';

    return canvas;
  } finally {
    cleanup();
  }
}

export async function renderWeeklyInfographicImage(
  data: WeeklyExportPayload,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
): Promise<{ blob: Blob; filename: string }> {
  const canvas = await buildWeeklyCanvas(data, idx, lang, t);
  try {
    const blob = await new Promise<Blob>((ok, ko) =>
      canvas.toBlob((b) => (b ? ok(b) : ko(new Error('toBlob'))), 'image/png'),
    );
    return { blob, filename: `ma-semaine-${fileSlug(data.rangeLabel)}.png` };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function exportWeeklyInfographicPdf(
  data: WeeklyExportPayload,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
): Promise<{ blob: Blob; filename: string }> {
  const canvas = await buildWeeklyCanvas(data, idx, lang, t);
  try {
    return await canvasToPdf(canvas, `ma-semaine-${fileSlug(data.rangeLabel)}.pdf`, 'l', '#091736');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
