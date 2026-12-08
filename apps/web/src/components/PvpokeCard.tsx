import { useState } from 'react';
import { Link } from 'react-router';
import { gblSeasonFr, moveCounts, moveDpe, moveDpt, moveEpt, type PokemonType, type PvpData, type PvpPokemon } from '@mydexpogo/shared';
import type { DatasetIndex } from '../lib/dataset.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import {
  LEAGUE_LIST,
  ROLES,
  formOf,
  leagueName,
  moveName,
  pvpokeUrl,
  usePvpDetails,
  type League,
  type PvpokeMove,
  type RankedDetail,
} from '../lib/pvpoke.js';
import { LeagueIcon } from './PvpTops.js';
import { Sprite } from './Sprite.js';
import { TypeBadge } from './TypeBadge.js';
import { Chip } from './ui.js';

function buffBadge(m: PvpokeMove, lang: 'fr' | 'en'): string | null {
  const ch = m.buffApplyChance ?? 1;
  const pct = ch < 1 ? ` ${Math.round(ch * 100)}%` : '';
  const fmt = (pair: [number, number] | undefined, who: string) => {
    if (!pair) return '';
    const bits: string[] = [];
    if (pair[0]) bits.push(`A${pair[0] > 0 ? `+${pair[0]}` : pair[0]}`);
    if (pair[1]) bits.push(`D${pair[1] > 0 ? `+${pair[1]}` : pair[1]}`);
    return bits.length ? `${who}${bits.join(' ')}` : '';
  };
  if (m.buffTarget === 'both') {
    const s = fmt(m.buffsSelf ?? m.buffs, lang === 'fr' ? 'Soi ' : 'Self ');
    const o = fmt(m.buffsOpponent, lang === 'fr' ? 'Adv ' : 'Opp ');
    const joined = [s, o].filter(Boolean).join(' · ');
    return joined ? `${joined}${pct}` : null;
  }
  if (m.buffTarget === 'self') {
    const s = fmt(m.buffsSelf ?? m.buffs, '');
    return s ? `${s}${pct}` : null;
  }
  if (m.buffTarget === 'opponent') {
    const o = fmt(m.buffsOpponent ?? m.buffs, lang === 'fr' ? 'Adv ' : 'Opp ');
    return o ? `${o}${pct}` : null;
  }
  return null;
}

/** What PvPoke says about this form: rank, moveset with DPT/EPT/counts/buffs/legacy, role scores, and direct 1v1 matchups. */
export function PvpokeCard({ idx, pvp, me }: { idx: DatasetIndex; pvp: PvpData; me: PvpPokemon }) {
  const t = useT();
  const { lang } = useLang();
  const q = usePvpDetails(me.dex);
  const [season, setSeason] = useState<'current' | 'preview'>('current');
  const preview = q.data?.preview;
  const previewMine = (preview?.rankings ?? []).filter((r) => formOf(pvp, r)?.key === me.key);
  const hasPreview = !!preview && previewMine.length > 0;
  const activeSeason = season === 'preview' && hasPreview ? 'preview' : 'current';
  const mine = activeSeason === 'preview' ? previewMine : (q.data?.rankings ?? []).filter((r) => formOf(pvp, r)?.key === me.key);
  const best = [...mine].sort((a, b) => a.rank / a.of - b.rank / b.of)[0];
  const [league, setLeague] = useState<League | null>(null);
  const [shadow, setShadow] = useState<boolean | null>(null);
  if (q.isPending || q.isError) return null;

  const leagues = LEAGUE_LIST.filter((l) => mine.some((r) => r.league === l));
  const l = league && leagues.includes(league) ? league : (best?.league ?? 'great');
  const inLeague = mine.filter((r) => r.league === l);
  const sh = shadow !== null && inLeague.some((r) => r.shadow === shadow) ? shadow : (inLeague.find((r) => r === best)?.shadow ?? inLeague[0]?.shadow ?? false);
  const r = inLeague.find((x) => x.shadow === sh);
  const fastMove = r?.moveset[0];

  return (
    <section className="card mt-4 p-3" aria-label={t.pvpoke_title}>
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 className="flex-1 text-base font-bold">{t.pvpoke_title}</h2>
        {r && (
          <a href={pvpokeUrl(r, activeSeason === 'preview' ? preview?.slug : undefined)} target="_blank" rel="noreferrer" className="text-sm font-semibold text-sky">
            {t.pvpoke_open}
          </a>
        )}
      </div>
      {hasPreview && (
        <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
          <Chip active={activeSeason === 'current'} onClick={() => setSeason('current')} className="min-h-8 px-2.5 text-xs">
            {t.pvp_season_current}
          </Chip>
          <Chip active={activeSeason === 'preview'} onClick={() => setSeason('preview')} className="min-h-8 px-2.5 text-xs">
            ✨ {t.pvp_season_preview}
          </Chip>
          {activeSeason === 'preview' && preview && <span className="text-xs text-ink-3">{gblSeasonFr(preview.title, lang)}</span>}
        </div>
      )}
      {!r ? (
        <p className="text-sm text-ink-2">{t.pvpoke_unranked}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {leagues.map((x) => (
              <Chip key={x} active={x === l} onClick={() => setLeague(x)}>
                <LeagueIcon league={x} size={16} />
                {leagueName(t, x)}
              </Chip>
            ))}
            {inLeague.length > 1 &&
              [false, true].map((s) => (
                <Chip key={String(s)} active={s === sh} onClick={() => setShadow(s)}>
                  {s ? t.tag_shadow : t.normal}
                </Chip>
              ))}
          </div>

          <div className="mt-3 flex items-end gap-3">
            <div>
              <div className="flex items-baseline gap-2">
                <div className="tnum text-[34px] font-extrabold leading-none">#{r.rank}</div>
                {activeSeason === 'preview' && r.delta !== undefined && (
                  <span
                    className={`tnum rounded-md px-1.5 py-0.5 text-xs font-bold ${
                      r.delta === null ? 'bg-info-soft text-info-ink' : r.delta > 0 ? 'bg-go-soft text-go-ink' : r.delta < 0 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-3'
                    }`}
                  >
                    {r.delta === null ? t.pvp_preview_new : r.delta > 0 ? `▲ +${r.delta}` : r.delta < 0 ? `▼ ${r.delta}` : '='}
                  </span>
                )}
              </div>
              <div className="tnum mt-1 text-xs text-ink-3">{t.pvpoke_of(r.of)}</div>
            </div>
            <div className="ml-auto text-right">
              <div className="tnum text-xl font-bold leading-none text-go-ink">{r.score.toLocaleString(lang, { maximumFractionDigits: 1 })}</div>
              <div className="mt-1 text-xs text-ink-3">{t.pvpoke_score}</div>
            </div>
          </div>

          {/* Quick launcher into Multi-Battle & IV Matrix for this exact league/form */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <Link
              to={`/pvp/battle?mode=multi&l=${l}&a=${encodeURIComponent(me.key)}${sh ? '&ash=1' : ''}`}
              className="rounded-lg bg-paper-2 px-2.5 py-1 text-xs font-semibold text-ink hover:brightness-95"
            >
              ⚔️ {t.battle_tab_multi}
            </Link>
            <Link
              to={`/pvp/battle?mode=iv&l=${l}&a=${encodeURIComponent(me.key)}${sh ? '&ash=1' : ''}`}
              className="rounded-lg bg-paper-2 px-2.5 py-1 text-xs font-semibold text-ink hover:brightness-95"
            >
              ⚖️ {t.battle_tab_iv}
            </Link>
          </div>

          {r.moveset.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-1.5 text-sm font-semibold text-ink-2">{t.pvpoke_moveset}</h3>
              <ul className="space-y-1.5">
                {r.moveset.map((m, i) => {
                  const isFast = i === 0;
                  const turns = m.turns ?? 1;
                  const counts = !isFast && fastMove ? moveCounts(fastMove.energyGain, m.energy, 3) : [];
                  const buff = !isFast ? buffBadge(m, lang) : null;
                  return (
                    <li key={m.id} className="rounded-xl bg-paper-2 px-2.5 py-2">
                      <div className="flex items-center gap-2">
                        <TypeBadge type={m.type} small />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                          {moveName(pvp, m, lang)}
                          {m.legacy && (
                            <span className="ml-1 rounded bg-shiny-soft px-1 text-[10px] font-bold text-shiny-ink" title={t.pvp_legacy_move}>
                              CT★
                            </span>
                          )}
                        </span>
                        <span className="tnum shrink-0 text-xs font-semibold text-ink-2">
                          {isFast ? `${t.move_fast} · ${turns}t` : t.move_energy(m.energy)}
                        </span>
                      </div>
                      <div className="tnum mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-ink-3">
                        {isFast ? (
                          <>
                            <span>{moveDpt({ power: m.power, turns, type: m.type as PokemonType }, me.types, sh).toFixed(2)} DPT</span>
                            <span>{moveEpt({ energyGain: m.energyGain, turns }).toFixed(2)} EPT</span>
                            <span>+{m.energyGain} E</span>
                          </>
                        ) : (
                          <>
                            <span>{m.power} dmg · {moveDpe({ power: m.power, energy: m.energy, type: m.type as PokemonType }, me.types, sh).toFixed(2)} DPE</span>
                            {counts.length > 0 && (
                              <span className="rounded bg-card px-1.5 py-px font-bold text-ink-2">
                                {counts.join('-')}
                              </span>
                            )}
                            {buff && (
                              <span className="rounded bg-info-soft px-1.5 py-px font-bold text-info-ink">
                                {buff}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="mt-4">
            <h3 className="mb-1.5 text-sm font-semibold text-ink-2">{t.pvpoke_roles}</h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              {ROLES.filter((role) => r.scores[role] !== undefined).map((role) => (
                <div key={role}>
                  <div className="flex items-baseline justify-between text-xs">
                    <dt className="text-ink-2">{t.pvpoke_role[role]}</dt>
                    <dd className="tnum font-semibold">{Math.round(r.scores[role]!)}</dd>
                  </div>
                  <div className="track mt-0.5 h-1.5 overflow-hidden rounded-full bg-paper-2">
                    <div className="h-full rounded-full bg-go" style={{ width: `${Math.min(100, r.scores[role]!)}%` }} />
                  </div>
                </div>
              ))}
            </dl>
          </div>

          <Matchups title={t.pvpoke_wins} list={r.wins} idx={idx} pvp={pvp} me={me} myShadow={sh} league={l} tone="go" />
          <Matchups title={t.pvpoke_losses} list={r.losses} idx={idx} pvp={pvp} me={me} myShadow={sh} league={l} tone="berry" />
        </>
      )}
    </section>
  );
}

function Matchups({
  title,
  list,
  idx,
  pvp,
  me,
  myShadow,
  league,
  tone,
}: {
  title: string;
  list: RankedDetail['wins'];
  idx: DatasetIndex;
  pvp: PvpData;
  me: PvpPokemon;
  myShadow: boolean;
  league: League;
  tone: 'go' | 'berry';
}) {
  const t = useT();
  const { lang } = useLang();
  if (!list.length) return null;
  return (
    <div className="mt-4">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-2">{title}</h3>
        <span className="text-[10px] text-ink-3">{t.pvp_tap_to_duel}</span>
      </div>
      <ul className="grid grid-cols-5 gap-1">
        {list.map((o) => {
          const p = formOf(pvp, o);
          const v = p && (idx.variantByKey.get(p.key) ?? idx.coverOf.get(p.dex));
          const name = p ? localized(p.name, lang).replace(/ \(.*\)$/, '') : o.name;
          const duelUrl = p
            ? `/pvp/battle?l=${league}&a=${encodeURIComponent(me.key)}${myShadow ? '&ash=1' : ''}&b=${encodeURIComponent(p.key)}${o.shadow ? '&bsh=1' : ''}`
            : null;
          const body = (
            <span className="flex flex-col items-center text-center">
              {v && <Sprite idx={idx} variant={v} size={44} />}
              <span className="w-full truncate text-[11px] font-semibold leading-tight">{name}</span>
              {o.shadow && <span className="text-[10px] font-semibold leading-tight text-berry">{t.tag_shadow}</span>}
              <span className={`tnum mt-0.5 rounded px-1 text-[10px] font-bold ${tone === 'go' ? 'bg-go-soft text-go-ink' : 'bg-berry/15 text-berry'}`}>
                {o.rating}
              </span>
            </span>
          );
          return (
            <li key={o.speciesId}>
              {duelUrl ? (
                <Link to={duelUrl} className="block rounded-lg py-1 transition hover:bg-paper-2 active:scale-95" title={`${t.battle_open} · ${name}`}>
                  {body}
                </Link>
              ) : (
                body
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
