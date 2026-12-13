/**
 * Generates shareable graphic-poster PNGs and A4 PDFs for Pokémon GO events.
 * - Three bespoke poster compositions:
 *   1. Spotlight Hour: giant display name behind podium-mounted Pokémon + Shiny, PvP Top-1 IVs & Recommended Megas bento.
 *   2. Raid Day / Max Battle Day: dramatic multi-boss stage scene + per-group schedule pills + centered display title + bento bonuses/moves.
 *   3. Long Events & Community Days: editorial header + proportional multi-column bento packing with vector emblems & free-floating sprites.
 * - Supports both `'dark'` (deep studio) and `'light'` (sunlit editorial cream) poster styles.
 * - Uses CORS-safe sprites & same-origin `/api/game/asset` proxy for Leek Duck icons so the canvas never taints.
 */

import {
  bonusFr,
  eventLabelFr,
  eventTextFr,
  eventTitle,
  inferRaidTier,
  monsFr,
  moveFr,
  raidBossSummary,
  rankTable,
  resolveLiveKey,
  type EventBonusItem,
  type EventDetailMon,
  type EventHours,
  type EventMonGroup,
  type EventTemplateKind,
  type Lang,
  type LocalizedText,
  type PokemonType,
  type PvpPokemon,
  type PvpTop,
  type RichGameEvent,
  type ToolPokemon,
  type ToolsData,
} from '@mydexpogo/shared';
import { fallbackBonusIcon, resolveBonusIcon } from './bonusIcons.js';
import { TYPE_COLORS } from '../components/TypeBadge.js';
import { imageUrl, type DatasetIndex } from './dataset.js';
import { typeName } from './i18n.js';
import { dexFromImage, formatHours, liveName, sourceSite, splitLiveLabel } from './live.js';
import { fileSlug } from './pdf.js';
import {
  FONT,
  type EmblemKind,
  type PosterPalette,
  type PosterTheme,
  type SpriteRequest,
  canvasToPdf,
  ctxWidth,
  drawBentoPanel,
  drawCoverImage,
  drawDateTiles,
  drawGroundShadow,
  drawPosterBackdrop,
  drawSectionEmblem,
  drawShinyCluster,
  drawSpriteOrFallback,
  drawStagePodium,
  fitText,
  loadRawAssets,
  loadSprites,
  roundRect,
  sparkle,
  wrapWords,
} from './infographic/canvas.js';

const DARK_PALETTES: Record<EventTemplateKind, PosterPalette> = {
  max: {
    light: false,
    bgTop: '#19082d',
    bgBottom: '#090315',
    heroStart: '#4c0f7c',
    heroEnd: '#9d174d',
    accent: '#e879f9',
    accentSoft: 'rgba(232,121,249,0.22)',
    ink: '#f8fafc',
    inkMuted: 'rgba(226,232,240,0.74)',
    cardBg: 'rgba(255,255,255,0.065)',
    cardBorder: 'rgba(232,121,249,0.34)',
    pillBg: 'rgba(232,121,249,0.24)',
    pillText: '#fae8ff',
    emblemBg: '#4c1d95',
    emblemFg: '#ffffff',
    badgeIcon: '⚡',
  },
  community_day: {
    light: false,
    bgTop: '#062620',
    bgBottom: '#031210',
    heroStart: '#065f46',
    heroEnd: '#0f766e',
    accent: '#34d399',
    accentSoft: 'rgba(52,211,153,0.22)',
    ink: '#f8fafc',
    inkMuted: 'rgba(209,250,229,0.76)',
    cardBg: 'rgba(255,255,255,0.06)',
    cardBorder: 'rgba(52,211,153,0.34)',
    pillBg: 'rgba(52,211,153,0.22)',
    pillText: '#d1fae5',
    emblemBg: '#065f46',
    emblemFg: '#ffffff',
    badgeIcon: '🌿',
  },
  spotlight: {
    light: false,
    bgTop: '#081d3f',
    bgBottom: '#040e24',
    heroStart: '#0c2d5c',
    heroEnd: '#164e87',
    accent: '#38bdf8',
    accentSoft: 'rgba(56,189,248,0.26)',
    ink: '#f8fafc',
    inkMuted: 'rgba(224,242,254,0.78)',
    cardBg: 'rgba(7,24,54,0.72)',
    cardBorder: 'rgba(56,189,248,0.48)',
    pillBg: '#ffffff',
    pillText: '#0f172a',
    emblemBg: '#0369a1',
    emblemFg: '#ffffff',
    badgeIcon: '✨',
  },
  raid_day: {
    light: false,
    bgTop: '#2c0910',
    bgBottom: '#120408',
    heroStart: '#881337',
    heroEnd: '#b91c1c',
    accent: '#fb7185',
    accentSoft: 'rgba(251,113,133,0.24)',
    ink: '#f8fafc',
    inkMuted: 'rgba(254,226,226,0.78)',
    cardBg: 'rgba(255,255,255,0.065)',
    cardBorder: 'rgba(251,113,133,0.36)',
    pillBg: 'rgba(251,113,133,0.24)',
    pillText: '#ffe4e6',
    emblemBg: '#9f1239',
    emblemFg: '#ffffff',
    badgeIcon: '⚔️',
  },
  event: {
    light: false,
    bgTop: '#091836',
    bgBottom: '#040c1f',
    heroStart: '#0f2857',
    heroEnd: '#1d4ed8',
    accent: '#fbbf24',
    accentSoft: 'rgba(56,189,248,0.22)',
    ink: '#f8fafc',
    inkMuted: 'rgba(226,232,240,0.76)',
    cardBg: 'rgba(255,255,255,0.06)',
    cardBorder: 'rgba(125,211,252,0.30)',
    pillBg: 'rgba(251,191,36,0.22)',
    pillText: '#fef3c7',
    emblemBg: '#1e40af',
    emblemFg: '#ffffff',
    badgeIcon: '🗓️',
  },
};

const LIGHT_PALETTES: Record<EventTemplateKind, PosterPalette> = {
  max: {
    light: true,
    bgTop: '#f7ecfa',
    bgBottom: '#eadbf2',
    heroStart: '#6b21a8',
    heroEnd: '#a21caf',
    accent: '#86198f',
    accentSoft: 'rgba(168,85,247,0.18)',
    ink: '#1e1b4b',
    inkMuted: '#5b4b7a',
    cardBg: 'rgba(255,255,255,0.68)',
    cardBorder: 'rgba(147,51,234,0.25)',
    pillBg: '#6b21a8',
    pillText: '#ffffff',
    emblemBg: '#6b21a8',
    emblemFg: '#ffffff',
    badgeIcon: '⚡',
  },
  community_day: {
    light: true,
    bgTop: '#f3f7ea',
    bgBottom: '#e1ecd5',
    heroStart: '#047857',
    heroEnd: '#0f766e',
    accent: '#0f766e',
    accentSoft: 'rgba(16,185,129,0.18)',
    ink: '#122b26',
    inkMuted: '#3f6259',
    cardBg: 'rgba(255,255,255,0.68)',
    cardBorder: 'rgba(15,118,110,0.26)',
    pillBg: '#065f46',
    pillText: '#ffffff',
    emblemBg: '#065f46',
    emblemFg: '#ffffff',
    badgeIcon: '🌿',
  },
  spotlight: {
    light: true,
    bgTop: '#faf1dc',
    bgBottom: '#eedcb7',
    heroStart: '#0f4c75',
    heroEnd: '#1b6ca8',
    accent: '#0f4c75',
    accentSoft: 'rgba(245,158,11,0.20)',
    ink: '#14263d',
    inkMuted: '#4c5f76',
    cardBg: 'rgba(255,255,255,0.68)',
    cardBorder: 'rgba(15,76,117,0.24)',
    pillBg: '#0f4c75',
    pillText: '#ffffff',
    emblemBg: '#1b4965',
    emblemFg: '#ffffff',
    badgeIcon: '✨',
  },
  raid_day: {
    light: true,
    bgTop: '#fbede4',
    bgBottom: '#f2d9cb',
    heroStart: '#9f1239',
    heroEnd: '#c2410c',
    accent: '#be123c',
    accentSoft: 'rgba(225,29,72,0.16)',
    ink: '#2a1218',
    inkMuted: '#6f414b',
    cardBg: 'rgba(255,255,255,0.68)',
    cardBorder: 'rgba(190,18,60,0.25)',
    pillBg: '#9f1239',
    pillText: '#ffffff',
    emblemBg: '#9f1239',
    emblemFg: '#ffffff',
    badgeIcon: '⚔️',
  },
  event: {
    light: true,
    bgTop: '#f8ebd0',
    bgBottom: '#eedbb4',
    heroStart: '#184a63',
    heroEnd: '#256c8a',
    accent: '#184a63',
    accentSoft: 'rgba(245,158,11,0.18)',
    ink: '#14283b',
    inkMuted: '#4e6174',
    cardBg: 'rgba(235,213,170,0.52)',
    cardBorder: 'rgba(255,255,255,0.82)',
    pillBg: '#184a63',
    pillText: '#ffffff',
    emblemBg: '#1d4e66',
    emblemFg: '#ffffff',
    badgeIcon: '🗓️',
  },
};

function paletteFor(template: EventTemplateKind, theme: PosterTheme): PosterPalette {
  return (theme === 'light' ? LIGHT_PALETTES : DARK_PALETTES)[template];
}

export interface EventExportLabels {
  events_templates: Record<string, string>;
  events_debut: string;
  events_new_shiny: string;
  events_special_bg: string;
  events_new_move: string;
  events_super_max: string;
  events_evo_req: string;
  events_highlights: string;
  events_bonuses: string;
  events_bonuses_free: string;
  events_bonuses_ticket: string;
  events_spawns: string;
  events_incense: string;
  events_ticket_only: string;
  events_raids: string;
  events_eggs: string;
  events_research: string;
  events_moves: string;
  events_gopass: string;
  events_gopass_free: string;
  events_gopass_deluxe: string;
  events_ticket: string;
  events_export_footer: (site: string) => string;
  new_badge: string;
  weekly_title: string;
  weekly_multiday: string;
  weekly_raids_new: string;
  weekly_today: string;
  weekly_all_day: string;
  weekly_daily_title: string;
  weekly_also_global: string;
  weekly_also_local: string;
  weekly_until: (d: string) => string;
  weekly_ongoing: string;
  weekly_gbl_rotation: string;
  raid_players_solo: string;
  raid_players_range: (min: number, rec: number) => string;
}

/** Translates an English Pokémon GO move name (including "+" / "++" suffixes) via the game master moveNames table. */
export function moveNameLocalized(
  raw: string,
  moveNames: Record<string, LocalizedText> | undefined,
  lang: Lang,
): string {
  return moveFr(raw, moveNames, lang);
}

const KNOWN_TYPES = new Set([
  'normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison',
  'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy',
]);

const DARK_INK_TYPES = new Set(['normal', 'fire', 'grass', 'electric', 'ice', 'ground', 'flying', 'bug', 'rock', 'steel', 'fairy']);

/** Extracts announced types from event highlight/summary prose (e.g. "a Fairy- and Flying-type Pokémon"). */
function announcedTypesFromEvent(event: RichGameEvent): ToolPokemon['types'] {
  const texts = [event.summary ?? '', ...event.highlights.map((h) => h.text)];
  for (const txt of texts) {
    const dual = /\ban?\s+([A-Za-z]+)-?\s+and\s+([A-Za-z]+)-type\s+Pok[eé]mon/i.exec(txt);
    if (dual) {
      const t1 = dual[1]!.toLowerCase();
      const t2 = dual[2]!.toLowerCase();
      if (KNOWN_TYPES.has(t1) && KNOWN_TYPES.has(t2)) return [t1, t2] as ToolPokemon['types'];
    }
    const single = /\ban?\s+([A-Za-z]+)-type\s+Pok[eé]mon/i.exec(txt);
    if (single) {
      const t1 = single[1]!.toLowerCase();
      if (KNOWN_TYPES.has(t1)) return [t1] as ToolPokemon['types'];
    }
  }
  return [];
}

export interface ResolvedHeroMon {
  mon: EventDetailMon;
  image: string;
  label: string;
  types: ToolPokemon['types'];
  counterTarget: ToolPokemon | null;
}

/**
 * Promotes featured hero Pokémon to their actual Mega / Gigantamax form on Mega Raid Days and Gigantamax events
 * (Leek Duck often shows the post-raid catchable base sprite like Clefable on Mega Clefable Super Mega Raid Day),
 * and resolves their accurate types + Raid Counters target!
 */
export function resolveHeroMon(
  event: RichGameEvent,
  m: EventDetailMon,
  idx: DatasetIndex | undefined,
  tools: ToolsData | undefined,
  lang: Lang,
): ResolvedHeroMon {
  const dex = dexFromImage(m.image);
  const sp = dex ? idx?.speciesByDex.get(dex) : undefined;
  const isMegaEvent =
    (event.template === 'raid_day' && /\bmega\b/i.test(event.name)) ||
    event.highlights.some((h) => /\bmega\b/i.test(h.title));
  const isGmaxEvent = event.template === 'max' && /gigantamax/i.test(event.name);
  const isPrimal = /\bprimal\b/i.test(m.name) || /\.fPRIMAL\b/i.test(m.image);
  const alreadyMega = /\bmega\b/i.test(m.name) || /\.fMEGA\b/i.test(m.image);
  const alreadyGmax = /gigantamax/i.test(m.name) || /\.fGIGANTAMAX/i.test(m.image);

  let image = m.image;
  let enName = m.name;
  let variantKey = idx ? resolveLiveKey(m.image, m.name, idx.hunt, { eventId: event.eventID }) : null;
  let promotedMega = alreadyMega || isPrimal;
  let synthesizedMega = false;

  if (idx && dex && isMegaEvent && !alreadyMega && !isPrimal) {
    const megaV = idx.variantsByDex.get(dex)?.find((v) => v.kind === 'mega');
    if (megaV) {
      const url = imageUrl(idx, megaV, false);
      if (url) image = url;
      variantKey = megaV.key;
      enName = sp ? `Mega ${sp.name.en}` : `Mega ${m.name}`;
      promotedMega = true;
      synthesizedMega = true;
    }
  } else if (idx && dex && isGmaxEvent && !alreadyGmax) {
    const gmaxV = idx.variantsByDex.get(dex)?.find((v) => v.kind === 'gmax');
    if (gmaxV) {
      const url = imageUrl(idx, gmaxV, false);
      if (url) image = url;
      variantKey = gmaxV.key;
      enName = sp ? `Gigantamax ${sp.name.en}` : `Gigantamax ${m.name}`;
    }
  }

  const label = synthesizedMega && sp
    ? lang === 'fr'
      ? `Méga-${sp.name.fr ?? sp.name.en}`
      : `Mega ${sp.name.en}`
    : liveName(enName, m.image, idx, lang);

  // Resolve types: exact tools variant > announced event types (for brand-new Megas like Mega Clefable) > species types
  const exactTool = tools?.pokemon.find((p) => (variantKey && p.key === variantKey) || (promotedMega && dex && p.dex === dex && p.mega));
  const baseTool = dex ? tools?.pokemon.find((p) => p.dex === dex && !p.mega) : undefined;
  const announced = promotedMega ? announcedTypesFromEvent(event) : [];
  const types = exactTool?.types?.length
    ? exactTool.types
    : announced.length
      ? announced
      : baseTool?.types?.length
        ? baseTool.types
        : (sp?.types ?? []);

  let counterTarget: ToolPokemon | null = exactTool ?? null;
  if (!counterTarget && baseTool) {
    counterTarget = promotedMega
      ? {
          ...baseTool,
          key: variantKey ?? `${baseTool.dex}.fMEGA`,
          mega: true,
          types: types.length ? types : baseTool.types,
        }
      : baseTool;
  }

  return { mon: m, image, label, types, counterTarget };
}

/** Iconic Primals & dual-type Megas prioritized for the Spotlight Hour "Mega Evolve for bonus Candy" card. */
const PRIORITY_MEGA_DEX = new Set([382, 383, 384, 6, 15, 94, 130, 142, 212, 248, 254, 257, 260, 282, 302, 306, 373, 376, 445, 448]);

interface RecommendedMega {
  key: string;
  image: string;
  name: string;
}

function findRecommendedMegas(types: PokemonType[], idx: DatasetIndex | undefined, lang: Lang): RecommendedMega[] {
  if (!idx || !types.length) return [];
  const typeSet = new Set(types);
  const scored: { score: number; rec: RecommendedMega }[] = [];
  const seenDex = new Set<number>();

  for (const v of idx.ds.variants) {
    if (v.kind !== 'mega' || v.datamined || !v.inGameMaster || !v.img) continue;
    if (seenDex.has(v.dex)) continue;
    const sp = idx.speciesByDex.get(v.dex);
    if (!sp) continue;
    const vTypes = v.types?.length ? v.types : sp.types;
    // Primals boost 3 weather types (Kyogre: water/electric/bug, Groudon: fire/grass/ground, Rayquaza: flying/dragon/psychic)
    const boostTypes: PokemonType[] =
      v.dex === 382 ? ['water', 'electric', 'bug']
      : v.dex === 383 ? ['fire', 'grass', 'ground']
      : v.dex === 384 ? ['flying', 'dragon', 'psychic']
      : vTypes;
    const matches = boostTypes.filter((ty) => typeSet.has(ty)).length;
    if (matches === 0) continue;
    const url = imageUrl(idx, v, false);
    if (!url) continue;
    seenDex.add(v.dex);
    const isPrimal = v.dex === 382 || v.dex === 383 || v.dex === 384;
    const score = matches * 10 + (isPrimal ? 6 : 0) + (PRIORITY_MEGA_DEX.has(v.dex) ? 3 : 0);
    scored.push({
      score,
      rec: {
        key: `mega:${v.key}`,
        image: url,
        name: lang === 'fr' ? (sp.name.fr ?? sp.name.en) : sp.name.en,
      },
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3).map((s) => s.rec);
}

interface SpotlightPvpInfo {
  targetName: string;
  targetImage: string | null;
  targetKey: string;
  great: PvpTop;
  ultra: PvpTop;
}

function resolveSpotlightPvp(hero: ResolvedHeroMon, idx: DatasetIndex | undefined, lang: Lang): SpotlightPvpInfo | null {
  const pvp = idx?.ds.pvp;
  if (!idx || !pvp?.pokemon?.length || !pvp.cpm?.length) return null;
  const dex = dexFromImage(hero.image) ?? dexFromImage(hero.mon.image);
  const resolvedKey = resolveLiveKey(hero.image, hero.mon.name, idx.hunt);
  const byKey = new Map<string, PvpPokemon>();
  for (const p of pvp.pokemon) byKey.set(p.key, p);

  const start = (resolvedKey ? byKey.get(resolvedKey) : undefined) ?? (dex ? pvp.pokemon.find((p) => p.dex === dex) : undefined);
  if (!start) return null;

  // Walk evolutions to the final PvP-relevant evolution (e.g. Wimpod -> Golisopod)
  let cur: PvpPokemon = start;
  const visited = new Set<string>([cur.key]);
  while (cur.evolutions?.length) {
    const next: PvpPokemon | undefined = cur.evolutions.map((k) => byKey.get(k)).find((p): p is PvpPokemon => !!p && !visited.has(p.key));
    if (!next) break;
    visited.add(next.key);
    cur = next;
  }

  let great: PvpTop | undefined = cur.top?.great;
  let ultra: PvpTop | undefined = cur.top?.ultra;
  if (!great) {
    const topG = rankTable(pvp, cur, 1500, 50)[0];
    if (topG) great = [topG.ivs.atk, topG.ivs.def, topG.ivs.sta, topG.level, topG.cp];
  }
  if (!ultra) {
    const topU = rankTable(pvp, cur, 2500, 50)[0];
    if (topU) ultra = [topU.ivs.atk, topU.ivs.def, topU.ivs.sta, topU.level, topU.cp];
  }
  if (!great || !ultra) return null;

  const variant = idx.variantByKey.get(cur.key) ?? idx.coverOf.get(cur.dex);
  const targetImage = variant ? imageUrl(idx, variant, false) : null;
  const targetName = lang === 'fr' ? (cur.name.fr ?? cur.name.en) : cur.name.en;
  return {
    targetName,
    targetImage,
    targetKey: `pvp:${cur.key}`,
    great,
    ultra,
  };
}

function drawTypePills(
  ctx: CanvasRenderingContext2D,
  types: PokemonType[],
  cx: number,
  y: number,
  lang: Lang,
  centered = true,
) {
  if (!types.length) return;
  ctx.save();
  ctx.font = `800 13px ${FONT}`;
  const pills = types.map((ty) => {
    const txt = typeName(ty, lang);
    return { ty, txt, w: ctx.measureText(txt).width + 20 };
  });
  const totalW = pills.reduce((s, p) => s + p.w, 0) + (pills.length - 1) * 8;
  let px = centered ? cx - totalW / 2 : cx;
  for (const p of pills) {
    roundRect(ctx, px, y, p.w, 24, 12);
    ctx.fillStyle = TYPE_COLORS[p.ty] ?? '#50646e';
    ctx.fill();
    ctx.fillStyle = DARK_INK_TYPES.has(p.ty) ? '#142129' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(p.txt, px + p.w / 2, y + 16);
    px += p.w + 8;
  }
  ctx.restore();
}

function parseRaidStars(label: string): number | undefined {
  const s = label.toLowerCase();
  if (/\b(?:five|5)[\s-]*(?:star|étoile)|★{5}/.test(s)) return 5;
  if (/\b(?:four|4)[\s-]*(?:star|étoile)|★{4}/.test(s)) return 4;
  if (/\b(?:three|3)[\s-]*(?:star|étoile)|★{3}/.test(s)) return 3;
  if (/\b(?:two|2)[\s-]*(?:star|étoile)|★{2}/.test(s)) return 2;
  if (/\b(?:one|1)[\s-]*(?:star|étoile)|★/.test(s)) return 1;
  if (/\bmega|méga|primal|primo/.test(s)) return 5;
  return undefined;
}

/** Draws a bold display text with a crisp poster outline & subtle drop shadow (no flat HTML typography). */
function drawDisplayTitle(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
  fontSize: number,
  pal: PosterPalette,
  align: CanvasTextAlign = 'left',
) {
  ctx.save();
  ctx.font = `900 ${fontSize}px ${FONT}`;
  ctx.textAlign = align;
  ctx.lineJoin = 'round';
  lines.forEach((line, li) => {
    const ly = y + li * lineHeight;
    if (pal.light) {
      ctx.shadowColor = 'rgba(20,40,59,0.16)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.lineWidth = Math.max(5, Math.round(fontSize * 0.13));
      ctx.strokeStyle = pal.heroStart;
      ctx.strokeText(line, x, ly);
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line, x, ly);
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.48)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line, x, ly);
    }
  });
  ctx.restore();
}

/** Draws one free-floating Pokémon with soft contact shadow, 3-star shiny cluster, and clean typography (zero grey boxes). */
function drawFloatingMon(
  ctx: CanvasRenderingContext2D,
  m: EventDetailMon,
  sprites: Map<string, HTMLImageElement>,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
  cx: number,
  topY: number,
  slotW: number,
  spriteSize: number,
  pal: PosterPalette,
) {
  const spriteY = m.newShiny ? topY + 20 : topY + 4;
  drawGroundShadow(ctx, cx, spriteY + spriteSize - 4, spriteSize * 0.38, spriteSize * 0.11, !!pal.light);
  drawSpriteOrFallback(ctx, sprites.get(m.image), cx - spriteSize / 2, spriteY, spriteSize, !!pal.light);

  if (m.canBeShiny) {
    drawShinyCluster(
      ctx,
      cx + spriteSize * 0.42,
      spriteY + 12,
      8.5,
      pal.light ? '#d97706' : '#fbbf24',
      pal.light ? 'rgba(24,74,99,0.12)' : 'rgba(251,191,36,0.16)',
    );
  }
  if (m.newShiny) {
    ctx.save();
    ctx.font = `900 11px ${FONT}`;
    const label = `✨ ${t.new_badge.toUpperCase()}`;
    const bw = Math.min(slotW - 6, ctx.measureText(label).width + 14);
    roundRect(ctx, cx - bw / 2, topY, bw, 19, 9.5);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.fillText(fitText(ctx, label, bw - 8), cx, topY + 13.5);
    ctx.restore();
  }

  const fullName = liveName(m.name, m.image, idx, lang);
  const { main, form } = splitLiveLabel(fullName);
  const nameY = spriteY + spriteSize + 19;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = pal.ink;
  ctx.font = `800 15px ${FONT}`;
  if (form) {
    ctx.fillText(fitText(ctx, main, slotW - 8), cx, nameY);
    ctx.fillStyle = pal.light ? pal.accent : '#7dd3fc';
    ctx.font = `700 12px ${FONT}`;
    const fLines = wrapWords(ctx, form, slotW - 8, 2);
    fLines.forEach((line, li) => ctx.fillText(line, cx, nameY + 15 + li * 13.5));
  } else {
    const lines = wrapWords(ctx, main, slotW - 8, 2);
    lines.forEach((line, li) => ctx.fillText(line, cx, nameY + li * 16));
  }
  ctx.restore();
}

interface BentoMonGroupCard {
  emblem: EmblemKind;
  stars?: number;
  label: string;
  hoursLabel?: string;
  paid?: boolean;
  mons: EventDetailMon[];
}

/**
 * Packs groups proportionally onto horizontal rows:
 * - Small groups (e.g. Raids 1★ + 3★ + 5★) share a row so they don't leave empty strips.
 * - Multi-habitat / GO Tour sections (2+ groups of 5..12 Pokémon like 4 rotating habitats or 3 Egg pools)
 *   pack cleanly into a compact 2-column bento grid instead of stacking into an ultra-tall strip!
 */
function packBentoRows(cards: BentoMonGroupCard[]): BentoMonGroupCard[][] {
  const mediumCount = cards.filter((c) => c.mons.length >= 5 && c.mons.length <= 12).length;
  const rows: BentoMonGroupCard[][] = [];
  let cur: BentoMonGroupCard[] = [];
  let curSlots = 0;
  for (const card of cards) {
    const isMedium = card.mons.length >= 5 && card.mons.length <= 12;
    if (mediumCount >= 2 && isMedium) {
      if (cur.length === 1 && cur[0]!.mons.length >= 5 && cur[0]!.mons.length <= 12) {
        cur.push(card);
        rows.push(cur);
        cur = [];
        curSlots = 0;
      } else {
        if (cur.length) rows.push(cur);
        cur = [card];
        curSlots = 6;
      }
      continue;
    }
    const needed = Math.min(6, Math.max(1, card.mons.length)) + 1; // +1 for left emblem badge
    if (cur.length > 0 && (curSlots + needed > 9 || cur.length >= 3 || card.mons.length >= 5 || cur[0]!.mons.length >= 5)) {
      rows.push(cur);
      cur = [card];
      curSlots = needed;
    } else {
      cur.push(card);
      curSlots += needed;
    }
  }
  if (cur.length) rows.push(cur);
  return rows;
}

/** Draws a single Spotlight Hour poster inspired by studio esports/G47IX cards. */
function buildSpotlightHeroSection(
  event: RichGameEvent,
  hero: ResolvedHeroMon,
  pvpInfo: SpotlightPvpInfo | null,
  megas: RecommendedMega[],
  freeBonuses: EventBonusItem[],
  sprites: Map<string, HTMLImageElement>,
  rawAssets: Map<string, HTMLImageElement>,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
  pal: PosterPalette,
  W: number,
  PAD: number,
  CW: number,
  mctx: CanvasRenderingContext2D,
): { height: number; draw: (ctx: CanvasRenderingContext2D) => void } {
  const isLight = !!pal.light;
  const heroTitleUpper = hero.label.toUpperCase();
  const primaryBonus = freeBonuses[0];
  const bonusText = primaryBonus ? bonusFr(primaryBonus.text, idx?.speciesByDex, lang, { eventId: event.eventID }) : '';
  const dex = dexFromImage(hero.image) ?? dexFromImage(hero.mon.image);
  const sp = dex ? idx?.speciesByDex.get(dex) : undefined;
  const shinyAvailable = !!(hero.mon.canBeShiny || sp?.shinyReleased);

  const stageH = 448;
  const gap = 16;
  const colW = (CW - gap) / 2;

  // Measure bento heights
  mctx.font = `800 24px ${FONT}`;
  const bonusLines = bonusText ? wrapWords(mctx, bonusText, colW - 44, 3) : [];
  const leftTopH = bonusText ? Math.max(178, 108 + bonusLines.length * 30) : 0;
  const leftBotH = shinyAvailable ? 214 : 0;
  const rightTopH = pvpInfo ? 196 : 0;
  const rightBotH = megas.length > 0 ? 196 : 0;

  const leftTotal = leftTopH + (leftTopH && leftBotH ? gap : 0) + leftBotH;
  const rightTotal = rightTopH + (rightTopH && rightBotH ? gap : 0) + rightBotH;
  const bentoH = Math.max(leftTotal, rightTotal);
  const totalH = PAD + stageH + (bentoH > 0 ? 14 + bentoH : 0);

  return {
    height: totalH,
    draw: (ctx) => {
      // Top-left brand + Spotlight Hour badge pill
      ctx.save();
      ctx.fillStyle = pal.ink;
      ctx.font = `900 28px ${FONT}`;
      ctx.fillText('MyDexPoGo', PAD, PAD + 34);

      const pillTxt = (t.events_templates.spotlight ?? 'HEURE VEDETTE').toUpperCase();
      ctx.font = `900 16px ${FONT}`;
      const pillW = ctx.measureText(pillTxt).width + 32;
      roundRect(ctx, PAD, PAD + 52, pillW, 34, 17);
      ctx.fillStyle = pal.pillBg;
      ctx.fill();
      ctx.fillStyle = pal.pillText;
      ctx.fillText(pillTxt, PAD + 16, PAD + 74);
      ctx.restore();

      // Top-right calendar date tile
      drawDateTiles(ctx, event.start, event.end, lang, W - PAD, PAD + 2, {
        light: isLight,
        showLocalLabel: true,
        allDayLabel: t.weekly_all_day,
      });

      // Giant full-width Pokémon display name BEHIND the sprite & podium
      ctx.save();
      let displaySize = 152;
      ctx.font = `900 ${displaySize}px ${FONT}`;
      while (displaySize > 64 && ctx.measureText(heroTitleUpper).width > CW - 16) {
        displaySize -= 6;
        ctx.font = `900 ${displaySize}px ${FONT}`;
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = isLight ? 'rgba(15,76,117,0.16)' : 'rgba(255,255,255,0.92)';
      ctx.shadowColor = isLight ? 'rgba(15,76,117,0.08)' : 'rgba(56,189,248,0.28)';
      ctx.shadowBlur = 24;
      ctx.fillText(heroTitleUpper, W / 2, PAD + 296);
      ctx.restore();

      // 3D studio podium + giant featured Pokémon sprite
      const podiumCx = W / 2;
      const podiumCy = PAD + 344;
      drawStagePodium(ctx, podiumCx, podiumCy, 232, 42, pal.accent, isLight);
      const heroSize = 248;
      drawGroundShadow(ctx, podiumCx, podiumCy + 4, 98, 22, isLight);
      drawSpriteOrFallback(ctx, sprites.get(hero.image), podiumCx - heroSize / 2, podiumCy - heroSize + 24, heroSize, isLight);

      // Type pills perched cleanly under podium
      if (hero.types.length) {
        drawTypePills(ctx, hero.types, podiumCx, PAD + 418, lang, true);
      }

      if (bentoH <= 0) return;

      const by = PAD + stageH + 14;
      const leftX = PAD;
      const rightX = PAD + colW + gap;
      // Balance card heights cleanly across both columns when both columns have 2 cards
      const lTop = leftTopH && leftBotH && rightTotal > leftTotal ? leftTopH + Math.floor((rightTotal - leftTotal) / 2) : leftTopH;
      const lBot = leftBotH ? (leftTopH ? bentoH - lTop - gap : bentoH) : 0;
      const rTop = rightTopH && rightBotH && leftTotal > rightTotal ? rightTopH + Math.floor((leftTotal - rightTotal) / 2) : rightTopH;
      const rBot = rightBotH ? (rightTopH ? bentoH - rTop - gap : bentoH) : 0;

      // Left-Top: Spotlight Bonus Card
      if (bonusText && lTop > 0) {
        drawBentoPanel(ctx, leftX, by, colW, lTop, pal, 24);
        const primaryFb = primaryBonus ? fallbackBonusIcon(primaryBonus.text) : null;
        const primarySrc = primaryBonus ? resolveBonusIcon(primaryBonus.image, primaryBonus.text) : null;
        const icon = (primarySrc ? rawAssets.get(primarySrc) : undefined) ?? (primaryFb ? rawAssets.get(primaryFb) : undefined);
        // Bold golden multiplier pill if bonus starts with 2× / 3×
        const multMatch = /^(\d+[×x])\s+(.+)/i.exec(bonusText);
        if (multMatch) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(leftX + 54, by + 56, 30, 0, Math.PI * 2);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.font = `900 28px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText(multMatch[1]!.replace('x', '×'), leftX + 54, by + 66);
          ctx.restore();
          if (icon) {
            const sz = 46;
            const sc = Math.min(sz / icon.naturalWidth, sz / icon.naturalHeight);
            ctx.drawImage(icon, leftX + 98, by + 33 + (sz - icon.naturalHeight * sc) / 2, icon.naturalWidth * sc, icon.naturalHeight * sc);
          }
          ctx.fillStyle = pal.ink;
          ctx.font = `900 25px ${FONT}`;
          const restLines = wrapWords(ctx, multMatch[2]!, colW - 44, 2);
          restLines.forEach((line, li) => ctx.fillText(line, leftX + 24, by + 118 + li * 30));
        } else {
          if (icon) {
            const sz = 48;
            const sc = Math.min(sz / icon.naturalWidth, sz / icon.naturalHeight);
            ctx.drawImage(icon, leftX + 24, by + 24, icon.naturalWidth * sc, icon.naturalHeight * sc);
          } else {
            drawSectionEmblem(ctx, 'bonus', leftX + 24, by + 24, 48, pal.emblemBg, pal.emblemFg);
          }
          ctx.fillStyle = pal.ink;
          ctx.font = `800 23px ${FONT}`;
          bonusLines.forEach((line, li) => ctx.fillText(line, leftX + 24, by + 102 + li * 29));
        }
        ctx.fillStyle = pal.inkMuted;
        ctx.font = `600 14px ${FONT}`;
        ctx.fillText(
          lang === 'fr' ? 'Valable sur tous les Pokémon pendant l’heure' : 'Applies to all Pokémon during Spotlight Hour',
          leftX + 24,
          by + lTop - 20,
        );
      }

      // Left-Bottom: Shiny Available Card with actual Shiny Sprite!
      if (shinyAvailable && lBot > 0) {
        const sy = by + (lTop ? lTop + gap : 0);
        drawBentoPanel(ctx, leftX, sy, colW, lBot, pal, 24);
        const shinyImg = sprites.get(`shiny:${hero.image}`) ?? sprites.get(hero.image);
        const sz = 112;
        drawGroundShadow(ctx, leftX + colW / 2, sy + 114, 46, 11, isLight);
        drawSpriteOrFallback(ctx, shinyImg, leftX + colW / 2 - sz / 2, sy + 12, sz, isLight);
        drawShinyCluster(ctx, leftX + colW / 2 + 58, sy + 42, 12, '#fbbf24', 'rgba(251,191,36,0.20)');

        ctx.save();
        ctx.textAlign = 'center';
        ctx.fillStyle = pal.ink;
        ctx.font = `900 22px ${FONT}`;
        ctx.fillText(
          hero.mon.newShiny
            ? `✨ ${t.events_new_shiny}`
            : (lang === 'fr' ? 'Chromatique disponible' : 'Shiny is available'),
          leftX + colW / 2,
          sy + lBot - 44,
        );
        ctx.fillStyle = pal.inkMuted;
        ctx.font = `600 13.5px ${FONT}`;
        ctx.fillText(
          lang === 'fr' ? 'Taux chromatique standard (non boosté)' : 'Standard shiny rate (not boosted)',
          leftX + colW / 2,
          sy + lBot - 20,
        );
        ctx.restore();
      }

      // Right-Top: PvP Rank #1 Great & Ultra League Card
      if (pvpInfo && rTop > 0) {
        drawBentoPanel(ctx, rightX, by, colW, rTop, pal, 24);
        ctx.fillStyle = pal.accent;
        ctx.font = `900 14px ${FONT}`;
        ctx.fillText(
          `${lang === 'fr' ? 'TOP #1 PvP' : 'TOP #1 PvP'}  ·  ${pvpInfo.targetName.toUpperCase()}`,
          rightX + 22,
          by + 32,
        );

        const pvpSprite = sprites.get(pvpInfo.targetKey) ?? sprites.get(hero.image);
        const evoSz = 122;
        drawGroundShadow(ctx, rightX + colW - 76, by + rTop - 28, 42, 10, isLight);
        drawSpriteOrFallback(ctx, pvpSprite, rightX + colW - evoSz - 16, by + (rTop - evoSz) / 2 + 6, evoSz, isLight);

        const drawLeagueRow = (ry: number, badgeColor: string, leagueLabel: string, top: PvpTop) => {
          roundRect(ctx, rightX + 22, ry, 42, 42, 12);
          ctx.fillStyle = badgeColor;
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `900 15px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText(leagueLabel, rightX + 43, ry + 26);
          ctx.textAlign = 'left';

          ctx.fillStyle = pal.ink;
          ctx.font = `900 22px ${FONT}`;
          ctx.fillText(`${top[0]}/${top[1]}/${top[2]}`, rightX + 76, ry + 20);
          ctx.fillStyle = pal.inkMuted;
          ctx.font = `700 14px ${FONT}`;
          ctx.fillText(
            `${lang === 'fr' ? 'Niv.' : 'Lv.'} ${top[3]}  ·  ${top[4]} ${lang === 'fr' ? 'PC' : 'CP'}`,
            rightX + 76,
            ry + 40,
          );
        };
        drawLeagueRow(by + 54, '#2563eb', 'GL', pvpInfo.great);
        drawLeagueRow(by + 114, '#d97706', 'UL', pvpInfo.ultra);
      }

      // Right-Bottom: Mega Evolve for Candy Bonus Card
      if (megas.length > 0 && rBot > 0) {
        const my = by + (rTop ? rTop + gap : 0);
        drawBentoPanel(ctx, rightX, my, colW, rBot, pal, 24);
        drawSectionEmblem(ctx, 'mega', rightX + 20, my + 20, 42, pal.emblemBg, pal.emblemFg, undefined, rawAssets.get('/icons/mega-icon.png'));
        ctx.fillStyle = pal.ink;
        ctx.font = `900 19px ${FONT}`;
        ctx.fillText(
          lang === 'fr' ? 'Méga-Évolution conseillée' : 'Mega Evolve for bonuses',
          rightX + 74,
          my + 38,
        );
        ctx.fillStyle = pal.inkMuted;
        ctx.font = `600 13px ${FONT}`;
        ctx.fillText(
          lang === 'fr' ? 'Bonbons & Bonbons L bonus à la capture' : 'Bonus Catch Candy & XL Candy',
          rightX + 74,
          my + 58,
        );

        const circleY = my + 126;
        const circleR = 38;
        megas.forEach((mg, mi) => {
          const cx = rightX + 62 + mi * 96;
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, circleY, circleR, 0, Math.PI * 2);
          ctx.fillStyle = isLight ? 'rgba(15,76,117,0.12)' : 'rgba(56,189,248,0.14)';
          ctx.fill();
          ctx.strokeStyle = pal.accent;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
          drawSpriteOrFallback(ctx, sprites.get(mg.key), cx - 34, circleY - 34, 68, isLight);
        });

        // Type pills for "ou autre"
        const orX = rightX + 62 + megas.length * 96 - 24;
        if (orX + 70 < rightX + colW) {
          ctx.fillStyle = pal.inkMuted;
          ctx.font = `700 13px ${FONT}`;
          ctx.fillText(lang === 'fr' ? 'ou type' : 'or type', orX, circleY - 12);
          drawTypePills(ctx, hero.types.slice(0, 2), orX, circleY - 2, lang, false);
        }
      }
    },
  };
}

/** Draws a dramatic Raid Day / Max Battle Day hero stage with dominant center boss, flanking bosses & schedule callouts. */
function buildRaidOrMaxHeroSection(
  event: RichGameEvent,
  stageHeroes: ResolvedHeroMon[],
  raidSchedulePills: { hoursLabel: string; mons: EventDetailMon[] }[],
  sprites: Map<string, HTMLImageElement>,
  rawAssets: Map<string, HTMLImageElement>,
  idx: DatasetIndex | undefined,
  tools: ToolsData | undefined,
  lang: Lang,
  t: EventExportLabels,
  pal: PosterPalette,
  W: number,
  PAD: number,
  CW: number,
  mctx: CanvasRenderingContext2D,
): { height: number; draw: (ctx: CanvasRenderingContext2D) => void } {
  const isLight = !!pal.light;
  const title = eventTitle(event.name, idx?.speciesByDex, lang, { eventId: event.eventID }).toUpperCase();
  const templateLabel = `${pal.badgeIcon}  ${(t.events_templates[event.template] ?? event.heading).toUpperCase()}`;

  const singleBoss = stageHeroes.length === 1 ? stageHeroes[0]! : null;
  const singleRaidInfo =
    singleBoss && event.template === 'raid_day' && tools && singleBoss.counterTarget
      ? raidBossSummary(tools, singleBoss.counterTarget, inferRaidTier(`${event.name} ${singleBoss.label}`), idx?.ds.pvp?.cpm)
      : null;

  mctx.font = `900 54px ${FONT}`;
  let titleFont = 54;
  let titleLines = wrapWords(mctx, title, CW - 24, 2);
  if (titleLines.length > 2 || ctxWidth(mctx, titleLines[0] ?? '') > CW - 24) {
    titleFont = 44;
    mctx.font = `900 ${titleFont}px ${FONT}`;
    titleLines = wrapWords(mctx, title, CW - 24, 2);
  }

  const stageH = stageHeroes.length > 0 ? 356 : 160;
  const titleBlockH = titleLines.length * (titleFont + 8);
  const hasSingleTypes = !!(singleBoss && singleBoss.types.length > 0);
  const hasSingleNewShiny = !!(singleBoss && singleBoss.mon.newShiny);
  const statsRowH = singleBoss
    ? (hasSingleTypes ? 34 : 0) + (hasSingleNewShiny ? 34 : 0) + (singleRaidInfo ? 40 : 0)
    : 0;
  const totalH = PAD + stageH + 18 + titleBlockH + statsRowH + 14;

  return {
    height: totalH,
    draw: (ctx) => {
      // Soft atmospheric faded hero art banner inside top stage (blended, never an abrupt HTML rectangle)
      const heroBanner = event.image ? rawAssets.get(event.image) : undefined;
      if (heroBanner) {
        ctx.save();
        roundRect(ctx, 0, 0, W, totalH + 16, 0);
        ctx.clip();
        ctx.globalAlpha = isLight ? 0.14 : 0.24;
        drawCoverImage(ctx, heroBanner, 0, 0, W, totalH + 16);
        const fade = ctx.createLinearGradient(0, 0, 0, totalH + 16);
        fade.addColorStop(0, isLight ? 'rgba(251,237,228,0.28)' : 'rgba(18,4,8,0.38)');
        fade.addColorStop(0.55, isLight ? 'rgba(251,237,228,0.58)' : 'rgba(18,4,8,0.58)');
        fade.addColorStop(1, pal.bgTop);
        ctx.globalAlpha = 1;
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, W, totalH + 16);
        ctx.restore();
      }

      // Top-left Date Tile + Template Pill
      drawDateTiles(ctx, event.start, event.end, lang, PAD + 114, PAD, {
        light: isLight,
        showLocalLabel: false,
        allDayLabel: t.weekly_all_day,
      });
      ctx.save();
      ctx.font = `900 14px ${FONT}`;
      const pillW = ctx.measureText(templateLabel).width + 26;
      roundRect(ctx, PAD + 132, PAD + 4, pillW, 30, 15);
      ctx.fillStyle = pal.pillBg;
      ctx.fill();
      ctx.fillStyle = pal.pillText;
      ctx.fillText(templateLabel, PAD + 145, PAD + 24);
      ctx.restore();

      // Top-right schedule callout pills when groups have distinct hours (e.g. Clone Raid Day 06h-14h / 14h-17h)
      if (raidSchedulePills.length > 0) {
        let py = PAD;
        for (const sp of raidSchedulePills.slice(0, 2)) {
          ctx.save();
          ctx.font = `800 15px ${FONT}`;
          const miniCount = Math.min(4, sp.mons.length);
          const spritesW = miniCount * 36 + 10;
          const textW = ctx.measureText(sp.hoursLabel).width;
          const boxW = Math.min(390, Math.max(190, spritesW + textW + 28));
          const bx = W - PAD - boxW;
          drawBentoPanel(ctx, bx, py, boxW, 50, pal, 16);
          sp.mons.slice(0, miniCount).forEach((m, mi) => {
            drawSpriteOrFallback(ctx, sprites.get(m.image), bx + 10 + mi * 34, py + 7, 36, isLight);
          });
          ctx.fillStyle = pal.ink;
          ctx.font = `800 14.5px ${FONT}`;
          ctx.fillText(fitText(ctx, sp.hoursLabel, boxW - spritesW - 18), bx + 12 + spritesW, py + 31);
          ctx.restore();
          py += 58;
        }
      }

      // Dramatic Boss Group Stage
      if (stageHeroes.length === 1) {
        const h = stageHeroes[0]!;
        const cx = W / 2;
        const podiumY = PAD + 292;
        drawStagePodium(ctx, cx, podiumY, 215, 36, pal.accent, isLight);
        const sz = 250;
        drawGroundShadow(ctx, cx, podiumY + 2, 92, 20, isLight);
        drawSpriteOrFallback(ctx, sprites.get(h.image), cx - sz / 2, podiumY - sz + 26, sz, isLight);
        if (h.mon.canBeShiny) drawShinyCluster(ctx, cx + 102, PAD + 112, 14, '#fbbf24', 'rgba(251,191,36,0.22)');
      } else if (stageHeroes.length > 1) {
        // Multi-boss heroic tableau: dominant boss (index 0) huge in center, flanking bosses fanned symmetrically!
        const shown = stageHeroes.slice(0, 5);
        const center = shown[0]!;
        const flankers = shown.slice(1);
        const stageCenterY = PAD + 266;

        // Draw flanking bosses slightly behind & symmetrically around center
        const offsets =
          flankers.length === 1 ? [-240]
          : flankers.length === 2 ? [-270, 270]
          : flankers.length === 3 ? [-320, 320, -175]
          : [-355, -185, 185, 355];
        flankers.forEach((h, fi) => {
          const dx = offsets[fi] ?? 0;
          const isOuter = Math.abs(dx) > 250;
          const sz = isOuter ? 148 : 162;
          const cx = W / 2 + dx;
          const cy = stageCenterY + (isOuter ? 24 : 34);
          drawGroundShadow(ctx, cx, cy + 8, sz * 0.36, 14, isLight);
          drawSpriteOrFallback(ctx, sprites.get(h.image), cx - sz / 2, cy - sz + 14, sz, isLight);
          if (h.mon.canBeShiny) drawShinyCluster(ctx, cx + sz * 0.36, cy - sz + 28, 9, '#fbbf24');
        });

        // Radiant glow behind the dominant boss
        ctx.save();
        const halo = ctx.createRadialGradient(W / 2, stageCenterY - 96, 16, W / 2, stageCenterY - 96, 195);
        halo.addColorStop(0, pal.accentSoft);
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(W / 2, stageCenterY - 96, 195, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Dominant boss front-and-center
        const mainSz = 236;
        drawGroundShadow(ctx, W / 2, stageCenterY + 26, 94, 20, isLight);
        drawSpriteOrFallback(ctx, sprites.get(center.image), W / 2 - mainSz / 2, stageCenterY - mainSz + 32, mainSz, isLight);
        if (center.mon.canBeShiny) drawShinyCluster(ctx, W / 2 + 94, stageCenterY - mainSz + 54, 13, '#fbbf24', 'rgba(251,191,36,0.22)');
      }

      // Massive centered poster display title
      const titleY = PAD + stageH + 18 + titleFont * 0.85;
      drawDisplayTitle(ctx, titleLines, W / 2, titleY, titleFont + 8, titleFont, pal, 'center');

      // Single-boss Type Pills, New Shiny badge (cleanly beneath types), & 100% IV CP / Players Callout
      if (singleBoss) {
        let sy = PAD + stageH + 18 + titleBlockH + 8;
        if (singleBoss.types.length) {
          drawTypePills(ctx, singleBoss.types, W / 2, sy, lang, true);
          sy += 34;
        }
        if (singleBoss.mon.newShiny) {
          const ns = `✨ ${t.events_new_shiny.toUpperCase()}`;
          ctx.save();
          ctx.font = `900 13px ${FONT}`;
          const nw = ctx.measureText(ns).width + 26;
          roundRect(ctx, W / 2 - nw / 2, sy, nw, 26, 13);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.textAlign = 'center';
          ctx.fillText(ns, W / 2, sy + 18);
          ctx.restore();
          sy += 34;
        }
        if (singleRaidInfo) {
          const playersTxt = singleRaidInfo.recommendedPlayers === 1
            ? t.raid_players_solo
            : t.raid_players_range(singleRaidInfo.minPlayers, singleRaidInfo.recommendedPlayers);
          const statText = `💯 ${singleRaidInfo.cpMin20}–${singleRaidInfo.cp20} ${lang === 'fr' ? 'PC' : 'CP'}   ·   🌤️ ${singleRaidInfo.cpMin25}–${singleRaidInfo.cp25}   ·   👥 ${playersTxt}`;
          ctx.save();
          ctx.font = `800 15px ${FONT}`;
          const sw = Math.min(CW - 40, ctx.measureText(statText).width + 36);
          roundRect(ctx, W / 2 - sw / 2, sy, sw, 32, 16);
          ctx.fillStyle = isLight ? pal.emblemBg : 'rgba(0,0,0,0.45)';
          ctx.fill();
          ctx.strokeStyle = pal.cardBorder;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#fef3c7';
          ctx.textAlign = 'center';
          ctx.fillText(fitText(ctx, statText, sw - 24), W / 2, sy + 21);
          ctx.restore();
        }
      }
    },
  };
}

/** Draws an editorial poster header for Long Events & Community Days (inspired by Paradis Tropical). */
function buildEditorialHeaderSection(
  event: RichGameEvent,
  resolvedHero: ResolvedHeroMon[],
  sprites: Map<string, HTMLImageElement>,
  rawAssets: Map<string, HTMLImageElement>,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
  pal: PosterPalette,
  W: number,
  PAD: number,
  CW: number,
  mctx: CanvasRenderingContext2D,
  moveNames: Record<string, LocalizedText> | undefined,
): { height: number; draw: (ctx: CanvasRenderingContext2D) => void } {
  const isLight = !!pal.light;
  const title = eventTitle(event.name, idx?.speciesByDex, lang, { eventId: event.eventID }).toUpperCase();
  const summary = event.summary ? eventTextFr(event.summary, idx?.speciesByDex, lang, moveNames, { eventId: event.eventID }) : '';
  const templateLabel = `${pal.badgeIcon}  ${(t.events_templates[event.template] ?? event.heading).toUpperCase()}`;

  const hasDateTiles = !!event.start;
  const multiDay = !!(event.start && event.end && new Date(event.start).toDateString() !== new Date(event.end).toDateString());
  const dateBlockW = hasDateTiles ? (multiDay ? 206 : 124) : 0;
  const textW = CW - dateBlockW - 24;

  let titleFont = 48;
  mctx.font = `900 ${titleFont}px ${FONT}`;
  let titleLines = wrapWords(mctx, title, textW, 2);
  if (titleLines.length > 2) {
    titleFont = 40;
    mctx.font = `900 ${titleFont}px ${FONT}`;
    titleLines = wrapWords(mctx, title, textW, 3);
  }
  mctx.font = `500 18px ${FONT}`;
  const summaryLines = summary ? wrapWords(mctx, summary, textW, 2) : [];

  const topHeaderH = Math.max(134, 48 + titleLines.length * (titleFont + 6) + (summaryLines.length ? 8 + summaryLines.length * 24 : 0));

  // Optional featured debut/shiny spotlight bar directly beneath editorial title (like Concombaffe in Paradis Tropical)
  const showFeatureBanner = resolvedHero.length > 0 && (event.template === 'community_day' || resolvedHero.some((h) => h.mon.debut || h.mon.newShiny));
  const featureH = showFeatureBanner ? 174 : 0;

  const totalH = PAD + topHeaderH + (featureH ? 16 + featureH : 0);

  return {
    height: totalH,
    draw: (ctx) => {
      // Subtle atmospheric header banner wash strictly clipped to the header area so it never bleeds into bonuses
      const heroBanner = event.image ? rawAssets.get(event.image) : undefined;
      if (heroBanner) {
        const bannerH = PAD + topHeaderH + 24;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, bannerH);
        ctx.clip();
        ctx.globalAlpha = isLight ? 0.12 : 0.24;
        drawCoverImage(ctx, heroBanner, 0, 0, W, bannerH);
        const fade = ctx.createLinearGradient(0, 0, 0, bannerH);
        fade.addColorStop(0, 'rgba(0,0,0,0)');
        fade.addColorStop(0.55, isLight ? 'rgba(248,235,208,0.45)' : 'rgba(9,24,54,0.42)');
        fade.addColorStop(1, pal.bgTop);
        ctx.globalAlpha = 1;
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, W, bannerH);
        ctx.restore();
      }

      // Template pill
      ctx.save();
      ctx.font = `900 14px ${FONT}`;
      const pillW = ctx.measureText(templateLabel).width + 26;
      roundRect(ctx, PAD, PAD + 4, pillW, 30, 15);
      ctx.fillStyle = pal.pillBg;
      ctx.fill();
      ctx.fillStyle = pal.pillText;
      ctx.fillText(templateLabel, PAD + 13, PAD + 24);
      ctx.restore();

      // Big expressive display title
      drawDisplayTitle(ctx, titleLines, PAD, PAD + 46 + titleFont * 0.85, titleFont + 6, titleFont, pal, 'left');

      // Concise subtitle
      if (summaryLines.length) {
        ctx.fillStyle = pal.inkMuted;
        ctx.font = `600 18px ${FONT}`;
        const sy = PAD + 46 + titleLines.length * (titleFont + 6) + 12;
        summaryLines.forEach((line, li) => ctx.fillText(line, PAD, sy + li * 24));
      }

      // Calendar date tiles top-right
      drawDateTiles(ctx, event.start, event.end, lang, W - PAD, PAD, {
        light: isLight,
        showLocalLabel: true,
        allDayLabel: t.weekly_all_day,
      });

      // Debut / Featured Showcase Bento Banner
      if (showFeatureBanner) {
        const fy = PAD + topHeaderH + 16;
        drawBentoPanel(ctx, PAD, fy, CW, featureH, pal, 24);
        const shown = resolvedHero.slice(0, 3);
        const slotW = (CW - 32) / shown.length;
        shown.forEach((h, hi) => {
          const sx = PAD + 16 + hi * slotW;
          const hasShinyPair = !!(h.mon.newShiny && sprites.get(`shiny:${h.image}`));
          const badge = h.mon.debut
            ? t.events_debut.toUpperCase()
            : h.mon.newShiny
              ? `✨ ${t.events_new_shiny.toUpperCase()}`
              : t.events_highlights.toUpperCase();

          ctx.fillStyle = pal.accent;
          ctx.font = `900 13px ${FONT}`;
          ctx.fillText(badge, sx + 12, fy + 32);

          ctx.fillStyle = pal.ink;
          ctx.font = `900 24px ${FONT}`;
          ctx.fillText(fitText(ctx, h.label, slotW - (hasShinyPair ? 215 : 140)), sx + 12, fy + 64);

          if (h.types.length) {
            drawTypePills(ctx, h.types, sx + 12, fy + 78, lang, false);
          }

          if (hasShinyPair) {
            // Normal + Shiny side-by-side just like Concombaffe in Paradis Tropical!
            const mainX = sx + slotW - 196;
            drawGroundShadow(ctx, mainX + 54, fy + 144, 42, 10, isLight);
            drawSpriteOrFallback(ctx, sprites.get(h.image), mainX, fy + 24, 114, isLight);

            const shinyX = sx + slotW - 92;
            drawGroundShadow(ctx, shinyX + 40, fy + 146, 30, 8, isLight);
            drawSpriteOrFallback(ctx, sprites.get(`shiny:${h.image}`), shinyX, fy + 52, 84, isLight);
            drawShinyCluster(ctx, shinyX + 68, fy + 60, 9, '#fbbf24');
          } else {
            const sprX = sx + slotW - 134;
            drawGroundShadow(ctx, sprX + 60, fy + 148, 46, 11, isLight);
            drawSpriteOrFallback(ctx, sprites.get(h.image), sprX, fy + 20, 126, isLight);
            if (h.mon.canBeShiny) drawShinyCluster(ctx, sprX + 108, fy + 36, 10, '#fbbf24');
          }
        });
      }
    },
  };
}

/** Renders a full Event Infographic poster onto an HTMLCanvasElement (caller must clear canvas dimensions when done). */
async function buildEventInfographicCanvas(
  event: RichGameEvent,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
  tools?: ToolsData,
  posterTheme: PosterTheme = 'dark',
): Promise<HTMLCanvasElement> {
  const W = 1080;
  const PAD = 42;
  const CW = W - 2 * PAD;
  const pal = paletteFor(event.template, posterTheme);
  const isLight = !!pal.light;
  const moveNames = tools?.moveNames;

  const resolvedHero = event.featured.map((m) => resolveHeroMon(event, m, idx, tools, lang));

  // For Raid Day / Max Battle Day when Leek Duck left `featured` empty (e.g. Clone Raid Day),
  // promote raid bosses to the stage sorted by highest tier (5★/Mega dominant center, 3★ & 1★ flanking).
  const isRaidOrMax = event.template === 'raid_day' || event.template === 'max';
  const stageHeroes: ResolvedHeroMon[] = (() => {
    if (resolvedHero.length > 0) return resolvedHero;
    if (!isRaidOrMax || !event.raidGroups.length) return [];
    const ranked: { rank: number; mon: EventDetailMon }[] = [];
    for (const g of event.raidGroups) {
      const stars = parseRaidStars(g.label) ?? 3;
      for (const m of g.mons) ranked.push({ rank: stars, mon: m });
    }
    ranked.sort((a, b) => b.rank - a.rank);
    return ranked.slice(0, 5).map((r) => resolveHeroMon(event, r.mon, idx, tools, lang));
  })();

  const isSpotlightPoster = event.template === 'spotlight' && resolvedHero.length === 1;
  const spotlightHero = isSpotlightPoster ? resolvedHero[0]! : null;
  const spotlightPvp = spotlightHero ? resolveSpotlightPvp(spotlightHero, idx, lang) : null;
  const spotlightMegas = spotlightHero ? findRecommendedMegas(spotlightHero.types, idx, lang) : [];

  // Collect all Pokémon sprites (including shiny variants for Spotlight & Debut heroes + Megas & PvP evo)
  const spriteRequests: SpriteRequest[] = [
    ...resolvedHero.map((h) => ({ image: h.image, name: h.label })),
    ...resolvedHero.map((h) => ({ image: h.image, name: h.label, key: `shiny:${h.image}`, shiny: true })),
    ...stageHeroes.map((h) => ({ image: h.image, name: h.label })),
    ...spotlightMegas.map((mg) => ({ image: mg.image, name: mg.name, key: mg.key })),
    ...(spotlightPvp?.targetImage ? [{ image: spotlightPvp.targetImage, name: spotlightPvp.targetName, key: spotlightPvp.targetKey }] : []),
    ...event.highlights.flatMap((h) => h.mons ?? []),
    ...event.spawnGroups.flatMap((g) => g.mons),
    ...(event.incenseGroups ?? []).flatMap((g) => g.mons),
    ...event.raidGroups.flatMap((g) => g.mons),
    ...event.eggGroups.flatMap((g) => g.mons),
    ...event.research,
    ...event.rocket,
    ...event.moves.flatMap((m) => m.mons),
  ];

  // Always load all event & ticket bonus icons + hero image + highlight pictures + official local Pokémon GO icons
  const EMBLEM_ICON_URLS: Partial<Record<EmblemKind, string>> = {
    raid: '/icons/raid-boss.png',
    wild: '/icons/wild-grass.png',
    incense: '/icons/incense-icon.png',
    mega: '/icons/mega-icon.png',
    egg: '/icons/egg-icon.png',
    rocket: '/icons/team-rocket.png',
  };
  const rawAssetUrls: (string | null | undefined)[] = [
    ...Object.values(EMBLEM_ICON_URLS),
    event.image,
    ...event.bonuses.flatMap((b) => [resolveBonusIcon(b.image, b.text), fallbackBonusIcon(b.text)]),
    ...(event.ticket?.bonuses ?? []).flatMap((b) => [resolveBonusIcon(b.image, b.text), fallbackBonusIcon(b.text)]),
    ...(event.goPass?.freeRewards ?? []).map((r) => fallbackBonusIcon(r)),
    ...(event.goPass?.deluxeRewards ?? []).map((r) => fallbackBonusIcon(r)),
    ...event.highlights.flatMap((h) => (h.pictures ?? []).map((pic) => pic.image)),
  ];

  const [{ byKey: sprites, cleanup: cleanupSprites }, { byUrl: rawAssets, cleanup: cleanupAssets }] = await Promise.all([
    loadSprites(spriteRequests, idx),
    loadRawAssets(rawAssetUrls),
  ]);
  const emblemIcon = (kind: EmblemKind) => {
    const url = EMBLEM_ICON_URLS[kind];
    return url ? rawAssets.get(url) : undefined;
  };
  const bonusIconImg = (image: string | null | undefined, text: string) => {
    const src = resolveBonusIcon(image, text);
    const fb = fallbackBonusIcon(text);
    return (src ? rawAssets.get(src) : undefined) ?? (fb ? rawAssets.get(fb) : undefined);
  };
  const cleanup = () => {
    cleanupSprites();
    cleanupAssets();
  };

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = 10;
  const mctx = measureCanvas.getContext('2d')!;

  const freeBonuses = event.bonuses.filter((b) => !b.paid);
  const deluxeBonuses = event.bonuses.filter((b) => b.paid);

  // Group distinct raid group hours for top-right Raid Day schedule pills
  const raidSchedulePills = (() => {
    if (!isRaidOrMax) return [];
    const byWindow = new Map<string, { hours: EventHours; mons: EventDetailMon[] }>();
    for (const g of event.raidGroups) {
      if (!g.hours || !g.mons.length) continue;
      const key = `${g.hours.from}-${g.hours.to}-${g.hours.except?.from ?? ''}-${g.hours.except?.to ?? ''}`;
      const existing = byWindow.get(key);
      if (existing) existing.mons.push(...g.mons);
      else byWindow.set(key, { hours: g.hours, mons: [...g.mons] });
    }
    return [...byWindow.values()].map((entry) => ({
      hoursLabel: formatHours(entry.hours, lang),
      mons: entry.mons,
    }));
  })();

  // Build bespoke Hero Section based on template
  const heroSection = isSpotlightPoster && spotlightHero
    ? buildSpotlightHeroSection(
        event,
        spotlightHero,
        spotlightPvp,
        spotlightMegas,
        freeBonuses,
        sprites,
        rawAssets,
        idx,
        lang,
        t,
        pal,
        W,
        PAD,
        CW,
        mctx,
      )
    : isRaidOrMax
      ? buildRaidOrMaxHeroSection(
          event,
          stageHeroes,
          raidSchedulePills,
          sprites,
          rawAssets,
          idx,
          tools,
          lang,
          t,
          pal,
          W,
          PAD,
          CW,
          mctx,
        )
      : buildEditorialHeaderSection(
          event,
          resolvedHero,
          sprites,
          rawAssets,
          idx,
          lang,
          t,
          pal,
          W,
          PAD,
          CW,
          mctx,
          moveNames,
        );

  // Body Sections
  interface SectionPlan {
    height: number;
    draw: (ctx: CanvasRenderingContext2D, topY: number) => void;
  }
  const sections: SectionPlan[] = [];

  const drawSectionHeading = (ctx: CanvasRenderingContext2D, label: string, x: number, y: number) => {
    ctx.save();
    ctx.fillStyle = pal.accent;
    ctx.font = `900 15px ${FONT}`;
    ctx.fillText(label.toUpperCase(), x + 4, y + 15);
    ctx.restore();
  };

  // 1. Free Bonuses builder (pushed after Pokémon groups so players see what to catch first)
  const remainingFreeBonuses = isSpotlightPoster ? freeBonuses.slice(1) : freeBonuses;

  // On Raid Days with both Free Bonuses and Exclusive Moves, pair them cleanly as a compact bento strip!
  let renderedMovesInBonusRow = false;
  const addFreeBonusesSection = () => {
    if (remainingFreeBonuses.length === 0) return;
    const grouped = new Map<string, EventBonusItem[]>();
    for (const b of remainingFreeBonuses) {
      const k = b.group ?? '';
      (grouped.get(k) ?? grouped.set(k, []).get(k)!).push(b);
    }

    // Compact horizontal bento cards: 3 per row when 3 items, otherwise 2 per row
    const canCombineMoves = isRaidOrMax && grouped.size === 1 && event.moves.length > 0 && remainingFreeBonuses.length + event.moves.length <= 4;
    if (canCombineMoves) {
      renderedMovesInBonusRow = true;
      const bonusCards = remainingFreeBonuses.map((b) => ({
        kind: 'bonus' as const,
        text: bonusFr(b.text, idx?.speciesByDex, lang, { eventId: event.eventID }),
        rawText: b.text,
        image: b.image,
      }));
      const allEventMons = [
        ...stageHeroes.map((h) => ({ name: h.mon.name, label: h.label, image: h.image })),
        ...event.raidGroups.flatMap((g) => g.mons.map((m) => ({ name: m.name, label: liveName(m.name, m.image, idx, lang), image: m.image }))),
        ...event.spawnGroups.flatMap((g) => g.mons.map((m) => ({ name: m.name, label: liveName(m.name, m.image, idx, lang), image: m.image }))),
      ];
      const findMoveSprite = (mv: RichGameEvent['moves'][number]): string | undefined => {
        if (mv.mons[0]?.image) return mv.mons[0].image;
        const needle = mv.pokemon.trim().toLowerCase();
        const needleFr = monsFr(mv.pokemon, idx?.speciesByDex).toLowerCase();
        return allEventMons.find((m) => m.name.toLowerCase() === needle || m.label.toLowerCase() === needleFr)?.image;
      };
      const moveCards = event.moves.map((mv) => {
        const spriteKey = findMoveSprite(mv);
        return {
          kind: 'move' as const,
          spriteKey,
          pokemonName: mv.mons[0] ? liveName(mv.pokemon, mv.mons[0].image, idx, lang) : monsFr(mv.pokemon, idx?.speciesByDex),
          moveName: moveNameLocalized(mv.move, moveNames, lang),
        };
      });
      const combined = [...bonusCards, ...moveCards];
      const cols = combined.length;
      const gap = 14;
      const cardW = (CW - gap * (cols - 1)) / cols;
      mctx.font = `700 17px ${FONT}`;
      const wrapped = combined.map((c) =>
        c.kind === 'bonus'
          ? wrapWords(mctx, c.text, cardW - 28, 3)
          : wrapWords(mctx, c.pokemonName, cardW - 28, 2),
      );
      const maxLines = Math.max(2, ...wrapped.map((l) => l.length));
      const cardH = Math.max(132, 76 + maxLines * 22);
      sections.push({
        height: cardH,
        draw: (ctx, topY) => {
          combined.forEach((item, ci) => {
            const x = PAD + ci * (cardW + gap);
            drawBentoPanel(ctx, x, topY, cardW, cardH, pal, 22);
            if (item.kind === 'bonus') {
              const icon = bonusIconImg(item.image, item.rawText);
              if (icon) {
                const sz = 44;
                const sc = Math.min(sz / icon.naturalWidth, sz / icon.naturalHeight);
                ctx.drawImage(icon, x + (cardW - icon.naturalWidth * sc) / 2, topY + 14 + (sz - icon.naturalHeight * sc) / 2, icon.naturalWidth * sc, icon.naturalHeight * sc);
              } else {
                drawSectionEmblem(ctx, 'bonus', x + cardW / 2 - 22, topY + 14, 44, pal.emblemBg, pal.emblemFg);
              }
              ctx.fillStyle = pal.ink;
              ctx.font = `700 16.5px ${FONT}`;
              ctx.textAlign = 'center';
              wrapped[ci]!.forEach((line, li) => ctx.fillText(line, x + cardW / 2, topY + 80 + li * 21));
              ctx.textAlign = 'left';
            } else {
              if (item.spriteKey && sprites.get(item.spriteKey)) {
                drawSpriteOrFallback(ctx, sprites.get(item.spriteKey), x + cardW / 2 - 28, topY + 8, 56, isLight);
              } else {
                drawSectionEmblem(ctx, 'move', x + cardW / 2 - 22, topY + 14, 44, pal.emblemBg, pal.emblemFg);
              }
              ctx.textAlign = 'center';
              ctx.fillStyle = pal.ink;
              ctx.font = `800 16px ${FONT}`;
              ctx.fillText(fitText(ctx, item.pokemonName, cardW - 22), x + cardW / 2, topY + 82);
              // Colored move pill
              ctx.font = `800 14px ${FONT}`;
              const mw = Math.min(cardW - 24, ctx.measureText(item.moveName).width + 22);
              roundRect(ctx, x + (cardW - mw) / 2, topY + 92, mw, 26, 13);
              ctx.fillStyle = pal.emblemBg;
              ctx.fill();
              ctx.fillStyle = pal.emblemFg;
              ctx.fillText(fitText(ctx, item.moveName, mw - 14), x + cardW / 2, topY + 110);
              ctx.textAlign = 'left';
            }
          });
        },
      });
    } else {
      const colGap = 14;
      const colW = (CW - colGap) / 2;
      type BonusCell = { lines: string[]; image?: string | null; rawText: string };
      const prepared = [...grouped.entries()].map(([group, items]) => {
        const gLabel = group ? eventLabelFr(group, lang, idx?.speciesByDex, moveNames, { eventId: event.eventID }) : '';
        const rows: { left: BonusCell; right?: BonusCell; h: number }[] = [];
        mctx.font = `700 18px ${FONT}`;
        for (let i = 0; i < items.length; i += 2) {
          const leftItem = items[i]!;
          const rightItem = items[i + 1];
          const lWidth = rightItem ? colW - 82 : CW - 82;
          const lLines = wrapWords(mctx, bonusFr(leftItem.text, idx?.speciesByDex, lang, { eventId: event.eventID }), lWidth, 3);
          const rLines = rightItem ? wrapWords(mctx, bonusFr(rightItem.text, idx?.speciesByDex, lang, { eventId: event.eventID }), colW - 82, 3) : undefined;
          const maxL = Math.max(lLines.length, rLines?.length ?? 0);
          rows.push({
            left: { lines: lLines, image: leftItem.image, rawText: leftItem.text },
            ...(rLines && rightItem ? { right: { lines: rLines, image: rightItem.image, rawText: rightItem.text } } : {}),
            h: Math.max(66, 26 + maxL * 23),
          });
        }
        const gH = (gLabel ? 34 : 0) + rows.reduce((s, r) => s + r.h + 10, 0);
        return { gLabel, rows, gH };
      });
      const heading = event.ticket ? t.events_bonuses_free : t.events_bonuses;
      const totalH = 26 + prepared.reduce((s, g) => s + g.gH + 6, 0);
      sections.push({
        height: totalH,
        draw: (ctx, topY) => {
          drawSectionHeading(ctx, heading, PAD, topY);
          let y = topY + 26;
          for (const g of prepared) {
            if (g.gLabel) {
              ctx.font = `800 13.5px ${FONT}`;
              const pw = Math.min(CW, ctx.measureText(g.gLabel).width + 24);
              roundRect(ctx, PAD, y, pw, 25, 12.5);
              ctx.fillStyle = pal.pillBg;
              ctx.fill();
              ctx.fillStyle = pal.pillText;
              ctx.fillText(g.gLabel, PAD + 12, y + 17);
              y += 33;
            }
            for (const row of g.rows) {
              const drawBonusCell = (x: number, w: number, cell: BonusCell) => {
                drawBentoPanel(ctx, x, y, w, row.h, pal, 18);
                const icon = bonusIconImg(cell.image, cell.rawText);
                if (icon) {
                  const iconSize = 38;
                  const scale = Math.min(iconSize / icon.naturalWidth, iconSize / icon.naturalHeight);
                  const dw = icon.naturalWidth * scale;
                  const dh = icon.naturalHeight * scale;
                  ctx.drawImage(icon, x + 16 + (iconSize - dw) / 2, y + (row.h - dh) / 2, dw, dh);
                } else {
                  drawSectionEmblem(ctx, 'bonus', x + 14, y + (row.h - 38) / 2, 38, pal.emblemBg, pal.emblemFg);
                }
                ctx.fillStyle = pal.ink;
                ctx.font = `700 18px ${FONT}`;
                const startTextY = y + (row.h - (cell.lines.length - 1) * 23) / 2 + 6;
                cell.lines.forEach((line, li) => ctx.fillText(line, x + 66, startTextY + li * 23));
              };
              if (row.right) {
                drawBonusCell(PAD, colW, row.left);
                drawBonusCell(PAD + colW + colGap, colW, row.right);
              } else {
                drawBonusCell(PAD, CW, row.left);
              }
              y += row.h + 10;
            }
            y += 4;
          }
        },
      });
    }
  };

  // 2. Smart Bento Packing for ALL Pokémon Groups (Spawns / Raids / Eggs / Research / Rocket) — shown first!
  const addPackedMonGroups = (
    heading: string,
    emblem: EmblemKind,
    groups: EventMonGroup[],
    note?: string | null,
  ) => {
    const nonEmpty = groups.filter((g) => g.mons.length > 0);
    if (!nonEmpty.length && !note) return;

    const noteText = note ? eventTextFr(note, idx?.speciesByDex, lang, moveNames, { eventId: event.eventID }) : '';
    mctx.font = `600 16px ${FONT}`;
    const noteLines = noteText ? wrapWords(mctx, noteText, CW - 16, 3) : [];
    const noteH = noteLines.length ? 10 + noteLines.length * 21 : 0;

    const cards: BentoMonGroupCard[] = nonEmpty.map((g) => {
      const showLabel = g.label && g.label !== 'Spawns' && g.label !== 'Incense' && g.label !== heading;
      const isMegaGroup = emblem === 'raid' && /\b(?:mega|méga|primal|primo)\b/i.test(g.label);
      const rawLabel = showLabel ? eventLabelFr(g.label, lang, idx?.speciesByDex, moveNames, { eventId: event.eventID }) : '';
      // Shorten verbose date-time ranges inside narrow bento card headers ("4 décembre à 10h00 – 7 décembre à 20h00 heure locale" -> "4 déc. 10h – 7 déc. 20h")
      const compactLabel = rawLabel
        .replace(/\s+heure locale$/i, '')
        .replace(/\b(janvier|février|mars|avril|juin|juillet|août|septembre|octobre|novembre|décembre)\b/gi, (m) =>
          m.length > 4 ? `${m.slice(0, 3)}.` : m,
        )
        .replace(/\s+à\s+(\d{1,2})h00\b/g, ' $1h')
        .replace(/\s+à\s+(\d{1,2}h\d{2})\b/g, ' $1');
      const paidTag = g.paid ? `🎟️ ${t.events_ticket_only.toUpperCase()}` : '';
      const hoursText = g.hours ? formatHours(g.hours, lang) : '';
      const combinedPill = [paidTag, hoursText].filter(Boolean).join(' · ') || undefined;
      return {
        emblem: isMegaGroup ? 'mega' : emblem,
        stars: emblem === 'raid' && !isMegaGroup ? parseRaidStars(g.label) : undefined,
        label: compactLabel,
        hoursLabel: combinedPill,
        paid: g.paid,
        mons: g.mons,
      };
    });

    const packedRows = packBentoRows(cards);
    const rowGap = 14;

    const preparedRows = packedRows.map((row) => {
      const isPairedMedium = row.length === 2 && row.every((c) => c.mons.length >= 5 && c.mons.length <= 12);
      const totalWeight = row.reduce((sum, c) => sum + Math.min(6, c.mons.length) + 1.15, 0);
      const colGap = 14;
      const availW = CW - colGap * (row.length - 1);
      const specs = row.map((c) => {
        const w = row.length === 1 ? CW : isPairedMedium ? Math.floor(availW / 2) : Math.floor((availW * (Math.min(6, c.mons.length) + 1.15)) / totalWeight);
        // Paired GO Tour habitat / Egg cards put a crisp 24px icon inside the header so the sprites get full 3–4 col width!
        const compactGrid = isPairedMedium;
        const monRowH = compactGrid ? 142 : 158;
        const emblemZone = compactGrid ? 0 : 80;
        const innerW = w - emblemZone - (compactGrid ? 28 : 20);
        const maxCols = compactGrid ? Math.min(4, Math.floor(innerW / 108)) : Math.floor(innerW / 122);
        const cols = compactGrid && c.mons.length === 9 ? 3 : Math.max(1, Math.min(c.mons.length, maxCols));
        const monRows = Math.ceil(c.mons.length / cols);
        const hasHeader = !!(c.label || c.hoursLabel || compactGrid);
        // Check whether title + hours pill fit comfortably on 1 full-width header line, or should stack cleanly on 2 lines (never truncated!)
        let stackedHeader = false;
        const headerAvailW = w - (compactGrid ? 62 : 32);
        if (c.label && c.hoursLabel) {
          mctx.font = `800 14.5px ${FONT}`;
          const lw = mctx.measureText(c.label).width;
          mctx.font = `800 12px ${FONT}`;
          const hw = mctx.measureText(c.hoursLabel).width + 20;
          stackedHeader = lw + hw + 14 > headerAvailW;
        }
        const headerH = !hasHeader ? 14 : stackedHeader ? 64 : 42;
        const h = Math.max(166, headerH + monRows * monRowH + 10);
        return { card: c, w, cols, monRows, monRowH, compactGrid, hasHeader, stackedHeader, headerH, h };
      });
      // Adjust last card width to eliminate any rounding drift
      if (specs.length > 1) {
        const used = specs.reduce((s, sp) => s + sp.w, 0) + colGap * (specs.length - 1);
        specs[specs.length - 1]!.w += CW - used;
      }
      const rowH = Math.max(...specs.map((sp) => sp.h));
      return { specs, rowH };
    });

    const totalH = 26 + noteH + preparedRows.reduce((s, r) => s + r.rowH + rowGap, 0) - (preparedRows.length ? rowGap : 0);

    sections.push({
      height: totalH,
      draw: (ctx, topY) => {
        drawSectionHeading(ctx, heading, PAD, topY);
        let y = topY + 26;
        if (noteLines.length) {
          ctx.fillStyle = pal.inkMuted;
          ctx.font = `600 16px ${FONT}`;
          noteLines.forEach((line, li) => ctx.fillText(line, PAD + 4, y + 14 + li * 21));
          y += noteH;
        }
        for (const row of preparedRows) {
          let x = PAD;
          for (const sp of row.specs) {
            drawBentoPanel(
              ctx,
              x,
              y,
              sp.w,
              row.rowH,
              pal,
              22,
              sp.card.paid ? 'rgba(232,121,249,0.52)' : undefined,
              sp.card.paid ? 'rgba(192,38,211,0.12)' : undefined,
            );

            const contentX = sp.compactGrid ? x + 14 : x + 86;
            const contentW = sp.compactGrid ? sp.w - 28 : sp.w - 98;
            const headerStartX = sp.compactGrid ? x + 48 : x + 16;
            const headerFullW = sp.w - (sp.compactGrid ? 64 : 32);

            if (sp.compactGrid) {
              drawSectionEmblem(
                ctx,
                sp.card.emblem,
                x + 14,
                y + 10,
                26,
                pal.emblemBg,
                pal.emblemFg,
                sp.card.stars,
                emblemIcon(sp.card.emblem),
              );
            }

            if (sp.hasHeader) {
              if (sp.stackedHeader) {
                // Narrow card: full-width label on line 1, full-width hours pill on line 2 — zero truncation!
                ctx.fillStyle = pal.ink;
                ctx.font = `800 14.5px ${FONT}`;
                ctx.fillText(fitText(ctx, sp.card.label, headerFullW), headerStartX, y + 26);

                ctx.save();
                ctx.font = `800 11.5px ${FONT}`;
                const hw = Math.min(sp.w - 32, ctx.measureText(sp.card.hoursLabel!).width + 18);
                roundRect(ctx, x + 16, y + 36, hw, 22, 11);
                ctx.fillStyle = sp.card.paid ? 'rgba(232,121,249,0.28)' : pal.pillBg;
                ctx.fill();
                ctx.fillStyle = sp.card.paid ? '#fae8ff' : pal.pillText;
                ctx.textAlign = 'center';
                ctx.fillText(fitText(ctx, sp.card.hoursLabel!, hw - 10), x + 16 + hw / 2, y + 51);
                ctx.restore();
              } else {
                let hoursW = 0;
                if (sp.card.hoursLabel) {
                  ctx.save();
                  ctx.font = `800 12px ${FONT}`;
                  hoursW = Math.min(headerFullW * 0.65, ctx.measureText(sp.card.hoursLabel).width + 20);
                  const hx = x + sp.w - 16 - hoursW;
                  roundRect(ctx, hx, y + 12, hoursW, 22, 11);
                  ctx.fillStyle = sp.card.paid ? 'rgba(232,121,249,0.28)' : pal.pillBg;
                  ctx.fill();
                  ctx.fillStyle = sp.card.paid ? '#fae8ff' : pal.pillText;
                  ctx.textAlign = 'center';
                  ctx.fillText(fitText(ctx, sp.card.hoursLabel, hoursW - 10), hx + hoursW / 2, y + 27);
                  ctx.restore();
                }
                if (sp.card.label) {
                  ctx.fillStyle = pal.ink;
                  ctx.font = `800 14.5px ${FONT}`;
                  ctx.fillText(fitText(ctx, sp.card.label, headerFullW - (hoursW ? hoursW + 10 : 0)), headerStartX, y + 28);
                }
              }
            }

            // Left crisp vector/official emblem badge centered vertically in the body area below the header
            const bodyTopY = y + (sp.hasHeader ? sp.headerH : 0);
            const bodyH = row.rowH - (sp.hasHeader ? sp.headerH : 0);
            if (!sp.compactGrid) {
              const emblemSz = 58;
              const emblemY = bodyTopY + (bodyH - emblemSz) / 2;
              drawSectionEmblem(
                ctx,
                sp.card.emblem,
                x + 15,
                emblemY,
                emblemSz,
                pal.emblemBg,
                pal.emblemFg,
                sp.card.stars,
                emblemIcon(sp.card.emblem),
              );
            }

            const monStartY = sp.hasHeader
              ? y + sp.headerH + Math.max(0, (bodyH - sp.monRows * sp.monRowH) / 2)
              : y + Math.max(10, (row.rowH - sp.monRows * sp.monRowH) / 2);

            const slotW = contentW / sp.cols;
            const spriteSz = sp.compactGrid
              ? Math.min(92, Math.max(76, Math.floor(slotW - 14)))
              : Math.min(108, Math.max(82, Math.floor(slotW - 14)));
            sp.card.mons.forEach((m, mi) => {
              const col = mi % sp.cols;
              const r = Math.floor(mi / sp.cols);
              const cx = contentX + col * slotW + slotW / 2;
              const my = monStartY + r * sp.monRowH;
              drawFloatingMon(ctx, m, sprites, idx, lang, t, cx, my, slotW, spriteSz, pal);
            });

            x += sp.w + 14;
          }
          y += row.rowH + rowGap;
        }
      },
    });
  };

  if (event.spawnGroups.length > 0) addPackedMonGroups(t.events_spawns, 'wild', event.spawnGroups);
  if (event.incenseGroups?.length) addPackedMonGroups(t.events_incense, 'incense', event.incenseGroups);
  if (event.raidGroups.length > 0) addPackedMonGroups(t.events_raids, 'raid', event.raidGroups);
  if (event.eggGroups.length > 0) addPackedMonGroups(t.events_eggs, 'egg', event.eggGroups);
  if (event.research.length > 0 || event.researchNote) {
    addPackedMonGroups(t.events_research, 'research', event.research.length ? [{ label: '', mons: event.research }] : [], event.researchNote);
  }
  if (event.rocket.length > 0) addPackedMonGroups('Team GO Rocket', 'rocket', [{ label: '', mons: event.rocket }]);
  addFreeBonusesSection();

  // 3. Highlights (concise editorial bento cards with free-floating sprites & special background pictures)
  if (event.highlights.length > 0) {
    const picCols = 6;
    const picGap = 12;
    const picTileW = Math.floor((CW - 32 - (picCols - 1) * picGap) / picCols);
    const picTileH = 142;

    const items = event.highlights.map((h) => {
      const hTitle = eventLabelFr(h.title, lang, idx?.speciesByDex, moveNames, { eventId: event.eventID });
      const hText = h.text ? eventTextFr(h.text, idx?.speciesByDex, lang, moveNames, { eventId: event.eventID }) : '';
      mctx.font = `600 17.5px ${FONT}`;
      const lines = hText ? wrapWords(mctx, hText, CW - 48, 3) : [];
      const pics = (h.pictures ?? []).map((pic) => ({ name: pic.name, img: rawAssets.get(pic.image) })).filter((p): p is { name: string; img: HTMLImageElement } => !!p.img);
      const picRows = Math.ceil(pics.length / picCols);
      const monRows = h.mons?.length ? Math.ceil(h.mons.length / picCols) : 0;
      const hCard = 46 + lines.length * 23 + (picRows ? 12 + picRows * (picTileH + picGap) : 0) + (monRows ? 12 + monRows * 158 : 0) + 12;
      return { h, hTitle, lines, hCard, pics, picRows };
    });
    const totalH = 26 + items.reduce((sum, it) => sum + it.hCard + 12, 0) - 12;
    sections.push({
      height: totalH,
      draw: (ctx, topY) => {
        drawSectionHeading(ctx, t.events_highlights, PAD, topY);
        let y = topY + 26;
        for (const { h, hTitle, lines, hCard, pics, picRows } of items) {
          drawBentoPanel(ctx, PAD, y, CW, hCard, pal, 22);
          ctx.fillStyle = pal.accent;
          ctx.font = `900 18px ${FONT}`;
          ctx.fillText(h.kind === 'background' ? `★  ${t.events_special_bg} · ${hTitle}` : `★  ${hTitle}`, PAD + 22, y + 32);

          ctx.fillStyle = pal.inkMuted;
          ctx.font = `600 17.5px ${FONT}`;
          lines.forEach((line, li) => ctx.fillText(line, PAD + 22, y + 58 + li * 23));

          let gridY = y + 48 + lines.length * 23 + 10;
          if (pics.length) {
            pics.forEach((pic, pi) => {
              const px = PAD + 16 + (pi % picCols) * (picTileW + picGap);
              const py = gridY + Math.floor(pi / picCols) * (picTileH + picGap);
              const picH = pics.length > 1 ? picTileH - 28 : picTileH;
              ctx.save();
              roundRect(ctx, px, py, picTileW, picH, 14);
              ctx.clip();
              drawCoverImage(ctx, pic.img, px, py, picTileW, picH);
              ctx.restore();
              if (pics.length > 1) {
                ctx.fillStyle = pal.ink;
                ctx.font = `700 13px ${FONT}`;
                ctx.textAlign = 'center';
                ctx.fillText(fitText(ctx, pic.name, picTileW - 6), px + picTileW / 2, py + picTileH - 10);
                ctx.textAlign = 'left';
              }
            });
            gridY += picRows * (picTileH + picGap);
          }
          if (h.mons?.length) {
            const cols = Math.min(6, h.mons.length);
            const slotW = (CW - 32) / cols;
            h.mons.forEach((m, mi) => {
              const col = mi % cols;
              const r = Math.floor(mi / cols);
              drawFloatingMon(ctx, m, sprites, idx, lang, t, PAD + 16 + col * slotW + slotW / 2, gridY + r * 158, slotW, 108, pal);
            });
          }
          y += hCard + 12;
        }
      },
    });
  }

  // 4. Exclusive Moves (when not already combined into the Raid Day bento row)
  if (event.moves.length > 0 && !renderedMovesInBonusRow) {
    const colGap = 14;
    const cols = event.moves.length === 1 ? 1 : 2;
    const colW = cols === 1 ? CW : (CW - colGap) / 2;
    const rows = Math.ceil(event.moves.length / cols);
    const cardH = 82;
    const totalH = 26 + rows * (cardH + 10) - 10;
    sections.push({
      height: totalH,
      draw: (ctx, topY) => {
        drawSectionHeading(ctx, t.events_moves, PAD, topY);
        event.moves.forEach((mv, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = PAD + col * (colW + colGap);
          const y = topY + 26 + row * (cardH + 10);
          drawBentoPanel(ctx, x, y, colW, cardH, pal, 20);

          if (mv.mons[0]) {
            drawGroundShadow(ctx, x + 46, y + 66, 22, 6, isLight);
            drawSpriteOrFallback(ctx, sprites.get(mv.mons[0].image), x + 16, y + 10, 60, isLight);
          } else {
            drawSectionEmblem(ctx, 'move', x + 16, y + 17, 48, pal.emblemBg, pal.emblemFg);
          }
          const textX = x + 86;
          const monLabel = mv.mons[0] ? liveName(mv.pokemon, mv.mons[0].image, idx, lang) : monsFr(mv.pokemon, idx?.speciesByDex);
          ctx.fillStyle = pal.ink;
          ctx.font = `900 19px ${FONT}`;
          ctx.fillText(fitText(ctx, monLabel, colW - 104), textX, y + 34);

          const mvText = moveNameLocalized(mv.move, moveNames, lang);
          ctx.font = `800 14.5px ${FONT}`;
          const mw = Math.min(colW - 104, ctx.measureText(mvText).width + 24);
          roundRect(ctx, textX, y + 44, mw, 26, 13);
          ctx.fillStyle = pal.emblemBg;
          ctx.fill();
          ctx.fillStyle = pal.emblemFg;
          ctx.fillText(fitText(ctx, mvText, mw - 16), textX + 12, y + 62);
        });
      },
    });
  }

  // 5. GO Pass & Deluxe (unified horizontal banner like Paradis Tropical!)
  if (event.goPass || deluxeBonuses.length > 0) {
    type PassRow = { lines: string[]; icon?: HTMLImageElement; hasIcon: boolean };
    const freeItems = (event.goPass?.freeRewards ?? []).map((r) => ({ text: bonusFr(r, idx?.speciesByDex, lang, { eventId: event.eventID }), rawText: r, image: null as string | null }));
    const deluxeItems = [
      ...deluxeBonuses.map((b) => ({ text: bonusFr(b.text, idx?.speciesByDex, lang, { eventId: event.eventID }), rawText: b.text, image: b.image ?? null })),
      ...(event.goPass?.deluxeRewards ?? []).map((r) => ({ text: bonusFr(r, idx?.speciesByDex, lang, { eventId: event.eventID }), rawText: r, image: null as string | null })),
    ];
    const hasTwoCols = freeItems.length > 0 && deluxeItems.length > 0;
    const colW = hasTwoCols ? (CW - 52) / 2 : CW - 40;
    mctx.font = `600 17px ${FONT}`;
    const preparePassRows = (items: { text: string; rawText: string; image: string | null }[]): PassRow[] =>
      items.map((it) => {
        const icon = bonusIconImg(it.image, it.rawText);
        const hasIcon = !!icon;
        return {
          icon,
          hasIcon,
          lines: wrapWords(mctx, hasIcon ? it.text : `• ${it.text}`, colW - (hasIcon ? 56 : 24), 2),
        };
      });
    const freeWrapped = preparePassRows(freeItems);
    const deluxeWrapped = preparePassRows(deluxeItems);
    const colHeight = (arr: PassRow[]) =>
      arr.length ? 34 + arr.reduce((s, r) => s + Math.max(r.hasIcon ? 26 : 22, r.lines.length * 22) + 6, 0) + 12 : 0;
    const bodyH = hasTwoCols ? Math.max(colHeight(freeWrapped), colHeight(deluxeWrapped)) : colHeight(freeWrapped) + colHeight(deluxeWrapped);
    const totalH = 54 + bodyH + 18;

    sections.push({
      height: totalH,
      draw: (ctx, topY) => {
        drawBentoPanel(
          ctx,
          PAD,
          topY,
          CW,
          totalH,
          pal,
          24,
          isLight ? 'rgba(217,119,6,0.45)' : 'rgba(251,191,36,0.50)',
          isLight ? 'rgba(254,243,199,0.72)' : 'rgba(251,191,36,0.10)',
        );

        ctx.fillStyle = isLight ? '#92400e' : '#fde68a';
        ctx.font = `900 20px ${FONT}`;
        const gpTitle = `🎫  ${event.goPass?.title ? eventTitle(event.goPass.title, idx?.speciesByDex, lang, { eventId: event.eventID }) : t.events_gopass}`;
        ctx.fillText(gpTitle, PAD + 22, topY + 34);

        if (event.goPass?.price) {
          const pText = `👑 ${t.events_gopass_deluxe} · ${event.goPass.price}`;
          ctx.font = `800 14.5px ${FONT}`;
          const pw = ctx.measureText(pText).width + 24;
          roundRect(ctx, PAD + CW - 20 - pw, topY + 13, pw, 28, 14);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.fillText(pText, PAD + CW - 20 - pw + 12, topY + 32);
        }

        const drawCol = (x: number, y: number, w: number, h: number, heading: string, headingColor: string, rows: PassRow[]) => {
          roundRect(ctx, x, y, w, h, 16);
          ctx.fillStyle = isLight ? 'rgba(255,255,255,0.78)' : 'rgba(15,23,42,0.52)';
          ctx.fill();
          ctx.fillStyle = headingColor;
          ctx.font = `800 14px ${FONT}`;
          ctx.fillText(heading.toUpperCase(), x + 14, y + 23);
          ctx.fillStyle = pal.ink;
          ctx.font = `600 17px ${FONT}`;
          let cy = y + 46;
          for (const r of rows) {
            const icon = r.icon;
            if (icon) {
              const sz = 22;
              const sc = Math.min(sz / icon.naturalWidth, sz / icon.naturalHeight);
              ctx.drawImage(icon, x + 14 + (sz - icon.naturalWidth * sc) / 2, cy - 16 + (sz - icon.naturalHeight * sc) / 2, icon.naturalWidth * sc, icon.naturalHeight * sc);
            }
            const tx = icon ? x + 44 : x + 14;
            const rowH = Math.max(icon ? 26 : 22, r.lines.length * 22);
            r.lines.forEach((line, li) => ctx.fillText(line, tx, cy + li * 22));
            cy += rowH + 6;
          }
        };

        const cy = topY + 50;
        if (hasTwoCols) {
          drawCol(PAD + 20, cy, colW, bodyH, t.events_gopass_free, isLight ? '#334155' : '#cbd5e1', freeWrapped);
          drawCol(PAD + 32 + colW, cy, colW, bodyH, `👑 ${t.events_gopass_deluxe}`, isLight ? '#b45309' : '#fbbf24', deluxeWrapped);
        } else if (freeWrapped.length) {
          drawCol(PAD + 20, cy, colW, bodyH, t.events_gopass_free, isLight ? '#334155' : '#cbd5e1', freeWrapped);
        } else if (deluxeWrapped.length) {
          drawCol(PAD + 20, cy, colW, bodyH, `👑 ${t.events_gopass_deluxe}`, isLight ? '#b45309' : '#fbbf24', deluxeWrapped);
        }
      },
    });
  }

  // 6. Paid Event Ticket — compact 2-column horizontal strip (no tall vertical waste!)
  if (event.ticket) {
    const rewards = event.ticket.rewards.map((r) => bonusFr(r, idx?.speciesByDex, lang, { eventId: event.eventID }));
    const tBonuses = event.ticket.bonuses.map((b) => ({
      text: bonusFr(b.text, idx?.speciesByDex, lang, { eventId: event.eventID }),
      rawText: b.text,
      image: b.image,
    }));

    mctx.font = `700 15.5px ${FONT}`;
    const pillRows: { text: string; w: number }[][] = [];
    let curRow: { text: string; w: number }[] = [];
    let curW = 0;
    for (const r of rewards) {
      const pw = Math.min(CW - 44, ctxWidth(mctx, r) + 26);
      if (curW + pw + (curRow.length ? 10 : 0) > CW - 44 && curRow.length) {
        pillRows.push(curRow);
        curRow = [];
        curW = 0;
      }
      curRow.push({ text: r, w: pw });
      curW += pw + (curRow.length > 1 ? 10 : 0);
    }
    if (curRow.length) pillRows.push(curRow);

    const bCols = tBonuses.length > 1 ? 2 : 1;
    const bColW = bCols === 2 ? (CW - 58) / 2 : CW - 44;
    mctx.font = `600 17px ${FONT}`;
    const bPairs: { items: { image?: string; rawText: string; hasIcon: boolean; lines: string[] }[]; h: number }[] = [];
    for (let i = 0; i < tBonuses.length; i += bCols) {
      const slice = tBonuses.slice(i, i + bCols).map((b) => {
        const hasIcon = !!bonusIconImg(b.image, b.rawText);
        return {
          image: b.image,
          rawText: b.rawText,
          hasIcon,
          lines: wrapWords(mctx, hasIcon ? b.text : `• ${b.text}`, bColW - (hasIcon ? 42 : 8), 2),
        };
      });
      const rowH = Math.max(...slice.map((s) => Math.max(s.hasIcon ? 28 : 22, s.lines.length * 22)));
      bPairs.push({ items: slice, h: rowH });
    }

    const totalH =
      56 +
      (pillRows.length ? pillRows.length * 38 + 8 : 0) +
      (bPairs.length ? 24 + bPairs.reduce((s, r) => s + r.h + 10, 0) : 0) +
      14;

    sections.push({
      height: totalH,
      draw: (ctx, topY) => {
        drawBentoPanel(
          ctx,
          PAD,
          topY,
          CW,
          totalH,
          pal,
          24,
          isLight ? 'rgba(162,28,175,0.40)' : 'rgba(232,121,249,0.48)',
          isLight ? 'rgba(250,232,255,0.74)' : 'rgba(192,38,211,0.13)',
        );

        ctx.fillStyle = isLight ? '#86198f' : '#f5d0fe';
        ctx.font = `900 20px ${FONT}`;
        const tkTitle = `🎟️  ${eventLabelFr(event.ticket!.title, lang, idx?.speciesByDex, moveNames, { eventId: event.eventID }) || t.events_ticket}`;
        ctx.fillText(tkTitle, PAD + 22, topY + 35);

        if (event.ticket!.price) {
          ctx.font = `900 15px ${FONT}`;
          const pw = ctx.measureText(event.ticket!.price).width + 26;
          roundRect(ctx, PAD + CW - 20 - pw, topY + 13, pw, 28, 14);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.fillText(event.ticket!.price, PAD + CW - 20 - pw + 13, topY + 32);
        }

        let y = topY + 54;
        ctx.font = `700 15.5px ${FONT}`;
        for (const row of pillRows) {
          let x = PAD + 22;
          for (const pill of row) {
            roundRect(ctx, x, y, pill.w, 30, 12);
            ctx.fillStyle = isLight ? 'rgba(255,255,255,0.86)' : 'rgba(15,23,42,0.72)';
            ctx.fill();
            ctx.fillStyle = pal.ink;
            ctx.fillText(fitText(ctx, pill.text, pill.w - 18), x + 13, y + 20);
            x += pill.w + 10;
          }
          y += 38;
        }
        if (bPairs.length) {
          y += 4;
          ctx.fillStyle = isLight ? '#a21caf' : '#e879f9';
          ctx.font = `900 13px ${FONT}`;
          ctx.fillText(t.events_bonuses_ticket.toUpperCase(), PAD + 22, y + 12);
          y += 28;
          ctx.fillStyle = pal.ink;
          ctx.font = `600 17px ${FONT}`;
          for (const pair of bPairs) {
            pair.items.forEach((item, ii) => {
              const ix = PAD + 22 + ii * (bColW + 14);
              const icon = bonusIconImg(item.image, item.rawText);
              if (icon) {
                const sz = 24;
                const sc = Math.min(sz / icon.naturalWidth, sz / icon.naturalHeight);
                ctx.drawImage(icon, ix + (sz - icon.naturalWidth * sc) / 2, y - 16 + (sz - icon.naturalHeight * sc) / 2, icon.naturalWidth * sc, icon.naturalHeight * sc);
              }
              const tx = icon ? ix + 34 : ix;
              item.lines.forEach((line, li) => ctx.fillText(line, tx, y + li * 22));
            });
            y += pair.h + 10;
          }
        }
      },
    });
  }

  // Compute final height safely
  const FOOTER_H = 66;
  const SECTION_GAP = 20;
  const bodyTotalH = sections.reduce((s, sec) => s + sec.height + SECTION_GAP, 0);
  const H = Math.min(14000, Math.max(640, heroSection.height + (sections.length ? 20 + bodyTotalH : 18) + FOOTER_H));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  try {
    drawPosterBackdrop(ctx, W, H, pal);

    // Subtle decorative corner sparkles on dark posters
    if (!isLight) {
      sparkle(ctx, W - 260, 62, 10, 'rgba(255,255,255,0.40)');
      sparkle(ctx, W - 294, 102, 6, 'rgba(251,191,36,0.52)');
    }

    heroSection.draw(ctx);

    let y = heroSection.height + 20;
    for (const sec of sections) {
      if (y + sec.height > H - FOOTER_H) break;
      sec.draw(ctx, y);
      y += sec.height + SECTION_GAP;
    }

    // Crisp Poster Footer Bar
    const fy = H - 24;
    ctx.strokeStyle = isLight ? 'rgba(20,40,59,0.12)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, H - FOOTER_H + 12);
    ctx.lineTo(W - PAD, H - FOOTER_H + 12);
    ctx.stroke();

    ctx.fillStyle = pal.ink;
    ctx.font = `900 20px ${FONT}`;
    ctx.fillText('MyDexPoGo', PAD, fy);
    ctx.fillStyle = pal.inkMuted;
    ctx.font = `600 15.5px ${FONT}`;
    ctx.textAlign = 'right';
    const today = new Date().toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
    ctx.fillText(`${t.events_export_footer(sourceSite(event.link) ?? 'Leek Duck')}  ·  ${today}`, W - PAD, fy);
    ctx.textAlign = 'left';

    return canvas;
  } finally {
    cleanup();
    measureCanvas.width = 0;
    measureCanvas.height = 0;
  }
}

/** Generates a PNG Blob for one Event Infographic. */
export async function renderEventInfographicImage(
  event: RichGameEvent,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
  tools?: ToolsData,
  posterTheme: PosterTheme = 'dark',
): Promise<{ blob: Blob; filename: string }> {
  const canvas = await buildEventInfographicCanvas(event, idx, lang, t, tools, posterTheme);
  try {
    const blob = await new Promise<Blob>((ok, ko) =>
      canvas.toBlob((b) => (b ? ok(b) : ko(new Error('toBlob'))), 'image/png'),
    );
    const slug = fileSlug(eventTitle(event.name, idx?.speciesByDex, lang, { eventId: event.eventID }));
    return { blob, filename: `${slug}.png` };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function exportEventInfographicPdf(
  event: RichGameEvent,
  idx: DatasetIndex | undefined,
  lang: Lang,
  t: EventExportLabels,
  tools?: ToolsData,
  posterTheme: PosterTheme = 'dark',
): Promise<{ blob: Blob; filename: string }> {
  const canvas = await buildEventInfographicCanvas(event, idx, lang, t, tools, posterTheme);
  try {
    const slug = fileSlug(eventTitle(event.name, idx?.speciesByDex, lang, { eventId: event.eventID }));
    return await canvasToPdf(canvas, `${slug}.pdf`, 'p', paletteFor(event.template, posterTheme).bgTop);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
